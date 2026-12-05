import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ComponentType, type ReactNode } from 'react';
import { magazaHediyesiIzle, useMagazaHediyeNoktasi } from './magaza-hediye';
import type { LevelSpec, PlayerSkills, RaceRoom, RunResult } from '@odi/shared';
import { DEFAULT_SKILLS, FIRSTS, HUMAN_JOURNEY } from '@odi/content';
import {
  calendarView, chestReady, dayKey, defaultMeta, ensureDaily, needsBiomeIntro, processRun, questDone, rahatOffer, rollLucky, settle, xpThreshold,
  type PlayerCore, type RunSummary,
} from '@odi/meta';
import type { LevelOptions } from '@odi/game-core/lite';
import type { LevelEase } from '@odi/level-gen';
import { audio, type Track } from '@odi/audio';
import { CelebrationLayer } from './celebrate/CelebrationLayer';
import { installUiFeedback } from './ui/feedback';
import { platform } from './platform';
import { installViewport, scrollAppTop } from './ui/viewport';
import { ArtDefs } from './ui/art';
import { CoachHost } from './ftue/Coach';
import { AcilisUyarilari } from './ui/AcilisUyarilari';
import { magazaDurumunuYukle } from './magaza-gorunum';
import { FtueDirector, ONCE_DINLE, levelGate, useLockToast } from './ftue/Director';
import { StoryScreen } from './ftue/Story';
import { FEATURES, clearedCount, isOpen, lockText, type FeatureId } from './ftue/features';
import { mapIntroQueue, mapRevealPending, type MapReveal } from './ftue/map-intro';
import { loadMapSeen, starsOf, useMapSeen } from './map/mapSeen';
import { toastsFor, useStore } from './store';
import { TitleScreen } from './screens/TitleScreen';
import { kurtarmaUcu } from './hesap/istemci';
import type { ProfileLink } from './screens/ProfileScreen';
import { TabBar, type Tab } from './ui/TabBar';
import { readInvite } from './invite';
import { FriendBanner, useSocialUnread } from './friends/Banner';
import { ProfileCardHost } from './friends/ProfileCard';
import { Onboarding } from './ui/Onboarding';
import { EVENT_TITLE, NavContext, SCREEN_TITLE, errorBackTo, type Nav, type SocialRoute } from './nav';
import { BildirimHost } from './bildirim/BildirimHost';
import { BILDIRIM_SOR_BOLUM, bildirimOner, useBildirim } from './bildirim/bildirim';
import { startNet, submitRun, useSocial } from './net';
import type { ShieldGift } from './kalkan';
import { runSkills, startLines } from './screens/bolum-basi';
import { useNet } from '@odi/net/store';
import { BUILDINGS, bedelYeterMi } from '@odi/shared';
import { RaceInviteBanner } from './race/useRaceInvites';
import { raceSpec } from './race/common';
import { TeamProfileHost } from './screens/team/TeamProfile';
import { useTeamApply } from './screens/team/apply';
import { TeamRaceMatchWatcher } from './teamrace/Watcher';
import type { EventPlay } from './events/EventLevel';
import { EventNoticeStrip, EventsFab } from './events/Notices';
import { CommBanner } from './comm/CommBanner';
import { TopBar } from './ui/social';
import { mentionCount, useComm } from './comm/state';
import { odiLook } from './look';
import { takeRemedies } from './camp/bag';
import { chunkFailed, chunkImport, loadLevel, loadLevelGen, loadMap, type LevelGen } from './engine';
import { EngineLoading, ScreenLoading } from './ui/Loading';
import { HataSiniri } from './ui/HataSiniri';
import { setCrashScreen } from './hata';
import { noteFeedbackScreen } from './geribildirim';

/**
 * Ekranlar isteğe bağlı parçalar (ilk açılışta yalnız başlık + hikâye ayrıştırılır). Aynı yükleyici hem ekrana hem önden
 * yüklemeye (preloadFor) verilir; modül bir kez indirilir. Önden yüklenmiş ekran ilk çizimde askıya alınmaz (React.lazy her
 * zaman en az bir kez bekler; o arada eski ekran gizli olarak DOM'da kalır): yüklüyse doğrudan çizilir.
 * Bağlantı yokken parça istenmez (engine.ts chunkImport). React.lazy reddedilen sözü saklar: yükleme başarısız olunca yerine
 * yeni bir lazy kurulur, hata sınırındaki "Tekrar dene" (ya da bağlantı dönünce kendiliğinden deneme) parçayı yeniden ister.
 */
type Loader<M> = (() => Promise<M>) & { value?: M };
function mod<M>(f: () => Promise<M>): Loader<M> {
  const l: Loader<M> = () => chunkImport(f).then((m) => (l.value = m));
  return l;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- ekranların prop tipleri farklı; her ekranın kendi prop tipi korunur
function screen<M extends Record<K, ComponentType<any>>, K extends keyof M & string>(load: Loader<M>, name: K) {
  const make = () => lazy(() => load().then((m) => ({ default: m[name] }), (e: unknown) => { Lazy = make(); return chunkFailed(e); }));
  let Lazy = make();
  return function Screen(props: ComponentProps<M[K]>) {
    // seçim bağlanırken bir kez yapılır (sonradan değişirse ekran baştan kurulurdu)
    const [C] = useState(() => (load.value?.[name] ?? Lazy) as ComponentType<ComponentProps<M[K]>>);
    return <C {...props} />;
  };
}
const load = {
  map: mod(() => import('./screens/MapScreen')), level: mod(() => import('./screens/LevelHost')), result: mod(() => import('./screens/ResultScreen')),
  intro: mod(() => import('./screens/BiomeIntro')), today: mod(() => import('./screens/TodayScreen')), camp: mod(() => import('./screens/CampScreen')),
  team: mod(() => import('./screens/TeamScreen')), profile: mod(() => import('./screens/ProfileScreen')), friends: mod(() => import('./screens/FriendsScreen')),
  skills: mod(() => import('./screens/SkillsScreen')), settings: mod(() => import('./screens/SettingsScreen')), achievements: mod(() => import('./screens/AchievementsScreen')),
  album: mod(() => import('./screens/AlbumScreen')), glossary: mod(() => import('./screens/GlossaryScreen')), wardrobe: mod(() => import('./screens/WardrobeScreen')),
  info: mod(() => import('./screens/InfoScreen')), visit: mod(() => import('./camp/Ziyaret')), shop: mod(() => import('./screens/ShopScreen')),
  inbox: mod(() => import('./screens/InboxScreen')), raceLobby: mod(() => import('./race/RaceLobby')), raceResult: mod(() => import('./race/RaceResult')),
  teamRace: mod(() => import('./teamrace/TeamRace')), events: mod(() => import('./events/EventsScreen')), eventLevel: mod(() => import('./events/EventLevel')),
  together: mod(() => import('./comm/Together')), rank: mod(() => import('./rank/RankScreen')), kurucular: mod(() => import('./kurucu/Kurucular')), yonetici: mod(() => import('./yonetici/YoneticiScreen')), hesap: mod(() => import('./hesap/Kurtarma')), pratik: mod(() => import('./events/Pratik')), gallery: mod(() => import('./ui/art')),
};
const MapScreen = screen(load.map, 'MapScreen');
const LevelHost = screen(load.level, 'LevelHost');
const ResultScreen = screen(load.result, 'ResultScreen');
const BiomeIntro = screen(load.intro, 'BiomeIntro');
const TodayScreen = screen(load.today, 'TodayScreen');
const CampScreen = screen(load.camp, 'CampScreen');
const TeamScreen = screen(load.team, 'TeamScreen');
const ProfileScreen = screen(load.profile, 'ProfileScreen');
const FriendsScreen = screen(load.friends, 'FriendsScreen');
const ChatScreen = screen(load.friends, 'ChatScreen');
const MessagesScreen = screen(load.friends, 'MessagesScreen');
const DmRouteScreen = screen(load.friends, 'DmRouteScreen');
const SkillsScreen = screen(load.skills, 'SkillsScreen');
const SettingsScreen = screen(load.settings, 'SettingsScreen');
const AchievementsScreen = screen(load.achievements, 'AchievementsScreen');
const AlbumScreen = screen(load.album, 'AlbumScreen');
const GlossaryScreen = screen(load.glossary, 'GlossaryScreen');
const WardrobeScreen = screen(load.wardrobe, 'WardrobeScreen');
const InfoScreen = screen(load.info, 'InfoScreen');
const CampVisitScreen = screen(load.visit, 'CampVisitScreen');
const ShopScreen = screen(load.shop, 'ShopScreen');
const InboxScreen = screen(load.inbox, 'InboxScreen');
const LeagueScreen = screen(load.inbox, 'LeagueScreen');
const RaceLobby = screen(load.raceLobby, 'RaceLobby');
const RaceResult = screen(load.raceResult, 'RaceResult');
const TeamRaceResultScreen = screen(load.teamRace, 'TeamRaceResultScreen');
const EventsScreen = screen(load.events, 'EventsScreen');
const EventLevel = screen(load.eventLevel, 'EventLevel');
const TogetherScreen = screen(load.together, 'TogetherScreen');
const RankScreen = screen(load.rank, 'RankScreen');
const KurucularScreen = screen(load.kurucular, 'KurucularScreen');
const YoneticiScreen = screen(load.yonetici, 'YoneticiScreen');
const KurtarmaSheet = screen(load.hesap, 'KurtarmaSheet');
const PratikScreen = screen(load.pratik, 'PratikScreen');
const ArtGallery = screen(load.gallery, 'ArtGallery');

/** bu ekrandan sonra büyük olasılıkla açılacak parçalar (boşta, arka planda; Phaser dahil) */
function preloadFor(route: string, returning: boolean): (() => Promise<unknown>)[] {
  switch (route) {
    // yeni oyuncu: başlık → hikâye → biyom tanıtımı → 1. bölüm; dönen oyuncu: başlık → harita
    // bölüm üreticisi (loadLevelGen) Phaser bölüm sahnesiyle aynı anda; harita parçası onu zaten durağan içe aktarır
    case 'title': return returning ? [load.map, loadMap] : [load.intro, load.level, loadLevelGen, loadLevel];
    case 'story': return [load.intro, load.level, loadLevelGen, loadLevel, load.result];
    case 'intro': return [load.level, loadLevel];
    // harita açıldıktan sonra sekme ekranları da (küçük parçalar): ilk geçişte iskelet görünmesin
    case 'map': return [load.level, loadLevelGen, loadLevel, load.intro, load.result, load.today, load.profile, load.camp, load.team];
    case 'level': return [load.result];
    case 'result': return [load.map, loadMap, load.level, loadLevelGen, loadLevel];
    default: return [];
  }
}
/** tarayıcı boşta kalınca çalıştır (ilk çizimi ve dokunmayı geciktirmesin); dönüş: iptal */
function whenIdle(fn: () => void, delay: number): () => void {
  let idle = 0; const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (h: number) => void };
  const t = setTimeout(() => { idle = w.requestIdleCallback ? w.requestIdleCallback(fn, { timeout: 2000 }) : (fn(), 0); }, delay);
  return () => { clearTimeout(t); if (idle) w.cancelIdleCallback?.(idle); };
}

type Extras = Pick<LevelOptions, 'cosmetic' | 'lucky' | 'firsts' | 'remedies'>;
/** yalnız test derlemesi (VITE_ODI_E2E=1): `?ftue=0` ilk deneyimi atlar (her şey açık), `?oyun-bot=1` normal akıştaki bölümleri harness botu oynar */
declare const __ODI_E2E__: boolean | undefined;
const E2E = typeof __ODI_E2E__ !== 'undefined' && !!__ODI_E2E__;
const E2E_Q = E2E ? new URLSearchParams(location.search) : null;
const PLAY_BOT = !!E2E_Q && E2E_Q.get('oyun-bot') === '1';
/** test: bot hız çarpanı (`&oyun-hiz=3`; yavaş test makinesinde çok oyunculu yarış zaman sınırına takılmasın) */
const BOT_SPEED = PLAY_BOT ? Math.min(4, Math.max(1, Number(E2E_Q!.get('oyun-hiz')) || 1)) : 1;
/**
 * test: `&oyun-beceri=0..1[&oyun-tohum=N]` → harness botu (`oyun-bot=1` akışı ve `?bot=1`) kusursuz değil, o becerideki insan eliyle
 * oynar (play/human.ts; oyuncu ajanları: tools/harness/oyuncu.mjs). Yalnız test derlemesinde; modül de yalnız o zaman yüklenir.
 */
const BOT_HAND: Promise<LevelOptions['botHand']> | undefined = E2E && E2E_Q!.has('oyun-beceri') && Number(E2E_Q!.get('oyun-beceri')) < 0.99
  ? import('./e2e/oyuncu-eli').then((m) => m.oyuncuEli(Number(E2E_Q!.get('oyun-beceri')), E2E_Q!.has('oyun-tohum') ? Number(E2E_Q!.get('oyun-tohum')) : null))
  : undefined;
/** test: `&ipucu=0` bölüm içi ipuçlarını gizler (çekim; ilk deneyim turlarını gizleyen `ftue=0` / ftue.bypass ile birlikte kullanılır) */
const NO_HINTS = !!E2E_Q && E2E_Q.get('ipucu') === '0';
/** sekme → açılması gereken yer (harita hep açık) */
const TAB_FEATURE: Partial<Record<Tab, FeatureId>> = { today: 'today', camp: 'camp', team: 'team', profile: 'profile' };
type Sub = 'skills' | 'settings' | 'achievements' | 'album' | 'glossary' | 'wardrobe' | 'info';
/** Profil/Bugün'ün kök alt ekranları: Geri doğrudan sekmeye döner (sosyal alt ekranlar geçmiş yığınını kullanır) */
const SUBS: readonly Sub[] = ['skills', 'settings', 'achievements', 'album', 'glossary', 'wardrobe', 'info'];
const TAB_TITLE: Record<Tab, string> = { map: '', today: 'Bugün', camp: 'Kamp', team: 'Takım', profile: 'Profil' };
type Route =
  | { name: 'title' } | { name: 'wait' } | { name: Tab } | { name: Sub; back: Tab } | { name: 'story'; replay?: boolean; back?: Tab; /** 2.0 final sahnesi */ final?: boolean }
  | (SocialRoute & { back: Tab; key?: number })
  | { name: 'intro'; spec: LevelSpec; extras: Extras; skills?: PlayerSkills; ease?: LevelEase; gift?: ShieldGift }
  /** ease: bu denemenin uyarlanabilir yardımı (YN-113; bölüm üretildiği andaki kayıp serisiyle); gift: bölüme eklenen kalkan (YN-192) */
  | { name: 'level'; spec: LevelSpec; extras: Extras; skills?: PlayerSkills; race?: RaceRoom; ease?: LevelEase; gift?: ShieldGift }
  | { name: 'raceResult'; room: RaceRoom; result: RunResult; back: Tab }
  /** fromHub: etkinliğe merkezden gelinmişti; koşudan dönüşte Geri yine merkeze (nav.ts eventBackTo, YN-107) */
  | { name: 'eventLevel'; spec: LevelSpec; play: EventPlay; back: Tab; fromHub?: boolean }
  /** ease / easeNext: kolaylaştırma satırları (YN-113); reveal: yalnız önizlemede, haritada bekleyen kutlama (gerçek akışta mapSeen'den) */
  | { name: 'result'; spec: LevelSpec; result: RunResult; summary: RunSummary; demo?: boolean; runId?: string; ease?: string; easeNext?: string; reveal?: MapReveal | null; gift?: ShieldGift;
    /** yalnız önizlemede: Rahat deneme teklifi (gerçek akışta kayıttan, meta rahatOffer) */ rahatOffer?: boolean };

/** `?bot=1&level=N[&ts=2][&skills=all][&salt=K][&hd=2][&human=1][&ipucu=0]` → test modu: harness bölümü otomatik oynatır (hd: pazarlama çekimi için tuval piksel oranı;
 *  human: bot yerine dokunuş girdisi — mobil duraklat/kaydırma testleri; ipucu=0: bölüm içi ipuçları gizli — temiz çekim, tools/reels). */
function botParams() {
  const q = new URLSearchParams(location.search);
  if (q.get('bot') !== '1') return null;
  return { human: q.get('human') === '1', idle: q.get('idle') === '1', level: Number(q.get('level') ?? 1), ts: Number(q.get('ts') ?? 1), skillsAll: q.get('skills') === 'all', salt: Number(q.get('salt') ?? 0), hd: Number(q.get('hd') ?? 0), hints: q.get('ipucu') !== '0' };
}

/**
 * Geliştirme önizlemesi: `?demo=sonuc&yildiz=3&skor=1234&rekor=1[&seviye=1][&sans=1][&acilim=1][&bolum=8][&neden=diken][&sure=gec]`
 * (`sure=gec`: süreli hedef 0,4 sn kaçırılmış)
 * Sonuç ekranını sahte bir çekirdek üzerinde gösterir; kayda hiçbir şey yazmaz (üretimde zararsız).
 * `&katki=1`: takım katkısı satırlarını örnek bir sunucu onayıyla gösterir (yalnızca görünüm; sunucuya bir şey gitmez).
 * `&kolay=3`: bölüm bu kayıp serisiyle üretilir, kolaylaştırma satırı görünür (kayıpta sonraki denemenin satırı da; YN-113).
 * `&harita=1`: haritada bekleyen bölge canlanması / hazine sonuçta söylenir (ör. `bolum=20&acilim=1`; YN-114).
 * `&rahat=teklif`: canavar bölümünde 3 kayıptan sonraki kayıp (Rahat deneme teklifi); `&rahat=1`: Rahat denemenin sonucu
 * (kazanç: "Rahat denemeyle geçildi", en çok 1 yıldız; kayıp: "Bu Rahat denemeydi" + teklif yine). Karar 42, YN-110.
 */
/** önizleme: `&anlatim=camp` (ya da `map`, `friends,glossary`…) → sonuç ekranı haritada bekleyen tanıtımı gösterir (kayda dokunmaz) */
const demoMapIntro = (): string[] => (new URLSearchParams(location.search).get('anlatim') ?? '').split(',').filter((t) => t === 'map' || FEATURES.some((f) => f.tour && f.id === t));
const wantsDemoResult = () => new URLSearchParams(location.search).get('demo') === 'sonuc';
function demoResult({ generateLevel, levelEase, easeLine, easeNextLine }: LevelGen): Extract<Route, { name: 'result' }> | null {
  const q = new URLSearchParams(location.search); if (q.get('demo') !== 'sonuc') return null;
  const stars = Math.max(0, Math.min(3, Number(q.get('yildiz') ?? 3))) as 0 | 1 | 2 | 3; const score = Math.max(0, Number(q.get('skor') ?? 1234));
  const n = Math.max(1, Math.min(HUMAN_JOURNEY.levels.length, Number(q.get('bolum') ?? 8)));
  const record = q.get('rekor') === '1', levelUp = q.get('seviye') === '1', lucky = q.get('sans') === '1', unlock = q.get('acilim') === '1';
  const fails = Math.max(0, Number(q.get('kolay') ?? 0)); const prof = { recentStars: 2, failStreak: fails, skills: DEFAULT_SKILLS };
  const rq = q.get('rahat'); const rahatRun = rq === '1';
  const spec = generateLevel(HUMAN_JOURNEY.id, n, prof, 0, rahatRun ? { rahat: true } : {});
  const completed = stars > 0;
  const ease = levelEase(HUMAN_JOURNEY.id, n, prof);
  // 2★: "ya da"lı 3. yıldızın iki yarısı da tutmamış (nota eksik, hedef yok); 3★: ikisi de tamam; kayıp: canlar bitti (&neden=diken…;
  // canavarda &faz=2: kaybın fazı, golemin faz ipucu için; karar 52)
  // &kalkan=1: takım kalkanı bir vuruşu karşıladı (hasar sayılır; sonuç kartı damageNote ile söyler, YN-136)
  // &hediye=takim: bölüme takım kalkanıyla başlandı (YN-192; vuruş gelmese de sonuç söyler)
  // &hedef=1 (3★): 3. yıldız yalnız hedefle geldi (nota %60'ta; tutmayan "nota" satırı soluk, OT-buyuk-yazi-58)
  const viaObj = stars === 3 && q.get('hedef') === '1';
  // &hedef=1 (1★): hedef tuttu (hasarsız, kokleaların hepsi…) ama 2. yıldızın notası eksik (yıldız sırası cümlesi, OT-ilk-kez-oyun-78)
  const objNo2 = stars === 1 && q.get('hedef') === '1';
  const melodyTotal = spec.objective.id === 'melody' ? spec.objective.target ?? 7 : 0;
  const result: RunResult = {
    levelId: spec.id, completed, stars: rahatRun ? Math.min(stars, 1) as 0 | 1 : stars, score, ...(rahatRun ? { rahat: true } : {}), coins: completed ? (viaObj ? Math.ceil(spec.coinsTotal * 0.6) : Math.round(spec.coinsTotal * (stars === 3 ? 0.9 : stars === 2 ? 0.8 : 0.4))) : 6, timeSec: q.get('sure') === 'gec' ? (spec.objective.target ?? spec.parTimeSec) + 0.4 : spec.parTimeSec - 4,
    deaths: 0, damageTaken: stars === 3 || objNo2 ? 0 : completed ? 1 : 3, objectiveMet: stars === 3 || objNo2, secretFound: false,
    extra: { maxCombo: 12, cochleas: stars === 3 || objNo2 ? 3 : 1, cochleasTotal: 3, ...(melodyTotal ? { melody: stars === 3 ? melodyTotal : 3, melodyTotal } : {}), ...(lucky ? { luckyNote: true } : {}), ...(completed ? {} : { reason: q.get('neden') ?? 'fall', pct: 0.92, ...(q.get('faz') ? { faz: Number(q.get('faz')) } : {}) }), ...(q.get('kalkan') ? { guarded: Number(q.get('kalkan')) } : {}) },
  };
  const progress: PlayerCore['progress'] = {};
  for (let i = 1; i < n; i++) progress[i] = { stars: 2, best: 600, plays: 1 };
  if (record || !unlock) progress[n] = { stars: unlock ? 0 : 1, best: record ? Math.max(1, score - 150) : score + 300, plays: 2 };
  const meta = { ...defaultMeta(), seenBiomes: HUMAN_JOURNEY.levels.slice(0, n).map((l) => l.biome) };
  const L = 3; const xp = levelUp ? xpThreshold(L + 1) - 12 : xpThreshold(L) + 40;
  const base = { ...settle<PlayerCore>({ progress, coins: 140, xp, streak: 3, lastDay: dayKey(), failStreak: 0, skills: DEFAULT_SKILLS, meta }).core, xp };
  const { summary } = processRun(base, spec, result, dayKey());
  const seen = starsOf(progress); const reveal = q.get('harita') === '1' ? mapRevealPending(seen, { ...seen, ...(completed ? { [n]: Math.max(seen[n] ?? 0, stars) } : {}) }, []) : null;
  const easeNext = completed ? '' : easeNextLine(ease, levelEase(HUMAN_JOURNEY.id, n, { ...prof, failStreak: fails + 1 }));
  const offer = !completed && (rq === 'teklif' || rahatRun) && spec.mechanic === 'boss';
  // &bildirim=1: sonuç açılırken iki başarım bildirimi (en uzun adlar; başlığı örtmemeli, YN-136 / OT-buyuk-yazi-37)
  if (q.get('bildirim') === '1') useStore.setState((s) => ({ toasts: [...s.toasts, ...toastsFor([{ kind: 'achievement', id: 'biyom-korteks', tier: 1 }, { kind: 'achievement', id: 'kasif', tier: 3 }])] }));
  return { name: 'result', spec, result, summary, demo: true, ease: easeLine(ease), easeNext, reveal, rahatOffer: offer, ...(q.get('katki') === '1' ? { runId: 'demo' } : {}), ...(q.get('hediye') === 'takim' ? { gift: { from: 'takim' as const, n: 2 } } : {}) };
}

export function App() {
  const gallery = useMemo(() => new URLSearchParams(location.search).get('demo') === 'ikonlar', []);
  const bot = useMemo(botParams, []);
  // sonuç önizlemesi bölüm üreticisini bekler (tembel parça); o arada koyu zeminde halka
  const [demo, setDemo] = useState<Extract<Route, { name: 'result' }> | null>(null);
  const invite = useMemo(() => (bot ? null : readInvite()), [bot]);
  const store = useStore();
  const [route, setRoute] = useState<Route>(() => (!bot && wantsDemoResult() ? { name: 'wait' } : { name: 'title' }));
  // çökme raporundaki (YN-011) ve geri bildirimdeki ekran adı (yalnız rota adı)
  useEffect(() => { setCrashScreen(route.name); noteFeedbackScreen(route.name); }, [route.name]);
  // 1.3.0: sunucu mağazayı gizli tutuyor mu (GET /surum "magaza":"gizli"); açılışta bir kez
  useEffect(() => { void magazaDurumunuYukle(platform().serverUrl()); magazaHediyesiIzle(); }, []);
  useEffect(() => {
    if (bot || !wantsDemoResult()) return;
    void loadLevelGen().then((lg) => { const d = demoResult(lg); if (d) { setDemo(d); setRoute(d); } }, chunkFailed);
  }, [bot]);
  // alt ekran geçmişi (ör. Arkadaşlar → özel sohbet → geri: Arkadaşlar)
  const stack = useRef<Route[]>([]);
  // test derlemesi: normal akıştaki bölüm botla oynanır (LevelHost bot modunda onDone çağırmaz; sonuç window.__odi'den)
  const levelDone = useRef<((r: RunResult, room?: RaceRoom) => void) | null>(null);
  useEffect(() => {
    if (!PLAY_BOT || route.name !== 'level' || route.race) return; const id = route.spec.id; // yarışta LevelHost kendisi bitirir
    const h = setInterval(() => { const o = window.__odi; if (o?.done && o.result && o.spec?.id === id) { clearInterval(h); levelDone.current?.(o.result); } }, 250);
    return () => clearInterval(h);
  }, [route]);

  useEffect(() => {
    if (!bot) return; let dead = false;
    void loadLevelGen().then(({ generateLevel }) => {
      if (dead) return;
      const spec = generateLevel(store.journey, bot.level, { recentStars: 2, failStreak: 0, skills: DEFAULT_SKILLS }, bot.salt);
      setRoute({ name: 'level', spec, extras: {} });
    }, chunkFailed);
    return () => { dead = true; };
  }, [bot, store.journey]);
  // ses: oyuncu ayarları (kalıcı) → motor; ilk dokunuşta kilit açma + global düğme sesleri
  useEffect(() => { audio.setVolumes({ enabled: store.sounds, music: store.musicVol, sfx: store.sfxVol, voice: store.voiceVol }); }, [store.sounds, store.musicVol, store.sfxVol, store.voiceVol]);
  useEffect(() => (bot ? undefined : installUiFeedback()), [bot]);
  useEffect(() => (bot ? undefined : installViewport()), [bot]);
  // Büyük yazı (Ayarlar): kök yazı ölçeği; yazı boyutları rem olduğundan menü ve sohbet metni birlikte büyür (Phaser göstergeleri değil)
  useEffect(() => { document.documentElement.classList.toggle('buyuk-yazi', store.bigText); }, [store.bigText]);
  useEffect(() => { if (E2E_Q?.get('ftue') === '0' && !useStore.getState().ftue.bypass) useStore.getState().ftueBypass(); }, []);
  const lockToast = useLockToast();
  // müzik geçişleri (crossfade): harita teması, menü, biyom tanıtımı. Bölüm/sonuç kendi müziğini yönetir (LevelScene, ResultScreen).
  // useLayoutEffect: ekranın kendi useEffect'i (ör. harita ekibinin özel parçası) bundan SONRA çalışır ve üstüne yazabilir.
  useLayoutEffect(() => { if (bot) return; const t = routeTrack(route); if (t) audio.music(t); }, [route.name, bot]);
  // sosyal katman: bot modunda hiç başlamaz (harness sözleşmesi ve konsol temiz kalsın)
  useEffect(() => { if (!bot) startNet(); }, [bot]);
  useEffect(() => {
    if (demo?.runId !== 'demo') return;
    const r = demo.result;
    useSocial.setState({ lastRun: { runId: 'demo', state: 'tamam', biome: demo.spec.biome, level: demo.spec.number, completed: r.completed,
      ack: { highest: demo.spec.number + 1, stars: 0, warPoints: r.completed ? 10 * r.stars + Math.ceil(demo.spec.number / 4) : 0, raidDamage: r.completed ? 5 + 5 * r.stars : 0, leaguePoints: r.completed ? 5 + 5 * r.stars : 1, newInbox: 0, jeton: Math.round(r.coins * 1.06), wallet: { jeton: 0, kristal: 0, hizlandirici: { m5: 0, m60: 0, s8: 0 } } } } });
  }, [demo]);
  const socialBadges = useSocialBadges(store.coins);
  const dmBadge = useSocialUnread(); const hediyeNokta = useMagazaHediyeNoktasi();
  // ekran değişince en üstten başla (harita kendi kaydırmasını yapar)
  useEffect(() => { if (route.name !== 'level' && route.name !== 'map') scrollAppTop(); }, [route.name, 'room' in route ? route.room : '']);
  // sıradaki ekranın parçaları (ve Phaser) boşta önden yüklenir; başlıkta ilk çizim ve dokunma önce gelsin diye biraz beklenir
  const returning = Object.keys(store.progress).length > 0;
  // 1.2.0 hesap kurtarma: yeni kurulumdaki açılış ekranında "Hesabın var mı? E-postayla giriş yap"
  const [hesapSayfa, setHesapSayfa] = useState(false);
  useEffect(() => {
    if (bot) return; const list = preloadFor(route.name, returning); if (!list.length) return;
    return whenIdle(() => { for (const f of list) void f().catch(() => undefined); }, route.name === 'title' ? 300 : 400);
  }, [route.name, returning, bot]);

  /**
   * Bölümü başlat. Bölüm üreticisi tembel parça: önden yüklendiyse (hikâye, harita, sonuç ekranı) her şey aynı tikte olur;
   * yüklenmediyse yüklenince oyuncu durumu o anki hâliyle okunur. Bekleme sırasında ekran yerinde kalır, üstünde (gecikmeli) koyu
   * halka dokunuşları tutar; art arda iki istekten yalnız sonuncusu geçerli (çanta ve kalkan bir kez alınır).
   */
  const [starting, setStarting] = useState(false);
  const playSeq = useRef(0);
  /** o.rahat: oyuncu kayıp ekranında Rahat denemeyi kendisi seçti (karar 42; yalnız bu deneme, hiçbir zaman kendiliğinden değil) */
  const play = (number: number, o: { rahat?: boolean } = {}) => {
    // bölüm kapısı: haritada anlatılmayı bekleyen açılım tanıtımı varsa bölüm başlamaz, Tüy Dede anlatır (ftue/Director.tsx levelGate)
    if (!bot && levelGate(route.name)) { lockToast.show(ONCE_DINLE); if (route.name !== 'map') setRoute({ name: 'map' }); return; }
    const seq = ++playSeq.current;
    const lg = loadLevelGen.value;
    if (lg) { setStarting(false); startLevel(lg, number, o); return; }
    setStarting(true);
    loadLevelGen().then((m) => { if (seq !== playSeq.current) return; setStarting(false); startLevel(m, number, o); }, (e: unknown) => {
      if (seq === playSeq.current) setStarting(false);
      try { chunkFailed(e); } catch { /* yenileniyor ya da çevrimdışı: ekran yerinde kalır */ }
    });
  };
  const startLevel = ({ generateLevel, levelEase }: LevelGen, number: number, o: { rahat?: boolean } = {}) => {
    const s = useStore.getState();
    // sonuç ekranı haritada bekleyen kutlamayı haritanın gösterdiği son durumdan okur (harita bu oturumda hiç açılmamış olabilir)
    void loadMapSeen();
    const profile = { recentStars: s.recentStars.length ? s.recentStars.reduce((a, b) => a + b, 0) / s.recentStars.length : 2, failStreak: s.failStreak, skills: s.skills };
    // Rahat deneme yalnız teklif gerçekten açıkken (canavar bölümü, 3 kayıp; meta rahatOffer) — eski bir düğme normal bölümü değiştirmez
    const rahat = !!o.rahat && rahatOffer(HUMAN_JOURNEY.levels[number - 1] ?? { mechanic: 'kosu' }, s.progress[number]);
    const spec = generateLevel(s.journey, number, profile, 0, rahat ? { rahat } : {}); const ease = levelEase(s.journey, number, profile);
    const look = odiLook(s);
    const extras: Extras = {
      // seçilen renk her bölümde (yoksa bölüm biyomun varsayılan rengini kullanır)
      cosmetic: { color: look.custom ? look.color : undefined, hat: look.hat },
      lucky: rollLucky(),
      firsts: Object.keys(FIRSTS).filter((f) => !s.meta.firsts.includes(f)),
      // Tedavi Odası çantası (bölüm kartında seçilen; kullanılan adet sonuçla sunucuya gider)
      remedies: takeRemedies(),
    };
    const { skills, gift } = runSkills(s.skills);
    setRoute(needsBiomeIntro(s.meta, spec.biome) ? { name: 'intro', spec, extras, skills, ease, gift } : { name: 'level', spec, extras, skills, ease, gift });
  };

  // bildirim izni ön sorusu (bir kez): oyunu tanıyan oyuncuya, sunucudaki bildirim ayarları okununca (30.11.2026; erken dönüşlerden önce)
  const bildirimAyar = useBildirim((s) => s.settings); const bildirimBolum = clearedCount(store.progress);
  useEffect(() => { if (bildirimAyar && bildirimBolum >= BILDIRIM_SOR_BOLUM) void bildirimOner(); }, [bildirimAyar, bildirimBolum]);
  if (gallery) return <><ArtDefs /><Suspense fallback={null}><ArtGallery /></Suspense></>;
  // bot: bölüm üreticisi yüklenene kadar koyu zeminde halka (başlık hiç çizilmez)
  if (bot && route.name !== 'level') return <><ArtDefs /><EngineLoading /></>;
  if (bot && route.name === 'level') {
    const skills = bot.skillsAll ? { doubleJump: true, longSlide: true, magnet: 3 as const, shield: 2 as const, breath: 3 as const, echoSight: true } : DEFAULT_SKILLS;
    return <Suspense fallback={<EngineLoading />}><LevelHost spec={route.spec} skills={skills} sounds={false} bot={!bot.human} botIdle={bot.idle} botHand={BOT_HAND} timeScale={bot.ts} renderScale={bot.hd || undefined} hints={bot.hints} onDone={() => { /* harness window.__odi üzerinden okur */ }} onQuit={() => undefined} /></Suspense>;
  }

  // sekme rozetleri: bekleyen (alınabilir) ödüller
  const today = dayKey(); const daily = ensureDaily(store.meta.daily, today);
  const todayBadge = daily.quests.filter((q) => questDone(q) && !q.claimed).length + (chestReady(daily) ? 1 : 0) + (store.lastDay === today && !calendarView(store, today).claimedToday ? 1 : 0);
  const cleared = clearedCount(store.progress);
  const tabLocked = (t: Tab) => { const f = TAB_FEATURE[t]; return f && !isOpen(f, cleared, store.ftue) ? f : null; };
  const tab = (t: Tab) => { const f = tabLocked(t); if (f) { lockToast.show(lockText(f)); platform().haptic('light'); return; } stack.current = []; setRoute({ name: t }); };
  /** açılış: yeni oyuncu → hikâye → doğrudan 1. bölüm; hiç bölüm geçmemişse yine tek giriş 1. bölüm */
  const start = () => {
    store.touchDay(); const s = useStore.getState();
    if (!s.ftue.story && !s.ftue.bypass) { setRoute({ name: 'story' }); return; }
    // her şey açık modu ya da kilit hediyesiyle bölümleri açık olan oyuncu haritadan seçer (1.2.0)
    if (!s.ftue.bypass && !s.ftue.admin && (s.ftue.acik?.levels ?? 0) <= 1 && clearedCount(s.progress) === 0) { play(1); return; }
    setRoute({ name: 'map' });
  };
  const curTab: Tab = 'back' in route ? route.back ?? 'profile' : (['map', 'today', 'camp', 'team', 'profile'] as string[]).includes(route.name) ? route.name as Tab : 'map';
  const isSub = (r: Route) => 'back' in r && r.name !== 'raceResult';
  const nav: Nav = { open: (r) => { if (isSub(route)) stack.current.push(route); else stack.current = []; setRoute({ ...r, back: curTab, key: Date.now() } as Route); }, play, tab };
  const banner = <><RaceInviteBanner onAccept={(id) => setRoute({ name: 'race', inviteRoomId: id, back: curTab, key: Date.now() })} /><FriendBanner /><CommBanner /><ProfileCardHost /><TeamProfileHost /><BildirimHost /><TeamRaceMatchWatcher busy={false} onPlay={(room) => { void raceSpec(room).then((spec) => setRoute({ name: 'level', spec, extras: raceExtras(), race: room }), chunkFailed); }} />{isOpen('events', cleared, store.ftue) && <EventNoticeStrip onOpen={(v) => (route.name === 'events' ? setRoute({ name: 'events', view: v, back: route.back, fromHub: true, key: Date.now() }) : nav.open({ name: 'events', view: v }))} />}</>;
  const tabBar = (active: Tab) => <TabBar active={active} onTab={tab} locked={{ today: tabLocked('today') ? lockText('today') : undefined, camp: tabLocked('camp') ? lockText('camp') : undefined, team: tabLocked('team') ? lockText('team') : undefined, profile: tabLocked('profile') ? lockText('profile') : undefined }} badges={{ today: todayBadge, camp: socialBadges.camp, team: socialBadges.team, profile: dmBadge + (hediyeNokta ? 1 : 0) }} />;
  const withTabs = (active: Tab, el: ReactNode) => <NavContext.Provider value={nav}>{banner}<HataSiniri sifirla={route} {...errorCard(route)}><Suspense fallback={<ScreenLoading tabs top={active === 'map' ? undefined : <TopBar title={TAB_TITLE[active]} />} />}>{el}</Suspense></HataSiniri>{tabBar(active)}<Onboarding /></NavContext.Provider>;
  const sub = (el: ReactNode) => <NavContext.Provider value={nav}>{banner}<HataSiniri sifirla={route} {...errorCard(route)}><Suspense fallback={<ScreenLoading {...loadingHead(route)} />}>{el}</Suspense></HataSiniri></NavContext.Provider>;
  const openSub = (back: Tab) => (l: ProfileLink | Sub | SocialRoute['name']) => setRoute({ name: l, back } as Route);
  const back = (r: { back: Tab }) => () => { const prev = stack.current.pop(); setRoute(prev ?? { name: r.back }); };
  // parça yüklenirken ekranın adı ve Geri ilk karede (YN-072): sekmede üst çubuk, alt ekranda ScreenHead; Geri ekranın kendi Geri'siyle aynı yere
  const loadingHead = (r: Route): { title?: string; onBack?: () => void } => {
    if (r.name === 'story' || r.name === 'raceResult' || r.name === 'eventLevel' || !('back' in r)) return {};
    return { title: r.name === 'chat' ? r.title : r.name === 'events' ? EVENT_TITLE[r.view ?? 'merkez'] : SCREEN_TITLE[r.name] ?? '', onBack: SUBS.includes(r.name as Sub) ? () => setRoute({ name: r.back }) : back(r) };
  };
  /**
   * ekran sınırı kartı (YN-205): Geri (ekranın kendi Geri'siyle aynı yere, yoksa geldiği sekmeye ya da Harita'ya; nav.ts errorBackTo),
   * ekranın adı ve sekme çubuğu olmayan rotada sekmeler. Telefonun geri tuşu / Escape ScreenHead'den.
   */
  const errorCard = (r: Route): { geri?: () => void; baslik?: string; sekmeler?: ReactNode } => {
    const to = errorBackTo(r, SUBS); if (!to) return {};
    const head = loadingHead(r);
    const baslik = head.title || ((['today', 'camp', 'team', 'profile'] as string[]).includes(r.name) ? TAB_TITLE[r.name as Tab] : '');
    const geri = to === 'gecmis' ? back(r as { back: Tab }) : () => tab(to);
    // sekme ekranında çubuk sınırın dışında zaten yerinde
    return { geri, baslik, sekmeler: (['today', 'camp', 'team', 'profile'] as string[]).includes(r.name) ? undefined : tabBar(curTab) };
  };

  // kutlama katmanı (ve üst bildirimler) kök seviyede: ekran değişse de yaşar; oyun/başlık/tanıtımda bildirimler bekler
  const view = (() => { switch (route.name) {
    case 'wait': return <EngineLoading />;
    case 'title': return <>
      <TitleScreen returning={returning} invite={invite} onChallenge={() => { store.touchDay(); if (invite) play(invite.level); }} onStart={start} onHesap={!bot && kurtarmaUcu() ? () => setHesapSayfa(true) : undefined} />
      {hesapSayfa && <Suspense fallback={null}><KurtarmaSheet onClose={() => setHesapSayfa(false)} /></Suspense>}
    </>;
    case 'story': { const r = route; if (r.final) return <StoryScreen final onDone={() => setRoute({ name: 'map' })} />; return <StoryScreen replay={r.replay} onDone={() => { store.ftueStoryDone(); if (r.replay) setRoute({ name: 'settings', back: r.back ?? 'profile' }); else play(1); }} />; }
    case 'map': return withTabs('map', <><MapScreen onPlay={play} onToday={() => tab('today')} />{isOpen('events', cleared, store.ftue) && <EventsFab onOpen={() => nav.open({ name: 'events' })} />}</>);
    case 'today': return withTabs('today', <TodayScreen onInfo={() => openSub('today')('info')} />);
    case 'camp': return withTabs('camp', <CampScreen />);
    case 'team': return withTabs('team', <TeamScreen />);
    case 'profile': return withTabs('profile', <ProfileScreen onOpen={openSub('profile')} />);
    case 'friends': return sub(<FriendsScreen onBack={back(route)} raceReady={isOpen('race', cleared, store.ftue)} />);
    case 'chat': return sub(<ChatScreen key={route.room} room={route.room} title={route.title} onBack={back(route)} />);
    case 'messages': return sub(<MessagesScreen onBack={back(route)} />);
    case 'birlikte': return sub(<TogetherScreen onBack={back(route)} />);
    case 'siralama': return sub(<RankScreen onBack={back(route)} />);
    case 'kurucular': return sub(<KurucularScreen onBack={back(route)} />);
    case 'yonetici': return sub(<YoneticiScreen onBack={back(route)} />);
    case 'pratik': return sub(<PratikScreen level={store.knowledge} onBack={back(route)} />);
    case 'kamp': return sub(<CampVisitScreen key={route.id} id={route.id} onBack={back(route)} />);
    case 'dm': return sub(<DmRouteScreen key={route.id} id={route.id} onBack={back(route)} />);
    case 'shop': return sub(<ShopScreen onBack={back(route)} />);
    case 'inbox': return sub(<InboxScreen onBack={back(route)} />);
    case 'league': return sub(<LeagueScreen onBack={back(route)} />);
    case 'race': return sub(<RaceLobby key={route.key} inviteRoomId={route.inviteRoomId} onPlay={(spec, room) => setRoute({ name: 'level', spec, extras: raceExtras(), race: room })} onClose={back(route)} />);
    case 'events': return sub(<EventsScreen key={route.key} view={route.view} flash={route.flash} rallyId={route.rallyId} fromHub={route.fromHub} onBack={back(route)} onPlay={(spec, p, fromHub) => setRoute({ name: 'eventLevel', spec, play: p, back: route.back, fromHub })} />);
    case 'eventLevel': return <EventLevel spec={route.spec} play={route.play} onExit={(kind, flash) => setRoute({ name: 'events', view: kind, flash, back: route.back, fromHub: route.fromHub, key: Date.now() })} />;
    case 'raceResult': if (route.room.team) return sub(<TeamRaceResultScreen room={route.room} result={route.result} />); return sub(<RaceResult room={route.room} result={route.result} onRematch={(id) => setRoute({ name: 'race', inviteRoomId: id, back: route.back, key: Date.now() })} onLobby={() => setRoute({ name: 'race', back: route.back, key: Date.now() })} />);
    case 'intro': return <BiomeIntro spec={route.spec} onGo={() => { store.markBiomeSeen(route.spec.biome); setRoute({ name: 'level', spec: route.spec, extras: route.extras, skills: route.skills, ease: route.ease, gift: route.gift }); }} />;
    case 'level': { const r = route; return <LevelHost key={r.spec.id + (r.race?.id ?? '')} spec={r.spec} skills={r.race ? DEFAULT_SKILLS : r.skills ?? store.skills} sounds={!PLAY_BOT /* genel ses ayarı motorda (yukarıdaki setVolumes): bölüm içinde aç/kapat hemen geçerli */} bot={PLAY_BOT && (!r.race || !!r.race.team) /* test: takım yarışını da bot koşar */} botHand={PLAY_BOT ? BOT_HAND : undefined} timeScale={BOT_SPEED > 1 ? BOT_SPEED : undefined} hints={NO_HINTS ? false : undefined} extras={r.extras} race={r.race}
      startLines={r.race || NO_HINTS ? undefined : startLines(r.spec, r.gift)}
      onDone={levelDone.current = (result, room) => {
        if (r.race) {
          // yarış bölümü açık bölümlerdense ilerlemeye ve takıma sayılır (rövanşta açılmamış bölüm sayılmaz)
          if (r.spec.number <= store.highestUnlocked()) { store.completeRun(r.spec, result); submitRun(r.spec, result, r.race.id); }
          setRoute({ name: 'raceResult', room: room ?? r.race, result, back: curTab }); return;
        }
        const summary = store.completeRun(r.spec, result); const runId = submitRun(r.spec, result);
        setRoute({ name: 'result', spec: r.spec, result, summary, runId, gift: r.gift, ...easeLines(r.spec, r.ease, result.completed) });
      }}
      onQuit={() => setRoute(r.race ? (r.race.team ? { name: 'team' } : { name: 'race', back: 'team', key: Date.now() }) : { name: 'map' })} />; }
    case 'result': return <NavContext.Provider value={nav}><ResultScreen key={`${route.spec.id}-${route.result.score}-${route.summary.xpAfter}`} spec={route.spec} result={route.result} summary={route.summary} demo={route.demo} runId={route.runId} challenge={invite} mapIntro={route.demo ? demoMapIntro() : mapIntroQueue(cleared, store.ftue)} reveal={route.demo ? route.reveal : mapReveal(store.progress)} ease={route.ease} easeNext={route.easeNext} gift={route.gift} rahatOffer={route.demo ? !!route.rahatOffer : rahatOffer(route.spec, store.progress[route.spec.number])} onRetry={() => play(route.spec.number)} onRahat={() => play(route.spec.number, { rahat: true })} onNext={() => play(route.spec.number + 1)} onMap={() => setRoute({ name: 'map' })} onFinal={() => setRoute({ name: 'story', final: true })} /></NavContext.Provider>;
    case 'skills': return <SkillsScreen onBack={() => setRoute({ name: route.back })} />;
    case 'settings': return <SettingsScreen onBack={() => setRoute({ name: route.back })} onReplay={() => setRoute({ name: 'story', replay: true, back: route.back })} onReset={() => setRoute({ name: 'title' })} />;
    case 'achievements': return <AchievementsScreen onBack={() => setRoute({ name: route.back })} />;
    case 'album': return <AlbumScreen onBack={() => setRoute({ name: route.back })} />;
    case 'glossary': return <GlossaryScreen onBack={() => setRoute({ name: route.back })} />;
    case 'wardrobe': return <WardrobeScreen onBack={() => setRoute({ name: route.back })} />;
    case 'info': return <InfoScreen onBack={() => setRoute({ name: route.back })} />;
  } })();
  // bölüm ekranları koyu zeminde halka; diğerleri iskelet (sekme/alt ekranların kendi sınırı var: sekme çubuğu yerinde kalır)
  const playing = route.name === 'level' || route.name === 'eventLevel' || route.name === 'intro';
  return <><ArtDefs /><HataSiniri sifirla={route.name} {...errorCard(route)}><Suspense fallback={playing ? <EngineLoading /> : <ScreenLoading {...loadingHead(route)} />}>{view}</Suspense></HataSiniri>{starting && <div style={STARTING} aria-busy="true"><EngineLoading /></div>}<CelebrationLayer toasts={route.name !== 'level' && route.name !== 'eventLevel' && route.name !== 'title' && route.name !== 'intro' && route.name !== 'story' && route.name !== 'wait' && route.name !== 'result'} />{!bot && <><FtueDirector route={route.name} /><CoachHost /><AcilisUyarilari hold={playing || starting} /></>}{lockToast.node}</>;
}

/**
 * sonuç ekranının kolaylaştırma satırları (YN-113): bu denemenin yardımı ve kayıpta, yalnız gerçekse, sonraki denemenin. Kayıp
 * serisi sonuç yazılınca güncellenmiştir (completeRun); sonraki deneme aynı bölümün yeni seriyle üretilmiş hâlidir.
 */
function easeLines(spec: LevelSpec, ease: LevelEase | undefined, completed: boolean): { ease?: string; easeNext?: string } {
  const lg = loadLevelGen.value; if (!lg || !ease) return {};
  const s = useStore.getState();
  const next = completed ? '' : lg.easeNextLine(ease, lg.levelEase(s.journey, spec.number, { recentStars: 2, failStreak: s.failStreak, skills: s.skills }));
  return { ease: lg.easeLine(ease), easeNext: next };
}
/** haritaya gelinince dönüş sahnesinde kutlanacaklar (haritanın en son gösterdiği durumla gerçek ilerlemenin farkı; YN-114) */
function mapReveal(progress: Record<number, { stars: number }>): MapReveal | null {
  const ms = useMapSeen.getState();
  return mapRevealPending(ms.init ? ms.stars : null, starsOf(progress), ms.restored);
}

/** bölüm üreticisi yüklenirken ekranın üstü: dokunuşları tutar, halka gecikmeli belirir (hızlı yüklemede hiç görünmez) */
const STARTING = { position: 'fixed', inset: 0, zIndex: 95 } as const;

/** ekran → müzik parçası (undefined: o ekran kendi yönetir) */
function routeTrack(r: Route): Track | undefined {
  switch (r.name) {
    case 'title': case 'map': return 'harita';
    case 'intro': return `biyom:${r.spec.biome}`;
    case 'level': case 'result': case 'eventLevel': case 'wait': return undefined;
    default: return 'menu';
  }
}

/** sekme rozetleri: Kamp = inşaatçı boşta ve yükseltmeye jeton yetiyor; Takım = okunmamış takım sohbeti + hediye + yardım bekleyen */
function useSocialBadges(coins: number) {
  const camp = useNet((s) => s.camp); const team = useNet((s) => s.team); const gifts = useNet((s) => s.giftCount); const help = useNet((s) => s.campHelp.length);
  const unread = useNet((s) => (s.team ? s.unread[`takim:${s.team.id}`] ?? 0 : 0));
  const mentions = useComm((s) => mentionCount(s, team ? `takim:${team.id}` : null));
  const apps = useTeamApply((s) => s.pending?.length ?? 0); // lider/yardımcı: bekleyen başvurular
  let campBadge = 0;
  if (camp && camp.buildings.filter((b) => b.upgradingTo).length < (camp.ustaSayisi ?? 1)) {
    const merkez = camp.buildings.find((b) => b.id === 'merkez')?.level ?? 1;
    campBadge = camp.buildings.some((b) => { const d = BUILDINGS.find((x) => x.id === b.id)!; const to = b.level + 1; return to <= d.maxLevel && (!d.campLevel || (camp.xp?.level ?? 1) >= d.campLevel) && (b.id === 'merkez' || to <= merkez) && bedelYeterMi({ ...useNet.getState().wallet, jeton: coins }, b.id, to); }) ? 1 : 0;
  }
  return { camp: campBadge, team: team ? unread + gifts + help + mentions + apps : 0 };
}

/** yarışta da oyuncunun kendi Odi'si (renk + şapka); rakipler sunucu profilindeki rengi görür */
function raceExtras(): Extras { const l = odiLook(useStore.getState()); return { cosmetic: { color: l.custom ? l.color : undefined, hat: l.hat } }; }
