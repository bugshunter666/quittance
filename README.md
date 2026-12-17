# Quittance

An invoice whose amount is a ciphertext, and a receipt that proves it was paid
without publishing what it was for.

Built for the Zama track of the BNB Chain Privacy Hackathon, on BNB Smart Chain
testnet, in cUSDC.

App: <https://quittance-bio.pages.dev/>

## Why

A freelancer who invoices on a public chain publishes their rate card. Every
future client can see what the last one paid, and the next negotiation starts
from the lowest number on chain. So the people who most need to get paid without
a bank in the middle are the ones who cannot use an onchain invoice at all.

Quittance keeps the amount secret and makes the payment public. The client pays
in confidential USDC, the invoice's numbers never leave ciphertext, and the
issuer can publish a receipt that proves settlement while showing nobody what
the invoice was worth.

## Status, as of 17 December 2026

What is live and checkable right now:

- The contract is deployed on BNB Smart Chain testnet at
  `0x2Ed0eFA391F1fb39388C2248c0A4253cE68cFB53`
  (deploy tx `0x88552955d0f4bbc7f18950f19bd3820077e779fdcc1e17fd860cc46ccf54fd30`).
- Invoice #0 is open on it for an encrypted 1,500 cUSDC. The chain shows the
  ciphertext handle `0x376f530f10217577f318a0bb441c814237c286a9750000000000000000610500`
  and nothing else about the amount. Asking the relayer to decrypt it as an
  address that is not a party is refused with "not entitled to decrypt".
- The app is deployed and reads that contract: <https://quittance-bio.pages.dev/>

What is tested but not yet run on testnet: a payment, a published receipt and an
auditor read. The 15 Foundry tests cover them on the FHE test harness, and
`app/script/e2e.mjs` runs them for real, but testnet gas is rationed at
0.0005 tBNB per hour from a public faucet, which the deployment and the first
attempts consumed. This section will be replaced with the transaction hashes as
soon as the run completes.

## What happens, in order

1. The issuer opens an invoice: client address, due date and a reference in the
   clear; the amount encrypted in the browser before it is sent.
2. The client pays with an encrypted amount. The contract takes the smaller of
   the offer and what is still owed, asks the confidential token to move that,
   and books exactly the amount the token reports it moved. None of those three
   numbers is ever decrypted.
3. The issuer publishes the receipt. That makes what is still owed publicly
   decryptable. On a paid invoice it reads zero, which is the proof, and it says
   nothing about the amount.
4. The issuer can name an auditor, an accountant or a lender, who then reads the
   live numbers for that invoice. Every later payment re-grants the new
   ciphertexts, and removing the auditor stops future grants.

## What stays encrypted, and who can decrypt it

| Thing | Who can read it |
| --- | --- |
| The amount, what is owed, what has been paid | The issuer, the client, and an auditor the issuer named |
| Both addresses, the reference, the due date, the payment count | Anyone |
| What is still owed, after the issuer publishes the receipt | Anyone |
| A ciphertext handle on chain | Nobody without an ACL grant; a handle is not permission |

The contract itself cannot read any of it. It computes on the ciphertexts with
FHE and stores the results as ciphertexts.

## Run the contracts

```
git clone https://github.com/bugshunter666/quittance
cd quittance
forge install foundry-rs/forge-std@v1.11.0
forge install confidential-token-association/encrypted-types@v0.4.0
forge install fhevm-forge=zama-ai/fhevm-forge@v0.14.1
forge soldeer install @fhevm-solidity~0.14.9
forge test
```

The test suite runs on the in-memory FHE stack that ships with `@fhevm/forge`,
so it needs no network and no keys.

## Deploy to BNB Smart Chain testnet

```
forge script script/Deploy.s.sol --rpc-url bsc_testnet --broadcast --private-key <key>
```

Then write the printed address into `app/public/deployment.json`.

## Run the app

```
cd app
npm install
npm run dev          # or: npm run build, which writes the site into ../docs
```

## Run the whole flow from a terminal

`app/script/e2e.mjs` performs the flow end to end against the deployed contract with
real transactions: it funds a second key, opens an invoice, pays part of it,
reveals the numbers to each party, publishes the receipt, and reads it back by
public decryption. It prints every transaction hash and every measured number,
and it is the recording the demo video is cut from.

```
cd app && KEY_FILE=~/.deployer.key node script/e2e.mjs
```

## Tests

15 tests, all passing, no network:

- an exact payment settles and moves the money
- an overpayment takes only what the invoice is owed and leaves the rest
- partial payments accumulate and the payment count tracks them
- a payer who is short moves nothing and books nothing, because a confidential
  transfer is all or nothing and the contract books what the token reports
- paying without operator approval reverts
- a stranger cannot decrypt the amount
- only the issuer can publish, and the published receipt decrypts to zero
- an auditor reads live numbers across payments and cannot read new ciphertexts
  after being removed

## Limits, stated plainly

- A confidential transfer is all or nothing. If the payer holds less than they
  offer, nothing moves. The app clamps the offer to the payer's decrypted
  balance before encrypting, because the contract cannot see a balance.
- Access grants are per ciphertext. A payment creates new ciphertexts, so the
  contract re-grants the auditor on each payment. Ciphertexts granted earlier
  stay granted: there is no revocation of a past handle.
- Zero is a canonical handle in FHEVM, so a zero that was granted to someone is
  readable as zero later. It carries no information.
- The invoice contract never holds funds. Money moves from the client to the
  issuer in the same transaction, through the token.
- Not audited. Testnet only.

## Licence

MIT.
