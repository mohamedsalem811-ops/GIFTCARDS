import { useSyncExternalStore } from 'react';

const changed = 'lc-flag';
/** Yes/no choice kept in this browser. Works when storage is blocked, it is just not remembered. */
export function useFlag(key: string): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(
    cb => { addEventListener(changed, cb); return () => removeEventListener(changed, cb); },
    () => memory[key] ?? read(key) !== 'off',
    () => true,
  );
  return [on, next => {
    memory[key] = next;
    try { localStorage.setItem(key, next ? 'on' : 'off'); } catch { /* storage is blocked */ }
    dispatchEvent(new Event(changed));
  }];
}
const memory: Record<string, boolean> = {};
function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
