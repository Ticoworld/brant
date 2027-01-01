"use client";
import Link from 'next/link';
import {useLocale} from '../i18n-provider';

export default function PortfolioManagement({active,children}:{active?:string;children:React.ReactNode}){
  const {locale}=useLocale(), zh=locale==='zh-CN';
  return <section className="phase2-management" aria-label={zh?'管理链上资金':'Manage on-chain funds'}>
    <nav className="phase2-local-nav" aria-label={zh?'资产管理':'Portfolio tools'}>
      <Link href="/portfolio?manage=maker" aria-current={active==='maker'?'page':undefined}>{zh?'订单与金库':'Orders and vaults'}</Link>
      <Link href="/portfolio?manage=recovery" aria-current={active==='recovery'?'page':undefined}>{zh?'提取与独立恢复':'Withdraw and recover'}</Link>
      <Link href="/community">{zh?'社区与费用':'Community and fees'}</Link>
    </nav>
    {children}
  </section>;
}
