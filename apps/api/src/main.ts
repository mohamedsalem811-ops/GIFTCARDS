import { loadConfig } from './config.js';
import { createApp } from './http.js';
import { createServices } from './services.js';

const config = loadConfig();
const services = createServices(config);
const app = await createApp(services);
await app.listen(config.PORT, config.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
console.log(`api on port ${config.PORT}`);
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => void app.close().then(() => services.db.close()).then(() => process.exit(0)));
