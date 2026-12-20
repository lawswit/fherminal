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

const DECIMALS = 6;
// Exact after assertAmountValue: amount has <=6 dp and amount*10^6 is a
// safe integer, so no silent rounding of the amount actually sent.
const toBase = (amount) => BigInt(Math.round(assertAmountValue(amount) * 10 ** DECIMALS));
const fromBase = (v) => Number(v) / 10 ** DECIMALS;
export const txHashOf = (r) => r?.hash ?? r?.txHash ?? r?.transactionHash ?? r?.receipt?.transactionHash ?? null;

export class ZamaAdapter {
  constructor(config = {}) {
    this.kind = 'zama-bsc-testnet';
    this.live = false;
    this.config = { ...ZAMA_BSC_TESTNET, ...config };
    this.history = [];
    this._ctx = null;
  }
  describe() { return 'ZAMA BSC TESTNET adapter: live proof loop VERIFIED (evidence/proof-loop.md); auditor ACL delegation via Zama ACL'; }

  async #ctx(privateKeyOverride) {
    if (this._ctx && !privateKeyOverride) return this._ctx;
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
      throw e;
    }
    const [{ ZamaSDK, memoryStorage }, { createConfig }, { bscTestnet }, { node }, viem, { privateKeyToAccount }] = sdkMods;
    const rpcUrl = process.env.BSC_TESTNET_RPC || this.config.rpcUrl;
    const chain = { ...bscTestnet, network: rpcUrl };
    const viemChain = { id: 97, name: 'BNB Smart Chain Testnet', nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } };
    const account = privateKeyToAccount(normalizedKey);
    const publicClient = viem.createPublicClient({ chain: viemChain, transport: viem.http(rpcUrl) });
    const walletClient = viem.createWalletClient({ account, chain: viemChain, transport: viem.http(rpcUrl) });
    const config = createConfig({ chains: [chain], publicClient, walletClient, storage: memoryStorage, relayers: { [chain.id]: node() } });
    const sdk = new ZamaSDK(config);
    const token = sdk.createWrappedToken(this.config.cUSDCMock);
    const ctx = { sdk, token, account, publicClient, walletClient, viem, rpcUrl };
    if (!privateKeyOverride) this._ctx = ctx;
    return ctx;
  }

  async #requireFunded(ctx) {
    const bal = await ctx.publicClient.getBalance({ address: ctx.account.address });
    if (bal === 0n) throw new Error(`NOT_VERIFIED: burn wallet ${ctx.account.address} has 0 tBNB on BSC testnet. Fund it (0.05 tBNB is ample at current gas) then rerun scripts/proof-loop.mjs.`);
    return bal;
  }

  async address() { return (await this.#ctx()).account.address; }
  async tbnbBalance() { const c = await this.#ctx(); return c.publicClient.getBalance({ address: c.account.address }); }

  async balances() {
    const c = await this.#ctx();
    const pub = await c.publicClient.readContract({ address: this.config.usdcMockUnderlying, abi: [{ type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'uint256' }] }], functionName: 'balanceOf', args: [c.account.address] });
    let confidential = null, handle = null;
    try { handle = await c.token.confidentialBalanceOf(c.account.address); } catch { /* zero handle */ }
    try { confidential = fromBase(await c.token.balanceOf(c.account.address)); } catch (e) { confidential = 'decrypt pending (user-decrypt unavailable right now; retry dashboard)'; }
    return { public: fromBase(pub), confidential, confidentialHandle: handle ?? 'none yet', address: c.account.address };
  }

  async mint(amount) {
    assertAmountValue(amount, 'mint amount');
    const c = await this.#ctx(); await this.#requireFunded(c);
    const hash = await c.walletClient.writeContract({ address: this.config.usdcMockUnderlying, abi: [{ type: 'function', name: 'mint', stateMutability: 'nonpayable', inputs: [{ type: 'address' }, { type: 'uint256' }], outputs: [] }], functionName: 'mint', args: [c.account.address, toBase(amount)] });
    const receipt = await c.publicClient.waitForTransactionReceipt({ hash });
    return { id: hash, status: receipt.status, type: 'mint', amount, at: new Date().toISOString() };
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
      } catch (e) { view.decryptError = e.message; }
    }
    return view;
  }
}
