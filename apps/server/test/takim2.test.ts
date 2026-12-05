import { afterEach, describe, expect, it } from 'vitest';
import { MALZEME_ISTEK, TAKIM_MAGAZA, TP, binaEtki, buildCost2, kuleBedeli, kuleEtki, takimUyeSiniri } from '@odi/shared';
import type { NetError } from '@odi/net';
import { teamXpFor } from '../src/teamextra';
import { setup, type Env, type TC } from './helpers';

// 2.0 Takım çekirdeği (docs/surum-2/plan.md §2, aşama D)
let env: Env | undefined;
afterEach(async () => { await env?.close(); env = undefined; });
const err = async (p: Promise<unknown>): Promise<NetError> => { try { await p; } catch (e) { return e as NetError; } throw new Error('hata bekleniyordu'); };
const db = (e: Env) => e.srv.app.db;
async function takim(e: Env, n = 2): Promise<{ list: TC[]; teamId: string }> {
  const list: TC[] = [];
  for (let i = 0; i < n; i++) list.push(await e.connect(`Oyuncu${i}`));
  const t = (await list[0]!.call('team.create', { name: 'Işık Takımı', emblem: '🍀' })).team;
  for (const c of list.slice(1)) await c.call('team.join', { teamId: t.id });
  return { list, teamId: t.id };
}
const takimSv = (e: Env, teamId: string, sv: number) => db(e).run('UPDATE teams SET xp = ? WHERE id = ?', teamXpFor(sv), teamId);
const puan = (e: Env, c: TC, n: number) => db(e).run('UPDATE players SET takim_puani = ? WHERE id = ?', n, c.me!.id);

describe('Takım 2.0', () => {
  it('kamp inşaatına yardım Takım Puanı ve takım XP verir', async () => {
    env = await setup();
    const { list: [a, b], teamId } = await takim(env);
    db(env).run('UPDATE players SET jeton = 100000 WHERE id = ?', a!.me!.id);
    await a!.call('camp.upgrade', { id: 'laboratuvar' });
    await a!.call('camp.help.request', { id: 'laboratuvar' });
    const xp0 = env.srv.app.team(teamId)!.xp;
    await b!.call('team.camp.help', { playerId: a!.me!.id, building: 'laboratuvar' });
    const d = (await b!.call('takim2.durum', {})).durum;
    expect(d.puan).toBe(TP.yardim);
    expect(env.srv.app.team(teamId)!.xp).toBeGreaterThan(xp0);
  });

  it('Takım Mağazası: puanla alınır, raf takım seviyesiyle açılır, haftalık sınır; parayla puan alınmaz', async () => {
    env = await setup();
    const { list: [a], teamId } = await takim(env, 1);
    const tas = TAKIM_MAGAZA.find((u) => u.id === 'tm-tas-100')!; const parca = TAKIM_MAGAZA.find((u) => u.id === 'tm-parca-5')!;
    expect((await err(a!.call('takim2.magaza.al', { urun: tas.id }))).code).toBe('YETERSIZ');
    puan(env, a!, 10_000);
    const r = await a!.call('takim2.magaza.al', { urun: tas.id });
    expect(r.wallet.sesTasi).toBe(100);
    expect(r.durum.puan).toBe(10_000 - tas.fiyat);
    for (let i = 1; i < tas.haftalik; i++) await a!.call('takim2.magaza.al', { urun: tas.id });
    expect((await err(a!.call('takim2.magaza.al', { urun: tas.id }))).code).toBe('SINIR');
    // 2. raf takım Sv 3
    expect((await err(a!.call('takim2.magaza.al', { urun: parca.id, yoldas: 'bas' }))).code).toBe('SART');
    takimSv(env, teamId, 3);
    await a!.call('takim2.magaza.al', { urun: parca.id, yoldas: 'bas' });
    const y = await a!.call('arastirma.durum', {});
    expect(y.yoldaslar.find((x) => x.id === 'bas')?.parca).toBe(5);
    // bir sonraki hafta sınır yenilenir
    env.clock.t += 7 * 86_400_000;
    await a!.call('takim2.magaza.al', { urun: tas.id });
  });

  it('Işık Kulesi: takımca bağış, seviye atlayınca herkese depo ve inşaat etkisi; seviye kapısı', async () => {
    env = await setup();
    const { list: [a, b], teamId } = await takim(env);
    const need = kuleBedeli(1);
    db(env).run('UPDATE players SET jeton = ? WHERE id = ?', need.jeton, a!.me!.id);
    db(env).run('UPDATE players SET jeton = ? WHERE id = ?', need.jeton, b!.me!.id);
    await a!.call('takim2.kule.bagis', { jeton: Math.floor(need.jeton / 2) });
    const r = await b!.call('takim2.kule.bagis', { jeton: need.jeton });
    expect(r.durum.kule.level).toBe(1);
    expect(r.wallet.jeton).toBe(need.jeton - (need.jeton - Math.floor(need.jeton / 2)));
    expect(r.durum.puan).toBeGreaterThan(0);
    // etkiler: depo +%1, inşaat −%1
    db(env).run("UPDATE buildings SET level = 5 WHERE player_id = ? AND id = 'depo'", a!.me!.id);
    db(env).run('UPDATE players SET depot_at = ? WHERE id = ?', env.clock.t, a!.me!.id);
    env.clock.t += 3_600_000;
    expect((await a!.call('camp.collect', {})).collected).toBe(Math.floor(binaEtki.depoJeton(5) * (1 + kuleEtki(1).depo / 100)));
    db(env).run('UPDATE players SET jeton = 100000 WHERE id = ?', a!.me!.id);
    const up = await a!.call('camp.upgrade', { id: 'laboratuvar' });
    const bl = up.camp.buildings.find((x) => x.id === 'laboratuvar')!;
    expect((bl.endsAt! - bl.startedAt!) / 1000).toBe(Math.round(buildCost2('laboratuvar', 1).seconds * 0.99));
    // Sv 6 takım Sv 5 ister
    db(env).run('UPDATE teams SET kule_level = 5 WHERE id = ?', teamId);
    expect((await err(a!.call('takim2.kule.bagis', { jeton: 100 }))).code).toBe('SART');
  });

  it('malzeme isteği: takım arkadaşı gönderir, veren Takım Puanı alır; kendi isteğine gönderilemez; günlük sınır', async () => {
    env = await setup();
    const { list: [a, b] } = await takim(env);
    db(env).run('UPDATE players SET ses_tasi = 500 WHERE id = ?', b!.me!.id);
    const r = await a!.call('takim2.malzeme.iste', { kind: 'sesTasi', need: 40 });
    const ist = r.durum.istekler[0]!;
    expect(ist.need).toBe(40);
    expect((await err(a!.call('takim2.malzeme.iste', { kind: 'sesTasi', need: 10 }))).code).toBe('DOLU');
    expect((await err(a!.call('takim2.malzeme.ver', { istekId: ist.id, n: 5 }))).code).toBe('GECERSIZ');
    const v = await b!.call('takim2.malzeme.ver', { istekId: ist.id, n: 50 });
    expect(v.wallet.sesTasi).toBe(500 - MALZEME_ISTEK.verTas);
    expect(v.durum.puan).toBe(Math.floor(MALZEME_ISTEK.verTas / 2) * TP.malzemeTas2);
    expect((await a!.call('wallet.get', {})).wallet.sesTasi).toBe(MALZEME_ISTEK.verTas);
  });

  it('teknoloji: yeni teknoloji takım seviyesiyle, Sv 11+ takım Sv 6 ile açılır; bağış Takım Puanı verir', async () => {
    env = await setup();
    const { list: [a], teamId } = await takim(env, 1);
    db(env).run('UPDATE players SET jeton = 10000000 WHERE id = ?', a!.me!.id);
    expect((await err(a!.call('team.donate', { tech: 'depo', jeton: 1000 }))).code).toBe('SART');
    takimSv(env, teamId, 2);
    await a!.call('team.donate', { tech: 'depo', jeton: 1000 });
    // Sv 10'a kadar dolar, Sv 11 takım Sv 6 ister: bağış tavanda durur
    let r = await a!.call('team.donate', { tech: 'jeton', jeton: 1_000_000 });
    for (let i = 0; i < 4 && r.extra.tech.find((x) => x.id === 'jeton')!.level < 10; i++) r = await a!.call('team.donate', { tech: 'jeton', jeton: 1_000_000 });
    expect(r.extra.tech.find((x) => x.id === 'jeton')!.level).toBe(10);
    takimSv(env, teamId, 2); // bağışların XP'si takımı yükseltmiş olabilir: kapıyı sınamak için Sv 2'ye çek
    expect((await err(a!.call('team.donate', { tech: 'jeton', jeton: 1000 }))).code).toBe('SART');
    expect((await a!.call('takim2.durum', {})).durum.puan).toBeGreaterThan(0);
  });

  it('üye sınırı takım seviyesiyle büyür', async () => {
    env = await setup();
    const { list: [a], teamId } = await takim(env, 1);
    expect((await a!.call('takim2.durum', {})).durum.uyeSiniri).toBe(30);
    takimSv(env, teamId, 9);
    expect((await a!.call('takim2.durum', {})).durum.uyeSiniri).toBe(takimUyeSiniri(9));
    expect(takimUyeSiniri(9)).toBeGreaterThan(30);
  });
});
