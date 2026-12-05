import { afterEach, describe, expect, it } from 'vitest';
import { GUNUN_BOLUMU, ZOR_YOL } from '@odi/shared';
import { generateLevel, DEFAULT_PROFILE } from '@odi/level-gen';
import type { NetError } from '@odi/net';
import { setup, type Env, type TC } from './helpers';

// 2.0 Zor Yol ve Günün Bölümü (docs/surum-2/plan.md §3, aşama F)
let env: Env | undefined;
afterEach(async () => { await env?.close(); env = undefined; });
const err = async (p: Promise<unknown>): Promise<NetError> => { try { await p; } catch (e) { return e as NetError; } throw new Error('hata bekleniyordu'); };
let n = 0;
const zor = (c: TC, level: number, stars: number) => c.call('zor.submit', { runId: `z${++n}`, level, completed: stars > 0, stars, score: 1000, timeSec: 60 });

describe('Zor Yol', () => {
  it('üretici: aynı bölümün zor hâli ayrı kimlikli, gece kipinde, Zor Yol girişiyle', () => {
    const a = generateLevel('insan', 5, DEFAULT_PROFILE, 0); const b = generateLevel('insan', 5, DEFAULT_PROFILE, 0, { zor: true });
    expect(b.id).toBe(`${a.id}-zor`);
    expect(b.zor).toBe(true);
    expect(b.modifiers).toContain('gece');
    expect(b.intro).toContain('Zor Yol');
  });

  it('yıldız kapısı: normal yolda 3 yıldız ve önceki Zor Yol bölümü; ilk bitiriş ve 3 yıldız ödülü bir kez', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    const db = env.srv.app.db;
    expect((await err(zor(a, 1, 3))).code).toBe('KILIT');
    db.run('INSERT INTO level_best(player_id, level, stars, score) VALUES(?, 1, 3, 900), (?, 2, 3, 900)', a.me!.id, a.me!.id);
    expect((await err(zor(a, 2, 3))).code).toBe('KILIT'); // önce Zor Yol 1
    const r1 = await zor(a, 1, 2);
    expect(r1.zor.yildiz[1]).toBe(2);
    expect(r1.hasar).toBeGreaterThan(0);
    let inbox = (await a.call('inbox.list', {})).items.filter((i) => i.ref.startsWith('zor:1'));
    expect(inbox.length).toBe(ZOR_YOL.ilkBitis.length);
    await zor(a, 1, 3);
    await zor(a, 1, 3);
    inbox = (await a.call('inbox.list', {})).items.filter((i) => i.ref.startsWith('zor:1'));
    expect(inbox.length).toBe(ZOR_YOL.ilkBitis.length + ZOR_YOL.ucYildiz.length);
    const r2 = await zor(a, 2, 1);
    expect(r2.zor.toplam).toBe(4);
  });
});

describe('Günün Bölümü', () => {
  it('günün ilk denemesi Ses Taşı ve yoldaş parçası verir; ikinci deneme vermez', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    env.srv.app.db.run('UPDATE players SET highest = 40 WHERE id = ?', a.me!.id);
    const run = (s: number) => a.call('challenge.submit', { runId: `c${++n}`, completed: true, stars: 3, score: s, timeSec: 60 });
    await run(500); await run(700);
    const inbox = (await a.call('inbox.list', {})).items.filter((i) => i.ref.startsWith('gunun-bolumu:'));
    expect(inbox.map((i) => [i.kind, i.amount])).toEqual(GUNUN_BOLUMU.odul.map((o) => [o.kind, o.amount]));
    const y = await a.call('arastirma.durum', {});
    expect(y.yoldaslar.reduce((t, x) => t + x.parca, 0)).toBe(GUNUN_BOLUMU.parca);
  });
});
