#!/usr/bin/env node
// allocr-verify <alert-id | minute:index | proof.json> [--api URL] [--rpc URL] [--keys KEYS.json]
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { verifyOffline, verifyOnChain, type Proof, type Keys } from "./verify.ts";

const args = process.argv.slice(2);
const opt = (name: string, def?: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args.splice(i, 2)[1] : def;
};
const keysFile: string = opt("keys", fileURLToPath(new URL("../keys.json", import.meta.url))) ?? "keys.json";
const pinnedApi = existsSync(keysFile) ? (JSON.parse(readFileSync(keysFile, "utf8")) as { api?: string }).api : undefined;
const api = opt("api", process.env.ALLOCR_API || pinnedApi || "https://api.allocr.fi");
const rpc = opt("rpc", process.env.ALLOCR_RPC);
const target = args[0];

if (!target) {
  console.log("usage: allocr-verify <alert-id | minute:index | proof.json> [--api URL] [--rpc URL] [--keys keys.json]");
  process.exit(2);
}

async function fetchProof(id: string): Promise<Proof> {
  const res = await fetch(`${api}/v1/proof/${encodeURIComponent(id)}`);
  const text = await res.text();
  try { return JSON.parse(text) as Proof; } catch { throw new Error(`HTTP ${res.status} from ${api}: ${text.slice(0, 80)}`); }
}

const proof: Proof = existsSync(target)
  ? JSON.parse(readFileSync(target, "utf8"))
  : await fetchProof(target).catch((e: Error) => { console.error("could not load proof:", e.message); process.exit(1); });
if (!proof || (proof as unknown as { error?: string }).error) {
  console.error("could not load proof:", (proof as unknown as { error?: string })?.error);
  process.exit(1);
}

// Pinned keys beat the keys inside the proof: a forger can put any key in a proof.
let keys: Keys;
if (keysFile && existsSync(keysFile)) {
  keys = JSON.parse(readFileSync(keysFile, "utf8"));
} else {
  console.warn("! no pinned keys.json found, using the keys inside the proof (weaker)");
  keys = proof.keys as Keys;
}

const checks = verifyOffline(proof, keys);
if (rpc) checks.push(await verifyOnChain(proof, keys, rpc));
else checks.push({ name: "hour root is on-chain", ok: null, detail: "pass --rpc <Robinhood Chain RPC> to check" });

for (const c of checks) console.log(`${c.ok === true ? "PASS" : c.ok === false ? "FAIL" : "SKIP"}  ${c.name}  (${c.detail})`);
console.log(`\nleaf: ${proof.leaf}`);
process.exit(checks.some((c) => c.ok === false) ? 1 : 0);
