// 2.0 Araştırma ve Yoldaşlar (docs/surum-2/plan.md §1, aşama C). Tek yer: sunucu (apps/server/src/arastirma.ts), istemci ve
// simülasyon bu tabloları ve formülleri okur. Kurallar şeffaftır: her düğümün bedeli, süresi ve etkisi önceden gösterilir.
import type { BuildingId } from './social';

// ------------------------------------------------------------------------------------------------ Araştırma
/** araştırmanın etkisi (sunucu bu türleri mevcut hesaplara ekler; birim: yüzde) */
export type ArastirmaEtki =
  | 'depoJeton' | 'bolumJeton' | 'tasUretim' | 'ozUretim' | 'insaatSure' | 'insaatJeton'
  | 'kalkan' | 'ilkVurus' | 'tedaviSure' | 'yardimDegeri' | 'takimPuani' | 'ortakHasar' | 'ralliHasar';
export type ArastirmaDal = 'ekonomi' | 'koruma' | 'takim';
export interface ArastirmaDugum {
  id: string; dal: ArastirmaDal; ad: string; aciklama: string; etki: ArastirmaEtki;
  /** seviye başına etki (yüzde) */ seviyeBasi: number; maxLevel: number;
  /** kademe: bedel ve süre çarpanı (1-3) */ kademe: 1 | 2 | 3;
  /** açılış: Odyometri Odası seviyesi ve önceki düğüm şartı */ lab: number; once?: { id: string; level: number };
}
export const ARASTIRMA_DALLARI: { id: ArastirmaDal; ad: string; aciklama: string }[] = [
  { id: 'ekonomi', ad: 'Ekonomi', aciklama: 'Depo, bölüm jetonu, malzeme üretimi ve inşaat' },
  { id: 'koruma', ad: 'Koruma', aciklama: 'Bölümde kalkan, ilk vuruş koruması ve tedavi' },
  { id: 'takim', ad: 'Takım', aciklama: 'Yardım, takım puanı ve ortak düşmana karşı güç' },
];
export const ARASTIRMALAR: ArastirmaDugum[] = [
  { id: 'depo-verimi', dal: 'ekonomi', ad: 'Depo Verimi', aciklama: 'Kulak Deposu jeton üretimi', etki: 'depoJeton', seviyeBasi: 4, maxLevel: 10, kademe: 1, lab: 1 },
  { id: 'nota-avcisi', dal: 'ekonomi', ad: 'Nota Avcısı', aciklama: 'Bölüm jetonu', etki: 'bolumJeton', seviyeBasi: 2, maxLevel: 10, kademe: 1, lab: 3, once: { id: 'depo-verimi', level: 3 } },
  { id: 'hizli-usta', dal: 'ekonomi', ad: 'Hızlı Usta', aciklama: 'İnşaat süreleri', etki: 'insaatSure', seviyeBasi: 1.5, maxLevel: 10, kademe: 2, lab: 5, once: { id: 'depo-verimi', level: 5 } },
  { id: 'tutumlu-insaat', dal: 'ekonomi', ad: 'Tutumlu İnşaat', aciklama: 'İnşaat jeton bedeli', etki: 'insaatJeton', seviyeBasi: 1.5, maxLevel: 10, kademe: 2, lab: 8, once: { id: 'nota-avcisi', level: 5 } },
  { id: 'tas-ocagi', dal: 'ekonomi', ad: 'Taş Ocağı', aciklama: 'Kulak Deposu Ses Taşı üretimi', etki: 'tasUretim', seviyeBasi: 5, maxLevel: 10, kademe: 2, lab: 10, once: { id: 'depo-verimi', level: 8 } },
  { id: 'isik-toplayici', dal: 'ekonomi', ad: 'Işık Toplayıcı', aciklama: 'Kulak Deposu Işık Özü üretimi', etki: 'ozUretim', seviyeBasi: 5, maxLevel: 10, kademe: 3, lab: 20, once: { id: 'tas-ocagi', level: 5 } },
  { id: 'kalkan-ayari', dal: 'koruma', ad: 'Kalkan Ayarı', aciklama: 'Bölüm başında kalkan şansı', etki: 'kalkan', seviyeBasi: 1, maxLevel: 10, kademe: 1, lab: 2 },
  { id: 'erken-tani', dal: 'koruma', ad: 'Erken Tanı', aciklama: 'İlk vuruşta canını koruma şansı', etki: 'ilkVurus', seviyeBasi: 1, maxLevel: 10, kademe: 1, lab: 4, once: { id: 'kalkan-ayari', level: 3 } },
  { id: 'tedavi-hizi', dal: 'koruma', ad: 'Hızlı Hazırlık', aciklama: 'Tedavi Odası hazırlık süresi', etki: 'tedaviSure', seviyeBasi: 2, maxLevel: 10, kademe: 2, lab: 7, once: { id: 'erken-tani', level: 3 } },
  { id: 'ortak-kalkan', dal: 'koruma', ad: 'Sessizliğe Direnç', aciklama: 'Ortak düşmana verilen hasar', etki: 'ortakHasar', seviyeBasi: 2, maxLevel: 10, kademe: 3, lab: 14, once: { id: 'erken-tani', level: 6 } },
  { id: 'dayanisma', dal: 'takim', ad: 'Dayanışma', aciklama: 'Takım yardımının kısalttığı süre', etki: 'yardimDegeri', seviyeBasi: 5, maxLevel: 10, kademe: 1, lab: 3 },
  { id: 'takim-ruhu', dal: 'takim', ad: 'Takım Ruhu', aciklama: 'Kazandığın Takım Puanı', etki: 'takimPuani', seviyeBasi: 3, maxLevel: 10, kademe: 2, lab: 6, once: { id: 'dayanisma', level: 3 } },
  { id: 'ralli-gucu', dal: 'takim', ad: 'Ralli Gücü', aciklama: 'Rallide ve Bekçilere verilen hasar', etki: 'ralliHasar', seviyeBasi: 3, maxLevel: 10, kademe: 3, lab: 12, once: { id: 'takim-ruhu', level: 3 } },
];
export const arastirmaById = (id: string) => ARASTIRMALAR.find((a) => a.id === id);

/** araştırma bedeli (seviye L'ye çıkmak için): jeton, Ses Taşı, Işık Özü (kademe 3) ve süre. Her seviye ×1,45 süre */
export function arastirmaBedeli(d: Pick<ArastirmaDugum, 'kademe'>, L: number): { jeton: number; sesTasi: number; isikOzu: number; seconds: number } {
  const k = d.kademe; const g = Math.pow(1.45, L - 1);
  return {
    jeton: Math.round(1500 * k * Math.pow(1.3, L - 1)),
    sesTasi: k >= 2 ? Math.round(20 * k * Math.pow(1.3, L - 1)) : 0,
    isikOzu: k >= 3 ? Math.round(3 * Math.pow(1.3, L - 1)) : 0,
    seconds: Math.round(3600 * k * g),
  };
}
/** araştırmanın gücü (birikimli): 40 × kademe × seviye */
export const arastirmaGucu = (d: Pick<ArastirmaDugum, 'kademe'>, level: number) => 40 * d.kademe * Math.max(0, level);
/** düğüm açık mı (Odyometri Odası seviyesi ve önceki düğüm) */
export function arastirmaAcik(d: ArastirmaDugum, lab: number, levels: Record<string, number>): boolean {
  return lab >= d.lab && (!d.once || (levels[d.once.id] ?? 0) >= d.once.level);
}
/** bütün araştırmaların etkileri toplamı (yüzde) */
export function arastirmaEtkileri(levels: Record<string, number>): Record<ArastirmaEtki, number> {
  const out = { depoJeton: 0, bolumJeton: 0, tasUretim: 0, ozUretim: 0, insaatSure: 0, insaatJeton: 0, kalkan: 0, ilkVurus: 0, tedaviSure: 0, yardimDegeri: 0, takimPuani: 0, ortakHasar: 0, ralliHasar: 0 } as Record<ArastirmaEtki, number>;
  for (const d of ARASTIRMALAR) out[d.etki] += d.seviyeBasi * Math.min(d.maxLevel, levels[d.id] ?? 0);
  return out;
}
export interface ArastirmaState {
  levels: Record<string, number>;
  /** süren araştırma (tek kuyruk) */ suren: { id: string; toLevel: number; startedAt: number; endsAt: number } | null;
}

// ------------------------------------------------------------------------------------------------ Yoldaşlar
export type YoldasEtki = 'bolumJeton' | 'depoJeton' | 'ilkVurus' | 'tasUretim' | 'kalkan' | 'ortakHasar';
export interface YoldasDef { id: string; ad: string; aciklama: string; etki: YoldasEtki; yildizBasi: number; acilis: string }
/** packages/content companions.ts kimlikleri (Fısıltı, Çınlama, Bas, Tiz, Kabarcık, Yankı); 2.0'da kamp gücüne bağlandı */
export const YOLDASLAR: YoldasDef[] = [
  { id: 'fisilti', ad: 'Fısıltı', aciklama: 'Bölüm jetonu', etki: 'bolumJeton', yildizBasi: 3, acilis: 'Bölüm 3' },
  { id: 'cinlama', ad: 'Çınlama', aciklama: 'Kulak Deposu jeton üretimi', etki: 'depoJeton', yildizBasi: 4, acilis: 'Bölüm 8' },
  { id: 'bas', ad: 'Bas', aciklama: 'İlk vuruşta canını koruma şansı', etki: 'ilkVurus', yildizBasi: 2, acilis: 'Bölüm 14' },
  { id: 'tiz', ad: 'Tiz', aciklama: 'Kulak Deposu Ses Taşı üretimi', etki: 'tasUretim', yildizBasi: 5, acilis: 'Bölüm 19' },
  { id: 'kabarcik', ad: 'Kabarcık', aciklama: 'Bölüm başında kalkan şansı', etki: 'kalkan', yildizBasi: 2, acilis: 'Bölüm 25' },
  { id: 'yanki', ad: 'Yankı', aciklama: 'Ortak düşmana verilen hasar', etki: 'ortakHasar', yildizBasi: 4, acilis: 'Bölüm 33' },
];
export const YOLDAS_MAX_YILDIZ = 5;
/** yıldız N'ye çıkmak için gereken parça (1. yıldız yoldaşı açar) */
export const YILDIZ_PARCA = [10, 20, 40, 80, 160] as const;
export const yildizBedeli = (toStar: number) => YILDIZ_PARCA[toStar - 1] ?? Infinity;
/** yoldaşın gücü: 300 × yıldız^1,5 */
export const yoldasGucu = (yildiz: number) => Math.round(300 * Math.pow(Math.max(0, yildiz), 1.5));
/** yoldaşın açıldığı bölüm (acilis 'Bölüm N'); en yüksek bölüm buna ulaşınca günlük parçası düşmeye başlar */
export const yoldasAcilisBolumu = (y: YoldasDef) => Number(/\d+/.exec(y.acilis)?.[0] ?? 0);
/** günün yoldaşı: günün ilk bitirişi parçası (açık yoldaşlar arasında sırayla) */
export const GUNLUK_PARCA = 2;
export function gununYoldasi(dayIndex: number, highestCleared: number): YoldasDef | null {
  const acik = YOLDASLAR.filter((y) => highestCleared >= yoldasAcilisBolumu(y));
  return acik.length ? acik[((dayIndex % acik.length) + acik.length) % acik.length]! : null;
}
export interface YoldasState { id: string; parca: number; yildiz: number }
export function yoldasEtkileri(list: YoldasState[]): Record<YoldasEtki, number> {
  const out = { bolumJeton: 0, depoJeton: 0, ilkVurus: 0, tasUretim: 0, kalkan: 0, ortakHasar: 0 } as Record<YoldasEtki, number>;
  for (const y of list) { const d = YOLDASLAR.find((x) => x.id === y.id); if (d) out[d.etki] += d.yildizBasi * Math.min(YOLDAS_MAX_YILDIZ, y.yildiz); }
  return out;
}

/** toplam güç dökümü (2.0): binalar + araştırma + yoldaşlar */
export interface GucDokumu { bina: number; arastirma: number; yoldas: number; toplam: number }
export function arastirmaToplamGuc(levels: Record<string, number>): number {
  return ARASTIRMALAR.reduce((a, d) => a + arastirmaGucu(d, Math.min(d.maxLevel, levels[d.id] ?? 0)), 0);
}
export const yoldasToplamGuc = (list: YoldasState[]) => list.reduce((a, y) => a + yoldasGucu(y.yildiz), 0);
/** Odyometri Odası (araştırma binası) kimliği */
export const ARASTIRMA_BINASI: BuildingId = 'laboratuvar';
