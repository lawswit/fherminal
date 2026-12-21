# FHErminal v0.2.2

Terminal-first confidential wallet on BNB Chain. Amounts encrypted, addresses honest. Zama FHE on BSC testnet (chain 97).

## What's fixed

### RPC fallback for LIVE mode
- The old default BSC testnet RPC (`data-seed-prebsc-1-s1.binance.org`) failed on Windows with a raw viem "HTTP request failed" dump. The default is now the current official host `data-seed-prebsc-1-s1.bnbchain.org`.
- Live connect probes endpoints in order — four official bnbchain.org seeds, then publicnode and drpc — verifying `eth_chainId` = 97 and `eth_blockNumber`, and uses the first that answers. The UI shows which endpoint ended up used, including when a fallback kicked in.
- Read-only balance reads may fall through to the next endpoint. State-changing sends are never auto-retried on another endpoint: a lost response could mean the transaction already broadcast, and retrying could duplicate it.
- A custom RPC in Settings is tried first; if it fails, FHErminal falls back to the built-in public endpoints instead of dead-ending. Custom URLs are displayed as origin only, so an API key in the path/query never leaks into screenshots or logs.

### Human-readable network errors
- Network failures now read like a sentence — which endpoint failed, why (timeout, unreachable, wrong chain), and what to try next — instead of a raw request body / calldata / viem docs dump.

### Adapter synonyms in Settings
- Typing `LIVE` in the Settings adapter field no longer errors. `live`/`zama` both select ZAMA LIVE; `local`/`simulation`/`sim` select LOCAL SIMULATION.

Verified: 64/64 tests pass, including new network tests (fallback order, adapter synonyms, error formatting) and a PTY live-connect run through the fallback chain.

## Downloads

| File | Bytes | sha256 |
| --- | ---: | --- |
| FHErminal.exe | 103,673,856 | `b6e81ba23ce951acfa39541a055a762b687b9ee590546829707ba8d80fb1abfa` |
| FHErminal-small.exe | 27,095,040 | `c04cddfebb8bae841e8922e2a61cad1e661686681a6e4858bf4e62dca7a18092` |
| fherminal-script.zip | 300,559 | `005c6dd90cab4dfb3846967d180a5e7eda515a85539ea6578156bba55c19d261` |
| fherminal-script.tar.gz | 298,953 | `dc366a16611228bdaaea6474c288529ea40fa4e90f80f8ff1c2d6ff81b9eaf9f` |
| fherminal.torrent | 10,663 | `c24163aeaef1d834a273c8881f6c2662a66762cc724a1d619a4a42d94910efd9` |
| fherminal-linux | 136,514,752 | `5095a3c848d15e0c869bcc693d5b142263a3c012fba78b558ed8131c42833f80` |

### Which Windows build?
- `FHErminal.exe` (~99 MB) is the standard Node SEA build.
- `FHErminal-small.exe` (~27 MB) is the same binary UPX-compressed; compressed executables can trigger SmartScreen/antivirus heuristics more often.
- Live Zama mode in the packaged exe needs the Zama SDK installed beside the exe (`npm install @zama-fhe/sdk` in the exe folder); the TUI detects it automatically and shows exact instructions when missing. Windows live mode is NOT VERIFIED on a real Windows machine yet.
- The script release (~293 KiB, Node.js >= 22) is the recommended path for live Zama mode.

### Torrent 🧲

```
magnet:?xt=urn:btih:4d30de6f5040b43418aa1011003f9ea94c3ea232&dn=v0.2.2&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce&tr=udp%3A%2F%2Fopen.stealth.si%3A80%2Fannounce&tr=udp%3A%2F%2Ftracker.torrent.eu.org%3A451%2Fannounce&tr=udp%3A%2F%2Fexodus.desync.com%3A6969%2Fannounce&tr=udp%3A%2F%2Ftracker.dler.org%3A6969%2Fannounce&ws=https%3A%2F%2Fgithub.com%2Flawswit%2Ffherminal%2Freleases%2Fdownload%2F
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
