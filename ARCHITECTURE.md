# How Quittance is put together

Three contracts matter, and only one of them is ours.

- `Quittance` (ours, `src/Quittance.sol`): the invoice book. Stores ciphertexts
  and computes on them.
- `cUSDC` (`0xbD875FBC6048461f703691793049Da082CeF9e78`, the Zama confidential
  wrapper of test USDC on BSC testnet): an ERC-7984 token. Balances and transfer
  amounts are ciphertexts.
- The FHEVM host, KMS and ACL: Zama's protocol contracts. The ACL decides who
  may decrypt a handle.

## The state of one invoice

```
issuer        address      public
client        address      public
auditor       address      public (may be zero)
issuedAt      uint64       public
dueAt         uint64       public
payments      uint32       public
published     bool         public
memo          string       public
amount        euint64      secret
remaining     euint64      secret
received      euint64      secret
```

Everything in the left column is what a receipt needs. Everything in the right
column is what a rate card is.

## The payment path

```
client --pay(encrypted offer)--> Quittance
                                   |  applied = min(offer, remaining)     [FHE]
                                   |  moved   = token.confidentialTransferFrom(client, issuer, applied)
                                   |  remaining = remaining - moved        [FHE]
                                   |  received  = received  + moved        [FHE]
                                   v
                                 cUSDC
```

The token returns what it actually moved, as a ciphertext, and the invoice books
that and not the offer. This is the part that keeps the books honest without
decryption: a transfer that cannot happen moves zero, and zero is what gets
booked.

Two ACL details make it work, and both are in the contract:

- The token has to be allowed on `applied` to compute with it, so the invoice
  grants transient access for the length of that one call.
- The result handles are allowed to the issuer and the client (and the auditor
  if one is named) with `FHE.allow`, and to the contract itself with
  `FHE.allowThis` so it can keep computing on them.

## The receipt

`publishReceipt` calls `FHE.makePubliclyDecryptable(remaining)`. After that
anyone can ask the KMS to decrypt that handle, and the app shows the answer with
the KMS signature behind it. On a paid invoice the answer is zero.

Zero proves the invoice is settled. It cannot be used to work out the amount,
because the amount is a different ciphertext that was never made public.

## What the contract cannot do

- It cannot read a balance, an amount, or a remaining total. Every branch it
  takes on those values is an FHE select, not a Solidity `if`.
- It cannot reverse a grant. The ACL is append-only per handle, so disclosure is
  a decision taken before the handle exists, which is why the auditor is
  re-granted on each payment rather than revoked.

## Frontend

`app/` is a Vite app: viem for chain reads and writes, `@zama-fhe/sdk` for
encryption, user decryption and public decryption. Encryption happens in the
browser, bound to the contract address and the user address, and the SDK caches
permits so the wallet is asked once.

The build writes into `docs/`, which is what GitHub Pages serves.
