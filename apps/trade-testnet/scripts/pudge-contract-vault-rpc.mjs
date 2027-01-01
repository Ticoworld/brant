const endpoint = process.env.BRANT_CUSTODY_RPC ?? "https://testnet.ckb.dev/";
if (!["https://testnet.ckb.dev/","https://testnet.ckbapp.dev/"].includes(endpoint)) {
  throw Error("Select an official Pudge RPC endpoint");
}

// Keep the pool scan, input checks and submission on the same node.
const waiting = [];
let active = 0;
export async function contractVaultRpc(method, params = []) {
  if (active >= 5) await new Promise(resolve => waiting.push(resolve));
  else active++;
  try {
    const options = {
      method:"POST", headers:{"content-type":"application/json"},
      body:JSON.stringify({jsonrpc:"2.0", id:1, method, params}),
      signal:AbortSignal.timeout(25_000),
    };
    const response = await fetch(endpoint, options).catch(error => {
      if (method === "send_transaction") throw error;
      return fetch(endpoint, {...options, signal:AbortSignal.timeout(25_000)});
    });
    const reply = await response.json();
    if (!response.ok || reply.error) throw Error(method + " — " + (reply.error?.message ?? response.statusText));
    return reply.result;
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}
