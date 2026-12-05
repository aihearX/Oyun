/**
 * 2.0 Güç paneli (docs/surum-2/plan.md §1, aşama C): güç dökümü (binalar, araştırma, yoldaşlar), Araştırma ağacı ve Yoldaşlar.
 * Kurallar @odi/shared arastirma.ts'te; panel sunucunun `arastirma.durum` yanıtını gösterir, hesap yapmaz (yalnız gösterim için bedel).
 */
import { useEffect, useState } from 'react';
import { useNet } from '@odi/net/store';
import {
  ARASTIRMALAR, ARASTIRMA_DALLARI, GUNLUK_PARCA, YOLDASLAR, YOLDAS_MAX_YILDIZ, arastirmaAcik, arastirmaBedeli, arastirmaById, crystalsToFinish,
  yildizBedeli, yoldasAcilisBolumu, yoldasGucu, gununYoldasi, type ArastirmaDal, type ArastirmaDurum, type CampState, type Wallet,
} from '@odi/shared';
import { audio } from '@odi/audio';
import { act, getNet } from '../net';
import { Sheet, SubTabs, fmtNum, fmtSaat, useNow } from '../ui/social';
import { Art } from '../ui/art';
import { clearedCount } from '../ftue/features';
import { useStore } from '../store';
import { ITEMS, sureTam } from './model';

type Sekme = 'guc' | 'arastirma' | 'yoldas';
const pc = (x: number) => x.toLocaleString('tr-TR', { maximumFractionDigits: 1 });

export function GucPaneli({ camp, wallet, onClose, ilk = 'guc' }: { camp: CampState; wallet: Wallet; onClose: () => void; ilk?: Sekme }) {
  const [sekme, setSekme] = useState<Sekme>(ilk);
  const [d, setD] = useState<ArastirmaDurum | null>(null);
  const [mesgul, setMesgul] = useState(false);
  useEffect(() => { void getNet()?.call('arastirma.durum', {}).then(setD).catch(() => undefined); }, []);
  const uygula = async (f: () => Promise<(ArastirmaDurum & { wallet?: Wallet }) | null>) => {
    if (mesgul) return; setMesgul(true);
    try { const r = await f(); if (r) { setD(r); if (r.wallet) useNet.setState({ wallet: r.wallet }); audio.play('coinBurst', { semitones: 5 }); void getNet()?.call('camp.state', {}).then((x) => useNet.setState({ camp: x.camp })).catch(() => undefined); } }
    finally { setMesgul(false); }
  };
  const dok = camp.gucDokumu;
  return (
    <Sheet title="Güç" onClose={onClose}>
      <div className="guc-ozet" data-testid="guc-ozet">
        <div className="guc-toplam"><Art name="bolt" size={28} /> <b>{fmtNum(camp.guc ?? 0)}</b></div>
        {dok && <div className="guc-dokum muted">Binalar {fmtNum(dok.bina)} · Araştırma {fmtNum(dok.arastirma)} · Yoldaşlar {fmtNum(dok.yoldas)}</div>}
      </div>
      <SubTabs name="Güç" active={sekme} onChange={(t) => { audio.play('tap'); setSekme(t); }}
        tabs={[{ id: 'guc', label: 'Nasıl büyür?' }, { id: 'arastirma', label: 'Araştırma', art: 'flask' }, { id: 'yoldas', label: 'Yoldaşlar', art: 'sound' }]} />
      {sekme === 'guc' && <GucNasil />}
      {sekme === 'arastirma' && (d ? <ArastirmaAgaci d={d} camp={camp} wallet={wallet} mesgul={mesgul} uygula={uygula} /> : <div className="muted">Yükleniyor…</div>)}
      {sekme === 'yoldas' && (d ? <YoldasListesi d={d} mesgul={mesgul} uygula={uygula} /> : <div className="muted">Yükleniyor…</div>)}
    </Sheet>
  );
}

function GucNasil() {
  return (
    <div className="card guc-nasil">
      <p>Güç kampının toplam gelişimidir. Üç yoldan büyür:</p>
      <ul>
        <li><b>Binalar:</b> her yükseltme güç verir; üst seviyeler daha çok verir.</li>
        <li><b>Araştırma:</b> Odyometri Odası'nda; ekonomi, koruma ve takım gücü.</li>
        <li><b>Yoldaşlar:</b> parça toplayıp yıldız ver; her yıldız kalıcı etki ve güç.</li>
      </ul>
      <p className="muted">Güç sıralamada, takım eşleşmesinde ve ortak düşmanla savaşta sayılır.</p>
    </div>
  );
}

function ArastirmaAgaci({ d, camp, wallet, mesgul, uygula }: { d: ArastirmaDurum; camp: CampState; wallet: Wallet; mesgul: boolean; uygula: (f: () => Promise<(ArastirmaDurum & { wallet?: Wallet }) | null>) => Promise<void> }) {
  const now = useNow(); const sNow = getNet()?.serverNow() ?? now;
  const [dal, setDal] = useState<ArastirmaDal>('ekonomi');
  const lab = camp.buildings.find((b) => b.id === 'laboratuvar')?.level ?? 0;
  const lv = d.arastirma.levels; const suren = d.arastirma.suren;
  const kalan = suren ? Math.max(0, suren.endsAt - sNow) : 0;
  return (
    <div className="arastirma">
      {suren && (() => { const s = arastirmaById(suren.id)!; return (
        <div className="card arastirma-suren" data-testid="arastirma-suren">
          <div className="row between"><b>{s.ad} → Sv {suren.toLevel}</b><b className="gold">{fmtSaat(kalan)}</b></div>
          <div className="bar"><i style={{ width: `${Math.min(100, ((sNow - suren.startedAt) / Math.max(1, suren.endsAt - suren.startedAt)) * 100)}%` }} /></div>
          <div className="row wrap gap6">
            {ITEMS.filter((it) => wallet.hizlandirici[it.k] > 0).map((it) => <button key={it.k} className="btn small" disabled={mesgul} onClick={() => void uygula(() => act('arastirma.hizlandir', { item: it.k }))}>{it.label} ×{wallet.hizlandirici[it.k]}</button>)}
            <button className="btn small ghost" disabled={mesgul || wallet.kristal < crystalsToFinish(Math.ceil(kalan / 1000))} onClick={() => void uygula(() => act('arastirma.hizlandir', { item: 'kristal' }))}><Art name="crystal" size={14} className="art-inline" /> {fmtNum(crystalsToFinish(Math.ceil(kalan / 1000)))} kristalle bitir</button>
          </div>
        </div>); })()}
      <SubTabs name="Dal" active={dal} onChange={(t) => { audio.play('tap'); setDal(t); }} tabs={ARASTIRMA_DALLARI.map((x) => ({ id: x.id, label: x.ad }))} />
      <div className="muted small">{ARASTIRMA_DALLARI.find((x) => x.id === dal)!.aciklama}. Aynı anda bir araştırma yapılır.</div>
      {ARASTIRMALAR.filter((x) => x.dal === dal).map((x) => {
        const l = lv[x.id] ?? 0; const max = l >= x.maxLevel; const acik = arastirmaAcik(x, lab, lv); const c = arastirmaBedeli(x, l + 1);
        const yeter = wallet.jeton >= c.jeton && (wallet.sesTasi ?? 0) >= c.sesTasi && (wallet.isikOzu ?? 0) >= c.isikOzu;
        const kilit = !acik ? (lab < x.lab ? `Odyometri Odası Sv ${x.lab}` : `Önce ${arastirmaById(x.once!.id)!.ad} Sv ${x.once!.level}`) : null;
        return (
          <div key={x.id} className={`card arastirma-dugum${kilit ? ' kilitli' : ''}`} data-dugum={x.id}>
            <div className="row between"><b>{x.ad}</b><span className="lvl-pill">Sv {l}/{x.maxLevel}</span></div>
            <div className="muted">{x.aciklama}: +%{pc(x.seviyeBasi * l)}{!max && <> → <b>+%{pc(x.seviyeBasi * (l + 1))}</b></>}</div>
            {!max && <div className="row between b-up">
              <span className="muted small"><Art e="🪙" size="1.1em" className="art-inline" /> {fmtNum(c.jeton)}{c.sesTasi > 0 && <> · <Art name="sestasi" size="1.1em" className="art-inline" /> {fmtNum(c.sesTasi)}</>}{c.isikOzu > 0 && <> · <Art name="isikozu" size="1.1em" className="art-inline" /> {fmtNum(c.isikOzu)}</>} · <Art name="timer" size="1.1em" className="art-inline" /> {sureTam(c.seconds)}</span>
              <button className="btn small" disabled={mesgul || !!kilit || !!suren || !yeter} onClick={() => void uygula(() => act('arastirma.baslat', { id: x.id }))}>{kilit ?? (suren ? 'Kuyruk dolu' : yeter ? 'Araştır' : 'Yetersiz')}</button>
            </div>}
          </div>
        );
      })}
    </div>
  );
}

function YoldasListesi({ d, mesgul, uygula }: { d: ArastirmaDurum; mesgul: boolean; uygula: (f: () => Promise<(ArastirmaDurum & { wallet?: Wallet }) | null>) => Promise<void> }) {
  const cleared = clearedCount(useStore((st) => st.progress));
  const bugun = gununYoldasi(Math.floor(Date.now() / 86_400_000), cleared);
  return (
    <div className="yoldaslar">
      <div className="muted small">Günün ilk bölümünü bitirince günün yoldaşından {GUNLUK_PARCA} parça gelir{bugun ? <>; bugün: <b>{bugun.ad}</b></> : ''}. Parçalar etkinliklerden ve takım mağazasından da gelir.</div>
      {YOLDASLAR.map((y) => {
        const st = d.yoldaslar.find((x) => x.id === y.id) ?? { id: y.id, parca: 0, yildiz: 0 };
        const max = st.yildiz >= YOLDAS_MAX_YILDIZ; const need = yildizBedeli(st.yildiz + 1); const acik = cleared >= yoldasAcilisBolumu(y);
        return (
          <div key={y.id} className={`card yoldas${st.yildiz ? ' acik' : ''}`} data-yoldas={y.id}>
            <div className="row between"><b>{y.ad}</b><span className="yildizlar" aria-label={`${st.yildiz} yıldız`}>{Array.from({ length: YOLDAS_MAX_YILDIZ }, (_, i) => <Art key={i} name="star" size={14} className={i < st.yildiz ? '' : 'sonuk'} />)}</span></div>
            <div className="muted">{y.aciklama}: +%{pc(y.yildizBasi * st.yildiz)}{!max && <> → <b>+%{pc(y.yildizBasi * (st.yildiz + 1))}</b></>} · Güç {fmtNum(yoldasGucu(st.yildiz))}</div>
            {!max && <div className="row between b-up">
              <div className="grow"><div className="bar"><i style={{ width: `${Math.min(100, (st.parca / need) * 100)}%` }} /></div><span className="muted small">{st.parca} / {need} parça{!acik ? ` · ${y.acilis} geçilince parça gelmeye başlar` : ''}</span></div>
              <button className="btn small" disabled={mesgul || st.parca < need} onClick={() => void uygula(() => act('yoldas.yildiz', { id: y.id }))}>{st.yildiz ? 'Yıldız ver' : 'Aç'}</button>
            </div>}
          </div>
        );
      })}
    </div>
  );
}
