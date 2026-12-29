/** Pure price rules. No database, no clock. */
export interface PriceRule {
  marginBps: number; // 100 = 1%
  feeBps: number;
  bufferBps: number;
}
export interface RateLimits {
  maxDropBps: number;
  maxRiseBps: number;
}
export interface AgeLimits {
  warnAfterHours: number;
  stopAfterHours: number;
}

const ceilDiv = (a: bigint, b: bigint): bigint => (a + b - 1n) / b;

/** Cost in US cents, rate as LYD per USD x 1,000,000. Returns LYD thousandths, rounded up to half a dinar. */
export function sellPrice(costCents: bigint, rateMicro: bigint, r: PriceRule): bigint {
  const keep = 10000 - r.marginBps - r.feeBps;
  if (costCents <= 0n || rateMicro <= 0n || keep <= 0) throw new Error('invalid pricing input');
  return ceilDiv(costCents * rateMicro * BigInt(10000 + r.bufferBps), 100000n * BigInt(keep) * 500n) * 500n;
}

/** Real cost in LYD thousandths at this rate, rounded up. */
export const costInLyd = (costCents: bigint, rateMicro: bigint): bigint => ceilDiv(costCents * rateMicro, 100000n);

/** ratio is a decimal string with up to 8 decimals: US cents per minor unit of face value. */
export function costOfFace(faceMinor: bigint, ratio: string): bigint {
  const m = /^(\d+)(?:\.(\d{1,8}))?0*$/.exec(ratio);
  if (!m) throw new Error('invalid cost ratio');
  const scaled = BigInt(m[1]! + (m[2] ?? '').padEnd(8, '0'));
  return ceilDiv(faceMinor * scaled, 100_000_000n);
}

/** What the gateway keeps, rounded to the nearest thousandth. */
export const feeOf = (amount: bigint, feeBps: number): bigint => (amount * BigInt(feeBps) + 5000n) / 10000n;

export type RateDecision = 'APPLY' | 'HOLD_OLD_PRICE' | 'PAUSE_SALES';

/** high24h is the highest applied rate of the last 24 hours, so a big drop cannot pass in small steps. */
export function decideRate(next: bigint, current: bigint, high24h: bigint, s: RateLimits): RateDecision {
  if (next <= 0n) return 'PAUSE_SALES';
  if ((next - current) * 10000n > current * BigInt(s.maxRiseBps)) return 'PAUSE_SALES';
  if ((high24h - next) * 10000n > high24h * BigInt(s.maxDropBps)) return 'HOLD_OLD_PRICE';
  return 'APPLY';
}

export function rateAge(hours: number, s: AgeLimits): 'OK' | 'WARN' | 'PAUSE_SALES' {
  return hours >= s.stopAfterHours ? 'PAUSE_SALES' : hours >= s.warnAfterHours ? 'WARN' : 'OK';
}
