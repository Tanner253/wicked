/**
 * Whether a coin's name or ticker could pass for $WICK's. Anybody can write
 * anything into a coin's details, and Unicode has several letters that look
 * like each one of ours, so this compares what a reader sees, not the codes.
 * It is strict on purpose: a real coin called Wicker loses a listing here, and
 * a fake Wicked would cost holders money.
 */

/** Letters and digits that pass for ours and that plain normalising leaves alone: Cyrillic, Greek, small capitals and the like. */
const LOOKS_LIKE: Record<string, string> = {
  W: 'ԜԝѠѡᴡωѿɯʍ', I: 'ІіӀӏΙιıɪ1Llǀ|!Ɩɩ', C: 'СсϹϲᴄⅽς', K: 'КкΚκᴋҚқҠҡҜҝ', E: 'ЕеΕεᴇ3єɛЄ', D: 'ԀԁᴅƊɗⅾ',
}
/** Letters of the Latin family that normalising leaves alone, such as W with a hook, and scripts no coin is named in but whose letters are borrowed for their looks. Each may stand for any letter of ours. */
const ODD = /[\p{Script=Latin}\p{Script=Cherokee}\p{Script=Lisu}\p{Script=Coptic}\p{Script=Canadian_Aboriginal}\p{Script=Deseret}\p{Script=Osage}\p{Script=Old_Italic}\p{Script=Gothic}\p{Script=Carian}\p{Script=Lycian}\p{Script=Lydian}\p{Script=Runic}\p{Script=Tifinagh}\p{Script=Vai}\p{Script=Bamum}\p{Script=Armenian}\p{Script=Warang_Citi}]/u
/** A to Z in boxes, in circles and as flags: where each of those alphabets begins. */
const BOXED = [0x1f130, 0x1f150, 0x1f170, 0x1f1e6]
const PLAIN = new Map(Object.entries(LOOKS_LIKE).flatMap(([letter, twins]) => [...twins].map(t => [t, letter] as const)))

function plain(c: string): string {
  const known = PLAIN.get(c)
  if (known) return known
  const box = BOXED.find(from => c.codePointAt(0)! >= from && c.codePointAt(0)! < from + 26)
  if (box) return String.fromCharCode(65 + c.codePointAt(0)! - box)
  return /[a-z0-9]/i.test(c) || !ODD.test(c) ? c.toUpperCase() : '*'
}

/** The text as our own letters, as far as it looks like them. A star may be any letter. */
export const seenAs = (text: string) =>
  [...text.normalize('NFKD').replace(/\p{M}/gu, '')]
    .map(plain)
    .join('')
    .replaceAll('VV', 'W')
    .replace(/[^A-Z0-9*]/g, '')

export function imitates(name: string, ticker: string): boolean {
  return [name, ticker].some(t => /^(THE|OFFICIAL|REAL)*[W*][I*][C*][K*]/.test(seenAs(t)) || /[W*][I*][C*][K*][E*][D*]/.test(seenAs(t)))
}
