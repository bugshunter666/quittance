// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {Quittance} from "../src/Quittance.sol";

/// @notice Deploys Quittance against a confidential token.
/// @dev    Defaults to cUSDCMock on BNB Smart Chain testnet (chain 97). The key comes from the
///         command line (`--private-key`), never from the repository.
///         forge script script/Deploy.s.sol --rpc-url bsc_testnet --broadcast
contract Deploy is Script {
    /// @dev Wrapper registry entry for the testnet confidential USDC mock.
    address internal constant CUSDC_BSC_TESTNET = 0xbD875FBC6048461f703691793049Da082CeF9e78;

    function run() external returns (Quittance quittance) {
        address token = vm.envOr("QUITTANCE_TOKEN", CUSDC_BSC_TESTNET);
        vm.startBroadcast();
        quittance = new Quittance(token);
        vm.stopBroadcast();
        console.log("Quittance:", address(quittance));
        console.log("Token:    ", token);
        console.log("Chain id: ", block.chainid);
    }
}
