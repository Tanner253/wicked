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
  /** Says holders get paid, so it stays off the page until real payouts are on. */
  paid?: true
}

const poster = (slug: string, title: string, ext: Meme['ext'], alt: string, paid?: true): Meme => ({ slug, title, ext, alt, width: 1080, height: 1350, ...(paid && { paid }) })

export const MEMES: Meme[] = [
  poster('john-wicked', 'John Wicked', 'png', 'A movie poster. A tall red candle in a black suit and tie. John Wicked. They took his stop loss. He bought back higher. Got wicked?'),
  poster('loss', 'Loss', 'png', 'A four-panel web comic drawn only in red candles: one, then two, then two, then one standing next to one lying down. Got wicked?'),
  poster('mona-lisa', 'Mona Lisa', 'jpg', 'The Mona Lisa with a red chart candle for a moustache. Holding since 1503. Never sold. Got wicked?'),
  poster('boss-fight', 'Boss fight', 'png', 'An old handheld game. A giant red candle against a small money bag. 3 AM Wick used stop hunt! It’s super effective! Got wicked?'),
  poster('ugly-sweater', 'Ugly sweater', 'jpg', 'A knitted Christmas sweater pattern with rows of red candles. Cozy in the red. Got wicked?'),
  poster('phone-text', 'U up?', 'png', 'A text on a very old phone. 3 AM wick: u up? You: no. Down 92%. Got wicked?'),
  poster('pop-art', 'Pop art', 'png', 'Nine bright pop art prints of the Mona Lisa, each with a candle moustache. Eight are red and one is green. Nine entries. One green. Got wicked?'),
  poster('captcha', 'Prove you’re human', 'png', 'A robot check: select all squares with a good entry. All nine show a buy at the exact top. If there are none, click average down. Got wicked?'),
  poster('wickies', 'Wickies', 'png', 'A cereal box. Wickies, part of a ruined breakfast. 92% less than before. A bowl of small red candles, and one green one. Got wicked?'),
  poster('his-entry', 'His entry', 'jpg', 'A cat stares up at a falling red candle that starts at a line marked his entry. Still looking at it. Got wicked?'),
  poster('great-wick', 'The Great Wick', 'png', 'A Japanese print of a giant wave with red candles for foam, about to land on a small boat marked me. The mountain far behind is break even. Got wicked?'),
  poster('dear-santa', 'Dear Santa', 'png', 'A letter. Dear Santa, I don’t want presents this year. I just want to get back to break even. I’ll sell this time. I promise. P.S. I will not sell. Got wicked?'),
  poster('cross-stitch', 'Home sweet bag', 'png', 'A framed cross-stitch of a little house, with red candles all around. Home is where the bag is. Got wicked?'),
  poster('red-or-green', 'Red or green', 'png', 'Take the green candle and you sell, sleep, and never think about it again. Take the red candle and I show you how deep the chart goes. Got wicked?'),
  poster('stop-loss', 'Stop loss', 'png', 'A chart where one long wick touches your stop loss exactly, you’re sold, and 11 minutes later the price is far higher. Got wicked?'),
  poster('trophy-plaque', 'Biggest loser', 'png', 'An engraved brass plaque with a trophy. World’s biggest loser, for being down the most, and holding. Prize: actual SOL. Got wicked? Get paid.', true),
  poster('downtown', 'Downtown', 'png', 'A city where every tower is a red candle, with one tiny green house marked me, before. Welcome to downtown. Got wicked?'),
  poster('old-computer', 'wick.exe', 'png', 'An old computer drowning in error windows. Your stop loss has performed an illegal operation and will be sold at the worst price. OK, or OK. Got wicked? Yes, or yes.'),
  poster('made-of-candles', 'Made of candles', 'jpg', 'The Mona Lisa made out of thousands of tiny chart candles. Painted with 5,580 candles. Still down. Got wicked?'),
  poster('scented-candle', 'Scented candle', 'png', 'A scented candle called Regret. Notes of burnt stop loss, cold sweat and hope. Burn time: 1 minute. Got wicked?'),
  poster('ransom-note', 'Ransom note', 'png', 'A ransom note in cut-out letters. We have your stop loss. You will never see that price again. Got wicked?'),
  poster('horoscope', 'Today’s horoscope', 'png', 'Today’s horoscope for all twelve signs. Nearly every one says got wicked. Gemini got wicked twice, Virgo saw it coming, Pisces is emotionally wicked.'),
  poster('still-waiting', 'Still waiting', 'jpg', 'A cat staring up into the dark. Still waiting for my entry. Got wicked?'),
  poster('comic', 'Wick!', 'png', 'A comic book page with a huge WICK! explosion. “My stop loss!” “It went back up without us!” Got wicked?'),
  poster('wicks', 'WICKS', 'png', 'A shark movie poster, but a giant red candle rises from the deep, its wick aimed at your stop loss. WICKS. Just when you thought it was safe to set a stop loss. Got wicked?'),
  poster('new-year', 'Same bag', 'png', 'Fireworks made of candles over a dark city. New year. Same bag. Got wicked?'),
  poster('front-page', 'Front page', 'png', 'The Daily Wick, final edition. Local trader buys the top again. “This time it’s different,” says same trader. Got wicked?'),
  poster('chalkboard', 'Lines', 'png', 'A chalkboard. I will not buy the top, written over and over. The last line says: ok I bought the top. Got wicked?'),
  poster('pearl-earring', 'Pearl earring', 'jpg', 'Girl with a Pearl Earring with a red chart candle for a moustache. Sold the other earring. Kept the bag. Got wicked?'),
  poster('tattoo', 'Tattoo', 'png', 'An old-school tattoo of a heart with a red candle through it and a banner that says long term. At least something is. Got wicked?'),
  poster('tier-list', 'Tier list', 'png', 'My trades, ranked. S tier holds only the one I sold early. A to D are empty. F is packed with red candles. Got wicked?'),
  poster('merry-wickmas', 'Merry Wickmas', 'png', 'A Christmas tree made of green chart candles, with a red candle for a trunk. Merry Wickmas. Got wicked?'),
  poster('deep-fried', 'Deep fried', 'jpg', 'The Laughing Cavalier, badly over-processed. Bro said “it’s long term” 4 years ago. Got wicked?'),
  poster('year-in-wicks', 'Your year in wicks', 'png', 'Your 2026 in wicks. 1,204 times you got wicked, more than 99% of holders. Top hour: 3 AM. Top mood: hope. Got wicked?'),
  poster('but-wait', 'But wait!', 'png', 'A loud TV shopping ad. Down bad? But wait! If you’re down the most, $WICK pays you in SOL! Not sold in stores. You haven’t sold either. Got wicked?', true),
  poster('departures', 'Departures', 'png', 'An airport board. The moon: delayed. My entry and break even: cancelled. The dip and the real dip: boarding. Lower: on time. Passengers must hold their bags at all times. Got wicked?'),
  poster('magazine', 'Volatile magazine', 'jpg', 'Girl with a Pearl Earring on the cover of Volatile magazine. Down 92% and radiant. What to wear to zero. 302 ways to say “it’s long term”. Got wicked?'),
  poster('crime-scene', 'Crime scene', 'jpg', 'A chalk outline of a candle behind police tape that says do not sell here. Evidence: the entry, the exit wound, one hope, spent. Got wicked?'),
  poster('iq-curve', 'The curve', 'png', 'The IQ curve meme. Both ends say got wicked. The middle says: it was a liquidity sweep of the range low into a higher time frame order block, so technically… Got wicked?'),
  poster('fridge-drawing', 'My dad’s chart', 'png', 'A child’s crayon drawing of a house for sale and a chart falling through the ground. My dads chart. He says its long term. Got wicked?'),
  poster('chess-problem', 'White to move', 'png', 'A chess board where a giant red candle runs down a whole file. White to move. It doesn’t matter. Got wicked?'),
  poster('hows-the-crypto', 'How’s the crypto?', 'jpg', 'Girl with a Pearl Earring, very close up, when someone asks “So how’s the crypto going?” Got wicked?'),
  poster('game-over', 'Game over', 'jpg', 'A game over screen over a cat looking up in the dark. Got wicked? The menu says: buy back higher, or quit (you won’t).'),
  poster('definition', 'Definition', 'png', 'A dictionary entry. Wicked, verb, past tense: when the price drops to your stop loss, takes your money, and goes straight back up. “I was right about the trade. I just got wicked.”'),
  poster('magic-show', 'The Great Wicko', 'png', 'An old magic show poster. The Great Wicko will make your money disappear before your very eyes, assisted by your own stop loss. No refunds. Got wicked?'),
  poster('mugshot', 'Mugshot', 'png', 'A police mugshot of a red candle, front and side, looking exactly the same. The 3 AM wick. 4,112 stop losses. No remorse. Got wicked?'),
  poster('starter-pack', 'Starter pack', 'png', 'The “it’s long term” starter pack. A phone checked 214 times today, coffee poured at 3 AM, “if it just does a 40x”, and sleep (not included). Got wicked?'),
  poster('the-dip', 'The dip', 'png', 'Six falling red candles labelled the dip, the dip, the real dip, ok, this is the dip, the dip (final) and dip_final_v2. Got wicked?'),
  poster('merit-badges', 'Merit badges', 'png', 'Six scout badges: bought the top, awake at 3 AM, averaged down nine times, did not look for a week, held through the whole thing, told nobody. Got wicked?'),
  poster('grave', 'Here lies', 'png', 'A gravestone between two red candles. Here lies my stop loss, 3:02 AM to 3:02 AM. It was exactly where they looked first. Got wicked?'),
  poster('teletext', 'Page 302', 'png', 'An old TV text page. Your coin: down 92%. Its team: away. Support: not found. Exit: see page 303. Page 303 does not exist. Got wicked?'),
  poster('bag-facts', 'Bag facts', 'png', 'A nutrition label. Serving size: all of it. Hope 4,000. Total cope 300%. Stop loss 0%. Sleep 0%. Not a significant source of profit. Got wicked?'),
  poster('advent-calendar', 'Red every day', 'png', 'An advent calendar with a red candle behind every open door. Three doors left. I know what’s in them. Got wicked?'),
  poster('therapist', 'Therapist', 'png', 'Therapist: and what do we do when we feel pain? Me: we average down. Therapist: no. Got wicked?'),
  poster('help-wanted', 'Help wanted', 'png', 'A newspaper ad. Help wanted: biggest loser. Must be down the most and still be holding. No experience in selling required. $WICK pays its most-down holders in SOL. Got wicked?', true),
  poster('chat', 'Two coins', 'png', 'Two chats. To every other coin: down 80%, never sold. It answers: lol. To $WICK, the same message. It answers: you’re in 1st place, check your wallet. Got wicked? Get paid.', true),
  poster('cave-painting', 'Cave painting', 'jpg', 'A cave painting of hunters with spears around a giant red candle. 30,000 BC. The first known hunt for the bottom. Got wicked?'),
  poster('birthday', 'Make a wish', 'png', 'A birthday cake with red chart candles on top. Make a wish. (It’s break even.) Got wicked?'),
  poster('blue-screen', 'Your bag crashed', 'png', 'A blue error screen with a sad face. Your bag ran into a problem and can’t recover. We’re just collecting some losses, then we’ll buy higher for you. Got wicked?'),
  poster('storybook', 'Bedtime story', 'png', 'An open book. Once upon a time, I was up 4x. The end. Got wicked?'),
  poster('mixtape', 'Mixtape', 'png', 'A cassette called Songs to hold bags to. Another One Bites the Dip. I Will Survive (Until Even). The Sound of Stop Losses. Got wicked?'),
  poster('wet-floor', 'Caution', 'png', 'A yellow caution sign with a slipping red candle. This floor is not a floor. Got wicked?'),
  poster('trolley', 'Trolley problem', 'png', 'The trolley problem. The wick is driving. The wick also has the lever. It can hit nothing, or your stop loss. It has gone round twice to be sure. Got wicked?'),
  poster('bingo', 'Bagholder bingo', 'png', 'Bagholder bingo, a four by four card with squares like bought the top, averaged down again, set a stop and got wicked, deleted the app, put the app back, and never sold.'),
  poster('patent', 'Patent', 'png', 'An old patent drawing of a candle. Device for removing stop losses. Figure 2 shows you, asleep. Got wicked?'),
  poster('lost', 'Lost', 'png', 'A lost poster with tear-off strips. One green candle. Last seen right before I bought. Answers to “we’re so back.” Got wicked?'),
  poster('much-wick', 'Much wick', 'jpg', 'Girl with a Pearl Earring with coloured Comic Sans words around her: wow, much wick, very down, such hold, many dip, so 3 AM. Got wicked?'),
  poster('up-or-down', 'Up or down?', 'jpg', 'The Mona Lisa’s face, giving nothing away, when someone asks “Wait, so are you up or are you down?” Got wicked?'),
  poster('no-ladders', 'Wicks and ladders', 'png', 'Snakes and ladders, but the snakes are red candles. The ladders were removed in an update. Got wicked?'),
  poster('receipt', 'Receipt', 'png', 'A receipt from the market. The top, the dip and the real dip cost $2,000. A lesson was free. You have $61. No refunds. Thank you for your liquidity. Got wicked?'),
  poster('manuscript', 'And lo', 'png', 'A medieval manuscript. And lo, at the third hour came the red wick, and it smote the stop losses. And when all were sold, the price rose again without them. Got wicked?'),
  poster('you-are-here', 'You are here', 'png', 'A chart that climbs and crashes. At the very top: you bought here. At the very bottom: you are here. Got wicked?'),
  poster('street-wall', 'Post no bags', 'png', 'A red candle sprayed on a brick wall. This wall had support on it. A sign says post no bags. Got wicked?'),
  poster('tarot', 'Tarot', 'png', 'Tarot card XIII, the wick, a red candle with rays around it. Upright: pain. Reversed: also pain. Got wicked?'),
  poster('cookies', 'This chart uses wicks', 'png', 'A cookie banner. This chart uses wicks to find your stop loss. Accept all, or accept all, but sadder. Reject is greyed out. Got wicked?'),
  poster('elevator', 'Going down', 'png', 'An elevator panel. 12: my entry. 5: break even. 1: the floor. B1: under the floor. B9, lit up: you are here. Got wicked?'),
  poster('buy-high', 'Buy high!', 'png', 'A bold red and black poster with slanted type. Buy high! Hold lower! Got wicked?'),
  poster('alerts', '3:07', 'png', 'A phone at 3:07. Price alert, 3:02 AM: down 61% in one minute. Stop loss filled, 3:02 AM: sold at the exact bottom. Price alert, 3:06 AM: back to where it was. Got wicked?'),
  poster('compass', 'Trader compass', 'png', 'A four-way compass from tells everyone to tells no one. Every single dot on it bought the top. Got wicked?'),
  poster('exam', 'See me after class', 'png', 'A test. A coin falls 80%, then goes up 80%. How much of your $100 is left? The answer “$100, we’re so back” is crossed out. $36. See me after class. Got wicked?'),
  poster('symphony', 'Symphony No. 3 AM', 'png', 'Sheet music where every note is a red candle, lower and lower. Symphony No. 3 AM in Red, for one holder. Got wicked?'),
  poster('cavalier', 'Still smiling', 'jpg', 'The Laughing Cavalier with a red chart candle for a moustache. Down 80%. Still smiling. Got wicked?'),
  poster('enhance', 'Enhance', 'jpg', 'Security camera zooming in on the Mona Lisa’s moustache. Enhance. Enhance. It’s a red candle. Got wicked?'),
  poster('iceberg', 'Iceberg', 'png', 'An iceberg. On top: buy low, sell high. Below, deeper and deeper: stop losses get hit, 3 AM candles, it only dumps after I buy, the chart can see me, I am the liquidity, I like it here. Got wicked?'),
  poster('color-test', 'Color test', 'png', 'A circle of coloured dots with a red candle hidden in it. If you can see the red candle, it’s yours now. Got wicked?'),
  poster('what-you-get', 'What you get', 'png', 'What you get for being down the most. Every other coin: a lesson. $WICK: SOL from the pot, if you’re the most down and never sold. Got wicked? Get paid.', true),
  poster('silent-film', 'Silent film', 'png', 'A silent film title card. “Quick, hide!” said the stop loss. But the wick already knew where it lived. Got wicked?'),
  poster('flex-card', 'Share your win', 'png', 'A trade card. Share your win! My one good idea, down 96.4%. Invested $2,000, worth now $72. Best day: before I bought. Got wicked?'),
  poster('pharaoh', 'Hieroglyphs', 'jpg', 'Egyptian hieroglyphs with red candles among them. Translation: he bought near the top of the pyramid. He said it was long term. He is still in there. Got wicked?'),
  poster('gps', 'Make a U-turn', 'png', 'A map with a route that only goes down from my entry. Make a U-turn back to break even. 4 years 2 months. You are on the fastest route down. Got wicked?'),
  poster('karaoke', 'Karaoke', 'png', 'A karaoke screen at sunset. I said I’d sell at two. I didn’t sell at two. Now I’m down by ninety-two. Repeat until liquidated. Got wicked?'),
  poster('postcard', 'Greetings', 'png', 'A postcard. Greetings from the bottom. Wish you were here. You will be. Got wicked?'),
  poster('flat-pack', 'Baghold', 'png', 'Furniture instructions for a product called Bäghöld. Exit not included. Step 4 takes 4 years. Parts left over: 1 hope. Got wicked?'),
  poster('pearl-stop-loss', 'Just use a stop loss', 'jpg', 'When someone says “just use a stop loss”: Girl with a Pearl Earring gives them a look. Got wicked?'),
  poster('command-line', 'Permission denied', 'png', 'A green terminal. Sell at top: the top was yesterday. Who am I: exit liquidity. Find profit: 0 results in 4 years. Get out: permission denied by hope. Got wicked?'),
  poster('grief', '5 stages', 'png', 'The 5 stages of grief. Denial: it’s just a wick. Anger: who is selling. Bargaining: break even and I’m out. Depression: I can’t look. Acceptance: bought more. Got wicked?'),
  poster('inkblot', 'Inkblot', 'png', 'An inkblot test. “What do you see?” “The top. I bought it.” Got wicked?'),
  poster('first-place', '1st at anything', 'png', 'First time I’ve been 1st at anything. A leaderboard with you in 1st place, down 83%. Most down when the round ends gets paid. Got wicked? Get paid.', true),
  poster('wick-line', 'Wick Line', 'png', 'A subway map. My entry, the dip, the real dip, support (closed), under support, zero. No trains back up, Monday to Sunday. Got wicked?'),
  poster('haiku', 'Haiku', 'png', 'A haiku under a red sun with a wick. Stop loss at the low. One wick came. It knew my name. Back up without me. Got wicked?'),
  poster('made-of-words', 'Made of words', 'jpg', 'Girl with a Pearl Earring made entirely of the words got wicked, typed over and over. Got wicked?'),
  poster('battery', '3%', 'png', 'My phone is at 3%. My bag is at 3%. Only one of them will be charged tonight. Got wicked?'),
  poster('safety-card', 'Safety card', 'png', 'An airline safety card. In the event of a wick: do not look. Save your own bag first. Your nearest exit was four years ago. Brace, then pretend it’s long term. Got wicked?'),
  poster('support', 'Strong support', 'png', 'One huge red candle falls through support, strong support, very strong support and the floor. Got wicked?'),
  poster('composition', 'Red, Red and Red', 'png', 'An abstract painting of black lines and coloured blocks that turn out to be red candles. Composition with Red, Red and Red. Oil on savings. Got wicked?'),
  poster('bad-luck', 'Bad luck', 'png', 'A board game card. Bad luck. Go to zero. Go directly to zero. Do not pass break even. Do not collect $200. Got wicked?'),
  poster('word-search', 'Word search', 'png', 'A word search. Find profit, exit, support, sleep, break even. They were never in there. Only got wicked is circled. Got wicked?'),
  poster('element', 'Wickium', 'png', 'A periodic table tile. Wk, Wickium. Highly unstable. Appears at 3 AM. Passes straight through stop losses. Got wicked?'),
  poster('dominoes', 'Just one small buy', 'png', 'Candles standing like dominoes, from tiny to huge. The first says “just one small buy”. The last says explaining it to the family at Christmas. Got wicked?'),
  poster('pie', 'Why I haven’t sold', 'png', 'A pie chart of why I haven’t sold. 3%: I believe in the tech. 97%: I’m down 97%. Got wicked?'),
  poster('connect-the-dots', 'Connect the dots', 'png', 'A children’s puzzle. The dots go up, then fall off a cliff. What did you make? Hint: it was your savings. Got wicked?'),
  poster('search', 'Search history', 'png', 'Search suggestions: why does my stop loss get hit first, can a chart see you, can a chart hold a grudge, is it a loss if I don’t look, jobs near me. Got wicked?'),
  poster('modern-art', 'Modern art', 'png', 'A framed painting of one red candle in a museum. My Portfolio, 2026. Red on black. On loan from my savings. Not for sale. Never was. Got wicked?'),
  poster('zoom-out', 'Zoom out', 'png', 'My chart, falling. My chart after I zoom out, falling for much longer. Got wicked?'),
  poster('life-of-a-trade', 'Life of a trade', 'png', 'A timeline. Minute 1, a quick scalp. Hour 1, a day trade. Day 3, a swing trade. Month 2, an investment. Year 2, a belief system. Year 30, an inheritance. Got wicked?'),
  poster('stop-sign', 'Stop loss sign', 'png', 'A stop sign that says stop loss. The small sign under it says ignored. Got wicked?'),
  poster('menu', 'Today’s menu', 'png', 'A menu. The dip, served falling. The real dip, same dip, a day later. Chef’s dip, the chef has never seen it this low. Soup of the day, your own tears. Got wicked?'),
  poster('the-plan', 'Today’s plan', 'png', 'Today’s plan: buy low, not done. Sell high, not done. Get wicked, done. Got wicked?'),
  poster('recipe', 'Homemade bag', 'png', 'A recipe for a homemade bag. Buy high. Let it sit. Add more. Let it sit. Do not open the app. Open the app. Serves: whoever sold to you. Got wicked?'),
  poster('mona-hands', 'Diamond hands', 'jpg', 'The Mona Lisa’s folded hands. Diamond hands. Since 1503. Got wicked?'),
  poster('certificate', 'Certificate', 'png', 'A certificate of achievement, proudly presented to you, for buying the exact top four times in one month. Signed, the wick. Zero refunds. Got wicked?'),
  poster('flatline', 'Still holding', 'png', 'A heart monitor for my bag goes flat. Time of death: 3:02 AM. Still holding. Got wicked?'),
  poster('get-paid', 'Get paid', 'jpg', 'The dynamite goes off and the tiny bagholder flies up with coins. Get paid.', true),
  poster('eye-chart', 'Eye test', 'png', 'An eye chart that spells got wicked? in shrinking letters, then: you bought the top again, and you are still zooming in to check. It has not moved.'),
  poster('weather', 'Tonight', 'png', 'A forecast for tonight: clear, with a 100% chance of wicks. The 3 AM candle has a very long wick. Got wicked?'),
  poster('progress', 'Recovering losses', 'png', 'A progress bar stuck at 3%. Getting you back to break even. Time remaining: about 11 years. The buttons are cancel and buy more. Got wicked?'),
  poster('venn', 'Venn', 'png', 'Two circles, people who buy the top and people who sell the low. Where they overlap: me. Got wicked?'),
  poster('cat-one-green', 'One green candle', 'jpg', 'A cat gazes up at a single green candle. One green candle. Please. Got wicked?'),
  poster('star-map', 'Light years', 'png', 'A star map. My entry and me are two stars, 4.2 light years apart. Got wicked?'),
  poster('book', 'The memoir', 'png', 'A book cover. How to lose 80% in 10 minutes. A step-by-step memoir. True story. Got wicked?'),
  poster('resume', 'Résumé', 'png', 'A bagholder’s résumé. Experience: holding, full time. Skills: buying the top, every time. Salary expectations: break even. References: my stop loss (deceased). Got wicked?'),
  poster('cavalier-not-a-loss', 'Only a loss if you sell', 'jpg', '“It’s only a loss if you sell,” says the smirking Laughing Cavalier. Got wicked?'),
  poster('field-guide', 'Know your candles', 'png', 'Know your candles. The doji can’t decide either. The hammer looks bullish, isn’t. The big green, you sold just before it. The wick, you’ve met. Got wicked?'),
  poster('fortune', 'Fortune', 'png', 'A fortune cookie slip among crumbs. A very long wick is about to enter your life. Lucky numbers: none. Got wicked?'),
  poster('scoreboard', 'Final score', 'png', 'A scoreboard. The wick 47, me 0. I play again tomorrow. I have a new strategy. Got wicked?'),
  poster('candle', 'The candle', 'png', 'The words got wicked? where the i is a red candle with a wick that runs off the top.'),
  poster('screen-time', 'Screen time', 'png', 'Your screen time was up 340% last week. Your portfolio was not. Got wicked?'),
  poster('poster', 'The poster', 'jpg', 'A giant stick of dynamite with a lit fuse and a tiny bagholder in its shadow. Got wicked?'),
]

/** For people making their own. */
export const MEME_PARTS: Meme[] = [
  { slug: 'candle-moustache', title: 'Candle moustache', ext: 'png', width: 1600, height: 320, alt: 'A red chart candle lying on its side, with a clear background.' },
  { slug: 'logo', title: 'Wicked logo', ext: 'png', width: 1000, height: 1000, alt: 'The Wicked logo: a red stick of dynamite with a lit fuse.' },
]

/** A practice run settles its rounds with a pretend pot, so its payouts count as off here. */
export const memesToShow = (config: { payoutsEnabled: boolean; practiceRun: boolean } | null) =>
  MEMES.filter(m => !m.paid || (config?.payoutsEnabled && !config.practiceRun))

export const memeFileName = (m: Meme) => `${MEME_PARTS.some(p => p.slug === m.slug) ? 'wicked' : 'got-wicked'}-${m.slug}.${m.ext}`
export const memeFull = (m: Meme) => `/memes/${memeFileName(m)}`
export const memeSmall = (m: Meme) => `/memes/${m.slug}-small.webp`
