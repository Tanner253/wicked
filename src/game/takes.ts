/**
 * The sounds worth some trouble: strings, a bell, bangs, metal, paper. Each is worked out once, sample by
 * sample, and kept, so that playing one costs a phone next to nothing. No files, no oscillators. Working
 * one out takes a while, so it is done a little at a time: everything here can stop halfway and go on later.
 */

const { abs, cos, exp, floor, max, min, PI, random, sin, tan, tanh } = Math

export interface Take {
  /** How many samples a second. The dark ones need half as many. */
  rate: number
  data: Float32Array<ArrayBuffer>
  /** What it sounds at when played as it is, for the ones that have a note. */
  hz: number
}
export type Job = Generator<undefined, Take>

const FULL = 44_100
const HALF = 22_050
/** How many samples are worked out in one go. */
const GO = 512

const noise = () => random() * 2 - 1
/** Down to a thousandth after `s` seconds. */
const fall = (t: number, s: number) => (t < 0 ? 0 : exp((-6.9 * t) / s))
/** Up over `a` seconds, then down. */
const swell = (t: number, a: number, s: number) => (t < a ? t / a : fall(t - a, s))
/** Up and down again over `s` seconds. */
const hump = (t: number, s: number) => sin(PI * min(1, t / s))
const wave = (turn: number) => sin(2 * PI * turn)

/** A filter that can be turned while it runs. */
class Filter {
  low = 0
  band = 0
  private a = 0
  private b = 0
  private k = 1
  private g1 = 0
  private g2 = 0
  private g3 = 0

  constructor(
    private readonly rate: number,
    hz = 1000,
    q = 1,
  ) {
    this.turn(hz, q)
  }

  turn(hz: number, q: number) {
    const g = tan((PI * min(hz, this.rate * 0.45)) / this.rate)
    this.k = 1 / q
    this.g1 = 1 / (1 + g * (g + this.k))
    this.g2 = g * this.g1
    this.g3 = g * this.g2
  }

  run(x: number): this {
    const v = x - this.b
    const band = this.g1 * this.a + this.g2 * v
    this.low = this.b + this.g2 * this.a + this.g3 * v
    this.a = 2 * band - this.a
    this.b = 2 * this.low - this.b
    // As loud in the middle whatever the width.
    this.band = this.k * band
    return this
  }
}

/** Something that goes round, at a speed that may change. */
const turner = (rate: number) => {
  let at = 0
  return (hz: number) => (at = (at + hz / rate) % 1)
}

/** As loud as it goes, and faded over the last few thousandths, so that nothing ends in a click. */
function level(data: Float32Array, rate: number, fade = 0.008) {
  const n = data.length
  const last = floor(rate * fade)
  for (let i = max(0, n - last); i < n; i++) data[i] *= (n - i) / last
  let top = 1e-6
  for (const v of data) top = max(top, abs(v))
  for (let i = 0; i < n; i++) data[i] /= top
}

/** Runs `make` over so many seconds. `turn` is only called now and then, for what is slow to work out. */
function* bake(long: number, rate: number, make: (t: number, i: number) => number, turn?: (t: number) => void, hz = 0, fade = 0.008): Job {
  const n = floor(long * rate)
  const data = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    if (turn && i % 32 === 0) turn(i / rate)
    data[i] = make(i / rate, i)
    if (i % GO === GO - 1) yield
  }
  level(data, rate, fade)
  return { rate, data, hz }
}

/** What the walls send back: the same again, later and duller, each wall answering the one before. */
function* echoes(job: Job, walls: readonly (readonly [s: number, loud: number])[], dull: number): Job {
  const take = yield* job
  const { data, rate } = take
  for (const [s, loud] of walls) {
    const d = floor(s * rate)
    let y = 0
    for (let i = d; i < data.length; i++) data[i] += (y += (data[i - d] - y) * dull) * loud
    yield
  }
  level(data, rate, 0.05)
  return take
}

/** A string, plucked: the kink the finger leaves in it goes round and round and wears smooth. */
function string(length: number, long: number, rate: number, o: { bright: number; nail: number; keep: number; dull: number; drive: number; pick: number }): Job {
  const line = new Float32Array(length)
  let y = 0
  // Twice round, so that the ends meet.
  for (let i = 0; i < length * 2; i++) line[i % length] = y += ((i % length < length * o.pick ? 1 - o.pick : -o.pick) + noise() * o.nail - y) * o.bright
  const mean = line.reduce((a, v) => a + v, 0) / length
  const top = line.reduce((a, v) => max(a, abs(v - mean)), 1e-6)
  for (let i = 0; i < length; i++) line[i] = (line[i] - mean) / top
  let at = 0
  let last = 0
  return bake(long, rate, () => {
    const now = line[at]
    line[at] = o.keep * ((1 - o.dull) * now + o.dull * last)
    last = now
    at = (at + 1) % length
    return tanh(now * o.drive)
  }, undefined, rate / (length + o.dull), long * 0.4)
}

/** Struck metal: so many tones, each with its own loudness and life. */
function struck(hz: number, long: number, rate: number, tones: readonly (readonly [by: number, loud: number, life: number])[], knock = 0, soft = 0.001): Job {
  // Turning a pair of numbers is a good deal cheaper than so many sines.
  const spin = tones.map(([by, loud, life]) => {
    const [w, fade] = [(2 * PI * hz * by) / rate, exp(-6.9 / (life * rate))]
    return { c: cos(w) * fade, s: sin(w) * fade, x: 0, y: loud }
  })
  return bake(long, rate, t => {
    let v = knock ? noise() * knock * fall(t, 0.012) : 0
    for (const p of spin) {
      const x = p.x * p.c + p.y * p.s
      p.y = p.y * p.c - p.x * p.s
      p.x = x
      v += x
    }
    return v * min(1, t / soft)
  }, undefined, hz)
}

/** A bang: a crack, a gust that closes, a push underneath, and what is left hanging in the street. */
function bang(long: number, o: { from: number; to: number; push: number; open: number; shut: number; close: number; gust: number; tail: number; hang: number; crack: number; grit?: number }): Job {
  const [gust, tail, bits] = [new Filter(HALF), new Filter(HALF), new Filter(HALF, 1900, 1.2)]
  const low = turner(HALF)
  return bake(long, HALF, t => {
    const push = wave(low(o.to + (o.from - o.to) * exp(-t * 26))) * fall(t, o.push)
    const blow = noise()
    let v = tanh(2.4 * (push * 0.85 + gust.run(blow).low * 1.9 * fall(t, o.gust) + blow * o.crack * fall(t, 0.014))) * min(1, t / 0.0006) + tail.run(noise()).low * o.tail * fall(t, o.hang) * min(1, t / 0.05)
    // Bits of it coming down.
    if (o.grit) v += bits.run(t > 0.09 && random() < 0.05 * fall(t - 0.09, long * 0.8) ? noise() * 5 : 0).band * o.grit
    return v
  }, t => {
    gust.turn(o.shut + (o.open - o.shut) * exp(-t * o.close), 0.75)
    tail.turn(260 + 1000 * exp(-t * 3), 0.7)
  })
}

/** Pieces of metal sliding home: at each of `at`, a clack. */
function clacks(long: number, at: readonly (readonly [s: number, loud: number, hz: number])[], scrape: number): Job {
  const filters = at.map(([, , hz]) => [new Filter(FULL, hz, 12), new Filter(FULL, hz * 1.63, 14), new Filter(FULL, hz * 2.71, 14)])
  const slide = new Filter(FULL, 2300, 1.4)
  const [from, to] = [at[0][0], at[at.length - 1][0]]
  return bake(long, FULL, t => {
    let v = t > from && t < to ? slide.run(noise()).band * scrape * hump(t - from, to - from) : 0
    for (const [i, [s, loud]] of at.entries()) {
      if (t < s) continue
      const hit = noise() * fall(t - s, 0.018)
      v += loud * (hit * 0.3 + filters[i][0].run(hit).band * 3 + filters[i][1].run(hit).band * 2 + filters[i][2].run(hit).band)
    }
    return v
  })
}

/** Something breaking up: many little knocks, fewer and fewer. */
function bits(long: number, many: number, hz: number, q: number, body: number): Job {
  const [a, b] = [new Filter(HALF, hz, q), new Filter(HALF, hz * 0.4, 1)]
  return bake(long, HALF, t => {
    const x = t < 0.004 || random() < many * fall(t, long * 0.75) ? noise() : 0
    return a.run(x).band * 3 + b.run(x * 0.5 + noise() * body * fall(t, 0.09)).low * 2
  })
}

/** In the order they are likely to be wanted: the band first, and the guitar last of the band. */
const RECIPES = {
  /** Dry, dark and close, with a finger on it. */
  bass: () => string(300, 0.75, HALF, { bright: 0.26, nail: 0.3, keep: 0.935, dull: 0.34, drive: 1.7, pick: 0.16 }),
  /** A leather heel on stone. */
  heel: () => {
    const f = new Filter(HALF, 1150, 1)
    const [low, knock] = [turner(HALF), turner(HALF)]
    return bake(0.17, HALF, t => wave(low(54 + 95 * exp(-t * 48))) * fall(t, 0.15) + wave(knock(300 + 160 * exp(-t * 90))) * 0.42 * fall(t, 0.055) + f.run(noise() * fall(t, 0.016)).band * 1.7)
  },
  /** A tower a few streets away. The third is a minor one, as in every old bell. */
  bell: () => struck(293.66, 2.4, HALF, [[0.5, 0.4, 5], [1, 0.8, 3.4], [1.2, 0.5, 2.3], [2, 0.5, 1.9], [2.52, 0.14, 1.1], [3.01, 0.14, 0.8], [4.17, 0.1, 0.45]], 0.15, 0.002),
  /** A brush drawn round the drum, one brought down on it, and a finger. */
  swirl: () => {
    const f = new Filter(HALF)
    return bake(0.34, HALF, t => f.run(noise()).band * hump(t, 0.34) ** 1.6, t => f.turn(2100 + 1500 * hump(t, 0.34), 0.7))
  },
  brush: () => {
    const f = new Filter(FULL, 2500, 0.6)
    const skin = turner(FULL)
    return bake(0.2, FULL, t => f.run(noise()).band * (0.8 * fall(t, 0.13) + 0.5 * fall(t - 0.012, 0.05)) + 0.4 * wave(skin(188 + 60 * exp(-t * 60))) * fall(t, 0.1))
  },
  tap: () => {
    const f = new Filter(FULL, 5200, 0.8)
    return bake(0.05, FULL, t => f.run(noise()).band * swell(t, 0.002, 0.045))
  },
  /** Steel strings, a little out of tune with each other. */
  guitar: function* () {
    const a = yield* string(75, 1.4, HALF, { bright: 0.85, nail: 0.4, keep: 0.99, dull: 0.3, drive: 1.4, pick: 0.11 })
    const { data } = yield* string(75, 1.4, HALF, { bright: 0.7, nail: 0.4, keep: 0.988, dull: 0.3, drive: 1.4, pick: 0.22 })
    // The second is the same string pulled a hair tighter.
    return yield* bake(1.38, HALF, (_, i) => {
      const j = i * 1.0032
      const k = floor(j)
      return a.data[i] + 0.6 * (data[k] + (data[k + 1] - data[k]) * (j - k))
    }, undefined, a.hz, 0.4)
  },

  /** Two seconds of a fuse burning, joined end to end. */
  fuse: () => {
    const [f, g] = [new Filter(HALF, 4300, 0.7), new Filter(HALF, 2400, 1.6)]
    return bake(2, HALF, () => f.run(noise()).band * 0.55 + g.run(random() < 0.002 ? noise() * 7 : 0).band)
  },

  // ------------------------------------------------------------------ the body
  /** Cloth and air. Slow it is a big swing, quick it is a sleeve. */
  swish: () => {
    const f = new Filter(HALF)
    return bake(0.26, HALF, t => f.run(noise()).band * hump(t, 0.26) ** 2.2, t => f.turn(520 + 1300 * hump(t, 0.26), 1.2))
  },
  /** A sole going sideways. */
  scuff: () => {
    const f = new Filter(FULL)
    return bake(0.24, FULL, t => f.run(noise() * (0.65 + 0.35 * noise())).band * swell(t, 0.02, 0.3), t => f.turn(1700 - 3400 * t, 1))
  },
  /** The notes a trick is paid in: a soft stick on wood and steel. */
  mallet: () => struck(587.33, 0.55, FULL, [[1, 1, 0.5], [2.01, 0.12, 0.3], [3.98, 0.3, 0.12], [9.6, 0.08, 0.035]], 0.06, 0.0015),
  /** Something very heavy that stops all at once. */
  slam: function* () {
    const plate = yield* struck(146.83, 0.7, HALF, [[1, 0.8, 0.5], [1.41, 0.6, 0.36], [2.31, 0.7, 0.26], [3.7, 0.45, 0.16], [5.2, 0.25, 0.1]])
    const f = new Filter(HALF)
    const low = turner(HALF)
    return yield* bake(0.7, HALF, (t, i) => tanh(2 * (wave(low(48 + 90 * exp(-t * 34))) * 0.8 * fall(t, 0.34) + f.run(noise()).low * 1.9 * fall(t, 0.17))) + plate.data[i] * 0.5, t => f.turn(520 + 3000 * exp(-t * 22), 0.8), 146.83)
  },

  // ----------------------------------------------------------------- the guns
  /** Through a suppressor: a thump in the chest, a cough of air, and the slide snapping back. */
  pistol: () => {
    const [air, snap, slide] = [new Filter(FULL), new Filter(FULL, 2300, 1.3), new Filter(FULL, 1750, 9)]
    const low = turner(FULL)
    return bake(0.2, FULL, t => {
      const back = t > 0.036 ? noise() * fall(t - 0.036, 0.018) : 0
      return tanh(1.8 * (wave(low(78 + 200 * exp(-t * 62))) * 0.85 * fall(t, 0.08) + air.run(noise()).band * 1.9 * swell(t, 0.002, 0.085) + snap.run(noise() * fall(t, 0.011)).band * 3.2)) + slide.run(back).band * 3 + back * 0.2
    }, t => air.turn(560 + 1500 * exp(-t * 34), 0.8))
  },
  /** Two clicks: the hammer of a gun falling on nothing. */
  click: () => clacks(0.1, [[0, 0.45, 1700], [0.034, 1, 1150]], 0),
  /** Back and forward again. */
  rack: () => clacks(0.21, [[0, 0.8, 1150], [0.105, 1, 800]], 0.1),
  /** Too close: the crack that comes with it. */
  crack: () => {
    const f = new Filter(FULL, 2100, 0.7)
    return bake(0.12, FULL, t => f.run(noise() * (fall(t, 0.018) + 0.45 * fall(t - 0.021, 0.02) + 0.2 * fall(t - 0.047, 0.05))).band)
  },
  /** A rocket getting there, or a keg in a row of them. */
  pop: () => bang(0.45, { from: 210, to: 58, push: 0.2, open: 6200, shut: 520, close: 15, gust: 0.22, tail: 0.4, hang: 0.5, crack: 0.6 }),
  blast: () => echoes(bang(1.7, { from: 130, to: 34, push: 0.62, open: 4800, shut: 320, close: 11, gust: 0.5, tail: 1, hang: 1.9, crack: 0.45, grit: 0.3 }), [[0.093, 0.28], [0.161, 0.22]], 0.3),
  shotgun: () => echoes(bang(1.5, { from: 175, to: 43, push: 0.42, open: 9000, shut: 560, close: 14, gust: 0.32, tail: 1, hang: 1.6, crack: 0.9 }), [[0.071, 0.32], [0.117, 0.25], [0.193, 0.22]], 0.4),
  rocket: () => {
    const [f, g] = [new Filter(HALF), new Filter(HALF, 2800, 0.7)]
    const low = turner(HALF)
    return bake(0.62, HALF, t => {
      const crackle = random() < 0.04 ? noise() * 3 : 0
      return tanh(1.5 * (wave(low(66 + 210 * exp(-t * 38))) * fall(t, 0.13) + f.run(noise()).band * 1.9 * swell(t, 0.05, 0.62))) + g.run(crackle).band * 0.35 * swell(t, 0.06, 0.5)
    }, t => f.turn(480 + 1700 * hump(t, 0.4) ** 1.5 * exp(-t * 2.4), 1.1))
  },
  /** Not a toy: the air being torn along a line. */
  laser: () => {
    const f = new Filter(FULL)
    const [a, b, rip] = [turner(FULL), turner(FULL), turner(FULL)]
    return bake(0.46, FULL, t => {
      const hz = 82 + 900 * exp(-t * 13)
      const torn = rip(48 + 120 * exp(-t * 6)) < 0.42 ? 1 : 0.12
      return tanh(1.9 * f.run((a(hz) + b(hz * 1.507) - 1) * 0.75 + noise() * 1.5 * torn).low) * swell(t, 0.002, 0.5)
    }, t => f.turn(650 + 3700 * exp(-t * 7), 1.2))
  },

  // ------------------------------------------------------------ what they hit
  /** A barrel, an anvil or a lamp post, by how fast it is played. */
  metal: () => struck(440, 0.5, FULL, [[1, 1, 0.42], [1.51, 0.6, 0.3], [2.27, 0.5, 0.2], [2.98, 0.3, 0.13], [4.13, 0.2, 0.08]], 0.5),
  growl: () => {
    const [a, b, c] = [new Filter(HALF), new Filter(HALF), new Filter(HALF, 2300, 2.5)]
    const [voice, rough] = [turner(HALF), turner(HALF)]
    let shake = 0
    return bake(0.52, HALF, t => {
      shake += (noise() - shake) * 0.008
      const x = (voice((112 - 95 * t) * (1 + shake * 1.6)) < 0.22 ? 1 : -0.28) * (0.55 + 0.45 * wave(rough(26 - 12 * t))) + noise() * 0.18
      return tanh(1.8 * (a.run(x).band + b.run(x).band * 0.9 + c.run(x).band * 0.3)) * swell(t, 0.018, 0.7)
    }, t => {
      a.turn(560 - 330 * t, 2.2)
      b.turn(1150 - 600 * t, 3)
    })
  },
  paper: () => {
    const f = new Filter(FULL, 2300, 0.8)
    let [grip, left] = [1, 0]
    return bake(0.24, FULL, t => {
      if (left-- <= 0) [grip, left] = [0.15 + random() ** 1.5, 60 + random() * 200]
      return f.run(noise() * grip).band * swell(t, 0.012, 0.34)
    })
  },
  /** A sheet of paper on its way down, turning over and over. */
  flutter: () => {
    const f = new Filter(HALF)
    const flap = turner(HALF)
    return bake(0.5, HALF, t => f.run(noise()).band * sin(PI * flap(34 - 34 * t)) ** 6 * swell(t, 0.01, 0.75), t => f.turn(2100 - 2100 * t, 1.1))
  },
  wood: () => bits(0.3, 0.05, 900, 2, 0.35),
  brick: () => bits(0.42, 0.07, 560, 1.2, 0.8),
  /** The drawer, then the bell on the drawer. */
  till: function* () {
    const bell = yield* struck(1174.66, 0.8, HALF, [[1, 1, 0.8], [1.498, 0.6, 0.55], [2.01, 0.2, 0.3], [2.76, 0.14, 0.14]], 0.1)
    const drawer = yield* clacks(0.16, [[0, 1, 620], [0.052, 0.7, 900]], 0.1)
    const wait = floor(0.07 * HALF)
    return yield* bake(0.85, HALF, (_, i) => (drawer.data[i * 2] ?? 0) * 0.8 + (i < wait ? 0 : bell.data[i - wait] ?? 0) * 0.7)
  },
  glass: () => {
    const f = new Filter(FULL, 2900, 0.8)
    const pings = Array.from({ length: 11 }, () => ({ at: random() ** 2 * 0.2, w: 1250 + 1900 * random(), life: 0.06 + 0.2 * random(), loud: 0.4 + random() * 0.6 }))
    return bake(0.5, FULL, t => pings.reduce((v, p) => (t < p.at ? v : v + wave(p.w * (t - p.at)) * fall(t - p.at, p.life) * p.loud), 0) * 0.5 + f.run(noise() * fall(t, 0.06)).band * 2)
  },
} satisfies Record<string, () => Job>

export type TakeName = keyof typeof RECIPES
export const TAKES = Object.keys(RECIPES) as TakeName[]
export const record = (name: TakeName): Job => RECIPES[name]()
