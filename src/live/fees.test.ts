import { afterAll, describe, expect, it } from 'vitest'
import bs58 from 'bs58'
import { PUMP_AMM_PROGRAM, PUMP_PROGRAM } from '@/engine/pump/events'
import { MIN_GIFT, creditReleasedFees, giftTo, releasedTo } from './fees'
import type { RawTransaction } from './parse'
import type { LiveStore } from './store'
import { FakeRpc, newWallet, testStores } from './testing'

const START = 1_800_000_000_000
const NOW = START + 3_600_000
const PAYER = newWallet()
const COLLECT = '1416567bc61cdb84'
const DISTRIBUTE = 'a572670079cef751'

let n = 0
/** A transaction paid for by `signer` that moves `lamports` to the payout wallet. */
function release(o: { signer?: string; lamports: number; ix?: string; program?: string; inner?: boolean; at?: number; err?: unknown }): RawTransaction {
  const signer = o.signer ?? newWallet()
  const keys = signer === PAYER ? [PAYER, o.program ?? PUMP_PROGRAM] : [signer, PAYER, o.program ?? PUMP_PROGRAM]
  const ix = { programIdIndex: keys.length - 1, data: bs58.encode(Buffer.from(o.ix ?? COLLECT, 'hex')) }
  const at = keys.indexOf(PAYER)
  return {
    slot: 1_000 + ++n,
    blockTime: Math.floor((o.at ?? NOW - 300_000) / 1000),
    meta: { err: o.err ?? null, fee: 5_000, preBalances: keys.map(() => 1e9), postBalances: keys.map((_, i) => (i === at ? 1e9 + o.lamports : 1e9)), innerInstructions: o.inner ? [{ index: 0, instructions: [ix] }] : [] },
    transaction: { signatures: [`sig${n}`], message: { header: { numRequiredSignatures: 1 }, accountKeys: keys, instructions: o.inner ? [] : [ix] } },
  }
}

describe('releasedTo', () => {
  it('counts creator fees somebody else released, and nothing else', () => {
    expect(releasedTo(release({ lamports: 5e8 }), PAYER)).toBe(5e8)
    expect(releasedTo(release({ lamports: 5e8, ix: DISTRIBUTE, inner: true }), PAYER)).toBe(5e8)
    expect(releasedTo(release({ lamports: 5e8, ix: 'a039592ab58b2b42', program: PUMP_AMM_PROGRAM }), PAYER)).toBe(5e8)
    // Our own claim is counted where it is made.
    expect(releasedTo(release({ lamports: 5e8, signer: PAYER }), PAYER)).toBe(0)
    // A plain transfer, another program, a failed one, another wallet.
    expect(releasedTo(release({ lamports: 5e8, ix: '0200000000000000' }), PAYER)).toBe(0)
    expect(releasedTo(release({ lamports: 5e8, program: newWallet() }), PAYER)).toBe(0)
    expect(releasedTo(release({ lamports: 5e8, err: { x: 1 } }), PAYER)).toBe(0)
    expect(releasedTo(release({ lamports: 5e8 }), newWallet())).toBe(0)
  })
})

const SYSTEM = '11111111111111111111111111111111'
/** Plain SOL transfers to `to` in one transaction. */
function gift(o: { from?: string; signer?: string; lamports: number; to?: string; kind?: 2 | 3 | 11; inner?: boolean; err?: unknown; gained?: number }): RawTransaction {
  const from = o.from ?? newWallet()
  const signer = o.signer ?? from
  const to = o.to ?? PAYER
  const keys = [...new Set([signer, ...(o.kind === 11 ? [newWallet()] : []), ...(from === signer ? [] : [from]), to, SYSTEM])]
  const data = new Uint8Array(12)
  const view = new DataView(data.buffer)
  view.setUint32(0, o.kind ?? 2, true)
  view.setBigUint64(4, BigInt(o.lamports), true)
  const accounts = o.kind === 11 ? [keys.indexOf(from), 1, keys.indexOf(to)] : [keys.indexOf(from), keys.indexOf(to)]
  const ix = { programIdIndex: keys.indexOf(SYSTEM), accounts, data: bs58.encode(data) }
  return {
    slot: 1_000 + ++n,
    blockTime: Math.floor((NOW - 300_000) / 1000),
    meta: { err: o.err ?? null, fee: 5_000, preBalances: keys.map(() => 5e9), postBalances: keys.map(k => (k === to ? 5e9 + (o.gained ?? o.lamports) : 5e9)), innerInstructions: o.inner ? [{ index: 0, instructions: [ix] }] : [] },
    transaction: { signatures: [`gift${n}`], message: { header: { numRequiredSignatures: 1 }, accountKeys: keys, instructions: o.inner ? [] : [ix] } },
  }
}

describe('giftTo', () => {
  const [platform, launcher] = [newWallet(), newWallet()]
  const own = [PAYER, platform, launcher]
  it('counts SOL anybody sends to the pot', () => {
    expect(giftTo(gift({ lamports: 25e8 }), PAYER, own)).toBe(25e8)
    expect(giftTo(gift({ lamports: 1e8, inner: true }), PAYER, own)).toBe(1e8)
    expect(giftTo(gift({ lamports: 1e8, kind: 11 }), PAYER, own)).toBe(1e8)
    // Somebody else may pay for the transaction.
    expect(giftTo(gift({ lamports: 1e8, signer: newWallet() }), PAYER, own)).toBe(1e8)
    expect(giftTo(gift({ lamports: MIN_GIFT }), PAYER, own)).toBe(MIN_GIFT)
  })
  it('leaves out top-ups by the operator, dust, failures and everything that is not a transfer to the pot', () => {
    expect(giftTo(gift({ lamports: 1e9, from: platform }), PAYER, own)).toBe(0)
    expect(giftTo(gift({ lamports: 1e9, from: launcher, signer: newWallet() }), PAYER, own)).toBe(0)
    expect(giftTo(gift({ lamports: 1e9, signer: launcher, from: newWallet() }), PAYER, own)).toBe(0)
    expect(giftTo(gift({ lamports: 1e9, from: PAYER }), PAYER, own)).toBe(0)
    expect(giftTo(gift({ lamports: MIN_GIFT - 1 }), PAYER, own)).toBe(0)
    expect(giftTo(gift({ lamports: 1e9, err: { x: 1 } }), PAYER, own)).toBe(0)
    expect(giftTo(gift({ lamports: 1e9, to: newWallet() }), PAYER, own)).toBe(0)
    expect(giftTo(gift({ lamports: 1e9, kind: 3 }), PAYER, own)).toBe(0)
    // Released fees are fees, burn share and all.
    expect(giftTo(release({ lamports: 5e8 }), PAYER, own)).toBe(0)
  })
  it('never counts more than the wallet gained', () => {
    expect(giftTo(gift({ lamports: 1e9, gained: 4e8 }), PAYER, own)).toBe(4e8)
    expect(giftTo(gift({ lamports: 1e9, gained: -5 }), PAYER, own)).toBe(0)
  })
})

for (const { name, open, close } of await testStores()) {
  afterAll(close)
  describe(`gifts to the pot (${name})`, () => {
    it('are network fees where the wallet is another project’s: they never reach that pot, and its creator fees still do', async () => {
      const store = await open()
      await store.meta(START, 15)
      await store.applyMeta({ feeWalk: { cursor: null, before: null } }, {}, { feeCursor: '' })
      const rpc = new FakeRpc()
      rpc.add(gift({ lamports: 5e7 }), PAYER)
      rpc.add(release({ lamports: 1e9 }), PAYER)
      rpc.add(gift({ lamports: 5e7 }), PAYER)
      await creditReleasedFees(store, rpc, PAYER, START, NOW, { feeBurnPct: 0 }, { gifts: false })
      const meta = await store.meta(START, 15)
      expect(meta.potSol).toBeCloseTo(1, 9)
      expect(meta.giftsSol ?? 0).toBe(0)
    })

    it('go to the pot whole and once, beside fees that still give their burn share', async () => {
      const store = await open()
      await store.meta(START, 15)
      const rpc = new FakeRpc()
      const operator = newWallet()
      const run = () => creditReleasedFees(store, rpc, PAYER, START, NOW, { feeBurnPct: 15 }, { own: [operator] })
      // What came before the first look is not the pot's.
      rpc.add(gift({ lamports: 9e9 }), PAYER)
      await run()
      rpc.add(gift({ lamports: 2e9 }), PAYER)
      rpc.add(gift({ lamports: 7e9, from: operator }), PAYER)
      rpc.add(release({ lamports: 1e9 }), PAYER)
      const notes = (await Promise.all([run(), run(), run()])).flat()
      await run()
      const m = await store.meta(START)
      expect(m.giftsSol).toBeCloseTo(2, 9)
      expect(m.feesSol).toBeCloseTo(1, 9)
      expect(m.burnOwedSol).toBeCloseTo(0.15, 9)
      expect(m.potSol).toBeCloseTo(2.85, 9)
      expect(notes.filter(x => x === 'added 2 SOL given to the pot')).toHaveLength(1)
    })
  })
  describe(`creditReleasedFees (${name})`, () => {
    /** Every release counted so far. Whatever happens, 15% of it is set aside to burn and the rest is the pot's. */
    const counted = async (s: LiveStore) => {
      const m = await s.meta(START)
      expect(m.burnOwedSol).toBeCloseTo(m.feesSol * 0.15, 9)
      expect(m.potSol).toBeCloseTo(m.feesSol * 0.85, 9)
      return m.feesSol
    }
    const run = (s: LiveStore, rpc: FakeRpc, now = NOW, maxFetch?: number) => creditReleasedFees(s, rpc, PAYER, START, now, { feeBurnPct: 15 }, { maxFetch })
    async function setUp() {
      const store = await open()
      await store.meta(START, 15)
      const rpc = new FakeRpc()
      rpc.add(release({ lamports: 9e9 }), PAYER)
      // The first look only marks where to start.
      await run(store, rpc)
      expect(await counted(store)).toBe(0)
      return { store, rpc }
    }

    it('counts each release once, however often and by however many it is run', async () => {
      const { store, rpc } = await setUp()
      rpc.add(release({ lamports: 2e8 }), PAYER)
      rpc.add(release({ lamports: 7e8, signer: PAYER }), PAYER)
      rpc.add(release({ lamports: 3e8, ix: DISTRIBUTE }), PAYER)
      await Promise.all([run(store, rpc), run(store, rpc), run(store, rpc)])
      await run(store, rpc)
      expect(await counted(store)).toBeCloseTo(0.5, 9)
      rpc.add(release({ lamports: 1e8 }), PAYER)
      expect(await run(store, rpc)).toEqual([expect.stringContaining('0.1 SOL')])
      expect(await counted(store)).toBeCloseTo(0.6, 9)
    })

    it('counts from the start for a wallet that had never been used', async () => {
      const store = await open()
      await store.meta(START, 15)
      const rpc = new FakeRpc()
      await run(store, rpc)
      rpc.add(release({ lamports: 4e8 }), PAYER)
      await run(store, rpc)
      expect(await counted(store)).toBeCloseTo(0.4, 9)
    })

    it('waits in front of one it can’t read, and leaves the newest for next time', async () => {
      const { store, rpc } = await setUp()
      rpc.add(release({ lamports: 1e8 }), PAYER)
      const slow = rpc.add(release({ lamports: 2e8 }), PAYER)
      rpc.add(release({ lamports: 4e8 }), PAYER)
      rpc.add(release({ lamports: 8e8, at: NOW - 5_000 }), PAYER)
      rpc.hidden.add(slow)
      await run(store, rpc)
      // It goes back from the newest settled one.
      expect(await counted(store)).toBeCloseTo(0.4, 9)
      await run(store, rpc)
      expect(await counted(store)).toBeCloseTo(0.4, 9)
      rpc.hidden.clear()
      await run(store, rpc)
      expect(await counted(store)).toBeCloseTo(0.7, 9)
      await run(store, rpc, NOW + 120_000)
      expect(await counted(store)).toBeCloseTo(1.5, 9)
    })

    it('goes on past one the RPC has lost, and says so', async () => {
      const { store, rpc } = await setUp()
      rpc.add(release({ lamports: 1e8, at: NOW - 15 * 60_000 }), PAYER)
      rpc.hidden.add(rpc.add(release({ lamports: 2e8, at: NOW - 11 * 60_000 }), PAYER))
      rpc.add(release({ lamports: 4e8, at: NOW - 60_000 }), PAYER)
      expect(await run(store, rpc)).toEqual([expect.stringContaining('0.5 SOL'), expect.stringContaining("1 transaction(s)")])
      expect(await counted(store)).toBeCloseTo(0.5, 9)
    })

    it('counts nothing on a node that doesn’t know the last one counted', async () => {
      const { store } = await setUp()
      const other = new FakeRpc()
      other.add(release({ lamports: 9e9 }), PAYER)
      const { feeCursor, feeCursorSlot } = await store.meta(START)
      // Its list goes back past the cursor, to releases already counted or never the pot's.
      other.add({ ...release({ lamports: 9e9 }), slot: feeCursorSlot - 1 }, PAYER)
      expect(await run(store, other)).toEqual([expect.stringContaining('does not know')])
      expect([await counted(store), (await store.meta(START)).feeCursor]).toEqual([0, feeCursor])
    })

    it('works through a pile of spam a part at a time', async () => {
      const { store, rpc } = await setUp()
      for (let i = 0; i < 30; i++) rpc.add(release({ lamports: 1, ix: '0200000000000000' }), PAYER)
      rpc.add(release({ lamports: 5e8 }), PAYER)
      for (let i = 0; i < 3; i++) await run(store, rpc, NOW, 12)
      expect(await counted(store)).toBeCloseTo(0.5, 9)
      expect(new Set(rpc.fetched).size).toBe(rpc.fetched.length)
    })

    it('gets through a pile longer than it can list in one go, and counts what is under it', async () => {
      const { store, rpc } = await setUp()
      const cursor = (await store.meta(START)).feeCursor
      rpc.add(release({ lamports: 3e8 }), PAYER)
      for (let i = 0; i < 2_500; i++) rpc.add(release({ lamports: 1, ix: '0200000000000000' }), PAYER)
      rpc.add(release({ lamports: 4e8 }), PAYER)
      const seen: number[] = []
      for (let i = 0; i < 6; i++) {
        await run(store, rpc, NOW, 500)
        seen.push(await counted(store))
      }
      expect(seen[0]).toBeCloseTo(0.4, 9)
      expect(seen.at(-1)).toBeCloseTo(0.7, 9)
      expect(new Set(rpc.fetched).size).toBe(rpc.fetched.length)
      const m = await store.meta(START)
      expect(m).toMatchObject({ feeTop: null, feeBefore: null, feeWalkAt: 0 })
      expect(m.feeCursor).not.toBe(cursor)
      // And the next release after it.
      rpc.add(release({ lamports: 1e8 }), PAYER)
      await run(store, rpc)
      expect(await counted(store)).toBeCloseTo(0.8, 9)
    })

    it('skips failed transactions without spending its budget on them', async () => {
      const { store, rpc } = await setUp()
      rpc.add(release({ lamports: 6e8 }), PAYER)
      for (let i = 0; i < 1_200; i++) rpc.add(release({ lamports: 1, err: { x: 1 } }), PAYER)
      await run(store, rpc, NOW, 10)
      expect(await counted(store)).toBeCloseTo(0.6, 9)
    })
  })
}
