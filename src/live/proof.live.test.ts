import { describe, expect, it } from 'vitest'
import { fingerprint, type Receipt } from '@/engine/receipt'
import { proveOnChain, type Proof } from './proof'
import { publicNode } from './public-node'

/** Real rounds of the live site, checked through a real public node. Only when asked for: PROOF_ROUNDS="13 14". */
const rounds = (process.env.PROOF_ROUNDS ?? '').split(' ').filter(Boolean)

describe.skipIf(rounds.length === 0)('real rounds', () => {
  it.each(rounds)('round %s is what Solana shows', async round => {
    const site = 'https://gotwicked.fun'
    const text = await (await fetch(`${site}/t/wick/payouts/${round}/receipt`)).text()
    const state = (await (await fetch(`${site}/api/live/state`)).json()) as { results: { round: number; sig: string }[] }
    const sig = state.results.find(r => r.round === Number(round))!.sig
    const proofs: Proof[] = []
    const t = Date.now()
    await proveOnChain({ receipt: JSON.parse(text) as Receipt, sha: await fingerprint(text), sig, payer: 'BAvUrFA7Yv51TYhroyrfUkATq4QrPYTr7ukAaUs2Frnv', chain: publicNode(), onProof: p => proofs.push(p) })
    console.log(`round ${round}: ${Date.now() - t} ms\n${proofs.map(p => `  ${p.ok} ${p.wallet?.slice(0, 4) ?? p.id} | ${p.what} | ${p.detail}`).join('\n')}`)
    expect(proofs.filter(p => p.ok === false)).toEqual([])
  }, 60_000)
})
