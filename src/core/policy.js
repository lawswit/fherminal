// Agent spend-guard policy core. Pure logic, no I/O, fully unit-tested.
//
// Design intent (Zama track wedge): a bounded agent wallet. The policy is
// evaluated BEFORE any confidential transfer is constructed, so a compromised
// or hallucinating agent cannot exceed caps even though amounts are encrypted
// on-chain. On live Zama integration the cap check moves to an FHE comparison
// against the encrypted balance; the decision shape stays identical.
//
// Fail-closed rule: any malformed input (invalid address, NaN caps,
// unknown spent-today total, unrepresentable amount precision) rejects
// the spend. A guard that cannot evaluate its inputs must never allow.

import { isValidAddress, ZERO_ADDRESS, TOKEN_DECIMALS, MAX_AMOUNT } from './validate.js';

export const DEFAULT_POLICY = Object.freeze({
  capPerTx: 250,        // max single confidential send (token units)
  dailyCap: 1000,       // max total confidential sends per UTC day
  allowlist: [],        // empty = any recipient; non-empty = only these
  requireAuditAbove: 100, // sends above this must attach an auditor disclosure
});

/**
 * Evaluate a proposed confidential send against policy.
 * @returns {{allowed:boolean, reasons:string[], requiresAudit:boolean}}
 */
export function evaluateSpend({ amount, recipient, spentToday = 0, policy = DEFAULT_POLICY, hasAuditorDisclosure = false }) {
  const reasons = [];
  const amt = Number(amount);
  const spent = Number(spentToday);
  const p = policy ?? {};

  const amountValid = Number.isFinite(amt) && amt > 0;
  if (!amountValid) {
    reasons.push('amount must be a positive number');
  } else if (amt > MAX_AMOUNT) {
    reasons.push(`amount is too large (max ${MAX_AMOUNT})`);
  } else if (Math.abs(amt * 10 ** TOKEN_DECIMALS - Math.round(amt * 10 ** TOKEN_DECIMALS)) > 1e-6) {
    reasons.push(`amount supports at most ${TOKEN_DECIMALS} decimal places`);
  }

  if (!recipient || typeof recipient !== 'string' || recipient.trim() === '') {
    reasons.push('recipient is required');
  } else if (!isValidAddress(recipient)) {
    reasons.push('recipient must be a valid 0x address (40 hex characters)');
  } else if (recipient.trim().toLowerCase() === ZERO_ADDRESS) {
    reasons.push('recipient is the zero address: funds sent there are unrecoverable');
  }

  // A misconfigured policy (NaN/negative caps) must fail closed, not open:
  // NaN comparisons are always false, which would silently disable caps.
  for (const field of ['capPerTx', 'dailyCap', 'requireAuditAbove']) {
    if (!Number.isFinite(p[field]) || p[field] < 0) {
      reasons.push(`policy misconfigured: ${field} must be a non-negative number`);
    }
  }
  if (!Number.isFinite(spent) || spent < 0) {
    reasons.push('spent-today total is unknown: refusing to evaluate daily cap');
  }

  if (amountValid && Number.isFinite(p.capPerTx) && amt > p.capPerTx) {
    reasons.push(`amount ${amt} exceeds per-transaction cap ${p.capPerTx}`);
  }
  if (amountValid && Number.isFinite(spent) && Number.isFinite(p.dailyCap) && spent + amt > p.dailyCap) {
    reasons.push(`daily cap exceeded: spent ${spent} + ${amt} > ${p.dailyCap}`);
  }
  if (Array.isArray(p.allowlist) && p.allowlist.length > 0 && typeof recipient === 'string' && recipient) {
    const ok = p.allowlist.some(
      (a) => typeof a === 'string' && a.toLowerCase() === recipient.trim().toLowerCase(),
    );
    if (!ok) reasons.push('recipient is not on the allowlist');
  }

  const requiresAudit = amountValid && Number.isFinite(p.requireAuditAbove) && amt > p.requireAuditAbove;
  if (requiresAudit && !hasAuditorDisclosure) {
    reasons.push(`amount above ${p.requireAuditAbove} requires an auditor selective-disclosure grant`);
  }

  return { allowed: reasons.length === 0, reasons, requiresAudit };
}

/**
 * Sum of today's confidential sends from history entries (UTC day match).
 * Returns NaN when the total cannot be known (non-array history, or a
 * send entry with a malformed amount/timestamp) so evaluateSpend fails
 * closed instead of undercounting against the daily cap.
 */
export function spentOnDay(history, dayIso) {
  if (!Array.isArray(history)) return NaN;
  let sum = 0;
  for (const h of history) {
    if (!h || h.type !== 'send' || h.status === 'rejected') continue;
    if (typeof h.at !== 'string' || !Number.isFinite(Number(h.amount))) return NaN;
    if (h.at.startsWith(dayIso)) sum += Number(h.amount);
  }
  return sum;
}
