# allocr/verify

Check any Allocr price or alert yourself. You do not need Allocr to be online, and you do not need to trust it.

Site: [allocr.fi](https://allocr.fi) · Docs: [allocr.fi/docs](https://allocr.fi/docs/) · X: [@allocrfi](https://x.com/allocrfi)

Allocr compares tokenized stocks on Robinhood Chain, Solana, Ethereum and BNB Chain with the real share price. Every minute, every fair value, quote, check and alert goes into a Merkle tree. The root is signed with **ML-DSA-65** (post-quantum, NIST FIPS 204) and **Ed25519**, and once an hour the roots are committed on **Robinhood Chain**. This repository is the verifier for that record.

## Check an alert

```bash
git clone https://github.com/allocrfi/verify && cd verify
pnpm install
node src/cli.ts 2026-12-14T06:20Z:3 --rpc https://rpc.mainnet.chain.robinhood.com
```

```
PASS  leaf is canonical JSON
PASS  leaf is in the minute tree
PASS  ML-DSA-65 signature (post-quantum, FIPS 204)
PASS  Ed25519 signature
PASS  minute is in the hour root
PASS  hour root is on-chain
```

Any `FAIL` exits with code 1. You can also pass a saved proof file instead of an id, so a proof can be checked years later without our API.

An id is either an alert id (`A-<yyyymmddhhmm>-<STOCK>-<chain>`) or `<minute>:<leaf index>` for any row; the live board links every row to its proof. The hour check passes only after that hour has been committed, a few minutes past the next hour.

## Pin the keys

`keys.json` holds Allocr's public keys and the committer address. The CLI uses this file, not the keys inside a proof, because anyone can put a key in a proof. Compare it once with the keys the engine publishes at `/v1/keys` (`https://api.allocr.fi/v1/keys`), then keep your copy. The CLI reads the API address from `keys.json` too; override it with `--api`.

## What is here

| Path | What it is |
|---|---|
| `RECORD-FORMAT.md` | The full record format: leaves, tree, signatures, hourly commit |
| `src/verify.ts` | The verifier, about 120 lines, only the audited `@noble` libraries |
| `src/cli.ts` | Command line wrapper |
| `test/` | Valid proofs pass, edited leaves, wrong signers and moved minutes fail |
| `keys.json` | Pinned public keys |

The engine, its data sources and the Picks model are not open source. The format and this verifier are, so the record can be checked without them.

## What a pass does not mean

A passing proof shows the row existed, unchanged, at that minute. It does not show the price was right, that a token is safe, or that a discount will close. Fair value is a calculation, not a forecast. Tokenized stocks may not carry the rights of the underlying share, and many are not available to US persons.

## License

MIT
