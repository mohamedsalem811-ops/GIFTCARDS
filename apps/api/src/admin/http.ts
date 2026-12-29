import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import { changeKinds, type MeView, phone } from '@leptis/contracts';
import { z } from 'zod';
import { AppError } from '../errors.js';
import { parse, type Reply, type Request, S } from '../web.js';
import type { Services } from '../services.js';
import { getSettings } from '../settings.js';
import type { OrderFilter } from './desk.js';
import { addItem, productPatch } from './products.js';
import type { Staff } from './staff.js';

const COOKIE = 'lc_staff';
const code = z.string().regex(/^\d{6}$/);
const login = z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,30}$/);
const role = z.enum(['OWNER', 'MANAGER', 'SUPPORT']);
const name = z.string().trim().min(2).max(60).refine(s => !/[<>]/.test(s));
const bodies = {
  login: z.strictObject({ login, password: z.string().min(1).max(200), code }),
  token: z.strictObject({ token: z.string().min(20).max(100) }),
  finish: z.strictObject({ token: z.string().min(20).max(100), password: z.string().min(12).max(200), code }),
  change: z.strictObject({ kind: z.enum(changeKinds), payload: z.unknown(), note: z.string().trim().max(300).nullable().default(null) }),
  decide: z.strictObject({ approve: z.boolean() }),
  rate: z.strictObject({ rateMicro: z.number().int().min(1_000_000).max(100_000_000) }),
  switch: z.strictObject({ target: z.string().max(60), open: z.boolean() }),
  method: z.strictObject({ isEnabled: z.boolean() }),
  order: z.strictObject({ codes: z.array(z.string().max(40)).max(100) }),
  sent: z.strictObject({ gatewayRef: z.string().trim().min(3).max(100) }),
  block: z.strictObject({ blocked: z.boolean() }),
  cost: z.strictObject({ supplier: z.string().max(40), sku: z.string().max(200), costRatio: z.string().max(30).regex(/^\d+(\.\d+)?$/) }),
  minBalance: z.strictObject({ cents: z.number().int().min(0).max(1_000_000_000) }),
  look: z.strictObject({ season: z.enum(['AUTO', 'NONE', 'SNOW', 'SEA']), until: z.iso.date().nullable() }),
  contacts: z.strictObject({ testPhones: z.array(phone).max(20), alertPhone: phone.nullable() }).partial(),
  confirm: z.strictObject({ item: z.string().max(40), isDone: z.boolean(), note: z.string().trim().max(300).default('') }),
  invite: z.strictObject({ login, name, role }),
  staff: z.strictObject({ role, isActive: z.boolean() }).partial(),
  image: z.strictObject({ data: z.base64().max(540_000) }),
};
const list = z.object({
  q: z.string().trim().max(60).default(''), page: z.coerce.number().int().min(1).max(10_000).default(1), done: z.enum(['0', '1']).default('0'), actor: z.string().max(40).default(''),
  filter: z.enum(['ALL', 'ATTENTION', 'PROCESSING', 'COMPLETED', 'UNPAID'] satisfies OrderFilter[]).default('ALL'),
});

/** SUPPORT reads orders and customers. MANAGER runs the shop. OWNER also manages people and opens the shop. */
const rank = { SUPPORT: 1, MANAGER: 2, OWNER: 3 };

@Controller('admin')
export class AdminController {
  constructor(@Inject(S) private readonly s: Services) {}

  /** Every method below starts with this, or is about signing in. */
  private async who(req: Request, least: Staff['role']): Promise<Staff> {
    const me = await this.s.staff.session(req.cookies[COOKIE]);
    if (!me) throw new AppError('NO_SESSION', 401);
    if (rank[me.role] < rank[least]) throw new AppError('NOT_ALLOWED', 403);
    return me;
  }

  // ------------------------------------------------------------ signing in

  @Post('login')
  @HttpCode(204)
  async login(@Body() body: unknown, @Res({ passthrough: true }) res: Reply) {
    const b = parse(bodies.login, body);
    const token = await this.s.staff.login(b.login, b.password, b.code);
    res.setCookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: this.s.config.NODE_ENV === 'production', path: '/' });
  }
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Reply) {
    const t = req.cookies[COOKIE];
    if (t) await this.s.staff.logout(t);
    res.clearCookie(COOKIE, { path: '/' });
  }
  @Post('setup')
  @HttpCode(200)
  setup(@Body() body: unknown) { return this.s.staff.openSetup(parse(bodies.token, body).token); }
  @Post('setup/finish')
  @HttpCode(204)
  async finish(@Body() body: unknown) {
    const b = parse(bodies.finish, body);
    await this.s.staff.finishSetup(b.token, b.password, b.code);
  }
  @Get('me')
  async me(@Req() req: Request): Promise<MeView> {
    const me = await this.who(req, 'SUPPORT');
    return { ...me, waiting: await this.s.desk.waiting(me) };
  }

  // ------------------------------------------------------------ orders and customers

  @Get('orders')
  async orders(@Req() req: Request, @Query() query: unknown) {
    await this.who(req, 'SUPPORT');
    const { filter, q, page } = parse(list, query);
    return this.s.desk.orders(filter, q, page);
  }
  @Get('orders/:id')
  async order(@Req() req: Request, @Param('id', ParseUUIDPipe) orderId: string) {
    return this.s.desk.order(orderId, (await this.who(req, 'SUPPORT')).id);
  }
  @Post('orders/:id/ask-again')
  @HttpCode(204)
  async askAgain(@Req() req: Request, @Param('id', ParseUUIDPipe) orderId: string) {
    await this.s.desk.askAgain(orderId, (await this.who(req, 'MANAGER')).login);
  }
  @Post('payments/:id/recheck')
  @HttpCode(200)
  async recheck(@Req() req: Request, @Param('id', ParseUUIDPipe) attempt: string) {
    const me = await this.who(req, 'MANAGER');
    return { state: await this.s.payments.recheck(attempt, me.login) };
  }
  @Get('customers')
  async customers(@Req() req: Request, @Query() query: unknown) {
    await this.who(req, 'SUPPORT');
    const { q, page } = parse(list, query);
    return this.s.desk.customers(q, page);
  }
  @Post('customers/:id/block')
  @HttpCode(204)
  async block(@Req() req: Request, @Param('id', ParseUUIDPipe) customer: string, @Body() body: unknown) {
    const me = await this.who(req, 'MANAGER');
    await this.s.desk.setBlocked(customer, parse(bodies.block, body).blocked, me.login);
  }

  // ------------------------------------------------------------ running the shop

  @Get('overview')
  async overview(@Req() req: Request) {
    await this.who(req, 'MANAGER');
    return { ...(await this.s.desk.overview()), prices: await this.s.catalog.sample(this.s.db), methods: await this.s.desk.methods(), marginBps: (await getSettings(this.s.db, 'pricing')).marginBps };
  }
  @Post('switches')
  @HttpCode(204)
  async flip(@Req() req: Request, @Body() body: unknown) {
    const me = await this.who(req, 'MANAGER');
    const b = parse(bodies.switch, body);
    await this.s.desk.flip(b.target, b.open, me.login);
  }
  @Get('refunds')
  async refunds(@Req() req: Request, @Query() query: unknown) {
    const me = await this.who(req, 'MANAGER');
    return this.s.desk.refunds(parse(list, query).done === '1', me.id);
  }
  @Post('refunds/:id/approve')
  @HttpCode(204)
  async approve(@Req() req: Request, @Param('id', ParseUUIDPipe) refund: string) {
    await this.s.desk.approveRefund(refund, await this.who(req, 'MANAGER'));
  }
  @Post('refunds/:id/sent')
  @HttpCode(204)
  async sent(@Req() req: Request, @Param('id', ParseUUIDPipe) refund: string, @Body() body: unknown) {
    const me = await this.who(req, 'MANAGER');
    await this.s.desk.sentRefund(refund, parse(bodies.sent, body).gatewayRef, me);
  }

  // ------------------------------------------------------------ prices and decisions

  @Get('pricing')
  async pricing(@Req() req: Request) {
    await this.who(req, 'MANAGER');
    return this.s.desk.pricing(this.s.catalog);
  }
  @Get('changes')
  async changes(@Req() req: Request) { return this.s.changes.list(await this.who(req, 'MANAGER')); }
  @Post('changes/preview')
  @HttpCode(200)
  async preview(@Req() req: Request, @Body() body: unknown) {
    await this.who(req, 'MANAGER');
    const b = parse(bodies.change, body);
    return { prices: await this.s.changes.preview(b.kind, b.payload) };
  }
  @Post('changes')
  async request(@Req() req: Request, @Body() body: unknown) {
    const me = await this.who(req, 'MANAGER');
    const b = parse(bodies.change, body);
    return this.s.changes.request(b.kind, b.payload, b.note, me);
  }
  @Post('changes/:id/decide')
  @HttpCode(204)
  async decide(@Req() req: Request, @Param('id') change: string, @Body() body: unknown) {
    const me = await this.who(req, 'MANAGER');
    await this.s.changes.decide(parse(z.coerce.number().int().positive(), change), parse(bodies.decide, body).approve, me);
  }
  /** A normal move is applied at once. A big one becomes a request for a second person. */
  @Post('rate')
  @HttpCode(200)
  async rate(@Req() req: Request, @Body() body: unknown) {
    const me = await this.who(req, 'MANAGER');
    const { rateMicro } = parse(bodies.rate, body);
    if (await this.s.rates.setIfNormal(BigInt(rateMicro), me.login)) return { applied: true };
    await this.s.changes.request('RATE', { rateMicro }, null, me);
    return { applied: false };
  }
  @Post('rate/:id/dismiss')
  @HttpCode(204)
  async dismiss(@Req() req: Request, @Param('id') rate: string) {
    const me = await this.who(req, 'MANAGER');
    await this.s.rates.dismiss(BigInt(parse(z.coerce.number().int().positive(), rate)), me.login);
  }
  @Post('methods/fetch')
  @HttpCode(200)
  async fetchMethods(@Req() req: Request) { return this.s.desk.fetchMethods(this.s.ezone, (await this.who(req, 'MANAGER')).login); }
  @Post('methods/order')
  @HttpCode(204)
  async orderMethods(@Req() req: Request, @Body() body: unknown) {
    const me = await this.who(req, 'MANAGER');
    await this.s.desk.orderMethods(parse(bodies.order, body).codes, me.login);
  }
  @Post('methods/:code')
  @HttpCode(204)
  async method(@Req() req: Request, @Param('code') method: string, @Body() body: unknown) {
    const me = await this.who(req, 'MANAGER');
    await this.s.desk.setMethod(method, parse(bodies.method, body).isEnabled, me.login);
  }

  // ------------------------------------------------------------ products and suppliers

  @Get('products')
  async products(@Req() req: Request) {
    await this.who(req, 'MANAGER');
    return { products: await this.s.products.list(), categories: await this.s.products.categories() };
  }
  @Get('products/:id')
  async product(@Req() req: Request, @Param('id', ParseUUIDPipe) product: string) {
    await this.who(req, 'MANAGER');
    return { product: await this.s.products.one(product), categories: await this.s.products.categories() };
  }
  @Post('products/:id')
  @HttpCode(204)
  async saveProduct(@Req() req: Request, @Param('id', ParseUUIDPipe) product: string, @Body() body: unknown) {
    const me = await this.who(req, 'MANAGER');
    await this.s.products.update(product, parse(productPatch, body), me.login);
  }
  @Post('variants/:id')
  @HttpCode(204)
  async variant(@Req() req: Request, @Param('id', ParseUUIDPipe) variant: string, @Body() body: unknown) {
    const me = await this.who(req, 'MANAGER');
    await this.s.products.setVariant(variant, parse(bodies.method, body).isEnabled, me.login);
  }
  @Post('images')
  async image(@Req() req: Request, @Body() body: unknown) {
    const me = await this.who(req, 'MANAGER');
    return this.s.products.addImage(Buffer.from(parse(bodies.image, body).data, 'base64'), me.login);
  }
  @Get('supplier')
  async supplier(@Req() req: Request) {
    await this.who(req, 'MANAGER');
    const products = (await this.s.products.list()).map(p => ({ brandId: p.brandId, name: p.name }));
    return {
      suppliers: await this.s.desk.suppliers(), fresh: await this.s.products.unmapped(), costs: await this.s.products.costChanges(), categories: await this.s.products.categories(),
      brands: [...new Map(products.map(p => [p.brandId, p])).values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
  }
  @Post('supplier/items')
  async add(@Req() req: Request, @Body() body: unknown) {
    const me = await this.who(req, 'MANAGER');
    return this.s.products.add(parse(addItem, body), me.login);
  }
  @Post('supplier/cost')
  @HttpCode(204)
  async cost(@Req() req: Request, @Body() body: unknown) {
    const me = await this.who(req, 'MANAGER');
    const b = parse(bodies.cost, body);
    await this.s.suppliers.approveCost(b.supplier, b.sku, b.costRatio, me.login);
  }
  @Post('supplier/:code/sync')
  @HttpCode(200)
  async sync(@Req() req: Request, @Param('code') supplier: string) {
    await this.who(req, 'MANAGER');
    if (!this.s.suppliers.get(supplier)) throw new AppError('NOT_FOUND', 404);
    const { ok, seen } = await this.s.suppliers.sync(supplier);
    return { ok, seen };
  }
  @Post('supplier/:code/min-balance')
  @HttpCode(204)
  async minBalance(@Req() req: Request, @Param('code') supplier: string, @Body() body: unknown) {
    const me = await this.who(req, 'MANAGER');
    await this.s.desk.setMinBalance(supplier, parse(bodies.minBalance, body).cents, me.login);
  }

  // ------------------------------------------------------------ settings, launch and people

  @Post('look')
  @HttpCode(204)
  async look(@Req() req: Request, @Body() body: unknown) {
    const me = await this.who(req, 'MANAGER');
    await this.s.desk.setLook(parse(bodies.look, body), me.login);
  }
  @Get('launch')
  async launch(@Req() req: Request) {
    await this.who(req, 'MANAGER');
    return { launch: await this.s.launch.view(), books: await this.s.books.last() };
  }
  @Post('launch/confirm')
  @HttpCode(204)
  async confirm(@Req() req: Request, @Body() body: unknown) {
    const me = await this.who(req, 'MANAGER');
    const b = parse(bodies.confirm, body);
    await this.s.launch.confirm(b.item, b.isDone, b.note, me);
  }
  @Post('launch/open')
  @HttpCode(204)
  async open(@Req() req: Request) { await this.s.launch.open(await this.who(req, 'OWNER')); }
  @Post('launch/contacts')
  @HttpCode(204)
  async contacts(@Req() req: Request, @Body() body: unknown) {
    const me = await this.who(req, 'OWNER');
    await this.s.desk.setContacts(parse(bodies.contacts, body), me.login);
  }
  @Post('books/run')
  @HttpCode(200)
  async books(@Req() req: Request) {
    await this.who(req, 'MANAGER');
    return this.s.books.run();
  }
  @Get('log')
  async log(@Req() req: Request, @Query() query: unknown) {
    await this.who(req, 'MANAGER');
    const { page, actor } = parse(list, query);
    return this.s.desk.log(page, actor);
  }
  @Get('staff')
  async staff(@Req() req: Request) {
    await this.who(req, 'OWNER');
    return this.s.staff.list();
  }
  @Post('staff')
  async invite(@Req() req: Request, @Body() body: unknown) {
    const me = await this.who(req, 'OWNER');
    return this.s.staff.invite(parse(bodies.invite, body), me.login);
  }
  @Post('staff/:id')
  @HttpCode(204)
  async change(@Req() req: Request, @Param('id', ParseUUIDPipe) person: string, @Body() body: unknown) {
    const me = await this.who(req, 'OWNER');
    await this.s.staff.update(person, parse(bodies.staff, body), me);
  }
  @Post('staff/:id/reset')
  @HttpCode(200)
  async reset(@Req() req: Request, @Param('id', ParseUUIDPipe) person: string) {
    const me = await this.who(req, 'OWNER');
    if (person === me.id) throw new AppError('NOT_YOURSELF', 409);
    return this.s.staff.reset(person, me.login);
  }
}
