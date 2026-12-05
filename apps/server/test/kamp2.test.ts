import { afterEach, describe, expect, it } from 'vitest';
import { GUNLUK_OZ, KALICI_USTA, TEKRAR_TAS, binaEtki, binaGucu, buildCost2, gucArtisi, kampGucu, type BuildingId, type CampState } from '@odi/shared';
import type { NetError } from '@odi/net';
import { setup, type Env, type TC } from './helpers';

// Kamp 2.0 ekonomisi (docs/surum-2/plan.md §1): 30 seviye, malzemeler, ikinci usta, tavansız etkiler, güç
let env: Env | undefined;
afterEach(async () => { await env?.close(); env = undefined; });
const err = async (p: Promise<unknown>): Promise<NetError> => { try { await p; } catch (e) { return e as NetError; } throw new Error('hata bekleniyordu'); };
const b = (camp: CampState, id: string) => camp.buildings.find((x) => x.id === id)!;
const db = (e: Env) => e.srv.app.db;
function cuzdan(e: Env, c: TC, w: { jeton?: number; ses?: number; oz?: number }) {
  db(e).run('UPDATE players SET jeton = ?, ses_tasi = ?, isik_ozu = ? WHERE id = ?', w.jeton ?? 0, w.ses ?? 0, w.oz ?? 0, c.me!.id);
}
function seviye(e: Env, c: TC, levels: Partial<Record<BuildingId, number>>) {
  for (const [id, l] of Object.entries(levels)) db(e).run('UPDATE buildings SET level = ? WHERE player_id = ? AND id = ?', l, c.me!.id, id);
}
const run = (c: TC, level: number, runId: string) => c.call('progress.submit', { runId, level, completed: true, stars: 3, score: 1000, coins: 100, timeSec: 60, biome: 'dis-kulak', mechanic: 'kosu' });

describe('Kamp 2.0 bedel eğrisi', () => {
  it('Sv 1-10 1.3 ile aynı; Sv 11+ Ses Taşı, Sv 21+ Işık Özü ister; süre ve taş her seviyede artar', () => {
    expect(buildCost2('laboratuvar', 5)).toMatchObject({ jeton: 1703, sesTasi: 0, isikOzu: 0 });
    expect(buildCost2('laboratuvar', 10).sesTasi).toBe(0);
    expect(buildCost2('laboratuvar', 11).sesTasi).toBeGreaterThan(0);
    expect(buildCost2('laboratuvar', 20).isikOzu).toBe(0);
    expect(buildCost2('laboratuvar', 21).isikOzu).toBeGreaterThan(0);
    for (let L = 2; L <= 30; L++) {
      expect(buildCost2('depo', L).seconds).toBeGreaterThan(buildCost2('depo', L - 1).seconds);
      expect(buildCost2('depo', L).jeton).toBeGreaterThan(buildCost2('depo', L - 1).jeton);
      expect(buildCost2('merkez', L).seconds).toBeGreaterThan(buildCost2('depo', L).seconds);
    }
    // en uzun inşaat birkaç gün (aylar süren büyüme), ama bir haftayı geçmez
    expect(buildCost2('merkez', 30).seconds / 86_400).toBeGreaterThan(2);
    expect(buildCost2('merkez', 30).seconds / 86_400).toBeLessThan(7);
  });

  it('etkiler Sv 15 sonrası da artar, Sv 1-15 1.3 ile aynı; her yükseltme güç verir', () => {
    expect(binaEtki.laboratuvar(15)).toBe(45);
    expect(binaEtki.laboratuvar(16)).toBeGreaterThan(45);
    expect(binaEtki.atolye(30)).toBeLessThan(100);
    expect(binaEtki.depoJeton(10)).toBe(200);
    expect(binaEtki.depoTas(9)).toBe(0);
    expect(binaEtki.depoTas(10)).toBeGreaterThan(0);
    expect(binaEtki.depoOz(20)).toBeGreaterThan(0);
    for (let L = 1; L <= 30; L++) expect(gucArtisi('kule', L)).toBeGreaterThan(0);
    expect(Math.abs(binaGucu('merkez', 10) - 2 * binaGucu('kule', 10))).toBeLessThanOrEqual(1);
    expect(kampGucu({ merkez: 1, depo: 2 })).toBe(binaGucu('merkez', 1) + binaGucu('depo', 2));
  });
});

describe('Kamp 2.0 sunucu', () => {
  it('Sv 11 yükseltmesi Ses Taşı ister; yetmezse hiçbir şey düşmez; yetince malzeme ve jeton düşer', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    seviye(env, a, { merkez: 11, laboratuvar: 10 });
    const c = buildCost2('laboratuvar', 11);
    cuzdan(env, a, { jeton: c.jeton + 50, ses: c.sesTasi - 1 });
    const e = await err(a.call('camp.upgrade', { id: 'laboratuvar' }));
    expect(e.code).toBe('YETERSIZ');
    expect(e.message).toContain('Ses Taşı');
    expect((await a.call('wallet.get', {})).wallet).toMatchObject({ jeton: c.jeton + 50, sesTasi: c.sesTasi - 1 });
    cuzdan(env, a, { jeton: c.jeton + 50, ses: c.sesTasi + 3 });
    const r = await a.call('camp.upgrade', { id: 'laboratuvar' });
    expect(b(r.camp, 'laboratuvar').upgradingTo).toBe(11);
    expect(r.wallet).toMatchObject({ jeton: 50, sesTasi: 3 });
    expect(r.camp.guc).toBe(kampGucu(Object.fromEntries(r.camp.buildings.map((x) => [x.id, x.level]))));
  });

  it('ikinci usta: aynı anda iki inşaat, üçüncüsü sıraya; süresi dolunca tek usta; sıradan çıkarınca malzeme geri', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    seviye(env, a, { merkez: 12, laboratuvar: 10, kule: 10, depo: 10 });
    cuzdan(env, a, { jeton: 500_000, ses: 5000 });
    // ikinci usta yok: tek inşaat
    await a.call('camp.upgrade', { id: 'laboratuvar' });
    expect((await err(a.call('camp.upgrade', { id: 'kule' }))).code).toBe('MESGUL');
    // ikinci usta (süreli)
    db(env).run('UPDATE players SET usta2_until = ? WHERE id = ?', env.clock.t + 86_400_000, a.me!.id);
    const two = await a.call('camp.upgrade', { id: 'kule' });
    expect(two.camp.ustaSayisi).toBe(2);
    expect(two.camp.buildings.filter((x) => x.upgradingTo)).toHaveLength(2);
    expect((await err(a.call('camp.upgrade', { id: 'depo' }))).code).toBe('MESGUL');
    // üçüncüsü sıraya: malzemesi peşin
    const before = (await a.call('wallet.get', {})).wallet;
    const q = await a.call('camp.queue', { id: 'depo' });
    expect(q.started).toBe(false);
    expect(q.camp.queued).toMatchObject({ id: 'depo', toLevel: 11, sesTasi: buildCost2('depo', 11).sesTasi });
    const un = await a.call('camp.unqueue', {});
    expect(un.wallet).toMatchObject({ jeton: before.jeton, sesTasi: before.sesTasi });
    // kalıcı usta da 2 sayılır; süresi geçmiş usta 1
    db(env).run('UPDATE players SET usta2_until = ? WHERE id = ?', KALICI_USTA, a.me!.id);
    expect((await a.call('camp.state', {})).camp.ustaSayisi).toBe(2);
    db(env).run('UPDATE players SET usta2_until = ? WHERE id = ?', env.clock.t - 1, a.me!.id);
    expect((await a.call('camp.state', {})).camp.ustaSayisi).toBe(1);
  });

  it('eski istemci (campV < 4) ikinci ustayı kullanamaz ve 2.0 alanlarını almaz', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    seviye(env, a, { merkez: 5, laboratuvar: 2, kule: 2 });
    cuzdan(env, a, { jeton: 500_000 });
    db(env).run('UPDATE players SET usta2_until = ? WHERE id = ?', KALICI_USTA, a.me!.id);
    env.srv.app.online.get(a.me!.id)!.campV = 3;
    await a.call('camp.upgrade', { id: 'laboratuvar' });
    expect((await err(a.call('camp.upgrade', { id: 'kule' }))).code).toBe('MESGUL');
    const st = (await a.call('camp.state', {})).camp;
    expect(st.ustaSayisi).toBeUndefined();
    expect(st.guc).toBeUndefined();
  });

  it('Kulak Deposu Sv 10+ Ses Taşı üretir; kesir sonraki toplamaya kalır', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    seviye(env, a, { depo: 12 });
    db(env).run('UPDATE players SET depot_at = ? WHERE id = ?', env.clock.t, a.me!.id);
    env.clock.t += 3_600_000; // 1 saat
    const r = await a.call('camp.collect', {});
    expect(r.collected).toBe(binaEtki.depoJeton(12));
    const saatlik = binaEtki.depoTas(12);
    expect(r.sesTasi ?? 0).toBe(Math.floor(saatlik));
    env.clock.t += 3_600_000;
    const r2 = await a.call('camp.collect', {});
    expect((r.sesTasi ?? 0) + (r2.sesTasi ?? 0)).toBe(Math.floor(2 * saatlik));
  });

  it('bölüm bitirişi: bir bina Sv 10 olunca Ses Taşı (günde sınırlı), Sv 20 olunca günün ilk bitirişi Işık Özü', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    db(env).run('UPDATE players SET highest = 40 WHERE id = ?', a.me!.id);
    const r0 = await run(a, 1, 'r0');
    expect(r0.sesTasi).toBeUndefined();
    seviye(env, a, { depo: 20 });
    let tas = 0; let oz = 0;
    for (let i = 1; i <= 10; i++) { const r = await run(a, 1, `r${i}`); tas += r.sesTasi ?? 0; oz += r.isikOzu ?? 0; }
    expect(tas).toBe(TEKRAR_TAS.gunluk);
    expect(oz).toBe(GUNLUK_OZ.adet);
    // aynı koşu iki kez gönderilirse iki kez vermez
    const again = await run(a, 1, 'r1');
    expect((await a.call('wallet.get', {})).wallet).toMatchObject({ sesTasi: TEKRAR_TAS.gunluk, isikOzu: GUNLUK_OZ.adet });
    expect(again.sesTasi ?? 0).toBe(TEKRAR_TAS.adet);
  });
});
