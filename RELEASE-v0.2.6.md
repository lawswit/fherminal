# FHErminal v0.2.6

- Auto-update: press `z` in navigate to check GitHub for the latest release.
  A newer build downloads automatically with a percentage shown, its SHA-256
  is verified against the digest GitHub publishes for the asset, then
  FHErminal shows "Restart FHErminal to see the new FHErminal you just
  downloaded" and restarts into the new version automatically. Missing or
  mismatched checksum = download deleted, nothing installs.
- Agent chat fix: input column always visible, chat auto-scrolls to the
  newest message, chips window follows the selected chip.
- Roadmap: Chrome extension wallet and full web wallet planned.
- Open contributing: anyone may fork/commit/PR; only the owner merges into
  main (branch protection, CODEOWNERS review, CI). See CONTRIBUTING.md.
- Tests: 77/77 pass (unit + PTY auto-update with mock release).

Assets: FHErminal.exe, FHErminal-small.exe, fherminal-script.zip,
fherminal-script.tar.gz, fherminal.torrent (magnet in TORRENT.md).
