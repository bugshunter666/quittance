// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {euint64, externalEuint64} from "encrypted-types/EncryptedTypes.sol";
import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {Quittance} from "../src/Quittance.sol";
import {MockConfidentialToken} from "./mocks/MockConfidentialToken.sol";

contract QuittanceTest is TestFhevm {
    Quittance internal q;
    MockConfidentialToken internal token;

    address internal issuer;
    address internal client;
    address internal auditor;
    address internal stranger;

    uint64 internal constant DUE = 1_500e6; // 1,500 cUSDC, six decimals
    uint64 internal constant BALANCE = 5_000e6;

    function setUp() public override {
        super.setUp();
        issuer = vm.createWallet("issuer").addr;
        client = vm.createWallet("client").addr;
        auditor = vm.createWallet("auditor").addr;
        stranger = vm.createWallet("stranger").addr;

        token = new MockConfidentialToken();
        q = new Quittance(address(token));

        token.mint(client, BALANCE);
        vm.prank(client);
        token.setOperator(address(q), type(uint48).max);
    }

    function _open(uint64 amount) internal returns (uint256 id) {
        (externalEuint64 enc, bytes memory proof) = encryptUint64(amount, address(q), issuer);
        vm.prank(issuer);
        id = q.open(client, enc, proof, uint64(block.timestamp + 30 days), "INV-001");
    }

    function _pay(uint256 id, uint64 amount) internal {
        (externalEuint64 enc, bytes memory proof) = encryptUint64(amount, address(q), client);
        vm.prank(client);
        q.pay(id, enc, proof);
    }

    function _remaining(uint256 id, string memory who) internal returns (uint64) {
        return decrypt(q.remainingOf(id), address(q), who);
    }

    function _issuerBalance(string memory who) internal returns (uint64) {
        return decrypt(token.confidentialBalanceOf(issuer), address(token), who);
    }

    // ------------------------------------------------------------------
    // Opening
    // ------------------------------------------------------------------

    function test_open_issuerAndClientCanReadTheAmount() public {
        uint256 id = _open(DUE);
        (euint64 amount,,) = q.invoiceHandles(id);
        assertEq(decrypt(amount, address(q), "issuer"), DUE);
        assertEq(decrypt(amount, address(q), "client"), DUE);
    }

    function test_open_bothPartiesCanReadTheZeroReceivedBeforeAnyPayment() public {
        uint256 id = _open(DUE);
        (,, euint64 received) = q.invoiceHandles(id);
        assertEq(decrypt(received, address(q), "issuer"), 0);
        assertEq(decrypt(received, address(q), "client"), 0);
    }

    function test_open_strangerCannotReadTheAmount() public {
        uint256 id = _open(DUE);
        (euint64 amount,,) = q.invoiceHandles(id);
        vm.expectRevert();
        this.decryptAs(amount, "stranger");
    }

    function decryptAs(euint64 handle, string memory who) external {
        decrypt(handle, address(q), who);
    }

    function test_open_rejectsEmptyMemo() public {
        (externalEuint64 enc, bytes memory proof) = encryptUint64(DUE, address(q), issuer);
        vm.prank(issuer);
        vm.expectRevert(Quittance.EmptyMemo.selector);
        q.open(client, enc, proof, uint64(block.timestamp + 30 days), "");
    }

    function test_open_metaIsPublic() public {
        uint256 id = _open(DUE);
        (address i, address c, address a, uint64 issuedAt,, uint32 payments, bool published, string memory memo) =
            q.invoiceMeta(id);
        assertEq(i, issuer);
        assertEq(c, client);
        assertEq(a, address(0));
        assertEq(issuedAt, block.timestamp);
        assertEq(payments, 0);
        assertFalse(published);
        assertEq(memo, "INV-001");
    }

    // ------------------------------------------------------------------
    // Paying
    // ------------------------------------------------------------------

    function test_pay_exactAmountSettlesAndMovesMoney() public {
        uint256 id = _open(DUE);
        _pay(id, DUE);

        assertEq(_remaining(id, "issuer"), 0);
        assertEq(_remaining(id, "client"), 0);
        assertEq(_issuerBalance("issuer"), DUE);

        (,, euint64 received) = q.invoiceHandles(id);
        assertEq(decrypt(received, address(q), "issuer"), DUE);
    }

    function test_pay_overpaymentOnlyTakesWhatIsOwed() public {
        uint256 id = _open(DUE);
        _pay(id, 2 * DUE); // offers 3,000 against a 1,500 invoice

        assertEq(_issuerBalance("issuer"), DUE, "issuer gets the invoice, not the offer");
        assertEq(decrypt(token.confidentialBalanceOf(client), address(token), "client"), BALANCE - DUE);
        assertEq(_remaining(id, "client"), 0);
    }

    function test_pay_partialPaymentsAccumulate() public {
        uint256 id = _open(DUE);
        _pay(id, 500e6);
        assertEq(_remaining(id, "issuer"), DUE - 500e6);
        assertEq(_issuerBalance("issuer"), 500e6);

        _pay(id, 1_000e6);
        assertEq(_remaining(id, "issuer"), 0);
        assertEq(_issuerBalance("issuer"), DUE);

        (,,,,, uint32 payments,,) = q.invoiceMeta(id);
        assertEq(payments, 2);
    }

    function test_pay_shortClientMovesNothingAndBooksNothing() public {
        token.mint(stranger, 100e6); // 100 only
        vm.prank(stranger);
        token.setOperator(address(q), type(uint48).max);

        (externalEuint64 enc, bytes memory proof) = encryptUint64(DUE, address(q), issuer);
        vm.prank(issuer);
        uint256 id = q.open(stranger, enc, proof, uint64(block.timestamp + 30 days), "INV-SHORT");

        (externalEuint64 enc2, bytes memory proof2) = encryptUint64(DUE, address(q), stranger);
        vm.prank(stranger);
        q.pay(id, enc2, proof2);

        assertEq(_issuerBalance("issuer"), 0, "nothing moved");
        assertEq(_remaining(id, "issuer"), DUE, "and the invoice still expects the full amount");
    }

    function test_pay_onlyTheClientCanPay() public {
        uint256 id = _open(DUE);
        (externalEuint64 enc, bytes memory proof) = encryptUint64(DUE, address(q), issuer);
        vm.prank(issuer);
        vm.expectRevert(Quittance.NotClient.selector);
        q.pay(id, enc, proof);
    }

    function test_pay_withoutOperatorApprovalReverts() public {
        uint256 id = _open(DUE);
        vm.prank(client);
        token.setOperator(address(q), 0); // revoked

        (externalEuint64 enc, bytes memory proof) = encryptUint64(DUE, address(q), client);
        vm.prank(client);
        vm.expectRevert(bytes("not an operator"));
        q.pay(id, enc, proof);
    }

    // ------------------------------------------------------------------
    // Receipt and disclosure
    // ------------------------------------------------------------------

    function test_receipt_publishedRemainingIsPubliclyZero() public {
        uint256 id = _open(DUE);
        _pay(id, DUE);

        vm.prank(issuer);
        q.publishReceipt(id);

        assertEq(decryptPublic(q.remainingOf(id)), 0);

        (,,,,,, bool published,) = q.invoiceMeta(id);
        assertTrue(published);
    }

    function test_receipt_onlyIssuerCanPublish() public {
        uint256 id = _open(DUE);
        vm.prank(stranger);
        vm.expectRevert(Quittance.NotIssuer.selector);
        q.publishReceipt(id);
    }

    function test_auditorSeesLiveNumbersAcrossPayments() public {
        uint256 id = _open(DUE);
        vm.prank(issuer);
        q.setAuditor(id, auditor);

        _pay(id, 500e6);
        assertEq(_remaining(id, "auditor"), DUE - 500e6, "auditor reads the new ciphertext");

        _pay(id, 1_000e6);
        assertEq(_remaining(id, "auditor"), 0);

        (,, euint64 received) = q.invoiceHandles(id);
        assertEq(decrypt(received, address(q), "auditor"), DUE);
    }

    function test_auditor_removedAuditorCannotReadNewCiphertexts() public {
        uint256 id = _open(DUE);
        vm.prank(issuer);
        q.setAuditor(id, auditor);
        vm.prank(issuer);
        q.setAuditor(id, address(0));

        // A partial payment, so the new ciphertext is not the canonical handle for zero
        // (zero is a shared handle, and the auditor was allowed on one earlier).
        _pay(id, 500e6);

        euint64 live = q.remainingOf(id);
        vm.expectRevert();
        this.decryptAs(live, "auditor");
    }

    function test_pay_shortClientMovesNothingEvenWhenTheOfferIsSmallerThanTheInvoice() public {
        token.mint(stranger, 500e6);
        vm.prank(stranger);
        token.setOperator(address(q), type(uint48).max);

        (externalEuint64 enc, bytes memory proof) = encryptUint64(DUE, address(q), issuer);
        vm.prank(issuer);
        uint256 id = q.open(stranger, enc, proof, uint64(block.timestamp + 30 days), "INV-PART");

        // Offers 800 against a 1,500 invoice but holds only 500: the token moves nothing,
        // because a confidential transfer is all or nothing, and the invoice books nothing.
        (externalEuint64 enc2, bytes memory proof2) = encryptUint64(800e6, address(q), stranger);
        vm.prank(stranger);
        q.pay(id, enc2, proof2);

        assertEq(_issuerBalance("issuer"), 0, "nothing moved");
        assertEq(_remaining(id, "issuer"), DUE, "and nothing was booked");

        // Offering what it actually holds does settle, for that amount.
        (externalEuint64 enc3, bytes memory proof3) = encryptUint64(500e6, address(q), stranger);
        vm.prank(stranger);
        q.pay(id, enc3, proof3);

        assertEq(_issuerBalance("issuer"), 500e6);
        assertEq(_remaining(id, "issuer"), DUE - 500e6);
    }
}
