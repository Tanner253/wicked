import { createPublicKey, verify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { encrypt, makeKeys, readSubscription, sendPush, signature } from './web-push'

/** The worked example at the end of RFC 8291. */
const RFC = {
  text: 'When I grow up, I want to be a watermelon',
  to: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  sender: { publicKey: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8', privateKey: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' },
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
}
const device = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', ...RFC.to }

describe('a notification', () => {
  it('is encrypted as the standard’s own example is', () => {
    expect(encrypt(RFC.text, RFC.to, Buffer.from(RFC.salt, 'base64url'), RFC.sender).toString('base64url')).toBe(RFC.body)
  })

  it('is signed so that a push service can check it with the public key alone', () => {
    const keys = makeKeys()
    const now = Date.UTC(2026, 11, 24)
    const [, said, sig, k] = signature('https://push.example', keys, 'https://gotwicked.fun', now).match(/^vapid t=([\w-]+\.[\w-]+)\.([\w-]+), k=([\w-]+)$/)!
    expect(k).toBe(keys.publicKey)
    expect(JSON.parse(Buffer.from(said.split('.')[1], 'base64url').toString())).toEqual({ aud: 'https://push.example', exp: now / 1000 + 43_200, sub: 'https://gotwicked.fun' })
    const point = Buffer.from(k, 'base64url')
    const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } })
    expect(verify('sha256', Buffer.from(said), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'))).toBe(true)
  })

  it('says what became of it', async () => {
    const o = { keys: makeKeys(), site: 'https://gotwicked.fun', ttl: 60 }
    const answer = (status: number) => async () => new Response(null, { status })
    expect(await sendPush(device, {}, o, answer(201))).toBe('ok')
    expect(await sendPush(device, {}, o, answer(410))).toBe('gone')
    // Ours to fix, not a reason to forget everybody who asked for alerts.
    expect(await sendPush(device, {}, o, answer(403))).toBe('failed')
    expect(await sendPush(device, {}, o, async () => Promise.reject(new Error('down')))).toBe('failed')
  })
})

describe('what a browser sends to sign up', () => {
  it('is taken when it leads to a push service', () => {
    expect(readSubscription(device)).toEqual(device)
    for (const host of ['updates.push.services.mozilla.com', 'wns2-by3p.notify.windows.com', 'web.push.apple.com']) expect(readSubscription({ ...device, endpoint: `https://${host}/x` })).not.toBeNull()
  })

  it('is refused when it leads anywhere else', () => {
    for (const endpoint of [
      'http://fcm.googleapis.com/x',
      'https://fcm.googleapis.com:8443/x',
      'https://fcm.googleapis.com.evil.example/x',
      'https://evilpush.apple.com.example/x',
      'https://notnotify.windows.com/x',
      'https://a:b@fcm.googleapis.com/x',
      'https://169.254.169.254/latest',
      'https://localhost/x',
      'nonsense',
      7,
    ])
      expect(readSubscription({ ...device, endpoint })).toBeNull()
  })

  it('is refused when its key is no key', () => {
    expect(readSubscription({ ...device, p256dh: 'A'.repeat(87) })).toBeNull()
    expect(readSubscription({ ...device, auth: 'short' })).toBeNull()
    expect(readSubscription({})).toBeNull()
  })
})
