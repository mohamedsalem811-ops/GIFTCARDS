import { z } from 'zod';

const key32 = z.string().refine(v => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes in base64');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().default(4000),
  /** Where the customer returns after paying, and the only browser origin allowed to change data. */
  PUBLIC_WEB_URL: z.url(),
  /** The staff panel. Only this origin may change anything under /admin. */
  PUBLIC_ADMIN_URL: z.url().default('http://localhost:3001'),
  EZONE_BASE_URL: z.url(),
  EZONE_API_KEY: z.string().min(1),
  EZONE_WEBHOOK_SECRET: z.string().min(1),
  /** Encrypts the key of each stored card code. Replaced by AWS KMS before launch. */
  VAULT_KEY: key32,
  /** Hashes codes to find duplicates, and hashes login codes. */
  HASH_KEY: key32,
  /** Notifications to the phone app. `console` only prints them. */
  PUSH_PROVIDER: z.enum(['console', 'expo']).default('console'),
  /** Only needed if "enhanced push security" is switched on in the Expo account. */
  EXPO_ACCESS_TOKEN: z.string().optional(),
  SUPPLIER: z.enum(['simulated']).default('simulated'),
  FULUS_TOKEN: z.string().optional(),
  FULUS_BANK: z.string().optional(),
});

export type Config = z.output<typeof schema>;
export const CONFIG = Symbol('CONFIG');

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // Names only. Never print the values.
    throw new Error(`Bad configuration: ${parsed.error.issues.map(i => `${i.path.join('.')} (${i.message})`).join(', ')}`);
  }
  const c = parsed.data;
  if (c.NODE_ENV === 'production') {
    if (!c.EZONE_BASE_URL.startsWith('https://') || !c.PUBLIC_WEB_URL.startsWith('https://') || !c.PUBLIC_ADMIN_URL.startsWith('https://')) throw new Error('Production needs https URLs');
    if (c.SUPPLIER === 'simulated') throw new Error('The simulated supplier issues fake codes and cannot run in production');
  }
  return c;
}
