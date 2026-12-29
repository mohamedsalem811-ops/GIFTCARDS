import { SearchX } from 'lucide-react';
import Link from 'next/link';

export default function NotFound() {
  return <main className="none" style={{ paddingTop: 120 }}><SearchX size={40} /><b>الصفحة هذي ما فيش</b><p>ممكن الرابط قديم ولا فيه غلط.</p><Link href="/" className="btn">للمتجر</Link></main>;
}
