# Narration for the demo video

Recorded and muxed. The video at `docs/demo/quittance-demo.mp4` is 2:27.63 with the
voiceover in it. Each clip starts exactly when its visual appears, and each visual
holds for its clip plus 0.6s, so nothing is sped up.

| Clip starts | On screen |
| --- | --- |
| 0:00.00 | title card, contract address |
| 0:09.44 | the problem |
| 0:27.00 | public vs encrypted, who can decrypt |
| 0:53.24 | terminal, three lines |
| 0:59.28 | terminal, six lines |
| 1:09.36 | terminal, the whole run, auditor line visible |
| 1:25.24 | how the payment stays secret |
| 1:49.76 | the five hashes and the four readings |
| 2:09.88 | the live app, first view |
| 2:15.28 | the live app, second view |
| 2:21.28 | close |

The text below is the script as recorded.

00:00  This is Quittance. An invoice whose amount is a ciphertext, and a receipt
       that proves it was paid, on BNB Smart Chain testnet.

00:07  A freelancer who invoices on a public chain publishes their rate card. Every
       future client can see what the last one paid, so the next negotiation starts
       from the lowest number on chain. That is why the people who most need to get
       paid onchain are the ones who cannot use it.

00:15  So here is the split. Public: both addresses, the reference, the due date,
       how many payments landed, whether the receipt is published. Encrypted: the
       amount, what is still owed, what has been paid. And the contract itself
       cannot read any of them. Only the issuer, the client, and an auditor the
       issuer names can decrypt, and holding a ciphertext handle on chain is not
       permission to read it.

00:27  This is one invoice read back from the chain, by each party, running now.

00:33  Two payments landed. The issuer reads four hundred invoiced, four hundred
       paid, nothing still owed. The client reads the same zero.

00:51  The amount ciphertext is that long hex string. Nothing in it says four
       hundred, and anyone can read the published receipt: it reads zero, which
       proves settlement and reveals no amount.

01:05  How the payment stays secret. The client encrypts the amount in their own
       browser, bound to this contract and to their address. The contract computes
       the smaller of the offer and what is still owed, on ciphertext. The
       confidential token moves it, and returns what it actually moved, also as a
       ciphertext, and the invoice books that. No decryption anywhere in the path.

01:19  These are the transactions behind those numbers, on testnet: the open, two
       encrypted payments, the published receipt, and naming an auditor. The issuer
       sees paid four hundred. The client sees nothing owed. The auditor sees four
       hundred received. A stranger asking for the amount is refused.

01:33  And this is the app a judge can open right now, with no wallet connected: the
       public half of the invoice, including the ciphertext handle, and the button
       that reads the published receipt.

01:51  Quittance. Sixteen tests, open source, testnet only, not audited.
