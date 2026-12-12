"use client";

export default function TokenInput({id,label,value,unit,balance,placeholder,disabled,readOnly=false,inputMode='decimal',onChange,actions}:{id:string;label:string;value:string;unit:string;balance?:string;placeholder?:string;disabled?:boolean;readOnly?:boolean;inputMode?:'decimal'|'numeric';onChange:(value:string)=>void;actions?:{label:string;value:string;disabled?:boolean}[]}){
  return <div className="rounded-[4px] border border-[var(--line)] bg-[var(--sunken)] px-4 pb-3 pt-3 transition-colors focus-within:border-[var(--muted)]">
    <div className="flex items-center justify-between gap-3 text-[11px]"><label htmlFor={id} className="text-[var(--muted)]">{label}</label>{balance!==undefined&&<span className="tabular-nums text-[var(--muted)]">{balance}</span>}</div>
    <div className="mt-1 flex items-center gap-3">
      <input id={id} value={value} onChange={event=>onChange(event.target.value)} inputMode={inputMode} placeholder={placeholder||'0'} disabled={disabled} readOnly={readOnly} className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[28px] font-medium leading-10 tabular-nums text-[var(--ink)] outline-none placeholder:text-[var(--bg)] focus-visible:outline-none disabled:opacity-60"/>
      <span className="inline-flex shrink-0 items-center gap-2 border-l border-[var(--line)] pl-3 text-sm font-semibold text-[var(--ink)]"><i aria-hidden="true" className={`size-2 rounded-full ${unit==='CKB'?'bg-[var(--brand)]':'bg-[var(--buy)]'}`}/>{unit}</span>
    </div>
    {actions?.length? <div className="mt-2 flex flex-wrap gap-1.5">{actions.map(action=><button key={action.label} type="button" disabled={disabled||action.disabled} onClick={()=>onChange(action.value)} className="min-h-7 rounded-[3px] border border-[var(--line)] px-2 text-[10px] font-medium text-[var(--ink-2)] hover:border-[var(--faint)] hover:bg-[var(--raised)]">{action.label}</button>)}</div>:null}
  </div>;
}
