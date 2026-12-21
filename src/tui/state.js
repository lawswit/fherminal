// Per-wallet TUI state persistence: simulation balances/history (so the
// daily cap is consistent across sessions) + named address book.
// Stored next to the keystore in ~/.fherminal/state-<wallet>.json, 0600,
// atomic write. Contains NO seed, passphrase, or private key — simulation
// state and public recipient addresses only.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { walletDir } from './keystore.js';

const safeName = (name) => String(name || 'wallet').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64) || 'wallet';
export const statePath = (walletName) => join(walletDir(), `state-${safeName(walletName)}.json`);

export function loadState(walletName) {
  try {
    const p = statePath(walletName);
    if (!existsSync(p)) return null;
    const j = JSON.parse(readFileSync(p, 'utf8'));
    if (!j || typeof j !== 'object') return null;
    return {
      sim: j.sim && typeof j.sim === 'object' ? j.sim : null,
      addressBook: Array.isArray(j.addressBook)
        ? j.addressBook.filter((e) => e && /^0x[0-9a-fA-F]{40}$/.test(e.address || ''))
          .map((e) => ({ name: String(e.name || '').slice(0, 32), address: e.address }))
        : [],
    };
  } catch { return null; }
}

export function saveState(walletName, state) {
  try {
    mkdirSync(walletDir(), { recursive: true, mode: 0o700 });
    const p = statePath(walletName);
    const tmp = `${p}.tmp`;
    writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
    renameSync(tmp, p);
    return true;
  } catch { return false; }
}

/** Snapshot a LocalDemoAdapter (plain fields only). */
export function snapshotSim(adapter) {
  return {
    publicBalance: adapter.publicBalance,
    confidentialBalance: adapter.confidentialBalance,
    seq: adapter.seq,
    history: (adapter.history || []).slice(-200),
    auditors: [...(adapter.auditors?.entries?.() || [])],
  };
}

/** Restore a snapshot into a LocalDemoAdapter; validates numbers. */
export function restoreSim(adapter, sim) {
  if (!sim) return false;
  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
  adapter.publicBalance = num(sim.publicBalance, adapter.publicBalance);
  adapter.confidentialBalance = num(sim.confidentialBalance, adapter.confidentialBalance);
  adapter.seq = Number.isInteger(sim.seq) && sim.seq >= 0 ? sim.seq : adapter.seq;
  adapter.history = Array.isArray(sim.history) ? sim.history.slice(-200) : [];
  adapter.auditors = new Map(Array.isArray(sim.auditors) ? sim.auditors : []);
  return true;
}
