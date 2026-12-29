import type { Scene } from './snow';

interface Boat { e: HTMLElement; tilt: number; x: number; d: number; v: number; a: number; w: number }
const TAU = Math.PI * 2;

/** Three waves, a sun or a moon, and cards that float and dip when touched. The first canvas is behind the cards, the second in front. */
export function sea(el: HTMLElement, isOn: () => boolean): Scene {
  const [cb, cf] = [...el.querySelectorAll('canvas')] as [HTMLCanvasElement, HTMLCanvasElement];
  const back = cb.getContext('2d')!, front = cf.getContext('2d')!;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const night = getComputedStyle(document.documentElement).getPropertyValue('--night').trim() === '1';
  const C = night
    ? { a: '#2F4F9E', b: '#223E85', c: '#182E68', c2: '#0F1F4A', foam: 'rgba(196,214,255,.55)', glint: '#FFF3CF', drop: '#C9D9FF' }
    : { a: '#3CC0C4', b: '#1BA0B4', c: '#0F84A3', c2: '#0A6488', foam: 'rgba(255,255,255,.75)', glint: '#FFF6D8', drop: '#EAFBFF' };
  let W = 0, H = 0, S = 1, raf = 0, last = 0, t = 3, amp = isOn() ? 1 : 0, seen = true, dead = false;
  let drops: { x: number; y: number; vx: number; vy: number; r: number; l: number }[] = [], rings: { x: number; t: number }[] = [];
  const boats: Boat[] = [...el.querySelectorAll<HTMLElement>('.boat')].map(e => ({ e, tilt: Number(e.dataset.tilt), x: 0, d: 0, v: 0, a: 0, w: 0 }));
  const stars = Array.from({ length: 34 }, (_, i) => ({ x: (i * 0.6180339) % 1, y: ((i * 0.4142) % 1) * 0.62, r: 0.7 + (i % 4) * 0.35, p: i * 1.7 }));
  const glints = Array.from({ length: 26 }, (_, i) => ({ u: ((i * 0.7548) % 1) * 2 - 1, y: (i * 0.5698) % 1, p: i * 2.4, l: 9 + (i % 5) * 5 }));
  const small = () => W < 600;
  const level = () => H - (small() ? 62 : 104);
  const wave = (x: number, k: number) => {
    const q = small() ? x / 0.62 : x;
    const y = k === 0 ? 3.5 * Math.sin(q * 0.013 - t * 0.55) + 2 * Math.sin(q * 0.029 + t * 0.4)
      : k === 1 ? 6 * Math.sin(q * 0.0105 + t * 0.8) + 2.6 * Math.sin(q * 0.025 - t * 0.65)
      : 7 * Math.sin(q * 0.0125 - t + 1.4) + 3 * Math.sin(q * 0.031 + t * 0.8);
    return amp * S * y;
  };
  const ripple = (x: number) => rings.reduce((s, r) => {
    const d = Math.abs(x - r.x) / S, f = r.t * 150;
    return s + 9 * S * Math.exp(-r.t * 1.9) * Math.exp(-(((d - f) / 46) ** 2)) * Math.cos((d - f) * 0.07);
  }, 0);
  const at = (x: number, k: number) => level() + S * [-24, 0, 26][k]! + wave(x, k) - (k ? ripple(x) : 0);
  const fit = () => {
    W = el.offsetWidth; H = el.offsetHeight; S = small() ? 0.6 : 1;
    if (!W) return;
    const d = Math.min(devicePixelRatio || 1, 2);
    for (const g of [back, front]) { g.canvas.width = Math.round(W * d); g.canvas.height = Math.round(H * d); g.setTransform(g.canvas.width / W, 0, 0, g.canvas.height / H, 0, 0); }
    for (const b of boats) b.x = b.e.offsetLeft + b.e.offsetWidth / 2;
  };
  const circle = (g: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) => { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
  const water = (g: CanvasRenderingContext2D, k: number, fill: string | CanvasGradient, foam: number) => {
    g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W + 8; x += 8) g.lineTo(x, at(x, k));
    g.lineTo(W + 8, H); g.closePath(); g.fillStyle = fill; g.fill();
    g.beginPath();
    for (let x = 0; x <= W + 8; x += 8) { const y = at(x, k) + foam / 2; if (x) g.lineTo(x, y); else g.moveTo(x, y); }
    g.strokeStyle = C.foam; g.lineWidth = foam; g.stroke();
  };
  const draw = () => {
    back.clearRect(0, 0, W, H); front.clearRect(0, 0, W, H);
    const m = small(), sx = m ? 92 : Math.min(330, W * 0.3), sy = night ? (m ? 50 : 104) : level() - (m ? 82 : 178), R = night ? (m ? 22 : 44) : m ? 66 : 136;
    if (night) for (const s of stars) {
      if (s.y * H > 14 && s.x * W > W - (m ? 205 : 520)) continue; // keep the words clear
      back.globalAlpha = 0.35 + 0.5 * Math.abs(Math.sin(t * 0.5 + s.p));
      circle(back, s.x * W, s.y * H, s.r, '#FFFFFF');
    }
    back.globalAlpha = 1;
    const breathe = 1 + 0.025 * Math.sin(t * 0.7) * amp;
    for (const [k, a] of night ? [[2.5, 0.05], [1.7, 0.08]] as const : [[1.62, 0.16], [1.3, 0.24]] as const) circle(back, sx, sy, R * k * breathe, night ? `rgba(255,243,207,${a})` : `rgba(255,214,120,${a})`);
    circle(back, sx, sy, R, night ? '#FFF3CF' : '#FFD877');
    if (night) for (const [x, y, r] of [[-0.35, -0.2, 0.2], [0.25, 0.3, 0.26], [0.3, -0.42, 0.13]] as const) circle(back, sx + x * R, sy + y * R, r * R, 'rgba(206,190,146,.42)');
    water(back, 0, C.a, 1.5 * S);
    water(back, 1, C.b, 2 * S);
    const deep = front.createLinearGradient(0, level(), 0, H);
    deep.addColorStop(0, C.c); deep.addColorStop(1, C.c2);
    water(front, 2, deep, 3 * S);
    front.fillStyle = C.glint;
    for (const q of glints) {
      const y0 = level() + 44 * S, y = y0 + q.y * (H - y0 - 6), x = sx + q.u * R * (night ? 1.5 : 1.25) * (0.6 + q.y), a = Math.max(0, Math.sin(t * 1.1 + q.p));
      front.globalAlpha = a * 0.62; front.beginPath(); front.ellipse(x, y, q.l * S * (0.6 + a * 0.4), 1.5 * S, 0, 0, TAU); front.fill();
    }
    for (const p of drops) { front.globalAlpha = Math.min(1, p.l * 2); circle(front, p.x, p.y, p.r, C.drop); }
    front.globalAlpha = 1;
    for (const b of boats) {
      const w = b.e.offsetWidth * 0.3, y = at(b.x, 1) - level(), slope = Math.atan2(at(b.x + w, 1) - at(b.x - w, 1), 2 * w) * 57.3;
      b.e.style.transform = `translateY(${(y + b.d).toFixed(2)}px) rotate(${(b.tilt + slope * 0.9 + b.a).toFixed(2)}deg)`;
    }
  };
  const tick = (now: number) => {
    raf = 0;
    if (dead) return;
    const dt = Math.min(0.04, (now - (last || now)) / 1000), on = isOn();
    last = now; t += dt * Math.max(0.15, amp);
    amp += ((on ? 1 : 0) - amp) * Math.min(1, dt * 1.6);
    if (!on && amp < 0.01) amp = 0;
    for (const b of boats) {
      b.v += (-70 * b.d - 5 * b.v) * dt; b.d += b.v * dt; b.w += (-60 * b.a - 4 * b.w) * dt; b.a += b.w * dt;
      if (Math.abs(b.d) + Math.abs(b.v) < 0.05) b.d = b.v = 0;
      if (Math.abs(b.a) + Math.abs(b.w) < 0.05) b.a = b.w = 0;
    }
    drops = drops.filter(p => { p.vy += 620 * S * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.l -= dt; return p.l > 0 && p.y < H; });
    rings = rings.filter(r => (r.t += dt) < 3);
    draw();
    if (on || amp || drops.length || rings.length || boats.some(b => b.d || b.v || b.a || b.w)) go();
  };
  const go = () => { if (!raf && !dead && seen && !document.hidden) raf = requestAnimationFrame(tick); };
  const resume = () => { if (calm) return; if (!raf) last = 0; go(); };
  const dip = (e: PointerEvent) => {
    if (calm) return;
    const b = boats.find(q => q.e === e.currentTarget)!, r = b.e.getBoundingClientRect();
    b.v += 330 * S; b.w += ((e.clientX - r.left) / r.width - 0.5) * 170;
    rings = [...rings, { x: b.x, t: 0 }].slice(-4);
    const y = at(b.x, 2), w = b.e.offsetWidth;
    for (let i = 0; i < 18; i++) {
      const s = i % 2 ? 1 : -1, z = Math.random();
      drops.push({ x: b.x + s * w * (0.3 + z * 0.2), y: y - 2, vx: s * (30 + z * 110) * S, vy: -(150 + Math.random() * 190) * S, r: (1.8 + Math.random() * 3) * (S < 1 ? 0.75 : 1), l: 0.9 });
    }
    drops = drops.slice(-90);
    resume();
  };
  for (const b of boats) b.e.addEventListener('pointerdown', dip);
  const io = new IntersectionObserver(e => { seen = e[0]!.isIntersecting; if (seen) resume(); });
  const ro = new ResizeObserver(() => { fit(); if (W) draw(); });
  io.observe(el); ro.observe(el);
  document.addEventListener('visibilitychange', resume);
  return {
    wake() { if (calm) { amp = isOn() ? 1 : 0; draw(); } else resume(); },
    stop() {
      dead = true; cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); document.removeEventListener('visibilitychange', resume);
      for (const b of boats) b.e.removeEventListener('pointerdown', dip);
    },
  };
}
