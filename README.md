# FHErminal

![FHErminal](docs/img/social-preview.png)

[![Tests](https://img.shields.io/badge/tests-42%20passing-brightgreen)](test/)
[![BSC testnet](https://img.shields.io/badge/BSC%20testnet-live%20proof-f5c542)](evidence/proof-loop.md)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**[Website](https://lawswit.github.io/fherminal/) · [Docs](https://lawswit.github.io/fherminal/docs/) · [Download release](https://github.com/lawswit/fherminal/releases)**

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
plaintext mirror of the client policy core today; comparing caps on FHE
ciphertext (`euint`) is roadmap, and mirroring auditor grants into the Zama
ACL is **NOT VERIFIED** yet.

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
npm test          # 42 tests, deterministic, no network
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
test/                 42 deterministic tests (core + TUI/keystore)
web/                  Single-file interactive web demo
```

The adapter interface isolates chain configuration: the same policy,
leak-check, CLI, and TUI run against the local simulation or the live Zama
adapter.

## Roadmap

- FHE `euint` cap comparison in the policy contract (ciphertext vs cap).
- Auditor grants mirrored into the Zama ACL for real user-decrypt rights.
- Web demo wired to the live adapter with an injected wallet.
- Confidential swap/DeFi routes when a confidential DEX exists on BSC.
- Mainnet readiness review: key handling, relayer trust, RPC privacy.

## Known limits

- Auditor ACL on-chain: NOT VERIFIED (grant registry is deployed; ACL
  mirroring is not proven).
- Policy contract cap comparison is plaintext, not FHE ciphertext yet.
- Web demo is simulation, not wired to the live adapter.
- Windows runtime of the packaged launchers is not verified by the authors;
  the script distribution needs Node >= 22 on every platform.

## License

MIT — see [LICENSE](LICENSE).
