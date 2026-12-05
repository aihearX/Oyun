// 2.0 Takım çekirdeği (docs/surum-2/plan.md §2, aşama D). Tek yer: sunucu (apps/server/src/takim2.ts), istemci ve testler bu
// kuralları okur. Takım Puanı parayla alınmaz; yalnız oynayarak ve takım arkadaşına yardım ederek kazanılır.

// ------------------------------------------------------------------------------------------------ Takım seviyesi
export const TAKIM_SEVIYE_MAX = 20;
/** üye sınırı: 30, her iki seviyede +2 (en çok 48) */
export const takimUyeSiniri = (level: number) => Math.min(48, 30 + Math.floor((Math.max(1, level) - 1) / 2) * 2);
/** teknoloji seviyesi kapısı: Sv 1-10 açık, 11-15 takım Sv 6, 16-20 takım Sv 10 */
export const teknoKapisi = (toLevel: number) => (toLevel <= 10 ? 1 : toLevel <= 15 ? 6 : 10);
/** takım seviyesiyle açılanlar (takım ekranında yazılır) */
export function takimSeviyeAcilimlari(level: number): string[] {
  const out: string[] = [];
  if (level % 2 === 1 && level > 1) out.push(`Üye sınırı ${takimUyeSiniri(level)}`);
  if (level === 3) out.push('Takım Mağazası: 2. raf');
  if (level === 5) out.push('Işık Kulesi Sv 10\'a kadar');
  if (level === 6) out.push('Teknolojiler Sv 15\'e kadar');
  if (level === 8) out.push('Takım Mağazası: 3. raf');
  if (level === 10) out.push('Teknolojiler Sv 20\'ye kadar · Işık Kulesi Sv 20\'ye kadar');
  for (const t of YENI_TEKNO) if (t.takimSv === level) out.push(`Yeni teknoloji: ${t.ad}`);
  return out;
}

/** 2.0 ile gelen takım teknolojileri (packages/shared/src/social.ts TEAM_TECH'e eklenir); takimSv: açıldığı takım seviyesi */
export const YENI_TEKNO = [
  { id: 'depo', ad: 'Ortak Depo', takimSv: 2 },
  { id: 'malzeme', ad: 'Taş Yolu', takimSv: 3 },
  { id: 'yardimdeger', ad: 'Güçlü El', takimSv: 4 },
  { id: 'puan', ad: 'Takım Ruhu', takimSv: 5 },
  { id: 'arastirma', ad: 'Ortak Bilgi', takimSv: 7 },
  { id: 'ortak', ad: 'Işık Kalkanı', takimSv: 9 },
] as const;

// ------------------------------------------------------------------------------------------------ Takım Puanı (TP)
/** Takım Puanı kaynakları (oynayarak; parayla alınmaz) */
export const TP = {
  /** kamp inşaatına yardım başına (günde en çok yardimGunluk yardım puan verir) */
  yardim: 3, yardimGunluk: 30,
  /** teknolojiye bağışlanan her 100 jeton için */
  bagis100: 1,
  /** Işık Kulesi'ne bağışlanan her 100 jeton ve her 10 Ses Taşı için */
  kule100: 1, kuleTas10: 1,
  /** malzeme isteğine verilen her 2 Ses Taşı / her 1 Işık Özü için */
  malzemeTas2: 1, malzemeOz1: 2,
} as const;

// ------------------------------------------------------------------------------------------------ Takım Mağazası
export type TakimUrunIcerik = { kind: 'sesTasi' | 'isikOzu' | 'm60' | 's8' | 'm5' | 'parca' | 'usta2Saat'; amount: number };
export interface TakimUrun { id: string; ad: string; fiyat: number; haftalik: number; raf: 1 | 2 | 3; icerik: TakimUrunIcerik[] }
/** raf açılışı: 1 baştan, 2 takım Sv 3, 3 takım Sv 8 */
export const rafAcik = (raf: number, takimSv: number) => (raf <= 1 ? true : raf === 2 ? takimSv >= 3 : takimSv >= 8);
export const TAKIM_MAGAZA: TakimUrun[] = [
  { id: 'tm-tas-100', ad: '100 Ses Taşı', fiyat: 200, haftalik: 5, raf: 1, icerik: [{ kind: 'sesTasi', amount: 100 }] },
  { id: 'tm-60dk', ad: '60 dk hızlandırıcı', fiyat: 150, haftalik: 10, raf: 1, icerik: [{ kind: 'm60', amount: 1 }] },
  { id: 'tm-5dk-5', ad: '5 × 5 dk hızlandırıcı', fiyat: 60, haftalik: 10, raf: 1, icerik: [{ kind: 'm5', amount: 5 }] },
  { id: 'tm-parca-5', ad: '5 yoldaş parçası (seçtiğin yoldaş)', fiyat: 300, haftalik: 4, raf: 2, icerik: [{ kind: 'parca', amount: 5 }] },
  { id: 'tm-oz-10', ad: '10 Işık Özü', fiyat: 400, haftalik: 3, raf: 2, icerik: [{ kind: 'isikOzu', amount: 10 }] },
  { id: 'tm-8sa', ad: '8 sa hızlandırıcı', fiyat: 900, haftalik: 2, raf: 3, icerik: [{ kind: 's8', amount: 1 }] },
  { id: 'tm-usta2', ad: 'İkinci usta 24 saat', fiyat: 1500, haftalik: 1, raf: 3, icerik: [{ kind: 'usta2Saat', amount: 24 }] },
];

// ------------------------------------------------------------------------------------------------ Işık Kulesi (takım yapısı)
export const KULE_MAX = 20;
/** Işık Kulesi seviye kapısı: Sv 1-5 açık, 6-10 takım Sv 5, 11-20 takım Sv 10 */
export const kuleKapisi = (toLevel: number) => (toLevel <= 5 ? 1 : toLevel <= 10 ? 5 : 10);
/** bir sonraki seviyenin bedeli (takımca toplanır): bağışlanabilir jeton ve Ses Taşı */
export function kuleBedeli(toLevel: number): { jeton: number; sesTasi: number } {
  return { jeton: Math.round(4000 * Math.pow(toLevel, 1.8)), sesTasi: toLevel >= 6 ? Math.round(80 * Math.pow(toLevel - 5, 1.6)) : 0 };
}
/** Işık Kulesi etkisi (her üyeye): seviye başına depo üretimi +%1 ve inşaat süresi −%1; takım gücü 500 × seviye */
export const kuleEtki = (level: number) => ({ depo: level, insaat: level, guc: 500 * level });

// ------------------------------------------------------------------------------------------------ Malzeme isteği
export const MALZEME_ISTEK = {
  /** açık istek: oyuncu başına 1; günde en çok 2 istek */
  gunluk: 2,
  /** istek miktarı üst sınırı: Ses Taşı 50 + 5 × takım Sv, Işık Özü 5 + takım Sv */
  tasSinir: (takimSv: number) => 50 + 5 * takimSv, ozSinir: (takimSv: number) => 5 + takimSv,
  /** bir kerede verilebilen en çok miktar ve günlük verme sınırı (veren başına) */
  verTas: 20, verOz: 3, gunlukVerTas: 100, gunlukVerOz: 10,
  /** istek süresi (sa) */
  sureSa: 12,
} as const;

export interface MalzemeIstegi { id: string; from: string; fromName: string; kind: 'sesTasi' | 'isikOzu'; need: number; got: number; expiresAt: number }
export interface Takim2Durum {
  /** oyuncunun Takım Puanı ve bu hafta mağazadan aldıkları (ürün → adet) */
  puan: number; alinan: Record<string, number>;
  /** takım seviyesi, üye sınırı, Işık Kulesi */
  seviye: number; uyeSiniri: number; kule: { level: number; jeton: number; sesTasi: number; need: { jeton: number; sesTasi: number } | null; kapi: number | null };
  /** açık malzeme istekleri */ istekler: MalzemeIstegi[];
  /** haftanın sonu (mağaza sınırları yenilenir) */ haftaBitis: number;
}
