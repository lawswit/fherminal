// Zama adapter — BSC testnet (chain 97), real SDK wiring.
// @zama-fhe/sdk 3.9.2 + viem 2.58.14, preset bscTestnet, node() relayer
// transport, shared relayer https://relayer.testnet.zama.org (no API key).
// On-chain verified 2026-12-21 (read-only, RPC data-seed-prebsc-1-s1):
// USDCMock decimals=6 symbol=USDCMock, mint(address,uint256) simulate OK
// from an unrelated address (permissionless); cUSDCMock decimals=6,
// underlying()=USDCMock, rate()=1.
// Live proof loop VERIFIED on BSC testnet 2026-12-21: mint, shield,
// user-decrypt, confidentialTransfer, recipient decrypt, unshield —
// tx hashes in evidence/proof-loop.md. Without env key or tBNB this
// adapter still refuses with NOT_VERIFIED, never fakes. Auditor ACL
// grant/view on-chain remains NOT VERIFIED.
import { ZAMA_BSC_TESTNET } from '../config.js';
import { loadEnvLocal } from '../env.js';
import { assertAddress, assertAmountValue } from '../core/validate.js';
import {
  rpcCandidates, selectRpcUrl, probeRpcUrl, isRpcError, friendlyError, toFriendlyError,
  RpcUnavailableError, shortRpcFailure,
} from '../core/network.js';

const DECIMALS = 6;
// Exact after assertAmountValue: amount has <=6 dp and amount*10^6 is a
// safe integer, so no silent rounding of the amount actually sent.
const toBase = (amount) => BigInt(Math.round(assertAmountValue(amount) * 10 ** DECIMALS));
const fromBase = (v) => Number(v) / 10 ** DECIMALS;
export const txHashOf = (r) => r?.hash ?? r?.txHash ?? r?.transactionHash ?? r?.receipt?.transactionHash ?? null;
// A mined receipt is not a success: viem reports status 'reverted' for a
// failed tx. Anything but 'success' must surface as an error, never as an
// OK receipt (the caller still records the reverted entry in history).
export function assertTxSuccess(receipt, hash, type) {
  if (receipt?.status !== 'success') {
    throw new Error(`${type} transaction reverted on-chain (status=${receipt?.status ?? 'unknown'}, tx ${hash}) — no state changed; check the tx on testnet.bscscan.com before retrying.`);
  }
}

export class ZamaAdapter {
  constructor(config = {}) {
    this.kind = 'zama-bsc-testnet';
    this.live = false;
    this.config = { ...ZAMA_BSC_TESTNET, ...config };
    // Explicit settings/env endpoint(s) win over the built-in list; the
    // built-ins remain as automatic fallbacks (see core/network.js).
    this._explicitRpc = config.rpcUrls ?? config.rpcUrl ?? null;
    this.rpcUrl = this.config.rpcUrl;
    this.rpcAttempts = [];
    this.history = [];
    this._ctx = null;
  }
  describe() { return 'ZAMA BSC TESTNET adapter: live proof loop VERIFIED (evidence/proof-loop.md); auditor ACL delegation via Zama ACL'; }

  /** Preferred endpoint(s): explicit config, else env, else built-in default. */
  #preferredRpc() {
    if (this._explicitRpc) return this._explicitRpc;
    if (this.config.loadEnv !== false && process.env.BSC_TESTNET_RPC) {
      return process.env.BSC_TESTNET_RPC;
    }
    return this.config.rpcUrl;
  }

  #candidates() {
    return rpcCandidates(this.#preferredRpc(), this.config.rpcUrls);
  }

  async #ctx(privateKeyOverride, rpcUrlOverride = null) {
    if (this._ctx && !privateKeyOverride
      && (!rpcUrlOverride || rpcUrlOverride === this._ctx.rpcUrl)) return this._ctx;
    // config.loadEnv === false is the deterministic test seam: no .env.local
    // read, no process.env fallback, so tests never touch network/relayer.
    if (this.config.loadEnv !== false) loadEnvLocal();
    const privateKey = privateKeyOverride
      || (this.config.loadEnv === false ? this.config.privateKey : process.env.FHERMINAL_PRIVATE_KEY);
    if (!privateKey) throw new Error('NOT_VERIFIED: no FHERMINAL_PRIVATE_KEY in .env.local (testnet burn wallet required, never a mainnet key).');
    // Format-check before loading the SDK; never echo the key value.
    if (!/^(0x)?[0-9a-fA-F]{64}$/.test(String(privateKey).trim())) {
      throw new Error('invalid FHERMINAL_PRIVATE_KEY format in .env.local: expected 64 hex characters (optional 0x prefix), testnet burn wallet only.');
    }
    const normalizedKey = String(privateKey).trim().startsWith('0x') ? String(privateKey).trim() : `0x${String(privateKey).trim()}`;
    // Pick a working RPC first: preferred endpoint, then built-in
    // fallbacks in order. A dead default can no longer kill LIVE mode.
    let rpcUrl = rpcUrlOverride;
    let attempts = [];
    if (rpcUrl) {
      const ok = await probeRpcUrl(rpcUrl, {
        fetchImpl: this.config.fetchImpl, timeoutMs: this.config.rpcTimeoutMs ?? 5000,
      });
      attempts = [{ url: rpcUrl, ok: true, detail: `block ${ok.blockNumber}` }];
    } else if (this._ctx?.rpcUrl && privateKeyOverride) {
      rpcUrl = this._ctx.rpcUrl; // auditor/decrypt reuses the live endpoint
      attempts = this.rpcAttempts;
    } else {
      const selected = await selectRpcUrl(this.#candidates(), {
        fetchImpl: this.config.fetchImpl,
        timeoutMs: this.config.rpcTimeoutMs ?? 5000,
        onAttempt: this.config.onRpcAttempt,
      });
      rpcUrl = selected.rpcUrl;
      attempts = selected.attempts;
    }
    let sdkMods;
    try {
      sdkMods = await Promise.all([
        import('@zama-fhe/sdk'), import('@zama-fhe/sdk/viem'), import('@zama-fhe/sdk/chains'),
        import('@zama-fhe/sdk/node'), import('viem'), import('viem/accounts'),
      ]);
    } catch (e) {
      // Script distribution ships without node_modules: TUI + local demo run
      // as-is, live Zama needs one `npm install` next to fherminal.mjs.
      if (e?.code === 'ERR_MODULE_NOT_FOUND') {
        throw new Error('NOT_INSTALLED: live Zama needs @zama-fhe/sdk. Run `npm install` in the FHErminal folder, then retry with --adapter zama. (TUI and local simulation work without installing.)');
      }
      throw toFriendlyError(e, { context: 'LIVE connect' });
    }
    const [{ ZamaSDK, memoryStorage }, { createConfig }, { bscTestnet }, { node }, viem, { privateKeyToAccount }] = sdkMods;
    const chain = { ...bscTestnet, network: rpcUrl };
    const viemChain = { id: 97, name: 'BNB Smart Chain Testnet', nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } };
    const account = privateKeyToAccount(normalizedKey);
    const transport = viem.http(rpcUrl, { timeout: 15000, retryCount: 0 });
    const publicClient = viem.createPublicClient({ chain: viemChain, transport });
    const walletClient = viem.createWalletClient({ account, chain: viemChain, transport });
    const config = createConfig({ chains: [chain], publicClient, walletClient, storage: memoryStorage, relayers: { [chain.id]: node() } });
    const sdk = new ZamaSDK(config);
    const token = sdk.createWrappedToken(this.config.cUSDCMock);
    const ctx = { sdk, token, account, publicClient, walletClient, viem, rpcUrl, rpcAttempts: attempts };
    if (!privateKeyOverride) {
      this._ctx = ctx;
      this.rpcUrl = rpcUrl;
      this.rpcAttempts = attempts;
      this.live = true;
    }
    return ctx;
  }

  /**
   * Read-only operation with RPC fallback: if the selected endpoint dies
   * mid-read, try the next candidate. Never used for sends/broadcasts.
   */
  async #readWithFallback(read, context) {
    const attempts = [];
    let lastError = null;
    // Current working endpoint first so refresh does not re-pay a dead
    // preferred endpoint's timeout every cycle.
    const ordered = rpcCandidates(
      this._ctx?.rpcUrl ? [this._ctx.rpcUrl, ...this.#candidates()] : this.#candidates(), []);
    for (const url of ordered) {
      try {
        const ctx = await this.#ctx(null, url);
        const value = await read(ctx);
        this.rpcAttempts = [...attempts, { url, ok: true, detail: 'read ok' }];
        return { value, ctx };
      } catch (e) {
        if (/NOT_INSTALLED|NOT_VERIFIED|invalid FHERMINAL_PRIVATE_KEY/.test(e.message || '')) {
          throw toFriendlyError(e, { context });
        }
        if (!isRpcError(e)) throw toFriendlyError(e, { context });
        attempts.push({ url, ok: false, detail: shortRpcFailure(e) });
        lastError = e;
        if (this._ctx?.rpcUrl === url) this._ctx = null;
      }
    }
    this.rpcAttempts = attempts;
    throw new RpcUnavailableError(attempts.length ? attempts : [{ url: this.rpcUrl, ok: false, detail: shortRpcFailure(lastError) }]);
  }

  async #requireFunded(ctx) {
    const bal = await ctx.publicClient.getBalance({ address: ctx.account.address });
    if (bal === 0n) throw new Error(`NOT_VERIFIED: burn wallet ${ctx.account.address} has 0 tBNB on BSC testnet. Fund it (0.05 tBNB is ample at current gas) then rerun scripts/proof-loop.mjs.`);
    return bal;
  }

  async address() { return (await this.#ctx()).account.address; }
  async tbnbBalance() {
    const { value } = await this.#readWithFallback(
      (c) => c.publicClient.getBalance({ address: c.account.address }), 'tBNB balance read');
    return value;
  }

  async balances() {
    const { value, ctx: c } = await this.#readWithFallback(async (ctx) => {
      const pub = await ctx.publicClient.readContract({ address: this.config.usdcMockUnderlying, abi: [{ type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'uint256' }] }], functionName: 'balanceOf', args: [ctx.account.address] });
      let confidential = null, handle = null;
      try { handle = await ctx.token.confidentialBalanceOf(ctx.account.address); } catch { /* zero handle */ }
      try { confidential = fromBase(await ctx.token.balanceOf(ctx.account.address)); } catch (e) { confidential = 'decrypt pending (user-decrypt unavailable right now; retry dashboard)'; }
      return { public: fromBase(pub), confidential, confidentialHandle: handle ?? 'none yet', address: ctx.account.address };
    }, 'balance read');
    return { ...value, rpcUrl: c.rpcUrl, rpcAttempts: this.rpcAttempts };
  }

  async mint(amount) {
    assertAmountValue(amount, 'mint amount');
    const c = await this.#ctx(); await this.#requireFunded(c);
    const hash = await c.walletClient.writeContract({ address: this.config.usdcMockUnderlying, abi: [{ type: 'function', name: 'mint', stateMutability: 'nonpayable', inputs: [{ type: 'address' }, { type: 'uint256' }], outputs: [] }], functionName: 'mint', args: [c.account.address, toBase(amount)] });
    const receipt = await c.publicClient.waitForTransactionReceipt({ hash });
    const entry = { id: hash, status: receipt.status, type: 'mint', amount, at: new Date().toISOString() };
    this.history.push(entry); assertTxSuccess(receipt, hash, 'mint'); return entry;
  }
  async wrap(amount) {
    assertAmountValue(amount, 'wrap amount');
    const c = await this.#ctx(); await this.#requireFunded(c);
    const r = await c.token.shield(toBase(amount));
    const receipt = { id: txHashOf(r), status: 'live', type: 'wrap', amount, at: new Date().toISOString(), raw: r };
    this.history.push(receipt); return receipt;
  }
  async sendConfidential(recipient, amount) {
    const to = assertAddress(recipient, 'recipient address');
    assertAmountValue(amount, 'send amount');
    const c = await this.#ctx(); await this.#requireFunded(c);
    const r = await c.token.confidentialTransfer(to, toBase(amount));
    const receipt = { id: txHashOf(r), status: 'live', type: 'send', amount, recipient: to, at: new Date().toISOString(), raw: r };
    this.history.push(receipt); return receipt;
  }
  async unwrap(amount) {
    assertAmountValue(amount, 'unwrap amount');
    const c = await this.#ctx(); await this.#requireFunded(c);
    const r = await c.token.unshield(toBase(amount));
    const receipt = { id: txHashOf(r), status: 'live', type: 'unwrap', amount, at: new Date().toISOString(), raw: r };
    this.history.push(receipt); return receipt;
  }
  async decryptAs(privateKey, address) {
    const who = assertAddress(address, 'address');
    const c = await this.#ctx(privateKey);
    return fromBase(await c.token.balanceOf(who));
  }
  // Auditor selective disclosure = Zama ACL user-decryption delegation:
  // owner calls ACL.delegateForUserDecryption(delegate, cUSDCMock, expiry).
  // The auditor can then user-decrypt the owner's confidential balance via
  // token.decryptBalanceAs; delegation grants NO operator/spend rights.
  async grantAuditor(address, scope = 'balance+history', expirationDate) {
    const auditor = assertAddress(address, 'auditor address');
    const c = await this.#ctx(); await this.#requireFunded(c);
    const expiry = expirationDate ?? new Date(Date.now() + 30 * 24 * 3600 * 1000);
    const r = await c.sdk.delegations.delegateDecryption({
      contractAddress: this.config.cUSDCMock, delegateAddress: auditor, expirationDate: expiry,
    });
    const receipt = { id: txHashOf(r), status: 'live', type: 'auditor-grant', amount: 0, recipient: auditor, scope, expiry: expiry.toISOString(), at: new Date().toISOString() };
    this.history.push(receipt); return receipt;
  }
  async revokeAuditor(address) {
    const auditor = assertAddress(address, 'auditor address');
    const c = await this.#ctx(); await this.#requireFunded(c);
    const r = await c.sdk.delegations.revokeDelegation({
      contractAddress: this.config.cUSDCMock, delegateAddress: auditor,
    });
    const receipt = { id: txHashOf(r), status: 'live', type: 'auditor-revoke', amount: 0, recipient: auditor, at: new Date().toISOString() };
    this.history.push(receipt); return receipt;
  }
  async delegationStatus(auditorAddress, ownerAddress) {
    const auditor = assertAddress(auditorAddress, 'auditor address');
    const c = await this.#ctx();
    const owner = ownerAddress ? assertAddress(ownerAddress, 'owner address') : c.account.address;
    const st = await c.sdk.delegations.getStatus({
      contractAddress: this.config.cUSDCMock, delegatorAddress: owner, delegateAddress: auditor,
    });
    return { owner, auditor, isActive: st.isActive, expiryTimestamp: st.expiryTimestamp.toString() };
  }
  // Decrypt owner's confidential balance AS the auditor (auditor signer).
  async decryptAsAuditor(auditorPrivateKey, ownerAddress) {
    const owner = assertAddress(ownerAddress, 'owner address');
    const c = await this.#ctx(auditorPrivateKey);
    return fromBase(await c.token.decryptBalanceAs({ delegatorAddress: owner }));
  }
  async auditorView(address) {
    const auditor = assertAddress(address, 'auditor address');
    const c = await this.#ctx();
    const st = await this.delegationStatus(auditor);
    if (!st.isActive) return { authorized: false, canSpend: false, reason: 'no active Zama ACL decryption delegation for this auditor' };
    const view = { authorized: true, scope: 'balance+history', canSpend: false, expiryTimestamp: st.expiryTimestamp, balances: null, history: [] };
    // If the auditor's own key is available locally (test wallets), prove
    // the delegated decrypt end to end; otherwise report grant state only.
    if (this.config.loadEnv !== false) loadEnvLocal();
    const auditorKey = this.config.auditorPrivateKey
      || (this.config.loadEnv === false ? null : (process.env.FHERMINAL_AUDITOR_PRIVATE_KEY || process.env.FHERMINAL_RECIPIENT_PRIVATE_KEY));
    if (auditorKey) {
      try {
        const ac = await this.#ctx(auditorKey);
        if (ac.account.address.toLowerCase() === auditor.toLowerCase()) {
          view.balances = { confidential: fromBase(await ac.token.decryptBalanceAs({ delegatorAddress: c.account.address })) };
        }
      } catch (e) { view.decryptError = friendlyError(e).lines.join(' '); }
    }
    return view;
  }

  // FHErminalGuardV2 — enforced encrypted cap + daily budget. The guard is
  // ERC-7984 operator; overspend/budget-exhausted spends transfer exactly 0
  // on-chain (FHE.select), never revert. Evidence: evidence/fhe-guard-v2.md.
  #guardAbi() {
    return [
      { type: 'function', name: 'setCap', stateMutability: 'nonpayable', inputs: [{ type: 'bytes32' }, { type: 'bytes' }], outputs: [] },
      { type: 'function', name: 'setDailyBudget', stateMutability: 'nonpayable', inputs: [{ type: 'bytes32' }, { type: 'bytes' }], outputs: [] },
      { type: 'function', name: 'setAgent', stateMutability: 'nonpayable', inputs: [{ type: 'address' }, { type: 'uint64' }], outputs: [] },
      { type: 'function', name: 'spend', stateMutability: 'nonpayable', inputs: [{ type: 'address' }, { type: 'bytes32' }, { type: 'bytes' }], outputs: [{ type: 'bytes32' }] },
      { type: 'function', name: 'grantAuditorView', stateMutability: 'nonpayable', inputs: [{ type: 'address' }], outputs: [] },
      { type: 'function', name: 'remainingOf', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'bytes32' }] },
      { type: 'function', name: 'lastTransferredOf', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'bytes32' }] },
    ];
  }
  async #guardWrite(fn, args, type, amount = 0, recipient = null) {
    const c = await this.#ctx(); await this.#requireFunded(c);
    const hash = await c.walletClient.writeContract({ address: this.config.guardV2, abi: this.#guardAbi(), functionName: fn, args });
    const receipt = await c.publicClient.waitForTransactionReceipt({ hash });
    const entry = { id: hash, status: receipt.status, type, amount, recipient, guard: this.config.guardV2, at: new Date().toISOString() };
    this.history.push(entry); assertTxSuccess(receipt, hash, type); return entry;
  }
  async #guardEncrypt(amount) {
    const c = await this.#ctx();
    const e = await c.sdk.encrypt({ values: [{ value: toBase(amount), type: 'euint64' }], contractAddress: this.config.guardV2, userAddress: c.account.address });
    return [e.encryptedValues[0], e.inputProof];
  }
  async guardSetCap(amount) { assertAmountValue(amount, 'cap amount'); return this.#guardWrite('setCap', await this.#guardEncrypt(amount), 'guard-set-cap', amount); }
  async guardSetDailyBudget(amount) { assertAmountValue(amount, 'daily budget amount'); return this.#guardWrite('setDailyBudget', await this.#guardEncrypt(amount), 'guard-set-budget', amount); }
  async guardAuthorizeOperator(days = 1) {
    const c = await this.#ctx(); await this.#requireFunded(c);
    const until = BigInt(Math.floor(Date.now() / 1000) + days * 86400);
    const hash = await c.walletClient.writeContract({ address: this.config.cUSDCMock, abi: [{ type: 'function', name: 'setOperator', stateMutability: 'nonpayable', inputs: [{ type: 'address' }, { type: 'uint48' }], outputs: [] }], functionName: 'setOperator', args: [this.config.guardV2, until] });
    const receipt = await c.publicClient.waitForTransactionReceipt({ hash });
    const entry = { id: hash, status: receipt.status, type: 'guard-operator', amount: 0, guard: this.config.guardV2, at: new Date().toISOString() };
    this.history.push(entry); assertTxSuccess(receipt, hash, 'guard-operator'); return entry;
  }
  async guardSetAgent(address, hours = 1) {
    const agent = assertAddress(address, 'agent address');
    return this.#guardWrite('setAgent', [agent, BigInt(Math.floor(Date.now() / 1000) + hours * 3600)], 'guard-set-agent', 0, agent);
  }
  async guardSpend(recipient, amount) {
    const to = assertAddress(recipient, 'recipient address');
    assertAmountValue(amount, 'send amount');
    const [enc, proof] = await this.#guardEncrypt(amount);
    const entry = await this.#guardWrite('spend', [to, enc, proof], 'guard-spend', amount, to);
    entry.note = 'enforced on-chain: over cap/budget transfers 0, no revert';
    return entry;
  }
  async guardGrantAuditorView(address) {
    const auditor = assertAddress(address, 'auditor address');
    return this.#guardWrite('grantAuditorView', [auditor], 'guard-auditor-view', 0, auditor);
  }
  async guardRemaining() {
    const c = await this.#ctx();
    const h = await c.publicClient.readContract({ address: this.config.guardV2, abi: this.#guardAbi(), functionName: 'remainingOf', args: [c.account.address] });
    const vals = await c.sdk.decryption.decryptValues([{ encryptedValue: h, contractAddress: this.config.guardV2 }]);
    return { guard: this.config.guardV2, owner: c.account.address, remainingToday: fromBase(vals[h]) };
  }
}
