import { loadConfig } from './config.js';
import { fetchFulus } from './rates.js';
import { createServices } from './services.js';

const config = loadConfig();
const s = createServices(config);
let stopping = false;
const running: Promise<void>[] = [];

/** Runs a job again and again. One failure is logged and never stops the others. */
function every(name: string, ms: number, job: () => Promise<unknown>): void {
  running.push((async () => {
    while (!stopping) {
      try {
        await job();
      } catch (e) {
        console.error(`${name}: ${(e as Error).message}`);
      }
      for (let left = ms; left > 0 && !stopping; left -= 200) await new Promise(ok => setTimeout(ok, Math.min(200, left)));
    }
  })());
}

every('payments', 1_000, () => s.payments.runDue());
every('delivery', 500, () => s.fulfillment.runDue());
every('messages', 2_000, () => s.notifications.runDue());
every('abandoned orders', 30_000, () => s.payments.expireAbandoned());
every('gateway probe', 30_000, () => s.payments.probe());
every('supplier sync', 10 * 60_000, () => s.suppliers.syncAll());
every('daily matching', 15 * 60_000, () => s.books.runDaily());
every('launch checks', 5 * 60_000, () => s.launch.alert());
if (config.FULUS_TOKEN && config.FULUS_BANK) {
  const { FULUS_TOKEN: token, FULUS_BANK: bank } = config;
  every('sakk rate', 15 * 60_000, async () => {
    const r = await fetchFulus(token, bank);
    await s.rates.submit('fulus', r.rateMicro, r.observedAt);
  });
} else console.warn('No automatic sakk rate source is set. The rate must be entered by hand.');
console.log('worker running');

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sig, () => {
    stopping = true;
    void Promise.all(running).then(() => s.db.close()).then(() => process.exit(0));
  });
}
