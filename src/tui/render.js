// FHErminal TUI render layer — pure functions, original identity.
// Phosphor green + amber on dark gray, magenta reserved for sealed amounts.
// Double-line panels, rounded modals, corner-bracket cipher deck.
// No third-party code, layout, or assets.

export const C = {
  reset: '\x1b[0m', bold: '\x1b[1m', dim: '\x1b[38;5;250m',
  green: '\x1b[38;5;84m', amber: '\x1b[38;5;214m', magenta: '\x1b[38;5;170m',
  gray: '\x1b[38;5;249m', dark: '\x1b[38;5;243m', placeholder: '\x1b[3m\x1b[38;5;246m', white: '\x1b[38;5;255m',
  red: '\x1b[38;5;203m', yellow: '\x1b[38;5;214m', cyan: '\x1b[38;5;84m', blue: '\x1b[38;5;84m',
  selBg: '\x1b[48;5;84m\x1b[38;5;16m',       // phosphor selection bar
  amberBg: '\x1b[48;5;214m\x1b[38;5;16m',
  greenBg: '\x1b[48;5;84m\x1b[38;5;16m', redBg: '\x1b[48;5;203m\x1b[38;5;16m',
  inputBg: '\x1b[48;5;236m\x1b[38;5;214m',
};
const paint = (color, s) => `${color}${s}${C.reset}`;
export const THEMES = {
  phosphor: { green: '84', sel: '84' },
  amber: { green: '214', sel: '214' },
  magenta: { green: '170', sel: '170' },
  cyan: { green: '45', sel: '45' },
};
export function setTheme(name = 'phosphor') {
  const theme = THEMES[name] || THEMES.phosphor;
  C.green = `\x1b[38;5;${theme.green}m`;
  C.cyan = C.green; C.blue = C.green;
  C.selBg = `\x1b[48;5;${theme.sel}m\x1b[38;5;16m`;
  C.greenBg = C.selBg;
  return THEMES[name] ? name : 'phosphor';
}
/** Deck inner width exactly as renderMain paints it (rail 26 + gaps). */
export const deckInnerWidth = (width = 120) => Math.max(30,
  (width >= 100 ? (width - 1) - 26 - 3 : width - 1) - 4);
export const stripAnsi = (s) => String(s)
  .replace(/\x1b\]8;;[^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
  .replace(/\x1b\[[0-9;]*m/g, '');
/** OSC 8 terminal hyperlink (Windows Terminal, iTerm2, kitty, WezTerm). */
export const osc8 = (url, label) => `\x1b]8;;${url}\x07${label}\x1b]8;;\x07`;
export const txLink = (hash, label) => osc8(`https://testnet.bscscan.com/tx/${hash}`, label || hash);
export const addrLink = (addr, label) => osc8(`https://testnet.bscscan.com/address/${addr}`, label || addr);
/** Terminal cell width of one code point (wide CJK/emoji = 2, combining = 0). */
export function charWidth(ch) {
  const cp = ch.codePointAt(0);
  if (cp === 0) return 0;
  if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if (/[\u0300-\u036f\u20d0-\u20ff\ufe00-\ufe0f\ufe20-\ufe2f]/.test(ch)) return 0;
  if ((cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf)
    || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff)
    || (cp >= 0xfe30 && cp <= 0xfe6f) || (cp >= 0xff00 && cp <= 0xff60)
    || (cp >= 0x1f300 && cp <= 0x1faff) || (cp >= 0x20000 && cp <= 0x3fffd)) return 2;
  return 1;
}
export const visLen = (s) => [...stripAnsi(s)].reduce((n, ch) => n + charWidth(ch), 0);
// Styled-char stream: every visible char carries its SGR codes + OSC 8 link,
// so trunc/wrap can re-emit them per line instead of stripping hyperlinks
// (the bug that made tx hashes unclickable when a line wrapped).
function styledChars(s) {
  const out = []; let sgr = []; let link = null;
  const re = /\x1b\]8;;([^\x07\x1b]*)(?:\x07|\x1b\\)|\x1b\[([0-9;]*)m/g;
  let last = 0; let m;
  const pushText = (t) => { for (const ch of t) out.push({ ch, sgr: [...sgr], link }); };
  while ((m = re.exec(s))) {
    pushText(s.slice(last, m.index));
    if (m[1] !== undefined) link = m[1] || null;
    else if (m[2] === '0' || m[2] === '') sgr = [];
    else sgr.push(`\x1b[${m[2]}m`);
    last = re.lastIndex;
  }
  pushText(s.slice(last));
  return out;
}
function renderStyled(chars) {
  let out = ''; let curSgr = ''; let curLink = null;
  for (const c of chars) {
    const sgr = c.sgr.join('');
    if (c.link !== curLink) { if (curLink) out += '\x1b]8;;\x07'; if (c.link) out += `\x1b]8;;${c.link}\x07`; curLink = c.link; }
    if (sgr !== curSgr) { out += C.reset + sgr; curSgr = sgr; }
    out += c.ch;
  }
  if (curLink) out += '\x1b]8;;\x07';
  if (curSgr) out += C.reset;
  return out;
}
export function trunc(s, w) {
  s = String(s ?? '');
  if (w <= 0) return '';
  if (visLen(s) <= w) return s;
  const chars = styledChars(s); const kept = []; let used = 0;
  for (const c of chars) {
    const cw = charWidth(c.ch);
    if (used + cw > w - 1) break;
    kept.push(c); used += cw;
  }
  const last = kept[kept.length - 1] || { sgr: [], link: null };
  kept.push({ ch: '…', sgr: last.sgr, link: last.link });
  return renderStyled(kept);
}
export function pad(s, w) {
  const t = trunc(s, w);
  return t + ' '.repeat(Math.max(0, w - visLen(t)));
}
/** Word-wrap a (possibly ANSI/OSC8-styled) line; links survive every chunk. */
export function wrapText(s, w) {
  const width = Math.max(8, w);
  if (visLen(s) <= width) return [String(s ?? '')];
  const chars = styledChars(String(s ?? ''));
  const words = []; let word = [];
  for (const c of chars) {
    if (/\s/.test(c.ch)) { if (word.length) { words.push(word); word = []; } }
    else word.push(c);
  }
  if (word.length) words.push(word);
  const wlen = (a) => a.reduce((n, c) => n + charWidth(c.ch), 0);
  const lines = []; let cur = [];
  const push = () => { if (cur.length) { lines.push(renderStyled(cur)); cur = []; } };
  for (let wd of words) {
    while (wlen(wd) > width) {
      if (cur.length) push();
      let used = 0; let n = 0;
      while (n < wd.length && used + charWidth(wd[n].ch) <= width) { used += charWidth(wd[n].ch); n += 1; }
      lines.push(renderStyled(wd.slice(0, n)));
      wd = wd.slice(n);
    }
    if (!cur.length) cur = [...wd];
    else if (wlen(cur) + 1 + wlen(wd) <= width) cur.push({ ch: ' ', sgr: cur[cur.length - 1].sgr, link: cur[cur.length - 1].link }, ...wd);
    else { push(); cur = [...wd]; }
  }
  push();
  return lines.length ? lines : [''];
}
/** Linkify tx hashes / BscScan URLs in plain chat text as OSC 8 hyperlinks. */
export function linkifyTx(text) {
  return String(text ?? '')
    .replace(/https:\/\/testnet\.bscscan\.com\/tx\/(0x[0-9a-fA-F]{64})/g,
      (u, h) => osc8(u, u))
    .replace(/(?<!tx\/)(0x[0-9a-fA-F]{64})/g, (h) => txLink(h, h));
}
/** Hard-fit a frame to the terminal: at most rows-1 lines (the last row is
 * never written, so repainting can never scroll), each line truncated to
 * cols-1 visible cells (no wrap). This is the anti-scroll guarantee. */
export function fitFrame(frame, cols = 80, rows = 24) {
  const maxLines = Math.max(1, rows - 1);
  const maxCols = Math.max(10, cols - 1);
  return String(frame).replace(/\t/g, ' ').split('\n').slice(0, maxLines)
    .map((l) => trunc(l, maxCols)).join('\n');
}
export const frameLines = (frame) => String(frame).split('\n').length;
export const shortAddr = (a) => (a && a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-5)}` : a || '—');
export const shortHandle = (h) => {
  if (!h) return '—';
  const s = String(h);
  return s.length > 18 ? `${s.slice(0, 10)}…${s.slice(-5)}` : s;
};
export const formatMoney = (v) => (typeof v === 'number' && Number.isFinite(v)
  ? '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—');
const money = formatMoney;

/** FHErminal ASCII wordmark — hand-built block letters. */
export const LOGO = [
  '███████╗██╗  ██╗███████╗██████╗ ███╗   ███╗██╗███╗   ██╗ █████╗ ██╗     ',
  '██╔════╝██║  ██║██╔════╝██╔══██╗████╗ ████║██║████╗  ██║██╔══██╗██║     ',
  '█████╗  ███████║█████╗  ██████╔╝██╔████╔██║██║██╔██╗ ██║███████║██║     ',
  '██╔══╝  ██╔══██║██╔══╝  ██╔══██╗██║╚██╔╝██║██║██║╚██╗██║██╔══██║██║     ',
  '██║     ██║  ██║███████╗██║  ██║██║ ╚═╝ ██║██║██║ ╚████║██║  ██║███████╗',
  '╚═╝     ╚═╝  ╚═╝╚══════╝╚═╝  ╚═╝╚═╝     ╚═╝╚═╝╚═╝  ╚═══╝╚═╝  ╚═╝╚══════╝',
];
export const LOGO_MINI = ['#### # # ####', '#    ### #   ', '#### # # ####', 'FHErminal    '];
export const TAGLINE = 'amounts encrypted · addresses honest';

/** Deterministic ciphertext rain line; tick advances the scramble. */
export function cipherRain(width, tick = 0) {
  const glyphs = '▓▒░█▚▞▙▟01abcdef';
  let seed = (tick * 2654435761) >>> 0;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  let out = '';
  for (let i = 0; i < width; i += 1) out += rnd() < 0.28 ? ' ' : glyphs[Math.floor(rnd() * glyphs.length)];
  return out;
}
/** Scramble a handle-like string for the sealed display. */
export function scramble(s, tick = 0) {
  const glyphs = '0123456789abcdef*#'; // ASCII-safe: block glyphs break in some Windows fonts
  return [...String(s)].map((ch, i) => (ch === '…' || ch === 'x' ? ch : glyphs[(tick + i * 7) % glyphs.length])).join('');
}

const BORDERS = {
  double: { tl: '╔', tr: '╗', bl: '╚', br: '╝', h: '═', v: '║' },
  round: { tl: '╭', tr: '╮', bl: '╰', br: '╯', h: '─', v: '│' },
  corner: { tl: '┏', tr: '┓', bl: '┗', br: '┛', h: '━', v: '┃' },
};
/** Panel with title embedded in the top border. style: double|round|corner */
export function box(title, lines, width, color = C.green, style = 'double') {
  const b = BORDERS[style] || BORDERS.double;
  const w = Math.max(24, width);
  const inner = w - 4;
  const head = `${b.h} ${trunc(title, Math.max(4, w - 6))} `;
  const top = b.tl + head + b.h.repeat(Math.max(0, w - 2 - visLen(head)));
  const body = lines.map((l) => `${paint(color, b.v)} ${pad(l, inner)} ${paint(color, b.v)}`);
  return [paint(color, top) + paint(color, b.tr), ...body, paint(color, b.bl + b.h.repeat(w - 2) + b.br)];
}

/** Label + value row; long values show head…tail (address prefix AND the
 *  end being typed both stay verifiable). */
export function fieldLine(label, value, selected, width) {
  const avail = Math.max(8, width - 14);
  const plain = stripAnsi(String(value));
  const head = Math.floor((avail - 1) * 0.45);
  const shown = visLen(plain) > avail
    ? [...plain].slice(0, head).join('') + '…' + [...plain].slice(-(avail - 1 - head)).join('')
    : String(value);
  const text = pad(`${pad(label, 14)}${stripAnsi(shown)}`, width);
  return selected ? paint(C.selBg, text) : `${paint(C.gray, pad(label, 14))}${shown}`;
}
export function fieldLines(label, value, selected, width) {
  const avail = Math.max(8, width - 14);
  const plain = stripAnsi(String(value));
  if (visLen(plain) <= avail) return [fieldLine(label, value, selected, width)];
  const chunks=[]; let rest=plain;
  while (rest.length) { chunks.push(rest.slice(0, avail)); rest=rest.slice(avail); }
  return chunks.map((c,i)=>{ const text=pad(`${pad(i?'':label,14)}${c}`,width); return selected?paint(C.selBg,text):`${paint(C.gray,pad(i?'':label,14))}${c}`; });
}
const field = fieldLine;
function welcomeHead(width, tick, height = 40) {
  const lines = [];
  // Big ASCII only when it truly fits; mini logo on short/narrow terminals.
  // Ciphertext rain only on roomy terminals (it forces frequent repaints).
  if (width >= 78 && height >= 34) {
    const left = ' '.repeat(Math.max(0, Math.floor((width - 72) / 2)));
    LOGO.forEach((l, i) => lines.push(left + paint(i < 3 ? C.green : C.amber, l)));
    lines.push(paint(C.gray, `  ${TAGLINE}`));
    lines.push(paint(C.dark, '  ' + cipherRain(Math.min(width - 4, 72), tick)));
  } else if (height >= 22) {
    LOGO_MINI.forEach((l, i) => lines.push('  ' + paint(i === 3 ? C.amber : C.green, l)));
    lines.push(paint(C.gray, `  ${TAGLINE}`));
    if (height >= 28 && width >= 78) lines.push(paint(C.dark, '  ' + cipherRain(Math.min(width - 4, 72), tick)));
  } else {
    lines.push(paint(C.bold + C.green, '  FHErminal'), paint(C.gray, `  ${TAGLINE}`));
  }
  lines.push('');
  return lines;
}
function center(lines, width) {
  const w = Math.max(...lines.map(visLen));
  const left = ' '.repeat(Math.max(0, Math.floor((width - w) / 2)));
  return lines.map((l) => left + l);
}

/** Screen 1 — Create your vault / Restore vault. */
export function renderCreateWallet(s, width = 80, height = 40) {
  const w = Math.min(width - 6, 92);
  const inner = w - 4;
  const restore = s.mode === 'import';
  const seed = restore
    ? (s.seed ? '▓'.repeat(Math.min(24, s.seed.length)) + ' (sealed)' : 'paste seed phrase (sealed)')
    : '— forged locally, shown once';
  const lines = [
    field('Vault path', restore ? 'Restore from seed phrase' : 'Forge a new vault', s.focus === 0, inner),
    field('Vault name', s.name || '—', s.focus === 1, inner),
    field('Seed phrase', paint(C.magenta, seed), s.focus === 2, inner),
    s.focus === 3
      ? paint(C.amberBg, pad(restore ? '▸ Restore vault' : '▸ Forge vault', inner))
      : paint(C.amber, restore ? '▸ Restore vault' : '▸ Forge vault'),
    '',
    paint(s.statusOk ? C.green : C.amber, trunc(s.status || '', inner)),
    paint(C.redBg, ' [ ← Back ] ') + paint(C.dim, '  ↑↓ move · Enter select/edit · Esc/← back · q quit'),
  ];
  const panel = box(restore ? 'Restore vault' : 'Create your vault', lines, w, C.green, 'double');
  return fitFrame([...welcomeHead(width, s.tick || 0, height), ...center(panel, width)].join('\n'), width, height);
}

/** Screen 2 — Vault path picker. */
export function renderModePicker(s, width = 80, height = 40) {
  const w = Math.min(width - 6, 92);
  const inner = w - 4;
  const opts = ['Forge a new vault (fresh seed, shown once)', 'Restore from an existing seed phrase'];
  const lines = opts.map((o, i) => (i === s.modeIndex ? paint(C.selBg, pad('▸ ' + o, inner)) : '  ' + o));
  lines.push('', paint(C.redBg, ' [ ← Back ] ') + paint(C.dim, '  ↑↓ move · Enter choose · Esc/← back'));
  const panel = box('Vault path', lines, w, C.amber, 'round');
  return fitFrame([...welcomeHead(width, s.tick || 0, height), ...center(panel, width)].join('\n'), width, height);
}

/** Screen 3 — Unseal / set passphrase, masked input. */
export function renderPassword(s, width = 80, height = 40) {
  const w = Math.min(width - 6, 92);
  const inner = w - 4;
  const masked = '▓'.repeat(Math.min(s.password.length, inner - 2));
  const bar = paint(C.inputBg, pad(masked, inner));
  const action = s.unlock ? '[ Unseal ]' : '[ Seal vault ]';
  const btn = (id, label, bg) => paint(s.hover === id || s.btnFocusId === id ? C.selBg : bg, ` ${label} `);
  const buttons = s.unlock
    ? `${btn('unseal', action, C.greenBg)}  ${btn('back', '[ ← Back ]', C.redBg)}  ${btn('forgot', '[ Forgot passphrase ]', C.amberBg)}`
    : `${btn('seal', action, C.greenBg)}  ${btn('back', '[ ← Back ]', C.redBg)}`;
  const lines = [];
  if (s.unlock && (s.name || s.address)) {
    lines.push(paint(C.amber, trunc(`${s.name || 'vault'} · ${shortAddr(s.address)}`, inner)));
  }
  lines.push('', bar, '', buttons);
  if (s.error) lines.push('', paint(C.red, trunc(s.error, inner)));
  lines.push('', paint(C.dim, s.unlock
    ? 'Enter unseal · Ctrl+F forgot · Tab switch · Ctrl+N new · Esc/← back · click [ ← Back ]'
    : 'type passphrase · Enter confirm · Esc/← back · click [ ← Back ]'));
  const title = s.unlock ? 'Unseal your vault' : s.confirm ? 'Confirm passphrase' : 'Set vault passphrase';
  const panel = box(title, lines, w, C.amber, 'round');
  return fitFrame([...welcomeHead(width, s.tick || 0, height), ...center(panel, width)].join('\n'), width, height);
}

/** Forgot passphrase — no reset exists; the seed phrase is the recovery. */
export function renderForgot(s, width = 80, height = 40) {
  const w = Math.min(width - 6, 92);
  const inner = w - 4;
  const btn = (id, label, bg) => paint(s.hover === id || s.btnFocusId === id ? C.selBg : bg, ` ${label} `);
  const lines = [
    ...wrapText(paint(C.amber, 'A passphrase cannot be reset or recovered — it only decrypts this device\'s keystore.'), inner),
    '',
    ...wrapText('Restore the same vault from your 12-word seed phrase and set a new passphrase.', inner),
    ...wrapText(paint(C.dim, 'Your existing vault file stays untouched until the restore succeeds.'), inner),
    '',
    `${btn('restore-seed', '[ Restore from seed ]', C.greenBg)}  ${btn('back', '[ ← Back ]', C.redBg)}`,
    '',
    paint(C.dim, 'Enter restore · Esc/← back · click [ ← Back ]'),
  ];
  const panel = box('Forgot passphrase', lines, w, C.amber, 'round');
  return fitFrame([...welcomeHead(width, s.tick || 0, height), ...center(panel, width)].join('\n'), width, height);
}

/** One-time seed backup warning (shown once, local screen only, never logged). */
export function renderSeedBackup(s, width = 80, height = 40) {
  const w = Math.min(width - 6, 92);
  const inner = w - 4;
  const words = String(s.mnemonic || '').trim().split(/\s+/).filter(Boolean);
  // Columns chosen so EVERY numbered word fits whole — never truncate a seed.
  // Longest cell is "24. " + 8-letter BIP39 word = 12 cells (+1 separator).
  const cols = inner >= 52 ? 4 : inner >= 39 ? 3 : 2;
  const cellW = Math.floor(inner / cols);
  const rows = [];
  for (let i = 0; i < words.length; i += cols) {
    rows.push(words.slice(i, i + cols).map((word, j) => pad(`${i + j + 1}. ${word}`, cellW)).join(''));
  }
  const lines = [
    ...wrapText(paint(C.amber, '⚠ WRITE THIS SEED DOWN NOW — shown once, never stored in plaintext.'), inner),
    ...wrapText(paint(C.amber, 'Anyone with these words controls the vault. Testnet use only.'), inner),
    '', ...rows.map((r) => paint(C.white, r)), '',
    `${paint(s.hover === 'copy-seed' ? C.selBg : C.amberBg, ' [ Copy seed ] ')}  ${paint(C.dim, 'press c or click — OSC 52 clipboard')}`,
    ...(s.clipboardMsg ? wrapText(paint(C.amber, s.clipboardMsg), inner) : []),
    ...wrapText(paint(C.green, 'Press Enter when written down (seed is wiped from screen).'), inner),
    paint(C.redBg, ' [ ← Back ] ') + paint(C.dim, '  Esc/← back to unseal (seed wiped from screen)'),
  ];
  const panel = box('Vault seed — backup', lines, w, C.amber, 'double');
  // Compact head on short terminals so a 24-word seed still fits whole.
  const head = height < 30
    ? [paint(C.bold + C.green, '  FHErminal') + paint(C.gray, `  ${TAGLINE}`), '']
    : welcomeHead(width, s.tick || 0, height);
  return fitFrame([...head, ...center(panel, width)].join('\n'), width, height);
}

export const PALETTE_GROUPS = [
  { group: 'SEALED', actions: [
    { id: 'send', label: 'Send sealed', sub: 'encrypted amount' },
    { id: 'auditor', label: 'Auditor', sub: 'disclosure' },
    { id: 'policy', label: 'Spend guard', sub: 'agent caps' },
    { id: 'leak', label: 'Leak-check', sub: 'metadata score' },
  ] },
  { group: 'OPEN', actions: [
    { id: 'wrap', label: 'Seal funds', sub: 'public→sealed' },
    { id: 'unwrap', label: 'Unseal funds', sub: 'sealed→public' },
    { id: 'faucet', label: 'Faucet / mint', sub: 'tBNB + USDCMock' },
    { id: 'live', label: 'LIVE on/off', sub: 'Zama / simulation' },
  ] },
  { group: 'SYSTEM', actions: [
    { id: 'settings', label: 'Settings', sub: 'RPC / network' },
    { id: 'addressbook', label: 'Address book', sub: 'saved recipients' },
    { id: 'export', label: 'Export wallet', sub: 'seed / keystore' },
    { id: 'lock', label: 'Seal vault', sub: 'passphrase' },
    { id: 'agent', label: 'Agent command', sub: 'type commands' },
    { id: 'help', label: 'Help / how it works', sub: 'press ? anytime' },
    { id: 'wallets', label: 'Switch wallet', sub: 'multi-vault' },
  ] },
];
export const PALETTE_FLAT = PALETTE_GROUPS.flatMap((g) => g.actions.map((a) => ({ ...a, group: g.group })));

/** Palette grid columns for a deck inner width (labels/subs fit whole). */
export const paletteCols = (inner) => (inner >= 70 ? 4 : inner >= 34 ? 2 : 1);

/** Visual palette rows (flat indices) exactly as paletteLines paints them.
 *  Navigation MUST use this — a second width formula drifts from render
 *  and arrow-up lands on the wrong row (the reported bug). */
export function paletteRows(inner, compact = false) {
  const rows = []; let base = 0;
  for (const g of PALETTE_GROUPS) {
    if (compact) {
      let row = []; let rowW = 0;
      g.actions.forEach((a, i) => {
        const cellW = Math.min(inner, a.label.length + 2);
        if (row.length && rowW + 1 + cellW > inner) { rows.push(row); row = []; rowW = 0; }
        row.push(base + i); rowW += (rowW ? 1 : 0) + cellW;
      });
      if (row.length) rows.push(row);
    } else {
      const cols = Math.min(paletteCols(inner), g.actions.length);
      for (let i = 0; i < g.actions.length; i += cols) {
        rows.push(g.actions.slice(i, i + cols).map((_, j) => base + i + j));
      }
    }
    base += g.actions.length;
  }
  return rows;
}

/** Cipher-deck content for the command deck (grouped actions). */
export function paletteLines(selected, inner, compact = false) {
  const lines = [];
  let idx = 0;
  for (const g of PALETTE_GROUPS) {
    if (compact) {
      // Group header on its own line, action cells packed/wrapped so the
      // selected action is always fully visible, even at 60 cols.
      lines.push(paint(C.amber, `▚ ${g.group}`));
      let row = ''; let rowW = 0;
      for (const a of g.actions) {
        const sel = idx === selected; idx += 1;
        const cellW = Math.min(inner, a.label.length + 2);
        const cell = sel ? paint(C.selBg, pad(a.label, cellW)) : pad(a.label, cellW);
        if (row && rowW + 1 + cellW > inner) { lines.push(row); row = cell; rowW = cellW; }
        else { row = row ? `${row} ${cell}` : cell; rowW += (rowW ? 1 : 0) + cellW; }
      }
      if (row) lines.push(row);
      continue;
    }
    lines.push(paint(C.amber, `▚ ${g.group}`), '');
    // Columns chosen so labels AND subs fit whole — never 'encrypted a…'.
    // Longest cell is 'saved recipients' (16); 4 cols need inner >= 70.
    const cols = Math.min(paletteCols(inner), g.actions.length);
    const cw = Math.floor((inner - 2 * (cols - 1)) / cols);
    for (let start = 0; start < g.actions.length; start += cols) {
      const cells = g.actions.slice(start, start + cols).map((a) => {
        const cell = [pad(a.label, cw), pad(paint(C.dim, a.sub), cw)];
        const sel = idx === selected;
        idx += 1;
        return sel ? cell.map((c) => paint(C.selBg, pad(stripAnsi(c), cw))) : cell;
      });
      for (let r = 0; r < 2; r += 1) lines.push(trunc(cells.map((c) => c[r]).join('  '), inner));
    }
    lines.push('');
  }
  lines.push(paint(C.dim, '↑↓→ move · ← back at left edge · Enter run · Esc back'));
  return lines;
}

/** Seal-check lines: guard verdict + leak score before executing. */
export function reviewLines(r, inner) {
  const recip = r.recipient || '— (self)';
  const recipShown = visLen(recip) > inner - 12
    ? `${recip.slice(0, 10)}…${recip.slice(-8)}` : recip;
  const lines = [
    paint(C.bold, `SEAL CHECK — ${r.action.toUpperCase()}`),
    ...(r.note ? [paint(C.amber, trunc(r.note, inner))] : []),
    trunc(`amount ${r.amount} cUSDT · adapter ${r.adapterLabel}`, inner),
    `recipient   ${recipShown}`,
  ];
  if (r.verdict) {
    lines.push(r.verdict.allowed
      ? paint(C.green, '[GUARD ARMED] spend allowed')
      : paint(C.red, '[GUARD ARMED] spend REJECTED'));
    for (const reason of r.verdict.reasons) lines.push(...wrapText(paint(C.red, `  x ${reason}`), inner));
  }
  if (r.leak) {
    const color = r.leak.level === 'high' ? C.red : r.leak.level === 'medium' ? C.amber : C.green;
    lines.push(paint(color, `LEAK-CHECK: ${r.leak.level.toUpperCase()} (${r.leak.score}/100)`));
    for (const w of r.leak.warnings.slice(0, 2)) lines.push(...wrapText(paint(C.amber, `  ! ${w}`), inner));
  }
  lines.push(r.verdict && !r.verdict.allowed
    ? paint(C.dim, 'Esc/← back — fix amount/recipient, guard will not pass this')
    : paint(C.green, 'Enter confirm & execute · Esc/← back'));
  return lines;
}

export const VERSION_LABEL = 'v0.2.8';
export function progressBar(pct, w = 24, tick = 0) {
  const filled = Math.round((Math.min(100, Math.max(0, pct)) / 100) * w);
  const cells = Array.from({ length: w }, (_, i) => {
    if (i >= filled) return paint(C.dark, '-');
    const wave = (i + tick) % 8;
    const snow = (i * 7 + tick * 3) % 11 === 0 ? '*' : (i * 5 + tick) % 13 === 0 ? '+' : '#';
    return paint(snow === '*' ? C.white : snow === '+' ? C.amber : wave < 5 ? C.green : C.amber, snow);
  }).join('');
  return paint(C.dark, '[') + cells + paint(C.dark, ']');
}
export const ACTION_VERBS = {
  wrap: 'seal', unwrap: 'unseal', send: 'send sealed', mint: 'mint',
  auditor: 'auditor grant', 'auditor-revoke': 'auditor revoke', 'auditor-view': 'auditor view',
  'guard-cap': 'guard cap', 'guard-budget': 'guard budget', 'guard-operator': 'guard operator',
  'guard-agent': 'guard agent', 'guard-auditor': 'guard auditor', 'guard-spend': 'guard spend',
  'guard-remaining': 'guard remaining',
};
/** Winter loading text: "* winter unseal 200 ..... 40%" (snow/spark + dots). */
export function loadingLabel(action, amount, pct, tick = 0) {
  const verb = ACTION_VERBS[action] || String(action || 'working').replace(/-/g, ' ');
  const amt = Number(amount) > 0 ? ` ${Number(amount)}` : '';
  const snow = ['*', '+', '*', '·'][(tick + Math.floor(pct / 10)) % 4];
  const dots = '.'.repeat(1 + ((tick + Math.floor(pct / 20)) % 5));
  return `${snow} winter ${verb}${amt} ${dots} ${Math.round(pct)}%`;
}
export function versionLine(width = 80, tick = 0) {
  const dots = '.'.repeat(1 + (tick % 3));
  const label = `${tick % 2 ? '◆' : '◇'} FHErminal ${VERSION_LABEL}${dots}`;
  const left = ' '.repeat(Math.max(0, Math.floor((width - label.length) / 2)));
  return left + paint(C.bold + C.green, label);
}

export function sparkline(values, w = 24) {
  const vals = (values || []).filter((v) => Number.isFinite(v)).slice(-w);
  if (!vals.length) return paint(C.dark, '·'.repeat(Math.min(w, 12)));
  const blocks = '▁▂▃▄▅▆▇█'; const min = Math.min(...vals); const max = Math.max(...vals);
  return vals.map((v) => paint(C.magenta, blocks[max === min ? 3 : Math.round(((v - min) / (max - min)) * 7)])).join('');
}
export function guardMeter(used = 0, cap = 1000, w = 18) {
  const ratio = cap > 0 ? Math.min(1, Math.max(0, used / cap)) : 0;
  const filled = Math.round(ratio * w);
  const color = ratio >= 0.9 ? C.red : ratio >= 0.6 ? C.amber : C.green;
  return paint(color, '█'.repeat(filled)) + paint(C.dark, '░'.repeat(w - filled))
    + ` ${Math.round(ratio * 100)}%`;
}
export function ledgerStrip(activity, selected, width, maxRows = 3) {
  const lines = [paint(C.amber, 'ledger trail') + paint(C.dim, '  ↑↓ select · Enter detail / tx hash · / filter')];
  if (!activity?.length) { lines.push(paint(C.dim, '(trail is empty — seal, send or mint to start it)')); return lines; }
  const start = Math.max(0, Math.min(selected - Math.floor(maxRows / 2), Math.max(0, activity.length - maxRows)));
  activity.slice(start, start + maxRows).forEach((a, i) => {
    const idx = start + i;
    const hash = /^0x[0-9a-fA-F]{64}$/.test(a.id || '') ? ' ' + txLink(a.id, `${a.id.slice(0, 10)}…${a.id.slice(-6)}`) : '';
    const line = trunc(`${idx === selected ? '▸' : ' '} ${pad(String(a.type || ''), 18)} ${pad(String(a.amount ?? ''), 12)} ${pad(String(a.status || ''), 10)}${hash}`, width);
    lines.push(idx === selected ? paint(C.selBg, pad(stripAnsi(line), Math.min(width, visLen(line) + 1))) : line);
  });
  return lines;
}
export function shortcutLines(inner) {
  const rows = [
    [':', 'command deck'], ['b', 'balances'], ['a', 'agent chat'], ['?', 'help'],
    ['K', 'shortcuts'], ['z', 'check update'], ['R', 'refresh'], ['/', 'filter ledger'],
    ['↑↓', 'ledger select'], ['Enter', 'detail / confirm'], ['Esc / ←', 'back'], ['click', '[ ← Back ] button'], ['q', 'exit'],
    ['l', 'seal vault'], ['u', 'system'], ['Tab', 'next field/chip'], ['click', 'buttons, chips, tx'],
  ];
  const lines = [paint(C.bold, 'SHORTCUTS'), ''];
  const cols = inner >= 64 ? 2 : 1; const cw = Math.floor(inner / cols);
  for (let i = 0; i < rows.length; i += cols) {
    lines.push(rows.slice(i, i + cols).map(([k, v]) => pad(paint(C.green, pad(k, 7)) + v, cw)).join(''));
  }
  lines.push('', paint(C.dim, 'Esc/K close · ? full help'));
  return lines;
}

export function deckCapacity(width = 120, height = 36, activityLen = 0, toast = '') {
  const wide = width >= 100;
  const ledgerRows = height >= 36 ? 3 : 2;
  const ledgerLen = height >= 28 ? 2 + (activityLen ? Math.min(ledgerRows, activityLen) : 1) : 0;
  const chrome = 2 + 1 + ledgerLen + (toast ? 1 : 0) + 2;
  const bodyRows = Math.max(4, (height - 1) - chrome);
  return Math.max(3, wide ? bodyRows - 2 : bodyRows - 4);
}

/**
 * Main screen — left rail (logo/nav/balances) | cipher deck | ledger trail,
 * one-line status header, block progress footer.
 */
export function renderMain(s, width = 120, height = 36) {
  const W = Math.max(59, width - 1); // never write the last column
  const b = s.balances || {};
  const out = [];
  // Header status pills; shrinks by width so GUARD ARMED is never truncated.
  const pill = (bg, label) => paint(bg, ` ${label} `);
  let header = paint(C.bold + C.green, '▛ FHErminal')
    + ' ' + pill(C.amberBg, width >= 80 ? 'BSC testnet · chain 97' : 'BSC 97');
  if (width >= 80) header += ' ' + pill(C.inputBg, `gas ${String(s.gas || '—').replace('RPC unreachable', 'RPC down')}`);
  header += ' ' + pill((s.tick || 0) % 2 ? C.amberBg : C.greenBg, 'GUARD ARMED');
  if (width >= 110 && s.adapterLabel) header += ' ' + pill(C.selBg, s.adapterLabel);
  out.push(header);
  out.push(paint(C.dark, '─'.repeat(Math.min(W, 160))));

  const wide = width >= 100; // card rail + dominant green deck; ledger panel full width below
  const railW = wide ? 26 : W;
  const deckW = wide ? W - railW - 3 : W;
  // Ledger panel (borders + rows) sits full width under rail+deck whenever
  // the terminal is tall enough; deck budget shrinks so verdicts, hints and
  // form errors stay visible instead of being sliced off.
  const ledgerRows = height >= 36 ? 3 : 2;
  const showTrail = height >= 28;
  const ledger = showTrail
    ? box('ledger trail · ↑↓ select · Enter detail / tx hash · / filter',
      ledgerStrip(s.activity, s.selectedActivity || 0, W - 6, ledgerRows).slice(1), W - 2, C.amber, 'round')
    : [];
  const blanks = 1;
  const chrome = 2 + blanks + ledger.length + (s.toast ? 1 : 0) + 2;
  const bodyRows = Math.max(4, (height - 1) - chrome);
  const deckMax = deckCapacity(width, height, s.activity?.length || 0, s.toast);
  const deck = box(s.deckTitle || 'cipher deck', (s.deckLines || []).slice(0, deckMax), deckW, C.green, 'corner');

  const card = (title, lines, color) => box(title, lines, railW, color, 'round');
  const rail = height >= 30 ? [
    ...(height >= 36 ? LOGO_MINI.map((l, i) => paint(i === 3 ? C.amber : C.green, l)) : []),
    ...card('wallet', [
      paint(C.gray, 'vault ') + paint(C.white, trunc(s.name || 'vault', railW - 10)),
      paint(C.amber, shortAddr(s.address)) + ' ' + paint(C.greenBg, ' copy '),
      trunc(paint(C.magenta, pad('sealed', 8) + scramble(shortHandle(b.confidentialHandle || s.handle), s.tick || 0)), railW - 4),
    ], C.amber),
    ...card('balances', [
      paint(C.magenta, pad('▓ SEALED', 10)) + (Math.abs(b.confidential||0) >= 1e6 ? '$' + (b.confidential/1e6).toFixed(2) + 'M' : money(b.confidential)),
      paint(C.dim, '  amount encrypted'),
      pad('○ OPEN', 10) + (Math.abs(b.public||0) >= 1e6 ? '$' + (b.public/1e6).toFixed(2) + 'M' : money(b.public)),
      paint(C.dim, '  visible on-chain'),
      paint(C.amber, pad('tBNB', 10)) + (s.tbnb || 'simulation'),
      ...(height >= 36 ? [paint(C.dim, pad('sealed', 8)) + sparkline(s.balanceHistory, 14)] : []),
      paint(C.dim, pad('guard', 8)) + guardMeter(s.guardUsed || 0, s.guardCap || 1000, 9),
      ...(height >= 36 ? [paint(C.dim, pad('daily', 8) + `${s.guardUsed || 0}/${s.guardCap || 1000}`)] : []),
    ], C.magenta),
    ...card('navigate', [
      paint(C.green, ':') + ' command deck',
      pad(paint(C.green, 'b') + ' balances', 13) + paint(C.green, 'u') + ' system',
      pad(paint(C.green, 'l') + ' seal vault', 13) + paint(C.green, 'q') + ' exit',
      pad(paint(C.green, '?') + ' help', 13) + paint(C.green, 'a') + ' agent',
      paint(C.green, 'z') + ' check update',
    ], C.green),
  ] : [
    paint(C.bold + C.green, 'FHErminal'),
    paint(C.gray, trunc(s.name || 'vault', railW)),
    paint(C.amber, shortAddr(s.address)),
    '',
    paint(C.amber, 'balances'),
    paint(C.magenta, pad(`▓ SEALED  ${money(b.confidential)}`, railW)),
    pad(`○ OPEN    ${money(b.public)}`, railW),
    '',
    paint(C.green, ':') + ' deck · ' + paint(C.green, 'q') + ' quit',
    paint(C.green, 'l') + ' seal · ' + paint(C.green, 'b') + ' balances · ' + paint(C.green, 'z') + ' update',
  ];
  if (wide) {
    out.push('');
    const rows = Math.min(Math.max(deck.length, rail.length), bodyRows);
    for (let i = 0; i < rows; i += 1) {
      out.push(`  ${pad(rail[i] || '', railW)} ${pad(deck[i] || '', deckW)}`);
    }
  } else {
    const railCompact = [
      paint(C.amber, trunc(`${s.name || 'vault'} · ${shortAddr(s.address)}`, W)),
      trunc(paint(C.magenta, `▓ SEALED ${money(b.confidential)}`) + '   ' + `○ OPEN ${money(b.public)}`
      + '   ' + paint(C.amber, `tBNB ${s.tbnb || 'simulation'}`), W),
    ];
    out.push(...railCompact);
    out.push('');
    out.push(...deck);
  }
  if (ledger.length) out.push(...ledger.map((l) => '  ' + l));
  if (s.toast) out.push('  ' + paint(s.toastOk === false ? C.redBg : C.greenBg, ' ' + trunc(s.toast, W - 6) + ' '));
  const lockNote = s.lockIn ? `  ${paint(C.dim, 'auto-lock ' + s.lockIn)}` : '';
  const pct = s.progress ?? 100;
  const ready = s.loading
    ? `${progressBar(pct, width >= 95 ? 24 : 16, s.tick || 0)} ${paint(C.bold + C.amber, s.status || 'Working')}${lockNote}`
    : `${progressBar(pct, width >= 95 ? 24 : 16, s.tick || 0)} ${paint(C.bold + C.green, `${pct}%`)} ${paint(C.amber, s.status || 'Ready')}${width >= 95 ? `  ${paint(C.dim, s.adapterLabel || '')}` : ''}${lockNote}`;
  const readyLeft = ' '.repeat(Math.max(0, Math.floor((W - visLen(ready)) / 2)));
  out.push(readyLeft + ready, versionLine(W, s.tick || 0));
  return fitFrame(out.join('\n'), width, height);
}

/** Unseal success animation: ASCII logo scramble-resolves, ~800ms total. */
export function renderUnsealAnim(s, width = 80, height = 40) {
  const frame = Math.min(8, s.animFrame || 0);
  const lines = [];
  if (width >= 78 && height >= 22) {
    const left = ' '.repeat(Math.max(0, Math.floor((width - 72) / 2)));
    LOGO.forEach((l, i) => {
      const resolved = Math.floor((frame / 8) * l.length);
      const shown = [...l].map((ch, j) => (j < resolved || ch === ' ' ? ch : '0123456789abcdef*#'.charAt((frame * 7 + j * 3 + i) % 18))).join('');
      lines.push(left + paint(i < 3 ? C.green : C.amber, shown));
    });
  } else {
    lines.push(paint(C.bold + C.green, '  FHErminal'));
  }
  lines.push('', paint(C.gray, `  ${TAGLINE}`), '',
    paint(C.green, `  [OK] vault unsealed${s.name ? ` — ${s.name}` : ''}`),
    paint(C.dim, '  press any key to continue'));
  return fitFrame(lines.join('\n'), width, height);
}
