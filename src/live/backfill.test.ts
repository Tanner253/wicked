import { describe, expect, it } from 'vitest'
import { backfill, type SignatureSource } from './backfill'
import type { RawTransaction } from './parse'
import { MemoryStore } from './store'
import { newWallet } from './testing'

const MINT = 'So11111111111111111111111111111111111111112'

/** A mint's signature list, oldest first, that can grow. Counts every fetch. */
class FakeChain implements SignatureSource {
  sigs: string[] = []
  fetches = new Map<string, number>()
  order: string[] = []
  lists = 0
  /** False for an RPC that only keeps recent transactions. */
  keepsStart = true

  add(n: number) {
    for (let i = 0; i < n; i++) this.sigs.push(`sig${this.sigs.length}`)
  }

  async signatures(_: string, { before, until, limit }: { before?: string; until?: string; limit: number }) {
    this.lists++
    const top = before ? this.sigs.indexOf(before) - 1 : this.sigs.length - 1
    const floor = until ? this.sigs.indexOf(until) : -1
    const out = []
    for (let i = top; i > floor && out.length < limit; i--) out.push({ signature: this.sigs[i], err: null })
    return out
  }

  /** What Solana's clock says on the node that answers. */
  clock: number | null = null
  async tip() {
    return { slot: this.sigs.length, at: this.clock ?? Date.now() + 1e12 }
  }

  /** Listed, but the RPC can't show them yet. */
  hidden = new Set<string>()

  async transaction(signature: string): Promise<RawTransaction | null> {
    if (this.hidden.has(signature)) return null
    this.fetches.set(signature, (this.fetches.get(signature) ?? 0) + 1)
    this.order.push(signature)
    // The coin is created in the first one.
    const created = signature === this.sigs[0] && this.keepsStart ? [{ accountIndex: 0, mint: MINT, owner: 'curve', uiTokenAmount: { amount: '1000000000000000', decimals: 6 } }] : []
    return {
      slot: this.sigs.indexOf(signature),
      blockTime: 1_800_000_000,
      meta: { err: null, preBalances: [], postBalances: [], preTokenBalances: [], postTokenBalances: created },
      transaction: { signatures: [signature], message: { accountKeys: [] } },
    }
  }

  fetchedOnceEach() {
    return this.sigs.every(s => this.fetches.get(s) === 1)
  }
}

async function runUntilDone(store: MemoryStore, chain: FakeChain, maxCalls = 50) {
  for (let i = 0; i < maxCalls; i++) {
    const r = await backfill(store, chain, MINT, { maxFetch: 700, forwardPages: 5 })
    if (r.historyDone && r.caughtUp) return i + 1
  }
  throw new Error('backfill never finished')
}

describe('backfill', () => {
  it('keeps a listed transaction the RPC cannot show yet for the next call, instead of losing it', async () => {
    const store = new MemoryStore()
    const chain = new FakeChain()
    chain.add(3)
    await backfill(store, chain, MINT, { prove: true })
    const reach = (await store.meta(0)).ingestedUntil
    chain.add(2)
    chain.hidden.add('sig3')
    expect(await backfill(store, chain, MINT, { prove: true })).toMatchObject({ caughtUp: false })
    expect((await store.meta(0)).ingestedUntil).toBe(reach)
    chain.hidden.clear()
    expect(await backfill(store, chain, MINT, { prove: true })).toMatchObject({ caughtUp: true })
    expect(chain.fetchedOnceEach()).toBe(true)
  })

  it('still stores a transaction the node lists late, after one that is newer', async () => {
    const store = new MemoryStore()
    const chain = new FakeChain()
    const now = 1_900_000_000_000
    const listed: { signature: string; err: null; blockTime: number }[] = []
    const list = (signature: string, ago: number, at = 0) => listed.splice(at, 0, { signature, err: null, blockTime: (now - ago) / 1000 })
    chain.signatures = async (_, { until, limit }) => {
      const end = until ? listed.findIndex(s => s.signature === until) : -1
      return listed.slice(0, end < 0 ? undefined : end).slice(0, limit)
    }
    list('old', 600_000)
    chain.sigs = ['old']
    await backfill(store, chain, MINT, { now })
    list('newest', 2_000)
    await backfill(store, chain, MINT, { now })
    list('late', 9_000, 1)
    await backfill(store, chain, MINT, { now: now + 3_000 })
    expect([...chain.fetches.entries()].sort()).toEqual([['late', 1], ['newest', 1], ['old', 1]])
  })

  it('finds the first transaction when the history ends on an exactly full page', async () => {
    for (const n of [999, 1_000, 1_025, 1_975, 2_000]) {
      const store = new MemoryStore()
      const chain = new FakeChain()
      chain.add(n)
      // A bundled buy is listed as older than the creation.
      ;[chain.sigs[0], chain.sigs[1]] = [chain.sigs[1], chain.sigs[0]]
      const list = chain.signatures.bind(chain)
      const swapped = [...chain.sigs]
      ;[swapped[0], swapped[1]] = [swapped[1], swapped[0]]
      const read = chain.transaction.bind(chain)
      chain.transaction = async s => read(s)
      chain.signatures = async (mint, o) => {
        const real = chain.sigs
        chain.sigs = swapped
        const rows = await list(mint, o)
        chain.sigs = real
        return rows
      }
      for (let i = 0; i < 6 && !(await store.meta(0)).historyDone; i++) await backfill(store, chain, MINT, { maxFetch: 700 })
      expect([n, (await store.meta(0)).historyDone]).toEqual([n, true])
      expect(chain.fetchedOnceEach()).toBe(true)
    }
  })

  it('doesn’t call the ledger complete while there is a gap in the middle of it', async () => {
    const store = new MemoryStore()
    const chain = new FakeChain()
    const run = () => backfill(store, chain, MINT, { maxFetch: 1_500, forwardPages: 2, prove: true })
    chain.add(40)
    await run()
    const before = (await store.meta(0)).ingestedUntil
    expect(before).toBeGreaterThan(0)
    await new Promise(r => setTimeout(r, 5))
    chain.add(6_000)
    let last = before
    for (let i = 0; i < 20; i++) {
      await run()
      const m = await store.meta(0)
      if (!m.historyDone) expect(m.ingestedUntil).toBe(before)
      last = m.ingestedUntil
      if (m.historyDone && last > before) break
    }
    expect(last).toBeGreaterThan(before)
    expect(chain.fetchedOnceEach()).toBe(true)
  })

  it('takes a node that is behind only as far as its own clock, and an unproven poll not at all', async () => {
    const store = new MemoryStore()
    const chain = new FakeChain()
    chain.add(3)
    const t = 1_900_000_000_000
    chain.clock = t - 40_000
    expect(await backfill(store, chain, MINT, { now: t, prove: true })).toMatchObject({ caughtUp: true })
    expect((await store.meta(0)).ingestedUntil).toBe(t - 35_000)
    chain.clock = t - 1_000
    await backfill(store, chain, MINT, { now: t })
    expect((await store.meta(0)).ingestedUntil).toBe(t - 35_000)
    await backfill(store, chain, MINT, { now: t, prove: true })
    expect((await store.meta(0)).ingestedUntil).toBe(t)
  })

  it('raises how far the ledger is known to reach when a poll catches up, even with nothing new', async () => {
    const store = new MemoryStore()
    const chain = new FakeChain()
    chain.add(3)
    const t = 1_900_000_000_000
    await backfill(store, chain, MINT, { now: t, prove: true })
    expect((await store.meta(0)).ingestedUntil).toBe(t)
    expect(await backfill(store, chain, MINT, { now: t + 60_000, prove: true })).toMatchObject({ caughtUp: true })
    expect((await store.meta(0)).ingestedUntil).toBe(t + 60_000)
    // Out of budget, so not caught up: only the block times it stored count, and those are older.
    chain.add(10)
    expect(await backfill(store, chain, MINT, { now: t + 120_000, maxFetch: 2, prove: true })).toMatchObject({ caughtUp: false })
    expect((await store.meta(0)).ingestedUntil).toBe(t + 60_000)
  })

  it('imports history newest first, so every trade after a stored buy is stored too', async () => {
    const store = new MemoryStore()
    const chain = new FakeChain()
    chain.add(20)
    for (let i = 0; i < 6; i++) await backfill(store, chain, MINT, { maxFetch: 4 })
    const indexes = chain.order.map(s => chain.sigs.indexOf(s))
    expect(indexes).toEqual([...indexes].sort((a, b) => b - a))
    expect(chain.fetchedOnceEach()).toBe(true)
  })

  it('never calls the import done on an RPC that lacks the coin’s first transactions, and goes on when a better one takes over', async () => {
    for (const n of [30, 1_000]) {
      const store = new MemoryStore()
      const chain = new FakeChain()
      chain.keepsStart = false
      chain.add(n)
      for (let i = 0; i < 4; i++) expect(await backfill(store, chain, MINT, { maxFetch: 2_000 })).toMatchObject({ caughtUp: true, historyDone: false })
      expect(await store.meta(0)).toMatchObject({ historyDone: false, historyShort: true })
      const full = new FakeChain()
      full.sigs = ['first', 'second', ...chain.sigs]
      expect(await backfill(store, full, MINT, { maxFetch: 2_000 })).toMatchObject({ historyDone: true })
      expect(await store.meta(0)).toMatchObject({ historyDone: true, historyShort: false })
      expect([...full.fetches.keys()].sort()).toEqual(['first', 'second'])
    }
  })

  it('finds the first transaction of a bundled launch wherever the list puts it, and waits for one it can’t read', async () => {
    const store = new MemoryStore()
    const chain = new FakeChain()
    chain.add(30)
    const read = chain.transaction.bind(chain)
    // The bundle's buys are listed as older than the creation itself.
    const holds = (amount: string) => [{ accountIndex: 0, mint: MINT, owner: 'curve', uiTokenAmount: { amount, decimals: 6 } }]
    let blind = true
    chain.transaction = async s => {
      const tx = await read(s)
      const [pre, post] = s === 'sig5' ? [[], holds('9')] : [holds('9'), holds('9')]
      return s === 'sig5' && blind ? null : { ...tx!, meta: { ...tx!.meta!, preTokenBalances: pre, postTokenBalances: post } }
    }
    await backfill(store, chain, MINT, { maxFetch: 2_000 })
    expect(await store.meta(0)).toMatchObject({ historyDone: false, historyShort: false })
    blind = false
    expect(await backfill(store, chain, MINT, { maxFetch: 2_000 })).toMatchObject({ historyDone: true })
  })

  it('imports a token’s whole history once, a page at a time', async () => {
    const store = new MemoryStore()
    const chain = new FakeChain()
    chain.add(2_500)
    const calls = await runUntilDone(store, chain)
    expect(calls).toBeGreaterThan(1)
    expect(chain.fetchedOnceEach()).toBe(true)
  })

  it('stores in order while it fetches ahead, and picks up where time ran out', async () => {
    const store = new MemoryStore()
    const chain = new FakeChain()
    chain.add(5_300)
    const inserted: number[] = []
    const mark = store.markSeen.bind(store)
    store.markSeen = async sigs => {
      inserted.push(...sigs.map(s => chain.sigs.indexOf(s)))
      return mark(sigs)
    }
    let atOnce = 0
    let most = 0
    let lots = 0
    /** Later lots come back sooner, and the fourth runs out of time half-way. */
    const bulk: SignatureSource['transactions'] = async (_, rows) => {
      const n = ++lots
      most = Math.max(most, ++atOnce)
      await new Promise(r => setTimeout(r, Math.max(1, 30 - n * 8)))
      const tried = n === 4 ? Math.floor(rows.length / 2) : rows.length
      const found = new Map<string, RawTransaction>()
      for (const r of rows.slice(0, tried)) found.set(r.signature, (await chain.transaction(r.signature))!)
      atOnce--
      return { found, tried }
    }
    Object.assign(chain, { transactions: bulk })
    const run = () => backfill(store, chain, MINT, { maxFetch: 100_000 })
    expect(await run()).toMatchObject({ historyDone: false })
    expect(most).toBeGreaterThan(1)
    // Nothing after the row it stopped at is stored, though it may have been fetched.
    expect(inserted).toEqual([...inserted].sort((a, b) => b - a))
    expect(await run()).toMatchObject({ historyDone: true, caughtUp: true })
    expect([...new Set(inserted)].length).toBe(5_300)
    expect(inserted).toHaveLength(5_300)
  })

  it('tells about the transactions that changed the ledger, once each', async () => {
    const store = new MemoryStore()
    const chain = new FakeChain()
    chain.add(30)
    const read = chain.transaction.bind(chain)
    const buyer = newWallet()
    chain.transaction = async s => {
      const tx = (await read(s))!
      if (!['sig7', 'sig21'].includes(s)) return tx
      const [pre, post] = s === 'sig7' ? ['0', '5000000'] : ['5000000', '9000000']
      const held = (amount: string) => [{ accountIndex: 0, mint: MINT, owner: buyer, uiTokenAmount: { amount, decimals: 6 } }]
      return { ...tx, meta: { ...tx.meta!, preTokenBalances: held(pre), postTokenBalances: held(post) } }
    }
    const news: string[] = []
    const onNew = async (txs: RawTransaction[]) => void news.push(...txs.map(t => t.transaction.signatures[0]))
    await backfill(store, chain, MINT, { maxFetch: 1_000, onNew })
    await backfill(store, chain, MINT, { maxFetch: 1_000, onNew })
    expect(news).toEqual(['sig21', 'sig7'])
  })

  it('then fetches only what is new, and a quiet call costs one listing', async () => {
    const store = new MemoryStore()
    const chain = new FakeChain()
    chain.add(30)
    await runUntilDone(store, chain)
    chain.add(5)
    await backfill(store, chain, MINT)
    expect(chain.fetchedOnceEach()).toBe(true)

    const lists = chain.lists
    const quiet = await backfill(store, chain, MINT)
    expect(quiet).toMatchObject({ fetched: 0, caughtUp: true, historyDone: true })
    expect(chain.lists - lists).toBe(1)
  })

  it('fills a gap too long to list in one go without skipping or repeating anything', async () => {
    const store = new MemoryStore()
    const chain = new FakeChain()
    chain.add(40)
    await runUntilDone(store, chain)
    chain.add(6_200)
    await runUntilDone(store, chain)
    expect(chain.fetchedOnceEach()).toBe(true)
  })

  it('keeps new activity flowing while history is still importing', async () => {
    const store = new MemoryStore()
    const chain = new FakeChain()
    chain.add(3_000)
    await backfill(store, chain, MINT, { maxFetch: 100 })
    chain.add(3)
    await backfill(store, chain, MINT, { maxFetch: 100 })
    expect(chain.fetches.get('sig3002')).toBe(1)
    await runUntilDone(store, chain)
    expect(chain.fetchedOnceEach()).toBe(true)
  })
})

describe('how many tokens exist', () => {
  it('is read from the chain, not again for a while, and a node that will not say changes nothing', async () => {
    const store = new MemoryStore()
    const chain = new FakeChain()
    chain.add(5)
    await runUntilDone(store, chain)
    expect((await store.meta(0)).supply).toBeUndefined()
    let asked = 0
    Object.assign(chain, { supply: async () => (asked++, 927_964_808.5) })
    await backfill(store, chain, MINT)
    await backfill(store, chain, MINT)
    expect(asked).toBe(1)
    expect((await store.meta(0)).supply?.tokens).toBe(927_964_808.5)
    await store.setMeta({ supply: { tokens: 5, at: 0 } })
    Object.assign(chain, { supply: async () => Promise.reject(new Error('rpc.example answered 503')) })
    chain.add(1)
    const report = await backfill(store, chain, MINT)
    expect(report.caughtUp).toBe(true)
    expect((await store.meta(0)).supply?.tokens).toBe(5)
  })
})

describe('who launched the coin', () => {
  /** The coin's start, signed by its launcher, after a transaction that only names its address. */
  const launcher = newWallet()
  const start = async (chain: FakeChain): Promise<RawTransaction[]> => {
    const tx = (await chain.transaction(chain.sigs[0]))!
    const early = { ...tx, meta: { ...tx.meta!, postTokenBalances: [] }, transaction: { signatures: ['early'], message: { accountKeys: [newWallet()] } } }
    return [early, { ...tx, transaction: { signatures: tx.transaction.signatures, message: { accountKeys: [launcher, MINT], header: { numRequiredSignatures: 2 } } } }] as RawTransaction[]
  }

  it('looks it up when the history was imported before anybody noted it, and only once', async () => {
    const store = new MemoryStore()
    const chain = new FakeChain()
    chain.add(30)
    await runUntilDone(store, chain)
    // As an earlier version left it: everything imported, no launcher.
    await store.setMeta({ launchers: undefined })
    let asked = 0
    Object.assign(chain, { oldest: async () => (asked++, start(chain)) })
    await backfill(store, chain, MINT)
    await backfill(store, chain, MINT)
    expect((await store.meta(0)).launchers).toEqual([launcher])
    expect(asked).toBe(1)
  })

  it('goes on without it when the RPC fails or cannot list from the start', async () => {
    for (const oldest of [undefined, async () => Promise.reject(new Error('no such method')), async () => []]) {
      const store = new MemoryStore()
      const chain = new FakeChain()
      chain.add(5)
      await runUntilDone(store, chain)
      await store.setMeta({ launchers: undefined })
      Object.assign(chain, { oldest })
      chain.add(1)
      expect((await backfill(store, chain, MINT)).caughtUp).toBe(true)
      expect((await store.meta(0)).launchers?.length ?? 0).toBe(0)
    }
  })
})
