import { getLiveUniverse } from '@/data/live-universe'
import { Music } from '@/game/music'
import { Synth } from '@/game/synth'
import { saying, tuneOf, type Tune } from './tune'

/**
 * The game's band, playing for the rest of the site. What it plays is the live
 * market (tune.ts). Fetched when somebody first switches the music on.
 */

/** About half as loud as in the game: people are reading. */
const LEVEL = 0.32
/** How often it is told to go on. The band plays a tenth of a second ahead. */
const TICK_MS = 40
const LOOK_MS = 1_000
/** A price that goes back and forth doesn't change the tune each time. */
const STAY_MS = 20_000
/** For how long everybody holds their breath at 0:00. */
const BREATH_S = 1.8
/** Working out the instruments: this long at a time. */
const STOCK_MS = 8

export class SiteBand {
  private readonly synth: Synth
  private readonly music: Music
  private wanted = false
  private hushed = false
  private sounding = false
  private timer = 0
  private sleep = 0
  private tune: Tune | null = null
  private round = 0
  private lookedAt = 0
  private turnedAt = 0

  constructor(
    private readonly ear: AudioContext,
    private readonly tell: (tune: Tune | null) => void,
  ) {
    this.synth = new Synth(ear)
    this.synth.out.gain.value = 0
    this.music = new Music(this.synth)
    document.addEventListener('visibilitychange', () => this.settle())
  }

  play(on: boolean) {
    this.wanted = on
    this.settle()
  }

  /** Something else on the page is making a sound. */
  hush(on: boolean) {
    this.hushed = on
    this.settle()
  }

  private settle() {
    const sounds = this.wanted && !this.hushed && !document.hidden
    if (sounds === this.sounding) return
    this.sounding = sounds
    const { ear } = this
    const { gain } = this.synth.out
    gain.cancelScheduledValues(ear.currentTime)
    gain.setTargetAtTime(sounds ? LEVEL : 0, ear.currentTime, sounds ? 0.4 : 0.07)
    clearTimeout(this.sleep)
    clearInterval(this.timer)
    if (sounds) {
      ear.resume().catch(() => {})
      this.lookedAt = 0
      this.timer = window.setInterval(() => this.go(), TICK_MS)
    } else {
      this.music.stop()
      this.tune = null
      this.tell(null)
      this.sleep = window.setTimeout(() => void ear.suspend(), 500)
    }
  }

  private go() {
    if (this.ear.state !== 'running') return
    const { synth } = this
    // The guitar is the last of the band's instruments; what comes after it is the game's.
    for (const until = performance.now() + STOCK_MS; !synth.has('guitar'); synth.stock()) if (performance.now() > until) return
    const now = performance.now()
    if (now - this.lookedAt >= LOOK_MS) {
      this.lookedAt = now
      this.look(now)
    }
    if (this.tune) this.music.play({ fast: this.tune.fast * 0.5, streak: 0, near: this.tune.near, busy: false, far: false })
  }

  private look(now: number) {
    const market = getLiveUniverse().market
    if (!market) return
    const next = tuneOf(market)
    const { tune } = this
    if (!tune) {
      this.music.top(next.phase)
      this.turnedAt = now
    } else {
      if (market.round !== this.round) this.music.hold(BREATH_S)
      if (next.phase !== tune.phase) {
        // It has only just changed. A payout doesn't wait.
        if (next.phase !== 'euphoria' && now - this.turnedAt < STAY_MS) [next.phase, next.word] = [tune.phase, tune.word]
        else {
          this.music.turn(next.phase)
          this.turnedAt = now
        }
      }
    }
    this.round = market.round
    this.tune = next
    if (!tune || saying(next) !== saying(tune)) this.tell(next)
  }
}
