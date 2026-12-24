/**
 * Şema sürümü ve göçler (docs/10-sunucu.md "Şema sürümü ve göçler").
 * Tablolar her açılışta `CREATE TABLE IF NOT EXISTS` ile kurulur; var olan tabloya sütun eklemek, veri dönüştürmek gibi
 * değişiklikler burada SIRALI göç olarak yazılır. `PRAGMA user_version` uygulanan göç sayısıdır.
 * Kurallar: yalnızca sona ekle, var olan göçü değiştirme ya da silme; her göç tekrar çalışsa da güvenli olsun (addColumn gibi).
 */
import type { DatabaseSync } from 'node:sqlite';
import { ARASTIRMA_SCHEMA } from './arastirma';
import { TAKIM2_SCHEMA } from './takim2';
import { SESSIZLIK_SCHEMA } from './sessizlik';
import { ZOR_SCHEMA } from './events/zor';
import { silinmisArtiklariTemizle } from './account-veri';
import { CRASH_SCHEMA } from './hata';
import { FEEDBACK_SCHEMA } from './geribildirim';
import { ROZET_SCHEMA } from './rozet';
import { PHOTO_SCHEMA } from './foto-schema';
import { KILIT_SCHEMA } from './kilit-schema';
import { KURTARMA_SCHEMA } from './kurtarma-schema';
import { PUSH_SCHEMA } from './push-schema';
import { LEAGUE_RUNS_SCHEMA } from './league';
import { dayNumber, DAY_MS } from './time';
import { binaMetni } from './comm/bina-metni';
import { INBOX_TEXT, TEAM_GIFT_ANON } from '@odi/shared';

/** göç 7: `players.spend_limit` sütununun eski varsayılanı (db.ts); bu değerde kalmış, bekleyen yükseltmesi olmayan sınır seçilmemiş sayılır */
const OLD_DEFAULT_SPEND_LIMIT_TRY = 1000;
/** göç 8: eski Sezon Kartı hep 28 günlüktü (tek ürün, hesap başına 1) */
const ESKI_KART_GUN = 28;

export interface Migration { name: string; up: (db: DatabaseSync) => void }

/** sütun yoksa ekle (tekrar çalışması güvenli) */
export function addColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const cols = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

/**
 * Uygulamanın göçleri. 1: taban sürüm (2026-10-24 itibarıyla tüm tablolar CREATE ile; veri değişikliği yok).
 * 2: YN-029 — sınıflandırmadan (account-veri.ts) önce silinmiş hesapların ve silinmiş takımların artık satırları temizlenir.
 * 3: YN-011 — çökme raporları tablosu (`crash_reports`, hata.ts; oyuncu sütunu yok, 30 gün).
 * 4: beta geri bildirimi tablosu (`feedback`, geribildirim.ts; oyuncu sütunu yok, 90 gün).
 * 5: YN-041 — kalıcı rozetler (`player_badges`, rozet.ts; Kurucu Yolcu, Hata Avcısı; hesap silinince silinir).
 * 6: YN-054 / karar 26 — lig puanı tekrar sınırı sayacı (`league_level_runs`, league.ts; haftalık, hesap silinince silinir).
 * 7: YN-056 / karar 28 — `players.spend_chosen`: aylık sınırı oyuncu seçti mi. Sınırı 1000 TL varsayılanından değiştirmiş ya da
 *    yükseltme bekleyen oyuncu seçmiş sayılır; diğerleri bir sonraki satın almadan önce seçer.
 * 8: YN-058 / karar 30 — Sezon Kartı birikir: `players.pass_start` (başlangıç günü, dayNumber), `pass_days`, `pass_paid`. Eski kart
 *    (`pass_until` = satın alma + 28 × 24 sa) yeni biçime çevrilir: başlangıç günü satın alma günü, ödenen gün = verilmiş Sezon Kartı
 *    ödül kutusu satırları (en çok 28); kalan günler bir sonraki girişte birikmiş olarak gelir.
 * 9: YN-065 / karar 29 — satın alma hediyesi jetonu: `players.gift_jeton` (jetonun takım teknolojisine bağışlanamayan kısmı) ve
 *    `camp_queue.gift_jeton` (sıraya alınırken harcanan hediye jetonu; sıradan çıkınca yine hediye jetonu olarak döner). Var olan
 *    cüzdanlar 0 ile başlar: göçten önce alınmış hediye jetonu ayırt edilemez ve bağışlanabilir kalır (gerçek para satın alımı henüz
 *    açılmadı, YN-032; yalnız test mağazası).
 * 10: YN-071 — Takım Akışı kamp kartlarının kayıtlı cümlesi ("… Timpanometri Kulesi kurdu yaptı.") kartın meta'sındaki öğelerden
 *    yeniden kurulur (comm/bina-metni.ts); veri biçimi değişmez.
 * 11: YN-095 — Bölge Savaşı dökümü: `player_week.region_points` (oyuncunun bu hafta bölgelere yazılan savaş puanı). Var olan satırlar
 *    0 ile başlar: göçten önce bölgeye yazılan kişisel pay ayırt edilemez (takımın bölge toplamı war_points'te doğru).
 * 13: YN-148 — `players.lead_notice`: lider ayrılınca liderlik kendiliğinden geçen oyuncuya bir kez gösterilen kart (görülünce 0).
 *    Var olan satırlar 0 ile başlar: göçten önceki devirler için kart çıkmaz. Ad ya da önceki liderin kimliği tutulmaz.
 * 14: YN-187 / karar 47 — `ev_quiz_player.level`: Bilgi Yarışması'na katılanın bilgi düzeyi ('genel' | 'odyoloji'); sabit saatli
 *    yarışmanın soruları bekleme odası bitince katılanların düzeyine göre seçilir. Var olan satırlar 'genel' ile başlar (bitmiş yarışmalar).
 * 15: YN-224 / YN-141 — Bölge Savaşı "Bu hafta N puan getirdin": `player_week.team_id` (puanın yazıldığı son takım) ve `team_points`
 *    (o takıma getirilen savaş puanı). Göçten önce takımsızken kazanılan pay ayırt edilemez: var olan satırlar oyuncunun şimdiki takımına
 *    ve bütün puanına yazılır (eski görünümün aynısı; "katılmadan önce" diye yanlış bir satır çıkmaz), hafta dönünce kendiliğinden doğru.
 * 16: YN-270 / karar 54 — `players.carry_jeton`: günlük yerel ödül sınırını (LOCAL_JETON_DAILY_MAX) aşan jeton kaybolmaz, burada bekler
 *    ve sonraki günlerde sınır içinde hesaba geçer (wallet.ts `bekleyenAktar`). Var olan satırlar 0 ile başlar: göçten önce sınırda
 *    eklenmeyen jeton geri yazılmaz (o gün oyuncuya "eklenmedi" denmişti; sahte istemcinin eski isteklerinden ayırt da edilemez).
 * 17: bekleyen ödül tavanı (LOCAL_JETON_CARRY_MAX) — `local_grants.carried`: kaydın bekleyen ödüle yazılan kısmı; yinelenen gönderimde
 *    yanıt (`carryAdded`) aynı kalsın diye saklanır. Var olan satırlar NULL ile başlar (bilinmiyor: yanıtta alan yok, istemci eski
 *    kuralla yazar); göçten önce bekleyene yazılan miktarlar değişmez.
 * 18: 1.1.0 — profil fotoğrafı tablosu (`player_photos`, foto.ts; isteğe bağlı, herkese görünür, hesap silinince silinir).
 * 19: 1.1.0 — yönetici kodu artık "her şey açık" oynama modunu açmaz (Admin ekranındaki anahtar, varsayılan kapalı): eski kodla açılmış
 *    mod (`player_flags.admin_on`) bir kez kapatılır; yönetici bayrağı (`admin`) kalır.
 * 20: 1.2.0, kilit hediyesi (`player_unlocks`, kilit.ts), yöneticinin düzenlediği Kurucular listesi (`kurucu_liste`, kurucu-liste.ts) ve
 *    "Kimler mesaj atabilir" (`comm_settings.dm_kimden`, varsayılan 'herkes'). Yeni tablolar boş başlar; Kurucular ekranı yönetici
 *    listeyi ilk kez düzenleyene dek eski kuralla (rozet + "Adım listede görünsün") çalışır.
 * 21: 1.2.0 hesap kurtarma: isteğe bağlı kurtarma e-postası (`players.recovery_email`, küçük harf; aynı adres birden çok hesapta olabilir),
 *    giriş kodu istekleri, deneme kaydı, geri alma kodları ve geçersizleşen oturum anahtarları (kurtarma-schema.ts). Var olan hesaplarda e-posta yok.
 * 22: 1.3.0 anlık bildirimler: cihazların Expo bildirim anahtarları (`push_tokens`) ve oyuncunun bildirim türleri (`push_settings`;
 *    push-schema.ts). Yeni tablolar boş başlar: satırı olmayan oyuncu varsayılanları kullanır, anahtar cihaz bağlanınca yazılır.
 * 23: yönetici duyurusu bildirimi (30.11.2026): `push_settings.duyuru` (varsayılan açık).
 * 24: 2.0 kamp ekonomisi (docs/surum-2/plan.md §1): malzemeler (`players.ses_tasi`, `isik_ozu`), depodaki malzeme kesirleri (`tas_kalan`,
 *    `oz_kalan`), ikinci usta (`players.usta2_until`, ms; 0 yok) ve sıradaki inşaatın ödenen malzemeleri (`camp_queue.ses`, `oz`). Var olan
 *    oyuncular 0 ile başlar; seviyeleri ve binaları değişmez.
 * 25: 2.0 araştırma ve yoldaşlar (arastirma.ts): `arastirma` (seviyeler), `arastirma_q` (tek kuyruk), `yoldas` (parça, yıldız). Boş başlar.
 * 26: 2.0 takım çekirdeği (takim2.ts): `players.takim_puani`, Işık Kulesi (`teams.kule_level`, `kule_jeton`, `kule_tas`), haftalık
 *    Takım Mağazası alımları (`takim_magaza`), malzeme istekleri (`malzeme_istek`). Var olan takımlar Kule Sv 0 ile başlar.
 * 27: 2.0 ortak düşman ve güç (sessizlik.ts, guc.ts): `players.guc` (son hesaplanan güç; sıralama ve eşleştirme), `players.takim_gorev`,
 *    `players.gorev_at`, Büyük Sessizlik tabloları (`sessizlik_hafta`, `sessizlik_oyuncu`, `sessizlik_takim`) ve günlük Bekçi (`bekci`).
 *    Var olan oyuncuların gücü bina seviyelerinden tohumlanır (araştırma ve yoldaş henüz yok).
 * 28: 2.0 Zor Yol (events/zor.ts): `zor_best` (bölüm başına en iyi yıldız ve skor), `zor_run` (koşu kimliği; bir kez sayılır). Boş başlar.
 * 29: 2.0 Gelişim Kartı (gelisim.ts): `players.gelisim_start` (dayNumber), `gelisim_days`, `gelisim_paid` (Sezon Kartı gibi birikir).
 */
export const MIGRATIONS: Migration[] = [
  { name: 'taban', up: () => { /* taban: şema CREATE TABLE IF NOT EXISTS ile kurulu */ } },
  { name: 'silinmis-hesap-artiklari', up: (db) => { silinmisArtiklariTemizle(db); } },
  { name: 'cokme-raporlari', up: (db) => { db.exec(CRASH_SCHEMA); } },
  { name: 'geri-bildirim', up: (db) => { db.exec(FEEDBACK_SCHEMA); } },
  { name: 'rozetler', up: (db) => { db.exec(ROZET_SCHEMA); } },
  { name: 'lig-bolum-tekrar', up: (db) => { db.exec(LEAGUE_RUNS_SCHEMA); } },
  { name: 'harcama-siniri-secimi', up: (db) => {
    addColumn(db, 'players', 'spend_chosen', 'INTEGER NOT NULL DEFAULT 0');
    db.exec(`UPDATE players SET spend_chosen = 1 WHERE spend_chosen = 0 AND (spend_limit <> ${OLD_DEFAULT_SPEND_LIMIT_TRY} OR spend_pending IS NOT NULL)`);
  } },
  { name: 'sezon-karti-birikir', up: (db) => {
    addColumn(db, 'players', 'pass_start', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'players', 'pass_days', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'players', 'pass_paid', 'INTEGER NOT NULL DEFAULT 0');
    const eski = db.prepare('SELECT id, pass_until FROM players WHERE pass_until > 0 AND pass_start = 0').all() as { id: string; pass_until: number }[];
    const odenen = db.prepare("SELECT COUNT(*) AS n FROM inbox WHERE player_id = ? AND ref = 'odi.pass' AND kind = 'kristal'");
    const yaz = db.prepare('UPDATE players SET pass_start = ?, pass_days = ?, pass_paid = ? WHERE id = ?');
    for (const r of eski) {
      const start = dayNumber(r.pass_until - ESKI_KART_GUN * DAY_MS);
      yaz.run(start, ESKI_KART_GUN, Math.min(ESKI_KART_GUN, (odenen.get(r.id) as { n: number }).n), r.id);
    }
  } },
  { name: 'satin-alma-hediye-jetonu', up: (db) => {
    addColumn(db, 'players', 'gift_jeton', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'camp_queue', 'gift_jeton', 'INTEGER NOT NULL DEFAULT 0');
  } },
  { name: 'akis-bina-cumlesi', up: (db) => {
    const kartlar = db.prepare(`SELECT id, meta FROM chat WHERE kind = 'feed' AND meta LIKE '%"type":"bina"%'`).all() as { id: string; meta: string }[];
    const yaz = db.prepare('UPDATE chat SET text = ? WHERE id = ?');
    for (const k of kartlar) {
      let m: Record<string, unknown>; try { m = JSON.parse(k.meta) as Record<string, unknown>; } catch { continue; }
      const items = String(m.items ?? '').split(',').filter(Boolean); const name = typeof m.pname === 'string' ? m.pname : '';
      if (m.type === 'bina' && name && items.length) yaz.run(binaMetni(name, items), k.id);
    }
  } },
  { name: 'savas-bolge-payi', up: (db) => { addColumn(db, 'player_week', 'region_points', 'INTEGER NOT NULL DEFAULT 0'); } },
  { name: 'adsiz-takim-hediyesi', up: (db) => { adsizTakimHediyesi(db); } },
  { name: 'lider-devri-karti', up: (db) => { addColumn(db, 'players', 'lead_notice', 'INTEGER NOT NULL DEFAULT 0'); } },
  { name: 'bilgi-yarismasi-katilan-duzeyi', up: (db) => { addColumn(db, 'ev_quiz_player', 'level', "TEXT NOT NULL DEFAULT 'genel'"); } },
  { name: 'savas-takim-payi', up: (db) => {
    addColumn(db, 'player_week', 'team_id', 'TEXT');
    addColumn(db, 'player_week', 'team_points', 'INTEGER NOT NULL DEFAULT 0');
    db.exec('UPDATE player_week SET team_id = (SELECT team_id FROM players WHERE players.id = player_week.player_id), team_points = war_points WHERE team_id IS NULL');
  } },
  { name: 'bekleyen-odul-jetonu', up: (db) => { addColumn(db, 'players', 'carry_jeton', 'INTEGER NOT NULL DEFAULT 0'); } },
  { name: 'bekleyen-odul-tavani', up: (db) => { addColumn(db, 'local_grants', 'carried', 'INTEGER'); } },
  { name: 'profil-fotografi', up: (db) => { db.exec(PHOTO_SCHEMA); } },
  { name: 'yonetici-modu-kapali', up: (db) => {
    if (db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'player_flags'").get()) db.exec('UPDATE player_flags SET admin_on = 0');
  } },
  { name: 'kilit-hediyesi-kurucular-mesaj-izni', up: (db) => {
    db.exec(KILIT_SCHEMA);
    if (db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'comm_settings'").get()) addColumn(db, 'comm_settings', 'dm_kimden', "TEXT NOT NULL DEFAULT 'herkes'");
  } },
  { name: 'hesap-kurtarma', up: (db) => {
    addColumn(db, 'players', 'recovery_email', 'TEXT');
    db.exec('CREATE INDEX IF NOT EXISTS players_recovery_email ON players(recovery_email)');
    db.exec(KURTARMA_SCHEMA);
  } },
  { name: 'anlik-bildirim', up: (db) => { db.exec(PUSH_SCHEMA); } },
  { name: 'duyuru-bildirimi', up: (db) => { addColumn(db, 'push_settings', 'duyuru', 'INTEGER NOT NULL DEFAULT 1'); } },
  { name: 'kamp-2-ekonomi', up: (db) => {
    addColumn(db, 'players', 'ses_tasi', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'players', 'isik_ozu', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'players', 'tas_kalan', 'REAL NOT NULL DEFAULT 0');
    addColumn(db, 'players', 'oz_kalan', 'REAL NOT NULL DEFAULT 0');
    addColumn(db, 'players', 'usta2_until', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'camp_queue', 'ses', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'camp_queue', 'oz', 'INTEGER NOT NULL DEFAULT 0');
  } },
  { name: 'arastirma-yoldas', up: (db) => { db.exec(ARASTIRMA_SCHEMA); } },
  { name: 'takim-2', up: (db) => {
    addColumn(db, 'players', 'takim_puani', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'teams', 'kule_level', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'teams', 'kule_jeton', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'teams', 'kule_tas', 'INTEGER NOT NULL DEFAULT 0');
    db.exec(TAKIM2_SCHEMA);
  } },
  { name: 'sessizlik-guc', up: (db) => {
    addColumn(db, 'players', 'guc', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'players', 'takim_gorev', "TEXT NOT NULL DEFAULT ''");
    addColumn(db, 'players', 'gorev_at', 'INTEGER NOT NULL DEFAULT 0');
    db.exec(SESSIZLIK_SCHEMA);
    // güç tohumu: bina gücü (kamp2.ts binaGucu: 25 × Sv^1,8, Merkez ×2) SQL'de yaklaşık değil, JS ile tam hesaplanır
    const rows = db.prepare('SELECT player_id, id, level FROM buildings WHERE level > 0').all() as { player_id: string; id: string; level: number }[];
    const top = new Map<string, number>();
    for (const r of rows) top.set(r.player_id, (top.get(r.player_id) ?? 0) + Math.round((r.id === 'merkez' ? 2 : 1) * 25 * Math.pow(r.level, 1.8)));
    const up = db.prepare('UPDATE players SET guc = ? WHERE id = ?');
    for (const [pid, g] of top) up.run(g, pid);
  } },
  { name: 'zor-yol', up: (db) => { db.exec(ZOR_SCHEMA); } },
  { name: 'gelisim-karti', up: (db) => {
    addColumn(db, 'players', 'gelisim_start', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'players', 'gelisim_days', 'INTEGER NOT NULL DEFAULT 0');
    addColumn(db, 'players', 'gelisim_paid', 'INTEGER NOT NULL DEFAULT 0');
  } },
  // 2.1.2: yönetici hesabı isterse sıralamada görünür (codes.ts RANK_GIZLI_IDS_SQL, `npm run kod -- siralama`); varsayılan gizli
  { name: 'yonetici-siralama', up: (db) => {
    if (db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type = 'table' AND name = 'player_flags'").get()) addColumn(db, 'player_flags', 'sirala', 'INTEGER NOT NULL DEFAULT 0');
  } },
];

/** eski satın alma hediyesi metni: "‹ad› takıma hediye gönderdi (‹ürün›)" */
const ESKI_HEDIYE_NEDENI = /^.+ takıma hediye gönderdi \(([^()]*)\)$/u;
const ESKI_HEDIYE_SOHBET = ' takıma hediye gönderdi! Hediye kutunuza bakın.';
/**
 * göç 12 (karar 39, YN-097): satın alma hediyelerinde alıcının adı kalmasın. Hediye satırı (from_name, reason),
 * süresi dolup ödül kutusuna geçmiş kopyası (inbox.reason) ve takım sohbetindeki sistem duyurusu adsız metne çevrilir.
 */
export function adsizTakimHediyesi(db: DatabaseSync): void {
  const gifts = db.prepare("SELECT id, reason FROM team_gifts WHERE from_id <> 'sistem'").all() as { id: string; reason: string }[];
  const yazGift = db.prepare('UPDATE team_gifts SET from_name = ?, reason = ? WHERE id = ?');
  for (const g of gifts) {
    const m = ESKI_HEDIYE_NEDENI.exec(g.reason);
    yazGift.run(TEAM_GIFT_ANON.fromName, m ? TEAM_GIFT_ANON.reason(m[1]!) : g.reason, g.id);
  }
  const onEk = INBOX_TEXT.giftMoved('');
  const kutu = db.prepare('SELECT id, reason FROM inbox WHERE substr(reason, 1, ?) = ?').all(onEk.length, onEk) as { id: string; reason: string }[];
  const yazKutu = db.prepare('UPDATE inbox SET reason = ? WHERE id = ?');
  for (const k of kutu) {
    const m = ESKI_HEDIYE_NEDENI.exec(k.reason.slice(onEk.length));
    if (m) yazKutu.run(INBOX_TEXT.giftMoved(TEAM_GIFT_ANON.reason(m[1]!)), k.id);
  }
  db.prepare(`UPDATE chat SET text = ? WHERE from_id = 'sistem' AND meta LIKE '%"product":%' AND substr(text, -?) = ?`)
    .run(TEAM_GIFT_ANON.chat, ESKI_HEDIYE_SOHBET.length, ESKI_HEDIYE_SOHBET);
}

export const userVersion = (db: DatabaseSync) => (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;

/**
 * Bekleyen göçleri sırayla, her biri kendi işleminde uygular; hata olursa o göç geri alınır ve hata fırlatılır
 * (sunucu yarım şemayla açılmaz). Veritabanı koddan yeniyse (geri alınmış dağıtım) dokunmaz, uyarı döndürür.
 */
export function runMigrations(db: DatabaseSync, list: Migration[] = MIGRATIONS): { from: number; to: number; warning?: string } {
  const from = userVersion(db);
  if (from > list.length) return { from, to: from, warning: `Veritabanı şeması (${from}) bu sunucunun bildiğinden (${list.length}) yeni; göç yapılmadı.` };
  for (let i = from; i < list.length; i++) {
    db.exec('BEGIN IMMEDIATE');
    try {
      list[i]!.up(db);
      db.exec(`PRAGMA user_version = ${i + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* yok */ }
      throw new Error(`Şema göçü ${i + 1} (${list[i]!.name}) başarısız: ${(e as Error).message}`, { cause: e });
    }
  }
  return { from, to: list.length };
}
