"use client";

import {Provider} from '@ckb-ccc/connector-react';
import {Toaster} from 'sonner';
import {ccc} from '@ckb-ccc/core';
import AccountProvider from './trader/account-provider';
import ConnectorClientBridge from './trader/connector-client-bridge';
import {rovekoSignersController} from './trader/signers';

import {IsolatedOmniClient} from '../lib/v2-engine/isolated-omnilock';
import {createContext,useContext} from 'react';

const isolated=process.env.NODE_ENV!=='production'&&process.env.NEXT_PUBLIC_BRANT_ISOLATED_TEST==='1'&&/^0x[0-9a-f]{64}$/i.test(process.env.NEXT_PUBLIC_BRANT_ISOLATED_GENESIS||'');
const client=isolated?new IsolatedOmniClient():new ccc.ClientPublicTestnet({url:'https://testnet.ckb.dev/'});

const Phase2Context=createContext(false);
export const usePhase2=()=>useContext(Phase2Context);

export default function AppProviders({children,phase2=false}:{children:React.ReactNode;phase2?:boolean}){
  return <Provider name="Brant" defaultClient={client} clientOptions={[{name:isolated?'CKB isolated OmniLock':'CKB Pudge',client}]} signersController={rovekoSignersController}>
    <Phase2Context.Provider value={phase2}><AccountProvider><ConnectorClientBridge/>{children}<Toaster position="bottom-right" offset={20} mobileOffset={{bottom:84,left:12,right:12}} toastOptions={{style:{background:'var(--surface)',border:'1px solid var(--line-strong)',borderRadius:'6px',color:'var(--ink)',boxShadow:'none'}}}/></AccountProvider></Phase2Context.Provider>
  </Provider>;
}
