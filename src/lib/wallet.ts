import bs58 from 'bs58'

/**
 * Asks a Solana wallet to sign a message, or to look at one transaction our
 * server wrote and send it itself. This file can't build a transaction, and
 * nothing happens without the owner's yes in the wallet. Wallets are found through the Wallet Standard,
 * which every current Solana wallet speaks, so no wallet library is needed.
 * https://github.com/wallet-standard/wallet-standard
 */

interface Account {
  readonly address: string
}
interface StandardWallet {
  readonly name: string
  /** A data: address. */
  readonly icon: string
  readonly chains: readonly string[]
  readonly features: Record<string, unknown>
}
type Connect = { connect(): Promise<{ accounts: readonly Account[] }> }
type SignMessage = { signMessage(...inputs: { account: Account; message: Uint8Array }[]): Promise<readonly { signedMessage: Uint8Array; signature: Uint8Array }[]> }
type SignAndSend = { signAndSendTransaction(...inputs: { account: Account; chain: string; transaction: Uint8Array }[]): Promise<readonly { signature: Uint8Array }[]> }

export interface WalletApp {
  name: string
  icon: string
  /** The wallet asks its owner first. Rejects if they say no. */
  sign(message: (address: string) => string): Promise<{ address: string; message: string; signature: Uint8Array }>
  /** Shows the owner the transaction made for their address, and sends it if they agree. Answers its signature in base58. Null in a wallet that can't. */
  send: ((make: (address: string) => Promise<Uint8Array>) => Promise<string>) | null
}

const found = new Map<string, WalletApp>()
let apps: readonly WalletApp[] = []
const listeners = new Set<() => void>()
let looking = false

function register(...wallets: StandardWallet[]) {
  for (const w of wallets) {
    const connect = w.features['standard:connect'] as Connect | undefined
    const signer = w.features['solana:signMessage'] as SignMessage | undefined
    const sender = w.features['solana:signAndSendTransaction'] as SignAndSend | undefined
    if (!connect || !signer || !w.chains.some(c => c.startsWith('solana:'))) continue
    found.set(w.name, {
      name: w.name,
      icon: /^data:image\//.test(w.icon) ? w.icon : '',
      sign: async write => {
        const [account] = (await connect.connect()).accounts
        if (!account) throw new Error('no account')
        const message = write(account.address)
        const bytes = new TextEncoder().encode(message)
        const [out] = await signer.signMessage({ account, message: bytes })
        // Some hardware wallets sign a wrapped version, which can't be checked against what was shown.
        if (out.signedMessage.length !== bytes.length || out.signedMessage.some((b, i) => b !== bytes[i])) throw new Error('wrapped')
        return { address: account.address, message, signature: out.signature }
      },
      send:
        sender && w.chains.includes('solana:mainnet')
          ? async make => {
              const [account] = (await connect.connect()).accounts
              if (!account) throw new Error('no account')
              const [out] = await sender.signAndSendTransaction({ account, chain: 'solana:mainnet', transaction: await make(account.address) })
              return bs58.encode(out.signature)
            }
          : null,
    })
  }
  apps = [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
  for (const l of listeners) l()
  return () => undefined
}

/** The wallets in this browser, as they announce themselves. */
export function subscribeWallets(listener: () => void): () => void {
  listeners.add(listener)
  if (!looking) {
    looking = true
    const api = { register }
    window.addEventListener('wallet-standard:register-wallet', e => (e as CustomEvent<(a: typeof api) => void>).detail(api))
    window.dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: api }))
  }
  return () => listeners.delete(listener)
}
export const walletApps = (): readonly WalletApp[] => apps

/** Phones have no wallet in the browser: these open the page inside the wallet's app. */
export const openIn = (url: string, origin: string): { name: string; href: string }[] => [
  { name: 'Phantom', href: `https://phantom.app/ul/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(origin)}` },
  { name: 'Solflare', href: `https://solflare.com/ul/v1/browse/${encodeURIComponent(url)}?ref=${encodeURIComponent(origin)}` },
]

/** Why signing didn't happen, in words for its owner. */
export function whyNotSigned(err: unknown): string {
  const text = err instanceof Error ? err.message : String((err as { message?: unknown } | null)?.message ?? '')
  if (text === 'wrapped') return 'This wallet signs messages in a way we can’t check, as some hardware wallets do. Your vote wasn’t cast.'
  if (/reject|denied|declin|cancel/i.test(text)) return 'You closed the wallet’s window, so nothing was signed and no vote was cast.'
  return 'The wallet didn’t sign. Unlock it and try again.'
}
