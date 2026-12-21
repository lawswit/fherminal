# FHErminal v0.2.4

Terminal-first confidential wallet on BNB Chain. Amounts encrypted, addresses honest. Zama FHE on BSC testnet (chain 97).

## What's new

### GuardV2 — enforced encrypted cap + daily budget
- Guard contract `0xabddf16203a39311ec209d54d23e1e2b2d856b5e` is an ERC-7984 operator. Every spend computes in ciphertext: allowed = amount <= cap AND amount <= remaining today; transfer = select(allowed, amount, 0); remaining decrements encrypted and resets daily (UTC).
- Live proof: cap 250, daily budget 70 — spend 50 ok, spend 300 over cap transfers exactly 0, spend 30 over remaining transfers 0, agent spend 20 ok, budget exhausted spend 1 transfers 0, auditor decrypts remaining. No revert, no verdict leak. Evidence: `evidence/fhe-guard-v2.md`.
- CLI: `guard cap|budget|operator|agent|spend|remaining|auditor`.

### Agent chat complete
- Every wallet feature by chat: balance, mint/faucet, shield/seal/wrap, send (address or address-book name), unseal/unwrap, guard cap/budget/operator/agent/spend/remaining/auditor, leak-check, auditor grant/view/revoke/status, ledger/history/trail, address book list/add/remove, policy, live/simulation, help. Chips and help share one source.
- Every live action returns its full tx hash, clickable to BscScan, in the receipt and the chat. Simulation receipts are labeled simulated and carry no fake hash.
- Every transaction still passes the seal check and Enter confirmation.

Verified: 68/68 tests pass.

## Downloads

| File | Bytes | sha256 |
| --- | ---: | --- |
| FHErminal.exe | 103,691,776 | `5a8ac46ac4c34935d081dc88bf28a61ee10d164553bc48ff10839460038decd9` |
| FHErminal-small.exe | 27,620,864 | `7958ecdfe5759e154fc5609126f4e86a85497a4473988e4ff13069de94e594aa` |
| fherminal-script.zip | 303,676 | `a4496ab97b47b6d7b55f7322b781b5571649aee7edb9c0c2327107dd9e55afe5` |
| fherminal-script.tar.gz | 302,066 | `9a5882e5a206180196224917fb233b52383fa69f465dc2c69d791c76d6654c38` |
| fherminal.torrent | 10,753 | `24a440a44dfbb86453c4b47ca5cbc724739b6e9eea596cc21f92e7a290718d96` |
| fherminal-linux | 136,580,288 | `c842befe97fca49f8806673a90d8af97d9c7a50cec8831d84e35f524cd9db177` |

### Which Windows build?
- `FHErminal.exe` (~99 MB) is the standard Node SEA build.
- `FHErminal-small.exe` (~26 MB) is the same binary UPX-compressed; compressed executables can trigger SmartScreen/antivirus heuristics more often.
- Live Zama mode in the packaged exe needs the Zama SDK installed beside the exe (`npm install @zama-fhe/sdk` in the exe folder); the TUI detects it automatically. Windows live mode is verified on a real Windows machine (v0.2.2).
- The script release (~296 KiB, Node.js >= 22) is the recommended path for live Zama mode.

### Torrent 🧲

```
magnet:?xt=urn:btih:afcc8cac03d3f1df9f71a79a1a346f061d9f4b09&dn=v0.2.4&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce&tr=udp%3A%2F%2Fopen.stealth.si%3A80%2Fannounce&tr=udp%3A%2F%2Ftracker.torrent.eu.org%3A451%2Fannounce&tr=udp%3A%2F%2Fexodus.desync.com%3A6969%2Fannounce&tr=udp%3A%2F%2Ftracker.dler.org%3A6969%2Fannounce&ws=https%3A%2F%2Fgithub.com%2Flawswit%2Ffherminal%2Freleases%2Fdownload%2F
```

Contains FHErminal.exe, FHErminal-small.exe, fherminal-script.zip, and fherminal-script.tar.gz, web-seeded from this release.

### macOS
Coming soon. No macOS binary yet; the script release runs on macOS with Node.js >= 22.

## Known limits (honest)
- Testnet only. Never put a mainnet key in `.env.local`.
- Amounts and confidential balances are encrypted; addresses and timing remain public.
- GuardV2 constrains spends routed through the guard (owner/agent); the owner can revoke the operator grant and spend directly — it is not a timelock on the owner.
- Web live wallet mode is NOT VERIFIED end-to-end with a real browser wallet yet.
- Binaries are unsigned; SmartScreen may warn.
