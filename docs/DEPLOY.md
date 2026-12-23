# Running Wicked for a real coin

The site runs in one of two modes:

| Mode | When | What it shows |
| --- | --- | --- |
| Demo | `NEXT_PUBLIC_TOKEN_MINT` is empty | Simulated pump.fun markets running the real rules in the browser. Labelled demo everywhere. |
| Live | `NEXT_PUBLIC_TOKEN_MINT` is set | The real coin: real trades, real pot, SOL payouts linked to Solscan. |

There is also a [practice run](#practice-run-on-another-coin), which follows somebody else's coin with a pretend pot.

Everything below is set in Vercel (Project > Settings > Environment Variables), then takes a redeploy. [`.env.example`](../.env.example) lists every variable. Never put a value in a committed file.

1. [Make the payout wallet](#1-make-the-payout-wallet)
2. [Launch the coin](#2-launch-the-coin)
3. [Set the variables](#3-set-the-variables)
4. [Point the trade feed at the site](#4-point-the-trade-feed-at-the-site)
5. [Start the minute tick](#5-start-the-minute-tick)
6. [Practise, check, then switch payouts on](#6-practise-check-then-switch-payouts-on)
7. [Hear about it when something breaks](#7-hear-about-it-when-something-breaks)

## 1. Make the payout wallet

Use a new wallet that does nothing else. There are two ways:

- **In a wallet app.** Export its private key (base58), paste it into `PAYOUT_WALLET_PRIVATE_KEY`, and never connect the wallet to a site.
- **On a machine you trust.** Run this from the repo's folder in PowerShell, after `npm ci`. It saves the key to a file, prints only the address, and refuses to overwrite a file that is already there:

```powershell
node -e "const k=require('@solana/web3.js').Keypair.generate(); require('fs').writeFileSync(process.argv[1], JSON.stringify([...k.secretKey]), {flag:'wx'}); console.log('Payout wallet address:', k.publicKey.toBase58())" "$env:USERPROFILE\wicked-payout.json"
```

On macOS or Linux, use `"$HOME/wicked-payout.json"` as the last part.

Then:

- Put the address it prints in `NEXT_PUBLIC_PAYOUT_WALLET` and in the coin's fee split.
- Paste the contents of the file (a JSON byte array) into `PAYOUT_WALLET_PRIVATE_KEY` in Vercel.
- **Keep one offline backup** (a password manager, or a USB stick you put away), then delete the file. Vercel may never show the key again. Whoever loses it loses the pot, plus every future fee once the split is locked.
- It is a hot wallet. Beyond that one backup, its key should live only in Vercel.
- Fund it with about 0.05 SOL for network fees and rent. Once live, top it up only from `PLATFORM_WALLET` or the launch wallet: SOL from anywhere else is counted as a gift to the pot.

## 2. Launch the coin

- Launch on pump.fun **quoted in SOL**, with cashback and holder rewards **off**. Those modes send creator fees somewhere Wicked can't claim from, and `/api/live/status` says so.
- Launch from a throwaway wallet that will never buy the coin. It is found in the coin's first transaction, and never shown in line or paid. Any other wallet of yours that buys goes in `TOPBLAST_EXCLUDE`.
- A Mayhem-mode coin has a supply of 2 billion. The site reads the supply from the chain, but assumes 1 billion until it has.
- Decide how fees reach the payout wallet:

| Route | How | Who holds what |
| --- | --- | --- |
| Fee split (recommended) | In pump.fun's creator fee sharing, give the payout wallet 100%, or the share you choose. To make it permanent, revoke the split's admin, so nobody can change it. | You keep the creator key. Wicked only holds the payout wallet's key. |
| Creator wallet | Launch from the payout wallet itself. A creator's fees pool across all of its coins, so use it for this coin only. | The payout key is also the creator key, so creator control sits behind a hot key. Only for a throwaway launch. |

On the fee-split route the coin's on-chain creator is the split's account, not the wallet you launched from:

- The launch wallet is read from the coin's first transaction and shown as `neverPaid` in `/api/live/status`.
- If it can't be read, naming it in `TOPBLAST_EXCLUDE` becomes a blocker, and no round is paid without it.
- `feeRoute` on the status page shows which route it found, and whether the split is locked.

**Leave the claiming to Wicked.** Fees you collect yourself with the payout wallet, on pump.fun for example, are treated as yours and never reach the pot. Fees anybody else releases to the wallet are added to the pot within a few minutes.

## 3. Set the variables

### The coin (public, fixed when the site is built)

| Variable | What it does |
| --- | --- |
| `NEXT_PUBLIC_TOKEN_MINT` | Switches the site to live. The address only, not a pump.fun link. |
| `NEXT_PUBLIC_TOKEN_NAME`, `_TICKER`, `_SLUG`, `_TAGLINE` | What the site calls the coin. Defaults: "Wicked", "WICK", "wick" and the platform tagline. Set them to match the coin as launched. |
| `NEXT_PUBLIC_PAYOUT_WALLET` | Shows the payout wallet's address on How it works, so anyone can check payouts on Solscan. `/api/live/status` flags it if it doesn't match the key. |

### Needed for payouts (server only)

| Variable | What it does |
| --- | --- |
| `MONGODB_URI`, optional `MONGODB_DB` | The trade ledger and rounds. Collections start with `v2_` and are scoped by mint. Atlas's free tier caps operations per second: fine for setup and a quiet coin, so move to a paid tier before a busy launch. |
| `SOLANA_RPC_URL` | Reading trades, fee claims, on-chain checks and payouts. Paste the whole address, starting with `https://`: anything else turns payouts off. Without it no round can settle. See step 4 for which one. |
| `PAYOUT_WALLET_PRIVATE_KEY` | Claims fees and pays winners. Base58 or a JSON byte array. |
| `CRON_SECRET` | Any long random value. Vercel's cron sends it to `/api/live/tick` every minute. |
| `PAYOUTS_ENABLED` | `true` sends payouts. Anything else makes every round a practice round. Leave it off until step 6. |

### Optional (server only)

| Variable | Default | What it does |
| --- | --- | --- |
| `TOPBLAST_LISTING` | the default rules | How the coin rewards holders, as JSON. See [below](#reward-settings). |
| `TOPBLAST_EXCLUDE` | none | Wallets never shown in line or paid, such as team wallets. Addresses separated by commas. The launch wallet is found and left out by itself. |
| `PLATFORM_WALLET` | stays in the payout wallet | Where the platform's 4% of each payout goes. A public address, never a key. Anything that isn't a Solana address turns payouts off. |
| `HELIUS_WEBHOOK_SECRET` | off | Accepts trades from a Helius webhook. Only needed if the RPC can't fetch in bulk (step 4). |
| `ALERT_WEBHOOK_URL`, or `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` | off | Tells you when something fails (step 7). A Discord or Slack incoming webhook, or a Telegram bot and the chat it writes to. |
| `MIN_BURN_SOL` | 0.2 | SOL set aside before a buyback runs, so swap and network fees stay a sliver of what is burned. |
| `BURN_ENABLED` | `true` | `false` pauses the buyback. The SOL stays set aside in the payout wallet and is never paid out as part of the pot. |
| `MIN_PAYOUT_SOL` | 0.01 | A smaller pot isn't paid out and carries over. The token's own rules can ask for more (`minPot`, which $WICK's holders vote on); the higher of the two counts. |
| `PAYOUT_RESERVE_SOL` | 0.02 | SOL in the payout wallet that is never paid out. |
| `PRIORITY_FEE_MICROLAMPORTS` | 200000 | Priority fee for the payout wallet's transactions, per compute unit. |
| `SOLANA_HISTORY_RPC_URL` | `SOLANA_RPC_URL` | Reads transactions from another RPC than the rest. |
| `RPC_CONCURRENCY` | 12 | Transactions fetched at once where bulk fetching isn't available. |
| `JUPITER_API_URL`, `JUPITER_API_KEY` | Jupiter's lite API, no key | Where buybacks get their swap. |
| `NEXT_PUBLIC_PRACTICE_MINT`, `_NAME`, `_TICKER` | off | A [practice run](#practice-run-on-another-coin). Ignored as soon as `NEXT_PUBLIC_TOKEN_MINT` is set. |
| `PRACTICE_TEST_PAYOUT` | off | `true` allows one real payout of 0.01 SOL during a practice run. |

A number outside its allowed range is ignored and the default is used. The ranges are in [`src/live/config.ts`](../src/live/config.ts).

Settings for other projects' coins (`LISTINGS_OPEN`, `LISTING_WALLET_SEED` and the rest) are in [LISTINGS.md](LISTINGS.md).

### Reward settings

`TOPBLAST_LISTING` is JSON, for example `{"winners":5,"split":"balanced"}`. Values are plain numbers, except `split`.

| Key | Allowed | Default |
| --- | --- | --- |
| `winners` | 1, 2, 3, 5, 10 | 3 |
| `split` | `"top"`, `"balanced"`, `"even"` | `"top"` (60/25/15) |
| `roundMinutes` | 15, 30, 60 | 15 |
| `holdMinutes` | 15, 30, 60 | 15 |
| `minBalance` | 1000, 100000, 1000000 | 1000 |
| `minPot` | 0, 0.1, 0.25, 0.5, 1 | 0 (a pot of any size pays) |

$WICK's own defaults differ in two: 10 `winners` (`"top"` is then 28/18/13/10/8/7/5/4/4/3) and a `minPot` of 0.25.

- Anything off that list turns payouts off. `/api/live/status` says why under `listingErrors`.
- **Set it in the same deploy as `NEXT_PUBLIC_TOKEN_MINT`**, and check `listingErrors` before sharing the site. The first live request fixes the round length, even from an invalid listing, which falls back to 15 minutes.
- Changing `roundMinutes` after that stops payouts until it is put back.
- Before any round has paid, a wrong length can be reset: delete this mint's `v2_meta` document and its `v2_rounds` documents, then redeploy.
- Once the coin is live, a holder vote can change `winners`, `split`, `roundMinutes` and `minPot`. See [the vote](ARCHITECTURE.md#the-vote).

## 4. Point the trade feed at the site

Trades are read from the RPC every minute (the tick), about every ten seconds while someone has the site open, and right after 0:00. Rounds wait until every transaction up to 0:00 has been looked at, so how fast they can be read matters. Anybody can name a coin in thousands of empty transactions a minute.

| RPC | How it reads | Keeps up with |
| --- | --- | --- |
| Helius, Developer plan or higher | In bulk with `getTransactionsForAddress`: up to 1,000 whole transactions per call, for the price of 10 to 100 credits | Tens of thousands of transactions a minute |
| Anything else | One by one, `RPC_CONCURRENCY` at a time | A few thousand a minute, if its rate limit allows |

- Use a paid RPC that keeps Solana's full history. Many free ones keep a few days, and no round is paid until the coin's first transaction has been read.
- `/api/live/status` says how it is reading, under `reading`.
- If it isn't in bulk, set up a webhook before switching payouts on. In Helius: type **raw**, account = your mint, URL `https://<site>/api/live/webhook`, auth header = `HELIUS_WEBHOOK_SECRET`.
- Helius charges a credit for every transaction a webhook delivers, spam included. With bulk reading it costs more than it brings, so leave it off.

## 5. Start the minute tick

`vercel.json` already calls `/api/live/tick` every minute, and Vercel sends the `CRON_SECRET` header itself. This needs Vercel Pro: on Hobby, a deploy with this cron fails.

On Hobby, delete `vercel.json` and use another scheduler, such as cron-job.org, a Cloudflare Worker cron trigger or Render cron. Not GitHub Actions, which runs at most every 5 minutes and often late.

```
GET https://<site>/api/live/tick
Authorization: Bearer <CRON_SECRET>
```

- While the site is a demo, the tick does nothing.
- It answers at once and works afterwards, so a scheduler with a short timeout is fine. Its answer says what the previous tick did.
- What a tick does is listed in [ARCHITECTURE.md](ARCHITECTURE.md#what-sets-things-off).

## 6. Practise, check, then switch payouts on

Open `https://<site>/api/live/status`. It lists which settings were found, the payout wallet's public address, its SOL balance, the fee route, and `blockers`. It never shows a secret.

1. While payouts are off, every round is a **practice round**. The same code picks the winners from the real trades, checks their balances on chain, stores the round's receipt and shows who it would have paid. Nothing is claimed, sent or taken from the pot.
2. Watch a few on the coin's Payouts page and see that the winners make sense.
3. Wait for `blockers` to be empty and `readyToEnable` to be true. `ready` stays false until payouts are on, by design.
4. Set `PAYOUTS_ENABLED=true`, redeploy, and check that `ready` is true.

## 7. Hear about it when something breaks

- **Set an alert channel** (`ALERT_WEBHOOK_URL` or the `TELEGRAM_*` pair). The tick sends each problem once, then every six hours while it lasts: a round that failed or is late, fees that can't be claimed, a payout wallet running out of SOL, a ledger that stopped updating, a wrong setting.
- **Point an uptime monitor** (UptimeRobot, Better Stack) at `https://<site>/api/live/health`. It answers 503 with the reasons when something urgent is wrong. This is what catches the tick itself stopping, which the tick can't report.
- **Set a spend limit** under Settings > Billing > Spend Management in Vercel, so a traffic spike pauses the site instead of running up a bill. See [what it costs](ARCHITECTURE.md#what-it-costs-to-run).

## Practice run on another coin

To watch the rules work on real trades before launching, leave `NEXT_PUBLIC_TOKEN_MINT` empty and point `NEXT_PUBLIC_PRACTICE_MINT` (with `_NAME` and `_TICKER`) at any busy pump.fun coin. Setting `NEXT_PUBLIC_TOKEN_MINT` later ends the practice run by itself. Until then, `launch` in `/api/live/status` checks what the real launch will need.

- Rounds settle through the same code as real ones, with a stand-in for the payout wallet ([`src/live/practice.ts`](../src/live/practice.ts)). Settlement never gets the payout key, so no round can pay.
- `PRACTICE_TEST_PAYOUT=true` allows one exception, to prove the last step on mainnet ([`src/live/testpay.ts`](../src/live/testpay.ts)). After the next round with winners, the payout wallet really sends them 0.01 SOL in total, and the site links to the transaction. It happens once, whatever the setting says afterwards. The wallet needs about 0.0115 SOL.
- The pot is what the coin's trades would have brought in: the creator fee each trade paid, split the way a listed coin's would be.
- Every page carries a banner that says whose coin it is, that the pot is pretend, and not to buy it. Its pages ask search engines not to list them.
- Its records are marked as pretend. If the same coin is later set up for real, payouts stay off until those records are cleared.
