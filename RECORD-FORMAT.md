# Allocr record format, v1

Every minute the Allocr engine writes one record: every fair value, every quote, every check result and every alert of that minute. This file is the whole specification. The verifier in `src/verify.ts` implements it in about 120 lines.

## Leaves

A leaf is one JSON object in canonical form: keys sorted, no whitespace, prices as decimal strings, gaps as integer basis points.

| `kind` | What it holds |
|---|---|
| `header` | Leaf 0 of every minute: minute, format version, reference source, row and alert counts |
| `row` | One token on one chain: reference price, share ratio, fair value, net quotes at $100 and $1,000, gap, size impact, the five checks, verified or not, and the reason |
| `alert` | An alert fired this minute: id, token, gap, fair value, quote, and the rule that fired it |

```
leaf hash = SHA3-256( 0x00 || utf8(leaf) )
node hash = SHA3-256( 0x01 || left || right )
```

Leaves are hashed in order. At each level, pairs are combined left to right; an unpaired last node moves up unchanged. The top node is the **minute root**.

## Signatures

```
message = utf8( "allocr/minute/v1|" + minute + "|" + hex(minute root) )
```

`minute` is UTC, `YYYY-MM-DDTHH:MMZ`. The message is signed twice:

- **ML-DSA-65**, the post-quantum signature standardized by NIST in FIPS 204 (signature in base64)
- **Ed25519** (signature in hex)

Both must verify against the pinned public keys in `keys.json`. "Post-quantum" here describes these signatures only. It says nothing about any chain, and nothing about forecasting.

## Hourly commit

```
hour index = floor( unix seconds of the minute / 3600 )
hour leaf  = SHA3-256( 0x00 || message of that minute )
hour root  = same tree rules over the hour leaves, in time order
```

Once an hour the committer address sends a transaction **to itself**, value 0, on Robinhood Chain:

```
data = 0x 414c4c4f435231          ("ALLOCR1")
          <hour index, uint32, 8 hex chars>
          <hour root, 32 bytes>
```

The committer only pays gas. It never holds or moves anything else.

## Proof object

`GET <api>/v1/proof/<alert id>` (`https://api.allocr.fi`) or `/v1/proof/<minute>:<leaf index>` returns:

```json
{
  "format": "v1",
  "minute": "2026-12-14T05:07Z",
  "index": 2,
  "leaf": "{...canonical json...}",
  "path": [{ "hash": "hex", "side": "L" }],
  "root": "hex",
  "sig": { "mldsa65": "base64", "ed25519": "hex" },
  "hour": { "hour": 492437, "root": "hex", "path": [...], "tx": "0x...", "block": 123, "status": "committed", "chainId": 0 }
}
```

`side` says where the sibling sits: `L` means `node(sibling, current)`, `R` means `node(current, sibling)`.

## What a passing proof means

The row or alert existed, unchanged, at that minute, and was signed by Allocr's keys; once the hour is committed, it was public on-chain at that block. It does not mean the price was right, that a token is safe, or that a discount will close.
