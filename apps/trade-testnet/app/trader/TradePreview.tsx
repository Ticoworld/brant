"use client";

import Link from 'next/link';
import {parseTradeAttempt} from '../../lib/v2-engine/pudge-trade-journal';
import {NavigationHeader} from './navigation';
import {useEffect, useRef, useState} from 'react';
import {useLocale} from '../i18n-provider';
import {quote} from '../../lib/v2-engine/curve';
import {PUDGE_TRADE_CHANGE_CAPACITY, PUDGE_TRADE_FEE} from '../../lib/v2-engine/market-capacity';
import {copy} from './copy';
import {useMarketSession} from './use-market-session';
import {useAccount} from './account-provider';
import {maximumWholeTokens} from './trade-budget';
import {formatCkb,parseCkb} from './rpc';
import {formatTokenAmount,parseTokenAmount,tokenScale} from '../../lib/v2-engine/denomination';
import type {MarketData, Side} from './types';
import PreviewChart, {RecentTrades} from './PreviewChart';
import PrepareTradingFunds from './PrepareTradingFunds';
import {BatchBuyPanel} from './BatchBuyPanel';
import {RefreshIcon} from '../design/icons';
import {jqtMarket} from '../../lib/v2-engine/pudge-joyid-candidate-codes.ts';
import {jqtWritesEnabled} from '../../lib/v2-engine/jqt-wallet.ts';

export default function TradePreview({marketId='pudge-xudt',orderBook}:{marketId?:string;orderBook?:string}) {
  const account=useAccount();
  return <MarketTradePreview key={marketId+':'+account.owner} marketId={marketId} orderBook={orderBook}/>;
}

function MarketTradePreview({marketId,orderBook}:{marketId:string;orderBook?:string}) {
  const [side, setSide] = useState<Side>('buy');
  const session = useMarketSession(marketId, side, true);
  return <TradeV2 session={session} side={side} setSide={setSide} orderBook={orderBook} />;
}

export function TradeV2({session, side, setSide, orderBook}: {
  orderBook?: string;
  session: ReturnType<typeof useMarketSession>;
  side: Side;
  setSide: (side: Side) => void;
}) {
  const {locale} = useLocale();
  const zh = locale === 'zh-CN';
  const {account, marketQuery, market, trade, inclusion, marketCaughtUp, position} = session;
  const {loading, error, refresh} = marketQuery;
  const [budget,setBudget]=useState('');
  const [sellQuantity,setSellQuantity]=useState('');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, []);

  const symbol = market?.token.symbol ?? 'Token';
  const buying = side === 'buy';
  const omni=account.profile==='isolated-omnilock';
  const joy=account.profile==='joyid-main';
  const publicOmni=account.profile==='pudge-omnilock';
  const jqt=market?.id===jqtMarket;
  const walletAvailable=jqt?jqtWritesEnabled:!joy&&!publicOmni;
  const changeCapacity=PUDGE_TRADE_CHANGE_CAPACITY+(omni||joy||publicOmni?200_000_000n:0n);
  let budgetAmount=0n;
  try{budgetAmount=parseCkb(budget);}catch{}
  let sellRaw=0n;
  try{sellRaw=parseTokenAmount(sellQuantity,market?.token.decimals??0);}catch{}
  const quantity=buying?(market?maximumWholeTokens(market,budgetAmount>PUDGE_TRADE_FEE?budgetAmount-PUDGE_TRADE_FEE:0n):0n).toString():sellRaw.toString();
  const validQuantity = /^[0-9]{1,10}$/.test(quantity) && BigInt(quantity) > 0n;
  let amount: bigint | null = null;
  if (market && validQuantity) {
    try {
      amount = quote({
        base: BigInt(market.curve.base),
        step: BigInt(market.curve.step),
        supply: BigInt(market.curve.supply),
        inventory: BigInt(market.inventory),
      }, side, BigInt(quantity));
      if (!buying && amount > BigInt(market.reserveShannons)) amount = null;
    } catch {
      // Quotes outside the existing curve constraints have no display amount.
    }
  }

  const stale = !!error || !!market && now - market.refreshedAt > 60_000;
  const catchingUp = trade.status === 'rechecking' || !!inclusion && !marketCaughtUp;

  const walletReady = account.state === 'ready';
  const shared=market?.manifest.format==='brant-shared-pudge-market-v1';
  const balanceCurrent=account.balanceState==='ready';
  const balance = walletReady && account.hasFundingCell && account.availableToTrade !== ''
    ? BigInt(account.availableToTrade) : null;
  const holdings = walletReady && position.state === 'ready' ? BigInt(position.balance) : null;
  const count = amount === null ? 0n : BigInt(quantity);
  const fundingInsufficient = balanceCurrent && (!account.hasFundingCell || (buying && amount !== null && balance !== null && amount > balance));
  const ownershipInsufficient = !buying && holdings !== null && count > holdings;
  const blocked = !market || !!marketQuery.pendingIncorporation;
  // JQT's review verifies its own live, unreserved input and the committed custody proof.
  const fundingReady = jqt || (balanceCurrent && !fundingInsufficient);
  const canPrepare = walletReady && walletAvailable && fundingReady && !blocked && !trade.busy && !trade.pending &&
    (shared||trade.readiness === 'ready') && amount !== null &&
    (buying || (holdings !== null && !ownershipInsufficient));
  const review = canPrepare && amount !== null ? trade.quoteStatus(side, count, amount) : '';
  const executionIdentity=JSON.stringify(market?.executionPoints);
  const prepareQuote = trade.prepareQuote;
  const prepareRef = useRef(prepareQuote);
  prepareRef.current = prepareQuote;
  const cancelRef=useRef(trade.cancelQuote);
  cancelRef.current=trade.cancelQuote;
  useEffect(()=>()=>cancelRef.current(),[side,count,amount,market?.identity,executionIdentity,market?.custodyRoot,account.owner]);
  useEffect(() => {
    if (!canPrepare || amount === null) return;
    const timer = setTimeout(() => prepareRef.current(side, count, amount), 300);
    return () => clearTimeout(timer);
  }, [canPrepare, side, count, amount, market?.identity, executionIdentity, market?.custodyRoot, account.owner, trade.revision]);

  const walletIssue = {
    'wrong-network': 'walletWrongNetwork',
    unsupported: 'walletUnsupported',
    'connection-timeout': 'connectionTimeout',
    'connection-rejected': 'walletRejected',
    error: 'walletRequestFailed',
  } as const;
  const issue = walletIssue[account.state as keyof typeof walletIssue];
  const walletOpening = account.state === 'checking' || account.state === 'connecting';
  const statusLabels: Record<string, string> = {
    preparing: zh ? '正在准备' : 'Preparing',
    'awaiting-wallet': zh ? '在钱包中批准' : 'Approve in wallet',
    verifying: zh ? '正在核对签名' : 'Checking signed trade',
    unknown: zh ? '提交状态未知' : 'Submission status unknown',
    broadcasting: zh ? '正在提交' : 'Submitting',
    submitted: zh ? '正在确认' : 'Confirming',
    pending: zh ? '正在确认' : 'Confirming',
    proposed: zh ? '正在确认' : 'Confirming',
    rechecking: zh ? '正在确认' : 'Confirming',
  };
  const trackedHash=trade.attemptRaw
    ? (()=>{try{return parseTradeAttempt(trade.attemptRaw).txHash;}catch{return '';}})()
    : trade.receipt;
  const progress = trade.pending && statusLabels[trade.status]
    ? statusLabels[trade.status]
    : marketQuery.pendingIncorporation && !marketQuery.error
    ? (zh ? '正在更新市场' : 'Updating market')
    : (trade.busy || trade.pending) && statusLabels[trade.status]
      || (review === 'updating' ? (zh ? '正在准备' : 'Preparing') : '');
  const action = !walletReady
    ? copy(locale, walletOpening ? (account.state === 'checking' ? 'walletChecking' : 'connecting') : 'connect')
    : progress || (review === 'unavailable'
      ? (zh ? '重新准备报价' : 'Retry quote')
      : zh ? (buying ? '买入' : '卖出') : (buying ? 'Buy' : 'Sell'));
  const submit = () => {
    if (!walletReady) {account.connect(); return;}
    if (!canPrepare || amount === null || !market) return;
    if (review === 'unavailable') prepareQuote(side, count, amount);
    if (review === 'ready') void trade.trade(side, count, amount);
  };
  return (
    <div className="trade-preview">
      <NavigationHeader account={account}/>
      <main className="preview-canvas">
        <header className="preview-market">
          <div className="preview-identity">
            <TokenMark symbol={symbol} logo={market?.token.logo}/>
            <div><h1>{market?.pair ?? '— / CKB'}</h1><p>{market?.token.name ?? (loading?'Loading market':'Market unavailable')}</p></div>
          </div>
          <dl className="preview-prices">
            <Metric label={zh ? `买入价 / ${symbol}` : `Buy price / ${symbol}`} value={market && market.inventory !== '0' ? formatCkb(BigInt(market.buyOneShannons)*tokenScale(market.token.decimals??0)) : '—'} unit="CKB" tone="mint" />
            <Metric label={zh ? `卖出价 / ${symbol}` : `Sell price / ${symbol}`} value={market && market.curve.sold !== '0' ? formatCkb(BigInt(market.sellOneShannons)*tokenScale(market.token.decimals??0)) : '—'} unit="CKB" tone="sell" />
          </dl>
        </header>
        <div className="preview-layout">
          <div className="preview-market-column preview-chart-column">
            <PreviewChart market={market} zh={zh} loading={loading} stale={stale || catchingUp} />
            <RecentTrades market={market} zh={zh} />
          </div>
          <div className="preview-market-column preview-ticket-column">
          <TradeTicket
            side={side} setSide={setSide} quantity={quantity} input={buying?budget:sellQuantity} setInput={buying?setBudget:setSellQuantity} budget={budgetAmount}
            amount={amount} changeCapacity={changeCapacity} market={market} balance={balance} balanceCurrent={balanceCurrent} holdings={holdings} zh={zh}
            action={action} connect={!walletReady} progressing={walletReady && !!progress} submit={submit} sellAction={walletReady && !buying && review !== 'unavailable'}
            disabled={walletOpening || trade.busy || (walletReady && (!canPrepare || review === 'updating'))}
          >
            {omni&&<p className="preview-note break-all">Isolated MetaMask OmniLock (data1). Fund this address only on the isolated CKB chain. Standard CCC MetaMask uses a different CKB address. <strong>{account.address}</strong></p>}
            {walletReady&&(trade.busy||trade.pending||(trade.status==='confirmed'&&!!marketQuery.pendingIncorporation))&&<TradeProgress status={trade.status} zh={zh} uncertain={trade.uncertain}/>}
            {issue && <p role="alert" className="preview-note">{jqt&&account.state==='unsupported'
              ? (zh?'此 Pudge 市场支持 JoyID 测试网主密钥或 UTXO Global CKB 账户。':'Use JoyID Testnet, UTXO Global CKB or a MetaMask EVM account on Pudge.')
              : copy(locale, issue)}</p>}
            {jqt&&jqtWritesEnabled&&!walletReady&&!issue&&<p className="preview-note">
              {zh?'请在钱包选择器中选择 JoyID 测试网或 UTXO Global CKB。':'Choose JoyID Testnet, UTXO Global CKB or MetaMask in the wallet picker.'}
            </p>}
            {blocked && !progress && <p role="status" className="preview-note">
              {catchingUp ? (zh ? '正在重新验证市场状态' : 'Rechecking verified market state')
                : stale ? (zh ? '正在更新市场数据' : 'Updating market data.')
                : copy(locale, loading ? 'loading' : 'unavailable')}
              {marketQuery.error&&<> <button type="button" onClick={()=>void marketQuery.refresh()}>{copy(locale,'retry')}</button></>}
            </p>}
            {walletReady && !jqt && fundingInsufficient && <p role="alert" className="preview-note">{account.eligibleCapacity!=='' && amount!==null && BigInt(account.eligibleCapacity)>=amount+changeCapacity+PUDGE_TRADE_FEE ? (zh?'资金分散在多个 Cell 中，需要一个更大的资金 Cell。':'Funding is split across Cells; this trade needs one larger funding Cell.') : copy(locale, 'insufficientCkb')}</p>}
            {jqt&&!jqtWritesEnabled&&<p role="status" className="preview-note">{zh?'JQT 当前仅供查看。':'JQT trading is disabled on this preview.'}</p>}
            {walletReady&&joy&&!jqt&&<p role="status" className="preview-note">{zh?'JoyID 交易仅适用于 JQT。':'JoyID trading is available on JQT.'}</p>}
            {walletReady&&!omni&&!joy&&!publicOmni&&!jqt&&<PrepareTradingFunds/>}
            {walletReady && !balanceCurrent && <p className="preview-note">{account.balanceState==='refreshing'
              ? (zh?'正在验证钱包余额':'Checking wallet balance')
              : <>{account.error||copy(locale, 'balanceUnavailable')} <button type="button" onClick={() => void account.refresh()}>{copy(locale, 'retry')}</button></>}</p>}
            {walletReady && !buying && holdings === null && <p className="preview-note">
              {copy(locale, position.state === 'unavailable' ? 'holdingsUnavailable' : 'checkingHoldings')}
              {position.state === 'unavailable' && <> <button type="button" onClick={position.retry}>{copy(locale, 'retry')}</button></>}
            </p>}
            {ownershipInsufficient && <p role="alert" className="preview-note">{copy(locale, 'insufficientTokens')}</p>}
            {walletReady && !shared && !blocked && trade.readiness !== 'ready' && <p role="status" className="preview-note">
              {trade.readiness === 'unavailable' ? (zh ? '交易状态暂不可用' : 'Trading state unavailable') : (zh ? '正在同步交易状态' : 'Synchronizing trading state')}
            </p>}
            {review==='unavailable'&&amount!==null&&<p role="alert" className="preview-note">{({busy:zh?'验证服务繁忙，请稍后重试。':'Trade verification is busy. Try again shortly.',timeout:zh?'验证超时，请重试。':'Trade verification timed out. Try again.',funding:zh?'合格资金不足，请检查钱包余额。':'Eligible wallet funding is unavailable. Check your spendable CKB.',changed:zh?'价格已更新，请刷新报价。':'The market changed. Refresh the quote.',proof:zh?'暂时无法验证交易，当前估算不可执行。':'Trade verification is temporarily unavailable. This estimate is not executable.'} as Record<string,string>)[trade.quoteError(side,count,amount)]}</p>}
            {trade.status==='wallet-rejected'&&<p role="status" className="preview-note">
              {zh?'已拒绝签名。Brant 未提交交易。':'Wallet signing was declined. Brant did not submit the trade.'}
            </p>}
            {trackedHash&&<p className="preview-note break-all">
              {!trade.pending&&<>{zh?'上一笔交易已确认：':'Last trade confirmed: '}</>}
              {omni?<code>{trackedHash}</code>:<a href={`https://pudge.explorer.nervos.org/transaction/${trackedHash}`} target="_blank" rel="noreferrer">{trackedHash}</a>}
            </p>}
            {trade.uncertain && <p role="status" className="preview-note">{zh?'先核对已记录的交易，再尝试重新下单。':'Check the recorded transaction before placing another order.'}</p>}
            {trade.pending && !trade.busy &&
              <button type="button" onClick={() => void trade.reconcile(false)}>{copy(locale, 'reconcile')}</button>}
            {walletReady && trade.error && <p role="alert" className="preview-note">
              {trade.error} {!trade.pending && <button type="button" onClick={trade.dismissError}>{zh ? '关闭' : 'Dismiss'}</button>}
            </p>}
          </TradeTicket>
          {market&&!jqt&&!joy&&!publicOmni&&<BatchBuyPanel market={market} onConfirmed={async hash=>{
            await Promise.all([marketQuery.incorporate(hash),account.refresh()]);
          }}/>}
            <section className="preview-card preview-state" aria-labelledby="preview-state-title">
              <div className="preview-card-heading">
                <h2 id="preview-state-title">{zh ? '市场详情' : 'Market details'}</h2>
                <button type="button" onClick={() => void refresh()}><RefreshIcon/>{zh ? '刷新' : 'Refresh'}</button>
              </div>
              <dl>
                <Metric label={zh ? '可用曲线储备' : 'CKB reserve'} detail={zh ? '不含 Cell 占用容量' : 'Available to pay sellers'} value={market ? formatCkb(market.reserveShannons) : '—'} unit="CKB" />
                <Metric label={zh ? '市场可用库存' : 'Tokens for sale'} detail={market && (zh ? '已验证供应量 ' : 'Total supply ') + formatTokenAmount(BigInt(market.supply),market.token.decimals??0) + ' ' + symbol} value={market ? formatTokenAmount(BigInt(market.inventory),market.token.decimals??0) : '—'} unit={symbol} />
                <Metric label={zh ? '共享默克尔托管' : 'Held by Brant'} detail={zh ? '不含外部 L1 持有量' : 'Not counting tokens in your wallet'} value={market ? formatTokenAmount(BigInt(market.custody),market.token.decimals??0) : '—'} unit={symbol} />
                <Metric label={zh ? '链上验证' : 'Chain check'} detail={market && <><span title={market.tip.hash}>{zh ? '区块' : 'Block'} {BigInt(market.tip.number).toLocaleString(locale)}</span><br/><time dateTime={new Date(market.refreshedAt).toISOString()}>{new Date(market.refreshedAt).toLocaleString(locale)}</time></>} value={market ? (blocked ? (zh ? '上次验证' : 'Last verified') : (zh ? '已验证' : 'Verified')) : '—'} tone={market && !blocked ? 'mint' : undefined} />
              </dl>
              {orderBook && <p className="xc-links"><Link href={orderBook}>{zh ? `${symbol} 订单簿` : `${symbol} order book`}</Link></p>}
              <p role="status">
                {error && <span>{market ? ' · ' : ''}{zh ? '市场刷新失败' : 'Market refresh failed'}</span>}
              </p>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}

export function TradeProgress({status,zh,uncertain}:{status:string;zh:boolean;uncertain:boolean}){
  const steps=zh?['准备','钱包批准','提交','链上确认']:['Prepare','Approve in wallet','Submit','Confirm on-chain'];
  const at=status==='confirmed'?steps.length:status==='preparing'?0:status==='awaiting-wallet'?1:status==='verifying'?1:status==='broadcasting'||status==='unknown'?2:3;
  return <ol className="trade-progress" aria-label={zh?'交易进度':'Trade progress'}>
    {steps.map((label,index)=><li key={label} data-state={index<at?'done':index===at?(uncertain?'uncertain':'active'):'todo'} aria-current={index===at?'step':undefined}><span aria-hidden="true">{index<at?'✓':index+1}</span>{label}</li>)}
  </ol>;
}

export function Metric({label, value, unit, tone, detail}: {label: string; value: string; unit?: string; tone?: string; detail?: React.ReactNode}) {
  return <div><dt>{label}</dt><dd data-tone={tone}>{value} {unit && <small>{unit}</small>}</dd>{detail && <dd className="preview-metric-detail">{detail}</dd>}</div>;
}

export function TokenMark({symbol,logo}: {symbol: string;logo?:string}) {
  return <span aria-hidden="true" className="preview-token-mark" data-ckb={symbol === 'CKB'}>{logo?<img src={logo} alt="" width={32} height={32}/>:symbol.charAt(0)}</span>;
}

function TradeTicket({connect=false, market, balance, balanceCurrent, holdings, zh, side, setSide, quantity, input, setInput, budget, amount, changeCapacity, action, progressing, submit, sellAction, disabled, children}: {
  connect?: boolean;
  market: MarketData | null;
  balance: bigint | null;
  balanceCurrent:boolean;
  holdings: bigint | null;
  zh: boolean;
  side: Side;
  setSide: (side: Side) => void;
  quantity: string;
  input:string;
  setInput:(value:string)=>void;
  budget:bigint;
  amount: bigint | null;
  changeCapacity: bigint;
  action: string; progressing: boolean;
  submit: () => void;
  sellAction: boolean;
  disabled: boolean;
  children: React.ReactNode;
}) {
  const symbol = market?.token.symbol ?? 'Token';
  const decimals=market?.token.decimals??0;
  const scale=tokenScale(decimals);
  const buying = side === 'buy';
  const unitPrice = market && (buying ? market.inventory !== '0' : market.curve.sold !== '0')
    ? BigInt(buying ? market.buyOneShannons : market.sellOneShannons) : null;
  const count = amount === null ? null : BigInt(quantity);
  const baseline = count !== null && unitPrice !== null ? count * unitPrice : null;
  const impact = amount !== null && baseline
    ? Number((buying ? amount - baseline : baseline - amount) * 10_000n / baseline) / 100 : null;
  // Presentation warning only. 10% is 1,000 basis points.
  const highImpact = impact !== null && impact >= 10;
  const unit = ` CKB / ${symbol}`;
  const tokenWell = (
    <label className="preview-well preview-editable" key="token">
      <span>{buying ? (zh ? '支付预算' : 'You pay (budget)') : (zh ? '卖出' : 'You sell')}</span>
      <span className="preview-well-row">
        <input aria-invalid={!!market && !!input && amount === null} inputMode="decimal" maxLength={30} value={input} placeholder="0" onChange={event => setInput(event.target.value)} />
        <span className="preview-token"><TokenMark symbol={buying?'CKB':symbol} logo={buying?undefined:market?.token.logo}/>{buying?'CKB':symbol}</span>
      </span>
    </label>
  );
  const netProceeds = amount === null ? null : amount - PUDGE_TRADE_FEE;
  const unusedBudget=buying&&amount!==null?budget-amount-PUDGE_TRADE_FEE:0n;
  const nextWholeTotal=buying&&market&&decimals===0&&amount!==null&&unitPrice!==null&&count!==null&&count<BigInt(market.inventory)
    ?amount+unitPrice+BigInt(market.curve.step)*count+PUDGE_TRADE_FEE:null;
  const ckbWell = (
    <div className="preview-well preview-estimate" key="ckb">
      <span>{zh ? '预计收到' : 'You receive (estimated)'}</span>
      <div className="preview-well-row">
        <output>{amount === null ? '—' : buying?formatTokenAmount(BigInt(quantity),decimals):formatCkb(netProceeds!)}</output>
        <span className="preview-token"><TokenMark symbol={buying?symbol:'CKB'} />{buying?symbol:'CKB'}</span>
      </div>
    </div>
  );
  return (
    <section className="preview-card preview-ticket" data-side={side} aria-labelledby="preview-ticket-title">
      <div className="preview-card-heading"><h2 id="preview-ticket-title">{zh ? '交易' : 'Trade'}</h2></div>
      <div className="preview-segment" aria-label={zh ? '交易方向' : 'Trade side'}>
        {(['buy', 'sell'] as const).map(option => (
          <button type="button" key={option} aria-pressed={side === option} onClick={() => {setSide(option);}}>
            {option === 'buy' ? (zh ? '买入' : 'Buy') : (zh ? '卖出' : 'Sell')}
          </button>
        ))}
      </div>
      <div className="preview-wells">
        {tokenWell}
        <div className="preview-presets" aria-label={zh ? '数量预设' : 'Quantity presets'}>
          {(buying?[20,50,100,250]:[25,50,75,100]).map(value=>{
            const selected=buying?BigInt(value):(holdings??0n)*BigInt(value)/100n;
            return <button type="button" key={value} disabled={selected===0n} onClick={()=>setInput(buying?String(selected):formatTokenAmount(selected,decimals))}>{value}{buying?' CKB':'%'}</button>;
          })}
          {buying&&<button type="button" disabled={!balanceCurrent||balance===null||balance<=0n} onClick={()=>{if(balance!==null)setInput(formatCkb(balance+PUDGE_TRADE_FEE).replace(/,/g,''));}}>{zh?'最大':'Max'}</button>}
        </div>
        {ckbWell}
      </div>
      <div className="preview-ticket-details">
        {buying && balance !== null && <p>{balanceCurrent ? (zh ? '最大单笔预算' : 'Maximum single-Cell budget') : (zh ? '上次验证的最大预算' : 'Last verified maximum budget')} <strong>{formatCkb(balance+PUDGE_TRADE_FEE)} CKB</strong></p>}
        {holdings !== null && <p>{zh ? '已验证托管余额' : 'Available token balance'} <strong>{formatTokenAmount(holdings,decimals)} {symbol}</strong></p>}
        <p>{zh ? '当前单价' : 'Price'} <strong>{unitPrice === null ? '—' : formatCkb(unitPrice*scale) + unit}</strong></p>
        <p>{zh ? '平均成交价' : 'Average price'} <strong>{amount === null || count === null ? '—' : formatCkb((amount*scale + count / 2n) / count) + unit}</strong></p>
        <p>{zh ? '价格影响' : 'Price impact'} <strong>{impact === null ? '—' : impact.toLocaleString(zh ? 'zh-CN' : 'en', {maximumFractionDigits: 2}) + '%'}</strong></p>
        {amount !== null && <>
          {buying&&<p>{zh?'实际购买金额':'Purchase cost'} <strong>{formatCkb(amount)} CKB</strong></p>}
          {buying&&decimals>0&&unusedBudget>0n&&<p>{zh?'未使用预算':'Unused purchase budget'} <strong>{formatCkb(unusedBudget)} CKB</strong></p>}
          <p>{zh ? '网络费用' : 'Network fee'} <strong>{formatCkb(PUDGE_TRADE_FEE)} CKB</strong></p>
          {buying && <p className="preview-total">{zh ? '应付总额' : 'Total to pay'} <strong>{formatCkb(amount + PUDGE_TRADE_FEE)} CKB</strong></p>}
          <details className="preview-funding">
            <summary>{zh ? '钱包资金要求' : 'What funds do I need?'}</summary>
            <p>{zh ? '最低合格资金 Cell 容量' : 'Minimum eligible funding Cell capacity'} <strong>{formatCkb((buying ? amount : 0n) + changeCapacity + PUDGE_TRADE_FEE)} CKB</strong></p>
            <p>{zh ? '返还给钱包的找零容量' : 'Change capacity returned to wallet'} <strong>{formatCkb(changeCapacity)} CKB</strong></p>
            <p>{zh ? '需要一个合格的 CKB Cell。' : 'One eligible CKB Cell is required.'}</p>
          </details>
        </>}
      </div>
      {buying&&decimals===0&&amount!==null&&unusedBudget>0n&&<p className="preview-note">{zh
        ? `${symbol} 只能按整数购买。此次购买 ${quantity} ${symbol}，含手续费共支付 ${formatCkb(amount+PUDGE_TRADE_FEE)} CKB。剩余 ${formatCkb(unusedBudget)} CKB 留在钱包中。`
        : `${symbol} trades in whole tokens. This buys ${quantity} ${symbol} for ${formatCkb(amount+PUDGE_TRADE_FEE)} CKB including the fee. The remaining ${formatCkb(unusedBudget)} CKB stays in your wallet.`}
        {nextWholeTotal!==null&&(zh
          ? ` 买入 ${BigInt(quantity)+1n} ${symbol} 共需 ${formatCkb(nextWholeTotal)} CKB。`
          : ` Buying ${BigInt(quantity)+1n} ${symbol} would cost ${formatCkb(nextWholeTotal)} CKB including the fee.`)}
      </p>}
      {highImpact && <div role="status" className="preview-impact-warning">
        <strong>{zh ? '价格影响较高' : 'High price impact'}</strong>
        <p>{zh ? '交易数量越大，成交价格沿曲线变化越多。此笔交易的平均成交价与当前单价相差至少 10%。' : 'This trade size moves along the curve. Its average execution price differs from the current unit price by at least 10%.'}</p>
      </div>}
      {market && input && amount === null && <p role="status" className="preview-note">{zh ? '该数量无法报价。请检查数量和可用流动性。' : buying&&unitPrice!==null?'Minimum budget: '+formatCkb(unitPrice+PUDGE_TRADE_FEE)+' CKB':'Enter a valid quantity within available liquidity.'}</p>}
      {!buying&&amount!==null&&amount<=PUDGE_TRADE_FEE&&<p role="status" className="preview-note">{zh?'手续费等于或超过卖出所得；差额由钱包支付。':'The network fee equals or exceeds the sale proceeds; any shortfall comes from your wallet.'}</p>}
      <button type="button" className="preview-action" data-sell={sellAction} data-connect={connect} disabled={disabled} onClick={submit} aria-busy={progressing}>{progressing && <span className="preview-action-spinner" aria-hidden="true"/>}{action}</button>
      {children}
    </section>
  );
}
