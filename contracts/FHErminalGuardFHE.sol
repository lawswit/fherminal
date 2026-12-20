// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint64, ebool, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title FHErminalGuardFHE
/// @notice FHE spend guard: the per-transaction cap itself is an encrypted
///         euint64. checkSpend compares an encrypted amount against the
///         encrypted cap homomorphically (FHE.le) and stores the resulting
///         ebool; only the owner is ACL-allowed to user-decrypt the verdict.
///         Neither cap nor amount nor verdict is ever plaintext on-chain.
/// @dev BSC testnet (chain 97) via ZamaBscConfig (@fhevm/solidity 0.14.9).
contract FHErminalGuardFHE is ZamaBscConfig {
    mapping(address => euint64) private _cap;
    mapping(address => ebool) private _lastVerdict;
    mapping(address => uint64) public capSetAt;
    mapping(address => uint64) public checkedAt;

    event CapSet(address indexed owner);
    event SpendChecked(address indexed owner);

    /// @notice Set (or rotate) your encrypted per-tx cap.
    function setCap(externalEuint64 encryptedCap, bytes calldata inputProof) external {
        euint64 cap = FHE.fromExternal(encryptedCap, inputProof);
        _cap[msg.sender] = cap;
        FHE.allowThis(cap);
        FHE.allow(cap, msg.sender);
        capSetAt[msg.sender] = uint64(block.timestamp);
        emit CapSet(msg.sender);
    }

    /// @notice Check an encrypted amount against your encrypted cap.
    /// @return verdict Encrypted ebool handle (amount <= cap); ACL-allowed
    ///         to the caller for user decryption.
    function checkSpend(externalEuint64 encryptedAmount, bytes calldata inputProof) external returns (ebool verdict) {
        require(FHE.isInitialized(_cap[msg.sender]), "cap not set");
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        verdict = FHE.le(amount, _cap[msg.sender]);
        _lastVerdict[msg.sender] = verdict;
        FHE.allowThis(verdict);
        FHE.allow(verdict, msg.sender);
        checkedAt[msg.sender] = uint64(block.timestamp);
        emit SpendChecked(msg.sender);
    }

    function capOf(address owner) external view returns (euint64) {
        return _cap[owner];
    }

    function lastVerdictOf(address owner) external view returns (ebool) {
        return _lastVerdict[owner];
    }
}
