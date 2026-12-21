# FHErminalGuardFHE evidence — BSC testnet (chain 97)

Status: **DEPLOYED + LIVE VERIFIED** — encrypted cap, homomorphic
comparison, owner user-decrypted verdicts. Cap, amounts, and verdicts are
never plaintext on-chain.

- Contract: `0x5f354bf9200a386ee861dc344b0af52e101a5513`
  ([BscScan](https://testnet.bscscan.com/address/0x5f354bf9200a386ee861dc344b0af52e101a5513),
  [Sourcify](https://sourcify.dev/#/lookup/0x5f354bf9200a386ee861dc344b0af52e101a5513))
- Source: `contracts/FHErminalGuardFHE.sol` — `ZamaBscConfig`
  (`@fhevm/solidity` 0.14.9), `euint64` cap, `FHE.le(amount, cap)` →
  `ebool` verdict, `FHE.allow(verdict, owner)` for user decryption
- Compiler: solc 0.8.28, optimizer 200 runs, bytecode 3,307 bytes;
  artifact `contracts/FHErminalGuardFHE.json`
- Owner/deployer: `0x56c545758fAE45A698292828248269E206157b08`
- Reproduce: `node scripts/deploy-guard-fhe.mjs` (needs `.env.local` key
  + `@fhevm/solidity@0.14.9`/`solc` in `/tmp/fherminal-fhe` or env paths)

## Live run (2026-12-21)

| Step | Tx | Block | Gas | Result |
|---|---|---|---|---|
| deploy | [0xc151c877…1e32](https://testnet.bscscan.com/tx/0xc151c877c5c07688a45c5b4cbd422df6c98ddc32409bf1d0f1d2479860521e32) | 149660289 | 705,963 | success |
| setCap(encrypted 250) | [0xde8301ea…df6](https://testnet.bscscan.com/tx/0xde8301ea1c48e8b04adf64cf38c610eda348850b7999b19410d27da15a7c7df6) | 149660362 | 329,072 | cap handle `0xc4531f18…0500` |
| checkSpend(encrypted 50) | [0x62082cd7…fb4](https://testnet.bscscan.com/tx/0x62082cd74b7f61b6f563db07b76daafdb4023734fe486b680a86d2c3e48fb4fb) | 149660410 | 366,777 | verdict decrypted **true** |
| checkSpend(encrypted 300) | [0x79ac30b3…675](https://testnet.bscscan.com/tx/0x79ac30b3a6723de657f2b84868d3223d9c1249f43ca6ae778105c9aa9d415675) | 149660472 | 332,553 | verdict decrypted **false** |

Amounts/cap in 6-decimal base units (250 = 250,000,000), encrypted
client-side via `sdk.encrypt({type:'euint64'})`, verdicts user-decrypted
via `sdk.decryption.decryptValues` through the Zama testnet relayer.

## Source verification

Sourcify **exact_match** (creation + runtime), verified
2026-12-20T22:56:42Z, matchId 62781850, verificationId
`e2f2947a-b6c5-401c-8461-a6df20b17dbf`. BscScan confirmation NOT VERIFIED
from this VM (API key / 403 limits, same as contract-deploy.md).

## Honest limits

> SUPERSEDED by GuardV2 (`evidence/fhe-guard-v2.md`): cap + daily budget
> are now ENFORCED on-chain via the operator path; overspend transfers 0.

- Guard verdict is advisory to the client (owner decrypts, then decides);
  it does not gate the ERC-7984 transfer itself on-chain.
- Daily-cap accumulation and allowlist remain in the plaintext
  FHErminalPolicy mirror / client policy core; per-tx cap comparison is
  now FHE on ciphertext.
