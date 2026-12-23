import { createServer, type Server } from 'node:http'
import { BN } from '@coral-xyz/anchor'
import { PUMP_PROGRAM_ID, PUMP_FEE_PROGRAM_ID, PUMP_SDK, bondingCurvePda, feeSharingConfigPda } from '@pump-fun/pump-sdk'
import { ExtensionType, MINT_SIZE, MintLayout, NATIVE_MINT, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { Keypair, PublicKey } from '@solana/web3.js'
import { afterEach, describe, expect, it } from 'vitest'
import { CoinReader, shareOf } from './coin-check'

/** What the chain has to say before a coin can be listed, read from accounts encoded the way pump.fun encodes them. */

let server: Server | null = null
afterEach(async () => {
  server?.closeAllConnections()
  await new Promise<void>(r => (server ? server.close(() => r()) : r()))
  server = null
})

type Account = { data: Buffer; owner: PublicKey }
const METADATA = new PublicKey('metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s')
const accounts = (name: 'offlinePumpProgram' | 'offlinePumpFeeProgram') => (PUMP_SDK as unknown as Record<string, { coder: { accounts: { encode(n: string, v: unknown): Promise<Buffer> } } }>)[name].coder.accounts

async function reader(chain: Map<string, Account>, status = 200) {
  server = createServer((req, res) => {
    let body = ''
    req.on('data', c => (body += c))
    req.on('end', () => {
      if (status !== 200) return res.writeHead(status).end('no')
      const { id, params } = JSON.parse(body) as { id: string; params: [string[]] }
      const value = params[0].map(a => {
        const x = chain.get(a)
        return x ? { data: [x.data.toString('base64'), 'base64'], owner: x.owner.toBase58(), lamports: 1, executable: false, rentEpoch: 0 } : null
      })
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, result: { context: { slot: 1 }, value } }))
    })
  })
  await new Promise<void>(r => server!.listen(0, '127.0.0.1', r))
  return new CoinReader(`http://127.0.0.1:${(server.address() as { port: number }).port}`)
}

const mintAccount = (): Account => {
  const data = Buffer.alloc(MINT_SIZE)
  MintLayout.encode({ mintAuthorityOption: 0, mintAuthority: PublicKey.default, supply: 10n ** 15n, decimals: 6, isInitialized: true, freezeAuthorityOption: 0, freezeAuthority: PublicKey.default }, data)
  return { data, owner: TOKEN_PROGRAM_ID }
}
const text = (s: string) => {
  const b = Buffer.alloc(4 + Buffer.byteLength(s))
  b.writeUInt32LE(Buffer.byteLength(s))
  b.write(s, 4)
  return b
}

async function coin(over: { name?: string; ticker?: string; curve?: Record<string, unknown>; sharing?: { admin: PublicKey; adminRevoked?: boolean; shareholders: { address: PublicKey; shareBps: number }[] } | 'missing' } = {}) {
  const mint = Keypair.generate().publicKey
  const creator = Keypair.generate().publicKey
  const chain = new Map<string, Account>([[mint.toBase58(), mintAccount()]])
  const metadata = PublicKey.findProgramAddressSync([Buffer.from('metadata'), METADATA.toBuffer(), mint.toBuffer()], METADATA)[0]
  chain.set(metadata.toBase58(), { owner: METADATA, data: Buffer.concat([Buffer.alloc(65), text((over.name ?? 'Sunk Cost').padEnd(32, '\0')), text((over.ticker ?? 'SUNK').padEnd(10, '\0'))]) })
  const n = new BN(1)
  const curve = {
    virtualTokenReserves: n, virtualQuoteReserves: n, realTokenReserves: n, realQuoteReserves: n, tokenTotalSupply: n, complete: false,
    creator: over.sharing ? feeSharingConfigPda(mint) : creator, isMayhemMode: false, isCashbackCoin: false, quoteMint: NATIVE_MINT, creatorFeeBps: new BN(0), canEditCreatorFee: false, isHolderReward: false, ...over.curve,
  }
  chain.set(bondingCurvePda(mint).toBase58(), { owner: PUMP_PROGRAM_ID, data: await accounts('offlinePumpProgram').encode('bondingCurve', curve) })
  if (over.sharing && over.sharing !== 'missing') {
    const { idl } = (PUMP_SDK as unknown as { offlinePumpFeeProgram: { idl: { types: { name: string; type: { variants?: { name: string }[] } }[] } } }).offlinePumpFeeProgram
    const active = idl.types.find(t => t.name === 'configStatus')!.type.variants!.find(v => /active/i.test(v.name))!.name
    const data = await accounts('offlinePumpFeeProgram').encode('sharingConfig', { bump: 1, version: 2, status: { [active]: {} }, mint, adminRevoked: false, ...over.sharing })
    chain.set(feeSharingConfigPda(mint).toBase58(), { owner: PUMP_FEE_PROGRAM_ID, data })
  }
  return { mint: mint.toBase58(), creator: creator.toBase58(), chain }
}

describe('a coin somebody wants to list', () => {
  it('isn’t from pump.fun just because somebody sent SOL to where its curve would be', async () => {
    const c = await coin()
    c.chain.set(bondingCurvePda(new PublicKey(c.mint)).toBase58(), { owner: PublicKey.default, data: Buffer.alloc(0) })
    expect((await (await reader(c.chain)).coin(c.mint)).problem).toMatch(/isn’t a pump\.fun coin/)
  })

  it('belongs to its creator while its fees are not split', async () => {
    const c = await coin()
    expect(await (await reader(c.chain)).coin(c.mint)).toEqual({ mint: c.mint, name: 'Sunk Cost', ticker: 'SUNK', owner: c.creator, split: null, problem: null })
  })

  it('belongs to the fee split’s admin once there is one, and says who gets what', async () => {
    const [admin, ours, other] = [Keypair.generate().publicKey, Keypair.generate().publicKey, Keypair.generate().publicKey]
    const c = await coin({ sharing: { admin, shareholders: [{ address: ours, shareBps: 7_000 }, { address: other, shareBps: 3_000 }] } })
    const facts = await (await reader(c.chain)).coin(c.mint)
    expect(facts).toMatchObject({ owner: admin.toBase58(), problem: null, split: { locked: false } })
    expect([shareOf(facts, ours.toBase58()), shareOf(facts, c.creator)]).toEqual([7_000, 0])
  })

  it('reads the name out of the mint itself on newer coins, which have no separate details', async () => {
    const c = await coin()
    for (const [address, account] of c.chain) if (account.owner.equals(METADATA)) c.chain.delete(address)
    const details = Buffer.concat([Buffer.alloc(64), text('Newer Coin'), text('NEW'), text('https://example.com'), Buffer.alloc(4)])
    // The mint, padded to the size of a token account, a byte for "this is a mint", then the extension: kind, length, value.
    const head = Buffer.alloc(165 - MINT_SIZE + 5)
    head[165 - MINT_SIZE] = 1
    head.writeUInt16LE(ExtensionType.TokenMetadata, 165 - MINT_SIZE + 1)
    head.writeUInt16LE(details.length, 165 - MINT_SIZE + 3)
    c.chain.set(c.mint, { owner: TOKEN_2022_PROGRAM_ID, data: Buffer.concat([mintAccount().data, head, details]) })
    expect(await (await reader(c.chain)).coin(c.mint)).toMatchObject({ name: 'Newer Coin', ticker: 'NEW', problem: null })
  })

  it('says when that split can never be changed again', async () => {
    const c = await coin({ sharing: { admin: Keypair.generate().publicKey, adminRevoked: true, shareholders: [{ address: Keypair.generate().publicKey, shareBps: 10_000 }] } })
    expect((await (await reader(c.chain)).coin(c.mint)).split?.locked).toBe(true)
  })

  it.each([
    ['a cashback coin', { curve: { isCashbackCoin: true } }, /cashback/],
    ['a holder-reward coin', { curve: { isHolderReward: true } }, /holder-reward/],
    ['a coin paired with something else', { curve: { quoteMint: Keypair.generate().publicKey } }, /isn’t paired with SOL/],
    ['a coin with no name', { name: '' }, /no readable name/],
    ['a coin whose fees belong to a program', { curve: { creator: PublicKey.findProgramAddressSync([Buffer.from('x')], PUMP_PROGRAM_ID)[0] } }, /belong to a program/],
  ])('refuses %s', async (_, over, why) => {
    const c = await coin(over)
    expect((await (await reader(c.chain)).coin(c.mint)).problem).toMatch(why)
  })

  it('refuses a wallet’s address, and a coin pump.fun didn’t make', async () => {
    const c = await coin()
    const r = await reader(c.chain)
    expect((await r.coin(c.creator)).problem).toMatch(/no coin at this address/)
    c.chain.delete(bondingCurvePda(new PublicKey(c.mint)).toBase58())
    expect((await r.coin(c.mint)).problem).toMatch(/isn’t a pump.fun coin/)
  })

  it('refuses a coin whose creator is nobody: it is from before pump.fun paid them, and anybody could claim it', async () => {
    const { mint, chain } = await coin({ curve: { creator: PublicKey.default } })
    expect(await (await reader(chain)).coin(mint)).toMatchObject({ owner: null, problem: expect.stringMatching(/before pump\.fun paid creators/) })
  })

  it('refuses a name nobody can see', async () => {
    const { mint, chain } = await coin({ name: '\u3164\u2800\u200b', ticker: '\u3164' })
    expect(await (await reader(chain)).coin(mint)).toMatchObject({ name: '', ticker: '', problem: expect.stringMatching(/no readable name/) })
  })

  it('never takes a silent or lagging RPC for an answer', async () => {
    const c = await coin({ sharing: 'missing' })
    await expect((await reader(c.chain)).coin(c.mint)).rejects.toThrow(/could not be read/)
    server!.closeAllConnections()
    server!.close()
    await expect((await reader(c.chain, 503)).coin(c.mint)).rejects.toThrow()
  })

  it('reads a hostile name as plain text, cut to size', async () => {
    const c = await coin({ name: `\u202Eevil\u0007${'x'.repeat(200)}`, ticker: '$$sunk' })
    const facts = await (await reader(c.chain)).coin(c.mint)
    expect(facts.name.length).toBeLessThanOrEqual(40)
    expect(facts.name).not.toMatch(/[\u202E\u0007]/)
    expect(facts.ticker).toBe('SUNK')
  })
})
