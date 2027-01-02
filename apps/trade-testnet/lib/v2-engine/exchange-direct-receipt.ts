import {canonicalFundedTransaction,findFundedSpender,fundedOutputOf,type FundedRpc} from "./funded-order-recovery.ts";

type Input={previous_output:{tx_hash:string;index:string}};
export async function directExchangeReceipt(rpc:FundedRpc,genesis:string,hash:string,inputs:readonly Input[]){
  const [actual,record]=await Promise.all([rpc("get_block_hash",["0x0"]),rpc("get_transaction",[hash,"0x1"])]);
  if(actual!==genesis)throw Error("Wrong exchange chain");
  const status=record?.tx_status;
  if(status?.status==="committed"){
    await canonicalFundedTransaction(rpc,hash);
    return {state:"confirmed",receipt:hash} as const;
  }
  if(status?.status==="pending"||status?.status==="proposed")return {state:"pending"} as const;
  for(const {previous_output:point} of inputs){
    const live=await rpc("get_live_cell",[point,false]);
    if(live?.status==="live")continue;
    const origin=await canonicalFundedTransaction(rpc,point.tx_hash);
    const spender=await findFundedSpender(rpc,fundedOutputOf(origin,Number(BigInt(point.index))));
    return {state:spender.tx.hash===hash?"confirmed":"competing-spend",receipt:spender.tx.hash} as const;
  }
  return {state:"unknown"} as const;
}
