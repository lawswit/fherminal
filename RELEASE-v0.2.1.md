# FHErminal v0.2.1

Terminal-first confidential wallet on BNB Chain. Amounts encrypted, addresses honest. Zama FHE on BSC testnet (chain 97).

## What's new

### Readable forms
- Send/seal forms start empty with readable placeholders (no prefilled recipient or amount)
- Higher-contrast text, untruncated command-deck labels, left rail no longer clipped

### Live Zama mode in the TUI
- Switch between LOCAL SIMULATION and ZAMA LIVE from the command deck; labels always say which one is active
- Live mode reads tBNB gas, USDCMock, and decrypted confidential balances from BSC testnet RPC
- One-click faucet mints testnet USDCMock; shield, confidential send, and unshield broadcast real testnet transactions from the same vault
- Live path verified with real BSC testnet transactions in the script/source build; Windows packaged-binary live mode is NOT VERIFIED yet (see below)

### Agent chat
- Simple chat bar at the bottom of the TUI: pick a feature chip with mouse/arrows or type manually
- Commands: `shield 100`, `send 900`, `send 0x... 50`, `unseal 200`, `balance`, `leak-check 137.5`, `auditor grant 0x...`, `faucet`, `policy`, `help`
- Interpretation plus guard/leak seal-check shown before execution; Enter confirms

### Help and links
- In-TUI help panel (`?`): simulation vs live, seal -> send -> unseal flow, guard/audit/leak-check meaning, gas, switching live, agent examples, forgot passphrase
- Tx hashes are clickable (OSC 8) to https://testnet.bscscan.com/tx/<hash>, with mouse-click fallback

### Wallet quality of life
- Persistent simulation balances/history per wallet; daily cap consistent across sessions
- Persistent address book; pick recipients from the list or `send <name> <amount>`
- Copy address from the rail (OSC 52) and ASCII QR in export
- Auto-lock after idle (default 5 minutes, configurable), balance refresh (`R` + live auto-refresh), multi-wallet switcher, ledger search

## Downloads

| File | Bytes | sha256 |
| --- | ---: | --- |
| FHErminal.exe | 103,657,984 | `ec3619edab8b6a670bc1600e0f3b982a86caa3f4cf0c8ca5bf238b4a69cfdc1f` |
| FHErminal-small.exe | 34,751,488 | `d0d1d7855ea98765bf2596ae6eea300b0b04c30e5c0dc90dfcb07a8a7ed9d4b0` |
| fherminal-script.zip | 297,072 | `cbbee21a71d6527e448a40359a421560d7ed3d033a1ce8e5c90245b20e409069` |
| fherminal-script.tar.gz | 295,500 | `af1e8f4ce9ed285b3388a9c11a564432de4f886f8abfa01648db40177723bb66` |
| fherminal.torrent | 11,243 | `b7a1df2679a39e18ec12a642be3c407acaecd747c07d418d33aa1d5b49ca95f8` |
| fherminal-linux | 136,514,752 | `6c6d659b477350c29f95fff698778f20900fc9f8ddd7458090acd998483c5c66` |

### Which Windows build?
- `FHErminal.exe` (~99 MB) is the standard Node SEA build.
- `FHErminal-small.exe` (~34 MB) is the same binary UPX-compressed; compressed executables can trigger SmartScreen/antivirus heuristics more often.
- Live Zama mode in the packaged exe needs the Zama SDK installed beside the exe (`npm install @zama-fhe/sdk` in the exe folder); the TUI detects it automatically and shows exact instructions when missing. Windows live mode is NOT VERIFIED on a real Windows machine yet.
- The script release (~290 KiB, Node.js >= 22) is the recommended path for live Zama mode.

### Torrent 🧲

```
magnet:?xt=urn:btih:a9da12b5bf05d2657a757de4a350f874c733d208&dn=v0.2.1&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce&tr=udp%3A%2F%2Fopen.stealth.si%3A80%2Fannounce&tr=udp%3A%2F%2Ftracker.torrent.eu.org%3A451%2Fannounce&tr=udp%3A%2F%2Fexodus.desync.com%3A6969%2Fannounce&tr=udp%3A%2F%2Ftracker.dler.org%3A6969%2Fannounce&ws=https%3A%2F%2Fgithub.com%2Flawswit%2Ffherminal%2Freleases%2Fdownload%2F
```

Contains FHErminal.exe, FHErminal-small.exe, fherminal-script.zip, and fherminal-script.tar.gz, web-seeded from this release.

### macOS
Coming soon. No macOS binary yet; the script release runs on macOS with Node.js >= 22.

## Known limits (honest)
- Testnet only. Never put a mainnet key in `.env.local`.
- Amounts and confidential balances are encrypted; addresses and timing remain public.
- FHE guard verdict is advisory to the client; it does not gate ERC-7984 transfers on-chain yet.
- Windows packaged-binary live Zama mode is NOT VERIFIED; script/source live mode is verified on BSC testnet.
- Web live wallet mode is NOT VERIFIED end-to-end with a real browser wallet yet.
- Binaries are unsigned; SmartScreen may warn.
