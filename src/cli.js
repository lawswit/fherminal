#!/usr/bin/env node
// FHErminal — terminal-first confidential wallet on BNB Chain.
// Original code. UX/architecture reference: keyboard-first dual-balance
// terminal wallets (public vs shielded). Protocol target: Zama FHE
// confidential tokens on BSC testnet (live proof loop VERIFIED,
// evidence/proof-loop.md). Default demo runs the labeled local simulation.
//
// Exit codes: 0 success · 1 runtime failure / policy rejection ·
// 2 usage error (unknown command/option/adapter, bad or extra arguments).
// Errors print one clear line to stderr, never a raw stack trace.

import { LocalDemoAdapter } from './adapters/local.js';
import { ZamaAdapter } from './adapters/zama.js';
import { DEFAULT_POLICY, evaluateSpend, spentOnDay } from './core/policy.js';
import { leakCheck } from './core/leakcheck.js';
import { assertAddress, parseAmountArg } from './core/validate.js';
import { ZAMA_BSC_TESTNET } from './config.js';

const DEMO_RECIPIENT = '0x1111111111111111111111111111111111111111';
const DEMO_AUDITOR = '0x2222222222222222222222222222222222222222';
const ADAPTERS = ['local', 'zama'];

class UsageError extends Error {}

function makeAdapter(name) {
  if (name === 'zama') return new ZamaAdapter();
  if (name === 'local') return new LocalDemoAdapter();
  throw new UsageError(`unknown adapter "${String(name).slice(0, 32)}": expected --adapter local or --adapter zama`);
}

function banner(adapter) {
  const lines = [
    'FHErminal — terminal confidential wallet · BNB Chain',
    'Public balance visible · confidential amounts encrypted',
    `Adapter: ${adapter.describe()}`,
  ];
  const width = Math.max(...lines.map((l) => l.length)) + 2;
  console.log(`┌${'─'.repeat(width)}┐`);
  for (const l of lines) console.log(`│ ${l.padEnd(width - 1)}│`);
  console.log(`└${'─'.repeat(width)}┘`);
}

async function dashboard(adapter, policy) {
  const b = await adapter.balances();
  const sim = adapter.kind === 'local-simulation';
  console.log('\nDASHBOARD');
  if (b.address) console.log(`  Wallet address        : ${b.address}`);
  console.log(`  Public balance        : ${b.public} cUSDT ${sim ? '(SIMULATED — not on-chain)' : '(visible on-chain)'}`);
  console.log(`  Confidential balance  : ${b.confidential} cUSDT ${sim ? '(SIMULATED — not encrypted)' : '(amount encrypted)'}`);
  console.log(`  Balance handle        : ${b.confidentialHandle}`);
  console.log(`  Policy caps           : per-tx ${policy.capPerTx} · daily ${policy.dailyCap} · audit above ${policy.requireAuditAbove}`);
  console.log('  Privacy boundary      : addresses + timing public, amounts encrypted');
}

function printLeak(ctx) {
  const r = leakCheck(ctx);
  console.log(`  Leak-check: ${r.level.toUpperCase()} (score ${r.score}/100)`);
  for (const w of r.warnings) console.log(`    ! ${w}`);
  return r;
}

function printReceipt(receipt) {
  const id = receipt.id ?? 'not returned by SDK (no hash fabricated)';
  const handle = receipt.handle ? ` handle=${receipt.handle}` : '';
  console.log(`  Receipt ${id} status=${receipt.status}${handle}`);
}

async function guardedSend(adapter, policy, recipient, amount, { auditor = false } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const verdict = evaluateSpend({
    amount, recipient, policy,
    spentToday: spentOnDay(adapter.history, today),
    hasAuditorDisclosure: auditor,
  });
  console.log(`\nSEND ${amount} cUSDT (confidential) -> ${recipient}`);
  if (!verdict.allowed) {
    console.log('  POLICY GUARD: REJECTED');
    for (const r of verdict.reasons) console.log(`    x ${r}`);
    return { verdict, receipt: null };
  }
  console.log('  POLICY GUARD: allowed');
  const lastWrap = [...adapter.history].reverse().find((h) => h.type === 'wrap');
  printLeak({
    amount,
    lastWrapAmount: lastWrap?.amount,
    minutesSinceWrap: lastWrap ? Math.round((Date.now() - Date.parse(lastWrap.at)) / 60000) : undefined,
    recipientReused: adapter.history.some((h) => h.recipient === recipient),
    publicRpc: adapter.kind !== 'local-simulation',
  });
  const receipt = await adapter.sendConfidential(recipient, amount);
  printReceipt(receipt);
  return { verdict, receipt };
}

async function runDemo(adapter, policy) {
  banner(adapter);
  await dashboard(adapter, policy);

  console.log('\n[1] WRAP 1000 cUSDT public -> confidential (shield)');
  let r = await adapter.wrap(1000);
  printReceipt(r);
  await dashboard(adapter, policy);

  console.log('\n[2] AGENT tries to send 900 (above per-tx cap) — guard must reject');
  await guardedSend(adapter, policy, DEMO_RECIPIENT, 900);

  console.log('\n[3] LEAK-CHECK a planned send of 1000 (= wrap amount, minutes after wrap)');
  printLeak({ amount: 1000, lastWrapAmount: 1000, minutesSinceWrap: 3, publicRpc: true });

  console.log('\n[4] SEND 137.5 with auditor disclosure — allowed, lower leak score');
  await guardedSend(adapter, policy, DEMO_RECIPIENT, 137.5, { auditor: true });

  console.log('\n[5] AUDITOR selective disclosure (view-only, cannot spend)');
  r = await adapter.grantAuditor(DEMO_AUDITOR, 'balance+history');
  console.log(`  Grant receipt ${r.id} status=${r.status}`);
  const view = await adapter.auditorView(DEMO_AUDITOR);
  console.log(`  Auditor authorized=${view.authorized} canSpend=${view.canSpend} scope=${view.scope}`);
  console.log(`  Auditor sees confidential balance=${view.balances.confidential}, history entries=${view.history.length}`);
  const stranger = await adapter.auditorView('0x3333333333333333333333333333333333333333');
  console.log(`  Stranger authorized=${stranger.authorized} (${stranger.reason})`);

  console.log('\n[6] UNWRAP 200 confidential -> public');
  r = await adapter.unwrap(200);
  printReceipt(r);
  await dashboard(adapter, policy);

  console.log('\nHISTORY');
  for (const h of adapter.history) {
    console.log(`  ${h.id} ${h.at} ${h.type} amount=${h.amount} status=${h.status}${h.recipient ? ` to=${h.recipient}` : ''}`);
  }
  console.log('\nDemo complete. All receipts above are SIMULATED (local adapter).');
  console.log('Live path: Zama adapter on BSC testnet — proof loop VERIFIED, tx hashes in evidence/proof-loop.md.');
}

const HELP = `FHErminal — terminal-first confidential wallet (BNB Chain, Zama track)

Usage: node src/cli.js <command> [args] [--adapter local|zama]

Commands:
  dashboard                 Dual public vs confidential balance
  wrap <amount>             Shield public -> confidential
  send <to> <amount> [--audit]  Confidential send (policy guard + leak-check)
  unwrap <amount>           Confidential -> public
  audit grant <address>     Grant auditor selective disclosure (view-only)
  audit view <address>      Show what an authorized auditor can see
  policy                    Show agent spend-guard policy
  leak-check <amount> [--wrap-amount <n>] [--minutes-since-wrap <n>]
             [--reused] [--fresh] [--private-rpc]
                            Score metadata leakage for a planned send
  history                   History of this process (simulated receipts locally)
  settings                  RPC / network settings
  demo                      Non-interactive scripted demo (local simulation only)
  tui                       Full-screen TUI (create/import, password, palette)
  (no command, TTY)         Same full-screen TUI

Notes:
  Default adapter is the LOCAL SIMULATION (labeled, no fake tx hashes).
  --adapter zama selects the Zama BSC-testnet adapter: live proof loop
  VERIFIED (evidence/proof-loop.md); auditor ACL on-chain NOT VERIFIED.
  Amounts are plain decimals with at most 6 decimal places.
  Privacy boundary: amounts/balances encrypted; addresses + timing public.
  Exit codes: 0 success, 1 runtime/policy rejection, 2 usage error.`;

async function interactive(adapterName) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('the TUI needs an interactive terminal (TTY); use `demo` or a command like `dashboard` in scripts/pipes');
  }
  const { runTui } = await import('./tui/app.js');
  await runTui({ adapterName });
}

/**
 * Split argv into adapter name + remaining tokens.
 * Supports --adapter <name> and --adapter=<name> anywhere; anything
 * else starting with -- is left for per-command validation so unknown
 * options error instead of being silently ignored.
 */
function parseGlobal(argv) {
  let adapterName = 'local';
  let seen = false;
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const tok = argv[i];
    if (tok === '--adapter' || tok.startsWith('--adapter=')) {
      if (seen) throw new UsageError('--adapter given more than once');
      seen = true;
      const value = tok === '--adapter' ? argv[i + 1] : tok.slice('--adapter='.length);
      if (tok === '--adapter') i += 1;
      if (!value || value.startsWith('--')) {
        throw new UsageError(`--adapter needs a value: ${ADAPTERS.join(' or ')}`);
      }
      if (!ADAPTERS.includes(value)) {
        throw new UsageError(`unknown adapter "${value.slice(0, 32)}": expected --adapter local or --adapter zama`);
      }
      adapterName = value;
    } else {
      rest.push(tok);
    }
  }
  return { adapterName, rest };
}

/** Reject unknown --options and enforce exact positional count. */
function positionals(args, { allowedFlags = [], usage }) {
  const pos = [];
  const flags = new Set();
  for (const tok of args) {
    if (tok.startsWith('--')) {
      if (!allowedFlags.includes(tok)) throw new UsageError(`unknown option "${tok.slice(0, 32)}"\nusage: ${usage}`);
      flags.add(tok);
    } else {
      pos.push(tok);
    }
  }
  return { pos, flags };
}

function expectCount(pos, n, usage) {
  if (pos.length !== n) {
    throw new UsageError(`expected ${n} argument(s), got ${pos.length}\nusage: ${usage}`);
  }
}

function parseLeakCheck(args) {
  const usage = 'leak-check <amount> [--wrap-amount <n>] [--minutes-since-wrap <n>] [--reused] [--fresh] [--private-rpc]';
  const ctx = { publicRpc: true };
  const pos = [];
  for (let i = 0; i < args.length; i += 1) {
    const tok = args[i];
    if (tok === '--reused') ctx.recipientReused = true;
    else if (tok === '--fresh') ctx.freshRecipient = true;
    else if (tok === '--private-rpc') ctx.publicRpc = false;
    else if (tok === '--wrap-amount' || tok === '--minutes-since-wrap') {
      const value = args[i + 1];
      if (value == null || value.startsWith('--')) throw new UsageError(`${tok} needs a value\nusage: ${usage}`);
      i += 1;
      if (tok === '--wrap-amount') ctx.lastWrapAmount = parseAmountArg(value, 'wrap amount');
      else {
        if (!/^\d+$/.test(value)) throw new UsageError(`invalid --minutes-since-wrap "${value.slice(0, 32)}": expected a non-negative whole number of minutes`);
        ctx.minutesSinceWrap = Number(value);
      }
    } else if (tok.startsWith('--')) {
      throw new UsageError(`unknown option "${tok.slice(0, 32)}"\nusage: ${usage}`);
    } else pos.push(tok);
  }
  expectCount(pos, 1, usage);
  ctx.amount = parseAmountArg(pos[0], 'leak-check amount');
  return ctx;
}

async function main() {
  const { adapterName, rest: args } = parseGlobal(process.argv.slice(2));
  const adapter = makeAdapter(adapterName);
  const policy = { ...DEFAULT_POLICY };
  const [cmd, ...rest] = args;

  switch (cmd) {
    case undefined:
      if (process.stdin.isTTY && process.stdout.isTTY) await interactive(adapterName);
      else console.log(HELP);
      break;
    case '--help': case '-h': case 'help':
      expectCount(rest, 0, 'node src/cli.js --help');
      console.log(HELP);
      break;
    case 'tui': {
      const { pos } = positionals(rest, { usage: 'tui [--adapter local|zama]' });
      expectCount(pos, 0, 'tui [--adapter local|zama]');
      await interactive(adapterName);
      break;
    }
    case 'demo': {
      const { pos } = positionals(rest, { usage: 'demo' });
      expectCount(pos, 0, 'demo');
      if (adapterName !== 'local') {
        throw new Error('demo is a LOCAL SIMULATION script and refuses --adapter zama (it would otherwise send live testnet transactions while labeled simulated). For live read-only balances use `dashboard --adapter zama`.');
      }
      await runDemo(adapter, policy);
      break;
    }
    case 'dashboard': {
      const { pos } = positionals(rest, { usage: 'dashboard [--adapter local|zama]' });
      expectCount(pos, 0, 'dashboard [--adapter local|zama]');
      banner(adapter);
      await dashboard(adapter, policy);
      break;
    }
    case 'wrap': case 'unwrap': {
      const { pos } = positionals(rest, { usage: `${cmd} <amount>` });
      expectCount(pos, 1, `${cmd} <amount>`);
      const amount = parseAmountArg(pos[0], `${cmd} amount`);
      printReceipt(await adapter[cmd](amount));
      await dashboard(adapter, policy);
      break;
    }
    case 'send': {
      const { pos, flags } = positionals(rest, { allowedFlags: ['--audit'], usage: 'send <to> <amount> [--audit]' });
      expectCount(pos, 2, 'send <to> <amount> [--audit]');
      const recipient = assertAddress(pos[0], 'recipient address');
      const amount = parseAmountArg(pos[1], 'send amount');
      const { verdict } = await guardedSend(adapter, policy, recipient, amount, { auditor: flags.has('--audit') });
      if (!verdict.allowed) process.exitCode = 1;
      break;
    }
    case 'audit': {
      const [sub, ...subRest] = rest;
      if (sub !== 'grant' && sub !== 'view') {
        throw new UsageError('usage: audit grant|view <address>');
      }
      const { pos } = positionals(subRest, { usage: `audit ${sub} <address>` });
      expectCount(pos, 1, `audit ${sub} <address>`);
      const address = assertAddress(pos[0], 'auditor address');
      if (sub === 'grant') printReceipt(await adapter.grantAuditor(address));
      else console.log(JSON.stringify(await adapter.auditorView(address), null, 2));
      break;
    }
    case 'policy': {
      const { pos } = positionals(rest, { usage: 'policy' });
      expectCount(pos, 0, 'policy');
      console.log(JSON.stringify(policy, null, 2));
      break;
    }
    case 'leak-check':
      printLeak(parseLeakCheck(rest));
      break;
    case 'history': {
      const { pos } = positionals(rest, { usage: 'history' });
      expectCount(pos, 0, 'history');
      const entries = adapter.history.map(({ raw, ...entry }) => entry);
      console.log(JSON.stringify(entries, (k, v) => (typeof v === 'bigint' ? v.toString() : v), 2));
      break;
    }
    case 'settings': {
      const { pos } = positionals(rest, { usage: 'settings [--adapter local|zama]' });
      expectCount(pos, 0, 'settings [--adapter local|zama]');
      console.log(JSON.stringify({
        network: ZAMA_BSC_TESTNET.network,
        chainId: ZAMA_BSC_TESTNET.chainId,
        rpcUrl: process.env.BSC_TESTNET_RPC || ZAMA_BSC_TESTNET.rpcUrl,
        adapter: adapter.kind,
        mode: adapterName === 'zama' ? 'live-testnet' : 'local-simulation',
        ...(adapterName === 'zama'
          ? { auditorAcl: 'NOT VERIFIED (grant/view on-chain pending)' }
          : { note: 'Local simulation: no chain, no real encryption, no tx hashes.' }),
        privacy: 'RPC provider sees IP + addresses. Amounts encrypted under Zama FHE; addresses/timing public.',
      }, null, 2));
      break;
    }
    default:
      throw new UsageError(`unknown command: ${String(cmd).slice(0, 32)}\n\n${HELP}`);
  }
}

main().catch((e) => {
  // One clear line, no stack trace, no raw SDK dump. Our own errors are
  // already single-line; foreign errors keep only their first line.
  const raw = e instanceof Error ? e.message : String(e);
  const firstLine = raw.split('\n').find((l) => l.trim() !== '') ?? 'unexpected failure';
  const message = e instanceof UsageError ? raw : firstLine.slice(0, 300);
  console.error(`error: ${message}`);
  process.exitCode = e instanceof UsageError || e?.name === 'ValidationError' ? 2 : 1;
});
