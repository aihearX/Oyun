// Süsle düğmesi rozeti (sahip kararı): kampta boş süs yeri yoksa rozet görünmez; yer varsa çantadaki süs sayısı.
import { describe, expect, it } from 'vitest';
import { susRozeti } from './camp/model';

const yer = (n: number) => Array.from({ length: n }, (_, i) => ({ uid: i, id: 'cicek', gx: i, gy: 0, flip: false }));

describe('Süsle rozeti', () => {
  it('yer doluysa çantada süs olsa da 0 (rozet yok)', () => {
    expect(susRozeti({ inv: { cicek: 4, fener: 3 }, placed: yer(6), cap: 6 })).toBe(0);
  });
  it('boş yer varsa çantadaki süs sayısı', () => {
    expect(susRozeti({ inv: { cicek: 4, fener: 3 }, placed: yer(5), cap: 6 })).toBe(7);
  });
  it('çanta boşsa ya da süs bilgisi yoksa 0', () => {
    expect(susRozeti({ inv: {}, placed: [], cap: 6 })).toBe(0);
    expect(susRozeti(undefined)).toBe(0);
  });
});
