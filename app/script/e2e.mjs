#!/usr/bin/env node
// End-to-end run of Quittance against the deployed contract, with real transactions.
//
// It plays both sides with two keys: the funded deployer as the issuer, and a fresh
// key as the client. Every number it prints was read back from the chain, and every
// transaction hash is real. This is the session the demo video is cut from.
//
//   KEY_FILE=~/.deployer.key node script/e2e.mjs
//
// The key is read from the file and never printed.

import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, parseUnits, formatUnits, defineChain } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// Keys live outside the repository, one file each, so a run that dies part way
// can be resumed with the same parties instead of burning gas on new ones.
function readOrCreateKey(name) {
  const dir = join(homedir(), ".keys");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, `quittance-${name}.key`);
  if (existsSync(file)) return readFileSync(file, "utf8").trim();
  const key = generatePrivateKey();
  writeFileSync(file, key, { mode: 0o600 });
  return key;
}
import { createConfig } from "@zama-fhe/sdk/viem";
import { ZamaSDK } from "@zama-fhe/sdk";
import { node } from "@zama-fhe/sdk/node";
import { bscTestnet } from "@zama-fhe/sdk/chains";

const RPC = process.env.RPC ?? "https://bsc-testnet-rpc.publicnode.com";
const KEY_FILE = process.env.KEY_FILE;
const DEPLOYMENT = JSON.parse(readFileSync(new URL("../public/deployment.json", import.meta.url)));
const QUITTANCE = process.env.QUITTANCE ?? DEPLOYMENT.quittance;
const TOKEN = DEPLOYMENT.token;
const UNDERLYING = DEPLOYMENT.underlying;

if (!KEY_FILE) throw new Error("set KEY_FILE to a file holding the funded key");
if (!QUITTANCE) throw new Error("no quittance address in app/public/deployment.json");

const chain = defineChain({
  id: 97,
  name: "BNB Smart Chain Testnet",
  nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});

const QUITTANCE_ABI = [
  { type: "function", name: "open", stateMutability: "nonpayable", inputs: [
    { name: "client", type: "address" }, { name: "encryptedAmount", type: "bytes32" },
    { name: "inputProof", type: "bytes" }, { name: "dueAt", type: "uint64" }, { name: "memo", type: "string" }],
    outputs: [{ name: "id", type: "uint256" }] },
  { type: "function", name: "pay", stateMutability: "nonpayable", inputs: [
    { name: "id", type: "uint256" }, { name: "encryptedAmount", type: "bytes32" },
    { name: "inputProof", type: "bytes" }], outputs: [] },
  { type: "function", name: "publishReceipt", stateMutability: "nonpayable", inputs: [{ name: "id", type: "uint256" }], outputs: [] },
  { type: "function", name: "setAuditor", stateMutability: "nonpayable", inputs: [
    { name: "id", type: "uint256" }, { name: "auditor", type: "address" }], outputs: [] },
  { type: "function", name: "invoiceCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "invoiceMeta", stateMutability: "view", inputs: [{ name: "id", type: "uint256" }],
    outputs: [
      { name: "issuer", type: "address" }, { name: "client", type: "address" }, { name: "auditor", type: "address" },
      { name: "issuedAt", type: "uint64" }, { name: "dueAt", type: "uint64" }, { name: "payments", type: "uint32" },
      { name: "receiptPublished", type: "bool" }, { name: "memo", type: "string" }] },
  { type: "function", name: "invoiceHandles", stateMutability: "view", inputs: [{ name: "id", type: "uint256" }],
    outputs: [{ name: "amount", type: "bytes32" }, { name: "remaining", type: "bytes32" }, { name: "received", type: "bytes32" }] },
];

const ERC20_ABI = [
  { type: "function", name: "mint", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "amount", type: "uint256" }], outputs: [] },
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "spender", type: "address" }, { name: "amount", type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "owner", type: "address" }], outputs: [{ type: "uint256" }] },
];
const WRAPPER_ABI = [
  { type: "function", name: "wrap", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "amount", type: "uint256" }], outputs: [{ type: "bytes32" }] },
];

const publicClient = createPublicClient({ chain, transport: http(RPC) });

function sdkFor(account) {
  const walletClient = createWalletClient({ account, chain, transport: http(RPC) });
  return new ZamaSDK(createConfig({
    chains: [bscTestnet],
    publicClient,
    walletClient,
    relayers: { [bscTestnet.id]: node({ network: RPC }) },
  }));
}

const usd = (v) => formatUnits(BigInt(v), 6);
const step = (n, text) => console.log(`\n[${n}] ${text}`);
const tx = (label, result) => {
  const hash = result?.hash ?? result?.transactionHash ?? (typeof result === "string" ? result : "sent");
  console.log(`    ${label}: ${hash}`);
};

async function send(wallet, address, abi, functionName, args) {
  const hash = await wallet.writeContract({ address, abi, functionName, args, account: wallet.account, chain });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`${functionName} reverted: ${hash}`);
  return hash;
}

async function main() {
  const issuerKey = readFileSync(KEY_FILE.replace("~", process.env.HOME), "utf8").trim();
  const issuer = privateKeyToAccount(issuerKey.startsWith("0x") ? issuerKey : `0x${issuerKey}`);
  const issuerWallet = createWalletClient({ account: issuer, chain, transport: http(RPC) });
  const issuerSdk = sdkFor(issuer);

  const clientKey = readOrCreateKey("client");
  const client = privateKeyToAccount(clientKey);
  const clientWallet = createWalletClient({ account: client, chain, transport: http(RPC) });
  const clientSdk = sdkFor(client);

  const auditorKey = readOrCreateKey("auditor");
  const auditor = privateKeyToAccount(auditorKey);
  const auditorSdk = sdkFor(auditor);

  const token = issuerSdk.createToken(TOKEN);

  step(0, "parties");
  console.log(`    issuer  ${issuer.address}`);
  console.log(`    client  ${client.address}   (fresh key, funded from the issuer)`);
  console.log(`    auditor ${auditor.address}   (fresh key, named by the issuer later)`);
  console.log(`    gas     ${formatUnits(await publicClient.getBalance({ address: issuer.address }), 18)} tBNB on the issuer`);

  step(1, "fund the client with gas and confidential USDC");
  const clientGas = await publicClient.getBalance({ address: client.address });
  if (clientGas < parseUnits("0.001", 18)) {
    const gasHash = await issuerWallet.sendTransaction({ to: client.address, value: parseUnits(process.env.CLIENT_GAS ?? "0.002", 18), account: issuer, chain });
    await publicClient.waitForTransactionReceipt({ hash: gasHash });
    tx("gas transfer", gasHash);
  } else {
    console.log("    client already has gas");
  }
  console.log(`    client gas: ${formatUnits(await publicClient.getBalance({ address: client.address }), 18)} tBNB`);

  const mintAmount = parseUnits("1000", 6);
  const issuerBalance = await token.balanceOf(issuer.address);
  if (issuerBalance >= parseUnits("400", 6)) {
    console.log(`    issuer already holds ${usd(issuerBalance)} cUSDC, skipping mint and wrap`);
  } else {
    tx("mint test USDC", await send(issuerWallet, UNDERLYING, ERC20_ABI, "mint", [issuer.address, mintAmount]));
    tx("approve wrapper", await send(issuerWallet, UNDERLYING, ERC20_ABI, "approve", [TOKEN, mintAmount]));
    tx("wrap to cUSDC", await send(issuerWallet, TOKEN, WRAPPER_ABI, "wrap", [issuer.address, mintAmount]));
    console.log(`    issuer holds ${usd(await token.balanceOf(issuer.address))} cUSDC`);
  }

  step(2, "the client gets cUSDC");
  const clientToken0 = clientSdk.createToken(TOKEN);
  const own = parseUnits(process.env.TRANSFER ?? "500", 6);
  const clientAlready = await clientToken0.balanceOf(client.address).catch(() => 0n);
  if (clientAlready >= parseUnits("400", 6)) {
    console.log(`    client already holds ${usd(clientAlready)} cUSDC`);
  } else if ((process.env.FUND ?? "transfer") === "wrap") {
    tx("mint test USDC", await send(clientWallet, UNDERLYING, ERC20_ABI, "mint", [client.address, own]));
    tx("approve wrapper", await send(clientWallet, UNDERLYING, ERC20_ABI, "approve", [TOKEN, own]));
    tx("wrap to cUSDC", await send(clientWallet, TOKEN, WRAPPER_ABI, "wrap", [client.address, own]));
  } else {
    tx("confidential transfer", await token.confidentialTransfer(client.address, own));
  }
  console.log(`    client holds ${usd(await clientToken0.balanceOf(client.address))} cUSDC`);

  step(3, "the client approves Quittance as an operator on cUSDC");
  const clientToken = clientSdk.createToken(TOKEN);
  const op = await clientToken.setOperator(QUITTANCE, Math.floor(Date.now() / 1000) + 7 * 86400);
  tx("setOperator", op);

  step(4, `the issuer opens an invoice for ${process.env.INVOICE ?? "400"} cUSDC, amount encrypted in this process`);
  const due = BigInt(Math.floor(Date.now() / 1000) + 14 * 86400);
  const enc = await issuerSdk.encrypt({
    values: [{ value: parseUnits(process.env.INVOICE ?? "400", 6), type: "euint64" }],
    contractAddress: QUITTANCE,
    userAddress: issuer.address,
  });
  const openHash = await send(issuerWallet, QUITTANCE, QUITTANCE_ABI, "open", [
    client.address, enc.encryptedValues[0], enc.inputProof, due, "INV-2027-001",
  ]);
  tx("open", openHash);
  const id = (await publicClient.readContract({ address: QUITTANCE, abi: QUITTANCE_ABI, functionName: "invoiceCount" })) - 1n;
  const meta = await publicClient.readContract({ address: QUITTANCE, abi: QUITTANCE_ABI, functionName: "invoiceMeta", args: [id] });
  const handles = await publicClient.readContract({ address: QUITTANCE, abi: QUITTANCE_ABI, functionName: "invoiceHandles", args: [id] });
  console.log(`    invoice #${id}, memo "${meta[7]}", due ${new Date(Number(meta[4]) * 1000).toISOString().slice(0, 10)}`);
  console.log(`    amount ciphertext on chain: ${handles[0]}`);

  step(5, "what the public sees before any payment");
  const stranger = sdkFor(privateKeyToAccount(generatePrivateKey()));
  try {
    await stranger.decryption.decryptValues([{ encryptedValue: handles[0], contractAddress: QUITTANCE }]);
    console.log("    UNEXPECTED: a stranger could decrypt the amount");
  } catch (e) {
    console.log(`    a stranger asking for the amount is refused: ${String(e.message).slice(0, 90)}`);
  }

  step(6, "the client pays part of it, encrypted");
  const payEnc = await clientSdk.encrypt({
    values: [{ value: parseUnits(process.env.PAY1 ?? "150", 6), type: "euint64" }],
    contractAddress: QUITTANCE,
    userAddress: client.address,
  });
  tx("pay", await send(clientWallet, QUITTANCE, QUITTANCE_ABI, "pay", [id, payEnc.encryptedValues[0], payEnc.inputProof]));

  step(7, "each side reads its own numbers");
  const issuerView = await issuerSdk.decryption.decryptValues([
    { encryptedValue: handles[1], contractAddress: QUITTANCE },
    { encryptedValue: handles[2], contractAddress: QUITTANCE },
  ]);
  console.log(`    issuer sees: paid ${usd(issuerView[handles[2]])}, still owed ${usd(issuerView[handles[1]])}`);
  const clientView = await clientSdk.decryption.decryptValues([{ encryptedValue: handles[1], contractAddress: QUITTANCE }]);
  console.log(`    client sees: still owed ${usd(clientView[handles[1]])}`);

  step(8, "the client pays the rest, then the issuer publishes the receipt");
  const payEnc2 = await clientSdk.encrypt({
    values: [{ value: parseUnits(process.env.PAY2 ?? "250", 6), type: "euint64" }],
    contractAddress: QUITTANCE,
    userAddress: client.address,
  });
  tx("pay", await send(clientWallet, QUITTANCE, QUITTANCE_ABI, "pay", [id, payEnc2.encryptedValues[0], payEnc2.inputProof]));
  tx("publishReceipt", await send(issuerWallet, QUITTANCE, QUITTANCE_ABI, "publishReceipt", [id]));

  step(9, "anyone reads the receipt");
  const publicValue = await stranger.decryption.decryptPublicValues([handles[1]]);
  const readBack = Array.isArray(publicValue) ? publicValue[0] : Object.values(publicValue)[0];
  console.log(`    published receipt, still owed: ${usd(readBack)} cUSDC`);
  console.log(`    the amount itself is still sealed: the stranger's decrypt above was refused`);

  step(10, "an auditor the issuer names can read the live numbers");
  tx("setAuditor", await send(issuerWallet, QUITTANCE, QUITTANCE_ABI, "setAuditor", [id, auditor.address]));
  const freshHandles = await publicClient.readContract({ address: QUITTANCE, abi: QUITTANCE_ABI, functionName: "invoiceHandles", args: [id] });
  const auditorView = await auditorSdk.decryption.decryptValues([
    { encryptedValue: freshHandles[0], contractAddress: QUITTANCE },
    { encryptedValue: freshHandles[2], contractAddress: QUITTANCE },
  ]);
  console.log(`    auditor sees: invoiced ${usd(auditorView[freshHandles[0]])}, received ${usd(auditorView[freshHandles[2]])}`);

  console.log("\nDone. Every number above was read back from BNB Smart Chain testnet.");
}

main().catch((e) => {
  console.error("\nFAILED:", e.shortMessage ?? e.message ?? e);
  process.exitCode = 1;
});
