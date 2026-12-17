// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title MockConfidentialToken
/// @notice Test-only confidential token. It mirrors the transfer semantics of OpenZeppelin's
///         ERC7984 v0.5.3, including the part Quittance depends on: a transfer larger than the
///         balance moves nothing and returns an encrypted zero. It never reverts on the amount,
///         because it cannot read it.
/// @dev Real deployments use the wrapper registry's cUSDC, not this contract.
contract MockConfidentialToken is ZamaBscConfig {
    mapping(address => euint64) private _balances;
    mapping(address => mapping(address => uint48)) private _operators;

    event TransferConfidential(address indexed from, address indexed to, euint64 amount);

    function mint(address to, uint64 amount) external {
        euint64 add = FHE.asEuint64(amount);
        FHE.allowThis(add);
        euint64 next = FHE.add(_balances[to], add);
        FHE.allowThis(next);
        FHE.allow(next, to);
        _balances[to] = next;
    }

    function confidentialBalanceOf(address account) external view returns (euint64) {
        return _balances[account];
    }

    function isOperator(address holder, address spender) public view returns (bool) {
        return _operators[holder][spender] > block.timestamp;
    }

    function setOperator(address operator, uint48 until) external {
        _operators[msg.sender][operator] = until;
    }

    function confidentialTransfer(address to, euint64 amount) public returns (euint64) {
        require(FHE.isAllowed(amount, msg.sender), "unauthorized use of amount");
        return _transfer(msg.sender, to, amount);
    }

    function confidentialTransferFrom(address from, address to, euint64 amount) public returns (euint64) {
        require(FHE.isAllowed(amount, msg.sender), "unauthorized use of amount");
        require(isOperator(from, msg.sender), "not an operator");
        euint64 transferred = _transfer(from, to, amount);
        FHE.allowTransient(transferred, msg.sender);
        return transferred;
    }

    function _transfer(address from, address to, euint64 amount) internal returns (euint64 transferred) {
        euint64 fromBalance = _balances[from];
        ebool enough = FHE.ge(fromBalance, amount);

        euint64 newFromBalance = FHE.select(enough, FHE.sub(fromBalance, amount), fromBalance);
        FHE.allowThis(newFromBalance);
        FHE.allow(newFromBalance, from);
        _balances[from] = newFromBalance;

        transferred = FHE.select(enough, amount, FHE.asEuint64(0));
        FHE.allowThis(transferred);
        FHE.allow(transferred, from);
        FHE.allow(transferred, to);

        euint64 newToBalance = FHE.add(_balances[to], transferred);
        FHE.allowThis(newToBalance);
        FHE.allow(newToBalance, to);
        _balances[to] = newToBalance;

        emit TransferConfidential(from, to, transferred);
    }
}
