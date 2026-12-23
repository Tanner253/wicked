import { AT_REST, Music, note } from './music'
import { Synth } from './synth'
import type { GameEvent, Item, PhaseId, Skin, Trick } from './types'

/** What the game sounds like. Nothing plays until the first tap, and never while muted. */

/** Five notes that go with whatever the band is doing. */
const SCALE = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22]
const step = (n: number) => SCALE[Math.max(0, Math.min(SCALE.length - 1, n))]
/** The same thing twice in a row never sounds quite the same. */
const about = (rate: number, by = 0.06) => rate * (1 + (Math.random() * 2 - 1) * by)
/** Where the notes of the tricks begin: D, over the band. */
const D4 = 293.66
type Of<K extends GameEvent['type']> = Extract<GameEvent, { type: K }>

export class Sound {
  private synth: Synth | null = null
  private music: Music | null = null
  private fuse: AudioBufferSourceNode | null = null
  private hiss: GainNode | null = null
  /** What the hiss was last told, so that it isn't told again on every frame. */
  private hissing = 0
  private dots = 0
  private dotAt = 0
  /** When the last note for a trick was. Several at once are played one after the other. */
  private paidAt = 0
  private brokeAt = 0

  constructor(
    public muted: boolean,
    /** Something else to play on, to hear it without a speaker. */
    private readonly make: () => Synth | null = Synth.make,
  ) {}

  /** The synth, while it can be heard. */
  private get live(): Synth | null {
    return this.synth && !this.muted && this.synth.on ? this.synth : null
  }

  /** Must be called from a tap or a key press, or the browser keeps it silent. */
  wake() {
    if (this.muted) return
    if (!this.synth) {
      const synth = (this.synth = this.make())
      if (!synth) return
      this.music = new Music(synth)
    }
    void this.synth?.ctx.resume()
  }

  /** The fuse, always burning somewhere behind. */
  private light(s: Synth) {
    const src = s.ctx.createBufferSource()
    src.buffer = s.take('fuse').buffer
    src.loop = true
    this.fuse = src
    this.hiss = s.ctx.createGain()
    this.hiss.gain.value = 0
    src.connect(this.hiss).connect(s.out)
    src.start()
  }

  mute(on: boolean) {
    this.muted = on
    if (on) void this.synth?.ctx.suspend()
    else this.wake()
  }

  /** All of it stops: nobody is playing. */
  sleep() {
    this.music?.stop()
    this.quiet()
  }

  /** The fuse stops hissing. The music doesn't mind. */
  private quiet() {
    this.burn(0, 0.03)
  }

  /** The nearer, the louder, and a little higher. */
  private burn(loud: number, soon: number) {
    if (!this.hiss || !this.synth || Math.abs(loud - this.hissing) < (loud ? 0.004 : 1e-9)) return
    this.hissing = loud
    const t = this.synth.ctx.currentTime
    this.hiss.gain.setTargetAtTime(loud, t, soon)
    this.fuse!.playbackRate.setTargetAtTime(0.9 + loud, t, 0.2)
  }

  destroy() {
    void this.synth?.ctx.close()
    this.synth = null
  }

  /** Past the old best. */
  cheer() {
    const s = this.live
    if (!s) return
    const t = s.ctx.currentTime
    this.music!.duck(0.5, 0.5)
    for (const [i, n] of [0, 7, 12, 15, 19, 24].entries()) s.sing('guitar', t + i * 0.055, note(n, D4), 0.22, { long: 1.1 })
    s.sing('bell', t + 0.33, note(12, D4), 0.26)
  }

  /** A new stretch begins: its own bass line on the next beat, and a sting for the ones that matter. */
  phase(id: PhaseId, quietly = false) {
    const { music } = this
    if (!music) return
    if (quietly) return music.top(id)
    const s = this.live
    // In the first moments of a run it is only the picture catching up with the course.
    if (!s || !music.settled) {
      music.phase = id
      return
    }
    const t = s.ctx.currentTime
    const on = music.turn(id)
    if (id === 'crash') {
      // Somebody pressed something: it goes at once, and the floor is a long way down.
      music.hold(Math.max(0.3, on - t))
      s.slide(t, 940, 58, 0.62, 0.2, 'sawtooth', 1500)
      s.play('blast', t + 0.02, 0.5, { rate: 1.2 })
      return
    }
    // The brush is drawn up to the beat, and the beat is struck.
    s.hush(t, on - t + 0.12, 900, 0.07, 'bandpass', 3000, Math.max(0.05, on - t))
    s.sing('bell', on, id === 'bull' ? D4 * 1.5 : D4, 0.24)
    if (id === 'night' || id === 'thin') return
    if (id === 'bull') for (const [i, n] of [0, 4, 7, 12].entries()) s.sing('guitar', on - 0.18 + i * 0.06, note(n, D4), 0.24)
    else if (id === 'bear') s.play('growl', on, 0.42, { rate: 0.72 })
    else if (id === 'margin') s.play('slam', on, 0.5, { rate: 0.8 })
    else for (const n of [0, 7, 12]) s.sing('guitar', on + n * 0.0015, note(n, D4 / 2), 0.17, { long: 0.9 })
  }

  /** Once a frame while running: the beat, and how close the spark sounds. */
  beat(fuse: number, fast: number, leverage: number, streak: number) {
    const s = this.live
    if (!s) return
    s.stock()
    // The very first time, the band is still tuning up for a moment.
    if (!s.has('guitar')) return
    if (!this.hiss && s.has('fuse')) this.light(s)
    this.burn(0.03 + 0.3 * Math.max(0, 1 - fuse / 0.6) ** 2, 0.08)
    this.music!.play({ fast, streak, near: Math.max(0, Math.min(1, 1.25 - fuse * 2.5)), busy: leverage > 1, far: false })
  }

  /** Once a frame between runs and while paused: the band plays on, from the next room. */
  idle() {
    const s = this.live
    if (!s) return
    s.stock()
    this.quiet()
    if (s.has('guitar')) this.music!.play(AT_REST)
  }

  on(e: GameEvent) {
    const s = this.live
    if (!s) return
    const t = s.ctx.currentTime
    const music = this.music!
    switch (e.type) {
      case 'jump':
        s.play('swish', t, 0.13, { rate: about(1.8, 0.1) })
        s.play('heel', t, 0.16, { rate: about(1.25) })
        break
      case 'land':
        s.play('heel', t, Math.min(0.5, 0.1 + e.v / 4_200), { rate: about(1.12 - e.v / 5_000) })
        s.play('scuff', t, Math.min(0.14, e.v / 9_000), { rate: about(1.4, 0.1), long: 0.09 })
        break
      case 'hard':
        s.play('slam', t, 0.34, { rate: about(1.25), cut: 1400 })
        s.play('scuff', t + 0.03, 0.16, { rate: 0.9 })
        break
      case 'bump':
        s.play('slam', t, 0.26, { rate: about(1.7), long: 0.2, cut: 1800 })
        break
      case 'clamber':
      case 'mantle':
        s.play('scuff', t, 0.13, { rate: about(1.1) })
        s.play('heel', t + 0.07, 0.24, { rate: about(1) })
        break
      case 'dive':
        s.play('swish', t, 0.2, { rate: about(1.35) })
        s.slide(t, 380, 150, 0.12, 0.05, 'sine')
        break
      case 'grab':
        // A hand on a rope, and the rope taking the weight.
        s.play('brush', t, 0.2, { rate: about(0.8) })
        s.slide(t + 0.03, about(178), 131, 0.16, 0.05, 'sawtooth', 700)
        break
      case 'cat':
        this.bounce(s, t)
        break
      case 'spring':
        music.duck(0.35, 0.4)
        for (const i of [0, 1, 2]) this.bounce(s, t + i * 0.085, i * 5)
        s.play('pop', t, 0.4, { rate: 0.8 })
        break
      case 'snag':
        // The rope goes tight, and for a moment there is nothing else.
        music.hold(0.62)
        s.play('crack', t, 0.4, { rate: 0.8 })
        s.sing('bass', t, note(-5), 0.38)
        s.slide(t, 92, 247, 0.24, 0.2, 'triangle')
        s.slide(t + 0.02, 184, 497, 0.26, 0.08, 'sawtooth', 1400)
        s.play('swish', t + 0.12, 0.3, { rate: 0.55 })
        break
      case 'god':
        music.hold(0.7)
        s.play('blast', t, 0.5, { rate: 1.25 })
        s.slide(t, 98, 588, 0.6, 0.13, 'sawtooth', 1500)
        s.hush(t, 0.7, 700, 0.14, 'bandpass', 3000, 0.45)
        for (const [i, n] of [0, 4, 7, 12].entries()) s.sing('guitar', t + 0.06 + i * 0.05, note(n, D4), 0.24)
        break
      case 'climb':
        // Straight up the side of the big one: six quick steps, each a little higher.
        for (let i = 0; i < 6; i++) {
          s.play('heel', t + i * 0.085, 0.24, { rate: 1.05 * 2 ** (i / 7) })
          s.sing('mallet', t + i * 0.085, note(step(i), D4), 0.13)
        }
        s.slide(t, 147, 588, 0.55, 0.06, 'triangle')
        break
      case 'wicked':
        // The big one goes off. For a moment there is nothing else, and then a chord that says how high he is.
        music.hold(1.1)
        s.play('blast', t, 0.66, { rate: 0.72 })
        s.play('blast', t + 0.05, 0.4, { rate: 1.3 })
        s.slide(t + 0.04, 73, 880, 0.9, 0.13, 'sawtooth', 1900)
        s.hush(t, 0.9, 500, 0.15, 'bandpass', 3400, 0.6)
        for (const [i, n] of [0, 7, 12, 16].entries()) s.sing('guitar', t + 0.16 + i * 0.06, note(n, D4), 0.26, { long: 1.2 })
        for (const [i, n] of [12, 19, 24].entries()) s.sing('bell', t + 0.5 + i * 0.09, note(n, D4), 0.13, { long: 1.4 })
        break
      case 'sober':
        // What went up.
        music.duck(0.35, 0.7)
        s.slide(t, 440, 82, 0.6, 0.13, 'triangle')
        s.sing('bass', t + 0.52, note(-12), 0.36)
        s.play('slam', t + 0.54, 0.2, { rate: 0.8, cut: 900 })
        break
      case 'save':
        music.hold(0.66)
        s.play('glass', t, 0.3, { rate: 0.8 })
        s.play('swish', t, 0.34, { rate: 0.5 })
        for (const [i, n] of [0, 7, 12, 19].entries()) s.sing('bell', t + i * 0.07, note(n, D4), 0.2, { long: 1.4 })
        break
      case 'trick':
        this.trick(s, t, e)
        break
      case 'tread':
        // The head it lands on, and a note that climbs with every one in the row.
        s.play('slam', t, 0.3, { rate: about(1.5), long: 0.16, cut: 2200 })
        s.play(e.skin === 'bear' ? 'growl' : 'paper', t, e.skin === 'bear' ? 0.15 : 0.13, { rate: about(1.6), long: 0.16 })
        s.sing('mallet', t, note(12 + step(e.row - 1), D4), 0.26)
        s.sing('guitar', t, note(step(e.row - 1), D4), 0.24, { long: 0.35 })
        break
      case 'chain':
        this.liquidated(s, t, e.n)
        break
      case 'jolt':
        music.duck(0.4, 0.2)
        s.play('slam', t, e.last ? 0.66 : 0.52, { rate: (e.last ? 0.8 : 1) * 2 ** (-e.n / 12) })
        if (e.last) {
          // The door, and the lock on it.
          s.play('rack', t + 0.13, 0.34, { rate: 0.6 })
          s.sing('bell', t + 0.02, D4 / 2, 0.24)
        }
        break
      case 'boom':
        this.boom(s, t, e)
        break
      case 'smash':
        this.smash(s, t, e)
        break
      case 'hit':
        this.hit(s, t, e)
        break
      case 'fire':
        this.fire(s, t, e.kind)
        break
      case 'empty':
        s.play('click', t, 0.55, { rate: about(1.05) })
        break
      case 'item':
        this.item(s, t, e.kind)
        break
      case 'touch':
        if (e.kind === 'red') {
          // It fizzes, then goes off a moment later.
          s.hush(t, 0.26, 3600, 0.06, 'bandpass')
          s.play('pop', t + 0.27, 0.24, { rate: about(0.95) })
        } else if (e.kind === 'green') {
          s.slide(t, 147, 440, 0.26, 0.09, 'triangle')
          s.play('swish', t, 0.12, { rate: 0.9 })
        } else if (e.kind === 'rug') s.play('swish', t, 0.3, { rate: about(0.95) })
        break
      case 'dead':
        this.gone(s, t)
    }
  }

  // ----------------------------------------------------------------- what he does

  /** Two notes for a trick, higher the longer the streak: when several come at once, one after the other. */
  private pay(s: Synth, t: number, streak: number, loud = 0.15) {
    const at = Math.max(t, Math.min(t + 0.26, this.paidAt + 0.065))
    this.paidAt = at
    const n = step(streak - 1)
    s.sing('mallet', at, note(n, D4), loud)
    s.sing('mallet', at + 0.06, note(n + 7, D4), loud * 0.7)
  }

  private trick(s: Synth, t: number, { trick, streak }: { trick: Trick; streak: number }) {
    if (trick === 'hop' || trick === 'leap') return
    if (trick === 'kick') {
      // A foot on a wall, and nothing more: he can do better.
      s.play('slam', t, 0.34, { rate: about(1.36), long: 0.18 })
      s.play('scuff', t, 0.14, { rate: about(1.3), long: 0.09 })
      return
    }
    if (trick === 'breakout') {
      // Everything stops. The foot. Two notes, going up.
      this.music!.hold(0.3)
      s.play('slam', t, 0.42, { rate: about(1.12, 0.03) })
      s.play('crack', t, 0.2, { rate: 0.9 })
      for (const [at, n] of [[0.1, 7], [0.2, 12]] as const) {
        s.sing('guitar', t + at, note(n, D4), 0.32, { long: 0.6 })
        s.sing('mallet', t + at, note(n + 12, D4), 0.16)
      }
      return
    }
    if (trick === 'tread') {
      s.play('swish', t, 0.24, { rate: about(1.15) })
      return
    }
    if (trick === 'vault') {
      s.play('brush', t, 0.2, { rate: about(0.72) })
      s.play('swish', t, 0.18, { rate: about(1.3) })
    } else if (trick === 'slide') s.play('scuff', t, 0.2, { rate: about(0.95) })
    else if (trick === 'roll') {
      s.play('scuff', t, 0.14, { rate: about(1.3) })
      s.play('heel', t + 0.09, 0.2, { rate: about(1.1) })
    } else if (trick !== 'smash') s.play('swish', t, 0.2, { rate: about(trick === 'swing' ? 0.7 : 1.1) })
    this.pay(s, t, streak, trick === 'smash' ? 0.1 : 0.15)
  }

  /** What a dead cat does. */
  private bounce(s: Synth, t: number, up = 0) {
    s.slide(t, note(up, 147), note(up + 19, 147), 0.15, 0.2)
    s.play('heel', t, 0.26, { rate: 1.1 })
    s.sing('mallet', t + 0.1, note(up + 7, D4), 0.16, { long: 0.2 })
  }

  private hit(s: Synth, t: number, { skin, shielded }: Of<'hit'>) {
    if (shielded) {
      // The diamond takes it.
      s.play('glass', t, 0.36)
      s.play('slam', t, 0.2, { rate: 1.6, long: 0.2 })
      return
    }
    // A knock on the head: for a moment the band is a long way off, and out of tune.
    this.music!.daze(skin === 'stop' ? 0.45 : 0.34)
    s.play('slam', t, 0.56, { rate: about(1.12) })
    this.stuff(s, t, skin, 0.34)
    for (const n of [0, 1]) s.sing('bass', t + 0.03, note(n), 0.18, { long: 0.3 })
    if (skin === 'stop') s.slide(t + 0.05, 311, 78, 0.4, 0.1, 'sawtooth', 900)
  }

  /** The bag blows. Then nothing at all. Then the last word, and the band goes on next door. */
  private gone(s: Synth, t: number) {
    this.music!.hold(2.7)
    this.music!.turn('open')
    this.hissing = 0
    this.hiss?.gain.cancelScheduledValues(t)
    this.hiss?.gain.setTargetAtTime(0, t, 0.02)
    s.play('blast', t, 0.95, { rate: 0.7, long: 0.95 })
    s.play('pop', t + 0.06, 0.5, { rate: 0.75 })
    s.play('flutter', t + 0.3, 0.06, { rate: 0.8 })
    const last = t + 1.16
    for (const [i, n] of [0, 3, 7, 11].entries()) s.sing('guitar', last + i * 0.05, note(n, D4 / 2), 0.18)
    s.sing('bass', last, note(0), 0.25)
    s.sing('bell', last, D4 / 2, 0.22)
  }

  // ------------------------------------------------------------------------- guns

  private fire(s: Synth, t: number, kind: Of<'fire'>['kind']) {
    const music = this.music!
    if (kind === 'pistol') {
      s.play('pistol', t, 0.8, { rate: about(1, 0.07) })
      music.duck(0.7, 0.04)
    } else if (kind === 'shotgun') {
      s.play('shotgun', t, 1, { rate: about(1, 0.03) })
      // And the next one goes in.
      s.play('rack', t + 0.21, 0.3, { rate: about(1, 0.04) })
      music.duck(0.3, 0.3)
    } else if (kind === 'launcher') {
      s.play('rocket', t, 0.5, { rate: about(1, 0.05) })
      music.duck(0.6, 0.12)
    } else if (kind === 'laser') {
      s.play('laser', t, 0.6, { rate: about(1, 0.03) })
      music.duck(0.4, 0.25)
    } else if (kind === 'hammer') s.play('swish', t, 0.5, { rate: about(0.72) })
    else {
      s.hush(t, 0.16, 3200, 0.06, 'bandpass')
      s.play('swish', t, 0.26, { rate: about(1.15) })
    }
  }

  private boom(s: Synth, t: number, { kind, under }: Of<'boom'>) {
    // A bullet only chips the paint.
    if (kind === 'bullet') return s.play('crack', t, 0.26, { rate: about(1.5, 0.15) })
    if (kind === 'candle') {
      s.play('pop', t, 0.5, { rate: about(1) })
      return this.music!.duck(0.55, 0.12)
    }
    this.music!.duck(0.35, 0.22)
    if (!under) return s.play('blast', t, 0.72, { rate: about(1) })
    // Under his own feet: he stands in front of it, and it throws him up.
    s.play('blast', t, 0.8, { rate: under === 'gap' ? 0.9 : 1.1, cut: 1300 })
    s.play('swish', t + 0.04, 0.4, { rate: 0.62 })
    s.slide(t + 0.02, 110, 330, 0.3, 0.12)
  }

  // --------------------------------------------------------------- what he does it to

  private smash(s: Synth, t: number, e: Of<'smash'>) {
    // Everything in front of a shotgun goes at once: a little apart, or it is only a noise.
    const at = Math.max(t, Math.min(t + 0.12, this.brokeAt + 0.04))
    this.brokeAt = at
    if (e.skin === 'keg') {
      // Each one a step up from the last.
      const n = Math.max(0, e.chain - 1)
      s.play('pop', at, 0.42, { rate: about(0.88 + n * 0.055, 0.02) })
      s.sing('metal', at, note(step(n), D4), 0.26)
    } else this.stuff(s, at, e.skin, e.chain ? 0.32 : 0.5)
    if (e.by === 'hammer') {
      s.play('slam', at, 0.5, { rate: about(1.2) })
      s.play('metal', at, 0.22, { rate: about(0.67) })
      this.music!.duck(0.5, 0.12)
    } else if (e.by === 'wallet') s.play('slam', at, 0.4, { rate: about(1.4), long: 0.2 })
    if (e.close) s.play('crack', at + 0.012, 0.46, { rate: about(1) })
  }

  /** Everything breaks in its own way. */
  private stuff(s: Synth, t: number, skin: Skin, loud: number) {
    if (skin === 'bear') s.play('growl', t, loud * 1.2, { rate: about(1.04, 0.08) })
    else if (skin === 'plane') {
      s.play('paper', t, loud, { rate: about(1) })
      s.play('flutter', t + 0.05, loud * 0.7, { rate: about(1, 0.12) })
    } else if (skin === 'orders') {
      s.play('till', t, loud * 0.62, { rate: about(1, 0.02) })
      s.play('brick', t, loud * 1.2, { rate: about(1) })
    } else if (skin === 'keg') s.play('metal', t, loud, { rate: about(0.6) })
    else if (skin === 'gas') {
      s.play('metal', t, loud * 0.65, { rate: about(0.82) })
      s.hush(t, 0.34, 2600, loud * 0.5, 'bandpass', 1100)
    } else if (skin === 'trap' || skin === 'stop') {
      s.play('metal', t, loud * 0.65, { rate: about(skin === 'trap' ? 1.32 : 1.05) })
      s.play('rack', t + 0.02, loud, { rate: about(1.35), long: 0.12 })
    } else if (skin === 'fud') {
      s.play('wood', t, loud * 1.9, { rate: about(0.95) })
      s.play('paper', t + 0.02, loud * 0.5, { rate: about(1.2) })
    } else if (skin === 'sandwich') {
      // Lettuce.
      s.play('scuff', t, loud * 0.62, { rate: about(0.6) })
      s.hush(t + 0.02, 0.16, 380, loud * 0.9, 'bandpass', 950)
    } else if (skin === 'wick' || skin === 'strike') {
      s.play('wood', t, loud * 1.7, { rate: about(1.4) })
      s.play('crack', t, loud * 0.6, { rate: about(1.3) })
    } else s.play('brick', t, loud * 2, { rate: about(0.95) })
  }

  /** The end of a row of kegs. */
  private liquidated(s: Synth, t: number, n: number) {
    const big = Math.min(1, n / 7)
    if (n > 3) this.music!.hold(0.55)
    else this.music!.duck(0.4, 0.3)
    s.play('blast', t, 0.5 + 0.25 * big, { rate: 1 - 0.12 * big })
    for (const k of [0, 7, 12]) s.sing('guitar', t + 0.09 + k * 0.001, note(k, D4 / 2), 0.28)
    s.sing('bell', t + 0.09, D4, 0.2 + 0.12 * big)
    s.sing('metal', t + 0.09, D4 * 2, 0.16)
  }

  // ------------------------------------------------------------------- what he picks up

  private item(s: Synth, t: number, kind: Item['kind']) {
    if (kind === 'dot') {
      // A row of them runs up the scale, and back to the middle of it.
      this.dots = t - this.dotAt < 0.35 ? this.dots + 1 : 0
      this.dotAt = t
      const n = this.dots < SCALE.length ? this.dots : 5 + (this.dots % 5)
      s.sing('mallet', t, note(step(n), D4 * 2), 0.1, { long: 0.16 })
      return
    }
    const ring = (notes: readonly number[], loud = 0.16, gap = 0.07) => notes.forEach((n, i) => s.sing('mallet', t + i * gap, note(n, D4), loud))
    if (kind === 'bar') {
      s.play('metal', t, 0.1, { rate: 2.4 })
      ring([12, 19], 0.2)
    } else if (kind === 'bag') {
      // Heavy, soft, and his.
      s.play('heel', t, 0.42, { rate: 0.7 })
      s.play('scuff', t, 0.2, { rate: 0.75 })
      for (const [i, n] of [0, 7, 12, 15].entries()) s.sing('guitar', t + 0.08 + i * 0.05, note(n, D4), 0.24)
      s.sing('bell', t + 0.23, D4, 0.16)
    } else if (kind === 'pistol') s.play('rack', t, 0.3, { rate: 1.4 })
    else if (kind === 'shotgun') s.play('rack', t, 0.44, { rate: 0.95 })
    else if (kind === 'launcher') {
      s.play('metal', t, 0.2, { rate: 0.5 })
      s.play('rack', t + 0.05, 0.34, { rate: 0.7 })
    } else if (kind === 'laser') {
      // Something charging that ought not to.
      s.slide(t, 73, 587, 0.34, 0.12, 'sawtooth', 1300)
      s.play('click', t, 0.22, { rate: 0.9 })
    } else if (kind === 'hammer') {
      s.play('metal', t, 0.26, { rate: 0.44 })
      s.play('heel', t, 0.34, { rate: 0.75 })
    } else if (kind === 'diamond') {
      s.play('glass', t, 0.14, { rate: 1.1 })
      ring([12, 19, 24], 0.15)
    } else if (kind === 'cat') {
      this.bounce(s, t)
      this.bounce(s, t + 0.12, 5)
    } else if (kind === 'copium') {
      // A long breath in, and out.
      s.play('swish', t, 0.3, { rate: 0.6 })
      s.play('swish', t + 0.36, 0.2, { rate: 0.42 })
      ring([0, 5], 0.12, 0.36)
    } else if (kind === 'leverage') ring([0, 12, 0, 12], 0.16, 0.06)
    else {
      s.slide(t, 98, 294, 0.3, 0.16)
      ring([0, 7, 14], 0.15)
    }
    if (kind === 'pistol' || kind === 'shotgun' || kind === 'launcher' || kind === 'laser' || kind === 'hammer') ring([0, 7], 0.1)
  }
}
