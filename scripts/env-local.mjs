import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
if (existsSync(new URL('.env', root))) {
  console.log('.env already exists, nothing changed');
} else {
  const text = readFileSync(new URL('.env.example', root), 'utf8').replace(/^(VAULT_KEY|HASH_KEY)=$/gm, (_, k) => `${k}=${randomBytes(32).toString('base64')}`);
  writeFileSync(new URL('.env', root), text, { mode: 0o600 });
  console.log('.env created with random local keys');
}
