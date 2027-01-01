import {ActivityScreen} from '../trader/ActivityScreen';
import {Phase2Surface} from '../trader/phase2-server';
import {exchangeMode} from '../../lib/v2-engine/exchange-server';

export default function ActivityPage(){
  return <ActivityScreen phase2={exchangeMode()==='pudge'?<Phase2Surface surface="activity"/>:null}/>;
}
