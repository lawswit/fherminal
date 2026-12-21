# Contract verification — BSC testnet (chain 97)

All deployed FHErminal contracts are Sourcify **exact_match**
(creation + runtime), checked via
`GET https://sourcify.dev/server/v2/contract/97/<address>`:

| Contract | Address | Sourcify matchId | verifiedAt | BscScan |
|---|---|---|---|---|
| FHErminalPolicy | `0x5f22476882b038e434a43fe44c7a75366ca3a863` | 62778404 | 2026-12-20T22:07:38Z | Exact Match verified |
| FHErminalGuardFHE | `0x5f354bf9200a386ee861dc344b0af52e101a5513` | 62781850 | 2026-12-20T22:56:42Z | Exact Match verified |
| FHErminalGuardV2 | `0xabddf16203a39311ec209d54d23e1e2b2d856b5e` | 62806688 | 2026-12-21T06:09:26Z | Exact Match verified |
| FHErminalGuardV3 (allowlist) | `0xe5f64837a2237b8a83f82da788089f2f15ad3c88` | 62806929 | 2026-12-21T06:14:12Z | Standard JSON ready, upload pending |
| FHErminalGuardV4 (allowlist fail-closed) | `0x66a9d3b359d025629701ce92323e1e5a806bc6b6` | 62807612 | 2026-12-21T06:26:40Z | Standard JSON ready, upload pending |

Compiler for all: solc 0.8.28+commit.7893614a, optimizer 200 runs, MIT.

Standard JSON inputs for BscScan verification are saved beside the
sources: `contracts/<Contract>-standard-json.json`.

Lookup: https://sourcify.dev/#/lookup/<address>
BscScan: https://testnet.bscscan.com/address/<address>#code
