export type Stock = 'AVAILABLE' | 'OUT' | 'UNKNOWN';

export interface SupplierItem {
  sku: string;
  name: string;
  currency: string;
  /** Equal for a fixed value, different for a range. */
  minFaceMinor: bigint;
  maxFaceMinor: bigint;
  /** US cents paid per minor unit of face value, as a decimal string. Missing when the supplier does not send it. */
  costRatio?: string;
  inStock?: boolean;
  imageUrl?: string;
}

/** UNKNOWN is not a failure: the supplier may have issued the code. Only lookup() can settle it. */
export type FulfillmentResult =
  | { status: 'DELIVERED'; payload: Record<string, string>; costCents: bigint }
  | { status: 'PROCESSING' }
  | { status: 'REJECTED'; reason: string }
  | { status: 'UNKNOWN' };

export interface PurchaseInput {
  sku: string;
  faceMinor: bigint;
}

export interface Supplier {
  readonly code: string;
  listCatalog(): AsyncIterable<SupplierItem>;
  checkStock(sku: string, faceMinor: bigint, quantity: number): Promise<Stock>;
  balance(): Promise<{ minor: bigint; currency: string }>;
  /** Must be safe to repeat with the same reference. */
  purchase(reference: string, input: PurchaseInput): Promise<FulfillmentResult>;
  lookup(reference: string): Promise<FulfillmentResult | { status: 'NOT_FOUND' }>;
}
