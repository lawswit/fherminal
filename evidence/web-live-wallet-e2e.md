# Web live-wallet e2e evidence — LIVE VERIFIED

Date: 2026-12-21. Headless Chromium (CDP) opened the FHErminal web demo
LIVE TESTNET tab with an injected EIP-1193 provider backed by the BSC
testnet burn wallet `0x56c545758fAE45A698292828248269E206157b08`
(key stayed in the Node harness process, never in the page). Chain 97.

| Step | Result |
|---|---|
| Connect wallet | connected 0x56c5…7b08, BSC testnet chain 97, 0.1303 tBNB |
| Mint 10 USDCMock | tx `0x1aa8d9f96d30aa42caa3a7fa682bb56b6b9cec8db8b59fadc67d66b6cd4f1f76` success block 149721599 |
| Shield 10 (approve + wrap, Zama SDK web) | approve `0xd58b43de10357baa18d5c06dcbb23c57fdcd50e152ba1ed14ce55d1364ec987f` block 149721928; wrap `0x9222ff09881faf24e5672beedf75ef440007ecee6a2d1728451eae06321a155d` block 149721940 |
| Decrypt confidential balance | decrypted in browser via Zama relayer (EIP-712 user-decrypt signature) |
| Unshield 5 | `0xf5e20708b8112502e2daf4c424afc5a4582f9ff1ffafe4e47ed7f4454f8771be` block 149722062; finalize `0xe65186a817aa628b475daf2660be0e99aa81e06939bdc12b4ad3269f9db389c8` block 149722082 |
| Decrypt again | confidential 335.50, public 10,000,438.00 |

All 5 transactions status success on BSC testnet. Screenshots:
`evidence/screenshots/web-e2e-*.png` (connected, minted, shielded,
decrypted, unshielded, final).

Honest boundary: provider was injected EIP-1193 in headless Chromium,
not a MetaMask extension UI; the page code path (connect, chain switch,
eth_sendTransaction, Zama SDK web transport, typed-data decrypt) is the
same one a browser wallet drives.
