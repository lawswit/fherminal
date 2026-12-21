// Minimal QR encoder (byte mode, version 3, ECC level M, mask chosen by
// penalty score) — enough for a 42-char address. Original implementation
// of the QR spec (ISO/IEC 18004): GF(256) Reed-Solomon, format BCH.
// Verified module-for-module against a reference encoder in tests.
const EXP = new Array(512); const LOG = new Array(256);
{ let x = 1; for (let i = 0; i < 255; i += 1) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
  for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255]; }
const gfMul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function rsDivisor(deg) {
  const result = new Array(deg).fill(0); result[deg - 1] = 1;
  let root = 1;
  for (let i = 0; i < deg; i += 1) {
    for (let j = 0; j < deg; j += 1) {
      result[j] = gfMul(result[j], root);
      if (j + 1 < deg) result[j] ^= result[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return result;
}
function rsRemainder(data, divisor) {
  const result = new Array(divisor.length).fill(0);
  for (const b of data) {
    const factor = b ^ result.shift(); result.push(0);
    divisor.forEach((coef, i) => { result[i] ^= gfMul(coef, factor); });
  }
  return result;
}

const SIZE = 29; // version 3
const DATA_CW = 44; const EC_CW = 26; // 3-M: 1 block

function dataCodewords(text) {
  const bytes = [...new TextEncoder().encode(text)];
  if (bytes.length > 42) throw new Error('QR payload too long for version 3-M');
  const bits = [];
  const push = (val, len) => { for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1); };
  push(0b0100, 4); push(bytes.length, 8);
  bytes.forEach((b) => push(b, 8));
  push(0, Math.min(4, DATA_CW * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const cw = [];
  for (let i = 0; i < bits.length; i += 8) cw.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; cw.length < DATA_CW; pad ^= 0xec ^ 0x11) cw.push(pad);
  return cw;
}

function baseMatrix() {
  const m = Array.from({ length: SIZE }, () => new Array(SIZE).fill(null));
  const set = (x, y, v) => { if (x >= 0 && x < SIZE && y >= 0 && y < SIZE) m[y][x] = v; };
  for (let i = 0; i < SIZE; i += 1) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy += 1) for (let dx = -4; dx <= 4; dx += 1) {
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      set(cx + dx, cy + dy, d !== 2 && d !== 4);
    }
  };
  finder(3, 3); finder(SIZE - 4, 3); finder(3, SIZE - 4);
  // Alignment pattern (version 3 centers 6,22 — only 22,22 is new)
  for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) {
    set(22 + dx, 22 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  // Reserve format info + dark module
  for (let i = 0; i < 9; i += 1) { if (m[8][i] === null) m[8][i] = false; if (m[i][8] === null) m[i][8] = false; }
  for (let i = 0; i < 8; i += 1) { m[8][SIZE - 1 - i] = false; m[SIZE - 1 - i][8] = false; }
  m[SIZE - 8][8] = true;
  return m;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];
function formatBits(mask) {
  const data = (0b00 << 3) | mask; // ECC M = 00
  let rem = data;
  for (let i = 0; i < 10; i += 1) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}
function drawFormat(m, mask) {
  const bits = formatBits(mask);
  const get = (i) => ((bits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i += 1) m[i][8] = get(i);
  m[7][8] = get(6); m[8][8] = get(7); m[8][7] = get(8);
  for (let i = 9; i < 15; i += 1) m[8][14 - i] = get(i);
  for (let i = 0; i < 8; i += 1) m[8][SIZE - 1 - i] = get(i);
  for (let i = 8; i < 15; i += 1) m[SIZE - 15 + i][8] = get(i);
  m[SIZE - 8][8] = true;
}
function penalty(m) {
  let score = 0;
  const runs = (line) => {
    let run = 1;
    for (let i = 1; i <= line.length; i += 1) {
      if (i < line.length && line[i] === line[i - 1]) run += 1;
      else { if (run >= 5) score += run - 2; run = 1; }
    }
  };
  for (let y = 0; y < SIZE; y += 1) { runs(m[y]); runs(m.map((r) => r[y])); }
  for (let y = 0; y < SIZE - 1; y += 1) for (let x = 0; x < SIZE - 1; x += 1) {
    if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
  }
  const dark = m.flat().filter(Boolean).length;
  score += Math.abs(dark * 20 - SIZE * SIZE * 10) / (SIZE * SIZE) * 10;
  return score;
}

/** QR module matrix (true = dark) for text <= 42 bytes. */
export function qrMatrix(text, forceMask = null) {
  const data = dataCodewords(text);
  const all = [...data, ...rsRemainder(data, rsDivisor(EC_CW))];
  const bits = all.flatMap((b) => Array.from({ length: 8 }, (_, i) => ((b >>> (7 - i)) & 1) === 1));
  let best = null;
  for (let mask = 0; mask < 8; mask += 1) {
    if (forceMask !== null && mask !== forceMask) continue;
    const m = baseMatrix();
    let i = 0;
    for (let right = SIZE - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < SIZE; vert += 1) {
        for (let j = 0; j < 2; j += 1) {
          const x = right - j;
          const upward = ((right + 1) & 2) === 0;
          const y = upward ? SIZE - 1 - vert : vert;
          if (m[y][x] === null) {
            m[y][x] = (i < bits.length ? bits[i] : false) !== MASKS[mask](x, y);
            i += 1;
          }
        }
      }
    }
    drawFormat(m, mask);
    const score = penalty(m);
    if (!best || score < best.score) best = { m, score, mask };
  }
  return best.m;
}

/** ASCII QR with quiet zone, two modules per character row (▀▄█). */
export function qrAscii(text) {
  const m = qrMatrix(text);
  const q = 2; const size = SIZE + q * 2;
  const at = (x, y) => (x >= q && y >= q && x < q + SIZE && y < q + SIZE ? m[y - q][x - q] : false);
  const lines = [];
  for (let y = 0; y < size; y += 2) {
    let line = '';
    for (let x = 0; x < size; x += 1) {
      const top = at(x, y); const bot = y + 1 < size ? at(x, y + 1) : false;
      line += top && bot ? '█' : top ? '▀' : bot ? '▄' : ' ';
    }
    lines.push(line.replace(/\s+$/, ''));
  }
  return lines;
}
