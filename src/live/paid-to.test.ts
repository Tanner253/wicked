import { describe, expect, it, vi } from 'vitest'
import { Keypair } from '@solana/web3.js'
import { wickRules } from '@/engine/listing'
import { firstRoundStart } from './clock'
import type { StoredHolder } from './fold'
import { paidOf } from './paid-to'
import { buildSnapshot } from './snapshot'
import { MemoryStore, type RoundDoc } from './store'

const MIN = 60_000
const START = firstRoundStart(1_800_000_000_000, 15)
const NOW = START + 100 * MIN
const key = () => Keypair.generate().publicKey.toBase58()
const holder = (wallet: string, more: Partial<StoredHolder> = {}): StoredHolder => ({
  wallet, balance: 40_000, bought: 40_000, spent: 1, firstBuyAt: START, sold: false, movedOut: false, gotTransfer: false, lastWinRound: null, recent: [], buys: [], slot: 1, n: 1, ...more,
})
const round = (n: number, winners: [string, number][], status: RoundDoc['status'] = 'paid') =>
  ({
    round: n, endsAt: START + n * 15 * MIN, status, potBefore: 1, price: 1e-7, split: { payout: 1, burn: 0, platform: 0, winners: [], carry: 0 },
    winners: winners.map(([wallet, sol], i) => ({ wallet, place: i + 1, sol, tokens: 0, drawdownPct: -30 })), at: START + n * 15 * MIN, lockId: 'a', lockedAt: 0, attempts: 1, tx: { sig: `tx${n}` },
  }) as unknown as RoundDoc

async function setup() {
  const [top, second, never, team] = [key(), key(), key(), key()]
  const s = new MemoryStore()
  await s.meta(START)
  await s.setMeta({ potSol: 1, lastPrice: 0.00002, firstPrice: 0.00004 })
  await s.saveHolders([holder(top), holder(second, { sold: true }), holder(never), holder(team)])
  for (const [n, winners] of [[1, [[top, 0.2], [second, 0.1]]], [3, [[top, 0.3]]], [4, [[team, 9]]]] as [number, [string, number][]][]) {
    await s.insertRound(round(n, winners))
    await s.recordWins(winners.map(([wallet, sol]) => ({ wallet, sol })), n)
  }
  // One that never went through.
  await s.insertRound(round(5, [[top, 7]], 'failed'))
  const standing = await buildSnapshot(s, { mint: 'M', rules: wickRules(), now: NOW, payoutsOn: true, exclude: [team] })
  return { s, standing, top, second, never, team }
}

describe('what one wallet was paid', () => {
  it('adds up its payouts and ranks it among the wallets that were paid', async () => {
    const { s, standing, top, second } = await setup()
    const a = (await paidOf(s, standing, top))!
    expect(a).toMatchObject({ wallet: top, place: 1, wallets: 2, neverSold: true, now: NOW })
    expect(a.sol).toBeCloseTo(0.5)
    expect(a.rounds.map(r => [r.round, r.sol, r.sig])).toEqual([[3, 0.3, 'tx3'], [1, 0.2, 'tx1']])
    expect(a.rounds.reduce((t, r) => t + r.sol, 0)).toBeCloseTo(a.sol)
    expect(await paidOf(s, standing, second)).toMatchObject({ place: 2, wallets: 2, neverSold: false })
    expect(standing.snapshot.paidWallets).toBe(2)
  })

  it('looks at no rounds for a wallet that was never paid, an unknown one or the team’s', async () => {
    const { s, standing, never, team } = await setup()
    const look = vi.spyOn(s, 'roundsPaying')
    for (const w of [never, key(), team]) expect(await paidOf(s, standing, w)).toBeNull()
    expect(look).not.toHaveBeenCalled()
  })
})
