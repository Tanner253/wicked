import { PublicKey } from '@solana/web3.js'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { recheck, type Receipt } from '@/engine/receipt'
import { DEFAULT_RULES } from '@/engine/rules'
import { auditAccounts } from './audit'
import { firstRoundStart } from './clock'
import { ingest } from './ingest'
import { officialPool, type RawTransaction } from './parse'
import { settleDue } from './settle'
import type { LiveStore } from './store'
import { accountOf, ammEvent, FakeChain, FakeRpc, fakeTx, newWallet, testStores } from './testing'

/**
 * Ways to look like a holder without being one, played out from transactions to
 * payout: trades on a pool of one's own, and transfers the coin's transaction
 * list doesn't show.
 */

const MIN = 60_000
const MINT = '4BBnPCMP5Jd76sUreNEEQVCRq1VtseX3YVKXfoJTpump'
const START = firstRoundStart(1_800_000_000_000, 15)
const PAY_AT = START + 15 * MIN + 30_000
/** What the coin trades at, SOL per token. */
const PRICE = 4e-7
const units = (tokens: number) => BigInt(Math.round(tokens * 1e6))

let slot = 1_000
function buy(at: number, who: string, tokens: number, price: number, pool = officialPool(MINT)): RawTransaction {
  const [base, sol] = [units(tokens), BigInt(Math.round(tokens * price * 1e9))]
  return fakeTx({
    mint: MINT, at, slot: ++slot,
    amm: [ammEvent({ pool, user: who, isBuy: true, sol, tokens: base, ts: at / 1000 })],
    balances: [{ owner: who, pre: 0n, post: base }, { owner: pool, pre: 10n ** 15n, post: 10n ** 15n - base }],
  })
}
/** One transaction that changes token accounts, given as [owner, before, after]. The same owner twice is two accounts of theirs. */
const move = (at: number, ...accounts: [string, number, number][]) =>
  fakeTx({ mint: MINT, at, slot: ++slot, balances: accounts.map(([owner, pre, post]) => ({ owner, pre: units(pre), post: units(post) })) })
const send = (at: number, from: string, to: string, tokens: number, held: [number, number]) =>
  fakeTx({ mint: MINT, at, slot: ++slot, balances: [{ owner: from, pre: units(held[0]), post: units(held[0] - tokens) }, { owner: to, pre: units(held[1]), post: units(held[1] + tokens) }] })

function suite(name: string, open: () => Promise<LiveStore>) {
  /** A coin that trades steadily at PRICE, with three holders who bought at twice that. */
  async function market(pot = 10) {
    const store = await open()
    await store.meta(START, 15)
    await store.setMeta({ potSol: pot, historyDone: true })
    await store.noteIngested(START + 1_000 * MIN)
    const holders = [newWallet(), newWallet(), newWallet()]
    const rpc = new FakeRpc()
    const chain = new FakeChain()
    chain.wallet = 20
    chain.slot = 100_000
    const bought = holders.map((w, i) => buy(START - 100 * MIN + i * 1_000, w, 2_500_000 - i, PRICE * 2))
    bought.forEach((tx, i) => rpc.add(tx, MINT, accountOf(holders[i])))
    await ingest(store, [...bought, ...Array.from({ length: 74 }, (_, i) => buy(START - 60 * MIN + i * MIN, newWallet(), 1_250_000, PRICE))], MINT, START)
    holders.forEach((w, i) => chain.balances.set(w, 2_500_000 - i))
    const settle = (at = PAY_AT) =>
      settleDue({ mint: MINT, store, chain, rpc, rules: DEFAULT_RULES, config: { payoutsEnabled: true, minPayoutSol: 0.01, platformWallet: null, burnEnabled: false, minBurnSol: 0.01, reserveSol: 0.02 }, now: () => at })
    const winners = async () => (await store.round(1))!.winners.map(w => w.wallet)
    const holder = async (w: string) => (await store.holders()).find(h => h.wallet === w)
    return { store, rpc, chain, holders, settle, winners, holder }
  }

  describe(`who really holds (${name})`, () => {
    it('pays the honest holders, checking each account once', async () => {
      const { store, rpc, holders, settle, winners } = await market()
      await settle()
      expect((await winners()).sort()).toEqual([...holders].sort())
      // Everything on their accounts was stored already.
      expect(rpc.fetched).toEqual([])
      expect((await store.auditMarks(holders.map(accountOf))).size).toBe(3)
    })

    it('gives nothing for a loss made on somebody’s own pool', async () => {
      const { store, holders, settle, winners, chain, rpc } = await market()
      const cheat = newWallet()
      const fake = buy(START - 30 * MIN, cheat, 1_000_000, 1e-4, 'AVpfFQv1EStr6JgvLeaVHXFzmX3NjJHmFzcxgFjzcUxb')
      rpc.add(fake, MINT, accountOf(cheat))
      await ingest(store, [fake], MINT, START)
      chain.balances.set(cheat, 1_000_000)
      await settle()
      expect((await winners()).sort()).toEqual([...holders].sort())
      expect((await store.round(1))!.price).toBeCloseTo(PRICE, 12)
    })

    it('keeps a holder in line when somebody sends a speck to a second account of theirs', async () => {
      const { store, rpc, holders, settle, winners } = await market()
      const spammer = newWallet()
      // What the transaction shows of the holder is only the new account, which held nothing.
      const speck = fakeTx({ mint: MINT, at: START + 14 * MIN, slot: ++slot, balances: [{ owner: spammer, pre: 5n, post: 4n }, { owner: holders[0], pre: 0n, post: 1n }] })
      rpc.add(speck, MINT)
      await ingest(store, [speck], MINT, START)
      await settle()
      expect(await winners()).toContain(holders[0])
    })

    it('rules out a wallet that sent its bag away and brought it back, though the coin’s list shows neither', async () => {
      const { store, rpc, holders, settle, winners, holder } = await market()
      const [cheat, friend] = [holders[0], newWallet()]
      rpc.add(send(START - 20 * MIN, cheat, friend, 2_500_000, [2_500_000, 0]), accountOf(cheat), accountOf(friend))
      rpc.add(send(START + 14 * MIN, friend, cheat, 2_500_000, [2_500_000, 0]), accountOf(friend), accountOf(cheat))
      // Its balance is right back where the ledger expects it.
      expect(await holder(cheat)).toMatchObject({ balance: 2_500_000, movedOut: false })
      await settle()
      expect((await winners()).sort()).toEqual(holders.slice(1).sort())
      expect(await holder(cheat)).toMatchObject({ balance: 2_500_000, movedOut: true })
      const round = (await store.round(1))!
      const receipt = JSON.parse((await store.receipt(1, round.receipt!))!) as Receipt
      expect(recheck(receipt).filter(c => !c.ok)).toEqual([])
    })

    it('marks out a wallet that holds less than its ledger, even when nothing says where the tokens went', async () => {
      const { holders, chain, settle, winners, holder } = await market()
      chain.balances.set(holders[1], 100)
      await settle()
      expect(await winners()).not.toContain(holders[1])
      expect(await holder(holders[1])).toMatchObject({ balance: 100, movedOut: true })
    })

    it('rules out a wallet whose bag came back just before its balance was read', async () => {
      const { store, rpc, chain, holders, settle, winners, holder } = await market()
      const [cheat, friend] = [holders[0], newWallet()]
      // Out through a second account of its own, which it then gave away: none of that is on the first account's list.
      rpc.add(move(START - 80 * MIN, [cheat, 2_500_000, 0], [cheat, 0, 2_500_000]), 'second')
      rpc.add(move(START - 79 * MIN, [friend, 0, 2_500_000], [cheat, 2_500_000, 0]), 'second')
      rpc.add(send(START + 15 * MIN + 21_000, friend, cheat, 2_500_000, [2_500_000, 0]), accountOf(cheat))
      chain.slot = slot
      await settle()
      expect((await winners()).sort()).toEqual(holders.slice(1).sort())
      expect(await holder(cheat)).toMatchObject({ movedOut: true })
      expect(await store.round(1)).toMatchObject({ status: 'paid' })
    })

    it('rules out a wallet that got its bag back through a third account and merged it', async () => {
      const { rpc, chain, holders, settle, winners, holder } = await market()
      const cheat = holders[0]
      // Its first account: emptied into a second one (given away), refilled from a third (since closed). Every balance adds up.
      rpc.add(move(START - 80 * MIN, [cheat, 2_500_000, 0], [cheat, 0, 2_500_000]), accountOf(cheat), 'second')
      rpc.add(move(START + 10 * MIN, [cheat, 2_500_000, 0], [cheat, 0, 2_500_000]), accountOf(cheat), 'third')
      chain.slot = slot
      await settle()
      expect((await winners()).sort()).toEqual(holders.slice(1).sort())
      expect(await holder(cheat)).toMatchObject({ balance: 2_500_000, movedOut: true })
    })

    it('lets a holder tidy up a speck somebody sent to a second account, but not move a bag that way', async () => {
      const { store, rpc, chain, holders, settle, winners, holder } = await market()
      const tidy = (who: string, n: number, tokens: number) => {
        for (let i = 0; i < n; i++) {
          rpc.add(fakeTx({ mint: MINT, at: START + MIN + i * 1_000, slot: ++slot, balances: [{ owner: who, pre: units(tokens), post: 0n }, { owner: who, pre: units(2_500_000 - tokens), post: units(2_500_000) }] }), accountOf(who))
        }
      }
      tidy(holders[0], 1, 0.000001)
      tidy(holders[1], 6, 400)
      tidy(holders[2], 7, 400)
      chain.slot = slot
      await settle()
      // 0.1% of the 2,500,000 it bought is 2,500, over its whole life.
      expect((await winners()).sort()).toEqual([holders[0], holders[1]].sort())
      expect(await holder(holders[2])).toMatchObject({ movedOut: true })
      expect((await store.holders()).filter(h => h.movedOut)).toHaveLength(1)
    })

    it('never pays an address a program controls, however its buys were stored', async () => {
      const { store, rpc, chain, holders, settle, winners } = await market()
      const vault = PublicKey.findProgramAddressSync([Buffer.from('vault')], new PublicKey('SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf'))[0].toBase58()
      const bought = buy(START - 90 * MIN, vault, 2_500_000, PRICE * 3)
      rpc.add(bought, MINT, accountOf(vault))
      await ingest(store, [bought], MINT, START)
      chain.balances.set(vault, 2_500_000)
      await settle()
      expect((await winners()).sort()).toEqual([...holders].sort())
      // Its buys still get their price caps.
      expect((await store.eventsOf([vault])).every(e => e.cap != null)).toBe(true)
      expect((await store.holders()).some(h => h.wallet === vault)).toBe(false)
    })
  })

  describe(`burying the leaders in transactions (${name})`, () => {
    /** The market with a fourth holder next in line, who gains if one of the first three is skipped. */
    async function contested() {
      const m = await market()
      const next = newWallet()
      const bought = buy(START - 80 * MIN, next, 1_000_000, PRICE * 1.5)
      m.rpc.add(bought, MINT, accountOf(next))
      await ingest(m.store, [bought], MINT, START)
      m.chain.balances.set(next, 1_000_000)
      const first = (await m.store.holders()).filter(h => m.holders.includes(h.wallet))
      expect(first).toHaveLength(3)
      return { ...m, next }
    }
    /** Somebody else's cheap transaction that only names these accounts. */
    const mention = (rpc: FakeRpc, at: number, wallets: string[]) => rpc.add(fakeTx({ mint: MINT, at, slot: ++slot, balances: [] }), ...wallets.map(accountOf))

    it('reads hundreds of them in one go, and pays the same winners', async () => {
      const { rpc, holders, settle, winners } = await contested()
      for (let i = 0; i < 401; i++) mention(rpc, START + 15 * MIN - 40_000 + i * 90, holders)
      await settle()
      expect((await winners()).sort()).toEqual([...holders].sort())
    })

    it('holds the round back while there are more, without using up a try or paying the next in line', async () => {
      const { store, rpc, chain, holders, settle, winners } = await contested()
      const unread = mention(rpc, START + 15 * MIN - 5_000, [holders[1]])
      rpc.hidden.add(unread)
      const reads = vi.spyOn(chain, 'tokenBalances')
      for (let i = 0; i < 6; i++) expect(await settle(PAY_AT + i * 10_000)).toMatchObject({ retry: true })
      expect(await store.round(1)).toMatchObject({ status: 'settling', attempts: 0, tx: null })
      expect(chain.sends).toEqual([])
      // Balances were read once, so what is sent to the account from now on can't make it take longer.
      expect(reads).toHaveBeenCalledTimes(1)
      const read = (await store.round(1))!.held![holders[1]].slot
      slot = Math.max(slot, read)
      for (let i = 0; i < 50; i++) rpc.hidden.add(mention(rpc, PAY_AT + 60_000, holders))
      rpc.hidden.delete(unread)
      await settle(PAY_AT + 70_000)
      expect((await winners()).sort()).toEqual([...holders].sort())
      slot = 1_000
    })

    it('takes no notice of what is sent after the balances are read', async () => {
      const { rpc, chain, holders, settle, winners } = await contested()
      const last = mention(rpc, START + 15 * MIN - 5_000, holders)
      chain.slot = slot
      rpc.hidden.add(last)
      expect(await settle()).toMatchObject({ retry: true })
      for (let i = 0; i < 6_500; i++) mention(rpc, PAY_AT + 1_000, holders)
      rpc.hidden.clear()
      rpc.fetched.length = 0
      await settle(PAY_AT + 20_000)
      expect((await winners()).sort()).toEqual([...holders].sort())
      expect(rpc.fetched).toEqual([last])
    })

    it('keeps trying while the RPC fails, for as long as a round may take', async () => {
      const { store, rpc, holders, settle, winners } = await contested()
      mention(rpc, START + 15 * MIN - 5_000, holders)
      const lists = vi.spyOn(rpc, 'signatures').mockRejectedValue(new Error('429'))
      for (let i = 0; i < 8; i++) expect(await settle(PAY_AT + i * 20_000)).toMatchObject({ retry: true })
      expect(await store.round(1)).toMatchObject({ status: 'settling', attempts: 0 })
      lists.mockRestore()
      const fetches = vi.spyOn(rpc, 'transaction').mockRejectedValue(new Error('503'))
      for (let i = 8; i < 12; i++) expect(await settle(PAY_AT + i * 20_000)).toMatchObject({ retry: true })
      fetches.mockRestore()
      await settle(PAY_AT + 5 * MIN)
      expect((await winners()).sort()).toEqual([...holders].sort())
    })

    it('gets through hundreds of accounts opened in a leader’s name, a few at a time, each once', async () => {
      const { rpc, chain, holders, settle, winners } = await contested()
      const extra = Array.from({ length: 300 }, () => newWallet())
      for (const a of extra) rpc.add(fakeTx({ mint: MINT, at: START, slot: ++slot, balances: [] }), a)
      chain.accounts.set(holders[0], [accountOf(holders[0]), ...extra])
      chain.slot = slot
      const real = rpc.signatures.bind(rpc)
      let [open, most, calls] = [0, 0, 0]
      let down = true
      vi.spyOn(rpc, 'signatures').mockImplementation(async (address, o) => {
        most = Math.max(most, ++open)
        calls++
        await new Promise(r => setTimeout(r, 1))
        open--
        // It stops answering partway through the first go.
        if (down && calls > 200) throw new Error('429')
        return real(address, o)
      })
      expect(await settle()).toMatchObject({ retry: true })
      down = false
      await settle(PAY_AT + 5_000)
      expect((await winners()).sort()).toEqual([...holders].sort())
      expect(most).toBeLessThanOrEqual(8)
      // Those already done weren't listed again.
      expect(calls).toBeLessThan(303 + 130)
    })

    it('in the end keeps the place and leaves its share in the pot: nobody moves up', async () => {
      const { store, rpc, holders, settle, winners, holder, next } = await contested()
      const plain = await contested()
      await plain.settle()
      const [first, second, third] = (await plain.store.round(1))!.winners
      const order = holders
      const target = order[plain.holders.indexOf(first.wallet)]
      const unread = mention(rpc, START + 15 * MIN - 5_000, [target])
      rpc.hidden.add(unread)
      expect(await settle(PAY_AT + 5 * MIN)).toMatchObject({ retry: true })
      await settle(PAY_AT + 6 * MIN)
      const round = (await store.round(1))!
      expect(round.status).toBe('paid')
      expect(await winners()).not.toContain(target)
      expect(await winners()).not.toContain(next)
      expect(round.winners.map(w => [w.place, w.sol])).toEqual([[2, expect.closeTo(second.sol, 9)], [3, expect.closeTo(third.sol, 9)]])
      expect((await store.meta(START)).potSol).toBeCloseTo(10 - (second.sol + third.sol) * (1 / 0.8) , 0)
      expect(await holder(target)).toMatchObject({ movedOut: false })
      const receipt = JSON.parse((await store.receipt(1, round.receipt!))!) as Receipt
      expect(receipt.dropped).toEqual([{ wallet: target, why: 'unchecked' }])
      expect(recheck(receipt).filter(c => !c.ok)).toEqual([])
      expect(recheck(receipt).find(c => c.id === 'winners')!.detail).toBe('2 winners from the front of the line, 1 place kept back')
      // Moving everybody up instead, or paying the place anyway, would not check out.
      const moved = { ...receipt, winners: [...receipt.winners, { wallet: next, sol: third.sol }] }
      expect(recheck(moved).some(c => !c.ok)).toBe(true)
      // Next round it is paid as usual.
      rpc.hidden.clear()
      await settle(START + 30 * MIN + 30_000)
      expect((await store.round(2))!.winners.map(w => w.wallet)).toContain(target)
    })

    it('holds only the place of a leader whose balance can’t be read, or is only shown as it was before its last trade', async () => {
      for (const answer of [undefined, { amount: 1, accounts: [], slot: 0 }]) {
        const { store, chain, holders, settle, winners } = await contested()
        const real = chain.tokenBalances.bind(chain)
        vi.spyOn(chain, 'tokenBalances').mockImplementation(async wallets => {
          const read = await real(wallets)
          read.delete(holders[0])
          if (answer && wallets.includes(holders[0])) read.set(holders[0], answer)
          return read
        })
        expect(await settle()).toMatchObject({ retry: true })
        expect(await settle(PAY_AT + 5 * MIN)).toMatchObject({ retry: true })
        await settle(PAY_AT + 6 * MIN)
        expect((await store.round(1))!).toMatchObject({ status: 'paid', winners: [{ place: 2 }, { place: 3 }] })
        expect((await winners()).sort()).toEqual(holders.slice(1).sort())
      }
    })

    it('still checks the others when one leader’s balance takes longer to answer than the whole check may', async () => {
      const { store, chain, holders, settle } = await contested()
      const [real, now] = [chain.tokenBalances.bind(chain), Date.now]
      let late = 0
      const clock = vi.spyOn(Date, 'now').mockImplementation(() => now() + late)
      vi.spyOn(chain, 'tokenBalances').mockImplementation(async wallets => {
        const read = await real(wallets)
        if (read.delete(holders[0])) late += 13_000
        return read
      })
      expect(await settle()).toMatchObject({ retry: true })
      await settle(PAY_AT + 6 * MIN)
      clock.mockRestore()
      expect((await store.round(1))!).toMatchObject({ status: 'paid', winners: [{ place: 2 }, { place: 3 }] })
    })

    it('says why when none of the first could be checked, and keeps the whole pot', async () => {
      const { store, rpc, holders, settle } = await contested()
      rpc.hidden.add(mention(rpc, START + 15 * MIN - 5_000, holders))
      await settle()
      await settle(PAY_AT + 6 * MIN)
      const round = (await store.round(1))!
      expect(round).toMatchObject({ status: 'failed', winners: [], error: expect.stringContaining('could not be checked in time') })
      expect((await store.meta(START)).potSol).toBe(10)
      const receipt = JSON.parse((await store.receipt(1, round.receipt!))!) as Receipt
      expect(recheck(receipt).filter(c => !c.ok)).toEqual([])
    })

    it('waits only a minute for an old transaction the RPC has lost', async () => {
      const { store, rpc, holders, settle, winners } = await contested()
      rpc.hidden.add(mention(rpc, START - 30 * MIN, [holders[0]]))
      expect(await settle()).toMatchObject({ retry: true })
      await settle(PAY_AT + 60_000)
      expect((await winners()).sort()).toEqual(holders.slice(1).sort())
      expect((await store.round(1))!.status).toBe('paid')
    })
  })

  describe(`auditAccounts (${name})`, () => {
    it('spends its budget on the shortest lists first, and goes on where it stopped', async () => {
      const store = await open()
      await store.meta(START, 15)
      const rpc = new FakeRpc()
      const [spammed, quiet] = [newWallet(), newWallet()]
      for (let i = 0; i < 30; i++) rpc.add(send(START + i * 1_000, newWallet(), spammed, 0.000001, [1, i * 0.000001]), accountOf(spammed))
      rpc.add(send(START, newWallet(), quiet, 1, [1, 0]), accountOf(quiet))
      const targets = [spammed, quiet].map(wallet => ({ wallet, accounts: [accountOf(wallet)], amount: 1, slot }))
      const run = (maxFetch: number) => auditAccounts(store, rpc, MINT, targets, { now: PAY_AT, roundMinutes: 15, maxFetch, stopAt: Date.now() + 5_000 })
      expect([...(await run(20)).complete]).toEqual([quiet])
      expect((await run(20)).complete).toEqual(new Set([spammed, quiet]))
      expect(new Set(rpc.fetched).size).toBe(31)
      expect(rpc.fetched).toHaveLength(31)
      expect((await store.holders()).find(h => h.wallet === spammed)!.balance).toBeCloseTo(0.00003, 9)
    })

    it('works through a pile of junk once, however it arrives', async () => {
      const store = await open()
      await store.meta(START, 15)
      const rpc = new FakeRpc()
      const w = newWallet()
      const junk = (n: number, at: number) => { for (let i = 0; i < n; i++) rpc.add(fakeTx({ mint: MINT, at, slot: ++slot, balances: [], err: { x: 1 } }), accountOf(w)) }
      const lists = vi.spyOn(rpc, 'signatures')
      /** Time for `pages` pages a try. */
      const run = async (now: number, pages: number) => {
        const [clock, from] = [vi.spyOn(Date, 'now'), Date.now()]
        lists.mockClear()
        clock.mockImplementation(() => from + lists.mock.calls.length * 100)
        try {
          const target = { wallet: w, accounts: [accountOf(w)], amount: 1, slot }
          return (await auditAccounts(store, rpc, MINT, [target], { now, roundMinutes: 15, maxFetch: 50, stopAt: from + (pages * 100) / 0.6 })).complete.size === 1
        } finally {
          clock.mockRestore()
        }
      }
      rpc.add(send(START, newWallet(), w, 1, [1, 0]), accountOf(w))
      junk(7_500, START + MIN)
      expect(await run(PAY_AT, 3)).toBe(false)
      expect(await run(PAY_AT, 3)).toBe(false)
      // A second wave, while the first isn't done.
      junk(4_500, PAY_AT + MIN)
      expect(await run(PAY_AT + 3 * MIN, 3)).toBe(false)
      const done: boolean[] = []
      for (let i = 0; i < 5; i++) done.push(await run(PAY_AT + 3 * MIN, 3))
      expect(done).toContain(true)
      expect(rpc.fetched).toHaveLength(1)
      expect((await store.auditMarks([accountOf(w)])).get(accountOf(w))!.gaps).toEqual([])
    })

    it('never calls an account checked while one of its transactions is not in the ledger', async () => {
      // A small random generator, so a failure can be run again.
      let seed = 7
      const random = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n
      for (let game = 0; game < 6; game++) {
        const store = await open()
        await store.meta(START, 15)
        const rpc = new FakeRpc()
        const w = newWallet()
        const all: { sig: string; slot: number }[] = []
        let now = PAY_AT
        let completed = 0
        for (let turn = 0; turn < 25; turn++) {
          now += random(90) * 1_000
          for (let i = random(3) * random(400); i > 0; i--) {
            const err = random(10) < 8 ? { x: 1 } : null
            const sig = rpc.add(fakeTx({ mint: MINT, at: now, slot: (slot += random(2)), balances: [], err }), accountOf(w))
            if (!err) all.push({ sig, slot })
            if (!err && random(100) === 0) rpc.hidden.add(sig)
          }
          if (random(3) === 0) rpc.hidden.clear()
          const target = { wallet: w, accounts: [accountOf(w)], amount: 1, slot: slot - random(5) }
          const { complete } = await auditAccounts(store, rpc, MINT, [target], { now, roundMinutes: 15, maxFetch: 20 + random(150), stopAt: Date.now() + 5_000 })
          if (complete.size === 0) continue
          completed++
          const due = all.filter(x => x.slot <= target.slot).map(x => x.sig)
          expect((await store.knownSignatures(due)).size).toBe(due.length)
        }
        expect(completed).toBeGreaterThan(0)
      }
    })

    it('fetches nothing twice, and still finds a transaction the node listed late', async () => {
      const store = await open()
      await store.meta(START, 15)
      const rpc = new FakeRpc()
      const w = newWallet()
      const at = (ms: number, tokens: number) => send(PAY_AT + ms, newWallet(), w, tokens, [10, 0])
      const run = (now: number) => auditAccounts(store, rpc, MINT, [{ wallet: w, accounts: [accountOf(w)], amount: 100, slot }], { now, roundMinutes: 15, maxFetch: 50, stopAt: Date.now() + 5_000 })
      rpc.add(at(-120_000, 1), accountOf(w))
      rpc.unlisted.add(rpc.add(at(-10_000, 2), accountOf(w)))
      rpc.add(at(-5_000, 3), accountOf(w))
      expect((await run(PAY_AT)).events).toBe(2 * 2)
      // It ran before one already seen, and only shows up now.
      rpc.unlisted.clear()
      slot++
      expect((await run(PAY_AT + 10_000)).events).toBe(2)
      expect(rpc.fetched).toHaveLength(3)
    })
  })
}

for (const { name, open, close } of await testStores()) {
  suite(name, open)
  afterAll(close)
}
