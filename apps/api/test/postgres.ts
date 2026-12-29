import { execFileSync } from 'node:child_process';
import { chownSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Uses TEST_DATABASE_URL when set (CI). Otherwise starts a throwaway PostgreSQL from the local installation. */
export default function setup() {
  if (process.env.TEST_DATABASE_URL) return;
  const root = '/usr/lib/postgresql';
  const version = existsSync(root) ? readdirSync(root).sort((a, b) => Number(b) - Number(a))[0] : undefined;
  if (!version) throw new Error('Set TEST_DATABASE_URL, or install PostgreSQL 16');
  const bin = join(root, version, 'bin');
  const dir = mkdtempSync(join(tmpdir(), 'leptis-pg-'));
  const isRoot = process.getuid?.() === 0;
  const id = (flag: string) => Number(execFileSync('id', [flag, 'postgres']).toString());
  const as = isRoot ? { uid: id('-u'), gid: id('-g') } : {}; // PostgreSQL refuses to run as root
  if (isRoot) chownSync(dir, as.uid!, as.gid!);
  const run = (cmd: string, args: string[]) => execFileSync(join(bin, cmd), args, { ...as, cwd: dir, stdio: 'ignore' });
  const port = 20_000 + (process.pid % 20_000);
  run('initdb', ['-D', join(dir, 'data'), '-U', 'postgres', '-A', 'trust', '--no-sync']);
  run('pg_ctl', ['-D', join(dir, 'data'), '-w', '-l', join(dir, 'log'), '-o', `-p ${port} -k ${dir} -c listen_addresses=127.0.0.1 -c fsync=off -c max_connections=300`, 'start']);
  process.env.TEST_DATABASE_URL = `postgres://postgres@127.0.0.1:${port}/postgres`;
  return () => {
    run('pg_ctl', ['-D', join(dir, 'data'), '-m', 'immediate', 'stop']);
    rmSync(dir, { recursive: true, force: true });
  };
}
