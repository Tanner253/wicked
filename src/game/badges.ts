import { INK, type Prints } from './prints'
import * as T from './tune'
import { syringe } from './treats'
import type { PowerKind, WeaponKind } from './types'

/** The pictures of everything that is picked up and isn't a weapon, 34 units across, about (0, 0). Cut from four inks and made to be read at 20 pixels. */

export type Charm = Exclude<PowerKind, WeaponKind>
type G = CanvasRenderingContext2D

export const isCharm = (kind: PowerKind): kind is Charm => kind === 'diamond' || kind === 'cat' || kind === 'leverage' || kind === 'copium' || kind === 'wallet' || kind === 'euphoria'

const poly = (g: G, ink: string, ...at: number[]) => {
  g.fillStyle = ink
  g.beginPath()
  for (let i = 0; i < at.length; i += 2) g.lineTo(at[i], at[i + 1])
  g.closePath()
  g.fill()
}

export function charm(g: G, prints: Prints, kind: Charm, leverage: number) {
  if (kind === 'diamond') diamond(g)
  else if (kind === 'cat') cat(g)
  else if (kind === 'wallet') wallet(g)
  else if (kind === 'leverage') lever(g, prints, Math.min(T.LEVERAGE_MAX, leverage * 2))
  else if (kind === 'euphoria') syringe(g, 0, 0.72)
  else copium(g)
}

/** Four flat facets: lit from the left, violet on the right. */
function diamond(g: G) {
  poly(g, INK.cream, -10, -13, 10, -13, 18, -3.5, 0, 17, -18, -3.5)
  poly(g, INK.violet, 10, -13, 18, -3.5, 7, -3.5, 4, -13)
  poly(g, INK.violetDeep, 7, -3.5, 18, -3.5, 0, 17)
  poly(g, INK.red, -18, -3.5, -7, -3.5, 0, 17)
  g.strokeStyle = INK.paper
  g.lineWidth = 1.7
  g.lineJoin = 'bevel'
  g.beginPath()
  g.moveTo(-18, -3.5)
  g.lineTo(18, -3.5)
  g.moveTo(-4, -13)
  g.lineTo(-7, -3.5)
  g.lineTo(0, 17)
  g.lineTo(7, -3.5)
  g.lineTo(4, -13)
  g.stroke()
}

/** On its back, four legs straight up. The violet is the floor's. */
function cat(g: G) {
  g.fillStyle = INK.cream
  g.beginPath()
  g.ellipse(1, 6, 13, 6.4, 0, 0, 7)
  g.fill()
  // Stiff: two pairs, leaning apart.
  for (const [x, lean] of [[-8, -2.2], [-3, -0.6], [4, 0.8], [9, 2.4]]) poly(g, INK.cream, x - 1.7, 6, x - 1.5 + lean, -13, x + 1.7 + lean, -13, x + 1.7, 6)
  g.beginPath()
  g.arc(-12.6, 5.6, 5.9, 0, 7)
  g.fill()
  poly(g, INK.cream, -18.4, 6, -19.4, 14.6, -13.6, 11)
  poly(g, INK.cream, -13.4, 10.6, -10.4, 15.4, -8.4, 8)
  g.strokeStyle = INK.cream
  g.lineWidth = 2.8
  g.beginPath()
  g.moveTo(12, 7.6)
  g.quadraticCurveTo(19, 7, 17.4, -4)
  g.stroke()
  g.fillStyle = INK.violet
  g.beginPath()
  g.ellipse(2.6, 8.6, 11, 3.8, 0, 0, Math.PI)
  g.fill()
}

/** A cold wallet: a small safe with a screen, and the screen says no. */
function wallet(g: G) {
  g.fillStyle = INK.violetDeep
  g.beginPath()
  g.roundRect(-15.5, -9.5, 34, 23, 4)
  g.fill()
  g.fillStyle = INK.violet
  g.beginPath()
  g.roundRect(-18, -12.5, 34, 23, 4)
  g.fill()
  g.fillStyle = INK.cream
  g.fillRect(-14, -8.5, 17, 15)
  // A padlock on it.
  g.fillStyle = INK.paper
  g.fillRect(-10, -1.8, 9, 6.4)
  g.strokeStyle = INK.paper
  g.lineWidth = 1.9
  g.beginPath()
  g.arc(-5.5, -2.4, 2.7, Math.PI, 0)
  g.stroke()
  g.fillStyle = INK.cream
  g.beginPath()
  g.arc(9.4, -4, 3, 0, 7)
  g.fill()
  g.fillRect(6.4, 2.6, 6, 2.6)
}

/** How many times over it is now. A label that has slipped in the press. */
function lever(g: G, prints: Prints, times: number) {
  poly(g, INK.violet, -14, -9, 19, -11, 19, 13, -14, 15)
  poly(g, INK.red, -18, -13, 16, -15, 16, 9, -18, 11)
  // Set at twice the size: the words are printed for the world, and this is read closer up.
  const { art, w, h } = prints.words(`${times}X`, 46, INK.cream)
  g.save()
  g.rotate(-0.06)
  g.drawImage(art, -1 - w / 4, 6 - 23 * 0.96, w / 2, h / 2)
  g.restore()
}

/** A tank of it, and the mask. */
function copium(g: G) {
  g.fillStyle = INK.mint
  g.beginPath()
  g.roundRect(-16, -8, 15, 24, 5)
  g.fill()
  g.fillStyle = INK.violet
  g.beginPath()
  g.roundRect(-6, -8, 5, 24, [0, 5, 5, 0])
  g.fill()
  g.fillStyle = INK.cream
  g.fillRect(-16, 1, 15, 5)
  g.fillRect(-11.6, -13, 6.4, 5.6)
  g.strokeStyle = INK.cream
  g.lineWidth = 2.7
  g.beginPath()
  g.moveTo(-8.4, -12)
  g.bezierCurveTo(-6, -20, 11, -19, 10, -6)
  g.stroke()
  poly(g, INK.cream, 3, -6, 17, -6, 15.4, 5, 10, 9.4, 4.6, 5)
  poly(g, INK.red, 5.6, 0, 14.4, 0, 13.6, 3.6, 6.4, 3.6)
}
