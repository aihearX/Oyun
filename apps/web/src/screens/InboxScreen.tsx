import { useEffect, useState } from 'react';
import { useNet } from '@odi/net/store';
import { LEAGUE_DEMOTE_BOTTOM, LEAGUE_FULL_RUNS_PER_LEVEL, LEAGUE_GROUP_SIZE, LEAGUE_PROMOTE_TOP, LEAGUE_REPLAY_POINTS, inboxGotText, inboxGroups, inboxReasonText, type InboxItem, type LeagueState, type LeagueTier } from '@odi/shared';
import { claimInboxItem, errText, getNet, toast } from '../net';
import { platform } from '../platform';
import { celebrate } from '../celebrate';
import { ScreenHead } from '../ui/bits';
import { OdiAvatar } from '../ui/OdiAvatar';
import { Empty, ItemChips, Online, Skeleton, TIER, fmtDate, fmtLeft, fmtNum, useNow } from '../ui/social';
import { Art, Glyph, Rich } from '../ui/art';
import { BEKLEYEN_AL, BekleyenSatir, cevrimdisi } from '../ui/bekleyen';

/** eski kayıtların nedeni sistem emojisiyle başlayabilir ("🎁 Ayşe sana arkadaş hediyesi gönderdi"): baştaki emoji ayıklanır, satırın simgesi zaten çizim (OT-sessiz-oyuncu-8) */
const LEAD_EMOJI = /^(?:\p{Extended_Pictographic}|\u{FE0F}|\u{200D})+\s*/u;
/** eski kayıtların metni (hafta kodu, kimin sırası belirsiz) görünümde yeni biçime gelir: inboxReasonText (YN-103) */
const inboxReason = (it: InboxItem) => inboxReasonText({ kind: it.kind, reason: it.reason.replace(LEAD_EMOJI, '') });

/**
 * Boş Ödül kutusunun metni: buraya gerçekten gelenler (sunucuda addInbox: etkinlikler, Bölge Savaşı, haftalık sıralama, takım
 * yardımı, arkadaş hediyesi, Sezon Kartı). Takım görevi, hedef, Ses Avı ve baskın sandıkları takım hediyesidir: Takım › Hediyeler
 * (alınmazsa süresi dolunca buraya geçer) (OT-takim-kaptani-35, OT-ogrenci-birinci-41).
 */
export const INBOX_BOS = 'Etkinlik ödülleri (bilgi yarışması, düello, turnuva), Bölge Savaşı, haftalık sıralama, Sezon Kartı, yardım teşekkürleri ve arkadaş hediyeleri buraya gelir. Takım görevi ve hedef sandıkları Takım › Hediyeler’de.';

/** Ödül kutusu: sunucunun verdiği ödüller; tek tek ya da "Hepsini al". */
export function InboxScreen({ onBack }: { onBack: () => void }) {
  return (
    <div className="screen fade-in">
      <ScreenHead title="Ödül kutusu" onBack={onBack} />
      <Online what="Ödül kutusu"><Inbox /></Online>
    </div>
  );
}

function Inbox() {
  const [items, setItems] = useState<InboxItem[] | null>(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  /** bağlantı yokken basılan Al / Hepsini al: bağlanınca bir kez alınır, düğmenin altında söylenir (OT-eski-telefon-30) */
  const [bekle, setBekle] = useState(false);
  const load = () => getNet()?.call('inbox.list', {}).then((r) => { setItems(r.items); useNet.setState({ inboxCount: inboxGroups(r.items).length }); }, (e) => setErr(errText(e)));
  useEffect(() => { void load(); const off = getNet()?.on('inbox.new', ({ item }) => setItems((l) => (l ? [item, ...l] : l))); return off; }, []);
  /** alınan jeton/kristal sayaca uçar (miktar = alınan öğeler) */
  const fly = (got: InboxItem[]) => { for (const kind of ['jeton', 'kristal'] as const) { const n = got.filter((x) => x.kind === kind).reduce((a, x) => a + x.amount, 0); if (n > 0) void celebrate.coins({ amount: n, kind }); } };
  /** bir satırın (aynı ödülün parçaları, inboxGroups) kayıtlarını alır; her kayıt sunucuda bir kez (inbox.claim) */
  const take = async (group: InboxItem[]): Promise<InboxItem[]> => {
    const got: InboxItem[] = [];
    for (const it of group) if (await claimInboxItem(it.id)) { got.push(it); setItems((l) => l?.filter((x) => x.id !== it.id) ?? null); }
    return got;
  };
  /** sayaç satır sayısıdır (bir hediye iki kayıt, bir satır; YN-246) */
  const recount = () => setItems((l) => { if (l) useNet.setState({ inboxCount: inboxGroups(l).length }); return l; });
  const one = async (group: InboxItem[]) => { setBusy(true); setBekle(cevrimdisi()); const got = await take(group); if (got.length) { platform().haptic('success'); fly(got); } recount(); setBusy(false); setBekle(false); };
  /** bildirim yalnız gerçekten alınan türleri sayar (OT-ekonomi-denetci-22) */
  const all = async () => {
    if (!items) return; setBusy(true); setBekle(cevrimdisi()); let n = 0; const got: InboxItem[] = [];
    // kilit hediyesi "Hepsini al"a girmez: kendi kartındaki "Al"la açılır (1.2.0)
    for (const g of inboxGroups(items)) { if (g[0]!.kind === 'kilit') continue; const x = await take(g); if (x.length) { n++; got.push(...x); } }
    recount(); setBusy(false); setBekle(false); if (n) { platform().haptic('success'); fly(got); toast('📬', `${n} ödül alındı`, inboxGotText(got), 'gold'); }
  };
  if (err) return <div className="chat-err">{err}</div>;
  if (!items) return <Skeleton rows={3} />;
  const groups = inboxGroups(items); const odul = groups.filter((g) => g[0]!.kind !== 'kilit').length;
  return (
    <div className="stack">
      {odul > 0 && <button className="btn" disabled={busy} onClick={() => void all()}><Art name="mail" size="1.2em" className="art-inline" /> Hepsini al ({odul})</button>}
      {busy && bekle && <BekleyenSatir text={BEKLEYEN_AL} />}
      {groups.length === 0 ? <Empty icon="📭" title="Ödül kutun boş" text={INBOX_BOS} /> : groups.map((g) => { const it = g[0]!; if (it.kind === 'kilit') return (
        <div className="card gift kilit-hediye" key={it.id} data-testid="kilit-hediyesi">
          <span className="gift-i" aria-hidden><Art name="key" size={30} /></span>
          <div className="grow min0"><b className="wrap">{inboxReason(it)}</b><div className="muted">{fmtDate(it.at)}</div><div className="muted small-note">Al deyince açılır. Yıldızların ve ilerlemen olduğu gibi kalır.</div></div>
          <button className="btn small" disabled={busy} onClick={() => void one(g)}>Al</button>
        </div>); return (
        <div className="card gift" key={it.id} data-testid="kutu-satiri" data-parca={g.length}>
          <span className="gift-i" aria-hidden><Art name={g.length > 1 ? 'gift' : it.kind === 'kalkan' ? 'shield' : it.kind === 'kristal' ? 'crystal' : it.kind === 'sesTasi' ? 'sestasi' : it.kind === 'isikOzu' ? 'isikozu' : it.kind === 'jeton' ? 'coin' : it.kind === 'kart' ? 'card' : 'hat'} size={30} /></span>
          <div className="grow min0"><b className="wrap">{inboxReason(it)}</b><div className="muted">{fmtDate(it.at)}</div><ItemChips items={g} small /></div>
          <button className="btn small" disabled={busy} onClick={() => void one(g)}>Al</button>
        </div>); })}
    </div>
  );
}

/**
 * Bu grubun gerçek yükselme/düşme cümlesi (YN-086): sınırlar sunucudan (leagueCuts, grup büyüklüğüne oranlı; yükselen ve düşen ayrık).
 * Koklea'dan yükselme, Bronz'dan düşme yok.
 */
export function leagueRuleText(tier: LeagueTier, n: number, up: number, down: number): string {
  const drop = tier === 'bronz' ? ' Bronz\'dan düşülmez.' : down > 0 ? ` Son ${down} bir alta iner.` : ' Bu grupta düşme yok.';
  const head = tier === 'koklea' ? 'Koklea en üst lig: buradan yükselme yok.' : `İlk ${up} bir üst lige çıkar.`;
  const grow = n < LEAGUE_GROUP_SIZE ? ` Gruba yeni oyuncu katıldıkça sınırlar büyür (${LEAGUE_GROUP_SIZE} kişide ilk ${LEAGUE_PROMOTE_TOP}, son ${LEAGUE_DEMOTE_BOTTOM}).` : '';
  return `Bu grupta ${n} kişi var. ${head}${drop}${grow}`;
}

/** Profildeki haftalık lig kartı */
/** son bilinen lig durumu: çevrimdışıyken Profil'deki lig satırı bununla gri görünür (YN-142) */
let lastLeague: LeagueState | null = null;
export function LeagueCard({ onOpen, offline = false }: { onOpen: () => void; offline?: boolean }) {
  const st = useNet((s) => s.status);
  const [lg, setLg] = useState<LeagueState | null>(lastLeague); const now = useNow(30_000);
  useEffect(() => { if (st === 'bağlı') void getNet()?.call('league.state', {}).then((r) => { lastLeague = r.league; setLg(r.league); }).catch(() => undefined); }, [st]);
  // çevrimdışı: satır kaybolmaz; son bilinen değer gri, Kamp'taki "Bağlanınca başlayacak" diliyle
  if (offline) return (
    <div className="card league-card off" data-testid="lig-cevrimdisi" aria-disabled="true">
      <span className="lg-tier" aria-hidden><Glyph e={lg ? TIER[lg.tier].icon : '🏆'} size={40} /></span>
      <span className="grow min0"><b>{lg ? `${TIER[lg.tier].name} Ligi · ${lg.rank}. sıra` : 'Haftalık lig'}</b>
        <span className="muted">{lg ? `${fmtNum(lg.points)} puan · son bilinen` : 'Sıran bağlanınca görünecek'}</span>
        <span className="lg-zone">Çevrimdışı · bağlanınca güncellenecek</span>
      </span>
    </div>
  );
  if (!lg) return null;
  const t = TIER[lg.tier]; const n = lg.group.length;
  const zone = lg.rank <= lg.promoteTop && lg.tier !== 'koklea' ? 'up' : lg.tier !== 'bronz' && lg.rank > Math.max(lg.promoteTop, n - lg.demoteBottom) ? 'down' : 'safe';
  // güvenli bölgede bu grubun gerçek sınırları (YN-086)
  const dropTxt = lg.tier === 'bronz' ? '' : lg.demoteBottom ? `son ${lg.demoteBottom} iner` : 'düşme yok';
  const safe = lg.tier === 'koklea' ? (lg.rank <= lg.promoteTop ? '🐚 Zirvedesin' : `Bu grupta ${dropTxt}`) : `Bu grupta ilk ${lg.promoteTop} çıkar${dropTxt ? `, ${dropTxt}` : ''}`;
  return (
    <button className={`card league-card z-${zone}`} onClick={onOpen}>
      <span className="lg-tier" aria-hidden><Glyph e={t.icon} size={40} /></span>
      <span className="grow min0"><b>{t.name} Ligi · {lg.rank}. sıra</b><span className="muted">{fmtNum(lg.points)} puan · {n} kişi · bitişe {fmtLeft(lg.endsAt - now)}</span>
        <span className="lg-zone"><Rich text={zone === 'up' ? '⬆️ Yükselme bölgesindesin' : zone === 'down' ? '⬇️ Düşme bölgesi: biraz gayret!' : safe} /></span>
      </span>
      <span aria-hidden>›</span>
    </button>
  );
}

export function LeagueScreen({ onBack }: { onBack: () => void }) {
  const me = useNet((s) => s.me);
  const [lg, setLg] = useState<LeagueState | null>(null); const now = useNow(30_000);
  useEffect(() => { void getNet()?.call('league.state', {}).then((r) => setLg(r.league)).catch(() => undefined); }, []);
  return (
    <div className="screen fade-in">
      <ScreenHead title="Haftalık lig" onBack={onBack} />
      <Online what="Lig">
        {!lg ? <Skeleton rows={5} /> : (() => { const n = lg.group.length; const downFrom = Math.max(lg.promoteTop, n - lg.demoteBottom); return (
          <div className="stack">
            <div className="card"><b><Glyph e={TIER[lg.tier].icon} size="1.2em" /> {TIER[lg.tier].name} Ligi</b><div className="muted" data-testid="lig-kural">Bitişe {fmtLeft(lg.endsAt - now)}. {leagueRuleText(lg.tier, n, lg.promoteTop, lg.demoteBottom)} Puan: bitirdiğin her bölüm 5 + 5 × yıldız (+ yarış derecesi); bitiremediğin koşu 1. Aynı bölüm haftada en çok {LEAGUE_FULL_RUNS_PER_LEVEL} kez tam puan yazar, sonraki her bitirişi {LEAGUE_REPLAY_POINTS} puan.</div></div>
            <ol className="league-list">
              {lg.group.map((p, i) => { const up = i < lg.promoteTop && lg.tier !== 'koklea'; const down = lg.tier !== 'bronz' && i >= downFrom; return (
                <li key={p.id} className={`${p.id === me?.id ? 'me ' : ''}${up ? 'up' : down ? 'down' : ''}`}>
                  <span className="rk">{i + 1}</span><OdiAvatar size={28} color={p.color} pid={p.id} /><span className="grow ellipsis">{p.name}{p.id === me?.id ? ' (sen)' : ''}</span><b>{fmtNum(p.points)}</b>
                </li>); })}
            </ol>
          </div>); })()}
      </Online>
    </div>
  );
}
