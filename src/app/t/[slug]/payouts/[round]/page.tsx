import { ShareX } from '@/components/site/ShareX'
import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { AlertSwitch } from '@/components/token/AlertSwitch'
import { Who } from '@/components/token/Who'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { Skeleton } from '@/components/token/TokenViews'
import { CARRIED, PRACTICED } from '@/lib/round-text'
import { PracticeLine } from '@/components/market/PracticeLine'
import { RoundCheck } from '@/components/market/RoundCheck'
import type { Receipt } from '@/engine/receipt'
import { capOf } from '@/lib/cap'
import { isPractice, practiceFinish } from '@/lib/practice-finish'
import { findAny, receiptOn, roundOn } from '@/data/listed'
import { MAX_DEMO_ROUND, demoRound } from '@/demo/rounds'
import { rulesToday, tokenRules } from '@/data/token-rules'
import { rulesWith } from '@/engine/ballot'
import { IS_LIVE, LAUNCHED, LIVE_TOKEN, PRACTICE_RUN, solscanTx } from '@/live/public'
import { ART, BRAND } from '@/lib/brand'
import { depth, ordinal, shortAddress, sol } from '@/lib/format'
import { GOT, got } from '@/lib/got'
import { SITE_URL } from '@/lib/site'

const POT = PRACTICE_RUN ? 'pretend pot' : 'pot'
const KIND = PRACTICE_RUN ? 'Practice round' : IS_LIVE ? 'Round' : 'Demo round'

export async function generateMetadata({ params }: PageProps<'/t/[slug]/payouts/[round]'>): Promise<Metadata> {
  const { slug, round } = await params
  const token = await findAny(slug)
  if (!token) return {}
  // No title or share text for a round that can't exist.
  if (!/^[1-9]\d{0,5}$/.test(round) || (!IS_LIVE && Number(round) > MAX_DEMO_ROUND)) return {}
  const label = `${KIND} ${round}`
  const description = `${PRACTICE_RUN ? 'Practice on another project’s coin: nothing was sent, do not buy. ' : IS_LIVE ? '' : 'Demo, simulated on the real rules. '}Round ${round} of $${token.ticker}: who ${PRACTICE_RUN ? 'would have been' : 'was'} paid, how far down they were and how much, or why the pot rolled over.`
  const social = `${label} on $${token.ticker} · Wicked`
  return {
    title: label,
    description,
    alternates: { canonical: `/t/${slug}/payouts/${round}` },
    openGraph: { type: 'website', siteName: 'Wicked', title: social, description, url: `/t/${slug}/payouts/${round}` },
    twitter: { card: 'summary_large_image', title: social, description },
  }
}

export default function RoundPage({ params }: PageProps<'/t/[slug]/payouts/[round]'>) {
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <Suspense fallback={<Skeleton />}>
        <Round params={params} />
      </Suspense>
    </div>
  )
}

async function Round({ params }: Pick<PageProps<'/t/[slug]/payouts/[round]'>, 'params'>) {
  const { slug, round } = await params
  const token = await findAny(slug)
  let r = null
  if (token && IS_LIVE) {
    // Live rounds come from the database, at request time.
    await connection()
    r = (await roundOn(token, Number(round)))?.result ?? null
  } else if (token) {
    r = (await demoRound(slug, Number(round)))?.result ?? null
  }
  if (!token || !r) notFound()

  const status = r.status ?? (r.winners.length ? 'paid' : 'rollover')
  const rules = rulesWith(tokenRules(token), r.ran)
  // Votes may have changed them since that round.
  const today = await rulesToday(token)
  const cap = capOf(r.potBefore, r.winners, rules)
  const top = status === 'paid' ? r.winners[0] : undefined
  const several = r.winners.length > 1
  const total = r.winners.reduce((s, w) => s + w.sol, 0)
  const where = IS_LIVE ? 'on Wicked' : 'in the Wicked demo'
  const url = `${SITE_URL}/t/${slug}/payouts/${r.round}`
  const text = top
    ? several
      ? `Round ${r.round} on $${token.ticker} ${where}: ${r.winners.length} holders who were down got paid +${sol(total)} SOL. The deepest bag was down ${depth(top.drawdownPct)}. ${BRAND.line}`
      : `Round ${r.round} on $${token.ticker} ${where}: the deepest bag was down ${depth(top.drawdownPct)} and got paid +${sol(top.sol)} SOL. ${BRAND.line}`
    : `Round ${r.round} on $${token.ticker} ${where}: nobody was paid, so the whole pot rolled over.`
  const practice = r.practice
  const receipt = IS_LIVE && isPractice(r) ? await receiptOn(token, r.round).catch(() => null) : null
  const finish = receipt ? practiceFinish(JSON.parse(receipt) as Receipt) : null
  const headline = top
    ? `${r.winners.length} ${r.winners.length === 1 ? 'holder' : 'holders'} ${PRACTICE_RUN ? 'would have been paid' : 'got paid'}.`
    : practice
      ? 'Practice round.'
      : r.small
        ? 'The pot rolled over.'
      : { paid: 'Nobody qualified.', rollover: 'Nobody qualified.', paused: 'Payouts were paused.', missed: 'No payout ran.', failed: 'The payout did not go through.' }[status]

  const card = (
    <aside className="lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start">
      <p className="mb-2 font-mono text-[11px] tracking-wider text-ink-3 uppercase">{PRACTICE_RUN ? 'The round, drawn' : 'Share card'}</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- the card is already a rendered PNG; resizing it would blur the type */}
      <img
        src={`/t/${slug}/payouts/${r.round}/opengraph-image`}
        width={1200}
        height={630}
        alt={top ? `Share card: +${sol(total)} SOL to ${several ? `${r.winners.length} holders` : shortAddress(top.wallet)} in round ${r.round}` : `Share card: round ${r.round} rolled over`}
        className="block h-auto w-full rounded-lg border border-line"
      />
      <Link href="/how-it-works" className="mt-4 block rounded-lg bg-accent px-4 py-3 text-center font-semibold text-white hover:bg-accent-2">
        How you get paid →
      </Link>
      <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
        <Link href={`/t/${slug}`} className="rounded-lg border border-line-strong px-3 py-2.5 text-center hover:border-ink-3">
          Watch the next round
        </Link>
        {/* Nothing to post about somebody else's coin. */}
        {!PRACTICE_RUN && (
          <ShareX text={text} url={url} picture={`/t/${slug}/payouts/${r.round}/opengraph-image`} className="rounded-lg border border-line-strong px-3 py-2.5 text-center hover:border-ink-3">
            Share on X
          </ShareX>
        )}
      </div>
      {LAUNCHED && slug === LIVE_TOKEN?.slug && <AlertSwitch wide="always" className="mt-2" />}
    </aside>
  )

  return (
    <article className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_440px] lg:grid-rows-[auto_1fr]">
      <header className="lg:col-start-1 lg:row-start-1">
        <Link href={`/t/${slug}/payouts`} className="inline-flex min-h-11 items-center font-mono text-xs text-accent-text hover:underline">
          ← All payouts
        </Link>
        <p className={`mt-6 font-mono text-[11px] tracking-wider uppercase ${LAUNCHED ? 'text-ink-3' : 'text-amber'}`}>
          {KIND} {r.round}
        </p>
        <h1 className="display mt-2 text-4xl font-semibold sm:text-5xl">{headline}</h1>
        {top && (
          <p className="mt-5 font-mono">
            <span className={`block text-5xl tabular sm:text-6xl ${GOT}`}>{got(total)}</span>
            <span className="mt-1 block text-sm text-ink-3">
              {PRACTICE_RUN ? 'would have gone ' : ''}
              {several ? `to ${r.winners.length} wallets. The deepest was` : `to #${top.place}, ${shortAddress(top.wallet)},`} {depth(top.drawdownPct)} below its counted average buy
            </span>
            {r.sig && (
              <a href={solscanTx(r.sig)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm text-accent-text hover:underline">
                The transaction ↗
              </a>
            )}
          </p>
        )}
        <p className={`max-w-xl text-ink-2 ${top && r.sig ? 'mt-2' : 'mt-5'}`}>
          {top
            ? r.winners.length === 1
              ? `When the ${rules.roundMinutes}-minute round ended, the ${POT} held ${sol(r.potBefore)} SOL. The wallet furthest below its counted average buy that never sold or sent tokens away ${PRACTICE_RUN ? 'would have been' : 'was'} paid from it, at most what it was down.`
              : `When the ${rules.roundMinutes}-minute round ended, the ${POT} held ${sol(r.potBefore)} SOL. The wallets furthest below their counted average buy that never sold or sent tokens away ${PRACTICE_RUN ? 'would have been' : 'were'} paid from it, each at most what it was down.`
            : r.small && !practice
              ? `${r.small.inLine === 1 ? '1 wallet was' : `${r.small.inLine} wallets were`} in line, but the pot held ${sol(r.potBefore)} of the ${r.small.min} SOL it takes to pay. All of it carried into round ${r.round + 1}, so the next payout is bigger.`
            : r.locked
              ? `${r.locked.inLine === 1 ? '1 wallet was' : `${r.locked.inLine} wallets were`} in line, but payouts were paused until a new all-time high. The pot held ${sol(r.potBefore)} SOL and all of it carried into round ${r.round + 1}.`
            : `${practice ? `${PRACTICED} ` : status === 'rollover' || status === 'paid' ? '' : `${CARRIED[status]} `}The pot held ${sol(r.potBefore)} SOL and all of it carried into round ${r.round + 1}.`}
        </p>
      </header>

      {card}

      <div className="lg:col-start-1 lg:row-start-2">
        {top && (
          <ol className="divide-y divide-line border-y border-line">
            {r.winners.map((w, i) => (
              <li key={w.wallet} className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-3 py-4">
                <span className="font-mono text-sm text-mint">{ordinal(w.place)}</span>
                <span className="min-w-0">
                  <span className="block truncate font-mono text-ink-2">
                    {IS_LIVE && !PRACTICE_RUN ? (
                      <Link prefetch={false} href={`/t/${slug}/paid/${w.wallet}`} className="hover:underline" title="Everything it was paid">
                        <Who wallet={w.wallet} />
                      </Link>
                    ) : (
                      <Who wallet={w.wallet} />
                    )}
                  </span>
                  <span className="block font-mono text-xs text-red">{depth(w.drawdownPct)} below counted avg buy</span>
                </span>
                <span className="text-right font-mono">
                  <span className={`block text-xl tabular ${GOT}`}>{got(w.sol)}</span>
                  {cap.capped[i] && (
                    <span className="block text-[11px] text-amber" title={`Its place's full share was ${sol(cap.full.winners[w.place - 1])} SOL`}>
                      capped at its loss
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        )}
        {practice && (
          <section aria-labelledby="practice-heading">
            <h2 id="practice-heading" className="font-mono text-[11px] tracking-wider text-amber uppercase">
              Who it would have paid
            </h2>
            {practice.winners.length === 0 ? (
              <p className="mt-2 text-sm text-ink-3">Nobody. No wallet qualified, or the pot was too small to pay out.</p>
            ) : (
              <ol className="mt-2 divide-y divide-line border-y border-line">
                {practice.winners.map(w => (
                  <li key={w.wallet} className="grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-3 py-4">
                    <span className="font-mono text-sm text-ink-3">{ordinal(w.place)}</span>
                    <span className="min-w-0">
                      <span className="block truncate font-mono text-ink-2">{shortAddress(w.wallet)}</span>
                      <span className="block font-mono text-xs text-ink-3">{depth(w.drawdownPct)} below counted avg buy</span>
                    </span>
                    <span className="text-right font-mono text-amber tabular">would get {sol(w.sol)} SOL</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
        {finish && <PracticeLine finish={finish} />}
        {cap.capped.some(Boolean) && r.winners.length > 1 && <p className="mt-3 max-w-xl text-sm text-ink-3">Ranked by % down. Nobody is paid more than it is down in SOL, so a smaller bag can get less than the place below it.</p>}

        <p className="mt-6 font-mono text-[11px] tracking-wider text-ink-3 uppercase">Where the rest went</p>
        <dl className="mt-2 grid gap-1.5 text-sm text-ink-3">
          <div>
            <dt className="inline">To buy and burn $WICK: </dt>
            <dd className="inline font-mono text-ink-2">{sol(r.split.burn)} SOL</dd>
          </div>
          <div>
            <dt className="inline">To the Wicked platform: </dt>
            <dd className="inline font-mono text-ink-2">{sol(r.split.platform)} SOL</dd>
          </div>
          <div>
            <dt className="inline">Rolled into the next pot: </dt>
            <dd className="inline font-mono text-ink-2">{sol(r.split.carry)} SOL</dd>
            {cap.heldBack > 0 && (
              <dd className="mt-0.5 text-xs">
                {sol(cap.heldBack)} SOL of that was held back by the loss cap: a winner is never paid more than it&rsquo;s down.
              </dd>
            )}
          </div>
          <div>
            <dt className="inline">Transaction: </dt>
            {r.sig ? (
              <dd className="inline font-mono">
                <a href={solscanTx(r.sig)} target="_blank" rel="noopener noreferrer" className="text-accent-text hover:underline">
                  {r.sig.slice(0, 10)}… on Solscan ↗
                </a>
              </dd>
            ) : (
              <dd className={`inline font-mono ${LAUNCHED ? 'text-ink-2' : 'text-amber'}`}>{PRACTICE_RUN ? 'none, this is a practice run' : IS_LIVE ? 'none, nothing was sent' : 'none, this is demo data'}</dd>
            )}
          </div>
        </dl>

        {(!IS_LIVE || r.receipt) && <RoundCheck href={`/t/${slug}/payouts/${r.round}/receipt`} sig={r.sig ?? null} demo={!IS_LIVE} />}

        <p className="mt-10 max-w-xl text-sm text-ink-3">
          Wicked pays the holders who are down the most: {today.minPotSol > 0 ? `once the pot holds ${today.minPotSol} SOL` : `every ${today.roundMinutes} minutes`}, ${token.ticker}&rsquo;s trading fees pay up to{' '}
          {today.shares.length === 1 ? 'one qualifying wallet, the one' : `${today.shares.length} qualifying wallets, the ones`} furthest below{' '}
          {today.shares.length === 1 ? 'its' : 'their'} counted average buy.{' '}
          <Link href="/how-it-works" className="text-accent-text hover:underline">
            How it works →
          </Link>
        </p>

        <Image
          src={top ? ART.paid : ART.dud}
          width={1100}
          height={1375}
          sizes="(min-width: 1024px) 420px, 90vw"
          alt={top ? 'The dynamite goes off and the bagholder is blasted up with coins.' : 'The fuse burned out. The bagholder sits against the dynamite and waits for the next round.'}
          // The art runs to its canvas edges; the mask fades them into the page like the hero's.
          className="mt-10 h-auto w-full max-w-[18rem] mix-blend-lighten mask-x-from-90% mask-x-to-100% mask-y-from-90% mask-y-to-100%"
        />
      </div>
    </article>
  )
}
