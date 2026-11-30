// Haritadaki Sıralama kartı metni (sahip isteği 30.11.2026: sıralama daha görünür).
import { describe, expect, it } from 'vitest';
import { siraMetni } from './map/MapRank';

describe('Harita Sıralama kartı', () => {
  it('sıra yoksa davet, varsa yer', () => {
    expect(siraMetni(null)).toBe('Kim önde?');
    expect(siraMetni(12)).toBe('Güçte 12.');
    expect(siraMetni(1)).toBe('Güçte 1. sen!');
  });
});
