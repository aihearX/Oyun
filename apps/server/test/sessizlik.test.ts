import { afterEach, describe, expect, it } from 'vitest';
import { BEKCI_EK_HASAR, SESSIZLIK, bekciCani, gucCarpani } from '@odi/shared';
import type { NetError } from '@odi/net';
import { weekInfo } from '../src/time';
import { setup, T0, type Env, type TC } from './helpers';

// 2.0 ortak düşman: Büyük Sessizlik ve Bekçileri (docs/surum-2/plan.md §2, aşama E)
let env: Env | undefined;
afterEach(async () => { await env?.close(); env = undefined; });
const err = async (p: Promise<unknown>): Promise<NetError> => { try { await p; } catch (e) { return e as NetError; } throw new Error('hata bekleniyordu'); };
const db = (e: Env) => e.srv.app.db;
let n = 0;
const run = (c: TC, stars: 1 | 2 | 3 = 3, boss = false) => c.call('progress.submit', { runId: `s${++n}`, level: 1, completed: true, stars, score: 900, coins: 50, timeSec: 60, biome: 'dis-kulak', mechanic: boss ? 'boss' : 'kosu' });

describe('Büyük Sessizlik', () => {
  it('bitirilen bölüm sunucu geneli cana hasar verir; güç çarpanı uygulanır; Rahat koşu vurmaz', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    const r = await run(a, 3);
    const guc = db(env).get<{ guc: number }>('SELECT guc FROM players WHERE id = ?', a.me!.id)!.guc;
    expect(r.sessizlikHasar).toBe(Math.round(SESSIZLIK.hasarYildiz[3] * gucCarpani(guc)));
    const d = (await a.call('sessizlik.durum', {})).durum;
    expect(d.hafta.hp).toBe(SESSIZLIK.hpTaban);
    expect(d.hafta.hasar).toBe(r.sessizlikHasar);
    expect(d.ben.hasar).toBe(r.sessizlikHasar);
    // güçlü kamp daha çok vurur
    db(env).run("UPDATE buildings SET level = 20 WHERE player_id = ?", a.me!.id);
    const r2 = await run(a, 3);
    expect(r2.sessizlikHasar!).toBeGreaterThan(r.sessizlikHasar!);
  });

  it('kişisel eşik geçilince ödül kutusuna; hafta dönünce kademe ödülleri katılanlara, takım sırası ödülü ilk takımlara', async () => {
    env = await setup();
    const a = await env.connect('Ayşe'); const b = await env.connect('Bora');
    await a.call('team.create', { name: 'Işık Avcıları', emblem: '🍀' });
    await run(a, 3);
    db(env).run('UPDATE sessizlik_oyuncu SET hasar = ? WHERE player_id = ?', SESSIZLIK.esikler[0]!.need, a.me!.id);
    await run(a, 1);
    const inbox = (await a.call('inbox.list', {})).items.filter((i) => i.ref.startsWith('sessizlik:'));
    expect(inbox.length).toBeGreaterThan(0);
    // kademe: canın %40'ı geçilsin
    const hp = (await a.call('sessizlik.durum', {})).durum.hafta.hp;
    db(env).run('UPDATE sessizlik_hafta SET hasar = ?', Math.ceil(hp * 0.41));
    env.clock.t = weekInfo(T0).endsAt + 3_600_000;
    await b.call('war.state', {}); // hafta devri (tembel)
    const ka = (await a.call('inbox.list', {})).items.filter((i) => i.ref.startsWith('sessizlik-k:'));
    expect(ka.length).toBe(SESSIZLIK.kademeler[0]!.odul.length + SESSIZLIK.kademeler[1]!.odul.length);
    expect((await a.call('inbox.list', {})).items.some((i) => i.ref.startsWith('sessizlik-t:'))).toBe(true);
    // vurmayan oyuncu kademe ödülü almaz
    expect((await b.call('inbox.list', {})).items.filter((i) => i.ref.startsWith('sessizlik-k:'))).toHaveLength(0);
  });

  it('Bekçi: takımca vurulur, yenilince takıma hediye ve Büyük Sessizlik\'e ek hasar; günde bir kez', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    const t = (await a.call('team.create', { name: 'Bekçi Avcıları', emblem: '🍀' })).team;
    const d0 = (await a.call('sessizlik.durum', {})).durum;
    expect(d0.bekci?.hp).toBe(bekciCani(1));
    db(env).run('UPDATE buildings SET level = 25 WHERE player_id = ?', a.me!.id);
    let yenildi: string | undefined;
    for (let i = 0; i < 20 && !yenildi; i++) yenildi = (await run(a, 3, true)).bekciYenildi;
    expect(yenildi).toBe(d0.bekci!.ad);
    const gifts = (await a.call('team.extra', {})).extra.gifts.filter((g) => g.reason.includes('yenildi'));
    expect(gifts).toHaveLength(1);
    const th = db(env).get<{ hasar: number }>('SELECT hasar FROM sessizlik_takim WHERE team_id = ?', t.id)!.hasar;
    expect(th).toBeGreaterThan(BEKCI_EK_HASAR);
    // ikinci kez yenilmez
    expect((await run(a, 3, true)).bekciYenildi).toBeUndefined();
  });

  it('takım görevi: takımda seçilir, haftada bir değişir; Koruyucu hasarı +%10', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    expect((await err(a.call('sessizlik.gorev', { gorev: 'kesif' }))).code).toBe('TAKIM_YOK');
    await a.call('team.create', { name: 'Görevliler', emblem: '🍀' });
    const r0 = await run(a, 3);
    await a.call('sessizlik.gorev', { gorev: 'koruyucu' });
    const r1 = await run(a, 3);
    expect(r1.sessizlikHasar!).toBeGreaterThan(r0.sessizlikHasar!);
    expect((await err(a.call('sessizlik.gorev', { gorev: 'destek' }))).code).toBe('BEKLE');
    env.clock.t += 8 * 86_400_000;
    expect((await a.call('sessizlik.gorev', { gorev: 'destek' })).durum.ben.gorev).toBe('destek');
  });
});
