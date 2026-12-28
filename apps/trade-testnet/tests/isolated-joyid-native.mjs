import assert from 'node:assert/strict';
import {createHash, generateKeyPairSync, sign as signAssertion} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {signAndSubmitReviewed} from '../lib/v2-engine/wallet.ts';
import {verifyJoyIdDependencies} from '../scripts/verify-p13c-joyid-dependencies.mjs';
import {runSharedLaunch as launch} from './atomic-market-v2-custom-native.mjs';

const unit = 100_000_000n;
const fee = 1_000_000n;
const bytes = value => Buffer.from(ccc.bytesFrom(value));
const sha256 = value => createHash('sha256').update(value).digest();
const rpcTx = cccA.JsonRpcTransformers.transactionFrom;

export async function runSharedLaunch(context) {
  assert.equal(process.env.BRANT_ISOLATED_JOYID, '1');
  const {rpc, genesis, wallets, locks, tx, cell, sign, commit, makeProof, le, deps, out, camel, restartNode} = context;
  const verified = await verifyJoyIdDependencies(rpc, genesis, {localGenesisTypes:true});
  const joyDeps = verified.dependencies.map(({outPoint, depType}) => ({outPoint, depType}));
  const {publicKey, privateKey} = generateKeyPairSync('ec', {namedCurve:'prime256v1'});
  const jwk = publicKey.export({format:'jwk'});
  const coordinates = Buffer.concat([Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]);
  const lock = ccc.Script.from({
    codeHash:verified.lockCodeHash, hashType:'type', args:'0x0001' + ccc.hashCkb(coordinates).slice(2, 42),
  });

  // A disposable software credential generates a WebAuthn assertion for this test only.
  const reviewedSignature = (raw, index) => {
    const reviewed = ccc.Transaction.from(raw);
    const signed = reviewed.clone();
    const args = reviewed.getWitnessArgs(index) ?? {};
    signed.setWitnessArgsAt(index, {...args, lock:'0x' + '00'.repeat(129)});
    const first = bytes(signed.witnesses[index]);
    const suffix = signed.witnesses.slice(signed.inputs.length).map(bytes);
    const digest = ccc.hashCkb(Buffer.concat([
      bytes(signed.hash()), ...[first,...suffix].flatMap(witness => [le(BigInt(witness.length)), witness]),
    ]));
    const clientData = Buffer.from(JSON.stringify({
      type:'webauthn.get', challenge:Buffer.from(digest.slice(2)).toString('base64url'),
      origin:'https://isolated.joyid.test', crossOrigin:false,
    }));
    const authenticatorData = Buffer.concat([sha256('isolated.joyid.test'), Buffer.from([5,0,0,0,1])]);
    const signature = signAssertion('sha256', Buffer.concat([authenticatorData, sha256(clientData)]),
      {key:privateKey, dsaEncoding:'ieee-p1363'});
    signed.setWitnessArgsAt(index, {...args, lock:ccc.hexFrom(Buffer.concat([
      Buffer.from([1]), coordinates, signature, authenticatorData, clientData,
    ]))});
    assert.equal(signed.hash(), reviewed.hash());
    for (const [i,witness] of reviewed.witnesses.entries()) {
      if (i !== index) assert.equal(signed.witnesses[i], witness);
    }
    assert(signed.estimateFee(2000n) <= fee);
    return signed;
  };
  const publisher = wallets[1];
  const fundingAmount = 500n * unit;
  const [funding] = await commit('joyid_funding', sign(tx([publisher], [
    cell(fundingAmount,lock), cell(publisher.capacity-fundingAmount-fee,locks[1]),
  ]),[publisher],[1]));
  const fundingLive = await rpc('get_live_cell',[{tx_hash:funding.outPoint.txHash,index:funding.outPoint.index},false]);
  assert.equal(fundingLive.status,'live');
  assert.equal(BigInt(fundingLive.cell.output.capacity),fundingAmount);
  const custodyDeps = [deps.custody_smt, deps.custody_marker, deps.xudt, ...joyDeps];
  const marketDeps = [deps.market_smt, deps.marker_candidate, ...custodyDeps];
  await launch(context, async ({state,leaf,domain,market,marker,token,custody,cm,iv,data,md,cd,record,receipts,supply}) => {
    await record('funding',[funding]);
    const owner = {owner:lock.hash(), balance:2n, revision:1n};
    const buyProof = makeProof(domain,1,[leaf],[owner]);
    const buy = tx([...state.slice(0,4),funding], [
      cell(state[0].capacity+36n*unit,market,token,iv(1225n)),cell(state[1].capacity,market,marker,md),
      cell(state[2].capacity,custody,token,data(9n,buyProof.root)),cell(state[3].capacity,custody,cm,cd),
      cell(funding.capacity-36n*unit-fee,lock),
    ], marketDeps);
    buy.headerDeps = [genesis];
    buy.witnesses.push(buyProof.witness);
    let submitted;
    const tradeWithWallet = async (label, raw, approve) => {
      const transaction = ccc.Transaction.from(raw);
      const custodyRoot = '0x' + state[2].data.slice(34);
      return signAndSubmitReviewed({transaction, genesis, fee, custodyRoot}, {
        async signTransaction(reviewed) {
          await approve(reviewed.hash());
          return reviewedSignature(reviewed,4);
        },
        client:{async sendTransaction(signed) {
          submitted = await commit(label,camel(rpcTx(signed)));
          return signed.hash();
        }},
      },rpc);
    };
    // The simulated wallet rejection exits before the signing function returns a transaction.
    const buyHash = ccc.Transaction.from(buy).hash();
    await assert.rejects(tradeWithWallet('joyid_rejected_buy',buy,async hash => {
      assert.equal(hash,buyHash);
      throw Object.assign(Error('Simulated credential rejected review'),{code:4001});
    }),{code:4001});
    assert.equal(submitted,undefined);
    assert.equal((await rpc('get_transaction',[buyHash]))?.tx_status?.status ?? 'unknown','unknown');
    assert.equal((await rpc('get_live_cell',[{tx_hash:funding.outPoint.txHash,index:funding.outPoint.index},false])).status,'live');
    const alteredProof = reviewedSignature(buy,4);
    alteredProof.witnesses[5] = '0x';
    await assert.rejects(rpc('estimate_cycles',[rpcTx(alteredProof)]), /Script/);
    const missingDependency = structuredClone(buy);
    missingDependency.cellDeps.pop();
    await assert.rejects(rpc('estimate_cycles',[rpcTx(reviewedSignature(missingDependency,4))]), /Script/);
    await tradeWithWallet('joyid_buy',buy,async hash => assert.equal(hash,buyHash));
    state = submitted;
    await record('buy',state);

    const sold = {...owner,balance:1n,revision:2n};
    const sellProof = makeProof(domain,4,[leaf,owner],[sold],Buffer.concat([le(1n),le(19n*unit)]));
    const sell = tx(state.slice(0,5), [
      cell(state[0].capacity-19n*unit,market,token,iv(1226n)),cell(state[1].capacity,market,marker,md),
      cell(state[2].capacity,custody,token,data(8n,sellProof.root)),cell(state[3].capacity,custody,cm,cd),
      cell(state[4].capacity+19n*unit-fee,lock),
    ], marketDeps);
    sell.headerDeps = [genesis];
    sell.witnesses.push(sellProof.witness);
    const sellHash = ccc.Transaction.from(sell).hash();
    await tradeWithWallet('joyid_sell',sell,async hash => assert.equal(hash,sellHash));
    state = submitted;
    await record('sell',state);

    const restart = {before:{},after:{}};
    await restartNode(restart);
    await record('sellAfterRestart',state);
    for (const output of state) {
      const live = await rpc('get_live_cell',[{tx_hash:output.outPoint.txHash,index:output.outPoint.index},true]);
      assert.equal(live.status,'live');
      assert.equal(live.cell.data.content,output.data);
    }

    // This path runs against node RPC and archived proof inputs with no Brant web service.
    const exitProof = makeProof(domain,5,[leaf,sold],[{...sold,balance:0n,revision:3n}]);
    const amount = ccc.hexFrom(le(1n,16));
    const occupied = BigInt(ccc.CellOutput.from({capacity:0n,lock,type:token}).occupiedSize+bytes(amount).length)*unit;
    const withdrawal = tx([state[2],state[3],state[4]], [
      cell(state[2].capacity,custody,token,data(7n,exitProof.root)),cell(state[3].capacity,custody,cm,cd),
      cell(occupied,lock,token,amount),cell(state[4].capacity-occupied-fee,lock),
    ], custodyDeps);
    withdrawal.witnesses.push(exitProof.witness);
    const withdrawn = await commit('joyid_backend_off_withdrawal',camel(rpcTx(reviewedSignature(withdrawal,2))));
    await record('backendOffWithdrawal',withdrawn);
    assert.equal(1226n+7n+1n,supply);
    assert.equal(withdrawn[2].data,amount);
    writeFileSync(join(out,'isolated-joyid-native.json'),JSON.stringify({
      credential:'simulated software P-256 main key', genesis, verified, owner:lock.hash(),
      rejection:{type:'simulated decision',beforeBuyHash:buyHash}, restart, receipts,
    },null,2),{flag:'wx'});
  });
}
