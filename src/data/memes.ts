/**
 * The meme gallery, best first. Files live in public/memes: `got-wicked-<slug>`
 * is the full picture people copy, save and share, `<slug>-small.webp` the
 * 640 px preview the page shows. The full files carry the name people save
 * them under, because Vercel sends each file's own name and that beats the
 * link's `download` name. They are made by marketing/source, outside the app.
 */
export interface Meme {
  slug: string
  /** The name people see. */
  title: string
  /** What the picture shows and says, for anyone who can't see it. */
  alt: string
  ext: 'png' | 'jpg'
  width: number
  height: number
  /** Says holders get paid, so it stays off the page until payouts are on. */
  paid?: true
}

const poster = (slug: string, title: string, ext: Meme['ext'], alt: string, paid?: true): Meme => ({ slug, title, ext, alt, width: 1080, height: 1350, ...(paid && { paid }) })

export const MEMES: Meme[] = [
  poster('mona-lisa', 'Mona Lisa', 'jpg', 'The Mona Lisa with a red chart candle for a moustache. Holding since 1503. Never sold. Got wicked?'),
  poster('his-entry', 'His entry', 'jpg', 'A cat stares up at a falling red candle that starts at a line marked his entry. Still looking at it. Got wicked?'),
  poster('stop-loss', 'Stop loss', 'png', 'A chart where one long wick touches your stop loss exactly, you’re sold, and 11 minutes later the price is far higher. Got wicked?'),
  poster('definition', 'Definition', 'png', 'A dictionary entry. Wicked, verb, past tense: when the price drops to your stop loss, takes your money, and goes straight back up. “I was right about the trade. I just got wicked.”'),
  poster('the-dip', 'The dip', 'png', 'Six falling red candles labelled the dip, the dip, the real dip, ok, this is the dip, the dip (final) and dip_final_v2. Got wicked?'),
  poster('pearl-earring', 'Pearl earring', 'jpg', 'Girl with a Pearl Earring with a red chart candle for a moustache. Sold the other earring. Kept the bag. Got wicked?'),
  poster('chat', 'Two coins', 'png', 'Two chats. To every other coin: down 80%, never sold. It answers: lol. To $WICK, the same message. It answers: you’re in 1st place, check your wallet. Got wicked? Get paid.', true),
  poster('candle', 'The candle', 'png', 'The words got wicked? where the i is a red candle with a wick that runs off the top.'),
  poster('bingo', 'Bagholder bingo', 'png', 'Bagholder bingo, a four by four card with squares like bought the top, averaged down again, set a stop and got wicked, deleted the app, put the app back, and never sold.'),
  poster('pearl-stop-loss', 'Just use a stop loss', 'jpg', 'When someone says “just use a stop loss”: Girl with a Pearl Earring gives them a look. Got wicked?'),
  poster('you-are-here', 'You are here', 'png', 'A chart that climbs and crashes. At the very top: you bought here. At the very bottom: you are here. Got wicked?'),
  poster('alerts', '3:07', 'png', 'A phone at 3:07. Price alert, 3:02 AM: down 61% in one minute. Stop loss filled, 3:02 AM: sold at the exact bottom. Price alert, 3:06 AM: back to where it was. Got wicked?'),
  poster('first-place', '1st at anything', 'png', 'First time I’ve been 1st at anything. A leaderboard with you in 1st place, down 83%. Most down when the round ends gets paid. Got wicked? Get paid.', true),
  poster('support', 'Strong support', 'png', 'One huge red candle falls through support, strong support, very strong support and the floor. Got wicked?'),
  poster('pie', 'Why I haven’t sold', 'png', 'A pie chart of why I haven’t sold. 3%: I believe in the tech. 97%: I’m down 97%. Got wicked?'),
  poster('cavalier', 'Still smiling', 'jpg', 'The Laughing Cavalier with a red chart candle for a moustache. Down 80%. Still smiling. Got wicked?'),
  poster('zoom-out', 'Zoom out', 'png', 'My chart, falling. My chart after I zoom out, falling for much longer. Got wicked?'),
  poster('the-plan', 'Today’s plan', 'png', 'Today’s plan: buy low, not done. Sell high, not done. Get wicked, done. Got wicked?'),
  poster('get-paid', 'Get paid', 'jpg', 'The dynamite goes off and the tiny bagholder flies up with coins. Get paid.', true),
  poster('mona-hands', 'Diamond hands', 'jpg', 'The Mona Lisa’s folded hands. Diamond hands. Since 1503. Got wicked?'),
  poster('weather', 'Tonight', 'png', 'A forecast for tonight: clear, with a 100% chance of wicks. The 3 AM candle has a very long wick. Got wicked?'),
  poster('cat-one-green', 'One green candle', 'jpg', 'A cat gazes up at a single green candle. One green candle. Please. Got wicked?'),
  poster('cavalier-not-a-loss', 'Only a loss if you sell', 'jpg', '“It’s only a loss if you sell,” says the smirking Laughing Cavalier. Got wicked?'),
  poster('poster', 'The poster', 'jpg', 'A giant stick of dynamite with a lit fuse and a tiny bagholder in its shadow. Got wicked?'),
]

/** For people making their own. */
export const MEME_PARTS: Meme[] = [
  { slug: 'candle-moustache', title: 'Candle moustache', ext: 'png', width: 1600, height: 320, alt: 'A red chart candle lying on its side, with a clear background.' },
  { slug: 'logo', title: 'Wicked logo', ext: 'png', width: 1000, height: 1000, alt: 'The Wicked logo: a red stick of dynamite with a lit fuse.' },
]

export const memeFileName = (m: Meme) => `${MEME_PARTS.some(p => p.slug === m.slug) ? 'wicked' : 'got-wicked'}-${m.slug}.${m.ext}`
export const memeFull = (m: Meme) => `/memes/${memeFileName(m)}`
export const memeSmall = (m: Meme) => `/memes/${m.slug}-small.webp`
