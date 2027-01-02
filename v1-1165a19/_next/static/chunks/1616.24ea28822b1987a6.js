"use strict";(self.webpackChunk_N_E=self.webpackChunk_N_E||[]).push([[1616],{1616:(e,t,r)=>{r.r(t),r.d(t,{KhiePairing:()=>X});var n=r(88088),i=r(98502),o=r(47573),s=r(43614),a=r(83867);let l=(0,n.qy)`<svg
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.8"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  <path d="M3 7V5a2 2 0 0 1 2-2h2"></path>
  <path d="M17 3h2a2 2 0 0 1 2 2v2"></path>
  <path d="M21 17v2a2 2 0 0 1-2 2h-2"></path>
  <path d="M7 21H5a2 2 0 0 1-2-2v-2"></path>
  <path d="M7 12h10"></path>
</svg>`;var c=r(88360),h=r(87946),d=r(88131),u=r(24069),f=Object.defineProperty,p=r(34886),g=r(93261),b=r(73566),m=r(92809);async function y(e,t,r){let n=(await e.peerStore.get(t)).addresses.flatMap(({multiaddr:e})=>{var r,n;let i,o=(r=e,n=t,i=r.getComponents().at(-1),i?.name==="p2p"?i.value===n.toString()?r:void 0:r.encapsulate(`/p2p/${n.toString()}`));return o?[o]:[]});if(0!==n.length)return r?e.dial(n,{signal:r}):e.dial(n)}var w=class{constructor(e,t){this.components=e,this.config=t,this.errorListeners=new Set;let r=t.maxMessageLength??1048576;if(!Number.isSafeInteger(r)||r<=0)throw Error("Maximum JSON-RPC message length must be a positive integer");this.maxMessageLength=r;let n=t.timeout??3e4;if(!Number.isSafeInteger(n)||n<=0)throw Error("JSON-RPC request timeout must be a positive integer");this.timeout=n}onError(e){return this.errorListeners.add(e),()=>this.errorListeners.delete(e)}async start(){await this.components.registrar.handle(this.config.protocol,this.handleProtocol.bind(this),{runOnLimitedConnection:!0})}async stop(){await this.components.registrar.unhandle(this.config.protocol)}async handleProtocol(e,t){let r=!1,n=new AbortController,i=AbortSignal.timeout(this.timeout),o=e=>{r=!0;let t=Error(e.error?.message??"JSON-RPC stream closed");t.name="AbortError",n.abort(t)},s=()=>{var t;r=!0;let o=(t=i).reason instanceof Error?t.reason:Error("JSON-RPC request timed out");n.abort(o),e.abort(o)};e.addEventListener("close",o,{once:!0}),i.addEventListener("abort",s,{once:!0}),"open"!==e.status&&o({});try{let i=(0,g.Vk)(e,{maxDataLength:this.maxMessageLength}),s=function(e){let t=JSON.parse(e);if(t?.jsonrpc!=="2.0"||"number"!=typeof t.id&&"string"!=typeof t.id||"string"!=typeof t.method)throw Error("Invalid JSON-RPC request");return t}(p.ccc.bytesTo((await i.read({signal:n.signal})).subarray(),"utf8")),c;try{n.signal.throwIfAborted(),c={jsonrpc:"2.0",id:s.id,result:await Promise.race([Promise.resolve(this.handleRequest({connection:t,peerId:t.remotePeer,payload:s,signal:n.signal})),p.ccc.abortSignalToPromise(n.signal)])}}catch(t){var a,l;r||=(a=t)instanceof Error&&("AbortError"===a.name||"TimeoutError"===a.name);let e=(l=t)instanceof p.Gmw?l:new p.Gmw({code:-32603,message:v(l).message});c={jsonrpc:"2.0",id:s.id,error:{code:e.code,message:e.message,data:e.data}}}await i.write(p.ccc.bytesFrom(JSON.stringify(c),"utf8"),{signal:n.signal}),e.removeEventListener("close",o),await e.close({signal:n.signal})}catch(t){if(r)return;this.handleError(t,e)}finally{e.removeEventListener("close",o),i.removeEventListener("abort",s)}}handleError(e,t){let r=v(e);return t?.abort(r),this.errorListeners.forEach(e=>e(r)),r}};function v(e){return e instanceof Error?e:Error("JSON-RPC request failed")}function E(e,t){return r=>new class extends w{handleRequest(e){return t.call(this,e)}}(r,e)}var L=class{constructor(e,t,r){this.node=e,this.peerId=t,this.config=r;let n=r.maxMessageLength??1048576;if(!Number.isSafeInteger(n)||n<=0)throw Error("Maximum JSON-RPC message length must be a positive integer");this.maxMessageLength=n;let i=r.timeout??3e4;if(!Number.isSafeInteger(i)||i<=0)throw Error("JSON-RPC request timeout must be a positive integer");this.timeout=i}async request(e,t){let r=AbortSignal.timeout(t?.timeout??this.timeout),n=[this.config.signal,t?.signal,r].filter(e=>void 0!==e),i=p.ccc.abortSignalAny(n),o,s;try{o=await this.openStream(i);let t=(0,g.Vk)(o,{maxDataLength:this.maxMessageLength});await t.write(p.ccc.bytesFrom(JSON.stringify(e),"utf8"),{signal:i}),await o.close({signal:i}),s=JSON.parse(p.ccc.bytesTo((await t.read({signal:i})).subarray(),"utf8")),await o.closeRead({signal:i}),i.throwIfAborted()}catch(t){var a;let e=(a=t)instanceof Error?a:Error("JSON-RPC request failed");throw o?.abort(e),e}return this.config.onResponse?.(s),s}async openStream(e){for(let t of(y(this.node,this.peerId).catch(()=>{}),this.connections()))try{return await t.newStream(this.config.protocol,{runOnLimitedConnection:!0,signal:e})}catch{e.throwIfAborted()}return this.node.dialProtocol(this.peerId,this.config.protocol,{runOnLimitedConnection:!0,signal:e})}connections(){return this.node.getConnections(this.peerId).filter(({status:e})=>"open"===e).sort(x)}};function x(e,t){return e.direct===t.direct?void 0===e.rtt?+(void 0!==t.rtt):void 0===t.rtt?-1:e.rtt-t.rtt:e.direct?-1:1}let S=["addresses","role","secret"];var A=class extends Error{constructor(e,t){super(e,t),this.name="PairingEndpointError"}},P=class extends A{constructor(e,t){super(`Expected a ${e} pairing endpoint, received ${t?`role "${t}"`:"an endpoint without a role"}`),this.expectedRole=e,this.actualRole=t,this.name="PairingEndpointRoleError"}};async function I(e,t,r,n){var i;if(0===t.length)throw Error("Pairing endpoint requires at least one address");if(t.length>16)throw Error("Pairing endpoint supports at most 16 addresses");let o=(i=t,p.ccc.bytesConcat(...m.l(i.map(e=>e.bytes))));if(o.byteLength>16384)throw Error("Pairing endpoint address data is too large");let s=await U(o,new CompressionStream("deflate")),a=p.ccc.bytesTo(s,"base64url"),l=new URL(e),{params:c,route:h}=T(l);return S.forEach(e=>{c.delete(e)}),n&&c.set("role",n),c.set("addresses",a),c.set("secret",r),l.hash=`${h}?${c.toString()}`,l.toString()}async function C(e,t){let r;try{r=new URL(e.trim())}catch(e){throw new A("Pairing endpoint is not a valid URL",{cause:e})}let{params:n}=T(r);if(t){let e=n.get("role")?.trim()||void 0;if(e!==t)throw new P(t,e)}let i=n.get("addresses")?.trim(),o=n.get("secret")?.trim();if(!i||!o)throw new A("Pairing endpoint is incomplete");return{addresses:await O(i),secret:o}}function T(e){let t=e.hash.slice(1),r=t.indexOf("?");return -1===r?{params:new URLSearchParams,route:t}:{params:new URLSearchParams(t.slice(r+1)),route:t.slice(0,r)}}async function O(e){try{let t=await U(p.ccc.bytesFrom(e,"base64url"),new DecompressionStream("deflate"),16384),r=[];for(let e of m.D([t],{maxDataLength:16384})){if(r.length>=16)throw Error("Too many addresses");r.push((0,b.HZ)(e.subarray()))}if(0===r.length)throw Error("Missing addresses");return r}catch(e){throw new A("Pairing endpoint contains invalid compressed addresses",{cause:e})}}async function U(e,t,r){var n;let i,o=new Response(void 0===r?t.readable:t.readable.pipeThrough((n=r,i=0,new TransformStream({transform(e,t){if(e.byteLength>n-i)throw Error("Decompressed address data is too large");i+=e.byteLength,t.enqueue(e)}})))).arrayBuffer().then(e=>({buffer:e,ok:!0}),e=>({error:e,ok:!1})),s=t.writable.getWriter();try{await s.write(Uint8Array.from(e)),await s.close()}catch(t){let e=await o;throw e.ok?t:e.error}let a=await o;if(!a.ok)throw a.error;return new Uint8Array(a.buffer)}var k=class{constructor(e,t){if(this.components=e,this.config=t,this.currentSecret=M(),this.errorListeners=new Set,this.pairedListeners=new Set,this.unpairedListeners=new Set,this.secretChangedListeners=new Set,this.pairingTimeouts=new Map,t.pairedPeerTimeoutMs<=0)throw Error("Paired peer timeout must be greater than zero")}get secret(){return this.currentSecret}onError(e){return this.errorListeners.add(e),()=>this.errorListeners.delete(e)}onPaired(e){return this.pairedListeners.add(e),()=>this.pairedListeners.delete(e)}onUnpaired(e){return this.unpairedListeners.add(e),()=>this.unpairedListeners.delete(e)}onSecretChanged(e){return this.secretChangedListeners.add(e),()=>this.secretChangedListeners.delete(e)}async start(){await this.components.registrar.handle(this.config.protocol,this.handleProtocol.bind(this),{runOnLimitedConnection:!0})}async stop(){await this.components.registrar.unhandle(this.config.protocol),this.pairingTimeouts.forEach(e=>clearTimeout(e)),this.pairingTimeouts.clear()}isPaired(e){return this.pairingTimeouts.has(e.toString())}refresh(e){let t=e.toString(),r=this.pairingTimeouts.get(t);void 0!==r&&(clearTimeout(r),this.pairingTimeouts.set(t,this.createPeerTimeout(e)))}async pair(e,t={}){let r,n;try{let i=await this.openStream(e.addresses,t);if(r=i.stream,!i.connection)throw Error("Could not determine remote peer");this.addPairedPeer(i.connection.remotePeer)&&(n=i.connection.remotePeer);let o=await D(r,function(e,t){let r={type:"pair",secret:e,name:t};if(N(r)||delete r.name,!N(r))throw Error("Pairing request is too large");return r}(e.secret,this.config.name),t);if(t.signal?.throwIfAborted(),r=void 0,!o.ok)throw Error(o.error);return n&&(this.rotateSecret(),this.notifyPairedPeer(n,o.name)),i.connection.remotePeer}catch(e){throw n&&this.removePairedPeer(n,!1),this.handleError(e,r)}}async unpair(e){if(!this.removePairedPeer(e))return;let t={signal:AbortSignal.timeout(1e4)},r;try{let n=await this.openStream(e,t);r=n.stream;let i=await D(n.stream,{type:"unpair"},t);if(r=void 0,!i.ok)throw Error(i.error)}catch(e){this.handleError(e,r)}}async handleProtocol(e,t){let r;try{let n=(0,g.Vk)(e,{maxDataLength:1024}),i=function(e){let t=JSON.parse(p.ccc.bytesTo(e,"utf8"));if("pair"===t.type&&"string"==typeof t.secret&&t.secret)return{type:"pair",secret:t.secret,name:"string"==typeof t.name?t.name:void 0};if("unpair"===t.type)return{type:"unpair"};throw Error("Invalid pairing request")}((await n.read()).subarray());if("unpair"===i.type){this.removePairedPeer(t.remotePeer),await $(n,e,{ok:!0});return}if(i.secret!==this.secret||!this.canPair(t.remotePeer))return void await $(n,e,{ok:!1,error:"Pairing rejected"});this.rotateSecret(),this.addPairedPeer(t.remotePeer)&&(r=t.remotePeer),await $(n,e,{ok:!0,name:this.config.name}),r&&this.notifyPairedPeer(r,i.name)}catch(t){r&&this.removePairedPeer(r,!1),this.handleError(t,e)}}addPairedPeer(e){let t=e.toString(),r=this.pairingTimeouts.get(t);return void 0!==r&&clearTimeout(r),this.pairingTimeouts.set(t,this.createPeerTimeout(e)),void 0===r}notifyPairedPeer(e,t){this.pairedListeners.forEach(r=>r(e,t))}rotateSecret(){this.currentSecret=M(),this.secretChangedListeners.forEach(e=>e(this.currentSecret))}removePairedPeer(e,t=!0){let r=e.toString(),n=this.pairingTimeouts.get(r);return void 0!==n&&(clearTimeout(n),this.pairingTimeouts.delete(r),t&&this.unpairedListeners.forEach(t=>t(e)),!0)}createPeerTimeout(e){return setTimeout(()=>{this.components.connectionManager.getConnections(e).some(({status:e})=>"open"===e)?this.pairingTimeouts.set(e.toString(),this.createPeerTimeout(e)):this.removePairedPeer(e)},this.config.pairedPeerTimeoutMs)}async openStream(e,t){let r;return{stream:await this.components.connectionManager.openStream(e,this.config.protocol,{runOnLimitedConnection:!0,signal:t.signal,onProgress(e){"connection:opened-stream"===e.type&&(r=e.detail.connection)}}),connection:r}}handleError(e,t){var r;let n=(r=e)instanceof Error?r:Error("Pairing operation failed");return t?.abort(n),this.errorListeners.forEach(e=>e(n)),n}};function R(e,t){return r=>new class extends k{canPair(e){return t.call(this,e)}}(r,e)}async function D(e,t,r){let n=(0,g.Vk)(e,{maxDataLength:1024});await n.write(p.ccc.bytesFrom(JSON.stringify(t),"utf8"),{signal:r.signal}),await e.close(r);let i=function(e){let t=JSON.parse(p.ccc.bytesTo(e,"utf8"));if(!0===t.ok)return{ok:!0,name:"string"==typeof t.name?t.name:void 0};if(!1===t.ok&&"string"==typeof t.error)return{ok:!1,error:t.error};throw Error("Invalid pairing response")}((await n.read(r)).subarray());return await e.closeRead(r),i}function N(e){return p.ccc.bytesFrom(JSON.stringify(e),"utf8").byteLength<=1024}async function $(e,t,r){await e.write(p.ccc.bytesFrom(JSON.stringify(r),"utf8")),await t.close()}function M(){return p.ccc.bytesTo(crypto.getRandomValues(new Uint8Array(16)),"base64url")}let V=[5e3,1e4,2e4];var q=class{constructor(e,t,r={}){if(this.node=e,this.options=r,this.controller=new AbortController,this.handleConnectionClose=e=>{e.detail.id===this.connection?.id&&(this.connection=void 0,this.options.onConnectionChange?.(),this.connect().catch(()=>{}))},0===t.length)throw Error("At least one relay address is required");this.addresses=t.map(e=>(0,b.HZ)(e.trim())),e.addEventListener("connection:close",this.handleConnectionClose,{signal:this.controller.signal})}connect(){if(this.controller.signal.throwIfAborted(),this.connection?.status==="open")return Promise.resolve(this.connection);if(this.connecting)return this.connecting;this.connection=void 0;let e=p.ccc.retry(V,async({resolve:e})=>e(await this.dialRelay()),{repeat:3e4,signal:this.controller.signal}).finally(()=>{this.connecting===e&&(this.connecting=void 0),this.controller.signal.aborted||this.connection||this.connect().catch(()=>{})});return this.connecting=e,e}async stop(){if(this.controller.signal.aborted)return;this.controller.abort();let e=this.connection;this.connection=void 0,this.options.onConnectionChange?.(),await e?.close()}async dialRelay(){let e;for(let t of this.selectedAddress?[this.selectedAddress]:this.addresses){let r;await p.ccc.waitForAvailability(this.controller.signal);try{if(r=await this.node.dial(t,{signal:p.ccc.abortSignalAny([this.controller.signal,AbortSignal.timeout(1e4)])}),this.controller.signal.throwIfAborted(),this.connection=r,"open"!==r.status)throw this.connection=void 0,Error("Relay connection closed while dialing");return this.selectedAddress=t,this.options.onConnectionChange?.(r),r}catch(t){e=t,await r?.close()}}throw e}},z=(e=>{let t={};for(var r in e)f(t,r,{get:e[r],enumerable:!0});return f(t,Symbol.toStringTag,{value:"Module"}),t})({JsonRpcService:()=>w,JsonRpcTransportLibp2p:()=>L,PairingEndpointError:()=>A,PairingEndpointRoleError:()=>P,PairingService:()=>k,RelayConnectionController:()=>q,decodePairingEndpoint:()=>C,dialKnownAddresses:()=>y,encodePairingEndpoint:()=>I,jsonRpcService:()=>E,pairingService:()=>R});async function F(){"function"!=typeof Reflect.get(Promise,"withResolvers")&&await r.e(8504).then(r.t.bind(r,8504,19))}let B="https://app.ckbccc.com/#khie";async function _(e,t,n){t.throwIfAborted(),await F(),t.throwIfAborted();let[{noise:i},{yamux:o},{circuitRelayTransport:s},{identify:a,identifyPush:l},{webRTC:c},{webSockets:h},{createLibp2p:d}]=await Promise.all([Promise.all([r.e(5113),r.e(3300),r.e(3337),r.e(1442)]).then(r.bind(r,91442)),Promise.all([r.e(3300),r.e(3337),r.e(5192)]).then(r.bind(r,15192)),Promise.all([r.e(5113),r.e(3300),r.e(2476),r.e(5665),r.e(525)]).then(r.bind(r,10525)),Promise.all([r.e(5113),r.e(2476),r.e(4253),r.e(6953)]).then(r.bind(r,96953)),Promise.all([r.e(5113),r.e(3300),r.e(9435)]).then(r.bind(r,19435)),Promise.all([r.e(3300),r.e(7081)]).then(r.bind(r,27081)),Promise.all([r.e(5113),r.e(2476),r.e(4253),r.e(5665),r.e(2709)]).then(r.bind(r,22709))]);return t.throwIfAborted(),d({addresses:{listen:["/p2p-circuit","/webrtc"]},peerStore:{maxAddressAge:1/0},transports:[h(),c(),s()],connectionEncrypters:[i()],streamMuxers:[o()],services:{identify:a(),identifyPush:l(),pairing:z.pairingService({name:n,protocol:"/nervos-ckb/khie/pairing/0.0.1",pairedPeerTimeoutMs:18e5},e)}})}async function j(e,t,r){let n;try{return n=await _(e,t,r),t.throwIfAborted(),new u.O8S.OwnerUnique(n,e=>e.stop())}catch(e){throw await n?.stop(),e}}let G=[5e3,1e4,2e4];class J{constructor(e,t){this.node=e,this.peerId=t,this.listenersController=new AbortController,this.stopped=!1;let r={signal:this.listenersController.signal};e.addEventListener("peer:disconnect",this.handlePeerDisconnect.bind(this),r),"u">typeof document&&document.addEventListener("visibilitychange",this.handleVisibilityChange.bind(this),r),this.handlePeerDisconnect()}stop(){this.stopped||(this.stopped=!0,this.cancelReconnect(),this.listenersController.abort())}handleVisibilityChange(){"visible"===document.visibilityState&&this.restartReconnect()}handlePeerDisconnect(e){(void 0===e||e.detail.equals(this.peerId))&&(this.node.services.pairing.refresh(this.peerId),this.restartReconnect())}restartReconnect(){this.cancelReconnect(),this.startReconnect()}startReconnect(){if(this.stopped||this.reconnectController)return;let e=new AbortController;this.reconnectController=e,this.reconnect(e).finally(()=>{this.reconnectController===e&&(this.reconnectController=void 0)})}cancelReconnect(){this.reconnectController?.abort(),this.reconnectController=void 0}async reconnect(e){try{await u.O8S.retry(G,async({index:t,resolve:r})=>{if(await u.O8S.waitForAvailability(e.signal),this.hasRequiredConnection(t))return r(void 0);try{await z.dialKnownAddresses(this.node,this.peerId,u.O8S.abortSignalAny([e.signal,AbortSignal.timeout(1e4)]))}catch(e){if(this.hasRequiredConnection(t))return r(void 0);throw e}if(this.hasRequiredConnection(t))return r(void 0);throw Error("Dial did not establish a connection")},{repeat:3e4,signal:e.signal})}catch{}}hasRequiredConnection(e){return this.node.getConnections(this.peerId).some(({direct:t,status:r})=>"open"===r&&(e>=4||t))}}var H=r(59690);let W={appEndpoint:"",canPair:!1,ownEndpoint:"",phase:"idle",relayState:"idle"};function K(e){for(let t of e.nodeSubscriptions.splice(0))t()}async function Y(e){K(e),e.connectionController?.stop();try{e.pendingSigner&&await e.pendingSigner.cleanup()}finally{try{await e.relayController?.stop()}finally{await e.nodeOwner?.dispose()}}}class Z{constructor(e){this.currentState=W,this.hasStarted=!1,this.client=e.client,this.name=e.name,this.onConnected=e.onConnected,this.onStateChange=e.onStateChange}get state(){return this.currentState}update(e){this.closing||(this.currentState={...this.currentState,...e},this.onStateChange())}beginOperation(e={}){this.update({...e,error:void 0,errorKind:void 0})}updateError(e,t={}){var r;this.update({...t,error:(0,d.g)(e),errorKind:(r=e)instanceof z.PairingEndpointError||r instanceof Error&&"UnsupportedProtocolError"===r.name?"incompatible-peer":void 0})}async start(e){if(this.hasStarted||this.closing)return;this.hasStarted=!0;let t={abortController:new AbortController,nodeSubscriptions:[]};this.resources=t;let r=t.abortController.signal;try{t.nodeOwner=await j(()=>!r.aborted&&!t.selectedPeer,r,this.name),r.throwIfAborted();let n=t.nodeOwner.value;this.update({canPair:!0}),this.observeNode(t,n),await this.connectRelay(e)}catch(e){this.updateError(e),await this.close()}}close(){if(this.closing)return this.closing;let e=this.resources;return this.resources=void 0,e?.abortController.abort(),this.closing=e?Y(e):Promise.resolve(),this.closing}observeNode(e,t){let r=0,n=()=>{let e=++r,n=t.getMultiaddrs();if(0===n.length)return void this.update({appEndpoint:"",ownEndpoint:""});let i=t.services.pairing.secret;Promise.all([z.encodePairingEndpoint(B,n,i,"connector"),z.encodePairingEndpoint("khie-wallet://app/connect",n,i,"connector")]).then(([t,n])=>{e===r&&this.update({appEndpoint:n,ownEndpoint:t})}).catch(t=>{e===r&&this.updateError(t)})};t.addEventListener("self:peer:update",n),e.nodeSubscriptions.push(()=>t.removeEventListener("self:peer:update",n),t.services.pairing.onSecretChanged(n),t.services.pairing.onError(e=>{this.updateError(e)}),t.services.pairing.onPaired(e=>{this.acceptPeer(e)})),n()}async connectRelay(e){let t,r=this.resources,n=r?.nodeOwner?.value;if(!n||!e||r.selectedPeer)return;let i=e.trim(),o=r.abortController.signal,s=r.relayController;this.beginOperation({relayState:"connecting"});try{t=new z.RelayConnectionController(n,[i],{onConnectionChange:e=>{r.relayController===t&&this.update({relayState:e?"connected":"connecting"})}}),r.relayController=t,await s?.stop(),await t.connect()}catch(e){if(t&&r.relayController!==t||o.aborted)return;this.updateError(e,{relayState:"failed"})}}async pair(e){let t=this.resources,r=t?.nodeOwner?.value;if(!r||!e||"idle"!==this.currentState.phase)return!1;this.beginOperation({phase:"pairing"});let n=t.abortController.signal;try{let t=await z.decodePairingEndpoint(e,"provider");return await r.services.pairing.pair(t,{signal:n}),!0}catch(e){return this.updateError(e),!1}finally{t.selectedPeer||this.update({phase:"idle"})}}async acceptPeer(e){let t,r=this.resources,n=r?.nodeOwner?.value;if(!r||!n||r.selectedPeer)return;let i=r.abortController.signal;r.selectedPeer=e,this.beginOperation({phase:"pairing"});let o=new z.JsonRpcTransportLibp2p(n,e,{protocol:"/nervos-ckb/khie/json-rpc/0.0.1",signal:i,onResponse:()=>n.services.pairing.refresh(e)});try{r.connectionController=new J(n,e),t=await u.O8S.SignerJsonRpc.new(this.client,{transport:o}),i.throwIfAborted()}catch(t){r.connectionController?.stop(),r.connectionController=void 0,r.selectedPeer=void 0,this.updateError(t,{phase:"idle"}),await n.services.pairing.unpair(e);return}r.pendingSigner={cleanup:this.createPairingCleanup(n,e,t),signer:t},await this.connectSigner()}createPairingCleanup(e,t,r){let n=()=>{},i=async()=>{n(),await e.services.pairing.unpair(t)};return n=e.services.pairing.onUnpaired(e=>{e.equals(t)&&(this.resources?.pendingSigner?.signer===r&&this.updateError(Error("The wallet unpaired. Go back and pair again."),{signer:void 0}),r.replace(),this.close())}),i}retrySigner(){return this.connectSigner()}async connectSigner(){let e=this.resources,t=e?.pendingSigner,r=e?.nodeOwner,n=e?.selectedPeer;if(!e||!t||!r||!n)return;let{cleanup:i,signer:o}=t;this.beginOperation({phase:"connecting",signer:o});let s=e.abortController.signal;try{if(await o.connect(),!await o.isConnected())throw Error("Khie signer did not connect");s.throwIfAborted(),K(e);let t=e.abortController,n=e.relayController,a=r.map(e=>e),l=e.connectionController,c=new u.O8S.OwnerUnique(a.value,async()=>{t.abort(),l?.stop();try{await i()}finally{try{await n?.stop()}finally{await a.dispose()}}}),h=new u.O8S.OwnerUnique(o,e=>e.disconnect()).map(e=>{let t=(0,H.PT)(e);return{wallet:t,signerInfo:new u.O8S.SignerInfo(t.name,e)}});o.onReplaced(()=>{h.dispose().catch(()=>{}),c.dispose().catch(()=>{})}),e.pendingSigner=void 0,this.resources=void 0;try{this.onConnected(h)}catch(e){throw await h.dispose(),e}}catch(e){this.updateError(e)}}}var Q=function(e,t,r,n){var i,o=arguments.length,s=o<3?t:null===n?n=Object.getOwnPropertyDescriptor(t,r):n;if("object"==typeof Reflect&&"function"==typeof Reflect.decorate)s=Reflect.decorate(e,t,r,n);else for(var a=e.length-1;a>=0;a--)(i=e[a])&&(s=(o<3?i(s):o>3?i(t,r,s):i(t,r))||s);return o>3&&s&&Object.defineProperty(t,r,s),s};let X=class extends n.WF{constructor(){super(...arguments),this.isAdvancedSettingsOpen=!1,this.khieEndpoint="",this.isScanning=!1,this.hasAttemptedToOpenApp=!1,this.qrScanned=e=>{this.khieEndpoint=e.value.trim(),this.isScanning=!1,this.pair()},this.scannerError=e=>{this.localError=`Unable to scan pairing code: ${(0,d.g)(e.error)}`,this.isScanning=!1}}get relayAddress(){return this.relayAddressOverride??this.defaultRelayAddress??"/dns4/relay.ckbccc.com/tcp/443/wss"}connectedCallback(){super.connectedCallback(),this.localError=void 0,this.relayAddressOverride=void 0,this.hasAttemptedToOpenApp=!1,this.session=new Z({name:this.appName,client:this.client,onConnected:e=>{this.dispatchEvent(new h.GI(()=>{if(e.isValid)try{this.dispatchEvent(new c.wV(e))}finally{e.dispose().catch(()=>{})}}))},onStateChange:()=>{"idle"!==this.session.state.phase&&(this.localError=void 0,this.hasAttemptedToOpenApp=!1),this.requestUpdate()}}),this.session.start(this.relayAddress.trim())}disconnectedCallback(){super.disconnectedCallback(),this.session.close()}close(){this.isScanning=!1,this.session.close()}cancelScan(){return!!this.isScanning&&(this.isScanning=!1,!0)}async pair(){let e=this.khieEndpoint.trim();e&&(this.localError=void 0,await this.session.pair(e)&&(this.khieEndpoint=""))}startScanner(){this.isScanning=!0,this.localError=void 0}connectRelay(){this.session.connectRelay(this.relayAddress.trim())}render(){let{appEndpoint:e,canPair:t,error:r,errorKind:i,ownEndpoint:c,phase:h,relayState:u,signer:f}=this.session.state,p=this.localError??r;return"pairing"===h||"connecting"===h?(0,n.qy)`<ccc-connecting
        .name=${f?.name??H.KZ}
        .icon=${(0,H.lR)(f?.icon)}
        .error=${p}
        .hint=${f?"Approve the connection in Khie to continue":"Establishing secure connection…"}
        .onRetry=${f?()=>{this.session.retrySigner()}:void 0}
      ></ccc-connecting>`:this.isScanning?(0,n.qy)`<ccc-qr-scanner
        @qr-scanned=${this.qrScanned}
        @error=${this.scannerError}
      ></ccc-qr-scanner>`:(0,n.qy)`
      <div class="pairing-layout">
        <section class="field pairing-side own-side">
          <label>Let a wallet scan this</label>
          <div class="endpoint-pair">
            <ccc-qr-code
              class="qr-code"
              .value=${c}
              alt="Connector pairing code"
              @error=${e=>{this.localError=(0,d.g)(e.error)}}
            ></ccc-qr-code>
            ${"failed"===u?(0,n.qy)`<ccc-button-pill @click=${()=>this.connectRelay()}>
                    ${a.S} Try again
                  </ccc-button-pill>`:c?(0,n.qy)`<div class="endpoint-details">
                      <div class="endpoint-actions">
                        <ccc-copy-button
                          .value=${c}
                          class="endpoint-copy"
                          title="Tap to copy pairing code"
                          aria-label="Copy connector pairing code"
                          @error=${e=>{this.localError=(0,d.g)(e.error)}}
                        >
                          <span>Tap to copy pairing code</span>
                        </ccc-copy-button>
                        ${e?(0,n.qy)`<a
                                class="open-app-pill"
                                href=${e}
                                @click=${()=>{this.hasAttemptedToOpenApp=!0}}
                                >Open Wallet</a
                              >`:void 0}
                      </div>
                      ${this.hasAttemptedToOpenApp&&e?(0,n.qy)`<span class="open-app-status" role="status"
                              >If the wallet app doesn't open, install a wallet
                              that supports Khie or pair manually.</span
                            >`:void 0}
                    </div>`:(0,n.qy)`<span class="endpoint-pending"
                      >Connecting relay…</span
                    >`}
          </div>
        </section>

        <div class="divider" aria-hidden="true"><span>or</span></div>

        <section class="field pairing-side remote-side">
          <label>Scan wallet code</label>
          <div class="remote-actions">
            <ccc-button @click=${()=>this.startScanner()}>
              ${l} Scan wallet code
            </ccc-button>
            <div class="endpoint-control">
              <ccc-input
                class="endpoint-input"
                .value=${this.khieEndpoint}
                aria-label="Wallet pairing code"
                placeholder="Or paste pairing code"
                spellcheck="false"
                @input=${e=>{this.khieEndpoint=e.currentTarget.value}}
                @keydown=${e=>{"Enter"===e.key&&this.pair()}}
              ></ccc-input>
              <button
                class="endpoint-submit"
                aria-label="Connect"
                title="Connect"
                ?disabled=${!t||!this.khieEndpoint.trim()}
                @click=${()=>this.pair()}
              >
                ${o.m}
              </button>
            </div>
            <p class="khie-help">
              Khie is a peer-to-peer protocol that connects wallets and
              applications.
              <a
                href=${c||B}
                target="_blank"
                rel="noopener noreferrer"
                >Learn more about Khie here</a
              >, where you can also connect a local wallet from the device where
              it is available.
            </p>
          </div>

          <button
            class="text-button advanced-toggle"
            aria-expanded=${this.isAdvancedSettingsOpen}
            aria-controls="khie-advanced-settings"
            @click=${()=>{this.isAdvancedSettingsOpen=!this.isAdvancedSettingsOpen}}
          >
            <span>Advanced settings</span>
            <span class="settings-chevron">${s.L}</span>
          </button>
        </section>

        ${this.isAdvancedSettingsOpen?(0,n.qy)`<section
                class="field advanced-settings"
                id="khie-advanced-settings"
              >
                <label>Relay multiaddr</label>
                <div class="relay-control">
                  <ccc-input
                    class="relay-input"
                    .value=${this.relayAddress}
                    aria-label="Relay multiaddr"
                    placeholder="/dns4/relay.example/tcp/443/wss"
                    spellcheck="false"
                    @input=${e=>{this.relayAddressOverride=e.currentTarget.value}}
                  ></ccc-input>
                  <button
                    ?disabled=${!t||!this.relayAddress.trim()||"connecting"===u}
                    @click=${()=>this.connectRelay()}
                  >
                    ${"connecting"===u?"Connecting…":"connected"===u?"Reconnect":"Connect relay"}
                  </button>
                </div>
              </section>`:void 0}
      </div>
      ${p&&!this.localError&&"incompatible-peer"===i?(0,n.qy)`<div class="compatibility-help" role="alert">
              <strong>This is not a compatible Khie pairing code</strong>
              <span>
                Scan a pairing code from a wallet.
                ${this.khieEndpoint?(0,n.qy)`<a
                        href=${this.khieEndpoint}
                        target="_blank"
                        rel="noopener noreferrer"
                        >Go here to learn more.</a
                      >`:void 0}
              </span>
            </div>`:void 0}
      ${p&&(this.localError||"incompatible-peer"!==i)?(0,n.qy)`<span class="error">${p}</span>`:void 0}
    `}static{this.styles=(0,n.AH)`
    :host {
      display: flex;
      width: min(44rem, calc(100vw - 4rem));
      flex-direction: column;
      gap: 1rem;
    }

    .pairing-layout {
      display: grid;
      min-width: 0;
      grid-template-columns: minmax(0, 1fr) 2.25rem minmax(0, 1fr);
      gap: 1rem;
    }

    .field {
      display: flex;
      min-width: 0;
      flex-direction: column;
      gap: 0.5rem;
    }

    label {
      font-size: 0.85rem;
      font-weight: 600;
    }

    .pairing-side {
      min-height: 17.5rem;
    }

    .own-side {
      grid-row: 1;
      grid-column: 1;
    }

    .remote-side {
      display: grid;
      grid-row: 1;
      grid-column: 3;
      grid-template-rows: auto minmax(0, 1fr) auto;
    }

    button {
      box-sizing: border-box;
      padding: 0.65rem 0.85rem;
      border: 1px solid var(--divider);
      border-radius: 0.4rem;
      color: var(--btn-color, inherit);
      background: var(--btn-primary);
      font: inherit;
      cursor: pointer;
    }

    button:hover:not(:disabled) {
      color: var(--btn-color-hover, var(--btn-color, inherit));
      background: var(--btn-primary-hover);
    }

    button:disabled {
      cursor: not-allowed;
      opacity: 0.55;
    }

    .endpoint-input {
      min-width: 0;
      height: 2.7rem;
    }

    .endpoint-pair {
      display: grid;
      min-width: 0;
      justify-items: center;
      gap: 0.75rem;
    }

    .qr-code {
      width: min(13rem, 100%);
    }

    .endpoint-details {
      display: grid;
      width: 100%;
      min-width: 0;
      gap: 0.25rem;
    }

    .endpoint-actions {
      display: flex;
      flex-wrap: wrap;
      width: 100%;
      min-width: 0;
      align-items: center;
      justify-content: center;
      gap: 0.5rem;
    }

    .open-app-pill {
      display: inline-flex;
      align-items: center;
      padding: 0.25rem 1rem;
      border-radius: 9999px;
      color: var(--btn-color, inherit);
      background: var(--btn-secondary);
      font-size: 0.72rem;
      text-decoration: none;
      transition:
        background 0.15s ease-in-out,
        color 0.15s ease-in-out;
      white-space: nowrap;
    }

    .open-app-pill:hover {
      color: var(--btn-color-hover, var(--btn-color, inherit));
      background: var(--btn-secondary-hover);
    }

    .open-app-status {
      color: var(--tip-color);
      font-size: 0.72rem;
      text-align: center;
    }

    .endpoint-pending {
      box-sizing: border-box;
      width: 100%;
      min-height: 2.7rem;
    }

    .endpoint-copy {
      box-sizing: border-box;
      display: flex;
      width: fit-content;
      max-width: 100%;
      min-width: 0;
      align-items: center;
      gap: 0.7rem;
      color: var(--btn-color, inherit);
      cursor: pointer;
      text-align: left;
      transition: color 0.15s ease-in-out;
    }

    .endpoint-copy:hover {
      color: var(--btn-color-hover, var(--btn-color, inherit));
    }

    .endpoint-copy span {
      overflow: hidden;
      font-family: monospace;
      font-size: 0.72rem;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .endpoint-pending {
      display: flex;
      padding: 0.65rem 0.85rem;
      align-items: center;
      justify-content: center;
      color: var(--tip-color);
      font-size: 0.8rem;
    }

    .khie-help {
      margin: 0.25rem 0 0;
      color: var(--tip-color);
      font-size: 0.72rem;
      line-height: 1.4;
    }

    .khie-help a {
      color: inherit;
      text-underline-offset: 0.15em;
      transition: color 0.15s ease-in-out;
    }

    .khie-help a:hover {
      color: var(--btn-color-hover, var(--btn-color, inherit));
    }

    .divider {
      position: relative;
      display: grid;
      grid-row: 1;
      grid-column: 2;
      color: var(--tip-color);
      font-size: 0.7rem;
      place-items: center;
      text-transform: uppercase;
    }

    .divider::before {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 50%;
      width: 1px;
      background: var(--divider);
      content: "";
    }

    .divider span {
      z-index: 1;
      padding: 0.5rem 0.25rem;
      background: var(--background);
    }

    .remote-actions {
      display: grid;
      align-content: center;
      gap: 0.5rem;
    }

    .endpoint-control,
    .relay-control {
      display: grid;
      min-width: 0;
      grid-template-columns: minmax(0, 1fr) auto;
    }

    .endpoint-control {
      overflow: hidden;
      border: 1px solid var(--divider);
      border-radius: 0.4rem;
    }

    .endpoint-control:focus-within {
      border-color: var(--tip-color-hover, var(--tip-color));
    }

    .endpoint-input::part(input) {
      height: 100%;
      padding: 0.65rem;
      border: 0;
      border-radius: 0;
    }

    .endpoint-submit {
      display: grid;
      width: 2.7rem;
      height: 2.7rem;
      padding: 0;
      border: 0;
      border-radius: 0;
      color: var(--btn-color-hover, var(--btn-color, inherit));
      background: transparent;
      place-items: center;
    }

    .endpoint-submit:hover:not(:disabled) {
      background: transparent;
    }

    .endpoint-submit:disabled {
      color: var(--divider);
      opacity: 1;
    }

    .endpoint-submit svg {
      width: 1.3rem;
      height: 1.3rem;
    }

    .text-button {
      padding: 0;
      border: 0;
      color: var(--tip-color);
      background: transparent;
      font-size: 0.72rem;
    }

    .text-button:hover:not(:disabled) {
      color: var(--tip-color-hover, var(--tip-color));
      background: transparent;
    }

    .advanced-toggle {
      display: flex;
      align-items: center;
      justify-self: end;
      gap: 0.3rem;
    }

    .settings-chevron {
      display: grid;
      transform: rotate(-90deg);
      transition: transform 0.15s ease-in-out;
      --left-stroke-width: 2.5;
    }

    .settings-chevron svg {
      width: 0.65rem;
      height: 0.65rem;
    }

    .advanced-toggle[aria-expanded="true"] .settings-chevron {
      transform: rotate(90deg);
    }

    .advanced-settings {
      grid-row: 2;
      grid-column: 1 / -1;
      animation: advanced-settings-enter 0.2s ease-out both;
    }

    .relay-control {
      gap: 0.5rem;
    }

    .relay-input {
      min-width: 0;
      height: 100%;
    }

    .relay-input::part(input) {
      height: 100%;
      padding: 0.65rem;
      border-color: var(--divider);
      border-radius: 0.4rem;
    }

    .relay-control button {
      white-space: nowrap;
    }

    @keyframes advanced-settings-enter {
      from {
        opacity: 0;
        transform: translateY(-0.35rem);
      }
    }

    .error {
      display: block;
      color: var(--tip-color);
      font-size: 0.8rem;
      text-align: center;
    }

    .compatibility-help {
      display: grid;
      padding: 0.8rem 0.9rem;
      border: 1px solid var(--divider);
      border-radius: 0.4rem;
      gap: 0.3rem;
    }

    .compatibility-help strong {
      font-size: 0.85rem;
    }

    .compatibility-help span {
      color: var(--tip-color);
      font-size: 0.78rem;
      line-height: 1.45;
    }

    .compatibility-help a {
      color: inherit;
      text-decoration: underline;
      text-underline-offset: 0.15em;
    }

    @media (max-width: 40rem) {
      :host {
        width: min(28rem, calc(100vw - 4rem));
      }

      .qr-code {
        /* I hate Apple */
        width: min(22rem, calc(100% - 1.5rem));
        height: min(22rem, calc(100vw - 5.5rem));
      }

      .pairing-layout {
        grid-template-columns: minmax(0, 1fr);
      }

      .divider {
        height: 1.25rem;
        grid-row: 2;
        grid-column: 1;
      }

      .divider::before {
        top: 50%;
        right: 0;
        bottom: auto;
        left: 0;
        width: auto;
        height: 1px;
      }

      .divider span {
        padding: 0.25rem 0.5rem;
      }

      .remote-side {
        min-height: 11rem;
        grid-row: 3;
        grid-column: 1;
      }

      .advanced-settings {
        grid-row: 4;
      }
    }
  `}};Q([(0,i.MZ)({attribute:!1})],X.prototype,"appName",void 0),Q([(0,i.MZ)({attribute:!1})],X.prototype,"client",void 0),Q([(0,i.MZ)({attribute:!1})],X.prototype,"defaultRelayAddress",void 0),Q([(0,i.wk)()],X.prototype,"relayAddressOverride",void 0),Q([(0,i.wk)()],X.prototype,"isAdvancedSettingsOpen",void 0),Q([(0,i.wk)()],X.prototype,"khieEndpoint",void 0),Q([(0,i.wk)()],X.prototype,"isScanning",void 0),Q([(0,i.wk)()],X.prototype,"hasAttemptedToOpenApp",void 0),Q([(0,i.wk)()],X.prototype,"localError",void 0),X=Q([(0,i.EM)("ccc-khie-pairing")],X)},2815:(e,t,r)=>{r.d(t,{A:()=>n});function n(){let e={};return e.promise=new Promise((t,r)=>{e.resolve=t,e.reject=r}),e}},5367:(e,t,r)=>{r.d(t,{I:()=>l});var n=r(50840);function i(e,t){null==t&&(t=e.reduce((e,t)=>e+t.length,0));let r=(0,n.K)(t),i=0;for(let t of e)r.set(t,i),i+=t.length;if(r?.buffer instanceof ArrayBuffer)return r;let o=r.slice();return new Uint8Array(o.buffer,0,o.byteLength)}var o=r(64434);let s=Symbol.for("@achingbrain/uint8arraylist");function a(e,t){if(null==t||t<0)throw RangeError("index is out of bounds");let r=0;for(let n of e){let e=r+n.byteLength;if(t<e)return{buf:n,index:t-r};r=e}throw RangeError("index is out of bounds")}class l{bufs;length;[s]=!0;constructor(...e){this.bufs=[],this.length=0,e.length>0&&this.appendAll(e)}*[Symbol.iterator](){yield*this.bufs}get byteLength(){return this.length}append(...e){this.appendAll(e)}appendAll(e){let t=0;for(let r of e)if(r instanceof Uint8Array)t+=r.byteLength,this.bufs.push(r);else if(r?.[s])for(let e of(t+=r.byteLength,r.bufs))this.bufs.push(e);else throw Error("Could not append value, must be an Uint8Array or a Uint8ArrayList");this.length+=t}prepend(...e){this.prependAll(e)}prependAll(e){let t=0;for(let r of e.reverse())if(r instanceof Uint8Array)t+=r.byteLength,this.bufs.unshift(r);else if(r?.[s])t+=r.byteLength,this.bufs.unshift(...r.bufs);else throw Error("Could not prepend value, must be an Uint8Array or a Uint8ArrayList");this.length+=t}get(e){let t=a(this.bufs,e);return t.buf[t.index]}set(e,t){let r=a(this.bufs,e);r.buf[r.index]=t}write(e,t=0){if(e instanceof Uint8Array)for(let r=0;r<e.length;r++)this.set(t+r,e[r]);else if(e?.[s])for(let r=0;r<e.length;r++)this.set(t+r,e.get(r));else throw Error("Could not write value, must be an Uint8Array or a Uint8ArrayList")}consume(e){if(!Number.isNaN(e=Math.trunc(e))&&!(e<=0)){if(e===this.byteLength){this.bufs=[],this.length=0;return}for(;this.bufs.length>0;)if(e>=this.bufs[0].byteLength)e-=this.bufs[0].byteLength,this.length-=this.bufs[0].byteLength,this.bufs.shift();else{this.bufs[0]=this.bufs[0].subarray(e),this.length-=e;break}}}slice(e,t){let{bufs:r,length:n}=this._subList(e,t);return i(r,n)}subarray(e,t){let{bufs:r,length:n}=this._subList(e,t);return 1===r.length?r[0]:i(r,n)}sublist(e,t){let{bufs:r,length:n}=this._subList(e,t),i=new l;return i.length=n,i.bufs=r,i}_subList(e,t){if(e=e??0,t=t??this.length,e<0&&(e=this.length+e),t<0&&(t=this.length+t),e<0||t>this.length)throw RangeError("index is out of bounds");if(e===t)return{bufs:[],length:0};if(0===e&&t===this.length)return{bufs:[...this.bufs],length:this.length};let r=[],n=0;for(let i=0;i<this.bufs.length;i++){let o=this.bufs[i],s=n,a=s+o.byteLength;if(n=a,e>=a)continue;let l=e>=s&&e<a,c=t>s&&t<=a;if(l&&c){if(e===s&&t===a){r.push(o);break}let n=e-s;r.push(o.subarray(n,n+(t-e)));break}if(l){if(0===e){r.push(o);continue}r.push(o.subarray(e-s));continue}if(c){if(t===a){r.push(o);break}r.push(o.subarray(0,t-s));break}r.push(o)}return{bufs:r,length:t-e}}indexOf(e,t=0){let r;if(!e?.[s]&&!(e instanceof Uint8Array))throw TypeError('The "value" argument must be a Uint8ArrayList or Uint8Array');let n=e instanceof Uint8Array?e:e.subarray();if(isNaN(t=Number(t??0))&&(t=0),t<0&&(t=this.length+t),t<0&&(t=0),0===e.length)return t>this.length?this.length:t;let i=n.byteLength;if(0===i)throw TypeError("search must be at least 1 byte long");let o=new Int32Array(256);for(let e=0;e<256;e++)o[e]=-1;for(let e=0;e<i;e++)o[n[e]]=e;let a=this.byteLength-n.byteLength,l=n.byteLength-1;for(let e=t;e<=a;e+=r){r=0;for(let t=l;t>=0;t--){let i=this.get(e+t);if(n[t]!==i){r=Math.max(1,t-o[i]);break}}if(0===r)return e}return -1}getInt8(e){let t=this.subarray(e,e+1);return new DataView(t.buffer,t.byteOffset,t.byteLength).getInt8(0)}setInt8(e,t){let r=(0,n.K)(1);new DataView(r.buffer,r.byteOffset,r.byteLength).setInt8(0,t),this.write(r,e)}getInt16(e,t){let r=this.subarray(e,e+2);return new DataView(r.buffer,r.byteOffset,r.byteLength).getInt16(0,t)}setInt16(e,t,r){let i=(0,n.c)(2);new DataView(i.buffer,i.byteOffset,i.byteLength).setInt16(0,t,r),this.write(i,e)}getInt32(e,t){let r=this.subarray(e,e+4);return new DataView(r.buffer,r.byteOffset,r.byteLength).getInt32(0,t)}setInt32(e,t,r){let i=(0,n.c)(4);new DataView(i.buffer,i.byteOffset,i.byteLength).setInt32(0,t,r),this.write(i,e)}getBigInt64(e,t){let r=this.subarray(e,e+8);return new DataView(r.buffer,r.byteOffset,r.byteLength).getBigInt64(0,t)}setBigInt64(e,t,r){let i=(0,n.c)(8);new DataView(i.buffer,i.byteOffset,i.byteLength).setBigInt64(0,t,r),this.write(i,e)}getUint8(e){let t=this.subarray(e,e+1);return new DataView(t.buffer,t.byteOffset,t.byteLength).getUint8(0)}setUint8(e,t){let r=(0,n.K)(1);new DataView(r.buffer,r.byteOffset,r.byteLength).setUint8(0,t),this.write(r,e)}getUint16(e,t){let r=this.subarray(e,e+2);return new DataView(r.buffer,r.byteOffset,r.byteLength).getUint16(0,t)}setUint16(e,t,r){let i=(0,n.c)(2);new DataView(i.buffer,i.byteOffset,i.byteLength).setUint16(0,t,r),this.write(i,e)}getUint32(e,t){let r=this.subarray(e,e+4);return new DataView(r.buffer,r.byteOffset,r.byteLength).getUint32(0,t)}setUint32(e,t,r){let i=(0,n.c)(4);new DataView(i.buffer,i.byteOffset,i.byteLength).setUint32(0,t,r),this.write(i,e)}getBigUint64(e,t){let r=this.subarray(e,e+8);return new DataView(r.buffer,r.byteOffset,r.byteLength).getBigUint64(0,t)}setBigUint64(e,t,r){let i=(0,n.c)(8);new DataView(i.buffer,i.byteOffset,i.byteLength).setBigUint64(0,t,r),this.write(i,e)}getFloat32(e,t){let r=this.subarray(e,e+4);return new DataView(r.buffer,r.byteOffset,r.byteLength).getFloat32(0,t)}setFloat32(e,t,r){let i=(0,n.c)(4);new DataView(i.buffer,i.byteOffset,i.byteLength).setFloat32(0,t,r),this.write(i,e)}getFloat64(e,t){let r=this.subarray(e,e+8);return new DataView(r.buffer,r.byteOffset,r.byteLength).getFloat64(0,t)}setFloat64(e,t,r){let i=(0,n.c)(8);new DataView(i.buffer,i.byteOffset,i.byteLength).setFloat64(0,t,r),this.write(i,e)}equals(e){if(null==e||!(e instanceof l)||e.bufs.length!==this.bufs.length)return!1;for(let t=0;t<this.bufs.length;t++)if(!(0,o.a)(this.bufs[t],e.bufs[t]))return!1;return!0}static fromUint8Arrays(e,t){let r=new l;return r.bufs=e,null==t&&(t=e.reduce((e,t)=>e+t.byteLength,0)),r.length=t,r}}},6320:(e,t,r)=>{r.r(t),r.d(t,{identity:()=>s});var n=r(11416),i=r(61194);let o=n.au,s={code:0,name:"identity",encode:o,digest:function(e,t){if(t?.truncate!=null&&t.truncate!==e.byteLength){if(t.truncate<0||t.truncate>e.byteLength)throw Error(`Invalid truncate option, must be less than or equal to ${e.byteLength}`);e=e.subarray(0,t.truncate)}return i.vt(0,o(e))}}},6594:(e,t,r)=>{r.d(t,{do:()=>a,vm:()=>o,JI:()=>s});class n{index=0;input="";new(e){return this.index=0,this.input=e,this}readAtomically(e){let t=this.index,r=e();return void 0===r&&(this.index=t),r}parseWith(e){let t=e();if(this.index===this.input.length)return t}peekChar(){if(!(this.index>=this.input.length))return this.input[this.index]}readChar(){if(!(this.index>=this.input.length))return this.input[this.index++]}readGivenChar(e){return this.readAtomically(()=>{let t=this.readChar();if(t===e)return t})}readSeparator(e,t,r){return this.readAtomically(()=>{if(!(t>0)||void 0!==this.readGivenChar(e))return r()})}readNumber(e,t,r,n){return this.readAtomically(()=>{let i=0,o=0,s=this.peekChar();if(void 0===s)return;let a=2**(8*n)-1;for(;;){let r=this.readAtomically(()=>{let t=this.readChar();if(void 0===t)return;let r=Number.parseInt(t,e);if(!Number.isNaN(r))return r});if(void 0===r)break;if(i*=e,(i+=r)>a||(o+=1,void 0!==t&&o>t))return}return 0===o||!r&&"0"===s&&o>1?void 0:i})}readIPv4Addr(){return this.readAtomically(()=>{let e=new Uint8Array(4);for(let t=0;t<e.length;t++){let r=this.readSeparator(".",t,()=>this.readNumber(10,3,!1,1));if(void 0===r)return;e[t]=r}return e})}readIPv6Addr(){let e=e=>{for(let t=0;t<e.length/2;t++){let r=2*t;if(t<e.length-3){let n=this.readSeparator(":",t,()=>this.readIPv4Addr());if(void 0!==n)return e[r]=n[0],e[r+1]=n[1],e[r+2]=n[2],e[r+3]=n[3],[r+4,!0]}let n=this.readSeparator(":",t,()=>this.readNumber(16,4,!0,2));if(void 0===n)return[r,!1];e[r]=n>>8,e[r+1]=255&n}return[e.length,!1]};return this.readAtomically(()=>{let t=new Uint8Array(16),[r,n]=e(t);if(16===r)return t;if(n||void 0===this.readGivenChar(":")||void 0===this.readGivenChar(":"))return;let i=new Uint8Array(14),[o]=e(i.subarray(0,16-(r+2)));return t.set(i.subarray(0,o),16-o),t})}readIPAddr(){return this.readIPv4Addr()??this.readIPv6Addr()}}let i=new n;function o(e){if(!(e.length>15))return i.new(e).parseWith(()=>i.readIPv4Addr())}function s(e){if(e.includes("%")&&(e=e.split("%")[0]),!(e.length>45))return i.new(e).parseWith(()=>i.readIPv6Addr())}function a(e,t=!1){if(e.includes("%")&&(e=e.split("%")[0]),e.length>45)return;let r=i.new(e).parseWith(()=>i.readIPAddr());if(r)return t&&4===r.length?Uint8Array.from([0,0,0,0,0,0,0,0,0,0,255,255,r[0],r[1],r[2],r[3]]):r}},9047:(e,t,r)=>{r.r(t),r.d(t,{sha256:()=>o,sha512:()=>s});var n=r(96113);function i(e){return async t=>new Uint8Array(await crypto.subtle.digest(e,t))}let o=(0,n.H)({name:"sha2-256",code:18,encode:i("SHA-256")}),s=(0,n.H)({name:"sha2-512",code:19,encode:i("SHA-512")})},22480:(e,t,r)=>{r.d(t,{Ny:()=>a});var n=r(2815);class i{buffer;mask;top;btm;next;constructor(e){if(!(e>0)||(e-1&e)!=0)throw Error("Max size for a FixedFIFO should be a power of two");this.buffer=Array(e),this.mask=e-1,this.top=0,this.btm=0,this.next=null}push(e){return void 0===this.buffer[this.top]&&(this.buffer[this.top]=e,this.top=this.top+1&this.mask,!0)}shift(){let e=this.buffer[this.btm];if(void 0!==e)return this.buffer[this.btm]=void 0,this.btm=this.btm+1&this.mask,e}isEmpty(){return void 0===this.buffer[this.btm]}}class o{size;hwm;head;tail;constructor(e={}){this.hwm=e.splitLimit??16,this.head=new i(this.hwm),this.tail=this.head,this.size=0}calculateSize(e){return e?.byteLength!=null?e.byteLength:1}push(e){if(e?.value!=null&&(this.size+=this.calculateSize(e.value)),!this.head.push(e)){let t=this.head;this.head=t.next=new i(2*this.head.buffer.length),this.head.push(e)}}shift(){let e=this.tail.shift();if(void 0===e&&null!=this.tail.next){let t=this.tail.next;this.tail.next=null,this.tail=t,e=this.tail.shift()}return e?.value!=null&&(this.size-=this.calculateSize(e.value)),e}isEmpty(){return this.head.isEmpty()}}class s extends Error{type;code;constructor(e,t){super(e??"The operation was aborted"),this.type="aborted",this.code=t??"ABORT_ERR"}}function a(e={}){return function(e,t){let r,i,a,l=(t=t??{}).onEnd,c=new o,h=(0,n.A)(),d=e=>null!=i?i(e):(c.push(e),r),u=e=>{if(a)return r;if(t?.objectMode!==!0&&e?.byteLength==null)throw Error("objectMode was not true but tried to push non-Uint8Array value");return d({done:!1,value:e})},f=e=>a?r:(a=!0,null!=e?(c=new o,null!=i)?i({error:e}):(c.push({error:e}),r):d({done:!0}));if(r={[Symbol.asyncIterator](){return this},next:async()=>{try{if(!c.isEmpty())return e(c);if(a)return{done:!0};return await new Promise((t,n)=>{i=o=>{i=null,c.push(o);try{t(e(c))}catch(e){n(e)}return r}})}finally{c.isEmpty()&&queueMicrotask(()=>{h.resolve(),h=(0,n.A)()})}},return:()=>(c=new o,f(),{done:!0}),throw:e=>(f(e),{done:!0}),push:u,end:f,get readableLength(){return c.size},onEmpty:async e=>{let t,r,n=e?.signal;if(n?.throwIfAborted(),!c.isEmpty()){null!=n&&(t=new Promise((e,t)=>{r=()=>{t(new s)},n.addEventListener("abort",r)}));try{await Promise.race([h.promise,t])}finally{null!=r&&null!=n&&n?.removeEventListener("abort",r)}}}},null==l)return r;let p=r;return r={[Symbol.asyncIterator](){return this},next:()=>p.next(),throw:e=>(p.throw(e),null!=l&&(l(e),l=void 0),{done:!0}),return:()=>(p.return(),null!=l&&(l(),l=void 0),{done:!0}),push:u,end:e=>(p.end(e),null!=l&&(l(e),l=void 0),r),get readableLength(){return p.readableLength},onEmpty:e=>p.onEmpty(e)}}(e=>{let t=e.shift();if(null==t)return{done:!0};if(null!=t.error)throw t.error;return{done:!0===t.done,value:t.value}},e)}},23576:(e,t,r)=>{r.d(t,{Fo:()=>q});var n={};r.r(n),r.d(n,{base10:()=>u});var i={};r.r(i),r.d(i,{base16:()=>f,base16upper:()=>p});var o={};r.r(o),r.d(o,{base2:()=>g});var s={};r.r(s),r.d(s,{base256emoji:()=>w});var a={};r.r(a),r.d(a,{base8:()=>S});var l={};r.r(l),r.d(l,{identity:()=>P});var c={};r.r(c),r.d(c,{code:()=>O,decode:()=>k,encode:()=>U,name:()=>T});var h={};r.r(h),r.d(h,{code:()=>D,decode:()=>$,encode:()=>N,name:()=>R});var d=r(78745);let u=(0,d._Q)({prefix:"9",name:"base10",alphabet:"0123456789"}),f=(0,d.yE)({prefix:"f",name:"base16",alphabet:"0123456789abcdef",bitsPerChar:4,caseInsensitive:!0}),p=(0,d.yE)({prefix:"F",name:"base16upper",alphabet:"0123456789ABCDEF",bitsPerChar:4,caseInsensitive:!0}),g=(0,d.yE)({prefix:"0",name:"base2",alphabet:"01",bitsPerChar:1}),b=Array.from("\uD83D\uDE80\uD83E\uDE90☄\uD83D\uDEF0\uD83C\uDF0C\uD83C\uDF11\uD83C\uDF12\uD83C\uDF13\uD83C\uDF14\uD83C\uDF15\uD83C\uDF16\uD83C\uDF17\uD83C\uDF18\uD83C\uDF0D\uD83C\uDF0F\uD83C\uDF0E\uD83D\uDC09☀\uD83D\uDCBB\uD83D\uDDA5\uD83D\uDCBE\uD83D\uDCBF\uD83D\uDE02❤\uD83D\uDE0D\uD83E\uDD23\uD83D\uDE0A\uD83D\uDE4F\uD83D\uDC95\uD83D\uDE2D\uD83D\uDE18\uD83D\uDC4D\uD83D\uDE05\uD83D\uDC4F\uD83D\uDE01\uD83D\uDD25\uD83E\uDD70\uD83D\uDC94\uD83D\uDC96\uD83D\uDC99\uD83D\uDE22\uD83E\uDD14\uD83D\uDE06\uD83D\uDE44\uD83D\uDCAA\uD83D\uDE09☺\uD83D\uDC4C\uD83E\uDD17\uD83D\uDC9C\uD83D\uDE14\uD83D\uDE0E\uD83D\uDE07\uD83C\uDF39\uD83E\uDD26\uD83C\uDF89\uD83D\uDC9E✌✨\uD83E\uDD37\uD83D\uDE31\uD83D\uDE0C\uD83C\uDF38\uD83D\uDE4C\uD83D\uDE0B\uD83D\uDC97\uD83D\uDC9A\uD83D\uDE0F\uD83D\uDC9B\uD83D\uDE42\uD83D\uDC93\uD83E\uDD29\uD83D\uDE04\uD83D\uDE00\uD83D\uDDA4\uD83D\uDE03\uD83D\uDCAF\uD83D\uDE48\uD83D\uDC47\uD83C\uDFB6\uD83D\uDE12\uD83E\uDD2D❣\uD83D\uDE1C\uD83D\uDC8B\uD83D\uDC40\uD83D\uDE2A\uD83D\uDE11\uD83D\uDCA5\uD83D\uDE4B\uD83D\uDE1E\uD83D\uDE29\uD83D\uDE21\uD83E\uDD2A\uD83D\uDC4A\uD83E\uDD73\uD83D\uDE25\uD83E\uDD24\uD83D\uDC49\uD83D\uDC83\uD83D\uDE33✋\uD83D\uDE1A\uD83D\uDE1D\uD83D\uDE34\uD83C\uDF1F\uD83D\uDE2C\uD83D\uDE43\uD83C\uDF40\uD83C\uDF37\uD83D\uDE3B\uD83D\uDE13⭐✅\uD83E\uDD7A\uD83C\uDF08\uD83D\uDE08\uD83E\uDD18\uD83D\uDCA6✔\uD83D\uDE23\uD83C\uDFC3\uD83D\uDC90☹\uD83C\uDF8A\uD83D\uDC98\uD83D\uDE20☝\uD83D\uDE15\uD83C\uDF3A\uD83C\uDF82\uD83C\uDF3B\uD83D\uDE10\uD83D\uDD95\uD83D\uDC9D\uD83D\uDE4A\uD83D\uDE39\uD83D\uDDE3\uD83D\uDCAB\uD83D\uDC80\uD83D\uDC51\uD83C\uDFB5\uD83E\uDD1E\uD83D\uDE1B\uD83D\uDD34\uD83D\uDE24\uD83C\uDF3C\uD83D\uDE2B⚽\uD83E\uDD19☕\uD83C\uDFC6\uD83E\uDD2B\uD83D\uDC48\uD83D\uDE2E\uD83D\uDE46\uD83C\uDF7B\uD83C\uDF43\uD83D\uDC36\uD83D\uDC81\uD83D\uDE32\uD83C\uDF3F\uD83E\uDDE1\uD83C\uDF81⚡\uD83C\uDF1E\uD83C\uDF88❌✊\uD83D\uDC4B\uD83D\uDE30\uD83E\uDD28\uD83D\uDE36\uD83E\uDD1D\uD83D\uDEB6\uD83D\uDCB0\uD83C\uDF53\uD83D\uDCA2\uD83E\uDD1F\uD83D\uDE41\uD83D\uDEA8\uD83D\uDCA8\uD83E\uDD2C✈\uD83C\uDF80\uD83C\uDF7A\uD83E\uDD13\uD83D\uDE19\uD83D\uDC9F\uD83C\uDF31\uD83D\uDE16\uD83D\uDC76\uD83E\uDD74▶➡❓\uD83D\uDC8E\uD83D\uDCB8⬇\uD83D\uDE28\uD83C\uDF1A\uD83E\uDD8B\uD83D\uDE37\uD83D\uDD7A⚠\uD83D\uDE45\uD83D\uDE1F\uD83D\uDE35\uD83D\uDC4E\uD83E\uDD32\uD83E\uDD20\uD83E\uDD27\uD83D\uDCCC\uD83D\uDD35\uD83D\uDC85\uD83E\uDDD0\uD83D\uDC3E\uD83C\uDF52\uD83D\uDE17\uD83E\uDD11\uD83C\uDF0A\uD83E\uDD2F\uD83D\uDC37☎\uD83D\uDCA7\uD83D\uDE2F\uD83D\uDC86\uD83D\uDC46\uD83C\uDFA4\uD83D\uDE47\uD83C\uDF51❄\uD83C\uDF34\uD83D\uDCA3\uD83D\uDC38\uD83D\uDC8C\uD83D\uDCCD\uD83E\uDD40\uD83E\uDD22\uD83D\uDC45\uD83D\uDCA1\uD83D\uDCA9\uD83D\uDC50\uD83D\uDCF8\uD83D\uDC7B\uD83E\uDD10\uD83E\uDD2E\uD83C\uDFBC\uD83E\uDD75\uD83D\uDEA9\uD83C\uDF4E\uD83C\uDF4A\uD83D\uDC7C\uD83D\uDC8D\uD83D\uDCE3\uD83E\uDD42"),m=b.reduce((e,t,r)=>(e[r]=t,e),[]),y=b.reduce((e,t,r)=>{let n=t.codePointAt(0);if(null==n)throw Error(`Invalid character: ${t}`);return e[n]=r,e},[]),w=(0,d.HT)({prefix:"\uD83D\uDE80",name:"base256emoji",encode:function(e){return e.reduce((e,t)=>e+=m[t],"")},decode:function(e){let t=[];for(let r of e){let e=r.codePointAt(0);if(null==e)throw Error(`Invalid character: ${r}`);let n=y[e];if(null==n)throw Error(`Non-base256emoji character: ${r}`);t.push(n)}return new Uint8Array(t)}});var v=r(63422),E=r(20786),L=r(81830),x=r(34085);let S=(0,d.yE)({prefix:"7",name:"base8",alphabet:"01234567",bitsPerChar:3});var A=r(11416);let P=(0,d.HT)({prefix:"\0",name:"identity",encode:e=>(0,A.dI)((0,A.au)(e)),decode:e=>(0,A.au)((0,A.sH)(e))}),I=new TextEncoder,C=new TextDecoder,T="json",O=512;function U(e){return I.encode(JSON.stringify(e))}function k(e){return JSON.parse(C.decode(e))}let R="raw",D=85;function N(e){return(0,A.au)(e)}function $(e){return(0,A.au)(e)}var M=r(6320),V=r(9047);r(52299);let q={...l,...o,...a,...n,...i,...v,...E,...L,...x,...s};({...V,...M})},34085:(e,t,r)=>{r.r(t),r.d(t,{base64:()=>i,base64pad:()=>o,base64url:()=>s,base64urlpad:()=>a});var n=r(78745);let i=(0,n.yE)({prefix:"m",name:"base64",alphabet:"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/",bitsPerChar:6}),o=(0,n.yE)({prefix:"M",name:"base64pad",alphabet:"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=",bitsPerChar:6}),s=(0,n.yE)({prefix:"u",name:"base64url",alphabet:"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_",bitsPerChar:6}),a=(0,n.yE)({prefix:"U",name:"base64urlpad",alphabet:"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_=",bitsPerChar:6})},35653:(e,t,r)=>{r.d(t,{A:()=>c});var n=r(2815),i=r(89764);class o{readNext;haveNext;ended;nextResult;error;constructor(){this.ended=!1,this.readNext=(0,n.A)(),this.haveNext=(0,n.A)()}[Symbol.asyncIterator](){return this}async next(){if(null==this.nextResult&&await this.haveNext.promise,null==this.nextResult)throw Error("HaveNext promise resolved but nextResult was undefined");let e=this.nextResult;return this.nextResult=void 0,this.readNext.resolve(),this.readNext=(0,n.A)(),e}async throw(e){return this.ended=!0,this.error=e,null!=e&&(this.haveNext.promise.catch(()=>{}),this.haveNext.reject(e)),{done:!0,value:void 0}}async return(){let e={done:!0,value:void 0};return this.ended=!0,this.nextResult=e,this.haveNext.resolve(),e}async push(e,t){await this._push(e,t)}async end(e,t){null!=e?await this.throw(e):await this._push(void 0,t)}async _push(e,t){if(null!=e&&this.ended)throw this.error??Error("Cannot push value onto an ended pushable");for(;null!=this.nextResult;)await this.readNext.promise;null!=e?this.nextResult={done:!1,value:e}:(this.ended=!0,this.nextResult={done:!0,value:void 0}),this.haveNext.resolve(),this.haveNext=(0,n.A)(),await (0,i.W)(this.readNext.promise,t?.signal,t)}}function s(e){return null!=e[Symbol.asyncIterator]}async function a(e,t,r){try{await Promise.all(e.map(async e=>{for(;;){let{value:n,done:i}=await e.next();if(!0===i)break;await t.push(n,{signal:r}),r.throwIfAborted()}})),await t.end(void 0,{signal:r})}catch(e){await t.end(e,{signal:r}).catch(()=>{})}}async function*l(e){let t=new AbortController,r=new o,n=e.map(e=>s(e)?e[Symbol.asyncIterator]():e[Symbol.iterator]());a(n,r,t.signal).catch(()=>{});try{yield*r}finally{for(let e of(t.abort(),n))try{Promise.resolve(e.return?.()).catch(()=>{})}catch{}}}let c=function(...e){let t=[];for(let r of e)s(r)||t.push(r);return t.length===e.length?function*(e){for(let t of e)yield*t}(t):l(e)}},50840:(e,t,r)=>{function n(e=0){return new Uint8Array(e)}function i(e=0){return new Uint8Array(e)}r.d(t,{K:()=>i,c:()=>n})},52299:(e,t,r)=>{r.d(t,{TO:()=>n.TO}),r(11416);var n=r(94263);r(61194),r(96113),r(65844)},52537:(e,t,r)=>{function n(e){if(e<128)return 1;if(e<16384)return 2;if(e<2097152)return 3;if(e<0x10000000)return 4;if(e<0x800000000)return 5;if(e<0x40000000000)return 6;if(e<0x2000000000000)return 7;if(null!=Number.MAX_SAFE_INTEGER&&e>Number.MAX_SAFE_INTEGER)throw RangeError("Could not encode varint");return 8}function i(e,t,r=0){switch(n(e)){case 8:t[r++]=255&e|128,e/=128;case 7:t[r++]=255&e|128,e/=128;case 6:t[r++]=255&e|128,e/=128;case 5:t[r++]=255&e|128,e/=128;case 4:t[r++]=255&e|128,e>>>=7;case 3:t[r++]=255&e|128,e>>>=7;case 2:t[r++]=255&e|128,e>>>=7;case 1:t[r++]=255&e,e>>>=7;break;default:throw Error("unreachable")}return t}function o(e,t){let r,n=e[t];if(r=0+(127&n),n<128||(r+=(127&(n=e[t+1]))<<7,n<128)||(r+=(127&(n=e[t+2]))<<14,n<128)||(r+=(127&(n=e[t+3]))<<21,n<128)||(r+=(127&(n=e[t+4]))*0x10000000,n<128)||(r+=(127&(n=e[t+5]))*0x800000000,n<128)||(r+=(127&(n=e[t+6]))*0x40000000000,n<128)||(r+=(127&(n=e[t+7]))*0x2000000000000,n<128))return r;throw RangeError("Could not decode varint")}function s(e,t,r=0){return(null==t&&(t=function(e=0){return new Uint8Array(e)}(n(e))),t instanceof Uint8Array)?i(e,t,r):function(e,t,r=0){switch(n(e)){case 8:t.set(r++,255&e|128),e/=128;case 7:t.set(r++,255&e|128),e/=128;case 6:t.set(r++,255&e|128),e/=128;case 5:t.set(r++,255&e|128),e/=128;case 4:t.set(r++,255&e|128),e>>>=7;case 3:t.set(r++,255&e|128),e>>>=7;case 2:t.set(r++,255&e|128),e>>>=7;case 1:t.set(r++,255&e),e>>>=7;break;default:throw Error("unreachable")}return t}(e,t,r)}function a(e,t=0){let r;if(e instanceof Uint8Array)return o(e,t);let n=e.get(t);if(r=0+(127&n),n<128||(r+=(127&(n=e.get(t+1)))<<7,n<128)||(r+=(127&(n=e.get(t+2)))<<14,n<128)||(r+=(127&(n=e.get(t+3)))<<21,n<128)||(r+=(127&(n=e.get(t+4)))*0x10000000,n<128)||(r+=(127&(n=e.get(t+5)))*0x800000000,n<128)||(r+=(127&(n=e.get(t+6)))*0x40000000000,n<128)||(r+=(127&(n=e.get(t+7)))*0x2000000000000,n<128))return r;throw RangeError("Could not decode varint")}r.d(t,{D4:()=>a,Sb:()=>o,lF:()=>s,mD:()=>i,OY:()=>n})},61902:(e,t,r)=>{r.d(t,{LL:()=>a,OE:()=>n,XT:()=>s,Zm:()=>i,wW:()=>o});class n extends Error{remainingPoints;msBeforeNext;consumedPoints;isFirstInDuration;constructor(e="Rate limit exceeded",t){super(e),this.name="RateLimitError",this.remainingPoints=t.remainingPoints,this.msBeforeNext=t.msBeforeNext,this.consumedPoints=t.consumedPoints,this.isFirstInDuration=t.isFirstInDuration}}class i extends Error{static name="QueueFullError";constructor(e="The queue was full"){super(e),this.name="QueueFullError"}}class o extends Error{static name="UnexpectedEOFError";name="UnexpectedEOFError"}class s extends Error{static name="MaxEarlyStreamsError";name="MaxEarlyStreamsError"}class a extends Error{static name="StreamClosedError";name="StreamClosedError"}},64434:(e,t,r)=>{r.d(t,{a:()=>n});function n(e,t){if(e===t)return!0;if(e.byteLength!==t.byteLength)return!1;for(let r=0;r<e.byteLength;r++)if(e[r]!==t[r])return!1;return!0}},64492:(e,t,r)=>{r.d(t,{$V:()=>w,$q:()=>T,B6:()=>b,CG:()=>l,Ci:()=>m,IM:()=>v,L:()=>E,MU:()=>L,NJ:()=>C,O7:()=>a,Qx:()=>d,U7:()=>A,Vx:()=>p,_r:()=>h,aS:()=>i,c6:()=>o,gG:()=>s,lY:()=>P,lc:()=>n,m_:()=>g,mw:()=>f,q7:()=>I,rb:()=>c,sY:()=>y,x$:()=>x,yp:()=>u,zm:()=>S});class n extends Error{static name="AbortError";constructor(e="The operation was aborted"){super(e),this.name="AbortError"}}class i extends Error{static name="UnexpectedPeerError";constructor(e="Unexpected Peer"){super(e),this.name="UnexpectedPeerError"}}class o extends Error{static name="InvalidCryptoExchangeError";constructor(e="Invalid crypto exchange"){super(e),this.name="InvalidCryptoExchangeError"}}class s extends Error{static name="InvalidParametersError";constructor(e="Invalid parameters"){super(e),this.name="InvalidParametersError"}}class a extends Error{static name="InvalidPublicKeyError";constructor(e="Invalid public key"){super(e),this.name="InvalidPublicKeyError"}}class l extends Error{static name="InvalidPrivateKeyError";constructor(e="Invalid private key"){super(e),this.name="InvalidPrivateKeyError"}}class c extends Error{static name="ConnectionClosedError";constructor(e="The connection is closed"){super(e),this.name="ConnectionClosedError"}}class h extends Error{static name="ConnectionFailedError";constructor(e="Connection failed"){super(e),this.name="ConnectionFailedError"}}class d extends Error{static name="MuxerClosedError";constructor(e="The muxer is closed"){super(e),this.name="MuxerClosedError"}}class u extends Error{static name="StreamResetError";constructor(e="The stream has been reset"){super(e),this.name="StreamResetError"}}class f extends Error{static name="StreamStateError";constructor(e="The stream is in an invalid state"){super(e),this.name="StreamStateError"}}class p extends Error{static name="StreamBufferError";constructor(e="The stream buffer was full"){super(e),this.name="StreamBufferError"}}class g extends Error{static name="NotFoundError";constructor(e="Not found"){super(e),this.name="NotFoundError"}}class b extends Error{static name="InvalidPeerIdError";constructor(e="Invalid PeerID"){super(e),this.name="InvalidPeerIdError"}}class m extends Error{static name="InvalidMultiaddrError";constructor(e="Invalid multiaddr"){super(e),this.name="InvalidMultiaddrError"}}class y extends Error{static name="InvalidCIDError";constructor(e="Invalid CID"){super(e),this.name="InvalidCIDError"}}class w extends Error{static name="InvalidMultihashError";constructor(e="Invalid Multihash"){super(e),this.name="InvalidMultihashError"}}class v extends Error{static name="UnsupportedProtocolError";constructor(e="Unsupported protocol error"){super(e),this.name="UnsupportedProtocolError"}}class E extends Error{static name="InvalidMessageError";constructor(e="Invalid message"){super(e),this.name="InvalidMessageError"}}class L extends Error{static name="TimeoutError";constructor(e="Timed out"){super(e),this.name="TimeoutError"}}class x extends Error{static name="NotStartedError";constructor(e="Not started"){super(e),this.name="NotStartedError"}}class S extends Error{static name="DialError";constructor(e="Dial error"){super(e),this.name="DialError"}}class A extends Error{static name="ListenError";constructor(e="Listen error"){super(e),this.name="ListenError"}}class P extends Error{static name="LimitedConnectionError";constructor(e="Limited connection"){super(e),this.name="LimitedConnectionError"}}class I extends Error{static name="TooManyInboundProtocolStreamsError";constructor(e="Too many inbound protocol streams"){super(e),this.name="TooManyInboundProtocolStreamsError"}}class C extends Error{static name="TooManyOutboundProtocolStreamsError";constructor(e="Too many outbound protocol streams"){super(e),this.name="TooManyOutboundProtocolStreamsError"}}class T extends Error{static name="UnsupportedKeyTypeError";constructor(e="Unsupported key type"){super(e),this.name="UnsupportedKeyTypeError"}}},71590:(e,t,r)=>{r.d(t,{P9:()=>s});class n extends Error{name="TimeoutError";constructor(e,t){super(e,t),Error.captureStackTrace?.(this,n)}}let i=e=>"function"==typeof e?{filter:e}:{...e},o=[["addEventListener","removeEventListener"],["on","off"],["addListener","removeListener"]];function s(e,t,r){let s=function(e,t,r){let s,a=()=>{},l=!1,c=new Promise((n,c)=>{var h;let d,u,{filter:f}=r=i(r);if(!(1/0===(d=r.count)||Number.isSafeInteger(d)&&d>=0))throw TypeError("The `count` option should be at least 0 or more");if("number"==typeof r.timeout&&!(r.timeout>0))throw TypeError(`Expected the \`timeout\` option to be a positive number, got \`${r.timeout}\``);r.signal?.throwIfAborted();let{addListener:p,removeListener:g}=(e=>{for(let[t,r]of o){let n=e?.[t],i=e?.[r];if("function"==typeof n&&"function"==typeof i)return{addListener:n.bind(e),removeListener:i.bind(e)}}throw TypeError("Emitter is not compatible")})(e);if(0===r.count)return void n([]);let b=[],m=e=>{a(),c(e)},y=(h=()=>l,u=Promise.resolve(),(e,t)=>{u=u.then(async()=>{let r;if(!h()){try{r=!f||await f(e)}catch(e){h()||m(e);return}h()||t(r)}})}),w=e=>{b.push(e),r.count===b.length&&(a(),n(b))},v={addListener:p,removeListener:g,handlers:(e=>{let t=new Map;for(let[r,n]of e)for(let e of Array.isArray(r)?r:[r])t.has(e)||t.set(e,n);return t})([[t,(...e)=>{if(l)return;let t=r.multiArgs?e:e[0];f?y(t,e=>{e&&w(t)}):w(t)}],[r.rejectionEvents??["error"],(...e)=>{m(r.rejectionMultiArgs?e:e[0])}]]),signal:r.signal,abortHandler:()=>{m(r.signal.reason)},isDone:()=>l};a=()=>{l=!0,clearTimeout(s),(({removeListener:e,handlers:t,signal:r,abortHandler:n})=>{for(let[r,n]of t)e(r,n);r?.removeEventListener("abort",n)})(v)},(({addListener:e,removeListener:t,handlers:r,signal:n,abortHandler:i,isDone:o})=>{for(let[s,a]of(n?.addEventListener("abort",i,{once:!0}),r))if(e(s,a),o())return void t(s,a)})(v),!l&&r.resolveImmediately&&(Number.isFinite(r.timeout)&&r.timeout<=0x7fffffff&&(s=setTimeout(a,r.timeout)),n(b))});if(c.cancel=a,"number"==typeof r.timeout&&r.timeout>0&&!r.resolveImmediately){let e=function(e,t){let r,i,{milliseconds:o,fallback:s,message:a,customTimers:l={setTimeout,clearTimeout},signal:c}=t,h=()=>{try{e.cancel?.()}catch{}},d=new Promise((t,d)=>{let u=()=>{d("reason"in c?c.reason:new DOMException("This operation was aborted.","AbortError")),h()},f="number"!=typeof o||1!==Math.sign(o)?TypeError(`Expected \`milliseconds\` to be a positive number, got \`${o}\``):"function"!=typeof l?.setTimeout||"function"!=typeof l?.clearTimeout?TypeError("Expected `customTimers` to have a `setTimeout` and a `clearTimeout` function"):void 0;try{f?d(f):c?.aborted?u():c&&(i=u,c.addEventListener("abort",i,{once:!0}))}finally{e.then(t,d)}if(f||c?.aborted||o>0x7fffffff)return;let p=s||!1===a||a instanceof Error?void 0:new n(a??`Promise timed out after ${o} milliseconds`);r=l.setTimeout.call(void 0,()=>{if(s)try{t(s())}catch(e){d(e)}else!1===a?t():d(a instanceof Error?a:p);h()},o)}).finally(()=>{try{d.clear()}catch{}try{i&&c.removeEventListener("abort",i)}catch{}});return d.clear=()=>{void 0!==r&&(l.clearTimeout.call(void 0,r),r=void 0)},d}(c,{milliseconds:r.timeout});return e.cancel=()=>{a(),e.clear()},e}return c}(e,t,{...i(r),count:1,resolveImmediately:!1}),a=s.then(e=>e[0]);return a.cancel=s.cancel,a}},73566:(e,t,r)=>{let n;r.d(t,{F9:()=>q,eI:()=>C,Cm:()=>T,A6:()=>O,Jj:()=>U,le:()=>z,U2:()=>B,LH:()=>F,GY:()=>L,Ik:()=>A,qc:()=>P,Io:()=>I,qT:()=>W,rx:()=>R,X5:()=>H,B1:()=>$,v$:()=>M,XK:()=>N,u:()=>x,C9:()=>D,o$:()=>S,DW:()=>k,gF:()=>J,K8:()=>G,_J:()=>V,Hu:()=>_,Qj:()=>j,R8:()=>el,HZ:()=>ec});var i,o=r(52537),s=r(23576);function a(e=0){return new Uint8Array(e)}function l(e,t,r,n){return{name:e,prefix:t,encoder:{name:e,prefix:t,encode:r},decoder:{decode:n}}}let c=l("utf8","u",e=>"u"+new TextDecoder("utf8").decode(e),e=>new TextEncoder().encode(e.substring(1))),h=l("ascii","a",e=>{let t="a";for(let r=0;r<e.length;r++)t+=String.fromCharCode(e[r]);return t},e=>{let t=a((e=e.substring(1)).length);for(let r=0;r<e.length;r++)t[r]=e.charCodeAt(r);return t}),d={utf8:c,"utf-8":c,hex:s.Fo.base16,latin1:h,ascii:h,binary:h,...s.Fo};function u(e,t="utf8"){let r=d[t];if(null==r)throw Error(`Unsupported encoding "${t}"`);return r.decoder.decode(`${r.prefix}${e}`)}function f(e,t="utf8"){let r=d[t];if(null==r)throw Error(`Unsupported encoding "${t}"`);return r.encoder.encode(e).substring(1)}function p(e,t){null==t&&(t=e.reduce((e,t)=>e+t.length,0));let r=a(t),n=0;for(let t of e)r.set(t,n),n+=t.length;if(r?.buffer instanceof ArrayBuffer)return r;let i=r.slice();return new Uint8Array(i.buffer,0,i.byteLength)}class g extends Error{static name="InvalidMultiaddrError";name="InvalidMultiaddrError"}class b extends Error{static name="ValidationError";name="ValidationError"}class m extends Error{static name="InvalidParametersError";name="InvalidParametersError"}class y extends Error{static name="UnknownProtocolError";name="UnknownProtocolError"}var w=r(96059),v=r(52299),E=r(34085);let L=4,x=6,S=273,A=41,P=42,I=43,C=53,T=54,O=55,U=56,k=400,R=421,D=448,N=449,$=460,M=461,V=465,q=466,z=480,F=481,B=443,_=477,j=478,G=280,J=281,H=290,W=777;var K=r(63422);function Y(e){return new DataView(e.buffer).getUint16(e.byteOffset).toString()}function Z(e){let t=new ArrayBuffer(2);return new DataView(t).setUint16(0,"string"==typeof e?parseInt(e):e),new Uint8Array(t)}function Q(e){let t=e.subarray(0,e.length-2),r=e.subarray(e.length-2),n=f(t,"base32"),i=Y(r);return`${n}:${i}`}let X=function(e){e=e.toString().trim();let t=new Uint8Array(4);return e.split(/\./g).forEach((e,r)=>{let n=parseInt(e,10);if(isNaN(n)||n<0||n>255)throw new g("Invalid byte value in IP address");t[r]=n}),t},ee=Object.values(s.Fo).map(e=>e.decoder),et=(n=ee[0].or(ee[1]),ee.slice(2).forEach(e=>n=n.or(e)),n),er=function(...e){return t=>{for(let r of e)r(t)}}(function(e){if(parseInt(e).toString()!==e)throw new b("Value must be an integer")},function(e){if(e<0)throw new b("Value must be a positive integer, or zero")},e=>{if(e>65535)throw new b("Value must be smaller than or equal to 65535")});class en{protocolsByCode=new Map;protocolsByName=new Map;getProtocol(e){let t;if(null==(t="string"==typeof e?this.protocolsByName.get(e):this.protocolsByCode.get(e)))throw new y(`Protocol ${e} was unknown`);return t}addProtocol(e){this.protocolsByCode.set(e.code,e),this.protocolsByName.set(e.name,e),e.aliases?.forEach(t=>{this.protocolsByName.set(t,e)})}removeProtocol(e){let t=this.protocolsByCode.get(e);null!=t&&(this.protocolsByCode.delete(t.code),this.protocolsByName.delete(t.name),t.aliases?.forEach(e=>{this.protocolsByName.delete(e)}))}}let ei=new en;[{code:L,name:"ip4",size:32,valueToBytes:X,bytesToValue:function(e){if(4!==e.byteLength)throw new g("IPv4 address was incorrect length");let t=[];for(let r=0;r<e.byteLength;r++)t.push(e[r]);return t.join(".")},validate:e=>{if(!(0,w.wM)(e))throw new b(`Invalid IPv4 address "${e}"`)}},{code:x,name:"tcp",size:16,valueToBytes:Z,bytesToValue:Y,validate:er},{code:S,name:"udp",size:16,valueToBytes:Z,bytesToValue:Y,validate:er},{code:33,name:"dccp",size:16,valueToBytes:Z,bytesToValue:Y,validate:er},{code:A,name:"ip6",size:128,valueToBytes:function(e){let t,r=0,n=(e=e.toString().trim()).split(":",8);for(t=0;t<n.length;t++){let e;(0,w.wM)(n[t])&&(e=X(n[t]),n[t]=f(e.subarray(0,2),"base16")),null!=e&&++t<8&&n.splice(t,0,f(e.subarray(2,4),"base16"))}if(""===n[0])for(;n.length<8;)n.unshift("0");else if(""===n[n.length-1])for(;n.length<8;)n.push("0");else if(n.length<8){for(t=0;t<n.length&&""!==n[t];t++);let e=[t,1];for(t=9-n.length;t>0;t--)e.push("0");n.splice.apply(n,e)}let i=new Uint8Array(r+16);for(t=0;t<n.length;t++){""===n[t]&&(n[t]="0");let e=parseInt(n[t],16);if(isNaN(e)||e<0||e>65535)throw new g("Invalid byte value in IP address");i[r++]=e>>8&255,i[r++]=255&e}return i},bytesToValue:function(e){if(16!==e.byteLength)throw new g("IPv6 address was incorrect length");let t=[];for(let r=0;r<e.byteLength;r+=2){let n=e[r],i=e[r+1],o=`${n.toString(16).padStart(2,"0")}${i.toString(16).padStart(2,"0")}`;t.push(o)}let r=t.join(":");try{let e=new URL(`http://[${r}]`);return e.hostname.substring(1,e.hostname.length-1)}catch{throw new g(`Invalid IPv6 address "${r}"`)}},stringToValue:function(e){try{let t=new URL(`http://[${e}]`);return t.hostname.substring(1,t.hostname.length-1)}catch{throw new g(`Invalid IPv6 address "${e}"`)}},validate:e=>{if(!(0,w.w7)(e))throw new b(`Invalid IPv6 address "${e}"`)}},{code:P,name:"ip6zone",size:-1},{code:I,name:"ipcidr",size:8,bytesToValue:e=>f(e,"base10"),valueToBytes:e=>u(e,"base10")},{code:C,name:"dns",size:-1},{code:T,name:"dns4",size:-1},{code:O,name:"dns6",size:-1},{code:U,name:"dnsaddr",size:-1},{code:132,name:"sctp",size:16,valueToBytes:Z,bytesToValue:Y,validate:er},{code:301,name:"udt"},{code:302,name:"utp"},{code:k,name:"unix",size:-1,stringToValue:e=>decodeURIComponent(e),valueToString:e=>encodeURIComponent(e)},{code:R,name:"p2p",aliases:["ipfs"],size:-1,bytesToValue:e=>f(e,"base58btc"),valueToBytes:e=>{if(e.startsWith("Q")||e.startsWith("1"))return(e=>u(e,"base58btc"))(e);return v.TO.parse(e).multihash.bytes}},{code:444,name:"onion",size:96,bytesToValue:Q,valueToBytes:function(e){let t=e.split(":");if(2!==t.length)throw Error(`failed to parse onion addr: ["'${t.join('", "')}'"]' does not contain a port number`);if(16!==t[0].length)throw Error(`failed to parse onion addr: ${t[0]} not a Tor onion address.`);let r=u(t[0],"base32"),n=parseInt(t[1],10);if(n<1||n>65536)throw Error("Port number is not in range(1, 65536)");let i=Z(n);return p([r,i],r.length+i.length)}},{code:445,name:"onion3",size:296,bytesToValue:Q,valueToBytes:function(e){let t=e.split(":");if(2!==t.length)throw Error(`failed to parse onion addr: ["'${t.join('", "')}'"]' does not contain a port number`);if(56!==t[0].length)throw Error(`failed to parse onion addr: ${t[0]} not a Tor onion3 address.`);let r=K.base32.decode(`b${t[0]}`),n=parseInt(t[1],10);if(n<1||n>65536)throw Error("Port number is not in range(1, 65536)");let i=Z(n);return p([r,i],r.length+i.length)}},{code:446,name:"garlic64",size:-1},{code:447,name:"garlic32",size:-1},{code:D,name:"tls"},{code:N,name:"sni",size:-1},{code:454,name:"noise"},{code:$,name:"quic"},{code:M,name:"quic-v1"},{code:V,name:"webtransport"},{code:q,name:"certhash",size:-1,bytesToValue:(i=E.base64url,e=>i.encoder.encode(e)),valueToBytes:function(e){return et.decode(e)}},{code:z,name:"http"},{code:F,name:"http-path",size:-1,stringToValue:e=>`/${decodeURIComponent(e)}`,valueToString:e=>encodeURIComponent(e.substring(1))},{code:B,name:"https"},{code:_,name:"ws"},{code:j,name:"wss"},{code:479,name:"p2p-websocket-star"},{code:277,name:"p2p-stardust"},{code:275,name:"p2p-webrtc-star"},{code:276,name:"p2p-webrtc-direct"},{code:G,name:"webrtc-direct"},{code:J,name:"webrtc"},{code:H,name:"p2p-circuit"},{code:W,name:"memory",size:-1}].forEach(e=>{ei.addProtocol(e)});let eo=Symbol.for("nodejs.util.inspect.custom"),es=Symbol.for("@multiformats/multiaddr");class ea{[es]=!0;#e;#t;#r;constructor(e="/",t={}){var r;this.#e=function(e){if(null==e&&(e="/"),el(e))return e.getComponents();if(e instanceof Uint8Array)return function(e){let t=[],r=0;for(;r<e.length;){var n,i,s,a;let l=o.D4(e,r),c=ei.getProtocol(l),h=o.OY(l),d=(n=c,i=e,s=r+h,null==n.size||0===n.size?0:n.size>0?n.size/8:o.D4(i,s)),u=0;d>0&&-1===c.size&&(u=o.OY(d));let p=h+u+d,g={code:l,name:c.name,bytes:(a=e.subarray(r,r+p)).buffer instanceof ArrayBuffer?a:a.slice()};if(d>0){let t=r+h+u,n=e.subarray(t,t+d);g.value=c.bytesToValue?.(n)??f(n)}t.push(g),r+=p}return t}(e);if("string"==typeof e)return""===(e=e.replace(/\/(\/)+/,"/").replace(/(\/)+$/,""))&&(e="/"),function(e){if("/"!==e.charAt(0))throw new g('String multiaddr must start with "/"');let t=[],r="protocol",n="",i="";for(let o=1;o<e.length;o++){let s=e.charAt(o);"/"!==s&&("protocol"===r?i+=e.charAt(o):n+=e.charAt(o));let a=o===e.length-1;if("/"===s||a){let e=ei.getProtocol(i);if("protocol"===r){if(null==e.size||0===e.size){t.push({code:e.code,name:e.name}),n="",i="",r="protocol";continue}if(a)throw new g(`Component ${i} was missing value`);r="value"}else if("value"===r){let o={code:e.code,name:e.name};if(null!=e.size&&0!==e.size){if(""===n)throw new g(`Component ${i} was missing value`);o.value=e.stringToValue?.(n)??n}t.push(o),n="",i="",r="protocol"}}}if(""!==i&&""!==n)throw new g("Incomplete multiaddr");return t}(e);if(Array.isArray(e))return e;throw new g("Must be a string, Uint8Array, Component[], or another Multiaddr")}(e),!1!==t.validate&&(r=this,r.getComponents().forEach(e=>{let t=ei.getProtocol(e.code);null!=e.value&&t.validate?.(e.value)}))}get bytes(){return null==this.#r&&(this.#r=function(e){let t=0,r=[];for(let n of e){if(null==n.bytes){let e,t=ei.getProtocol(n.code),r=o.OY(n.code),i=0,s=0;null!=n.value&&(i=(e=t.valueToBytes?.(n.value)??u(n.value)).byteLength,-1===t.size&&(s=o.OY(i)));let a=new Uint8Array(r+s+i),l=0;o.mD(n.code,a,l),l+=r,null!=e&&(-1===t.size&&(o.mD(i,a,l),l+=s),a.set(e,l)),n.bytes=a}r.push(n.bytes),t+=n.bytes.byteLength}return p(r,t)}(this.#e)),this.#r}toString(){var e;return null==this.#t&&(this.#t=(e=this.#e,`/${e.flatMap(e=>{if(null==e.value)return e.name;let t=ei.getProtocol(e.code);if(null==t)throw new g(`Unknown protocol code ${e.code}`);return[e.name,t.valueToString?.(e.value)??e.value]}).join("/")}`)),this.#t}toJSON(){return this.toString()}getComponents(){return[...this.#e.map(e=>({...e}))]}encapsulate(e){let t=new ea(e);return new ea([...this.#e,...t.getComponents()],{validate:!1})}decapsulate(e){let t=e.toString(),r=this.toString(),n=r.lastIndexOf(t);if(n<0)throw new m(`Address ${this.toString()} does not contain subaddress: ${t}`);return new ea(r.slice(0,n),{validate:!1})}decapsulateCode(e){let t;for(let r=this.#e.length-1;r>-1;r--)if(this.#e[r].code===e){t=r;break}return new ea(this.#e.slice(0,t),{validate:!1})}equals(e){return function(e,t){if(e===t)return!0;if(e.byteLength!==t.byteLength)return!1;for(let r=0;r<e.byteLength;r++)if(e[r]!==t[r])return!1;return!0}(this.bytes,e.bytes)}[eo](){return`Multiaddr(${this.toString()})`}}function el(e){return!!e?.[es]}function ec(e){return new ea(e)}},89764:(e,t,r)=>{function n(e){return e.reason}function i(e,t,r){let i;if(null==t||null==e)return e;let o=r?.translateError??n;return t.aborted?(e.catch(()=>{}),Promise.reject(o(t))):Promise.race([e,new Promise((e,r)=>{i=()=>{r(o(t))},t.addEventListener("abort",i)})]).finally(()=>{null!=i&&t.removeEventListener("abort",i)})}r.d(t,{W:()=>i})},92809:(e,t,r)=>{r.d(t,{D:()=>E,l:()=>w});var n,i,o=r(52537);function s(e=0){return new Uint8Array(e)}function a(e=0){return new Uint8Array(e)}function l(e,t){null==t&&(t=e.reduce((e,t)=>e+t.length,0));let r=a(t),n=0;for(let t of e)r.set(t,n),n+=t.length;if(r?.buffer instanceof ArrayBuffer)return r;let i=r.slice();return new Uint8Array(i.buffer,0,i.byteLength)}let c=Symbol.for("@achingbrain/uint8arraylist");function h(e,t){if(null==t||t<0)throw RangeError("index is out of bounds");let r=0;for(let n of e){let e=r+n.byteLength;if(t<e)return{buf:n,index:t-r};r=e}throw RangeError("index is out of bounds")}class d{bufs;length;[c]=!0;constructor(...e){this.bufs=[],this.length=0,e.length>0&&this.appendAll(e)}*[Symbol.iterator](){yield*this.bufs}get byteLength(){return this.length}append(...e){this.appendAll(e)}appendAll(e){let t=0;for(let r of e)if(r instanceof Uint8Array)t+=r.byteLength,this.bufs.push(r);else if(r?.[c])for(let e of(t+=r.byteLength,r.bufs))this.bufs.push(e);else throw Error("Could not append value, must be an Uint8Array or a Uint8ArrayList");this.length+=t}prepend(...e){this.prependAll(e)}prependAll(e){let t=0;for(let r of e.reverse())if(r instanceof Uint8Array)t+=r.byteLength,this.bufs.unshift(r);else if(r?.[c])t+=r.byteLength,this.bufs.unshift(...r.bufs);else throw Error("Could not prepend value, must be an Uint8Array or a Uint8ArrayList");this.length+=t}get(e){let t=h(this.bufs,e);return t.buf[t.index]}set(e,t){let r=h(this.bufs,e);r.buf[r.index]=t}write(e,t=0){if(e instanceof Uint8Array)for(let r=0;r<e.length;r++)this.set(t+r,e[r]);else if(e?.[c])for(let r=0;r<e.length;r++)this.set(t+r,e.get(r));else throw Error("Could not write value, must be an Uint8Array or a Uint8ArrayList")}consume(e){if(!Number.isNaN(e=Math.trunc(e))&&!(e<=0)){if(e===this.byteLength){this.bufs=[],this.length=0;return}for(;this.bufs.length>0;)if(e>=this.bufs[0].byteLength)e-=this.bufs[0].byteLength,this.length-=this.bufs[0].byteLength,this.bufs.shift();else{this.bufs[0]=this.bufs[0].subarray(e),this.length-=e;break}}}slice(e,t){let{bufs:r,length:n}=this._subList(e,t);return l(r,n)}subarray(e,t){let{bufs:r,length:n}=this._subList(e,t);return 1===r.length?r[0]:l(r,n)}sublist(e,t){let{bufs:r,length:n}=this._subList(e,t),i=new d;return i.length=n,i.bufs=r,i}_subList(e,t){if(e=e??0,t=t??this.length,e<0&&(e=this.length+e),t<0&&(t=this.length+t),e<0||t>this.length)throw RangeError("index is out of bounds");if(e===t)return{bufs:[],length:0};if(0===e&&t===this.length)return{bufs:[...this.bufs],length:this.length};let r=[],n=0;for(let i=0;i<this.bufs.length;i++){let o=this.bufs[i],s=n,a=s+o.byteLength;if(n=a,e>=a)continue;let l=e>=s&&e<a,c=t>s&&t<=a;if(l&&c){if(e===s&&t===a){r.push(o);break}let n=e-s;r.push(o.subarray(n,n+(t-e)));break}if(l){if(0===e){r.push(o);continue}r.push(o.subarray(e-s));continue}if(c){if(t===a){r.push(o);break}r.push(o.subarray(0,t-s));break}r.push(o)}return{bufs:r,length:t-e}}indexOf(e,t=0){let r;if(!e?.[c]&&!(e instanceof Uint8Array))throw TypeError('The "value" argument must be a Uint8ArrayList or Uint8Array');let n=e instanceof Uint8Array?e:e.subarray();if(isNaN(t=Number(t??0))&&(t=0),t<0&&(t=this.length+t),t<0&&(t=0),0===e.length)return t>this.length?this.length:t;let i=n.byteLength;if(0===i)throw TypeError("search must be at least 1 byte long");let o=new Int32Array(256);for(let e=0;e<256;e++)o[e]=-1;for(let e=0;e<i;e++)o[n[e]]=e;let s=this.byteLength-n.byteLength,a=n.byteLength-1;for(let e=t;e<=s;e+=r){r=0;for(let t=a;t>=0;t--){let i=this.get(e+t);if(n[t]!==i){r=Math.max(1,t-o[i]);break}}if(0===r)return e}return -1}getInt8(e){let t=this.subarray(e,e+1);return new DataView(t.buffer,t.byteOffset,t.byteLength).getInt8(0)}setInt8(e,t){let r=a(1);new DataView(r.buffer,r.byteOffset,r.byteLength).setInt8(0,t),this.write(r,e)}getInt16(e,t){let r=this.subarray(e,e+2);return new DataView(r.buffer,r.byteOffset,r.byteLength).getInt16(0,t)}setInt16(e,t,r){let n=s(2);new DataView(n.buffer,n.byteOffset,n.byteLength).setInt16(0,t,r),this.write(n,e)}getInt32(e,t){let r=this.subarray(e,e+4);return new DataView(r.buffer,r.byteOffset,r.byteLength).getInt32(0,t)}setInt32(e,t,r){let n=s(4);new DataView(n.buffer,n.byteOffset,n.byteLength).setInt32(0,t,r),this.write(n,e)}getBigInt64(e,t){let r=this.subarray(e,e+8);return new DataView(r.buffer,r.byteOffset,r.byteLength).getBigInt64(0,t)}setBigInt64(e,t,r){let n=s(8);new DataView(n.buffer,n.byteOffset,n.byteLength).setBigInt64(0,t,r),this.write(n,e)}getUint8(e){let t=this.subarray(e,e+1);return new DataView(t.buffer,t.byteOffset,t.byteLength).getUint8(0)}setUint8(e,t){let r=a(1);new DataView(r.buffer,r.byteOffset,r.byteLength).setUint8(0,t),this.write(r,e)}getUint16(e,t){let r=this.subarray(e,e+2);return new DataView(r.buffer,r.byteOffset,r.byteLength).getUint16(0,t)}setUint16(e,t,r){let n=s(2);new DataView(n.buffer,n.byteOffset,n.byteLength).setUint16(0,t,r),this.write(n,e)}getUint32(e,t){let r=this.subarray(e,e+4);return new DataView(r.buffer,r.byteOffset,r.byteLength).getUint32(0,t)}setUint32(e,t,r){let n=s(4);new DataView(n.buffer,n.byteOffset,n.byteLength).setUint32(0,t,r),this.write(n,e)}getBigUint64(e,t){let r=this.subarray(e,e+8);return new DataView(r.buffer,r.byteOffset,r.byteLength).getBigUint64(0,t)}setBigUint64(e,t,r){let n=s(8);new DataView(n.buffer,n.byteOffset,n.byteLength).setBigUint64(0,t,r),this.write(n,e)}getFloat32(e,t){let r=this.subarray(e,e+4);return new DataView(r.buffer,r.byteOffset,r.byteLength).getFloat32(0,t)}setFloat32(e,t,r){let n=s(4);new DataView(n.buffer,n.byteOffset,n.byteLength).setFloat32(0,t,r),this.write(n,e)}getFloat64(e,t){let r=this.subarray(e,e+8);return new DataView(r.buffer,r.byteOffset,r.byteLength).getFloat64(0,t)}setFloat64(e,t,r){let n=s(8);new DataView(n.buffer,n.byteOffset,n.byteLength).setFloat64(0,t,r),this.write(n,e)}equals(e){if(null==e||!(e instanceof d)||e.bufs.length!==this.bufs.length)return!1;for(let t=0;t<this.bufs.length;t++)if(!function(e,t){if(e===t)return!0;if(e.byteLength!==t.byteLength)return!1;for(let r=0;r<e.byteLength;r++)if(e[r]!==t[r])return!1;return!0}(this.bufs[t],e.bufs[t]))return!1;return!0}static fromUint8Arrays(e,t){let r=new d;return r.bufs=e,null==t&&(t=e.reduce((e,t)=>e+t.byteLength,0)),r.length=t,r}}class u extends Error{name="InvalidMessageLengthError";code="ERR_INVALID_MSG_LENGTH"}class f extends Error{name="InvalidDataLengthError";code="ERR_MSG_DATA_TOO_LONG"}class p extends Error{name="InvalidDataLengthLengthError";code="ERR_MSG_LENGTH_TOO_LONG"}class g extends Error{name="UnexpectedEOFError";code="ERR_UNEXPECTED_EOF"}function b(e){return null!=e[Symbol.asyncIterator]}function m(e,t){if(e.byteLength>t)throw new f("Message length too long")}let y=e=>{let t=o.OY(e),r=a(t);return o.lF(e,r),y.bytes=t,r};function w(e,t){let r=(t=t??{}).lengthEncoder??y,n=t?.maxDataLength??4194304;function*i(e){m(e,n);let t=r(e.byteLength);t instanceof Uint8Array?yield t:yield*t,e instanceof Uint8Array?yield e:yield*e}return b(e)?async function*(){for await(let t of e)yield*i(t)}():function*(){for(let t of e)yield*i(t)}()}y.bytes=0,w.single=(e,t)=>{let r=(t=t??{}).lengthEncoder??y;return m(e,t?.maxDataLength??4194304),new d(r(e.byteLength),e)},(n=i||(i={}))[n.LENGTH=0]="LENGTH",n[n.DATA=1]="DATA";let v=e=>{let t=o.D4(e);return v.bytes=o.OY(t),t};function E(e,t){let r=new d,n=i.LENGTH,o=-1,s=t?.lengthDecoder??v,a=t?.maxLengthLength??8,l=t?.maxDataLength??4194304;function*c(){for(;r.byteLength>0;){if(n===i.LENGTH)try{if((o=s(r))<0)throw new u("Invalid message length");if(o>l)throw new f("Message length too long");let e=s.bytes;r.consume(e),t?.onLength!=null&&t.onLength(o),n=i.DATA}catch(e){if(e instanceof RangeError){if(r.byteLength>a)throw new p("Message length length too long");break}throw e}if(n===i.DATA){if(r.byteLength<o)break;let e=r.sublist(0,o);r.consume(o),t?.onData!=null&&t.onData(e),yield e,n=i.LENGTH}}}return b(e)?async function*(){for await(let t of e)r.append(t),yield*c();if(r.byteLength>0)throw new g("Unexpected end of input")}():function*(){for(let t of e)r.append(t),yield*c();if(r.byteLength>0)throw new g("Unexpected end of input")}()}v.bytes=0,E.fromReader=(e,t)=>{let r=1;return E(async function*(){for(;;)try{let{done:t,value:n}=await e.next(r);if(!0===t)return;null!=n&&(yield n)}catch(e){if("ERR_UNDER_READ"===e.code)return{done:!0,value:null};throw e}finally{r=1}}(),{...t??{},onLength:e=>{r=e}})}},93261:(e,t,r)=>{r.d(t,{r_:()=>b,pf:()=>v,Vk:()=>E,zQ:()=>L,Fs:()=>x});var n=r(64492),i=r(22480),o=r(35653);let s=e=>e?.[Symbol.asyncIterator]!=null,a=e=>e?.[Symbol.iterator]!=null,l=e=>null!=e&&null!=e.sink&&null!=e.source,c=e=>t=>{let r=e.sink(t);if(r?.then!=null){let t,n=(0,i.Ny)({objectMode:!0});r.then(()=>{n.end()},e=>{n.end(e)});let l=e.source;if(s(l))t=async function*(){yield*l,n.end()};else if(a(l))t=function*(){yield*l,n.end()};else throw Error("Unknown duplex source type - must be Iterable or AsyncIterable");return(0,o.A)(n,t())}return e.source};var h=r(71590),d=r(89764),u=r(52537),f=r(5367),p=r(61902);class g extends Error{static name="UnwrappedError";name="UnwrappedError"}class b extends Error{name="InvalidMessageLengthError";code="ERR_INVALID_MSG_LENGTH"}class m extends Error{name="InvalidDataLengthError";code="ERR_MSG_DATA_TOO_LONG"}class y extends Error{name="InvalidDataLengthLengthError";code="ERR_MSG_LENGTH_TOO_LONG"}function w(e){return"function"==typeof e?.closeRead?"writable"!==e.remoteWriteStatus&&0===e.readBufferLength:"function"==typeof e?.close&&"open"!==e.status}function v(e,t){let r,i,o=t?.maxBufferSize??4194304,s=new f.I,a=!1;if(e?.addEventListener==null||e?.removeEventListener==null||e?.send==null||e?.push==null||e?.log==null)throw new n.gG("Argument should be a Stream or a Multiaddr");let l=t=>{if(!a&&null==i){if(s.append(t.data),s.byteLength>o){let t=s.byteLength;s.consume(t);let a=new n.Vx(`Read buffer overflow - ${t} > ${o}`);i=a,r?.reject(a),queueMicrotask(()=>{e.abort(a)});return}r?.resolve()}};e.addEventListener("message",l);let c=e=>{null!=e.error?r?.reject(e.error):r?.resolve()};e.addEventListener("close",c);let u=()=>{r?.resolve()};e.addEventListener("remoteCloseWrite",u);let b={readBuffer:s,async read(t){if(!0===a)throw new g("Stream was unwrapped");if(null!=i)throw i;if(w(e)){if(0===s.byteLength&&t?.bytes==null)return null;if(t?.bytes!=null&&s.byteLength<t.bytes)throw e.log.error("closed after reading %d/%d bytes",s.byteLength,t.bytes),new p.wW(`Unexpected EOF - stream closed after reading ${s.byteLength}/${t.bytes} bytes`)}let n=t?.bytes??1;for(r=Promise.withResolvers();;){if(s.byteLength>=n){r.resolve();break}if(await (0,d.W)(r.promise,t?.signal),w(e)){if(0===s.byteLength&&t?.bytes==null)return null;break}r=Promise.withResolvers()}let o=t?.bytes??s.byteLength;if(s.byteLength<o){if(w(e))throw e.log.error("closed while reading %d/%d bytes",s.byteLength,o),new p.wW(`Unexpected EOF - stream closed while reading ${s.byteLength}/${o} bytes`);return b.read(t)}let l=s.sublist(0,o);return s.consume(o),l},async write(t,r){if(!0===a)throw new g("Stream was unwrapped");e.send(t)||await (0,h.P9)(e,"drain",{signal:r?.signal,rejectionEvents:["close"]})},unwrap:()=>(a||(a=!0,e.removeEventListener("message",l),e.removeEventListener("close",c),e.removeEventListener("remoteCloseWrite",u),s.byteLength>0&&(e.log("stream unwrapped with %d unread bytes",s.byteLength),e.unshift(s),s.consume(s.byteLength))),e)};return b}function E(e,t={}){let r=v(e,t);null!=t.maxDataLength&&null==t.maxLengthLength&&(t.maxLengthLength=u.OY(t.maxDataLength));let n=t?.lengthDecoder??u.D4,i=t?.lengthEncoder??u.lF;return{async read(i){let o=-1,s=new f.I;for(;;){let e=await r.read({...i,bytes:1});if(null==e)break;s.append(e);try{o=n(s)}catch(e){if(e instanceof RangeError)continue;throw e}if(o<0)throw new b("Invalid message length");if(t?.maxLengthLength!=null&&s.byteLength>t.maxLengthLength)throw new y(`Message length length too long - ${s.byteLength} > ${t.maxLengthLength}`);if(o>-1)break}if(t?.maxDataLength!=null&&o>t.maxDataLength)throw new m(`Message length too long - ${o} > ${t.maxDataLength}`);let a=await r.read({...i,bytes:o});if(null==a)throw e.log.error("tried to read %d bytes but the stream closed",o),new p.wW(`Unexpected EOF - tried to read ${o} bytes but the stream closed`);if(a.byteLength!==o)throw e.log.error("read %d/%d bytes before the stream closed",a.byteLength,o),new p.wW(`Unexpected EOF - read ${a.byteLength}/${o} bytes before the stream closed`);return a},async write(e,t){await r.write(new f.I(i(e.byteLength),e),t)},async writeV(e,t){let n=new f.I(...e.flatMap(e=>[i(e.byteLength),e]));await r.write(n,t)},unwrap:()=>r.unwrap()}}function L(e,t){let r=E(e,t),n={read:async(e,t)=>{let n=await r.read(t);return e.decode(n,t)},write:async(e,t,n)=>{await r.write(t.encode(e),n)},writeV:async(e,t,n)=>{await r.writeV(e.map(e=>t.encode(e)),n)},pb:e=>({read:async t=>n.read(e,t),write:async(t,r)=>n.write(t,e,r),writeV:async(t,r)=>n.writeV(t,e,r),unwrap:()=>n}),unwrap:()=>r.unwrap()};return n}function x(...e){return function(e,...t){if(null==e)throw Error("Empty pipeline");if(l(e)){let t=e;e=()=>t.source}else if(a(e)||s(e)){let t=e;e=()=>t}let r=[e,...t];if(r.length>1&&l(r[r.length-1])&&(r[r.length-1]=r[r.length-1].sink),r.length>2)for(let e=1;e<r.length-1;e++)l(r[e])&&(r[e]=c(r[e]));return((...e)=>{let t;for(;e.length>0;)t=e.shift()(t);return t})(...r)}(...e.map(e=>{if(e?.addEventListener!=null){let t,r,n,o,s;return r=(0,i.Ny)(),n=e=>{r.push(e.data)},o=()=>{r.end(),e.removeEventListener("message",n),e.removeEventListener("close",s),e.removeEventListener("remoteCloseWrite",o)},s=i=>{r.end(i.error),null!=i.error&&t?.reject(i.error),e.removeEventListener("message",n),e.removeEventListener("close",s),e.removeEventListener("remoteCloseWrite",o)},e.addEventListener("message",n),e.addEventListener("close",s,{once:!0}),e.addEventListener("remoteCloseWrite",o,{once:!0}),{source:r,async sink(r){let n=async function*(){yield*r}();for(;;){t=Promise.withResolvers();let{done:r,value:i}=await Promise.race([n.next(),t.promise]);if("closing"===e.writeStatus||"closed"===e.writeStatus||(null==i||e.send(i)||await Promise.race([(0,h.P9)(e,"drain",{rejectionEvents:["close"]})]),!0===r))break}await e.close()}}}return e}))}},96059:(e,t,r)=>{r.d(t,{w7:()=>o,wM:()=>i});var n=r(6594);function i(e){return!!(0,n.vm)(e)}function o(e){return!!(0,n.JI)(e)}},96113:(e,t,r)=>{r.d(t,{H:()=>i});var n=r(61194);function i({name:e,code:t,encode:r,minDigestLength:n,maxDigestLength:s}){return new o(e,t,r,n,s)}class o{name;code;encode;minDigestLength;maxDigestLength;constructor(e,t,r,n,i){this.name=e,this.code=t,this.encode=r,this.minDigestLength=n??20,this.maxDigestLength=i}digest(e,t){if(t?.truncate!=null){if(t.truncate<this.minDigestLength)throw Error(`Invalid truncate option, must be greater than or equal to ${this.minDigestLength}`);if(null!=this.maxDigestLength&&t.truncate>this.maxDigestLength)throw Error(`Invalid truncate option, must be less than or equal to ${this.maxDigestLength}`)}if(e instanceof Uint8Array){let r=this.encode(e);return r instanceof Uint8Array?s(r,this.code,t?.truncate):r.then(e=>s(e,this.code,t?.truncate))}throw Error("Unknown type, must be binary type")}}function s(e,t,r){if(null!=r&&r!==e.byteLength){if(r>e.byteLength)throw Error(`Invalid truncate option, must be less than or equal to ${e.byteLength}`);e=e.subarray(0,r)}return n.vt(t,e)}}}]);