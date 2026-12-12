"use client";
import {useEffect,useState} from 'react';
import {MoonIcon,SunIcon} from './icons';
export type Theme='dark'|'light';
export function useTheme(){
  const [theme,setTheme]=useState<Theme>('dark');
  useEffect(()=>{setTheme(document.documentElement.dataset.theme==='light'?'light':'dark');},[]);
  const set=(next:Theme)=>{document.documentElement.dataset.theme=next;try{localStorage.setItem('brant-theme',next);}catch{}setTheme(next);};
  return {theme,toggle:()=>set(theme==='dark'?'light':'dark')};
}
export function ThemeToggle({label}:{label:(next:Theme)=>string}){
  const {theme,toggle}=useTheme();const next=theme==='dark'?'light':'dark';
  return <button type="button" className="brant-icon-btn" onClick={toggle} aria-label={label(next)} title={label(next)}>{theme==='dark'?<SunIcon/>:<MoonIcon/>}</button>;
}
export const themeBootScript=String.raw`try{var t=localStorage.getItem('brant-theme')||(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');if(/^\/(experience-fixture|fixture|r7|r7-assignment|r7-wallet-check|pudge|trade-v2-acceptance)(\/|$)/.test(location.pathname))t='dark';document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme='dark'}`;
