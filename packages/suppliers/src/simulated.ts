import { createHash } from 'node:crypto';
import type { FulfillmentResult, PurchaseInput, Stock, Supplier, SupplierItem } from './types.js';

export type SupplierFault = 'none' | 'down' | 'reply-lost' | 'reject' | 'processing' | 'empty-catalog';

const fixed = (sku: string, name: string, faces: number[], costRatio: string): SupplierItem[] =>
  faces.map(f => ({ sku: `${sku}-${f}`, name: `${name} ${f} USD`, currency: 'USD', minFaceMinor: BigInt(f * 100), maxFaceMinor: BigInt(f * 100), costRatio, inStock: true }));

/** The catalogue shown in the approved design. */
export const demoCatalog = (): SupplierItem[] => [
  ...fixed('PSN-US', 'PlayStation US', [5, 10, 20, 25, 50, 100], '0.97'),
  ...fixed('APPLE-US', 'Apple US', [5, 10, 25, 50, 100], '0.97'),
  ...fixed('STEAM-US', 'Steam US', [5, 10, 20, 50, 100], '0.97'),
  ...fixed('GPLAY-US', 'Google Play US', [5, 10, 25, 50, 100], '0.97'),
  ...fixed('PUBG-GL', 'PUBG Mobile', [1, 5, 10, 25], '0.96'),
  ...fixed('FF-GL', 'Free Fire', [1, 5, 10, 20], '0.96'),
  ...fixed('XBOX-US', 'Xbox US', [10, 25, 50, 100], '0.97'),
  ...fixed('ROBLOX-US', 'Roblox US', [10, 25, 50, 100], '0.97'),
  ...fixed('NETFLIX-US', 'Netflix US', [15, 25, 50, 100], '0.98'),
  ...fixed('SPOTIFY-US', 'Spotify US', [10, 30, 60], '0.98'),
  ...fixed('NINTENDO-US', 'Nintendo eShop US', [10, 20, 50], '0.97'),
  ...fixed('DISCORD-US', 'Discord US', [10, 25, 50], '0.97'),
  ...fixed('TWITCH-US', 'Twitch US', [5, 10, 25, 50], '0.97'),
  ...fixed('VALORANT-US', 'Valorant US', [5, 10, 25, 50], '0.97'),
];

/** Cards the demo shop has not added yet, to try the staff panel with. */
export const demoNew = (): SupplierItem[] => [
  ...fixed('PSN-AE', 'PlayStation UAE', [10, 20, 50], '0.98'), ...fixed('RAZER-GL', 'Razer Gold', [5, 10, 20], '0.97'),
];

/** In-memory supplier that can misbehave the way real ones do. Codes are fake. */
export class SimulatedSupplier implements Supplier {
  fault: SupplierFault = 'none';
  purchases = 0;
  readonly items: Map<string, SupplierItem>;
  private readonly issued = new Map<string, FulfillmentResult>();

  constructor(readonly code = 'simulated', items: SupplierItem[] = demoCatalog(), public balanceCents = 1_000_000n) {
    this.items = new Map(items.map(i => [i.sku, i]));
  }

  async *listCatalog(): AsyncIterable<SupplierItem> {
    if (this.fault === 'down') throw new Error('supplier down');
    if (this.fault === 'empty-catalog') return;
    yield* this.items.values();
  }

  async checkStock(sku: string): Promise<Stock> {
    if (this.fault === 'down') return 'UNKNOWN';
    return this.items.get(sku)?.inStock ? 'AVAILABLE' : 'OUT';
  }

  async balance() {
    if (this.fault === 'down') throw new Error('supplier down');
    return { minor: this.balanceCents, currency: 'USD' };
  }

  /** Lets a test finish an order that was left in PROCESSING. */
  finish(reference: string): void {
    const done = this.pending.get(reference);
    if (done) this.issued.set(reference, done);
  }
  private readonly pending = new Map<string, FulfillmentResult>();

  async purchase(reference: string, input: PurchaseInput): Promise<FulfillmentResult> {
    const before = this.issued.get(reference);
    if (before) return before;
    if (this.fault === 'down') return { status: 'UNKNOWN' };
    const item = this.items.get(input.sku);
    if (this.fault === 'reject' || !item?.inStock) return { status: 'REJECTED', reason: 'out of stock' };
    const costCents = BigInt(Math.ceil(Number(input.faceMinor) * Number(item.costRatio ?? 1) - 1e-9));
    const code = createHash('sha256').update(reference).digest('hex').slice(0, 12).toUpperCase().replace(/(.{4})(?=.)/g, '$1-');
    const done: FulfillmentResult = { status: 'DELIVERED', payload: { code: `TEST-${code}` }, costCents };
    this.purchases++;
    this.balanceCents -= costCents;
    if (this.fault === 'processing') {
      this.pending.set(reference, done);
      this.issued.set(reference, { status: 'PROCESSING' });
      return { status: 'PROCESSING' };
    }
    this.issued.set(reference, done);
    return this.fault === 'reply-lost' ? { status: 'UNKNOWN' } : done;
  }

  async lookup(reference: string): Promise<FulfillmentResult | { status: 'NOT_FOUND' }> {
    if (this.fault === 'down') return { status: 'UNKNOWN' };
    return this.issued.get(reference) ?? { status: 'NOT_FOUND' };
  }
}
