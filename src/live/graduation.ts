/**
 * A coin's move from pump.fun's launch curve to its own trading pool. Part of
 * the SOL the curve collected stays behind, and pump.fun's program buys and
 * burns the coin with it, a piece at a time. Not one of the site's own burns,
 * which come out of the fees (store.ts BurnDoc).
 */
export interface Graduation {
  /** The transaction that moved it. */
  sig: string
  at: number
  /** What the curve had collected, and how much of it went into the new pool. */
  curveSol: number
  poolSol: number
  boost: {
    /** Held the SOL. Its transactions are the burns. */
    account: string
    sol: number
    tokens: number
    /** Each burn: seconds after the move, and whole tokens. */
    burns: readonly (readonly [number, number])[]
  }
}

/** Read from the chain on 23 Dec 2026, every transaction finalized. */
const GRADUATED: Readonly<Record<string, Graduation>> = {
  '7n6ZLMw5reZoFkhsjxVd5pjEw3d23EYpsZ7DTxCApump': {
    sig: 'iDGcjkGWAQhuLDQ1EaDN4PMJBJcmr9u4QBaBGaZvX5kCWRK1kms4oT439gHJQtk35vYU74VewTU7WgdEFeHLfaS',
    at: 1798006124000,
    curveSol: 85.0054,
    poolSol: 67.4059,
    boost: {
      account: '4tnEPfSL4ChsmAtPGsZxShMoSSFMeq2uEK3jyAbjdbh6',
      sol: 17.58526,
      tokens: 75124177.765578,
      burns: [
        [1, 1218736], [12, 1986974], [23, 1692829], [34, 1718890], [46, 1092410], [57, 1257530], [68, 1192052], [79, 1139248], [90, 2249166], [101, 2410127],
        [112, 2977718], [123, 3896052], [135, 3342846], [146, 3420011], [157, 3958547], [168, 3868469], [179, 4019895], [190, 2675134], [201, 2428931], [212, 3731068],
        [224, 2610084], [235, 3330973], [246, 3378637], [257, 2626211], [268, 2233450], [279, 1751633], [290, 2745820], [301, 1585097], [312, 1489139], [324, 3096498],
      ],
    },
  },
}

export const graduationOf = (mint: string | null | undefined): Graduation | null => (mint ? (GRADUATED[mint] ?? null) : null)

/** How much the boost had burned `share` of the way through it, 0 to 1. Each burn takes until the next one. */
export function burnedBy({ boost }: Graduation, share: number): number {
  if (share >= 1) return boost.tokens
  const at = Math.max(0, share) * boost.burns.length
  const done = Math.floor(at)
  return boost.burns.slice(0, done).reduce((s, [, n]) => s + n, 0) + boost.burns[done][1] * (at - done)
}
