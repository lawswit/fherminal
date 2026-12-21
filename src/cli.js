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
import { displayRpcUrl, friendlyError } from './core/network.js';
import { listWallets, saveWallet, unlockWallet, walletPath, MIN_PASSWORD } from './tui/keystore.js';
import { createHash } from 'node:crypto';
import { CURRENT_VERSION, cleanupUpdateBackups } from './core/update.js';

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
  if (b.rpcUrl) console.log(`  RPC endpoint          : ${displayRpcUrl(b.rpcUrl)}`);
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


// --- Wallet commands (same keystore as the TUI: ~/.fherminal/*.json) ---
// Passphrase: FHERMINAL_PASSPHRASE env, else hidden TTY prompt.
// Seed input: FHERMINAL_SEED env, else hidden TTY prompt.
// Seed is printed ONLY with explicit --show-seed or a yes at the prompt.

function bip39ChecksumValid(words, wordlist) {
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
  const hashBits = [...createHash('sha256').update(entropy).digest()]
    .map((b) => b.toString(2).padStart(8, '0')).join('');
  return hashBits.slice(0, csLen) === bits.slice(bits.length - csLen);
}

const normalizeSeed = (v) => String(v || '').trim().toLowerCase().split(/\s+/).filter(Boolean).join(' ');

async function deriveAddress(mnemonic) {
  const { mnemonicToAccount, english } = await import('viem/accounts');
  const words = normalizeSeed(mnemonic).split(' ');
  if (!bip39ChecksumValid(words, english)) {
    throw new Error('invalid seed phrase — unknown word or bad BIP39 checksum');
  }
  return mnemonicToAccount(words.join(' ')).address;
}

/** Hidden TTY prompt (echoes * for passphrase, nothing for seed). */
function promptHidden(label, { mask = true } = {}) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('no interactive terminal: set FHERMINAL_PASSPHRASE (and FHERMINAL_SEED for restore) in the environment, or run in a TTY');
  }
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    let value = '';
    process.stdout.write(label);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const done = (fn, arg) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
      process.stdout.write('\n');
      fn(arg);
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') return done(resolve, value);
        if (ch === '\x03') return done(reject, new Error('cancelled'));
        if (ch === '\x7f' || ch === '\b') {
          if (value) { value = value.slice(0, -1); if (mask) process.stdout.write('\b \b'); }
        } else if (ch >= ' ') {
          value += ch;
          if (mask) process.stdout.write('*');
        }
      }
    };
    stdin.on('data', onData);
  });
}

async function getPassphrase({ confirm = false } = {}) {
  const env = process.env.FHERMINAL_PASSPHRASE;
  if (env) {
    if (env.length < MIN_PASSWORD) throw new Error(`passphrase must be at least ${MIN_PASSWORD} characters`);
    return env;
  }
  const first = await promptHidden('Passphrase: ');
  if (first.length < MIN_PASSWORD) throw new Error(`passphrase must be at least ${MIN_PASSWORD} characters`);
  if (confirm) {
    const second = await promptHidden('Confirm passphrase: ');
    if (second !== first) throw new Error('passphrases do not match');
  }
  return first;
}

async function getSeed() {
  if (process.env.FHERMINAL_SEED) return normalizeSeed(process.env.FHERMINAL_SEED);
  return normalizeSeed(await promptHidden('Seed phrase (input hidden): ', { mask: false }));
}

async function maybeShowSeed(mnemonic, showSeed) {
  let show = showSeed;
  if (!show && process.stdin.isTTY && process.stdout.isTTY) {
    const answer = await promptHidden('Show seed phrase now for backup? [y/N] ', { mask: false });
    show = /^y(es)?$/i.test(answer.trim());
  }
  if (show) {
    console.log('  Seed phrase (write it down offline, never share it):');
    console.log(`  ${mnemonic}`);
  } else {
    console.log('  Seed phrase not shown. Export it later with: wallet export --show-seed');
  }
}

function pickWallet(name) {
  const wallets = listWallets();
  if (!wallets.length) throw new Error('no vault found — create one with `wallet create` or restore with `wallet restore`');
  if (name) {
    const found = wallets.find((w) => w.name === name);
    if (!found) throw new Error(`vault "${name}" not found (have: ${wallets.map((w) => w.name).join(', ')})`);
    return found;
  }
  if (wallets.length > 1) {
    throw new Error(`multiple vaults (${wallets.map((w) => w.name).join(', ')}) — pass a vault name`);
  }
  return wallets[0];
}

function uniqueRestoredName() {
  const names = new Set(listWallets().map((w) => w.name));
  if (!names.has('wallet-restored')) return 'wallet-restored';
  for (let i = 2; ; i += 1) {
    if (!names.has(`wallet-restored-${i}`)) return `wallet-restored-${i}`;
  }
}

async function walletCommand(rest) {
  const [sub, ...subRest] = rest;
  const usage = 'wallet create|restore|export|address|forgot [name] [--show-seed]';
  if (!['create', 'restore', 'export', 'address', 'forgot'].includes(sub)) {
    throw new UsageError(`usage: ${usage}`);
  }
  const { pos, flags } = positionals(subRest, {
    allowedFlags: sub === 'create' || sub === 'export' ? ['--show-seed'] : [],
    usage: `wallet ${sub} [name]${sub === 'create' || sub === 'export' ? ' [--show-seed]' : ''}`,
  });
  if (pos.length > 1) throw new UsageError(`expected at most 1 argument, got ${pos.length}\nusage: ${usage}`);
  const name = pos[0];

  if (sub === 'address') {
    const wallets = name ? [pickWallet(name)] : listWallets();
    if (!wallets.length) throw new Error('no vault found — create one with `wallet create`');
    for (const w of wallets) console.log(`${w.name}  ${w.address}  ${w.file}`);
    return;
  }

  if (sub === 'create') {
    const { generateMnemonic, english } = await import('viem/accounts');
    const mnemonic = generateMnemonic(english);
    const address = await deriveAddress(mnemonic);
    const vaultName = name || 'wallet';
    const passphrase = await getPassphrase({ confirm: true });
    const file = saveWallet({ name: vaultName, address, mnemonic }, passphrase);
    console.log(`Vault "${vaultName}" created.`);
    console.log(`  Address : ${address}`);
    console.log(`  Keystore: ${file} (scrypt + AES-256-GCM, passphrase never stored)`);
    await maybeShowSeed(mnemonic, flags.has('--show-seed'));
    return;
  }

  if (sub === 'forgot') {
    console.log('Forgot passphrase: a passphrase cannot be reset or recovered.');
    console.log('It only encrypts the local keystore. Restore the same vault');
    console.log('from your 12-word seed phrase with a new passphrase; the old');
    console.log('vault file is left untouched.');
  }

  if (sub === 'restore' || sub === 'forgot') {
    const mnemonic = await getSeed();
    const address = await deriveAddress(mnemonic);
    const vaultName = name || (sub === 'forgot' ? uniqueRestoredName() : 'wallet-restored');
    const passphrase = await getPassphrase({ confirm: true });
    const file = saveWallet({ name: vaultName, address, mnemonic }, passphrase);
    console.log(`Vault "${vaultName}" restored.`);
    console.log(`  Address : ${address}`);
    console.log(`  Keystore: ${file}`);
    return;
  }

  // export: address + keystore path; seed only on explicit confirmation.
  const meta = pickWallet(name);
  const passphrase = await getPassphrase();
  let unlocked;
  try {
    unlocked = unlockWallet(meta.file, passphrase);
  } catch {
    throw new Error('wrong passphrase — vault stays sealed');
  }
  console.log(`Vault "${meta.name}"`);
  console.log(`  Address : ${meta.address}`);
  console.log(`  Keystore: ${meta.file}`);
  console.log('  Private key is never printed.');
  await maybeShowSeed(unlocked.mnemonic, flags.has('--show-seed'));
}

const HELP = `FHErminal — terminal-first confidential wallet (BNB Chain, Zama track)

Usage: node src/cli.js <command> [args] [--adapter local|zama]

Commands:
  dashboard                 Dual public vs confidential balance
  wrap <amount>             Shield public -> confidential
  send <to> <amount> [--audit]  Confidential send (policy guard + leak-check)
  unwrap <amount>           Confidential -> public
  wallet create [name] [--show-seed]
                            Create vault (same keystore as TUI)
  wallet restore [name]     Restore vault from seed phrase
  wallet forgot [name]      Passphrase cannot be reset; restore from seed
  wallet export [name] [--show-seed]
                            Address + keystore path; seed only if confirmed
  wallet address [name]     List vault name(s) and address(es)
  audit grant <address>     Grant auditor ACL decryption delegation
  audit revoke <address>    Revoke auditor ACL delegation
  audit status <address>    Auditor ACL delegation status
  audit view <address>      Show what an authorized auditor can see
  guard cap <amount>        Set ENCRYPTED per-tx cap (GuardV2, enforced)
  guard budget <amount>     Set ENCRYPTED daily budget (decrements on-chain)
  guard operator            Authorize GuardV2 as ERC-7984 operator (1 day)
  guard agent <address>     Authorize agent spend path (still cap+budget bound)
  guard spend <to> <amount> Guarded spend; over cap/budget transfers 0
  guard remaining           Decrypt remaining daily budget
  guard auditor <address>   Auditor view of cap/remaining/last transfer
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
  VERIFIED (evidence/proof-loop.md); auditor ACL delegation LIVE VERIFIED
  (evidence/auditor-acl.md: auditor decrypts, cannot spend, revoke works);
  FHE guard ENFORCED cap+daily budget LIVE VERIFIED (GuardV2
  0xabddf16203a39311ec209d54d23e1e2b2d856b5e, evidence/fhe-guard-v2.md):
  overspend and exhausted budget transfer 0 on-chain, no revert.
  Wallet passphrase: FHERMINAL_PASSPHRASE env or hidden prompt; seed
  input: FHERMINAL_SEED env or hidden prompt; seed prints only with
  --show-seed or an explicit yes. Vaults live in ~/.fherminal/.
  Amounts are plain decimals with at most 6 decimal places.
  Privacy boundary: amounts/balances encrypted; addresses + timing public.
  Exit codes: 0 success, 1 runtime/policy rejection, 2 usage error.`;

async function interactive(adapterName) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('the TUI needs an interactive terminal (TTY); use `demo` or a command like `dashboard` in scripts/pipes');
  }
  cleanupUpdateBackups();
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
    case '--version': case '-v': case 'version':
      expectCount(rest, 0, 'fherminal --version');
      console.log(`FHErminal v${CURRENT_VERSION}`);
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
      if (!['grant', 'revoke', 'status', 'view'].includes(sub)) {
        throw new UsageError('usage: audit grant|revoke|status|view <address>');
      }
      const { pos } = positionals(subRest, { usage: `audit ${sub} <address>` });
      expectCount(pos, 1, `audit ${sub} <address>`);
      const address = assertAddress(pos[0], 'auditor address');
      if (sub === 'grant') printReceipt(await adapter.grantAuditor(address));
      else if (sub === 'revoke') printReceipt(await adapter.revokeAuditor(address));
      else if (sub === 'status') {
        if (typeof adapter.delegationStatus === 'function') {
          console.log(JSON.stringify(await adapter.delegationStatus(address), null, 2));
        } else {
          const view = await adapter.auditorView(address);
          console.log(JSON.stringify({
            auditor: address, isActive: view.authorized, canSpend: false,
            mode: 'local-simulation',
          }, null, 2));
        }
      } else console.log(JSON.stringify(await adapter.auditorView(address), null, 2));
      break;
    }
    case 'guard': {
      const [sub, ...subRest] = rest;
      const subs = ['cap', 'budget', 'operator', 'agent', 'spend', 'remaining', 'auditor'];
      if (!subs.includes(sub)) throw new UsageError(`usage: guard ${subs.join('|')} [args]`);
      if (sub === 'cap' || sub === 'budget') {
        const { pos } = positionals(subRest, { usage: `guard ${sub} <amount>` });
        expectCount(pos, 1, `guard ${sub} <amount>`);
        const amount = parseAmountArg(pos[0], `${sub} amount`);
        printReceipt(await (sub === 'cap' ? adapter.guardSetCap(amount) : adapter.guardSetDailyBudget(amount)));
      } else if (sub === 'operator') {
        printReceipt(await adapter.guardAuthorizeOperator());
      } else if (sub === 'agent' || sub === 'auditor') {
        const { pos } = positionals(subRest, { usage: `guard ${sub} <address>` });
        expectCount(pos, 1, `guard ${sub} <address>`);
        const address = assertAddress(pos[0], `${sub} address`);
        printReceipt(await (sub === 'agent' ? adapter.guardSetAgent(address) : adapter.guardGrantAuditorView(address)));
      } else if (sub === 'spend') {
        const { pos } = positionals(subRest, { usage: 'guard spend <to> <amount>' });
        expectCount(pos, 2, 'guard spend <to> <amount>');
        printReceipt(await adapter.guardSpend(assertAddress(pos[0], 'recipient address'), parseAmountArg(pos[1], 'send amount')));
      } else {
        console.log(JSON.stringify(await adapter.guardRemaining(), null, 2));
      }
      break;
    }
    case 'wallet':
      await walletCommand(rest);
      break;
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
        rpcUrl: displayRpcUrl(process.env.BSC_TESTNET_RPC || ZAMA_BSC_TESTNET.rpcUrl),
        rpcFallbacks: ZAMA_BSC_TESTNET.rpcUrls,
        adapter: adapter.kind,
        mode: adapterName === 'zama' ? 'live-testnet' : 'local-simulation',
        ...(adapterName === 'zama'
          ? {
              auditorAcl: 'LIVE VERIFIED (Zama ACL delegation, evidence/auditor-acl.md)',
              fheGuardV2: '0xabddf16203a39311ec209d54d23e1e2b2d856b5e (ENFORCED encrypted cap+daily budget, overspend transfers 0, evidence/fhe-guard-v2.md)',
            }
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
  // Human-readable cause + next step + one detail line. Never a raw
  // viem/SDK dump (request body, call args, docs, version).
  if (e instanceof UsageError) console.error(`error: ${e.message}`);
  else for (const line of friendlyError(e).lines) console.error(`error: ${line}`);
  process.exitCode = e instanceof UsageError || e?.name === 'ValidationError' ? 2 : 1;
});
