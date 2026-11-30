/**
 * Günlük mağaza hediyesi alınmamışsa mağaza girişlerinde bildirim noktası (sahip isteği 30.11.2026): Profil > Mağaza kutucuğu,
 * Profil sekmesi, kristal düğmeleri. Doğru kaynak sunucu (`shop.gunlukDurum`, salt okuma; ziyaret saymaz). Bağlanınca ve bağlıyken
 * 10 dakikada bir sorulur (gün dönümünde nokta yeniden çıkar); mağazada hediye alınınca hemen kalkar. Eski sunucu işlemi tanımazsa
 * nokta hiç çıkmaz (null).
 */
import { create } from 'zustand';
import { useNet } from '@odi/net/store';
import { getNet } from './net';
import { useMagazaGizli } from './magaza-gorunum';
import { useFeatures } from './ftue/useFeatures';

interface S { alindi: boolean | null }
export const useMagazaHediye = create<S>(() => ({ alindi: null }));

export function magazaHediyesiAlindi(): void { useMagazaHediye.setState({ alindi: true }); }
/** mağaza listesinden gelen durum (shop.list `gunluk`) */
export function magazaHediyesiDurumu(alindi: boolean | undefined): void { if (alindi !== undefined) useMagazaHediye.setState({ alindi }); }

async function sor(): Promise<void> {
  const c = getNet(); if (!c || useNet.getState().status !== 'bağlı') return;
  try { const r = await c.call('shop.gunlukDurum', {}); useMagazaHediye.setState({ alindi: r.alindi }); } catch { /* eski sunucu: nokta yok */ }
}
let kuruldu = false;
/** App açılışında bir kez çağrılır */
export function magazaHediyesiIzle(): void {
  if (kuruldu) return; kuruldu = true;
  let once = useNet.getState().status;
  useNet.subscribe((s) => { if (s.status !== once) { once = s.status; if (s.status === 'bağlı') void sor(); } });
  if (once === 'bağlı') void sor();
  setInterval(() => void sor(), 10 * 60_000);
}

/** bildirim noktası gösterilsin mi: hediye bugün alınmamış, mağaza açık ve gizli değil */
export function useMagazaHediyeNoktasi(): boolean {
  const alindi = useMagazaHediye((s) => s.alindi); const gizli = useMagazaGizli(); const feat = useFeatures();
  return alindi === false && !gizli && feat.open('shop');
}
