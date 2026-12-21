// Auditor ACL live proof — BSC testnet only. Owner delegates user-decryption
// rights on cUSDCMock to the auditor via Zama ACL
// (delegateForUserDecryption); auditor decrypts owner's confidential
// balance, cannot spend (no operator rights), revoke kills decrypt.
// Keys only from .env.local, never printed.
import { ZamaAdapter } from '../src/adapters/zama.js';
import { loadEnvLocal } from '../src/env.js';
loadEnvLocal();
const log = (s) => console.log(s);
const owner = new ZamaAdapter();
const ownerAddr = await owner.address();
const auditorAddr = process.env.FHERMINAL_RECIPIENT_ADDRESS;
const auditorKey = process.env.FHERMINAL_RECIPIENT_PRIVATE_KEY;
log(`owner ${ownerAddr} auditor ${auditorAddr}`);
log(`owner tBNB ${Number(await owner.tbnbBalance()) / 1e18}`);
log(`owner balances ${JSON.stringify(await owner.balances())}`);
log(`status before ${JSON.stringify(await owner.delegationStatus(auditorAddr))}`);
try {
  log(`decrypt before grant: ${await owner.decryptAsAuditor(auditorKey, ownerAddr)}`);
} catch (e) { log(`decrypt before grant FAILED as expected: ${e.message.slice(0, 200)}`); }
const grant = await owner.grantAuditor(auditorAddr);
log(`grant tx=${grant.id} expiry=${grant.expiry}`);
log(`status after grant ${JSON.stringify(await owner.delegationStatus(auditorAddr))}`);
log(`auditor decrypted owner confidential balance: ${await owner.decryptAsAuditor(auditorKey, ownerAddr)}`);
log(`auditorView ${JSON.stringify(await owner.auditorView(auditorAddr))}`);
// Spend attempt: auditor is not an operator; transferFrom must not move funds.
const auditorAdapter = new ZamaAdapter();
const actx = await auditorAdapter.decryptAs(auditorKey, auditorAddr).then(() => null).catch(() => null);
void actx;
const before = (await owner.balances()).confidential;
try {
  const { createPublicClient, createWalletClient, http } = await import('viem');
  const { privateKeyToAccount } = await import('viem/accounts');
  const { ZamaSDK, memoryStorage } = await import('@zama-fhe/sdk');
  const { createConfig } = await import('@zama-fhe/sdk/viem');
  const { bscTestnet } = await import('@zama-fhe/sdk/chains');
  const { node } = await import('@zama-fhe/sdk/node');
  const rpcUrl = process.env.BSC_TESTNET_RPC || 'https://data-seed-prebsc-1-s1.bnbchain.org:8545';
  const chain = { ...bscTestnet, network: rpcUrl };
  const viemChain = { id: 97, name: 'BNB Smart Chain Testnet', nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } };
  const account = privateKeyToAccount(auditorKey.startsWith('0x') ? auditorKey : `0x${auditorKey}`);
  const publicClient = createPublicClient({ chain: viemChain, transport: http(rpcUrl) });
  const walletClient = createWalletClient({ account, chain: viemChain, transport: http(rpcUrl) });
  log(`auditor tBNB ${Number(await publicClient.getBalance({ address: auditorAddr })) / 1e18}`);
  const sdk = new ZamaSDK(createConfig({ chains: [chain], publicClient, walletClient, storage: memoryStorage, relayers: { [chain.id]: node() } }));
  const token = sdk.createWrappedToken(owner.config.cUSDCMock);
  log(`isOperator(owner, auditor) = ${await token.isOperator(ownerAddr, auditorAddr)}`);
  const r = await token.confidentialTransferFrom(ownerAddr, auditorAddr, 1000000n);
  log(`auditor transferFrom(owner->auditor, 1) tx=${r?.hash ?? JSON.stringify(r).slice(0, 200)}`);
} catch (e) { log(`auditor transferFrom FAILED as expected: ${e.message.slice(0, 300)}`); }
log(`owner confidential after spend attempt: ${(await owner.balances()).confidential} (before ${before})`);
const revoke = await owner.revokeAuditor(auditorAddr);
log(`revoke tx=${revoke.id}`);
log(`status after revoke ${JSON.stringify(await owner.delegationStatus(auditorAddr))}`);
try {
  log(`decrypt after revoke: ${await owner.decryptAsAuditor(auditorKey, ownerAddr)}`);
} catch (e) { log(`decrypt after revoke FAILED as expected: ${e.message.slice(0, 200)}`); }
process.exit(0);
