// Saf hesaplar: ağ ve veritabanı yok. Hem işlevde (Deno) hem testlerde (Node) kullanılır.

export const UCRETSIZ_ARAMA = 1000;
export const TAZE_SAAT = 24;
export const EN_UZUN_ARALIK = 93; // gün
export const PARCA_GUN = 31; // tarih taramasının bir aramada kapsadığı en uzun aralık
export const KESIN_GUN = 2; // kesin fiyatı alınan en ucuz gün sayısı
export const KABINLER = ['economy', 'premium_economy', 'business', 'first'];
export const THY = 'TK';

const GUN_MS = 86400000;
const TARIH = /^\d{4}-\d{2}-\d{2}$/;

export function gunEkle(tarih, n) {
  return new Date(Date.parse(tarih + 'T00:00:00Z') + n * GUN_MS).toISOString().slice(0, 10);
}

export function gunFarki(bas, bit) {
  return Math.round((Date.parse(bit + 'T00:00:00Z') - Date.parse(bas + 'T00:00:00Z')) / GUN_MS);
}

export function tarihGecerli(t) {
  return typeof t === 'string' && TARIH.test(t) && !isNaN(Date.parse(t + 'T00:00:00Z')) && gunEkle(t, 0) === t;
}

export class GirdiHatasi extends Error {}

function tamSayi(d, ad, alt, ust) {
  if (d === null || d === undefined || d === '') throw new GirdiHatasi(ad + ' eksik.');
  const n = Number(d);
  if (!Number.isInteger(n) || n < alt || n > ust) throw new GirdiHatasi(ad + ' ' + alt + ' ile ' + ust + ' arasında olmalı.');
  return n;
}

// Tarama ölçütlerini denetler ve düzenler. bugun: YYYY-MM-DD (İstanbul).
export function olcutDenetle(g, bugun) {
  if (!tarihGecerli(g.bas) || !tarihGecerli(g.bit)) throw new GirdiHatasi('Gidiş aralığının iki tarihini de girin.');
  if (g.bas < bugun) throw new GirdiHatasi('Gidiş aralığı bugünden önce başlayamaz.');
  if (g.bit < g.bas) throw new GirdiHatasi('Aralığın sonu başından önce olamaz.');
  if (gunFarki(g.bas, g.bit) + 1 > EN_UZUN_ARALIK) throw new GirdiHatasi('Aralık en fazla ' + EN_UZUN_ARALIK + ' gün olabilir.');
  if (gunFarki(bugun, g.bit) > 329) throw new GirdiHatasi('En fazla 329 gün sonrası taranabilir.');
  const gece = tamSayi(g.gece, 'Gece sayısı', 1, 60);
  if (gunFarki(bugun, g.bit) + gece > 360) throw new GirdiHatasi('Dönüş tarihi çok ileride, aralığı ya da gece sayısını kısaltın.');
  const yolcu = tamSayi(g.yolcu ?? 1, 'Yolcu sayısı', 1, 9);
  const kabin = g.kabin || 'economy';
  if (!KABINLER.includes(kabin)) throw new GirdiHatasi('Kabin sınıfı tanınmadı.');
  return { bas: g.bas, bit: g.bit, gece, yolcu, kabin };
}

export function parcala(bas, bit) {
  const p = [];
  for (let b = bas; b <= bit; b = gunEkle(b, PARCA_GUN)) {
    const s = gunEkle(b, PARCA_GUN - 1);
    p.push({ start: b, end: s < bit ? s : bit });
  }
  return p;
}

// Bir rotanın harcayacağı en fazla arama: tarih taraması + kesin fiyat aramaları.
export function aramaSayisi(bas, bit) {
  const gun = gunFarki(bas, bit) + 1;
  return Math.ceil(gun / PARCA_GUN) + Math.min(KESIN_GUN, gun);
}

function ortakGovde(rota, o) {
  const g = { origin: rota.kalkis, destination: rota.varis, adults: o.yolcu, cabin_class: o.kabin, market: 'TR' };
  if (rota.max_aktarma !== null && rota.max_aktarma !== undefined) g.max_stops = rota.max_aktarma;
  return g;
}

export function takvimGovdesi(rota, o, aralik) {
  return { ...ortakGovde(rota, o), departure_date_range: aralik, stay_days: o.gece };
}

// Havayolu süzgeci bilerek yok: aynı yanıttan hem THY hem de en ucuz seçenek okunur.
export function kesinGovdesi(rota, o, gidis) {
  return { ...ortakGovde(rota, o), departure_date: gidis, return_date: gunEkle(gidis, o.gece) };
}

function tutarOku(f) {
  const n = f && Number(f.amount);
  return Number.isFinite(n) && n > 0 && f.currency === 'TRY' ? Math.round(n) : null;
}

// Tarih taraması yanıtı → [[gidiş, tutar|null], ...]
export function takvimOku(yanit) {
  return (Array.isArray(yanit?.dates) ? yanit.dates : [])
    .filter((d) => tarihGecerli(d.departure_date))
    .map((d) => [d.departure_date, d.status === 'priced' ? tutarOku(d.price) : null]);
}

export function enUcuzGunler(takvim, n = KESIN_GUN) {
  return takvim.filter((g) => g[1] !== null)
    .sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, n).map((g) => g[0]);
}

function yonOku(y) {
  const s = Array.isArray(y?.segments) ? y.segments : [];
  if (!s.length) return null;
  return {
    kalkis: s[0].departure_time_local?.slice(0, 16) ?? null,
    varis: s[s.length - 1].arrival_time_local?.slice(0, 16) ?? null,
    sure: Number.isFinite(y.duration_minutes) ? y.duration_minutes : null,
    aktarma: s.length - 1,
    uzerinden: s.slice(0, -1).map((x) => x.arrival_airport),
    ucuslar: s.map((x) => x.marketing_carrier_code + x.flight_number),
    kodlar: s.map((x) => x.marketing_carrier_code),
    adlar: s.map((x) => x.marketing_carrier_name || x.marketing_carrier_code)
  };
}

export function secenekOku(it) {
  const tutar = tutarOku(it?.price);
  const gidis = yonOku(it?.outbound);
  const donus = yonOku(it?.inbound);
  if (tutar === null || !gidis || !donus) return null;
  // THY uçuşu: iki yönde de İstanbul bacağı THY ile. Aktarmalı rotalarda diğer bacak
  // ortak havayoluyla olabilir; bu durum ayrıca belirtilir.
  const thy = gidis.kodlar[0] === THY && donus.kodlar[donus.kodlar.length - 1] === THY;
  const havayollari = [...new Set([...gidis.adlar, ...donus.adlar])];
  const ortak = thy && [...gidis.kodlar, ...donus.kodlar].some((k) => k !== THY);
  for (const y of [gidis, donus]) { delete y.kodlar; delete y.adlar; }
  const b = it.price_context;
  return {
    tutar, thy, ortak, havayollari, gidis, donus,
    dogrulandi: it.price.status === 'verified',
    duzey: ['low', 'typical', 'high'].includes(b?.level) ? b.level : null,
    olagan: Number.isFinite(b?.typical_low) && Number.isFinite(b?.typical_high) ? [Math.round(b.typical_low), Math.round(b.typical_high)] : null
  };
}

function enUcuzu(liste) {
  // Doğrulanmış fiyat varken doğrulanmamışa bakılmaz.
  const d = liste.filter((s) => s.dogrulandi);
  return (d.length ? d : liste).reduce((a, s) => (a === null || s.tutar < a.tutar ? s : a), null);
}

// Kesin arama yanıtı → o günün en ucuz THY uçuşu ve havayolundan bağımsız en ucuz seçenek.
export function kesinOku(yanit, gidis, gece) {
  const s = (Array.isArray(yanit?.itineraries) ? yanit.itineraries : []).map(secenekOku).filter(Boolean);
  return { gidis, donus: gunEkle(gidis, gece), secenek: s.length, thy: enUcuzu(s.filter((x) => x.thy)), enUcuz: enUcuzu(s) };
}

// Hata yanıtını sınıflandırır. gecici: yeniden denenir; anahtar/kota: bütün tarama durur.
export function hataSinifla(durum, govde) {
  const kod = govde?.error?.code || '';
  if (durum === 401) return { tur: 'anahtar', ileti: 'Uçuş servisi anahtarı tanınmadı.' };
  if (durum === 403) return { tur: 'anahtar', ileti: 'Uçuş servisi hesabının e-postası doğrulanmamış.' };
  if (durum === 402) return { tur: 'kota', ileti: 'Ücretsiz arama hakkı bitti.' };
  if (durum === 429) return { tur: 'kota', ileti: 'Uçuş servisindeki harcama sınırına ulaşıldı.' };
  if (kod === 'unsupported_search') return { tur: 'kalici', ileti: 'Bu rota ve tarihler için arama desteklenmiyor.' };
  if (durum === 400 || durum === 422) return { tur: 'kalici', ileti: 'Uçuş servisi aramayı kabul etmedi: ' + String(govde?.error?.message || kod).slice(0, 160) };
  return { tur: 'gecici', ileti: 'Uçuş servisi şu an yanıt vermiyor.' };
}

export function rotaDenetle(g) {
  const kod = (k, ad) => {
    const d = String(k || '').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(d)) throw new GirdiHatasi(ad + ' için üç harfli havalimanı kodu girin.');
    return d;
  };
  const metin = (m, ust) => String(m || '').trim().replace(/\s+/g, ' ').slice(0, ust);
  const kalkis = kod(g.kalkis, 'Kalkış');
  const varis = kod(g.varis, 'Varış');
  if (kalkis === varis) throw new GirdiHatasi('Kalkış ve varış aynı olamaz.');
  const bolge = metin(g.bolge, 30);
  if (!bolge) throw new GirdiHatasi('Bölge seçin.');
  const a = g.max_aktarma;
  const max_aktarma = a === null || a === undefined || a === '' ? null : tamSayi(a, 'Aktarma', 0, 2);
  return { kalkis, varis, kalkis_sehir: metin(g.kalkis_sehir, 60) || kalkis, varis_sehir: metin(g.varis_sehir, 60) || varis, bolge, max_aktarma };
}

// Bir sonucu tanımlayan ölçütler. Aynı anahtar aynı aramadır; dönemler ve serbest arama ortak kullanır.
export function olcutAnahtari(rota, o) {
  return [o.bas, o.bit, o.gece, o.yolcu, o.kabin, rota.max_aktarma ?? '-'].join('|');
}

export const EN_COK_DONEM = 12;

// Dönem: adı, gidiş aralığı, gece, yolcu, kabin ve rotaları olan kayıtlı arama.
export function donemDenetle(g, bugun, rotaAnahtarlari) {
  const ad = String(g.ad || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (!ad) throw new GirdiHatasi('Döneme bir ad verin.');
  const o = olcutDenetle(g, bugun);
  const rotalar = [...new Set(Array.isArray(g.rotalar) ? g.rotalar.map(String) : [])].filter((k) => rotaAnahtarlari.includes(k));
  if (!rotalar.length) throw new GirdiHatasi('Dönem için en az bir rota seçin.');
  return { ad, ...o, rotalar };
}

// ---------- yıl görünümü ----------
export const YIL_GUN = 329; // bugünden başlayan gün sayısı (servisin sınırı 329 gün sonrası)
export const YIL_TAZE_SAAT = 7 * 24;

export function yilOlcutu(g) {
  const kabin = g.kabin || 'economy';
  if (!KABINLER.includes(kabin)) throw new GirdiHatasi('Kabin sınıfı tanınmadı.');
  return { gece: tamSayi(g.gece, 'Gece sayısı', 1, 30), yolcu: tamSayi(g.yolcu ?? 1, 'Yolcu sayısı', 1, 9), kabin };
}

export function yilAnahtari(rota, o) {
  return [o.gece, o.yolcu, o.kabin, rota.max_aktarma ?? '-'].join('|');
}

// Takvim → [[ay, en düşük tutar|null, günü|null], ...]
export function ayOzeti(takvim) {
  const m = new Map();
  for (const [g, t] of takvim) {
    const a = g.slice(0, 7);
    if (!m.has(a)) m.set(a, [a, null, null]);
    const x = m.get(a);
    if (t !== null && (x[1] === null || t < x[1])) { x[1] = t; x[2] = g; }
  }
  return [...m.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
