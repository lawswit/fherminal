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
      settings: normalizeSettings(j.settings),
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

export const SETTING_THEMES = ['phosphor', 'amber', 'magenta', 'cyan'];
/** Validate persisted/imported settings; never carries secrets. */
export function normalizeSettings(raw) {
  const j = raw && typeof raw === 'object' ? raw : {};
  const rpcUrls = Array.isArray(j.rpcUrls)
    ? j.rpcUrls.filter((u) => typeof u === 'string' && /^https?:\/\//.test(u)).slice(0, 8)
    : (typeof j.rpcUrl === 'string' && /^https?:\/\//.test(j.rpcUrl) ? [j.rpcUrl] : []);
  const num = (v, d, lo, hi) => (Number.isFinite(Number(v)) && Number(v) >= lo && Number(v) <= hi ? Number(v) : d);
  return {
    theme: SETTING_THEMES.includes(j.theme) ? j.theme : 'phosphor',
    refreshSec: num(j.refreshSec, 15, 0, 300),
    autoLockMin: num(j.autoLockMin, 5, 0, 120),
    adapter: ['zama', 'local'].includes(j.adapter) ? j.adapter : null,
    rpcUrls,
  };
}
export const exportSettings = (settings) => JSON.stringify({ fherminalSettings: 1, ...normalizeSettings(settings) });
export function importSettings(text) {
  const j = JSON.parse(String(text || ''));
  if (!j || typeof j !== 'object' || j.fherminalSettings !== 1) throw new Error('not a FHErminal settings export');
  return normalizeSettings(j);
}
