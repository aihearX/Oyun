import { beforeEach, describe, expect, it } from 'vitest';
import { gfxOku, gfxOlay, gfxTavan, gfxBolumAcildi, kaliteKarari, yeniOlcum, TAVAN_BASAMAK, type GfxKayit } from './gfx-ayar';

const k0 = (o: Partial<GfxKayit> = {}): GfxKayit => ({ v: 1, b: 0, akici: 0, n: 1, yasak: 0, deneme: -1, ...o });
/** bir bölüm: verilen pencere kare hızları, sonra 'bitti' */
function bolum(k: GfxKayit, fpsler: number[]): GfxKayit {
  const o = yeniOlcum(); let s = { ...k, n: k.n + 1 };
  for (const fps of fpsler) s = kaliteKarari(s, o, { tur: 'pencere', fps });
  return kaliteKarari(s, o, { tur: 'bitti' });
}
const akici = Array(10).fill(60); const takilan = Array(10).fill(38);

describe('keskinlik öğrenmesi (2.1.2)', () => {
  it('akıcı telefonda keskinlik hep en yüksekte kalır', () => {
    let k = k0(); for (let i = 0; i < 20; i++) k = bolum(k, akici);
    expect(gfxTavan(k)).toBe(2);
  });
  it('art arda 3 takılan pencerede bir basamak iner; bir bölümde en çok bir basamak', () => {
    expect(gfxTavan(bolum(k0(), [60, 40, 41]))).toBe(2); // yalnız 2 kötü pencere
    expect(gfxTavan(bolum(k0(), [40, 60, 40, 60, 40]))).toBe(2); // art arda değil
    expect(gfxTavan(bolum(k0(), takilan))).toBe(1.75);
  });
  it('takılmaya devam eden telefon bölüm bölüm en alt basamağa iner, daha aşağı inmez', () => {
    let k = k0(); for (let i = 0; i < 10; i++) k = bolum(k, takilan);
    expect(gfxTavan(k)).toBe(TAVAN_BASAMAK[TAVAN_BASAMAK.length - 1]);
  });
  it('düşük tavanda 8 akıcı bölümden sonra bir basamak yukarı denenir', () => {
    let k = k0({ b: 2 });
    for (let i = 0; i < 7; i++) k = bolum(k, akici);
    expect(k.b).toBe(2);
    k = bolum(k, akici);
    expect(k.b).toBe(1);
  });
  it('yukarı denemesinden hemen sonra takılırsa geri iner ve uzun süre yeniden denenmez (gidip gelme yok)', () => {
    let k = k0({ b: 2 });
    for (let i = 0; i < 8; i++) k = bolum(k, akici);
    expect(k.b).toBe(1);
    k = bolum(k, takilan);
    expect(k.b).toBe(2);
    for (let i = 0; i < 30; i++) k = bolum(k, akici);
    expect(k.b).toBe(2); // yasak sürüyor
  });
  it('kısa bölüm (5 pencereden az) akıcı sayılmaz ama seriyi de bozmaz; tek takılan pencere seriyi sıfırlar', () => {
    let k = k0({ b: 1, akici: 3 });
    k = bolum(k, [60, 60]);
    expect(k.akici).toBe(3);
    k = bolum(k, [60, 60, 52, 60, 60, 60]);
    expect(k.akici).toBe(0);
  });
});

describe('keskinlik kaydı (localStorage odi-gfx)', () => {
  const mem = new Map<string, string>();
  beforeEach(() => {
    mem.clear();
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: (x: string) => mem.get(x) ?? null, setItem: (x: string, v: string) => { mem.set(x, v); }, removeItem: (x: string) => { mem.delete(x); } };
  });
  it('kayıt yoksa en yüksek keskinlik; bozuk kayıt da en yüksek', () => {
    expect(gfxTavan()).toBe(2);
    mem.set('odi-gfx', '{bozuk'); expect(gfxTavan()).toBe(2);
    mem.set('odi-gfx', JSON.stringify({ b: 99 })); expect(gfxOku().b).toBe(TAVAN_BASAMAK.length - 1);
  });
  it('takılan bölüm kaydedilir, sonraki açılış düşük keskinlikte', () => {
    gfxBolumAcildi();
    const o = yeniOlcum();
    for (const fps of takilan) gfxOlay(o, { tur: 'pencere', fps });
    gfxOlay(o, { tur: 'bitti' });
    expect(gfxTavan(gfxBolumAcildi())).toBe(1.75);
  });
  it('depo yoksa (sunucu tarafı, özel mod) hata vermez', () => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
    expect(gfxTavan()).toBe(2);
    expect(() => gfxOlay(yeniOlcum(), { tur: 'bitti' })).not.toThrow();
  });
});
