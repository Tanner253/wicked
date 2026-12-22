# Security

Wicked holds SOL meant for holders until it is paid out. If you find a way to take it, hold it up, or steer who gets it, please say so.

- **No outside audit has been done yet.**
- **There is no bug bounty.** Please don't start work expecting to be paid for it.

## How to report

| What you found | Where |
| --- | --- |
| Anything that could move money, change who is paid, or expose a key or secret | A direct message to [@WickedPF](https://x.com/WickedPF) on X. Not a public issue. |
| Anything else: a wrong number, a rule that isn't applied as written, a crash, unclear docs | [A GitHub issue](https://github.com/Tanner253/wicked/issues/new/choose) |

Helpful in a report: the file and line, the steps or a failing test, what an attacker gains, and what it costs them. Never send a private key or a seed phrase, not even your own. Nobody here will ask for one.

## What is in scope

- Everything in this repo, above all `src/live/` and `src/engine/`.
- The live site at [gotwicked.fun](https://gotwicked.fun) and its API.
- How the code uses pump.fun, PumpSwap, Jupiter, the RPC and MongoDB.

Not in scope: bugs inside those services, attacks that need the operator's own computer or accounts, and flooding the live site or a holder's wallet to see what happens. Please test on your own copy. The demo needs no settings, and [CONTRIBUTING.md](CONTRIBUTING.md) shows how to run the rules over a real coin without a key.

## What you have to trust

The payout wallet is a **custodial hot wallet**. Its key is a setting on the server. No program on chain holds the pot or limits what that key can do.

| Who or what | What it could do |
| --- | --- |
| Whoever holds the payout wallet's key | Move everything in that wallet, at any time |
| Whoever runs the server | Turn payouts off, name wallets that are never paid, change the code. Nothing proves that the live site runs exactly what is in this repo. |
| Whoever can write to the database | Change the ledger, and with it the pot's size and who is paid |
| The RPC provider | Every trade and balance is read through it. One that lied could change the line. |
| Whoever holds the webhook secret | Add trades to the ledger |
| Jupiter | Writes the buyback transaction. It is checked and simulated before it is signed. |

What you can check without trusting any of them:

- **Every payout is a public transaction**, and so is everything else the payout wallet does.
- **A receipt proves the rules, not the trades.** It shows that these holders and prices give these winners and amounts. That the holders and prices are true is checked against the coin's trades on Solana.
- **The winners' trades can be checked in the browser**, against a public node this site doesn't run ([`src/live/proof.ts`](src/live/proof.ts)). It reads each winner's token accounts, up to three wallets passed over, and the payout. It doesn't check the closing price, the caps on what a buy counts for, or a second token account.
- **A paid round's receipt can't be changed later**, because its sha256 is in the payout's memo. A round that paid nobody has a receipt too, but no transaction carries its hash.

## Attacks considered

| Attack | What stops it, or limits it | Where |
| --- | --- | --- |
| **Bundled pump.** Spike the price, buy the top with one wallet, dump the rest, and look deep underwater. | A buy counts at the lower of what it paid and the average price over the 15 minutes after it. A wallet is never paid more than its counted loss, over its whole life. | `countedBuys` in `src/engine/rules.ts`, `src/live/mature.ts` |
| **Last-second dump or pump** to move the closing price | The close is the time-weighted average of the last 5 minutes | `src/engine/price.ts`, `src/live/prices.ts` |
| **A big buy just before 0:00** to deepen a loss | A buy counts only once it is 15 minutes old | `src/engine/rules.ts` |
| **Dust trades** that set a price, or a dump split into dust to hide it | Prices come from 15-second slices with at least 0.01 SOL of trading. Dust alone doesn't count, and split dust adds up. | `src/live/prices.ts` |
| **Wash trading in another pool** at a made-up price | Only the bonding curve and the coin's official PumpSwap pool are trades. Tokens from any other pool count as received: no cost, no loss. | `officialPool` in `src/live/parse.ts` |
| **Taking turns with many wallets** | Each must buy, hold and be down at least 0.05 SOL on its own buys. Winners sit a round out, and the lifetime cap runs dry. | `src/engine/rules.ts` |
| **Moving a bag** to a fresh wallet, or selling it elsewhere and bringing it back | Sending is permanent. Received tokens add no loss. The leaders' token accounts are read before every payout, because a plain transfer doesn't name the coin. | `src/live/audit.ts`, `src/live/fold.ts` |
| **Junk transactions that name the coin**, so trades can't be read in time | Bulk reading. A round waits for a complete ledger rather than pay on part of one. | `src/live/backfill.ts`, `RawRpc` in `src/live/chain.ts` |
| **Junk transactions on a leader's account**, to push it out of line | What has to be checked is fixed right after 0:00, and each transaction is read once. A leader that still can't be checked keeps its place and its share stays in the pot. | `verifiedWinners` in `src/live/settle.ts` |
| **Specks sent to a holder**, or token accounts opened in its name, to make it look as if it moved tokens | Received specks change nothing. Tidying up less than 0.1% of what it bought isn't a move. | `src/live/fold.ts` |
| **Paying a round twice**, through a crash, a retry or two servers at once | The payout is stored before it is sent and resent as the same bytes. A new one needs proof that the old one is dead. | `src/live/settle.ts`, `send` in `src/live/chain.ts` |
| **A winner that can't be sent SOL**, so the whole payout fails | It is skipped before the payout is built | `cannotReceive` in `src/live/chain.ts` |
| **Program vaults**, which could hide who really holds the tokens | An address only a program can sign for never becomes a holder and is never paid | `isProgram` in `src/live/parse.ts` |
| **A swap transaction that does more than swap** | Only known programs and instructions, one signer, and a simulation of what it takes and leaves | `swapFault`, `checkSwap` in `src/live/chain.ts` |
| **A script smuggled onto a page** | A Content-Security-Policy: no scripts from other sites, and pages can only talk to this one and the few in `lib/hosts.ts`. Inline scripts are allowed, because prerendered pages can't carry a nonce, and so are pictures from any https address. | `next.config.ts`, `src/lib/hosts.ts` |
| **A buyback made twice**, because Jupiter named the wrong expiry | The expiry comes from our own node's block height, never from Jupiter | `buildBuyback` in `src/live/chain.ts` |
| **Voting with borrowed tokens, or with a script** | Votes are signed. Balances are read at random minutes and the lowest counts. Visitors' votes change nothing. | `src/live/vote.ts` |
| **Secrets in error messages** | Configured secrets are blanked and addresses are cut to their host before anything is stored, shown or sent | `src/live/errors.ts` |

## Known and not solved

- **Custody.** As above: whoever holds the payout wallet's key can move everything in it.
- **Quiet coins.** To fake a deep entry, somebody has to hold a pumped price for 15 minutes while anyone can sell into it. On a coin few others trade that costs little, so the lifetime cap is the main limit.
- **Nobody can see who owns a wallet.** The launch wallet and named team wallets are never paid. A fresh wallet can be, whoever it belongs to, if it meets every rule.
- **Rounds can be slowed down.** Somebody willing to pay for tens of thousands of junk transactions, or to lock up SOL in hundreds of token accounts, can make a round wait up to six minutes, and at worst keep a leader's share in the pot for that round. They can't win by it, and other winners get no more.
- **Buys through programs that keep the tokens.** Some trading bots hold them in their own vault. The buyer's wallet never held them, so they count as sent away and it can't be paid. An address a program controls, such as a multisig, can't be paid either.
- **Moving tokens between your own token accounts** counts as sending them, past 0.1% of what the wallet ever bought. Ordinary wallets keep a coin in one account.
- **Only the curve and the official pool set prices.** Tokens bought anywhere else count as received.
- **The vote's quorum is low:** five wallets with 1% of the supply between them. It can only pick from a fixed menu.
- **Dependencies.** On 22 December 2026 `npm audit` listed 14 advisories, 7 of them high. All come from packages that `@solana/web3.js`, `@solana/spl-token` and pump.fun's SDK bring in, with no compatible fixed versions. Recheck when any of them is updated.

## Where to start an audit

| Read | Ask |
| --- | --- |
| [`src/live/settle.ts`](src/live/settle.ts) | Can any order of crashes, retries and slow answers pay a round twice, or lose track of the pot? |
| [`src/live/chain.ts`](src/live/chain.ts) | What does the payout key sign, and can anyone else influence it? When is a transaction called dead? |
| [`src/live/audit.ts`](src/live/audit.ts) | Can a wallet let its tokens go and still pass? Can somebody push an honest wallet out? |
| [`src/live/parse.ts`](src/live/parse.ts), [`src/engine/pump/events.ts`](src/engine/pump/events.ts) | Can a transaction look like a buy that didn't happen, or hide a sale? |
| [`src/live/backfill.ts`](src/live/backfill.ts) | Can the ledger be called complete while a trade is missing? |
| [`src/engine/rules.ts`](src/engine/rules.ts), [`src/live/mature.ts`](src/live/mature.ts), [`src/live/prices.ts`](src/live/prices.ts) | What is the cheapest way to look deeper underwater than you are? |
| [`src/engine/payout.ts`](src/engine/payout.ts), [`src/engine/receipt.ts`](src/engine/receipt.ts) | Do the amounts add up, and does the recheck cover all of them? |
| [`src/live/vote.ts`](src/live/vote.ts), [`src/app/api/vote/route.ts`](src/app/api/vote/route.ts) | Can a vote weigh more than it should? |
| [`src/app/api/live/`](src/app/api/live) | What can a stranger make the server do? |

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how these fit together. The tests beside each file show the cases already covered.
