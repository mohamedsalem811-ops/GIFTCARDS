'use client';
import { Smartphone } from 'lucide-react';
import { useEffect } from 'react';

/** Shown in the phone's browser after paying from the app. The app holds the customer's session, so it checks the payment itself. */
export function ToApp({ id }: { id: string }) {
  const href = `leptiscard://pay/${id}`;
  useEffect(() => { location.replace(href); }, [href]);
  return (
    <div className="verify">
      <div><div className="ends" aria-hidden="true"><span><Smartphone size={32} /></span></div><h1>ارجع للتطبيق</h1><p>نتأكدو من دفعتك في تطبيق ليبتس كارد، وبطاقتك تلقاها غادي.</p></div>
      <div className="acts"><a href={href} className="btn big">افتح التطبيق</a></div>
    </div>
  );
}
