#!/usr/bin/env node
// 2.0 kamp ekonomisi ölçümü (docs/surum-2/plan.md "Hedef ölçüler"). Oyun kodunu değiştirmez; formülleri paketlerden derleyip okur
// (packages/shared/src/kamp2.ts). Yalın gün-oturum modeli: günde 3 oturum × 10 dk (08:00, 13:00, 20:00), 40 bölüm 3. günde biter,
// sonrası tekrar ve kamp. Gelir dağılımı 1.3 ölçümünden (tools/ekonomi/simule.mjs, 0 TL profili) alınmıştır.
// Kullanım:
//   node tools/ekonomi/surum2.mjs              → profil özeti (bitiş günü, ara günlerdeki kamp durumu)
//   node tools/ekonomi/surum2.mjs --gun        → ek olarak gün gün özet (her 15 gün)
//   node tools/ekonomi/surum2.mjs --ayar '{"sureBuyume":1.18}'  → KAMP2 katsayılarını bu çalıştırmada değiştir (ayar denemesi)
import { createRequire } from 'node:module';
import { rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';

const root = fileURLToPath(new URL('../..', import.meta.url));
const { build } = createRequire(resolve(root, 'package.json'))('esbuild');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };

const KOD = `
export { BUILDINGS, buildCost2, KAMP2, binaEtki, binaGucu, kampGucu, crystalsToFinish, helpReductionSec } from '@odi/shared';
export { CAMP_XP, campXpState, depotCapHours, buildingOpen, kabinXpPct } from '@odi/content';
`;
const f = resolve(tmpdir(), `odi-surum2-${process.pid}.mjs`);
await build({ stdin: { contents: KOD, resolveDir: root, loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', outfile: f, logLevel: 'error' });
process.removeAllListeners('warning');
const F = await import(pathToFileURL(f).href); rmSync(f, { force: true });
const AYAR = { ...F.KAMP2, ...JSON.parse(opt('ayar', '{}')) };

// ------------------------------------------------------------------------------------------------ varsayımlar (tek yer)
const V = {
  gunSiniri: 600,
  oturum: [8 * 60, 13 * 60, 20 * 60], oturumDk: 10,
  /** bölüm jetonu (oturum başı, bina bonusu öncesi): 1.3 ölçümünde 0 TL günlük ~1.050 bölüm jetonu */
  bolumJetonOturum: 340,
  /** yerel ödüller ve kamp görevleri (günlük jeton): 1.3 ölçümü ~250 + ~100 */
  yerelGun: 250, kampGorevGun: 100,
  /** takım (takımlı profilde) günlük jeton ve kristal: 1.3 ölçümü ~750 jeton, ~90 kristal (mağaza hediyesi hariç) */
  takimJetonGun: 750, takimKristalGun: 90,
  /** kristal: günlük mağaza hediyesi 25 + görev/başarım ~5 */
  kristalGun: 30,
  /** Usta haftalık (lig eşikleri): 2 × 5 dk, 4 × 60 dk */
  ustaHafta: { m5: 2, m60: 4 },
  /** bölüm tekrarı ve günlük görevlerden Ses Taşı (oturum başı, bir bina Sv 10 olunca), günde Işık Özü (bir bina Sv 20 olunca) */
  tekrarTasOturum: 6, gunlukOz: 2,
  /** takım yardımı: inşaat başına 5 yardım (takımlı) */
  yardim: 5,
  /** Kamp XP: inşaat dışı günlük (depo, tedavi, görev, alkış) */
  digerXpGun: 60,
};

/**
 * satın alma ürünleri (plan §5; mağaza 2.0'da kesinleşir): Gelişim Kartı (aylık) ikinci usta + günlük kristal ve malzeme; malzeme
 * paketleri; jeton paketleri 1.3 kataloğundan (packages/shared/src/social.ts SHOP).
 */
const GELISIM = { tl: 149.99, gun: 30, kristalGun: 80, tasGun: 40, ozGun: 4, depoCarpan: 1.5, bolumCarpan: 1.25, insaatHiz: 0.25 };
const URUN = {
  keseJeton: { tl: 49.99, jeton: 55_000 }, sandikJeton: { tl: 149.99, jeton: 180_000 }, hazineJeton: { tl: 499.99, jeton: 650_000 },
  kucukMalzeme: { tl: 49.99, sesTasi: 1000, isikOzu: 60 }, buyukMalzeme: { tl: 99.99, sesTasi: 2500, isikOzu: 100, m60: 10 },
  hazineKristal: { tl: 499.99, kristal: 10_000 },
};
/** aylık sepet: düzenli ödeyen (~250 TL/ay); toplu: 5.000 TL ilk gün */
const AYLIK = ['keseJeton', 'kucukMalzeme'];
const TOPLU = { gelisimAy: 4, urun: { hazineJeton: 3, buyukMalzeme: 6, hazineKristal: 3 } };
const PROFILLER = [
  { id: 'p0', ad: '0 TL, takımsız', takim: false },
  { id: 'p0s', ad: '0 TL, takımlı', takim: true },
  { id: 'p250', ad: 'Düzenli (~250 TL/ay), takımlı', takim: true, aylik: true },
  { id: 'p5000', ad: '5.000 TL tek sefer, takımlı', takim: true, toplu: true },
];

// ------------------------------------------------------------------------------------------------ model
const IDS = F.BUILDINGS.map((b) => b.id);
const def = (id) => F.BUILDINGS.find((b) => b.id === id);
const cost = (id, to) => F.buildCost2(id, to, AYAR);

function simule(P) {
  const s = { L: Object.fromEntries(IDS.map((id) => [id, id === 'merkez' ? 1 : 0])), jeton: 500, kristal: 0, tas: 0, oz: 0, m5: 0, m60: 0,
    xp: 0, usta: [], usta2Until: 0, kuyruk: null, depoAt: 0, tl: 0, harcananKristal: 0 };
  const kampSv = () => F.campXpState(s.xp).level;
  const bittiMi = () => IDS.every((id) => s.L[id] >= AYAR.maxLevel);
  const xpEkle = (x) => { s.xp += Math.round(x * (1 + F.kabinXpPct(s.L.kabin) / 100)); };
  const bitir = (t) => {
    for (const u of s.usta) if (u.ends <= t) { s.L[u.id] = u.to; xpEkle(F.CAMP_XP.build(u.id, u.to)); u.bitti = true; }
    s.usta = s.usta.filter((u) => !u.bitti);
  };
  const ustaN = (t) => (s.usta2Until > t ? 2 : 1);
  const gelisimAcik = (t) => (P.aylik || P.toplu) && s.usta2Until > t;
  const sure = (c, t) => Math.round(c.seconds * (gelisimAcik(t) ? 1 - GELISIM.insaatHiz : 1) * (P.takim ? 1 - Math.min(0.25, (V.yardim * Math.max(60, c.seconds * 0.01)) / c.seconds) : 1));
  /** aday yükseltmeler: Merkez sınırı (süren Merkez bitince), bölge kapısı, süren binalar hariç */
  const adaylar = () => {
    const suren = new Set(s.usta.map((u) => u.id)); if (s.kuyruk) suren.add(s.kuyruk.id);
    const merkez = Math.max(s.L.merkez, ...s.usta.filter((u) => u.id === 'merkez').map((u) => u.to));
    return IDS.filter((id) => !suren.has(id) && s.L[id] < AYAR.maxLevel && F.buildingOpen(id, kampSv()) && (id === 'merkez' || s.L[id] + 1 <= merkez))
      .map((id) => ({ id, to: s.L[id] + 1, ...cost(id, s.L[id] + 1) }))
      // en kısa süreli önce (Merkez ×1,4 pahalı: diğerleri sınıra dayanınca sıra ona gelir)
      .sort((a, b) => a.seconds - b.seconds);
  };
  const ode = (c) => { if (s.jeton < c.jeton || s.tas < c.sesTasi || s.oz < c.isikOzu) return false; s.jeton -= c.jeton; s.tas -= c.sesTasi; s.oz -= c.isikOzu; return true; };
  const baslat = (t) => {
    for (let guard = 0; guard < 50; guard++) {
      bitir(t);
      if (s.kuyruk && s.usta.length < ustaN(t)) { const q = s.kuyruk; s.kuyruk = null; s.usta.push({ id: q.id, to: q.to, ends: t + sure(q, t) / 60 }); continue; }
      const c = adaylar().find((x) => s.jeton >= x.jeton && s.tas >= x.sesTasi && s.oz >= x.isikOzu);
      if (!c) return;
      if (s.usta.length < ustaN(t)) { ode(c); s.usta.push({ id: c.id, to: c.to, ends: t + sure(c, t) / 60 }); continue; }
      if (!s.kuyruk) { ode(c); s.kuyruk = c; continue; }
      return;
    }
  };
  /** hızlandırma: önce hızlandırıcılar; kristal yalnız kalanı karşılıyorsa (ödeyen profilde bütçe kuralı) */
  const hizlandir = (t) => {
    for (const u of [...s.usta].sort((a, b) => a.ends - b.ends)) {
      while (s.m60 > 0 && (u.ends - t) >= 60) { s.m60--; u.ends -= 60; }
      while (s.m5 > 0 && (u.ends - t) >= 5) { s.m5--; u.ends -= 5; }
      const kalanDk = Math.max(0, Math.ceil(u.ends - t)); const need = F.crystalsToFinish(kalanDk * 60);
      if (kalanDk > 0 && s.kristal >= need) { s.kristal -= need; s.harcananKristal += need; u.ends = t; }
    }
    bitir(t);
  };
  const depo = (t) => {
    const capDk = F.depotCapHours(s.L.denge) * 60; const el = Math.min(capDk, t - s.depoAt); s.depoAt = t; const sa = (el / 60) * (gelisimAcik(t) ? GELISIM.depoCarpan : 1);
    s.jeton += F.binaEtki.depoJeton(s.L.depo, AYAR) * sa; s.tas += F.binaEtki.depoTas(s.L.depo, AYAR) * sa; s.oz += F.binaEtki.depoOz(s.L.depo, AYAR) * sa;
  };
  const satinAl = (d) => {
    const ekle = (u) => { s.tl += u.tl ?? 0; s.jeton += u.jeton ?? 0; s.kristal += u.kristal ?? 0; s.tas += u.sesTasi ?? 0; s.oz += u.isikOzu ?? 0; s.m60 += u.m60 ?? 0; s.m5 += u.m5 ?? 0; };
    if (P.aylik && d % 30 === 0) { s.tl += GELISIM.tl; s.usta2Until = Math.max(s.usta2Until, (d + GELISIM.gun) * 1440); for (const id of AYLIK) ekle(URUN[id]); }
    if (P.toplu && d === 0) { s.tl += TOPLU.gelisimAy * GELISIM.tl; s.usta2Until = TOPLU.gelisimAy * 30 * 1440; for (const [id, n] of Object.entries(TOPLU.urun)) for (let i = 0; i < n; i++) ekle(URUN[id]); }
    if (s.usta2Until > d * 1440 && (P.aylik || P.toplu)) { s.kristal += GELISIM.kristalGun; s.tas += GELISIM.tasGun; s.oz += GELISIM.ozGun; }
  };
  const gunler = []; let bitisGun = null;
  for (let d = 0; d < V.gunSiniri && bitisGun == null; d++) {
    satinAl(d);
    if (d % 7 === 0) { s.m5 += V.ustaHafta.m5; s.m60 += V.ustaHafta.m60; }
    s.kristal += V.kristalGun + (P.takim ? V.takimKristalGun : 0);
    s.jeton += V.yerelGun + V.kampGorevGun + (P.takim ? V.takimJetonGun : 0);
    if (IDS.some((id) => s.L[id] >= 20)) s.oz += V.gunlukOz;
    xpEkle(V.digerXpGun);
    for (const m of V.oturum) {
      const t = d * 1440 + m;
      bitir(t); depo(t);
      const bonus = (F.binaEtki.laboratuvar(s.L.laboratuvar) + F.binaEtki.kule(s.L.kule)) / 100;
      s.jeton += V.bolumJetonOturum * (1 + bonus) * (gelisimAcik(t) ? GELISIM.bolumCarpan : 1);
      if (IDS.some((id) => s.L[id] >= 10)) s.tas += V.tekrarTasOturum;
      baslat(t); hizlandir(t); baslat(t + V.oturumDk); hizlandir(t + V.oturumDk);
    }
    bitir((d + 1) * 1440);
    const toplam = IDS.reduce((a, id) => a + s.L[id], 0);
    gunler.push({ gun: d + 1, toplam, merkez: s.L.merkez, kampSv: kampSv(), guc: F.kampGucu(s.L), jeton: Math.round(s.jeton), tas: Math.round(s.tas), oz: Math.round(s.oz), kristal: Math.round(s.kristal), tl: s.tl, bosUsta: ustaN((d + 1) * 1440) - s.usta.length });
    if (bittiMi()) bitisGun = d + 1;
  }
  return { P, gunler, bitisGun, s };
}

const tr = (x) => (x == null ? '–' : Math.round(x).toLocaleString('tr-TR'));
const maxToplam = IDS.length * AYAR.maxLevel;
const sonuc = PROFILLER.map(simule);
console.log(`Ayar: ${JSON.stringify(Object.fromEntries(Object.entries(AYAR)))}`);
console.log(`\n| Profil | Kamp tamam (gün) | 30. gün bina toplamı / Merkez | 90. gün | 180. gün | 270. gün | Harcanan TL | Kristal harcanan |`);
console.log('|---|---|---|---|---|---|---|---|');
for (const r of sonuc) {
  const g = (n) => { const x = r.gunler[Math.min(n, r.gunler.length) - 1]; return `${x.toplam}/${maxToplam} · M${x.merkez}`; };
  console.log(`| ${r.P.ad} | ${r.bitisGun ?? `>${V.gunSiniri}`} | ${g(30)} | ${g(90)} | ${g(180)} | ${g(270)} | ${tr(r.s.tl)} | ${tr(r.s.harcananKristal)} |`);
}
const hiz = (a, b) => (a.bitisGun && b.bitisGun ? (a.bitisGun / b.bitisGun).toFixed(2) : '–');
console.log(`\nHız: düzenli ödeyen ${hiz(sonuc[1], sonuc[2])}×, 5.000 TL ${hiz(sonuc[1], sonuc[3])}× (0 TL takımlıya göre)`);
if (argv.includes('--gun')) for (const r of sonuc) {
  console.log(`\n${r.P.ad}`);
  for (const x of r.gunler) if (x.gun % 15 === 0 || x.gun <= 7) console.log(`  gün ${x.gun}: toplam ${x.toplam}, Merkez ${x.merkez}, KampSv ${x.kampSv}, güç ${tr(x.guc)}, jeton ${tr(x.jeton)}, taş ${tr(x.tas)}, öz ${tr(x.oz)}, kristal ${tr(x.kristal)}, boş usta ${x.bosUsta}`);
}
