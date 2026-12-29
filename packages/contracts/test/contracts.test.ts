import { describe, expect, it } from 'vitest';
import { phone } from '../src/index.js';

describe('Libyan phone', () => {
  it.each(['0912345678', '912345678', '+218 91 234 5678', '00218912345678', '218-91-2345678', '٠٩١٢٣٤٥٦٧٨'])('%s', raw => {
    expect(phone.parse(raw)).toBe('+218912345678');
  });
  it.each(['', '0212345678', '09123', '+201001234567'])('refuses "%s"', raw => {
    expect(phone.safeParse(raw).success).toBe(false);
  });
});
