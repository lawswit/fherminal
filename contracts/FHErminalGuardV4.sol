// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint64, ebool, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

interface IERC7984 {
    function confidentialTransferFrom(address from, address to, euint64 amount) external returns (euint64);
    function isOperator(address holder, address spender) external view returns (bool);
}

/// @title FHErminalGuardV4
/// @notice Enforced encrypted spend guard for an ERC-7984 confidential token.
///         The owner sets an encrypted per-tx cap and an encrypted daily
///         budget, then authorizes this contract as token operator
///         (setOperator). Every spend computes, entirely on ciphertext:
///           allowed  = (amount <= cap) AND (amount <= remainingToday)
///           transfer = FHE.select(allowed, amount, 0)
///           remainingToday -= transfer
///         and executes confidentialTransferFrom(owner, recipient, transfer).
///         Overspend or exhausted budget therefore transfers exactly 0 —
///         no revert, no verdict leaked on-chain. Cap, budget, amounts and
///         remaining budget are never plaintext.
/// @dev BSC testnet (chain 97) via ZamaBscConfig (@fhevm/solidity 0.14.9).
///      Honest boundary: enforcement covers spends routed through this
///      guard. The owner can always revoke the operator grant and spend
///      directly; the guard constrains agents/operators, not the owner's
///      own keys. Addresses and timing remain public.
contract FHErminalGuardV4 is ZamaBscConfig {
    IERC7984 public immutable token;

    mapping(address => euint64) private _cap;
    mapping(address => euint64) private _dailyBudget;
    mapping(address => euint64) private _remaining;
    mapping(address => uint64) public budgetDay;
    mapping(address => euint64) private _lastTransferred;
    mapping(address => mapping(address => uint64)) public agentUntil;
    mapping(address => mapping(address => bool)) public allowlisted;
    mapping(address => bool) public allowlistOptOut;

    event CapSet(address indexed owner);
    event DailyBudgetSet(address indexed owner);
    event AgentSet(address indexed owner, address indexed agent, uint64 until);
    event GuardedSpend(address indexed owner, address indexed recipient, address indexed spender);
    event AuditorViewGranted(address indexed owner, address indexed auditor);
    event AuditorViewRevoked(address indexed owner);
    event AllowlistSet(address indexed owner, address indexed recipient, bool allowed, bool enabled);

    constructor(address token_) {
        token = IERC7984(token_);
    }

    function setCap(externalEuint64 encryptedCap, bytes calldata inputProof) external {
        euint64 cap = FHE.fromExternal(encryptedCap, inputProof);
        _cap[msg.sender] = cap;
        FHE.allowThis(cap);
        FHE.allow(cap, msg.sender);
        emit CapSet(msg.sender);
    }

    /// @notice Set encrypted daily budget; remaining resets to it each UTC day.
    function setDailyBudget(externalEuint64 encryptedBudget, bytes calldata inputProof) external {
        euint64 budget = FHE.fromExternal(encryptedBudget, inputProof);
        _dailyBudget[msg.sender] = budget;
        FHE.allowThis(budget);
        FHE.allow(budget, msg.sender);
        _remaining[msg.sender] = FHE.add(budget, FHE.asEuint64(0));
        FHE.allowThis(_remaining[msg.sender]);
        FHE.allow(_remaining[msg.sender], msg.sender);
        budgetDay[msg.sender] = uint64(block.timestamp / 1 days);
        emit DailyBudgetSet(msg.sender);
    }

    /// @notice Authorize an agent to spend through the guard until `until`.
    ///         The agent is still bound by the encrypted cap + daily budget.
    function setAgent(address agent, uint64 until) external {
        require(agent != address(0), "zero agent");
        require(until == 0 || (until > block.timestamp && until <= block.timestamp + 30 days), "bad ttl");
        agentUntil[msg.sender][agent] = until;
        emit AgentSet(msg.sender, agent, until);
    }

    /// @notice Recipient allowlist. When enabled, spends to a recipient that
    ///         is not allowlisted transfer exactly 0 (select-to-zero, no
    ///         revert, verdict not leaked) — same mechanism as cap/budget.
    function setAllowlisted(address recipient, bool allowed) external {
        require(recipient != address(0), "zero recipient");
        allowlisted[msg.sender][recipient] = allowed;
        emit AllowlistSet(msg.sender, recipient, allowed, !allowlistOptOut[msg.sender]);
    }
    function setAllowlistOptOut(bool optOut) external {
        allowlistOptOut[msg.sender] = optOut;
        emit AllowlistSet(msg.sender, address(0), false, !optOut);
    }

    function spend(address recipient, externalEuint64 encryptedAmount, bytes calldata inputProof)
        external
        returns (euint64 transferred)
    {
        return _spend(msg.sender, recipient, encryptedAmount, inputProof);
    }

    /// @notice Agent path: spend from `owner` under the owner's encrypted
    ///         cap + daily budget. Input proof is bound to the agent caller.
    function spendFor(address owner, address recipient, externalEuint64 encryptedAmount, bytes calldata inputProof)
        external
        returns (euint64 transferred)
    {
        require(agentUntil[owner][msg.sender] >= block.timestamp, "agent not authorized");
        return _spend(owner, recipient, encryptedAmount, inputProof);
    }

    function _spend(address owner, address recipient, externalEuint64 encryptedAmount, bytes calldata inputProof)
        internal
        returns (euint64 transferred)
    {
        require(recipient != address(0), "zero recipient");
        require(FHE.isInitialized(_cap[owner]), "cap not set");
        require(FHE.isInitialized(_dailyBudget[owner]), "daily budget not set");
        require(token.isOperator(owner, address(this)), "guard is not token operator");

        uint64 today = uint64(block.timestamp / 1 days);
        euint64 remaining = _remaining[owner];
        if (budgetDay[owner] != today) {
            remaining = _dailyBudget[owner];
            budgetDay[owner] = today;
        }

        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        ebool allowed = FHE.and(FHE.le(amount, _cap[owner]), FHE.le(amount, remaining));
        bool recipientOk = allowlistOptOut[owner] || allowlisted[owner][recipient];
        allowed = FHE.and(allowed, FHE.asEbool(recipientOk));
        transferred = FHE.select(allowed, amount, FHE.asEuint64(0));

        euint64 newRemaining = FHE.sub(remaining, transferred);
        _remaining[owner] = newRemaining;
        _lastTransferred[owner] = transferred;
        FHE.allowThis(newRemaining);
        FHE.allow(newRemaining, owner);
        FHE.allowThis(transferred);
        FHE.allow(transferred, owner);
        FHE.allowTransient(transferred, address(token));

        token.confidentialTransferFrom(owner, recipient, transferred);
        emit GuardedSpend(owner, recipient, msg.sender);
    }

    /// @notice Selective disclosure: let an auditor user-decrypt the current
    ///         remaining budget and last transferred amount. No spend rights.
    function grantAuditorView(address auditor) external {
        if (FHE.isInitialized(_remaining[msg.sender])) FHE.allow(_remaining[msg.sender], auditor);
        if (FHE.isInitialized(_lastTransferred[msg.sender])) FHE.allow(_lastTransferred[msg.sender], auditor);
        if (FHE.isInitialized(_cap[msg.sender])) FHE.allow(_cap[msg.sender], auditor);
        emit AuditorViewGranted(msg.sender, auditor);
    }

    /// @notice Revoke auditor view going forward: rotate cap/remaining/
    ///         lastTransferred to fresh handles ACL-allowed only to owner
    ///         and this contract. Honest limit: handles already granted
    ///         remain decryptable as historical snapshots; new state is not.
    function revokeAuditorView() external {
        if (FHE.isInitialized(_remaining[msg.sender])) {
            _remaining[msg.sender] = FHE.add(_remaining[msg.sender], FHE.asEuint64(0));
            FHE.allowThis(_remaining[msg.sender]); FHE.allow(_remaining[msg.sender], msg.sender);
        }
        if (FHE.isInitialized(_dailyBudget[msg.sender])) {
            _dailyBudget[msg.sender] = FHE.add(_dailyBudget[msg.sender], FHE.asEuint64(0));
            FHE.allowThis(_dailyBudget[msg.sender]); FHE.allow(_dailyBudget[msg.sender], msg.sender);
        }
        if (FHE.isInitialized(_cap[msg.sender])) {
            _cap[msg.sender] = FHE.add(_cap[msg.sender], FHE.asEuint64(0));
            FHE.allowThis(_cap[msg.sender]); FHE.allow(_cap[msg.sender], msg.sender);
        }
        if (FHE.isInitialized(_lastTransferred[msg.sender])) {
            _lastTransferred[msg.sender] = FHE.add(_lastTransferred[msg.sender], FHE.asEuint64(0));
            FHE.allowThis(_lastTransferred[msg.sender]); FHE.allow(_lastTransferred[msg.sender], msg.sender);
        }
        emit AuditorViewRevoked(msg.sender);
    }

    function capOf(address owner) external view returns (euint64) { return _cap[owner]; }
    function dailyBudgetOf(address owner) external view returns (euint64) { return _dailyBudget[owner]; }
    function remainingOf(address owner) external view returns (euint64) { return _remaining[owner]; }
    function lastTransferredOf(address owner) external view returns (euint64) { return _lastTransferred[owner]; }
}
