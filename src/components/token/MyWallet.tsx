'use client'

import { ShareX } from '@/components/site/ShareX'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Stand } from '@/components/market/WalletCard'
import { useMoney } from '@/components/site/Money'
import { marketCap, type MarketView } from '@/data/view'
import { canAlert, setAlerts, show, useAlerts } from '@/lib/alerts'
import { answerFor, type Answer, type Holds } from '@/lib/answer'
import { pct, shortAddress, sol } from '@/lib/format'
import { addressIn, setMyWallet } from '@/lib/my-wallet'
import { myWin } from '@/lib/share'
import { IS_LIVE, LAUNCHED, PRACTICE_RUN } from '@/live/public'

const CHIP: Record<Answer['tone'], string> = {
  in: 'bg-mint text-abyss',
  line: 'bg-mint/15 text-mint',
  wait: 'bg-amber/15 text-amber',
  out: 'bg-red/15 text-red-text',
}
const LINK = 'inline-flex min-h-11 items-center font-mono text-xs text-accent-text hover:underline'

const never = () => () => {}
/** Whether this browser lets a page read the clipboard when a button asks for it. */
const canRead = () => typeof navigator.clipboard?.readText === 'function'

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
  const [text, setText] = useState('')
  const [bad, setBad] = useState<string | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const alerts = useAlertSwitch()
  const paste = useSyncExternalStore(never, canRead, () => false) && text === ''
  // The box is drawn after the feed has loaded, too late for the browser to find it by itself.
  useEffect(() => {
    if (location.hash === '#qualify') document.getElementById('qualify')?.scrollIntoView({ block: 'start' })
  }, [])
  const fromClipboard = async () => {
    // Refused: the field is ready to paste into by hand.
    const clip = await navigator.clipboard.readText().catch(() => null)
    const found = clip && addressIn(clip)
    if (found) return setMyWallet(found)
    field.current?.focus()
    if (clip != null) setBad('No Solana address on your clipboard. Copy yours from your wallet app first.')
  }
  const example = IS_LIVE ? null : market.ranked().find(r => r.place === 1)?.holder.wallet

  if (!address) {
    return (
      <form
        id="qualify"
        className="scroll-mt-40 grid grid-cols-1 gap-x-6 gap-y-2 rounded-lg border border-line bg-deep px-4 py-3 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center"
        onSubmit={e => {
          e.preventDefault()
          const found = addressIn(text)
          setBad(found ? null : 'That isn’t a Solana address. Copy it from your wallet app and paste it whole.')
          if (found) setMyWallet(found)
        }}
      >
        <label htmlFor="my-wallet" className="display text-xl font-semibold">
          Do I qualify?
        </label>
        <div className="grid grid-cols-1 gap-1.5">
          <div className="flex gap-2">
            <input
              id="my-wallet"
              ref={field}
              value={text}
              onChange={e => {
                setText(e.target.value)
                setBad(null)
              }}
              placeholder="Wallet address"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-invalid={bad != null}
              aria-describedby="my-wallet-note"
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-line-strong bg-abyss px-3 font-mono text-base text-ink sm:text-sm placeholder:text-ink-3 focus:border-accent-text focus:outline-none"
            />
            <button type={paste ? 'button' : 'submit'} onClick={paste ? fromClipboard : undefined} className="min-h-11 min-w-24 rounded-lg bg-accent px-5 font-semibold text-white hover:bg-accent-2">
              {paste ? 'Paste' : 'Check'}
            </button>
          </div>
          <p id="my-wallet-note" role={bad ? 'alert' : undefined} className={`text-xs ${bad ? 'text-amber' : 'text-ink-3'}`}>
            {bad ?? 'Only the public address. Nothing to connect or sign, and it stays in this browser.'}
            {example && !bad && (
              <button type="button" onClick={() => setMyWallet(example)} className="ml-2 text-accent-text hover:underline">
                Try the demo wallet that’s first in line
              </button>
            )}
          </p>
        </div>
      </form>
    )
  }

  const nothing = noAnswer(stand, ticker)
  const a = nothing || !stand.holder || !stand.verdict ? null : answerFor({ holder: stand.holder, verdict: stand.verdict, place: stand.place, gets, holds, rules: market.rules, practice: PRACTICE_RUN, cap: price => money.fmt(marketCap(market, price)) })
  const down = stand.verdict?.drawdownPct
  const won = IS_LIVE && !PRACTICE_RUN && !nothing ? (stand.holder?.paidSol ?? 0) : 0
  const lastWin = stand.holder?.lastWinRound
  const page = `/t/${slug}`
  const win = market.results.find(r => r.round === lastWin)?.winners.find(w => w.wallet === address)
  // A payout from longer ago than this page knows: the total so far, and that round's own card.
  const post =
    win && lastWin != null
      ? myWin(page, ticker, lastWin, win)
      : { text: `Got wicked, got paid: ${sol(won)} SOL from the $${ticker} pot so far.`, url: `${page}/payouts/${lastWin}`, picture: `${page}/payouts/${lastWin}/opengraph-image` }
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
        {LAUNCHED && alerts.possible && a && a.tone !== 'out' && (
          <button type="button" aria-pressed={alerts.on} onClick={alerts.flip} className={LINK}>
            {alerts.on ? 'Alerts on' : 'Alert me'}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setMyWallet(null)
            setText('')
          }}
          className={LINK}
        >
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
          <ShareX {...post} url={location.origin + post.url} className={LINK}>
            Share it on X ↗
          </ShareX>
        </p>
      )}
    </section>
  )
}
