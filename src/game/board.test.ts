import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryStore, enter, prizeBoard, readBoard } from './board'
import { weekOf, type Entry } from './entries'
import { anyName, cleanName, whyNot } from './names'

const day = 86_400_000
const monday = Date.UTC(2026, 11, 21)
const run = (score: number, name = 'Bag', at = monday): Entry => ({ name, score, candles: 10, streak: 2, at })

describe('the leaderboard', () => {
  it('keeps everybody’s best, and starts again on Monday', async () => {
    const store = new MemoryStore()
    expect(await enter(store, 'a', run(500, 'Ann'), 'x')).toEqual({ week: 1, ever: 1 })
    expect(await enter(store, 'b', run(900, 'Ben'), 'y')).toEqual({ week: 1, ever: 1 })
    // A worse run changes the name, not the score.
    expect(await enter(store, 'a', run(100, 'Anna'), 'x')).toEqual({ week: 2, ever: 2 })
    expect((await readBoard(store, monday)).week.map(e => [e.name, e.score])).toEqual([['Ben', 900], ['Anna', 500]])
    const next = monday + 7 * day
    expect(await enter(store, 'a', run(200, 'Anna', next), 'x')).toEqual({ week: 1, ever: 2 })
    const board = await readBoard(store, next)
    expect(board.week.map(e => e.score)).toEqual([200])
    expect(board.ever.map(e => e.score)).toEqual([900, 500])
    // Nothing on it says who somebody is, or where they are.
    expect(Object.keys(board.ever[0]).sort()).toEqual(['at', 'candles', 'name', 'score', 'streak'])
  })

  it('takes only so many names from one connection', async () => {
    const store = new MemoryStore()
    for (let i = 0; i < 20; i++) expect(await enter(store, `p${i}`, run(i + 1), 'x')).not.toBeNull()
    expect(await enter(store, 'one more', run(99), 'x')).toBeNull()
    expect(await enter(store, 'p3', run(99), 'x')).not.toBeNull()
    expect(await enter(store, 'one more', run(99), 'elsewhere')).not.toBeNull()
    // Next week there is room again, also for the board of all time.
    expect(await enter(store, 'another', run(99, 'Bag', monday + 7 * day), 'x')).not.toBeNull()
  })

  it('puts whoever was first ahead among equals, and says so', async () => {
    const store = new MemoryStore()
    await enter(store, 'a', run(500, 'Ann'), 'x')
    expect(await enter(store, 'b', run(500, 'Ben', monday + 1), 'y')).toEqual({ week: 2, ever: 2 })
  })

  it('has one name for a player everywhere', async () => {
    const store = new MemoryStore()
    const proof = { rules: 3, seed: 1, lesson: false, keys: '', waited: 0 }
    for (let i = 0; i < 12; i++) await enter(store, `p${i}`, run(1_000 + i, `P${i}`), `${i}`, proof)
    await enter(store, 'p11', run(5, 'Bob'), '11')
    expect((await store.best(prizeBoard(monday), 1))[0]).toMatchObject({ name: 'Bob', score: 1_011, proof })
  })

  it('counts weeks from Monday', () => {
    expect(weekOf(monday - 1)).not.toBe(weekOf(monday))
    expect(weekOf(monday + 7 * day - 1)).toBe(weekOf(monday))
  })
})

describe('names', () => {
  it('are short and plain', () => {
    expect(cleanName('  Diamond   Dan ')).toBe('Diamond Dan')
    expect(cleanName('0xBag_9')).toBe('0xBag_9')
    for (const bad of ['', 'x', 'fifteen letters', '<b>hi</b>', 'a\u202eb', '...', 'héllo', 7, null]) expect(cleanName(bad)).toBeNull()
  })

  it('are nothing anybody would mind reading', () => {
    for (const bad of ['Adm1n', 'j33t', 'Jeeets', 'j e e t', 'wicked support', 'N1GGER', 'f a g', 'Off1cial', 'sh1t', 'coon', 'c00ns', 'Cock', 'jeet420', 'anon 1488', 's h i t', 'fu_ck', 'sh_it', 'hit.ler', 'na_zi', 'je_et', 'ni gger', 'x fu.cker']) expect(cleanName(bad), bad).toBeNull()
    for (const fine of ['Jetpack', 'Jet Li fan', 'Jett', 'Let him cook', 'Nigeria', 'Cash it', 'Torpedo 7', 'Push it', 'Chin Kong', 'Nazir', 'Yoshitaka', 'Hannigan', 'Badminton', 'Yamashita', 'anon 1945', 'Cocoon', 'Grape', 'Spicy', 'Scunthorpe'.slice(0, 4)]) expect(cleanName(fine), fine).toBe(fine)
  })

  it('that are refused hear why', () => {
    expect(whyNot('x')).toMatch(/too short/)
    expect(whyNot('...')).toMatch(/too short/)
    expect(whyNot('fifteen letters')).toMatch(/too long/)
    expect(whyNot('héllo')).toMatch(/plain letters/)
    expect(whyNot('moon 🚀')).toMatch(/emoji/)
    expect(whyNot('Adm1n')).toMatch(/that word/)
    expect(whyNot('Diamond Dan')).toBeNull()
    for (let i = 0; i < 3_000; i++) expect(whyNot(anyName())).toBeNull()
  })
})

describe('a run that was not saved', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  const minute = 60_000
  const run = (keys: string, ticket?: string, seed = 1) => ({ rules: 3, seed, lesson: false, keys, ticket })
  /** A browser with a server behind it that takes everything, and says that tickets are good for 20 minutes. */
  async function page({ storage = true } = {}) {
    vi.useFakeTimers({ toFake: ['Date'], now: monday + day })
    const kept = new Map<string, string>()
    const disk = { full: false }
    const no = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal(
      'localStorage',
      storage ? { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => (disk.full ? no() : void kept.set(k, v)), removeItem: (k: string) => void kept.delete(k) } : { getItem: no, setItem: no, removeItem: no },
    )
    const at: { online: boolean; wait?: Promise<void> } = { online: true }
    const sent: { keys: string; player: string; name: string }[] = []
    vi.stubGlobal('fetch', async (_: string, { body }: { body: string }) => {
      if (!at.online) throw new Error('offline')
      await at.wait
      const { keys, player, name, ticket } = JSON.parse(body)
      sent.push({ keys, player, name })
      if (keys === 'broken') return Response.json({ error: 'That run doesn’t add up.' }, { status: 422 })
      return Response.json({ place: { week: 1, ever: 1 }, prize: null, held: !!ticket && Date.now() - Number(ticket.split('.')[1]) - minute < 20 * minute, of: weekOf(Date.now()), board: { week: [{ name: 'a', score: 900 }, { name: 'b', score: 500 }], ever: [] } })
    })
    /** The page as it is when it has just loaded, in the same browser. A second one is another tab. */
    const load = async () => {
      vi.resetModules()
      return import('./post')
    }
    const post = await load()
    /** A run of a minute that ends now, on a course that was fetched when it began, or that long before. */
    const over = (score: number, keys: string, ticket: boolean | number = true) => {
      const r = run(keys, ticket === false ? undefined : `${score}.${Date.now() - minute - (ticket === true ? 0 : ticket)}.x.y`, score)
      post.runOver(score, r, 60)
      return r
    }
    return { ...post, over, sent, at, kept, disk, load, keys: () => post.notSaved().map(r => r.run.keys), wait: (ms: number) => vi.setSystemTime(Date.now() + ms) }
  }

  it('can be saved after the next one, if it was better', async () => {
    const { over, keys, sendAll, notSaved, couldSave, sent } = await page()
    over(700, 'good')
    over(200, 'poor')
    expect(keys()).toEqual(['good'])
    expect(couldSave()).toBe(700)
    expect(await sendAll('Dan', notSaved())).toEqual({ place: { week: 1, ever: 1 }, name: 'Dan' })
    expect(sent.map(s => s.keys)).toEqual(['good'])
    expect([keys(), couldSave()]).toEqual([[], 0])
  })

  it('is not mistaken for another one without a single press', async () => {
    const { over, notSaved } = await page()
    over(700, '')
    over(200, '')
    expect(notSaved().map(r => r.score)).toEqual([700])
  })

  it('goes up by itself for somebody who is on the board, with the ones that did not get through', async () => {
    const { over, onItsWay, sendAll, notSaved, sent, at, keys } = await page()
    over(300, 'first')
    await sendAll('Dan', notSaved())
    at.online = false
    const lost = over(800, 'lost')
    expect(await onItsWay(lost)).toHaveProperty('error')
    at.online = true
    const next = over(100, 'next')
    expect(await onItsWay(next)).toHaveProperty('place')
    expect(sent.map(s => s.keys)).toEqual(['first', 'lost'])
    // One that changes nothing isn't sent.
    expect(onItsWay(over(50, 'worse'))).toBeNull()
    expect(keys()).toEqual([])
  })

  it('that is too old to win does not stand in the way of one that can', async () => {
    const { over, sendAll, notSaved, sent, wait } = await page()
    over(5_000, 'old')
    wait(25 * minute)
    over(3_000, 'young')
    await sendAll('Dan', notSaved())
    expect(sent.map(s => s.keys)).toEqual(['young', 'old'])
    // It could win, and only the old one was better.
    over(4_500, 'later')
    await Promise.resolve()
    expect(sent.at(-1)?.keys).toBe('later')
  })

  it('does not push out one that can win, when it cannot itself', async () => {
    const { over, keys } = await page()
    over(4_000, 'can win')
    over(5_000, 'no ticket', false)
    expect(keys()).toEqual(['can win', 'no ticket'])
  })

  it('that waited too long before it began does not push out a fresh one either', async () => {
    const { over, keys } = await page()
    over(5_000, 'long pause', 21 * minute)
    over(3_000, 'fresh')
    expect(keys()).toEqual(['fresh', 'long pause'])
  })

  it('that the server will never take is in nobody’s way', async () => {
    const { over, onItsWay, sendAll, notSaved, sent, couldSave } = await page()
    over(300, 'first')
    await sendAll('Dan', notSaved())
    expect(await onItsWay(over(9_000, 'broken'))).toHaveProperty('error')
    expect(couldSave()).toBe(0)
    expect(await onItsWay(over(3_000, 'fine'))).toHaveProperty('place')
    expect(sent.map(s => s.keys)).toEqual(['first', 'broken', 'fine'])
  })

  it('is still offered to somebody who has a name, once it is not on its way any more', async () => {
    const { over, onItsWay, sendAll, notSaved, couldSave, at } = await page()
    over(300, 'first')
    await sendAll('Dan', notSaved())
    at.online = false
    const lost = over(800, 'lost')
    expect(couldSave()).toBe(0)
    await onItsWay(lost)
    expect(couldSave()).toBe(800)
  })

  it('goes by itself too while the first one is still on its way', async () => {
    const { over, onItsWay, sendAll, notSaved, nameNow, sent, at } = await page()
    over(300, 'first')
    let go = () => {}
    at.wait = new Promise(done => (go = done))
    const first = sendAll('Dan', notSaved())
    const better = onItsWay(over(800, 'better'))
    expect(nameNow()).toBe('Dan')
    go()
    expect(await first).toHaveProperty('place')
    expect(await better).toHaveProperty('place')
    expect(sent.map(s => s.keys)).toEqual(['first', 'better'])
    expect(new Set(sent.map(s => s.player)).size).toBe(1)
  })

  it('is still there when the page has been loaded again, with its chance to win', async () => {
    const { over, load, sent, kept } = await page()
    over(700, 'good')
    over(200, 'poor')
    const again = await load()
    expect(again.couldSave()).toBe(700)
    expect(again.notSaved()[0].run.ticket).toMatch(/^700\./)
    // A worse one after that doesn't take its place, and a better one does.
    again.runOver(300, run('worse', undefined, 300), 60)
    expect(again.couldSave()).toBe(700)
    await again.sendAll('Dan', again.notSaved())
    expect(sent.map(s => s.keys)).toEqual(['good'])
    // Nothing of it is left behind.
    expect([again.couldSave(), (await load()).couldSave()]).toEqual([0, 0])
    expect([...kept.keys()]).toEqual(['wicked-bag-runner'])
  })

  it('is there for another tab, and is gone there once this one has saved it', async () => {
    const { over, load, couldSave, sendAll, notSaved } = await page()
    const other = await load()
    over(700, 'here')
    expect(other.couldSave()).toBe(700)
    other.runOver(900, run('there', undefined, 900), 60)
    expect(couldSave()).toBe(900)
    await sendAll('Dan', notSaved())
    expect([couldSave(), other.couldSave()]).toEqual([0, 0])
  })

  it('is forgotten after its week, and when the game has changed since', async () => {
    const { over, load, wait, kept } = await page()
    over(700, 'last week')
    wait(7 * day)
    const next = await load()
    expect(next.couldSave()).toBe(0)
    // The first ticket tells the time for certain.
    vi.stubGlobal('fetch', async () => Response.json({ seed: 1, ticket: `1.${Date.now()}.x.y` }))
    next.courseAhead()
    await vi.waitFor(() => expect(kept.has('wicked-unsaved-runs')).toBe(false))
    next.runOver(500, { ...run('older game'), rules: 2 }, 60)
    expect((await load()).couldSave()).toBe(0)
  })

  it('is not taken for last week’s by a clock that is wrong', async () => {
    const { load } = await page()
    // Three hours slow: Sunday evening here, an hour into Monday at the server.
    vi.setSystemTime(monday + 7 * day - 120 * minute)
    vi.stubGlobal('fetch', async () => Response.json({ seed: 1, ticket: `1.${monday + 7 * day + 60 * minute}.x.y` }))
    const first = await load()
    first.courseAhead()
    await vi.waitFor(() => expect(first.takeCourse()).not.toBeNull())
    first.runOver(700, run('good'), 60)
    expect((await load()).couldSave()).toBe(700)
    // The same when the run was over before the time was known.
    localStorage.removeItem('wicked-unsaved-runs')
    const second = await load()
    second.runOver(800, run('early'), 60)
    second.courseAhead()
    await vi.waitFor(() => expect(second.takeCourse()).not.toBeNull())
    expect([second.couldSave(), (await load()).couldSave()]).toEqual([800, 800])
  })

  it('is left alone by a tab that still has the older game', async () => {
    const { over, couldSave, kept } = await page()
    kept.set('wicked-unsaved-runs', JSON.stringify({ behind: 0, runs: [{ score: 9_000, at: Date.now(), seconds: 60, run: { ...run('newer game'), rules: 4 } }] }))
    over(50, 'here')
    expect(couldSave()).toBe(50)
    expect(kept.get('wicked-unsaved-runs')).toMatch(/newer game/)
  })

  it('holds for the visit when there is no room for it, and nonsense in its place is nothing', async () => {
    const { over, couldSave, disk, kept, load } = await page()
    over(300, 'small')
    disk.full = true
    over(700, 'good')
    expect(couldSave()).toBe(700)
    for (const text of ['', '{', 'null', '[]', '{"runs":[null]}', '{"runs":[{"score":"9","run":{}}]}', JSON.stringify({ runs: [{ score: 9, at: Date.now(), seconds: 60, run: { ...run('a'), ticket: 5 } }] })]) {
      kept.set('wicked-unsaved-runs', text)
      expect((await load()).couldSave()).toBe(0)
    }
  })

  it('that is not the best is not offered once it cannot win any more', async () => {
    const { over, sendAll, notSaved, at, wait, couldSave, keys, bestStands } = await page()
    over(4_000, 'can win')
    over(5_000, 'no ticket', false)
    // Only the better one got through.
    await sendAll('Dan', notSaved().slice(1))
    expect([keys(), at.online]).toEqual([['can win'], true])
    wait(25 * minute)
    expect([couldSave(), bestStands()]).toEqual([0, true])
    wait(7 * day)
    expect(bestStands()).toBe(false)
  })

  it('last week stays in last week', async () => {
    const { over, keys, wait } = await page()
    over(900, 'last week')
    wait(7 * day)
    expect(keys()).toEqual([])
    over(100, 'this week')
    expect(keys()).toEqual(['this week'])
  })

  it('is counted in the server’s week, whatever the clock here says', async () => {
    const { over, keys, courseAhead, takeCourse, sendAll, notSaved, beatsWhatWasSent, at } = await page()
    // An hour into the server's Monday it is still Sunday evening here.
    vi.setSystemTime(monday + 7 * day - 2 * 60 * minute)
    const server = monday + 7 * day + 60 * minute
    const answers = vi.fn(async (url: string) =>
      url.endsWith('ticket') ? Response.json({ seed: 1, ticket: `1.${server}.x.y` }) : Response.json({ place: { week: 1, ever: 1 }, prize: null, held: true, of: weekOf(server), board: { week: [], ever: [] } }),
    )
    vi.stubGlobal('fetch', answers)
    courseAhead()
    await vi.waitFor(() => expect(takeCourse()).not.toBeNull())
    over(700, 'good', false)
    await sendAll('Dan', notSaved())
    expect([beatsWhatWasSent(600), beatsWhatWasSent(800)]).toEqual([false, true])
    expect([keys(), at.online]).toEqual([[], true])
  })

  it('has one owner, even in a browser that keeps nothing', async () => {
    const { over, sendAll, notSaved, sent } = await page({ storage: false })
    over(700, 'good')
    expect(await sendAll('Dan', notSaved())).toHaveProperty('name', 'Dan')
    over(900, 'better')
    await Promise.resolve()
    expect(sent.map(s => s.name)).toEqual(['Dan', 'Dan'])
    expect(new Set(sent.map(s => s.player)).size).toBe(1)
  })

  it('hears where it would stand, and nothing when nobody knows', async () => {
    const { sendRun, wouldStand, loadBoard, boardNow, at } = await page()
    expect(wouldStand(700)).toBeNull()
    await sendRun('Dan', 1, run('any'))
    expect([wouldStand(901), wouldStand(700), wouldStand(500), wouldStand(10)]).toEqual([1, 2, 3, 3])
    // A board that was read before outlasts a bad connection.
    at.online = false
    await loadBoard()
    expect(boardNow()?.week).toHaveLength(2)
  })
})
