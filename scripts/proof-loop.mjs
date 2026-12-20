// FHErminal proof loop — BSC testnet only. Requires funded burn wallet in
// .env.local (FHERMINAL_PRIVATE_KEY). Records real tx hashes to
// evidence/proof-loop.md. Refuses honestly when unfunded.
import { appendFileSync, mkdirSync } from 'node:fs';
import { ZamaAdapter } from '../src/adapters/zama.js';
import { loadEnvLocal } from '../src/env.js';
loadEnvLocal();
const explorer = (h) => `https://testnet.bscscan.com/tx/${h}`;
const lines = [];
const log = (s) => { console.log(s); lines.push(s); };
const adapter = new ZamaAdapter();
const address = await adapter.address();
const recipient = process.env.FHERMINAL_RECIPIENT_ADDRESS;
const recipientKey = process.env.FHERMINAL_RECIPIENT_PRIVATE_KEY;
log(`# Proof loop run ${new Date().toISOString()}`);
log(`Wallet: ${address}  Recipient: ${recipient}`);
const bal = await adapter.tbnbBalance();
log(`tBNB balance: ${Number(bal) / 1e18}`);
if (bal === 0n) {
  log('BLOCKED: 0 tBNB. Fund the wallet above with 0.05 tBNB on BSC testnet (chain 97), then rerun: node scripts/proof-loop.mjs');
  process.exit(2);
}
const step = async (name, fn) => {
  const r = await fn();
  log(`${name}: tx=${r.id} ${r.id ? explorer(r.id) : ''} status=${r.status}`);
  return r;
};
await step('mint 1000 USDCMock', () => adapter.mint(1000));
await step('shield 100', () => adapter.wrap(100));
log(`decrypted confidential balance after shield: ${JSON.stringify(await adapter.balances())}`);
await step('confidentialTransfer 37.5', () => adapter.sendConfidential(recipient, 37.5));
log(`recipient decrypted balance: ${await adapter.decryptAs(recipientKey, recipient)}`);
await step('unshield 10', () => adapter.unwrap(10));
log(`final balances: ${JSON.stringify(await adapter.balances())}`);
mkdirSync(new URL('../evidence/', import.meta.url), { recursive: true });
appendFileSync(new URL('../evidence/proof-loop.md', import.meta.url), lines.join('\n') + '\n\n');
console.log('Evidence appended to evidence/proof-loop.md');
// Relayer SDK keeps sockets open; exit explicitly or the script hangs.
process.exit(0);
