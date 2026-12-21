# Contributing to FHErminal

FHErminal is open for contributions. Anyone may fork the repository, commit
to their own fork or branch, and open a pull request. Only the repository
owner merges (pulls) changes into `main` — direct pushes to `main` are not
accepted, and every change lands through a reviewed pull request.

## How to contribute

1. Fork `lawswit/fherminal` and clone your fork.
2. Create a topic branch: `git checkout -b fix/short-description`.
3. Make your change. Keep it focused: one fix or feature per pull request.
4. Run the full test suite and make sure it passes:

   ```sh
   npm install
   npm test
   ```

5. Push your branch to your fork and open a pull request against `main`.
6. Describe what changed, why, and how you verified it (test output, tx
   hashes for on-chain claims, screenshots for UI changes).

## Review and merge rules

- **Owner-only merge.** Only the repository owner can merge a pull request
  into `main`. Contributors cannot merge their own pull requests.
- **Branch protection on `main`:** pull requests are required, at least one
  approving review from the owner / code owners is required, status checks
  (CI) must pass, force pushes and branch deletion are blocked, and the
  branch must be up to date before merging.
- **CODEOWNERS:** paths listed in [`.github/CODEOWNERS`](.github/CODEOWNERS)
  require review from the listed owner before merge.
- **CI:** the test suite runs on every pull request. A red CI blocks merge.
- **Security review:** changes touching key handling, the keystore, signing,
  update/download code, contracts, or network endpoints get an extra
  security-focused review. Never commit secrets, seed phrases, private keys,
  `.env.local`, or keystores — pull requests containing them are closed.
- **Honest claims only:** label simulation vs live clearly, never fabricate
  tx hashes, tests, or integrations. On-chain claims need real BSC testnet
  evidence; contract changes need Sourcify + BscScan verification.
- **Scope:** testnet only. No mainnet spends, no third-party funds, no
  changes that weaken the privacy boundary without an explicit design note.

## Reporting bugs and vulnerabilities

- Ordinary bugs: open a GitHub issue with steps to reproduce.
- Security vulnerabilities: report privately via GitHub Security Advisories
  (see [SECURITY.md](SECURITY.md)) — do not open a public issue first.

## Code style

- Plain Node.js >= 22, ES modules, no build step for source runs.
- English everywhere in code, docs, and UI.
- Tests live in `test/` (`node --test`); add a regression test for every fix.

By contributing you agree your contribution is licensed under the MIT
license (see [LICENSE](LICENSE)).
