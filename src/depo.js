// Kalıcı kayıt: Vercel Blob (yalnızca bu siteye ait, özel erişimli).
//   durum.json            rotalar, her rotanın son taraması, arama sayacı
//   gecmis/IST-CAN.json   rotanın fiyat geçmişi
// Aynı anda biten taramalar birbirinin kaydını ezmesin diye yazma, okunan sürüme
// bağlıdır (ETag); arada başka bir kayıt yapıldıysa yeniden okunup tekrar yazılır.
import { get, put, BlobPreconditionFailedError } from '@vercel/blob';

const JSON_TURU = 'application/json';

export function blobDepo() {
  return {
    async oku(yol) {
      const b = await get(yol, { access: 'private', useCache: false });
      if (!b || !b.stream) return { veri: null, surum: null };
      return { veri: JSON.parse(await new Response(b.stream).text()), surum: b.blob.etag };
    },
    // surum null ise kayıt yeni olmalıdır; değiştiyse false döner.
    async yaz(yol, veri, surum) {
      try {
        await put(yol, JSON.stringify(veri), {
          access: 'private', contentType: JSON_TURU, addRandomSuffix: false, cacheControlMaxAge: 60,
          ...(surum ? { ifMatch: surum } : { allowOverwrite: false })
        });
        return true;
      } catch (e) {
        if (e instanceof BlobPreconditionFailedError || (!surum && /already exists/i.test(e.message))) return false;
        throw e;
      }
    }
  };
}

const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

// Oku, değiştir, yaz. degistir(veri) kaydı döndürür ya da yerinde değiştirir.
export async function guncelle(depo, yol, bos, degistir) {
  for (let i = 0; i < 12; i++) {
    const { veri, surum } = await depo.oku(yol);
    const v = veri ?? bos();
    const yeni = degistir(v) ?? v;
    if (await depo.yaz(yol, yeni, surum)) return yeni;
    await bekle(80 + Math.random() * 250 * (i + 1));
  }
  throw new Error('Kayıt güncellenemedi: ' + yol);
}
