// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title FHErminalPolicy
/// @notice Phase-2 contract component for the Zama track (smart-contract code
///         is a required submission artifact). Holds the agent spend-guard
///         parameters and the auditor selective-disclosure registry that the
///         CLI/web clients read before constructing a confidential transfer.
///
/// @dev DEPLOYED on BSC testnet (chain 97):
///      0x5f22476882b038e434a43fe44c7a75366ca3a863
///      deploy tx 0xc6d7d2eeae3a7fa1545e26e70f55baeb72fa2f5bd99c11f2ade4c9442d768a64
///      (block 149651599, solc 0.8.28, optimizer 200 runs; full evidence in
///      evidence/contract-deploy.md). The confidential transfer itself is
///      live-verified through Zama FHE (evidence/proof-loop.md), but this
///      contract is still a PLAINTEXT mirror: cap comparison is not yet on
///      ciphertext (euint) and auditor grants are not yet mirrored into the
///      Zama ACL — both remain roadmap / NOT VERIFIED. The auditor registry
///      here records intent and scope; it does not by itself grant decrypt
///      rights in the Zama protocol.
contract FHErminalPolicy {
    struct Policy {
        uint256 capPerTx;          // max single confidential send (token units)
        uint256 dailyCap;          // max total per UTC day
        uint256 requireAuditAbove; // sends above this need an auditor grant
        bool allowlistEnabled;
    }

    struct AuditorGrant {
        bool active;
        uint64 grantedAt;
        string scope; // e.g. "balance+history"
    }

    mapping(address => Policy) public policies;
    mapping(address => mapping(address => bool)) public allowlist;
    mapping(address => mapping(address => AuditorGrant)) public auditorGrants;

    event PolicyUpdated(address indexed owner, uint256 capPerTx, uint256 dailyCap, uint256 requireAuditAbove);
    event AllowlistUpdated(address indexed owner, address indexed recipient, bool allowed);
    event AuditorGranted(address indexed owner, address indexed auditor, string scope);
    event AuditorRevoked(address indexed owner, address indexed auditor);

    function setPolicy(uint256 capPerTx, uint256 dailyCap, uint256 requireAuditAbove, bool allowlistEnabled) external {
        require(capPerTx > 0 && dailyCap >= capPerTx, "invalid caps");
        policies[msg.sender] = Policy(capPerTx, dailyCap, requireAuditAbove, allowlistEnabled);
        emit PolicyUpdated(msg.sender, capPerTx, dailyCap, requireAuditAbove);
    }

    function setAllowlist(address recipient, bool allowed) external {
        allowlist[msg.sender][recipient] = allowed;
        emit AllowlistUpdated(msg.sender, recipient, allowed);
    }

    /// @notice Grant view-only selective disclosure. Mirrored to Zama ACL in
    ///         the live integration; the auditor can decrypt, never spend.
    function grantAuditor(address auditor, string calldata scope) external {
        require(auditor != address(0) && auditor != msg.sender, "invalid auditor");
        auditorGrants[msg.sender][auditor] = AuditorGrant(true, uint64(block.timestamp), scope);
        emit AuditorGranted(msg.sender, auditor, scope);
    }

    function revokeAuditor(address auditor) external {
        auditorGrants[msg.sender][auditor].active = false;
        emit AuditorRevoked(msg.sender, auditor);
    }

    function isAuditor(address owner, address auditor) external view returns (bool) {
        return auditorGrants[owner][auditor].active;
    }

    /// @notice Plaintext mirror of the client policy core (src/core/policy.js).
    ///         Live FHE version performs the cap comparison on ciphertext.
    function checkSpend(address owner, address recipient, uint256 amount, uint256 spentToday, bool hasAuditorDisclosure)
        external
        view
        returns (bool allowed, bool requiresAudit)
    {
        Policy memory p = policies[owner];
        if (amount == 0 || recipient == address(0)) return (false, false);
        if (p.capPerTx != 0 && amount > p.capPerTx) return (false, false);
        if (p.dailyCap != 0 && spentToday + amount > p.dailyCap) return (false, false);
        if (p.allowlistEnabled && !allowlist[owner][recipient]) return (false, false);
        requiresAudit = p.requireAuditAbove != 0 && amount > p.requireAuditAbove;
        if (requiresAudit && !hasAuditorDisclosure) return (false, true);
        return (true, requiresAudit);
    }
}
