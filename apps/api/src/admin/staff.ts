import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { StaffRole, StaffView } from '@leptis/contracts';
import type { Db, Q } from '../db.js';
import { isUnique } from '../db.js';
import { AppError } from '../errors.js';
import { audit } from '../settings.js';
import type { KeyWrapper } from '../vault.js';
import { base32, matchStep } from './totp.js';

export interface Staff {
  id: string;
  login: string;
  name: string;
  role: StaffRole;
}

const SESSION_HOURS = 12;
const IDLE_MINUTES = 60;
const SETUP_HOURS = 48;
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;

const hash = (token: string) => createHash('sha256').update(token).digest();
const cost = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((ok, no) => scrypt(password.normalize('NFKC'), salt, 32, cost, (e, k) => (e ? no(e) : ok(k))));

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await derive(password, salt)).toString('base64')}`;
}
async function passwordOk(password: string, stored: string | null): Promise<boolean> {
  // An unknown login costs the same time as a known one.
  const [salt, key] = (stored ?? `${Buffer.alloc(16).toString('base64')}.${Buffer.alloc(32).toString('base64')}`).split('.').map(v => Buffer.from(v, 'base64')) as [Buffer, Buffer];
  return timingSafeEqual(await derive(password, salt), key) && stored !== null;
}

export class StaffService {
  constructor(private readonly db: Db, private readonly keys: KeyWrapper) {}

  // ------------------------------------------------------------ signing in

  /** Every failure looks the same from outside, including a locked account. */
  async login(login: string, password: string, code: string): Promise<string> {
    const wrong = () => new AppError('WRONG_LOGIN', 401);
    // Count the try before checking it, so that many tries at once cannot slip past the limit.
    const s = await this.db.one<{ id: string; password_hash: string | null; totp_secret: Buffer | null }>(
      `UPDATE staff SET failures=CASE WHEN locked_until IS NULL THEN failures+1 ELSE 1 END,
              locked_until=CASE WHEN locked_until IS NULL AND failures+1 >= $2 THEN now()+make_interval(mins => $3) END
       WHERE login=$1 AND is_active AND (locked_until IS NULL OR locked_until <= now()) RETURNING id, password_hash, totp_secret`,
      [login, MAX_FAILURES, LOCK_MINUTES]);
    const good = await passwordOk(password, s?.password_hash ?? null);
    if (!s || !good || !s.totp_secret) throw wrong();
    const step = matchStep(await this.keys.unwrap(s.totp_secret, `staff:${s.id}`), code);
    if (step === null) throw wrong();
    return this.db.tx(async q => {
      // A code that was seen over someone's shoulder does not work a second time.
      const fresh = await q.one('UPDATE staff SET totp_step=$2, failures=0, locked_until=NULL WHERE id=$1 AND totp_step < $2 AND is_active RETURNING id', [s.id, step]);
      if (!fresh) throw wrong();
      const token = randomBytes(32).toString('base64url');
      await q.query('INSERT INTO staff_sessions(token_hash, staff_id, expires_at) VALUES($1,$2, now()+make_interval(hours => $3))', [hash(token), s.id, SESSION_HOURS]);
      await q.query('DELETE FROM staff_sessions WHERE expires_at < now()');
      await audit(q, login, 'staff.login', login);
      return token;
    });
  }

  async session(token: string | undefined): Promise<Staff | null> {
    if (!token) return null;
    return this.db.one<Staff>(
      `UPDATE staff_sessions t SET seen_at=now() FROM staff s
       WHERE t.token_hash=$1 AND s.id=t.staff_id AND s.is_active AND t.expires_at > now() AND t.seen_at > now()-make_interval(mins => $2)
       RETURNING s.id, s.login, s.name, s.role`, [hash(token), IDLE_MINUTES]);
  }

  async logout(token: string): Promise<void> {
    await this.db.query('DELETE FROM staff_sessions WHERE token_hash=$1', [hash(token)]);
  }

  // ------------------------------------------------------------ accounts

  /** Returns the secret part of a one-time setup link. It is shown once and only its hash is kept. */
  private async link(q: Q, id: string): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const secret = await this.keys.wrap(randomBytes(20), `staff:${id}`);
    await q.query('DELETE FROM staff_setups WHERE staff_id=$1', [id]);
    await q.query('INSERT INTO staff_setups(token_hash, staff_id, totp_secret, expires_at) VALUES($1,$2,$3, now()+make_interval(hours => $4))', [hash(token), id, secret, SETUP_HOURS]);
    return token;
  }

  async invite(input: { login: string; name: string; role: StaffRole }, by: string): Promise<{ setupToken: string }> {
    try {
      return await this.db.tx(async q => {
        const s = await q.one<{ id: string }>('INSERT INTO staff(login, name, role) VALUES($1,$2,$3) RETURNING id', [input.login, input.name, input.role]);
        await audit(q, by, 'staff.invite', input.login, { name: input.name, role: input.role });
        return { setupToken: await this.link(q, s!.id) };
      });
    } catch (e) {
      throw isUnique(e) ? new AppError('LOGIN_TAKEN', 409) : e;
    }
  }

  /** For a lost phone or a forgotten password. The old password and code stop working now. */
  reset(id: string, by: string): Promise<{ setupToken: string }> {
    return this.db.tx(async q => {
      const s = await q.one<{ login: string }>('UPDATE staff SET password_hash=NULL, totp_secret=NULL, failures=0, locked_until=NULL WHERE id=$1 AND is_active RETURNING login', [id]);
      if (!s) throw new AppError('NOT_FOUND', 404);
      await q.query('DELETE FROM staff_sessions WHERE staff_id=$1', [id]);
      await audit(q, by, 'staff.reset', s.login);
      return { setupToken: await this.link(q, id) };
    });
  }

  private setup(q: Q, token: string) {
    return q.one<{ staff_id: string; totp_secret: Buffer; login: string; name: string }>(
      `SELECT t.staff_id, t.totp_secret, s.login, s.name FROM staff_setups t JOIN staff s ON s.id=t.staff_id
       WHERE t.token_hash=$1 AND t.expires_at > now() AND s.is_active FOR UPDATE OF t`, [hash(token)]);
  }

  async openSetup(token: string): Promise<{ login: string; name: string; secret: string }> {
    const s = await this.setup(this.db, token);
    if (!s) throw new AppError('SETUP_EXPIRED', 410);
    return { login: s.login, name: s.name, secret: base32(await this.keys.unwrap(s.totp_secret, `staff:${s.staff_id}`)) };
  }

  async finishSetup(token: string, password: string, code: string): Promise<void> {
    const hashed = await hashPassword(password);
    await this.db.tx(async q => {
      const s = await this.setup(q, token);
      if (!s) throw new AppError('SETUP_EXPIRED', 410);
      if (password.toLowerCase().includes(s.login)) throw new AppError('WEAK_PASSWORD', 422);
      const step = matchStep(await this.keys.unwrap(s.totp_secret, `staff:${s.staff_id}`), code);
      if (step === null) throw new AppError('WRONG_CODE', 401);
      await q.query('UPDATE staff SET password_hash=$2, totp_secret=$3, totp_step=$4 WHERE id=$1', [s.staff_id, hashed, s.totp_secret, step]);
      await q.query('DELETE FROM staff_setups WHERE staff_id=$1', [s.staff_id]);
      await audit(q, s.login, 'staff.ready', s.login);
    });
  }

  async list(): Promise<StaffView[]> {
    const rows = await this.db.query<Staff & { is_active: boolean; ready: boolean; seen: Date | null }>(
      `SELECT s.id, s.login, s.name, s.role, s.is_active, s.password_hash IS NOT NULL ready, (SELECT max(seen_at) FROM staff_sessions t WHERE t.staff_id=s.id) seen
       FROM staff s ORDER BY s.is_active DESC, s.created_at`);
    return rows.map(r => ({ id: r.id, login: r.login, name: r.name, role: r.role, isActive: r.is_active, isReady: r.ready, seenAt: r.seen?.toISOString() ?? null }));
  }

  update(id: string, patch: { role?: StaffRole; isActive?: boolean }, by: Staff): Promise<void> {
    if (id === by.id) throw new AppError('NOT_YOURSELF', 409);
    return this.db.tx(async q => {
      const before = await q.one<{ login: string; role: string; is_active: boolean }>('SELECT login, role, is_active FROM staff WHERE id=$1 FOR UPDATE', [id]);
      if (!before) throw new AppError('NOT_FOUND', 404);
      const role = patch.role ?? before.role;
      const active = patch.isActive ?? before.is_active;
      await q.query('UPDATE staff SET role=$2, is_active=$3 WHERE id=$1', [id, role, active]);
      if (!active) {
        await q.query('DELETE FROM staff_sessions WHERE staff_id=$1', [id]);
        await q.query('DELETE FROM staff_setups WHERE staff_id=$1', [id]);
      }
      await audit(q, by.login, 'staff.change', before.login, { before: { role: before.role, isActive: before.is_active }, after: { role, isActive: active } });
    });
  }
}
