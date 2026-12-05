/**
 * 2.0 Zor Yol (docs/surum-2/plan.md §3, aşama F): 40 bölümün zor hâli. Yıldız kapısı: bölüm normal yolda 3 yıldızla bitince ve Zor Yol'da
 * bir öncekisi bitince açılır (shared zoryol.ts). Kayıt sunucuda (zor.submit); normal ilerlemeyi değiştirmez.
 */
import { useEffect, useState } from 'react';
import { HUMAN_JOURNEY } from '@odi/content';
import { ZOR_YOL, zorKilit, type ZorDurum } from '@odi/shared';
import { generateLevel, DEFAULT_PROFILE } from '@odi/level-gen';
import { getNet } from '../net';
import { itemLabel } from '../ui/social';
import { Art } from '../ui/art';
import type { PlayFn } from './EventsScreen';

/** Zor Yol bölümü: herkes için aynı (varsayılan profil, tuz 0) */
export const zorSpec = (level: number) => generateLevel('insan', level, DEFAULT_PROFILE, 0, { zor: true });

export function ZorYolView({ onPlay }: { onPlay: PlayFn }) {
  const [z, setZ] = useState<ZorDurum | null>(null);
  useEffect(() => { void getNet()?.call('zor.durum', {}).then((r) => setZ(r.zor)).catch(() => undefined); }, []);
  if (!z) return <div className="muted">Yükleniyor…</div>;
  const ny = (n: number) => z.normal[n] ?? 0; const zy = (n: number) => z.yildiz[n] ?? 0;
  const odul = (o: readonly { kind: Parameters<typeof itemLabel>[0]; amount: number }[]) => o.map((x) => itemLabel(x.kind, x.amount)).join(' + ');
  return (
    <div className="stack zor-yol" data-testid="zor-yol">
      <div className="card">
        <div className="row between"><b>Zor Yol</b><span className="gold"><Art name="star" size={16} className="art-inline" /> {z.toplam}/120</span></div>
        <div className="muted small">Aynı 40 bölüm; daha sert engeller ve karanlık, yardım yok. Bir bölüm normal yolda 3 yıldızla bitince burada açılır. İlk bitiriş: {odul(ZOR_YOL.ilkBitis)}; ilk 3 yıldız: {odul(ZOR_YOL.ucYildiz)}. Büyük Sessizlik'e ×{ZOR_YOL.sessizlikCarpan.toLocaleString('tr-TR')} hasar.</div>
      </div>
      <div className="zor-liste">
        {HUMAN_JOURNEY.levels.map((l) => {
          const kilit = zorKilit(l.number, ny, zy);
          return (
            <button key={l.number} className={`zor-bolum${kilit ? ' kilitli' : ''}`} data-zor={l.number} disabled={!!kilit} title={kilit ?? l.name}
              onClick={() => onPlay(zorSpec(l.number), { kind: 'zor', level: l.number })}>
              <b>{l.number}</b>
              <span className="zor-y" aria-label={`${zy(l.number)} yıldız`}>{[1, 2, 3].map((i) => <Art key={i} name="star" size={11} className={i <= zy(l.number) ? '' : 'sonuk'} />)}</span>
              {kilit && <Art name="lock" size={12} />}
            </button>
          );
        })}
      </div>
      <div className="muted small">Kilitli bölüme dokununca nedeni yazar: çoğu zaman normal yolda 3 yıldız gerekir.</div>
    </div>
  );
}
