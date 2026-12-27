// Radarın işlemleri. depo ve ara (uçuş servisi) dışarıdan verilir; testlerde sahteleri kullanılır.
import {
  GirdiHatasi, TAZE_SAAT, UCRETSIZ_ARAMA, KESIN_GUN, aramaSayisi, enUcuzGunler, gunEkle, hataSinifla,
  kesinGovdesi, kesinOku, olcutDenetle, parcala, rotaDenetle, takvimGovdesi, takvimOku, tarihGecerli
} from './mantik.js';
import { guncelle } from './depo.js';
import { ILK_ROTALAR, ONCEKI_HARCAMA } from './rotalar.js';

export const GUNLUK_SINIR = 300; // hatalı bir döngüye karşı emniyet
const DURUM = 'durum.json';
const EN_COK_GECMIS = 3000;

export class ServisHatasi extends Error {
  constructor(tur, ileti) { super(ileti); this.tur = tur; }
}

const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
export const anahtar = (r) => r.kalkis + '-' + r.varis;
const gecmisYolu = (k) => 'gecmis/' + k + '.json';
export const bugunIstanbul = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(d);

function bosDurum() {
  return { rotalar: ILK_ROTALAR.map((r) => ({ ...r })), taramalar: {}, harcanan: ONCEKI_HARCAMA, gunluk: { gun: '', adet: 0 }, sayimDuzeltme: true };
}

// 27 Aralık 2026'da kaydedilemeyen dört taramanın harcadığı en çok 12 arama sayaca bir kez eklenir.
function tamamla(d) {
  if (!d.sayimDuzeltme) { d.harcanan += 12; d.sayimDuzeltme = true; }
  return d;
}

function kota(d) {
  return { harcanan: d.harcanan, ucretsiz: UCRETSIZ_ARAMA, kalan: Math.max(0, UCRETSIZ_ARAMA - d.harcanan) };
}

function gorunum(d, simdi) {
  return { rotalar: d.rotalar, taramalar: d.taramalar, kota: kota(d), simdi: new Date(simdi).toISOString() };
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
  function tazeMi(t, rota, o) {
    return !!t && t.durum !== 'kismi' && saat() - Date.parse(t.zaman) < TAZE_SAAT * 3600000 &&
      t.bas === o.bas && t.bit === o.bit && t.gece === o.gece && t.yolcu === o.yolcu && t.kabin === o.kabin &&
      (t.max_aktarma ?? null) === (rota.max_aktarma ?? null);
  }

  async function tara(g) {
    const o = olcutDenetle(g, bugunIstanbul(new Date(saat())));
    const d = await durumOku();
    const rota = rotaBul(d, g.rota);
    const k = anahtar(rota);
    if (!g.yeniden && tazeMi(d.taramalar[k], rota, o)) return { rota: k, tarama: d.taramalar[k], kota: kota(d), kayitli: true };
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
        if (v.rotalar.some((x) => anahtar(x) === k)) v.taramalar[k] = tarama;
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
    const t = d.taramalar[k];
    if (!t) throw new GirdiHatasi('Önce bu rotayı tarayın.');
    if (!tarihGecerli(g.gidis) || g.gidis < t.bas || g.gidis > t.bit) throw new GirdiHatasi('Gün, taranan aralığın dışında.');
    if (g.gidis < bugunIstanbul(new Date(saat()))) throw new GirdiHatasi('Bu tarih geçmiş.');
    gunlukDenetim(d, 1);
    const sonuc = kesinOku(await ara('round-trip', kesinGovdesi(rota, t, g.gidis), saat() + 145000), g.gidis, t.gece);
    sonuc.zaman = new Date(saat()).toISOString();
    const yeni = await durumYaz((v) => {
      harca(v, 1);
      const s = v.taramalar[k];
      // Bu arada rota başka ölçütlerle yeniden tarandıysa sonuç o taramaya karıştırılmaz.
      if (s && s.zaman === t.zaman) s.kesin = s.kesin.filter((x) => x.gidis !== g.gidis).concat(sonuc);
    });
    await gecmiseEkle(rota, t, [sonuc]).catch((e) => console.error('Geçmiş yazılamadı:', e.message));
    return { rota: k, tarama: yeni.taramalar[k] ?? null, kota: kota(yeni) };
  }

  async function rotaKaydet(g) {
    const r = rotaDenetle(g);
    const k = anahtar(r);
    const yeni = await durumYaz((v) => {
      const eski = g.eski ? v.rotalar.findIndex((x) => anahtar(x) === g.eski) : -1;
      if (g.eski && eski < 0) throw new GirdiHatasi('Düzenlenen rota artık listede yok.');
      if (v.rotalar.some((x, i) => i !== eski && anahtar(x) === k)) throw new GirdiHatasi(k + ' zaten listede.');
      if (eski < 0) v.rotalar.push(r);
      else {
        v.rotalar[eski] = r;
        if (g.eski !== k) delete v.taramalar[g.eski];
      }
    });
    return gorunum(yeni, saat());
  }

  async function rotaSil(g) {
    const yeni = await durumYaz((v) => {
      rotaBul(v, g.rota);
      v.rotalar = v.rotalar.filter((x) => anahtar(x) !== g.rota);
      delete v.taramalar[g.rota];
    });
    return gorunum(yeni, saat());
  }

  async function gecmis(g) {
    if (!/^[A-Z]{3}-[A-Z]{3}$/.test(String(g.rota))) throw new GirdiHatasi('Rota tanınmadı.');
    return { rota: g.rota, gecmis: (await depo.oku(gecmisYolu(g.rota))).veri ?? [] };
  }

  const islemler = { durum: async () => gorunum(await durumOku(), saat()), tara, gun, rota_kaydet: rotaKaydet, rota_sil: rotaSil, gecmis };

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
