import { ccc } from "@ckb-ccc/core";
import { PUDGE_GATE2_GENESIS } from "./pudge-public-registry.ts";
import type { FundedRpc } from "./funded-order-recovery.ts";

const dataScripts = [
  "launchMarket", "launchCustody", "launchInitializer", "collectorMarket", "collectorCustody", "collectorInitializer",
  "standalone", "standaloneFee", "vault", "vaultFee", "collector", "community",
] as const;
export type ExchangeCode = typeof dataScripts[number];
export type ExchangeBook = "standalone" | "standaloneFee" | "vault" | "vaultFee";
const hash = /^0x[0-9a-f]{64}$/;
const index = /^0x(?:0|[1-9a-f][0-9a-f]{0,7})$/;
type Point = { txHash: string; index: string };
type Pin = { codeHash: string; hashType: "type" | "data1"; dataHash: string; outPoint: Point };
type GroupPin = { outPoint: Point; dataHash: string };

export type ExchangeManifest = {
  version: 1;
  chain: "ckb_dev";
  genesis: string;
  codes: Record<ExchangeCode, Pin>;
  tokens: Pin[];
  wallets: { secp: GroupPin; omni: Pin; joy: Pin[] };
  feePolicy: { platform: string; rateBps: number; communityBps: number };
};

export function exchangeOutPoint(value: unknown): Point {
  const { txHash, index: output } = (value ?? {}) as Partial<Point>;
  if (typeof txHash !== "string" || !hash.test(txHash) || typeof output !== "string" || !index.test(output)) {
    throw Error("Invalid exchange outpoint");
  }
  return { txHash, index: output };
}

function groupPin(value: unknown): GroupPin {
  const { dataHash, outPoint } = (value ?? {}) as Partial<GroupPin>;
  if (typeof dataHash !== "string" || !hash.test(dataHash)) throw Error("Missing pinned dependency data hash");
  return { dataHash, outPoint: exchangeOutPoint(outPoint) };
}

function scriptPin(value: unknown, dataOnly = false): Pin {
  const { codeHash, hashType } = (value ?? {}) as Partial<Pin>;
  const group = groupPin(value);
  if (typeof codeHash !== "string" || !hash.test(codeHash) || (hashType !== "data1" && hashType !== "type") ||
      (dataOnly && hashType !== "data1") || (hashType === "data1" && codeHash !== group.dataHash)) {
    throw Error("Invalid pinned script identity");
  }
  return { ...group, codeHash, hashType };
}

export function parseExchangeManifest(input: unknown): ExchangeManifest {
  const manifest = (input ?? {}) as Partial<ExchangeManifest>;
  if (manifest.version !== 1 || manifest.chain !== "ckb_dev" || typeof manifest.genesis !== "string" ||
      !hash.test(manifest.genesis) || manifest.genesis === PUDGE_GATE2_GENESIS) throw Error("Expected an isolated exchange manifest");
  const { platform, rateBps, communityBps } = manifest.feePolicy ?? {};
  if (typeof platform !== "string" || !hash.test(platform) || rateBps !== 30 || communityBps !== 2000) {
    throw Error("Manifest differs from the pinned 30 bps collector profile");
  }
  if (!Array.isArray(manifest.tokens) || !manifest.tokens.length || !Array.isArray(manifest.wallets?.joy) ||
      manifest.wallets.joy.length !== 5) throw Error("Missing token or wallet dependencies");
  const codes = Object.fromEntries(dataScripts.map(name => [name, scriptPin(manifest.codes?.[name], true)])) as ExchangeManifest["codes"];
  for (const pair of [["launchMarket", "collectorMarket"], ["standalone", "standaloneFee"], ["vault", "vaultFee"]] as const) {
    if (codes[pair[0]].codeHash === codes[pair[1]].codeHash) throw Error("Fee profiles must pin separate contracts");
  }
  return {
    version: 1, chain: "ckb_dev", genesis: manifest.genesis, codes, tokens: manifest.tokens.map(pin => scriptPin(pin)),
    wallets: { secp: groupPin(manifest.wallets.secp), omni: scriptPin(manifest.wallets.omni, true),
      joy: manifest.wallets.joy.map(pin => scriptPin(pin)) },
    feePolicy: { platform, rateBps, communityBps },
  };
}

export const exchangeCodeDep = (pin: Pin) => ({ outPoint: pin.outPoint, depType: "code" as const });

export async function verifyExchangeManifest(rpc: FundedRpc, manifest: ExchangeManifest) {
  const [genesis, chain] = await Promise.all([rpc("get_block_hash", ["0x0"]), rpc("get_blockchain_info")]);
  if (genesis !== manifest.genesis || chain?.chain !== manifest.chain) throw Error("Wrong isolated exchange chain");
  const { secp, omni, joy } = manifest.wallets;
  await Promise.all([...Object.values(manifest.codes), ...manifest.tokens, secp, omni, ...joy].map(async pin => {
    const { txHash, index } = pin.outPoint;
    const live = await rpc("get_live_cell", [{ tx_hash: txHash, index }, true]);
    if (live?.status !== "live" || ccc.hashCkb(live.cell.data.content) !== pin.dataHash) {
      throw Error(`Pinned dependency ${txHash}:${index} is unavailable or changed`);
    }
    if ("codeHash" in pin && "hashType" in pin && pin.hashType === "type") {
      const type = live.cell.output.type;
      if (!type || ccc.Script.from({ codeHash: type.code_hash, hashType: type.hash_type, args: type.args }).hash() !== pin.codeHash) {
        throw Error(`Pinned dependency ${txHash}:${index} has a different type script`);
      }
    }
  }));
  return manifest;
}
