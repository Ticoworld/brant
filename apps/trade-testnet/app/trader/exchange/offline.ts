"use client";

import {useEffect,useState,useSyncExternalStore} from 'react';

/** Published from GitHub, so it stays up whatever happens to Brant's own site. */
export const independentCopy='https://ticoworld.github.io/brant/';
const exported=()=>!!document.querySelector('meta[name="brant-copy"]'),never=()=>()=>{};
/** True on the exported page, which has no other Brant screens around it. */
export const useIndependentCopy=()=>useSyncExternalStore(never,exported,()=>false);
const wait=10*60_000;
let asked=0;
/** Save or renew the offline Recovery page. The worker answers with whether a complete copy exists. */
async function save(){
  const registration=await navigator.serviceWorker.register('/recovery-worker.js',{updateViaCache:'none'});
  await navigator.serviceWorker.ready;
  (registration.active??navigator.serviceWorker.controller)?.postMessage('save-recovery');
}
export function useOfflineCopy(){
  const [state,setState]=useState<'saving'|'ready'|'none'|'copy'>('saving');
  useEffect(()=>{
    if(exported()){setState('copy');return;}
    if(!('serviceWorker' in navigator)){setState('none');return;}
    const told=(event:MessageEvent)=>{if(typeof event.data?.recovery==='boolean')setState(event.data.recovery?'ready':'none');};
    navigator.serviceWorker.addEventListener('message',told);
    asked=Date.now();
    void save().catch(()=>setState('none'));
    return()=>navigator.serviceWorker.removeEventListener('message',told);
  },[]);
  return state;
}
/** Every exchange screen keeps the copy current, so it is there before anyone needs it. */
export function useKeepOfflineCopy(){
  useEffect(()=>{
    if(!('serviceWorker' in navigator)||Date.now()-asked<wait)return;
    const timer=setTimeout(()=>{if(Date.now()-asked<wait)return;asked=Date.now();void save().catch(()=>{});},4_000);
    return()=>clearTimeout(timer);
  },[]);
}
