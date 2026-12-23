import { describe, expect, it } from 'vitest'
import { imitates } from './look-alike'

describe('names that could pass for ours', () => {
  it.each(['WICK', 'wick', 'W.I.C.K', '$WICK', 'WICK2', 'Wicked', 'The Wicked', 'Wicked Coin', 'Officially Wicked', 'Wickеd', 'WІCK', 'Wícked', 'WÍCK', 'WICΚ', 'ԜІСК', 'ᴡɪᴄᴋᴇᴅ', 'Ｗｉｃｋｅｄ', 'W1CK', 'VVICKED', 'Wlcked', 'WICK\u200b', '𝐖𝐈𝐂𝐊', 'ꓪꓲꓚꓗ', 'ᎳIᏟK', 'WᏆCK', 'ⱲICK', '🆆🅸🅲🅺', '🅦🅘🅒🅚', '🇼🇮🇨🇰', '🅆🄸🄲🄺', 'ꓪicked', 'The WICꝀED'])('are refused: %s', name => {
    expect(imitates(name, 'OK')).toBe(true)
    expect(imitates('Fine', name)).toBe(true)
  })
  it.each(['Sunk Cost', 'QUICK', 'KWICK', 'Candlestick', 'Chadwick', '哈基米', 'Кот', '🔥', 'WIF', 'Bitcoin', '', 'Привет мир', 'Łuck', 'Ørsted', 'Škoda', 'Ñandú', '🅱️onk', '柴犬', 'アキタ'])('leave others alone: %s', name => {
    expect(imitates(name, name)).toBe(false)
  })
})
