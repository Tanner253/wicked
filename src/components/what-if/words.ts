export const holders = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'holder' : 'holders'}`

/** The form that starts a look back, on its first page and under each result. */
const HELP = 'Any pump.fun coin, yours or not. It costs nothing and changes nothing.'
export const FIRST = { to: '/what-if', label: 'Which coin?', button: 'Look back', help: HELP } as const
export const ANOTHER = { ...FIRST, label: 'Try another coin' } as const
