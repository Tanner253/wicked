# Contributing

Found something that could move money or change who is paid? Don't open an issue. See [SECURITY.md](SECURITY.md).

## Setup

Node 22.13 or later. No settings are needed: without any, the site runs the demo.

```bash
npm ci
npm run dev        # http://localhost:3000
```

Never put production values in a local `.env` file. With the live coin and database set, a local server writes to that database, and with the payout key and `PAYOUTS_ENABLED=true` it pays.

## Checks

CI runs these on every pull request. Run them first:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

One file at a time: `npx vitest run src/live/settle.test.ts`

### Against MongoDB

`npm test` uses an in-memory store. To run the store contract and all of settlement against MongoDB as well:

```bash
TEST_MONGODB_URI=<a test cluster> npm test
```

It uses a randomly named database, which the tests drop afterwards. Never point it at production.

### Rehearse on a real coin

```bash
REHEARSE_MINT=<a pump.fun coin> npx vitest run src/live/rehearsal.test.ts
```

- It imports that coin's trades from mainnet, works out a practice round on them and simulates a payout. It checks the biggest holders against their real balances.
- It reads only. Nothing is signed with a real key and nothing is sent.
- Pick a coin with a few hundred transactions. For a busier one, set `SOLANA_RPC_URL` to a paid RPC.
- It uses the reward settings in `TOPBLAST_LISTING`, if set.

These commands are for bash. In PowerShell, set the variable first: `$env:REHEARSE_MINT="<a pump.fun coin>"`.

## Style

- TypeScript in strict mode. No `any` to get past the compiler.
- Keep `src/engine/` pure: no network, no database, no reading the clock.
- Anything that moves money, or decides who gets it, comes with a test. Tests sit beside the code as `*.test.ts`.
- Say why in comments, in plain words. Match the file you are in: single quotes, no semicolons.
- One change per pull request, and say what a user would notice.
- This Next.js version differs from older ones. Read the guides in `node_modules/next/dist/docs/` before changing routing or caching.

## A good issue

- **A bug:** what you did, what you expected, what happened, and the round number, wallet or transaction if there is one.
- **A question about a round:** link the round's page, and say what "Run the rules again" showed.
- **An audit finding:** file and line, the steps, what an attacker gains and what it costs them.

No licence has been picked yet, so please ask before starting on anything large.
