import { createHash, randomBytes, randomInt } from 'node:crypto';
import { gelisimDaily } from './gelisim';
import { BUILDINGS, PASS_DAILY_KRISTAL, PROTOCOL_VERSION, SOCIAL_LIMITS, type InboxItem } from '@odi/shared';
import { YENI_ODUL_TURLERI, fail, randomCode, rid, sendJson, type App, type Conn, type Handlers, type PlayerRow } from './app';
import { hasProfanity } from './profanity';
import { setBadgePrefs } from './rozet';
import { applyUnlock } from './kilit';
import { dayNumber } from './time';
import { bekleyenAktar, gunlukSinir } from './wallet';

export const START_JETON = 100;
const COLORS = [0xff7a59, 0x7c5cff, 0x2ee6d6, 0xffc25c, 0xff4f7a, 0x5b8def, 0x4cd97b, 0xf28fe0];

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
/** kurtarmayla başka cihaza taşınmış anahtarla bağlanan eski cihaza (hello, TASINDI) */
export const TASINDI_METNI = 'Bu hesap başka bir cihazda açıldı, bu cihazdaki oturum kapandı. Devam etmek için Ayarlar › Hesap kurtarma’dan yeniden giriş yapabilir ya da bu cihazda yeni hesapla başlayabilirsin.';

const NAME_RE = /^[A-Za-z0-9ÇĞİÖŞÜçğıöşüÂâÎîÛû _]+$/;
/** isim doğrulama: 3-16 karakter, harf/rakam/boşluk/_ (Türkçe harfler dahil), küfürsüz */
export function validateName(raw: string): string {
  const name = raw.replace(/\s+/g, ' ').trim();
  const len = [...name].length;
  if (len < SOCIAL_LIMITS.nameMin || len > SOCIAL_LIMITS.nameMax) fail('ISIM', `İsim ${SOCIAL_LIMITS.nameMin}-${SOCIAL_LIMITS.nameMax} karakter olmalı.`);
  if (!NAME_RE.test(name)) fail('ISIM', 'İsimde yalnızca harf, rakam, boşluk ve _ kullanılabilir.');
  if (hasProfanity(name)) fail('ISIM', 'Bu isim uygun değil; lütfen başka bir isim seç.');
  return name;
}

function uniqueFriendCode(app: App): string {
  for (let i = 0; i < 50; i++) {
    const c = randomCode(6);
    if (!app.db.get('SELECT 1 AS x FROM players WHERE friend_code = ?', c)) return c;
  }
  return fail('SUNUCU', 'Arkadaş kodu üretilemedi.');
}

function createPlayer(app: App, wantName: string | undefined): { row: PlayerRow; token: string } {
  let name = `Odi${String(randomInt(0, 10000)).padStart(4, '0')}`;
  if (wantName) { try { name = validateName(wantName); } catch { /* geçersizse varsayılan isim */ } }
  const token = randomBytes(32).toString('hex');
  const id = rid('p');
  const now = app.now();
  app.db.run(`INSERT INTO players(id, token_hash, name, color, friend_code, jeton, depot_at, created_at, last_seen) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, hashToken(token), name, COLORS[randomInt(0, COLORS.length)]!, uniqueFriendCode(app), START_JETON, now, now, now);
  for (const b of BUILDINGS) app.db.run('INSERT INTO buildings(player_id, id, level) VALUES(?, ?, ?)', id, b.id, b.id === 'merkez' ? 1 : 0);
  return { row: app.player(id), token };
}

/** IP başına saatlik yeni hesap sınırı (ODI_NEW_PER_IP_HOUR; isteğe bağlı, varsayılan kapalı). Bellekte, saat penceresi kayan. */
const newByIp = new WeakMap<App, Map<string, number[]>>();
export function allowNewAccount(app: App, ip: string): boolean {
  const limit = app.cfg.newAccountsPerIpHour ?? 0;
  if (!limit || !ip) return true;
  let m = newByIp.get(app); if (!m) { m = new Map(); newByIp.set(app, m); }
  const now = app.now();
  const list = (m.get(ip) ?? []).filter((t) => now - t < 3_600_000);
  if (list.length >= limit) { m.set(ip, list); return false; }
  list.push(now); m.set(ip, list);
  if (m.size > 50_000) pruneNewAccountIps(app); // bellek sınırı
  return true;
}
/** saati dolmuş IP kayıtlarını bellekten atar (saatlik bakımda da çağrılır: IP en çok ~2 saat bellekte kalır; gizlilik metni §3) */
export function pruneNewAccountIps(app: App): void {
  const m = newByIp.get(app); if (!m) return;
  const now = app.now();
  for (const [k, v] of m) if (!v.some((t) => now - t < 3_600_000)) m.delete(k);
}

/** arkadaşlar + takım arkadaşları (presence alıcıları) */
export function circleOf(app: App, pid: string): string[] {
  const ids = new Set(app.db.all<{ b: string }>('SELECT b FROM friends WHERE a = ?', pid).map((r) => r.b));
  const p = app.playerOrNull(pid);
  if (p?.team_id) for (const id of app.teamMemberIds(p.team_id)) if (id !== pid) ids.add(id);
  return [...ids];
}

export function announcePresence(app: App, pid: string, online: boolean): void {
  for (const id of circleOf(app, pid)) app.emit(id, 'presence', { id: pid, online });
}

/**
 * Sezon Kartı (karar 30, göç 8): satın alınan takvim günü (Türkiye saati) 1. gün; `pass_days` gün boyunca her güne PASS_DAILY_KRISTAL kristal.
 * Girilmeyen günün kristali birikir: girişte o güne kadar ödenmemiş günlerin hepsi tek ödül kutusu satırıyla gelir.
 * `pass_paid` ödenen gün sayısıdır; en çok `pass_days` olur, yani toplam tam pass_days × 30 ve son günden sonra hiçbir şey gelmez.
 */
export function passDaily(app: App, pid: string): void {
  const p = app.player(pid);
  if (!p.pass_start || p.pass_paid >= p.pass_days) return;
  const reached = Math.min(p.pass_days, dayNumber(app.now()) - p.pass_start + 1);
  const due = reached - p.pass_paid;
  if (due <= 0) return;
  app.db.run('UPDATE players SET pass_paid = ? WHERE id = ?', reached, pid);
  app.addInbox(pid, { kind: 'kristal', amount: due * PASS_DAILY_KRISTAL, ref: 'odi.pass' },
    due === 1 ? `Sezon Kartı ${reached}. gün` : `Sezon Kartı ${p.pass_paid + 1}–${reached}. günler (${due} gün birikti)`);
}

export function attach(app: App, conn: Conn, pid: string): void {
  const old = app.online.get(pid);
  if (old && old !== conn) {
    sendJson(old, { t: 'evt', ev: 'kicked', data: { reason: 'Hesabın başka bir cihazda açıldı.' } });
    old.pid = null;
    for (const r of old.rooms) app.unsubscribe(pid, r);
    old.ws.close(4000, 'kicked');
  }
  const wasOnline = !!old;
  conn.pid = pid;
  app.online.set(pid, conn);
  app.db.run('UPDATE players SET last_seen = ? WHERE id = ?', app.now(), pid);
  if (!wasOnline) announcePresence(app, pid, true);
}

export const playerHandlers: Handlers = {
  'hello': (app, s, { token, name, version, campV }) => {
    if (version !== PROTOCOL_VERSION) fail('SURUM', 'Uygulama sürümü sunucuyla uyumsuz; lütfen uygulamayı güncelle.');
    if (s.conn.pid) fail('GECERSIZ', 'Bu bağlantıda oturum zaten açık.');
    let row: PlayerRow; let newToken: string | undefined;
    if (token) {
      const r = app.db.get<PlayerRow>('SELECT * FROM players WHERE token_hash = ?', hashToken(token));
      if (!r) {
        // 1.2.0 hesap kurtarma: anahtar başka cihaza taşındı (kurtarma.ts hesabiDevret); eski cihaz sessizce yeni hesap açmasın
        if (app.db.get('SELECT 1 AS x FROM tasinan_anahtar WHERE token_hash = ?', hashToken(token))) fail('TASINDI', TASINDI_METNI);
        return fail('TOKEN', 'Oturum anahtarı tanınmadı; yeni hesapla devam etmek için anahtarsız bağlan.');
      }
      row = r;
    } else {
      if (!allowNewAccount(app, s.conn.ip ?? '')) fail('HIZ', 'Bu bağlantıdan kısa sürede çok fazla yeni hesap açıldı. Biraz sonra yeniden dene.');
      const c = createPlayer(app, name); row = c.row; newToken = c.token;
    }
    s.conn.campV = campV ?? 0;
    attach(app, s.conn, row.id);
    passDaily(app, row.id); gelisimDaily(app, row.id);
    const me = app.myProfile(app.player(row.id));
    if (newToken) me.token = newToken;
    return { me, serverTime: app.now() };
  },
  'profile.update': (app, s, { name, color, hat, listede, cerceve }) => {
    // Kurucu Yolcu seçimleri (YN-041): Kurucular listesinde görünmek, profil çerçevesi; yalnız rozeti olan hesap
    if ((listede !== undefined || cerceve !== undefined) && !setBadgePrefs(app, s.pid, { listede, cerceve })) fail('YOK', 'Bu seçim yalnız Kurucu Yolcular için.');
    if (name !== undefined) app.db.run('UPDATE players SET name = ? WHERE id = ?', validateName(name), s.pid);
    if (color !== undefined) app.db.run('UPDATE players SET color = ? WHERE id = ?', color, s.pid);
    if (hat !== undefined) app.db.run('UPDATE players SET hat = ? WHERE id = ?', hat, s.pid);
    const p = app.player(s.pid);
    const pub = app.publicProfile(p);
    for (const r of app.db.all<{ b: string }>('SELECT b FROM friends WHERE a = ?', s.pid)) app.emit(r.b, 'friend.updated', { friend: pub });
    return { me: app.myProfile(p) };
  },
  'profile.get': (app, _s, { id }) => {
    const p = app.playerOrNull(id);
    if (!p) return fail('YOK', 'Oyuncu bulunamadı.');
    return { profile: app.publicProfile(p) };
  },
  // günlük yerel ödül sınırı da (YN-269): Bugün sekmesi "Günlük ödül jetonu: X / 1.500" yazar. Gün döndüyse önce bekleyen ödül
  // jetonu sınır içinde hesaba geçer (karar 54; bağlanınca istemci wallet.get çağırır)
  'wallet.get': (app, s) => {
    const wallet = bekleyenAktar(app, s.pid) > 0 ? app.walletChanged(s.pid) : app.wallet(s.pid);
    return { wallet, ...gunlukSinir(app, s.pid) };
  },
  'inbox.list': (app, s) => {
    passDaily(app, s.pid); gelisimDaily(app, s.pid);
    const items = app.db.all<InboxItem>('SELECT id, kind, amount, ref, reason, at FROM inbox WHERE player_id = ? AND claimed = 0 ORDER BY at DESC LIMIT 100', s.pid);
    const eski = app.eskiIstemci(s.pid);
    return { items: items.filter((r) => !(eski && YENI_ODUL_TURLERI.includes(r.kind))).map((r) => ({ ...r })) };
  },
  'inbox.claim': (app, s, { id }) => {
    const item = app.db.get<InboxItem>('SELECT id, kind, amount, ref, reason, at FROM inbox WHERE id = ? AND player_id = ? AND claimed = 0', id, s.pid);
    if (!item) return fail('YOK', 'Ödül bulunamadı ya da zaten alındı.');
    app.db.run('UPDATE inbox SET claimed = 1 WHERE id = ?', id);
    // 1.2.0: kilit hediyesi yalnız "Al"la açılır; yanıt güncel açılımları taşır (istemci kapılarını hemen açar)
    if (item.kind === 'kilit') return { item: { ...item }, wallet: app.wallet(s.pid), acik: applyUnlock(app, s.pid, item.amount, item.ref, item.id) };
    app.grant(s.pid, { kind: item.kind, amount: item.amount, ref: item.ref });
    return { item: { ...item }, wallet: app.walletChanged(s.pid) };
  },
};
