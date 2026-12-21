# Security Policy

FHErminal is testnet software. This policy covers good-faith security
research against this repository and its BSC testnet deployment.

## Rewards (testnet mock tokens — no real money)

Rewards are paid in **USDCMock on BSC testnet (chain 97)**. USDCMock is a
permissionless testnet mock token: anyone can mint it, it has **no real-money
value**, and it is not redeemable for USD, USDC, or anything else. The tiers
below are a fun, honest scoreboard for researchers — not a cash bounty.

| Severity | Reward |
| --- | ---: |
| Critical | 500,000 USDCMock |
| High | 100,000 USDCMock |
| Medium | 25,000 USDCMock |
| Low | 5,000 USDCMock |

Severity follows demonstrated impact, not the bug class name. A report must
show a reproducible violation of a security boundary (for example: spending
without authorization, decrypting another user's confidential balance without
a grant, bypassing the spend guard to move funds, or leaking a seed/key).
Intended behavior, missing headers, and theoretical issues without impact are
not findings. Medium and Low ideas are welcome as reports too — describe the
impact you can prove and we will tier it honestly.

## Scope

- This repository: TUI, CLI, web demo, agent commands, keystore handling.
- FHErminal contracts on BSC testnet: `FHErminalPolicy`
  (`0x5f22476882b038e434a43fe44c7a75366ca3a863`) and `FHErminalGuardFHE`
  (`0x5f354bf9200a386ee861dc344b0af52e101a5513`).
- The live website and docs under this repository's GitHub Pages site.

## Out of scope

- Mainnet anything. FHErminal is testnet-only; never test with mainnet keys
  or real funds.
- Third-party contracts and infrastructure (Zama protocol contracts,
  USDCMock/cUSDCMock issuers, RPC providers, GitHub) — report those to their
  owners.
- Social engineering, phishing, physical attacks, spam, and denial of
  service against shared infrastructure.
- Other people's wallets, seeds, or funds. Test only with your own testnet
  accounts and minimal amounts.

## How to report

Use GitHub private vulnerability reporting for this repository:
**Security tab → Report a vulnerability**. Please include reproduction steps,
the affected version/commit, and minimal-impact proof (testnet tx hashes are
welcome). Do not include seed phrases, private keys, or passphrases — yours
or anyone else's. Please give us a reasonable window to fix before public
disclosure; we will credit reporters who want credit.

## Safe harbor

Good-faith research within this scope — your own testnet accounts, minimal
impact, no access to other people's data or funds, no mainnet activity, and
private reporting first — will not be treated as unauthorized access by the
project. If you are unsure whether a test is in scope, ask through the
private report channel before running it.

## Contact

**[Contact Private – Submit via Security and Quality](https://github.com/lawswit/fherminal/security)**

GitHub is the public publication channel for Security and Quality information and documentation. Do not publish personal or secret contact information.
