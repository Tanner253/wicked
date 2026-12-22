/** A post-to-X link. Opens X's composer prefilled; nothing is sent until the user posts. */
export function xIntent(text: string, url: string): string {
  return `https://x.com/intent/post?${new URLSearchParams({ text, url })}`
}
