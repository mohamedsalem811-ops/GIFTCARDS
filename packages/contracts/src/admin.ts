/** Answers of the staff API. Money is in the same whole units as everywhere else. */
export type StaffRole = 'OWNER' | 'MANAGER' | 'SUPPORT';
export interface StaffView {
  id: string;
  login: string;
  name: string;
  role: StaffRole;
  isActive: boolean;
  /** Has a password and a second step. */
  isReady: boolean;
  seenAt: string | null;
}
export interface MeView {
  id: string;
  login: string;
  name: string;
  role: StaffRole;
  /** Things in the approvals list that this person can decide. */
  waiting: number;
}

export interface PriceRow {
  id: string;
  name: string;
  region: string;
  currency: string;
  faceMinor: number;
  marginBps: number | null;
  costMinor: number | null;
  priceMinor: number | null;
  /** What is left after the card and the dearest payment fee. */
  profitMinor: number | null;
}

export const changeKinds = ['PRICING', 'LIMITS', 'CATEGORY_MARGIN', 'PRODUCT_MARGIN', 'FEE', 'RATE', 'WRONG_AMOUNT', 'SUPPLIER_REFUSED'] as const;
export type ChangeKind = (typeof changeKinds)[number];
export interface ChangeView {
  id: number;
  kind: ChangeKind;
  /** What it is about, in words: a product, a method, an order number. */
  about: string | null;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  note: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  by: string;
  at: string;
  decidedBy: string | null;
  decidedAt: string | null;
  mine: boolean;
  prices: { before: PriceRow[]; after: PriceRow[] } | null;
}

export interface AttentionView {
  newItems: number;
  costChanges: number;
  rate: { id: number; rateMicro: number; status: 'HELD' | 'PAUSED' } | null;
  orders: { id: string; number: string; reason: string }[];
  refunds: { id: string; orderId: string; number: string; amountMinor: number; approved: boolean }[];
  changes: number;
  broken: string[];
  booksProblems: number;
}
export interface OverviewView {
  rate: { rateMicro: number | null; lastMicro: number | null; reason: string | null; old: boolean; observedAt: string | null };
  today: { salesMinor: number; orders: number; capMinor: number | null };
  suppliers: SupplierView[];
  switches: { ezone: boolean; supplier: boolean; ezoneDown: boolean };
  attention: AttentionView;
  orders: OrderRowView[];
  launch: { launched: boolean; done: number; total: number };
  look: { season: 'AUTO' | 'NONE' | 'SNOW' | 'SEA'; until: string | null };
}
export interface SupplierView {
  code: string;
  isEnabled: boolean;
  balanceCents: number | null;
  minBalanceCents: number;
  lastSyncAt: string | null;
  lastError: string | null;
  items: number;
}
export interface SupplierItemView {
  supplier: string;
  sku: string;
  name: string;
  currency: string;
  minMinor: number;
  maxMinor: number;
  costRatio: string | null;
  pendingCostRatio: string | null;
  inStock: boolean;
}

export interface OrderRowView {
  id: string;
  number: string;
  title: string;
  imageKey: string | null;
  cards: number;
  status: string;
  attention: string | null;
  totalMinor: number;
  refundMinor: number;
  name: string;
  at: string;
}
export interface Page<T> {
  rows: T[];
  total: number;
  page: number;
  pages: number;
}
export interface OrderFullView extends OrderRowView {
  phone: string;
  customerId: string;
  giftPhone: string | null;
  paidAt: string | null;
  rateMicro: number;
  feeBps: number;
  items: {
    id: string; name: string; region: string; currency: string; faceMinor: number; priceMinor: number; status: string; openedAt: string | null; opened: number;
    source: { supplier: string; status: string; reference: string; costCents: number | null; reason: string | null; at: string }[];
  }[];
  payments: { id: string; reference: string; status: string; amountMinor: number; method: string | null; at: string }[];
  refunds: RefundView[];
}
export interface RefundView {
  id: string;
  orderId: string;
  number: string;
  name: string;
  phone: string;
  amountMinor: number;
  reason: string;
  /** CHOOSE: the customer has not chosen yet. APPROVE, then SEND: two different people. */
  step: 'CHOOSE' | 'APPROVE' | 'SEND' | 'DONE';
  destination: 'BALANCE' | 'GATEWAY' | null;
  /** The payment to look for in Ezone's panel. */
  payment: string | null;
  approvedBy: string | null;
  approvedByMe: boolean;
  sentBy: string | null;
  gatewayRef: string | null;
  at: string;
}

export type ProductProblem = 'NO_IMAGE' | 'NO_STEPS' | 'NO_MARGIN' | 'NO_SOURCE' | 'NO_VALUES';
export interface ProductAdminView {
  id: string;
  brandId: string;
  slug: string;
  name: string;
  category: string;
  region: string;
  imageKey: string | null;
  isActive: boolean;
  marginBps: number | null;
  effectiveMarginBps: number | null;
  sort: number;
  problems: ProductProblem[];
  values: number;
  color: string | null;
  search: string;
  aboutAr: string | null;
  redeemAr: string | null;
  termsAr: string | null;
}
export interface ProductFullView extends ProductAdminView {
  variants: { id: string; currency: string; minMinor: number; maxMinor: number; isActive: boolean; stock: number; sources: { supplier: string; sku: string; costRatio: string | null; inStock: boolean }[] }[];
}
export interface CategoryView {
  code: string;
  name: string;
  marginBps: number | null;
}
export interface MethodView {
  code: string;
  name: string;
  logo: string;
  feeBps: number | null;
  isEnabled: boolean;
}
export interface PricingView {
  settings: { marginBps: number | null; bufferBps: number; maxDropBps: number; maxRiseBps: number; warnAfterHours: number; stopAfterHours: number; maxCostDropBps: number; priceHoldMinutes: number };
  limits: { storeDailyCapMinor: number | null; guestDailyLimitMinor: number | null; verifiedDailyLimitMinor: number | null };
  rate: OverviewView['rate'];
  history: { id: number; source: string; rateMicro: number; status: string; by: string | null; at: string }[];
  categories: CategoryView[];
  ownMargins: { id: string; name: string; region: string; marginBps: number }[];
  methods: MethodView[];
  prices: PriceRow[];
  pending: string[];
}

export interface CustomerView {
  id: string;
  phone: string | null;
  name: string | null;
  orders: number;
  spentMinor: number;
  balanceMinor: number;
  isBlocked: boolean;
  since: string;
}
export interface AuditView {
  id: number;
  actor: string;
  action: string;
  target: string | null;
  /** The name of the target, when it is an id. */
  about: string | null;
  data: Record<string, unknown>;
  at: string;
}

export interface LaunchItem {
  code: string;
  group: 'PRICES' | 'SHOP' | 'WORK' | 'SAFETY';
  /** AUTO is checked by the system, HAND is confirmed by a named person. */
  by: 'AUTO' | 'HAND';
  ok: boolean;
  confirmed: { name: string; at: string; note: string } | null;
}
export interface LaunchView {
  launched: boolean;
  items: LaunchItem[];
  testPhones: string[];
  alertPhone: string | null;
}
export interface BooksView {
  at: string;
  checked: number;
  problems: { code: string; about: string }[];
}
export interface LookView {
  season: 'snow' | 'sea' | null | 'auto';
}
