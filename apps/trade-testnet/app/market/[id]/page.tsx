import {notFound} from 'next/navigation';
import {getCatalogMarket, marketHash} from '../../../lib/v2-engine/shared-market-catalog';
import localFont from 'next/font/local';
import TradePreview from '../../trader/TradePreview';
import {MarketScreen} from '../../trader/screens';
import '../../trade-preview/preview.css';
import {Phase2Surface,phase2Market} from '../../trader/phase2-server';
import TraderShell from '../../trader/shell';
import {launchedTokens} from '../../../lib/pudge-market-metadata';

const geist = localFont({
  src: '../../../node_modules/next/dist/next-devtools/server/font/geist-latin.woff2',
  weight: '100 900',
  variable: '--preview-font',
});

export default async function Page({params}:{params:Promise<{id:string}>}){
  const {id}=await params;
  if (marketHash.test(id)) {
    const exchangeMarket=await phase2Market(id);
    if(exchangeMarket)return <TraderShell wide><div className={geist.variable+' trade-preview'}><div className="preview-canvas xc-canvas">
      <Phase2Surface surface="trade" market={exchangeMarket}/>
    </div></div></TraderShell>;
    const market = await getCatalogMarket(id);
    if (!market) notFound();
    return <div className={geist.variable}><TradePreview key={id} marketId={id}/></div>;
  }
  if(id!=='pudge-xudt'||process.env.BRANT_CLASSIC_TRADE==='1')return <MarketScreen id={id}/>;
  const listing=launchedTokens.map(token=>phase2Market(token)).find(Boolean);
  return <div className={geist.variable}><TradePreview orderBook={listing&&'/market/'+listing.id}/></div>;
}
