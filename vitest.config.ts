import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const src = (name: string) => fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: { '@leptis/payments': src('payments'), '@leptis/suppliers': src('suppliers'), '@leptis/contracts': src('contracts') },
  },
  test: { include: ['{apps,packages}/*/test/**/*.test.ts'], globalSetup: './apps/api/test/postgres.ts', testTimeout: 30_000, hookTimeout: 60_000 },
});
