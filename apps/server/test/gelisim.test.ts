import { afterEach, describe, expect, it } from 'vitest';
import { GELISIM_KARTI, YOLDASLAR, binaEtki, buildCost2 } from '@odi/shared';
import { setup, type Env } from './helpers';

// 2.0 Gelişim Kartı ve paketler (docs/surum-2/plan.md §5; test mağazası)
let env: Env | undefined;
afterEach(async () => { await env?.close(); env = undefined; });

describe('Gelişim Kartı', () => {
  it('satın alınca ikinci usta, günlük kristal/malzeme (birikir) ve üretim etkileri; süre bitince etkiler kalkar', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    await a.call('shop.limit', { limitTry: 500 }).catch(() => undefined);
    const r = await a.call('shop.purchase', { productId: 'odi.gelisim', store: 'test' });
    expect(r).toBeTruthy();
    const st = (await a.call('camp.state', {})).camp;
    expect(st.ustaSayisi).toBe(2);
    let inbox = (await a.call('inbox.list', {})).items.filter((i) => i.ref === 'odi.gelisim');
    expect(inbox.map((i) => [i.kind, i.amount]).sort()).toEqual([['isikOzu', GELISIM_KARTI.ozGun], ['kristal', GELISIM_KARTI.kristalGun], ['sesTasi', GELISIM_KARTI.tasGun]].sort());
    // 2 gün girmedi: iki günün birikmiş ödülü tek seferde
    env.clock.t += 2 * 86_400_000;
    await a.call('camp.state', {});
    const b = await env.connect('Ayşe', a.token);
    inbox = (await b.call('inbox.list', {})).items.filter((i) => i.ref === 'odi.gelisim');
    expect(inbox.filter((i) => i.kind === 'kristal').reduce((t, i) => t + i.amount, 0)).toBe(3 * GELISIM_KARTI.kristalGun);
    // etkiler: bölüm jetonu ve inşaat süresi
    expect((await b.call('me.bonuses', {})).coinPct).toBe(GELISIM_KARTI.bolumPct);
    env.srv.app.db.run('UPDATE players SET jeton = 100000 WHERE id = ?', b.me!.id);
    const up = await b.call('camp.upgrade', { id: 'laboratuvar' });
    const lab = up.camp.buildings.find((x) => x.id === 'laboratuvar')!;
    expect((lab.endsAt! - lab.startedAt!) / 1000).toBe(Math.round(buildCost2('laboratuvar', 1).seconds * (1 - GELISIM_KARTI.insaatPct / 100)));
    // depo +%50
    env.srv.app.db.run("UPDATE buildings SET level = 5, upgrading_to = NULL, ends_at = NULL WHERE player_id = ? AND id = 'depo'", b.me!.id);
    env.srv.app.db.run('UPDATE players SET depot_at = ? WHERE id = ?', env.clock.t, b.me!.id);
    env.clock.t += 3_600_000;
    expect((await b.call('camp.collect', {})).collected).toBe(Math.floor(binaEtki.depoJeton(5) * 1.5));
    // 30 gün sonra etki yok
    env.clock.t += 31 * 86_400_000;
    expect((await b.call('me.bonuses', {})).coinPct).toBe(binaEtki.laboratuvar(1)); // yalnız yükseltilen Laboratuvar Sv 1
    expect((await b.call('camp.state', {})).camp.ustaSayisi).toBe(1);
  });

  it('malzeme ve yoldaş paketleri', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    await a.call('shop.limit', { limitTry: 500 }).catch(() => undefined);
    const r = await a.call('shop.purchase', { productId: 'odi.malzeme.1', store: 'test' });
    expect(r).toBeTruthy();
    expect((await a.call('wallet.get', {})).wallet).toMatchObject({ sesTasi: 1000, isikOzu: 60 });
    await a.call('shop.purchase', { productId: 'odi.yoldas', store: 'test' });
    const y = await a.call('arastirma.durum', {});
    for (const d of YOLDASLAR) expect(y.yoldaslar.find((x) => x.id === d.id)?.parca).toBe(10);
  });

  it('2.0 ürünleri yalnız 2.0 istemcisine listelenir (1.3 istemcisi görmez)', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    const ids = (await a.call('shop.list', {})).products.map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining(['odi.gelisim', 'odi.malzeme.1', 'odi.malzeme.2', 'odi.yoldas']));
    env.srv.app.online.get(a.me!.id)!.campV = 3;
    const eski = (await a.call('shop.list', {})).products.map((p) => p.id);
    expect(eski.some((id) => ['odi.gelisim', 'odi.malzeme.1', 'odi.malzeme.2', 'odi.yoldas'].includes(id))).toBe(false);
    expect(eski).toContain('odi.pass');
  });

  it('1.3 istemcisi Ses Taşı / Işık Özü ödülünü görmez; 2.0 ile bağlanınca ödül kutusunda bekler', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    env.srv.app.online.get(a.me!.id)!.campV = 3;
    env.srv.app.addInbox(a.me!.id, { kind: 'sesTasi', amount: 40, ref: 'deneme' }, 'deneme');
    env.srv.app.addInbox(a.me!.id, { kind: 'kristal', amount: 5, ref: 'deneme' }, 'deneme');
    expect((await a.call('inbox.list', {})).items.filter((i) => i.ref === 'deneme').map((i) => i.kind)).toEqual(['kristal']);
    expect(env.srv.app.unclaimedInbox(a.me!.id)).toBe((await a.call('inbox.list', {})).items.length);
    env.srv.app.online.get(a.me!.id)!.campV = 4;
    expect((await a.call('inbox.list', {})).items.filter((i) => i.ref === 'deneme').map((i) => i.kind).sort()).toEqual(['kristal', 'sesTasi']);
  });
});

