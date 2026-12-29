import 'server-only';
import type { MeView } from '@leptis/contracts';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';

const api = process.env.API_URL ?? 'http://127.0.0.1:4000';

/** Reads with the visitor's own session, so the API decides what they may see. */
export async function get<T>(path: string): Promise<T> {
  const token = (await cookies()).get('lc_staff')?.value;
  if (!token) redirect('/login');
  const res = await fetch(`${api}/admin/${path}`, { cache: 'no-store', headers: { cookie: `lc_staff=${encodeURIComponent(token)}` }, signal: AbortSignal.timeout(20_000) });
  if (res.status === 401) redirect('/login');
  if (res.status === 403) redirect('/orders');
  if (res.status === 404 || res.status === 400) notFound();
  if (!res.ok) throw new Error(`api ${path.split('?')[0]} ${res.status}`);
  return res.json() as Promise<T>;
}
export const me = cache(() => get<MeView>('me'));

export type Search = Promise<Record<string, string | string[] | undefined>>;
export async function query(search: Search, keys: string[]): Promise<{ values: Record<string, string>; text: string }> {
  const s = await search;
  const values = Object.fromEntries(keys.flatMap(k => (typeof s[k] === 'string' && s[k] ? [[k, s[k]]] : [])));
  return { values, text: new URLSearchParams(values).toString() };
}
