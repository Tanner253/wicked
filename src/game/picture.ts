import { CARD, LINES, cardArt, factsOf, scoreSize, type Shared } from './card'
import { INK } from './prints'
import { rankFor } from './words'

export { cardId } from './card'

/** The picture of a run, made in the browser so it can go into the post itself. */
export async function drawCard(shared: Shared, font: string, mono: string, home: string): Promise<Blob | null> {
  const art = new Image()
  art.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cardArt(shared))}`
  await art.decode()
  const canvas = document.createElement('canvas')
  canvas.width = CARD.w
  canvas.height = CARD.h
  const g = canvas.getContext('2d')
  if (!g) return null
  g.drawImage(art, 0, 0, CARD.w, CARD.h)
  const put = (text: string, x: number, y: number, size: number, weight: number, ink: string, face = font, tight = 0) => {
    g.font = `${weight} ${size}px ${face}`
    g.letterSpacing = `${tight}px`
    g.fillStyle = ink
    g.fillText(text, x, y)
  }
  const { title, score, facts, foot } = LINES
  put('got wicked?', title.x, title.y, title.size, 800, INK.cream, font, -3)
  put(shared.score.toLocaleString('en-US'), score.x, score.y, scoreSize(shared.score), 800, INK.cream, font, -5)
  factsOf(shared, rankFor(shared.candles)).forEach((line, i) => put(line, facts.x, facts.y + i * facts.gap, facts.size, 600, '#c3baa8'))
  put(`John Wicked · ${home}/run`, foot.x, foot.y, foot.size, 400, '#8e877b', mono)
  return new Promise(done => canvas.toBlob(done, 'image/png'))
}
