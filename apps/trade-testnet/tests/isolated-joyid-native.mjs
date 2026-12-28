import assert from 'node:assert/strict';
import {createHash, generateKeyPairSync, sign as signAssertion} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {bindHostedJoyIdSigner,signReviewedJoyIdMainKey} from '../lib/v2-engine/isolated-joyid-main-key.ts';
import {signAndSubmitReviewed} from '../lib/v2-engine/wallet.ts';
import {verifyJoyIdDependencies} from '../scripts/verify-p13c-joyid-dependencies.mjs';
import {signThroughJoyIdRawFixture} from './joyid-raw-transaction-fixture.mjs';
import {runSharedLaunch as launch} from './atomic-market-v2-custom-native.mjs';

const unit = 100_000_000n;
const fee = 1_000_000n;
const bytes = value => Buffer.from(ccc.bytesFrom(value));
const sha256 = value => createHash('sha256').update(value).digest();
const rpcTx = cccA.JsonRpcTransformers.transactionFrom;

export async function runSharedLaunch(context) {
  assert.equal(process.env.BRANT_ISOLATED_JOYID, '1');
  const {rpc, genesis, wallets, locks, tx, cell, sign, commit, makeProof, le, deps, out, camel, restartNode} = context;
  const pudgeSnapshot = Boolean(process.env.BRANT_ISOLATED_JOYID_PUDGE_SNAPSHOT);
  if (pudgeSnapshot) {
    await assert.rejects(verifyJoyIdDependencies(rpc, genesis, {localGenesisTypes:true}), /pinned JoyID executable/);
  }
  const verified = await verifyJoyIdDependencies(rpc, genesis, {localGenesisTypes:true,pudgeSnapshot});
  const joyDeps = verified.dependencies.map(({outPoint, depType}) => ({outPoint, depType}));
  const {publicKey, privateKey} = generateKeyPairSync('ec', {namedCurve:'prime256v1'});
  const jwk = publicKey.export({format:'jwk'});
  const coordinates = Buffer.concat([Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]);
  const hostedInfo = await new ccc.ClientPublicTestnet().getKnownScript(ccc.KnownScript.JoyId);
  const hosted = ccc.Script.from({...hostedInfo,args:'0x0001'+ccc.hashCkb(coordinates).slice(2,42)});
  let staleChallenge = false;
  let popupResponse = 'signed';
  // Software-only substitute for the hosted JoyID assertion.
  function assertion(digest,origin) {
      const clientData = Buffer.from(JSON.stringify({
        type:'webauthn.get', challenge:Buffer.from(staleChallenge ? '00'.repeat(32) : digest).toString('base64url'),
        origin, crossOrigin:false,
      }));
      const auth = Buffer.concat([sha256(new URL(origin).hostname), Buffer.from([5,0,0,0,1])]);
      const signature = signAssertion('sha256',Buffer.concat([auth,sha256(clientData)]),{key:privateKey,dsaEncoding:'ieee-p1363'});
      return {alg:-7,message:Buffer.concat([auth,clientData]).toString('base64url'),signature:signature.toString('base64url')};
  }
  const signer = await bindHostedJoyIdSigner({
    async getAddressObj(){return new ccc.Address(hosted,'ckt');},
    async getIdentity(){return JSON.stringify({keyType:'main_key',publicKey:coordinates.toString('hex')});},
    async signMessageRaw(digest) {
      return JSON.stringify(assertion(digest,'https://testnet.joyid.dev'));
    },
  },hosted.codeHash,verified.lockCodeHash);
  const lock = signer.lock;
  assert(!hosted.eq(lock), 'Hosted raw-transaction witness selection must not treat the isolated owner as its public address');
  const reviewedSignature = async (raw, inputs) => {
    const transaction=ccc.Transaction.from(raw);
    const inputLocks=inputs.map(input=>ccc.Script.from(input.lock));
    const signed = pudgeSnapshot ? await signThroughJoyIdRawFixture({
      transaction,inputs,owner:lock,publicKey:ccc.hexFrom(coordinates),
      async reply(actual){
        if(popupResponse==='rejected') throw Object.assign(Error('Simulated JoyID transaction rejection'),{code:4001});
        const response=await signReviewedJoyIdMainKey(actual,inputLocks,{lock,coordinates},
          async digest=>assertion(digest,'https://joyid-fixture.test'),'https://joyid-fixture.test');
        if(popupResponse==='changed proof')response.witnesses[response.inputs.length]='0x';
        if(popupResponse==='changed dependency')response.cellDeps.pop();
        return response;
      },
      check:async()=>assert.equal(await rpc('get_block_hash',['0x0']),genesis),
    }) : await signer.sign(transaction,inputLocks);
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
    const buyInputs = [...state.slice(0,4),funding];
    const tradeWithWallet = async (label, raw, inputs, approve) => {
      const transaction = ccc.Transaction.from(raw);
      const custodyRoot = '0x' + state[2].data.slice(34);
      return signAndSubmitReviewed({transaction, genesis, fee, custodyRoot}, {
        async signTransaction(reviewed) {
          await approve(reviewed.hash());
          return reviewedSignature(reviewed,inputs);
        },
        client:{async sendTransaction(signed) {
          submitted = await commit(label,camel(rpcTx(signed)));
          return signed.hash();
        }},
      },rpc);
    };
    // The simulated wallet rejection exits before the signing function returns a transaction.
    const buyHash = ccc.Transaction.from(buy).hash();
    await assert.rejects(tradeWithWallet('joyid_rejected_buy',buy,buyInputs,async hash => {
      assert.equal(hash,buyHash);
      throw Object.assign(Error('Simulated credential rejected review'),{code:4001});
    }),{code:4001});
    assert.equal(submitted,undefined);
    if(pudgeSnapshot){
      popupResponse='rejected';
      await assert.rejects(tradeWithWallet('joyid_rejected_popup',buy,buyInputs,async()=>{}),{code:4001});
      for(const change of ['changed proof','changed dependency']){
        popupResponse=change;
        await assert.rejects(tradeWithWallet('joyid_mutated_popup',buy,buyInputs,async()=>{}),/changed the reviewed transaction or proof/);
      }
      popupResponse='signed';
      assert.equal(submitted,undefined);
    }
    assert.equal((await rpc('get_transaction',[buyHash]))?.tx_status?.status ?? 'unknown','unknown');
    assert.equal((await rpc('get_live_cell',[{tx_hash:funding.outPoint.txHash,index:funding.outPoint.index},false])).status,'live');
    staleChallenge = true;
    await assert.rejects(reviewedSignature(buy,buyInputs), /reviewed challenge/);
    staleChallenge = false;
    const alteredProof = await reviewedSignature(buy,buyInputs);
    alteredProof.witnesses[5] = '0x';
    await assert.rejects(rpc('estimate_cycles',[rpcTx(alteredProof)]), /Script/);
    const missingDependency = structuredClone(buy);
    missingDependency.cellDeps.pop();
    await assert.rejects(rpc('estimate_cycles',[rpcTx(await reviewedSignature(missingDependency,buyInputs))]), /Script/);
    await tradeWithWallet('joyid_buy',buy,buyInputs,async hash => assert.equal(hash,buyHash));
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
    await tradeWithWallet('joyid_sell',sell,state.slice(0,5),async hash => assert.equal(hash,sellHash));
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
    const withdrawn = await commit('joyid_backend_off_withdrawal',camel(rpcTx(await reviewedSignature(withdrawal,[state[2],state[3],state[4]]))));
    await record('backendOffWithdrawal',withdrawn);
    assert.equal(1226n+7n+1n,supply);
    assert.equal(withdrawn[2].data,amount);
    writeFileSync(join(out,'isolated-joyid-native.json'),JSON.stringify({
      credential:'simulated software P-256 main key', genesis, verified, pudgeSnapshot, owner:lock.hash(),
      signingTransport:pudgeSnapshot?'CCC raw transaction popup with offline fixture response':'software assertion fixture',
      rejection:{type:'simulated decision',beforeBuyHash:buyHash}, restart, receipts,
    },null,2),{flag:'wx'});
  });
}
