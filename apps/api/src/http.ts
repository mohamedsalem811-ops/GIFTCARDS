import 'reflect-metadata';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import {
  type ArgumentsHost, Body, Catch, Controller, type DynamicModule, type ExceptionFilter, Get, Headers, HttpCode, HttpException, Inject, Module, Param, ParseUUIDPipe,
  Post, Put, Query, Req, Res,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { cartItem, catalogQuery, createOrder, deleteAccount, pushDevice, requestOtp, requestRefund, startPayment, verifyOtp } from '@leptis/contracts';
import type { LookView } from '@leptis/contracts';
import { AdminController } from './admin/http.js';
import type { Session } from './auth.js';
import { AppError } from './errors.js';
import type { Services } from './services.js';
import { getSettings } from './settings.js';
import { parse, type Reply, type Request, S } from './web.js';

const COOKIE = 'lc_session';

function token(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) return auth.slice(7);
  return req.cookies[COOKIE];
}

async function signedIn(s: Services, req: Request): Promise<Session> {
  const session = await s.auth.session(token(req));
  if (!session) throw new AppError('NO_SESSION', 401);
  return session;
}

@Controller('v1')
class ShopController {
  constructor(@Inject(S) private readonly s: Services) {}

  @Get('products')
  products(@Query() query: unknown) {
    return this.s.catalog.list(parse(catalogQuery, query));
  }

  @Get('products/:slug')
  product(@Param('slug') slug: string) {
    return this.s.catalog.product(slug);
  }

  @Get('images/:key')
  async image(@Param('key') key: string, @Res() res: Reply) {
    // The name comes from the content, so a picture never changes under the same name.
    const data = await this.s.products.image(key);
    res.header('cache-control', 'public, max-age=31536000, immutable').header('content-type', 'image/webp').send(data);
  }

  /** The seasonal look chosen in the staff panel, shared by the website and the apps. */
  @Get('look')
  async look(): Promise<LookView> {
    const { season, until } = await getSettings(this.s.db, 'look');
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tripoli' }).format(new Date());
    if (season === 'AUTO' || (until !== null && until < today)) return { season: 'auto' };
    return { season: season === 'NONE' ? null : season === 'SNOW' ? 'snow' : 'sea' };
  }

  @Get('payment-methods')
  methods() {
    return this.s.payments.methods();
  }

  /** A visitor without a session simply has an empty cart. */
  @Get('cart')
  async cart(@Req() req: Request) {
    const session = await this.s.auth.session(token(req));
    return session ? this.s.catalog.cart(session.customerId) : { items: [], totalMinor: 0 };
  }

  @Put('cart/items')
  async setCart(@Req() req: Request, @Body() body: unknown) {
    const { customerId } = await signedIn(this.s, req);
    const i = parse(cartItem, body);
    await this.s.catalog.setCartItem(customerId, { variantId: i.variantId, faceMinor: BigInt(i.faceMinor), quantity: i.quantity });
    return this.s.catalog.cart(customerId);
  }

  @Post('orders')
  async create(@Req() req: Request, @Headers('idempotency-key') key: string | undefined, @Headers('x-leptis-app') app: string | undefined, @Body() body: unknown) {
    // Our own apps say which one they are. It decides where the payment page sends the customer back.
    const channel = app === 'android' ? 'ANDROID' : app === 'ios' ? 'IOS' : 'WEB';
    return this.s.orders.create(await signedIn(this.s, req), key ?? '', parse(createOrder, body), channel);
  }

  @Get('orders')
  async orders(@Req() req: Request) {
    return this.s.orders.list(await signedIn(this.s, req));
  }

  @Get('orders/:id')
  async order(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.s.orders.view(await signedIn(this.s, req), id);
  }

  @Post('orders/:id/payments')
  @HttpCode(200)
  async pay(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const session = await signedIn(this.s, req);
    if (parse(startPayment, body).method === 'EZONE') return { state: 'REDIRECT', ...(await this.s.payments.startEzone(session, id)) };
    await this.s.payments.payWithBalance(session, id);
    return { state: 'PAID' };
  }

  /** Only our apps have an address to give. */
  @Post('push/devices')
  @HttpCode(204)
  async pushOn(@Req() req: Request, @Headers('x-leptis-app') app: string | undefined, @Body() body: unknown) {
    if (app !== 'android' && app !== 'ios') throw new AppError('NOT_AN_APP', 400);
    const { customerId } = await signedIn(this.s, req);
    await this.s.push.register(customerId, parse(pushDevice, body).token, app === 'ios' ? 'IOS' : 'ANDROID');
  }

  @Post('push/devices/remove')
  @HttpCode(204)
  async pushOff(@Req() req: Request, @Body() body: unknown) {
    const { customerId } = await signedIn(this.s, req);
    await this.s.push.forget(customerId, parse(pushDevice, body).token);
  }

  @Get('payments/:id')
  async payment(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.s.payments.status(await signedIn(this.s, req), id);
  }

  @Post('orders/:id/items/:item/reveal')
  @HttpCode(200)
  async reveal(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Param('item', ParseUUIDPipe) item: string) {
    return this.s.orders.reveal(await signedIn(this.s, req), id, item, req.ip);
  }

  @Post('orders/:id/refund')
  @HttpCode(200)
  async refund(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.s.orders.chooseRefund(await signedIn(this.s, req), id, parse(requestRefund, body).destination);
  }

  @Get('balance')
  async balance(@Req() req: Request) {
    return this.s.payments.balanceView(await signedIn(this.s, req));
  }

  /** Deleting an account takes two steps: this one sends a code to the account's own number. */
  @Post('account/delete/code')
  @HttpCode(200)
  async askToDelete(@Req() req: Request) {
    return this.s.auth.askToDelete(await signedIn(this.s, req));
  }

  @Post('account/delete')
  @HttpCode(204)
  async deleteAccount(@Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Reply) {
    const { code, balanceMinor } = parse(deleteAccount, body);
    await this.s.auth.deleteAccount(await signedIn(this.s, req), code, balanceMinor);
    res.clearCookie(COOKIE, { path: '/' });
  }

  @Get('gifts')
  async gifts(@Req() req: Request) {
    return this.s.orders.gifts(await signedIn(this.s, req));
  }
}

@Controller('v1/session')
class SessionController {
  constructor(@Inject(S) private readonly s: Services) {}

  private give(res: Reply, value: string) {
    res.setCookie(COOKIE, value, { httpOnly: true, sameSite: 'lax', secure: this.s.config.NODE_ENV === 'production', path: '/', maxAge: 90 * 86400 });
    return { token: value };
  }

  /** Keeps a valid session, or opens a guest one. The mobile app stores the token, the browser uses the cookie. */
  @Post()
  @HttpCode(200)
  async start(@Req() req: Request, @Res({ passthrough: true }) res: Reply) {
    const now = await this.s.auth.session(token(req));
    return now ? { verified: now.verified } : { verified: false, ...this.give(res, await this.s.auth.guest()) };
  }

  @Post('code')
  @HttpCode(204)
  async code(@Body() body: unknown) {
    await this.s.auth.requestCode(parse(requestOtp, body).phone);
  }

  @Post('verify')
  @HttpCode(200)
  async verify(@Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Reply) {
    const { phone, code } = parse(verifyOtp, body);
    return { verified: true, ...this.give(res, await this.s.auth.verifyCode(phone, code, await this.s.auth.session(token(req)))) };
  }

  @Post('end')
  @HttpCode(204)
  async end(@Req() req: Request, @Res({ passthrough: true }) res: Reply) {
    const t = token(req);
    if (t) await this.s.auth.logout(t);
    res.clearCookie(COOKIE, { path: '/' });
  }
}

@Controller()
class SystemController {
  constructor(@Inject(S) private readonly s: Services) {}

  @Post('webhooks/ezone')
  @HttpCode(200)
  async ezone(@Req() req: Request) {
    const sig = req.headers['x-signature'];
    await this.s.payments.webhook(req.rawBody ?? Buffer.alloc(0), typeof sig === 'string' ? sig : undefined);
    return { ok: true };
  }

  @Get('health')
  async health() {
    await this.s.db.query('SELECT 1');
    return { ok: true };
  }
}

@Catch()
class Errors implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Reply>();
    if (e instanceof AppError) return res.status(e.status).send({ error: { code: e.code, details: e.details } });
    if (e instanceof HttpException) return res.status(e.getStatus()).send({ error: { code: e.getStatus() === 404 ? 'NOT_FOUND' : 'BAD_REQUEST' } });
    const known = e as { statusCode?: number; message?: string };
    if (known.statusCode && known.statusCode < 500) return res.status(known.statusCode).send({ error: { code: known.statusCode === 429 ? 'TOO_MANY_REQUESTS' : 'BAD_REQUEST' } });
    console.error(e instanceof Error ? e.stack : e);
    res.status(500).send({ error: { code: 'SERVER' } });
  }
}

@Module({})
class AppModule {
  static with(s: Services): DynamicModule {
    return { module: AppModule, controllers: [ShopController, SessionController, SystemController, AdminController], providers: [{ provide: S, useValue: s }] };
  }
}

export async function createApp(s: Services): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.with(s), new FastifyAdapter({ trustProxy: s.config.NODE_ENV === 'production' ? (_address, hop) => hop < 1 : false, bodyLimit: 600 * 1024 }), { rawBody: true, logger: ['error', 'warn'] });
  app.useGlobalFilters(new Errors());
  await app.register(cookie as never);
  await app.register(rateLimit as never, { max: s.config.NODE_ENV === 'test' ? 10_000 : 240, timeWindow: '1 minute' } as never);
  const web = new URL(s.config.PUBLIC_WEB_URL).origin;
  const panel = new URL(s.config.PUBLIC_ADMIN_URL).origin;
  app.getHttpAdapter().getInstance().addHook('onRequest', async (req: any, reply: any) => {
    reply.header('cache-control', 'no-store');
    reply.header('x-content-type-options', 'nosniff');
    // Another website must not act with our visitor's cookie.
    const origin = req.headers.origin;
    // Decided from the route that was matched, not from the text of the address.
    const staff = req.routeOptions?.url?.startsWith('/admin') ?? false;
    const allowed = staff ? origin === panel : !origin || origin === web || req.url.startsWith('/webhooks/');
    if (!allowed && req.method !== 'GET') {
      return reply.status(403).send({ error: { code: 'BAD_ORIGIN' } });
    }
  });
  return app;
}
