import type { Problem } from './health'
import type { LiveStore } from './store'

/**
 * Tells the operator when something needs them, through a Telegram bot, a
 * Discord webhook or a Slack webhook. Each problem is sent once, then again
 * every six hours for as long as it lasts.
 */

export interface AlertConfig {
  /** A Discord or Slack incoming webhook. */
  webhookUrl: string | null
  telegramToken: string | null
  telegramChat: string | null
}

const REPEAT_MS = 6 * 60 * 60_000

export const alertsConfigured = (c: AlertConfig) => c.webhookUrl != null || (c.telegramToken != null && c.telegramChat != null)

/** Sends to every configured channel. True if at least one took it. Never throws: an alert must not stop a payout. */
export async function deliver(c: AlertConfig, text: string): Promise<boolean> {
  const post = (url: string, body: unknown) =>
    fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8_000) }).then(
      r => r.ok,
      () => false,
    )
  const sends: Promise<boolean>[] = []
  if (c.webhookUrl) sends.push(post(c.webhookUrl, /(^|\.)slack\.com$/.test(new URL(c.webhookUrl).hostname) ? { text } : { content: text }))
  if (c.telegramToken && c.telegramChat) {
    sends.push(post(`https://api.telegram.org/bot${c.telegramToken}/sendMessage`, { chat_id: c.telegramChat, text, link_preview_options: { is_disabled: true } }))
  }
  return (await Promise.all(sends)).some(Boolean)
}

/** Sends each problem that hasn't been sent in the last six hours, as one message. Returns the ones sent. */
export async function alertOn(
  store: LiveStore,
  c: AlertConfig,
  problems: readonly Problem[],
  name: string,
  now: number,
  send: (c: AlertConfig, text: string) => Promise<boolean> = deliver,
): Promise<string[]> {
  if (!alertsConfigured(c)) return []
  const slot = Math.floor(now / REPEAT_MS)
  const fresh: Problem[] = []
  for (const p of problems) if (await store.claimAlert(`${p.id}:${slot}`)) fresh.push(p)
  if (fresh.length === 0) return []
  const text = [`Wicked ${name}`, ...fresh.map(p => `${p.urgent ? 'URGENT' : 'Note'}: ${p.text}`)].join('\n')
  if (await send(c, text.slice(0, 1_900))) return fresh.map(p => p.id)
  // Nobody got it: let the next tick try again.
  for (const p of fresh) await store.releaseAlert(`${p.id}:${slot}`)
  return []
}
