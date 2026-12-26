import { answerWrapped } from '@/live/wrapped-http'

/** One wallet's year on $WICK, with the coin's own around it. */
export async function GET(req: Request, { params }: RouteContext<'/api/live/wrapped/[address]'>) {
  return answerWrapped(req, (await params).address)
}
