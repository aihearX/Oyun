/**
 * Usta Sandığı (1.3.0): oynayarak kazanılan puanların kampa katkısı. Kurallar @odi/shared USTA, uygulama sunucuda
 * (league.ts ustaVer, camp.ts insaatSuresi, progress.ts rekor). Kamp lige geri hiçbir şey eklemez (karar 29).
 *
 *   UstaChip: üs görünümünün üst şeridinde kısa çip (bu haftanın lig puanı / sıradaki eşik); dokununca panel.
 *   UstaKart: liste görünümünde çubuklu kart; dokununca panel.
 *   UstaPanel: eşikler (alındı/sıradaki), kademe indirimi tablosu, rekor kuralı, tek yön kuralı.
 */
import { useState } from 'react';
import { USTA, ustaOdulMetni, ustaSiradaki, type LeagueTier, type UstaState } from '@odi/shared';
import { audio } from '@odi/audio';
import { Bar } from '../ui/bits';
import { Sheet, TIER, fmtLeft, fmtNum, useNow } from '../ui/social';
import { Art } from '../ui/art';

const TIERS: LeagueTier[] = ['bronz', 'gumus', 'altin', 'koklea'];

/** sıradaki eşiğe ilerleme (0-1) ve kısa metin */
export function ustaIlerleme(u: Pick<UstaState, 'points'>): { oran: number; metin: string; hepsi: boolean } {
  const s = ustaSiradaki(u.points);
  if (!s) return { oran: 1, metin: 'Bu haftanın tüm Usta ödülleri alındı', hepsi: true };
  const i = USTA.esikler.indexOf(s); const alt = i > 0 ? USTA.esikler[i - 1]!.need : 0;
  return { oran: (u.points - alt) / (s.need - alt), metin: `Sıradaki ödüle ${fmtNum(s.need - u.points)} lig puanı: ${ustaOdulMetni(s)}`, hepsi: false };
}

export function UstaChip({ usta }: { usta: UstaState }) {
  const [open, setOpen] = useState(false);
  const s = ustaSiradaki(usta.points);
  return (
    <>
      <button type="button" className="hud-chip usta-cip" data-testid="usta-cip" onClick={() => { audio.play('tap'); setOpen(true); }}
        aria-label={`Usta Sandığı: bu hafta ${usta.points} lig puanı${s ? `, sıradaki ödül ${s.need} puanda` : ', tüm ödüller alındı'}${usta.indirimPct ? `; inşaatlar yüzde ${usta.indirimPct} kısa` : ''}`}>
        <Art e="🏅" size="1.15em" className="art-inline" /> Usta <b>{fmtNum(usta.points)}</b>{s ? <small>/{fmtNum(s.need)}</small> : <small> tamam</small>}
      </button>
      {open && <UstaPanel usta={usta} onClose={() => setOpen(false)} />}
    </>
  );
}

export function UstaKart({ usta }: { usta: UstaState }) {
  const [open, setOpen] = useState(false);
  const il = ustaIlerleme(usta);
  return (
    <>
      <button type="button" className="card usta-kart" data-testid="usta-kart" onClick={() => { audio.play('tap'); setOpen(true); }}>
        <span className="row between"><b><Art e="🏅" size="1.15em" className="art-inline" /> Usta Sandığı</b><span className="qn">{fmtNum(usta.points)} lig puanı</span></span>
        <Bar value={il.oran} tone={il.hepsi ? 'green' : 'amber'} label="Sıradaki Usta ödülüne ilerleme" />
        <span className="muted small-note">{il.metin}{usta.indirimPct ? ` · ${TIER[usta.tier].name} Ligi: inşaatlar %${usta.indirimPct} kısa` : ''}</span>
      </button>
      {open && <UstaPanel usta={usta} onClose={() => setOpen(false)} />}
    </>
  );
}

export function UstaPanel({ usta, onClose }: { usta: UstaState; onClose: () => void }) {
  const now = useNow();
  const il = ustaIlerleme(usta);
  return (
    <Sheet title="Usta Sandığı" onClose={onClose}>
      <div className="usta-panel" data-testid="usta-panel">
        <p className="muted">Oynayarak kazandığın puanlar kampını kolaylaştırır. Hepsi ücretsizdir, satın alınamaz.</p>
        <div className="usta-blok">
          <b>1. Haftalık lig puanı ödülleri</b>
          <span className="muted small-note">Bu hafta <b>{fmtNum(usta.points)}</b> lig puanı · yenilenmeye {fmtLeft(Math.max(0, usta.endsAt - now))}</span>
          <Bar value={il.oran} tone={il.hepsi ? 'green' : 'amber'} label="Sıradaki Usta ödülüne ilerleme" />
          <ul className="usta-esikler">
            {USTA.esikler.map((e, i) => {
              const alindi = i < usta.verilen; const sira = !alindi && usta.points < e.need && USTA.esikler.findIndex((x) => x.need > usta.points) === i;
              return (
                <li key={e.need} className={alindi ? 'on' : sira ? 'next' : ''} data-testid={`usta-esik-${e.need}`}>
                  <span className="ue-durum" aria-hidden>{alindi ? <Art e="✅" size="1.1em" /> : <Art e="🎁" size="1.1em" />}</span>
                  <span className="grow min0"><b>{fmtNum(e.need)} puan</b> <span className="muted">{ustaOdulMetni(e)}</span></span>
                  <small>{alindi ? 'Çantanda' : sira ? `${fmtNum(e.need - usta.points)} kaldı` : ''}</small>
                </li>
              );
            })}
          </ul>
          <span className="muted small-note">Ödül eşiği geçince kendiliğinden çantana girer. Lig puanı bölüm bitirince gelir: 5 + 5 × yıldız (canavar bölümünde iki katı).</span>
        </div>
        <div className="usta-blok">
          <b>2. Lig kademen inşaatı kısaltır</b>
          <div className="usta-kademe">
            {TIERS.map((t) => (
              <span key={t} className={`uk${t === usta.tier ? ' on' : ''}`} data-testid={`usta-kademe-${t}`}><span>{TIER[t].icon} {TIER[t].name}</span><b>{USTA.ligIndirim[t] ? `−%${USTA.ligIndirim[t]}` : 'indirim yok'}</b></span>
            ))}
          </div>
          <span className="muted small-note">İndirim inşaat başlarken o anki ligine göre uygulanır ve takımının Hızlı İnşaat teknolojisine eklenir. Ligden düşersen indirim de düşer.</span>
        </div>
        <div className="usta-blok">
          <b>3. Bölüm rekoru Kamp XP verir</b>
          <span className="muted small-note">Bir bölümde kendi en iyi puanını geçersen +{USTA.rekorXp} Kamp XP. Günde en çok {USTA.rekorGunluk} rekor sayılır (bugün {Math.min(usta.rekorBugun, USTA.rekorGunluk)}/{USTA.rekorGunluk}).</span>
        </div>
        <p className="muted small-note" data-testid="usta-tek-yon">Rahat deneme lig puanı yazmadığı için bu ödülleri vermez. Lig puanı yalnız bölümlerden gelir; kampının gücü güç sıralamasında, savaşta ve baskında sayılır.</p>
      </div>
    </Sheet>
  );
}
