import { LEAGUE_GROUP_SIZE, USTA, leagueCuts, leagueRunPoints, type LeagueState, type LeagueTier, type UstaEsik, type UstaState } from '@odi/shared';
import type { App, Handlers } from './app';
import { dayKey } from './time';

/**
 * Lig puanı tekrar sınırı (karar 26, göç 6): bu lig haftasında bölüm başına yazılmış tam puanlı bitiriş sayısı.
 * Hafta kapanışında eski haftaların satırları silinir; hesap silinince oyuncunun satırları silinir (account-veri.ts).
 */
export const LEAGUE_RUNS_SCHEMA = `
CREATE TABLE IF NOT EXISTS league_level_runs(week TEXT NOT NULL, player_id TEXT NOT NULL, level INTEGER NOT NULL, full_runs INTEGER NOT NULL,
  PRIMARY KEY(week, player_id, level));
`;

export const TIERS: LeagueTier[] = ['bronz', 'gumus', 'altin', 'koklea'];
/** grup en çok 30 kişi; yükselme/düşme sınırları grup büyüklüğüne oranlı (leagueCuts, YN-086: 30'da 7/5) */
export const GROUP_SIZE = LEAGUE_GROUP_SIZE;

interface LRow { week: string; player_id: string; tier: LeagueTier; group_id: string; points: number; joined_at: number }

/** bu haftanın lig kaydı; yoksa aynı kademedeki ilk boş 30'luk gruba (katılım sırasıyla) yerleştirir */
export function ensureLeague(app: App, pid: string): LRow {
  const week = app.week().key;
  const have = app.db.get<LRow>('SELECT * FROM league WHERE week = ? AND player_id = ?', week, pid);
  if (have) return have;
  const tier = app.player(pid).league_tier;
  let g = app.db.get<{ id: string }>('SELECT id FROM league_groups WHERE week = ? AND tier = ? AND n < ? ORDER BY created_at, id LIMIT 1', week, tier, GROUP_SIZE);
  if (!g) {
    const count = app.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM league_groups WHERE week = ? AND tier = ?', week, tier)!.n;
    g = { id: `${week}:${tier}:${count + 1}` };
    app.db.run('INSERT INTO league_groups(id, week, tier, n, created_at) VALUES(?, ?, ?, 0, ?)', g.id, week, tier, app.now());
  }
  app.db.run('UPDATE league_groups SET n = n + 1 WHERE id = ?', g.id);
  app.db.run('INSERT INTO league(week, player_id, tier, group_id, points, joined_at) VALUES(?, ?, ?, ?, 0, ?)', week, pid, tier, g.id, app.now());
  return app.db.get<LRow>('SELECT * FROM league WHERE week = ? AND player_id = ?', week, pid)!;
}

/**
 * Bu koşunun lig puanı (sunucu tek doğru kaynak): bölüm bu hafta LEAGUE_FULL_RUNS_PER_LEVEL kez tam puanla bitirildiyse
 * LEAGUE_REPLAY_POINTS, değilse `full` (leaguePointsFor; yarış derecesi dahil). Tam puan yazan bitiriş sayaca eklenir.
 */
export function leaguePointsForRun(app: App, pid: string, level: number, completed: boolean, full: number): { points: number; replay: boolean } {
  if (!completed) return leagueRunPoints(full, false, 0);
  const week = app.week().key;
  const before = app.db.get<{ n: number }>('SELECT full_runs AS n FROM league_level_runs WHERE week = ? AND player_id = ? AND level = ?', week, pid, level)?.n ?? 0;
  const r = leagueRunPoints(full, true, before);
  if (!r.replay) {
    app.db.run(`INSERT INTO league_level_runs(week, player_id, level, full_runs) VALUES(?, ?, ?, 1)
      ON CONFLICT(week, player_id, level) DO UPDATE SET full_runs = full_runs + 1`, week, pid, level);
  }
  return r;
}

/** lig puanı yazar; geçilen Usta Sandığı eşiklerinin hızlandırıcılarını verir (dönüş: bu yazışla verilen eşikler) */
export function addLeaguePoints(app: App, pid: string, pts: number): UstaEsik[] {
  const r = ensureLeague(app, pid);
  app.db.run('UPDATE league SET points = points + ? WHERE week = ? AND player_id = ?', pts, r.week, pid);
  return ustaVer(app, pid, r.week, r.points + pts);
}

// ------------------------------------------------------------------ Usta Sandığı (1.3.0; kurallar @odi/shared USTA)
/** eşik kaydı: camp_unlocks `usta:<hafta>:<sıra>` (her eşik haftada bir kez; göç gerekmez, hesap silinince satırlar gider) */
const ustaRef = (week: string, i: number) => `usta:${week}:${i}`;
function ustaVer(app: App, pid: string, week: string, points: number): UstaEsik[] {
  const out: UstaEsik[] = [];
  USTA.esikler.forEach((e, i) => {
    if (points < e.need) return;
    if (app.db.run('INSERT OR IGNORE INTO camp_unlocks(player_id, ref, at) VALUES(?, ?, ?)', pid, ustaRef(week, i), app.now()) === 0) return;
    if (e.m5) app.addCurrency(pid, 'm5', e.m5);
    if (e.m60) app.addCurrency(pid, 'm60', e.m60);
    out.push(e);
  });
  return out;
}
/** lig kademesinin inşaat süresi indirimi (yüzde; inşaat başlarken uygulanır) */
export const ustaIndirim = (app: App, pid: string): number => USTA.ligIndirim[app.player(pid).league_tier] ?? 0;
/** bugün Kamp XP vermiş rekor sayısı (daily `rekor`) */
export const REKOR_GUNLUK = 'rekor';
export function ustaState(app: App, pid: string): UstaState {
  const w = app.week();
  const points = app.db.get<{ points: number }>('SELECT points FROM league WHERE week = ? AND player_id = ?', w.key, pid)?.points ?? 0;
  const verilen = app.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM camp_unlocks WHERE player_id = ? AND ref LIKE ?", pid, `usta:${w.key}:%`)?.n ?? 0;
  const tier = app.player(pid).league_tier;
  return { week: w.key, endsAt: w.endsAt, points, verilen, tier, indirimPct: USTA.ligIndirim[tier] ?? 0, rekorBugun: app.dailyCount(pid, dayKey(app.now()), REKOR_GUNLUK) };
}

const groupRows = (app: App, groupId: string) =>
  app.db.all<LRow & { name: string; color: number }>('SELECT l.*, p.name, p.color FROM league l JOIN players p ON p.id = l.player_id WHERE l.group_id = ? ORDER BY l.points DESC, l.joined_at ASC', groupId);

export function leagueState(app: App, pid: string): LeagueState {
  const me = ensureLeague(app, pid);
  const rows = groupRows(app, me.group_id);
  const w = app.week();
  const cut = leagueCuts(rows.length);
  return {
    tier: me.tier, week: w.key, endsAt: w.endsAt,
    rank: rows.findIndex((r) => r.player_id === pid) + 1,
    points: rows.find((r) => r.player_id === pid)?.points ?? 0,
    group: rows.map((r) => ({ id: r.player_id, name: r.name, color: r.color, points: r.points })),
    promoteTop: cut.up, demoteBottom: cut.down,
  };
}

/** hafta kapanışı: her grupta ilk ⌈n × 7/30⌉ bir üst kademeye, son ⌈n × 5/30⌉ (yükselenlerden ayrık) bir alta (leagueCuts) */
export function leagueRollover(app: App, oldWeek: string): void {
  // tekrar sınırı haftalıktır: yalnız bu haftanın sayaçları kalır
  app.db.run('DELETE FROM league_level_runs WHERE week <> ?', app.week().key);
  const groups = app.db.all<{ id: string }>('SELECT id FROM league_groups WHERE week = ?', oldWeek);
  for (const g of groups) {
    const rows = groupRows(app, g.id);
    const n = rows.length; const { up, down } = leagueCuts(n);
    rows.forEach((r, i) => {
      const ti = TIERS.indexOf(r.tier);
      let next = ti;
      if (i < up) next = Math.min(TIERS.length - 1, ti + 1);
      else if (i >= Math.max(up, n - down)) next = Math.max(0, ti - 1);
      if (next !== ti) app.db.run('UPDATE players SET league_tier = ? WHERE id = ?', TIERS[next]!, r.player_id);
    });
  }
}

export const leagueHandlers: Handlers = {
  'league.state': (app, s) => ({ league: leagueState(app, s.pid) }),
};
