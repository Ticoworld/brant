import {readdir} from 'node:fs/promises';
import {join,sep} from 'node:path';
import {exchangeMode} from '../../../lib/v2-engine/exchange-server';

export const runtime='nodejs';
export const dynamic='force-dynamic';

/** The public files the offline Recovery page needs: the whole build, with parts a page loads later, and Brant's logo and fonts. */
export async function GET(){
  if(exchangeMode()!=='pudge')return new Response(null,{status:404});
  const root=join(process.cwd(),process.env.R7_NEXT_DIST_DIR??'.next','static');
  const files=(await readdir(root,{recursive:true})).filter(name=>/\.(?:js|css|woff2)$/.test(name));
  const look=await Promise.all(['brand','fonts'].map(async folder=>(await readdir(join(process.cwd(),'public',folder))).filter(name=>/\.(?:svg|ttf|woff2|txt)$/.test(name)).map(name=>`/${folder}/${encodeURIComponent(name)}`)));
  return Response.json([...files.map(name=>'/_next/static/'+name.split(sep).map(encodeURIComponent).join('/')),...look.flat()],{headers:{'Cache-Control':'no-store'}});
}
