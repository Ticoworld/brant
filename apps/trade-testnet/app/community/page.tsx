import {notFound,redirect} from 'next/navigation';
import TraderShell from '../trader/shell';
import {Phase2Surface} from '../trader/phase2-server';
import {exchangeMode} from '../../lib/v2-engine/exchange-server';

export default async function CommunityPage({searchParams}:{searchParams:Promise<{ref?:string}>}){
  if(exchangeMode()!=='pudge')notFound();
  const {ref}=await searchParams;
  if(ref)redirect('/?ref='+encodeURIComponent(ref));
  return <TraderShell wide><Phase2Surface surface="community"/></TraderShell>;
}
