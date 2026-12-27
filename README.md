# THY Fiyat Radarı ✈

Birden çok destinasyonu ve tarih aralığını Ignav uçuş verisi servisiyle sorgular, yalnızca Turkish Airlines (`TK`) sonuçlarını gösterir ve en düşük fiyatları GitHub Pages panosunda sunar.

## Neler var?

- Avrupa, Asya ve Amerika için ayrı sekmeler
- IATA kodlarının yanında şehir adları
- Mobil telefonlara uyumlu arayüz
- Her rota için bekliyor, sorgulanıyor, tamamlandı ve hata durumları
- Gerçek ilerleme yüzdesi, etkin rota ve yaklaşık kalan süre
- En fazla üç rotayı aynı anda sorgulayan kontrollü paralel çalışma
- Rota başına 210 saniyelik betik sınırı ve 6 dakikalık iş emniyet sınırı
- Hatalı rotayı tek başına yeniden deneme ve devam eden sorguyu durdurma
- Bölge bazlı son güncelleme zamanı
- Başarılı, bulunamayan ve teknik hatalı sorgular için özet
- Önceki fiyata göre artış/düşüş ve 24 saatten eski veri uyarısı
- Yeni sorgu hata verse bile son başarılı fiyatı koruma
- Kalıcı fiyat geçmişi (`docs/data/history.jsonl`)

## Çalışma biçimi

```text
docs/config.json
      ↓
GitHub Actions → rota matrisi → en fazla 3 paralel sorgu
      ↓
sonuçları birleştir → docs/data/results.json + docs/data/history.jsonl
      ↓
GitHub Pages
```

## Sorgu başlatma

Panoda **Sorguyu çalıştır** düğmesine basın. İlk kullanımda yalnızca bu depoya erişen fine-grained bir GitHub token gerekir:

- Contents: Read and write
- Actions: Read and write

Token yalnızca kullandığınız tarayıcının yerel saklama alanında tutulur.

Pano açıkken yayımlanmış sonuç dosyasını beş dakikada bir sessizce yeniden
okur. Bu yalnızca mevcut sonuçları ekranda günceller; fiyat taraması başlatmaz.
**Ekrandaki veriyi yenile** düğmesi de aynı şekilde yalnızca bu dosyayı yeniden
yükler ve yeni bir GitHub Actions çalışması başlatmaz.

Alternatif olarak GitHub → Actions → **THY fiyatlarını güncelle** → **Run workflow** yolunu kullanabilirsiniz.

Otomatik veya zamanlanmış tarama yoktur. Fiyat sorgusu yalnızca panodaki bölge
düğmesiyle ya da GitHub Actions ekranındaki **Run workflow** işlemiyle açıkça
başlatılır. Pano yalnızca seçili bölgeyi tarar. Actions ekranı varsayılan olarak
Avrupa'yı tarar; kullanıcı Asya, Amerika, tüm bölgeler veya tek rota kapsamını
açıkça seçebilir.

Sorgu sırasında pano GitHub Actions işlerini izler. Her rotanın yanında gerçek
durum gösterilir. Teknik hata alan bir rotadaki **yalnız bunu yeniden dene**
düğmesi diğer rotaları tekrar çalıştırmadan yalnızca o rotayı sorgular.

## Rotaları düzenleme

Panodaki **Rotaları düzenle** düğmesiyle tarih aralığını `GG.AA.YYYY`
biçiminde, yolcu sayısını, kalkış ve varış kodlarını ve rota başına aktarma
sınırını değiştirebilirsiniz.

Geçerli örnek:

```json
{
  "kalkis": "IST",
  "varislar": ["BER", "MUC", "FRA"],
  "bolge": "Avrupa",
  "seyahatTipi": "R",
  "tarihler": {
    "baslangic": "2026-08-17",
    "bitis": "2026-08-24",
    "adimGun": 2
  },
  "konaklamaGun": 7,
  "maxAktarma": 0
}
```

## Veri kaynağı ve sınırlamalar

Fiyatlar [Ignav](https://ignav.com/docs) uçuş verisi servisinden alınır ve TK uçuşlarıyla sınırlandırılır. Yalnızca servisin doğruladığı fiyatlar gösterilir. Bu resmî bir THY API entegrasyonu değildir. Fiyatlar bilgilendirme amaçlıdır ve rezervasyon anında farklılaşabilir.

### Anahtar

Ignav anahtarı depoda **Settings → Secrets and variables → Actions** altında `IGNAV_KEY` adıyla saklanır. Dosyalara ya da panoya yazılmaz.

### Arama hakkı

Her rota ve gidiş tarihi bir arama kullanır (9 rota × 4 tarih = 36). İlk 1.000 arama ücretsizdir ve yenilenmez. Ignav kalan hakkı bildirmediği için sayaç bu depoda tutulur ve yaklaşıktır. Tarama başlamadan tarihler ve anahtar denetlenir. Geçmiş tarihler sorgulanmaz, hatalı istekler haktan düşmez.

Hiçbir fiyat alınamayan tarama başarısız sayılır ve yayımlanmış veriler değişmez.
