/**
 * ODİ sosyal protokolü (v1). Sunucu (apps/server) ve istemci (packages/net) bu dosyayı paylaşır.
 * Taşıma: tek WebSocket. İstemci → sunucu: Req. Sunucu → istemci: Res (isteğe yanıt) veya Evt (itme).
 * Dürüstlük kuralları: sahte oyuncu/bot üye yok, gizli olasılık yok, savaş/lig puanı parayla alınamaz.
 */
import { KAMP2, buildCost2 } from './kamp2';
import type { ArastirmaEtki, ArastirmaState, YoldasEtki, YoldasState } from './arastirma';
import type { Takim2Durum } from './takim2';
import type { SessizlikDurum, TakimGorevi } from './sessizlik';
import type { ZorDurum } from './zoryol';
import { GELISIM_KARTI } from './kamp2';
export const PROTOCOL_VERSION = 1;

// ---------- temel varlıklar
export type LeagueTier = 'bronz' | 'gumus' | 'altin' | 'koklea';
export type TeamRole = 'lider' | 'yardimci' | 'uye';

export interface PublicProfile {
  id: string;
  name: string;
  /** Odi gövde rengi (0xRRGGBB) */
  color: number;
  /** kozmetik şapka kimliği (boş = yok) */
  hat: string;
  /** oyuncu seviyesi (XP'den) */
  level: number;
  /** en yüksek açılmış bölüm */
  highest: number;
  /** toplam yıldız */
  stars: number;
  teamId: string | null;
  teamName: string | null;
  teamEmblem: string | null;
  league: LeagueTier;
  online: boolean;
  /** son görülme (ms) */
  lastSeen: number;
  /** kalıcı rozetler (YN-041: 'kurucu' Kurucu Yolcu, 'hata-avcisi' unvanı; yalnız görünüş). Yoksa alan da yok. */
  rozetler?: RozetId[];
  /** giyilen profil çerçevesi (Dolap; yalnız rozeti olan seçebilir). Yoksa alan da yok. */
  cerceve?: CerceveId;
  /** profil fotoğrafının sürümü (1.1.0; resim: `<sunucu>/foto/<id>.jpg?v=<photo>`). Fotoğraf yoksa alan da yok. */
  photo?: number;
}

export interface MyProfile extends PublicProfile {
  /** arkadaş kodu (6 karakter, büyük harf) */
  friendCode: string;
  /** cihazda saklanan gizli anahtar; yalnızca hello yanıtında döner */
  token?: string;
  /** ödül kutusundan alınmış, henüz kullanılmamış kalkanlar */
  shields: number;
  /** sahip olunan kozmetik kimlikleri */
  cosmetics: string[];
  /** açılmış kulak kartı kimlikleri */
  cards: string[];
  /** Kurucu Yolcu: adı "Kurucular" ekranında görünsün mü (oyuncunun seçimi; varsayılan kapalı) */
  listede?: boolean;
  /** 1.2.0: yöneticinin hediye ettiği (oyuncunun "Al"la kabul ettiği) kilit açılımları; yoksa alan yok */
  acik?: PlayerUnlocks;
  /** 1.2.0 hesap kurtarma: oyuncunun isteğe bağlı kurtarma e-postası (yalnız kendisine döner; kimseye gösterilmez); yoksa alan yok */
  kurtarmaEposta?: string;
}

/** feed: Takım Akışı kartı · hazir: hazır söz (Hızlı Sohbet) · soru: Günün Sorusu kartı (bkz. İLETİŞİM bölümü) */
export type ChatKind = 'text' | 'emoji' | 'system' | 'help' | 'race' | 'war' | 'feed' | 'hazir' | 'soru';
export interface ChatMessage {
  id: string;
  /** 'genel' | `takim:${teamId}` | `dm:${idA}:${idB}` (idA < idB) */
  room: string;
  from: string; // 'sistem' sistem mesajları için
  name: string;
  color: number;
  text: string;
  kind: ChatKind;
  at: number;
  meta?: Record<string, string | number | boolean>;
  /** tepki kimliği (CHAT_REACTIONS) → tepki veren oyuncular */
  reactions?: Record<string, string[]>;
  /** bu mesaj bir kartın/mesajın konusuna (thread) yazılmış yanıtsa üst mesajın kimliği */
  replyTo?: string;
  /** konudaki yanıt sayısı (yalnızca üst mesajlarda) */
  replies?: number;
  /** konunun son yanıtları (en çok 2; geçmişte gelir) */
  thread?: ChatMessage[];
}

/**
 * Takım sohbetinde "güncelleme" mi (1.3.0, sahibin isteği): sistemin yazdığı her ileti (Takım Akışı kartı, yardım kartı, katıldı/ayrıldı,
 * hediye, teknoloji, hedef, savaş, baskın, ralli, bayrak, yarış duyuruları). Takım ekranında Mesajlar'da değil Güncellemeler'de akar,
 * Mesajlar okunmamış sayısına girmez. Günün Sorusu (kind 'soru') güncelleme değildir: takımın tartışma kartıdır, Mesajlar'da kalır.
 * Oyuncunun yazdığı her şey (yazı, emoji, hazır söz, karta yanıt) mesajdır. Sunucudaki eşi: chat.ts HUMAN_SQL (okunmamış sayısı).
 * Protokol değişmez: eski istemciler aynı iletileri tek akışta görür.
 */
export const isTeamUpdate = (m: Pick<ChatMessage, 'from' | 'kind'>): boolean => m.from === 'sistem' && m.kind !== 'soru';

/**
 * Takım amblemleri (YN-044): 20 çizili amblem. Saklanan değer eski kayıtlarla uyum için (göç gerekmesin) emoji kod noktasıdır,
 * ama yalnızca bir ANAHTAR olarak: arayüz onu glif olarak çizmez, ui/art.tsx TeamEmblem çizime çevirir (listede olmayan eski
 * amblemler eşleme tablosuyla, eşleşmeyen varsayılan çizimle). Sunucu takım kurarken yalnız bu listeyi kabul eder.
 */
export const TEAM_EMBLEMS = ['👂', '🦻', '🐚', '🎵', '🔊', '🎧', '🦉', '🐬', '⭐', '🔥', '🌙', '☀️', '⚡', '🛡️', '🍀', '🌱', '👑', '🎯', '🧭', '🔔'] as const;
export type TeamEmblemKey = (typeof TEAM_EMBLEMS)[number];
export const isTeamEmblem = (s: string): s is TeamEmblemKey => (TEAM_EMBLEMS as readonly string[]).includes(s);

export interface TeamSummary {
  id: string;
  name: string;
  /** amblem anahtarı (TEAM_EMBLEMS; eski kayıtlarda başka bir emoji olabilir) */
  emblem: string;
  description: string;
  members: number;
  max: number;
  /** üyelerin toplam yıldızı */
  power: number;
  open: boolean;
  code: string;
  /** en az bölüm şartı */
  minLevel: number;
  /** Çalışma Grubu modu (Günün Sorusu öğrenci düzeyinden) */
  study?: boolean;
}
/** finished: son bölümü bitirdi (Üyeler'de "Bitirdi"; yoksa alan da yok) */
export interface TeamMember extends PublicProfile { role: TeamRole; weekPoints: number; joinedAt: number; finished?: boolean }
/** passed: isteyen o bölümü geçti; istek kapandı, kalkan gönderilemez (YN-115) */
export interface HelpRequest { id: string; from: string; name: string; level: number; helpers: string[]; max: number; at: number; expiresAt: number; passed?: boolean }
/**
 * Yalnız kendi takımının ayrıntısında, bakan oyuncuya özel alanlar (eski sunucu göndermez; yoksa istemci eski davranışa döner):
 * helpLeft: bugün kalan bölüm yardımı isteği hakkı; helpResetAt: hakkın yenilendiği an (İstanbul gece yarısı, YN-147).
 * leaderNotice: önceki lider ayrıldığı için liderlik kendiliğinden bu oyuncuya geçti; kart görülene dek gelir (team.leader.seen, YN-148).
 */
export interface TeamDetail extends TeamSummary { roster: TeamMember[]; help: HelpRequest[]; weekPoints: number; helpLeft?: number; helpResetAt?: number; leaderNotice?: true }

// ---------- Bölge Savaşı (haftalık)
export interface RegionScore { teamId: string; name: string; emblem: string; points: number }
export interface RegionState {
  id: string;           // ör. 'kepce'
  name: string;         // ör. 'Kulak Kepçesi'
  biomes: string[];     // bu bölgeye puan yazan biyomlar
  owner: RegionScore | null; // şu an önde olan takım
  top: RegionScore[];   // ilk 5
}
export interface WarState {
  week: string;         // ISO hafta, ör. '2026-W42'
  startsAt: number;
  endsAt: number;
  regions: RegionState[];
  /** benim takımımın hedef bölgeleri (en çok 3) */
  targets: string[];
  /** benim takımımın bu haftaki toplam savaş puanı */
  teamPoints: number;
  myPoints: number;
  /** teamPoints'in bölgelere yazılan kısmı; kalanı hedef seçilmeden (ya da biyom hedefe uymadan) kazanıldı: bölge kazandırmaz, Takım Ligi'ne ve haftalık sıralamaya sayılır */
  regionPoints: number;
  /** myPoints'in şimdiki takımla bölgelere yazılan kısmı */
  myRegionPoints: number;
  /**
   * myPoints'in şimdiki takıma yazılan kısmı (YN-224, YN-141): "Bu hafta N puan getirdin". Kalanı (myPoints − myTeamPoints) takıma
   * katılmadan önce (takımsızken ya da önceki takımda) kazanıldı; bu takımın puanına sayılmaz.
   */
  myTeamPoints: number;
}

// ---------- Baskın (haftalık, takım ortak can barı)
export interface RaidState {
  open: boolean;
  opensAt: number;
  closesAt: number;
  hp: number;
  maxHp: number;
  defeatedAt: number | null;
  contributors: { id: string; name: string; damage: number }[];
  /** takımlar arası sıralama: yenme süresi (ms) küçük olan önde */
  ranking: { teamId: string; name: string; emblem: string; timeMs: number | null; damage: number }[];
}

// ---------- Canlı yarış
export type RaceStatus = 'lobi' | 'geri-sayim' | 'yarista' | 'bitti';
export interface RacePlayer { id: string; name: string; color: number; hat: string; ready: boolean; pct: number; finishedAt: number | null; place: number | null; score: number | null; left: boolean; /** takım yarışı: taraf (docs/16-takim-rekabeti.md) */ side?: TeamRaceSideId }
export interface RaceRoom { id: string; hostId: string; level: number; salt: number; status: RaceStatus; startsAt: number | null; players: RacePlayer[]; max: number; createdAt: number; /** takım yarışı ise iki takım */ team?: TeamRaceInfo }
export interface RacePos { id: string; x: number; y: number; pct: number; at: number }

// ---------- Lig (haftalık, 30 kişilik grup)
/** promoteTop/demoteBottom: bu grubun gerçek sınırları (leagueCuts; kademe kuralı ayrı: Koklea'dan çıkılmaz, Bronz'dan düşülmez) */
export interface LeagueState { tier: LeagueTier; week: string; endsAt: number; rank: number; points: number; group: { id: string; name: string; color: number; points: number }[]; promoteTop: number; demoteBottom: number }
/** Bireysel lig grubu: en çok 30 kişi; 30 kişilik grupta ilk 7 yükselir, son 5 düşer */
export const LEAGUE_GROUP_SIZE = 30;
export const LEAGUE_PROMOTE_TOP = 7;
export const LEAGUE_DEMOTE_BOTTOM = 5;
/**
 * Grubun yükselme/düşme sınırları grup büyüklüğüne oranlı (YN-086): yükselen ⌈n × 7/30⌉, düşen ⌈n × 5/30⌉; ikisi ayrık
 * (düşen en çok n − yükselen). 30'da 7/5, 10'da 3/2, 4'te 1/1, 2'de 1/1, 1'de 1/0.
 */
export function leagueCuts(n: number): { up: number; down: number } {
  if (n <= 0) return { up: 0, down: 0 };
  const up = Math.min(n, Math.ceil((n * LEAGUE_PROMOTE_TOP) / LEAGUE_GROUP_SIZE));
  const down = Math.min(n - up, Math.ceil((n * LEAGUE_DEMOTE_BOTTOM) / LEAGUE_GROUP_SIZE));
  return { up, down };
}

// ---------- Ödül kutusu (sunucu verdiği ödüller; istemci alınca yerel cüzdana ekler)
export type InboxKind = 'jeton' | 'kristal' | 'kalkan' | 'kozmetik' | 'kart'
  /** 2.0 malzemeleri (kamp2.ts) */
  | 'sesTasi' | 'isikOzu';
/** ödül kutusu kaydının türü; kilit: yöneticinin kilit hediyesi (1.2.0; amount = açık bölüm sınırı, ref = virgülle yerler; kilit.ts).
 *  Takım hediyesi ve etkinlik ödülleri kilit içermez (InboxKind). */
export type InboxItemKind = InboxKind | 'kilit';
export interface InboxItem { id: string; kind: InboxItemKind; amount: number; ref: string; reason: string; at: number }

const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
/** ISO hafta anahtarı ("2026-W44") → "26 Ekim–1 Kasım haftası" (oyuncu hafta kodunu okumuyor, OT-buyuk-yazi-26). Geçersizse null. */
export function weekRangeText(key: string): string | null {
  const m = /^(\d{4})-W(\d{2})$/.exec(key); if (!m) return null;
  const jan4 = Date.UTC(Number(m[1]), 0, 4); const day = 86_400_000;
  const start = new Date(jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * day + (Number(m[2]) - 1) * 7 * day); const end = new Date(start.getTime() + 6 * day);
  const a = start.getUTCDate(), b = end.getUTCDate(), ma = AYLAR[start.getUTCMonth()]!, mb = AYLAR[end.getUTCMonth()]!;
  return ma === mb ? `${a}–${b} ${mb} haftası` : `${a} ${ma}–${b} ${mb} haftası`;
}
/**
 * Ödül kutusu satır metinleri (sunucu yazar; eski kayıtlar istemcide `inboxReasonText` ile aynı biçime getirilir).
 * Kimin ödülü olduğu ve ne için olduğu açık yazılır (OT-ilk-kez-oyun-27, OT-buyuk-yazi-26).
 */
export const INBOX_TEXT = {
  /** süresinde Takım › Hediyeler'den alınmayan hediye kaybolmaz, ödül kutusuna geçer */
  giftMoved: (reason: string) => `Takım hediyesi (Takım'da alınmadı, buraya geçti): ${reason}`,
  rank: (board: string, team: boolean, rank: number) => (team ? `Takımın ${board} sıralamasında geçen hafta ${rank}. oldu` : `${board} sıralamasında geçen hafta ${rank}. oldun`),
  /** bölge ödülü kristal ve jeton olarak iki satır: aynı başlıkla durmasınlar */
  war: (week: string, region: string, kind: InboxItemKind) => `Bölge Savaşı, ${weekRangeText(week) ?? week}: takımın ${region} bölgesini kazandı (bölge ödülü: ${kind})`,
  /** yardım ettiğin oyuncu bölümü geçti (neye teşekkür edildiği yazılır); silinmiş hesapta ad yerine "bir oyuncu" (OT-ilk-kez-oyun-56) */
  helped: (name: string, level: number) => `Yardım ettiğin ${name === DELETED_PLAYER_NAME ? 'bir oyuncu' : name} ${level}. bölümü geçti`,
  /** yardım isteğine kalkan geldi; gönderen hesabını sonradan sildiyse ad yerine yumuşak dil (YN-258, OT-ilk-kez-oyun-77) */
  shieldSent: (name: string, level: number) => (name === DELETED_PLAYER_NAME
    ? `Bir takım arkadaşın (artık oyunda değil) ${level}. bölüm için sana kalkan göndermişti`
    : `${name} ${level}. bölüm için sana kalkan gönderdi`),
};
/**
 * Takım hediyeli paket satın alınınca takıma giden duyuru ve hediye kartı ADSIZDIR (karar 39, YN-097):
 * çocuğun harcaması ilan edilmez, "X hediye gönderdi" satırları ötekilere "sen de al" baskısı olmaz.
 * Sunucu alıcının kimliğini istemciye göndermez (`from` = TEAM_GIFT_ANON.from).
 */
export const TEAM_GIFT_ANON = {
  from: 'takim-arkadasi',
  fromName: 'Bir takım arkadaşın',
  chat: 'Bir takım arkadaşın takıma hediye gönderdi! Hediye kutunuza bakın.',
  reason: (product: string) => `Takım hediyesi (${product})`,
  /** mağaza satın alma penceresi */
  shopNote: 'Takımına adsız hediye düşer; adın sohbette yazılmaz.',
} as const;
/** "Hepsini al" bildirimi: yalnız gerçekten alınan türler ("+600 jeton, +200 kristal"; OT-ekonomi-denetci-22) */
export function inboxGotText(got: readonly Pick<InboxItem, 'kind' | 'amount'>[]): string {
  const sum = (k: InboxKind) => got.filter((x) => x.kind === k).reduce((a, x) => a + x.amount, 0);
  const n = (v: number) => Math.round(v).toLocaleString('tr-TR');
  const parts: string[] = [];
  if (sum('jeton')) parts.push(`+${n(sum('jeton'))} jeton`);
  if (sum('kristal')) parts.push(`+${n(sum('kristal'))} kristal`);
  if (sum('sesTasi')) parts.push(`+${n(sum('sesTasi'))} Ses Taşı`);
  if (sum('isikOzu')) parts.push(`+${n(sum('isikOzu'))} Işık Özü`);
  if (sum('kalkan')) parts.push(`+${sum('kalkan')} kalkan (bir sonraki bölümde)`);
  if (sum('kozmetik')) parts.push(`+${sum('kozmetik')} kozmetik (Dolap'ta)`);
  if (sum('kart')) parts.push(`+${sum('kart')} Kulak Kartı`);
  if (got.some((x) => x.kind === 'kilit')) parts.push('kilit hediyesi açıldı');
  return parts.join(', ');
}
/** eski sunucu metinlerini yeni biçime getirir (kayıt değişmez, yalnız görünüm) */
export function inboxReasonText(it: Pick<InboxItem, 'reason' | 'kind'>): string {
  const r = it.reason;
  let m = /^Takım hediyesi \(alma süresi doldu\): (.*)$/s.exec(r); if (m) return INBOX_TEXT.giftMoved(m[1]!);
  m = /^Sıralama: (.+) · geçen hafta (\d+)\.$/.exec(r);
  if (m) { const name = m[1]; const b = RANK_BOARDS.find((x) => x.name === name); if (b) return INBOX_TEXT.rank(b.name, b.team, Number(m[2])); }
  m = /^Bölge Savaşı (\d{4}-W\d{2}): (.+) bölgesi sizin$/.exec(r); if (m) return INBOX_TEXT.war(m[1]!, m[2]!, it.kind);
  // eski "Teşekkür: ‹ad› N. bölümü geçti" ve hesabı sonradan silinen ("Silinmiş Oyuncu") yardım satırı
  m = /^(?:Teşekkür: |Yardım ettiğin )(.+) (\d+)\. bölümü geçti$/.exec(r); if (m) return INBOX_TEXT.helped(m[1]!, Number(m[2]));
  // kalkan satırı (eski kayıt sonda noktalı); gönderenin hesabı silindiyse kayıtta ad "Silinmiş Oyuncu" olmuştur (account-veri.ts metinAd)
  m = /^(.+) (\d+)\. bölüm için sana kalkan gönderdi\.?$/.exec(r); if (m) return INBOX_TEXT.shieldSent(m[1]!, Number(m[2]));
  return r;
}

/**
 * Ödül kutusunda tek satır (YN-246, OT-ogrenci-birinci-51): Takım'da alınmayıp kutuya geçen hediye içerdiği her ödül için bir kayıt
 * (60 jeton, 5 kristal) olarak yazılır; ekranda Takım › Hediyeler'deki gibi tek satır, tek "Al" ikisini alır. Aynı hediyenin parçaları:
 * aynı neden, aynı an (sunucu expireGifts tek zaman yazar; eski kayıtlar için 1 sn pay). Kayıtlar ve `inbox.claim` aynı kalır.
 */
export const INBOX_GROUP_MS = 1000;
export function inboxGroups<T extends Pick<InboxItem, 'reason' | 'kind' | 'at'>>(items: readonly T[]): T[][] {
  const out: T[][] = [];
  for (const it of items) {
    const r = inboxReasonText(it);
    const g = r.startsWith(INBOX_TEXT.giftMoved('')) ? out.find((x) => inboxReasonText(x[0]!) === r && Math.abs(x[0]!.at - it.at) <= INBOX_GROUP_MS) : undefined;
    if (g) g.push(it); else out.push([it]);
  }
  return out;
}
/** aynı ödülün parçası mı (canlı gelen `inbox.new` sayacı: bir hediye iki kayıt, bir ödül sayılır) */
export const sameInboxGroup = (a: Pick<InboxItem, 'reason' | 'kind' | 'at'>, b: Pick<InboxItem, 'reason' | 'kind' | 'at'>): boolean => inboxGroups([a, b]).length === 1;

// ---------- İlerleme bildirimi (her bölüm sonunda)
export interface ProgressSubmit { /** istemcinin ürettiği benzersiz koşu kimliği: aynı koşu iki kez sayılmaz */ runId: string; level: number; completed: boolean; stars: number; score: number; timeSec: number; coins: number; biome: string; mechanic: string; raceId?: string; /** bu koşuda bulunan altın koklea (0-3; Takım Akışı kartı için) */ cochleas?: number; /** bölümde kullanılan Tedavi Odası malzemeleri (sunucu envanterden düşer; runId ile bir kez) */ remediesUsed?: { id: string; count: number }[];
  /** Rahat deneme (karar 42): yalnız canavar bölümünde, yarışta değil; sunucu en çok 1 yıldız kabul eder, lig/düello/savaş/baskın/sıralama puanı yazmaz */ rahat?: boolean }
export interface ProgressAck { highest: number; stars: number; warPoints: number; raidDamage: number; leaguePoints: number; newInbox: number; jeton: number; wallet: Wallet;
  /** true: bu bölüm bu lig haftasında LEAGUE_FULL_RUNS_PER_LEVEL kez tam puan yazdı; bu koşu LEAGUE_REPLAY_POINTS yazdı (karar 26). Eski sunucu göndermez. */
  leagueReplay?: boolean;
  /** true: Rahat denemeydi; rekabet puanları bilerek 0 (karar 42). Eski sunucu göndermez. */
  rahat?: boolean;
  /**
   * bölüm jetonuna eklenen bonusun kaynakları (YN-240): bina (seviyesiyle), takım teknolojisi; her kaynağın yüzdesi ve payı. Payların
   * toplamı = `jeton` − sayılan notalar (yuvarlama farkı varsa ayrı 'yuvarlama' kaynağı). Bonus yoksa boş. Eski sunucu göndermez.
   */
  jetonBonus?: JetonBonusPart[];
  /** Usta Sandığı: bu koşuyla geçilen haftalık lig puanı eşikleri (hızlandırıcılar çantaya girdi). Eski sunucu göndermez. */
  usta?: UstaEsik[];
  /** 2.0: bu bitirişin verdiği malzemeler (kamp2.ts TEKRAR_TAS, GUNLUK_OZ). Eski sunucu göndermez. */
  sesTasi?: number; isikOzu?: number;
  /** 2.0: günün ilk bitirişinin yoldaş parçası (arastirma.ts gununYoldasi). Eski sunucu göndermez. */
  yoldasParca?: { id: string; parca: number };
  /** 2.0: bu bitirişin Büyük Sessizlik'e hasarı ve yenilen Bekçi (sessizlik.ts). Eski sunucu göndermez. */
  sessizlikHasar?: number; bekciYenildi?: string;
  /** bölüm rekoru Kamp XP'si (Akustik Kabin dahil). Eski sunucu göndermez. */
  rekorXp?: number }
/** bölüm jetonu bonusunun bir kaynağı: `seviye` binanın (ya da takım teknolojisinin) seviyesi, `pct` uygulanan yüzde, `jeton` payı */
export interface JetonBonusPart { kaynak: 'laboratuvar' | 'kule' | 'takim' | 'yuvarlama' | 'arastirma'; seviye?: number; pct: number; jeton: number }


// =====================================================================
// İTTİFAK EKONOMİSİ (Whiteout tarzı ortak ilerleme)
// =====================================================================

/** Para birimleri: jeton (oynayarak), kristal (az miktarda oynayarak + satın alarak). */
export interface Wallet {
  jeton: number; kristal: number; hizlandirici: { m5: number; m60: number; s8: number };
  /** 2.0 malzemeleri (kamp2.ts): Ses Taşı ve Işık Özü. Eski sunucu göndermez (0 say). */
  sesTasi?: number; isikOzu?: number;
  /**
   * `jeton`un içindeki satın alma hediyesi jetonu (gerçek parayla alınan paketin takıma düşen hediyesi): kampta ve yeteneklerde
   * harcanır, takım teknolojisine bağışlanamaz (pay-to-win yok, karar 29 / YN-065). Yalnız 0'dan büyükse gönderilir.
   */
  bagislanamaz?: number;
}

// ---------- Kulak Kampı (kişisel üs; süreli inşaat, takım yardımıyla hızlanır)
// Kimlikler kalıcıdır (kayıtlar ve sunucu satırları bunlara bağlı); adlar ve açıklamalar odyoloji temasına göre (docs/14-kamp.md).
export type BuildingId = 'merkez' | 'laboratuvar' | 'atolye' | 'depo' | 'kule' | 'revir' | 'tedavi'
  /** Kamp Seviyesiyle açılan bölgelerdeki binalar (docs/14-kamp.md §8). Yalnız `hello.campV ≥ 2` gönderen istemcilere gönderilir. */
  | 'kabin' | 'tarama' | 'park' | 'denge' | 'kutuphane';
export interface BuildingDef {
  id: BuildingId; name: string; emoji: string; desc: string; maxLevel: number; /** dar yerlerde (üst gösterge) kısa ad */ short?: string;
  /** kurulabilmesi için gereken Kamp Seviyesi (bölgesi o seviyede açılır); yoksa baştan açık */
  campLevel?: number;
}
export const BUILDINGS: BuildingDef[] = [
  { id: 'merkez', name: 'Odyoloji Merkezi', short: 'Merkez', emoji: '🏕️', desc: 'Kampın kalbi: diğer binaların en yüksek seviyesini belirler.', maxLevel: KAMP2.maxLevel },
  { id: 'laboratuvar', name: 'Odyometri Odası', short: 'Odyometri', emoji: '🔬', desc: 'Ölçtükçe daha çok öğrenirsin: bölüm jetonu +%3/seviye (Sv 15 sonrası +%2/seviye).', maxLevel: KAMP2.maxLevel },
  { id: 'atolye', name: 'İşitme Cihazı Atölyesi', short: 'Atölye', emoji: '🛠️', desc: 'Ayarlı cihaz zor anda destek olur: bölüm başında kalkan şansı +%4/seviye (Sv 15 sonrası +%1/seviye). Kalkan canını korur ama karşıladığı vuruş hasar sayılır: hasara bağlı yıldızı kurtarmaz.', maxLevel: KAMP2.maxLevel },
  { id: 'depo', name: 'Kulak Deposu', short: 'Depo', emoji: '📦', desc: 'Kulak kiri gibi kendiliğinden birikir: saatte seviye × 20 jeton (Sv 15 sonrası daha çok), 8 saatte dolar. Sv 10\'dan Ses Taşı, Sv 20\'den Işık Özü de üretir.', maxLevel: KAMP2.maxLevel },
  { id: 'kule', name: 'Timpanometri Kulesi', short: 'Kule', emoji: '🗼', desc: 'Kanaldaki basıncı değiştirip zarın ne kadar rahat hareket ettiğini ölçer; ölçtükçe kazanırsın: bölüm jetonu +%2/seviye (Sv 15 sonrası +%1,5/seviye).', maxLevel: KAMP2.maxLevel },
  { id: 'revir', name: 'Odyoloji Kliniği', short: 'Klinik', emoji: '💚', desc: 'Erken fark edilen sorun kolay atlatılır: bölümde ilk vuruşta canını koruma şansı +%3/seviye (Sv 15 sonrası +%1,5/seviye). Korunan vuruş yine hasar sayılır: hasara bağlı yıldızı kurtarmaz.', maxLevel: KAMP2.maxLevel },
  { id: 'tedavi', name: 'Tedavi Odası', short: 'Tedavi', emoji: '🩹', desc: 'Koruma ve tedavi malzemesi hazırlar; bölüme yanında götürür, uygun engeli bir kez aşarsın.', maxLevel: KAMP2.maxLevel },
  // ---- Kamp Seviyesiyle açılan bölgeler (docs/14-kamp.md §8–9): etkiler ekonomi, üretim, bilgi ve süs üzerinedir; bölüm gücü değil
  { id: 'kabin', name: 'Akustik Kabin', short: 'Kabin', emoji: '🎧', desc: 'Sessizlikte en hafif ses duyulur: kazandığın Kamp XP +%3/seviye.', maxLevel: KAMP2.maxLevel, campLevel: 3 },
  { id: 'tarama', name: 'Yenidoğan İşitme Tarama Birimi', short: 'Tarama', emoji: '👶', desc: 'Erken tanı, erken destek: Tedavi Odası hazırlık süresi −%2/seviye.', maxLevel: KAMP2.maxLevel, campLevel: 6 },
  { id: 'park', name: 'İşitsel Rehabilitasyon Parkı', short: 'Park', emoji: '🌳', desc: 'Dinleyerek öğrenilen park: kampa +2 süs yeri/seviye ve gezen yardımcılar.', maxLevel: KAMP2.maxLevel, campLevel: 9 },
  { id: 'denge', name: 'Vestibüler Laboratuvar', short: 'Denge', emoji: '🌀', desc: 'Denge sistemini ölçer; kamp da dengede kalır: depo dolma süresi +30 dk/seviye.', maxLevel: KAMP2.maxLevel, campLevel: 12 },
  { id: 'kutuphane', name: 'Odyoloji Kütüphanesi', short: 'Kütüphane', emoji: '📚', desc: 'Okudukça kamp büyür: okuma köşesinde saatte seviye × 2 Kamp XP birikir.', maxLevel: KAMP2.maxLevel, campLevel: 16 },
];
/** binanın kurma cümlesindeki adı ("Odyometri Odası’nı kur"): ilk kurulum penceresi ve görev kilidi aynı yazar */
export const BINA_KUR: Record<BuildingId, string> = { merkez: 'Odyoloji Merkezi’ni', laboratuvar: 'Odyometri Odası’nı', atolye: 'İşitme Cihazı Atölyesi’ni', depo: 'Kulak Deposu’nu', kule: 'Timpanometri Kulesi’ni', revir: 'Odyoloji Kliniği’ni', tedavi: 'Tedavi Odası’nı',
  kabin: 'Akustik Kabin’i', tarama: 'Yenidoğan İşitme Tarama Birimi’ni', park: 'İşitsel Rehabilitasyon Parkı’nı', denge: 'Vestibüler Laboratuvar’ı', kutuphane: 'Odyoloji Kütüphanesi’ni' };
/** campV < 2 istemcilerin bildiği binalar (eski istemciler yalnız bunları alır) */
export const LEGACY_BUILDINGS: BuildingId[] = ['merkez', 'laboratuvar', 'atolye', 'depo', 'kule', 'revir', 'tedavi'];
/**
 * istemcinin anladığı kamp sürümü: hello.campV. 2: yeni binalar, Kamp Seviyesi, süsler, ziyaret (CAMP_V_BOLGE).
 * 3: inşaat sırası (`CampState.queued`, `camp.queue` / `camp.unqueue`; CAMP_V_SIRA). Eski istemci eksik alanları almaz.
 */
export const CAMP_V = 4;
/** bu sürümden küçük istemciye yalnız eski binalar (LEGACY_BUILDINGS) gider */
export const CAMP_V_BOLGE = 2;
/** bu sürümden küçük istemciye `CampState.queued` gönderilmez (sıradaki inşaat yine sunucuda kendiliğinden başlar) */
export const CAMP_V_SIRA = 3;
/**
 * 2.0 (campV 4): ikinci usta (aynı anda iki inşaat), malzemeler (Ses Taşı, Işık Özü), `CampState.usta2Until` ve `guc`. Eski istemci
 * (campV < 4) tek inşaat yapar; malzeme isteyen seviyede sunucu Türkçe hata döndürür.
 */
export const CAMP_V_USTA2 = 4;
/**
 * 1.3'te bina gücü bu seviyede tavan yapıyordu. 2.0'da tavan yok (kamp2.ts `binaEtki`); ad eski belgeler için durur, yeni kodda
 * kullanılmaz.
 */
export const CAMP_POWER_LEVEL = 15;
/**
 * inşaat maliyeti ve süresi (sn): 2.0 eğrisi (kamp2.ts `buildCost2`; Sv 1-10 1.3 ile aynı, sonrası üstel). Malzemeler için `buildCost2`.
 * Şeffaf formül: oyuncuya önceden gösterilir.
 */
export function buildCost(id: BuildingId, toLevel: number): { jeton: number; seconds: number } {
  const c = buildCost2(id, toLevel);
  return { jeton: c.jeton, seconds: c.seconds };
}
export interface BuildingState { id: BuildingId; level: number; upgradingTo: number | null; startedAt: number | null; endsAt: number | null; helpsReceived: number }
/** Tedavi Odası üretimi ve çanta (sunucu yetkili; kurallar @odi/content remedies.ts) */
export interface RemedyState {
  /** şu an hazırlanan malzeme (yoksa null) ve sayacın başladığı an */
  item: string | null; since: number;
  /** envanter: malzeme kimliği → adet */
  inv: Record<string, number>;
}
/**
 * sıraya alınmış inşaat (docs/14-kamp.md "İnşaat sırası"): bedeli sıraya alınırken ödendi (`jeton`); süren inşaat bitince sunucu
 * kendiliğinden başlatır. Tek yer. Sıradan çıkarılınca `jeton` tamamen geri verilir.
 */
export interface QueuedBuild { id: BuildingId; toLevel: number; /** ödenen bedel (geri verilecek tutar) */ jeton: number; /** sıraya alındığı an */ at: number;
  /** 2.0: ödenen malzemeler (geri verilecek) */ sesTasi?: number; isikOzu?: number }
export interface CampState {
  /** sıradaki inşaat (campV ≥ 3; yoksa null; eski sunucu/istemcide alan yok) */ queued?: QueuedBuild | null;
  buildings: BuildingState[]; depotStoredAt: number; serverTime: number; /** Tedavi Odası (eski sunucularda yok) */ remedy?: RemedyState;
  /** Kamp Seviyesi ve XP (campV ≥ 2; eski sunucularda yok) */ xp?: CampXpState;
  /** süsleme envanteri ve yerleşim (campV ≥ 2) */ decor?: CampDecorState;
  /** Kütüphane okuma köşesi sayacının başladığı an (Kamp XP birikir) */ libAt?: number;
  /** bugüne dek alınan alkış sayısı (ziyaretçilerden) */ cheers?: number;
  /** Usta Sandığı ve lig kademesi inşaat indirimi (1.3.0; eski sunucu göndermez) */ usta?: UstaState;
  /** 2.0 (campV ≥ 4): ikinci ustanın bitiş anı (ms; 0 yok; KALICI_USTA kalıcı) ve aynı anda yapılabilecek inşaat sayısı */
  usta2Until?: number; ustaSayisi?: number;
  /** 2.0 (campV ≥ 4): toplam güç (binalar + araştırma + yoldaşlar) ve dökümü */
  guc?: number; gucDokumu?: { bina: number; arastirma: number; yoldas: number };
  /** 2.0 (campV ≥ 4): araştırma ve yoldaşların etkileri (yüzde; arastirma.ts) — istemci gösterimi sunucuyla aynı hesaplasın */
  etkiler?: Partial<Record<ArastirmaEtki | YoldasEtki, number>>;
}
/** 2.0 araştırma ve yoldaş ekranının durumu */
export interface ArastirmaDurum { arastirma: ArastirmaState; yoldaslar: YoldasState[]; etkiler: Partial<Record<ArastirmaEtki | YoldasEtki, number>>;
  /** güç payları (binalar CampState.gucDokumu'nda) */ guc: { arastirma: number; yoldas: number }; serverTime: number }
export interface OpMap {
  'arastirma.durum': { req: Record<string, never>; res: ArastirmaDurum };
  'arastirma.baslat': { req: { id: string }; res: ArastirmaDurum & { wallet: Wallet } };
  'arastirma.hizlandir': { req: { item: 'm5' | 'm60' | 's8' | 'kristal'; count?: number }; res: ArastirmaDurum & { wallet: Wallet } };
  'yoldas.yildiz': { req: { id: string }; res: ArastirmaDurum };
  /** 2.0 Takım çekirdeği (takim2.ts) */
  'takim2.durum': { req: Record<string, never>; res: { durum: Takim2Durum } };
  'takim2.magaza.al': { req: { urun: string; /** parça ürününde parçaların gideceği yoldaş */ yoldas?: string }; res: { durum: Takim2Durum; wallet: Wallet } };
  'takim2.kule.bagis': { req: { jeton?: number; sesTasi?: number }; res: { durum: Takim2Durum; wallet: Wallet } };
  'takim2.malzeme.iste': { req: { kind: 'sesTasi' | 'isikOzu'; need: number }; res: { durum: Takim2Durum } };
  'takim2.malzeme.ver': { req: { istekId: string; n: number }; res: { durum: Takim2Durum; wallet: Wallet } };
}
export interface OpMap {
  /** 2.0 ortak düşman (sessizlik.ts) */
  'sessizlik.durum': { req: Record<string, never>; res: { durum: SessizlikDurum } };
  'sessizlik.gorev': { req: { gorev: TakimGorevi }; res: { durum: SessizlikDurum } };
  /** 2.0 Zor Yol (events/zor.ts) */
  'zor.durum': { req: Record<string, never>; res: { zor: ZorDurum } };
  'zor.submit': { req: { runId: string; level: number; completed: boolean; stars: number; score: number; timeSec: number }; res: { zor: ZorDurum; hasar: number } };
}
export interface EvtMap {
  /** 2.0: Takım Puanı, kule ve malzeme istekleri değişti (her üyeye kendi durumu) */
  'takim2.updated': { durum: Takim2Durum };
}
/** Kamp Seviyesi: total toplam XP; into bu seviyede biriken; need sonraki seviye için gereken (en yüksek seviyede 0) */
export interface CampXpState { level: number; total: number; into: number; need: number }
/** yerleştirilmiş süs: izometrik ızgara hücresi (gx, gy; 16 birim) ve yatay çevirme */
export interface DecorPlaced { uid: number; id: string; gx: number; gy: number; flip: boolean }
export interface CampDecorState { inv: Record<string, number>; placed: DecorPlaced[]; /** aynı anda yerleştirilebilecek süs sayısı */ cap: number }
/** takım yardımı: her yardım kalan sürenin %1'i, en az 60 sn; inşaat başına en çok helpMax(takım tekno ile artar) */
export function helpReductionSec(remainingSec: number): number { return Math.max(60, Math.round(remainingSec * 0.01)); }

// ---------- Takım teknolojisi (üyeler bağışlar, herkes yararlanır)
export type TechId = 'jeton' | 'kalkan' | 'yardim' | 'insaat' | 'savas' | 'baskin'
  /** 2.0 (takim2.ts YENI_TEKNO): takım seviyesiyle açılır */
  | 'depo' | 'malzeme' | 'yardimdeger' | 'puan' | 'arastirma' | 'ortak';
export interface TechDef { id: TechId; name: string; emoji: string; desc: string; maxLevel: number; perLevel: number; /** 2.0: açıldığı takım seviyesi (yoksa baştan) */ takimSv?: number }
/** 2.0: bütün teknolojiler 20 seviye; Sv 11-15 takım Sv 6, Sv 16-20 takım Sv 10 ister (takim2.ts teknoKapisi) */
export const TEAM_TECH: TechDef[] = [
  { id: 'jeton', name: 'Ortak Kazanç', emoji: '🪙', desc: 'Tüm üyelere bölüm jetonu +%', maxLevel: 20, perLevel: 3 },
  { id: 'kalkan', name: 'Ortak Kalkan', emoji: '🛡️', desc: 'Tüm üyelere bölüm başı kalkan şansı +%', maxLevel: 20, perLevel: 4 },
  { id: 'yardim', name: 'Dayanışma', emoji: '🤝', desc: 'İnşaat başına alınabilen yardım sayısı +', maxLevel: 20, perLevel: 1 },
  { id: 'insaat', name: 'Hızlı İnşaat', emoji: '🏗️', desc: 'İnşaat süreleri -%', maxLevel: 20, perLevel: 2 },
  { id: 'savas', name: 'Savaş Borusu', emoji: '📯', desc: 'Savaş puanı +%', maxLevel: 20, perLevel: 3 },
  { id: 'baskin', name: 'Baskın Gücü', emoji: '⚔️', desc: 'Baskın hasarı +%', maxLevel: 20, perLevel: 4 },
  { id: 'depo', name: 'Ortak Depo', emoji: '📦', desc: 'Tüm üyelere Kulak Deposu jeton üretimi +%', maxLevel: 20, perLevel: 3, takimSv: 2 },
  { id: 'malzeme', name: 'Taş Yolu', emoji: '🧰', desc: 'Tüm üyelere Ses Taşı üretimi +%', maxLevel: 20, perLevel: 3, takimSv: 3 },
  { id: 'yardimdeger', name: 'Güçlü El', emoji: '🫶', desc: 'Takım yardımının kısalttığı süre +%', maxLevel: 20, perLevel: 5, takimSv: 4 },
  { id: 'puan', name: 'Takım Ruhu', emoji: '🏅', desc: 'Kazanılan Takım Puanı +%', maxLevel: 20, perLevel: 3, takimSv: 5 },
  { id: 'arastirma', name: 'Ortak Bilgi', emoji: '🧪', desc: 'Araştırma süreleri -%', maxLevel: 20, perLevel: 1.5, takimSv: 7 },
  { id: 'ortak', name: 'Işık Kalkanı', emoji: '⚡', desc: 'Ortak düşmana hasar +%', maxLevel: 20, perLevel: 4, takimSv: 9 },
];
export function techCost(level: number): number { return Math.round(500 * Math.pow(level + 1, 1.7)); }
export interface TechState { id: TechId; level: number; progress: number; cost: number }

// ---------- Takım hediyeleri ve ortak hedefler
/**
 * Satın alma hediyesindeki jetonun işareti (`ref`): bu jeton cüzdanda `Wallet.bagislanamaz` olarak ayrı sayılır ve takım
 * teknolojisine bağışlanamaz; gerçek para takım gücüne dolaylı yoldan da dönüşmez (karar 29 / YN-065, docs/04-monetizasyon.md).
 */
export const PURCHASE_GIFT_REF = 'satin-alma-hediyesi';
export interface TeamGift { id: string; from: string; fromName: string; reason: string; contents: { kind: InboxKind; amount: number; ref: string }[]; at: number; expiresAt: number; claimed: boolean;
  /** alınmadan süresi doldu, içeriği ödül kutusuna geçti (claimed da true; hediye kaybolmaz) */
  toInbox?: true }
export interface TeamGoalTier { need: number; reward: { kind: InboxKind; amount: number; ref: string }[] }
/** missedTiers: dolmuş ama bakan oyuncu o an takımda olmadığı için ödülü hak etmediği kademeler (Al yok, rozete sayılmaz; YN-146). Yoksa hiç yok. */
export interface TeamGoal { id: string; name: string; metric: 'yildiz' | 'bolum' | 'baskin'; progress: number; tiers: TeamGoalTier[]; claimedTiers: number[]; endsAt: number; missedTiers?: number[] }
export interface TeamExtra { level: number; xp: number; xpNext: number; tech: TechState[]; gifts: TeamGift[]; goals: TeamGoal[]; contributionWeek: { id: string; name: string; donated: number; helps: number; stars: number }[] }

// ---------- Mağaza (uygulama içi satın alma)
/** Gerçek para yalnızca App Store / Google Play üzerinden. Web'de "test mağazası" açıkça TEST etiketlidir, para çekmez. */
export interface ShopProduct {
  id: string;                 // mağaza ürün kimliği (App Store / Play ile aynı)
  name: string;
  desc: string;
  priceTry: number;           // gösterim için TL fiyat (mağazanın döndürdüğü yerel fiyat önceliklidir)
  contents: { kind: 'kristal' | 'jeton' | 'm5' | 'm60' | 's8' | 'kozmetik' | 'pass'
    /** 2.0: Gelişim Kartı (gün), malzemeler, her yoldaşa parça */
    | 'gelisim' | 'sesTasi' | 'isikOzu' | 'parca'; amount: number; ref?: string }[];
  /** satın alanın takımındaki herkese hediye düşer mi */
  teamGift: boolean;
  /** takım hediyesi olarak diğer üyelere düşen içerik (teamGift true ise) */
  teamGiftContents?: { kind: InboxKind; amount: number; ref: string }[];
  /** kişi başı satın alma sınırı (0 = sınırsız) */
  limit: number;
  /** yalnız ölçülebilir etiket: 'en-iyi-deger' kristal paketleri arasında kristal/TL hesabıyla (magaza.test.ts). Satış verisine dayanmayan sosyal kanıt rozeti yok (OT-ekonomi-denetci-25). */
  tag?: 'en-iyi-deger' | 'baslangic';
  /**
   * Mağazadaki ürün türü (App Store Connect'te seçilen; marketing/magaza/iap-urunler.json `tur` ile aynı, denetle.mjs karşılaştırır):
   * 'consumable' tüketilebilir (Play: tek seferlik ürün, RevenueCat tüketir); 'non-consumable' tüketilmeyen (Play: tek seferlik ürün,
   * RevenueCat'te Non-consumable işaretli, hiç tüketilmez); 'non-renewing' kendiliğinden yenilenmeyen abonelik (Play'de bu tür yok:
   * tek seferlik ürün, tüketilebilir). Üçü de RevenueCat'te `non_subscriptions` altında gelir. Tüketilebilir olmayanlar "Satın
   * alımları geri yükle" kapsamındadır (STORE_RESTORABLE).
   */
  storeType: StoreType;
}
export type StoreType = 'consumable' | 'non-consumable' | 'non-renewing';
/** geri yükleme kapsamındaki türler: Apple tüketilmeyen ürün ve yenilenmeyen abonelik için "Satın alımları geri yükle" ister */
export const isRestorable = (p: Pick<ShopProduct, 'storeType'>): boolean => p.storeType !== 'consumable';
/**
 * Sezon Kartı (karar 30): satın alınan takvim günü (Türkiye saati) 1. gün olmak üzere PASS_DAYS gün, her güne PASS_DAILY_KRISTAL kristal.
 * Girilmeyen günün kristali yanmaz: birikir, bir sonraki girişte ödül kutusuna toplu düşer. Toplam tam PASS_DAYS × PASS_DAILY_KRISTAL;
 * PASS_DAYS. günden sonra hiçbir şey verilmez.
 */
/**
 * Günlük mağaza hediyesi (1.3.0, sahip kararı 29.11.2026): mağazayı açan oyuncu bekleSn saniye sonra günde bir kez (İstanbul günü)
 * kristal alır. Sunucu, aynı gün ikinci hediyeyi ve mağaza listesi istenmeden ya da çok erken gelen isteği reddeder.
 */
export const MAGAZA_HEDIYE = { kristal: 25, bekleSn: 5 } as const;
export const PASS_DAYS = 28;
export const PASS_DAILY_KRISTAL = 100;
export const PASS_TOTAL_KRISTAL = PASS_DAYS * PASS_DAILY_KRISTAL;
export const SHOP: ShopProduct[] = [
  // 1.3.0 katalog: paketler (üstte), kristal paketleri, hızlandırıcılar. Mağaza ekranı içerikten kümeler (ShopScreen magazaKumesi).
  // 29.11.2026 sahip kararı: fiyatlar aynı, içerikler yaklaşık 3 katı (kristal tabanı 200 / 14,99; bonuslar +%20 / +%30 / +%50).
  // 30.11.2026 sahip kararı: paketlere jeton eklendi ve jeton paketleri satışa kondu (geç oyunda darboğaz jeton; kristal ve
  // hızlandırıcı yalnız süreyi kısaltıyordu, docs/yonetim/bitirme-olcum.md). Satın alınan jeton takım teknolojisine bağışlanamaz
  // (gift_jeton; karar 29). Jeton tabanı 15.000 / 14,99; bonuslar +%10 / +%20 / +%30.
  { id: 'odi.baslangic', name: 'Başlangıç Paketi', desc: '25.000 jeton, 1.000 kristal, 10 adet 60 dk, 20 adet 5 dk hızlandırıcı, Kâşif Şapkası', priceTry: 49.99, contents: [{ kind: 'jeton', amount: 25000 }, { kind: 'kristal', amount: 1000 }, { kind: 'm60', amount: 10 }, { kind: 'm5', amount: 20 }, { kind: 'kozmetik', amount: 1, ref: 'sapka-kasif' }], teamGift: true, limit: 1, tag: 'baslangic', storeType: 'non-consumable' },
  { id: 'odi.kamp', name: 'Kamp Kurucu Paketi', desc: '75.000 jeton, 2.500 kristal, 2 adet 8 saat, 20 adet 60 dk, 30 adet 5 dk hızlandırıcı', priceTry: 119.99, contents: [{ kind: 'jeton', amount: 75000 }, { kind: 'kristal', amount: 2500 }, { kind: 's8', amount: 2 }, { kind: 'm60', amount: 20 }, { kind: 'm5', amount: 30 }], teamGift: true, limit: 1, storeType: 'non-consumable' },
  { id: 'odi.pass', name: 'Odi Sezon Kartı', desc: `28 gün boyunca her gün ${PASS_DAILY_KRISTAL} kristal, toplam ${PASS_TOTAL_KRISTAL.toLocaleString('tr-TR')} (girmediğin günlerin kristali birikir, girince alırsın) + hemen 50.000 jeton + Altın Koklea kostümü`, priceTry: 99.99, contents: [{ kind: 'pass', amount: PASS_DAYS }, { kind: 'jeton', amount: 50000 }, { kind: 'kozmetik', amount: 1, ref: 'kostum-altin' }], teamGift: true, limit: 1, storeType: 'non-renewing' },
  // ---- 2.0 (docs/surum-2/plan.md §5; ölçüm docs/surum-2/ekonomi.md): Gelişim Kartı ve malzeme / yoldaş paketleri
  { id: 'odi.gelisim', name: 'Gelişim Kartı', desc: `30 gün: ikinci usta (aynı anda iki inşaat), her gün ${GELISIM_KARTI.kristalGun} kristal, ${GELISIM_KARTI.tasGun} Ses Taşı ve ${GELISIM_KARTI.ozGun} Işık Özü (girmediğin günler birikir); Kulak Deposu +%${GELISIM_KARTI.depoPct}, bölüm jetonu +%${GELISIM_KARTI.bolumPct}, inşaat süresi −%${GELISIM_KARTI.insaatPct}`, priceTry: 149.99, contents: [{ kind: 'gelisim', amount: GELISIM_KARTI.gun }], teamGift: true, limit: 0, storeType: 'non-renewing' },
  { id: 'odi.malzeme.1', name: 'Malzeme Kesesi', desc: '1.000 Ses Taşı, 60 Işık Özü', priceTry: 49.99, contents: [{ kind: 'sesTasi', amount: 1000 }, { kind: 'isikOzu', amount: 60 }], teamGift: false, limit: 0, storeType: 'consumable' },
  { id: 'odi.malzeme.2', name: 'Malzeme Sandığı', desc: '2.500 Ses Taşı, 100 Işık Özü, 10 adet 60 dk hızlandırıcı', priceTry: 99.99, contents: [{ kind: 'sesTasi', amount: 2500 }, { kind: 'isikOzu', amount: 100 }, { kind: 'm60', amount: 10 }], teamGift: true, limit: 0, storeType: 'consumable' },
  { id: 'odi.yoldas', name: 'Yoldaş Paketi', desc: 'Altı yoldaşın her birine 10 parça (toplam 60)', priceTry: 79.99, contents: [{ kind: 'parca', amount: 10 }], teamGift: false, limit: 0, storeType: 'consumable' },
  { id: 'odi.kristal.0', name: 'Tutam Kristal', desc: '200 kristal', priceTry: 14.99, contents: [{ kind: 'kristal', amount: 200 }], teamGift: false, limit: 0, storeType: 'consumable' },
  { id: 'odi.kristal.1', name: 'Avuç Kristal', desc: '400 kristal', priceTry: 29.99, contents: [{ kind: 'kristal', amount: 400 }], teamGift: false, limit: 0, storeType: 'consumable' },
  { id: 'odi.kristal.2', name: 'Kese Kristal', desc: '2.400 kristal (+%20)', priceTry: 149.99, contents: [{ kind: 'kristal', amount: 2400 }], teamGift: true, limit: 0, storeType: 'consumable' },
  { id: 'odi.kristal.3', name: 'Sandık Kristal', desc: '5.200 kristal (+%30)', priceTry: 299.99, contents: [{ kind: 'kristal', amount: 5200 }], teamGift: true, limit: 0, storeType: 'consumable' },
  { id: 'odi.kristal.4', name: 'Hazine Kristal', desc: '10.000 kristal (+%50)', priceTry: 499.99, contents: [{ kind: 'kristal', amount: 10000 }], teamGift: true, limit: 0, tag: 'en-iyi-deger', storeType: 'consumable' },
  { id: 'odi.jeton.0', name: 'Tutam Jeton', desc: '15.000 jeton', priceTry: 14.99, contents: [{ kind: 'jeton', amount: 15000 }], teamGift: false, limit: 0, storeType: 'consumable' },
  { id: 'odi.jeton.1', name: 'Kese Jeton', desc: '55.000 jeton (+%10)', priceTry: 49.99, contents: [{ kind: 'jeton', amount: 55000 }], teamGift: false, limit: 0, storeType: 'consumable' },
  { id: 'odi.jeton.2', name: 'Sandık Jeton', desc: '180.000 jeton (+%20)', priceTry: 149.99, contents: [{ kind: 'jeton', amount: 180000 }], teamGift: true, limit: 0, storeType: 'consumable' },
  { id: 'odi.jeton.3', name: 'Hazine Jeton', desc: '650.000 jeton (+%30)', priceTry: 499.99, contents: [{ kind: 'jeton', amount: 650000 }], teamGift: true, limit: 0, storeType: 'consumable' },
  { id: 'odi.hiz.1', name: 'İnşaatçı Paketi', desc: '30 × 60 dk, 50 × 5 dk hızlandırıcı', priceTry: 79.99, contents: [{ kind: 'm60', amount: 30 }, { kind: 'm5', amount: 50 }], teamGift: true, limit: 0, storeType: 'consumable' },
  { id: 'odi.hiz.2', name: 'Usta İnşaatçı', desc: '15 × 8 saat, 60 × 60 dk hızlandırıcı', priceTry: 199.99, contents: [{ kind: 's8', amount: 15 }, { kind: 'm60', amount: 60 }], teamGift: true, limit: 0, storeType: 'consumable' },
];
/**
 * Mağazanın (App Store / Google Play, RevenueCat `getProducts`) döndürdüğü yerel fiyat: yalnız gösterim içindir.
 * `priceString` mağazanın kendi biçimi (vergi, kur ve ülke dahil; ör. "₺49,99", "$1.99"); sunucu satın almayı ve aylık
 * harcama sınırını TL liste fiyatıyla (`priceTry`) sayar.
 */
export interface StorePrice { id: string; priceString: string; currencyCode: string }
/** kristal ile hızlandırma: kalan her dakika için 1 kristal (yukarı yuvarlanır) — şeffaf */
export function crystalsToFinish(remainingSec: number): number { return Math.max(1, Math.ceil(remainingSec / 60)); }
export interface PurchaseRecord { id: string; productId: string; at: number; store: 'test' | 'app-store' | 'play'; amountTry: number }
/**
 * Aylık harcama sınırı (karar 28): ilk satın almadan önce oyuncu kendi seçer (önerilen SPEND_LIMIT_SUGGESTED_TRY). Düşürmek hemen geçerli;
 * yükseltmek ayrı bir onay ister (`shop.limit { confirmRaise: true }`) ve 24 saat sonra geçerli olur. 0 = satın alma kapalı.
 */
export const SPEND_LIMIT_SUGGESTED_TRY = 100;
/** ilk seçimde gösterilen sınırlar (TL); sonradan değiştirirken SPEND_LIMIT_OPTIONS */
export const SPEND_LIMIT_FIRST_CHOICES = [0, 50, 100, 250, 500] as const;
export const SPEND_LIMIT_OPTIONS = [0, 50, 100, 250, 500, 1000, 2000, 5000] as const;
export interface SpendState { monthTry: number; limitTry: number; purchases: PurchaseRecord[]; /** yükseltme isteği 24 saat sonra geçerli olur */ pendingLimitTry: number | null; pendingLimitAt: number | null;
  /** false: oyuncu sınırı henüz seçmedi; satın almadan önce seçmeli (limitTry o zaman önerilen değeri gösterir) */
  limitChosen: boolean;
  /** harcama sayacının sıfırlanacağı an: sayaç takvim ayıdır (İstanbul), sonraki ayın 1'i 00:00 */
  resetAt: number }

// ---------- İstek/yanıt sözleşmesi
export interface OpMap {
  /** campV: istemcinin anladığı kamp sürümü (CAMP_V); yoksa eski istemci sayılır ve yalnız eski binalar gönderilir */
  'hello': { req: { token?: string; name?: string; version: number; campV?: number }; res: { me: MyProfile; serverTime: number } };
  /** listede / cerceve: yalnız ilgili rozeti olan hesap (YN-041); boş istek güncel profili döndürür */
  'profile.update': { req: { name?: string; color?: number; hat?: string; listede?: boolean; cerceve?: CerceveId | '' }; res: { me: MyProfile } };
  'profile.get': { req: { id: string }; res: { profile: PublicProfile } };
  'progress.submit': { req: ProgressSubmit; res: ProgressAck };
  'friends.list': { req: Record<string, never>; res: { friends: PublicProfile[]; /** bugün hediye gönderilen arkadaşlar */ gifted?: string[] } };
  /** geriye uyumlu: istek gönderir (karşı taraf da eklemişse anında arkadaş); status yeni istemciler için */
  'friends.add': { req: { code: string }; res: { friend: PublicProfile; status?: 'istek' | 'arkadas' } };
  'friends.remove': { req: { id: string }; res: Record<string, never> };
  'chat.join': { req: { room: string }; res: { history: ChatMessage[] } };
  'chat.leave': { req: { room: string }; res: Record<string, never> };
  /** kind 'hazir': text = hazır söz kimliği (QUICK_PHRASES); replyTo: bir kartın/mesajın konusuna yanıt
   *  cid (isteğe bağlı, MK-019): istemcinin gönderim kimliği; aynı oyuncu aynı cid'i yeniden gönderirse ileti bir kez yazılır, ilk ileti döner */
  'chat.send': { req: { room: string; text: string; kind?: 'text' | 'emoji' | 'hazir'; replyTo?: string; cid?: string }; res: { msg: ChatMessage } };
  'chat.report': { req: { msgId: string }; res: Record<string, never> };
  'chat.mute': { req: { id: string; on: boolean }; res: { muted: string[] } };
  /** takım sohbeti okunma imleci (YN-071): `at` anına kadarki iletiler okundu (geri gitmez); yanıt kalan okunmamış sayısı */
  'chat.read': { req: { room: string; at: number }; res: { unread: number; msgs?: number } };
  /** okunmamış ileti sayısı (imleçten sonra, başkasının yazdığı, konu yanıtı olmayan, kendisi hakkında olmayan; en çok 99). İmleç yoksa şimdi kurulur.
   *  msgs (1.3.0, ekleme): bunlardan yalnız mesajlar (güncellemeler sayılmaz, isTeamUpdate); Takım › Sohbet › Mesajlar rozeti. Eski sunucuda yok. */
  'chat.unread': { req: { room: string }; res: { unread: number; msgs?: number } };
  /** v7: tüm takımlar (açık + başvuruyla), takım gücüne göre; filtre ve sayfalama isteğe bağlı (bkz. TAKIM BAŞVURUSU) */
  'team.list': { req: { query?: string; filter?: TeamListFilter; offset?: number; limit?: number }; res: { teams: TeamBrowseRow[]; next?: number | null; total?: number } };
  'team.create': { req: { name: string; emblem: string; description?: string; open?: boolean; minLevel?: number }; res: { team: TeamDetail } };
  'team.join': { req: { teamId?: string; code?: string }; res: { team: TeamDetail } };
  'team.leave': { req: Record<string, never>; res: Record<string, never> };
  'team.detail': { req: { teamId?: string }; res: { team: TeamDetail | null } };
  'team.kick': { req: { id: string }; res: { team: TeamDetail } };
  'team.role': { req: { id: string; role: TeamRole }; res: { team: TeamDetail } };
  /** helpLeft: istekten sonra bugün kalan hak (YN-147; eski sunucu göndermez) */
  'team.help.request': { req: { level: number }; res: { request: HelpRequest; helpLeft?: number } };
  /** kendiliğinden lider olma kartı görüldü (TeamDetail.leaderNotice bir daha gelmez; YN-148) */
  'team.leader.seen': { req: Record<string, never>; res: Record<string, never> };
  'team.help.give': { req: { requestId: string }; res: { request: HelpRequest } };
  'war.state': { req: Record<string, never>; res: { war: WarState } };
  'war.targets': { req: { regions: string[] }; res: { war: WarState } };
  'raid.state': { req: Record<string, never>; res: { raid: RaidState } };
  'race.create': { req: { level?: number }; res: { room: RaceRoom } };
  'race.join': { req: { roomId: string }; res: { room: RaceRoom } };
  /**
   * lobide bekleyen açık oda varsa ona katar, yoksa en yüksek bölümde yeni oda açar. created: bekleyen oda yoktu, bu istekle yeni
   * oda açıldı (o an hızlı yarışta bekleyen başka oyuncu yok; istemci bunu açıkça söyler, YN-247)
   */
  'race.quick': { req: Record<string, never>; res: { room: RaceRoom; created: boolean } };
  /** bulunduğu lobiyi takım sohbetine duyur: Takım Akışı'na davet kartı (FeedType 'yaris'; oda başına bir kez, YN-247) */
  'race.announce': { req: Record<string, never>; res: { msg: ChatMessage } };
  'race.invite': { req: { friendId: string }; res: Record<string, never> };
  'race.ready': { req: { ready: boolean }; res: { room: RaceRoom } };
  'race.leave': { req: Record<string, never>; res: Record<string, never> };
  'race.finish': { req: { completed: boolean; score: number; timeSec: number }; res: { room: RaceRoom } };
  /** odanın güncel hâli (katılmadan; yeniden bağlanınca). Oda yoksa ya da oyuncu bu odada hiç olmadıysa 'YOK' (MK-031) */
  'race.state': { req: { roomId: string }; res: { room: RaceRoom } };
  'league.state': { req: Record<string, never>; res: { league: LeagueState } };
  'inbox.list': { req: Record<string, never>; res: { items: InboxItem[] } };
  /** kilit hediyesi alınınca `acik`: oyuncunun güncel açılımları (1.2.0) */
  'inbox.claim': { req: { id: string }; res: { item: InboxItem; wallet: Wallet; acik?: PlayerUnlocks } };
  /**
   * `dailyLeft` / `dailyResetAt` (YN-269, yalnız ekleme): günlük yerel ödül sınırında (`LOCAL_JETON_DAILY_MAX`) bugün kalan jeton ve
   * sınırın yenileneceği an (sıradaki İstanbul gece yarısı, sunucu saati). Eski sunucu göndermez; istemci o zaman sayı yazmaz.
   * `carry` / `carriedToday` (karar 54, YN-270, yalnız ekleme): sınırı aşıp sonraki günlere bekleyen ödül jetonu ve bugün bekleyenden
   * hesaba geçen. Gün döndüyse wallet.get önce bekleyeni sınır içinde hesaba geçirir. Eski sunucu göndermez (aşan kısım kaybolur).
   */
  'wallet.get': { req: Record<string, never>; res: { wallet: Wallet; dailyLeft?: number; dailyResetAt?: number; carry?: number; carriedToday?: number } };
  'camp.state': { req: Record<string, never>; res: { camp: CampState; wallet: Wallet } };
  'camp.upgrade': { req: { id: BuildingId }; res: { camp: CampState; wallet: Wallet } };
  /**
   * bir sonraki inşaatı sıraya al (campV ≥ 3): bedel şimdi düşer, süren inşaat bitince kendiliğinden başlar. Tek yer; süren binayla
   * aynı bina olamaz; Merkez sınırı süren inşaat bittikten sonraki seviyeye göre. Süren inşaat yoksa hemen başlar (`started: true`).
   */
  'camp.queue': { req: { id: BuildingId }; res: { camp: CampState; wallet: Wallet; started: boolean } };
  /** sıradaki inşaatı çıkar: ödenen bedel tamamen geri verilir */
  'camp.unqueue': { req: Record<string, never>; res: { camp: CampState; wallet: Wallet; refunded: number } };
  'camp.speedup': { req: { id: BuildingId; item: 'm5' | 'm60' | 's8' | 'kristal'; count?: number }; res: { camp: CampState; wallet: Wallet } };
  'camp.collect': { req: Record<string, never>; res: { camp: CampState; wallet: Wallet; collected: number; /** 2.0: depodan gelen malzemeler */ sesTasi?: number; isikOzu?: number } };
  'camp.help.request': { req: { id: BuildingId }; res: { camp: CampState } };
  'team.camp.help': { req: { playerId: string; building: BuildingId }; res: { given: number } };
  'team.camp.helpAll': { req: Record<string, never>; res: { given: number } };
  /** Tedavi Odası: hazırlanacak malzemeyi seç (rafta biriken önce çantaya alınır; null = dur) */
  'camp.remedy.make': { req: { item: string | null }; res: { camp: CampState; collected: number } };
  /** Tedavi Odası: raftakileri çantaya al (zamana bağlı; ikinci çağrı 0 alır) */
  'camp.remedy.collect': { req: Record<string, never>; res: { camp: CampState; collected: number } };
  'team.extra': { req: Record<string, never>; res: { extra: TeamExtra } };
  'team.donate': { req: { tech: TechId; jeton: number }; res: { extra: TeamExtra; wallet: Wallet } };
  'team.gift.claim': { req: { giftId: string }; res: { extra: TeamExtra; wallet: Wallet } };
  'team.goal.claim': { req: { goalId: string; tier: number }; res: { extra: TeamExtra; wallet: Wallet } };
  'shop.list': { req: Record<string, never>; res: { products: (ShopProduct & { bought: number })[]; spend: SpendState; testStore: boolean; /** sunucu gerçek mağaza makbuzunu doğrulayabilir mi (REVENUECAT_API_KEY tanımlı). false ise istemci mağaza ödemesi başlatmaz: para çekilip ürün verilemeyen durum olmasın. Eski sunucu göndermez (yalnız ekleme) */ realStore?: boolean;
    /** günlük mağaza hediyesi (1.3.0; eski sunucu göndermez): miktar ve bugün alınıp alınmadığı */ gunluk?: { kristal: number; alindi: boolean } } };
  /** günlük mağaza hediyesi: shop.list'ten en az MAGAZA_HEDIYE.bekleSn sonra, günde bir kez (ERKEN, ALINDI) */
  'shop.gunluk': { req: Record<string, never>; res: { kristal: number; wallet: Wallet } };
  /** günlük mağaza hediyesi bugün alındı mı (salt okuma; mağaza girişlerindeki bildirim noktası için, ziyaret saymaz) */
  'shop.gunlukDurum': { req: Record<string, never>; res: { kristal: number; alindi: boolean } };
  /**
   * Mağaza işlemi (receipt = mağaza işlem kimliği) idempotent işlenir: aynı işlem bu hesaba zaten işlendiyse yeniden verilmez,
   * `already: true` ile başarı döner (bekleyen ödeme kuyruğu bunu "işlendi" sayar). Başka hesaba işlenmişse BASKA_HESAP.
   * Doğrulanan gerçek ödeme sınır yüzünden reddedilmez (para alınmıştır): sınırlar ödemeden önce `shop.check` ile denetlenir.
   */
  'shop.purchase': { req: { productId: string; store: 'test' | 'app-store' | 'play'; receipt?: string }; res: { wallet: Wallet; spend: SpendState; teamGiftSent: boolean; already?: boolean } };
  /** mağaza ödemesini başlatmadan hemen önce: ürün sınırı ve aylık harcama sınırı (ihlalde LIMIT / SINIR_SEC / HARCAMA_SINIRI) */
  'shop.check': { req: { productId: string }; res: { ok: true } };
  /**
   * Satın alımları geri yükle (ve ödemesi alınıp hesaba hiç işlenmemiş işlemleri tamamla): sunucu RevenueCat'ten bu oyuncunun
   * (appUserID = oyuncu kimliği) bütün mağaza işlemlerini okur; hiçbir hesaba işlenmemiş olanları bu hesaba işler. Bu hesaba işlenmiş
   * olanlar `alreadyHere` (yalnız geri yüklenebilir türler), başka hesaba işlenmiş olanlar `elsewhere` (ikinci kez verilmez).
   */
  'shop.restore': { req: Record<string, never>; res: { restored: { productId: string; store: 'app-store' | 'play' }[]; alreadyHere: string[]; elsewhere: string[]; wallet: Wallet; spend: SpendState; teamGiftSent: boolean } };
  /** ilk seçim hemen geçerli; düşürmek hemen; yükseltmek confirmRaise: true ister (yoksa ONAY hatası) ve 24 saat sonra geçerli */
  'shop.limit': { req: { limitTry: number; confirmRaise?: boolean }; res: { spend: SpendState } };
  'me.bonuses': { req: Record<string, never>; res: { coinPct: number; shieldChancePct: number; firstHitIgnorePct: number; warPct: number; raidPct: number } };
  /** yerel meta ödüllerinin (görev/takvim/sandık/hazine…) jetonu: ledgerId ile idempotent, günlük üst sınırlı */
  'wallet.local': { req: { ledgerId: string; jeton: number; reason: string }; res: { wallet: Wallet; credited: number; dailyLeft: number; /** sınırın yenileneceği an (YN-269; eski sunucu göndermez) */ dailyResetAt?: number; /** karar 54: sonraki günlere bekleyen ödül jetonu (bu kaydın hesaba geçmeyen kısmı dahil; eski sunucu göndermez) */ carry?: number; carriedToday?: number; /** bu kaydın bekleyen ödüle yazılan kısmı (LOCAL_JETON_CARRY_MAX; `jeton - credited - carryAdded` eklenmedi). Eski sunucu ve göç 17'den önceki kaydın yinelenen yanıtı göndermez */ carryAdded?: number } };
  /** jeton harcama (şimdilik yalnızca `yetenek:<id>`; sunucu maliyeti doğrular, aynı yetenek iki kez alınmaz) */
  'wallet.spend': { req: { jeton: number; reason: string }; res: { wallet: Wallet; skills: string[] } };
  /** sunucuda kayıtlı yetenekler (SKILL_TREE kimlikleri) */
  'skills.list': { req: Record<string, never>; res: { skills: string[] } };
  /** cihazdaki çevrimdışı bölüm ilerlemesini hesaba taşır: yalnızca açık bölüm ve en iyi yıldız/skor (jeton, savaş, baskın, lig vermez) */
  'progress.sync': { req: { best: { level: number; stars: number; score: number }[] }; res: { highest: number; stars: number } };
}
export type Op = keyof OpMap;

export interface EvtMap {
  'presence': { id: string; online: boolean };
  'chat': { msg: ChatMessage };
  'friend.updated': { friend: PublicProfile };
  'team.updated': { team: TeamDetail | null };
  'team.help': { request: HelpRequest };
  'war.updated': { war: WarState };
  'raid.updated': { raid: RaidState };
  'race.updated': { room: RaceRoom };
  'race.pos': RacePos;
  'race.invited': { room: RaceRoom; from: PublicProfile };
  'inbox.new': { item: InboxItem };
  'kicked': { reason: string };
  'wallet.updated': { wallet: Wallet };
  'camp.updated': { camp: CampState };
  'camp.helped': { from: string; name: string; building: BuildingId; seconds: number };
  'team.extra.updated': { extra: TeamExtra };
  'team.gift': { gift: TeamGift };
  'team.campHelpNeeded': { requests: { playerId: string; name: string; building: BuildingId; endsAt: number; helpsReceived: number; helpsMax: number }[] };
}
export type Evt = keyof EvtMap;

/** Kablo biçimi */
export type WireReq = { t: 'req'; id: number; op: Op; data: unknown };
export type WireFire = { t: 'fire'; op: 'race.pos'; data: { x: number; y: number; pct: number } } | { t: 'fire'; op: 'dm.typing'; data: { to: string } };
export type WireRes = { t: 'res'; id: number; ok: true; data: unknown } | { t: 'res'; id: number; ok: false; error: string; code?: string };
export type WireEvt = { t: 'evt'; ev: Evt; data: unknown };

/** Sabitler (sunucu ve istemci aynı değeri kullanır) */
export const SOCIAL_LIMITS = {
  nameMin: 3, nameMax: 16, chatMax: 200, chatCooldownMs: 1200, teamMax: 30, teamNameMax: 20, targetsMax: 3,
  helpMax: 5, raceMax: 4, raceCountdownMs: 4000, racePosHz: 8, historySize: 50,
} as const;

/** Bölge Savaşı haritası: 12 bölge, her biri bir ya da iki biyomdan puan alır. */
export const WAR_REGIONS: { id: string; name: string; biomes: string[] }[] = [
  { id: 'kepce', name: 'Kulak Kepçesi', biomes: ['dis-kulak'] },
  { id: 'kanal', name: 'Dış Kanal', biomes: ['kanal'] },
  { id: 'zar', name: 'Kulak Zarı', biomes: ['zar'] },
  { id: 'cekic', name: 'Çekiç Ovası', biomes: ['kemikcikler'] },
  { id: 'uzengi', name: 'Üzengi Geçidi', biomes: ['kemikcikler', 'zar'] },
  { id: 'taban', name: 'Koklea Tabanı', biomes: ['koklea-1'] },
  { id: 'orta', name: 'Koklea Ortası', biomes: ['koklea-2'] },
  { id: 'tepe', name: 'Koklea Tepesi', biomes: ['koklea-3'] },
  { id: 'sinir', name: 'İşitme Siniri', biomes: ['sinir'] },
  { id: 'sap', name: 'Beyin Sapı', biomes: ['beyin-sapi'] },
  { id: 'korteks', name: 'İşitme Korteksi', biomes: ['korteks'] },
  { id: 'merkez', name: 'Ninni Merkezi', biomes: ['dis-kulak', 'kanal', 'zar', 'kemikcikler', 'koklea-1', 'koklea-2', 'koklea-3', 'sinir', 'beyin-sapi', 'korteks'] },
];

/** Bir bölüm sonucunun savaş puanı (tamamlanmadıysa 0). Para ile alınamaz; yalnızca oynayarak. */
export function warPointsFor(p: Pick<ProgressSubmit, 'completed' | 'stars' | 'level'>): number {
  if (!p.completed) return 0;
  return 10 * p.stars + Math.ceil(p.level / 4);
}
/** Baskın hasarı: tamamlanan her bölüm canavara vurur; boss bölümleri iki kat. */
export function raidDamageFor(p: Pick<ProgressSubmit, 'completed' | 'stars' | 'mechanic'>): number {
  if (!p.completed) return 0;
  return (5 + 5 * p.stars) * (p.mechanic === 'boss' ? 2 : 1);
}
/**
 * Lig puanı tekrar sınırı (karar 26): bir bölüm aynı lig haftasında en çok LEAGUE_FULL_RUNS_PER_LEVEL kez tam puan (leaguePointsFor) yazar;
 * o bölümün sonraki her bitirişi LEAGUE_REPLAY_POINTS yazar. Bitirilemeyen koşu zaten 1 puandır ve hakkı harcamaz. Sunucu uygular.
 */
export const LEAGUE_FULL_RUNS_PER_LEVEL = 2;
export const LEAGUE_REPLAY_POINTS = 1;
/** bu koşunun lig puanı: `fullRunsBefore` bu hafta bu bölümde daha önce yazılmış tam puanlı bitiriş sayısı */
export function leagueRunPoints(full: number, completed: boolean, fullRunsBefore: number): { points: number; replay: boolean } {
  if (!completed || fullRunsBefore < LEAGUE_FULL_RUNS_PER_LEVEL) return { points: full, replay: false };
  return { points: LEAGUE_REPLAY_POINTS, replay: true };
}

// ---------- Usta Sandığı (1.3.0): oynayarak kazanılan puanlar kampı kolaylaştırır
/**
 * Puanların kampa katkısı (sahip kararı, 28.11.2026). Üç parça, hepsi sunucuda uygulanır ve satın alınamaz:
 *  1. Usta Sandığı: bu haftanın lig puanı eşikleri geçtikçe çantaya ücretsiz hızlandırıcı (her eşik haftada bir kez, kendiliğinden).
 *  2. Lig kademesi: inşaat başlarken süre kademeye göre kısalır (takımın Hızlı İnşaat teknolojisine eklenir).
 *  3. Bölüm rekoru: bir bölümde kendi en iyi puanını geçmek Kamp XP verir (günde en çok rekorGunluk kez).
 * Tek yön: kamp lig puanına geri hiçbir şey eklemez (2.0 karar 56: kamp gücü savaş, baskın, Sessizlik ve güç sıralamasında sayılır). Rahat deneme ve yönetici koşusu
 * lig puanı yazmadığı için bunlara katkı vermez.
 */
export interface UstaEsik { need: number; m5: number; m60: number }
export const USTA = {
  esikler: [
    { need: 100, m5: 2, m60: 0 },
    { need: 250, m5: 0, m60: 1 },
    { need: 500, m5: 0, m60: 1 },
    { need: 800, m5: 0, m60: 2 },
  ] as readonly UstaEsik[],
  ligIndirim: { bronz: 0, gumus: 5, altin: 10, koklea: 15 } as Readonly<Record<LeagueTier, number>>,
  rekorXp: 5,
  rekorGunluk: 10,
} as const;
/** kampta gösterilen durum (camp.state içinde; eski sunucu göndermez) */
export interface UstaState {
  week: string; endsAt: number; points: number;
  /** bu hafta verilmiş eşik sayısı (USTA.esikler sırasıyla) */ verilen: number;
  tier: LeagueTier; indirimPct: number;
  /** bugün Kamp XP veren rekor sayısı */ rekorBugun: number;
}
/** eşiğin ödül metni: "2 adet 5 dk", "1 adet 60 dk" */
export function ustaOdulMetni(e: Pick<UstaEsik, 'm5' | 'm60'>): string {
  return [e.m5 ? `${e.m5} adet 5 dk` : '', e.m60 ? `${e.m60} adet 60 dk` : ''].filter(Boolean).join(' + ') + ' hızlandırıcı';
}
/** sıradaki eşik (hepsi alındıysa null) */
export const ustaSiradaki = (points: number): UstaEsik | null => USTA.esikler.find((e) => e.need > points) ?? null;
/** Lig puanı: yıldız + yarış derecesi (yarıştaysa). Tekrar sınırı için leagueRunPoints. */
export function leaguePointsFor(p: Pick<ProgressSubmit, 'completed' | 'stars'>, racePlace?: number | null): number {
  if (!p.completed) return 1;
  const race = racePlace == null ? 0 : racePlace === 1 ? 30 : racePlace === 2 ? 15 : racePlace === 3 ? 8 : 3;
  return 5 + p.stars * 5 + race;
}

// =====================================================================
// ETKİNLİKLER (grup + bireysel). Yalnızca EKLEME: OpMap/EvtMap aşağıda arayüz birleştirme ile genişler.
// Dürüstlük: tüm puanlar oynayarak kazanılır (parayla alınmaz), ödüller sabit ve önceden görünür,
// geri sayımlar gerçek etkinlik süreleridir, rakip/katılımcıların hepsi gerçek oyuncudur.
// =====================================================================

export type EventKind = 'ralli' | 'duello' | 'bayrak' | 'avi' | 'quiz' | 'gorev' | 'meydan' | 'turnuva'
  /** 2.0 Zor Yol (zoryol.ts) */
  | 'zor';
export interface EventReward { kind: InboxKind; amount: number; ref: string }
export interface EventPeriod { key: string; startsAt: number; endsAt: number }

// ---------- Ralli (takım ortak mini canavar)
export type RallyMonsterId = 'serumen-yavrusu' | 'cinlama-cini' | 'yanki-hayaleti';
export interface RallyMonsterDef {
  id: RallyMonsterId; name: string; emoji: string; desc: string;
  /** ralli bölümü: generateLevel('insan', level, DEFAULT_PROFILE, rally.salt) */
  level: number;
  /** can = hpBase + hpPerMember × katılımcı sayısı; saldırı başlayınca (ilk vuruş) sabitlenir (sahip kararı 43, YN-117) */
  hpBase: number; hpPerMember: number;
  /** kazanılınca katılan herkese (ödül kutusu) */
  reward: EventReward[];
  /** kazanılınca takım XP'si */
  teamXp: number;
}
export const RALLY_MONSTERS: RallyMonsterDef[] = [
  { id: 'serumen-yavrusu', name: 'Serumen Yavrusu', emoji: '🟤', desc: 'Kanalda yuvarlanan yapışkan bir yavru. Isınmak için ideal!', level: 6, hpBase: 80, hpPerMember: 60,
    reward: [{ kind: 'jeton', amount: 150, ref: 'ralli' }, { kind: 'kristal', amount: 10, ref: 'ralli' }], teamXp: 40 },
  { id: 'cinlama-cini', name: 'Çınlama Cini', emoji: '🧞', desc: 'Kulak zarında vızıldayan inatçı bir cin. Zıplamayı unutma!', level: 9, hpBase: 140, hpPerMember: 90,
    reward: [{ kind: 'jeton', amount: 220, ref: 'ralli' }, { kind: 'kristal', amount: 20, ref: 'ralli' }], teamXp: 70 },
  { id: 'yanki-hayaleti', name: 'Yankı Hayaleti', emoji: '👻', desc: 'Koklea sularında yankılanan hayalet. En zorlu ralli!', level: 21, hpBase: 200, hpPerMember: 120,
    reward: [{ kind: 'jeton', amount: 300, ref: 'ralli' }, { kind: 'kristal', amount: 35, ref: 'ralli' }, { kind: 'kalkan', amount: 1, ref: 'ralli' }], teamXp: 100 },
];
export const RALLY_RULES = { durationMs: 10 * 60_000, minPlayers: 2, triesPerPlayer: 3, startsPerTeamDay: 6, rewardsPerPlayerDay: 5, duelPoints: 60 } as const;
/** ralli hasarı: tamamlanırsa 60 + 30 × yıldız, tamamlanmazsa 15 (şeffaf) */
export function rallyDamageFor(r: { completed: boolean; stars: number }): number { return r.completed ? 60 + 30 * Math.max(0, Math.min(3, r.stars)) : 15; }
/**
 * Ralli canı katılımcı sayısına göre (sahip kararı 43, YN-117): hpBase + hpPerMember × katılımcı.
 * Saldırı başlayana (ilk vuruş) dek her katılımla yeniden hesaplanır; ilk vuruşta sabitlenir ve yeni katılım kapanır,
 * böylece can her zaman ödül alacak kişi sayısına göredir (geç katılanla kolaylaşmaz).
 */
export function rallyMaxHp(m: Pick<RallyMonsterDef, 'hpBase' | 'hpPerMember'>, participants: number): number { return m.hpBase + m.hpPerMember * Math.max(1, participants); }
/** bir koşunun en çok hasarı (3 yıldızla bitiriş) */
export const RALLY_MAX_HIT = rallyDamageFor({ completed: true, stars: 3 });
/** bir katılımcının bütün haklarıyla en çok hasarı */
export const RALLY_MAX_PER_PLAYER = RALLY_RULES.triesPerPlayer * RALLY_MAX_HIT;
/** n katılımcıyla kişi başına düşen ortalama hasar (yukarı yuvarlı); RALLY_MAX_PER_PLAYER'ı aşmaz (denge testi: ralli.test.ts) */
export function rallyPerPlayerNeed(m: Pick<RallyMonsterDef, 'hpBase' | 'hpPerMember'>, participants: number): number {
  const n = Math.max(1, participants); return Math.ceil(rallyMaxHp(m, n) / n);
}
/** açık rallide şu anki katılımcıların kalan haklarıyla verebileceği en çok hasar */
export function rallyReachable(participants: readonly { tries: number }[]): number {
  return participants.reduce((a, p) => a + Math.max(0, RALLY_RULES.triesPerPlayer - p.tries) * RALLY_MAX_HIT, 0);
}
/**
 * Ralli ödülünün ödül kutusu satırındaki nedeni (sunucu yazar). İstemci kazanma sandığında "Topla"ya basılınca o rallinin satırlarını
 * bu neden + kazanma anıyla (inbox `at` ≥ `wonAt`) bulup `inbox.claim` ile alır (OT-ekonomi-denetci-32).
 */
export const rallyRewardReason = (monsterName: string) => `Ralli kazanıldı: ${monsterName}`;
/** silinmiş hesabın adı (DELETED_PLAYER_NAME) ralli ekranında ve kartlarında böyle görünür; sunucu verisi değişmez (YN-116) */
export const LEFT_PLAYER_LABEL = 'Ayrılan bir oyuncu';
export function rallyShownName(name: string): string { return name === DELETED_PLAYER_NAME ? LEFT_PLAYER_LABEL : name; }
/**
 * 'kaybedildi': saldırı açıldı (en az RALLY_RULES.minPlayers katılımcı), süre doldu, canavar kaçtı. 'sayilmadi': süre en az katılımcıya
 * ulaşmadan doldu; saldırı hiç açılmadı, ralli günlük hakka sayılmaz (YN-245; sunucuda satır 'kaybedildi', ayrım katılımcı sayısından).
 */
export type RallyStatus = 'acik' | 'kazanildi' | 'kaybedildi' | 'sayilmadi';
export interface RallyParticipant {
  id: string; name: string; color: number; hat: string; damage: number; tries: number; joinedAt: number;
  /**
   * kazanılan rallide katılımcının ödülü (YN-171): 'kutuda' Ödül kutusunda bekliyor, 'alindi' alındı (kazanma penceresindeki
   * "Topla" ya da Ödül kutusu: cüzdanda), 'yok' bugünkü ralli ödülü dolmuştu. Ralli kazanılmadıysa yok.
   */
  reward?: 'kutuda' | 'alindi' | 'yok';
}
export interface RallyHit { id: string; name: string; damage: number; stars: number; completed: boolean; at: number }
export interface RallyState {
  id: string; teamId: string; monster: RallyMonsterId; salt: number; starterId: string; starterName: string;
  status: RallyStatus; hp: number; maxHp: number; startsAt: number; endsAt: number; wonAt: number | null;
  /** canın dayandığı katılımcı sayısı (maxHp = rallyMaxHp(canavar, hpPlayers)) */
  hpPlayers: number;
  /** ilk vuruş yapıldı: can sabit, yeni katılım kapalı (YN-117) */
  attackStarted: boolean;
  participants: RallyParticipant[]; hits: RallyHit[];
}
/**
 * "Takım arkadaşını çağır" kaydı (YN-224, OT-takim-kaptani-39): bu ralliye benim gönderdiğim özel mesaj davetleri, kişi başına son davet.
 * seen: çağrılan, özel mesajlarda bu daveti okudu (dm_reads; özel mesajdaki çift tikle aynı kaynak). Tahmin yok: okunmadıysa false.
 */
export interface RallyCall { id: string; name: string; at: number; seen: boolean }

// ---------- Takım Düellosu (48 saat, haftada 2 dönem)
export interface DuelSide { teamId: string; name: string; emblem: string; power: number; points: number; top: { id: string; name: string; points: number }[] }
export interface DuelState {
  /** şu anki düello dönemi (yoksa iki dönem arası) */
  period: EventPeriod | null;
  next: EventPeriod;
  status: 'kapali' | 'araniyor' | 'eslesti';
  me: DuelSide | null;
  rival: DuelSide | null;
  myPoints: number;
  /** son 2 saat (gerçek) */
  finalPush: boolean;
  finalPushMs: number;
  rewards: { win: EventReward[]; lose: EventReward[]; tie: EventReward[] };
  /** son biten düellonun sonucu (varsa) */
  last: { key: string; result: 'kazandi' | 'kaybetti' | 'berabere'; mine: number; theirs: number; rivalName: string; rivalEmblem: string } | null;
}
/**
 * Düello puanı. Yıldız puanı tekrar sınırı (karar 26 düelloya da, YN-106): bir bölüm aynı düello döneminde en çok `fullRunsPerLevel`
 * kez tam puan (yıldız × `starPoints`) yazar, o bölümün sonraki her bitirişi `replayPoints`. Ralli ve Bayrak ayağı puanları sınırsız.
 */
export const DUEL_RULES = { starPoints: 10, fullRunsPerLevel: LEAGUE_FULL_RUNS_PER_LEVEL, replayPoints: LEAGUE_REPLAY_POINTS, rallyWin: 60, relayLeg: 40, relayImprove: 10 } as const;
/** bu bitirişin düello yıldız puanı: `fullRunsBefore` bu dönemde bu bölümde daha önce tam puan yazmış bitiriş sayısı */
export function duelStarPoints(stars: number, fullRunsBefore: number): { points: number; replay: boolean } {
  if (stars <= 0) return { points: 0, replay: false };
  if (fullRunsBefore < DUEL_RULES.fullRunsPerLevel) return { points: stars * DUEL_RULES.starPoints, replay: false };
  return { points: DUEL_RULES.replayPoints, replay: true };
}

// ---------- Bayrak Yarışı (haftalık, 4 ayak, asenkron)
export interface RelayLeg {
  index: number; level: number; salt: number; best: { id: string; name: string; timeSec: number } | null; firstBy: { id: string; name: string } | null;
  /**
   * takımın şimdiki üyelerinden bu ayağın en iyi süresi (YN-194): rekor ayrılan ya da hesabı silinen birindeyse bugünkü takımın
   * hangi ayağı ne sürede koştuğu buradan görünür. Rekor ve toplam kuralı değişmez (parkura `best` sayılır). Eski sunucuda yok.
   */
  teamBest?: { id: string; name: string; timeSec: number } | null;
}
export interface RelayState {
  period: EventPeriod;
  legs: RelayLeg[];
  /** sıradaki ayak (0-3); 4 = parkur tamamlandı (artık her ayakta süre iyileştirilebilir) */
  current: number;
  carrier: { id: string; name: string; since: number; until: number } | null;
  lastRunner: { id: string; name: string } | null;
  totalSec: number | null;
  ranking: { teamId: string; name: string; emblem: string; totalSec: number | null; legs: number }[];
  history: { leg: number; id: string; name: string; timeSec: number; at: number }[];
  rewards: { finish: EventReward[]; podium: EventReward[][] };
}

// ---------- Ses Avı (3 günlük ortak toplama)
export interface HuntTier { need: number; reward: EventReward[]; reached: boolean }
export interface HuntState { period: EventPeriod | null; next: EventPeriod; target: number; progress: number; tiers: HuntTier[]; song: number[] | null; songName: string; contributors: { id: string; name: string; notes: number }[] }

// ---------- Kulak Bilgi Yarışması (canlı takım quizi)
export type QuizPhase = 'lobi' | 'soru' | 'cevap' | 'bitti';
export interface QuizQuestionView { index: number; total: number; text: string; choices: string[]; startsAt: number; endsAt: number; answer: number | null; explain: string | null; myChoice: number | null; answered: number;
  /** soruyu öneren oyuncunun takma adı (izinle; açıklanınca, varsa) */ oneren?: string | null }
export interface QuizPlayer { id: string; name: string; color: number; score: number; correct: number; answered: boolean; lastCorrect: boolean | null }
export interface QuizState { id: string; teamId: string; phase: QuizPhase; startedBy: string; lobbyEndsAt: number; endsAt: number; players: QuizPlayer[]; question: QuizQuestionView | null; teamAvg: number; questionMs: number; revealMs: number;
  /** bu yarışmanın soruları hangi düzeyden (soru dizisinden sayılır; bekleme odası ve sonuçtaki dürüst düzey satırı, YN-187) */ levels: { odyoloji: number; genel: number };
  /** 'katilanlar': sorular henüz seçilmedi (sabit saatli yarışmanın bekleme odası); levels şu anki katılanlara göre seçilecek olanı söyler (karar 47) */ levelsBy?: 'katilanlar' }
export interface QuizInfo { nextSlotAt: number; slotOpen: boolean; canStart: boolean; startsLeft: number; ranking: { teamId: string; name: string; emblem: string; avg: number; /** puanın geldiği yarışmanın saati (her takımın bugünkü en iyi yarışması; YN-209) */ at: number }[]; rewards: { perCorrect: number; bonusAvg: number; bonus: EventReward[] } }

// ---------- Günlük takım görevleri
export type TeamQuestKind = 'bolum' | 'yildiz' | 'uye' | 'ralli' | 'quiz' | 'bayrak' | 'avi';
export interface TeamQuest { kind: TeamQuestKind; text: string; need: number; progress: number; done: boolean; reward: EventReward[] }
export interface TeamQuestsState { day: string; endsAt: number; quests: TeamQuest[]; bonus: EventReward[]; allDone: boolean }

// ---------- Günün Meydan Okuması (bireysel)
export interface RankRow { id: string; name: string; color: number; score: number; rank: number }
export interface ChallengeState {
  day: string; endsAt: number; level: number; salt: number; tries: number; maxTries: number; best: number | null;
  rank: number | null; total: number; top: RankRow[]; friends: RankRow[];
  /** min: kademenin verilmesi için gereken en az katılımcı (puanı olan) sayısı (sahip kararı 53) */
  rewards: { label: string; items: EventReward[]; min: number }[];
  /** eşik altında kalan katılımda puanı olan herkese verilen tek ödül; minFirst: 1.'lik ödülünün, minAll: 2.–10. ödüllerinin eşiği */
  participation: EventReward[]; minFirst: number; minAll: number;
  /** son oynadığım gün: gün sonu sırası, o günün gerçek katılan sayısı ve aldığım ödül (sıra/katılım; ilk 10 ve ilk %10 dışıysa null) */
  last: { day: string; rank: number; score: number; total: number; prize: { kind: 'sira' | 'katilim'; items: EventReward[] } | null } | null;
}

// ---------- Haftalık Turnuva (bireysel, 50 kişilik grup)
export interface TourneyState {
  week: string; endsAt: number; levels: { slot: number; level: number; salt: number; best: number | null }[];
  total: number; rank: number | null; groupSize: number; group: RankRow[];
  rewards: { label: string; items: EventReward[] }[];
}

// ---------- Bildirim ve genel bakış
export interface EventNotice { id: string; kind: EventKind; icon: string; title: string; text: string; at: number; /** tıklayınca açılacak etkinlik */ target: EventKind; ref?: string }
export interface EventsOverview {
  serverTime: number; fast: boolean; inTeam: boolean;
  rally: RallyState | null; rallyStartsLeft: number;
  duel: DuelState | null; relay: RelayState | null; hunt: HuntState | null;
  quiz: QuizState | null; quizInfo: QuizInfo | null; quests: TeamQuestsState | null;
  challenge: ChallengeState; tourney: TourneyState;
}

/** etkinlik koşusu sonucu (sunucu makullük denetler; runId ile idempotent) */
export interface EventRun { runId: string; completed: boolean; stars: number; score: number; timeSec: number }

export interface OpMap {
  'events.overview': { req: Record<string, never>; res: { overview: EventsOverview } };
  /** rallyId: o ralli (davet kartı, sohbet kartı; takımın değilse ya da yoksa null); yoksa takımın açık/son rallisi */
  'rally.state': { req: { rallyId?: string }; res: { rally: RallyState | null; startsLeft: number } };
  'rally.start': { req: { monster: RallyMonsterId }; res: { rally: RallyState } };
  'rally.join': { req: { rallyId: string }; res: { rally: RallyState } };
  'rally.hit': { req: EventRun & { rallyId: string }; res: { rally: RallyState; damage: number } };
  /** bu ralliye özel mesajla çağırdıklarım ve davetin okunup okunmadığı (YN-224) */
  'rally.calls': { req: { rallyId: string }; res: { calls: RallyCall[] } };
  'duel.state': { req: Record<string, never>; res: { duel: DuelState } };
  'relay.state': { req: Record<string, never>; res: { relay: RelayState } };
  'relay.take': { req: Record<string, never>; res: { relay: RelayState } };
  'relay.pass': { req: { to: string }; res: { relay: RelayState } };
  /**
   * improved: bu koşu ayağın en iyi süresi oldu. record: koşudan sonra ayağın parkura sayılan süresi (rekor; kim, kaç sn) — rekor kırılmadıysa
   * sonuç kartı "Rekor 46,9 sn · senin koşun 47,1 sn" diye karşılaştırır (OT-buyuk-yazi-48)
   */
  'relay.submit': { req: EventRun & { leg: number }; res: { relay: RelayState; improved: boolean; record: RelayLeg['best'] } };
  'hunt.state': { req: Record<string, never>; res: { hunt: HuntState } };
  'quiz.state': { req: Record<string, never>; res: { quiz: QuizState | null; info: QuizInfo } };
  'quiz.start': { req: { level?: 'genel' | 'odyoloji' }; res: { quiz: QuizState } };
  'quiz.join': { req: { quizId: string; level?: 'genel' | 'odyoloji' }; res: { quiz: QuizState } };
  'quiz.go': { req: { quizId: string }; res: { quiz: QuizState } };
  'quiz.answer': { req: { quizId: string; index: number; choice: number }; res: { quiz: QuizState } };
  'tquests.state': { req: Record<string, never>; res: { quests: TeamQuestsState } };
  'challenge.state': { req: Record<string, never>; res: { challenge: ChallengeState } };
  'challenge.submit': { req: EventRun; res: { challenge: ChallengeState } };
  'tourney.state': { req: Record<string, never>; res: { tourney: TourneyState } };
  'tourney.submit': { req: EventRun & { slot: number }; res: { tourney: TourneyState } };
}

export interface EvtMap {
  'events.notice': { notice: EventNotice };
  'rally.updated': { rally: RallyState; /** takımın bugün kalan ralli hakkı (kimse katılmadan süresi dolan ralli hakkı geri verir) */ startsLeft?: number };
  'duel.updated': { duel: DuelState };
  'relay.updated': { relay: RelayState };
  'hunt.updated': { hunt: HuntState };
  'quiz.updated': { quiz: QuizState };
  'tquests.updated': { quests: TeamQuestsState };
}

// =====================================================================
// ARKADAŞLIK VE ÖZEL MESAJ (v2). Yalnızca EKLEME: OpMap/EvtMap aşağıda arayüz birleştirme ile genişler.
// Arkadaşlık artık istekle kurulur (karşı taraf kabul eder); eski 'friends.add' {code} istek gönderir,
// iki taraf da birbirini eklediyse anında arkadaş olurlar.
// Özel mesaj izni: arkadaşlar ve AYNI TAKIMDAKİLER birbirine yazabilir; diğer herkese kapalı.
// Engelleme her iki yönde de mesajı, isteği, daveti ve hediyeyi keser; arkadaşlığı siler.
// =====================================================================

export const FRIEND_LIMITS = {
  friendsMax: 200, requestsPerDay: 50, outgoingMax: 100, searchMin: 3, searchPage: 20, suggestMax: 20,
  giftsPerDay: 20, giftJeton: 10, giftThanksJeton: 2,
  dmMax: 500, dmKeep: 500, dmPage: 30, dmCooldownMs: 600, typingMs: 4000, reportsToMute: 3,
} as const;
/** mesaj tepkileri: sabit 6 emoji, mesaj başına kişi başı bir tepki */
export const DM_REACTIONS = ['❤️', '😂', '😮', '😢', '👍', '🔥'] as const;
export type DmReaction = (typeof DM_REACTIONS)[number];
/** Odi çıkartmaları: gönderenin Odi'si (renk + şapka) bu ifadeyle büyük çizilir */
export const DM_STICKERS: { id: string; emoji: string; label: string; mood: 'happy' | 'wow' }[] = [
  { id: 'selam', emoji: '👋', label: 'Selam!', mood: 'happy' },
  { id: 'kalp', emoji: '❤️', label: 'Seni seviyorum', mood: 'happy' },
  { id: 'kahkaha', emoji: '😂', label: 'Ahaha', mood: 'happy' },
  { id: 'vay', emoji: '😮', label: 'Vay be!', mood: 'wow' },
  { id: 'kupa', emoji: '🏆', label: 'Şampiyon', mood: 'happy' },
  { id: 'ates', emoji: '🔥', label: 'Yanıyorsun', mood: 'wow' },
  { id: 'uyku', emoji: '😴', label: 'Uykum geldi', mood: 'happy' },
  { id: 'tamam', emoji: '👍', label: 'Tamamdır', mood: 'happy' },
  { id: 'yaris', emoji: '🏁', label: 'Yarışalım!', mood: 'wow' },
  { id: 'nota', emoji: '🎵', label: 'La la la', mood: 'happy' },
];

/** iki oyuncu arasındaki durum (bakan kişiye göre) */
export type Relation = 'ben' | 'arkadas' | 'istek-giden' | 'istek-gelen' | 'engelledin' | 'yok';
export interface FriendRequest { id: string; from: PublicProfile; to: PublicProfile; at: number }
export interface SearchHit {
  profile: PublicProfile; relation: Relation;
  /** tam arkadaş kodu eşleşmesi ve karşı tarafta Arkadaşlar henüz açılmadı: bunu söyleyen dürüst not (YN-125) */
  note?: string;
}
/** Arkadaşlar ve mesajlar bu kadar bölüm (art arda) geçilince açılır; istemcide apps/web/src/ftue/features.ts 'friends' (at) ile aynı */
export const FRIENDS_OPEN_AFTER = 4;
export type SuggestReason = 'takim' | 'yaris' | 'lig' | 'ortak';
export interface FriendSuggestion { profile: PublicProfile; kind: SuggestReason; /** "Takım arkadaşın", "Seninle yarıştı" … */ reason: string }
export interface ProfileCard {
  profile: PublicProfile;
  relation: Relation;
  /** bekleyen istek (gelen ya da giden) */
  requestId: string | null;
  friendCount: number;
  mutualFriends: number;
  sameTeam: boolean;
  /** özel mesaj gönderilebilir mi (engel yok; alıcının "Kimler mesaj atabilir" seçimi izin veriyor; 1.2.0) */
  canMessage: boolean;
  /** gönderilemiyorsa kısa Türkçe neden (1.2.0; kartta düğme yerine yazılır) */
  dmReason?: string;
  /** bugün bu arkadaşa hediye gönderildi mi */
  giftedToday: boolean;
}

export type DmKind = 'text' | 'emoji' | 'sticker' | 'davet' | 'hazir';
export interface DmMessage {
  id: string;
  /** konuşma içi sıra (artan) */
  seq: number;
  from: string;
  to: string;
  /** silinmişse boş */
  text: string;
  kind: DmKind;
  at: number;
  /** davet kartı: { type: 'yaris' | 'ralli' | …, roomId, level? } */
  meta?: Record<string, string | number | boolean>;
  deleted?: boolean;
  /** oyuncu kimliği → tepki emojisi */
  reactions?: Record<string, string>;
}
export interface DmThread { other: PublicProfile; last: DmMessage | null; unread: number; at: number; friend: boolean; canMessage: boolean }

export interface OpMap {
  'friends.request': { req: { code?: string; name?: string; id?: string }; res: { status: 'istek' | 'arkadas'; request: FriendRequest | null; friend: PublicProfile } };
  'friends.respond': { req: { requestId: string; accept: boolean }; res: { friend: PublicProfile | null } };
  'friends.requests': { req: Record<string, never>; res: { incoming: FriendRequest[]; outgoing: FriendRequest[] } };
  'friends.cancel': { req: { requestId: string }; res: Record<string, never> };
  'friends.suggest': { req: Record<string, never>; res: { suggestions: FriendSuggestion[] } };
  'friends.gift': { req: { id: string }; res: { wallet: Wallet; thanks: number; left: number } };
  'players.search': { req: { query: string; page?: number }; res: { players: SearchHit[]; hasMore: boolean } };
  'players.block': { req: { id: string }; res: { blocked: string[] } };
  'players.unblock': { req: { id: string }; res: { blocked: string[] } };
  'players.blocked': { req: Record<string, never>; res: { players: PublicProfile[] } };
  'players.report': { req: { id: string; reason: 'isim' | 'taciz' | 'diger' | 'foto' }; res: Record<string, never> };
  'profile.card': { req: { id: string }; res: { card: ProfileCard } };
  'dm.threads': { req: Record<string, never>; res: { threads: DmThread[]; unread: number } };
  'dm.open': { req: { id: string; before?: number }; res: { other: PublicProfile; messages: DmMessage[]; hasMore: boolean; peerReadSeq: number; myReadSeq: number; canMessage: boolean; reason: string | null } };
  /** cid (isteğe bağlı, YN-085): istemcinin gönderim kimliği; aynı oyuncu aynı cid'i yeniden gönderirse (kopma, bekleyen mesaj kuyruğu) ileti bir kez yazılır, ilk ileti döner, hız sınırı sayılmaz */
  'dm.send': { req: { to: string; text: string; kind?: DmKind; meta?: Record<string, string | number | boolean>; cid?: string }; res: { msg: DmMessage } };
  'dm.read': { req: { id: string; upTo?: number }; res: { unread: number } };
  'dm.react': { req: { msgId: string; emoji: string }; res: { msg: DmMessage } };
  'dm.delete': { req: { msgId: string }; res: { msg: DmMessage } };
  'dm.report': { req: { msgId: string }; res: Record<string, never> };
}

export interface EvtMap {
  'friend.request': { request: FriendRequest; /** gönderen iptal etti / reddedildi */ removed?: boolean };
  'friend.accepted': { friend: PublicProfile };
  /** arkadaşlıktan çıkarıldın ya da engellendin: listeden düş */
  'friend.removed': { id: string };
  'friend.gift': { from: PublicProfile; amount: number };
  'dm.message': { msg: DmMessage; from: PublicProfile };
  'dm.read': { by: string; seq: number };
  'dm.typing': { from: string; until: number };
  'dm.reaction': { msg: DmMessage };
  'dm.unread': { total: number };
}

/** WireFire işlemleri (yanıtsız, hız sınırlı) */
export interface FireMap {
  'race.pos': { x: number; y: number; pct: number };
  'dm.typing': { to: string };
}
export type FireOp = keyof FireMap;

// =====================================================================
// İLETİŞİM (v3, docs/13-iletisim.md). Yalnızca EKLEME: OpMap/EvtMap aşağıda arayüz birleştirme ile genişler.
// Dürüstlük: akış kartları yalnızca gerçek olaylardan (sunucunun gördüğü) üretilir; sahte oyuncu, sahte mesaj, sahte sayaç yok.
// Ödüller sabit, önceden görünür ve bir kez verilir. Yeni oyuncu 10. bölüme kadar (ya da kendisi açana kadar) yalnız hazır söz yazar.
// =====================================================================

/** Takım Akışı ve sohbet tepkileri (arayüzde resimli ikon; emoji değil) */
export const CHAT_REACTIONS = ['alkis', 'kalp', 'ates', 'yildiz', 'guc'] as const;
export type ChatReaction = (typeof CHAT_REACTIONS)[number];
export const REACTION_LABEL: Record<ChatReaction, string> = { alkis: 'Alkış', kalp: 'Kalp', ates: 'Ateş', yildiz: 'Yıldız', guc: 'Güç' };

/** Hızlı Sohbet: hazır sözler (kimlikle gönderilir, metni sunucu yazar) */
export type PhraseCtx = 'genel' | 'tebrik' | 'yaris' | 'ipucu' | 'tesekkur';
/**
 * when: ipucu yalnız bu bölümlere uyar (mekanik, değiştirici ya da hedef kimliği: 'makine', 'sis', 'melody'…); "İpucu ver"
 * penceresi bölümün özelliklerine göre bunları öne alır, uymayanları göstermez. when'siz ipucu her bölüme (genel).
 */
export interface QuickPhrase { id: string; text: string; ctx: PhraseCtx[]; when?: string[] }
export const QUICK_PHRASES: QuickPhrase[] = [
  { id: 'selam', text: 'Selam!', ctx: ['genel', 'yaris'] },
  { id: 'nasilsin', text: 'Nasıl gidiyor?', ctx: ['genel'] },
  { id: 'birlikte', text: 'Birlikte oynayalım mı?', ctx: ['genel'] },
  { id: 'yardim-lazim', text: 'Yardım lazım mı?', ctx: ['genel'] },
  { id: 'hedef', text: 'Bu hafta hedefe yetişelim!', ctx: ['genel'] },
  { id: 'gorusuruz', text: 'Görüşürüz!', ctx: ['genel', 'yaris'] },
  { id: 'tebrik', text: 'Tebrikler!', ctx: ['tebrik', 'genel'] },
  { id: 'harika', text: 'Harikaydı!', ctx: ['tebrik', 'yaris'] },
  { id: 'devam', text: 'Böyle devam!', ctx: ['tebrik'] },
  { id: 'hosgeldin', text: 'Hoş geldin, aramıza katıldığına sevindik!', ctx: ['tebrik'] },
  { id: 'iyi-sans', text: 'İyi şanslar!', ctx: ['yaris'] },
  { id: 'hazirim', text: 'Hazırım!', ctx: ['yaris'] },
  { id: 'bir-daha', text: 'Bir daha yarışalım mı?', ctx: ['yaris'] },
  { id: 'iyi-yaris', text: 'İyi yarıştı!', ctx: ['yaris'] },
  { id: 'az-kaldi', text: 'Az kalmıştı!', ctx: ['yaris'] },
  { id: 'tesekkur', text: 'Teşekkürler!', ctx: ['tesekkur', 'genel'] },
  { id: 'rica', text: 'Rica ederim, ne demek!', ctx: ['tesekkur'] },
  { id: 'ipucu-erken', text: 'İpucu: boşluğa gelmeden hemen önce zıpla.', ctx: ['ipucu'] },
  { id: 'ipucu-bas', text: 'İpucu: uzun zıplamak için basılı tut.', ctx: ['ipucu'] },
  { id: 'ipucu-kaydir', text: 'İpucu: alçak engelin altından aşağı kaydır.', ctx: ['ipucu'] },
  { id: 'ipucu-duvar', text: 'İpucu: duvara değince dokun, karşıya sıçrarsın.', ctx: ['ipucu'] },
  { id: 'ipucu-kalkan', text: 'İpucu: zor yerde kalkanla başla, ilk darbe sayılmaz.', ctx: ['ipucu'] },
  { id: 'ipucu-yavas', text: 'İpucu: önce notaları değil, yolu öğren; yıldızlar sonra gelir.', ctx: ['ipucu'] },
  // bölüme göre (OT-buyuk-yazi-23, OT-sessiz-oyuncu-10): her biri oyunda görünen bir şeye dayanır, yalnız sese değil
  { id: 'ipucu-ritim', text: 'İpucu: acele etme, ritmi izle: platformların ışığına bak.', ctx: ['ipucu'], when: ['trambolin'] },
  { id: 'ipucu-zar', text: 'İpucu: zara değdiğin an dokun; havada basılı tut, süzülürsün.', ctx: ['ipucu'], when: ['trambolin'] },
  { id: 'ipucu-kanca', text: 'İpucu: kancanın yanında basılı tut, bırakınca fırlarsın.', ctx: ['ipucu'], when: ['makine'] },
  { id: 'ipucu-nefes', text: 'İpucu: kabarcığa değ ya da yüzeye çık, nefesin dolar.', ctx: ['ipucu'], when: ['yuzme'] },
  { id: 'ipucu-diyapazon', text: 'İpucu: kapıdan önce diyapazona değ, rengin kapıyla aynı olsun.', ctx: ['ipucu'], when: ['yuzme'] },
  { id: 'ipucu-darbe', text: 'İpucu: gürültü duvarına gelince koşu yönüne kaydır, atılıp kırarsın.', ctx: ['ipucu'], when: ['impuls'] },
  { id: 'ipucu-yercekimi', text: 'İpucu: mor bölgede dokun, yerçekimi döner.', ctx: ['ipucu'], when: ['ruya'] },
  { id: 'ipucu-canavar', text: 'İpucu: saldırıdan önce gölge ya da parlama çıkar, onu görünce kaç.', ctx: ['ipucu'], when: ['boss'] },
  { id: 'ipucu-sis', text: 'İpucu: siste engel Odi\'nin ışık halkasına girince zıpla.', ctx: ['ipucu'], when: ['sis', 'gece'] },
  { id: 'ipucu-yanki', text: 'İpucu: gecikmede dokunuşun geç işler, biraz erken bas.', ctx: ['ipucu'], when: ['yanki'] },
  { id: 'ipucu-melodi', text: 'İpucu: altın notaları soldan sağa, hiç atlamadan topla.', ctx: ['ipucu'], when: ['melody'] },
];
/** "İpucu ver" listesi: bölümün özelliklerine (mekanik, değiştiriciler, hedef) uyanlar önde, sonra genel ipuçları; fits: uyan var mı */
export function tipPhrasesFor(traits: readonly string[]): { list: QuickPhrase[]; fits: boolean } {
  const tips = QUICK_PHRASES.filter((p) => p.ctx.includes('ipucu'));
  const fit = tips.filter((p) => p.when?.some((w) => traits.includes(w)));
  return { list: [...fit, ...tips.filter((p) => !p.when)], fits: fit.length > 0 };
}
export const phraseById = (id: string) => QUICK_PHRASES.find((p) => p.id === id);

/** sabit kurallar (sunucu ve istemci aynı değeri gösterir) */
export const COMM_RULES = {
  /** ZORUNLU güvenli sohbet: bu kadar bölüm GEÇİLENE kadar yalnızca hazır sözler ve tepkiler (açma seçeneği yok); sonra kendiliğinden açılır.
   *  2.1.0: 8'den 6'ya indi (sahip kararı 15.12.2026). Takım, özel mesaj ve Dünya sohbetinde aynı eşik. */
  freeTextLevel: 6,
  feedMergeMs: 30 * 60_000, feedPerTeamHour: 20, threadMax: 50, threadPreview: 2, mentionsMax: 3,
  reactMinMs: 250, reactPerMin: 60,
  challengePerDay: 3, challengeMs: 48 * 3_600_000,
  helpAskerJeton: 15, helpHelperJeton: 20, helpFailsToAsk: 3,
  dqRevealHour: 20, dqCorrectJeton: 10,
  duoInvitesPerDay: 5,
  duoTiers: [
    { need: 300, reward: [{ kind: 'jeton' as const, amount: 120, ref: 'ikili' }, { kind: 'kristal' as const, amount: 10, ref: 'ikili' }] },
    { need: 800, reward: [{ kind: 'jeton' as const, amount: 200, ref: 'ikili' }, { kind: 'kristal' as const, amount: 20, ref: 'ikili' }] },
  ],
  /** usta: en yüksek açık bölüm ≥ 11 (10 bölüm geçmiş); çırak: en yüksek ≤ 9 */
  mentorMinHighest: 11, apprenticeMaxHighest: 9, mentorMaxApprentices: 3, mentorOffersPerDay: 5,
  mentorMilestones: [5, 10, 15, 20] as const,
  mentorReward: {
    apprentice: [{ kind: 'jeton' as const, amount: 40, ref: 'usta-cirak' }],
    mentor: [{ kind: 'jeton' as const, amount: 30, ref: 'usta-cirak' }, { kind: 'kristal' as const, amount: 5, ref: 'usta-cirak' }],
  },
  streakMilestones: [3, 7, 14, 30, 60, 100] as const,
} as const;

/** Takım Akışı kartı türü (ChatMessage.kind 'feed', meta.type) */
export type FeedType = 'bolum' | 'boss' | 'koklea' | 'bina' | 'uye' | 'seri' | 'yardim' | 'meydan'
  /** haftalık sıralama kapanışında ilk 3 (docs/15-siralama.md) */
  | 'sira'
  /** Takım Yarışı sonucu (docs/16-takim-rekabeti.md) */
  | 'tyaris'
  /** canlı yarış lobisine davet: oyuncu "Takımına duyur" dedi (meta roomId, level; YN-247) */
  | 'yaris';

export interface CommSettings {
  /** serbest yazı açık mı (freeTextLevel bölüm geçildi; öncesinde yalnızca hazır sözler ve tepkiler, açma seçeneği yok) */
  canFreeText: boolean;
  /** başarılarım Takım Akışı'nda görünsün */
  feedShare: boolean;
  /** serbest yazının açılması için geçilmesi gereken bölüm sayısı */
  freeTextLevel: number;
  /** 1.2.0: bana kimler özel mesaj atabilir (varsayılan herkes) */
  dmKimden?: DmKimden;
}
/** özel mesaj izni (1.2.0, Ayarlar): herkes, takımım ve arkadaşlarım, yalnız arkadaşlarım. Engel her durumda keser. */
export const DM_KIMDEN = ['herkes', 'takim', 'arkadas'] as const;
export type DmKimden = typeof DM_KIMDEN[number];
export const DM_KIMDEN_AD: Record<DmKimden, string> = { herkes: 'Herkes', takim: 'Takımım ve arkadaşlarım', arkadas: 'Yalnız arkadaşlarım' };
/** gerçek zamanlı iletişim bildirimi (bahsetme, teşekkür, usta/ikili davet, meydan okuma geçildi…) */
export interface CommNotice {
  id: string;
  kind: 'mention' | 'thanks' | 'mentor' | 'duo' | 'challenge' | 'dq';
  title: string; text: string;
  from?: PublicProfile;
  /** ilgili sohbet odası ve mesaj (yanıt için) */
  room?: string; msgId?: string;
  at: number;
}

// ---------- Günün Sorusu
export interface DailyQuestion {
  day: string; msgId: string; text: string; choices: string[];
  level: 'merakli' | 'odyoloji';
  revealAt: number; revealed: boolean;
  /** açıklanınca */ answer: number | null; explain: string | null;
  /** soruyu öneren oyuncunun takma adı (izinle; açıklanınca, varsa) */ oneren?: string | null;
  answered: number; myChoice: number | null;
  /** açıklanınca doğru bilenler */
  correct: { id: string; name: string }[] | null;
}
export interface DqBoardRow { id: string; name: string; color: number; correct: number; answered: number }
/** dünkü soru (açıklanmış): Bugün kartında doğru cevap ve kısa açıklama */
export interface DqPast { day: string; text: string; choices: string[]; answer: number; explain: string; myChoice: number | null }
/**
 * solo: takımsız oyuncu (karar 35): aynı gün herkese aynı soru, Bugün'de; cevap kaydedilir, akşam açıklanır. Ödül (reward 0),
 * takım puanı, lig ve sıralama yalnız takım cevaplarından; sohbet kartı yok (msgId boş).
 */
export interface DqState { question: DailyQuestion | null; week: DqBoardRow[]; study: boolean; reward: number; solo: boolean; yesterday: DqPast | null }

// ---------- İkili Görev
export interface DuoMember { id: string; name: string; color: number; hat: string; notes: number; online: boolean }
export interface DuoInvite { id: string; from: PublicProfile; to: PublicProfile; at: number }
export interface DuoState {
  week: string; endsAt: number;
  active: { id: string; members: DuoMember[]; progress: number; tiers: { need: number; reward: EventReward[]; reached: boolean }[] } | null;
  incoming: DuoInvite[]; outgoing: DuoInvite[];
  /** davet edilebilecek arkadaşlar (bu hafta görevi olmayan) */
  candidates: PublicProfile[];
  tiers: { need: number; reward: EventReward[] }[];
}

// ---------- Usta–Çırak
export interface MentorLink { id: string; mentor: PublicProfile; apprentice: PublicProfile; since: number; startHighest: number; next: number | null; reached: number[] }
export interface MentorOffer { id: string; mentor: PublicProfile; apprentice: PublicProfile; by: string; at: number }
export interface MentorState {
  canMentor: boolean; canBeApprentice: boolean;
  mentor: MentorLink | null; apprentices: MentorLink[];
  incoming: MentorOffer[]; outgoing: MentorOffer[];
  /** teklif edilebilecek arkadaş/takım arkadaşları */
  candidates: PublicProfile[];
  milestones: number[];
  rewards: { apprentice: EventReward[]; mentor: EventReward[] };
}

export interface OpMap {
  'chat.react': { req: { msgId: string; reaction: ChatReaction | '' }; res: { msg: ChatMessage } };
  'chat.thread': { req: { msgId: string }; res: { parent: ChatMessage; replies: ChatMessage[] } };
  'comm.state': { req: Record<string, never>; res: { settings: CommSettings } };
  'comm.settings': { req: { feedShare?: boolean; dmKimden?: DmKimden }; res: { settings: CommSettings } };
  /** takıma meydan oku: sunucu oyuncunun kayıtlı en iyi skorunu kullanır */
  'feed.challenge': { req: { level: number }; res: { msg: ChatMessage } };
  'help.tip': { req: { requestId: string; phrase?: string; text?: string }; res: { msg: ChatMessage } };
  'help.race': { req: { requestId: string }; res: { room: RaceRoom } };
  'dq.state': { req: Record<string, never>; res: DqState };
  'dq.answer': { req: { choice: number }; res: DqState };
  'team.study': { req: { on: boolean }; res: { study: boolean } };
  'duo.state': { req: Record<string, never>; res: { duo: DuoState } };
  'duo.invite': { req: { friendId: string }; res: { duo: DuoState } };
  'duo.respond': { req: { inviteId: string; accept: boolean }; res: { duo: DuoState } };
  'mentor.state': { req: Record<string, never>; res: { mentor: MentorState } };
  /** as: teklif edenin rolü ('usta' → karşı taraf çırak olur) */
  'mentor.offer': { req: { id: string; as: 'usta' | 'cirak' }; res: { mentor: MentorState } };
  'mentor.respond': { req: { offerId: string; accept: boolean }; res: { mentor: MentorState } };
  'mentor.end': { req: { linkId: string }; res: { mentor: MentorState } };
}

export interface EvtMap {
  /** mesaj güncellendi (tepki, akış kartı birleşmesi, yardım kartı sayaçları, soru açıklandı) */
  'chat.updated': { msg: ChatMessage };
  'comm.notice': { notice: CommNotice };
  'duo.updated': { duo: DuoState };
  'mentor.updated': { mentor: MentorState };
}

// =====================================================================
// SIRALAMA (v4, docs/15-siralama.md). Yalnızca EKLEME. Tüm puanlar sunucunun doğruladığı olaylardan hesaplanır (istemci sayı söylemez).
// Haftalık tablolar Pazartesi 00:00 (İstanbul) sıfırlanır; biten haftanın son sıralaması saklanır, ilk sıralara sabit ve önceden görünen ödül.
// =====================================================================

export type RankBoardId =
  /** oyuncu: güç (formül RANK_RULES.power), haftalık yıldız, haftalık nota, haftalık Günün Sorusu doğruları, haftalık yarış galibiyeti */
  | 'guc' | 'yildiz' | 'nota' | 'soru' | 'yaris'
  /** takım: güç, haftalık savaş puanı, bu haftaki baskın hasarı, haftalık Günün Sorusu doğruları */
  | 't-guc' | 't-savas' | 't-baskin' | 't-soru'
  /** takım ligi: bu sezonun lig puanı (docs/16-takim-rekabeti.md) */
  | 't-lig';
export type RankScope = 'herkes' | 'arkadas' | 'yakin';

export interface RankBoardDef { id: RankBoardId; team: boolean; weekly: boolean; name: string; unit: string; desc: string }
export const RANK_BOARDS: RankBoardDef[] = [
  { id: 'guc', team: false, weekly: false, name: 'Güç', unit: 'güç', desc: 'Yıldız, geçilen bölüm, kamp ve doğru cevaplardan hesaplanan toplam güç.' },
  { id: 'yildiz', team: false, weekly: true, name: 'Haftalık yıldız', unit: 'yıldız', desc: 'Bu hafta kazanılan YENİ yıldızlar (aynı bölümü tekrar oynamak yıldız saymaz).' },
  { id: 'nota', team: false, weekly: true, name: 'Haftalık nota', unit: 'nota', desc: 'Bu hafta bölümlerde toplanan notalar (günde en çok 2.000 sayılır).' },
  { id: 'soru', team: false, weekly: true, name: 'Günün Sorusu', unit: 'doğru', desc: 'Bu hafta açıklanan Günün Sorusu’nda doğru cevaplar (odyoloji tablosu).' },
  { id: 'yaris', team: false, weekly: true, name: 'Yarış galibiyeti', unit: 'galibiyet', desc: 'Bu hafta en az iki kişinin bitirdiği canlı yarışlarda birincilik (günde en çok 10).' },
  { id: 't-guc', team: true, weekly: false, name: 'Takım gücü', unit: 'güç', desc: 'Üyelerin güç toplamı + takım teknolojisi seviyeleri × 100.' },
  { id: 't-savas', team: true, weekly: true, name: 'Bölge Savaşı', unit: 'puan', desc: 'Bu haftaki Bölge Savaşı puanı.' },
  { id: 't-baskin', team: true, weekly: true, name: 'Baskın', unit: 'hasar', desc: 'Bu haftaki baskında Gürültü Canavarı’na verilen toplam hasar.' },
  { id: 't-soru', team: true, weekly: true, name: 'Bilgi', unit: 'doğru', desc: 'Üyelerin bu hafta Günün Sorusu’nda verdiği doğru cevaplar.' },
  { id: 't-lig', team: true, weekly: false, name: 'Takım Ligi', unit: 'lig puanı', desc: 'Bu sezon (2 hafta) kazanılan takım ligi puanı: Bölge Savaşı, Baskın, Bilgi, Düello ve Takım Yarışı.' },
];
export const rankBoardById = (id: string) => RANK_BOARDS.find((b) => b.id === id);

/** şeffaf kurallar (bilgi sayfasında aynen gösterilir) */
export const RANK_RULES = {
  /** oyuncu gücü = yıldız × 10 + geçilen bölüm × 20 + kamp binası seviyeleri toplamı × 15 + Günün Sorusu doğruları × 5 */
  power: { star: 10, level: 20, camp: 15, dq: 5 },
  teamTech: 100,
  top: 100, near: 5,
  notesPerDay: 2000, raceWinsPerDay: 10,
  /** haftalık ödül (ödül kutusu, bir kez): oyuncu tabloları ilk 10, takım tabloları ilk 3 (takımın her üyesine) */
  playerRewards: [
    { upTo: 1, reward: [{ kind: 'kristal' as const, amount: 50, ref: 'siralama' }] },
    { upTo: 2, reward: [{ kind: 'kristal' as const, amount: 30, ref: 'siralama' }] },
    { upTo: 3, reward: [{ kind: 'kristal' as const, amount: 20, ref: 'siralama' }] },
    { upTo: 10, reward: [{ kind: 'kristal' as const, amount: 10, ref: 'siralama' }] },
  ],
  teamRewards: [
    { upTo: 1, reward: [{ kind: 'kristal' as const, amount: 20, ref: 'siralama' }] },
    { upTo: 2, reward: [{ kind: 'kristal' as const, amount: 12, ref: 'siralama' }] },
    { upTo: 3, reward: [{ kind: 'kristal' as const, amount: 8, ref: 'siralama' }] },
  ],
} as const;

export interface RankRowView {
  rank: number; id: string; name: string; value: number;
  /** oyuncu: Odi rengi + şapka; takım: amblem */
  color?: number; hat?: string; emblem?: string; teamName?: string | null;
  /** gün başındaki sıraya göre değişim (+ yükseldi, − düştü; null: yeni ya da kayıt yok) */
  delta: number | null;
  me?: boolean;
  /** geçen haftanın rozeti: bu tabloda ilk 3'e girdiyse sırası */
  badge?: number;
  /** arkadaşlar kapsamında: genel sıralamadaki yeri (rank kapsam içi sıradır) */
  global?: number;
}
export interface RankBoardView {
  board: RankBoardId; scope: RankScope; rows: RankRowView[];
  /** benim satırım (tabloda görünmese de sabitlenir) */
  me: RankRowView | null;
  total: number; week: string; endsAt: number | null;
  /** geçen haftanın son sıralaması (ilk 3) — haftalık tablolarda */
  last: { week: string; rows: RankRowView[] } | null;
  updatedAt: number;
}

export interface OpMap {
  'rank.board': { req: { board: RankBoardId; scope: RankScope }; res: { view: RankBoardView } };
}


// =====================================================================
// TAKIM REKABETİ (v5, docs/16-takim-rekabeti.md): Canlı Takım Yarışı ve Takım Ligi. Yalnızca EKLEME.
// Sahte takım / rakip yok: eşleşecek takım yoksa açıkça söylenir. Zamanlama ve sonuçlar sunucuda.
// =====================================================================

export type TeamRaceSideId = 'a' | 'b';
export type TeamRaceSize = 3 | 5;
/** yarış odasındaki bir takım (oda görünümünde) */
export interface TeamRaceSide { teamId: string; name: string; emblem: string; /** yarışa katılan üye sayısı */ n: number; /** denge çarpanı (az kişili takımın ham puanı bununla çarpılır) */ mult: number }
export interface TeamRaceInfo { matchId: string; size: TeamRaceSize; a: TeamRaceSide; b: TeamRaceSide; friendly: boolean }

/** şeffaf kurallar (bilgi sayfasında aynen gösterilir) */
export const TEAM_RACE_RULES = {
  sizes: [3, 5] as const,
  /** en az bu kadar hazır üye (az kişiyle de yarışılır; denge çarpanı) */
  minPlayers: 2,
  /** genel bitiş sırasına göre puan: 1. 10, 2. 8, 3. 6, 4. 5, 5. 4, 6. 3, 7. 2, 8+ 1 */
  placePoints: [10, 8, 6, 5, 4, 3, 2, 1] as const,
  /** bitirenin her yıldızı */
  starPoints: 2,
  /** eşleşme: güç farkı en çok %25 (ya da 300); her 20 sn'de genişler, 60 sn sonra her takım */
  powerWindowPct: 25, powerWindowMin: 300, widenMs: 20_000,
  /** arama en çok 3 dk sürer */
  searchMaxMs: 180_000,
  /** dostluk daveti 10 dk geçerli */
  challengeMs: 600_000,
  /** bağlantısı kopan oyuncu bu kadar süre içinde dönmezse bitiremedi sayılır */
  graceMs: 20_000,
  /** yıldızların gelmesi için yarış bitiminden sonra en çok bu kadar beklenir */
  starWaitMs: 15_000,
  /** takım başına günde en çok arama / dostluk daveti */
  searchesPerDay: 40, challengesPerDay: 10,
  /** ödül (ödül kutusu): kazanan takımın katılımcılarına; berabere; kaybeden takımda bitirenlere. Oyuncu başına günde en çok 5 ödüllü yarış */
  rewards: { win: { jeton: 60, kristal: 3 }, draw: { jeton: 30, kristal: 0 }, lose: { jeton: 20, kristal: 0 } },
  rewardRacesPerDay: 5,
  /** takım ligi puanı (takım başına günde en çok 10 yarış sayılır) */
  league: { win: 20, draw: 8, lose: 4 }, leagueRacesPerDay: 10,
} as const;

export type TeamRaceLobbyStatus = 'toplaniyor' | 'ariyor' | 'eslesti';
export interface TeamRaceMember { id: string; name: string; color: number; hat: string; ready: boolean; online: boolean }
export interface TeamRaceChallenge { teamId: string; name: string; emblem: string; size: TeamRaceSize; until: number }
export interface TeamRaceLobby {
  teamId: string; size: TeamRaceSize; status: TeamRaceLobbyStatus; openedBy: string; members: TeamRaceMember[];
  /** arama başladıysa */
  searchingSince: number | null;
  /** eşleşti: yarış odası */
  raceId: string | null;
  /** gelen dostluk davetleri / bizim gönderdiğimiz */
  incoming: TeamRaceChallenge[]; outgoing: TeamRaceChallenge | null;
  /** dürüst durum notu (ör. "Şu an arayan başka takım yok") */
  note: string | null;
}
export interface TeamRaceRow { id: string; name: string; color: number; hat: string; side: TeamRaceSideId; place: number | null; timeSec: number | null; stars: number; points: number; left: boolean }
export interface TeamRaceSideResult extends TeamRaceSide { raw: number; score: number }
export interface TeamRaceResult {
  matchId: string; size: TeamRaceSize; level: number; friendly: boolean; a: TeamRaceSideResult; b: TeamRaceSideResult;
  winner: TeamRaceSideId | null; rows: TeamRaceRow[]; endedAt: number;
  /** bu sonuç takım ligine sayıldı mı (günlük sınır) */
  counted: boolean;
}
export interface TeamRaceState {
  lobby: TeamRaceLobby | null;
  /** takımımızın süren yarışı */
  live: RaceRoom | null;
  /** son sonuçlar (en yeni önce) */
  recent: TeamRaceResult[];
  /** şu an arayan diğer takım sayısı (dürüst bilgi) */
  searching: number;
  /** ben açabilir / arayabilir miyim (lider/yardımcı) */
  canLead: boolean;
}

// ---------- Takım Ligi (2 haftalık sezon, kademeli gruplar)
export type TeamLeagueTier = 'bronz' | 'gumus' | 'altin' | 'platin' | 'koklea';
export const TEAM_LEAGUE_TIERS: { id: TeamLeagueTier; name: string; color: number }[] = [
  { id: 'bronz', name: 'Bronz', color: 0xe0a06a }, { id: 'gumus', name: 'Gümüş', color: 0xc9cfe0 }, { id: 'altin', name: 'Altın', color: 0xffc93c },
  { id: 'platin', name: 'Platin', color: 0x8fe3ff }, { id: 'koklea', name: 'Koklea', color: 0xff8fd8 },
];
export const TEAM_LEAGUE_RULES = {
  seasonWeeks: 2, groupSize: 15,
  /** grupta en az 6 takım varsa ilk 3 yükselir, son 3 düşer; daha küçük grupta üçte biri (en az 1, puanı 0 olan yükselmez) */
  promote: 3, demote: 3,
  /** kaynaklar (sezon içinde, sunucu kayıtlarından): haftalık üst sınırlarla */
  sources: {
    war: { per: 100, capWeek: 60, label: 'Bölge Savaşı', desc: 'her 100 savaş puanı 1 (haftada en çok 60)' },
    raid: { per: 200, capWeek: 40, label: 'Baskın', desc: 'her 200 hasar 1 (haftada en çok 40)' },
    quiz: { per: 1, capWeek: 30, label: 'Bilgi', desc: 'Günün Sorusu’nda her doğru 1 (haftada en çok 30)' },
    duel: { win: 40, draw: 15, lose: 5, label: 'Düello', desc: 'kazanma 40, beraberlik 15, kayıp 5; rakipsiz biten düello sayılmaz' },
    race: { label: 'Takım Yarışı', desc: 'kazanma 20, beraberlik 8, kayıp 4 (günde en çok 10 yarış)' },
  },
  /**
   * ligde SAYILMAYAN takım etkinlikleri (sahip kararı 40, YN-098): lig puanı yazmazlar. Ralli ve Bayrak ayakları
   * Takım Düellosu puanına eklenir (events/rally.ts, relay.ts); lige yalnız düellonun sonucu (`sources.duel`) yazılır.
   */
  notCounted: ['Bayrak Yarışı', 'Ralli', 'Ses Avı'],
  /** sezon ödülü (üye başına, bir kez): kademe tabanı × (1. 3, 2. 2, 3. 1.5, diğer puanı olan 1) kristal; teamLeagueReward */
  rewardBase: { bronz: 5, gumus: 8, altin: 12, platin: 16, koklea: 20 },
  rewardMul: [3, 2, 1.5],
} as const;
/** lig kartı ve kural penceresi: hangi etkinlikler sayılır, hangileri sayılmaz (karar 40; OT-rekabetci-18, -22) */
export function teamLeagueScopeText(): { counted: string; notCounted: string } {
  const S = TEAM_LEAGUE_RULES.sources;
  return {
    counted: `Ligde sayılan: ${[S.war, S.raid, S.quiz, S.duel, S.race].map((x) => x.label).join(', ')}.`,
    notCounted: `Ligde sayılmayan: ${TEAM_LEAGUE_RULES.notCounted.join(', ')}. Bunlar lig puanı yazmaz; Ralli ve Bayrak ayakları yalnız Takım Düellosu puanına eklenir, lige düellonun sonucu sayılır.`,
  };
}
/** sezon sonu üye başına kristal: kademe tabanı × sıra çarpanı (1. ×3, 2. ×2, 3. ×1,5, diğer puanlı ×1); kesir en yakın tama (Math.round, ,5 yukarı). Puanı 0 olan takım ödül almaz. */
export function teamLeagueReward(tier: TeamLeagueTier, rank: number, points: number): number {
  if (points <= 0) return 0;
  return Math.round(TEAM_LEAGUE_RULES.rewardBase[tier] * (TEAM_LEAGUE_RULES.rewardMul[rank - 1] ?? 1));
}
export interface TeamLeagueRow { rank: number; teamId: string; name: string; emblem: string; points: number; me?: boolean }
/** haftalık sınırlı kaynakların hafta hafta lig puanı (sezonun haftaları sırayla); ham: o haftanın savaş puanı ve baskın hasarı */
export interface TeamLeagueWeek { war: number; raid: number; quiz: number; warRaw: number; raidRaw: number }
export interface TeamLeagueBreakdown { war: number; raid: number; quiz: number; duel: number; race: number; total: number;
  /** sezonun haftaları (yalnız `mine`; eski sunucu göndermez) ve bu haftanın sırası (0'dan) */
  weeks?: TeamLeagueWeek[]; curWeek?: number }
export interface TeamLeagueHistory { season: string; no: number; tier: TeamLeagueTier; rank: number; groupSize: number; outcome: 'yukseldi' | 'kaldi' | 'dustu'; points: number }
export interface TeamLeagueState {
  season: { key: string; no: number; startsAt: number; endsAt: number };
  tier: TeamLeagueTier; groupId: string; rows: TeamLeagueRow[]; mine: TeamLeagueBreakdown;
  promoteTop: number; demoteBottom: number; history: TeamLeagueHistory[];
  /** son sezonun rozeti (amblem çerçevesi) */
  badge: { tier: TeamLeagueTier; no: number; rank: number } | null;
}

export interface OpMap {
  'trace.state': { req: Record<string, never>; res: { state: TeamRaceState } };
  'trace.open': { req: { size: TeamRaceSize }; res: { lobby: TeamRaceLobby } };
  'trace.join': { req: Record<string, never>; res: { lobby: TeamRaceLobby } };
  'trace.leave': { req: Record<string, never>; res: { lobby: TeamRaceLobby | null } };
  'trace.ready': { req: { ready: boolean }; res: { lobby: TeamRaceLobby } };
  'trace.search': { req: { on: boolean }; res: { lobby: TeamRaceLobby } };
  'trace.close': { req: Record<string, never>; res: Record<string, never> };
  'trace.challenge': { req: { teamId: string }; res: { lobby: TeamRaceLobby } };
  'trace.accept': { req: { teamId: string }; res: { lobby: TeamRaceLobby } };
  'trace.decline': { req: { teamId: string }; res: { lobby: TeamRaceLobby | null } };
  'trace.rematch': { req: { matchId: string }; res: { lobby: TeamRaceLobby } };
  'trace.result': { req: { matchId: string }; res: { result: TeamRaceResult | null } };
  'trace.react': { req: { emoji: string }; res: Record<string, never> };
  'tlig.state': { req: Record<string, never>; res: { state: TeamLeagueState } };
}
export interface EvtMap {
  'trace.updated': { lobby: TeamRaceLobby | null };
  'trace.matched': { room: RaceRoom };
  'trace.result': { result: TeamRaceResult };
  'trace.reaction': { from: string; name: string; emoji: string; side: TeamRaceSideId };
  'trace.challenged': { challenge: TeamRaceChallenge };
}
/** yarış içi hızlı tepkiler (takım arkadaşlarına) */
export const TEAM_RACE_REACTIONS = ['🔥', '💪', '👏', '🏁', '😅'] as const;

// =====================================================================
// KOD GİR (v6, docs/10-sunucu.md "Kodlar"): sürpriz ödül kodları ve yönetici kodu. Yalnızca EKLEME. Tüm doğrulama sunucuda;
// yönetici kodunun kendisi istemcide ve depoda yoktur (sunucu yalnızca tuzlu özetini bilir).
// =====================================================================

/** kod biçimi: boşluklar atılır, Türkçe güvenli büyük harf (i/ı/İ → I), yalnızca A–Z, 0–9, Ç Ğ Ö Ş Ü ve tire; 3–32 karakter */
export function normalizeCode(raw: string): string {
  return raw.normalize('NFKC').replace(/\s+/g, '').replace(/[ıİi]/g, 'I').toUpperCase();
}
export const CODE_PATTERN = /^[A-Z0-9ÇĞÖŞÜ-]{3,32}$/;

/** bir kodun verdiği ödüller (hepsi isteğe bağlı) */
export interface PromoReward {
  jeton?: number; kristal?: number; kalkan?: number;
  /** kozmetik kimlikleri */
  kozmetik?: string[];
  hizlandirici?: { m5?: number; m60?: number; s8?: number };
  /** kalıcı rozet kimlikleri (ROZET_IDS; YN-041). Yalnız görünüş; hesap başına bir kez. */
  rozet?: string[];
}
export interface PromoCodeView {
  code: string; rewards: PromoReward; maxUses: number | null; uses: number;
  startsAt: number | null; endsAt: number | null; active: boolean; note: string; createdAt: number;
}
/** kullanım sonucu: ödül (ödül kutusuna + hızlandırıcılar cüzdana) ya da yönetici modu */
export type CodeRedeemResult =
  | { kind: 'odul'; code: string; title: string; rewards: PromoReward }
  | { kind: 'yonetici'; admin: AdminState }
  /** 1.2.0: yöneticinin verdiği geri alma kodu (GERI-XXXX-XXXX): bu cihaz o hesaba geçer (yeni oturum anahtarı + ilerleme) */
  | { kind: 'hesap'; token: string; name: string; ilerleme: KurtarmaIlerleme }
  /** dürüst hata (deneme sayılır ve kaydedilir; istek hatası değil) */
  | { kind: 'hata'; error: CodeError; message: string };
export type CodeError = 'gecersiz' | 'kullanildi' | 'suresi' | 'tukendi' | 'baslamadi' | 'cok';
export interface AdminState { isAdmin: boolean; on: boolean }
export const CODE_RULES = {
  /** oyuncu başına 10 dakikada en çok 5 yanlış deneme; aynı IP için 20 */
  wrongPerPlayer: 5, wrongPerIp: 20, windowMs: 600_000,
} as const;

export interface OpMap {
  'code.redeem': { req: { code: string }; res: { result: CodeRedeemResult } };
  'admin.state': { req: Record<string, never>; res: { admin: AdminState } };
  'admin.set': { req: { on: boolean }; res: { admin: AdminState } };
  /** yönetici paneli (yalnızca yönetici modu açıkken) */
  'code.list': { req: Record<string, never>; res: { codes: PromoCodeView[] } };
  'code.create': { req: { code: string; rewards: PromoReward; maxUses?: number | null; startsAt?: number | null; endsAt?: number | null; note?: string }; res: { code: PromoCodeView } };
  'code.close': { req: { code: string; active?: boolean }; res: { code: PromoCodeView } };
}

// =====================================================================
// KAMP BÜYÜMESİ (docs/14-kamp.md §8–12). Yalnızca EKLEME: Kamp Seviyesi + XP, yeni bölgeler ve binalar, süslemeler, kamp ziyareti.
// Eski istemciler (hello.campV yok) yeni binaları ve alanları almaz; yeni alanlar isteğe bağlıdır.
// =====================================================================

/** ziyarette bırakılabilen hazır tepkiler (serbest yazı yok) */
export type CheerKind = 'alkis' | 'guzel' | 'ilham' | 'sus';
export const CAMP_CHEERS: { id: CheerKind; text: string }[] = [
  { id: 'alkis', text: 'Alkış!' },
  { id: 'guzel', text: 'Kampın çok güzel!' },
  { id: 'ilham', text: 'İlham verdin!' },
  { id: 'sus', text: 'Süslemeler harika!' },
];
/** başka bir oyuncunun kampı (yalnız arkadaş ya da takım arkadaşı; salt okunur) */
export interface CampVisit {
  id: string; name: string; color: number; hat: string;
  relation: 'arkadas' | 'takim';
  xp: CampXpState;
  buildings: { id: BuildingId; level: number }[];
  decor: DecorPlaced[];
  /** en yüksek geçilen bölüm (anıtlar buna göre) */
  highest: number;
  /** bugüne dek aldığı alkış */
  cheers: number;
  /** bugün senin bıraktığın tepki (günde bir) */
  cheeredToday: CheerKind | null;
  team: { name: string; emblem: string } | null;
}
export interface OpMap {
  /** envanterdeki süsü ızgaraya yerleştir (hücre boş ve arazi açık olmalı; yer sınırı cap) */
  'camp.decor.place': { req: { id: string; gx: number; gy: number; flip?: boolean }; res: { camp: CampState } };
  /** yerleştirilmiş süsü taşı / çevir */
  'camp.decor.move': { req: { uid: number; gx: number; gy: number; flip?: boolean }; res: { camp: CampState } };
  /** süsü envantere geri kaldır */
  'camp.decor.store': { req: { uid: number }; res: { camp: CampState } };
  /** Kütüphane okuma köşesinde biriken Kamp XP'yi al (zamana bağlı; hemen ikinci çağrı 0) */
  'camp.lib.collect': { req: Record<string, never>; res: { camp: CampState; xp: number } };
  /** arkadaşın ya da takım arkadaşının kampını gez (salt okunur) */
  'camp.visit': { req: { playerId: string }; res: { visit: CampVisit } };
  /** ziyarette hazır tepki bırak (kişi başına günde bir); iki tarafa da küçük Kamp XP */
  'camp.cheer': { req: { playerId: string; kind: CheerKind }; res: { visit: CampVisit; xp: number } };
}
export interface EvtMap {
  /** biri kampına tepki bıraktı */
  'camp.cheered': { from: string; name: string; kind: CheerKind };
}

// =====================================================================
// TAKIM BAŞVURUSU (v7, docs/16-takim-rekabeti.md "Takım bulma ve başvuru"). Yalnızca EKLEME.
// Her takım listede ve Sıralama'da görünür. Katılım modu: 'acik' (doğrudan katıl) ya da 'basvuru' (lider ya da yardımcı onaylar).
// Davet kodu her iki modda da doğrudan katılım kısayoludur (kod yalnızca üyelere gösterilir).
// Eski alan eşlemesi: TeamSummary.open === true ↔ 'acik', false ↔ 'basvuru' (eski "yalnızca kodla" takımlar başvuruya geçti).
// =====================================================================

export type TeamJoinMode = 'acik' | 'basvuru';
export const joinModeOf = (t: { open: boolean }): TeamJoinMode => (t.open ? 'acik' : 'basvuru');
/** keşif filtresi: hepsi · doğrudan katıl · başvuruyla · bana uygun (bölüm şartı tutuyor, dolu değil) */
export type TeamListFilter = 'hepsi' | 'acik' | 'basvuru' | 'uygun';
/** bekliyor · kabul · red · iptal (başvuran geri çekti / takım silindi) · sure (7 gün doldu) · otomatik (başka takıma katıldı) */
export type TeamApplyStatus = 'bekliyor' | 'kabul' | 'red' | 'iptal' | 'sure' | 'otomatik';
export interface TeamApplyPreset { id: string; text: string }
/** hazır başvuru notları (serbest yazı COMM_RULES.freeTextLevel bölüm geçilince açılır) */
export const TEAM_APPLY_NOTES: TeamApplyPreset[] = [
  { id: 'merhaba', text: 'Merhaba! Takımınıza katılmak isterim.' },
  { id: 'hergun', text: 'Her gün oynuyorum.' },
  { id: 'savas', text: 'Bölge Savaşı ve Baskın’a katkı veririm.' },
  { id: 'yardim', text: 'Yardımlaşmayı severim; inşaatlara yardım ederim.' },
  { id: 'soru', text: 'Günün Sorusu’nu kaçırmam.' },
  { id: 'arkadas', text: 'Arkadaşlarım bu takımda.' },
];
/** hazır red gerekçeleri (serbest metin yok) */
export const TEAM_REJECT_REASONS: TeamApplyPreset[] = [
  { id: 'dolu', text: 'Takım şu an dolu.' },
  { id: 'aktif', text: 'Şimdilik daha sık oynayan oyuncular arıyoruz.' },
  { id: 'bolum', text: 'Biraz daha bölüm geçince yeniden başvur.' },
  { id: 'tanidik', text: 'Şimdilik yalnızca tanıdıklarımızı alıyoruz.' },
  { id: 'ara', text: 'Şu an yeni üye almıyoruz.' },
];
export const applyNoteText = (id: string) => TEAM_APPLY_NOTES.find((n) => n.id === id)?.text ?? '';
export const rejectReasonText = (id: string) => TEAM_REJECT_REASONS.find((n) => n.id === id)?.text ?? '';
export const TEAM_APPLY_RULES = {
  /** oyuncu başına aynı anda en çok bekleyen başvuru */
  maxPending: 3,
  /** red sonrası aynı takıma yeniden başvuru beklemesi */
  cooldownMs: 24 * 3_600_000,
  /** başvuru bu sürede karar verilmezse düşer */
  ttlMs: 7 * 24 * 3_600_000,
  /** geri çekilen başvurudan sonra aynı takıma yeniden başvuru beklemesi (bildirim yağmuru olmasın) */
  recancelMs: 10 * 60_000,
  /** oyuncu başına günde en çok başvuru (İstanbul günü) */
  perDay: 10,
  noteMax: 120,
  /** başvuruyu onaylayabilen/reddedebilen roller (tek yerden değişir): lider ve yardımcılar; aynı anda iki karar gelirse ilki geçerlidir */
  approvers: ['lider', 'yardimci'] as readonly TeamRole[],
  pageSize: 20, pageMax: 50,
} as const;
export const canApprove = (role: TeamRole | null | undefined) => !!role && (TEAM_APPLY_RULES.approvers as readonly string[]).includes(role);

export interface TeamApplication {
  id: string; teamId: string; teamName: string; teamEmblem: string;
  /** başvuran (lider görünümünde güncel profil) */
  player: PublicProfile;
  /** noteKind 'hazir': TEAM_APPLY_NOTES kimliği · 'serbest': süzülmüş metin · 'yok': not yok */
  note: string; noteKind: 'hazir' | 'serbest' | 'yok';
  status: TeamApplyStatus;
  /** red gerekçesi (TEAM_REJECT_REASONS kimliği) ya da '' */
  reason: string;
  at: number; expiresAt: number; decidedAt: number | null;
  /** karara bağlayan (lider ya da yardımcı); başvurana ve takıma gösterilir */
  decidedBy?: { id: string; name: string } | null;
  /** karar başvurana gösterildi mi (rozet) */
  seen: boolean;
}
/** keşif listesinde bakan oyuncuya göre düğme: Katıl · Başvur · Başvuru gönderildi · Dolu · N. bölümden sonra · yeniden başvuru beklemesi ·
 *  bekleyen başvuru sınırı · bu takımın üyesisin · zaten bir takımdasın */
export type TeamJoinState = 'katil' | 'basvur' | 'gonderildi' | 'dolu' | 'seviye' | 'bekle' | 'sinir' | 'uye' | 'takimda';
export interface TeamBrowseRow extends TeamSummary {
  joinMode?: TeamJoinMode;
  /** Sıralama "Takım gücü" tablosundaki yeri (puanı yoksa null) ve değeri */
  rank?: number | null; rankPower?: number;
  leagueTier?: TeamLeagueTier;
  state?: TeamJoinState;
  /** state 'bekle': yeniden başvurulabilecek an */
  until?: number;
  /** state 'gonderildi': bekleyen başvurunun kimliği */
  applicationId?: string;
}
export interface TeamProfile extends TeamBrowseRow {
  /** üyeler (rol, bu haftaki savaş puanı) */
  roster: TeamMember[];
  weekPoints: number; createdAt: number;
}

export interface OpMap {
  /** salt okunur takım profili (keşif listesi ve Sıralama'dan) */
  'team.profile': { req: { teamId: string }; res: { team: TeamProfile } };
  /** başvuru: noteId hazır not, note serbest yazı (yalnızca serbest yazı açıksa) */
  'team.apply': { req: { teamId: string; noteId?: string; note?: string }; res: { application: TeamApplication } };
  'team.apply.cancel': { req: { applicationId: string }; res: { application: TeamApplication } };
  /** kendi başvurularım (bekleyen + son 7 günün kararları); seen: kararları görüldü say */
  'team.apply.mine': { req: { seen?: boolean }; res: { applications: TeamApplication[] } };
  /** takımın bekleyen başvuruları (yalnızca onaylayabilenler: TEAM_APPLY_RULES.approvers) */
  'team.applications': { req: Record<string, never>; res: { applications: TeamApplication[] } };
  'team.apply.decide': { req: { applicationId: string; accept: boolean; reason?: string }; res: { application: TeamApplication; applications: TeamApplication[]; team: TeamDetail } };
  /** takım ayarları (lider): katılım modu, en az bölüm */
  'team.settings': { req: { joinMode?: TeamJoinMode; minLevel?: number }; res: { team: TeamDetail } };
}
export interface EvtMap {
  /** onaylayana: takımın bekleyen başvuruları değişti */
  'team.applications': { teamId: string; applications: TeamApplication[] };
  /** başvurana: başvurusu karara bağlandı / düştü / otomatik iptal */
  'team.apply.updated': { application: TeamApplication };
}

// =====================================================================
// KAMP GÖREVLERİ VE KAMP ETKİNLİKLERİ (v7, docs/17-kamp-gorevleri.md). Yalnızca EKLEME.
// Hasta Vakaları (Odyoloji Kliniği), Kampın Hikâyesi (Tüy Dede), günlük/haftalık kamp görevleri, başarılar, Ton Avı,
// Timpanogram Eşleştir, Konsültasyon. İlerleme ve ödül tamamen sunucuda; her ödül bir kez alınır (ref ile).
// Dürüstlük: sahte aciliyet yok (vakalar takvimle gelir ve bekler), ödüller önceden görünür, oyun ödülleri günlük sınırlı.
// =====================================================================

/** kamp görevi ödülü (hepsi isteğe bağlı) */
export interface KampOdul {
  jeton?: number; kristal?: number;
  /** 2.0 malzemeleri */
  sesTasi?: number; isikOzu?: number;
  /** Kamp XP (kamp büyümesi sistemi) */
  kampXp?: number;
  m5?: number; m60?: number;
  /** dekor kimliği (kamp büyümesi sistemi kataloğu) */
  dekor?: string;
  /** Tedavi Odası malzemesi (çantaya) */
  malzeme?: string; malzemeN?: number;
}
/** bir görev/adım satırı */
export interface KgGorev {
  /** ödül anahtarı (alınabilir satırlarda; adımlarda boş) */
  ref: string;
  id: string; text: string; art: string; need: number; progress: number; done: boolean; claimed: boolean;
  reward: KampOdul | null;
  /** kilitliyse dürüst neden ("Odyometri Odası’nı kur", "Bölüm 7’de açılır") */
  locked: string | null;
  /**
   * hikâye adımının takımsız eşdeğeri ("ya da"; bölüm açıldıktan sonra yapılanı sayar). Varsa adımın done'ı ikisinden biri;
   * progress/need/locked ana adımındır.
   */
  ya?: KgGorevYa;
}
export interface KgGorevYa { id: string; text: string; art: string; need: number; progress: number; done: boolean; locked: string | null }
export interface KgBolum { no: number; title: string; intro: string; outro: string; steps: KgGorev[]; reward: KampOdul; done: boolean; claimed: boolean; ref: string }
export interface KgBasamak { need: number; reward: KampOdul; reached: boolean; claimed: boolean; ref: string }
export interface KgHafta { id: string; text: string; art: string; progress: number; tiers: KgBasamak[] }
export interface KgBasari { id: string; title: string; text: string; art: string; progress: number; tiers: KgBasamak[]; locked: string | null }
/**
 * Kamp oyununun bugünkü durumu. rewarded/cap: oyunun kendi ödüllü turları. Ortak hak (karar 44): Ton Avı yalnız sesle oynandığı için
 * Timpanogram Eşleştir kendi turları bitince Ton Avı'nın kalan ödüllü turlarını kullanabilir; toplam değişmez.
 * ortak: (yalnız timpano) burada ayrıca sayılabilecek Ton Avı turu · paylasilan: (yalnız ton) bugün Timpanogram Eşleştir'de kullanılan Ton Avı turu.
 */
export interface KgOyunGun { oyun: 'ton' | 'timpano'; played: number; rewarded: number; cap: number; open: boolean; locked: string | null; ortak: number; paylasilan: number }
export interface KgTakim { need: number; progress: number; reward: KampOdul; reached: boolean; claimed: boolean; contributed: boolean; ref: string }
export interface KgState {
  day: string; dayEndsAt: number; week: string; weekEndsAt: number;
  /** özellik açık mı (sunucu: geçilen bölüm sayısı; yönetici modunda hepsi) */
  open: { gorev: boolean; oyun: boolean; vaka: boolean };
  story: { chapter: KgBolum | null; next: { no: number; title: string } | null; claimed: number; total: number };
  daily: { tasks: KgGorev[]; rerollLeft: number };
  weekly: KgHafta | null;
  achievements: KgBasari[];
  oyun: KgOyunGun[];
  takim: KgTakim | null;
  vaka: { open: boolean; waiting: number; locked: string | null };
  /** alınmayı bekleyen ödül sayısı (Görevler düğmesindeki rozet) */
  claimable: number;
  /** kamp büyümesi sistemi (Kamp XP, dekor) bağlı mı; değilse bu ödüller bekleyen ödül olarak saklanır */
  growth: boolean;
  /** bekleyen (henüz uygulanamamış) Kamp XP ve dekorlar */
  pending: { kampXp: number; dekor: string[] };
}

/** Vaka Defteri kaydı */
export interface VakaKayit { id: string; stars: number; plays: number; solvedAt: number | null; tests: number }
export interface VakaKonsult { msgId: string; caseId: string; votes: number[]; n: number; done: boolean }
export interface VakaState {
  open: boolean; locked: string | null;
  /** açık en yüksek kademe (Odyoloji Kliniği seviyesine göre) */
  tier: number; klinikSv: number;
  /** bekleme salonundaki hastalar (vaka kimlikleri, geliş sırasıyla) */
  waiting: string[];
  /** bugün gelen yeni hasta sayısı ve bir sonraki gelişin zamanı (yarın 00:00 İstanbul; salon doluysa null) */
  arrivedToday: number; nextArrivalAt: number | null;
  book: VakaKayit[];
  total: number;
  /** benim açık konsültasyonlarım (vaka başına) */
  konsult: VakaKonsult[];
  konsultLeft: number;
}
export interface VakaCevap { caseId: string; /** istemci deneme kimliği (aynı deneme iki kez sayılmaz) */ attempt: string; tests: string[]; dx: string; mg: string }
export interface VakaSonuc {
  caseId: string; stars: number; best: number; dxOk: boolean; mgOk: boolean; efficient: boolean;
  /** ilk kez çözüldü mü */ first: boolean; newStars: number; reward: KampOdul;
  correctDx: string; correctMg: string;
}
export interface KampOyunTur { id: string; oyun: 'ton' | 'timpano'; seed: number; duzey: 'genel' | 'odyoloji'; rewarded: boolean; left: number;
  /** Timpanogram Eşleştir: bu turun soru kimlikleri (oyuncunun destesinden; havuzun çoğu görülmeden tekrar gelmez) */
  items?: string[] }

export interface OpMap {
  'kg.state': { req: Record<string, never>; res: { state: KgState } };
  'kg.claim': { req: { ref: string }; res: { state: KgState; reward: KampOdul; wallet: Wallet } };
  'kg.reroll': { req: { id: string }; res: { state: KgState } };
  'vaka.state': { req: Record<string, never>; res: { vaka: VakaState } };
  'vaka.answer': { req: VakaCevap; res: { vaka: VakaState; result: VakaSonuc; wallet: Wallet } };
  'vaka.konsult': { req: { caseId: string }; res: { vaka: VakaState } };
  'vaka.oy': { req: { msgId: string; choice: number }; res: { reward: KampOdul; wallet: Wallet } };
  'koyun.start': { req: { oyun: 'ton' | 'timpano'; duzey: 'genel' | 'odyoloji' }; res: { round: KampOyunTur } };
  'koyun.finish': { req: { id: string; answers: number[] }; res: { score: number; total: number; reward: KampOdul; state: KgState; wallet: Wallet } };
}
export interface EvtMap {
  'kg.updated': { state: KgState };
  'vaka.updated': { vaka: VakaState };
}

// ------------------------------------------------------------------ hesabı silme (KVKK/GDPR silme hakkı; Ayarlar › Her şeyi sıfırla)
/** Silinen hesabın herkese görünen adı (takım akışı, eski sıralama kayıtları gibi yerlerde) */
export const DELETED_PLAYER_NAME = 'Silinmiş Oyuncu';
export interface OpMap {
  /** sunucudaki hesabı kalıcı olarak siler: takımdan çıkar, arkadaşlıklar/istekler/engeller/özel mesajlar/sohbet mesajları silinir,
   *  ad anonimleşir, oturum anahtarı geçersizleşir, rekabet tablolarından çıkar. Geri alınamaz. */
  'account.delete': { req: Record<string, never>; res: { deleted: true } };
}

/**
 * Yerel meta ödüllerinin (`wallet.local`: günlük görev, takvim, sandık, hazine, Şanslı Nota, başarım) İstanbul günü başına jeton
 * üst sınırı. Sunucu uygular (apps/server/src/wallet.ts); istemci yalnız bildirimde gösterir. Sınırı aşan jeton kaybolmaz: "bekleyen
 * ödül" olarak sonraki günlere devreder, her gün yine en çok bu kadarı hesaba geçer (sahip kararı 54, YN-270). Gerekçe: ölçülen en yoğun dürüst gün
 * 1.270 jeton (günde 6 oturum, 1. gün: ilk başarım ve hazine patlaması; docs/yonetim/ekonomi-olcum.md, Ö1) + Şanslı Nota ve
 * oturum uzunluğu sapması için pay. Eski sınır 600, 3 ve 6 oturumlu dürüst oyuncunun ilk 3 gününde 616 / 963 jetonunu kesiyordu.
 */
export const LOCAL_JETON_DAILY_MAX = 1500;
/**
 * Bekleyen ödülün (karar 54, `players.carry_jeton`) üst sınırı: iki günlük tavan. Sınır olmadan sahte istemci bekleyene sınırsız
 * yazdırıp her gün tam tavanı hesaba geçirebilirdi. Bekleyen bu kadarken günlük sınırı aşan jeton bekleyene eklenmez (eklenmedi
 * sayılır, ekran açıkça yazar). Dürüst oyuncu buna çarpmaz: ölçülen en yoğun gün 1.270 jeton (ekonomi-olcum Ö1), yani bir günde
 * günlük sınırın üstüne 3.000 jeton daha istemek gerekir.
 */
export const LOCAL_JETON_CARRY_MAX = 2 * LOCAL_JETON_DAILY_MAX;

// =====================================================================
// KURUCU YOLCULAR (YN-041; docs/10-sunucu.md "Rozetler"). Yalnızca EKLEME. Kalıcı rozetler ve unvanlar yalnız görünüştür:
// güç, ekonomi ya da sıralama etkisi yok. Kişisel veri yok (yalnız takma ad). Listede görünmek oyuncunun seçimi (varsayılan kapalı).
// =====================================================================

/** kurucu: kapalı beta kurucusu (rozet + profil çerçevesi); hata-avcisi: görünüş unvanı */
export const ROZET_IDS = ['kurucu', 'hata-avcisi'] as const;
export type RozetId = typeof ROZET_IDS[number];
export const ROZETLER: Record<RozetId, { ad: string; tur: 'rozet' | 'unvan'; aciklama: string }> = {
  'kurucu': { ad: 'Kurucu Yolcu', tur: 'rozet', aciklama: "ODİ'yi kapalı betada birlikte kuranlardan." },
  'hata-avcisi': { ad: 'Hata Avcısı', tur: 'unvan', aciklama: 'Oyundaki bir hatayı bulup bildirdi.' },
};
/** profil çerçeveleri (rozetle açılır) */
export const CERCEVE_IDS = ['kurucu'] as const;
export type CerceveId = typeof CERCEVE_IDS[number];
/** kod önekleri (sunucu üretir: ÖNEK-XXXX-XXXX, tek kullanımlık) */
export const ROZET_KOD_ONEKI: Partial<Record<RozetId, string>> = { 'kurucu': 'KURUCU', 'hata-avcisi': 'AVCI' };

export interface OpMap {
  /** "Kurucular" ekranı: listede görünmeyi seçen kurucuların takma adları, kod kullanım sırasıyla; gizli = listede olmayan kurucu sayısı */
  'kurucu.liste': { req: Record<string, never>; res: { names: string[]; gizli: number; /** 1.2.0: yöneticinin düzenlediği liste (sırasıyla); varsa ekran bunu gösterir */ kisiler?: KurucuKisi[] } };
}

// =====================================================================
// PROFİL FOTOĞRAFI (1.1.0): isteğe bağlı, herkese görünür; HTTP ile yüklenir (POST /foto, oturum anahtarıyla), herkese açık
// GET /foto/<oyuncu>.jpg?v=<sürüm>. Şikâyet edilebilir; birkaç farklı kişi şikâyet ederse gizlenir. Hesap silinince silinir.
// =====================================================================
export const PHOTO_RULES = {
  /** sunucunun kabul ettiği en büyük JPEG (bayt) */
  maxBytes: 80 * 1024,
  /** istemcinin ürettiği kare boyu (px) */
  size: 256,
  /** oyuncu başına saatte en çok yükleme */
  perHour: 6,
  /** fotoğraf Dolap'la birlikte açılır: bu kadar bölüm geçilmiş olmalı */
  minCleared: 6,
  /** bu kadar farklı kişi şikâyet edince fotoğraf herkesten gizlenir (yönetici geri açabilir ya da siler) */
  reportsToHide: 3,
} as const;
/** sunucu adresinden (ws/wss/http/https) fotoğraf adresi; sürüm yoksa boş */
export function photoUrl(serverUrl: string, id: string, v: number | undefined): string {
  if (!v) return '';
  const m = /^(ws|wss|http|https):\/\/([^/?#\s]+)/i.exec(serverUrl.trim());
  if (!m) return '';
  return `${/^(wss|https)$/i.test(m[1]!) ? 'https' : 'http'}://${m[2]}/foto/${encodeURIComponent(id)}.jpg?v=${v}`;
}

export interface OpMap {
  /** görünen oyuncuların fotoğraf sürümleri (en çok 100 kimlik); fotoğrafı olmayan kimlik yanıtta yok */
  'photo.of': { req: { ids: string[] }; res: { photos: Record<string, number> } };
  /** kendi fotoğrafını kaldır */
  'photo.remove': { req: Record<string, never>; res: { me: MyProfile } };
}
export interface EvtMap {
  /** bir oyuncunun fotoğrafı değişti (v = 0: kaldırıldı); çevrimiçi herkese */
  'photo.changed': { id: string; v: number };
}

// =====================================================================
// YÖNETİCİ EKRANI (1.1.0): yalnız yönetici olarak işaretli hesap (player_flags.admin) kullanır. Oyunculara görünmez.
// =====================================================================
export interface AdminPlayerRow {
  id: string; name: string; color: number; friendCode: string; highest: number; stars: number; level: number;
  jeton: number; kristal: number; kalkan: number; teamName: string | null;
  createdAt: number; lastSeen: number; online: boolean; mutedUntil: number;
  photo?: number; admin?: boolean;
}
export interface AdminReport {
  /** şikâyet edilen */
  targetId: string; targetName: string; targetCode: string;
  reporterName: string; reason: string; at: number;
  kind: 'oyuncu' | 'dm' | 'sohbet' | 'foto';
  msgId: string;
  /** iletinin metni (bulunursa) */
  text?: string;
}
export interface AdminPlayerDetail extends AdminPlayerRow {
  xp: number; hat: string; league: LeagueTier; teamRole: TeamRole | null;
  hizlandirici: { m5: number; m60: number; s8: number };
  cosmetics: number; cards: number;
  /** geçilen bölüm sayısı, 3 yıldızlı bölüm sayısı, son 10 bölümün yıldızı */
  levels: { cleared: number; threeStars: number; recent: { level: number; stars: number; score: number }[] };
  badges: string[];
  adminOn: boolean;
  friends: number; dmCount: number; chatCount: number; purchases: number;
  reportsAgainst: AdminReport[]; reportsBy: number;
  photoHidden?: boolean;
  /** 1.2.0: kabul edilmiş kilit açılımları ve ödül kutusunda bekleyen kilit hediyesi sayısı */
  acik?: PlayerUnlocks; acikBekleyen?: number;
  /** 1.2.0: kurtarma e-postası (yalnız yönetici ekranında; destek için) */
  kurtarmaEposta?: string;
}
export interface AdminMessage {
  id: string; kind: 'dm' | 'sohbet' | 'takim'; at: number; text: string;
  fromId: string; fromName: string;
  /** özel mesajda alıcı */
  toId?: string; toName?: string;
  /** sohbette oda (genel, takim:… → takım adı) */
  room?: string;
  hidden?: boolean; deleted?: boolean;
}
export interface AdminPhoto { id: string; name: string; friendCode: string; v: number; at: number; bytes: number; hidden: boolean; reports: number }
export interface AdminGift { jeton?: number; kristal?: number; kalkan?: number; note?: string }
export const ADMIN_PAGE = 30;

export interface OpMap {
  'admin.players': { req: { query?: string; offset?: number }; res: { players: AdminPlayerRow[]; total: number; hasMore: boolean } };
  'admin.player': { req: { id: string }; res: { player: AdminPlayerDetail } };
  /** id verilirse o oyuncunun (özel mesaj: iki yön; sohbet: yazdıkları), yoksa herkesin son iletileri; yeniden eskiye, before = at */
  'admin.messages': { req: { id?: string; kind?: 'hepsi' | 'dm' | 'sohbet'; before?: number }; res: { messages: AdminMessage[]; hasMore: boolean } };
  'admin.reports': { req: { before?: number }; res: { reports: AdminReport[]; hasMore: boolean } };
  'admin.photos': { req: { filter?: 'yeni' | 'sikayet'; before?: number }; res: { photos: AdminPhoto[]; hasMore: boolean } };
  'admin.photo.delete': { req: { id: string }; res: Record<string, never> };
  'admin.photo.show': { req: { id: string }; res: Record<string, never> };
  /** fotoğrafın kendisi (gizlenmiş olanı da; data:image/jpeg;base64,…) */
  'admin.photo.data': { req: { id: string }; res: { data: string } };
  /** sohbet ve özel mesajı gün sayısı kadar kapat (0: aç) */
  'admin.mute': { req: { id: string; days: number }; res: { mutedUntil: number } };
  /** tek oyuncuya (arkadaş koduyla) ya da herkese ödül kutusuna hediye */
  'admin.gift': { req: { code?: string; all?: boolean } & AdminGift; res: { count: number } };
}

// =====================================================================
// 1.2.0: KİLİT HEDİYESİ ve KURUCULAR LİSTESİ (yönetici)
// - Kilit hediyesi: yönetici bir oyuncuya bölüm sınırı (ilk N bölüm açık) ve/veya yer açılımları gönderir. Ödül kutusuna "kilit"
//   türünde tek kart düşer; oyuncu "Al" deyince açılır (player_unlocks). Gerçek ilerleme, yıldız ve sıralama değişmez.
// - "Her şey açık" modu (admin_on) ve kilit hediyesi aynı kapılardan geçer (sunucu kilit.ts, istemci ftue/features.ts).
// - Kurucular: yönetici listeyi kendisi düzenler: kim, hangi adla, hangi unvanla, hangi sırayla (kurucu-liste.ts).
// =====================================================================
/** hediye edilebilen kilitler: istemcinin yerleri (ftue/features.ts FeatureId, Profil hariç) + hepsi. Profil fotoğrafı Dolap'la (shop) açılır. */
export const KILIT_OZELLIKLER = ['today', 'album', 'camp', 'skills', 'friends', 'glossary', 'team', 'league', 'siralama', 'tlig', 'tyaris', 'shop', 'events', 'race',
  'yazi', 'akis', 'soru', 'ikili', 'usta', 'gorev', 'kampoyun', 'vaka', 'hepsi'] as const;
export type KilitOzellik = typeof KILIT_OZELLIKLER[number];
/** kartta ve yönetici ekranında kısa adlar */
export const KILIT_ADI: Record<KilitOzellik, string> = {
  today: 'Bugün', album: 'Başarımlar ve Kulak Kartları', camp: 'Kamp', skills: 'Yetenekler', friends: 'Arkadaşlar ve özel mesaj', glossary: 'Kulak Sözlüğü',
  team: 'Takım', league: 'Lig', siralama: 'Sıralama', tlig: 'Takım Ligi', tyaris: 'Canlı Takım Yarışı', shop: 'Mağaza, Dolap ve Ödül kutusu', events: 'Etkinlikler',
  race: 'Canlı yarış', yazi: 'Serbest yazı', akis: 'Takım Akışı', soru: 'Günün Sorusu', ikili: 'İkili Görev', usta: 'Usta-Çırak', gorev: 'Kamp Görevleri',
  kampoyun: 'Kamp oyunları', vaka: 'Hasta Vakaları', hepsi: 'Her yer',
};
/** oyuncunun kabul ettiği açılımlar: ilk `levels` bölüm oynanabilir (0: yok), `features` açık yerler */
export interface PlayerUnlocks { levels: number; features: KilitOzellik[] }
export const isKilitOzellik = (x: string): x is KilitOzellik => (KILIT_OZELLIKLER as readonly string[]).includes(x);
/** kilit hediyesi kartının ref alanı: virgülle yerler ("friends,yazi") */
export const kilitRef = (f: readonly KilitOzellik[]) => [...new Set(f)].join(',');
export const kilitRefOku = (ref: string): KilitOzellik[] => [...new Set(ref.split(',').filter(isKilitOzellik))];
/** kilit hediyesinin en yüksek bölüm sınırı (yolculuk 40 bölüm) */
export const KILIT_SON_BOLUM = 40;
/** "ilk 12 bölüm açık, Arkadaşlar ve özel mesaj, Serbest yazı" */
export function kilitOzeti(levels: number, features: readonly KilitOzellik[]): string {
  const p: string[] = [];
  if (levels > 0) p.push(`ilk ${levels} bölüm açık`);
  if (features.includes('hepsi')) p.push('her yer açık');
  else for (const f of features) p.push(KILIT_ADI[f]);
  return p.join(', ');
}
/** ödül kutusundaki kartın başlığı (sunucu yazar) */
export const kilitHediyeMetni = (levels: number, features: readonly KilitOzellik[], note?: string) =>
  `Kilit hediyesi: ${kilitOzeti(levels, features)}${note ? ` (${note})` : ''}`;

/** Kurucular ekranındaki bir kişi (yöneticinin düzenlediği liste) */
export interface KurucuKisi { id: string; ad: string; unvan?: string; color: number; photo?: number }
/** yönetici ekranında Kurucular satırı */
export interface AdminKurucu {
  id: string; name: string; friendCode: string; color: number; photo?: number;
  sira: number; gorunenAd: string; unvan: string; fotoGizli: boolean;
  /** Kurucu Yolcu rozeti var mı; varsa ve oyuncu "Adım listede görünsün"ü kapattıysa listede görünmez */
  rozet: boolean; kendisiGizledi?: boolean;
}

export interface OpMap {
  /** kilit hediyesi (arkadaş koduyla tek oyuncuya); ödül kutusuna "kilit" kartı düşer, oyuncu "Al" deyince açılır */
  'admin.unlock.gift': { req: { code: string; levels?: number; features?: KilitOzellik[]; note?: string }; res: { item: InboxItem } };
  /** oyuncunun hediye açılımlarını ve bekleyen kilit hediyelerini kaldır (gerçek ilerleme kalır) */
  'admin.unlock.clear': { req: { id: string }; res: Record<string, never> };
  /** düzenlenmiş Kurucular listesi (sırayla; sayfalı). kuratorlu: yönetici listeyi düzenlemeye başladı */
  'admin.kurucu.list': { req: { offset?: number }; res: { items: AdminKurucu[]; total: number; hasMore: boolean; kuratorlu: boolean } };
  /** ekle (code) ya da düzenle (id): görünen ad (boş: takma adı), unvan satırı, fotoğraf gizli mi */
  'admin.kurucu.set': { req: { code?: string; id?: string; gorunenAd?: string; unvan?: string; fotoGizli?: boolean }; res: { item: AdminKurucu } };
  'admin.kurucu.remove': { req: { id: string }; res: Record<string, never> };
  /** sıraya taşı (1 = en üst) */
  'admin.kurucu.move': { req: { id: string; sira: number }; res: Record<string, never> };
}

// =====================================================================
// 1.2.0: HESAP KURTARMA. Hesaplar anonimdir (cihazdaki oturum anahtarı). Oyuncu isterse bir kurtarma e-postası ekler (doğrulanmaz,
// kimseye gösterilmez). Telefon değişince "Hesabın var mı? E-postayla giriş yap": sunucu 6 haneli kod üretir; bu sürümde kod
// otomatik e-postayla GİTMEZ, yönetici ekranında (Kurtarma) görünür ve ekip elle e-postayla yollar. Kod 24 saat geçerli, tek
// kullanımlık. Doğru kodla seçilen hesaba yeni oturum anahtarı verilir (eski cihazın anahtarı geçersizleşir). E-postası olmayan
// hesap için yönetici "geri alma kodu" (GERI-XXXX-XXXX, 24 saat) üretir; oyuncu Kod Gir'e yazar.
// Kurtarma istekleri oturumsuz da çalışsın diye HTTP ile: POST /kurtarma (apps/server/src/kurtarma.ts).
// =====================================================================
export const KURTARMA_KURALLARI = {
  /** giriş kodu: 6 hane, 24 saat geçerli (gönderim elle), tek kullanımlık, kod başına en çok 5 yanlış deneme */
  kodHane: 6, kodSureMs: 24 * 3_600_000, yanlisHak: 5,
  /** geri alma kodu (yönetici): 24 saat */
  geriSureMs: 24 * 3_600_000,
  /** e-posta en çok 254 karakter */
  epostaMax: 254,
  /** kurtarma e-postası günde en çok bu kadar değişir */
  degisimGunluk: 5,
} as const;
/** e-postayı karşılaştırılabilir biçime getir: boşluklar atılır, küçük harf (yalnız ASCII dönüşür; Türkçe İ/I sorunu yok) */
export function normalizeEposta(raw: string): string {
  return raw.normalize('NFKC').trim().replace(/[A-Z]/g, (c) => c.toLowerCase());
}
const EPOSTA_RE = /^[^\s@]{1,64}@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]{2,}$/u;
/** yalnız biçim denetimi (adresi doğrulamıyoruz): a@b.cd */
export function epostaGecerli(raw: string): boolean {
  const e = normalizeEposta(raw);
  return e.length <= KURTARMA_KURALLARI.epostaMax && EPOSTA_RE.test(e);
}
/** geri alma kodunun öneki (normalizeCode "GERİ" yazımını da GERI yapar) */
export const GERI_KOD_ONEKI = 'GERI-';
/** kurtarılan hesabın sunucudaki ilerlemesi: cihaz bunu yerel ilerleme olarak kurar (bölüm yıldızları, en iyi puan; XP) */
export interface KurtarmaIlerleme { best: { level: number; stars: number; score: number }[]; xp: number }
/** aynı e-postaya bağlı birden çok hesap varsa seçim listesi */
export interface KurtarmaHesap { id: string; name: string; color: number; level: number; highest: number; lastSeen: number }
/** POST /kurtarma gövdesi */
export type KurtarmaIstek =
  | { istek: 'kod'; eposta: string; /** cihazda rastgele üretilmiş kimlik (yalnız hız sınırı için) */ cihaz?: string }
  | { istek: 'giris'; eposta: string; kod: string; id?: string };
/** POST /kurtarma yanıtı (hata: ok false + error) */
export type KurtarmaYanit =
  | { ok: true; alindi: true }
  | { ok: true; hesaplar: KurtarmaHesap[] }
  | { ok: true; token: string; name: string; ilerleme: KurtarmaIlerleme }
  | { ok: false; error: string };
/** oyuncuya istekten sonra gösterilen genel metin (adresin kayıtlı olup olmadığını söylemez) */
export const KURTARMA_ISTEK_ALINDI = 'İsteğin alındı. Giriş kodun en geç 24 saat içinde e-posta adresine gönderilecek. Kodu aldığında bu ekrana dönüp yaz.';

export type AdminKurtarmaDurum = 'bekliyor' | 'kullanildi' | 'suresi' | 'yenilendi' | 'kilitlendi';
/** yönetici ekranı › Kurtarma: bir giriş kodu isteği */
export interface AdminKurtarma {
  id: string; eposta: string; kod: string; at: number; expiresAt: number; durum: AdminKurtarmaDurum;
  /** yönetici "gönderildi" dedi mi */
  gonderildi: boolean; gonderildiAt?: number;
  /** bu e-postaya bağlı hesaplar (boşsa "eşleşen hesap yok") */
  hesaplar: { id: string; name: string; friendCode: string; level: number; highest: number; lastSeen: number }[];
}
export interface OpMap {
  /** kurtarma e-postasını ekle / değiştir; boş metin kaldırır. Yanıt: kendi profilin (kurtarmaEposta) */
  'eposta.ayarla': { req: { eposta: string }; res: { me: MyProfile } };
  /** yönetici: giriş kodu istekleri (yeniden eskiye, sayfalı); bekleyen: gönderilmeyi bekleyen geçerli istek sayısı */
  'admin.kurtarma.list': { req: { filtre?: 'bekleyen' | 'hepsi'; offset?: number }; res: { items: AdminKurtarma[]; total: number; hasMore: boolean; bekleyen: number } };
  /** yönetici: "gönderildi" işareti */
  'admin.kurtarma.gonderildi': { req: { id: string; on: boolean }; res: { item: AdminKurtarma } };
  /** yönetici: bir hesap için tek kullanımlık geri alma kodu (GERI-XXXX-XXXX, 24 saat; aynı hesabın önceki kullanılmamış kodu geçersizleşir) */
  'admin.geri.kod': { req: { id: string }; res: { code: string; expiresAt: number } };
}

// ------------------------------------------------------------------ anlık bildirimler (1.3.0; sunucu apps/server/src/push.ts)
/**
 * Bildirim türleri (Ayarlar › Bildirimler). Sunucuda oyuncu başına saklanır; satır yoksa varsayılanlar geçerlidir.
 * - dm: özel mesajlar (her mesaj; sessiz saat ve günlük sınır yok)
 * - takim: takım sohbetindeki oyuncu mesajları (varsayılan kapalı; art arda gelenler bir özette toplanır)
 * - arkadas: arkadaşlık isteği, kabul edilen istek, ödül kutusuna gelen hediye ve kilit hediyesi (arkadaş hediyeleri günde tek özet)
 * - basvuru: takımına katılmak isteyen oyuncu (yalnız lider ve yardımcılar)
 */
/** duyuru (30.11.2026): yöneticinin herkese ya da tek oyuncuya gönderdiği bildirim; oyuncu Ayarlar › Bildirimler'den kapatabilir */
export const PUSH_KATEGORILER = ['dm', 'takim', 'arkadas', 'basvuru', 'duyuru'] as const;
export type PushKategori = typeof PUSH_KATEGORILER[number];
export type PushSettings = Record<PushKategori, boolean>;
export const PUSH_VARSAYILAN: PushSettings = { dm: true, takim: false, arkadas: true, basvuru: true, duyuru: true };
export const PUSH_KATEGORI_AD: Record<PushKategori, { ad: string; aciklama: string }> = {
  dm: { ad: 'Özel mesajlar', aciklama: 'Biri sana yazınca hemen haber verir.' },
  takim: { ad: 'Takım sohbeti', aciklama: 'Takım arkadaşların yazınca haber verir. Art arda gelen mesajlar tek bildirimde toplanır.' },
  arkadas: { ad: 'Arkadaşlar ve hediyeler', aciklama: 'Arkadaşlık isteği, kabul edilen istek ve ödül kutuna gelen hediyeler.' },
  basvuru: { ad: 'Takım başvuruları', aciklama: 'Takımına katılmak isteyen biri olunca haber verir (lider ve yardımcılar).' },
  duyuru: { ad: 'ODİ duyuruları', aciklama: 'Yeni bölüm, etkinlik ya da hediye olunca ara sıra haber verir.' },
};
/**
 * Denge kuralları: oyun açıkken bildirim gitmez (oyuncu zaten görür). Özel mesaj dışındakiler İstanbul saatiyle 23.00 ile 08.00
 * arasında gönderilmez (sabaha da ertelenmez) ve günde en çok `gunlukSinir` tanedir. Takım sohbetinde bir bildirimden sonra
 * `takimPencereMs` boyunca gelenler beklenir, pencere bitince tek özet gider.
 */
export const PUSH_KURALLARI = { gunlukSinir: 5, sessizBas: 23, sessizBit: 8, takimPencereMs: 60_000, metinMax: 140 } as const;
/** bildirime dokununca açılacak yer: dm (id = gönderen), takim, basvuru, arkadas, odul (ödül kutusu) */
export type PushHedef = 'dm' | 'takim' | 'basvuru' | 'arkadas' | 'odul' | 'duyuru';
export interface PushVeri { kind: PushHedef; id: string }
export interface OpMap {
  /** bu cihazın Expo bildirim anahtarını oyuncuya bağla (anahtar başka oyuncudaysa bu oyuncuya geçer). Bütün türler kapalıysa saklanmaz. */
  'push.register': { req: { token: string; platform: 'ios' | 'android' }; res: { settings: PushSettings } };
  /** bu cihazın anahtarını sil (telefonda bildirim izni kapalı) */
  'push.unregister': { req: { token: string }; res: Record<string, never> };
  /** bildirim türleri: boş istek okur, alan verilirse yazar. Bütün türler kapanırsa oyuncunun anahtarları silinir. */
  'push.settings': { req: Partial<PushSettings>; res: { settings: PushSettings } };
  /** uygulama arka plana geçti / öne geldi: arka plandayken bağlantı açık kalsa da bildirim gider */
  'push.away': { req: { away: boolean }; res: Record<string, never> };
  /**
   * yönetici duyurusu (30.11.2026): tek oyuncuya (arkadaş koduyla) ya da herkese telefon bildirimi. `onizle` true ise gönderilmez,
   * yalnız ulaşılacak oyuncu sayısı döner. count: bildirimi telefonuna giden oyuncu; oyunda: o an oyunda olup ekranda gören oyuncu.
   */
  'admin.push': { req: { code?: string; all?: boolean; title: string; body: string; onizle?: boolean }; res: { count: number; oyunda: number } };
}
export interface EvtMap {
  /** yönetici duyurusu oyundayken (telefon bildirimi yerine ekranda gösterilir) */
  'duyuru': { title: string; body: string };
}
