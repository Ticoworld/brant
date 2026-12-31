import { spawn } from "node:child_process";
import type { ExchangeProver } from "./exchange-operations.ts";

export const localExchangeProof: ExchangeProver = input => {
  const tool = process.env.BRANT_P23_SMT_TOOL;
  if (!tool) throw Error("Configure the local native custody proof tool");
  const viaWsl = process.platform === "win32" && tool.startsWith("/");
  return new Promise((resolve, reject) => {
    const child = spawn(viaWsl ? "wsl.exe" : tool, [...(viaWsl ? ["--exec", tool] : []), "proof-phase2", "-"],
      { stdio: ["pipe", "pipe", "pipe"], signal: AbortSignal.timeout(60_000), windowsHide: true });
    const stdout: Buffer[] = [];
    child.stdout.on("data", chunk => stdout.push(chunk));
    child.stderr.resume();
    child.on("error", reject);
    child.stdin.on("error", reject);
    child.on("close", code => {
      if (code !== 0) return reject(Error("The native prover could not reconstruct the requested custody transition"));
      try { resolve(JSON.parse(Buffer.concat(stdout).toString("utf8"))); }
      catch { reject(Error("The native prover returned an invalid custody transition")); }
    });
    child.stdin.end(JSON.stringify(input));
  });
};
