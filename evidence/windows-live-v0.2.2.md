# Windows packaged exe — LIVE verified (v0.2.2)

Date: 2026-12-21. Manual retest on a real Windows machine with the
v0.2.2 packaged build, reported PASS with screenshots.

Observed in ZAMA BSC TESTNET LIVE mode:

- MINT OK — live tx, status success, clickable hash to testnet.bscscan.com
- WRAP OK — live tx (shield into confidential balance)
- SEND OK — live confidential send tx; ledger trail shows `wrap 10 live`
- Agent chat — `mint 10000` interpreted and executed as live faucet mint;
  feature chips visible
- Balances — adapter `ZAMA BSC TESTNET LIVE`, RPC
  `https://data-seed-prebsc-1-s1.bnbchain.org:8545`, tBNB 0.0197,
  sealed (confidential) $6.00. The BALANCES screenshot showed open
  (public) $1,010,084.00 right after a `mint 1000000` agent command
  (prior open balance $10,084.00 + 1,000,000 minted); a later on-chain
  RPC check read USDCMock public balance 10,084, tBNB 0.0196977,
  nonce 14 — so the current verified open balance is $10,084.00, and
  the screenshot figure was the transient post-mint display, not a
  formatting/concatenation bug. Balances now render with thousands
  separators, mint receipts enter the ledger trail immediately, and
  `ledger` / `history` / `trail` agent commands list/search entries.
- Guard armed, auto-lock countdown running, copy-address button in rail

Wallet address intentionally not reproduced in full here.

Conclusion: Windows packaged-binary live Zama mode is VERIFIED. The
remaining unverified path is the web live-wallet mode with a real
browser wallet.
