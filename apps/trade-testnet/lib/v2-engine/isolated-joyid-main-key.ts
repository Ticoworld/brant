import {ccc} from '@ckb-ccc/core';

type MainKey = { keyType: string; publicKey: string };
type Assertion = { alg: number; message: string; signature: string };
type ChallengeSigner = (challenge: string) => Promise<Assertion>;
const hexDigest = /^[0-9a-f]{64}$/;
type HostedSigner = {
  getAddressObj(): Promise<ccc.Address>;
  getIdentity(): Promise<string>;
  signMessageRaw(challenge: string): Promise<string>;
};

function base64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
}

function fromBase64Url(value: string) {
  if (typeof value !== 'string' || value.length > 2048 || !/^[A-Za-z0-9_-]+$/.test(value)) throw Error('Invalid JoyID assertion encoding');
  const bytes = Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')), char => char.charCodeAt(0));
  if (base64Url(bytes) !== value) throw Error('Noncanonical JoyID assertion encoding');
  return bytes;
}

/** Bind a hosted JoyID main key to the separately verified isolated lock. */
export function bindIsolatedJoyIdMainKey(mainKey: MainKey, hosted: ccc.Script, hostedCodeHash: string, isolatedCodeHash: string) {
  if (mainKey.keyType !== 'main_key' || !/^[0-9a-f]{128}$/i.test(mainKey.publicKey)) throw Error('JoyID requires a P-256 main key');
  if (hosted.hashType !== 'type' || hosted.codeHash !== hostedCodeHash ||
      !hexDigest.test(isolatedCodeHash.slice(2)) || isolatedCodeHash === hostedCodeHash) throw Error('JoyID lock profile mismatch');
  const coordinates = ccc.bytesFrom('0x'+mainKey.publicKey);
  const args = '0x0001'+ccc.hashCkb(coordinates).slice(2,42);
  if (hosted.args !== args) throw Error('JoyID connected address does not match its main key');
  return {coordinates, lock:ccc.Script.from({codeHash:isolatedCodeHash,hashType:'type',args})};
}

/** Sign a checked owner input group. The caller verifies chain, live cells,
 * dependencies and market review, and handles individual approval and submission. */
export async function signReviewedJoyIdMainKey(
  reviewed: ccc.Transaction,
  inputs: readonly ccc.Script[],
  owner: ReturnType<typeof bindIsolatedJoyIdMainKey>,
  signChallenge: ChallengeSigner,
  expectedOrigin = 'https://testnet.joyid.dev',
) {
  const group = inputs.flatMap((input,index) => input.eq(owner.lock) ? [index] : []);
  if (inputs.length !== reviewed.inputs.length || !group.length) throw Error('Expected a reviewed JoyID main-key input group');
  const [index] = group;
  const signed = reviewed.clone();
  const args = signed.getWitnessArgs(index) ?? ccc.WitnessArgs.from({});
  if (args.inputType && args.inputType !== '0x') throw Error('Unexpected JoyID input witness data');
  signed.setWitnessArgsAt(index,{...args, lock:'0x'+'00'.repeat(129)});
  const witness = ccc.bytesFrom(signed.witnesses[index]);
  const suffix = [...group.slice(1).map(i => signed.witnesses[i] ?? '0x'),
    ...signed.witnesses.slice(signed.inputs.length)].map(value => ccc.bytesFrom(value));
  const digest = ccc.hashCkb(ccc.bytesConcat(ccc.bytesFrom(reviewed.hash()), ...[witness,...suffix].flatMap(bytes => {
    const size = new Uint8Array(8);
    new DataView(size.buffer).setBigUint64(0,BigInt(bytes.length),true);
    return [size,bytes];
  }))).slice(2);
  const result = await signChallenge(digest);
  if (result.alg !== -7) throw Error('JoyID response must use ES256');
  const signature = fromBase64Url(result.signature);
  const message = fromBase64Url(result.message);
  if (signature.length !== 64 || message.length <= 37 || message.length > 840) throw Error('Invalid JoyID main-key assertion length');
  const auth = message.slice(0,37);
  const json = message.slice(37);
  const rpIdHash = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(new URL(expectedOrigin).hostname)));
  const client = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(json));
  if (!auth.slice(0,32).every((value,index) => value === rpIdHash[index]) || (auth[32] & 5) !== 5 ||
      client.origin !== expectedOrigin || client.crossOrigin !== false || client.type !== 'webauthn.get' ||
      client.challenge !== base64Url(new TextEncoder().encode(digest))) throw Error('JoyID assertion differs from the reviewed challenge or origin');
  const key = await crypto.subtle.importKey('raw',new Uint8Array(ccc.bytesConcat(Uint8Array.of(4),owner.coordinates)),
    {name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  const clientHash = new Uint8Array(await crypto.subtle.digest('SHA-256',json));
  if (!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,signature,new Uint8Array(ccc.bytesConcat(auth,clientHash)))) throw Error('JoyID assertion signature verification failed');
  signed.setWitnessArgsAt(index,{...args,lock:ccc.hexFrom(ccc.bytesConcat(Uint8Array.of(1),owner.coordinates,signature,message))});
  if (signed.hash() !== reviewed.hash() || signed.witnesses.length !== reviewed.witnesses.length ||
      reviewed.witnesses.some((value,i) => i !== index && value !== signed.witnesses[i])) throw Error('JoyID signing changed the reviewed transaction or proof');
  return signed;
}

/** Adapt the installed CCC JoyID message assertion method. The raw transaction
 * method selects inputs by the hosted address and therefore skips this lock. */
export async function bindHostedJoyIdSigner(signer: HostedSigner, hostedCodeHash: string, isolatedCodeHash: string) {
  const binding = async () => {
    const [address, identity] = await Promise.all([signer.getAddressObj(),signer.getIdentity()]);
    return bindIsolatedJoyIdMainKey(JSON.parse(identity),address.script,hostedCodeHash,isolatedCodeHash);
  };
  const owner = await binding();
  return {
    lock:owner.lock,
    async sign(reviewed: ccc.Transaction, inputs: readonly ccc.Script[]) {
      if (!(await binding()).lock.eq(owner.lock)) throw Error('JoyID account changed before approval');
      const signed = await signReviewedJoyIdMainKey(reviewed,inputs,owner,async challenge => {
        return JSON.parse(await signer.signMessageRaw(challenge));
      });
      if (!(await binding()).lock.eq(owner.lock)) throw Error('JoyID account changed during approval');
      return signed;
    },
  };
}
