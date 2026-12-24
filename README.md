<img src="public/brand/banner.webp" width="1500" alt="Wicked. Got wicked? Get paid.">

# Wicked ($WICK)

[![CI](https://github.com/Tanner253/wicked/actions/workflows/ci.yml/badge.svg)](https://github.com/Tanner253/wicked/actions/workflows/ci.yml)

Creator fees fill a pot. When a 15-minute round ends, the pot pays SOL to the holders furthest below their average buy, as long as they never sold or sent tokens away.

- **Site:** [gotwicked.fun](https://gotwicked.fun), live on Solana mainnet since 22 December 2026
- **Rules in plain words:** [How it works](https://gotwicked.fun/how-it-works)
- **Every round, paid or not:** [Payouts](https://gotwicked.fun/t/wick/payouts). The first one paid two holders: [round 6](https://gotwicked.fun/t/wick/payouts/6), [transaction](https://solscan.io/tx/4CmVG6QPCyBcvh7YGweJPpYipLcV6JTp7bW8nPCtabuc987KpWTJLrbAwk7Xn2fPNySFtXHVA1L8okCP4WeG5LJJ)
- **Coin:** `7n6ZLMw5reZoFkhsjxVd5pjEw3d23EYpsZ7DTxCApump` on [pump.fun](https://pump.fun/coin/7n6ZLMw5reZoFkhsjxVd5pjEw3d23EYpsZ7DTxCApump) and [Solscan](https://solscan.io/token/7n6ZLMw5reZoFkhsjxVd5pjEw3d23EYpsZ7DTxCApump)
- **X:** [@WickedPF](https://x.com/WickedPF)

No outside audit has been done yet. You're invited to do your own: start with [SECURITY.md](SECURITY.md).

## How a round works

1. Every trade on the coin pays a pump.fun creator fee. The coin's fee split sends it to the payout wallet.
2. Rounds end on the clock: :00, :15, :30 and :45 UTC.
3. The round waits until every trade up to 0:00 is stored, then takes the closing price: the average of the last 5 minutes.
4. Every holder is checked against the eight rules below. Those who pass are ranked by how far, in percent, they are below their counted average buy. Ties go to the bigger loss in SOL.
5. The leaders' token accounts are checked on chain, to find tokens that left without a trade.
6. The round's receipt is stored, and one transaction pays every winner in SOL with the receipt's hash in its memo.
7. If nobody qualifies, or the pot holds less than 0.25 SOL, nothing is sent and the pot rolls over and grows. A round with wallets in line and a pot that isn’t full ends with a practice finish: who a full pot would have paid. $WICK holders can vote for another minimum.

```mermaid
flowchart LR
  T["Trades on pump.fun and PumpSwap"] -->|"creator fees, SOL"| W["Payout wallet"]
  T -->|"trade events"| L["Trade ledger"]
  W -->|"85% of fees"| P["Pot"]
  W -->|"15% of fees"| B["Set aside to buy WICK and burn it"]
  L --> R["At 0:00: price, rank, check on chain, receipt"]
  P --> R
  R -->|"88% of the payout"| H["Winners"]
  R -->|"8%"| B
  R -->|"4%"| F["Platform"]
  R -->|"what isn't paid"| P
```

## Where the SOL goes

| Step | Share | Goes to |
| --- | --- | --- |
| A creator fee arrives | 15% | Set aside to buy $WICK and burn it |
| | 85% | The pot |
| A round pays | 88% | The winners, up to 10, first place the most |
| | 8% | Set aside to buy $WICK and burn it |
| | 4% | The platform |

- A round pays out at most 99% of the pot. The rest stays in it, and so do empty places and anything over what a winner is down.
- The shares are set in [`src/engine/rules.ts`](src/engine/rules.ts) and [`src/engine/listing.ts`](src/engine/listing.ts). The site and the payouts read them from there, and a listing can't change them, apart from how the winners' part is split.

## The rules

A wallet needs all eight. The two marked permanent can't be undone.

| # | Rule | Detail |
| --- | --- | --- |
| 1 | Bought on the market | On pump.fun's curve or the coin's official PumpSwap pool. Tokens you were sent don't count. |
| 2 | Never sold | Permanent. |
| 3 | Never sent tokens away | Permanent. |
| 4 | Holds at least 1,000 tokens | |
| 5 | Held 15 minutes | From the first buy. A newer buy counts once it is 15 minutes old. |
| 6 | Price below its counted average buy | Each buy counts at the lower of what it paid and the average price over the 15 minutes after it. |
| 7 | Down at least 0.05 SOL | On counted buys, after what it was already paid. Over its life a wallet is never paid more than its counted loss. |
| 8 | Didn't win the last round | Winners sit one round out. |

- $WICK holders can vote on the number of winners (1, 2, 3, 5 or 10), the split, the round length (15, 30 or 60 minutes) and the smallest pot that pays (any size, 0.1, 0.25, 0.5 or 1 SOL). $WICK starts with 10 winners, 28/18/13/10/8/7/5/4/4/3, 15 minutes and 0.25 SOL. Visitors to the site had picked the 10 winners in the unsigned vote. The [token's page](https://gotwicked.fun/t/wick) shows what is in force.
- The eight rules, the burn and the platform share can't be voted on.
- Never paid: the wallet that launched the coin, the payout wallet, the platform wallet and any wallet named as the team's.

## Check it yourself

| What | How |
| --- | --- |
| The pot and every transaction | The payout wallet, [`BAvUrFA7Yv51TYhroyrfUkATq4QrPYTr7ukAaUs2Frnv`](https://solscan.io/account/BAvUrFA7Yv51TYhroyrfUkATq4QrPYTr7ukAaUs2Frnv), on Solscan |
| The live settings | [/api/live/status](https://gotwicked.fun/api/live/status): the rules, the pot, the fee split, who is never paid, and whether anything is wrong |
| Every burn | [Every burn so far](https://gotwicked.fun/tokenomics#burns): the transaction that bought the $WICK and the one that burned it. As data: [/api/live/burns](https://gotwicked.fun/api/live/burns) |
| Who never sold | [Never sold](https://gotwicked.fun/t/wick/hands): every wallet that never sold or sent away a token, and how long it has held. As data: [/api/live/hands](https://gotwicked.fun/api/live/hands) |
| The price since launch | The chart on [the token's page](https://gotwicked.fun/t/wick), with every payout marked on it. As data: [/api/live/prices](https://gotwicked.fun/api/live/prices) |
| The round on your phone | "Alert me when it pays" on [the token's page](https://gotwicked.fun/t/wick): when the pot is nearly full, when it is full and nobody is in line yet, before it pays, and when it paid you |
| The round on a stream | A see-through overlay for OBS, with the pot, the clock and every payout: [gotwicked.fun/stream](https://gotwicked.fun/stream) |
| The round on any website | One line of HTML with a coin's live pot in it, from [the same page](https://gotwicked.fun/stream?for=site) |
| Who won, and why | Open a round under [Payouts](https://gotwicked.fun/t/wick/payouts) and press "Check it yourself". Your browser reruns the rules over the round's receipt. |
| That the winners really bought and held | The same button. Your browser asks a public Solana node, not us, for every transaction of the winners' token accounts, and compares them and the payout with the receipt ([`proof.ts`](src/live/proof.ts)). |
| That a receipt hasn't changed | Hash it: `curl -s https://gotwicked.fun/t/wick/payouts/ROUND/receipt \| sha256sum`. A paid round's memo reads `Wicked round ROUND receipt sha256 HASH`. |
| The trades behind it | Rebuild the ledger from the chain: see "Rehearse on a real coin" in [CONTRIBUTING.md](CONTRIBUTING.md) |

A receipt proves the rules were followed for the holders and prices it lists. The check on Solana covers the holders it names. The closing price and the wallets it leaves out are for the rebuilt ledger.

## Quick start

Needs Node 22.13 or later. Without any settings the site runs a demo: simulated markets under the real rules, in the browser.

```bash
git clone https://github.com/Tanner253/wicked.git
cd wicked
npm ci
npm run dev        # http://localhost:3000
npm test           # no network, database or keys needed
npm run typecheck
npm run lint
npm run build
```

## What's where

| Path | What it is |
| --- | --- |
| `src/engine/` | The rules, ledger, ranking, pot split and receipts. Pure functions, shared by the demo and live mode. |
| `src/engine/pump/` | Decoders for pump.fun and PumpSwap trade events, tested against real mainnet transactions |
| `src/live/` | Live mode: transaction parser, ledger, rounds, settlement, votes, Solana and MongoDB |
| `src/game/` | John Wicked, the game at `/run`. The rules, the course, the tests that prove every course can be passed, and the leaderboard, which plays every run again before it counts. Once $WICK is worth $50k, the page may ask the week's top three for a public address, for a prize that people decide on and send by hand. `/api/run/winners` lists them for the owner. Nothing in it connects to a wallet or can pay anybody |
| `src/components/john/` | John in the corner of every page, and the small window the same game is played in. He is drawn after the page has loaded, the game itself is fetched only when somebody opens it, and whoever puts him away doesn't see him again until they ask for him at `/run`. What he does there is decided in `src/game/corner.ts` |
| `src/lib/tune.ts`, `src/lib/site-band.ts` | The site's music. It is off until somebody switches it on, and then the game's band plays the live chart: climbing, slipping, quiet, the last minute of a round. Made in the browser, so there are no sound files, and its code is fetched with the first press |
| `src/demo/` | The simulated market: a bonding curve, a seeded random generator and a cast of traders |
| `src/data/` | What pages read: the demo or the live feed, behind one interface |
| `src/app/`, `src/components/` | The pages and the API routes |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How trades come in, how a round is settled, what happens when something fails |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Running it for a real coin: every setting and check |
| [docs/LISTINGS.md](docs/LISTINGS.md) | Other pump.fun coins running their own pot here: the burn, the wallets, the settings, how to test it, and how holders ask for a pot. Open at [gotwicked.fun/launch](https://gotwicked.fun/launch) |
| [SECURITY.md](SECURITY.md) | What you have to trust, attacks considered, and where to start an audit |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Setup, tests, and what a good issue looks like |

## Known limits

- **Custody.** The pot sits in a hot wallet. Whoever holds its key can move the pot, and nothing on chain stops that.
- **Receipts prove the rules, not the trades.** The check in the browser covers the winners' trades and up to three wallets passed over, not the closing price.
- **A quiet coin is easier to game.** Holding up a pumped price costs less when few others trade.
- **Rounds can be slowed down** by flooding a leader's account with junk transactions, for up to six minutes.

The full list is in [SECURITY.md](SECURITY.md#known-and-not-solved).

## Notes

- The project was called TopBlast until 22 December 2026, so some settings keep the `TOPBLAST_` prefix.
- No licence has been picked yet: you're welcome to read, run and audit the code; ask before reusing it.

Built on commission by the developer. For anything about the project, contact [@WickedPF](https://x.com/WickedPF) on X.
