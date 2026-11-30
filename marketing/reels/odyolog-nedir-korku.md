# Reels: "Odyolog nedir?" korku fragmanı (47 sn, 9:16)

Video: `marketing/reels/odyolog-nedir-korku.mp4`, Kapak: `marketing/reels/odyolog-nedir-korku-kapak.png` (1080×1920)
1080×1920, 30 kare/sn, H.264 High yuv420p + AAC 48 kHz stereo, faststart, -14,8 LUFS, gerçek tepe -1,8 dBTP.
Yayından önce paylaşılabilir: kapanış kartı "Çok yakında" der.

## Fikir
"Odyolog nedir?" sorumuza bir takipçimiz (`@yusufyigityucesoy_38`) korku filmi gibi bir cevap yazdı:
"İnsanları, sessiz kabinlere kapatıp karanlıkta gelen gizemli seslere tepki vermelerini bekliyorsun. düğmelere basıyor, bazen
kafalarına tuhaf cihazlar takıp dakikalarca sorguya çekiyorsun. 😱"
Video bu yorumu açılışta gösterir (Instagram yorum kartı gibi, metin birebir) ve yorumun her parçasını beş "bölüm"lük bir korku
fragmanına çevirir. Sonda ışıklar açılır: hepsi bir işitme testi. Ardından "Yorumun tercümesi" kartı her korku öğesini gerçek
adıyla eşler (paylaşılabilir, öğretici kare), ODİ kapanışı ve takipçiye teşekkür.
Yorumun ekran görüntüsü: `marketing/reels/kaynak/odyolog-nedir-korku-yorum.png` (kart bu görüntüden yeniden çizildi).

## Neden paylaşılır
- Ters köşe: 30 saniye boyunca gerçek bir korku fragmanı dili (gren, titrek ışık, kalp atışı, yaylı gıcırtısı), sonra beyaz patlama
  ve neşeli müzikle "Bu bir işitme testi". İzleyen sonunu görmek için kalır, ikinci izlemede ipuçlarını yakalar.
- Topluluk anı: takipçinin kendi yorumu açılışta, sonda adıyla teşekkür. Yorum yazanlar "benim yorumum da video olur mu" diye yazar.
- Meslek içi şaka: odyologlar ve öğrenciler kendi işlerini bu gözle hiç düşünmemişti; "Odyolog arkadaşını etiketle" çağrısı.
- Öğretici kare: "Yorumun tercümesi" (sessiz kabin = ses yalıtımlı odyometri kabini, gizemli sesler = saf ses odyometrisi,
  düğme = yanıt düğmesi, tuhaf cihaz = kulaklık ve timpanometri probu, sorgu = konuşma testi, karanlık = biz uydurduk).

## Sahne akışı
| Zaman (sn) | Sahne |
|---|---|
| 0.0 - 6.4 | Açılış: yorum kartı |
| 6.4 - 10.7 | Bölüm 1, Kabin |
| 10.7 - 15.6 | Bölüm 2, Karanlık |
| 15.6 - 19.6 | Bölüm 3, Düğme |
| 19.6 - 24.5 | Bölüm 4, Cihaz |
| 24.5 - 30.4 | Bölüm 5, Sorgu |
| 30.4 - 37.5 | Ters köşe: ışıklar açılır |
| 37.5 - 43.1 | Yorumun tercümesi |
| 43.1 - 47.0 | ODİ kapanışı |

## İçerik notları
- Yorum metni birebir (küçük harfle başlayan "düğmelere" dahil); kullanıcı adı ve kalp ekran görüntüsündeki gibi. Beğeni sayısı,
  tarih ya da başka bir yorum uydurulmadı. Profil fotoğrafı yerine Instagram'ın varsayılan gri silueti.
- Bipler gerçek odyometri frekansları (250, 500, 1000, 2000, 4000, 8000 Hz), darbeli saf ton biçiminde, sol ve sağ kanalda.
  Ses düzeyleri yumuşak (kulak tırmalamaz).
- Timpanometri: prob kulak kanalına yerleşir, basınç taraması +200 daPa'dan -400 daPa'ya (ekranda gösterge), prob tonu 226 Hz
  (yetişkinler için standart prob tonu). Prob ve kulaklık aynı anda takılmaz; bölüm 4 iki cihazı art arda gösterir.
- Konuşma testi: "Tekrar edin: masa" (iki heceli kelime listesi gibi), hasta tekrar eder.
- "Karanlık" tercümede açıkça şaka olarak düzeltilir: kabinde ışık açıktır.
- Gerçek kişi, fotoğraf, marka logosu yok. Hasta ve odyolog çizim; adları yok. Odyolog yalnız konuşma balonuyla görünür.
- Belge kuralı: şapkalı harf ve uzun tire kullanılmadı.

## Ses
Tamamen özgün sentez (`odyolog-nedir-korku_ses.py`, numpy): korku uğultusu (La1 + triton rengi, rüzgar), kapı çarpması, lamba vızıltısı,
darbeli saf tonlar, kalp atışı (karanlıktan sorgu sonuna hızlanır), düğme tıkı, servo, basınç pompası tıslaması + 226 Hz prob tonu,
kulaklık inişi ve metal çınlama, lamba gıcırtısı, hızlanan saat, interkom cızırtısı; ters köşede plak cızırtısı ve neşeli marimba döngüsü
(Do, Sol, La minör, Fa; 112 BPM), damga, satır pıtırtıları. Anlatıcı konuşurken müzik yumuşakça kısılır.
Anlatıcı: projenin onaylı erkek Türkçe sesi (Chatterbox Multilingual, MIT; sentetik referans `tools/reels/vo/ref-tr-erkek.wav`,
gerçek kişi klonu yok). Korku satırları ağır ve tok, hafif oda yankısıyla; interkom satırı telefon bandında; ters köşe satırları neşeli.

Whisper large-v3-turbo denetimi (satır satır, hata 0 olan çekimler seçildi):
| Satır | Metin | Tohum | Hata | Whisper |
|---|---|---|---|---|
| k0 | Odyolog nedir, diye sorduk. Bir takipçimiz şöyle cevap verdi. | 5 | 0.111 | ''Odiyolog nedir?'' diye sorduk. Bir takipçimiz şöyle cevap verdi. |
| k1 | Seni, sessiz bir kabine kapatırlar. | 1 | 0.0 | Seni sessiz bir kabine kapatırlar. |
| k2 | Karanlıkta, gizemli sesler gelir. | 3 | 0.0 | Karanlıkta gizemli sesler gelir. |
| k3 | Duyduğun an, düğmeye basacaksın. | 2 | 0.0 | Duyduğun an düğmeye basacaksın. |
| k4 | Sonra kafana, tuhaf bir cihaz takarlar. | 1 | 0.0 | Sonra kafana tuhaf bir cihaz takarlar. |
| i1 | Tekrar edin. Masa. | 1 | 0.0 | Tekrar edin. Masa. |
| k5 | Ve sorgu, dakikalarca sürer. | 2 | 0.0 | Ve sorgu, dakikalarca sürer. |
| t1 | Testiniz bitti! İşitmeniz gayet iyi. | 1 | 0.0 | Testiniz bitti, işitmeniz gayet iyi. |
| k6 | Korkma. Buna odyolog denir. | 6 | 0.0 | Korkma, buna odyolog denir. |
| k7 | Odyolog arkadaşını etiketle. | 1 | 0.0 | Odyolog arkadaşını etiketle. |

k0: tek fark Whisper'ın "Odyolog" kelimesini "Odiyolog" diye yazması; telaffuz doğru.

## Gönderi metni (Instagram / TikTok)
"Odyolog nedir?" diye sorduk, bir takipçimiz korku filmi senaryosu yazdı 😱

Sessiz kabin. Karanlıkta gelen sesler. Düğmeler. Kafaya takılan tuhaf cihazlar. Dakikalarca süren sorgu...
Sonuna kadar izle 👀

Fikir için teşekkürler @yusufyigityucesoy_38 💜
Sen ilk işitme testinde ne hissetmiştin? Odyolog arkadaşını etiketle 👇

#odyoloji #odyolog #işitmetesti #odyometri #işitme #kulak #odyolojiöğrencisi #korkufilmi #tersköşe #odisesinyolu

Kısa seçenek (TikTok / hikaye): Odyolog nedir? Bir takipçimize göre: korku filmi 😱 Sonunu izle 👀 #odyoloji #odyolog #işitmetesti

Paylaşım önerisi: akşam 21.00 ile 23.00 arası (korku içeriği gece daha çok izlenir) ya da bir cuma akşamı. Takipçiyi gönderide etiketle ve
orijinal yorumuna "Senin yorumun video oldu 🎬" diye yanıt ver (bildirim gider, paylaşma ihtimali artar). Kapak karesi: yorum kartı.
Videodaki tüm anlatım ekranda da yazılı (sessiz izleyen kaçırmaz).

## Yeniden üretmek (kökten; 2026-11-20 Windows'ta böyle üretildi)
```
# anlatıcı (venv: torch 2.6.0+cpu, chatterbox-tts 0.1.7; tools/voice/ortam-kur.sh ile aynı paketler)
HF_HOME=E:/odi-ses/hf E:/odi-ses/venv/Scripts/python.exe tools/reels/odyolog-nedir-korku_vo.py
# görüntü (Chrome ya da Playwright Chromium; ffmpeg yolu FFMPEG ile)
PLAYWRIGHT_CHROMIUM="C:/Program Files/Google/Chrome/Application/chrome.exe" FFMPEG=<ffmpeg.exe> node tools/reels/odyolog-nedir-korku.mjs --video
# ses + birleştirme → marketing/reels/odyolog-nedir-korku.mp4 ve -kapak.png
python tools/reels/odyolog-nedir-korku_ses.py
```
Sahneler: `tools/reels/odyolog-nedir-korku.html` (DOM + SVG, sanal zaman). Zaman ve olaylar: `odyolog-nedir-korku.mjs` (tek kaynak,
`--zaman` ile yazdırır). Anlatıcı metinleri: `tools/reels/vo/odyolog-nedir-korku/metin.json`.
