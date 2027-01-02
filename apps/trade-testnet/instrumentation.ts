export async function register(){
 if(process.env.NEXT_RUNTIME==='nodejs'&&process.env.BRANT_LAUNCH_SQLITE_PATH){
  const {configuredAtomicDatabase}=await import('./lib/v2-engine/atomic-launch-delivery');
  configuredAtomicDatabase();
 }
 if(process.env.NEXT_RUNTIME==='nodejs'&&process.env.BRANT_P24_PUDGE==='1'){
  const {warmExchange}=await import('./lib/v2-engine/exchange-warmup');
  void warmExchange();
 }
}
