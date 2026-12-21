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
import {
  normalizeAdapterName, parseRpcUrls, rpcCandidates, displayRpcUrl, friendlyError,
} from '../core/network.js';
import { listWallets, saveWallet, unlockWallet, walletPath } from './keystore.js';
import { loadState, saveState, snapshotSim, restoreSim, normalizeSettings, exportSettings, importSettings } from './state.js';
import { qrAscii } from './qr.js';
import { spawn, execFileSync } from 'node:child_process';
import { CURRENT_VERSION, checkLatest, pickAsset, downloadVerified, restartCommand, verifyEmbeddedVersion, installExecutable, isPackagedExecutable, recordUpdateState, restartArgs } from '../core/update.js';
import {
  C, renderCreateWallet, renderModePicker, renderPassword, renderForgot, renderSeedBackup, renderUnsealAnim,
  renderMain, formatMoney, paletteLines, paletteRows, deckInnerWidth, setTheme, loadingLabel, txLink, addrLink, linkifyTx, PALETTE_GROUPS, reviewLines, PALETTE_FLAT, trunc, pad, wrapText, fieldLine, fieldLines, fitFrame, stripAnsi, visLen, LOGO_MINI, deckCapacity,
} from './render.js';

const paint = (c, s) => `${c}${s}${C.reset}`;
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
        const mouse = buf.match(/^\x1b\[<(\d+);(\d+);(\d+)([Mm])/);
        if (mouse) {
          buf = buf.slice(mouse[0].length);
          keys.push({ mouse: { button: Number(mouse[1]), x: Number(mouse[2]), y: Number(mouse[3]), press: mouse[4] === 'M' } });
          continue;
        }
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

/** Deterministic local agent-command parser (no LLM). Returns
 *  {action, amount?, recipient?, auditorAction?, note} or {error}. */
export function parseAgentCommand(text) {
  const raw = String(text || '').trim();
  const parts = raw.split(/\s+/).filter(Boolean);
  if (!parts.length) return { error: 'type a command, e.g. shield 100 — or help' };
  const cmd = parts[0].toLowerCase();
  const addr = parts.find((x) => ADDRESS_RE.test(x));
  const numTok = parts.slice(1).find((x) => /^\d+(\.\d+)?$/.test(x));
  const amount = numTok === undefined ? null : Number(numTok);
  const needAmount = (verb) => (amount === null || !(amount > 0)
    ? { error: `${verb} needs a positive amount, e.g. ${verb} 100` } : null);
  if (['shield', 'seal', 'wrap'].includes(cmd)) {
    return needAmount(cmd) || { action: 'wrap', amount, note: `agent: seal ${amount} cUSDT (public -> confidential)` };
  }
  if (['unseal', 'unwrap'].includes(cmd)) {
    return needAmount(cmd) || { action: 'unwrap', amount, note: `agent: unseal ${amount} cUSDT (confidential -> public)` };
  }
  if (cmd === 'send' || cmd === 'transfer') {
    const bad = needAmount(cmd); if (bad) return bad;
    if (!addr) {
      const nameTok = parts.slice(1).find((x) => !/^\d+(\.\d+)?$/.test(x) && x.toLowerCase() !== 'to');
      if (nameTok) return { action: 'send', amount, recipientName: nameTok, note: `agent: send ${amount} cUSDT to ${nameTok} (address book)` };
      return { action: 'send', amount, needsRecipient: true, note: `agent: send ${amount} cUSDT — recipient address needed` };
    }
    return { action: 'send', amount, recipient: addr, note: `agent: send ${amount} cUSDT to ${addr}` };
  }
  if (['leak-check', 'leakcheck', 'leak'].includes(cmd)) {
    return needAmount('leak-check') || { action: 'leak', amount, note: `agent: leak-check a planned send of ${amount}` };
  }
  if (cmd === 'guard') {
    const sub = (parts[1] || '').toLowerCase();
    if (sub === 'remaining') return { action: 'guard-remaining', note: 'agent: guard remaining daily budget (decrypted by owner)' };
    if (sub === 'operator') return { action: 'guard-operator', amount: amount ?? 1, note: `agent: authorize GuardV2 operator for ${amount ?? 1} day(s)` };
    if (['cap', 'budget'].includes(sub)) {
      return needAmount(`guard ${sub}`) || { action: `guard-${sub}`, amount, note: `agent: set encrypted guard ${sub} ${amount} (enforced on-chain, overspend transfers 0)` };
    }
    if (['agent', 'auditor'].includes(sub)) {
      if (!addr) return { error: `guard ${sub} needs an address, e.g. guard ${sub} 0x…` };
      return { action: `guard-${sub}`, recipient: addr, note: `agent: guard ${sub} ${addr}` };
    }
    if (sub === 'spend') {
      const bad = needAmount('guard spend'); if (bad) return bad;
      if (addr) return { action: 'guard-spend', amount, recipient: addr, note: `agent: guard spend ${amount} to ${addr} (cap+budget enforced, overspend = 0)` };
      const nameTok = parts.slice(2).find((x) => !/^\d+(\.\d+)?$/.test(x) && x.toLowerCase() !== 'to');
      if (nameTok) return { action: 'guard-spend', amount, recipientName: nameTok, note: `agent: guard spend ${amount} to ${nameTok} (address book)` };
      return { error: 'guard spend needs a recipient, e.g. guard spend 0x… 50' };
    }
    return { error: 'guard needs cap|budget|operator|agent|spend|remaining|auditor, e.g. guard cap 250' };
  }
  if (['book', 'contacts', 'addressbook'].includes(cmd)) {
    const sub = (parts[1] || 'list').toLowerCase();
    if (sub === 'list') return { action: 'book-list', note: 'agent: show address book' };
    if (sub === 'add') {
      const name = parts[2];
      if (!name || !addr) return { error: 'book add needs name and address, e.g. book add alice 0x…' };
      return { action: 'book-add', recipient: addr, recipientName: name, note: `agent: address book add ${name} ${addr}` };
    }
    if (['remove', 'delete', 'rm'].includes(sub)) {
      if (!parts[2]) return { error: 'book remove needs a name, e.g. book remove alice' };
      return { action: 'book-remove', recipientName: parts[2], note: `agent: address book remove ${parts[2]}` };
    }
    return { error: 'book needs list|add|remove, e.g. book add alice 0x…' };
  }
  if (cmd === 'auditor') {
    const sub = (parts[1] || '').toLowerCase();
    if (!['grant', 'view', 'revoke', 'status'].includes(sub)) return { error: 'auditor needs grant|view|revoke|status, e.g. auditor grant 0x…' };
    if (!addr) return { error: `auditor ${sub} needs an address, e.g. auditor ${sub} 0x…` };
    return { action: 'auditor', recipient: addr, auditorAction: sub, note: `agent: auditor ${sub} ${addr} (view-only, cannot spend)` };
  }
  if (['mint', 'faucet'].includes(cmd)) {
    const amt = amount === null ? 100 : amount;
    if (!(amt > 0)) return { error: 'faucet amount must be positive, e.g. faucet 100' };
    return { action: 'mint', amount: amt, note: `agent: mint ${amt} USDCMock (live faucet, one click)` };
  }
  if (['balance', 'balances'].includes(cmd)) return { action: 'balance', note: 'agent: show balances' };
  if (['ledger', 'history', 'trail'].includes(cmd)) {
    const query = parts.slice(1).join(' ');
    return { action: 'ledger', query, note: `agent: show ledger trail${query ? ` matching "${query}"` : ''}` };
  }
  if (cmd === 'policy') return { action: 'policy', note: 'agent: show spend-guard policy' };
  if (cmd === 'help') return { action: 'help', note: 'agent: command help' };
  if (cmd === 'live') return { action: 'live', note: 'agent: switch to Zama LIVE (BSC testnet)' };
  if (['simulation', 'local'].includes(cmd)) return { action: 'simulation', note: 'agent: switch to LOCAL SIMULATION' };
  return { error: `unknown command "${cmd}" — try help` };
}
export const AGENT_EXAMPLES = [
  'balance', 'mint 100', 'faucet 100', 'shield 100', 'seal 100', 'send 0x… 50', 'send alice 50', 'unseal 200', 'unwrap 200',
  'guard cap 250', 'guard budget 70', 'guard operator 1', 'guard agent 0x…', 'guard spend 0x… 50', 'guard remaining', 'guard auditor 0x…',
  'leak-check 137.5', 'auditor grant 0x…', 'auditor view 0x…', 'auditor revoke 0x…', 'auditor status 0x…',
  'ledger', 'history wrap', 'book', 'book add alice 0x…', 'book remove alice', 'policy', 'live', 'simulation', 'help',
];
/** Chat chips = exactly the help examples (single source, never drift).
 *  Chips with … fill the input for editing; complete chips run on Enter. */
export const AGENT_CHIPS = AGENT_EXAMPLES.map((label) => ({
  label, fill: label.replace('0x…', '0x'), complete: !label.includes('…'),
}));

export async function runTui({ adapterName = 'local' } = {}) {
  let currentAdapter = adapterName === 'zama' ? 'zama' : 'local';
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
    balances: null, gas: adapterName === 'zama' ? '— gwei' : '— local', tbnb: adapterName === 'zama' ? '…' : 'simulation', sync: 'local', relayer: 'relayer ○',
    deck: 'balances', paletteSel: 0, form: null, review: null, info: [],
    activity: [], selectedActivity: 0, progress: 100, progressLabel: 'Ready',
    tick: 0, rpcUrl: ZAMA_BSC_TESTNET.rpcUrl, rpcUrls: [ZAMA_BSC_TESTNET.rpcUrl], rpcAttempts: [],
    addressBook: [], addressBookSel: 0, liveKey: null, agentText: '', agentNote: '', helpScroll: 0, infoScroll: 0, infoSel: 0, infoRef: null, chat: [], chipSel: 0, chipFocus: false, lastActivityAt: Date.now(), autoLockMin: 5, ledgerFilter: '', filterText: null, busy: false, hover: null, btnFocus: 0, exportStage: 'menu', exportSeed: '', animFrame: 0, pendingMnemonic: '', prevDeck: 'balances', toast: '', toastOk: true, toastUntil: 0, balanceHistory: [], theme: 'phosphor', refreshSec: 15, lastRefreshAt: 0,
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
    else if (s.screen === 'password' || s.screen === 'unlock') {
      const ids = s.screen === 'unlock' ? ['unseal', 'forgot', 'back'] : ['seal', 'back'];
      frame = renderPassword({ ...s, unlock: s.screen === 'unlock', btnFocusId: ids[s.btnFocus % ids.length] }, w, h);
    }
    else if (s.screen === 'unsealing') frame = renderUnsealAnim(s, w, h);
    else if (s.screen === 'forgot') frame = renderForgot({ ...s, btnFocusId: ['restore-seed', 'back'][s.btnFocus % 2] }, w, h);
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

  const isAgentHelp = () => stripAnsi(s.info?.[0] || '') === 'AGENT COMMANDS';
  function ensureInfo() {
    if (s.infoRef !== s.info) { s.infoRef = s.info; s.infoScroll = 0; s.infoSel = 0; }
  }
  function infoViewport() {
    return Math.max(2, deckCapacity(out.columns || 80, out.rows || 24, s.activity?.length || 0, Date.now() < s.toastUntil ? s.toast : '') - 1);
  }
  function scrollInfo(delta) {
    ensureInfo();
    if (isAgentHelp()) {
      s.infoSel = Math.max(0, Math.min(AGENT_EXAMPLES.length - 1, (s.infoSel || 0) + delta));
    } else {
      s.infoScroll = Math.max(0, (s.infoScroll || 0) + delta);
    }
  }
  async function useAgentExample(i) {
    const chip = AGENT_CHIPS[i]; if (!chip) return draw();
    s.infoSel = i; s.deck = 'agent'; s.agentText = chip.fill; s.chipSel = i; s.chipFocus = false; s.error = '';
    if (chip.complete) return runAgentCommand();
    return draw();
  }

  function deckLines(inner) {
    if (s.deck === 'palette') return paletteLines(s.paletteSel, inner, (out.rows || 24) < 30);
    if (s.deck === 'review' && s.review) return reviewLines(s.review, inner);
    if (s.deck === 'form' && s.form) {
      const lines = [paint(C.bold, s.form.title), ''];
      s.form.fields.forEach((f, i) => {
        const val = f.value || paint(C.placeholder, f.placeholder || '');
        lines.push(...fieldLines(f.label, val, i === s.form.focus, inner));
      });
      const hints = {
        send: 'Encrypted amount. Guard cap ' + policy.capPerTx + '/tx; over ' + policy.requireAuditAbove + ' set Auditor y. Seal funds first if confidential is low.',
        wrap: 'Moves public USDCMock into your confidential (encrypted) balance.',
        unwrap: 'Moves confidential balance back to public USDCMock.',
        mint: 'Live faucet: mints testnet USDCMock to your wallet. Needs tBNB gas.',
        auditor: 'Grant = view-only balance decrypt for that address. They cannot spend.',
        leak: 'Scores metadata leakage for a planned send. Nothing moves. Result opens actions: send / edit / back.',
        policy: 'Edit caps, then Action: apply (local pre-broadcast), test, cap, budget, remaining. cap/budget go to seal-check review first.',
        'leak-result': 'Type action send, edit, or back, then Enter. Send opens the sealed-send form prefilled.',
        settings: 'Theme phosphor/amber/magenta/cyan · Refresh sec 0=off · Action apply, rpc-test, export (copies JSON), import (paste JSON), or lock. Adapter live/zama or local/simulation/sim.',
        'export-seed': 'Seed is shown once after passphrase confirmation. Never share it.',
        'addressbook-add': 'Saved recipients only — adding an address sends nothing.',
      };
      if (hints[s.form.action]) lines.push(...wrapText(paint(C.dim, hints[s.form.action]), inner));
      lines.push(...wrapText(paint(C.dim, 'type to edit · ↑↓/Tab field · ^U clear · Enter continue · Esc/← back · ? help'), inner));
      if (s.error) lines.push(...wrapText(paint(C.red, s.error), inner));
      return lines;
    }
    if (s.deck === 'addressbook') {
      const lines = [paint(C.bold, 'ADDRESS BOOK'), ''];
      if (!s.addressBook.length) lines.push(paint(C.dim, '(empty — press a to add a recipient)'));
      const maxRows = Math.max(3, (out.rows || 24) - 12);
      let start = Math.max(0, Math.min(s.addressBookSel - Math.floor(maxRows / 2),
        Math.max(0, s.addressBook.length - maxRows)));
      s.addressBook.slice(start, start + maxRows).forEach((e, i) => {
        const idx = start + i;
        const line = pad(`${idx + 1}. ${e.name ? e.name + '  ' : ''}${e.address}`, inner);
        lines.push(idx === s.addressBookSel ? paint(C.selBg, line) : trunc(line, inner));
      });
      lines.push(...wrapText(paint(C.dim, '↑↓ select · Enter send to selected · a add · d delete · Esc/← back'), inner));
      return lines;
    }
    if (s.deck === 'exit') {
      const btn = (id, label, bg) => paint(s.hover === id || ['exit-y', 'exit-n'][s.btnFocus % 2] === id ? C.selBg : bg, ` ${label} `);
      return [...LOGO_MINI.map((l, i) => paint(i === 3 ? C.amber : C.green, l)), '',
        paint(C.bold, 'Exit FHErminal?'),
        paint(C.dim, 'Vault stays sealed on disk. Amounts encrypted, addresses honest.'), '',
        `${btn('exit-y', '[ y Yes ]', C.redBg)}  ${btn('exit-n', '[ n No ]', C.greenBg)}`,
        paint(C.dim, 'y exit · n/Esc/← back · ←→ choose · Enter select · click buttons')];
    }
    if (s.deck === 'export') {
      const btn = (id, label, bg) => paint(s.hover === id || ['export-seed', 'copy-address', 'export-back'][s.btnFocus % 3] === id ? C.selBg : bg, ` ${label} `);
      const lines = [paint(C.bold, 'EXPORT WALLET'), '',
        `address   ${s.address ? addrLink(s.address) : '—'}`,
        ...(s.address && (out.rows || 24) >= 34 ? ['', ...qrAscii(s.address).map((l) => paint(C.white, l)), paint(C.dim, 'scan to copy the address')] : []),
        ...wrapText(`keystore  ${s.walletFile || '(none — unlock a vault first)'}`, inner), ''];
      if (s.exportStage === 'seed' && s.exportSeed) {
        lines.push(paint(C.amber, 'SEED PHRASE — anyone with these words controls the vault:'),
          ...wrapText(paint(C.white, s.exportSeed), inner), '',
          `${btn('copy-export-seed', '[ Copy seed ]', C.amberBg)}  ${btn('export-back', '[ Back ]', C.redBg)}`,
          paint(C.dim, 'c copy · Esc/← back · clear clipboard after backup'));
      } else {
        lines.push(`${btn('export-seed', '[ Export seed ]', C.amberBg)}  ${btn('copy-address', '[ Copy address ]', C.greenBg)}  ${btn('export-back', '[ Back ]', C.redBg)}`,
          paint(C.dim, '←→ choose · Enter select · e seed · c copy address · Esc/← back'),
          paint(C.dim, 'Seed export asks for your passphrase first. Private key is never shown.'));
      }
      if (s.error) lines.push(paint(C.red, s.error));
      return lines;
    }
    if (s.deck === 'wallets') {
      const lines = [paint(C.bold, 'SWITCH WALLET'), ''];
      existing.forEach((w, i) => {
        const line = pad(`${w.name}  ${w.address || ''}${w.name === s.walletName ? '  (active)' : ''}`, inner);
        lines.push(i === s.unlockIndex ? paint(C.selBg, line) : trunc(line, inner));
      });
      lines.push('', paint(C.dim, '↑↓ select · Enter unlock selected · Esc/← back'));
      return lines;
    }
    if (s.deck === 'agent') {
      // Budget to the deck height renderMain will actually show, so the
      // input line is ALWAYS visible: header + latest chat (auto-scroll
      // to bottom) + a window of chip rows around the selected chip +
      // fixed input/hint at the bottom.
      const rows = out.rows || 24; const cols = out.columns || 120;
      const wide = cols >= 100;
      const deckMax = wide ? Math.max(3, rows - 11)
        : Math.max(3, (rows - 1) - 7 - (rows >= 28 ? 4 : 0) - (rows >= 28 ? 2 : 0));
      const header = [paint(C.bold, 'AGENT CHAT'),
        ...wrapText(paint(C.dim, 'pick a chip or type a command — same seal check before anything moves'), inner)];
      const input = ['', paint(C.amber, '> ') + (s.agentText || paint(C.placeholder, 'type a command…')) + '▌',
        ...wrapText(paint(C.dim, 'Enter send · Tab chips/input · ←→↑↓ pick chip · click chip · Esc/← back'), inner)];
      // Chips wrap into rows; show a window containing the selected chip.
      const chipRows = []; let row = ''; let rowW = 0; let selRow = 0;
      AGENT_CHIPS.forEach((chip, i) => {
        const label = `[ ${chip.label} ]`;
        const cell = i === s.chipSel && s.chipFocus ? paint(C.selBg, label) : paint(C.amber, label);
        if (row && rowW + 1 + label.length > inner) { chipRows.push(row); row = cell; rowW = label.length; }
        else { row = row ? `${row} ${cell}` : cell; rowW += (rowW ? 1 : 0) + label.length; }
        if (i === s.chipSel) selRow = chipRows.length;
      });
      if (row) chipRows.push(row);
      const chipBudget = Math.max(1, Math.min(3, deckMax - header.length - input.length - 2));
      const chipStart = Math.max(0, Math.min(selRow - Math.floor(chipBudget / 2),
        Math.max(0, chipRows.length - chipBudget)));
      const chips = chipRows.slice(chipStart, chipStart + chipBudget);
      // Chat history: every message wrapped, latest lines win (scroll down).
      const histLines = [];
      if (!(s.chat || []).length) histLines.push(paint(C.dim, 'agent: hi — try a chip below, or type e.g. shield 100'));
      for (const m of s.chat || []) {
        histLines.push(...wrapText(m.who === 'you' ? paint(C.white, `you: ${m.text}`) : paint(C.green, `agent: ${linkifyTx(m.text)}`), inner));
      }
      const histBudget = Math.max(1, deckMax - header.length - chips.length - input.length - 1);
      return [...header, ...histLines.slice(-histBudget), '', ...chips, ...input].slice(0, deckMax);
    }
    if (s.deck === 'shortcuts') return shortcutLines(inner);
    if (s.deck === 'help') {
      const all = [
        paint(C.bold, 'HOW FHERMINAL WORKS'), '',
        paint(C.amber, 'LOCAL SIMULATION vs ZAMA LIVE'),
        'Simulation: practice mode, no network, fake balances, nothing on-chain.',
        'ZAMA LIVE: real BSC testnet (chain 97) transactions, amounts encrypted',
        'with Zama FHE. Addresses and timing stay public — amounts do not.',
        'Switch: : command deck -> LIVE on/off, or Settings -> Adapter = live/zama,',
        'RPC endpoints are tried in order with built-in fallbacks; the live',
        'screen shows which endpoint is in use.',
        'or agent command: live. The label only says LIVE after live balances read.',
        '',
        paint(C.amber, 'THE FLOW: SEAL -> SEND -> UNSEAL'),
        '1. Faucet / mint (live) gets USDCMock. tBNB pays gas — watch the tBNB',
        '   line in the rail; 0 tBNB means transactions cannot broadcast.',
        '2. Seal funds moves public USDCMock into your confidential balance.',
        '3. Send sealed pays someone with the amount encrypted.',
        '4. Unseal funds moves confidential back to public.',
        '',
        paint(C.amber, 'GUARD, AUDIT, LEAK-CHECK'),
        `Spend guard caps: per-tx ${policy.capPerTx}, daily ${policy.dailyCap}. Over the cap = rejected`,
        'before anything is built. Sends over ' + policy.requireAuditAbove + ' need auditor disclosure (y).',
        'Auditor grant = view-only decrypt of your balance; they cannot spend.',
        'Leak-check scores metadata risk (timing, amount match, address reuse).',
        '',
        paint(C.amber, 'AGENT COMMANDS (a)'),
        AGENT_EXAMPLES.join('  ·  '),
        'Deterministic parser, same seal check + Enter confirmation.',
        '',
        paint(C.amber, 'AUTO-UPDATE (z)'),
        `Press z in navigate to check GitHub for a newer release (you run v${CURRENT_VERSION}).`,
        'A newer build downloads automatically with a percentage, its SHA-256',
        'is verified against the digest GitHub publishes, then FHErminal',
        'restarts into the new version. No checksum match = nothing installs.',
        '',
        paint(C.amber, 'FORGOT PASSPHRASE'),
        'It cannot be reset. Restore the vault from your 12-word seed phrase',
        '(unlock screen -> Forgot passphrase); the old vault file stays untouched.',
        '',
        paint(C.dim, '↑↓ scroll · Esc/← back · : command deck'),
      ];
      const maxRows = Math.max(5, (out.rows || 24) - 10);
      const start = Math.min(s.helpScroll || 0, Math.max(0, all.length - maxRows));
      return all.slice(start, start + maxRows).flatMap((l) => wrapText(l, inner));
    }
    if (s.deck === 'info') {
      ensureInfo();
      const agentHelp = isAgentHelp();
      const lines = s.info.flatMap((l, i) => {
        if (!l) return [''];
        if (agentHelp && i >= 2 && i < 2 + AGENT_EXAMPLES.length) {
          const sel = i - 2 === (s.infoSel || 0);
          const label = `${sel ? '▸' : ' '} ${AGENT_EXAMPLES[i - 2]}`;
          return [sel ? paint(C.selBg, pad(label, inner)) : paint(C.amber, label)];
        }
        return wrapText(l, inner);
      });
      const viewport = infoViewport();
      const maxScroll = Math.max(0, lines.length - viewport);
      if (agentHelp) {
        const selLine = 2 + (s.infoSel || 0);
        if (selLine < s.infoScroll) s.infoScroll = selLine;
        if (selLine >= s.infoScroll + viewport) s.infoScroll = selLine - viewport + 1;
      }
      s.infoScroll = Math.max(0, Math.min(s.infoScroll || 0, maxScroll));
      const hint = agentHelp
        ? '↑↓/wheel scroll · Enter/click use command · Esc/← back · : command deck'
        : '↑↓/wheel scroll · Enter page down · Esc/← back · : command deck';
      return [...lines.slice(s.infoScroll, s.infoScroll + viewport),
        paint(C.dim, trunc(hint + (maxScroll ? ` · ${s.infoScroll + 1}-${Math.min(lines.length, s.infoScroll + viewport)}/${lines.length}` : ''), inner))];
    }
    const b = s.balances || {};
    return [
      'BALANCES', '',
      `  confidential  ${formatMoney(b.confidential)}  (amount encrypted)`,
      `  public        ${formatMoney(b.public)}  (visible on-chain)`,
      '', `  adapter       ${s.adapterLabel}`,
      ...(currentAdapter === 'zama' ? [`  rpc           ${displayRpcUrl(s.rpcUrl)}`] : []),
      ...wrapText(`  policy        per-tx ${policy.capPerTx} · daily ${policy.dailyCap} · audit > ${policy.requireAuditAbove}`, inner),
      ...(s.filterText !== null ? ['', paint(C.amber, 'filter ledger: ') + s.filterText + '▌'] : []),
      ...(s.ledgerFilter ? [paint(C.dim, `ledger filter: "${s.ledgerFilter}" (/ to edit, Esc in filter clears)`)] : []),
      '', paint(C.amber, ': ' + 'command deck'.slice(0, 1 + ((s.tick || 0) % 12)) + '▌'),
      paint(C.dim, 'sealed actions, guard checks and leak-check before anything moves'),
      '', paint(C.green, '[GUARD ARMED]'), paint(C.dim, 'per-tx cap and auditor disclosure enforced pre-broadcast'),
    ];
  }

  function mainState(w) {
    const inner = deckInnerWidth(w); // exact renderMain deck inner width
    const titles = { palette: 'command deck', addressbook: 'address book', form: 'cipher deck', review: 'seal check', agent: 'agent', help: 'help', shortcuts: 'shortcuts' };
    return {
      name: s.walletName, address: s.address,
      handle: s.balances?.confidentialHandle, network: 'BSC Testnet',
      sync: s.sync, gas: s.gas, tbnb: s.tbnb, relayer: s.relayer, adapterLabel: s.adapterLabel,
      balances: s.displayBalances || s.balances, deckTitle: `${titles[s.deck] || 'cipher deck'}  [ ← Back ]`,
      deckLines: deckLines(inner),
      activity: s.ledgerFilter
        ? s.activity.filter((a) => `${a.type} ${a.status} ${a.recipient || ''} ${a.id}`.toLowerCase().includes(s.ledgerFilter.toLowerCase()))
        : s.activity,
      selectedActivity: s.selectedActivity,
      lockIn: s.autoLockMin > 0 && s.screen === 'main'
        ? `${Math.max(0, Math.ceil((s.autoLockMin * 60000 - (Date.now() - s.lastActivityAt)) / 1000))}s`
        : '',
      progress: s.progress, status: s.progressLabel, loading: Boolean(s.loadingAction), tick: s.tick, hover: s.hover,
      balanceHistory: s.balanceHistory,
      guardCap: policy.dailyCap,
      guardUsed: s.activity.filter((a) => ['send', 'guard-spend'].includes(a.type)).reduce((n, a) => n + (Number(a.amount) || 0), 0),
      toast: Date.now() < s.toastUntil ? s.toast : '', toastOk: s.toastOk,
      btnFocusId: ['export-seed', 'copy-address', 'export-back'][s.btnFocus % 3],
    };
  }

  function persist() {
    if (!s.walletName && !s.name) return;
    saveState(s.walletName || s.name, {
      sim: currentAdapter === 'local' ? snapshotSim(s.adapter) : (loadState(s.walletName || s.name)?.sim ?? null),
      addressBook: s.addressBook,
      settings: normalizeSettings({ theme: s.theme, refreshSec: s.refreshSec,
        autoLockMin: s.autoLockMin, adapter: currentAdapter, rpcUrls: s.rpcUrls }),
    });
  }
  function resolveRecipient(v) {
    if (ADDRESS_RE.test(v || '')) return v;
    const hit = s.addressBook.find((e) => e.name && e.name.toLowerCase() === String(v || '').toLowerCase());
    return hit ? hit.address : v;
  }

  async function refresh() {
    s.activity = [...(s.adapter.history || [])].reverse();
    try {
      s.balances = await s.adapter.balances();
      if (Number.isFinite(s.balances?.confidential)) s.balanceHistory = [...s.balanceHistory, s.balances.confidential].slice(-24);
      if (s.balances.address) s.address = s.balances.address;
      if (s.balances.rpcUrl) s.rpcUrl = s.balances.rpcUrl;
      if (s.balances.rpcAttempts) s.rpcAttempts = s.balances.rpcAttempts;
    } catch (e) {
      s.info = [paint(C.red, 'BALANCE READ FAILED'), '', ...friendlyError(e, { context: 'balance refresh' }).lines];
      if (s.deck === 'balances') s.deck = 'info';
    }
    s.activity = [...(s.adapter.history || [])].reverse();
    // Count-up: tween displayed balances toward real values in small steps.
    const target = s.balances || {};
    const from = s.displayBalances || { public: 0, confidential: 0 };
    let step = 0;
    clearInterval(s.countTimer);
    s.countTimer = setInterval(() => {
      step += 1;
      const k = Math.min(1, step / 8);
      s.displayBalances = { ...target,
        public: typeof target.public === 'number' ? from.public + (target.public - from.public) * k : target.public,
        confidential: typeof target.confidential === 'number' ? from.confidential + (target.confidential - from.confidential) * k : target.confidential };
      if (k >= 1) clearInterval(s.countTimer);
      if (s.screen === 'main') draw();
    }, 60);
    s.countTimer.unref?.();
    draw();
  }

  async function fetchGas() {
    // Local simulation makes NO network calls (no IP/address leak to an RPC).
    if (currentAdapter !== 'zama' || quitting) return;
    gasAbort?.abort();
    gasAbort = new AbortController();
    const signal = gasAbort.signal;
    const call = async (url, method, params) => {
      const timer = setTimeout(() => gasAbort.abort(), 4000);
      try {
        const r = await fetch(url, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
          signal,
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const j = await r.json();
        if (j.error || j.result === undefined) throw new Error(j.error?.message || 'empty RPC result');
        return j.result;
      } finally { clearTimeout(timer); }
    };
    // Current endpoint first, then preferred + built-in fallbacks.
    const candidates = rpcCandidates([s.rpcUrl, ...s.rpcUrls]);
    let ok = false;
    for (const url of candidates) {
      if (quitting || signal.aborted) return;
      try {
        const gwei = Number(BigInt(await call(url, 'eth_gasPrice', []))) / 1e9;
        let tbnb = null;
        if (/^0x[0-9a-fA-F]{40}$/.test(s.address || '')) {
          tbnb = Number(BigInt(await call(url, 'eth_getBalance', [s.address, 'latest']))) / 1e18;
        }
        s.gas = `${gwei.toFixed(3)} / ${(gwei * 2).toFixed(3)} gwei`;
        if (tbnb !== null) s.tbnb = `${tbnb.toFixed(4)} tBNB`;
        s.rpcUrl = url;
        s.sync = 'live'; s.relayer = 'relayer ●';
        ok = true;
        break;
      } catch { /* try next endpoint */ }
    }
    if (!ok && !quitting) { s.gas = 'RPC unreachable'; s.tbnb = 'RPC down'; }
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

  /** Switch LOCAL SIMULATION <-> ZAMA LIVE. LIVE label is set ONLY after
   *  live balances actually read back; failure stays simulation + reason. */
  async function switchAdapter(name) {
    if (name === 'local') {
      currentAdapter = 'local';
      s.adapter = new LocalDemoAdapter();
      s.adapterLabel = 'LOCAL SIMULATION';
      s.gas = '— local'; s.tbnb = 'simulation'; s.sync = 'local';
      s.info = ['LOCAL SIMULATION', '', 'No network calls. Balances and receipts are simulated.',
        'Go LIVE anytime: : command deck -> LIVE on/off (Zama BSC testnet).'];
      s.deck = 'info'; await refresh(); draw();
      return true;
    }
    if (!s.liveKey) {
      s.info = [paint(C.red, 'LIVE UNAVAILABLE'), '',
        'Unlock a vault first — the live key is derived from your vault seed (memory only).'];
      s.deck = 'info'; draw(); return false;
    }
    s.progress = 10; s.progressLabel = 'Connecting Zama'; draw();
    const candidate = new ZamaAdapter({ privateKey: s.liveKey, loadEnv: false, rpcUrls: s.rpcUrls });
    try {
      const b = await candidate.balances(); // SDK load + RPC + decrypt path
      currentAdapter = 'zama';
      s.adapter = candidate;
      s.adapterLabel = 'ZAMA BSC TESTNET LIVE';
      s.balances = b; s.displayBalances = b;
      if (b.address) s.address = b.address;
      s.rpcUrl = b.rpcUrl || candidate.rpcUrl;
      s.rpcAttempts = b.rpcAttempts || candidate.rpcAttempts || [];
      const failedBefore = s.rpcAttempts.filter((a) => !a.ok).length;
      s.tbnb = '…';
      s.info = [paint(C.green, 'ZAMA LIVE — BSC testnet (chain 97)'), '',
        `wallet      ${s.address}`,
        `public      ${typeof b.public === 'number' ? formatMoney(b.public) : b.public} USDCMock`,
        `confidential ${typeof b.confidential === 'number' ? formatMoney(b.confidential) : b.confidential}`,
        `rpc         ${displayRpcUrl(s.rpcUrl)}${failedBefore ? ` (fallback after ${failedBefore} failed endpoint${failedBefore > 1 ? 's' : ''})` : ''}`,
        '', 'Real testnet transactions from here: Faucet / mint, Seal funds,',
        'Send sealed, Unseal funds. Amounts encrypted, addresses honest.'];
      s.deck = 'info';
      s.progress = 100; s.progressLabel = 'Ready';
      await refresh(); fetchGas(); draw();
      return true;
    } catch (e) {
      currentAdapter = 'local';
      s.adapter = new LocalDemoAdapter();
      s.adapterLabel = 'LOCAL SIMULATION';
      s.gas = '— local'; s.tbnb = 'simulation';
      const notInstalled = /NOT_INSTALLED|ERR_MODULE_NOT_FOUND|Cannot find (module|package)/.test(e.message);
      s.info = [paint(C.red, 'LIVE NOT STARTED — still LOCAL SIMULATION'), '',
        ...friendlyError(e, { context: 'LIVE connect' }).lines, '',
        ...(notInstalled ? [
          'One install step, in the folder containing FHErminal.exe (or fherminal.mjs):',
          '',
          '  npm install @zama-fhe/sdk@3.9.2 viem@2.58.14',
          '',
          'Then : command deck -> LIVE on/off again. FHErminal detects the SDK',
          'automatically; no restart needed. Needs Node.js >= 22 for npm.',
        ] : ['Retry: : command deck -> LIVE on/off.'])];
      s.deck = 'info';
      s.progress = 100; s.progressLabel = 'Ready';
      await refresh(); draw();
      return false;
    }
  }

  async function enterMain(mnemonic) {
    s.screen = 'main'; s.deck = 'balances';
    s.password = ''; s.firstPassword = ''; s.seed = ''; s.mnemonic = ''; s.error = '';
    if (mnemonic) {
      try {
        const { address, privateKey } = await derive(mnemonic);
        s.address = address;
        s.liveKey = privateKey; // memory only, wiped on lock; never logged
      } catch { s.liveKey = null; }
    }
    const saved = loadState(s.walletName || s.name);
    if (saved) {
      s.addressBook = saved.addressBook;
      const cfg = normalizeSettings(saved.settings);
      s.theme = setTheme(cfg.theme); s.refreshSec = cfg.refreshSec; s.autoLockMin = cfg.autoLockMin;
      if (cfg.rpcUrls.length) { s.rpcUrls = cfg.rpcUrls; s.rpcUrl = cfg.rpcUrls[0]; }
      if (currentAdapter === 'local') restoreSim(s.adapter, saved.sim);
    }
    s.lastActivityAt = Date.now();
    clearInterval(s.idleTimer);
    s.idleTimer = setInterval(() => {
      if (quitting || s.screen !== 'main') return;
      if (s.autoLockMin > 0 && !s.busy && Date.now() - s.lastActivityAt >= s.autoLockMin * 60000) {
        persist(); lockVault(); return;
      }
      draw();
    }, 1000);
    s.idleTimer.unref?.();
    clearInterval(s.autoRefreshTimer);
    s.lastRefreshAt = Date.now();
    s.autoRefreshTimer = setInterval(() => {
      if (quitting || s.screen !== 'main' || currentAdapter !== 'zama' || s.busy) return;
      if (s.refreshSec > 0 && Date.now() - s.lastRefreshAt >= s.refreshSec * 1000) {
        s.lastRefreshAt = Date.now(); refresh(); fetchGas();
      }
    }, 1000);
    s.autoRefreshTimer.unref?.();
    s.progress = 100; s.progressLabel = 'Ready';
    if (currentAdapter === 'zama') await switchAdapter('zama');
    else { await refresh(); }
    fetchGas();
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
    s.form = null; s.review = null; s.info = []; s.activity = []; s.exportSeed = ''; s.exportStage = 'menu'; s.btnFocus = 0;
    s.balances = null; s.selectedActivity = 0; s.error = ''; s.liveKey = null;
    s.addressBook = []; s.addressBookSel = 0;
    s.adapter = new LocalDemoAdapter();
    s.adapterLabel = currentAdapter === 'zama' ? 'ZAMA (unlock wallet first)' : 'LOCAL SIMULATION';
    s.gas = currentAdapter === 'zama' ? '— gwei' : '— local'; s.tbnb = currentAdapter === 'zama' ? '…' : 'simulation';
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
        { key: 'recipient', label: 'Recipient', value: '', placeholder: '0x recipient address (40 hex)' },
        { key: 'amount', label: 'Amount', value: '', placeholder: '0.00 cUSDT' },
        { key: 'auditor', label: 'Auditor? y/n', value: '', placeholder: 'n (type y for disclosure)' }] },
      wrap: { title: 'SEAL FUNDS public -> confidential', fields: [{ key: 'amount', label: 'Amount', value: '', placeholder: '0.00 cUSDT' }] },
      unwrap: { title: 'UNSEAL FUNDS confidential -> public', fields: [{ key: 'amount', label: 'Amount', value: '', placeholder: '0.00 cUSDT' }] },
      auditor: { title: 'AUDITOR selective disclosure (view-only)', fields: [
        { key: 'recipient', label: 'Auditor', value: '', placeholder: '0x auditor address (40 hex)' },
        { key: 'action', label: 'Grant/view', value: '', placeholder: 'grant or view' }] },
      leak: { title: 'LEAK-CHECK planned send', fields: [
        { key: 'amount', label: 'Amount', value: '', placeholder: '0.00 cUSDT' },
        { key: 'recipient', label: 'Recipient', value: '', placeholder: 'optional 0x address or book name' },
        { key: 'minutes', label: 'Min since wrap', value: '', placeholder: 'optional, e.g. 5' },
        { key: 'privateRpc', label: 'Private RPC? y/n', value: '', placeholder: 'n = public RPC' }] },
      policy: { title: 'SPEND GUARD — edit + action', fields: [
        { key: 'capPerTx', label: 'Per-tx cap', value: String(policy.capPerTx) },
        { key: 'dailyCap', label: 'Daily cap', value: String(policy.dailyCap) },
        { key: 'auditAbove', label: 'Audit above', value: String(policy.requireAuditAbove) },
        { key: 'allowlist', label: 'Allowlist', value: policy.allowlist.join(','), placeholder: 'blank = any, or 0x…,0x…' },
        { key: 'testRecipient', label: 'Test recipient', value: '', placeholder: 'for Action=test' },
        { key: 'testAmount', label: 'Test amount', value: '', placeholder: 'for Action=test' },
        { key: 'auditor', label: 'Auditor? y/n', value: '', placeholder: 'for Action=test' },
        { key: 'action', label: 'Action', value: 'apply', placeholder: 'apply | test | cap | budget | remaining' }] },
      settings: { title: 'SETTINGS — theme / refresh / lock / RPC', fields: [
        { key: 'adapter', label: 'Adapter', value: '', placeholder: currentAdapter === 'zama' ? 'zama/live — type local/simulation/sim for simulation' : 'local/simulation/sim — type zama/live for LIVE' },
        { key: 'rpc', label: 'RPC URL', value: s.rpcUrls.join(',') },
        { key: 'theme', label: 'Theme', value: s.theme, placeholder: 'phosphor | amber | magenta | cyan' },
        { key: 'refresh', label: 'Refresh sec', value: String(s.refreshSec), placeholder: '0 = off, 5-300 live auto-refresh' },
        { key: 'autolock', label: 'Auto-lock min', value: String(s.autoLockMin), placeholder: '0 = off, max 120' },
        { key: 'action', label: 'Action', value: 'apply', placeholder: 'apply | rpc-test | export | import | lock' },
        { key: 'importJson', label: 'Import JSON', value: '', placeholder: 'paste exported settings JSON for Action=import' }] },
      mint: { title: 'MINT USDCMock (live faucet)', fields: [{ key: 'amount', label: 'Amount', value: '', placeholder: '0.00 USDCMock' }] },
      'export-seed': { title: 'EXPORT SEED — confirm passphrase', fields: [{ key: 'passphrase', label: 'Passphrase', value: '', placeholder: 'vault passphrase' }] },
      'addressbook-add': { title: 'ADDRESS BOOK — add recipient', fields: [
        { key: 'name', label: 'Name', value: '', placeholder: 'e.g. alice' },
        { key: 'recipient', label: 'Address', value: '', placeholder: '0x recipient address (40 hex)' }] },
    };
    if (forms[action]) { s.form = { action, focus: 0, ...forms[action] }; s.deck = 'form'; return draw(); }
    if (action === 'live') {
      return switchAdapter(currentAdapter === 'zama' ? 'local' : 'zama');
    } else if (action === 'faucet') {
      if (currentAdapter === 'zama') {
        // One-click faucet: straight to seal check for 100 USDCMock.
        s.form = { action: 'mint', focus: 0, title: 'MINT USDCMock (live faucet)',
          fields: [{ key: 'amount', label: 'Amount', value: '100' }] };
        s.agentReviewNote = 'faucet: mint 100 USDCMock (one click, live)';
        return submitForm();
      }
      s.info = ['FAUCET INFO (BSC testnet, chain 97)', '',
        'tBNB: official BNB Chain testnet faucet (captcha/mainnet-balance gated).',
        'USDCMock: mint is permissionless — go LIVE to mint from here:',
        ': command deck -> LIVE on/off, then Faucet / mint.',
        `USDCMock   ${ZAMA_BSC_TESTNET.usdcMockUnderlying}`,
        `cUSDCMock  ${ZAMA_BSC_TESTNET.cUSDCMock}`,
        `your addr  ${s.address || '—'}`];
      s.deck = 'info';
    } else if (action === 'wallets') {
      refreshExisting(s.walletFile); s.deck = 'wallets';
    } else if (action === 'help') {
      s.deck = 'help'; s.helpScroll = 0;
    } else if (action === 'agent') {
      s.deck = 'agent'; s.agentText = ''; s.agentNote = ''; s.error = '';
    } else if (action === 'export') {
      s.deck = 'export'; s.exportStage = 'menu'; s.exportSeed = ''; s.btnFocus = 0;
    } else if (action === 'addressbook') {
      s.deck = 'addressbook';
    } else if (action === 'lock') {
      return lockVault();
    }
    draw();
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Real staged loading: 1% validate -> 20% prepare/encrypt -> 40% submit
  // (creeps to at most 69% while awaiting the adapter/receipt) -> 70%
  // receipt/sync -> 100% done. Never claims 100 before work resolves.
  function setLoading(action, amount, pct, stage) {
    s.loadingAction = action; s.progress = pct;
    s.progressLabel = loadingLabel(action, amount, pct, s.tick || 0);
    s.info = [paint(C.bold + C.amber, s.progressLabel), '',
      paint(C.dim, stage), '',
      paint(C.dim, 'snow/spark bar below tracks the real process — do not close FHErminal.')];
    s.deck = 'info'; draw();
  }
  async function withLoading(action, amount, work) {
    setLoading(action, amount, 1, 'validating seal check…');
    await sleep(120);
    setLoading(action, amount, 20, 'preparing / encrypting amount…');
    await sleep(120);
    setLoading(action, amount, 40, 'submitting — waiting for receipt…');
    const creep = setInterval(() => {
      if (s.progress < 69) { s.tick = (s.tick || 0) + 1; setLoading(action, amount, Math.min(69, s.progress + 3), 'submitting — waiting for receipt…'); }
    }, 400);
    creep.unref?.();
    try { return await work(); } finally { clearInterval(creep); }
  }
  function finishLoading(action, amount, ok = true) {
    s.progress = 100;
    s.progressLabel = ok ? loadingLabel(action, amount, 100, s.tick || 0) : `${loadingLabel(action, amount, 100, s.tick || 0)} failed`;
    draw(); // 100% winter label stays visible briefly, then Ready
    const t = setTimeout(() => { s.loadingAction = null; s.progressLabel = 'Ready'; if (s.screen === 'main') draw(); }, 700);
    t.unref?.();
  }

  async function showAuditorView(address) {
    try {
      const view = await withLoading('auditor-view', 0, () => s.adapter.auditorView(address));
      setLoading('auditor-view', 0, 70, 'receipt received — syncing view…'); finishLoading('auditor-view', 0);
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
      s.info = [paint(C.red, 'AUDITOR VIEW FAILED'), '', ...friendlyError(e, { context: 'auditor view' }).lines];
    }
    s.deck = 'info'; draw();
  }

  async function runAgentCommand() {
    const text = s.agentText.trim();
    const parsed = parseAgentCommand(text);
    s.chat = [...(s.chat || []), { who: 'you', text }].slice(-20);
    s.agentText = '';
    if (parsed.error) {
      s.chat.push({ who: 'agent', text: parsed.error });
      s.error = parsed.error; s.agentNote = ''; return draw();
    }
    s.chat.push({ who: 'agent', text: parsed.note.replace(/^agent: /, '') });
    s.error = ''; s.agentNote = parsed.note;
    const mkForm = (action, fields) => { s.form = { action, focus: 0, title: action.toUpperCase(), fields }; };
    if (parsed.action === 'help') {
      s.info = ['AGENT COMMANDS', '', ...AGENT_EXAMPLES.map((e) => `  ${e}`), '',
        'Every transaction still passes the seal check (guard + leak-check)',
        'and needs Enter confirmation. Simulation/live follows the adapter.'];
      s.deck = 'info'; return draw();
    }
    if (parsed.action === 'balance') {
      await refresh();
      const b = s.balances || {};
      s.info = ['BALANCES', '', `adapter       ${s.adapterLabel}`, `wallet        ${s.address || '—'}`,
        `tBNB          ${s.tbnb}`, `public        ${typeof b.public === 'number' ? formatMoney(b.public) : b.public ?? '—'}`,
        `confidential  ${typeof b.confidential === 'number' ? formatMoney(b.confidential) : b.confidential ?? '—'}`,
        ...(currentAdapter === 'zama' ? [`rpc           ${displayRpcUrl(s.rpcUrl)}`] : [])];
      s.deck = 'info'; return draw();
    }
    if (parsed.action === 'ledger') {
      s.activity = [...(s.adapter.history || [])].reverse();
      s.ledgerFilter = parsed.query || '';
      s.selectedActivity = 0;
      const q = s.ledgerFilter.toLowerCase();
      const rows = s.activity.filter((a) => !q
        || `${a.type} ${a.status} ${a.recipient || ''} ${a.id}`.toLowerCase().includes(q));
      s.info = [`LEDGER TRAIL${q ? ` — search "${parsed.query}"` : ''}`, '',
        ...(rows.length ? rows.slice(0, 10).map((a) => {
          const id = /^0x[0-9a-fA-F]{64}$/.test(a.id || '')
            ? txLink(a.id, a.id.slice(0, 10) + '…' + a.id.slice(-6)) : (a.id || '');
          return `${a.type} ${a.amount} ${a.status}  ${id}`;
        }) : ['(no matching entries)']),
        '', 'Esc/← back, then ↑↓ select in ledger trail and Enter for detail / tx hash.',
        'Search: ledger <word>, e.g. ledger wrap · clear: ledger'];
      s.deck = 'info'; return draw();
    }
    if (parsed.action === 'book-list') {
      s.info = ['ADDRESS BOOK', '', ...(s.addressBook.length
        ? s.addressBook.map((e) => `${e.name || '(unnamed)'}  ${e.address}`) : ['(empty — book add alice 0x…)'])];
      s.deck = 'info'; return draw();
    }
    if (parsed.action === 'book-add') {
      const entry = { name: parsed.recipientName.slice(0, 32), address: parsed.recipient };
      const i = s.addressBook.findIndex((e) => e.address.toLowerCase() === parsed.recipient.toLowerCase());
      if (i >= 0) s.addressBook[i] = entry; else s.addressBook.push(entry);
      persist(); s.chat.push({ who: 'agent', text: `address book: ${entry.name} saved` });
      s.info = ['ADDRESS BOOK', '', `${entry.name}  ${entry.address}`]; s.deck = 'info'; return draw();
    }
    if (parsed.action === 'book-remove') {
      const before = s.addressBook.length;
      s.addressBook = s.addressBook.filter((e) => (e.name || '').toLowerCase() !== parsed.recipientName.toLowerCase());
      persist();
      s.info = ['ADDRESS BOOK', '', s.addressBook.length < before ? `removed ${parsed.recipientName}` : `no entry named ${parsed.recipientName}`];
      s.deck = 'info'; return draw();
    }
    if (parsed.action === 'guard-remaining') {
      try {
        const r = await withLoading('guard-remaining', 0, () => s.adapter.guardRemaining()); setLoading('guard-remaining', 0, 70, 'decrypted — syncing…'); finishLoading('guard-remaining', 0);
        s.info = ['GUARD REMAINING', '', `guard         ${r.guard}`, `remaining     ${r.remainingToday ?? 'not set'}`,
          currentAdapter === 'zama' ? 'Decrypted by owner from encrypted on-chain budget.' : 'SIMULATED — local adapter, no tx hash.'];
      } catch (e) { s.info = [paint(C.red, 'GUARD REMAINING FAILED'), '', ...friendlyError(e, { context: 'guard remaining' }).lines]; }
      s.deck = 'info'; return draw();
    }
    if (parsed.action === 'policy') return startForm('policy');
    if (parsed.action === 'live') return switchAdapter('zama');
    if (parsed.action === 'simulation') return switchAdapter('local');
    if (parsed.action === 'mint' && currentAdapter !== 'zama') {
      s.error = 'mint needs LIVE mode — type: live'; return draw();
    }
    if (parsed.needsRecipient) {
      // Ask for the address: send form with the typed amount kept.
      startForm('send');
      s.form.fields[1].value = String(parsed.amount);
      s.form.focus = 0;
      s.error = 'recipient address needed for send ' + parsed.amount;
      return draw();
    }
    if (parsed.action === 'send') {
      const resolved = parsed.recipient || resolveRecipient(parsed.recipientName || '');
      if (!ADDRESS_RE.test(resolved || '')) {
        s.chat.push({ who: 'agent', text: `no address book entry "${parsed.recipientName}" — add it in Address book first` });
        s.error = `unknown recipient name "${parsed.recipientName}"`;
        return draw();
      }
      mkForm('send', [
        { key: 'recipient', label: 'Recipient', value: resolved },
        { key: 'amount', label: 'Amount', value: String(parsed.amount) },
        { key: 'auditor', label: 'Auditor? y/n', value: '' }]);
    } else if (parsed.action === 'auditor') {
      mkForm('auditor', [
        { key: 'recipient', label: 'Auditor', value: parsed.recipient },
        { key: 'action', label: 'Grant/view/revoke/status', value: parsed.auditorAction }]);
    } else if (parsed.action.startsWith('guard-')) {
      let recipient = parsed.recipient || '';
      if (parsed.recipientName) {
        recipient = resolveRecipient(parsed.recipientName);
        if (!ADDRESS_RE.test(recipient || '')) {
          s.chat.push({ who: 'agent', text: `no address book entry "${parsed.recipientName}" — book add ${parsed.recipientName} 0x… first` });
          s.error = `unknown recipient name "${parsed.recipientName}"`; return draw();
        }
      }
      mkForm(parsed.action, [
        ...(recipient ? [{ key: 'recipient', label: 'Recipient', value: recipient }] : []),
        ...(parsed.amount !== undefined ? [{ key: 'amount', label: 'Amount', value: String(parsed.amount) }] : [])]);
    } else {
      mkForm(parsed.action, [{ key: 'amount', label: 'Amount', value: String(parsed.amount) }]);
    }
    s.agentReviewNote = parsed.note;
    return submitForm();
  }

  async function testRpcEndpoints(urls) {
    const lines = ['RPC TEST — BSC Testnet (chain 97)', ''];
    for (const url of urls) {
      const started = Date.now();
      try {
        const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 4000);
        const call = async (method) => {
          const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: [] }), signal: ctl.signal });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const j = await r.json(); if (j.error || j.result === undefined) throw new Error(j.error?.message || 'empty result');
          return j.result;
        };
        const chain = await call('eth_chainId'); const block = await call('eth_blockNumber');
        clearTimeout(timer);
        lines.push(`${displayRpcUrl(url)}  OK chain ${parseInt(chain, 16)} block ${parseInt(block, 16).toLocaleString('en-US')} ${Date.now() - started}ms`);
      } catch (e) { lines.push(`${displayRpcUrl(url)}  FAIL ${e.name === 'AbortError' ? 'timeout 4s' : e.message}`); }
    }
    lines.push('', 'Built-in public fallbacks are also tried automatically in LIVE mode.');
    s.info = lines; s.deck = 'info'; draw();
  }

  async function submitForm() {
    const v = Object.fromEntries(s.form.fields.map((f) => [f.key, f.value.trim()]));
    if (v.recipient) v.recipient = resolveRecipient(v.recipient);
    const amount = Number(v.amount);
    const action = s.form.action;
    const fail = (msg) => { s.error = msg; draw(); };
    if (action === 'export-seed') {
      if (!s.walletFile) return fail('no keystore vault unlocked');
      try {
        const w = unlockWallet(s.walletFile, v.passphrase);
        s.exportSeed = w.mnemonic; s.exportStage = 'seed'; s.deck = 'export'; s.error = '';
      } catch { return fail('Wrong passphrase — seed stays sealed.'); }
      return draw();
    }
    if (action === 'settings') {
      const rpcList = parseRpcUrls(v.rpc);
      if (!rpcList.length) return fail('RPC URL is required (one URL or comma-separated list)');
      for (const entry of rpcList) {
        let url;
        try { url = new URL(entry); } catch { return fail(`RPC URL is not a valid URL: ${entry.slice(0, 48)}`); }
        if (!/^https?:$/.test(url.protocol)) return fail('RPC URL must be http(s)');
      }
      if (v.autolock) {
        const mins = Number(v.autolock);
        if (!Number.isFinite(mins) || mins < 0 || mins > 120) return fail('auto-lock must be 0-120 minutes');
        s.autoLockMin = mins;
      }
      const theme = (v.theme || s.theme).toLowerCase();
      if (!['phosphor', 'amber', 'magenta', 'cyan'].includes(theme)) return fail('theme must be phosphor, amber, magenta, or cyan');
      const refreshSec = v.refresh === '' || v.refresh === undefined ? s.refreshSec : Number(v.refresh);
      if (!Number.isFinite(refreshSec) || refreshSec < 0 || refreshSec > 300 || (refreshSec > 0 && refreshSec < 5)) {
        return fail('refresh must be 0 (off) or 5-300 seconds');
      }
      const settingAction = (v.action || 'apply').toLowerCase();
      if (!['apply', 'rpc-test', 'export', 'import', 'lock'].includes(settingAction)) {
        return fail('settings action must be apply, rpc-test, export, import, or lock');
      }
      s.theme = setTheme(theme); s.refreshSec = refreshSec; s.lastRefreshAt = Date.now();
      if (settingAction === 'lock') { persist(); return lockVault(); }
      if (settingAction === 'rpc-test') { s.rpcUrls = rpcList; s.rpcUrl = rpcList[0]; persist(); return testRpcEndpoints(rpcList); }
      if (settingAction === 'export') {
        s.rpcUrls = rpcList; s.rpcUrl = rpcList[0]; persist();
        const json = exportSettings({ theme: s.theme, refreshSec: s.refreshSec,
          autoLockMin: s.autoLockMin, adapter: currentAdapter, rpcUrls: s.rpcUrls });
        copyText(json);
        s.info = ['SETTINGS EXPORT', '', 'Copied to clipboard (OSC 52). No seed, passphrase, or key inside:', '',
          ...wrapText(json, 72), '', 'Import: Settings -> Action=import, paste JSON in Import JSON.'];
        s.deck = 'info'; return draw();
      }
      if (settingAction === 'import') {
        let cfg;
        try { cfg = importSettings(v.importJson); } catch (e) { return fail(`import failed: ${e.message}`); }
        s.theme = setTheme(cfg.theme); s.refreshSec = cfg.refreshSec; s.autoLockMin = cfg.autoLockMin;
        if (cfg.rpcUrls.length) { s.rpcUrls = cfg.rpcUrls; s.rpcUrl = cfg.rpcUrls[0]; }
        persist();
        s.info = ['SETTINGS IMPORTED', '', `theme       ${s.theme}`, `refresh     ${s.refreshSec}s`,
          `auto-lock   ${s.autoLockMin} min`, `RPC         ${displayRpcUrl(s.rpcUrl)}`, '',
          'Adapter is not auto-switched on import; set Adapter + apply to change mode.'];
        s.deck = 'info'; return draw();
      }
      const wantRaw = (v.adapter || '').trim();
      const want = wantRaw ? normalizeAdapterName(wantRaw) : null;
      if (wantRaw && !want) {
        return fail('adapter must be zama/live (LIVE) or local/simulation/sim');
      }
      const rpcChanged = rpcList.join(',') !== s.rpcUrls.join(',');
      s.rpcUrls = rpcList; persist();
      s.rpcUrl = rpcList[0];
      s.error = '';
      // Normalize the field display to the canonical adapter name.
      const adapterField = s.form.fields.find((f) => f.key === 'adapter');
      if (adapterField && want) adapterField.value = want;
      if (want) return switchAdapter(want);
      if (rpcChanged && currentAdapter === 'zama') return switchAdapter('zama');
      s.info = ['SETTINGS', '', 'network   BSC Testnet (chain 97)',
        `RPC       ${displayRpcUrl(s.rpcUrl)}`,
        ...(rpcList.length > 1 ? [`fallbacks ${rpcList.slice(1).map(displayRpcUrl).join(', ')}`] : []),
        '          built-in public RPC fallbacks are tried automatically',
        `relayer   ${ZAMA_BSC_TESTNET.relayerUrl}`, `adapter   ${s.adapterLabel}`,
        `theme     ${s.theme}`, `refresh   ${s.refreshSec ? s.refreshSec + 's' : 'off'}`, `auto-lock ${s.autoLockMin} min`, '',
        currentAdapter === 'zama'
          ? 'RPC provider sees IP + addresses; amounts stay encrypted.'
          : 'Local simulation: no network calls. Type live (or zama) in Adapter to go LIVE.'];
      s.deck = 'info'; draw(); fetchGas();
      return;
    }
    if (action === 'addressbook-add') {
      if (!ADDRESS_RE.test(v.recipient || '')) return fail('address must be 0x + 40 hex characters');
      const entry = { name: (v.name || '').slice(0, 32), address: v.recipient };
      const existingIdx = s.addressBook.findIndex((e) => e.address.toLowerCase() === v.recipient.toLowerCase());
      if (existingIdx >= 0) { s.addressBook[existingIdx] = entry; s.addressBookSel = existingIdx; }
      else { s.addressBook.push(entry); s.addressBookSel = s.addressBook.length - 1; }
      persist();
      s.deck = 'addressbook';
      return draw();
    }
    if (action === 'leak') {
      if (!Number.isFinite(amount) || amount <= 0) return fail('amount must be a positive number');
      if (v.recipient && !ADDRESS_RE.test(v.recipient)) return fail('recipient must be 0x + 40 hex characters or a book name');
      const minutes = v.minutes === '' || v.minutes === undefined ? undefined : Number(v.minutes);
      if (minutes !== undefined && (!Number.isFinite(minutes) || minutes < 0)) return fail('minutes since wrap must be 0 or more');
      const lastWrap = [...(s.adapter.history || [])].reverse().find((h) => h.type === 'wrap');
      const r = leakCheck({ amount, lastWrapAmount: lastWrap?.amount, minutesSinceWrap: minutes,
        publicRpc: !/^y/i.test(v.privateRpc || ''),
        recipientReused: !!v.recipient && (s.adapter.history || []).some((h) => (h.recipient || '').toLowerCase() === v.recipient.toLowerCase()) });
      s.form = { action: 'leak-result', focus: 0, title: `LEAK-CHECK ${r.level.toUpperCase()} (${r.score}/100) — choose action`, fields: [
        { key: 'action', label: 'Action', value: 'send', placeholder: 'send | edit | back' },
        { key: 'amount', label: 'Amount', value: String(amount) },
        { key: 'recipient', label: 'Recipient', value: v.recipient || '', placeholder: '0x recipient address' },
        { key: 'warnings', label: 'Warnings', value: r.warnings.join(' | ') }] };
      s.error = ''; s.deck = 'form'; return draw();
    }
    if (action === 'leak-result') {
      const act = (v.action || '').toLowerCase();
      if (act.startsWith('b')) { s.deck = 'balances'; return draw(); }
      if (act.startsWith('e')) { startForm('leak'); s.form.fields[0].value = v.amount || ''; s.form.fields[1].value = v.recipient || ''; return draw(); }
      if (!act.startsWith('s')) return fail('action must be send, edit, or back');
      startForm('send'); s.form.fields[0].value = v.recipient || ''; s.form.fields[1].value = v.amount || '';
      s.form.focus = v.recipient ? 2 : 0; return draw();
    }
    if (action === 'policy') {
      const capPerTx = Number(v.capPerTx), dailyCap = Number(v.dailyCap), auditAbove = Number(v.auditAbove);
      if (![capPerTx, dailyCap, auditAbove].every((n) => Number.isFinite(n) && n >= 0)) return fail('caps must be non-negative numbers');
      const allowlist = (v.allowlist || '').split(',').map((x) => x.trim()).filter(Boolean);
      if (allowlist.some((a) => !ADDRESS_RE.test(a))) return fail('allowlist entries must be 0x + 40 hex characters');
      Object.assign(policy, { capPerTx, dailyCap, requireAuditAbove: auditAbove, allowlist });
      const act = (v.action || 'apply').toLowerCase();
      if (act.startsWith('r')) {
        try { const r = await withLoading('guard-remaining', 0, () => s.adapter.guardRemaining()); setLoading('guard-remaining', 0, 70, 'decrypted — syncing…'); finishLoading('guard-remaining', 0);
          s.info = ['GUARD REMAINING', '', `guard         ${r.guard}`, `remaining     ${r.remainingToday ?? 'not set'}`,
            currentAdapter === 'zama' ? 'Decrypted by owner from encrypted on-chain budget.' : 'SIMULATED — local adapter, no tx hash.'];
        } catch (e) { s.info = [paint(C.red, 'GUARD REMAINING FAILED'), '', ...friendlyError(e, { context: 'guard remaining' }).lines]; }
        s.deck = 'info'; return draw();
      }
      if (act === 'cap' || act === 'budget') {
        s.review = { action: act === 'cap' ? 'guard-cap' : 'guard-budget', amount: act === 'cap' ? capPerTx : dailyCap,
          recipient: undefined, adapterLabel: s.adapterLabel, verdict: null, leak: null, note: '' };
        s.deck = 'review'; return draw();
      }
      if (act.startsWith('t')) {
        const testAmount = Number(v.testAmount);
        if (!ADDRESS_RE.test(v.testRecipient || '')) return fail('test recipient must be 0x + 40 hex characters or a book name');
        if (!Number.isFinite(testAmount) || testAmount <= 0) return fail('test amount must be a positive number');
        const verdict = evaluateSpend({ amount: testAmount, recipient: v.testRecipient, policy,
          spentToday: spentOnDay(s.adapter.history || [], new Date().toISOString().slice(0, 10)),
          hasAuditorDisclosure: /^y/i.test(v.auditor || '') });
        const lastWrap = [...(s.adapter.history || [])].reverse().find((h) => h.type === 'wrap');
        const leak = leakCheck({ amount: testAmount, lastWrapAmount: lastWrap?.amount, publicRpc: true,
          recipientReused: (s.adapter.history || []).some((h) => (h.recipient || '').toLowerCase() === v.testRecipient.toLowerCase()) });
        s.info = [`SPEND GUARD TEST — ${verdict.allowed ? 'ALLOWED' : 'REJECTED'}`, '',
          `amount        ${testAmount}`, `recipient     ${v.testRecipient}`,
          `per-tx/daily  ${policy.capPerTx} / ${policy.dailyCap}`, `audit above   ${policy.requireAuditAbove}`,
          `allowlist     ${policy.allowlist.length ? policy.allowlist.join(', ') : '(any recipient)'}`,
          ...(verdict.reasons.length ? ['', ...verdict.reasons.map((x) => `! ${x}`)] : ['', 'No policy reason blocks this send.']),
          '', `LEAK-CHECK ${leak.level.toUpperCase()} (${leak.score}/100)`, ...leak.warnings.map((w) => `! ${w}`),
          '', 'Nothing was sent. Esc/← back, Spend guard again to edit/test, or Send sealed to execute.'];
        s.deck = 'info'; return draw();
      }
      if (!act.startsWith('a')) return fail('action must be apply, test, cap, budget, or remaining');
      s.info = ['SPEND GUARD APPLIED (local pre-broadcast)', '', `per-tx cap      ${policy.capPerTx}`,
        `daily cap       ${policy.dailyCap}`, `audit above     ${policy.requireAuditAbove}`,
        `allowlist       ${policy.allowlist.length ? policy.allowlist.join(', ') : '(any recipient)'}`,
        '', 'Evaluated BEFORE any confidential transfer is constructed.',
        'Use Action=cap or budget in Spend guard to push encrypted cap/budget on-chain via seal-check review.',
        `GuardV2 enforced ${addrLink('0xabddf16203a39311ec209d54d23e1e2b2d856b5e', '0xabddf1…856b5e')} · policy ${addrLink('0x5f22476882b038e434a43fe44c7a75366ca3a863', '0x5f2247…a863')}`];
      s.deck = 'info'; return draw();
    }
    if (action === 'auditor') {
      if (!ADDRESS_RE.test(v.recipient || '')) return fail('auditor address must be 0x + 40 hex characters');
      const act = (v.action || 'grant').toLowerCase();
      if (act.startsWith('v') || act.startsWith('s')) return showAuditorView(v.recipient);
      if (!act.startsWith('g') && !act.startsWith('r')) return fail('action must be grant, view, revoke, or status');
      s.review = { action: act.startsWith('r') ? 'auditor-revoke' : action, amount: 0, recipient: v.recipient, adapterLabel: s.adapterLabel, verdict: null, leak: null, note: s.agentReviewNote || '' }; s.agentReviewNote = '';
      s.deck = 'review'; return draw();
    } else if (action.startsWith('guard-')) {
      if (v.recipient && !ADDRESS_RE.test(v.recipient)) return fail('recipient must be 0x + 40 hex characters');
      if (v.amount !== undefined && (!Number.isFinite(amount) || amount <= 0)) return fail('amount must be a positive number');
      s.review = { action, amount: amount || 0, recipient: v.recipient, adapterLabel: s.adapterLabel, verdict: null, leak: null, note: s.agentReviewNote || '' }; s.agentReviewNote = '';
    } else {
      if (!Number.isFinite(amount) || amount <= 0) return fail('amount must be a positive number');
      if (action === 'send' && !ADDRESS_RE.test(v.recipient || '')) {
        return fail('recipient must be 0x + 40 hex characters');
      }
      if ((action === 'send' || action === 'unwrap')
        && typeof s.balances?.confidential === 'number' && amount > s.balances.confidential) {
        return fail(`insufficient confidential balance: have ${s.balances.confidential}, tried ${amount} — seal funds first (: command deck -> Seal funds), then try again`);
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
      s.review = { action, amount, recipient: v.recipient, adapterLabel: s.adapterLabel, verdict, leak, note: s.agentReviewNote || '' }; s.agentReviewNote = '';
    }
    s.deck = 'review'; draw();
  }

  async function executeReview() {
    const r = s.review;
    if (!r || s.busy) return; // double-Enter can never execute twice
    if (r.verdict && !r.verdict.allowed) return;
    s.busy = true;
    try {
      let receipt;
      const runAction = async () => {
      if (r.action === 'send') receipt = await s.adapter.sendConfidential(r.recipient, r.amount);
      else if (r.action === 'wrap') receipt = await s.adapter.wrap(r.amount);
      else if (r.action === 'unwrap') receipt = await s.adapter.unwrap(r.amount);
      else if (r.action === 'auditor') receipt = await s.adapter.grantAuditor(r.recipient);
      else if (r.action === 'mint') receipt = await s.adapter.mint(r.amount);
      else if (r.action === 'auditor-revoke') receipt = await s.adapter.revokeAuditor(r.recipient);
      else if (r.action === 'guard-cap') receipt = await s.adapter.guardSetCap(r.amount);
      else if (r.action === 'guard-budget') receipt = await s.adapter.guardSetDailyBudget(r.amount);
      else if (r.action === 'guard-operator') receipt = await s.adapter.guardAuthorizeOperator(r.amount || 1);
      else if (r.action === 'guard-agent') receipt = await s.adapter.guardSetAgent(r.recipient);
      else if (r.action === 'guard-auditor') receipt = await s.adapter.guardGrantAuditorView(r.recipient);
      else if (r.action === 'guard-spend') receipt = await s.adapter.guardSpend(r.recipient, r.amount);
      };
      await withLoading(r.action, r.amount, runAction); // runAction sets receipt
      setLoading(r.action, r.amount, 70, 'receipt received — syncing balances…');
      if (r.recipient && ADDRESS_RE.test(r.recipient)
        && !s.addressBook.some((e) => e.address.toLowerCase() === r.recipient.toLowerCase())) {
        s.addressBook.push({ name: '', address: r.recipient });
      }
      const isTx = /^0x[0-9a-fA-F]{64}$/.test(receipt.id || '');
      if (isTx) s.lastTx = receipt.id;
      s.toast = isTx ? `✓ ${r.action} OK · tx ${receipt.id.slice(0, 10)}…${receipt.id.slice(-6)}` : `✓ ${r.action} OK · simulated receipt ${receipt.id}`;
      s.toastOk = true; s.toastUntil = Date.now() + 6000;
      s.info = [`${r.action.toUpperCase()} OK`, '',
        isTx ? `tx       ${txLink(receipt.id, receipt.id)}` : `receipt  ${receipt.id}`,
        ...(isTx ? [paint(C.dim, 'Ctrl+click / click the hash -> testnet.bscscan.com')] : []),
        `status   ${receipt.status}`,
        receipt.status === 'simulated' ? 'SIMULATED — local adapter, no tx hash.' : 'LIVE — BSC testnet tx above.'];
      s.chat = [...(s.chat || []), { who: 'agent', text: isTx
        ? `${r.action} OK tx ${receipt.id} https://testnet.bscscan.com/tx/${receipt.id}`
        : `${r.action} OK simulated receipt ${receipt.id} (no tx hash)` }].slice(-20);
      if (r.action === 'auditor') {
        try {
          const view = await s.adapter.auditorView(r.recipient);
          if (view.authorized) s.info.push(`auditor authorized, canSpend=${view.canSpend} (view-only)`);
        } catch { /* grant receipt already shown */ }
      }
      s.activity = [...(s.adapter.history || [])].reverse();
      s.selectedActivity = 0;
      s.deck = 'info'; draw();
    } catch (e) {
      finishLoading(r.action, r.amount, false);
      s.toast = `✗ ${r.action} FAILED`; s.toastOk = false; s.toastUntil = Date.now() + 6000;
      s.info = [paint(C.red, `${r.action.toUpperCase()} FAILED`), '',
        ...friendlyError(e, { context: r.action }).lines];
      s.deck = 'info';
    } finally {
      s.busy = false;
      s.review = null;
    }
    persist();
    await refresh();
    if (s.loadingAction && !s.info?.join(' ').includes('FAILED')) finishLoading(r.action, r.amount);
    else if (s.loadingAction) { /* failed label already shown */ }
    draw();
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
    } else if (s.screen === 'main' && s.deck === 'agent') {
      s.agentText = (s.agentText + pasteText(text)).slice(0, 160);
    } else if (s.screen === 'main' && s.deck === 'form' && s.form) {
      const f = s.form.fields[s.form.focus];
      f.value = (f.value + pasteText(text)).slice(0, 200);
    }
    draw();
  }

  function copyText(text) {
    out.write(`\x1b]52;c;${Buffer.from(text, 'utf8').toString('base64')}\x07`);
  }
  function copySeed() {
    if (!s.mnemonic) return;
    // OSC 52 clipboard write (Windows Terminal, iTerm2, kitty, tmux passthrough).
    copyText(s.mnemonic);
    s.clipboardMsg = 'Seed copied to clipboard — paste only somewhere safe, then clear the clipboard after backup. If paste is empty, your terminal blocked OSC 52: write it down manually.';
    draw();
  }

  let animTimer = null;
  function finishUnseal() {
    clearInterval(animTimer); animTimer = null;
    const m = s.pendingMnemonic; s.pendingMnemonic = ''; s.animFrame = 0;
    return enterMain(m);
  }
  function startUnsealAnim(mnemonic) {
    s.pendingMnemonic = mnemonic; s.password = ''; s.error = ''; s.btnFocus = 0;
    const small = (out.rows || 24) < 22 || (out.columns || 80) < 60
      || process.env.FHERMINAL_REDUCED_MOTION === '1';
    s.screen = 'unsealing';
    s.animFrame = small ? 8 : 0;
    draw(true);
    clearInterval(animTimer);
    animTimer = setInterval(() => {
      s.animFrame += 1;
      if (s.animFrame >= 8) { clearInterval(animTimer); animTimer = setTimeout(finishUnseal, small ? 150 : 120); }
      else draw();
    }, small ? 150 : 90);
    animTimer.unref?.();
  }

  function startForgotRestore() {
    // Restore under a fresh vault name: the locked vault file is never
    // overwritten, and stays usable if the passphrase comes back to mind.
    const base = (existing[s.unlockIndex]?.name || 'vault').trim() || 'vault';
    let name = `${base}-restored`;
    for (let i = 2; listWallets().some((w) => w.file === walletPath(name)); i += 1) name = `${base}-restored-${i}`;
    s.screen = 'create'; s.mode = 'import'; s.name = name; s.seed = '';
    s.focus = 2; s.editing = true; s.password = ''; s.error = '';
    s.returnToUnlock = true;
    s.status = 'Paste your 12-word seed phrase, then set a new passphrase. Existing vault untouched.';
    s.statusOk = false;
    draw();
  }

  let updating = false;
  async function runUpdate() {
    if (updating) return draw();
    updating = true;
    s.deck = 'info';
    s.info = [paint(C.bold, 'AUTO-UPDATE'), '', `current version  v${CURRENT_VERSION}`, 'checking GitHub for the latest release…'];
    s.progress = 0; s.progressLabel = 'Checking for update'; draw();
    try {
      const { release, tag, newer } = await checkLatest();
      if (!newer) {
        s.info = [paint(C.bold, 'AUTO-UPDATE'), '', paint(C.green, `You are on the latest version (v${CURRENT_VERSION}).`),
          `latest release   ${tag}`, '', paint(C.dim, 'Press z again any time to re-check.')];
        s.progress = 100; s.progressLabel = 'Up to date'; draw(); return;
      }
      const asset = pickAsset(release);
      if (!asset) throw new Error(`release ${tag} has no asset for this platform`);
      s.info = [paint(C.bold, 'AUTO-UPDATE'), '', paint(C.amber, `New version ${tag} found — downloading ${asset.name}…`),
        'SHA-256 will be verified before anything installs.'];
      draw();
      const { file, sha256, cached } = await downloadVerified(asset, {
        tag,
        onProgress: (pct) => {
          s.progress = pct; s.progressLabel = `Downloading ${tag} ${pct}%`;
          s.info = [paint(C.bold, 'AUTO-UPDATE'), '', paint(C.amber, `Downloading ${tag} — ${pct}%`),
            asset.name, paint(C.dim, 'SHA-256 verified before install; do not close FHErminal.')];
          draw();
        },
      });
      s.progress = 100; s.progressLabel = `Downloaded ${tag} 100%`;
      s.info = [paint(C.bold, 'AUTO-UPDATE'), '',
        paint(C.green, `${tag} ${cached ? 'already downloaded' : 'downloaded'} and SHA-256 verified.`),
        `sha256  ${sha256.slice(0, 16)}…${sha256.slice(-8)}`, '',
        paint(C.dim, 'Verifying embedded version before install…')];
      draw();
      const rc = restartCommand(file);
      if (rc.extractTo) {
        const { mkdirSync } = await import('node:fs');
        mkdirSync(rc.extractTo, { recursive: true });
        execFileSync('tar', ['-x', '-f', file, '-C', rc.extractTo]);
        if (!rc.cliExists()) throw new Error(`extracted bundle has no fherminal.mjs — not installed (${file})`);
        await verifyEmbeddedVersion({ cmd: process.execPath, args: [rc.args[0], '--version'], expected: tag });
      } else {
        await verifyEmbeddedVersion({ cmd: file, expected: tag });
      }
      // Replace the running executable in place (rename old -> .old-<pid>,
      // staged new -> original path) so reopening the same shortcut/exe
      // can never land on the old version and re-download in a loop.
      let launch = rc; let backup = null;
      if (/\.exe$/i.test(file) && isPackagedExecutable()) {
        const installed = installExecutable({ downloaded: file, target: process.execPath, expectedSha256: sha256 });
        backup = installed.backup;
        launch = { cmd: installed.installed, args: restartArgs() };
      }
      recordUpdateState({ tag, sha256, file, installed: launch.cmd, status: 'installed' });
      s.info = [paint(C.bold, 'AUTO-UPDATE'), '',
        paint(C.green, `${tag} installed and embedded version verified.`),
        `sha256  ${sha256.slice(0, 16)}…${sha256.slice(-8)}`, '',
        paint(C.amber, 'Restart FHErminal to see the new FHErminal you just downloaded.'),
        paint(C.dim, 'Restarting automatically…')];
      draw();
      if (process.env.FHERMINAL_NO_RESTART === '1') return;
      await new Promise((r) => setTimeout(r, 1200));
      quit(); // restore terminal BEFORE child inherits it
      const child = spawn(launch.cmd, launch.args, {
        detached: false, stdio: 'inherit', windowsHide: false,
        env: { ...process.env, ...(backup ? { FHERMINAL_UPDATE_BACKUP: backup } : {}) },
      });
      await new Promise((resolveP, reject) => {
        const timer = setTimeout(() => reject(new Error('new version did not start within 10s')), 10000);
        child.once('spawn', () => { clearTimeout(timer); resolveP(); });
        child.once('error', (e) => { clearTimeout(timer); reject(e); });
      }).catch((e) => {
        recordUpdateState({ tag, sha256, file, installed: launch.cmd, status: 'spawn-failed', error: String(e.message || e) });
        console.error(`Update ${tag} is installed at ${launch.cmd} but did not auto-start: ${e.message || e}`);
        console.error('Open that file manually — it is already the new version, no re-download needed.');
      });
      child.unref();
    } catch (e) {
      s.info = [paint(C.bold, 'AUTO-UPDATE'), '', paint(C.red, 'Update failed — nothing was installed.'),
        ...wrapText(String(e.message || e), 60), '',
        paint(C.dim, 'Check your connection and press z to retry.')];
      s.progress = 100; s.progressLabel = 'Update failed'; draw();
    } finally { updating = false; }
  }

  // Universal back: Esc, left arrow at the left edge, or clicking the
  // visible [ ← Back ] button — every screen and every deck.
  function goBack() {
    if (s.busy) return draw(); // never cancel an in-flight tx by going back
    s.error = '';
    if (s.screen === 'unsealing') return finishUnseal();
    if (s.screen === 'forgot') { s.screen = 'unlock'; s.btnFocus = 0; syncUnlock(); return draw(); }
    if (s.screen === 'create') {
      if (s.editing) { s.editing = false; syncCreateStatus(); return draw(); }
      if (s.returnToUnlock && existing.length) { s.returnToUnlock = false; s.screen = 'unlock'; syncUnlock(); return draw(); }
      return quit();
    }
    if (s.screen === 'mode') { s.screen = 'create'; syncCreateStatus(); return draw(); }
    if (s.screen === 'password') { s.password = ''; s.screen = 'create'; s.confirm = false; s.firstPassword = ''; return draw(); }
    if (s.screen === 'unlock') return quit();
    if (s.screen === 'seed') { s.mnemonic = ''; s.clipboardMsg = ''; s.btnFocus = 0; syncUnlock(); s.screen = 'unlock'; return draw(); }
    if (s.filterText !== null && s.deck === 'balances') { s.filterText = null; s.ledgerFilter = ''; return draw(); }
    const backDeck = {
      exit: s.prevDeck || 'balances', agent: 'palette', help: 'balances', shortcuts: 'balances',
      palette: 'balances', addressbook: 'palette', review: 'form', export: 'palette',
      info: 'balances', wallets: 'palette',
      form: s.form?.action === 'addressbook-add' ? 'addressbook' : s.form?.action === 'export-seed' ? 'export' : 'palette',
    }[s.deck];
    if (s.deck === 'export') { s.exportSeed = ''; s.exportStage = 'menu'; }
    if (s.deck === 'review') s.btnFocus = 0;
    if (backDeck) { s.deck = backDeck; return draw(); }
    s.prevDeck = 'balances'; s.deck = 'exit'; s.btnFocus = 1; return draw();
  }
  const LEFT = '\x1b[D';

  async function onKey(key) {
    s.lastActivityAt = Date.now();
    if (key === '\x03') return quit(); // Ctrl+C in raw mode, any screen
    const esc = key === ESC;
    if (esc) return goBack();
    if (s.screen === 'unsealing') return finishUnseal();
    if (s.screen === 'forgot') {
      if (key === LEFT && s.btnFocus % 2 === 0) return goBack();
      else if (key === '\x1b[C' || key === LEFT || key === '\t') s.btnFocus = 1 - (s.btnFocus % 2);
      else if (key === '\r') {
        if (s.btnFocus % 2 === 1) { s.screen = 'unlock'; s.btnFocus = 0; syncUnlock(); return draw(); }
        return startForgotRestore();
      } else if (esc) { s.screen = 'unlock'; s.btnFocus = 0; syncUnlock(); }
      return draw();
    }
    if (s.screen === 'create') {
      if (s.editing) {
        if (key === '\r' || esc) { s.editing = false; syncCreateStatus(); }
        else if (key === '\t') { s.editing = false; s.focus = (s.focus + 1) % 4; syncCreateStatus(); }
        else if (s.focus === 1) s.name = editText(s.name, key, 40);
        else s.seed = editText(s.seed, key, 300);
        return draw();
      }
      if (key === LEFT && s.focus === 0) return goBack();
      else if (key === '\x1b[A' || key === LEFT || key === 'shift-tab') s.focus = (s.focus + 3) % 4;
      else if (key === '\x1b[B' || key === '\x1b[C' || key === '\t') s.focus = (s.focus + 1) % 4;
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
      if (key === LEFT && s.modeIndex === 0) return goBack();
      else if (['\x1b[A', '\x1b[B', '\x1b[C', LEFT, '\t', 'shift-tab'].includes(key)) s.modeIndex = 1 - s.modeIndex;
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
      if (s.screen === 'unlock' && key === '\x06') { // Ctrl+F: forgot passphrase
        s.password = ''; s.error = ''; s.screen = 'forgot';
        return draw();
      }
      if (s.screen === 'unlock' && key === '\x0e') { // Ctrl+N: create another vault
        s.screen = 'create'; s.mode = 'new'; s.name = ''; s.seed = '';
        s.focus = 0; s.editing = false; s.password = ''; s.error = '';
        s.returnToUnlock = true; syncCreateStatus();
        return draw();
      }
      if (key === LEFT && s.btnFocus === 0) return goBack();
      if (key === '\x1b[C' || key === LEFT) {
        const n = s.screen === 'unlock' ? 3 : 2;
        s.btnFocus = (s.btnFocus + (key === '\x1b[C' ? 1 : n - 1)) % n;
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
        const ids = s.screen === 'unlock' ? ['unseal', 'forgot', 'back'] : ['seal', 'back'];
        const focused = ids[s.btnFocus % ids.length];
        if (focused === 'forgot') { s.password = ''; s.error = ''; s.btnFocus = 0; s.screen = 'forgot'; return draw(); }
        if (focused === 'back') return onKey(ESC);
        if (s.screen === 'unlock') {
          const wallet = existing[s.unlockIndex];
          if (!wallet) { s.error = 'No vault found.'; return draw(); }
          try {
            const w = unlockWallet(wallet.file, s.password);
            s.walletName = w.name; s.address = w.address; s.walletFile = wallet.file;
            return startUnsealAnim(w.mnemonic);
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
      // Enter acknowledges; 'c' copies via OSC 52. Seed never logged.
      if (key === 'c' || key === 'C') return copySeed();
      if (key === LEFT && s.btnFocus % 2 === 0) return goBack();
      if (key === '\x1b[C' || key === LEFT) { s.btnFocus = 1 - (s.btnFocus % 2); s.hover = s.btnFocus ? 'copy-seed' : null; return draw(); }
      if (key === '\r') { if (s.btnFocus % 2 === 1) return copySeed(); const m = s.mnemonic; s.mnemonic = ''; s.clipboardMsg = ''; s.btnFocus = 0; return enterMain(m); }
      return;
    }
    // main screen
    if (s.deck === 'exit') {
      if (key === 'y' || key === 'Y') return quit();
      if (key === 'n' || key === 'N' || esc) { s.deck = s.prevDeck || 'balances'; return draw(); }
      if (key === LEFT && s.btnFocus % 2 === 0) return goBack();
      else if (key === '\x1b[C' || key === LEFT || key === '\t') s.btnFocus = 1 - (s.btnFocus % 2);
      else if (key === '\r') {
        if (s.btnFocus % 2 === 0) return quit();
        s.deck = s.prevDeck || 'balances';
      }
      return draw();
    }
    if (s.deck === 'form') {
      const f = s.form.fields[s.form.focus];
      if (esc) { s.deck = s.form.action === 'addressbook-add' ? 'addressbook' : s.form.action === 'export-seed' ? 'export' : 'palette'; s.error = ''; }
      else if (key === LEFT && s.form.focus === 0) return goBack();
      else if (key === '\x1b[A' || key === LEFT || key === 'shift-tab') s.form.focus = (s.form.focus + s.form.fields.length - 1) % s.form.fields.length;
      else if (key === '\x1b[B' || key === '\x1b[C' || key === '\t') s.form.focus = (s.form.focus + 1) % s.form.fields.length;
      else if (key === 'home' || key === 'pageup') s.form.focus = 0;
      else if (key === 'end' || key === 'pagedown') s.form.focus = s.form.fields.length - 1;
      else if (key === '\r') {
        if (s.form.focus < s.form.fields.length - 1) s.form.focus += 1;
        else return submitForm();
      } else f.value = editText(f.value, key, ['importJson', 'rpc'].includes(f.key) ? 1200 : 200);
      return draw();
    }
    if (s.deck === 'agent') {
      if (esc) { s.deck = 'palette'; s.error = ''; }
      else if (key === '\t') s.chipFocus = !s.chipFocus;
      else if (['\x1b[C', '\x1b[B'].includes(key)) { s.chipFocus = true; s.chipSel = (s.chipSel + 1) % AGENT_CHIPS.length; }
      else if (key === LEFT && s.chipSel === 0) return goBack();
      else if ([LEFT, '\x1b[A'].includes(key)) { s.chipFocus = true; s.chipSel = (s.chipSel + AGENT_CHIPS.length - 1) % AGENT_CHIPS.length; }
      else if (key === '\r' && s.chipFocus && !s.agentText.trim()) {
        const chip = AGENT_CHIPS[s.chipSel];
        s.agentText = chip.fill;
        s.chipFocus = false;
        if (chip.complete) return runAgentCommand();
      }
      else if (key === '\r') return runAgentCommand();
      else { s.chipFocus = false; s.agentText = editText(s.agentText, key, 160); }
      return draw();
    }
    if (s.deck === 'help') {
      if (key === LEFT || key === 'b' || key === '?') s.deck = 'balances';
      else if (key === '\x1b[B' || key === 'j') s.helpScroll = (s.helpScroll || 0) + 1;
      else if (key === '\x1b[A' || key === 'k') s.helpScroll = Math.max(0, (s.helpScroll || 0) - 1);
      else if (key === 'pagedown' || key === '\r' || key === ' ') s.helpScroll = (s.helpScroll || 0) + 8;
      else if (key === 'pageup') s.helpScroll = Math.max(0, (s.helpScroll || 0) - 8);
      else if (key === ':') s.deck = 'palette';
      return draw();
    }
    if (s.deck === 'shortcuts') { if (key === LEFT || key === 'K' || key === 'b') s.deck = 'balances'; return draw(); }
    if (key === 'K' && s.deck !== 'form' && s.deck !== 'agent') { s.deck = 'shortcuts'; return draw(); }
    if (key === '?' && s.deck !== 'form') { s.deck = 'help'; s.helpScroll = 0; return draw(); }
    if (s.deck === 'palette') {
      const n = PALETTE_FLAT.length;
      if (esc || key === 'b') s.deck = 'balances';
      else if (['\x1b[A', '\x1b[B', '\x1b[C', '\x1b[D', 'j', 'k'].includes(key)) {
        // Visual grid focus: rows are the chunks actually painted
        // (paletteCols for the current deck width; compact = group rows).
        // Left/right within the visual row (wrap), up/down between rows
        // keeping the column (clamped, wrap at ends).
        const rows = paletteRows(deckInnerWidth(out.columns || 80), (out.rows || 24) < 30);
        let row = rows.findIndex((r) => r.includes(s.paletteSel));
        let col = rows[row].indexOf(s.paletteSel);
        if (key === LEFT && col === 0) return goBack();
        if (key === '\x1b[C') col = (col + 1) % rows[row].length;
        else if (key === LEFT) col = (col + rows[row].length - 1) % rows[row].length;
        else if (key === '\x1b[B' || key === 'j') { row = (row + 1) % rows.length; col = Math.min(col, rows[row].length - 1); }
        else { row = (row + rows.length - 1) % rows.length; col = Math.min(col, rows[row].length - 1); }
        s.paletteSel = rows[row][col];
      }
      else if (key === 'home' || key === 'pageup') s.paletteSel = 0;
      else if (key === 'end' || key === 'pagedown') s.paletteSel = n - 1;
      else if (key === '\r') return startForm(PALETTE_FLAT[s.paletteSel].id);
      return draw();
    }
    if (s.deck === 'addressbook') {
      if (esc) s.deck = 'palette';
      else if (key === 'b') s.deck = 'balances';
      else if (key === '\x1b[B' || key === '\x1b[C' || key === 'j') s.addressBookSel = Math.min(s.addressBookSel + 1, s.addressBook.length - 1);
      else if (key === LEFT && s.addressBookSel === 0) return goBack();
      else if (key === '\x1b[A' || key === LEFT || key === 'k') s.addressBookSel = Math.max(0, s.addressBookSel - 1);
      else if (key === 'a') return startForm('addressbook-add');
      else if ((key === 'd' || key === 'x' || key === 'delete') && s.addressBook.length) {
        s.addressBook.splice(s.addressBookSel, 1);
        s.addressBookSel = Math.max(0, Math.min(s.addressBookSel, s.addressBook.length - 1));
        persist();
      }
      else if (key === '\r' && s.addressBook.length) {
        startForm('send');
        s.form.fields[0].value = s.addressBook[s.addressBookSel]?.address || '';
        return draw();
      }
      return draw();
    }
    if (s.deck === 'review') {
      if (key === LEFT && s.btnFocus % 2 === 0) return goBack();
      else if (key === '\x1b[C' || key === LEFT) s.btnFocus = 1 - (s.btnFocus % 2);
      else if (esc || key === 'b') { s.deck = 'form'; s.btnFocus = 0; }
      else if (key === '\r') { if (s.btnFocus % 2 === 1) { s.deck = 'form'; s.btnFocus = 0; } else return executeReview(); }
      return draw();
    }
    if (s.deck === 'export') {
      const ids = s.exportStage === 'seed' ? ['copy-export-seed', 'export-back'] : ['export-seed', 'copy-address', 'export-back'];
      if (key === '\x1b[C' || key === '\x1b[B' || key === '\t') s.btnFocus = (s.btnFocus + 1) % ids.length;
      else if (key === LEFT && s.btnFocus % ids.length === 0) return goBack();
      else if (key === LEFT || key === '\x1b[A' || key === 'shift-tab') s.btnFocus = (s.btnFocus + ids.length - 1) % ids.length;
      else if (esc || key === 'b') { s.deck = 'palette'; s.exportSeed = ''; s.exportStage = 'menu'; }
      else if (key === 'e' && s.exportStage !== 'seed') return startForm('export-seed');
      else if (key === 'c') {
        if (s.exportStage === 'seed' && s.exportSeed) copyText(s.exportSeed);
        else if (s.address) copyText(s.address);
      } else if (key === '\r') {
        const id = ids[s.btnFocus % ids.length];
        if (id === 'export-seed') return startForm('export-seed');
        if (id === 'copy-address' && s.address) copyText(s.address);
        if (id === 'copy-export-seed' && s.exportSeed) copyText(s.exportSeed);
        if (id === 'export-back') { s.deck = 'palette'; s.exportSeed = ''; s.exportStage = 'menu'; }
      }
      return draw();
    }
    if (s.deck === 'info') {
      ensureInfo();
      if (key === LEFT || key === 'b') s.deck = 'balances';
      else if (key === '\x1b[B' || key === 'j') scrollInfo(1);
      else if (key === '\x1b[A' || key === 'k') scrollInfo(-1);
      else if (key === 'pagedown' || key === ' ') scrollInfo(infoViewport() - 1);
      else if (key === 'pageup') scrollInfo(-(infoViewport() - 1));
      else if (key === 'home') { if (isAgentHelp()) s.infoSel = 0; else s.infoScroll = 0; }
      else if (key === 'end') { if (isAgentHelp()) s.infoSel = AGENT_EXAMPLES.length - 1; else s.infoScroll = Number.MAX_SAFE_INTEGER; }
      else if (key === '\r') {
        if (isAgentHelp()) return useAgentExample(s.infoSel || 0);
        scrollInfo(infoViewport() - 1);
      }
      else if (key === ':') s.deck = 'palette';
      else if (key === 'q') { s.prevDeck = 'info'; s.deck = 'exit'; s.btnFocus = 1; }
      else if (key === 'l') return startForm('lock');
      else if (key === 'z' || key === 'Z') return runUpdate();
      return draw();
    }
    if (s.deck === 'wallets') {
      if (key === LEFT || key === 'b') s.deck = 'palette';
      else if (key === '\x1b[B' || key === 'j') s.unlockIndex = Math.min(s.unlockIndex + 1, existing.length - 1);
      else if (key === '\x1b[A' || key === 'k') s.unlockIndex = Math.max(0, s.unlockIndex - 1);
      else if (key === '\r') { persist(); return lockVault(); }
      return draw();
    }
    // balances deck
    if (s.filterText !== null) {
      if (esc) { s.filterText = null; s.ledgerFilter = ''; }
      else if (key === '\r') { s.ledgerFilter = s.filterText; s.filterText = null; s.selectedActivity = 0; }
      else s.filterText = editText(s.filterText, key, 40);
      return draw();
    }
    if (key === 'z' || key === 'Z') return runUpdate();
    if (key === 'R') { s.progressLabel = 'Refreshing'; draw(); return refresh().then(() => { s.progressLabel = 'Ready'; fetchGas(); draw(); }); }
    if (key === '/') { s.filterText = s.ledgerFilter || ''; return draw(); }
    if (key === 'q') { s.prevDeck = 'balances'; s.deck = 'exit'; s.btnFocus = 1; return draw(); }
    if (key === LEFT) return goBack();
    if (key === ':' || key === '\x1b[C') s.deck = 'palette';
    else if (key === 'u') { s.paletteSel = PALETTE_FLAT.findIndex((a) => a.id === 'settings'); s.deck = 'palette'; }
    else if (key === 'a') return startForm('agent');
    else if (key === 'l') return startForm('lock');
    else if (key === 'b' || key === 'v' || esc) s.deck = 'balances';
    else if ((key === '\x1b[B' || key === 'j') && s.activity.length) s.selectedActivity = (s.selectedActivity + 1) % s.activity.length;
    else if ((key === '\x1b[A' || key === 'k') && s.activity.length) s.selectedActivity = (s.selectedActivity + s.activity.length - 1) % s.activity.length;
    else if (key === '\r' && s.activity[s.selectedActivity]) {
      const a = s.activity[s.selectedActivity];
      s.info = ['LEDGER TRAIL', '', `type     ${a.type}`, `amount   ${a.amount}`, `status   ${a.status}`,
        `id       ${/^0x[0-9a-fA-F]{64}$/.test(a.id || '') ? txLink(a.id, a.id.slice(0, 18) + '…' + a.id.slice(-8)) : a.id}`, `at       ${a.at}`, a.recipient ? `to       ${a.recipient}` : ''];
      s.deck = 'info';
    }
    draw();
  }

  // Mouse: hit-test the labels actually painted in the last frame, so
  // coordinates always match what the user sees at any terminal size.
  function clickTargets() {
    const T = [];
    const add = (id, label) => T.push({ id, label });
    if (s.screen === 'unlock') { add('unseal', '[ Unseal ]'); add('forgot', '[ Forgot passphrase ]'); add('back', '[ ← Back ]'); }
    else if (s.screen === 'password') { add('seal', '[ Seal vault ]'); add('back', '[ ← Back ]'); }
    else if (s.screen === 'forgot') { add('restore-seed', '[ Restore from seed ]'); add('back', '[ ← Back ]'); }
    else if (s.screen === 'create') { add('back', '[ ← Back ]');
      add('focus0', 'Vault path'); add('focus1', 'Vault name'); add('focus2', 'Seed phrase');
      add('go', s.mode === 'import' ? '▸ Restore vault' : '▸ Forge vault');
    } else if (s.screen === 'mode') { add('back', '[ ← Back ]');
      add('mode0', 'Forge a new vault'); add('mode1', 'Restore from an existing seed phrase');
    } else if (s.screen === 'seed') { add('copy-seed', '[ Copy seed ]'); add('seed-ok', 'Press Enter when written down'); add('back', '[ ← Back ]'); }
    else if (s.screen === 'main') {
      add('back', '[ ← Back ]'); // deck title button, every deck
      if (s.deck === 'palette') PALETTE_FLAT.forEach((a) => add(`palette:${a.id}`, a.label));
      else if (s.deck === 'review') { add('confirm', 'Enter confirm'); add('back', 'Esc/← back'); }
      else if (s.deck === 'form' && s.form) s.form.fields.forEach((f, i) => add(`field:${i}`, f.label));
      else if (s.deck === 'addressbook') s.addressBook.forEach((e, i) => add(`addr:${i}`, e.address));
      else if (s.deck === 'exit') { add('exit-y', '[ y Yes ]'); add('exit-n', '[ n No ]'); }
      else if (s.deck === 'export') {
        add('export-seed', '[ Export seed ]'); add('copy-address', '[ Copy address ]');
        add('copy-export-seed', '[ Copy seed ]'); add('export-back', '[ ← Back ]');
      } else if (s.deck === 'agent') AGENT_CHIPS.forEach((c, i) => add(`chip:${i}`, `[ ${c.label} ]`));
      else if (s.deck === 'info') { if (isAgentHelp()) AGENT_EXAMPLES.forEach((e, i) => add(`agent-cmd:${i}`, e)); add('back', 'Esc/← back'); add('palette-open', ': command deck'); }
      else { add('palette-open', ': command deck'); add('palette-open', ': deck'); add('copy-address', ' copy '); }
    }
    return T;
  }
  function hitTest(x, y) {
    if (!lastFrame) return null;
    const line = stripAnsi(lastFrame.split('\n')[y - 1] || '');
    // Any visible tx hash / BscScan URL / truncated hash is clickable,
    // wherever it appears: receipt, agent chat, ledger list/detail.
    const known = [...(s.activity || []).map((a) => a.id), s.lastTx,
      ...(s.chat || []).flatMap((m) => String(m.text).match(/0x[0-9a-fA-F]{64}/g) || [])]
      .filter((h) => /^0x[0-9a-fA-F]{64}$/.test(h || ''));
    for (const m of line.matchAll(/0x[0-9a-fA-F]{64}|0x[0-9a-fA-F]{6,}…[0-9a-fA-F]{4,}/g)) {
      const start = visLen(line.slice(0, m.index)) + 1;
      if (x < start || x > start + visLen(m[0]) - 1) continue;
      if (m[0].length === 66) return `open-tx:${m[0]}`;
      const [head, tail] = m[0].split('…');
      const hit = known.find((h) => h.startsWith(head) && h.endsWith(tail));
      if (hit) return `open-tx:${hit}`;
    }
    let best = null;
    for (const t of clickTargets()) {
      const at = line.indexOf(t.label);
      if (at === -1) continue;
      const start = visLen(line.slice(0, at)) + 1;
      if (x >= start - 1 && x <= start + visLen(t.label)
        && (!best || visLen(t.label) > visLen(best.label))) best = t;
    }
    return best?.id || null;
  }
  async function onMouse(m) {
    if (m.button === 64 || m.button === 65) { // mouse wheel up/down
      const delta = m.button === 65 ? 3 : -3;
      if (s.screen === 'main' && s.deck === 'info') { scrollInfo(delta); return draw(); }
      if (s.screen === 'main' && s.deck === 'help') { s.helpScroll = Math.max(0, (s.helpScroll || 0) + delta); return draw(); }
      if (s.screen === 'main' && s.deck === 'agent') {
        s.chipFocus = true;
        s.chipSel = Math.max(0, Math.min(AGENT_CHIPS.length - 1, s.chipSel + delta));
        return draw();
      }
      return;
    }
    const motion = (m.button & 32) !== 0;
    const id = hitTest(m.x, m.y);
    if (motion) { // hover (1003): highlight / preselect, never activate
      if (id !== s.hover) {
        s.hover = id;
        if (id?.startsWith('palette:')) s.paletteSel = PALETTE_FLAT.findIndex((a) => `palette:${a.id}` === id);
        if (id?.startsWith('focus')) s.focus = Number(id.slice(5));
        if (id?.startsWith('mode')) s.modeIndex = Number(id.slice(4));
        if (id?.startsWith('field:') && s.form) s.form.focus = Number(id.slice(6));
        if (id?.startsWith('chip:')) { s.chipSel = Number(id.slice(5)); s.chipFocus = true; }
        if (id?.startsWith('agent-cmd:')) s.infoSel = Number(id.slice(10));
        if (id?.startsWith('addr:')) s.addressBookSel = Number(id.slice(5));
        const btnIds = s.screen === 'unlock' ? ['unseal', 'forgot', 'back']
          : s.screen === 'password' ? ['seal', 'back']
          : s.screen === 'forgot' ? ['restore-seed', 'back']
          : s.deck === 'exit' ? ['exit-y', 'exit-n']
          : s.deck === 'export' ? ['export-seed', 'copy-address', 'export-back'] : [];
        if (btnIds.includes(id)) s.btnFocus = btnIds.indexOf(id);
        draw();
      }
      return;
    }
    if (!m.press || (m.button & 3) !== 0 || !id) return; // left press only
    s.hover = id;
    if (id === 'copy-seed') return copySeed();
    if (id === 'exit-y') return quit();
    if (id === 'exit-n') { s.deck = s.prevDeck || 'balances'; return draw(); }
    if (id === 'export-seed') return startForm('export-seed');
    if (id === 'copy-address') { if (s.address) copyText(s.address); return draw(); }
    if (id === 'copy-export-seed') { if (s.exportSeed) copyText(s.exportSeed); return draw(); }
    if (id === 'export-back') return goBack();
    if (id === 'unseal' || id === 'seal' || id === 'seed-ok' || id === 'confirm') return onKey('\r');
    if (id === 'back') return goBack();
    if (id === 'forgot') { s.password = ''; s.error = ''; s.screen = 'forgot'; return draw(); }
    if (id === 'restore-seed') return startForgotRestore();
    if (id.startsWith('focus')) { s.focus = Number(id.slice(5)); s.editing = false; return onKey('\r'); }
    if (id === 'go') { s.focus = 3; s.editing = false; return onKey('\r'); }
    if (id.startsWith('mode')) { s.modeIndex = Number(id.slice(4)); return onKey('\r'); }
    if (id.startsWith('palette:')) {
      s.paletteSel = PALETTE_FLAT.findIndex((a) => `palette:${a.id}` === id);
      return startForm(PALETTE_FLAT[s.paletteSel].id);
    }
    if (id.startsWith('agent-cmd:')) return useAgentExample(Number(id.slice(10)));
    if (id.startsWith('chip:')) {
      s.chipSel = Number(id.slice(5));
      const chip = AGENT_CHIPS[s.chipSel];
      s.agentText = chip.fill; s.chipFocus = false;
      if (chip.complete) return runAgentCommand();
      return draw();
    }
    if (id.startsWith('open-tx:')) {
      const hash = id.slice(8);
      s.lastTx = hash;
      s.progressLabel = `Opening BscScan tx ${hash.slice(0, 10)}…${hash.slice(-6)}`;
      if (!process.env.FHERMINAL_NO_OPEN) {
        const url = `https://testnet.bscscan.com/tx/${hash}`;
        const cmd = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
        const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
        try { spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref(); } catch { /* OSC 8 still works */ }
      }
      return draw();
    }
    if (id === 'copy-address' && s.address) { copyText(s.address); return draw(); }
    if (id === 'palette-open') { s.deck = 'palette'; return draw(); }
    if (id.startsWith('field:')) { s.form.focus = Number(id.slice(6)); return draw(); }
    if (id.startsWith('addr:')) { s.addressBookSel = Number(id.slice(5)); return onKey('\r'); }
  }

  let done;
  const finished = new Promise((res) => { done = res; });
  function quit() {
    if (quitting) return;
    quitting = true;
    clearInterval(rain); clearInterval(animTimer); clearTimeout(animTimer); clearInterval(s.idleTimer); clearInterval(s.autoRefreshTimer);
    clearTimeout(escTimer);
    gasAbort?.abort();
    process.stdin.setRawMode?.(false);
    process.stdin.pause?.();
    // Leave alternate screen, restore cursor + bracketed paste, then print
    // the bye line on the user's original screen (scrollback untouched).
    out.write('\x1b[?1003l\x1b[?1006l\x1b[?1000l\x1b[?2004l\x1b[?25h\x1b[?1049lVault sealed. Amounts encrypted, addresses honest. Bye.\n');
    done();
  }
  const onSignal = () => quit();
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  // Enter alternate screen buffer + hide cursor + bracketed paste + clear.
  // Windows Terminal and modern cmd (conhost VT) both support this.
  out.write('\x1b[?1049h\x1b[?25l\x1b[?2004h\x1b[?1000h\x1b[?1003h\x1b[?1006h\x1b[H\x1b[2J');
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
          if (k && typeof k === 'object' && k.mouse) await onMouse(k.mouse);
          else if (k && typeof k === 'object') onPaste(k.paste);
          else await onKey(k);
        } catch (e) {
          // A handler bug must not kill the terminal in raw/alt mode.
          const f = friendlyError(e);
          s.error = `error: ${f.cause}`;
          if (s.screen === 'main') { s.info = [paint(C.red, 'ERROR'), '', ...f.lines]; s.deck = 'info'; }
          else s.status = `error: ${f.cause}`;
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
    if (roomy && ['create', 'mode', 'password', 'unlock', 'forgot', 'seed', 'main'].includes(s.screen)) { s.tick += 1; draw(); }
  }, 600);
  rain.unref?.();
  draw(true);
  await finished;
  process.removeListener('SIGINT', onSignal);
  process.removeListener('SIGTERM', onSignal);
  out.removeListener('resize', onResize);
  process.stdin.pause();
}
