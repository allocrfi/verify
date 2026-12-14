// Builds a three-leaf minute and a two-minute hour by hand, then checks that valid proofs pass and edits fail.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { sha3_256 } from "@noble/hashes/sha3.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { leafHash, minuteMessage, verifyOffline, type Proof } from "../src/verify.ts";

const node = (l: Uint8Array, r: Uint8Array) => sha3_256(new Uint8Array([1, ...l, ...r]));
const ml = ml_dsa65.keygen(new Uint8Array(randomBytes(32)));
const edSk = ed25519.utils.randomSecretKey();
const keys = { mldsa65: Buffer.from(ml.publicKey).toString("base64"), ed25519: bytesToHex(ed25519.getPublicKey(edSk)) };

const minute = "2026-12-14T05:07Z";
const leaves = ['{"kind":"header","minute":"2026-12-14T05:07Z"}', '{"gapBp":-80,"kind":"row","stock":"NVDA"}', '{"id":"A-202612140507-NVDA-solana","kind":"alert"}'];
const h = leaves.map((l) => leafHash(utf8ToBytes(l)));
const n01 = node(h[0], h[1]);
const root = bytesToHex(node(n01, h[2])); // leaf 2 is unpaired at level 0 and moves up
const msg = minuteMessage(minute, root);
const sig = { mldsa65: Buffer.from(ml_dsa65.sign(msg, ml.secretKey)).toString("base64"), ed25519: bytesToHex(ed25519.sign(msg, edSk)) };

const other = leafHash(minuteMessage("2026-12-14T05:08Z", "00".repeat(32)));
const hourRoot = bytesToHex(node(leafHash(msg), other));

const proof: Proof = {
  format: "v1", minute, index: 2, leaf: leaves[2], path: [{ hash: bytesToHex(n01), side: "L" }], root, sig,
  hour: { hour: Math.floor(Date.parse(minute) / 3600000), root: hourRoot, path: [{ hash: bytesToHex(other), side: "R" }], tx: null, block: null, status: "pending", chainId: null },
};

test("a valid proof passes every offline check", () => {
  for (const c of verifyOffline(proof, keys)) assert.equal(c.ok, true, c.name);
});

test("an edited leaf fails", () => {
  const bad = { ...proof, leaf: leaves[2].replace("NVDA", "TSLA") };
  assert.equal(verifyOffline(bad, keys).find((c) => c.name.startsWith("leaf is in"))!.ok, false);
});

test("a different signer fails", () => {
  const ml2 = ml_dsa65.keygen(new Uint8Array(randomBytes(32)));
  const res = verifyOffline(proof, { ...keys, mldsa65: Buffer.from(ml2.publicKey).toString("base64") });
  assert.equal(res.find((c) => c.name.startsWith("ML-DSA"))!.ok, false);
});

test("a minute moved to another hour fails", () => {
  const bad = { ...proof, hour: { ...proof.hour!, hour: proof.hour!.hour + 1 } };
  assert.equal(verifyOffline(bad, keys).find((c) => c.name.includes("hour root"))!.ok, false);
});
