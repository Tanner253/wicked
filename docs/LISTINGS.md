# Listing other coins

Off by default. While `LISTINGS_OPEN` is unset, `/launch` is a preview and nothing else changes.

## What a project does

| Step | Where | What happens |
| --- | --- | --- |
| 1. Paste the coin's address | `/launch` | The server reads the coin on chain. It refuses coins that aren't from pump.fun, aren't paired with SOL, pay cashback or holder rewards, have a locked fee split, are so old that nobody is their creator, or have a name that looks like ours |
| 2. Pick settings, sign a text | `/launch/<mint>` | Free, no transaction. Only the wallet that controls the coin's creator fees can: the creator, or the admin once the fees are split |
| 3. Get a payout wallet | same page | Made for this coin alone. We hold its key, and the page says so |
| 4. Burn 10,000 $WICK | same page, any wallet | Destroyed, for nobody, and never refunded (below) |
| 5. Point pump.fun's creator fee sharing at the payout wallet, at least 10% | pump.fun, their own wallet | Round 1 starts by itself and the settings are fixed for good |
| 6. Send the payout wallet 0.05 SOL | any wallet | It pays network fees. It isn't pot, and doesn't come back |

`/launch/<mint>` is also the setup page: every step ticks itself off from the chain, without a refresh, down to the first fees and the first payout. It can be left and opened again at any point, and shows only what is public. Once the coin runs it has the token page's link, a post for X to send yourself, and the share card with the coin's own picture.

Until round 1 the same wallet can sign other settings. If the coin's fees change hands before that, round 1 waits for the new wallet to sign. We never ask for a project's key.

## The burn

- The amount is `LISTING_BURN_WICK` in `src/engine/listing.ts`.
- Our server writes the transaction: it burns the $WICK and adds a memo with the coin's address, nothing else. The visitor's wallet shows it, signs it and sends it. The site never sends one.
- Everything that could refuse the listing is asked again before the transaction is handed out.
- Only the chain is believed. The transaction must be final and without error, really burn at least 10,000 $WICK (either token program), and its memo must name exactly this coin. Sending $WICK to an "incinerator" address isn't a burn, and neither is burning what others left there.
- One transaction counts once, for one coin. The database refuses a second use, also when two requests come at the same moment.
- A counted burn stays with its coin whatever goes wrong after it. The server also finds it by itself if the page was closed too early, because the transaction names the payout wallet.
- Instead of the button, a transaction made elsewhere can be pasted. Same checks.
- Skipped only for the coin in `NEXT_PUBLIC_PRACTICE_MINT`, which is fixed when the site is built.
- **Before you set `LISTINGS_OPEN=true`, take `NEXT_PUBLIC_PRACTICE_MINT` out of Vercel** unless it is a coin of your own. If the practice run's coin is still in it, whoever controls that coin can list it without burning.

## Holders who ask for a pot

`/what-if/<mint>` shows any pump.fun coin what its last 24 hours of creator fees would have put aside, as a flyer. A holder can sign on it for a pot:

- It is a free text, no transaction (`src/live/want-message.ts`). The wallet must hold at least 1,000 of the coin when it signs, and can't be the one that controls its fees.
- One wallet counts once per coin, for good, also if it sells later. Somebody with many wallets can count many times, so read it as interest, not as a vote.
- Only the number is shown: on the flyer and its share card, where a tab is gone for each, and to whoever opens `/launch/<mint>` to list the coin. It changes nothing about the listing.
- From three signatures a coin that isn't listed can appear under "Most wanted" on `/what-if`. `LISTINGS_BLOCKED` takes one off.
- Kept in `v2_listing_wants` (coin, wallet, time, signature) and `v2_listing_wanted` (the counts). Signing stops when the database is 80% full.

## Settings

| Variable | What it does |
| --- | --- |
| `LISTINGS_OPEN` | `true`: anybody can list. One or more coin addresses: only those can, at `/launch/<mint>`, and `/launch` stays the preview. Unset: nobody. Switching it off later stops new listings only. Coins that run go on being paid, and one that has burned its $WICK still starts. To stop everything, use the last three switches below |
| `LISTING_WALLET_SEED` | 64 random hex characters. Every listing's payout wallet comes from it (below) |
| `LISTING_WALLET_SEED_OLD` | Secrets used before, separated by commas |
| `LISTING_PAYOUTS_ENABLED=true` | Really paying listings' rounds. Its own switch: `PAYOUTS_ENABLED` is only $WICK's. Until then their rounds are practice rounds |
| `LISTINGS_MAX` | Coins at once, 50 at most. 20 when unset. A coin takes a place when it burns, and gives it back after a week with less than 0.01 SOL of creator fees. It still runs then, with a turn every five minutes, after the others. If more coins burned than there are places, they start in the order they burned |
| `LISTING_MAX_EVENTS` | Trades and transfers kept for one coin. 250,000 when unset. Past it that coin's rounds stop, so one busy or spammed coin can't fill the database |
| `LISTINGS_DB_MB` | How big the whole database may get, in MB, before listings stop storing trades. 400 when unset, which fits MongoDB Atlas's free 512 MB plan. $WICK's own rounds never stop for it. From 80% nobody new can list and `/api/live/status` says so. On a paid plan, raise it |
| `LISTINGS_BLOCKED` | Coins to take off the site and stop paying. Their books and wallets are kept |

They also need `MONGODB_URI`, `SOLANA_RPC_URL`, `CRON_SECRET` and `PLATFORM_WALLET`, and the second entry in `vercel.json`, which calls `/api/live/listings/tick` every minute. `/api/live/status` says what is missing under `listings`. Redeploy after a change.

This makes a secret and puts it on the clipboard without showing it. Paste it into Vercel **and** into your password manager:

```powershell
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" | Set-Clipboard
```

## The secret behind the wallets

- Each wallet's key is worked out from the secret and the coin's address (HKDF-SHA256, `src/live/listing-wallet.ts`) whenever it is needed. It is never stored, logged, shown or sent anywhere. The database holds addresses, and a fingerprint of the secret each was made with.
- The same coin always gets the same wallet. Two coins never share one.
- Before a wallet is used, its address is worked out again and compared with the one the project was given. If they differ, nothing is signed.

| If the secret is | Then |
| --- | --- |
| Missing or changed | Every listing it made stops paying, no new coin can be listed, and you get an alert. Pots stay where they are. Putting it back fixes everything |
| Changed on purpose | Put the new one in `LISTING_WALLET_SEED` and the old one in `LISTING_WALLET_SEED_OLD`. Running coins keep their old wallets for good, so the old secret must be kept for as long as they run |
| Lost | Every pot it made is gone, and so are later fees until each project points them elsewhere. Nobody can bring it back. Keep an offline copy |
| Stolen | The thief can empty every listing's wallet. Set `LISTING_PAYOUTS_ENABLED=false` and tell the projects to move their fees. Changing the secret doesn't protect wallets it already made |

## How many coins share a minute

- $WICK has a minute of its own. Listings have another (`/api/live/listings/tick`), so they can't use up $WICK's 60 seconds.
- In it they take turns side by side, six at a time, longest unserved first.
- A coin gets 20 seconds at most. One that runs out of them loses its place and shares two of the six lanes with others like it for ten minutes, so slow or spammed coins can't hold up the rest.
- Every coin has its own books and wallet. If one fails, the others are paid.
- A listing's buybacks spend at most 0.5 SOL each. Whatever is left waits for the next minute.
- Listings buy and burn $WICK with their 8%, and join Tokens, Winners and the home page.

## Prove it on mainnet with one cheap coin

You launch, sign, fund and trade. The site never asks for a key.

- `NEXT_PUBLIC_PRACTICE_MINT` lets that one coin skip the burn, and nothing else on the site changes. Leave it out to try the burn itself (last row).

- **You need** two wallets in Phantom or Solflare: **A** launches, **B** buys. About 3.2 SOL to trade with, most of which comes back.
- **It costs** about 0.15 SOL: roughly 0.02 to launch, 0.05 sent to the payout wallet, and 0.075 in trading fees and price moves, less the 0.013 B is paid.
- **It takes** about an hour, mostly waiting.

| # | What you do | What it proves |
| --- | --- | --- |
| 1 | In Vercel set `LISTING_WALLET_SEED` and `PLATFORM_WALLET`. Launch a coin on pump.fun from A: paired with SOL, no cashback, no holder rewards | |
| 2 | Set `NEXT_PUBLIC_PRACTICE_MINT` and `LISTINGS_OPEN` to that coin's address, `NEXT_PUBLIC_PRACTICE_NAME` and `_TICKER` to its name, and redeploy. `/api/live/status` should show `listings.missing` empty | Only this coin can be listed, it skips the burn, and the public page is still the preview |
| 3 | Open `/launch/<mint>` with B connected and try to sign | It is refused: B doesn't control the fees |
| 4 | Pick **1 winner** and 15-minute rounds, sign with A | The check of the coin, the signature, and a new wallet. Note its address |
| 5 | On pump.fun, share 100% of the creator fees with that address. Don't lock it. Send the address 0.05 SOL | The steps tick themselves off and round 1 starts |
| 6 | Just after a quarter hour: A buys 2 SOL, then B buys 1 SOL. B must not sell or move anything | The coin's trades and creator fees are read |
| 7 | At least 16 minutes later, A sells three quarters, then the rest | B is now under water by more than the 0.05 SOL minimum. The fees come to about 0.015 SOL, above the 0.01 needed for a claim |
| 8 | Wait for the next quarter hour. The page shows a practice round that would pay B | The rules, on real trades, with nothing sent |
| 9 | Set `LISTING_PAYOUTS_ENABLED=true` and redeploy. Wait for the next quarter hour | The derived wallet really claims and pays: B gets about 0.013 SOL, `PLATFORM_WALLET` 4%, and 8% is set aside. Compare them on Solscan with the round's receipt |
| 10 | Take one character off `LISTING_WALLET_SEED`, redeploy, look at `/api/live/status`, put it back, redeploy | A wrong secret stops payouts and raises an alert, and putting it back is all it takes |
| 11 | B sells. Add the coin to `LISTINGS_BLOCKED`, or keep it as a small live check | |

The amounts in steps 6 to 9 were worked out with the real settlement code on a new coin's price curve, with nobody else trading. Pump.fun's creator fee was 0.3% of each trade when this was written.

Two things need $WICK, which is live since 22 December 2026:

| What | How | Cost |
| --- | --- | --- |
| The burn | List a second cheap coin that isn't `NEXT_PUBLIC_PRACTICE_MINT`. First paste a burn without a memo, or for another coin, if you have one: it is refused | 10,000 $WICK and about 0.02 SOL to launch the coin |
| The buyback | A listing whose burn share has reached 0.2 SOL buys and burns $WICK by itself | About 2.5 SOL of payouts |

## Known limits

- **One secret opens every listing's wallet.** It is a Vercel variable too, so whoever reads it can move every listing's pot. The more coins run, the more it guards.
- **A listing's wallet keeps what never gets paid out**: the last of the pot after a coin dies, the network SOL, and a burn share under 0.2 SOL. Getting it out takes the secret and a script nobody has written yet.
- **Network fees of a listing** come out of the SOL its wallet holds. The page asks for 0.05 SOL again when it runs low, and nobody else tops it up.
- **A coin can be flooded.** Past `LISTING_MAX_EVENTS` its rounds stop and its pot waits, and somebody could do that on purpose with many tiny transfers. The page says so before the burn. Raising the setting starts it again, at the price of a bigger database.
- **A full coin takes about 120 MB** of the database (250,000 trades and transfers), before its indexes. A free plan has room for a few busy ones, then listings stop at `LISTINGS_DB_MB`.
- **A wallet that burns $WICK to list can never be paid from $WICK's own pot again**: tokens that leave a wallet put it out of line. The page says so.
- **A burn needs a wallet that can sign and send** (Phantom, Solflare, Backpack and most others). With one that can't, the $WICK has to be burned elsewhere, with the memo, and the transaction pasted.
- **Signing needs the creator's wallet in a browser wallet** such as Phantom or Solflare. A coin made with pump.fun's own built-in wallet can only be listed once its key is in one of those, and hardware wallets that change the text before signing are refused.
