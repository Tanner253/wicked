import { sol } from './format'

/** A post-to-X link. Opens X's composer prefilled; nothing is sent until the user posts. */
export function xIntent(text: string, url: string): string {
  return `https://x.com/intent/post?${new URLSearchParams({ text, url })}`
}

/** What a holder posts about their own payout: the words, the round's page and the card of the place they were paid. */
export function myWin(page: string, ticker: string, round: number, win: { place: number; sol: number }) {
  return {
    text: `Got wicked, got paid: ${sol(win.sol)} SOL from the $${ticker} pot in round ${round}.`,
    url: `${page}/payouts/${round}`,
    picture: `${page}/payouts/${round}/card/${win.place}`,
  }
}
