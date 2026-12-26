import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { FeaturedTokens, NeverSold, PlatformStats, RecentPayouts } from '@/components/home/LiveSections'
import { HeroLive } from '@/components/home/HeroLive'
import { HeroFuse, HeroNumbers } from '@/components/home/HeroRound'
import { NotPaidYet } from '@/components/home/NotPaidYet'
import { Scenario } from '@/components/home/Scenario'
import { TradeTape } from '@/components/home/TradeTape'
import { WrappedStrip } from '@/components/home/WrappedStrip'
import { AlertSwitch } from '@/components/token/AlertSwitch'
import { SplitBar } from '@/components/tokenomics/SplitBar'
import { FEATURED_SLUG } from '@/data/tokens'
import { WICK_FEE_BURN_PCT } from '@/engine/listing'
import type { Rules } from '@/engine/rules'
import { rulesInForce } from '@/data/token-rules'
import { listingsOpen } from '@/live/listings-config'
import { IS_LIVE, LAUNCHED, LIVE_TOKEN, PRACTICE_RUN } from '@/live/public'
import { ART } from '@/lib/brand'

export const metadata: Metadata = { alternates: { canonical: '/' } }

const steps = (rules: Rules) => [
  {
    n: '1',
    title: 'Fees fill a pot',
    body: 'Every trade pays a pump.fun creator fee. The creator shares it with the token’s Wicked pot.',
  },
  {
    n: '2',
    title: 'The deepest holders qualify',
    body: `Bought on the market, held ${rules.minHoldMinutes} minutes, never sold or sent, and down on their average buy. Ranked by how far down. A pumped spike that’s dumped straight away doesn’t count.`,
    more: true,
  },
  {
    n: '3',
    title: 'The wick burns down',
    body: `At 0:00 the pot pays the deepest qualifying holders in SOL: ${rules.shares.length} when a ${rules.roundMinutes}-minute round ends${IS_LIVE ? '' : ' by default, and each listing can pick its own'}. ${rules.minPotSol > 0 ? `A pot under ${rules.minPotSol} SOL, or with nobody in line, rolls over and grows` : 'If nobody qualifies, it rolls over'}. $WICK’s holders vote on how it pays.`,
  },
]

export default async function Home() {
  const rules = await rulesInForce()
  return (
    <div className="-mb-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <section className="grid grid-cols-1 items-start gap-x-12 gap-y-10 pt-6 pb-14 sm:pt-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,520px)] xl:grid-cols-[minmax(0,1fr)_minmax(0,600px)]">
          <div
            className={`grid items-center gap-x-5 bg-abyss lg:sticky lg:top-36 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start lg:gap-x-6 ${LAUNCHED ? "grid-cols-[auto_minmax(0,1fr)] [grid-template-areas:'k_k'_'h_h'_'a_n'_'c_c'_'p_p'] lg:[grid-template-areas:'k_k'_'h_h'_'p_a'_'c_a'_'n_a']" : "grid-cols-[minmax(0,1fr)_auto] [grid-template-areas:'k_a'_'h_h'_'p_p'_'c_c'] lg:[grid-template-areas:'k_k'_'h_h'_'p_a'_'c_a']"}`}
          >
            <p className="font-mono text-[11px] tracking-wider text-accent-text uppercase [grid-area:k]">
              Solana · pump.fun · {rules.minPotSol > 0 ? `${rules.roundMinutes}-minute rounds` : `pays every ${rules.roundMinutes} min`}
            </p>
            {LAUNCHED ? (
              <>
                <HeroFuse className="mt-5 h-36 w-auto [grid-area:a] lg:mt-2 lg:h-[330px]" />
                <HeroNumbers className="mt-5 [grid-area:n] lg:mt-6" />
              </>
            ) : (
            <Image
              src={ART.hero}
              width={1240}
              height={1656}
              priority
              sizes="(min-width: 1280px) 200px, (min-width: 1024px) 150px, 64px"
              alt="A giant red stick of dynamite with its fuse lit, and a tiny figure holding a bag, standing firm in its shadow."
              className="h-auto w-16 justify-self-end mix-blend-lighten [grid-area:a] lg:mt-5 lg:w-[150px] xl:w-[200px]"
            />
            )}
            <h1 className="display mt-4 text-5xl leading-[0.95] font-semibold [grid-area:h] sm:text-6xl lg:mt-3 lg:text-[3.4rem] xl:text-7xl">
              The holders who are down the most get paid.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-ink-2 [grid-area:p]">
              Trading fees fill a pot. {rules.minPotSol > 0 ? 'When it’s full, it' : `Every ${rules.roundMinutes} minutes it`} pays SOL to {rules.shares.length === 1 ? 'the holder' : `up to ${rules.shares.length} holders`} furthest below their
              average buy, as long as they never sold or sent tokens away. No sign-up, no claim: it lands in your wallet.
            </p>
            <div className="mt-7 grid grid-cols-2 gap-2 self-start [grid-area:c] sm:flex sm:flex-wrap sm:gap-3">
              <Link
                href={`/t/${FEATURED_SLUG}`}
                className="rounded-lg bg-accent px-4 py-3 text-center font-semibold whitespace-nowrap text-white hover:bg-accent-2 sm:px-5"
              >
                {LAUNCHED ? (
                  'See the live round'
                ) : (
                  <>
                    <span className="sm:hidden">See it play out</span>
                    <span className="hidden sm:inline">Watch a round play out</span>
                  </>
                )}
              </Link>
              <Link href={LAUNCHED ? `/t/${FEATURED_SLUG}#qualify` : '/tokens'} className="rounded-lg border border-line-strong px-4 py-3 text-center whitespace-nowrap text-ink hover:border-ink-3 sm:px-5">
                {PRACTICE_RUN ? 'The practice run' : LAUNCHED ? 'Do I qualify?' : 'Browse tokens'}
              </Link>
              {/* Its height is kept: what a browser can do is only known once the page runs. */}
              {LAUNCHED && (
                <div className="col-span-2 min-h-11 sm:min-h-0 sm:basis-full">
                  <AlertSwitch wide="phone" />
                </div>
              )}
            </div>
          </div>
          <Scenario />
        </section>

        {LAUNCHED && <TradeTape />}
        <NotPaidYet />
        {LAUNCHED && LIVE_TOKEN && <WrappedStrip ticker={LIVE_TOKEN.ticker} />}

        <section aria-labelledby="game-heading" className="grid grid-cols-1 items-center gap-x-12 gap-y-7 border-t border-line py-14 lg:grid-cols-[1fr_1.6fr]">
          <div>
            <h2 id="game-heading" className="display text-3xl font-semibold sm:text-4xl">
              Waiting for the round?
              <br />
              Run.
            </h2>
            <p className="mt-4 max-w-sm text-ink-2">
              John Wicked is our game: an endless run along a candlestick chart, with a lit fuse tied to your bag. It&rsquo;s free, and there&rsquo;s nothing to connect.
            </p>
            <Link href="/run" className="mt-6 inline-block rounded-lg bg-accent px-5 py-3 font-semibold text-white hover:bg-accent-2">
              Play John Wicked
            </Link>
          </div>
          <Link href="/run" aria-hidden tabIndex={-1} className="order-first block overflow-hidden rounded-lg border border-line hover:border-ink-3 lg:order-none">
            <Image src="/brand/run-card.jpg" width={1200} height={630} sizes="(min-width: 1280px) 740px, (min-width: 1024px) 58vw, 100vw" alt="" className="h-auto w-full" />
          </Link>
        </section>

        <section aria-labelledby="how-heading" className="grid grid-cols-1 gap-10 border-t border-line py-14 lg:grid-cols-[1fr_1.6fr]">
          <div>
            <h2 id="how-heading" className="display text-3xl font-semibold sm:text-4xl">
              Three moving parts.
              <br />
              No staking, no claiming.
            </h2>
            <p className="mt-4 max-w-sm text-ink-2">
              You don&apos;t sign up or claim anything. Hold the way the rules say, and if you&rsquo;re among the deepest, the pot finds you.
            </p>
          </div>
          <ol className="grid gap-10 sm:grid-cols-3 sm:gap-8">
            {steps(rules).map(s => (
              <li key={s.n} className="border-t-2 border-accent pt-4">
                <span aria-hidden className="display block text-6xl leading-none font-semibold text-accent">
                  {s.n}
                </span>
                <h3 className="mt-4 text-lg font-semibold">{s.title}</h3>
                <p className="mt-2 text-sm text-ink-2">{s.body}</p>
                {s.more && (
                  <Link href="/how-it-works#rules" className="mt-1 inline-flex min-h-11 items-center font-mono text-xs text-accent-text hover:underline">
                    All eight checks →
                  </Link>
                )}
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="split-heading" className="grid grid-cols-1 gap-10 border-t border-line py-14 lg:grid-cols-[1fr_1.6fr]">
          <div>
            <h2 id="split-heading" className="display text-3xl font-semibold sm:text-4xl">
              Every payout also burns $WICK.
            </h2>
            <p className="mt-4 max-w-sm text-ink-2">
              On every token, not just ours. $WICK also burns {WICK_FEE_BURN_PCT}% of its own trading fees before its pot fills.
              {!LAUNCHED && ' Nothing has been burned yet: $WICK hasn’t launched.'}
            </p>
            <Link href="/tokenomics" className="mt-2 inline-flex min-h-11 items-center font-mono text-xs text-accent-text hover:underline">
              Where every fee goes →
            </Link>
          </div>
          <SplitBar />
        </section>
      </div>

      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <section aria-labelledby="now-heading" className="border-t border-line py-14">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className={`font-mono text-[11px] tracking-wider uppercase ${LAUNCHED ? 'text-accent-text' : 'text-amber'}`}>
                {PRACTICE_RUN ? 'Practice run · real trades, pretend payouts' : IS_LIVE ? 'Live on Solana' : 'Demo · simulated by the real rules engine'}
              </p>
              <h2 id="now-heading" className="display mt-2 text-3xl font-semibold sm:text-4xl">
                Right now
              </h2>
              <p className="mt-3 max-w-2xl text-ink-2">
                {PRACTICE_RUN
                  ? `Another project’s coin, $${LIVE_TOKEN?.ticker}, run through $WICK’s rules on its real trades: who is in line, and who each round would have paid. Nothing is sent. Do not buy it for us.`
                  : IS_LIVE
                  ? 'The live token as it stands: its pot, the wallets in line, and every payout so far.'
                  : 'Six made-up tokens. Each picked how it pays (how many winners, how often), all under the same anti-manipulation rules. On each, the deepest qualifying wallets are paid when its timer hits 0:00.'}
              </p>
            </div>
            <Link href="/tokens" className="inline-flex min-h-11 items-center font-mono text-xs text-accent-text hover:underline">
              All tokens →
            </Link>
          </div>
          <div className="mt-8">
            <PlatformStats />
          </div>
          <NeverSold />

          <FeaturedTokens />

          <div className="mt-14 grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,480px)_minmax(0,1fr)]">
            <HeroLive />
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h3 className="display text-2xl font-semibold sm:text-3xl">{PRACTICE_RUN ? 'Latest practice rounds' : 'Latest payouts'}</h3>
                <Link href="/winners" className="inline-flex min-h-11 items-center font-mono text-xs text-accent-text hover:underline">
                  All winners →
                </Link>
              </div>
              <p className="mt-3 max-w-lg text-ink-2">
                {PRACTICE_RUN ? 'Every round lists who it would have paid, how far down they were and what they would have got.' : 'Every round lists who was paid, how far down they were and what they got in total.'} Winners sit out the next round, so the pot keeps moving.
              </p>
              <div className="mt-6">
                <RecentPayouts />
              </div>
            </div>
          </div>

          <Link
            href="/tokens"
            className="group mt-16 flex items-center justify-between gap-4 rounded-lg border-2 border-ink px-5 py-6 transition-colors hover:bg-ink hover:text-abyss sm:px-8"
          >
            <span className="display text-2xl font-semibold sm:text-4xl">See who&rsquo;s in line right now</span>
            <span aria-hidden className="display text-3xl text-accent-text transition-transform group-hover:translate-x-1 group-hover:text-accent sm:text-5xl">
              →
            </span>
          </Link>
        </section>
      </div>

      {/* Creators: the poster's violet ink, full bleed, straight into the footer. */}
      <section aria-labelledby="creators-heading" className="on-violet bg-accent py-16 text-white sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <p className="font-mono text-[11px] tracking-wider uppercase">For creators</p>
          <h2 id="creators-heading" className="display mt-3 max-w-5xl text-4xl leading-[0.95] font-semibold text-ink sm:text-6xl lg:text-7xl">
            Give your holders a reason to stay through the dip.
          </h2>
          <p className="mt-5 max-w-md text-lg sm:hidden">Share your pump.fun creator fees with a Wicked pot, from your own wallet. Every round it pays your deepest holders in SOL.</p>
          <ol className="mt-12 grid gap-10 max-sm:hidden sm:grid-cols-3 sm:gap-8">
            {[
              'Launch on pump.fun as usual.',
              'Share your creator fees with your Wicked pot, from your own wallet. No keys change hands.',
              'Rounds start. Your deepest qualifying holders get paid in SOL, round after round.',
            ].map((text, i) => (
              <li key={i} className="border-t-2 border-white/40 pt-4">
                <span aria-hidden className="display block text-7xl leading-none font-semibold text-abyss">
                  {i + 1}
                </span>
                <p className="mt-4 text-lg">{text}</p>
              </li>
            ))}
          </ol>
          <div className="mt-8 flex flex-wrap items-center gap-4 sm:mt-12">
            <Link href="/launch" className="rounded-lg bg-ink px-6 py-3 font-semibold text-abyss hover:bg-white">
              List a token
            </Link>
            {listingsOpen() && (
              <Link href="/what-if" className="rounded-lg border-2 border-white/60 px-6 py-2.5 font-semibold hover:border-white">
                What did my holders miss?
              </Link>
            )}
            <span className="text-sm">{listingsOpen() ? 'Your creator fees fill the pot. Listing burns 10,000 $WICK, once.' : 'Listings aren\u2019t open yet. See how it will work.'}</span>
          </div>
        </div>
      </section>
    </div>
  )
}
