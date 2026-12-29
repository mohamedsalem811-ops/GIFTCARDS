import { z } from 'zod';
import type { Q } from './db.js';

const bps = z.number().int().min(0).max(9000);
const amount = z.number().int().positive().nullable();

const schemas = {
  pricing: z.object({
    /** General profit margin. Nothing without its own margin is sold until the owner sets it. */
    marginBps: bps.nullable().default(null),
    bufferBps: bps.default(100),
    maxDropBps: bps.default(300),
    maxRiseBps: bps.default(1000),
    warnAfterHours: z.number().positive().default(24),
    stopAfterHours: z.number().positive().default(36),
    /** A bigger fall in supplier cost waits for approval. It may be a mistake in their data. */
    maxCostDropBps: bps.default(1000),
    priceHoldMinutes: z.number().int().min(5).max(60).default(10),
  }),
  sales: z.object({
    ezoneOpen: z.boolean().default(true),
    supplierOpen: z.boolean().default(true),
    /** All in LYD thousandths, over the last 24 hours. null means no limit. */
    storeDailyCapMinor: amount.default(null),
    guestDailyLimitMinor: amount.default(null),
    verifiedDailyLimitMinor: amount.default(null),
    supplierStaleHours: z.number().positive().default(6),
    /** Until the owner opens the shop, only the test numbers can order. */
    launched: z.boolean().default(false),
    testPhones: z.array(z.string()).max(20).default([]),
    /** Receives a message when something that must work stops working. */
    alertPhone: z.string().nullable().default(null),
  }),
  look: z.object({
    /** AUTO follows the date: snow from 15 December to 5 January, sea in summer. */
    season: z.enum(['AUTO', 'NONE', 'SNOW', 'SEA']).default('AUTO'),
    /** Optional last day, as a date in Libya. After it the look goes back to AUTO. */
    until: z.iso.date().nullable().default(null),
  }),
};

type Schemas = typeof schemas;
export type Settings<K extends keyof Schemas> = z.output<Schemas[K]>;

export async function getSettings<K extends keyof Schemas>(q: Q, key: K): Promise<Settings<K>> {
  const row = await q.one<{ value: unknown }>('SELECT value FROM settings WHERE key=$1', [key]);
  return schemas[key].parse(row?.value ?? {}) as Settings<K>;
}

export async function setSettings<K extends keyof Schemas>(q: Q, key: K, patch: Partial<Settings<K>>, by: string): Promise<Settings<K>> {
  const before = await getSettings(q, key);
  const after = schemas[key].parse({ ...before, ...patch }) as Settings<K>;
  await q.query(
    `INSERT INTO settings(key, value, updated_by) VALUES($1,$2,$3)
     ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=now()`,
    [key, JSON.stringify(after), by],
  );
  await audit(q, by, 'settings.change', key, { before, after });
  return after;
}

export async function audit(q: Q, actor: string, action: string, target: string | null, data: object = {}): Promise<void> {
  await q.query('INSERT INTO audit_log(actor, action, target, data) VALUES($1,$2,$3,$4)', [actor, action, target, JSON.stringify(data)]);
}
