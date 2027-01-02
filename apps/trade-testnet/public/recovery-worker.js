// Keeps the Recovery page in this browser, so it opens when Brant's server does not.
// It answers only when the server cannot. Every other request goes to the network untouched.
const page='/portfolio?manage=recovery',cacheName='brant-recovery-v1',files=['/_next/static/','/brand/','/fonts/'];

async function save(){
  const fresh={cache:'no-store',credentials:'omit'};
  const [html,list]=await Promise.all([fetch(page,fresh),fetch('/api/recovery-files',fresh)]);
  if(!html.ok||!list.ok)throw Error('The recovery page is unavailable');
  const wanted=await list.json(),text=await html.clone().text();
  // A release can land between the two requests. Save a matching pair or nothing.
  for(const [path] of text.matchAll(/\/_next\/static\/[^"'\\ )<>]+\.(?:js|css)/g))if(!wanted.includes(path))throw Error('The page and its files differ');
  const cache=await caches.open(cacheName);
  const missing=[];
  for(const path of wanted)if(!await cache.match(path))missing.push(path);
  for(let at=0;at<missing.length;at+=12)await Promise.all(missing.slice(at,at+12).map(async path=>{
    const response=await fetch(path,{credentials:'omit'});
    if(!response.ok)throw Error('A recovery file is unavailable');
    await cache.put(path,response);
  }));
  await cache.put(page,html);
  const keep=new Set([page,...wanted]);
  for(const request of await cache.keys()){const url=new URL(request.url);if(!keep.has(url.pathname+url.search))await cache.delete(request);}
}
let saving;
const refresh=()=>saving??=save().finally(()=>{saving=undefined;});

self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('message',event=>{
  if(event.data!=='save-recovery')return;
  event.waitUntil(refresh().then(()=>true,async()=>!!await (await caches.open(cacheName)).match(page)).then(ready=>event.source?.postMessage({recovery:ready})));
});

const down=response=>response.status>=500||response.headers.get('x-railway-fallback')==='true';
async function open(request){
  const url=new URL(request.url),saved=await (await caches.open(cacheName)).match(page);
  if(!saved)return fetch(request);
  let timer;
  const response=await Promise.race([fetch(request).catch(()=>undefined),new Promise(done=>{timer=setTimeout(done,15000);})]);
  clearTimeout(timer);
  if(response&&!down(response))return response;
  return url.pathname+url.search===page?saved:Response.redirect(page,302);
}
self.addEventListener('fetch',event=>{
  const {request}=event,url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin)return;
  if(request.mode==='navigate')event.respondWith(open(request));
  else if(files.some(folder=>url.pathname.startsWith(folder)))event.respondWith(caches.match(url.pathname,{cacheName}).then(saved=>saved??fetch(request)));
});
