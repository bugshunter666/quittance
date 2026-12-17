# Quittance

An invoice whose amount is a ciphertext, and a receipt that proves it was paid
without publishing what it was for.

Built for the Zama track of the BNB Chain Privacy Hackathon, on BNB Smart Chain
testnet, in cUSDC.

App: <https://quittance-bio.pages.dev/>
Demo, two and a half minutes, the real flow: <https://quittance-bio.pages.dev/demo/quittance-demo.mp4>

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

Everything below was run against BNB Smart Chain testnet and read back from it.
Nothing here is a projection.

Contract: `0x840A8cf1A8f73079dB098D81c61C4FFAA299DED7`
(deploy tx `0x20ce3d3233d154772b7bfee3788e82bb191daccc397b9d1730fccffc868d71bc`)

Invoice #1, one full cycle:

| Step | Transaction |
| --- | --- |
| open, amount encrypted in the client process | `0x23d8ae79551b7dcb0623e115c0087406be9d27c9d9f889456a26d01c4d1be4fc` |
| client pays 150 of 400, encrypted | `0x327688b410c4b96903e8df592be009e14fa624a01cdff3301e6740542b856167` |
| client pays the remaining 250, encrypted | `0x71d19a1a5a40031dfc4b2e519fe3d16ac671b2e46e52fec997d92659ea227aee` |
| issuer publishes the receipt | `0x892bf7c437bd01ec0cc47576e30bd68f2d9b190d4cecde3c526de0871ba685f9` |
| issuer names an auditor | `0xf85c5b72fa45c14299646a7867dd7751bdc18ec6131430a989bf4ea6b776420e` |

What each party read back from those transactions:

- issuer: invoiced 400, paid 400, still owed 0
- client: still owed 0
- anyone, from the published receipt: still owed 0
- the named auditor: invoiced 400, received 400
- a stranger asking for the amount: refused, "not entitled to decrypt"

The amount ciphertext on chain is
`0x021c4b7d51292901edcbaeb3a2d0325b71ee12bd800000000000000000610500`. Nothing
in that string says 400, and the only addresses that can turn it into a number
are the two parties and the auditor.

Run it yourself: `app/script/verify.mjs` re-reads those values as each party.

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

16 tests, all passing, no network:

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
