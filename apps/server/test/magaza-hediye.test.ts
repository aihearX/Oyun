/**
 * Günlük mağaza hediyesi (1.3.0, sahip kararı 29.11.2026): mağaza listesi istendikten MAGAZA_HEDIYE.bekleSn sonra günde bir kez
 * kristal. Erken istek (ERKEN), mağazayı açmadan istek (ERKEN) ve aynı gün ikinci istek (ALINDI) reddedilir; ertesi gün yeniden.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { MAGAZA_HEDIYE } from '@odi/shared';
import { setup, type Env } from './helpers';
import { err } from './events-util';

let env: Env | undefined;
afterEach(async () => { await env?.close(); env = undefined; });

describe('günlük mağaza hediyesi', () => {
  it('5 sn sonra günde bir kez kristal; erken ve ikinci istek reddedilir; ertesi gün yeniden', async () => {
    const e = env = await setup();
    const a = await e.connect('Ayşe');
    expect(await a.call('shop.gunlukDurum', {})).toEqual({ kristal: MAGAZA_HEDIYE.kristal, alindi: false });
    expect((await err(a.call('shop.gunluk', {}))).code).toBe('ERKEN'); // mağaza açılmadan; durum sorusu ziyaret sayılmaz
    const l1 = await a.call('shop.list', {});
    expect(l1.gunluk).toEqual({ kristal: MAGAZA_HEDIYE.kristal, alindi: false });
    e.clock.advance(1000);
    expect((await err(a.call('shop.gunluk', {}))).code).toBe('ERKEN');
    e.clock.advance(MAGAZA_HEDIYE.bekleSn * 1000);
    const r = await a.call('shop.gunluk', {});
    expect(r.kristal).toBe(MAGAZA_HEDIYE.kristal);
    expect(r.wallet.kristal).toBe(MAGAZA_HEDIYE.kristal);
    expect((await err(a.call('shop.gunluk', {}))).code).toBe('ALINDI');
    expect((await a.call('shop.gunlukDurum', {})).alindi).toBe(true);
    expect((await a.call('shop.list', {})).gunluk?.alindi).toBe(true);
    e.clock.advance(MAGAZA_HEDIYE.bekleSn * 1000);
    expect((await err(a.call('shop.gunluk', {}))).code).toBe('ALINDI');

    // ertesi gün
    e.clock.advance(86_400_000);
    expect((await a.call('shop.list', {})).gunluk?.alindi).toBe(false);
    e.clock.advance(MAGAZA_HEDIYE.bekleSn * 1000);
    expect((await a.call('shop.gunluk', {})).wallet.kristal).toBe(2 * MAGAZA_HEDIYE.kristal);
  });
});
