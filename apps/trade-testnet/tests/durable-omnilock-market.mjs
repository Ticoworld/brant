import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {runSharedLaunch as launch} from './atomic-market-v2-custom-native.mjs';

const require = createRequire(import.meta.url);
const {Wallet} = createRequire(require.resolve('@ckb-ccc/core'))('ethers');
const unit = 100_000_000n;
const fee = 1_000_000n;
const pinned = '0x6b29b6f10346b43c540e53806ba88ba0fe3a0c3a29d7448ef555840c8f8318fa';
const publicGenesis = '0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606';
const rpcTx = tx => cccA.JsonRpcTransformers.transactionFrom(tx);
const scriptHash = script => ccc.Script.from(script).hash();

export async function runSharedLaunch(context) {
  const {rpc, genesis, wallets, locks, tx, cell, sign, commit, makeProof, le, deps, secp, out} = context;
  assert.notEqual(genesis, publicGenesis);
  assert.equal(await rpc('get_block_hash', ['0x0']), genesis);
  const binary = readFileSync(process.env.BRANT_TEST_OMNI_BINARY);
  assert.equal(ccc.hashCkb(binary), pinned);
  const ownerWallet = Wallet.createRandom();
  const lock = ccc.Script.from({codeHash:pinned, hashType:'data1', args:`0x12${ownerWallet.address.slice(2).toLowerCase()}00`});
  const issuer = wallets[1];
  const type = ccc.Script.from({
    codeHash:'0x00000000000000000000000000000000000000000000000000545950455f4944', hashType:'type',
    args:ccc.hashCkb(ccc.bytesConcat(ccc.CellInput.from({previousOutput:issuer.outPoint, since:0n}).toBytes(), le(0n))),
  });
  const code = ccc.hexFrom(binary);
  const codeCapacity = type => BigInt(ccc.CellOutput.from({capacity:0n, lock:locks[1], type}).occupiedSize + binary.length) * unit;
  const issued = await commit('publish_type_id_and_fund_data_lock',sign(tx([issuer],[
    cell(codeCapacity(type),locks[1],type,code), cell(260n*unit,lock),
    cell(issuer.capacity-codeCapacity(type)-260n*unit-fee,locks[1]),
  ]),[issuer],[1]));
  const [vendorCode, funding, sponsor] = issued;
  let executable = vendorCode;
  let signerInputs;
  class IsolatedClient extends ccc.ClientPublicTestnet {
    async getKnownScript(script) {
      if(script===ccc.KnownScript.OmniLock)return {codeHash:pinned,hashType:'data1',cellDeps:[{cellDep:secp},{cellDep:{outPoint:executable.outPoint,depType:'code'}}]};
      if(script===ccc.KnownScript.PWLock)return {codeHash:'0x58c5f491aba6d61678b7cf7edf4910b1f5e00ec0cde2f42e0abb4fd9aff25a63',hashType:'type',cellDeps:[]};
      throw Error('Unknown isolated script');
    }
    async getCell(point) {
      const match = signerInputs.find(input=>ccc.OutPoint.from(point).eq(input.outPoint));
      assert(match, 'Unknown signer input');
      const {outPoint,lock,type,capacity,data} = match;
      return ccc.Cell.from({outPoint,cellOutput:{lock,type,capacity},outputData:data});
    }
  }
  class DisposableSigner extends ccc.SignerEvm {
    async getEvmAccount(){return ownerWallet.address.toLowerCase();}
    async signMessageRaw(message){assert.match(message,/^CKB transaction: 0x[0-9a-f]{64}$/);return ownerWallet.signMessage(message);}
  }
  const signer = new DisposableSigner(new IsolatedClient());
  const encode = transaction => {
    const json=rpcTx(transaction);
    return {
      version:json.version, cellDeps:json.cell_deps.map(d=>({depType:d.dep_type==='dep_group'?'depGroup':'code',outPoint:{txHash:d.out_point.tx_hash,index:d.out_point.index}})),
      headerDeps:json.header_deps, inputs:json.inputs.map(i=>({since:i.since,previousOutput:{txHash:i.previous_output.tx_hash,index:i.previous_output.index}})),
      outputs:transaction.outputs.map(o=>({capacity:'0x'+o.capacity.toString(16),lock:o.lock,...(o.type?{type:o.type}:{})})),
      outputsData:json.outputs_data,witnesses:json.witnesses,
    };
  };
  function governanceDeps(includeMarket){return [
    ...(includeMarket?[deps.market_smt,deps.marker_candidate]:[]),deps.custody_smt,deps.custody_marker,deps.xudt,
  ];}
  async function settle(label, transaction, inputs, walletWitness, secpRole) {
    signerInputs=inputs;
    const reviewed=await signer.prepareTransaction(ccc.Transaction.from(transaction));
    const signed=await signer.signOnlyTransaction(reviewed.clone());
    assert.equal(signed.hash(),reviewed.hash());
    assert.notEqual(signed.witnesses[walletWitness],reviewed.witnesses[walletWitness]);
    assert.deepEqual(signed.witnesses.map((w,i)=>i===walletWitness?'0x':w),reviewed.witnesses.map((w,i)=>i===walletWitness?'0x':w));
    assert(signed.estimateFee(2000n)<=fee);
    const next=encode(signed);
    return commit(label,secpRole===undefined?next:sign(next,inputs,[secpRole]));
  }
  return launch(context,async ({state,leaf,domain,market,marker,token,custody,cm,iv,data,md,cd,record,receipts,supply})=>{
    const omni={owner:lock.hash(),balance:1n,revision:1n};
    const secpNext={...leaf,balance:8n,revision:1n};
    const batch=makeProof(domain,2,[leaf],[omni,secpNext]);
    const batchInputs=[...state.slice(0,4),funding,state[4]];
    const cost=17n*unit, nextCost=19n*unit, half=fee/2n;
    const batchTx=tx(batchInputs,[
      cell(state[0].capacity+cost+nextCost,market,token,iv(1225n)),cell(state[1].capacity,market,marker,md),
      cell(state[2].capacity,custody,token,data(9n,batch.root)),cell(state[3].capacity,custody,cm,cd),
      cell(funding.capacity-cost-half,lock),cell(state[4].capacity-nextCost-half,locks[0]),
    ],governanceDeps(true));
    batchTx.headerDeps=[genesis];
    batchTx.witnesses.push(batch.witness,ccc.hexFrom(Buffer.concat([le(1n),le(cost),le(half),le(1n),le(nextCost),le(half)])));
    state=await settle('mixed_omni_secp_batch_buy',batchTx,batchInputs,4,0);
    await record('mixedBatch',state);

    const bought={...omni,balance:2n,revision:2n};
    const sold={...bought,balance:1n,revision:3n};
    for(const {next,op,label,price,inventory,held} of [
      {next:bought,op:1,label:'omni_buy',price:21n*unit,inventory:1224n,held:10n},
      {next:sold,op:4,label:'omni_sell',price:21n*unit,inventory:1225n,held:9n},
    ]){
      const previous=op===1?omni:bought;
      const proof=makeProof(domain,op,[previous,secpNext],[next],op===1?Buffer.alloc(0):Buffer.concat([le(1n),le(price)]));
      const inputs=state.slice(0,5);
      const delta=op===1?price:-price;
      const trade=tx(inputs,[cell(state[0].capacity+delta,market,token,iv(inventory)),cell(state[1].capacity,market,marker,md),
        cell(state[2].capacity,custody,token,data(held,proof.root)),cell(state[3].capacity,custody,cm,cd),cell(state[4].capacity-delta-fee,lock)],governanceDeps(true));
      trade.headerDeps=[genesis];
      trade.witnesses.push(proof.witness);
      state=await settle(label,trade,inputs,4);
      await record(label,state);
    }

    const [replacement] = await commit('upgrade_vendor_type_id',sign(tx([vendorCode],[
      cell(vendorCode.capacity-fee,locks[1],type,'0x01'),
    ]),[vendorCode],[1]));
    const old=await rpc('get_live_cell',[{tx_hash:vendorCode.outPoint.txHash,index:vendorCode.outPoint.index},false]);
    assert.notEqual(old.status,'live');
    assert.equal(scriptHash(replacement.type),type.hash());
    const [copy] = await commit('republish_exact_code_without_vendor_type_id',sign(tx([sponsor],[
      cell(codeCapacity(undefined),locks[1],undefined,code),cell(sponsor.capacity-codeCapacity(undefined)-fee,locks[1]),
    ]),[sponsor],[1]));
    executable=copy;

    const proof=makeProof(domain,5,[sold,secpNext],[{...sold,balance:0n,revision:4n}]);
    const inputs=[state[2],state[3],state[4]];
    const amount=ccc.hexFrom(le(1n,16));
    const occupied=BigInt(ccc.CellOutput.from({capacity:0n,lock,type:token}).occupiedSize+ccc.bytesFrom(amount).length)*unit;
    const withdraw=tx(inputs,[cell(state[2].capacity,custody,token,data(8n,proof.root)),cell(state[3].capacity,custody,cm,cd),
      cell(occupied,lock,token,amount),cell(state[4].capacity-occupied-fee,lock)],governanceDeps(false));
    withdraw.witnesses.push(proof.witness);
    const withdrawn=await settle('omni_withdraw_after_vendor_upgrade',withdraw,inputs,2);
    await record('withdrawalAfterUpgrade',withdrawn);
    assert.equal(1225n+8n+1n,supply);
    writeFileSync(join(out,'durable-omnilock-market.json'),JSON.stringify({genesis,codeHash:pinned,owner:scriptHash(lock),
      scripts:{custody,token},supply:String(supply),inventory:'1225',custody:'8',external:'1',withdrawalCapacity:String(occupied),
      upgrade:replacement.outPoint,republishedCode:copy.outPoint,receipts},null,2));
  });
}
