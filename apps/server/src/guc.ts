/**
 * 2.0 Güç (karar 56: güç her yerde). Oyuncu gücü = binalar + araştırma + yoldaşlar (kamp2.ts, arastirma.ts). Sıralama ve takım gücü
 * SQL ile hesaplandığından son değer `players.guc` sütununda tutulur (göç 27); her hesaplamada güncellenir.
 */
import { kampGucu, type BuildingId } from '@odi/shared';
import type { App } from './app';
import { ekGuc } from './arastirma';

export function oyuncuGucu(app: App, pid: string): number {
  const levels: Partial<Record<BuildingId, number>> = {};
  for (const r of app.db.all<{ id: BuildingId; level: number }>('SELECT id, level FROM buildings WHERE player_id = ?', pid)) levels[r.id] = r.level;
  const ek = ekGuc(app, pid);
  const guc = kampGucu(levels) + ek.arastirma + ek.yoldas;
  app.db.run('UPDATE players SET guc = ? WHERE id = ? AND guc != ?', guc, pid, guc);
  return guc;
}
/** takım gücü: üyelerin gücü (son hesaplanan) + takım yıldızı × 10 (eşleştirme; teamrace t-guc ile aynı kaynak) */
export function takimGucu(app: App, teamId: string): number {
  return app.db.get<{ g: number }>('SELECT COALESCE(SUM(guc + stars * 10), 0) AS g FROM players WHERE team_id = ?', teamId)!.g;
}
