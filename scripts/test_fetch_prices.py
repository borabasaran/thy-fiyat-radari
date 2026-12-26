import contextlib
import datetime as dt
import io
import json
import os
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import patch

import fetch_prices as fp

YARIN = (dt.date.today() + dt.timedelta(days=1)).isoformat()
OBUR_GUN = (dt.date.today() + dt.timedelta(days=2)).isoformat()
DUN = (dt.date.today() - dt.timedelta(days=1)).isoformat()


def rota(*tarihler, **ek):
    return {
        "ad": "Test", "anahtar": "IST-BER", "kalkis": "IST", "varis": "BER",
        "bolge": "Avrupa", "seyahatTipi": "R", "konaklamaGun": 7,
        "tarihler": {"liste": list(tarihler) or [YARIN]}, **ek,
    }


def ucus(fiyat=None, bacak=1):
    kayit = {"flights": [{} for _ in range(bacak)]}
    if fiyat is not None:
        kayit["price"] = fiyat
    return kayit


def yanit(iyi=(), diger=(), durum="Success", **ek):
    return {"search_metadata": {"status": durum}, "best_flights": list(iyi),
            "other_flights": list(diger), **ek}


def http_hatasi(kod, ileti="hata"):
    return urllib.error.HTTPError(
        "https://serpapi.com/?api_key=GIZLI", kod, "x", {},
        io.BytesIO(json.dumps({"error": ileti}).encode()),
    )


class SecimTestleri(unittest.TestCase):
    def test_en_iyi_grubu_da_hesaba_katilir(self):
        self.assertEqual(
            fp.en_ucuzu_sec(yanit([ucus(9739)], [ucus(11130), ucus(11285)])), (9739.0, 3, 0)
        )

    def test_fiyatsiz_ucus_digerlerini_dusurmez(self):
        self.assertEqual(fp.en_ucuzu_sec(yanit([ucus()], [ucus(500, 2)])), (500.0, 1, 1))

    def test_bos_ve_fiyatsiz_yanit_bulunamadi_olur(self):
        for v in (yanit(), yanit([ucus()])):
            with self.assertRaises(fp.FiyatBulunamadi):
                fp.en_ucuzu_sec(v)

    def test_tamamlanmayan_arama_gecicidir(self):
        with self.assertRaises(fp.GeciciHata):
            fp.en_ucuzu_sec(yanit(durum="Error", error="timeout"))

    def test_beklenmeyen_bicim_bulunamadi_sayilmaz(self):
        with self.assertRaises(ValueError):
            fp.en_ucuzu_sec({"baska": 1})


class ParametreTestleri(unittest.TestCase):
    def test_gidis_donus(self):
        p = fp.sorgu_parametreleri(rota(maxAktarma=0), dt.date(2027, 1, 20), {})
        self.assertEqual((p["type"], p["return_date"], p["stops"], p["include_airlines"], p["currency"]),
                         (1, "2027-01-27", 1, "TK", "TRY"))

    def test_tek_yon_ve_aktarma(self):
        for deger, kod in ((None, 0), (0, 1), (1, 2), (2, 3)):
            p = fp.sorgu_parametreleri(rota(seyahatTipi="O", maxAktarma=deger), dt.date(2027, 1, 20), {})
            self.assertEqual((p["type"], p["stops"], "return_date" in p), (2, kod, False))


class BaglantiTestleri(unittest.TestCase):
    def getir(self, hata):
        with patch.dict(os.environ, {"SERPAPI_KEY": "GIZLI"}), patch.object(
            fp.urllib.request, "urlopen", side_effect=hata
        ):
            fp.serpapi_getir(fp.SERPAPI_ARAMA, {})

    def test_hata_turleri_ve_anahtar_gizliligi(self):
        for hata, sinif in (
            (http_hatasi(401), fp.AnahtarHatasi), (http_hatasi(429, "GIZLI out"), fp.KotaHatasi),
            (http_hatasi(503), fp.GeciciHata), (http_hatasi(400, "bad GIZLI"), ValueError),
            (urllib.error.URLError("x"), fp.GeciciHata), (TimeoutError(), fp.GeciciHata),
        ):
            with self.assertRaises(sinif) as yakalanan:
                self.getir(hata)
            self.assertNotIn("GIZLI", str(yakalanan.exception))

    def test_anahtar_yoksa_istek_atilmaz(self):
        with patch.dict(os.environ, {"SERPAPI_KEY": ""}), patch.object(fp.urllib.request, "urlopen") as ac:
            with self.assertRaises(fp.AnahtarHatasi):
                fp.serpapi_getir(fp.SERPAPI_ARAMA, {})
            ac.assert_not_called()


class RotaTestleri(unittest.TestCase):
    def calistir(self, r, yan_etki, deneme=2):
        with tempfile.TemporaryDirectory() as d, patch.object(
            fp, "sorgula", side_effect=yan_etki
        ) as cagri, patch.object(fp.time, "sleep"):
            yol = Path(d) / "s.json"
            fp.rota_sorgula(r, {"yenidenDenemeSayisi": deneme, "istekArasiBeklemeSn": 0}, yol, 30)
            return json.loads(yol.read_text(encoding="utf-8"))["sonuclar"], cagri.call_count

    def test_gecici_hata_yeniden_denenir(self):
        h, n = self.calistir(rota(), [fp.GeciciHata("x"), (100.0, "TRY", 1, 0)])
        self.assertEqual((h[0]["durum"], h[0]["tutar"], n), ("ok", 100.0, 2))

    def test_kota_bitince_kalan_tarihler_sorgulanmaz(self):
        h, n = self.calistir(rota(YARIN, OBUR_GUN), fp.KotaHatasi("doldu"))
        self.assertEqual(([x["hataTuru"] for x in h], n), (["kota", "kota"], 1))

    def test_gecmis_tarih_sorgulanmaz(self):
        h, n = self.calistir(rota(DUN, YARIN), [(100.0, "TRY", 1, 0)])
        self.assertEqual((len(h), n), (1, 1))

    def test_ayristirma_ve_sure_hatasi(self):
        h, _ = self.calistir(rota(), TypeError("bozuk"))
        self.assertEqual(h[0]["hataTuru"], "veri-ayristirma")
        self.assertEqual(fp.hata_turu(fp.RotaZamanAsimi("x")), "zaman-asimi")


class DenetimTestleri(unittest.TestCase):
    CONFIG = {"rotalar": [{"kalkis": "IST", "varislar": ["BER", "MUC"], "bolge": "Avrupa",
                           "tarihler": {"liste": [DUN, YARIN, OBUR_GUN]}}]}

    def denet(self, tur, kalan=250, saat=0, config=None):
        hesap = {"total_searches_left": kalan, "searches_per_month": 250,
                 "account_rate_limit_per_hour": 50, "this_hour_searches": saat}
        with patch.object(fp, "serpapi_getir", return_value=hesap), contextlib.redirect_stdout(io.StringIO()):
            return fp.on_denetim(tur, config or self.CONFIG, None, None)

    def test_kota(self):
        self.assertEqual(self.denet("kota", 4), 0)
        self.assertEqual(self.denet("kota", 3), 1)
        self.assertEqual(self.denet("kota", 250, 46), 0)
        self.assertEqual(self.denet("kota", 250, 47), 1)

    def test_tarih(self):
        self.assertEqual(self.denet("tarih"), 0)
        eski = {"rotalar": [{**self.CONFIG["rotalar"][0], "tarihler": {"liste": [DUN]}}]}
        self.assertEqual(self.denet("tarih", config=eski), 1)


class BirlestirmeTestleri(unittest.TestCase):
    def birlestir(self, hucreler):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            (d / "p").mkdir()
            (d / "r.json").write_text('{"sonuclar": [], "eski": 1}', encoding="utf-8")
            (d / "p/a.json").write_text(json.dumps({
                "rotaAnahtari": "IST-BER", "bolge": "Avrupa", "tamamlanmaZamani": "2027-01-01T00:00:00+00:00",
                "sonuclar": hucreler}), encoding="utf-8")
            with patch.object(fp, "OUTPUT_PATH", d / "r.json"), patch.object(
                fp, "HISTORY_PATH", d / "h.jsonl"
            ), patch.object(fp, "kota_oku", return_value={"kalan": 9, "aylik": 250, "saatlikKalan": 5}
            ), contextlib.redirect_stdout(io.StringIO()):
                kod = fp.birlestir(d / "p")
            gecmis = (d / "h.jsonl").read_text(encoding="utf-8") if (d / "h.jsonl").exists() else ""
            return kod, json.loads((d / "r.json").read_text(encoding="utf-8")), gecmis

    def hucre(self, **ek):
        return {**fp.hucre_taslagi(rota(), dt.date(2027, 1, 20), "2027-01-01T00:00:00+00:00"), **ek}

    def test_tumu_hataysa_eski_veri_korunur(self):
        kod, veri, gecmis = self.birlestir([self.hucre(durum="hata", detay="x")])
        self.assertEqual((kod, veri.get("eski"), gecmis), (1, 1, ""))

    def test_kismi_basari_yazilir(self):
        kod, veri, gecmis = self.birlestir(
            [self.hucre(durum="ok", tutar=1.0, paraBirimi="TRY"), self.hucre(durum="hata")])
        self.assertEqual((kod, veri["basariSayisi"], veri["hataSayisi"], veri["kota"]["kalan"]), (0, 1, 1, 9))
        self.assertEqual(json.loads(gecmis)["kaynak"], "serpapi")


if __name__ == "__main__":
    unittest.main()
