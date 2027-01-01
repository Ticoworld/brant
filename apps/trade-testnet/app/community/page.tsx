import {notFound} from 'next/navigation';
import TraderShell from '../trader/shell';
import {Phase2Surface} from '../trader/phase2-server';
import {exchangeMode} from '../../lib/v2-engine/exchange-server';

export default function CommunityPage(){
  if(exchangeMode()!=='pudge')notFound();
  return <TraderShell><Phase2Surface surface="community"/></TraderShell>;
}
