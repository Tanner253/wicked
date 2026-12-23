import { newRun, step } from './physics'
import * as T from './tune'
import type { Block, Candle, Course, GameEvent, Input, Item, Run } from './types'

/** For the tests: courses of a few pieces, and hands that press keys at given times. */

export const candle = (id: number, x: number, w: number, top = 0, extra: Partial<Candle> = {}): Candle => ({ id, x, w, top, bottom: top - 300, kind: 'solid', role: 'road', n: id, lift: 0, to: null, label: null, ...extra })
export const block = (kind: Block['kind'], x: number, y: number, extra: Partial<Block> = {}): Block => ({ id: 100 + Math.round(x), x, w: 14, y, h: 44, kind, skin: 'wick', ...extra })
export const item = (kind: Item['kind'], x: number, y: number, extra: Partial<Item> = {}): Item => ({ id: 9_000 + Math.round(x), x, y, kind, ...extra })
/** The pace of everything laid here, so that 4 units are a hundredth of a second. */
export const PACE = 400
export const lay = (candles: Candle[], rest: Partial<Course> = {}): Course => ({ candles, blocks: [], ropes: [], items: [], signs: [], roofs: [], phases: [], speed: () => PACE, ...rest })
export const flat = () => candle(0, 0, 40_000)
/** A wall this high at x = 400, and a road along the top of it. */
export const wall = (h: number, rest: Partial<Course> = {}) => lay([candle(0, 0, 400), candle(1, 400, 9_000, h, { bottom: -200 })], rest)

export type Key = 'jump' | 'down' | 'fire'
export type Held = [key: Key, from: number, to?: number]

/** Runs for some seconds with keys held between given times. A run starts at x = 60. */
export function go(course: Course, seconds: number, keys: Held[] = [], given: Partial<Run> = {}, each?: (run: Run) => void) {
  const run: Run = { ...newRun(course), ...given }
  const events: (GameEvent & { at: number })[] = []
  let high = run.y
  for (let i = 0; i < seconds / T.DT && run.mode !== 'dead'; i++) {
    const t = i * T.DT
    const at = (k: Key, edge: boolean) => keys.some(([key, a, b = a + 0.02]) => key === k && (edge ? t >= a && t - T.DT < a : t >= a && t < b))
    const input: Input = { jump: at('jump', true), hold: at('jump', false), down: at('down', true), downHold: at('down', false), fire: at('fire', true) }
    step(course, run, input, e => events.push({ ...e, at: run.t }))
    high = Math.max(high, run.y)
    each?.(run)
  }
  const of = <K extends GameEvent['type']>(type: K) => events.filter((e): e is Extract<GameEvent, { type: K }> & { at: number } => e.type === type)
  return { run, events, high, of, tricks: of('trick').map(e => e.trick) }
}

/** The same press over and over. */
export const often = (key: Key, from: number, every: number, n: number, hold = 0.02): Held[] => Array.from({ length: n }, (_, i) => [key, from + i * every, from + i * every + hold])
