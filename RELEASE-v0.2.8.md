# FHErminal v0.2.8

Terminal-first confidential wallet on BNB Chain testnet with Zama FHE. Amounts encrypted, addresses honest.

## What's new
- Live Zama transaction feed: local timestamp per transaction (from the block timestamp) and modern terminal pagination `[1] [2] … [10]` with prev/next
- Winter loading progress per action: `* winter unseal 200 ..... 40%` — staged 1/20/40/70/100 synced to the real process (never past 69% before the receipt arrives), snow/spark animation in the cipher deck and footer
- Universal back: Esc, left arrow at the left edge, or clicking the visible `[ ← Back ]` button on every screen and deck
- Auto-update hardening: downloaded build must report the exact embedded version (`--version`) before install, the running executable is replaced in place (old renamed aside, rollback on failure), versioned download filenames with verified-cache reuse — no update loop
- 88/88 tests pass

## Assets (SHA-256)
- FHErminal.exe 103,741,440 `83dcd6b20cffb9b6cd1bc90c56f345bd2c9bf6a9b2726bf0b2234fc7537faab7`
- FHErminal-small.exe 27,107,840 `026c7f82c3cc9e3ac8a9fe648121eb3207e81ac467717eb6667ea4d9adc982cf`
- fherminal-script.zip 313,398 `234357d7e91daee7363637ed905e2fa223908194e245b61d7941cccf5d80fe11`
- fherminal-script.tar.gz 311,842 `cc9eb08bb698ce343df25bb2e37548f5ff1126cc0bef59bf7375e0b44f5ee3a4`
- fherminal.torrent 10,663 `51e4b84d83e72c2d551d69f5799c4f6f94a9a5068e88edf9d0db5f752a462afb`
- fherminal-linux 136,645,824 `1801cfd53d196b9e7126f0ebf04ca659174364a4f9f0245551534b0174c4aa02` (not uploaded, browser size limit; Linux uses script tar.gz)

Magnet: magnet:?xt=urn:btih:d951c8d61e6ab882ae458c3d435d61f8d3b38fde&dn=v0.2.8&ws=https%3A%2F%2Fgithub.com%2Flawswit%2Ffherminal%2Freleases%2Fdownload%2F
