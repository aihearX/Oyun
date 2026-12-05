// 2.0 Zor Yol ve Günün Bölümü (docs/surum-2/plan.md §3, aşama F). Tek yer: sunucu (apps/server/src/events/zor.ts, challenge.ts),
// istemci ve testler bu kuralları okur. Yıldız kapısı: Zor Yol'da bir bölüm, normal yolda 3 yıldızla geçilince ve Zor Yol'daki bir
// önceki bölüm bitince açılır (40 bölümü 3 yıldızla bitirmek için sebep; parayla açılmaz).
import type { InboxKind } from './social';

export const ZOR_YOL = {
  /** ilk bitiriş ödülü (bölüm başına bir kez) */
  ilkBitis: [{ kind: 'isikOzu', amount: 2 }, { kind: 'jeton', amount: 150 }] as { kind: InboxKind; amount: number }[],
  /** ilk 3 yıldız ödülü (bölüm başına bir kez) */
  ucYildiz: [{ kind: 'isikOzu', amount: 3 }, { kind: 'sesTasi', amount: 50 }] as { kind: InboxKind; amount: number }[],
  /** Zor Yol bitirişi Büyük Sessizlik'e ×1,5 hasar */
  sessizlikCarpan: 1.5,
} as const;
/** Zor Yol'da bölüm açık mı: normal yolda 3 yıldız ve (1. bölüm değilse) Zor Yol'da bir önceki bölüm en az 1 yıldız */
export function zorAcik(level: number, normalYildiz: (n: number) => number, zorYildiz: (n: number) => number): boolean {
  return normalYildiz(level) >= 3 && (level <= 1 || zorYildiz(level - 1) >= 1);
}
/** kilit nedeni (gösterim) */
export function zorKilit(level: number, normalYildiz: (n: number) => number, zorYildiz: (n: number) => number): string | null {
  if (normalYildiz(level) < 3) return `Önce normal yolda ${level}. bölümü 3 yıldızla bitir`;
  if (level > 1 && zorYildiz(level - 1) < 1) return `Önce Zor Yol'da ${level - 1}. bölümü bitir`;
  return null;
}
export interface ZorDurum { yildiz: Record<number, number>; skor: Record<number, number>; normal: Record<number, number>; toplam: number }

/** Günün Bölümü (Günün Meydan Okuması 2.0): günün ilk denemesi malzeme ve günün yoldaşından parça verir */
export const GUNUN_BOLUMU = {
  /** ilk deneme ödülü (puanı olsun olmasın, günde bir kez) */
  odul: [{ kind: 'sesTasi', amount: 30 }] as { kind: InboxKind; amount: number }[],
  /** günün yoldaşından parça */
  parca: 3,
} as const;
