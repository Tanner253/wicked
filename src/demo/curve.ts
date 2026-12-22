/**
 * A constant-product bonding curve with pump.fun's launch reserves, so demo
 * prices move the way a real launch does: every buy pushes the price up and
 * every sell pulls it down. Fees are left out; the demo takes its pot fee
 * separately.
 */
export class BondingCurve {
  constructor(
    public virtualSol = 30,
    public virtualTokens = 1_073_000_000,
  ) {}

  get price(): number {
    return this.virtualSol / this.virtualTokens
  }

  /** Spend `sol`, get tokens. */
  buy(sol: number): number {
    if (!(sol > 0)) return 0
    const k = this.virtualSol * this.virtualTokens
    const nextSol = this.virtualSol + sol
    const out = this.virtualTokens - k / nextSol
    this.virtualSol = nextSol
    this.virtualTokens -= out
    return out
  }

  /** Sell `tokens`, get SOL. */
  sell(tokens: number): number {
    if (!(tokens > 0)) return 0
    const k = this.virtualSol * this.virtualTokens
    const nextTokens = this.virtualTokens + tokens
    const out = this.virtualSol - k / nextTokens
    this.virtualTokens = nextTokens
    this.virtualSol -= out
    return out
  }
}
