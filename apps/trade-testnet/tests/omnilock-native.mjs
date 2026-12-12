import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';

const require = createRequire(import.meta.url);
const {Wallet} = createRequire(require.resolve('@ckb-ccc/core'))('ethers');
const unit = 100_000_000n;
const fee = 1_000_000n;
const pinnedCode = '0x6b29b6f10346b43c540e53806ba88ba0fe3a0c3a29d7448ef555840c8f8318fa';
const publicGenesis = '0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606';

export async function runSharedLaunch({rpc, genesis, wallets, locks, cell, tx, sign, commit, le, out, secp}) {
  assert.notEqual(genesis, publicGenesis);
  assert.equal(await rpc('get_block_hash', ['0x0']), genesis);
  const binary = readFileSync(process.env.BRANT_TEST_OMNI_BINARY);
  assert.equal(ccc.hashCkb(binary), pinnedCode);

  // Issue a fresh local Type ID for the byte-exact published executable.
  const source = wallets[0];
  const firstInput = ccc.CellInput.from({previousOutput: source.outPoint, since: 0n});
  const typeId = ccc.Script.from({
    codeHash: '0x00000000000000000000000000000000000000000000000000545950455f4944',
    hashType: 'type', args: ccc.hashCkb(ccc.bytesConcat(firstInput.toBytes(), le(0n))),
  });
  const codeCapacity = BigInt(ccc.CellOutput.from({capacity:0n, lock:locks[0], type:typeId}).occupiedSize + binary.length) * unit;
  const wallet = Wallet.createRandom();
  const lock = ccc.Script.from({codeHash: typeId.hash(), hashType:'type', args:`0x12${wallet.address.slice(2).toLowerCase()}00`});
  const [code, ownerCell] = await commit('fixture_omnilock_code_and_funding', sign(tx([source], [
    cell(codeCapacity, locks[0], typeId, ccc.hexFrom(binary)),
    cell(250n * unit, lock),
    cell(source.capacity - codeCapacity - 250n * unit - fee, locks[0]),
  ]), [source], [0]));

  class IsolatedClient extends ccc.ClientPublicTestnet {
    async getKnownScript(script) {
      if (script === ccc.KnownScript.OmniLock) return {
        codeHash: lock.codeHash, hashType: 'type',
        cellDeps: [{cellDep: secp}, {cellDep: {outPoint: code.outPoint, depType:'code'}}],
      };
      if (script === ccc.KnownScript.PWLock) return {
        codeHash: '0x58c5f491aba6d61678b7cf7edf4910b1f5e00ec0cde2f42e0abb4fd9aff25a63', hashType: 'type', cellDeps: [],
      };
      throw Error('Unknown isolated script');
    }
    async getCell(point) {
      assert(ccc.OutPoint.from(point).eq(ownerCell.outPoint));
      return ccc.Cell.from({outPoint:ownerCell.outPoint, cellOutput:{lock,capacity:ownerCell.capacity},outputData:'0x'});
    }
  }
  let approvalMessage;
  class DisposableEvmSigner extends ccc.SignerEvm {
    async getEvmAccount() { return wallet.address.toLowerCase(); }
    async signMessageRaw(message) {
      approvalMessage = message;
      return wallet.signMessage(message);
    }
  }
  const signer = new DisposableEvmSigner(new IsolatedClient());
  const reviewed = await signer.prepareTransaction(ccc.Transaction.from({
    inputs:[{previousOutput:ownerCell.outPoint, since:0n}],
    outputs:[{lock, capacity:ownerCell.capacity-fee}], outputsData:['0x'], witnesses:['0x'],
  }));
  const signed = await signer.signOnlyTransaction(reviewed.clone());
  assert.match(approvalMessage, /^CKB transaction: 0x[0-9a-f]{64}$/);
  assert.equal(signed.hash(), reviewed.hash());
  const wire = tx => cccA.JsonRpcTransformers.transactionFrom(tx);
  await assert.rejects(rpc('estimate_cycles', [wire(reviewed)]), /ValidationFailure|Script/);
  const modified = signed.clone();
  modified.outputs[0].capacity -= 1n;
  await assert.rejects(rpc('estimate_cycles', [wire(modified)]), /ValidationFailure|Script/);
  const estimate = await rpc('estimate_cycles', [wire(signed)]);
  const hash = await rpc('send_transaction', [wire(signed), 'passthrough']);
  assert.equal(hash, signed.hash());
  let receipt;
  for (let i = 0; i < 12; ++i) {
    await rpc('generate_block');
    receipt = await rpc('get_transaction', [hash]);
    if (receipt?.tx_status.status === 'committed') break;
  }
  assert.equal(receipt?.tx_status.status, 'committed');
  assert.equal(await rpc('get_block_hash', [receipt.tx_status.block_number]), receipt.tx_status.block_hash);
  writeFileSync(join(out,'omnilock-native.json'),JSON.stringify({genesis, codeHash:pinnedCode, localType:lock.codeHash,
    signer:'CCC SignerEvm with disposable ethers ECDSA key', hash, cycles:estimate.cycles, receipt:receipt.tx_status},null,2));
}
