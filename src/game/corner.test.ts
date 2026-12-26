import { describe, expect, it } from 'vitest'
import { John, type Perch, type Place } from './corner'

/** The same throws of the dice every time. */
const dice = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}
const place = (): Place => ({ home: { x: -57, y: 28 }, rim: { x: -60, y: 94 }, round: 39, ground: 1, wide: 1400, aside: false, seat: null, eye: null })

function make(seed = 7, { still = false, perch = null as Perch | null } = {}) {
  const at = place()
  const shots: unknown[] = []
  const john = new John(at, { perch: () => perch, shot: s => shots.push(s) }, still, dice(seed))
  const go = (s: number, each?: () => void) => {
    for (let t = 0; t < s; t += 1 / 60) {
      john.step(1 / 60)
      each?.()
    }
  }
  return { john, at, go, shots }
}
const atHome = (j: John, at: Place) => Math.hypot(j.x - at.home.x, j.y - at.home.y) < 1

describe('John in the corner', () => {
  it('drops in and stands in his bubble', () => {
    const { john, at, go } = make()
    go(1.5)
    expect(john.hidden).toBe(false)
    expect(atHome(john, at)).toBe(true)
    expect(john.pose).toBe('stand')
  })

  it('stays on the screen, and everything about him stays a number, for ten minutes on his own', () => {
    for (const seed of [3, 11, 42]) {
      const { john, at, go } = make(seed, { perch: { x: -500, y: 300, side: -1 } })
      const did = new Set<string>()
      const wrong: object[] = []
      at.eye = { x: -400, y: 300 }
      go(600, () => {
        did.add(john.pose)
        // Every frame is looked at here and told once below: an expect for each takes longer than all of John.
        const { x, y, turn, feet } = john
        if (!(Number.isFinite(x + y + turn + feet) && x > -at.wide - 80 && x < 80 && feet >= 0)) wrong.push({ x, y, turn, feet })
      })
      expect(wrong.slice(0, 3), `seed ${seed}`).toEqual([])
      for (const pose of ['stand', 'sit', 'run', 'roll', 'doze']) expect(did, `seed ${seed}`).toContain(pose)
    }
  })

  it('goes out only when nobody is there, and comes back when somebody is', () => {
    const { john, at, go } = make(5, { perch: { x: -500, y: 300, side: -1 } })
    go(120, () => john.stir())
    expect(Math.abs(john.x - at.home.x)).toBeLessThan(60)
    let far = false
    for (let i = 0; i < 120 && !far; i++) go(1, () => (far ||= john.x < -450 && john.pose === 'sit'))
    expect(far).toBe(true)
    john.stir()
    go(3.5, () => john.stir())
    expect(Math.abs(john.x - at.home.x)).toBeLessThan(60)
  })

  it('falls asleep in the end, and can be left alone then', () => {
    const { john, go } = make(9)
    let slept = false
    go(420, () => (slept ||= john.asleep))
    expect(slept).toBe(true)
  })

  it('falls while the page is scrolled down, ducks while it is scrolled up, and lands after', () => {
    const { john, go } = make()
    go(1.5)
    const poses = new Set<string>()
    go(0.6, () => {
      john.scrolled(26, 1 / 60)
      poses.add(john.pose)
    })
    expect(poses).toContain('drop')
    expect(john.feet).toBeGreaterThan(john.y + 4)
    go(0.7)
    expect(john.feet).toBe(john.y)
    go(0.4, () => {
      john.scrolled(-26, 1 / 60)
      poses.add(john.pose)
    })
    expect(poses).toContain('duck')
  })

  it('sits on the window, dives in for a run, and climbs out again', () => {
    const { john, at, go } = make()
    go(1.5)
    at.seat = { x: -200, y: 660, legs: true }
    john.toWindow()
    go(1.6)
    expect(john.pose).toBe('sit')
    expect(john.y).toBe(660)
    john.dive()
    go(1)
    expect(john.hidden).toBe(true)
    john.toWindow()
    go(0.05)
    expect(john.hidden).toBe(false)
    expect(john.cut).toBe(660)
    go(1.5)
    expect(john.cut).toBe(null)
    expect(john.pose).toBe('sit')
    // Gone only once the edge hides all of him: feet first are the last to go.
    john.dive()
    let low = 0
    go(1.2, () => !john.hidden && (low = john.y))
    expect(john.hidden).toBe(true)
    expect(low).toBeLessThan(at.seat.y - 80)
    at.seat = null
    john.toBubble()
    go(1.5)
    expect(atHome(john, at)).toBe(true)
  })

  it('looks out from behind the edge while the bubble is aside: he spies, and goes out when nobody is there', () => {
    const { john, at, go } = make()
    go(1.5)
    at.aside = true
    at.home.x = 3
    go(40, () => john.stir())
    expect(john.pose).toBe('peek')
    expect(john.x).toBeGreaterThan(0)
    let [hid, far] = [false, false]
    go(240, () => {
      hid ||= john.pose === 'peek' && john.x > 28
      far ||= john.x < -200
      // On the bubble or beside it there is something that somebody may want.
      expect(['sit', 'doze', 'lean']).not.toContain(john.pose)
    })
    expect([hid, far]).toEqual([true, true])
  })

  it('leaves a reader in peace: the longer nobody comes near, the longer he stands still', () => {
    const { john, at, go } = make(3)
    const busy = (minutes: number) => {
      let [moves, was] = [0, false]
      go(minutes * 60, () => {
        // Somebody scrolls or types every few seconds.
        if (john.quiet > 5) john.stir()
        const now = Math.hypot(john.x - at.home.x, john.y - at.home.y) > 12 || john.armed
        if (now && !was) moves++
        was = now
      })
      return moves / minutes
    }
    const first = busy(1)
    busy(3)
    const later = busy(4)
    expect(first).toBeGreaterThan(1)
    expect(later).toBeLessThan(3)
  })

  it('runs for it in the last seconds of a round, and takes no other notice of the end of one it missed', () => {
    const { john, at, go } = make()
    go(1.5)
    john.lit = 0.95
    go(8)
    expect(john.pose).toBe('run')
    expect(atHome(john, at)).toBe(true)
    john.lit = 0
    john.news(true)
    let high = 0
    go(1, () => (high = Math.max(high, john.y - at.home.y)))
    expect(high).toBeGreaterThan(80)
  })

  it('does not move at all for somebody who asked for that', () => {
    const { john, at, go } = make(1, { still: true })
    go(200, () => {
      john.scrolled(30, 1 / 60)
      expect([john.x, john.feet, john.pose]).toEqual([at.home.x, at.home.y, 'stand'])
    })
    at.seat = { x: -200, y: 660, legs: true }
    john.toWindow()
    go(0.05)
    expect(john.pose).toBe('sit')
  })
})
