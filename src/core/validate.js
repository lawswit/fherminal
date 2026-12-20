// Shared input validation for CLI, policy core, and adapters.
//
// Token amounts carry 6 decimals (USDCMock/cUSDCMock on BSC testnet,
// verified in src/config.js). Anything finer cannot be represented
// on-chain, so it is rejected instead of silently rounded — the amount
// sent must always equal the amount typed.

export class ValidationError extends Error {
  constructor(message) { super(message); this.name = 'ValidationError'; }
}

export const TOKEN_DECIMALS = 6;
// Largest amount whose base-unit value (amount * 10^6) stays an exact
// safe integer, so number -> base-unit conversion never loses precision.
export const MAX_AMOUNT = Math.floor(Number.MAX_SAFE_INTEGER / 10 ** TOKEN_DECIMALS);

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

export function isValidAddress(address) {
  return typeof address === 'string' && ADDRESS_RE.test(address.trim());
}

/** Returns the trimmed address or throws a clear, user-facing error. */
export function assertAddress(address, label = 'address') {
  if (address == null || (typeof address === 'string' && address.trim() === '')) {
    throw new ValidationError(`${label} is required (expected a 0x address with 40 hex characters)`);
  }
  if (!isValidAddress(address)) {
    throw new ValidationError(`invalid ${label}: expected a 0x address with 40 hex characters`);
  }
  const trimmed = address.trim();
  if (trimmed.toLowerCase() === ZERO_ADDRESS) {
    throw new ValidationError(`invalid ${label}: the zero address cannot receive funds or grants`);
  }
  return trimmed;
}

/**
 * Validate a numeric amount value (adapter/policy API).
 * Returns the amount or throws. Rejects NaN, Infinity, <= 0, amounts
 * with more than TOKEN_DECIMALS decimal places, and unsafe magnitudes.
 */
export function assertAmountValue(amount, label = 'amount') {
  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt <= 0) {
    throw new ValidationError(`${label} must be a positive number`);
  }
  if (amt > MAX_AMOUNT) {
    throw new ValidationError(`${label} is too large (max ${MAX_AMOUNT})`);
  }
  const scaled = amt * 10 ** TOKEN_DECIMALS;
  if (Math.abs(scaled - Math.round(scaled)) > 1e-6) {
    throw new ValidationError(`${label} supports at most ${TOKEN_DECIMALS} decimal places`);
  }
  return amt;
}

const AMOUNT_ARG_RE = /^(?:\d+(?:\.\d+)?|\.\d+)$/;

/**
 * Parse a CLI amount argument strictly as a plain decimal.
 * Rejects hex (0x10), exponents (1e2), signs, thousands separators,
 * NaN/Infinity text, and >6 decimal places — Number() alone would
 * silently accept several of those as a different amount than typed.
 */
export function parseAmountArg(raw, label = 'amount') {
  if (raw == null || raw === '') {
    throw new ValidationError(`${label} is required (example: 137.5)`);
  }
  const shown = String(raw).slice(0, 32);
  if (!AMOUNT_ARG_RE.test(raw)) {
    throw new ValidationError(`invalid ${label} "${shown}": expected a positive decimal number (example: 137.5)`);
  }
  const decimals = raw.includes('.') ? raw.split('.')[1].length : 0;
  if (decimals > TOKEN_DECIMALS) {
    throw new ValidationError(`invalid ${label} "${shown}": at most ${TOKEN_DECIMALS} decimal places (token precision)`);
  }
  return assertAmountValue(Number(raw), label);
}
