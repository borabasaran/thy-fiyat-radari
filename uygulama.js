// Sayfa: ölçütler, tarama kuyruğu, rota listesi ve ayrıntılar.
const $ = (s, k = document) => k.querySelector(s);
const TAZE_MS = 24 * 3600000;
const ESZAMANLI = 3;
const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const GUN = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
const DUZEY = { low: 'olağanın altında', typical: 'olağan', high: 'olağanın üstünde' };

const D = {
  rotalar: [], sonuclar: {}, donemler: [], kota: null, sekme: 'Tümü', olcu: 'thy', acik: null, secili: {},
  // '' serbest arama, 'karsilastir' tablo, diğerleri dönem kimliği
  gorunum: '', suren: new Map(), hatalar: {}, is: null, gecmis: {}, eskiGecmis: null, duzenlenen: null, donemDuzen: null
};

// ---------- yardımcılar ----------
const kac = (m) => String(m ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tl = (n) => n.toLocaleString('tr-TR') + ' TL';
const anahtar = (r) => r.kalkis + '-' + r.varis;
const utc = (t) => new Date(t + 'T00:00:00Z');
const gunEkle = (t, n) => new Date(utc(t).getTime() + n * 86400000).toISOString().slice(0, 10);
const olcutAnahtari = (r, o) => [o.bas, o.bit, o.gece, o.yolcu, o.kabin, r.max_aktarma ?? '-'].join('|');
const isAnahtari = (r, o) => anahtar(r) + '/' + olcutAnahtari(r, o);
const farkGun = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
const kisa = (t) => { const d = utc(t); return d.getUTCDate() + ' ' + AY[d.getUTCMonth()]; };
const gunlu = (t) => kisa(t) + ' ' + GUN[utc(t).getUTCDay()];
const bugun = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
const zamanYaz = (z) => new Date(z).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const sureYaz = (d) => (d === null ? '' : Math.floor(d / 60) + ' sa ' + (d % 60 ? (d % 60) + ' dk' : '')).trim();
const saklaOku = (a) => { try { return JSON.parse(localStorage.getItem(a)); } catch (e) { return null; } };
const sakla = (a, v) => { try { localStorage.setItem(a, JSON.stringify(v)); } catch (e) { /* saklanamadı */ } };

async function sor(govde) {
  let r;
  try {
    r = await fetch('/api/radar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(govde) });
  } catch (e) { throw Object.assign(new Error('Sunucuya ulaşılamadı. Bağlantınızı denetleyin.'), { tur: 'ag' }); }
  if (r.status === 401) {
    location.href = 'https://panel.bbasaran.net/giris?geri=' + encodeURIComponent(location.href);
    throw Object.assign(new Error('Oturum süresi doldu, giriş sayfasına gidiliyor.'), { tur: 'oturum' });
  }
  let j = null;
  try { j = await r.json(); } catch (e) { /* aşağıda */ }
  if (!r.ok || !j) throw Object.assign(new Error(j?.hata || 'Sunucu yanıt vermedi (' + r.status + ').'), { tur: j?.tur || 'ic' });
  return j;
}

function mesaj(m, tur) { const e = $('#mesaj'); e.textContent = m || ''; e.className = 'mesaj ' + (tur || ''); }

// ---------- tarih kutuları ----------
// Tarayıcının tarih kutusu biçimi kendi diline göre seçer; gün.ay.yıl her yerde aynı görünsün
// diye yazı kutusu ayrıdır, gizli tarih kutusu değeri ve takvimi taşır.
const trTarih = (t) => (t ? t.split('-').reverse().join('.') : '');
function tarihCoz(m) {
  const p = /^\s*(\d{1,2})[.\/\- ](\d{1,2})[.\/\- ](\d{4})\s*$/.exec(m) || /^\s*(\d{2})(\d{2})(\d{4})\s*$/.exec(m);
  if (!p) return '';
  const t = p[3] + '-' + p[2].padStart(2, '0') + '-' + p[1].padStart(2, '0');
  const d = utc(t);
  return !isNaN(d) && d.toISOString().slice(0, 10) === t ? t : '';
}
function tarihYaz(id, t) { $('#' + id).value = t; $('#' + id + 'Yazi').value = trTarih(t); }

// ---------- ölçütler ----------
function formOlcutu() {
  return { bas: $('#bas').value, bit: $('#bit').value, gece: Number($('#gece').value), yolcu: Number($('#yolcu').value), kabin: $('#kabin').value };
}
const aktifDonem = () => D.donemler.find((d) => d.id === D.gorunum) || null;
// Başlamış bir dönemin geçen günleri taranmaz.
function donemOlcutu(d) {
  return { bas: d.bas < bugun() && d.bit >= bugun() ? bugun() : d.bas, bit: d.bit, gece: d.gece, yolcu: d.yolcu, kabin: d.kabin };
}
function olcut() { const d = aktifDonem(); return d ? donemOlcutu(d) : formOlcutu(); }
function olcutHatasi(o) {
  if (!o.bas || !o.bit) return 'Gidiş tarihlerini gün.ay.yıl olarak girin, örneğin 20.01.2027.';
  if (o.bas < bugun()) return 'Gidiş aralığı bugünden önce başlayamaz.';
  if (o.bit < o.bas) return 'Aralığın sonu başından önce olamaz.';
  if (farkGun(o.bas, o.bit) + 1 > 93) return 'Aralık en fazla 93 gün olabilir.';
  if (farkGun(bugun(), o.bit) > 329) return 'En fazla 329 gün sonrası taranabilir.';
  if (!Number.isInteger(o.gece) || o.gece < 1 || o.gece > 60) return 'Gece sayısı 1 ile 60 arasında olmalı.';
  return null;
}
const rotaArama = (o) => { const g = farkGun(o.bas, o.bit) + 1; return Math.ceil(g / 31) + Math.min(2, g); };
const sonucBul = (r, o) => D.sonuclar[anahtar(r)]?.[olcutAnahtari(r, o)];
function sonucKoy(r, o, t) { (D.sonuclar[anahtar(r)] ||= {})[olcutAnahtari(r, o)] = t; }
const enYeni = (l) => l.sort((a, b) => (a.zaman < b.zaman ? 1 : -1))[0];
// Gösterilecek sonuç. Serbest aramada bu ölçütle sonuç yoksa rotanın son taraması gösterilir.
function goster(r, o, d) {
  return sonucBul(r, o) || (d ? sonucBul(r, d) : enYeni(Object.values(D.sonuclar[anahtar(r)] || {})));
}
const taze = (r, o) => { const t = sonucBul(r, o); return !!t && t.durum !== 'kismi' && Date.now() - Date.parse(t.zaman) < TAZE_MS; };

function ilkOlcut() {
  const son = enYeni(Object.values(D.sonuclar).flatMap((x) => Object.values(x)));
  const aday = saklaOku('ucus-olcut') || son;
  if (aday && !olcutHatasi(aday)) return aday;
  return '2027-01-20' >= bugun() ? { bas: '2027-01-20', bit: '2027-01-27', gece: 7, yolcu: 1, kabin: 'economy' }
    : { bas: gunEkle(bugun(), 30), bit: gunEkle(bugun(), 60), gece: 7, yolcu: 1, kabin: 'economy' };
}

// ---------- sonuç okuma ----------
// Seçili ölçüte göre (THY ya da tümü) taramadaki en ucuz kesin sonuç.
function enIyi(t, olcu) {
  let e = null;
  for (const k of t?.kesin || []) if (k[olcu] && k.gidis >= bugun() && (!e || k[olcu].tutar < e.s.tutar)) e = { k, s: k[olcu] };
  return e;
}
const donemRotalari = (d) => D.rotalar.filter((r) => d.rotalar.includes(anahtar(r)));
const kapsam = () => { const d = aktifDonem(); return d ? donemRotalari(d) : D.rotalar; };
const gorunenler = () => kapsam().filter((r) => D.sekme === 'Tümü' || r.bolge === D.sekme);

// Görünümdeki aramalar: [{ r, o }]. Karşılaştırmada bütün geçerli dönemler, aynı arama bir kez.
function aramalar() {
  if (D.gorunum !== 'karsilastir') { const o = olcut(); return olcutHatasi(o) ? [] : gorunenler().map((r) => ({ r, o })); }
  const m = new Map();
  for (const d of D.donemler) {
    const o = donemOlcutu(d);
    if (!olcutHatasi(o)) for (const r of donemRotalari(d)) m.set(isAnahtari(r, o), { r, o });
  }
  return [...m.values()];
}
const toplamArama = (l) => l.reduce((n, x) => n + rotaArama(x.o), 0);

// ---------- çizim ----------
const KABIN_ADI = Object.fromEntries([...$('#kabin').options].map((x) => [x.value, x.text]));
const aralikYaz = (d) => kisa(d.bas) + ' - ' + kisa(d.bit);

function donemlerCiz() {
  const dugme = (g, ad, alt, sinif) => '<button type="button" data-gorunum="' + kac(g) + '"' + (sinif ? ' class="' + sinif + '"' : ' aria-current="' + (D.gorunum === g) + '"') + '>' + kac(ad) + (alt ? '<small>' + alt + '</small>' : '') + '</button>';
  $('#donemler').innerHTML = dugme('', 'Serbest arama', 'tarihi siz girin') +
    D.donemler.map((d) => dugme(d.id, d.ad, d.bit < bugun() ? 'tarihi geçti' : aralikYaz(d))).join('') +
    (D.donemler.length ? dugme('karsilastir', 'Karşılaştır', D.donemler.length + ' dönem') : '') + dugme('+', 'Dönem ekle', '', 'ekle');
}

function donemOzetCiz(d, o, hata) {
  const e = $('#donemOzet');
  e.hidden = !d;
  if (!d) return;
  e.innerHTML = '<p>' + gunlu(d.bas) + ' ile ' + gunlu(d.bit) + ' arasında gidiş, ' + d.gece + ' gece <span>' + d.yolcu + ' yolcu, ' + KABIN_ADI[d.kabin] + '</span></p>' +
    '<button type="button" class="btn ikincil kucuk" data-donem-duzenle' + (D.is ? ' disabled' : '') + '>Dönemi düzenle</button>';
}

function ciz() {
  const kars = D.gorunum === 'karsilastir';
  const dn = aktifDonem();
  const o = olcut();
  const hata = kars ? null : olcutHatasi(o);
  donemlerCiz();
  donemOzetCiz(dn, o, hata);
  $('#olcut').hidden = kars || !!dn;
  $('#sekmeler').hidden = kars;
  $('#rotaEkle').hidden = kars;
  const nt = $('#olcutNot');
  nt.className = 'not' + (hata ? ' kotu' : '');
  nt.hidden = !!dn && !hata;
  nt.textContent = kars ? 'Bir kutuya basarak o dönemin ayrıntısını açabilirsiniz.'
    : hata ? (dn && dn.bit < bugun() ? 'Bu dönemin tarihleri geçti. Düzenleyip yeni tarih girebilir ya da silebilirsiniz.' : hata)
      : gunlu(o.bas) + ' ile ' + gunlu(o.bit) + ' arasında gidiş, ' + o.gece + ' gece. Rota başına en çok ' + rotaArama(o) + ' arama harcar.';

  if (D.kota) {
    $('#kota').innerHTML = 'Kalan ücretsiz arama <b>' + D.kota.kalan.toLocaleString('tr-TR') + '</b> / ' + D.kota.ucretsiz.toLocaleString('tr-TR');
    $('#kota').classList.toggle('az', D.kota.kalan < 100);
  }

  const kp = kapsam();
  const bolgeler = [...new Set(kp.map((r) => r.bolge))];
  if (D.sekme !== 'Tümü' && !bolgeler.includes(D.sekme)) D.sekme = 'Tümü';
  $('#sekmeler').innerHTML = ['Tümü', ...bolgeler].map((b) =>
    '<button type="button" data-sekme="' + kac(b) + '" aria-current="' + (b === D.sekme) + '">' + kac(b) + '<small>' +
    (b === 'Tümü' ? kp.length : kp.filter((r) => r.bolge === b).length) + '</small></button>').join('');
  $('#bolgeler').innerHTML = [...new Set([...D.rotalar.map((r) => r.bolge), 'Avrupa', 'Asya', 'Amerika', 'Afrika', 'Orta Doğu', 'Yurt içi'])].map((b) => '<option value="' + kac(b) + '">').join('');

  const l = aramalar();
  const eksik = l.filter((x) => !taze(x.r, x.o));
  const ad = kars ? 'Bütün dönemleri tara' : D.sekme !== 'Tümü' ? D.sekme + ' rotalarını tara' : dn ? 'Dönemi tara' : 'Bütün rotaları tara';
  const tb = $('#tara');
  if (l.length && !eksik.length) tb.textContent = 'Hepsi güncel, arama gerekmiyor';
  else tb.textContent = (eksik.length < l.length ? 'Kalan ' + eksik.length + (kars ? ' aramayı tamamla' : ' rotayı tara') : ad) + (eksik.length ? ', ' + toplamArama(eksik) + ' arama' : '');
  tb.disabled = !!D.is || !eksik.length;
  const yb = $('#yeniden');
  yb.hidden = !!D.is || !l.length || eksik.length === l.length;
  yb.textContent = 'Yine de hepsini tara, ' + toplamArama(l) + ' arama';
  $('#durdur').hidden = !D.is;
  $('#rotaEkle').disabled = !!D.is;
  for (const b of document.querySelectorAll('.secici button')) b.setAttribute('aria-pressed', b.dataset.olcu === D.olcu);

  $('#karsilastir').hidden = !kars;
  $('#liste').hidden = kars;
  const odak = document.activeElement?.dataset?.odak;
  if (kars) {
    const x = $('.kars-kap')?.scrollLeft;
    $('#karsilastir').innerHTML = karsilastirCiz();
    if (x) $('.kars-kap').scrollLeft = x;
  } else {
    const fiyat = (r) => enIyi(goster(r, o, dn), D.olcu)?.s.tutar ?? Infinity;
    const sirali = gorunenler().map((r) => [r, fiyat(r)]).sort((a, b) => (a[1] === b[1] ? 0 : a[1] - b[1])).map((x) => x[0]);
    const kaydir = $('.takvim-kap')?.scrollLeft;
    $('#liste').innerHTML = sirali.length ? sirali.map((r) => rotaCiz(r, o, hata, dn)).join('')
      : '<p class="bos">' + (dn ? 'Bu dönemde rota yok. "Dönemi düzenle" ile rota seçin.' : 'Bu bölgede rota yok. "Rota ekle" ile ekleyebilirsiniz.') + '</p>';
    if (kaydir && $('.takvim-kap')) $('.takvim-kap').scrollLeft = kaydir;
  }
  if (odak) document.querySelector('[data-odak="' + CSS.escape(odak) + '"]')?.focus({ preventScroll: true });
}

// Satırlar rotalar, sütunlar dönemler; her kutuda seçili ölçüte göre en uygun kesin fiyat.
function karsilastirCiz() {
  const ds = D.donemler.filter((d) => d.bit >= bugun());
  if (!ds.length) return '<p class="bos">Tarihi geçmemiş dönem yok. "Dönem ekle" ile başlayın.</p>';
  const satir = D.rotalar.filter((r) => ds.some((d) => d.rotalar.includes(anahtar(r)))).map((r) => {
    const h = ds.map((d) => {
      if (!d.rotalar.includes(anahtar(r))) return null;
      const o = donemOlcutu(d), t = goster(r, o, d);
      return { d, o, t, e: enIyi(t, D.olcu) };
    });
    return { r, h, az: Math.min(...h.map((x) => x?.e?.s.tutar ?? Infinity)) };
  }).sort((a, b) => (a.az === b.az ? 0 : a.az - b.az));
  const kutu = (r, x, az, tek) => {
    if (!x) return '<td class="dis" title="Bu dönemde seçili değil">-</td>';
    const k = isAnahtari(r, x.o), s = D.suren.get(k);
    let ic;
    if (s) ic = '<span class="donuyor">' + (s === 'sirada' ? 'Sırada' : 'Aranıyor') + '</span>';
    else if (x.e) ic = '<b>' + tl(x.e.s.tutar) + '</b>' + kisa(x.e.k.gidis) + ' → ' + kisa(x.e.k.donus) + (x.e.s.duzey ? '<br><span class="duzey ' + x.e.s.duzey + '">' + DUZEY[x.e.s.duzey] + '</span>' : '');
    else if (D.hatalar[k]) ic = '<span class="uyari">Sonuç alınamadı</span>';
    else ic = !x.t ? 'Taranmadı' : D.olcu === 'thy' && enIyi(x.t, 'enUcuz') ? 'THY uçuşu yok' : 'Uçuş yok';
    return '<td><button type="button" data-git="' + kac(x.d.id) + '" data-rota="' + anahtar(r) + '" data-odak="c' + kac(x.d.id) + anahtar(r) + '"' + (x.e && x.e.s.tutar === az && !tek ? ' class="eniyi"' : '') + '>' + ic + '</button></td>';
  };
  const farkli = new Set(ds.map((d) => d.gece + '/' + d.yolcu + '/' + d.kabin)).size > 1;
  return '<div class="kars-kap"><table class="kars"><thead><tr><th scope="col">Şehir</th>' + ds.map((d) => '<th scope="col">' + kac(d.ad) + '<small>' + aralikYaz(d) + ', ' + d.gece + ' gece</small></th>').join('') + '</tr></thead><tbody>' +
    satir.map(({ r, h, az }) => { const tek = h.filter((x) => x?.e).length < 2; return '<tr><th scope="row">' + kac(r.varis_sehir) + '<small>' + anahtar(r).replace('-', ' → ') + '</small></th>' + h.map((x) => kutu(r, x, az, tek)).join('') + '</tr>'; }).join('') +
    '</tbody></table></div><p class="not" style="margin-top:12px">Yeşil fiyat, o şehrin en ucuz dönemi.' + (farkli ? ' Dönemlerin gece ya da yolcu sayısı veya kabini farklı, karşılaştırırken bunu da hesaba katın.' : '') + '</p>';
}

function aktarmaYaz(n) { return n === 0 ? 'aktarmasız' : n === null || n === undefined ? 'aktarma fark etmez' : 'en çok ' + n + ' aktarma'; }

function fiyatCiz(r, t) {
  if (!t) return '<div class="tutar yok">Henüz taranmadı</div>';
  if (t.bit < bugun()) return '<div class="tutar yok">Taranan tarihler geçti</div>';
  const e = enIyi(t, D.olcu);
  if (!e) {
    const a = enIyi(t, 'enUcuz');
    if (D.olcu === 'thy' && a) return '<div class="tutar yok">Bakılan günlerde THY uçuşu yok</div><p>En ucuz: ' + kac(a.s.havayollari.join(' + ')) + ', ' + tl(a.s.tutar) + '</p>';
    if (t.durum === 'bos') return '<div class="tutar yok">Bu tarihlerde uçuş bulunamadı</div>' + (r.max_aktarma === 0 ? '<p>Aktarmalı seçeneklere izin vermeyi deneyin.</p>' : '');
    return '<div class="tutar yok">Kesin fiyat alınamadı</div>';
  }
  const { k, s } = e;
  let ek = '';
  if (D.olcu === 'thy') {
    const d = k.enUcuz;
    if (d && !d.thy && d.tutar < s.tutar) ek = 'Aynı gün ' + kac(d.havayollari.join(' + ')) + ' ' + tl(s.tutar - d.tutar) + ' daha ucuz';
    else ek = 'Bu günün en ucuzu da THY';
  } else ek = kac(s.havayollari.join(' + '));
  return '<div class="tutar">' + tl(s.tutar) + (s.duzey ? '<span class="duzey ' + s.duzey + '">' + DUZEY[s.duzey] + '</span>' : '') + '</div>' +
    '<p>' + gunlu(k.gidis) + ' → ' + gunlu(k.donus) + '</p><p>' + ek + '</p>';
}

function miniCiz(t) {
  const f = (t?.takvim || []).filter((x) => x[1] !== null).map((x) => x[1]);
  if (!f.length || t.bit < bugun()) return '';
  const enCok = Math.max(...f), enAz = Math.min(...f);
  return '<div class="mini" aria-hidden="true">' + t.takvim.map((x) => '<i class="' + (x[1] === null ? 'yok' : x[1] === enAz ? 'enaz' : '') + '" style="height:' + (x[1] === null ? 2 : Math.max(8, x[1] / enCok * 100) + '%') + '"></i>').join('') + '</div>';
}

function rotaCiz(r, o, hata, dn) {
  const k = anahtar(r);
  const t = goster(r, o, dn);
  const ia = isAnahtari(r, o);
  const suren = D.suren.get(ia);
  const birim = hata ? 0 : rotaArama(o);
  const acik = D.acik === k;
  let durum = '';
  if (suren) durum = '<p class="donuyor">' + (suren === 'sirada' ? 'Sırada' : 'Aranıyor') + '</p>';
  else if (D.hatalar[ia]) durum = '<p class="uyari">' + kac(D.hatalar[ia]) + '</p>';
  else if (t && !hata && !sonucBul(r, o)) durum = '<p class="uyari">' + kisa(t.bas) + ' - ' + kisa(t.bit) + ', ' + t.gece + ' gece için tarandı</p>';
  else if (t?.uyari) durum = '<p class="uyari">' + kac(t.uyari) + '</p>';
  return '<article class="rota" data-rota="' + k + '"><div class="satir">' +
    '<div class="yer"><h2>' + kac(r.varis_sehir) + '</h2><p><span class="kod">' + k.replace('-', ' → ') + '</span>, ' + aktarmaYaz(r.max_aktarma) + '</p>' + durum + '</div>' +
    '<div class="fiyat">' + fiyatCiz(r, t) + '</div><div class="grafik">' + miniCiz(t) + '</div>' +
    '<div class="dugmeler"><button type="button" class="btn ikincil kucuk" data-is="tara" data-odak="t' + k + '"' + (hata || suren || D.is ? ' disabled' : '') + '>' +
    (birim ? (!hata && taze(r, o) ? 'Yeniden tara, ' : 'Tara, ') + birim + ' arama' : 'Tara') + '</button>' +
    '<button type="button" class="btn ikincil kucuk" data-is="ac" data-odak="a' + k + '" aria-expanded="' + acik + '">' + (acik ? 'Kapat' : 'Ayrıntı') + '</button></div></div>' +
    (acik ? ayrintiCiz(r, t, ia) : '') + '</article>';
}

function ayrintiCiz(r, t, ia) {
  const k = anahtar(r);
  let h = '';
  if (t && t.takvim.some((x) => x[1] !== null)) {
    const f = t.takvim.filter((x) => x[1] !== null).map((x) => x[1]);
    const enCok = Math.max(...f), enAz = Math.min(...f);
    const s = D.secili[k];
    h += '<div><h3>Gidiş gününe göre en düşük fiyat, bütün havayolları</h3><div class="takvim-kap"><div class="takvim">' +
      t.takvim.map(([g, f1], i) => '<button type="button" data-is="gun" data-gun="' + g + '" data-odak="g' + k + g + '" class="' + (f1 === null ? 'yok ' : f1 === enAz ? 'enaz ' : '') + (s === g ? 'secili' : '') +
        '" aria-pressed="' + (s === g) + '" aria-label="' + gunlu(g) + ', ' + (f1 === null ? 'uçuş yok' : tl(f1)) + '" title="' + gunlu(g) + ', ' + (f1 === null ? 'uçuş yok' : tl(f1)) + '">' +
        '<span class="c" style="height:' + (f1 === null ? 2 : Math.round(f1 / enCok * 100)) + 'px"></span><span class="t">' + utc(g).getUTCDate() + '<br>' + (i === 0 || g.endsWith('-01') ? AY[utc(g).getUTCMonth()] : '&nbsp;') + '</span></button>').join('') +
      '</div></div><div class="gun">' + gunCiz(k, t, s, ia) + '</div></div>';
  }
  if (t?.kesin.length) {
    const o = t.kesin.find((x) => x.enUcuz?.olagan)?.enUcuz.olagan;
    h += '<div><h3>Kesin fiyatlar' + (t.yolcu > 1 ? ', ' + t.yolcu + ' yolcu toplamı' : '') + '</h3><div class="kesinler">' +
      [...t.kesin].sort((a, b) => (a.gidis < b.gidis ? -1 : 1)).map((x) => kesinCiz(r, x)).join('') + '</div>' +
      (o ? '<p class="not" style="margin:12px 0 0">Bu rotanın olağan aralığı yaklaşık ' + tl(o[0]) + ' ile ' + tl(o[1]) + ' arası.</p>' : '') + '</div>';
  }
  h += '<div><h3>Fiyat geçmişi</h3>' + gecmisCiz(k) + '</div>';
  h += '<div class="ayrinti-alt"><span>' + (t ? 'Son tarama ' + zamanYaz(t.zaman) + ', ' + t.arama + ' arama' : 'Bu rota henüz taranmadı') + '</span>' +
    '<button type="button" class="btn ikincil kucuk" data-is="duzenle"' + (D.is ? ' disabled' : '') + '>Rotayı düzenle</button></div>';
  return '<div class="ayrinti">' + h + '</div>';
}

function gunCiz(k, t, s, ia) {
  if (!s) return '<span class="not" style="margin:0">Bir güne basarak o günün kesin fiyatını alabilirsiniz.</span>';
  const f = t.takvim.find((x) => x[0] === s)?.[1] ?? null;
  const var_ = t.kesin.some((x) => x.gidis === s);
  const suren = D.suren.get(ia);
  return '<span>' + gunlu(s) + ' → ' + gunlu(gunEkle(s, t.gece)) + ': ' + (f === null ? 'uçuş görünmüyor' : 'en düşük ' + tl(f)) + '</span>' +
    '<button type="button" class="btn ikincil kucuk" data-is="kesin" data-odak="k' + k + '"' + (suren || s < bugun() ? ' disabled' : '') + '>' +
    (suren === 'gun' ? 'Aranıyor' : (var_ ? 'Kesin fiyatı yenile' : 'Kesin fiyatı getir') + ', 1 arama') + '</button>';
}

function ucusCiz(baslik, s) {
  const yon = (y) => y.ucuslar.join(', ') + ' ' + (y.kalkis || '').slice(11) + ' - ' + (y.varis || '').slice(11) + ', ' + sureYaz(y.sure) + (y.aktarma ? ', ' + y.uzerinden.join(' ve ') + ' aktarmalı' : '');
  return '<div class="ucus"><b><span>' + baslik + '</span><span>' + tl(s.tutar) + '</span></b>Gidiş ' + kac(yon(s.gidis)) + '<br>Dönüş ' + kac(yon(s.donus)) +
    (s.ortak ? '<br>Bir bölümü ortak havayoluyla: ' + kac(s.havayollari.join(', ')) : '') + (s.dogrulandi ? '' : '<br><span class="uyari">Fiyat havayolundan doğrulanmadı</span>') + '</div>';
}
function kesinCiz(r, x) {
  const url = 'https://www.google.com/travel/flights?hl=tr&curr=TRY&q=' + encodeURIComponent('Flights from ' + r.kalkis + ' to ' + r.varis + ' on ' + x.gidis + ' through ' + x.donus);
  let h = '';
  if (x.thy) h += ucusCiz('THY', x.thy);
  if (x.enUcuz && !x.enUcuz.thy) h += ucusCiz(kac(x.enUcuz.havayollari.join(' + ')), x.enUcuz);
  if (!x.thy) h += '<div class="ucus">' + (x.enUcuz ? 'Bu günde uygun THY uçuşu yok.' : 'Bu günde uygun uçuş yok.') + '</div>';
  return '<div class="kesin"><h4>' + gunlu(x.gidis) + ' → ' + gunlu(x.donus) + '<a href="' + kac(url) + '" target="_blank" rel="noopener">Google Uçuşlar</a></h4>' + h + '</div>';
}

function gecmisCiz(k) {
  const y = D.gecmis[k];
  if (y === undefined || D.eskiGecmis === null) return '<p class="not">Yükleniyor</p>';
  if (typeof y === 'string') return '<p class="not kotu">' + kac(y) + '</p>';
  // Ölçüm günü başına en ucuz THY fiyatı. Eski sürüm yalnızca THY fiyatlarını kaydediyordu.
  const gunler = new Map();
  const ekle = (g, s) => { if (!gunler.has(g) || s.tutar < gunler.get(g).tutar) gunler.set(g, s); };
  for (const [z, gidis, donus, tutar] of D.eskiGecmis[k] || []) ekle(z.slice(0, 10), { gidis, donus, tutar, eski: true });
  for (const s of y) if (s.tur === 'thy' && s.yolcu === 1 && s.kabin === 'economy') ekle(s.olcum.slice(0, 10), s);
  const l = [...gunler].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  if (!l.length) return '<p class="not">Henüz kayıt yok.</p>';
  const t = l.map((x) => x[1].tutar);
  return '<p class="not" style="margin-bottom:6px">Ölçülen en düşük THY fiyatı ' + tl(Math.min(...t)) + ', en yüksek ' + tl(Math.max(...t)) + ' (1 yolcu, ekonomi, ölçüm günündeki en ucuz tarih).</p>' +
    '<div class="tablo-kap"><table class="gecmis"><tr><th>Bakıldığı gün</th><th>Uçuş tarihleri</th><th class="s">THY</th></tr>' +
    l.slice(0, 8).map(([g, s]) => '<tr><td>' + kisa(g) + ' ' + g.slice(0, 4) + (s.eski ? ' *' : '') + '</td><td>' + kisa(s.gidis) + (s.donus ? ' - ' + kisa(s.donus) : '') + ' ' + s.gidis.slice(0, 4) + '</td><td class="s">' + tl(s.tutar) + '</td></tr>').join('') +
    '</table></div>' + (l.slice(0, 8).some((x) => x[1].eski) ? '<p class="not" style="margin:8px 0 0">* Önceki sürümün kaydı</p>' : '');
}

async function gecmisYukle(k) {
  if (D.eskiGecmis === null) {
    try { const r = await fetch('/eski-gecmis.json'); D.eskiGecmis = r.ok ? await r.json() : {}; } catch (e) { D.eskiGecmis = {}; }
  }
  try { D.gecmis[k] = (await sor({ islem: 'gecmis', rota: k })).gecmis; } catch (e) { D.gecmis[k] = e.message; }
  if (D.acik === k) ciz();
}

// ---------- tarama ----------
async function kuyruk(liste, yeniden) {
  if (D.is || !liste.length) return;
  if (!D.gorunum) sakla('ucus-olcut', formOlcutu());
  const is = { dur: false };
  D.is = is;
  const sira = liste.map((x) => ({ ...x, a: isAnahtari(x.r, x.o) }));
  for (const { a } of sira) { D.suren.set(a, 'sirada'); delete D.hatalar[a]; }
  let biten = 0, hatali = 0, harcanan = 0, neden = null;
  const ilerle = () => {
    $('#ilerleme').hidden = false;
    $('#ilerleme span').style.width = biten / liste.length * 100 + '%';
    if (!is.dur) mesaj(biten + ' / ' + liste.length + ' rota tarandı. Sayfa açık kalsın.');
  };
  ciz(); ilerle();
  const isci = async () => {
    while (sira.length && !is.dur) {
      const { r, o, a } = sira.shift();
      const k = anahtar(r);
      D.suren.set(a, 'araniyor'); ciz();
      try {
        const s = await sor({ islem: 'tara', rota: k, yeniden, ...o });
        sonucKoy(r, o, s.tarama);
        if (!s.kayitli) harcanan += s.tarama.arama;
        if (!D.kota || s.kota.harcanan >= D.kota.harcanan) D.kota = s.kota;
        if (s.dur) { is.dur = true; neden = s.dur; }
        if (D.acik === k) gecmisYukle(k); else delete D.gecmis[k];
      } catch (e) {
        hatali++; D.hatalar[a] = e.message;
        if (['kota', 'anahtar', 'oturum', 'ag'].includes(e.tur)) { is.dur = true; neden = e.message; }
      }
      biten++; D.suren.delete(a); ciz(); ilerle();
    }
  };
  await Promise.all(Array.from({ length: Math.min(ESZAMANLI, liste.length) }, isci));
  for (const { a } of sira) D.suren.delete(a);
  D.is = null;
  $('#ilerleme').hidden = true;
  const ozet = (biten - hatali) + ' rota tarandı, ' + harcanan + ' arama harcandı.';
  if (neden) mesaj('Tarama durdu: ' + neden + ' ' + ozet, 'kotu');
  else if (hatali) mesaj(ozet + ' ' + hatali + ' rotada sonuç alınamadı, önceki kayıtları duruyor.', 'kotu');
  else if (is.dur) mesaj('Tarama durduruldu. ' + ozet);
  else mesaj(ozet, 'iyi');
  ciz();
}

async function kesinAl(r) {
  const k = anahtar(r), dn = aktifDonem(), o = olcut(), a = isAnahtari(r, o), t = goster(r, o, dn);
  D.suren.set(a, 'gun'); delete D.hatalar[a]; ciz();
  try {
    // Ekrandaki sonuç hangi ölçütle alındıysa gün de ona eklenir.
    const s = await sor({ islem: 'gun', rota: k, gidis: D.secili[k], bas: t.bas, bit: t.bit, gece: t.gece, yolcu: t.yolcu, kabin: t.kabin });
    if (s.tarama) sonucKoy(r, t, s.tarama);
    D.kota = s.kota;
    gecmisYukle(k);
  } catch (e) { D.hatalar[a] = e.message; }
  D.suren.delete(a); ciz();
}

function gorunumAc(g, acik) {
  D.gorunum = g; D.sekme = 'Tümü'; D.acik = acik || null; D.secili = {};
  sakla('ucus-gorunum', g);
  if (!D.is) mesaj('');
  ciz();
  if (acik) {
    if (!Array.isArray(D.gecmis[acik])) gecmisYukle(acik);
    $('[data-rota="' + acik + '"].rota')?.scrollIntoView({ block: 'start' });
  }
}
function kayitAl(s) { D.rotalar = s.rotalar; D.sonuclar = s.sonuclar; D.donemler = s.donemler; D.kota = s.kota; }

// ---------- rota penceresi ----------
function pencere(r) {
  D.duzenlenen = r ? anahtar(r) : null;
  $('#rotaBaslik').textContent = r ? 'Rotayı düzenle' : 'Rota ekle';
  $('#rKalkis').value = r?.kalkis || 'IST'; $('#rKalkisSehir').value = r?.kalkis_sehir || 'İstanbul';
  $('#rVaris').value = r?.varis || ''; $('#rVarisSehir').value = r?.varis_sehir || '';
  $('#rBolge').value = r?.bolge || (D.sekme === 'Tümü' ? '' : D.sekme);
  $('#rAktarma').value = r ? String(r.max_aktarma ?? '') : '0';
  $('#rotaHata').textContent = '';
  const s = $('#rotaSil'); s.hidden = !r; s.textContent = aktifDonem() ? 'Her yerden sil' : 'Rotayı sil'; delete s.dataset.emin;
  $('#rotaCikar').hidden = !r || !aktifDonem();
  $('#rotaPencere').showModal();
  (r ? $('#rAktarma') : $('#rVaris')).focus();
}
async function rotaIslem(govde, sekme) {
  const d = document.querySelectorAll('#rotaForm button'); d.forEach((b) => { b.disabled = true; });
  try {
    const s = await sor(govde);
    kayitAl(s);
    if (sekme && D.sekme !== 'Tümü') D.sekme = s.bolge || sekme;
    $('#rotaPencere').close(); mesaj(s.bilgi || '', s.bilgi ? 'iyi' : ''); ciz();
  } catch (e) { $('#rotaHata').textContent = e.message; }
  d.forEach((b) => { b.disabled = false; });
}

// ---------- dönem penceresi ----------
function donemPenceresi(d) {
  D.donemDuzen = d ? d.id : null;
  const v = d || formOlcutu();
  $('#donemBaslik').textContent = d ? 'Dönemi düzenle' : 'Dönem ekle';
  $('#dAd').value = d?.ad || '';
  tarihYaz('dBas', d?.bas || ''); tarihYaz('dBit', d?.bit || '');
  $('#dGece').value = v.gece || 7; $('#dYolcu').value = v.yolcu || 1; $('#dKabin').value = v.kabin || 'economy';
  const secili = d?.rotalar || [];
  $('#dRotalar div').innerHTML = [...new Set(D.rotalar.map((r) => r.bolge))].map((b) =>
    '<div class="bolge"><label><input type="checkbox" data-bolge>' + kac(b) + '</label><div>' + D.rotalar.filter((r) => r.bolge === b).map((r) =>
      '<label><input type="checkbox" value="' + anahtar(r) + '"' + (secili.includes(anahtar(r)) ? ' checked' : '') + '>' + kac(r.varis_sehir) + '</label>').join('') + '</div></div>').join('');
  $('#donemHata').textContent = '';
  const s = $('#donemSil'); s.hidden = !d; s.textContent = 'Dönemi sil'; delete s.dataset.emin;
  donemSay();
  $('#donemPencere').showModal();
  $('#dAd').focus();
}
function donemFormu() {
  return { ad: $('#dAd').value, bas: $('#dBas').value, bit: $('#dBit').value, gece: Number($('#dGece').value), yolcu: Number($('#dYolcu').value), kabin: $('#dKabin').value,
    rotalar: [...document.querySelectorAll('#dRotalar input[value]:checked')].filter((x) => !('bolge' in x.dataset)).map((x) => x.value) };
}
function donemSay() {
  for (const b of document.querySelectorAll('#dRotalar .bolge')) {
    const h = [...b.querySelectorAll('div input')], n = h.filter((x) => x.checked).length, ust = $('[data-bolge]', b);
    ust.checked = n === h.length; ust.indeterminate = n > 0 && n < h.length;
  }
  const f = donemFormu(), hata = olcutHatasi(f);
  $('#dSayi').textContent = !f.bas || !f.bit ? f.rotalar.length + ' rota seçili' : hata || f.rotalar.length + ' rota, taraması en çok ' + f.rotalar.length * rotaArama(f) + ' arama';
}
async function donemIslem(govde, sonra) {
  const d = document.querySelectorAll('#donemForm button'); d.forEach((b) => { b.disabled = true; });
  try {
    const s = await sor(govde);
    const once = new Set(D.donemler.map((x) => x.id));
    kayitAl(s);
    $('#donemPencere').close();
    gorunumAc(sonra ?? (D.donemler.find((x) => !once.has(x.id))?.id || ''));
  } catch (e) { $('#donemHata').textContent = e.message; }
  d.forEach((b) => { b.disabled = false; });
}

// ---------- olaylar ----------
$('#dKabin').innerHTML = $('#kabin').innerHTML;
$('#yolcu').innerHTML = $('#dYolcu').innerHTML = Array.from({ length: 9 }, (_, i) => '<option>' + (i + 1) + '</option>').join('');
$('#olcut').addEventListener('submit', (e) => e.preventDefault());
document.addEventListener('input', (e) => {
  const d = e.target.dataset;
  if (d.tarih) $('#' + d.tarih).value = tarihCoz(e.target.value);
  else if ('gizli' in d) $('#' + e.target.id + 'Yazi').value = trTarih(e.target.value);
  if (e.target.closest('#olcut')) ciz();
  if (e.target.closest('#donemForm')) {
    if ('bolge' in d) for (const x of e.target.closest('.bolge').querySelectorAll('div input')) x.checked = e.target.checked;
    $('#donemHata').textContent = '';
    donemSay();
  }
});
// Kutudan çıkınca 5/2/2027 gibi yazılanlar 05.02.2027 olur.
document.addEventListener('change', (e) => { const i = e.target.dataset.tarih; if (i && $('#' + i).value) tarihYaz(i, $('#' + i).value); });
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-takvim]');
  if (b) { const g = $('#' + b.dataset.takvim); try { g.showPicker(); } catch (x) { g.focus(); g.click(); } }
});
$('#donemler').addEventListener('click', (e) => {
  const b = e.target.closest('[data-gorunum]');
  if (!b) return;
  if (b.dataset.gorunum === '+') donemPenceresi(null); else gorunumAc(b.dataset.gorunum);
});
$('#donemOzet').addEventListener('click', (e) => { if (e.target.closest('[data-donem-duzenle]')) donemPenceresi(aktifDonem()); });
$('#karsilastir').addEventListener('click', (e) => { const b = e.target.closest('[data-git]'); if (b) gorunumAc(b.dataset.git, b.dataset.rota); });
$('#donemVazgec').addEventListener('click', () => $('#donemPencere').close());
$('#donemForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = donemFormu();
  const hata = olcutHatasi(f) || (f.rotalar.length ? null : 'Dönem için en az bir rota seçin.');
  if (hata) { $('#donemHata').textContent = hata; return; }
  donemIslem({ islem: 'donem_kaydet', id: D.donemDuzen, ...f }, D.donemDuzen);
});
$('#donemSil').addEventListener('click', (e) => {
  const b = e.currentTarget;
  if (!b.dataset.emin) { b.dataset.emin = '1'; b.textContent = 'Silinsin mi? Bir daha basın'; return; }
  donemIslem({ islem: 'donem_sil', id: D.donemDuzen }, '');
});
$('#sekmeler').addEventListener('click', (e) => { const b = e.target.closest('[data-sekme]'); if (b) { D.sekme = b.dataset.sekme; if (!D.is) mesaj(''); ciz(); } });
$('.secici').addEventListener('click', (e) => { const b = e.target.closest('[data-olcu]'); if (b) { D.olcu = b.dataset.olcu; sakla('ucus-olcu', D.olcu); ciz(); } });
$('#tara').addEventListener('click', () => kuyruk(aramalar().filter((x) => !taze(x.r, x.o)), false));
$('#yeniden').addEventListener('click', () => kuyruk(aramalar(), true));
$('#durdur').addEventListener('click', () => { if (D.is) { D.is.dur = true; mesaj('Durduruluyor, başlamış aramalar tamamlanıyor.'); } });
$('#rotaEkle').addEventListener('click', () => pencere(null));
$('#rotaVazgec').addEventListener('click', () => $('#rotaPencere').close());
$('#rotaForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const bolge = $('#rBolge').value.trim();
  rotaIslem({ islem: 'rota_kaydet', eski: D.duzenlenen, donem: aktifDonem()?.id, kalkis: $('#rKalkis').value, kalkis_sehir: $('#rKalkisSehir').value, varis: $('#rVaris').value, varis_sehir: $('#rVarisSehir').value, bolge, max_aktarma: $('#rAktarma').value }, bolge);
});
$('#rotaCikar').addEventListener('click', () => rotaIslem({ islem: 'donem_rota_cikar', donem: aktifDonem().id, rota: D.duzenlenen }));
$('#rotaSil').addEventListener('click', (e) => {
  const b = e.currentTarget;
  if (!b.dataset.emin) { b.dataset.emin = '1'; b.textContent = 'Silinsin mi? Bir daha basın'; return; }
  rotaIslem({ islem: 'rota_sil', rota: D.duzenlenen });
});
$('#liste').addEventListener('click', (e) => {
  const b = e.target.closest('[data-is]');
  if (!b) return;
  const k = b.closest('[data-rota]').dataset.rota;
  const r = D.rotalar.find((x) => anahtar(x) === k);
  if (b.dataset.is === 'tara') { const o = olcut(); if (!olcutHatasi(o)) kuyruk([{ r, o }], taze(r, o)); }
  else if (b.dataset.is === 'ac') { D.acik = D.acik === k ? null : k; ciz(); if (D.acik && !Array.isArray(D.gecmis[k])) gecmisYukle(k); }
  else if (b.dataset.is === 'gun') { D.secili[k] = b.dataset.gun; ciz(); }
  else if (b.dataset.is === 'kesin') kesinAl(r);
  else if (b.dataset.is === 'duzenle') pencere(r);
});
addEventListener('beforeunload', (e) => { if (D.is) e.preventDefault(); });

(async () => {
  D.olcu = saklaOku('ucus-olcu') === 'enUcuz' ? 'enUcuz' : 'thy';
  mesaj('Yükleniyor');
  try {
    const s = await sor({ islem: 'durum' });
    kayitAl(s);
    const g = saklaOku('ucus-gorunum');
    if (g === 'karsilastir' ? D.donemler.length : D.donemler.some((x) => x.id === g)) D.gorunum = g;
    const o = ilkOlcut();
    tarihYaz('bas', o.bas); tarihYaz('bit', o.bit); $('#gece').value = o.gece; $('#yolcu').value = o.yolcu; $('#kabin').value = o.kabin;
    for (const i of ['bas', 'bit', 'dBas', 'dBit']) $('#' + i).min = bugun();
    mesaj('');
    ciz();
  } catch (e) { mesaj(e.message, 'kotu'); }
})();
