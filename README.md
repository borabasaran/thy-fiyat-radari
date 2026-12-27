# THY Fiyat Radarı

Belirlenen gidiş aralığında rotaların en uygun gün ve fiyatlarını, istendiğinde, tek ekranda gösterir.
Adres: https://ucus.bbasaran.net (yalnızca panel oturumuyla açılır).

## Nasıl çalışır?

1. Sayfadaki tarama düğmesi her rota için `api/radar.js`'e bir istek gönderir (aynı anda en çok üç rota).
2. Tarih taraması: aralıktaki her gidiş gününün en düşük fiyatı alınır (31 gün başına 1 arama).
3. En ucuz iki gün için kesin uçuşlar sorgulanır (2 arama). Aynı yanıttan en ucuz THY uçuşu ve en ucuz seçenek okunur.
4. Aynı ölçütlerle son 24 saatte taranan rota yeniden aranmaz, "Yeniden tara" ile aranır.

Sonuçlar rota ve ölçüte göre saklanır; **dönem** (ör. Ocak tatili) adı, gidiş aralığı, gece sayısı ve rotaları olan kayıtlı aramadır. "Karşılaştır" dönemleri tek tabloda gösterir. Rota başına en çok 8 sonuç tutulur, tarihi geçenler silinir (fiyat geçmişi kalır).

**Yıl görünümü** bir şehrin önündeki 329 günün en düşük fiyatlarını alır (11 arama), aylık özeti `durum.json`'da, günleri `yil/<rota>.json`'da tutar ve bir hafta güncel sayar.

Kendiliğinden çalışan bir tarama yoktur. Fiyat kaynağı Ignav'dır: 1.000 ücretsiz arama, sonrasında 1.000 arama 2 dolar. Başarısız aramalar sayılmaz.

## Dosyalar

| Dosya | Görev |
|---|---|
| `middleware.js` | Giriş kapısı: panel.bbasaran.net oturumunu açık anahtarla doğrular |
| `api/radar.js` | Sunucu ucu: durum, tarama, tek gün, geçmiş, rota ve dönem ekle/düzenle/sil |
| `src/mantik.js` | Ölçüt denetimi, istek gövdeleri, yanıt okuma |
| `src/radar.js` | İşlemler, yeniden deneme, arama sayacı, günlük emniyet sınırı |
| `src/depo.js` | Vercel Blob kaydı (`durum.json`, `gecmis/<rota>.json`) |
| `src/rotalar.js` | İlk açılıştaki rotalar ve dönemler |
| `index.html`, `stil.css`, `uygulama.js` | Sayfa |
| `imza.js` | Alttaki sürüm imzası; her görünür değişiklikte `SURUM` artırılır |
| `eski-gecmis.json` | Önceki sürümün fiyat geçmişi |

## Kurulum (Vercel)

- `IGNAV_KEY` ortam değişkeni: Ignav anahtarı.
- Projeye bağlı, özel (private) erişimli bir Blob deposu.
- Alan adı: `ucus.bbasaran.net`. Oturum çerezi yalnızca bbasaran.net alt alanlarında geçerli olduğundan vercel.app adresleri girişe yönlendirir.

Testler: `npm test`
