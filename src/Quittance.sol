// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984Like} from "./interfaces/IERC7984Like.sol";

/// @title Quittance
/// @notice Invoices billed in a confidential stablecoin, settled on chain without publishing a
///         single amount, and a receipt that can be published without them.
/// @dev The invoice never learns a number. A payment arrives encrypted, the contract takes the
///      smaller of the offer and what is still owed, asks the token to move that, and books
///      exactly what the token says it moved. All three of those numbers stay ciphertexts.
contract Quittance is ZamaBscConfig {
    error NotIssuer();
    error NotClient();
    error NotAuditor();
    error ZeroAddress();
    error EmptyMemo();

    struct Invoice {
        address issuer;
        address client;
        address auditor;
        uint64 issuedAt;
        uint64 dueAt;
        uint32 payments;
        bool receiptPublished;
        euint64 amount;
        euint64 remaining;
        euint64 received;
        string memo;
    }

    /// @notice The confidential token every invoice is billed in (cUSDC on BSC testnet).
    IERC7984Like public immutable token;

    Invoice[] private _invoices;

    event InvoiceOpened(uint256 indexed id, address indexed issuer, address indexed client, string memo, uint64 dueAt);
    event PaymentSettled(uint256 indexed id, address indexed client, address indexed issuer, uint32 payments);
    event ReceiptPublished(uint256 indexed id);
    event AuditorSet(uint256 indexed id, address indexed auditor);

    constructor(address token_) {
        if (token_ == address(0)) revert ZeroAddress();
        token = IERC7984Like(token_);
    }

    // ---------------------------------------------------------------------
    // Issuer side
    // ---------------------------------------------------------------------

    /// @notice Open an invoice. Only the amount is secret; the parties, the memo and the
    ///         due date are public, which is what makes the receipt checkable.
    function open(
        address client,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof,
        uint64 dueAt,
        string calldata memo
    ) external returns (uint256 id) {
        if (client == address(0)) revert ZeroAddress();
        if (bytes(memo).length == 0) revert EmptyMemo();

        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        euint64 nothing = FHE.asEuint64(0);

        FHE.allowThis(amount);
        FHE.allow(amount, msg.sender);
        FHE.allow(amount, client);
        FHE.allowThis(nothing);
        // A fresh invoice has received nothing, and both parties are entitled to read that
        // zero. Without these grants the first "reveal my numbers" fails on a new invoice.
        FHE.allow(nothing, msg.sender);
        FHE.allow(nothing, client);

        id = _invoices.length;
        Invoice storage inv = _invoices.push();
        inv.issuer = msg.sender;
        inv.client = client;
        inv.issuedAt = uint64(block.timestamp);
        inv.dueAt = dueAt;
        inv.amount = amount;
        inv.remaining = amount;
        inv.received = nothing;
        inv.memo = memo;

        emit InvoiceOpened(id, msg.sender, client, memo, dueAt);
    }

    /// @notice Publish the receipt: makes what is still owed publicly decryptable. On a paid
    ///         invoice that reads zero, which proves settlement and reveals no amount.
    function publishReceipt(uint256 id) external {
        Invoice storage inv = _invoices[id];
        if (msg.sender != inv.issuer) revert NotIssuer();
        FHE.makePubliclyDecryptable(inv.remaining);
        inv.receiptPublished = true;
        emit ReceiptPublished(id);
    }

    /// @notice Let an accountant or a lender read this invoice. Every later payment re-grants
    ///         the new ciphertexts, so the auditor keeps seeing the live numbers.
    function setAuditor(uint256 id, address auditor) external {
        Invoice storage inv = _invoices[id];
        if (msg.sender != inv.issuer) revert NotIssuer();
        inv.auditor = auditor;
        if (auditor != address(0)) {
            FHE.allow(inv.amount, auditor);
            FHE.allow(inv.remaining, auditor);
            FHE.allow(inv.received, auditor);
        }
        emit AuditorSet(id, auditor);
    }

    // ---------------------------------------------------------------------
    // Client side
    // ---------------------------------------------------------------------

    /// @notice Pay an invoice with an encrypted amount. The client approves this contract as an
    ///         operator on the token once; after that one call does everything.
    /// @dev Nothing here can revert on the amount: the token moves what the payer actually has,
    ///      and returns that amount as a ciphertext, which is what the books are updated with.
    function pay(uint256 id, externalEuint64 encryptedAmount, bytes calldata inputProof) external {
        Invoice storage inv = _invoices[id];
        if (msg.sender != inv.client) revert NotClient();

        euint64 offered = FHE.fromExternal(encryptedAmount, inputProof);
        euint64 applied = FHE.min(offered, inv.remaining);
        FHE.allowThis(applied);
        // The token has to compute with this handle to move it, and only for this transaction.
        FHE.allowTransient(applied, address(token));

        // The token moves at most `applied`, and tells us, in ciphertext, what it moved.
        euint64 moved = token.confidentialTransferFrom(inv.client, inv.issuer, applied);

        inv.remaining = FHE.sub(inv.remaining, moved);
        inv.received = FHE.add(inv.received, moved);
        inv.payments += 1;

        FHE.allowThis(inv.remaining);
        FHE.allowThis(inv.received);
        FHE.allow(inv.remaining, inv.issuer);
        FHE.allow(inv.remaining, inv.client);
        FHE.allow(inv.received, inv.issuer);
        FHE.allow(inv.received, inv.client);
        if (inv.auditor != address(0)) {
            FHE.allow(inv.remaining, inv.auditor);
            FHE.allow(inv.received, inv.auditor);
        }

        emit PaymentSettled(id, inv.client, inv.issuer, inv.payments);
    }

    // ---------------------------------------------------------------------
    // Reads
    // ---------------------------------------------------------------------

    function invoiceCount() external view returns (uint256) {
        return _invoices.length;
    }

    /// @notice The public half of an invoice. Safe to show to anyone.
    function invoiceMeta(uint256 id)
        external
        view
        returns (
            address issuer,
            address client,
            address auditor,
            uint64 issuedAt,
            uint64 dueAt,
            uint32 payments,
            bool receiptPublished,
            string memory memo
        )
    {
        Invoice storage inv = _invoices[id];
        return (
            inv.issuer,
            inv.client,
            inv.auditor,
            inv.issuedAt,
            inv.dueAt,
            inv.payments,
            inv.receiptPublished,
            inv.memo
        );
    }

    /// @notice Handles for the secret half. Holding a handle is not permission to read it: the
    ///         ACL decides, and only the issuer, the client and a named auditor are on it.
    function invoiceHandles(uint256 id) external view returns (euint64 amount, euint64 remaining, euint64 received) {
        Invoice storage inv = _invoices[id];
        return (inv.amount, inv.remaining, inv.received);
    }

    /// @notice The invoice's own view of what is left, for a caller that already has the right.
    function remainingOf(uint256 id) external view returns (euint64) {
        return _invoices[id].remaining;
    }
}
