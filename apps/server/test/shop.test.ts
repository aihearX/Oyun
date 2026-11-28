import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NetError } from '@odi/net';
import { PASS_DAILY_KRISTAL, PASS_DAYS, PASS_TOTAL_KRISTAL, SHOP, SPEND_LIMIT_SUGGESTED_TRY, TEAM_GIFT_ANON, inboxGroups, isRestorable } from '@odi/shared';
import { RESTORE_MIN_INTERVAL_MS, teamGiftFor } from '../src/shop';
import { setup, type Env, type TC } from './helpers';

let env: Env;
afterEach(async () => { await env?.close(); env = undefined as unknown as Env; });
const err = async (p: Promise<unknown>): Promise<NetError> => { try { await p; } catch (e) { return e as NetError; } throw new Error('hata bekleniyordu'); };
/** ilk satın almadan önce aylık sınır seçimi (karar 28) */
const sinirSec = (c: TC, limitTry = 1000) => c.call('shop.limit', { limitTry });
const HOUR = 3600_000; const DAY = 24 * HOUR;

describe('mağaza', () => {
  it('test mağazası: içerik cüzdana, takım hediyesi diğer üyede, ürün sınırı', async () => {
    env = await setup();
    const [a, b, c] = [await env.connect('Ayşe'), await env.connect('Bora'), await env.connect('Cem')];
    const t = (await a.call('team.create', { name: 'Hediyeciler', emblem: '🎯' })).team;
    await b.call('team.join', { teamId: t.id });
    await c.call('team.join', { teamId: t.id });
    const list = await a.call('shop.list', {});
    expect(list.testStore).toBe(true);
    expect(list.products.find((p) => p.id === 'odi.baslangic')!.bought).toBe(0);
    await sinirSec(a);
    const r = await a.call('shop.purchase', { productId: 'odi.baslangic', store: 'test' });
    expect(r.wallet).toMatchObject({ jeton: 100, kristal: 1000, hizlandirici: { m5: 20, m60: 10, s8: 0 } });
    expect(r.teamGiftSent).toBe(true);
    expect(r.spend.monthTry).toBeCloseTo(49.99);
    expect(r.spend.purchases[0]).toMatchObject({ productId: 'odi.baslangic', store: 'test', amountTry: 49.99 });
    expect(JSON.parse(env.srv.app.player(a.me!.id).cosmetics)).toEqual(['sapka-kasif']);
    // hediye: diğer üyelere düşer, alana düşmez; içerik sabit ve önceden belli
    const g = await b.waitFor('team.gift');
    expect(g.gift.contents).toEqual(teamGiftFor(49.99));
    // adsız (karar 39, YN-097): hediye kartında ve sohbet duyurusunda alıcının adı da kimliği de yok
    expect(g.gift).toMatchObject({ from: TEAM_GIFT_ANON.from, fromName: TEAM_GIFT_ANON.fromName, reason: 'Takım hediyesi (Başlangıç Paketi)' });
    expect(JSON.stringify(g.gift)).not.toMatch(/Ayşe/);
    expect(JSON.stringify(g.gift)).not.toContain(a.me!.id);
    expect(g.gift.expiresAt - g.gift.at).toBe(24 * 3600_000);
    const duyuru = (await b.waitFor('chat', (x) => x.msg.text.includes('hediye'))).msg;
    expect(duyuru).toMatchObject({ from: 'sistem', text: 'Bir takım arkadaşın takıma hediye gönderdi! Hediye kutunuza bakın.' });
    expect(JSON.stringify(duyuru)).not.toMatch(/Ayşe/);
    expect(JSON.stringify((await c.call('chat.join', { room: `takim:${t.id}` })).history)).not.toMatch(/Ayşe takıma/);
    const extraA = (await a.call('team.extra', {})).extra;
    expect(extraA.gifts).toHaveLength(0);
    const extraB = (await b.call('team.extra', {})).extra;
    expect(extraB.gifts.map((x) => x.id)).toEqual([g.gift.id]);
    const claimed = await b.call('team.gift.claim', { giftId: g.gift.id });
    expect(claimed.wallet).toMatchObject({ jeton: 150, kristal: 20 });
    expect(claimed.extra.gifts[0]!.claimed).toBe(true);
    expect((await err(b.call('team.gift.claim', { giftId: g.gift.id }))).code).toBe('TEKRAR');
    // süresi dolan hediye alınamaz, ama kaybolmaz: zamanlayıcı içeriğini alıcının ödül kutusuna taşır (OT-ekonomi-denetci-16)
    env.clock.advance(25 * 3600_000);
    expect((await err(c.call('team.gift.claim', { giftId: g.gift.id }))).code).toBe('SURE');
    env.srv.sweep();
    const moved = (await c.call('inbox.list', {})).items.filter((i) => i.reason.includes('buraya geçti'));
    const key = (x: { kind: string; amount: number; ref: string }) => `${x.kind}:${x.amount}:${x.ref}`;
    expect(moved.map(key).sort()).toEqual(teamGiftFor(49.99).map(key).sort());
    // aynı hediyenin parçaları tek zamanla yazılır: Ödül kutusunda tek satır, tek "Al" (YN-246)
    expect(new Set(moved.map((i) => i.at)).size).toBe(1);
    expect(inboxGroups(moved)).toHaveLength(1);
    expect((await c.call('team.extra', {})).extra.gifts[0]).toMatchObject({ id: g.gift.id, claimed: true, toInbox: true });
    expect((await err(c.call('team.gift.claim', { giftId: g.gift.id }))).code).toBe('KUTUDA');
    env.srv.sweep(); // ikinci kez taşınmaz; hediyeyi zamanında alan b'nin kutusuna da düşmez
    expect((await c.call('inbox.list', {})).items.filter((i) => i.reason.includes('buraya geçti'))).toHaveLength(moved.length);
    expect((await b.call('inbox.list', {})).items.some((i) => i.reason.includes('buraya geçti'))).toBe(false);
    // satın alma hediyesi jetonunun işareti korunur: kutudan alınınca da takım teknolojisine bağışlanamaz (karar 29)
    const jet = moved.find((i) => i.kind === 'jeton')!;
    expect((await c.call('inbox.claim', { id: jet.id })).wallet.bagislanamaz).toBeGreaterThanOrEqual(jet.amount);
    // ürün sınırı (limit 1)
    expect((await err(a.call('shop.purchase', { productId: 'odi.baslangic', store: 'test' }))).code).toBe('LIMIT');
    expect((await a.call('shop.list', {})).products.find((p) => p.id === 'odi.baslangic')!.bought).toBe(1);
    // takımı olmayan → hediye gönderilmez
    const solo = await env.connect('Yalnız');
    await sinirSec(solo);
    expect((await solo.call('shop.purchase', { productId: 'odi.kristal.2', store: 'test' })).teamGiftSent).toBe(false);
  });

  it('aylık harcama sınırı (karar 28): ilk alımdan önce oyuncu seçer, önerilen 100 TL; seçmeden satın alma yok', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    const sp0 = (await a.call('shop.list', {})).spend;
    expect(sp0).toMatchObject({ limitChosen: false, limitTry: SPEND_LIMIT_SUGGESTED_TRY, pendingLimitTry: null });
    expect(SPEND_LIMIT_SUGGESTED_TRY).toBe(100);
    const e = await err(a.call('shop.purchase', { productId: 'odi.kristal.1', store: 'test' }));
    expect(e.code).toBe('SINIR_SEC');
    expect((await a.call('wallet.get', {})).wallet.kristal).toBe(0);
    // ilk seçim hangi değer olursa olsun hemen geçerli (yükseltme sayılmaz, onay ve bekleme yok)
    const sp1 = (await a.call('shop.limit', { limitTry: 250 })).spend;
    expect(sp1).toMatchObject({ limitChosen: true, limitTry: 250, pendingLimitTry: null });
    await a.call('shop.purchase', { productId: 'odi.kristal.1', store: 'test' });
    // önerilen değeri seçen
    const b = await env.connect('Bora');
    expect((await b.call('shop.limit', { limitTry: SPEND_LIMIT_SUGGESTED_TRY })).spend).toMatchObject({ limitChosen: true, limitTry: 100 });
    await b.call('shop.purchase', { productId: 'odi.pass', store: 'test' }); // 99.99
    expect((await err(b.call('shop.purchase', { productId: 'odi.kristal.1', store: 'test' }))).code).toBe('HARCAMA_SINIRI');
    // "Kapalı" (0) seçen hiç satın alamaz
    const c = await env.connect('Cem');
    await c.call('shop.limit', { limitTry: 0 });
    expect((await err(c.call('shop.purchase', { productId: 'odi.kristal.1', store: 'test' }))).code).toBe('HARCAMA_SINIRI');
  });

  it('aylık harcama sınırı: düşürme hemen; yükseltme ayrı onay ister ve 24 saat sonra geçerli', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    await sinirSec(a, 1000);
    expect((await a.call('shop.list', {})).spend.limitTry).toBe(1000);
    expect((await a.call('shop.limit', { limitTry: 200 })).spend.limitTry).toBe(200);
    await a.call('shop.purchase', { productId: 'odi.kristal.2', store: 'test' }); // 149.99
    expect((await err(a.call('shop.purchase', { productId: 'odi.kristal.2', store: 'test' }))).code).toBe('HARCAMA_SINIRI');
    await a.call('shop.purchase', { productId: 'odi.kristal.1', store: 'test' }); // 29.99 → 179.98
    // onaysız yükseltme reddedilir, sınır değişmez
    expect((await err(a.call('shop.limit', { limitTry: 1000 }))).code).toBe('ONAY');
    expect((await a.call('shop.list', {})).spend).toMatchObject({ limitTry: 200, pendingLimitTry: null });
    expect((await a.call('shop.limit', { limitTry: 1000, confirmRaise: true })).spend.limitTry).toBe(200);
    env.clock.advance(24 * 3600_000);
    expect((await a.call('shop.list', {})).spend.limitTry).toBe(1000);
    await a.call('shop.purchase', { productId: 'odi.kristal.2', store: 'test' });
    expect((await a.call('wallet.get', {})).wallet.kristal).toBe(2400 + 400 + 2400);
  });

  it('harcama sayacı takvim ayı (İstanbul): resetAt sonraki ayın 1’i 00:00; o an sayaç sıfırlanır (YN-197)', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    await sinirSec(a, 50);
    await a.call('shop.purchase', { productId: 'odi.kristal.1', store: 'test' }); // 29.99 / 50
    const sp = (await a.call('shop.list', {})).spend;
    // T0: 14 Ekim 2026 → 1 Kasım 2026 00:00 İstanbul (UTC+3) = 31 Ekim 21:00 UTC
    expect(sp).toMatchObject({ monthTry: 29.99, limitTry: 50, resetAt: Date.UTC(2026, 9, 31, 21, 0, 0) });
    expect((await err(a.call('shop.purchase', { productId: 'odi.kristal.1', store: 'test' }))).code).toBe('HARCAMA_SINIRI');
    // sıfırlanmadan bir dakika önce sayaç hâlâ dolu; resetAt'te boş, yeni resetAt 1 Aralık
    env.clock.t = sp.resetAt - 60_000;
    expect((await a.call('shop.list', {})).spend).toMatchObject({ monthTry: 29.99, resetAt: sp.resetAt });
    env.clock.t = sp.resetAt;
    expect((await a.call('shop.list', {})).spend).toMatchObject({ monthTry: 0, resetAt: Date.UTC(2026, 10, 30, 21, 0, 0) });
    await a.call('shop.purchase', { productId: 'odi.kristal.1', store: 'test' });
  });

  it('gerçek mağaza makbuzu anahtarsız reddedilir; test mağazası kapalıysa reddedilir', async () => {
    env = await setup({ testStore: false, revenueCatKey: null });
    const a = await env.connect('Ayşe');
    await sinirSec(a);
    const e = await err(a.call('shop.purchase', { productId: 'odi.kristal.1', store: 'app-store', receipt: 'abc' }));
    expect(e.code).toBe('MAKBUZ');
    expect(e.message).toContain('REVENUECAT_API_KEY');
    expect((await err(a.call('shop.purchase', { productId: 'odi.kristal.1', store: 'play', receipt: 'abc' }))).code).toBe('MAKBUZ');
    expect((await err(a.call('shop.purchase', { productId: 'odi.kristal.1', store: 'test' }))).code).toBe('TEST_KAPALI');
    expect((await a.call('shop.list', {})).testStore).toBe(false);
    // istemci bunu görünce mağaza ödemesi başlatmaz (para çekilip ürün verilemeyen durum olmasın)
    expect((await a.call('shop.list', {})).realStore).toBe(false);
    expect((await a.call('wallet.get', {})).wallet.kristal).toBe(0);
  });

  it('realStore: sunucu makbuzu doğrulayabiliyorsa (REVENUECAT_API_KEY) true', async () => {
    env = await setup({ testStore: false, revenueCatKey: 'sk_test_ornek' });
    const a = await env.connect('Ayşe');
    expect((await a.call('shop.list', {})).realStore).toBe(true);
  });

  /** ödül kutusundaki Sezon Kartı kristallerini alır; alınan toplam */
  const passAl = async (c: TC) => {
    let n = 0;
    for (const it of (await c.call('inbox.list', {})).items.filter((x) => x.ref === 'odi.pass')) { await c.call('inbox.claim', { id: it.id }); n += it.amount; }
    return n;
  };
  const yenidenGir = async (c: TC) => { c.close(); return env.connect(undefined, c.token); };

  it('sezon kartı (karar 30): satın alınan gün 1. gün, her gün 100 kristal; aynı gün ikinci kez yok', async () => {
    env = await setup();
    const a = await env.connect('Ayşe');
    await sinirSec(a);
    await a.call('shop.purchase', { productId: 'odi.pass', store: 'test' });
    const items = (await a.call('inbox.list', {})).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'kristal', amount: PASS_DAILY_KRISTAL, ref: 'odi.pass' });
    expect((await a.call('inbox.list', {})).items).toHaveLength(1); // aynı gün ikinci kez yok
    expect((await a.call('inbox.claim', { id: items[0]!.id })).wallet.kristal).toBe(PASS_DAILY_KRISTAL);
    env.clock.advance(DAY);
    const again = await yenidenGir(a);
    expect(await passAl(again)).toBe(PASS_DAILY_KRISTAL);
    expect(await passAl(again)).toBe(0);
  });

  it('sezon kartı: girilmeyen günlerin kristali birikir (1. ve 10. gün girişi → 10. günde 1000)', async () => {
    env = await setup();
    let a = await env.connect('Ayşe');
    await sinirSec(a);
    await a.call('shop.purchase', { productId: 'odi.pass', store: 'test' }); // 1. gün
    expect(await passAl(a)).toBe(PASS_DAILY_KRISTAL);
    env.clock.advance(9 * DAY); // 10. gün
    a = await yenidenGir(a);
    const items = (await a.call('inbox.list', {})).items.filter((x) => x.ref === 'odi.pass');
    expect(items).toHaveLength(1); // birikmiş günler tek satırda
    expect(items[0]!.amount).toBe(9 * PASS_DAILY_KRISTAL);
    expect(items[0]!.reason).toContain('9 gün');
    expect(PASS_DAILY_KRISTAL + (await passAl(a))).toBe(1000);
  });

  it('sezon kartı: toplam hiçbir zaman 2800ü aşmaz; 28. günden sonra (29. gün sabahı dahil) hiçbir şey gelmez', async () => {
    env = await setup();
    // her gün giren oyuncu: tam 2800, 29. günün sabahı ek ödeme yok
    let a = await env.connect('Ayşe');
    await sinirSec(a);
    env.clock.advance(11 * HOUR); // satın alma akşamı (T0 12:00 → 23:00 İstanbul): satın alınan gün kısa da olsa 1. gün sayılır
    await a.call('shop.purchase', { productId: 'odi.pass', store: 'test' });
    let toplam = await passAl(a);
    for (let gun = 2; gun <= PASS_DAYS + 3; gun++) {
      env.clock.advance(DAY);
      a = await yenidenGir(a);
      toplam += await passAl(a);
      expect(toplam).toBeLessThanOrEqual(PASS_TOTAL_KRISTAL);
      if (gun === PASS_DAYS) expect(toplam).toBe(PASS_TOTAL_KRISTAL);
    }
    expect(PASS_TOTAL_KRISTAL).toBe(2800);
    expect(toplam).toBe(2800);
    // aradaki girişleri seyrek: yine tam 2800, sonrasında 0
    let b = await env.connect('Bora');
    await sinirSec(b);
    await b.call('shop.purchase', { productId: 'odi.pass', store: 'test' });
    let tb = await passAl(b);
    for (const ileri of [3, 7, 11, 6, 30, 40]) {
      env.clock.advance(ileri * DAY);
      b = await yenidenGir(b);
      tb += await passAl(b);
      expect(tb).toBeLessThanOrEqual(2800);
    }
    expect(tb).toBe(2800);
    // hiç girmeyen (yalnız 40 gün sonra): 28 günün hepsi bir kez, fazlası yok
    let c = await env.connect('Cem');
    await sinirSec(c);
    await c.call('shop.purchase', { productId: 'odi.pass', store: 'test' });
    let tc = await passAl(c);
    env.clock.advance(40 * DAY);
    c = await yenidenGir(c);
    tc += await passAl(c);
    expect(tc).toBe(2800);
    env.clock.advance(DAY);
    c = await yenidenGir(c);
    expect(await passAl(c)).toBe(0);
  });
});

/**
 * Gerçek mağaza (RevenueCat v1 REST sahte yanıtla; ağ yok): ürün türleri, idempotent işleme, yeniden deneme, geri yükleme,
 * aynı işlemin iki hesaba verilmemesi.
 */
describe('mağaza: gerçek ödeme, geri yükleme (YN-285, Apple 3.1.1)', () => {
  type Tx = { id?: string; store_transaction_id?: string | number; store?: string; purchase_date?: string };
  /** RevenueCat'teki müşteri kayıtları: appUserID (oyuncu kimliği) → ürün → işlemler */
  let rc: Map<string, Record<string, Tx[]>>;
  let rcDown = false; let rcCalls = 0;
  const realFetch = globalThis.fetch;
  beforeEach(() => {
    rc = new Map(); rcDown = false; rcCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith('https://api.revenuecat.com/')) return realFetch(input, init);
      rcCalls++;
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer sk_test_ornek');
      if (rcDown) return new Response('bakımda', { status: 503 });
      const pid = decodeURIComponent(url.split('/subscribers/')[1]!);
      return Response.json({ subscriber: { non_subscriptions: rc.get(pid) ?? {}, subscriptions: {} } });
    });
  });
  afterEach(() => { vi.restoreAllMocks(); });
  const T0 = Date.UTC(2026, 9, 14, 9, 0, 0);
  const iso = (t: number) => new Date(t).toISOString();
  const odedi = (pid: string, productId: string, tx: Tx) => {
    const m = rc.get(pid) ?? {}; (m[productId] ??= []).push({ store: 'app_store', purchase_date: iso(T0), ...tx }); rc.set(pid, m);
  };
  const gercek = () => setup({ testStore: false, revenueCatKey: 'sk_test_ornek' });
  const kristal = async (c: TC) => (await c.call('wallet.get', {})).wallet.kristal;

  it('ürün türleri: Başlangıç ve Kamp Kurucu tüketilmeyen, Sezon Kartı yenilenmeyen abonelik, öteki yedisi tüketilebilir (1.3.0)', () => {
    const tur = Object.fromEntries(SHOP.map((p) => [p.id, p.storeType]));
    expect(tur).toEqual({ 'odi.baslangic': 'non-consumable', 'odi.kamp': 'non-consumable', 'odi.kristal.0': 'consumable', 'odi.kristal.1': 'consumable', 'odi.kristal.2': 'consumable', 'odi.kristal.3': 'consumable', 'odi.kristal.4': 'consumable', 'odi.hiz.1': 'consumable', 'odi.hiz.2': 'consumable', 'odi.pass': 'non-renewing' });
    expect(SHOP.filter(isRestorable).map((p) => p.id)).toEqual(['odi.baslangic', 'odi.kamp', 'odi.pass']);
    // kalıcı ürünler hesap başına bir kez (ikinci alımda "Alındı")
    for (const p of SHOP.filter(isRestorable)) expect(p.limit).toBe(1);
  });

  it('aynı işlem bir kez işlenir: ikinci gönderim "zaten işlendi" başarısıdır, ikinci hesaba verilmez (BASKA_HESAP)', async () => {
    env = await gercek();
    const a = await env.connect('Ayşe'); const b = await env.connect('Bora');
    await sinirSec(a); await sinirSec(b);
    // App Store işlem numarası JSON'da sayı gelebilir; istemcinin dizgesiyle eşleşir
    odedi(a.me!.id, 'odi.kristal.1', { store_transaction_id: 2000000001 });
    const r1 = await a.call('shop.purchase', { productId: 'odi.kristal.1', store: 'app-store', receipt: '2000000001' });
    expect(r1.already).toBeUndefined();
    expect(r1.wallet.kristal).toBe(400);
    expect(r1.spend.purchases[0]).toMatchObject({ productId: 'odi.kristal.1', store: 'app-store', amountTry: 29.99, at: T0 });
    const once = rcCalls;
    const r2 = await a.call('shop.purchase', { productId: 'odi.kristal.1', store: 'app-store', receipt: '2000000001' });
    expect(r2).toMatchObject({ already: true, teamGiftSent: false });
    expect(r2.wallet.kristal).toBe(400);
    expect(rcCalls).toBe(once); // işlenmiş makbuz RevenueCat'e sorulmadan yanıtlanır
    expect((await a.call('shop.list', {})).spend.purchases).toHaveLength(1);
    // RevenueCat işlemi başka appUserID'ye taşısa (Transfer) da sahiplik sunucudaki kayıttır
    odedi(b.me!.id, 'odi.kristal.1', { store_transaction_id: 2000000001 });
    expect((await err(b.call('shop.purchase', { productId: 'odi.kristal.1', store: 'app-store', receipt: '2000000001' }))).code).toBe('BASKA_HESAP');
    expect(await kristal(b)).toBe(0);
    // başka ürünün makbuzu bu ürün diye gönderilemez; başka mağazanın işlemi eşleşmez
    expect((await err(a.call('shop.purchase', { productId: 'odi.kristal.3', store: 'app-store', receipt: '2000000001' }))).code).toBe('MAKBUZ');
    expect(await kristal(a)).toBe(400);
    odedi(a.me!.id, 'odi.kristal.2', { store_transaction_id: 'GPA.1', store: 'play_store' });
    expect((await err(a.call('shop.purchase', { productId: 'odi.kristal.2', store: 'app-store', receipt: 'GPA.1' }))).code).toBe('MAKBUZ');
    expect((await a.call('shop.purchase', { productId: 'odi.kristal.2', store: 'play', receipt: 'GPA.1' })).wallet.kristal).toBe(400 + 2400);
  });

  it('yeniden deneme: RevenueCat düşükken MAKBUZ (kayıt yazılmaz), sonra aynı makbuz bir kez işlenir; ödenmiş ürün sınır yüzünden reddedilmez', async () => {
    env = await gercek();
    const a = await env.connect('Ayşe');
    await sinirSec(a, 100);
    // sınırlar ödemeden önce: shop.check
    await a.call('shop.check', { productId: 'odi.kristal.2' }).then(() => { throw new Error('sınır aşılmalıydı'); }, (e: NetError) => expect(e.code).toBe('HARCAMA_SINIRI'));
    expect(await a.call('shop.check', { productId: 'odi.pass' })).toEqual({ ok: true });
    odedi(a.me!.id, 'odi.pass', { store_transaction_id: '3000000001' });
    rcDown = true;
    expect((await err(a.call('shop.purchase', { productId: 'odi.pass', store: 'app-store', receipt: '3000000001' }))).code).toBe('MAKBUZ');
    expect((await a.call('shop.list', {})).spend.purchases).toHaveLength(0);
    // bağlantı dönmeden önce oyuncu sınırı düşürdü: ödeme alınmış, yine işlenir
    await a.call('shop.limit', { limitTry: 0 });
    rcDown = false;
    const r = await a.call('shop.purchase', { productId: 'odi.pass', store: 'app-store', receipt: '3000000001' });
    expect(r.already).toBeUndefined();
    expect((await a.call('inbox.list', {})).items.filter((x) => x.ref === 'odi.pass')).toHaveLength(1);
    expect(JSON.parse(env.srv.app.player(a.me!.id).cosmetics)).toContain('kostum-altin');
    // yanıtı kaybolan istek yeniden gelir: ikinci kez verilmez, gün sayısı uzamaz
    expect((await a.call('shop.purchase', { productId: 'odi.pass', store: 'app-store', receipt: '3000000001' })).already).toBe(true);
    expect(env.srv.app.player(a.me!.id).pass_days).toBe(PASS_DAYS);
    // ödemeden önce: kalıcı ürün ikinci kez satılmaz (düğme "Alındı")
    expect((await err(a.call('shop.check', { productId: 'odi.pass' }))).code).toBe('LIMIT');
    expect((await a.call('shop.list', {})).products.find((p) => p.id === 'odi.pass')!.bought).toBe(1);
  });

  it('geri yükleme: işlenmemiş işlemler bir kez işlenir; kalıcı ürünler "zaten bu hesapta"; tüketilebilir yeniden verilmez', async () => {
    env = await gercek();
    const a = await env.connect('Ayşe');
    await sinirSec(a, 500);
    const pid = a.me!.id;
    odedi(pid, 'odi.baslangic', { store_transaction_id: '4000000001' });
    await a.call('shop.purchase', { productId: 'odi.baslangic', store: 'app-store', receipt: '4000000001' });
    expect(await kristal(a)).toBe(1000);
    // ödemesi alınmış, hiç işlenmemiş iki işlem (istemci kuyruğu kayboldu): Sezon Kartı ve bir kristal paketi
    odedi(pid, 'odi.pass', { store_transaction_id: '4000000002', purchase_date: iso(T0 - 3_600_000) });
    odedi(pid, 'odi.kristal.2', { store_transaction_id: '4000000003' });
    // bizim satışımız olmayanlar atlanır: promosyon, saklama süresi geçmiş eski işlem
    odedi(pid, 'odi.kristal.3', { id: 'promo1', store: 'promotional' });
    odedi(pid, 'odi.kristal.1', { store_transaction_id: '1000', purchase_date: '2014-01-01T00:00:00Z' });
    const r1 = await a.call('shop.restore', {});
    expect(r1.restored.map((x) => x.productId).sort()).toEqual(['odi.kristal.2', 'odi.pass']);
    expect(r1.restored.every((x) => x.store === 'app-store')).toBe(true);
    expect(r1.alreadyHere).toEqual(['odi.baslangic']);
    expect(r1.elsewhere).toEqual([]);
    expect(r1.wallet.kristal).toBe(1000 + 2400);
    expect((await a.call('inbox.list', {})).items.filter((x) => x.ref === 'odi.pass')).toHaveLength(1);
    // satın alma zamanı mağazadaki an (geçmiş ve aylık sayaç)
    expect(r1.spend.purchases.find((x) => x.productId === 'odi.pass')!.at).toBe(T0 - 3_600_000);
    // art arda basma: RevenueCat'e gitmeden HIZ
    const calls = rcCalls;
    expect((await err(a.call('shop.restore', {}))).code).toBe('HIZ');
    expect(rcCalls).toBe(calls);
    env.clock.advance(RESTORE_MIN_INTERVAL_MS);
    const r2 = await a.call('shop.restore', {});
    expect(r2.restored).toEqual([]);
    // yalnız geri yüklenebilir türler "zaten bu hesapta" listesinde; kristal paketi değil
    expect(r2.alreadyHere.sort()).toEqual(['odi.baslangic', 'odi.pass']);
    expect(r2.wallet.kristal).toBe(1000 + 2400);
    expect((await a.call('shop.list', {})).spend.purchases).toHaveLength(3);
  });

  it('geri yükleme başka hesaba vermez: RevenueCat işlemi yeni oyuncuya taşısa da (Transfer) ve hesap silinse de', async () => {
    env = await gercek();
    const a = await env.connect('Ayşe');
    await sinirSec(a, 500);
    odedi(a.me!.id, 'odi.baslangic', { store_transaction_id: '5000000001' });
    odedi(a.me!.id, 'odi.kristal.1', { store_transaction_id: '5000000002' });
    await a.call('shop.purchase', { productId: 'odi.baslangic', store: 'app-store', receipt: '5000000001' });
    await a.call('shop.purchase', { productId: 'odi.kristal.1', store: 'app-store', receipt: '5000000002' });
    // aynı mağaza hesabı, yeni oyun hesabı (uygulama silinip kuruldu): geri yükleme işlemleri yeni appUserID'ye taşır
    const b = await env.connect('Bora');
    rc.set(b.me!.id, rc.get(a.me!.id)!); rc.delete(a.me!.id);
    const r = await b.call('shop.restore', {});
    expect(r.restored).toEqual([]);
    expect(r.elsewhere.sort()).toEqual(['odi.baslangic', 'odi.kristal.1']);
    expect(r.wallet.kristal).toBe(0);
    expect(JSON.parse(env.srv.app.player(b.me!.id).cosmetics)).not.toContain('sapka-kasif');
    expect((await b.call('shop.list', {})).products.find((p) => p.id === 'odi.baslangic')!.bought).toBe(0);
    // ilk hesap silinir: kayıt 10 yıl "silinmis" olarak kalır, işlem yine kimseye ikinci kez verilmez
    await a.call('account.delete', {});
    env.clock.advance(RESTORE_MIN_INTERVAL_MS);
    expect((await b.call('shop.restore', {})).elsewhere.sort()).toEqual(['odi.baslangic', 'odi.kristal.1']);
    expect((await err(b.call('shop.purchase', { productId: 'odi.baslangic', store: 'app-store', receipt: '5000000001' }))).code).toBe('BASKA_HESAP');
  });

  it('geri yükleme anahtarsız sunucuda MAKBUZ; RevenueCat düşükken MAKBUZ ve hiçbir şey yazılmaz', async () => {
    env = await setup({ testStore: false, revenueCatKey: null });
    const a = await env.connect('Ayşe');
    expect((await err(a.call('shop.restore', {}))).code).toBe('MAKBUZ');
    await env.close();
    env = await gercek();
    const b = await env.connect('Bora');
    odedi(b.me!.id, 'odi.kristal.1', { store_transaction_id: '6000000001' });
    rcDown = true;
    expect((await err(b.call('shop.restore', {}))).code).toBe('MAKBUZ');
    expect(await kristal(b)).toBe(0);
    rcDown = false; env.clock.advance(RESTORE_MIN_INTERVAL_MS);
    expect((await b.call('shop.restore', {})).restored).toEqual([{ productId: 'odi.kristal.1', store: 'app-store' }]);
  });
});
