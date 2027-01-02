import type {SVGProps} from 'react';
/* Brant icon set: 20px grid, 1.75 stroke, square caps. Drawn for Brant; no third-party icon dependency. */
const base={width:20,height:20,viewBox:'0 0 20 20',fill:'none',stroke:'currentColor',strokeWidth:1.75,strokeLinecap:'square' as const,strokeLinejoin:'miter' as const,'aria-hidden':true,focusable:false};
type P=SVGProps<SVGSVGElement>;
const I=(d:React.ReactNode)=>function Icon(p:P){return <svg {...base} {...p}>{d}</svg>;};
export const MarketsIcon=I(<><path d="M3 16V9M8 16V4M13 16v-5M18 16H2"/></>);
export const TradeIcon=I(<><path d="M3 7h13M13 4l3 3-3 3M17 13H4M7 10l-3 3 3 3"/></>);
export const LaunchIcon=I(<><path d="M10 17V8M5.5 11.5 10 7l4.5 4.5M4 3h12"/></>);
export const PortfolioIcon=I(<><path d="M3 6h14v10H3zM7 6V4h6v2M3 10h14"/></>);
export const ActivityIcon=I(<><path d="M2 10h4l2.5-6 3 12L14 10h4"/></>);
export const CommunityIcon=I(<><circle cx="7" cy="7" r="2.8"/><path d="M2 16c0-2.8 2-4.5 5-4.5s5 1.7 5 4.5M13 4.6a2.8 2.8 0 0 1 0 4.8M15 12c1.9.6 3 2 3 4"/></>);
export const SunIcon=I(<><circle cx="10" cy="10" r="3.2"/><path d="M10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M4.3 15.7l1.4-1.4M14.3 5.7l1.4-1.4"/></>);
export const MoonIcon=I(<path d="M16.5 12.2A7 7 0 0 1 7.8 3.5a7 7 0 1 0 8.7 8.7z"/>);
export const GlobeIcon=I(<><circle cx="10" cy="10" r="7.2"/><path d="M2.8 10h14.4M10 2.8c2.2 2 3.2 4.4 3.2 7.2s-1 5.2-3.2 7.2c-2.2-2-3.2-4.4-3.2-7.2s1-5.2 3.2-7.2z"/></>);
export const WalletIcon=I(<><path d="M3 5h13v3M3 5v11h14V8H5M13 12h2"/></>);
export const CheckIcon=I(<path d="m4 10.5 4 4 8-9"/>);
export const AlertIcon=I(<><path d="M10 3 18 17H2z"/><path d="M10 8v4M10 14.2v.1"/></>);
export const ClockIcon=I(<><circle cx="10" cy="10" r="7.2"/><path d="M10 5.5V10l3 2"/></>);
export const CopyIcon=I(<><path d="M7 7h9v10H7z"/><path d="M4 13V3h9"/></>);
export const ExternalIcon=I(<path d="M8 4H4v12h12v-4M11 3h6v6M17 3l-8 8"/>);
export const SearchIcon=I(<><circle cx="8.5" cy="8.5" r="5.2"/><path d="m12.5 12.5 4.5 4.5"/></>);
export const RefreshIcon=I(<path d="M16.5 10A6.5 6.5 0 1 1 14.6 5.4M16.5 3v4h-4"/>);
export const CloseIcon=I(<path d="m4.5 4.5 11 11M15.5 4.5l-11 11"/>);
export const ArrowRightIcon=I(<path d="M3 10h13M11 5l5 5-5 5"/>);
export const LockIcon=I(<><path d="M4.5 9h11v8h-11zM7 9V6.5a3 3 0 0 1 6 0V9"/></>);
/** Brant formation mark: three chevrons, the way brant geese fly. Used as the active/selection marker. */
export function Formation(p:P){return <svg width={14} height={14} viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="square" aria-hidden focusable={false} {...p}><path d="M1 4l3 3-3 3M5.5 2l5 5-5 5"/></svg>;}
