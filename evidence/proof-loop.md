# FHErminal proof loop evidence — BSC testnet (chain 97)

Status: **LIVE VERIFIED** — full mint → shield → decrypt → confidential
transfer → recipient decrypt → unshield loop executed on BSC testnet with
real transaction hashes below. The interactive web demo remains a labeled
local simulation; the FHErminalPolicy contract is not deployed yet and the
on-chain auditor ACL path remains NOT VERIFIED.

## Setup

- SDK: `@zama-fhe/sdk` 3.9.2, `viem` 2.58.14 (package.json + lockfile)
- Preset `bscTestnet`: chain 97, relayer https://relayer.testnet.zama.org,
  wrappers registry `0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43`
- USDCMock `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC`: decimals 6,
  symbol USDCMock, `mint(address,uint256)` permissionless (simulate OK)
- cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78`: decimals 6,
  `underlying()` = USDCMock, `rate()` = 1
- Burn wallet (public): `0x56c545758fAE45A698292828248269E206157b08`
- Recipient (public): `0xF25bb9B8895a06694A14eba77e10FF311d95DDA4`
- Keys live only in `.env.local` (gitignored, chmod 600), never printed.

## Funding

- 0.2 tBNB to the burn wallet, block 149646332:
  [0xd30b271560a54afe3aecf4ee1b091328dfe4e46e5f4621db12806d42342086ba](https://testnet.bscscan.com/tx/0xd30b271560a54afe3aecf4ee1b091328dfe4e46e5f4621db12806d42342086ba)

## Live run (2026-12-21)

| Step | Amount | Result | Tx |
|---|---|---|---|
| Mint USDCMock | 1000 | success | [0xe6721c29…9e89e](https://testnet.bscscan.com/tx/0xe6721c29f231143275d3c56c07f8c5e5f67aaf7782347e7ca2b4d8b62f39e89e) |
| Shield (wrap) | 100 | decrypted confidential 100, public 900 | [0xf6299251…285d](https://testnet.bscscan.com/tx/0xf6299251c713d70c54dcbe5a274e5e6a049b0275d2e7800c13aee02f57fa285d) |
| Confidential transfer | 37.5 | recipient decrypted 37.5 | [0xf08af63c…118b](https://testnet.bscscan.com/tx/0xf08af63c6383f5e113039f6b1a8d9bab88c9494f810f1abd868d59485575118b) |
| Unshield (unwrap) | 10 | final public 910, confidential 52.5 | [0x8747ddaf…dce](https://testnet.bscscan.com/tx/0x8747ddaf98dd35dfabf5193b798a48d5977f2d56c8d154e021edab72eeb41dce) |

Full hashes:

- mint: `0xe6721c29f231143275d3c56c07f8c5e5f67aaf7782347e7ca2b4d8b62f39e89e`
- shield: `0xf6299251c713d70c54dcbe5a274e5e6a049b0275d2e7800c13aee02f57fa285d`
- confidentialTransfer: `0xf08af63c6383f5e113039f6b1a8d9bab88c9494f810f1abd868d59485575118b`
- unshield: `0x8747ddaf98dd35dfabf5193b798a48d5977f2d56c8d154e021edab72eeb41dce`

Balance progression proves the loop end to end: public 900 / confidential
100 after shield, recipient decrypts exactly 37.5 after the confidential
transfer, and the sender ends at public 910 / confidential 52.5 after
unshielding 10 (100 − 37.5 − 10 = 52.5).

## Reproduce

```bash
node scripts/proof-loop.mjs   # needs funded burn wallet in .env.local
```

Note: the first live run did not exit on its own (relayer sockets stay
open) and was stopped manually after evidence was written; the script now
calls `process.exit(0)` at the end.

## Still NOT VERIFIED

- `contracts/FHErminalPolicy.sol` compile/deploy on BSC testnet
- Auditor ACL grant / view-only user-decrypt on-chain
- Web demo wired to the live adapter (page demo is labeled simulation)
