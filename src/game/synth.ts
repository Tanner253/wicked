import { TAKES, record, type Job, type Take, type TakeName } from './takes'

/** A phone has other things to do: when this many sound at once, the quietest goes without. */
const VOICES = 24
/** How long a frame may be kept busy with sounds that aren't needed yet. */
const STOCK_MS = 2

interface Kept {
  buffer: AudioBuffer
  hz: number
}
interface Voice {
  gain: GainNode
  source: AudioScheduledSourceNode
  end: number
  loud: number
}

export interface How {
  /** Moves the pitch and the length together. */
  rate?: number
  /** Cut off after so many seconds, as by a hand on a string. */
  long?: number
  /** Takes the top off. */
  cut?: number
  to?: AudioNode
}

/** The instruments: every note, thud and hiss is made on the spot, so there are no files to fetch. */
export class Synth {
  /** Everything goes through here. */
  readonly out: GainNode
  readonly noise: AudioBuffer
  private readonly shelf = new Map<TakeName, Kept>()
  private job: { name: TakeName; job: Job } | null = null
  private voices: Voice[] = []

  /** Only from a tap or a key press, or the browser keeps it silent. Null where there is no sound at all. */
  static make(this: void): Synth | null {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    return Ctx ? new Synth(new Ctx()) : null
  }

  /** `always` for a context that only writes to a file, which never says it is running. */
  constructor(
    readonly ctx: AudioContext,
    private readonly always = false,
  ) {
    this.out = ctx.createGain()
    this.out.gain.value = 0.62
    // It only holds down what is louder than everything else, and never lets the speaker clip.
    const press = ctx.createDynamicsCompressor()
    press.threshold.value = -9
    press.knee.value = 8
    press.ratio.value = 7
    press.attack.value = 0.002
    press.release.value = 0.16
    const lid = ctx.createWaveShaper()
    lid.curve = Float32Array.from({ length: 1025 }, (_, i) => {
      const x = i / 512 - 1
      return Math.abs(x) < 0.7 ? x : Math.sign(x) * (0.7 + 0.25 * Math.tanh((Math.abs(x) - 0.7) / 0.25))
    })
    this.out.connect(press).connect(lid).connect(ctx.destination)
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const data = this.noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  }

  get on() {
    return this.always || this.ctx.state === 'running'
  }

  /** How many are sounding, or about to. */
  get busy() {
    return this.voices.filter(v => v.end > this.ctx.currentTime).length
  }

  /** One of the sounds that are worked out beforehand, or here and now if it wasn't yet. */
  take(name: TakeName): Kept {
    const kept = this.shelf.get(name)
    if (kept) return kept
    const job = this.job?.name === name ? this.job.job : record(name)
    if (this.job?.name === name) this.job = null
    let part = job.next()
    while (!part.done) part = job.next()
    return this.keep(name, part.value)
  }

  /** Works a little on the next one, once a frame, so that none has to be waited for later. */
  stock() {
    if (this.shelf.size === TAKES.length) return
    const until = performance.now() + STOCK_MS
    do {
      const name = this.job?.name ?? TAKES.find(one => !this.shelf.has(one))
      if (!name) return
      this.job ??= { name, job: record(name) }
      const part = this.job.job.next()
      if (!part.done) continue
      this.job = null
      this.keep(name, part.value)
    } while (performance.now() < until)
  }

  has(name: TakeName) {
    return this.shelf.has(name)
  }

  private keep(name: TakeName, { data, rate, hz }: Take): Kept {
    const buffer = this.ctx.createBuffer(1, data.length, rate)
    buffer.copyToChannel(data, 0)
    const kept = { buffer, hz }
    this.shelf.set(name, kept)
    return kept
  }

  /** Room for one more, or null when all that is playing matters more. */
  private room(source: AudioScheduledSourceNode, at: number, end: number, loud: number, to: AudioNode): GainNode | null {
    const now = this.ctx.currentTime
    this.voices = this.voices.filter(v => v.end > now)
    if (this.voices.length >= VOICES) {
      const least = this.voices.reduce((a, b) => (b.loud < a.loud ? b : a))
      if (least.loud >= loud) return null
      least.gain.gain.cancelScheduledValues(now)
      least.gain.gain.setTargetAtTime(0, now, 0.004)
      least.source.stop(now + 0.03)
      this.voices.splice(this.voices.indexOf(least), 1)
    }
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(loud, at)
    gain.connect(to)
    this.voices.push({ gain, source, end, loud })
    return gain
  }

  /** With the top taken off, if it has to be. */
  private through(source: AudioNode, cut?: number): AudioNode {
    if (cut === undefined) return source
    const f = this.ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.value = cut
    return source.connect(f)
  }

  play(name: TakeName, at: number, loud: number, { rate = 1, long, cut, to = this.out }: How = {}) {
    const { buffer } = this.take(name)
    const whole = buffer.duration / rate
    const lasts = long === undefined ? whole : Math.min(whole, long)
    const source = this.ctx.createBufferSource()
    const gain = this.room(source, at, at + lasts, loud, to)
    if (!gain) return
    source.buffer = buffer
    source.playbackRate.value = rate
    if (lasts < whole) {
      gain.gain.setValueAtTime(loud, at + lasts * 0.7)
      gain.gain.linearRampToValueAtTime(0, at + lasts)
    }
    this.through(source, cut).connect(gain)
    source.start(at)
    source.stop(at + lasts + 0.01)
  }

  /** The same, at a note: for whatever was tuned when it was made. */
  sing(name: TakeName, at: number, hz: number, loud: number, how: How = {}) {
    this.play(name, at, loud, { ...how, rate: hz / this.take(name).hz })
  }

  /** One plain wave, going from one pitch to another. */
  slide(at: number, from: number, to: number, long: number, loud: number, type: OscillatorType = 'triangle', cut?: number) {
    const o = this.ctx.createOscillator()
    const end = at + long * 1.2
    const gain = this.room(o, at, end, loud, this.out)
    if (!gain) return
    o.type = type
    o.frequency.setValueAtTime(from, at)
    o.frequency.exponentialRampToValueAtTime(to, at + long)
    gain.gain.exponentialRampToValueAtTime(0.0008, end)
    this.through(o, cut).connect(gain)
    o.start(at)
    o.stop(end + 0.02)
  }

  /** Air. `rise` seconds to swell up, if it isn't to start with a bang. */
  hush(at: number, long: number, hz: number, loud: number, type: BiquadFilterType, to = hz, rise = 0) {
    const s = this.ctx.createBufferSource()
    const gain = this.room(s, at, at + long, loud, this.out)
    if (!gain) return
    const f = this.ctx.createBiquadFilter()
    s.buffer = this.noise
    s.loop = true
    f.type = type
    f.frequency.setValueAtTime(hz, at)
    if (to !== hz) f.frequency.exponentialRampToValueAtTime(to, at + long)
    if (rise > 0) {
      gain.gain.setValueAtTime(0.0008, at)
      gain.gain.exponentialRampToValueAtTime(loud, at + rise)
    }
    gain.gain.exponentialRampToValueAtTime(0.0008, at + long)
    s.connect(f).connect(gain)
    s.start(at, Math.random() * 0.5)
    s.stop(at + long + 0.02)
  }
}
