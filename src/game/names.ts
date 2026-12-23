/** What may stand on the leaderboard: short, plain letters, and nothing anybody would mind reading. */

export const NAME_MAX = 14

/** Look-alikes, so that spelling around the list doesn't get around it. */
const SAME: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '9': 'g', $: 's', '@': 'a', '!': 'i' }
/** Anywhere in a word, once the look-alikes are undone and doubled letters are single. */
const NOT_HERE = [
  // Slurs and the like.
  'niger', 'niga', 'fagot', 'kike', 'chink', 'tranie', 'trany', 'retard', 'rapist', 'pedo', 'hitler', 'nazi', 'cunt', 'fuck', 'shit', 'bitch', 'porn', 'whore', 'slut',
  // Nobody speaks for the site from in here.
  'admin', 'oficial', 'suport', 'moderator', 'airdrop',
]
/** Only as a word of its own, as it is spelled: "rape" is also most of "grape", and Jett and Cook are names. */
const WHOLE = /^(j+e{2,}t+|c+o{2,}n+|c+o+c+k+|g+o{2,}k+|f+a+g+|s+p+i+c+|r+a+p+e+|p+a+k+i+|k+y+s+)s*$/
/** Words and names that only look like it. */
const FINE = /nigeria|therapist|torpedo|speedo|pedometer|scunthorpe|badminton|shii?take|ashkenazi|nazi[mr]a?h?$|nn?igan$|yoshit(o|ak[ai]|sune|omi)$|[aeiou]shita$/g

const tidy = (raw: unknown) => (typeof raw === 'string' ? raw.normalize('NFKC').replace(/\s+/g, ' ').trim() : '')
const single = (word: string) => word.replace(/(.)\1+/g, '$1')
/** A listed word and nothing else, give or take an ending. */
const LISTED = new RegExp(`^(${NOT_HERE.join('|')})(s|er|ers|ed|ing|y)?$`)

function isBad(name: string): boolean {
  if (/1488/.test(name)) return true
  const words = name
    .toLowerCase()
    .split(/[^a-z0-9$@!]+/)
    .filter(Boolean)
  // Figures at the end may be letters, or just figures.
  const read = (word: string) => [word, word.replace(/\d+$/, '')].map(w => w.replace(/[0-9$@!]/g, c => SAME[c] ?? c))
  if (words.flatMap(read).some(w => WHOLE.test(w) || NOT_HERE.some(bad => single(w.replace(FINE, ' ')).includes(bad)))) return true
  // Cut into pieces it is the same word. "Cash it" isn't: that one begins in the middle of another.
  return words.some((_, from) => words.some((_, to) => to > from && read(words.slice(from, to + 1).join('')).some(w => WHOLE.test(w) || LISTED.test(single(w)))))
}

/** Why a name won't do, for whoever typed it. Null if it will. */
export function whyNot(raw: unknown): string | null {
  const name = tidy(raw)
  if (name.length > NAME_MAX) return `That name is too long. ${NAME_MAX} characters is the most.`
  if (/[^A-Za-z0-9 ._$-]/.test(name)) return 'Only plain letters, numbers, spaces and . _ $ - fit on the board. No accents or emoji.'
  if (name.length < 2 || !/[A-Za-z0-9]/.test(name)) return 'That name is too short. Use at least 2 letters or numbers.'
  return isBad(name) ? 'The board doesn’t take that word. Pick another name.' : null
}

/** The name as it will be shown, or null if it won't be. */
export const cleanName = (raw: unknown): string | null => (whyNot(raw) ? null : tidy(raw))

/** For whoever doesn't feel like making one up. */
export function anyName(): string {
  const name = `anon ${1000 + Math.floor(Math.random() * 9000)}`
  return whyNot(name) ? anyName() : name
}
