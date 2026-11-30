# Oyunu bitirme ölçümü: para harcamayan oyuncu (30.11.2026)

Soru: para harcamayan bir oyuncu ODİ'yi "her açıdan" ne kadar sürede bitirir? Kampta teknik olarak tamamlanamayan bir kısım,
darboğaz, hiç geçilemeyen ya da uzun süre takılınan bir yer var mı?

- Komut: `node tools/ekonomi/bitir.mjs` (tablolar stdout'a), `--belge` (aşağıdaki tabloları bu dosyaya yazar), `--gun N` (sınır, varsayılan 1.500).
  Oyun kodunu değiştirmez (`--maliyet`, `--hikaye10`: yalnız simülasyonda öneri denemesi). `tools/ekonomi/simule.mjs` (14 günlük ölçüm, [ekonomi-olcum.md](ekonomi-olcum.md)) ile aynı formülleri ve aynı
  insan modeli ölçümünü (`insan-olcum.json`, docs/12 bitirme oranları) kullanır, oyuncu her ölçütü bitirene kadar gün gün yürür.
- 1.3.0 dahil: Usta Sandığı (haftalık lig puanı eşikleri), lig kademesi inşaat indirimi, bölüm rekoru Kamp XP'si, günlük mağaza
  kristali (25), kristalle inşaat bitirme, Kütüphane okuma köşesi XP'si, Vaka Defteri tekrarları.
- "Her açıdan bitirmek": 40 bölüm, 40 bölümde 3 yıldız, tüm binalar en üst seviyede (274 inşaat), Kamp Sv 30, Kampın Hikayesi
  10/10, Vaka Defteri 32 vaka ve 96 yıldız, kamp başarı basamakları, başarımlar, 50 kart, parasız kozmetikler, tüm süs türleri,
  11 yetenek.

## Profiller

| Profil | Oturum | Bölüm süresi / oturum | Not |
|---|---|---|---|
| Az oynayan | günde 1 (19:00) | 8 dk | takımsız, en çok Gümüş lig |
| Orta | günde 3 (08, 13, 20) | 8 dk | takımsız, en çok Altın lig |
| Çok oynayan | günde 6 | 8 dk | takımsız, Koklea lig |
| Takımlı orta | günde 3 | 8 dk | 10 kişilik takım (ekonomi-olcum.md varsayımları) |
| Zayıf oyuncu | günde 3 | 8 dk | bölüm bitirme olasılığı karesi, canavar %12, yıldız olasılığı yarı |
| Haftada 3 gün | Çar, Cmt, Paz; 2 oturum | 8 dk | takımsız |
| Uzun oynayan | günde 3 | 30 dk | takımsız |
| Orta, kristal harcamaz | günde 3 | 8 dk | kristal hiç kullanılmaz (karşılaştırma) |
| Orta, ilk gün 3 paket | günde 3 | 8 dk | karşılaştırma: Başlangıç + Kamp Kurucu + Sezon Kartı (269,97 TL; 150.000 jeton) |

## 1. Uygulanan değişiklikler (30.11.2026)

İlk ölçümden sonra (tablolar aşağıda bugünkü kodla):

| Değişiklik | Yer | Etki (orta profil) |
|---|---|---|
| Seri Bekçisi: çanta doluyken jetona dönen koruyucu da sayılır | `meta/rewards.ts` (9b52b92) | hiç gün kaçırmayan oyuncu Altın kademeye ulaşır (önce Bronz'da kalıyordu) |
| Mağazada jeton: paketlere jeton, dört jeton paketi | `SHOP` (9b52b92) | jeton satın alınabilir; takım teknolojisine bağışlanamaz |
| Sv 16-25 bina bedeli: her seviye Sv 15 bedelinin +%15'i yerine +%5'i | `buildCost` | tüm binalar 357 → 301. gün; toplam bedel 3.319.335 → 2.657.557 jeton |
| Kampın Hikayesi 10: Merkez Sv 8 → 7, Klinik Sv 7 → 6 | `kamp-gorev.ts` | 10. bölüm 33 → 24. gün; 9. bölümden sonraki bekleme 24 → 15 gün |

Ölçülüp seçilmeyenler (`--maliyet b`: Sv 16+ hep Sv 15 bedeli, 273. gün; `c`: %80 ve +%5, 271. gün; Hikaye 10 Merkez 6 / Klinik 6:
17. gün): Sv 16-25 yine bir hedef kalsın, 10. bölüm "Büyük Kamp" adına uygun bir son adım olsun diye orta seçenekler alındı.
Eski kural: `node tools/ekonomi/bitir.mjs --maliyet eski --hikaye10 8,7`.

## 2. Bulgular (bugünkü kod)

1. **Oyun bitiyor; hiçbir profilde kalıcı kilit yok.** Para harcamayan oyuncu her şeyi (aşağıdaki 3. maddedeki tasarım gereği
   olanlar dışında) bitiriyor: günde 3 oturum ~10 ay (301. gün), günde 6 oturum ~8 ay, uzun oynayan ~7 ay, takımlı ~9 ay,
   zayıf oyuncu ~10 ay, günde 1 oturum ~17 ay, haftada 3 gün oynayanda binalar 762. gün (~25 ay).
2. **Uzun kuyruğun tamamı kamp binaları ve sebebi jeton.** Bölümler 1-13 günde, hikaye 9-73 günde, Vaka Defteri 11-28 günde,
   Kamp Sv 30 32-147 günde bitiyor. Geriye yalnız binalar kalıyor:
   - 274 inşaat 2.657.557 jeton istiyor; %64'ü Sv 16-25 arasında (Sv 25'te bina başı 20.595, Merkez 28.833 jeton). Bina gücü
     Sv 15'te tavan yapıyor (`CAMP_POWER_LEVEL`): son aylar görünüm, unvan ve rozet için.
   - İnşaatçı zamanın %80-93'ünde **jeton yüzünden boş**; süre darboğaz değil (dolu %6-19).
   - Kristal sonucu değiştirmiyor ("kristal harcamaz" profili de 301. gün): kristal süreyi kısaltır, jeton vermez. Para harcayan
     oyuncuyu yalnız jeton hızlandırır: ilk gün 269,97 TL'lik üç paket (150.000 jeton) bitişi 301 → 262. güne çekiyor.
   - 91-180. günlerde oynanan günlerin üçte birinde, sonrasında yaklaşık üçte birinde inşaat başlatılamıyor (orta profil 31/90 ve
     45/121). Sıradaki bina en çok 2-4 günlük gelir (haftada 3 gün oynayanda 7 gün); en uzun inşaatsız seri 1-3 gün. "Duvar" yok,
     ikinci yarıda tempo iki günde bir bina.
   - Gelirin %55-89'u depodan, %9-42'si bölüm tekrarından geliyor. Günde bir kez giren oyuncu depoyu taşırdığı için en yavaş.
3. **Teknik olarak tamamlanamayanlar** (tasarım gereği, kodla doğrulandı):
   - **Takımsız oyuncu:** Yardımsever Komşu ve Konsey Üyesi kamp başarı basamakları (takım şartı) 0/3 kalır. Takım başarısı
     olarak bırakıldı (takıma katılma teşviki); hikayede takımsız "ya da" yolu var, hikaye bitiyor.
   - **Parayla:** Kaşif Şapkası (Başlangıç Paketi) ve Altın Koklea kostümü (Sezon Kartı). Moda Kulağı (12 kozmetik) parasız da
     tamamlanıyor (parasız 27 kozmetik).
   - **Her gün girmeyen oyuncu:** Kulak Ritmi (7 ve 30 günlük seri) ve ona bağlı Parti Şapkası haftada 3 gün oynayana açılmaz
     (seri koruyucu en çok 2 gün kapatır).
   - Ölçülmeyenler: Meydan Okuyucu (arkadaşa meydan okuma) ve Seri Ustası (tek bölümde art arda 35 nota); ikisi de yapılabilir,
     kilit değil. Nota Şapkası Seri Ustası Bronz'a bağlı.
   - Seri Bekçisi artık bu listede değil (§1).
4. **Bölümlerde hiç geçilemeyen yer yok; zayıf oyuncu için iki duvar var.** 40 bölümün beklenen süresi 69 dk (zayıf oyuncuda 88 dk).
   Canavar bölümleri (20 Serumen Golemi, 40 Gürültü Canavarı) zayıf oyuncuda ortalama ~8 deneme: docs/12'ye göre zayıf elle normal
   denemede %6, Rahat denemede %16 bitirme. Rahat deneme bölümü geçirir ama en çok 1 yıldız verir. İkinci kolaylaştırma kademesi
   eklenmemesi sahip kararı (52 c); değiştirilmedi.
5. **3 yıldız belirsiz.** İnsan modeli 16 koşuda 24 bölümde hiç 3 yıldız alamadı (3, 5, 8, 9, 10, 12, 13, 14, 16, 17, 19, 21, 22,
   24, 26, 27, 28, 29, 31, 32, 35, 36, 37, 38); 12 ve 38'de 2 yıldız bile yok. 3 yıldız notaların büyük kısmını toplamayı ister,
   gerçek oyuncu tekrarla öğrenir; simülasyon bu bölümlerde "20 bitirişte bir 3 yıldız" varsaydı. Varsayım tutmazsa 40 bölümde
   3 yıldız, biyom "Ustası" başarımlarının Altın kademesi ve Kusursuz Kulak çok daha uzun sürer; gerçek oyuncu verisiyle bakılmalı.
6. **Bekleme noktaları (kilit değil):**
   - Kampın Hikayesi 10. bölüm (Merkez Sv 7, Klinik Sv 6, 25 vaka): 9. bölümden sonra 8-45 gün (orta profilde 9. ile 24. gün arası).
   - Kamp başarı basamakları en son "Depo Bekçisi 300 toplama" ile bitiyor: günde 1 oturumda 301. gün.
   - Vaka Defteri: günde 3 yeni hasta; 32 vaka en erken 11. günde biter, sonrasında klinikte yalnız tekrar var.
7. **1.3.0 eklentileri:** Usta Sandığı haftada en çok 2 × 5 dk + 4 × 60 dk veriyor, jeton darboğazında çoğu birikiyor; lig indirimi
   süreyi kısaltıyor ama süre darboğaz değil. Rekor XP'si Kamp XP'sinin %1-2'si; Sv 30'a giden XP'nin üçte biri Kütüphaneden.

## 3. Tablolar (`node tools/ekonomi/bitir.mjs --belge`)

<!-- bitir:basla -->
### Bitiş günleri (oyun başladıktan sonra)

| Profil | 40 bölüm | Kampın Hikayesi 10/10 | Vaka Defteri 32 | Vaka yıldızı 96 | Yetenekler 11 | Tüm süs türleri | Kamp Sv 30 | Tüm binalar en üstte | Kamp başarı basamakları | Kartlar 50 | Parasız kozmetikler | Başarımlar | 40 bölüm 3 yıldız | **Hepsi** |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Az oynayan (günde 1 oturum, takımsız) | 9 | 54 | 13 | 23 | 51 | 54 | 102 | 524 | 301 | 114 | 99 | 132 | 123 | **524. gün (~17,2 ay)** |
| Orta (günde 3 oturum, takımsız) | 3 | 24 | 11 | 11 | 23 | 24 | 52 | 301 | 101 | 38 | 45 | 63 | 41 | **301. gün (~9,9 ay)** |
| Çok oynayan (günde 6 oturum, takımsız) | 2 | 17 | 11 | 11 | 16 | 17 | 44 | 253 | 51 | 19 | 34 | 60 | 21 | **253. gün (~8,3 ay)** |
| Takımlı orta (günde 3 oturum) | 3 | 20 | 11 | 11 | 19 | 20 | 48 | 275 | 101 | 38 | 38 | 63 | 41 | **275. gün (~9,0 ay)** |
| Zayıf oyuncu (günde 3 oturum, takımsız) | 4 | 24 | 11 | 11 | 23 | 24 | 52 | 308 | 101 | 85 | 45 | 103 | 97 | **308. gün (~10,1 ay)** |
| Haftada 3 gün (Çar, Cmt, Paz; 2 oturum) | 13 | 73 | 28 | 28 | 69 | 73 | 147 | 762 | 353 | 133 | bitmedi | bitmedi | 146 | **bitmedi (1.500 gün)** |
| Uzun oynayan (3 oturum × 30 dk bölüm, takımsız) | 1 | 13 | 11 | 11 | 1 | 18 | 41 | 201 | 101 | 14 | 25 | 60 | 11 | **201. gün (~6,6 ay)** |
| Orta, kristal harcamaz | 3 | 24 | 11 | 11 | 23 | 24 | 52 | 301 | 101 | 38 | 46 | 63 | 41 | **301. gün (~9,9 ay)** |
| Orta, ilk gün 3 paket alır (269,97 TL) | 3 | 9 | 11 | 11 | 2 | 17 | 32 | 262 | 101 | 38 | 17 | 63 | 41 | **262. gün (~8,6 ay)** |

### Kamp ilerleme (gün)

| Profil | Merkez Sv 5 | Sv 10 | Sv 15 | Sv 20 | Sv 25 | Kamp Sv 10 | Kamp Sv 20 | Kamp Sv 30 | Son günde: bina seviyesi toplamı / 274 | Kamp Sv |
|---|---|---|---|---|---|---|---|---|---|---|
| Az oynayan (günde 1 oturum, takımsız) | 20 | 120 | 265 | 419 | 511 | - | 40 | 102 | 275 | 30 |
| Orta (günde 3 oturum, takımsız) | 9 | 55 | 132 | 227 | 292 | 3 | 21 | 52 | 275 | 30 |
| Çok oynayan (günde 6 oturum, takımsız) | 6 | 42 | 106 | 188 | 245 | 2 | 17 | 44 | 275 | 30 |
| Takımlı orta (günde 3 oturum) | 7 | 47 | 117 | 206 | 267 | - | 18 | 48 | 275 | 30 |
| Zayıf oyuncu (günde 3 oturum, takımsız) | 9 | 55 | 136 | 234 | 299 | 3 | 21 | 52 | 275 | 30 |
| Haftada 3 gün (Çar, Cmt, Paz; 2 oturum) | 28 | 161 | 364 | 594 | 742 | 10 | 62 | 147 | 275 | 30 |
| Uzun oynayan (3 oturum × 30 dk bölüm, takımsız) | 5 | 31 | 81 | 147 | 194 | - | 15 | 41 | 275 | 30 |
| Orta, kristal harcamaz | 9 | 55 | 132 | 228 | 292 | 3 | 21 | 52 | 275 | 30 |
| Orta, ilk gün 3 paket alır (269,97 TL) | - | 16 | 94 | 189 | 253 | - | 7 | 32 | 275 | 30 |

### Günlük ortalama jeton geliri (dönem; oynanan ve oynanmayan günler dahil)

| Profil | 1-30. gün | 31-90. gün | 91-180. gün | 181-365. gün | 366-730. gün | 731-1500. gün | Toplam jeton | Bina harcaması |
|---|---|---|---|---|---|---|---|---|
| Az oynayan (günde 1 oturum, takımsız) | 1.444 | 2.068 | 3.147 | 5.106 | 8.025 | - | 2.671.266 | 2.657.557 |
| Orta (günde 3 oturum, takımsız) | 3.808 | 6.186 | 8.722 | 11.629 | - | - | 2.677.447 | 2.657.557 |
| Çok oynayan (günde 6 oturum, takımsız) | 5.611 | 8.322 | 11.172 | 13.825 | - | - | 2.682.359 | 2.657.557 |
| Takımlı orta (günde 3 oturum) | 4.765 | 7.282 | 9.883 | 12.619 | - | - | 2.668.190 | 2.657.557 |
| Zayıf oyuncu (günde 3 oturum, takımsız) | 3.778 | 6.071 | 8.284 | 11.275 | - | - | 2.666.372 | 2.657.557 |
| Haftada 3 gün (Çar, Cmt, Paz; 2 oturum) | 1.011 | 1.391 | 1.941 | 2.920 | 4.525 | 6.116 | 7.189.393 | 2.657.557 |
| Uzun oynayan (3 oturum × 30 dk bölüm, takımsız) | 7.955 | 11.750 | 15.120 | 17.672 | - | - | 2.675.560 | 2.657.557 |
| Orta, kristal harcamaz | 3.806 | 6.183 | 8.716 | 11.629 | - | - | 2.676.723 | 2.657.557 |
| Orta, ilk gün 3 paket alır (269,97 TL) | 6.189 | 7.632 | 9.744 | 12.184 | - | - | 2.519.647 | 2.657.557 |

### Gelir kaynakları (tüm süre, %)

| Profil | Bölüm (tekrarlar dahil) | Yerel (görev, takvim, sandık, hazine, başarım) | Depo | Kamp görevleri ve vakalar | Takım ve arkadaş |
|---|---|---|---|---|---|
| Az oynayan (günde 1 oturum, takımsız) | %10 | %4 | %86 | %1 | %0 |
| Orta (günde 3 oturum, takımsız) | %17 | %3 | %80 | %1 | %0 |
| Çok oynayan (günde 6 oturum, takımsız) | %28 | %2 | %69 | %1 | %0 |
| Takımlı orta (günde 3 oturum) | %15 | %2 | %74 | %1 | %7 |
| Zayıf oyuncu (günde 3 oturum, takımsız) | %15 | %2 | %82 | %1 | %0 |
| Haftada 3 gün (Çar, Cmt, Paz; 2 oturum) | %9 | %1 | %89 | %1 | %0 |
| Uzun oynayan (3 oturum × 30 dk bölüm, takımsız) | %42 | %2 | %55 | %1 | %0 |
| Orta, kristal harcamaz | %17 | %3 | %80 | %1 | %0 |
| Orta, ilk gün 3 paket alır (269,97 TL) | %16 | %2 | %81 | %1 | %0 |

### İnşaatçı ve jeton duvarı (kamp açıldıktan tüm binalar bitene kadar)

_Dolu: inşaat sürüyor. Jeton yok: oyuncu oyunda ama sıradaki en ucuz binaya jetonu yetmiyor. Oyuncu yok: jeton yetiyor ama oyuncu gelmedi. "Sıradaki bina kaç günlük gelir": en ucuz yapılabilir binanın bedeli / son üç günün geliri._

| Profil | Dolu / jeton yok / oyuncu yok (%) | İnşaatsız gün (oynanan) | En uzun inşaatsız seri (gün) | Sıradaki bina en çok kaç günlük gelir | Kristal geliri / harcanan | Hızlandırıcı kullanılan (5 dk / 60 dk / 8 sa) | Usta Sandığından (5 dk / 60 dk) |
|---|---|---|---|---|---|---|---|
| Az oynayan (günde 1 oturum, takımsız) | %7 / %93 / %0 | 278 / 524 | 3 | 3,9 | 13.889 / 13.596 | 142 / 151 / 0 | 140 / 70 |
| Orta (günde 3 oturum, takımsız) | %12 / %87 / %0 | 82 / 301 | 1 | 2,2 | 8.058 / 7.914 | 88 / 204 / 0 | 86 / 155 |
| Çok oynayan (günde 6 oturum, takımsız) | %14 / %85 / %1 | 49 / 253 | 1 | 1,9 | 6.802 / 6.690 | 74 / 182 / 0 | 74 / 141 |
| Takımlı orta (günde 3 oturum) | %10 / %90 / %0 | 65 / 275 | 1 | 2,1 | 19.731 / 19.437 | 82 / 185 / 0 | 80 / 140 |
| Zayıf oyuncu (günde 3 oturum, takımsız) | %13 / %87 / %0 | 91 / 308 | 2 | 2,3 | 8.241 / 8.193 | 90 / 174 / 0 | 88 / 124 |
| Haftada 3 gün (Çar, Cmt, Paz; 2 oturum) | %6 / %93 / %1 | 96 / 326 | 2 | 7,3 | 16.881 / 8.472 | 202 / 95 / 0 | 410 / 195 |
| Uzun oynayan (3 oturum × 30 dk bölüm, takımsız) | %19 / %80 / %1 | 14 / 201 | 1 | 1,6 | 5.446 / 5.261 | 60 / 151 / 0 | 58 / 116 |
| Orta, kristal harcamaz | %14 / %86 / %0 | 81 / 301 | 1 | 2,2 | 8.058 / 0 | 88 / 204 / 0 | 86 / 155 |
| Orta, ilk gün 3 paket alır (269,97 TL) | %12 / %87 / %0 | 80 / 262 | 2 | 2,3 | 7.038 / 13.100 | 128 / 206 / 2 | 76 / 133 |

### İnşaat başlatılamayan oynanan günler (dönem)

| Profil | 1-30. gün | 31-90. gün | 91-180. gün | 181-365. gün | 366-730. gün | 731-1500. gün |
|---|---|---|---|---|---|---|
| Az oynayan (günde 1 oturum, takımsız) | 2/30 | 22/60 | 49/90 | 114/185 | 91/159 | - |
| Orta (günde 3 oturum, takımsız) | 1/30 | 5/60 | 31/90 | 45/121 | - | - |
| Çok oynayan (günde 6 oturum, takımsız) | 0/30 | 4/60 | 23/90 | 22/73 | - | - |
| Takımlı orta (günde 3 oturum) | 1/30 | 5/60 | 27/90 | 32/95 | - | - |
| Zayıf oyuncu (günde 3 oturum, takımsız) | 1/30 | 8/60 | 33/90 | 49/128 | - | - |
| Haftada 3 gün (Çar, Cmt, Paz; 2 oturum) | 0/12 | 0/26 | 6/38 | 26/80 | 59/156 | 5/14 |
| Uzun oynayan (3 oturum × 30 dk bölüm, takımsız) | 0/30 | 0/60 | 10/90 | 4/21 | - | - |
| Orta, kristal harcamaz | 0/30 | 5/60 | 31/90 | 45/121 | - | - |
| Orta, ilk gün 3 paket alır (269,97 TL) | 1/30 | 15/60 | 33/90 | 31/82 | - | - |

### Kampın Hikayesi: bölümlerin bittiği gün

| Profil | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| Az oynayan (günde 1 oturum, takımsız) | 2 | 2 | 4 | 4 | 5 | 7 | 8 | 12 | 21 | 54 |
| Orta (günde 3 oturum, takımsız) | 1 | 1 | 2 | 2 | 2 | 3 | 3 | 6 | 9 | 24 |
| Çok oynayan (günde 6 oturum, takımsız) | 1 | 1 | 1 | 1 | 1 | 2 | 2 | 4 | 7 | 17 |
| Takımlı orta (günde 3 oturum) | 1 | 1 | 2 | 2 | 2 | 2 | 2 | 4 | 8 | 20 |
| Zayıf oyuncu (günde 3 oturum, takımsız) | 1 | 1 | 2 | 2 | 2 | 3 | 3 | 6 | 10 | 24 |
| Haftada 3 gün (Çar, Cmt, Paz; 2 oturum) | 3 | 6 | 6 | 6 | 7 | 10 | 13 | 17 | 28 | 73 |
| Uzun oynayan (3 oturum × 30 dk bölüm, takımsız) | 1 | 1 | 2 | 2 | 2 | 3 | 3 | 4 | 5 | 13 |
| Orta, kristal harcamaz | 1 | 1 | 2 | 2 | 2 | 3 | 3 | 5 | 9 | 24 |
| Orta, ilk gün 3 paket alır (269,97 TL) | 1 | 1 | 1 | 1 | 1 | 2 | 2 | 4 | 4 | 9 |

### Kamp XP kaynakları (tüm süre, %)

| Profil | insaat | gorev | depo | kutuphane | rekor | malzeme | anit | sus | ziyaret | Toplam XP |
|---|---|---|---|---|---|---|---|---|---|---|
| Az oynayan (günde 1 oturum, takımsız) | %19 | %41 | %5 | %32 | %1 | %1 | %1 | %0 | %0 | 43.097 |
| Orta (günde 3 oturum, takımsız) | %21 | %33 | %7 | %36 | %1 | %1 | %1 | %0 | %0 | 43.087 |
| Çok oynayan (günde 6 oturum, takımsız) | %22 | %32 | %8 | %32 | %2 | %2 | %1 | %0 | %0 | 43.038 |
| Takımlı orta (günde 3 oturum) | %22 | %33 | %7 | %34 | %1 | %1 | %1 | %0 | %1 | 43.185 |
| Zayıf oyuncu (günde 3 oturum, takımsız) | %20 | %33 | %7 | %36 | %1 | %1 | %1 | %0 | %0 | 43.032 |
| Haftada 3 gün (Çar, Cmt, Paz; 2 oturum) | %20 | %34 | %6 | %37 | %1 | %1 | %1 | %0 | %0 | 43.152 |
| Uzun oynayan (3 oturum × 30 dk bölüm, takımsız) | %27 | %28 | %6 | %34 | %2 | %1 | %1 | %0 | %0 | 42.982 |
| Orta, kristal harcamaz | %20 | %33 | %7 | %35 | %1 | %1 | %1 | %0 | %0 | 43.042 |
| Orta, ilk gün 3 paket alır (269,97 TL) | %28 | %27 | %6 | %37 | %1 | %1 | %1 | %0 | %0 | 43.007 |

### Simülasyon sonunda eksik kalanlar

- **Az oynayan (günde 1 oturum, takımsız)** (son gün 524): kamp başarı: Yardımsever Komşu 0/3 (takımsız yapılamaz), Konsey Üyesi 0/3 (takımsız yapılamaz); başarım: Meydan Okuyucu 0/3 (ölçülmedi), Seri Ustası 0/3 (ölçülmedi); kozmetik: kostum-altin (shop), sapka-nota (achievement), sapka-kasif (shop)
- **Orta (günde 3 oturum, takımsız)** (son gün 301): kamp başarı: Yardımsever Komşu 0/3 (takımsız yapılamaz), Konsey Üyesi 0/3 (takımsız yapılamaz); başarım: Meydan Okuyucu 0/3 (ölçülmedi), Seri Ustası 0/3 (ölçülmedi); kozmetik: kostum-altin (shop), sapka-nota (achievement), sapka-kasif (shop)
- **Çok oynayan (günde 6 oturum, takımsız)** (son gün 253): kamp başarı: Yardımsever Komşu 0/3 (takımsız yapılamaz), Konsey Üyesi 0/3 (takımsız yapılamaz); başarım: Meydan Okuyucu 0/3 (ölçülmedi), Seri Ustası 0/3 (ölçülmedi); kozmetik: kostum-altin (shop), sapka-nota (achievement), sapka-kasif (shop)
- **Takımlı orta (günde 3 oturum)** (son gün 275): başarım: Meydan Okuyucu 0/3 (ölçülmedi), Seri Ustası 0/3 (ölçülmedi); kozmetik: kostum-altin (shop), sapka-nota (achievement), sapka-kasif (shop)
- **Zayıf oyuncu (günde 3 oturum, takımsız)** (son gün 308): kamp başarı: Yardımsever Komşu 0/3 (takımsız yapılamaz), Konsey Üyesi 0/3 (takımsız yapılamaz); başarım: Meydan Okuyucu 0/3 (ölçülmedi), Seri Ustası 0/3 (ölçülmedi); kozmetik: kostum-altin (shop), sapka-nota (achievement), sapka-kasif (shop)
- **Haftada 3 gün (Çar, Cmt, Paz; 2 oturum)** (son gün 1500): kamp başarı: Yardımsever Komşu 0/3 (takımsız yapılamaz), Konsey Üyesi 0/3 (takımsız yapılamaz); başarım: Meydan Okuyucu 0/3 (ölçülmedi), Kulak Ritmi 0/3, Seri Ustası 0/3 (ölçülmedi); kozmetik: kostum-altin (shop), sapka-nota (achievement), sapka-parti (achievement), sapka-kasif (shop)
- **Uzun oynayan (3 oturum × 30 dk bölüm, takımsız)** (son gün 201): kamp başarı: Yardımsever Komşu 0/3 (takımsız yapılamaz), Konsey Üyesi 0/3 (takımsız yapılamaz); başarım: Meydan Okuyucu 0/3 (ölçülmedi), Seri Ustası 0/3 (ölçülmedi); kozmetik: kostum-altin (shop), sapka-nota (achievement), sapka-kasif (shop)
- **Orta, kristal harcamaz** (son gün 301): kamp başarı: Yardımsever Komşu 0/3 (takımsız yapılamaz), Konsey Üyesi 0/3 (takımsız yapılamaz); başarım: Meydan Okuyucu 0/3 (ölçülmedi), Seri Ustası 0/3 (ölçülmedi); kozmetik: kostum-altin (shop), sapka-nota (achievement), sapka-kasif (shop)
- **Orta, ilk gün 3 paket alır (269,97 TL)** (son gün 262): kamp başarı: Yardımsever Komşu 0/3 (takımsız yapılamaz), Konsey Üyesi 0/3 (takımsız yapılamaz); başarım: Meydan Okuyucu 0/3 (ölçülmedi), Seri Ustası 0/3 (ölçülmedi); kozmetik: sapka-nota (achievement)

### 40 bölümün beklenen oyun süresi

Normal oyuncu 69 dk, zayıf oyuncu 88 dk (başarısız denemeler dahil). Canavar bölümleri zayıf oyuncuda ortalama 8,3 deneme (20) ve 8,3 deneme (40).

### Bölümler: bitirme ve 3 yıldız (insan modeli)

_p: deneme başına bitirme (docs/12). Zayıf: simülasyondaki zayıf oyuncu. 3★ ölçülen: bitirenlerin 3 yıldız alanı (16 koşu); 0 ise model hiç 3 yıldız alamadı, simülasyon 1/20 varsaydı._

| Bölüm | Hedef | p | Zayıf p | 2★ ölçülen | 3★ ölçülen |
|---|---|---|---|---|---|
| 1 | reach | %100 | %100 | %100 | %6 |
| 2 | collect-all | %100 | %100 | %100 | %6 |
| 3 | reach | %100 | %100 | %100 | %0 |
| 4 | timed | %100 | %100 | %100 | %94 |
| 5 | secret | %98 | %96 | %87 | %0 |
| 6 | reach | %100 | %100 | %100 | %6 |
| 7 | no-damage | %85 | %72 | %100 | %47 |
| 8 | collect-all | %79 | %62 | %100 | %0 |
| 9 | reach | %100 | %100 | %6 | %0 |
| 10 | collect-all | %94 | %88 | %27 | %0 |
| 11 | timed | %92 | %85 | %67 | %33 |
| 12 | melody | %73 | %53 | %0 | %0 |
| 13 | reach | %100 | %100 | %100 | %0 |
| 14 | collect-all | %94 | %88 | %100 | %0 |
| 15 | no-damage | %98 | %96 | %94 | %56 |
| 16 | secret | %94 | %88 | %87 | %0 |
| 17 | escort | %94 | %88 | %73 | %0 |
| 18 | timed | %92 | %85 | %100 | %27 |
| 19 | melody | %88 | %77 | %100 | %0 |
| 20 | boss | %77 | %12 | %75 | %25 |
| 21 | reach | %100 | %100 | %69 | %0 |
| 22 | collect-all | %100 | %100 | %75 | %0 |
| 23 | timed | %81 | %66 | %100 | %38 |
| 24 | melody | %98 | %96 | %100 | %0 |
| 25 | no-damage | %90 | %81 | %36 | %36 |
| 26 | secret | %77 | %59 | %100 | %0 |
| 27 | reach | %100 | %100 | %94 | %0 |
| 28 | escort | %98 | %96 | %88 | %0 |
| 29 | collect-all | %94 | %88 | %100 | %0 |
| 30 | timed | %75 | %56 | %100 | %80 |
| 31 | reach | %100 | %100 | %94 | %0 |
| 32 | collect-all | %98 | %96 | %100 | %0 |
| 33 | timed | %71 | %50 | %100 | %58 |
| 34 | no-damage | %96 | %92 | %87 | %73 |
| 35 | reach | %90 | %81 | %79 | %0 |
| 36 | collect-all | %67 | %45 | %78 | %0 |
| 37 | secret | %96 | %92 | %60 | %0 |
| 38 | melody | %90 | %81 | %0 | %0 |
| 39 | timed | %63 | %40 | %90 | %30 |
| 40 | boss | %60 | %12 | %33 | %11 |

<!-- bitir:bitir -->
