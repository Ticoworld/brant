import {PortfolioScreen} from '../trader/PortfolioScreen';
import {Phase2Surface} from '../trader/phase2-server';
import {exchangeMode} from '../../lib/v2-engine/exchange-server';
import PortfolioManagement from '../trader/portfolio-management';

export default async function PortfolioPage({searchParams}:{searchParams:Promise<{manage?:string;asset?:string}>}){
  if(exchangeMode()!=='pudge')return <PortfolioScreen/>;
  const {manage,asset}=await searchParams;
  return <PortfolioScreen phase2={<PortfolioManagement active={manage}>
    <Phase2Surface surface={manage==='maker'||manage==='recovery'?manage:'holdings'} asset={asset}/>
  </PortfolioManagement>}/>;
}
