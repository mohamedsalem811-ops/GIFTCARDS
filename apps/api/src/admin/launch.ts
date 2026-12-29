import type { LaunchItem, LaunchView } from '@leptis/contracts';
import type { EzoneClient } from '@leptis/payments';
import type { Config } from '../config.js';
import type { Db } from '../db.js';
import { AppError } from '../errors.js';
import { rateState } from '../rates.js';
import { audit, getSettings, setSettings } from '../settings.js';
import type { Staff } from './staff.js';

type Group = LaunchItem['group'];
/** Things only a person can know. `days` is how long a confirmation stays true. */
const hand: Record<string, { group: Group; days?: number }> = {
  FEES_CONTRACT: { group: 'PRICES' },
  EZONE_PAGE: { group: 'SHOP' }, REAL_PURCHASES: { group: 'SHOP' }, REAL_REFUND: { group: 'SHOP' }, PICTURE_RIGHTS: { group: 'SHOP' }, SUPPLIER_LIBYA: { group: 'SHOP' },
  BUYER_LIMITS: { group: 'WORK' }, STORE_CAP: { group: 'WORK' }, SUPPORT_AND_TERMS: { group: 'WORK' },
  NO_SECRETS: { group: 'SAFETY' }, BACKUP_RESTORED: { group: 'SAFETY', days: 30 }, OUTSIDE_TEST: { group: 'SAFETY' },
};

export class LaunchService {
  private gateway: { at: number; ids: Promise<number[] | null> } | null = null;
  constructor(private readonly db: Db, private readonly ezone: EzoneClient, private readonly config: Config, private readonly realSms: boolean) {}

  private methods(): Promise<number[] | null> {
    if (!this.gateway || Date.now() - this.gateway.at > 60_000) this.gateway = { at: Date.now(), ids: this.ezone.methods().then(l => l.map(m => m.id), () => null) };
    return this.gateway.ids;
  }

  private async auto(): Promise<Record<string, [Group, boolean]>> {
    const { db } = this;
    const [p, s] = [await getSettings(db, 'pricing'), await getSettings(db, 'sales')];
    const yes = async (sql: string, params: unknown[] = []) => (await db.one<{ ok: boolean }>(`SELECT (${sql}) ok`, params))?.ok === true;
    const rate = await rateState(db);
    const ids = await this.methods();
    const enabled = await db.query<{ id: number; ok: boolean }>(`SELECT gateway_method_id id, fee_bps IS NOT NULL AND logo_key <> '' ok FROM payment_methods WHERE is_enabled`);
    const tried = (target: string) => yes(
      `(SELECT count(DISTINCT data->>'open') FROM audit_log WHERE action='switch' AND target=$1 AND at > now()-interval '7 days') = 2`, [target]);
    return {
      RATE_FRESH: ['PRICES', rate.rateMicro !== null && !rate.warnOld],
      MARGINS: ['PRICES', await yes(`EXISTS (SELECT 1 FROM products WHERE is_active) AND NOT EXISTS (
        SELECT 1 FROM products p JOIN brands b ON b.id=p.brand_id JOIN categories c ON c.code=b.category WHERE p.is_active AND coalesce(p.margin_bps, c.margin_bps, $1::int) IS NULL)`, [p.marginBps])],
      PRICE_GUARDS: ['PRICES', p.bufferBps >= 100 && p.maxDropBps <= 300 && p.maxRiseBps <= 1000 && p.warnAfterHours <= 24 && p.stopAfterHours <= 36 && p.priceHoldMinutes <= 10],
      EZONE_LIVE: ['SHOP', this.config.EZONE_BASE_URL.startsWith('https://api.ezonepay.ly') && ids !== null],
      EZONE_NOTICES: ['SHOP', await yes(`EXISTS (SELECT 1 FROM gateway_events WHERE received_at > now()-interval '7 days')`)],
      METHODS_READY: ['SHOP', enabled.length > 0 && enabled.every(m => m.ok)],
      METHODS_MATCH: ['SHOP', ids !== null && enabled.length > 0 && enabled.every(m => ids.includes(m.id))],
      SUPPLIER_REAL: ['SHOP', this.config.SUPPLIER !== 'simulated'],
      SYNC_OK: ['SHOP', await yes(`EXISTS (SELECT 1 FROM suppliers WHERE is_enabled) AND NOT EXISTS (
        SELECT 1 FROM suppliers WHERE is_enabled AND (last_sync_ok_at IS NULL OR last_sync_ok_at < now()-make_interval(secs => $1::float8*3600)))`, [s.supplierStaleHours])],
      PRODUCTS_READY: ['SHOP', await yes(`EXISTS (SELECT 1 FROM products WHERE is_active) AND NOT EXISTS (
        SELECT 1 FROM products p JOIN brands b ON b.id=p.brand_id WHERE p.is_active AND (p.image_key IS NULL OR b.redeem_ar IS NULL
          OR NOT EXISTS (SELECT 1 FROM variants v WHERE v.product_id=p.id AND v.is_active)
          OR EXISTS (SELECT 1 FROM variants v WHERE v.product_id=p.id AND v.is_active AND NOT EXISTS (SELECT 1 FROM supplier_items i WHERE i.variant_id=v.id AND i.cost_ratio IS NOT NULL)
                       AND NOT EXISTS (SELECT 1 FROM vault_codes c WHERE c.variant_id=v.id AND c.status='AVAILABLE'))))`)],
      SUPPLIER_BALANCE: ['SHOP', await yes(`EXISTS (SELECT 1 FROM suppliers WHERE is_enabled AND min_balance_cents > 0 AND balance_cents >= min_balance_cents)`)],
      MESSAGES: ['WORK', this.realSms && !(await yes(`EXISTS (SELECT 1 FROM notifications WHERE sent_at IS NULL AND tries >= 3 AND next_try_at > now()-interval '1 day')`))],
      STOPS_TRIED: ['WORK', (await tried('ezone')) && (await tried('supplier'))],
      TWO_PEOPLE: ['SAFETY', await yes(`(SELECT count(*) FROM staff WHERE is_active AND totp_secret IS NOT NULL AND role IN ('OWNER','MANAGER')) >= 2`)],
      SECOND_STEP: ['SAFETY', await yes(`EXISTS (SELECT 1 FROM staff WHERE is_active) AND NOT EXISTS (SELECT 1 FROM staff WHERE is_active AND totp_secret IS NULL)`)],
      BOOKS_OK: ['SAFETY', await yes(`coalesce((SELECT at > now()-interval '36 hours' AND problems='[]' FROM reconciliations ORDER BY id DESC LIMIT 1), false)`)],
    };
  }

  async view(): Promise<LaunchView> {
    const [s, auto] = [await getSettings(this.db, 'sales'), await this.auto()];
    const rows = await this.db.query<{ item: string; is_done: boolean; note: string; name: string; at: Date; days: number }>(
      `SELECT DISTINCT ON (l.item) l.item, l.is_done, l.note, s.name, l.at, extract(epoch FROM now()-l.at)::float8/86400 days FROM launch_confirmations l JOIN staff s ON s.id=l.staff_id ORDER BY l.item, l.id DESC`);
    const done = new Map(rows.map(r => [r.item, r]));
    // A limit cannot be confirmed as set while it is empty.
    const set: Record<string, boolean> = { BUYER_LIMITS: s.guestDailyLimitMinor !== null && s.verifiedDailyLimitMinor !== null, STORE_CAP: s.storeDailyCapMinor !== null };
    return {
      launched: s.launched, testPhones: s.testPhones, alertPhone: s.alertPhone,
      items: [
        ...Object.entries(auto).map(([code, [group, ok]]): LaunchItem => ({ code, group, by: 'AUTO', ok, confirmed: null })),
        ...Object.entries(hand).map(([code, h]): LaunchItem => {
          const c = done.get(code);
          const ok = c?.is_done === true && (h.days === undefined || c.days < h.days) && set[code] !== false;
          return { code, group: h.group, by: 'HAND', ok, confirmed: c?.is_done ? { name: c.name, at: c.at.toISOString(), note: c.note } : null };
        }),
      ],
    };
  }

  async confirm(item: string, isDone: boolean, note: string, by: Staff): Promise<void> {
    if (!Object.hasOwn(hand, item)) throw new AppError('INVALID', 422);
    await this.db.tx(async q => {
      await q.query('INSERT INTO launch_confirmations(item, is_done, note, staff_id) VALUES($1,$2,$3,$4)', [item, isDone, note, by.id]);
      await audit(q, by.login, 'launch.confirm', item, { isDone, note });
    });
  }

  /** Opens the shop to everyone. Checked again here, whatever the button showed. */
  async open(by: Staff): Promise<void> {
    const v = await this.view();
    if (v.launched) throw new AppError('ALREADY_OPEN', 409);
    const missing = v.items.filter(i => !i.ok).map(i => i.code);
    if (missing.length) throw new AppError('NOT_READY', 409, missing);
    await this.db.tx(async q => {
      await setSettings(q, 'sales', { launched: true }, by.login);
      await audit(q, by.login, 'launch.open', null);
    });
  }

  /** After launch, tells the owner once a day about each automatic check that stopped passing. Trying the stop buttons weekly is not an emergency. */
  async alert(): Promise<void> {
    const s = await getSettings(this.db, 'sales');
    if (!s.launched || !s.alertPhone) return;
    const broken = Object.entries(await this.auto()).filter(([code, [, ok]]) => !ok && code !== 'STOPS_TRIED').map(([code]) => code);
    for (const code of broken) {
      await this.db.query(
        `INSERT INTO notifications(dedupe_key, phone, kind, data) VALUES('alert:' || $1 || ':' || to_char(now() AT TIME ZONE 'Africa/Tripoli','YYYY-MM-DD'), $2, 'ALERT', $3) ON CONFLICT DO NOTHING`,
        [code, s.alertPhone, JSON.stringify({ code })]);
    }
  }
}
