import MarketsScreen from './trader/MarketsScreen';
import {phase2Catalog} from './trader/phase2-server';

export default function MarketsPage(){
  return <MarketsScreen initialMarkets={phase2Catalog()}/>;
}
