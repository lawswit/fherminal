// Local demo adapter — DETERMINISTIC SIMULATION, clearly labeled.
//
// This adapter models the shape of a confidential-token wallet (wrap into an
// encrypted balance, send encrypted amounts, unwrap, grant auditor ACL) so the
// CLI, policy guard, leak-check, and demo flow can be built and tested before
// live Zama BSC-testnet addresses/SDK are confirmed. It NEVER produces fake
// transaction hashes: every receipt is marked status:"simulated" with a local
// sequence id, and handles are prefixed "sim_handle_".

import { createHash } from 'node:crypto';
import { assertAddress, assertAmountValue, isValidAddress } from '../core/validate.js';

const AUDITOR_SCOPES = ['balance', 'history', 'balance+history'];
// Balances are kept at token precision (6 dp) so float dust like
// 0.30000000000000004 never reaches the dashboard.
const round6 = (v) => Math.round(v * 1e6) / 1e6;

function simHandle(label, value, nonce) {
  const digest = createHash('sha256').update(`${label}:${value}:${nonce}`).digest('hex').slice(0, 24);
  return `sim_handle_${digest}`;
}

export class LocalDemoAdapter {
  constructor() {
    this.kind = 'local-simulation';
    this.live = false;
    this.seq = 0;
    this.publicBalance = 5000;
    this.confidentialBalance = 0;
    this.auditors = new Map(); // address -> {scope, grantedAt}
    this.guardCap = null; this.guardRemainingToday = null; this.guardAgents = new Map();
    this.history = [];
  }

  describe() {
    return 'LOCAL SIMULATION adapter (no chain, no real encryption, no tx hashes)';
  }

  #receipt(type, amount, extra = {}) {
    this.seq += 1;
    const entry = {
      id: `local-${String(this.seq).padStart(4, '0')}`,
      type,
      amount,
      status: 'simulated',
      at: new Date().toISOString(),
      ...extra,
    };
    this.history.push(entry);
    return entry;
  }

  balances() {
    return {
      public: this.publicBalance,
      confidential: this.confidentialBalance,
      confidentialHandle: simHandle('balance', this.confidentialBalance, this.seq),
    };
  }

  wrap(amount) {
    const amt = assertAmountValue(amount, 'wrap amount');
    if (amt > this.publicBalance) throw new Error(`insufficient public balance: have ${this.publicBalance}, tried to wrap ${amt}`);
    this.publicBalance = round6(this.publicBalance - amt);
    this.confidentialBalance = round6(this.confidentialBalance + amt);
    return this.#receipt('wrap', amt, { handle: simHandle('wrap', amt, this.seq) });
  }

  sendConfidential(recipient, amount) {
    const to = assertAddress(recipient, 'recipient address');
    const amt = assertAmountValue(amount, 'send amount');
    if (amt > this.confidentialBalance) throw new Error(`insufficient confidential balance: have ${this.confidentialBalance}, tried to send ${amt}`);
    this.confidentialBalance = round6(this.confidentialBalance - amt);
    return this.#receipt('send', amt, { recipient: to, handle: simHandle('send', amt, this.seq) });
  }

  unwrap(amount) {
    const amt = assertAmountValue(amount, 'unwrap amount');
    if (amt > this.confidentialBalance) throw new Error(`insufficient confidential balance: have ${this.confidentialBalance}, tried to unwrap ${amt}`);
    this.confidentialBalance = round6(this.confidentialBalance - amt);
    this.publicBalance = round6(this.publicBalance + amt);
    return this.#receipt('unwrap', amt, { handle: simHandle('unwrap', amt, this.seq) });
  }

  grantAuditor(address, scope = 'balance+history') {
    const auditor = assertAddress(address, 'auditor address');
    if (!AUDITOR_SCOPES.includes(scope)) {
      throw new Error(`invalid auditor scope "${String(scope).slice(0, 32)}": expected one of ${AUDITOR_SCOPES.join(', ')}`);
    }
    const grant = { address: auditor, scope, grantedAt: new Date().toISOString(), status: 'simulated' };
    this.auditors.set(auditor.toLowerCase(), grant);
    return this.#receipt('auditor-grant', 0, { recipient: auditor, scope });
  }

  revokeAuditor(address) {
    const auditor = assertAddress(address, 'auditor address');
    const existed = this.auditors.delete(auditor.toLowerCase());
    return this.#receipt('auditor-revoke', 0, { recipient: auditor, existed });
  }

  auditorView(address) {
    if (!isValidAddress(address)) {
      return { authorized: false, reason: 'invalid auditor address: expected a 0x address with 40 hex characters' };
    }
    const grant = this.auditors.get(address.trim().toLowerCase());
    if (!grant) return { authorized: false, reason: 'no selective-disclosure grant for this auditor' };
    // Simulated ACL decrypt: auditor sees balances/history, cannot spend.
    return {
      authorized: true,
      scope: grant.scope,
      canSpend: false,
      balances: this.balances(),
      history: this.history.filter((h) => h.type !== 'auditor-grant'),
    };
  }

  // GuardV2 simulation: same select-to-zero semantics as on-chain.
  guardSetCap(amount) { this.guardCap = assertAmountValue(amount, 'cap amount'); return this.#receipt('guard-set-cap', this.guardCap); }
  guardSetDailyBudget(amount) { this.guardRemainingToday = assertAmountValue(amount, 'daily budget amount'); return this.#receipt('guard-set-budget', this.guardRemainingToday); }
  guardAuthorizeOperator() { return this.#receipt('guard-operator', 0); }
  guardSetAgent(address) { const a = assertAddress(address, 'agent address'); this.guardAgents.set(a.toLowerCase(), true); return this.#receipt('guard-set-agent', 0, { recipient: a }); }
  guardGrantAuditorView(address) { const a = assertAddress(address, 'auditor address'); return this.#receipt('guard-auditor-view', 0, { recipient: a }); }
  guardRemaining() { return { guard: 'local-simulation', remainingToday: this.guardRemainingToday }; }
  guardSpend(recipient, amount) {
    const to = assertAddress(recipient, 'recipient address');
    const amt = assertAmountValue(amount, 'send amount');
    if (this.guardCap === null || this.guardRemainingToday === null) throw new Error('guard cap/budget not set');
    const transferred = (amt <= this.guardCap && amt <= this.guardRemainingToday && amt <= this.confidentialBalance) ? amt : 0;
    this.confidentialBalance = round6(this.confidentialBalance - transferred);
    this.guardRemainingToday = round6(this.guardRemainingToday - transferred);
    return this.#receipt('guard-spend', amt, { recipient: to, transferred, remainingToday: this.guardRemainingToday, note: 'simulated select-to-zero: over cap/budget transfers 0' });
  }
}
