# FHErminal v0.2.0

Terminal-first confidential wallet on BNB Chain. Amounts encrypted, addresses honest. Zama FHE on BSC testnet (chain 97).

## What's new

### TUI
- Mouse support: click buttons, palette items, form fields; hover syncs the same focus
- Arrow-key navigation with colored focus blocks (phosphor / amber / magenta), Enter to activate, wrap-around
- Forgot passphrase flow on the unlock screen: passphrase cannot be reset, restore from the 12-word seed, old vault untouched
- Copy seed button on the backup screen (OSC 52 clipboard, with clipboard warning)
- Export wallet: address, keystore path, seed only after passphrase confirmation
- ASCII FHErminal animation on successful unseal; `q` opens an Exit FHErminal? y/n confirmation
- Tidier main screen, in-TUI animations (balance count-up, sealed scramble, guard pulse), ASCII-safe sealed handles

### CLI wallet parity
- `wallet create`, `wallet restore`, `wallet forgot`, `wallet export`, `wallet address` using the same encrypted keystore as the TUI
- `audit grant`, `audit revoke`, `audit status`, `audit view`

### Auditor ACL — live verified on BSC testnet
- Decrypt before grant fails; grant tx `0x89bf506160043e6e661c6580997e017641c70bf6dbfc753bc7fc24e12de364e8`
- Auditor decrypted the owner's confidential balance: 54.5, matching the owner
- Auditor attempt to move owner funds failed, even after funding the auditor with gas; owner balance unchanged
- Revoke tx `0xadfd41c7693c7e994a6218e27cd3394ee896e156057ba75c4a26e0e4862950ba`; decrypt after revoke fails again

### FHE guard — live verified on BSC testnet
- Contract `0x5f354bf9200a386ee861dc344b0af52e101a5513`, encrypted `euint64` cap of 250
- checkSpend(50) verdict decrypted `true`; checkSpend(300) verdict `false`
- Sourcify exact match (creation + runtime)

### Web
- Live testnet wallet mode in the demo (connect wallet, mint, shield, decrypt, unshield), labeled NOT VERIFIED until tested end-to-end with a real browser wallet
- Download tabs: Linux | MacOS Coming Soon | Windows | Torrent 🧲

## Downloads

| File | Size | sha256 |
| --- | ---: | --- |
| FHErminal.exe | 103,621,120 | `2362b2ccc72757078340769f6147c2a430edb000d8b08d8ff63135350cceb53c` |
| FHErminal-small.exe | 27,083,776 | `9b0a1c85feafa9982b57ae035055275cf948dc8bd0ce1e7338c7d04c7d398f17` |
| fherminal-script.zip | 288,790 | `4152ea16b24453d8904a7713068b4a591adb99123a40bc1dc6e9ad7ad829231a` |
| fherminal-script.tar.gz | 287,396 | `042bd7ab99c18a0cd99b4f5f46fe1b54ad40afcc220e7478f62a0bab547a0b1a` |
| fherminal.torrent | 21 KB | `a47e0b0bb62fcd7e63e035d37df97914f9cefeff1d63e1cb75d37dcb49785e22` |
| fherminal-linux | 131 MB | `89dc6891933e6bcbebc71d77e2b3ff953cd0f56159c7b1ac06aa98eeb74c1338` |

### Which Windows build?
- `FHErminal.exe` (98.8 MB) is the standard Node SEA build.
- `FHErminal-small.exe` (25.8 MB) is the same binary UPX-compressed. It is functionally identical, but compressed executables can trigger SmartScreen or antivirus heuristics more often. If your scanner complains, use the standard build or the script release.
- The script release (~282 KiB) needs Node.js ≥ 22 and is the recommended path for live Zama mode.

### Torrent 🧲

```
magnet:?xt=urn:btih:9eb77496961966d01c263c571b29032be43cf2ab&dn=v0.2.0&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce&tr=udp%3A%2F%2Fopen.stealth.si%3A80%2Fannounce&tr=udp%3A%2F%2Ftracker.torrent.eu.org%3A451%2Fannounce&tr=udp%3A%2F%2Fexodus.desync.com%3A6969%2Fannounce&tr=udp%3A%2F%2Ftracker.dler.org%3A6969%2Fannounce&ws=https%3A%2F%2Fgithub.com%2Flawswit%2Ffherminal%2Freleases%2Fdownload%2F
```

The torrent contains FHErminal.exe, FHErminal-small.exe, fherminal-script.zip, and fherminal-script.tar.gz, web-seeded from this release.

### macOS
Coming soon. No macOS binary yet; the script release runs on macOS with Node.js ≥ 22.

## Known limits (honest)
- Testnet only. Never put a mainnet key in `.env.local`.
- Amounts and confidential balances are encrypted; addresses and timing remain public.
- FHE guard verdict is advisory to the client; it does not gate ERC-7984 transfers on-chain yet. Daily cap and allowlist are still a plaintext mirror.
- Live Zama inside the packaged binary is NOT VERIFIED (wasm assets); use the script release or source for live mode.
- Web live wallet mode is NOT VERIFIED end-to-end with a real browser wallet yet.
- Windows runtime retest of this build is still pending.
- Binaries are unsigned; SmartScreen may warn.
