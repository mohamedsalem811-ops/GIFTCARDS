import { createHmac, timingSafeEqual } from 'node:crypto';

/** Six-digit codes that change every 30 seconds (RFC 6238), as shown by Google Authenticator and similar apps. */
const STEP_SECONDS = 30;

export function codeAt(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const at = mac[19]! & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

export const currentStep = (now = Date.now()): number => Math.floor(now / 1000 / STEP_SECONDS);

/** Returns the step the code belongs to, or null. One step either way covers a phone whose clock is a little off. */
export function matchStep(secret: Buffer, code: string, now = Date.now()): number | null {
  const given = Buffer.from(code.padStart(6).slice(0, 6));
  for (const d of [0, -1, 1]) {
    const step = currentStep(now) + d;
    if (timingSafeEqual(Buffer.from(codeAt(secret, step)), given)) return step;
  }
  return null;
}

export function base32(bytes: Buffer): string {
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  return (bits.match(/.{1,5}/g) ?? []).map(b => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(b.padEnd(5, '0'), 2)]).join('');
}
