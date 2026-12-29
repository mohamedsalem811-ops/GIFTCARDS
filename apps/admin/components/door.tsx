'use client';
import { useEffect, useState } from 'react';
import { renderSVG } from 'uqr';
import { Err, useAct } from './act';
import { send, message } from '@/lib/send';

const digits = (s: string) => s.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/\D/g, '').slice(0, 6);
const Code = ({ value, set }: { value: string; set: (s: string) => void }) => (
  <label className="field"><span>الرمز من تطبيق المصادقة</span>
    <input className="code" inputMode="numeric" autoComplete="one-time-code" required pattern="\d{6}" value={value} onChange={e => set(digits(e.target.value))} placeholder="000000" /></label>
);

export function Login() {
  const { run, busy, error } = useAct();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  return (
    <form onSubmit={e => { e.preventDefault(); run('login', { login, password, code }, () => location.assign('/')); setCode(''); }}>
      <h1>ادخل للوحة</h1>
      <label className="field"><span>اسم الدخول</span><input dir="ltr" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={login} onChange={e => setLogin(e.target.value)} /></label>
      <label className="field"><span>كلمة السر</span><input dir="ltr" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></label>
      <Code value={code} set={setCode} />
      <Err>{error}</Err>
      <button className="btn" disabled={busy}>{busy ? 'نتأكدو…' : 'ادخل'}</button>
    </form>
  );
}

export function Setup() {
  const [info, setInfo] = useState<{ login: string; name: string; secret: string } | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [code, setCode] = useState('');
  const { run, busy, error, setError } = useAct();
  useEffect(() => {
    // The secret part comes after '#', which browsers never send to a server.
    const t = location.hash.slice(1);
    setToken(t);
    send<{ login: string; name: string; secret: string }>('setup', { token: t }).then(setInfo, e => setGone(message(e)));
  }, []);
  if (gone) return <><h1>الرابط ما يخدمش</h1><p style={{ marginTop: 10 }}>{gone}</p></>;
  if (!info) return <p className="muted">لحظة…</p>;
  const uri = `otpauth://totp/${encodeURIComponent(`Leptis Card:${info.login}`)}?secret=${info.secret}&issuer=${encodeURIComponent('Leptis Card')}`;
  return (
    <form onSubmit={e => {
      e.preventDefault();
      if (password !== again) return setError('كلمتي السر مش زي بعض.');
      run('setup/finish', { token, password, code }, () => location.assign('/login'));
    }}>
      <div><h1>أهلاً {info.name}</h1><p className="muted">اسم دخولك: <bdi dir="ltr"><b>{info.login}</b></bdi></p></div>
      <div className="stack" style={{ gap: 10 }}>
        <p><b>1. صوّر الرمز</b> بتطبيق Google Authenticator ولا أي تطبيق مصادقة.</p>
        <div className="qr" role="img" aria-label="رمز لتطبيق المصادقة" dangerouslySetInnerHTML={{ __html: renderSVG(uri, { border: 0 }) }} />
        <details className="more"><summary style={{ textAlign: 'center' }}>ما نقدرش نصوّر</summary><p className="secret">{info.secret}</p></details>
      </div>
      <p><b>2. اختار كلمة سر</b> من 12 حرف أو أكثر.</p>
      <input type="hidden" autoComplete="username" value={info.login} readOnly />
      <label className="field"><span>كلمة السر</span><input dir="ltr" type="password" autoComplete="new-password" minLength={12} required value={password} onChange={e => setPassword(e.target.value)} /></label>
      <label className="field"><span>اكتبها مرة ثانية</span><input dir="ltr" type="password" autoComplete="new-password" minLength={12} required value={again} onChange={e => setAgain(e.target.value)} /></label>
      <Code value={code} set={setCode} />
      <Err>{error}</Err>
      <button className="btn" disabled={busy}>كمّل</button>
    </form>
  );
}
