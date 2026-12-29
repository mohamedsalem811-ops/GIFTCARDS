import { Db } from './db.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is missing');
const db = new Db(url);
const done = await db.migrate();
console.log(done.length ? `applied: ${done.join(', ')}` : 'database is up to date');
await db.close();
