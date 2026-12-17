// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";

/// @title IERC7984Like
/// @notice The part of the ERC-7984 confidential token interface Quittance uses.
/// @dev Mirrors OpenZeppelin confidential contracts v0.5.3. A confidential transfer never
///      reverts on an insufficient balance: it moves what it can and returns the amount it
///      actually moved, as a ciphertext. Quittance settles against that returned value, so its
///      books stay correct even when the payer is short.
interface IERC7984Like {
    function confidentialBalanceOf(address account) external view returns (euint64);

    function isOperator(address holder, address spender) external view returns (bool);

    function setOperator(address operator, uint48 until) external;

    function confidentialTransfer(address to, externalEuint64 encryptedAmount, bytes calldata inputProof)
        external
        returns (euint64);

    function confidentialTransfer(address to, euint64 amount) external returns (euint64);

    function confidentialTransferFrom(address from, address to, externalEuint64 encryptedAmount, bytes calldata inputProof)
        external
        returns (euint64);

    function confidentialTransferFrom(address from, address to, euint64 amount) external returns (euint64);
}
