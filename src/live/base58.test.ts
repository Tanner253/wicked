import { randomBytes } from 'node:crypto'
import bs58 from 'bs58'
import { expect, it } from 'vitest'
import { firstBytes } from './base58'

it('reads the same first bytes as the library, whatever the length and however many zeros lead', () => {
  for (const length of [0, 1, 8, 9, 10, 72, 73, 74, 75, 100, 101, 500, 1_500]) {
    for (const zeros of [0, 1, 5, length]) {
      const data = Buffer.concat([Buffer.alloc(Math.min(zeros, length)), randomBytes(Math.max(0, length - zeros))])
      expect(firstBytes(bs58.encode(data), 9).toString('hex')).toBe(data.subarray(0, 9).toString('hex'))
    }
  }
  expect(() => firstBytes('0'.repeat(200), 9)).toThrow()
})

it('isn’t held up by a transaction full of junk', () => {
  // Sixty calls of ten kilobytes. The library takes over twenty seconds for them.
  const digits = 'z'.repeat(13_980)
  const from = performance.now()
  for (let i = 0; i < 60; i++) firstBytes(digits, 9)
  expect(performance.now() - from).toBeLessThan(3_000)
})
