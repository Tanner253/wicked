import { INK } from './prints'
import { PLATES } from './coverPlates'

/**
 * The cover: John on the way to you, cut and printed like the site's poster.
 * One drawing that sets itself for any sheet, wide or tall, with or without
 * its words. It is still: draw it once and keep it.
 */

type G = CanvasRenderingContext2D
type P = readonly [x: number, y: number]
type Ink = string | CanvasPattern
type Plate = keyof typeof PLATES

/** Violet with most of the light gone: the far city, and what little there is to see in the dark. */
const DUSK = '#3a2c50'
/** The plates are cut this much finer than the figure's box. */
const FINE = 1.5

// Shapes.

/** Turns a plate into a shape. Its soft points are bent through, its corners kept. */
function shape(code: string): Path2D {
  const path = new Path2D()
  for (const piece of code.split('M')) {
    const at: [x: number, y: number, hard: boolean][] = []
    let [x, y] = [0, 0]
    for (const [, kind, dx, dy] of piece.matchAll(/([!~])(-?\d+),(-?\d+)/g)) {
      x += Number(dx)
      y += Number(dy)
      at.push([x, y, kind === '!'])
    }
    at.forEach(([px, py, hard], i) => {
      const [ax, ay] = at[(i || at.length) - 1]
      const [bx, by] = at[(i + 1) % at.length]
      // The bend takes no more than a little of the line on either side.
      const near = (tx: number, ty: number): P => {
        const far = Math.hypot(tx - px, ty - py) || 1
        const k = Math.min(0.5, 20 / far)
        return [px + (tx - px) * k, py + (ty - py) * k]
      }
      if (i === 0) path.moveTo(...(hard ? ([px, py] as const) : near(bx, by)))
      else if (hard) path.lineTo(px, py)
      if (hard || i === 0) return
      path.lineTo(...near(ax, ay))
      path.quadraticCurveTo(px, py, ...near(bx, by))
    })
    path.closePath()
  }
  return path
}

const made = new Map<Plate, Path2D>()
function plate(name: Plate): Path2D {
  let path = made.get(name)
  if (!path) made.set(name, (path = shape(PLATES[name])))
  return path
}

const outline = (points: readonly P[]): Path2D => {
  const path = new Path2D()
  for (const [x, y] of points) path.lineTo(x, y)
  path.closePath()
  return path
}

/** A smooth line through points, `n` steps from each to the next. */
function through(points: readonly P[], n = 14): P[] {
  const out: P[] = []
  const at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))]
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    for (let k = 0; k < n; k++) {
      const t = k / n
      const on = (j: 0 | 1) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t)
      out.push([on(0), on(1)])
    }
  }
  out.push(at(points.length - 1))
  return out
}

/**
 * The wind, for the moving cover. A gust goes from 0 to 1 and is then back
 * where it began; at 0 everything hangs exactly as on the printed one.
 * The start of a line is held, and its end goes furthest.
 */
function blow<T extends readonly number[]>(points: readonly T[], gust: number, by: number, waves = 0.8, held = 0.12, after = 0): T[] {
  if (!gust) return [...points]
  const [a, z] = [points[0], points[points.length - 1]]
  const far = Math.hypot(z[0] - a[0], z[1] - a[1]) || 1
  const [nx, ny] = [-(z[1] - a[1]) / far, (z[0] - a[0]) / far]
  return points.map((p, i) => {
    const t = i / (points.length - 1)
    const at = 2 * Math.PI * (t * waves + after)
    const d = by * Math.max(0, (t - held) / (1 - held)) ** 1.25 * (Math.sin(at - 2 * Math.PI * gust) - Math.sin(at))
    return [p[0] + nx * d, p[1] + ny * d, ...p.slice(2)] as unknown as T
  })
}

/** The same numbers every time. */
const some = (n: number) => {
  const v = Math.sin(n * 127.1 + 11.7) * 43758.5453
  return v - Math.floor(v)
}

// Halftone.

/** A sheet of dots in one ink, `part` of it covered, laid square to the picture however far in it is drawn. */
function dots(g: G, ink: string, pitch: number, part: number): CanvasPattern {
  const { a, b, c, d } = g.getTransform()
  const k = Math.hypot(a, b)
  const size = Math.max(4, Math.round(pitch * k))
  const sheet = document.createElement('canvas')
  sheet.width = sheet.height = size
  const s = sheet.getContext('2d')!
  s.fillStyle = ink
  const r = size * Math.sqrt(part / (2 * Math.PI))
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]]) {
    s.beginPath()
    s.arc(x * size, y * size, r, 0, 7)
    s.fill()
  }
  const p = g.createPattern(sheet, 'repeat')!
  p.setTransform(new DOMMatrix([a, b, c, d, 0, 0]).inverse())
  return p
}

/** Dots that swell and shrink from place to place: `tone` is how much of the sheet they cover, 0 to 1. */
function screen(g: G, ink: string, pitch: number, x0: number, y0: number, x1: number, y1: number, tone: (x: number, y: number) => number) {
  g.fillStyle = ink
  g.beginPath()
  for (let row = Math.floor((y0 / pitch) * 2); (row * pitch) / 2 < y1 + pitch; row++)
    for (let col = Math.floor(x0 / pitch); col * pitch < x1 + pitch; col++) {
      const [x, y] = [(col + (row % 2 ? 0.5 : 0)) * pitch, (row * pitch) / 2]
      const r = pitch * 0.56 * Math.sqrt(Math.max(0, tone(x, y)))
      if (r < 0.4) continue
      g.moveTo(x + r, y)
      g.arc(x, y, r, 0, 7)
    }
  g.fill()
}

// What he brought.

/** The steel is drawn in true perspective: from the gun's own measure (along it, up, to its right, the bore at 0) to the figure's box. */
const LENS = [-715.909, -518.795, -1084.429, 31346.339, -198.406, -1272.275, 321.202, 27801.494, -0.948, -0.307, 0.081, 61.021]
function seen(x: number, y: number, z: number): P {
  const [a, b, c] = [0, 4, 8].map(i => LENS[i] * x + LENS[i + 1] * y + LENS[i + 2] * z + LENS[i + 3])
  return [a / c, b / c]
}
/** A point on a tube round the bore: how far along, how far out, and which way round, in degrees from the top. */
const bore = (x: number, r: number, turn: number): P => seen(x, r * Math.cos((turn * Math.PI) / 180), r * Math.sin((turn * Math.PI) / 180))
const ring = (x: number, r: number, from = 0, to = 360): P[] => Array.from({ length: 49 }, (_, i) => bore(x, r, from + ((to - from) * i) / 48))
/** A strip along the tube, or round the rim of it when it does not go anywhere. */
const strip = (x0: number, r0: number, x1: number, r1: number, from: number, to: number) => outline([...ring(x0, r0, from, to), ...ring(x1, r1, to, from)])

/** The outside of a tube: everything between its two ends. */
function tube(x0: number, x1: number, r: number): Path2D {
  const all = [...ring(x0, r), ...ring(x1, r)].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (list: P[]) => {
    const h: P[] = []
    for (const p of list) {
      while (h.length > 1 && (h[h.length - 1][0] - h[h.length - 2][0]) * (p[1] - h[h.length - 2][1]) - (h[h.length - 1][1] - h[h.length - 2][1]) * (p[0] - h[h.length - 2][0]) <= 0) h.pop()
      h.push(p)
    }
    return h.slice(0, -1)
  }
  return outline([...half(all), ...half(all.reverse())])
}

const LONG = 37.6
/** From the slide to the end: where each piece begins and ends, and how thick it is. */
const PIECES = [[18.5, 20.2, 2.25], [20.2, 22, 2.46], [22, 34, 2.25], [34, 35.7, 2.46], [35.7, LONG, 2.25]] as const

function suppressor(g: G, low: Ink, high: Ink) {
  const fill = (path: Path2D, ink: Ink) => {
    g.fillStyle = ink
    g.fill(path)
  }
  g.lineWidth = 11
  g.strokeStyle = INK.paper
  for (const [a, b, r] of PIECES) g.stroke(tube(a, b, r))
  for (const [a, b, r] of PIECES) {
    fill(tube(a, b, r), INK.paper)
    const [x0, x1] = [a + 0.14, b - 0.14]
    // One hard light down the length of it, dots on the way to the dark, and violet coming back from below.
    fill(strip(x0, r, x1, r, -88, -24), INK.cream)
    fill(strip(x0, r, x1, r, -88, -68), high)
    fill(strip(x0, r, x1, r, -68, -60), low)
    fill(strip(x0, r, x1, r, -38, -24), high)
    fill(strip(x0, r, x1, r, -140, -118), INK.violet)
  }
  // Its upper edge, for where there is only the dark behind it.
  for (const [a, b] of [[22.2, 33.8], [LONG - 1.7, LONG]] as const) fill(strip(a, 2.25, b, 2.25, 6, 13), INK.violetDeep)
  // The end of it: a bright rim, a step down, and the hole.
  fill(outline(ring(LONG, 2.25)), INK.paper)
  fill(strip(LONG, 2.2, LONG, 1.86, -150, 60), INK.cream)
  fill(strip(LONG, 2.2, LONG, 1.86, -150, -112), high)
  fill(strip(LONG, 2.2, LONG, 1.86, 22, 60), high)
  fill(outline(ring(LONG - 0.4, 1.74)), INK.violet)
  fill(strip(LONG - 0.4, 1.74, LONG - 0.4, 0, -130, 75), high)
  fill(outline(ring(LONG - 0.4, 0.98)), INK.paper)
  fill(strip(LONG - 0.4, 0.86, LONG - 0.4, 0.66, 100, 215), DUSK)
}

/** What the plates are too coarse for: the grooves of the slide, and the guard round the trigger. */
function slide(g: G, high: Ink) {
  // The flat of the slide, printed over so the grooves can be cut clean.
  for (const [from, count] of [[0.95, 5], [13.4, 4]] as const) {
    for (let i = 0; i <= count; i++) {
      const x = from + i * 0.62
      const bar = outline([seen(x - 0.1, -0.85, -1.31), seen(x + 0.24, -0.85, -1.31), seen(x - 0.16, 1.02, -1.31), seen(x - 0.5, 1.02, -1.31)])
      g.fillStyle = INK.cream
      g.fill(bar)
      if (from < 5) {
        g.fillStyle = high
        g.fill(bar)
      }
    }
  }
  const guard = through([[5.7, -4.6], [5.9, -5.3], [6.8, -5.75], [8.4, -5.8], [9.9, -5.6], [10.5, -4.9], [10.75, -3.9], [10.75, -2.7]].map(([x, y]) => seen(x, y, -0.6)), 6)
  const line = new Path2D()
  for (const [x, y] of guard) line.lineTo(x, y)
  g.lineCap = 'round'
  g.strokeStyle = INK.violet
  g.lineWidth = 3.4
  g.stroke(line)
}

/** Cloth in the wind: a band that turns over as it goes, darker on the side that was hidden. */
function ribbon(g: G, points: readonly P[], wide: (t: number) => number, turns: (t: number) => number, low: Ink, high: Ink, end: 'notch' | 'point' = 'notch') {
  const mid = through(points)
  const n = mid.length - 1
  const edge = mid.map(([x, y], i) => {
    const [a, b] = [mid[Math.max(0, i - 1)], mid[Math.min(n, i + 1)]]
    const far = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const w = wide(i / n) * Math.cos(turns(i / n))
    const [nx, ny] = [(-(b[1] - a[1]) / far) * w, ((b[0] - a[0]) / far) * w]
    return { l: [x + nx, y + ny] as P, r: [x - nx, y - ny] as P, up: w >= 0 }
  })
  // A tail is cut to a notch, a tie to a point.
  const [tip, before] = [mid[n], mid[n - 3]]
  const out = 1.5 * wide(1) / (Math.hypot(tip[0] - before[0], tip[1] - before[1]) || 1)
  const push = ([x, y]: P): P => [x + (tip[0] - before[0]) * out, y + (tip[1] - before[1]) * out]
  const last = end === 'point' ? push(tip) : tip
  if (end === 'notch') edge[n] = { ...edge[n], l: push(edge[n].l), r: push(edge[n].r) }
  const parts: { up: boolean; all: Path2D; fold: Path2D }[] = []
  for (let i = 0; i < n; ) {
    let j = i
    while (j < n && edge[j].up === edge[i].up) j++
    const run = edge.slice(i, j + 1)
    const band = (part: typeof run) => outline([...part.map(e => e.l), ...(part.includes(edge[n]) ? [last] : []), ...part.map(e => e.r).reverse()])
    // The shade lies where it comes out of the turn.
    parts.push({ up: edge[i].up, all: band(run), fold: band(run.slice(0, Math.max(2, Math.round(run.length * 0.4)))) })
    i = j
  }
  g.strokeStyle = INK.paper
  g.lineWidth = 12
  for (const p of parts) g.stroke(p.all)
  for (const p of [...parts.filter(q => !q.up), ...parts.filter(q => q.up)]) {
    g.fillStyle = INK.red
    g.fill(p.all)
    g.fillStyle = p.up ? low : high
    g.fill(p.up ? p.fold : p.all)
  }
}

/** The tails of the blindfold. */
function tails(g: G, reach: number, low: Ink, high: Ink, gust = 0) {
  const blown = (points: readonly P[]) => points.map(([x, y]): P => [800 - (800 - x) * reach, y])
  // They turn over a little more, or a little less, as the gust goes along them.
  const turn = (t: number, after: number) => 0.55 * t * (Math.sin(2 * Math.PI * (t + after - gust)) - Math.sin(2 * Math.PI * (t + after)))
  ribbon(g, blow(blown([[800, 150], [712, 176], [640, 232], [560, 216], [482, 160], [420, 172]]), gust, 17, 0.9, 0.05, 0.35), t => 15 + t * 13, t => 0.5 - t * 6.3 + turn(t, 0.3), low, high)
  ribbon(g, blow(blown([[800, 138], [716, 92], [612, 116], [500, 86], [404, 22], [300, 34]]), gust, 21, 0.9, 0.05), t => 16 + t * 16, t => t * 6 - 0.3 + turn(t, 0), low, high)
}

/** The tie has come out of the jacket and gone over his shoulder: the narrow part, a turn, and the blade. */
function tie(g: G, reach: number, low: Ink, high: Ink, gust = 0) {
  const back = new Path2D('M882 376L899 380C897 418 884 444 860 466L826 452C850 436 874 414 882 376Z')
  const knot = new Path2D('M866 336L912 339L903 373L889 387L876 372Z')
  g.strokeStyle = INK.paper
  g.lineWidth = 12
  g.stroke(back)
  for (const ink of [INK.red, high]) {
    g.fillStyle = ink
    g.fill(back)
  }
  const blade = ([[846, 462], [808, 408], [774, 342], [712, 292], [634, 284], [562, 306], [500, 302], [442, 254]] as const).map(([x, y]): P => [846 - (846 - x) * reach, y])
  ribbon(g, blow(blade, gust, 17, 0.9, 0.34, 0.1), t => 14 + t * 15, t => 0.95 * Math.exp(-(((t - 0.46) / 0.15) ** 2)), low, high, 'point')
  g.strokeStyle = INK.paper
  g.lineWidth = 12
  g.stroke(knot)
  g.fillStyle = INK.red
  g.fill(knot)
  g.fillStyle = high
  g.fill(new Path2D('M866 336L884 337L889 387L876 372Z'))
}

/** The folds of the sack, gathered in his fist: a cut, and the shade on the side away from the light. */
const PULLS = {
  shade: 'M1126 302C1112 252 1106 214 1092 172C1080 214 1086 260 1106 314ZM1160 300C1160 240 1172 206 1200 168C1158 194 1140 236 1138 302ZM1180 316C1212 274 1236 254 1276 236C1256 270 1230 292 1188 326Z',
  cut: 'M1122 318C1098 266 1074 232 1032 208C1070 226 1100 254 1138 300ZM1138 306C1128 246 1118 208 1092 172C1112 200 1132 238 1153 304ZM1159 304C1162 240 1176 204 1200 168C1190 208 1180 242 1176 306ZM1168 314C1202 264 1234 246 1276 236C1242 254 1218 274 1184 326ZM1176 322C1216 300 1244 300 1268 310C1242 308 1220 312 1182 336ZM1178 338C1222 334 1252 358 1268 398C1244 368 1222 352 1178 352Z',
}
function sack(g: G, low: Ink) {
  for (const [path, ink] of [[PULLS.shade, low], [PULLS.cut, INK.paper]] as const) {
    g.fillStyle = ink
    g.fill(new Path2D(path))
  }
}

/** How the fuse stands: tall where there is room above it. */
const ROPE = { tall: [[1034, 372], [1022, 306], [1052, 226], [1112, 160], [1122, 92], [1086, 40]], low: [[1034, 372], [1022, 306], [1050, 236], [1104, 194], [1124, 150], [1102, 112]] } as const satisfies Record<string, readonly P[]>

/** The fuse: two strands twisted, cream and red. */
function rope(g: G, points: readonly P[], wide: number, low: Ink, high: Ink) {
  const mid = through(points, 24)
  const path = new Path2D()
  for (const [x, y] of mid) path.lineTo(x, y)
  g.lineCap = 'butt'
  for (const [ink, w] of [[INK.paper, wide + 13], [INK.cream, wide]] as const) {
    g.strokeStyle = ink
    g.lineWidth = w
    g.stroke(path)
  }
  // Every few steps the red strand comes over, with a dark line on either side of it.
  let gone = 0
  for (let i = 1; i < mid.length; i++) {
    const [[ax, ay], [bx, by]] = [mid[i - 1], mid[i]]
    const far = Math.hypot(bx - ax, by - ay) || 1
    gone += far
    if (gone < wide * 1.05) continue
    gone = 0
    const [ux, uy, h] = [(bx - ax) / far, (by - ay) / far, wide / 2]
    const p = (along: number, side: number): P => [ax + ux * along * h - uy * side * h, ay + uy * along * h + ux * side * h]
    g.fillStyle = INK.paper
    g.fill(outline([p(-1.15, -1.04), p(-0.1, -1.04), p(1.15, 1.04), p(0.1, 1.04)]))
    g.fillStyle = INK.red
    g.fill(outline([p(-0.85, -1), p(-0.4, -1), p(0.85, 1), p(0.4, 1)]))
  }
  // It comes up out of the dark of the cloth.
  for (const [ink, from, to] of [[INK.paper, 0, 5], [high, 4, 13], [low, 13, 22]] as const) {
    const part = new Path2D()
    for (const [x, y] of mid.slice(from, to + 1)) part.lineTo(x, y)
    g.strokeStyle = ink
    g.lineWidth = wide + 1
    g.stroke(part)
  }
}

// His hair.

/** A lock of wet hair: the line it hangs along, and half its thickness at each point of it. */
type Lock = readonly (readonly [x: number, y: number, half: number])[]

/** All of it runs back from the brow, and the wind has the ends of it. */
const HAIR = {
  // Off the crown, and between the tails of the blindfold.
  top: [[904, 66, 10], [856, 25, 15], [806, 10, 14], [764, 14, 10], [732, 16, 6], [698, 4, 0]],
  crown: [[880, 56, 20], [838, 38, 24], [786, 38, 23], [736, 54, 17], [692, 66, 10], [636, 52, 0]],
  mid: [[850, 70, 20], [806, 72, 26], [770, 100, 25], [742, 134, 19], [708, 162, 11], [656, 158, 0]],
  // Down the back of his neck, and in front of his ear.
  back: [[826, 88, 22], [786, 124, 27], [758, 170, 24], [746, 214, 19], [734, 250, 14], [715, 274, 8], [684, 286, 0]],
  side: [[824, 98, 10], [798, 132, 15], [786, 176, 17], [788, 222, 17], [789, 258, 14], [782, 284, 10], [762, 305, 0]],
  neck: [[800, 190, 10], [812, 230, 12], [822, 272, 12], [828, 312, 9], [828, 340, 5.5], [820, 368, 0]],
  // The other side of his face, down to the collar.
  far: [[884, 58, 18], [914, 76, 22], [940, 122, 17], [947, 176, 15], [943, 228, 13], [930, 272, 9], [906, 304, 0]],
  outer: [[908, 60, 14], [938, 104, 15], [951, 156, 13], [954, 210, 12], [952, 262, 11], [944, 310, 8], [926, 364, 0]],
} as const satisfies Record<string, Lock>
/** What got away from the rest and hangs over the blindfold. */
const LOOSE = [
  [[892, 78, 6], [886, 104, 5.5], [868, 138, 4.6], [850, 172, 3.6], [846, 208, 0]],
  [[902, 80, 5], [918, 112, 4.6], [921, 150, 4], [908, 190, 3.2], [884, 222, 0]],
  [[866, 82, 4], [848, 104, 3.6], [834, 130, 2.8], [828, 158, 0]],
] as const satisfies readonly Lock[]

/** A lock, or a light on it: the piece `from` to `to`, `side` of the way out to one edge, `wide` times as thick. A light comes to a point at both ends. */
function strand(lock: Lock, from = 0, to = 1, side = 0, wide = 1): Path2D {
  const mid = through(lock.map(([x, y]): P => [x, y]), 12)
  const half = through(lock.map(([, , r]): P => [r, 0]), 12)
  const n = mid.length - 1
  const [i0, i1] = [Math.round(from * n), Math.round(to * n)]
  const [l, r]: [P[], P[]] = [[], []]
  for (let i = i0; i <= i1; i++) {
    const [a, b] = [mid[Math.max(0, i - 1)], mid[Math.min(n, i + 1)]]
    const far = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const [nx, ny] = [-(b[1] - a[1]) / far, (b[0] - a[0]) / far]
    const taper = wide === 1 ? 1 : Math.sin((Math.PI * (i - i0)) / (i1 - i0)) ** 0.7
    const [c, w] = [side * Math.max(0, half[i][0]), Math.max(0, half[i][0]) * wide * taper]
    l.push([mid[i][0] + nx * (c + w), mid[i][1] + ny * (c + w)])
    r.push([mid[i][0] + nx * (c - w), mid[i][1] + ny * (c - w)])
  }
  return outline([...l, ...r.reverse()])
}

/** Where the light lies on it, and where the moon comes round behind: the lock, from and to, how far to the side, how thick. */
const GLEAMS = {
  faint: [['back', 0.08, 0.55, -0.35, 0.34], ['side', 0.3, 0.8, -0.3, 0.3], ['crown', 0.34, 0.78, 0, 0.26], ['far', 0.5, 0.95, -0.4, 0.3]],
  violet: [['back', 0.32, 0.9, 0.42, 0.23], ['side', 0.36, 0.88, 0.36, 0.22], ['mid', 0.46, 0.92, 0.4, 0.28], ['crown', 0.5, 0.94, 0.45, 0.28], ['outer', 0.56, 0.9, -0.1, 0.2]],
  cream: [
    ['crown', 0.1, 0.36, 0.62, 0.18], ['crown', 0.03, 0.54, 0.1, 0.24], ['crown', 0.12, 0.3, -0.4, 0.14],
    ['mid', 0.12, 0.5, 0.1, 0.22], ['mid', 0.14, 0.3, -0.36, 0.13],
    ['far', 0.12, 0.34, -0.4, 0.18], ['far', 0.2, 0.62, 0.1, 0.22],
  ],
} as const

/** The head under it. */
const SKULL = 'M944 160C950 120 938 76 904 48C876 24 836 14 800 26C748 38 738 84 754 126L776 196H788C784 180 786 150 794 128C806 106 826 94 850 90C890 84 918 104 930 134Z'
/** How far the end of each lock goes, and how far behind the others it is. */
const LIVELY: Record<keyof typeof HAIR, readonly [by: number, after: number]> = { top: [11, 0], crown: [13, 0.08], mid: [12, 0.2], back: [9, 0.3], side: [6, 0.42], neck: [4, 0.5], far: [4, 0.1], outer: [6, 0.2] }

function hair(g: G, low: Ink, high: Ink, gust = 0) {
  const locks = Object.fromEntries(Object.entries(HAIR).map(([name, lock]) => [name, blow<Lock[number]>(lock, gust, LIVELY[name as keyof typeof HAIR][0], 0.7, 0.36, LIVELY[name as keyof typeof HAIR][1])])) as unknown as Record<keyof typeof HAIR, Lock>
  g.fillStyle = INK.paper
  g.fill(new Path2D(SKULL))
  for (const lock of Object.values(locks)) g.fill(strand(lock))
  for (const [ink, list] of [[DUSK, GLEAMS.faint], [INK.violet, GLEAMS.violet]] as const) {
    g.fillStyle = ink
    for (const [name, from, to, side, wide] of list) g.fill(strand(locks[name], from, to, side, wide))
  }
  for (const [i, [name, from, to, side, wide]] of GLEAMS.cream.entries()) {
    // Sharp where the light strikes it, and down into dots as it runs back.
    const [light, far] = [strand(locks[name], from, to, side, wide), to - from]
    g.fillStyle = INK.cream
    g.fill(light)
    g.save()
    g.clip(light)
    for (const [ink, at] of [[low, 0.44 + (i % 3) * 0.1], [high, 0.66 + (i % 3) * 0.1]] as const) {
      g.fillStyle = ink
      g.fill(strand(locks[name], from + far * at, to))
    }
    g.restore()
  }
  g.fillStyle = INK.paper
  for (const [i, lock] of LOOSE.entries()) g.fill(strand(blow<Lock[number]>(lock, gust, 4, 0.6, 0.2, i * 0.3)))
}

const FLAME = 'M2 4C-22 5-34-11-30-32C-28-45-38-52-47-60C-32-59-22-53-17-42C-19-66-20-90-44-116C-10-103 10-80 9-54C14-59 17-66 15-78C30-60 38-34 29-13C23 0 13 4 2 4Z'
const HEART = 'M1 1C-13 1-19-9-15-24C-13-19-10-17-7-17C-10-34-9-46-18-60C1-49 8-36 7-22C10-24 12-28 12-34C20-17 15 1 1 1Z'
/** Bits thrown off it, each a splinter: which way, how far out, how long. */
const SPARKS = [[-158, 66, 26], [-128, 92, 15], [-104, 142, 34], [-76, 128, 18], [-52, 100, 36], [-31, 76, 16], [-8, 62, 30], [18, 56, 14], [-182, 58, 14], [44, 50, 22]] as const

/** The other drawings of the flame: how far its tip leans, how much taller it is, and which way it curls. */
const LICKS = [[0, 1, 0], [-15, 1.08, 7], [9, 0.86, -8], [-6, 1.15, -5]] as const
const licked = (path: string, k: number) =>
  path.replace(/(-?\d+)[ ]?(-?\d+)/g, (_, a: string, b: string) => {
    const [lean, tall, curl] = LICKS[k]
    const up = Math.max(0, -Number(b)) / 116
    return `${(Number(a) + lean * up ** 1.5 + curl * Math.sin(up * 5.4) * Math.min(1, up * 3)).toFixed(1)} ${(Number(b) * (Number(b) < 0 ? 1 + (tall - 1) * Math.min(1, up * 2) : 1)).toFixed(1)}`
  })

function flame(g: G, x: number, y: number, size: number, dark: Ink, k = 0) {
  g.save()
  g.translate(x, y)
  g.scale(size / 116, size / 116)
  const body = new Path2D(k ? licked(FLAME, k) : FLAME)
  g.strokeStyle = INK.paper
  g.lineWidth = 9
  g.stroke(body)
  g.fillStyle = INK.red
  g.fill(body)
  g.save()
  g.clip(body)
  g.fillStyle = dark
  g.fill(new Path2D('M8 8C22 0 24-20 14-34C30-30 60-30 44 10Z'))
  g.restore()
  g.fillStyle = INK.cream
  g.fill(new Path2D(k ? licked(HEART, k) : HEART))
  for (const [i, [turn, from, size]] of SPARKS.entries()) {
    // Each drawing has them further out, and those that were furthest have gone.
    const on = ((i * 0.37) % 1) + k / 4
    if (k && on > 1 && i % 3 === 0) continue
    const [far, long] = k ? [from - 14 + 46 * (on % 1), size * (0.6 + 0.7 * Math.sin(Math.PI * (on % 1)))] : [from, size]
    const [c, s] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)]
    const p = (a: number, b: number): P => [c * a - s * b, s * a + c * b - 34]
    g.fill(outline([p(far, 0), p(far + long, -2.6), p(far + long, 3.4)]))
  }
  g.restore()
}

/** His dog. Sitting, feet at 0, 0, looking where he looks. Perfectly calm. */
const DOG = {
  tail: 'M46-20C78-10 104-28 104-58C104-84 80-96 64-84C52-74 58-56 72-58C80-60 80-68 76-71C88-72 90-54 80-44C70-34 56-36 44-46Z',
  body: 'M-49-1C-52-9-44-14-36-14L-33-70C-45-88-50-106-46-126L-42-150C-52-152-66-155-76-160C-82-164-82-173-77-177L-51-190C-47-201-42-208-36-212L-35-246C-24-240-15-230-10-219L-4-219C2-232 9-240 18-246C22-230 21-214 16-202C22-188 22-176 20-164C36-140 58-108 66-70C72-44 70-18 62-1Z',
}
function dog(g: G, x: number, y: number, tall: number, dark: Ink, tailed = true) {
  g.save()
  g.translate(x, y)
  g.scale(tall / 246, tall / 246)
  const [tail, body] = [new Path2D(DOG.tail), new Path2D(DOG.body)]
  g.strokeStyle = INK.paper
  g.lineWidth = 13
  if (tailed) g.stroke(tail)
  g.stroke(body)
  g.fillStyle = INK.cream
  if (tailed) g.fill(tail)
  g.fill(body)
  g.save()
  g.clip(body)
  // The dark side, as on everything.
  g.fillStyle = dark
  g.fill(new Path2D('M24-170C22-130 40-96 40-60C40-36 34-16 24 0H90V-170Z'))
  g.fillStyle = INK.violet
  g.fill(new Path2D('M22-170C36-128 58-100 58-60C58-36 56-16 50 0H90V-170Z'))
  g.restore()
  g.lineCap = 'round'
  g.lineWidth = 4.5
  // The haunch, the far leg, the near ear: three cuts and no more.
  g.stroke(new Path2D('M10-2C-4-26 4-62 34-66M-15-1C-20-22-19-48-17-66M-9-218C-6-212-3-210 2-208'))
  // The collar and its tag.
  const band = new Path2D('M-46-137C-30-128 2-134 21-150L24-137C6-119-28-114-48-122Z')
  g.lineWidth = 6
  g.stroke(band)
  g.fillStyle = INK.red
  g.fill(band)
  g.beginPath()
  g.arc(-32, -106, 11.5, 0, 7)
  g.stroke()
  g.fillStyle = INK.amber
  g.fill()
  g.lineWidth = 3
  g.stroke(new Path2D('M-32-112V-100'))
  g.restore()
}

/** Spent rounds, thrown clear of the slide and coming our way: where, how large, and how far they have turned. */
const ROUNDS = {
  tall: [[452, 352, 27, 38], [372, 300, 35, -52], [256, 352, 48, 14], [112, 296, 66, -34]],
  // Under the words.
  low: [[418, 478, 27, 32], [338, 508, 35, -48], [232, 540, 48, 12], [96, 552, 64, -28]],
} as const
function round(g: G, [x, y, long, turn]: readonly [number, number, number, number], dark: Ink) {
  g.save()
  g.translate(x, y)
  g.rotate((turn * Math.PI) / 180)
  g.scale(long / 60, long / 60)
  // A short brass case, open end to the left, a rim at the other.
  const body = new Path2D('M-30-13L20-13L20-10L24-10L24-15C33-15 33 15 24 15L24 10L20 10L20 13L-30 13C-37 13-37-13-30-13Z')
  g.strokeStyle = INK.paper
  g.lineWidth = 9
  g.stroke(body)
  g.fillStyle = INK.amber
  g.fill(body)
  g.fillStyle = dark
  g.fill(new Path2D('M-30 0H20V13H-30Z'))
  g.fillStyle = INK.cream
  g.fill(new Path2D('M-22-9H16V-5H-22Z'))
  g.fillStyle = INK.paper
  g.beginPath()
  g.ellipse(-30, 0, 4.4, 10, 0, 0, 7)
  g.fill()
  g.restore()
}

/** Bits of the chart coming down like ash: where, how tall, how far turned, which ink. */
const ASH = [[40, 120, 40, 24, 0], [196, 214, 24, -38, 1], [-60, 330, 30, 62, 0], [430, -52, 26, 48, 0], [1392, 330, 34, -28, 1], [1330, 40, 22, 34, 0], [-150, 170, 24, -16, 1], [20, 470, 22, -50, 1]] as const
function ash(g: G, dark: Ink) {
  for (const [x, y, tall, turn, red] of ASH) bit(g, x, y, tall, turn, red === 1, dark)
}
function bit(g: G, x: number, y: number, tall: number, turn: number, red: boolean, dark: Ink) {
  g.save()
  g.translate(x, y)
  g.rotate((turn * Math.PI) / 180)
  g.scale(tall / 40, tall / 40)
  g.fillStyle = INK.paper
  g.fillRect(-11, -24, 22, 48)
  g.fillStyle = red ? INK.red : INK.violet
  g.fillRect(-1.6, -34, 3.2, 68)
  g.fillRect(-8, -20, 16, 40)
  g.fillStyle = dark
  g.fillRect(1, -20, 7, 40)
  g.restore()
}

/** What a real print has: pinholes where the ink did not take, and dust on the paper. None on a head, where one would look like an eye. */
function wear(g: G, w: number, h: number, heads: readonly (readonly [x: number, y: number, r: number])[]) {
  const size = Math.sqrt(w * h) / 1200
  for (const [ink, count, from] of [[INK.paper, 900, 0], ['#2a2a2e', 420, 5000]] as const) {
    g.fillStyle = ink
    g.beginPath()
    for (let i = from; i < from + count; i++) {
      const [x, y, r] = [some(i) * w, some(i + 0.31) * h, size * (0.45 + some(i + 0.77) ** 6 * 1.9)]
      if (heads.some(([a, b, far]) => Math.hypot(x - a, y - b) < far)) continue
      g.moveTo(x + r, y)
      g.ellipse(x, y, r, r * (0.5 + some(i + 0.5) * 0.5), some(i + 0.2) * 3, 0, 7)
    }
    g.fill()
  }
}

// The sheet.

/** One candle of the city: its middle, its top, and what it is printed in. */
function candle(g: G, x: number, top: number, low: number, wide: number, wick: number, ink: string, edge: string, dark: Ink) {
  g.fillStyle = INK.paper
  g.fillRect(x - wide / 2 - 4, top - 4, wide + 8, low - top + 4)
  g.fillRect(x - wide * 0.05 - 4, top - wick - 4, wide * 0.1 + 8, wick)
  g.fillStyle = ink
  g.fillRect(x - wide * 0.05, top - wick, wide * 0.1, wick)
  g.fillRect(x - wide / 2, top, wide, low - top)
  g.fillStyle = edge
  g.fillRect(x + wide * 0.32, top, wide * 0.18, low - top)
  g.fillStyle = dark
  g.fillRect(x + wide * 0.04, top, wide * 0.46, low - top)
}

/** The man himself, one ink after another. Leaves the sheet scaled to the plates. */
function plates(g: G, pitch: number) {
  g.scale(1 / FINE, 1 / FINE)
  const [low, high] = [dots(g, INK.paper, pitch * FINE, 0.3), dots(g, INK.paper, pitch * FINE, 0.6)]
  const put = (name: Plate, ink: Ink) => {
    g.fillStyle = ink
    g.fill(plate(name), 'evenodd')
  }
  g.strokeStyle = INK.paper
  g.lineWidth = 13 * FINE
  g.stroke(plate('whole'))
  put('whole', INK.paper)
  put('violet', INK.violet)
  put('seam', INK.violetDeep)
  put('lining', INK.violet)
  put('liningDim', low)
  put('redViolet', INK.violet)
  put('red', INK.red)
  put('redDim', low)
  g.save()
  g.clip(plate('red'), 'evenodd')
  g.scale(FINE, FINE)
  sack(g, low)
  g.restore()
  put('cream', INK.cream)
  put('dim', low)
  put('dark', high)
  put('faint', DUSK)
  put('steelViolet', INK.violet)
  put('steel', INK.cream)
  put('steelDim', high)
}

/** The moon, going down into dots. */
function moon(g: G, mx: number, my: number, mr: number, pitch: number) {
  g.fillStyle = INK.violet
  g.beginPath()
  g.arc(mx, my, mr, 0, 7)
  g.fill()
  g.save()
  g.clip()
  const holes = [[-0.46, -0.46, 0.2], [0.47, -0.5, 0.12], [-0.72, 0.06, 0.12], [0.62, 0.2, 0.24], [-0.16, -0.74, 0.07]] as const
  screen(g, INK.paper, pitch * 1.35, mx - mr, my - mr, mx + mr, my + mr, (x, y) => {
    const [u, v] = [(x - mx) / mr, (y - my) / mr]
    const deep = Math.max(0, u * 0.32 + v * 0.62 + 0.12)
    // In small steps nobody can see: dots that are the same size take far less room in a file.
    return Math.round(24 * Math.min(0.96, deep + (holes.some(([a, b, r]) => Math.hypot(u - a, v - b) < r) ? 0.16 : 0))) / 24
  })
  g.restore()
}

export type CoverKind = 'title' | 'plain'

/** Where things stand on a sheet. The figure's own box is 1500 by 1640. */
interface Layout {
  /** The figure: its left, its top and its size. */
  john: [x: number, y: number, s: number]
  moon: [x: number, y: number, r: number]
  /** Where his legs begin to go into the dark, and where they are gone. */
  fade: [from: number, to: number]
  /** A line for the tops of the candles, and how far up they reach from it. */
  city: [low: number, rise: number]
  /** The fuse stands tall where there is room for it, and the wind has its way with the blindfold. */
  tall: boolean
  reach: number
  /** The dog when it has no title to sit on: its middle, its feet, its height. */
  dog: [x: number, y: number, tall: number]
  /** The two words: their left, their top, and how wide the longer one is. */
  title: [x: number, y: number, wide: number]
}

function layout(w: number, h: number, kind: CoverKind): Layout {
  const plain = kind === 'plain'
  if (w / h > (plain ? 1.15 : 1.5)) {
    // Wide: he stands on the right, and the gun comes under the words.
    const s = Math.min((h / 630) * 0.69, (w * 0.78) / 1262)
    const [x, y] = [Math.max(w - 1262 * s, w * 0.5 - 500 * s), h * 1.05 - 913 * s]
    return {
      john: [x, y, s],
      moon: [x + 860 * s, y + 347 * s, 456 * s],
      fade: [h - 91 * s, h + 55 * s],
      city: [h - 128 * s, 183 * s],
      tall: false,
      reach: plain ? 0.65 : 0.8,
      dog: [w - 137 * s, h - 105 * s, 192 * s],
      title: [w * 0.045, h * 0.1, Math.min(w * 0.49, h * 1.16)],
    }
  }
  if (plain) {
    // A phone: the words have the top, he has the rest.
    const s = Math.min(w / 1160, h / 1900)
    const top = Math.max(h * 0.47, h - 1240 * s)
    return {
      john: [w * 0.5 - 642 * s, top, s],
      moon: [w * 0.5 + 190 * s, top + 330 * s, 470 * s],
      fade: [h * 0.93, h * 1.03],
      city: [h * 0.9, h * 0.12],
      tall: true,
      reach: 1,
      dog: [w * 0.84, h * 0.94, 290 * s],
      title: [0, 0, 0],
    }
  }
  // A poster: he stands on his name. What is left over goes above and below.
  const s = Math.min(w / 1080, h / 1350) * 0.85
  const wide = Math.min(w * 0.91, 1157 * s)
  const top = h * 0.09 + Math.max(0, h * 0.85 - 796 * s - wide * 0.49) * 0.45
  return {
    john: [w * 0.5 - 684 * s, top, s],
    moon: [w * 0.5 + 166 * s, top + 330 * s, 444 * s],
    fade: [top + 690 * s, top + 830 * s],
    city: [top + 700 * s, 330 * s],
    tall: true,
    reach: 1,
    dog: [0, 0, 0],
    title: [(w - wide) / 2, top + 796 * s, wide],
  }
}

export function drawCover(g: G, w: number, h: number, kind: CoverKind = 'title', font = '"Bricolage Grotesque", sans-serif'): void {
  const l = layout(w, h, kind)
  const [jx, jy, s] = l.john
  const pitch = Math.max(3.2, 7.4 * s)
  g.save()
  g.lineJoin = 'round'
  g.fillStyle = INK.paper
  g.fillRect(0, 0, w, h)

  const [mx, my, mr] = l.moon
  moon(g, mx, my, mr, pitch)

  const high = dots(g, INK.paper, pitch, 0.6)

  // The city it stands over: a chart, going up to where he is.
  const step = 74 * s
  const [ground, rise] = l.city
  const last = Math.ceil(w / step)
  for (let i = 0; i <= last; i++) {
    const x = (i + 0.3) * step
    const near = Math.max(0, 1 - Math.abs(x - mx) / (mr * 1.7))
    const top = ground - rise * near * (0.55 + some(i + 3) * 0.75) - some(i) * step * 0.7
    const red = 'vvrvvvrvvrrvvrvvvrvrvv'[(i + 1) % 22] === 'r'
    candle(g, x, top, h, step * 0.7, step * (0.35 + some(i + 9) * 0.9), red ? INK.red : INK.violet, red ? INK.violet : INK.violetDeep, high)
  }

  const inBox = (draw: (low: Ink, high: Ink) => void) => {
    g.save()
    g.translate(jx, jy)
    g.scale(s, s)
    draw(dots(g, INK.paper, pitch / s, 0.3), dots(g, INK.paper, pitch / s, 0.6))
    g.restore()
  }

  inBox((low, high) => {
    if (kind === 'title' && l.tall) ash(g, high)
    tails(g, l.reach, low, high)
  })
  inBox(() => plates(g, pitch / s))
  inBox((low, high) => {
    slide(g, high)
    tie(g, Math.max(0.8, l.reach), low, high)
    hair(g, low, high)
    for (const r of ROUNDS[l.tall ? 'tall' : 'low']) round(g, r, low)
  })

  // His legs go into the dark.
  const [from, to] = l.fade
  screen(g, INK.paper, pitch * 1.35, 0, from, w, Math.min(h, to), (_, y) => ((y - from) / (to - from)) * 1.7)
  g.fillRect(0, to, w, h)

  let sits = l.dog
  if (kind === 'title') {
    const [x, y, wide] = l.title
    const set = (size: number, tight: number) => {
      g.font = `800 ${size}px ${font}`
      g.letterSpacing = `${-size * tight}px`
    }
    g.fillStyle = INK.cream
    g.textBaseline = 'alphabetic'
    set(100, 0.04)
    const size = (wide / (g.measureText('WICKED').width + 4)) * 100
    const cap = size * 0.7
    set(size, 0.04)
    g.fillText('JOHN', x, y + cap)
    const john = g.measureText('JOHN').width
    g.fillText('WICKED', x, y + cap * 2.05)
    // The dog has the other end of the longer word.
    sits = [x + john + (wide - john) * 0.5, y + cap * 1.05, cap * 1.06]
    dog(g, ...sits, high)
    g.fillStyle = INK.cream
    set(size * 0.17, 0)
    g.fillText('They rugged his dog.', x + size * 0.02, y + cap * 2.05 + size * 0.26)
  } else {
    const [x, y, tall] = l.dog
    candle(g, x, y, h, tall * 0.92, 0, INK.red, INK.violet, high)
    dog(g, x, y - 3 * s, tall, high)
  }

  inBox((low, high) => {
    if (l.tall) {
      rope(g, ROPE.tall, 19, low, high)
      flame(g, 1084, 36, 150, low)
    } else {
      rope(g, ROPE.low, 19, low, high)
      flame(g, 1100, 110, 132, low)
    }
    suppressor(g, low, high)
  })
  const [dx, dy, tall] = sits
  wear(g, w, h, [[jx + 870 * s, jy + 190 * s, 140 * s], [dx - tall * 0.12, dy - tall * 0.74, tall * 0.3]])
  g.restore()
}

// The moving cover: the same picture in pieces, for tools that print them to files. The page itself only gets the files.

/** The drawings each moving piece has. */
export const DRAWINGS = 4

export type CoverPart = 'moon' | 'city' | 'john' | 'tails' | 'tie' | 'hair' | 'flame' | 'wag' | 'shell' | 'violet' | 'red'

/** Draws a piece where it stands in the figure's own box, which `g` is already set to. `k` is which drawing of it. */
export function drawCoverPart(g: G, part: CoverPart, k: number, o: { pitch: number; tall: boolean }) {
  const { pitch, tall } = o
  const [low, high] = [dots(g, INK.paper, pitch, 0.3), dots(g, INK.paper, pitch, 0.6)]
  const gust = k / DRAWINGS
  g.save()
  g.lineJoin = 'round'
  if (part === 'moon') moon(g, ...MOON, pitch)
  else if (part === 'city') city(g, high, pitch)
  else if (part === 'john') john(g, tall, low, high, pitch)
  else if (part === 'tails') tails(g, 1, low, high, gust)
  else if (part === 'tie') tie(g, 1, low, high, gust)
  else if (part === 'hair') hair(g, low, high, gust)
  else if (part === 'flame') flame(g, 0, 0, tall ? 150 : 132, low, k)
  else if (part === 'wag') wag(g, k)
  else if (part === 'shell') round(g, [0, 0, 60, 0], low)
  else bit(g, 0, 0, 40, 0, part === 'red', high)
  if (part === 'moon' || part === 'city' || part === 'john') pins(g)
  g.restore()
}

/** The pinholes of the print, on whatever has just been drawn. None on a head. */
function pins(g: G) {
  g.globalCompositeOperation = 'source-atop'
  g.fillStyle = INK.paper
  g.beginPath()
  for (let i = 0; i < 1400; i++) {
    const [x, y, r] = [some(i) * 2300 - 990, some(i + 0.31) * 1420 - 120, 0.7 + some(i + 0.77) ** 6 * 2]
    if (Math.hypot(x - 870, y - 190) < 150 || Math.hypot(x - DOG_AT[0], y - 620) < 70) continue
    g.moveTo(x + r, y)
    g.ellipse(x, y, r, r * (0.5 + some(i + 0.5) * 0.5), some(i + 0.2) * 3, 0, 7)
  }
  g.fill()
}

const MOON = [860, 347, 456] as const
const DOG_AT = [1125, 759, 192] as const

/** Thirty candles that go on into the next thirty: a chart that is flat under the words and goes up to where he stands. */
export const CITY = { x: -980, wide: 30 * 75 }
function city(g: G, high: Ink, pitch: number) {
  const step = CITY.wide / 30
  for (let i = -1; i <= 30; i++) {
    const n = (i + 30) % 30
    const x = CITY.x + (i + 0.5) * step
    const off = Math.abs(((x - MOON[0] + CITY.wide * 1.5) % CITY.wide) - CITY.wide / 2)
    const near = Math.max(0, 1 - off / (MOON[2] * 1.25))
    const top = 739 - 200 * near * (0.6 + some(n + 3) * 0.75) - some(n) * step * 0.7
    const red = 'vvrvvvrvvrrvvrvvvrvrvvvvrvvrvv'[(n + 1) % 30] === 'r'
    candle(g, x, top, 960, step * 0.7, step * (0.25 + some(n + 9) * (0.5 + near * 0.5)), red ? INK.red : INK.violet, red ? INK.violet : INK.violetDeep, high)
  }
  g.globalCompositeOperation = 'source-atop'
  screen(g, INK.paper, pitch * 1.35, CITY.x, 776, CITY.x + CITY.wide, 922, (_, y) => ((y - 776) / 146) * 1.7)
}

/** All of him that stays still, with his dog. What moves is only begun, so that there is no gap before it is there. */
function john(g: G, tall: boolean, low: Ink, high: Ink, pitch: number) {
  g.save()
  plates(g, pitch)
  g.restore()
  slide(g, high)
  g.save()
  g.beginPath()
  g.rect(TIE_FROM, -200, 2000, 2000)
  g.clip()
  tie(g, 1, low, high)
  g.restore()
  g.save()
  // The roots of his hair: from here on it moves.
  g.fillStyle = INK.paper
  g.fill(new Path2D(SKULL))
  for (const lock of Object.values(HAIR)) g.fill(strand(lock, 0, 0.34))
  g.restore()
  const [from, to] = tall ? [1010, 1190] : [776, 922]
  g.save()
  g.globalCompositeOperation = 'source-atop'
  screen(g, INK.paper, pitch * 1.35, 0, from, 1500, to, (_, y) => ((y - from) / (to - from)) * 1.7)
  g.fillRect(0, to, 1500, 900)
  g.restore()
  const [x, y, size] = DOG_AT
  candle(g, x, y + 3, 1500, size * 0.92, 0, INK.red, INK.violet, high)
  dog(g, x, y, size, high, false)
  rope(g, tall ? ROPE.tall : ROPE.low, 19, low, high)
  suppressor(g, low, high)
}
/** Left of this the tie flies. */
export const TIE_FROM = 786

/** The dog's tail by itself, cut off where the dog begins. */
function wag(g: G, k: number) {
  const [x, y, size] = DOG_AT
  g.translate(x, y)
  g.scale(size / 246, size / 246)
  const [tail, body] = [new Path2D(DOG.tail), new Path2D(DOG.body)]
  g.save()
  g.translate(48, -30)
  g.rotate((([0, -13, 10] as const)[k % 3] * Math.PI) / 180)
  g.translate(-48, 30)
  g.strokeStyle = INK.paper
  g.lineWidth = 13
  g.stroke(tail)
  g.fillStyle = INK.cream
  g.fill(tail)
  g.restore()
  g.globalCompositeOperation = 'destination-out'
  g.lineWidth = 11
  g.stroke(body)
  g.fill(body)
}
