import { PUBLIC_NODES } from '@/lib/hosts'
import type { RawTransaction } from './parse'
import { PAGE, type ChainReader, type Listed } from './proof'

/** Between two questions, and after an unanswered one. A burst gets cut off. */
const PACE_MS = 130
const AGAIN_MS = 900
const TRIES = 5
const TIMEOUT_MS = 10_000

const pause = (ms: number) => new Promise(r => setTimeout(r, ms))

/** Asks one thing at a time, and again on the next node when one doesn't answer. */
export function publicNode(ask: typeof fetch = (...a) => fetch(...a), wait = pause): ChainReader {
  let turn: Promise<unknown> = Promise.resolve()
  const call = <T>(method: string, params: unknown[]): Promise<T> => {
    const run = async () => {
      let why = 'no answer'
      for (let i = 0; i < TRIES; i++) {
        await wait(i === 0 ? PACE_MS : AGAIN_MS * i)
        try {
          const res = await ask(PUBLIC_NODES[i % PUBLIC_NODES.length], {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
            signal: AbortSignal.timeout(TIMEOUT_MS),
            referrerPolicy: 'no-referrer',
          })
          const body = (await res.json()) as { result?: T; error?: { message?: string } }
          // Null is an answer too, but another node may know more.
          if (body.result != null) return body.result
          why = body.error?.message ?? `status ${res.status}`
        } catch (err) {
          why = err instanceof Error ? err.message : String(err)
        }
      }
      throw new Error(why)
    }
    const mine = turn.then(run)
    turn = mine.catch(() => undefined)
    return mine
  }
  return {
    // Most pump.fun trades are version 1 transactions, which a node only shows to those who say they can read them.
    transaction: signature => call<RawTransaction>('getTransaction', [signature, { encoding: 'json', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }]),
    signatures: account => call<Listed[]>('getSignaturesForAddress', [account, { limit: PAGE, commitment: 'confirmed' }]),
  }
}
