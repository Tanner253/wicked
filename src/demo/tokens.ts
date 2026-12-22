import { rulesFor, wickRules, type ListingSettings } from '@/engine/listing'
import type { Rules } from '@/engine/rules'

/**
 * The demo listings. Fictional tokens, each running its own simulated market.
 * `ageMinutes` is how long the market has been running when a visitor arrives,
 * so the site opens mid-story: different rounds, different countdowns.
 */
export interface DemoToken {
  slug: string
  name: string
  ticker: string
  tagline: string
  seed: number
  ageMinutes: number
  /** Hue for the generated coin art. */
  hue: number
  /** Platform token: listed first and pays the protocol's own holders. */
  platform?: boolean
  /** How this listing rewards holders, as its creator chose. Unset: the defaults. */
  settings?: Partial<ListingSettings>
}

export const DEMO_TOKENS: readonly DemoToken[] = [
  { slug: 'wick', name: 'Wicked', ticker: 'WICK', tagline: 'The platform token. Its pot pays its own deepest holders.', seed: 123, ageMinutes: 130, hue: 268, platform: true, settings: { minPot: 0.1 } },
  { slug: 'sunk', name: 'Sunk Cost', ticker: 'SUNK', tagline: 'For people who are already in too deep to leave.', seed: 77, ageMinutes: 127, hue: 205, settings: { winners: 5, split: 'balanced' } },
  { slug: 'brine', name: 'Brine Shrimp', ticker: 'BRINE', tagline: 'Small, salty, impossible to kill.', seed: 5, ageMinutes: 96, hue: 330, settings: { winners: 1 } },
  { slug: 'abyss', name: 'Abyss Gazer', ticker: 'ABYSS', tagline: 'Stare at the chart long enough and it pays you back.', seed: 21, ageMinutes: 161, hue: 245, settings: { split: 'even', roundMinutes: 30, holdMinutes: 30 } },
  { slug: 'salty', name: 'Salty Bags', ticker: 'SALTY', tagline: 'Bought the top. Stayed for the pot.', seed: 9, ageMinutes: 53, hue: 170, settings: { winners: 2, minBalance: 100_000 } },
  { slug: 'molt', name: 'Molting Crab', ticker: 'MOLT', tagline: 'Sheds its price every few minutes, grows back.', seed: 13, ageMinutes: 208, hue: 18 },
]

/** The rules a demo listing runs under. */
export const rulesOf = (token: DemoToken): Rules => (token.platform ? wickRules(token.settings) : rulesFor(token.settings))

export function findToken(slug: string): DemoToken | undefined {
  return DEMO_TOKENS.find(t => t.slug === slug)
}

/** pump.fun tokens have a fixed 1B supply. */
export const TOKEN_SUPPLY = 1_000_000_000
