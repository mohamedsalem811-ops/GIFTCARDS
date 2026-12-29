import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

/** Protects the per-code keys. AWS KMS will implement this in production. */
export interface KeyWrapper {
  wrap(key: Buffer, context: string): Promise<Buffer>;
  unwrap(wrapped: Buffer, context: string): Promise<Buffer>;
}

function seal(key: Buffer, plain: Buffer, aad: string): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(aad));
  return Buffer.concat([iv, c.update(plain), c.final(), c.getAuthTag()]);
}

function open(key: Buffer, box: Buffer, aad: string): Buffer {
  const d = createDecipheriv('aes-256-gcm', key, box.subarray(0, 12)).setAAD(Buffer.from(aad));
  d.setAuthTag(box.subarray(-16));
  return Buffer.concat([d.update(box.subarray(12, -16)), d.final()]);
}

export class LocalKeyWrapper implements KeyWrapper {
  constructor(private readonly master: Buffer) {}
  async wrap(key: Buffer, context: string) { return seal(this.master, key, context); }
  async unwrap(wrapped: Buffer, context: string) { return open(this.master, wrapped, context); }
}

export interface Sealed {
  ciphertext: Buffer;
  wrappedKey: Buffer;
  fingerprint: Buffer;
}

/** Each code has its own key. The row id is bound in, so a sealed code cannot be moved to another row. */
export class Vault {
  constructor(private readonly keys: KeyWrapper, private readonly hashKey: Buffer) {}

  async seal(rowId: string, payload: Record<string, string>): Promise<Sealed> {
    const key = randomBytes(32);
    const canonical = JSON.stringify(Object.entries(payload).sort(([a], [b]) => (a < b ? -1 : 1)));
    return {
      ciphertext: seal(key, Buffer.from(JSON.stringify(payload)), rowId),
      wrappedKey: await this.keys.wrap(key, rowId),
      fingerprint: createHmac('sha256', this.hashKey).update(`code:${canonical}`).digest(),
    };
  }

  async open(rowId: string, ciphertext: Buffer, wrappedKey: Buffer): Promise<Record<string, string>> {
    return JSON.parse(open(await this.keys.unwrap(wrappedKey, rowId), ciphertext, rowId).toString());
  }
}
