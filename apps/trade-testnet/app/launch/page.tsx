import LaunchScreen from '../trader/LaunchScreen';
import { Phase2Surface } from '../trader/phase2-server';
import { exchangeMode } from '../../lib/v2-engine/exchange-server';

export default async function LaunchPage({searchParams}:{searchParams:Promise<{mode?:string}>}){
  if(exchangeMode()!=='pudge')return <LaunchScreen/>;
  const {mode}=await searchParams;
  return <LaunchScreen mode={mode} phase2={mode==='legacy'?undefined:<Phase2Surface surface={mode==='import'?'import':'launch'}/>}/>;
}
