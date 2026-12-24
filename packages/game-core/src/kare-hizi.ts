import type Phaser from 'phaser';

/**
 * Kare hızı sınırı (2.1.2): bölüm saniyede en çok ~60 kare çizer.
 *
 * Neden: 90/120/144 Hz ekranlı telefonlarda (Redmi, Poco, Samsung A serisi) tarayıcı her ekran yenilemesinde bir kare ister; sınırsız
 * Phaser bölümü saniyede 120 kare çizmeye çalışıyordu. Orta/zayıf grafik işlemcili telefon buna yetişemeyince kareler düzensiz
 * geliyor, ekran takılarak ilerliyordu (oyuncu bildirimi, Redmi Note 15 Pro). iPhone'da uygulama içi web görünümü zaten 60'la sınırlı.
 *
 * Yöntem: önce ekranın yenileme hızı kestirilir, seyreltme yalnız yüksek yenilemeli ekranda yapılır. Phaser her yenilemede çağrılır ama
 * zaman damgası çağrının çalıştığı an (performance.now) olduğundan yoğun işlemcide ±10 ms oynar; her karede süreye bakan bir sınır 60 Hz
 * ekranda bile kare atlatıp anlık 30 kareye düşürüyordu (Phaser'ın kendi `fps.limit`'i de böyle; akicilik.mjs ölçümü). Burada:
 *  - son 24 yenileme aralığının ORTANCASIYLA ekran hızı kestirilir (oynama ve tek tük uzun kare kestirimi bozmaz),
 *  - ekran ~75 Hz'in altındaysa (60 Hz telefonlar, ya da telefon zaten yetişemiyor ve kareler uzamış) HİÇBİR kare atlanmaz,
 *  - üstündeyse geçen süre 16,67 ms'lik adımlarla biriktirilir, birikim bir adıma (yarım yenileme payıyla) ulaşınca çizilir: 120 Hz → her
 *    iki yenilemede bir (tam 60), 90 Hz → üçte iki, 144 Hz ve üstü → ortalama 60. Çizim bir yenilemeden uzun sürerse (8,3 ms'yi aşan kare) sonraki
 *    yenileme zaten 16,7 ms sonra gelir ve hemen çizilir: seyreltme telefonu 60'ın altına asla indirmez. Değişken yenilemeli ekranlarda
 *    (60↔120) kestirim yarım saniyede uyar.
 * Atlanan yenilemede Phaser'a hiç dokunulmaz: sonraki çizimin deltası iki yenilemeyi birlikte kapsar (simülasyon gerçek süreyle ilerler).
 */
const ORNEK = 24;
const EN_AZ_ORNEK = 8;
export const YUKSEK_HZ = 75;

export interface KareDurum { son: number; araliklar: number[]; i: number; birikim: number; hz: number; sayac: number }
const ADIM = 1000 / 60;
const ESIK_PAY = 0.45;
export const yeniKareDurum = (): KareDurum => ({ son: -1, araliklar: [], i: 0, birikim: 0, hz: 60, sayac: 0 });

function ortanca(a: number[]): number { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]!; }

/** saf karar: `time` anındaki ekran yenilemesinde kare çizilsin mi (durum yerinde güncellenir). Testler ekran hızlarını bununla benzetir. */
export function kareCizilsinMi(st: KareDurum, time: number): boolean {
  const d = st.son >= 0 ? time - st.son : 0;
  if (st.son >= 0) {
    // sekme gizliyken/uyurken geçen uzun boşluk ve saat geri sıçraması kestirime girmez
    if (d > 0 && d < 100) { if (st.araliklar.length < ORNEK) st.araliklar.push(d); else st.araliklar[st.i] = d; st.i = (st.i + 1) % ORNEK; }
  }
  st.son = time;
  // kestirim her 4 yenilemede bir (sıralama maliyeti)
  if (st.araliklar.length >= EN_AZ_ORNEK && (st.sayac++ & 3) === 0) st.hz = 1000 / ortanca(st.araliklar);
  if (st.araliklar.length < EN_AZ_ORNEK || st.hz < YUKSEK_HZ) { st.birikim = 0; return true; }
  st.birikim += Math.max(0, Math.min(d, 100)) / ADIM;
  // eşik: bir adımdan, yenileme aralığının %45'i kadar önce (120 Hz'de 0,775; 90 Hz'de 0,7; çok hızlıda ~1): oynamaya pay, fazla kare yok
  if (st.birikim < 1 - ESIK_PAY * Math.min(1, 1000 / st.hz / ADIM)) return false;
  // kalan (eksi de olabilir) korunur: 90/144 Hz'de ortalama tam 60; uzun karede birikim taşmaz
  st.birikim = Math.max(-0.5, Math.min(st.birikim - 1, 0.5));
  return true;
}

/**
 * Oyunun döngüsüne sınırı takar. Oyun açılmadan (postBoot) çağrılmalı: Phaser döngüyü başlatırken (`start`/`wake`) `step`'i bağlar,
 * örnek üzerindeki işlev o anda alınır. `fps.limit` verilmiş oyunda (harita, kamp) hiçbir şey yapmaz.
 */
export function kareSiniriTak(game: Phaser.Game): void {
  const loop = game.loop as Phaser.Core.TimeStep & { step: (time: number) => void; hasFpsLimit: boolean };
  if (!loop || loop.hasFpsLimit) return;
  // yalnız ölçüm aracı (tools/harness/akicilik.mjs --sinirsiz): aynı koşulda sınırlı/sınırsız karşılaştırma
  if ((globalThis as { __odiKareSiniriKapali?: boolean }).__odiKareSiniriKapali) return;
  const asil = loop.step;
  let st = yeniKareDurum();
  loop.step = function (this: Phaser.Core.TimeStep, time: number) {
    if (!kareCizilsinMi(st, time)) return;
    asil.call(this, time);
  };
  // uyku/sekme dönüşünde kestirim baştan (eski aralıklar karışmasın; ilk kareler hemen çizilir)
  const wake = loop.wake.bind(loop);
  loop.wake = (seamless?: boolean) => { st = yeniKareDurum(); wake(seamless); };
}
