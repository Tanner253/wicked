const secrets = new Set<string>()

/** Never let these appear in errorText. Values too short to be a secret are ignored: they could be any word. */
export function hideSecrets(values: readonly (string | null | undefined)[]): void {
  for (const v of values) if (v && v.length >= 8) secrets.add(v)
}

/**
 * An error as text that is safe to log, store, or send to a scheduler or an
 * alert channel. RPC URLs carry the API key in their path or query, so every
 * URL is cut down to its origin, and the configured secrets are blanked out
 * wherever they appear, in case one is quoted some other way.
 */
export function errorText(err: unknown): string {
  let message = err instanceof Error ? err.message : String(err)
  for (const s of secrets) message = message.replaceAll(s, '[hidden]')
  return message.replace(/(https?:\/\/)(?:[^\s/@"']*@)?([^\s/?#"']+)[^\s"']*/g, '$1$2').slice(0, 400)
}
