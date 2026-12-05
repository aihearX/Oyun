# ODİ 2.0 planı

## Bağlam

20 günlük simülasyonda iki sorun çıktı. Günde 30 dakika oynayan biri 40 bölümü 3. günde bitiriyor (40 bölüm yaklaşık 69 dakika). Kamp da kısa: 5.000 TL harcayan oyuncu kampı 2 günde en üst seviyeye çıkarıyor, parasının çoğu boşa gidiyor. Ayrıca bina gücü Sv 15'te duruyor ve hiçbir yükseltme "+güç" olarak görünmüyor.

Sahibin isteği: büyük bir 2.0 güncellemesi.
- Kamp aylar süren, giderek pahalanan ve uzayan bir büyüme olmalı (base-builder türü).
- Her yükseltme gözle görülür fark yaratmalı.
- 40. bölümden sonra da büyümek için güçlü sebepler olmalı.
- Takım çalışması derinleşmeli ve herkesin birlikte savaştığı ortak bir düşman olmalı.
- Hikâye zenginleşmeli.
- Para ödeyen 2-3 kat hızlı büyümeli.

### Sahip kararları (05.12.2026)

1. **Güç her yerde sayılır.** Karar 29 ("para ile güç satılmaz") kaldırılır, yerine karar 56 yazılır. Rekabet adil kalsın diye eşleştirme ve lig grupları güce göre yapılır.
2. **Bitirme süresi:** Günde 30 dakika oynayan parasız oyuncu kampı yaklaşık 9 ayda bitirir. Düzenli ödeyen 3-4,5 ayda bitirir.
3. **İkinci yolculuk 2.1'e kalır.** 2.0'da Günün Bölümü, Zor Yol, yıldız kapıları ve hikâye finali olur.

## Hedef ölçüler

Hepsi `tools/ekonomi` simülasyonuyla doğrulanır; ölçülmeden gönderilmez.

| Ölçü | Hedef |
|---|---|
| Parasız, 30 dk/gün: kamp tamamı ve en yüksek güç | 250-290 gün |
| Düzenli ödeyen (Gelişim Kartı ve ayda bir paket, yaklaşık 250 TL/ay) | 2-3 kat hızlı (90-135 gün) |
| 5.000 TL tek seferde | En az 6-8 hafta (zaman ve kamp seviyesi kapıları), artık 2 gün değil |
| İlk 7 gün | Her oturumda en az 1 yükseltme |
| İlk 30 gün | Her gün en az 1 yükseltme |
| Her yükseltme | Görünür "+Güç" sayısı ve görsel değişim |

## 1. Kamp 2.0: ilerleme omurgası

**Seviyeler ve maliyet**
- Bütün binalar 30 seviyeye çıkar: 12 bina × 30 seviye.
- Güç tavanı (`CAMP_POWER_LEVEL = 15`) kalkar. Etkiler 30'a kadar büyür; değerler yeniden dengelenir.
- Yeni maliyet eğrisi (`packages/shared/src/social.ts` `buildCost`):
  - Sv 1-10: dakikalar ve saatler.
  - Sv 11-20: saatler ve 1 gün.
  - Sv 21-30: 1-4 gün.
  - Jeton ve süre her seviyede yaklaşık 1,2-1,3 kat artar. Kesin katsayılar simülasyonla bulunur.

**Malzemeler.** Whiteout türünde çok kaynaklı büyüme için iki yeni malzeme gelir:
- **Ses Taşı:** Sv 11 ve üstünde gerekir. Kaynaklar: depo yanında yeni "Taş Ocağı" üretimi, bölüm tekrarı (günlük sınırlı), Günün Bölümü, etkinlikler, paketler.
- **Işık Özü:** Sv 21 ve üstünde gerekir. Kaynaklar: ortak düşman, takım mağazası, Zor Yol, paketler.

**İkinci usta.** Aynı anda ikinci inşaat kuyruğu açılır. Gelişim Kartı ile kalıcıdır; parasız oyuncu takım etkinliklerinden süreli kazanır. Paranın en temiz hızlandırıcısı budur.

**Güç puanı.**
- Toplam güç = bina + araştırma + yoldaşlar.
- HUD'da güç çubuğu, her yükseltmede uçan "+N Güç".
- Her 1.000 güçte kutlama.
- Profilde ve takımda güç gösterilir.
- Mevcut `RANK_RULES.power` yeni formüle geçer.

**Görsel kademeler.** Mevcut 7 kademe (`tierOf`, `packages/game-core/src/camp/layout.ts`) kalır. Sv 26-30 için yeni "Işık" kademesi eklenir ve `buildings.ts` / `buildings2.ts` çizimleri 30'a uzar. `tools/harness/kamp-sheet.mjs` piksel farkı kuralı yeni seviyelere de uygulanır.

**Araştırma (Laboratuvar).**
- Üç dal: Ekonomi, Koruma, Takım. Her dalda yaklaşık 12 düğüm, her düğümün seviyeleri var.
- Ayrı ve uzun süreli kuyruk.
- Kristal ve hızlandırıcıyla hızlanır.

**Yoldaşlar.** `packages/content/src/companions.ts` içindeki 6 ses yoldaşı (şu an hiç kullanılmıyor) canlanır.
- Sabit kaynaklardan parça toplanır; yıldız ve seviye atlanır.
- Bölümde pasif etki verir, güce katkı sağlar.
- Şans kutusu yok, içerikler önceden yazılı.

**Kamp seviyesi ve hikâye.** Kamp seviyesi 30'dan 50'ye çıkar (`kamp-seviye.ts`). Yeni araziler ve ödüller gelir; kamp hikâyesi 11-30. bölümler bu seviyelere bağlanır.

**Mevcut oyuncular.** Seviyeleri korunur. Tek seferlik "2.0 hoş geldin" hediyesi verilir: malzeme ve 7 günlük ikinci usta. Kalıcı bir sıralı migration ile kurulur (`apps/server/src/migrations.ts`).

## 2. Takım 2.0

**Takım seviyesi işe yarar.** Üye sınırını, teknoloji kademelerini ve takım mağazası raflarını açar (`teamextra.ts` `teamLevel`).

**Takım Puanı ve Takım Mağazası.**
- Takım Puanı yardım, bağış, etkinlik ve ortak düşman katkısıyla kazanılır; parayla alınmaz.
- Mağazada malzeme, yoldaş parçası, hızlandırıcı, süs ve süreli ikinci usta bulunur.

**Teknoloji 2.0** (`TEAM_TECH`).
- 6 teknoloji 12'ye, 10 seviye 20'ye çıkar.
- Kademeler takım seviyesine bağlanır.
- Yeni teknolojiler: malzeme üretimi, ortak düşman hasarı, araştırma hızı, yardım değeri.

**Ortak düşman: Büyük Sessizlik.** Sunucu geneli, haftalık.
- Bütün oyuncular tek can havuzuna vurur. Hasar oyundan ve güçten gelir.
- Sunucu kademelerine ulaşıldıkça herkes ödül alır.
- Takım ve kişi katkı sıralamaları tutulur.
- Hafta içinde Büyük Sessizlik'in "Bekçileri"ne karşı takım rallileri yapılır. Ralli altyapısı (`events/rally.ts`) yeniden kullanılır.
- Yeni tablolar sunucu geneli tutulur (mevcut baskın tablosu takım başına).

**Kalıcı Kulak Haritası** (bölge savaşı 2.0, `war.ts`).
- 12 bölgenin sahipliği kalıcı olur ve her bölge bir takım bonusu verir.
- Haftalık kuşatma penceresi açılır.
- Yeni takımlara 2 hafta koruma verilir.
- Roller eklenir: Keşifçi, Koruyucu, Haberci (`docs/03` tasarımı).

**Adil eşleştirme.** Düello ve takım yarışı güce göre eşleşir; lig grupları güç bandına göre kurulur.

**Yardımlaşma.**
- İnşaat yardımının değeri seviyeyle ölçeklenir.
- Takım arkadaşından malzeme istenebilir (günlük sınırlı).
- Ortak takım yapısı "Işık Kulesi": herkes katkı verir, bütün takıma bonus sağlar.
- Takım hedefleri ve günlük görevler yeni ölçütlerle genişler.

## 3. Bölümler: 40'tan sonra devam

- **Günün Bölümü.** Mevcut Meydan Okuma (`events/challenge.ts`) herkese açık günlük bölüme dönüşür. 40 planın tamamından tohumlu üretilir; ödülü malzemedir.
- **Zor Yol.** 40 bölüm, kullanılmayan değiştiricilerle yeniden oynanır: tek-can, ayna, ters-yerçekimi, cihaz-kapalı (`modifiers.ts`, `curve.ts` `knobsFor` bonus). Yıldızları ayrıdır, Işık Özü verir. Kayıt ayrı tutulur (`level_best` için mod sütunu, migration).
- **Yıldız kapıları.** Normal yolda bölge geçişleri yıldız ister; Zor Yol bölgeleri de yıldızla açılır (`meta/src/unlocks.ts`).
- **Bölüm tekrarı ödülü.** Tekrar oynamak Ses Taşı getirir, günlük sınırla.

## 4. Hikâye

**Perde 1 (mevcut 40 bölüm).**
- Her bölüm sonuna seslendirilmiş bir "ses anısı" cümlesi gelir (`docs/02` §6 tasarımı).
- Eksik bölüm girişleri tamamlanır.
- Gerçek final sahnesi eklenir (YN-129): ninni beyne ulaşır, ama Büyük Sessizlik dağılmaz, kampa ve takımlara yönelir.

**Perde 2 (kamp ve takım).**
- Büyük Sessizlik geri döner.
- Kamp hikâyesi 11-30 eklenir. Tüy Dede ve yoldaşlar karakterleşir.
- 6 Bekçi gelir; her biri bir işitme sorununu temsil eder ve eğitici olur: gürültü, çınlama, serumen, yankı, basınç, ilaç. Metinler sizin tıbbi onayınızla.

**Perde 3 tohumu.** Denge Yolu (2.1) için ipucu.

**Metin ve ses.** Metinler `apps/web/src/ftue/script.ts` içine yazılır, ses `node tools/voice/generate.mjs` ile üretilir. Kurallar: "Koklea" adı, uzun tire yok, sabit ve önceden yazılı ödüller.

## 5. Para 2.0 (2-3 kat hız)

- **Gelişim Kartı (aylık).** İkinci usta, günlük kristal ve malzeme, ücretsiz ve ücretli ödül yolu. Yol görevlerle ilerler; şans yok.
- **Yeni paketler.** Malzeme paketleri, yoldaş parça paketleri (sabit içerik) ve kilometre taşı paketleri (Merkez 10/15/20 açılınca bir kez).
- **Mevcut paketler.** Kristal ve jeton paketleri yeni ekonomiye göre dengelenir (`SHOP`).
- **Mağaza ürünleri.** Yeni ürünler App Store Connect ve Play Console'da açılır. Bu adım sizin onayınızla yapılır.
- **Etik.** Korunanlar: şans kutusu yok, sahte süre ve sahte kıtlık yok, ödüller önceden görünür. Kitle çocukları da içerdiği için 30.11'de kaldırılan aylık harcama sınırının ebeveyn onaylı bir biçimde geri gelmesini öneririm; karar sizde.

## 6. Uyumluluk ve sürüm

- Uygulama sürümü 2.0.0: `apps/mobile/app.json` ve paketlerin `package.json` dosyaları.
- `CAMP_V = 4`. 1.3 istemcileri bozulmaz; yeni alanlar isteğe bağlı ve yalnız eklemedir.
- `PROTOCOL_VERSION` değişmez.
- Sunucuda migration'lar yalnız sona eklenir. Her yeni tablo `VERI_SINIFI`'na (`account-veri.ts`) yazılır.
- Karar 56 ve yeni kurallar `docs/yonetim/durum.md` içine işlenir.
- `pay-to-win.test.ts` yeni kurala göre yeniden yazılır.
- Mağaza onayından sonra sunucuda `ODI_SON_SURUM_IOS` ve `ODI_SON_SURUM_ANDROID` 2.0.0 yapılır.

## 7. Aşamalar

Her aşama ayrı commit'lerle ilerler ve testler yeşil kalır; push yalnız istenirse yapılır.

| # | Aşama | Kapsam |
|---|---|---|
| A | Ekonomi çekirdeği | Formüller, 30 seviye, malzemeler, ikinci usta, güç puanı, migration, simülasyon hedefleri |
| B | Kamp ekranı | Güç çubuğu, "+Güç" animasyonu, malzeme gösterimi, Sv 26-30 çizimleri, kutlamalar |
| C | Araştırma ve Yoldaşlar | Sunucu, içerik, ekranlar |
| D | Takım 2.0 çekirdeği | Takım seviyesi, Takım Puanı, Takım Mağazası, Teknoloji 2.0, yardım ve malzeme isteği, Işık Kulesi |
| E | Ortak düşman ve harita | Büyük Sessizlik, Bekçi rallileri, kalıcı Kulak Haritası, roller, güce göre eşleştirme |
| F | Bölümler | Günün Bölümü, Zor Yol, yıldız kapıları, tekrar ödülü |
| G | Hikâye | Ses anıları, final, kamp hikâyesi 11-30, Bekçiler, seslendirme |
| H | Mağaza 2.0 | Gelişim Kartı, paketler, mağaza ürünleri (onayla) |
| I | Doğrulama ve sürüm | Simülasyon (0 / 200 / 5.000 TL, 30 dk/gün, 270 gün), testler, e2e, cihazda deneme, 2.0.0 derlemeleri. Mağazaya gönderim onayla |

### Durum (05.12.2026)

A-H bitti. Mağaza ürünleri sahibin onayıyla açıldı:

| Ürün | Tür | TL | App Store | Google Play |
|---|---|---|---|---|
| odi.gelisim (Gelişim Kartı) | yenilenmeyen abonelik, 30 gün | 149,99 | Ready to Submit | Etkin |
| odi.malzeme.1 (Malzeme Kesesi) | tüketilebilir | 49,99 | Ready to Submit | Etkin |
| odi.malzeme.2 (Malzeme Sandığı) | tüketilebilir | 99,99 | Ready to Submit | Etkin |
| odi.yoldas (Yoldaş Paketi) | tüketilebilir | 79,99 | Ready to Submit | Etkin |

- 2.0 ürünleri yalnız campV ≥ 4 istemciye listelenir (`shop.list`); 1.3 istemcisi görmez.
- Mağazadaki adillik metni karar 56'ya göre yeniden yazıldı ("Nasıl adil kalır?"): bölüm, yıldız ve lig puanı satılmaz; kamp gücü savaşta, baskında, Büyük Sessizlik'te ve güç sıralamasında sayılır; güç etkisi en çok yaklaşık 1,7 kat.
- İnceleme görüntüleri: `node tools/harness/vitrin.mjs --only magaza --boyut ios69` (iap-inceleme/).
- Sürüm 2.0.0; App Store sürüm kaydı, Yenilikler ve inceleme notu hazır. Play sürüm notu: Desktop\ODI Android\surum-2.0.0-notu.txt.

## Doğrulama

- **Simülasyon:** `tools/ekonomi/simule.mjs` ve `bitir.mjs` yeni sistemleri okur (malzemeler, ikinci usta, araştırma, yoldaşlar, satın alma profilleri). Hedef tablosu `docs/yonetim/ekonomi-olcum.md` içine yazılır.
- **Testler:** Bütün vitest testleri (`npm test`). Yeni testler: maliyet eğrisi, migration, ortak düşman (sunucu geneli can havuzu, bir kez ödül), Takım Mağazası (parayla alınamaz), Zor Yol kayıtları, eşleştirme.
- **E2E:** `tools/harness/{camp-e2e,events-e2e,social-e2e}.mjs`.
- **Görsel:** `tools/harness/kamp-sheet.mjs` ile Sv 1-30 arasında her seviye görünür biçimde farklı olmalı.
- **Uygulamada deneme:** Tarayıcı önizlemesi ve TestFlight derlemesi.
