import type { Db, Q } from './db.js';
import { decideRate, rateAge } from './pricing.js';
import { audit, getSettings } from './settings.js';

export interface RateState {
  /** Rate to price with, or null when nothing may be sold. */
  rateMicro: bigint | null;
  reason: 'NO_RATE' | 'RATE_PAUSED' | 'RATE_TOO_OLD' | null;
  warnOld: boolean;
  observedAt: Date | null;
}

export async function rateState(q: Q): Promise<RateState> {
  const s = await getSettings(q, 'pricing');
  const r = await q.one<{ rate_micro: bigint; observed_at: Date; paused: boolean; hours: number }>(
    `SELECT f.rate_micro, f.observed_at, extract(epoch FROM now()-f.observed_at)::float8/3600 hours,
            EXISTS (SELECT 1 FROM fx_rates p WHERE p.id > f.id AND p.status='PAUSED') paused
     FROM fx_rates f WHERE f.status='APPLIED' ORDER BY f.id DESC LIMIT 1`,
  );
  if (!r) return { rateMicro: null, reason: 'NO_RATE', warnOld: false, observedAt: null };
  const age = rateAge(r.hours, s);
  const reason = r.paused ? 'RATE_PAUSED' : age === 'PAUSE_SALES' ? 'RATE_TOO_OLD' : null;
  return { rateMicro: reason ? null : r.rate_micro, reason, warnOld: age === 'WARN', observedAt: r.observed_at };
}

export type RateStatus = 'APPLIED' | 'HELD' | 'PAUSED' | 'IGNORED';

export class RatesService {
  constructor(private readonly db: Db) {}

  /** Takes a rate from a source and decides what it may do to prices. */
  submit(source: string, rateMicro: bigint, observedAt: Date): Promise<RateStatus> {
    return this.db.tx(async q => {
      await q.query('SELECT pg_advisory_xact_lock(727002)');
      const s = await getSettings(q, 'pricing');
      const current = await q.one<{ id: bigint; rate_micro: bigint; observed_at: Date }>(
        `SELECT id, rate_micro, observed_at FROM fx_rates WHERE status='APPLIED' ORDER BY id DESC LIMIT 1`);
      // An older reading must not replace a newer one, and a clock error must not keep a rate fresh forever.
      if (observedAt.getTime() > Date.now() + 5 * 60_000) throw new Error('rate is dated in the future');
      if (current && observedAt < current.observed_at) return 'IGNORED';

      let status: RateStatus = 'APPLIED';
      if (current) {
        const high = await q.one<{ m: bigint }>(
          `SELECT max(rate_micro) m FROM fx_rates WHERE status='APPLIED' AND (received_at > now() - interval '24 hours' OR id=$1)`, [current.id]);
        const d = decideRate(rateMicro, current.rate_micro, high!.m, s);
        status = d === 'APPLY' ? 'APPLIED' : d === 'HOLD_OLD_PRICE' ? 'HELD' : 'PAUSED';
      }
      const last = await q.one<{ id: bigint; rate_micro: bigint; status: string }>('SELECT id, rate_micro, status FROM fx_rates ORDER BY id DESC LIMIT 1');
      if (last && last.rate_micro === rateMicro && last.status === status) {
        await q.query('UPDATE fx_rates SET observed_at=$2, received_at=now() WHERE id=$1', [last.id, observedAt]);
      } else {
        await q.query('INSERT INTO fx_rates(source, rate_micro, observed_at, status) VALUES($1,$2,$3,$4)', [source, rateMicro, observedAt, status]);
      }
      return status;
    });
  }

  /** A person sets the rate. Used as the manual fallback, and to accept a rate that was held or paused. */
  setManually(rateMicro: bigint, by: string): Promise<void> {
    if (rateMicro <= 0n) throw new Error('invalid rate');
    return this.db.tx(async q => {
      await q.query('SELECT pg_advisory_xact_lock(727002)');
      await q.query(`INSERT INTO fx_rates(source, rate_micro, observed_at, status, decided_by) VALUES('manual',$1,now(),'APPLIED',$2)`, [rateMicro, by]);
      await audit(q, by, 'rate.set', null, { rateMicro: rateMicro.toString() });
    });
  }
}

/** Sakk (bank certificate) rate for USD. Docs: https://fulus.ly/docs, GET /rates/banks. */
export async function fetchFulus(token: string, bank: string, baseUrl = 'https://fulus.ly/api/v1'): Promise<{ rateMicro: bigint; observedAt: Date }> {
  const res = await fetch(`${baseUrl}/rates/banks?currency=USD`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
    redirect: 'error',
  });
  if (!res.ok) throw new Error(`fulus ${res.status}`);
  const body = (await res.json()) as { data?: { bank?: string; rate?: number | string; timestamp?: string }[] };
  const row = body.data?.find(r => r.bank === bank);
  const rate = Number(row?.rate);
  const observedAt = new Date(row?.timestamp ?? NaN);
  if (!row || !(rate > 0) || Number.isNaN(observedAt.getTime())) throw new Error(`fulus: no usable rate for ${bank}`);
  return { rateMicro: BigInt(Math.round(rate * 1_000_000)), observedAt };
}
