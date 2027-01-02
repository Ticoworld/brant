"use client";

import {useEffect,useState} from 'react';
import {ACTIVE_MARKET_KEY} from './use-market-data';
import Link from 'next/link';
import {useLinkStatus} from 'next/link';
import {usePathname} from 'next/navigation';
import localFont from 'next/font/local';
import {useLocale} from '../i18n-provider';
import {useAccount} from './account-provider';
import {copy} from './copy';
import {ActivityIcon,AlertIcon,CommunityIcon,GlobeIcon,LaunchIcon,MarketsIcon,PortfolioIcon,TradeIcon,WalletIcon} from '../design/icons';
import {ThemeToggle} from '../design/theme';
import './navigation.css';
import {usePhase2} from '../providers';

const geist = localFont({src:'../../node_modules/next/dist/next-devtools/server/font/geist-latin.woff2',weight:'100 900'});
const items = [['/','markets'],['/','trade'],['/portfolio','portfolio'],['/activity','activity'],['/launch','launch']] as const;
const walletIssues = {
  'wrong-network':'walletWrongNetwork',unsupported:'walletUnsupported',
  'connection-timeout':'connectionTimeout','connection-rejected':'walletRejected',error:'walletRequestFailed',
} as const;

function NavigationLabel({label}: {label: string}) {
  const {pending} = useLinkStatus();
  return <span className="brant-nav-label" aria-busy={pending}>{label}</span>;
}

/** The market the Trade tab returns to. The RVK and JQT screens keep their own selection. */
const LAST_MARKET_KEY='brant.last-market';

export default function TraderNavigation() {
  const account = useAccount();
  return <NavigationHeader account={account}/>;
}

export function NavigationHeader({account}: {account: Pick<ReturnType<typeof useAccount>, 'state'|'address'|'connect'>}) {
  const pathname = usePathname();
  const phase2=usePhase2();
  const [lastMarket,setLastMarket]=useState('');
  useEffect(()=>{
    try{
      const open=pathname.startsWith('/market/')?pathname.slice(8):'';
      if(phase2&&open)localStorage.setItem(LAST_MARKET_KEY,open);
      const id=(phase2&&localStorage.getItem(LAST_MARKET_KEY))||localStorage.getItem(ACTIVE_MARKET_KEY)||'';
      setLastMarket(/^0x[0-9a-f]{64}$/.test(id)||id==='pudge-xudt'?id:'');
    }catch{setLastMarket('');}
  },[pathname,phase2]);
  const tradeHref=/^\/market\/(?:0x[0-9a-f]{64}|pudge-xudt)$/.test(pathname)
    ? pathname
    : lastMarket ? '/market/'+lastMarket : '/?trade=1';

  const {locale,setLocale} = useLocale();
  const zh = locale === 'zh-CN';
  const network=process.env.NODE_ENV!=='production'&&process.env.NEXT_PUBLIC_BRANT_ISOLATED_TEST==='1'?'Isolated':'Pudge';
  const opening = account.state === 'checking' || account.state === 'connecting';
  const address = account.state === 'ready' ? account.address : '';
  const issue = walletIssues[account.state as keyof typeof walletIssues];
  const walletLabel = opening ? copy(locale, account.state === 'checking' ? 'walletChecking' : 'connecting')
    : address ? `${address.slice(0, 9)}…${address.slice(-5)}` : copy(locale,'connect');

  const icons={markets:MarketsIcon,trade:TradeIcon,portfolio:PortfolioIcon,activity:ActivityIcon,launch:LaunchIcon} as const;
  const hrefFor=(key:string,href:string)=>key==='trade'?tradeHref:href;
  const current=(key:string,href:string)=>key==='trade'?pathname.startsWith('/market/'):pathname===href;
  const status=account.state==='ready'?'ready':account.state==='wrong-network'||issue?'issue':'idle';
  return <>
  <header className={`brant-header ${geist.className}`}>
    <div className="brant-header-inner">
      <Link href="/" className="brant-brand" aria-label="Brant"><img className="logo-on-dark" src="/brand/brant-horizontal-white.svg" alt="Brant" width={1037} height={273}/><img className="logo-on-light" src="/brand/brant-horizontal-black.svg" alt="" width={1037} height={273}/></Link>
      <nav className="brant-nav" aria-label={zh ? '主导航' : 'Primary navigation'}>
        {items.map(([href,key]) => <Link key={key} href={hrefFor(key,href)} aria-current={current(key,href) ? 'page' : undefined}>
          <NavigationLabel label={copy(locale,key)}/>
        </Link>)}
        {phase2&&<Link href="/community" aria-current={pathname==="/community"?"page":undefined}>
          <NavigationLabel label={zh?"社区":"Community"}/>
        </Link>}
      </nav>
      <div className="brant-header-meta">
        <span className="brant-network" data-wrong-network={account.state==='wrong-network'} title={network==='Pudge'?copy(locale,'pudge'):network} aria-label={`${network} ${zh?'测试网':'testnet'}`}><i aria-hidden="true"/>{network}<span className="brant-network-kind">{zh?'测试网':'Testnet'}</span></span>
        <button type="button" className="brant-wallet" data-status={status} title={address||undefined} onClick={account.connect} disabled={opening} aria-busy={opening}><WalletIcon/><span>{walletLabel}</span></button>
        <ThemeToggle label={next=>zh?(next==='light'?'切换到浅色主题':'切换到深色主题'):(next==='light'?'Switch to light theme':'Switch to dark theme')}/>
        <button type="button" className="brant-icon-btn brant-locale" onClick={() => setLocale(zh?'en':'zh-CN')} aria-label={zh?'Switch to English':'切换到简体中文'}><GlobeIcon/><span>{zh?'EN':'简中'}</span></button>
      </div>
    </div>
    {issue && <div className="brant-header-issue"><p role="status" className="b-banner" data-tone="warn"><AlertIcon/>{copy(locale,issue)}</p></div>}
  </header>
  <nav className="brant-tabbar" aria-label={zh ? '移动导航' : 'Mobile navigation'}>
    {items.map(([href,key]) => {const Icon=icons[key];return <Link key={key} href={hrefFor(key,href)} aria-current={current(key,href) ? 'page' : undefined}><Icon/><span>{copy(locale,key)}</span></Link>;})}
    {phase2&&<Link href="/community" aria-current={pathname==='/community'?'page':undefined}><CommunityIcon/><span>{zh?'社区':'Community'}</span></Link>}
  </nav></>;
}
