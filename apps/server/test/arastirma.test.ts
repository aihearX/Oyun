import { afterEach, describe, expect, it } from 'vitest';
import { ARASTIRMALAR, GUNLUK_PARCA, YILDIZ_PARCA, arastirmaBedeli, arastirmaById, arastirmaGucu, binaEtki, buildCost2, yoldasGucu, type BuildingId } from '@odi/shared';
import type { NetError } from '@odi/net';
import { setup, type Env, type TC } from './helpers';

// 2.0 Araştırma ve Yoldaşlar (docs/surum-2/plan.md §1, aşama C)
let env: Env | undefined;
afterEach(async () => { await env?.close(); env = undefined; });
const err = async (p: Promise<unknown>): Promise<NetError> => { try { await p; } catch (e) { return e as NetError; } throw new Error('hata bekleniyordu'); };
const db = (e: Env) => e.srv.app.db;
function cuzdan(e: Env, c: TC, w: { jeton?: number; ses?: number; oz?: number; kristal?: number }) {
  db(e).run('UPDATE players SET jeton = ?, ses_tasi = ?, isik_ozu = ?, kristal = ? WHERE id = ?', w.jeton ?? 0, w.ses ?? 0, w.oz ?? 0, w.kristal ?? 0, c.me!.id);
}
function seviye(e: Env, c: TC, levels: Partial<Record<BuildingId, number>>) {
  for (const [id, l] of Object.entries(levels)) db(e).run('UPDATE buildings SET level = ? WHERE player_id = ? AND id = ?', l, c.me!.id, id);
}
const run = (c: TC, level: number, runId: string) => c.call('progress.submit', { runId, level, completed: true, stars: 3, score: 1000, coins: 100, timeSec: 60, biome: 'dis-kulak', mechanic: 'kosu' });

describe('Araştırma', () => {
  it('kurallar: her düğümün etkisi, bedeli ve süresi seviyeyle artar; açılış şartları mevcut düğümlere bağlı', () => {
    for (const d of ARASTIRMALAR) {
      if (d.once) expect(arastirmaById(d.once.id)).toBeDefined();
      for (let L = 2; L <= d.maxLevel; L++) {
        expect(arastirmaBedeli(d, L).seconds).toBeGreaterThan(arastirmaBedeli(d, L - 1).seconds);
        expect(arastirmaGucu(d, L)).toBeGreaterThan(arastirmaGucu(d, L - 1));
      }
    }
  });

  it('Odyometri Odası şartı, bedel, tek kuyruk; süre dolunca seviye ve güç gelir; etkisi bölüm jetonuna ve depoya eklenir', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    const d = arastirmaById('depo-verimi')!;
    cuzdan(env, a, { jeton: 100_000 });
    seviye(env, a, { laboratuvar: 0 });
    expect((await err(a.call('arastirma.baslat', { id: 'depo-verimi' }))).code).toBe('SART');
    seviye(env, a, { laboratuvar: 5, depo: 5 });
    expect((await err(a.call('arastirma.baslat', { id: 'nota-avcisi' }))).message).toContain('Depo Verimi');
    const r = await a.call('arastirma.baslat', { id: 'depo-verimi' });
    expect(r.arastirma.suren).toMatchObject({ id: 'depo-verimi', toLevel: 1 });
    expect(r.wallet.jeton).toBe(100_000 - arastirmaBedeli(d, 1).jeton);
    expect((await err(a.call('arastirma.baslat', { id: 'kalkan-ayari' }))).code).toBe('MESGUL');
    env.clock.t += arastirmaBedeli(d, 1).seconds * 1000 + 10;
    const st = (await a.call('camp.state', {})).camp;
    expect(st.gucDokumu?.arastirma).toBe(arastirmaGucu(d, 1));
    expect(st.etkiler?.depoJeton).toBe(d.seviyeBasi);
    // depo üretimi araştırma etkisiyle artar
    db(env).run('UPDATE players SET depot_at = ? WHERE id = ?', env.clock.t, a.me!.id);
    env.clock.t += 3_600_000;
    const c = await a.call('camp.collect', {});
    expect(c.collected).toBe(Math.floor(binaEtki.depoJeton(5) * (1 + d.seviyeBasi / 100)));
  });

  it('kristal ve hızlandırıcıyla hızlanır', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    seviye(env, a, { laboratuvar: 3 });
    cuzdan(env, a, { jeton: 50_000, kristal: 10_000 });
    await a.call('arastirma.baslat', { id: 'kalkan-ayari' });
    const r = await a.call('arastirma.hizlandir', { item: 'kristal' });
    expect(r.arastirma.suren).toBeNull();
    expect(r.arastirma.levels['kalkan-ayari']).toBe(1);
    expect((await a.call('me.bonuses', {})).shieldChancePct).toBe(1);
  });

  it('Tutumlu İnşaat inşaat jetonunu, Hızlı Usta süresini azaltır', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    seviye(env, a, { merkez: 3, laboratuvar: 2 });
    db(env).run("INSERT INTO arastirma(player_id, id, level) VALUES(?, 'tutumlu-insaat', 10), (?, 'hizli-usta', 10)", a.me!.id, a.me!.id);
    cuzdan(env, a, { jeton: 100_000 });
    const r = await a.call('camp.upgrade', { id: 'laboratuvar' });
    const c = buildCost2('laboratuvar', 3);
    expect(r.wallet.jeton).toBe(100_000 - Math.round(c.jeton * (1 - 15 / 100)));
    const b = r.camp.buildings.find((x) => x.id === 'laboratuvar')!;
    expect((b.endsAt! - b.startedAt!) / 1000).toBe(Math.round(c.seconds * (1 - 15 / 100)));
  });
});

describe('Yoldaşlar', () => {
  it('günün ilk bitirişi günün yoldaşından parça verir (günde bir kez); parça yetince yıldız, güç ve etki', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    db(env).run('UPDATE players SET highest = 40 WHERE id = ?', a.me!.id);
    const r1 = await run(a, 5, 'y1');
    expect(r1.yoldasParca?.parca).toBe(GUNLUK_PARCA);
    const r2 = await run(a, 5, 'y2');
    expect(r2.yoldasParca).toBeUndefined();
    // yetersiz parça
    const id = r1.yoldasParca!.id;
    expect((await err(a.call('yoldas.yildiz', { id }))).code).toBe('YETERSIZ');
    db(env).run('UPDATE yoldas SET parca = ? WHERE player_id = ? AND id = ?', YILDIZ_PARCA[0] + 3, a.me!.id, id);
    const y = await a.call('yoldas.yildiz', { id });
    expect(y.yoldaslar.find((x) => x.id === id)).toMatchObject({ yildiz: 1, parca: 3 });
    expect(y.guc.yoldas).toBe(yoldasGucu(1));
    const st = (await a.call('camp.state', {})).camp;
    expect(st.guc).toBe((st.gucDokumu?.bina ?? 0) + yoldasGucu(1));
  });

  it('Fısıltı bölüm jetonunu artırır ve jeton dökümünde ayrı satırdır', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    db(env).run('UPDATE players SET highest = 40 WHERE id = ?', a.me!.id);
    db(env).run("INSERT INTO yoldas(player_id, id, parca, yildiz) VALUES(?, 'fisilti', 0, 5)", a.me!.id);
    seviye(env, a, { laboratuvar: 0, kule: 0 });
    const r = await run(a, 5, 'f1');
    expect(r.jeton).toBe(Math.round(100 * 1.15));
    expect(r.jetonBonus?.find((p) => p.kaynak === 'arastirma')?.pct).toBe(15);
  });
});
