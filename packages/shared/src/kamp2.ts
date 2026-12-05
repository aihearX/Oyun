// Kamp 2.0 ekonomisi (docs/surum-2/plan.md §1). Tek yer: sunucu, istemci ve simülasyon (tools/ekonomi/surum2.mjs) bu formülleri okur.
// Katsayılar KAMP2 nesnesindedir; simülasyon ayar yaparken yalnız burayı değiştirir (kopya formül yok).
import type { BuildingId } from './social';

/**
 * 2.0 ayar katsayıları (sahip kararı 05.12.2026: günde 30 dk oynayan parasız oyuncu kampı ~9 ayda bitirir; düzenli ödeyen 2-3 kat hızlı).
 * Ölçüm (tools/ekonomi/surum2.mjs): 0 TL takımlı 289 gün, takımsız 328 gün; düzenli (~250 TL/ay) 153 gün (1,9×); 5.000 TL 75 gün.
 */
export const KAMP2 = {
  /** bütün binaların en yüksek seviyesi */
  maxLevel: 30,
  /** Merkez çarpanı (bedel ve süre) */
  merkezCarpan: 1.4,
  /** Sv 1-10: eski formül (80·L^1.9 jeton, 60·L^2.2 sn); Sv 11+: Sv 10 değerinden üstel büyüme */
  kirilma: 10,
  /** Sv 11+ her seviyede süre çarpanı */
  sureBuyume: 1.16,
  /** Sv 11+ her seviyede jeton çarpanı */
  jetonBuyume: 1.04,
  /** Ses Taşı: Sv ≥ tasBas olunca gerekir; ilk seviyede tasTaban, sonra her seviyede tasBuyume katı */
  tasBas: 11, tasTaban: 25, tasBuyume: 1.17,
  /** Işık Özü: Sv ≥ ozBas olunca gerekir */
  ozBas: 21, ozTaban: 5, ozBuyume: 1.2,
  /** Kulak Deposu üretimi (saatte): jeton 20·L (Sv ≤ 15), sonrası +depoJetonUst/seviye; Ses Taşı Sv ≥ 10, Işık Özü Sv ≥ 20 */
  depoJetonUst: 30,
  depoTasSaat: 0.8,
  depoOzSaat: 0.09,
} as const;
export type Kamp2Ayar = { -readonly [K in keyof typeof KAMP2]: (typeof KAMP2)[K] };

/** malzemeler (2.0): Ses Taşı Sv 11+, Işık Özü Sv 21+ yükseltmelerde istenir */
export type Malzeme = 'sesTasi' | 'isikOzu';
export const MALZEMELER: { id: Malzeme; ad: string; kisa: string; aciklama: string }[] = [
  { id: 'sesTasi', ad: 'Ses Taşı', kisa: 'Taş', aciklama: 'Titreşimi saklayan sert taş. Binaların 11. seviyesinden sonra gerekir; Kulak Deposu, bölüm tekrarı ve etkinliklerden gelir.' },
  { id: 'isikOzu', ad: 'Işık Özü', kisa: 'Öz', aciklama: 'Büyük Sessizlik\'ten geri alınan ışık. Binaların 21. seviyesinden sonra gerekir; ortak düşman, Zor Yol ve takım mağazasından gelir.' },
];

export interface Bedel2 { jeton: number; seconds: number; sesTasi: number; isikOzu: number }

/** 2.0 inşaat bedeli: jeton, süre (sn) ve malzemeler. Saf ve şeffaf (oyuncuya önceden gösterilir). */
export function buildCost2(id: BuildingId, toLevel: number, a: Kamp2Ayar = KAMP2): Bedel2 {
  const base = id === 'merkez' ? a.merkezCarpan : 1;
  const L = Math.max(1, toLevel);
  const k = a.kirilma;
  const j0 = (x: number) => 80 * base * Math.pow(x, 1.9);
  const s0 = (x: number) => 60 * base * Math.pow(x, 2.2);
  const jeton = L <= k ? j0(L) : j0(k) * Math.pow(a.jetonBuyume, L - k);
  const seconds = L <= k ? s0(L) : s0(k) * Math.pow(a.sureBuyume, L - k);
  const sesTasi = L >= a.tasBas ? a.tasTaban * base * Math.pow(a.tasBuyume, L - a.tasBas) : 0;
  const isikOzu = L >= a.ozBas ? a.ozTaban * base * Math.pow(a.ozBuyume, L - a.ozBas) : 0;
  return { jeton: Math.round(jeton), seconds: Math.round(seconds), sesTasi: Math.round(sesTasi), isikOzu: Math.round(isikOzu) };
}

/**
 * Bina etkileri (2.0): Sv 15'teki tavan kalktı; Sv 16-30 da güç verir (adımlar daha küçük). Sv 1-15 değerleri 1.3 ile aynı
 * (eski oyuncunun hiçbir etkisi düşmez).
 */
export const binaEtki = {
  /** Odyometri Odası: bölüm jetonu % */
  laboratuvar: (L: number) => (L <= 15 ? 3 * L : 45 + 2 * (L - 15)),
  /** Timpanometri Kulesi: bölüm jetonu % */
  kule: (L: number) => (L <= 15 ? 2 * L : 30 + 1.5 * (L - 15)),
  /** Atölye: bölüm başı kalkan şansı % */
  atolye: (L: number) => (L <= 15 ? 4 * L : 60 + (L - 15)),
  /** Klinik: ilk vuruşta koruma şansı % */
  revir: (L: number) => (L <= 15 ? 3 * L : 45 + 1.5 * (L - 15)),
  /** Kulak Deposu: saatte jeton */
  depoJeton: (L: number, a: Kamp2Ayar = KAMP2) => (L <= 15 ? 20 * L : 300 + a.depoJetonUst * (L - 15)),
  /** Kulak Deposu: saatte Ses Taşı (Sv 10'dan) */
  depoTas: (L: number, a: Kamp2Ayar = KAMP2) => (L >= 10 ? a.depoTasSaat * (L - 9) : 0),
  /** Kulak Deposu: saatte Işık Özü (Sv 20'den) */
  depoOz: (L: number, a: Kamp2Ayar = KAMP2) => (L >= 20 ? a.depoOzSaat * (L - 19) : 0),
} as const;

/**
 * Bina gücü (2.0): her yükseltme gözle görülür "+Güç" verir. Birikimli: seviye L'deki bir binanın gücü 25·L^1.8 (Merkez ×2).
 * Toplam güç = binalar (+ ileride araştırma ve yoldaşlar).
 */
export function binaGucu(id: BuildingId, level: number): number {
  if (level <= 0) return 0;
  return Math.round((id === 'merkez' ? 2 : 1) * 25 * Math.pow(level, 1.8));
}
/** bir yükseltmenin kazandırdığı güç (gösterim: "+N Güç") */
export const gucArtisi = (id: BuildingId, toLevel: number) => binaGucu(id, toLevel) - binaGucu(id, toLevel - 1);
export function kampGucu(levels: Partial<Record<BuildingId, number>>): number {
  let t = 0;
  for (const [id, l] of Object.entries(levels)) t += binaGucu(id as BuildingId, l ?? 0);
  return t;
}

/** bedel cüzdana yetiyor mu (jeton + malzemeler; eski sunucu malzeme göndermezse 0 sayılır) */
export function bedelYeterMi(w: { jeton: number; sesTasi?: number; isikOzu?: number }, id: BuildingId, to: number): boolean {
  const c = buildCost2(id, to);
  return w.jeton >= c.jeton && (w.sesTasi ?? 0) >= c.sesTasi && (w.isikOzu ?? 0) >= c.isikOzu;
}

/** bölüm bitirişinden Ses Taşı: en yüksek bina Sv ≥ esik iken bitiriş başına adet, günde en çok gunluk */
export const TEKRAR_TAS = { esik: 10, adet: 3, gunluk: 18 } as const;
/** günün ilk bitirişinden Işık Özü: en yüksek bina Sv ≥ esik iken */
export const GUNLUK_OZ = { esik: 20, adet: 2 } as const;

/**
 * Gelişim Kartı (2.0, aylık; mağaza `odi.gelisim`): süre boyunca ikinci usta, günlük kristal/malzeme (Sezon Kartı gibi birikir) ve
 * üretim etkileri. Ölçüm: düzenli ödeyen ~1,9× (docs/surum-2/ekonomi.md).
 */
export const GELISIM_KARTI = { gun: 30, kristalGun: 80, tasGun: 40, ozGun: 4, depoPct: 50, bolumPct: 25, insaatPct: 25 } as const;

/** İkinci usta (2.0): aynı anda iki inşaat. until: bitiş anı (ms); KALICI_USTA kalıcı (Gelişim Kartı / sahip hediyesi) */
export const KALICI_USTA = 8_640_000_000_000_000;
export const ustaSayisi = (usta2Until: number, now: number) => (usta2Until > now ? 2 : 1);
