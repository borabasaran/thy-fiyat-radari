// Sayfa: ölçütler, tarama kuyruğu, rota listesi ve ayrıntılar.
const $ = (s, k = document) => k.querySelector(s);
const TAZE_MS = 24 * 3600000;
const ESZAMANLI = 3;
const AY = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const GUN = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
const DUZEY = { low: 'olağanın altında', typical: 'olağan', high: 'olağanın üstünde' };

const D = {
  rotalar: [], taramalar: {}, kota: null, sekme: 'Tümü', olcu: 'thy', acik: null, secili: {},
  suren: new Map(), hatalar: {}, is: null, gecmis: {}, eskiGecmis: null, duzenlenen: null
};

// ---------- yardımcılar ----------
const kac = (m) => String(m ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tl = (n) => n.toLocaleString('tr-TR') + ' TL';
const anahtar = (r) => r.kalkis + '-' + r.varis;
const utc = (t) => new Date(t + 'T00:00:00Z');
const gunEkle = (t, n) => new Date(utc(t).getTime() + n * 86400000).toISOString().slice(0, 10);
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
function olcut() {
  return { bas: $('#bas').value, bit: $('#bit').value, gece: Number($('#gece').value), yolcu: Number($('#yolcu').value), kabin: $('#kabin').value };
}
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
function ayniOlcut(t, r, o) {
  return !!t && t.bas === o.bas && t.bit === o.bit && t.gece === o.gece && t.yolcu === o.yolcu && t.kabin === o.kabin && (t.max_aktarma ?? null) === (r.max_aktarma ?? null);
}
const taze = (r, o) => { const t = D.taramalar[anahtar(r)]; return ayniOlcut(t, r, o) && t.durum !== 'kismi' && Date.now() - Date.parse(t.zaman) < TAZE_MS; };

function ilkOlcut() {
  const son = Object.values(D.taramalar).sort((a, b) => (a.zaman < b.zaman ? 1 : -1))[0];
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
const gorunenler = () => D.rotalar.filter((r) => D.sekme === 'Tümü' || r.bolge === D.sekme);

// ---------- çizim ----------
function ciz() {
  const o = olcut();
  const hata = olcutHatasi(o);
  const nt = $('#olcutNot');
  nt.className = 'not' + (hata ? ' kotu' : '');
  nt.textContent = hata || gunlu(o.bas) + ' ile ' + gunlu(o.bit) + ' arasında gidiş, ' + o.gece + ' gece. Rota başına en çok ' + rotaArama(o) + ' arama harcar.';

  if (D.kota) {
    $('#kota').innerHTML = 'Kalan ücretsiz arama <b>' + D.kota.kalan.toLocaleString('tr-TR') + '</b> / ' + D.kota.ucretsiz.toLocaleString('tr-TR');
    $('#kota').classList.toggle('az', D.kota.kalan < 100);
  }

  const bolgeler = [...new Set(D.rotalar.map((r) => r.bolge))];
  if (D.sekme !== 'Tümü' && !bolgeler.includes(D.sekme)) D.sekme = 'Tümü';
  $('#sekmeler').innerHTML = ['Tümü', ...bolgeler].map((b) =>
    '<button type="button" data-sekme="' + kac(b) + '" aria-current="' + (b === D.sekme) + '">' + kac(b) + '<small>' +
    (b === 'Tümü' ? D.rotalar.length : D.rotalar.filter((r) => r.bolge === b).length) + '</small></button>').join('');
  $('#bolgeler').innerHTML = [...new Set([...bolgeler, 'Avrupa', 'Asya', 'Amerika', 'Afrika', 'Orta Doğu', 'Yurt içi'])].map((b) => '<option value="' + kac(b) + '">').join('');

  const g = gorunenler();
  const eksik = hata ? g : g.filter((r) => !taze(r, o));
  const birim = hata ? 0 : rotaArama(o);
  const ad = D.sekme === 'Tümü' ? 'Bütün rotaları tara' : D.sekme + ' rotalarını tara';
  const tb = $('#tara');
  if (g.length && !eksik.length) tb.textContent = 'Hepsi güncel, arama gerekmiyor';
  else tb.textContent = (eksik.length < g.length ? 'Kalan ' + eksik.length + ' rotayı tara' : ad) + (birim ? ', ' + eksik.length * birim + ' arama' : '');
  tb.disabled = !!hata || !!D.is || !eksik.length;
  const yb = $('#yeniden');
  yb.hidden = !!hata || !!D.is || !g.length || eksik.length === g.length;
  yb.textContent = 'Yine de hepsini tara, ' + g.length * birim + ' arama';
  $('#durdur').hidden = !D.is;
  $('#rotaEkle').disabled = !!D.is;
  for (const b of document.querySelectorAll('.secici button')) b.setAttribute('aria-pressed', b.dataset.olcu === D.olcu);

  const sirali = [...g].sort((a, b) => {
    const x = enIyi(D.taramalar[anahtar(a)], D.olcu)?.s.tutar ?? Infinity;
    const y = enIyi(D.taramalar[anahtar(b)], D.olcu)?.s.tutar ?? Infinity;
    return x === y ? 0 : x - y;
  });
  const odak = document.activeElement?.dataset?.odak;
  const kaydir = $('.takvim-kap')?.scrollLeft;
  $('#liste').innerHTML = sirali.length ? sirali.map((r) => rotaCiz(r, o, hata)).join('') : '<p class="bos">Bu bölgede rota yok. "Rota ekle" ile ekleyebilirsiniz.</p>';
  if (odak) document.querySelector('[data-odak="' + CSS.escape(odak) + '"]')?.focus({ preventScroll: true });
  if (kaydir && $('.takvim-kap')) $('.takvim-kap').scrollLeft = kaydir;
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

function rotaCiz(r, o, hata) {
  const k = anahtar(r);
  const t = D.taramalar[k];
  const suren = D.suren.get(k);
  const birim = hata ? 0 : rotaArama(o);
  const acik = D.acik === k;
  let durum = '';
  if (suren) durum = '<p class="donuyor">' + (suren === 'sirada' ? 'Sırada' : 'Aranıyor') + '</p>';
  else if (D.hatalar[k]) durum = '<p class="uyari">' + kac(D.hatalar[k]) + '</p>';
  else if (t && !hata && !ayniOlcut(t, r, o)) durum = '<p class="uyari">' + kisa(t.bas) + ' - ' + kisa(t.bit) + ', ' + t.gece + ' gece için tarandı</p>';
  else if (t?.uyari) durum = '<p class="uyari">' + kac(t.uyari) + '</p>';
  return '<article class="rota" data-rota="' + k + '"><div class="satir">' +
    '<div class="yer"><h2>' + kac(r.varis_sehir) + '</h2><p><span class="kod">' + k.replace('-', ' → ') + '</span>, ' + aktarmaYaz(r.max_aktarma) + '</p>' + durum + '</div>' +
    '<div class="fiyat">' + fiyatCiz(r, t) + '</div><div class="grafik">' + miniCiz(t) + '</div>' +
    '<div class="dugmeler"><button type="button" class="btn ikincil kucuk" data-is="tara" data-odak="t' + k + '"' + (hata || suren || D.is ? ' disabled' : '') + '>' +
    (birim ? (!hata && taze(r, o) ? 'Yeniden tara, ' : 'Tara, ') + birim + ' arama' : 'Tara') + '</button>' +
    '<button type="button" class="btn ikincil kucuk" data-is="ac" data-odak="a' + k + '" aria-expanded="' + acik + '">' + (acik ? 'Kapat' : 'Ayrıntı') + '</button></div></div>' +
    (acik ? ayrintiCiz(r, t) : '') + '</article>';
}

function ayrintiCiz(r, t) {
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
      '</div></div><div class="gun">' + gunCiz(k, t, s) + '</div></div>';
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

function gunCiz(k, t, s) {
  if (!s) return '<span class="not" style="margin:0">Bir güne basarak o günün kesin fiyatını alabilirsiniz.</span>';
  const f = t.takvim.find((x) => x[0] === s)?.[1] ?? null;
  const var_ = t.kesin.some((x) => x.gidis === s);
  const suren = D.suren.get(k);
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
async function kuyruk(rotalar, yeniden) {
  const o = olcut();
  if (D.is || olcutHatasi(o) || !rotalar.length) return;
  sakla('ucus-olcut', o);
  const is = { dur: false };
  D.is = is;
  const sira = rotalar.map(anahtar);
  for (const k of sira) { D.suren.set(k, 'sirada'); delete D.hatalar[k]; }
  let biten = 0, hatali = 0, harcanan = 0, neden = null;
  const ilerle = () => {
    $('#ilerleme').hidden = false;
    $('#ilerleme span').style.width = biten / rotalar.length * 100 + '%';
    if (!is.dur) mesaj(biten + ' / ' + rotalar.length + ' rota tarandı. Sayfa açık kalsın.');
  };
  ciz(); ilerle();
  const isci = async () => {
    while (sira.length && !is.dur) {
      const k = sira.shift();
      D.suren.set(k, 'araniyor'); ciz();
      try {
        const s = await sor({ islem: 'tara', rota: k, yeniden, ...o });
        D.taramalar[k] = s.tarama; delete D.secili[k];
        if (!s.kayitli) harcanan += s.tarama.arama;
        if (!D.kota || s.kota.harcanan >= D.kota.harcanan) D.kota = s.kota;
        if (s.dur) { is.dur = true; neden = s.dur; }
        if (D.acik === k) gecmisYukle(k); else delete D.gecmis[k];
      } catch (e) {
        hatali++; D.hatalar[k] = e.message;
        if (['kota', 'anahtar', 'oturum', 'ag'].includes(e.tur)) { is.dur = true; neden = e.message; }
      }
      biten++; D.suren.delete(k); ciz(); ilerle();
    }
  };
  await Promise.all(Array.from({ length: Math.min(ESZAMANLI, rotalar.length) }, isci));
  for (const k of sira) D.suren.delete(k);
  D.is = null;
  $('#ilerleme').hidden = true;
  const ozet = (biten - hatali) + ' rota tarandı, ' + harcanan + ' arama harcandı.';
  if (neden) mesaj('Tarama durdu: ' + neden + ' ' + ozet, 'kotu');
  else if (hatali) mesaj(ozet + ' ' + hatali + ' rotada sonuç alınamadı, önceki kayıtları duruyor.', 'kotu');
  else if (is.dur) mesaj('Tarama durduruldu. ' + ozet);
  else mesaj(ozet, 'iyi');
  ciz();
}

async function kesinAl(k) {
  D.suren.set(k, 'gun'); delete D.hatalar[k]; ciz();
  try {
    const s = await sor({ islem: 'gun', rota: k, gidis: D.secili[k] });
    if (s.tarama) D.taramalar[k] = s.tarama;
    D.kota = s.kota;
    gecmisYukle(k);
  } catch (e) { D.hatalar[k] = e.message; }
  D.suren.delete(k); ciz();
}

// ---------- rota penceresi ----------
function pencere(r) {
  D.duzenlenen = r ? anahtar(r) : null;
  $('#rotaBaslik').textContent = r ? 'Rotayı düzenle' : 'Rota ekle';
  $('#rKalkis').value = r?.kalkis || 'IST'; $('#rKalkisSehir').value = r?.kalkis_sehir || 'İstanbul';
  $('#rVaris').value = r?.varis || ''; $('#rVarisSehir').value = r?.varis_sehir || '';
  $('#rBolge').value = r?.bolge || (D.sekme === 'Tümü' ? '' : D.sekme);
  $('#rAktarma').value = r ? String(r.max_aktarma ?? '') : '0';
  $('#rotaHata').textContent = '';
  const s = $('#rotaSil'); s.hidden = !r; s.textContent = 'Rotayı sil'; delete s.dataset.emin;
  $('#rotaPencere').showModal();
  (r ? $('#rAktarma') : $('#rVaris')).focus();
}
async function rotaIslem(govde, sekme) {
  const d = document.querySelectorAll('#rotaForm button'); d.forEach((b) => { b.disabled = true; });
  try {
    const s = await sor(govde);
    D.rotalar = s.rotalar; D.taramalar = s.taramalar; D.kota = s.kota;
    if (sekme && D.sekme !== 'Tümü') D.sekme = sekme;
    $('#rotaPencere').close(); ciz();
  } catch (e) { $('#rotaHata').textContent = e.message; }
  d.forEach((b) => { b.disabled = false; });
}

// ---------- olaylar ----------
$('#yolcu').innerHTML = Array.from({ length: 9 }, (_, i) => '<option>' + (i + 1) + '</option>').join('');
$('#olcut').addEventListener('submit', (e) => e.preventDefault());
$('#olcut').addEventListener('input', (e) => {
  const id = e.target.id;
  if (id === 'basYazi' || id === 'bitYazi') $('#' + id.slice(0, 3)).value = tarihCoz(e.target.value);
  if (id === 'bas' || id === 'bit') $('#' + id + 'Yazi').value = trTarih(e.target.value);
  ciz();
});
for (const id of ['bas', 'bit']) {
  // Kutudan çıkınca 5/2/2027 gibi yazılanlar 05.02.2027 olur.
  $('#' + id + 'Yazi').addEventListener('change', () => { if ($('#' + id).value) tarihYaz(id, $('#' + id).value); });
  $('[data-takvim=' + id + ']').addEventListener('click', () => { const g = $('#' + id); try { g.showPicker(); } catch (e) { g.focus(); g.click(); } });
}
$('#sekmeler').addEventListener('click', (e) => { const b = e.target.closest('[data-sekme]'); if (b) { D.sekme = b.dataset.sekme; if (!D.is) mesaj(''); ciz(); } });
$('.secici').addEventListener('click', (e) => { const b = e.target.closest('[data-olcu]'); if (b) { D.olcu = b.dataset.olcu; sakla('ucus-olcu', D.olcu); ciz(); } });
$('#tara').addEventListener('click', () => { const o = olcut(); kuyruk(gorunenler().filter((r) => !taze(r, o)), false); });
$('#yeniden').addEventListener('click', () => kuyruk(gorunenler(), true));
$('#durdur').addEventListener('click', () => { if (D.is) { D.is.dur = true; mesaj('Durduruluyor, başlamış aramalar tamamlanıyor.'); } });
$('#rotaEkle').addEventListener('click', () => pencere(null));
$('#rotaVazgec').addEventListener('click', () => $('#rotaPencere').close());
$('#rotaForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const bolge = $('#rBolge').value.trim();
  rotaIslem({ islem: 'rota_kaydet', eski: D.duzenlenen, kalkis: $('#rKalkis').value, kalkis_sehir: $('#rKalkisSehir').value, varis: $('#rVaris').value, varis_sehir: $('#rVarisSehir').value, bolge, max_aktarma: $('#rAktarma').value }, bolge);
});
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
  if (b.dataset.is === 'tara') kuyruk([r], taze(r, olcut()));
  else if (b.dataset.is === 'ac') { D.acik = D.acik === k ? null : k; ciz(); if (D.acik && !Array.isArray(D.gecmis[k])) gecmisYukle(k); }
  else if (b.dataset.is === 'gun') { D.secili[k] = b.dataset.gun; ciz(); }
  else if (b.dataset.is === 'kesin') kesinAl(k);
  else if (b.dataset.is === 'duzenle') pencere(r);
});
addEventListener('beforeunload', (e) => { if (D.is) e.preventDefault(); });

(async () => {
  D.olcu = saklaOku('ucus-olcu') === 'enUcuz' ? 'enUcuz' : 'thy';
  mesaj('Yükleniyor');
  try {
    const s = await sor({ islem: 'durum' });
    Object.assign(D, { rotalar: s.rotalar, taramalar: s.taramalar, kota: s.kota });
    const o = ilkOlcut();
    tarihYaz('bas', o.bas); tarihYaz('bit', o.bit); $('#gece').value = o.gece; $('#yolcu').value = o.yolcu; $('#kabin').value = o.kabin;
    $('#bas').min = $('#bit').min = bugun();
    mesaj('');
    ciz();
  } catch (e) { mesaj(e.message, 'kotu'); }
})();
