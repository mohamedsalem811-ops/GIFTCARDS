import { EzoneSimulator } from '@leptis/payments';

// A local page that looks like a payment gateway and takes no money.
const sim = new EzoneSimulator(process.env.EZONE_API_KEY, process.env.EZONE_WEBHOOK_SECRET);
sim.nextId = Math.floor(Date.now() / 1000) - 1_700_000_000; // never a number the local database has seen
sim.webhookUrl = `http://127.0.0.1:${process.env.PORT ?? 4000}/webhooks/ezone`;
console.log(`simulated gateway on ${await sim.start(4010)}`);
