import './roll.css'

const DIGITS = Array.from({ length: 10 }, (_, d) => <span key={d}>{d}</span>)

/** A number whose digits roll over to their new value, like a counter's. */
export function Roll({ text }: { text: string }) {
  return (
    <span className="roll" aria-hidden>
      {Array.from(text, (c, i) =>
        // Counted from the right, so a digit stays itself when the number gets longer.
        /\d/.test(c) ? (
          <span key={text.length - i} className="roll-digit">
            <span style={{ transform: `translateY(${-10 * Number(c)}%)` }}>{DIGITS}</span>
          </span>
        ) : (
          <span key={text.length - i}>{c}</span>
        ),
      )}
    </span>
  )
}
