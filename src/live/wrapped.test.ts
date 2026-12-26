import { describe, expect, it, vi } from 'vitest'
import { Keypair } from '@solana/web3.js'
import { wickRules } from '@/engine/listing'
import { YEAR_END } from '@/lib/wrapped'
import { firstRoundStart } from './clock'
import type { StoredHolder } from './fold'
import type { LedgerEvent } from './parse'
import { buildSnapshot } from './snapshot'
import { MemoryStore, type RoundDoc } from './store'
import { wrappedOf } from './wrapped'

const MIN = 60_000
const HOUR = 60 * MIN
const START = firstRoundStart(Date.UTC(2026, 11, 22, 16), 15)
const NOW = START + 100 * HOUR
const key = () => Keypair.generate().publicKey.toBase58()
const holder = (wallet: string, more: Partial<StoredHolder> = {}): StoredHolder => ({
  wallet, balance: 40_000, bought: 40_000, spent: 1, firstBuyAt: START, sold: false, movedOut: false, gotTransfer: false, lastWinRound: null, recent: [], buys: [], slot: 1, n: 1, ...more,
})
const round = (n: number, winners: [string, number][], at = START + n * 15 * MIN) =>
  ({
    round: n, endsAt: at, status: 'paid', potBefore: 1, price: 1e-7, split: { payout: 1, burn: 0, platform: 0, winners: [], carry: 0 },
    winners: winners.map(([wallet, sol], i) => ({ wallet, place: i + 1, sol, tokens: 0, drawdownPct: -30 })), at, lockId: 'a', lockedAt: 0, attempts: 1, tx: { sig: `tx${n}` },
  }) as unknown as RoundDoc

let ix = 0
const trade = (wallet: string, kind: LedgerEvent['kind'], at: number, tokens: number, sol: number): LedgerEvent =>
  ({ id: `t${++ix}:0`, sig: `t${ix}`, slot: ix, ix: 0, at, wallet, kind, tokens, sol, venue: 'curve', pre: null, post: null })

async function setup(now = NOW) {
  const [top, twice, seller, sender, small, team] = [key(), key(), key(), key(), key(), key()]
  const s = new MemoryStore()
  await s.meta(START)
  await s.setMeta({ potSol: 1, lastPrice: 1e-7, firstPrice: 1e-7, volumeSol: 5 })
  await s.saveHolders([
    holder(top, { firstBuyAt: START + 30 * HOUR }),
    holder(twice, { firstBuyAt: START + 26 * HOUR }),
    holder(seller, { sold: true, balance: 0, firstBuyAt: START + HOUR }),
    holder(sender, { movedOut: true, balance: 0, firstBuyAt: START + 2 * HOUR }),
    holder(small, { balance: 10, bought: 10, firstBuyAt: START + 3 * HOUR }),
    holder(team),
  ])
  await s.insertEvents([
    trade(seller, 'buy', START + HOUR, 1_000_000, 0.1),
    trade(sender, 'buy', START + 2 * HOUR, 1_000_000, 0.1),
    trade(twice, 'buy', START + 26 * HOUR, 1_000_000, 0.2),
    trade(seller, 'sell', START + 27 * HOUR, 1_000_000, 0.2),
    trade(top, 'buy', START + 30 * HOUR, 1_000_000, 0.4),
    // A speck at a silly price is no top.
    trade(twice, 'buy', START + 31 * HOUR, 100, 0.001),
    trade(sender, 'out', START + 40 * HOUR, 1_000_000, 0),
    trade(twice, 'buy', START + 50 * HOUR, 1_000_000, 0.1),
  ])
  for (const [n, winners, at] of [[130, [[twice, 0.2], [seller, 0.1]]], [140, [[twice, 0.3]]], [141, [[twice, 0.1]]], [2000, [[twice, 9]], YEAR_END + HOUR]] as [number, [string, number][], number?][]) {
    await s.insertRound(round(n, winners, at))
    await s.recordWins(winners.map(([wallet, sol]) => ({ wallet, sol })), n)
  }
  const standing = await buildSnapshot(s, { mint: 'M', rules: wickRules(), now, payoutsOn: true, exclude: [team] })
  const of = (w: string | null) => wrappedOf(s, standing, 'WICK', w)
  return { s, of, top, twice, seller, sender, small, team }
}

describe('a year on $WICK', () => {
  it('is the coin’s own without a wallet, and nothing after New Year is in it', async () => {
    const { of } = await setup()
    const { coin, wallet } = (await of(null))!
    expect(wallet).toBeNull()
    expect(coin).toMatchObject({ ticker: 'WICK', since: START + HOUR, until: NOW, rounds: 400, holders: 3, neverSold: 2, paused: false, paid: { times: 3, wallets: 2, amounts: [0.3, 0.3, 0.1] } })
    expect(coin.paid.sol).toBeCloseTo(0.7)
    expect(coin.high?.price).toBeCloseTo(4e-7)
    expect(coin.line[0]).toEqual([0, 1e-7])
  })

  it('knows the wallet that bought the top', async () => {
    const { of, top } = await setup()
    expect((await of(top))!.wallet).toMatchObject({ kind: 'top', buys: 1, sells: 0, held: true, heldMs: 70 * HOUR, rounds: 280, top: { share: 1 }, drop: 75, place: 2, paid: null })
  })

  it('counts what one wallet bought, sat through and was paid, up to New Year', async () => {
    const { of, twice } = await setup()
    const w = (await of(twice))!.wallet!
    expect(w).toMatchObject({ kind: 'regular', buys: 3, sells: 0, held: true, top: { share: 0.5, at: START + 26 * HOUR }, place: 1, drop: 75, paid: { times: 3, amounts: [0.2, 0.3, 0.1] } })
    expect(w.paid!.sol).toBeCloseTo(0.6)
    expect(w.marks).toHaveLength(3)
  })

  it('stops the clock when a wallet sells or sends its bag away', async () => {
    const { of, seller, sender } = await setup()
    expect((await of(seller))!.wallet).toMatchObject({ kind: 'balloon', sells: 1, held: false, heldMs: 26 * HOUR, rounds: 104, place: null, paid: { times: 1 } })
    expect((await of(sender))!.wallet).toMatchObject({ kind: 'traveler', sells: 0, held: false, heldMs: 38 * HOUR })
  })

  it('calls a bag too small to be paid unsold, but gives it no place', async () => {
    const { of, small } = await setup()
    expect((await of(small))!.wallet).toMatchObject({ kind: 'dayone', held: true, place: null })
  })

  it('says why there is no year for anybody else, without looking up their trades', async () => {
    const { s, of, team } = await setup()
    const look = vi.spyOn(s, 'eventsOf')
    expect(await of(key())).toMatchObject({ wallet: null, none: 'never' })
    expect(await of(team)).toMatchObject({ wallet: null, none: 'team' })
    // A program's address is on no curve.
    expect(await of('4wTV1YmiEkRvAtNtsSGPtUrqRYQMe5SKy2uB4Jjaxnjf')).toMatchObject({ wallet: null, none: 'program' })
    expect(look).not.toHaveBeenCalled()
  })

  it('stands still after New Year', async () => {
    const { of, top } = await setup(YEAR_END + 50 * HOUR)
    const year = (await of(top))!
    expect(year.coin.until).toBe(YEAR_END)
    expect(year.wallet!.heldMs).toBe(YEAR_END - (START + 30 * HOUR))
  })
})
