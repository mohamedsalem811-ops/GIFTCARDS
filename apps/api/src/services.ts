import { EzoneClient } from '@leptis/payments';
import { SimulatedSupplier, type Supplier } from '@leptis/suppliers';
import { AuthService, ConsoleSms, type SmsSender } from './auth.js';
import { CatalogService } from './catalog.js';
import type { Config } from './config.js';
import { Db } from './db.js';
import { FulfillmentService } from './fulfillment.js';
import { NotificationsService } from './notifications.js';
import { OrdersService } from './orders.js';
import { PaymentsService } from './payments.js';
import { RatesService } from './rates.js';
import { SuppliersService } from './suppliers.js';
import { LocalKeyWrapper, Vault } from './vault.js';

export interface Overrides {
  suppliers?: Supplier[];
  sms?: SmsSender;
}

export type Services = ReturnType<typeof createServices>;

/** Builds everything once. The API, the worker and the tests all use this. */
export function createServices(config: Config, over: Overrides = {}) {
  const db = new Db(config.DATABASE_URL);
  const hashKey = Buffer.from(config.HASH_KEY, 'base64');
  const sms = over.sms ?? new ConsoleSms();
  const vault = new Vault(new LocalKeyWrapper(Buffer.from(config.VAULT_KEY, 'base64')), hashKey);
  const suppliers = new SuppliersService(db, over.suppliers ?? [new SimulatedSupplier()]);
  const catalog = new CatalogService(db);
  const orders = new OrdersService(db, catalog, suppliers, vault);
  const ezone = new EzoneClient({ baseUrl: config.EZONE_BASE_URL, apiKey: config.EZONE_API_KEY });
  return {
    config, db, suppliers, catalog, orders, ezone,
    auth: new AuthService(db, sms, hashKey),
    rates: new RatesService(db),
    payments: new PaymentsService(db, ezone, catalog, config),
    fulfillment: new FulfillmentService(db, suppliers, vault),
    notifications: new NotificationsService(db, sms, config.PUBLIC_WEB_URL),
  };
}
