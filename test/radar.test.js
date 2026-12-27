import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as m from '../src/mantik.js';
import { BlobNotFoundError, BlobPreconditionFailedError } from '@vercel/blob';
import { blobDepo, guncelle } from '../src/depo.js';
import { radarKur, ignavArayici, ServisHatasi, GUNLUK_SINIR } from '../src/radar.js';
import middleware, { oturumVar, _bellegiSifirla } from '../middleware.js';

const SIMDI = Date.parse('2026-12-27T18:00:00Z');
const ANAHTAR = '2027-01-20|2027-01-27|7|1|economy|0';
const O = { bas: '2027-01-20', bit: '2027-01-27', gece: 7, yolcu: 1, kabin: 'economy' };

function bacak(kodlar, yollar) {
  return { duration_minutes: 600, segments: kodlar.map((k, i) => ({ marketing_carrier_code: k, marketing_carrier_name: k === 'TK' ? 'Turkish Airlines' : k, flight_number: '1', arrival_airport: yollar?.[i] || 'XXX', departure_time_local: '2027-01-20T10:00:00', arrival_time_local: '2027-01-20T20:00:00' })) };
}
const teklif = (tutar, g, d, status = 'verified', currency = 'TRY') => ({ price: { amount: tutar, currency, status }, price_context: { level: 'high', typical_low: 26611, typical_high: 52722 }, outbound: bacak(g), inbound: bacak(d) });

// Bellekte depo; surum denetimi Blob'daki gibi.
function sahteDepo() {
  const k = new Map(); let n = 0;
  return {
    k,
    async oku(y) { const v = k.get(y); return v ? { veri: JSON.parse(v.m), surum: v.s } : { veri: null, surum: null }; },
    async yaz(y, veri, surum, zorla) { await null; const v = k.get(y); if (!zorla && (v?.s ?? null) !== surum) return false; k.set(y, { m: JSON.stringify(veri), s: 's' + ++n }); return true; }
  };
}
function sahteAra(fiyat = (g) => 50000 - Number(g.slice(8)) * 100) {
  const cagri = [];
  const ara = async (uc, g) => {
    cagri.push([uc, g]);
    if (uc === 'cheapest-dates') {
      const dates = [];
      for (let t = g.departure_date_range.start; t <= g.departure_date_range.end; t = m.gunEkle(t, 1)) dates.push({ departure_date: t, status: 'priced', price: { amount: fiyat(t), currency: 'TRY' } });
      return { dates };
    }
    return { itineraries: [teklif(fiyat(g.departure_date), ['CZ'], ['CZ']), teklif(fiyat(g.departure_date) + 9000, ['TK'], ['TK'])] };
  };
  return { ara, cagri };
}
const kur = (ek = {}) => { const depo = sahteDepo(); const s = sahteAra(); return { depo, ...s, calistir: radarKur({ depo, ara: s.ara, saat: () => SIMDI, ...ek }) }; };

test('ölçüt denetimi', () => {
  const d = (x) => () => m.olcutDenetle({ ...O, ...x }, '2026-12-27');
  assert.deepEqual(d({})(), O);
  for (const x of [{ bas: '2026-12-26' }, { bit: '2027-01-19' }, { bas: '2027-02-30' }, { bit: '2027-05-01' }, { gece: 0 }, { gece: null }, { gece: 1.5 }, { yolcu: 10 }, { kabin: 'x' }, { bas: '2027-12-01', bit: '2027-12-05' }]) assert.throws(d(x), m.GirdiHatasi, JSON.stringify(x));
});

test('aralık parçalanır ve arama sayısı doğru', () => {
  assert.equal(m.aramaSayisi('2027-01-20', '2027-01-27'), 3);
  assert.equal(m.aramaSayisi('2027-01-20', '2027-01-20'), 2);
  assert.equal(m.aramaSayisi('2027-01-01', '2027-01-31'), 3);
  assert.equal(m.aramaSayisi('2027-01-01', '2027-02-01'), 4);
  assert.deepEqual(m.parcala('2027-01-01', '2027-02-01'), [{ start: '2027-01-01', end: '2027-01-31' }, { start: '2027-02-01', end: '2027-02-01' }]);
});

test('kesin yanıttan THY ve en ucuz ayrı okunur', () => {
  const k = m.kesinOku({ itineraries: [teklif(54134, ['CZ'], ['CZ']), teklif(77166, ['TK'], ['TK']), teklif(63517, ['TK'], ['TK']), teklif(100, ['TK'], ['TK'], 'unverified'), teklif(5, ['TK'], ['TK'], 'verified', 'USD')] }, '2027-01-20', 7);
  assert.equal(k.enUcuz.tutar, 54134); assert.equal(k.thy.tutar, 63517); assert.equal(k.donus, '2027-01-27'); assert.deepEqual(k.thy.olagan, [26611, 52722]);
});

test('ortak havayolu aktarmalı THY uçuşu sayılır ve işaretlenir', () => {
  const s = m.secenekOku(teklif(1, ['TK', 'UA'], ['UA', 'TK']));
  assert.equal(s.thy, true); assert.equal(s.ortak, true); assert.equal(s.gidis.aktarma, 1);
  assert.equal(m.secenekOku(teklif(1, ['LH', 'TK'], ['TK', 'LH'])).thy, false);
  assert.equal(m.secenekOku(teklif(1, ['TK'], ['LH'])).thy, false);
});

test('tarama: 3 arama harcar, sonuç ve sayaç kaydedilir, 24 saat içinde tekrar harcamaz', async () => {
  const x = kur();
  const [kod, y] = await x.calistir({ islem: 'tara', rota: 'IST-CAN', ...O });
  assert.equal(kod, 200); assert.equal(y.tarama.durum, 'tamam'); assert.equal(y.tarama.arama, 3); assert.equal(y.kota.harcanan, 43);
  assert.deepEqual(y.tarama.kesin.map((k) => k.gidis), ['2027-01-27', '2027-01-26']);
  assert.equal(x.cagri[0][1].max_stops, 0); assert.equal(x.cagri[1][1].airlines_include, undefined); assert.equal(x.cagri[1][1].market, 'TR');
  const [, z] = await x.calistir({ islem: 'tara', rota: 'IST-CAN', ...O });
  assert.equal(z.kayitli, true); assert.equal(x.cagri.length, 3);
  await x.calistir({ islem: 'tara', rota: 'IST-CAN', ...O, yeniden: true });
  assert.equal(x.cagri.length, 6);
  await x.calistir({ islem: 'tara', rota: 'IST-CAN', ...O, gece: 8 });
  assert.equal(x.cagri.length, 9);
  const [, g] = await x.calistir({ islem: 'gecmis', rota: 'IST-CAN' });
  assert.equal(g.gecmis.length, 12); assert.deepEqual([...new Set(g.gecmis.map((s) => s.tur))], ['thy', 'diger']);
});

test('aynı anda biten taramalar birbirini ezmez', async () => {
  const x = kur();
  const r = await Promise.all(['CAN', 'HKG', 'PEK', 'ICN', 'NRT', 'BER'].map((v) => x.calistir({ islem: 'tara', rota: 'IST-' + v, ...O })));
  assert.ok(r.every(([k]) => k === 200));
  const [, d] = await x.calistir({ islem: 'durum' });
  assert.equal(Object.keys(d.sonuclar).length, 6); assert.equal(d.kota.harcanan, 40 + 18);
});

test('ilk adım başarısızsa önceki sonuç korunur; ikinci adım başarısızsa kısmi kaydedilir', async () => {
  const depo = sahteDepo(); const s = sahteAra(); let mod = 'tamam';
  const ara = async (uc, g) => { if (mod === 'hepsi' || (mod === 'kesin' && uc === 'round-trip')) throw new ServisHatasi(mod === 'hepsi' ? 'gecici' : 'kota', 'x'); return s.ara(uc, g); };
  const c = radarKur({ depo, ara, saat: () => SIMDI });
  await c({ islem: 'tara', rota: 'IST-CAN', ...O });
  mod = 'hepsi';
  assert.equal((await c({ islem: 'tara', rota: 'IST-CAN', ...O, yeniden: true }))[0], 502);
  assert.equal((await c({ islem: 'durum' }))[1].sonuclar['IST-CAN'][ANAHTAR].durum, 'tamam');
  assert.equal((await c({ islem: 'durum' }))[1].kota.harcanan, 43);
  mod = 'kesin';
  const [, y] = await c({ islem: 'tara', rota: 'IST-CAN', ...O, yeniden: true });
  assert.equal(y.tarama.durum, 'kismi'); assert.equal(y.tarama.arama, 1); assert.equal(y.dur, 'x');
  mod = 'tamam';
  assert.equal((await c({ islem: 'tara', rota: 'IST-CAN', ...O }))[1].kayitli, false, 'kısmi sonuç taze sayılmaz');
});

test('tek gün: 1 arama, aralık dışı reddedilir', async () => {
  const x = kur();
  assert.equal((await x.calistir({ islem: 'gun', ...O, rota: 'IST-CAN', gidis: '2027-01-22' }))[0], 400);
  await x.calistir({ islem: 'tara', rota: 'IST-CAN', ...O });
  const [k, y] = await x.calistir({ islem: 'gun', ...O, rota: 'IST-CAN', gidis: '2027-01-22' });
  assert.equal(k, 200); assert.equal(y.kota.harcanan, 44); assert.equal(y.tarama.kesin.length, 3);
  assert.equal((await x.calistir({ islem: 'gun', ...O, rota: 'IST-CAN', gidis: '2027-03-22' }))[0], 400);
});

test('rota ekle, düzenle, sil', async () => {
  const x = kur(); const r = { kalkis: 'ist', varis: 'bkk', varis_sehir: 'Bangkok', bolge: 'Asya', max_aktarma: '0' };
  assert.equal((await x.calistir({ islem: 'rota_kaydet', ...r }))[1].rotalar.length, 27);
  assert.equal((await x.calistir({ islem: 'rota_kaydet', ...r }))[0], 400);
  const [, d] = await x.calistir({ islem: 'rota_kaydet', ...r, eski: 'IST-BKK', max_aktarma: '' });
  assert.equal(d.rotalar.length, 27); assert.equal(d.rotalar.at(-1).max_aktarma, null);
  assert.equal((await x.calistir({ islem: 'rota_sil', rota: 'IST-BKK' }))[1].rotalar.length, 26);
  assert.equal((await x.calistir({ islem: 'rota_sil', rota: 'IST-BKK' }))[0], 400);
  assert.equal((await x.calistir({ islem: 'rota_kaydet', ...r, varis: 'B1' }))[0], 400);
  assert.equal((await x.calistir({ islem: 'constructor' }))[0], 400);
  assert.equal((await x.calistir(null))[0], 400);
});

test('günlük emniyet sınırı', async () => {
  const x = kur();
  await x.calistir({ islem: 'rota_sil', rota: 'IST-HAV' });
  const d = await x.depo.oku('durum.json'); d.veri.gunluk = { gun: '2026-12-27', adet: GUNLUK_SINIR - 2 }; await x.depo.yaz('durum.json', d.veri, d.surum);
  const [k, y] = await x.calistir({ islem: 'tara', rota: 'IST-CAN', ...O });
  assert.equal(k, 502); assert.equal(y.tur, 'kota'); assert.equal(x.cagri.length, 0);
});

test('uçuş servisi: geçici hata yeniden denenir, kota ve anahtar hatası denenmez, anahtar sızmaz', async () => {
  process.env.IGNAV_KEY = 'gizli-anahtar';
  const yanit = (s, j) => new Response(JSON.stringify(j), { status: s });
  let n = 0;
  assert.deepEqual(await ignavArayici(async () => (++n < 3 ? yanit(424, { error: { code: 'unable_to_complete_request' } }) : yanit(200, { a: 1 })), 1)('x', {}, Date.now() + 9e4), { a: 1 });
  for (const [s, tur] of [[402, 'kota'], [429, 'kota'], [401, 'anahtar'], [400, 'kalici']]) {
    n = 0;
    await assert.rejects(ignavArayici(async () => { n++; return yanit(s, { error: { code: 'k', message: 'm' } }); }, 1)('x', {}, Date.now() + 9e4), (e) => e.tur === tur && !e.message.includes('gizli'));
    assert.equal(n, 1);
  }
  delete process.env.IGNAV_KEY;
  await assert.rejects(ignavArayici()('x', {}, Date.now() + 9e4), (e) => e.tur === 'anahtar');
});

test('giriş kapısı', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const eski = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ anahtar: publicKey.export({ format: 'der', type: 'spki' }).toString('base64') }));
  try {
    _bellegiSifirla();
    const uret = (v) => { const g = Buffer.from(JSON.stringify(v)).toString('base64url'); return g + '.' + crypto.sign(null, Buffer.from(g), privateKey).toString('base64url'); };
    const iyi = uret({ t: 'oturum', b: Date.now() + 1e6 });
    assert.equal(await oturumVar('a=1; bb_oturum=' + iyi), true);
    assert.equal(await oturumVar('bb_oturum=' + uret({ t: 'bekleyen', b: Date.now() + 1e6 })), false);
    assert.equal(await oturumVar('bb_oturum=' + uret({ t: 'oturum', b: Date.now() - 1 })), false);
    assert.equal(await oturumVar('bb_oturum=' + iyi.slice(0, -4) + 'AAAA'), false);
    assert.equal(await oturumVar(''), false);
    const ist = (u, c) => middleware(new Request(u, { headers: c ? { cookie: c } : {} }));
    const a = await ist('https://ucus.bbasaran.net/');
    assert.equal(a.status, 302); assert.equal(a.headers.get('location'), 'https://panel.bbasaran.net/giris?geri=' + encodeURIComponent('https://ucus.bbasaran.net/'));
    assert.equal((await ist('https://ucus.bbasaran.net/api/radar')).status, 401);
    assert.equal((await ist('https://ucus.bbasaran.net/', 'bb_oturum=' + iyi)).headers.get('x-middleware-next'), '1');
  } finally { globalThis.fetch = eski; }
});

// Blob davranışı: get() zayıf etiket verir, ifMatch yalnızca head()'in etiketini kabul eder.
function sahteBlob({ bozuk = false } = {}) {
  let v = null, n = 0; const sayi = { ret: 0 };
  return {
    sayi,
    head: async () => { if (!v) throw new BlobNotFoundError(); return { etag: '"e' + n + '"' }; },
    get: async () => (v ? { stream: new Response(v).body, blob: { etag: 'W/"e' + n + '"' } } : null),
    put: async (y, m, o) => {
      if (v && !o.ifMatch && !o.allowOverwrite) throw new Error('This blob already exists');
      if (o.ifMatch && (bozuk || o.ifMatch !== '"e' + n + '"')) { sayi.ret++; throw new BlobPreconditionFailedError(); }
      v = m; n++;
    }
  };
}

test('Blob kaydı: ilk yazma, sonraki güncellemeler ve eşzamanlı yazma', async () => {
  const b = sahteBlob(); const d = blobDepo(b);
  await guncelle(d, 'x', () => ({ a: 0 }), (v) => { v.a++; });
  await guncelle(d, 'x', () => ({ a: 0 }), (v) => { v.a++; });
  assert.equal(b.sayi.ret, 0, 'head etiketi ilk denemede eşleşir');
  await Promise.all([1, 2, 3].map(() => guncelle(d, 'x', () => ({}), (v) => { v.a++; })));
  assert.equal((await d.oku('x')).veri.a, 5);
});

test('Blob kaydı: etiket karşılaştırması bozuksa veri yine yazılır', async () => {
  const d = blobDepo(sahteBlob({ bozuk: true }));
  await guncelle(d, 'x', () => ({ a: 0 }), (v) => { v.a++; });
  await guncelle(d, 'x', () => ({ a: 0 }), (v) => { v.a++; });
  assert.equal((await d.oku('x')).veri.a, 2);
});

test('kayıt yazılamazsa tarama sonucu yine döner; eski sayaç bir kez düzeltilir', async () => {
  const x = kur();
  await x.calistir({ islem: 'tara', rota: 'IST-CAN', ...O });
  const d = await x.depo.oku('durum.json'); delete d.veri.sayimDuzeltme; await x.depo.yaz('durum.json', d.veri, d.surum);
  assert.equal((await x.calistir({ islem: 'durum' }))[1].kota.harcanan, 55);
  await x.calistir({ islem: 'tara', rota: 'IST-HKG', ...O });
  assert.equal((await x.calistir({ islem: 'durum' }))[1].kota.harcanan, 58);
  const yaz = x.depo.yaz; x.depo.yaz = async () => { throw new Error('depo kapalı'); };
  const [k, y] = await x.calistir({ islem: 'tara', rota: 'IST-PEK', ...O });
  x.depo.yaz = yaz;
  assert.equal(k, 200); assert.equal(y.tarama.kesin.length, 2); assert.match(y.tarama.uyari, /kaydedilemedi/); assert.equal(y.kota.harcanan, 61);
});

const DONEM = { ad: 'Yaz tatili', bas: '2027-07-01', bit: '2027-07-20', gece: 10, yolcu: 2, kabin: 'economy', rotalar: ['IST-CAN', 'IST-JFK', 'IST-JFK', 'IST-YOK'] };

test('farklı ölçütlerin sonuçları birbirini silmez, aynı ölçüt ortak kullanılır', async () => {
  const x = kur(); const D2 = { ...O, bas: '2027-03-05', bit: '2027-03-09', gece: 5 };
  await x.calistir({ islem: 'tara', rota: 'IST-CAN', ...O });
  await x.calistir({ islem: 'tara', rota: 'IST-CAN', ...D2 });
  assert.equal(Object.keys((await x.calistir({ islem: 'durum' }))[1].sonuclar['IST-CAN']).length, 2);
  assert.equal((await x.calistir({ islem: 'tara', rota: 'IST-CAN', ...O }))[1].kayitli, true);
  assert.equal(x.cagri.length, 6);
  const [, g] = await x.calistir({ islem: 'gun', rota: 'IST-CAN', gidis: '2027-03-06', ...D2 });
  assert.equal(g.tarama.kesin.length, 3); assert.equal(g.tarama.gece, 5);
});

test('dönem: ekle, düzenle, sil ve denetimler', async () => {
  const x = kur(); const c = (g) => x.calistir(g);
  assert.deepEqual((await c({ islem: 'durum' }))[1].donemler.map((d) => [d.ad, d.rotalar.length]), [['Ocak tatili', 9], ['Ramazan Bayramı', 6]]);
  const [k, y] = await c({ islem: 'donem_kaydet', ...DONEM });
  assert.equal(k, 200); assert.equal(y.donemler.length, 3);
  const yaz = y.donemler[2]; assert.deepEqual(yaz.rotalar, ['IST-CAN', 'IST-JFK']); assert.equal(yaz.yolcu, 2);
  assert.equal((await c({ islem: 'donem_kaydet', ...DONEM, ad: 'YAZ TATİLİ' }))[0], 400);
  for (const b of [{ ad: ' ' }, { ad: 'B', rotalar: [] }, { ad: 'B', bit: '2027-06-01' }, { ad: 'B', id: 'yok' }, { ad: 'B', bit: '2027-12-30' }]) assert.equal((await c({ islem: 'donem_kaydet', ...DONEM, ...b }))[0], 400, JSON.stringify(b));
  const [, z] = await c({ islem: 'donem_kaydet', ...DONEM, id: yaz.id, bas: '2027-01-05', bit: '2027-01-10' });
  assert.equal(z.donemler.length, 3); assert.equal(z.donemler[0].id, yaz.id, 'tarihe göre sıralanır');
  assert.equal((await c({ islem: 'donem_sil', id: yaz.id }))[1].donemler.length, 2);
  assert.equal((await c({ islem: 'donem_sil', id: yaz.id }))[0], 400);
  for (let i = 0; i < 10; i++) assert.equal((await c({ islem: 'donem_kaydet', ...DONEM, ad: 'D' + i }))[0], 200);
  assert.equal((await c({ islem: 'donem_kaydet', ...DONEM, ad: 'fazla' }))[0], 400);
});

test('rota değişikliği dönemlere yansır', async () => {
  const x = kur(); const r = { kalkis: 'IST', varis: 'BKK', bolge: 'Asya', max_aktarma: '0' };
  const oc = async () => (await x.calistir({ islem: 'durum' }))[1].donemler[0].rotalar;
  await x.calistir({ islem: 'rota_kaydet', ...r, donem: 'ocak-2027' });
  assert.ok((await oc()).includes('IST-BKK'));
  await x.calistir({ islem: 'rota_kaydet', ...r, eski: 'IST-BKK', varis: 'SIN', donem: 'ocak-2027' });
  const l = await oc(); assert.ok(l.includes('IST-SIN') && !l.includes('IST-BKK')); assert.equal(l.length, 10);
  await x.calistir({ islem: 'rota_sil', rota: 'IST-SIN' });
  assert.equal((await oc()).length, 9);
});

test('kayıtlı rota başka bir döneme eklenir, dönemden çıkarılınca silinmez', async () => {
  const x = kur(); const r = { kalkis: 'IST', varis: 'DOH', varis_sehir: 'Doha', bolge: 'Orta Doğu', max_aktarma: '0' };
  await x.calistir({ islem: 'rota_kaydet', ...r });
  const [k, y] = await x.calistir({ islem: 'rota_kaydet', ...r, bolge: 'Asya', max_aktarma: '1', donem: 'ocak-2027' });
  assert.equal(k, 200); assert.equal(y.rotalar.length, 27); assert.ok(y.donemler[0].rotalar.includes('IST-DOH'));
  assert.equal(y.rotalar.at(-1).max_aktarma, 0); assert.equal(y.bolge, 'Orta Doğu'); assert.match(y.bilgi, /Doha.*eklendi.*değişmedi/);
  const [k2, h] = await x.calistir({ islem: 'rota_kaydet', ...r, donem: 'ocak-2027' });
  assert.equal(k2, 400); assert.match(h.hata, /bu dönemde zaten var/);
  assert.match((await x.calistir({ islem: 'rota_kaydet', ...r }))[1].hata, /zaten listede, Orta Doğu/);
  const [, c] = await x.calistir({ islem: 'donem_rota_cikar', donem: 'ocak-2027', rota: 'IST-DOH' });
  assert.ok(!c.donemler[0].rotalar.includes('IST-DOH')); assert.equal(c.rotalar.length, 27);
  assert.equal((await x.calistir({ islem: 'donem_rota_cikar', donem: 'ocak-2027', rota: 'IST-DOH' }))[0], 400);
});

test('önceki sürümün kaydı taşınır; geçmiş ve fazla sonuçlar atılır', async () => {
  const x = kur();
  const t = (o) => ({ ...O, max_aktarma: 0, zaman: '2026-12-27T17:00:00.000Z', durum: 'tamam', takvim: [], kesin: [], arama: 3, ...o });
  await x.depo.yaz('durum.json', { rotalar: [{ kalkis: 'IST', varis: 'CAN', kalkis_sehir: 'İ', varis_sehir: 'G', bolge: 'Asya', max_aktarma: 0 }], taramalar: { 'IST-CAN': t({}) }, harcanan: 67, gunluk: { gun: '', adet: 0 }, sayimDuzeltme: true }, null);
  const [, d] = await x.calistir({ islem: 'durum' });
  assert.equal(d.sonuclar['IST-CAN'][ANAHTAR].arama, 3); assert.equal(d.kota.harcanan, 67);
  assert.deepEqual(d.donemler.map((y) => y.rotalar), [['IST-CAN']]);
  assert.equal((await x.calistir({ islem: 'tara', rota: 'IST-CAN', ...O }))[1].kayitli, true);
  await x.calistir({ islem: 'tara', rota: 'IST-CAN', bas: '2027-01-23', bit: '2027-01-31', gece: 7 });
  for (let i = 1; i <= 12; i++) await x.calistir({ islem: 'tara', rota: 'IST-CAN', ...O, gece: 7 + i });
  const s = (await x.calistir({ islem: 'durum' }))[1].sonuclar['IST-CAN'];
  assert.equal(Object.keys(s).length, 8); assert.ok(s['2027-01-23|2027-01-31|7|1|economy|0'], 'dönemin sonucu korunur');
});

const Y = { rota: 'IST-CAN', gece: 7, yolcu: 1, kabin: 'economy' };

test('yıl: 11 arama, aylık özet, bir hafta taze, ana kayıtta günler durmaz', async () => {
  const x = kur();
  const [k, y] = await x.calistir({ islem: 'yil', ...Y });
  assert.equal(k, 200); assert.equal(y.yil.arama, 11); assert.equal(y.kota.harcanan, 51); assert.equal(y.yil.durum, 'tamam');
  assert.equal(y.yil.takvim.length, 329); assert.equal(y.yil.takvim[0][0], '2026-12-27'); assert.equal(y.yil.takvim.at(-1)[0], '2027-11-20');
  assert.equal(new Set(y.yil.takvim.map((t) => t[0])).size, 329);
  assert.equal(y.ozet.aylar.length, 12); assert.deepEqual(y.ozet.aylar[1], ['2027-01', 46900, '2027-01-31']);
  assert.equal((await x.calistir({ islem: 'yil', ...Y }))[1].kayitli, true); assert.equal(x.cagri.length, 11);
  await x.calistir({ islem: 'yil', ...Y, gece: 10 }); assert.equal(x.cagri.length, 22);
  const [, d] = await x.calistir({ islem: 'durum' });
  assert.equal(Object.keys(d.yillar['IST-CAN']).length, 2); assert.equal(d.yillar['IST-CAN']['7|1|economy|0'].takvim, undefined);
  assert.equal((await x.calistir({ islem: 'yil_oku', ...Y }))[1].yil.takvim.length, 329);
  await x.calistir({ islem: 'rota_sil', rota: 'IST-CAN' });
  assert.equal((await x.calistir({ islem: 'durum' }))[1].yillar['IST-CAN'], undefined);
  for (const b of [{ gece: 31 }, { gece: 0 }, { kabin: 'x' }, { rota: 'IST-XXX' }]) assert.equal((await x.calistir({ islem: 'yil', ...Y, rota: 'IST-HKG', ...b }))[0], 400);
});

test('yıl: yarım kalan taramada yalnızca eksik parçalar aranır; desteklenmeyen aralık fiyatsız sayılır', async () => {
  const s = sahteAra(); let bozuk = 'gecici';
  const ara = async (uc, g) => { if (uc === 'cheapest-dates' && g.departure_date_range.end === '2027-11-20' && bozuk) throw new ServisHatasi(bozuk, 'x.'); return s.ara(uc, g); };
  const c = radarKur({ depo: sahteDepo(), ara, saat: () => SIMDI });
  const [, a] = await c({ islem: 'yil', ...Y });
  assert.equal(a.yil.durum, 'kismi'); assert.equal(a.yil.arama, 10); assert.match(a.yil.uyari, /eksik/);
  bozuk = null;
  const [, b] = await c({ islem: 'yil', ...Y });
  assert.equal(b.yil.arama, 1); assert.equal(b.yil.durum, 'tamam'); assert.equal(b.yil.takvim.length, 329); assert.equal(b.kota.harcanan, 51);
  bozuk = 'kalici';
  const [, e] = await c({ islem: 'yil', ...Y, yeniden: true });
  assert.equal(e.yil.durum, 'tamam'); assert.equal(e.yil.takvim.at(-1)[1], null); assert.equal(e.yil.arama, 10);
  const hep = radarKur({ depo: sahteDepo(), ara: async () => { throw new ServisHatasi('kalici', 'olmaz'); }, saat: () => SIMDI });
  assert.deepEqual((await hep({ islem: 'yil', ...Y }))[0], 502);
});

test('yıl: tek günün kesin fiyatı', async () => {
  const x = kur();
  assert.equal((await x.calistir({ islem: 'yil_gun', ...Y, gidis: '2027-05-05' }))[0], 400);
  await x.calistir({ islem: 'yil', ...Y });
  const [k, y] = await x.calistir({ islem: 'yil_gun', ...Y, gidis: '2027-05-05' });
  assert.equal(k, 200); assert.equal(y.yil.kesin[0].thy.tutar, 58500); assert.equal(y.yil.kesin[0].donus, '2027-05-12'); assert.equal(y.kota.harcanan, 52);
  assert.equal((await x.calistir({ islem: 'yil_gun', ...Y, gidis: '2028-05-05' }))[0], 400);
  assert.equal((await x.calistir({ islem: 'gecmis', rota: 'IST-CAN' }))[1].gecmis.length, 2);
});
