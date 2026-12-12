import assert from 'node:assert/strict';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {changeCapacity,IsolatedOmniClient,isolatedOmni,isIsolatedOmni,verifyIsolatedOmniSignature} from '../lib/v2-engine/isolated-omnilock.ts';

const client=new IsolatedOmniClient();
assert.equal((await client.getHeaderByNumber(0))?.hash,isolatedOmni.genesis);
const dep=await client.getKnownScript(ccc.KnownScript.OmniLock);
assert.equal(dep.codeHash,isolatedOmni.codeHash);

const sell=await client.getTransaction('0x3b428edd210b8e140e95e679e64f3caa7a83ae48ba67ad207ddd0de9d7cefcd4');
assert.equal(sell?.status,'committed');
const signed=sell!.transaction;
const owner=(await signed.inputs[4].getCell(client)).cellOutput.lock;
assert(isIsolatedOmni(owner,isolatedOmni.genesis));
assert(!isIsolatedOmni(owner,'0x'+'0'.repeat(64)));
assert.equal(changeCapacity(owner),6_300_000_000n);
const standard=owner.clone();
standard.hashType='type';
standard.codeHash='0xf329effd1c475a2978453c8600e1eaf0bc2087ee093c3ee64cc96ec6847752cb';
assert(!isIsolatedOmni(standard,isolatedOmni.genesis));
assert.notEqual(standard.hash(),owner.hash());

const reviewed=signed.clone();
reviewed.witnesses[4]='0x';
await verifyIsolatedOmniSignature(reviewed,signed,owner,4,client);
const mutated=signed.clone();
mutated.witnesses[5]='0x';
await assert.rejects(verifyIsolatedOmniSignature(reviewed,mutated,owner,4,client),/changed/);
const forged=signed.clone();
const witness=forged.getWitnessArgs(4)!;
witness.lock=ccc.hexFrom(witness.lock!.slice(0,42)+'00'.repeat(65));
forged.setWitnessArgs(4,witness);
await assert.rejects(verifyIsolatedOmniSignature(reviewed,forged,owner,4,client));
assert.equal(cccA.JsonRpcTransformers.transactionFrom(signed).outputs.length,5);
console.log('Isolated OmniLock identity, capacity, historical signature, and rejection checks passed');
