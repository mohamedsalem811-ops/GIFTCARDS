import { loadConfig } from '../config.js';
import { createServices } from '../services.js';

/** Run on the server: creates the first owner, or gives an owner who lost their phone a new setup link. */
const [login, ...words] = process.argv.slice(2);
const name = words.join(' ');
if (!login) throw new Error('usage: pnpm admin:owner <login> <name>');
const s = createServices(loadConfig());
const old = await s.db.one<{ id: string; role: string }>('SELECT id, role FROM staff WHERE login=$1 AND is_active', [login]);
if (old && old.role !== 'OWNER') throw new Error('This account is not an owner. An owner can reset it in the panel.');
if (!old && !name) throw new Error('A new owner needs a name');
const { setupToken } = old ? await s.staff.reset(old.id, 'server') : await s.staff.invite({ login, name, role: 'OWNER' }, 'server');
console.log(`Open this link within 48 hours. It works once:\n${new URL(`/setup#${setupToken}`, s.config.PUBLIC_ADMIN_URL).href}`);
await s.db.close();
