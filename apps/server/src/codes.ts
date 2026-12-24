/**
 * Kod Gir (docs/10-sunucu.md "Kodlar"): sürpriz ödül kodları ve yönetici kodu.
 * - Ödül kodu: oyuncu başına bir kez (promo_uses birincil anahtarı), toplam kullanım sınırı, başlangıç/bitiş tarihi, açık/kapalı.
 *   Ödüller mevcut yollardan: jeton/kristal/kalkan/kozmetik ödül kutusuna, hızlandırıcılar sunucu cüzdanına.
 * - Yönetici kodu: düz metni hiçbir yerde yok; sunucu yalnızca tuzlu scrypt özetini bilir (ODI_ADMIN_CODE_HASH, varsayılan aşağıda).
 *   Doğru girilince hesap yönetici olarak işaretlenir (player_flags.admin = 1, kalıcı); "her şey açık" modu (admin_on) yönetici ekranından açılır.
 *   Yönetici hesapları adil rekabetten çıkarılır (Sıralama, Takım Ligi, takım yarışı ödülü, haftalık ödüller, savaş/baskın/lig puanı).
 * - Rozet kodları (YN-041): `ÖNEK-XXXX-XXXX`, tek kullanımlık (max_uses 1), yalnız sunucu makinesinde üretilir (createRozetCodes,
 *   `npm run kod -- kurucu --adet N`). Ödül kalıcı rozettir (rozet.ts). Rozeti zaten olan hesap ve yönetici hesabı kurucu kodunu
 *   kullanamaz; kod harcanmaz, başkasına verilebilir.
 * - Yanlış denemeler sınırlı (oyuncu 5, IP 20 / 10 dk; sunucu genelinde en çok ADMIN_CHECKS_PER_WINDOW yönetici sınaması / 10 dk) ve her deneme kaydedilir (promo_log; bilinmeyen kodun metni kaydedilmez).
 */
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import {
  CODE_PATTERN, CODE_RULES, GERI_KOD_ONEKI, ROZET_KOD_ONEKI, ROZETLER, normalizeCode, type AdminState, type CodeError, type CodeRedeemResult, type PromoCodeView, type PromoReward, type RozetId,
} from '@odi/shared';
import { COSMETICS } from '@odi/content';
import { fail, parseJson, randomCode, type App, type Handlers, type Session } from './app';
import { rankInvalidate } from './rank';
import { grantBadge, hasBadge, isRozetId, revokeBadge } from './rozet';
import { kurucuEkrani } from './kurucu-liste';
import { geriKodKullan } from './kurtarma';

export const CODES_SCHEMA = `
CREATE TABLE IF NOT EXISTS promo_codes(code TEXT PRIMARY KEY, rewards TEXT NOT NULL, max_uses INTEGER, uses INTEGER NOT NULL DEFAULT 0, starts_at INTEGER, ends_at INTEGER,
  active INTEGER NOT NULL DEFAULT 1, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, created_by TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS promo_uses(code TEXT NOT NULL, player_id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(code, player_id));
CREATE TABLE IF NOT EXISTS promo_log(at INTEGER NOT NULL, player_id TEXT NOT NULL, ip TEXT NOT NULL DEFAULT '', code TEXT NOT NULL DEFAULT '', result TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS promo_log_at ON promo_log(at);
CREATE TABLE IF NOT EXISTS player_flags(player_id TEXT PRIMARY KEY, admin INTEGER NOT NULL DEFAULT 0, admin_on INTEGER NOT NULL DEFAULT 0, admin_at INTEGER, sirala INTEGER NOT NULL DEFAULT 0);
`;

/** varsayılan yönetici kodu özeti (scrypt, N=16384 r=8 p=1, 32 bayt). Düz metin depoda yoktur; değiştirmek için ODI_ADMIN_CODE_HASH. */
export const DEFAULT_ADMIN_CODE_HASH = 'scrypt:e672d6129b15b7349e9c4c613e16586e:8b7fc65ba4a7cad2e9d412c9391a01bb8efa6ec3cae2287524561a3dc66452ab';
/** yeni özet üret (CLI: `npm run kod -- ozet`); kodu normalize eder */
export function hashAdminCode(code: string): string {
  const salt = randomBytes(16).toString('hex');
  return `scrypt:${salt}:${scryptSync(normalizeCode(code), salt, 32, { N: 16384, r: 8, p: 1 }).toString('hex')}`;
}
export function checkAdminCode(app: App, code: string): boolean {
  const [alg, salt, hex] = (app.cfg.adminCodeHash || DEFAULT_ADMIN_CODE_HASH).split(':');
  if (alg !== 'scrypt' || !salt || !hex || hex.length !== 64) return false;
  try { return timingSafeEqual(scryptSync(code, salt, 32, { N: 16384, r: 8, p: 1 }), Buffer.from(hex, 'hex')); } catch { return false; }
}

// ------------------------------------------------------------------ yönetici bayrağı
/** yönetici olarak işaretli hesaplar (kalıcı). Takım toplamları (Takım Ligi, takım sıralaması) yalnız bunları çıkarır: silinen
 *  hesabın katkısı anonim kalır, takımın puanı düşmez (YN-257, account-veri.ts) */
export const ADMIN_FLAG_IDS_SQL = 'SELECT player_id FROM player_flags WHERE admin = 1';
/** bireysel rekabet tablolarından ve ödüllerden çıkarılanlar: yönetici hesapları + silinmiş hesaplar (account.ts) */
export const ADMIN_IDS_SQL = `${ADMIN_FLAG_IDS_SQL} UNION SELECT player_id FROM deleted_players`;
/**
 * bireysel SIRALAMA tablolarında gösterilmeyenler (2.1.2): yönetici hesapları (sıralamada görünmesi açılanlar hariç: `player_flags.sirala`,
 * `npm run kod -- siralama ARKADAŞ-KODU`) + silinmiş hesaplar. Görünen yönetici yine haftalık sıralama ödülü almaz, kurucu sayılmaz,
 * takım toplamlarından çıkarılır (ADMIN_IDS_SQL / ADMIN_FLAG_IDS_SQL aynen).
 */
export const RANK_GIZLI_IDS_SQL = 'SELECT player_id FROM player_flags WHERE admin = 1 AND sirala = 0 UNION SELECT player_id FROM deleted_players';
export const siralamada = (app: App, pid: string) => !!app.db.get('SELECT 1 AS x FROM player_flags WHERE player_id = ? AND admin = 1 AND sirala = 1', pid);
/**
 * yönetici hesabını sıralamada göster / gizle (CLI). Açılırken gerçek ilerlemesi (art arda geçtiği bölümler: level < highest) bölüm
 * tablosuna bir kez yazılır: yönetici olduğu sürede sıralama kaydı tutulmuyordu. "Her şey açık" modunda oynanan ileri bölümler girmez.
 */
export function siralamaGoster(app: App, pid: string, goster: boolean): boolean {
  return app.db.tx(() => {
    const f = app.db.get<{ admin: number; sirala: number }>('SELECT admin, sirala FROM player_flags WHERE player_id = ?', pid);
    if (!f?.admin) fail('GECERSIZ', 'bu hesap yönetici değil (yönetici olmayan hesap zaten sıralamada)');
    if (!!f.sirala === goster) return false;
    app.db.run('UPDATE player_flags SET sirala = ? WHERE player_id = ?', goster ? 1 : 0, pid);
    if (goster) {
      app.db.run(`INSERT INTO rank_level(player_id, level, stars) SELECT b.player_id, b.level, b.stars FROM level_best b JOIN players p ON p.id = b.player_id
        WHERE b.player_id = ? AND b.level < p.highest ON CONFLICT(player_id, level) DO UPDATE SET stars = MAX(stars, excluded.stars)`, pid);
    }
    app.db.run('INSERT INTO promo_log(at, player_id, ip, code, result) VALUES(?, ?, ?, ?, ?)', app.now(), pid, 'cli', '', goster ? 'siralama-goster' : 'siralama-gizle');
    rankInvalidate(app);
    return true;
  });
}
export const isAdmin = (app: App, pid: string) => !!app.db.get('SELECT 1 AS x FROM player_flags WHERE player_id = ? AND admin = 1', pid);
export const isAdminOn = (app: App, pid: string) => !!app.db.get('SELECT 1 AS x FROM player_flags WHERE player_id = ? AND admin = 1 AND admin_on = 1', pid);
export function adminState(app: App, pid: string): AdminState {
  const r = app.db.get<{ admin: number; admin_on: number }>('SELECT admin, admin_on FROM player_flags WHERE player_id = ?', pid);
  return { isAdmin: !!r?.admin, on: !!r?.admin && !!r.admin_on };
}

/** kod deneme kaydı (IP içerir) 90 gün tutulur; sonra silinir (gizlilik: en az veri, en kısa süre) */
export const PROMO_LOG_RETAIN_MS = 90 * 24 * 3_600_000;
export function prunePromoLog(app: App): void { app.db.run('DELETE FROM promo_log WHERE at < ?', app.now() - PROMO_LOG_RETAIN_MS); }

// ------------------------------------------------------------------ deneme sınırı (bellek)
const wrong = new WeakMap<App, Map<string, number[]>>();
function recent(app: App, key: string): number[] {
  let m = wrong.get(app); if (!m) { m = new Map(); wrong.set(app, m); }
  const now = app.now(); const list = (m.get(key) ?? []).filter((t) => now - t < CODE_RULES.windowMs);
  m.set(key, list);
  return list;
}
/**
 * Sunucu genelinde yönetici kodu sınama bütçesi: 10 dakikada en çok bu kadar bilinmeyen kod yönetici özetiyle sınanır.
 * Oyuncu/IP sınırı yeni hesap açarak ya da IP değiştirerek aşılsa bile kaba kuvvet denemesi pratikte imkânsız kalır
 * ve pahalı scrypt hesabı sunucuyu meşgul edemez. Bütçe dolunca ödül kodları çalışmaya devam eder; yalnızca yönetici sınaması bekler.
 */
export const ADMIN_CHECKS_PER_WINDOW = 60;
const adminBudget = (app: App): boolean => {
  const list = recent(app, 'yonetici-sinama');
  if (list.length >= ADMIN_CHECKS_PER_WINDOW) return false;
  list.push(app.now());
  return true;
};
const limited = (app: App, pid: string, ip: string) => recent(app, `p:${pid}`).length >= CODE_RULES.wrongPerPlayer || (!!ip && recent(app, `i:${ip}`).length >= CODE_RULES.wrongPerIp);
function countWrong(app: App, pid: string, ip: string): void { recent(app, `p:${pid}`).push(app.now()); if (ip) recent(app, `i:${ip}`).push(app.now()); }

const MESSAGES: Record<CodeError, string> = {
  gecersiz: 'Kod geçersiz.',
  kullanildi: 'Bu kodu zaten kullandın.',
  suresi: 'Bu kodun süresi dolmuş.',
  tukendi: 'Bu kodun kullanım hakkı doldu.',
  baslamadi: 'Bu kod henüz geçerli değil.',
  cok: 'Çok fazla yanlış deneme. 10 dakika sonra yeniden dene.',
};

interface Row { code: string; rewards: string; max_uses: number | null; uses: number; starts_at: number | null; ends_at: number | null; active: number; note: string; created_at: number }
const toView = (r: Row): PromoCodeView => ({ code: r.code, rewards: parseJson<PromoReward>(r.rewards, {}), maxUses: r.max_uses, uses: r.uses, startsAt: r.starts_at, endsAt: r.ends_at, active: !!r.active, note: r.note, createdAt: r.created_at });

/** ödül metni (sohbet/ödül kutusu gerekçesi) */
export function rewardText(r: PromoReward): string {
  const p: string[] = [];
  if (r.jeton) p.push(`${r.jeton} jeton`); if (r.kristal) p.push(`${r.kristal} kristal`); if (r.kalkan) p.push(`${r.kalkan} kalkan`);
  if (r.kozmetik?.length) p.push(`${r.kozmetik.length} kozmetik`);
  for (const b of r.rozet ?? []) if (isRozetId(b)) p.push(`${ROZETLER[b].ad} ${ROZETLER[b].tur}`);
  const h = r.hizlandirici; const hz = (h?.m5 ?? 0) + (h?.m60 ?? 0) + (h?.s8 ?? 0); if (hz) p.push(`${hz} hızlandırıcı`);
  return p.join(' + ') || 'ödül';
}

function grantRewards(app: App, pid: string, code: string, r: PromoReward): void {
  const why = `Kod: ${code}`;
  if (r.jeton) app.addInbox(pid, { kind: 'jeton', amount: r.jeton, ref: 'kod' }, why);
  if (r.kristal) app.addInbox(pid, { kind: 'kristal', amount: r.kristal, ref: 'kod' }, why);
  if (r.kalkan) app.addInbox(pid, { kind: 'kalkan', amount: r.kalkan, ref: 'kod' }, why);
  for (const k of r.kozmetik ?? []) app.addInbox(pid, { kind: 'kozmetik', amount: 1, ref: k }, why);
  const h = r.hizlandirici;
  if (h && (h.m5 || h.m60 || h.s8)) { app.addCurrency(pid, 'm5', h.m5 ?? 0); app.addCurrency(pid, 'm60', h.m60 ?? 0); app.addCurrency(pid, 's8', h.s8 ?? 0); app.walletChanged(pid); }
  for (const b of r.rozet ?? []) if (isRozetId(b)) grantBadge(app, pid, b);
}

/** rozet kodunun bu hesaba işleyip işlemeyeceği: yönetici kurucu olamaz; rozetlerin hepsi zaten varsa kod harcanmaz */
function rozetEngeli(app: App, pid: string, r: PromoReward): string | null {
  const list = (r.rozet ?? []).filter(isRozetId);
  if (!list.length) return null;
  if (list.includes('kurucu') && isAdmin(app, pid)) return 'Yönetici hesapları Kurucu Yolcu olamaz; kodu bir test eden yolcuya ver.';
  if (list.every((b) => hasBadge(app, pid, b))) return `Bu hesap zaten ${list.map((b) => ROZETLER[b].ad).join(', ')}; kodu başka bir yolcuya bırak.`;
  return null;
}

/** kodu kullan: yönetici kodu ya da ödül kodu; hata da bir sonuçtur (deneme kaydı geri alınmasın diye fırlatılmaz) */
export function redeem(app: App, pid: string, ip: string, raw: string): CodeRedeemResult {
  const now = app.now();
  const log = (code: string, result: string) => app.db.run('INSERT INTO promo_log(at, player_id, ip, code, result) VALUES(?, ?, ?, ?, ?)', now, pid, ip, code, result);
  const bad = (error: CodeError, code = ''): CodeRedeemResult => { log(code, error); return { kind: 'hata', error, message: MESSAGES[error] }; };
  if (limited(app, pid, ip)) return bad('cok');
  const code = normalizeCode(raw);
  if (!CODE_PATTERN.test(code)) { countWrong(app, pid, ip); return bad('gecersiz'); }
  // 1.2.0 geri alma kodu (GERI-XXXX-XXXX, kurtarma.ts): bu cihaz yöneticinin kod ürettiği hesaba geçer. Kodun metni kaydedilmez.
  const geri = geriKodKullan(app, pid, ip, code);
  if (geri === 'yok') { countWrong(app, pid, ip); return bad('gecersiz'); }
  if (geri) { log('', geri.kind === 'hesap' ? 'geri-kod' : `geri-${geri.kind === 'hata' ? geri.error : ''}`); return geri; }
  const r = app.db.get<Row>('SELECT * FROM promo_codes WHERE code = ?', code);
  // ödül kodu tablosunda yoksa yönetici kodu olabilir (ödül kodu yönetici koduyla aynı olamaz: createCode); sınama bütçeyle sınırlı
  if (!r && adminBudget(app) && checkAdminCode(app, code)) {
    // 1.1.0: kod yalnız hesabı yönetici yapar (Profil › Admin görünür); "her şey açık" oynama modu (admin_on) kendiliğinden açılmaz,
    // yönetici ekranındaki anahtarla açılır. Önceden açık olan mod olduğu gibi kalır.
    app.db.run(`INSERT INTO player_flags(player_id, admin, admin_on, admin_at) VALUES(?, 1, 0, ?)
      ON CONFLICT(player_id) DO UPDATE SET admin = 1, admin_at = COALESCE(admin_at, excluded.admin_at)`, pid, now);
    log('', 'yonetici');
    app.after(() => rankInvalidate(app)); // Sıralama önbelleği: yönetici hemen tablolardan çıkar
    return { kind: 'yonetici', admin: adminState(app, pid) };
  }
  // bilinmeyen kodun metni kaydedilmez (yanlış yazılmış yönetici kodu da olabilir)
  if (!r) { countWrong(app, pid, ip); return bad('gecersiz'); }
  if (!r.active || (r.ends_at != null && now >= r.ends_at)) return bad('suresi', code);
  if (r.starts_at != null && now < r.starts_at) return bad('baslamadi', code);
  if (app.db.get('SELECT 1 AS x FROM promo_uses WHERE code = ? AND player_id = ?', code, pid)) return bad('kullanildi', code);
  const rewards = parseJson<PromoReward>(r.rewards, {});
  // rozet kodu: aynı hesap ikinci kez kurucu olamaz, yönetici kurucu sayılmaz; kod harcanmaz (yanlış deneme de sayılmaz)
  const engel = rozetEngeli(app, pid, rewards);
  if (engel) { log(code, 'rozet-var'); return { kind: 'hata', error: 'kullanildi', message: engel }; }
  // toplam sınır: koşullu artış (aynı anda iki kullanım sınırı aşamaz)
  if (!app.db.run('UPDATE promo_codes SET uses = uses + 1 WHERE code = ? AND (max_uses IS NULL OR uses < max_uses)', code)) return bad('tukendi', code);
  app.db.run('INSERT INTO promo_uses(code, player_id, at) VALUES(?, ?, ?)', code, pid, now);
  grantRewards(app, pid, code, rewards);
  log(code, 'odul');
  return { kind: 'odul', code, title: r.note || 'Sürpriz ödül!', rewards };
}

// ------------------------------------------------------------------ kod yönetimi (CLI ve yönetici paneli ortak)
const cleanRewards = (r: PromoReward): PromoReward => {
  const n = (v: unknown, max: number) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? Math.min(v, max) : undefined);
  const out: PromoReward = {};
  const j = n(r.jeton, 100_000); if (j) out.jeton = j;
  const k = n(r.kristal, 10_000); if (k) out.kristal = k;
  const s = n(r.kalkan, 50); if (s) out.kalkan = s;
  const known = new Set(COSMETICS.map((c) => c.id));
  const koz = (r.kozmetik ?? []).filter((x) => known.has(x)).slice(0, 10); if (koz.length) out.kozmetik = koz;
  const h = r.hizlandirici; if (h) { const hz = { m5: n(h.m5, 100), m60: n(h.m60, 100), s8: n(h.s8, 100) }; if (hz.m5 || hz.m60 || hz.s8) out.hizlandirici = Object.fromEntries(Object.entries(hz).filter(([, v]) => v)) as PromoReward['hizlandirici']; }
  const rz = [...new Set((r.rozet ?? []).filter(isRozetId))]; if (rz.length) out.rozet = rz;
  return out;
};
export function createCode(app: App, o: { code: string; rewards: PromoReward; maxUses?: number | null; startsAt?: number | null; endsAt?: number | null; note?: string; by: string }): PromoCodeView {
  const code = normalizeCode(o.code);
  if (!CODE_PATTERN.test(code)) fail('GECERSIZ', 'Kod 3–32 karakter olmalı: harf, rakam ve tire.');
  if (checkAdminCode(app, code)) fail('GECERSIZ', 'Bu kod kullanılamaz.');
  if (code.startsWith(GERI_KOD_ONEKI)) fail('GECERSIZ', `${GERI_KOD_ONEKI} ile başlayan kodlar hesap geri alma kodlarına ayrıldı.`);
  const rewards = cleanRewards(o.rewards);
  if (!Object.keys(rewards).length) fail('GECERSIZ', 'En az bir ödül gir.');
  if (app.db.get('SELECT 1 AS x FROM promo_codes WHERE code = ?', code)) fail('VAR', 'Bu kod zaten var.');
  const max = o.maxUses != null && o.maxUses > 0 ? Math.floor(o.maxUses) : null;
  app.db.run('INSERT INTO promo_codes(code, rewards, max_uses, starts_at, ends_at, active, note, created_at, created_by) VALUES(?, ?, ?, ?, ?, 1, ?, ?, ?)',
    code, JSON.stringify(rewards), max, o.startsAt ?? null, o.endsAt ?? null, (o.note ?? '').slice(0, 60), app.now(), o.by);
  return toView(app.db.get<Row>('SELECT * FROM promo_codes WHERE code = ?', code)!);
}
/** en çok bu kadar rozet kodu tek seferde üretilir */
export const ROZET_KOD_MAX = 500;
/**
 * Tek kullanımlık rozet kodları: `ÖNEK-XXXX-XXXX` (ör. KURUCU-7KQ2-M9XD; karışan harfler yok, CODE_PATTERN'e uyar), her biri
 * max_uses 1. Kodlar yalnız döndürülür (sunucu makinesinin terminaline yazılır); depoya ya da günlüğe yazılmaz.
 */
export function createRozetCodes(app: App, rozet: RozetId, adet: number, by = 'cli'): string[] {
  const onek = ROZET_KOD_ONEKI[rozet];
  if (!onek) fail('GECERSIZ', 'Bu rozet için kod üretilmez.');
  if (!Number.isInteger(adet) || adet < 1 || adet > ROZET_KOD_MAX) fail('GECERSIZ', `Adet 1–${ROZET_KOD_MAX} olmalı.`);
  const out: string[] = [];
  app.db.tx(() => {
    while (out.length < adet) {
      const code = `${onek}-${randomCode(4)}-${randomCode(4)}`;
      if (app.db.get('SELECT 1 AS x FROM promo_codes WHERE code = ?', code)) continue;
      createCode(app, { code, rewards: { rozet: [rozet] }, maxUses: 1, note: ROZETLER[rozet].ad, by });
      out.push(code);
    }
  });
  return out;
}

/** sunucu makinesinden unvan/rozet verme ya da geri alma; yönetim kaydına (promo_log, ip 'cli') yazılır */
export function rozetVer(app: App, pid: string, rozet: RozetId, kaldir = false): boolean {
  return app.db.tx(() => {
    const c = kaldir ? revokeBadge(app, pid, rozet) : grantBadge(app, pid, rozet);
    app.db.run('INSERT INTO promo_log(at, player_id, ip, code, result) VALUES(?, ?, ?, ?, ?)', app.now(), pid, 'cli', '', `${kaldir ? 'rozet-geri' : 'rozet'}:${rozet}${c ? '' : ':degisiklik-yok'}`);
    return c;
  });
}

/** uygulama paneli için: rozet kodunun metni gizlenir (KURUCU-••••-••••); kullanım sayısı görünür */
export const maskRozetKodu = (v: PromoCodeView): PromoCodeView => (v.rewards.rozet?.length ? { ...v, code: v.code.replace(/-[^-]+-[^-]+$/, '-••••-••••') } : v);

export function listCodes(app: App): PromoCodeView[] { return app.db.all<Row>('SELECT * FROM promo_codes ORDER BY created_at DESC LIMIT 200').map(toView); }
export function setCodeActive(app: App, raw: string, active: boolean): PromoCodeView {
  const code = normalizeCode(raw);
  if (!app.db.run('UPDATE promo_codes SET active = ? WHERE code = ?', active ? 1 : 0, code)) fail('YOK', 'Böyle bir kod yok.');
  return toView(app.db.get<Row>('SELECT * FROM promo_codes WHERE code = ?', code)!);
}

/** yönetici ekranı (kodlar, hediye, oyuncular): hesabın yönetici olması yeter, oynama modu (admin_on) gerekmez (1.1.0) */
export const requireAdmin = (app: App, s: Session) => { if (!isAdmin(app, s.pid)) fail('YETKI', 'Bu ekran yalnız yönetici hesabında açılır.'); };

export const codeHandlers: Handlers = {
  'code.redeem': (app, s, { code }) => ({ result: redeem(app, s.pid, s.conn.ip ?? '', code) }),
  'admin.state': (app, s) => ({ admin: adminState(app, s.pid) }),
  'admin.set': (app, s, { on }) => {
    if (on && !isAdmin(app, s.pid)) fail('YETKI', 'Önce yönetici kodunu gir.');
    app.db.run('UPDATE player_flags SET admin_on = ? WHERE player_id = ?', on ? 1 : 0, s.pid);
    return { admin: adminState(app, s.pid) };
  },
  // rozet kodları (kişiye özel, tek kullanımlık) uygulama panelinde gizli: yalnız sunucu makinesinin terminalinde görünür
  'code.list': (app, s) => { requireAdmin(app, s); return { codes: listCodes(app).map(maskRozetKodu) }; },
  'code.create': (app, s, d) => { requireAdmin(app, s); return { code: createCode(app, { ...d, by: s.pid }) }; },
  'code.close': (app, s, { code, active }) => { requireAdmin(app, s); return { code: setCodeActive(app, code, active ?? false) }; },
  // 1.2.0: yöneticinin düzenlediği liste varsa o (kurucu-liste.ts), yoksa eski kural
  'kurucu.liste': (app) => kurucuEkrani(app),
};
