/**
 * How John moves: every move is a few strong drawings, and the figure snaps
 * from one to the next. Angles in radians. Limbs hang from straight down and
 * forward is positive; bends are how far a knee or elbow folds.
 */

export interface Pose {
  /** How high the hips are, and how far ahead of where he stands. */
  hip: number
  dx: number
  /** How far the back leans forward, and how much further it curls on the way up. */
  lean: number
  curl: number
  /** The near shoulder pushed forward, 1, or drawn back, -1. */
  twist: number
  legA: number
  kneeA: number
  /** Which way a shoe points: 0 flat, above 0 toe down. */
  footA: number
  legB: number
  kneeB: number
  footB: number
  /** The near arm, the one with the gun, then the one with the bag. */
  arm: number
  elbow: number
  bagArm: number
  bagElbow: number
  /** Chin down, or up. */
  nod: number
  /** Which way the bag hangs from the hand: 0 straight down, below 0 dragged behind. */
  sack: number
  /** The whole body turned about its middle. */
  spin: number
}

const pose = (hip: number, dx: number, back: readonly [lean: number, curl: number, twist: number, nod: number], near: readonly [leg: number, knee: number, foot: number], far: readonly [leg: number, knee: number, foot: number], arm: readonly [arm: number, elbow: number], bag: readonly [arm: number, elbow: number]): Pose => ({
  hip, dx, lean: back[0], curl: back[1], twist: back[2], nod: back[3],
  legA: near[0], kneeA: near[1], footA: near[2], legB: far[0], kneeB: far[1], footB: far[2],
  arm: arm[0], elbow: arm[1], bagArm: bag[0], bagElbow: bag[1], sack: 0, spin: 0,
})

export const POSES = {
  //          hip  dx   lean  curl  twist nod      near leg            far leg            near arm      bag arm
  /** Nothing to prove: weight on the back leg, the bag at his side. */
  stand: pose(29, 0, [-0.04, 0.06, -0.5, 0.3], [0.36, 0.1, 0], [-0.32, 0.05, 0], [-0.3, 0.62], [-0.62, 0.16]),

  // Off the ground and back
  /** The first moment: one knee driven up, the other leg still pushing. */
  push: pose(31, 1, [0.26, -0.14, -0.8, -0.1], [1.62, 1.75, 0.2], [-0.62, 0.04, 1], [1.7, 1.25], [-0.95, 0.1]),
  up: pose(29, 0, [0.3, -0.12, 0.5, -0.05], [1.42, 1.2, 0.1], [-0.95, 0.35, 1.45], [-0.75, 1.25], [-1.35, 0.1]),
  /** The top of a jump: gathered up, weightless. */
  top: pose(25, 0, [0.42, 0.16, 0.6, 0], [1.72, 1.95, 0.35], [0.62, 1.95, 1.3], [-0.95, 1.35], [-1.6, 0]),
  /** Falling, and choosing where. */
  down: pose(28, 0, [0.12, 0.06, -0.4, 0.3], [1.05, 0.85, 0.1], [-0.3, 0.85, 0.9], [-1.2, 0.45], [-2.05, -0.1]),
  /** Just above the ground: legs out to meet it. */
  brace: pose(31, 0, [0.1, 0.1, 0.2, 0.28], [0.62, 0.14, -0.3], [-0.2, 0.42, 0.45], [-1.05, 0.6], [-1.95, -0.1]),
  /** Taking the weight of it. */
  land: pose(19, 0, [0.62, 0.3, -0.7, 0.05], [1.32, 1.72, 0], [-0.45, 1.05, 1.05], [-1.35, 0.35], [-1.7, -0.1]),
  /** Down on a fist and one long leg. */
  hard: pose(12.5, 3, [0.98, 0.2, 0.9, 0.12], [1.86, 2.02, 0], [-1.18, 0.14, 1.1], [0.12, 0.1], [-2.3, -0.1]),
  /** Curled up tight, for anything that goes round. */
  tuck: pose(16, 0, [0.95, 0.62, 0.2, 0.55], [2.05, 2.35, 0.5], [1.75, 2.4, 0.7], [1.0, 1.25], [0.5, 1.15]),
  /** Head first at the ground, on purpose. */
  dive: pose(37, -3, [1.95, 0.05, 0.6, -0.25], [-1.95, 0.2, 1.9], [-1.5, 0.75, 1.9], [1.35, 0.1], [-1.2, 0]),

  // Along the ground
  slide: pose(7.6, 0, [-0.98, 0.42, -0.7, 0.42], [1.47, 0.02, -1.3], [2.0, 2.66, 0.15], [-0.72, 0.1], [-1.52, 0.02]),
  /** Something in the way after all: one long step under it all, and up again. */
  trip: pose(13, 4, [1.08, 0.12, 0.8, -0.1], [1.7, 1.75, 0], [-1.14, 0.1, 1.05], [0.28, 0.1], [-1.75, -0.1]),
  /** Shoulder to something that will not move. */
  shove: pose(26, -5, [0.5, 0.05, 0.9, 0.1], [0.75, 1.1, 0], [-0.62, 0.12, 0.5], [1.3, 0.75], [-0.75, 0.1]),
  /** A hand down on the edge, and the rest of him over it. */
  mantle: pose(20, -3, [0.8, 0.1, 0.7, -0.2], [1.7, 1.9, 0], [-0.7, 0.35, 0.95], [0.5, 0.15], [-1.35, 0]),

  // Over things
  vault: pose(26, 0, [0.85, -0.1, 0.9, -0.3], [1.5, 0.12, -0.9], [-1.2, 1.15, 1.9], [-0.12, 0], [-2.0, -0.1]),
  /** Coming off the hand, legs already looking for the ground. */
  vaulted: pose(32, 0, [0.05, -0.1, -0.6, 0.05], [1.35, 0.2, -0.75], [0.6, 0.7, 0.1], [-1.3, 0.2], [-1.75, -0.1]),
  /** Both weights on one heel. */
  tread: pose(30.5, 1, [-0.06, 0.2, -0.6, 0.45], [0.06, 0.02, 0], [1.72, 2.1, 0.35], [-1.0, 0.85], [-2.1, -0.1]),

  // Walls. The wall is 11 ahead.
  /** Caught, with one hand and one foot. */
  wall: pose(26, -3, [0.12, -0.1, 1, -0.3], [1.86, 1.72, -1.5], [0.3, 0.42, 0.7], [2.42, 0.12], [-0.5, 0.05]),
  /** Folded up against it like a spring. */
  coil: pose(21, -13, [0.42, 0.4, 0.6, -0.5], [1.98, 1.34, -1.5], [1.46, 0.92, -1.3], [2.3, 0.06], [-0.75, 0]),
  /** Hanging off one hand, soles dragging. */
  slip: pose(20, -7, [0.02, 0.05, 1, -0.4], [1.62, 1.35, -1.45], [0.85, 0.62, -0.9], [2.62, 0.02], [-0.35, 0]),
  /** Two steps up it. */
  climb: pose(27, -9, [-0.2, 0.1, 0.8, -0.35], [2.05, 1.6, -1.4], [0.85, 0.12, -1.1], [2.5, 0.5], [-0.6, 0]),
  /** Both legs let go at once. */
  kick: pose(32, -19, [-0.62, -0.25, -0.8, 0.1], [1.02, 0.03, -1.2], [0.8, 0.05, -1.2], [-2.5, 0.1], [-1.75, 0]),
  /** Over the top and open again. */
  open: pose(29, 0, [0.16, -0.42, -0.9, -0.2], [1.12, 0.75, 0.5], [-1.0, 0.7, 1.7], [2.25, 0.08], [-2.0, 0]),

  // On the fuse, and through the air
  /** All of him on one arm. */
  hang: pose(24, 0, [0.1, -0.24, 0.8, -0.2], [-0.25, 0.35, 1.1], [-0.72, 0.8, 1.5], [3.05, 0.05], [-0.6, 0]),
  /** The top of the swing: legs thrown ahead. */
  reach: pose(24, 0, [-0.5, 0.2, 0.7, 0.2], [1.55, 0.1, -0.5], [1.05, 0.7, 0.2], [3.0, 0.04], [-0.75, 0]),
  /** Let go: chest first. */
  fling: pose(29, 0, [0.55, -0.45, 0.8, -0.35], [-0.35, 0.3, 1.5], [-1.05, 1.0, 2], [2.5, 0.05], [-1.85, 0]),
  /** Shot out of a candle: one fist up. */
  rocket: pose(31, 0, [0.1, -0.14, 1, -0.3], [-0.12, 0.08, 1.35], [1.15, 1.75, 0.8], [2.98, 0.02], [-0.4, 0]),
  fly: pose(26, 0, [1.18, -0.3, 1, -0.35], [-1.42, 0.06, 1.75], [-1.0, 0.95, 2.1], [1.75, 0.02], [-1.6, 0]),
  /** Coming down from a long flight, feet first. */
  drop: pose(29, 0, [-0.16, 0.12, -0.2, 0.35], [1.05, 0.55, -0.35], [0.35, 0.85, 0.35], [-0.95, 0.5], [-2.5, -0.1]),
  /** Pulled out of a hole by the bag. */
  yank: pose(24, 2, [0.45, 0.25, -0.6, 0.25], [0.35, 0.6, 1.1], [-0.15, 0.95, 1.3], [0.2, 0.35], [-2.85, 0]),
  /** A stick thrown straight down: knees out of the way. */
  blast: pose(25, 0, [0.3, 0.45, 0.9, 0.5], [1.95, 1.75, 0], [1.3, 2.25, 0.8], [-0.42, 0.02], [-2.2, 0]),

  // When nobody is after him: the corner of the page (corner.ts)
  /** On an edge, his legs over it. */
  sit: pose(4.6, 0, [-0.12, 0.2, -0.3, 0.16], [1.46, 1.4, 0.2], [1.3, 1.12, 0.35], [0.5, 1.0], [-0.95, 0.1]),
  /** Still on it, and gone. */
  doze: pose(4.6, 0, [0.06, 0.62, 0.1, 0.62], [1.46, 1.44, 0.4], [1.34, 1.3, 0.5], [0.34, 0.5], [-1.1, 0.1]),
  /** His back against something, one sole up on it. */
  lean: pose(28, 5, [-0.3, 0.14, -0.6, 0.34], [0.34, 0.02, 0], [0.62, 1.5, 0.95], [0.42, 1.5], [-0.2, 0.1]),
  /** Out from behind the edge of the page, as far as the collar. */
  peek: pose(27, 2, [0.62, 0.1, 0.9, -0.42], [0.5, 0.42, 0], [-0.5, 0.2, 0.4], [1.25, 0.7], [-0.7, 0.1]),
  /** Knees bent, a fist on the ground: let it blow over. */
  duck: pose(15, 1, [0.92, 0.3, 0.6, 0.3], [1.5, 2.02, 0], [0.1, 1.62, 1.1], [0.35, 0.12], [-1.5, 0]),

  /** The end: thrown as on the poster, still reaching. */
  flung: pose(28, 0, [0.42, -0.4, 0.6, -0.35], [-0.35, 0.55, 1.3], [-0.95, 1.05, 1.9], [2.45, 0.08], [-1.2, 0]),
} satisfies Record<string, Pose>

export type Drawing = keyof typeof POSES
export type PoseName = Drawing | 'run' | 'roll' | 'breakout'

/** Moves that go through several drawings by themselves: from when, which one, and how hard it snaps there. */
export const MOVES: Partial<Record<PoseName, readonly (readonly [from: number, drawing: Drawing, snap: number])[]>> = {
  vault: [[0, 'vault', 60], [0.2, 'vaulted', 22]],
  wall: [[0, 'wall', 80], [0.07, 'coil', 26], [0.27, 'slip', 9]],
  kick: [[0, 'kick', 90], [0.1, 'up', 18]],
  breakout: [[0, 'kick', 90], [0.05, 'tuck', 32]],
  rocket: [[0, 'rocket', 50], [0.24, 'fly', 14]],
  yank: [[0, 'yank', 50], [0.34, 'fly', 12]],
  tread: [[0, 'tread', 90], [0.17, 'up', 20]],
  hard: [[0, 'hard', 60], [0.19, 'land', 24]],
  trip: [[0, 'trip', 42], [0.24, 'land', 20]],
}

/** How hard everything else snaps into place. */
export const SNAP: Partial<Record<PoseName, number>> = { run: 44, slide: 62, roll: 40, push: 48, brace: 26, dive: 30, open: 30, fling: 34, blast: 60, stand: 9, climb: 30, mantle: 40, sit: 13, doze: 4, lean: 13, peek: 15, duck: 30 }

/** What the near arm does on top of whatever the body is doing: how long it takes, and the arm and elbow along the way. */
export const ACTS = {
  /** The stick has gone on the first drawing: the rest is what the arm does about it. */
  throw: { long: 0.3, at: [[0, 2.0, 0.06], [0.05, 1.55, 0.02], [0.13, 0.45, 0.12], [0.22, 0.25, 0.3], [0.3, 0, 0.7]] },
  aim: { long: 0.42, at: [] },
  /** Two fingers off the brow. */
  salute: { long: 1.0, at: [[0, 0.6, 1.2], [0.14, 1.75, 2.15], [0.42, 1.75, 2.15], [0.56, 2.05, 0.75], [0.78, 2.0, 0.8], [1.0, 0.2, 0.7]] },
  swing: { long: 0.28, at: [[0, 4.1, 0.2], [0.03, 3.9, 0.2], [0.14, 1.1, 0], [0.2, 0.55, 0.05], [0.28, 0.5, 0.2]] },
} as const satisfies Record<string, { long: number; at: readonly (readonly [number, number, number])[] }>
export type Act = keyof typeof ACTS

/** One leg through a stride: where in it, the thigh, the bend of the knee, and the shoe. */
const STRIDE: readonly (readonly [at: number, thigh: number, knee: number, foot: number])[] = [
  // Heel down ahead of him, over the top of it, and a long push out behind.
  [0, 0.58, 0.14, -0.26],
  [0.05, 0.38, 0.36, 0],
  [0.13, -0.08, 0.46, 0.04],
  [0.25, -0.78, 0.12, 0.72],
  // The heel comes up, passes under him, and the knee drives.
  [0.37, -0.72, 1.18, 1.75],
  [0.5, 0.02, 2.0, 1.8],
  [0.66, 1.12, 1.9, 0.7],
  [0.78, 1.36, 1.28, 0.05],
  [0.9, 1.0, 0.42, -0.4],
  [1, 0.58, 0.14, -0.26],
]
/** How much of a stride a foot is down for. */
export const DOWN = 0.25

export function stride(phase: number, out: [thigh: number, knee: number, foot: number]): void {
  const p = phase - Math.floor(phase)
  let i = 1
  while (STRIDE[i][0] < p) i++
  const [a, b] = [STRIDE[i - 1], STRIDE[i]]
  const u = (p - a[0]) / (b[0] - a[0])
  for (let k = 0; k < 3; k++) out[k] = a[k + 1] + (b[k + 1] - a[k + 1]) * u
}
