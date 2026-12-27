import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ccc} from '@ckb-ccc/core';
import {verifyJoyIdDependencies} from '../scripts/verify-p13c-joyid-dependencies.mjs';

const archive = process.argv[2];
assert(archive, 'Pass the retained P1.3-B archive directory');
const genesis = '0x' + '12'.repeat(32);
const tip = {hash: '0x' + '34'.repeat(32), number: '0x8'};
const known = await new ccc.ClientPublicTestnet().getKnownScript(ccc.KnownScript.JoyId);
const cells = known.cellDeps.map((dep, index) => ({
  type: {code_hash: dep.type.codeHash, hash_type: dep.type.hashType, args: dep.type.args},
  data: {content: ccc.hexFrom(readFileSync(join(archive, 'wallet-dependencies', `JoyId-${index}.bin`)))},
  point: {tx_hash: '0x' + String(index + 1).repeat(64), index: '0x0'},
}));

const mock = (override = {}) => async (method, params = []) => {
  if (method in override) return override[method](params);
  switch (method) {
    case 'get_tip_header': return tip;
    case 'get_indexer_tip': return {block_hash: tip.hash, block_number: tip.number};
    case 'get_block_hash': return params[0] === '0x0' ? genesis : tip.hash;
    case 'get_cells': return {objects: cells.filter(c => c.type.args === params[0].script.args).map(c => ({out_point: c.point}))};
    case 'get_transaction': return {tx_status: {status: 'committed', block_number: tip.number, block_hash: tip.hash}};
    case 'get_live_cell': {
      const c = cells.find(c => c.point.tx_hash === params[0].tx_hash);
      return {status: 'live', cell: {output: {type: c.type}, data: c.data}};
    }
    default: throw Error(`Unexpected RPC method ${method}`);
  }
};

const verified = await verifyJoyIdDependencies(mock(), genesis);
assert.deepEqual(verified.dependencies.map(dep => dep.outPoint.txHash), cells.map(cell => cell.point.tx_hash));
await assert.rejects(verifyJoyIdDependencies(mock({get_cells: () => ({objects: []})}), genesis), /found 0/);
await assert.rejects(verifyJoyIdDependencies(mock({get_cells: () => ({objects: [{}, {}]})}), genesis), /found 2/);
await assert.rejects(verifyJoyIdDependencies(mock({get_transaction: () => ({tx_status: {status: 'pending'}})}), genesis), /canonical history/);
await assert.rejects(verifyJoyIdDependencies(mock({
  get_live_cell: ([point]) => {
    const c = cells.find(cell => cell.point.tx_hash === point.tx_hash);
    return {status: 'live', cell: {output: {type: c.type}, data: {content: '0x01'}}};
  },
}), genesis), /executable pin/);
await assert.rejects(verifyJoyIdDependencies(mock(), '0x' + 'ff'.repeat(32)), /isolated genesis/);
console.log('JoyID dependency checks passed against retained bytes and simulated RPC responses.');
