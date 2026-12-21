# FHErminalGuardV2 evidence — enforced encrypted cap + daily budget

Status: **DEPLOYED + LIVE VERIFIED** on BSC testnet (chain 97), 2026-12-21.
This supersedes the advisory verdict of FHErminalGuardFHE
(`evidence/fhe-guard.md`): the guard is now the ERC-7984 operator and the
transfer itself is gated on ciphertext.

## Design

`contracts/FHErminalGuardV2.sol` (`ZamaBscConfig`, `@fhevm/solidity` 0.14.9,
solc 0.8.28 optimizer 200, bytecode 6,012 bytes):

- Owner sets encrypted per-tx cap (`euint64`) and encrypted daily budget.
- Owner authorizes the guard as token operator (`setOperator` on cUSDCMock).
- Every spend computes on ciphertext only:
  `allowed = (amount <= cap) AND (amount <= remainingToday)`,
  `transfer = FHE.select(allowed, amount, 0)`,
  `remainingToday -= transfer` (encrypted decrement, resets each UTC day),
  then `confidentialTransferFrom(owner, recipient, transfer)`.
- Overspend / exhausted budget transfers **exactly 0** — no revert, no
  verdict leaked on-chain.
- Agent path: `setAgent(agent, until)` + `spendFor(owner, ...)` — the agent
  spends with its own gas but remains bound by the owner's encrypted cap
  and daily budget.
- Auditor disclosure: `grantAuditorView(auditor)` ACL-allows the auditor to
  user-decrypt cap / remaining / last transferred. No spend rights.

Contract: `0xabddf16203a39311ec209d54d23e1e2b2d856b5e`
([BscScan](https://testnet.bscscan.com/address/0xabddf16203a39311ec209d54d23e1e2b2d856b5e))
Token: cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78`
Owner: `0x56c545758fAE45A698292828248269E206157b08`
Recipient (fresh ephemeral): `0xDE29Ab897Cd1d699CE6b863222aA0F1fe1ABC119`
Agent (ephemeral): `0x177838A996CAbC96D4B246BfbB7c5aF303F879B4`
Auditor (ephemeral): `0xC2e7FC7064Aa8DbFB64c111B08bB60f4cC621541`
Reproduce: `node scripts/deploy-guard-v2.mjs` (testnet burn key in
`.env.local`, `@fhevm/solidity@0.14.9` + `solc` in `/tmp/fherminal-fhe`).

## Live run (cap 250, daily budget 70, 6-decimal base units)

| Step | Tx | Block | Result (user-decrypted) |
|---|---|---|---|
| shield 500 | [`0x255408f3…45d7`](https://testnet.bscscan.com/tx/0x255408f353e9277de23cadb5d27bf69a51d64369781af0533ef3c308405945d7) | — | owner confidential 55.5 → 555.5 |
| deploy GuardV2 | [`0x32f1caa5…76cc`](https://testnet.bscscan.com/tx/0x32f1caa5f762c16c65109f884984e28a501f450c39fbe24ab2bfce10407276cc) | 149710066 | success, gas 1,266,260 |
| setCap(encrypted 250) | [`0x2d4f034b…3903`](https://testnet.bscscan.com/tx/0x2d4f034bbf72d18563c0fc82fd4bcd12f6a2c1225482372eb1b2f3314a4c3903) | 149710132 | success |
| setDailyBudget(encrypted 70) | [`0x0e28475e…1f39a`](https://testnet.bscscan.com/tx/0x0e28475ebfe50e59f446104c91c7e93efd723f55677f26f5a38a8dde99a1f39a) | 149710176 | remaining decrypted **70** |
| setOperator(guard) | [`0x55073190…9293`](https://testnet.bscscan.com/tx/0x55073190ac1ff7896970925785680a4cee8e7e222e55d74474ce9e8a82f29293) | — | `isOperator = true` |
| setAgent(agent, +1h) | [`0x9f964c49…68668e`](https://testnet.bscscan.com/tx/0x9f964c49cdb3173abd96c542232346a81ec9a5387e66ec821aadb472db68668e) | 149710198 | success |
| spend 50 | [`0x8295ad5a…16e`](https://testnet.bscscan.com/tx/0x8295ad5a34d20ddeaa446bd211b227a971bb4a4498f2f029d754b4960c1af16e) | 149710258 | recipient 0 → **50**, remaining 70 → **20** |
| spend 300 (over cap) | [`0xbc09699b…2430`](https://testnet.bscscan.com/tx/0xbc09699b759d22f86bb51bc287676d2fae130e96203825ebcc8df9528c0b2430) | 149710320 | success, recipient stays **50**, remaining **20** — transferred 0 |
| spend 30 (over remaining) | [`0xf8bf45b4…4d36`](https://testnet.bscscan.com/tx/0xf8bf45b42f4e691a709e83b47de3ffac5da06b3c028084a55926fa0c41fe4d36) | 149710376 | recipient stays **50**, remaining **20** — transferred 0 |
| agent spendFor 20 | [`0xf7dc7dfa…4b4c0ab`](https://testnet.bscscan.com/tx/0xf7dc7dfa3a4cff243da3db0442a0d5f6865d4db0e676247134d046b6e4b4c0ab) | 149710464 | recipient 50 → **70**, remaining 20 → **0** |
| grantAuditorView | [`0xb048f7f4…1db4a`](https://testnet.bscscan.com/tx/0xb048f7f49c3862dc51ba0f990c88f2ebe8452580767b2dcde271c28c21c1db4a) | 149710493 | auditor decrypted remaining **0** |
| spend 1 (budget exhausted) | [`0xa9133e2d…269f`](https://testnet.bscscan.com/tx/0xa9133e2d1d882f52e55c0c92db8fbb1deeeb8d84756bc7b8059e7c4cd363269f) | 149710544 | recipient stays **70**, remaining **0** — transferred 0 |

Owner confidential end balance decrypted **485.5** (= 555.5 − 50 − 20),
exactly the two allowed spends. No spend reverted; the three blocked
spends are indistinguishable on-chain from allowed ones except by the
decrypted balances.

## Honest limits

- Enforcement covers spends routed through the guard (owner `spend`, agent
  `spendFor`). The owner can revoke the operator grant and spend directly
  with their own keys — the guard constrains agents/operators and
  accidental overspend, it is not a timelock on the owner.
- Addresses, timing, and the fact a guarded spend occurred remain public.
  Cap, budget, amounts, remaining, and verdict never appear in plaintext.
- Allowlist / audit-above threshold remain client policy + plaintext
  FHErminalPolicy mirror; cap and daily budget are now FHE-enforced.
- Sourcify verification of GuardV2: submitted separately; check
  https://sourcify.dev/#/lookup/0xabddf16203a39311ec209d54d23e1e2b2d856b5e
