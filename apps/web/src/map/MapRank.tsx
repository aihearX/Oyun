/**
 * Haritada Sıralama kartı (sahip isteği 30.11.2026: sıralama daha görünür olsun, oyuncular daha sık baksın). "Bugün" kartının
 * yanında; oyuncunun Güç tablosundaki yerini yazar ve dokununca Sıralama ekranını açar. Sıra sunucudan (rank.board), bağlı değilken
 * ya da henüz yüklenmemişken yalnız "Sıralama" yazar. Sıra bilgisi oturum boyunca önbellekte (her açılışta en çok dakikada bir sorulur).
 */
import { useEffect, useState } from 'react';
import { useNet } from '@odi/net/store';
import { getNet } from '../net';
import { useNav } from '../nav';
import { audio } from '@odi/audio';
import { Art } from '../ui/art';
import { fmtNum } from '../ui/social';

let cache: { at: number; rank: number | null } | null = null;

/** kartın alt satırı (dar: "Bugün" kartının yanında): sıra varsa "Güçte 12.", yoksa "Kim önde?" */
export function siraMetni(rank: number | null | undefined): string {
  if (!rank) return 'Kim önde?';
  return rank === 1 ? 'Güçte 1. sen!' : `Güçte ${fmtNum(rank)}.`;
}

export function MapRank() {
  const nav = useNav(); const status = useNet((s) => s.status);
  const [v, setV] = useState(cache);
  useEffect(() => {
    if (status !== 'bağlı') return;
    if (cache && Date.now() - cache.at < 60_000) return;
    let live = true;
    void getNet()?.call('rank.board', { board: 'guc', scope: 'herkes' }).then((r) => {
      cache = { at: Date.now(), rank: r.view.me?.rank ?? null };
      if (live) setV(cache);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [status]);
  return (
    <button className="map-today map-rank" data-testid="harita-siralama" onClick={() => { audio.play('tap'); nav.open({ name: 'siralama' }); }} aria-label={`Sıralama: ${siraMetni(v?.rank)}`}>
      <span className="mt-ic"><Art name="trophy" size={26} /></span><span className="mt-t"><b>Sıralama</b><small>{siraMetni(v?.rank)}</small></span>
    </button>
  );
}
