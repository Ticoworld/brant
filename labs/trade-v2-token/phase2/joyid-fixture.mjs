import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { createRequire } from "node:module";
import { signReviewedJoyIdMainKey } from "../../../apps/trade-testnet/lib/v2-engine/isolated-joyid-main-key.ts";

const require = createRequire(import.meta.url);
const { ccc } = require("../../rebuild/native/node_modules/@ckb-ccc/core");

// Disposable software authenticator for a loopback-only native node.
export function createJoyIdFixture(rpcAddress, verified) {
  if (new URL(rpcAddress).hostname !== "127.0.0.1") throw Error("JoyID fixture requires a loopback node");
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  const coordinates = Buffer.concat([Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
  const owner = ccc.Script.from({ codeHash: verified.lockCodeHash, hashType: "type",
    args: "0x0001" + ccc.hashCkb(coordinates).slice(2, 42) });
  const address = new ccc.Address(owner, "ckt");
  const origin = "https://joyid-fixture.test";
  const sha256 = data => createHash("sha256").update(data).digest();
  function message(digest) {
    const clientData = Buffer.from(JSON.stringify({ type: "webauthn.get",
      challenge: Buffer.from(digest).toString("base64url"), origin, crossOrigin: false }));
    const auth = Buffer.concat([sha256(new URL(origin).hostname), Buffer.from([5, 0, 0, 0, 1])]);
    return { auth, clientData };
  }
  const sample = message("0".repeat(64));
  const witnessBytes = 129 + sample.auth.length + sample.clientData.length;
  const deps = verified.dependencies.map(({ outPoint, depType }) => ({ outPoint, depType }));
  class FixtureClient extends ccc.ClientPublicTestnet {
    async getKnownScript(script) {
      if (script === ccc.KnownScript.JoyId) return { codeHash: owner.codeHash, hashType: owner.hashType,
        cellDeps: deps.map(dep => ({ cellDep: ccc.CellDep.from(dep) })) };
      return super.getKnownScript(script);
    }
  }
  const signer = {
    client: new FixtureClient({ url: rpcAddress, fallbacks: [] }),
    type: ccc.SignerType.CKB,
    signType: ccc.SignerSignType.JoyId,
    async isConnected() { return true; },
    async getRecommendedAddressObj() { return address; },
    async getIdentity() { return JSON.stringify({ keyType: "main_key", publicKey: coordinates.toString("hex") }); },
    signOnlyTransaction(tx) {
      return signReviewedJoyIdMainKey(tx, tx.inputs.map(input => input.cellOutput.lock), { lock: owner, coordinates }, async digest => {
        const { auth, clientData } = message(digest);
        const signature = sign("sha256", Buffer.concat([auth, sha256(clientData)]),
          { key: privateKey, dsaEncoding: "ieee-p1363" });
        return { alg: -7, message: Buffer.concat([auth, clientData]).toString("base64url"), signature: signature.toString("base64url") };
      }, origin);
    },
  };
  return { signer, owner, deps, witnessBytes };
}
