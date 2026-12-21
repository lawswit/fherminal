# FHErminal v0.2.5

Terminal-first confidential wallet on BNB Chain. Amounts encrypted, addresses honest. Zama FHE on BSC testnet (chain 97).

## What's new
- GuardV4 fail-closed recipient allowlist + alias-safe auditor revoke; GuardV3 allowlist select-to-zero, agent expiry, auditor revoke live.
- All five deployed contracts Sourcify exact_match and BscScan Exact Match verified: Policy, GuardFHE, GuardV2, GuardV3, GuardV4.
- Tx hash click fix: OSC8 survives wrap/trunc; receipt, agent chat, and ledger hashes clickable to BscScan.
- Live Zama transaction feed on the website with security signals (reverted, operator/auditor grants, large mint/approve, new contract, burst), 8 per page, pagination 1-10. Hash + method only.
- Brand kit in docs/brandkit/ and docs/BRANDKIT.md. Contact Private – Submit via Security and Quality links to GitHub Security; private vulnerability reporting enabled.
- Web live-wallet e2e verified: connect chain 97, mint, shield, decrypt, unshield, finalize.
- Reverted transactions are no longer reported as success; agent ledger crash fixed.

Verified: 72/72 tests pass.

## Downloads

| File | Bytes | sha256 |
| --- | ---: | --- |
| FHErminal.exe | 103,694,848 | `8555fac8eb7422e96a88026b2ccbe9119b24bb9273ea27e09cb7748f1e14864b` |
| FHErminal-small.exe | 27,098,624 | `9c3c57f85f4f921016e4d872aceb17bb4ce65807a1f5ca53349450ce49741350` |
| fherminal-script.zip | 304,269 | `6d1555378fe7e254404f8a08562c78fa98afbb2517930b83af254bac5970fb6d` |
| fherminal-script.tar.gz | 302,696 | `43fd42c22fc72fe3d9aaa2645d5b6a940ac188d36f364fd57dcf126b04b8d649` |
| fherminal.torrent | 10,663 | `6a2a95e0b69b250740f3013eb775325522d3c4dbc241ed4aca2f53063f13ae3a` |
| fherminal-linux | 136,580,288 | `10ed106242641222f3655dc6aec4feb82c6bba4f071263b16b036c0dde337538` |

### Torrent
magnet:?xt=urn:btih:547e54cd94c7cfacc692dc6530c7dc58fe096dea&dn=v0.2.5&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337%2Fannounce&tr=udp%3A%2F%2Fopen.stealth.si%3A80%2Fannounce&tr=udp%3A%2F%2Ftracker.torrent.eu.org%3A451%2Fannounce&tr=udp%3A%2F%2Fexodus.desync.com%3A6969%2Fannounce&tr=udp%3A%2F%2Ftracker.dler.org%3A6969%2Fannounce&ws=https%3A%2F%2Fgithub.com%2Flawswit%2Ffherminal%2Freleases%2Fdownload%2F

Contains FHErminal.exe, FHErminal-small.exe, fherminal-script.zip, fherminal-script.tar.gz, web-seeded from this release.

## Known limits (honest)
- Testnet only. Amounts/balances encrypted; addresses and timing public.
- Guard constrains spends routed through it; owner can revoke operator and spend directly.
- Binaries unsigned; SmartScreen may warn. macOS binary coming soon; script runs on macOS Node >=22.
