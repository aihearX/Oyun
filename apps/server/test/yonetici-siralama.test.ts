import { afterEach, describe, expect, it } from 'vitest';
import { setup, run, type Env, type TC } from './helpers';
import { siralamaGoster } from '../src/codes';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS } from '../src/migrations';

let env: Env | undefined;
afterEach(async () => { await env?.close(); env = undefined; });
const board = (c: TC, b: string) => c.call('rank.board', { board: b as never, scope: 'herkes' as never }).then((r) => r.view);
const names = async (c: TC, b: string) => (await board(c, b)).rows.map((r) => r.name);

describe('yönetici hesabı sıralamada (2.1.2)', () => {
  it('yönetici varsayılan gizli; açılınca geçtiği bölümlerle görünür, kapatılınca yine gizli', async () => {
    env = await setup();
    const app = env.srv.app;
    const a = await env.connect('Ayşe'); const y = await env.connect('Ceo');
    await a.call('progress.submit', run(1, { stars: 3 }));
    // Ceo yönetici olmadan önce 2 bölüm geçer, sonra yönetici olur ve 3. bölümü geçer (o sırada sıralama kaydı tutulmaz)
    await y.call('progress.submit', run(1, { stars: 3 })); await y.call('progress.submit', run(2, { stars: 2 }));
    app.db.run('INSERT INTO player_flags(player_id, admin, admin_on, admin_at) VALUES(?, 1, 0, ?)', y.me!.id, env.clock.t);
    await y.call('progress.submit', run(3, { stars: 3 }));
    expect(await names(a, 'guc')).toEqual(['Ayşe']);

    expect(app.run(() => siralamaGoster(app, y.me!.id, true))).toBe(true);
    expect(app.run(() => siralamaGoster(app, y.me!.id, true))).toBe(false); // zaten açık
    const v = await board(a, 'guc');
    expect(v.rows.map((r) => r.name)).toEqual(['Ceo', 'Ayşe']);
    // 3 bölüm (8 yıldız) geri yazıldı: yönetici olduğu sürede geçtiği 3. bölüm de (gerçek ilerleme) sayılır
    const lv = app.db.all<{ level: number; stars: number }>('SELECT level, stars FROM rank_level WHERE player_id = ? ORDER BY level', y.me!.id);
    expect(lv).toEqual([{ level: 1, stars: 3 }, { level: 2, stars: 2 }, { level: 3, stars: 3 }]);
    // açıkken yeni koşular kaydedilir
    await y.call('progress.submit', run(4, { stars: 1 }));
    expect(app.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM rank_level WHERE player_id = ?', y.me!.id)!.n).toBe(4);

    expect(app.run(() => siralamaGoster(app, y.me!.id, false))).toBe(true);
    expect(await names(a, 'guc')).toEqual(['Ayşe']);
  });

  it('"her şey açık" modunda gerçek ilerlemenin ötesinde oynanan bölüm sayılmaz', async () => {
    env = await setup();
    const app = env.srv.app;
    const y = await env.connect('Ceo');
    await y.call('progress.submit', run(1, { stars: 3 }));
    app.db.run('INSERT INTO player_flags(player_id, admin, admin_on, admin_at) VALUES(?, 1, 1, ?)', y.me!.id, env.clock.t);
    app.run(() => siralamaGoster(app, y.me!.id, true));
    await y.call('progress.submit', run(12, { stars: 3 })); // kilitli bölüm (normal oyuncu oynayamaz)
    await y.call('progress.submit', run(2, { stars: 2 })); // sıradaki gerçek bölüm sayılır
    const lv = app.db.all<{ level: number }>('SELECT level FROM rank_level WHERE player_id = ? ORDER BY level', y.me!.id).map((r) => r.level);
    expect(lv).toEqual([1, 2]);
  });

  it('yönetici olmayan hesapta hata; göç eski veritabanına sütunu ekler', async () => {
    env = await setup();
    const app = env.srv.app;
    const a = await env.connect('Ayşe');
    expect(() => app.run(() => siralamaGoster(app, a.me!.id, true))).toThrow();
    const cols = app.db.all<{ name: string }>('PRAGMA table_info(player_flags)').map((c) => c.name);
    expect(cols).toContain('sirala');
    // eski şema (sütunsuz) üzerinde göç: sütun eklenir, mevcut yöneticiler gizli kalır
    const m = MIGRATIONS.find((x) => x.name === 'yonetici-siralama')!;
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE player_flags(player_id TEXT PRIMARY KEY, admin INTEGER NOT NULL DEFAULT 0, admin_on INTEGER NOT NULL DEFAULT 0, admin_at INTEGER)');
    db.exec("INSERT INTO player_flags(player_id, admin) VALUES('p1', 1)");
    m.up(db); m.up(db); // iki kez çalışsa da bozulmaz
    expect(db.prepare('SELECT sirala FROM player_flags').get()).toEqual({ sirala: 0 });
    const bos = new DatabaseSync(':memory:'); expect(() => m.up(bos)).not.toThrow(); // tablo yoksa dokunmaz
  });
});
