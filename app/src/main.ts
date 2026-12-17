import { createPublicClient, createWalletClient, custom, defineChain, formatUnits, http, parseUnits, type Address, type Hex } from "viem";
import { createConfig } from "@zama-fhe/sdk/viem";
import { ZamaSDK } from "@zama-fhe/sdk";
import { web } from "@zama-fhe/sdk/web";
import { bscTestnet } from "@zama-fhe/sdk/chains";
import { QUITTANCE_ABI, ERC20_ABI, WRAPPER_ABI } from "./abi";

// ---------------------------------------------------------------------------
// Deployment
// ---------------------------------------------------------------------------

type Deployment = {
  chainId: number;
  quittance: Address | null;
  token: Address;
  underlying: Address;
  explorer: string;
};

const chain = defineChain({
  id: 97,
  name: "BNB Smart Chain Testnet",
  nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
  rpcUrls: { default: { http: ["https://bsc-testnet-rpc.publicnode.com"] } },
  blockExplorers: { default: { name: "BscScan", url: "https://testnet.bscscan.com" } },
  testnet: true,
});

let deployment: Deployment;
let quittance: Address;

// With an injected wallet the reads go through it; without one the page still reads the
// chain over a public RPC, so a visitor without a wallet can see what is public.
const injected = (window as any).ethereum;
const readTransport = injected ? custom(injected) : http("https://bsc-testnet-rpc.publicnode.com");
const publicClient: any = createPublicClient({ chain, transport: readTransport });
const walletClient: any = injected ? createWalletClient({ chain, transport: custom(injected) }) : null;

let account: Address | null = null;
let sdk: ZamaSDK | null = null;
let token: any = null;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const $ = (id: string) => document.getElementById(id)!;
const short = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "—");
const amount6 = (v: bigint | number) => formatUnits(BigInt(v), 6);
const dateOf = (unix: bigint | number) => new Date(Number(unix) * 1000).toISOString().slice(0, 10);

function setStatus(el: string | HTMLElement, text: string, kind: "info" | "err" = "info") {
  const node = typeof el === "string" ? $(el) : el;
  node.textContent = text;
  node.className = kind === "err" ? "status err" : "status";
}

function notice(html: string) {
  const el = $("notice");
  el.innerHTML = html;
  el.hidden = false;
}

function shortErr(e: any): string {
  const msg = e?.shortMessage ?? e?.message ?? String(e);
  return msg.length > 220 ? msg.slice(0, 220) + "…" : msg;
}

// The public decryption result shape differs between SDK versions: normalise it.
function firstPublicValue(result: any): bigint | null {
  if (result == null) return null;
  if (Array.isArray(result)) return result.length ? BigInt(result[0]) : null;
  const values = Object.values(result);
  return values.length ? BigInt(values[0] as any) : null;
}

// ---------------------------------------------------------------------------
// Wallet and SDK
// ---------------------------------------------------------------------------

async function connect() {
  const eth = (window as any).ethereum;
  if (!eth) {
    notice("No wallet found in this browser. Install MetaMask (or any EIP-1193 wallet), switch it to BNB Smart Chain testnet, and reload.");
    return;
  }
  try {
    const [addr] = await walletClient.requestAddresses();
    account = addr;
    await ensureChain();
    buildSdk();
    $("account").textContent = short(account);
    $("connect").textContent = "Connected";
    await refreshBalance();
    await loadInvoices();
  } catch (e) {
    notice(`Could not connect: ${shortErr(e)}`);
  }
}

async function ensureChain() {
  const eth = (window as any).ethereum;
  const current = await eth.request({ method: "eth_chainId" });
  if (parseInt(current, 16) === chain.id) return;
  try {
    await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x61" }] });
  } catch {
    await eth.request({
      method: "wallet_addEthereumChain",
      params: [{
        chainId: "0x61",
        chainName: "BNB Smart Chain Testnet",
        nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
        rpcUrls: ["https://bsc-testnet-rpc.publicnode.com"],
        blockExplorerUrls: ["https://testnet.bscscan.com"],
      }],
    });
  }
}

function buildSdk() {
  sdk = new ZamaSDK(
    createConfig({
      chains: [bscTestnet],
      publicClient: publicClient as any,
      walletClient: walletClient as any,
      ethereum: (window as any).ethereum,
      relayers: { [bscTestnet.id]: web() },
    }) as any,
  );
  token = sdk.createToken(deployment.token);
}

async function refreshBalance() {
  if (!token || !account) return;
  try {
    const bal = await token.balanceOf(account);
    $("balance").textContent = `${amount6(bal)} cUSDC`;
  } catch (e) {
    $("balance").textContent = "cUSDC balance: sign to reveal";
  }
}

// ---------------------------------------------------------------------------
// Test funds: mint test USDC, approve the wrapper, wrap it
// ---------------------------------------------------------------------------

async function getTestFunds() {
  if (!account) return connect();
  setStatus("faucet-status", "Minting test USDC…");
  try {
    const amount = parseUnits("1000", 6);
    const mint = await walletClient.writeContract({
      account, chain, address: deployment.underlying, abi: ERC20_ABI, functionName: "mint", args: [account, amount],
    });
    await publicClient.waitForTransactionReceipt({ hash: mint });

    setStatus("faucet-status", "Approving the wrapper…");
    const approve = await walletClient.writeContract({
      account, chain, address: deployment.underlying, abi: ERC20_ABI, functionName: "approve", args: [deployment.token, amount],
    });
    await publicClient.waitForTransactionReceipt({ hash: approve });

    setStatus("faucet-status", "Wrapping into cUSDC…");
    const wrap = await walletClient.writeContract({
      account, chain, address: deployment.token, abi: WRAPPER_ABI, functionName: "wrap", args: [account, amount],
    });
    await publicClient.waitForTransactionReceipt({ hash: wrap });

    setStatus("faucet-status", `1,000 test cUSDC wrapped. tx ${short(wrap)}`);
    await refreshBalance();
  } catch (e) {
    setStatus("faucet-status", shortErr(e), "err");
  }
}

// ---------------------------------------------------------------------------
// Open an invoice
// ---------------------------------------------------------------------------

async function openInvoice(ev: Event) {
  ev.preventDefault();
  if (!account) return connect();
  const clientAddr = ($("client") as HTMLInputElement).value.trim() as Address;
  const amountStr = ($("amount") as HTMLInputElement).value.trim();
  const dueStr = ($("due") as HTMLInputElement).value;
  const memo = ($("memo") as HTMLInputElement).value.trim() || "INV";
  if (!/^0x[0-9a-fA-F]{40}$/.test(clientAddr)) return setStatus("open-status", "That client address does not look like an address.", "err");
  if (!amountStr) return setStatus("open-status", "Give the invoice an amount.", "err");

  try {
    setStatus("open-status", "Encrypting the amount in your browser…");
    const value = parseUnits(amountStr, 6);
    const { encryptedValues, inputProof } = await sdk!.encrypt({
      values: [{ value, type: "euint64" } as any],
      contractAddress: quittance,
      userAddress: account,
    });

    setStatus("open-status", "Sending the encrypted invoice…");
    const due = dueStr ? BigInt(Math.floor(new Date(dueStr + "T12:00:00Z").getTime() / 1000)) : BigInt(Math.floor(Date.now() / 1000) + 30 * 86400);
    const hash = await sdk!.signer!.writeContract({
      address: quittance,
      abi: QUITTANCE_ABI as any,
      functionName: "open",
      args: [clientAddr, encryptedValues[0] as Hex, inputProof, due, memo],
    } as any);
    await publicClient.waitForTransactionReceipt({ hash: hash as Hex });

    setStatus("open-status", `Opened. tx ${short(hash as string)}`);
    await loadInvoices();
  } catch (e) {
    setStatus("open-status", shortErr(e), "err");
  }
}

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------

type Meta = {
  id: number;
  issuer: Address;
  client: Address;
  auditor: Address;
  issuedAt: bigint;
  dueAt: bigint;
  payments: number;
  receiptPublished: boolean;
  memo: string;
  handles: { amount: Hex; remaining: Hex; received: Hex };
};

let invoices: Meta[] = [];

async function loadInvoices() {
  const host = $("invoices");
  if (!quittance) {
    host.innerHTML = `<p class="dim">The contract is not deployed yet, so there is nothing to read.</p>`;
    return;
  }
  try {
    const count = (await publicClient.readContract({ address: quittance, abi: QUITTANCE_ABI, functionName: "invoiceCount" })) as bigint;
    const list: Meta[] = [];
    for (let id = 0; id < Number(count); id++) {
      const meta: any = await publicClient.readContract({ address: quittance, abi: QUITTANCE_ABI, functionName: "invoiceMeta", args: [BigInt(id)] });
      const handles: any = await publicClient.readContract({ address: quittance, abi: QUITTANCE_ABI, functionName: "invoiceHandles", args: [BigInt(id)] });
      list.push({
        id,
        issuer: meta[0], client: meta[1], auditor: meta[2],
        issuedAt: meta[3], dueAt: meta[4], payments: Number(meta[5]), receiptPublished: meta[6], memo: meta[7],
        handles: { amount: handles[0], remaining: handles[1], received: handles[2] },
      });
    }
    invoices = list.reverse();
    render();
  } catch (e) {
    host.innerHTML = `<p class="dim">Could not read invoices: ${shortErr(e)}</p>`;
  }
}

function render() {
  const host = $("invoices");
  if (!invoices.length) {
    host.innerHTML = `<p class="dim">No invoices yet. Open one above.</p>`;
    return;
  }
  host.innerHTML = "";
  for (const inv of invoices) host.appendChild(renderInvoice(inv));
}

function renderInvoice(inv: Meta): HTMLElement {
  const el = document.createElement("div");
  el.className = "inv";
  const mineIssuer = account && account.toLowerCase() === inv.issuer.toLowerCase();
  const mineClient = account && account.toLowerCase() === inv.client.toLowerCase();
  const role = mineIssuer ? "you issued this" : mineClient ? "you owe this" : "public view";

  el.innerHTML = `
    <h3>${inv.memo} <span class="dim">#${inv.id}</span> <span class="dim">· ${role}</span></h3>
    <div class="kv">
      <div>issuer</div><div>${short(inv.issuer)}</div>
      <div>client</div><div>${short(inv.client)}</div>
      <div>due</div><div>${dateOf(inv.dueAt)}</div>
      <div>payments landed</div><div>${inv.payments}</div>
      <div>receipt</div><div class="receipt">${inv.receiptPublished ? "published" : "not published"}</div>
      <div>amount on chain</div><div class="dim">${short(inv.handles.amount)} <span class="dim">(ciphertext)</span></div>
    </div>
    <div class="row">
      ${mineIssuer || mineClient ? `<button data-act="reveal">Reveal my numbers</button>` : ""}
      ${mineClient ? `<input data-act="pay-amount" placeholder="amount to pay" style="width:150px" inputmode="decimal"> <button data-act="pay" class="primary">Pay</button>` : ""}
      ${mineIssuer ? `<button data-act="publish">Publish receipt</button> <input data-act="auditor" placeholder="auditor address" style="width:190px"> <button data-act="set-auditor">Name auditor</button>` : ""}
      <button data-act="chain">What the chain shows</button>
    </div>
    <div class="secret" hidden></div>
    <div class="status"></div>
  `;

  const secret = el.querySelector(".secret") as HTMLElement;
  const status = el.querySelector(".status") as HTMLElement;

  const on = (sel: string, fn: (btn: HTMLButtonElement) => Promise<void> | void) => {
    const btn = el.querySelector(sel) as HTMLButtonElement | null;
    if (btn) btn.addEventListener("click", () => { void fn(btn); });
  };

  on('[data-act="reveal"]', async (btn) => {
    btn.disabled = true;
    try {
      const values = await sdk!.decryption.decryptValues([
        { encryptedValue: inv.handles.amount as any, contractAddress: quittance },
        { encryptedValue: inv.handles.remaining as any, contractAddress: quittance },
        { encryptedValue: inv.handles.received as any, contractAddress: quittance },
      ]);
      const amount = values[inv.handles.amount as any];
      const remaining = values[inv.handles.remaining as any];
      const received = values[inv.handles.received as any];
      secret.hidden = false;
      secret.innerHTML = `
        <div class="dim" style="font-size:12px;margin-bottom:6px">decrypted for ${short(account!)} only</div>
        <div class="mono">invoiced ${amount6(amount as bigint)} · paid ${amount6(received as bigint)} · still owed ${amount6(remaining as bigint)} cUSDC</div>
      `;
    } catch (e) {
      setStatus(status, shortErr(e), "err");
    } finally {
      btn.disabled = false;
    }
  });

  on('[data-act="pay"]', async (btn) => {
    const input = el.querySelector('[data-act="pay-amount"]') as HTMLInputElement;
    const raw = input.value.trim();
    if (!raw) return setStatus(status, "How much are you paying?", "err");
    btn.disabled = true;
    try {
      setStatus(status, "Checking the invoice's permission to move your cUSDC…");
      const operatorOk: boolean = await token.isOperator(account, quittance);
      if (!operatorOk) {
        setStatus(status, "Approve Quittance as an operator on cUSDC (one signature)…");
        const op = await token.setOperator(quittance, Math.floor(Date.now() / 1000) + 30 * 86400);
        if (op?.hash) await publicClient.waitForTransactionReceipt({ hash: op.hash });
      }

      let value = parseUnits(raw, 6);
      // A confidential transfer is all or nothing: offering more than you hold moves nothing.
      try {
        const bal: bigint = await token.balanceOf(account);
        if (value > bal) {
          value = bal;
          setStatus(status, `You hold ${amount6(bal)} cUSDC, so the offer is clamped to that.`);
        }
      } catch { /* balance reveal declined: send what they typed */ }

      setStatus(status, "Encrypting the payment…");
      const { encryptedValues, inputProof } = await sdk!.encrypt({
        values: [{ value, type: "euint64" } as any],
        contractAddress: quittance,
        userAddress: account,
      });

      setStatus(status, "Settling…");
      const hash = await sdk!.signer!.writeContract({
        address: quittance,
        abi: QUITTANCE_ABI as any,
        functionName: "pay",
        args: [BigInt(inv.id), encryptedValues[0] as Hex, inputProof],
      } as any);
      await publicClient.waitForTransactionReceipt({ hash: hash as Hex });

      setStatus(status, `Paid. tx ${short(hash as string)}`);
      await refreshBalance();
      await loadInvoices();
    } catch (e) {
      setStatus(status, shortErr(e), "err");
    } finally {
      btn.disabled = false;
    }
  });

  on('[data-act="publish"]', async (btn) => {
    btn.disabled = true;
    try {
      setStatus(status, "Publishing the receipt…");
      const hash = await sdk!.signer!.writeContract({
        address: quittance, abi: QUITTANCE_ABI as any, functionName: "publishReceipt", args: [BigInt(inv.id)],
      } as any);
      await publicClient.waitForTransactionReceipt({ hash: hash as Hex });
      setStatus(status, `Receipt published. tx ${short(hash as string)}`);
      await loadInvoices();
    } catch (e) {
      setStatus(status, shortErr(e), "err");
    } finally {
      btn.disabled = false;
    }
  });

  on('[data-act="set-auditor"]', async (btn) => {
    const input = el.querySelector('[data-act="auditor"]') as HTMLInputElement;
    const addr = input.value.trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) return setStatus(status, "That auditor address does not look like an address.", "err");
    btn.disabled = true;
    try {
      const hash = await sdk!.signer!.writeContract({
        address: quittance, abi: QUITTANCE_ABI as any, functionName: "setAuditor", args: [BigInt(inv.id), addr as Address],
      } as any);
      await publicClient.waitForTransactionReceipt({ hash: hash as Hex });
      setStatus(status, `Auditor named. tx ${short(hash as string)}`);
      await loadInvoices();
    } catch (e) {
      setStatus(status, shortErr(e), "err");
    } finally {
      btn.disabled = false;
    }
  });

  on('[data-act="chain"]', async (btn) => {
    btn.disabled = true;
    try {
      secret.hidden = false;
      const lines = [
        `<div class="dim" style="font-size:12px;margin-bottom:6px">what anyone can see</div>`,
        `<div class="mono">amount handle ${inv.handles.amount}</div>`,
        `<div class="mono">owed handle   ${inv.handles.remaining}</div>`,
      ];
      if (inv.receiptPublished && sdk) {
        try {
          const pub = await sdk.decryption.decryptPublicValues([inv.handles.remaining as any]);
          const value = firstPublicValue(pub);
          lines.push(`<div class="mono good">published receipt: still owed = ${value === null ? "?" : amount6(value)} cUSDC</div>`);
        } catch (e) {
          lines.push(`<div class="dim">published receipt could not be read: ${shortErr(e)}</div>`);
        }
      } else {
        lines.push(`<div class="dim">no published receipt yet: the numbers above stay sealed</div>`);
      }
      secret.innerHTML = lines.join("");
    } finally {
      btn.disabled = false;
    }
  });

  return el;
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

async function boot() {
  const res = await fetch("./deployment.json", { cache: "no-store" });
  deployment = await res.json();
  quittance = deployment.quittance as Address;

  if (quittance) {
    $("contract-line").innerHTML = `Quittance at <a href="${deployment.explorer}/address/${quittance}" target="_blank" rel="noreferrer">${quittance}</a> on BNB Smart Chain testnet`;
  } else {
    $("contract-line").textContent = "Contract address not set in deployment.json yet.";
  }

  $("connect").addEventListener("click", () => void connect());
  $("faucet").addEventListener("click", () => void getTestFunds());
  $("open-form").addEventListener("submit", (e) => void openInvoice(e));
  if (quittance) await loadInvoices();
  ($("due") as HTMLInputElement).value = new Date(Date.now() + 30 * 86400 * 1000).toISOString().slice(0, 10);

  const eth = (window as any).ethereum;
  if (eth) {
    const accounts = await eth.request({ method: "eth_accounts" }).catch(() => []);
    if (accounts && accounts.length) await connect();
  }
}

void boot();
