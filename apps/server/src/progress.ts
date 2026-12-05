import { GUNLUK_OZ, RAHAT, TEKRAR_TAS, USTA, binaEtki, leaguePointsFor, raidDamageFor, warPointsFor, xpForRun, type JetonBonusPart, type ProgressSubmit, type RunResult } from '@odi/shared';
import { fail, parseJson, type App, type Handlers } from './app';
import { isAdmin, isAdminOn } from './codes';
import { levelCap } from './kilit';
import { campState, completeDue, useRemedies } from './camp';
import { REKOR_GUNLUK, addLeaguePoints, leaguePointsForRun } from './league';
import { grantCampXp } from './camp-xp';
import { dayKey } from './time';
import { racePlaceFor } from './race';
import { raidHit } from './raid';
import { addContrib, addGoalProgress, addTeamXp, broadcastExtra, techBonus, techLevel } from './teamextra';
import { addWarPoints } from './war';
import { etkilerOf, gunlukParca } from './arastirma';
import { oyuncuGucu } from './guc';
import { gelisimAcik } from './gelisim';
import { GELISIM_KARTI } from '@odi/shared';
import { gorevOf, sessizlikVurus } from './sessizlik';
import { gucCarpani } from '@odi/shared';

export const MAX_LEVEL = 40;
export const MAX_COINS = 400;
export const MAX_SCORE = 50_000;
export const MIN_TIME_SEC = 5;
/** 1.3 bina etkileri (Sv 1-15). 2.0 değerleri kamp2.ts `binaEtki` (Sv 1-15 bunlarla aynı, sonrası küçük adımlarla sürer) */
export const LAB_PCT_PER_LEVEL = 3;
export const ATOLYE_PCT_PER_LEVEL = 4;
export const REVIR_PCT_PER_LEVEL = 3;
/** Timpanometri Kulesi: kişisel bölüm jetonu +%2/seviye (karar 29'dan önce savaş puanı veriyordu) */
export const KULE_PCT_PER_LEVEL = 2;

export interface Bonuses { coinPct: number; shieldChancePct: number; firstHitIgnorePct: number; warPct: number; raidPct: number }
/**
 * Kamp binaları + takım teknolojisi toplam etkileri (yüzde) — sunucu hesapları ve istemci (kalkan/revir şansı) aynı değeri kullanır.
 * Pay-to-win yok (karar 29): kamp binaları parayla satılan hızlandırıcılarla da büyüdüğü için takım rekabetine (savaş, baskın, takım
 * yarışı, lig) hiçbir bina etkisi girmez; binalar yalnız kişisel jeton, kalkan ve klinik şansı verir (yarışta kalkan/klinik yok).
 * warPct ve raidPct yalnız takımın ortak teknolojisinden (Savaş Borusu, Baskın Gücü; oynayarak kazanılan jetonla bağışlanır).
 */
export function bonusesFor(app: App, pid: string): Bonuses {
  const teamId = app.player(pid).team_id;
  const bld = new Map(app.db.all<{ id: string; level: number }>('SELECT id, level FROM buildings WHERE player_id = ?', pid).map((b) => [b.id, b.level]));
  // 2.0: tavan yok (kamp2.ts binaEtki; Sv 1-15 1.3 ile aynı)
  const lv = (id: string) => bld.get(id) ?? 0;
  const ek = etkilerOf(app, pid); // 2.0 araştırma ve yoldaşlar
  return {
    coinPct: binaEtki.laboratuvar(lv('laboratuvar')) + binaEtki.kule(lv('kule')) + techBonus(app, teamId, 'jeton') + ek.bolumJeton + (gelisimAcik(app, pid) ? GELISIM_KARTI.bolumPct : 0),
    // kalkan ve ilk vuruş şansı en çok %95 (her bölüm biraz risk taşısın)
    shieldChancePct: Math.min(95, binaEtki.atolye(lv('atolye')) + techBonus(app, teamId, 'kalkan') + ek.kalkan),
    firstHitIgnorePct: Math.min(95, binaEtki.revir(lv('revir')) + ek.ilkVurus),
    warPct: techBonus(app, teamId, 'savas'),
    raidPct: techBonus(app, teamId, 'baskin'),
  };
}

/**
 * Bölüm jetonu bonusunun dökümü (YN-240, OT-ekonomi-denetci-43): `bonusesFor().coinPct`'nin kaynakları (Odyometri Odası, Timpanometri
 * Kulesi, takımın Ortak Kazanç teknolojisi), seviyesi, yüzdesi ve `base` notadan payı. Payların toplamı `jeton − base`e eşittir:
 * kaynak kaynak yuvarlamanın farkı uydurma bir kaynağa yüklenmez, ayrı 'yuvarlama' kaynağı olarak söylenir.
 */
export function jetonBonusParts(app: App, pid: string, base: number, jeton: number): JetonBonusPart[] {
  const teamId = app.player(pid).team_id;
  const bld = new Map(app.db.all<{ id: string; level: number }>('SELECT id, level FROM buildings WHERE player_id = ?', pid).map((b) => [b.id, b.level]));
  const lv = (id: string) => bld.get(id) ?? 0;
  const src: Omit<JetonBonusPart, 'jeton'>[] = [
    { kaynak: 'laboratuvar', seviye: lv('laboratuvar'), pct: binaEtki.laboratuvar(lv('laboratuvar')) },
    { kaynak: 'kule', seviye: lv('kule'), pct: binaEtki.kule(lv('kule')) },
    { kaynak: 'takim', seviye: techLevel(app, teamId, 'jeton'), pct: techBonus(app, teamId, 'jeton') },
    // 2.0: araştırma (Nota Avcısı) ve yoldaş (Fısıltı); seviye alanında toplam yüzde yazılmaz, 0
    { kaynak: 'arastirma', seviye: 0, pct: etkilerOf(app, pid).bolumJeton + (gelisimAcik(app, pid) ? GELISIM_KARTI.bolumPct : 0) },
  ];
  const out: JetonBonusPart[] = src.filter((x) => x.pct > 0).map((x) => ({ ...x, jeton: Math.round((base * x.pct) / 100) }));
  const fark = jeton - base - out.reduce((a, x) => a + x.jeton, 0);
  if (fark) out.push({ kaynak: 'yuvarlama', pct: 0, jeton: fark });
  return out;
}

/**
 * 2.0 malzemeleri bölümden (kamp2.ts TEKRAR_TAS, GUNLUK_OZ): bir bina Sv 10 olunca her bitiriş Ses Taşı verir (günlük sınırlı); bir
 * bina Sv 20 olunca günün ilk bitirişi Işık Özü verir. Kazanç küçük ve sınırlı: asıl kaynak Kulak Deposu ve etkinlikler.
 */
export function bolumMalzemesi(app: App, pid: string): { sesTasi: number; isikOzu: number } {
  const enYuksek = app.db.get<{ m: number | null }>('SELECT MAX(level) AS m FROM buildings WHERE player_id = ?', pid)?.m ?? 0;
  const day = dayKey(app.now());
  let sesTasi = 0; let isikOzu = 0;
  if (enYuksek >= TEKRAR_TAS.esik) {
    const once = app.dailyCount(pid, day, 'tas_bolum');
    sesTasi = Math.max(0, Math.min(TEKRAR_TAS.adet, TEKRAR_TAS.gunluk - once));
    if (sesTasi > 0) { app.dailyInc(pid, day, 'tas_bolum', sesTasi); app.addCurrency(pid, 'ses_tasi', sesTasi); }
  }
  if (enYuksek >= GUNLUK_OZ.esik && app.dailyCount(pid, day, 'oz_bolum') === 0) {
    app.dailyInc(pid, day, 'oz_bolum'); isikOzu = GUNLUK_OZ.adet; app.addCurrency(pid, 'isik_ozu', isikOzu);
  }
  return { sesTasi, isikOzu };
}

/** aynı runId için kayıtlı yanıt (idempotent gönderim) */
export const RUN_RETAIN_MS = 30 * 86_400_000;
export function pruneRuns(app: App): void { app.db.run('DELETE FROM progress_runs WHERE at < ?', app.now() - RUN_RETAIN_MS); }

/**
 * Rahat deneme (sahip kararı 42, YN-110): istemcinin "bu koşu Rahat denemeydi" bayrağı. Bayrak yalnız oyuncunun aleyhinedir (yıldız
 * en çok 1, rekabet puanı yok), bu yüzden sunucu teklifin koşulunu (3 kayıp) yeniden sınamaz; kuralı kendisi uygular:
 * canavar bölümü dışında ve yarışta reddedilir, 1'den çok yıldız reddedilir; savaş, baskın, lig, takım katkısı/hedefi, düello
 * (events), sıralama ve meydan okuma (comm) yazılmaz; en iyi skor (level_best.score) yükselmez. Yıldız ilerleme olarak yazılır
 * (bir sonraki bölüm açılır); sonraki normal koşu yıldızı ve sıralamayı normal kuralla yükseltir.
 */
export const isRahat = (d: Pick<ProgressSubmit, 'rahat'>) => d.rahat === true;

export const progressHandlers: Handlers = {
  'me.bonuses': (app, s) => bonusesFor(app, s.pid),
  'progress.submit': (app, s, d) => {
    const prev = app.db.get<{ ack: string }>('SELECT ack FROM progress_runs WHERE player_id = ? AND run_id = ?', s.pid, d.runId);
    if (prev) return parseJson(prev.ack, null) ?? fail('SUNUCU', 'Kayıtlı yanıt okunamadı.');
    const p = app.player(s.pid);
    // yönetici hesabı (Kod Gir): tüm bölümler oynanabilir ama gerçek ilerleme (highest) ileri atlamaz; rekabet puanı kazanmaz.
    // 1.2.0: kilit hediyesinin bölüm sınırı da oynatır (levelCap); highest yine yalnız art arda geçilince ilerler (aşağıda)
    const admin = isAdmin(app, s.pid); const adminOn = admin && isAdminOn(app, s.pid);
    if (d.level > Math.max(p.highest + 1, levelCap(app, p))) fail('GECERSIZ', 'Bu bölüm henüz açılmamış.');
    if (!d.completed && d.stars > 0) fail('GECERSIZ', 'Tamamlanmayan bölüm yıldız veremez.');
    const rahat = isRahat(d);
    if (rahat && (d.mechanic !== 'boss' || d.raceId)) fail('GECERSIZ', 'Rahat deneme yalnız canavar bölümünde, yarış dışında oynanır.');
    if (rahat && d.stars > RAHAT.maxStars) fail('GECERSIZ', `Rahat deneme en çok ${RAHAT.maxStars} yıldız verir.`);
    completeDue(app, s.pid);
    const teamId = p.team_id;
    const bonus = bonusesFor(app, s.pid);

    // jeton: sunucu yetkili cüzdan
    const coinMul = 1 + bonus.coinPct / 100;
    const base = Math.min(d.coins, MAX_COINS);
    const jeton = Math.round(base * coinMul);
    app.addCurrency(s.pid, 'jeton', jeton);
    const jetonBonus = jetonBonusParts(app, s.pid, base, jeton);
    const malzeme = d.completed && !rahat ? bolumMalzemesi(app, s.pid) : { sesTasi: 0, isikOzu: 0 };
    const parca = d.completed && !rahat ? gunlukParca(app, s.pid, Math.max(p.highest - 1, d.level)) : null;

    // en iyi skor / yıldız
    const best = app.db.get<{ stars: number; score: number }>('SELECT stars, score FROM level_best WHERE player_id = ? AND level = ?', s.pid, d.level);
    const score = Math.round(d.score);
    let starGain = 0;
    // Usta (1.3.0): kendi en iyi puanını geçen bitiriş Kamp XP verir (ilk bitiriş rekor sayılmaz; Rahat ve yönetici koşusu sayılmaz;
    // günde en çok USTA.rekorGunluk kez). Skor istemciden gelir (en çok MAX_SCORE); kazanç küçük ve günlük sınırlı tutuldu.
    let rekorXp = 0;
    if (d.completed && !rahat && !admin && best && best.score > 0 && score > best.score) {
      const day = dayKey(app.now());
      if (app.dailyCount(s.pid, day, REKOR_GUNLUK) < USTA.rekorGunluk) {
        app.dailyInc(s.pid, day, REKOR_GUNLUK);
        rekorXp = grantCampXp(app, s.pid, USTA.rekorXp, `Bölüm ${d.level} rekoru`).gained;
      }
    }
    if (d.completed) {
      starGain = Math.max(0, d.stars - (best?.stars ?? 0));
      // Rahat denemenin skoru en iyi skora girmez (meydan okuma kartı en iyi skoru kullanır)
      app.db.run(`INSERT INTO level_best(player_id, level, stars, score) VALUES(?, ?, ?, ?)
        ON CONFLICT(player_id, level) DO UPDATE SET stars = MAX(stars, excluded.stars), score = MAX(score, excluded.score)`, s.pid, d.level, d.stars, rahat ? 0 : score);
    }
    const highest = d.completed && d.level <= p.highest + (adminOn ? 0 : 1) ? Math.max(p.highest, Math.min(MAX_LEVEL, d.level + 1)) : p.highest;
    const run = { completed: d.completed, stars: d.stars, secretFound: false } as RunResult;
    const xp = p.xp + xpForRun(run);
    app.db.run('UPDATE players SET highest = ?, stars = stars + ?, xp = ? WHERE id = ?', highest, starGain, xp, s.pid);

    // savaş puanı (2.0, karar 56: güç her yerde): takım teknolojisi + Keşifçi görevi + güç çarpanı (kamp, araştırma, yoldaşlar)
    const guc = oyuncuGucu(app, s.pid); const gc = gucCarpani(guc);
    const warMul = (1 + (bonus.warPct + (gorevOf(app, s.pid) === 'kesif' ? 10 : 0)) / 100) * gc;
    const noCompete = admin || rahat;
    const warPoints = noCompete ? 0 : Math.round(warPointsFor(d) * warMul);
    addWarPoints(app, s.pid, teamId, d.biome, warPoints);

    // baskın
    const raidRaw = noCompete ? 0 : Math.round(raidDamageFor(d) * (1 + bonus.raidPct / 100) * gc);
    // 2.0 ortak düşman: Büyük Sessizlik ve takımın bugünkü Bekçisi
    const ses = !noCompete && d.completed ? sessizlikVurus(app, s.pid, teamId, d.stars, d.mechanic === 'boss') : { hasar: 0 };
    const raidDamage = raidHit(app, s.pid, teamId, raidRaw);

    // lig
    const place = d.raceId ? racePlaceFor(app, s.pid, d.raceId) : null;
    // tekrar sınırı (karar 26): bir bölüm haftada en çok 2 kez tam puan, sonraki her bitirişi 1 puan
    const lig = noCompete ? { points: 0, replay: false } : leaguePointsForRun(app, s.pid, d.level, d.completed, leaguePointsFor(d, place));
    const leaguePoints = lig.points;
    const usta = leaguePoints > 0 ? addLeaguePoints(app, s.pid, leaguePoints) : [];
    // kamptaki Usta çubuğu güncel kalsın (rekor Kamp XP'si zaten camp.updated iter)
    if (leaguePoints > 0 && !rekorXp) app.after(() => app.emit(s.pid, 'camp.updated', { camp: campState(app, s.pid) }));

    // takım katkısı ve hedefler
    if (teamId && !noCompete) {
      const stars = d.completed ? d.stars : 0;
      addContrib(app, teamId, s.pid, { stars });
      addTeamXp(app, teamId, stars * 2);
      addGoalProgress(app, teamId, 'yildiz', stars);
      addGoalProgress(app, teamId, 'bolum', d.completed ? 1 : 0);
      addGoalProgress(app, teamId, 'baskin', raidDamage);
      broadcastExtra(app, teamId);
    }

    // Tedavi Odası: bölümde kullanılan malzemeler çantadan düşer (yarışta malzeme verilmez)
    if (!d.raceId) useRemedies(app, s.pid, d.runId, d.remediesUsed);

    const after = app.player(s.pid);
    const ack = {
      highest: after.highest, stars: after.stars, warPoints, raidDamage, leaguePoints, ...(lig.replay ? { leagueReplay: true } : {}), ...(rahat ? { rahat: true } : {}),
      newInbox: app.unclaimedInbox(s.pid), jeton, jetonBonus, wallet: app.walletChanged(s.pid),
      ...(usta.length ? { usta } : {}), ...(rekorXp > 0 ? { rekorXp } : {}),
      ...(malzeme.sesTasi ? { sesTasi: malzeme.sesTasi } : {}), ...(malzeme.isikOzu ? { isikOzu: malzeme.isikOzu } : {}),
      ...(parca ? { yoldasParca: parca } : {}),
      ...(ses.hasar ? { sessizlikHasar: ses.hasar } : {}), ...(ses.bekciYenildi ? { bekciYenildi: ses.bekciYenildi } : {}),
    };
    app.db.run('INSERT INTO progress_runs(player_id, run_id, ack, at) VALUES(?, ?, ?, ?)', s.pid, d.runId, JSON.stringify(ack), app.now());
    return ack;
  },
};
