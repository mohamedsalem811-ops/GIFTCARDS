import type { z } from 'zod';
import { AppError } from './errors.js';

/** Shared by the shop's routes and the staff's routes. */
export const S = Symbol('SERVICES');

export interface Request {
  headers: Record<string, string | string[] | undefined>;
  cookies: Record<string, string | undefined>;
  method: string;
  ip: string;
  rawBody?: Buffer;
}
export interface Reply {
  setCookie(name: string, value: string, opts: object): void;
  clearCookie(name: string, opts: object): void;
  status(code: number): Reply;
  header(name: string, value: string): Reply;
  send(body: unknown): void;
}

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const r = schema.safeParse(value);
  if (!r.success) throw new AppError('INVALID', 422, r.error.issues.map(i => ({ field: i.path.join('.'), problem: i.message })));
  return r.data;
}
