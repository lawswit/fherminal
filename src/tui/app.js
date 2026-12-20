// FHErminal TUI app — ANSI raw-mode state machine, original code.
// Screens: create/restore vault -> vault path -> passphrase/unseal ->
// seed backup (once) -> main (rail|cipher deck|ledger trail) -> ':' command deck ->
// form -> review-confirm (policy guard + leak-check) -> execute.
// Adapters: local simulation by default (labeled, NO network calls); Zama live
// on BSC testnet only when explicitly selected and a keystore wallet is
// unlocked (derived key in memory only).

import { createHash } from 'node:crypto';
import { LocalDemoAdapter } from '../adapters/local.js';
import { ZamaAdapter } from '../adapters/zama.js';
import { DEFAULT_POLICY, evaluateSpend, spentOnDay } from '../core/policy.js';
import { leakCheck } from '../core/leakcheck.js';
import { ZAMA_BSC_TESTNET } from '../config.js';
import { listWallets, saveWallet, unlockWallet, walletPath } from './keystore.js';
import {
  C, renderCreateWallet, renderModePicker, renderPassword, renderSeedBackup,
  renderMain, paletteLines, reviewLines, PALETTE_FLAT, trunc, pad, wrapText, fieldLine, fitFrame,
} from './render.js';

const paint = (c, s) => `${c}${s}${C.reset}`;
const DEMO_AUDITOR = '0x2222222222222222222222222222222222222222';
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const ESC = '\x1b';

/**
 * BIP39 checksum validation. viem's mnemonicToAccount derives a seed from
 * ANY words (PBKDF2) without checking the checksum, so a typo'd restore
 * would silently create a different, empty vault. Validate explicitly:
 * 11 bits/word, entropy = total*32/33 bits, checksum = first total/33 bits
 * of SHA-256(entropy).
 */
export function bip39ChecksumValid(words, wordlist) {
  if (![12, 15, 18, 21, 24].includes(words.length)) return false;
  let bits = '';
  for (const w of words) {
    const idx = wordlist.indexOf(w);
    if (idx === -1) return false;
    bits += idx.toString(2).padStart(11, '0');
  }
  const csLen = bits.length / 33;
  const entropyBits = bits.slice(0, bits.length - csLen);
  const entropy = Buffer.alloc(entropyBits.length / 8);
  for (let i = 0; i < entropy.length; i += 1) {
    entropy[i] = parseInt(entropyBits.slice(i * 8, i * 8 + 8), 2);
  }
  const hash = createHash('sha256').update(entropy).digest();
  const hashBits = [...hash].map((b) => b.toString(2).padStart(8, '0')).join('');
  return hashBits.slice(0, csLen) === bits.slice(bits.length - csLen);
}

async function derive(mnemonic) {
  const { mnemonicToAccount, english } = await import('viem/accounts');
  const words = normalizeSeed(mnemonic).split(' ');
  if (!bip39ChecksumValid(words, english)) throw new Error('invalid seed phrase');
  const account = mnemonicToAccount(words.join(' '));
  const pk = account.getHdKey().privateKey;
  return { address: account.address, privateKey: '0x' + Buffer.from(pk).toString('hex') };
}
const normalizeSeed = (s) => String(s || '').trim().toLowerCase().split(/\s+/).filter(Boolean).join(' ');

/**
 * Stateful terminal input parser. Escape sequences split across chunks are
 * buffered (a lone ESC is only emitted on flush(), after the app's short
 * timeout), unknown CSI/SS3 sequences (Delete, F-keys, mouse…) are ignored
 * instead of being typed into fields, and bracketed paste arrives as one
 * {paste} token. Canonical keys: '\x1b[A'..'\x1b[D', 'shift-tab', 'home',
 * 'end', 'pageup', 'pagedown', 'delete', single characters / control codes.
 */
export function createInputParser() {
  let buf = '';
  const CSI_MAP = { A: '\x1b[A', B: '\x1b[B', C: '\x1b[C', D: '\x1b[D', Z: 'shift-tab', H: 'home', F: 'end' };
  const TILDE_MAP = { 1: 'home', 2: 'insert', 3: 'delete', 4: 'end', 5: 'pageup', 6: 'pagedown', 7: 'home', 8: 'end' };
  function drain(force) {
    const keys = [];
    while (buf) {
      if (buf[0] !== ESC) {
        const ch = [...buf][0];
        keys.push(ch);
        buf = buf.slice(ch.length);
        continue;
      }
      if (buf.startsWith('\x1b[200~')) {
        const end = buf.indexOf('\x1b[201~');
        if (end === -1) { if (force) buf = ''; break; }
        keys.push({ paste: buf.slice(6, end) });
        buf = buf.slice(end + 6);
        continue;
      }
      if (buf.length === 1) {
        if (force) { keys.push(ESC); buf = ''; }
        break;
      }
      if (buf[1] === '[') {
        const m = buf.match(/^\x1b\[([0-9;?<>=]*)([~A-Za-z])/);
        if (!m) {
          if (!force && /^\x1b\[[0-9;?<>=]*$/.test(buf)) break; // incomplete, wait
          buf = buf.slice(2); // garbage sequence: drop introducer, resync
          continue;
        }
        buf = buf.slice(m[0].length);
        const [params, final] = [m[1], m[2]];
        if (final === '~') {
          const key = TILDE_MAP[Number(params.split(';')[0])];
          if (key) keys.push(key);
        } else if (CSI_MAP[final] && !params.includes('<')) keys.push(CSI_MAP[final]);
        continue; // unknown CSI ignored, never typed into a field
      }
      if (buf[1] === 'O') {
        if (buf.length < 3) { if (force) buf = ''; break; }
        const key = CSI_MAP[buf[2]];
        if (key) keys.push(key);
        buf = buf.slice(3);
        continue;
      }
      if (buf[1] === ESC) { keys.push(ESC); buf = buf.slice(1); continue; }
      buf = buf.slice(2); // Alt+key combo: ignore, do not quit/type
    }
    return keys;
  }
  return {
    push: (chunk) => { buf += chunk; return drain(false); },
    flush: () => drain(true),
    pending: () => buf.length > 0,
  };
}

export async function runTui({ adapterName = 'local' } = {}) {
  const out = process.stdout;
  const policy = { ...DEFAULT_POLICY };
  let existing = listWallets();
  let quitting = false;
  let gasAbort = null;
  const s = {
    screen: existing.length ? 'unlock' : 'create',
    mode: 'new', modeIndex: 0, name: existing[0]?.name || '', seed: '', focus: 0, editing: false,
    password: '', confirm: false, firstPassword: '', error: '',
    status: 'Vault path: forge a new vault', statusOk: false,
    mnemonic: '', walletName: '', walletFile: null, unlockIndex: 0, returnToUnlock: false,
    address: existing[0]?.address || '',
    adapter: new LocalDemoAdapter(),
    adapterLabel: adapterName === 'zama' ? 'ZAMA (unlock wallet first)' : 'LOCAL SIMULATION',
    balances: null, gas: adapterName === 'zama' ? '— gwei' : '— local', sync: 'local', relayer: 'relayer ○',
    deck: 'balances', paletteSel: 0, form: null, review: null, info: [],
    activity: [], selectedActivity: 0, progress: 100, progressLabel: 'Ready',
    tick: 0, rpcUrl: ZAMA_BSC_TESTNET.rpcUrl,
    addressBook: [DEMO_AUDITOR], addressBookSel: 0, busy: false,
  };

  // Repaint in place, never scroll: alternate screen buffer, frame hard-fit
  // to rows-1 lines x cols-1 cells, cursor home, clear each line, CRLF joins,
  // NO trailing newline, last terminal row never written. Identical frames
  // are not rewritten (rain tick cannot stack frames on Windows cmd).
  let lastFrame = null;
  let lastSize = '';
  const draw = (force = false) => {
    if (quitting) return; // async completions must never paint after exit
    const w = out.columns || 80;
    const h = out.rows || 24;
    let frame;
    if (s.screen === 'create') frame = renderCreateWallet(s, w, h);
    else if (s.screen === 'mode') frame = renderModePicker(s, w, h);
    else if (s.screen === 'password' || s.screen === 'unlock') frame = renderPassword({ ...s, unlock: s.screen === 'unlock' }, w, h);
    else if (s.screen === 'seed') frame = renderSeedBackup(s, w, h);
    else frame = renderMain(mainState(w), w, h);
    frame = fitFrame(frame, w, h);
    if (!force && frame === lastFrame) return;
    const lines = frame.split('\n');
    if (!force && lastFrame !== null && lastSize === `${w}x${h}`) {
      // Line-diff repaint: rewrite only changed rows, cursor-addressed,
      // no newlines at all — typing/rain can never scroll or flicker-stack.
      const prev = lastFrame.split('\n');
      let buf = '';
      lines.forEach((l, i) => { if (l !== prev[i]) buf += `\x1b[${i + 1};1H\x1b[2K${l}`; });
      if (lines.length < prev.length) buf += `\x1b[${lines.length + 1};1H\x1b[J`;
      if (buf) out.write(buf);
    } else {
      out.write('\x1b[H' + lines.map((l) => '\x1b[2K' + l).join('\r\n') + '\x1b[J');
    }
    lastFrame = frame;
    lastSize = `${w}x${h}`;
  };

  function deckLines(inner) {
    if (s.deck === 'palette') return paletteLines(s.paletteSel, inner, (out.rows || 24) < 30);
    if (s.deck === 'review' && s.review) return reviewLines(s.review, inner);
    if (s.deck === 'form' && s.form) {
      const lines = [paint(C.bold, s.form.title), ''];
      s.form.fields.forEach((f, i) => {
        const val = f.value || paint(C.dim, f.placeholder || '');
        lines.push(fieldLine(f.label, val, i === s.form.focus, inner));
      });
      lines.push(...wrapText(paint(C.dim, 'type to edit · ↑↓/Tab field · ^U clear · Enter continue · Esc back'), inner));
      if (s.error) lines.push(...wrapText(paint(C.red, s.error), inner));
      return lines;
    }
    if (s.deck === 'addressbook') {
      const lines = [paint(C.bold, 'ADDRESS BOOK'), ''];
      const maxRows = Math.max(3, (out.rows || 24) - 12);
      let start = Math.max(0, Math.min(s.addressBookSel - Math.floor(maxRows / 2),
        Math.max(0, s.addressBook.length - maxRows)));
      s.addressBook.slice(start, start + maxRows).forEach((a, i) => {
        const idx = start + i;
        const line = pad(`${idx + 1}. ${a}`, inner);
        lines.push(idx === s.addressBookSel ? paint(C.selBg, line) : trunc(line, inner));
      });
      lines.push(...wrapText(paint(C.dim, '↑↓ select · Enter send to selected · a add · Esc back'), inner));
      return lines;
    }
    if (s.deck === 'info') {
      return [...s.info.flatMap((l) => (l ? wrapText(l, inner) : [''])),
        paint(C.dim, 'Esc back · : command deck')];
    }
    const b = s.balances || {};
    return [
      'BALANCES', '',
      `  confidential  ${typeof b.confidential === 'number' ? '$' + b.confidential.toFixed(2) : '—'}  (amount encrypted)`,
      `  public        ${typeof b.public === 'number' ? '$' + b.public.toFixed(2) : '—'}  (visible on-chain)`,
      '', `  adapter       ${s.adapterLabel}`,
      ...wrapText(`  policy        per-tx ${policy.capPerTx} · daily ${policy.dailyCap} · audit > ${policy.requireAuditAbove}`, inner),
      '', paint(C.amber, ': command deck'), 'press : and pick a sealed or open action',
      'b balances · u system · l seal vault · q quit',
    ];
  }

  function mainState(w) {
    const deckW = w >= 110 ? (w - 1) - 30 - 26 - 2 : w - 1; // match renderMain layout
    const titles = { palette: 'command deck', addressbook: 'address book', form: 'cipher deck', review: 'seal check' };
    return {
      name: s.walletName, address: s.address,
      handle: s.balances?.confidentialHandle, network: 'BSC Testnet',
      sync: s.sync, gas: s.gas, relayer: s.relayer, adapterLabel: s.adapterLabel,
      balances: s.balances, deckTitle: titles[s.deck] || 'cipher deck',
      deckLines: deckLines(Math.max(30, deckW - 4)),
      activity: s.activity, selectedActivity: s.selectedActivity,
      progress: s.progress, status: s.progressLabel, tick: s.tick,
    };
  }

  async function refresh() {
    try {
      s.balances = await s.adapter.balances();
      if (s.balances.address) s.address = s.balances.address;
    } catch (e) {
      s.info = [paint(C.red, `balance read failed: ${e.message}`)];
      if (s.deck === 'balances') s.deck = 'info';
    }
    s.activity = [...(s.adapter.history || [])].reverse();
    draw();
  }

  async function fetchGas() {
    // Local simulation makes NO network calls (no IP/address leak to an RPC).
    if (adapterName !== 'zama' || quitting) return;
    gasAbort?.abort();
    gasAbort = new AbortController();
    const timer = setTimeout(() => gasAbort.abort(), 4000);
    try {
      const r = await fetch(s.rpcUrl, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_gasPrice', params: [] }),
        signal: gasAbort.signal,
      });
      const j = await r.json();
      const gwei = Number(BigInt(j.result)) / 1e9;
      s.gas = `${gwei.toFixed(3)} / ${(gwei * 2).toFixed(3)} gwei`;
      s.sync = 'live'; s.relayer = 'relayer ●';
    } catch { if (!quitting) s.gas = 'RPC unreachable'; }
    finally { clearTimeout(timer); }
    if (!quitting && s.screen === 'main') draw();
  }

  function refreshExisting(selectFile = null) {
    existing = listWallets();
    const idx = selectFile ? existing.findIndex((w) => w.file === selectFile) : -1;
    s.unlockIndex = idx >= 0 ? idx : Math.min(s.unlockIndex, Math.max(0, existing.length - 1));
  }
  function syncUnlock() {
    const w = existing[s.unlockIndex];
    s.name = w?.name || ''; s.address = w?.address || '';
  }

  async function enterMain(mnemonic) {
    s.screen = 'main'; s.deck = 'balances';
    s.password = ''; s.firstPassword = ''; s.seed = ''; s.mnemonic = ''; s.error = '';
    if (mnemonic) {
      try {
        const { address, privateKey } = await derive(mnemonic);
        s.address = address;
        if (adapterName === 'zama') {
          s.adapter = new ZamaAdapter({ privateKey, loadEnv: false });
          s.adapterLabel = 'ZAMA BSC TESTNET LIVE';
        }
      } catch { /* local simulation stays */ }
    }
    s.progress = 100; s.progressLabel = 'Ready';
    await refresh(); fetchGas();
  }

  /** Validate name collision + import seed BEFORE asking for a passphrase. */
  async function beginPassword() {
    const name = s.name.trim() || 'wallet';
    if (listWallets().some((w) => w.file === walletPath(name))) {
      s.status = `Vault "${name}" already exists — choose another name (existing vault untouched)`;
      s.statusOk = false; s.focus = 1;
      return draw();
    }
    if (s.mode === 'import') {
      const seed = normalizeSeed(s.seed);
      const words = seed ? seed.split(' ') : [];
      if (![12, 15, 18, 21, 24].includes(words.length)) {
        s.status = 'Invalid seed phrase — must be 12/15/18/21/24 words';
        s.statusOk = false; s.focus = 2;
        return draw();
      }
      try { await derive(seed); }
      catch {
        s.status = 'Invalid seed phrase — unknown word or bad checksum';
        s.statusOk = false; s.focus = 2;
        return draw();
      }
      s.seed = seed;
    }
    s.screen = 'password'; s.confirm = false; s.password = ''; s.error = '';
    draw();
  }

  async function finishCreate() {
    try {
      let mnemonic = normalizeSeed(s.seed);
      if (s.mode === 'new') {
        const { generateMnemonic, english } = await import('viem/accounts');
        mnemonic = generateMnemonic(english);
      }
      const { address } = await derive(mnemonic);
      s.walletName = s.name.trim() || 'wallet';
      s.address = address;
      // saveWallet refuses to overwrite an existing vault (EEXIST).
      s.walletFile = saveWallet({ name: s.walletName, address, mnemonic }, s.firstPassword);
      refreshExisting(s.walletFile);
      s.seed = ''; s.password = ''; s.firstPassword = ''; s.returnToUnlock = false;
      if (s.mode === 'new') { s.mnemonic = mnemonic; s.screen = 'seed'; draw(); }
      else await enterMain(mnemonic);
    } catch (e) {
      // Never crash the terminal on a bad seed / name clash / disk error.
      s.screen = 'create'; s.confirm = false; s.password = ''; s.firstPassword = '';
      s.status = e.code === 'EEXIST' ? e.message
        : s.mode === 'import' ? 'Invalid seed phrase — check words and checksum'
        : `Could not create vault: ${e.message}`;
      s.statusOk = false;
      s.focus = e.code === 'EEXIST' ? 1 : 2;
      draw();
    }
  }

  function lockVault() {
    // Wipe everything sensitive / session-scoped before showing unseal.
    s.mnemonic = ''; s.seed = ''; s.password = ''; s.firstPassword = '';
    s.form = null; s.review = null; s.info = []; s.activity = [];
    s.balances = null; s.selectedActivity = 0; s.error = '';
    s.addressBook = [DEMO_AUDITOR]; s.addressBookSel = 0;
    s.adapter = new LocalDemoAdapter();
    s.adapterLabel = adapterName === 'zama' ? 'ZAMA (unlock wallet first)' : 'LOCAL SIMULATION';
    s.gas = adapterName === 'zama' ? '— gwei' : '— local';
    s.deck = 'balances'; s.progress = 100; s.progressLabel = 'Ready';
    refreshExisting(s.walletFile);
    syncUnlock();
    s.screen = 'unlock';
    draw();
  }

  function startForm(action) {
    s.error = '';
    const forms = {
      send: { title: 'SEND SEALED', fields: [
        { key: 'recipient', label: 'Recipient', value: s.addressBook[s.addressBookSel] || '', placeholder: '0x…' },
        { key: 'amount', label: 'Amount', value: '', placeholder: 'cUSDT' },
        { key: 'auditor', label: 'Auditor? y/n', value: 'y' }] },
      wrap: { title: 'SEAL FUNDS public -> confidential', fields: [{ key: 'amount', label: 'Amount', value: '', placeholder: 'cUSDT' }] },
      unwrap: { title: 'UNSEAL FUNDS confidential -> public', fields: [{ key: 'amount', label: 'Amount', value: '', placeholder: 'cUSDT' }] },
      auditor: { title: 'AUDITOR selective disclosure (view-only)', fields: [
        { key: 'recipient', label: 'Auditor', value: DEMO_AUDITOR },
        { key: 'action', label: 'Grant/view', value: 'grant' }] },
      leak: { title: 'LEAK-CHECK planned send', fields: [{ key: 'amount', label: 'Amount', value: '', placeholder: 'cUSDT' }] },
      settings: { title: 'SETTINGS — RPC / network', fields: [{ key: 'rpc', label: 'RPC URL', value: s.rpcUrl }] },
      'addressbook-add': { title: 'ADDRESS BOOK — add recipient', fields: [
        { key: 'recipient', label: 'Address', value: '', placeholder: '0x…' }] },
    };
    if (forms[action]) { s.form = { action, focus: 0, ...forms[action] }; s.deck = 'form'; return draw(); }
    if (action === 'policy') {
      s.info = ['SPEND GUARD — agent caps', '', `per-tx cap      ${policy.capPerTx}`,
        `daily cap       ${policy.dailyCap}`, `audit above     ${policy.requireAuditAbove}`,
        `allowlist       ${policy.allowlist.length ? policy.allowlist.join(', ') : '(any recipient)'}`,
        '', 'Evaluated BEFORE any confidential transfer is constructed.'];
      s.deck = 'info';
    } else if (action === 'faucet') {
      s.info = ['FAUCET INFO (BSC testnet, chain 97)', '',
        'tBNB: official BNB Chain testnet faucet (captcha/mainnet-balance gated).',
        'USDCMock: mint(address,uint256) is permissionless on-chain (verified).',
        `USDCMock   ${ZAMA_BSC_TESTNET.usdcMockUnderlying}`,
        `cUSDCMock  ${ZAMA_BSC_TESTNET.cUSDCMock}`,
        `your addr  ${s.address || '—'}`];
      s.deck = 'info';
    } else if (action === 'addressbook') {
      s.deck = 'addressbook';
    } else if (action === 'lock') {
      return lockVault();
    }
    draw();
  }

  async function showAuditorView(address) {
    try {
      const view = await s.adapter.auditorView(address);
      if (view.authorized) {
        s.info = ['AUDITOR VIEW', '',
          `auditor    ${address}`,
          'authorized yes — selective disclosure grant active',
          `scope      ${view.scope}`,
          `canSpend   ${view.canSpend} (view-only, cannot spend)`,
          `sealed bal $${Number(view.balances?.confidential ?? 0).toFixed(2)}`,
          `history    ${view.history?.length ?? 0} entries visible`];
      } else {
        s.info = ['AUDITOR VIEW', '',
          `auditor    ${address}`,
          'not authorized — stranger, no selective-disclosure grant',
          view.reason || 'no grant for this auditor',
          'canSpend   false'];
      }
    } catch (e) {
      s.info = [paint(C.red, 'AUDITOR VIEW FAILED'), '', e.message];
    }
    s.deck = 'info'; draw();
  }

  async function submitForm() {
    const v = Object.fromEntries(s.form.fields.map((f) => [f.key, f.value.trim()]));
    const amount = Number(v.amount);
    const action = s.form.action;
    const fail = (msg) => { s.error = msg; draw(); };
    if (action === 'settings') {
      let url;
      try { url = new URL(v.rpc); } catch { return fail('RPC URL is not a valid URL'); }
      if (!/^https?:$/.test(url.protocol)) return fail('RPC URL must be http(s)');
      s.rpcUrl = v.rpc;
      s.info = ['SETTINGS', '', 'network   BSC Testnet (chain 97)', `RPC       ${s.rpcUrl}`,
        `relayer   ${ZAMA_BSC_TESTNET.relayerUrl}`, `adapter   ${s.adapterLabel}`, '',
        adapterName === 'zama'
          ? 'RPC provider sees IP + addresses; amounts stay encrypted.'
          : 'Local simulation: saved for the live adapter, no network calls made.'];
      s.deck = 'info'; draw(); fetchGas();
      return;
    }
    if (action === 'addressbook-add') {
      if (!ADDRESS_RE.test(v.recipient || '')) return fail('address must be 0x + 40 hex characters');
      const existingIdx = s.addressBook.findIndex((a) => a.toLowerCase() === v.recipient.toLowerCase());
      if (existingIdx >= 0) s.addressBookSel = existingIdx;
      else { s.addressBook.push(v.recipient); s.addressBookSel = s.addressBook.length - 1; }
      s.deck = 'addressbook';
      return draw();
    }
    if (action === 'leak') {
      if (!Number.isFinite(amount) || amount <= 0) return fail('amount must be a positive number');
      const lastWrap = [...(s.adapter.history || [])].reverse().find((h) => h.type === 'wrap');
      const r = leakCheck({ amount, lastWrapAmount: lastWrap?.amount, publicRpc: true });
      s.info = [`LEAK-CHECK ${r.level.toUpperCase()} (${r.score}/100)`, '',
        ...r.warnings.map((w) => `! ${w}`)];
      s.deck = 'info'; return draw();
    }
    if (action === 'auditor') {
      if (!ADDRESS_RE.test(v.recipient || '')) return fail('auditor address must be 0x + 40 hex characters');
      const act = (v.action || 'grant').toLowerCase();
      if (act.startsWith('v')) return showAuditorView(v.recipient);
      if (!act.startsWith('g')) return fail('action must be grant or view');
      s.review = { action, amount: 0, recipient: v.recipient, adapterLabel: s.adapterLabel, verdict: null, leak: null };
    } else {
      if (!Number.isFinite(amount) || amount <= 0) return fail('amount must be a positive number');
      if (action === 'send' && !ADDRESS_RE.test(v.recipient || '')) {
        return fail('recipient must be 0x + 40 hex characters');
      }
      let verdict = null; let leak = null;
      if (action === 'send') {
        verdict = evaluateSpend({
          amount, recipient: v.recipient, policy,
          spentToday: spentOnDay(s.adapter.history || [], new Date().toISOString().slice(0, 10)),
          hasAuditorDisclosure: /^y/i.test(v.auditor || ''),
        });
        const lastWrap = [...(s.adapter.history || [])].reverse().find((h) => h.type === 'wrap');
        leak = leakCheck({ amount, lastWrapAmount: lastWrap?.amount, publicRpc: true,
          recipientReused: (s.adapter.history || []).some((h) => h.recipient === v.recipient) });
      }
      s.review = { action, amount, recipient: v.recipient, adapterLabel: s.adapterLabel, verdict, leak };
    }
    s.deck = 'review'; draw();
  }

  async function executeReview() {
    const r = s.review;
    if (!r || s.busy) return; // double-Enter can never execute twice
    if (r.verdict && !r.verdict.allowed) return;
    s.busy = true;
    s.progress = 10; s.progressLabel = 'Working'; draw();
    try {
      let receipt;
      if (r.action === 'send') receipt = await s.adapter.sendConfidential(r.recipient, r.amount);
      else if (r.action === 'wrap') receipt = await s.adapter.wrap(r.amount);
      else if (r.action === 'unwrap') receipt = await s.adapter.unwrap(r.amount);
      else if (r.action === 'auditor') receipt = await s.adapter.grantAuditor(r.recipient);
      if (r.recipient && ADDRESS_RE.test(r.recipient)
        && !s.addressBook.some((a) => a.toLowerCase() === r.recipient.toLowerCase())) {
        s.addressBook.push(r.recipient);
      }
      s.info = [`${r.action.toUpperCase()} OK`, '', `receipt  ${receipt.id}`, `status   ${receipt.status}`,
        receipt.status === 'simulated' ? 'SIMULATED — local adapter, no tx hash.' : 'LIVE — BSC testnet tx above.'];
      if (r.action === 'auditor') {
        try {
          const view = await s.adapter.auditorView(r.recipient);
          if (view.authorized) s.info.push(`auditor authorized, canSpend=${view.canSpend} (view-only)`);
        } catch { /* grant receipt already shown */ }
      }
      s.deck = 'info';
    } catch (e) {
      s.info = [paint(C.red, `${r.action.toUpperCase()} FAILED`), '', e.message];
      s.deck = 'info';
    } finally {
      s.busy = false;
      s.review = null;
    }
    s.progress = 100; s.progressLabel = 'Ready';
    await refresh();
  }

  function syncCreateStatus() {
    s.status = `Vault path: ${s.mode === 'import' ? 'restore from seed phrase' : 'forge a new vault'}`
      + (s.name ? ` · Vault name ${s.name}` : '')
      + (existing.length ? ` · ${existing.length} existing vault(s) untouched` : '');
    s.statusOk = Boolean(s.name);
  }

  const isBackspace = (k) => k === '\x7f' || k === '\x08';
  function editText(current, key, cap) {
    if (isBackspace(key)) return current.slice(0, -1);
    if (key === '\x15') return ''; // Ctrl+U clear line
    if (key === '\x17') return current.replace(/\s*\S+\s*$/, ''); // Ctrl+W
    if (key.length === 1 && key >= ' ') return (current + key).slice(0, cap);
    return current;
  }
  function pasteText(text, mode) {
    if (mode === 'seed') return text.replace(/[^a-zA-Z\s]/g, ' ').replace(/\s+/g, ' ');
    return text.replace(/[\x00-\x1f\x7f]/g, '');
  }
  function onPaste(text) {
    if (s.screen === 'create' && s.editing) {
      if (s.focus === 1) s.name = (s.name + pasteText(text)).slice(0, 40);
      else s.seed = (s.seed + pasteText(text, 'seed')).slice(0, 300);
    } else if (s.screen === 'password' || s.screen === 'unlock') {
      s.password = (s.password + pasteText(text)).slice(0, 128);
    } else if (s.screen === 'main' && s.deck === 'form' && s.form) {
      const f = s.form.fields[s.form.focus];
      f.value = (f.value + pasteText(text)).slice(0, 200);
    }
    draw();
  }

  async function onKey(key) {
    if (key === '\x03') return quit(); // Ctrl+C in raw mode, any screen
    const esc = key === ESC;
    if (s.screen === 'create') {
      if (s.editing) {
        if (key === '\r' || esc) { s.editing = false; syncCreateStatus(); }
        else if (key === '\t') { s.editing = false; s.focus = (s.focus + 1) % 4; syncCreateStatus(); }
        else if (s.focus === 1) s.name = editText(s.name, key, 40);
        else s.seed = editText(s.seed, key, 300);
        return draw();
      }
      if (key === '\x1b[A' || key === 'shift-tab') s.focus = (s.focus + 3) % 4;
      else if (key === '\x1b[B' || key === '\t') s.focus = (s.focus + 1) % 4;
      else if (esc || key === 'q') {
        if (s.returnToUnlock && existing.length) {
          s.returnToUnlock = false; s.screen = 'unlock'; syncUnlock(); return draw();
        }
        return quit();
      } else if (key === '\r') {
        if (s.focus === 0) { s.screen = 'mode'; s.modeIndex = s.mode === 'import' ? 1 : 0; return draw(); }
        if (s.focus === 1 || (s.focus === 2 && s.mode === 'import')) { s.editing = true; return draw(); }
        if (s.focus === 3) {
          if (s.mode === 'import' && !s.seed.trim()) {
            s.status = 'Paste a seed phrase first (Vault path: restore)'; s.statusOk = false;
            return draw();
          }
          return beginPassword();
        }
        return draw();
      }
      syncCreateStatus(); return draw();
    }
    if (s.screen === 'mode') {
      if (key === '\x1b[A' || key === '\x1b[B' || key === '\t' || key === 'shift-tab') s.modeIndex = 1 - s.modeIndex;
      else if (esc) s.screen = 'create';
      else if (key === '\r') { s.mode = s.modeIndex ? 'import' : 'new'; s.screen = 'create'; syncCreateStatus(); }
      return draw();
    }
    if (s.screen === 'password' || s.screen === 'unlock') {
      if (esc) {
        s.password = '';
        if (s.screen === 'unlock') return quit();
        s.screen = 'create'; s.confirm = false; s.firstPassword = '';
        return draw();
      }
      if (s.screen === 'unlock' && key === '\x0e') { // Ctrl+N: create another vault
        s.screen = 'create'; s.mode = 'new'; s.name = ''; s.seed = '';
        s.focus = 0; s.editing = false; s.password = ''; s.error = '';
        s.returnToUnlock = true; syncCreateStatus();
        return draw();
      }
      if (s.screen === 'unlock' && existing.length > 1
        && (key === '\t' || key === 'shift-tab' || key === '\x1b[A' || key === '\x1b[B')) {
        const dir = (key === '\t' || key === '\x1b[B') ? 1 : -1;
        s.unlockIndex = (s.unlockIndex + dir + existing.length) % existing.length;
        s.password = ''; s.error = ''; syncUnlock();
        return draw();
      }
      if (key === '\r') {
        if (s.screen === 'unlock') {
          const wallet = existing[s.unlockIndex];
          if (!wallet) { s.error = 'No vault found.'; return draw(); }
          try {
            const w = unlockWallet(wallet.file, s.password);
            s.walletName = w.name; s.address = w.address; s.walletFile = wallet.file;
            return enterMain(w.mnemonic);
          } catch (e) {
            s.error = /^malformed/.test(e.message)
              ? 'Vault file is malformed — cannot unseal.'
              : 'Wrong passphrase — vault stays sealed.';
            s.password = '';
          }
        } else if (!s.confirm) {
          if (s.password.length < 8) { s.error = 'Passphrase must be at least 8 characters.'; }
          else { s.firstPassword = s.password; s.password = ''; s.confirm = true; s.error = ''; }
        } else if (s.password !== s.firstPassword) {
          s.error = 'Passphrases do not match — try again.'; s.password = ''; s.firstPassword = ''; s.confirm = false;
        } else return finishCreate();
        return draw();
      }
      s.password = editText(s.password, key, 128);
      return draw();
    }
    if (s.screen === 'seed') {
      // Deliberately Enter-only (plus Ctrl+C): the seed must be acknowledged.
      if (key === '\r') { const m = s.mnemonic; s.mnemonic = ''; return enterMain(m); }
      return;
    }
    // main screen
    if (s.deck === 'form') {
      const f = s.form.fields[s.form.focus];
      if (esc) { s.deck = s.form.action === 'addressbook-add' ? 'addressbook' : 'palette'; s.error = ''; }
      else if (key === '\x1b[A' || key === 'shift-tab') s.form.focus = (s.form.focus + s.form.fields.length - 1) % s.form.fields.length;
      else if (key === '\x1b[B' || key === '\t') s.form.focus = (s.form.focus + 1) % s.form.fields.length;
      else if (key === 'home' || key === 'pageup') s.form.focus = 0;
      else if (key === 'end' || key === 'pagedown') s.form.focus = s.form.fields.length - 1;
      else if (key === '\r') {
        if (s.form.focus < s.form.fields.length - 1) s.form.focus += 1;
        else return submitForm();
      } else f.value = editText(f.value, key, 200);
      return draw();
    }
    if (s.deck === 'palette') {
      const n = PALETTE_FLAT.length;
      if (esc) s.deck = 'balances';
      else if (key === '\x1b[B' || key === '\x1b[C' || key === 'j') s.paletteSel = (s.paletteSel + 1) % n;
      else if (key === '\x1b[A' || key === '\x1b[D' || key === 'k') s.paletteSel = (s.paletteSel + n - 1) % n;
      else if (key === 'home' || key === 'pageup') s.paletteSel = 0;
      else if (key === 'end' || key === 'pagedown') s.paletteSel = n - 1;
      else if (key === '\r') return startForm(PALETTE_FLAT[s.paletteSel].id);
      return draw();
    }
    if (s.deck === 'addressbook') {
      if (esc) s.deck = 'palette';
      else if (key === '\x1b[B' || key === 'j') s.addressBookSel = Math.min(s.addressBookSel + 1, s.addressBook.length - 1);
      else if (key === '\x1b[A' || key === 'k') s.addressBookSel = Math.max(0, s.addressBookSel - 1);
      else if (key === 'a') return startForm('addressbook-add');
      else if (key === '\r') {
        startForm('send');
        s.form.fields[0].value = s.addressBook[s.addressBookSel] || '';
        return draw();
      }
      return draw();
    }
    if (s.deck === 'review') {
      if (esc) s.deck = 'form';
      else if (key === '\r') return executeReview();
      return draw();
    }
    if (s.deck === 'info') {
      if (esc || key === 'b') s.deck = 'balances';
      else if (key === ':') s.deck = 'palette';
      else if (key === 'q') return quit();
      else if (key === 'l') return startForm('lock');
      return draw();
    }
    // balances deck
    if (key === 'q') return quit();
    if (key === ':') s.deck = 'palette';
    else if (key === 'u') { s.paletteSel = PALETTE_FLAT.findIndex((a) => a.id === 'settings'); s.deck = 'palette'; }
    else if (key === 'l') return startForm('lock');
    else if (key === 'b' || key === 'v' || esc) s.deck = 'balances';
    else if (key === '\x1b[B' || key === 'j') s.selectedActivity = Math.min(s.selectedActivity + 1, Math.max(0, s.activity.length - 1));
    else if (key === '\x1b[A' || key === 'k') s.selectedActivity = Math.max(0, s.selectedActivity - 1);
    else if (key === '\r' && s.activity[s.selectedActivity]) {
      const a = s.activity[s.selectedActivity];
      s.info = ['LEDGER TRAIL', '', `type     ${a.type}`, `amount   ${a.amount}`, `status   ${a.status}`,
        `id       ${a.id}`, `at       ${a.at}`, a.recipient ? `to       ${a.recipient}` : ''];
      s.deck = 'info';
    }
    draw();
  }

  let done;
  const finished = new Promise((res) => { done = res; });
  function quit() {
    if (quitting) return;
    quitting = true;
    clearInterval(rain);
    clearTimeout(escTimer);
    gasAbort?.abort();
    process.stdin.setRawMode?.(false);
    // Leave alternate screen, restore cursor + bracketed paste, then print
    // the bye line on the user's original screen (scrollback untouched).
    out.write('\x1b[?2004l\x1b[?25h\x1b[?1049lVault sealed. Amounts encrypted, addresses honest. Bye.\n');
    done();
  }
  const onSignal = () => quit();
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  // Enter alternate screen buffer + hide cursor + bracketed paste + clear.
  // Windows Terminal and modern cmd (conhost VT) both support this.
  out.write('\x1b[?1049h\x1b[?25l\x1b[?2004h\x1b[H\x1b[2J');
  process.stdin.setRawMode?.(true);
  process.stdin.resume();
  process.stdin.setEncoding('utf8');
  // Serialized input queue: keys are handled one at a time, in order, so a
  // fast double-Enter / batched paste can never interleave async actions,
  // and keys after quit are dropped instead of painting on the main screen.
  const parser = createInputParser();
  let queue = Promise.resolve();
  let escTimer = null;
  const enqueue = (keys) => {
    queue = queue.then(async () => {
      for (const k of keys) {
        if (quitting) return;
        try {
          if (k && typeof k === 'object') onPaste(k.paste);
          else await onKey(k);
        } catch (e) {
          // A handler bug must not kill the terminal in raw/alt mode.
          s.error = `error: ${e.message}`;
          if (s.screen === 'main') { s.info = [paint(C.red, 'ERROR'), '', e.message]; s.deck = 'info'; }
          else s.status = `error: ${e.message}`;
          draw();
        }
      }
    });
  };
  process.stdin.on('data', (chunk) => {
    enqueue(parser.push(chunk));
    clearTimeout(escTimer);
    if (parser.pending()) {
      // Lone ESC (or incomplete sequence): flush after a short timeout so
      // a real Esc keypress still works, split arrow keys still parse.
      escTimer = setTimeout(() => enqueue(parser.flush()), 60);
      escTimer.unref?.();
    }
  });
  process.stdin.once('end', () => quit());
  const onResize = () => { if (quitting) return; lastFrame = null; out.write('\x1b[H\x1b[2J'); draw(true); };
  out.on('resize', onResize);
  // Ciphertext rain: slow tick, welcome screens only, roomy terminals only.
  // draw() dedupes identical frames, so the tick can never stack/scroll.
  const rain = setInterval(() => {
    const roomy = (out.rows || 24) >= 28 && (out.columns || 80) >= 78;
    if (roomy && ['create', 'mode', 'password', 'unlock', 'seed'].includes(s.screen)) { s.tick += 1; draw(); }
  }, 600);
  rain.unref?.();
  draw(true);
  await finished;
  process.removeListener('SIGINT', onSignal);
  process.removeListener('SIGTERM', onSignal);
  out.removeListener('resize', onResize);
  process.stdin.pause();
}
