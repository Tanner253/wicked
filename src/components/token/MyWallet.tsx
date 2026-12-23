'use client'

import { ShareX } from '@/components/site/ShareX'
import Link from 'next/link'
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Stand } from '@/components/market/WalletCard'
import { useMoney } from '@/components/site/Money'
import { marketCap, type MarketView } from '@/data/view'
import { canAlert, setAlerts, show, useAlerts } from '@/lib/alerts'
import { answerFor, type Answer, type Holds } from '@/lib/answer'
import { pct, shortAddress, sol } from '@/lib/format'
import { setMyWallet } from '@/lib/my-wallet'
import { myWin } from '@/lib/share'
import { IS_LIVE, LAUNCHED, LIVE_TOKEN, PRACTICE_RUN } from '@/live/public'
import { WalletForm } from './WalletForm'

const CHIP: Record<Answer['tone'], string> = {
  in: 'bg-mint text-abyss',
  line: 'bg-mint/15 text-mint',
  wait: 'bg-amber/15 text-amber',
  out: 'bg-red/15 text-red-text',
}
const LINK = 'inline-flex min-h-11 items-center font-mono text-xs text-accent-text hover:underline'

const never = () => () => {}

/** What to say when there is nothing to judge. */
function noAnswer(stand: Stand, ticker: string): string | null {
  if (stand.state === 'loading') return 'Looking it up…'
  if (stand.state === 'error') return 'The lookup didn’t work. It tries again by itself.'
  if (stand.program) return 'That address belongs to a program, such as a multisig or a trading bot’s vault, so it can’t be in line.'
  if (stand.excluded) return 'Never paid, whatever it holds: it belongs to the token’s creator, its team or Wicked.'
  if (!IS_LIVE && !stand.holder) return 'This demo’s wallets are made up, so yours isn’t among them. On a live token this is where you’d see your place.'
  if (!stand.holder || !stand.verdict) return `This wallet has never traded $${ticker}, so it isn’t in line.`
  return null
}

/** The switch for browser alerts, and a line that says what they do once it is used. */
function useAlertSwitch() {
  const possible = useSyncExternalStore(never, canAlert, () => false)
  const on = useAlerts()
  const [note, setNote] = useState<string | null>(null)
  const flip = async () => {
    const now = await setAlerts(!on)
    setNote(
      now === 'on'
        ? 'Alerts are on while this tab stays open, also in the background: about two minutes before a round would pay you, and when you’re paid.'
        : now === 'blocked'
          ? 'Your browser blocks alerts from this site. Allow notifications in its site settings, then try again.'
          : 'Alerts are off.',
    )
    if (now === 'on') show({ tag: 'wicked-on', title: 'Alerts are on', body: 'This is what they look like.' })
  }
  return { possible, on, note, flip }
}

/** "Do I qualify?": an address to follow, and where it stands as the round goes on. */
export function MyWallet({ address, stand, market, slug, ticker, gets, holds, shown, onShow }: { address: string | null; stand: Stand; market: MarketView; slug: string; ticker: string; gets: string | null; holds: Holds; shown: boolean; onShow: () => void }) {
  const money = useMoney()
  const alerts = useAlertSwitch()
  // The box is drawn after the feed has loaded, too late for the browser to find it by itself.
  useEffect(() => {
    if (location.hash === '#qualify') document.getElementById('qualify')?.scrollIntoView({ block: 'start' })
  }, [])
  const example = IS_LIVE ? null : market.ranked().find(r => r.place === 1)?.holder.wallet

  if (!address) {
    return <WalletForm id="qualify" label="Do I qualify?" example={example ? { wallet: example, text: 'Try the demo wallet that’s first in line' } : null} />
  }

  const nothing = noAnswer(stand, ticker)
  const a = nothing || !stand.holder || !stand.verdict ? null : answerFor({ holder: stand.holder, verdict: stand.verdict, place: stand.place, gets, holds, rules: market.rules, practice: PRACTICE_RUN, cap: price => money.fmt(marketCap(market, price)) })
  const down = stand.verdict?.drawdownPct
  const won = IS_LIVE && !PRACTICE_RUN && !nothing ? (stand.holder?.paidSol ?? 0) : 0
  const lastWin = stand.holder?.lastWinRound
  const page = `/t/${slug}`
  const win = market.results.find(r => r.round === lastWin)?.winners.find(w => w.wallet === address)
  // A payout from longer ago than this page knows: the total so far, with the wallet's own page and card.
  const post =
    win && lastWin != null
      ? myWin(page, ticker, lastWin, win)
      : { text: `Got wicked, got paid: ${sol(won)} SOL from the $${ticker} pot so far.`, url: `${page}/paid/${address}`, picture: `${page}/paid/${address}/opengraph-image` }
  return (
    <section id="qualify" aria-label="Do I qualify?" className="scroll-mt-40 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-line bg-deep px-4 py-2">
      <p className="font-mono text-sm text-ink-2">
        <span className="font-sans font-semibold text-ink">You</span> {shortAddress(address)}
      </p>
      {a && (
        <span role="status" className={`rounded-full px-3 py-1 text-sm font-semibold ${CHIP[a.tone]}`}>
          {a.word}
        </span>
      )}
      {a && down != null && stand.verdict?.checks.every(c => c.ok || !['neverSold', 'neverMoved'].includes(c.id)) && (
        <span className={`font-mono text-sm tabular ${down < 0 ? 'text-red-text' : 'text-ink-2'}`}>{pct(down)}</span>
      )}
      <p className="min-w-0 basis-full text-sm text-ink-2 tabular md:flex-1 md:basis-0">{nothing ?? a?.text}</p>
      <span className="flex items-center gap-4">
        {stand.holder && !shown && (
          <button type="button" onClick={onShow} className={LINK}>
            Show on chart
          </button>
        )}
        {/* They watch our own coin (WalletAlerts.tsx). */}
        {LAUNCHED && slug === LIVE_TOKEN?.slug && alerts.possible && a && a.tone !== 'out' && (
          <button type="button" aria-pressed={alerts.on} onClick={alerts.flip} className={LINK}>
            {alerts.on ? 'Alerts on' : 'Alert me'}
          </button>
        )}
        {LAUNCHED && stand.holder && !nothing && !stand.holder.sold && !stand.holder.movedOut && stand.holder.balance >= market.rules.minBalance && (
          <Link prefetch={false} href={`/t/${slug}/hands/${address}`} className={LINK}>
            Never sold →
          </Link>
        )}
        <button type="button" onClick={() => setMyWallet(null)} className={LINK}>
          Change
        </button>
      </span>
      {alerts.note && (
        <p role="status" className="basis-full pb-1 text-xs text-ink-3">
          {alerts.note}
        </p>
      )}
      {won > 0 && lastWin != null && (
        <p className="flex basis-full flex-wrap items-center gap-x-4 border-t border-line text-sm">
          <span className="font-semibold text-mint tabular">The pot has paid you {money.fmt(won)}.</span>
          <Link prefetch={false} href={`${page}/paid/${address}`} className={LINK}>
            Every payout →
          </Link>
          <ShareX {...post} url={location.origin + post.url} className={LINK}>
            Share it on X ↗
          </ShareX>
        </p>
      )}
    </section>
  )
}
