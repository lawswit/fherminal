# Contract verification — BSC testnet (chain 97)

All FHErminal contracts are Sourcify **exact_match** (creation + runtime),
checked via `GET https://sourcify.dev/server/v2/contract/97/<address>`:

| Contract | Address | matchId | verifiedAt |
|---|---|---|---|
| FHErminalPolicy | `0x5f22476882b038e434a43fe44c7a75366ca3a863` | 62778404 | 2026-12-20T22:07:38Z |
| FHErminalGuardFHE | `0x5f354bf9200a386ee861dc344b0af52e101a5513` | 62781850 | 2026-12-20T22:56:42Z |
| FHErminalGuardV2 | `0xabddf16203a39311ec209d54d23e1e2b2d856b5e` | 62806688 | 2026-12-21T06:09:26Z |
| FHErminalGuardV3 (allowlist) | `0xe5f64837a2237b8a83f82da788089f2f15ad3c88` | 62806929 | 2026-12-21T06:14:12Z |

Lookup: https://sourcify.dev/#/lookup/<address>
BscScan: Sourcify forwards verified sources to BscScan; BscScan-side
confirmation is NOT VERIFIED from the build VM (anti-bot/connection
failure on direct fetch). Check
https://testnet.bscscan.com/address/0xe5f64837a2237b8a83f82da788089f2f15ad3c88#code
| FHErminalGuardV4 (allowlist fail-closed) | `0x66a9d3b359d025629701ce92323e1e5a806bc6b6` | 62807612 | exact_match |
