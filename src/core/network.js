// BSC testnet RPC selection + human-readable network errors.
//
// Live connect probes endpoints in order (eth_chainId must be 97, then
// eth_blockNumber) and uses the first that answers. Read-only balance
// reads may fall through to the next endpoint; state-changing sends are
// never auto-retried on another endpoint (a lost response could mean the
// tx already broadcast — retrying could duplicate it).
import { ZAMA_BSC_TESTNET } from '../config.js';

export const BUILTIN_RPC_URLS = ZAMA_BSC_TESTNET.rpcUrls;

/** Settings adapter synonyms -> canonical adapter name, or null. */
export function normalizeAdapterName(value) {
  const v = String(value ?? '').trim().toLowerCase();
  if (['zama', 'live'].includes(v)) return 'zama';
  if (['local', 'simulation', 'sim'].includes(v)) return 'local';
  return null;
}

/** Split a settings/env RPC value (comma or whitespace separated). */
export function parseRpcUrls(value) {
  if (Array.isArray(value)) return value.flatMap((v) => parseRpcUrls(v));
  return String(value ?? '').split(/[\s,]+/).map((v) => v.trim()).filter(Boolean);
}

/**
 * Ordered, de-duplicated candidates: preferred endpoint(s) first, then the
 * built-in public fallbacks. A custom endpoint that fails therefore falls
 * back to public RPCs — the UI always shows which endpoint ended up used.
 */
export function rpcCandidates(preferred, fallbacks = BUILTIN_RPC_URLS) {
  const seen = new Set();
  const out = [];
  for (const url of [...parseRpcUrls(preferred), ...parseRpcUrls(fallbacks)]) {
    if (!seen.has(url)) { seen.add(url); out.push(url); }
  }
  return out;
}

/**
 * Endpoint label safe to show in screenshots/logs: built-in public URLs in
 * full; custom URLs as origin only (path/query may carry an API key).
 */
export function displayRpcUrl(url) {
  const raw = String(url ?? '');
  if (BUILTIN_RPC_URLS.includes(raw)) return raw;
  try {
    const u = new URL(raw);
    const hasPath = u.pathname && u.pathname !== '/';
    return u.origin + (hasPath || u.search ? '/…' : '');
  } catch { return raw.slice(0, 64); }
}

const hostOf = (url) => {
  try { return new URL(String(url)).host; } catch { return String(url ?? '').slice(0, 48); }
};

function cleanDetail(text, cap = 140) {
  return String(text ?? '')
    .replace(/https?:\/\/[^\s"')]+/g, (m) => hostOf(m))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, cap);
}

async function rpcCall(url, method, { fetchImpl, timeoutMs }) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller?.abort();
      const e = new Error(`timed out after ${timeoutMs}ms`);
      e.code = 'RPC_TIMEOUT';
      reject(e);
    }, timeoutMs);
  });
  try {
    const res = await Promise.race([
      fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: [] }),
        ...(controller ? { signal: controller.signal } : {}),
      }),
      timeout,
    ]);
    if (!res || typeof res.json !== 'function') throw new Error('invalid RPC response');
    if (res.ok === false || (typeof res.status === 'number' && res.status >= 400)) {
      const e = new Error(`HTTP ${res.status}`);
      e.code = 'RPC_HTTP';
      e.status = res.status;
      throw e;
    }
    const body = await Promise.race([res.json(), timeout]);
    const entry = Array.isArray(body) ? body[0] : body;
    if (entry?.error) {
      const e = new Error(cleanDetail(entry.error.message || 'JSON-RPC error', 100));
      e.code = 'RPC_JSONRPC';
      throw e;
    }
    if (entry?.result === undefined) throw new Error('empty RPC result');
    return entry.result;
  } finally {
    clearTimeout(timer);
  }
}

/** Probe one endpoint: must answer eth_chainId=97 and eth_blockNumber. */
export async function probeRpcUrl(url, { fetchImpl = globalThis.fetch, timeoutMs = 5000 } = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('fetch unavailable in this runtime');
  const chainId = Number(BigInt(await rpcCall(url, 'eth_chainId', { fetchImpl, timeoutMs })));
  if (chainId !== ZAMA_BSC_TESTNET.chainId) {
    const e = new Error(`wrong chain ${chainId} (expected 97)`);
    e.code = 'RPC_WRONG_CHAIN';
    throw e;
  }
  const blockNumber = Number(BigInt(await rpcCall(url, 'eth_blockNumber', { fetchImpl, timeoutMs })));
  return { rpcUrl: url, chainId, blockNumber };
}

export class RpcUnavailableError extends Error {
  constructor(attempts) {
    const last = attempts[attempts.length - 1];
    super(`No BSC testnet RPC endpoint answered (tried ${attempts.length}).`);
    this.name = 'RpcUnavailableError';
    this.code = 'RPC_UNAVAILABLE';
    this.attempts = attempts;
    this.causeText = 'Could not reach BSC testnet — every RPC endpoint failed.';
    this.actionText = 'Check your internet connection, then retry LIVE. '
      + 'You can also set a working RPC URL in Settings.';
    this.detailText = `tried ${attempts.length} endpoint(s)`
      + (last ? `; last ${hostOf(last.url)}: ${last.detail}` : '');
  }
}

/**
 * Try candidates in order until one probes OK.
 * Returns { rpcUrl, blockNumber, attempts } where attempts records every
 * endpoint tried (failures first, success last).
 */
export async function selectRpcUrl(candidates, {
  fetchImpl = globalThis.fetch, timeoutMs = 5000, onAttempt = null,
} = {}) {
  const attempts = [];
  for (const url of rpcCandidates(candidates, [])) {
    try {
      const ok = await probeRpcUrl(url, { fetchImpl, timeoutMs });
      attempts.push({ url, ok: true, detail: `block ${ok.blockNumber}` });
      onAttempt?.(attempts[attempts.length - 1]);
      return { rpcUrl: url, blockNumber: ok.blockNumber, attempts };
    } catch (e) {
      attempts.push({ url, ok: false, detail: shortRpcFailure(e) });
      onAttempt?.(attempts[attempts.length - 1]);
    }
  }
  throw new RpcUnavailableError(attempts);
}

/** One-line reason an RPC attempt failed — never a raw body/args dump. */
export function shortRpcFailure(e) {
  if (!e) return 'unknown error';
  if (e.code === 'RPC_TIMEOUT' || e.name === 'AbortError' || /timed? ?out/i.test(e.message || '')) return 'timed out';
  if (e.code === 'RPC_HTTP' || e.status) return `HTTP ${e.status}`;
  const msg = String(e.shortMessage || e.message || e);
  if (/fetch failed|HTTP request failed|network|socket|ECONN|ENOTFOUND|EAI_AGAIN|TLS|certificate/i.test(msg)) {
    const cause = e.cause?.code || e.cause?.message;
    return cause && !/fetch failed/i.test(String(cause))
      ? `connection failed (${cleanDetail(cause, 48)})` : 'connection failed';
  }
  return cleanDetail(msg.split('\n')[0], 100) || 'unknown error';
}

export function isRpcError(e) {
  if (!e) return false;
  if (e instanceof RpcUnavailableError) return true;
  if (['RPC_TIMEOUT', 'RPC_HTTP', 'RPC_JSONRPC', 'RPC_WRONG_CHAIN'].includes(e.code)) return true;
  const msg = `${e.name || ''} ${e.shortMessage || ''} ${e.message || ''} ${e.cause?.code || ''}`;
  return /fetch failed|HTTP request failed|network|socket|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|timed? ?out|abort|TLS|certificate|JSON-RPC|429|502|503|504/i.test(msg);
}

/**
 * Turn any error (especially viem's multi-screen dumps) into
 * { cause, action, detail, lines } — cause + next step + at most one
 * technical detail line. Request bodies, call args, docs URLs and library
 * versions are never included.
 */
export function friendlyError(e, { context = '' } = {}) {
  const raw = String(e?.message || e || 'unexpected failure');
  const done = (cause, action, detail = '') => ({
    cause, action, detail,
    lines: [cause, ...(action ? [action] : []), ...(detail ? [`detail: ${detail}`] : [])],
  });

  if (e?.causeText) return done(e.causeText, e.actionText || '', e.detailText || '');

  if (/NOT_INSTALLED|ERR_MODULE_NOT_FOUND|Cannot find (module|package)/.test(raw)) {
    return done(
      'NOT_INSTALLED: the Zama SDK is not installed next to FHErminal yet.',
      'Run: npm install @zama-fhe/sdk@3.9.2 viem@2.58.14 in the FHErminal folder, then retry LIVE.',
      'missing @zama-fhe/sdk',
    );
  }
  if (/NOT_VERIFIED: no FHERMINAL_PRIVATE_KEY|no .*private key/i.test(raw)) {
    return done(
      'NOT_VERIFIED: no testnet wallet key is available for LIVE mode.',
      'Unlock a vault in the TUI, or set FHERMINAL_PRIVATE_KEY in .env.local (testnet burn wallet only).',
    );
  }
  if (/has 0 tBNB|insufficient funds/i.test(raw)) {
    return done(
      'This wallet has no tBNB for gas on BSC testnet.',
      'Fund the wallet with a little tBNB from a BSC testnet faucet, then retry.',
      cleanDetail(raw.split('\n')[0], 120),
    );
  }
  if (/insufficient confidential/i.test(raw)) {
    return done(
      cleanDetail(raw.split('\n')[0], 160),
      'Seal funds first (: command deck -> Seal funds), then send again.',
    );
  }
  if (isRpcError(e)) {
    const fn = e?.functionName
      || raw.match(/function:\s*([A-Za-z0-9_]+)/)?.[1]
      || raw.match(/\b(balanceOf|confidentialBalanceOf|eth_call|eth_getBalance|eth_gasPrice)\b/)?.[1];
    const url = raw.match(/https?:\/\/[^\s"')]+/)?.[0];
    const where = url ? hostOf(url) : 'BSC testnet RPC';
    return done(
      'Could not reach BSC testnet — the RPC request failed.',
      'Check your internet connection, then retry. FHErminal also tries '
        + 'built-in fallback RPC endpoints automatically; a custom RPC URL '
        + 'can be set in Settings.',
      `${fn ? `${fn} via ` : ''}${where}: ${shortRpcFailure(e)}`,
    );
  }
  if (/user rejected|rejected the request/i.test(raw)) {
    return done('The request was rejected before broadcast.', 'Retry and confirm to continue.');
  }
  if (/execution reverted/i.test(raw)) {
    const reason = raw.match(/execution reverted(?::\s*([^\n]+))?/i)?.[1];
    return done(
      'The contract reverted this transaction.',
      'Check the amount, recipient and balances, then retry.',
      reason ? cleanDetail(reason, 120) : '',
    );
  }
  if (/relayer|decrypt/i.test(raw)) {
    return done(
      'The Zama relayer could not decrypt right now.',
      'Wait a few seconds and refresh balances; your funds are unaffected.',
      cleanDetail(raw.split('\n')[0], 120),
    );
  }
  // Generic: first meaningful line only, URLs reduced to host, capped.
  const first = raw.split('\n').map((l) => l.trim())
    .find((l) => l && !/^(Request body|Raw Call Arguments|Contract Call|Docs:|Version:|Details:)/i.test(l))
    || 'unexpected failure';
  return done(
    cleanDetail(first, 180),
    context ? `Retry ${context}; if it persists, check Settings (adapter/RPC) and your connection.` : '',
  );
}

/** Error whose .message is already the concise friendly text. */
export function toFriendlyError(e, opts) {
  if (e instanceof RpcUnavailableError) return e;
  const f = friendlyError(e, opts);
  const err = new Error(f.lines.join('\n'));
  err.causeText = f.cause;
  err.actionText = f.action;
  err.detailText = f.detail;
  err.code = e?.code;
  return err;
}
