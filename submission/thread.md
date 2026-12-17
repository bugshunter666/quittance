# X thread for Quittance

Copy-paste ready. Live links: app https://quittance-bio.pages.dev/ , code https://github.com/bugshunter666/quittance . Replace https://quittance-bio.pages.dev/demo/quittance-demo.mp4 once the demo is cut.
Post from the account that will carry the entry, tag @zama and @BNBCHAIN, use #ZamaDeveloperProgram.

---

1/ A freelancer who invoices onchain publishes their rate card. Every future client can see what the last one paid, so the next negotiation starts from the lowest number on chain. The people who need this most are the ones who cannot use it.

Quittance: invoices in confidential USDC, where the amount is a ciphertext and the receipt is public.

https://quittance-bio.pages.dev/

2/ A payment, step by step:
- the client encrypts the amount in their browser
- the contract takes the smaller of the offer and what is still owed, both encrypted
- the token moves it and hands back the amount it actually moved, also encrypted
- the invoice books that

No number is decrypted at any point in the path.

3/ The receipt is the part I care about most.

The issuer can make "what is still owed" publicly decryptable. On a paid invoice that reads zero. Zero proves settlement. It cannot be used to work out the amount, because the amount is a different ciphertext that was never made public.

4/ Who can decrypt, exactly:
- the issuer
- the client
- an auditor the issuer names, an accountant or a lender

Every payment re-grants the new ciphertexts, so the auditor sees live numbers. Everyone else holds a handle and no permission. The contract itself never reads a value it computes on.

5/ Built on the Zama Protocol on BNB Smart Chain testnet, billed in cUSDC, the confidential wrapper of test USDC. Contract and app are open source.

Code: https://github.com/bugshunter666/quittance

Try it: connect a wallet on chain 97, press "Get 1,000 test cUSDC", open an invoice, pay it. Every number stays sealed to the two parties.

6/ Three things the tests taught me, in public:

A confidential transfer is all or nothing. A payer who is short moves zero, so the invoice books what the token reports and never the offer it was given.

The token needs transient ACL access to compute on a ciphertext the invoice produced.

Zero is a canonical handle, so a zero that was granted to someone is readable as zero later. It carries no information, but it surprised me.

7/ 16 Foundry tests on the in-memory FHE stack, no network and no keys needed. The contract is 202 lines. Not audited, testnet only.

Two and a half minutes of it running: https://quittance-bio.pages.dev/demo/quittance-demo.mp4

Built for the BNB Chain Privacy Hackathon, Zama track. @zama @BNBCHAIN #ZamaDeveloperProgram
