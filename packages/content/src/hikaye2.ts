// 2.0 hikâye (docs/surum-2/plan.md §4, aşama G): her bölüm sonunda bir "ses anısı" (ninninin o yerdeki anısı; yalnız yazı, bölüm
// girişleri gibi) ve 40. bölümden sonraki final sahnesi (Tüy Dede, seslendirilmiş: apps/web/src/ftue/script.ts final-01..06).
// Bilgiler kulağın gerçek yolunu izler (dış kulak, kanal, zar, kemikçikler, koklea, sinir, beyin sapı, korteks); tıbbi tavsiye yoktur.

/** bölüm numarası → ses anısı (ilk bitirişte sonuç ekranında) */
export const SES_ANILARI: Record<number, string> = {
  1: 'Ninninin ilk notası kulak kepçesine değdi. Yolculuk başladı.',
  2: 'Kepçenin kıvrımları sesi topladı; ninni biraz daha net duyuldu.',
  3: 'İnce kıllar arasından geçerken ninni yavaşladı ama hiç durmadı.',
  4: 'Rüzgâr bile ninniyi susturamadı; ses yoluna devam etti.',
  5: 'Gizli kıvrımda ninninin bir yankısı saklıydı. Onu da yanına aldın.',
  6: 'Kulak yolunun ağzında ninni, tünelin sıcaklığını hissetti.',
  7: 'Kulak kiri yolu korur. Ninni ona takılmadan geçmeyi öğrendi.',
  8: 'Damlalar ninninin notalarını parlattı; her biri bir anıydı.',
  9: 'Kulak zarına varınca ninni ilk kez titreşime dönüştü.',
  10: 'Zar titredikçe ninni, sesin aslında bir hareket olduğunu anladı.',
  11: 'Rezonans: zar ninninin ritmine uydu, ses güçlendi.',
  12: 'Zar ninniyi kendi melodisiyle söyledi; bütün kulak dinledi.',
  13: 'Çekiç ninniyi aldı ve ilk vuruşu yaptı.',
  14: 'Örs, çekiçten gelen titreşimi sabırla taşıdı.',
  15: 'Üzengi, vücudun en küçük kemiği, ninniyi iç kulağın kapısına itti.',
  16: 'Kayıp dişliyi bulunca makine yeniden döndü; ninni hızlandı.',
  17: 'Fısıltı kadar hafif bir ses bile korunursa yolunu bulur.',
  18: 'Kemikçikler sıçrattıkça ninni, gücünü kaybetmeden ilerledi.',
  19: 'Kemikçiklerin makinesi ninniyi kendi melodisiyle çaldı.',
  20: 'Serumen Golemi yenildi. Kanal açıldı, ninni yeniden nefes aldı.',
  21: 'Ninni kokleanın sıvısına daldı; ses artık bir dalgaydı.',
  22: 'Kokleanın tabanında ince sesler uyanır. Ninninin en ince notası orada parladı.',
  23: 'Sıvıdaki akıntı ninniyi kokleanın kıvrımları boyunca taşıdı.',
  24: 'Konuşmanın sesleri burada ayrışır; ninninin sözleri belirginleşti.',
  25: 'Tüy hücreleri ninniyi duydu ve her biri kendi notasına eğildi.',
  26: 'Derin kıvrımda ninni, en eski hatırasını buldu.',
  27: 'Kokleanın tepesinde bas sesler yaşar; ninninin derin sesi orada uyandı.',
  28: 'Ninni derinlerdeydi ama sen yanındaydın; hiç kaybolmadı.',
  29: 'Apekse sıçrayan ninni, kokleanın bütün notalarını tamamladı.',
  30: 'Son kıvrımda ses, elektriğe dönüşmeye hazırdı.',
  31: 'Tüy hücreleri ninniyi elektriğe çevirdi; işitme siniri onu yakaladı.',
  32: 'Binlerce sinir lifi ninninin bir parçasını taşıdı.',
  33: 'Ninni ışık gibi hızlandı; beyne az kalmıştı.',
  34: 'Beyin sapında iki kulağın sesi buluştu; ninni nereden geldiğini hatırladı.',
  35: 'Ters dünyada bile ninni yönünü kaybetmedi.',
  36: 'Ninninin notaları beyin sapında toplandı, son kapıya yöneldi.',
  37: 'İşitme korteksinde ninni anlam kazandı: bu annenin sesiydi.',
  38: 'Beyin ninniyi tanıdı ve hatırladı.',
  39: 'Son koşu: ninni bütün yolu bir kez daha hatırladı.',
  40: 'Gürültü Canavarı sustu. Ninni beyne ulaştı ve bir anıya dönüştü.',
};
export const sesAnisi = (level: number): string | null => SES_ANILARI[level] ?? null;

/** final sahnesi (40. bölümden sonra bir kez; Ayarlar'dan yeniden izlenir): seslendirilmiş satır kimlikleri */
export const FINAL_SATIRLARI = ['final-01', 'final-02', 'final-03', 'final-04', 'final-05', 'final-06'] as const;
