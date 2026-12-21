# FHErminal

![FHErminal](docs/img/social-preview.png)

[![Tests](https://img.shields.io/badge/tests-66%20passing-brightgreen)](test/)
[![BSC testnet](https://img.shields.io/badge/BSC%20testnet-live%20proof-f5c542)](evidence/proof-loop.md)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**[Website](https://lawswit.github.io/fherminal/) · [Docs](https://lawswit.github.io/fherminal/docs/) · [Download release](https://github.com/lawswit/fherminal/releases) · [Security policy](SECURITY.md)**

![FHErminal TUI cipher deck](docs/img/04-main.png)

![FHErminal website](docs/img/web-hero.png)


```
███████╗██╗  ██╗███████╗██████╗ ███╗   ███╗██╗███╗   ██╗ █████╗ ██╗
██╔════╝██║  ██║██╔════╝██╔══██╗████╗ ████║██║████╗  ██║██╔══██╗██║
█████╗  ███████║█████╗  ██████╔╝██╔████╔██║██║██╔██╗ ██║███████║██║
██╔══╝  ██╔══██║██╔══╝  ██╔══██╗██║╚██╔╝██║██║██║╚██╗██║██╔══██║██║
██║     ██║  ██║███████╗██║  ██║██║ ╚═╝ ██║██║██║ ╚████║██║  ██║███████╗
╚═╝     ╚═╝  ╚═╝╚══════╝╚═╝  ╚═╝╚═╝     ╚═╝╚═╝╚═╝  ╚═══╝╚═╝  ╚═╝╚══════╝
amounts encrypted · addresses honest
```

**Your balance, encrypted. Your terminal, in charge.**

FHErminal is a terminal-first confidential wallet for BNB Chain. Public and
confidential balances sit side by side; you shield into an encrypted balance,
send confidential amounts, and unshield back — powered by Zama Protocol FHE on
BSC testnet (ERC-7984 confidential token, `@zama-fhe/sdk` + viem).

Encryption alone does not bound an agent wallet, so FHErminal adds three
controls before any confidential send broadcasts:

1. **Policy guard** — per-transaction cap, daily cap, recipient allowlist, and
   an audit threshold. A send above cap is rejected in plain language.
2. **Leak-check** — FHE hides balances and amounts, but addresses, timing, and
   wrap/unwrap events stay public. FHErminal scores metadata leakage
   (wrap-amount correlation, fast wrap-to-send timing, recipient reuse, round
   amounts, public-RPC exposure) and warns before broadcasting.
3. **Auditor selective disclosure** — an explicitly granted auditor can view
   balances/history and can never spend. Strangers see handles, not amounts.

## Why FHErminal (judge map)

Most confidential-finance demos stop at one encrypted action: a swap, a
payroll run, a sealed bid. FHErminal is the wallet layer those actions need
every day — and the layer where confidentiality actually breaks in practice:
metadata correlation, an agent with valid keys spending without bounds, and
compliance that demands visibility without handing over control.

| Official judging criterion | What is live today | Evidence |
|---|---|---|
| **Use case** — breaks if public | Agent/operator spending from a confidential wallet: a public cap or budget leaks treasury policy and remaining runway; FHErminal keeps cap, daily budget, amounts and balances encrypted while still enforcing them | [`evidence/fhe-guard-v2.md`](evidence/fhe-guard-v2.md) |
| **Confidentiality design** — what stays encrypted, who decrypts | Balances, amounts, cap, daily budget, remaining: ciphertext only. Owner decrypts own; recipient own receipt; granted auditor cap/remaining/balance view-only, never spend; public sees handles, addresses, timing. Overspend transfers 0 with no revert, so no verdict leaks | decrypt matrix below, [`evidence/auditor-acl.md`](evidence/auditor-acl.md) |
| **Functionality on BSC testnet** | Full loop live: mint/shield/confidential transfer (recipient decrypts exactly 37.5)/unshield; GuardV2 enforced cap 250 + daily budget 70: spend 50 ok, 300 over cap -> 0, 30 over remaining -> 0, agent spend 20 ok, budget exhausted spend 1 -> 0; auditor decrypts remaining | [`evidence/proof-loop.md`](evidence/proof-loop.md), [`evidence/fhe-guard-v2.md`](evidence/fhe-guard-v2.md) |
| **UX of encrypted state** | Terminal dual public/confidential balances, sealed/open deck, guard + leak-check in plain language before broadcast, agent chat commands, clickable tx hashes, honest simulation labeling, Windows exe live-verified | [`evidence/windows-live-v0.2.2.md`](evidence/windows-live-v0.2.2.md), docs screenshots |
| **Mainnet readiness** | Clean tested documented production path: adapter isolation (chain/token/guard config in one place), scrypt+AES-256-GCM keystore, deterministic test suite, Sourcify exact-match policy/guard-v1 contracts, SECURITY.md; remaining gaps (allowlist, web wallet e2e, macOS binary) listed under Known limits, not hidden | [`SECURITY.md`](SECURITY.md), `npm test` |

### Who can decrypt what

| Data | Public | Recipient | Owner | Granted auditor |
|---|---|---|---|---|
| Confidential balance | handle only | own only | yes | yes, until expiry/revoke |
| Transfer amount | handle only | own receipt | yes | balance scope only |
| Addresses / timing / wrap events | yes | yes | yes | yes |
| Spend authority | no | own funds only | yes | **never** |

## Status: live proof on BSC testnet

Full loop executed on BSC testnet (chain 97), 2026-12-21. Details and full
hashes in [`evidence/proof-loop.md`](evidence/proof-loop.md).

| Step | Result | Tx |
|---|---|---|
| Mint 1000 USDCMock | success | [`0xe6721c29…9e89e`](https://testnet.bscscan.com/tx/0xe6721c29f231143275d3c56c07f8c5e5f67aaf7782347e7ca2b4d8b62f39e89e) |
| Shield 100 | decrypted confidential 100, public 900 | [`0xf6299251…285d`](https://testnet.bscscan.com/tx/0xf6299251c713d70c54dcbe5a274e5e6a049b0275d2e7800c13aee02f57fa285d) |
| Confidential transfer 37.5 | recipient decrypted exactly 37.5 | [`0xf08af63c…118b`](https://testnet.bscscan.com/tx/0xf08af63c6383f5e113039f6b1a8d9bab88c9494f810f1abd868d59485575118b) |
| Unshield 10 | final public 910, confidential 52.5 | [`0x8747ddaf…1dce`](https://testnet.bscscan.com/tx/0x8747ddaf98dd35dfabf5193b798a48d5977f2d56c8d154e021edab72eeb41dce) |

The policy contract is deployed and exercised on BSC testnet:
[`FHErminalPolicy` at `0x5f22476882b038e434a43fe44c7a75366ca3a863`](https://testnet.bscscan.com/address/0x5f22476882b038e434a43fe44c7a75366ca3a863)
— see [`evidence/contract-deploy.md`](evidence/contract-deploy.md). It is a
plaintext mirror of the client policy core; the encrypted-cap comparison
lives in the separate FHE guard contract, and auditor grants are mirrored
into the Zama ACL (grant, decrypt, cannot spend, revoke — all exercised live
on BSC testnet).

## Privacy boundary (honest)

- **Encrypted:** balances and transfer amounts.
- **Public:** sender/recipient addresses, timing, wrap/unwrap events.
- The interactive web demo is a labeled local simulation sharing the same
  tested policy/leak-check core. The chain proof above is separate and real.
  No fake transaction hashes anywhere; simulated receipts say so.

## Quick start

Requires Node.js >= 22.

```bash
npm install
npm test          # 67 tests, deterministic, no network
npm run demo      # scripted local-simulation demo
node src/cli.js   # full-screen TUI in a terminal
```

A lightweight script distribution (single bundled file, ~276 KiB archive,
Node >= 22) can be built with:

```bash
node scripts/package-script.mjs   # writes dist/fherminal-script.{tar.gz,zip}
```

Without installing anything, the script bundle runs the TUI and the labeled
local simulation. Live Zama mode needs one `npm install` (for
`@zama-fhe/sdk`) plus a testnet-only burn key in `.env.local` — never a
mainnet key:

```bash
# .env.local (gitignored)
FHERMINAL_PRIVATE_KEY=0x<testnet-only key>
FHERMINAL_RECIPIENT_PRIVATE_KEY=0x<second testnet wallet, proof loop only>

node src/cli.js dashboard --adapter zama
node scripts/proof-loop.mjs       # mint -> shield -> transfer -> unshield
```

## CLI

```
dashboard                 Dual public vs confidential balance
wrap <amount>             Shield public -> confidential
send <to> <amount> [--audit]  Confidential send (policy guard + leak-check)
unwrap <amount>           Confidential -> public
audit grant <address>     Grant auditor selective disclosure (view-only)
audit view <address>      Show what an authorized auditor can see
policy                    Show agent spend-guard policy
leak-check <amount> [...] Score metadata leakage for a planned send
history                   History of this process
settings                  RPC / network settings
demo                      Non-interactive scripted demo (local simulation)
tui                       Full-screen TUI (create/import, password, palette)
```

Default adapter is the local simulation (labeled, no fake tx hashes).
`--adapter zama` selects the live BSC-testnet adapter. The TUI offers vault
create/restore with an encrypted keystore (scrypt + AES-256-GCM), a command
deck (`:`), sealed/open/system action groups, and review-confirm with policy
guard + leak-check before any send.

## Web demo

`web/index.html` is a single-file interactive demo (dual balances, policy
guard rejection, leak-check scoring, auditor vs stranger view, privacy
boundary, live evidence table). Serve the `web/` folder with any static host:

```bash
npx serve web   # or any static file server
```

The page demo is simulation and says so; the BSC testnet proof it links to is
real.

## Architecture

```
src/cli.js            CLI entry, commands, exit codes
src/tui/              Full-screen TUI: render, app state machine, keystore
src/core/policy.js    Agent spend guard (caps, allowlist, audit threshold)
src/core/leakcheck.js Metadata leak scoring with honest boundary
src/core/validate.js  Input validation
src/adapters/local.js Deterministic labeled simulation adapter
src/adapters/zama.js  Zama FHE adapter (BSC testnet, dynamic SDK import)
src/config.js         Chain/token/relayer configuration
contracts/            FHErminalPolicy.sol + deployed artifact (ABI/bytecode)
evidence/             Proof-loop and contract-deploy evidence with tx hashes
scripts/              Proof loop, contract deploy, packaging
test/                 67 deterministic tests (core + TUI/keystore)
web/                  Single-file interactive web demo
```

The adapter interface isolates chain configuration: the same policy,
leak-check, CLI, and TUI run against the local simulation or the live Zama
adapter.

## Roadmap

### Done

- [x] Terminal UI vault with encrypted keystore (scrypt + AES-256-GCM)
- [x] Dual public / confidential balances side by side
- [x] Zama FHE shield, confidential send, and unshield live on BSC testnet
- [x] Policy guard: per-transaction cap, daily cap, audit threshold
- [x] Metadata leak-check before broadcasting a confidential send
- [x] Auditor ACL on-chain: grant, auditor decrypt, cannot spend, revoke
- [x] FHE guard contract with encrypted `euint64` cap comparison
- [x] GuardV2 ENFORCED encrypted cap + daily budget decrement on-chain (operator path, overspend/budget-exhausted transfers 0, agent spend path, auditor view) — `evidence/fhe-guard-v2.md`
- [x] Web demo with labeled simulation and live testnet wallet mode
- [x] Documentation site with step-by-step screenshots
- [x] Windows `.exe` and lightweight script release downloads
- [x] TUI mouse support, arrow-key focus blocks, forgot passphrase, export wallet
- [x] Contracts verified on Sourcify (exact match)
- [x] CLI wallet parity with the TUI (create, restore, forgot, export)
- [x] Smaller Windows `.exe` (`FHErminal-small.exe`, 27,096,064 bytes
  UPX-packed, alongside the standard 103,675,392-byte build in v0.2.3)
- [x] Torrent download with magnet link and webseed (v0.2.3)
- [x] Live Zama mode in the TUI (BSC testnet balances, faucet, shield/send/unshield)
- [x] Agent chat commands with feature chips and manual typing (`shield 100`, `send 900`, `ledger`, `ledger wrap` / `history` / `trail` with optional search)
- [x] In-TUI help panel, clickable tx hashes to testnet.bscscan.com
- [x] Persistent simulation state, address book, copy address, QR export
- [x] Auto-lock, balance refresh, multi-wallet switcher, ledger search (trail updates immediately on receipt, mint included; balances use thousands separators)
- [x] BSC testnet RPC fallback chain with human-readable network errors (v0.2.2)
- [x] Windows packaged `.exe` live Zama mode verified on a real Windows machine (v0.2.2 PASS: mint, wrap, confidential send, agent chat, live balances)

### Planned

- [ ] macOS binary
- [ ] Mainnet readiness review: key handling, relayer trust, RPC privacy
- [ ] Recipient allowlist enforcement
- [ ] Hardware wallet support
- [ ] Mobile companion
- [ ] Demo video and public submission thread

## Known limits

- GuardV2 enforces encrypted cap + daily budget for spends routed through
  the guard (owner/agent). The owner can revoke the operator grant and spend
  directly with their own keys — it constrains agents/operators, it is not
  a timelock on the owner. Allowlist and audit-above threshold remain client
  policy + plaintext policy-contract mirror.
- Auditor ACL delegation covers balance decryption; history disclosure stays
  client-side.
- The web live-wallet path is implemented but not yet verified end-to-end in a
  real browser wallet; the simulation mode is fully tested.
- Windows packaged `.exe` live Zama mode is verified on a real Windows
  machine (v0.2.2, 2026-12-21: mint, wrap, confidential send, agent chat,
  and live balances all passed; see `evidence/windows-live-v0.2.2.md`).
  The script distribution needs Node >= 22 on every platform.

## Security

Found a bug? See [SECURITY.md](SECURITY.md) — report privately via GitHub
Security Advisories. Rewards are paid in testnet USDCMock (mock token, no
real-money value): Critical 500,000 · High 100,000 · Medium 25,000 ·
Low 5,000 USDCMock.

## License

MIT — see [LICENSE](LICENSE).
