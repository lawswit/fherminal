# FHErminalGuardV3 evidence — allowlist + agent expiry + auditor revoke

Status: **DEPLOYED + LIVE VERIFIED** on BSC testnet (chain 97), 2026-12-21.
GuardV3 = GuardV2 (enforced encrypted cap + daily budget, select-to-zero)
plus recipient allowlist, and auditor-view revocation by handle rotation.
GuardV2 Sourcify: **exact_match creation + runtime**, matchId 62806688,
verified 2026-12-21T06:09:26Z —
https://sourcify.dev/#/lookup/0xabddf16203a39311ec209d54d23e1e2b2d856b5e

Contract: `0xe5f64837a2237b8a83f82da788089f2f15ad3c88`
Deploy tx: `0xbff8778b2855179db9d21b68d68e5afae1ba8da6f6e63045cca4ebad7026ff3d` block 149717989
Reproduce: `node scripts/deploy-guard-v3.mjs`

## Live run (cap 250, daily budget 100)

| Step | Tx | Result (user-decrypted) |
|---|---|---|
| setCap 250 / setDailyBudget 100 | `0x5527c16c…efa` / `0xeb4d0b2c…f31f` | remaining 100 |
| setAllowlist(recipient,true,enabled) | `0x7dd79f05…7050` | allowlist on |
| spend 50 allowlisted | `0x9fff8870…763a` | recipient 0→50, remaining 50 |
| spend 10 NON-allowlisted | `0x8fda724f…951c` | success, stranger stays **0**, remaining 50 — transferred 0, no revert |
| setAgent(expired) + spendFor | `0xe94dd3d9…58c` | spendFor **reverted** "agent not authorized" |
| setAgent(+1h), agent spendFor 20 | `0x15001b3a…c3fb` | recipient 50→70, remaining 30 |
| grantAuditorView | `0x78c45e75…b7c` | auditor decrypted remaining **30** |
| revokeAuditorView (handle rotation) | `0x93996c77…b78` | fresh handles, owner-only ACL |
| spend 10 after revoke | `0xe6805dfe…6a6` | recipient 70→80, remaining 20 |
| auditor decrypt after revoke | — | **FAILED** "not entitled to decrypt"; owner decrypts 20 |

Owner confidential 485.5 → 405.5 = exactly 50+20+10 allowed spends.

## Honest limits

- Allowlist addresses are public (mapping); amounts/cap/budget encrypted.
  Non-allowlisted spend is indistinguishable from allowed on-chain except
  by decrypted balances (transfer exactly 0, no revert).
- Auditor revoke rotates handles: state after revoke is not decryptable by
  the auditor; snapshots already granted remain decryptable historically.
  Token-balance auditor delegation revoke is separate and live-verified in
  `evidence/auditor-acl.md`.
- Owner can revoke operator and spend directly; guard constrains
  agents/operators, not owner keys.
