/**
 * 2.0 kamp göstergeleri (docs/surum-2/plan.md §1, aşama B): kamp gücü (her yükseltmede "+N Güç" yükselir), malzemeler (Ses Taşı,
 * Işık Özü) ve ustalar (aynı anda iki inşaat). Eski sunucu `guc` ve malzeme göndermezse bu çipler görünmez.
 */
import { useEffect, useRef, useState } from 'react';
import { MALZEMELER, type BuildingState, type CampState, type Wallet } from '@odi/shared';
import { audio } from '@odi/audio';
import { Art } from '../ui/art';
import { fmtNum, fmtSaat } from '../ui/social';
import { prefersReducedMotion } from '../ui/bits';
import { defOf, shortOf, surenler, ustaOf } from './model';

/** kamp gücü çipi: güç artınca "+N" yukarı süzülür ve sayı kısa süre parlar (her yükseltme görünür) */
export function GucChip({ guc, onOpen }: { guc: number; onOpen?: () => void }) {
  const prev = useRef<number | null>(null);
  const [artis, setArtis] = useState<{ n: number; k: number } | null>(null);
  useEffect(() => {
    const p = prev.current; prev.current = guc;
    if (p == null || guc <= p) return;
    setArtis({ n: guc - p, k: Date.now() });
    if (!prefersReducedMotion()) audio.play('coinBurst', { semitones: 7 });
    const h = setTimeout(() => setArtis(null), 2200);
    return () => clearTimeout(h);
  }, [guc]);
  return (
    <button type="button" className={`hud-chip guc${artis ? ' artti' : ''}`} data-testid="kamp-guc" onClick={onOpen}
      aria-label={`Kamp gücü ${fmtNum(guc)}${artis ? `, az önce +${fmtNum(artis.n)}` : ''}`}>
      <Art name="bolt" size={16} className="art-inline" /> Güç <b>{fmtNum(guc)}</b>
      {artis && <span key={artis.k} className="guc-artis" aria-hidden>+{fmtNum(artis.n)}</span>}
    </button>
  );
}

/** malzeme çipleri: yalnız sahip olunan ya da gerekmeye başlayan (Sv 10 sonrası) malzeme görünür */
export function MalzemeChips({ wallet, camp }: { wallet: Wallet; camp: CampState }) {
  const enYuksek = Math.max(0, ...camp.buildings.map((b) => b.level));
  const goster = (id: 'sesTasi' | 'isikOzu') => (wallet[id] ?? 0) > 0 || (id === 'sesTasi' ? enYuksek >= 10 : enYuksek >= 20);
  return <>{MALZEMELER.filter((m) => goster(m.id)).map((m) => (
    <span key={m.id} className={`hud-chip malzeme ${m.id}`} data-testid={`malzeme-${m.id}`} title={m.aciklama} aria-label={`${m.ad}: ${fmtNum(wallet[m.id] ?? 0)}`}>
      <Art name={m.id === 'sesTasi' ? 'sestasi' : 'isikozu'} size={16} className="art-inline" /><b>{fmtNum(wallet[m.id] ?? 0)}</b>
    </span>
  ))}</>;
}

/** ustalar: süren her inşaat için bir çip, boş usta için "Boşta"; ikinci usta süreliyse kalan süresi yazar */
export function UstaChips({ camp, sNow, onSel }: { camp: CampState; sNow: number; onSel: (b: BuildingState) => void }) {
  const suren = surenler(camp); const n = ustaOf(camp);
  const bos = Math.max(0, n - suren.length);
  const sureli = (camp.usta2Until ?? 0) > sNow && (camp.usta2Until ?? 0) - sNow < 365 * 86_400_000;
  return <>
    {suren.map((b, i) => (
      <button key={b.id} type="button" className="hud-chip builder on" data-testid={`usta-${i + 1}`} onClick={() => onSel(b)}
        aria-label={`${n > 1 ? `${i + 1}. usta` : 'İnşaat'}: ${defOf(b.id).name}, kalan ${fmtSaat(Math.max(0, (b.endsAt ?? 0) - sNow))}`}>
        <Art e="🔨" size="1.15em" className="art-inline" /> {n > 1 && <small className="usta-no">{i + 1}</small>}{shortOf(b.id)} <b>{fmtSaat(Math.max(0, (b.endsAt ?? 0) - sNow))}</b>
      </button>
    ))}
    {Array.from({ length: bos }, (_, i) => (
      <span key={`bos-${i}`} className="hud-chip builder" data-testid="usta-bos" aria-label={`${n > 1 ? `${suren.length + i + 1}. usta` : 'İnşaatçı'} boşta`}>
        <Art e="🔨" size="1.15em" className="art-inline" /> {n > 1 && <small className="usta-no">{suren.length + i + 1}</small>}Boşta
      </span>
    ))}
    {sureli && <span className="hud-chip usta2" aria-label={`İkinci usta ${fmtSaat((camp.usta2Until ?? 0) - sNow)} daha çalışır`}><Art name="hourglass" size={14} className="art-inline" /> 2. usta <b>{fmtSaat((camp.usta2Until ?? 0) - sNow)}</b></span>}
  </>;
}
