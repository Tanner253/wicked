'use client'

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import type { Placed } from '@/game/entries'
import type { Ending } from '@/game/game'
import { save, saved } from '@/game/memory'
import { NAME_MAX, anyName, whyNot } from '@/game/names'
import { bestStands, boardNow, couldSave, loadBoard, nameNow, notSaved, onItsWay, sendAll, watchBoard, wouldStand } from '@/game/post'
import { PrizeClaim } from './PrizeClaim'

/** What is in the field. Whoever runs again before saving finds it there. */
const field = { name: '', typed: false }
const suggested = () => (field.name ||= saved().name || offered())
/** The same one every time, until they put another in its place. */
function offered(): string {
  const { draft } = saved()
  if (!whyNot(draft)) return draft
  const made = anyName()
  save({ draft: made })
  return made
}
const offerNext = (name: string) => {
  if (!whyNot(name)) save({ draft: name })
}
/** Unless somebody has typed one, a name that was chosen in another tab by now goes first. */
const nameFor = (name: string) => (field.typed ? name : saved().name || name)
/** Where there is no field to correct it in: a name that will do. */
const nameThatWillDo = () => {
  const name = nameNow() || suggested()
  return whyNot(name) ? (field.name = offered()) : name
}
const comma = (n: number) => n.toLocaleString('en-US')

/** On the end screen: the run's place on the leaderboard. Asks for a name once, and goes by itself after that. */
export function PutUp({ ending, onBoard }: { ending: Ending; onBoard: () => void }) {
  const { score, run } = ending
  const id = useId()
  const sign = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const line = useRef<HTMLParagraphElement>(null)
  const [first] = useState(() => onItsWay(run))
  const [best] = useState(() => couldSave() || score)
  const [known, setKnown] = useState(nameNow)
  const [name, setName] = useState(suggested)
  const [asking, setAsking] = useState(!known)
  const [busy, setBusy] = useState(!!first)
  const [failed, setFailed] = useState(false)
  const [place, setPlace] = useState<Placed | null>(null)
  const [error, setError] = useState('')
  useSyncExternalStore(watchBoard, boardNow, () => undefined)

  const settle = useCallback((answer: Awaited<ReturnType<typeof sendAll>>) => {
    const here = sign.current?.contains(document.activeElement)
    flushSync(() => {
      setBusy(false)
      setFailed('error' in answer)
      if ('error' in answer) return setError(answer.error)
      setKnown(answer.name)
      setPlace(answer.place)
      setAsking(false)
    })
    // What was pressed is gone. The keyboard goes to what came of it, so that it is read out, and the next Enter does nothing.
    if (here && !sign.current?.contains(document.activeElement)) line.current?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    if (first) void first.then(settle)
    // So that the card can say where the run would stand.
    else if (!nameNow()) void loadBoard()
  }, [first, settle])

  const send = (as: string) => {
    setBusy(true)
    setError('')
    const runs = notSaved()
    // With nothing new to send, a run that was sent before carries the new name.
    void sendAll(as, runs.length ? runs : [{ score, run }]).then(settle)
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    const as = nameFor(name)
    const no = whyNot(as)
    if (!no) {
      offerNext(as)
      return send(as)
    }
    setError(no)
    input.current?.focus()
  }
  const rename = () => {
    flushSync(() => setAsking(true))
    // An iPhone only brings a field out from behind the keyboard if it may scroll to it.
    input.current?.focus()
  }

  const at = wouldStand(best)
  const older = best > score
  const offer = older ? (at ? `Your ${comma(best)} from before would be no. ${at} this week. Save it?` : `Your ${comma(best)} from before isn’t saved yet.`) : at ? `That’s no. ${at} this week. Save it?` : 'Save it to this week’s board?'
  return (
    <div ref={sign} className="run-sign" onPointerDown={e => e.stopPropagation()}>
      {asking ? (
        <>
          <p id={`${id}offer`} role="status" className="run-stands">
            {known ? 'Your name on the board:' : offer}
          </p>
          <form onSubmit={submit} className="run-form" noValidate>
            <input
              ref={input}
              value={name}
              onChange={e => {
                field.name = e.target.value
                field.typed = true
                setName(field.name)
                setError('')
              }}
              onFocus={e => e.target.select()}
              onBlur={() => offerNext(name)}
              maxLength={NAME_MAX}
              aria-label="Your name on the leaderboard"
              aria-describedby={`${id}offer ${id}error`}
              aria-invalid={!!error || undefined}
              placeholder="Your name"
              autoComplete="nickname"
              spellCheck={false}
              enterKeyHint="send"
              className="run-name"
            />
            <button type="submit" aria-disabled={busy || undefined} className="run-put">
              {busy ? 'Checking' : known ? 'Save name' : 'Save score'}
            </button>
          </form>
        </>
      ) : (
        <>
          <div className="run-placed">
            <p ref={line} tabIndex={-1} role="status">
              {place ? (
                <>
                  <b>No. {comma(place.week)}</b> this week, no. {comma(place.ever)} ever
                </>
              ) : busy ? (
                'Checking the run'
              ) : failed ? (
                'Not on the board yet'
              ) : (
                'Your best this week stands'
              )}
            </p>
            {failed ? (
              <button key="retry" type="button" aria-disabled={busy || undefined} onClick={() => !busy && send(known)} className="run-plain">
                Try again
              </button>
            ) : (
              !busy && (
                <button key="board" type="button" onClick={onBoard} className="run-plain">
                  See the board
                </button>
              )
            )}
          </div>
          {!busy && (
            <p className="run-as">
              <span>as {known}</span>
              <button type="button" onClick={rename} className="run-plain">
                Change name
              </button>
            </p>
          )}
        </>
      )}
      {error && (
        <p id={`${id}error`} role="alert" className="mt-2 font-semibold">
          {error}
        </p>
      )}
      {place && <PrizeClaim on="slip" />}
    </div>
  )
}

/** On the cover, for whoever left the end card before the run was on the board: one press, under the name that was in the field. */
export function SaveLater() {
  const could = useSyncExternalStore(watchBoard, couldSave, () => 0)
  const line = useRef<HTMLSpanElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  const [says, setSays] = useState('')
  if (!could && !says && !busy) return null
  const press = async () => {
    if (busy) return
    const runs = notSaved()
    setBusy(true)
    const answer = runs.length ? await sendAll(nameThatWillDo(), runs) : { error: bestStands() ? 'Your best this week stands.' : 'That week is over, and its board is closed.' }
    const here = document.activeElement === button.current
    flushSync(() => {
      setBusy(false)
      setSays('error' in answer ? answer.error : `Saved as ${answer.name}: no. ${comma(answer.place.week)} this week.`)
    })
    // The button is gone, and what came of it is where the keyboard goes.
    if (here && !button.current) line.current?.focus({ preventScroll: true })
  }
  return (
    <p className="run-later">
      <span ref={line} tabIndex={-1} role="status">
        {says}
      </span>
      {(could > 0 || busy) && (
        <button ref={button} type="button" aria-disabled={busy || undefined} onClick={() => void press()}>
          {busy ? 'Checking the run' : `Save your ${comma(could)} as ${nameThatWillDo()}`}
        </button>
      )}
    </p>
  )
}
