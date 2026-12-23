import { cos, doublings, sin } from './exact'
import * as T from './tune'
import type { Block, Candle, Cause, Course, GameEvent, Input, Item, Run, Shot, Trick, WeaponKind } from './types'

/**
 * One step of a run. No screen, clock or chance in here: the same course and
 * the same presses always end the same way, which is what lets the tests and
 * the bot prove a course can be passed.
 */

export const IDLE: Input = { jump: false, hold: false, down: false, downHold: false, fire: false }

export function newRun(course: Course): Run {
  const first = course.candles[0]
  return {
    t: 0, x: first.x + 60, y: first.top, vy: 0, mode: 'run', since: 0, ground: first.id, peak: first.top, edge: first.x + first.w, stood: first.top,
    coyote: 0, buffer: 0, downBuffer: 0, jumping: false, dive: false, lastRoll: -1, vaulting: -1,
    high: 0, opened: [], back: 0, backV: 0, side: 1, kickX: -1e9, kicks: 0, loose: 0, lip: -1e9, stall: -1, stepAt: -1, steps: 0, blown: false, lit: [], chained: 0, chainPay: 0, pace: 0, rope: -1, ropeR: 0, ropeDx: 0, lastRope: -1, fly: null, flips: 0,
    slow: 0, slowBy: 1, boost: 0, grace: 0, late: 0, offWall: -1, stuck: false, touched: [], taken: [], cleared: [],
    sticks: T.STICKS, dots: 0, weapon: 'pistol', ammo: T.AMMO.pistol, trigger: 0, cool: 0, swinging: 0, guard: 0, shots: [], shotIds: 0,
    fuse: T.FULL_FUSE, cats: 0, diamond: false, leverage: 1, leverageLeft: 0,
    streak: 0, streakLeft: 0, best: 0, score: 0, candles: 0, tricks: 0, stumbles: 0, lastHit: null, cause: null,
    ci: 0, bi: 0, ri: 0, ii: 0,
  }
}

type Emit = ((e: GameEvent) => void) | null

// ------------------------------------------------------------------ candles

const RISE_S = 0.32
/** How far a moving candle is from where it was drawn, `age` seconds after it was stepped on. */
export function shift(c: Candle, age: number): number {
  if (c.kind === 'green') {
    const p = Math.min(1, age / RISE_S)
    return c.lift * (1 - (1 - p) * (1 - p))
  }
  if (c.kind === 'red') return age < 0.1 ? 0 : -450 * (age - 0.1) * (age - 0.1)
  if (c.kind === 'rug') return age < 0.17 ? 0 : -1100 * (age - 0.17) * (age - 0.17)
  // Once it has gone off there is nothing left of it.
  if (c.kind === 'tower') return c.bottom - c.top
  return 0
}

const touchedAt = (s: Run, id: number): number => {
  for (const [i, at] of s.touched) if (i === id) return at
  return -1
}

export function topOf(s: Run, c: Candle): number {
  if (c.kind === 'solid' || c.kind === 'god' || c.kind === 'spring') return c.top
  const at = touchedAt(s, c.id)
  return at < 0 ? c.top : c.top + shift(c, s.t - at)
}

const liftSpeed = (s: Run, c: Candle): number => {
  if (c.kind !== 'green') return 0
  const at = touchedAt(s, c.id)
  const age = s.t - at
  return at < 0 || age > RISE_S + 0.06 ? 0 : (2 * c.lift) / RISE_S * Math.max(0, 1 - age / RISE_S)
}

function touch(s: Run, c: Candle, emit: Emit) {
  s.ground = c.id
  s.edge = c.x + c.w
  if (c.role === 'road' && c.n > s.candles) {
    s.score += (c.n - s.candles) * T.POINTS.candle * worth(s)
    s.candles = c.n
  }
  if (c.kind === 'solid' || touchedAt(s, c.id) >= 0) return
  s.touched = [...s.touched.filter(([, at]) => s.t - at < 4), [c.id, s.t]]
  emit?.({ type: 'touch', kind: c.kind, id: c.id, x: c.x + c.w / 2, y: c.top })
  if ((c.kind === 'god' || c.kind === 'spring') && c.to) launch(s, c.to.x, c.to.y, c.to.h, emit, c.kind)
  else if (c.kind === 'tower' && c.to) blastOff(s, c.to, emit)
}

const height = (s: Run) => (s.mode === 'slide' ? T.BODY.low : T.BODY.stand)

/** The candle whose side stops a body with its feet at y and its front at `front`, if any. */
function faceAhead(course: Course, s: Run, front: number, y: number, h: number): Candle | null {
  const { candles } = course
  for (let i = s.ci; i < candles.length && candles[i].x < front + 4; i++) {
    const c = candles[i]
    if (front <= c.x || s.x - T.BODY.half >= c.x) continue
    const top = c.role === 'hang' ? Infinity : topOf(s, c)
    if (top > y + T.STEP && c.bottom < y + h - (c.role === 'hang' ? 44 : 10)) return c
  }
  return null
}

/** The surface under the feet: the highest top that isn't above them by more than `up`. */
function under(course: Course, s: Run, y: number, up: number): Candle | null {
  const { candles } = course
  let best: Candle | null = null
  let bestTop = -Infinity
  for (let i = s.ci; i < candles.length && candles[i].x < s.x + T.BODY.foot; i++) {
    const c = candles[i]
    if (c.role === 'hang' || c.x + c.w <= s.x - T.BODY.foot) continue
    const top = topOf(s, c)
    if (top <= y + up && top > bestTop) {
      best = c
      bestTop = top
    }
  }
  return best
}

/** The underside of whatever is coming down overhead, for a runner at x. */
export function roofAt(course: Course, x: number): number {
  for (const r of course.roofs) {
    if (x < r.x0 || x > r.x1) continue
    let room = 900
    for (const jolt of r.jolts) {
      const u = (x - jolt.x) / (JOLT_S * course.speed(r.x0))
      if (u <= 0) break
      room += (jolt.room - room) * Math.min(1, u)
    }
    return r.base + room
  }
  return Infinity
}
/** How long it takes to come down a step, in seconds of running. */
const JOLT_S = 0.12

/** Whether standing up here would put the head through something. */
function lowRoof(course: Course, s: Run): boolean {
  if (roofAt(course, s.x) < s.y + T.BODY.stand) return true
  const [l, r] = [s.x - T.BODY.half - 2, s.x + T.BODY.half + 2]
  for (let i = s.bi; i < course.blocks.length && course.blocks[i].x < r + T.RUSH_MAX; i++) {
    const b = course.blocks[i]
    if (b.kind !== 'high' || s.cleared.includes(b.id)) continue
    const x = blockX(b, s.x)
    if (x < r && x + b.w > l && b.y < s.y + T.BODY.stand && b.y > s.y + 8) return true
  }
  for (let i = s.ci; i < course.candles.length && course.candles[i].x < r; i++) {
    const c = course.candles[i]
    if (c.role !== 'road' && c.x + c.w > l && c.bottom < s.y + T.BODY.stand && c.bottom > s.y + 8) return true
  }
  return false
}

/** Where something in the way is, for a runner at rx. */
export const blockX = (b: Block, rx: number): number => (b.rush ? b.x - b.rush.k * Math.max(0, b.rush.from - (b.x - rx)) : b.x)
/** Where a thing to pick up is: a drop comes down as the runner gets near. */
export const itemY = (it: Item, rx: number): number => (it.drop ? it.y + Math.min(260, Math.max(0, it.x - rx) * 0.3) : it.y)

/** Is it there to be had? What an airdrop holds isn't, until it is open. */
export const there = (s: Run, it: Item): boolean => !s.taken.includes(it.id) && (it.pack === undefined || it.kind === 'airdrop' || s.opened.includes(it.pack))
/** Can it be shot down? */
const falling = (s: Run, it: Item): boolean => it.drop === true && (it.pack === undefined || it.kind === 'airdrop') && !s.taken.includes(it.id)

const over = (s: Run, id: number) => {
  s.cleared = [...s.cleared.slice(-15), id]
}

// ------------------------------------------------------------------- scoring

/** How many times over anything pays just now. */
const worth = (s: Run) => s.leverage * (s.high > 0 ? T.HIGH_PAYS : 1)

function trick(s: Run, kind: Trick, emit: Emit, x = s.x, y = s.y, times = 1, fuse?: number) {
  s.streak = Math.min(T.STREAK_MAX, s.streak + 1)
  s.streakLeft = T.STREAK_S
  s.best = Math.max(s.best, s.streak)
  s.tricks++
  if (kind !== 'flip') s.fuse = Math.min(T.FULL_FUSE, s.fuse + (fuse ?? T.FUSE[kind]))
  const points = T.POINTS[kind] * times * s.streak * worth(s)
  s.score += points
  emit?.({ type: 'trick', trick: kind, points, streak: s.streak, x, y })
}

/** Blown up, knocked down or run straight through. From close by it pays double, and pushes the spark back. */
function smash(s: Run, b: Block, by: 'stick' | WeaponKind | 'wallet', emit: Emit, chained = false) {
  over(s, b.id)
  const x = blockX(b, s.x)
  if (b.chain) light(s, b)
  const close = !chained && by !== 'wallet' && (by === 'hammer' || x - s.x < T.CLOSE_S * s.pace)
  // A row of kegs counts as one move, however many it takes.
  const chain = chained ? ++s.chained : b.chain ? s.chained : 0
  emit?.({ type: 'smash', skin: b.skin, by, id: b.id, x, y: b.y, w: b.w, h: b.h, close, chain })
  if (chained) {
    const points = T.POINTS.smash * chain * s.streak * worth(s)
    s.score += points
    s.chainPay += points
    s.fuse = Math.min(T.FULL_FUSE, s.fuse + T.FUSE.keg)
  } else trick(s, 'smash', emit, x + b.w / 2, b.y + Math.min(b.h, 90), close ? 2 : 1, close ? T.FUSE.close : T.FUSE.smash)
}

/** A keg goes off, whoever's fault it was. */
function light(s: Run, b: Block) {
  if (s.lit.length === 0) {
    s.chained = 1
    s.chainPay = 0
  }
  s.lit = [...s.lit, [b.id, s.t]]
}

function stumble(s: Run, b: Block, emit: Emit) {
  if (b.chain) light(s, b)
  if (s.diamond) {
    s.diamond = false
    s.grace = 0.8
    emit?.({ type: 'hit', skin: b.skin, id: b.id, x: b.x + b.w / 2, y: s.y, shielded: true })
    return
  }
  const stop = b.kind === 'stop'
  s.slow = stop ? 0.3 : 0.34
  s.slowBy = stop ? 0.2 : 0.62
  s.fuse += stop ? T.FUSE.stopLoss : T.tripAt(s.x)
  if (stop) {
    s.vy = Math.min(s.vy, 0)
    s.jumping = false
    s.leverage = 1
    s.leverageLeft = 0
  }
  s.grace = stop ? 0.7 : 0.55
  s.streak = 0
  s.boost = 0
  s.stumbles++
  s.lastHit = b.skin
  emit?.({ type: 'hit', skin: b.skin, id: b.id, x: b.x + b.w / 2, y: s.y, shielded: false })
}

// -------------------------------------------------------------------- moving

function to(s: Run, mode: Run['mode']) {
  s.mode = mode
  s.since = s.t
}

function launch(s: Run, x: number, y: number, h: number, emit: Emit, type: 'god' | 'spring' | 'save' | 'snag' | null) {
  const dur = Math.max(0.75, 2 * Math.sqrt((2 * h) / T.FALL_G))
  s.fly = { x0: s.x, y0: s.y, x1: x, y1: y, h, dur }
  s.flips = -1
  s.vy = 0
  s.jumping = s.dive = false
  s.back = s.slow = s.buffer = 0
  s.vaulting = -1
  s.grace = dur + 0.5
  to(s, 'fly')
  if (type) emit?.({ type, x: s.x, y: s.y })
}

/** The great stick: the feet find the side of it and keep running. */
function climb(s: Run, c: Candle, emit: Emit) {
  s.jumping = s.dive = s.stuck = false
  s.back = s.slow = s.buffer = 0
  s.vaulting = -1
  to(s, 'climb')
  emit?.({ type: 'climb', id: c.id, x: s.x, y: s.y })
}

function climbing(course: Course, s: Run, dt: number, emit: Emit) {
  let i = s.ci
  while (i < course.candles.length - 1 && (course.candles[i].kind !== 'tower' || course.candles[i].x < s.x)) i++
  const c = course.candles[i]
  s.vy = T.TOWER.v
  s.y += s.vy * dt
  s.peak = s.y
  if (s.y >= c.top - T.STEP) touch(s, c, emit)
}

/** Its fuse is up just as the runner is. */
function blastOff(s: Run, at: NonNullable<Candle['to']>, emit: Emit) {
  const points = T.POINTS.tower * worth(s)
  s.score += points
  s.fuse = Math.min(T.FULL_FUSE, s.fuse + T.FUSE.tower)
  launch(s, at.x, at.y, at.h, emit, null)
  emit?.({ type: 'wicked', points, x: s.x, y: s.y })
}

/** Diamond hands: thrown clear of whatever just happened, onto the next solid stretch. */
function save(course: Course, s: Run, emit: Emit, how: 'save' | 'snag' = 'save') {
  const from = s.x + course.speed(s.x) * 0.7
  const at = course.candles.find((c, i) => i >= s.ci && c.role === 'road' && c.kind === 'solid' && c.x > from && c.w > 30 && !course.blocks.some(b => Math.abs(b.x - c.x) < 90) && course.candles[i + 1]?.kind === 'solid')
  const x = at ? at.x + at.w / 2 : from
  const y = at ? at.top : s.peak
  if (how === 'save') {
    s.diamond = false
    s.fuse = Math.max(s.fuse, 0.7)
  }
  s.late *= 0.4
  launch(s, x, y, Math.max(how === 'save' ? 150 : 60, y - s.y + (how === 'save' ? 120 : 70)), emit, how)
}

function die(course: Course, s: Run, cause: Cause, emit: Emit) {
  if (s.diamond) return save(course, s, emit)
  if (cause === 'fall' && s.fuse > -T.FUSE.snag) {
    // The fuse catches on the edge, and what is left of it pulls the runner back up.
    s.fuse += T.FUSE.snag
    s.streak = 0
    s.leverage = 1
    s.leverageLeft = 0
    s.stumbles++
    return save(course, s, emit, 'snag')
  }
  s.cause = cause
  to(s, 'dead')
  emit?.({ type: 'dead', cause, x: s.x, y: s.y })
}

function leap(s: Run, vy: number, emit: Emit, quiet = false) {
  s.vy = vy
  s.jumping = true
  s.loose = 0
  s.lip = -1e9
  s.dive = false
  s.coyote = s.buffer = 0
  s.peak = s.y
  s.stuck = false
  s.ground = -1
  to(s, 'air')
  if (!quiet) emit?.({ type: 'jump', x: s.x, y: s.y })
}

function jumpFromGround(course: Course, s: Run, emit: Emit) {
  const v = course.speed(s.x)
  // Late is better: right in front of a hurdle, a hand goes down and the runner goes over it.
  if (s.grace <= 0) {
    for (let i = s.bi; i < course.blocks.length; i++) {
      const b = course.blocks[i]
      if (b.x - T.RUSH_MAX - s.x > T.VAULT_S * v) break
      const away = blockX(b, s.x) - T.BODY.half - s.x
      if (away > T.VAULT_S * v * (b.rush ? 1 + b.rush.k : 1) || b.kind !== 'low' || away < -8 || Math.abs(b.y - s.y) > 14 || b.h > T.VAULT_H || s.cleared.includes(b.id)) continue
      leap(s, Math.sqrt(2 * T.RISE_G * (b.h + 26)), emit, true)
      s.jumping = false
      s.vaulting = b.id
      over(s, b.id)
      s.boost = 0.42
      trick(s, 'vault', emit, b.x, b.y + b.h)
      return
    }
  }
  const on = s.ground >= 0 ? course.candles.find((c, i) => i >= s.ci && c.id === s.ground) : undefined
  const push = on ? liftSpeed(s, on) : 0
  leap(s, T.JUMP_V + Math.min(270, push * 0.5), emit)
  if (push > 120) trick(s, 'lift', emit)
}

function land(course: Course, s: Run, c: Candle, top: number, emit: Emit) {
  s.steps = 0
  s.blown = false
  const drop = s.peak - top
  const flew = s.mode === 'fly'
  const v = flew ? 1000 : Math.max(0, -s.vy)
  s.y = top
  s.vy = 0
  s.jumping = false
  s.vaulting = -1
  s.back = 0
  s.stuck = false
  const down = s.dive || s.downBuffer > 0
  s.dive = false
  if (down) {
    s.downBuffer = 0
    to(s, 'slide')
    s.lastRoll = s.t
    if (drop > 165) {
      trick(s, 'roll', emit)
      s.boost = T.ROLL_BOOST_S
    }
  } else {
    to(s, 'run')
    if (drop > 215 && s.grace <= 0) {
      s.slow = 0.26
      s.slowBy = 0.74
      s.fuse += T.FUSE.hardLanding
      emit?.({ type: 'hard', x: s.x, y: s.y })
    }
  }
  s.peak = s.stood = top
  emit?.({ type: 'land', x: s.x, y: s.y, v })
  if (c.role === 'road' && c.x - s.edge > 44 && !flew) trick(s, 'leap', emit)
  touch(s, c, emit)
}

/**
 * Off the wall and over it. The kick is worked out from how far there is to go,
 * so one is always enough where the legs allow it: a clean one goes high over
 * the top, a late one only just makes it.
 */
function kick(course: Course, s: Run, emit: Emit) {
  const { side } = s
  s.offWall = -1
  const pit = s.y < s.stood - 12
  const clean = !pit && s.loose <= 1 && s.mode === 'wall' && s.t - s.since <= T.CLEAN_S
  const pace = course.speed(s.x)
  if (Math.abs(s.x - s.kickX) > 200) {
    s.kickX = s.x
    s.kicks = 0
  }
  s.kicks++
  let lip = 1e9
  // Is there a candle hanging behind to cross to?
  let across = 0
  if (side === 1) {
    const wall = faceAhead(course, s, s.x + T.BODY.half + 3, s.y, T.BODY.stand)
    if (wall && wall.role !== 'hang') lip = topOf(s, wall)
    for (let i = s.ci; i < course.candles.length && course.candles[i].x < s.x; i++) {
      const c = course.candles[i]
      const right = c.x + c.w
      if (c.role === 'hang' && right <= s.x - 4 && s.x - right < T.KICK_REACH && c.bottom < s.y + 130) across = Math.max(across, 0.0001 + s.x - T.BODY.half - right)
    }
  }
  const rise = lip - s.y
  const need = (over: number) => Math.sqrt(2 * T.RISE_G * (Math.max(0, rise) + over))
  const least = need(clean ? T.CLEAN_OVER : T.LATE_OVER)
  const most = clean ? T.CLEAN_MAX : T.KICK_V
  const there = side === 1 && least <= most
  const vy = there ? (clean ? Math.min(most, need(T.CLEAN_HIGH)) : least) : T.KICK_V
  leap(s, vy, emit, true)
  s.jumping = there && clean
  s.lip = there ? lip : -1e9
  if (side === 1) {
    if (there) {
      // Out and back in, so that the feet are over the top just as the runner is back at it.
      const t = (least - Math.sqrt(Math.max(0, least * least - 2 * T.RISE_G * (rise + 6)))) / T.RISE_G
      s.backV = T.KICK_BACK_V
      s.back = Math.max(0.03, t / (1 + T.KICK_BACK_V / pace))
    } else if (across) {
      s.backV = Math.max(T.KICK_CROSS_V, pace)
      s.back = across / s.backV + 0.05
    } else {
      s.backV = T.KICK_BACK_V
      s.back = T.KICK_BACK_S
    }
  }
  // One wall pays once, and a shaft a few times, or the way to win would be to stay there. Climbing out of a hole pays nothing.
  const pays = !pit && (across || side === -1 ? s.kicks <= 4 : s.kicks === 1)
  if (clean && there) s.boost = T.CLEAN_BOOST_S
  if (pays) trick(s, clean && there ? 'breakout' : 'kick', emit)
  else emit?.({ type: 'jump', x: s.x, y: s.y })
}

/** Moves the feet along by dx, stopping at the side of anything too tall to step onto. Returns the candle in the way. */
function advance(course: Course, s: Run, dx: number): Candle | null {
  const front = s.x + dx + T.BODY.half
  const c = faceAhead(course, s, front, s.y, height(s))
  if (!c) {
    s.x += dx
    return null
  }
  s.x = Math.max(s.x, c.x - T.BODY.half)
  return c
}

export function step(course: Course, s: Run, input: Input, emit: Emit = null): void {
  if (s.mode === 'dead') return
  const dt = T.DT
  s.t += dt
  const v = course.speed(s.x)
  const { candles, blocks, ropes, items } = course

  s.buffer = input.jump ? T.BUFFER_S : Math.max(0, s.buffer - dt)
  s.downBuffer = input.down ? T.BUFFER_S : input.downHold && s.mode === 'air' && s.dive ? T.BUFFER_S : Math.max(0, s.downBuffer - dt)
  s.coyote = Math.max(0, s.coyote - dt)
  s.slow = Math.max(0, s.slow - dt)
  s.boost = Math.max(0, s.boost - dt)
  s.grace = Math.max(0, s.grace - dt)
  s.cool = Math.max(0, s.cool - dt)
  s.swinging = Math.max(0, s.swinging - dt)
  s.guard = Math.max(0, s.guard - dt)
  if (input.jump && s.mode === 'air') s.loose++
  if (s.streakLeft > 0 && (s.streakLeft -= dt) <= 0) s.streak = 0
  if (s.leverageLeft > 0 && (s.leverageLeft -= dt) <= 0) s.leverage = 1

  while (s.ci < candles.length - 1 && candles[s.ci].x + candles[s.ci].w < s.x - 240) s.ci++
  while (s.bi < blocks.length - 1 && blocks[s.bi].x + blocks[s.bi].w < s.x - 60) s.bi++
  while (s.ri < ropes.length - 1 && ropes[s.ri].x < s.x - 240) s.ri++
  while (s.ii < items.length - 1 && items[s.ii].x < s.x - 40) s.ii++

  // The fuse burns whatever the runner does.
  if (s.high > 0 && (s.high -= dt) <= 0) {
    s.high = 0
    emit?.({ type: 'sober', x: s.x, y: s.y })
  }
  if (s.mode !== 'fly' && s.mode !== 'climb' && s.guard <= 0 && s.high <= 0) s.fuse -= T.burnAt(s.x, s.fuse) * (1 + 0.5 * doublings(s.leverage)) * dt

  const was = s.x
  const quick = Math.max(s.high > 0 ? T.HIGH_PACE : 1, T.STREAK_PACE.find(([from]) => s.streak >= from)?.[1] ?? 1)
  const pace = (s.pace = v * (s.slow > 0 ? s.slowBy : Math.max(s.boost > 0 ? 1.12 : 1, quick)))

  if (s.mode === 'run' || s.mode === 'slide') onGround(course, s, input, pace, dt, emit)
  else if (s.mode === 'air') inAir(course, s, input, pace, dt, emit)
  else if (s.mode === 'wall') onWall(course, s, dt, emit)
  else if (s.mode === 'climb') climbing(course, s, dt, emit)
  else if (s.mode === 'swing') onRope(course, s, emit)
  else if (s.mode === 'fly') flying(course, s, input, emit)

  if (s.mode === 'dead' as Run['mode']) return
  // Whatever holds the runner up, a wall or a trip, the chart goes on without them: all of what they didn't run is lost.
  const ran = s.x - was
  if (s.mode === 'wall' || s.stuck || s.back > 0 || s.slow > 0 || (s.kicks > 0 && s.mode === 'air' && ran < v * dt * 0.5)) s.late += Math.max(0, v * dt - ran)
  else s.late = Math.max(0, s.late - T.LATE_BACK * v * dt)
  if (s.late >= T.lateMax(v)) return die(course, s, 'edge', emit)
  jolted(course, s, was, emit)
  arms(course, s, input, pace, dt, emit)
  hazards(course, s, emit)
  pickUp(course, s, emit)
  if (s.fuse <= 0) {
    s.fuse = 0
    die(course, s, 'spark', emit)
  }
}

/** Says so when the roof overhead comes down another step. */
function jolted(course: Course, s: Run, was: number, emit: Emit) {
  if (!emit) return
  for (const r of course.roofs) {
    if (s.x < r.x0 || was > r.x1) continue
    const n = r.jolts.findIndex(j => was < j.x && s.x >= j.x)
    if (n >= 0) emit({ type: 'jolt', n, last: false, x: s.x, y: r.base + r.jolts[n].room })
    else if (was <= r.x1 && s.x > r.x1) emit({ type: 'jolt', n: r.jolts.length, last: true, x: s.x, y: r.base })
  }
}

function onGround(course: Course, s: Run, input: Input, pace: number, dt: number, emit: Emit) {
  const roof = s.mode === 'slide' && lowRoof(course, s)
  if (s.buffer > 0) {
    // Under something low the jump waits until there is room for it.
    if (roof) s.buffer = T.BUFFER_S
    else {
      jumpFromGround(course, s, emit)
      return
    }
  }
  if (s.downBuffer > 0 && s.mode === 'run') {
    s.downBuffer = 0
    s.boost = Math.max(s.boost, T.SLIDE_BOOST_S)
    to(s, 'slide')
  }
  if (s.mode === 'slide' && !roof) {
    const age = s.t - s.since
    if (age > T.SLIDE_MAX_S || (age > T.SLIDE_MIN_S && !input.downHold)) to(s, 'run')
  }
  if (s.mode === 'run' && roofAt(course, s.x) < s.y + T.BODY.stand - 2) {
    // It comes down on a head that should not have been there, and the rest goes down with it.
    if (s.grace <= 0 && s.guard <= 0) stumble(s, { id: -1, kind: 'high', skin: 'margin', x: s.x, w: 0, y: s.y, h: 0 }, emit)
    to(s, 'slide')
  }
  const wall = advance(course, s, pace * dt)
  if (wall?.kind === 'tower') return climb(s, wall, emit)
  if (wall) {
    const top = topOf(s, wall)
    if (wall.role !== 'hang' && top - s.y <= 46) {
      s.y = top
      s.slow = 0.22
      s.slowBy = 0.7
      s.fuse += T.FUSE.clamber
      s.x += 2
      emit?.({ type: 'clamber', x: s.x, y: s.y })
    } else {
      if (!s.stuck) emit?.({ type: 'bump', x: s.x, y: s.y })
      s.stuck = true
      s.fuse += T.FUSE.wall * dt
    }
  } else s.stuck = false
  const on = under(course, s, s.y, T.STEP)
  const top = on ? topOf(s, on) : -Infinity
  if (on && (top >= s.y - 22 || on.id === s.ground)) {
    s.y = s.peak = s.stood = top
    if (on.id !== s.ground || (on.kind !== 'solid' && touchedAt(s, on.id) < 0)) touch(s, on, emit)
  } else {
    s.ground = -1
    s.coyote = T.COYOTE_S
    s.vy = 0
    s.jumping = false
    s.dive = false
    s.peak = s.y
    to(s, 'air')
  }
  // Riding a red one all the way down counts as falling.
  fallen(course, s, emit)
}

function inAir(course: Course, s: Run, input: Input, pace: number, dt: number, emit: Emit) {
  if (s.buffer > 0 && s.coyote > 0) {
    jumpFromGround(course, s, emit)
    return
  }
  if (input.down) {
    s.dive = true
    s.jumping = false
    s.vy = Math.min(s.vy, -T.DIVE_V)
    s.coyote = 0
    emit?.({ type: 'dive', x: s.x, y: s.y })
  }
  if (s.jumping) {
    if (s.vy <= 0) s.jumping = false
    else if (!input.hold && s.t - s.since >= T.MIN_JUMP_S) {
      s.vy = s.lip > -1e8 ? Math.min(s.vy, Math.sqrt(2 * T.RISE_G * (Math.max(0, s.lip - s.y) + T.CLEAN_OVER))) : s.vy * T.JUMP_CUT
      s.jumping = false
    }
  }
  if (input.jump && s.offWall > 0 && s.t - s.offWall < T.WALL_COYOTE_S) return kick(course, s, emit)
  if (input.jump && s.cats > 0) {
    // Close to the ground the press is meant for the landing, not for the cat.
    const below = under(course, s, s.y, 0)
    if (!below || s.vy > 0 || s.y - topOf(s, below) > 34) {
      s.cats--
      leap(s, T.CAT_V, emit, true)
      emit?.({ type: 'cat', x: s.x, y: s.y })
    }
  }
  const hang = input.hold && !s.dive && s.vaulting < 0 && Math.abs(s.vy) < T.HANG_V ? T.HANG_G : 1
  s.vy = Math.max(-T.MAX_FALL, s.vy - (s.vy > 0 ? T.RISE_G : T.FALL_G) * hang * dt)
  const from = s.y
  s.y += s.vy * dt
  s.peak = Math.max(s.peak, s.y)

  const roof = roofAt(course, s.x)
  if (s.y + T.BODY.stand > roof && s.mode === 'air') {
    s.y = Math.min(s.y, roof - T.BODY.stand)
    s.vy = Math.min(s.vy, 0)
    s.jumping = false
  }
  // A head against something hanging.
  if (s.vy > 0) {
    for (let i = s.ci; i < course.candles.length && course.candles[i].x < s.x + T.BODY.half; i++) {
      const c = course.candles[i]
      if (c.role === 'road' || c.x + c.w <= s.x - T.BODY.half) continue
      if (from + T.BODY.stand <= c.bottom + 6 && s.y + T.BODY.stand > c.bottom) {
        s.y = c.bottom - T.BODY.stand
        s.vy = 0
        s.jumping = false
      }
    }
  }

  if (s.back > 0) {
    s.back -= dt
    const left = s.x - s.backV * dt
    for (let i = s.ci; i < course.candles.length && course.candles[i].x < s.x; i++) {
      const c = course.candles[i]
      const right = c.x + c.w
      const top = c.role === 'hang' ? Infinity : topOf(s, c)
      if (right > s.x || left - T.BODY.half > right || top <= s.y + T.LEDGE || c.bottom >= s.y + T.BODY.stand - 10) continue
      s.x = right + T.BODY.half
      s.side = -1
      s.back = 0
      s.ground = -1
      to(s, 'wall')
      return
    }
    s.x = left
  } else {
    const wall = advance(course, s, pace * dt)
    if (wall?.kind === 'tower') return climb(s, wall, emit)
    if (wall) {
      const top = wall.role === 'hang' ? Infinity : topOf(s, wall)
      if (top - s.y <= T.LEDGE) {
        s.x += 2
        land(course, s, wall, top, emit)
      } else if (s.vy > 0 && s.lip > s.y && s.y + (s.vy * s.vy) / (2 * T.RISE_G) >= s.lip) {
        // Already on the way over: brush past it instead of catching hold again.
      } else {
        s.side = 1
        s.vaulting = -1
        // On the way up, the feet find the wall and keep going.
        if (s.vy > 0) s.vy = Math.max(s.vy, T.WALL_RUN_V)
        else s.vy *= 0.2
        to(s, 'wall')
      }
      return
    }
  }

  if (tread(course, s, from, emit)) return
  const reach = grabbable(course, s)
  if (reach) return grab(course, s, reach, emit)

  if (s.vy <= 0) {
    const c = under(course, s, from, T.STEP - 6)
    if (c) {
      const top = topOf(s, c)
      if (s.y <= top) return land(course, s, c, top, emit)
    }
  }
  fallen(course, s, emit)
}

/** Feet coming down on something that is coming the other way. */
function tread(course: Course, s: Run, from: number, emit: Emit): boolean {
  // A press just after counts as well.
  if (s.stepAt > 0 && s.t - s.stepAt < T.TREAD_LATE_S && s.buffer > 0) {
    s.stepAt = -1
    spring(course, s, emit)
    return true
  }
  if (s.vy > 0) return false
  const pressed = s.buffer > 0
  for (let i = s.bi; i < course.blocks.length && course.blocks[i].x < s.x + T.BODY.half + T.RUSH_MAX; i++) {
    const b = course.blocks[i]
    if (!b.rush || s.cleared.includes(b.id)) continue
    const x = blockX(b, s.x)
    const top = b.y + b.h
    if (Math.abs(x + b.w / 2 - s.x) > b.w / 2 + 12 + (pressed ? 0.06 * s.pace * (1 + b.rush.k) : 0)) continue
    if (from < top - 10 || s.y > top + (pressed ? 40 : 4)) continue
    over(s, b.id)
    s.steps++
    s.grace = Math.max(s.grace, 0.14)
    emit?.({ type: 'tread', skin: b.skin, id: b.id, x, y: b.y, w: b.w, h: b.h, row: s.steps })
    if (pressed) spring(course, s, emit)
    else {
      leap(s, T.TREAD_V, emit, true)
      s.jumping = false
      s.stepAt = s.t
      trick(s, 'hop', emit)
    }
    return true
  }
  return false
}

/** Off its back and on to the next one, if there is a next one. */
function spring(course: Course, s: Run, emit: Emit) {
  let wait = Infinity
  for (let i = s.bi; i < course.blocks.length && course.blocks[i].x < s.x + 1.4 * s.pace + T.RUSH_MAX; i++) {
    const b = course.blocks[i]
    if (!b.rush || s.cleared.includes(b.id)) continue
    const t = (blockX(b, s.x) + b.w / 2 - s.x) / (s.pace * (1 + b.rush.k))
    if (t > 0.3) wait = Math.min(wait, t)
  }
  // Up and down again at the height it left takes 0.00086 s for every unit of speed.
  leap(s, wait < 0.95 ? Math.max(T.TREAD_LOW, Math.min(T.TREAD_HIGH, wait / 0.00086)) : T.TREAD_FREE, emit, true)
  s.jumping = false
  s.grace = Math.max(s.grace, 0.14)
  trick(s, 'tread', emit, s.x, s.y, Math.min(3, Math.max(1, s.steps)))
}

function fallen(course: Course, s: Run, emit: Emit) {
  let low = Infinity
  // Everything near, and always the next one, however far.
  for (let i = s.ci; i < course.candles.length; i++) {
    const c = course.candles[i]
    if (c.role !== 'road') continue
    low = Math.min(low, c.top)
    if (c.x > s.x + 420) break
  }
  if (s.y < low - (s.diamond || s.fuse > -T.FUSE.snag ? 150 : 250)) die(course, s, 'fall', emit)
}

function onWall(course: Course, s: Run, dt: number, emit: Emit) {
  if (s.buffer > 0) return kick(course, s, emit)
  if (s.vy > 0) {
    s.vy -= T.WALL_G * dt
    s.stall = s.t
  } else {
    // Hands hold for a moment, then start to slip.
    s.vy = s.t - Math.max(s.since, s.stall) < T.WALL_GRIP_S ? s.vy * 0.8 : Math.max(-300, s.vy - 1300 * dt)
    s.fuse += T.FUSE.wall * dt
  }
  const from = s.y
  s.y += s.vy * dt
  if (s.side === 1) {
    const wall = faceAhead(course, s, s.x + T.BODY.half + 3, s.y, T.BODY.stand)
    if (!wall) {
      // Over the top, or slipped out below.
      const over = under(course, { ...s, x: s.x + T.BODY.half + 4 }, s.y, T.STEP)
      const top = over ? topOf(s, over) : -Infinity
      if (over && s.y - top < T.STEP + 4 && s.y >= top - T.STEP) {
        s.x += 2
        s.vy = Math.min(s.vy, 0)
        return land(course, s, over, top, emit)
      }
      to(s, 'air')
      s.offWall = s.t
      return
    }
    const top = wall.role === 'hang' ? Infinity : topOf(s, wall)
    if (top - s.y <= (s.vy > 0 ? T.LEDGE : T.MANTLE)) {
      s.x += 2
      s.peak = top
      emit?.({ type: 'mantle', x: s.x, y: top })
      land(course, s, wall, top, emit)
      s.boost = Math.max(s.boost, 0.35)
      return
    }
  } else {
    let held = false
    for (let i = s.ci; i < course.candles.length && course.candles[i].x < s.x; i++) {
      const c = course.candles[i]
      if (Math.abs(c.x + c.w - (s.x - T.BODY.half)) < 4 && c.bottom < s.y + T.BODY.stand - 10 && (c.role === 'hang' || topOf(s, c) > s.y)) held = true
    }
    if (!held) {
      s.offWall = s.t
      to(s, 'air')
      return
    }
  }
  if (s.vy <= 0) {
    const c = under(course, s, from, 2)
    if (c && s.y <= topOf(s, c)) return land(course, s, c, topOf(s, c), emit)
  }
  fallen(course, s, emit)
}

function grabbable(course: Course, s: Run) {
  for (let i = s.ri; i < course.ropes.length && course.ropes[i].x < s.x + 40; i++) {
    const r = course.ropes[i]
    const [hx, hy] = [s.x + T.HAND.x, s.y + T.HAND.y]
    if (r.id > s.lastRope && Math.abs(hx - r.x) < 13 && hy < r.y - r.len * 0.35 && hy > r.y - r.len - T.ROPE_REACH) return r
  }
  return null
}

function grab(course: Course, s: Run, r: Course['ropes'][number], emit: Emit) {
  s.rope = r.id
  s.lastRope = r.id
  s.ropeR = Math.min(r.len + T.ROPE_REACH, Math.max(r.len * 0.7, r.y - s.y - T.HAND.y))
  s.ropeDx = s.x + T.HAND.x - r.x
  s.vy = 0
  s.jumping = s.dive = false
  s.back = s.buffer = 0
  s.vaulting = -1
  s.peak = s.y
  to(s, 'swing')
  emit?.({ type: 'grab', x: s.x, y: s.y })
}

/** The angle of the rope, and how far through the swing it is (0 to 1). */
export function swingAt(s: Run, v: number): { angle: number; p: number } {
  const w = (1.12 * v) / (s.ropeR * T.SWING_ARC)
  const p = Math.min(1, (w * (s.t - s.since)) / (Math.PI / 2))
  return { angle: T.SWING_ARC * sin((p * Math.PI) / 2), p }
}

function onRope(course: Course, s: Run, emit: Emit) {
  let r = course.ropes[s.ri]
  for (let i = s.ri; i < course.ropes.length && r.id !== s.rope; i++) r = course.ropes[i]
  const { angle, p } = swingAt(s, course.speed(r.x))
  const [ox, oy] = [s.x, s.y]
  s.x = r.x + s.ropeR * sin(angle) - T.HAND.x + s.ropeDx * (1 - p)
  s.y = r.y - s.ropeR * cos(angle) - T.HAND.y
  const wall = faceAhead(course, { ...s, x: ox }, s.x + T.BODY.half, s.y, T.BODY.stand)
  if (wall) s.x = ox
  if (s.buffer > 0 && p > 0.3) {
    leap(s, 430 + 380 * p, emit, true)
    s.jumping = false
    s.boost = 0.3
    s.peak = Math.max(oy, s.y)
    trick(s, 'swing', emit)
  } else if (p >= 0.97 || wall) {
    leap(s, 440, emit, true)
    s.jumping = false
  }
}

function flying(course: Course, s: Run, input: Input, emit: Emit) {
  const f = s.fly!
  const p = Math.min(1, (s.t - s.since) / f.dur)
  s.x = f.x0 + (f.x1 - f.x0) * p
  s.y = f.y0 + (f.y1 - f.y0) * p + 4 * f.h * p * (1 - p)
  // Nothing to steer up here, so a press turns a somersault.
  if (input.jump && p < 0.86 && s.t - s.flips > 0.3) {
    s.flips = s.t
    s.buffer = 0
    trick(s, 'flip', emit)
  }
  if (p < 1) return
  s.fly = null
  s.buffer = 0
  s.peak = f.y1
  s.y = f.y1 + 0.01
  const c = under(course, s, s.y, T.STEP)
  if (c) land(course, s, c, topOf(s, c), emit)
  else to(s, 'air')
}

// ------------------------------------------------------- things along the way

function hazards(course: Course, s: Run, emit: Emit) {
  const h = height(s)
  for (let i = s.bi; i < course.blocks.length && course.blocks[i].x < s.x + T.BODY.half + T.RUSH_MAX; i++) {
    const b = course.blocks[i]
    const x = blockX(b, s.x)
    if (x >= s.x + T.BODY.half || s.cleared.includes(b.id)) continue
    if (x + b.w <= s.x - T.BODY.half) {
      // Got by without touching it: a hop or a slide, counted once.
      over(s, b.id)
      // Only if it was in the way: with two storeys, half of them are not.
      if (b.kind === 'low' && s.grace <= 0 && s.y >= b.y - 8) trick(s, 'hop', emit)
      else if (b.kind === 'high' && s.grace <= 0 && s.mode === 'slide' && s.y < b.y) trick(s, 'slide', emit)
      continue
    }
    if (b.y >= s.y + h - 3 || b.y + b.h <= s.y + 5) continue
    if (s.guard > 0) smash(s, b, 'wallet', emit)
    else if (s.grace <= 0 && s.mode !== 'fly') {
      over(s, b.id)
      stumble(s, b, emit)
    }
  }
}

// --------------------------------------------------------------------- firing

/** The nearest thing ahead worth throwing something at. */
export function target(course: Course, s: Run, reach: number): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null
  const near = (x: number, y: number) => {
    if (x > s.x + 24 && x < s.x + reach && Math.abs(y - s.y) < 260 && (!best || x < best.x)) best = { x, y }
  }
  for (let i = s.bi; i < course.blocks.length && course.blocks[i].x < s.x + reach + T.RUSH_MAX; i++) {
    const b = course.blocks[i]
    if (!s.cleared.includes(b.id)) near(blockX(b, s.x) + b.w / 2, b.y + Math.min(b.h, 70) / 2)
  }
  for (let i = s.ii; i < course.items.length && course.items[i].x < s.x + reach; i++) {
    const it = course.items[i]
    if (falling(s, it)) near(it.x, itemY(it, s.x))
  }
  return best
}

/** A row of kegs: each one that goes takes whatever stands near it, and lights the next. */
function burn(course: Course, s: Run, emit: Emit) {
  if (s.t - s.lit[s.lit.length - 1][1] > 2) {
    s.lit = []
    return
  }
  const { blocks } = course
  for (const [id, at] of s.lit) {
    let i = Math.max(0, s.bi - 8)
    while (i < blocks.length && blocks[i].id !== id) i++
    const b = blocks[i]
    if (!b) continue
    const next = blocks.slice(i + 1, i + 8).find(q => q.chain === b.chain)
    // The step after it was lit, it goes.
    if (s.t - at < T.DT * 1.5) {
      const mid = b.x + b.w / 2
      for (let j = Math.max(0, i - 3); j < blocks.length && blocks[j].x < mid + T.KEG + T.RUSH_MAX; j++) {
        const q = blocks[j]
        const x = blockX(q, s.x)
        if (!q.chain && !s.cleared.includes(q.id) && x < mid + T.KEG && x + q.w > mid - T.KEG && q.y < b.y + T.KEG) smash(s, q, 'stick', emit, true)
      }
      if (!next && s.chained > 1) emit?.({ type: 'chain', n: s.chained, points: s.chainPay, x: mid, y: b.y })
    }
    if (next && !s.cleared.includes(next.id) && s.t >= at + (next.x - b.x) / (T.CORD_K * course.speed(b.x))) smash(s, next, 'stick', emit, true)
  }
}

function arms(course: Course, s: Run, input: Input, pace: number, dt: number, emit: Emit) {
  if (s.lit.length > 0) burn(course, s, emit)
  s.trigger = input.fire ? 0.14 : Math.max(0, s.trigger - dt)
  if (s.trigger > 0 && s.cool <= 0) fire(course, s, pace, emit)
  if (s.swinging > 0) sweep(course, s, T.HAMMER_REACH, 'hammer', emit)
  if (s.shots.length > 0) s.shots = s.shots.map(shot => fly(course, s, { ...shot }, dt, emit)).filter(shot => shot !== null)
}

/** Whether the fall the runner is in ends on nothing. */
function lost(course: Course, s: Run): boolean {
  let { y, vy } = s
  const tick = 0.025
  for (let t = 0; t < 0.9; t += tick) {
    const x = s.x + s.pace * t
    vy = Math.max(-T.MAX_FALL, vy - T.FALL_G * tick)
    const next = y + vy * tick
    for (let i = s.ci; i < course.candles.length && course.candles[i].x < x + T.BODY.half; i++) {
      const c = course.candles[i]
      if (c.role === 'hang' || c.x + c.w <= x - T.BODY.foot) continue
      const top = topOf(s, c)
      if (top <= y + T.LEDGE && next <= top) return false
      if (top > y + T.LEDGE && c.bottom < y) return true
    }
    y = next
  }
  return true
}

function fire(course: Course, s: Run, pace: number, emit: Emit) {
  if (s.sticks > 0 && !s.blown && s.mode === 'air' && s.vy < 0) {
    // Nothing below but down: the stick goes off underfoot, and there is ground again for a moment.
    const under = s.dive ? 'dive' : lost(course, s) ? 'gap' : null
    if (under) {
      s.sticks--
      s.trigger = 0
      s.cool = T.COOL_S.stick
      leap(s, T.BLOWN_V, emit, true)
      s.jumping = false
      s.blown = true
      emit?.({ type: 'boom', kind: 'stick', x: s.x, y: s.y - 46, under })
      for (let i = s.bi; i < course.blocks.length && course.blocks[i].x < s.x + T.BLAST + T.RUSH_MAX; i++) {
        const b = course.blocks[i]
        const x = blockX(b, s.x)
        if (x < s.x + T.BLAST && x + b.w > s.x - T.BLAST && b.y < s.y + 40 && b.y + b.h > s.y - 46 - T.BLAST && !s.cleared.includes(b.id)) smash(s, b, 'stick', emit)
      }
      return
    }
  }
  const [x, y] = [s.x + 14, s.y + (s.mode === 'slide' ? 16 : 40)]
  const { weapon } = s
  s.trigger = 0
  if (!weapon && s.sticks <= 0) {
    s.cool = 0.2
    emit?.({ type: 'empty', x, y })
    return
  }
  s.cool = T.COOL_S[weapon ?? 'stick']
  emit?.({ type: 'fire', kind: weapon ?? 'stick', x, y })
  if (weapon && --s.ammo <= 0) s.weapon = null
  if (!weapon) s.sticks--
  if (weapon === 'hammer') {
    s.swinging = T.HAMMER_S
    return
  }
  if (weapon === 'laser') return sweep(course, s, T.LASER_REACH, 'laser', emit)
  if (weapon === 'shotgun') return sweep(course, s, T.SHOTGUN_REACH, 'shotgun', emit)
  const shot: Shot = { id: ++s.shotIds, kind: weapon === 'pistol' ? 'bullet' : weapon ? 'candle' : 'stick', x, y, vx: 0, vy: 0, age: 0 }
  if (shot.kind === 'candle') shot.vx = pace + T.ROCKET_V
  else if (shot.kind === 'bullet') {
    shot.vx = pace + T.BULLET_V
    // It meets whatever is next where that will be, or goes straight on.
    const at = target(course, s, 640)
    shot.vy = at ? Math.max(-900, Math.min(900, ((at.y - y) / Math.max(40, at.x - x)) * shot.vx)) : 0
  }
  else {
    shot.vx = pace + T.STICK_V
    // Thrown so that it comes down on whatever is next.
    const at = target(course, s, 760)
    const t = at ? Math.min(0.7, Math.max(0.08, (at.x - x) / shot.vx)) : 0.4
    shot.vy = at ? Math.max(-420, Math.min(460, (at.y - y) / t + (T.STICK_G * t) / 2)) : 190
  }
  s.shots = [...s.shots, shot]
}

/** Everything within reach goes at once. */
function sweep(course: Course, s: Run, reach: number, by: 'laser' | 'hammer' | 'shotgun', emit: Emit) {
  const [low, high] = by === 'laser' ? [s.y - 160, s.y + 300] : by === 'shotgun' ? [s.y - 70, s.y + 190] : [s.y - 34, s.y + 128]
  for (let i = s.bi; i < course.blocks.length && course.blocks[i].x < s.x + reach + T.RUSH_MAX; i++) {
    const b = course.blocks[i]
    const x = blockX(b, s.x)
    if (x > s.x + reach || x + b.w < s.x - 20 || b.y > high || b.y + b.h < low || s.cleared.includes(b.id)) continue
    smash(s, b, by, emit)
  }
  for (let i = s.ii; i < course.items.length && course.items[i].x < s.x + reach; i++) {
    const it = course.items[i]
    if (falling(s, it) && itemY(it, s.x) < high) take(s, it, emit)
  }
}

/** One step of a shot. Null when it is over. */
function fly(course: Course, s: Run, shot: Shot, dt: number, emit: Emit): Shot | null {
  shot.age += dt
  if (shot.kind === 'candle') {
    // It leans towards what it is after.
    const at = target(course, { ...s, x: shot.x - 24 }, 420)
    if (at) shot.vy += (Math.max(-520, Math.min(520, (at.y - shot.y) * 7)) - shot.vy) * Math.min(1, dt * 16)
  } else if (shot.kind === 'stick') shot.vy -= T.STICK_G * dt
  shot.x += shot.vx * dt
  shot.y += shot.vy * dt
  // Out of reach a bullet is only gone.
  if (shot.kind === 'bullet' && shot.age > T.BULLET_S) return null
  let hit = shot.age > (shot.kind === 'candle' ? T.ROCKET_S : T.STICK_S)
  for (let i = s.bi; !hit && i < course.blocks.length && course.blocks[i].x < shot.x + T.RUSH_MAX; i++) {
    const b = course.blocks[i]
    const x = blockX(b, s.x)
    hit = shot.x > x - 14 && shot.x < x + b.w + 14 && shot.y > b.y - 12 && shot.y < b.y + b.h + 12 && !s.cleared.includes(b.id)
  }
  for (let i = s.ii; !hit && i < course.items.length && course.items[i].x < shot.x + 40; i++) {
    const it = course.items[i]
    hit = falling(s, it) && Math.abs(it.x - shot.x) < 34 && Math.abs(itemY(it, s.x) - shot.y) < 52
  }
  for (let i = s.ci; !hit && i < course.candles.length && course.candles[i].x < shot.x + 4; i++) {
    const c = course.candles[i]
    hit = c.x + c.w > shot.x && c.bottom < shot.y && (c.role === 'hang' || c.top > shot.y)
  }
  hit ||= shot.y > roofAt(course, s.x)
  if (!hit) return shot
  emit?.({ type: 'boom', kind: shot.kind, x: shot.x, y: shot.y })
  const wide = shot.kind === 'stick' ? T.BLAST : shot.kind === 'candle' ? 40 : 20
  for (let i = s.bi; i < course.blocks.length && course.blocks[i].x < shot.x + wide + T.RUSH_MAX; i++) {
    const b = course.blocks[i]
    const x = blockX(b, s.x)
    if (x < shot.x + wide && x + b.w > shot.x - wide && b.y < shot.y + wide && b.y + b.h > shot.y - wide && !s.cleared.includes(b.id)) smash(s, b, shot.kind === 'stick' ? 'stick' : shot.kind === 'bullet' ? 'pistol' : 'launcher', emit)
  }
  for (let i = s.ii; i < course.items.length && course.items[i].x < shot.x + Math.max(wide, 34); i++) {
    const it = course.items[i]
    // Whatever stopped it is always had, however small the bang.
    if (falling(s, it) && Math.abs(it.x - shot.x) < Math.max(wide, 34) && Math.abs(itemY(it, s.x) - shot.y) < Math.max(wide, 52)) take(s, it, emit)
  }
  return null
}

function pickUp(course: Course, s: Run, emit: Emit) {
  const h = height(s)
  for (let i = s.ii; i < course.items.length && course.items[i].x < s.x + 28; i++) {
    const it = course.items[i]
    const big = it.kind !== 'dot' && it.kind !== 'bar'
    const r = big ? 27 : 22
    const y = itemY(it, s.x)
    if (Math.abs(it.x - s.x) > r || y < s.y - 14 || y > s.y + h + (big ? 18 : 12) || !there(s, it)) continue
    take(s, it, emit)
  }
}

function take(s: Run, it: Item, emit: Emit) {
  s.taken = [...s.taken.slice(-24), it.id]
  const { kind } = it
  if (kind === 'dot') {
    s.score += T.POINTS.dot * worth(s)
    s.fuse = Math.min(T.FULL_FUSE, s.fuse + T.FUSE.dot)
    if (++s.dots >= T.DOTS_A_STICK) {
      s.dots = 0
      s.sticks = Math.min(T.STICKS_MAX, s.sticks + 1)
    }
  } else if (kind === 'bar') {
    s.score += T.POINTS.bar * worth(s)
    s.fuse = Math.min(T.FULL_FUSE, s.fuse + T.FUSE.bar)
    s.sticks = Math.min(T.STICKS_MAX, s.sticks + 1)
  } else if (kind === 'bag') {
    s.sticks = Math.min(T.STICKS_MAX, s.sticks + T.BAG_STICKS)
    s.fuse = Math.min(T.FULL_FUSE, s.fuse + T.FUSE.bag)
  } else if (kind === 'airdrop') {
    s.opened = [...s.opened.slice(-2), it.pack!]
    s.fuse = Math.min(T.FULL_FUSE, s.fuse + T.FUSE.airdrop)
  } else if (kind === 'euphoria') {
    s.high = T.HIGH_S
    s.fuse = Math.min(T.FULL_FUSE, s.fuse + T.FUSE.euphoria)
  } else if (kind === 'diamond') s.diamond = true
  else if (kind === 'cat') s.cats = Math.min(3, s.cats + 1)
  else if (kind === 'copium') s.fuse = Math.min(T.FULL_FUSE, s.fuse + T.FUSE.copium)
  else if (kind === 'wallet') s.guard = T.GUARD_S
  else if (kind === 'leverage') {
    s.leverage = Math.min(T.LEVERAGE_MAX, s.leverage * 2)
    s.leverageLeft = T.LEVERAGE_S
  } else {
    s.weapon = kind
    s.ammo = T.AMMO[kind]
    s.cool = 0
  }
  emit?.({ type: 'item', kind, id: it.id, x: it.x, y: itemY(it, s.x) })
}
