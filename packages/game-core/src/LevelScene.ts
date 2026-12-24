import Phaser from 'phaser';
import type { AbilityId, Entity, LevelSpec, RunResult } from '@odi/shared';
import { GROUND_Y, GAME_W, GAME_H, scoreRun } from '@odi/shared';
import { ABILITIES, BIOMES, FIRSTS, MODIFIERS, PATOLOJILER, journeyById, modifierAnnounce, patolojiKey, tutorialKey, type BiomeDef, type PatolojiId } from '@odi/content';
import { resolveTrack } from '@odi/audio';
import { yuzdeIyelik } from '@odi/meta';
import type { GameEvent, LevelOptions } from './bridge';
import { TouchInput } from './input';
import { flash, floatText, tapToStart, COLORS, banner, endCard } from './ui';
import { prefersReducedMotion, setFlashPolicy } from './render/flash';
import { setHighVisibility } from './render/quality';
import { AKICI_DEGIL, gfxOlay, yeniOlcum } from './gfx-ayar';
import { zeminKonturu, type KonturCizgi } from './render/kontur';
import { remedyName } from './play/remedy';
import { sfx, unlock, setSoundsEnabled, music, beatClock } from './audio';
import { luckyNoteTexture, tonotopyFreq } from './art';
import { RaceLayer } from './race';
import { DT, HERO_H, HERO_HW, BREATH } from './play/consts';
import { buildWorld, near, type WEnt, type World } from './play/world';
import { beatState, colorMatch, crumbleDelay, enemyAt, enemyKind, hazardAt, hazardWarn, initState, lastRect, melodyBehind, NO_INPUT, projectiles, solidAt, step, type SimEvent, type SimInput, type SimState } from './play/sim';
import { Planner } from './play/planner';
import { INTRO_S, bossStrip, liveWaves } from './play/boss';
import { escortDanger } from './play/escort';
import { bossTutorial, REFRESH_KEY, REFRESH_TEXT, Tutorial, TUTORIAL_MAX_S, TUTORIAL_SLOW } from './play/tutorial';
import {
  paintBiome, makeTerrain, drawEntity, createHeroView, createHud, createFx, createBossView, createProjectileLayer, createEscortView, luckyGlow, setVisualResolution, setFxQuality,
  type BiomeBackdrop, type EntityView, type EscortView, type EntityVisual, type HeroView, type HeroHandle, type LevelHudView, type LevelFx, type BossView, type ProjectileLayer, type TerrainRect, type TerrainLayer, type HintKind,
} from './play/visuals';

/** kabuğun/harness'in okuduğu özet durum (geriye uyum: state.finished, lives, custom.boss*) */
export interface LevelState {
  started: boolean; finished: boolean; lives: number; coins: number; score: number; timeSec: number; deaths: number; damageTaken: number; shield: number;
  custom: Record<string, number | string | boolean>;
}

/** hasardan sonra bu kadar oyun saniyesi övgü sözü gösterilmez */
const PRAISE_HURT_QUIET = 1.2;
const RECT_TYPES = new Set(['moving', 'lift', 'crumble', 'wall', 'barrier', 'door', 'freqgate', 'beat', 'echo', 'water', 'gravzone', 'current', 'hazard', 'platform']);
const STREAM_AHEAD = 700, STREAM_KEEP = 1000;

/**
 * Tek bölüm sahnesi. Oynanış play/sim.ts'teki deterministik adımla (1/60 sn sabit) yürür; bu sahne yalnızca
 * girdiyi toplar, adımları çalıştırır, sim olaylarını sese/ışığa/kutlamaya çevirir ve play/visuals.ts seam'leriyle çizer.
 * Bot (opts.bot) aynı adımın üstünde planlayıcı (play/planner.ts) ile oynar; boşta (botIdle) hiçbir girdi vermez.
 */
export class LevelScene extends Phaser.Scene {
  opts!: LevelOptions; spec!: LevelSpec; biome!: BiomeDef;
  world!: World; sim!: SimState; planner?: Planner;
  /** test botunun insan eli (LevelOptions.botHand): öğretici an ağır çekimini elin tepki süresine yansıtır */
  private botSlow?: (k: number) => void;
  input_!: TouchInput; state!: LevelState; race?: RaceLayer;
  heroView!: HeroView; hud!: LevelHudView;
  private backdrop?: BiomeBackdrop; private views = new Map<number, EntityView>(); private streamAt = 0;
  private projLayer!: ProjectileLayer; private bossView?: BossView; private escortView?: EscortView;
  /** fısıltının tehlike derecesi (play/escort.ts) ve göstergedeki uyarı (eşik aralığıyla: düşman sınırda gidip gelince yazı titremez) */
  private escDanger = 0; private escWarn = false;
  private acc = 0; private startAt = 0; private lastProgress = 0; private camX = 0; private camY = 0; private camAnchor = 0.66;
  private hintTimer?: Phaser.Time.TimerEvent; private fog?: Phaser.GameObjects.Image;
  /** Yüksek görünürlük (LevelOptions.highVisibility): zemin kenarı, engel ve düşman konturları (sisin/gecenin üstünde) */
  private hiVis?: Phaser.GameObjects.Graphics;
  /** boss alt şeridinde en son gösterilen boss yazısı (play/boss.ts bossStrip) */
  private bossStripId = '';
  /** alt şeritte "Kalbi açıkta!" ipucu duruyor mu (kalp kaybolunca aynı karede kalkar) */
  private stunHint = false;
  private fx!: LevelFx; private terrain!: TerrainLayer; private dpr = 1;
  /** görünüm (tasarım px; en az 390×780 — uzun/geniş ekranda fazlası: view.ts) ve oyun içi göstergenin güvenli alan inişi (tasarım px) */
  private vw = GAME_W; private vh = GAME_H; private hudTop = 0; private praiseFree = 0; private comboShown = 0;
  private combo = 0; private comboAt = -99; private maxCombo = 0; private chain = 0; private chainAt = -99; private firstsDone: string[] = [];
  private nearMissed = new Set<number>(); private lastHurtAt = -99;
  /** övgü kuşağı: hasar anında artar, sıradaki (gecikmeli) övgüler geçersiz olur */
  private praiseGen = 0;
  private luckyId = -1; private luckyGlowImg?: Phaser.GameObjects.Image; private luckyState: 'off' | 'armed' | 'got' | 'missed' = 'off';
  private tutorial?: Tutorial; private tutorialT = 0; private tutorAbilities = new Set<AbilityId>();
  /** bölüm içi ipuçları çiziliyor mu (alt şerit, el işaretli öğretici, dünya tabelaları): LevelOptions.hints / setHints */
  private hintsOn = true;
  /** kıl perdeleri: 3-8'de ilk üç perdeden önce "aşağı kaydır" ipucu; 5'te tazeleme anı bir kez, iki başarılı geçişten sonra hiç */
  private curtainHinted = new Set<number>(); private curtainPassed = new Set<number>(); private curtainSlides = 0; private refresherShown = false; private curtainHintId = -1; private curtainHintAt = -9;
  /** bölge patolojileri: x sırasıyla işaretli öğeler, bu koşuda görülenler, rozetli öğeler, son Tüy Dede cümlesinin anı */
  private patList: { id: number; x: number; pat: string }[] = []; private patIdx = 0; private patSeen = new Set<string>(); private patSighted = new Set<number>(); private patLineAt = -99;
  /** bu koşu Klinik korumasıyla başladı mı (sonuç kartı karşılanan vuruşu adıyla söylesin) */
  private revirStart = false;
  private pendingEdges: { pressed: boolean; released: boolean; swipeDown: boolean; swipeX: number } = { pressed: false, released: false, swipeDown: false, swipeX: 0 };
  private resultSent = false; private lastWall = 0; private chargeFrom = -1; private summaryDone = 0; private cues = new Map<number, number>(); private cueAt = -9;
  /** görsel kalite: gerçek cihazda kare hızı 2 sn boyunca 50'nin altında kalırsa 'low'a iner (bot/harness'te ölçülmez) */
  quality: 'high' | 'low' = 'high'; private perfMs = 0; private perfN = 0; private perfLast = 0;
  /** 2.1.2 keskinlik öğrenmesi (gfx-ayar.ts): bu bölümün ölçüm penceresi durumu; bölüm bitince/kapanınca bir kez kapanır */
  private gfx = yeniOlcum(); private gfxKapandi = false; private perfBasla = 0;

  constructor() { super('level'); }

  /** yarış katmanı ve harness araçları: hero.x / hero.y */
  get hero(): HeroHandle { return this.heroView.hero; }

  create() {
    this.opts = this.registry.get('opts') as LevelOptions; this.spec = this.opts.spec;
    this.biome = BIOMES[this.spec.biome];
    this.hintsOn = this.opts.hints !== false;
    setSoundsEnabled(this.opts.sounds !== false && !this.spec.modifiers.includes('cihaz-kapali'));
    // ışığa duyarlılık: flaşlar sınırlı (≤ 3/sn, beyaza yakın tam ekran kare yok); azaltılmış harekette hiç (render/flash.ts)
    setFlashPolicy({ reduced: this.opts.reducedMotion ?? prefersReducedMotion() });
    // Yüksek görünürlük: arka planın ışık süsleri soluk (render/quality.ts; arka plan boyanmadan önce yazılır, YN-225)
    setHighVisibility(!!this.opts.highVisibility);
    const ts = this.opts.timeScale ?? 1;
    // parçacıklar da sahne hız çarpanıyla (ağır çekim kayıt: tools/reels)
    this.sys.events.on(Phaser.Scenes.Events.ADDED_TO_SCENE, (o: Phaser.GameObjects.GameObject) => { if (o instanceof Phaser.GameObjects.Particles.ParticleEmitter) o.timeScale = this.opts.timeScale ?? 1; });
    if (ts !== 1) this.setTimeScale(ts);
    const isBoss = this.spec.mechanic === 'boss' || !!this.spec.boss;
    const track = isBoss ? 'boss' : (`biyom:${this.spec.biome}` as const);
    const bpm = resolveTrack(track)?.bpm ?? 100;

    // ---- simülasyon
    this.world = buildWorld(this.spec, { skills: this.opts.skills, bpm });
    const revirPct = this.opts.firstHitIgnorePct ?? 0;
    this.sim = initState(this.world, { lives: this.opts.lives, revir: !this.opts.bot && revirPct > 0 && Math.random() * 100 < revirPct, remedies: this.opts.race ? undefined : this.opts.remedies });
    this.revirStart = this.sim.revir;
    this.patList = this.world.ents.filter((e) => typeof e.p.patoloji === 'string').map((e) => ({ id: e.id, x: e.l, pat: String(e.p.patoloji) })).sort((a, b) => a.x - b.x);
    this.sim.events = [];
    if (this.opts.bot && !this.opts.botIdle) { const hand = this.opts.botHand?.(this.world); this.planner = new Planner(this.world, hand?.prefs); this.botSlow = hand?.slow; }
    this.state = { started: false, finished: false, lives: this.sim.lives, coins: 0, score: 0, timeSec: 0, deaths: 0, damageTaken: 0, shield: this.sim.shield, custom: {} };

    // ---- görünüm (seam'ler: play/visuals.ts)
    const w = this.world;
    // keskinlik: oyun cihaz piksel oranında boyutlanır, kamera aynı oranda yakınlaşır (köşe kökenli: tasarım birimi = 390×780)
    this.dpr = Number(this.registry.get('dpr') ?? 1) || 1; setVisualResolution(this.dpr);
    // Büyük yazı (Ayarlar): gösterge, uçan yazı ve şerit yazıları büyür (ui.ts textScale; yalnız görsel)
    const textK = this.opts.bigText ? 1.2 : 1; this.registry.set('textScale', textK);
    this.cameras.main.setZoom(this.dpr).setOrigin(0, 0);
    this.measureView();
    this.quality = this.dpr > 1 ? 'high' : 'low'; setFxQuality(1);
    this.backdrop = paintBiome(this, this.biome, w.worldW, GROUND_Y + 1200, this.quality, levelVariant(this.spec));
    const terrain: TerrainRect[] = [];
    for (const e of w.ents) if (isTerrain(e)) terrain.push({ l: e.l, t: e.t, r: e.r, b: e.b, kind: e.type === 'wall' ? 'wall' : e.p.tavan ? 'ceiling' : 'platform' });
    this.terrain = makeTerrain(this, terrain, this.biome);
    const heroColor = this.opts.cosmetic?.color ?? (this.spec.biome.startsWith('koklea') ? 0x0e9c98 : 0x6c4cf1);
    this.heroView = createHeroView(this, this.opts.cosmetic, w.startX, w.startY, heroColor, { breathIntro: this.spec.number === ABILITIES.yuz.level });
    this.projLayer = createProjectileLayer(this, this.biome);
    if (this.sim.boss) { this.bossView = createBossView(this, this.sim.boss.kind, this.sim.boss.name, GROUND_Y, this.biome); this.bossView.layout?.(this.vw, this.hudTop); }
    this.fx = createFx(this, this.biome);
    this.hud = createHud(this, heroColor, this.hudTop, textK);
    if (!w.boss) this.hud.setCheckpoints(w.sectionX.slice(1).map((x) => x / w.gateX));
    this.hud.belowBossBar(this.bossBarBottom());
    this.hud.onPause(() => this.opts.onPauseRequest?.());
    this.input_ = new TouchInput(this, this.spec.modifiers.includes('ayna'));
    if (this.spec.assist) this.input_.hSwipePx = this.spec.assist.swipePx;
    this.input_.blockZones.push({ hit: (x, y) => this.hud.pauseHit(x, y), onTap: () => this.hud.pressPause() });
    // ses aç/kapat (1.1.0): kabuk geri çağrı verdiyse düğme görünür; isabeti duraklatınkinden önce denenir (alanları orta çizgide ayrılır)
    if (this.opts.onSoundToggle) {
      this.hud.setSound(this.soundOn ?? this.opts.soundOn !== false);
      this.hud.onSound(() => this.opts.onSoundToggle?.());
      this.input_.blockZones.unshift({ hit: (x, y) => this.hud.soundHit(x, y), onTap: () => this.hud.pressSound() });
    }
    // sis/gece örtüsü; Yüksek görünürlükte daha açık (yalnız görsel) ve konturlar örtünün üstünde
    const hv = !!this.opts.highVisibility; const night = this.spec.modifiers.includes('gece');
    if (night || this.spec.modifiers.includes('sis')) this.buildFog(night ? (hv ? 0.6 : 0.96) : (hv ? 0.45 : 0.8));
    if (hv && !w.boss) this.hiVis = this.add.graphics().setDepth(81);
    // değiştiriciler (YN-102): göstergede kalıcı rozet; duyuru bölüm başlayınca (begin)
    const mods = this.spec.modifiers.filter((m) => MODIFIERS[m]);
    this.hud.setModifiers(mods.map((m) => ({ id: m, name: MODIFIERS[m].name })));
    if (this.opts.lucky && !this.opts.bot) this.armLucky();
    this.camX = Math.max(0, w.startX - GAME_W * 0.3 - (this.vw - GAME_W)); this.camY = w.startY - GAME_H * this.camAnchor - this.camUp();
    this.syncCamera(1); this.syncViews(true); this.syncHero(); this.syncHud();

    this.emit({ type: 'ready' });
    music(track);
    const begin = () => {
      unlock(); music(track); this.state.started = true; this.startAt = this.time.now; this.emit({ type: 'started' });
      if (this.spec.intro) this.hint(this.spec.intro, INTRO_S * 1000, undefined, 'giris');
      // değiştirici duyurusu: ad + ne yapmalı, ~3 sn (oyun durmaz; bot kipinde de yalnız yazı). Şanslı Nota şeridi ondan sonra.
      const annMs = mods.length ? 2600 + 600 * mods.length : 0;
      if (mods.length) { const lines = mods.map(modifierAnnounce); for (let i = 0; i < mods.length; i++) this.emit({ type: 'hint', id: `mod-${mods[i]}`, text: lines[i]! }); if (this.hintsOn) this.hud.announce(lines.join('\n'), annMs); }
      if (this.luckyState === 'armed') this.time.delayedCall(500 + annMs, () => banner(this, 'Bu bölümde bir Şanslı Nota var!', 0x22a565, 2200, luckyNoteTexture(this)));
    };
    if (this.opts.race) {
      const race = this.opts.race;
      this.race = new RaceLayer({ scene: this, hero: this.hero, gateX: w.gateX, startX: w.startX, startY: w.startY, timeScale: ts, top: this.hudTop, haptic: (k) => this.emit({ type: 'haptic', kind: k }), live: () => this.state.started && !this.state.finished, heroColor }, race);
      const go = () => { this.input_.tick(); begin(); };
      const delay = this.opts.bot ? Math.max(0, race.botDelayMs ?? 0) : 0;
      this.race.countdown(`${this.spec.number}. ${this.spec.name}\n${this.spec.objective.label}`, () => { if (delay) this.time.delayedCall(delay, go); else go(); });
    } else if (this.opts.bot) begin(); else {
      // melodi hedefi sesi kapalı oynayana da görünsün: hangi nota, hangi sıra (her doğru notada "Nota 3/7" yazar)
      const how = this.spec.objective.id === 'melody' ? '\nNota biçimli olanları soldan sağa, atlamadan topla' : '';
      tapToStart(this, `${this.spec.name}\n\n${this.spec.objective.label}${how}\n\nDokun ve başla`, () => { this.input_.consumeActive(); begin(); });
    }

    (globalThis as unknown as { __odiScene?: LevelScene }).__odiScene = this;
    // oyun yok edilince 'shutdown' gelmez, yalnız 'destroy': kanca yok edilen sahneyi (ve oyununu) bir sonraki bölüme kadar tutmasın
    const unhook = () => { const g = globalThis as unknown as { __odiScene?: LevelScene }; if (g.__odiScene === this) g.__odiScene = undefined; };
    this.events.once('shutdown', unhook); this.events.once('destroy', unhook);
    // keskinlik öğrenmesi: bölüm bitmeden kapatılsa da (Çık, yeniden dene, uygulama arka plana) ölçülen kısım sayılır
    const gfxKapat = () => this.gfxBitti(); this.events.once('shutdown', gfxKapat); this.events.once('destroy', gfxKapat);
  }

  override update(_t: number, dtMs: number) {
    this.race?.update();
    if (!this.state.started) { this.syncHero(); return; }
    if (this.state.finished) return; // bitiş animasyonu kahraman sprite'ını kendisi taşır
    // bot (harness): duvar saati — Phaser düşük kare hızında deltayı kırptığından simülasyon gerçek zamanın gerisinde kalmasın
    const wall = performance.now(); const botDt = this.lastWall ? (wall - this.lastWall) / 1000 : dtMs / 1000; this.lastWall = wall;
    // kare başına en çok 0,25 oyun saniyesi (ağır çekimde gerçek süre buna göre uzar)
    const ts = this.opts.timeScale ?? 1;
    const realDt = Math.min(0.25 / Math.min(1, ts), this.opts.bot ? botDt : dtMs / 1000);
    const slow = this.tutorial ? TUTORIAL_SLOW : 1;
    this.acc += realDt * ts * slow;
    if (this.tutorial) { this.tutorialT += realDt * Math.min(1, ts); if (this.tutorialT > TUTORIAL_MAX_S) this.endTutorial(false); }
    if (this.comboShown && this.sim.t - this.comboAt > 1.4) { this.comboShown = 0; this.hud.setCombo(0, 1); }
    this.beatSync();
    this.curtainWatch(); this.pathologyWatch();
    const raw = this.input_.tick();
    // tek karelik girdiler (dokunuş, kaydırma) bir sonraki sim adımına kadar bekletilir: o karede adım yoksa kaybolmasın
    const pe = this.pendingEdges;
    pe.pressed ||= raw.primaryPressed; pe.released ||= raw.primaryReleased; pe.swipeDown ||= raw.secondaryPressed; if (raw.swipeX) pe.swipeX = raw.swipeX;
    let first = true; let n = 0;
    while (this.acc >= DT && n < 40 && !this.sim.finished && !this.sim.failed) {
      let inp: SimInput;
      if (this.planner) { inp = this.planner.next(this.sim); this.mirrorBotInput(inp); }
      else if (this.opts.bot) inp = NO_INPUT;
      else {
        // yatay kaydırma: koşunun tersi → geri dön; koşu yönü → ses darbesi (yetenek açık değilse sim yok sayar)
        const sx = first ? pe.swipeX : 0; const hd = this.sim.hero.dir;
        inp = { down: raw.primaryDown, pressed: first && pe.pressed, released: first && pe.released, swipeDown: first && pe.swipeDown, dash: sx !== 0 && sx === hd, turn: sx !== 0 && sx !== hd };
        if (first) { pe.pressed = false; pe.released = false; pe.swipeDown = false; pe.swipeX = 0; }
      }
      step(this.world, this.sim, inp);
      first = false; this.acc -= DT; n++;
      this.handleEvents();
      if (this.state.finished) break;
    }
    if (n >= 40) this.acc = 0;
    // ilk canavarın öğretici anı yumruk kalkınca biter (vuramadıysa savaş normal hızda sürer)
    if (this.tutorial?.boss && !this.sim.boss?.fists.some((f) => f.st === 'planted')) this.endTutorial(false);
    if (this.sim.failed && !this.state.finished) { this.fail(this.sim.failed); return; }
    if (this.sim.finished && !this.state.finished) { this.finish(); }
    this.state.timeSec = this.sim.t; this.state.lives = this.sim.lives; this.state.coins = this.sim.coins; this.state.deaths = this.sim.deaths; this.state.damageTaken = this.sim.damageTaken; this.state.shield = this.sim.shield;
    if (this.sim.boss) this.bossStripTick();
    if (this.sim.boss) { const b = this.sim.boss; this.state.custom.bossHp = b.hp; this.state.custom.bossPhase = b.phase; this.state.custom.bossMode = b.mode; this.state.custom.bossDefeated = b.defeated; }
    this.syncCamera(realDt * Math.min(1, ts)); this.syncViews(false); this.syncHero(); this.syncHud();
    this.backdrop?.update(this.cameras.main);
    this.watchPerf();
    if (this.fog) { const cam = this.cameras.main; this.fog.setPosition(this.hero.x - cam.scrollX, this.hero.y - 30 - cam.scrollY); }
    this.drawHiVis();
    this.nearMiss(); this.cochleaCue();
    if (this.luckyState === 'armed') this.tickLucky();
    if (this.time.now - this.lastProgress > 500) { this.lastProgress = this.time.now; this.emit({ type: 'progress', pct: this.pct(), coins: this.sim.coins, score: this.state.score }); }
  }

  // ------------------------------------------------------------------ olaylar → his
  private handleEvents() {
    const evs = this.sim.events!; if (!evs.length) return;
    for (const e of evs) this.onEvent(e);
    evs.length = 0;
  }
  private onEvent(e: SimEvent) {
    const hv = this.heroView; const S = this.state;
    if (this.tutorial?.success.includes(e.k)) this.endTutorial(true);
    switch (e.k) {
      case 'jump': sfx.jump(); this.fx.jumpPuff(e.x, e.y); this.emit({ type: 'haptic', kind: 'light' }); break;
      case 'airjump': sfx.doubleJump(); this.fx.jumpPuff(e.x, e.y); break;
      case 'walljump': sfx.jump(); this.fx.jumpPuff(e.x, e.y - 20); this.emit({ type: 'haptic', kind: 'light' }); break;
      case 'cling': sfx.tick(); break;
      case 'land': hv.land(Number(e.n ?? 600)); this.fx.landDust(e.x, e.y, Math.min(1, Number(e.n ?? 600) / 900)); sfx.land(); break;
      case 'slide': sfx.tick(); this.emit({ type: 'haptic', kind: 'light' }); break;
      case 'uturn': sfx.tick(); this.fx.jumpPuff(e.x, e.y); this.emit({ type: 'haptic', kind: 'light' }); break;
      case 'tramp-strong': {
        const perfect = e.s?.startsWith('perfect'); const beat = e.s?.endsWith('beat');
        sfx.bounce(); if (perfect) sfx.perfect(beat ? 4 : 2); this.views.get(e.id ?? -1)?.poke();
        this.fx.perfectRing(e.x, e.y, perfect ? (beat ? 'Mükemmel · Vuruşta!' : 'Mükemmel!') : beat ? 'Vuruşta!' : 'Güçlü!');
        this.emit({ type: 'haptic', kind: perfect ? 'heavy' : 'medium' }); if (perfect) this.chainHit();
        break;
      }
      case 'tramp-weak': sfx.tick(); this.views.get(e.id ?? -1)?.poke(); break;
      case 'spring': case 'launch': sfx.bounce(); this.fx.jumpPuff(e.x, e.y); this.emit({ type: 'haptic', kind: 'medium' }); break;
      case 'hook': sfx.tick(); this.emit({ type: 'haptic', kind: 'light' }); break;
      case 'unhook': sfx.jump(); break;
      case 'pound': sfx.tick(); break;
      case 'poundland': sfx.hit(); this.cameras.main.shake(120, 0.008); this.fx.landDust(e.x, e.y, 1); hv.land(1400); this.emit({ type: 'haptic', kind: 'medium' }); break;
      case 'dash': sfx.power(); this.emit({ type: 'haptic', kind: 'light' }); break;
      case 'flip': sfx.power(); flash(this, 0xd6b8ff, 0.3, 160); break;
      case 'splash': sfx.land(); this.fx.landDust(e.x, e.y, 0.6); break;
      case 'coin': this.collectCoin(e); break;
      case 'collect': S.score += 50; this.fx.comboBurst(e.x, e.y, 16); this.hud.flyNote(e.x, e.y); sfx.combo(10); floatText(this, e.x, e.y - 20, '+5 nota', COLORS.amber); break;
      case 'note': { const ent = this.world.ents[e.id!]!; sfx.toneAt(tonotopyFreq(1 - Number(ent.p.t ?? 0.5)), 0.25); floatText(this, e.x, e.y - 10, `Nota ${e.n}/${this.spec.objective.target ?? this.world.notesTotal}`, COLORS.accent); S.score += 40; break; }
      case 'noteWrong': sfx.tick(); floatText(this, e.x, e.y - 10, 'sıra değil', COLORS.coral); break;
      // sıra bozuldu (YN-183): gösterge kalıcı değişir (syncHud); kural bir kez yazılır
      case 'melodyBroken': this.hint('Sıra bozuldu: melodi notaları soldan sağa, atlamadan toplanır', 3000, undefined, 'melodi-sira'); break;
      case 'cochlea': S.score += 200; sfx.levelUp(); this.afterPraise(() => this.fx.cochleaPickup(e.x, e.y)); this.emit({ type: 'haptic', kind: 'success' }); break;
      case 'power': {
        sfx.power(); this.emit({ type: 'haptic', kind: 'success' }); this.firstTime('guc');
        const k = e.s; floatText(this, this.hero.x, this.hero.y - 70, k === 'shield' ? 'Kalkan!' : k === 'magnet' ? 'Mıknatıs 8s' : k === 'life' ? '+1 can' : 'Hız!', k === 'life' ? COLORS.coral : COLORS.accent); break;
      }
      case 'fork': sfx.toneAt(tonotopyFreq(Number(e.n ?? 0.5)), 0.4); floatText(this, e.x, e.y - 30, 'Frekans ayarlandı', COLORS.accent2); break;
      case 'freqwrong': floatText(this, e.x, e.y - 60, 'Yanlış frekans!', COLORS.coral); break;
      case 'checkpoint': sfx.tick(); this.fx.checkpointLight(e.x, e.y); floatText(this, e.x, e.y - 60, 'Kontrol noktası', COLORS.accent2); this.emit({ type: 'checkpoint', x: e.x }); this.firstTime('kontrol'); this.sectionSummary(this.world.ents[e.id!]?.sec ?? 0); break;
      case 'hurt': this.onHurt(e); break;
      case 'respawn': flash(this, 0xc9b8ff, 0.3, 240); this.clearPraise(); this.resetTutorTrigger(); break;
      case 'freefall': floatText(this, e.x, e.y - 160, 'Sorun değil — tekrar!', COLORS.accent2); break;
      case 'spikegrace': floatText(this, e.x, e.y - 160, 'Dikkat, diken!', COLORS.accent2); this.emit({ type: 'haptic', kind: 'light' }); break;
      case 'remedy': {
        // Tedavi Odası malzemesi patoloji engelini etkisiz kıldı (docs/14-kamp.md §4)
        const [rid = '', pat = ''] = String(e.s ?? '').split('|');
        this.views.get(e.id ?? -1)?.patho('cured'); sfx.power(); this.fx.perfectRing(e.x, e.y - 30, null);
        banner(this, `${remedyName(rid)} korudu!`, 0x1b8f52, 1600);
        this.emit({ type: 'remedy', id: rid, pathology: pat, left: Number(e.n ?? 0) }); this.emit({ type: 'haptic', kind: 'success' });
        break;
      }
      case 'kill': S.score += 50; sfx.bounce(); this.fx.perfectRing(e.x, e.y - 20, null); floatText(this, e.x, e.y - 40, e.s === 'stomp' ? '+50 ezme!' : '+50', COLORS.accent2); this.emit({ type: 'haptic', kind: 'medium' }); this.firstTime('ezme'); this.chainHit(); break;
      case 'shieldbounce': sfx.tick(); floatText(this, e.x, e.y - 50, 'Kalkanlı! Çakıl ya da atıl', COLORS.muted); break;
      case 'break': S.score += 20; sfx.hit(); this.fx.hitFlash(e.x, e.y); this.cameras.main.shake(80, 0.005); break;
      case 'crumble': if (e.s === 'kir') sfx.hit(); else sfx.tick(); break;
      case 'switch': sfx.power(); floatText(this, e.x, e.y - 60, 'Kapı açıldı!', COLORS.accent2); this.emit({ type: 'haptic', kind: 'success' }); break;
      case 'tutor': this.startTutorial(e); break;
      case 'bossTutor': this.startBossTutorial(); break;
      case 'escort': this.hint('Fısıltı seni izliyor. Onu düşmanlardan koru!', 2500, undefined, 'eskort'); break;
      case 'escortLost': this.hint('Fısıltı yaralandı… hedef kaçtı', 2000, undefined, 'eskort-kayip'); break;
      case 'chase': this.hint('Işık treni geliyor! Durma, atıl!', 2200, undefined, 'kovalama'); this.cameras.main.shake(200, 0.006); break;
      case 'nefes': floatText(this, e.x, e.y - 60, 'Nefes!', COLORS.coral); break;
      case 'bubble': sfx.tick(); break;
      case 'bossWarn': sfx.tick(); break;
      case 'bossSlam': this.cameras.main.shake(160, 0.014); sfx.hit(); break;
      case 'bossHit': sfx.bounce(); flash(this, 0xffe066, 0.3); this.cameras.main.shake(160, 0.012); this.bossView?.say?.('hit', Number(e.n)); this.emit({ type: 'haptic', kind: 'heavy' }); S.score += 100; break;
      // faz talimatı alt şeride bossStripTick'ten gelir (canavarın fazından okunur; çubukla aynı karede değişir, YN-184)
      case 'bossPhase': sfx.toneAt(110, 0.5); break;
      case 'bossScream': this.hint('Bağırıyor! 3 notayı topla: kalbi açılır', 2000, undefined, 'boss-bagir'); sfx.toneAt(80, 0.5); this.cameras.main.shake(200, 0.008); break;
      case 'bossNote': sfx.toneAt(440 * Math.pow(2, Number(e.n ?? 1) / 12), 0.18); this.bossView?.say?.('note', Number(e.n ?? 1), 3); break;
      // ipucu kalp göründüğü karede çıkar, kalp kaybolduğu karede kalkar (bossStripTick; YN-233)
      case 'bossStun': this.hint('Kalbi açıkta! İleri fırla ya da havadan aşağı kaydırıp üstüne in', 30000, undefined, 'boss-sersem', true); this.stunHint = true; sfx.power(); break;
      // yenildi: çubuk "Yenildi!" der, şeritte son fazın talimatı kalmasın
      case 'bossDown': this.hud.toast('', 0, true); flash(this, 0xffe08a, 0.35, 320); this.cameras.main.shake(420, 0.02); this.emit({ type: 'haptic', kind: 'success' }); this.fx.comboBurst(e.x, e.y, 60);
        if (this.sim.boss?.kind === 'canavar') [392, 392, 440, 392, 330, 294, 262, 294, 330, 262].forEach((f, i) => this.time.delayedCall(120 + i * 180, () => sfx.toneAt(f, 0.22)));
        floatText(this, GAME_W / 2, GROUND_Y - 220, this.sim.boss?.kind === 'canavar' ? 'Ninni beyne ulaştı' : 'Kanal açıldı!', COLORS.accent); break;
      default: break;
    }
  }
  private onHurt(e: SimEvent) {
    // sesi kapalı oyuncu da görsün (YN-099): kalkan vuruşu karşıladı; vuruş yine hasar sayılır (karar 37), göstergede sayı düşer
    if (e.s === 'shield') { sfx.hit(); floatText(this, e.x, e.y - 70, 'Kalkan bir vuruşu karşıladı', COLORS.accent); return; }
    if (e.s === 'revir') { sfx.power(); floatText(this, e.x, e.y - 70, 'Klinik korudu!', COLORS.accent2); return; }
    this.lastHurtAt = this.sim.t; this.clearPraise();
    sfx.hit(); this.fx.hitFlash(); this.cameras.main.shake(160, 0.01); this.emit({ type: 'haptic', kind: 'heavy' }); this.emit({ type: 'damage', lives: this.sim.lives });
  }
  private collectCoin(e: SimEvent) {
    const S = this.state; S.coins = this.sim.coins; S.score += 10; this.emit({ type: 'haptic', kind: 'light' });
    this.fx.noteSparkle(e.x, e.y); this.hud.flyNote(e.x, e.y);
    if (e.id === this.luckyId && this.luckyState === 'armed') this.collectLucky(e.x, e.y);
    const now = this.sim.t; this.combo = now - this.comboAt < 1.4 ? this.combo + 1 : 1; this.comboAt = now;
    sfx.coin(this.combo); this.maxCombo = Math.max(this.maxCombo, this.combo);
    const mult = Math.min(4, 1 + Math.floor(this.combo / 5)); this.hud.setCombo(this.combo, mult); this.comboShown = this.combo;
    if (this.combo % 5 === 0) {
      const bonus = this.combo * 4; S.score += bonus; floatText(this, e.x, e.y - 16, `Seri x${this.combo}  +${bonus}`, COLORS.amber); sfx.combo(this.combo); this.emit({ type: 'haptic', kind: 'medium' });
      const words = ['Güzel!', 'Harika!', 'Mükemmel!', 'Kulaklara ziyafet!', 'Efsane frekans!'];
      this.fx.comboBurst(e.x, e.y, this.combo); this.praise(words[Math.min(words.length - 1, this.combo / 5 - 1)]!); this.firstTime('seri5');
    }
  }

  // ------------------------------------------------------------------ öğretici an
  private showTutorial(a: AbilityId): boolean {
    if (this.opts.race) return false;
    const key = tutorialKey(a);
    if (this.firstsDone.includes(key)) return false;
    return this.opts.firsts === undefined || this.opts.firsts.includes(key);
  }
  private startTutorial(e: SimEvent) {
    const a = e.s as AbilityId; if (!a || this.tutorial) return;
    const ent = e.id !== undefined ? this.world.ents[e.id] : undefined;
    if (ent?.p.refresher) {
      // tazeleme: bu koşuda bir kez; oyuncu iki perdeyi başarıyla geçtiyse (kalıcı anahtar) hiç
      if (this.opts.race || this.refresherShown || this.firstsDone.includes(REFRESH_KEY) || (this.opts.firsts !== undefined && !this.opts.firsts.includes(REFRESH_KEY))) return;
      this.refresherShown = true; this.tutorial = new Tutorial(a, e.id ?? -1, this.hud, this.backdrop, REFRESH_TEXT, this.hintsOn); this.tutorialT = 0; this.botSlow?.(TUTORIAL_SLOW);
      this.emit({ type: 'hint', id: REFRESH_KEY, text: REFRESH_TEXT }); return;
    }
    if (!this.showTutorial(a)) return;
    this.tutorial = new Tutorial(a, e.id ?? -1, this.hud, this.backdrop, undefined, this.hintsOn); this.tutorialT = 0; this.tutorAbilities.add(a); this.botSlow?.(TUTORIAL_SLOW);
    this.emit({ type: 'hint', id: tutorialKey(a), text: this.tutorial.text });
  }
  /** ilk canavarın öğretici anı (play/tutorial.ts bossTutorial): ilk saplı yumrukta bir kez; zayıf nokta parlar, oyun yavaşlar */
  private startBossTutorial() {
    if (this.opts.race || this.tutorial || this.state.finished) return;
    this.tutorial = bossTutorial(this.hud, this.backdrop, this.hintsOn); this.tutorialT = 0; this.botSlow?.(TUTORIAL_SLOW);
    this.emit({ type: 'hint', id: 'boss-ogret', text: this.tutorial.text });
  }
  /** kıl perdesi ipucu (3-8) ve 5'teki başarılı geçiş sayımı */
  private curtainWatch() {
    const n = this.spec.number; if (n < 3 || n > 8 || this.opts.race) return;
    const h = this.sim.hero;
    // ipucu yalnız perdenin zemin yolunda koşarken (kahramanın ayağı perdenin alt kenarının hemen altında; havada, rüzgâr kapısı
    // uçuşunda ya da zar sıçrayışında değil); perde geçilince ya da kahraman perdenin üstüne çıkınca kalkar
    const onPath = (e: WEnt) => h.grounded && !h.launched && h.y >= e.b && h.y - e.b < 70;
    if (this.curtainHintId >= 0) {
      const c = this.world.ents[this.curtainHintId]!;
      if (this.sim.t - this.curtainHintAt > 1.7) this.curtainHintId = -1; // süresi doldu, kendi kendine kalktı
      else if (h.x > c.r || h.launched || h.y < c.b - 90) { if (!this.tutorial) { this.hintTimer?.remove(); this.hud.hideHint(); } this.curtainHintId = -1; }
    }
    for (const id of near(this.world, h.x - 40, h.x + 360)) {
      const e = this.world.ents[id]!; if (!e.p.curtain) continue;
      // önünde kayma öğretici anı (3'teki yeni yetenek ya da 5'teki tazeleme) varsa ipucu onun yerini tutmaz (iki yazı üst üste gelmesin)
      const tutorAhead = this.world.ents.some((t) => t.type === 'tutor' && t.p.ability === 'kayma' && t.r > h.x && t.l < e.l && (t.p.refresher ? n === 5 && !this.refresherShown : this.showTutorial('kayma')));
      if (onPath(e) && !tutorAhead && !this.curtainHinted.has(id) && e.l - h.x < 320 && e.l > h.x && this.curtainHinted.size < 3 && !this.tutorial) { this.curtainHinted.add(id); this.curtainHintId = id; this.curtainHintAt = this.sim.t; this.hint('Aşağı kaydır: altından kay', 1600, 'swipeDown', 'perde-kay'); }
      if (!this.curtainPassed.has(id) && h.x > e.r) { this.curtainPassed.add(id); if (n === 5 && h.invuln <= 0) { this.curtainSlides++; if (this.curtainSlides >= 2 && !this.firstsDone.includes(REFRESH_KEY)) this.firstsDone.push(REFRESH_KEY); } }
    }
  }
  /** bölge patolojisi ilk görüş: adı göstergenin üst bandında (uyarı simgesiyle, sırayla), öğede uyarı rozeti; oyuncunun ilk karşılaşmasında Tüy Dede'nin cümlesi (kalıcı: patoloji:<id>) */
  private pathologyWatch() {
    if (this.opts.race || this.state.finished) return;
    const h = this.sim.hero;
    while (this.patIdx < this.patList.length) {
      const q = this.patList[this.patIdx]!; if (q.x - h.x > 250) break;
      const P = PATOLOJILER[q.pat as PatolojiId];
      if (!P || this.patSeen.has(q.pat)) { this.patIdx++; continue; }
      // öğretici an ya da az önceki Tüy Dede cümlesi sürerken bekle (üst üste yazı yok)
      if (this.tutorial || this.sim.t - this.patLineAt < 3.8) break;
      this.patIdx++; this.patSeen.add(q.pat); this.patSighted.add(q.id); this.views.get(q.id)?.patho('sighted');
      const key = patolojiKey(P.id);
      const first = !this.firstsDone.includes(key) && (this.opts.firsts === undefined || this.opts.firsts.includes(key));
      this.hud.pathology(P.ad);
      if (first) { this.firstsDone.push(key); this.hint(`Tüy Dede: ${P.sade}`, 3600, undefined, key); this.patLineAt = this.sim.t; }
      this.emit({ type: 'pathology', id: P.id, first });
    }
  }
  private endTutorial(success: boolean) {
    const t = this.tutorial; if (!t) return; this.tutorial = undefined; t.done(); this.botSlow?.(1);
    if (success) {
      this.praise('Harika!'); sfx.perfect(2);
      if (t.boss) return;
      const key = tutorialKey(t.ability); if (this.opts.firsts?.includes(key) && !this.firstsDone.includes(key)) this.firstsDone.push(key);
      else if (!this.firstsDone.includes(key)) this.firstsDone.push(key);
    }
  }
  /** düşüp geri dönen oyuncu öğretici anı yeniden yaşar (başaramadıysa) */
  private resetTutorTrigger() {
    if (this.tutorial) { const id = this.tutorial.tutorId; this.endTutorial(false); if (id >= 0) this.sim.collected.delete(id); }
    for (const e of this.world.ents) if (e.type === 'tutor' && !e.p.refresher && this.sim.collected.has(e.id) && !this.firstsDone.includes(tutorialKey(String(e.p.ability) as AbilityId)) && e.l > this.sim.hero.x) this.sim.collected.delete(e.id);
  }

  // ------------------------------------------------------------------ çizim eşitleme
  private syncCamera(dt: number) {
    const cam = this.cameras.main; const h = this.sim.hero;
    // boss arenası (390) görünümde ortalı; fazladan yükseklik zeminin altını gösterir
    if (this.world.boss) { cam.setScroll(-(this.vw - GAME_W) / 2, GROUND_Y - GAME_H + 140 - this.camUp()); return; }
    // yatay: koşu yönünde görünen mesafe (390 × 0,68) her ekranda aynı; geniş ekranın fazlası kahramanın arkasında kalır
    const tx = h.x - (h.dir > 0 ? this.vw - GAME_W * 0.68 : GAME_W * 0.68);
    // dikey çerçeve: kahramanın ayağı ekranın ~%66'sında (alttaki toprak yerine üstteki oyun alanı görünsün).
    // Bakış payı: tırmanış/sıçrayışta yukarıyı (%72), hızlı düşüşte ve sıvıda aşağıyı (%52) gösterir; ters yerçekiminde ayna (%34).
    const rising = h.wallId >= 0 || h.vy * h.g < -500, falling = h.vy * h.g > 520 && !h.grounded;
    let anchor = h.water >= 0 ? 0.52 : rising ? 0.72 : falling ? 0.52 : 0.66;
    if (h.g < 0) anchor = 1 - anchor;
    this.camAnchor += (anchor - this.camAnchor) * (1 - Math.pow(0.05, Math.min(0.1, dt)));
    const up = this.camUp(); const ty = h.y - GAME_H * this.camAnchor - up;
    const k = 1 - Math.pow(0.0008, Math.min(0.1, dt)); const ky = 1 - Math.pow(0.004, Math.min(0.1, dt));
    this.camX += (tx - this.camX) * k; this.camY += (ty - this.camY) * ky;
    // dikey sınır: eski 390×780 çerçevesi aynı aralıkta; uzun görünümün alt kenarı zemin gövdesinin (GROUND_Y + 760) üstünde kalır
    this.camX = Math.max(0, Math.min(Math.max(0, this.world.worldW - this.vw), this.camX)); this.camY = Math.max(-1700 - up, Math.min(GROUND_Y + 700 - GAME_H - up, GROUND_Y + 740 - this.vh, this.camY));
    cam.setScroll(Math.round(this.camX * this.dpr) / this.dpr, Math.round(this.camY * this.dpr) / this.dpr);
  }
  private syncHero() {
    const h = this.sim.hero; const hook = h.hookId >= 0 ? this.world.ents[h.hookId]! : null;
    // yüksek zıplama şarjı: yükselişte basılı tutuldukça dolar (tam yükseklik ≈ 0,45 sn); bırakınca / düşüşte söner
    const charging = h.jumpRise && h.held && !h.cut && h.vy * h.g < 0 && h.hookId < 0 && h.water < 0;
    if (charging) { if (this.chargeFrom < 0) this.chargeFrom = this.sim.t; } else if (!(h.jumpRise && h.held && !h.cut)) this.chargeFrom = -1;
    const charge = this.chargeFrom >= 0 ? Math.min(1, (this.sim.t - this.chargeFrom) / 0.42 + 0.08) : 0;
    this.heroView.update({
      x: h.x, y: h.y, vx: h.vx, vy: h.vy, dir: h.dir, g: h.g, t: this.sim.t, grounded: h.grounded, sliding: h.slide > 0, gliding: h.glideT > 0.05, dashing: h.dash > 0, pounding: h.pound,
      hook: hook ? { x: hook.x, y: hook.y } : null, wall: h.wallId >= 0, water: h.water >= 0, invuln: h.invuln > 0.05 && !this.state.finished, hurt: this.sim.t - this.lastHurtAt < 0.35,
      win: this.state.finished && this.sim.finished, shield: this.sim.shield, breath: h.breath, breathMax: BREATH + 2 * (this.opts.skills.breath ?? 0), echo: h.echoUntil > this.sim.t,
      charge: this.state.finished ? 0 : charge,
    });
    const esc = this.sim.escort;
    if (esc) {
      this.escDanger = this.state.finished ? 0 : escortDanger(this.world, this.sim); this.escWarn = this.escDanger >= (this.escWarn ? 0.15 : 0.3);
      this.escortView ??= createEscortView(this, this.biome); this.escortView.update(esc.x, esc.y, esc.alive, this.escDanger);
    }
  }
  private syncHud() {
    // süreli bölüm: hedef süreden geri sayım (yarışta yok: yarışın kendi şeridi var)
    const o = this.spec.objective; const timeLeft = o.id === 'timed' && !this.opts.race ? (o.target ?? this.spec.parTimeSec) - this.sim.t : null;
    // melodi hedefi: "Nota 3/8" baştan sona (sırayla toplananlar; YN-102)
    // sıra bozulunca "Sıra bozuldu · 2/8"; sıradaki nota geride ve dönülebiliyorsa yön oku + "3. nota geride" (YN-183)
    const behind = o.id === 'melody' && !this.sim.melodyBroken ? melodyBehind(this.world, this.sim) : 0;
    const melody = o.id === 'melody' && this.world.notesTotal > 0 ? { n: this.sim.notes, total: o.target ?? this.world.notesTotal, broken: !!this.sim.melodyBroken, behind } : null;
    this.hud.update({ notes: this.sim.coins, notesTotal: this.world.coinsTotal, cochleas: this.sim.cochleas, cochleasTotal: this.world.cochleasTotal, lives: this.sim.lives, pct: this.pct(), timeLeft,
      escort: this.sim.escort ? (!this.sim.escort.alive ? 'lost' : this.escWarn ? 'danger' : 'ok') : null, melody, shield: this.sim.shield });
  }
  /** yeniden çizilen görünüm patoloji durumunu korur (rozet, etkisiz) */
  private patState(id: number, v: EntityView) { if (this.patSighted.has(id)) v.patho('sighted'); if (this.sim.cured.has(id)) v.patho('cured'); }
  private syncViews(initial: boolean) {
    const cam = this.cameras.main; const L = cam.scrollX, Rr = cam.scrollX + this.vw; const s = this.sim; const t = s.t;
    if (initial || this.time.now - this.streamAt > 150) {
      this.streamAt = this.time.now;
      for (const id of near(this.world, L - 300, Rr + STREAM_AHEAD)) {
        const e = this.world.ents[id]!; if (this.views.has(id) || isTerrain(e) || this.gone(e)) continue;
        const v = drawEntity(this, worldEntity(e), this.biome); if (v) { this.views.set(id, v); this.patState(id, v); }
      }
      for (const e of this.world.ents) if ((e.cls === 'none') && !this.views.has(e.id) && e.x > L - 300 && e.x < Rr + STREAM_AHEAD) { const v = drawEntity(this, worldEntity(e), this.biome); if (v) { this.views.set(e.id, v); this.patState(e.id, v); } }
      for (const [id, v] of this.views) { const e = this.world.ents[id]!; if (e.sr < L - STREAM_KEEP || e.sl > Rr + STREAM_KEEP) { v.destroy(); this.views.delete(id); if (id === this.luckyId) this.luckyGlowImg?.setVisible(false); } }
      this.terrain.cull(L, Rr);
    }
    // toplanan / kırılan / ölen: render kendi patlamasını oynatıp yok olur
    for (const [id, v] of this.views) { const e = this.world.ents[id]!; if (this.gone(e)) { if (e.cls === 'pickup') v.collect(); else v.shatter(); this.views.delete(id); if (id === this.luckyId) this.luckyGlowImg?.setVisible(false); } }
    const V: EntityVisual = { x: 0, y: 0, visible: true, alpha: 1, warn: 0, on: false, phase: 0, t, color: s.hero.color, face: -1 };
    const bt = (t + s.beatOff) / this.world.beatDur; const beatPhase = bt - Math.floor(bt);
    const hx = s.hero.x;
    for (const [id, view] of this.views) {
      const e = this.world.ents[id]!;
      V.visible = true; V.alpha = 1; V.warn = 0; V.on = false; V.face = -1; V.x = e.x; V.y = e.y;
      if (RECT_TYPES.has(e.type)) { V.x = e.l; V.y = e.t; }
      switch (e.type) {
        case 'moving': case 'lift': solidAt(this.world, s, e, t); V.x = rectX(); V.y = rectY(); break;
        case 'beat': { const b = beatState(this.world, s, e, t); solidAt(this.world, s, e, t); V.x = rectX(); V.on = b.on; V.warn = b.warn; V.phase = beatPhase; break; }
        case 'crumble': { const trig = s.crumble.get(id); if (trig !== undefined) { const u = t - trig; const d = crumbleDelay(e); if (u < d) V.warn = u / d; else if (u < d + 3) V.visible = false; } break; }
        case 'echo': V.on = t < s.hero.echoUntil; break;
        case 'door': V.on = s.opened.has(e.key) !== (e.p.open === true); break;
        case 'switch': V.on = s.opened.has(e.key); break;
        case 'checkpoint': V.on = s.cpX >= e.x - 1; break;
        case 'freqgate': V.on = colorMatch(s.hero.color, Number(e.p.color ?? 0)); break;
        case 'fork': V.on = colorMatch(s.hero.color, Number(e.p.color ?? 0)); break;
        case 'trampoline': V.on = s.hero.tramp > 0 && s.hero.trampId === id; V.phase = beatPhase; break;
        case 'text': V.on = !!this.tutorial || !this.hintsOn; break; // on: tabela geri çekilir (öğretici an ya da ipuçları gizli)
        case 'hazard': {
          if (e.p.chase && !s.timers.has(id)) { V.visible = false; break; }
          if (hazardAt(this.world, s, e, t)) { V.x = rectX() - 8; V.y = rectY() - 8; } else if (Number(e.p.on ?? 0) > 0) { V.alpha = 0.3; }
          V.warn = hazardWarn(e, t);
          if (s.cured.has(id)) V.alpha = Math.min(V.alpha, 0.35);
          break;
        }
        case 'enemy': { const p = enemyAt(e, t); V.x = p.x; V.y = p.y; V.face = p.face; V.warn = p.warn; break; }
        case 'coin': case 'note': case 'collect':
          if (this.spec.modifiers.includes('cihaz-kapali')) { const d = Math.abs(e.x - hx); V.alpha = d < 90 ? 1 : d < 200 ? 0.35 : 0.04; }
          if (s.magnetUntil > t && Math.abs(e.x - hx) < 140) { V.x += (hx - e.x) * 0.25; V.y += (s.hero.y - 24 - e.y) * 0.25; }
          break;
        default: break;
      }
      view.update(V);
      if (id === this.luckyId && this.luckyGlowImg) this.luckyGlowImg.setPosition(V.x, V.y - 2).setVisible(true);
    }
    // atıcı mermileri
    const list: { x: number; y: number }[] = []; const tmp: { x: number; y: number }[] = [];
    for (const id of near(this.world, L - 200, Rr + 200)) { const e = this.world.ents[id]!; if (e.cls === 'enemy' && enemyKind(e) === 'atici') { projectiles(e, t, s.killed.get(id), tmp); list.push(...tmp); } }
    this.projLayer.update(list);
    if (this.bossView && s.boss) { const b = s.boss; this.bossView.update({ ...b, t, fists: b.fists, waves: liveWaves(b, t), warnWall: b.warnWall ? { side: b.warnWall.side, kind: b.warnWall.kind } : null, heroX: s.hero.x, focus: !!this.tutorial?.boss }, GROUND_Y); }
  }
  /** varlık artık görünmeyecek mi (toplandı, öldü, kırıldı) */
  private gone(e: WEnt): boolean {
    const s = this.sim;
    if (e.cls === 'pickup' && e.type !== 'fork') return s.collected.has(e.id);
    if (e.cls === 'enemy') return s.killed.has(e.id);
    if (e.type === 'barrier' || (e.type === 'hazard' && e.p.dash)) return s.broken.has(e.id);
    return false;
  }

  // ------------------------------------------------------------------ yardımcılar
  private pct() { return Math.max(0, Math.min(1, this.world.boss ? (this.sim.boss ? 1 - this.sim.boss.hp / this.sim.boss.maxHp : 0) : this.sim.hero.x / this.world.gateX)); }
  private mirrorBotInput(inp: SimInput) {
    this.input_.virtual = { primaryDown: inp.down, dir: inp.dash ? 1 : 0 };
    if (inp.swipeDown) this.input_.swipeDown();
    if (inp.dash) this.input_.swipeRight();
    if (inp.turn) this.input_.swipeLeft();
  }
  /** bot/kayıt: oyun hızı çarpanı (simülasyon, zamanlayıcı, tween ve parçacıklar birlikte). Yalnız harness ve Reels stüdyosu kullanır. */
  setTimeScale(ts: number) {
    this.opts = { ...this.opts, timeScale: ts }; this.time.timeScale = ts; this.tweens.timeScale = ts;
    for (const o of this.children.list) if (o instanceof Phaser.GameObjects.Particles.ParticleEmitter) o.timeScale = ts;
  }
  /**
   * kare hızı bekçisi: oyuncu oyununda, başladıktan 1,5 sn sonra 2 sn'lik pencerelerle ölçer. Bölüm saniyede en çok ~60 kare çizer
   * (kare-hizi.ts); ortalama 50'nin altındaysa telefon yetişemiyor demektir: efektler hemen azalır, pencere sonuçları keskinlik
   * öğrenmesine gider (gfx-ayar.ts: art arda takılırsa sonraki bölümler daha düşük keskinlikte açılır).
   */
  private watchPerf() {
    if (this.opts.bot || this.opts.renderScale || this.gfxKapandi) return;
    // Phaser düşük kare hızında deltayı kırpar (oyun saati yavaşlar): bekleme de ölçüm de duvar saatinden. 2.1.2: eskiden oyun saatinin
    // 1,5 sn'sini bekliyordu; saniyede 4-5 kare çizen telefonda bu 10 sn'yi aşıyordu
    const now = performance.now(); if (!this.perfBasla) this.perfBasla = now;
    if (now - this.perfBasla < 1500) return;
    const gap = now - this.perfLast; this.perfLast = now;
    // ilk kare ya da duraklatma/sekme değişimi sonrası (tek karede 1 sn+): pencereyi yeniden başlat. 2.1.2: eşik 250 ms'ydi; çok zayıf
    // telefonda (saniyede 4-5 kare) her kare 250 ms'yi aştığından pencere hiç dolmuyor, kalite hiç düşmüyordu
    if (!this.perfMs || gap > 1000) { this.perfMs = now; this.perfN = 0; return; }
    this.perfN++; const span = now - this.perfMs;
    if (span < 2000) return;
    const fps = (this.perfN * 1000) / span; this.perfMs = now; this.perfN = 0;
    if (fps < AKICI_DEGIL) this.setQuality('low');
    gfxOlay(this.gfx, { tur: 'pencere', fps });
  }
  /** keskinlik öğrenmesi: bölüm bitti ya da kapandı (bir kez) */
  private gfxBitti() {
    if (this.gfxKapandi) return; this.gfxKapandi = true;
    if (this.opts?.bot || this.opts?.renderScale) return;
    gfxOlay(this.gfx, { tur: 'bitti' });
  }
  /** görsel kaliteyi değiştir (oynanışa etkisi yok): arka plan ışık/sis/parçacıkları ve efekt yoğunluğu */
  setQuality(q: 'high' | 'low') {
    if (q === 'low') setFxQuality(0.45); else setFxQuality(1);
    if (q === this.quality) return; this.quality = q;
    this.backdrop?.setQuality(q);
  }
  private beatSync() {
    const c = beatClock(); if (!c || c.track !== (this.world.boss ? 'boss' : `biyom:${this.spec.biome}`)) return;
    // müzik vuruşu ile sim vuruşu arasındaki faz farkını yavaşça kapat (fark edilmez kayma)
    const bd = this.world.beatDur; const audioPh = ((c.now - c.startAt) / bd) % 1; const simPh = ((this.sim.t + this.sim.beatOff) / bd) % 1;
    let err = (audioPh - simPh) * bd; if (err > bd / 2) err -= bd; if (err < -bd / 2) err += bd;
    this.sim.beatOff += Math.max(-0.004, Math.min(0.004, err));
  }
  private nearMiss() {
    if (this.sim.t - this.lastHurtAt < 0.6) return;
    const h = this.sim.hero; const hl = h.x - HERO_HW, ht = h.y - HERO_H, hb = h.y;
    for (const id of near(this.world, h.x - 80, h.x + 10)) {
      const e = this.world.ents[id]!; if (this.nearMissed.has(id) || this.sim.cured.has(id)) continue;
      let r: number, top: number, bot: number;
      if (e.cls === 'hazard') { if (!hazardAt(this.world, this.sim, e, this.sim.t)) continue; const R = solidRect(); r = R.r; top = R.t; bot = R.b; }
      else if (e.cls === 'enemy' && !this.sim.killed.has(id)) { const p = enemyAt(e, this.sim.t); r = p.x + 15; top = p.y - 28; bot = p.y; }
      else continue;
      if (h.dir > 0 && r < hl && r > hl - 24) {
        this.nearMissed.add(id);
        const dy = Math.min(Math.abs(hb - top), Math.abs(bot - ht));
        if (dy < 26) { this.state.score += 25; floatText(this, h.x, h.y - 76, 'Kıl payı! +25', COLORS.coral); sfx.tick(); this.emit({ type: 'haptic', kind: 'light' }); this.firstTime('kilpayi'); this.chainHit(); }
      }
    }
  }
  /** bölüm-içi kısım bitince: o kısımda kaç nota toplandı (kaçırılanı dürüstçe gösterir; baskı yok, süre yok). "Bölüm" her yerde bütün
   *  seviye demek; üstteki bütün-bölüm sayacıyla karışmasın diye yazı "Bu kısımda" der. */
  private sectionSummary(sec: number) {
    for (let k = this.summaryDone; k < sec; k++) {
      let got = 0, tot = 0;
      for (const e of this.world.ents) { if (e.sec !== k || (e.type !== 'coin' && e.type !== 'collect')) continue; const v = e.type === 'collect' ? 5 : 1; tot += v; if (this.sim.collected.has(e.id)) got += v; }
      if (tot > 0 && k === sec - 1) this.time.delayedCall(700, () => this.hint(got >= tot ? `Bu kısımda ${got}/${tot} nota · hepsi!` : `Bu kısımda ${got}/${tot} nota`, 2200, undefined, 'bolum-nota'));
    }
    this.summaryDone = Math.max(this.summaryDone, sec);
  }
  /** gizli altın koklea ipucu: dikkatli oyuncu yaklaşınca hafif bir çan sesi ve koklea yönüne süzülen kıvılcımlar (ana yolun dışında kalır) */
  private cochleaCue() {
    const h = this.sim.hero; if (this.sim.t - this.cueAt < 1.6) return;
    for (const id of near(this.world, h.x - 40, h.x + 460)) {
      const e = this.world.ents[id]!; if (e.type !== 'secret' || this.sim.collected.has(id)) continue;
      const n = this.cues.get(id) ?? 0; if (n >= 3) continue;
      const dx = (e.x - h.x) * h.dir; if (dx < -20 || dx > 420) continue;
      this.cues.set(id, n + 1); this.cueAt = this.sim.t;
      if (n === 0) { sfx.toneAt(1568, 0.09); this.time.delayedCall(110, () => sfx.toneAt(2093, 0.12)); }
      this.fx.hintTrail(h.x, h.y - 30 * h.g, e.x, e.y);
      return;
    }
  }
  private firstTime(id: string) {
    if (!this.opts.firsts?.includes(id) || this.firstsDone.includes(id)) return;
    this.firstsDone.push(id); banner(this, FIRSTS[id] ?? 'İlk kez!', 0x6c4cf1, 1500); sfx.power();
  }
  /** seri: 4 sn içinde art arda tam zamanlı vuruş, ezme ya da kıl payı; yazı sayıyı söyler (ses kapalı oyuncunun ipucu, OT-sessiz-oyuncu-19) */
  private chainHit() {
    const now = this.sim.t; this.chain = now - this.chainAt < 4 ? this.chain + 1 : 1; this.chainAt = now;
    if (this.chain >= 2) { sfx.perfect(this.chain); this.praise(this.chain >= 4 ? `Seri x${this.chain}!` : this.chain === 3 ? "3'lü seri!" : "2'li seri!"); }
  }
  /** Şanslı Nota: yolun ortasındaki bir notanın üstüne yerleşir; o notayla birlikte toplanır */
  private armLucky() {
    const lo = this.world.gateX * 0.35, hi = this.world.gateX * 0.8;
    const cands = this.world.ents.filter((e) => e.type === 'coin' && e.x > lo && e.x < hi && e.y > GROUND_Y - 200);
    const c = cands[Math.floor(Math.random() * cands.length)]; if (!c) return;
    this.luckyId = c.id; this.luckyState = 'armed'; this.luckyGlowImg = luckyGlow(this, c.x, c.y).setVisible(false);
  }
  private tickLucky() { const c = this.world.ents[this.luckyId]; if (c && this.sim.hero.x > c.x + 400 && !this.sim.collected.has(c.id)) { this.luckyState = 'missed'; this.luckyGlowImg?.destroy(); } }
  private collectLucky(x: number, y: number) {
    this.luckyState = 'got'; this.luckyGlowImg?.destroy(); this.luckyGlowImg = undefined;
    this.fx.comboBurst(x, y, 18); sfx.levelUp(); flash(this, 0x8ef0b0, 0.25, 260); this.emit({ type: 'haptic', kind: 'success' });
    this.praise('Şanslı Nota!'); floatText(this, x, y - 30, 'Bonus sonuçta!', '#1b8f52');
  }

  // ------------------------------------------------------------------ sonuç
  private result(completed: boolean): RunResult {
    const s = this.sim; const cochleasTotal = this.world.cochleasTotal;
    const base = {
      levelId: this.spec.id, completed, coins: s.coins, timeSec: Math.round(s.t * 10) / 10, deaths: s.deaths, damageTaken: s.damageTaken,
      objectiveMet: this.objectiveMet(completed), secretFound: cochleasTotal > 0 && s.cochleas >= cochleasTotal,
      // melodi: sırayla toplanan nota sayısı (sonuç kartı "7 notanın 3'ü sırayla" diyebilsin);
      // guarded: kalkanın/Klinik korumasının karşıladığı vuruş (damageTaken'in içinde; sonuç kartı nedenini söylesin, karar 37); klinik: biri Klinik'ti;
      // falls: can götüren düşüş (sonuç kartının kalkan satırı: "Kalkan 1 çarpmayı karşıladı; 2 kez düştün", YN-229)
      extra: { cochleas: s.cochleas, cochleasTotal, ...(s.guarded > 0 ? { guarded: s.guarded, ...(this.revirStart && !s.revir ? { klinik: true } : {}) } : {}), ...(s.falls > 0 ? { falls: s.falls } : {}), ...(this.world.notesTotal > 0 ? { melody: s.notes, melodyTotal: this.spec.objective.target ?? this.world.notesTotal } : {}) } as Record<string, number | string | boolean>,
    };
    // Rahat deneme (karar 42): sonuç kartı, kayıt ve sunucu gönderimi bu bayrağa bakar
    return { ...base, ...scoreRun(this.spec, base), ...(this.spec.rahat ? { rahat: true } : {}) };
  }
  private objectiveMet(completed: boolean): boolean {
    if (!completed) return false; const o = this.spec.objective; const s = this.sim;
    switch (o.id) {
      case 'reach': return true; case 'collect-all': return s.coins >= (o.target ?? this.world.coinsTotal); case 'timed': return s.t <= (o.target ?? this.spec.parTimeSec);
      case 'escort': return !!s.escort?.alive; case 'boss': return !!s.boss?.defeated; case 'secret': return s.cochleas >= Math.max(1, this.world.cochleasTotal);
      case 'no-damage': return s.damageTaken === 0; case 'melody': return s.notes >= (o.target ?? this.world.notesTotal);
    }
  }
  private withJuice(r: RunResult): RunResult {
    const extra: Record<string, number | string | boolean> = { ...r.extra, maxCombo: this.maxCombo };
    if (this.luckyState === 'got') extra.luckyNote = true;
    if (this.firstsDone.length) extra.firsts = this.firstsDone.join(',');
    const used = Object.entries(this.sim.remUsed).filter(([, n]) => n > 0).map(([id, count]) => ({ id, count }));
    return { ...r, extra, ...(used.length ? { remediesUsed: used } : {}) };
  }
  finish() {
    if (this.state.finished || !this.state.started) return; this.state.finished = true; this.sim.finished = true;
    this.gfxBitti();
    this.endTutorial(false); this.hud.setCombo(0, 1); this.hud.toast('', 0); this.race?.finished(true);
    const r = this.withJuice(this.result(true));
    sfx.win(); music('zafer', 0.4); flash(this, 0x8ef0b0, 0.35, 400); this.syncHero(); this.emit({ type: 'haptic', kind: 'success' });
    endCard(this, { stars: r.stars, title: r.score.toLocaleString('tr-TR'), sub: r.stars === 3 ? 'Mükemmel!' : r.stars === 2 ? 'Harika!' : 'Kapıdan geçtin!' });
    this.sendResult('levelComplete', r);
  }
  fail(reason: string) {
    if (this.state.finished) return; this.state.finished = true; this.gfxBitti(); this.endTutorial(false); this.hud.setCombo(0, 1); this.hud.toast('', 0); this.race?.finished(false);
    this.syncHud(); const r = this.withJuice(this.result(false)); sfx.gameOver(); music(null, 1.2); this.emit({ type: 'haptic', kind: 'error' });
    const pct = this.pct();
    // boss bölümünde kapı yok: pct canavarın yitirdiği güç; sonuç ekranıyla aynı cümle (meta progress.ts nextGoal)
    const left = Math.max(1, 100 - Math.round(pct * 100)), done = Math.round(pct * 100);
    const sub = this.world.boss ? `${this.sim.boss?.name ?? this.spec.boss?.name ?? 'Canavar'} gücünün %${left}'${yuzdeIyelik(left)} kaldı`
      : pct >= 0.5 ? `Kapıya %${left} kaldı` : `Yolun %${done}'${yuzdeIyelik(done)} geride`;
    endCard(this, { title: reason === 'fall' ? 'Düştün…' : reason === 'yaris-bitti' ? 'Yarış bitti!' : 'Odi yoruldu…', sub });
    // canavar bölümünde kaybın fazı: kayıp ipucu o fazın saldırısına göre (meta lossView; sahip kararı 52, YN-249)
    this.sendResult('levelFailed', { ...r, extra: { ...r.extra, reason, pct: Math.round(pct * 1000) / 1000, ...(this.sim.boss ? { faz: this.sim.boss.phase } : {}) } });
  }
  private sendResult(type: 'levelComplete' | 'levelFailed', result: RunResult) {
    if (this.resultSent) return; this.resultSent = true;
    this.time.delayedCall(this.opts.bot ? 100 : 900, () => this.emit({ type, result }));
  }

  /** harness: duraklat düğmesinin sayfa (CSS px) konumu — mobil dokunuş testleri buraya dokunur */
  /** göstergedeki ses düğmesinin hâli (kabuk bildirir); gösterge henüz kurulmadıysa kurulunca uygulanır */
  private soundOn: boolean | null = null;
  setSoundOn(on: boolean) { this.soundOn = on; if (this.opts?.onSoundToggle && this.hud) this.hud.setSound(on); }
  pauseButtonPage(): { x: number; y: number } { const b = this.scale.canvasBounds; const c = this.hud.pauseCenter(); const k = b.width / this.vw; return { x: b.x + c.x * k, y: b.y + c.y * k }; }
  /** cihaz güvenli alan üst boşluğu → tasarım pikseli (tuval sığdırılıp ortalandığından tuvalin üstündeki boşluk düşülür) */
  private safeTopDesign(): number {
    const st = this.opts.safeTopNow?.() ?? this.opts.safeTop ?? 0; if (!(st > 0)) return 0;
    const b = this.scale.canvasBounds; if (!b || !(b.width > 0)) return 0;
    return Math.max(0, Math.round((st - b.y) * (this.vw / b.width)));
  }
  /** görünüm boyutu ve gösterge inişi (açılışta ve boyut değişiminde) */
  private measureView() {
    const cam = this.cameras.main; this.vw = cam.width / cam.zoom; this.vh = cam.height / cam.zoom;
    this.hudTop = this.safeTopDesign(); this.registry.set('hudTop', this.hudTop);
  }
  /** uzun görünümün üst payı: göstergenin güvenli alan inişi kadar (oyun alanı göstergenin altında eski yerinde); kalanı altta */
  private camUp(): number { return Math.min(Math.max(0, this.vh - GAME_H), this.hudTop); }
  /** boot.ts: ebeveyn boyutu değişti, oyun boyutu yeniden ayarlandı → gösterge, arka plan, efekt, kamera yeni görünüme (duraklatılmışken de) */
  /** canavar can çubuğunun alt kenarı (render/boss.ts: merkez top + 124, panel 40 px; Büyük yazıda 58) — kalkan sayacı altına iner */
  private bossBarBottom(): number | null { return this.sim.boss ? this.hudTop + 124 + (this.opts.bigText ? 36 : 27) : null; }
  onViewResize() {
    if (!this.hud || !this.sim) return;
    const ow = this.vw, oh = this.vh, oTop = this.hudTop, oUp = this.camUp();
    this.measureView();
    if (this.vw === ow && this.vh === oh && this.hudTop === oTop) return;
    this.hud.resize(this.vw, this.vh, this.hudTop); this.fx.resize(this.vw, this.vh); this.backdrop?.resize(this.vw, this.vh);
    this.bossView?.layout?.(this.vw, this.hudTop); this.hud.belowBossBar(this.bossBarBottom()); this.race?.relayout(this.hudTop);
    // kamera hedefindeki görünüm payı kadar kaydır (yumuşak izleme durumu korunur), sınırla, çiz
    if (this.sim.hero.dir > 0) this.camX -= this.vw - ow;
    this.camY -= this.camUp() - oUp;
    this.syncCamera(0); this.backdrop?.update(this.cameras.main); this.syncViews(true);
    if (this.fog) { const cam = this.cameras.main; this.fog.setPosition(this.hero.x - cam.scrollX, this.hero.y - 30 - cam.scrollY); }
  }
  private emit(e: GameEvent) { try { void this.opts.onEvent(e); } catch { /* kabuk hatası oyunu durdurmasın */ } }
  /** övgü sözleri ve altın koklea yazısı üst üste binmesin: sırayla (en az 0,8 sn arayla) */
  private praise(text: string) {
    // hasar aldıktan hemen sonra övgü yok; sıraya alınmış övgü, arada hasar olduysa gösterilmez
    if (this.recentlyHurt()) return;
    const gen = this.praiseGen;
    this.afterPraise(() => { if (gen === this.praiseGen && !this.recentlyHurt()) this.hud.praise(text); });
  }
  private recentlyHurt(): boolean { return this.sim.t - this.lastHurtAt < PRAISE_HURT_QUIET; }
  /** oyuncu vuruldu/düştü: ekrandaki ve sıradaki övgüler hemen kalkar (eski "Güzel!" hasar anında ekranda kalmasın) */
  private clearPraise() { this.praiseGen++; this.hud.clearPraise(); this.fx.clearPraise(); }
  private afterPraise(f: () => void) {
    const now = this.time.now; const at = Math.max(now, this.praiseFree); this.praiseFree = at + 800;
    if (at <= now) f(); else this.time.delayedCall(at - now, f);
  }
  /** ekranda kısa ipucu; `kind` verilirse göstergenin el işaretiyle (dokun / basılı / aşağı / ileri) */
  /** ipucu yazısı; id verilirse kabuğa 'hint' olayı gider (seslendirme için; kimlikler bridge.ts → HINT_IDS) */
  /** now: şerit eski yazıyı geçişsiz bırakır, yenisi o karede tam görünür (canavar fazı: çubukla aynı karede) */
  hint(text: string, ms = 2500, kind?: HintKind, id?: string, now = false) {
    if (!kind) this.stunHint = false;
    if (id) this.emit({ type: 'hint', id, text });
    if (!this.hintsOn) return;
    if (kind) { this.hud.showHint(kind, text); this.hintTimer?.remove(); this.hintTimer = this.time.delayedCall(ms, () => this.hud.hideHint()); return; }
    this.hud.toast(text, ms, now);
  }
  /**
   * İpuçlarını aç/kapat (araçlar: tools/reels clip.html ve studio.html temiz çekimde kapatır; kabuk `?ipucu=0` ile LevelOptions.hints).
   * Kapalıyken ipucu yazısı, el işaretli öğretici ve dünya tabelaları çizilmez; 'hint' olayları ve öğretici anın ağır çekimi sürer.
   */
  setHints(on: boolean) {
    this.hintsOn = on; if (on) return;
    this.hintTimer?.remove(); this.hud.hideHint(); this.hud.toast('', 0); this.tutorial?.hide();
  }
  /**
   * Boss alt şeridi (YN-102, YN-184): giriş yazısı INTRO_S oyun saniyesi, sonra Faz 1 talimatı; faz 2/3 başlayınca o fazın talimatı.
   * Oyun saniyesiyle ve canavarın fazından karar verilir (bot/yük altında sahne zamanlayıcısı simülasyonun gerisinde kalsa da hikâye
   * cümlesi Faz 1 boyunca ekranda kalmaz); faz yazısı geçişsiz gelir: eski fazın yazısı can çubuğu yeni fazı gösterirken sönmeye devam etmez.
   */
  private bossStripTick() {
    const b = this.sim.boss!; const want = bossStrip(b, this.sim.t, !!this.spec.intro);
    if (want && want.id !== this.bossStripId) { this.bossStripId = want.id; this.hint(want.text, Math.max(1500, (want.untilS - this.sim.t) * 1000), undefined, want.id, true); }
    // "Kalbi açıkta!" yazısı kalp görünürken durur: sersemlik bitince ya da vuruş fazı değiştirince (kalp kalkar) aynı karede kalkar
    if (this.stunHint && !(b.mode === 'stun' && b.core)) { this.stunHint = false; this.hud.toast('', 0, true); }
  }
  /** Yüksek görünürlük: görünen zemin üst/yan kenarları (asılı sütun ve tavanın bütün dış kenarı: render/kontur.ts), engeller ve düşmanlar açık konturla (koyu alt çizgiyle; her zeminde seçilir) */
  private drawHiVis() {
    const g = this.hiVis; if (!g) return;
    g.clear(); const cam = this.cameras.main; const L = cam.scrollX - 40, Rr = cam.scrollX + this.vw + 40; const t = this.sim.t;
    const ids = [...new Set(near(this.world, L, Rr))];
    // zemin: yan kenar yalnız gerçek kenarda (boşluk, basamak); duvar sütunu ve tavan asılıdır: bütün dış kenarı ve boştaki alt ucu (YN-268)
    const terr = new Map(ids.map((id) => this.world.ents[id]!).filter((e) => (e.type === 'platform' || e.type === 'wall') && !e.p.boss)
      .map((e) => [e, { l: e.l, t: e.t, r: e.r, b: e.b, asili: e.type === 'wall' || !!e.p.tavan }] as const));
    const kr = [...terr.values()];
    const lines = (ls: KonturCizgi[], c: number, wdt: number) => {
      for (const [lw, col, a] of [[wdt + 3, 0x0a0620, 0.75], [wdt, c, 1]] as const) {
        g.lineStyle(lw, col, a);
        for (const { pts, kapali } of ls) { g.beginPath(); g.moveTo(pts[0]!, pts[1]!); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i]!, pts[i + 1]!); if (kapali) g.closePath(); g.strokePath(); }
      }
    };
    const box = (l: number, tp: number, r: number, b: number, c: number, wdt: number) => lines([{ pts: [l, tp, r, tp, r, b, l, b], kapali: true }], c, wdt);
    for (const id of ids) {
      const e = this.world.ents[id]!; if (e.sr < L || e.sl > Rr || this.gone(e) || this.sim.cured.has(id)) continue;
      if (e.type === 'platform' || e.type === 'wall') { const k = terr.get(e); if (k) lines(zeminKonturu(k, kr), 0xfff6e5, 2.5); }
      else if (e.type === 'moving' || e.type === 'lift' || e.type === 'crumble' || e.type === 'beat' || e.type === 'echo' || e.type === 'door' || e.type === 'barrier' || e.type === 'freqgate') {
        solidAt(this.world, this.sim, e, t); const r = lastRect(); box(r.l, r.t, r.r, r.b, 0xfff6e5, 2.5);
      } else if (e.cls === 'hazard' && e.type !== 'gear') {
        if (e.type === 'hazard' && !hazardAt(this.world, this.sim, e, t)) continue;
        const r = e.type === 'hazard' ? lastRect() : e; box(r.l, r.t, r.r, r.b, 0xffd6e2, 3);
      } else if (e.type === 'gravzone') box(e.l + 3, e.t + 3, e.r - 3, e.b - 3, 0xfff6e5, 4); // yerçekimi bölgesi: kalın çerçeve (OT-buyuk-yazi-36)
      else if (e.cls === 'enemy') { const p = enemyAt(e, t); g.lineStyle(6, 0x0a0620, 0.75); g.strokeCircle(p.x, p.y - 16, 22); g.lineStyle(3, 0xffd6e2, 1); g.strokeCircle(p.x, p.y - 16, 22); }
    }
  }
  private buildFog(strength: number) {
    const r0 = this.opts.skills.echoSight ? 160 : 110, r1 = this.opts.skills.echoSight ? 340 : 260;
    const key = `fog-${strength}-${r0}`; const W = GAME_W * 3, H = GAME_H * 3;
    if (!this.textures.exists(key)) {
      const c = this.textures.createCanvas(key, W, H)!; const g = c.context; const grad = g.createRadialGradient(W / 2, H / 2, r0, W / 2, H / 2, r1);
      grad.addColorStop(0, 'rgba(10,12,30,0)'); grad.addColorStop(1, `rgba(10,12,30,${strength})`); g.fillStyle = grad; g.fillRect(0, 0, W, H); c.refresh();
    }
    this.fog = this.add.image(0, 0, key).setScrollFactor(0).setDepth(80);
  }
}

// ------------------------------------------------------------------ küçük yardımcılar
/** bölümün biyom içindeki sırası (görsel kimlik varyantı); boss arenası biyomun kendi paleti */
function levelVariant(spec: LevelSpec): number | undefined {
  if (spec.mechanic === 'boss') return undefined;
  const j = journeyById(spec.journey); if (!j) return undefined;
  const same = j.levels.filter((l) => l.biome === spec.biome && l.mechanic !== 'boss').map((l) => l.number);
  const i = same.indexOf(spec.number); return i < 0 ? undefined : i;
}
/** durağan zemin (makeTerrain toptan çizer) */
function isTerrain(e: WEnt): boolean { return (e.type === 'platform' && !e.p.boss) || e.type === 'wall'; }
/** WEnt → dünya koordinatlı Entity (görsel seam'e verilen) */
function worldEntity(e: WEnt): Entity { return { type: e.type, x: e.x, y: e.y, w: e.w, h: e.h, props: e.type === 'note' ? { ...e.p, ord: e.ord } : e.p }; }
// solidAt/hazardAt son sonucu paylaşılan dikdörtgene yazar; okumak için:
const rectX = () => lastRect().l; const rectY = () => lastRect().t;
const solidRect = () => lastRect();
