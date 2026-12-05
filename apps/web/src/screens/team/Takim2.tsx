/**
 * 2.0 Takım çekirdeği ekranları (docs/surum-2/plan.md §2, aşama D): Takım Mağazası (Takım Puanı, haftalık sınırlı raflar, malzeme
 * istekleri) ve Işık Kulesi (takımca yükseltilen yapı). Kurallar @odi/shared takim2.ts'te; hesap sunucuda.
 */
import { useEffect, useState } from 'react';
import { useNet } from '@odi/net/store';
import {
  KULE_MAX, MALZEME_ISTEK, TAKIM_MAGAZA, TP, YOLDASLAR, kuleEtki, rafAcik, takimSeviyeAcilimlari, type Takim2Durum, type Wallet,
} from '@odi/shared';
import { audio } from '@odi/audio';
import { act, getNet } from '../../net';
import { fmtNum, fmtSaat, useNow } from '../../ui/social';
import { Bar } from '../../ui/bits';
import { Art } from '../../ui/art';

function useTakim2(): [Takim2Durum | null, (d: Takim2Durum) => void] {
  const [d, setD] = useState<Takim2Durum | null>(null);
  useEffect(() => {
    const net = getNet(); if (!net) return;
    void net.call('takim2.durum', {}).then((r) => setD(r.durum)).catch(() => undefined);
    return net.on('takim2.updated', (e) => setD(e.durum));
  }, []);
  return [d, setD];
}
const cuzdan = (w?: Wallet) => { if (w) useNet.setState({ wallet: w }); };

/** Takım Mağazası: Takım Puanı, raflar, malzeme istekleri */
export function TakimMagaza() {
  const [d, setD] = useTakim2();
  const wallet = useNet((s) => s.wallet); const me = useNet((s) => s.me);
  const [yoldas, setYoldas] = useState(YOLDASLAR[0]!.id);
  const [mesgul, setMesgul] = useState(false);
  const now = useNow();
  if (!d) return <div className="muted">Yükleniyor…</div>;
  const al = async (urun: string, parca: boolean) => {
    if (mesgul) return; setMesgul(true);
    const r = await act('takim2.magaza.al', parca ? { urun, yoldas } : { urun });
    setMesgul(false); if (r) { setD(r.durum); cuzdan(r.wallet); audio.play('coinBurst'); }
  };
  const iste = async (kind: 'sesTasi' | 'isikOzu') => {
    const need = kind === 'sesTasi' ? MALZEME_ISTEK.tasSinir(d.seviye) : MALZEME_ISTEK.ozSinir(d.seviye);
    const r = await act('takim2.malzeme.iste', { kind, need }); if (r) { setD(r.durum); audio.play('pop'); }
  };
  const ver = async (istekId: string, kind: 'sesTasi' | 'isikOzu') => {
    const r = await act('takim2.malzeme.ver', { istekId, n: kind === 'sesTasi' ? MALZEME_ISTEK.verTas : MALZEME_ISTEK.verOz });
    if (r) { setD(r.durum); cuzdan(r.wallet); audio.play('coinBurst', { semitones: 3 }); }
  };
  const benimIstek = d.istekler.find((i) => i.from === me?.id);
  return (
    <div className="stack takim2" data-testid="takim-magaza">
      <div className="card tp-kart">
        <div className="row between"><b>Takım Puanın</b><b className="gold" data-testid="takim-puani">{fmtNum(d.puan)}</b></div>
        <div className="muted small">Parayla alınmaz. Kazanmak için: kamp inşaatına yardım (+{TP.yardim}), teknolojiye ve Işık Kulesi'ne bağış, takım arkadaşına malzeme gönder. Sınırlar pazartesi yenilenir ({fmtSaat(Math.max(0, d.haftaBitis - now))}).</div>
      </div>
      {([1, 2, 3] as const).map((raf) => {
        const acik = rafAcik(raf, d.seviye);
        return (
          <div key={raf} className={`card tm-raf${acik ? '' : ' kilitli'}`}>
            <div className="row between"><b>{raf}. raf</b>{!acik && <span className="lvl-pill">Takım Sv {raf === 2 ? 3 : 8}</span>}</div>
            {TAKIM_MAGAZA.filter((u) => u.raf === raf).map((u) => {
              const alinan = d.alinan[u.id] ?? 0; const bitti = alinan >= u.haftalik; const parca = u.icerik.some((c) => c.kind === 'parca');
              return (
                <div key={u.id} className="row between tm-urun" data-urun={u.id}>
                  <span className="grow min0">{u.ad}<br /><small className="muted">Bu hafta {alinan}/{u.haftalik}</small>
                    {parca && acik && <select className="tm-secim" value={yoldas} onChange={(e) => setYoldas(e.target.value)} aria-label="Parçaların gideceği yoldaş">{YOLDASLAR.map((y) => <option key={y.id} value={y.id}>{y.ad}</option>)}</select>}
                  </span>
                  <button className="btn small" disabled={!acik || bitti || mesgul || d.puan < u.fiyat} onClick={() => void al(u.id, parca)}>{bitti ? 'Bu hafta alındı' : `${fmtNum(u.fiyat)} TP`}</button>
                </div>
              );
            })}
          </div>
        );
      })}
      <div className="card tm-istek">
        <div className="row between"><b>Malzeme istekleri</b></div>
        <div className="muted small">Takım arkadaşından Ses Taşı ya da Işık Özü iste; gönderen Takım Puanı kazanır. Günde {MALZEME_ISTEK.gunluk} istek, istek {MALZEME_ISTEK.sureSa} saat açık kalır.</div>
        {!benimIstek && <div className="row gap6 wrap">
          <button className="btn small" onClick={() => void iste('sesTasi')}><Art name="sestasi" size={14} className="art-inline" /> {MALZEME_ISTEK.tasSinir(d.seviye)} Ses Taşı iste</button>
          <button className="btn small ghost" onClick={() => void iste('isikOzu')}><Art name="isikozu" size={14} className="art-inline" /> {MALZEME_ISTEK.ozSinir(d.seviye)} Işık Özü iste</button>
        </div>}
        {d.istekler.length === 0 && <div className="muted small">Açık istek yok.</div>}
        {d.istekler.map((i) => {
          const tas = i.kind === 'sesTasi'; const sahip = tas ? wallet?.sesTasi ?? 0 : wallet?.isikOzu ?? 0;
          return (
            <div key={i.id} className="row between tm-istek-satir" data-istek={i.id}>
              <span className="grow min0"><b>{i.fromName}</b>: {i.got}/{i.need} {tas ? 'Ses Taşı' : 'Işık Özü'}<Bar value={i.got / i.need} tone="green" label={`${i.got}/${i.need}`} /></span>
              {i.from !== me?.id && <button className="btn small" disabled={sahip <= 0} onClick={() => void ver(i.id, i.kind)}>{tas ? MALZEME_ISTEK.verTas : MALZEME_ISTEK.verOz} gönder</button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Işık Kulesi: takımca bağış; her seviye bütün üyelere depo ve inşaat etkisi */
export function IsikKulesi() {
  const [d, setD] = useTakim2();
  const wallet = useNet((s) => s.wallet);
  const [mesgul, setMesgul] = useState(false);
  if (!d) return <div className="muted">Yükleniyor…</div>;
  const k = d.kule; const e = kuleEtki(k.level); const sonraki = kuleEtki(Math.min(KULE_MAX, k.level + 1));
  const bagis = async (jeton: number, sesTasi: number) => {
    if (mesgul) return; setMesgul(true);
    const r = await act('takim2.kule.bagis', { jeton, sesTasi });
    setMesgul(false); if (r) { setD(r.durum); cuzdan(r.wallet); audio.play('coinBurst', { semitones: 5 }); }
  };
  const bagislanabilir = (wallet?.jeton ?? 0) - (wallet?.bagislanamaz ?? 0);
  return (
    <div className="stack takim2" data-testid="isik-kulesi">
      <div className="card kule-kart">
        <div className="row between"><b>Işık Kulesi</b><span className="lvl-pill">Sv {k.level}/{KULE_MAX}</span></div>
        <div className="muted">Herkese: Kulak Deposu üretimi +%{e.depo}, inşaat süresi −%{e.insaat}. Takım gücü +{fmtNum(e.guc)}.</div>
        {k.need ? <>
          <div className="muted small">Sv {k.level + 1}: depo +%{sonraki.depo}, inşaat −%{sonraki.insaat}</div>
          <div className="kule-ilerleme"><span>Jeton {fmtNum(k.jeton)}/{fmtNum(k.need.jeton)}</span><Bar value={k.jeton / Math.max(1, k.need.jeton)} tone="amber" label="Jeton" /></div>
          {k.need.sesTasi > 0 && <div className="kule-ilerleme"><span>Ses Taşı {fmtNum(k.sesTasi)}/{fmtNum(k.need.sesTasi)}</span><Bar value={k.sesTasi / Math.max(1, k.need.sesTasi)} tone="green" label="Ses Taşı" /></div>}
          {k.kapi ? <div className="muted small">Bu seviye için takım Sv {k.kapi} gerekli.</div> : <div className="row gap6 wrap">
            {[500, 2000, 10_000].map((j) => <button key={j} className="btn small" disabled={mesgul || bagislanabilir < j || k.jeton >= k.need!.jeton} onClick={() => void bagis(j, 0)}>{fmtNum(j)} jeton</button>)}
            {k.need.sesTasi > 0 && <button className="btn small ghost" disabled={mesgul || (wallet?.sesTasi ?? 0) < 20 || k.sesTasi >= k.need.sesTasi} onClick={() => void bagis(0, 20)}>20 Ses Taşı</button>}
          </div>}
          <div className="muted small">Bağış Takım Puanı kazandırır: her 100 jeton {TP.kule100}, her 10 Ses Taşı {TP.kuleTas10}. Satın alma hediyesi jetonu bağışlanmaz.</div>
        </> : <div className="gold">En yüksek seviye!</div>}
      </div>
      <div className="card"><b>Takım Sv {d.seviye}</b><div className="muted small">Üye sınırı {d.uyeSiniri}. Sonraki seviyeler: {[d.seviye + 1, d.seviye + 2].flatMap((l) => takimSeviyeAcilimlari(l).map((x) => `Sv ${l}: ${x}`)).join(' · ') || 'yeni açılım yok'}</div></div>
    </div>
  );
}
