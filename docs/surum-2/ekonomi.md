# 2.0 kamp ekonomisi: ölçüm

Kaynak: `node tools/ekonomi/surum2.mjs`. Formüller `packages/shared/src/kamp2.ts` dosyasında (`KAMP2`, `buildCost2`, `binaEtki`, `binaGucu`); simülasyon aynı dosyayı derleyip okur. Katsayı denemek için:

```
node tools/ekonomi/surum2.mjs --ayar '{"sureBuyume":1.17}'
```

Hedef (karar 57): günde 30 dakika oynayan parasız oyuncu kampı yaklaşık 9 ayda bitirir. Düzenli ödeyen 2-3 kat hızlıdır.

## Kurallar

- **Seviyeler:** 12 bina, her biri 30 seviye (toplam 360). Sv 1-10 bedeli ve süresi 1.3 ile aynı.
- **Sv 11 ve sonrası:**
  - Süre her seviyede ×1,16 artar.
  - Jeton her seviyede ×1,04 artar.
  - Merkez her şeyde ×1,4.
- **Malzemeler:**
  - Ses Taşı Sv 11'den itibaren gerekir: Sv 11'de 25, her seviyede ×1,17.
  - Işık Özü Sv 21'den itibaren gerekir: Sv 21'de 5, her seviyede ×1,2.
- **Örnek bedeller (Merkez dışı):**

  | Seviye | Süre | Jeton | Ses Taşı | Işık Özü |
  |---|---|---|---|---|
  | Sv 10 | 2,6 sa | 6.355 | – | – |
  | Sv 20 | 11,7 sa | 9.406 | 103 | – |
  | Sv 30 | 51 sa | 13.924 | 494 | 26 |

  En uzun inşaat Merkez Sv 30: yaklaşık 3 gün.
- **Kulak Deposu:**
  - Jeton: Sv 15'e kadar 20 × Sv / saat. Sonrasında her seviyede saatlik üretim 30 jeton daha artar.
  - Ses Taşı: Sv 10'dan itibaren 0,8 × (Sv − 9) / saat.
  - Işık Özü: Sv 20'den itibaren 0,09 × (Sv − 19) / saat.
- **Bölüm bitirişi:**
  - En yüksek bina Sv 10 olunca her bitiriş 3 Ses Taşı verir, günde en çok 18.
  - En yüksek bina Sv 20 olunca günün ilk bitirişi 2 Işık Özü verir.
- **Bina etkileri:** Sv 15'teki tavan kalktı, Sv 16-30 da küçük adımlarla güç verir. Sv 1-15 değerleri 1.3 ile aynı.
- **Güç:** Her bina 25 × Sv^1,8 güç verir (Merkez ×2). Her yükseltme "+N Güç" olarak görünür.
- **İkinci usta:** Aynı anda iki inşaat yapılır. Gelişim Kartı ile kalıcı olur, takım etkinliklerinden süreli kazanılır (aşama D, E, H). Eski istemci (campV < 4) tek inşaat yapar.

## Sonuç

| Profil | Kamp tamam (gün) | 30. gün (bina toplamı / Merkez) | 90. gün | 180. gün | 270. gün | Harcanan TL |
|---|---|---|---|---|---|---|
| 0 TL, takımsız | 328 | 77/360 · M7 | 146/360 · M13 | 254/360 · M22 | 331/360 · M28 | 0 |
| **0 TL, takımlı** | **289 (~9,5 ay)** | 84/360 · M8 | 160/360 · M14 | 277/360 · M24 | 350/360 · M30 | 0 |
| Düzenli (~250 TL/ay), takımlı | 153 (1,9×) | 117/360 · M10 | 238/360 · M20 | 360/360 | 360/360 | 1.500 |
| 5.000 TL tek sefer, takımlı | 75 (3,9×) | 276/360 · M23 | 360/360 | 360/360 | 360/360 | 4.200 |

### Parasız takımlı oyuncu, gün gün

| Gün | Bina toplamı | Merkez | Kamp Sv | Güç |
|---|---|---|---|---|
| 1 | 7 | 1 | 3 | 200 |
| 3 | 19 | 3 | 6 | 1.158 |
| 7 | 37 | 5 | 8 | 3.330 |
| 30 | 84 | 8 | 15 | 11.767 |
| 90 | 160 | 14 | 24 | 34.691 |
| 180 | 277 | 24 | 30 | 92.957 |
| 270 | 350 | 30 | 30 | 141.408 |

- **İlk 30 gün:** Her gün en az 2 yükseltme yapılır (hedef: her gün en az 1).
- **İlk 90 gün:** Asıl sınır jeton. Usta zaman zaman boş bekler; jeton ve malzeme satın almanın sebebi budur.
- **180. günden sonra:** Asıl sınır süre. Ustalar sürekli çalışır.

## Varsayımlar

1.3 ölçümünden alınan değerler (`tools/ekonomi/simule.mjs`, 0 TL profili):
- **Günlük jeton:** yaklaşık 1.050 bölüm jetonu (bina bonusu öncesi), 250 yerel ödül, 100 kamp görevi. Takımlı oyuncuya ek olarak 750 jeton ve 90 kristal.
- **Kristal:** Günde 30 (mağaza hediyesi 25 dahil). Kristal kalan süreyi tam karşıladığında inşaatı bitirmeye harcanır.
- **Takım yardımı:** İnşaat başına 5 yardım.
- **Hızlandırıcılar:** Haftalık Usta eşiklerinden 2 × 5 dk ve 4 × 60 dk.
- **Satın almalar:** Plandaki ürünlerle modellendi (aşama H'de kesinleşir).
  - Gelişim Kartı (149,99 TL/ay): ikinci usta, günde 80 kristal, 40 Ses Taşı ve 4 Işık Özü; depo +%50, bölüm jetonu +%25, inşaat süresi −%25.
  - Küçük malzeme paketi (49,99 TL): 1.000 Ses Taşı, 60 Işık Özü.
  - Büyük malzeme paketi (99,99 TL): 2.500 Ses Taşı, 100 Işık Özü, 10 × 60 dk.
  - Jeton paketleri: 1.3 kataloğundaki gibi.
- **Kapsam dışı:** Araştırma, yoldaşlar ve ortak düşman ödülleri bu ölçüme henüz girmedi (aşama C, E). Eklenince yeniden ölçülür.
