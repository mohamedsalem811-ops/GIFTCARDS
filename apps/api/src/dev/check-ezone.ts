import { randomBytes } from 'node:crypto';
import { EzoneClient } from '@leptis/payments';
import { loadConfig } from '../config.js';

/** Run from the real server with the test key: creates a link, reads it back, then turns it off. */
const c = loadConfig();
if (new URL(c.EZONE_BASE_URL).hostname === 'api.ezonepay.ly') throw new Error('Use the test address, https://test.ezonepay.ly');
const ezone = new EzoneClient({ baseUrl: c.EZONE_BASE_URL, apiKey: c.EZONE_API_KEY });
const methods = await ezone.methods();
console.log('methods on this account:');
for (const m of methods) console.log(`  ${m.id}  ${m.name}${m.isOnline ? '' : '  (not online)'}`);
const reference = `LC-TEST-${randomBytes(4).toString('hex')}`;
const link = await ezone.createLink({
  reference, amountMinor: 5000n, expiresAt: new Date(Date.now() + 10 * 60_000), methodIds: methods.filter(m => m.isOnline).map(m => m.id),
  customer: { firstName: 'Test', lastName: 'Test', phone: '+218910000000' }, redirectUrl: c.PUBLIC_WEB_URL,
});
const read = await ezone.getLink(link.id);
console.log('reference matches:', read.orderReference === reference, '| amount matches:', read.amount === 5, '| currency:', read.currency);
console.log('found by reference:', (await ezone.findLink(reference, 5000n))?.id === link.id);
console.log('turned off:', !(await ezone.disableLink(link.id)).isEnabled);
