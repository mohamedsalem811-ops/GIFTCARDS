import { EzoneClient } from '@leptis/payments';
import { demoCatalog, demoNew, SimulatedSupplier, type Supplier } from '@leptis/suppliers';
import { BooksService } from './admin/books.js';
import { ChangesService } from './admin/changes.js';
import { DeskService } from './admin/desk.js';
import { LaunchService } from './admin/launch.js';
import { ProductsService } from './admin/products.js';
import { StaffService } from './admin/staff.js';
import { AuthService, ConsoleSms, type SmsSender } from './auth.js';
import { CatalogService } from './catalog.js';
import type { Config } from './config.js';
import { Db } from './db.js';
import { FulfillmentService } from './fulfillment.js';
import { NotificationsService } from './notifications.js';
import { OrdersService } from './orders.js';
import { PaymentsService } from './payments.js';
import { ConsolePush, ExpoPush, type PushSender, PushService } from './push.js';
import { RatesService } from './rates.js';
import { SuppliersService } from './suppliers.js';
import { LocalKeyWrapper, Vault } from './vault.js';

export interface Overrides {
  suppliers?: Supplier[];
  sms?: SmsSender;
  push?: PushSender;
}

export type Services = ReturnType<typeof createServices>;

/** Builds everything once. The API, the worker and the tests all use this. */
export function createServices(config: Config, over: Overrides = {}) {
  const db = new Db(config.DATABASE_URL);
  const hashKey = Buffer.from(config.HASH_KEY, 'base64');
  const sms = over.sms ?? new ConsoleSms();
  const keys = new LocalKeyWrapper(Buffer.from(config.VAULT_KEY, 'base64'));
  const vault = new Vault(keys, hashKey);
  const suppliers = new SuppliersService(db, over.suppliers ?? [new SimulatedSupplier('simulated', [...demoCatalog(), ...demoNew()])]);
  const catalog = new CatalogService(db);
  const orders = new OrdersService(db, catalog, suppliers, vault);
  const ezone = new EzoneClient({ baseUrl: config.EZONE_BASE_URL, apiKey: config.EZONE_API_KEY });
  const payments = new PaymentsService(db, ezone, catalog, config);
  const push = new PushService(db, over.push ?? (config.PUSH_PROVIDER === 'expo' ? new ExpoPush(config.EXPO_ACCESS_TOKEN) : new ConsolePush()));
  const launch = new LaunchService(db, ezone, config, !(sms instanceof ConsoleSms));
  return {
    config, db, suppliers, catalog, orders, ezone, payments, launch, push,
    staff: new StaffService(db, keys),
    changes: new ChangesService(db, catalog),
    products: new ProductsService(db),
    desk: new DeskService(db, launch),
    books: new BooksService(db, ezone),
    auth: new AuthService(db, sms, hashKey),
    rates: new RatesService(db),
    fulfillment: new FulfillmentService(db, suppliers, vault),
    notifications: new NotificationsService(db, sms, config.PUBLIC_WEB_URL, push),
  };
}
