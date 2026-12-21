import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSpend, spentOnDay, DEFAULT_POLICY } from '../src/core/policy.js';
import { leakCheck } from '../src/core/leakcheck.js';
import { LocalDemoAdapter } from '../src/adapters/local.js';
import { ZamaAdapter } from '../src/adapters/zama.js';

const TO = '0x1111111111111111111111111111111111111111';

test('policy allows a normal send within caps', () => {
  const v = evaluateSpend({ amount: 50, recipient: TO });
  assert.equal(v.allowed, true);
  assert.equal(v.requiresAudit, false);
});

test('policy rejects amount above per-tx cap', () => {
  const v = evaluateSpend({ amount: 900, recipient: TO });
  assert.equal(v.allowed, false);
  assert.match(v.reasons.join(' '), /per-transaction cap/);
});

test('policy rejects when daily cap would be exceeded', () => {
  const v = evaluateSpend({ amount: 200, recipient: TO, spentToday: 900, hasAuditorDisclosure: true });
  assert.equal(v.allowed, false);
  assert.match(v.reasons.join(' '), /daily cap/);
});

test('policy enforces allowlist when configured', () => {
  const policy = { ...DEFAULT_POLICY, allowlist: [TO] };
  assert.equal(evaluateSpend({ amount: 10, recipient: TO, policy }).allowed, true);
  assert.equal(evaluateSpend({ amount: 10, recipient: '0x9999', policy }).allowed, false);
});

test('policy requires auditor disclosure above threshold', () => {
  const no = evaluateSpend({ amount: 150, recipient: TO });
  assert.equal(no.allowed, false);
  assert.equal(no.requiresAudit, true);
  const yes = evaluateSpend({ amount: 150, recipient: TO, hasAuditorDisclosure: true });
  assert.equal(yes.allowed, true);
});

test('policy rejects invalid amount and missing recipient', () => {
  assert.equal(evaluateSpend({ amount: -5, recipient: TO }).allowed, false);
  assert.equal(evaluateSpend({ amount: 10, recipient: '' }).allowed, false);
});

test('spentOnDay sums only sends on that UTC day', () => {
  const history = [
    { type: 'send', amount: 100, status: 'simulated', at: '2026-12-21T01:00:00.000Z' },
    { type: 'send', amount: 50, status: 'simulated', at: '2026-12-21T23:00:00.000Z' },
    { type: 'wrap', amount: 999, status: 'simulated', at: '2026-12-21T02:00:00.000Z' },
    { type: 'send', amount: 70, status: 'simulated', at: '2026-12-20T02:00:00.000Z' },
  ];
  assert.equal(spentOnDay(history, '2026-12-21'), 150);
});

test('leak-check flags exact wrap-amount correlation as high', () => {
  const r = leakCheck({ amount: 1000, lastWrapAmount: 1000, minutesSinceWrap: 3, publicRpc: true });
  assert.equal(r.level, 'high');
  assert.ok(r.score >= 50);
  assert.match(r.warnings.join(' '), /correlate wrap/);
});

test('leak-check always states the honest boundary', () => {
  const r = leakCheck({ amount: 137.5 });
  assert.match(r.warnings[0], /addresses and transaction timing remain public/);
  assert.equal(r.level, 'low');
});

test('leak-check scores reused recipient and round amount', () => {
  const r = leakCheck({ amount: 200, recipientReused: true });
  assert.ok(r.score >= 25);
  assert.equal(r.level, 'medium');
});

test('local adapter wrap/send/unwrap moves simulated balances, no fake tx hash', () => {
  const a = new LocalDemoAdapter();
  const w = a.wrap(1000);
  assert.equal(w.status, 'simulated');
  assert.match(w.handle, /^sim_handle_/);
  assert.equal('txHash' in w, false);
  a.sendConfidential(TO, 137.5);
  a.unwrap(200);
  const b = a.balances();
  assert.equal(b.public, 4200);
  assert.equal(b.confidential, 662.5);
});

test('local adapter rejects overspend', () => {
  const a = new LocalDemoAdapter();
  assert.throws(() => a.sendConfidential(TO, 1), /insufficient confidential/);
  assert.throws(() => a.wrap(999999), /insufficient public/);
});

test('auditor grant is view-only; stranger sees nothing', () => {
  const a = new LocalDemoAdapter();
  a.wrap(500);
  a.grantAuditor('0x2222222222222222222222222222222222222222');
  const view = a.auditorView('0x2222222222222222222222222222222222222222');
  assert.equal(view.authorized, true);
  assert.equal(view.canSpend, false);
  assert.equal(view.balances.confidential, 500);
  assert.equal(a.auditorView('0x3333').authorized, false);
  a.revokeAuditor('0x2222222222222222222222222222222222222222');
  assert.equal(a.auditorView('0x2222222222222222222222222222222222222222').authorized, false);
});

test('zama adapter refuses with NOT_VERIFIED instead of faking live', async () => {
  // Deterministic, no network: loadEnv:false + no key means the adapter
  // must refuse before any SDK/relayer/RPC call, even though the funded
  // proof loop is verified live (evidence/proof-loop.md).
  const z = new ZamaAdapter({ loadEnv: false, privateKey: null });
  assert.equal(z.live, false);
  assert.equal(z.config.chainId, 97);
  assert.match(z.config.cUSDCMock, /^0x[0-9a-fA-F]{40}$/);
  assert.match(z.describe(), /live proof loop VERIFIED/);
  await assert.rejects(() => z.wrap(1), /NOT_VERIFIED/);
  await assert.rejects(() => z.balances(), /NOT_VERIFIED/);
  await assert.rejects(() => z.grantAuditor('0x2222222222222222222222222222222222222222'), /NOT_VERIFIED/);
  // Invalid input is rejected before any key/network access.
  await assert.rejects(() => z.grantAuditor('0x123'), /invalid auditor address/);
  await assert.rejects(() => z.sendConfidential('0x123', 10), /invalid recipient address/);
  await assert.rejects(() => z.wrap(-5), /wrap amount must be a positive number/);
  await assert.rejects(() => z.wrap(1.1234567), /at most 6 decimal places/);
});

// --- QA regression suite (CLI + validation hardening) ---

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseAmountArg, assertAddress, isValidAddress } from '../src/core/validate.js';
import { parseEnvContent } from '../src/env.js';

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'cli.js');
const AUD = '0x2222222222222222222222222222222222222222';
const ZERO = '0x0000000000000000000000000000000000000000';

function cli(...args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', input: '', timeout: 30000 });
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

test('policy rejects invalid and zero recipient addresses', () => {
  for (const bad of ['0x123', 'notanaddress', '0x' + 'g'.repeat(40), ZERO, 123, null]) {
    const v = evaluateSpend({ amount: 10, recipient: bad });
    assert.equal(v.allowed, false, `recipient=${bad}`);
  }
  assert.match(evaluateSpend({ amount: 10, recipient: '0x123' }).reasons.join(' '), /valid 0x address/);
  assert.match(evaluateSpend({ amount: 10, recipient: ZERO }).reasons.join(' '), /zero address/);
});

test('policy fails closed on NaN caps, NaN spent-today, excess precision', () => {
  const nanCaps = { capPerTx: NaN, dailyCap: NaN, allowlist: [], requireAuditAbove: NaN };
  assert.equal(evaluateSpend({ amount: 99999, recipient: TO, policy: nanCaps }).allowed, false);
  assert.equal(evaluateSpend({ amount: 10, recipient: TO, spentToday: NaN }).allowed, false);
  assert.equal(evaluateSpend({ amount: 1.1234567, recipient: TO }).allowed, false);
  assert.equal(evaluateSpend({ amount: Infinity, recipient: TO }).allowed, false);
  // Non-string recipient with allowlist must reject, not throw.
  const policy = { ...DEFAULT_POLICY, allowlist: [TO] };
  assert.equal(evaluateSpend({ amount: 10, recipient: 123, policy }).allowed, false);
});

test('spentOnDay fails closed (NaN) on malformed history', () => {
  assert.ok(Number.isNaN(spentOnDay(null, '2026-12-21')));
  assert.ok(Number.isNaN(spentOnDay([{ type: 'send', amount: 5, status: 'simulated' }], '2026-12-21')));
  assert.ok(Number.isNaN(spentOnDay(
    [{ type: 'send', amount: 'abc', status: 'simulated', at: '2026-12-21T00:00:00Z' }], '2026-12-21')));
  assert.equal(spentOnDay([], '2026-12-21'), 0);
});

test('leak-check variations: fresh, private RPC, invalid amount, clock skew', () => {
  assert.equal(leakCheck({ amount: 137.5, freshRecipient: true }).score, 10);
  assert.equal(leakCheck({ amount: 137.5, publicRpc: false }).score, 0);
  const bad = leakCheck({ amount: NaN });
  assert.match(bad.warnings.join(' '), /missing or invalid/);
  const skew = leakCheck({ amount: 10, minutesSinceWrap: -30 });
  assert.match(skew.warnings.join(' '), /only 0 min/);
  const all = leakCheck({
    amount: 100, lastWrapAmount: 100, minutesSinceWrap: 1,
    recipientReused: true, freshRecipient: true, publicRpc: true,
  });
  assert.equal(all.score, 100);
  assert.equal(all.level, 'high');
});

test('parseAmountArg accepts plain decimals, rejects disguised amounts', () => {
  assert.equal(parseAmountArg('137.5'), 137.5);
  assert.equal(parseAmountArg('.5'), 0.5);
  assert.equal(parseAmountArg('0.000001'), 0.000001);
  for (const bad of ['0x10', '1e2', '1e999', '-5', '+10', '10,000', 'abc', 'NaN', 'Infinity', '', '0', '0.0000001', '1.1234567', '99999999999999']) {
    assert.throws(() => parseAmountArg(bad), undefined, `amount=${bad}`);
  }
  assert.throws(() => parseAmountArg('1.1234567'), /at most 6 decimal places/);
});

test('assertAddress / isValidAddress', () => {
  assert.equal(assertAddress(TO), TO);
  assert.equal(isValidAddress(TO), true);
  assert.equal(isValidAddress('0x123'), false);
  assert.throws(() => assertAddress(ZERO), /zero address/);
  assert.throws(() => assertAddress(''), /required/);
  assert.throws(() => assertAddress(undefined), /required/);
});

test('local adapter validates addresses, scope, precision; no float dust', () => {
  const a = new LocalDemoAdapter();
  a.wrap(100);
  assert.throws(() => a.sendConfidential('garbage', 10), /invalid recipient address/);
  assert.throws(() => a.sendConfidential(ZERO, 10), /zero address/);
  assert.throws(() => a.grantAuditor('0x123'), /invalid auditor address/);
  assert.throws(() => a.grantAuditor(AUD, 'everything'), /invalid auditor scope/);
  assert.throws(() => a.revokeAuditor(undefined), /auditor address is required/);
  assert.equal(a.auditorView(undefined).authorized, false);
  assert.throws(() => a.wrap(Infinity), /positive number/);
  assert.throws(() => a.wrap(0.0000001), /at most 6 decimal places/);
  const b = new LocalDemoAdapter();
  b.wrap(0.1); b.wrap(0.2);
  assert.equal(b.balances().confidential, 0.3);
});

test('env parser handles quotes, export prefix, comments, CRLF', () => {
  const parsed = parseEnvContent('A=1\r\nexport B="two"\nC=\'three\'\nD=four # note\n# comment\nBAD LINE\n');
  assert.deepEqual(parsed, { A: '1', B: 'two', C: 'three', D: 'four' });
});

test('CLI: help and happy paths exit 0, simulation labeled', () => {
  for (const args of [['--help'], ['-h'], ['help'], ['dashboard'], ['policy'], ['history'], ['settings'], ['demo']]) {
    const r = cli(...args);
    assert.equal(r.status, 0, `${args} -> ${r.out}`);
  }
  assert.match(cli('dashboard').out, /SIMULATED — not on-chain/);
  assert.match(cli('demo').out, /All receipts above are SIMULATED/);
  assert.match(cli('settings').out, /"mode": "local-simulation"/);
  assert.match(cli('settings', '--adapter', 'zama').out, /"mode": "live-testnet"/);
});

test('CLI: unknown adapter/command/option and extra args exit non-zero', () => {
  const cases = [
    ['dashboard', '--adapter', 'bogus'],
    ['dashboard', '--adapter', 'ZAMA'],
    ['dashboard', '--adapter'],
    ['dashboard', '--adapter=zama', '--adapter', 'local'],
    ['boguscmd'],
    ['--version', 'extra'],
    ['wrap', '10', 'extra'],
    ['wrap', '10', '--bogusflag'],
    ['policy', 'extra'],
    ['demo', 'extra-arg'],
    ['send', TO, '10', '--bogusflag'],
    ['audit'],
    ['audit', 'bogus', AUD],
    ['audit', 'grant'],
    ['audit', 'view'],
    ['tui'],
  ];
  for (const args of cases) {
    const r = cli(...args);
    assert.notEqual(r.status, 0, `${args} should fail: ${r.out}`);
    assert.doesNotMatch(r.out, /at Object\.|at Module|node:internal/, `${args} leaked stack trace`);
  }
  assert.match(cli('dashboard', '--adapter', 'bogus').out, /unknown adapter "bogus"/);
});

test('CLI: invalid amounts and addresses exit non-zero with clear errors', () => {
  const cases = [
    ['wrap'], ['wrap', 'abc'], ['wrap', '-5'], ['wrap', '0'], ['wrap', 'NaN'],
    ['wrap', 'Infinity'], ['wrap', '1e999'], ['wrap', '0x10'], ['wrap', '1.1234567'],
    ['wrap', '999999999'], ['unwrap', 'abc'], ['unwrap', '10'],
    ['send'], ['send', TO], ['send', '0x123', '10'], ['send', 'notanaddress', '10'],
    ['send', ZERO, '10'], ['send', TO, 'abc'], ['send', TO, '-5'], ['send', TO, '0'],
    ['audit', 'grant', '0x123'], ['audit', 'grant', ZERO], ['audit', 'view', '0x123'],
    ['leak-check'], ['leak-check', 'abc'], ['leak-check', '-5'], ['leak-check', '0'],
  ];
  for (const args of cases) {
    const r = cli(...args);
    assert.notEqual(r.status, 0, `${args} should fail: ${r.out}`);
  }
  assert.match(cli('send', '0x123', '10').out, /invalid recipient address/);
});

test('CLI: policy rejections exit non-zero (cap, audit threshold)', () => {
  const cap = cli('send', TO, '900');
  assert.equal(cap.status, 1);
  assert.match(cap.out, /POLICY GUARD: REJECTED/);
  assert.match(cap.out, /per-transaction cap/);
  const audit = cli('send', TO, '150');
  assert.equal(audit.status, 1);
  assert.match(audit.out, /auditor selective-disclosure/);
  // --audit passes the guard, then fails on (stateless) empty balance.
  const ok = cli('send', TO, '150', '--audit');
  assert.match(ok.out, /POLICY GUARD: allowed/);
  assert.equal(ok.status, 1);
  assert.match(ok.out, /insufficient confidential balance/);
});

test('CLI: wrap/unwrap/audit/leak-check happy paths', () => {
  const w = cli('wrap', '10');
  assert.equal(w.status, 0);
  assert.match(w.out, /Receipt local-0001 status=simulated handle=sim_handle_/);
  assert.doesNotMatch(w.out, /0x[0-9a-f]{64}/, 'no fake tx hash');
  const g = cli('audit', 'grant', AUD);
  assert.equal(g.status, 0);
  assert.match(g.out, /status=simulated/);
  const v = cli('audit', 'view', AUD);
  assert.equal(v.status, 0);
  assert.match(v.out, /"authorized": false/);
  const leak = cli('leak-check', '1000', '--wrap-amount', '1000', '--minutes-since-wrap', '3');
  assert.equal(leak.status, 0);
  assert.match(leak.out, /Leak-check: HIGH/);
  assert.match(cli('leak-check', '137.5', '--private-rpc').out, /score 0\/100/);
  assert.notEqual(cli('leak-check', '100', '--minutes-since-wrap', '-3').status, 0);
});

test('CLI: demo refuses zama; invalid zama input rejected before any live call', () => {
  const demo = cli('demo', '--adapter', 'zama');
  assert.notEqual(demo.status, 0);
  assert.match(demo.out, /LOCAL SIMULATION script and refuses --adapter zama/);
  for (const args of [
    ['send', '0x123', '10', '--adapter', 'zama'],
    ['wrap', 'abc', '--adapter', 'zama'],
    ['wrap', '-5', '--adapter', 'zama'],
    ['unwrap', '1.1234567', '--adapter', 'zama'],
    ['audit', 'grant', '0x123', '--adapter', 'zama'],
  ]) {
    const r = cli(...args);
    assert.notEqual(r.status, 0, `${args}: ${r.out}`);
    assert.match(r.out, /invalid|positive|decimal places/, `${args}: ${r.out}`);
  }
  // Valid-address zama grant is a live ACL delegation tx now
  // (evidence/auditor-acl.md); tests must not broadcast it.
});

// --- CLI wallet + audit parity with TUI ---

import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';

function cliEnv(env, ...args) {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    encoding: 'utf8', input: '', timeout: 30000,
    env: { ...process.env, ...env },
  });
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}
const TEST_SEED = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const TEST_SEED_ADDR = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';

test('CLI wallet: create/address/export/forgot with env passphrase, seed gated', () => {
  const home = mkdtempSync(join(tmpdir(), 'fherminal-cli-'));
  const env = { FHERMINAL_HOME: home, FHERMINAL_PASSPHRASE: 'test-pass-123' };

  const created = cliEnv(env, 'wallet', 'create', 'demo1');
  assert.equal(created.status, 0, created.out);
  assert.match(created.out, /Vault "demo1" created/);
  assert.match(created.out, /Seed phrase not shown/);
  assert.ok(existsSync(join(home, 'demo1.json')));
  const stored = readFileSync(join(home, 'demo1.json'), 'utf8');
  assert.doesNotMatch(stored, /test-pass-123/, 'passphrase never stored');

  // Duplicate name refused, never overwritten.
  assert.notEqual(cliEnv(env, 'wallet', 'create', 'demo1').status, 0);

  const addr = cliEnv(env, 'wallet', 'address', 'demo1');
  assert.equal(addr.status, 0);
  assert.match(addr.out, /demo1\s+0x[0-9a-fA-F]{40}/);

  const exported = cliEnv(env, 'wallet', 'export', 'demo1');
  assert.equal(exported.status, 0, exported.out);
  assert.match(exported.out, /Private key is never printed/);
  assert.match(exported.out, /Seed phrase not shown/);

  const shown = cliEnv(env, 'wallet', 'export', 'demo1', '--show-seed');
  assert.equal(shown.status, 0);
  assert.match(shown.out, /Seed phrase \(write it down offline/);
  const seedLine = shown.out.split('\n').find((l) => l.trim().split(/\s+/).length === 12);
  assert.ok(seedLine, '12-word seed printed only with --show-seed');
  assert.doesNotMatch(stored, new RegExp(seedLine.trim().split(/\s+/)[0] + ' '), 'seed not plaintext in keystore');

  const wrong = cliEnv({ ...env, FHERMINAL_PASSPHRASE: 'wrong-pass' }, 'wallet', 'export', 'demo1');
  assert.equal(wrong.status, 1);
  assert.match(wrong.out, /wrong passphrase/);

  // Forgot: explains no reset, restores from seed, old vault untouched.
  const before = readFileSync(join(home, 'demo1.json'), 'utf8');
  const forgot = cliEnv({ ...env, FHERMINAL_SEED: TEST_SEED }, 'wallet', 'forgot');
  assert.equal(forgot.status, 0, forgot.out);
  assert.match(forgot.out, /cannot be reset or recovered/);
  assert.match(forgot.out, new RegExp(TEST_SEED_ADDR));
  assert.equal(readFileSync(join(home, 'demo1.json'), 'utf8'), before);
  assert.ok(existsSync(join(home, 'wallet-restored.json')));

  // Bad checksum seed rejected; short passphrase rejected; usage errors.
  const badSeed = cliEnv({ ...env, FHERMINAL_SEED: TEST_SEED.replace(/about$/, 'abandon') }, 'wallet', 'restore', 'x1');
  assert.notEqual(badSeed.status, 0);
  assert.match(badSeed.out, /invalid seed phrase/);
  assert.notEqual(cliEnv({ FHERMINAL_HOME: home, FHERMINAL_PASSPHRASE: 'short' }, 'wallet', 'create', 'x2').status, 0);
  for (const args of [['wallet'], ['wallet', 'bogus'], ['wallet', 'create', 'a', 'b'], ['wallet', 'address', 'nope'], ['wallet', 'export', 'demo1', '--bogus']]) {
    assert.notEqual(cliEnv(env, ...args).status, 0, `${args} should fail`);
  }
});

test('CLI audit revoke/status + help/settings ACL live verified', () => {
  const status = cli('audit', 'status', AUD);
  assert.equal(status.status, 0, status.out);
  assert.match(status.out, /"isActive": false/);
  const revoke = cli('audit', 'revoke', AUD);
  assert.equal(revoke.status, 0, revoke.out);
  assert.match(revoke.out, /status=simulated/);
  assert.notEqual(cli('audit', 'revoke', '0x123').status, 0);
  assert.notEqual(cli('audit', 'status', ZERO).status, 0);
  const help = cli('--help').out;
  assert.match(help, /auditor ACL delegation LIVE VERIFIED/);
  assert.match(help, /FHE guard ENFORCED cap\+daily budget LIVE VERIFIED/);
  assert.match(help, /guard spend <to> <amount>/);
  assert.match(help, /wallet forgot/);
  assert.doesNotMatch(help, /auditor ACL on-chain NOT VERIFIED/);
  assert.match(cli('settings', '--adapter', 'zama').out, /LIVE VERIFIED \(Zama ACL delegation/);
});

test('GuardV2 local simulation: cap+budget select-to-zero, decrement, exhausted', async () => {
  const { LocalDemoAdapter } = await import('../src/adapters/local.js');
  const a = new LocalDemoAdapter();
  a.wrap(1000);
  a.guardSetCap(250); a.guardSetDailyBudget(70); a.guardAuthorizeOperator();
  const to = '0x2222222222222222222222222222222222222222';
  assert.equal(a.guardSpend(to, 50).transferred, 50);
  assert.equal(a.guardRemaining().remainingToday, 20);
  assert.equal(a.guardSpend(to, 300).transferred, 0); // over cap
  assert.equal(a.guardSpend(to, 30).transferred, 0); // over remaining
  assert.equal(a.guardSpend(to, 20).transferred, 20);
  assert.equal(a.guardRemaining().remainingToday, 0);
  assert.equal(a.guardSpend(to, 1).transferred, 0); // budget exhausted
  assert.equal(a.balances().confidential, 930);
});

test('zama mint/guard writes throw on reverted receipt, never report OK', async () => {
  // Mock ctx seam: preset _ctx so #ctx() returns it without key/network.
  const hash = '0x' + 'a'.repeat(64);
  const mock = (status) => {
    const z = new ZamaAdapter({ loadEnv: false, privateKey: null });
    z._ctx = {
      rpcUrl: 'mock://local',
      account: { address: TO },
      walletClient: { writeContract: async () => hash },
      publicClient: {
        getBalance: async () => 1n,
        waitForTransactionReceipt: async () => ({ status }),
      },
    };
    return z;
  };
  const reverted = mock('reverted');
  await assert.rejects(() => reverted.mint(10), /mint transaction reverted on-chain/);
  await assert.rejects(() => reverted.guardSetAgent(TO), /guard-set-agent transaction reverted on-chain/);
  await assert.rejects(() => reverted.guardAuthorizeOperator(1), /guard-operator transaction reverted on-chain/);
  // Reverted entries stay in history honestly marked, not as success.
  assert.deepEqual(reverted.history.map((h) => h.status), ['reverted', 'reverted', 'reverted']);
  const ok = mock('success');
  assert.equal((await ok.mint(10)).status, 'success');
  assert.equal((await ok.guardSetAgent(TO)).status, 'success');
});
