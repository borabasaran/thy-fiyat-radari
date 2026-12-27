// Kalıcı kayıt: Vercel Blob (yalnızca bu siteye ait, özel erişimli).
//   durum.json            rotalar, her rotanın son taraması, arama sayacı
//   gecmis/IST-CAN.json   rotanın fiyat geçmişi
// Aynı anda biten taramalar birbirinin kaydını ezmesin diye yazma, okunan sürüme
// bağlıdır (ETag); arada başka bir kayıt yapıldıysa yeniden okunup tekrar yazılır.
import * as blob from '@vercel/blob';

const JSON_TURU = 'application/json';

export function blobDepo({ head, get, put } = blob) {
  return {
    // Sürüm etiketi head() ile alınır: get() yanıtı sıkıştırılınca etiketi zayıf (W/) olur ve
    // ifMatch ile hiçbir zaman eşleşmez. Etiket içerikten önce okunur; arada kayıt değişirse
    // yazma reddedilir ve yeniden okunur.
    async oku(yol) {
      let surum;
      try { surum = (await head(yol)).etag; } catch (e) {
        if (e instanceof blob.BlobNotFoundError) return { veri: null, surum: null };
        throw e;
      }
      const b = await get(yol, { access: 'private', useCache: false });
      if (!b || !b.stream) throw new Error('Kayıt okunamadı: ' + yol);
      return { veri: JSON.parse(await new Response(b.stream).text()), surum };
    },
    // surum null ise kayıt yeni olmalıdır; değiştiyse false döner. zorla: sürüme bakmadan yaz.
    async yaz(yol, veri, surum, zorla) {
      try {
        await put(yol, JSON.stringify(veri), {
          access: 'private', contentType: JSON_TURU, addRandomSuffix: false, cacheControlMaxAge: 60,
          ...(zorla ? { allowOverwrite: true } : surum ? { ifMatch: surum } : { allowOverwrite: false })
        });
        return true;
      } catch (e) {
        if (e instanceof blob.BlobPreconditionFailedError || (!surum && /already exists/i.test(e.message))) return false;
        throw e;
      }
    }
  };
}

const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

// Oku, değiştir, yaz. degistir(veri) kaydı döndürür ya da yerinde değiştirir.
export async function guncelle(depo, yol, bos, degistir) {
  let reddedilen; // yazmanın reddedildiği sürüm
  for (let i = 0; i < 12; i++) {
    const { veri, surum } = await depo.oku(yol);
    const v = veri ?? bos();
    const yeni = degistir(v) ?? v;
    // Kayıt hiç değişmediği hâlde yazma reddedildiyse sorun karşılaştırmadadır; veri kaybolmasın.
    const zorla = !!surum && surum === reddedilen;
    if (await depo.yaz(yol, yeni, surum, zorla)) return yeni;
    reddedilen = surum;
    await bekle(80 + Math.random() * 250 * (i + 1));
  }
  throw new Error('Kayıt güncellenemedi: ' + yol);
}
