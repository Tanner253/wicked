import type { Cause, PhaseId, Run, Skin } from './types'

/** Every word in the game that isn't on a button. Dry, short, and never about what a coin is worth. */

export interface PhaseDef {
  id: PhaseId
  name: string
  line: string
  pace: number
}

/** A run opens in one of these. The first is for a first run. */
export const OPENINGS: readonly PhaseDef[] = [
  { id: 'open', name: 'GM', line: 'Do not look behind you.', pace: 1 },
  { id: 'night', name: '3 AM', line: 'One quick look at the chart.', pace: 0.96 },
  { id: 'weekend', name: 'WEEKEND', line: 'Nobody is watching this.', pace: 1.04 },
]

export const PHASES: readonly PhaseDef[] = [
  { id: 'crab', name: 'CRAB MARKET', line: 'Nothing happens. Quickly.', pace: 0.93 },
  { id: 'bull', name: 'BULL RUN', line: 'Everybody is a genius up here.', pace: 1.1 },
  { id: 'crash', name: 'FLASH CRASH', line: 'Somebody pressed something.', pace: 1.15 },
  { id: 'bear', name: 'BEAR MARKET', line: 'Downhill, technically.', pace: 1 },
  { id: 'chop', name: 'HIGH VOLATILITY', line: 'Both directions. At once.', pace: 1.04 },
  { id: 'rug', name: 'RUG SEASON', line: 'Nice rugs. Keep moving.', pace: 1 },
  { id: 'thin', name: 'LOW LIQUIDITY', line: 'Mind the gaps.', pace: 0.96 },
  { id: 'bots', name: 'SANDWICH HOUR', line: 'The bots are hungry.', pace: 1 },
  { id: 'margin', name: 'MARGIN CALL', line: 'It is coming down. So should you.', pace: 0.97 },
  { id: 'euphoria', name: 'EUPHORIA', line: 'Up only. For now.', pace: 1.06 },
]

/** Boards along the way. */
export const SIGNS = [
  'GM', 'GN', 'WEN', 'SER', 'FEW', 'HODL', 'NGMI', 'WAGMI', 'PROBABLY NOTHING', 'THIS IS FINE', 'TRUST ME BRO', 'DEV IS ASLEEP', 'DEV IS TYPING', 'DYOR', 'ZOOM OUT', 'ONE MORE CANDLE',
  'TOUCH GRASS', 'NOT A CULT', 'WET CANDLE', 'RUN, SER', 'SOON', 'BEAR CROSSING', 'NO REFUNDS', 'HOLD THE BAG', 'YOU ARE HERE', 'IT IS A FEATURE', 'IN IT FOR THE TECH', 'NO ROADMAP', 'MIND THE WICK', 'NO THOUGHTS',
  'LAST BATHROOM', 'BAG CHECK AHEAD', 'ASK ABOUT MY BAG',
] as const

export const WALL_LABELS = ['SELL WALL', 'SELL WALL', 'BAG HOLDERS ONLY', 'RESISTANCE', 'ASK'] as const
export const RED_LABELS = ['SUPPORT', 'STRONG SUPPORT', 'THE BOTTOM', 'SAFE'] as const

const FELL = ['You found the bottom.', 'Support did not hold.', 'The floor was a rumour.', 'It went to zero. So did you.', 'Bought the dip. Kept going.', 'Gravity had a short on you.'] as const
const CAUGHT = ['The fuse was tied to your bag.', 'You looked back.', 'You could have dropped the bag.', 'The fuse was shorter than advertised.', 'Held to the very end.', 'The wick always wins.'] as const
const LEFT = ['The chart moved on without you.', 'Left behind. It happens to most of us.', 'You held the wall. The wall did not care.', 'Sideways for too long.'] as const
const LEVERED = ['The leverage helped, until it did not.', 'Margin called. You picked up.', 'That was a lot of leverage for one person.'] as const
const TRIPPED: Partial<Record<Skin | 'rug', readonly string[]>> = {
  sandwich: ['Sandwiched. Extra pickles.', 'Lunch for a bot.'],
  stop: ['Stopped out, right before the good part.', 'Your stop loss worked perfectly.'],
  gas: ['Ran out of gas. Tripped on it, too.'],
  fud: ['It was FUD. It was also a crate.'],
  trap: ['A bear trap. With a sign and everything.'],
  resistance: ['Met resistance. With your head.'],
  strike: ['Hit by a sudden wick.'],
  orders: ['Ran into a sell wall. It was selling.', 'The order book won.'],
  bear: ['Mauled. Technically a correction.', 'A bear, in a bear market. Who knew.'],
  keg: ['Leaned on something marked 100X.', 'One keg. Then the other kegs.'],
  margin: ['Margin called. You did not duck.', 'Liquidated from above.'],
  plane: ['Paper hands. Paper cut.', 'Hit by somebody else’s paper hands.'],
  rug: ['Rugged. It was a nice rug.', 'The rug really tied the run together.'],
}

const pick = <T,>(list: readonly T[], n: number): T => list[Math.abs(Math.floor(n)) % list.length]

/** What the end screen says about how it ended. `n` picks among the lines. */
export function lastWords(run: Pick<Run, 'cause' | 'leverage' | 'lastHit' | 'stumbles'>, n: number): string {
  const tripped = run.lastHit ? TRIPPED[run.lastHit] : undefined
  if (run.lastHit === 'rug' && run.cause === 'fall' && tripped) return pick(tripped, n)
  if (run.cause === 'fall') return pick(FELL, n)
  if (run.cause === 'edge') return pick(LEFT, n)
  if (run.leverage > 1) return pick(LEVERED, n)
  if (tripped && n % 3 !== 0) return pick(tripped, n)
  return pick(CAUGHT, n)
}

export const CAUSE_WORDS: Record<Cause, string> = { fall: 'Fell off the chart', spark: 'Caught by the spark', edge: 'Left behind' }

const RANKS: readonly (readonly [from: number, name: string])[] = [
  [0, 'Tourist'],
  [40, 'Paper hands'],
  [90, 'Exit liquidity'],
  [160, 'Zoomed out'],
  [260, 'Holder'],
  [400, 'Bagholder'],
  [600, 'Diamond hands'],
  [900, 'Long-term thinker'],
  [1300, 'Unkillable'],
]

/** A title for how many candles were held. */
export const rankFor = (candles: number): string => RANKS.reduce((name, [from, next]) => (candles >= from ? next : name), RANKS[0][1])

export const POWER_WORDS = {
  diamond: ['DIAMOND HANDS', 'takes one hit'],
  cat: ['DEAD CAT', 'jump again in the air'],
  leverage: ['LEVERAGE', 'double score, faster spark'],
  copium: ['COPIUM', 'the spark falls back'],
  wallet: ['COLD WALLET', 'nothing gets in'],
  pistol: ['LIMIT ORDER', 'one shot, one fill'],
  shotgun: ['MARKET SELL', 'everything, all at once'],
  launcher: ['MARKET BUY', 'fires green candles'],
  laser: ['LASER EYES', 'goes through everything'],
  hammer: ['HAMMER CANDLE', 'up close, double points'],
  bag: ['BAG BACK', 'it was heavier before'],
  euphoria: ['EUPHORIA', 'up only, for a while'],
  airdrop: ['AIRDROP', 'nothing to claim'],
} as const

/** What the share button writes. */
export const shareText = (candles: number, score: number): string =>
  `got wicked?\n\nI held my bag for ${candles.toLocaleString('en-US')} ${candles === 1 ? 'candle' : 'candles'} before it blew. ${score.toLocaleString('en-US')} SOLAMIs, rank: ${rankFor(candles)}.\n\nYour turn:`
