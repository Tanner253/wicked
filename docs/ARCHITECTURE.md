# Architecture

One Next.js app. The same rules engine runs in three places: the server that pays, the browser that rechecks a round, and the demo.

| Part | Where | Notes |
| --- | --- | --- |
| Rules engine | [`src/engine/`](../src/engine) | Pure functions. No network, no database, no clock of its own. |
| Live mode | [`src/live/`](../src/live) | Reads the chain, keeps the ledger, settles rounds, holds the payout key. Server only, except `public.ts`. |
| State | MongoDB, [`src/live/mongo.ts`](../src/live/mongo.ts) | Everything is scoped by mint. [`store.ts`](../src/live/store.ts) describes each field and has an in-memory version for tests. |
| Pages | [`src/app/`](../src/app), [`src/components/`](../src/components) | They read through [`src/data/`](../src/data), which hides whether the data is live or the demo. |

## What sets things off

There is no long-running process. Work starts from three places, and every step can be run twice without harm:

| Trigger | What it does |
| --- | --- |
| The minute tick, `/api/live/tick` | Imports missed trades, adds creator fees somebody else released, pays any round that has ended, claims waiting fees, counts votes once an hour, runs the buyback and burn, checks the leaders' token accounts shortly before 0:00, reads voters' balances, and sends alerts |
| A page view, `/api/live/state` | After its answer is sent: pays a round that has ended, refreshes the fees shown in the pot, and polls for new trades |
| A webhook delivery, `/api/live/webhook` | Stores the trades it brings, then pays a round that has ended |

A round is paid by whichever comes first once its margin is over. The last scheduled call before 0:00 stays for it (`stayFor` in [`server.ts`](../src/live/server.ts)), so winners don't wait for the next minute when nobody has the site open.

The routes:

| Route | What it is |
| --- | --- |
| `/api/live/state` | What pages poll |
| `/api/live/wallet/<address>` | One wallet's place, and the rules it meets |
| `/api/push` | Alerts for holders: the key a browser signs up with, on, and off |
| `/api/live/status` | Setup check: settings found, ledger, fee route, blockers. Never a secret. |
| `/api/live/health` | For an uptime monitor: 200, or 503 with the reasons |
| `/api/live/tick` | The scheduler. Needs `CRON_SECRET`. |
| `/api/live/webhook` | Trades in. Needs `HELIUS_WEBHOOK_SECRET`. |
| `/api/vote` | The vote: read it, or cast one |
| `/api/sol-price` | SOL in dollars, for display only |
| `/t/<slug>/payouts/<round>/receipt` | A round's receipt, byte for byte as it was hashed |

## How trades come in

1. **Listing.** [`backfill.ts`](../src/live/backfill.ts) asks the RPC for every transaction that names the coin. One walk goes forward from the last one seen. Another goes back to the coin's first transaction.
2. **Fetching.** [`chain.ts`](../src/live/chain.ts) (`RawRpc`) reads them in bulk where the RPC can, and one by one where it can't.
3. **Parsing.** [`parse.ts`](../src/live/parse.ts) combines two sources: the trade events pump.fun and PumpSwap emit ([`events.ts`](../src/engine/pump/events.ts)), and the transaction's own token balance changes. Whatever a wallet's trades don't explain is a transfer in or out.
4. **Storing.** [`ingest.ts`](../src/live/ingest.ts) stores each event once, keyed by transaction signature, and rebuilds every wallet it touched.

- Only the coin's bonding curve and its official PumpSwap pool count as trades. Tokens that move through any other pool are transfers.
- A webhook can deliver trades sooner, but only a poll proves that none is missing. `ingestedUntil` moves forward when a poll has stored everything a caught-up node listed. Rounds wait for it.
- The history counts as imported only once the transaction the coin began in has been seen. An RPC that has dropped old transactions can't make early sales disappear.

## The ledger

- A holder is never edited in place. [`fold.ts`](../src/live/fold.ts) rebuilds it from all of its events, and the same events give the same holder in any order.
- Buys in the same clock minute form one lot. A lot counts toward the average once it is 15 minutes old, at the lower of what it paid and the average price over those 15 minutes ([`mature.ts`](../src/live/mature.ts)). That cap is stored on the buy, so it comes out the same every time.
- Prices come from trades grouped into 15-second slices. A slice needs at least 0.01 SOL of trading to count ([`prices.ts`](../src/live/prices.ts)).
- What a wallet was paid is kept beside its events, because payouts are SOL transfers and never appear in the coin's trades.

## How a round is settled

All of it is in [`settle.ts`](../src/live/settle.ts), and the order is what protects the money.

```mermaid
sequenceDiagram
    participant T as Tick, page view or webhook
    participant S as Settlement
    participant D as MongoDB
    participant C as Solana
    T->>S: A round has ended
    S->>C: List and fetch trades until 20 s past 0:00
    S->>D: Store them, ledger is complete
    S->>D: Lock the round
    S->>C: Claim creator fees
    S->>D: Add the SOL that arrived, less the 15% burn share
    S->>D: Closing price, lot caps, ranking at 0:00
    S->>C: Read the leaders' token accounts and transactions
    S->>D: Store the receipt
    S->>D: Store the signed payout
    S->>C: Send it
    C-->>S: Confirmed
    S->>D: Take the payout off the pot once, mark the round paid
```

1. **Wait.** Nothing starts until the coin's history is imported and a poll shows the ledger complete to 20 seconds past 0:00.
2. **Lock.** The round's document is inserted once. Only the instance that holds the lock works on it. A lock left behind by a crash can be taken over after 90 seconds.
3. **Claim.** Creator fees are claimed, and the SOL that really arrived is measured from the confirmed transaction. The 15% burn share is set aside in the same step that counts it.
4. **Cap the pot.** The pot can't be more than the wallet holds, less the reserve and the SOL set aside to burn.
5. **Rank.** The closing price is the time-weighted average of the last 5 minutes. Holders are judged as of 0:00, so later buys change nothing.
6. **Check the leaders.** [`audit.ts`](../src/live/audit.ts) reads what each leader holds once, right after 0:00, and every transaction on those token accounts. A plain transfer doesn't name the coin, so this is what finds it.
   - A wallet that sent tokens away, or holds less than its ledger says, drops out for good.
   - So does one that moved more than 0.1% of what it bought between its own token accounts. From a second account they could have gone anywhere unseen.
   - An address that can't be sent SOL loses its place to the next in line, because one refused transfer would fail everyone's payout.
7. **Publish the receipt.** It holds the pot, the closing prices, the wallets in line, the ones passed over, and what each winner gets ([`receipt.ts`](../src/engine/receipt.ts)).
8. **Pay.** One transaction pays every winner and the platform, with the receipt's sha256 in its memo.
9. **Book it.** Once the chain confirms it, the pot is debited, each winner's lifetime total goes up, and the round shows as paid with its Solscan link.

### Why a retry can't pay a round twice

- The payout is signed and stored **before** it is sent. Any retry, on any server, finds it and resends the same bytes. Solana runs a transaction once.
- A new payout is signed only after the old one is proven dead: the chain says it failed, or the finalized chain is past the last block it could be in and a node that far along has no record of it. An RPC refusing to send proves nothing.
- Each step is a single guarded database update: only the lock's holder can sign, and only while the round still holds that same transaction can it be marked paid, failed or rebuilt.
- The pot is debited once per round number, however often the confirmation is seen.

The test "never pays a round twice or loses track of the pot" in [`settle.test.ts`](../src/live/settle.test.ts) runs this 150 times with two instances settling at once, a chain that fails or gives half-answers, and a process that can die after any write.

### Round statuses

| Status | Meaning |
| --- | --- |
| `settling` | Locked, nothing sent yet |
| `sending` | The payout is signed and stored, and may have been sent |
| `paid` | Confirmed on chain |
| `rollover` | Nobody qualified, or the pot held less than the rules ask (`minPotSol`, 0.25 SOL for $WICK until its holders vote otherwise). It carries over. |
| `paused` | Payouts are off: a practice round. Nothing is sent. |
| `missed` | Nothing ran in time. The pot carries over. |
| `failed` | The payout couldn't be made. The pot carries over. |

## When something fails

| What goes wrong | What happens |
| --- | --- |
| The ledger isn't complete yet | The round waits. If the next round ends first, it is `missed` and the pot carries over. Only the newest ended round is paid. |
| The RPC fails before anything is signed | It costs nothing but time. The round keeps trying for ten minutes, then ends as `failed`. |
| A leader's account is buried in junk transactions | The round waits up to six minutes while they are read, each only once. If that isn't enough, the leader keeps its place and its share stays in the pot, so nobody moves up by spamming the wallet ahead. |
| The RPC has lost an old transaction on a leader's account | The round waits one minute, then does the same |
| The server stops after signing | The next trigger resends the stored transaction |
| The payout is refused or expires | It is rebuilt. At most three are signed for one round. After that nothing left the pot and it carries over. |
| Fees can't be claimed | The round still pays from the pot it has, and the reason shows in `/api/live/health` |
| The wallet holds less than the pot | That round is cut to what is there, and it is reported as urgent |
| The round length in the settings changes | Nothing settles until it is put back |
| The price has no slice of 0.01 SOL to average | The last trade sets the closing price |

[`health.ts`](../src/live/health.ts) works all of this out from the stored state. [`alerts.ts`](../src/live/alerts.ts) sends it.

## Claims

- At each round's end, and between rounds once 0.05 SOL is waiting, but never in the last 90 seconds of a round.
- A claim is signed, stored and measured like a payout, and counted once. If its result can't be read yet, it is kept and read later, never counted as zero.
- Anybody can make pump.fun release a coin's waiting fees. [`fees.ts`](../src/live/fees.ts) walks the payout wallet's transactions and adds what others released, usually within a few minutes.
- SOL somebody simply sends to the wallet is a gift. The same walk adds all of it to the pot, with no burn share, because that is a share of trading fees. Less than 0.001 SOL is ignored.
- SOL from the operator's own wallets (`PLATFORM_WALLET`, the coin's launch wallet and the never-paid list) is not a gift and never joins the pot. That is how the wallet is topped up for its costs.

## Buyback and burn

- Two sources: 15% of $WICK's own creator fees as they arrive, and 8% of each payout. Other listings burn 0% of their fees.
- It waits until `MIN_BURN_SOL` (0.2) is set aside, then swaps it through Jupiter, then burns exactly what the swap brought. Each step is stored before it is sent.
- It runs apart from payouts, so a slow swap doesn't hold winners up.
- Jupiter writes the swap transaction and the payout key signs it, so `checkSwap` in [`chain.ts`](../src/live/chain.ts) looks first:
  - the payout wallet pays and is the only signer;
  - it calls only the programs and instructions a swap needs;
  - a simulation takes no more SOL than the swap plus 0.005, brings at least a fifth of what the averaged price says, and leaves the wallet a plain wallet.
- The swap itself allows 5% slippage.
- Live mode runs one coin today, so the buyback buys that coin. Paying other listings' 8% into $WICK comes with multi-coin live mode.

## The vote

[`engine/ballot.ts`](../src/engine/ballot.ts) has the menu and the counting. [`live/vote.ts`](../src/live/vote.ts) checks votes and puts results in place.

- Holders vote on three things: how many wallets win, how the pot is split, and how long a round is. The options are a fixed menu.
- A holder's vote is a signed message, not a transaction. It weighs the tokens the wallet bought and has held for the hold time, up to 1% of the supply per wallet.
- Each voter's balance is read from the chain at a minute nobody outside can know, once every 15 minutes, and the lowest reading counts. A wallet's first vote counts after half an hour.
- Votes are counted every hour. They change something once at least 5 wallets with 1% of the supply between them have voted. The result starts with a later round, announced at least a minute ahead.
- Visitors can vote without a wallet. Their votes are shown beside the holders' and change nothing.

## Alerts for holders

Anybody can switch alerts on at the token's page, the homepage, the winners page and every payout. They reach a computer or a phone with the site closed.

- Four are sent, each once, with your place in line if you typed your wallet in:

  | When | A phone that was off gets it |
  | --- | --- |
  | The pot is 80% full, once until the next payout | Up to an hour later |
  | A round ended with a full pot and nobody in line, once until the next payout, with who a dip puts in line first | Until the next 0:00 |
  | A full pot pays in about three minutes | Until 0:00 |
  | A payout went to your wallet | Up to a day later |

- Any other round that pays nobody sends nothing.
- The minute tick sends them next to its work on the round ([`push.ts`](../src/live/push.ts)). Nothing about an alert can hold up a payout, and one that fails isn't sent again.
- What is kept: the address the browser's push service gave out, and the wallet typed in, if any. Switching alerts off deletes both. So does the push service calling the address gone, or 90 days without a visit.
- The messages are encrypted for that one browser, and the server sends to the push services of Google, Mozilla, Microsoft and Apple only ([`web-push.ts`](../src/live/web-push.ts)). The site's signing keys are made on first use and stay in the database.
- An iPhone allows them only from its Home Screen: Share, then "Add to Home Screen".

## What it costs to run

- **RPC per round:** under a hundred calls. The fee claim, checking the leaders three times, the payout and its confirmation.
- **RPC per minute:** four calls from the tick (Solana's clock, `getSignaturesForAddress` for the coin and for the payout wallet, and the coin's supply), a few to refresh the fees shown, plus one bulk call per thousand new transactions, or one call each where the RPC can't. Every five minutes, a few more to check the payout wallet. Each wallet that votes adds one every 15 minutes.
- **RPC while anyone has the site open:** about four calls every 20 seconds, to show fees not yet claimed as part of the pot.
- **Database:** the CDN caches `/api/live/state` for two seconds, so the database is asked at most about once every two seconds per region, however many people watch. Each of those reads fetches only the holders that changed. The full list is read again every 10 minutes. The chart's price points are grouped inside MongoDB. A finished round's share page and card are cached for good, and the picture of the pot (`/t/<token>/pot-card`) for a minute.
- **Hosting:** the demo runs in the browser and costs nothing beyond page loads. In live mode an open tab asks for the state:

| When | How often |
| --- | --- |
| Normally | Every 15 seconds |
| With a chart on the page and a trade in the last 3 minutes | Every 5 seconds |
| No input for 3 minutes | Once a minute |
| Just after 0:00, until the payout shows, for up to a minute | Every 1.5 seconds |
| Hidden tab | Never |

One answer is about 13 KB compressed. Rough monthly totals for tabs that ask every 15 seconds, at the Vercel Pro list prices used when this was worked out (1 TB and 10M requests included, then about $0.15/GB and $2 per million requests):

| People with the site open, on average, all month | Requests | Data | Overage, roughly |
| --- | --- | --- | --- |
| 100 | 19M | 0.2 TB | $20 |
| 1,000 | 190M | 2.3 TB | $550 |

Tabs that show a chart while the coin trades ask three times as often. Against that, real visitors leave, go idle and hide tabs. The polling cadence is set in one place, [`src/data/live-universe.ts`](../src/data/live-universe.ts).
