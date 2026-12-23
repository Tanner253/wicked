import { readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MEMES, MEME_PARTS, memeFileName, memeFull, memeSmall, memesToShow } from './memes'

const PUBLIC = fileURLToPath(new URL('../../public', import.meta.url))
const ALL = [...MEMES, ...MEME_PARTS]
const kb = (path: string) => statSync(`${PUBLIC}${path}`).size / 1024

describe('meme gallery', () => {
  it('has a full picture and a light preview for every meme', () => {
    for (const m of ALL) {
      expect(kb(memeFull(m)), m.slug).toBeGreaterThan(1)
      expect(kb(memeSmall(m)), m.slug).toBeLessThan(100)
      expect(kb(memeFull(m)), m.slug).toBeLessThan(800)
    }
  })

  it('lists every picture in the folder once', () => {
    const listed = ALL.flatMap(m => [memeFull(m), memeSmall(m)].map(p => p.replace('/memes/', '')))
    expect(new Set(listed).size).toBe(listed.length)
    expect(readdirSync(`${PUBLIC}/memes`).sort()).toEqual([...listed].sort())
    expect(new Set(ALL.map(memeFileName)).size).toBe(ALL.length)
  })

  it('names saved files after what they are, also for copies sent to the browser', () => {
    expect(memeFileName(structuredClone(MEMES.find(m => m.slug === 'mona-lisa')!))).toBe('got-wicked-mona-lisa.jpg')
    for (const m of ALL) expect(memeFull(m)).toBe(`/memes/${memeFileName(m)}`)
    expect(MEME_PARTS.map(m => memeFileName(structuredClone(m)))).toEqual(['wicked-candle-moustache.png', 'wicked-logo.png'])
  })

  it('marks every meme that says holders get paid', () => {
    for (const m of ALL) expect(m.paid ?? false, m.slug).toBe(/\b(paid|pays)\b|check your wallet/i.test(m.alt))
  })

  describe('shows the memes about getting paid', () => {
    const COIN = '81LiD2GCMd8EeBP4EpYhqfmTaMrBqBakhoA3vzffpump'
    const paidShown = async (vars: Record<string, string>) => {
      vi.resetModules()
      for (const [k, v] of Object.entries({ NEXT_PUBLIC_TOKEN_MINT: '', NEXT_PUBLIC_PRACTICE_MINT: '', PAYOUTS_ENABLED: '', ...vars })) vi.stubEnv(k, v)
      const shown = memesToShow((await import('@/live/config')).liveConfig())
      expect(shown.filter(m => !m.paid)).toEqual(MEMES.filter(m => !m.paid))
      return shown.filter(m => m.paid).length
    }
    afterEach(() => void vi.unstubAllEnvs())

    it('once our own coin really pays', async () => {
      expect(await paidShown({ NEXT_PUBLIC_TOKEN_MINT: COIN, PAYOUTS_ENABLED: 'true' })).toBe(MEMES.filter(m => m.paid).length)
    })

    it('never in the demo, before payouts are on, or in a practice run', async () => {
      expect(await paidShown({})).toBe(0)
      expect(await paidShown({ NEXT_PUBLIC_TOKEN_MINT: COIN })).toBe(0)
      expect(await paidShown({ NEXT_PUBLIC_PRACTICE_MINT: COIN, NEXT_PUBLIC_PRACTICE_TICKER: 'OTHER' })).toBe(0)
      expect(await paidShown({ NEXT_PUBLIC_PRACTICE_MINT: COIN, PAYOUTS_ENABLED: 'true' })).toBe(0)
    })
  })
})
