import type { BurnDoc } from './store'

/**
 * The burns from before the site kept a record of each (store.ts BurnDoc),
 * read from the chain on 23 Dec 2026. What each buyback spent is what left the
 * wallet, less the network fee. Together they are the 4,927,628.742264 $WICK
 * and 0.826191 SOL that the site had counted by then.
 */
const EARLY: Readonly<Record<string, readonly BurnDoc[]>> = {
  '7n6ZLMw5reZoFkhsjxVd5pjEw3d23EYpsZ7DTxCApump': [
    {
      sig: 'foADUPygWEETqGnHF5t3rTaqoNMRRefsLvGUjFm8xYimDqRKSGRpDRMUGLfftRxGsoomuE2WvEz4ucxTDtDaixE',
      buy: { sig: '3YzgUwDtPi8bb4RT4gjhN8MhtW7YgzAxZvyXjot7XvRpAwbooBCCFnAfGzawEAAFGEJL17WeTT6F3Cgd9w4h8YWe', sol: 0.200559205 },
      tokens: 733654.021172,
      at: Date.UTC(2026, 11, 23, 5, 16, 41),
    },
    {
      sig: '3SvLHUV8FXMVDFNFbQGFn81ePQsJZxEyytXbLkgf9HQebPfTqQyTRvmGGzPAxKa4YQp3vLMpXaizJxkAASX15EPV',
      buy: { sig: '57h5cMG2ijmVTPWT1Xhke81rshYtTjZmbAPXMhywzvpkEKGr7pKrht3xGn7tFGF8SJutPgenaQWxitz1EBRxSVk9', sol: 0.202250576 },
      tokens: 1048290.225937,
      at: Date.UTC(2026, 11, 22, 20, 13, 41),
    },
    {
      sig: '5qqu2RrPSe7ArGS9EKWmJ6UTh5VUHNTckRv3QmGwgSvZe6qjpP6ZM2BsMwn8bLmUNNFPstatvkLCxJguZCrnYanq',
      buy: { sig: 'fuaGK4E1y23UjyHgW69yJUKGekW99rhxs8ypGgf6VjnTf2LGQ1wYKT1cV38r8b86FqGpJcLDVV8xBGBuzCoFeH8', sol: 0.206952589 },
      tokens: 1800043.440269,
      at: Date.UTC(2026, 11, 22, 18, 46, 42),
    },
    {
      sig: '5cPEFfEP7ctaDvEBSDwZJyrrHactMzZDxqqoFvK1V9r5vcVThFPUQUnKDqqfd46TisPdpq2NJVchbooCTxBZrWrv',
      buy: { sig: 'yKV9wTrPipkjmz5QAe6TwX5bneFTx5Qa1XHXUdj75X51st2V9cpcyjB4DDSy9H1jDohU7TBWBNAhHg9sb1CGtLC', sol: 0.216428156 },
      tokens: 1345641.054886,
      at: Date.UTC(2026, 11, 22, 16, 43, 41),
    },
  ],
}

/** The recorded burns and the ones before them, newest first. */
export function everyBurn(mint: string, recorded: readonly BurnDoc[]): BurnDoc[] {
  const known = new Set(recorded.map(b => b.sig))
  return [...recorded, ...(EARLY[mint] ?? []).filter(b => !known.has(b.sig))].sort((a, b) => b.at - a.at)
}
