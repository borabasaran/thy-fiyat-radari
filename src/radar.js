// Radarın işlemleri. depo ve ara (uçuş servisi) dışarıdan verilir; testlerde sahteleri kullanılır.
import {
  EN_COK_DONEM, YIL_GUN, YIL_TAZE_SAAT, ayOzeti, yilAnahtari, yilOlcutu, GirdiHatasi, TAZE_SAAT, UCRETSIZ_ARAMA, KESIN_GUN, aramaSayisi, donemDenetle, enUcuzGunler, gunEkle, hataSinifla,
  kesinGovdesi, kesinOku, olcutAnahtari, olcutDenetle, parcala, rotaDenetle, takvimGovdesi, takvimOku, tarihGecerli
} from './mantik.js';
import { guncelle } from './depo.js';
import { ILK_DONEMLER, ILK_ROTALAR, ONCEKI_HARCAMA } from './rotalar.js';

export const GUNLUK_SINIR = 300; // hatalı bir döngüye karşı emniyet
const DURUM = 'durum.json';
const EN_COK_GECMIS = 3000;
const EN_COK_YIL = 4; // rota başına saklanan en çok yıl taraması
const EN_COK_SONUC = 8; // rota başına saklanan en çok sonuç

export class ServisHatasi extends Error {
  constructor(tur, ileti) { super(ileti); this.tur = tur; }
}

const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
export const anahtar = (r) => r.kalkis + '-' + r.varis;
const gecmisYolu = (k) => 'gecmis/' + k + '.json';
const yilYolu = (k) => 'yil/' + k + '.json';
const enYeniler = (n, kayit) => Object.fromEntries(Object.entries(kayit).sort(([, a], [, b]) => (a.zaman < b.zaman ? 1 : -1)).slice(0, n));
export const bugunIstanbul = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(d);

function bosDurum() {
  return { rotalar: ILK_ROTALAR.map((r) => ({ ...r })), sonuclar: {}, yillar: {}, donemler: structuredClone(ILK_DONEMLER), harcanan: ONCEKI_HARCAMA, gunluk: { gun: '', adet: 0 }, sayimDuzeltme: true };
}

// Önceki sürümlerin kaydını bugünkü biçime getirir.
//   taramalar[rota] tek sonuçtu; artık sonuclar[rota][ölçüt] altında birden çok sonuç durur.
function tamamla(d) {
  // 27 Aralık 2026'da kaydedilemeyen dört taramanın harcadığı en çok 12 arama bir kez eklenir.
  if (!d.sayimDuzeltme) { d.harcanan += 12; d.sayimDuzeltme = true; }
  if (!d.sonuclar) {
    d.sonuclar = {};
    for (const [k, t] of Object.entries(d.taramalar || {})) d.sonuclar[k] = { [olcutAnahtari(t, t)]: t };
    delete d.taramalar;
  }
  d.yillar ||= {};
  if (!d.donemler) d.donemler = structuredClone(ILK_DONEMLER).map((x) => ({ ...x, rotalar: x.rotalar.filter((k) => d.rotalar.some((r) => anahtar(r) === k)) })).filter((x) => x.rotalar.length);
  return d;
}

// Tarihi geçen sonuçları ve rota başına fazla kayıtları atar; bir dönemin sonucu en son atılır.
function buda(d, bugun) {
  for (const r of d.rotalar) {
    const k = anahtar(r);
    if (!d.sonuclar[k]) continue;
    const donemlik = new Set(d.donemler.filter((x) => x.rotalar.includes(k)).map((x) => olcutAnahtari(r, x)));
    d.sonuclar[k] = Object.fromEntries(Object.entries(d.sonuclar[k])
      .filter(([, t]) => t.bit >= bugun)
      .sort(([a, x], [b, y]) => donemlik.has(b) - donemlik.has(a) || (x.zaman < y.zaman ? 1 : -1))
      .slice(0, Math.max(EN_COK_SONUC, donemlik.size)));
  }
}

function kota(d) {
  return { harcanan: d.harcanan, ucretsiz: UCRETSIZ_ARAMA, kalan: Math.max(0, UCRETSIZ_ARAMA - d.harcanan) };
}

function gorunum(d, simdi) {
  return { rotalar: d.rotalar, sonuclar: d.sonuclar, yillar: d.yillar, donemler: d.donemler, kota: kota(d), simdi: new Date(simdi).toISOString() };
}

// Ignav isteği. Başarısız istekler ücretsizdir; geçici hatada iki kez daha denenir.
export function ignavArayici(getir = fetch, beklemeMs = 1500) {
  return async function ara(uc, govde, sonZaman) {
    const gizli = process.env.IGNAV_KEY;
    if (!gizli) throw new ServisHatasi('anahtar', 'Uçuş servisi anahtarı henüz girilmemiş.');
    let son = null;
    for (let i = 0; i < 3; i++) {
      const kalan = sonZaman - Date.now();
      if (kalan < 3000) break;
      try {
        const r = await getir('https://ignav.com/api/fares/' + uc, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Api-Key': gizli.trim() },
          body: JSON.stringify(govde),
          signal: AbortSignal.timeout(Math.min(75000, kalan))
        });
        const metin = await r.text();
        let j = null;
        try { j = JSON.parse(metin); } catch (e) { /* aşağıda ele alınır */ }
        if (r.ok && j) return j;
        son = r.ok ? { tur: 'gecici', ileti: 'Uçuş servisi okunamayan bir yanıt verdi.' } : hataSinifla(r.status, j);
        console.error('Ignav', uc, r.status, j?.error?.code || metin.slice(0, 120));
        if (son.tur !== 'gecici') throw new ServisHatasi(son.tur, son.ileti);
      } catch (e) {
        if (e instanceof ServisHatasi) throw e;
        son = { tur: 'gecici', ileti: 'Uçuş servisine ulaşılamadı.' };
        console.error('Ignav', uc, e.name, e.message);
      }
      await bekle(beklemeMs * (i + 1));
    }
    throw new ServisHatasi('gecici', son?.ileti || 'Arama zamanında bitmedi.');
  };
}

export function radarKur({ depo, ara, saat = Date.now }) {
  const durumOku = async () => tamamla((await depo.oku(DURUM)).veri ?? bosDurum());
  const durumYaz = (degistir) => guncelle(depo, DURUM, bosDurum, (v) => { degistir(tamamla(v)); });
  const rotaBul = (d, k) => {
    const r = d.rotalar.find((x) => anahtar(x) === k);
    if (!r) throw new GirdiHatasi('Bu rota listede yok.');
    return r;
  };

  // Harcanan aramalar her durumda sayaca işlenir (sonuç kaydı başarısız olsa bile tek yazmada).
  function harca(d, adet) {
    const gun = bugunIstanbul(new Date(saat()));
    d.harcanan += adet;
    d.gunluk = { gun, adet: (d.gunluk?.gun === gun ? d.gunluk.adet : 0) + adet };
  }

  function gunlukDenetim(d, adet) {
    const gun = bugunIstanbul(new Date(saat()));
    if ((d.gunluk?.gun === gun ? d.gunluk.adet : 0) + adet > GUNLUK_SINIR) {
      throw new ServisHatasi('kota', 'Bugünkü emniyet sınırına (' + GUNLUK_SINIR + ' arama) ulaşıldı. Yarın sürdürebilirsiniz.');
    }
  }

  async function gecmiseEkle(rota, o, kesinler) {
    const olcum = new Date(saat()).toISOString();
    const satirlar = [];
    for (const k of kesinler) {
      for (const [s, tur] of [[k.thy, 'thy'], [k.enUcuz && !k.enUcuz.thy ? k.enUcuz : null, 'diger']]) {
        if (s) satirlar.push({ olcum, gidis: k.gidis, donus: k.donus, tutar: s.tutar, havayolu: s.havayollari.join(' + '), tur, yolcu: o.yolcu, kabin: o.kabin });
      }
    }
    if (!satirlar.length) return;
    await guncelle(depo, gecmisYolu(anahtar(rota)), () => [], (l) => l.concat(satirlar).slice(-EN_COK_GECMIS));
  }

  // Aynı ölçütlerle son 24 saatte yapılmış tam tarama varsa onu döndürür.
  const tazeMi = (t) => !!t && t.durum !== 'kismi' && saat() - Date.parse(t.zaman) < TAZE_SAAT * 3600000;

  async function tara(g) {
    const o = olcutDenetle(g, bugunIstanbul(new Date(saat())));
    const d = await durumOku();
    const rota = rotaBul(d, g.rota);
    const k = anahtar(rota);
    const oa = olcutAnahtari(rota, o);
    const eski = d.sonuclar[k]?.[oa];
    if (!g.yeniden && tazeMi(eski)) return { rota: k, tarama: eski, kota: kota(d), kayitli: true };
    gunlukDenetim(d, aramaSayisi(o.bas, o.bit));

    const sonZaman = saat() + 145000;
    let harcanan = 0;
    let uyari = null;
    let takvim = [];
    let kesin = [];
    let hata = null;

    const parcalar = await Promise.allSettled(parcala(o.bas, o.bit).map((p) => ara('cheapest-dates', takvimGovdesi(rota, o, p), sonZaman)));
    for (const p of parcalar) {
      if (p.status === 'fulfilled') { harcanan++; takvim = takvim.concat(takvimOku(p.value)); } else hata = hata || p.reason;
    }
    if (harcanan) {
      const gunler = enUcuzGunler(takvim, KESIN_GUN);
      // Önceki adım kota ya da anahtar hatası verdiyse yeni istek gönderilmez.
      if (!(hata && ['kota', 'anahtar'].includes(hata.tur))) {
        const s = await Promise.allSettled(gunler.map((x) => ara('round-trip', kesinGovdesi(rota, o, x), sonZaman).then((y) => kesinOku(y, x, o.gece))));
        for (const x of s) {
          if (x.status === 'fulfilled') { harcanan++; kesin.push(x.value); } else hata = hata || x.reason;
        }
      }
    }
    if (!harcanan) throw hata; // hiçbir istek başarılı değil: önceki sonuç korunur
    if (hata) uyari = hata.message + ' Sonuç eksik olabilir.';
    const fiyatli = takvim.some((x) => x[1] !== null);
    const tarama = {
      zaman: new Date(saat()).toISOString(), ...o, max_aktarma: rota.max_aktarma ?? null,
      durum: hata ? 'kismi' : fiyatli ? 'tamam' : 'bos', takvim, kesin, arama: harcanan, uyari
    };
    // Harcanan aramanın sonucu, kayıt başarısız olsa bile sayfaya döner.
    let yeni = d;
    try {
      yeni = await durumYaz((v) => {
        harca(v, harcanan);
        if (v.rotalar.some((x) => anahtar(x) === k)) {
          v.sonuclar[k] = { ...v.sonuclar[k], [oa]: tarama };
          buda(v, bugunIstanbul(new Date(saat())));
        }
      });
    } catch (e) {
      console.error('Tarama kaydedilemedi:', e.message);
      harca(yeni, harcanan);
      tarama.uyari = 'Sonuç kaydedilemedi, sayfa yenilenince görünmez.';
    }
    await gecmiseEkle(rota, o, kesin).catch((e) => console.error('Geçmiş yazılamadı:', e.message));
    return { rota: k, tarama, kota: kota(yeni), kayitli: false, dur: hata && ['kota', 'anahtar'].includes(hata.tur) ? hata.message : null };
  }

  // Takvimdeki tek bir günün kesin fiyatı (1 arama).
  async function gun(g) {
    const d = await durumOku();
    const rota = rotaBul(d, g.rota);
    const k = anahtar(rota);
    const oa = olcutAnahtari(rota, g);
    const t = Object.hasOwn(d.sonuclar[k] || {}, oa) ? d.sonuclar[k][oa] : null;
    if (!t) throw new GirdiHatasi('Önce bu rotayı tarayın.');
    if (!tarihGecerli(g.gidis) || g.gidis < t.bas || g.gidis > t.bit) throw new GirdiHatasi('Gün, taranan aralığın dışında.');
    if (g.gidis < bugunIstanbul(new Date(saat()))) throw new GirdiHatasi('Bu tarih geçmiş.');
    gunlukDenetim(d, 1);
    const sonuc = kesinOku(await ara('round-trip', kesinGovdesi(rota, t, g.gidis), saat() + 145000), g.gidis, t.gece);
    sonuc.zaman = new Date(saat()).toISOString();
    const yeni = await durumYaz((v) => {
      harca(v, 1);
      const s = v.sonuclar[k]?.[oa];
      // Bu arada rota başka ölçütlerle yeniden tarandıysa sonuç o taramaya karıştırılmaz.
      if (s && s.zaman === t.zaman) s.kesin = s.kesin.filter((x) => x.gidis !== g.gidis).concat(sonuc);
    });
    await gecmiseEkle(rota, t, [sonuc]).catch((e) => console.error('Geçmiş yazılamadı:', e.message));
    return { rota: k, tarama: yeni.sonuclar[k]?.[oa] ?? null, kota: kota(yeni) };
  }

  // Yıl görünümü: bugünden başlayarak YIL_GUN günün en düşük fiyatları. Aylık özet durum.json'da,
  // günler ayrı kayıtta durur. Yarım kalan taramada yalnızca eksik parçalar yeniden aranır.
  async function yil(g) {
    const o = yilOlcutu(g);
    const bas = bugunIstanbul(new Date(saat()));
    const bit = gunEkle(bas, YIL_GUN - 1);
    const d = await durumOku();
    const rota = rotaBul(d, g.rota);
    const k = anahtar(rota);
    const ya = yilAnahtari(rota, o);
    const eski = (await depo.oku(yilYolu(k))).veri?.[ya] ?? null;
    const yas = eski ? saat() - Date.parse(eski.zaman) : Infinity;
    if (!g.yeniden && eski && eski.durum !== 'kismi' && yas < YIL_TAZE_SAAT * 3600000 && d.yillar[k]?.[ya]) {
      return { rota: k, yil: eski, ozet: d.yillar[k][ya], kota: kota(d), kayitli: true };
    }
    const tamamlama = !g.yeniden && eski?.durum === 'kismi' && eski.bas === bas;
    let takvim = tamamlama ? eski.takvim : [];
    const parcalar = parcala(bas, bit).filter((p) => !takvim.some(([x]) => x >= p.start && x <= p.end));
    gunlukDenetim(d, parcalar.length);

    const sonZaman = saat() + 145000;
    let harcanan = 0;
    let hata = null;
    const s = await Promise.allSettled(parcalar.map((p) => ara('cheapest-dates', takvimGovdesi(rota, o, p), sonZaman)));
    s.forEach((x, i) => {
      if (x.status === 'fulfilled') { harcanan++; takvim = takvim.concat(takvimOku(x.value)); }
      else if (x.reason.tur === 'kalici') {
        // Servis bu aralığı hiç desteklemiyor (ör. çok uzak tarih): fiyatsız sayılır, yeniden denenmez.
        for (let t = parcalar[i].start; t <= parcalar[i].end; t = gunEkle(t, 1)) takvim = takvim.concat([[t, null]]);
      } else hata = x.reason;
    });
    if (!harcanan) throw hata || s.find((x) => x.status === 'rejected').reason;
    takvim.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const zaman = new Date(saat()).toISOString();
    const durum = hata ? 'kismi' : 'tamam';
    const kayit = { zaman, bas, bit, ...o, max_aktarma: rota.max_aktarma ?? null, durum, takvim, kesin: tamamlama ? eski.kesin : [], arama: harcanan, uyari: hata ? hata.message + ' Bazı aylar eksik, yeniden tarayınca yalnızca onlar aranır.' : null };
    const ozet = { zaman, durum, aylar: ayOzeti(takvim) };
    let yeni = d;
    try {
      await guncelle(depo, yilYolu(k), () => ({}), (v) => enYeniler(EN_COK_YIL, { ...v, [ya]: kayit }));
      yeni = await durumYaz((v) => {
        harca(v, harcanan);
        if (v.rotalar.some((x) => anahtar(x) === k)) v.yillar[k] = enYeniler(EN_COK_YIL, { ...v.yillar[k], [ya]: ozet });
      });
    } catch (e) {
      console.error('Yıl taraması kaydedilemedi:', e.message);
      harca(yeni, harcanan);
      kayit.uyari = 'Sonuç kaydedilemedi, sayfa yenilenince görünmez.';
    }
    return { rota: k, yil: kayit, ozet, kota: kota(yeni), kayitli: false, dur: hata && ['kota', 'anahtar'].includes(hata.tur) ? hata.message : null };
  }

  async function yilOku(g) {
    const rota = rotaBul(await durumOku(), g.rota);
    return { rota: g.rota, yil: (await depo.oku(yilYolu(g.rota))).veri?.[yilAnahtari(rota, yilOlcutu(g))] ?? null };
  }

  // Yıl görünümündeki bir günün kesin fiyatı (1 arama).
  async function yilGun(g) {
    const o = yilOlcutu(g);
    const bugun = bugunIstanbul(new Date(saat()));
    const d = await durumOku();
    const rota = rotaBul(d, g.rota);
    const k = anahtar(rota);
    const ya = yilAnahtari(rota, o);
    if (!tarihGecerli(g.gidis) || g.gidis < bugun || g.gidis > gunEkle(bugun, YIL_GUN)) throw new GirdiHatasi('Bu tarih aranamaz.');
    if (!(await depo.oku(yilYolu(k))).veri?.[ya]) throw new GirdiHatasi('Önce bu rotanın yılını tarayın.');
    gunlukDenetim(d, 1);
    const sonuc = kesinOku(await ara('round-trip', kesinGovdesi(rota, o, g.gidis), saat() + 145000), g.gidis, o.gece);
    sonuc.zaman = new Date(saat()).toISOString();
    const yeni = await durumYaz((v) => harca(v, 1));
    const detay = await guncelle(depo, yilYolu(k), () => ({}), (v) => {
      if (v[ya]) v[ya].kesin = v[ya].kesin.filter((x) => x.gidis !== g.gidis).concat(sonuc).slice(-20);
    });
    await gecmiseEkle(rota, o, [sonuc]).catch((e) => console.error('Geçmiş yazılamadı:', e.message));
    return { rota: k, yil: detay[ya] ?? null, kota: kota(yeni) };
  }

  async function rotaKaydet(g) {
    const r = rotaDenetle(g);
    const k = anahtar(r);
    let bilgi = null;
    let bolge = r.bolge;
    const yeni = await durumYaz((v) => {
      const eski = g.eski ? v.rotalar.findIndex((x) => anahtar(x) === g.eski) : -1;
      if (g.eski && eski < 0) throw new GirdiHatasi('Düzenlenen rota artık listede yok.');
      const dn = eski < 0 && g.donem ? v.donemler.find((x) => x.id === g.donem) : null;
      const varOlan = v.rotalar.find((x, i) => i !== eski && anahtar(x) === k);
      if (varOlan) {
        const ad = varOlan.varis_sehir + ' (' + k + ')';
        if (!dn) throw new GirdiHatasi(ad + ' zaten listede, ' + varOlan.bolge + ' bölgesinde.');
        if (dn.rotalar.includes(k)) throw new GirdiHatasi(ad + ' bu dönemde zaten var, ' + varOlan.bolge + ' bölgesinde.');
        // Rota kayıtlı ama bu dönemde değil: kayıtlı hâliyle döneme eklenir, ayarı değişmez.
        dn.rotalar.push(k);
        bolge = varOlan.bolge;
        bilgi = ad + ' döneme eklendi.' + ((varOlan.max_aktarma ?? null) !== r.max_aktarma ? ' Rota zaten kayıtlı olduğu için aktarma ayarı değişmedi.' : '');
        return;
      }
      if (eski < 0) v.rotalar.push(r);
      else {
        v.rotalar[eski] = r;
        if (g.eski !== k) {
          delete v.sonuclar[g.eski];
          delete v.yillar[g.eski];
          for (const x of v.donemler) x.rotalar = x.rotalar.map((y) => (y === g.eski ? k : y));
        }
      }
      // Bir dönem açıkken eklenen rota o döneme de girer.
      if (dn) dn.rotalar.push(k);
    });
    return { ...gorunum(yeni, saat()), bilgi, bolge };
  }

  // Rotayı silmeden yalnızca bir dönemden çıkarır.
  async function donemdenCikar(g) {
    const yeni = await durumYaz((v) => {
      const dn = v.donemler.find((x) => x.id === g.donem);
      if (!dn) throw new GirdiHatasi('Bu dönem artık yok.');
      if (!dn.rotalar.includes(g.rota)) throw new GirdiHatasi('Bu rota dönemde zaten yok.');
      dn.rotalar = dn.rotalar.filter((y) => y !== g.rota);
    });
    return gorunum(yeni, saat());
  }

  async function rotaSil(g) {
    const yeni = await durumYaz((v) => {
      rotaBul(v, g.rota);
      v.rotalar = v.rotalar.filter((x) => anahtar(x) !== g.rota);
      delete v.sonuclar[g.rota];
      delete v.yillar[g.rota];
      // Rotası kalmayan dönem de silinmez; düzenlenip yeni rota seçilebilir.
      for (const x of v.donemler) x.rotalar = x.rotalar.filter((y) => y !== g.rota);
    });
    return gorunum(yeni, saat());
  }

  async function donemKaydet(g) {
    const yeni = await durumYaz((v) => {
      const x = donemDenetle(g, bugunIstanbul(new Date(saat())), v.rotalar.map(anahtar));
      const i = g.id ? v.donemler.findIndex((y) => y.id === g.id) : -1;
      if (g.id && i < 0) throw new GirdiHatasi('Düzenlenen dönem artık yok.');
      const ayni = (a) => a.toLocaleLowerCase('tr');
      if (v.donemler.some((y, j) => j !== i && ayni(y.ad) === ayni(x.ad))) throw new GirdiHatasi('Bu adda bir dönem zaten var.');
      if (i >= 0) v.donemler[i] = { id: g.id, ...x };
      else {
        if (v.donemler.length >= EN_COK_DONEM) throw new GirdiHatasi('En çok ' + EN_COK_DONEM + ' dönem olabilir. Geçmiş bir dönemi silin.');
        v.donemler.push({ id: 'd' + saat().toString(36) + Math.random().toString(36).slice(2, 6), ...x });
      }
      v.donemler.sort((a, b) => (a.bas < b.bas ? -1 : a.bas > b.bas ? 1 : 0));
    });
    return gorunum(yeni, saat());
  }

  async function donemSil(g) {
    const yeni = await durumYaz((v) => {
      if (!v.donemler.some((x) => x.id === g.id)) throw new GirdiHatasi('Bu dönem artık yok.');
      v.donemler = v.donemler.filter((x) => x.id !== g.id);
    });
    return gorunum(yeni, saat());
  }

  async function gecmis(g) {
    if (!/^[A-Z]{3}-[A-Z]{3}$/.test(String(g.rota))) throw new GirdiHatasi('Rota tanınmadı.');
    return { rota: g.rota, gecmis: (await depo.oku(gecmisYolu(g.rota))).veri ?? [] };
  }

  const islemler = { durum: async () => gorunum(await durumOku(), saat()), tara, gun, yil, yil_oku: yilOku, yil_gun: yilGun, rota_kaydet: rotaKaydet, rota_sil: rotaSil, donem_kaydet: donemKaydet, donem_sil: donemSil, donem_rota_cikar: donemdenCikar, gecmis };

  // Dönen: [HTTP kodu, gövde]
  return async function calistir(g) {
    try {
      if (!g || !Object.hasOwn(islemler, g.islem)) return [400, { hata: 'Bilinmeyen işlem.' }];
      return [200, await islemler[g.islem](g)];
    } catch (e) {
      if (e instanceof GirdiHatasi) return [400, { hata: e.message, tur: 'girdi' }];
      if (e instanceof ServisHatasi) return [502, { hata: e.message, tur: e.tur }];
      console.error('Beklenmeyen hata:', e);
      return [500, { hata: 'Beklenmeyen bir hata oluştu, kayıtlar korunuyor. Birazdan yeniden deneyin.', tur: 'ic' }];
    }
  };
}
