import { describe, expect, it } from 'vitest'
import { framing } from './camera'
import { speedAt } from './tune'

/** Seconds between something turning up at the right edge and the runner being there. */
const ahead = (w: number, h: number, v: number) => {
  const { s, rest } = framing(w, h, v)
  return (w / s - rest) / v
}
/** The speed so many seconds into a run, with nothing else making it faster. */
const after = (seconds: number) => {
  let x = 0
  for (let t = 0; t < seconds; t += 1 / 60) x += speedAt(x) / 60
  return speedAt(x)
}

describe('how fast a run gets', () => {
  it('starts brisk, climbs steeply, and never stops climbing', () => {
    expect(after(0)).toBe(400)
    expect(after(30)).toBeGreaterThan(770)
    expect(after(60)).toBeGreaterThan(900)
    expect(after(120)).toBeGreaterThan(1000)
    for (const [from, to] of [[120, 180], [180, 300], [300, 600], [600, 1200]]) expect(after(to) - after(from)).toBeGreaterThan(40)
  })
})

describe('there is time to see what is coming', () => {
  /** Five minutes in, on a phone or anything wider. */
  const speeds = [0, 10, 30, 60, 120, 300].map(after)
  it.each([[390, 844], [390, 664], [360, 640], [430, 932], [320, 568], [392, 530], [768, 1024]])('on a narrow screen, %i by %i', (w, h) => {
    for (const v of speeds) expect(ahead(w, h, v), `at ${Math.round(v)}`).toBeGreaterThan(0.7)
    // A crash, right after two minutes of a good run.
    expect(ahead(w, h, after(120) * 1.12)).toBeGreaterThan(0.68)
    // He is still large enough to see.
    for (const v of speeds) expect(framing(w, h, v).s * 52).toBeGreaterThan(w * 0.048)
  })
  it.each([[844, 390], [1280, 800], [1440, 900], [1920, 1080]])('with room to spare on a wide one, %i by %i', (w, h) => {
    for (const v of speeds) expect(ahead(w, h, v), `at ${Math.round(v)}`).toBeGreaterThan(0.76)
  })
})
