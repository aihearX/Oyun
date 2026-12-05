import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { BuildingId, CampState, CheerKind, Wallet } from '@odi/shared';
import { CAMP_CHEERS } from '@odi/shared';
import type { CampHandle, CampTeam } from '@odi/game-core/lite';
import { chunkFailed, chunkOffline, loadCamp } from '../engine';
import { audio } from '@odi/audio';
import { celebrate } from '../celebrate';
import { platform } from '../platform';
import { TopBar, fmtNum, useNow } from '../ui/social';
import { BuildingPanel } from './BuildingPanel';
import { ITEMS, askedHelp, susRozeti, buildKey, canUpgrade, defOf, shortOf, surenler, ustaOf, type CampActions } from './model';
import { BIOMES, decorById, districtById, monumentOf } from '@odi/content';
import type { BiomeId } from '@odi/shared';
import { clearedCount } from '../ftue/features';
import { DedeCard, sayDede, showDede, useDede } from './dede';
import { kampGitSuruyor, useKampIstek } from './istek';
import { useCoach } from '../ftue/Coach';
import { markSeen, monumentToCelebrate, regionsNow } from './anit';
import { Art } from '../ui/art';
import { prefersReducedMotion } from '../ui/bits';
import { Icon } from '../ui/icons';
import { odiLook } from '../look';
import { useStore } from '../store';
import { GorevChips, GorevHost } from './gorev/Kanca';
import { CampLevelChip, CampLevelPanel } from './KampSeviye';
import { UstaChip } from './Usta';
import { GucChip, MalzemeChips, UstaChips } from './Guc';
import { GucPaneli } from './Arastirma';
import { SusPanel, type SusSel } from './SusPanel';

/** Görevler › Git'in gösterdiği binanın halkası bu kadar görünür (oyuncu dokununca da kalkar) */
const HEDEF_MS = 4000;
/** gösterilen binanın çevresinde parlayan halka: kamera kayarken binayı izler, durunca bina bir kez zıplar (scene bounce) */
function HedefHalka({ id, handle, onEnd }: { id: BuildingId; handle: { current: CampHandle | null }; onEnd: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0; let zipladi = false; const t0 = performance.now();
    const loop = () => {
      const c = handle.current; const b = c?.box(id); const el = ref.current;
      if (el) { if (b) { el.style.cssText = `left:${b.x - 6}px;top:${b.y - 6}px;width:${b.w + 12}px;height:${b.h + 12}px`; } else el.style.display = 'none'; }
      if (!zipladi && c?.still()) { zipladi = true; c.bounce(id); }
      if (performance.now() - t0 > HEDEF_MS) { onEnd(); return; }
      raf = requestAnimationFrame(loop);
    };
    loop();
    const dokundu = () => onEnd();
    document.addEventListener('pointerdown', dokundu, true);
    return () => { cancelAnimationFrame(raf); document.removeEventListener('pointerdown', dokundu, true); };
  }, [id]);
  return <div ref={ref} className="camp-hedef" data-testid="kamp-hedef" data-bina={id} aria-hidden />;
}

/** başka bir oyuncunun kampını gezme (salt okunur) */
export interface CampVisitView {
  name: string; heroColor: number; regions: string[]; cheeredToday: CheerKind | null; cheers: number; relation: 'arkadas' | 'takim';
  onCheer(kind: CheerKind): Promise<void>;
  onBack(): void;
}

export interface CampBaseProps {
  camp: CampState; wallet: Wallet; team: CampTeam | null; helpCount: number; fast: number;
  /** sunucu saatine eşitlenmiş şimdi (ms) */
  now: () => number;
  actions: CampActions;
  /** camp.helped olaylarına abone ol (dönüş: aboneliği bırak) */
  onHelped?: (fn: (building: BuildingId, seconds: number) => void) => () => void;
  onList: () => void;
  demo?: boolean;
  /**
   * bağlantı şeridi (CampScreen): başlık ve kaynakların altında, akışta gösterilir (üstlerini örtmez); sahnenin kendi "Kamp
   * yüklenemedi" kartı görünürken gösterilmez, ekranda tek "Tekrar dene" kalır (YN-154, OT-eski-telefon-24)
   */
  netBanner?: ReactNode;
  /** başkasının kampı (salt okunur; inşaat, süsleme ve toplama yok; hazır tepki bırakılır) */
  visit?: CampVisitView;
}

const once = (key: string): boolean => { try { if (localStorage.getItem(key)) return false; localStorage.setItem(key, '1'); return true; } catch { return false; } };

/** Kulak Kampı üs görünümü: izometrik Phaser sahnesi + üst HUD (Kamp Seviyesi) + alt kısayollar + bina paneli + süsleme kipi. */
export function CampBase(p: CampBaseProps) {
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<CampHandle | null>(null);
  const [sel, setSel] = useState<BuildingId | null>(null);
  const [ready, setReady] = useState(false);
  // sahne parçası bağlantı yokken yüklenemedi: dürüst durum + bağlanınca (ya da Tekrar dene ile) yeniden (YN-047)
  const [agYok, setAgYok] = useState(false); const [deneme, setDeneme] = useState(0);
  const [levelPanel, setLevelPanel] = useState(false);
  const [gucPanel, setGucPanel] = useState(false);
  const [edit, setEdit] = useState(false);
  const [susSel, setSusSel] = useState<SusSel>(null);
  const susRef = useRef<SusSel>(null); susRef.current = susSel;
  const now = useNow(500); const sNow = p.now();
  void now;
  const live = useRef({ ...p, regions: [] as string[] }); live.current = { ...p, regions: live.current.regions };
  const visit = p.visit;
  const active = p.camp.buildings.find((b) => b.upgradingTo && b.endsAt);
  const canAsk = !visit && !!(p.team && active && !askedHelp.has(buildKey(active)));
  const canAskRef = useRef(canAsk); canAskRef.current = canAsk;
  const [askTick, setAskTick] = useState(0);
  // bölge anıtları: haritada ulaşılan bölgeler; görülmemiş en ileri anıt sahne hazır olunca kutlanır (kamp öğreticisi bittiyse)
  const progress = useStore((s) => s.progress);
  const ownRegions = useMemo(() => regionsNow(clearedCount(progress)), [progress]);
  const regions = visit ? visit.regions : ownRegions;
  const celebrateRef = useRef<string | null>(null);
  /**
   * yeni anıt kutlaması (OT-ilk-kez-oyun-71): 'bekliyor' sahne kurulunca kutlanacak anıt varken notu çıkana dek, 'goruldu' not çıktıktan
   * sonra oyuncu kampa (not kapalıyken) dokunana dek. İkisinde de tanıtım ve "Kamp'ta yeni" kartı beklemede (Director quiet,
   * `data-anit`); kutlama da açık bir tanıtım ya da kart varken başlamaz. Anıt notu ile kart tek kuyrukta, art arda açılmaz
   */
  const [anit, setAnit] = useState<'bekliyor' | 'goruldu' | null>(null);

  // sahne: bir kez kurulur, ekrandan çıkınca yok edilir (parça bağlantı yokken yüklenemediyse yeniden denemede yeniden)
  useEffect(() => {
    if (!host.current) return;
    const el = host.current; let dead = false; let h: CampHandle | null = null;
    // Phaser kamp sahnesi ayrı parça; yüklenene kadar .camp-loading görünür (ready)
    void loadCamp().then(({ startCamp }) => {
      if (dead) return;
      const reduced = prefersReducedMotion(); // sistem tercihi ya da Ayarlar › Hareketi azalt (kamera kaymaz, binaya doğrudan geçer)
      const heroColor = visit ? visit.heroColor : odiLook(useStore.getState()).color;
      el.dataset.odiColor = heroColor.toString(16).padStart(6, '0'); // test kancası: kamptaki kendi Odi'nin rengi
      const st = useStore.getState(); const tutorialDone = !!st.ftue.bypass || st.ftue.tours.includes('camp-build');
      // yükleme sürerken gelen değişiklikler kaybolmasın: sahne en güncel kamp/takım/bölge ile kurulur
      const { camp, team, regions } = live.current;
      const fresh = tutorialDone && !visit ? monumentToCelebrate(regions) : null; celebrateRef.current = fresh; setAnit(fresh ? 'bekliyor' : null);
      const cur = startCamp(el, {
        heroColor, camp, team, canAskHelp: canAskRef.current, reducedMotion: reduced, readOnly: !!visit,
        regions: regions.filter((r) => r !== fresh),
        onMonument: (region, isNew) => {
          const m = monumentOf(region); if (!m) return;
          const name = BIOMES[region as BiomeId]?.name ?? region;
          if (isNew) { setAnit('goruldu'); audio.play('fanfare'); platform().haptic('success'); sayDede(m.line, `Yeni anıt · ${m.name}`, m.plain); return; }
          audio.play('pop');
          if (live.current.regions.includes(region)) showDede(m.plain, `${m.name} · ${name}`, undefined, true);
          else showDede(`${name} bölgesine ulaşınca burada ${m.name} yükselecek.`, 'Kulak Yolu');
        },
        onCollectRemedy: () => { void collectRemedy(); },
        onCollectLib: () => { void collectLib(); },
        onDecor: (id) => { const d = decorById(id); if (!d) return; audio.play('pop'); showDede(d.plain, d.name); },
        onDistrict: (id) => { const d = districtById(id); if (!d) return; audio.play('tap'); showDede(`${d.plain} Kamp Seviyesi ${d.level} ile açılır.`, `${d.name} · kilitli`); },
        onEditTap: (uid, cell) => {
          const s = susRef.current;
          if (s && (s.k === 'yeni' || s.k === 'tasi')) { if (uid == null || uid === (s.k === 'tasi' ? s.uid : -1)) { const g = handle.current?.moveGhost(cell[0], cell[1]); if (g) setSusSel({ ...s, ok: g.ok }); } return; }
          if (uid == null) { handle.current?.selectDecor(null); setSusSel(null); return; }
          audio.play('pop'); platform().haptic('light'); handle.current?.selectDecor(uid); setSusSel({ k: 'secili', uid });
        },
        onGhost: (g) => { const s = susRef.current; if (s && (s.k === 'yeni' || s.k === 'tasi') && s.ok !== g.ok) setSusSel({ ...s, ok: g.ok }); },
        now: () => live.current.now(),
        onTap: (id) => { audio.play('pop'); platform().haptic('light'); if (live.current.visit) { const b = live.current.camp.buildings.find((x) => x.id === id); showDede(`${defOf(id).desc}`, `${defOf(id).name} · Sv ${b?.level ?? 0}`); return; } setSel(id); },
        onAskHelp: (id) => { void ask(id); },
        onSpeedup: (id) => { audio.play('tap'); setSel(id); },
        onCollect: () => { void collect(); },
        // inşaat bitişi sahnede görsel (iskele düşer, konfeti); afiş + Tüy Dede satırı kamp ekranında bir kez (camp/built.ts)
        onBuilt: () => undefined,
        onReady: () => {
          setReady(true);
          // yeni anıt: kamp yerine oturduktan sonra yükselir; o an bir tanıtım ya da "Kamp'ta yeni" kartı açıksa o bitince (kamera
          // tanıtımın gösterdiği yerden kaymaz, iki kart üst üste gelmez). Sahne notu hiç vermezse (döngü uyudu) bekleme sınırlı
          if (fresh) {
            const kutla = () => {
              if (handle.current !== cur) return;
              // Görevler açıkken ya da oyuncu Görevler › Git ile bir binaya giderken de (kart araya girmez, OT-ilk-kez-oyun-74)
              if (useCoach.getState().tour || document.querySelector('[data-testid="kamp-yeni"], [data-testid="kg-panel"]') || kampGitSuruyor()) { setTimeout(kutla, 400); return; }
              cur.update({ regions, celebrate: fresh }); markSeen(regions);
              setTimeout(() => { if (handle.current === cur) setAnit((a) => (a === 'bekliyor' ? null : a)); }, 8000);
            };
            setTimeout(kutla, 900);
          }
          else if (tutorialDone && !visit) markSeen(regions);
          // Kamp Seviyesi tanıtımı (bir kez; kamp öğreticisi bittikten sonra, anıt kutlaması yoksa)
          if (visit) { if (once('odi.kamp.ziyaretTanitim')) setTimeout(() => sayDede('kamp-ziyaret-01', 'Kamp ziyareti'), 700); }
          else if (tutorialDone && !fresh && camp.xp && once('odi.kamp.seviyeTanitim')) setTimeout(() => sayDede('kamp-seviye-01', 'Kamp Seviyesi'), 900);
        },
      });
      h = cur; handle.current = cur;
      (window as unknown as { __kamp?: unknown }).__kamp = {
        pos: (id: BuildingId) => cur.screenPos(id), box: (id: BuildingId) => cur.box(id), still: () => cur.still(), view: () => cur.view(), empty: (top?: number, bottom?: number, zoom?: number) => cur.emptyShare(top, bottom, zoom), focus: (id: BuildingId) => cur.focus(id, true), monument: (r: string) => cur.monumentPos(r), regions: () => live.current.regions, celebrated: () => celebrateRef.current,
        decor: (uid: number) => cur.decorPos(uid), ghost: () => cur.ghostPos(), ghostState: () => cur.ghostState(), district: (id: string) => cur.districtPos(id), focusDistrict: (id: string) => cur.focusDistrict(id), districts: () => cur.openDistricts(), mem: () => cur.mem(), moveGhost: (gx: number, gy: number) => cur.moveGhost(gx, gy),
      };
    }, (e: unknown) => { if (dead) return; if (chunkOffline(e)) { setAgYok(true); return; } try { chunkFailed(e); } catch { /* yenileniyor */ } });
    if (!visit) audio.music('menu');
    return () => { dead = true; h?.destroy(); handle.current = null; delete (window as unknown as { __kamp?: unknown }).__kamp; };
  }, [deneme]);
  const yenidenDene = () => { setAgYok(false); setDeneme((n) => n + 1); };
  useEffect(() => { if (!agYok) return; addEventListener('online', yenidenDene); return () => removeEventListener('online', yenidenDene); }, [agYok]);
  live.current.regions = regions;
  useEffect(() => { handle.current?.update({ camp: p.camp }); }, [p.camp]);
  const regionsInit = useRef(false);
  useEffect(() => { if (!regionsInit.current) { regionsInit.current = true; return; } handle.current?.update({ regions }); }, [regions.join()]);
  useEffect(() => { handle.current?.update({ team: p.team }); }, [p.team?.emblem, p.team?.name]);
  useEffect(() => { handle.current?.update({ canAskHelp: canAsk }); }, [canAsk, askTick]);
  useEffect(() => p.onHelped?.((building, seconds) => { handle.current?.helped(building, seconds); audio.play('pop', { semitones: 7 }); platform().haptic('light'); }), [p.onHelped]);
  useEffect(() => { handle.current?.setEdit(edit); if (edit) { setSel(null); if (once('odi.kamp.susTanitim')) sayDede('kamp-sus-01', 'Süsleme'); } else setSusSel(null); }, [edit]);

  async function ask(id: BuildingId) {
    audio.play('tap');
    if (await live.current.actions.ask(id)) setAskTick((n) => n + 1);
  }
  async function collect() {
    audio.play('tap');
    const from = handle.current?.screenPos('depo') ?? undefined;
    const n = await live.current.actions.collect();
    if (n && n > 0) { handle.current?.collected(n); audio.play('coinBurst'); platform().haptic('success'); void celebrate.coins({ amount: n, from, kind: 'jeton' }); }
  }
  async function collectRemedy() {
    audio.play('tap');
    const n = await live.current.actions.remedyCollect();
    if (n && n > 0) { handle.current?.remediesCollected(n); audio.play('coinBurst', { semitones: 5 }); platform().haptic('success'); }
    return n;
  }
  async function collectLib() {
    audio.play('tap');
    const n = await live.current.actions.libCollect();
    if (n && n > 0) { handle.current?.libCollected(n); audio.play('coinBurst', { semitones: 9 }); platform().haptic('success'); }
    return n;
  }
  const actions: CampActions = { ...p.actions, ask: async (id) => { const ok = await p.actions.ask(id); if (ok) setAskTick((n) => n + 1); return ok; }, collect: async () => { await collect(); return 0; }, remedyCollect: collectRemedy, libCollect: collectLib };

  useEffect(() => { if (sel) handle.current?.focus(sel, true); else handle.current?.unfocus(); }, [sel]);
  // dışarıdan istek (camp/istek.ts): tanıtımın bina penceresi, süs görevinin süsleme kipi
  const istek = useKampIstek();
  useEffect(() => {
    if (!ready || visit) return;
    if (istek.bina) { const id = istek.bina; useKampIstek.setState({ bina: null }); setEdit(false); setSel(id); }
    if (istek.susle) { useKampIstek.setState({ susle: false }); if (p.camp.decor) { setSel(null); setLevelPanel(false); setEdit(true); } }
    if (istek.goster) { const id = istek.goster; useKampIstek.setState({ goster: null }); setEdit(false); setSel(null); setLevelPanel(false); gosterBina(id); }
  }, [istek.bina, istek.susle, istek.goster, ready]);
  // Görevler › Git: bina ekranda değilse (üst gösterge ile alt kartların arasında) kamera ona kayar, sonra halka ile parlar (OT-ilk-kez-oyun-74)
  const [hedef, setHedef] = useState<BuildingId | null>(null);
  const gosterBina = (id: BuildingId) => {
    const c = handle.current; if (!c) return;
    const b = c.box(id); const base = host.current?.parentElement;
    const top = base?.querySelector('.camp-top')?.getBoundingClientRect().bottom ?? 120;
    const bottom = base?.querySelector('.camp-bottom')?.getBoundingClientRect().top ?? innerHeight - 200;
    if (!b || b.y < top || b.y + b.h > bottom || b.x < 8 || b.x + b.w > innerWidth - 8) c.focus(id);
    setHedef(id);
  };
  // açık paneldeki inşaat bitti (kristal, hızlandırıcı, süre, takım yardımı): panel kapanır ki kutlama, sahnedeki yükseliş ve Tüy Dede görünsün
  const selLevel = sel ? p.camp.buildings.find((b) => b.id === sel)?.level ?? 0 : -1;
  const selSeen = useRef<{ id: BuildingId; level: number } | null>(null);
  useEffect(() => {
    const was = selSeen.current;
    selSeen.current = sel ? { id: sel, level: selLevel } : null;
    if (sel && was?.id === sel && selLevel > was.level) setSel(null);
  }, [sel, selLevel]);
  const helpAll = async () => { audio.play('tap'); const n = await p.actions.helpAll(); if (n) { audio.play('coinBurst', { semitones: 4 }); platform().haptic('success'); } };
  const idle = surenler(p.camp).length < ustaOf(p.camp);
  const anyUpgrade = !visit && idle && p.camp.buildings.some((b) => canUpgrade(p.camp, p.wallet, b.id).ok);
  const invCount = Object.values(p.camp.decor?.inv ?? {}).reduce((a, n) => a + n, 0);
  // rozet yalnız boş süs yeri varken (yer doluysa yapılacak iş yok)
  const susRozet = susRozeti(p.camp.decor);
  const [cheering, setCheering] = useState(false);

  return (
    <div className={`camp-base${edit ? ' editing' : ''}${visit ? ' visiting' : ''}`} data-anit={anit ?? undefined}
      onPointerDownCapture={() => { if (anit === 'goruldu' && !useDede.getState().say) setAnit(null); }}>
      <div className="camp-canvas" ref={host} aria-label={visit ? `${visit.name} adlı oyuncunun kampı` : 'Kulak Kampı üs görünümü'} role="img" />
      {hedef && <HedefHalka id={hedef} handle={handle} onEnd={() => setHedef(null)} />}
      {!ready && (agYok
        ? <div className="camp-loading camp-agyok" role="status"><div className="card offline-card" data-icerik-yok><h2>Kamp yüklenemedi</h2><div className="muted">Bağlanınca açılır. İlerlemen cihazında kayıtlı.</div><button type="button" className="btn" onClick={() => { audio.play('tap'); yenidenDene(); }}>Tekrar dene</button></div></div>
        : <div className="camp-loading" aria-hidden><span><Art e="🏕️" size="1.15em" className="art-inline" /></span></div>)}
      <div className="camp-top">
        {visit
          ? <div className="topbar2 visit-bar"><button className="pill tb-pill tap ico" onClick={() => { audio.play('tap'); visit.onBack(); }} aria-label="Geri"><Icon name="back" size="1.1em" /></button><h1 className="grow min0">{visit.name} · Kamp</h1></div>
          : <TopBar title="Kamp" />}
        <div className="camp-hud" aria-label="Kaynaklar">
          {p.camp.xp && <CampLevelChip xp={p.camp.xp} onOpen={() => { audio.play('tap'); if (!visit) setLevelPanel(true); }} />}
          {!visit && p.camp.guc != null && <GucChip guc={p.camp.guc} onOpen={p.demo ? undefined : () => { audio.play('tap'); setGucPanel(true); }} />}
          {!visit && <UstaChips camp={p.camp} sNow={sNow} onSel={(b) => setSel(b.id)} />}
          {!visit && <MalzemeChips wallet={p.wallet} camp={p.camp} />}
          {!visit && !p.demo && p.camp.usta && <UstaChip usta={p.camp.usta} />}
          {!visit && p.camp.queued && <button className="hud-chip queued" data-testid="sirada-cip" onClick={() => { audio.play('tap'); setSel(p.camp.queued!.id); }} aria-label={`Sırada: ${defOf(p.camp.queued.id).name} Sv ${p.camp.queued.toLevel}; süren inşaat bitince başlar`}>
            <Art name="hourglass" size={15} className="art-inline" /> Sırada: <b>{shortOf(p.camp.queued.id)}</b>
          </button>}
          {!visit && ITEMS.some((it) => p.wallet.hizlandirici[it.k] > 0) && <span className="hud-chip speed" aria-label={`Hızlandırıcılar: ${ITEMS.map((it) => `${it.label} ${p.wallet.hizlandirici[it.k]} adet`).join(', ')}`}><Art e="⏩" size="1.15em" className="art-inline" />{ITEMS.filter((it) => p.wallet.hizlandirici[it.k] > 0).map((it) => <span key={it.k} className="hs"><small>{it.label.replace(' ', '')}</small><b>{p.wallet.hizlandirici[it.k]}</b></span>)}</span>}
          {p.demo && <span className="hud-chip" aria-label={`Jeton: ${fmtNum(p.wallet.jeton)}`}><Art e="🪙" size="1.15em" className="art-inline" /><b>{fmtNum(p.wallet.jeton)}</b></span>}
          {visit && <span className="hud-chip" aria-label={`${visit.cheers} alkış`}><Art name="heart" size={16} /> <b>{visit.cheers}</b> alkış</span>}
          {!p.demo && !visit && <GorevChips />}
        </div>
        {p.demo && <div className="camp-demo-tag">ÖNİZLEME · sunucuya bir şey gitmez</div>}
        {!agYok && p.netBanner}
      </div>

      <div className="camp-bottom">
        <DedeCard className="dede-camp" />
        {visit ? (
          <div className="cheer-bar" data-testid="alkis" aria-label="Hazır tepkiler">
            {visit.cheeredToday
              ? <div className="cheer-done"><Art name="heart" size={18} /> Bugün “{CAMP_CHEERS.find((c) => c.id === visit.cheeredToday)?.text}” bıraktın. Yarın yine gel!</div>
              : CAMP_CHEERS.map((c) => <button key={c.id} type="button" className="btn cheer" disabled={cheering} onClick={() => void (async () => { setCheering(true); audio.play('pop'); try { await visit.onCheer(c.id); } finally { setCheering(false); } })()}>{c.text}</button>)}
          </div>
        ) : edit ? (
          <SusPanel camp={p.camp} handle={handle.current} actions={p.actions} sel={susSel} setSel={setSusSel} onDone={() => { audio.play('tap'); setEdit(false); }} />
        ) : (<>
          {ready && idle && anyUpgrade && <div className="camp-hint"><Art e="👷" size="1.15em" className="art-inline" /> İnşaatçı boşta — bir binaya dokun, yükselt!</div>}
          <div className="camp-actions">
            {p.team && <button className={`btn camp-helpall${p.helpCount ? ' pulse' : ''}`} disabled={!p.helpCount} onClick={() => void helpAll()} aria-label={`Herkese yardım et (${p.helpCount})`}><Art e="🤝" size="1.15em" className="art-inline" /> {p.camp.decor ? 'Yardım et' : 'Herkese yardım et'}{` (${p.helpCount})`}</button>}
            {p.camp.decor && <button className="btn camp-susle" data-testid="susle" onClick={() => { audio.play('tap'); setEdit(true); }} aria-label={`Süsle${invCount ? `, envanterde ${invCount} süs` : ''}`}><Art name="palette" size={18} /> Süsle{susRozet > 0 && <i className="cnt-badge" data-testid="susle-rozet">{susRozet}</i>}</button>}
            <button className="btn ghost camp-listbtn" onClick={() => { audio.play('tap'); p.onList(); }} aria-label="Liste görünümü"><Icon name="list" size="1.1em" className="ic-inline" /> Liste</button>
          </div>
        </>)}
      </div>

      {/* ekran okuyucu / klavye için binalar */}
      <div className="sr-only">
        {p.camp.buildings.map((b) => <button key={b.id} onClick={() => (visit ? undefined : setSel(b.id))}>{defOf(b.id).name}, Sv {b.level}{b.upgradingTo ? `, Sv ${b.upgradingTo} yapılıyor` : p.camp.queued?.id === b.id ? `, Sv ${p.camp.queued.toLevel} sırada` : ''}</button>)}
      </div>

      {!p.demo && !visit && <GorevHost />}
      {sel && !visit && <BuildingPanel id={sel} camp={p.camp} wallet={p.wallet} team={!!p.team} fast={p.fast} sNow={sNow} actions={actions} onClose={() => { audio.play('tap'); setSel(null); }} />}
      {levelPanel && <CampLevelPanel camp={p.camp} onClose={() => { audio.play('tap'); setLevelPanel(false); }} />}
      {gucPanel && !p.demo && <GucPaneli camp={p.camp} wallet={p.wallet} onClose={() => { audio.play('tap'); setGucPanel(false); }} />}
    </div>
  );
}
