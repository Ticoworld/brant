import {ccc} from '@ckb-ccc/core';
import {PUDGE_GATE2_GENESIS} from './pudge-public-registry.ts';

export const pudgeJoyIdPins = [
  ['d23761b364210735c19c60561d213fb3beae2fd6172743719eff6920e020baac','7821abbf9119f9accc9ba81c4f5d90b69afc4efeaf5886ecf31b2198b10806b7'],
  ['9a93803da5f8a3d11d47ca04b5a12109b840409febbf4a37c72aabb6a69c1bda','497beeb6346d53dc7217231e7de9749a1e163973e1227976117c3ebea82ae9e8'],
  ['13f8e9fe476346f10c0a85cd3817e3488313efaa40efcbe352e415da4db711fa','b511b5400d7adc48c027b513e22d6ebd058519b2f128c9562b1e6a7ba36dfe84'],
  ['70678dc6e21d4fd8ed59d464db31c517d665489be546a2831f093d48d6ea5ad0','be1a3fd8ce6b89f05c9016e2d507d34d424adc54733d3ccffba109b0db61d65b'],
  ['f234b81ed08fb76e1a6afed4d7902d5925e0fae92dd5a585094a18fbc187842c','a638f65f650bdac13bf91134ed7eec8feded1dac5e6add9e26cf658b2a693066'],
] as const;

export const pudgeJoyIdCodeHash = '0x'+pudgeJoyIdPins[0][0];
export function isPudgeJoyIdMainKey(script:{codeHash:string;hashType:string;args:string}){
  return script.codeHash===pudgeJoyIdCodeHash&&script.hashType==='type'&&/^0x0001[0-9a-f]{40}$/.test(script.args);
}

/** Resolve current live cells by their canonical Type IDs. CCC fallback
 * outpoints are never enough to satisfy this candidate's identity checks. */
export async function resolvePudgeJoyIdCandidate(client: ccc.Client) {
  if ((await client.getHeaderByNumberNoCache(0n))?.hash!==PUDGE_GATE2_GENESIS) throw Error('Expected canonical Pudge genesis');
  const known = await client.getKnownScript(ccc.KnownScript.JoyId);
  if (known.codeHash!==pudgeJoyIdCodeHash || known.hashType!=='type' ||
      known.cellDeps.length!==pudgeJoyIdPins.length) throw Error('Unexpected CCC JoyID profile');
  return Promise.all(pudgeJoyIdPins.map(async ([typeHash,dataHash],index)=>{
    const descriptor = known.cellDeps[index];
    if (!descriptor.type || ccc.Script.from(descriptor.type).hash()!=='0x'+typeHash || descriptor.cellDep.depType!=='code') {
      throw Error('Unexpected JoyID Type ID descriptor '+index);
    }
    const type = ccc.Script.from(descriptor.type);
    const page = await client.findCellsPaged({script:type,scriptType:'type',scriptSearchMode:'exact',withData:false},'asc',2);
    if(page.cells.length!==1) throw Error('Expected one live JoyID dependency '+index);
    const {outPoint} = page.cells[0];
    const [cell,receipt]=await Promise.all([client.getCellLiveNoCache(outPoint,true),client.getTransaction(outPoint.txHash)]);
    if (!cell?.cellOutput.type?.eq(type) || ccc.hashCkb(cell.outputData)!=='0x'+dataHash ||
        receipt?.status!=='committed' || receipt.blockNumber===undefined ||
        !receipt.blockHash || (await client.getHeaderByNumberNoCache(receipt.blockNumber))?.hash!==receipt.blockHash) {
      throw Error('Unverified Pudge JoyID executable '+index);
    }
    return {dep:ccc.CellDep.from({outPoint,depType:'code'}),typeHash:'0x'+typeHash,dataHash:'0x'+dataHash};
  }));
}

type JoyIdTransactionSigner = {
  getAddressObj(): Promise<ccc.Address>;
  getIdentity(): Promise<string>;
  signOnlyTransaction(transaction: ccc.Transaction): Promise<ccc.Transaction>;
};

/** Only use the provider's transaction approval channel. The caller owns
 * the reviewed market inputs, proof, fee and canonical settlement checks. */
export async function signReviewedJoyIdTransaction(
  signer: JoyIdTransactionSigner,
  transaction: ccc.Transaction,
  owner: ccc.Script,
  fundingIndex: number,
  check: () => Promise<void>,
) {
  if(owner.hashType!=='type'||!/^0x0001[0-9a-f]{40}$/.test(owner.args) ||
     !Number.isInteger(fundingIndex)||fundingIndex<0||fundingIndex>=transaction.inputs.length) throw Error('Invalid JoyID main-key review');
  async function account() {
    const [address,text]=await Promise.all([signer.getAddressObj(),signer.getIdentity()]);
    const identity=JSON.parse(text);
    if (address.prefix!=='ckt' || !address.script.eq(owner) || identity.keyType!=='main_key' ||
        !/^[0-9a-f]{128}$/i.test(identity.publicKey) ||
        ccc.hashCkb('0x'+identity.publicKey).slice(2,42)!==owner.args.slice(6)) throw Error('JoyID main key differs from review');
    return identity.publicKey.toLowerCase();
  }
  const reviewed=transaction.clone();
  const publicKey=await account();
  await check();
  const signed=await signer.signOnlyTransaction(reviewed.clone());
  if (signed.hash()!==reviewed.hash() || signed.witnesses.length!==reviewed.witnesses.length ||
      reviewed.witnesses.some((value,i)=>i!==fundingIndex&&value!==signed.witnesses[i])) throw Error('JoyID changed the reviewed transaction or proof');
  const before=reviewed.getWitnessArgs(fundingIndex);
  const after=signed.getWitnessArgs(fundingIndex);
  if (!after?.lock || !after.lock.startsWith('0x01'+publicKey) || ccc.bytesFrom(after.lock).length<167 ||
      (before?.inputType??'0x')!==(after.inputType??'0x') || (before?.outputType??'0x')!==(after.outputType??'0x')) {
    throw Error('Unexpected JoyID main-key witness');
  }
  if (await account()!==publicKey) throw Error('JoyID account changed during approval');
  await check();
  return signed;
}

/** Sign an already reviewed trade or withdrawal for the separate Pudge
 * candidate. Deployment, canonical market validation and submission belong
 * to the caller's explicitly authorized acceptance flow. */
export async function signPudgeJoyIdCandidateReview(
  client: ccc.Client,
  signer: JoyIdTransactionSigner,
  reviewed: ccc.Transaction,
  owner: ccc.Script,
  fundingIndex: number,
  recheckMarketReview: () => Promise<void>,
) {
  if (owner.codeHash!==pudgeJoyIdCodeHash) throw Error('Expected the public Pudge JoyID lock');
  const transaction=reviewed.clone();
  return signReviewedJoyIdTransaction(signer,transaction,owner,fundingIndex,async()=>{
    const [dependencies,cells]=await Promise.all([
      resolvePudgeJoyIdCandidate(client),
      Promise.all(transaction.inputs.map(input=>client.getCellLiveNoCache(input.previousOutput,true))),
      recheckMarketReview(),
    ]);
    if (dependencies.some(({dep})=>!transaction.cellDeps.some(actual=>actual.depType===dep.depType&&actual.outPoint.eq(dep.outPoint)))) {
      throw Error('Live Pudge JoyID dependencies differ from the review');
    }
    if (cells.some((cell,i)=>!cell || cell.cellOutput.lock.eq(owner)!==(i===fundingIndex))) {
      throw Error('Reviewed JoyID funding group is unavailable');
    }
  });
}
