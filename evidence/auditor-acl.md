# Auditor ACL evidence — BSC testnet (chain 97)

Status: **LIVE VERIFIED** — owner delegated user-decryption rights on
cUSDCMock to the auditor through the Zama ACL
(`ACL.delegateForUserDecryption`, via `@zama-fhe/sdk` 3.9.2
`sdk.delegations.delegateDecryption`), the auditor user-decrypted the
owner's confidential balance, could not spend, and revoke killed decrypt.

- Owner: `0x56c545758fAE45A698292828248269E206157b08`
- Auditor: `0xF25bb9B8895a06694A14eba77e10FF311d95DDA4`
- Contract delegated on: cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78`
- Reproduce: `node scripts/auditor-acl.mjs` (keys in `.env.local`, never printed)

## Run (2026-12-21)

| Step | Result |
|---|---|
| Delegation status before | `isActive=false`, expiry `0` |
| Auditor decrypt before grant | FAILED: "No active delegation from owner to auditor for cUSDCMock" |
| Grant (30-day expiry) | tx [0x89bf5061…64e8](https://testnet.bscscan.com/tx/0x89bf506160043e6e661c6580997e017641c70bf6dbfc753bc7fc24e12de364e8), expiry 2027-01-19 |
| Status after grant | `isActive=true`, expiryTimestamp `1800399163` |
| Auditor decrypts owner confidential balance | **54.5** (matches owner decrypt; public 908) |
| `auditorView` | authorized true, canSpend false, confidential 54.5 |
| `isOperator(owner, auditor)` | **false** — delegation is decrypt-only, no spend rights |
| Auditor `confidentialTransferFrom(owner → auditor, 1)` | FAILED; owner confidential unchanged 54.5 |
| Revoke | tx [0xadfd41c7…50ba](https://testnet.bscscan.com/tx/0xadfd41c7693c7e994a6218e27cd3394ee896e156057ba75c4a26e0e4862950ba) |
| Status after revoke | `isActive=false`, expiry `0` |
| Auditor decrypt after revoke | FAILED: "No active delegation …" |

No-spend retest with a funded auditor (so failure cannot be gas):
fund 0.002 tBNB tx
[0x88114350…19d](https://testnet.bscscan.com/tx/0x8811435031e4935e88605cd70b6ca94ccac92b62a5486ccc5624a50d5509f19d),
`isOperator=false`, `confidentialTransferFrom` FAILED again, owner
confidential unchanged 54.5. Reproduce:
`node scripts/auditor-spend-attempt.mjs`.

Note: a stale unit test that expected grant to refuse NOT_VERIFIED
called live grant during the test run; the test was fixed to never call
live grant. Final delegation state re-checked after: isActive=false,
expiry 0 (revoked state stands).

## Implementation

`src/adapters/zama.js`: `grantAuditor` (delegateDecryption, 30-day
default expiry), `revokeAuditor` (revokeDelegation), `delegationStatus`
(getStatus), `decryptAsAuditor` (token.decryptBalanceAs), `auditorView`
(status + delegated decrypt when the auditor test key is local).
History disclosure remains client-side (local history list); the ACL
delegation itself covers confidential balance decryption on cUSDCMock.
