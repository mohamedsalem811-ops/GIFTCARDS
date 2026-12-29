import type { CategoryView, ProductAdminView } from '@leptis/contracts';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ProductList } from '@/components/product';
import { get } from '@/lib/server';

export const metadata: Metadata = { title: 'المنتجات' };
export default async function Products() {
  const { products } = await get<{ products: ProductAdminView[]; categories: CategoryView[] }>('products');
  return <><div className="top"><h1>المنتجات</h1><Link className="link" href="/supplier">ضيف من المورّد</Link></div><ProductList all={products} /></>;
}
