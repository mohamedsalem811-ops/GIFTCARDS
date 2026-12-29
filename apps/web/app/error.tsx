'use client';
import { CircleAlert } from 'lucide-react';

export default function Problem({ reset }: { error: Error; reset: () => void }) {
  return <main className="none" style={{ paddingTop: 120 }}><CircleAlert size={40} /><b>صارت مشكلة عندنا</b><p>جرّب بعد شوية. طلباتك وبطاقاتك محفوظة.</p><button type="button" className="btn" onClick={reset}>جرّب مرة ثانية</button></main>;
}
