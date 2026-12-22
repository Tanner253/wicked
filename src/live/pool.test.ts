import { describe, expect, it } from 'vitest'
import type { RawTransaction } from './parse'
import { fetchEach } from './pool'

const rows = Array.from({ length: 50 }, (_, i) => ({ signature: `s${i}`, err: null, slot: i }))
const tx = (sig: string) => ({ sig }) as unknown as RawTransaction
const soon = () => new Promise(r => setTimeout(r, 1))

describe('fetchEach', () => {
  it('keeps what came before a refused row, and says to go on from that row', async () => {
    const got = await fetchEach(rows, async s => {
      await soon()
      if (s === 's20') throw new Error('answered 429')
      return tx(s)
    }, 8, Date.now() + 5_000)
    expect(got.tried).toBe(20)
    for (const r of rows.slice(0, 20)) expect(got.found.has(r.signature)).toBe(true)
  })

  it('throws when the very first row is refused, so the reason is not lost', async () => {
    await expect(fetchEach(rows, async () => { throw new Error('answered 429') }, 8, Date.now() + 5_000)).rejects.toThrow('429')
  })

  it('asks for nothing once the time is up', async () => {
    expect((await fetchEach(rows, async s => tx(s), 8, Date.now() - 1)).tried).toBe(0)
  })
})
