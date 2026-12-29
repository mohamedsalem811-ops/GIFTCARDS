'use client';
import type { LaunchItem, LaunchView, MethodView, StaffRole, StaffView } from '@leptis/contracts';
import { ArrowDown, ArrowUp, Bot, CircleCheck, Circle, Copy, Hand } from 'lucide-react';
import { useState } from 'react';
import { ago, launchItems, roles, when } from '@/lib/format';
import { Act, Err, useAct } from './act';

export function MethodOrder({ list }: { list: MethodView[] }) {
  const { run, busy, error } = useAct();
  const [said, say] = useState<string | null>(null);
  const move = (i: number, d: -1 | 1) => {
    const codes = list.map(m => m.code);
    [codes[i], codes[i + d]] = [codes[i + d]!, codes[i]!];
    run('methods/order', { codes });
  };
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="lines">{list.map((m, i) => (
        <div key={m.code} className="line" style={{ paddingBlock: 6, flexWrap: 'nowrap' }}><span className="pay"><img src={`/pay/${m.logo}.webp`} alt="" /></span><span className="grow"><b>{m.name}</b>{!m.isEnabled && <span className="muted small"> مطفية</span>}</span>
          <button type="button" className="icon" disabled={busy || i === 0} aria-label={`طلّع ${m.name}`} onClick={() => move(i, -1)}><ArrowUp size={19} /></button><button type="button" className="icon" disabled={busy || i === list.length - 1} aria-label={`نزّل ${m.name}`} onClick={() => move(i, 1)}><ArrowDown size={19} /></button></div>
      ))}</div>
      <button type="button" className="btn line2" style={{ justifySelf: 'start' }} disabled={busy} onClick={() => run<{ added: number; unknown: string[] }>('methods/fetch', {}, r => say(`${r.added ? `انضافت ${r.added} طرق، مطفية وبلا عمولة.` : 'ما في طرق جديدة.'}${r.unknown.length ? ` وعند Ezone طرق ما عندناش شعارها: ${r.unknown.join('، ')}.` : ''}`))}>جيب الطرق من Ezone</button>
      {said && <p role="status">{said}</p>}<Err>{error}</Err>
    </div>
  );
}

export function Contacts({ testPhones, alertPhone }: { testPhones: string[]; alertPhone: string | null }) {
  const { run, busy, error } = useAct();
  const [tests, setTests] = useState(testPhones.join('\n'));
  const [alert, setAlert] = useState(alertPhone ?? '');
  const [saved, setSaved] = useState(false);
  return (
    <form className="stack" style={{ gap: 14 }} onSubmit={e => { e.preventDefault(); setSaved(false); run('launch/contacts', { testPhones: tests.split('\n').map(t => t.trim()).filter(Boolean), alertPhone: alert.trim() || null }, () => setSaved(true)); }}>
      <label className="field"><span>أرقام التجربة</span><textarea dir="ltr" rows={3} value={tests} onChange={e => setTests(e.target.value)} placeholder="0912345678" /><small>قبل الإطلاق هما بس يقدروا يشروا، بعد ما يدخلوا برقمهم. رقم في كل سطر.</small></label>
      <label className="field"><span>رقم التنبيهات</span><input dir="ltr" inputMode="tel" value={alert} onChange={e => setAlert(e.target.value)} placeholder="0912345678" /><small>بعد الإطلاق توصله رسالة لو وقفت حاجة مهمة.</small></label>
      <div className="wrapline"><button className="btn" disabled={busy}>احفظ</button>{saved && <span className="good" role="status">انحفظ</span>}</div><Err>{error}</Err>
    </form>
  );
}

function Item({ i }: { i: LaunchItem }) {
  const { run, busy, error } = useAct();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [title, how] = launchItems[i.code] ?? [i.code, ''];
  return (
    <li className="check">
      {i.ok ? <CircleCheck size={22} style={{ color: 'var(--gr)' }} aria-label="تمام" /> : <Circle size={22} style={{ color: 'var(--ib)' }} aria-label="مازال" />}
      <div className="grow stack" style={{ gap: 6 }}>
        <div><b>{title}</b>{how && !i.ok && <><br /><span className="muted small">{how}</span></>}{i.confirmed && <><br /><span className="muted small">التأكيد: {i.confirmed.name}، {when(i.confirmed.at)}{i.confirmed.note && `: ${i.confirmed.note}`}</span></>}</div>
        {open && <form className="wrapline" onSubmit={e => { e.preventDefault(); run('launch/confirm', { item: i.code, isDone: true, note }, () => setOpen(false)); }}><input className="grow" style={{ height: 42, padding: '0 12px', border: '1px solid var(--ib)', borderRadius: 11, background: 'var(--in)', minWidth: 160 }} value={note} maxLength={300} onChange={e => setNote(e.target.value)} placeholder="ملاحظة (اختياري)" aria-label="ملاحظة" /><button className="btn sm" disabled={busy}>أكّد باسمي</button></form>}
        <Err>{error}</Err>
      </div>
      {i.by === 'AUTO' ? <span className="muted" title="يفحصه النظام"><Bot size={18} aria-label="يفحصه النظام" /></span>
        : i.confirmed ? <button type="button" className="link small" disabled={busy} onClick={() => run('launch/confirm', { item: i.code, isDone: false, note: '' })}>الغِ</button>
        : <button type="button" className="btn line2 sm" aria-expanded={open} onClick={() => setOpen(!open)}><Hand size={16} aria-hidden="true" />أكّد</button>}
    </li>
  );
}
const groups = [['PRICES', 'الأسعار'], ['SHOP', 'الدفع والمنتجات والمورّد'], ['WORK', 'الحدود والتشغيل'], ['SAFETY', 'الأمان']] as const;
export function Checklist({ v }: { v: LaunchView }) {
  return groups.map(([g, name]) => {
    const list = v.items.filter(i => i.group === g);
    return <section className="panel" key={g}><header><h2>{name}</h2><span className="muted small num">{list.filter(i => i.ok).length} من {list.length}</span></header><ul>{list.map(i => <Item key={i.code} i={i} />)}</ul></section>;
  });
}

function SetupLink({ token, name }: { token: string; name: string }) {
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}/setup#${token}`;
  return (
    <div className="box" role="status"><b>رابط {name}</b><p className="small">ما تبعثه لحد غير صاحبه. يخدم مرة وحدة خلال 48 ساعة، وما ينعرضش مرة ثانية.</p><p className="secret" style={{ textAlign: 'start' }}>{link}</p>
      <button type="button" className="btn line2 sm" style={{ justifySelf: 'start' }} onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true))}><Copy size={16} />{copied ? 'اتنسخ' : 'انسخه'}</button></div>
  );
}
const about: Record<StaffRole, string> = { SUPPORT: 'يشوف الطلبات والزبائن بس', MANAGER: 'يدير المتجر ويوافق', OWNER: 'كل شي، ومعاه الفريق والإطلاق' };
export function Team({ list, me }: { list: StaffView[]; me: string }) {
  const { run, busy, error } = useAct();
  const [link, setLink] = useState<{ token: string; name: string } | null>(null);
  const [form, set] = useState({ name: '', login: '', role: 'MANAGER' as StaffRole });
  return (
    <div className="cols">
      <section className="panel"><div className="lines">{list.map(p => (
        <div key={p.id} className="stack" style={{ gap: 10, opacity: p.isActive ? 1 : .6 }}>
          <div className="line"><span className="grow"><b>{p.name}</b>{p.id === me && <span className="muted small"> أنت</span>}<br /><span className="muted small"><bdi dir="ltr">{p.login}</bdi>، {!p.isActive ? 'موقوف' : !p.isReady ? 'الحساب مازال مش جاهز' : p.seenAt ? `آخر مرة ${ago(p.seenAt)}` : 'مش في اللوحة توّا'}</span></span>
            {p.id === me || !p.isActive ? <span className="muted">{roles[p.role]}</span> : <select aria-label={`دور ${p.name}`} value={p.role} disabled={busy} className="pickone" onChange={e => run(`staff/${p.id}`, { role: e.target.value })}>{Object.entries(roles).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>}</div>
          {p.id !== me && <div className="wrapline" style={{ alignItems: 'flex-start' }}>
            {p.isActive && <button type="button" className="btn line2 sm" disabled={busy} onClick={() => { if (!p.isReady || confirm(`كلمة السر والرمز لحساب ${p.name} يوقفوا توّا. متأكد؟`)) run<{ setupToken: string }>(`staff/${p.id}/reset`, {}, r => setLink({ token: r.setupToken, name: p.name })); }}>{p.isReady ? 'تليفون ولا كلمة سر ضايعة' : 'رابط جديد'}</button>}
            <Act path={`staff/${p.id}`} body={{ isActive: !p.isActive }} className={`btn sm ${p.isActive ? 'red' : 'line2'}`} sure={p.isActive ? 'الحساب يخرج من اللوحة طول. متأكد؟' : undefined}>{p.isActive ? 'وقّف الحساب' : 'رجّعه'}</Act></div>}
          {link?.name === p.name && <SetupLink {...link} />}
        </div>
      ))}</div><Err>{error}</Err></section>
      <section className="panel"><header><h2>ضيف شخص</h2></header>
        <form className="stack" style={{ gap: 14 }} onSubmit={e => { e.preventDefault(); run<{ setupToken: string }>('staff', form, r => { setLink({ token: r.setupToken, name: form.name }); set({ name: '', login: '', role: 'MANAGER' }); }); }}>
          <label className="field"><span>الاسم</span><input required minLength={2} maxLength={60} value={form.name} onChange={e => set({ ...form, name: e.target.value })} /></label>
          <label className="field"><span>اسم الدخول</span><input dir="ltr" required pattern="[a-z0-9._\-]{3,30}" autoCapitalize="none" value={form.login} onChange={e => set({ ...form, login: e.target.value.toLowerCase() })} /><small>حروف إنجليزية وأرقام</small></label>
          <label className="field"><span>الدور</span><select value={form.role} onChange={e => set({ ...form, role: e.target.value as StaffRole })}>{Object.entries(roles).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select><small>{about[form.role]}</small></label>
          <button className="btn" disabled={busy}>اعمل رابط الدعوة</button>
        </form></section>
    </div>
  );
}
