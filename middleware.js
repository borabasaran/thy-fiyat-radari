// Giriş kapısı (Vercel Routing Middleware): sitedeki her istek, panel.bbasaran.net'ten alınan
// oturumla açılır. Sayfa isteklerinde oturum yoksa ziyaretçi panelin giriş sayfasına
// (şifre + e-posta kodu) gönderilir; /api isteklerine 401 döner, sayfa girişe yönlendirir.
//
// Oturum çerezi (bb_oturum) panelde Ed25519 ile imzalanır, burada yalnızca açık anahtarla
// doğrulanır. Bu sitede gizli bir değer yoktur.
import crypto from 'node:crypto';

export const config = { runtime: 'nodejs' };

const PANEL = 'https://panel.bbasaran.net';
const CEREZ = 'bb_oturum';
const ANAHTAR_SURESI = 6 * 3600 * 1000; // açık anahtar 6 saat bellekte tutulur

let anahtarBellek = null;

async function acikAnahtar(simdi) {
  if (anahtarBellek && simdi - anahtarBellek.zaman < ANAHTAR_SURESI) return anahtarBellek.anahtar;
  const r = await fetch(PANEL + '/api/acik-anahtar', { cache: 'no-store' });
  if (!r.ok) throw new Error('Açık anahtar alınamadı: ' + r.status);
  const j = await r.json();
  const anahtar = crypto.createPublicKey({ key: Buffer.from(String(j.anahtar), 'base64'), format: 'der', type: 'spki' });
  anahtarBellek = { anahtar, zaman: simdi };
  return anahtar;
}

// Panel'deki biçim: base64url(JSON).base64url(imza), JSON { t: 'oturum', i, b }.
export function oturumGecerli(deger, anahtar, simdi) {
  if (!deger || typeof deger !== 'string' || deger.length > 2000) return false;
  const p = deger.split('.');
  if (p.length !== 2) return false;
  const imza = Buffer.from(p[1], 'base64url');
  if (imza.length !== 64) return false;
  if (!crypto.verify(null, Buffer.from(p[0]), anahtar, imza)) return false;
  try {
    const v = JSON.parse(Buffer.from(p[0], 'base64url').toString());
    return !!v && v.t === 'oturum' && typeof v.b === 'number' && v.b > (simdi || Date.now());
  } catch (e) { return false; }
}

export function cerezDegeri(baslik, ad) {
  for (const c of String(baslik || '').split(';')) {
    const i = c.indexOf('=');
    if (i > 0 && c.slice(0, i).trim() === ad) {
      try { return decodeURIComponent(c.slice(i + 1).trim()); } catch (e) { return null; }
    }
  }
  return null;
}

// İsteği olduğu gibi siteye geçir (@vercel/functions içindeki next() ile aynı).
function devam() {
  return new Response(null, { headers: { 'x-middleware-next': '1' } });
}

function reddet(url) {
  if (new URL(url).pathname.startsWith('/api/')) {
    return new Response(JSON.stringify({ hata: 'Oturum süresi doldu.', tur: 'oturum' }), {
      status: 401, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }
  return new Response(null, {
    status: 302,
    headers: { Location: PANEL + '/giris?geri=' + encodeURIComponent(url), 'Cache-Control': 'no-store' }
  });
}

export async function oturumVar(cerezBasligi, simdi = Date.now()) {
  try {
    const deger = cerezDegeri(cerezBasligi, CEREZ);
    return !!deger && oturumGecerli(deger, await acikAnahtar(simdi), simdi);
  } catch (e) {
    console.error('Oturum denetlenemedi:', e.message);
    return false;
  }
}

export default async function middleware(request) {
  return (await oturumVar(request.headers.get('cookie'))) ? devam() : reddet(request.url);
}

export function _bellegiSifirla() { anahtarBellek = null; }
