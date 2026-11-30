/**
 * Sosyal katman bağlantısı: tek @odi/net istemcisi (uygulama genelinde), çevrimdışı kuyruk, ekonomi eşitleme.
 * Sunucu yoksa oyun tamamen çevrimdışı oynanır; bot modunda hiç başlatılmaz (window.__odi sözleşmesi aynı kalır).
 *
 * Ekonomi kuralı: bağlıyken sunucu cüzdanı tek doğru kaynaktır. Yerel `coins` = sunucu jetonu + bekleyenler
 * (kuyruktaki bölüm jetonları + gönderilmemiş yerel ödüller − gönderilmemiş harcamalar).
 */
import { create } from 'zustand';
import { useMemo } from 'react';
import { createClient, NetError, newRunId, type NetClient } from '@odi/net';
import { bindNet, useNet } from '@odi/net/store';
import { CAMP_CHEERS, SHOP, kilitOzeti, kilitRefOku, LOCAL_JETON_CARRY_MAX, LOCAL_JETON_DAILY_MAX, WAR_REGIONS, type CampState, type InboxItem, type LevelSpec, type OpMap, type ProgressAck, type ProgressSubmit, type RunResult } from '@odi/shared';
import { COSMETICS, SKILL_TREE, CARDS, campLevelCosmetics, earnedCampCosmetics } from '@odi/content';
import { bindEvents } from './events/store';
import { platform } from './platform';
import { ownsSkill, useStore, type Toast } from './store';
import { bindFriends } from './friends/state';
import { bindComm, refreshComm } from './comm/state';
import { bindTeamRace } from './teamrace/state';
import { bindCodes } from './codes/Codes';
import { bindPhotos } from './foto/foto-store';
import { bindPush } from './bildirim/bildirim';
import { bindTeamApply } from './screens/team/apply';
import { bindOdiColor } from './look';
import { bindKg } from './camp/gorev/state';
import { createCoinEstimate, createOutbox, reconcileCoins, type OutItem } from './outbox';
import { createOdemeKuyrugu, type GonderSonuc } from './odeme-kuyrugu';
import { bekleyenGun, bekleyenNe, ledgerKey, odulDurumu, type DurumKaynak, type GunlukSinir, type Kredi, type OdulDurum } from './odul-durum';

declare const __ODI_E2E__: boolean | undefined;
/** yalnız uçtan uca test derlemesi (VITE_ODI_E2E=1): harness istemci durumunu okur (kopma-e2e) */
const E2E = typeof __ODI_E2E__ !== 'undefined' && !!__ODI_E2E__;
const K = { token: 'odi.net.token', queue: 'odi.net.queue', outbox: 'odi.net.outbox', sent: 'odi.net.sent', kredi: 'odi.net.kredi', gunluk: 'odi.net.gunluk' } as const;
const MECHANICS = new Set(['kosu', 'yuzme', 'trambolin', 'makine', 'impuls', 'ruya', 'boss']);
/** wallet.local şeması: tek kayıtta en çok bu kadar jeton (apps/server/src/schemas.ts); devir zaten DEVIR_MAX (3000) ile sınırlı */
const LOCAL_JETON_PER_CALL = 10_000;

export interface LastRun { runId: string; state: 'gonderiliyor' | 'kuyrukta' | 'tamam' | 'hata' | 'yok'; ack?: ProgressAck; error?: string; biome: string; level: number; completed: boolean; /** yarış koşusuysa oda kimliği (yarış sonucu sunucunun lig puanını gösterir) */ raceId?: string }
interface SocialState {
  /** sunucu adresi var mı (yoksa sosyal katman kapalı) */
  enabled: boolean;
  /** en az bir kez bağlanmaya çalışıldı mı (iskelet yerine hata kartı göstermek için) */
  tried: boolean;
  queued: number; queuedCoins: number;
  outbox: OutItem[];
  lastRun: LastRun | null;
  bonuses: OpMap['me.bonuses']['res'] | null;
  /** takma ad kartı bu oturumda ertelendi mi */
  onboardDismissed: boolean;
  /**
   * yerel ödüllerin sunucu yanıtı (ledgerId → istenen / hesaba geçen; kalıcı, son 300): sonuç kartı, Hazine penceresi ve başarım
   * bildirimi hesaba geçeni yazar, günlük sınır kestiyse eksik kısmı söyler (YN-200, odul-durum.ts)
   */
  krediler: Record<string, Kredi>;
  /**
   * günlük yerel ödül sınırının sunucudan son okunan durumu (kalıcı; YN-269): Bugün sekmesi "Günlük ödül jetonu: X / 1.500" yazar,
   * çevrimdışıyken son bilinen değer; `resetAt` geçince (yeni gün) sayı yazılmaz. Bilinmiyorsa null.
   */
  gunluk: GunlukSinir | null;
  /** 1.2.0 hesap kurtarma: bu cihazın oturumu başka cihaza taşındı (sunucu TASINDI); bağlantı durur, Ayarlar seçenekleri söyler */
  tasindi: string | null;
}
export const useSocial = create<SocialState>()(() => ({ enabled: false, tried: false, queued: 0, queuedCoins: 0, outbox: [], lastRun: null, bonuses: null, onboardDismissed: false, krediler: {}, gunluk: null, tasindi: null }));

let client: NetClient | null = null;
export const getNet = () => client;

const store = () => platform().storage;
async function readJson<T>(k: string, d: T): Promise<T> { try { const v = await store().getItem(k); return v ? JSON.parse(v) as T : d; } catch { return d; } }
const writeJson = (k: string, v: unknown) => { void store().setItem(k, JSON.stringify(v)).catch(() => undefined); };

export function toast(icon: string, title: string, text?: string, tone: Toast['tone'] = 'accent'): void {
  useStore.setState((s) => ({ toasts: [...s.toasts, { id: Date.now() + Math.random(), icon, title, text, tone }] }));
}
/** Türkçe hata metni */
export function errText(e: unknown): string {
  if (e instanceof NetError) {
    if (e.code === 'CEVRIMDISI' || e.code === 'KAPALI') return 'Sunucuya bağlı değilsin. Bağlantı gelince tekrar dene.';
    // istek gitti ama yanıt gelmeden bağlantı koptu: sunucu işlemi yapmış olabilir; bağlanınca durum kendiliğinden yenilenir
    if (e.code === 'KOPTU') return 'Bağlantı koptu. Yeniden bağlanınca son durumu göreceksin; olmadıysa bir daha dene.';
    if (e.code === 'ZAMAN_ASIMI') return 'Sunucu geç yanıt verdi; bir daha dener misin?';
    return e.message;
  }
  return 'Bir şeyler ters gitti; bir daha dener misin?';
}
/**
 * Tekrar korumalı istek (aynı istek kimliği sunucuda bir kez işlenir: chat.send cid, progress.submit runId, wallet.local ledgerId):
 * yanıt gelmeden bağlantı koparsa (KOPTU) bir kez daha gönderilir; istemci bağlantı gelene kadar (zaman aşımına dek) bekler.
 */
export async function callSafe<O extends keyof OpMap>(op: O, data: OpMap[O]['req']): Promise<OpMap[O]['res']> {
  const c = client; if (!c) throw new NetError('KAPALI', 'Sunucu adresi yok.');
  try { return await c.call(op, data); } catch (e) { if (e instanceof NetError && e.code === 'KOPTU') return c.call(op, data); throw e; }
}
/** isteği çalıştır, hata olursa nazik bir bildirim göster; başarısızsa null */
export async function act<O extends keyof OpMap>(op: O, data: OpMap[O]['req']): Promise<OpMap[O]['res'] | null> {
  if (!client) { toast('📡', 'Sosyal özellikler kapalı', 'Sunucu adresi yok.'); return null; }
  try { return await client.call(op, data); } catch (e) { platform().haptic('error'); toast('🙈', 'Olmadı', errText(e), 'bronze'); return null; }
}

// ------------------------------------------------------------------ ekonomi eşitleme
function pendingJeton(): number {
  const s = useSocial.getState();
  return s.queuedCoins + s.outbox.reduce((a, o) => a + (o.k === 'local' ? o.jeton : -o.jeton), 0);
}
/**
 * Üst çubuk = sunucu cüzdanı + bekleyenler. Outbox ya da bölüm sonu (progress.submit) kaydı sunucuya gitmiş ama yanıtı alınmamışken
 * (sunucunun olayı yanıttan önce gelir; zaman aşımı, kopma ve yeniden bağlanma boyunca) gelen cüzdan o kaydı içerebilir: değer
 * cüzdandan değil, tahminden yürür (ayrıntı: outbox.ts `createCoinEstimate`; MK-035, MK-036, MK-038). Bu sürede üst çubuktaki kum
 * saati "Kaydediliyor…" der (ui/social.tsx).
 */
const tahmin = createCoinEstimate();
const unanswered = () => outbox_.unanswered() || !!client?.submitting();
function mirrorCoins(): void {
  const n = useNet.getState();
  if (n.status !== 'bağlı' || !n.wallet) return;
  const coins = tahmin.next({ wallet: n.wallet.jeton, pending: pendingJeton(), unanswered: unanswered(), current: useStore.getState().coins });
  if (useStore.getState().coins !== coins) useStore.setState({ coins });
}
export const usePending = () => useSocial((s) => s.queuedCoins + s.outbox.reduce((a, o) => a + (o.k === 'local' ? o.jeton : -o.jeton), 0));

let sent = new Set<string>();

// ------------------------------------------------------------------ yerel ödülün hesaba geçeni (YN-200)
const KREDI_MAX = 300;
function kayitKredi(id: string, k: Kredi): void {
  const all = { ...useSocial.getState().krediler, [id]: k };
  const keys = Object.keys(all); const krediler = keys.length > KREDI_MAX ? Object.fromEntries(keys.slice(-KREDI_MAX).map((x) => [x, all[x]!])) : all;
  useSocial.setState({ krediler }); writeJson(K.kredi, krediler);
}
/**
 * sunucu yanıtındaki günlük sınır durumu (wallet.local, wallet.get); eski sunucu `dailyResetAt` göndermez: o zaman kaydedilmez.
 * Karar 54: bekleyen ödül (`carry`) ve bugün bekleyenden hesaba geçen (`carriedToday`); bugün yeni geçen kısım bir kez söylenir
 * (son bilinen durum kalıcı: aynı günün ikinci okuması yeniden söylemez).
 */
function kayitGunluk(r: { dailyLeft?: number; dailyResetAt?: number; carry?: number; carriedToday?: number }): void {
  if (typeof r.dailyLeft !== 'number' || typeof r.dailyResetAt !== 'number') return;
  const prev = useSocial.getState().gunluk;
  const gunluk: GunlukSinir = { left: r.dailyLeft, resetAt: r.dailyResetAt, ...(typeof r.carry === 'number' ? { carry: r.carry, carried: r.carriedToday ?? 0 } : {}) };
  useSocial.setState({ gunluk }); writeJson(K.gunluk, gunluk);
  const yeni = (gunluk.carried ?? 0) - (prev && prev.resetAt === gunluk.resetAt ? prev.carried ?? 0 : 0);
  if (yeni > 0) toast('🪙', 'Bekleyen ödül hesabında', `Günlük sınırı aşıp bekleyen ${yeni.toLocaleString('tr-TR')} jeton bugün hesabına geçti.${(gunluk.carry ?? 0) > 0 ? ` ${gunluk.carry!.toLocaleString('tr-TR')} jeton daha bekliyor.` : ''}`, 'green');
}
/** Bugün sekmesi açılınca günlük sınırı sunucudan oku (bağlı değilse son bilinen kalır) */
export function gunlukYenile(): void {
  const c = client; if (!c || c.status !== 'bağlı') return;
  void c.call('wallet.get', {}).then(kayitGunluk).catch(() => undefined);
}
function durumKaynak(s = useSocial.getState()): DurumKaynak {
  return { krediler: s.krediler, bekleyen: new Set(s.outbox.flatMap((o) => (o.k === 'local' ? [o.ledgerId] : []))), sosyal: s.enabled, bagli: useNet.getState().status === 'bağlı' };
}
/** defter kaydının jetonu hesaba geçti mi (sonuç ekranı dışındaki pencereler için anlık okuma; Hazine penceresi) */
export const odulNe = (g: { at?: number; reason: string }): OdulDurum => odulDurumu(g, durumKaynak());
/** sonuç ekranı: yanıt gelince yeniden çizilir */
export function useOdulKaynak(): DurumKaynak {
  const krediler = useSocial((s) => s.krediler); const outbox = useSocial((s) => s.outbox); const enabled = useSocial((s) => s.enabled);
  const bagli = useNet((s) => s.status === 'bağlı');
  return useMemo(() => ({ krediler, bekleyen: new Set(outbox.flatMap((o) => (o.k === 'local' ? [o.ledgerId] : []))), sosyal: enabled, bagli }), [krediler, outbox, enabled, bagli]);
}
/**
 * Sunucu günlük yerel ödül sınırıyla kesti: kaydın başarım bildirimi (sırada ya da ekranda) hesaba geçeni yazar; genel "sınır doldu"
 * bildirimi tek kalır, eksik toplamı büyür (her kesilen kayıt için ayrı bildirim yoktu ama art arda altı tane geliyordu).
 * Bildirim bölüm rotasında bekler, sonuç ekranında ve haritada görünür; sonuç kartı ayrıca satırla söyler.
 */
function sinirKesti(reason: string, eksik: number, gun?: number, kayip = 0): void {
  useStore.getState().odulKesildi(reason, eksik, gun, kayip);
  useStore.setState((s) => {
    const i = s.toasts.findIndex((t) => t.sinir != null);
    const toplam = (i >= 0 ? s.toasts[i]!.sinir! : 0) + eksik;
    const kayipTop = (i >= 0 ? s.toasts[i]!.sinirKayip ?? 0 : 0) + kayip;
    const trs = (n: number) => n.toLocaleString('tr-TR');
    // bekleyen ödül tavanı: tavanı aşan kısım eklenmedi, ayrıca söylenir (kalan kısım yine bekleyen ödülde)
    const dolu = `bekleyen ödül en çok ${trs(LOCAL_JETON_CARRY_MAX)} jeton olabilir.`;
    const ne = kayipTop > 0
      ? (gun && kayipTop < toplam ? `${trs(toplam - kayipTop)} jeton bekleyen ödül olarak ${bekleyenNe(gun)} hesabına geçecek; ${trs(kayipTop)} jeton eklenmedi: ${dolu}` : `${trs(toplam)} jeton eklenmedi: ${dolu}`)
      : gun ? `${trs(toplam)} jeton kaybolmadı: bekleyen ödül olarak ${bekleyenNe(gun)} hesabına geçecek.` : `${trs(toplam)} jeton eklenmedi; sınır yarın yenilenir.`;
    const t: Toast = { id: i >= 0 ? s.toasts[i]!.id : Date.now() + Math.random(), icon: '🪙', title: 'Günlük ödül sınırı doldu', text: `Görev, sandık, hazine ve başarım jetonlarından günde en çok ${LOCAL_JETON_DAILY_MAX.toLocaleString('tr-TR')} jeton hesaba geçer. ${ne}`, tone: 'bronze', sinir: toplam, ...(kayipTop > 0 ? { sinirKayip: kayipTop } : {}) };
    return { toasts: i >= 0 ? s.toasts.map((x, j) => (j === i ? t : x)) : [...s.toasts, t] };
  });
}
/** yerel deftere yazılan meta ödüllerinin jetonunu sunucuya kuyrukla (bölüm jetonu progress.submit ile gider) */
function scanLedger(): void {
  const ledger = useStore.getState().meta.ledger;
  const add: OutItem[] = [];
  for (const g of ledger) {
    if (g.reason.startsWith('bolum:') || g.reason.startsWith('sunucu:')) continue;
    const jeton = g.items.filter((i) => i.kind === 'jeton').reduce((a, i) => a + i.amount, 0);
    const id = ledgerKey(g.at, g.reason);
    if (jeton <= 0 || sent.has(id)) continue;
    sent.add(id); add.push({ k: 'local', ledgerId: id, jeton, reason: g.reason.slice(0, 60) });
  }
  if (!add.length) return;
  writeJson(K.sent, [...sent].slice(-300));
  setOutbox([...useSocial.getState().outbox, ...add]);
}
function setOutbox(outbox: OutItem[]): void { useSocial.setState({ outbox }); writeJson(K.outbox, outbox); mirrorCoins(); void outbox_.flush(); }

/**
 * Outbox (MK-035, ayrıntı: outbox.ts): tur sürerken gelen tetik kaybolmaz; bağlantı kaynaklı hata kaydı bir sonraki bağlanışa,
 * geçici ret (HIZ, ZAMAN_ASIMI, SUNUCU) kısa süre sonraya bırakır; yanıttaki cüzdan uygulanır (olay kaybolsa da üst çubuk doğru).
 */
const outbox_ = createOutbox({
  client: () => client,
  items: () => useSocial.getState().outbox,
  save: (outbox) => { useSocial.setState({ outbox }); writeJson(K.outbox, outbox); mirrorCoins(); },
  onWallet: (wallet) => useNet.setState({ wallet }),
  onLocal: (item, r) => {
    kayitGunluk(r);
    if (item.reason === 'devir') { if (r.credited > 0) toast('🪙', 'Cihazdaki jetonların hesabında', `${r.credited} jeton aktarıldı.`, 'green'); return; }
    // aynı kaydın yeniden gönderimi (yanıtı kaybolmuştu, ya da gönderilen listesi kısaldı) sunucunun kayıtlı yanıtını döner: bir kez söylenir
    const once = useSocial.getState().krediler[item.ledgerId];
    // karar 54: yanıtta bekleyen ödül varsa aşan kısım kaybolmadı (sonraki günlerde geçer); yoksa sunucu eski kuralla kesti.
    // Bekleyen ödül tavanı: `carryAdded` bu kaydın bekleyene yazılan kısmı; kalan eklenmedi (`kayip`). Alan yoksa (eski sunucu ya da
    // göç 17'den önceki kaydın yinelenen yanıtı) eksik kısmın tamamı bekleyende sayılır (tavandan önceki kural).
    const eksik = Math.max(0, item.jeton - r.credited);
    const tavanli = typeof r.carryAdded === 'number';
    const kayip = tavanli ? Math.max(0, eksik - r.carryAdded!) : 0;
    const gun = typeof r.carry === 'number' && eksik > 0 && kayip < eksik ? bekleyenGun(r.carry) : undefined;
    kayitKredi(item.ledgerId, { jeton: item.jeton, credited: r.credited, ...(gun ? { gun } : {}), ...(kayip > 0 ? { kayip } : {}) });
    if (!once && eksik > 0) sinirKesti(item.reason, eksik, gun, kayip);
  },
  onSpend: (_, r) => applyServerSkills(r.skills),
  onAck: (_, jeton) => tahmin.credit(jeton),
  onSettled: () => mirrorCoins(),
  onDrained: () => void reconcile(),
});
const flushOutbox = () => outbox_.flush();

/**
 * Uzlaşma: outbox ve ilerleme kuyruğu boşken (bağlanınca ve outbox boşalınca) sunucu cüzdanı okunur; üst çubuk = sunucu + bekleyen
 * değilse sunucu kazanır ve tanı yazılır (yalnız sayılar; kişisel veri yok).
 */
const uzlasma = { runs: 0, fixes: 0, last: null as null | { shown: number; server: number; known: number | null } };
let reconciling = false;
async function reconcile(): Promise<void> {
  const c = client;
  const idle = () => { const s = useSocial.getState(); return !s.outbox.length && !s.queued; };
  if (!c || c.status !== 'bağlı' || reconciling || !idle()) return;
  reconciling = true;
  try {
    const res = await c.call('wallet.get', {}); const { wallet } = res;
    kayitGunluk(res);
    if (c.status !== 'bağlı' || !idle()) return; // arada yeni kayıt geldi: bir sonraki boşalmada
    uzlasma.runs++;
    const shown = useStore.getState().coins; const known = useNet.getState().wallet?.jeton ?? null;
    const { coins, diff } = reconcileCoins({ shown, server: wallet.jeton, pending: pendingJeton() });
    if (diff !== 0 || known !== wallet.jeton) {
      uzlasma.fixes++; uzlasma.last = { shown, server: wallet.jeton, known };
      console.warn(`[cüzdan] uzlaşma: üst çubuk ${shown}, istemcideki cüzdan ${known ?? '-'}, sunucu ${wallet.jeton}; sunucu değeri alındı`);
    }
    useNet.setState({ wallet });
    tahmin.set(coins, pendingJeton());
    if (useStore.getState().coins !== coins) useStore.setState({ coins });
  } catch { /* bağlantı koptu: bir sonraki bağlanışta */ } finally { reconciling = false; }
}

/** sunucudaki yetenekleri yerel yetenek ağacına işle (yalnızca ekler) */
function applyServerSkills(ids: string[]): void {
  const s = useStore.getState();
  const skills = { ...s.skills } as Record<string, number | boolean>;
  let changed = false;
  for (const id of ids) {
    const node = SKILL_TREE.find((n) => n.id === id);
    if (!node || ownsSkill(s.skills, id)) continue;
    const cur = skills[node.key];
    skills[node.key] = typeof cur === 'number' ? Math.max(cur, node.level ?? 1) : true;
    changed = true;
  }
  if (changed) useStore.setState({ skills: skills as unknown as typeof s.skills });
}

/** Yetenek satın alma: bağlıyken sunucu doğrular; çevrimdışıyken yerelde alınır ve harcama kuyruğa yazılır. */
export async function buySkill(id: string): Promise<boolean> {
  const node = SKILL_TREE.find((n) => n.id === id); if (!node) return false;
  if (client && client.status === 'bağlı') {
    const r = await act('wallet.spend', { jeton: node.cost, reason: `yetenek:${id}` });
    if (!r) return false;
    applyServerSkills(r.skills);
    return true;
  }
  const ok = useStore.getState().buySkill(id);
  if (ok && client) setOutbox([...useSocial.getState().outbox, { k: 'spend', id, jeton: node.cost, reason: `yetenek:${id}` }]);
  return ok;
}

/** sunucudan gelen kozmetik/kart/kalkanı yerel meta'ya işle (jetonsuz; jeton cüzdandan yansır) */
export function applyServerItems(items: Pick<InboxItem, 'kind' | 'amount' | 'ref'>[]): void {
  const s = useStore.getState();
  const owned = new Set(s.meta.cosmetics.owned); const cards = new Set(s.meta.cards);
  let shields = s.teamShields; let changed = false;
  for (const it of items) {
    if (it.kind === 'kozmetik' && it.ref && COSMETICS.some((c) => c.id === it.ref) && !owned.has(it.ref)) { owned.add(it.ref); changed = true; }
    else if (it.kind === 'kart' && it.ref && CARDS.some((c) => c.id === it.ref) && !cards.has(it.ref)) { cards.add(it.ref); changed = true; }
    else if (it.kind === 'kalkan' && it.amount > 0) { shields += it.amount; changed = true; }
  }
  if (!changed) return;
  useStore.getState().applyServerMeta({ cosmetics: [...owned], cards: [...cards], teamShields: shields });
}

/** kamp bina seviyesiyle açılan kozmetikler (sunucu da profiline yazar; burada beklemeden yerel Dolap'a eklenir) */
function syncCampUnlocks(camp: CampState): void {
  const lv = (b: string) => camp.buildings.find((x) => x.id === b)?.level ?? 0;
  // bina seviyesiyle ve Kamp Seviyesiyle açılan kozmetikler (sunucu verir; burada Dolap'a hemen yansır)
  const ids = [...earnedCampCosmetics(lv), ...campLevelCosmetics(camp.xp?.level ?? 0)]; const s = useStore.getState();
  if (ids.some((id) => !s.meta.cosmetics.owned.includes(id))) s.applyServerMeta({ cosmetics: ids, cards: [], teamShields: s.teamShields });
}

// ------------------------------------------------------------------ bölüm sonu
const sanitizeMechanic = (m: string) => (MECHANICS.has(m) ? m : 'kosu') as ProgressSubmit['mechanic'];
/** Her koşu sunucuya gider (çevrimdışıysa kalıcı kuyruğa). Dönen runId sonuç ekranında katkı satırlarını eşler. */
/** progress.submit gövdesi (saf; sınırlar sunucunun şemasıyla aynı) */
export function runPayload(runId: string, spec: LevelSpec, r: RunResult, raceId?: string): ProgressSubmit {
  return {
    // Rahat deneme (karar 42): bayrakla gider, sunucu en çok 1 yıldız kabul eder ve rekabet puanı yazmaz
    runId, level: spec.number, completed: r.completed, stars: r.completed ? (r.rahat ? Math.min(1, r.stars) : r.stars) : 0, ...(r.rahat && !raceId ? { rahat: true } : {}), score: Math.max(0, Math.min(50_000, Math.round(r.score))),
    timeSec: Math.max(5, Math.min(3600, Math.round(r.timeSec))), coins: Math.max(0, Math.min(400, Math.round(r.coins))),
    biome: spec.biome as ProgressSubmit['biome'], mechanic: sanitizeMechanic(spec.mechanic), ...(raceId ? { raceId } : {}),
    // altın koklea (Takım Akışı kartı): bölümün bildirdiği sayı, 0-3
    ...(r.completed && Number(r.extra?.cochleas) > 0 ? { cochleas: Math.max(0, Math.min(3, Math.floor(Number(r.extra?.cochleas)))) } : {}),
    // Tedavi Odası: bölümde kullanılan malzemeler (sunucu envanterden bir kez düşer); yarışta malzeme yok
    ...(!raceId && r.remediesUsed?.length ? { remediesUsed: r.remediesUsed.filter((u) => u.count > 0).slice(0, 12).map((u) => ({ id: u.id, count: Math.min(9, Math.floor(u.count)) })) } : {}),
  };
}

export function submitRun(spec: LevelSpec, r: RunResult, raceId?: string): string {
  const runId = newRunId();
  const base: LastRun = { runId, state: 'gonderiliyor', biome: spec.biome, level: spec.number, completed: r.completed, ...(raceId ? { raceId } : {}) };
  if (!client) { useSocial.setState({ lastRun: { ...base, state: 'yok' } }); return runId; }
  const data = runPayload(runId, spec, r, raceId);
  useSocial.setState({ lastRun: { ...base, state: client.status === 'bağlı' ? 'gonderiliyor' : 'kuyrukta' } });
  const set = (p: Partial<LastRun>) => useSocial.setState((s) => (s.lastRun?.runId === runId ? { lastRun: { ...s.lastRun, ...p } } : {}));
  client.submitProgress(data).then((ack) => {
    set({ state: 'tamam', ack });
    if (useNet.getState().team) { void client?.call('raid.state', {}).then((x) => useNet.setState({ raid: x.raid })).catch(() => undefined); }
  }, (e) => set({ state: 'hata', error: errText(e) }));
  return runId;
}

/** savaş hedeflerine göre bu biyomun puanının yazılacağı bölge (sunucudaki kuralın aynısı) */
export function regionForBiome(targets: string[], biome: string): { id: string; name: string } | null {
  for (const id of targets) { const r = WAR_REGIONS.find((x) => x.id === id); if (r && id !== 'merkez' && r.biomes.includes(biome)) return r; }
  return targets.includes('merkez') ? WAR_REGIONS.find((r) => r.id === 'merkez')! : null;
}

// ------------------------------------------------------------------ başlatma
/**
 * Bekleyen mağaza ödemeleri (YN-285, odeme-kuyrugu.ts): ödeme alınıp sunucuya işlenemeyen makbuz kalıcı depoda; bağlanınca
 * (uygulama açılışı dahil) yeniden gönderilir. Sunucu aynı işlemi bir kez işler.
 */
export const odemeKuyrugu = createOdemeKuyrugu({
  storage: { getItem: (k) => store().getItem(k), setItem: (k, v) => store().setItem(k, v) },
  purchase: (req) => { const c = client; if (!c) return Promise.reject(new NetError('KAPALI', 'Sunucu adresi yok.')); return c.call('shop.purchase', req); },
  restore: () => { const c = client; if (!c) return Promise.reject(new NetError('KAPALI', 'Sunucu adresi yok.')); return c.call('shop.restore', {}); },
});
const urunAdi = (id: string) => SHOP.find((p) => p.id === id)?.name ?? id;
/** sunucunun işlediği mağaza ürünleri: cüzdan, kozmetik (Dolap), profil */
export function odemeIslendi(productIds: string[], wallet: OpMap['shop.purchase']['res']['wallet']): void {
  useNet.setState({ wallet });
  applyServerItems(productIds.flatMap((id) => (SHOP.find((p) => p.id === id)?.contents ?? []).filter((x) => x.kind === 'kozmetik').map((x) => ({ kind: 'kozmetik' as const, amount: 1, ref: x.ref ?? '' }))));
  void client?.call('profile.update', {}).catch(() => undefined);
}
/** kuyruktan kalıcı ret: ödeme alındı ama bu hesaba verilemiyor; nedeni dürüstçe */
export function odemeRetMetni(r: Extract<GonderSonuc, { k: 'ret' }>): string {
  return r.code === 'BASKA_HESAP'
    ? `${urunAdi(r.item.productId)}: bu mağaza işlemi başka bir oyun hesabına işlenmiş; aynı işlem ikinci hesaba verilmez.`
    : `${urunAdi(r.item.productId)}: ${r.message}`;
}
let odemeBosaltiliyor = false;
async function bekleyenOdemeler(c: NetClient): Promise<void> {
  const me = c.me; if (!me || odemeBosaltiliyor) return;
  odemeBosaltiliyor = true;
  try {
    const { sonuclar, tarama } = await odemeKuyrugu.bosalt(me.id);
    const islenen = sonuclar.filter((r) => r.k === 'islendi');
    const son = [...sonuclar].reverse().find((r) => r.k === 'islendi' || r.k === 'zaten')?.res;
    if (son) odemeIslendi(islenen.map((r) => r.item.productId), son.wallet);
    if (islenen.length) toast('🎉', 'Bekleyen satın alma hesabında', `${islenen.map((r) => urunAdi(r.item.productId)).join(', ')}: ödemesi alınmıştı, şimdi hesabına işlendi.`, 'gold');
    for (const r of sonuclar) if (r.k === 'ret') toast('🙈', 'Satın alma bu hesaba işlenemedi', odemeRetMetni(r), 'bronze');
    if (tarama?.restored.length) {
      odemeIslendi(tarama.restored.map((x) => x.productId), tarama.wallet);
      toast('🎉', 'Bekleyen satın alma hesabında', `${tarama.restored.map((x) => urunAdi(x.productId)).join(', ')}: mağazada tamamlanan ödeme hesabına işlendi.`, 'gold');
    }
  } catch { /* bir sonraki bağlanışta */ } finally { odemeBosaltiliyor = false; }
}

async function onConnected(c: NetClient): Promise<void> {
  // çevrimdışı ilerlemeyi hesaba taşı (yalnızca açık bölüm ve yıldız; ödül vermez) — kuyruktan önce gitsin diye ilk istek
  const s = useStore.getState(); const me = c.me;
  void bekleyenOdemeler(c);
  const best = Object.entries(s.progress).filter(([, p]) => p.stars > 0).map(([lvl, p]) => ({ level: Number(lvl), stars: p.stars, score: Math.min(50_000, p.best) }));
  const localTop = best.reduce((a, b) => Math.max(a, b.level), 0);
  if (me && localTop + 1 > me.highest && best.length) void c.call('progress.sync', { best: best.slice(0, 40) }).catch(() => undefined);
  try {
    const [sk, bonuses, camp] = await Promise.all([c.call('skills.list', {}), c.call('me.bonuses', {}), c.call('camp.state', {})]);
    applyServerSkills(sk.skills);
    useSocial.setState({ bonuses });
    useNet.setState({ camp: camp.camp, wallet: camp.wallet });
    const team = await c.call('team.detail', {});
    if (team.team) { const [w, r] = await Promise.all([c.call('war.state', {}), c.call('raid.state', {})]); useNet.setState({ war: w.war, raid: r.raid }); }
  } catch { /* bir sonraki bağlantıda */ }
  mirrorCoins();
}

let started = false;
export function startNet(): void {
  if (started) return;
  started = true;
  const url = platform().serverUrl();
  if (!url) { useSocial.setState({ enabled: false, tried: true }); return; }
  useSocial.setState({ enabled: true });
  void (async () => {
    sent = new Set(await readJson<string[]>(K.sent, []));
    const krediler = await readJson<Record<string, Kredi>>(K.kredi, {});
    if (krediler && typeof krediler === 'object' && !Array.isArray(krediler)) useSocial.setState({ krediler });
    const gunluk = await readJson<GunlukSinir | null>(K.gunluk, null);
    // bekleyen ödül alanları da geri yüklenir: yoksa her açılışta bugün bekleyenden geçen yeniden "yeni" sayılır ve
    // "Bekleyen ödül hesabında" bildirimi gün boyunca her açılışta tekrar çıkar (kayitGunluk `carried` farkına bakar)
    if (gunluk && typeof gunluk.left === 'number' && typeof gunluk.resetAt === 'number') useSocial.setState({ gunluk: { left: gunluk.left, resetAt: gunluk.resetAt, ...(typeof gunluk.carry === 'number' ? { carry: gunluk.carry, carried: typeof gunluk.carried === 'number' ? gunluk.carried : 0 } : {}) } });
    let outbox = await readJson<OutItem[]>(K.outbox, []);
    if (!Array.isArray(outbox)) outbox = [];
    // ilk kez hesap açılacaksa: cihazdaki çevrimdışı jeton bir kez hesaba devredilir (sunucu: yeni hesapta, en çok 3000);
    // devre dahil olan eski defter kayıtları ayrıca gönderilmez (iki kez sayılmasın)
    const hadToken = !!(await store().getItem(K.token).catch(() => null));
    if (!hadToken) {
      const st = useStore.getState();
      for (const g of st.meta.ledger) sent.add(ledgerKey(g.at, g.reason));
      writeJson(K.sent, [...sent].slice(-300));
      outbox = outbox.filter((o) => !(o.k === 'local' && o.reason === 'devir'));
      if (st.coins > 0) outbox = [{ k: 'local', ledgerId: `devir-${Date.now().toString(36)}`, jeton: Math.min(LOCAL_JETON_PER_CALL, Math.round(st.coins)), reason: 'devir' }, ...outbox];
      writeJson(K.outbox, outbox);
    }
    useSocial.setState({ outbox });
    client = createClient({
      url,
      // sunucu yeniden başlarken (güncelleme, yeniden açılış) bekleme en çok 8 sn: sunucu döndükten sonra ≤ 8 sn'de bağlanır (MK-019)
      maxBackoffMs: 8_000,
      // kopukken basılan işlem (sohbet iletisi, kamp) bağlantıyı 20 sn bekler: kısa yeniden başlatmada kaybolmaz, uzun kopuklukta açık hata
      offlineWaitMs: 20_000,
      // sunucu bağlantı başına 30 ileti/sn; bağlanınca giden ~35 yenileme isteğinin fazlası 'HIZ' ile düşmesin (MK-019)
      maxPerSec: 20,
      getToken: () => store().getItem(K.token),
      saveToken: (t) => (t ? store().setItem(K.token, t) : store().removeItem(K.token)),
      getQueue: () => readJson<ProgressSubmit[]>(K.queue, []),
      saveQueue: (q) => { useSocial.setState({ queued: q.length, queuedCoins: q.reduce((a, x) => a + (x.coins ?? 0), 0) }); writeJson(K.queue, q); mirrorCoins(); },
      onSubmitSettled: () => mirrorCoins(),
      // yanıt gelen koşunun hesaba geçen jetonu (yeniden gönderimde kayıtlı yanıt: cüzdanı eski olabilir, jetonu doğru)
      onSubmitAck: (_, ack) => tahmin.credit(ack.jeton),
      // 1.2.0: hesap başka cihazda (kurtarmayla) açıldı: yeni hesap açılmaz, oyuncuya seçenekler söylenir (Ayarlar › Hesap kurtarma)
      onFatal: (code, message) => { if (code === 'TASINDI') { useSocial.setState({ tasindi: message }); toast('📱', 'Hesabın başka bir cihazda açıldı', 'Ayarlar › Hesap kurtarma’dan devam edebilirsin.', 'bronze'); } },
    });
    const c = client;
    // bağlanınca İLK istek outbox: yanıtı kaybolmuş (sunucuda yazılmış) ödül, yenilemenin getirdiği cüzdandan önce kapanır;
    // aksi halde üst çubuk bir an "cüzdan + aynı ödül" (fazla) gösterir. Sonra uzlaşma (MK-035).
    c.onStatus((st) => { if (st === 'bağlı') void flushOutbox().then(reconcile); });
    bindNet(c);
    bindEvents(c);
    bindFriends(c); // arkadaşlık + özel mesaj olayları (istek, dm, okunmamış, bildirim şeridi)
    bindOdiColor(c); // Odi rengi: yerel tek kaynak ↔ sunucu profili
    bindComm(c); // iletişim: ayarlar, akış/soru güncellemeleri, bahsetme, ikili görev, usta–çırak
    bindTeamRace(c); // takım rekabeti: Takım Yarışı lobisi/eşleşme/sonuç, Takım Ligi
    bindCodes(c); // Kod Gir: yönetici modu sunucu durumuyla eşitlenir
    bindPhotos(c); // profil fotoğrafları (1.1.0): değişiklik olayı ve görünen oyuncuların toplu sorgusu
    bindPush(c); // anlık bildirimler (1.3.0): bağlanınca cihaz anahtarı ve bildirim ayarları
    bindTeamApply(c); // takım başvuruları: lider/yardımcı rozeti, karar bildirimi
    bindKg(c); // Kamp Görevleri: hikâye, günlük görevler, vakalar, kamp oyunları (docs/17-kamp-gorevleri.md)
    c.onStatus((st) => { if (st !== 'bağlanıyor') useSocial.setState({ tried: true }); if (st === 'bağlı') void onConnected(c); });
    c.onMe((me) => applyServerItems([...me.cosmetics.map((ref) => ({ kind: 'kozmetik' as const, amount: 1, ref })), ...me.cards.map((ref) => ({ kind: 'kart' as const, amount: 1, ref }))]));
    useNet.subscribe((n, p) => { if (n.wallet !== p.wallet || n.status !== p.status) mirrorCoins(); });
    c.on('camp.updated', () => { void c.call('me.bonuses', {}).then((b) => useSocial.setState({ bonuses: b })).catch(() => undefined); });
    useNet.subscribe((n, p) => { if (n.camp && n.camp !== p.camp) syncCampUnlocks(n.camp); }); // kampta açılan kozmetikler hemen Dolap'a
    c.on('team.extra.updated', () => { void c.call('me.bonuses', {}).then((b) => useSocial.setState({ bonuses: b })).catch(() => undefined); });
    c.on('team.updated', ({ team }) => { if (team) void c.call('war.state', {}).then((w) => useNet.setState({ war: w.war })).catch(() => undefined); });
    // var olan istek yerinde güncellenir (Yardım listesinde satır kaymaz, YN-115); yeni istek başa
    c.on('team.help', ({ request }) => useNet.setState((s) => (s.team ? { team: { ...s.team, help: s.team.help.some((h) => h.id === request.id) ? s.team.help.map((h) => (h.id === request.id ? request : h)) : [request, ...s.team.help] } } : {})));
    c.on('duyuru', ({ title, body }) => toast('📣', title, body, 'green')); // yönetici duyurusu oyundayken (30.11.2026)
    c.on('camp.helped', ({ name, seconds }) => toast('🤝', `${name} inşaatını hızlandırdı`, `−${fmtShort(seconds)}`, 'green'));
    c.on('camp.cheered', ({ name, kind }) => toast('👏', `${name} kampına tepki bıraktı`, CAMP_CHEERS.find((x) => x.id === kind)?.text, 'green'));
    c.on('team.gift', ({ gift }) => toast('🎁', 'Takım hediyesi geldi!', gift.reason, 'gold'));
    useStore.subscribe((n, p) => { if (n.meta.ledger !== p.meta.ledger) scanLedger(); });
    scanLedger();
    // güvenlik ağı: bağlıyken bekleyen ödül/harcama kalmışsa (geçici ret, yarış) kısa aralıkla yeniden dene; ledgerId ile tek yazılır
    setInterval(() => { if (useSocial.getState().outbox.length && c.status === 'bağlı') void flushOutbox(); }, 10_000);
    // ağ geri gelince ya da uygulama öne gelince beklemeden dene (bekleyen istekler korunur)
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => c.retryNow());
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') c.retryNow(); });
    }
    if (E2E && typeof window !== 'undefined') (window as unknown as { __ag?: unknown }).__ag = { social: useSocial, store: useStore, net: () => client, cuzdan: () => ({ ...outbox_.stats(), uzlasma: { ...uzlasma }, bekliyor: unanswered() }) };
    c.connect();
  })();
}

/**
 * 1.2.0 hesap kurtarma (hesap/gecis.ts): cihazın oturum anahtarını değiştir (null: yeni hesap açılsın) ve önceki hesabın bekleyen
 * kayıtlarını at (ilerleme kuyruğu, ödül/harcama kuyruğu, hesaba geçen kayıtlar, günlük sınır). `gonderilmis`: yeni hesabın yerel
 * defterinde zaten sayılmış kayıtlar (kurtarılan ilerlemeden açılan başarımlar sunucuya ikinci kez gönderilmesin). Bağlantı kapanır;
 * çağıran ardından uygulamayı yeniden kurar.
 */
export async function oturumuDegistir(token: string | null, gonderilmis: string[]): Promise<void> {
  try { client?.close(); } catch { /* yok */ }
  const st = store();
  const yaz = (k: string, v: string | null) => (v == null ? st.removeItem(k) : st.setItem(k, v)).catch(() => undefined);
  await Promise.all([
    yaz(K.token, token), yaz(K.queue, null), yaz(K.outbox, null), yaz(K.kredi, null), yaz(K.gunluk, null),
    yaz(K.sent, JSON.stringify(gonderilmis.slice(-300))),
  ]);
}

/** bağlantıyı şimdi dene (bekleme süresini sıfırlar; bekleyen istekler ve kuyruk korunur) */
export function reconnect(): void {
  if (!client) { started = false; startNet(); return; }
  if (client.status === 'bağlı' || client.status === 'bağlanıyor') return;
  useSocial.setState({ tried: false });
  if (client.status === 'kapalı') { client.close(); client.connect(); return; }
  client.retryNow();
}

/** ödül kutusundan al: cüzdan sunucudan yansır; kozmetik/kart/kalkan yerel meta'ya da işlenir */
export async function claimInboxItem(id: string): Promise<InboxItem | null> {
  if (!client) return null;
  try {
    const r = await client.call('inbox.claim', { id });
    useNet.setState((s) => ({ wallet: r.wallet, inboxCount: Math.max(0, s.inboxCount - 1) }));
    // 1.2.0 kilit hediyesi: "Al" deyince kapılar hemen açılır (bölümler, yerler; serbest yazı sunucudan)
    if (r.acik) { useStore.getState().setAcik(r.acik); void refreshComm(); toast('🔑', 'Kilit hediyesi açıldı', kilitOzeti(r.item.amount, kilitRefOku(r.item.ref)), 'green'); }
    applyServerItems([r.item]);
    return r.item;
  } catch (e) { toast('🙈', 'Alınamadı', errText(e), 'bronze'); return null; }
}

export function fmtShort(sec: number): string {
  if (sec >= 3600) return `${Math.floor(sec / 3600)} sa ${Math.round((sec % 3600) / 60)} dk`;
  if (sec >= 60) return `${Math.round(sec / 60)} dk`;
  return `${Math.max(0, Math.round(sec))} sn`;
}
