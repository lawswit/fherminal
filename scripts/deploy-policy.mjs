// Deploy FHErminalPolicy to BSC testnet (chain 97) and exercise it.
// Plain Solidity plaintext mirror of the client policy core — NOT FHE euint.
// The confidential amounts themselves move through Zama FHE (see
// evidence/proof-loop.md); this contract holds spend-guard parameters and
// the auditor selective-disclosure registry clients read before sending.
//
// Usage: node scripts/deploy-policy.mjs
// Needs: .env.local with FHERMINAL_PRIVATE_KEY (testnet burn wallet),
//        solc-js available (`npm i -D solc` or SOLC_PATH env pointing at
//        a solc package). Key is never printed.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, http, formatEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bscTestnet } from 'viem/chains';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

function loadSolc() {
  const candidates = [
    process.env.SOLC_PATH,
    'solc',
    '/tmp/fherminal-solc/node_modules/solc',
  ].filter(Boolean);
  for (const c of candidates) {
    try { return require(c); } catch { /* try next */ }
  }
  throw new Error('solc-js not found: run `npm i -D solc@0.8.28` or set SOLC_PATH');
}

function loadEnv() {
  const env = {};
  const path = join(root, '.env.local');
  if (existsSync(path)) {
    for (const line of readFileSync(path, 'utf8').split('\n')) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m) env[m[1]] = m[2].trim();
    }
  }
  return { ...env, ...process.env };
}

const solc = loadSolc();
const source = readFileSync(join(root, 'contracts/FHErminalPolicy.sol'), 'utf8');
const input = {
  language: 'Solidity',
  sources: { 'FHErminalPolicy.sol': { content: source } },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
  },
};
const output = JSON.parse(solc.compile(JSON.stringify(input)));
const errors = (output.errors || []).filter((e) => e.severity === 'error');
if (errors.length) throw new Error(errors.map((e) => e.formattedMessage).join('\n'));
const compiled = output.contracts['FHErminalPolicy.sol'].FHErminalPolicy;
const abi = compiled.abi;
const bytecode = '0x' + compiled.evm.bytecode.object;
console.log('solc', solc.version());
console.log('bytecode bytes', (bytecode.length - 2) / 2);

writeFileSync(
  join(root, 'contracts/FHErminalPolicy.json'),
  JSON.stringify({ compiler: solc.version(), optimizer: { enabled: true, runs: 200 }, abi, bytecode }, null, 2) + '\n',
);

const env = loadEnv();
if (!env.FHERMINAL_PRIVATE_KEY) throw new Error('FHERMINAL_PRIVATE_KEY missing in .env.local');
const account = privateKeyToAccount(env.FHERMINAL_PRIVATE_KEY);
const recipient = env.FHERMINAL_RECIPIENT_ADDRESS || '0xF25bb9B8895a06694A14eba77e10FF311d95DDA4';
const rpc = env.BSC_TESTNET_RPC || 'https://data-seed-prebsc-1-s1.bnbchain.org:8545';
const pub = createPublicClient({ chain: bscTestnet, transport: http(rpc) });
const wallet = createWalletClient({ account, chain: bscTestnet, transport: http(rpc) });

console.log('deployer', account.address);
const balBefore = await pub.getBalance({ address: account.address });
console.log('tBNB before', formatEther(balBefore));

const explorer = (h) => `https://testnet.bscscan.com/tx/${h}`;
const results = { compiler: solc.version(), deployer: account.address, recipient, txs: {} };

const deployHash = await wallet.deployContract({ abi, bytecode });
const deployReceipt = await pub.waitForTransactionReceipt({ hash: deployHash });
const address = deployReceipt.contractAddress;
console.log('deploy tx', deployHash, explorer(deployHash));
console.log('contract', address, 'block', deployReceipt.blockNumber.toString(), 'gasUsed', deployReceipt.gasUsed.toString());
results.contract = address;
results.txs.deploy = { hash: deployHash, block: deployReceipt.blockNumber.toString(), gasUsed: deployReceipt.gasUsed.toString(), status: deployReceipt.status };

async function send(label, functionName, args) {
  const hash = await wallet.writeContract({ address, abi, functionName, args });
  const receipt = await pub.waitForTransactionReceipt({ hash });
  console.log(label, 'tx', hash, explorer(hash), 'block', receipt.blockNumber.toString(), 'gasUsed', receipt.gasUsed.toString(), receipt.status);
  results.txs[label] = { hash, block: receipt.blockNumber.toString(), gasUsed: receipt.gasUsed.toString(), status: receipt.status };
  return receipt;
}

// Caps mirror CLI demo policy, in cUSDCMock base units (6 decimals):
// per-tx 250, daily 1000, audit above 100.
await send('setPolicy', 'setPolicy', [250_000000n, 1000_000000n, 100_000000n, false]);
await send('grantAuditor', 'grantAuditor', [recipient, 'balance+history']);

const read = (functionName, args) => pub.readContract({ address, abi, functionName, args });
const policy = await read('policies', [account.address]);
console.log('policies(owner) capPerTx', policy[0].toString(), 'dailyCap', policy[1].toString(), 'requireAuditAbove', policy[2].toString(), 'allowlistEnabled', policy[3]);
console.log('isAuditor(owner, recipient)', await read('isAuditor', [account.address, recipient]));
const grant = await read('auditorGrants', [account.address, recipient]);
console.log('auditorGrants active', grant[0], 'grantedAt', grant[1].toString(), 'scope', grant[2]);

const cases = [
  ['pass 50, spent 0, no disclosure', 50_000000n, 0n, false],
  ['above cap 300', 300_000000n, 0n, true],
  ['audit needed 150, no disclosure', 150_000000n, 0n, false],
  ['audit needed 150, with disclosure', 150_000000n, 0n, true],
  ['daily exceeded 100, spent 950, disclosure', 100_000000n, 950_000000n, true],
];
results.checkSpend = [];
for (const [label, amount, spent, disclosure] of cases) {
  const [allowed, requiresAudit] = await read('checkSpend', [account.address, recipient, amount, spent, disclosure]);
  console.log('checkSpend', label, '=> allowed', allowed, 'requiresAudit', requiresAudit);
  results.checkSpend.push({ label, allowed, requiresAudit });
}

const balAfter = await pub.getBalance({ address: account.address });
console.log('tBNB after', formatEther(balAfter), 'spent', formatEther(balBefore - balAfter));
results.tBNB = { before: formatEther(balBefore), after: formatEther(balAfter), spent: formatEther(balBefore - balAfter) };
console.log('RESULT_JSON', JSON.stringify(results));
process.exit(0);
