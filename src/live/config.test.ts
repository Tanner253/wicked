import { afterEach, describe, expect, it, vi } from 'vitest'

const MINT = '4BBnPCMP5Jd76sUreNEEQVCRq1VtseX3YVKXfoJTpump'

/** The settings as the server would read them with these variables set. */
async function read(vars: Record<string, string>) {
  vi.resetModules()
  for (const [k, v] of Object.entries({ NEXT_PUBLIC_TOKEN_MINT: MINT, PAYOUTS_ENABLED: 'true', ...vars })) vi.stubEnv(k, v)
  return (await import('./config')).liveConfig()!
}
afterEach(() => void vi.unstubAllEnvs())

describe('liveConfig', () => {
  it('takes an https RPC address, and a local one for trying things out', async () => {
    for (const url of ['https://mainnet.helius-rpc.com/?api-key=K', 'http://localhost:8899', 'http://127.0.0.1:8899']) {
      expect(await read({ SOLANA_RPC_URL: url })).toMatchObject({ rpcUrl: url, listingErrors: [], payoutsEnabled: true })
    }
  })

  it('refuses one without https, turns payouts off, and never repeats it: it holds the key', async () => {
    for (const url of ['mainnet.helius-rpc.com/?api-key=TOPSECRET', 'http://mainnet.helius-rpc.com/?api-key=TOPSECRET']) {
      const config = await read({ SOLANA_RPC_URL: url })
      expect(config).toMatchObject({ rpcUrl: null, payoutsEnabled: false })
      expect(config.listingErrors).toEqual([expect.stringContaining('https://')])
      expect(JSON.stringify(config)).not.toContain('TOPSECRET')
    }
  })

  it('holds the other addresses to the same rule', async () => {
    const config = await read({ JUPITER_API_URL: 'http://jupiter.example.com/TOPSECRET/swap', ALERT_WEBHOOK_URL: 'hooks.example.com/TOPSECRET' })
    expect(config.payoutsEnabled).toBe(false)
    expect(config.listingErrors).toEqual([expect.stringMatching(/^JUPITER_API_URL/), expect.stringMatching(/^ALERT_WEBHOOK_URL/)])
    expect(JSON.stringify(config)).not.toContain('TOPSECRET')
  })

  it('says nothing about one that isn’t set yet', async () => {
    expect((await read({})).listingErrors).toEqual([])
  })
})
