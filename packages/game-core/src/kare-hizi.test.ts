import { describe, expect, it } from 'vitest';
import { kareCizilsinMi, yeniKareDurum } from './kare-hizi';

/**
 * `hz` ekranında `sn` saniye: her yenilemede karar; çağrı zamanı `oynama` ms kadar rastgele kayar (yoğun işlemci). `cizimMs`: bir karenin
 * çizimi bu kadar sürer; çizim bir yenilemeden uzunsa sonraki çağrı çizim bittikten sonraki ilk yenilemede gelir (gerçek rAF gibi).
 */
function benzet(hz: number, o: { sn?: number; oynama?: number; cizimMs?: number } = {}) {
  const sn = o.sn ?? 6; const adim = 1000 / hz; const st = yeniKareDurum(); let r = 7;
  const rnd = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  let son = -1; let enUzun = 0; let vs = 0; const araliklar: number[] = [];
  while (vs * adim < sn * 1000) {
    const t = vs * adim + (o.oynama ? rnd() * o.oynama : 0);
    if (kareCizilsinMi(st, t)) {
      if (son >= 0 && t > 1000) { enUzun = Math.max(enUzun, t - son); araliklar.push(t - son); }
      son = t;
      vs += Math.max(1, Math.ceil(((o.cizimMs ?? 1)) / adim)); // çizim süresince kaçan yenilemeler
    } else vs++;
  }
  const fps = araliklar.length ? 1000 / (araliklar.reduce((a, b) => a + b, 0) / araliklar.length) : 0;
  return { fps, enUzun };
}

describe('kare hızı sınırı (2.1.2)', () => {
  it('60 Hz ekranda hiçbir kare atlanmaz; yoğun işlemcinin 10 ms oynamasında bile', () => {
    expect(benzet(60).fps).toBeCloseTo(60, 0);
    const o = benzet(60, { sn: 10, oynama: 10 });
    expect(o.fps).toBeGreaterThan(59);
    expect(o.enUzun).toBeLessThan(28); // atlanan yenileme yok (atlansa 33+ ms olurdu)
  });
  it('120 Hz ekranda 60 kare, düzenli aralıkla; 3 ms oynamayla da', () => {
    const o = benzet(120);
    expect(o.fps).toBeCloseTo(60, 0);
    expect(o.enUzun).toBeLessThan(17);
    const j = benzet(120, { oynama: 3 });
    expect(j.fps).toBeGreaterThan(57);
    expect(j.fps).toBeLessThan(70);
  });
  it('çizim 8,3 ms\'yi aşınca (120 Hz\'e yetişemeyen telefon) seyreltme kareyi 60\'ın altına indirmez', () => {
    for (const ms of [9, 12, 15]) expect(benzet(120, { cizimMs: ms }).fps).toBeGreaterThan(59);
  });
  it('90 ve 144 Hz ekranda ortalama ~60 kare (120\'ye yakın değil)', () => {
    const n = benzet(90, { sn: 10 }).fps; expect(n).toBeGreaterThan(58); expect(n).toBeLessThan(62);
    const y = benzet(144, { sn: 10 }).fps; expect(y).toBeGreaterThan(58); expect(y).toBeLessThan(62);
  });
  it('sınırsız (çok hızlı) yenilemede ~60 kare', () => {
    const o = benzet(500).fps; expect(o).toBeGreaterThan(57); expect(o).toBeLessThan(62);
  });
  it('ilk yenilemelerde (kestirim oturmadan) kare atlanmaz; uzun boşluk kestirimi bozmaz', () => {
    const st = yeniKareDurum();
    for (let i = 0; i < 8; i++) expect(kareCizilsinMi(st, i * 8.33)).toBe(true);
    expect(kareCizilsinMi(st, 5000)).toBe(true);
  });
});
