import { afterEach, describe, expect, it, vi } from 'vitest'
import { splitPot } from '@/engine/payout'
import { DEFAULT_RULES } from '@/engine/rules'
import { alertOn, deliver, type AlertConfig } from './alerts'
import { errorText, hideSecrets } from './errors'
import { findProblems, type HealthInput } from './health'
import { MemoryStore, type LiveMeta, type RoundDoc } from './store'

const MIN = 60_000
const START = 1_800_000_000_000
const NOW = START + 47 * MIN

async function input(meta: Partial<LiveMeta> = {}, extra: Partial<HealthInput> = {}): Promise<HealthInput> {
  const store = new MemoryStore()
  await store.meta(START, 15)
  const m = { lastTickAt: NOW - 20_000, historyDone: true, lastSettledRound: 3, walletSol: 2, potSol: 1, ...meta }
  await store.setMeta({ walletSpareSol: m.walletSol == null ? null : m.walletSol - m.potSol, ...m })
  await store.noteIngested(meta.ingestedUntil ?? NOW - 20_000)
  return { meta: await store.meta(START), rounds: [], rules: DEFAULT_RULES, now: NOW, payoutsEnabled: true, chainError: null, listingErrors: [], webhook: true, launcherKnown: false, reserveSol: 0.02, minBurnSol: 0.2, ...extra }
}
const ids = async (...args: Parameters<typeof input>) => findProblems(await input(...args)).map(p => p.id)
const tx = (sentAt: number) => ({ sig: 'SIG', raw: '', lastValidBlockHeight: 1, sentAt })
const round = (status: RoundDoc['status'], at: number): RoundDoc => ({
  round: 3, status, endsAt: at, at, lockId: 'a', lockedAt: 0, attempts: 1, potBefore: 1, price: 1, split: splitPot(1, 0), winners: [], tx: null, error: 'The RPC was down.',
})

describe('findProblems', () => {
  it('is quiet while everything runs', async () => {
    expect(await ids()).toEqual([])
  })

  it('notices a stopped ping, a stale ledger and a late round', async () => {
    expect(await ids({ lastTickAt: NOW - 6 * MIN })).toEqual(['tick'])
    expect(await ids({ lastTickAt: 0 })).toEqual(['tick'])
    expect(await ids({ ingestedUntil: NOW - 6 * MIN })).toEqual(['ledger'])
    // Round 3 ended 2 minutes ago: not late yet. A minute and a half later it is.
    expect(await ids({ lastSettledRound: 2 })).toEqual([])
    expect(await ids({ lastSettledRound: 2 }, { now: NOW + 90_000 })).toEqual(['late:3'])
  })

  it('notices when votes stop being counted, but not while a result waits for its round', async () => {
    const voteNext = { ballot: { winners: 5, split: 'top', roundMinutes: 60, minPot: 0 } as const, fromRound: 9, decidedAt: 1 }
    expect(await ids({ voteCountedAt: NOW - 100 * MIN })).toEqual([])
    expect(await ids({ voteCountedAt: NOW - 151 * MIN })).toEqual(['vote'])
    expect(await ids({ voteCountedAt: NOW - 151 * MIN, voteNext })).toEqual([])
  })

  it('names rounds that failed in the last hour, and forgets older ones', async () => {
    expect(await ids({}, { rounds: [round('failed', NOW - 10 * MIN), { ...round('missed', NOW - 20 * MIN), round: 2 }] })).toEqual(['failed:3', 'missed:2'])
    expect(await ids({}, { rounds: [round('failed', NOW - 61 * MIN)] })).toEqual([])
    expect(findProblems(await input({}, { rounds: [round('failed', NOW)] }))[0].text).toContain('The RPC was down.')
  })

  it('watches the payout wallet and the fees meant to fill the pot', async () => {
    expect(await ids({ walletSol: 0.01, potSol: 0 })).toEqual(['wallet-empty'])
    expect(await ids({ walletSol: 1.03 })).toEqual(['wallet-low'])
    // SOL the pot counts on has gone.
    const short = findProblems(await input({ walletSol: 0.6 }))
    expect(short).toEqual([expect.objectContaining({ id: 'wallet-short', urgent: true })])
    expect(short[0].text).toContain('0.4000 SOL less than it owes')
    expect(await ids({}, { webhook: false })).toEqual(['webhook'])
    expect(await ids({ feeShared: true })).toEqual(['exclude'])
    expect(await ids({ feeShared: true }, { launcherKnown: true })).toEqual([])
    expect(await ids({ feeWalkAt: NOW - 16 * MIN })).toEqual(['fees-behind'])
    expect(await ids({ feeWalkAt: NOW - 2 * MIN })).toEqual([])
    expect(await ids({ claimError: 'x', feeRouteProblem: 'y' })).toEqual(['claim'])
    expect(await ids({ feeRouteProblem: 'the payout wallet is not in the coin’s fee split' })).toEqual(['route'])
    expect(await ids({ claim: tx(NOW - 11 * MIN) })).toEqual(['claim-stuck:SIG'])
    expect(await ids({ claim: tx(NOW - 9 * MIN) })).toEqual([])
    expect(await ids({ burn: { ...tx(NOW - 11 * MIN), stage: 'buy', sol: 1, tokens: 0 } })).toEqual(['burn-stuck:SIG'])
    // A buyback that keeps failing shows once clearly more than its minimum is waiting, and only if it really fails.
    const failing = { lastTickNotes: ['burn: no route'] }
    expect(await ids({ burnOwedSol: 0.31, ...failing })).toEqual(['burn'])
    expect(await ids({ burnOwedSol: 0.29, ...failing })).toEqual([])
    expect(await ids({ burnOwedSol: 0.31 })).toEqual([])
  })

  it('reports wrong settings, and asks nothing of the wallet while payouts are off', async () => {
    expect(await ids({}, { chainError: 'PAYOUT_WALLET_PRIVATE_KEY is not set' })).toEqual(['chain'])
    expect(await ids({ walletSol: 0, lastSettledRound: 0, claimError: 'x' }, { payoutsEnabled: false, listingErrors: ['holdMinutes must be 15, 30 or 60.'] })).toEqual(['settings'])
    expect(await ids({ historyDone: false })).toEqual(['history'])
    expect(findProblems(await input({ historyDone: false, historyShort: true }))[0]).toMatchObject({ id: 'history-short', urgent: true })
    // Rounds had been settling: now more is coming in than the polls can fetch.
    expect(findProblems(await input({ historyDone: false }))[0]).toMatchObject({ id: 'history', urgent: true })
    expect(findProblems(await input({ historyDone: false, lastSettledRound: 0 }, { now: START + MIN }))[0]).toMatchObject({ id: 'history', urgent: false })
  })
})

describe('alertOn', () => {
  const config: AlertConfig = { webhookUrl: 'https://discord.com/api/webhooks/1/SECRET', telegramToken: null, telegramChat: null }
  const problem = { id: 'tick', urgent: true, text: 'The minute ping stopped.' }

  it('sends a problem once, again after six hours, and new ones as they come', async () => {
    const store = new MemoryStore()
    const sent: string[] = []
    const send = async (_: AlertConfig, text: string) => sent.push(text) > 0
    expect(await alertOn(store, config, [problem], '$WICK', NOW, send)).toEqual(['tick'])
    expect(await alertOn(store, config, [problem], '$WICK', NOW + MIN, send)).toEqual([])
    expect(await alertOn(store, config, [problem, { id: 'ledger', urgent: false, text: 'Late.' }], '$WICK', NOW + 2 * MIN, send)).toEqual(['ledger'])
    expect(await alertOn(store, config, [problem], '$WICK', NOW + 6 * 60 * MIN, send)).toEqual(['tick'])
    expect(sent[0]).toBe('Wicked $WICK\nURGENT: The minute ping stopped.')
  })

  it('tries again next time when nobody got it, and stays silent with no channel set', async () => {
    const store = new MemoryStore()
    expect(await alertOn(store, config, [problem], '', NOW, async () => false)).toEqual([])
    expect(await alertOn(store, config, [problem], '', NOW + MIN, async () => true)).toEqual(['tick'])
    expect(await alertOn(store, { webhookUrl: null, telegramToken: 'x', telegramChat: null }, [problem], '', NOW, async () => true)).toEqual([])
  })
})

describe('deliver', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('speaks each service’s format, and survives one of them failing', async () => {
    const posts: [string, Record<string, unknown>][] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      posts.push([url, JSON.parse(init.body as string)])
      if (url.includes('discord')) throw new Error('down')
      return new Response('ok')
    })
    expect(await deliver({ webhookUrl: 'https://discord.com/api/webhooks/1/x', telegramToken: 'T', telegramChat: '42' }, 'hi')).toBe(true)
    expect(await deliver({ webhookUrl: 'https://hooks.slack.com/services/x', telegramToken: null, telegramChat: null }, 'hi')).toBe(true)
    expect(await deliver({ webhookUrl: 'https://discord.com/api/webhooks/1/x', telegramToken: null, telegramChat: null }, 'hi')).toBe(false)
    expect(posts.map(([, body]) => body)).toEqual([{ content: 'hi' }, { chat_id: '42', text: 'hi', link_preview_options: { is_disabled: true } }, { text: 'hi' }, { content: 'hi' }])
  })
})

describe('errorText', () => {
  it('cuts every URL to its host, so an RPC key never leaves the server', () => {
    expect(errorText(new Error('fetch failed: https://mainnet.helius-rpc.com/?api-key=SECRET and "https://u:p@x.quiknode.pro/SECRET/"'))).toBe('fetch failed: https://mainnet.helius-rpc.com and "https://x.quiknode.pro"')
  })

  it('blanks out a configured secret however it is quoted, and leaves ordinary words alone', () => {
    hideSecrets(['0a1b2c3d-key', 'v2', null, undefined])
    expect(errorText(new Error('Failed to parse URL from mainnet.example.com/v2/?api-key=0a1b2c3d-key'))).toBe('Failed to parse URL from mainnet.example.com/v2/?api-key=[hidden]')
  })
})
