'use client'

import { useState } from 'react'
import { ShareX } from '@/components/site/ShareX'
import type { MarketView } from '@/data/view'
import type { DemoToken } from '@/demo/tokens'
import { sol } from '@/lib/format'
import { stillNeeds } from '@/lib/pot-fill'
import { dexScreener, pumpFunCoin } from '@/live/public'

const BUTTON = 'inline-flex min-h-11 items-center justify-center rounded-lg border px-2 text-sm font-semibold whitespace-nowrap sm:px-4'
const PLAIN = `${BUTTON} border-line-strong text-ink hover:border-ink-3`

/** What the share button proposes to post: the round as it is at that moment. */
function shareText(token: DemoToken, m: MarketView | null): string {
  if (!m) return `The holders of $${token.ticker} who are down the most get paid from its trading fees.`
  const minutes = Math.ceil(m.msLeft / 60_000)
  const needs = stillNeeds(m)
  if (m.holdsBack === 'high') return `$${token.ticker}’s pot holds ${sol(m.pot)} SOL, and it’s locked until a new all-time high. Then it pays the holders who are down the most.`
  if (needs != null) return `$${token.ticker}’s pot holds ${sol(m.pot)} of the ${needs} SOL it takes to pay. It rolls over and grows until then, and then pays the holders who are down the most.`
  return `Round ${m.round} of $${token.ticker} ends in ${m.msLeft <= 60_000 ? 'under a minute' : `${minutes} minutes`} with ${sol(m.pot)} SOL in the pot. It pays the holders who are down the most.`
}

/** Buy, chart, copy and share, for a coin that is really out there. */
export function TokenActions({ token, mint, market, url }: { token: DemoToken; mint: string; market: MarketView | null; url: string }) {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)
  const copy = async () => {
    const done = await navigator.clipboard?.writeText(mint).then(() => true, () => false)
    setCopied(done ? 'yes' : 'no')
    setTimeout(() => setCopied(null), done ? 1_500 : 6_000)
  }
  return (
    <div className="mt-4">
      <div className="grid grid-cols-4 gap-2 sm:flex sm:flex-wrap">
        <a href={pumpFunCoin(mint)} target="_blank" rel="noopener noreferrer" className={`${BUTTON} border-accent bg-accent text-white hover:bg-accent-2`}>
          Buy<span className="max-sm:sr-only">&nbsp;on pump.fun</span>&nbsp;↗
        </a>
        <a href={dexScreener(mint)} target="_blank" rel="noopener noreferrer" className={PLAIN}>
          Dex<span className="max-sm:sr-only">Screener</span>&nbsp;↗
        </a>
        <button type="button" onClick={copy} className={`${PLAIN} sm:min-w-34`}>
          {copied === 'yes' ? 'Copied' : <>Copy<span className="max-sm:sr-only">&nbsp;address</span></>}
        </button>
        {/* X keeps a link's preview for days. A new address each round shows the pot of now. */}
        <ShareX text={shareText(token, market)} url={market ? `${url}?r=${market.round}` : url} picture={`/t/${token.slug}/pot-card`} className={PLAIN}>
          Share<span className="max-sm:sr-only">&nbsp;on X</span>
        </ShareX>
      </div>
      <p role="status" className="sr-only">
        {copied === 'yes' ? 'Address copied' : ''}
      </p>
      {copied === 'no' ? (
        // No clipboard here: the whole address, ready to select.
        <p className="mt-2 font-mono text-xs break-all text-ink select-all">{mint}</p>
      ) : (
        <p className="mt-2 text-xs text-ink-3">You&rsquo;re only paid if you&rsquo;re down, and it rarely covers the loss.</p>
      )}
    </div>
  )
}
