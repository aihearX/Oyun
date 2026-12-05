import { useEffect, useState } from 'react';
import { BINA_KUR, BUILDINGS, bedelYeterMi, buildCost, buildCost2, crystalsToFinish, gucArtisi, type BuildingDef, type BuildingState, type CampState, type QueuedBuild, type Wallet } from '@odi/shared';
import { depotStored } from '@odi/game-core/lite';
import { depotCapHours } from '@odi/content';
import { CampLevelChip, CampLevelPanel } from './KampSeviye';
import { UstaKart } from './Usta';
import { Bar, prefersReducedMotion } from '../ui/bits';
import { FloatBurst, Sheet, fmtDur, fmtNum, fmtSaat } from '../ui/social';
import { GucChip, MalzemeChips } from './Guc';
import { GucPaneli } from './Arastirma';
import { BEKLEYEN_INSAAT, BONUS_KURAL, DEPOT_RATE, ITEMS, KRISTAL_KURAL, askedHelp, bonusArtisi, buildKey, canQueue, effect, insaatIstegi, kurulumYazisi, queueSupported, shortOf, surenler, sureTam, useBekleyenInsaat, ustaOf, type CampActions, type CampBonuses } from './model';
import { useKg } from './gorev/state';
import { BinaIcon, KgIcon } from './gorev/art';
import { hikayeBinasi } from './hikaye-bina';
import { TedaviPanel } from './TedaviPanel';
import { DedeCard } from './dede';
import { SiraIpucu } from './SiraIpucu';
import { Art, rich } from '../ui/art';
import { GorevChips, GorevHost, KgOyunGiris, KlinikVakaSatiri } from './gorev/Kanca';
import { useKampIstek } from './istek';

/** Liste görünümü (erişilebilirlik): binalar, canlı geri sayım, takımdan yardım, hızlandırıcılar, kristalle bitirme, depo. */
export function CampList({ camp, wallet, team, fast, sNow, actions, bonuses }: {
  camp: CampState; wallet: Wallet; team: boolean; fast: number; sNow: number; actions: CampActions;
  bonuses: CampBonuses | null;
}) {
  const [confirm, setConfirm] = useState<BuildingDef | null>(null);
  const [burst, setBurst] = useState<string | null>(null);
  const lig = camp.usta?.indirimPct ?? 0;
  const dur = (sec: number) => Math.max(1, Math.round(sec * (1 - (fast + lig) / 100)));
  const active = camp.buildings.find((b) => b.upgradingTo && b.endsAt);
  // 2.0: iki usta olabilir; boş usta varken yükseltme sıraya değil doğrudan başlar
  const suren = surenler(camp); const bosUsta = suren.length < ustaOf(camp);
  const [gucPanel, setGucPanel] = useState(false);
  const lv = (id: string) => camp.buildings.find((b) => b.id === id)?.level ?? 0;
  const merkez = lv('merkez'); const depot = lv('depo');
  const { stored, max: depotMax } = depotStored(depot, camp.depotStoredAt, sNow, depotCapHours(lv('denge')));
  const [levelPanel, setLevelPanel] = useState(false);
  const [bonusKural, setBonusKural] = useState(false);
  // bağlantı yokken basılan yükseltme bağlanınca bir kez gider; o arada kart bekliyor der, düğmeler kilitli (model.ts insaatIstegi)
  const bekleyen = useBekleyenInsaat((st) => st.id);
  const upgrade = async (d: BuildingDef) => { setConfirm(null); await insaatIstegi(d.id, () => (!bosUsta && queueSupported(camp) ? actions.queue(d.id) : actions.upgrade(d.id))); };
  const qOn = !bosUsta && queueSupported(camp);
  const story = hikayeBinasi(useKg((st) => st.kg)); // hikâyenin istediği bina (MK-016)
  const collect = async () => { const n = await actions.collect(); if (n) setBurst(`+${fmtNum(n)} 🪙`); };
  // Görevler › Git (camp/istek.ts kampGoster): binanın kartına (depo için Topla'lı depo kartına) kaydırılır, kart bir süre parlar
  const goster = useKampIstek((st) => st.goster);
  useEffect(() => {
    if (!goster) return;
    useKampIstek.setState({ goster: null });
    const el = document.querySelector<HTMLElement>(goster === 'depo' ? '.card.depot' : `.card.building[data-bina="${goster}"]`); if (!el) return;
    el.scrollIntoView?.({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' }); el.classList.add('kamp-hedef');
    const bitir = () => { el.classList.remove('kamp-hedef'); clearTimeout(h); document.removeEventListener('pointerdown', bitir, true); };
    const h = setTimeout(bitir, 4000); document.addEventListener('pointerdown', bitir, true);
  }, [goster]);

  return (
    <div className="stack">
      <DedeCard className="dede-list" />
      <div className="kg-list-chips"><GorevChips /></div>
      <GorevHost />
      {camp.xp && <div className="card ks-card"><CampLevelChip xp={camp.xp} onOpen={() => setLevelPanel(true)} /></div>}
      {camp.guc != null && <div className="camp-hud liste-hud" aria-label="Güç ve malzemeler"><GucChip guc={camp.guc} onOpen={() => setGucPanel(true)} /><MalzemeChips wallet={wallet} camp={camp} /></div>}
      {gucPanel && <GucPaneli camp={camp} wallet={wallet} onClose={() => setGucPanel(false)} />}
      {levelPanel && <CampLevelPanel camp={camp} onClose={() => setLevelPanel(false)} />}
      {camp.usta && <UstaKart usta={camp.usta} />}
      {suren.map((b) => <Construction key={b.id} b={b} sNow={sNow} wallet={wallet} team={team} actions={actions} queued={camp.queued ?? null} />)}
      {qOn && <SiraIpucu on={BUILDINGS.some((d) => canQueue(camp, wallet, d.id).ok)} className="dede-list" />}
      {bosUsta && (() => { const can = BUILDINGS.some((d) => { const b = camp.buildings.find((x) => x.id === d.id)!; const to = b.level + 1; return to <= d.maxLevel && (d.id === 'merkez' || to <= merkez) && bedelYeterMi(wallet, d.id, to); }); return (
        <div className="card idle-card"><span aria-hidden><Art e="👷" size="1.15em" className="art-inline" /></span><div className="grow min0"><b>{ustaOf(camp) > 1 ? `${ustaOf(camp) - suren.length} usta boşta` : 'İnşaatçı boşta'}</b><div className="muted">{can ? `Bir bina seç ve yükselt. Aynı anda ${ustaOf(camp)} inşaat yapılır.` : 'Yükseltme için jeton ve malzeme biriktir: bölüm oyna, depoyu topla, görevleri bitir.'}</div></div></div>); })()}

      {depot > 0 && (
        <div className="card depot">
          <div className="row between"><b><Art e="📦" size="1.15em" className="art-inline" /> Kulak Deposu</b><span className="qn">{fmtNum(stored)}/{fmtNum(depotMax)}</span></div>
          <div className="row qbar"><Bar value={depotMax ? stored / depotMax : 0} tone={stored >= depotMax ? 'coral' : 'amber'} label="Depo doluluğu" /><button className="btn small" disabled={stored < 1} onClick={() => void collect()}>Topla</button></div>
          <div className="muted small-note">{stored >= depotMax ? 'Depo dolu! Topla ki üretim sürsün.' : `Saatte ${depot * DEPOT_RATE} jeton · ${fmtDur(((depotMax - stored) / (depot * DEPOT_RATE)) * 3600)} sonra dolar`}</div>
          {burst && <FloatBurst text={burst} onDone={() => setBurst(null)} />}
        </div>
      )}

      {bonuses && Object.values(bonuses).some((v) => v > 0) && (
        <div className="card bonus-card" aria-label="Kamp ve takım etkileri">
          {/* sade başlık; sıfır olanın nasıl artacağı tek satır; kaynak kuralı (karar 29) dokununca (YN-153) */}
          <span className="bonus-baslik">Binalarının ve takımının sana verdiği ek ödüller</span>
          <div className="bonus-row">
            <span><b>+%{bonuses.coinPct}</b><Art e="🪙" size="1.15em" className="art-inline" /> jeton</span><span><b>%{bonuses.shieldChancePct}</b><Art e="🛡️" size="1.15em" className="art-inline" /> kalkan</span><span><b>%{bonuses.firstHitIgnorePct}</b><KgIcon name="klinik" size="1.15em" className="art-inline" /> klinik</span><span><b>+%{bonuses.warPct}</b><Art e="⚔️" size="1.15em" className="art-inline" /> savaş</span><span><b>+%{bonuses.raidPct}</b><Art e="👹" size="1.15em" className="art-inline" /> baskın</span>
          </div>
          {(() => { const t = bonusArtisi(bonuses, team); return t && <span className="muted small-note" data-testid="etki-artisi">{t}</span>; })()}
          <button type="button" className="linkish bonus-kural-btn" aria-expanded={bonusKural} onClick={() => setBonusKural((v) => !v)}>{bonusKural ? 'Daha az' : 'Nereden geliyor?'}</button>
          {bonusKural && <span className="muted small-note" data-testid="etki-kurali">{BONUS_KURAL}</span>}
        </div>)}

      {BUILDINGS.map((d) => { const b = camp.buildings.find((x) => x.id === d.id)!; const to = b.level + 1; const cost = buildCost(d.id, to); const max = b.level >= d.maxLevel;
        const blocked = d.id !== 'merkez' && to > merkez; const busy = !!b.upgradingTo || surenler(camp).length >= ustaOf(camp) || !!bekleyen; const poor = !bedelYeterMi(wallet, d.id, to); const locked = !!d.campLevel && (camp.xp?.level ?? 1) < d.campLevel;
        const inQueue = camp.queued?.id === d.id; const qv = qOn && !b.upgradingTo ? canQueue(camp, wallet, d.id) : null;
        return (
          <div className={`card building${b.upgradingTo ? ' building-now' : ''}${inQueue ? ' building-queued' : ''}`} key={d.id} data-bina={d.id}>
            <div className="row">
              <span className="b-i" aria-hidden><BinaIcon id={d.id} size={32} /></span>
              <div className="grow min0"><div className="row between"><b>{d.name}</b><span className="lvl-pill">{kurulumYazisi(b) ?? `Sv ${b.level}`}</span></div><div className="muted">{effect(d.id, b.level)}</div><div className="b-desc">{d.desc}</div></div>
            </div>
            {!max && <div className="row b-up">
              <span className="muted grow">Sv {to}: {effect(d.id, to)} · <b>+{fmtNum(gucArtisi(d.id, to))} Güç</b><br /><Art e="🪙" size="1.15em" className="art-inline" /> {fmtNum(cost.jeton)}{buildCost2(d.id, to).sesTasi > 0 && <> · <Art name="sestasi" size="1.15em" className="art-inline" /> {fmtNum(buildCost2(d.id, to).sesTasi)}</>}{buildCost2(d.id, to).isikOzu > 0 && <> · <Art name="isikozu" size="1.15em" className="art-inline" /> {fmtNum(buildCost2(d.id, to).isikOzu)}</>} · <Art name="timer" size="1.15em" className="art-inline" /> {sureTam(dur(cost.seconds))}</span>
              {inQueue ? <button className="btn small ghost" onClick={() => void actions.unqueue()} aria-label={`${d.name} sırada; sıradan çıkar, ${fmtNum(camp.queued!.jeton)} jeton geri`}>Sıradan çıkar</button>
                : qv ? <button className="btn small" disabled={!qv.ok || !!bekleyen} onClick={() => setConfirm(d)}>{bekleyen === d.id ? 'Bekliyor' : qv.ok ? 'Sıraya al' : qv.short}</button>
                : <button className="btn small" disabled={busy || blocked || poor || locked} onClick={() => setConfirm(d)}>{bekleyen === d.id ? 'Bekliyor' : b.upgradingTo ? 'Yapılıyor' : locked ? `Kamp Sv ${d.campLevel}` : blocked ? `Merkez ${to}` : b.level === 0 ? 'Kur' : 'Yükselt'}</button>}
            </div>}
            {bekleyen === d.id && <div className="muted small-note" role="status" data-testid="bekleyen-insaat"><Art name="signal" size={16} className="art-inline" /> {BEKLEYEN_INSAAT}: Sv {to}</div>}
            {story && story.id === d.id && b.level < story.need && <div className="muted small-note" data-testid="hikaye-ipucu"><KgIcon name="bolum" size={16} className="art-inline" /> Kampın Hikâyesi bu binayı Sv {story.need} istiyor</div>}
            {d.id === 'revir' ? <KlinikVakaSatiri level={b.level} /> : <KgOyunGiris id={d.id} />}
            {inQueue && <div className="muted small-note"><Art name="hourglass" size={16} className="art-inline" /> Sırada: Sv {camp.queued!.toLevel} · {active ? `${shortOf(active.id)} bitince başlar` : 'birazdan başlar'} · bedel ödendi</div>}
            {max && <div className="muted">En yüksek seviye.</div>}
            {d.id === 'tedavi' && b.level > 0 && <TedaviPanel camp={camp} sNow={sNow} actions={actions} compact />}
          </div>); })}

      {confirm && (() => { const b = camp.buildings.find((x) => x.id === confirm.id)!; const c = buildCost(confirm.id, b.level + 1); const kur = b.level === 0; return (
        // ilk kurulum "… kur" / "Kur" der; Sv 2+ "Yükselt" (bina panelindeki düğmeyle aynı; OT-takim-kaptani-37)
        <Sheet title={kur ? `${BINA_KUR[confirm.id]} kur` : `${confirm.name} → Sv ${b.level + 1}`} onClose={() => setConfirm(null)}>
          <div className="muted">{effect(confirm.id, b.level + 1)}</div>
          <div className="chips"><span className="chip"><Art e="🪙" size="1.15em" className="art-inline" /> {fmtNum(c.jeton)}</span><span className="chip"><Art e="⏱" size="1.15em" className="art-inline" /> {sureTam(dur(c.seconds))}</span>{fast > 0 && <span className="chip"><Art e="🏗️" size="1.15em" className="art-inline" /> takım −%{fast}</span>}{lig > 0 && <span className="chip"><Art e="🏅" size="1.15em" className="art-inline" /> lig −%{lig}</span>}</div>
          {qOn && <div className="muted small-note">{shortOf(active!.id)} bitince kendiliğinden başlar. Bedel şimdi ödenir; sıradan çıkarırsan tamamı geri gelir.</div>}
          <button className="btn" data-testid="insaat-onay" onClick={() => void upgrade(confirm)}>{qOn ? 'Sıraya al' : kur ? 'Kur' : 'Yükselt'}</button>
          <button className="btn ghost" onClick={() => setConfirm(null)}>Vazgeç</button>
        </Sheet>); })()}
    </div>
  );
}

export function Construction({ b, sNow, wallet, team, actions, queued }: { b: BuildingState; sNow: number; wallet: Wallet; team: boolean; actions: CampActions; queued?: QueuedBuild | null }) {
  const d = BUILDINGS.find((x) => x.id === b.id)!;
  const left = Math.max(0, (b.endsAt ?? 0) - sNow); const total = Math.max(1, (b.endsAt ?? 0) - (b.startedAt ?? 0));
  const crystals = crystalsToFinish(Math.ceil(left / 1000));
  const key = buildKey(b);
  const [isAsked, setAsked] = useState(askedHelp.has(key));
  const ask = async () => { if (await actions.ask(b.id)) setAsked(true); };
  return (
    <div className="card construction">
      <div className="row"><span className="b-i big" aria-hidden><BinaIcon id={d.id} size={40} /></span><div className="grow min0"><b>{d.name} → Sv {b.upgradingTo}</b><div className="countdown big-count" aria-live="off">{fmtSaat(left)}</div></div></div>
      <Bar value={1 - left / total} tone="accent" label="İnşaat ilerlemesi" />
      {team ? <button className="btn ghost" disabled={isAsked} onClick={() => void ask()}>{rich(isAsked ? `🙋 Yardım istendi · ${b.helpsReceived} yardım` : `🙋 Takımdan yardım iste${b.helpsReceived ? ` · ${b.helpsReceived} yardım` : ''}`)}</button>
        : <div className="muted small-note">Bir takıma katılırsan arkadaşların inşaatını tek dokunuşla hızlandırabilir.</div>}
      <div className="speed-row">
        {ITEMS.map((it) => <button key={it.k} className="btn ghost small" disabled={wallet.hizlandirici[it.k] < 1} onClick={() => void actions.speed(b.id, it.k)}><Art e="⏩" size="1.15em" className="art-inline" /> {it.label}<i className="cnt">×{wallet.hizlandirici[it.k]}</i></button>)}
      </div>
      <button className="btn ghost small finish" disabled={wallet.kristal < crystals} onClick={() => void actions.speed(b.id, 'kristal')}><Art e="💎" size="1.15em" className="art-inline" /> {crystals} kristalle hemen bitir</button>
      <div className="muted small-note">{KRISTAL_KURAL} (sende <Art name="crystal" size="1.15em" className="art-inline" /> {fmtNum(wallet.kristal)}).</div>
      {queued && <div className="row q-line" data-testid="sirada-sonraki"><Art name="hourglass" size={18} className="art-inline" /><span className="grow min0">Sırada: <b>{shortOf(queued.id)} Sv {queued.toLevel}</b> · bu bitince başlar</span><button className="btn ghost small" onClick={() => void actions.unqueue()}>Sıradan çıkar</button></div>}
    </div>
  );
}
