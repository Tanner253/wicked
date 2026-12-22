/**
 * Every other site a page may talk to. The security policy (next.config.ts) is
 * made from this list, so an address missing here is blocked in the browser.
 */

/**
 * Public Solana nodes that answer web pages without a key. Not ours, which is
 * the point: what they show, we can't have made up.
 */
export const PUBLIC_NODES = ['https://solana-rpc.publicnode.com', 'https://solana.publicnode.com'] as const

/** The public token lists, for a coin's name, art and links. */
export const DEXSCREENER = 'https://api.dexscreener.com'
export const JUPITER_LIST = 'https://lite-api.jup.ag'

export const BROWSER_HOSTS: readonly string[] = [...PUBLIC_NODES, DEXSCREENER, JUPITER_LIST]
