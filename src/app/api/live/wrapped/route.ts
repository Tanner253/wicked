import { answerWrapped } from '@/live/wrapped-http'

/** The coin's year, for whoever has no wallet in it. */
export const GET = (req: Request) => answerWrapped(req, null)
