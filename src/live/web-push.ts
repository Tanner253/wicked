import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto'

/**
 * Sends a notification to a browser that asked for it, the way the standards
 * say: the text is encrypted so only that browser can read it (RFC 8291), and
 * the request is signed with this site's own key (RFC 8292). Written out here,
 * with Node's own cryptography, so the server that holds the payout key takes
 * in no package for it.
 */

/** What a browser hands out when somebody allows alerts. All base64url but the address. */
export interface Subscription {
  /** Where to send to: an address at the browser maker's push service. */
  endpoint: string
  p256dh: string
  auth: string
}

/** This site's pair, base64url. Browsers only take messages signed with the one they were given. */
export interface PushKeys {
  publicKey: string
  privateKey: string
}

const CURVE = 'prime256v1'
const text = (b: Uint8Array) => Buffer.from(b).toString('base64url')
const bytes = (s: string) => Buffer.from(s, 'base64url')

export function makeKeys(): PushKeys {
  const pair = createECDH(CURVE)
  const publicKey = text(pair.generateKeys())
  // OpenSSL drops zeros at the front, and a key needs all its 32 bytes.
  const key = pair.getPrivateKey()
  return { publicKey, privateKey: text(Buffer.concat([Buffer.alloc(32 - key.length), key])) }
}

/** The push services of the browsers there are. The server sends to nowhere else, whatever a request says. */
const SERVICES = [/^fcm\.googleapis\.com$/, /^([\w-]+\.)*push\.services\.mozilla\.com$/, /^([\w-]+\.)*notify\.windows\.com$/, /^([\w-]+\.)*push\.apple\.com$/]

/** The subscription in what a browser sent, or null if it isn't one we could send to. */
export function readSubscription(sent: Record<string, unknown>): Subscription | null {
  const { endpoint, p256dh, auth } = sent
  if (typeof endpoint !== 'string' || typeof p256dh !== 'string' || typeof auth !== 'string') return null
  if (endpoint.length > 1_000 || !/^[\w-]{87}$/.test(p256dh) || !/^[\w-]{22}$/.test(auth)) return null
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !SERVICES.some(s => s.test(url.hostname))) return null
  try {
    // A point that isn't on the curve can't be encrypted for.
    const pair = createECDH(CURVE)
    pair.generateKeys()
    pair.computeSecret(bytes(p256dh))
  } catch {
    return null
  }
  return { endpoint: url.href, p256dh, auth }
}

/** The body of the request. `salt` and `sender` are made up for every message; the test gives the standard's own. */
export function encrypt(message: string, to: Pick<Subscription, 'p256dh' | 'auth'>, salt: Uint8Array = randomBytes(16), sender: PushKeys = makeKeys()): Buffer {
  const [theirs, ours] = [bytes(to.p256dh), bytes(sender.publicKey)]
  const pair = createECDH(CURVE)
  pair.setPrivateKey(bytes(sender.privateKey))
  const secret = Buffer.from(hkdfSync('sha256', pair.computeSecret(theirs), bytes(to.auth), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours]), 32))
  const key = Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: aes128gcm\0', 16))
  const nonce = Buffer.from(hkdfSync('sha256', secret, salt, 'Content-Encoding: nonce\0', 12))
  const cipher = createCipheriv('aes-128-gcm', key, nonce)
  const size = Buffer.alloc(4)
  size.writeUInt32BE(4096)
  // The 2 after the text says that nothing follows it.
  return Buffer.concat([salt, size, Buffer.from([ours.length]), ours, cipher.update(message, 'utf8'), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()])
}

const GOOD_FOR_S = 12 * 3600

/** Says who is sending, to the push service at `audience`. */
export function signature(audience: string, keys: PushKeys, site: string, now = Date.now()): string {
  const point = bytes(keys.publicKey)
  const key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: keys.privateKey, x: text(point.subarray(1, 33)), y: text(point.subarray(33)) } })
  const part = (o: object) => text(Buffer.from(JSON.stringify(o)))
  const said = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: audience, exp: Math.floor(now / 1000) + GOOD_FOR_S, sub: site })}`
  return `vapid t=${said}.${text(sign('sha256', Buffer.from(said), { key, dsaEncoding: 'ieee-p1363' }))}, k=${keys.publicKey}`
}

export interface Sending {
  keys: PushKeys
  /** The site's address, for a push service that wants to know who this is. */
  site: string
  /** How long the message is worth delivering, in seconds. A phone that is off for longer never gets it. */
  ttl: number
}

/** `gone`: the browser took its permission back or was removed, so there is nobody to send to any more. */
export type Sent = 'ok' | 'gone' | 'failed'

const TIMEOUT_MS = 8_000

export async function sendPush(to: Subscription, message: object, o: Sending, post: typeof fetch = fetch): Promise<Sent> {
  try {
    const res = await post(to.endpoint, {
      method: 'POST',
      headers: {
        Authorization: signature(new URL(to.endpoint).origin, o.keys, o.site),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(o.ttl),
        Urgency: 'high',
      },
      body: new Uint8Array(encrypt(JSON.stringify(message), to)),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (res.ok) return 'ok'
    if (res.status === 404 || res.status === 410) return 'gone'
    // The reason, for the operator's log. Never the address: having it is enough to send to it.
    console.warn(`alerts: ${new URL(to.endpoint).host} answered ${res.status}: ${(await res.text()).slice(0, 200)}`)
    return 'failed'
  } catch (err) {
    console.warn(`alerts: ${new URL(to.endpoint).host} could not be reached: ${err instanceof Error ? err.name : 'unknown'}`)
    return 'failed'
  }
}
