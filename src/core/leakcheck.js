// Leak-check core: honest privacy-boundary warnings before a transaction.
//
// Honest boundary under Zama FHE on BNB Chain: AMOUNTS and BALANCES are
// encrypted, but sender/recipient ADDRESSES, timing, and the fact a
// transaction happened remain public. FHErminal never claims otherwise.
// This module scores the metadata that stays public so the user (or agent)
// can change amount/timing/recipient before broadcasting.

/**
 * @param {object} ctx
 * @param {number} ctx.amount
 * @param {number} [ctx.lastWrapAmount]     amount of the most recent wrap
 * @param {number} [ctx.minutesSinceWrap]   minutes since that wrap
 * @param {boolean} [ctx.recipientReused]   recipient address seen before
 * @param {boolean} [ctx.freshRecipient]    recipient never funded publicly
 * @param {boolean} [ctx.publicRpc]         using a public RPC endpoint (IP + address visible to provider)
 * @param {boolean} [ctx.roundAmount]       amount is a round number
 * @returns {{score:number, level:'low'|'medium'|'high', warnings:string[]}}
 *   score 0 (least leaky) .. 100 (most leaky)
 */
export function leakCheck(ctx = {}) {
  const warnings = [];
  let score = 0;
  const amount = Number(ctx.amount);

  // Address/timing are ALWAYS public under FHE amount encryption.
  warnings.push('sender and recipient addresses and transaction timing remain public; only amounts/balances are encrypted');

  const amountValid = Number.isFinite(amount) && amount > 0;
  if (!amountValid) {
    warnings.push('amount is missing or invalid: this score does not assess a real send');
  }
  const lastWrap = Number(ctx.lastWrapAmount);
  if (ctx.lastWrapAmount != null && amountValid && Number.isFinite(lastWrap) && lastWrap > 0 && amount === lastWrap) {
    score += 35;
    warnings.push('send amount exactly equals the last wrap amount: an observer can correlate wrap -> send');
  }
  // Clamp clock skew / future timestamps to 0 instead of reporting
  // negative minutes; ignore non-finite values entirely.
  const minutes = Number(ctx.minutesSinceWrap);
  if (ctx.minutesSinceWrap != null && Number.isFinite(minutes) && Math.max(0, minutes) < 60) {
    score += 25;
    warnings.push(`only ${Math.max(0, Math.round(minutes))} min since wrap: short wrap->send gap aids timing correlation`);
  }
  if (ctx.recipientReused) {
    score += 15;
    warnings.push('recipient address reused: builds a public payment graph even with encrypted amounts');
  }
  if (ctx.freshRecipient) {
    score += 10;
    warnings.push('fresh recipient with no public history: first funding transaction stands out');
  }
  if (ctx.publicRpc) {
    score += 15;
    warnings.push('public RPC provider sees your IP and addresses; use a private endpoint or mixnet routing for network privacy');
  }
  if (ctx.roundAmount || (Number.isFinite(amount) && amount > 0 && amount % 100 === 0)) {
    score += 10;
    warnings.push('round amount is easier to fingerprint across public wrap/unwrap events');
  }

  score = Math.min(100, score);
  const level = score >= 50 ? 'high' : score >= 25 ? 'medium' : 'low';
  return { score, level, warnings };
}
