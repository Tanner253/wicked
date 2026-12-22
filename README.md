# Wicked ($WICK)

**Got wicked? Get paid.** Demo: https://gotwicked.fun

Called TopBlast until 22 December 2026, so some setting names keep their `TOPBLAST_` prefix.

Trading fees fill a pot. Every round it pays the holders furthest below (up to three by default) their counted average buy, as long as they never sold or sent tokens away.

The site runs in one of two modes:

| Mode | When | What it shows |
| --- | --- | --- |
| Demo | `NEXT_PUBLIC_TOKEN_MINT` is empty | Simulated pump.fun markets running the real rules in the browser. Labelled demo everywhere. |
| Live | `NEXT_PUBLIC_TOKEN_MINT` is set | The real token: real trades, real pot, real SOL payouts linked to Solscan. |

## Layout

| Path | What it is |
| --- | --- |
| `src/engine/` | The rules, ledger, ranking and pot split. Pure functions shared by the demo and live mode. |
| `src/engine/pump/` | Decoders for pump.fun curve and PumpSwap trade events, tested against real mainnet transactions. |
| `src/demo/` | The simulated market: a bonding curve, a seeded RNG and a cast of traders. |
| `src/live/` | Live mode: transaction parser, ledger, rounds, settlement, Solana and MongoDB. |
| `src/data/` | What pages read: the demo universe or the live feed, behind one interface. |
| `src/app/api/live/` | `webhook` (trades in), `tick` (scheduler), `state` (what pages poll), `wallet/<address>` (one wallet's place), `status` (setup check), `health` (uptime check). |

## Commands

```bash
npm run dev        # http://localhost:3000 (the repo's launch config uses 3100)
npm test           # vitest
npm run typecheck
npm run build
```

`TEST_MONGODB_URI=<a test cluster> npm test` also runs the store contract and all of settlement against MongoDB, in a randomly named database that the tests drop afterwards. Never point it at production.

`REHEARSE_MINT=<a real pump.fun coin> npx vitest run src/live/rehearsal.test.ts` imports that coin's trades from mainnet, works out a practice round on them and simulates a payout. It checks the biggest holders against their real balances, and uses the reward settings in `TOPBLAST_LISTING`. It reads only: nothing is signed with a real key and nothing is sent. Pick a coin with a few hundred transactions, or set `SOLANA_RPC_URL` to a paid RPC.

## Going live

Everything below is set in Vercel (Project > Settings > Environment Variables), then redeploy. `.env.example` lists every variable.

### 0. Make the payout wallet

Use a new wallet that does nothing else. Either make it in a wallet app, paste its exported private key (base58) into `PAYOUT_WALLET_PRIVATE_KEY`, and never connect it to a site. Or run this on a machine you trust, in PowerShell from this folder (after `npm install`). It saves the key to a file, prints only the address, and refuses to overwrite a key that is already there:

```powershell
node -e "const k=require('@solana/web3.js').Keypair.generate(); require('fs').writeFileSync(process.argv[1], JSON.stringify([...k.secretKey]), {flag:'wx'}); console.log('Payout wallet address:', k.publicKey.toBase58())" "$env:USERPROFILE\wicked-payout.json"
```

- The address it prints goes in `NEXT_PUBLIC_PAYOUT_WALLET` and in the coin's fee split.
- Paste the contents of the file (a JSON byte array) into `PAYOUT_WALLET_PRIVATE_KEY` in Vercel.
- **Keep one offline backup** (a password manager, or a USB stick you put away), then delete the file. Vercel may never show the key again, and whoever loses it loses the pot, plus every future fee once the split is locked.
- It is a hot wallet: beyond that one backup, its key should live only in Vercel.

### 1. Launch the coin

- Launch on pump.fun **quoted in SOL**, with cashback and holder rewards **off**: those modes send creator fees somewhere Wicked can't claim from.
- Launch from a throwaway wallet that will never buy the coin. It is found in the coin's first transaction, and never shown in line or paid. Any other wallet of yours that buys goes in `TOPBLAST_EXCLUDE` (step 2).
- Decide how fees reach the payout wallet:

| Route | How | Who holds what |
| --- | --- | --- |
| Fee split (recommended) | In pump.fun's creator fee sharing, give the payout wallet 100% (or your chosen share). To make it permanent, revoke the split's admin, so nobody can change it. | You keep the creator key. Wicked only holds the payout wallet's key. |
| Creator wallet | Launch from the payout wallet itself. A creator's fees pool across all of its coins, so use it for this coin only. | The payout key is also the creator key: creator control sits behind a hot key. Only for a throwaway launch. |

On the fee-split route the coin's on-chain creator is the split's account, not the wallet you launched from, so the launch wallet is read from the coin's first transaction (`neverPaid` in `/api/live/status`). If it can't be, naming it in `TOPBLAST_EXCLUDE` becomes a blocker, and no round is paid without it. The status page shows which route it found (`feeRoute`), and whether the split is locked.

### 2. Set the variables

| Variable | Needed for |
| --- | --- |
| `NEXT_PUBLIC_TOKEN_MINT` | Switching the site to live. The address only, not a pump.fun link. Public, inlined at build. |
| `NEXT_PUBLIC_TOKEN_NAME`, `_TICKER`, `_SLUG`, `_TAGLINE` | What the site calls the token. Defaults "Wicked", "WICK", "wick" and the platform tagline: set them to match the coin as launched. |
| `NEXT_PUBLIC_PAYOUT_WALLET` | Showing the payout wallet's address on How it works, so anyone can check payouts on Solscan. Public. `/api/live/status` flags it if it doesn't match the key below. |
| `MONGODB_URI` (+ optional `MONGODB_DB`) | The trade ledger and rounds. v2 uses its own `v2_` collections, scoped by mint. Atlas's free tier caps operations per second: fine for setup and a quiet coin, so move to a paid tier before a busy launch. |
| `SOLANA_RPC_URL` | Backfill, fee claims, on-chain checks, payouts. Use a paid RPC that keeps Solana's full history (many free ones keep a few days). Best: Helius on its Developer plan or higher, whose `getTransactionsForAddress` returns up to a thousand transactions per call (step 3). Paste the whole address, starting with `https://`: anything else turns payouts off. Without it no round can settle: only a poll shows that no trade is missing. |
| `HELIUS_WEBHOOK_SECRET` | Accepting trades from a Helius webhook. Only needed if the RPC can't fetch in bulk (step 3). |
| `SOLANA_HISTORY_RPC_URL`, `RPC_CONCURRENCY` | Optional. Reading transactions from another RPC than the rest, and how many are fetched at once where bulk fetching isn't available (default 12). |
| `NEXT_PUBLIC_PRACTICE_MINT`, `_NAME`, `_TICKER` | Following somebody else's coin without a wallet, to rehearse (see "Practice run" below). Ignored as soon as `NEXT_PUBLIC_TOKEN_MINT` is set. |
| `PRACTICE_TEST_PAYOUT=true` | One real payout of 0.01 SOL during a practice run (see "Practice run" below). |
| `PAYOUT_WALLET_PRIVATE_KEY` | Claiming fees and paying winners. Base58 or a JSON byte array. |
| `CRON_SECRET` | Any long random value. Vercel's cron sends it to `/api/live/tick` every minute (step 4). |
| `PAYOUTS_ENABLED=true` | Actually sending payouts. Until then every round is a practice round (step 5). Leave it off until `/api/live/status` shows `readyToEnable: true` (step 5). |
| `PLATFORM_WALLET` | Optional. Where the platform's 4% of each payout goes: a public address, never a key. Unset, it stays in the payout wallet. Anything that isn't a Solana address turns payouts off. |
| `ALERT_WEBHOOK_URL`, or `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` | Telling you when something fails (step 6). A Discord or Slack incoming webhook, or a Telegram bot and the chat it writes to. |
| `TOPBLAST_EXCLUDE` | Wallets never shown in line or paid, such as team wallets. Addresses separated by commas. The wallet that launched the coin is found in the coin's first transaction and left out by itself. |
| `TOPBLAST_LISTING` | Optional. How the token rewards holders, as JSON, e.g. `{"winners":5,"split":"balanced"}`. Keys and allowed values: `winners` 1, 2, 3, 5 · `split` "top", "balanced", "even" · `roundMinutes` 15, 30, 60 · `holdMinutes` 15, 30, 60 · `minBalance` 1000, 100000, 1000000. Values are plain numbers except `split`. Unset means the defaults (3 winners, top-heavy 60/25/15, 15-minute rounds, 15-minute hold, 1,000-token minimum bag). Anything off that list turns payouts off, and `/api/live/status` shows why under `listingErrors`. |

**Set `TOPBLAST_LISTING` in the same deploy as `NEXT_PUBLIC_TOKEN_MINT`**, and check `listingErrors` in `/api/live/status` before sharing the site. The first live request fixes the round length, even from an invalid listing (which falls back to 15 minutes). Changing `roundMinutes` after that stops payouts until it is put back. Before any round has paid, a wrong length can be reset by deleting this mint's `v2_meta` document and its `v2_rounds` documents, then redeploying.

A buyback waits until `MIN_BURN_SOL` (default 0.2) has been set aside, so swap and network fees stay a sliver of what is burned. `BURN_ENABLED=false` pauses it: the SOL stays set aside in the payout wallet and is never paid out as part of the pot.

Fund the payout wallet with about 0.05 SOL for fees and rent. `PAYOUT_RESERVE_SOL` (default 0.02) is never paid out.

### 3. Point the trade feed at the site

Trades are read from the RPC: every minute (the tick), about every ten seconds while someone has the site open, and right after 0:00. Rounds wait until every transaction up to 0:00 has been looked at, so how fast they can be read matters. Anybody can name a coin in thousands of empty transactions a minute.

| RPC | How it reads | Keeps up with |
| --- | --- | --- |
| Helius, Developer plan or higher | In bulk: up to 1,000 whole transactions per call, for the price of 10 to 100 credits | Tens of thousands of transactions a minute |
| Anything else | One by one, `RPC_CONCURRENCY` at a time | A few thousand a minute, if its rate limit allows |

`/api/live/status` says which one it is under `reading`. If it isn't bulk, also set up a webhook before switching payouts on: in Helius, type **raw**, account = your mint, URL `https://<site>/api/live/webhook`, auth header = `HELIUS_WEBHOOK_SECRET`. Helius charges a credit for every transaction a webhook delivers, spam included, so with bulk reading it costs more than it brings.

### 4. The minute tick

`vercel.json` already calls `/api/live/tick` every minute, and Vercel sends the `CRON_SECRET` header itself, so there is nothing to set up. This needs Vercel Pro: on Hobby, a deploy with this cron fails. There, delete `vercel.json` and use another scheduler (cron-job.org, a Cloudflare Worker cron trigger or Render cron, not GitHub Actions, which runs at most every 5 minutes and often late):

```
GET https://<site>/api/live/tick
Authorization: Bearer <CRON_SECRET>
```

While the site is a demo the tick does nothing.

Each tick imports missed trades, adds creator fees somebody else released to the pot, pays any round that has ended, runs the buyback and burn, checks the leaders' token accounts shortly before 0:00, and sends alerts. It answers at once and works afterwards, so a scheduler with a short timeout is fine; its answer says what the previous tick did. A round waits 20 seconds after 0:00, until a poll shows that every trade up to 0:00 is stored, and is then paid by whichever comes first: the tick, a page view or a webhook delivery.

### 5. Practise, check, then switch payouts on

Open `https://<site>/api/live/status`. It lists which settings were found, the payout wallet's public address, its SOL balance, the fee route, and `blockers`. It never shows a secret.

- `ready` is false until payouts are on, by design.
- While payouts are off, every round is a **practice round**: the same code picks the winners from the real trades, checks their balances on chain, publishes the round's receipt and shows who it would have paid. Nothing is claimed, sent or taken from the pot. Watch a few on the token's Payouts page and see that the winners make sense.
- Wait for `blockers` to be empty and `readyToEnable` to be true. Then set `PAYOUTS_ENABLED=true`, redeploy, and check that `ready` is true.

### Practice run on another coin

To watch the rules work on real trades before launching, leave `NEXT_PUBLIC_TOKEN_MINT` empty and point `NEXT_PUBLIC_PRACTICE_MINT` (with `_NAME` and `_TICKER`) at any busy pump.fun coin. Setting `NEXT_PUBLIC_TOKEN_MINT` later ends the practice run by itself. Until then `launch` in `/api/live/status` checks what the real launch will need:

- Rounds settle through the same code as real ones, with a stand-in for the payout wallet (`src/live/practice.ts`). Settlement never gets the payout key, so no round can pay.
- `PRACTICE_TEST_PAYOUT=true` allows one exception, to prove the last step on mainnet (`src/live/testpay.ts`): after the next round with winners, the payout wallet really sends them 0.01 SOL in total. It happens once, whatever the setting says afterwards. The wallet needs about 0.0115 SOL. The site then links to the transaction.
- The pot is what the coin's trades would have brought in: the creator fee each trade paid, split the way $WICK's would be.
- Every page carries a banner: whose coin it is, that the pot is pretend, and not to buy it. Its pages ask search engines not to list them.
- Its records are marked as pretend. If the same coin is later set up for real, payouts stay off until those records are cleared.

### 6. Hear about it when something breaks

- Set an alert channel (the `ALERT_WEBHOOK_URL` or `TELEGRAM_*` variables above). The tick sends each problem once, then every six hours while it lasts: a round that failed or is late, fees that can't be claimed, a payout wallet running out of SOL, a ledger that stopped updating, a wrong setting.
- Point a free uptime monitor (UptimeRobot, Better Stack) at `https://<site>/api/live/health`. It answers 503 with the reasons when something urgent is wrong. This is what catches the tick itself stopping, which the tick can't report.

## How a payout works

1. Rounds sit on the wall clock: 15-minute rounds end at :00, :15, :30 and :45 UTC.
2. At 0:00 the first trigger locks the round, claims creator fees, and measures the SOL that actually arrived. The fee burn is set aside in the same step that counts it.
3. The leaders are checked on chain: every transaction on every token account they hold tokens in, and what those accounts hold now. Plain transfers don't name the coin, so they never show up on its own transaction list, and this is what finds them. A wallet that sent tokens away, or holds less than its ledger says, drops out for good. So does one that moved more than 0.1% of what it bought between token accounts of its own: from a second account they could have gone anywhere unseen. What they hold is read once, right after 0:00. If somebody buries a leader's account in junk transactions, the round waits up to six minutes while they are read (each is read only once). If that isn't enough, the leader keeps its place and its share stays in the pot, so nobody moves up by spamming the wallet ahead.
4. The round's **receipt** is stored: the pot, the closing prices, the wallets in line and passed over, and what each winner gets. The round's page can rerun the rules over it in the visitor's browser.
5. One transaction pays every winner and the platform share, with the receipt's sha256 in its memo. It is signed and stored before it is sent, so a retry resends the same transaction and a round can never be paid twice. A new one is signed only once the old one is proven never to have landed. An RPC that fails before anything is signed costs nothing but time: the round keeps trying for ten minutes.
6. The round shows as paid when the chain confirms it, with its Solscan link. If it is refused or expires it is rebuilt a few times; after that nothing left the pot and it carries over.
7. The burn is spent separately, once `MIN_BURN_SOL` has built up: a Jupiter buyback, then a burn of exactly what was bought.

## Where the SOL goes

| Step | Share | Goes to |
| --- | --- | --- |
| A creator fee arrives, on $WICK | 15% | Set aside to buy $WICK and burn it (`WICK_FEE_BURN_PCT`). Other listings: 0% |
| | the rest | The pot |
| A round pays | 88% | The holders in line |
| | 8% | Set aside to buy $WICK and burn it |
| | 4% | The platform (`PLATFORM_WALLET`) |

- A round pays out at most 99% of the pot. The rest, empty places and anything over what a winner is down stay in it.
- The shares live in `src/engine/rules.ts`, and every page reads them from there. A listing can't change them.
- Live mode runs one coin today, so the buyback buys that coin. Paying other listings' 8% into $WICK comes with multi-coin live mode.

## What it costs to run

- RPC per round: under a hundred calls (the fee claim, checking the leaders three times, the payout and its confirmation).
- RPC per minute: three calls from the tick (Solana's clock, then `getSignaturesForAddress` for the coin and for the payout wallet), plus one bulk call per thousand new transactions (or one call each where the RPC can't). Every five minutes, a few more to check the payout wallet.
- RPC while anyone has the site open: about four calls every 20 seconds, to show fees not yet claimed as part of the pot.
- Database: pages poll `/api/live/state`, which the CDN caches for two seconds, so the database is asked at most about once every two seconds per region, however many people watch. Each of those reads fetches only the holders that changed since the last one (the full list is re-read every 10 minutes), and the chart's price points are bucketed inside MongoDB. A finished round's share page and card are cached for good.
- Hosting: the demo runs in the browser and costs nothing beyond page loads. In live mode every open tab asks for the state every 15 seconds (once a minute when idle, never while hidden, every 1.5 seconds just after 0:00 until the payout shows). One answer is about 12 KB compressed. Rough monthly totals at Vercel Pro list prices (1 TB and 10M requests included, then about $0.15/GB and $2 per million requests):

| People with the site open, on average, all month | Requests | Data | Overage, roughly |
| --- | --- | --- | --- |
| 100 | 19M | 0.2 TB | ~$20 |
| 1,000 | 190M | 2.3 TB | ~$550 |

  These are upper bounds: real visitors leave, go idle and hide tabs. Set a spend limit under Settings → Billing → Spend Management in Vercel so a traffic spike pauses the site instead of running up a bill. The polling cadence is set in one place, `src/data/live-universe.ts`.

## Known limits

- **Custody.** The pot sits in a hot wallet whose key is a Vercel variable. Whoever holds that key can move the pot. Keep only the pot in it.
- **Receipts prove the rules, not the trades.** They show that these holders and prices give these winners. That the holders and prices are true is checked against the coin's trades on Solana.
- **Launch as a normal coin, paired with SOL.** Fees can't be claimed from a coin paired with another token, or one that pays its fees as cashback or holder rewards: `/api/live/status` says so. A Mayhem-mode coin has a supply of 2 billion, and the site's market cap assumes 1 billion.
- **Moving tokens between your own token accounts** counts as sending them, past 0.1% of what the wallet ever bought (so tidying up a speck somebody sent you is fine). Ordinary wallets keep a coin in one account.
- **Rounds can be slowed down.** Somebody willing to pay for tens of thousands of junk transactions, or lock up SOL in hundreds of token accounts, can make a round wait up to six minutes, and at worst keep a leader's share in the pot for that round. They can't win by it, and other winners get no more.
- **Buys through programs that keep the tokens** (some trading bots hold them in their own vault) count as sent away: the buyer's wallet never held them, so it can't be paid. An address a program controls, such as a multisig, can't be paid either.
- **Only pump.fun's curve and the coin's official PumpSwap pool set prices.** Anyone can open another pool and trade with themselves at any price, so tokens bought there count as received: no cost, no loss.
- **Claiming fees by hand.** Fees you collect yourself with the payout wallet, on pump.fun for example, are treated as yours and never reach the pot. Leave the claiming to Wicked. Fees anyone else releases to the wallet are added to the pot within a few minutes.
- **`npm audit`** reports advisories in packages that `@solana/web3.js` and pump.fun's SDK bring in, with no compatible fixed versions. Recheck when either is updated.
