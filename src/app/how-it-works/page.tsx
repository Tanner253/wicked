import type { Metadata } from 'next'
import { pageMeta } from '@/lib/page-meta'
import Link from 'next/link'
import { FEATURED_SLUG } from '@/data/tokens'
import { splitPot } from '@/engine/payout'
import { MAX_WEIGHT_SHARE, QUORUM } from '@/engine/ballot'
import { SETTING_OPTIONS, WICK_FEE_BURN_PCT } from '@/engine/listing'
import { DEFAULT_RULES } from '@/engine/rules'
import { rulesInForce, tokenRules } from '@/data/token-rules'
import { IS_LIVE, LAUNCHED, LIVE_TOKEN, OUR_TOKEN, PAYOUT_WALLET, PRACTICE_RUN, pumpFunCoin, solscanAccount } from '@/live/public'
import { LINKS } from '@/lib/brand'
import { shortAddress, sol } from '@/lib/format'

export const metadata: Metadata = pageMeta(
  'How it works',
  'The rules: who qualifies for a Wicked payout, how the line is ranked, where the pot goes, who holds it, and what you can check on-chain.',
  '/how-it-works',
)

/** The rules this page describes: the live token's listing in live mode, the defaults on the demo. What $WICK's holders can vote on is asked for in the page. */
const r = LIVE_TOKEN ? tokenRules(LIVE_TOKEN) : DEFAULT_RULES
/** The defaults, for the listing menu. */
const d = DEFAULT_RULES
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const o = SETTING_OPTIONS
const list = (xs: readonly (string | number)[], unit = '') => `${xs.slice(0, -1).join(', ')} or ${xs.at(-1)}${unit}`
const LISTING_CHOICES: [string, string][] = [
  ['Winners per round', `${list(o.winners)}. Fewer winners get bigger shares, but each is paid at most what it is down; the rest stays in the pot.`],
  ['The split', 'Top-heavy, balanced or even between places.'],
  ['Round length', `${list(o.roundMinutes, ' minutes')}.`],
  ['Smallest pot that pays', `Any size, ${list(o.minPot.filter(n => n > 0), ' SOL')}. Until the pot holds that much, every round rolls over and it grows.`],
  ['Hold before paid', `${list(o.holdMinutes, ' minutes')}: the default or longer.`],
  ['Smallest bag paid', `${list(o.minBalance.map(n => new Intl.NumberFormat('en-US', { notation: 'compact' }).format(n)), ' tokens')}: the default or bigger.`],
]
const LISTING_FIXED = [
  'Bought on pump.fun or PumpSwap; never sold, never sent.',
  `Buys count at the lower of the price paid and the average price over the hold after it (${d.minHoldMinutes} minutes, or the listing’s longer hold).`,
  `The closing price is the average of the round’s last ${d.closeWindowMinutes} minutes.`,
  `Down at least ${d.minLossSol} SOL, and never paid more than it is down.`,
  `Of each payout, ${d.burnPct}% buys $WICK and burns it and ${d.platformPct}% goes to the platform. Holders are paid in SOL.`,
]
const winnersPct = 100 - r.burnPct - r.platformPct

/** In the engine's order (engine/rules.ts), so this list and every wallet's checklist match. */
const RULES = [
  { rule: 'Bought on the market', why: 'Only buys on pump.fun’s curve or the coin’s official PumpSwap pool count. Tokens you were sent, or bought on another pool, don’t count toward your average buy or your loss. A wallet with no buys yet can still buy.', permanent: false },
  { rule: 'Never sold', why: 'One sell, on any pool, and the wallet is out for good. Otherwise you could sell, rebuy higher and fake a deeper loss.', permanent: true },
  { rule: 'Never sent tokens away', why: 'Moving tokens to another wallet ends eligibility for good, so nobody can shuffle bags into a fresh “deep” wallet.', permanent: true },
  { rule: `Hold at least ${r.minBalance.toLocaleString('en-US')} tokens`, why: 'Keeps dust wallets out of the line.', permanent: false },
  {
    rule: `Held ${r.minHoldMinutes} minutes`,
    why: `Counted from your first buy. Each buy only counts once it is ${r.minHoldMinutes} minutes old, so buying a big bag just before 0:00 changes nothing for that round.`,
    permanent: false,
  },
  {
    rule: 'Price below your counted average buy',
    why: `Each buy counts at the lower of two prices: what you paid, or the token’s average price over the ${r.minHoldMinutes} minutes after you bought. So a spike that’s dumped a minute later counts at the price that lasted. You’re in line while the closing price is below that counted average.`,
    permanent: false,
  },
  {
    rule: `Down at least ${r.minLossSol} SOL, after what you were already paid`,
    why: 'Your counted loss in SOL on tokens you bought, minus what Wicked has already paid you. Being down 90% on dust doesn’t get you paid, and over its life a wallet is never paid more than it is down.',
    permanent: false,
  },
  { rule: 'Didn’t win last round', why: 'Winners sit one round out, so the pot keeps moving down the line.', permanent: false },
]

const faq = (winners: number, minPot: number) => [
  {
    q: 'Do I need to sign up, connect a wallet or claim?',
    a: `No. ${LAUNCHED ? 'The' : 'In live mode the'} rules are read from your wallet’s trades on-chain, and if you qualify and are ${IS_LIVE ? (winners === 1 ? 'the deepest' : `among the ${WORDS[winners] ?? winners} deepest`) : 'among the deepest (the top three, unless the listing picked another number)'} when a round ends, the payout is sent straight to your wallet in SOL.${LAUNCHED ? '' : ` (On this ${PRACTICE_RUN ? 'practice run nothing is sent' : 'demo nothing is on-chain'}.)`}`,
  },
  {
    q: 'Do you make a wallet for me, or ask for my keys?',
    a: 'Neither. You use the wallet you already have. Being paid never takes connecting, signing or approving anything: a payout is a plain SOL transfer to it. The only time we ask you to sign is a $WICK holder’s vote, and that is a message, not a transaction: it’s free and can’t move your funds. Creators share their fees on pump.fun, from their own wallet. We will never ask for a private key or a seed phrase: anyone who does is a scammer. The one wallet we make is the payout wallet that holds the pot. Its key is on our server, and nobody outside can check how a key was made or who has a copy, so for that wallet you are trusting us. What you can check is everything it does.',
  },
  {
    q: 'How is “most underwater” measured?',
    a: `Counted average buy = your market buys at least ${r.minHoldMinutes} minutes old, each at the lower of what you paid and the token’s average price over the ${r.minHoldMinutes} minutes after it. How far down = (closing price − counted average buy) ÷ counted average buy. The closing price is the token’s average price over the round’s last ${r.closeWindowMinutes} minutes, from trades grouped into 15-second slices: a slice needs at least 0.01 SOL of trading to count, so one dust trade can’t set a price, and a dump split into dust still adds up. A last-second dump moves the close only a little. Everyone shares the same closing price, so the deepest wallets are the ones that bought highest and held. Ties go to the bigger loss in SOL.`,
  },
  {
    q: 'What if I buy more while I’m down?',
    a: 'Your average comes down and so does your rank. Buying the dip is allowed; it just makes you less underwater.',
  },
  {
    q: 'When does the pot roll over?',
    a: `When nobody qualifies${minPot > 0 ? `, and when it holds less than ${minPot} SOL, even with wallets in line. In a quiet hour a round brings in little, and paying that out each time would send everyone crumbs. Rolling it over lets it grow into a pot worth winning. Such a round still gets a practice finish: it shows who a full pot would have paid, and sends nothing. $WICK’s holders can vote for a bigger or smaller minimum` : ', or when the pot is too small to send: under 0.01 SOL, or so small that the last place would get less than Solana lets us send, about 0.001 SOL'}. It goes into the next round untouched. Unclaimed places do the same: with two qualifiers, third place’s share stays in the pot, and so does any part of a share above what its winner is down.`,
  },
  {
    q: 'Who decides how $WICK’s pot pays?',
    a: `Its holders, in a vote that never closes. They choose how many wallets win, how the pot is split, how long a round is and how much the pot must hold before it pays. One token is one vote: tokens the wallet bought and has held ${r.minHoldMinutes} minutes, up to ${MAX_WEIGHT_SHARE * 100}% of the supply per wallet. The wallet’s balance is checked at random moments and the lowest one counts, so borrowing tokens for a vote doesn’t work; a wallet’s first vote counts after half an hour. Votes are counted every hour, and once at least ${QUORUM.wallets} wallets with ${QUORUM.supplyShare * 100}% of the supply between them have voted, the leading answers run from the next round. The rules that stop manipulation and the burn can’t be voted on. Visitors can vote too; their votes are shown beside the holders’ and change nothing.`,
  },
  {
    q: 'Why do I have to connect a wallet to vote?',
    a: 'Votes change who gets paid, so only people who hold $WICK should decide. If anyone could vote from a browser, one person with a script could vote ten thousand times. Signing a message is the only way to prove a wallet is yours. It costs nothing, it isn’t a transaction, and it can’t move your funds. If you’d rather not, vote as a visitor, or don’t vote at all: it makes no difference to whether you can be paid.',
  },
  {
    q: 'Is payout in SOL or in the token?',
    a: 'SOL, straight from the pot to the wallet. $WICK is only ever bought to be burned.',
  },
  {
    q: 'What does Wicked take?',
    a: `${r.burnPct + r.platformPct}% of each payout: ${r.burnPct}% buys $WICK on the market and burns it, whichever token paid, and ${r.platformPct}% runs the platform. $WICK also sets aside ${WICK_FEE_BURN_PCT}% of its own creator fees to buy and burn itself, before its pot fills. Burning means fewer tokens; it doesn’t promise a price.`,
  },
  ...(LAUNCHED && PAYOUT_WALLET
    ? [
        {
          q: 'Can I add to the pot?',
          a: `Yes. SOL sent from your own wallet to the payout wallet, ${PAYOUT_WALLET}, is added to $WICK’s pot within a few minutes, all of it. The rounds then pay it out like the rest of the pot. It’s a gift: there is no refund and nothing in return, and it doesn’t move you up the line. Send only SOL, at least 0.001: tokens sent there don’t count.`,
        },
      ]
    : []),
  {
    q: 'How fast does a payout arrive?',
    a: 'The line is kept current as trades happen, so the likely winners are known before the round ends. At 0:00 Wicked takes the closing price, checks on-chain that the leaders still hold their tokens and never sent any away, and sends one transaction that pays all of them in SOL, with a priority fee. It is built to land within a minute of 0:00 and shows as paid with the transaction linked. If somebody floods a leader’s wallet with junk transactions, the round waits up to 6 minutes while they are checked. A leader who still can’t be checked keeps their place and their share stays in the pot, so nobody moves up. If a send fails, it is retried with the same transaction, so a round can never pay twice; after 10 minutes it shows as failed and the pot rolls over. Failed and rolled-over rounds are listed too.',
  },
  {
    q: 'Can the team or insiders win?',
    a: `The wallet that launched the coin, the payout wallet, the platform wallet and any team wallet the listing names are never paid. Any other wallet that follows the rules can be, and nobody can see who owns a wallet, so a team could buy from fresh wallets like anyone else. To be paid it has to be genuinely down on its own buys, by at least ${r.minLossSol} SOL, and over its life it is never paid more than that loss.`,
  },
  {
    q: 'Can a whale fake a deep loss to win the pot?',
    a: `That is the obvious attack: bundle-buy to spike the price, have one wallet buy the top, dump the rest. The top wallet looks deep underwater, but the whale only paid trading fees, because its own wallets took the other side. Three rules make it expensive. That wallet’s buy counts at the average price of the ${r.minHoldMinutes} minutes after it, so a spike dumped straight away counts at the dumped price, even if the dump is split into dust trades. The closing price is the average of the round’s last ${r.closeWindowMinutes} minutes, so a last-second dump moves it little. And over its whole life a wallet is never paid more than its counted loss. To fake a deep entry the whale has to hold the pumped price for ${r.minHoldMinutes} minutes while anyone can sell into it, and the most it can ever collect is the loss it shows. The gap we won’t hide: on a token almost nobody else trades, holding a pump costs little, so that lifetime cap is the main limit.`,
  },
  {
    q: 'Can someone farm the pot with many wallets?',
    a: `They can try, and it costs them. Every wallet has to buy, hold ${r.minHoldMinutes} minutes, never sell, and be down at least ${r.minLossSol} SOL on its own buys; a winner sits out the next round, and over its life a wallet is never paid more than its loss, so taking turns runs dry. Feeding the pot with wash trades costs more in trading fees than the creator’s share of them puts back. Every token’s stats show how many wallets have been paid, the top wallet’s share and repeat winners, so a farm shows.`,
  },
  {
    q: 'What if I move my tokens to another wallet I own?',
    a: 'That counts as sending tokens away: the sending wallet is out for good. The receiving wallet can’t use them either, because only tokens a wallet bought itself count toward its average buy and its loss. Moving them between two token accounts of the same wallet counts as sending too, past 0.1% of what you bought. Wallet apps keep a coin in one account, so tidying up a speck is fine and a whole bag won’t move by accident.',
  },
  {
    q: 'Is this a way to make money?',
    a: 'No. You only qualify by being down on a memecoin, and a payout rarely covers the loss. Treat it as a consolation prize with rules, not a strategy.',
  },
]

export default async function HowItWorksPage() {
  const rules = await rulesInForce()
  const { shares, roundMinutes, minPotSol } = rules
  // The worked example runs on the rules in force, unless they pay so few that its first place would hit the cap.
  const own = splitPot(1, 3, rules)
  const inForce = own.winners[0] < 0.6
  const example = inForce ? own : splitPot(1, 3, d)
  const empty = (inForce ? shares : d.shares).length - example.winners.length
  const winnersWord = WORDS[shares.length] ?? String(shares.length)
  const places = shares.map((s, i) => ({ place: i + 1, pct: Math.round(s * 100) }))
  const checks: { label: string; value: React.ReactNode }[] = [
    {
      label: 'Token mint',
      value: OUR_TOKEN ? (
        <a href={pumpFunCoin(OUR_TOKEN.mint)} target="_blank" rel="noopener noreferrer" className="text-accent-text hover:underline">
          {shortAddress(OUR_TOKEN.mint)} on pump.fun ↗
        </a>
      ) : (
        <span className="text-amber">Not launched yet</span>
      ),
    },
    {
      label: 'Payout wallet (holds the pot)',
      value: PAYOUT_WALLET ? (
        <a href={solscanAccount(PAYOUT_WALLET)} target="_blank" rel="noopener noreferrer" className="text-accent-text hover:underline">
          {shortAddress(PAYOUT_WALLET)} on Solscan ↗
        </a>
      ) : (
        <span className="text-amber">{LAUNCHED ? 'Not published yet' : 'Shown here before the first listing opens'}</span>
      ),
    },
    {
      label: 'Every round, paid or not',
      value: OUR_TOKEN ? (
        <Link href={`/t/${OUR_TOKEN.slug}/payouts`} className="text-accent-text hover:underline">
          ${OUR_TOKEN.ticker} payouts, each linked to its transaction →
        </Link>
      ) : (
        <span className="text-amber">{PRACTICE_RUN ? 'Practice' : 'Demo'} rounds only, with no transactions</span>
      ),
    },
    {
      label: 'The code that decides who is paid',
      value: (
        <a href={LINKS.code} target="_blank" rel="noopener noreferrer" className="text-accent-text hover:underline">
          Read it on GitHub ↗
        </a>
      ),
    },
  ]

  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <p className="font-mono text-[11px] tracking-wider text-accent-text uppercase">How it works</p>
      <h1 className="display mt-3 max-w-3xl text-5xl font-semibold text-balance sm:text-6xl">
        One pot. {RULES.length === 8 ? 'Eight' : RULES.length} rules. {minPotSol > 0 ? <>It&nbsp;pays when it&rsquo;s full.</> : <>A&nbsp;payout whenever someone qualifies.</>}
      </h1>
      <p className="mt-4 max-w-xl text-ink-2">
        Every trade on the token pays a pump.fun creator fee, and the creator shares it with the pot.{' '}
        {!IS_LIVE
          ? `When a round ends, the qualifying holders furthest below their counted average buy are paid from it in SOL: by default up to three of them, every ${roundMinutes} minutes.`
          : shares.length === 1
            ? `When a round ends, every ${roundMinutes} minutes, the qualifying holder furthest below its counted average buy is paid from it in SOL.`
            : `When a round ends, every ${roundMinutes} minutes, up to ${winnersWord} qualifying holders, the ones furthest below their counted average buy, are paid from it in SOL.`}
        {IS_LIVE && minPotSol > 0 && ` It has to hold ${minPotSol} SOL first: until then every round rolls over and it grows.`}
      </p>
      <p className="mt-6 max-w-xl border-l-2 border-amber pl-4 text-sm text-ink-2">
        You only get paid after losing, and a payout rarely covers the loss. It&rsquo;s a consolation prize with rules, not a way to make money.
      </p>

      <section aria-labelledby="example-heading" className="mt-14 grid gap-8 rounded-2xl border border-line-strong p-6 sm:p-10 lg:grid-cols-2">
        <div>
          <p className="font-mono text-[11px] tracking-wider text-accent-text uppercase">A round, worked through{inForce ? '' : ' (default rules)'}</p>
          <h2 id="example-heading" className="display mt-2 text-3xl font-semibold">
            A 1 SOL pot, three wallets in line.
          </h2>
          <ol className="mt-4 grid max-w-md gap-2 text-sm text-ink-2">
            <li>
              <span className="font-mono text-accent-text">1 ·</span> You put 2 SOL in near the top. Over the next {d.minHoldMinutes} minutes the price
              averages 20% below what you paid, so your buy counts as 1.6 SOL.
            </li>
            <li>
              <span className="font-mono text-accent-text">2 ·</span> At 0:00 the closing price is the token&rsquo;s average over the round&rsquo;s last{' '}
              {d.closeWindowMinutes} minutes. At that price your bag is worth 1.0 SOL: 37.5% below your counted buy, a counted loss of 0.6 SOL.
            </li>
            <li>
              <span className="font-mono text-accent-text">3 ·</span> If that is the deepest qualifying bag, you are first in line and the round pays out
              like this. The {sol(example.winners[0], 4)} SOL you get is under your 0.6 SOL counted loss, so it isn&rsquo;t capped, and it covers part
              of the 1 SOL you&rsquo;re really down, not all of it.
            </li>
          </ol>
        </div>
        <dl className="grid content-start gap-2 font-mono text-sm">
          {example.winners.map((w, i) => (
            <div key={i} className="flex justify-between border-b border-line pb-2">
              <dt className="text-ink-2">#{i + 1} in line</dt>
              <dd className="text-mint tabular">+{sol(w, 4)} SOL</dd>
            </div>
          ))}
          <div className="flex justify-between border-b border-line pb-2">
            <dt className="text-ink-3">Platform</dt>
            <dd className="tabular">{sol(example.platform, 4)} SOL</dd>
          </div>
          <div className="flex justify-between border-b border-line pb-2">
            <dt className="text-ink-3">Buys and burns $WICK</dt>
            <dd className="tabular">{sol(example.burn, 4)} SOL</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-ink-3">Stays in the pot{empty > 0 && `, ${WORDS[empty]} ${empty === 1 ? 'place' : 'places'} empty`}</dt>
            <dd className="tabular">{sol(example.carry, 4)} SOL</dd>
          </div>
        </dl>
      </section>

      <section id="rules" aria-labelledby="rules-heading" className="mt-20 scroll-mt-40">
        <h2 id="rules-heading" className="display text-3xl font-semibold sm:text-4xl">
          The rules
        </h2>
        <p className="mt-2 text-ink-3">A wallet needs all {RULES.length} to be in line. The two marked permanent can never be undone.</p>
        <ol className="mt-8 divide-y divide-line border-y border-line">
          {RULES.map((x, i) => (
            <li key={x.rule} className="grid gap-2 py-5 sm:grid-cols-[3rem_minmax(0,18rem)_1fr] sm:gap-6">
              <span className="font-mono text-sm text-accent-text">{String(i + 1).padStart(2, '0')}</span>
              <span className="font-semibold">
                {x.rule}
                {x.permanent && <span className="ml-2 rounded bg-red/15 px-1.5 py-0.5 align-middle font-mono text-[11px] font-normal text-red-text">permanent</span>}
              </span>
              <span className="text-sm text-ink-3">{x.why}</span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="pot-heading" className="mt-20 grid gap-10 lg:grid-cols-[1fr_1.3fr]">
        <div>
          <h2 id="pot-heading" className="display text-3xl font-semibold sm:text-4xl">
            Where the pot goes
          </h2>
          <p className="mt-4 max-w-sm text-ink-2">
            A round that fills every place pays out {r.payoutPct}% of the pot. The other {100 - r.payoutPct}% seeds the next round, and so does the share of
            any empty place. Over its life a wallet is never paid more than it is down: the rest of its share stays in the pot, and the burn and platform
            shares shrink with it. If nobody qualifies{minPotSol > 0 ? `, or it holds less than ${minPotSol} SOL` : ''}, the whole pot rolls over.
          </p>
        </div>
        <div>
          <div className="flex h-14 overflow-hidden rounded-xl font-mono text-xs">
            <div className="flex items-center justify-center bg-mint/80 text-abyss" style={{ width: `${winnersPct}%` }}>
              {winnersPct}% winners
            </div>
            <div className="flex items-center justify-center bg-amber text-abyss" style={{ width: `${r.burnPct}%` }}>
              {r.burnPct}%
            </div>
            <div className="flex items-center justify-center bg-accent text-white" style={{ width: `${r.platformPct}%` }}>
              {r.platformPct}%
            </div>
          </div>
          <dl className="mt-6 grid gap-4 text-sm sm:grid-cols-3">
            <div className="border-l-2 border-mint pl-3">
              <dt className="font-semibold">Winners · {winnersPct}%</dt>
              <dd className="mt-1 text-ink-3">{places.map(p => `#${p.place} gets ${p.pct}%`).join(', ')} of it.</dd>
            </div>
            <div className="border-l-2 border-amber pl-3">
              <dt className="font-semibold">Burns $WICK · {r.burnPct}%</dt>
              <dd className="mt-1 text-ink-3">Buys $WICK on the market and burns it, whichever token paid. Small amounts wait and add up.</dd>
            </div>
            <div className="border-l-2 border-accent pl-3">
              <dt className="font-semibold">Platform · {r.platformPct}%</dt>
              <dd className="mt-1 text-ink-3">Runs the indexer, pays transaction fees and keeps the lights on.</dd>
            </div>
          </dl>
        </div>
      </section>

      <section id="listing" aria-labelledby="listing-heading" className="mt-20 scroll-mt-40 grid gap-10 lg:grid-cols-[1fr_1.3fr]">
        <div>
          <h2 id="listing-heading" className="display text-3xl font-semibold sm:text-4xl">
            Each listing picks how it pays
          </h2>
          <p className="mt-4 max-w-sm text-ink-2">
            When a creator lists a token, they choose how its pot rewards holders. The numbers on this page are the defaults. Each token shows its own
            settings under its name, and they can&rsquo;t loosen any rule that stops manipulation.
          </p>
        </div>
        <div className="grid gap-8 sm:grid-cols-2">
          <div>
            <h3 className="font-mono text-[11px] tracking-wider text-accent-text uppercase">The listing chooses</h3>
            <dl className="mt-3 grid gap-3 text-sm">
              {LISTING_CHOICES.map(([k, v]) => (
                <div key={k}>
                  <dt className="font-semibold">{k}</dt>
                  <dd className="text-ink-2">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div>
            <h3 className="font-mono text-[11px] tracking-wider text-accent-text uppercase">Every listing, always</h3>
            <ul className="mt-3 grid gap-2 text-sm text-ink-2">
              {LISTING_FIXED.map(line => (
                <li key={line} className="border-l-2 border-line-strong pl-3">
                  {line}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section aria-labelledby="custody-heading" className="mt-20 grid gap-10 lg:grid-cols-[1fr_1.3fr]">
        <div>
          <h2 id="custody-heading" className="display text-3xl font-semibold sm:text-4xl">
            Who holds the money
          </h2>
          <p className="mt-4 max-w-sm text-ink-2">
            {LAUNCHED ? 'The pot sits' : 'When a token goes live, its pot will sit'} in the Wicked payout wallet, a hot wallet whose key lives on the Wicked server. That is
            custody: you {LAUNCHED ? 'are' : 'will be'} trusting Wicked with the pot until it is paid.
          </p>
        </div>
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div className="border-l-2 border-line-strong pl-3">
            <dt className="font-semibold">What Wicked controls</dt>
            <dd className="mt-1 text-ink-3">
              The payout wallet’s key, and a switch that turns payouts off. A round with payouts off is practice: it shows who it would pay, sends nothing and carries the pot over. Nothing on-chain stops
              that key moving the pot. That is why a vault is planned, and why every payout and the wallet’s balance {LAUNCHED ? 'are' : 'will be'} public{LAUNCHED ? '' : ' once live'}.
            </dd>
          </div>
          <div className="border-l-2 border-line-strong pl-3">
            <dt className="font-semibold">What the rules decide</dt>
            <dd className="mt-1 text-ink-3">Who is in line and what each place gets, computed from on-chain trades by the same engine that runs the demo.</dd>
          </div>
          <div className="border-l-2 border-line-strong pl-3">
            <dt className="font-semibold">What is at risk</dt>
            <dd className="mt-1 text-ink-3">Only fees not yet paid out: what came in since the last payout, plus anything rolled over.</dd>
          </div>
          <div className="border-l-2 border-amber pl-3">
            <dt className="font-semibold">Planned</dt>
            <dd className="mt-1 text-ink-3">An on-chain vault program that holds each pot and can only pay by these rules. This page will say when it ships.</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="proof-heading" className="mt-20 rounded-2xl border border-line-strong p-6 sm:p-10">
        <h2 id="proof-heading" className="display text-3xl font-semibold sm:text-4xl">
          Check it yourself
        </h2>
        <p className="mt-3 max-w-2xl text-sm text-ink-2">
          Every trade the ranking uses is a public pump.fun event, so a round’s line can be rebuilt from chain data with the rules on this page.
        </p>
        <ul className="mt-5 grid max-w-3xl gap-3 text-sm text-ink-2 sm:grid-cols-3 sm:gap-6">
          <li className="border-l-2 border-line-strong pl-3">
            <span className="block font-semibold">Every worked-out round has a receipt</span>
            <span className="mt-1 block text-ink-3">The pot, the closing prices, the wallets in line and the ones passed over, and what each winner got.</span>
          </li>
          <li className="border-l-2 border-line-strong pl-3">
            <span className="block font-semibold">Your browser can rerun it</span>
            <span className="mt-1 block text-ink-3">One button on the round’s page runs the same rules over the receipt and shows whether the winners and amounts match.</span>
          </li>
          <li className="border-l-2 border-line-strong pl-3">
            <span className="block font-semibold">It can’t be changed later</span>
            <span className="mt-1 block text-ink-3">A live payout carries its receipt’s fingerprint in the transaction itself. Its trades you check on Solana: the same button has your browser read them from a public node that isn’t ours.</span>
          </li>
        </ul>
        <dl className="mt-8 divide-y divide-line border-y border-line font-mono text-sm">
          {checks.map(c => (
            <div key={c.label} className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-3">
              <dt className="text-ink-3">{c.label}</dt>
              <dd>{c.value}</dd>
            </div>
          ))}
        </dl>
        {!LAUNCHED && (
          <p className="mt-6 text-sm text-ink-3">
            {PRACTICE_RUN
              ? 'Right now the site is a practice run on another project’s coin: real trades, but nothing is sent, so there is no payout on-chain to check. The receipts already work:'
              : 'Right now the whole site runs on demo data, so there is nothing on-chain to check yet. The receipts already work:'}{' '}
            <Link href={`/t/${FEATURED_SLUG}/payouts`} className="text-accent-text hover:underline">
              open a {PRACTICE_RUN ? 'practice' : 'demo'} round and check it
            </Link>
            .
          </p>
        )}
      </section>

      <section id="faq" aria-labelledby="faq-heading" className="mt-20 scroll-mt-40">
        <h2 id="faq-heading" className="display text-3xl font-semibold sm:text-4xl">
          Questions
        </h2>
        <div className="mt-8 divide-y divide-line border-y border-line">
          {faq(shares.length, minPotSol).map(f => (
            <details key={f.q} className="group py-4">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold marker:hidden [&::-webkit-details-marker]:hidden">
                {f.q}
                <span aria-hidden className="font-mono text-accent-text transition-transform group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="mt-3 max-w-3xl text-sm [overflow-wrap:anywhere] text-ink-2">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section aria-labelledby="end-heading" className="on-violet mt-20 rounded-lg bg-accent px-6 py-12 text-white sm:px-12 sm:py-16">
        <h2 id="end-heading" className="display max-w-2xl text-4xl leading-[0.95] font-semibold text-ink sm:text-6xl">
          Rules read better when you watch them run.
        </h2>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href={`/t/${FEATURED_SLUG}`} className="rounded-lg bg-ink px-5 py-3 font-semibold text-abyss hover:bg-white">
            Watch a round play out
          </Link>
          <Link href="/tokens" className="rounded-lg border-2 border-white/60 px-5 py-3 font-semibold hover:border-white">
            Browse tokens
          </Link>
        </div>
      </section>
    </div>
  )
}
