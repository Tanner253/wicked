'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { Placed } from '@/game/entries'
import type { Ending } from '@/game/game'
import { saved } from '@/game/memory'
import { NAME_MAX } from '@/game/names'
import { beatsWhatWasSent, sendRun } from '@/game/post'
import { PrizeClaim } from './PrizeClaim'

/** On the end screen: the run's place on the leaderboard. Asks for a name once, and goes by itself after that. */
export function PutUp({ ending, onBoard }: { ending: Ending; onBoard: () => void }) {
  const { score, run } = ending
  const [name, setName] = useState(() => saved().name)
  const [asking, setAsking] = useState(!name)
  const [place, setPlace] = useState<Placed | null>(null)
  const [error, setError] = useState('')
  // Somebody who is on the board stays on it. A run that would change nothing isn't sent.
  const [known] = useState(() => (name && score > 0 && beatsWhatWasSent(score, run.ticket) ? name : ''))
  const [busy, setBusy] = useState(!!known)

  const settle = useCallback((answer: Awaited<ReturnType<typeof sendRun>>) => {
    setBusy(false)
    if ('error' in answer) return setError(answer.error)
    setPlace(answer.place)
    setAsking(false)
  }, [])
  useEffect(() => {
    if (known) void sendRun(known, score, run).then(settle)
  }, [known, score, run, settle])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || busy) return
    setBusy(true)
    setError('')
    void sendRun(name, score, run).then(settle)
  }

  const board = (
    <button type="button" onClick={onBoard} className="run-plain">
      See the board
    </button>
  )
  return (
    <div className="run-sign" onPointerDown={e => e.stopPropagation()}>
      {asking ? (
        <form onSubmit={submit} className="run-form">
          <input value={name} onChange={e => setName(e.target.value)} maxLength={NAME_MAX} aria-label="Your name on the leaderboard" placeholder="Name for the board" autoComplete="nickname" spellCheck={false} enterKeyHint="send" className="run-name" />
          <button type="submit" disabled={busy || !name.trim()} className="run-put">
            {busy ? 'Checking' : 'Put it up'}
          </button>
        </form>
      ) : (
        <p className="run-placed">
          <span>
            {place ? (
              <>
                <b>No. {place.week.toLocaleString('en-US')}</b> this week, no. {place.ever.toLocaleString('en-US')} ever
              </>
            ) : busy ? (
              'Checking the run'
            ) : error ? (
              'Not on the board'
            ) : (
              'Your best this week stands'
            )}
          </span>
          {board}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 font-semibold">
          {error}
        </p>
      )}
      {place && <PrizeClaim on="slip" />}
    </div>
  )
}
