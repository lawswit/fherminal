// FHErminal configuration — Zama spike verified from official docs.
// Live proof loop VERIFIED on BSC testnet 2026-12-21 (mint -> shield ->
// decrypt -> transfer -> recipient decrypt -> unshield; evidence/proof-loop.md).

export const ZAMA_BSC_TESTNET = Object.freeze({
  chainId: 97,
  network: 'BNB Smart Chain testnet',
  // Public BSC testnet RPCs, tried in order until one answers
  // (eth_chainId=97 + eth_blockNumber verified 2026-12-21). The old
  // data-seed-prebsc-1-s1.binance.org default failed on Windows
  // (HTTP request failed) — bnbchain.org is the current official host.
  rpcUrls: Object.freeze([
    'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
    'https://data-seed-prebsc-1-s2.bnbchain.org:8545',
    'https://data-seed-prebsc-2-s1.bnbchain.org:8545',
    'https://data-seed-prebsc-2-s2.bnbchain.org:8545',
    'https://bsc-testnet-rpc.publicnode.com',
    'https://bsc-testnet.drpc.org',
  ]),
  rpcUrl: 'https://data-seed-prebsc-1-s1.bnbchain.org:8545',
  // SDK: @zama-fhe/sdk + viem, Node 22+. Preset `bscTestnet` from
  // "@zama-fhe/sdk/chains". CLI uses node() relayer transport, browser web().
  // Legacy @zama-fhe/relayer-sdk is deprecated — do not use.
  sdkPackage: '@zama-fhe/sdk',
  sdkPeer: 'viem',
  chainPresetImport: '@zama-fhe/sdk/chains',
  relayerUrl: 'https://relayer.testnet.zama.org', // shared relayer, no API key
  // Official mock contracts on BSC testnet (from Zama docs spike):
  cUSDCMock: '0xbD875FBC6048461f703691793049Da082CeF9e78',
  // FHErminalGuardV2: enforced encrypted cap + daily budget (operator path,
  // overspend transfers 0). Live proof: evidence/fhe-guard-v2.md.
  // GuardV3 (V2 + allowlist + auditor revoke), evidence/fhe-guard-v3.md
  guardV2: '0x66a9d3b359d025629701ce92323e1e5a806bc6b6',
  usdcMockUnderlying: '0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC',
  wrappersRegistry: '0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43',
  // Verified on-chain read-only 2026-12-21 via data-seed-prebsc-1-s1 RPC:
  // USDCMock decimals=6, cUSDCMock decimals=6, rate()=1,
  // underlying()=USDCMock, mint(address,uint256) simulate OK from an
  // unrelated address (permissionless).
  usdcMockDecimals: 6,
  usdcMockMintPermission: 'permissionless (simulate verified)',
  // Solidity side: ZamaBscConfig from @fhevm/solidity/config/ZamaConfig.sol
  solidityConfig: '@fhevm/solidity/config/ZamaConfig.sol (ZamaBscConfig)',
  templates: ['zama-ai/fhevm-hardhat-template', 'zama-ai/fhevm-foundry-template'],
});
