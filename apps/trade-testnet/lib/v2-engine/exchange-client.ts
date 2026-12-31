import { ccc } from "@ckb-ccc/core";
import { exchangeCodeDep, type ExchangeManifest } from "./exchange-manifest.ts";

export class ExchangeCkbClient extends ccc.ClientPublicTestnet {
  readonly manifest: ExchangeManifest;

  constructor(url: string, manifest: ExchangeManifest) {
    super({ url, fallbacks: [] });
    this.manifest = manifest;
  }

  override async getKnownScript(script: ccc.KnownScript) {
    const { secp, omni, joy } = this.manifest.wallets;
    const group = { outPoint: secp.outPoint, depType: "depGroup" as const };
    const dep = (value: ccc.CellDepLike, type?: ccc.Script) => ({ cellDep: ccc.CellDep.from(value), type });
    switch (script) {
      case ccc.KnownScript.Secp256k1Blake160:
        return { codeHash: "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8" as const,
          hashType: "type" as const, cellDeps: [dep(group)] };
      case ccc.KnownScript.OmniLock:
        return { codeHash: ccc.hexFrom(omni.codeHash), hashType: omni.hashType, cellDeps: [dep(group), dep(exchangeCodeDep(omni))] };
      case ccc.KnownScript.JoyId: {
        const known = this.manifest.chain === "ckb_testnet" ? await super.getKnownScript(script) : undefined;
        return { codeHash: ccc.hexFrom(joy[0].codeHash), hashType: "type" as const,
          cellDeps: joy.map((pin, at) => dep(exchangeCodeDep(pin), known?.cellDeps[at]?.type)) };
      }
      default:
        return super.getKnownScript(script);
    }
  }
}
