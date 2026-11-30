import { describe, expect, it } from 'vitest';
import type { RunResult } from '@odi/shared';
import { SHOP } from '@odi/shared';
import { DEFAULT_SKILLS, ACHIEVEMENTS, CARDS, COSMETICS, HUMAN_JOURNEY, MAX_STREAK_SHIELDS, QUESTS, BIOME_ORDER } from '@odi/content';
const SHOP_COSMETIC_IDS = SHOP.flatMap((p) => p.contents.filter((c) => c.kind === 'kozmetik').map((c) => c.ref!));
import {
  addDays, advanceStreak, albumProgress, applyGrant, biomeLevelProgress, earnedCards, calendarView, chestReady, claimCalendar, claimQuest, computeMetrics, dailyChestReward,
  clearedInRow, dailyFor, dayKey, daysBetween, defaultMeta, ensureDaily, equipCosmetic, evaluateAchievements, highestUnlocked, levelProgress, migrateMeta,
  damageNote, lossView, nextGoal, nextTreasure, runTimeSec, star2View, star3View, sureYazi, yuzdeEki, yuzdeIyelik, openDailyChest, processRun, recordShare, resolveLook, resolveReward, rollDailyQuests, rollLucky, settle,
  unlockAnnouncements, type PlayerCore,
} from './index';

const core = (over: Partial<PlayerCore> = {}): PlayerCore => ({ progress: {}, coins: 0, xp: 0, streak: 1, lastDay: '2026-10-18', failStreak: 0, skills: { ...DEFAULT_SKILLS }, meta: defaultMeta(), ...over });
const run = (over: Partial<RunResult> = {}): RunResult => ({ levelId: 'x', completed: true, stars: 2, score: 700, coins: 20, timeSec: 50, deaths: 0, damageTaken: 1, objectiveMet: true, secretFound: false, ...over });
const spec = (n: number) => { const l = HUMAN_JOURNEY.levels[n - 1]!; return { number: n, name: l.name, biome: l.biome, mechanic: l.mechanic, objective: { id: l.objective, label: 'Hedef' }, parTimeSec: 60, coinsTotal: 30 }; };
const DAY = '2026-10-18';

describe('içerik tanımları', () => {
  it('en az 40 kademeli başarım, benzersiz kimlik, artan eşikler', () => {
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
    for (const a of ACHIEVEMENTS) { expect(a.tiers.length).toBeGreaterThan(0); expect(a.tiers.length).toBeLessThanOrEqual(3); for (let i = 1; i < a.tiers.length; i++) expect(a.tiers[i]!).toBeGreaterThan(a.tiers[i - 1]!); }
  });
  it('her biyom için tam 5 kart', () => {
    expect(CARDS.length).toBe(BIOME_ORDER.length * 5);
    for (const b of BIOME_ORDER) expect(CARDS.filter((c) => c.biome === b).length).toBe(5);
    for (const c of CARDS) expect(c.fact.length).toBeGreaterThan(30);
  });
  it('mağaza kozmetik kimlikleri tanımlı', () => { for (const id of SHOP_COSMETIC_IDS) expect(COSMETICS.some((c) => c.id === id)).toBe(true); });
  it('görev havuzunun her yuvası dolu', () => { for (const s of ['a', 'b', 'c']) expect(QUESTS.some((q) => q.slot === s)).toBe(true); });
});

describe('zaman', () => {
  it('gün farkı ve ekleme', () => { expect(daysBetween('2026-10-18', '2026-10-20')).toBe(2); expect(addDays('2026-12-31', 1)).toBe('2027-01-01'); expect(dayKey(new Date(2026, 0, 5))).toBe('2026-01-05'); });
});

describe('ödül kapısı', () => {
  it('jeton/xp/kart/kozmetik verir ve deftere yazar', () => {
    const { core: c, applied } = applyGrant(core(), [{ kind: 'jeton', amount: 10 }, { kind: 'xp', amount: 5 }, { kind: 'kart', amount: 1, ref: 'zar:ilk' }, { kind: 'kozmetik', amount: 1, ref: 'sapka-bere' }], 'test');
    expect(c.coins).toBe(10); expect(c.xp).toBe(5); expect(c.meta.cards).toContain('zar:ilk'); expect(c.meta.cosmetics.owned).toContain('sapka-bere');
    expect(c.meta.ledger.at(-1)?.reason).toBe('test'); expect(applied.length).toBe(4);
  });
  it('tekrar gelen kozmetik/kart ve sınır üstü koruyucu önceden yazılı jetona döner', () => {
    const m = { ...defaultMeta(), shields: MAX_STREAK_SHIELDS, cards: ['zar:ilk'] };
    const out = resolveReward(m, [{ kind: 'kart', amount: 1, ref: 'zar:ilk' }, { kind: 'koruyucu', amount: 1 }, { kind: 'kozmetik', amount: 1, ref: 'renk-mor' }]);
    expect(out).toEqual([{ kind: 'jeton', amount: 15 + 30 + 50 }]);
  });
  it('Seri Bekçisi: çanta doluyken jetona dönen koruyucu da kazanılmış sayılır (hiç gün kaçırmayan oyuncu Altına ulaşır)', () => {
    let c = core();
    for (let i = 0; i < 10; i++) c = applyGrant(c, [{ kind: 'koruyucu', amount: 1 }], 'takvim').core;
    expect(c.meta.shields).toBe(MAX_STREAK_SHIELDS);
    expect(c.meta.stats.shieldsEarned).toBe(10);
    expect(computeMetrics(c).shieldsEarned).toBe(10);
    expect(evaluateAchievements(c).filter((x) => x.id === 'seri-bekcisi').map((x) => x.tier)).toEqual([1, 2, 3]);
  });
});

describe('günlük görevler', () => {
  it('deterministik: aynı gün aynı 3 görev, her yuvadan bir', () => {
    const a = rollDailyQuests(DAY).map((q) => q.id); const b = rollDailyQuests(DAY).map((q) => q.id);
    expect(a).toEqual(b); expect(rollDailyQuests(DAY).map((q) => q.slot)).toEqual(['a', 'b', 'c']);
    const many = new Set(Array.from({ length: 30 }, (_, i) => rollDailyQuests(addDays(DAY, i)).map((q) => q.id).join()));
    expect(many.size).toBeGreaterThan(5);
  });
  it('bölüm sonucu görev ilerletir; görev ödülü bir kez alınır; sandık hepsi bitince açılır', () => {
    // meydan okuma açık (8 bölüm geçilmiş) oyuncu
    let c = core({ progress: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i + 1, { stars: 2, best: 500, plays: 1 }])) });
    c = { ...c, meta: { ...c.meta, daily: { day: DAY, chestOpened: false, quests: [{ id: 'oyna-3', progress: 0, claimed: false }, { id: 'uc-yildiz-1', progress: 0, claimed: false }, { id: 'meydan-1', progress: 0, claimed: false }] } } };
    for (let i = 0; i < 3; i++) c = processRun(c, spec(1), run({ stars: 3 }), DAY).core;
    const q = c.meta.daily!.quests; expect(q[0]!.progress).toBe(3); expect(q[1]!.progress).toBe(1); expect(q[2]!.progress).toBe(0);
    expect(chestReady(c.meta.daily!)).toBe(false);
    const claimed = claimQuest(c, 'oyna-3', DAY)!; expect(claimed.core.coins).toBeGreaterThan(c.coins); expect(claimQuest(claimed.core, 'oyna-3', DAY)).toBeNull();
    c = recordShare(claimed.core, DAY).core; expect(chestReady(c.meta.daily!)).toBe(true);
    const preview = dailyChestReward(c); expect(preview.some((i) => i.kind === 'koruyucu')).toBe(true);
    const opened = openDailyChest(c, DAY)!; expect(opened.core.meta.daily!.chestOpened).toBe(true); expect(opened.core.meta.shields).toBe(1);
    expect(opened.core.meta.daily!.quests.every((x) => x.claimed)).toBe(true); expect(openDailyChest(opened.core, DAY)).toBeNull();
    expect(opened.core.meta.stats.chests).toBe(1); expect(opened.core.meta.stats.quests).toBe(3);
  });
  it('meydan okuma açılmamış oyuncuya (Bölüm 8 öncesi) "meydan oku" verilmez; üç görev de yapılabilir, deterministik', () => {
    const meydan = QUESTS.find((q) => q.metric === 'share')!; expect(meydan.after).toBe(8);
    let withShare = 0;
    for (let i = 0; i < 120; i++) {
      const day = addDays(DAY, i); const full = rollDailyQuests(day);
      for (const cleared of [0, 3, 7]) {
        const q = rollDailyQuests(day, cleared);
        expect(q.map((x) => x.slot)).toEqual(['a', 'b', 'c']);
        expect(q.every((x) => (x.after ?? 0) <= cleared), `${day} · ${cleared}`).toBe(true);
        expect(rollDailyQuests(day, cleared).map((x) => x.id)).toEqual(q.map((x) => x.id));
        // yalnız açılmamış görevin yuvası değişir
        q.forEach((x, k) => { if (full[k]!.id !== meydan.id) expect(x.id).toBe(full[k]!.id); });
        expect(ensureDaily(null, day, cleared).quests.map((x) => x.id)).toEqual(q.map((x) => x.id));
      }
      expect(rollDailyQuests(day, 8).map((x) => x.id)).toEqual(full.map((x) => x.id));
      if (full.some((x) => x.id === meydan.id)) withShare++;
    }
    expect(withShare).toBeGreaterThan(0); // açılımı olan oyuncuya hâlâ gelir
  });
  it('kayıtlı günlük durum bozulmaz: ilerlemesiz "meydan oku" aynı yuvanın görevine döner, gerisi aynen kalır', () => {
    const day = Array.from({ length: 120 }, (_, i) => addDays(DAY, i)).find((d) => rollDailyQuests(d).some((q) => q.id === 'meydan-1'))!;
    const old = ensureDaily(null, day); expect(old.quests.map((q) => q.id)).toContain('meydan-1');
    const fitted = ensureDaily({ ...old, quests: old.quests.map((q, i) => (i === 0 ? { ...q, progress: 2 } : q)) }, day, 3);
    expect(fitted.quests.map((q) => q.id)).toEqual(rollDailyQuests(day, 3).map((q) => q.id));
    expect(fitted.quests[0]!.progress).toBe(2); expect(fitted.quests[2]).toEqual({ id: rollDailyQuests(day, 3)[2]!.id, progress: 0, claimed: false });
    expect(ensureDaily(fitted, day, 3)).toBe(fitted); expect(ensureDaily(fitted, day, 9)).toBe(fitted); // gün içinde görev eklenmez
    // yapılmış (megafonla paylaşılmış) görev, açılmış sandık ve açılımı tam oyuncu: dokunulmaz
    const done = { ...old, quests: old.quests.map((q) => (q.id === 'meydan-1' ? { ...q, progress: 1 } : q)) };
    expect(ensureDaily(done, day, 3)).toBe(done);
    const opened = { ...old, chestOpened: true }; expect(ensureDaily(opened, day, 3)).toBe(opened);
    expect(ensureDaily(old, day, 8)).toBe(old); expect(ensureDaily(old, day)).toBe(old);
    // görev işlemleri de aynı açılımı kullanır: 3 bölümlük oyuncunun bölüm sonucu yeni görevi ilerletir, sandık açılabilir
    const progress = { 1: { stars: 2, best: 1, plays: 1 }, 2: { stars: 1, best: 1, plays: 1 }, 3: { stars: 3, best: 1, plays: 1 } };
    expect(clearedInRow(progress)).toBe(3); expect(clearedInRow({ 1: { stars: 1 }, 3: { stars: 3 } })).toBe(1);
    let c = core({ progress, meta: { ...defaultMeta(), daily: old } });
    expect(dailyFor(c, day).quests.map((q) => q.id)).not.toContain('meydan-1');
    c = processRun(c, spec(3), run({ stars: 3 }), day).core;
    expect(c.meta.daily!.quests.map((q) => q.id)).toEqual(rollDailyQuests(day, 3).map((q) => q.id));
  });
  it('yeni gün yeni görevler', () => { const d = ensureDaily(null, DAY); expect(ensureDaily(d, DAY)).toBe(d); expect(ensureDaily(d, addDays(DAY, 1)).day).toBe(addDays(DAY, 1)); });
});

describe('seri ve takvim', () => {
  it('ardışık gün artar, kaçırılan gün koruyucuyla korunur, yoksa 1\'den başlar', () => {
    const c = core({ streak: 4, lastDay: DAY });
    expect(advanceStreak(c, DAY).event.kind).toBe('same');
    expect(advanceStreak(c, addDays(DAY, 1)).core.streak).toBe(5);
    const withShield = { ...c, meta: { ...c.meta, shields: 1 } };
    const saved = advanceStreak(withShield, addDays(DAY, 2)); expect(saved.event.kind).toBe('saved'); expect(saved.core.streak).toBe(5); expect(saved.core.meta.shields).toBe(0);
    const reset = advanceStreak(c, addDays(DAY, 2)); expect(reset.event).toEqual({ kind: 'reset', previous: 4 }); expect(reset.core.streak).toBe(1);
    expect(advanceStreak(withShield, addDays(DAY, 3)).event.kind).toBe('reset'); // 2 gün kaçtı, 1 koruyucu yetmez
  });
  it('takvim günü seriden gelir; günde bir kez alınır; 7. günden sonra döngü', () => {
    let c = core({ streak: 3, lastDay: DAY });
    const v = calendarView(c, DAY); expect(v.dayIndex).toBe(2); expect(v.days[2]!.state).toBe('bugun'); expect(v.days[0]!.state).toBe('alindi');
    const r = claimCalendar(c, DAY)!; expect(r.day).toBe(3); expect(r.core.meta.cosmetics.owned).toContain('sapka-bere');
    expect(claimCalendar(r.core, DAY)).toBeNull(); c = r.core;
    expect(calendarView({ ...c, streak: 8 }, DAY).dayIndex).toBe(0); expect(calendarView({ ...c, streak: 8 }, DAY).cycle).toBe(2);
    expect(claimCalendar(core({ lastDay: '2026-10-17' }), DAY)).toBeNull();
  });
  // OT-ogrenci-birinci-18, OT-ekonomi-denetci-20: alınmış gün yeniden çözülmez (bere alınınca sahipli olur, "70" yazıyordu)
  const NOW = new Date(2026, 9, 18, 12).getTime();
  it('takvim hücresi alınmadan önce ve sonra aynı (bere ilk kez gelir)', () => {
    const c = core({ streak: 3, lastDay: DAY });
    const before = calendarView(c, DAY).days[2]!;
    expect(before.reward).toEqual([{ kind: 'kozmetik', amount: 1, ref: 'sapka-bere' }, { kind: 'jeton', amount: 20 }]); expect(before.swaps).toEqual([]);
    const r = claimCalendar(c, DAY, NOW)!; expect(r.applied).toEqual(before.reward);
    const after = calendarView(r.core, DAY).days[2]!;
    expect(after.state).toBe('alindi'); expect(after.reward).toEqual(before.reward); expect(after.swaps).toEqual([]);
  });
  it('kopya kozmetikli gün: dönüşüm önceden görünür, alınınca aynı kalır', () => {
    const owned = defaultMeta(); owned.cosmetics.owned = [...owned.cosmetics.owned, 'sapka-bere'];
    const c = core({ streak: 3, lastDay: DAY, meta: owned });
    const before = calendarView(c, DAY).days[2]!;
    expect(before.reward).toEqual([{ kind: 'jeton', amount: 70 }]);
    expect(before.swaps).toEqual([{ from: { kind: 'kozmetik', amount: 1, ref: 'sapka-bere' }, jeton: 50 }]);
    const r = claimCalendar(c, DAY, NOW)!; expect(r.applied).toEqual(before.reward); expect(r.core.coins).toBe(70);
    const after = calendarView(r.core, DAY).days[2]!;
    expect(after.state).toBe('alindi'); expect(after.reward).toEqual(before.reward); expect(after.swaps).toEqual(before.swaps);
    // dolu seri koruyucu: 4. gün önceden "yerine 30 jeton"
    const full = core({ streak: 3, lastDay: DAY, meta: { ...owned, shields: MAX_STREAK_SHIELDS } });
    const d4 = calendarView(full, DAY).days[3]!;
    expect(d4.reward).toEqual([{ kind: 'jeton', amount: 50 }]); expect(d4.swaps).toEqual([{ from: { kind: 'koruyucu', amount: 1 }, jeton: 30 }]);
  });
  it('defterde kaydı olmayan geçmiş gün tanımıyla görünür (yeniden çözülmez)', () => {
    const owned = defaultMeta(); owned.cosmetics.owned = [...owned.cosmetics.owned, 'sapka-bere'];
    const d3 = calendarView(core({ streak: 5, lastDay: DAY, meta: owned }), DAY).days[2]!;
    expect(d3.state).toBe('alindi'); expect(d3.reward).toEqual([{ kind: 'kozmetik', amount: 1, ref: 'sapka-bere' }, { kind: 'jeton', amount: 20 }]);
  });
});

describe('bölüm işleme, başarımlar, albüm, kozmetik', () => {
  it('ödüller tek kapıdan; rekor ve ilk geçiş; görev özeti', () => {
    const c0 = core();
    const a = processRun(c0, spec(1), run({ score: 500 }), DAY);
    expect(a.core.coins).toBeGreaterThanOrEqual(20); expect(a.summary.firstClear).toBe(true); expect(a.summary.newRecord).toBe(false);
    expect(a.core.meta.ledger.some((g) => g.reason === 'bolum:1')).toBe(true);
    const b = processRun(a.core, spec(1), run({ score: 900 }), DAY); expect(b.summary.newRecord).toBe(true); expect(b.summary.prevBest).toBe(500);
    expect(a.summary.events.some((e) => e.kind === 'achievement' && e.id === 'ilk-ses')).toBe(true);
    expect(a.summary.events.some((e) => e.kind === 'card' && e.id === 'dis-kulak:ilk')).toBe(true);
  });
  it('Şanslı Nota bonusu ve hazine', () => {
    let c = core(); for (let n = 1; n <= 4; n++) c = processRun(c, spec(n), run(), DAY).core;
    const r = processRun(c, spec(5), run({ extra: { luckyNote: true } }), DAY);
    expect(r.summary.lucky).not.toBeNull(); expect(r.summary.treasure).not.toBeNull(); expect(r.core.meta.treasures).toContain(5);
    const again = processRun(r.core, spec(5), run(), DAY); expect(again.summary.treasure).toBeNull();
  });
  it('sonuç dökümü (YN-042): bu koşunun ödül kayıtları cüzdan ve XP farkına eşit (bölüm + Şanslı Nota + hazine + başarım)', () => {
    const sum = (gs: { items: { kind: string; amount: number }[] }[], k: string) => gs.flatMap((g) => g.items).filter((i) => i.kind === k).reduce((a, i) => a + i.amount, 0);
    // Bölüm 1: ilk geçiş (İlk Ses başarımı)
    const a = processRun(core(), spec(1), run({ coins: 20, extra: { maxCombo: 12 } }), DAY);
    expect(a.summary.grants.map((g) => g.reason)).toEqual(expect.arrayContaining(['bolum:1', 'basarim:ilk-ses:1', 'basarim:kombo:1']));
    expect(sum(a.summary.grants, 'jeton')).toBe(a.summary.coinsAfter - a.summary.coinsBefore);
    expect(sum(a.summary.grants, 'xp')).toBe(a.summary.xpAfter - a.summary.xpBefore);
    // Bölüm 4 ve 5 (hazine + Şanslı Nota)
    let c = core(); for (let n = 1; n <= 3; n++) c = processRun(c, spec(n), run(), DAY).core;
    for (const n of [4, 5]) {
      const r = processRun(c, spec(n), run({ extra: { luckyNote: n === 5 } }), DAY); c = r.core;
      expect(r.summary.grants.length).toBeGreaterThan(0);
      expect(sum(r.summary.grants, 'jeton')).toBe(r.summary.coinsAfter - r.summary.coinsBefore);
      expect(sum(r.summary.grants, 'xp')).toBe(r.summary.xpAfter - r.summary.xpBefore);
      if (n === 5) expect(r.summary.grants.map((g) => g.reason)).toEqual(expect.arrayContaining(['bolum:5', 'sansli-nota', 'hazine:5']));
    }
  });
  it('başarım kademeleri bir kez açılır', () => {
    let c = core(); c = processRun(c, spec(1), run(), DAY).core;
    expect(evaluateAchievements(c)).toEqual([]);
    expect(c.meta.achievements['ilk-ses']).toBe(1);
    const s = settle(c); expect(s.events).toEqual([]);
  });
  it('metrikler ilerlemeden hesaplanır', () => {
    const c = core({ progress: { 1: { stars: 3, best: 1, plays: 1 }, 2: { stars: 1, best: 1, plays: 2 } } });
    const m = computeMetrics(c); expect(m.stars).toBe(4); expect(m.threeStars).toBe(1); expect(m['biomeStars:dis-kulak']).toBe(4); expect(m.highest).toBe(3);
    expect(highestUnlocked(c.progress)).toBe(3);
  });
  it('albüm yüzdesi ve kozmetik açılımı (albüm %25 → Koklea Tokası)', () => {
    const quarter = CARDS.slice(0, Math.ceil(CARDS.length / 4)).map((c) => c.id);
    expect(albumProgress(quarter).pct).toBeGreaterThanOrEqual(25);
    const c = core({ meta: { ...defaultMeta(), cards: quarter } }); const s = settle(c);
    expect(s.core.meta.cosmetics.owned).toContain('sapka-koklea');
    expect(s.events.some((e) => e.kind === 'albumBadge')).toBe(true);
  });
  it('usta kartı: biyomun bölüm listesi ve ilerlemesi (Kulak Kanalı 6, 7, 8, 17, 20; YN-080)', () => {
    const lv = HUMAN_JOURNEY.levels.filter((l) => l.biome === 'kanal').map((l) => l.number);
    expect(lv).toEqual([6, 7, 8, 17, 20]);
    const progress = Object.fromEntries(lv.slice(0, -1).map((n) => [n, { stars: 1, best: 1, plays: 1 }]));
    expect(biomeLevelProgress('kanal', progress)).toEqual({ levels: lv, done: lv.length - 1 });
    expect(earnedCards(core({ progress })).some((c) => c.id === 'kanal:usta')).toBe(false);
    const all = { ...progress, [lv.at(-1)!]: { stars: 1, best: 1, plays: 1 } };
    expect(biomeLevelProgress('kanal', all).done).toBe(lv.length);
    expect(earnedCards(core({ progress: all })).some((c) => c.id === 'kanal:usta')).toBe(true);
  });
  it('kozmetik giyme ve görünüm', () => {
    let m = defaultMeta(); expect(equipCosmetic(m, 'sapka-bere')).toBe(m); // sahip değil
    m = { ...m, cosmetics: { ...m.cosmetics, owned: [...m.cosmetics.owned, 'sapka-bere', 'kostum-altin'] } };
    m = equipCosmetic(m, 'sapka-bere'); expect(resolveLook(m).hat).toBe('bere');
    m = equipCosmetic(equipCosmetic(m, 'sapka-yok'), 'kostum-altin'); const look = resolveLook(m); expect(look.hat).toBe('altin'); expect(look.color).toBe(0xd9a400);
  });
});

describe('ilerleme geri bildirimi', () => {
  it('yüzde eki okunuşa uyar', () => {
    const ek = (n: number) => `%${n}'${yuzdeEki(n)}`;
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 41, 49].map(ek)).toEqual([
      "%0'ını", "%1'ini", "%2'sini", "%3'ünü", "%4'ünü", "%5'ini", "%6'sını", "%7'sini", "%8'ini", "%9'unu",
      "%10'unu", "%20'sini", "%30'unu", "%40'ını", "%50'sini", "%60'ını", "%70'ini", "%80'ini", "%90'ını", "%100'ünü", "%41'ini", "%49'unu",
    ]);
  });
  it('XP çubuğu levelFromXp ile tutarlı', () => { const p = levelProgress(0); expect(p.level).toBe(1); expect(p.pct).toBe(0); const q = levelProgress(p.to); expect(q.level).toBe(2); expect(q.pct).toBe(0); });
  it('dürüst yakın-kaçış metinleri', () => {
    expect(nextGoal(spec(2), run({ completed: false, stars: 0, extra: { pct: 0.92 } })).text).toBe('Kapıya %8 kaldı!');
    expect(nextGoal(spec(2), run({ completed: false, stars: 0, extra: { pct: 0.06 } })).text).toBe("Yolun %6'sını geçtin. Bir dahakine daha ileri!");
    expect(nextGoal(spec(2), run({ stars: 2, coins: 20 })).text).toBe('3. yıldız: 27 nota');
    expect(nextGoal(spec(1), run({ stars: 2, coins: 20 })).text).toBe('3. yıldız: 27 nota');
    expect(nextGoal(spec(2), run({ stars: 1, objectiveMet: false })).text).toBe('2. yıldız: 18 nota');
    expect(nextGoal(spec(3), run({ stars: 3, coins: 30 })).text).toContain('hazine');
    const timed = { ...spec(23), objective: { id: 'timed' as const, target: 80, target2: 95, label: '80 saniyede bitir' } };
    // 23 yüzme bölümü: 2★ nota eşiği %45 (30 notanın 14'ü)
    expect(nextGoal(timed, run({ stars: 1, coins: 10, objectiveMet: false })).text).toBe('2. yıldız: 14 nota ya da 95 saniyede bitir');
    expect(nextGoal({ ...timed, mechanic: 'kosu' as const }, run({ stars: 1, coins: 10, objectiveMet: false })).text).toBe('2. yıldız: 18 nota ya da 95 saniyede bitir');
    expect(nextGoal(timed, run({ stars: 2, coins: 10, objectiveMet: false })).text).toBe('3. yıldız: 27 nota ya da 80 saniyede bitir');
  });
  it('yüzme bölümlerinin ipuçları (MK-008): 2★ %45 nota, hedefle 3★ için %60 nota', () => {
    expect(spec(21).mechanic).toBe('yuzme'); expect(spec(28).objective.id).toBe('escort');
    expect(nextGoal(spec(21), run({ stars: 1, coins: 10 })).text).toBe('2. yıldız: 14 nota');
    expect(nextGoal(spec(21), run({ stars: 2, coins: 15 })).text).toBe('3. yıldız: 27 nota');
    // koşul nota şartı tutsa da tam yazılır (OT-rekabetci-17)
    expect(nextGoal(spec(28), run({ stars: 2, coins: 15 })).text).toBe('3. yıldız: 27 nota ya da hedef ve 18 nota');
    expect(nextGoal(spec(28), run({ stars: 2, coins: 20 })).text).toBe('3. yıldız: 27 nota ya da hedef ve 18 nota');
    expect(nextGoal(spec(22), run({ stars: 2, coins: 15 })).text).toBe('3. yıldız: 27 nota');
  });
  it('sonuç kartı: 3. yıldız tek koşul ve ilerleme (YN-070)', () => {
    // 8 Damlalar: "Tüm notaları topla" 90 notanın içinde → tek satır, kalan en yakın koşula göre
    const d = { ...spec(8), objective: { id: 'collect-all' as const, target: 30, label: 'Tüm notaları topla (30)' } };
    expect(star3View(d, run({ stars: 2, coins: 25, objectiveMet: false }))).toEqual({ done: false, rows: [{ text: '27 nota topla', done: false, note: '2\u00a0nota kaldı' }] });
    expect(nextGoal(d, run({ stars: 2, coins: 25, objectiveMet: false })).text).toBe('3. yıldız: 27 nota');
    // 7 Yapışkan Yol: "ya da" → iki satır, ikisinin de ilerlemesi
    const y = { ...spec(7), objective: { id: 'no-damage' as const, label: 'Hiç hasar alma' } };
    expect(star3View(y, run({ stars: 2, coins: 20, damageTaken: 1, objectiveMet: false })).rows).toEqual([
      { text: '27 nota', done: false, note: '7\u00a0nota kaldı' },
      { text: 'hiç hasar alma ve 18 nota', done: false, note: '18\u00a0nota: var · 1\u00a0hasar aldın', parts: [{ text: '18\u00a0nota: var', done: true }, { text: '1\u00a0hasar aldın', done: false }] }]);
    expect(star3View(y, run({ stars: 3, coins: 20, damageTaken: 0, objectiveMet: true }))).toMatchObject({ done: true, rows: [{ done: false }, { done: true, note: '' }] });
    // 12 Zar Melodisi: kaçı sırayla
    const m = { ...spec(12), objective: { id: 'melody' as const, target: 7, label: 'Notaları sırayla topla (7)' } };
    expect(star3View(m, run({ stars: 2, coins: 20, objectiveMet: false, extra: { melody: 3, melodyTotal: 7 } })).rows[1]).toMatchObject({ text: 'notaları sırayla topla (7) ve 18 nota', done: false, note: '18\u00a0nota: var · 3/7\u00a0sırayla: eksik' });
    // yüzme: hedef tuttu ama %60 nota yok → satır notayı da ister, tutan parça önde
    expect(star3View(spec(28), run({ stars: 2, coins: 15, objectiveMet: true })).rows[1]).toMatchObject({ text: 'hedef ve 18 nota', done: false, note: 'Fısıltı kapıda · 3\u00a0nota kaldı' });
    // notasız (boss): hasarsız
    expect(star3View({ ...spec(20), coinsTotal: 0 }, run({ stars: 2, damageTaken: 1 })).rows).toEqual([{ text: 'Hiç hasar alma', done: false, note: '1\u00a0hasar aldın' }]);
  });
  it('kayıpta neden yazılır (YN-070)', () => {
    expect(lossView(run({ completed: false, stars: 0, damageTaken: 3, extra: { reason: 'diken' } }))).toEqual({ title: 'Canların bitti', detail: '3 kez hasar aldın, en son dikene değdin.', tip: 'Dikenin üstünden zıpla; basılı tutarsan daha yükseğe çıkarsın.' });
    expect(lossView(run({ completed: false, stars: 0, damageTaken: 3, extra: { reason: 'gurultu' } })).tip).toMatch(/^Engele değme: üstünden zıpla/);
    expect(lossView(run({ completed: false, stars: 0, damageTaken: 2, extra: { reason: 'bilinmeyen' } })).detail).toBe('2 kez hasar aldın.');
    expect(lossView(run({ completed: false, stars: 0, extra: { reason: 'yaris-bitti' } })).title).toBe('Yarış bitti');
  });
  it('kayıpta ipucu: yeni mekaniğin ilk iki bölümünde mekaniğin kendi ipucu (YN-081)', () => {
    const fall = run({ completed: false, stars: 0, damageTaken: 1, extra: { reason: 'fall' } });
    // 13 Çekiç kancanın ilk bölümü: zıplama değil kanca
    expect(lossView(fall, spec(13)).tip).toBe('Kancanın yanında basılı tut: sallan, bırak: fırla · Havada aşağı kaydır: yere çakıl (hızla in)');
    expect(lossView(fall, spec(14)).tip).toContain('Kancanın yanında');
    expect(lossView(fall, spec(15)).tip).toBe('Boşluklarda bir an önce zıpla; basılı tutarsan daha uzağa gidersin.');
    // koşu temel mekanik; yüzmenin kendi nedenleri (nefes) kendi ipucunu korur
    expect(lossView(fall, spec(1)).tip).toBe('Boşluklarda bir an önce zıpla; basılı tutarsan daha uzağa gidersin.');
    expect(lossView(run({ completed: false, stars: 0, damageTaken: 1, extra: { reason: 'nefes' } }), spec(21)).tip).toBe('Su altında nefesin azalır (Odi\'nin üstündeki çubuk): yüzeye çık ya da kabarcığa değ.');
    expect(lossView(fall, spec(21)).tip).toContain('Sıvıda basılı tut');
  });
  it('boss kaybında kapı değil canavarın gücü (YN-081)', () => {
    const boss = { ...spec(20), coinsTotal: 0, boss: { id: 'serumen-golemi', name: 'Serumen Golemi', hp: 12, phases: 3, biome: 'kanal' as const } };
    expect(nextGoal(boss, run({ completed: false, stars: 0, extra: { pct: 0.57 } })).text).toBe("Serumen Golemi gücünün %43'ü kaldı!");
    expect(nextGoal(boss, run({ completed: false, stars: 0, extra: { pct: 0.1 } })).text).toBe("Serumen Golemi gücünün %90'ı kaldı!");
    expect(nextGoal({ ...spec(20), boss: undefined }, run({ completed: false, stars: 0, extra: { pct: 0.98 } })).text).toBe("Canavar gücünün %2'si kaldı!");
    expect([1, 2, 3, 6, 9, 10, 40, 43, 100].map((n) => `%${n}'${yuzdeIyelik(n)}`)).toEqual(["%1'i", "%2'si", "%3'ü", "%6'sı", "%9'u", "%10'u", "%40'ı", "%43'ü", "%100'ü"]);
  });
  it('süreli hedef: gösterilen süre karşılaştırmayla çelişmez (YN-081)', () => {
    expect([64, 64.4, 64.04, 63.96, 0].map(sureYazi)).toEqual(['64', '64,4', '64,1', '64', '0']);
    const t = { ...spec(18), objective: { id: 'timed' as const, target: 64, target2: 75, label: '64 saniyede bitir' } };
    const late = run({ stars: 2, coins: 20, timeSec: 64.4, objectiveMet: false });
    expect(star3View(t, late).rows[1]).toEqual({ text: '64 saniyede bitir', done: false, note: '64,4\u00a0sn sürdü, 0,4\u00a0sn geç' });
    // sonuç onda bire yuvarlı (64,03 → 64,0) ama hedef tutmadı: gösterilen süre hedeften kısa ya da eşit olmaz
    const edge = run({ stars: 2, coins: 20, timeSec: 64, objectiveMet: false });
    expect(runTimeSec(t, edge)).toBeGreaterThan(64); expect(star3View(t, edge).rows[1]!.note).toBe('64,1\u00a0sn sürdü, 0,1\u00a0sn geç');
    expect(runTimeSec(t, run({ timeSec: 63.5, objectiveMet: true }))).toBe(63.5);
  });
  it('1★ sonucunda 2. yıldızın koşulları (YN-081)', () => {
    expect(star2View(spec(2), run({ stars: 1, coins: 10 }))).toEqual({ done: false, rows: [{ text: '18 nota', done: false, note: '8\u00a0nota kaldı' }] });
    const t = { ...spec(4), objective: { id: 'timed' as const, target: 64, target2: 75, label: '64 saniyede bitir' } };
    expect(star2View(t, run({ stars: 1, coins: 10, timeSec: 80.2, objectiveMet: false })).rows).toEqual([
      { text: '18 nota', done: false, note: '8\u00a0nota kaldı' }, { text: '75 saniyede bitir', done: false, note: '80,2\u00a0sn sürdü, 5,2\u00a0sn geç' }]);
    expect(star2View({ ...spec(20), coinsTotal: 0 }, run({ stars: 1, damageTaken: 2 })).rows).toEqual([{ text: 'En çok 1 kez hasar al', done: false, note: '2\u00a0hasar aldın' }]);
  });
  it('kalkanın/Klinik korumasının karşıladığı vuruş hasar sayılır ve sonuç kartı nedenini söyler (karar 37, YN-088)', () => {
    const y = { ...spec(7), objective: { id: 'no-damage' as const, label: 'Hiç hasar alma' } };
    // kalkan tek vuruşu karşıladı: can gitmedi ama "Hiç hasar alma" yapılmadı
    expect(star3View(y, run({ stars: 2, coins: 20, damageTaken: 1, objectiveMet: false, extra: { guarded: 1 } })).rows[1])
      .toMatchObject({ text: 'hiç hasar alma ve 18 nota', done: false, note: '18\u00a0nota: var · Kalkan bir vuruşu karşıladı, bu da hasar sayılır' });
    expect(damageNote(run({ damageTaken: 1, extra: { guarded: 1, klinik: true } }))).toBe('Klinik bir vuruşu karşıladı, bu da hasar sayılır');
    expect(damageNote(run({ damageTaken: 2, extra: { guarded: 2, klinik: true } }))).toBe('Kalkan ve Klinik 2\u00a0vuruşu karşıladı, bunlar da hasar sayılır');
    expect(damageNote(run({ damageTaken: 3, extra: { guarded: 1 } }))).toBe('3\u00a0hasar aldın (kalkan bir vuruşu karşıladı; o da sayılır)');
    expect(damageNote(run({ damageTaken: 0 }))).toBe('');
    // notasız (boss): kalkanlı vuruş 3★'ı da bozar
    expect(star2View({ ...spec(20), coinsTotal: 0 }, run({ stars: 1, damageTaken: 2, extra: { guarded: 1 } })).rows[0]!.note).toBe('2\u00a0hasar aldın (kalkan bir vuruşu karşıladı; o da sayılır)');
  });
  it('sıradaki hazine ve yenilik duyuruları', () => {
    expect(nextTreasure(3, {})).toMatchObject({ level: 5, remaining: 3 });
    expect(unlockAnnouncements(8).map((a) => a.kind).sort()).toEqual(['biyom', 'mekanik']); // 9: zar + trambolin
    expect(unlockAnnouncements(1)).toEqual([]);
  });
  it('Şanslı Nota ihtimali %10', () => { expect(rollLucky(() => 0.05)).toBe(true); expect(rollLucky(() => 0.1)).toBe(false); });
});

describe('sürüm göçü', () => {
  it('eski kayıttan (meta yok) dürüst doldurma', () => {
    const m = migrateMeta(undefined, { 1: { stars: 3, best: 10, plays: 2, lastResult: run({ damageTaken: 0 }) } });
    expect(m.stats.clears).toBe(1); expect(m.stats.plays).toBe(2); expect(m.seenBiomes).toContain('dis-kulak'); expect(m.cosmetics.owned).toContain('renk-mor');
  });
  it('bozuk alanlar varsayılana döner', () => {
    const m = migrateMeta({ stats: { plays: 'x', clears: 3 }, cosmetics: { owned: ['sapka-bere'], hat: 'sapka-tac' }, achievements: { a: 9 }, daily: { day: 5 } });
    expect(m.stats.plays).toBe(0); expect(m.stats.clears).toBe(3); expect(m.cosmetics.hat).toBe('sapka-yok'); expect(m.achievements.a).toBe(3); expect(m.daily).toBeNull();
  });
});
