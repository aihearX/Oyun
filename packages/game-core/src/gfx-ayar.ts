/**
 * Görüntü keskinliği öğrenmesi (2.1.2): telefon bölümü akıcı çizemiyorsa sonraki bölümler daha düşük keskinlikte açılır.
 *
 * Bölümün tuvali "tasarım pikseli başına en çok 2 piksel" çizilir (view.ts ZOOM_MAX). Zayıf grafik işlemcisinde asıl yük çizilen piksel
 * sayısıdır: tavan 2 → 1,5 piksel sayısını %44 azaltır, şekiller ve yazılar biraz yumuşar ama oynanış ve yerleşim aynı kalır.
 * Keskinlik bölüm açılırken sabitlenir (dokular o çözünürlükte üretilir); bu yüzden karar bir SONRAKİ açılışa uygulanır, o ana kadar
 * bölüm içi kalite bekçisi efektleri azaltır (LevelScene.watchPerf → setQuality('low')).
 *
 * Karar kuralları (saf: `kaliteKarari`; kayıt yalnız bu cihazda, localStorage `odi-gfx`; sunucuya gitmez):
 *  - Bölüm başladıktan sonraki 2 sn'lik ölçüm pencerelerinden üst üste 3'ü 50 karenin altındaysa tavan bir basamak iner
 *    (2 → 1,75 → 1,5 → 1,25 → 1). Bir bölümde en çok bir kez iner.
 *  - Tavan düşükken art arda 8 bölüm tamamen akıcı (her pencere ≥ 57) geçerse bir basamak yukarı denenir; denemeden sonraki ilk bölüm
 *    yine takılırsa geri iner ve 40 bölüm boyunca yukarı denenmez (gidip gelme olmaz).
 *  - Pencere ölçümü yalnız gerçek oyuncu oyununda (bot/harness ve çekim ölçeği hariç), sekme gizlenince/duraklatınca yeniden başlar.
 */
export const TAVAN_BASAMAK = [2, 1.75, 1.5, 1.25, 1] as const;
export const AKICI_DEGIL = 50;
export const TAM_AKICI = 57;
const ART_ARDA_KOTU = 3;
const YUKARI_ICIN_AKICI = 8;
const YUKARI_YASAK = 40;
const KEY = 'odi-gfx';

export interface GfxKayit {
  v: 1;
  /** TAVAN_BASAMAK indeksi */
  b: number;
  /** düşük tavanda art arda akıcı geçen bölüm */
  akici: number;
  /** açılan bölüm sayacı */
  n: number;
  /** bu sayaca kadar yukarı denenmez */
  yasak: number;
  /** son yukarı denemesinin yapıldığı bölüm sayacı (deneme sonrası ilk bölüm takılırsa yasak başlar) */
  deneme: number;
}
const BOS: GfxKayit = { v: 1, b: 0, akici: 0, n: 0, yasak: 0, deneme: -1 };

function depo(): Storage | null { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } }
export function gfxOku(): GfxKayit {
  try {
    const raw = depo()?.getItem(KEY); if (!raw) return { ...BOS };
    const o = JSON.parse(raw) as Partial<GfxKayit>;
    const b = Math.max(0, Math.min(TAVAN_BASAMAK.length - 1, Math.round(Number(o.b) || 0)));
    const num = (x: unknown, d: number) => (Number.isFinite(Number(x)) ? Number(x) : d);
    return { v: 1, b, akici: Math.max(0, num(o.akici, 0)), n: Math.max(0, num(o.n, 0)), yasak: num(o.yasak, 0), deneme: num(o.deneme, -1) };
  } catch { return { ...BOS }; }
}
function yaz(k: GfxKayit): void { try { depo()?.setItem(KEY, JSON.stringify(k)); } catch { /* özel mod / dolu depo: öğrenme bu açılışlık */ } }

/** bölüm açılırken: keskinlik tavanı (tasarım pikseli başına en çok kaç piksel) */
export const gfxTavan = (k: GfxKayit = gfxOku()): number => TAVAN_BASAMAK[k.b]!;

/** bölüm açıldı: sayaç ilerler (yukarı denemesinin "ilk bölüm"ünü tanımak için) */
export function gfxBolumAcildi(): GfxKayit { const k = gfxOku(); k.n++; yaz(k); return k; }

export type KaliteOlay = { tur: 'pencere'; fps: number } | { tur: 'bitti' };
export interface BolumOlcum { kotuSeri: number; pencere: number; hepsiAkici: boolean; indi: boolean }
export const yeniOlcum = (): BolumOlcum => ({ kotuSeri: 0, pencere: 0, hepsiAkici: true, indi: false });

/**
 * saf karar: bir ölçüm olayından sonra kaydın yeni hâli (değişmediyse aynı nesne). `o` bölüm içi durumdur (yerinde güncellenir).
 *  - 'pencere': 2 sn'lik pencerenin ortalama kare hızı
 *  - 'bitti': bölüm bitti / kapandı (akıcı geçen bölümler burada sayılır)
 */
export function kaliteKarari(k: GfxKayit, o: BolumOlcum, e: KaliteOlay): GfxKayit {
  if (e.tur === 'pencere') {
    o.pencere++;
    if (e.fps < TAM_AKICI) o.hepsiAkici = false;
    o.kotuSeri = e.fps < AKICI_DEGIL ? o.kotuSeri + 1 : 0;
    if (o.indi || o.kotuSeri < ART_ARDA_KOTU || k.b >= TAVAN_BASAMAK.length - 1) return k;
    o.indi = true;
    // yukarı denemesinden hemen sonraki bölümde takıldı: geri in, uzun süre deneme
    const denemeBozuldu = k.deneme >= 0 && k.n === k.deneme + 1;
    return { ...k, b: k.b + 1, akici: 0, deneme: -1, yasak: denemeBozuldu ? k.n + YUKARI_YASAK : k.yasak };
  }
  // bitti
  if (o.indi || k.b === 0) return k;
  // en az 10 sn (5 pencere) ölçülmüş ve hepsi akıcıysa say; kısa/yarım bölüm sayılmaz ama seriyi de bozmaz
  if (o.pencere < 5) return k;
  if (!o.hepsiAkici) return k.akici ? { ...k, akici: 0 } : k;
  const akici = k.akici + 1;
  if (akici >= YUKARI_ICIN_AKICI && k.n >= k.yasak) return { ...k, b: k.b - 1, akici: 0, deneme: k.n };
  return { ...k, akici };
}

/** LevelScene: olay → karar → kayıt (değiştiyse yazılır) */
export function gfxOlay(o: BolumOlcum, e: KaliteOlay): void {
  const k = gfxOku(); const y = kaliteKarari(k, o, e);
  if (y !== k) yaz(y);
}
