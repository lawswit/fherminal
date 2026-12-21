// Auditor no-spend attempt with funded auditor: transferFrom owner funds
// must fail / move nothing (auditor has decryption delegation only,
// isOperator=false). BSC testnet, keys from .env.local.
import { ZamaAdapter } from '../src/adapters/zama.js';
import { loadEnvLocal } from '../src/env.js';
loadEnvLocal();
const owner = new ZamaAdapter();
const ownerAddr = await owner.address();
const auditorAddr = process.env.FHERMINAL_RECIPIENT_ADDRESS;
const auditorKey = process.env.FHERMINAL_RECIPIENT_PRIVATE_KEY;
// Fund auditor gas (0.002 tBNB) if empty, so failure cannot be gas.
const { createPublicClient, createWalletClient, http } = await import('viem');
const { privateKeyToAccount } = await import('viem/accounts');
const { ZamaSDK, memoryStorage } = await import('@zama-fhe/sdk');
const { createConfig } = await import('@zama-fhe/sdk/viem');
const { bscTestnet } = await import('@zama-fhe/sdk/chains');
const { node } = await import('@zama-fhe/sdk/node');
const rpcUrl = process.env.BSC_TESTNET_RPC || 'https://data-seed-prebsc-1-s1.bnbchain.org:8545';
const chain = { ...bscTestnet, network: rpcUrl };
const viemChain = { id: 97, name: 'BNB Smart Chain Testnet', nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } };
const publicClient = createPublicClient({ chain: viemChain, transport: http(rpcUrl) });
if ((await publicClient.getBalance({ address: auditorAddr })) === 0n) {
  const ownerAccount = privateKeyToAccount(process.env.FHERMINAL_PRIVATE_KEY.startsWith('0x') ? process.env.FHERMINAL_PRIVATE_KEY : `0x${process.env.FHERMINAL_PRIVATE_KEY}`);
  const ow = createWalletClient({ account: ownerAccount, chain: viemChain, transport: http(rpcUrl) });
  const hash = await ow.sendTransaction({ to: auditorAddr, value: 2000000000000000n });
  console.log('fund auditor 0.002 tBNB tx', hash, (await publicClient.waitForTransactionReceipt({ hash })).status);
}
console.log('owner confidential before', (await owner.balances()).confidential);
const account = privateKeyToAccount(auditorKey.startsWith('0x') ? auditorKey : `0x${auditorKey}`);
const walletClient = createWalletClient({ account, chain: viemChain, transport: http(rpcUrl) });
console.log('auditor tBNB', Number(await publicClient.getBalance({ address: auditorAddr })) / 1e18);
const sdk = new ZamaSDK(createConfig({ chains: [chain], publicClient, walletClient, storage: memoryStorage, relayers: { [chain.id]: node() } }));
const token = sdk.createWrappedToken(owner.config.cUSDCMock);
console.log('isOperator(owner, auditor) =', await token.isOperator(ownerAddr, auditorAddr));
try {
  const r = await token.confidentialTransferFrom(ownerAddr, auditorAddr, 1000000n);
  console.log('transferFrom tx', r?.hash);
} catch (e) { console.log('transferFrom FAILED as expected:', e.message.slice(0, 300)); }
console.log('owner confidential after', (await owner.balances()).confidential);
process.exit(0);
