import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { Db } from './db.js';
import { AppError } from './errors.js';
import { acc, balanceOf, post } from './ledger.js';

export interface SmsSender {
  send(phone: string, text: string): Promise<void>;
}

/** Development only: prints instead of sending. */
export class ConsoleSms implements SmsSender {
  async send(phone: string, text: string) { console.log(`[sms to ${phone}] ${text}`); }
}

export interface Session {
  customerId: string;
  verified: boolean;
  /** Only after it was proven by code. */
  phone: string | null;
}

const SESSION_DAYS = 90;
type Purpose = 'login' | 'delete';
/** Balances that belonged to deleted accounts. Still owed, so it stays a liability until the owner decides. */
const CLOSED = 'liability:balance:closed';
const hash = (token: string) => createHash('sha256').update(token).digest();

export class AuthService {
  constructor(private readonly db: Db, private readonly sms: SmsSender, private readonly hashKey: Buffer) {}

  /** A code asked for one purpose does not work for the other. */
  private codeHash(phone: string, code: string, purpose: Purpose): Buffer {
    return createHmac('sha256', this.hashKey).update(purpose === 'login' ? `otp:${phone}:${code}` : `otp:${purpose}:${phone}:${code}`).digest();
  }

  private async open(q: Pick<Db, 'query'>, customerId: string): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await q.query(`INSERT INTO sessions(token_hash, customer_id, expires_at) VALUES($1,$2, now() + make_interval(days => $3))`, [hash(token), customerId, SESSION_DAYS]);
    return token;
  }

  /** A visitor can buy without an account. The session is what gives access to the code later. */
  guest(): Promise<string> {
    return this.db.tx(async q => {
      const c = await q.one<{ id: string }>('INSERT INTO customers DEFAULT VALUES RETURNING id');
      return this.open(q, c!.id);
    });
  }

  async session(token: string | undefined): Promise<Session | null> {
    if (!token) return null;
    const r = await this.db.one<{ customer_id: string; phone: string | null; is_blocked: boolean }>(
      `SELECT s.customer_id, c.phone, c.is_blocked FROM sessions s JOIN customers c ON c.id=s.customer_id
       WHERE s.token_hash=$1 AND s.expires_at > now()`, [hash(token)]);
    if (!r) return null;
    if (r.is_blocked) throw new AppError('BLOCKED', 403);
    return { customerId: r.customer_id, verified: r.phone !== null, phone: r.phone };
  }

  async logout(token: string): Promise<void> {
    await this.db.query('DELETE FROM sessions WHERE token_hash=$1', [hash(token)]);
  }

  async requestCode(phone: string, purpose: Purpose = 'login'): Promise<void> {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.db.tx(async q => {
      await q.query('SELECT pg_advisory_xact_lock(727003, hashtext($1))', [phone]);
      const recent = await q.one<{ n: number }>(`SELECT count(*)::int n FROM otp_challenges WHERE phone=$1 AND created_at > now() - interval '15 minutes'`, [phone]);
      if (recent!.n >= 3) throw new AppError('TOO_MANY_CODES', 429);
      await q.query(`INSERT INTO otp_challenges(phone, code_hash, expires_at) VALUES($1,$2, now() + interval '5 minutes')`, [phone, this.codeHash(phone, code, purpose)]);
    });
    await this.sms.send(phone, purpose === 'login' ? `رمز ليبتس كارد: ${code}. لا تعطيه لأي شخص.` : `رمز حذف حسابك في ليبتس كارد: ${code}. لو مش إنت اللي طلبته، تجاهله ولا تعطيه لأي شخص.`);
  }

  /** Returns a new session token. Orders and cart made as a guest in this browser move to the account. */
  private useCode(phone: string, code: string, purpose: Purpose): Promise<boolean> {
    return this.db.tx(async q => {
      const c = await q.one<{ id: string; code_hash: Buffer }>(
        `UPDATE otp_challenges SET attempts=attempts+1
         WHERE id=(SELECT id FROM otp_challenges WHERE phone=$1 ORDER BY created_at DESC LIMIT 1)
           AND used_at IS NULL AND expires_at > now() AND attempts < 5 RETURNING id, code_hash`, [phone]);
      if (!c || !timingSafeEqual(c.code_hash, this.codeHash(phone, code, purpose))) return false;
      await q.query('UPDATE otp_challenges SET used_at=now() WHERE id=$1', [c.id]);
      return true;
    });
  }

  async verifyCode(phone: string, code: string, current: Session | null): Promise<string> {
    if (!(await this.useCode(phone, code, 'login'))) throw new AppError('WRONG_CODE', 401);

    return this.db.tx(async q => {
      await q.query('INSERT INTO customers(phone) VALUES($1) ON CONFLICT (phone) DO NOTHING', [phone]);
      const me = await q.one<{ id: string; is_blocked: boolean }>('SELECT id, is_blocked FROM customers WHERE phone=$1', [phone]);
      if (me!.is_blocked) throw new AppError('BLOCKED', 403);
      if (current && !current.verified) {
        await q.query('UPDATE orders SET buyer_id=$2 WHERE buyer_id=$1', [current.customerId, me!.id]);
        await q.query(
          `INSERT INTO cart_items SELECT $2, variant_id, face_minor, quantity, added_at FROM cart_items WHERE customer_id=$1
           ON CONFLICT DO NOTHING`, [current.customerId, me!.id]);
        await q.query('DELETE FROM cart_items WHERE customer_id=$1', [current.customerId]);
        await q.query('UPDATE push_devices SET customer_id=$2 WHERE customer_id=$1', [current.customerId, me!.id]);
        await q.query('DELETE FROM sessions WHERE customer_id=$1', [current.customerId]);
      }
      return this.open(q, me!.id);
    });
  }

  // ------------------------------------------------------------ deleting an account

  /** Nothing may be in motion: a card on its way, a payment being checked, or money not yet returned. */
  private async busy(q: Pick<Db, 'one'>, customerId: string): Promise<boolean> {
    const r = await q.one<{ busy: boolean }>(
      `SELECT EXISTS(SELECT 1 FROM orders o WHERE o.buyer_id=$1 AND (o.status IN ('PROCESSING','NEEDS_REVIEW')
         OR (o.status='AWAITING_PAYMENT' AND EXISTS(SELECT 1 FROM payment_attempts a WHERE a.order_id=o.id AND a.status='PENDING'))
         OR EXISTS(SELECT 1 FROM refunds r WHERE r.order_id=o.id AND r.status='PENDING'))) busy`, [customerId]);
    return r!.busy;
  }

  /** First step: says what will be lost and sends a code to the account's own number. */
  async askToDelete(session: Session): Promise<{ balanceMinor: number }> {
    if (!session.phone) throw new AppError('LOGIN_REQUIRED', 403);
    if (await this.busy(this.db, session.customerId)) throw new AppError('ACCOUNT_BUSY', 409);
    await this.requestCode(session.phone, 'delete');
    return { balanceMinor: Number(-(await balanceOf(this.db, acc.balance(session.customerId)))) };
  }

  /**
   * Removes the number, every session, the cart and the phone addresses. Orders and the books stay, with no way in.
   * `balanceMinor` is the balance the customer was shown and agreed to give up.
   */
  async deleteAccount(session: Session, code: string, balanceMinor: number): Promise<void> {
    const phone = session.phone;
    if (!phone) throw new AppError('LOGIN_REQUIRED', 403);
    if (!(await this.useCode(phone, code, 'delete'))) throw new AppError('WRONG_CODE', 401);
    await this.db.tx(async q => {
      await q.query('SELECT 1 FROM customers WHERE id=$1 FOR UPDATE', [session.customerId]); // the same lock as paying with balance
      if (await this.busy(q, session.customerId)) throw new AppError('ACCOUNT_BUSY', 409);
      const left = -(await balanceOf(q, acc.balance(session.customerId)));
      if (left !== BigInt(balanceMinor)) throw new AppError('BALANCE_CHANGED', 409, { balanceMinor: Number(left) });
      await post(q, `close:${session.customerId}`, [
        { account: acc.balance(session.customerId), ccy: 'LYD', minor: left },
        { account: CLOSED, ccy: 'LYD', minor: -left },
      ]);
      for (const table of ['sessions', 'push_devices', 'cart_items']) await q.query(`DELETE FROM ${table} WHERE customer_id=$1`, [session.customerId]);
      await q.query('DELETE FROM otp_challenges WHERE phone=$1', [phone]);
      await q.query('UPDATE customers SET phone=NULL, deleted_at=now() WHERE id=$1', [session.customerId]);
    });
  }
}
