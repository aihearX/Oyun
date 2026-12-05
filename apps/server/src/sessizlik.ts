/**
 * 2.0 Ortak düşman: Büyük Sessizlik ve Bekçileri (docs/surum-2/plan.md §2, aşama E). Kurallar @odi/shared sessizlik.ts'te.
 *  - Haftalık, sunucu geneli tek can havuzu: her oyuncunun bitirdiği bölüm hasar verir (güç çarpanı, araştırma, yoldaş, teknoloji,
 *    takım görevi). Can, geçen 7 günde bölüm bitiren gerçek oyuncu sayısından haftanın ilk vuruşunda sabitlenir (sahte sayı yok).
 *  - Kişisel eşikler hemen ödül kutusuna; sunucu kademeleri ve takım sırası hafta dönünce (o hafta en az 1 hasar vuran herkese).
 *  - Bekçi: Pazartesi-Cumartesi her gün takıma özel bir Bekçi (takım başına can); yenilince takıma hediye ve Büyük Sessizlik'e ek hasar.
 *  - Takım görevi (Keşifçi, Koruyucu, Destekçi): her üye kendisi seçer, haftada bir değişir.
 */
import {
  BEKCILER, BEKCI_EK_HASAR, BEKCI_HEDIYE, INBOX_TEXT, SESSIZLIK, TAKIM_GOREVLERI, bekciCani, gucCarpani, sessizlikCani,
  type Odul, type SessizlikDurum, type TakimGorevi,
} from '@odi/shared';
import { fail, type App, type Grant, type Handlers } from './app';
import { systemMessage, teamRoom } from './chat';
import { createGift, techBonus } from './teamextra';
import { etkilerOf } from './arastirma';
import { oyuncuGucu } from './guc';
import { DAY_MS, dayKey } from './time';

export const SESSIZLIK_SCHEMA = `
CREATE TABLE IF NOT EXISTS sessizlik_hafta(week TEXT PRIMARY KEY, hp INTEGER NOT NULL, hasar INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessizlik_oyuncu(week TEXT NOT NULL, player_id TEXT NOT NULL, hasar INTEGER NOT NULL DEFAULT 0, esik INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(week, player_id));
CREATE TABLE IF NOT EXISTS sessizlik_takim(week TEXT NOT NULL, team_id TEXT NOT NULL, hasar INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(week, team_id));
CREATE TABLE IF NOT EXISTS bekci(gun TEXT NOT NULL, team_id TEXT NOT NULL, bekci TEXT NOT NULL, hp INTEGER NOT NULL, hasar INTEGER NOT NULL DEFAULT 0, yenildi_at INTEGER, PRIMARY KEY(gun, team_id));
`;

const odulGrant = (o: Odul[], ref: string): Grant[] => o.map((x) => ({ kind: x.kind, amount: x.amount, ref }));
/** haftanın günü (0 Pazartesi … 6 Pazar) */
const haftaGunu = (app: App) => Math.min(6, Math.floor((app.now() - app.week().startsAt) / DAY_MS));
/** bugünün Bekçisi (Pazar yok) */
export const bugununBekcisi = (app: App) => { const g = haftaGunu(app); return g < 6 ? BEKCILER[g]! : null; };

function hafta(app: App): { week: string; hp: number; hasar: number } {
  const week = app.week().key;
  let r = app.db.get<{ hp: number; hasar: number }>('SELECT hp, hasar FROM sessizlik_hafta WHERE week = ?', week);
  if (!r) {
    const aktif = app.db.get<{ n: number }>('SELECT COUNT(DISTINCT player_id) AS n FROM progress_runs WHERE at > ?', app.now() - 7 * DAY_MS)?.n ?? 0;
    app.db.run('INSERT OR IGNORE INTO sessizlik_hafta(week, hp, hasar) VALUES(?, ?, 0)', week, sessizlikCani(aktif));
    r = app.db.get<{ hp: number; hasar: number }>('SELECT hp, hasar FROM sessizlik_hafta WHERE week = ?', week)!;
  }
  return { week, ...r };
}
export const gorevOf = (app: App, pid: string): TakimGorevi | null => (app.playerOrNull(pid)?.takim_gorev as TakimGorevi) || null;

/**
 * bitirilen bölümün hasarı (progress.ts; Rahat ve yönetici koşusu çağırmaz). Dönüş: Büyük Sessizlik'e verilen hasar ve Bekçi yenildiyse
 * onun adı.
 */
export function sessizlikVurus(app: App, pid: string, teamId: string | null, stars: number, boss: boolean, ekCarpan = 1): { hasar: number; bekciYenildi?: string } {
  const taban = (SESSIZLIK.hasarYildiz[Math.max(0, Math.min(3, stars))] ?? 0) * (boss ? 2 : 1);
  if (taban <= 0) return { hasar: 0 };
  const ek = etkilerOf(app, pid);
  const gorev = gorevOf(app, pid);
  const pct = ek.ortakHasar + techBonus(app, teamId, 'ortak') + (gorev === 'koruyucu' ? 10 : 0);
  const pazar = haftaGunu(app) === 6;
  const hasar = Math.round(taban * gucCarpani(oyuncuGucu(app, pid)) * (1 + pct / 100) * (pazar ? 2 : 1) * ekCarpan);
  const h = hafta(app);
  app.db.run('UPDATE sessizlik_hafta SET hasar = hasar + ? WHERE week = ?', hasar, h.week);
  app.db.run('INSERT INTO sessizlik_oyuncu(week, player_id, hasar) VALUES(?, ?, ?) ON CONFLICT(week, player_id) DO UPDATE SET hasar = hasar + excluded.hasar', h.week, pid, hasar);
  if (teamId) app.db.run('INSERT INTO sessizlik_takim(week, team_id, hasar) VALUES(?, ?, ?) ON CONFLICT(week, team_id) DO UPDATE SET hasar = hasar + excluded.hasar', h.week, teamId, hasar);
  esikleriVer(app, pid, h.week);
  // Bekçi: takımın bugünkü Bekçisine aynı hasar (ralli gücü araştırması da eklenir)
  let bekciYenildi: string | undefined;
  const b = bugununBekcisi(app);
  if (teamId && b) {
    const gun = dayKey(app.now());
    let r = app.db.get<{ hp: number; hasar: number; yenildi_at: number | null }>('SELECT hp, hasar, yenildi_at FROM bekci WHERE gun = ? AND team_id = ?', gun, teamId);
    if (!r) {
      app.db.run('INSERT OR IGNORE INTO bekci(gun, team_id, bekci, hp, hasar) VALUES(?, ?, ?, ?, 0)', gun, teamId, b.id, bekciCani(app.teamMemberIds(teamId).length));
      r = app.db.get('SELECT hp, hasar, yenildi_at FROM bekci WHERE gun = ? AND team_id = ?', gun, teamId)!;
    }
    if (!r.yenildi_at) {
      const bh = Math.round(hasar * (1 + ek.ralliHasar / 100));
      app.db.run('UPDATE bekci SET hasar = MIN(hp, hasar + ?) WHERE gun = ? AND team_id = ?', bh, gun, teamId);
      if (r.hasar + bh >= r.hp) {
        app.db.run('UPDATE bekci SET yenildi_at = ? WHERE gun = ? AND team_id = ? AND yenildi_at IS NULL', app.now(), gun, teamId);
        createGift(app, teamId, { id: 'sistem', name: 'Takım' }, `${b.ad} yenildi`, odulGrant(BEKCI_HEDIYE, `bekci:${gun}`), app.teamMemberIds(teamId));
        app.db.run('UPDATE sessizlik_hafta SET hasar = hasar + ? WHERE week = ?', BEKCI_EK_HASAR, h.week);
        app.db.run('UPDATE sessizlik_takim SET hasar = hasar + ? WHERE week = ? AND team_id = ?', BEKCI_EK_HASAR, h.week, teamId);
        systemMessage(app, teamRoom(teamId), `${b.ad} yenildi! Hediyeler Takım › Hediyeler'de. ${b.ders}`);
        bekciYenildi = b.ad;
      }
    }
  }
  return { hasar, ...(bekciYenildi ? { bekciYenildi } : {}) };
}

function esikleriVer(app: App, pid: string, week: string): void {
  const r = app.db.get<{ hasar: number; esik: number }>('SELECT hasar, esik FROM sessizlik_oyuncu WHERE week = ? AND player_id = ?', week, pid);
  if (!r) return;
  let e = r.esik;
  while (e < SESSIZLIK.esikler.length && r.hasar >= SESSIZLIK.esikler[e]!.need) {
    const at = app.now();
    for (const g of odulGrant(SESSIZLIK.esikler[e]!.odul, `sessizlik:${week}:${e}`)) app.addInbox(pid, g, `Büyük Sessizlik: ${SESSIZLIK.esikler[e]!.need} hasar eşiği`, at);
    e++;
  }
  if (e !== r.esik) app.db.run('UPDATE sessizlik_oyuncu SET esik = ? WHERE week = ? AND player_id = ?', e, week, pid);
}

/** hafta kapanışı: ulaşılan sunucu kademeleri her katılana, takım sırası ödülleri ilk 3 takımın üyelerine (ödül kutusu) */
export function sessizlikKapanis(app: App, oldWeek: string): void {
  const h = app.db.get<{ hp: number; hasar: number }>('SELECT hp, hasar FROM sessizlik_hafta WHERE week = ?', oldWeek);
  if (!h) return;
  const kademe = SESSIZLIK.kademeler.filter((k) => h.hasar >= k.oran * h.hp);
  const katilan = app.db.all<{ player_id: string }>('SELECT player_id FROM sessizlik_oyuncu WHERE week = ? AND hasar > 0', oldWeek);
  for (const { player_id } of katilan) {
    if (!app.playerOrNull(player_id)) continue;
    const at = app.now();
    kademe.forEach((k, i) => { for (const g of odulGrant(k.odul, `sessizlik-k:${oldWeek}:${i}`)) app.addInbox(player_id, g, `Büyük Sessizlik ${oldWeek}: ${i + 1}. kademe`, at); });
  }
  const ilk3 = app.db.all<{ team_id: string }>('SELECT s.team_id FROM sessizlik_takim s JOIN teams t ON t.id = s.team_id WHERE s.week = ? AND s.hasar > 0 ORDER BY s.hasar DESC LIMIT 3', oldWeek);
  ilk3.forEach(({ team_id }, i) => {
    const at = app.now();
    for (const m of app.teamMemberIds(team_id)) for (const g of odulGrant(SESSIZLIK.takimSira[i]!, `sessizlik-t:${oldWeek}`)) app.addInbox(m, g, `Büyük Sessizlik ${oldWeek}: takımın ${i + 1}. oldu`, at);
    systemMessage(app, teamRoom(team_id), `Büyük Sessizlik haftası bitti: takımımız ${i + 1}. oldu! Ödüller ödül kutusunda.`);
  });
}

export function sessizlikDurum(app: App, pid: string): SessizlikDurum {
  const h = hafta(app); const w = app.week(); const p = app.player(pid);
  const ben = app.db.get<{ hasar: number; esik: number }>('SELECT hasar, esik FROM sessizlik_oyuncu WHERE week = ? AND player_id = ?', h.week, pid) ?? { hasar: 0, esik: 0 };
  const enIyi = app.db.all<{ teamId: string; name: string; emblem: string; hasar: number }>(
    'SELECT s.team_id AS teamId, t.name, t.emblem, s.hasar FROM sessizlik_takim s JOIN teams t ON t.id = s.team_id WHERE s.week = ? ORDER BY s.hasar DESC LIMIT 5', h.week).map((x) => ({ ...x }));
  let takim: SessizlikDurum['takim'] = null; let bekci: SessizlikDurum['bekci'] = null;
  if (p.team_id) {
    const th = app.db.get<{ hasar: number }>('SELECT hasar FROM sessizlik_takim WHERE week = ? AND team_id = ?', h.week, p.team_id)?.hasar ?? 0;
    const ust = th > 0 ? app.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM sessizlik_takim WHERE week = ? AND hasar > ?', h.week, th)!.n : null;
    takim = { hasar: th, sira: ust === null ? null : ust + 1 };
    const b = bugununBekcisi(app);
    if (b) {
      const r = app.db.get<{ hp: number; hasar: number; yenildi_at: number | null }>('SELECT hp, hasar, yenildi_at FROM bekci WHERE gun = ? AND team_id = ?', dayKey(app.now()), p.team_id);
      bekci = { ...b, hp: r?.hp ?? bekciCani(app.teamMemberIds(p.team_id).length), hasar: r?.hasar ?? 0, yenildi: !!r?.yenildi_at };
    }
  }
  const kademe = SESSIZLIK.kademeler.filter((k) => h.hasar >= k.oran * h.hp).length;
  return {
    hafta: { hp: h.hp, hasar: h.hasar, kademe, bitis: w.endsAt, pazar: haftaGunu(app) === 6 },
    ben: { hasar: ben.hasar, esik: ben.esik, gorev: gorevOf(app, pid), gorevDegisir: Math.max(0, (p.gorev_at ?? 0) + 7 * DAY_MS - app.now()) },
    takim, enIyi, bekci, carpan: Math.round(gucCarpani(oyuncuGucu(app, pid)) * 100) / 100,
  };
}

export const sessizlikHandlers: Handlers = {
  'sessizlik.durum': (app, s) => ({ durum: sessizlikDurum(app, s.pid) }),
  'sessizlik.gorev': (app, s, { gorev }) => {
    const p = app.player(s.pid);
    if (!p.team_id) fail('TAKIM_YOK', 'Görev seçmek için bir takımda olmalısın.');
    if (!TAKIM_GOREVLERI.some((g) => g.id === gorev)) fail('GECERSIZ', 'Bilinmeyen görev.');
    if (p.takim_gorev && (p.gorev_at ?? 0) + 7 * DAY_MS > app.now() && p.takim_gorev !== gorev) fail('BEKLE', 'Görevini haftada bir değiştirebilirsin.');
    app.db.run('UPDATE players SET takim_gorev = ?, gorev_at = ? WHERE id = ?', gorev, app.now(), s.pid);
    return { durum: sessizlikDurum(app, s.pid) };
  },
};
export { INBOX_TEXT };
