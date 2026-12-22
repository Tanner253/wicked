/**
 * Wicked's brand: a screenprint poster of a giant red stick of dynamite with
 * a lit fuse, and a tiny bagholder standing firm in its violet shadow. Four
 * inks, sampled from the art, are the whole palette. The art itself lives in
 * public/brand (web) and assets/brand (share-image renderer).
 */
export const BRAND = {
  name: 'Wicked',
  line: 'Got wicked? Get paid.',
  paper: '#18181a',
  red: '#ec4a57',
  violet: '#9548e4',
  cream: '#ebe0ca',
} as const

export const LINKS = {
  /** What runs the site and the payouts, for anyone to read. */
  code: 'https://github.com/Tanner253/wicked',
  x: 'https://x.com/WickedPF',
} as const

export const ART = {
  /** The dynamite alone, square. Header, footer, favicon. */
  mark: '/brand/mark.png',
  /** The poster as a wide strip, with "got wicked? get paid." 1500×500. */
  banner: '/brand/banner.webp',
  /** The poster without its headline, edges faded into the page: dynamite, lit fuse, tiny bagholder. 1240×1656. */
  hero: '/brand/hero.webp',
  /** The fuse ran out and it paid: the bagholder blasted up with coins. 1100×1375. */
  paid: '/brand/paid.webp',
  /** The fuse burned out with no payout: the bagholder sits and waits. 1100×1375. */
  dud: '/brand/dud.webp',
  /** The dud scene with its edges faded into the page, for the 404. 520×650. */
  dud404: '/brand/dud-404.webp',
} as const
