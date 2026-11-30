#!/usr/bin/env node
// Oyunu bitirme ölçümü (para harcamayan oyuncu; 30.11.2026). tools/ekonomi/simule.mjs'in uzun süreli kopyası: aynı formüller ve
// aynı insan modeli ölçümü (insan-olcum.json, docs/12 oranları); oyuncu oyunu "her açıdan" bitirene kadar (ya da --gun sınırına
// kadar) gün gün yürür ve her ölçütün bittiği günü yazar. 1.3.0 eklentileri: Usta Sandığı, lig kademesi inşaat indirimi, bölüm
// rekoru Kamp XP'si, günlük mağaza kristali, kristalle inşaat bitirme, Kütüphane okuma köşesi XP'si, Vaka Defteri tekrarları.
// Oyun kodunu değiştirmez.
// Kullanım:  node tools/ekonomi/bitir.mjs [--gun 1500] [--json | --belge (docs/yonetim/bitirme-olcum.md işaretleri arasına)]
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';

const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const root = fileURLToPath(new URL('../..', import.meta.url));
const OLCUM = resolve(root, opt('olcum', 'tools/ekonomi/insan-olcum.json'));
const BELGE = resolve(root, 'docs/yonetim/ekonomi-olcum.md');

/** paketlerden küçük bir modül derleyip yükle (geçici dosya; her çalıştırmada taze) */
async function bundled(contents, name) {
  const f = resolve(tmpdir(), `odi-ekonomi-${name}-${process.pid}.mjs`);
  await build({ stdin: { contents, resolveDir: root, loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', outfile: f, logLevel: 'error' });
  try { return await import(pathToFileURL(f).href); } finally { rmSync(f, { force: true }); }
}

// =====================================================================================================================
// 1) İnsan modeli ölçümü (--olc) ve işçi (--isci)
// =====================================================================================================================
const ISCI_KOD = `
export { playHumanStars } from './packages/game-core/src/play/testkit';
export { firstTimerOf } from './packages/game-core/src/play/human';
`;
if (flag('isci')) {
  const file = opt('isci'); const K = Number(opt('k', 16));
  const m = await import(file);
  const levels = argv.filter((a, i) => /^\d+$/.test(a) && argv[i - 1] !== '--k');
  for (const s of levels) {
    const n = Number(s); const runs = [];
    for (let k = 0; k < K; k++) {
      // 1-12 ilk kez oynayan kademe (docs/12 §2, firstTimerOf), 13-40 oyuncu kitlesi (playerOf, varsayılan)
      const r = m.playHumanStars(n, { k, ...(n <= 12 ? { params: m.firstTimerOf(k) } : {}) });
      runs.push({ fin: r.finished ? 1 : 0, t: Math.round(r.t * 10) / 10, coins: r.coins, stars: r.stars, dmg: r.damage });
    }
    const r0 = m.playHumanStars(n, { k: 0 });
    console.log(JSON.stringify({ n, coinsTotal: r0.spec.coinsTotal, parTimeSec: r0.spec.parTimeSec, objective: r0.spec.objective.id, runs }));
  }
  process.exit(0);
}
if (flag('olc')) {
  const K = Number(opt('k', 16)); const parallel = Number(opt('parallel', 3));
  const file = resolve(tmpdir(), `odi-ekonomi-isci-${process.pid}.mjs`);
  await build({ stdin: { contents: ISCI_KOD, resolveDir: root, loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', outfile: file, logLevel: 'error' });
  const queue = Array.from({ length: 40 }, (_, i) => 40 - i); // uzun (geç) bölümler önce
  const out = []; let done = 0;
  const one = (n) => new Promise((res, rej) => {
    const p = spawn(process.execPath, [new URL(import.meta.url).pathname, '--isci', file, String(n), '--k', String(K)], { stdio: ['ignore', 'pipe', 'inherit'] });
    let buf = ''; p.stdout.on('data', (d) => { buf += d; });
    p.on('exit', (c) => { if (c !== 0) return rej(new Error(`işçi ${c}`)); for (const l of buf.split('\n')) if (l.trim()) out.push(JSON.parse(l)); res(); });
  });
  await Promise.all(Array.from({ length: parallel }, async () => { while (queue.length) { await one(queue.shift()); done++; process.stdout.write(`\r${done}/40`); } }));
  rmSync(file, { force: true });
  out.sort((a, b) => a.n - b.n);
  writeFileSync(OLCUM, JSON.stringify({ k: K, kaynak: 'tools/ekonomi/simule.mjs --olc (game-core play/testkit playHumanStars; 1-12 firstTimerOf, 13-40 playerOf)', bolumler: out }) + '\n');
  console.log(`\n→ ${OLCUM}`);
  process.exit(0);
}

// =====================================================================================================================
// 2) Formüller: paketlerden ve sunucu kaynağından derlenir (kopya yok). Belgedeki dosya:satır başvuruları bunlardır.
// =====================================================================================================================
const FORMUL_KOD = `
export { buildCost, BUILDINGS, helpReductionSec, crystalsToFinish, CAMP_POWER_LEVEL, SOCIAL_LIMITS, xpForRun, FRIEND_LIMITS, COMM_RULES, RALLY_MONSTERS, RALLY_RULES, USTA, MAGAZA_HEDIYE, SHOP, PASS_DAILY_KRISTAL, LEAGUE_FULL_RUNS_PER_LEVEL, LEAGUE_REPLAY_POINTS, levelFromXp } from '@odi/shared';
export { CAMP_XP, campXpState, campLevelRewards, decorSlots, kabinXpPct, depotCapHours, taramaFactor, buildingOpen, remedyInvCap, remedyById, remedyShelf,
  KG_KURAL, KG_ODUL, KG_HIKAYE, KG_HAFTA, KG_HAFTA_ODUL, KG_BASARI, KG_ACILIS, VAKALAR, vakaKademesi, PATHOLOGY_IDS,
  CALENDAR, DAILY_CHEST_BASE, TREASURES, LUCKY_NOTE, DUPLICATE_VALUE, MAX_STREAK_SHIELDS, ACHIEVEMENTS, TIER_REWARD, SKILL_TREE,
  HUMAN_JOURNEY, MONUMENT_DECOR, CARDS, DISTRICTS, questById, libStored, CAMP_LEVEL_MAX, DECORATIONS, COSMETICS, campXpTotalFor, BIOME_ORDER } from '@odi/content';
export { rollDailyQuests } from '@odi/meta';
export { FEATURES } from './apps/web/src/ftue/features';
export { MAX_COINS, LAB_PCT_PER_LEVEL, KULE_PCT_PER_LEVEL } from './apps/server/src/progress';
export { DEPOT_PER_LEVEL_HOUR, CAMP_HELP_REWARD, CAMP_HELP_REWARD_DAILY, SPEEDUP_SEC } from './apps/server/src/camp';
export { LOCAL_JETON_DAILY_MAX } from './apps/server/src/wallet';
export { START_JETON } from './apps/server/src/players';
export { HELP_GIVE_JETON } from './apps/server/src/teams';
export { TEAM_GOALS } from './apps/server/src/teamextra';
export { RAID_GIFT } from './apps/server/src/raid';
export { QUEST_REWARD } from './apps/server/src/events/quests';
export { huntTierReward } from './apps/server/src/events/hunt';
export { DUEL_REWARDS } from './apps/server/src/events/duel';
export { QUIZ_REWARDS } from './apps/server/src/events/quiz';
export { RELAY_REWARDS } from './apps/server/src/events/relay';
`;
// sunucu modülleri node:sqlite'ı yükler; deneysel özellik uyarısı çıktıyı kirletmesin
process.removeAllListeners('warning');
const F = { ...(await bundled(FORMUL_KOD, 'formul')) };
/** öneri denemesi (yalnız simülasyonda): --maliyet a/b/c Sv 16+ jeton eğrisi; --hikaye10 m,k Hikaye 10 Merkez/Klinik şartı */
// (30.11.2026: 'a' uygulandı, buildCost Sv 16+ +%5; 'eski' önceki +%15 kural)
{ const v = opt('maliyet', null); const k15 = { eski: [1, 0.15], b: [1, 0], c: [0.8, 0.05] }[v];
  if (k15) { const asil = F.buildCost; F.buildCost = (id, to) => { const c = asil(id, to); if (to <= 15) return c; const j15 = asil(id, 15).jeton; return { ...c, jeton: Math.round(j15 * k15[0] * (1 + k15[1] * (to - 15))) }; }; } }


// =====================================================================================================================
// 3) Varsayımlar (belgede §2; hepsi burada, tek yerde)
// =====================================================================================================================
const V = {
  baslangic: '2026-11-02',          // Pazartesi (ISO haftası başı; haftalık ödüller hafta içi konumuna bağlı)
  gun: Number(opt('gun', 1500)),
  oturumBolumSn: 8 * 60,            // oturum başına bölüm oynama süresi (oyun saati)
  denemeEkSn: 20,                   // her deneme için bölüm kartı + sonuç ekranı + harita
  oturumSn: 10 * 60,                // oturumun toplam süresi (kamp işleri dahil); bölümden sonraki kamp işleri bu anda
  vakaYildizSira: [3, 2, 1],        // vakaların ilk çözüm yıldızı sırayla 3, 2, 1 (ortalama 2★; üçte biri 3★)
  oyunTurOturum: 1,                 // her oturumda her kamp oyunundan 1 ödüllü tur (günlük sınır 5)
  malzemeKullanOturum: 1,           // her oturumda bir malzeme bölümde kullanılır (çantada varsa)
  kampGorevGunluk: 3,               // günlük kamp görevlerinin üçü de (bir değiştirme hakkıyla) yapılır
  haftaHedefi: 'h-gunluk',          // haftalık kamp hedefi (sunucu oyuncu+hafta özetiyle seçer; ölçümde bu)
  takim: {
    uye: 10, gunlukGorev: 2,        // günlük takım görevlerinden takımca biten (3'ten)
    avKademe: 6,                    // Ses Avı döneminde ulaşılan kademe (8'den; final sandığı yok)
    hedefKademe: { yildiz: 2, bolum: 2, baskin: 1 },
    duello: ['kazandi', 'kaybetti'],// haftanın iki düellosu
    baskinYenildi: true, bayrakBitti: true, bolgeSahibi: 0,
    ralli: { 1: 0, 3: 1, 6: 2 },    // gün başına katılınan ve kazanılan ralli (oturum sayısına göre)
    quiz: { 1: 0, 3: 1, 6: 2 },     // gün başına katılınan bilgi yarışması (13:00 / 20:00)
    quizDogru: 7, dqDogruOran: 0.7,
    yardimOturum: 3,                // oturum başına takım arkadaşının inşaatına yardım
    aldigiYardim: 5,                // kendi inşaatına gelen yardım (en çok helpMax = 5)
    konsultOyOturum: 1, konsultSorGun: 1,
    arkadas: 3,                     // günde karşılıklı hediyeleşilen arkadaş
    alkisVer: 1, alkisAl: 1, bolumYardimGun: 1, tekno: 0,
  },
};
const UC = [8 * 60, 13 * 60, 20 * 60];
/**
 * lig: oyuncunun çıkabileceği en yüksek lig kademesi (0 bronz, 1 gümüş, 2 altın, 3 Koklea; haftada ≥250 lig puanı yapan haftada bir
 * kademe çıkar). gunler: oynadığı hafta günleri (0 Pzt … 6 Paz; yoksa her gün). bolumSn: oturum başına bölüm oynama süresi.
 * zayif: bölümleri bitirme olasılığı karesi (canavar %12), yıldız olasılıkları yarı. kristal: kristali inşaat bitirmeye harcar mı.
 */
const PROFILLER = [
  { id: 'A', ad: 'Az oynayan (günde 1 oturum, takımsız)', oturum: [19 * 60], takim: false, lig: 1 },
  { id: 'B', ad: 'Orta (günde 3 oturum, takımsız)', oturum: UC, takim: false, lig: 2 },
  { id: 'C', ad: 'Çok oynayan (günde 6 oturum, takımsız)', oturum: [8 * 60, 11 * 60, 14 * 60, 17 * 60, 20 * 60, 22 * 60 + 30], takim: false, lig: 3 },
  { id: 'D', ad: 'Takımlı orta (günde 3 oturum)', oturum: UC, takim: true, lig: 2 },
  { id: 'E', ad: 'Zayıf oyuncu (günde 3 oturum, takımsız)', oturum: UC, takim: false, lig: 1, zayif: true },
  { id: 'F', ad: 'Haftada 3 gün (Çar, Cmt, Paz; 2 oturum)', oturum: [11 * 60, 20 * 60], takim: false, lig: 1, gunler: [2, 5, 6] },
  { id: 'G', ad: 'Uzun oynayan (3 oturum × 30 dk bölüm, takımsız)', oturum: UC, takim: false, lig: 3, bolumSn: 30 * 60 },
  { id: 'B0', ad: 'Orta, kristal harcamaz', oturum: UC, takim: false, lig: 2, kristal: false },
  // karşılaştırma: ilk gün Başlangıç + Kamp Kurucu + Sezon Kartı (269,97 TL; SHOP içerikleri, Sezon Kartı kristali toplu sayıldı)
  { id: 'P', ad: 'Orta, ilk gün 3 paket alır (269,97 TL)', oturum: UC, takim: false, lig: 2, satin: ['odi.baslangic', 'odi.kamp', 'odi.pass'] },
]

// =====================================================================================================================
// 4) Bölüm verisi: bitirme oranı docs/12 §6 (48 oyuncu), süre/nota/yıldız insan modeli ölçümü (insan-olcum.json)
// =====================================================================================================================
function docs12Oranlari() {
  const md = readFileSync(resolve(root, 'docs/12-zorluk-egrisi.md'), 'utf8');
  const tablo = (a, b, col) => {
    const part = md.slice(md.indexOf(a), md.indexOf(b)); const out = {};
    for (const line of part.split('\n')) {
      const c = line.split('|').map((x) => x.trim());
      if (c.length > col && /^\d+$/.test(c[1] ?? '')) out[Number(c[1])] = Number(String(c[col]).replace('%', '')) / 100;
    }
    return out;
  };
  // ilk kez oynayan (1-12): | Bölüm | Hedef | Önce: bitirme | Önce: can | Sonra: bitirme |  ·  kitle (40): | Bölüm | Bölge | Rol | Hedef | Önce ×3 | Sonra: bitirme |
  return { ilk: tablo('<!-- ilk:basla -->', '<!-- ilk:bitir -->', 5), kitle: tablo('<!-- tablo:basla -->', '<!-- tablo:bitir -->', 8) };
}
if (!existsSync(OLCUM)) { console.error(`Ölçüm yok: önce  node tools/ekonomi/simule.mjs --olc`); process.exit(1); }
const OLC = JSON.parse(readFileSync(OLCUM, 'utf8'));
const D12 = docs12Oranlari();
const mean = (xs, d = 0) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : d);
const LV = {};
for (const b of OLC.bolumler) {
  const p = Math.max(1 / 48, b.n <= 12 ? D12.ilk[b.n] : D12.kitle[b.n]);
  const fin = b.runs.filter((r) => r.fin); const fail = b.runs.filter((r) => !r.fin);
  const tc = mean(fin.map((r) => r.t), mean(b.runs.map((r) => r.t))); const tf = mean(fail.map((r) => r.t), tc);
  const cc = mean(fin.map((r) => r.coins), mean(b.runs.map((r) => r.coins))); const cf = mean(fail.map((r) => r.coins), cc);
  const frac = (f) => (fin.length ? fin.filter(f).length / fin.length : 0);
  const att = 1 / p; const ek = V.denemeEkSn;
  LV[b.n] = {
    n: b.n, p, att, tc, tf, cc, cf, coinsTotal: b.coinsTotal, objective: b.objective, olcBitirme: fin.length / b.runs.length,
    sure: (att - 1) * (tf + ek) + (tc + ek), nota: (att - 1) * cf + cc,
    yildiz: fin.length ? mean(fin.map((r) => r.stars)) : 1, p2: frac((r) => r.stars >= 2), p3: frac((r) => r.stars === 3),
    pHasarsiz: frac((r) => r.dmg === 0), pPar: frac((r) => r.t < b.parTimeSec),
    sansli: b.coinsTotal > 0 ? F.LUCKY_NOTE.chance * Math.min(1, mean(b.runs.map((r) => r.coins)) / b.coinsTotal) : 0,
    biome: F.HUMAN_JOURNEY.levels[b.n - 1].biome,
  };
}
/** model 16 koşuda hiç 3 (2) yıldız görmediyse olasılık ölçülemez: bu bölümler raporda ayrı yazılır; simülasyon 1/20 varsayar */
const P3_TABAN = 1 / 20;
for (const d of Object.values(LV)) { d.p3olc = d.p3; d.p2olc = d.p2; d.p3 = Math.max(P3_TABAN, d.p3); d.p2 = Math.max(d.p3, d.p2, P3_TABAN); }
/** zayıf oyuncu: bitirme olasılığı karesi (canavar 20/40: %12; docs/12 "beceri 0,1 elle normalde %6, Rahat'ta %16"), yıldız olasılıkları yarı */
const LVW = {};
for (const [n, d] of Object.entries(LV)) {
  const p = d.objective === 'boss' ? 0.12 : Math.max(1 / 48, d.p * d.p); const att = 1 / p; const ek = V.denemeEkSn;
  LVW[n] = { ...d, p, att, sure: (att - 1) * (d.tf + ek) + (d.tc + ek), nota: (att - 1) * d.cf + d.cc, p3: d.p3 / 2, p2: d.p2 / 2, yildiz: Math.max(1, d.yildiz - 0.5) };
}
const TUM_BIYOM = [...new Set(F.HUMAN_JOURNEY.levels.map((l) => l.biome))];
const biyomBolum = (b) => F.HUMAN_JOURNEY.levels.filter((l) => l.biome === b).map((l) => l.number);
const biyomGizli = (b) => F.HUMAN_JOURNEY.levels.some((l) => l.biome === b && l.objective === 'secret');

// =====================================================================================================================
// 5) Simülasyon: bir profil, 14 gün. Zaman birimi dakika (gün 0 = başlangıç Pazartesi 00:00, İstanbul).
// =====================================================================================================================
const GUN = 1440;
/** simülasyonun ölçmediği başarım ölçütleri: meydan okuma (sosyal), art arda nota serisi (beceri) */
const OLCULMEZ = new Set(['shares', 'maxCombo']);
{ const h = opt('hikaye10', null); if (h) { const [m, k] = h.split(',').map(Number); const ch = F.KG_HIKAYE.find((x) => x.no === 10);
  F.KG_HIKAYE = F.KG_HIKAYE.map((x) => x !== ch ? x : { ...x, steps: x.steps.map((st) => st.olcut === 'bina:merkez' ? { ...st, need: m } : st.olcut === 'bina:revir' ? { ...st, need: k } : st) }); } }
/** kodda yalnız gün kaçırıp koruyucu harcayan oyuncunun ilerletebildiği ölçüt (en çok MAX_STREAK_SHIELDS koruyucu tutulur; dolu çantaya gelen jetona döner, sayılmaz) */
const KACIRAN = new Set([]); // 9b52b92'den önce: shieldsEarned (taşan koruyucu sayılmıyordu)
const B_IDS = F.BUILDINGS.map((b) => b.id);
const bDef = (id) => F.BUILDINGS.find((b) => b.id === id);
const opened = (f) => F.FEATURES.find((x) => x.id === f).at;            // apps/web/src/ftue/features.ts: bölüm geçilince açılır
const dayStr = (d) => { const t = new Date(`${V.baslangic}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);

/** H: öneri denemesi kancaları (yalnız simülasyonda; oyun kodu değişmez) — §6 */
function simule(P, H = {}) {
  const T = V.takim; const nOt = P.oturum.length;
  const LVx = P.zayif ? LVW : LV;
  const BOLUM_SN = P.bolumSn ?? V.oturumBolumSn; const OTURUM_SN = BOLUM_SN + 2 * 60;
  const oynarMi = (d) => !P.gunler || P.gunler.includes(d % 7);
  let gunNo = 0;
  const s = {
    lv: 1, spent: 0, replay: 0, cleared: 0,
    jeton: F.START_JETON, kristal: 0, boost: { m5: 0, m60: 0, s8: 0 },
    L: Object.fromEntries(B_IDS.map((id) => [id, id === 'merkez' ? 1 : 0])), q: null,
    depotAt: 0, xp: 0, kampSv: 1, decorInv: new Set(), decorPlaced: new Set(), placedN: 0,
    remedy: { since: 0, item: null, inv: 0 },
    team: false, teamAt: null, skills: new Set(),
    // meta (istemci) sayaçları
    m: { clears: 0, stars: 0, coins: 0, plays: 0, quests: 0, chests: 0, calendar: 0, maxStreak: 0, days: 0, highest: 1, xp: 0, threeStars: 0, noDamage: 0, underPar: 0, bosses: 0, skills: 0, shieldsEarned: 0,
      secrets: 0, lucky: 0, melody: 0, escort: 0, timed: 0, collectAll: 0, perfect: 0, comebacks: 0 },
    biomeStars: {}, ach: {}, shields: 0, cosmetics: new Set(), cards: new Set(), streak: 0,
    // kamp görevleri sayaçları
    k: { 'depo-topla': 0, malzeme: 0, 'malzeme-kullan': 0, insaat: 0, yardim: 0, vaka: 0, ton: 0, timpano: 0, konsult: 0, 'dekor-yerlestir': 0, ziyaret: 0, gunluk: 0, 'vaka-3yildiz': 0, 'vaka-tekrar': 0 },
    hikaye: 0, yaTaban: {}, kgAch: {}, vakaQ: [], vakaBook: new Map(), vakaGun: null, hafta: {}, takimKlinikHafta: {},
    // bitirme ölçümü ve 1.3.0
    best: {}, clearsN: {}, cur: null, rekorAcc: 0, rekorBugun: 0, ligKademe: 0, lig: { hafta: -1, puan: 0, verilen: 0, tam: {} },
    libAt: null, kristalHarcanan: 0, kristalGelir: 0, boostKul: { m5: 0, m60: 0, s8: 0 }, ustaToplam: { m5: 0, m60: 0 }, ozelNoDmg: {},
    bitis: {}, hikayeGun: [], insaatGun: 0, bosInsaatci: { jetonYok: 0, oyuncuYok: 0, dolu: 0 },
  };
  const gunler = []; let G; // o günün satırı
  const yeniGun = (d) => {
    G = { gun: d + 1, gelir: { bolum: 0, yerel: 0, depo: 0, kamp: 0, takim: 0 }, kristal: 0, harcama: { bina: 0, yetenek: 0 }, insaat: [], denemeler: 0,
      yeniBolum: 0, vaka: 0, hikaye: [], acilan: [], saat: { dolu: 0, jetonYok: 0, cevrimdisi: 0 }, yerelKirpilan: 0, oturumDuvar: 0, oturumKamp: 0 };
    gunler.push(G);
  };
  const kampAcik = () => s.cleared >= opened('camp');
  const ac = (f) => s.cleared >= (f in F.KG_ACILIS ? F.KG_ACILIS[f] : opened(f));

  // ---------------------------------------------------------------- yerel ödüller (istemci → wallet.local, günlük sınır LOCAL_JETON_DAILY_MAX)
  let yerelBugun = 0;
  const YEREL = H.yerelSinir ?? F.LOCAL_JETON_DAILY_MAX;
  /** inşaat sırası (Ö3, MK-011; camp.ts `camp.queue`): bugünkü kural; `H.sira: false` eski kuralı (tek inşaat, sıra yok) kurar */
  const SIRA = H.sira ?? true;
  const yerel = (j) => { const c = Math.min(j, YEREL - yerelBugun); yerelBugun += c; s.jeton += c; G.gelir.yerel += c; G.yerelKirpilan += j - c; };
  /** meta ödülü (applyGrant + resolveReward kuralı): kopya kozmetik/kart ve taşan koruyucu jetona döner */
  const metaOdul = (items) => {
    let j = 0;
    for (const it of items) {
      if (it.kind === 'jeton') j += it.amount;
      else if (it.kind === 'xp') s.m.xp += it.amount;
      else if (it.kind === 'kozmetik') { if (s.cosmetics.has(it.ref)) j += F.DUPLICATE_VALUE.kozmetik; else s.cosmetics.add(it.ref); }
      else if (it.kind === 'kart') { if (s.cards.has(it.ref)) j += F.DUPLICATE_VALUE.kart; else s.cards.add(it.ref); }
      else if (it.kind === 'koruyucu') { const take = Math.min(it.amount, F.MAX_STREAK_SHIELDS - s.shields); s.shields += take; s.m.shieldsEarned += it.amount; /* 9b52b92: taşan da sayılır */ j += (it.amount - take) * F.DUPLICATE_VALUE.koruyucu; }
    }
    if (j) yerel(j);
  };
  const kozmetikler = () => F.COSMETICS.filter((c) => {
    const u = c.unlock;
    switch (u.by) {
      case 'default': return true;
      case 'level': return F.levelFromXp(s.m.xp) >= u.level;
      case 'achievement': return (s.ach[u.id] ?? 0) >= u.tier;
      case 'calendar': return s.m.calendar >= u.day;
      case 'treasure': return s.cleared >= u.level;
      case 'album': return (s.cards.size / F.CARDS.length) * 100 >= u.pct;
      case 'camp': return s.L[u.building] >= u.level;
      case 'kamp': return s.kampSv >= u.level;
      case 'shop': return (P.satin ?? []).includes(u.product);
      default: return false;
    }
  }).map((c) => c.id);
  const metaBasarim = () => {
    const met = { ...s.m, cards: s.cards.size, cosmetics: kozmetikler().length, playerLevel: F.levelFromXp(s.m.xp), skills: s.skills.size,
      biomesDone: TUM_BIYOM.filter((b) => biyomBolum(b).every((x) => (s.best[x] ?? 0) > 0)).length,
      mechanics: new Set(F.HUMAN_JOURNEY.levels.filter((l) => (s.best[l.number] ?? 0) > 0).map((l) => l.mechanic)).size };
    for (const [b, v] of Object.entries(s.biomeStars)) met[`biomeStars:${b}`] = v;
    for (const a of F.ACHIEVEMENTS) {
      const v = met[a.metric]; if (v == null) continue; // ölçülmeyen ölçüt (ör. gizli koklea, kombo): alt sınır
      let t = 0; a.tiers.forEach((need, i) => { if (v >= need) t = i + 1; });
      for (let k = (s.ach[a.id] ?? 0) + 1; k <= t; k++) metaOdul(F.TIER_REWARD[k]);
      s.ach[a.id] = Math.max(s.ach[a.id] ?? 0, t);
    }
  };

  // ---------------------------------------------------------------- Kamp XP ve seviye (camp-xp.ts grantCampXp)
  const xpKaynak = {};
  const kampXp = (base, k = 'diger') => {
    const gain = Math.round(Math.floor(base) * (1 + F.kabinXpPct(s.L.kabin) / 100)); if (s.kampSv < F.CAMP_LEVEL_MAX) xpKaynak[k] = (xpKaynak[k] ?? 0) + gain; s.xp += gain;
    const lv = F.campXpState(s.xp).level;
    for (let l = s.kampSv + 1; l <= lv; l++) {
      for (const r of F.campLevelRewards(l)) {
        if (r.kind === 'sus') s.decorInv.add(r.id);
        if (r.kind === 'arazi') G.acilan.push(`Kamp Sv ${l}: ${F.DISTRICTS.find((x) => x.id === r.district).name}`);
      }
      if (!F.campLevelRewards(l).some((r) => r.kind === 'arazi')) G.acilan.push(`Kamp Sv ${l}`);
    }
    s.kampSv = lv;
  };
  // kamp görevi ödülü (camp-quests.ts grantKampOdul)
  const kgOdul = (o) => {
    if (o.jeton) { s.jeton += o.jeton; G.gelir.kamp += o.jeton; }
    if (o.kristal) { s.kristal += o.kristal; G.kristal += o.kristal; s.kristalGelir += o.kristal; }
    if (o.kampXp) kampXp(o.kampXp, 'gorev');
    if (o.m5) s.boost.m5 += o.m5; if (o.m60) s.boost.m60 += o.m60;
    if (o.dekor) s.decorInv.add(o.dekor);
    if (o.malzeme) s.remedy.inv += o.malzemeN ?? 1;
  };
  const takimOdul = (items, n = 1) => { for (const it of items) { if (it.kind === 'jeton') { s.jeton += it.amount * n; G.gelir.takim += it.amount * n; } if (it.kind === 'kristal') { s.kristal += it.amount * n; G.kristal += it.amount * n; s.kristalGelir += it.amount * n; } } };

  // ---------------------------------------------------------------- inşaat
  const adaylar = () => F.BUILDINGS.filter((b) => {
    if (b.id === s.q?.id || b.id === s.qNext?.id) return false; // süren ve sıradaki bina (camp.ts: aynı anda tek inşaat + tek sıra yeri)
    const to = s.L[b.id] + 1; if (to > b.maxLevel) return false;
    if (b.campLevel && !F.buildingOpen(b.id, s.kampSv)) return false;
    // Merkez sınırı: sıraya alırken süren Merkez inşaatı bittikten sonraki seviyeye göre (camp.ts queueTarget)
    const merkez = SIRA && s.q?.id === 'merkez' ? s.q.to : s.L.merkez;
    return b.id === 'merkez' || to <= merkez;
  }).map((b) => ({ id: b.id, to: s.L[b.id] + 1, ...F.buildCost(b.id, s.L[b.id] + 1) }));
  /**
   * inşaat sırası: önce hikâyenin şu anki bölümünün bina adımı (gerekirse Merkez), sonra ucuzdan pahalıya. Oyuncu bu sıradaki
   * İLK KARŞILANABİLİR inşaatı başlatır (hikâye adımı için biriktirmez). siradaki() = en ucuz aday (duvar ve taşkın ölçüsü).
   */
  const sira = () => {
    const c = adaylar().sort((a, b) => a.jeton - b.jeton || B_IDS.indexOf(a.id) - B_IDS.indexOf(b.id));
    const ch = F.KG_HIKAYE[s.hikaye]; const once = [];
    if (ch && ac('gorev')) for (const st of ch.steps) {
      if (!st.olcut.startsWith('bina:') || s.L[st.olcut.slice(5)] >= st.need) continue;
      const id = st.olcut.slice(5); const hit = c.find((x) => x.id === id) ?? c.find((x) => x.id === 'merkez');
      if (hit && !once.includes(hit)) once.push(hit);
    }
    return [...once, ...c.filter((x) => !once.includes(x))];
  };
  const siradaki = () => adaylar().sort((a, b) => a.jeton - b.jeton || B_IDS.indexOf(a.id) - B_IDS.indexOf(b.id))[0] ?? null;
  const bitir = (t) => {
    while (s.q && s.q.ends <= t) {
      const { id, to, ends } = s.q; s.L[id] = to; s.q = null;
      if (id === 'depo' && to === 1) s.depotAt = ends;
      if (id === 'tedavi' && to === 1) s.remedy.since = ends;
      if (id === 'kutuphane' && to === 1) s.libAt = ends;
      kampXp(F.CAMP_XP.build(id, to), 'insaat');
      // sıradaki inşaat öncekinin bittiği anda kendiliğinden başlar (camp.ts startQueued); "inşaat başlat" görevi başlayınca sayılır
      if (s.qNext) { s.q = { id: s.qNext.id, to: s.qNext.to, ends: ends + s.qNext.sec / 60 }; s.qNext = null; s.k.insaat++; }
    }
  };
  const hizlandir = (t) => {
    if (!s.q) return;
    for (const k of ['s8', 'm60', 'm5']) while (s.boost[k] > 0 && s.q && (s.q.ends - t) * 60 >= F.SPEEDUP_SEC[k]) { s.boost[k]--; s.boostKul[k]++; s.q.ends -= F.SPEEDUP_SEC[k] / 60; bitir(t); }
    // kristal: kalan süreye yetiyorsa süren inşaatı bitir (1 kristal / dk); sıradaki inşaat başlarsa onu da dener
    for (let g = 0; g < 20 && P.kristal !== false && s.q; g++) {
      const rem = Math.max(0, (s.q.ends - t) * 60); const c = F.crystalsToFinish(rem);
      if (rem <= 0 || s.kristal < c) break;
      s.kristal -= c; s.kristalHarcanan += c; s.q.ends = t; bitir(t);
    }
  };
  /** süre: takım teknolojisi; takım yardımı yalnız süren inşaata (sıradaki, oyuncu yokken başladığı için yardım istenmemiş sayılır) */
  const sureOf = (c, yardim = true) => {
    let sec = Math.max(1, Math.round(c.seconds * (1 - ((s.team ? T.tekno * 2 : 0) + [0, 5, 10, 15][s.ligKademe]) / 100)));
    if (s.team && yardim) for (let i = 0; i < Math.min(T.aldigiYardim, F.SOCIAL_LIMITS.helpMax); i++) sec -= Math.min(sec, F.helpReductionSec(sec));
    return sec;
  };
  const insaEt = (t) => {
    bitir(t);
    if (s.q) {
      hizlandir(t);
      if (SIRA && s.q && !s.qNext) { // bir inşaat sıraya alınır (parası şimdi ödenir; hızlandırıcı ve yardım yalnız süren inşaata)
        const c = sira().find((x) => x.id !== s.q.id && x.jeton <= s.jeton);
        if (c) { s.jeton -= c.jeton; G.harcama.bina += c.jeton; s.qNext = { id: c.id, to: c.to, sec: sureOf(c, false) }; G.insaat.push(`${bDef(c.id).short ?? c.id} ${c.to}`); }
      }
      return;
    }
    const liste = sira(); if (!liste.length) return;
    const c = liste.find((x) => x.jeton <= s.jeton);
    if (!c) { G.duvarAn = true; return; }
    s.jeton -= c.jeton; G.harcama.bina += c.jeton; s.k.insaat++;
    s.q = { id: c.id, to: c.to, ends: t + sureOf(c) / 60 };
    G.insaat.push(`${bDef(c.id).short ?? c.id} ${c.to}`);
    bitir(t); hizlandir(t);
    if (SIRA) insaEt(t);
  };
  const yetenekAl = () => {
    if (!ac('skills')) return;
    for (;;) {
      const nx = siradaki(); const yedek = nx?.jeton ?? 0;
      const sk = F.SKILL_TREE.filter((n) => !s.skills.has(n.id) && (!n.requires || s.skills.has(n.requires))).sort((a, b) => a.cost - b.cost)[0];
      // ucuz yetenek (sıradaki binanın %10'u ya da altı) bina parasını beklemeden alınır; pahalısı bina parası kalırsa
      if (!sk || s.jeton < sk.cost || (s.jeton - sk.cost < yedek && sk.cost > 0.1 * yedek)) return;
      s.jeton -= sk.cost; G.harcama.yetenek += sk.cost; s.skills.add(sk.id); s.m.skills++;
    }
  };

  // ---------------------------------------------------------------- bölüm oynama (beklenen değer yürüyüşü)
  let gunSayac = null;
  /** k. bitirişte en iyi yıldız (deterministik beklenen değer: 3★ ceil(1/p3). bitirişte, 2★ ceil(1/p2). bitirişte) */
  const yildizOf = (d, k) => (k >= Math.ceil(1 / d.p3) ? 3 : k >= Math.ceil(1 / d.p2) ? 2 : 1);
  const kart = (b, slot) => { const c = F.CARDS.find((x) => x.biome === b && x.slot === slot); if (c && !s.cards.has(c.id)) s.cards.add(c.id); };
  const ligEkle = (pts) => {
    s.lig.puan += pts;
    while (s.lig.verilen < F.USTA.esikler.length && s.lig.puan >= F.USTA.esikler[s.lig.verilen].need) {
      const e = F.USTA.esikler[s.lig.verilen++]; s.boost.m5 += e.m5; s.boost.m60 += e.m60; s.ustaToplam.m5 += e.m5; s.ustaToplam.m60 += e.m60;
    }
  };
  /** tekrar hedefi: 3 yıldızı olmayan ilk bölüm; hepsi 3 yıldızsa sırayla (jeton için) */
  const tekrarHedef = () => { for (let n = 1; n <= 40; n++) if ((s.best[n] ?? 0) < 3) return n; return null; };
  const bolumOyna = (butce) => {
    const mul = 1 + (Math.min(F.CAMP_POWER_LEVEL, s.L.laboratuvar) * F.LAB_PCT_PER_LEVEL + Math.min(F.CAMP_POWER_LEVEL, s.L.kule ?? 0) * F.KULE_PCT_PER_LEVEL + (s.team ? T.tekno * 3 : 0)) / 100; // progress.ts (Kule: karar 29)
    while (butce > 1e-9) {
      const tekrar = s.lv > 40;
      if (s.cur == null) { const h = tekrar ? tekrarHedef() : s.lv; s.cur = h ?? (s.replay % 40) + 1; s.curDongu = tekrar && h == null; }
      const n = s.cur; const d = LVx[n];
      const kalan = d.sure - s.spent; const dt = Math.min(butce, kalan); const oran = dt / d.sure;
      const nota = d.nota * oran; const den = d.att * oran;
      s.jeton += Math.min(nota, F.MAX_COINS * den) * mul; G.gelir.bolum += Math.min(nota, F.MAX_COINS * den) * mul;
      s.m.coins += nota; s.m.plays += den; G.denemeler += den; gunSayac.plays += den; gunSayac.coins += nota;
      s.m.xp += ((d.att - 1) * 5) * oran;                                   // xpForRun: bitiremeyen 5
      if (ac('league')) ligEkle((d.att - 1) * oran * F.LEAGUE_REPLAY_POINTS); // bitiremeyen koşu 1 lig puanı
      const sansli = d.sansli * den; if (sansli) { s.m.lucky += sansli; metaOdul(F.LUCKY_NOTE.reward.map((r) => ({ ...r, amount: r.amount * sansli }))); }
      butce -= dt; s.spent += dt;
      if (s.spent >= d.sure - 1e-9) {
        s.spent = 0; s.cur = null; s.m.clears++; gunSayac.clears++;
        const k = (s.clearsN[n] = (s.clearsN[n] ?? 0) + 1); const ilk = k === 1;
        const y = yildizOf(d, k); if (y > (s.best[n] ?? 0)) s.best[n] = y;
        s.m.xp += F.xpForRun({ completed: true, stars: y, secretFound: false });
        gunSayac.clears2 += d.p2; gunSayac.threeStar += d.p3; gunSayac.noDamage += d.pHasarsiz; gunSayac.underPar += d.pPar;
        s.m.noDamage += d.pHasarsiz; s.m.underPar += d.pPar; s.m.perfect += d.p3 * d.pHasarsiz;
        const ob = { melody: 'melody', escort: 'escort', timed: 'timed', 'collect-all': 'collectAll' }[d.objective]; if (ob) s.m[ob]++;
        if (ilk && d.objective === 'boss') s.m.bosses++;
        if (ilk && d.objective === 'secret') s.m.secrets++;
        if (d.att > 1.5) s.m.comebacks += 1;
        // yıldız toplamları ve kartlar (meta/unlocks.ts: ilk, yıldız, özel, usta; sandık ayrı)
        s.m.stars = Object.values(s.best).reduce((a, b) => a + b, 0); s.m.threeStars = Object.values(s.best).filter((x) => x === 3).length;
        s.biomeStars[d.biome] = biyomBolum(d.biome).reduce((a, x) => a + (s.best[x] ?? 0), 0);
        kart(d.biome, 'ilk'); if (s.best[n] === 3) kart(d.biome, 'yildiz');
        s.ozelNoDmg[d.biome] = (s.ozelNoDmg[d.biome] ?? 0) + d.pHasarsiz;
        if (biyomGizli(d.biome) ? d.objective === 'secret' : s.ozelNoDmg[d.biome] >= 1) kart(d.biome, 'ozel');
        if (biyomBolum(d.biome).every((x) => (s.best[x] ?? 0) > 0)) kart(d.biome, 'usta');
        // lig puanı (bölüm başına haftada 2 tam koşu, sonra 1) ve Usta Sandığı
        if (ac('league')) { const tam = s.lig.tam[n] ?? 0; if (tam < F.LEAGUE_FULL_RUNS_PER_LEVEL) { s.lig.tam[n] = tam + 1; ligEkle(5 + 5 * d.yildiz); } else ligEkle(F.LEAGUE_REPLAY_POINTS); }
        // rekor Kamp XP'si: k. bitirişin rekor olma olasılığı 1/k (ilk bitiriş sayılmaz), günde en çok USTA.rekorGunluk
        if (!ilk && kampAcik()) { s.rekorAcc = Math.min(1.5, s.rekorAcc + 1 / k); while (s.rekorAcc >= 1 && s.rekorBugun < F.USTA.rekorGunluk) { s.rekorAcc -= 1; s.rekorBugun++; kampXp(F.USTA.rekorXp, 'rekor'); } }
        if (tekrar) { if (s.curDongu) s.replay++; gunSayac.replay++; continue; }
        const tr = F.TREASURES.find((x) => x.level === n); if (tr) metaOdul(tr.reward);
        s.lv++; s.cleared = s.lv - 1; s.m.highest = Math.min(40, s.lv); G.yeniBolum++;
        for (const f of F.FEATURES) if (f.at === s.cleared && ['camp', 'team', 'gorev', 'kampoyun', 'vaka', 'skills', 'today'].includes(f.id)) G.acilan.push(`${f.name} (bölüm ${f.at})`);
      }
    }
  };

  // ---------------------------------------------------------------- günlük görevler, sandık, takvim (istemci; @odi/meta)
  let gorevler = []; let sandik = false;
  const gorevKontrol = () => {
    if (!ac('today')) return;
    for (const g of gorevler) {
      if (g.claimed) continue;
      const v = { plays: gunSayac.plays, clears: gunSayac.clears, clears2: gunSayac.clears2, threeStar: gunSayac.threeStar, coins: gunSayac.coins, noDamage: gunSayac.noDamage, underPar: gunSayac.underPar, replay: gunSayac.replay, combo10: 0, share: 0 }[g.def.metric];
      if (v >= g.def.target) { g.claimed = true; s.m.quests++; metaOdul(g.def.reward); }
    }
    if (!sandik && gorevler.every((g) => g.claimed)) {
      sandik = true; s.m.chests++;
      // sandık kartı: ulaşılan biyomlardan sıradaki eksik "sandık" kartı (meta/unlocks.ts nextChestCard), yoksa 30 jeton
      const ulasilan = new Set(F.HUMAN_JOURNEY.levels.filter((l) => l.number <= s.m.highest).map((l) => l.biome));
      const kart = F.CARDS.find((c) => c.slot === 'sandik' && ulasilan.has(c.biome) && !s.cards.has(c.id));
      metaOdul([...F.DAILY_CHEST_BASE, kart ? { kind: 'kart', amount: 1, ref: kart.id } : { kind: 'jeton', amount: 30 }]);
    }
  };
  let takvimAlindi = false;
  const takvim = () => {
    if (!ac('today') || takvimAlindi) return;
    takvimAlindi = true; s.m.calendar++;
    metaOdul(F.CALENDAR[(Math.max(1, s.streak) - 1) % 7].reward);
  };

  // ---------------------------------------------------------------- kamp işleri (oturum başı)
  const bolgeler = () => new Set(F.HUMAN_JOURNEY.levels.slice(0, Math.min(40, s.cleared + 1)).map((l) => l.biome));
  const anitlar = new Set();
  let oyunBugun = { ton: 0, timpano: 0 }; let konsultOyBugun = 0; let yardimBugun = 0;
  const kampIsleri = (t, d) => {
    bitir(t);
    for (const r of bolgeler()) if (!anitlar.has(r)) { anitlar.add(r); kampXp(F.CAMP_XP.monument, 'anit'); const md = F.MONUMENT_DECOR[r]; if (md) s.decorInv.add(md.id); }
    // depo (camp.ts camp.collect)
    if (s.L.depo > 0) {
      const rate = s.L.depo * F.DEPOT_PER_LEVEL_HOUR; const capMin = (H.depoSaat ? H.depoSaat(s.L.denge) : F.depotCapHours(s.L.denge)) * 60; const el = Math.max(0, t - s.depotAt);
      const c = Math.floor((Math.min(el, capMin) / 60) * rate);
      s.depotAt = el >= capMin ? t : s.depotAt + Math.round((c / rate) * 60);
      if (c > 0) { s.jeton += c; G.gelir.depo += c; s.k['depo-topla']++; kampXp(Math.min(F.CAMP_XP.depotMax, Math.floor(c / F.CAMP_XP.depotPer)), 'depo'); }
    }
    // Odyoloji Kütüphanesi okuma köşesi (camp-xp.ts): saatte Sv × 2 Kamp XP, 12 saatte dolar; toplayınca sayaç baştan
    if (s.L.kutuphane > 0 && s.libAt != null) {
      const st = F.libStored(s.L.kutuphane, s.libAt * 60_000 || 1, t * 60_000).stored;
      if (st > 0) { kampXp(st, 'kutuphane'); s.libAt = t; }
    }
    // Tedavi Odası (camp.ts collectRemedies): kulak tıkacı hazırlanır, raf toplanır, bir adet bölümde kullanılır
    if (s.L.tedavi > 0) {
      const def = F.remedyById('kulak-tikaci');
      if (!s.remedy.item) { s.remedy.item = def.id; s.remedy.since = t * 60_000; }
      else {
        const sh = F.remedyShelf(def, s.L.tedavi, s.remedy.since, t * 60_000, F.taramaFactor(s.L.tarama));
        const take = Math.max(0, Math.min(sh.ready, F.remedyInvCap(s.kampSv) - s.remedy.inv)); const left = sh.ready - take;
        if (sh.ready > 0) { s.remedy.inv += take; s.remedy.since = sh.nextSince - left * sh.periodMs; }
        if (take > 0) { s.k.malzeme += take; kampXp(take * F.CAMP_XP.remedy, 'malzeme'); }
      }
      const kullan = Math.min(V.malzemeKullanOturum, s.remedy.inv); s.remedy.inv -= kullan; s.k['malzeme-kullan'] += kullan;
    }
    // Hasta Vakaları (camp-quests-vaka.ts vakaTopUp + answer)
    if (ac('vaka') && s.L.revir >= 1) {
      if (s.vakaGun !== d) {
        s.vakaGun = d; const tier = H.vakaKademe ? H.vakaKademe(s.L.revir) : F.vakaKademesi(s.L.revir);
        const room = Math.max(0, Math.min(F.KG_KURAL.vakaGunluk, F.KG_KURAL.vakaSalon - s.vakaQ.length));
        s.vakaQ.push(...F.VAKALAR.filter((v) => v.kademe <= tier && !s.vakaQ.includes(v.id) && !s.vakaBook.has(v.id)).slice(0, room).map((v) => v.id));
      }
      if (s.team && s.vakaQ.length && (s.konsultSorGun ?? -1) !== d) { s.konsultSorGun = d; s.k.konsult++; kgOdul(F.KG_ODUL.konsultSoran); }
      for (const id of s.vakaQ.splice(0)) {
        const y = V.vakaYildizSira[s.vakaBook.size % V.vakaYildizSira.length]; s.vakaBook.set(id, y); s.k.vaka++; G.vaka++; if (y === 3) s.k['vaka-3yildiz']++;
        kgOdul({ jeton: F.KG_ODUL.vakaTaban.jeton + F.KG_ODUL.vakaYildiz.jeton * y, kampXp: F.KG_ODUL.vakaTaban.kampXp + F.KG_ODUL.vakaYildiz.kampXp * y, ...(y >= 2 ? { malzeme: 'x', malzemeN: 1 } : {}) });
        s.takimKlinikHafta[Math.floor(d / 7)] = true;
      }
      // hikâyenin "ya da" adımı Vaka Defteri'nden bir vakayı yeniden çözmeyi istiyorsa bir vaka yeniden çözülür (yeni yıldız yok sayılır)
      if (s.vakaBook.size && yaGerekli('vaka-tekrar')) { s.k['vaka-tekrar']++; s.k.vaka++; }
      // Vaka Defteri tekrarı (sınırsız): oturum başına 3 yıldızı olmayan bir vaka yeniden çözülür ve 3 yıldıza çıkar (yeni yıldızlar ödüllenir)
      for (const [id, y] of s.vakaBook) if (y < 3) {
        s.vakaBook.set(id, 3); s.k['vaka-tekrar']++; s.k.vaka++; s.k['vaka-3yildiz']++;
        kgOdul({ jeton: F.KG_ODUL.vakaYildiz.jeton * (3 - y), kampXp: F.KG_ODUL.vakaYildiz.kampXp * (3 - y) }); break;
      }
    }
    // kamp oyunları (camp-quests-oyun.ts; günde 5 ödüllü tur)
    if (ac('oyun')) for (const [g, b] of [['ton', 'laboratuvar'], ['timpano', 'kule']]) {
      if (s.L[b] < 1) continue;
      for (let i = 0; i < V.oyunTurOturum; i++) { s.k[g]++; if (oyunBugun[g] < F.KG_KURAL.oyunOdulluTur) { oyunBugun[g]++; kgOdul(F.KG_ODUL.oyunTur); } }
    }
    // takım: yardım, konsültasyon oyu, alkış/ziyaret
    if (s.team) {
      for (let i = 0; i < T.yardimOturum; i++) { s.k.yardim++; yardimBugun++; if (yardimBugun <= F.CAMP_HELP_REWARD_DAILY) { s.jeton += F.CAMP_HELP_REWARD; G.gelir.takim += F.CAMP_HELP_REWARD; } }
      if (ac('vaka')) for (let i = 0; i < T.konsultOyOturum; i++) { s.k.konsult++; if (konsultOyBugun < F.KG_KURAL.konsultOyOdullu) { konsultOyBugun++; kgOdul(F.KG_ODUL.konsultOy); } }
    }
    // süsleme (camp.decor.place): her yeni süs türü yer varsa yerleştirilir, ilk yerleştirme 5 Kamp XP
    const cap = F.decorSlots(s.kampSv, s.L.park);
    for (const id of s.decorInv) if (!s.decorPlaced.has(id) && s.placedN < cap) { s.decorPlaced.add(id); s.placedN++; s.k['dekor-yerlestir']++; kampXp(F.CAMP_XP.decorFirst, 'sus'); }
  };
  // hikâye, başarı basamakları, haftalık hedef (camp-quests.ts)
  const olcut = (o) => {
    if (o.startsWith('bina:')) return s.L[o.slice(5)];
    switch (o) {
      case 'bina-toplam': return sum(s.L);
      case 'defter': return s.vakaBook.size;
      case 'defter-yildiz': return [...s.vakaBook.values()].reduce((a, b) => a + b, 0);
      case 'patoloji': return new Set(F.VAKALAR.filter((v) => s.vakaBook.has(v.id) && F.PATHOLOGY_IDS.includes(v.kat)).map((v) => v.kat)).size;
      case 'bolge': return bolgeler().size;
      case 'takim': return s.team ? 1 : 0;
      case 'hikaye': return s.hikaye;
      case 'kamp-sv': return s.kampSv;
      case 'dekor': return s.placedN;
      case 'oyun': return s.k.ton + s.k.timpano;
      default: return s.k[o] ?? 0;
    }
  };
  /**
   * hikâyenin "ya da" adımı (takımsız eşdeğeri; camp-quests.ts storyAlt): bölüm açılınca sayacın değeri taban olur, adım bundan
   * sonra yapılanı sayar. H.eskiHikaye: Ö2 öncesi kural ("ya da" yok; takımsız oyuncu 6. bölümde durur).
   */
  const yaIlerleme = (ch, y) => {
    const t = (s.yaTaban[ch.no] ??= {}); t[y.olcut] ??= olcut(y.olcut);
    return olcut(y.olcut) - t[y.olcut];
  };
  const yaTamam = (ch, st) => !H.eskiHikaye && !!st.ya && yaIlerleme(ch, st.ya) >= st.ya.need;
  /** şu anki hikâye bölümünde ana yolu ve "ya da"sı bitmemiş, ölçütü o olan "ya da" adımı var mı (oyuncu ona yönelir) */
  const yaGerekli = (o) => {
    if (H.eskiHikaye || !ac('gorev')) return false; const ch = F.KG_HIKAYE[s.hikaye];
    return !!ch?.steps.some((st) => st.ya?.olcut === o && olcut(st.olcut) < st.need && !yaTamam(ch, st));
  };
  const sartTamam = (sart) => !sart || ((!sart.ozellik || ac(sart.ozellik)) && (!sart.bina || s.L[sart.bina[0]] >= sart.bina[1]) && (!sart.takim || s.team));
  const gorevSistemi = () => {
    if (!ac('gorev')) return;
    for (;;) { // hikâye sırayla (camp-quests.ts story: ilk alınmamış bölüm)
      const ch = F.KG_HIKAYE[s.hikaye];
      if (ch) for (const st of ch.steps) if (st.ya) yaIlerleme(ch, st.ya); // taban bölüm açılınca bir kez (sunucu: ilk durum okuması)
      if (!ch || !ch.steps.every((st) => olcut(st.olcut) >= st.need || yaTamam(ch, st))) break;
      s.hikaye++; G.hikaye.push(ch.no); s.hikayeGun.push(gunNo + 1); kgOdul(ch.reward);
    }
    for (const a of F.KG_BASARI) {
      if (!sartTamam(a.sart)) continue;
      const v = olcut(a.olcut); let t = s.kgAch[a.id] ?? 0;
      while (t < a.tiers.length && v >= a.tiers[t].need) { kgOdul(a.tiers[t].reward); t++; }
      s.kgAch[a.id] = t;
    }
  };
  const haftalik = (d) => {
    const w = Math.floor(d / 7); const h = F.KG_HAFTA.find((x) => x.id === V.haftaHedefi);
    const prog = s.hafta[`p${w}`] ?? 0; let t = s.hafta[`t${w}`] ?? 0;
    while (t < 3 && prog >= h.tiers[t]) { kgOdul(F.KG_HAFTA_ODUL[t]); t++; }
    s.hafta[`t${w}`] = t;
  };

  // ---------------------------------------------------------------- takım ödülleri (gün içinde ve hafta takvimine göre)
  const takimGunluk = (d, son) => {
    if (!s.team) return;
    const wd = d % 7; // 0 Pzt … 6 Paz
    const katildiOnce = (gunOnce) => s.teamAt != null && s.teamAt <= d - gunOnce;
    if (son) {
      takimOdul(F.QUEST_REWARD, T.gunlukGorev);                                                     // günlük takım görevleri (tüm üyelere)
      if (ac('events')) { takimOdul(F.RALLY_MONSTERS[0].reward, Math.min(T.ralli[nOt] ?? 0, F.RALLY_RULES.rewardsPerPlayerDay)); // ralli
        const q = T.quiz[nOt] ?? 0; if (q) { s.jeton += q * F.QUIZ_REWARDS.perCorrect * T.quizDogru; G.gelir.takim += q * F.QUIZ_REWARDS.perCorrect * T.quizDogru; } }
      if (ac('soru')) { const j = F.COMM_RULES.dqCorrectJeton * T.dqDogruOran; s.jeton += j; G.gelir.takim += j; }      // Günün Sorusu
      if (ac('friends')) { const j = T.arkadas * (F.FRIEND_LIMITS.giftJeton + F.FRIEND_LIMITS.giftThanksJeton); s.jeton += j; G.gelir.takim += j; } // arkadaş hediyesi
      { const j = T.bolumYardimGun * F.HELP_GIVE_JETON; s.jeton += j; G.gelir.takim += j; }       // bölüm yardımı (kalkan ver)
      if (kampAcik()) { s.k.ziyaret += 1; kampXp(T.alkisVer * F.CAMP_XP.cheerGive + T.alkisAl * F.CAMP_XP.cheerGot, 'ziyaret'); }
      // haftalık: Ses Avı dönem sonları (Per 00:00, Pzt 00:00) → o gün; düello (Çar 00:00, Cmt 00:00); baskın Cmt; hedefler Paz; bayrak Pzt
      return;
    }
    if ((wd === 3 || wd === 0) && katildiOnce(1)) { for (let k = 0; k < T.avKademe; k++) takimOdul(F.huntTierReward(k)); }
    if ((wd === 2 || wd === 5) && katildiOnce(1)) takimOdul(F.DUEL_REWARDS[T.duello[wd === 2 ? 0 : 1] === 'kazandi' ? 'win' : 'lose']);
    if (wd === 5 && T.baskinYenildi && katildiOnce(1)) takimOdul(F.RAID_GIFT);
    if (wd === 6 && katildiOnce(1)) for (const g of F.TEAM_GOALS) for (let k = 0; k < T.hedefKademe[g.metric]; k++) takimOdul(g.tiers[k].reward);
    if (wd === 0 && T.bayrakBitti && katildiOnce(1) && ac('events')) takimOdul(F.RELAY_REWARDS.finish);
    if (wd === 6 && s.takimKlinikHafta[Math.floor(d / 7)] && ac('vaka')) kgOdul(F.KG_ODUL.takim);   // takım kliniği (haftalık 12 vaka)
  };

  // ---------------------------------------------------------------- ana döngü
  let prevEnd = null; // { t, busyUntil, jeton, enUcuz }
  const zamanYaz = (t0, t1, st) => { // [t0,t1) aralığını günlere böl
    let a = t0;
    while (a < t1 - 1e-9) {
      const d = Math.floor(a / GUN); const b = Math.min(t1, (d + 1) * GUN); const row = gunler[d]; if (!row) break;
      const busy = st.busyUntil != null ? Math.max(0, Math.min(b, st.busyUntil) - a) : 0; const rest = (b - a) - busy;
      row.saat.dolu += busy / 60; if (st.yeter) row.saat.cevrimdisi += rest / 60; else row.saat.jetonYok += rest / 60;
      a = b;
    }
  };
  for (const id of P.satin ?? []) for (const c of F.SHOP.find((x) => x.id === id).contents) {
    if (c.kind === 'jeton') s.jeton += c.amount; else if (c.kind === 'kristal') s.kristal += c.amount; else if (c.kind === 'pass') s.kristal += c.amount * F.PASS_DAILY_KRISTAL;
    else if (c.kind in s.boost) s.boost[c.kind] += c.amount;
  }
  const BINA_TOPLAM = F.BUILDINGS.reduce((a, b) => a + b.maxLevel, 0);
  const takimsizOlmaz = new Set(F.KG_BASARI.filter((a) => a.sart?.takim).map((a) => a.id));
  const sinirli = (a) => !s.team && takimsizOlmaz.has(a.id);
  const OLCUTLER = {
    bolum40: () => s.cleared >= 40,
    binalar: () => sum(s.L) >= BINA_TOPLAM,
    kampSv30: () => s.kampSv >= F.CAMP_LEVEL_MAX,
    hikaye: () => s.hikaye >= F.KG_HIKAYE.length,
    defter: () => s.vakaBook.size >= F.VAKALAR.length,
    defterYildiz: () => [...s.vakaBook.values()].reduce((a, b) => a + b, 0) >= F.VAKALAR.length * 3,
    kgBasari: () => F.KG_BASARI.every((a) => sinirli(a) || (s.kgAch[a.id] ?? 0) >= a.tiers.length),
    yetenek: () => s.skills.size >= F.SKILL_TREE.length,
    susler: () => F.DECORATIONS.every((x) => s.decorInv.has(x.id)),
    yildiz3: () => Object.keys(LVx).every((n) => (s.best[n] ?? 0) >= 3),
    kartlar: () => s.cards.size >= F.CARDS.length,
    kozmetik: () => F.COSMETICS.filter((c) => c.unlock.by !== 'shop' && !(c.unlock.by === 'achievement' && OLCULMEZ.has(F.ACHIEVEMENTS.find((a) => a.id === c.unlock.id)?.metric))).every((c) => kozmetikler().includes(c.id)),
    basarim: () => F.ACHIEVEMENTS.every((a) => OLCULMEZ.has(a.metric) || KACIRAN.has(a.metric) || (s.ach[a.id] ?? 0) >= a.tiers.length),
  };
  const sonGunler = { kampSv: {}, merkez: {} };
  for (let d = 0; d < V.gun; d++) {
    gunNo = d;
    yeniGun(d); yerelBugun = 0; s.rekorBugun = 0;
    // lig haftası: ≥250 lig puanı yapılan haftanın ardından bir kademe yukarı (profilin tavanına kadar); haftalık puan ve Usta eşikleri sıfırlanır
    if (Math.floor(d / 7) !== s.lig.hafta) {
      if (s.lig.hafta >= 0 && s.lig.puan >= 250 && s.ligKademe < (P.lig ?? 0)) s.ligKademe++;
      s.lig = { hafta: Math.floor(d / 7), puan: 0, verilen: 0, tam: {} };
    }
    const oynar = oynarMi(d); oyunBugun = { ton: 0, timpano: 0 }; konsultOyBugun = 0; yardimBugun = 0; takvimAlindi = false; sandik = false;
    gunSayac = { plays: 0, clears: 0, clears2: 0, threeStar: 0, coins: 0, noDamage: 0, underPar: 0, replay: 0 };
    gorevler = F.rollDailyQuests(dayStr(d)).map((def) => ({ def, claimed: false }));
    if (!oynar) s.streak = 0;
    else { s.streak++; s.m.days++; s.m.maxStreak = Math.max(s.m.maxStreak, s.streak); }
    if (oynar && ac('shop')) { s.kristal += F.MAGAZA_HEDIYE.kristal; G.kristal += F.MAGAZA_HEDIYE.kristal; s.kristalGelir += F.MAGAZA_HEDIYE.kristal; } // günlük mağaza hediyesi
    takimGunluk(d, false);
    let gunGorev = 0;
    if (oynar) P.oturum.forEach((m, oi) => {
      const t = d * GUN + m; const son = oi === nOt - 1;
      if (prevEnd && kampAcik()) zamanYaz(prevEnd.t, t, prevEnd);
      G.duvarAn = false;
      takvim();
      if (kampAcik()) { kampIsleri(t, d); gorevSistemi(); insaEt(t); }
      bolumOyna(BOLUM_SN);
      if (P.takim && !s.team && ac('team')) { s.team = true; s.teamAt = d; G.acilan.push('takıma katıldı'); }
      const t2 = t + OTURUM_SN / 60;
      gorevKontrol(); takvim(); metaBasarim();
      if (kampAcik()) {
        if (son && ac('gorev')) { const n = V.kampGorevGunluk - gunGorev; for (let i = 0; i < n; i++) { kgOdul(F.KG_ODUL.gunluk); s.k.gunluk++; s.hafta[`p${Math.floor(d / 7)}`] = (s.hafta[`p${Math.floor(d / 7)}`] ?? 0) + 1; } gunGorev += n; }
        if (son) takimGunluk(d, true);
        gorevSistemi(); haftalik(d); insaEt(t2); yetenekAl();
        G.oturumKamp++; if (!s.q && G.duvarAn) G.oturumDuvar++;
        const nx = siradaki();
        // sıradaki inşaat da kuyruğu doldurur
        prevEnd = { t: t2, busyUntil: s.q ? s.q.ends + (s.qNext ? s.qNext.sec / 60 : 0) : null, yeter: nx ? s.jeton >= nx.jeton : true };
      } else if (son) takimGunluk(d, true);
    });
    G.vakaDefter = s.vakaBook.size;
    G.cleared = s.cleared; G.cuzdan = Math.floor(s.jeton); G.kristalStok = s.kristal; G.kampSv = s.kampSv; G.kampXp = s.xp; G.binalar = { ...s.L };
    const nx = siradaki(); G.sonrakiMaliyet = nx ? nx.jeton : null; G.sonraki = nx ? `${bDef(nx.id).short ?? nx.id} ${nx.to}` : 'yok (Merkez inşaatta)';
    { const son3 = gunler.slice(-3); const gelir = son3.reduce((a, g) => a + sum(g.gelir), 0) / son3.length; G.sonrakiGun = nx && gelir ? nx.jeton / gelir : null; }
    G.kuyruk = s.q ? `${bDef(s.q.id).short ?? s.q.id} ${s.q.to}` : null; G.hikayeToplam = s.hikaye; G.boost = { ...s.boost }; G.skills = s.skills.size;
    G.binaToplam = sum(s.L); G.kristalTop = s.kristal; G.cards = s.cards.size; G.yildiz3 = Object.values(s.best).filter((x) => x === 3).length;
    if (!sonGunler.kampSv[s.kampSv]) sonGunler.kampSv[s.kampSv] = d + 1;
    if (!sonGunler.merkez[s.L.merkez]) sonGunler.merkez[s.L.merkez] = d + 1;
    metaBasarim();
    for (const [k, f] of Object.entries(OLCUTLER)) if (s.bitis[k] == null && f()) s.bitis[k] = d + 1;
    if (Object.keys(OLCUTLER).every((k) => s.bitis[k] != null)) break;
  }
  if (prevEnd) zamanYaz(prevEnd.t, V.gun * GUN, prevEnd);
  const eksik = {
    kgBasari: F.KG_BASARI.filter((a) => (s.kgAch[a.id] ?? 0) < a.tiers.length).map((a) => `${a.title} ${s.kgAch[a.id] ?? 0}/${a.tiers.length}${sinirli(a) ? ' (takımsız yapılamaz)' : ''}`),
    basarim: F.ACHIEVEMENTS.filter((a) => (s.ach[a.id] ?? 0) < a.tiers.length).map((a) => `${a.name} ${s.ach[a.id] ?? 0}/${a.tiers.length}${OLCULMEZ.has(a.metric) ? ' (ölçülmedi)' : KACIRAN.has(a.metric) ? ' (gün kaçırmayan yapamaz)' : ''}`),
    kozmetik: F.COSMETICS.filter((c) => !kozmetikler().includes(c.id)).map((c) => `${c.id} (${c.unlock.by})`),
    susler: F.DECORATIONS.filter((x) => !s.decorInv.has(x.id)).map((x) => x.id),
    binalar: F.BUILDINGS.filter((b) => s.L[b.id] < b.maxLevel).map((b) => `${b.short ?? b.id} ${s.L[b.id]}/${b.maxLevel}`),
  };
  return { P, gunler, son: s, xpKaynak, sonGunler, eksik };
}

// =====================================================================================================================
// 6) Rapor (Markdown; Türkçe sayı biçimi)
// =====================================================================================================================
const tr = (x, d = 0) => (x == null ? '-' : Number(x).toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d }));
const gunY = (g) => (g == null ? `bitmedi (${tr(V.gun)} gün)` : g <= 60 ? `${g}. gün` : `${g}. gün (~${tr(g / 30.4, 1)} ay)`);
const sonuclar = PROFILLER.map((P) => simule(P));
const out = []; const w = (l = '') => out.push(l);
const OLC_AD = {
  bolum40: '40 bölüm', hikaye: 'Kampın Hikayesi 10/10', defter: 'Vaka Defteri 32', defterYildiz: 'Vaka yıldızı 96', yetenek: 'Yetenekler 11',
  susler: 'Tüm süs türleri', kampSv30: 'Kamp Sv 30', binalar: 'Tüm binalar en üstte', kgBasari: 'Kamp başarı basamakları',
  kartlar: 'Kartlar 50', kozmetik: 'Parasız kozmetikler', basarim: 'Başarımlar', yildiz3: '40 bölüm 3 yıldız',
};
const KEYS = Object.keys(OLC_AD);

w('### Bitiş günleri (oyun başladıktan sonra)');
w();
w(`| Profil | ${KEYS.map((k) => OLC_AD[k]).join(' | ')} | **Hepsi** |`);
w(`|---|${KEYS.map(() => '---').join('|')}|---|`);
for (const r of sonuclar) {
  const b = r.son.bitis; const hepsi = KEYS.every((k) => b[k] != null) ? Math.max(...KEYS.map((k) => b[k])) : null;
  w(`| ${r.P.ad} | ${KEYS.map((k) => (b[k] == null ? 'bitmedi' : tr(b[k]))).join(' | ')} | **${gunY(hepsi)}** |`);
}
w();

w('### Kamp ilerleme (gün)');
w();
w('| Profil | Merkez Sv 5 | Sv 10 | Sv 15 | Sv 20 | Sv 25 | Kamp Sv 10 | Kamp Sv 20 | Kamp Sv 30 | Son günde: bina seviyesi toplamı / 274 | Kamp Sv |');
w('|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of sonuclar) {
  const m = r.sonGunler.merkez; const k = r.sonGunler.kampSv; const g = r.gunler.at(-1);
  w(`| ${r.P.ad} | ${tr(m[5])} | ${tr(m[10])} | ${tr(m[15])} | ${tr(m[20])} | ${tr(m[25])} | ${tr(k[10])} | ${tr(k[20])} | ${tr(k[30])} | ${g.binaToplam} | ${g.kampSv} |`);
}
w();

// gelir dönemleri
const DONEM = [[1, 30], [31, 90], [91, 180], [181, 365], [366, 730], [731, 1500]];
w('### Günlük ortalama jeton geliri (dönem; oynanan ve oynanmayan günler dahil)');
w();
w(`| Profil | ${DONEM.map(([a, b]) => `${a}-${b}. gün`).join(' | ')} | Toplam jeton | Bina harcaması |`);
w(`|---|${DONEM.map(() => '---').join('|')}|---|---|`);
for (const r of sonuclar) {
  const gel = (g) => sum(g.gelir);
  const cols = DONEM.map(([a, b]) => { const xs = r.gunler.filter((g) => g.gun >= a && g.gun <= b); return xs.length ? tr(xs.reduce((x, g) => x + gel(g), 0) / xs.length) : '-'; });
  w(`| ${r.P.ad} | ${cols.join(' | ')} | ${tr(r.gunler.reduce((x, g) => x + gel(g), 0))} | ${tr(r.gunler.reduce((x, g) => x + g.harcama.bina, 0))} |`);
}
w();
w('### Gelir kaynakları (tüm süre, %)');
w();
w('| Profil | Bölüm (tekrarlar dahil) | Yerel (görev, takvim, sandık, hazine, başarım) | Depo | Kamp görevleri ve vakalar | Takım ve arkadaş |');
w('|---|---|---|---|---|---|');
for (const r of sonuclar) {
  const t = r.gunler.reduce((a, g) => { for (const k of Object.keys(g.gelir)) a[k] = (a[k] ?? 0) + g.gelir[k]; return a; }, {}); const top = sum(t);
  const p = (k) => `%${tr((t[k] / top) * 100)}`;
  w(`| ${r.P.ad} | ${p('bolum')} | ${p('yerel')} | ${p('depo')} | ${p('kamp')} | ${p('takim')} |`);
}
w();

// inşaatçı ve duvarlar (binalar bitene kadar)
w('### İnşaatçı ve jeton duvarı (kamp açıldıktan tüm binalar bitene kadar)');
w();
w('_Dolu: inşaat sürüyor. Jeton yok: oyuncu oyunda ama sıradaki en ucuz binaya jetonu yetmiyor. Oyuncu yok: jeton yetiyor ama oyuncu gelmedi. "Sıradaki bina kaç günlük gelir": en ucuz yapılabilir binanın bedeli / son üç günün geliri._');
w();
w('| Profil | Dolu / jeton yok / oyuncu yok (%) | İnşaatsız gün (oynanan) | En uzun inşaatsız seri (gün) | Sıradaki bina en çok kaç günlük gelir | Kristal geliri / harcanan | Hızlandırıcı kullanılan (5 dk / 60 dk / 8 sa) | Usta Sandığından (5 dk / 60 dk) |');
w('|---|---|---|---|---|---|---|---|');
for (const r of sonuclar) {
  const bitG = r.son.bitis.binalar ?? r.gunler.length; const xs = r.gunler.filter((g) => g.gun <= bitG && g.oturumKamp > 0);
  const saat = r.gunler.filter((g) => g.gun <= bitG).reduce((a, g) => ({ d: a.d + g.saat.dolu, y: a.y + g.saat.jetonYok, c: a.c + g.saat.cevrimdisi }), { d: 0, y: 0, c: 0 });
  const top = saat.d + saat.y + saat.c || 1;
  let seri = 0, enSeri = 0; for (const g of r.gunler.filter((g) => g.gun <= bitG)) { if (g.oturumKamp > 0 && !g.insaat.length) { seri++; enSeri = Math.max(enSeri, seri); } else if (g.insaat.length) seri = 0; }
  const enCok = Math.max(0, ...xs.map((g) => g.sonrakiGun ?? 0));
  w(`| ${r.P.ad} | %${tr((saat.d / top) * 100)} / %${tr((saat.y / top) * 100)} / %${tr((saat.c / top) * 100)} | ${xs.filter((g) => !g.insaat.length).length} / ${xs.length} | ${enSeri} | ${tr(enCok, 1)} | ${tr(r.son.kristalGelir)} / ${tr(r.son.kristalHarcanan)} | ${r.son.boostKul.m5} / ${r.son.boostKul.m60} / ${r.son.boostKul.s8} | ${r.son.ustaToplam.m5} / ${r.son.ustaToplam.m60} |`);
}
w();

w('### İnşaat başlatılamayan oynanan günler (dönem)');
w();
w(`| Profil | ${DONEM.map(([a, b]) => `${a}-${b}. gün`).join(' | ')} |`);
w(`|---|${DONEM.map(() => '---').join('|')}|`);
for (const r of sonuclar) {
  const bitG = r.son.bitis.binalar ?? r.gunler.length;
  w(`| ${r.P.ad} | ${DONEM.map(([a, b]) => { const xs = r.gunler.filter((g) => g.gun >= a && g.gun <= Math.min(b, bitG) && g.oturumKamp > 0); return xs.length ? `${xs.filter((g) => !g.insaat.length).length}/${xs.length}` : '-'; }).join(' | ')} |`);
}
w();
w('### Kampın Hikayesi: bölümlerin bittiği gün');
w();
w('| Profil | ' + F.KG_HIKAYE.map((h) => `${h.no}`).join(' | ') + ' |');
w('|---|' + F.KG_HIKAYE.map(() => '---').join('|') + '|');
for (const r of sonuclar) w(`| ${r.P.ad} | ${F.KG_HIKAYE.map((h, i) => tr(r.son.hikayeGun[i])).join(' | ')} |`);
w();

w('### Kamp XP kaynakları (tüm süre, %)');
w();
const XK = ['insaat', 'gorev', 'depo', 'kutuphane', 'rekor', 'malzeme', 'anit', 'sus', 'ziyaret'];
w(`| Profil | ${XK.join(' | ')} | Toplam XP |`);
w(`|---|${XK.map(() => '---').join('|')}|---|`);
for (const r of sonuclar) { const top = sum(r.xpKaynak); w(`| ${r.P.ad} | ${XK.map((k) => `%${tr(((r.xpKaynak[k] ?? 0) / top) * 100)}`).join(' | ')} | ${tr(top)} |`); }
w();

w('### Simülasyon sonunda eksik kalanlar');
w();
for (const r of sonuclar) {
  const e = r.eksik; const parca = [];
  if (e.binalar.length) parca.push(`binalar: ${e.binalar.join(', ')}`);
  if (e.kgBasari.length) parca.push(`kamp başarı: ${e.kgBasari.join(', ')}`);
  if (e.basarim.length) parca.push(`başarım: ${e.basarim.join(', ')}`);
  if (e.kozmetik.length) parca.push(`kozmetik: ${e.kozmetik.join(', ')}`);
  if (e.susler.length) parca.push(`süs: ${e.susler.join(', ')}`);
  w(`- **${r.P.ad}** (son gün ${r.gunler.length}): ${parca.join('; ') || 'yok'}`);
}
w();

{ let tn = 0, tz = 0; for (let n = 1; n <= 40; n++) { tn += LV[n].sure; tz += LVW[n].sure; }
  w('### 40 bölümün beklenen oyun süresi');
  w();
  w(`Normal oyuncu ${tr(tn / 60)} dk, zayıf oyuncu ${tr(tz / 60)} dk (başarısız denemeler dahil). Canavar bölümleri zayıf oyuncuda ortalama ${tr(1 / LVW[20].p, 1)} deneme (20) ve ${tr(1 / LVW[40].p, 1)} deneme (40).`);
  w(); }
w('### Bölümler: bitirme ve 3 yıldız (insan modeli)');
w();
w('_p: deneme başına bitirme (docs/12). Zayıf: simülasyondaki zayıf oyuncu. 3★ ölçülen: bitirenlerin 3 yıldız alanı (16 koşu); 0 ise model hiç 3 yıldız alamadı, simülasyon 1/20 varsaydı._');
w();
w('| Bölüm | Hedef | p | Zayıf p | 2★ ölçülen | 3★ ölçülen |');
w('|---|---|---|---|---|---|');
for (let n = 1; n <= 40; n++) { const d = LV[n]; w(`| ${n} | ${d.objective} | %${tr(d.p * 100)} | %${tr(LVW[n].p * 100)} | %${tr(d.p2olc * 100)} | %${tr(d.p3olc * 100)} |`); }
w();

const md = out.join('\n');
if (flag('json')) console.log(JSON.stringify(sonuclar.map((r) => ({ profil: r.P, bitis: r.son.bitis, eksik: r.eksik })), null, 1));
else if (flag('belge')) {
  const B = resolve(root, 'docs/yonetim/bitirme-olcum.md'); const doc = readFileSync(B, 'utf8'); const x = '<!-- bitir:basla -->', y = '<!-- bitir:bitir -->';
  if (!doc.includes(x) || !doc.includes(y)) { console.error('Belgede işaretler yok'); process.exit(1); }
  writeFileSync(B, doc.slice(0, doc.indexOf(x) + x.length) + '\n' + md + '\n' + doc.slice(doc.indexOf(y)));
  console.log(`→ ${B}`);
} else console.log(md);
