import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import config from '../../next.config'
import { BROWSER_HOSTS } from './hosts'

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(f => (f.isDirectory() ? files(join(dir, f.name)) : [join(dir, f.name)]))

describe('the security policy', () => {
  it('lets pages talk to every listed site and to no other', async () => {
    const rules = await config.headers!()
    const policy = rules.flatMap(r => r.headers).find(h => h.key === 'Content-Security-Policy')!.value
    expect(policy.split('; ').find(d => d.startsWith('connect-src'))).toBe(`connect-src 'self' ${BROWSER_HOSTS.join(' ')}`)
    expect(policy).toContain("object-src 'none'")
    expect(policy).not.toContain('unsafe-eval')
  })
  it('is not walked around by a fetch to an address written elsewhere in browser code', () => {
    const browser = files('src').filter(f => /\.tsx?$/.test(f) && !f.includes('.test.') && /^['"]use client['"]/.test(readFileSync(f, 'utf8')))
    expect(browser.length).toBeGreaterThan(20)
    for (const f of browser) expect(readFileSync(f, 'utf8'), f).not.toMatch(/fetch\(\s*[`'"]https?:/)
  })
})
