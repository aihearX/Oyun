import { DUPLICATE_VALUE, MAX_STREAK_SHIELDS, type Reward, type RewardItem } from '@odi/content';
import type { MetaState, PlayerCore } from './state';

/** Zaten sahip olunan şeyin (ya da dolu seri koruyucunun) önceden yazılı jeton karşılığına dönüşmesi: ekranda "zaten sende: yerine N jeton" */
export interface RewardSwap { from: RewardItem; jeton: number }

/**
 * Ödülü oyuncunun durumuna göre "gerçek" haline çevirir: zaten sahip olunan kozmetik/kart ve
 * sınırı aşan seri koruyucu, önceden yazılı jeton karşılığına döner. Önizleme ve verme aynı fonksiyonu kullanır.
 * `swaps` hangi kalemin neden jetona döndüğünü söyler (önizlemede ve açılış penceresinde yazılır).
 */
export function explainReward(meta: Pick<MetaState, 'cosmetics' | 'cards' | 'shields'>, reward: Reward): { items: RewardItem[]; swaps: RewardSwap[] } {
  const owned = new Set(meta.cosmetics.owned); const cards = new Set(meta.cards); let shields = meta.shields;
  const out: RewardItem[] = []; const swaps: RewardSwap[] = [];
  for (const it of reward) {
    if (it.amount <= 0) continue;
    if (it.kind === 'kozmetik') { if (!it.ref || owned.has(it.ref)) swaps.push({ from: { ...it }, jeton: DUPLICATE_VALUE.kozmetik }); else { owned.add(it.ref); out.push(it); } }
    else if (it.kind === 'kart') { if (!it.ref || cards.has(it.ref)) swaps.push({ from: { ...it }, jeton: DUPLICATE_VALUE.kart }); else { cards.add(it.ref); out.push(it); } }
    else if (it.kind === 'koruyucu') {
      const room = Math.max(0, MAX_STREAK_SHIELDS - shields); const take = Math.min(room, it.amount);
      if (take > 0) { shields += take; out.push({ kind: 'koruyucu', amount: take }); }
      if (it.amount > take) swaps.push({ from: { kind: 'koruyucu', amount: it.amount - take }, jeton: (it.amount - take) * DUPLICATE_VALUE.koruyucu });
    }
    else out.push({ ...it });
  }
  const extra = swaps.reduce((a, w) => a + w.jeton, 0);
  if (extra > 0) { const j = out.find((i) => i.kind === 'jeton'); if (j) j.amount += extra; else out.push({ kind: 'jeton', amount: extra }); }
  return { items: out, swaps };
}
export function resolveReward(meta: Pick<MetaState, 'cosmetics' | 'cards' | 'shields'>, reward: Reward): RewardItem[] { return explainReward(meta, reward).items; }

/**
 * Verilmiş (deftere yazılmış) kalemlerden dönüşümleri geri çıkarır: tanımda olup verilende olmayan kozmetik/kart ve eksik
 * koruyucu jetona dönmüştür. Alınmış günü, alınmadan önce gösterilenle aynı anlatmak için (takvim).
 */
export function swapsOf(reward: Reward, applied: RewardItem[]): RewardSwap[] {
  const swaps: RewardSwap[] = [];
  for (const it of reward) {
    if (it.amount <= 0) continue;
    if (it.kind === 'kozmetik' || it.kind === 'kart') { if (!applied.some((a) => a.kind === it.kind && a.ref === it.ref)) swaps.push({ from: { ...it }, jeton: DUPLICATE_VALUE[it.kind] }); }
    else if (it.kind === 'koruyucu') { const got = rewardSum(applied, 'koruyucu'); if (got < it.amount) swaps.push({ from: { kind: 'koruyucu', amount: it.amount - got }, jeton: (it.amount - got) * DUPLICATE_VALUE.koruyucu }); }
  }
  return swaps;
}

/** TEK ödül kapısı: tüm yerel ödüller buradan geçer ve deftere yazılır. Saf: yeni çekirdek döner. */
export function applyGrant<T extends PlayerCore>(core: T, reward: Reward, reason: string, now = Date.now()): { core: T; applied: RewardItem[] } {
  const { items: applied, swaps } = explainReward(core.meta, reward);
  if (!applied.length) return { core, applied };
  // Seri Bekçisi (30.11.2026): çanta doluyken gelip jetona dönen koruyucu da "kazanılmış" sayılır; yoksa hiç gün kaçırmayan oyuncu
  // (çanta hep dolu) başarımda Bronz'da kalıyordu
  const tasan = swaps.filter((w) => w.from.kind === 'koruyucu').reduce((a, w) => a + w.from.amount, 0);
  let { coins, xp } = core; const m = core.meta;
  const meta: MetaState = { ...m, stats: { ...m.stats }, cards: [...m.cards], cosmetics: { ...m.cosmetics, owned: [...m.cosmetics.owned] } };
  for (const it of applied) {
    switch (it.kind) {
      case 'jeton': coins += it.amount; break;
      case 'xp': xp += it.amount; break;
      case 'koruyucu': meta.shields += it.amount; meta.stats.shieldsEarned += it.amount; break;
      case 'kozmetik': meta.cosmetics.owned.push(it.ref!); break;
      case 'kart': meta.cards.push(it.ref!); break;
    }
  }
  meta.stats.shieldsEarned += tasan;
  meta.ledger = [...m.ledger, { at: now, reason, items: applied }].slice(-60);
  return { core: { ...core, coins, xp, meta }, applied };
}

export function rewardSum(items: RewardItem[], kind: RewardItem['kind']): number { return items.filter((i) => i.kind === kind).reduce((a, i) => a + i.amount, 0); }
