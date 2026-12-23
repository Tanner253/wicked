import bs58 from 'bs58'

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const DIGIT = new Map([...ALPHABET].map((c, i) => [c, i]))
/** As many digits as fit into a number exactly. */
const AT_ONCE = 9

/**
 * The first bytes of an instruction's data. The time bs58 takes grows with the
 * square of the length: a program can make sixty calls with ten kilobytes of
 * junk each, and one transaction like that would keep the server busy for half
 * a minute.
 */
export function firstBytes(data: string, count: number): Buffer {
  if (data.length <= 100) return Buffer.from(bs58.decode(data)).subarray(0, count)
  let zeros = 0
  while (data[zeros] === ALPHABET[0]) zeros++
  let whole = 0n
  for (let i = zeros; i < data.length; i += AT_ONCE) {
    let [part, scale] = [0, 1]
    for (const c of data.slice(i, i + AT_ONCE)) {
      const digit = DIGIT.get(c)
      if (digit === undefined) throw new Error('not base58')
      part = part * 58 + digit
      scale *= 58
    }
    whole = whole * BigInt(scale) + BigInt(part)
  }
  const hex = whole === 0n ? '' : whole.toString(16)
  return Buffer.concat([Buffer.alloc(Math.min(zeros, count)), Buffer.from(hex.length % 2 ? `0${hex}` : hex, 'hex').subarray(0, count)]).subarray(0, count)
}
