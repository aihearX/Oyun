/**
 * 2.0 Gelişim Kartı (docs/surum-2/plan.md §5; mağaza `odi.gelisim`): Sezon Kartı gibi satın alınan gün 1. gün, `gelisim_days` gün boyunca
 * her güne kristal + Ses Taşı + Işık Özü (girilmeyen günler birikir, girişte tek seferde). Süre boyunca ikinci usta ve üretim etkileri
 * (Kulak Deposu, bölüm jetonu, inşaat süresi; camp.ts, progress.ts). Yeniden alınca günler eklenir.
 */
import { GELISIM_KARTI, KALICI_USTA } from '@odi/shared';
import type { App } from './app';
import { dayNumber, dayNumberStart } from './time';

/** kartın bittiği an (İstanbul gece yarısı); yoksa 0 */
export function gelisimBitis(app: App, pid: string): number {
  const p = app.playerOrNull(pid);
  if (!p || !p.gelisim_start) return 0;
  return dayNumberStart(p.gelisim_start + p.gelisim_days);
}
export const gelisimAcik = (app: App, pid: string) => gelisimBitis(app, pid) > app.now();

export function gelisimSatinAl(app: App, pid: string, gun: number): void {
  gelisimDaily(app, pid); // önceki kartın birikmiş günleri önce ödenir
  const p = app.player(pid);
  const active = p.gelisim_start > 0 && gelisimBitis(app, pid) > app.now();
  const start = active ? p.gelisim_start : dayNumber(app.now());
  const days = (active ? p.gelisim_days : 0) + gun;
  const paid = active ? p.gelisim_paid : 0;
  app.db.run('UPDATE players SET gelisim_start = ?, gelisim_days = ?, gelisim_paid = ? WHERE id = ?', start, days, paid, pid);
  // ikinci usta kart bitene kadar (kalıcı usta varsa dokunulmaz)
  const bitis = dayNumberStart(start + days);
  if ((p.usta2_until ?? 0) < KALICI_USTA) app.db.run('UPDATE players SET usta2_until = MAX(usta2_until, ?) WHERE id = ?', bitis, pid);
  gelisimDaily(app, pid);
}

export function gelisimDaily(app: App, pid: string): void {
  const p = app.playerOrNull(pid);
  if (!p || !p.gelisim_start || p.gelisim_paid >= p.gelisim_days) return;
  const reached = Math.min(p.gelisim_days, dayNumber(app.now()) - p.gelisim_start + 1);
  const due = reached - p.gelisim_paid;
  if (due <= 0) return;
  app.db.run('UPDATE players SET gelisim_paid = ? WHERE id = ?', reached, pid);
  const neden = due === 1 ? `Gelişim Kartı ${reached}. gün` : `Gelişim Kartı ${p.gelisim_paid + 1}–${reached}. günler (${due} gün birikti)`;
  const at = app.now();
  app.addInbox(pid, { kind: 'kristal', amount: due * GELISIM_KARTI.kristalGun, ref: 'odi.gelisim' }, neden, at);
  app.addInbox(pid, { kind: 'sesTasi', amount: due * GELISIM_KARTI.tasGun, ref: 'odi.gelisim' }, neden, at);
  app.addInbox(pid, { kind: 'isikOzu', amount: due * GELISIM_KARTI.ozGun, ref: 'odi.gelisim' }, neden, at);
}
