import { BAGHOLDER } from '@/components/site/Bagholder'
import { crowd, type Kind } from './wrapped'

/**
 * The pictures of Wicked Wrapped, cut from the poster's inks. They are written
 * as text so the page and the share card draw the very same ones: the page
 * moves the parts that have a class (components/wrapped/art.css), the card
 * shows them as they stand. No words in them: the card's drawer has no fonts.
 */

const K = '#18181a'
const C = '#ebe0ca'
const R = '#ec4a57'
const V = '#9548e4'
const V2 = '#6f2cb5'
const A = '#ffbd4a'
const M = '#30d158'
/** Cream in the shade. */
const S = '#c9bda5'

/** The paper each kind is printed on, and the ink of its words. `soft` is for small words. */
export const LOOK: Record<Kind, { bg: string; fg: string }> = {
  top: { bg: A, fg: K },
  regular: { bg: M, fg: K },
  comeback: { bg: V2, fg: C },
  dayone: { bg: C, fg: K },
  stacker: { bg: V2, fg: C },
  statue: { bg: C, fg: K },
  believer: { bg: K, fg: C },
  juggler: { bg: A, fg: K },
  balloon: { bg: C, fg: K },
  traveler: { bg: M, fg: K },
}

const n = (v: number) => Number(v.toFixed(2)).toString()
const at = (x: number, y: number, inside: string, more = '') => `<g transform="translate(${n(x)} ${n(y)})${more}">${inside}</g>`
const moving = (name: string, inside: string, style = '') => `<g class="${name}"${style ? ` style="${style}"` : ''}>${inside}</g>`

/** Feet at x, y. */
const man = (x: number, y: number, tall: number, ink = K) => at(x, y, `<path d="${BAGHOLDER}" transform="translate(-48 -170)" fill="${ink}" fill-rule="evenodd"/>`, ` scale(${n(tall / 160)})`)

/** Its foot at x, y. `s` 1 is 38 high. */
const flame = (x: number, y: number, s: number, outer = R, inner = C) =>
  at(
    x,
    y,
    moving(
      'wa-flame',
      `<path d="M0 0C-9-2-13-11-8-20C-6-15-3-15-3-19C-5-27 0-34 5-39C4-30 13-24 12-11C12-4 7 0 0 0Z" fill="${outer}" stroke="${K}" stroke-width="1.6" stroke-linejoin="round"/><path d="M1-2C-4-3-5-9-2-14C0-11 2-13 2-19C7-13 8-8 6-4C5-2 3-2 1-2Z" fill="${inner}"/>`,
    ),
    ` scale(${n(s)})`,
  )

/** Its bottom's middle at x, y. `s` 1 is 48 high. */
const sack = (x: number, y: number, s: number, ink: string, tie = K, edge = K) =>
  at(
    x,
    y,
    `<path d="M0 0C-20 0-25-13-21-24C-18-32-9-35-6-39H6C9-35 18-32 21-24C25-13 20 0 0 0Z" fill="${ink}" stroke="${edge}" stroke-width="2" stroke-linejoin="round"/><path d="M-7-40L-11-49L-3-46L1-50L5-46L11-49L7-40Z" fill="${ink}" stroke="${edge}" stroke-width="2" stroke-linejoin="round"/><path d="M-8-41H8" stroke="${tie}" stroke-width="4" stroke-linecap="round"/>`,
    ` scale(${n(s)})`,
  )

/** The poster's stick, its bottom's middle at x, y. */
const stick = (x: number, y: number, w: number, h: number, edge = K) => {
  const [l, t] = [x - w / 2, y - h]
  const strap = (k: number) => `<path d="M${n(l)} ${n(t + h * k)}h${n(w)}M${n(l)} ${n(t + h * k + Math.max(5, w * 0.13))}h${n(w)}" stroke="${K}" stroke-width="2"/>`
  return `<rect x="${n(l)}" y="${n(t)}" width="${n(w)}" height="${n(h)}" rx="${n(w * 0.1)}" fill="${R}"/><path d="M${n(l + w * 0.72)} ${n(t)}h${n(w * 0.18)}a${n(w * 0.1)} ${n(w * 0.1)} 0 0 1 ${n(w * 0.1)} ${n(w * 0.1)}v${n(h - w * 0.2)}a${n(w * 0.1)} ${n(w * 0.1)} 0 0 1 -${n(w * 0.1)} ${n(w * 0.1)}h-${n(w * 0.18)}z" fill="${V}"/><path d="M${n(l + w * 0.18)} ${n(t + w * 0.3)}v${n(h * 0.42)}" stroke="${C}" stroke-width="${n(Math.max(2, w * 0.06))}" stroke-linecap="round"/>${h > w * 1.6 ? strap(0.2) + strap(0.72) : h > w ? strap(0.3) : ''}<rect x="${n(l)}" y="${n(t)}" width="${n(w)}" height="${n(h)}" rx="${n(w * 0.1)}" fill="none" stroke="${edge}" stroke-width="2.4"/>`
}

/** Candles from the left, each [bottom, top]: the picture's height is 200. */
const candles = (list: [number, number][], from: number, step: number, wide: number, up: string, down: string) =>
  list
    .map(([lo, hi], i) => {
      const x = from + i * step
      const rises = i === 0 || hi > list[i - 1][1]
      return `<path d="M${n(x)} ${200 - hi - 9}V${200 - lo + 7}" stroke="${K}" stroke-width="2.4"/><rect x="${n(x - wide / 2)}" y="${200 - hi}" width="${wide}" height="${hi - lo}" fill="${rises ? up : down}" stroke="${K}" stroke-width="2.4"/>`
    })
    .join('')

const pigeon = (x: number, y: number, s: number, ink: string, name = '') =>
  at(
    x,
    y,
    moving(name || 'wa-still', `<path d="M-13-6C-9-13-1-15 5-12C6-18 9-21 13-20C17-19 17-15 16-12C15-4 8 1 0 1C-4 1-8 0-10-2L-22 1Z" fill="${ink}"/><path d="M17-17l5 2l-5 1.500Z" fill="${A}"/><path d="M-1 1v5M5 0v6" stroke="${ink}" stroke-width="1.8"/>`),
    ` scale(${n(s)})`,
  )

const cloud = (x: number, y: number, s: number, ink: string) => at(x, y, `<path d="M-30 0C-40 0-41-14-30-15C-29-26-13-29-8-20C-2-30 16-28 17-16C29-18 34-1 22 0Z" fill="${ink}"/>`, ` scale(${n(s)})`)

/** The poster's shards, around x, y. */
const shards = (x: number, y: number, r: number, ink: string, count = 10) =>
  Array.from({ length: count }, (_, i) => {
    const a = (i / count) * 360 + (i % 3) * 5
    const far = r * (i % 2 ? 1.16 : 1)
    return `<path d="M${n(-r * 0.05)} ${n(-far)}L${n(r * 0.05)} ${n(-far)}L0 ${n(-far - r * (i % 3 ? 0.3 : 0.46))}Z" transform="translate(${n(x)} ${n(y)}) rotate(${n(a)})" fill="${ink}"/>`
  }).join('')

const KINDS: Record<Kind, () => string> = {
  // On the very peak, with a flag.
  top: () =>
    [
      cloud(34, 62, 0.6, C),
      cloud(172, 44, 0.5, C),
      candles([[6, 34], [20, 52], [40, 78], [60, 112], [48, 84], [30, 62], [38, 58], [14, 44], [4, 26]], 20, 20, 13, C, V),
      moving('wa-hop', man(80, 80, 46)),
      `<path d="M99 81V22" stroke="${K}" stroke-width="3" stroke-linecap="round"/>`,
      moving('wa-flag', `<path d="M100 22C110 17 118 28 134 22V42C118 48 110 37 100 42Z" fill="${R}" stroke="${K}" stroke-width="2" stroke-linejoin="round"/>`),
    ].join(''),
  // The bell on the counter, and the order slips above it.
  regular: () =>
    [
      `<path d="M14 26H186" stroke="${K}" stroke-width="4" stroke-linecap="round"/>`,
      ...[40, 82, 124, 164].map((x, i) => moving('wa-slip', `<path d="M${x - 13} 24H${x + 13}V${62 + (i % 2) * 10}l-4.300 5l-4.300-5l-4.400 5l-4.300-5l-4.300 5l-4.400-5Z" fill="${C}" stroke="${K}" stroke-width="2" stroke-linejoin="round"/><path d="M${x - 7} 36h14M${x - 7} 43h9M${x - 7} 50h12" stroke="${K}" stroke-width="2"/>`, `--i:${i}`)),
      moving('wa-ring', `<path d="M44 108C36 116 32 126 32 138M30 98C19 109 13 123 13 138M156 108C164 116 168 126 168 138M170 98C181 109 187 123 187 138" fill="none" stroke="${K}" stroke-width="4" stroke-linecap="round"/>`),
      moving('wa-bell', `<path d="M100 104V94" stroke="${K}" stroke-width="7"/><rect x="88" y="86" width="24" height="9" rx="4.500" fill="${R}" stroke="${K}" stroke-width="2.4"/><path d="M52 154C52 122 74 104 100 104S148 122 148 154Z" fill="${A}" stroke="${K}" stroke-width="2.8"/><path d="M66 146C67 128 78 117 92 114" fill="none" stroke="${C}" stroke-width="6" stroke-linecap="round"/>`),
      `<rect x="42" y="154" width="116" height="12" rx="3" fill="${K}"/><rect x="6" y="166" width="188" height="34" fill="${V2}" stroke="${K}" stroke-width="2.8"/><path d="M6 178H194" stroke="${K}" stroke-width="2"/>`,
    ].join(''),
  // All the way down, and up again.
  comeback: () =>
    [
      `<path d="M46 40V96M46 104V118" stroke="${C}" stroke-width="4" stroke-dasharray="9 7"/><path d="M154 118V104M154 96V40" stroke="${C}" stroke-width="4" stroke-dasharray="9 7"/><path d="M36 108L46 122L56 108Z" fill="${R}"/><path d="M144 48L154 32L164 48Z" fill="${M}"/>`,
      moving('wa-bounce', at(100, 108, man(0, 0, 78, C), ' rotate(-9)')),
      moving('wa-mat', `<path d="M30 152Q100 ${174} 170 152" fill="none" stroke="${M}" stroke-width="8" stroke-linecap="round"/>`),
      `<path d="M32 152L44 194M168 152L156 194M70 160L64 194M130 160L136 194" stroke="${K}" stroke-width="6" stroke-linecap="round"/><path d="M20 196H180" stroke="${K}" stroke-width="5" stroke-linecap="round"/>`,
    ].join(''),
  // The first morning.
  dayone: () => {
    const rays = Array.from({ length: 18 }, (_, i) => `<path d="M-7-66L7-66L${i % 2 ? 11 : 15}-150L${i % 2 ? -11 : -15}-150Z" transform="rotate(${i * 20})" fill="${i % 2 ? A : R}"/>`).join('')
    return [
      `<clipPath id="wa-sky"><rect x="0" y="0" width="200" height="158"/></clipPath><g clip-path="url(#wa-sky)">${at(100, 158, moving('wa-rays', rays))}<circle cx="100" cy="158" r="58" fill="${R}" stroke="${K}" stroke-width="3"/></g>`,
      `<path d="M0 158H200" stroke="${K}" stroke-width="4"/>`,
      `<path d="M76 158L42 200H136L108 158Z" fill="${K}"/>`,
      man(92, 160, 74),
    ].join('')
  },
  // One more on top.
  stacker: () =>
    [
      `<path d="M18 196H182" stroke="${K}" stroke-width="5" stroke-linecap="round"/>`,
      moving(
        'wa-sway',
        [
          [58, 194, 1.06, C],
          [104, 194, 1.06, A],
          [148, 194, 1.06, C],
          [80, 146, 1, R],
          [126, 146, 1, C],
          [104, 100, 0.94, A],
          [101, 57, 0.9, C],
        ]
          .map(([x, y, s, ink], i) => moving('wa-drop', sack(x as number, y as number, s as number, ink as string), `--i:${i}`))
          .join(''),
      ),
    ].join(''),
  // It hasn't moved, and the pigeons know.
  statue: () =>
    [
      cloud(36, 50, 0.7, S),
      cloud(168, 78, 0.55, S),
      `<path d="M62 148H138L146 200H54Z" fill="${V}" stroke="${K}" stroke-width="2.8"/><rect x="50" y="136" width="100" height="14" fill="${V2}" stroke="${K}" stroke-width="2.8"/><path d="M80 168h40M80 178h40" stroke="${K}" stroke-width="3"/>`,
      man(100, 139, 106, '#8e877b'),
      pigeon(101, 28, 0.78, K, 'wa-peck'),
      pigeon(66, 130, 0.72, K),
      pigeon(162, 194, 0.86, K, 'wa-walk'),
    ].join(''),
  // The wick stays lit.
  believer: () =>
    [
      moving('wa-turn', shards(100, 56, 46, C, 12)),
      `<path d="M100 92V74" stroke="${C}" stroke-width="5" stroke-linecap="round"/>`,
      flame(99, 82, 1.45, R, A),
      `<path d="M72 92H128V180H72Z" fill="${C}"/><path d="M114 92H128V180H114Z" fill="${S}"/>`,
      `<path d="M70 92C70 86 130 86 130 92C131 100 130 108 126 108S122 100 119 101S117 124 111 124S107 104 102 104S98 114 93 114S88 103 84 104S79 118 75 117S69 100 70 92Z" fill="${V}"/>`,
      `<path d="M46 180H154C152 193 140 198 100 198S48 193 46 180Z" fill="${R}"/><path d="M152 178C170 172 178 190 158 194" fill="none" stroke="${R}" stroke-width="7"/>`,
    ].join(''),
  // Three bags, two hands.
  juggler: () =>
    [
      `<path d="M52 122C52 40 148 40 148 122" fill="none" stroke="${K}" stroke-width="3" stroke-dasharray="2 9" stroke-linecap="round"/>`,
      `<path d="M58 194h84" stroke="${K}" stroke-width="5" stroke-linecap="round"/>`,
      `<circle cx="100" cy="96" r="13" fill="${K}"/><path d="M84 114H116L112 152H88Z" fill="${K}"/><path d="M88 118L56 132L50 116M112 118L144 132L150 116" fill="none" stroke="${K}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/><path d="M94 150L84 190M106 150L116 190" stroke="${K}" stroke-width="10" stroke-linecap="round"/>`,
      ...[
        [48, 110, V],
        [100, 62, R],
        [152, 110, C],
      ].map(([x, y, ink], i) => moving('wa-toss', sack(x as number, y as number, 0.66, ink as string), `animation-name:wa-toss-${i}`)),
    ].join(''),
  // Off it goes.
  balloon: () =>
    [
      cloud(38, 84, 0.72, S),
      cloud(166, 128, 0.62, S),
      moving(
        'wa-float',
        `<path d="M112 106C104 126 122 134 112 152S98 166 104 176" fill="none" stroke="${K}" stroke-width="2.6"/><path d="M112 14C138 14 152 34 152 56C152 80 128 98 112 98S72 80 72 56C72 34 86 14 112 14Z" fill="${R}" stroke="${K}" stroke-width="2.8"/><path d="M104 107L112 97L120 107Z" fill="${R}" stroke="${K}" stroke-width="2.8" stroke-linejoin="round"/><path d="M86 52C87 38 95 29 106 27" fill="none" stroke="${C}" stroke-width="6" stroke-linecap="round"/>`,
      ),
      man(48, 198, 62),
      `<path d="M14 198H186" stroke="${K}" stroke-width="4" stroke-linecap="round"/>`,
    ].join(''),
  // The bag has places to be.
  traveler: () =>
    [
      `<path d="M8 178H192" stroke="${K}" stroke-width="4" stroke-linecap="round"/>`,
      moving('wa-road', `<path d="M-40 190H240" stroke="${K}" stroke-width="4" stroke-dasharray="20 14"/>`),
      cloud(44, 48, 0.7, C),
      cloud(164, 72, 0.5, C),
      moving(
        'wa-stroll',
        [
          moving('wa-leg', `<path d="M84 146L76 164L70 176H82" fill="none" stroke="${K}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`),
          moving('wa-leg wa-other', `<path d="M112 146L122 162L118 176H130" fill="none" stroke="${K}" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`),
          sack(98, 150, 2, V),
          `<path d="M136 104L156 116" stroke="${K}" stroke-width="6" stroke-linecap="round"/><rect x="140" y="124" width="40" height="28" rx="3" fill="${R}" stroke="${K}" stroke-width="2.6"/><path d="M152 124V117H168V124" fill="none" stroke="${K}" stroke-width="4"/><path d="M150 124V152M170 124V152" stroke="${K}" stroke-width="2.4"/>`,
        ].join(''),
      ),
    ].join(''),
}

/** The picture of a kind, for a box of 200 by 200. */
export const kindArt = (kind: Kind) => KINDS[kind]()

/** The stick as a present: the cover, and the card of the coin's own year. Box of 200 by 200. */
export const giftArt = () =>
  [
    shards(100, 34, 26, C, 9),
    `<path d="M100 62C100 50 110 52 108 40" fill="none" stroke="${C}" stroke-width="5" stroke-linecap="round"/>`,
    flame(108, 42, 0.86, R, C),
    stick(100, 196, 56, 136),
    `<path d="M72 118H128V134H72Z" fill="${A}" stroke="${K}" stroke-width="2.4"/><path d="M100 124C84 104 62 104 62 116S84 130 100 124C116 104 138 104 138 116S116 130 100 124Z" fill="${A}" stroke="${K}" stroke-width="2.6" stroke-linejoin="round"/><path d="M96 126L84 152L92 150L97 156L102 128M104 126L116 150L108 149L104 156L99 128" fill="${A}" stroke="${K}" stroke-width="2.4" stroke-linejoin="round"/><circle cx="100" cy="124" r="6.500" fill="${A}" stroke="${K}" stroke-width="2.4"/>`,
  ].join('')

/** Everybody who holds the coin: those who never sold stand tall, the rest are pale. `you` is a place among the standing. */
export function crowdArt(holders: number, never: number, you: number | null): { svg: string; box: string; each: number } {
  const { size, standing } = crowd(holders, never, 150)
  const count = Math.max(1, standing.length)
  const across = Math.max(6, Math.round(Math.sqrt(count * 1.05)))
  const [w, h] = [22, 40]
  // Which of the standing is the wallet in question: the crowd is ordered by nothing else, so its place picks one near the middle.
  const up = standing.flatMap((s, i) => (s ? [i] : []))
  const middle = (Math.floor(count / across / 2) + 0.5) * across
  const me = you == null || !up.length ? -1 : up.reduce((best, i) => (Math.abs(i - middle) < Math.abs(best - middle) ? i : best))
  const rows = Math.ceil(count / across)
  const parts = standing.map((s, i) => {
    const row = Math.floor(i / across)
    const x = (i % across) * w + w / 2 + (row % 2 ? w / 2 : 0)
    const y = row * (h * 0.74) + h
    const mine = i === me
    return moving(mine ? 'wa-me' : s ? 'wa-stand' : 'wa-pale', man(x, y, mine ? h * 1.18 : s ? h : h * 0.86, mine ? A : s ? C : V), `--i:${(i % across) + row}`)
  })
  // Last, so nobody stands in front of it.
  if (me >= 0) parts.push(parts.splice(me, 1)[0])
  return { svg: parts.join(''), box: `0 -8 ${n(across * w + w / 2)} ${n((rows - 1) * h * 0.74 + h + 12)}`, each: size }
}

/** A stick for each payout, as tall as it was big, on ground `wide` across. Box height 120. */
export function payoutsArt(amounts: readonly number[], wide = 200): string {
  const most = Math.max(...amounts, 1e-9)
  const slot = wide / Math.max(amounts.length, 4)
  const w = Math.min(26, slot * 0.72)
  const from = (wide - slot * amounts.length) / 2
  return amounts
    .map((a, i) => {
      const [x, h] = [from + slot * (i + 0.5), Math.max(w * 0.9, (a / most) * 86)]
      const burst = Array.from({ length: 16 }, (_, k) => {
        const [r, t] = [(k % 2 ? 0.42 : 1) * w * 0.95, (k / 16) * Math.PI * 2]
        return `${n(Math.cos(t) * r)},${n(Math.sin(t) * r)}`
      }).join(' ')
      return `${moving('wa-grow', stick(x, 118, w, h), `--i:${i}`)}${at(x, 118 - h - w * 0.35, moving('wa-pop', `<polygon points="${burst}" fill="${C}" stroke="${K}" stroke-width="1.6" stroke-linejoin="round"/>`, `--i:${i}`))}`
    })
    .join('')
}

/** The pot's ten sticks in one strap, with the padlock on while it is shut. Box of 200 by 150. */
export const lockedArt = (locked: boolean) =>
  [
    ...Array.from({ length: 10 }, (_, i) => {
      const x = 19 + i * 18
      return moving('wa-drop', `<path d="M${x} 44q${i % 2 ? 5 : -5}-10 ${i % 3 === 0 ? 4 : -3}-19" fill="none" stroke="${K}" stroke-width="2.6"/>${stick(x, 146, 17, 104)}`, `--i:${i}`)
    }),
    `<path d="M6 88H194V104H6Z" fill="${K}"/>`,
    locked ? moving('wa-lock', `<path d="M84 90V74a16 16 0 0 1 32 0V90" fill="none" stroke="${K}" stroke-width="13"/><path d="M84 90V74a16 16 0 0 1 32 0V90" fill="none" stroke="${C}" stroke-width="7"/><rect x="72" y="84" width="56" height="44" rx="5" fill="${C}" stroke="${K}" stroke-width="3.4"/><path d="M100 96a6 6 0 0 1 3 11l3 12H94l3-12a6 6 0 0 1 3-11Z" fill="${K}"/>`) : '',
  ].join('')

/** A row of fire, for the coins that go into it. Box of 200 by 90. */
export const fireArt = () => [18, 52, 86, 120, 152, 184].map((x, i) => flame(x, 92, [1.7, 2.2, 1.9, 2.4, 1.8, 1.6][i], i % 2 ? R : A, i % 2 ? A : C)).join('')

export const svgOf = (inside: string, box = '0 0 200 200') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${inside}</svg>`
export const uriOf = (svg: string) => `data:image/svg+xml;base64,${btoa(svg)}`
