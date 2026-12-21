# FHErminal

![FHErminal](docs/img/social-preview.png)

[![Tests](https://img.shields.io/badge/tests-88%20passing-brightgreen)](test/)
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
| **Mainnet readiness** | Clean tested documented production path: adapter isolation (chain/token/guard config in one place), scrypt+AES-256-GCM keystore, deterministic test suite, all five contracts BscScan + Sourcify exact-match verified, GuardV4 allowlist/agent expiry/auditor revoke live, web live-wallet e2e verified, SECURITY.md; remaining gap (macOS binary, skipped by decision; script runs on macOS) listed under Known limits, not hidden | [`SECURITY.md`](SECURITY.md), `npm test` |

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
npm test          # 85 tests, deterministic, no network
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
settings                  RPC / network settings (TUI: theme, refresh, lock, RPC test, export/import)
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
test/                 72 deterministic tests (core + TUI/keystore)
web/                  Single-file interactive web demo
```

The adapter interface isolates chain configuration: the same policy,
leak-check, CLI, and TUI run against the local simulation or the live Zama
adapter.

## Agent chat — every wallet feature, one line

Press `a` in the TUI. Chips and help come from one source (`AGENT_EXAMPLES`),
every transaction still passes the seal check and Enter confirmation, and
every live action returns its full tx hash, clickable to BscScan, in the
receipt and the chat. Simulation receipts say simulated and carry no fake hash.

```
balance                 mint 100            faucet 100
shield 100              seal 100            send 0x… 50
send alice 50           unseal 200          unwrap 200
guard cap 250           guard budget 70     guard operator 1
guard agent 0x…         guard spend 0x… 50  guard remaining
guard auditor 0x…       leak-check 137.5
auditor grant 0x…       auditor view 0x…    auditor revoke 0x…
auditor status 0x…      ledger              history wrap
book                    book add alice 0x…  book remove alice
policy                  live                simulation          help
```

GuardV2 (`0xabddf16203a39311ec209d54d23e1e2b2d856b5e`) enforces the encrypted
cap and daily budget on-chain: overspend or an exhausted budget transfers
exactly 0, with no revert leaking the verdict. Evidence:
[`evidence/fhe-guard-v2.md`](evidence/fhe-guard-v2.md).

## Download v0.2.8

| File | Bytes | sha256 |
| --- | ---: | --- |
| FHErminal.exe | 103,741,440 | `83dcd6b20cffb9b6cd1bc90c56f345bd2c9bf6a9b2726bf0b2234fc7537faab7` |
| FHErminal-small.exe | 27,107,840 | `026c7f82c3cc9e3ac8a9fe648121eb3207e81ac467717eb6667ea4d9adc982cf` |
| fherminal-script.zip | 313,398 | `234357d7e91daee7363637ed905e2fa223908194e245b61d7941cccf5d80fe11` |
| fherminal-script.tar.gz | 311,842 | `cc9eb08bb698ce343df25bb2e37548f5ff1126cc0bef59bf7375e0b44f5ee3a4` |
| fherminal.torrent | 10,663 | `51e4b84d83e72c2d551d69f5799c4f6f94a9a5068e88edf9d0db5f752a462afb` |

Release: https://github.com/lawswit/fherminal/releases/tag/v0.2.8 ·
Torrent magnet and webseed: [TORRENT.md](TORRENT.md). macOS binary is
coming soon; the script release runs on macOS with Node.js >= 22.

## Roadmap

### Done

- [x] Terminal UI vault with encrypted keystore (scrypt + AES-256-GCM)
- [x] Dual public / confidential balances side by side
- [x] Zama FHE shield, confidential send, and unshield live on BSC testnet
- [x] Policy guard: per-transaction cap, daily cap, audit threshold
- [x] Metadata leak-check before broadcasting a confidential send
- [x] Auditor ACL on-chain: grant, auditor decrypt, cannot spend, revoke
- [x] FHE guard contract with encrypted `euint64` cap comparison
- [x] GuardV3 allowlist recipient on-chain select-to-zero + agent expiry + auditor revoke (handle rotation) live — `evidence/fhe-guard-v3.md`; GuardV2 Sourcify exact_match matchId 62806688
- [x] GuardV2 ENFORCED encrypted cap + daily budget decrement on-chain (operator path, overspend/budget-exhausted transfers 0, agent spend path, auditor view) — `evidence/fhe-guard-v2.md`
- [x] Web demo with labeled simulation and live testnet wallet mode
- [x] Documentation site with step-by-step screenshots
- [x] Windows `.exe` and lightweight script release downloads
- [x] TUI mouse support, arrow-key focus blocks, forgot passphrase, export wallet
- [x] Contracts verified on Sourcify (exact match)
- [x] CLI wallet parity with the TUI (create, restore, forgot, export)
- [x] Smaller Windows `.exe` (`FHErminal-small.exe`, 27,107,840 bytes
  UPX-packed, alongside the standard 103,741,440-byte build in v0.2.8)
- [x] Torrent download with magnet link and webseed (v0.2.8)
- [x] Live Zama mode in the TUI (BSC testnet balances, faucet, shield/send/unshield)
- [x] Agent chat complete in v0.2.8: balance, mint/faucet, seal/wrap, send, unseal/unwrap, guard cap/budget/operator/agent/spend/remaining/auditor, leak-check, ledger/history, address book, live/simulation, policy, help — full clickable tx hash for every live action, no fake hash in simulation
- [x] In-TUI help panel, clickable tx hashes to testnet.bscscan.com
- [x] Persistent simulation state, address book, copy address, QR export
- [x] Auto-lock, balance refresh, multi-wallet switcher, ledger search (trail updates immediately on receipt, mint included; balances use thousands separators)
- [x] BSC testnet RPC fallback chain with human-readable network errors (v0.2.2)
- [x] Windows packaged `.exe` live Zama mode verified on a real Windows machine (v0.2.2 PASS: mint, wrap, confidential send, agent chat, live balances)

- [x] GuardV4 fail-closed allowlist + alias-safe auditor revoke; all five deployed contracts Sourcify exact_match and BscScan Exact Match verified
- [x] Live Zama transaction feed with security signals (reverted, operator/auditor grants, large mint/approve, new contract, burst), 8 per page, pagination 1-10
- [x] Brand kit in `docs/brandkit/` and `docs/BRANDKIT.md`; Contact Private links to GitHub Security
- [x] Web live-wallet e2e verified (connect chain 97, mint, shield, decrypt, unshield, finalize) — `evidence/web-live-wallet-e2e.md`
- [x] Tx hash click fix (OSC8 wrap/trunc, chat/ledger/receipt clickable)
- [x] Auto-update (v0.2.8): press `z` in navigate to check GitHub releases; a newer build downloads automatically with a percentage, SHA-256 is verified against the digest GitHub publishes, the downloaded build must report the exact embedded version (`--version`), the running executable is replaced in place (old renamed aside, rollback on failure), then FHErminal restarts into the new version. No checksum/version match = nothing installs, no update loop

- [x] Live Zama feed timestamps (local time from block timestamp) + modern terminal pagination `[1] [2] … [10]` with prev/next
- [x] Winter loading progress per action (`* winter unseal 200 ..... 40%`, staged 1/20/40/70/100 synced to the real process, never past 69% before receipt)
- [x] Universal back: Esc, left arrow at the left edge, or clicking the visible `[ ← Back ]` button on every screen/deck

### Planned

- [ ] macOS binary
- [ ] Mainnet readiness review: key handling, relayer trust, RPC privacy
- [ ] Recipient allowlist enforcement
- [ ] Hardware wallet support
- [ ] Mobile companion
- [ ] Demo video and public submission thread
- [ ] Chrome extension wallet: browser-extension companion with the same
  dual public/confidential balances, guard caps, leak-check, and auditor
  selective disclosure; keys stay in the extension vault, dApps request
  confidential sends through a provider API
- [ ] Web wallet: full browser wallet (beyond today's live demo mode) with
  vault create/restore, shield/send/unshield, guard + allowlist management,
  auditor grants, and agent commands — same honest privacy boundary:
  amounts encrypted, addresses public

## Known limits

- GuardV2 enforces encrypted cap + daily budget for spends routed through
  the guard (owner/agent). The owner can revoke the operator grant and spend
  directly with their own keys — it constrains agents/operators, it is not
  a timelock on the owner. Allowlist and audit-above threshold remain client
  policy + plaintext policy-contract mirror.
- Auditor ACL delegation covers balance decryption; history disclosure stays
  client-side.
- The web live-wallet path is LIVE VERIFIED end-to-end in Chromium with an
  injected EIP-1193 provider (connect chain 97, mint, shield, decrypt,
  unshield — 5 real BSC testnet txs; see `evidence/web-live-wallet-e2e.md`).
  A MetaMask extension UI itself was not driven.
- Windows packaged `.exe` live Zama mode is verified on a real Windows
  machine (v0.2.2, 2026-12-21: mint, wrap, confidential send, agent chat,
  and live balances all passed; see `evidence/windows-live-v0.2.2.md`).
  The script distribution needs Node >= 22 on every platform.

## Contributing

Anyone may fork this repository, commit to their own fork or branch, and
open a pull request. Only the repository owner merges (pulls) changes into
`main`: branch protection requires a pull request, owner/CODEOWNERS review,
and green CI before merge; direct pushes and force pushes to `main` are
blocked. Full rules, security review, and code style: see
[CONTRIBUTING.md](CONTRIBUTING.md) and [`.github/CODEOWNERS`](.github/CODEOWNERS).

## Security

Found a bug? See [SECURITY.md](SECURITY.md) — report privately via GitHub
Security Advisories. Rewards are paid in testnet USDCMock (mock token, no
real-money value): Critical 500,000 · High 100,000 · Medium 25,000 ·
Low 5,000 USDCMock.

## License

MIT — see [LICENSE](LICENSE).

## Contact

**[Contact Private – Submit via Security and Quality](https://github.com/lawswit/fherminal/security)**

GitHub is the public publication channel for Security and Quality information and documentation. Do not publish personal or secret contact information.
