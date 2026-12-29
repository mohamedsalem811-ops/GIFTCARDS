import { createHmac, timingSafeEqual } from 'node:crypto';

/** `raw` must be the request body exactly as received, before JSON parsing. */
export function ezoneSignatureOk(raw: Buffer, header: string | undefined, secret: string): boolean {
  if (!header || !secret) return false;
  const expected = createHmac('sha256', secret).update(raw).digest();
  const got = Buffer.from(header, 'base64');
  return got.length === expected.length && timingSafeEqual(got, expected);
}

export interface PayMethod {
  gatewayMethodId: number;
  currency: string;
  feeBps: number | null;
  isEnabled: boolean;
}

/**
 * Value for IncludedPaymentMethods. Ezone reads an empty list as "every method",
 * so an empty result must stop the payment instead of being sent.
 */
export function includedMethods(all: PayMethod[]): number[] {
  const ids = all.filter(m => m.isEnabled && m.feeBps !== null && m.currency === 'LYD').map(m => m.gatewayMethodId);
  if (ids.length === 0) throw new Error('NO_PAYMENT_METHOD');
  return [...new Set(ids)];
}

export interface LinkState {
  orderReference: string | null;
  amount: number;
  currency: string | number;
  totalAmountPaid: number;
}
export type LinkResult = 'PAID' | 'NOT_CONFIRMED' | 'MISMATCH';

/** LYD has three decimals. 1 LYD = 1000 minor units. */
export const lydToMinor = (value: number): bigint => BigInt(Math.round(value * 1000));
export const minorToLyd = (minor: bigint): number => Number(minor) / 1000;

/** The only function that may decide an order is paid. */
export function evaluateLink(link: LinkState, reference: string, expected: bigint): LinkResult {
  const lyd = link.currency === 'LYD' || link.currency === 1;
  if (link.orderReference !== reference || !lyd || lydToMinor(link.amount) !== expected) return 'MISMATCH';
  const paid = lydToMinor(link.totalAmountPaid);
  if (paid === 0n) return 'NOT_CONFIRMED';
  return paid === expected ? 'PAID' : 'MISMATCH';
}

export interface PaymentLink extends LinkState {
  id: number;
  link: string | null;
  isEnabled: boolean;
}

export interface CreateLink {
  reference: string;
  amountMinor: bigint;
  expiresAt: Date;
  methodIds: number[];
  customer: { firstName: string; lastName: string; phone: string };
  redirectUrl: string;
}

export interface GatewayMethod {
  id: number;
  name: string;
  isOnline: boolean;
  code: string | null;
}

/**
 * `maybeDone` is true when Ezone may have acted on the request before the failure.
 * The caller must then look the link up instead of creating another one.
 */
export class EzoneError extends Error {
  constructor(
    readonly kind: 'REJECTED' | 'UNAVAILABLE' | 'AUTH',
    readonly maybeDone: boolean,
    message: string,
  ) {
    super(message);
    this.name = 'EzoneError';
  }
}

/** The docs list fields in PascalCase and show JSON in camelCase. Accept both. */
function camel(value: unknown): any {
  if (Array.isArray(value)) return value.map(camel);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k.charAt(0).toLowerCase() + k.slice(1), camel(v)]));
}

function toLink(raw: any): PaymentLink | null {
  if (!raw || typeof raw.id !== 'number') return null;
  return {
    id: raw.id,
    link: typeof raw.link === 'string' && raw.link ? raw.link : null,
    orderReference: raw.orderReference ?? null,
    amount: Number(raw.amount),
    currency: raw.currency,
    isEnabled: raw.isEnabled !== false,
    totalAmountPaid: Number(raw.totalAmountPaid ?? 0),
  };
}

export interface EzoneOptions {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
}

export class EzoneClient {
  constructor(private readonly opt: EzoneOptions) {}

  private async call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<any> {
    let res: Response;
    let text: string;
    try {
      res = await fetch(new URL(path, this.opt.baseUrl), {
        method,
        headers: { 'X-API-Key': this.opt.apiKey, ...(body ? { 'content-type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(this.opt.timeoutMs ?? 10_000),
        redirect: 'error',
      });
      text = await res.text();
    } catch (e) {
      throw new EzoneError('UNAVAILABLE', true, `${method} ${path}: ${(e as Error).name}`);
    }
    if (res.status === 401 || res.status === 403) throw new EzoneError('AUTH', false, `${method} ${path}: ${res.status}`);
    if (res.status === 429) throw new EzoneError('UNAVAILABLE', false, `${method} ${path}: 429`);
    if (res.status >= 500) throw new EzoneError('UNAVAILABLE', true, `${method} ${path}: ${res.status}`);
    if (!res.ok) throw new EzoneError('REJECTED', false, `${method} ${path}: ${res.status}`);
    try {
      return camel(text ? JSON.parse(text) : null);
    } catch {
      throw new EzoneError('UNAVAILABLE', true, `${method} ${path}: not JSON`);
    }
  }

  async methods(): Promise<GatewayMethod[]> {
    const raw = await this.call('GET', '/LookUp/paymentMethods');
    const list: any[] = Array.isArray(raw) ? raw : (raw?.items ?? raw?.data ?? []);
    return list.map(m => ({ id: Number(m.id), name: String(m.name ?? ''), isOnline: m.isOnline !== false, code: m.method ?? null }));
  }

  async createLink(input: CreateLink): Promise<PaymentLink> {
    if (input.methodIds.length === 0) throw new Error('NO_PAYMENT_METHOD');
    const raw = await this.call('POST', '/payment-link/new', {
      Title: input.reference,
      OrderReference: input.reference,
      IsUniqueOrderReference: true,
      Amount: minorToLyd(input.amountMinor),
      Currency: 'LYD',
      ExpiresAt: input.expiresAt.toISOString(),
      MaxUsageCount: 1,
      Customer: { FirstName: input.customer.firstName, LastName: input.customer.lastName, PhoneNumber: input.customer.phone },
      IncludedPaymentMethods: input.methodIds,
      RedirectUrl: input.redirectUrl,
    });
    const link = toLink(raw) ?? toLink(raw?.data);
    if (link?.link) return link;
    // The response shape is not documented. Fall back to the list, which is.
    const found = await this.findLink(input.reference, input.amountMinor);
    if (!found) throw new EzoneError('UNAVAILABLE', true, 'link created but not found');
    return found;
  }

  async getLink(id: number): Promise<PaymentLink> {
    const raw = await this.call('GET', `/payment-link/${id}`);
    const link = toLink(raw) ?? toLink(raw?.data);
    if (!link) throw new EzoneError('UNAVAILABLE', false, 'unexpected link response');
    return link;
  }

  /** Finds a link by our own reference, for when the reply to createLink was lost. */
  async findLink(reference: string, amountMinor: bigint): Promise<PaymentLink | null> {
    for (let page = 1; page <= 10; page++) {
      const raw = await this.call('GET', `/payment-link/list?PageNumber=${page}&PageSize=100&ExactAmount=${minorToLyd(amountMinor)}`);
      const items: any[] = Array.isArray(raw) ? raw : (raw?.items ?? []);
      const hit = items.find(i => i.orderReference === reference);
      if (hit) return this.getLink(hit.id);
      if (items.length === 0 || raw?.hasNext === false || Array.isArray(raw)) return null;
    }
    return null;
  }

  /** toggle-status flips the state, so read it before and after. */
  async disableLink(id: number): Promise<PaymentLink> {
    let link = await this.getLink(id);
    if (!link.isEnabled) return link;
    await this.call('POST', `/payment-link/${id}/toggle-status`);
    link = await this.getLink(id);
    if (link.isEnabled) throw new EzoneError('UNAVAILABLE', true, 'link still enabled');
    return link;
  }

  /** Name of the method the customer used, or null when Ezone does not list it yet. */
  async paidMethod(linkId: number): Promise<string | null> {
    const raw = await this.call('GET', `/payment-link/${linkId}/transactions?PageNumber=1&PageSize=5`);
    const first = (Array.isArray(raw) ? raw : (raw?.items ?? []))[0];
    if (!first) return null;
    const name = first.paymentMethodName ?? first.paymentMethod?.name ?? first.paymentMethod ?? first.name;
    return typeof name === 'string' && name ? name : null;
  }
}
