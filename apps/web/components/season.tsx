'use client';
import { type ReactNode, type RefObject, useEffect, useRef } from 'react';
import { useFlag } from '@/lib/flags';
import { sea } from '@/lib/sea';
import { type Scene, snow } from '@/lib/snow';

/** Runs a drawing on an element, restarts it when the theme changes, and wakes it when the visitor turns it on or off. */
function useScene<T extends HTMLElement>(ref: RefObject<T | null>, key: string, start: (el: T, isOn: () => boolean) => Scene | null) {
  const [on] = useFlag(key);
  const now = useRef(on);
  const scene = useRef<Scene | null>(null);
  useEffect(() => {
    const run = () => {
      scene.current?.stop();
      // A drawing is only decoration. If it fails, the shop must still open.
      try { scene.current = ref.current && start(ref.current, () => now.current); } catch (e) { scene.current = null; console.warn(e); }
    };
    run();
    addEventListener('lc-theme', run);
    return () => { removeEventListener('lc-theme', run); scene.current?.stop(); scene.current = null; };
  }, [ref, start]);
  useEffect(() => { now.current = on; scene.current?.wake(); }, [on]);
}

const startSnow = (cv: HTMLCanvasElement, isOn: () => boolean) => {
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  return hero && snow(cv, hero, isOn);
};
export function Snow() {
  const ref = useRef<HTMLCanvasElement>(null);
  useScene(ref, 'motion-snow', startSnow);
  return <div className="snow" aria-hidden="true"><canvas ref={ref} /></div>;
}

export function Sea({ boats, children }: { boats: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useScene(ref, 'motion-sea', sea);
  return <div className="sea" ref={ref}><span aria-hidden="true"><canvas />{boats}<canvas /></span>{children}</div>;
}
