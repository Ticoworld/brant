import {PortfolioScreen} from '../trader/PortfolioScreen';
import {Phase2Surface} from '../trader/phase2-server';
import TraderShell from '../trader/shell';
import {exchangeMode} from '../../lib/v2-engine/exchange-server';

export default async function PortfolioPage({searchParams}:{searchParams:Promise<{manage?:string;asset?:string}>}){
  if(exchangeMode()!=='pudge')return <PortfolioScreen/>;
  const {manage,asset}=await searchParams;
  return <TraderShell wide><Phase2Surface surface="portfolio" manage={manage} asset={asset} earlier={<PortfolioScreen embedded/>}/></TraderShell>;
}
