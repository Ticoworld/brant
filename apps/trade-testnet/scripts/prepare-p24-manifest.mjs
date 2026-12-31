import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { ccc } from "@ckb-ccc/core";
import { prepareCodeDeployment } from "../lib/v2-engine/deployment.ts";
import { PUDGE_GATE2_GENESIS } from "../lib/v2-engine/pudge-public-registry.ts";

const [root, readings, out] = process.argv.slice(2);
if (!root || !readings || !out) throw Error("Pass the double-build root, Pudge read-only report and new manifest path");
const definitions = [
  ["collector", "books/fee_collector"], ["community", "books/community_registration"],
  ["standaloneFee", "books/funded_order_fee"], ["vaultFee", "books/maker_vault_fee"],
  ["collectorMarket", "collector/market_lock"], ["collectorCustody", "collector/custody_lock"],
  ["collectorInitializer", "collector/market_initializer"],
  ["standalone", "books/funded_order"], ["vault", "books/maker_vault"],
  ["launchMarket", "fallback/market_lock"], ["launchCustody", "fallback/custody_lock"],
  ["launchInitializer", "fallback/market_initializer"],
];
const reading = JSON.parse(readFileSync(readings, "utf8"));
assert.equal(reading.genesis, PUDGE_GATE2_GENESIS);
const { script: owner } = await ccc.Address.fromString(reading.deployer.address, new ccc.ClientPublicTestnet());
assert.equal(owner.hash(), reading.deployer.lockHash);
const binaries = definitions.map(([name, file], index) => {
  const data = readFileSync(join(root, "a", file));
  assert(data.equals(readFileSync(join(root, "b", file))), `Nonreproducible binary ${file}`);
  const expectedDataHash = ccc.hashCkb(data);
  return { name, file, data: ccc.hexFrom(data), expectedDataHash, hashType: "data1", bytes: data.length,
    sha256: createHash("sha256").update(data).digest("hex"), deployment: { txHash: null, index: ccc.numToHex(index) },
    occupiedShannons: BigInt(data.length + 61) * 100_000_000n };
});
const unit = 100_000_000n;
const candidates = reading.deployer.plainLiveCells.map(({ outPoint, capacity }) => ({
  outPoint: { txHash: outPoint.tx_hash, index: outPoint.index }, capacity: BigInt(capacity), lock: owner, data: "0x",
}));
const observed = BigInt(reading.feeRate);
const budget = (set, rate) => {
  const dep = reading.deps.secp;
  const capacity = set.reduce((sum, item) => sum + item.occupiedShannons, 0n);
  const known = prepareCodeDeployment(set, candidates, owner, dep, rate);
  assert.equal(known.status, "insufficient");
  // One hypothetical additional funding input. No hash or raw draft is exported.
  const added = prepareCodeDeployment(set, [{ ...candidates[0], outPoint: { txHash: "0x" + "00".repeat(32), index: "0x0" },
    capacity: capacity + 100n * unit }], owner, dep, rate);
  assert.equal(added.status, "review");
  return { rate, occupiedShannons: capacity, minimumChangeShannons: 61n * unit,
    feeWithCurrentInputCountShannons: known.fee, shortfallAtCurrentInputCountShannons: known.deficit,
    oneInputSerializedBytes: added.size, oneInputFeeShannons: added.fee };
};
const primary = binaries.slice(0, 7);
const { deployer, incident, historicalJoyFeeSizing, ...network } = reading;
const report = { status: "draft-unpublished", sourceBaseline: "24d99c4", ...network,
  publication: null, feePolicy: { platform: owner.hash(), approval: "pending", rateBps: 30, communityBps: 2000 },
  contracts: binaries.map(({ data: _, ...item }) => item),
  funding: { deployer, primaryOnly: budget(primary, observed), allProfiles: budget(binaries, observed),
    allProfilesAt20000: budget(binaries, 20_000n) }, incident, historicalJoyFeeSizing };
writeFileSync(out, JSON.stringify(report, (_, value) => typeof value === "bigint" ? value.toString() : value, 2) + "\n", { flag: "wx" });
