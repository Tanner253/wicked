/** What may stand on the leaderboard: short, plain letters, and nothing anybody would mind reading. */

export const NAME_MAX = 14

/** Look-alikes, so that spelling around the list doesn't get around it. */
const SAME: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '9': 'g', $: 's', '@': 'a', '!': 'i' }
const NOT_HERE = [
  // Slurs and the like, as they read once the look-alikes are undone and doubled letters are single.
  'niger', 'niga', 'fagot', 'fag', 'kike', 'spic', 'chink', 'gok', 'tranie', 'trany', 'retard', 'coon', 'paki', 'rape', 'rapist', 'pedo', 'hitler', 'nazi', 'cunt', 'jet', 'kys', 'cok', 'fuck', 'shit', 'bitch', 'porn', 'whore', 'slut',
  // Nobody speaks for the site from in here.
  'admin', 'oficial', 'suport', 'moderator', 'airdrop',
]
/** Short ones only count as a whole word: "jet" is also half of "jetpack". */
const WHOLE = new Set(['jet', 'gok', 'cok', 'fag', 'spic', 'coon', 'rape', 'paki', 'kys'])

/** The name as it will be shown, or null if it won't be. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const name = raw.normalize('NFKC').replace(/\s+/g, ' ').trim()
  if (name.length < 2 || name.length > NAME_MAX || !/^[A-Za-z0-9 ._$-]+$/.test(name) || !/[A-Za-z0-9]/.test(name)) return null
  const words = name
    .toLowerCase()
    .replace(/[0-9$@!]/g, c => SAME[c] ?? c)
    .split(/[^a-z]+/)
    .map(w => w.replace(/(.)\1+/g, '$1'))
  const whole = words.join('')
  const bad = NOT_HERE.some(w => (WHOLE.has(w) ? words.some(x => x === w || x === `${w}s`) || whole === w : whole.includes(w)))
  return bad ? null : name
}
