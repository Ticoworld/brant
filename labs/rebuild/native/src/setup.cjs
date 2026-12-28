const C=require('./lib.cjs'),{execFileSync}=require('child_process');
const dir=process.argv[2];if(C.fs.existsSync(dir))throw Error('Fresh chain directory required');
const bin=process.env.CKB_BIN||C.ROOT+'/tools/ckb';
const rpcPort=process.env.TRADE_NATIVE_RPC_PORT||'19224';
const p2pPort=process.env.TRADE_NATIVE_P2P_PORT||'19225';
if(![rpcPort,p2pPort].every(p=>/^\d{4,5}$/.test(p)&&Number(p)<=65535)||rpcPort===p2pPort)throw Error('Invalid isolated node ports');
execFileSync(bin,['init','-C',dir,'--chain','dev','--rpc-port',rpcPort,'--p2p-port',p2pPort]);
let spec=C.fs.readFileSync(dir+'/specs/dev.toml','utf8'),extra='';
for(const name of ['limit_order','xudt','ickb_logic','owned_owner']){C.fs.copyFileSync(C.ROOT+'/vendor/ickb/build/release/'+name,dir+'/'+name);extra+=`[[genesis.system_cells]]\nfile = { file = "../${name}" }\ncreate_type_id = false\ncapacity = 100_000_0000_0000\n`;}
if(process.env.BRANT_ISOLATED_JOYID_ARCHIVE){
 const {join}=require('node:path'),{createHash}=require('node:crypto');
 const base=process.env.BRANT_ISOLATED_JOYID_ARCHIVE;
 const snapshot=process.env.BRANT_ISOLATED_JOYID_PUDGE_SNAPSHOT;
 if(snapshot&&process.env.BRANT_ISOLATED_JOYID!=='1')throw Error('Pudge snapshot requires explicit isolated fixture');
 const manifest=JSON.parse(C.fs.readFileSync(join(base,'sha256.json'),'utf8'));
 const manifestHash=createHash('sha256').update(C.fs.readFileSync(join(base,'sha256.json'))).digest('hex');
 if(manifestHash!=='a4a2a302bb853f30014760f1b56e3f74cc6d7484a3976f725730348afee3ab16')throw Error('JoyID archive manifest changed');
 for(let i=0;i<5;i++){
  const name=`JoyId-${i}.bin`,path=`wallet-dependencies/${name}`;
  const bytes=C.fs.readFileSync(snapshot?join(snapshot,name):join(base,path));
  const snapshotHashes=[
   '0x7821abbf9119f9accc9ba81c4f5d90b69afc4efeaf5886ecf31b2198b10806b7',
   '0x497beeb6346d53dc7217231e7de9749a1e163973e1227976117c3ebea82ae9e8',
  ];
  if(snapshot&&i<snapshotHashes.length){
   if(C.hash(bytes)!==snapshotHashes[i])throw Error(`Unexpected isolated Pudge snapshot executable: ${name}`);
  }else if(createHash('sha256').update(bytes).digest('hex')!==manifest.find(entry=>entry.path===path)?.sha256)throw Error(`JoyID archive binary changed: ${name}`);
  C.fs.writeFileSync(join(dir,name),bytes,{flag:'wx'});
  const capacity=(BigInt(bytes.length)+200n)*100_000_000n;
  extra+=`[[genesis.system_cells]]\nfile = { file = "../${name}" }\ncreate_type_id = true\ncapacity = ${capacity}\n`;
 }
}
spec=spec.replace('[genesis.system_cells_lock]',extra+'\n[genesis.system_cells_lock]');
for(const lock of C.locks)spec=spec.replace('# Burn',`[[genesis.issued_cells]]\ncapacity = 100_000_000_00000000\nlock.code_hash = "${lock.codeHash}"\nlock.hash_type = "type"\nlock.args = "${lock.args}"\n\n# Burn`);
spec=spec.replace(/genesis_epoch_length = \d+/,'genesis_epoch_length = 10').replace(/epoch_duration_target = \d+/,'epoch_duration_target = 80').replace(/permanent_difficulty_in_dummy = \w+/,'permanent_difficulty_in_dummy = true');
C.fs.writeFileSync(dir+'/specs/dev.toml',spec);
let conf=C.fs.readFileSync(dir+'/ckb.toml','utf8').replace('"Debug", "Terminal"','"Debug", "Terminal", "IntegrationTest"').replace(`/ip4/0.0.0.0/tcp/${p2pPort}`,`/ip4/127.0.0.1/tcp/${p2pPort}`);
conf+=`\n[block_assembler]\ncode_hash = "${C.locks[0].codeHash}"\nargs = "${C.locks[0].args}"\nhash_type = "type"\nmessage = "0x"\n`;
C.fs.writeFileSync(dir+'/ckb.toml',conf);
