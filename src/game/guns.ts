import { INK, type Prints } from './prints'
import type { WeaponKind } from './types'

/**
 * The guns, as things: what each is made of and how its parts move. Drawn four times
 * as large as they are carried, pointing along x, with the hand at (0, 0).
 * Two or three inks each, light along the top, dots and a violet edge underneath, as on the poster's stick.
 */

type G = CanvasRenderingContext2D

/** What is in hand: a gun, the red blindfold's own light, or a stick out of the bag. */
export type Gun = WeaponKind | 'stick'

/** How the parts of a gun stand at a moment. */
export interface Works {
  /** 0 to 1: the slide all the way back. */
  back: number
  /** 0 to 1: the action broken open. */
  open: number
  /** How much is left in it. */
  left: number
  /** Device pixels to one unit of the drawing. Under half of one the engraving and the dots are only dirt. */
  px: number
}

/** A shape, cut the first time it is needed and kept. */
const cut = (d: string) => {
  let made: Path2D | undefined
  return () => (made ??= new Path2D(d))
}

/** Halftone: rows of dots between two heights, swelling towards the second. */
const tone = (x0: number, y0: number, x1: number, y1: number, gap: number, slope = 0) => {
  let made: Path2D | undefined
  return () => {
    if (made) return made
    made = new Path2D()
    const rows = Math.max(1, Math.round(Math.abs(y1 - y0) / (gap / 2)))
    for (let r = 0; r <= rows; r++) {
      const k = (r + 0.6) / (rows + 0.6)
      const y = y0 + ((y1 - y0) * r) / rows
      for (let x = x0 + (r % 2 ? gap / 2 : 0); x <= x1; x += gap) {
        const [dx, size] = [x + slope * (y - y0), gap * 0.5 * Math.sqrt(k) * 0.92]
        made.moveTo(dx + size, y)
        made.arc(dx, y, size, 0, 7)
      }
    }
    return made
  }
}

/** A strip of paper all round, so the thing stands clear of whatever is behind it. */
function rim(g: G, ...shapes: Path2D[]) {
  g.strokeStyle = INK.paper
  g.lineJoin = 'round'
  g.lineWidth = 15
  for (const s of shapes) g.stroke(s)
}

/** One piece of it, with an ink line where it meets the piece underneath. */
function piece(g: G, shape: Path2D, ink: string, line = 4.4) {
  g.strokeStyle = INK.paper
  g.lineWidth = line
  g.stroke(shape)
  g.fillStyle = ink
  g.fill(shape, 'evenodd')
}

const fill = (g: G, shape: Path2D, ink: string) => {
  g.fillStyle = ink
  g.fill(shape)
}
const lines = (g: G, shape: Path2D, ink: string, wide: number) => {
  g.strokeStyle = ink
  g.lineWidth = wide
  g.stroke(shape)
}

// ------------------------------------------------------------------- the pistol

const P = {
  frame: cut('M-27-26H53V-15H40L38-3Q37 3 31 3H16L7 32H-19L-9-3Q-10-13-19-16L-31-19V-25ZM18-15L16-3H30Q32-4 32.5-7L33.5-15Z'),
  trigger: cut('M20-16H26Q24-9 26-3L22-4Q19-9 20-16Z'),
  base: cut('M8 31L4 39H-24L-21 31Z'),
  slide: cut('M-29-45L-25-49H46L52-43V-26H-29Z'),
  shade: cut('M-29-31H52V-26H-29Z'),
  port: cut('M4-49H27V-39H7Z'),
  hood: cut('M7-47H24V-42H9Z'),
  grooves: cut('M-21-45L-24-31M-15-45L-18-31M-9-45L-12-31M-3-45L-6-31'),
  sights: cut('M-24-48V-56H-14V-52L-11-48Z'),
  front: cut('M39-48L41-57H46V-48Z'),
  thread: cut('M50-43H60V-30H50Z'),
  can: cut('M60-49H142Q147-49 147-44V-29Q147-24 142-24H60Q57-24 57-28V-45Q57-49 60-49Z'),
  canShade: cut('M57-30H147V-29Q147-24 142-24H60Q57-24 57-28Z'),
  rings: cut('M65-49V-24M139-49V-24'),
  band: cut('M69-49H76V-24H69Z'),
  dots: tone(-1, -39, 49, -32, 3.6),
  canDots: tone(81, -41, 135, -31, 3.6),
  grip: tone(-10, 3, 8, 28, 5, -0.42),
}

function pistol(g: G, prints: Prints, { back, left, px }: Works) {
  const fine = px > 0.5
  const kick = -13 * back
  rim(g, P.frame(), P.base(), P.can())
  g.translate(kick, 0)
  rim(g, P.slide(), P.sights(), P.front())
  g.translate(-kick, 0)
  piece(g, P.thread(), INK.grey)
  piece(g, P.frame(), INK.violet)
  piece(g, P.trigger(), INK.red, 0.1)
  piece(g, P.base(), INK.cream)
  if (fine) fill(g, P.grip(), INK.paper)
  // The slide goes back on its own; the frame stays with the hand.
  g.translate(kick, 0)
  piece(g, P.sights(), INK.cream)
  piece(g, P.front(), INK.red)
  piece(g, P.slide(), INK.cream)
  if (fine) fill(g, P.dots(), INK.violet)
  fill(g, P.shade(), INK.violet)
  fill(g, P.port(), INK.paper)
  // Locked back on nothing, the chamber is empty and shows it.
  if (left > 0 && back < 0.5) fill(g, P.hood(), INK.grey)
  lines(g, P.grooves(), INK.paper, fine ? 2.4 : 3)
  g.translate(-kick, 0)
  piece(g, P.can(), INK.cream)
  if (fine) fill(g, P.canDots(), INK.violet)
  fill(g, P.canShade(), INK.violet)
  fill(g, P.band(), INK.red)
  lines(g, P.rings(), INK.paper, 2.4)
  if (fine) prints.put(g, 'NFA', 108, -33, 12, INK.paper)
}

// ------------------------------------------------------------------ the shotgun

const S = {
  stock: cut('M20-34L4-31Q-10-26-19-10L-36 16L-3 27Q4 12 9 5Q15-3 22-5Z'),
  sawn: cut('M-36 15L-3 26L-6 35L-40 24Z'),
  grain: cut('M10-26Q-4-20-12-4L-24 14M14-16Q2-8-4 6L-10 20'),
  guard: cut('M20-8H56L52 2Q48 13 37 13Q25 13 22 3ZM27-7L28 1Q31 7 37 7Q44 7 47 0L49-7Z'),
  triggers: cut('M31-8Q28-2 32 3L35 2Q33-3 35-8ZM40-8Q37-2 41 3L44 2Q42-3 44-8Z'),
  body: cut('M14-32L22-42H58V-16L50-6H22L14-14Z'),
  bodyShade: cut('M16-12H54L50-6H22Z'),
  loops: cut('M18-30H54V-25H18Z'),
  hammers: cut('M20-40Q14-48 8-51L10-56Q22-55 29-41Z'),
  lever: cut('M30-41L36-49H48V-41Z'),
  far: cut('M56-49H153V-36H56Z'),
  near: cut('M56-37H158V-21H56Z'),
  nearShade: cut('M56-25H158V-21H56Z'),
  fore: cut('M58-23H112Q118-23 117-17L112-10Q110-7 105-7H64Q58-8 58-14Z'),
  bead: cut('M144-49V-56H151V-49Z'),
  bore: cut('M158-37a4 8 0 0 1 0 16a4 8 0 0 1 0-16Z'),
  farBore: cut('M153-49a3.6 7 0 0 1 0 14a3.6 7 0 0 1 0-14Z'),
  hole: cut('M158.5-33.5a2 4.5 0 0 1 0 9a2 4.5 0 0 1 0-9Z'),
  farHole: cut('M153.5-46a2 3.8 0 0 1 0 7.6a2 3.8 0 0 1 0-7.6Z'),
  pin: cut('M56-17a4.5 4.5 0 0 1 0 9a4.5 4.5 0 0 1 0-9Z'),
  heads: cut('M50-47H57V-38H50ZM49-35H57V-23H49Z'),
  dots: tone(62, -31, 154, -26, 3.8),
  check: tone(66, -20, 108, -10, 4.6),
  wood: tone(-26, 6, 2, 22, 5, -0.5),
}

/** One round of buckshot, standing on its brass. */
function shell(g: G, x: number, y: number, k: number, fine: boolean) {
  g.fillStyle = INK.paper
  g.fillRect(x - 5.4 * k, y - 23 * k, 10.8 * k, 25 * k)
  g.fillStyle = INK.red
  g.fillRect(x - 4 * k, y - 21.6 * k, 8 * k, 16 * k)
  if (fine) {
    g.fillStyle = INK.violet
    g.fillRect(x + 1.6 * k, y - 21.6 * k, 2.4 * k, 16 * k)
  }
  g.fillStyle = INK.amber
  g.fillRect(x - 4 * k, y - 4.4 * k, 8 * k, 5 * k)
}

function shotgun(g: G, prints: Prints, { back, open, left, px }: Works) {
  const fine = px > 0.5
  const barrels = () => {
    // They hinge on the pin.
    g.translate(56, -12)
    g.rotate(open * 0.86)
    g.translate(-56, 12)
  }
  rim(g, S.stock(), S.sawn(), S.guard(), S.body(), S.hammers())
  g.save()
  barrels()
  rim(g, S.far(), S.near(), S.fore(), S.bead(), S.bore())
  if (open > 0.2) piece(g, S.heads(), left > 0 ? INK.red : INK.paper)
  piece(g, S.far(), INK.grey)
  piece(g, S.farBore(), INK.grey, 3)
  fill(g, S.farHole(), INK.paper)
  piece(g, S.bead(), INK.red)
  piece(g, S.near(), INK.cream)
  if (fine) fill(g, S.dots(), INK.violet)
  fill(g, S.nearShade(), INK.violet)
  piece(g, S.bore(), INK.cream, 3)
  fill(g, S.hole(), INK.paper)
  if (fine) prints.put(g, '100% SLIPPAGE', 105, -26, 9, INK.paper)
  piece(g, S.fore(), INK.violet)
  if (fine) fill(g, S.check(), INK.paper)
  g.restore()
  // The hammers fall as it goes off.
  g.save()
  g.translate(24, -42)
  g.rotate(back > 0 ? 0.5 : -0.1)
  g.translate(-24, 42)
  piece(g, S.hammers(), INK.cream)
  g.restore()
  piece(g, S.guard(), INK.cream)
  piece(g, S.triggers(), INK.red, 2)
  piece(g, S.stock(), INK.violet)
  piece(g, S.sawn(), INK.cream)
  if (fine) fill(g, S.wood(), INK.paper)
  lines(g, S.grain(), INK.paper, fine ? 2 : 2.8)
  piece(g, S.lever(), INK.cream)
  piece(g, S.body(), INK.cream)
  fill(g, S.bodyShade(), INK.violet)
  // Spares, in loops on its side.
  for (let i = 0; i < Math.min(3, left); i++) shell(g, 25 + i * 11.4, -15, 1, fine)
  fill(g, S.loops(), INK.paper)
  piece(g, S.pin(), INK.red, 3)
}

// ----------------------------------------------------------------- the launcher

const L = {
  cone: cut('M-60-48L-88-60L-92-56V-10L-88-6L-60-18Z'),
  mouth: cut('M-92-54a5 21 0 0 1 0 42a5 21 0 0 1 0-42Z'),
  tube: cut('M-62-50H96V-16H-62Z'),
  shade: cut('M-62-23H96V-16H-62Z'),
  light: cut('M-52-45H-34M-14-45H86'),
  bands: cut('M-30-50H-20V-16H-30ZM54-50H64V-16H54Z'),
  ring: cut('M94-55H106Q110-55 110-51V-15Q110-11 106-11H94Z'),
  // Carried by the handle on top, so it hangs at the hip and never covers him.
  handle: cut('M-54-48L-46-84H-2L6-48H-6L-11-72H-37L-42-48Z'),
  trigger: cut('M-14-73H-5Q-9-64-6-56L-11-55Q-16-62-14-73Z'),
  feet: cut('M-48-17H-32V-7H-48ZM66-17H82V-7H66Z'),
  sight: cut('M97-54V-67H104V-54Z'),
  rail: cut('M4-60H94V-48H4Z'),
  nose: cut('M106-46H122V-20H106Z'),
  noseWick: cut('M122-35H136V-31H122Z'),
  dots: tone(-50, -37, 90, -25, 4.2),
  coneDots: tone(-86, -36, -64, -16, 4.6),
}
/** How tall each candle on the rack is: a very small chart, going up. */
const RACK = [18, 26, 20, 32, 27, 42] as const

function launcher(g: G, prints: Prints, { left, px }: Works) {
  const fine = px > 0.5
  g.translate(24, 76)
  rim(g, L.cone(), L.tube(), L.ring(), L.handle(), L.feet(), L.rail(), L.sight())
  if (left > 0) {
    // The next one looks out of the end.
    rim(g, L.nose(), L.noseWick())
    piece(g, L.noseWick(), INK.cream, 3)
    piece(g, L.nose(), INK.mint)
  }
  // One is in the tube already. The rest stand in line.
  for (let i = 0; i < RACK.length; i++) {
    if (i >= left - 1) break
    const [x, h] = [6 + i * 14.6, RACK[i]]
    g.fillStyle = INK.paper
    g.fillRect(x - 4, -62 - h, 20, h + 6)
    g.fillRect(x + 1.5, -76 - h, 9, 18)
    g.fillStyle = INK.cream
    g.fillRect(x + 4, -72 - h, 4, 16)
    g.fillStyle = INK.mint
    g.fillRect(x, -58 - h, 12, h)
    g.fillStyle = INK.violet
    g.fillRect(x + 8.4, -58 - h, 3.6, h)
  }
  piece(g, L.rail(), INK.violet)
  piece(g, L.sight(), INK.red)
  piece(g, L.cone(), INK.violet)
  if (fine) fill(g, L.coneDots(), INK.paper)
  piece(g, L.trigger(), INK.red, 2)
  piece(g, L.handle(), INK.violet)
  piece(g, L.feet(), INK.violet)
  piece(g, L.tube(), INK.cream)
  if (fine) fill(g, L.dots(), INK.violet)
  fill(g, L.shade(), INK.violet)
  piece(g, L.bands(), INK.mint)
  piece(g, L.ring(), INK.mint)
  if (fine) prints.put(g, 'BUY', 17, -28, 22, INK.paper)
}

// ------------------------------------------------------------------- the hammer

const H = {
  shaft: cut('M-4.5-126H4.5V30H-4.5Z'),
  wrap: cut('M-7-20H7V24H-7Z'),
  turns: cut('M-8-10L8-18M-8 0L8-8M-8 10L8 2M-8 20L8 12'),
  foot: cut('M-10 23H10L7 34H-7Z'),
  collar: cut('M-13-128H13L8-112H-8Z'),
  head: cut('M-58-190H58V-126H-58Z'),
  light: cut('M-50-183H50'),
  shade: cut('M-58-138H58V-126H-58Z'),
  faces: cut('M-56-194H-70L-77-187V-129L-70-122H-56ZM56-194H70L77-187V-129L70-122H56Z'),
  faceShade: cut('M56-138H77V-129L70-122H56ZM-77-138H-56V-122H-70L-77-129Z'),
  wick: cut('M-4.5-212H4.5V-188H-4.5Z'),
  dots: tone(-51, -164, 52, -141, 5),
}

function hammer(g: G, prints: Prints, { px }: Works) {
  const fine = px > 0.5
  rim(g, H.shaft(), H.wrap(), H.foot(), H.head(), H.faces(), H.wick())
  piece(g, H.shaft(), INK.cream)
  piece(g, H.wrap(), INK.red)
  lines(g, H.turns(), INK.paper, 2.8)
  piece(g, H.foot(), INK.cream)
  piece(g, H.wick(), INK.cream)
  piece(g, H.collar(), INK.cream)
  piece(g, H.head(), INK.mint)
  if (fine) fill(g, H.dots(), INK.violet)
  fill(g, H.shade(), INK.violet)
  lines(g, H.light(), INK.cream, 4)
  piece(g, H.faces(), INK.cream)
  fill(g, H.faceShade(), INK.violet)
  if (px > 0.3) prints.put(g, 'BOTTOM', 0, -153, 22, INK.paper)
}

// ---------------------------------------------------------------- the blindfold

const B = {
  tails: cut('M-60-6Q-84-24-112-16L-104-2Q-80-6-58 6ZM-60 0Q-82 8-96 30L-82 34Q-74 18-54 10Z'),
  band: cut('M-62-16Q0-30 58-17Q63-16 63-10V8Q63 14 57 14Q0 2-62 16Q-67 0-62-16Z'),
  shade: cut('M-64 6Q0-8 63 4V8Q63 14 57 14Q0 2-62 16Q-64 10-64 6Z'),
  knot: cut('M-70-12L-56-16L-52 14L-66 14Z'),
}

/** The mark itself, and what comes out of it. Shown on a drop: in play John is wearing it. */
function laser(g: G) {
  const eyes = [[2, -7], [42, -5]] as const
  const rays = (ink: string, wide: number) => {
    g.fillStyle = ink
    g.beginPath()
    for (const [x, y] of eyes) {
      g.moveTo(x, y)
      g.lineTo(x + 100 + wide * 0.5, y + 62 - wide)
      g.lineTo(x + 92, y + 58)
      g.lineTo(x + 100 - wide * 0.5, y + 62 + wide)
      g.closePath()
    }
    g.fill()
  }
  const glints = (ink: string, r: number, inner: number) => {
    g.fillStyle = ink
    g.beginPath()
    for (const [x, y] of eyes) star(g, x, y, r, inner)
    g.fill()
  }
  rim(g, B.tails(), B.band())
  rays(INK.paper, 21)
  piece(g, B.tails(), INK.red)
  piece(g, B.band(), INK.red)
  fill(g, B.shade(), INK.violet)
  piece(g, B.knot(), INK.red)
  rays(INK.paper, 18)
  rays(INK.red, 14)
  rays(INK.cream, 6)
  glints(INK.paper, 31, 11)
  glints(INK.cream, 25, 7)
}

/** Four long points and four short ones: a glint, not a glow. */
function star(g: G, x: number, y: number, r: number, inner: number) {
  for (let i = 0; i < 16; i++) {
    const [a, d] = [(i / 16) * Math.PI * 2, i % 2 ? inner : i % 4 ? r * 0.5 : r]
    g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d)
  }
  g.closePath()
}

// -------------------------------------------------------------------- the stick

const D = {
  tube: cut('M-54-17Q-58-17-58-13V13Q-58 17-54 17H54Q58 17 58 13V-13Q58-17 54-17Z'),
  shade: cut('M-58 8H58V13Q58 17 54 17H-54Q-58 17-58 13Z'),
  light: cut('M-48-11H48'),
  straps: cut('M-42-18H-30V18H-42ZM30-18H42V18H30Z'),
  fuse: cut('M57 0Q74-2 78-20'),
  label: cut('M-24-17H24V17H-24Z'),
  dots: tone(-52, -3, 53, 6, 4.4),
}

function stick(g: G, prints: Prints, { px }: Works) {
  const fine = px > 0.5
  // Held by the end that doesn't burn.
  g.translate(28, 0)
  rim(g, D.tube(), D.straps())
  g.lineCap = 'butt'
  lines(g, D.fuse(), INK.paper, 13)
  lines(g, D.fuse(), INK.cream, 6.4)
  piece(g, D.tube(), INK.red)
  if (fine) fill(g, D.dots(), INK.paper)
  fill(g, D.shade(), INK.violet)
  lines(g, D.light(), INK.cream, 4)
  // In a hand it is all red: a cream label there would only look like more hand.
  if (fine) {
    piece(g, D.label(), INK.cream, 3)
    prints.put(g, 'WICK', 0, 6.5, 18, INK.paper)
  }
  piece(g, D.straps(), INK.red)
}

// ----------------------------------------------------------------------- all six

const DRAW: Record<Gun, (g: G, prints: Prints, w: Works) => void> = { pistol, shotgun, launcher, laser, hammer, stick }

/** Draws one, in the units it was cut in. The caller has set the size. */
export function gun(g: G, prints: Prints, kind: Gun, works: Works) {
  g.save()
  DRAW[kind](g, prints, works)
  g.restore()
}

/**
 * How each is carried: its size in the hand, the end of the barrel if it has one, and, for showing it
 * by itself, its middle, how far it reaches and how it leans.
 */
export const HELD: Record<Gun, { k: number; tip: readonly [x: number, y: number] | null; mid: readonly [x: number, y: number]; wide: number; tilt: number }> = {
  pistol: { k: 0.235, tip: [151, -36], mid: [58, -14], wide: 178, tilt: -0.28 },
  shotgun: { k: 0.225, tip: [164, -34], mid: [60, -14], wide: 202, tilt: -0.3 },
  launcher: { k: 0.225, tip: [142, 43], mid: [44, 32], wide: 230, tilt: -0.28 },
  laser: { k: 0.2, tip: null, mid: [16, 12], wide: 250, tilt: 0 },
  hammer: { k: 0.24, tip: null, mid: [0, -92], wide: 232, tilt: 0.6 },
  stick: { k: 0.2, tip: null, mid: [34, -2], wide: 144, tilt: -0.7 },
}

const kept = new WeakMap<Prints, Map<string, HTMLCanvasElement>>()
/** A square picture drawn once and kept for as long as its prints are, its middle at (0, 0) while it is drawn. */
export function keep(prints: Prints, key: string, size: number, draw: (g: G) => void): HTMLCanvasElement {
  let all = kept.get(prints)
  if (!all) kept.set(prints, (all = new Map()))
  let art = all.get(key)
  if (!art) {
    art = document.createElement('canvas')
    art.width = art.height = size
    const g = art.getContext('2d')!
    g.translate(size / 2, size / 2)
    draw(g)
    if (all.size > 30) all.delete(all.keys().next().value!)
    all.set(key, art)
  }
  return art
}

/** Room for the paper edge. */
const EDGE = 1.16
/** How much of what is left in it can be seen on the gun itself. */
const SHOWN: Record<Gun, number> = { pistol: 1, shotgun: 3, launcher: 7, laser: 1, hammer: 1, stick: 1 }

/**
 * One at rest, about its own middle. Nothing about it moves from frame to frame, so it is printed once for each size,
 * and stamped after that. `k` is the size it is stamped at, `px` device pixels to one unit of the drawing.
 */
export function stampGun(g: G, prints: Prints, kind: Gun, k: number, px: number, left: number, tilt = 0, sharp = 1, hand = false) {
  const { mid, wide } = HELD[kind]
  const seen = Math.min(left, SHOWN[kind])
  // In steps: the camera is always moving in or out a little.
  const size = Math.ceil((wide * EDGE * px * sharp) / 24) * 24
  const art = keep(prints, `${kind}|${size}|${seen}|${hand}`, size, to => {
    to.rotate(tilt)
    to.scale(size / EDGE / wide, size / EDGE / wide)
    to.translate(-mid[0], -mid[1])
    gun(to, prints, kind, { back: 0, open: 0, left: seen, px })
    if (hand) fist(to, kind, INK.cream, px)
  })
  const full = wide * EDGE * k
  g.drawImage(art, -full / 2, -full / 2, full, full)
}

const F = {
  hand: cut('M-8-14H6Q12-14 13-9Q15-5 13-2Q15 2 12.5 5Q13 9 10 10Q9 14 5 14H-6Q-12 14-12 7V-7Q-12-14-8-14Z'),
  fingers: cut('M6-3H13M5 4H12.5M4 10H9'),
  trigger: cut('M4-13H19Q23-13 23-9.5Q23-6 19-6H4Z'),
}
/** John's hand, closed over the grip, one finger where it matters. */
export function fist(g: G, kind: Gun, ink: string, px: number) {
  if (kind === 'pistol' || kind === 'shotgun' || kind === 'launcher') piece(g, F.trigger(), ink, 5)
  piece(g, F.hand(), ink, 6)
  if (px > 0.4) lines(g, F.fingers(), INK.paper, 2)
}
