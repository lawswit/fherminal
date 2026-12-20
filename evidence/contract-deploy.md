# FHErminalPolicy deploy evidence — BSC testnet (chain 97)

Status: **DEPLOYED + exercised live**. Plain Solidity plaintext mirror of the
client policy core — cap comparison is **not** FHE `euint` yet, and auditor
grants are **not** mirrored into the Zama ACL (both roadmap / NOT VERIFIED).
The confidential transfer itself is live-verified separately in
[proof-loop.md](proof-loop.md).

## Deployment

- Contract: `0x5f22476882b038e434a43fe44c7a75366ca3a863`
  ([BscScan](https://testnet.bscscan.com/address/0x5f22476882b038e434a43fe44c7a75366ca3a863))
- Deployer (burn wallet): `0x56c545758fAE45A698292828248269E206157b08`
- Compiler: solc `0.8.28+commit.7893614a.Emscripten.clang` (solc-js),
  optimizer enabled, 200 runs; creation bytecode 2,876 bytes
- Artifact (ABI + bytecode as deployed): `contracts/FHErminalPolicy.json`
- Reproduce: `node scripts/deploy-policy.mjs` (needs `.env.local` key +
  solc-js; key never printed)
- Note: the NatSpec header in `contracts/FHErminalPolicy.sol` was updated
  with the deployed address after deployment, so recompiling the current
  source differs from the deployed bytecode only in metadata hash; logic is
  identical.

| Step | Tx | Block | Gas used | Status |
|---|---|---|---|---|
| deploy | [0xc6d7d2ee…d768a64](https://testnet.bscscan.com/tx/0xc6d7d2eeae3a7fa1545e26e70f55baeb72fa2f5bd99c11f2ade4c9442d768a64) | 149651599 | 669,118 | success |
| setPolicy(250e6, 1000e6, 100e6, false) | [0x8e6dfa08…4ea420](https://testnet.bscscan.com/tx/0x8e6dfa085b6173efdd9941409fcb6bea851ba95ca891b88488e4b40a0f4ea420) | 149651611 | 92,899 | success |
| grantAuditor(recipient, "balance+history") | [0x157d2b50…066dfc6](https://testnet.bscscan.com/tx/0x157d2b50373f8066ee4a5d16fa8e5c4d2c72bbcebae52e2fdf8fbeaea066dfc6) | 149651622 | 70,211 | success |

Caps mirror the CLI demo policy in cUSDCMock base units (6 decimals):
per-tx 250, daily 1000, audit above 100, allowlist disabled.
Auditor/recipient: `0xF25bb9B8895a06694A14eba77e10FF311d95DDA4`.

Cost: tBNB 0.1997139351 → 0.1996307123, spent **0.0000832228 tBNB** total.

## Read-back verification (live eth_call after the txs above)

- `policies(owner)` → capPerTx 250000000, dailyCap 1000000000,
  requireAuditAbove 100000000, allowlistEnabled false
- `isAuditor(owner, recipient)` → true
- `auditorGrants(owner, recipient)` → active true, grantedAt 1797803399,
  scope "balance+history"

`checkSpend(owner, recipient, amount, spentToday, hasAuditorDisclosure)`:

| Case | allowed | requiresAudit |
|---|---|---|
| 50, spent 0, no disclosure | true | false |
| 300 (above per-tx cap) | false | false |
| 150, no disclosure | false | true |
| 150, with disclosure | true | true |
| 100, spent 950 (daily cap exceeded), disclosure | false | false |

All five match the client policy core (`src/core/policy.js`) semantics.

## Honest limits / NOT VERIFIED

- Cap comparison is plaintext; FHE `euint` comparison on ciphertext is
  roadmap, not implemented in this contract.
- Auditor grant here records intent/scope only; mirroring into the Zama ACL
  for actual user-decrypt rights is NOT VERIFIED.
- Contract source verified exact_match on Sourcify; BscScan confirmation pending (see Source verification below).

## Source verification (2026-12-21)

All contracts FHErminal touches on BSC testnet (chain 97):

| Contract | Address | Sourcify | BscScan testnet |
|---|---|---|---|
| FHErminalPolicy (ours) | `0x5f22476882b038e434a43fe44c7a75366ca3a863` | **exact_match** (creation + runtime), verified 2026-12-20T22:07:38Z, matchId 62778404 | Submitted automatically by Sourcify external verification (guid `memsfgz2cikxpjgyrthtuhes45ahzerkghsmuamftpyeapcf2q`); confirmation NOT VERIFIED from this VM — BscScan API requires an API key and the explorer page fetch is blocked (403) |
| cUSDCMock (Zama) | `0xbD875FBC6048461f703691793049Da082CeF9e78` | **exact_match** (creation + runtime), verified 2026-11-25T14:45:40Z, matchId 59941291 | NOT VERIFIED from this VM (same API-key/403 limits) |
| USDCMock (Zama) | `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC` | match null — **not verified** on Sourcify (Zama's contract, not ours to verify) | NOT VERIFIED from this VM (same limits) |

FHErminalPolicy verification detail: the pre-deploy source was reconstructed
exactly (original NatSpec header before the post-deploy address update);
recompiling it with solc 0.8.28, optimizer 200 runs, standard JSON input
reproduces the deployed creation bytecode byte-for-byte, which is why
Sourcify returned exact_match rather than a partial/runtime match. Submitted
via Sourcify API v2 (`POST /v2/verify/97/<address>`), verificationId
`4825df48-5ad2-4bfc-86a9-e0238f4956c3`.

Links:
- Sourcify: https://sourcify.dev/#/lookup/0x5f22476882b038e434a43fe44c7a75366ca3a863
- BscScan: https://testnet.bscscan.com/address/0x5f22476882b038e434a43fe44c7a75366ca3a863#code

To confirm the BscScan side: open the BscScan link above and check the
Contract tab shows verified source, or provide an Etherscan/BscScan API key
so `checkverifystatus`/`getsourcecode` can be queried. No key was used here.
