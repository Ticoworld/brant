import TraderNavigation from './navigation';

export default function TraderShell({children, wide=false}:{children:React.ReactNode;wide?:boolean}){
  return <div className="brant-shell"><TraderNavigation/><main id="main" className={wide ? "mx-auto w-[calc(100%-clamp(32px,3vw,64px))] max-w-[2200px] pb-12" : "mx-auto w-full max-w-[1440px] px-4 pb-12 pt-5 sm:px-6 sm:pt-7 xl:px-8"}>{children}</main></div>;
}
