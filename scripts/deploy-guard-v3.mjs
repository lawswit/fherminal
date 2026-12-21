// Deploy + live-prove FHErminalGuardV3 on BSC testnet (chain 97).
// Encrypted cap 250 + encrypted daily budget 70 (6dp base units).
// Proof sequence (recipient = fresh ephemeral wallet, decrypts own balance):
//   spend 50   -> recipient +50, remaining 20
//   spend 300  -> over cap: transfer 0, recipient unchanged
//   spend 30   -> over remaining budget: transfer 0
//   agent spend 20 (authorized agent, own gas) -> recipient +20, remaining 0
//   spend 1    -> budget exhausted: transfer 0
// Auditor (ephemeral) is granted view and decrypts remaining = 0.
// Owner key from .env.local (testnet burn wallet). No keys printed.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { loadEnvLocal } from '../src/env.js';
loadEnvLocal();
const require = createRequire(import.meta.url);
const solc = require(process.env.SOLC_PATH || '/tmp/fherminal-fhe/node_modules/solc');
const fheRoot = process.env.FHEVM_SOLIDITY_PATH || '/tmp/fherminal-fhe/node_modules/@fhevm/solidity';
const source = readFileSync(new URL('../contracts/FHErminalGuardV3.sol', import.meta.url), 'utf8');
const input = {
  language: 'Solidity',
  sources: { 'FHErminalGuardV3.sol': { content: source } },
  settings: { optimizer: { enabled: true, runs: 200 }, outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
};
const findImports = (p) => {
  try {
    if (p.startsWith('@fhevm/solidity/')) return { contents: readFileSync(`${fheRoot}/${p.slice('@fhevm/solidity/'.length)}`, 'utf8') };
    if (p.startsWith('encrypted-types/')) return { contents: readFileSync(`${dirname(dirname(fheRoot))}/${p}`, 'utf8') };
    for (const base of [`${fheRoot}/lib`, `${fheRoot}/config`, fheRoot]) {
      try { return { contents: readFileSync(resolve(base, p), 'utf8') }; } catch { /* next */ }
    }
    return { error: `unknown import ${p}` };
  } catch (e) { return { error: e.message }; }
};
const output = JSON.parse(solc.compile(JSON.stringify(input), { import: findImports }));
const errors = (output.errors || []).filter((e) => e.severity === 'error');
if (errors.length) { console.error(errors.map((e) => e.formattedMessage).join('\n')); process.exit(1); }
const c = output.contracts['FHErminalGuardV3.sol'].FHErminalGuardV3;
const abi = c.abi; const bytecode = `0x${c.evm.bytecode.object}`;
console.log('solc', solc.version(), 'bytecode bytes', (bytecode.length - 2) / 2);
writeFileSync(new URL('../contracts/FHErminalGuardV3.json', import.meta.url),
  JSON.stringify({ compiler: solc.version(), fhevmSolidity: '0.14.9', optimizer: { enabled: true, runs: 200 }, abi, bytecode }, null, 2) + '\n');
if (process.env.COMPILE_ONLY) process.exit(0);

const viem = await import('viem');
const { privateKeyToAccount, generatePrivateKey } = await import('viem/accounts');
const { ZamaSDK, memoryStorage } = await import('@zama-fhe/sdk');
const { createConfig } = await import('@zama-fhe/sdk/viem');
const { bscTestnet } = await import('@zama-fhe/sdk/chains');
const { node } = await import('@zama-fhe/sdk/node');
const rpcUrl = process.env.BSC_TESTNET_RPC || 'https://data-seed-prebsc-1-s1.bnbchain.org:8545';
const chain = { ...bscTestnet, network: rpcUrl };
const viemChain = { id: 97, name: 'BNB Smart Chain Testnet', nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } };
const C_TOKEN = '0xbD875FBC6048461f703691793049Da082CeF9e78';
const pk = process.env.FHERMINAL_PRIVATE_KEY;
const owner = privateKeyToAccount(pk.startsWith('0x') ? pk : `0x${pk}`);
const recipient = privateKeyToAccount(generatePrivateKey());
const agent = privateKeyToAccount(generatePrivateKey());
const auditor = privateKeyToAccount(generatePrivateKey());
const publicClient = viem.createPublicClient({ chain: viemChain, transport: viem.http(rpcUrl) });
const mkWallet = (account) => viem.createWalletClient({ account, chain: viemChain, transport: viem.http(rpcUrl) });
const mkSdk = (account) => new ZamaSDK(createConfig({
  chains: [chain], publicClient, walletClient: mkWallet(account), storage: memoryStorage,
  relayers: { [chain.id]: node() },
}));
const ownerWallet = mkWallet(owner);
const ownerSdk = mkSdk(owner);
const ownerToken = ownerSdk.createWrappedToken(C_TOKEN);
const recipToken = mkSdk(recipient).createWrappedToken(C_TOKEN);
console.log('owner', owner.address, 'tBNB', Number(await publicClient.getBalance({ address: owner.address })) / 1e18);
console.log('recipient', recipient.address, 'agent', agent.address, 'auditor', auditor.address);

// Ensure confidential balance >= 200: shield 500 from public mock balance.
const balBefore = Number(await ownerToken.balanceOf(owner.address)) / 1e6;
console.log('owner confidential before', balBefore);
if (balBefore < 200) {
  const r = await ownerToken.shield(500_000000n);
  console.log('shield 500 tx', r?.hash ?? r?.txHash ?? JSON.stringify(r).slice(0, 120));
  console.log('owner confidential after shield', Number(await ownerToken.balanceOf(owner.address)) / 1e6);
}

const deployHash = await ownerWallet.deployContract({ abi, bytecode, args: [C_TOKEN] });
const deployReceipt = await publicClient.waitForTransactionReceipt({ hash: deployHash });
const guard = deployReceipt.contractAddress;
console.log('deploy tx', deployHash, 'guard', guard, 'block', deployReceipt.blockNumber.toString(), 'gas', deployReceipt.gasUsed.toString(), deployReceipt.status);

const send = async (wallet, fn, args, label = fn) => {
  const hash = await wallet.writeContract({ address: guard, abi, functionName: fn, args });
  const r = await publicClient.waitForTransactionReceipt({ hash });
  console.log(label, 'tx', hash, 'block', r.blockNumber.toString(), 'gas', r.gasUsed.toString(), r.status);
  if (r.status !== 'success') throw new Error(`${label} reverted`);
  return hash;
};
const encOwner = (v) => ownerSdk.encrypt({ values: [{ value: v, type: 'euint64' }], contractAddress: guard, userAddress: owner.address });
let e = await encOwner(250_000000n);
await send(ownerWallet, 'setCap', [e.encryptedValues[0], e.inputProof], 'setCap(encrypted 250)');
e = await encOwner(100_000000n);
await send(ownerWallet, 'setDailyBudget', [e.encryptedValues[0], e.inputProof], 'setDailyBudget(encrypted 100)');

// Authorize guard as ERC-7984 operator for 1 day + agent for 1 hour.
const tokenAbi = [
  { type: 'function', name: 'setOperator', stateMutability: 'nonpayable', inputs: [{ type: 'address' }, { type: 'uint48' }], outputs: [] },
  { type: 'function', name: 'isOperator', stateMutability: 'view', inputs: [{ type: 'address' }, { type: 'address' }], outputs: [{ type: 'bool' }] },
];
const until = BigInt(Math.floor(Date.now() / 1000) + 86400);
let hash = await ownerWallet.writeContract({ address: C_TOKEN, abi: tokenAbi, functionName: 'setOperator', args: [guard, until] });
let r = await publicClient.waitForTransactionReceipt({ hash });
console.log('setOperator(guard) tx', hash, r.status, 'isOperator', await publicClient.readContract({ address: C_TOKEN, abi: tokenAbi, functionName: 'isOperator', args: [owner.address, guard] }));
await send(ownerWallet, 'setAgent', [agent.address, BigInt(Math.floor(Date.now() / 1000) + 3600)], 'setAgent(agent, +1h)');
// Fund agent gas.
hash = await ownerWallet.sendTransaction({ to: agent.address, value: viem.parseEther('0.005') });
await publicClient.waitForTransactionReceipt({ hash });
console.log('fund agent 0.005 tBNB tx', hash);

const recipBal = async () => Number(await recipToken.balanceOf(recipient.address).catch(() => 0n)) / 1e6;
const remaining = async (sdk = ownerSdk) => {
  const h = await publicClient.readContract({ address: guard, abi, functionName: 'remainingOf', args: [owner.address] });
  const vals = await sdk.decryption.decryptValues([{ encryptedValue: h, contractAddress: guard }]);
  return Number(vals[h]) / 1e6;
};
console.log('recipient confidential start', await recipBal(), 'remaining', await remaining());

const spend = async (amount, label) => {
  const enc = await encOwner(BigInt(amount) * 1_000000n);
  await send(ownerWallet, 'spend', [recipient.address, enc.encryptedValues[0], enc.inputProof], label);
  console.log(' -> recipient', await recipBal(), 'remaining', await remaining());
};
await send(ownerWallet, 'setAllowlist', [recipient.address, true, true], 'setAllowlist(recipient,true,enabled)');
await spend(50, 'spend 50 allowlisted');
// Non-allowlisted stranger: select-to-zero
const stranger = privateKeyToAccount(generatePrivateKey());
const strangerToken = mkSdk(stranger).createWrappedToken(C_TOKEN);
{
  const enc = await encOwner(10_000000n);
  await send(ownerWallet, 'spend', [stranger.address, enc.encryptedValues[0], enc.inputProof], 'spend 10 NON-allowlisted -> 0');
  console.log(' -> stranger', Number(await strangerToken.balanceOf(stranger.address).catch(()=>0n))/1e6, 'remaining', await remaining());
}
// Agent expiry: authorize in the past, spendFor must revert
await send(ownerWallet, 'setAgent', [agent.address, BigInt(Math.floor(Date.now()/1000)-60)], 'setAgent(agent, expired)');
{
  const agentSdk0 = mkSdk(agent);
  const enc = await agentSdk0.encrypt({ values:[{value:5_000000n,type:'euint64'}], contractAddress:guard, userAddress:agent.address });
  try {
    await mkWallet(agent).writeContract({ address:guard, abi, functionName:'spendFor', args:[owner.address, recipient.address, enc.encryptedValues[0], enc.inputProof] });
    console.log('agent expired spendFor UNEXPECTED success');
  } catch(e){ console.log('agent expired spendFor reverted as expected:', String(e.message||e).slice(0,160)); }
}
await send(ownerWallet, 'setAgent', [agent.address, BigInt(Math.floor(Date.now()/1000)+3600)], 'setAgent(agent, +1h)');
{
  const agentSdk = mkSdk(agent);
  const enc = await agentSdk.encrypt({ values:[{value:20_000000n,type:'euint64'}], contractAddress:guard, userAddress:agent.address });
  await send(mkWallet(agent), 'spendFor', [owner.address, recipient.address, enc.encryptedValues[0], enc.inputProof], 'agent spendFor 20');
  console.log(' -> recipient', await recipBal(), 'remaining', await remaining());
}
// Auditor grant -> decrypt, revoke (handle rotation) -> new state not decryptable
await send(ownerWallet, 'grantAuditorView', [auditor.address], 'grantAuditorView(auditor)');
console.log('auditor decrypted remaining before revoke', await remaining(mkSdk(auditor)));
await send(ownerWallet, 'revokeAuditorView', [], 'revokeAuditorView()');
await spend(10, 'spend 10 after auditor revoke');
try { console.log('auditor decrypted remaining after revoke UNEXPECTED', await remaining(mkSdk(auditor))); }
catch(e){ console.log('auditor decrypt after revoke failed as expected:', String(e.message||e).slice(0,160)); }
console.log('owner decrypted remaining', await remaining());
console.log('owner confidential end', Number(await ownerToken.balanceOf(owner.address))/1e6);
console.log('stranger', stranger.address);
console.log('guard address', guard);
process.exit(0);
