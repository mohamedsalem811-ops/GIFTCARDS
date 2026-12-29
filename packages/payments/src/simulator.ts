import { createHmac } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Local stand-in for Ezone Pay, written from its public API docs v1.4.0.
 * For development and tests only. It has never been compared with the real service.
 */
interface SimLink {
  id: number;
  orderReference: string | null;
  amount: number;
  currency: 'LYD';
  isEnabled: boolean;
  expiresAt: number;
  redirectUrl: string | null;
  customer: { FirstName: string; LastName: string; PhoneNumber: string };
  methods: number[];
  totalAmountPaid: number;
  paidWith: string | null;
}

export type SimFault = 'none' | 'down' | 'create-reply-lost' | 'create-rejected' | 'slow-create';

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export class EzoneSimulator {
  readonly links = new Map<number, SimLink>();
  fault: SimFault = 'none';
  webhookUrl: string | null = null;
  createCalls = 0;
  private server: Server | null = null;
  /** Its links are gone after a restart, but the shop still knows their numbers. A long-lived copy should start higher each time. */
  nextId = 1;
  private nextTxn = 9000;
  url = '';

  constructor(
    readonly apiKey = 'sim-key',
    readonly webhookSecret = 'sim-secret',
    readonly catalog: { id: number; name: string }[] = [
      { id: 1, name: 'معاملات' }, { id: 2, name: 'سداد' }, { id: 3, name: 'موبي كاش' }, { id: 4, name: 'ادفعلي' },
      { id: 5, name: 'مصرفي باي' }, { id: 6, name: 'صحارى باي' }, { id: 7, name: 'ون باي' }, { id: 8, name: 'يسر باي' },
      { id: 9, name: 'تداول' }, { id: 10, name: 'نمو باي' }, { id: 11, name: 'جي باي' }, { id: 12, name: 'إيفو' },
      { id: 13, name: 'حوّلي' }, { id: 14, name: 'سمارت باي' }, { id: 15, name: 'يسر باي كيو آر' },
    ],
  ) {}

  async start(port = 0): Promise<string> {
    this.server = createServer((req, res) => {
      this.handle(req, res).catch(e => { res.statusCode = 500; res.end(String(e)); });
    });
    await new Promise<void>(ok => this.server!.listen(port, '127.0.0.1', ok));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this.url;
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise<void>(ok => (this.server ? this.server.close(() => ok()) : ok()));
  }

  byReference(reference: string): SimLink | undefined {
    return [...this.links.values()].find(l => l.orderReference === reference);
  }

  /** Marks a link paid. `amount` lets a test pay the wrong sum. */
  pay(reference: string, methodId = 2, amount?: number): number {
    const link = this.byReference(reference);
    if (!link) throw new Error(`no link ${reference}`);
    link.totalAmountPaid += amount ?? link.amount;
    link.paidWith = this.catalog.find(m => m.id === methodId)?.name ?? null;
    return this.nextTxn++;
  }

  webhook(reference: string | null, transactionId: number): { body: string; signature: string } {
    const body = JSON.stringify({ event: 2, transactionId, transactionType: 'online', orderReference: reference, updatedUtc: new Date().toISOString() });
    return { body, signature: createHmac('sha256', this.webhookSecret).update(body).digest('base64') };
  }

  private open(l: SimLink): boolean {
    return l.isEnabled && l.totalAmountPaid === 0 && l.expiresAt > Date.now();
  }

  private view(l: SimLink) {
    return {
      id: l.id, title: l.orderReference, orderReference: l.orderReference, link: `${this.url}/l/${l.id}`, amount: l.amount, currency: l.currency,
      isEnabled: l.isEnabled, expiresAt: new Date(l.expiresAt).toISOString(), totalAmountPaid: l.totalAmountPaid,
      paymentMethods: this.catalog.filter(m => l.methods.includes(m.id)),
    };
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://x');
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks).toString();
    const json = (status: number, value: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(value));
    };

    const page = /^\/l\/(\d+)(\/pay)?$/.exec(url.pathname);
    if (page) return this.page(Number(page[1]), Boolean(page[2]), body, res);

    if (this.fault === 'down') { req.socket.destroy(); return; }
    if (req.headers['x-api-key'] !== this.apiKey) return json(401, { message: 'Unauthorized' });

    if (url.pathname === '/LookUp/paymentMethods') {
      return json(200, this.catalog.map(m => ({ ...m, logoUrl: null, isOnline: true, method: String(m.id) })));
    }
    if (url.pathname === '/payment-link/new' && req.method === 'POST') {
      this.createCalls++;
      const b = JSON.parse(body);
      if (this.fault === 'create-rejected') return json(400, { message: 'Bad Request' });
      if (b.IsUniqueOrderReference && this.byReference(b.OrderReference)) return json(400, { message: 'duplicate reference' });
      if (b.MaxUsageCount === 1 && !b.Customer?.PhoneNumber) return json(400, { message: 'customer required' });
      const ids: number[] = b.IncludedPaymentMethods ?? [];
      const link: SimLink = {
        id: this.nextId++, orderReference: b.OrderReference ?? null, amount: b.Amount, currency: 'LYD', isEnabled: true,
        expiresAt: Date.parse(b.ExpiresAt), redirectUrl: b.RedirectUrl ?? null, customer: b.Customer,
        methods: ids.length ? ids : this.catalog.map(m => m.id), totalAmountPaid: 0, paidWith: null,
      };
      this.links.set(link.id, link);
      if (this.fault === 'create-reply-lost') { req.socket.destroy(); return; }
      if (this.fault === 'slow-create') await new Promise(ok => setTimeout(ok, 400));
      return json(200, this.view(link));
    }
    if (url.pathname === '/payment-link/list') {
      const exact = Number(url.searchParams.get('ExactAmount') ?? NaN);
      const size = Number(url.searchParams.get('PageSize') ?? 10);
      const n = Number(url.searchParams.get('PageNumber') ?? 1);
      const all = [...this.links.values()].reverse().filter(l => Number.isNaN(exact) || l.amount === exact);
      const { items, hasNext } = { items: all.slice((n - 1) * size, n * size), hasNext: n * size < all.length };
      return json(200, { items: items.map(l => { const { totalAmountPaid: _, ...rest } = this.view(l); return rest; }), hasNext });
    }
    const one = /^\/payment-link\/(\d+)(\/toggle-status|\/transactions)?$/.exec(url.pathname);
    const link = one && this.links.get(Number(one[1]));
    if (!link) return json(404, { message: 'Not Found' });
    if (one![2] === '/toggle-status') { link.isEnabled = !link.isEnabled; return json(200, { message: 'ok' }); }
    if (one![2] === '/transactions') {
      const paid = link.paidWith ? [{ customerFullName: 'x', paymentMethodName: link.paidWith, amount: link.totalAmountPaid, currency: 'LYD' }] : [];
      return json(200, { items: paid, hasNext: false });
    }
    return json(200, this.view(link));
  }

  private async page(id: number, pay: boolean, body: string, res: ServerResponse): Promise<void> {
    const link = this.links.get(id);
    const html = (status: number, inner: string) => {
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Ezone (تجريبي)</title><body style="font-family:sans-serif;max-width:640px;margin:32px auto;padding:0 16px">${inner}</body></html>`);
    };
    if (!link) return html(404, 'الرابط غير موجود');
    if (!this.open(link)) return html(410, 'الرابط منتهي أو مدفوع');
    if (pay) {
      const methodId = Number(new URLSearchParams(body).get('method'));
      if (!link.methods.includes(methodId)) return html(400, 'طريقة غير متاحة');
      const txn = this.pay(link.orderReference!, methodId);
      if (this.webhookUrl) {
        const hook = this.webhook(link.orderReference, txn);
        void fetch(this.webhookUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'x-signature': hook.signature }, body: hook.body }).catch(() => {});
      }
      if (link.redirectUrl) { res.writeHead(303, { location: link.redirectUrl }); res.end(); return; }
      return html(200, 'تم الدفع');
    }
    const buttons = this.catalog.filter(m => link.methods.includes(m.id))
      .map(m => `<button name="method" value="${m.id}" style="padding:16px;font-size:16px">${esc(m.name)}</button>`).join('');
    html(200, `<p><b>صفحة دفع تجريبية، لا تأخذ أي فلوس</b></p><h1>${esc(link.amount.toFixed(2))} د.ل</h1><p>${esc(link.orderReference)}</p>
<p>${esc(link.customer.FirstName)} ${esc(link.customer.LastName)}، <bdi>${esc(link.customer.PhoneNumber)}</bdi></p>
<form method="post" action="/l/${id}/pay" style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px">${buttons}</form>`);
  }
}
