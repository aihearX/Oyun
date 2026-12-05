/**
 * 2.0 Zor Yol (docs/surum-2/plan.md §3, aşama F): 40 bölümün zor hâli (level-gen generateLevel o.zor). Normal ilerlemeden ayrı kayıt;
 * yıldız kapısı (shared zoryol.ts zorAcik). İlk bitiriş ve ilk 3 yıldız ödülleri bir kez; bitiriş Büyük Sessizlik'e ×1,5 hasar.
 */
import { HUMAN_JOURNEY } from '@odi/content';
import { ZOR_YOL, zorAcik, type ZorDurum } from '@odi/shared';
import { fail, type App, type Grant, type Handlers } from '../app';
import { sessizlikVurus } from '../sessizlik';

export const ZOR_SCHEMA = `
CREATE TABLE IF NOT EXISTS zor_best(player_id TEXT NOT NULL, level INTEGER NOT NULL, stars INTEGER NOT NULL, score INTEGER NOT NULL, PRIMARY KEY(player_id, level));
CREATE TABLE IF NOT EXISTS zor_run(player_id TEXT NOT NULL, run_id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(player_id, run_id));
`;

export function zorDurum(app: App, pid: string): ZorDurum {
  const yildiz: Record<number, number> = {}; const skor: Record<number, number> = {}; const normal: Record<number, number> = {};
  for (const r of app.db.all<{ level: number; stars: number; score: number }>('SELECT level, stars, score FROM zor_best WHERE player_id = ?', pid)) { yildiz[r.level] = r.stars; skor[r.level] = r.score; }
  for (const r of app.db.all<{ level: number; stars: number }>('SELECT level, stars FROM level_best WHERE player_id = ?', pid)) normal[r.level] = r.stars;
  return { yildiz, skor, normal, toplam: Object.values(yildiz).reduce((a, b) => a + b, 0) };
}

const ver = (app: App, pid: string, o: readonly { kind: Grant['kind']; amount: number }[], ref: string, neden: string) => {
  const at = app.now(); for (const g of o) app.addInbox(pid, { kind: g.kind, amount: g.amount, ref }, neden, at);
};

export const zorHandlers: Handlers = {
  'zor.durum': (app, s) => ({ zor: zorDurum(app, s.pid) }),
  'zor.submit': (app, s, d) => {
    if (app.db.get('SELECT 1 AS x FROM zor_run WHERE player_id = ? AND run_id = ?', s.pid, d.runId)) return { zor: zorDurum(app, s.pid), hasar: 0 };
    if (!d.completed && d.stars > 0) fail('GECERSIZ', 'Tamamlanmayan bölüm yıldız veremez.');
    const z = zorDurum(app, s.pid);
    if (!zorAcik(d.level, (n) => z.normal[n] ?? 0, (n) => z.yildiz[n] ?? 0)) fail('KILIT', 'Bu Zor Yol bölümü henüz açılmadı.');
    app.db.run('INSERT INTO zor_run(player_id, run_id, at) VALUES(?, ?, ?)', s.pid, d.runId, app.now());
    let hasar = 0;
    if (d.completed) {
      const once = z.yildiz[d.level] ?? 0;
      app.db.run(`INSERT INTO zor_best(player_id, level, stars, score) VALUES(?, ?, ?, ?)
        ON CONFLICT(player_id, level) DO UPDATE SET stars = MAX(stars, excluded.stars), score = MAX(score, excluded.score)`, s.pid, d.level, d.stars, Math.round(d.score));
      if (once === 0) ver(app, s.pid, ZOR_YOL.ilkBitis, `zor:${d.level}:ilk`, `Zor Yol ${d.level}. bölüm: ilk bitiriş`);
      if (once < 3 && d.stars === 3) ver(app, s.pid, ZOR_YOL.ucYildiz, `zor:${d.level}:3`, `Zor Yol ${d.level}. bölüm: 3 yıldız`);
      const boss = HUMAN_JOURNEY.levels[d.level - 1]?.mechanic === 'boss';
      const v = sessizlikVurus(app, s.pid, app.player(s.pid).team_id, d.stars, boss, ZOR_YOL.sessizlikCarpan);
      hasar = v.hasar;
    }
    return { zor: zorDurum(app, s.pid), hasar };
  },
};
