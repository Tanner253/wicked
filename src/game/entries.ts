/** The leaderboard as the page and the server both know it. */

export interface Entry {
  name: string
  score: number
  candles: number
  streak: number
  at: number
}
export interface Board {
  week: Entry[]
  ever: Entry[]
}
/** Where the player's best stands, counting from 1. */
export interface Placed {
  week: number
  ever: number
}

/** Where the player's run of the week stands for a prize (prizes.ts). Told to that player and nobody else. */
export interface Standing {
  /** Among this week's runs that can win or, for one that can't, among all of them. */
  place: number
  /** Its course came from the server, so it can win. */
  can: boolean
  /** There is an address for it. Which one is never said. */
  left: boolean
}

export const SHOWN = 10
export const WEEK_MS = 7 * 86_400_000
/** Weeks begin on Monday, in UTC. */
export const weekOf = (at: number) => `week-${Math.floor((at + 3 * 86_400_000) / WEEK_MS)}`
