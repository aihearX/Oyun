// 2.0 Ortak düşman ve rekabette güç (docs/surum-2/plan.md §2, aşama E; karar 56). Tek yer: sunucu (apps/server/src/sessizlik.ts),
// istemci ve testler bu kuralları okur. Ödüller önceden yazılıdır; sahte sayı, sahte oyuncu yok: can havuzu gerçek oyuncu sayısından.
import type { InboxKind } from './social';

/**
 * Güç çarpanı (karar 56: güç her yerde): bölümden gelen savaş puanı, baskın hasarı, Büyük Sessizlik ve Bekçi hasarı bununla çarpılır.
 * Logaritmik: güç büyüdükçe fark artar ama ezici olmaz (5.000 → ×1,26; 50.000 → ×1,5; 150.000 → ×1,62).
 */
export const gucCarpani = (guc: number) => 1 + 0.25 * Math.log10(1 + Math.max(0, guc) / 500);

export type Odul = { kind: InboxKind; amount: number };
export const SESSIZLIK = {
  /** haftalık can: max(taban, oyuncu başı × geçen 7 günde bölüm bitiren oyuncu); haftanın ilk vuruşunda sabitlenir */
  hpTaban: 400_000, hpOyuncu: 25_000,
  /** bitirilen bölümün taban hasarı (yıldıza göre; canavar bölümünde ×2) */
  hasarYildiz: [0, 40, 60, 90] as const,
  /** sunucu kademeleri (canın oranı): ulaşılan her kademe, hafta sonunda o hafta en az 1 hasar vuran herkese verilir */
  kademeler: [
    { oran: 0.2, odul: [{ kind: 'jeton', amount: 300 }, { kind: 'sesTasi', amount: 30 }] },
    { oran: 0.4, odul: [{ kind: 'jeton', amount: 500 }, { kind: 'sesTasi', amount: 60 }] },
    { oran: 0.6, odul: [{ kind: 'kristal', amount: 40 }, { kind: 'sesTasi', amount: 100 }] },
    { oran: 0.8, odul: [{ kind: 'isikOzu', amount: 8 }, { kind: 'sesTasi', amount: 150 }] },
    { oran: 1, odul: [{ kind: 'kristal', amount: 80 }, { kind: 'isikOzu', amount: 15 }] },
  ] as { oran: number; odul: Odul[] }[],
  /** kişisel eşikler: geçince hemen ödül kutusuna */
  esikler: [
    { need: 500, odul: [{ kind: 'jeton', amount: 200 }] },
    { need: 2000, odul: [{ kind: 'sesTasi', amount: 50 }] },
    { need: 6000, odul: [{ kind: 'kristal', amount: 30 }, { kind: 'isikOzu', amount: 4 }] },
    { need: 15_000, odul: [{ kind: 'isikOzu', amount: 10 }, { kind: 'sesTasi', amount: 120 }] },
  ] as { need: number; odul: Odul[] }[],
  /** haftanın en çok hasar veren 3 takımının her üyesine (takım sırası) */
  takimSira: [
    [{ kind: 'kristal', amount: 60 }, { kind: 'isikOzu', amount: 15 }],
    [{ kind: 'kristal', amount: 40 }, { kind: 'isikOzu', amount: 10 }],
    [{ kind: 'kristal', amount: 25 }, { kind: 'isikOzu', amount: 5 }],
  ] as Odul[][],
} as const;
export const sessizlikCani = (aktifOyuncu: number) => Math.max(SESSIZLIK.hpTaban, SESSIZLIK.hpOyuncu * aktifOyuncu);

/**
 * Büyük Sessizlik'in Bekçileri: her gün (Pzt-Cmt) takımın karşısına biri çıkar; Pazar Bekçi yok, Büyük Sessizlik'e çift hasar.
 * Her Bekçi bir işitme sorununu temsil eder; "ders" cümlesi eğiticidir (tıbbi tavsiye değildir, sahip onayıyla yazıldı: docs/surum-2).
 */
export const BEKCILER = [
  { id: 'gurultu', ad: 'Gürültü Bekçisi', sorun: 'Gürültü', ders: 'Çok yüksek ses tüy hücrelerini yorar. Kulaklıkta sesi orta düzeyde tut, ara sıra mola ver.' },
  { id: 'cinlama', ad: 'Çınlama Bekçisi', sorun: 'Çınlama', ders: 'Kulak çınlaması çoğu zaman yüksek sesten sonra başlar. Geçmiyorsa bir hekime görün.' },
  { id: 'serumen', ad: 'Serumen Bekçisi', sorun: 'Kulak kiri', ders: 'Kulak kiri kulağı korur. Kulak çubuğuyla içeri itmek tıkanıklığa yol açabilir.' },
  { id: 'yanki', ad: 'Yankı Bekçisi', sorun: 'Yankı', ders: 'Yankılı odada konuşmayı anlamak zorlaşır. Halı ve perde gibi yumuşak yüzeyler yankıyı azaltır.' },
  { id: 'basinc', ad: 'Basınç Bekçisi', sorun: 'Basınç', ders: 'Uçakta kulak tıkanırsa yutkunmak ya da esnemek östaki borusunun açılmasına yardım eder.' },
  { id: 'ilac', ad: 'İlaç Bekçisi', sorun: 'Ototoksisite', ders: 'Bazı ilaçlar işitmeyi etkileyebilir. İlacı kendi başına bırakma; sorun olursa hekimine danış.' },
] as const;
export type BekciId = (typeof BEKCILER)[number]['id'];
/** Bekçi'nin canı (takım başına, günün ilk vuruşunda sabitlenir) */
export const bekciCani = (uye: number) => 250 + 120 * Math.max(1, uye);
/** Bekçi yenilince takımın her üyesine düşen hediye */
export const BEKCI_HEDIYE: Odul[] = [{ kind: 'isikOzu', amount: 5 }, { kind: 'sesTasi', amount: 40 }, { kind: 'kristal', amount: 15 }];
/** Bekçi yenilince takımın Büyük Sessizlik'e ek hasarı */
export const BEKCI_EK_HASAR = 2000;

/** takımdaki görev (her üye kendisi seçer; haftada bir değişir): küçük ve açık etkiler */
export type TakimGorevi = 'kesif' | 'koruyucu' | 'destek';
export const TAKIM_GOREVLERI: { id: TakimGorevi; ad: string; aciklama: string }[] = [
  { id: 'kesif', ad: 'Keşifçi', aciklama: 'Bölge Savaşı puanın +%10' },
  { id: 'koruyucu', ad: 'Koruyucu', aciklama: 'Büyük Sessizlik ve Bekçi hasarın +%10' },
  { id: 'destek', ad: 'Destekçi', aciklama: 'Kamp yardımın +%20 süre kısaltır, Takım Puanın +%10' },
];
/** bölge sahipliği: hafta dönünce sahip takım yeni haftaya geçen haftanın puanının bu oranıyla (savunma) başlar */
export const BOLGE_SAVUNMA_ORAN = 0.3;
/** sahip olunan her bölge takımın her üyesine Kulak Deposu jeton üretimi +% */
export const BOLGE_DEPO_PCT = 2;

export interface SessizlikDurum {
  hafta: { hp: number; hasar: number; kademe: number; bitis: number; pazar: boolean };
  ben: { hasar: number; esik: number; gorev: TakimGorevi | null; gorevDegisir: number };
  takim: { hasar: number; sira: number | null } | null;
  enIyi: { teamId: string; name: string; emblem: string; hasar: number }[];
  bekci: { id: BekciId; ad: string; sorun: string; ders: string; hp: number; hasar: number; yenildi: boolean } | null;
  /** oyuncunun güç çarpanı (bilgi) */ carpan: number;
}
