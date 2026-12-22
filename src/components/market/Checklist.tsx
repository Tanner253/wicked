import { PERMANENT_FAILS, type Verdict } from '@/engine/rules'

type Tone = 'ok' | 'wait' | 'out'

function tone(ok: boolean, id: Parameters<typeof PERMANENT_FAILS.has>[0]): Tone {
  return ok ? 'ok' : PERMANENT_FAILS.has(id) ? 'out' : 'wait'
}

const MARK: Record<Tone, string> = {
  ok: 'bg-mint/15 text-mint',
  wait: 'bg-amber/15 text-amber',
  out: 'bg-red/15 text-red-text',
}

/** Every rule, ticked or not, with where this wallet stands on it. */
export function Checklist({ verdict, columns = 1 }: { verdict: Verdict; columns?: 1 | 2 }) {
  return (
    <ul className={`grid gap-x-6 gap-y-2 ${columns === 2 ? 'sm:grid-cols-2' : ''}`}>
      {verdict.checks.map(check => {
        const t = tone(check.ok, check.id)
        return (
          <li key={check.id} className="flex items-start gap-2.5 text-sm">
            <span aria-hidden className={`mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full font-mono text-[11px] font-bold ${MARK[t]}`}>
              {t === 'ok' ? '✓' : t === 'out' ? '✕' : '·'}
            </span>
            <span className="min-w-0">
              <span className={t === 'ok' ? 'text-ink-2' : 'text-ink'}>{check.rule}</span>
              <span className="sr-only">{check.ok ? ': met. ' : ': not met. '}</span>
              <span className={`block font-mono text-[11px] ${t === 'ok' ? 'text-ink-3' : t === 'out' ? 'text-red' : 'text-amber'}`}>{check.status}</span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** One short status for a wallet: in line, eligible, or the first rule it fails. */
export function StatusChip({ verdict, place, winners = 3 }: { verdict: Verdict; place: number | null; winners?: number }) {
  if (verdict.eligible) {
    const inLine = place != null && place <= winners
    return (
      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-medium ${inLine ? 'bg-mint text-abyss' : 'bg-mint/15 text-mint'}`}>
        {inLine ? `In line #${place}` : 'Qualifies'}
      </span>
    )
  }
  const failed = verdict.checks.find(c => !c.ok)!
  const t = tone(false, failed.id)
  return <span className={`inline-flex rounded-full px-2 py-0.5 font-mono text-[11px] font-medium ${MARK[t]}`}>{verdict.blocker}</span>
}
