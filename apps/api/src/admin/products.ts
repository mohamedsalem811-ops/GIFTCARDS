import { createHash } from 'node:crypto';
import type { CategoryView, ProductAdminView, ProductFullView, ProductProblem, SupplierItemView } from '@leptis/contracts';
import { z } from 'zod';
import { type Db, isUnique, type Q } from '../db.js';
import { AppError } from '../errors.js';
import { audit } from '../settings.js';

const text = (max: number) => z.string().trim().max(max).refine(s => !/[<>]/.test(s)).transform(s => s || null).nullable();
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(40);
const region = z.string().regex(/^([A-Z]{2}|GLOBAL)$/);
const name = z.string().trim().min(2).max(60).refine(s => !/[<>]/.test(s));

export const productPatch = z.strictObject({
  name, category: z.string().max(30), search: z.string().trim().max(300), color: z.string().regex(/^#[0-9A-F]{6}$/).nullable(),
  aboutAr: text(600), redeemAr: text(1500), termsAr: text(1500), imageKey: z.string().max(60).nullable(), sort: z.number().int().min(0).max(9999), isActive: z.boolean(),
}).partial();

/** Turns something the supplier sells into one of our values. The product starts hidden. */
export const addItem = z.strictObject({
  supplier: z.string().max(40), sku: z.string().max(200), region,
  brand: z.union([z.strictObject({ id: z.uuid() }), z.strictObject({ name, slug, category: z.string().max(30) })]),
});

interface Row {
  id: string; brand_id: string; slug: string; name: string; category: string; region: string; image_key: string | null; is_active: boolean; margin_bps: number | null; effective: number | null;
  sort: number; values: number; sourced: number; color: string | null; search: string; about_ar: string | null; redeem_ar: string | null; terms_ar: string | null;
}
const sql = `SELECT p.id, b.id brand_id, b.slug, b.name, b.category, p.region, p.image_key, p.is_active, p.margin_bps, p.sort, b.color, b.search, b.about_ar, b.redeem_ar, b.terms_ar,
    coalesce(p.margin_bps, c.margin_bps, (SELECT (value->>'marginBps')::int FROM settings WHERE key='pricing')) effective,
    (SELECT count(*)::int FROM variants v WHERE v.product_id=p.id AND v.is_active) values,
    (SELECT count(*)::int FROM variants v WHERE v.product_id=p.id AND v.is_active AND (
       EXISTS (SELECT 1 FROM supplier_items si WHERE si.variant_id=v.id AND si.cost_ratio IS NOT NULL) OR
       EXISTS (SELECT 1 FROM vault_codes vc WHERE vc.variant_id=v.id AND vc.status='AVAILABLE'))) sourced
  FROM products p JOIN brands b ON b.id=p.brand_id JOIN categories c ON c.code=b.category`;

/** What is missing before customers may see it. */
function problems(r: Row): ProductProblem[] {
  const out: ProductProblem[] = [];
  if (!r.image_key) out.push('NO_IMAGE');
  if (!r.redeem_ar) out.push('NO_STEPS');
  if (r.effective === null) out.push('NO_MARGIN');
  if (r.values === 0) out.push('NO_VALUES');
  else if (r.sourced < r.values) out.push('NO_SOURCE');
  return out;
}
const view = (r: Row): ProductAdminView => ({
  id: r.id, brandId: r.brand_id, slug: r.slug, name: r.name, category: r.category, region: r.region, imageKey: r.image_key, isActive: r.is_active, marginBps: r.margin_bps,
  effectiveMarginBps: r.effective, sort: r.sort, problems: problems(r), values: r.values, color: r.color, search: r.search, aboutAr: r.about_ar, redeemAr: r.redeem_ar, termsAr: r.terms_ar,
});

export class ProductsService {
  constructor(private readonly db: Db) {}

  async list(): Promise<ProductAdminView[]> {
    return (await this.db.query<Row>(`${sql} ORDER BY p.is_active, p.sort, b.name, p.region`)).map(view);
  }

  categories(): Promise<CategoryView[]> {
    return this.db.query('SELECT code, name_ar name, margin_bps "marginBps" FROM categories ORDER BY sort');
  }

  async one(id: string): Promise<ProductFullView> {
    const r = await this.db.one<Row>(`${sql} WHERE p.id=$1`, [id]);
    if (!r) throw new AppError('NOT_FOUND', 404);
    const variants = await this.db.query<{ id: string; ccy: string; min: bigint; max: bigint; active: boolean; stock: number; sources: ProductFullView['variants'][number]['sources'] }>(
      `SELECT v.id, v.face_ccy ccy, v.min_minor min, v.max_minor max, v.is_active active, (SELECT count(*)::int FROM vault_codes c WHERE c.variant_id=v.id AND c.status='AVAILABLE') stock,
              (SELECT coalesce(json_agg(json_build_object('supplier', s.supplier, 'sku', s.sku, 'costRatio', s.cost_ratio::text, 'inStock', s.in_stock) ORDER BY s.supplier),'[]') FROM supplier_items s WHERE s.variant_id=v.id) sources
       FROM variants v WHERE v.product_id=$1 ORDER BY v.face_ccy, v.min_minor`, [id]);
    return { ...view(r), variants: variants.map(v => ({ id: v.id, currency: v.ccy, minMinor: Number(v.min), maxMinor: Number(v.max), isActive: v.active, stock: v.stock, sources: v.sources })) };
  }

  /** The words belong to the brand, so they are the same in every region. */
  update(id: string, patch: z.output<typeof productPatch>, by: string): Promise<void> {
    return this.db.tx(async q => {
      const before = await q.one<Row>(`${sql} WHERE p.id=$1 FOR UPDATE OF p, b`, [id]);
      if (!before) throw new AppError('NOT_FOUND', 404);
      if (patch.category && !(await q.one('SELECT 1 FROM categories WHERE code=$1', [patch.category]))) throw new AppError('INVALID', 422);
      if (patch.imageKey?.startsWith('u-') && !(await q.one('SELECT 1 FROM card_images WHERE key=$1', [patch.imageKey]))) throw new AppError('INVALID', 422);
      if (patch.imageKey === null) await q.query('UPDATE products SET is_active=false WHERE id=$1', [id]);
      await set(q, 'brands', before.brand_id, { name: patch.name, category: patch.category, search: patch.search, color: patch.color, about_ar: patch.aboutAr, redeem_ar: patch.redeemAr, terms_ar: patch.termsAr });
      await set(q, 'products', id, { image_key: patch.imageKey, sort: patch.sort });
      const after = (await q.one<Row>(`${sql} WHERE p.id=$1`, [id]))!;
      if (patch.isActive !== undefined) {
        if (patch.isActive && problems(after).length) throw new AppError('NOT_READY', 409, problems(after));
        await set(q, 'products', id, { is_active: patch.isActive });
        after.is_active = patch.isActive;
      }
      const changed = Object.keys(before).filter(k => before[k as keyof Row] !== after[k as keyof Row]) as (keyof Row)[];
      if (changed.length) await audit(q, by, 'product.change', `${after.slug}-${after.region.toLowerCase()}`, { before: Object.fromEntries(changed.map(k => [k, before[k]])), after: Object.fromEntries(changed.map(k => [k, after[k]])) });
    });
  }

  setVariant(id: string, isActive: boolean, by: string): Promise<void> {
    return this.db.tx(async q => {
      const v = await q.one<{ min_minor: bigint; face_ccy: string; slug: string }>(
        `UPDATE variants v SET is_active=$2 FROM products p, brands b WHERE v.id=$1 AND p.id=v.product_id AND b.id=p.brand_id RETURNING v.min_minor, v.face_ccy, b.slug || '-' || lower(p.region) slug`, [id, isActive]);
      if (!v) throw new AppError('NOT_FOUND', 404);
      await audit(q, by, 'product.value', v.slug, { value: `${Number(v.min_minor) / 100} ${v.face_ccy}`, isActive });
    });
  }

  async unmapped(): Promise<SupplierItemView[]> {
    return (await this.items('si.variant_id IS NULL AND si.in_stock'));
  }
  async costChanges(): Promise<SupplierItemView[]> {
    return this.items('si.pending_cost_ratio IS NOT NULL');
  }
  private async items(where: string): Promise<SupplierItemView[]> {
    const rows = await this.db.query<{ supplier: string; sku: string; name: string; face_ccy: string; min_minor: bigint; max_minor: bigint; cost_ratio: string | null; pending_cost_ratio: string | null; in_stock: boolean }>(
      `SELECT * FROM supplier_items si WHERE ${where} ORDER BY si.name, si.min_minor LIMIT 500`);
    return rows.map(r => ({ supplier: r.supplier, sku: r.sku, name: r.name, currency: r.face_ccy, minMinor: Number(r.min_minor), maxMinor: Number(r.max_minor), costRatio: r.cost_ratio, pendingCostRatio: r.pending_cost_ratio, inStock: r.in_stock }));
  }

  async add(input: z.output<typeof addItem>, by: string): Promise<{ productId: string }> {
    try {
      return await this.db.tx(async q => {
        const item = await q.one<{ face_ccy: string; min_minor: bigint; max_minor: bigint; variant_id: string | null }>('SELECT * FROM supplier_items WHERE supplier=$1 AND sku=$2 FOR UPDATE', [input.supplier, input.sku]);
        if (!item) throw new AppError('NOT_FOUND', 404);
        if (item.variant_id) throw new AppError('ALREADY_MAPPED', 409);
        const b = 'id' in input.brand
          ? await q.one<{ id: string }>('SELECT id FROM brands WHERE id=$1', [input.brand.id])
          : await q.one<{ id: string }>('INSERT INTO brands(slug, name, category) SELECT $1,$2,code FROM categories WHERE code=$3 RETURNING id', [input.brand.slug, input.brand.name, input.brand.category]);
        if (!b) throw new AppError('INVALID', 422);
        await q.query(`INSERT INTO products(service, brand_id, region, sort) VALUES('GIFT_CARD',$1,$2,(SELECT coalesce(max(sort),0)+1 FROM products)) ON CONFLICT DO NOTHING`, [b.id, input.region]);
        const p = (await q.one<{ id: string; is_active: boolean }>(`SELECT id, is_active FROM products WHERE service='GIFT_CARD' AND brand_id=$1 AND region=$2`, [b.id, input.region]))!;
        // In a product that customers already see, a new value waits for its own switch.
        await q.query('INSERT INTO variants(product_id, face_ccy, min_minor, max_minor, is_active) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING', [p.id, item.face_ccy, item.min_minor, item.max_minor, !p.is_active]);
        await q.query(
          `UPDATE supplier_items SET variant_id=(SELECT id FROM variants WHERE product_id=$3 AND face_ccy=$4 AND min_minor=$5 AND max_minor=$6) WHERE supplier=$1 AND sku=$2`,
          [input.supplier, input.sku, p.id, item.face_ccy, item.min_minor, item.max_minor]);
        await audit(q, by, 'supplier.map', `${input.supplier}/${input.sku}`, { productId: p.id, region: input.region });
        return { productId: p.id };
      });
    } catch (e) {
      throw isUnique(e, 'brands_slug_key') ? new AppError('SLUG_TAKEN', 409) : e;
    }
  }

  /** The panel sends an 800 by 506 WebP that the browser drew, so no metadata from the original file arrives here. */
  async addImage(data: Buffer, by: string): Promise<{ imageKey: string }> {
    const size = webpSize(data);
    if (!size || data.length > 400_000 || size.width !== 800 || size.height !== 506) throw new AppError('BAD_IMAGE', 422);
    const key = `u-${createHash('sha256').update(data).digest('hex').slice(0, 24)}`;
    await this.db.query('INSERT INTO card_images(key, data, uploaded_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [key, data, by]);
    await audit(this.db, by, 'image.add', key);
    return { imageKey: key };
  }

  async image(key: string): Promise<Buffer> {
    const r = await this.db.one<{ data: Buffer }>('SELECT data FROM card_images WHERE key=$1', [key]);
    if (!r) throw new AppError('NOT_FOUND', 404);
    return r.data;
  }
}

/** Column names come from the code above, never from a request. */
async function set(q: Q, table: 'brands' | 'products', id: string, values: Record<string, unknown>): Promise<void> {
  const used = Object.entries(values).filter(([, v]) => v !== undefined);
  if (used.length) await q.query(`UPDATE ${table} SET ${used.map(([k], i) => `${k}=$${i + 2}`).join(', ')} WHERE id=$1`, [id, ...used.map(([, v]) => v)]);
}

/** Reads the size from the start of a WebP file. Null when it is anything else. */
export function webpSize(b: Buffer): { width: number; height: number } | null {
  if (b.length < 30 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP' || b.readUInt32LE(4) + 8 !== b.length) return null;
  switch (b.toString('latin1', 12, 16)) {
    case 'VP8 ': return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    case 'VP8L': { const v = b.readUInt32LE(21); return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 }; }
    case 'VP8X': return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
    default: return null;
  }
}
