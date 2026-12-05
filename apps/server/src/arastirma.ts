/**
 * 2.0 Araştırma ve Yoldaşlar (docs/surum-2/plan.md §1, aşama C). Kurallar @odi/shared arastirma.ts'te (tek yer); burada sunucu
 * durumu, bedel ödeme, tek araştırma kuyruğu, tamamlama ve etkilerin toplanması. Etkiler mevcut hesaplara eklenir: bölüm jetonu,
 * kalkan ve ilk vuruş (progress.ts bonusesFor), depo üretimi, inşaat süresi ve bedeli, takım yardımı (camp.ts), tedavi hazırlığı.
 */
import {
  ARASTIRMALAR, GUNLUK_PARCA, YOLDASLAR, YOLDAS_MAX_YILDIZ, arastirmaAcik, arastirmaBedeli, arastirmaById, arastirmaEtkileri,
  arastirmaToplamGuc, crystalsToFinish, gununYoldasi, yildizBedeli, yoldasEtkileri, yoldasToplamGuc,
  type ArastirmaEtki, type ArastirmaState, type YoldasEtki, type YoldasState,
} from '@odi/shared';
import { fail, type App, type Handlers } from './app';
import { dayKey } from './time';
import { techBonus } from './teamextra';

/** tablolar (göç 25; CREATE IF NOT EXISTS, tekrar çalışması güvenli) */
export const ARASTIRMA_SCHEMA = `
CREATE TABLE IF NOT EXISTS arastirma(player_id TEXT NOT NULL, id TEXT NOT NULL, level INTEGER NOT NULL, PRIMARY KEY(player_id, id));
CREATE TABLE IF NOT EXISTS arastirma_q(player_id TEXT PRIMARY KEY, id TEXT NOT NULL, to_level INTEGER NOT NULL, started_at INTEGER NOT NULL, ends_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS yoldas(player_id TEXT NOT NULL, id TEXT NOT NULL, parca INTEGER NOT NULL DEFAULT 0, yildiz INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(player_id, id));
`;

const SPEED = { m5: 300, m60: 3600, s8: 28_800 } as const;

export function arastirmaLevels(app: App, pid: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of app.db.all<{ id: string; level: number }>('SELECT id, level FROM arastirma WHERE player_id = ?', pid)) out[r.id] = r.level;
  return out;
}
export function yoldaslar(app: App, pid: string): YoldasState[] {
  const rows = new Map(app.db.all<YoldasState>('SELECT id, parca, yildiz FROM yoldas WHERE player_id = ?', pid).map((r) => [r.id, r]));
  return YOLDASLAR.map((y) => rows.get(y.id) ?? { id: y.id, parca: 0, yildiz: 0 });
}
interface QRow { id: string; to_level: number; started_at: number; ends_at: number }
const qOf = (app: App, pid: string) => app.db.get<QRow>('SELECT id, to_level, started_at, ends_at FROM arastirma_q WHERE player_id = ?', pid);

/** süresi dolan araştırmaları tamamla (pid yoksa herkes; camp.ts completeDue çağırır). Dönüş: tamamlanan oyuncular */
export function arastirmaTamamla(app: App, pid?: string): string[] {
  const now = app.now();
  const due = pid
    ? app.db.all<QRow & { player_id: string }>('SELECT * FROM arastirma_q WHERE player_id = ? AND ends_at <= ?', pid, now)
    : app.db.all<QRow & { player_id: string }>('SELECT * FROM arastirma_q WHERE ends_at <= ? LIMIT 500', now);
  for (const q of due) {
    app.db.run('INSERT INTO arastirma(player_id, id, level) VALUES(?, ?, ?) ON CONFLICT(player_id, id) DO UPDATE SET level = MAX(level, excluded.level)', q.player_id, q.id, q.to_level);
    app.db.run('DELETE FROM arastirma_q WHERE player_id = ?', q.player_id);
  }
  return due.map((q) => q.player_id);
}

export function arastirmaState(app: App, pid: string): ArastirmaState {
  const q = qOf(app, pid);
  return { levels: arastirmaLevels(app, pid), suren: q ? { id: q.id, toLevel: q.to_level, startedAt: q.started_at, endsAt: q.ends_at } : null };
}

/** toplam etkiler (araştırma + yoldaşlar; yüzde). Aynı türler toplanır. */
export type Etkiler = Record<ArastirmaEtki | YoldasEtki, number>;
export function etkilerOf(app: App, pid: string): Etkiler {
  const a = arastirmaEtkileri(arastirmaLevels(app, pid)); const y = yoldasEtkileri(yoldaslar(app, pid));
  const out = { ...a } as Etkiler;
  for (const [k, v] of Object.entries(y)) out[k as YoldasEtki] = (out[k as YoldasEtki] ?? 0) + v;
  return out;
}
/** araştırma + yoldaş gücü (binalar camp.ts'te eklenir) */
export function ekGuc(app: App, pid: string): { arastirma: number; yoldas: number } {
  return { arastirma: arastirmaToplamGuc(arastirmaLevels(app, pid)), yoldas: yoldasToplamGuc(yoldaslar(app, pid)) };
}

/**
 * günün ilk bitirişinde günün yoldaşından parça (progress.ts). Yoldaş sırası en yüksek geçilen bölümle açılır (Bölüm 3, 8, 14 …).
 * Dönüş: verilen parça ve yoldaş (yoksa null).
 */
export function gunlukParca(app: App, pid: string, highestCleared: number): { id: string; parca: number } | null {
  const day = dayKey(app.now());
  if (app.dailyCount(pid, day, 'yoldas_parca') > 0) return null;
  const idx = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  const y = gununYoldasi(idx, highestCleared); if (!y) return null;
  app.dailyInc(pid, day, 'yoldas_parca');
  parcaEkle(app, pid, y.id, GUNLUK_PARCA);
  return { id: y.id, parca: GUNLUK_PARCA };
}
/** günün yoldaşından n parça (Günün Bölümü gibi ek kaynaklar; günlük sınır çağıranda) */
export function gununYoldasParcasi(app: App, pid: string, n: number): string | null {
  const day = dayKey(app.now()); const idx = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  const y = gununYoldasi(idx, Math.max(0, (app.playerOrNull(pid)?.highest ?? 1) - 1)); if (!y) return null;
  parcaEkle(app, pid, y.id, n); return y.id;
}
export function parcaEkle(app: App, pid: string, id: string, n: number): void {
  if (!YOLDASLAR.some((y) => y.id === id) || n <= 0) return;
  app.db.run('INSERT INTO yoldas(player_id, id, parca, yildiz) VALUES(?, ?, ?, 0) ON CONFLICT(player_id, id) DO UPDATE SET parca = parca + excluded.parca', pid, id, n);
}

const durum = (app: App, pid: string) => ({ arastirma: arastirmaState(app, pid), yoldaslar: yoldaslar(app, pid), etkiler: etkilerOf(app, pid), guc: ekGuc(app, pid), serverTime: app.now() });

export const arastirmaHandlers: Handlers = {
  'arastirma.durum': (app, s) => { arastirmaTamamla(app, s.pid); return durum(app, s.pid); },
  'arastirma.baslat': (app, s, { id }) => {
    arastirmaTamamla(app, s.pid);
    const d = arastirmaById(id); if (!d) return fail('YOK', 'Bu araştırma bilinmiyor.');
    if (qOf(app, s.pid)) fail('MESGUL', 'Aynı anda bir araştırma yapılır; süren araştırma bitince yenisini başlat.');
    const levels = arastirmaLevels(app, s.pid); const to = (levels[id] ?? 0) + 1;
    if (to > d.maxLevel) fail('MAKS', `${d.ad} en yüksek seviyede.`);
    const lab = app.db.get<{ level: number }>("SELECT level FROM buildings WHERE player_id = ? AND id = 'laboratuvar'", s.pid)?.level ?? 0;
    if (!arastirmaAcik(d, lab, levels)) {
      if (lab < d.lab) fail('SART', `${d.ad} için Odyometri Odası Sv ${d.lab} gerekli.`);
      const o = d.once ? arastirmaById(d.once.id) : undefined;
      fail('SART', `Önce ${o?.ad ?? 'önceki araştırmayı'} Sv ${d.once?.level ?? 1} yap.`);
    }
    const c = arastirmaBedeli(d, to); const p = app.player(s.pid);
    if ((p.ses_tasi ?? 0) < c.sesTasi) fail('YETERSIZ', `Bu araştırma için ${c.sesTasi} Ses Taşı gerekli (sende ${p.ses_tasi ?? 0}).`);
    if ((p.isik_ozu ?? 0) < c.isikOzu) fail('YETERSIZ', `Bu araştırma için ${c.isikOzu} Işık Özü gerekli (sende ${p.isik_ozu ?? 0}).`);
    app.spend(s.pid, 'jeton', c.jeton); app.spend(s.pid, 'ses_tasi', c.sesTasi); app.spend(s.pid, 'isik_ozu', c.isikOzu);
    const now = app.now();
    // Ortak Bilgi takım teknolojisi araştırma süresini kısaltır (en çok %30)
    const sure = Math.max(1, Math.round(c.seconds * (1 - Math.min(30, techBonus(app, p.team_id, 'arastirma')) / 100)));
    app.db.run('INSERT INTO arastirma_q(player_id, id, to_level, started_at, ends_at) VALUES(?, ?, ?, ?, ?)', s.pid, id, to, now, now + sure * 1000);
    return { ...durum(app, s.pid), wallet: app.walletChanged(s.pid) };
  },
  'arastirma.hizlandir': (app, s, { item, count }) => {
    arastirmaTamamla(app, s.pid);
    const q = qOf(app, s.pid); if (!q) return fail('YOK', 'Süren bir araştırma yok.');
    const now = app.now(); const remaining = Math.ceil((q.ends_at - now) / 1000);
    if (item === 'kristal') { app.spend(s.pid, 'kristal', crystalsToFinish(remaining)); app.db.run('UPDATE arastirma_q SET ends_at = ? WHERE player_id = ?', now, s.pid); }
    else {
      const useful = Math.min(count ?? 1, Math.ceil(remaining / SPEED[item]));
      app.spend(s.pid, item, useful);
      app.db.run('UPDATE arastirma_q SET ends_at = MAX(?, ends_at - ?) WHERE player_id = ?', now, useful * SPEED[item] * 1000, s.pid);
    }
    arastirmaTamamla(app, s.pid);
    return { ...durum(app, s.pid), wallet: app.walletChanged(s.pid) };
  },
  'yoldas.yildiz': (app, s, { id }) => {
    const y = yoldaslar(app, s.pid).find((x) => x.id === id); if (!y) return fail('YOK', 'Bu yoldaş bilinmiyor.');
    if (y.yildiz >= YOLDAS_MAX_YILDIZ) fail('MAKS', 'Bu yoldaş en yüksek yıldızda.');
    const need = yildizBedeli(y.yildiz + 1);
    if (y.parca < need) fail('YETERSIZ', `${need} parça gerekli (sende ${y.parca}).`);
    app.db.run('INSERT INTO yoldas(player_id, id, parca, yildiz) VALUES(?, ?, ?, ?) ON CONFLICT(player_id, id) DO UPDATE SET parca = excluded.parca, yildiz = excluded.yildiz', s.pid, id, y.parca - need, y.yildiz + 1);
    return durum(app, s.pid);
  },
};
export { ARASTIRMALAR };
