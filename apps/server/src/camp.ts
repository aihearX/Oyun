import { BUILDINGS, CAMP_V_BOLGE, CAMP_V_SIRA, CAMP_V_USTA2, GELISIM_KARTI, LEGACY_BUILDINGS, binaEtki, kuleEtki, buildCost, buildCost2, crystalsToFinish, helpReductionSec, kampGucu, ustaSayisi, SOCIAL_LIMITS, type BuildingId, type BuildingState, type CampState, type EvtMap, type QueuedBuild, type RemedyState } from '@odi/shared';
import { CAMP_COSMETICS, CAMP_XP, buildingOpen, depotCapHours, remedyById, remedyInvCap, remedyShelf, taramaFactor } from '@odi/content';
import { campLevelOf, campVOf, campXpOf, cheersOf, decorState, ensureCampXp, grantCampXp, libAtOf, onCampChanged, syncCampRewards } from './camp-xp';
import { fail, type App, type Handlers } from './app';
import { feedBuilding } from './comm/feed';
import { addContrib, techBonus } from './teamextra';
import { requireTeam } from './teams';
import { ustaIndirim, ustaState } from './league';
import { dayKey, HOUR_MS } from './time';
import { arastirmaTamamla, ekGuc, etkilerOf } from './arastirma';
import { kuleSeviyesi, yardimPuani } from './takim2';
import { bolgeDepoPct } from './war';
import { gelisimAcik } from './gelisim';

export const SPEEDUP_SEC = { m5: 300, m60: 3600, s8: 28_800 } as const;
export const CAMP_HELP_REWARD = 2;
export const CAMP_HELP_REWARD_DAILY = 30;
/** 1.3: saatte seviye × 20 jeton. 2.0'da depo üretimi kamp2.ts `binaEtki.depoJeton` (Sv ≤ 15 aynı, sonrası artar) */
export const DEPOT_PER_LEVEL_HOUR = 20;
export const DEPOT_CAP_HOURS = 8;
/** depo dolma süresi: 8 sa + Vestibüler Laboratuvar 0,5 sa/Sv */
const depotCapH = (app: App, pid: string) => depotCapHours(levelOf(app, pid, 'denge'));

interface BRow { player_id: string; id: BuildingId; level: number; upgrading_to: number | null; started_at: number | null; ends_at: number | null; helps: number; help_req: number }

const rows = (app: App, pid: string) => app.db.all<BRow>('SELECT * FROM buildings WHERE player_id = ?', pid);
function row(app: App, pid: string, id: BuildingId): BRow {
  const r = app.db.get<BRow>('SELECT * FROM buildings WHERE player_id = ? AND id = ?', pid, id);
  if (!r) return fail('YOK', 'Bina bulunamadı.');
  return r;
}

/** inşaat başına alınabilecek en çok yardım: 5 + Dayanışma teknolojisi */
export const helpsMax = (app: App, teamId: string | null) => SOCIAL_LIMITS.helpMax + techBonus(app, teamId, 'yardim');
/** aynı anda yapılabilecek inşaat: 1; ikinci usta varsa 2 (yalnız campV ≥ 4 istemci; eski istemci iki inşaatı gösteremez) */
export function ustaLimit(app: App, pid: string): number {
  if (campVOf(app, pid) < CAMP_V_USTA2) return 1;
  return ustaSayisi(app.player(pid).usta2_until ?? 0, app.now());
}
const surenSayisi = (all: { upgrading_to: number | null }[]) => all.filter((r) => r.upgrading_to).length;
/** inşaat bedelini öde (jeton + 2.0 malzemeleri); yetmezse Türkçe hata (işlem geri alınır). Dönüş: kullanılan hediye jetonu ve bedel */
function bedelOde(app: App, pid: string, id: BuildingId, to: number): { gift: number; jeton: number; ses: number; oz: number } {
  const c = { ...buildCost2(id, to) };
  const ind = etkilerOf(app, pid).insaatJeton; // Tutumlu İnşaat araştırması
  if (ind > 0) c.jeton = Math.round(c.jeton * (1 - ind / 100));
  const p = app.player(pid);
  if ((p.ses_tasi ?? 0) < c.sesTasi) fail('YETERSIZ', `Bu yükseltme için ${c.sesTasi} Ses Taşı gerekli (sende ${p.ses_tasi ?? 0}).`);
  if ((p.isik_ozu ?? 0) < c.isikOzu) fail('YETERSIZ', `Bu yükseltme için ${c.isikOzu} Işık Özü gerekli (sende ${p.isik_ozu ?? 0}).`);
  const gift = app.spend(pid, 'jeton', c.jeton);
  app.spend(pid, 'ses_tasi', c.sesTasi); app.spend(pid, 'isik_ozu', c.isikOzu);
  return { gift, jeton: c.jeton, ses: c.sesTasi, oz: c.isikOzu };
}

export function campState(app: App, pid: string): CampState {
  const p = app.player(pid);
  const map = new Map(rows(app, pid).map((r) => [r.id, r]));
  // eski istemciler (campV < 2) yeni bina kimliklerini tanımaz: onlara yalnız eski binalar gider
  const v = campVOf(app, pid); const full = v >= CAMP_V_BOLGE;
  const buildings: BuildingState[] = BUILDINGS.filter((b) => full || LEGACY_BUILDINGS.includes(b.id)).map((b) => {
    const r = map.get(b.id);
    return { id: b.id, level: r?.level ?? 0, upgradingTo: r?.upgrading_to ?? null, startedAt: r?.started_at ?? null, endsAt: r?.ends_at ?? null, helpsReceived: r?.helps ?? 0 };
  });
  const out: CampState = { buildings, depotStoredAt: p.depot_at, serverTime: app.now(), remedy: remedyState(app, pid),
    xp: campXpOf(app, pid), decor: decorState(app, pid), libAt: libAtOf(app, pid), cheers: cheersOf(app, pid) };
  // inşaat sırası yalnız onu anlayan istemciye (campV ≥ 3); eski istemci alanı hiç görmez
  if (v >= CAMP_V_SIRA) out.queued = queuedOf(app, pid);
  out.usta = ustaState(app, pid);
  if (v >= CAMP_V_USTA2) {
    out.usta2Until = p.usta2_until ?? 0; out.ustaSayisi = ustaLimit(app, pid);
    const bina = kampGucu(Object.fromEntries(buildings.map((b) => [b.id, b.level]))); const ek = ekGuc(app, pid);
    out.guc = bina + ek.arastirma + ek.yoldas; out.gucDokumu = { bina, ...ek }; out.etkiler = etkilerOf(app, pid);
  }
  return out;
}
onCampChanged((app, pid) => app.emit(pid, 'camp.updated', { camp: campState(app, pid) }));

// ------------------------------------------------------------------ Tedavi Odası (docs/14-kamp.md)
const levelOf = (app: App, pid: string, id: BuildingId) => app.db.get<{ level: number }>('SELECT level FROM buildings WHERE player_id = ? AND id = ?', pid, id)?.level ?? 0;
export function remedyState(app: App, pid: string): RemedyState {
  const prod = app.db.get<{ item: string | null; since: number }>('SELECT item, since FROM remedy_prod WHERE player_id = ?', pid);
  const inv: Record<string, number> = {};
  for (const r of app.db.all<{ id: string; n: number }>('SELECT id, n FROM remedy_inv WHERE player_id = ? AND n > 0', pid)) inv[r.id] = r.n;
  return { item: prod?.item ?? null, since: prod?.since ?? 0, inv };
}
const invOf = (app: App, pid: string, id: string) => app.db.get<{ n: number }>('SELECT n FROM remedy_inv WHERE player_id = ? AND id = ?', pid, id)?.n ?? 0;
function addInv(app: App, pid: string, id: string, n: number): void {
  app.db.run('INSERT INTO remedy_inv(player_id, id, n) VALUES(?, ?, ?) ON CONFLICT(player_id, id) DO UPDATE SET n = MAX(0, n + excluded.n)', pid, id, n);
}
/**
 * raftaki hazır malzemeleri çantaya al (çantaya sığdığı kadar; sığmayan rafta kalır). Zamana bağlıdır: hemen ikinci çağrı 0 alır.
 * Dönüş: alınan adet ve rafta kalan adet.
 */
export function collectRemedies(app: App, pid: string): { collected: number; left: number } {
  const prod = app.db.get<{ item: string | null; since: number }>('SELECT item, since FROM remedy_prod WHERE player_id = ?', pid);
  const def = prod?.item ? remedyById(prod.item) : undefined;
  if (!prod || !def) return { collected: 0, left: 0 };
  const now = app.now(); const lv = levelOf(app, pid, 'tedavi');
  const sh = remedyShelf(def, lv, prod.since, now, tedaviCarpani(app, pid));
  if (sh.ready <= 0) return { collected: 0, left: 0 };
  const take = Math.max(0, Math.min(sh.ready, remedyInvCap(campLevelOf(app, pid)) - invOf(app, pid, def.id)));
  const left = sh.ready - take;
  if (take > 0) addInv(app, pid, def.id, take);
  // kalan adetler rafta durur: sayaç, onları hâlâ "hazır" sayacak şekilde geri alınır
  app.db.run('UPDATE remedy_prod SET since = ? WHERE player_id = ?', sh.nextSince - left * sh.periodMs, pid);
  if (take > 0) grantCampXp(app, pid, take * CAMP_XP.remedy, 'Tedavi Odası', undefined, { silent: true });
  return { collected: take, left };
}
/** Tedavi Odası hazırlık çarpanı: Tarama Birimi × Hızlı Hazırlık araştırması (en az 0,4) */
export function tedaviCarpani(app: App, pid: string): number {
  return Math.max(0.4, taramaFactor(levelOf(app, pid, 'tarama')) * (1 - etkilerOf(app, pid).tedaviSure / 100));
}
/** bölümde kullanılan malzemeler envanterden düşer (koşu kimliğiyle bir kez; fazlası sıfırda durur) */
export function useRemedies(app: App, pid: string, runId: string, used: { id: string; count: number }[] | undefined): void {
  if (!used?.length) return;
  if (app.db.get('SELECT 1 AS x FROM remedy_use WHERE player_id = ? AND run_id = ?', pid, runId)) return;
  const clean = used.filter((u) => remedyById(u.id) && u.count > 0).map((u) => ({ id: u.id, count: Math.min(9, Math.floor(u.count)) }));
  for (const u of clean) app.db.run('UPDATE remedy_inv SET n = MAX(0, n - ?) WHERE player_id = ? AND id = ?', u.count, pid, u.id);
  app.db.run('INSERT INTO remedy_use(player_id, run_id, used, at) VALUES(?, ?, ?, ?)', pid, runId, JSON.stringify(clean), app.now());
  if (clean.length) app.emit(pid, 'camp.updated', { camp: campState(app, pid) });
}
/** bina seviyesiyle açılan kamp kozmetikleri: bir kez verilir (camp_unlocks), oyuncu profiline (me.cosmetics) yazılır */
export function grantCampUnlocks(app: App, pid: string): string[] {
  const lv = new Map(rows(app, pid).map((r) => [r.id, r.level]));
  const given: string[] = [];
  for (const c of CAMP_COSMETICS) {
    if ((lv.get(c.building) ?? 0) < c.level) continue;
    const ref = `kozmetik:${c.id}`;
    if (app.db.run('INSERT OR IGNORE INTO camp_unlocks(player_id, ref, at) VALUES(?, ?, ?)', pid, ref, app.now()) === 0) continue;
    app.grant(pid, { kind: 'kozmetik', amount: 1, ref: c.id }); given.push(c.id);
  }
  return given;
}

// ------------------------------------------------------------------ inşaat sırası (docs/14-kamp.md "İnşaat sırası")
/** gift_jeton (göç 9): sıraya alınırken harcanan satın alma hediyesi jetonu; geri verilince yine hediye jetonu sayılır */
interface QRow { player_id: string; id: BuildingId; to_level: number; jeton: number; gift_jeton: number; at: number; ses: number; oz: number }
const qRow = (app: App, pid: string) => app.db.get<QRow>('SELECT * FROM camp_queue WHERE player_id = ?', pid);
export function queuedOf(app: App, pid: string): QueuedBuild | null {
  const q = qRow(app, pid);
  return q ? { id: q.id, toLevel: q.to_level, jeton: q.jeton, at: q.at, ...(q.ses ? { sesTasi: q.ses } : {}), ...(q.oz ? { isikOzu: q.oz } : {}) } : null;
}
/** sıradaki inşaatın bedelini geri ver (jeton hediye ayrımıyla, malzemeler) */
function siraIade(app: App, pid: string, q: QRow): void {
  app.addJeton(pid, q.jeton, q.gift_jeton); app.addCurrency(pid, 'ses_tasi', q.ses ?? 0); app.addCurrency(pid, 'isik_ozu', q.oz ?? 0);
}
/** sıradaki inşaat kendiliğinden başladı bildirimi (camp-quests.ts kurar: "inşaat başlat" sayacı) */
let queuedStarted: (app: App, pid: string, id: BuildingId) => void = () => undefined;
export function onQueuedStart(fn: (app: App, pid: string, id: BuildingId) => void): void { queuedStarted = fn; }

/**
 * inşaatı başlat (bedel ödendi): "Hızlı İnşaat" teknolojisi başlama anındaki takıma, lig kademesi indirimi (Usta, 1.3.0) başlama
 * anındaki kademeye göre; ikisi toplanır. Yardım sayaçları sıfırdan.
 */
/** inşaat süresi indirimlerinin toplam tavanı (yüzde) */
export const INSAAT_INDIRIM_MAX = 60;
export function insaatSuresi(app: App, pid: string, id: BuildingId, to: number): number {
  const teamId = app.player(pid).team_id;
  // takım teknolojisi + lig indirimi + araştırma + Işık Kulesi; toplam indirim en çok %60 (en uzun inşaat bile birkaç saate inmesin)
  const pct = Math.min(INSAAT_INDIRIM_MAX, techBonus(app, teamId, 'insaat') + ustaIndirim(app, pid) + etkilerOf(app, pid).insaatSure + kuleEtki(kuleSeviyesi(app, teamId)).insaat + (gelisimAcik(app, pid) ? GELISIM_KARTI.insaatPct : 0));
  return Math.max(1, Math.round(buildCost(id, to).seconds * (1 - pct / 100)));
}
function startBuild(app: App, pid: string, id: BuildingId, to: number, at: number): void {
  const seconds = insaatSuresi(app, pid, id, to);
  app.db.run('UPDATE buildings SET upgrading_to = ?, started_at = ?, ends_at = ?, helps = 0, help_req = 0 WHERE player_id = ? AND id = ?', to, at, at + seconds * 1000, pid, id);
}

/**
 * kuyruk kuralı (sıraya alırken): bina var, en yüksek seviyede değil, bölgesi açık, süren binayla aynı değil, Merkez sınırı süren
 * inşaat bittikten SONRAKİ Merkez seviyesine göre. Dönüş: hedef seviye.
 */
function queueTarget(all: BRow[], app: App, pid: string, id: BuildingId): number {
  const r = all.find((x) => x.id === id);
  const def = BUILDINGS.find((b) => b.id === id)!;
  if (!r) return fail('YOK', 'Bina bulunamadı.');
  if (r.upgrading_to) fail('MESGUL', `${def.name} zaten yapılıyor; bitince yeniden yükseltebilirsin.`);
  const to = r.level + 1;
  if (to > def.maxLevel) fail('MAKS', `${def.name} en yüksek seviyede.`);
  if (def.campLevel && !buildingOpen(id, campLevelOf(app, pid))) fail('SART', `${def.name} için Kamp Seviyesi ${def.campLevel} gerekli.`);
  const m = all.find((x) => x.id === 'merkez');
  const merkez = m?.upgrading_to ?? m?.level ?? 1; // süren inşaat Merkez'se, bittiğindeki seviye
  if (id !== 'merkez' && to > merkez) fail('SART', `Önce Odyoloji Merkezi'ni ${to}. seviyeye yükseltmelisin.`);
  return to;
}

/**
 * süren inşaat bitti: sıradaki inşaat, öncekinin bittiği anda (çevrimdışı ya da sunucu kapalıyken de) başlar. Seviye bu arada
 * değiştiyse (ör. yönetici ayarı) ya da bina meşgulse inşaat başlamaz, bedel tamamen geri verilir.
 */
function startQueued(app: App, pid: string, at: number): void {
  const q = qRow(app, pid); if (!q) return;
  const all = rows(app, pid);
  if (surenSayisi(all) >= ustaLimit(app, pid)) return; // boş usta yok
  app.db.run('DELETE FROM camp_queue WHERE player_id = ?', pid);
  const r = all.find((x) => x.id === q.id); const def = BUILDINGS.find((b) => b.id === q.id);
  if (!r || !def || r.upgrading_to || r.level + 1 !== q.to_level || q.to_level > def.maxLevel) {
    siraIade(app, pid, q); app.walletChanged(pid);
    return;
  }
  startBuild(app, pid, q.id, q.to_level, at);
  queuedStarted(app, pid, q.id);
}

/** süresi dolan inşaatları tamamla (sorgu anında ve zamanlayıcıyla). pid verilmezse herkes için. Sıradaki inşaat kendiliğinden başlar. */
export function completeDue(app: App, pid?: string): void {
  const now = app.now();
  const teams = new Set<string>();
  const owners = new Set<string>(arastirmaTamamla(app, pid));
  // 2. tur: sıradan başlayan inşaatın süresi de dolduysa (uzun çevrimdışı, sunucu kapalıydı) o da aynı çağrıda biter
  for (let pass = 0; pass < 2; pass++) {
    const due = pid
      ? app.db.all<BRow>('SELECT * FROM buildings WHERE player_id = ? AND ends_at IS NOT NULL AND ends_at <= ?', pid, now)
      : app.db.all<BRow>('SELECT * FROM buildings WHERE ends_at IS NOT NULL AND ends_at <= ? LIMIT 500', now);
    if (!due.length) break;
    for (const r of due) {
      ensureCampXp(app, r.player_id); // geriye dönük tohum yeni seviyeden önce (iki kez sayılmasın)
      app.db.run('UPDATE buildings SET level = ?, upgrading_to = NULL, started_at = NULL, ends_at = NULL, helps = 0, help_req = 0 WHERE player_id = ? AND id = ?', r.upgrading_to!, r.player_id, r.id);
      if (r.id === 'depo' && r.level === 0) app.db.run('UPDATE players SET depot_at = ? WHERE id = ?', r.ends_at!, r.player_id);
      if (r.id === 'kutuphane' && r.level === 0) app.db.run('UPDATE camp_xp SET lib_at = ? WHERE player_id = ?', r.ends_at!, r.player_id);
      grantCampXp(app, r.player_id, CAMP_XP.build(r.id, r.upgrading_to!), `İnşaat: ${r.id} Sv ${r.upgrading_to}`, `bina:${r.id}:${r.upgrading_to}`, { silent: true });
      owners.add(r.player_id);
      feedBuilding(app, r.player_id, r.id, r.upgrading_to!);
      if (r.help_req) { const t = app.playerOrNull(r.player_id)?.team_id; if (t) teams.add(t); }
      startQueued(app, r.player_id, r.ends_at!);
    }
  }
  // boşta kalmış sıra (süren inşaat dışarıdan silindiyse, ör. yönetici ayarı): şimdi başlar
  if (pid && !owners.has(pid) && qRow(app, pid) && surenSayisi(rows(app, pid)) < ustaLimit(app, pid)) { startQueued(app, pid, now); owners.add(pid); }
  for (const o of owners) { grantCampUnlocks(app, o); app.emit(o, 'camp.updated', { camp: campState(app, o) }); }
  for (const t of teams) broadcastHelpNeeded(app, t);
}

type HelpNeeded = EvtMap['team.campHelpNeeded']['requests'];
/** takımdaki açık inşaat yardım istekleri; viewer verilirse kendi isteği ve zaten yardım ettikleri çıkarılır */
export function campHelpList(app: App, teamId: string, viewer?: string): HelpNeeded {
  const max = helpsMax(app, teamId);
  const list = app.db.all<BRow & { name: string }>(
    `SELECT b.*, p.name FROM buildings b JOIN players p ON p.id = b.player_id WHERE p.team_id = ? AND b.help_req = 1 AND b.ends_at > ? AND b.helps < ? ORDER BY b.ends_at`,
    teamId, app.now(), max);
  return list
    .filter((r) => !viewer || (r.player_id !== viewer && !app.db.get('SELECT 1 AS x FROM camp_helps WHERE player_id = ? AND building = ? AND to_level = ? AND helper_id = ?', r.player_id, r.id, r.upgrading_to!, viewer)))
    .map((r) => ({ playerId: r.player_id, name: r.name, building: r.id, endsAt: r.ends_at!, helpsReceived: r.helps, helpsMax: max }));
}
export function broadcastHelpNeeded(app: App, teamId: string): void {
  // eski istemciler yeni bina kimliklerini tanımaz: onlara yalnız eski binaların istekleri gider
  app.emitEach(app.teamMemberIds(teamId), 'team.campHelpNeeded', (pid) => ({ requests: campHelpList(app, teamId, pid).filter((r) => campVOf(app, pid) >= CAMP_V_BOLGE || LEGACY_BUILDINGS.includes(r.building)) }));
}

/** tek bir yardım; uygun değilse hata fırlatır */
function helpOnce(app: App, helperId: string, targetId: string, building: BuildingId): void {
  const h = app.player(helperId);
  const t = app.playerOrNull(targetId);
  if (!t || !h.team_id || t.team_id !== h.team_id) fail('YOK', 'Bu oyuncu takımında değil.');
  if (targetId === helperId) fail('GECERSIZ', 'Kendi inşaatına yardım edemezsin.');
  const now = app.now();
  const r = row(app, targetId, building);
  if (!r.upgrading_to || !r.ends_at || r.ends_at <= now) fail('YOK', 'Bu binada süren bir inşaat yok.');
  if (!r.help_req) fail('GECERSIZ', 'Bu inşaat için yardım istenmedi.');
  const max = helpsMax(app, h.team_id);
  if (r.helps >= max) fail('DOLU', 'Bu inşaat en çok yardımı aldı.');
  if (app.db.get('SELECT 1 AS x FROM camp_helps WHERE player_id = ? AND building = ? AND to_level = ? AND helper_id = ?', targetId, building, r.upgrading_to, helperId)) fail('TEKRAR', 'Bu inşaata zaten yardım ettin.');
  const remainingSec = Math.ceil((r.ends_at - now) / 1000);
  // Dayanışma araştırması + Güçlü El teknolojisi + yardım edenin Destekçi görevi (+%20)
  const deger = etkilerOf(app, targetId).yardimDegeri + techBonus(app, h.team_id, 'yardimdeger') + (h.takim_gorev === 'destek' ? 20 : 0);
  const seconds = Math.min(remainingSec, Math.round(helpReductionSec(remainingSec) * (1 + deger / 100)));
  app.db.run('INSERT INTO camp_helps(player_id, building, to_level, helper_id, at) VALUES(?, ?, ?, ?, ?)', targetId, building, r.upgrading_to, helperId, now);
  app.db.run('UPDATE buildings SET ends_at = ends_at - ?, helps = helps + 1 WHERE player_id = ? AND id = ?', seconds * 1000, targetId, building);
  const day = dayKey(now);
  if (app.dailyInc(helperId, day, 'camp_help') <= CAMP_HELP_REWARD_DAILY) { app.addCurrency(helperId, 'jeton', CAMP_HELP_REWARD); app.walletChanged(helperId); }
  addContrib(app, h.team_id!, helperId, { helps: 1 });
  yardimPuani(app, helperId, h.team_id!); // 2.0: Takım Puanı ve takım XP'si
  if (campVOf(app, targetId) >= CAMP_V_BOLGE || LEGACY_BUILDINGS.includes(building)) app.emit(targetId, 'camp.helped', { from: helperId, name: h.name, building, seconds });
  completeDue(app, targetId);
  app.emit(targetId, 'camp.updated', { camp: campState(app, targetId) });
}

export const campHandlers: Handlers = {
  'camp.state': (app, s) => { completeDue(app, s.pid); grantCampUnlocks(app, s.pid); syncCampRewards(app, s.pid); return { camp: campState(app, s.pid), wallet: app.wallet(s.pid) }; },
  'camp.remedy.make': (app, s, { item }) => {
    completeDue(app, s.pid);
    const lv = levelOf(app, s.pid, 'tedavi');
    if (lv <= 0) fail('SART', 'Önce Tedavi Odası’nı kur.');
    const def = item ? remedyById(item) : null;
    if (item && !def) fail('YOK', 'Bu malzeme bilinmiyor.');
    if (def && def.level > lv) fail('SART', `${def.name} için Tedavi Odası Sv ${def.level} gerekli.`);
    const cur = app.db.get<{ item: string | null }>('SELECT item FROM remedy_prod WHERE player_id = ?', s.pid);
    if ((cur?.item ?? null) === (item ?? null)) return { camp: campState(app, s.pid), collected: 0 };
    const { collected, left } = collectRemedies(app, s.pid);
    if (left > 0) fail('DOLU', 'Raftaki malzemeler çantana sığmıyor; önce birkaçını bölümde kullan.');
    app.db.run('INSERT INTO remedy_prod(player_id, item, since) VALUES(?, ?, ?) ON CONFLICT(player_id) DO UPDATE SET item = excluded.item, since = excluded.since', s.pid, item ?? null, app.now());
    return { camp: campState(app, s.pid), collected };
  },
  'camp.remedy.collect': (app, s) => {
    completeDue(app, s.pid);
    const { collected } = collectRemedies(app, s.pid);
    return { camp: campState(app, s.pid), collected };
  },
  'camp.upgrade': (app, s, { id }) => {
    completeDue(app, s.pid);
    const all = rows(app, s.pid);
    const limit = ustaLimit(app, s.pid);
    if (surenSayisi(all) >= limit) fail('MESGUL', limit > 1 ? 'İki usta da çalışıyor; bir sonrakini sıraya alabilirsin.' : 'Aynı anda yalnızca bir inşaat yapılabilir; bir sonrakini sıraya alabilirsin.');
    const r = all.find((x) => x.id === id);
    const def = BUILDINGS.find((b) => b.id === id)!;
    if (!r) return fail('YOK', 'Bina bulunamadı.');
    const to = r.level + 1;
    if (r.upgrading_to) fail('MESGUL', `${def.name} zaten yapılıyor; bitince yeniden yükseltebilirsin.`);
    if (to > def.maxLevel) fail('MAKS', `${def.name} en yüksek seviyede.`);
    const merkez = all.find((x) => x.id === 'merkez')?.level ?? 1;
    if (def.campLevel && !buildingOpen(id, campLevelOf(app, s.pid))) fail('SART', `${def.name} için Kamp Seviyesi ${def.campLevel} gerekli.`);
    if (id !== 'merkez' && to > merkez) fail('SART', `Önce Odyoloji Merkezi'ni ${to}. seviyeye yükseltmelisin.`);
    bedelOde(app, s.pid, id, to);
    startBuild(app, s.pid, id, to, app.now());
    return { camp: campState(app, s.pid), wallet: app.walletChanged(s.pid) };
  },
  'camp.queue': (app, s, { id }) => {
    completeDue(app, s.pid);
    const all = rows(app, s.pid);
    // boş usta varsa sıra beklemez: hemen başlar (aynı kurallar, aynı bedel)
    if (surenSayisi(all) < ustaLimit(app, s.pid)) {
      const to = queueTarget(all, app, s.pid, id);
      bedelOde(app, s.pid, id, to);
      startBuild(app, s.pid, id, to, app.now());
      queuedStarted(app, s.pid, id);
      return { camp: campState(app, s.pid), wallet: app.walletChanged(s.pid), started: true };
    }
    if (qRow(app, s.pid)) fail('DOLU', 'Sırada zaten bir inşaat var; önce onu sıradan çıkar.');
    const to = queueTarget(all, app, s.pid, id);
    const b = bedelOde(app, s.pid, id, to);
    app.db.run('INSERT INTO camp_queue(player_id, id, to_level, jeton, gift_jeton, at, ses, oz) VALUES(?, ?, ?, ?, ?, ?, ?, ?)', s.pid, id, to, b.jeton, b.gift, app.now(), b.ses, b.oz);
    return { camp: campState(app, s.pid), wallet: app.walletChanged(s.pid), started: false };
  },
  'camp.unqueue': (app, s) => {
    completeDue(app, s.pid);
    const q = qRow(app, s.pid);
    if (!q) return fail('YOK', 'Sırada bir inşaat yok.');
    app.db.run('DELETE FROM camp_queue WHERE player_id = ?', s.pid);
    siraIade(app, s.pid, q);
    return { camp: campState(app, s.pid), wallet: app.walletChanged(s.pid), refunded: q.jeton };
  },
  'camp.speedup': (app, s, { id, item, count }) => {
    completeDue(app, s.pid);
    const r = row(app, s.pid, id);
    const now = app.now();
    if (!r.upgrading_to || !r.ends_at) fail('YOK', 'Bu binada süren bir inşaat yok.');
    if (item === 'kristal') {
      const remaining = Math.ceil((r.ends_at! - now) / 1000);
      app.spend(s.pid, 'kristal', crystalsToFinish(remaining));
      app.db.run('UPDATE buildings SET ends_at = ? WHERE player_id = ? AND id = ?', now, s.pid, id);
    } else {
      const n = count ?? 1;
      const remaining = Math.ceil((r.ends_at! - now) / 1000);
      const useful = Math.min(n, Math.ceil(remaining / SPEEDUP_SEC[item]));
      app.spend(s.pid, item, useful);
      // en erken "şimdi" biter: artan süre sıradaki inşaata (ya da yeni deponun üretimine) taşmaz
      app.db.run('UPDATE buildings SET ends_at = MAX(?, ends_at - ?) WHERE player_id = ? AND id = ?', now, useful * SPEEDUP_SEC[item] * 1000, s.pid, id);
    }
    completeDue(app, s.pid);
    if (r.help_req) { const t = app.player(s.pid).team_id; if (t) broadcastHelpNeeded(app, t); }
    return { camp: campState(app, s.pid), wallet: app.walletChanged(s.pid) };
  },
  'camp.collect': (app, s) => {
    completeDue(app, s.pid);
    const p = app.player(s.pid);
    const level = row(app, s.pid, 'depo').level;
    const now = app.now();
    let collected = 0; let tasAl = 0; let ozAl = 0;
    if (level <= 0) app.db.run('UPDATE players SET depot_at = ? WHERE id = ?', now, s.pid);
    else {
      const ek = etkilerOf(app, s.pid); // araştırma ve yoldaş üretim etkileri (yüzde)
      const tid = p.team_id; // takım: Ortak Depo ve Taş Yolu teknolojileri, Işık Kulesi
      const depoPct = ek.depoJeton + techBonus(app, tid, 'depo') + kuleEtki(kuleSeviyesi(app, tid)).depo + bolgeDepoPct(app, tid) + (gelisimAcik(app, s.pid) ? GELISIM_KARTI.depoPct : 0);
      const rate = binaEtki.depoJeton(level) * (1 + depoPct / 100); // jeton/saat (2.0: Sv ≤ 15 1.3 ile aynı)
      const capMs = depotCapH(app, s.pid) * HOUR_MS;
      const elapsed = Math.max(0, now - p.depot_at);
      collected = Math.floor((Math.min(elapsed, capMs) / HOUR_MS) * rate);
      const nextAt = elapsed >= capMs ? now : p.depot_at + Math.round((collected / rate) * HOUR_MS);
      // 2.0 malzemeleri: jetonla aynı süre üzerinden; kesir bir sonraki toplamaya kalır (az üretim kaybolmasın)
      const saat = Math.max(0, nextAt - p.depot_at) / HOUR_MS;
      const tas = (p.tas_kalan ?? 0) + binaEtki.depoTas(level) * (1 + (ek.tasUretim + techBonus(app, tid, 'malzeme')) / 100) * saat; const oz = (p.oz_kalan ?? 0) + binaEtki.depoOz(level) * (1 + ek.ozUretim / 100) * saat;
      tasAl = Math.floor(tas); ozAl = Math.floor(oz);
      app.db.run('UPDATE players SET depot_at = ?, jeton = jeton + ?, ses_tasi = ses_tasi + ?, isik_ozu = isik_ozu + ?, tas_kalan = ?, oz_kalan = ? WHERE id = ?',
        nextAt, collected, tasAl, ozAl, tas - tasAl, oz - ozAl, s.pid);
      const xp = Math.min(CAMP_XP.depotMax, Math.floor(collected / CAMP_XP.depotPer));
      if (xp > 0) grantCampXp(app, s.pid, xp, 'Kulak Deposu', undefined, { silent: true });
    }
    return { camp: campState(app, s.pid), wallet: app.walletChanged(s.pid), collected, ...(tasAl ? { sesTasi: tasAl } : {}), ...(ozAl ? { isikOzu: ozAl } : {}) };
  },
  'camp.help.request': (app, s, { id }) => {
    completeDue(app, s.pid);
    const { t } = requireTeam(app, s.pid);
    const r = row(app, s.pid, id);
    if (!r.upgrading_to) fail('YOK', 'Bu binada süren bir inşaat yok.');
    app.db.run('UPDATE buildings SET help_req = 1 WHERE player_id = ? AND id = ?', s.pid, id);
    broadcastHelpNeeded(app, t.id);
    return { camp: campState(app, s.pid) };
  },
  'team.camp.help': (app, s, { playerId, building }) => {
    const { t } = requireTeam(app, s.pid);
    completeDue(app, playerId);
    helpOnce(app, s.pid, playerId, building);
    broadcastHelpNeeded(app, t.id);
    return { given: 1 };
  },
  'team.camp.helpAll': (app, s) => {
    const { t } = requireTeam(app, s.pid);
    completeDue(app);
    let given = 0;
    for (const req of campHelpList(app, t.id, s.pid)) { helpOnce(app, s.pid, req.playerId, req.building); given++; }
    if (given) broadcastHelpNeeded(app, t.id);
    return { given };
  },
};
