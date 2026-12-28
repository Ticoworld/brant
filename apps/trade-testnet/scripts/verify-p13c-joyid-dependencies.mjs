import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {ccc} from '@ckb-ccc/core';
import {PUDGE_GATE2_GENESIS} from '../lib/v2-engine/pudge-public-registry.ts';

// The isolated candidate checks both hashes in wallet-v1/owner_profiles.h.
const pins = [
  ['d23761b364210735c19c60561d213fb3beae2fd6172743719eff6920e020baac', 'd2c0f2f621a337007e046f0ed65f8fe29112c32a00ea1e43c2f8059fd42ca6d7'],
  ['9a93803da5f8a3d11d47ca04b5a12109b840409febbf4a37c72aabb6a69c1bda', 'b9a07a8f9b6c30e3a86351ad229882d79920d81b7f81967045445cbcf22ddbf2'],
  ['13f8e9fe476346f10c0a85cd3817e3488313efaa40efcbe352e415da4db711fa', 'b511b5400d7adc48c027b513e22d6ebd058519b2f128c9562b1e6a7ba36dfe84'],
  ['70678dc6e21d4fd8ed59d464db31c517d665489be546a2831f093d48d6ea5ad0', 'be1a3fd8ce6b89f05c9016e2d507d34d424adc54733d3ccffba109b0db61d65b'],
  ['f234b81ed08fb76e1a6afed4d7902d5925e0fae92dd5a585094a18fbc187842c', 'a638f65f650bdac13bf91134ed7eec8feded1dac5e6add9e26cf658b2a693066'],
];

const snapshotDataHashes = [
  '7821abbf9119f9accc9ba81c4f5d90b69afc4efeaf5886ecf31b2198b10806b7',
  '497beeb6346d53dc7217231e7de9749a1e163973e1227976117c3ebea82ae9e8',
];

export async function verifyJoyIdDependencies(rpc, genesis, {localGenesisTypes=false, pudgeSnapshot=false} = {}) {
  if (pudgeSnapshot && !localGenesisTypes) throw Error('Pudge snapshot requires isolated genesis Type IDs');
  if (!/^0x[0-9a-f]{64}$/.test(genesis) || genesis === PUDGE_GATE2_GENESIS ||
      await rpc('get_block_hash', ['0x0']) !== genesis) throw Error('JoyID preflight requires the expected isolated genesis');
  const [tip, indexed] = await Promise.all([rpc('get_tip_header'), rpc('get_indexer_tip')]);
  if (tip.hash !== indexed.block_hash || tip.number !== indexed.block_number) throw Error('Isolated JoyID indexer is behind the node');

  // CCC supplies the descriptors, while the candidate pins their full type hashes.
  const known = await new ccc.ClientPublicTestnet().getKnownScript(ccc.KnownScript.JoyId);
  if (known.codeHash !== '0x' + pins[0][0] || known.hashType !== 'type' || known.cellDeps.length !== pins.length) {
    throw Error('CCC JoyID descriptor differs from the candidate profile');
  }
  const local = localGenesisTypes ? await rpc('get_block_by_number', ['0x0']) : undefined;
  if (localGenesisTypes && local?.header?.hash !== genesis) throw Error('Unexpected JoyID fixture genesis block');
  const dependencies = await Promise.all(pins.map(async ([typeHash, archivedDataHash], index) => {
    const dataHash = (pudgeSnapshot && snapshotDataHashes[index]) || archivedDataHash;
    const descriptor = known.cellDeps[index];
    const historicalType = ccc.Script.from(descriptor.type);
    if (historicalType.hash() !== '0x' + typeHash || descriptor.cellDep.depType !== 'code') throw Error(`Invalid JoyID dependency ${index} descriptor`);
    let type = historicalType;
    let genesisPoint;
    if (local) {
      const cellbase = local.transactions[0];
      const matching = cellbase.outputs_data.flatMap((data, position) => ccc.hashCkb(data) === '0x' + dataHash ? [position] : []);
      if (matching.length !== 1) throw Error(`Expected a single pinned JoyID executable ${index} in genesis`);
      const raw = cellbase.outputs[matching[0]].type;
      if (raw?.code_hash !== historicalType.codeHash || raw.hash_type !== 'type' ||
          !/^0x[0-9a-f]{64}$/.test(raw.args)) throw Error(`JoyID genesis executable ${index} has no native Type ID`);
      type = ccc.Script.from({codeHash: raw.code_hash, hashType: raw.hash_type, args: raw.args});
      genesisPoint = {tx_hash:cellbase.hash,index:ccc.numToHex(matching[0])};
    }
    const script = {code_hash: type.codeHash, hash_type: type.hashType, args: type.args};
    const page = await rpc('get_cells', [{script, script_type: 'type', script_search_mode: 'exact'}, 'asc', '0x2']);
    if (page.objects.length !== 1) throw Error(`Expected one live isolated JoyID dependency at index ${index}, found ${page.objects.length}`);
    const point = page.objects[0].out_point;
    if (genesisPoint && (point.tx_hash !== genesisPoint.tx_hash || point.index !== genesisPoint.index)) {
      throw Error(`JoyID dependency ${index} no longer resolves to its isolated genesis cell`);
    }
    const [row, live] = await Promise.all([rpc('get_transaction', [point.tx_hash]), rpc('get_live_cell', [point, true])]);
    if (row?.tx_status?.status !== 'committed' || !row.tx_status.block_number ||
        await rpc('get_block_hash', [row.tx_status.block_number]) !== row.tx_status.block_hash) {
      throw Error(`JoyID dependency ${index} is outside canonical history`);
    }
    const cell = live?.cell;
    const actualType = cell?.output?.type;
    if (live?.status !== 'live' || actualType?.code_hash !== script.code_hash ||
        actualType.hash_type !== script.hash_type || actualType.args !== script.args ||
        !cell.data?.content || ccc.hashCkb(cell.data.content) !== '0x' + dataHash) {
      throw Error(`JoyID dependency ${index} differs from the candidate type or executable pin`);
    }
    return {outPoint: {txHash: point.tx_hash, index: point.index}, depType: 'code', typeHash: type.hash(), dataHash: '0x' + dataHash};
  }));
  if (new Set(dependencies.map(dep => dep.typeHash)).size !== pins.length) throw Error('JoyID dependency Type IDs are not distinct');
  if (await rpc('get_block_hash', [tip.number]) !== tip.hash || (await rpc('get_tip_header')).hash !== tip.hash) {
    throw Error('Chain tip changed during JoyID dependency verification');
  }
  return {genesis, tip, lockCodeHash: dependencies[0].typeHash, localGenesisTypes, dependencies};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , configFile, outputFile, mode] = process.argv;
  if (!configFile || !outputFile) throw Error('Usage: node --experimental-strip-types verify-p13c-joyid-dependencies.mjs <isolated-config.json> <new-report.json> [--local-genesis-types]');
  if (mode && mode !== '--local-genesis-types') throw Error('Unknown JoyID dependency verification mode');
  const {endpoint, genesis} = JSON.parse(readFileSync(configFile, 'utf8'));
  const url = new URL(endpoint);
  if (url.protocol !== 'http:' || !['127.0.0.1','localhost','[::1]'].includes(url.hostname) ||
      url.username || url.password || url.search || url.hash) throw Error('JoyID preflight requires loopback HTTP');
  const rpc = async (method, params = []) => {
    const response = await fetch(url, {
      method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params}), signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw Error(`JoyID dependency RPC returned HTTP ${response.status}`);
    const body = await response.json();
    if (body.error) throw Error(`JoyID dependency RPC failed for ${method}`);
    return body.result;
  };
  const report = await verifyJoyIdDependencies(rpc, genesis, {localGenesisTypes: mode === '--local-genesis-types'});
  writeFileSync(outputFile, JSON.stringify(report, null, 2) + '\n', {flag: 'wx'});
  console.log(outputFile);
}
