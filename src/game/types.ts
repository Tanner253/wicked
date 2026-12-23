/** What the course is made of, and what a run remembers. Plain data only: the tests and the bot copy it freely. */

export type CandleKind = 'solid' | 'red' | 'rug' | 'green' | 'god' | 'spring' | 'tower'

/** Anything you can stand on or run into. `road` is the way through, `ledge` a second storey, `hang` a candle hanging from above. */
export interface Candle {
  id: number
  x: number
  w: number
  top: number
  bottom: number
  kind: CandleKind
  role: 'road' | 'ledge' | 'hang'
  /** How many road candles came before it: the number a run counts. */
  n: number
  /** Green: how far it rises. */
  lift: number
  /** God candle, a dead cat's bounce or the great stick: where it throws the runner. */
  to: { x: number; y: number; h: number } | null
  /** Painted down the side. */
  label: string | null
  /** Hangs over the top of a wall: only a clean kick gets up here. */
  above?: boolean
  /** Printed green, because the chart has just gone up to here. Nothing else about it is different. */
  glad?: boolean
}

export type BlockKind = 'low' | 'high' | 'stop'
export type Skin = 'wick' | 'strike' | 'trap' | 'gas' | 'fud' | 'sandwich' | 'resistance' | 'stop' | 'orders' | 'bear' | 'plane' | 'keg' | 'margin'

/** Something in the way: jump a low one, slide under a high one, leave a stop loss alone. */
export interface Block {
  id: number
  x: number
  w: number
  y: number
  h: number
  kind: BlockKind
  skin: Skin
  /** It comes at the runner: once they are `from` units away it moves this much for every unit they do. */
  rush?: { k: number; from: number }
  /** One of a row of kegs on the same fuse: the number of the row. */
  chain?: number
}

/** A fuse hanging from a stick of dynamite, to swing on. */
export interface Rope {
  id: number
  x: number
  y: number
  len: number
}

export type WeaponKind = 'pistol' | 'shotgun' | 'launcher' | 'laser' | 'hammer'
export type PowerKind = 'diamond' | 'cat' | 'leverage' | 'copium' | 'wallet' | 'euphoria' | WeaponKind
/** Something thrown or fired, on its way. */
export interface Shot {
  id: number
  kind: 'stick' | 'candle' | 'bullet'
  x: number
  y: number
  vx: number
  vy: number
  age: number
}
export interface Item {
  id: number
  x: number
  y: number
  /** A dot is a slice of solami; a bar, a fat green candle, is worth twenty of them, and never lies on the easy way. */
  kind: 'dot' | 'bar' | 'bag' | 'airdrop' | PowerKind
  /** Comes down on a parachute, and can be shot down too. */
  drop?: boolean
  /** An airdrop and all that falls out of it have the same number. Until the crate is open, the rest isn't there. */
  pack?: number
}

export type Hint = 'jump' | 'slide' | 'hold' | 'vault' | 'kick' | 'swing' | 'roll' | 'fire' | 'routes'
/** Scenery with words on it. Nothing here can be touched. */
export interface Sign {
  x: number
  y: number
  text: string
  hint: Hint | null
}

export type PhaseId = 'open' | 'night' | 'weekend' | 'crab' | 'bull' | 'crash' | 'bear' | 'chop' | 'rug' | 'thin' | 'bots' | 'margin' | 'euphoria'

export interface PhaseMark {
  id: PhaseId
  x: number
  /** How fast this stretch is run, next to the usual. */
  pace: number
  name: string
  line: string
}

/** Something heavy overhead that comes down in jolts. How low it is depends on where the runner is, never on the clock. */
export interface Roof {
  x0: number
  x1: number
  /** The height of the road under it. */
  base: number
  /** From `x` on there is this much room between the road and the roof. */
  jolts: { x: number; room: number }[]
}

export interface Course {
  candles: Candle[]
  blocks: Block[]
  ropes: Rope[]
  items: Item[]
  signs: Sign[]
  roofs: Roof[]
  phases: PhaseMark[]
  speed: (x: number) => number
}

/** `climb` is straight up the side of the great stick, which takes no pressing. */
export type Mode = 'run' | 'slide' | 'air' | 'wall' | 'climb' | 'swing' | 'fly' | 'dead'
export type Trick = 'vault' | 'hop' | 'leap' | 'slide' | 'kick' | 'breakout' | 'tread' | 'swing' | 'roll' | 'lift' | 'flip' | 'smash'
export type Cause = 'fall' | 'spark' | 'edge'

export interface Input {
  /** Pressed on this step. */
  jump: boolean
  /** Still down. */
  hold: boolean
  down: boolean
  downHold: boolean
  fire: boolean
}

export interface Run {
  t: number
  x: number
  y: number
  vy: number
  mode: Mode
  /** When the mode began. */
  since: number
  /** The candle underfoot, or -1. */
  ground: number
  /** Top of the last candle stood on, and the highest point since: for judging a drop. */
  peak: number
  /** Where the last thing stood on ends: how wide a gap was is measured from here. */
  edge: number
  /** The height of whatever was last underfoot. */
  stood: number
  coyote: number
  buffer: number
  downBuffer: number
  /** The rise can still be cut short by letting go. */
  jumping: boolean
  dive: boolean
  /** When the last roll out of a fall began. */
  lastRoll: number
  /** The hurdle being vaulted: it can't be hit. */
  vaulting: number
  /** Time left going backwards off a wall, and how fast. */
  back: number
  backV: number
  side: 1 | -1
  /** Kicks off the wall around kickX. */
  kickX: number
  kicks: number
  /** Jumps pressed in the air since leaving the ground: a kick is only clean if this was the first. */
  loose: number
  /** The top of the wall being kicked over, or far below when there is none. */
  lip: number
  /** When the run up a wall came to a stop: hands hold from then. */
  stall: number
  /** When something was last trodden on, and how many in a row. */
  stepAt: number
  steps: number
  /** A stick has already gone off underfoot this time in the air. */
  blown: boolean
  /** Seconds of euphoria left: the fuse doesn't burn and candles count double. */
  high: number
  /** Airdrops opened lately. */
  opened: readonly number[]
  /** Kegs that have gone off lately, and when. */
  lit: readonly (readonly [id: number, at: number])[]
  /** How many things the row of kegs has taken so far, and what they came to. */
  chained: number
  chainPay: number
  /** How fast the ground goes by on this step. */
  pace: number
  rope: number
  ropeR: number
  ropeDx: number
  lastRope: number
  fly: { x0: number; y0: number; x1: number; y1: number; h: number; dur: number } | null
  flips: number
  slow: number
  slowBy: number
  boost: number
  /** Time left in which nothing can be tripped over. */
  grace: number
  /** How far behind the chart, in units of road. The chart never waits: too far, and the run is over. */
  late: number
  /** When a wall was last let go of, and which side it was on: a press just after still counts. */
  offWall: number
  /** Held up against a wall with the feet on the ground. */
  stuck: boolean
  /** Moving candles already stepped on, and when. Never changed in place, so copies can share it. */
  touched: readonly (readonly [id: number, at: number])[]
  taken: readonly number[]
  /** Things in the way that are over and done with: passed, hit or blown up. */
  cleared: readonly number[]
  /** Sticks of dynamite left in the bag, and little candles towards the next one. */
  sticks: number
  dots: number
  weapon: WeaponKind | null
  ammo: number
  /** A press waiting for the next shot to be ready. */
  trigger: number
  /** Until the next shot. */
  cool: number
  /** Time left in a swing of the hammer. */
  swinging: number
  /** Time left behind the barrier. */
  guard: number
  shots: readonly Shot[]
  shotIds: number
  fuse: number
  cats: number
  diamond: boolean
  leverage: number
  leverageLeft: number
  streak: number
  streakLeft: number
  best: number
  score: number
  candles: number
  tricks: number
  stumbles: number
  lastHit: Skin | 'rug' | null
  cause: Cause | null
  ci: number
  bi: number
  ri: number
  ii: number
}

export type GameEvent =
  | { type: 'land'; x: number; y: number; v: number }
  | { type: 'jump' | 'grab' | 'bump' | 'clamber' | 'hard' | 'cat' | 'god' | 'spring' | 'dive' | 'save' | 'snag' | 'mantle'; x: number; y: number }
  | { type: 'trick'; trick: Trick; points: number; streak: number; x: number; y: number }
  | { type: 'item'; kind: Item['kind']; id: number; x: number; y: number }
  | { type: 'hit'; skin: Skin; id: number; x: number; y: number; shielded: boolean }
  | { type: 'touch'; kind: CandleKind; id: number; x: number; y: number }
  | { type: 'fire'; kind: 'stick' | WeaponKind; x: number; y: number }
  | { type: 'empty'; x: number; y: number }
  /** `under` when it went off beneath the runner: over nothing at all, or on the way down. */
  | { type: 'boom'; kind: Shot['kind']; x: number; y: number; under?: 'gap' | 'dive' }
  /** The euphoria has worn off. */
  | { type: 'sober'; x: number; y: number }
  /** Feet on the side of the great stick, and then it goes off under them. */
  | { type: 'climb'; id: number; x: number; y: number }
  | { type: 'wicked'; points: number; x: number; y: number }
  | { type: 'tread'; skin: Skin; id: number; x: number; y: number; w: number; h: number; row: number }
  | { type: 'chain'; n: number; points: number; x: number; y: number }
  /** The roof comes down another step. The last one is it shutting behind the runner. */
  | { type: 'jolt'; n: number; last: boolean; x: number; y: number }
  | { type: 'smash'; skin: Skin; by: 'stick' | WeaponKind | 'wallet'; id: number; x: number; y: number; w: number; h: number; close: boolean; chain: number }
  | { type: 'dead'; cause: Cause; x: number; y: number }
