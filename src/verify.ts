// Allocr record verifier, format v1. See RECORD-FORMAT.md. Dependencies: the audited @noble libraries only.
import { sha3_256 } from "@noble/hashes/sha3.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ed25519 } from "@noble/curves/ed25519.js";

export type Step = { hash: string; side: "L" | "R" };

export type Proof = {
  format: "v1";
  minute: string;
  index: number;
  leaf: string;
  path: Step[];
  root: string;
  sig: { mldsa65: string; ed25519: string };
  keys?: { mldsa65: string; ed25519: string; committer: string | null };
  hour: null | {
    hour: number;
    root: string;
    path: Step[];
    tx: string | null;
    block: number | null;
    status: string;
    chainId: number | null;
  };
};

export type Keys = { mldsa65: string; ed25519: string; committer?: string | null };

export type Check = { name: string; ok: boolean | null; detail: string };

const COMMIT_TAG = "414c4c4f435231"; // "ALLOCR1"

export function leafHash(data: Uint8Array): Uint8Array {
  const b = new Uint8Array(data.length + 1);
  b[0] = 0x00;
  b.set(data, 1);
  return sha3_256(b);
}

function nodeHash(l: Uint8Array, r: Uint8Array): Uint8Array {
  const b = new Uint8Array(65);
  b[0] = 0x01;
  b.set(l, 1);
  b.set(r, 33);
  return sha3_256(b);
}

export function walk(leaf: Uint8Array, path: Step[]): Uint8Array {
  return path.reduce((acc, s) => (s.side === "R" ? nodeHash(acc, hexToBytes(s.hash)) : nodeHash(hexToBytes(s.hash), acc)), leaf);
}

export const minuteMessage = (minute: string, rootHex: string) => utf8ToBytes(`allocr/minute/v1|${minute}|${rootHex}`);

export const commitData = (hour: number, rootHex: string) => `0x${COMMIT_TAG}${hour.toString(16).padStart(8, "0")}${rootHex}`;

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Canonical form: sorted keys, no whitespace. A leaf that is not canonical is rejected. */
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).filter((k) => obj[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(obj[k])}`).join(",")}}`;
}

/**
 * Offline checks: the leaf is canonical, it belongs to the minute root, both signatures over the root are valid
 * for `keys`, and the minute belongs to the hour root. Pass `keys` you pinned yourself (KEYS.md), not the ones in the proof.
 */
export function verifyOffline(p: Proof, keys: Keys): Check[] {
  const out: Check[] = [];
  let parsed: unknown = null;
  try { parsed = JSON.parse(p.leaf); } catch { /* reported below */ }
  out.push({ name: "leaf is canonical JSON", ok: parsed !== null && canonical(parsed) === p.leaf, detail: p.leaf.slice(0, 80) });

  const root = bytesToHex(walk(leafHash(utf8ToBytes(p.leaf)), p.path));
  out.push({ name: "leaf is in the minute tree", ok: root === p.root, detail: `root ${p.root.slice(0, 16)}…` });

  const msg = minuteMessage(p.minute, p.root);
  let ml = false, ed = false;
  try { ml = ml_dsa65.verify(b64(p.sig.mldsa65), msg, b64(keys.mldsa65)); } catch { ml = false; }
  try { ed = ed25519.verify(hexToBytes(p.sig.ed25519), msg, hexToBytes(keys.ed25519)); } catch { ed = false; }
  out.push({ name: "ML-DSA-65 signature (post-quantum, FIPS 204)", ok: ml, detail: p.minute });
  out.push({ name: "Ed25519 signature", ok: ed, detail: p.minute });

  if (!p.hour) {
    out.push({ name: "minute is in an hourly commit", ok: null, detail: "hour not committed yet" });
  } else {
    const hourRoot = bytesToHex(walk(leafHash(msg), p.hour.path));
    const sameHour = Math.floor(Date.parse(p.minute) / 3600000) === p.hour.hour;
    out.push({ name: "minute is in the hour root", ok: sameHour && hourRoot === p.hour.root, detail: `hour ${p.hour.hour} root ${p.hour.root.slice(0, 16)}…` });
  }
  return out;
}

/** Fetch the commit transaction from any RPC you choose and check sender, receiver and data. */
export async function verifyOnChain(p: Proof, keys: Keys, rpc: string): Promise<Check> {
  if (!p.hour?.tx) return { name: "hour root is on-chain", ok: null, detail: "no commit transaction yet" };
  const res = await fetch(rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getTransactionByHash", params: [p.hour.tx] }),
  });
  const tx = (await res.json()).result as { from: string; to: string; input: string; blockNumber: string | null } | null;
  if (!tx) return { name: "hour root is on-chain", ok: false, detail: `tx ${p.hour.tx} not found on this RPC` };
  const want = commitData(p.hour.hour, p.hour.root).toLowerCase();
  const committer = (keys.committer || "").toLowerCase();
  const ok = tx.input.toLowerCase() === want && tx.from.toLowerCase() === committer && tx.to?.toLowerCase() === committer && !!tx.blockNumber;
  return { name: "hour root is on-chain", ok, detail: `tx ${p.hour.tx} block ${tx.blockNumber ? parseInt(tx.blockNumber, 16) : "pending"}` };
}
