/** Runs the built order and vault contracts against every plain token profile the product accepts.
 * The published 2026-12 contracts carried a mistyped Pudge xUDT type hash, which only a "type" profile reveals.
 * Usage: node --experimental-strip-types qualify-token-profiles.mjs <build directory> <ckb-debugger> [expected failing profile]
 * Reads the public token binaries from Pudge. Nothing is signed or sent. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { buildVaultExit, buildVaultPublication, buildVaultSweep, quoteMakerVault } from "../../../apps/trade-testnet/lib/v2-engine/maker-vault.ts";
import { buildFundedExit, buildFundedOrders, buildFundedSweep, quoteFundedOrder } from "../../../apps/trade-testnet/lib/v2-engine/funded-orders.ts";
import { attachCollectorFees, collectorLock } from "../../../apps/trade-testnet/lib/v2-engine/fee-collector.ts";

const { ccc } = createRequire(new URL("../../../apps/trade-testnet/package.json", import.meta.url))("@ckb-ccc/core");
const [build, debug, expectedFailure] = process.argv.slice(2);
assert(build && debug, "Pass the contract build directory and ckb-debugger");
const unit = 100_000_000n, work = mkdtempSync(join(tmpdir(), "brant-token-profiles-"));
const platform = "0xc47b33f79bb3439876bf5be3af7d790eca8ae73779346297b5290ad73e4436ca";
const fee = { rate: 30n, communityShare: 2000n };
const collectorCode = ccc.hashCkb(readFileSync(join(build, "fee_collector")));
const rpc = async (method, params) => (await (await fetch("https://testnet.ckb.dev/", { method: "POST",
  headers: { "content-type": "application/json" }, body: JSON.stringify({ id: 1, jsonrpc: "2.0", method, params }) })).json()).result;
const script = value => ccc.Script.from(value), raw = value => value ? { code_hash: value.codeHash, hash_type: value.hashType, args: value.args } : null;
const hex = value => ccc.numToHex(value);
const publicCode = async (txHash) => {
  const { cell } = await rpc("get_live_cell", [{ tx_hash: txHash, index: "0x0" }, true]);
  return { outPoint: { tx_hash: txHash, index: "0x0" }, output: cell.output, data: cell.data.content };
};
const [xudt, sudt] = await Promise.all(["0xbf6fb538763efec2a70a6a3dcb7242787087e1030c4e7d86585bc63a9d337f5f",
  "0xe12877ebd2c3c364dc46c5c992bcfaf4fee33fa13eebdf82c591fc9825aab769"].map(publicCode));
const typeHash = code => script({ codeHash: code.output.type.code_hash, hashType: code.output.type.hash_type, args: code.output.type.args }).hash();
const args = "0x" + "a7".repeat(32);
const profiles = { "xudt type": [xudt, typeHash(xudt), "type"], "xudt data1": [xudt, ccc.hashCkb(xudt.data), "data1"],
  "sudt type": [sudt, typeHash(sudt), "type"], "sudt data1": [sudt, ccc.hashCkb(sudt.data), "data1"] };
const wallet = tag => script({ codeHash: "0x" + "9b".repeat(32), hashType: "type", args: "0x" + tag.repeat(20) });
const maker = wallet("11"), taker = wallet("22");
let serial = 0;
const point = () => ({ txHash: "0x" + (++serial).toString(16).padStart(64, "0"), index: "0x0" });
const plain = (lock, ckb) => ({ outPoint: point(), lock, type: undefined, data: "0x", capacity: ckb * unit });
const tokens = (lock, type, amount) => ({ outPoint: point(), lock, type, data: ccc.hexFrom(ccc.numLeToBytes(amount, 16)), capacity: 200n * unit });
// Publication fixes slot zero, so the published cell is output zero of a made up transaction.
const publish = (draft) => ({ ...draft.tx.outputs[0], outPoint: point(), lock: draft.tx.outputs[0].lock, type: draft.tx.outputs[0].type,
  capacity: draft.tx.outputs[0].capacity, data: draft.tx.outputsData[0], opening: draft.openings[0] });

const jobs = [];
/** Queues one contract run. Every run happens together at the end, six at a time. */
async function execute(contract, draft, code, change = {}) {
  const { tx } = draft, inputs = [...draft.inputs];
  const mock = { mock_info: {
    inputs: tx.inputs.map((input, at) => ({ input: { previous_output: { tx_hash: input.previousOutput.txHash, index: hex(input.previousOutput.index) }, since: "0x0" },
      output: { capacity: hex(inputs[at].capacity), lock: raw(inputs[at].lock), type: raw(inputs[at].type) }, data: inputs[at].data, header: null })),
    cell_deps: [{ cell_dep: { out_point: code.outPoint, dep_type: "code" }, output: code.output, data: code.data, header: null }], header_deps: [] },
    tx: { version: "0x0", cell_deps: [{ out_point: code.outPoint, dep_type: "code" }], header_deps: [],
      inputs: [], outputs: tx.outputs.map(output => ({ capacity: hex(output.capacity), lock: raw(output.lock), type: raw(output.type) })),
      outputs_data: [...tx.outputsData], witnesses: [...tx.witnesses] } };
  const own = { tx_hash: "0x" + "c0".repeat(32), index: "0x0" };
  mock.mock_info.cell_deps.push({ cell_dep: { out_point: own, dep_type: "code" }, output: { capacity: hex(50_000n * unit), lock: raw(maker), type: null },
    data: ccc.hexFrom(readFileSync(join(build, contract))), header: null });
  mock.tx.cell_deps.push({ out_point: own, dep_type: "code" });
  mock.tx.inputs = mock.mock_info.inputs.map(row => row.input);
  change.edit?.(mock);
  const file = join(work, `${++serial}.json`);
  writeFileSync(file, JSON.stringify(mock));
  jobs.push([contract, file]);
  return jobs.length - 1;
}

const results = [];
async function check(name, expected, actual) {
  results.push({ name, expected, job: await actual });
}
const charged = (draft, engine, quote, collector) => attachCollectorFees(draft, { engine, codeHash: collectorCode, owner: taker, platformOwner: platform,
  ...fee, charges: [{ payer: 0, grossBefore: quote.grossBefore, grossAfter: quote.grossAfter, platform: collector }] });

async function profile(name, [code, codeHash, hashType]) {
  const type = script({ codeHash, hashType, args });
  for (const charge of [false, true]) for (const vault of [true, false]) {
    const contract = (vault ? "maker_vault" : "funded_order") + (charge ? "_fee" : ""), label = `${name} / ${contract}`;
    const own = ccc.hashCkb(readFileSync(join(build, contract)));
    const base = { codeHash: own, type, deps: [], fee: 100_000n };
    const settle = (draft, quote) => charge ? charged(draft, vault ? "vault" : "order", quote,
      { ...plain(collectorLock(collectorCode, platform, "0x" + "55".repeat(32)), 200n) }) : draft;
    for (const side of ["ask", "bid"]) {
      const funds = [plain(maker, 2_000n), tokens(maker, type, 1_000n * unit)];
      const wallets = () => side === "ask" ? [plain(taker, 3_000n)] : [plain(taker, 3_000n), tokens(taker, type, 500n * unit)];
      let live, trade, exit;
      if (vault) {
        const levels = [{ side, total: 100n * unit, remaining: 100n * unit, quote: 50n * unit }];
        const published = buildVaultPublication({ ...base, owner: maker, wallet: funds, levels });
        live = { cell: publish(published), book: published.book };
        trade = quantity => settle(buildVaultSweep({ ...base, owner: taker, wallet: wallets(), fills: [{ live, quantities: [quantity] }] }),
          quoteMakerVault(live, [quantity], own, type));
        exit = () => buildVaultExit({ ...base, owner: maker, wallet: [plain(maker, 500n)], live });
      } else {
        const published = buildFundedOrders({ ...base, owner: maker, wallet: funds, compact: true, orders: [{ type, side, quantity: 100n * unit, quote: 50n * unit }] });
        live = publish(published);
        trade = quantity => settle(buildFundedSweep({ ...base, owner: taker, wallet: wallets(), fills: [{ cell: live, type, quantity }] }),
          quoteFundedOrder(live, own, type, quantity));
        exit = () => buildFundedExit({ ...base, owner: maker, wallet: [plain(maker, 500n)], recover: [live] });
      }
      const word = side === "ask" ? "buy" : "sell", part = trade(40n * unit);
      await Promise.all([
        check(`${label} ${word} part`, "pass", execute(contract, part, code)),
        check(`${label} ${word} all`, "pass", execute(contract, trade(100n * unit), code)),
        check(`${label} ${word} close`, "pass", execute(contract, exit(), code)),
        check(`${label} ${word} underpays maker`, "refuse", execute(contract, part, code, { edit: mock => { mock.tx.outputs[0].capacity = hex(BigInt(mock.tx.outputs[0].capacity) - 1n); } })),
        check(`${label} ${word} creates tokens`, "refuse", execute(contract, part, code, { edit: mock => {
          const at = mock.tx.outputs.findLastIndex(output => output.type); mock.tx.outputs_data[at] = ccc.hexFrom(ccc.numLeToBytes(ccc.numLeFromBytes(mock.tx.outputs_data[at]) + 1n, 16)); } })),
        check(`${label} ${word} closed by a stranger`, "refuse", execute(contract, exit(), code, { edit: mock => { mock.mock_info.inputs[1].output.lock = raw(taker); } })),
        ...(hashType === "type" ? [check(`${label} ${word} swapped token program`, "refuse",
          execute(contract, part, code, { edit: mock => { mock.mock_info.cell_deps[0].data += "00"; } }))] : []),
      ]);
    }
  }
}
await Promise.all(Object.entries(profiles).map(([name, pins]) => profile(name, pins)));
// Windows builds the cases and runs the Linux debugger through WSL.
const windows = process.platform === "win32";
const path = value => windows ? value.replace(/^([A-Za-z]):/, (_, drive) => `/mnt/${drive.toLowerCase()}`).replaceAll("\\", "/") : value;
const command = `cat "$1" | xargs -P 6 -L 1 sh -c 'timeout 20 "$0" --tx-file "$2" --cell-index 0 --cell-type input --script-group-type lock --bin "$1" </dev/null > "$2.out" 2>&1 || true'`;
writeFileSync(join(work, "jobs"), jobs.map(([contract, file]) => [debug, path(join(build, contract)), path(file)].join(" ") + "\n").join(""));
const shell = ["bash", "-c", command, "bash", path(join(work, "jobs"))];
const batch = spawnSync(windows ? "wsl.exe" : shell[0], windows ? ["-d", process.env.WSL_DISTRO ?? "Ubuntu", "-e", ...shell] : shell.slice(1),
  { stdio: ["ignore", "inherit", "inherit"], timeout: 90_000 });
assert.equal(batch.status, 0, "The contract batch did not finish");
for (const row of results) {
  const output = readFileSync(jobs[row.job][1] + ".out", "utf8"), result = /Run result: (-?\d+)/.exec(output);
  assert(result, `${row.name}: no result: ${output.slice(0, 300)}`);
  row.code = Number(result[1]);
  row.ok = (row.code === 0) === (row.expected === "pass");
}
const failed = results.filter(row => !row.ok);
for (const row of failed) console.log("FAIL", row.name, "-> exit code", row.code);
console.log(`${results.length - failed.length} of ${results.length} checks as expected`);
if (expectedFailure) assert(failed.length && failed.every(row => row.name.startsWith(expectedFailure)), "The failures differ from the known defect");
else assert.equal(failed.length, 0);
