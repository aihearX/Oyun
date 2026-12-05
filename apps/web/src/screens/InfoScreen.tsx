import { CALENDAR, DAILY_CHEST_BASE, LUCKY_NOTE, MAX_STREAK_SHIELDS, DUPLICATE_VALUE, TREASURES, TIER_REWARD } from '@odi/content';
import { LEAGUE_FULL_RUNS_PER_LEVEL, LEAGUE_REPLAY_POINTS, LOCAL_JETON_CARRY_MAX, LOCAL_JETON_DAILY_MAX, MAGAZA_HEDIYE, RAHAT, USTA, ustaOdulMetni } from '@odi/shared';
import { RewardChips, ScreenHead } from '../ui/bits';
import { Glyph } from '../ui/art';

const tr = (n: number) => n.toLocaleString('tr-TR');

/** Ödüller nasıl çalışır: tüm ihtimaller ve içerikler açıkça. Gizli olasılık yok, para yok. */
export function InfoScreen({ onBack }: { onBack: () => void }) {
  return (
    <div className="screen fade-in">
      <ScreenHead title="Ödüller nasıl çalışır?" onBack={onBack} />
      {/* günlük yerel ödül sınırı (YN-269, OT-rekabetci-54): sayılan, sayılmayan, yenilenme ve dolunca ne olduğu; sınır sunucuda (apps/server/src/wallet.ts) */}
      <div className="card info" data-testid="bilgi-gunluk-sinir">
        <h2><Glyph e="🪙" size="1.1em" /> Günlük ödül jetonu sınırı</h2>
        <p><b>Sayılanlar:</b> hazine, başarım, günlük görev, günlük sandık, giriş takvimi ve Şanslı Nota jetonu (zaten sahip olduğun şeyin jeton karşılığı da). Bunlardan günde en çok <b>{tr(LOCAL_JETON_DAILY_MAX)} jeton</b> hesabına geçer. Bugün ne kadarının geçtiği Bugün sekmesinde yazar.</p>
        <p><b>Sınır dolunca:</b> o gün sınırı aşan jeton kaybolmaz, <b>bekleyen ödül</b> olarak sonraki güne geçer; XP, kart ve kozmetik hemen verilir. Ertesi gün oyunu açınca (internete bağlıyken) önce bekleyen ödül hesabına geçer; o gün de en çok {tr(LOCAL_JETON_DAILY_MAX)} jeton geçer, kalanı bir sonraki güne bekler. Bekleyen ödül en çok <b>{tr(LOCAL_JETON_CARRY_MAX)} jeton</b> olabilir (iki günlük sınır); bekleyen doluyken sınırı aşan jeton eklenmez. Kaç jetonun beklediği sonuçta, hazine penceresinde ve Bugün sekmesinde yazar.</p>
        <p><b>Yenilenme:</b> sınır Türkiye saatiyle gece yarısı (İstanbul günü) yenilenir. Çevrimdışı kazandığın ödül, sunucuya ulaştığı günün sınırına sayılır.</p>
        <p><b>Sayılmayanlar:</b> bölümde topladığın jeton (bölüm sonunda sunucu verir), takım hediyesi ve takım hedefi ödülü, Ödül kutusundan alınanlar, Kamp Görevleri ve yardım jetonları. Bunları sunucu kendisi hesaplar.</p>
        <p className="muted">Sınır, değiştirilmiş bir uygulamanın hesaba sınırsız jeton yazmasını önlemek için var. Satın alınarak aşılmaz.</p>
      </div>
      <div className="card info">
        <h2><Glyph e="🍀" size="1.1em" /> Şanslı Nota</h2>
        <p>Her bölüme girişte <b>%{Math.round(LUCKY_NOTE.chance * 100)}</b> ihtimalle bir Şanslı Nota çıkar ve bölüm başında haber verilir. Yolun ortasındaki bir jetonun üstünde parlar; toplarsan sonuçta bonus alırsın:</p>
        <RewardChips items={LUCKY_NOTE.reward} small />
        <p className="muted">Satın alınamaz, para ile hiçbir ilgisi yoktur. İhtimal herkes için aynıdır.</p>
      </div>
      <div className="card info">
        <h2><Glyph e="🎁" size="1.1em" /> Günlük sandık</h2>
        <p>Günün 3 görevi bitince açılır. İçeriği sandıkta önceden yazılıdır, rastgele değildir:</p>
        <RewardChips items={DAILY_CHEST_BASE} small />
        <p className="muted">+ ulaştığın biyomlardan sıradaki "sandık kartı" (kalmadıysa 30 jeton). Görevler her gün tarihe göre seçilir; aynı gün herkes aynı görevleri görür.</p>
      </div>
      <div className="card info" data-testid="bilgi-magaza-hediye">
        <h2><Glyph e="💎" size="1.1em" /> Günlük mağaza hediyesi</h2>
        <p>Mağazaya girince {MAGAZA_HEDIYE.bekleSn} saniye sonra <b>{MAGAZA_HEDIYE.kristal} kristal</b> hesabına geçer. Günde bir kez verilir (Türkiye saatiyle gece yarısı yenilenir); bir şey satın alman gerekmez.</p>
      </div>
      <div className="card info">
        <h2><Glyph e="📅" size="1.1em" /> Giriş takvimi ve seri</h2>
        <p>Her gün uğradığında serin bir artar ve takvimde bir gün ilerlersin. 7. günden sonra takvim baştan başlar.</p>
        <div className="info-cal">{CALENDAR.map((c) => <div key={c.day} className="row"><b className="w3">{c.day}. gün</b><RewardChips items={c.reward} small /></div>)}</div>
        <p><b><Glyph e="🛡️" size="1.2em" /> Seri koruyucu:</b> günlük sandıktan ve takvimin 4. gününden gelir, en fazla {MAX_STREAK_SHIELDS} tane birikir. Bir günü kaçırırsan bir koruyucu harcanır ve serin korunur (kaçırılan gün sayılmaz). Koruyucu yoksa seri 1'den başlar; dert değil.</p>
      </div>
      <div className="card info">
        <h2><Glyph e="🗺️" size="1.1em" /> Harita hazineleri</h2>
        <p>Bu bölümleri ilk kez bitirince açılır: {TREASURES.map((t) => t.level).join(', ')}. İçerikleri haritada görünür.</p>
      </div>
      <div className="card info" data-testid="bilgi-lig">
        <h2><Glyph e="🏅" size="1.1em" /> Haftalık lig puanı</h2>
        <p>Bitirdiğin her bölüm <b>5 + 5 × yıldız</b> lig puanı yazar; canlı yarışta derecen de eklenir (1. 30, 2. 15, 3. 8, diğer bitirenler 3). Bitiremediğin koşu 1 puandır.</p>
        <p><b>Tekrar sınırı:</b> aynı bölüm bir lig haftasında en çok <b>{LEAGUE_FULL_RUNS_PER_LEVEL} kez</b> tam puan yazar; o bölümü sonra yeniden bitirirsen (yarışta da) her seferinde <b>{LEAGUE_REPLAY_POINTS} puan</b> alırsın. Yeni haftada sayaç sıfırlanır. Böylece lig, en kolay bölümü üst üste oynayanı değil, farklı bölümlerde iyi oynayanı öne çıkarır.</p>
        <p data-testid="bilgi-rahat"><b>Rahat deneme:</b> bir canavar bölümünde üst üste {RAHAT.afterFails} kez kaybedersen kayıp ekranı Rahat denemeyi önerir (canavar %{Math.round((1 - RAHAT.slow) * 100)} yavaş, {RAHAT.extraLives} can fazla). Her seferinde sen seçersin, ücretsizdir ve satılmaz. Rahat deneme en çok {RAHAT.maxStars} yıldız verir; lig, düello ve takım puanı yazmaz. Yıldızını sonra normal denemeyle yükseltebilirsin.</p>
        <p className="muted">Lig puanı satın alınamaz; puanı sunucu hesaplar.</p>
      </div>
      <div className="card info" data-testid="bilgi-usta">
        <h2><Glyph e="🏅" size="1.1em" /> Usta Sandığı: puanların kampa katkısı</h2>
        <p><b>Haftalık ödüller:</b> bu haftanın lig puanı eşikleri geçtikçe çantana kendiliğinden hızlandırıcı girer (her eşik haftada bir kez):</p>
        <div className="info-cal">{USTA.esikler.map((e) => <div key={e.need} className="row"><b className="w3">{tr(e.need)} puan</b><span>{ustaOdulMetni(e)}</span></div>)}</div>
        <p><b>Lig kademesi:</b> inşaatlar Gümüş Ligi'nde %{USTA.ligIndirim.gumus}, Altın'da %{USTA.ligIndirim.altin}, Koklea'da %{USTA.ligIndirim.koklea} kısa sürer (Bronz'da indirim yok). İndirim inşaat başlarken o anki ligine göre uygulanır, takımının Hızlı İnşaat teknolojisine eklenir.</p>
        <p><b>Bölüm rekoru:</b> bir bölümde kendi en iyi puanını geçersen +{USTA.rekorXp} Kamp XP (günde en çok {USTA.rekorGunluk} rekor).</p>
        <p className="muted">Puanlar kampa yardım eder. Lig puanı yalnız bölümlerden gelir; kampının gücü (binalar, araştırma, yoldaşlar) güç sıralamasında, savaşta, baskında ve Büyük Sessizlik'te sayılır. Rahat deneme lig puanı yazmadığı için bu ödülleri vermez.</p>
      </div>
      <div className="card info">
        <h2><Glyph e="🏆" size="1.1em" /> Başarımlar</h2>
        <div className="info-cal">
          <div className="row"><b className="w3">Bronz</b><RewardChips items={TIER_REWARD[1]} small /></div>
          <div className="row"><b className="w3">Gümüş</b><RewardChips items={TIER_REWARD[2]} small /></div>
          <div className="row"><b className="w3">Altın</b><RewardChips items={TIER_REWARD[3]} small /></div>
        </div>
        <p className="muted">Zaten sahip olduğun bir şey yeniden gelirse karşılığı jetondur: kozmetik {DUPLICATE_VALUE.kozmetik}, kart {DUPLICATE_VALUE.kart}, fazla koruyucu {DUPLICATE_VALUE.koruyucu} jeton.</p>
      </div>
    </div>
  );
}
