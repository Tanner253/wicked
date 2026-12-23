import { DEFAULT_RULES, type Rules } from './rules'

/**
 * What a creator picks when listing: how the pot rewards holders. Every option
 * is a fixed menu, and each one is the default or stricter on the rules that
 * stop manipulation (hold time, minimum bag). Those rules themselves (never
 * sold, never sent, counted average buy, closing-price average, minimum loss,
 * lifetime cap) and the shares that burn $WICK and go to the
 * platform are the same on every listing.
 */
export interface ListingSettings {
  /** Wallets paid per round. */
  winners: 1 | 2 | 3 | 5 | 10
  /** How the winners' share is divided between places. */
  split: SplitStyle
  roundMinutes: 15 | 30 | 60
  /** Minutes a wallet must hold before it can be paid. Only ever raised from the default. */
  holdMinutes: 15 | 30 | 60
  /** Smallest bag that can be paid. Only ever raised from the default. */
  minBalance: 1_000 | 100_000 | 1_000_000
  /** SOL the pot must hold before it pays. 0: any pot pays. */
  minPot: 0 | 0.1 | 0.25 | 0.5 | 1
}

/**
 * What it takes to list a coin: this many $WICK, burned by the project itself
 * from its own wallet (live/burn-check.ts). Nobody receives them. Our own
 * practice coin is the only one that skips it.
 */
export const LISTING_BURN_WICK = 10_000

export type SplitStyle = 'top' | 'balanced' | 'even'

export const SETTING_OPTIONS = {
  winners: [1, 2, 3, 5, 10],
  split: ['top', 'balanced', 'even'],
  roundMinutes: [15, 30, 60],
  holdMinutes: [15, 30, 60],
  minBalance: [1_000, 100_000, 1_000_000],
  minPot: [0, 0.1, 0.25, 0.5, 1],
} as const satisfies { [K in keyof ListingSettings]: readonly ListingSettings[K][] }

export const DEFAULT_SETTINGS: ListingSettings = { winners: 3, split: 'top', roundMinutes: 15, holdMinutes: 15, minBalance: 1_000, minPot: 0 }

/** Each place's share of the winners' pot, by number of winners and style. Each row sums to 1. */
const SPLITS: Record<ListingSettings['winners'], Record<SplitStyle, number[]>> = {
  1: { top: [1], balanced: [1], even: [1] },
  2: { top: [0.7, 0.3], balanced: [0.6, 0.4], even: [0.5, 0.5] },
  3: { top: [0.6, 0.25, 0.15], balanced: [0.45, 0.33, 0.22], even: [1 / 3, 1 / 3, 1 / 3] },
  5: { top: [0.4, 0.25, 0.15, 0.12, 0.08], balanced: [0.3, 0.25, 0.2, 0.15, 0.1], even: [0.2, 0.2, 0.2, 0.2, 0.2] },
  10: {
    top: [0.28, 0.18, 0.13, 0.1, 0.08, 0.07, 0.05, 0.04, 0.04, 0.03],
    balanced: [0.18, 0.15, 0.13, 0.11, 0.1, 0.09, 0.08, 0.06, 0.05, 0.05],
    even: Array(10).fill(0.1),
  },
}

export function sharesFor(winners: ListingSettings['winners'], split: SplitStyle): number[] {
  return SPLITS[winners][split]
}

/** The engine rules a listing runs under. */
export function rulesFor(settings: Partial<ListingSettings> = {}): Rules {
  const s = { ...DEFAULT_SETTINGS, ...settings }
  return {
    ...DEFAULT_RULES,
    roundMinutes: s.roundMinutes,
    minHoldMinutes: Math.max(DEFAULT_RULES.minHoldMinutes, s.holdMinutes),
    minBalance: Math.max(DEFAULT_RULES.minBalance, s.minBalance),
    shares: sharesFor(s.winners, s.split),
    minPotSol: s.minPot,
  }
}

/** % of $WICK's own creator fees that buy it back and burn it, taken before its pot fills. */
export const WICK_FEE_BURN_PCT = 15

/** What $WICK's pot pays by until its holders vote for something else. Small pots roll over until there is one worth winning. */
export const WICK_SETTINGS: ListingSettings = { ...DEFAULT_SETTINGS, winners: 10, minPot: 0.25 }

/** The rules $WICK runs under: a listing's, plus the burn on its own fees. */
export const wickRules = (settings: Partial<ListingSettings> = {}): Rules => ({ ...rulesFor({ ...WICK_SETTINGS, ...settings }), feeBurnPct: WICK_FEE_BURN_PCT })

/**
 * Reads settings from untrusted JSON (an env var, a form post). Unknown keys
 * and values off the menu are errors, never silently replaced. What isn't
 * given is taken from `defaults`.
 */
export function parseSettings(input: unknown, defaults: ListingSettings = DEFAULT_SETTINGS): { settings: ListingSettings; errors: string[] } {
  const errors: string[] = []
  const settings = { ...defaults }
  if (input == null || input === '') return { settings, errors }
  if (typeof input !== 'object' || Array.isArray(input)) return { settings, errors: ['Listing settings must be a JSON object.'] }
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(SETTING_OPTIONS, key)) {
      errors.push(`Unknown listing setting "${key}". Allowed: ${Object.keys(SETTING_OPTIONS).join(', ')}.`)
      continue
    }
    const k = key as keyof ListingSettings
    const allowed = SETTING_OPTIONS[k] as readonly unknown[]
    if (!allowed.includes(value)) {
      errors.push(`${key} must be one of ${allowed.join(', ')}; got ${JSON.stringify(value)}.`)
      continue
    }
    ;(settings as Record<string, unknown>)[k] = value
  }
  return { settings, errors }
}

/** The split in short: "60/25/15", and "28/18/13…3" once a list of every place would be a wall of numbers. */
export function splitLabel(shares: readonly number[]): string {
  const p = shares.map(s => Math.round(s * 100))
  return p.length > 5 ? `${p.slice(0, 3).join('/')}…${p[p.length - 1]}` : p.join('/')
}

const compactTokens = (n: number) => new Intl.NumberFormat('en-US', { notation: 'compact' }).format(n)

/** One line for lists: how many are paid, and how often or from what pot. */
export function rulesSummary(rules: Rules): string {
  const n = rules.shares.length
  const who = n === 1 ? '1 winner' : `${n} winners`
  return rules.minPotSol > 0 ? `${who}, pays from ${rules.minPotSol} SOL` : `${who} every ${rules.roundMinutes} min`
}

/** What a coin's pot does, in one sentence, for a post and the picture under its link. */
export function potLine(rules: Rules): string {
  const n = rules.shares.length
  const when = rules.minPotSol > 0 ? `Once its pot holds ${rules.minPotSol} SOL, the next 0:00` : `Every ${rules.roundMinutes} minutes its pot`
  return `${when} pays ${n === 1 ? 'the holder' : `the ${n} holders`} furthest below their average buy who never sold.`
}

/** Short labels for a listing's rules, for chips on token pages and the listing preview. */
export function describeRules(rules: Rules): string[] {
  const n = rules.shares.length
  return [
    n === 1 ? '1 winner a round' : `${n} winners, split ${splitLabel(rules.shares)}`,
    `${rules.roundMinutes}-min rounds`,
    ...(rules.minPotSol ? [`pays once the pot holds ${rules.minPotSol} SOL`] : []),
    `hold ${rules.minHoldMinutes} min`,
    ...(rules.feeBurnPct ? [`${rules.feeBurnPct}% of fees burn $WICK`] : []),
    `${rules.burnPct}% of payouts burn $WICK`,
    `min bag ${compactTokens(rules.minBalance)} tokens`,
  ]
}
