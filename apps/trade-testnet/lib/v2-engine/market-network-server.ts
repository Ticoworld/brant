import {parseAtomicPudgeConfig} from './atomic-pudge-config.ts';
import {readFileSync} from 'node:fs';
import {PUDGE_GATE2_GENESIS} from './pudge-public-registry.ts';
import {sharedLaunchDependencies} from './shared-launch.ts';

type Fixture=NonNullable<Parameters<typeof sharedLaunchDependencies>[1]>;
type IsolatedConfig={genesis:string;endpoint:string;fixture:Fixture;initializationTransactionHash?:string;omnilockCodePoint?:{txHash:string;index:string}};
/** Trusted process configuration only. Never accept network overrides in HTTP input. */
export function marketNetwork(){
  const file=process.env.BRANT_ISOLATED_CONFIG;
  if(!file){
    const enabled=process.env.BRANT_ATOMIC_PUDGE_QUALIFICATION==='1';
    const manifest=process.env.BRANT_ATOMIC_PUDGE_MANIFEST;
    if(enabled&&!manifest)throw Error('Atomic Pudge manifest unavailable');
    let contents:string|undefined;
    if(manifest){
      try{contents=readFileSync(manifest,'utf8');}
      catch(error){
        if(enabled||(error as NodeJS.ErrnoException).code!=='ENOENT')throw error;
      }
    }
    if(enabled&&!contents)throw Error('Atomic Pudge manifest unavailable');
    const parsed=contents?parseAtomicPudgeConfig(contents,JSON.parse(contents).creator):undefined;
    return {genesis:PUDGE_GATE2_GENESIS,endpoint:'https://testnet.ckb.dev/',fixture:undefined as Fixture|undefined,atomic:parsed?.dependencies,atomicReceipt:parsed?.deployment};
  }
  if(process.env.NODE_ENV==='production'||process.env.BRANT_ISOLATED_TEST!=='1')throw Error('Isolated network overrides are disabled');
  const value=JSON.parse(readFileSync(file,'utf8')) as IsolatedConfig;
  const url=new URL(value.endpoint);
  if(url.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.username||url.password||url.search||url.hash||
    !/^0x[0-9a-f]{64}$/.test(value.genesis)||value.genesis===PUDGE_GATE2_GENESIS)throw Error('Invalid isolated network configuration');
  const fixture=sharedLaunchDependencies(value.genesis,value.fixture);
  if(process.env.BRANT_ATOMIC_PUDGE_QUALIFICATION==='1')throw Error('Conflicting atomic network configuration');
  if(value.initializationTransactionHash&&!/^0x[0-9a-f]{64}$/i.test(value.initializationTransactionHash))throw Error('Invalid isolated initialization transaction');
  if(value.omnilockCodePoint&&(!/^0x[0-9a-f]{64}$/i.test(value.omnilockCodePoint.txHash)||!/^0x[0-9a-f]+$/i.test(value.omnilockCodePoint.index)))throw Error('Invalid isolated OmniLock code outpoint');
  return {genesis:value.genesis,endpoint:url.toString(),fixture,initializationTransactionHash:value.initializationTransactionHash,omnilockCodePoint:value.omnilockCodePoint,atomic:undefined as Fixture|undefined,atomicReceipt:undefined as {txHash:string;blockHash:string}|undefined};
}
