import { JohnBack } from '@/components/john/JohnBack'
import { ScoreBoard } from './ScoreBoard'

const LISTS = [
  {
    title: 'The chart',
    rows: [
      ['Violet', 'Solid. Enjoy it.'],
      ['Red', 'Dynamite. Drops away as you step on it.'],
      ['Green', 'Rises. Jump on the way up to go further.'],
      ['Rugs', 'Pulled.'],
      ['Wicks', 'Hurdles, low bars, and a few that stab.'],
      ['Bears', 'Come the other way. Jump, or throw something.'],
      ['Sell walls', 'Clear them, or go through them.'],
    ],
  },
  {
    title: 'Moves',
    rows: [
      ['Vault', 'Jump at the last moment.'],
      ['Slide', 'Under anything that hangs.'],
      ['Wall kick', 'Jump again on the wall.'],
      ['Swing', 'Jump at a hanging fuse, jump to let go.'],
      ['Roll', 'Press down before a long landing.'],
      ['Throw', 'You start with three sticks. Ten small candles make another.'],
    ],
  },
  {
    title: 'Along the way',
    rows: [
      ['Diamond hands', 'Takes one hit.'],
      ['Cold wallet', 'Nothing gets in, for a while.'],
      ['Dead cat', 'Bounces once, in the air.'],
      ['Leverage', 'Doubles the score. The spark is levered too.'],
      ['Copium', 'The spark falls back.'],
      ['Weapons', 'Laser eyes, market buys, a hammer candle.'],
      ['Stop loss', 'Looks sensible. Isn’t.'],
    ],
  },
]

/** Under the game: how it works, and who lasted longest. */
export function RunGuide() {
  return (
    <div className="mx-auto max-w-7xl px-4 pt-12 sm:px-6">
      <p className="max-w-2xl text-lg text-ink-2">Every clean move pushes the spark back down the fuse. Every trip lets it closer. It never stops, and neither does the chart: get stuck and it leaves without you.</p>
      <div className="mt-10 grid gap-10 md:grid-cols-3 md:gap-8">
        {LISTS.map(list => (
          <section key={list.title} aria-label={list.title} className="border-t-2 border-accent pt-4">
            <h2 className="text-lg font-semibold">{list.title}</h2>
            <dl className="mt-3 grid grid-cols-[7.2rem_1fr] gap-x-4 gap-y-2 text-sm">
              {list.rows.map(([name, what]) => (
                <div key={name} className="contents">
                  <dt className="font-semibold">{name}</dt>
                  <dd className="text-ink-2">{what}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <ScoreBoard />
      <div className="mt-10 max-w-3xl space-y-3 text-sm text-ink-3">
        <JohnBack />
        <p>It’s only a game. It is free, and a score is worth exactly nothing by itself. While $WICK is past a $50k market cap, the week’s top three can win some SOL now and then, when the site says so and not otherwise. People look at the runs first and leave out what looks like a robot’s. A run started offline goes on the board but can’t win. A prize takes a public address and nothing else: never a wallet connection, a signature, a seed phrase or a key.</p>
        <p>The strip along the top is the real chart and pot, for something to look at. Nothing you do in a run changes either.</p>
        <p>Your runs stay in your browser unless you put one on the board. Then the board keeps the name it was saved under, that run, a random number your browser made up so that your next run is known to be yours, and a scrambled code of your internet connection so nobody can flood it. After the first, your better runs go up under the same name by themselves. A run that can win is kept key by key, for people to look at. That and an address left for a prize are never shown, and are deleted five weeks after the run.</p>
      </div>
    </div>
  )
}
