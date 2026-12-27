// Sayfanın tek sunucu ucu. Oturum hem giriş kapısında (middleware.js) hem burada denetlenir.
// Ortam değişkenleri (Vercel):
//   IGNAV_KEY   uçuş arama anahtarı
//   Blob deposunun bağlantı bilgisi, depo projeye bağlanınca Vercel tarafından eklenir.
import { oturumVar } from '../middleware.js';
import { blobDepo } from '../src/depo.js';
import { ignavArayici, radarKur } from '../src/radar.js';

const calistir = radarKur({ depo: blobDepo(), ara: ignavArayici() });

function yaz(res, kod, govde) {
  res.statusCode = kod;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(govde));
}

export default async function radar(req, res) {
  if (req.method !== 'POST') return yaz(res, 405, { hata: 'Yalnızca POST.' });
  if (!(await oturumVar(req.headers.cookie))) return yaz(res, 401, { hata: 'Oturum süresi doldu.', tur: 'oturum' });
  // Yalnızca bu sayfadan gelen istekler (başka bir site arama harcatamasın).
  let ayniSite = false;
  try { ayniSite = new URL(req.headers.origin).host === req.headers.host; } catch (e) { /* origin yok */ }
  if (!ayniSite) return yaz(res, 403, { hata: 'İstek bu sayfadan gelmedi.' });
  let g = req.body;
  if (typeof g === 'string') { try { g = JSON.parse(g); } catch (e) { g = null; } }
  const [kod, govde] = await calistir(g);
  yaz(res, kod, govde);
}
