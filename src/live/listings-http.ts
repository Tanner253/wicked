import 'server-only'
import { errorText } from './errors'
import { Refused, getListings, type Listings } from './listings-server'

/** What the listing routes answer with. Only a `Refused` is passed on as it is: anything else could quote a setting. */

export const NO_STORE = { 'Cache-Control': 'no-store' }
const TRY_AGAIN = 'Something didn’t answer on our side. Try again in a moment.'

/** The largest there is, a listing with ten team wallets, is about 1 KB. */
const MAX_BODY = 4_000

/** What was sent, as an object. Anything else is an empty one, which every route turns down by itself. */
export async function bodyOf(req: Request): Promise<Record<string, unknown>> {
  const tooMuch = () => new Refused('That is too much to be a listing.', 413)
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) throw tooMuch()
  const text = await req.text()
  if (text.length > MAX_BODY) throw tooMuch()
  try {
    const body: unknown = JSON.parse(text)
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {}
  } catch {
    throw new Refused('That isn’t JSON.')
  }
}

export async function answer(run: (listings: Listings) => Promise<Response>): Promise<Response> {
  try {
    const listings = await getListings()
    if (!listings) return Response.json({ error: 'Listings aren’t open yet.' }, { status: 503, headers: NO_STORE })
    return await run(listings)
  } catch (err) {
    if (err instanceof Refused) return Response.json({ error: err.message }, { status: err.status, headers: NO_STORE })
    // The visitor is told to try again; the reason is for the operator's log, with every key and address of ours cut out.
    console.error(`listings: ${errorText(err)}`)
    return Response.json({ error: TRY_AGAIN }, { status: 503, headers: NO_STORE })
  }
}
