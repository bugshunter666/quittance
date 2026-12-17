#!/usr/bin/env node
// Read one existing invoice back from chain, as each party and as the public.
//
//   INVOICE_ID=1 KEY_FILE=~/.keys/deployer.key node script/verify.mjs
//
// It only reads, except for the one transaction that names an auditor.

import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, formatUnits, defineChain } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { createConfig } from "@zama-fhe/sdk/viem";
import { ZamaSDK } from "@zama-fhe/sdk";
import { node } from "@zama-fhe/sdk/node";
import { bscTestnet } from "@zama-fhe/sdk/chains";
import { homedir } from "node:os";
import { join } from "node:path";

const RPC = process.env.RPC ?? "https://bsc-testnet-rpc.publicnode.com";
const KEY_FILE = process.env.KEY_FILE ?? join(homedir(), ".keys/deployer.key");
const DEPLOYMENT = JSON.parse(readFileSync(new URL("../public/deployment.json", import.meta.url)));
const QUITTANCE = DEPLOYMENT.quittance;
const TOKEN = DEPLOYMENT.token;

const chain = defineChain({
  id: 97,
  name: "BNB Smart Chain Testnet",
  nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});

const ABI = [
  { type: "function", name: "invoiceCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "invoiceMeta", stateMutability: "view", inputs: [{ name: "id", type: "uint256" }],
    outputs: [
      { name: "issuer", type: "address" }, { name: "client", type: "address" }, { name: "auditor", type: "address" },
      { name: "issuedAt", type: "uint64" }, { name: "dueAt", type: "uint64" }, { name: "payments", type: "uint32" },
      { name: "receiptPublished", type: "bool" }, { name: "memo", type: "string" }] },
  { type: "function", name: "invoiceHandles", stateMutability: "view", inputs: [{ name: "id", type: "uint256" }],
    outputs: [{ name: "amount", type: "bytes32" }, { name: "remaining", type: "bytes32" }, { name: "received", type: "bytes32" }] },
  { type: "function", name: "setAuditor", stateMutability: "nonpayable", inputs: [
    { name: "id", type: "uint256" }, { name: "auditor", type: "address" }], outputs: [] },
];

const publicClient = createPublicClient({ chain, transport: http(RPC) });
const usd = (v) => formatUnits(BigInt(v), 6);

function sdkFor(key) {
  const account = privateKeyToAccount(key);
  const walletClient = createWalletClient({ account, chain, transport: http(RPC) });
  return {
    account,
    walletClient,
    sdk: new ZamaSDK(createConfig({
      chains: [bscTestnet],
      publicClient,
      walletClient,
      relayers: { [bscTestnet.id]: node({ network: RPC }) },
    })),
  };
}

const readKey = (name) => readFileSync(join(homedir(), ".keys", name), "utf8").trim();

async function main() {
  const issuer = sdkFor(readFileSync(KEY_FILE.replace("~", homedir()), "utf8").trim());
  const client = sdkFor(readKey("quittance-client.key"));
  const auditor = sdkFor(readKey("quittance-auditor.key"));

  const count = await publicClient.readContract({ address: QUITTANCE, abi: ABI, functionName: "invoiceCount" });
  const id = process.env.INVOICE_ID ? BigInt(process.env.INVOICE_ID) : count - 1n;
  const meta = await publicClient.readContract({ address: QUITTANCE, abi: ABI, functionName: "invoiceMeta", args: [id] });
  const handles = await publicClient.readContract({ address: QUITTANCE, abi: ABI, functionName: "invoiceHandles", args: [id] });

  console.log(`invoice #${id} on ${QUITTANCE}`);
  console.log(`  memo ${meta[7]}, due ${new Date(Number(meta[4]) * 1000).toISOString().slice(0, 10)}, payments ${meta[5]}, receipt published ${meta[6]}`);
  console.log(`  issuer ${meta[0]}`);
  console.log(`  client ${meta[1]}`);
  console.log(`  amount ciphertext ${handles[0]}`);

  const issuerView = await issuer.sdk.decryption.decryptValues([
    { encryptedValue: handles[0], contractAddress: QUITTANCE },
    { encryptedValue: handles[1], contractAddress: QUITTANCE },
    { encryptedValue: handles[2], contractAddress: QUITTANCE },
  ]);
  console.log(`  issuer reads: invoiced ${usd(issuerView[handles[0]])}, paid ${usd(issuerView[handles[2]])}, still owed ${usd(issuerView[handles[1]])}`);

  const clientView = await client.sdk.decryption.decryptValues([{ encryptedValue: handles[1], contractAddress: QUITTANCE }]);
  console.log(`  client reads: still owed ${usd(clientView[handles[1]])}`);

  if (meta[6]) {
    const pub = await client.sdk.decryption.decryptPublicValues([handles[1]]);
    // The relayer's result nests the clear value; unwrap whatever shape it uses.
    const pick = (r) => {
      if (r == null) return null;
      if (typeof r === "bigint") return r;
      if (typeof r === "string") return BigInt(r);
      if (Array.isArray(r)) return pick(r[0]);
      if (typeof r === "object") return pick("value" in r ? r.value : Object.values(r)[0]);
      return BigInt(r);
    };
    console.log(`  anyone reads the published receipt: still owed ${usd(pick(pub))}`);
  } else {
    console.log("  no published receipt on this invoice");
  }

  if (meta[2] === "0x0000000000000000000000000000000000000000") {
    const hash = await issuer.walletClient.writeContract({
      address: QUITTANCE, abi: ABI, functionName: "setAuditor", args: [id, auditor.account.address],
      account: issuer.account, chain,
    });
    await publicClient.waitForTransactionReceipt({ hash });
    console.log(`  auditor named in ${hash}`);
  }

  const fresh = await publicClient.readContract({ address: QUITTANCE, abi: ABI, functionName: "invoiceHandles", args: [id] });
  const auditorView = await auditor.sdk.decryption.decryptValues([
    { encryptedValue: fresh[0], contractAddress: QUITTANCE },
    { encryptedValue: fresh[2], contractAddress: QUITTANCE },
  ]);
  console.log(`  auditor reads: invoiced ${usd(auditorView[fresh[0]])}, received ${usd(auditorView[fresh[2]])}`);
}

main().catch((e) => { console.error("FAILED:", e.shortMessage ?? e.message ?? e); process.exitCode = 1; });
