import {launchedTokens} from '../../../lib/pudge-market-metadata';

/** Brant's first market, for tokens that were listed again on the order book. One token is one market to a trader. */
export const originalMarket=(token:string)=>launchedTokens.includes(token)?'pudge-xudt':undefined;
