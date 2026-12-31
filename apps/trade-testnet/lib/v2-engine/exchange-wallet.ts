import { ccc } from "@ckb-ccc/core";
import { verifyInitializationSignature } from "./initialization-signature.ts";
import { isPinnedOmniLock, verifyOmniSignature } from "./isolated-omnilock.ts";
import { isPudgeOmniLock, resolvePudgeOmniDeps } from "./pudge-omnilock.ts";
import { isPudgeJoyIdMainKey, resolvePudgeJoyIdCandidate, signReviewedJoyIdTransaction } from "./pudge-joyid-candidate.ts";
import { PUDGE_GATE2_GENESIS } from "./pudge-public-registry.ts";

const SECP_CODE = "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8";
const ISOLATED_JOY_PINS = [
  ["bb4469004225b39e983929db71fe2253cba1d49a76223e9e1d212cdca1f79f28", "d2c0f2f621a337007e046f0ed65f8fe29112c32a00ea1e43c2f8059fd42ca6d7"],
  ["73e5467341b55ffd7bdeb5b6f32aa0e9433baf6808f8c5f2472dbc36b1ab04f7", "b9a07a8f9b6c30e3a86351ad229882d79920d81b7f81967045445cbcf22ddbf2"],
  ["9bf6a8eb8e1a0025d095a6d477ffdc86df9254b9eac9a143a8e11ea88d2f1f88", "b511b5400d7adc48c027b513e22d6ebd058519b2f128c9562b1e6a7ba36dfe84"],
  ["ddefa1e2cede14bd25f92143f7f4ca3af6fa5ac1969c53cb3c3914c9f1cded96", "be1a3fd8ce6b89f05c9016e2d507d34d424adc54733d3ccffba109b0db61d65b"],
  ["2b6edb050aa5a86bb8452a49228b1bade835bd091816ace008295ed008cd56a9", "a638f65f650bdac13bf91134ed7eec8feded1dac5e6add9e26cf658b2a693066"],
] as const;
type Input = ccc.CellOutputLike & { data: ccc.Hex };

async function boundAccount(signer: ccc.Signer, genesis: string, owner: ccc.Script) {
  const [header, connected] = await Promise.all([signer.client.getHeaderByNumberNoCache(0), signer.isConnected()]);
  if (header?.hash !== genesis || !connected || !(await signer.getRecommendedAddressObj()).script.eq(owner)) {
    throw Error("Wallet account or CKB network changed");
  }
}

/** Select an exchange-wide CCC profile by chain, lock and signing capability.
 * The configured client supplies the standard dependency on its own chain. */
export async function qualifyExchangeWallet(signer: ccc.Signer, genesis: string, owner: ccc.Script) {
  await boundAccount(signer, genesis, owner);
  const client = signer.client;
  if (signer.type === ccc.SignerType.CKB && signer.signType === ccc.SignerSignType.CkbSecp256k1 &&
      owner.codeHash === SECP_CODE && owner.hashType === "type" && /^0x[0-9a-f]{40}$/.test(owner.args)) {
    const standard = await client.getKnownScript(ccc.KnownScript.Secp256k1Blake160);
    if (standard.codeHash !== owner.codeHash || standard.hashType !== owner.hashType) throw Error("Unexpected CKB secp dependency");
    return { kind: "standard" as const, deps: await client.getCellDeps(...standard.cellDeps) };
  }
  if (signer.type === ccc.SignerType.EVM && signer.signType === ccc.SignerSignType.EvmPersonal) {
    if (genesis === PUDGE_GATE2_GENESIS && isPudgeOmniLock(owner)) {
      return { kind: "omnilock" as const, deps: await resolvePudgeOmniDeps(client) };
    }
    if (genesis !== PUDGE_GATE2_GENESIS && isPinnedOmniLock(owner)) {
      const known = await client.getKnownScript(ccc.KnownScript.OmniLock);
      if (known.codeHash !== owner.codeHash || known.hashType !== owner.hashType) throw Error("Unexpected isolated OmniLock identity");
      const deps = await client.getCellDeps(...known.cellDeps);
      const live = await Promise.all(deps.map(dep => client.getCellLiveNoCache(dep.outPoint, true)));
      if (live.some(cell => !cell) || !live.some(cell => ccc.hashCkb(cell!.outputData) === owner.codeHash)) {
        throw Error("Pinned isolated OmniLock code is unavailable");
      }
      return { kind: "omnilock" as const, deps };
    }
  }
  if (genesis === PUDGE_GATE2_GENESIS && signer.type === ccc.SignerType.CKB &&
      signer.signType === ccc.SignerSignType.JoyId && isPudgeJoyIdMainKey(owner)) {
    const records = await resolvePudgeJoyIdCandidate(client);
    return { kind: "joyid" as const, deps: records.map(record => record.dep) };
  }
  if (genesis !== PUDGE_GATE2_GENESIS && signer.type === ccc.SignerType.CKB &&
      signer.signType === ccc.SignerSignType.JoyId && owner.hashType === "type" &&
      owner.codeHash === "0x" + ISOLATED_JOY_PINS[0][0] && /^0x0001[0-9a-f]{40}$/.test(owner.args)) {
    const known = await client.getKnownScript(ccc.KnownScript.JoyId);
    const deps = await client.getCellDeps(...known.cellDeps);
    const live = await Promise.all(deps.map(dep => client.getCellLiveNoCache(dep.outPoint, true)));
    if (owner.codeHash !== known.codeHash || known.hashType !== "type" || deps.length !== ISOLATED_JOY_PINS.length ||
        ISOLATED_JOY_PINS.some(([type, data], index) => deps[index].depType !== "code" ||
          live[index]?.cellOutput.type?.hash() !== "0x" + type || ccc.hashCkb(live[index]!.outputData) !== "0x" + data)) {
      throw Error("Pinned isolated JoyID dependencies differ from review");
    }
    return { kind: "joyid" as const, deps };
  }
  throw Error("No qualified CCC transaction profile for this lock and network");
}

/** Recheck every reviewed input around a wallet approval. The caller controls
 * submission and canonical confirmation separately. */
export async function signExchangeReview(signer: ccc.Signer, review: ccc.Transaction, context: {
  genesis: string; owner: ccc.Script; inputs: readonly Input[]; walletIndex: number; feeRate: bigint;
  verifyLive: () => Promise<void>;
}) {
  const { genesis, owner, inputs, walletIndex, feeRate, verifyLive } = context;
  if (inputs.length !== review.inputs.length || !Number.isSafeInteger(walletIndex) || walletIndex < 0 || walletIndex >= inputs.length ||
      feeRate <= 0n || inputs.some((input, index) => owner.eq(input.lock) !== (index >= walletIndex))) {
    throw Error("Reviewed wallet input group differs");
  }
  const recheck = async () => {
    const profile = await qualifyExchangeWallet(signer, genesis, owner);
    if (profile.deps.some(dep => !review.cellDeps.some(item => item.eq(dep)))) {
      throw Error("Wallet dependencies differ from review");
    }
    await verifyLive();
    return profile;
  };
  const profile = await recheck();
  const tx = review.clone();
  tx.inputs.forEach((input, index) => {
    input.cellOutput = ccc.CellOutput.from(inputs[index]);
    input.outputData = inputs[index].data;
  });

  let signed: ccc.Transaction;
  if (profile.kind === "joyid") {
    signed = await signReviewedJoyIdTransaction({
      getAddressObj: () => signer.getRecommendedAddressObj(),
      getIdentity: () => signer.getIdentity(),
      signOnlyTransaction: reviewed => signer.signOnlyTransaction(reviewed),
    }, tx, owner, walletIndex, async () => { await recheck(); });
  } else {
    const prepared = await signer.prepareTransaction(tx);
    if (prepared.hash() !== review.hash() || prepared.witnesses.length !== review.witnesses.length ||
        prepared.witnesses.some((witness, index) => index !== walletIndex && witness !== review.witnesses[index])) {
      throw Error("CCC preparation changed the reviewed transaction");
    }
    signed = await signer.signOnlyTransaction(prepared);
    if (profile.kind === "standard") verifyInitializationSignature(review, signed, [...inputs], walletIndex, owner.hash());
    else await verifyOmniSignature(review, signed, owner, walletIndex, signer.client);
  }
  await recheck();
  const fee = inputs.reduce((total, input) => total + ccc.numFrom(input.capacity ?? 0n), 0n) - signed.getOutputsCapacity();
  if (fee < signed.estimateFee(feeRate)) throw Error("Signed transaction exceeds the reviewed network fee");
  return signed;
}
