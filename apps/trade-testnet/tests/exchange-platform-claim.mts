// The platform wallet must not close every fee collector through an unscoped claim.
import assert from 'node:assert/strict';
import {ccc} from '@ckb-ccc/core';
import {prepareExchangeOperation} from '../lib/v2-engine/exchange-operations.ts';
import type {ExchangeManifest} from '../lib/v2-engine/exchange-manifest.ts';
const h=(n:number)=>'0x'+n.toString(16).padStart(64,'0'),pin=(n:number)=>({codeHash:h(n),outPoint:{txHash:h(n),index:'0x0'}});
const secp='0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8';
const wallet=(n:number)=>ccc.Script.from({codeHash:secp,hashType:'type',args:'0x'+n.toString(16).padStart(40,'0')});
const house=wallet(1),community=wallet(2);
const manifest={chain:'ckb_testnet',genesis:h(9),codes:{collector:pin(3),community:pin(4)},tokens:[],wallets:{secp:pin(5),omni:pin(6),joy:[pin(7)]},
  feePolicy:{platform:house.hash(),rateBps:30,communityBps:2000}} as unknown as ExchangeManifest;
const rpc=async():Promise<never>=>{throw Error('node read');};
const claim=(owner:ccc.Script,shards:{txHash:string;index:string}[]=[])=>prepareExchangeOperation(rpc,manifest,{action:'claim',shards},
  {owner,walletBlocked:new Set(),collectorBlocked:new Set()});
await assert.rejects(()=>claim(house),/would stop trading/);
await assert.rejects(()=>claim(house,[{txHash:h(8),index:'0x0'}]),/node read/,'named collectors can still be collected');
await assert.rejects(()=>claim(community),/node read/,'a community can always close its own');
console.log('Platform collector claim guard passed');
