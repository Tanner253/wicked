import { describe, expect, it } from 'vitest'
import { PUBLIC_NODES } from '@/lib/hosts'
import { publicNode } from './public-node'

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe('publicNode', () => {
  it('asks one thing at a time, on another node after no answer, and for every transaction version', async () => {
    const asked: { url: string; body: { method: string; params: unknown[] } }[] = []
    let open = 0
    const node = publicNode(
      (async (url: string, init: RequestInit) => {
        expect(++open).toBe(1)
        asked.push({ url, body: JSON.parse(String(init.body)) })
        await Promise.resolve()
        open--
        if (asked.length === 1) return answer({ error: { message: 'slow down' } }, 429)
        if (asked.length === 2) return answer({ result: null })
        return answer({ result: asked.at(-1)!.body.method === 'getTransaction' ? { slot: 7 } : [] })
      }) as unknown as typeof fetch,
      async () => undefined,
    )
    const [tx, list] = await Promise.all([node.transaction('sig'), node.signatures('account')])
    expect(tx).toEqual({ slot: 7 })
    expect(list).toEqual([])
    expect(asked.map(a => a.url)).toEqual([PUBLIC_NODES[0], PUBLIC_NODES[1], PUBLIC_NODES[0], PUBLIC_NODES[0]])
    expect(asked[0].body.params[1]).toMatchObject({ maxSupportedTransactionVersion: 1 })
  })
  it('gives up in the end, and still answers the next question', async () => {
    let n = 0
    const node = publicNode((async () => (++n <= 5 ? Promise.reject(new Error('offline')) : answer({ result: [] }))) as unknown as typeof fetch, async () => undefined)
    await expect(node.transaction('sig')).rejects.toThrow('offline')
    expect(await node.signatures('account')).toEqual([])
  })
})
