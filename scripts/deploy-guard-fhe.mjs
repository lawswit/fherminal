// Deploy + exercise FHErminalGuardFHE on BSC testnet (chain 97).
// Compile: solc-js + @fhevm/solidity 0.14.9 (ZamaBscConfig) from
// FHEVM_SOLIDITY_PATH or /tmp/fherminal-fhe/node_modules. Encrypted cap
// 250 (6dp base units), checkSpend 50 -> verdict true, 300 -> false,
// verdict user-decrypted by owner via Zama relayer. Keys from .env.local.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { loadEnvLocal } from '../src/env.js';
loadEnvLocal();
const require = createRequire(import.meta.url);
const solcPath = process.env.SOLC_PATH || '/tmp/fherminal-fhe/node_modules/solc';
const fheRoot = process.env.FHEVM_SOLIDITY_PATH || '/tmp/fherminal-fhe/node_modules/@fhevm/solidity';
const solc = require(solcPath);
const source = readFileSync(new URL('../contracts/FHErminalGuardFHE.sol', import.meta.url), 'utf8');
const input = {
  language: 'Solidity',
  sources: { 'FHErminalGuardFHE.sol': { content: source } },
  settings: { optimizer: { enabled: true, runs: 200 }, outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } } },
};
const { dirname, resolve } = await import('node:path');
const findImports = (p) => {
  try {
    if (p.startsWith('@fhevm/solidity/')) return { contents: readFileSync(`${fheRoot}/${p.slice('@fhevm/solidity/'.length)}`, 'utf8') };
    if (p.startsWith('encrypted-types/')) return { contents: readFileSync(`${dirname(dirname(fheRoot))}/${p}`, 'utf8') };
    // Relative imports inside @fhevm/solidity (lib/, config/, cryptography/)
    for (const base of [`${fheRoot}/lib`, `${fheRoot}/config`, fheRoot]) {
      try { return { contents: readFileSync(resolve(base, p), 'utf8') }; } catch { /* next */ }
    }
    return { error: `unknown import ${p}` };
  } catch (e) { return { error: e.message }; }
};
const output = JSON.parse(solc.compile(JSON.stringify(input), { import: findImports }));
const errors = (output.errors || []).filter((e) => e.severity === 'error');
if (errors.length) { console.error(errors.map((e) => e.formattedMessage).join('\n')); process.exit(1); }
const c = output.contracts['FHErminalGuardFHE.sol'].FHErminalGuardFHE;
const abi = c.abi; const bytecode = `0x${c.evm.bytecode.object}`;
console.log('solc', solc.version(), 'bytecode bytes', (bytecode.length - 2) / 2);
writeFileSync(new URL('../contracts/FHErminalGuardFHE.json', import.meta.url),
  JSON.stringify({ compiler: solc.version(), fhevmSolidity: '0.14.9', optimizer: { enabled: true, runs: 200 }, abi, bytecode }, null, 2) + '\n');

const { createPublicClient, createWalletClient, http } = await import('viem');
const { privateKeyToAccount } = await import('viem/accounts');
const { ZamaSDK, memoryStorage } = await import('@zama-fhe/sdk');
const { createConfig } = await import('@zama-fhe/sdk/viem');
const { bscTestnet } = await import('@zama-fhe/sdk/chains');
const { node } = await import('@zama-fhe/sdk/node');
const rpcUrl = process.env.BSC_TESTNET_RPC || 'https://data-seed-prebsc-1-s1.bnbchain.org:8545';
const chain = { ...bscTestnet, network: rpcUrl };
const viemChain = { id: 97, name: 'BNB Smart Chain Testnet', nativeCurrency: { name: 'tBNB', symbol: 'tBNB', decimals: 18 }, rpcUrls: { default: { http: [rpcUrl] } } };
const account = privateKeyToAccount(process.env.FHERMINAL_PRIVATE_KEY.startsWith('0x') ? process.env.FHERMINAL_PRIVATE_KEY : `0x${process.env.FHERMINAL_PRIVATE_KEY}`);
const publicClient = createPublicClient({ chain: viemChain, transport: http(rpcUrl) });
const walletClient = createWalletClient({ account, chain: viemChain, transport: http(rpcUrl) });
console.log('deployer', account.address, 'tBNB', Number(await publicClient.getBalance({ address: account.address })) / 1e18);
const deployHash = await walletClient.deployContract({ abi, bytecode });
const deployReceipt = await publicClient.waitForTransactionReceipt({ hash: deployHash });
const guard = deployReceipt.contractAddress;
console.log('deploy tx', deployHash, 'contract', guard, 'block', deployReceipt.blockNumber.toString(), 'gas', deployReceipt.gasUsed.toString(), deployReceipt.status);
const sdk = new ZamaSDK(createConfig({ chains: [chain], publicClient, walletClient, storage: memoryStorage, relayers: { [chain.id]: node() } }));
const enc = async (v) => sdk.encrypt({ values: [{ value: v, type: 'euint64' }], contractAddress: guard, userAddress: account.address });
const send = async (fn, args) => {
  const hash = await walletClient.writeContract({ address: guard, abi, functionName: fn, args });
  const r = await publicClient.waitForTransactionReceipt({ hash });
  console.log(fn, 'tx', hash, 'block', r.blockNumber.toString(), 'gas', r.gasUsed.toString(), r.status);
  return hash;
};
let e = await enc(250_000000n);
await send('setCap', [e.encryptedValues[0], e.inputProof]);
const capHandle = await publicClient.readContract({ address: guard, abi, functionName: 'capOf', args: [account.address] });
console.log('cap handle', capHandle);
for (const amount of [50_000000n, 300_000000n]) {
  e = await enc(amount);
  await send('checkSpend', [e.encryptedValues[0], e.inputProof]);
  const verdictHandle = await publicClient.readContract({ address: guard, abi, functionName: 'lastVerdictOf', args: [account.address] });
  const values = await sdk.decryption.decryptValues([{ encryptedValue: verdictHandle, contractAddress: guard }]);
  console.log(`checkSpend ${Number(amount) / 1e6} verdict handle ${verdictHandle} decrypted=${values[verdictHandle]}`);
}
console.log('guard address', guard);
process.exit(0);
