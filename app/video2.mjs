// Rebuilds the demo cut around the recorded voiceover: each visual segment lasts
// its clip plus a 0.6s tail, in script order. Frames come from the same real
// output (report/verify.txt) and the live app.
import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";

const OUT = "/workspace/quittance/report/frames2";
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const lines = readFileSync("/workspace/quittance/report/verify.txt", "utf8").trim().split("\n");
const d = JSON.parse(readFileSync("/workspace/quittance/app/public/deployment.json", "utf8"));
const TAIL = 0.6;

const CSS = `
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin:0; width:1280px; height:720px; background:#0d0f12; color:#d7dae0;
         font:20px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; overflow:hidden; }
  .pad { padding:56px 64px; }
  h1 { font-size:44px; margin:0 0 14px; letter-spacing:-.5px; }
  h2 { font-size:26px; margin:0 0 18px; color:#9fb3c8; font-weight:600; }
  p { margin:0 0 14px; color:#b6bec9; }
  .dim { color:#7d8794; } .good { color:#5fbf8f; } .accent { color:#7fb3ff; }
  .term { background:#101419; border:1px solid #232833; border-radius:10px; padding:22px 26px; font-size:19px; line-height:1.75; }
  .term div { white-space:pre-wrap; word-break:break-all; }
  .cap { position:absolute; left:64px; right:64px; bottom:48px; color:#8b95a4; font-size:18px; }
  .big { font-size:30px; color:#d7dae0; }
  .grid { display:grid; grid-template-columns:1fr 1fr; gap:26px; }
  .card { border:1px solid #232833; border-radius:10px; padding:20px 22px; background:#14181e; }
  .card h3 { margin:0 0 10px; font-size:20px; color:#9fb3c8; }
  ul { margin:0; padding-left:20px; } li { margin-bottom:8px; color:#b6bec9; font-size:18px; }
`;
const term = (n, cap = true) => `<div class="pad">
  <h2>One invoice, read back from BSC testnet</h2>
  <div class="term">${lines.slice(0, n).map((l) => `<div>${l.replace(/</g, "&lt;")}</div>`).join("")}</div>
  ${cap ? `<div class="cap">node script/verify.mjs · every number here was read from the chain, not typed</div>` : ""}
</div>`;

const plan = [
  [`<div class="pad">
    <h1>Quittance</h1>
    <p class="big">An invoice whose amount is a ciphertext,<br>and a receipt that proves it was paid.</p>
    <p class="dim" style="margin-top:34px">BNB Chain Privacy Hackathon · Zama track · BNB Smart Chain testnet</p>
    <p class="dim">contract ${d.quittance}</p>
  </div>`, 8.84],
  [`<div class="pad">
    <h2>The problem</h2>
    <p class="big">A freelancer who invoices on a public chain publishes their rate card.</p>
    <p>Every future client can see what the last one paid. So the people who most need to get
    paid onchain are the ones who cannot use it.</p>
  </div>`, 16.96],
  [`<div class="pad">
    <h2>What stays encrypted, and who can decrypt it</h2>
    <div class="grid">
      <div class="card"><h3>Public</h3><ul>
        <li>both addresses</li><li>the reference and due date</li><li>how many payments landed</li>
        <li>whether the receipt is published</li></ul></div>
      <div class="card"><h3>Encrypted</h3><ul>
        <li>the amount</li><li>what is still owed</li><li>what has been paid</li>
        <li>and the contract itself cannot read any of them</li></ul></div>
    </div>
    <p class="dim" style="margin-top:22px">Readable by: the issuer, the client, and an auditor the issuer names. A handle on chain is not permission.</p>
  </div>`, 25.64],
  [term(3), 5.44],
  [term(6), 9.48],
  [term(9), 15.28],
  [`<div class="pad">
    <h2>How the payment stays secret</h2>
    <p>1. The client encrypts the amount in their browser, bound to this contract and their address.</p>
    <p>2. The contract computes <span class="accent">min(offer, still owed)</span> on ciphertext.</p>
    <p>3. The confidential token moves it and returns what it actually moved, as a ciphertext.</p>
    <p>4. The invoice books that returned ciphertext, never the offer.</p>
    <p class="dim">No decryption happens anywhere in that path.</p>
  </div>`, 23.92],
  [`<div class="pad">
    <h2>Measured on testnet, 17 December 2026</h2>
    <div class="term">
      <div>open, encrypted amount   0x23d8ae79…be4fc</div>
      <div>pay 150 of 400           0x327688b4…856167</div>
      <div>pay the remaining 250    0x71d19a1a…227aee</div>
      <div>publish receipt          0x892bf7c4…ba685f9</div>
      <div>name an auditor          0xf85c5b72…b776420e</div>
      <div class="good">issuer: paid 400, owed 0 · client: owed 0 · auditor: received 400 · stranger: refused</div>
    </div>
  </div>`, 19.52],
  [`<div class="pad">
    <h1 style="font-size:34px">Quittance</h1>
    <p class="accent">quittance-bio.pages.dev</p>
    <p class="dim">github.com/bugshunter666/quittance</p>
    <p class="dim" style="margin-top:26px">16 Foundry tests · MIT · testnet only, not audited</p>
  </div>`, 5.76],
];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
let i = 0;
const concat = [];
const push = (file, secs) => { concat.push(`file '${file}'`, `duration ${secs}`); i += 1; };

const render = async (html, secs) => {
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${html}</body></html>`);
  const file = `${OUT}/f${String(i).padStart(3, "0")}.png`;
  await page.screenshot({ path: file });
  push(file, (secs + TAIL).toFixed(2));
};

// segments 1..8 in script order
for (const [html, secs] of plan.slice(0, 8)) await render(html, secs);

// the live app, two views, sharing the app clip's 10.2s
const app = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
await app.goto("https://quittance-bio.pages.dev/", { waitUntil: "networkidle", timeout: 60000 });
await app.waitForTimeout(2000);
for (const [y, secs] of [[520, 5.4], [900, 5.4]]) {
  await app.evaluate((yy) => window.scrollTo(0, yy), y);
  await app.waitForTimeout(500);
  const file = `${OUT}/f${String(i).padStart(3, "0")}.png`;
  await app.screenshot({ path: file });
  push(file, (secs + (y === 900 ? TAIL : 0)).toFixed(2));
}

// close
await render(plan[8][0], plan[8][1]);

writeFileSync(`${OUT}/concat.txt`, concat.join("\n") + "\n");
const total = concat.filter((l) => l.startsWith("duration")).reduce((a, l) => a + parseFloat(l.split(" ")[1]), 0);
console.log(`frames ${i}, total ${total.toFixed(2)}s`);
await browser.close();
