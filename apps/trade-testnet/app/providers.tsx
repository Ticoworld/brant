"use client";

import {Provider} from '@ckb-ccc/connector-react';
import {Toaster} from 'sonner';
import {ccc} from '@ckb-ccc/core';
import AccountProvider from './trader/account-provider';
import ConnectorClientBridge from './trader/connector-client-bridge';
import {rovekoSignersController} from './trader/signers';

const client=new ccc.ClientPublicTestnet({url:'https://testnet.ckb.dev/'});

export default function AppProviders({children}:{children:React.ReactNode}){
  return <Provider name="Brant" defaultClient={client} clientOptions={[{name:'CKB Pudge',client}]} signersController={rovekoSignersController}>
    <AccountProvider><ConnectorClientBridge/>{children}<Toaster position="bottom-right" offset={20} mobileOffset={{bottom:84,left:12,right:12}} toastOptions={{style:{background:'var(--surface)',border:'1px solid var(--line-strong)',borderRadius:'6px',color:'var(--ink)',boxShadow:'none'}}}/></AccountProvider>
  </Provider>;
}
