'use client'

import { useState } from 'react'
import { failedRule, fingerprint, recheck, type Receipt, type ReceiptCheck } from '@/engine/receipt'
import { judge } from '@/engine/rules'
import { PRACTICE_RUN, solscanTx } from '@/live/public'
import { pct, shortAddress } from '@/lib/format'

interface Checked {
  receipt: Receipt
  checks: ReceiptCheck[]
  sha: string
}

/** Most passed-over wallets shown. The receipt itself lists more. */
const SHOWN = 5

/**
 * Works a finished round out again, in the visitor's own browser, from the
 * round's receipt: the closing price, the line, the winners and the amounts.
 * Fetched only when asked for, so it costs nothing until someone checks.
 */
export function RoundCheck({ href, sig, demo }: { href: string; sig: string | null; demo: boolean }) {
  const [state, setState] = useState<'idle' | 'busy' | 'error' | Checked>('idle')

  const run = async () => {
    setState('busy')
    try {
      const res = await fetch(href)
      if (!res.ok) throw new Error(String(res.status))
      const text = await res.text()
      const receipt = JSON.parse(text) as Receipt
      setState({ receipt, checks: recheck(receipt), sha: await fingerprint(text) })
    } catch {
      setState('error')
    }
  }

  const done = typeof state === 'object' ? state : null
  const failed = done?.checks.filter(c => !c.ok).length ?? 0

  return (
    <section aria-labelledby="check-heading" className="mt-10 max-w-xl border-t border-line pt-6">
      <h2 id="check-heading" className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">
        Check this round
      </h2>
      <p className="mt-2 text-sm text-ink-3">
        This round has a receipt: the pot, the closing prices, the wallets in line and the ones passed over. Your browser can run the rules over it again and see
        whether the same wallets win the same amounts.
      </p>
      {!done && (
        <button
          type="button"
          onClick={run}
          disabled={state === 'busy'}
          className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-line-strong px-4 text-sm font-semibold hover:border-ink-3 disabled:text-ink-3"
        >
          {state === 'busy' ? 'Checking…' : 'Run the rules again'}
        </button>
      )}
      <div aria-live="polite">
        {state === 'error' && <p className="mt-3 text-sm text-amber">The receipt didn&rsquo;t load. Try again in a moment.</p>}
        {done && (
          <div className="rise-in">
            <p className={`mt-4 font-semibold ${failed ? 'text-red-text' : 'text-mint'}`}>
              {failed ? `${failed} of ${done.checks.length} checks came out differently.` : 'Same result, worked out in your browser.'}
            </p>
            <ul className="mt-3 grid gap-2.5 text-sm">
              {done.checks.map(c => (
                <li key={c.id} className="flex items-start gap-2.5">
                  <span aria-hidden className={`mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full font-mono text-[11px] font-bold ${c.ok ? 'bg-mint/15 text-mint' : 'bg-red/15 text-red-text'}`}>
                    {c.ok ? '✓' : '✕'}
                  </span>
                  <span className="min-w-0">
                    <span className="text-ink-2">{c.what}</span>
                    <span className="sr-only">{c.ok ? ': yes. ' : ': no. '}</span>
                    <span className="block font-mono text-[11px] text-ink-3">{c.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
            <PassedOver receipt={done.receipt} />
            <dl className="mt-6 grid gap-2 text-sm text-ink-3">
              <div>
                <dt>Fingerprint (sha256) of the receipt</dt>
                <dd className="font-mono text-[11px] break-all text-ink-2">{done.sha}</dd>
              </div>
              <div>
                <dt className="sr-only">Where to compare it</dt>
                <dd>
                  {demo ? (
                    'Demo data, so there is no transaction to compare it with. A live payout carries this fingerprint in its memo.'
                  ) : sig ? (
                    <>
                      The payout&rsquo;s memo carries the same fingerprint, so the receipt can&rsquo;t have changed since.{' '}
                      <a href={solscanTx(sig)} target="_blank" rel="noopener noreferrer" className="text-accent-text hover:underline">
                        Compare it on Solscan ↗
                      </a>
                    </>
                  ) : (
                    `Nothing was sent in this ${PRACTICE_RUN ? 'practice ' : ''}round, so its fingerprint isn’t on Solana.`
                  )}
                </dd>
              </div>
              <div>
                <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-accent-text hover:underline">
                  Open the receipt ↗
                </a>
              </div>
            </dl>
          </div>
        )}
      </div>
    </section>
  )
}

/** Wallets at least as deep as the winners that didn't qualify, with the rule that kept each one out. */
function PassedOver({ receipt: r }: { receipt: Receipt }) {
  if (r.passedOver.length === 0 && r.dropped.length === 0) return null
  const ctx = { price: r.price, pot: r.pot, now: r.endsAt, round: r.round }
  return (
    <div className="mt-6">
      <h3 className="text-sm font-semibold">As deep as the winners, but out</h3>
      <ul className="mt-2 divide-y divide-line border-y border-line text-sm">
        {r.dropped.map(d => (
          <li key={d.wallet} className="grid grid-cols-[7rem_4rem_minmax(0,1fr)] items-baseline gap-3 py-2">
            <span className="font-mono text-ink-2">{shortAddress(d.wallet)}</span>
            <span className="text-right font-mono text-xs text-red">–</span>
            <span className="text-ink-3">{d.why === 'unchecked' ? 'It couldn’t be fully checked in time, so its share stayed in the pot' : 'Its address can’t be sent SOL'}</span>
          </li>
        ))}
        {r.passedOver.slice(0, SHOWN).map(h => (
          <li key={h.wallet} className="grid grid-cols-[7rem_4rem_minmax(0,1fr)] items-baseline gap-3 py-2">
            <span className="font-mono text-ink-2">{shortAddress(h.wallet)}</span>
            <span className="text-right font-mono text-xs text-red">{pct(judge(h, ctx, r.rules).drawdownPct)}</span>
            <span className="text-ink-3">{failedRule(r, h)?.status ?? 'Qualifies'}</span>
          </li>
        ))}
      </ul>
      {r.passedOverCount > SHOWN && <p className="mt-2 text-xs text-ink-3">And {r.passedOverCount - Math.min(SHOWN, r.passedOver.length)} more.</p>}
    </div>
  )
}
