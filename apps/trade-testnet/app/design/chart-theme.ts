"use client";
import {useEffect,useState} from 'react';
/** Resolves Brant tokens to concrete colours for canvas charts (which cannot read CSS variables). */
export function chartColors(){
  const s=getComputedStyle(document.documentElement);const v=(n:string)=>s.getPropertyValue(n).trim();
  return {up:v('--buy'),down:v('--sell'),upVolume:v('--buy-line'),downVolume:v('--sell-line'),text:v('--muted'),grid:v('--line'),bg:v('--surface'),axis:v('--line-strong'),crosshair:v('--faint')};
}
/** Re-renders consumers when the theme attribute changes so charts can be rebuilt. */
export function useThemeKey(){
  const [k,setK]=useState('');
  useEffect(()=>{const el=document.documentElement;const read=()=>setK(el.dataset.theme||'dark');read();const o=new MutationObserver(read);o.observe(el,{attributes:true,attributeFilter:['data-theme']});return()=>o.disconnect();},[]);
  return k;
}
