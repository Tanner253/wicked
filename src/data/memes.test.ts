import { readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { MEMES, MEME_PARTS, memeFileName, memeFull, memeSmall } from './memes'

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
    for (const m of ALL) expect(m.paid ?? false, m.slug).toBe(/\bpaid\b|check your wallet/i.test(m.alt))
  })
})
