// İnşaat sayacı biçimi (sahip isteği 30.11.2026: inşaatta saat, dakika ve saniye görünsün).
import { describe, expect, it } from 'vitest';
import { fmtSaat } from './ui/social';

describe('inşaat sayacı', () => {
  it('saat:dakika:saniye; gün varsa önüne gün', () => {
    expect(fmtSaat(249_000)).toBe('0:04:09');
    expect(fmtSaat((3 * 3600 + 5 * 60 + 9) * 1000)).toBe('3:05:09');
    expect(fmtSaat((86400 + 2 * 3600 + 5 * 60 + 9) * 1000)).toBe('1 gün 02:05:09');
    expect(fmtSaat(-5)).toBe('0:00:00');
    expect(fmtSaat(1)).toBe('0:00:01');
  });
});
