import Link from 'next/link'
import { StartListing } from '@/components/launch/StartListing'
import { ShareX } from '@/components/site/ShareX'
import { DEFAULT_RULES } from '@/engine/rules'
import { ANOTHER } from './words'
import { WORTH_SAYING_SOL, about, aboutUsd, lastHours, lookBackPost, rhythm, wantPost, type LookBack as Look } from '@/lib/look-back'
import { SITE_URL } from '@/lib/site'
import { CoinPhoto } from './CoinPhoto'
import { Flyer } from './Flyer'
import { WantPot } from './WantPot'

const { burnPct, platformPct } = DEFAULT_RULES
const MAIN = 'inline-flex min-h-11 items-center justify-center rounded-lg bg-accent px-5 font-semibold text-white hover:bg-accent-2'
const PLAIN = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-line-strong px-5 font-semibold hover:border-ink-3'
export const dated = (at: number) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

/** One coin's last day of trading, as what its pot would have held. `wants`: how many holders signed for one, or null if that isn't known now. */
export function LookBack({ look, wants }: { look: Look; wants: number | null }) {
  const { mint, ticker, day } = look
  const page = `/what-if/${mint}`
  const share = { url: `${SITE_URL}${page}`, picture: `${page}/opengraph-image`, className: MAIN }
  if (look.page) {
    return (
      <Words title={`$${ticker} is already on Wicked.`} body="Its pot is real, so there is nothing to guess: every round and every payout is on its page.">
        <Link href={look.page} className={MAIN}>
          See its pot
        </Link>
      </Words>
    )
  }
  if (look.problem) return <Words title={ticker ? `$${ticker} can’t be on Wicked.` : 'This coin can’t be on Wicked.'} body={look.problem} />
  if (!day || day.holdersSol < WORTH_SAYING_SOL) {
    return (
      <Words title={`$${ticker} hardly traded.`} body={day ? `Its ${lastHours(day.hours)} of trading brought in too little to say anything about.` : 'DexScreener shows no pump.fun market for this coin.'}>
        <Link href={`/launch/${mint}`} className={PLAIN}>
          List it anyway
        </Link>
      </Words>
    )
  }
  const hours = lastHours(day.hours)
  const rows = [
    { label: `Traded on pump.fun, ${hours}`, sol: day.volumeSol },
    { label: 'Creator fees on that', sol: day.feesSol },
    { label: `${100 - burnPct - platformPct}% to holders in line`, sol: day.holdersSol, dot: 'bg-mint', strong: true },
    { label: `${burnPct}% buys and burns $WICK`, sol: day.burnSol, dot: 'bg-amber' },
    { label: `${platformPct}% runs Wicked`, sol: day.platformSol, dot: 'bg-accent' },
  ]
  return (
    <div className="grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,30rem)_minmax(0,1fr)]">
      <Flyer
        photo={<CoinPhoto mint={mint} ticker={ticker} size={132} />}
        sum={`About ${about(day.holdersSol)} SOL`}
        usd={`about ${aboutUsd(day.holdersSol, day.solUsd)}`}
        seen={
          <>
            Last seen in ${ticker}’s creator fees, in the {hours}. On Wicked it would have been set aside for holders who are down and never sold.
          </>
        }
        small={`An estimate from public trading data, ${dated(look.at)}. $${ticker} isn’t listed on Wicked.`}
        wants={wants ?? 0}
      />
      <div>
        <h1 className="display text-4xl font-semibold break-words sm:text-5xl">What ${ticker}’s holders missed.</h1>
        <p className="mt-3 max-w-xl text-ink-2">{rhythm(day, day.hours)}</p>
        <div className="mt-6 flex flex-wrap gap-2.5">
          <ShareX {...share} text={lookBackPost(ticker, day.holdersSol, day.hours)}>
            Share the flyer
          </ShareX>
          <Link href={`/launch/${mint}`} className={PLAIN}>
            It’s my coin. List it
          </Link>
        </div>
        <WantPot mint={mint} ticker={ticker} site={new URL(SITE_URL).host} n={wants}>
          <ShareX {...share} text={wantPost(ticker, wants ?? 1)}>
            Share the flyer
          </ShareX>
        </WantPot>
        <h2 className="mt-10 font-mono text-[11px] tracking-wider text-ink-3 uppercase">How it adds up</h2>
        <dl className="mt-3 max-w-xl">
          {rows.map(r => (
            <div key={r.label} className="flex items-baseline justify-between gap-4 border-t border-line py-2.5">
              <dt className={r.strong ? 'font-semibold' : 'text-ink-2'}>
                {r.dot && <span aria-hidden className={`mr-2 inline-block size-2.5 rounded-sm ${r.dot}`} />}
                {r.label}
              </dt>
              <dd className={`shrink-0 text-right font-mono tabular ${r.strong ? 'font-semibold text-mint' : ''}`}>
                {about(r.sol)} SOL
                <span className="ml-2 inline-block min-w-16 text-xs text-ink-3">{aboutUsd(r.sol, day.solUsd)}</span>
              </dd>
            </div>
          ))}
        </dl>
        <ul className="mt-4 grid max-w-xl list-disc gap-1.5 pl-5 text-sm text-ink-3">
          <li>Trading is DexScreener’s count. The fee rate is the one pump.fun keeps on Solana for this coin.</li>
          <li>It counts all of the coin’s creator fees as shared with its pot, and a pot only pays when somebody qualifies.</li>
          <li>Nothing here was paid, and the next day can look nothing like this one.</li>
        </ul>
        <div className="mt-10">
          <StartListing words={ANOTHER} />
        </div>
      </div>
    </div>
  )
}

function Words({ title, body, children }: { title: string; body: string; children?: React.ReactNode }) {
  return (
    <div className="max-w-2xl">
      <h1 className="display text-4xl font-semibold break-words sm:text-5xl">{title}</h1>
      <p className="mt-3 text-ink-2">{body}</p>
      {children && <div className="mt-6">{children}</div>}
      <div className="mt-12">
        <StartListing words={ANOTHER} />
      </div>
    </div>
  )
}
