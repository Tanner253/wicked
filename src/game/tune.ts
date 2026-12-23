import { exp } from './exact'

/**
 * Every number that decides how John Wicked feels. One unit is about a pixel on
 * a laptop; x runs right and y runs up, like the chart the course is made of.
 */

/** Goes up whenever a change here, in the physics or in the courses makes an old run come out differently. */
export const RULES = 3

/** The simulation always steps by this much, whatever the screen's refresh rate. */
export const DT = 1 / 120

export const BODY = { half: 11, foot: 9, stand: 52, low: 24 } as const

export const RISE_G = 2315
export const FALL_G = 2900
export const JUMP_V = 833
/** Letting go of jump early keeps this much of the rise. */
export const JUMP_CUT = 0.42
export const MIN_JUMP_S = 0.05
export const COYOTE_S = 0.085
export const BUFFER_S = 0.13
export const MAX_FALL = 1250
/** At the top of a held jump the runner hangs for a moment: below this speed, gravity eases by this much. */
export const HANG_V = 120
export const HANG_G = 0.55
export const DIVE_V = 1080

/** Steps up to this high are just run up. */
export const STEP = 18
/** Feet this far below an edge still clamber over it. */
export const LEDGE = 28

export const SLIDE_MIN_S = 0.34
export const SLIDE_MAX_S = 0.8
export const ROLL_S = 0.3
/** Landing faster than this without rolling hurts. A plain jump lands at about 930. */
export const HARD_LANDING_V = 1090

/** Pressing jump this close to a hurdle vaults it. Any earlier is an ordinary jump. */
export const VAULT_S = 0.19
/** Anything taller than this has to be jumped properly. */
export const VAULT_H = 60

/** Off a wall with nothing to get over in sight, and the most a late kick has. */
export const KICK_V = 800
export const KICK_BACK_V = 260
export const KICK_BACK_S = 0.11
/** A kick within this long of touching the wall is a clean one. */
export const CLEAN_S = 0.12
export const CLEAN_MAX = 1200
/** How far over the top a kick is aimed: a late one, a clean one, and a clean one with the key held. */
export const LATE_OVER = 30
export const CLEAN_OVER = 64
export const CLEAN_HIGH = 150
export const CLEAN_BOOST_S = 0.6
/** Running up a wall, the legs do some of the work. */
export const WALL_G = 1500
/** Hitting a wall on the way up carries on up it, at least this fast. */
export const WALL_RUN_V = 400
/** A press this soon after a wall slipped away still kicks off it. */
export const WALL_COYOTE_S = 0.1
/** Hands this far below the top of a wall pull the rest up. */
export const MANTLE = 46
/**
 * The chart never waits. Whoever is held up, by a wall or a trip, is carried back with it at the full speed of the scroll,
 * and this many units back is off the left of the screen. Running makes it up again at this share of the speed.
 */
export const LATE_MAX = 320
export const LATE_BACK = 0.3
/** The same when it goes by faster than this: the hands get no less time on a wall for being further out. */
const LATE_V = 800
export const lateMax = (v: number) => LATE_MAX * Math.max(1, v / LATE_V)
/** A kick crosses to a wall behind if there is one this close. */
export const KICK_REACH = 170
export const KICK_CROSS_V = 430
export const WALL_GRIP_S = 0.24

export const HAND = { x: 6, y: 50 } as const
export const SWING_ARC = 1.12
/** Hands this far under the end of a hanging fuse still catch it: a short tap must be enough. */
export const ROPE_REACH = 38

export const CAT_V = 790
export const FULL_FUSE = 1

/** What the fuse gains (or loses) for each thing the runner does. 1 is the whole fuse. */
export const FUSE = {
  vault: 0.075,
  hop: 0.035,
  leap: 0.035,
  slide: 0.055,
  kick: 0.02,
  breakout: 0.08,
  tread: 0.06,
  swing: 0.1,
  roll: 0.045,
  lift: 0.05,
  smash: 0.02,
  /** The same, from close enough to feel it. */
  close: 0.08,
  keg: 0.03,
  dot: 0.004,
  bar: 0.03,
  copium: 0.45,
  euphoria: 0.35,
  airdrop: 0.1,
  tower: 0.15,
  bag: 0.25,
  /** A trip at the very start. Further out it is more: see `tripAt`. */
  stumble: -0.2,
  stopLoss: -0.24,
  hardLanding: -0.07,
  /** Falling off, when there is enough fuse left to be pulled back up by. */
  snag: -0.5,
  clamber: -0.05,
  /** Per second held up against a wall. */
  wall: -0.2,
} as const

/** Points before the streak and leverage are counted. */
export const POINTS = { candle: 10, dot: 5, bar: 100, vault: 40, hop: 10, leap: 15, slide: 25, kick: 20, breakout: 60, tread: 45, swing: 60, roll: 25, lift: 25, flip: 30, smash: 50, tower: 500 } as const

export const STREAK_S = 4.2
export const STREAK_MAX = 10
/** A streak this long is run faster. */
export const STREAK_PACE = [
  [9, 1.08],
  [5, 1.04],
] as const

/** Out of a roll, or into a slide, the runner surges for so long. */
export const ROLL_BOOST_S = 0.38
export const SLIDE_BOOST_S = 0.16

/** Sticks of dynamite in the bag: at the start, at most, and how many little candles make another. */
export const STICKS = 3
export const STICKS_MAX = 6
export const DOTS_A_STICK = 10
/** How much each weapon has in it, and how long until it can be used again. */
export const AMMO = { pistol: 9, shotgun: 5, launcher: 7, laser: 3, hammer: 6 } as const
export const COOL_S = { stick: 0.26, pistol: 0.14, shotgun: 0.42, launcher: 0.17, laser: 0.5, hammer: 0.3 } as const
/** A thrown stick goes this much faster than the runner, and goes off by itself after so long. */
export const STICK_V = 640
export const STICK_G = 900
export const STICK_S = 0.85
export const ROCKET_V = 1250
export const ROCKET_S = 0.75
/** The blast of a stick. */
export const BLAST = 84
export const BULLET_V = 1900
export const BULLET_S = 0.45
/** Everything this far in front of a shotgun, at once. */
export const SHOTGUN_REACH = 330
export const LASER_REACH = 900
export const HAMMER_REACH = 132
export const HAMMER_S = 0.2
export const GUARD_S = 6
/** Up only, for this long. */
export const HIGH_S = 9
export const HIGH_PACE = 1.05
/** While it lasts everything pays this many times over. */
export const HIGH_PAYS = 2
/** The great stick: how wide and tall it is, how fast the runner goes up the side of it, and how high it throws them. */
export const TOWER = { w: 150, h: 400, v: 720, up: 1080 } as const
/** Something hit within this many seconds of running into it counts as close. */
export const CLOSE_S = 0.16
/** A stick thrown at the ground in a fall throws the runner back up this fast, once per time in the air. */
export const BLOWN_V = 640
/** Kegs on one fuse: how much faster than the runner the flame goes, and how far each one reaches. */
export const CORD_K = 2.6
export const KEG = 110

/** Feet on something that was coming the other way: a bounce by itself, a spring when jump is pressed with it. */
export const TREAD_V = 430
export const TREAD_LOW = 560
export const TREAD_HIGH = 820
export const TREAD_FREE = 760
export const TREAD_LATE_S = 0.1

/** The bag from the last run: sticks in it, and how many candles a run must hold to leave one. */
export const BAG_STICKS = 3
export const BAG_FROM = 30
export const BAG_LAST = 5000
/** The furthest anything can have come towards the runner by the time it meets them. */
export const RUSH_MAX = 700

export const LEVERAGE_S = 8
export const LEVERAGE_MAX = 8

export const SPEED_MIN = 400
/** What a good run gets up to, two minutes in. The camera, the music and the courses go by how close it is to this. */
export const SPEED_FAST = 1000
/** Never quite reached: it takes twenty minutes to get within a hundred of it. */
export const SPEED_MAX = 1330
/** 0 at the start, 1 at `SPEED_FAST`, and a little more beyond it. */
export const quickness = (v: number) => (v - SPEED_MIN) / (SPEED_FAST - SPEED_MIN)

/** 0 at the start and 1 far out: most of the way there after `soon` units, the rest over `late`. */
const climb = (x: number, soon: number, late: number) => 1 - 0.72 * exp(-Math.max(0, x) / soon) - 0.28 * exp(-Math.max(0, x) / late)

/**
 * How fast the runner goes at x: a brisk start, a steep climb for the first half minute (to about 790), a slower one
 * for the next two (to 1,000), and then always a little more, however long the run.
 */
export const speedAt = (x: number) => {
  const far = Math.max(0, x)
  return SPEED_MIN + 380 * (1 - exp(-far / 10_000)) + 230 * (1 - exp(-far / 60_000)) + (320 * far) / (far + 600_000)
}
/** How hard the course is at x, 0 to 1. */
export const hardAt = (x: number) => climb(x, 8_500, 60_000)

/** From here on, two minutes and more into a run, the fuse burns a little faster with every candle. */
const FAR = 120_000
/**
 * How much of the fuse burns each second at x, before anything the runner does.
 * It slows as it gets close, so a clean run is not caught and a messy one is caught late. But nobody outruns it for ever.
 */
export const burnAt = (x: number, fuse: number) => (0.044 + 0.046 * climb(x, 14_500, 95_000) + 0.000000375 * Math.max(0, x - FAR)) * (0.5 + 0.65 * fuse)

/** What a trip costs at x: a warning at the start, and a third of the fuse once things have got going. */
export const tripAt = (x: number) => FUSE.stumble - 0.15 * hardAt(x)

/** How long a full jump stays up when it lands at the height it left. */
export const AIRTIME = JUMP_V / RISE_G + Math.sqrt((JUMP_V * JUMP_V) / RISE_G / FALL_G)
export const JUMP_H = (JUMP_V * JUMP_V) / (2 * RISE_G)
