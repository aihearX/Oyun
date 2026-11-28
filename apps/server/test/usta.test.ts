/**
 * Usta Sandığı (1.3.0): haftalık lig puanı eşikleri hızlandırıcı verir (eşik başına haftada bir kez), lig kademesi inşaat süresini
 * kısaltır, bölüm rekoru Kamp XP verir (günde sınırlı; ilk bitiriş, Rahat deneme sayılmaz). Kamp lige geri bir şey yazmaz.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { USTA, buildCost } from '@odi/shared';
import { run, setup, type Env } from './helpers';

let env: Env | undefined;
afterEach(async () => { await env?.close(); env = undefined; });

describe('Usta Sandığı (sunucu)', () => {
  it('lig puanı eşikleri hızlandırıcıyı bir kez verir; kamp durumu ilerlemeyi gösterir', async () => {
    const e = env = await setup();
    const a = await e.connect('Usta');
    const app = e.srv.app; const pid = a.me!.id;
    app.db.run('UPDATE players SET highest = 40 WHERE id = ?', pid);

    // 3 yıldız = 20 lig puanı; 5 bölüm = 100 puan → ilk eşik
    let son;
    for (let l = 1; l <= 5; l++) son = await a.call('progress.submit', run(l));
    expect(son!.leaguePoints).toBe(20);
    expect(son!.usta).toEqual([USTA.esikler[0]]);
    expect(son!.wallet.hizlandirici.m5).toBe(2);
    let camp = (await a.call('camp.state', {})).camp;
    expect(camp.usta).toMatchObject({ points: 100, verilen: 1, tier: 'bronz', indirimPct: 0 });

    // aynı hafta: eşik ikinci kez verilmez
    const tekrar = await a.call('progress.submit', run(6));
    expect(tekrar.usta).toBeUndefined();
    expect(tekrar.wallet.hizlandirici.m5).toBe(2);

    // tek koşuyla birden çok eşik geçilirse hepsi verilir
    app.db.run('UPDATE league SET points = 795 WHERE player_id = ?', pid);
    const cok = await a.call('progress.submit', run(7));
    expect(cok.usta?.map((x) => x.need)).toEqual([250, 500, 800]);
    expect(cok.wallet.hizlandirici.m60).toBe(4);
    camp = (await a.call('camp.state', {})).camp;
    expect(camp.usta?.verilen).toBe(4);

    // yeni hafta: sayaç ve eşikler baştan
    e.clock.advance(8 * 86_400_000);
    camp = (await a.call('camp.state', {})).camp;
    expect(camp.usta).toMatchObject({ points: 0, verilen: 0 });
  });

  it('lig kademesi inşaat süresini kısaltır (başlama anındaki kademe)', async () => {
    const e = env = await setup();
    const a = await e.connect('Koklea');
    const app = e.srv.app; const pid = a.me!.id;
    app.addCurrency(pid, 'jeton', 100_000);
    app.db.run("UPDATE players SET league_tier = 'koklea' WHERE id = ?", pid);
    const r = await a.call('camp.upgrade', { id: 'laboratuvar' });
    expect(r.camp.usta?.indirimPct).toBe(USTA.ligIndirim.koklea);
    const b = r.camp.buildings.find((x) => x.id === 'laboratuvar')!;
    expect((b.endsAt! - b.startedAt!) / 1000).toBe(Math.round(buildCost('laboratuvar', 1).seconds * (1 - USTA.ligIndirim.koklea / 100)));
  });

  it('bölüm rekoru Kamp XP verir: ilk bitiriş, aynı puan ve Rahat deneme sayılmaz; günlük sınır', async () => {
    const e = env = await setup();
    const a = await e.connect('Rekor');
    const app = e.srv.app; const pid = a.me!.id;
    app.db.run('UPDATE players SET highest = 40 WHERE id = ?', pid);
    const xp = () => app.db.get<{ xp: number }>('SELECT xp FROM camp_xp WHERE player_id = ?', pid)?.xp ?? 0;

    expect((await a.call('progress.submit', run(1, { score: 1000 }))).rekorXp).toBeUndefined();
    const x0 = xp();
    const ilk = await a.call('progress.submit', run(1, { score: 1200 }));
    expect(ilk.rekorXp).toBe(USTA.rekorXp);
    expect(xp()).toBe(x0 + USTA.rekorXp);
    expect((await a.call('progress.submit', run(1, { score: 1200 }))).rekorXp).toBeUndefined();
    // Rahat deneme (canavar bölümü 20): rekor sayılmaz
    await a.call('progress.submit', run(20, { mechanic: 'boss', stars: 1, score: 500 }));
    expect((await a.call('progress.submit', run(20, { mechanic: 'boss', stars: 1, score: 900, rahat: true }))).rekorXp).toBeUndefined();

    // günlük sınır: bugün 1 rekor sayıldı, kalan hak kadar
    let n = 0;
    for (let i = 1; i <= USTA.rekorGunluk + 3; i++) if ((await a.call('progress.submit', run(1, { score: 1200 + i * 10 }))).rekorXp) n++;
    expect(n).toBe(USTA.rekorGunluk - 1);
    expect((await a.call('camp.state', {})).camp.usta?.rekorBugun).toBe(USTA.rekorGunluk);
  });
});
