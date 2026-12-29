interface Flake { x: number; y: number; z: number; star: boolean; r: number; v: number; a: number; phase: number; lands: boolean; turn: number }
export interface Scene { wake(): void; stop(): void }

/** Falling snow over the page, and a snow cap that grows on `hero`. Draws one still frame when motion is reduced. */
export function snow(cv: HTMLCanvasElement, hero: HTMLElement, isOn: () => boolean): Scene {
  const g = cv.getContext('2d')!;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // The canvas turns any way of writing a colour into #rrggbb, which `dot` needs.
  g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--fl').trim() || '#FFFFFF';
  const tint = g.fillStyle;
  const sprite = (size: number, paint: (q: CanvasRenderingContext2D) => void) => {
    const s = document.createElement('canvas');
    s.width = s.height = size;
    paint(s.getContext('2d')!);
    return s;
  };
  const dot = (c: string) => sprite(32, q => {
    const a = q.createRadialGradient(16, 16, 2, 16, 16, 15);
    a.addColorStop(0, c); a.addColorStop(0.55, c); a.addColorStop(1, `${c}00`);
    q.fillStyle = a; q.fillRect(0, 0, 32, 32);
  });
  const star = (c: string) => sprite(64, q => {
    q.translate(32, 32); q.strokeStyle = c; q.lineWidth = 4; q.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      q.beginPath(); q.moveTo(0, 0); q.lineTo(0, -28); q.moveTo(-8, -24); q.lineTo(0, -15); q.lineTo(8, -24); q.stroke(); q.rotate(Math.PI / 3);
    }
  });
  // Outside the hero the flakes take a colour that shows on the page. Over the orange they are white.
  const outside = { dot: dot(tint), star: star(tint) }, over = { dot: dot('#FFFFFF'), star: star('#FFFFFF') };

  const STEP = 6;
  let W = 0, H = 0, flakes: Flake[] = [], pile: number[] = [], raf = 0, last = 0, seen = true, dead = false, t = Math.random() * 9;
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  const make = (y: number): Flake => {
    const z = Math.random(), s = Math.random() < 0.22;
    return { x: rnd(-20, W + 20), y, z, star: s, r: s ? 5 + z * 5 : 1.6 + z * 3.2, v: 24 + z * 46, a: 0.4 + z * 0.5, phase: rnd(0, 6.3), lands: Math.random() < 0.35, turn: rnd(0, 6.3) };
  };
  const amount = () => Math.min(150, Math.round((W * H) / (W < 600 ? 7500 : 10500)));
  const fit = () => {
    W = cv.offsetWidth; H = cv.offsetHeight;
    if (!W || !H) return;
    const d = Math.min(devicePixelRatio || 1, 2, Math.sqrt(3e6 / (W * H)));
    cv.width = Math.round(W * d); cv.height = Math.round(H * d);
    g.setTransform(cv.width / W, 0, 0, cv.height / H, 0, 0);
    flakes = calm || !isOn() ? [] : Array.from({ length: amount() }, () => make(rnd(0, H)));
    const m = Math.ceil(hero.offsetWidth / STEP) + 1;
    if (pile.length !== m) pile = Array.from({ length: m }, (_, i) => (isOn() ? (calm ? 0.8 : 0.45) + 0.2 * Math.sin(i * 0.21) + 0.12 * Math.sin(i * 0.57 + 1) : 0));
  };
  const place = () => {
    const a = cv.getBoundingClientRect(), b = hero.getBoundingClientRect();
    return { x: b.left - a.left, y: b.top - a.top, w: b.width, h: b.height };
  };
  const draw = () => {
    g.clearRect(0, 0, W, H);
    const h = place(), R = Math.min(parseFloat(getComputedStyle(hero).borderTopLeftRadius) || 0, 40), top = W < 600 ? 9 : 14;
    const edge = (x: number) => { const e = Math.min(x, h.w - x); return e >= R ? 0 : R - Math.sqrt(Math.max(0, R * R - (R - e) ** 2)); };
    const at = (i: number): [number, number, number] => {
      const x = Math.min(i * STEP, h.w), e = Math.min(x, h.w - x), f = Math.min(1, Math.max(0, (e - R * 0.25) / (R * 0.9)));
      return [h.x + x, h.y + edge(x), pile[i]! * top * f];
    };
    if (h.y + h.h > 0) {
      g.save(); g.beginPath();
      pile.forEach((_, i) => { const [x, y, v] = at(i); if (i) g.lineTo(x, y - v); else g.moveTo(x, y - v); });
      for (let i = pile.length - 1; i >= 0; i--) { const [x, y, v] = at(i); g.lineTo(x, y + v * (0.75 + 0.45 * Math.sin(i * 0.33) + 0.3 * Math.sin(i * 0.83))); }
      g.closePath(); g.fillStyle = '#FFFFFF'; g.shadowColor = 'rgba(40,60,120,.30)'; g.shadowBlur = 5; g.shadowOffsetY = 1; g.fill(); g.restore();
    }
    for (const f of flakes) {
      const set = f.x > h.x && f.x < h.x + h.w && f.y > h.y && f.y < h.y + h.h ? over : outside;
      g.globalAlpha = Math.max(0, f.a * Math.min(1, (H - f.y) / 60 + 0.05));
      if (f.star) { g.save(); g.translate(f.x, f.y); g.rotate(f.turn); g.drawImage(set.star, -f.r, -f.r, f.r * 2, f.r * 2); g.restore(); }
      else g.drawImage(set.dot, f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
    }
    g.globalAlpha = 1;
    return h;
  };
  const tick = (now: number) => {
    raf = 0;
    if (dead) return;
    const dt = Math.min(0.05, (now - (last || now)) / 1000), on = isOn();
    last = now; t += dt;
    const h = draw(), wind = 10 * Math.sin(t * 0.23) + 6, keep: Flake[] = [];
    for (const f of flakes) {
      const before = f.y;
      f.y += f.v * dt; f.x += (wind * (0.4 + f.z) + 14 * Math.sin(t * 0.9 + f.phase)) * dt; f.turn += dt * 0.5;
      const i = Math.round((f.x - h.x) / STEP);
      if (f.lands && before <= h.y && f.y > h.y && i > 0 && i < pile.length - 1) {
        for (let k = -3; k <= 3; k++) if (pile[i + k] !== undefined) pile[i + k] = Math.min(1, pile[i + k]! + 0.05 * (1 - Math.abs(k) / 4));
        f.y = H + 99;
      }
      if (f.y < H + 12) keep.push(f);
      else if (on) keep.push(make(-12));
    }
    flakes = keep;
    if (!on) pile = pile.map(v => Math.max(0, v - dt * 0.5));
    if (on || flakes.length || pile.some(v => v > 0)) go();
    else g.clearRect(0, 0, W, H);
  };
  const go = () => { if (!raf && !dead && seen && !document.hidden) raf = requestAnimationFrame(tick); };
  const resume = () => { if (calm) return; last = 0; go(); };
  const still = () => { if (W) draw(); };
  const io = new IntersectionObserver(e => { seen = e[0]!.isIntersecting; if (seen) resume(); });
  const ro = new ResizeObserver(() => { fit(); still(); });
  io.observe(cv); ro.observe(cv);
  document.addEventListener('visibilitychange', resume);
  if (calm) addEventListener('scroll', still, { passive: true });
  return {
    wake() {
      if (calm) { pile = []; fit(); still(); return; }
      if (isOn() && !flakes.length) flakes = Array.from({ length: amount() }, () => make(rnd(-H * 0.7, 0)));
      resume();
    },
    stop() {
      dead = true; cancelAnimationFrame(raf); io.disconnect(); ro.disconnect();
      document.removeEventListener('visibilitychange', resume); removeEventListener('scroll', still);
      g.clearRect(0, 0, W, H);
    },
  };
}
