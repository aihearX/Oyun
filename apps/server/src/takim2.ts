/**
 * 2.0 Takım çekirdeği (docs/surum-2/plan.md §2, aşama D): Takım Puanı (parayla alınmaz), Takım Mağazası (haftalık sınırlı), Işık
 * Kulesi (takımca yükseltilen ortak yapı; her üyeye depo ve inşaat etkisi), malzeme istekleri (takım arkadaşına Ses Taşı / Işık Özü).
 * Kurallar @odi/shared takim2.ts'te; burada sunucu durumu ve işlemler.
 */
import {
  KALICI_USTA, KULE_MAX, MALZEME_ISTEK, TAKIM_MAGAZA, TP, YOLDASLAR, kuleBedeli, kuleEtki, kuleKapisi, rafAcik, takimUyeSiniri,
  type MalzemeIstegi, type Takim2Durum,
} from '@odi/shared';
import { fail, rid, type App, type Handlers } from './app';
import { systemMessage, teamRoom } from './chat';
import { requireTeam } from './teams';
import { addContrib, addTeamXp, broadcastExtra, teamLevel, tpEkle } from './teamextra';
export { tpEkle };
import { parcaEkle } from './arastirma';
import { dayKey, HOUR_MS } from './time';

/** tablolar ve sütunlar (göç 26) */
export const TAKIM2_SCHEMA = `
CREATE TABLE IF NOT EXISTS takim_magaza(week TEXT NOT NULL, player_id TEXT NOT NULL, urun TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(week, player_id, urun));
CREATE TABLE IF NOT EXISTS malzeme_istek(id TEXT PRIMARY KEY, team_id TEXT NOT NULL, player_id TEXT NOT NULL, kind TEXT NOT NULL, need INTEGER NOT NULL, got INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS malzeme_istek_takim ON malzeme_istek(team_id, expires_at);
`;

// ------------------------------------------------------------------------------------------------ takım seviyesi ve kule
export const takimSeviyesi = (app: App, teamId: string) => teamLevel(app.team(teamId)?.xp ?? 0);
/** takımın üye sınırı (takım seviyesiyle büyür; takim2.ts takimUyeSiniri) */
export const uyeSiniri = (app: App, teamId: string) => takimUyeSiniri(takimSeviyesi(app, teamId));
interface KuleRow { kule_level: number; kule_jeton: number; kule_tas: number }
const kuleOf = (app: App, teamId: string | null): KuleRow =>
  (teamId ? app.db.get<KuleRow>('SELECT kule_level, kule_jeton, kule_tas FROM teams WHERE id = ?', teamId) : undefined) ?? { kule_level: 0, kule_jeton: 0, kule_tas: 0 };
/** oyuncunun takımının Işık Kulesi seviyesi (takımı yoksa 0) */
export const kuleSeviyesi = (app: App, teamId: string | null) => kuleOf(app, teamId).kule_level;

// ------------------------------------------------------------------------------------------------ Takım Puanı
/** kamp inşaatına yardım: Takım Puanı (günde en çok TP.yardimGunluk yardım sayılır) ve takım XP'si */
export function yardimPuani(app: App, helperId: string, teamId: string): void {
  if (app.dailyInc(helperId, dayKey(app.now()), 'tp_yardim') <= TP.yardimGunluk) tpEkle(app, helperId, TP.yardim);
  addTeamXp(app, teamId, 2);
}

// ------------------------------------------------------------------------------------------------ durum
const acikIstekler = (app: App, teamId: string): MalzemeIstegi[] =>
  app.db.all<{ id: string; player_id: string; name: string; kind: 'sesTasi' | 'isikOzu'; need: number; got: number; expires_at: number }>(
    `SELECT m.id, m.player_id, p.name, m.kind, m.need, m.got, m.expires_at FROM malzeme_istek m JOIN players p ON p.id = m.player_id
      WHERE m.team_id = ? AND m.expires_at > ? AND m.got < m.need ORDER BY m.at`, teamId, app.now())
    .map((r) => ({ id: r.id, from: r.player_id, fromName: r.name, kind: r.kind, need: r.need, got: r.got, expiresAt: r.expires_at }));

export function takim2Durum(app: App, pid: string, teamId: string): Takim2Durum {
  const w = app.week();
  const alinan: Record<string, number> = {};
  for (const r of app.db.all<{ urun: string; n: number }>('SELECT urun, n FROM takim_magaza WHERE week = ? AND player_id = ?', w.key, pid)) alinan[r.urun] = r.n;
  const seviye = takimSeviyesi(app, teamId); const k = kuleOf(app, teamId);
  const sonraki = k.kule_level < KULE_MAX ? k.kule_level + 1 : null;
  const kapi = sonraki && seviye < kuleKapisi(sonraki) ? kuleKapisi(sonraki) : null;
  return {
    puan: app.player(pid).takim_puani ?? 0, alinan, seviye, uyeSiniri: takimUyeSiniri(seviye),
    kule: { level: k.kule_level, jeton: k.kule_jeton, sesTasi: k.kule_tas, need: sonraki ? kuleBedeli(sonraki) : null, kapi },
    istekler: acikIstekler(app, teamId), haftaBitis: w.endsAt,
  };
}
const yayinla = (app: App, teamId: string) => {
  app.emitEach(app.teamMemberIds(teamId), 'takim2.updated', (pid) => ({ durum: takim2Durum(app, pid, teamId) }));
};

// ------------------------------------------------------------------------------------------------ işlemler
export const takim2Handlers: Handlers = {
  'takim2.durum': (app, s) => { const { t } = requireTeam(app, s.pid); return { durum: takim2Durum(app, s.pid, t.id) }; },

  'takim2.magaza.al': (app, s, { urun, yoldas }) => {
    const { t } = requireTeam(app, s.pid);
    const u = TAKIM_MAGAZA.find((x) => x.id === urun); if (!u) return fail('YOK', 'Bu ürün bilinmiyor.');
    if (!rafAcik(u.raf, takimSeviyesi(app, t.id))) fail('SART', `Bu raf takım Sv ${u.raf === 2 ? 3 : 8} ile açılır.`);
    const w = app.week();
    const once = app.db.get<{ n: number }>('SELECT n FROM takim_magaza WHERE week = ? AND player_id = ? AND urun = ?', w.key, s.pid, urun)?.n ?? 0;
    if (once >= u.haftalik) fail('SINIR', `Bu ürün haftada en çok ${u.haftalik} kez alınır; pazartesi yenilenir.`);
    const parca = u.icerik.find((c) => c.kind === 'parca');
    if (parca && !YOLDASLAR.some((y) => y.id === yoldas)) fail('GECERSIZ', 'Parçaların gideceği yoldaşı seç.');
    if (app.db.run('UPDATE players SET takim_puani = takim_puani - ? WHERE id = ? AND takim_puani >= ?', u.fiyat, s.pid, u.fiyat) === 0) fail('YETERSIZ', `${u.fiyat} Takım Puanı gerekli.`);
    app.db.run('INSERT INTO takim_magaza(week, player_id, urun, n) VALUES(?, ?, ?, 1) ON CONFLICT(week, player_id, urun) DO UPDATE SET n = n + 1', w.key, s.pid, urun);
    for (const c of u.icerik) {
      if (c.kind === 'sesTasi') app.addCurrency(s.pid, 'ses_tasi', c.amount);
      else if (c.kind === 'isikOzu') app.addCurrency(s.pid, 'isik_ozu', c.amount);
      else if (c.kind === 'parca') parcaEkle(app, s.pid, yoldas!, c.amount);
      else if (c.kind === 'usta2Saat') {
        const p = app.player(s.pid); const now = app.now();
        if ((p.usta2_until ?? 0) < KALICI_USTA) app.db.run('UPDATE players SET usta2_until = ? WHERE id = ?', Math.max(now, p.usta2_until ?? 0) + c.amount * HOUR_MS, s.pid);
      } else app.addCurrency(s.pid, c.kind, c.amount);
    }
    return { durum: takim2Durum(app, s.pid, t.id), wallet: app.walletChanged(s.pid) };
  },

  'takim2.kule.bagis': (app, s, { jeton, sesTasi }) => {
    const { p, t } = requireTeam(app, s.pid);
    const k = kuleOf(app, t.id);
    if (k.kule_level >= KULE_MAX) fail('MAKS', 'Işık Kulesi en yüksek seviyede.');
    const to = k.kule_level + 1;
    if (takimSeviyesi(app, t.id) < kuleKapisi(to)) fail('SART', `Işık Kulesi Sv ${to} için takım Sv ${kuleKapisi(to)} gerekli.`);
    const need = kuleBedeli(to);
    const j = Math.max(0, Math.min(jeton ?? 0, need.jeton - k.kule_jeton));
    const ts = Math.max(0, Math.min(sesTasi ?? 0, need.sesTasi - k.kule_tas));
    if (j <= 0 && ts <= 0) fail('GECERSIZ', 'Bu seviye için o kaynak doldu; diğerini bağışla.');
    // satın alma hediyesi jetonu bağışlanamaz (takım teknolojisiyle aynı kural)
    if (j > 0) app.spendDonatable(p.id, j);
    if (ts > 0) app.spend(p.id, 'ses_tasi', ts);
    let level = k.kule_level; let kj = k.kule_jeton + j; let kt = k.kule_tas + ts;
    const n = kuleBedeli(level + 1);
    if (kj >= n.jeton && kt >= n.sesTasi) {
      level++; kj = 0; kt = 0;
      systemMessage(app, teamRoom(t.id), `Işık Kulesi ${level}. seviyeye yükseldi! Herkese depo üretimi +%${kuleEtki(level).depo}, inşaat süresi −%${kuleEtki(level).insaat}.`);
    }
    app.db.run('UPDATE teams SET kule_level = ?, kule_jeton = ?, kule_tas = ? WHERE id = ?', level, kj, kt, t.id);
    const tp = Math.floor(j / 100) * TP.kule100 + Math.floor(ts / 10) * TP.kuleTas10;
    tpEkle(app, p.id, tp);
    addContrib(app, t.id, p.id, { donated: j + ts * 10 });
    addTeamXp(app, t.id, j / 10 + ts);
    broadcastExtra(app, t.id); yayinla(app, t.id);
    return { durum: takim2Durum(app, s.pid, t.id), wallet: app.walletChanged(s.pid) };
  },

  'takim2.malzeme.iste': (app, s, { kind, need }) => {
    const { p, t } = requireTeam(app, s.pid);
    const now = app.now(); const day = dayKey(now);
    if (app.db.get('SELECT 1 AS x FROM malzeme_istek WHERE player_id = ? AND expires_at > ? AND got < need', s.pid, now)) fail('DOLU', 'Açık bir isteğin var; o dolunca ya da süresi bitince yenisini açabilirsin.');
    if (app.dailyCount(s.pid, day, 'malzeme_istek') >= MALZEME_ISTEK.gunluk) fail('LIMIT', `Günde en çok ${MALZEME_ISTEK.gunluk} malzeme isteği açılır.`);
    const sv = takimSeviyesi(app, t.id);
    const sinir = kind === 'sesTasi' ? MALZEME_ISTEK.tasSinir(sv) : MALZEME_ISTEK.ozSinir(sv);
    const n = Math.max(1, Math.min(sinir, Math.floor(need)));
    app.dailyInc(s.pid, day, 'malzeme_istek');
    app.db.run('INSERT INTO malzeme_istek(id, team_id, player_id, kind, need, got, at, expires_at) VALUES(?, ?, ?, ?, ?, 0, ?, ?)', rid('m'), t.id, s.pid, kind, n, now, now + MALZEME_ISTEK.sureSa * HOUR_MS);
    systemMessage(app, teamRoom(t.id), `${p.name} ${n} ${kind === 'sesTasi' ? 'Ses Taşı' : 'Işık Özü'} istiyor. Takım › Takım Mağazası › İstekler'den gönderebilirsin.`);
    yayinla(app, t.id);
    return { durum: takim2Durum(app, s.pid, t.id) };
  },

  'takim2.malzeme.ver': (app, s, { istekId, n }) => {
    const { p, t } = requireTeam(app, s.pid);
    const r = app.db.get<{ player_id: string; team_id: string; kind: 'sesTasi' | 'isikOzu'; need: number; got: number; expires_at: number }>('SELECT * FROM malzeme_istek WHERE id = ?', istekId);
    if (!r || r.team_id !== t.id || r.expires_at <= app.now() || r.got >= r.need) return fail('YOK', 'Bu istek artık açık değil.');
    if (r.player_id === s.pid) fail('GECERSIZ', 'Kendi isteğine gönderemezsin.');
    const tas = r.kind === 'sesTasi'; const day = dayKey(app.now());
    const bugun = app.dailyCount(s.pid, day, tas ? 'ver_tas' : 'ver_oz');
    const kalanGun = (tas ? MALZEME_ISTEK.gunlukVerTas : MALZEME_ISTEK.gunlukVerOz) - bugun;
    const miktar = Math.min(Math.floor(n), tas ? MALZEME_ISTEK.verTas : MALZEME_ISTEK.verOz, r.need - r.got, kalanGun);
    if (miktar <= 0) fail('LIMIT', 'Bugünkü gönderme sınırına ulaştın.');
    app.spend(s.pid, tas ? 'ses_tasi' : 'isik_ozu', miktar);
    app.addCurrency(r.player_id, tas ? 'ses_tasi' : 'isik_ozu', miktar);
    app.db.run('UPDATE malzeme_istek SET got = got + ? WHERE id = ?', miktar, istekId);
    app.dailyInc(s.pid, day, tas ? 'ver_tas' : 'ver_oz', miktar);
    tpEkle(app, s.pid, tas ? Math.floor(miktar / 2) * TP.malzemeTas2 : miktar * TP.malzemeOz1);
    addContrib(app, t.id, s.pid, { helps: 1 }); addTeamXp(app, t.id, tas ? miktar / 2 : miktar * 2);
    app.walletChanged(r.player_id);
    if (r.got + miktar >= r.need) systemMessage(app, teamRoom(t.id), `${p.name} isteği tamamladı: ${r.need} ${tas ? 'Ses Taşı' : 'Işık Özü'} yerine ulaştı.`);
    yayinla(app, t.id);
    return { durum: takim2Durum(app, s.pid, t.id), wallet: app.walletChanged(s.pid) };
  },
};
