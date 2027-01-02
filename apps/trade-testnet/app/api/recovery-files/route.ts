import {readdir} from 'node:fs/promises';
import {join,sep} from 'node:path';
import {exchangeMode} from '../../../lib/v2-engine/exchange-server';

export const runtime='nodejs';
export const dynamic='force-dynamic';

/** The public build files the offline Recovery page needs, including parts a page loads later. */
export async function GET(){
  if(exchangeMode()!=='pudge')return new Response(null,{status:404});
  const root=join(process.cwd(),process.env.R7_NEXT_DIST_DIR??'.next','static');
  const files=(await readdir(root,{recursive:true})).filter(name=>/\.(?:js|css|woff2)$/.test(name));
  return Response.json(files.map(name=>'/_next/static/'+name.split(sep).map(encodeURIComponent).join('/')),{headers:{'Cache-Control':'no-store'}});
}
