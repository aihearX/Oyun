/**
 * 2.0 Büyük Sessizlik ekranı (docs/surum-2/plan.md §2, aşama E): sunucu geneli haftalık can, kademeler, kişisel eşikler, takım sırası,
 * günün Bekçisi (eğitici cümlesiyle) ve takım görevi seçimi. Kurallar @odi/shared sessizlik.ts'te; hesap sunucuda.
 */
import { useEffect, useState } from 'react';
import { SESSIZLIK, TAKIM_GOREVLERI, type Odul, type SessizlikDurum, type TakimGorevi } from '@odi/shared';
import { audio } from '@odi/audio';
import { act, getNet } from '../../net';
import { fmtNum, fmtSaat, itemLabel, useNow } from '../../ui/social';
import { Bar } from '../../ui/bits';
import { Art } from '../../ui/art';

const oduller = (o: Odul[]) => o.map((x) => itemLabel(x.kind, x.amount)).join(' + ');

export function BuyukSessizlik() {
  const [d, setD] = useState<SessizlikDurum | null>(null);
  const now = useNow();
  useEffect(() => { void getNet()?.call('sessizlik.durum', {}).then((r) => setD(r.durum)).catch(() => undefined); }, []);
  if (!d) return <div className="muted">Yükleniyor…</div>;
  const h = d.hafta; const oran = Math.min(1, h.hasar / Math.max(1, h.hp));
  const sonrakiEsik = SESSIZLIK.esikler[d.ben.esik];
  const gorevSec = async (g: TakimGorevi) => { const r = await act('sessizlik.gorev', { gorev: g }); if (r) { setD(r.durum); audio.play('pop'); } };
  return (
    <div className="stack sessizlik" data-testid="buyuk-sessizlik">
      <div className="card ss-kart">
        <div className="row between"><b>Büyük Sessizlik</b><span className="muted small">{fmtSaat(Math.max(0, h.bitis - now))} kaldı</span></div>
        <div className="muted small">Bütün oyuncular birlikte vuruyor: bitirdiğin her bölüm Sessizlik'ten ışık geri alır. Güçlü kamp daha çok vurur (senin çarpanın ×{d.carpan.toLocaleString('tr-TR')}).{h.pazar ? ' Bugün Pazar: hasar iki kat!' : ''}</div>
        <div className="ss-can"><Bar value={oran} tone="amber" label={`Işık geri alındı: %${Math.floor(oran * 100)}`} />
          <div className="ss-kademeler">{SESSIZLIK.kademeler.map((k, i) => <span key={i} className={`ss-k${i < h.kademe ? ' tamam' : ''}`} style={{ left: `${k.oran * 100}%` }} title={oduller(k.odul)}>{i + 1}</span>)}</div>
        </div>
        <div className="row between small"><span>{fmtNum(h.hasar)} / {fmtNum(h.hp)}</span><span>{h.kademe}/{SESSIZLIK.kademeler.length} kademe</span></div>
        <div className="muted small">Ulaşılan her kademe hafta sonunda bu hafta vuran herkese: {SESSIZLIK.kademeler.map((k, i) => `${i + 1}. ${oduller(k.odul)}`).join(' · ')}</div>
      </div>
      <div className="card">
        <div className="row between"><b>Senin hasarın</b><b className="gold">{fmtNum(d.ben.hasar)}</b></div>
        {sonrakiEsik ? <><Bar value={Math.min(1, d.ben.hasar / sonrakiEsik.need)} tone="green" label="Sonraki eşik" /><div className="muted small">{fmtNum(sonrakiEsik.need)} hasarda: {oduller(sonrakiEsik.odul)}</div></> : <div className="gold small">Bütün kişisel eşikleri geçtin!</div>}
      </div>
      {d.bekci && (
        <div className={`card ss-bekci${d.bekci.yenildi ? ' yenildi' : ''}`} data-testid="bekci">
          <div className="row between"><b><Art name="monster" size={18} className="art-inline" /> {d.bekci.ad}</b>{d.bekci.yenildi ? <span className="gold">Yenildi!</span> : <span className="muted small">{fmtNum(d.bekci.hp - d.bekci.hasar)} can</span>}</div>
          <Bar value={Math.min(1, d.bekci.hasar / Math.max(1, d.bekci.hp))} tone="coral" label={d.bekci.ad} />
          <div className="ss-ders"><Art name="bulb" size={16} className="art-inline" /> {d.bekci.ders}</div>
          <div className="muted small">Takımca vurun: yenilince herkese Işık Özü, Ses Taşı ve kristal; Büyük Sessizlik'e ek hasar.</div>
        </div>
      )}
      {d.takim && <div className="card"><div className="row between"><b>Takımın</b><span>{fmtNum(d.takim.hasar)} hasar{d.takim.sira ? ` · ${d.takim.sira}.` : ''}</span></div><div className="muted small">Haftanın ilk 3 takımının her üyesine: {SESSIZLIK.takimSira.map((o, i) => `${i + 1}. ${oduller(o)}`).join(' · ')}</div></div>}
      {d.enIyi.length > 0 && <div className="card"><b>Bu haftanın en iyileri</b>{d.enIyi.map((t, i) => <div key={t.teamId} className="row between small"><span>{i + 1}. {t.name}</span><span>{fmtNum(t.hasar)}</span></div>)}</div>}
      {d.takim && <div className="card ss-gorev">
        <b>Takımdaki görevin</b>
        <div className="muted small">Haftada bir değişir.{d.ben.gorev && d.ben.gorevDegisir > 0 ? ` Değiştirmek için ${fmtSaat(d.ben.gorevDegisir)}.` : ''}</div>
        <div className="row gap6 wrap">{TAKIM_GOREVLERI.map((g) => <button key={g.id} className={`btn small${d.ben.gorev === g.id ? '' : ' ghost'}`} disabled={!!d.ben.gorev && d.ben.gorev !== g.id && d.ben.gorevDegisir > 0} onClick={() => void gorevSec(g.id)} title={g.aciklama}>{g.ad}</button>)}</div>
        {d.ben.gorev && <div className="small">{TAKIM_GOREVLERI.find((g) => g.id === d.ben.gorev)!.aciklama}</div>}
      </div>}
    </div>
  );
}
