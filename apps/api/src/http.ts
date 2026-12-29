import 'reflect-metadata';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import {
  type ArgumentsHost, Body, Catch, Controller, type DynamicModule, type ExceptionFilter, Get, Headers, HttpCode, HttpException, Inject, Module, Param, ParseUUIDPipe,
  Post, Put, Query, Req, Res,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { cartItem, catalogQuery, createOrder, requestOtp, requestRefund, startPayment, verifyOtp } from '@leptis/contracts';
import type { z } from 'zod';
import type { Session } from './auth.js';
import { AppError } from './errors.js';
import type { Services } from './services.js';

const S = Symbol('SERVICES');
const COOKIE = 'lc_session';

interface Request {
  headers: Record<string, string | string[] | undefined>;
  cookies: Record<string, string | undefined>;
  method: string;
  ip: string;
  rawBody?: Buffer;
}
interface Reply {
  setCookie(name: string, value: string, opts: object): void;
  clearCookie(name: string, opts: object): void;
  status(code: number): Reply;
  header(name: string, value: string): Reply;
  send(body: unknown): void;
}

function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const r = schema.safeParse(value);
  if (!r.success) throw new AppError('INVALID', 422, r.error.issues.map(i => ({ field: i.path.join('.'), problem: i.message })));
  return r.data;
}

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
  async create(@Req() req: Request, @Headers('idempotency-key') key: string | undefined, @Body() body: unknown) {
    return this.s.orders.create(await signedIn(this.s, req), key ?? '', parse(createOrder, body));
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
    return { module: AppModule, controllers: [ShopController, SessionController, SystemController], providers: [{ provide: S, useValue: s }] };
  }
}

export async function createApp(s: Services): Promise<NestFastifyApplication> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.with(s), new FastifyAdapter({ trustProxy: s.config.NODE_ENV === 'production' ? (_address, hop) => hop < 1 : false, bodyLimit: 64 * 1024 }), { rawBody: true, logger: ['error', 'warn'] });
  app.useGlobalFilters(new Errors());
  await app.register(cookie as never);
  await app.register(rateLimit as never, { max: s.config.NODE_ENV === 'test' ? 10_000 : 240, timeWindow: '1 minute' } as never);
  const web = new URL(s.config.PUBLIC_WEB_URL).origin;
  app.getHttpAdapter().getInstance().addHook('onRequest', async (req: any, reply: any) => {
    reply.header('cache-control', 'no-store');
    reply.header('x-content-type-options', 'nosniff');
    // Another website must not act with our visitor's cookie.
    const origin = req.headers.origin;
    if (origin && origin !== web && req.method !== 'GET' && !req.url.startsWith('/webhooks/')) {
      return reply.status(403).send({ error: { code: 'BAD_ORIGIN' } });
    }
  });
  return app;
}
