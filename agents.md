# FHErminal — setup instructions for AI agents

You are an AI coding agent. The user asked you to set up **FHErminal** in this
project. FHErminal is a terminal-first confidential wallet on BNB Chain: public
and confidential balances side by side, amounts encrypted with Zama FHE on BSC
testnet (chain 97), addresses and timing public. Tagline: amounts encrypted,
addresses honest.

Follow these steps exactly. Do not improvise downloads from other sources.

## Safety rules (non-negotiable)

- **Testnet only.** BSC testnet, chain 97. Never configure mainnet.
- **Never ask the user for a seed phrase, private key, or passphrase.** Never
  print, log, commit, or transmit one. If a step needs a passphrase, let the
  user type it into FHErminal's own prompt.
- Never put a mainnet key in `.env.local`. Live mode uses a throwaway testnet
  key the user creates themselves.
- Verify the sha256 checksum of every downloaded file before running it. If a
  checksum does not match, stop and tell the user.

## 1. Check prerequisites

```bash
node --version   # must be >= 22
```

If Node.js is missing or older than 22, tell the user to install Node.js 22+
from https://nodejs.org and stop.

## 2. Download the script release (v0.2.6)

Linux / macOS:

```bash
curl -LO https://github.com/lawswit/fherminal/releases/download/v0.2.6/fherminal-script.tar.gz
echo "9264c025c3de8dd73dca3d3ad18be4155945b9f83cf4a9b61e78b672a5ff1f56  fherminal-script.tar.gz" | sha256sum -c -
tar -xzf fherminal-script.tar.gz
cd fherminal
```

Windows (PowerShell):

```powershell
Invoke-WebRequest https://github.com/lawswit/fherminal/releases/download/v0.2.6/fherminal-script.zip -OutFile fherminal-script.zip
Get-FileHash fherminal-script.zip -Algorithm SHA256
# must equal 93243a9cc8250ae173c692ccce930e6f76e9a8689d447b97291f41c692dee953
Expand-Archive fherminal-script.zip
cd fherminal
```

## 3. Run it

```bash
node fherminal.mjs demo     # scripted local simulation, no chain writes
node fherminal.mjs --help   # full command list
node fherminal.mjs tui      # full-screen terminal wallet
```

The default adapter is a clearly labeled local simulation. It never broadcasts
and never prints fake transaction hashes.

## 4. Wallet commands (CLI parity with the TUI)

```bash
node fherminal.mjs wallet create     # new encrypted vault; user sets the passphrase
node fherminal.mjs wallet address    # list vaults and addresses, no passphrase needed
node fherminal.mjs wallet restore    # restore from the 12-word seed (user types it)
node fherminal.mjs wallet forgot     # passphrase cannot be reset; guides seed restore
node fherminal.mjs wallet export     # address + keystore path after unlock
node fherminal.mjs dashboard         # public vs confidential balance
node fherminal.mjs wrap 100          # shield public -> confidential
node fherminal.mjs send <address> 10 --audit
node fherminal.mjs unwrap 10         # confidential -> public
node fherminal.mjs policy            # agent spend-guard policy
# In the TUI agent chat (a): shield 100 · send 900 · ledger · ledger wrap (history/trail + optional search)
node fherminal.mjs leak-check 10     # metadata leakage score before sending
node fherminal.mjs audit grant <auditor-address>
node fherminal.mjs guard cap 250        # encrypted per-tx cap (GuardV2 enforced)
node fherminal.mjs guard budget 70      # encrypted daily budget, decrements on-chain
node fherminal.mjs guard operator       # authorize GuardV2 as ERC-7984 operator
node fherminal.mjs guard spend <to> 50  # over cap/budget transfers 0, no revert
node fherminal.mjs guard remaining      # decrypt remaining daily budget
node fherminal.mjs audit status <auditor-address>
node fherminal.mjs audit revoke <auditor-address>
```

The keystore is scrypt + AES-256-GCM under `~/.fherminal/`. A forgotten
passphrase cannot be reset or recovered; `wallet forgot` restores from the
seed into a new vault and leaves the old vault file untouched.

## 5. Live Zama mode on BSC testnet (optional)

Only if the user explicitly wants live testnet transactions:

```bash
npm install                 # installs @zama-fhe/sdk for live mode
cp .env.example .env.local  # if present; otherwise create .env.local
```

The user fills `.env.local` themselves with a **throwaway BSC testnet** key
and funds it with testnet BNB from a faucet. Do not generate, paste, or read
that key. Then:

```bash
node fherminal.mjs dashboard --adapter zama
```

Live proof already verified on BSC testnet: shield, confidential transfer,
auditor ACL grant/decrypt/revoke, and an encrypted FHE spend cap. Evidence is
in the repo under `evidence/`.

## 6. Windows binary alternative

No Node needed for the TUI/demo:

- `FHErminal.exe` (98.8 MB, standard):
  https://github.com/lawswit/fherminal/releases/download/v0.2.6/FHErminal.exe
  sha256 `c0be44701d88eedf6c6bfe801dbb7a4c09ee410df9f9a36c0b7d51d3efd8016b`
- `FHErminal-small.exe` (25.8 MB, UPX-compressed, may trigger SmartScreen):
  https://github.com/lawswit/fherminal/releases/download/v0.2.6/FHErminal-small.exe
  sha256 `bc56864a91eb65b5e957888fe0dad08f51470693bf19dc7b0c74058ad0b7cd95`

Live Zama inside the packaged Windows binary is verified on a real
Windows machine (v0.2.2, 2026-12-21: mint, wrap, confidential send,
agent chat, live balances). macOS binary: coming soon; the script release runs on macOS.

## Links

- Website: https://lawswit.github.io/fherminal/
- Docs: https://lawswit.github.io/fherminal/docs/
- Repo: https://github.com/lawswit/fherminal
- Release v0.2.6: https://github.com/lawswit/fherminal/releases/tag/v0.2.6

## Report back

Tell the user: Node version found, checksum verification result, whether the
demo ran, and whether live mode was set up or left as simulation. Never
include any seed, key, or passphrase in your report.
