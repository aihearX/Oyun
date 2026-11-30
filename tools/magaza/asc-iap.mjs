#!/usr/bin/env node
/**
 * App Store Connect'te uygulama içi satın alma ürünlerini marketing/magaza/iap-urunler.json'dan kurar (1.3.0, 30.11.2026).
 * Her ürün için: oluştur (yoksa), tr + en-US yerelleştirme, Türkiye fiyatı (taban bölge TUR), yalnız Türkiye satışı,
 * inceleme notu ve inceleme ekran görüntüsü. Yeniden çalıştırmak güvenlidir: var olanı atlar ya da günceller.
 *
 * Gizli anahtar depoda DEĞİL. Kullanım:
 *   ODI_ASC_KEY="E:/ÖNEMLİ/ODI Apple Anahtarlari/AuthKey_A92ZSW6NV5.p8" ODI_ASC_KEY_ID=A92ZSW6NV5 \
 *   ODI_ASC_ISSUER=abcb0c3c-e27e-4d15-a847-4b2fdff54116 node tools/magaza/asc-iap.mjs [--kuru] [--gorsel-dizini <dizin>]
 * --kuru: yalnız mevcut durumu listeler, hiçbir şey yazmaz.
 * Görseller: <dizin>/<küme>.png (paket, kristal, hiz); ürün kümesi içerikten (ShopScreen magazaKumesi ile aynı kural).
 */
import { createSign, createHash } from 'node:crypto';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { resolve, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const APP_ID = '6836512265';
const TERRITORY = 'TUR';
const KURU = process.argv.includes('--kuru');
const gi = process.argv.indexOf('--gorsel-dizini');
const GORSEL = gi > 0 ? process.argv[gi + 1] : null;
const { ODI_ASC_KEY, ODI_ASC_KEY_ID, ODI_ASC_ISSUER } = process.env;
if (!ODI_ASC_KEY || !ODI_ASC_KEY_ID || !ODI_ASC_ISSUER) { console.error('ODI_ASC_KEY, ODI_ASC_KEY_ID, ODI_ASC_ISSUER gerekli'); process.exit(2); }
const pem = readFileSync(ODI_ASC_KEY, 'utf8');

const b64u = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
function jwt() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'ES256', kid: ODI_ASC_KEY_ID, typ: 'JWT' }));
  const body = b64u(JSON.stringify({ iss: ODI_ASC_ISSUER, iat: now, exp: now + 15 * 60, aud: 'appstoreconnect-v1' }));
  const s = createSign('SHA256'); s.update(`${head}.${body}`);
  return `${head}.${body}.${b64u(s.sign({ key: pem, dsaEncoding: 'ieee-p1363' }))}`;
}
async function api(method, path, body) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, { method, headers: { Authorization: `Bearer ${jwt()}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); const j = t ? JSON.parse(t) : {};
  if (!r.ok) { const e = new Error(`${method} ${path} → ${r.status}: ${(j.errors || []).map((x) => `${x.code} ${x.detail || x.title}`).join(' | ')}`); e.status = r.status; e.body = j; throw e; }
  return j;
}
async function all(path) { const out = []; let next = path; while (next) { const j = await api('GET', next); out.push(...(j.data || [])); next = j.links?.next ? j.links.next.replace('https://api.appstoreconnect.apple.com', '') : null; } return out; }

const TUR = { consumable: 'CONSUMABLE', 'non-consumable': 'NON_CONSUMABLE', 'non-renewing': 'NON_RENEWING_SUBSCRIPTION' };
const kume = (u) => (u.id.startsWith('odi.kristal') ? 'kristal' : u.id.startsWith('odi.jeton') ? 'jeton' : u.id.startsWith('odi.hiz') ? 'hiz' : 'paket');
const NOT = 'Satın alma oyunda Profil > Mağaza ekranından yapılır. Ürün içerikleri (jeton, kristal, hızlandırıcı, kostüm) ödeme sonrası sunucu tarafından RevenueCat makbuz doğrulamasıyla oyuncunun hesabına verilir. Jeton ve kristal kamp binalarını kurmak ve hızlandırmak içindir; bölüm geçirten bir şey satılmaz.';

const katalog = JSON.parse(readFileSync(resolve(root, 'marketing/magaza/iap-urunler.json'), 'utf8')).urunler;

const mevcut = await all(`/v1/apps/${APP_ID}/inAppPurchasesV2?limit=200`);
console.log(`App Store Connect'te mevcut ${mevcut.length} ürün:`, mevcut.map((x) => `${x.attributes.productId} (${x.attributes.state})`).join(', ') || '-');
for (const u of KURU ? [] : katalog) {
  console.log(`\n== ${u.id} (${u.tur}, ${u.fiyatTry} TL)`);
  let iap = mevcut.find((x) => x.attributes.productId === u.id);
  if (!iap) {
    iap = (await api('POST', '/v2/inAppPurchases', { data: { type: 'inAppPurchases', attributes: { name: u.tr.ad, productId: u.id, inAppPurchaseType: TUR[u.tur], reviewNote: NOT, familySharable: false }, relationships: { app: { data: { type: 'apps', id: APP_ID } } } } })).data;
    console.log('  oluşturuldu', iap.id);
  } else {
    await api('PATCH', `/v2/inAppPurchases/${iap.id}`, { data: { type: 'inAppPurchases', id: iap.id, attributes: { name: u.tr.ad, reviewNote: NOT } } });
    console.log('  zaten var', iap.id, iap.attributes.state);
  }
  const id = iap.id;

  // yerelleştirmeler
  const locs = await all(`/v2/inAppPurchases/${id}/inAppPurchaseLocalizations?limit=50`);
  for (const [locale, t] of [['tr', u.tr], ['en-US', u.en]]) {
    const l = locs.find((x) => x.attributes.locale === locale);
    if (l) await api('PATCH', `/v1/inAppPurchaseLocalizations/${l.id}`, { data: { type: 'inAppPurchaseLocalizations', id: l.id, attributes: { name: t.ad, description: t.aciklama } } });
    else await api('POST', '/v1/inAppPurchaseLocalizations', { data: { type: 'inAppPurchaseLocalizations', attributes: { locale, name: t.ad, description: t.aciklama }, relationships: { inAppPurchaseV2: { data: { type: 'inAppPurchases', id } } } } });
  }
  console.log('  yerelleştirme tr + en-US');

  // fiyat: Türkiye taban bölge, katalog fiyatına eşit fiyat noktası
  const pps = await all(`/v2/inAppPurchases/${id}/pricePoints?filter[territory]=${TERRITORY}&limit=200`);
  const pp = pps.find((p) => Math.abs(Number(p.attributes.customerPrice) - u.fiyatTry) < 0.001);
  if (!pp) { console.error(`  ! ${u.fiyatTry} TL fiyat noktası yok; yakın olanlar:`, pps.map((p) => p.attributes.customerPrice).filter((c) => Math.abs(Number(c) - u.fiyatTry) < 20).join(', ')); }
  else {
    try {
      await api('POST', '/v1/inAppPurchasePriceSchedules', { data: { type: 'inAppPurchasePriceSchedules', relationships: { inAppPurchase: { data: { type: 'inAppPurchases', id } }, baseTerritory: { data: { type: 'territories', id: TERRITORY } }, manualPrices: { data: [{ type: 'inAppPurchasePrices', id: '${fiyat}' }] } } }, included: [{ type: 'inAppPurchasePrices', id: '${fiyat}', attributes: { startDate: null }, relationships: { inAppPurchaseV2: { data: { type: 'inAppPurchases', id } }, inAppPurchasePricePoint: { data: { type: 'inAppPurchasePricePoints', id: pp.id } } } }] });
      console.log(`  fiyat ${pp.attributes.customerPrice} TL (taban ${TERRITORY})`);
    } catch (e) { console.error('  ! fiyat:', e.message); }
  }

  // satış bölgesi: yalnız Türkiye
  try {
    await api('POST', '/v1/inAppPurchaseAvailabilities', { data: { type: 'inAppPurchaseAvailabilities', attributes: { availableInNewTerritories: false }, relationships: { inAppPurchase: { data: { type: 'inAppPurchases', id } }, availableTerritories: { data: [{ type: 'territories', id: TERRITORY }] } } } });
    console.log('  satış bölgesi: yalnız Türkiye');
  } catch (e) { console.error('  ! bölge:', e.message); }

  // inceleme ekran görüntüsü
  const g = GORSEL ? resolve(GORSEL, `${kume(u)}.png`) : null;
  if (g && existsSync(g)) {
    try {
      const old = await api('GET', `/v2/inAppPurchases/${id}/appStoreReviewScreenshot`).catch(() => null);
      if (old?.data?.id) await api('DELETE', `/v1/inAppPurchaseAppStoreReviewScreenshots/${old.data.id}`);
      const buf = readFileSync(g); const size = statSync(g).size;
      const res = (await api('POST', '/v1/inAppPurchaseAppStoreReviewScreenshots', { data: { type: 'inAppPurchaseAppStoreReviewScreenshots', attributes: { fileName: basename(g), fileSize: size }, relationships: { inAppPurchaseV2: { data: { type: 'inAppPurchases', id } } } } })).data;
      for (const op of res.attributes.uploadOperations) {
        const part = buf.subarray(op.offset, op.offset + op.length);
        const h = Object.fromEntries((op.requestHeaders || []).map((x) => [x.name, x.value]));
        const r = await fetch(op.url, { method: op.method, headers: h, body: part });
        if (!r.ok) throw new Error(`yükleme ${r.status}`);
      }
      await api('PATCH', `/v1/inAppPurchaseAppStoreReviewScreenshots/${res.id}`, { data: { type: 'inAppPurchaseAppStoreReviewScreenshots', id: res.id, attributes: { uploaded: true, sourceFileChecksum: createHash('md5').update(buf).digest('hex') } } });
      console.log('  inceleme görseli', basename(g));
    } catch (e) { console.error('  ! görsel:', e.message); }
  }
}
if (!KURU) {
const son = await all(`/v1/apps/${APP_ID}/inAppPurchasesV2?limit=200`);
console.log('\nSon durum:', son.map((x) => `${x.attributes.productId}=${x.attributes.state}`).join(', '));
}
