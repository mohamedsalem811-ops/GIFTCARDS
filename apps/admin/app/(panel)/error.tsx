'use client';
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <div className="empty"><h1>صارت مشكلة</h1><p style={{ margin: '8px 0 18px' }}>ما قدرناش نجيبو الصفحة من الخادم.</p><button type="button" className="btn" onClick={reset}>جرّب مرة ثانية</button></div>;
}
