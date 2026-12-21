# FHErminal v0.2.3

Terminal-first confidential wallet on BNB Chain. Amounts encrypted, addresses honest. Zama FHE on BSC testnet (chain 97).

## What's new

### Ledger trail that keeps up
- Mint receipts enter the ledger trail immediately, like wrap/send/unwrap — no more empty trail on the receipt screen.
- Agent chat understands `ledger`, `history`, and `trail`, with an optional search word (`ledger wrap`, `ledger mint`). Entries list with clickable tx hashes; Esc back, then arrow keys + Enter in the trail open detail.
- Balances render with thousands separators (for example $10,000,908.00), and the wallet name stays on one line in the rail.

### Docs with real live screenshots
- New documentation screenshots from the real BSC testnet burn wallet after minting 10,000,000 USDCMock (10 x 1,000,000; the mock caps one mint at 1,000,000): public $10,000,908.00, confidential $55.50. First mint tx `0x699a8dfa892178d7936602273fc4a08917aa4abc6cf645100cbed968b91d0069`, last mint tx `0x08e11f879dbd6aa0e932806731343ce27a1de77066ffc229890668e587811bf2`.

### Security policy with mock-token rewards
- New `SECURITY.md`: report privately via GitHub Security Advisories. Rewards are paid in USDCMock on BSC testnet — a permissionless mock token with no real-money value, not redeemable for USD or USDC. Critical 500,000 · High 100,000 · Medium 25,000 · Low 5,000 USDCMock, tiered by demonstrated impact. Scope, out-of-scope list, and safe harbor included.

Verified: 66/66 tests pass.

## Downloads

| File | Bytes | sha256 |
| --- | ---: | --- |
| FHErminal.exe | 103,675,392 | `c0be44701d88eedf6c6bfe801dbb7a4c09ee410df9f9a36c0b7d51d3efd8016b` |
| FHErminal-small.exe | 27,096,064 | `bc56864a91eb65b5e957888fe0dad08f51470693bf19dc7b0c74058ad0b7cd95` |
| fherminal-script.zip | 300,819 | `93243a9cc8250ae173c692ccce930e6f76e9a8689d447b97291f41c692dee953` |
| fherminal-script.tar.gz | 299,188 | `9264c025c3de8dd73dca3d3ad18be4155945b9f83cf4a9b61e78b672a5ff1f56` |
| fherminal.torrent | 10,663 | `08cde0532c872ffc4020e9aa4d35e1483b3a7703f5e62ae2a6b7ce50d4c1dfe0` |
| fherminal-linux | 136,514,752 | `37a1363db18e56813edd97ad404b3e55e99a6bf7fa56bba056773af755707bb5` |

### Which Windows build?
- `FHErminal.exe` (~99 MB) is the standard Node SEA build.
- `FHErminal-small.exe` (~27 MB) is the same binary UPX-compressed; compressed executables can trigger SmartScreen/antivirus heuristics more often.
- Live Zama mode in the packaged exe needs the Zama SDK installed beside the exe (`npm install @zama-fhe/sdk` in the exe folder); the TUI detects it automatically and shows exact instructions when missing. Windows live mode is verified on a real Windows machine (v0.2.2).
- The script release (~293 KiB, Node.js >= 22) is the recommended path for live Zama mode.

### Torrent 🧲

```
magnet:?xt=urn:btih:452ccb98d0c3f8db7e14990f27ae3976be50a17d&dn=v0.2.3&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce&tr=udp%3A%2F%2Fopen.stealth.si%3A80%2Fannounce&tr=udp%3A%2F%2Ftracker.torrent.eu.org%3A451%2Fannounce&tr=udp%3A%2F%2Fexodus.desync.com%3A6969%2Fannounce&tr=udp%3A%2F%2Ftracker.dler.org%3A6969%2Fannounce&ws=https%3A%2F%2Fgithub.com%2Flawswit%2Ffherminal%2Freleases%2Fdownload%2F
```

Contains FHErminal.exe, FHErminal-small.exe, fherminal-script.zip, and fherminal-script.tar.gz, web-seeded from this release.

### macOS
Coming soon. No macOS binary yet; the script release runs on macOS with Node.js >= 22.

## Known limits (honest)
- Testnet only. Never put a mainnet key in `.env.local`.
- Amounts and confidential balances are encrypted; addresses and timing remain public.
- FHE guard verdict is advisory to the client; it does not gate ERC-7984 transfers on-chain yet.
- Web live wallet mode is NOT VERIFIED end-to-end with a real browser wallet yet.
- Binaries are unsigned; SmartScreen may warn.
