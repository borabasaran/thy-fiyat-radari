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


def ucus(fiyat, bacak=1, durum="verified"):
    return {"price": {"amount": fiyat, "currency": "TRY", "status": durum},
            "outbound": {"segments": [{} for _ in range(bacak)]}}


def http_hatasi(kod, hata_kodu="", ileti="hata"):
    return urllib.error.HTTPError(
        "https://ignav.com/", kod, "x", {},
        io.BytesIO(json.dumps({"error": {"code": hata_kodu, "message": ileti}}).encode()),
    )


class SecimTestleri(unittest.TestCase):
    def test_sira_onemsiz_en_ucuz_secilir(self):
        y = {"itineraries": [ucus(11129), ucus(9739, 2), ucus(12000)]}
        self.assertEqual(fp.en_ucuzu_sec(y), (9739.0, "TRY", 3, 1))

    def test_dogrulanmamis_fiyat_kullanilmaz(self):
        y = {"itineraries": [ucus(10, durum="unverified"), ucus(500)]}
        self.assertEqual(fp.en_ucuzu_sec(y)[0], 500.0)
        with self.assertRaises(fp.FiyatBulunamadi):
            fp.en_ucuzu_sec({"itineraries": [ucus(10, durum="unverified")]})

    def test_bos_yanit_ve_bozuk_bicim(self):
        with self.assertRaises(fp.FiyatBulunamadi):
            fp.en_ucuzu_sec({"itineraries": []})
        with self.assertRaises(ValueError):
            fp.en_ucuzu_sec({"baska": 1})


class GovdeTestleri(unittest.TestCase):
    def test_gidis_donus(self):
        uc, g = fp.sorgu_govdesi(rota(maxAktarma=0), dt.date(2027, 1, 20), {})
        self.assertEqual((uc, g["return_date"], g["max_stops"], g["airlines_include"], g["market"]),
                         ("round-trip", "2027-01-27", 0, ["TK"], "TR"))

    def test_tek_yon_ve_aktarma_farketmez(self):
        uc, g = fp.sorgu_govdesi(rota(seyahatTipi="O", maxAktarma=None), dt.date(2027, 1, 20), {})
        self.assertEqual((uc, "return_date" in g, "max_stops" in g), ("one-way", False, False))


class BaglantiTestleri(unittest.TestCase):
    def iste(self, hata):
        with patch.dict(os.environ, {"IGNAV_KEY": "GIZLI"}), patch.object(
            fp.urllib.request, "urlopen", side_effect=hata
        ):
            fp.ignav_iste("one-way", {})

    def test_hata_turleri_ve_anahtar_gizliligi(self):
        for hata, sinif in (
            (http_hatasi(401, "invalid_api_key", "GIZLI"), fp.AnahtarHatasi),
            (http_hatasi(403, "email_not_verified"), fp.AnahtarHatasi),
            (http_hatasi(402, "billing_required"), fp.KotaHatasi),
            (http_hatasi(429, "monthly_spend_limit_reached"), fp.KotaHatasi),
            (http_hatasi(424, "unable_to_complete_request"), fp.GeciciHata),
            (http_hatasi(424, "unsupported_search"), fp.IstekHatasi),
            (http_hatasi(503, "server_busy"), fp.GeciciHata),
            (http_hatasi(400, "invalid_market"), fp.IstekHatasi),
            (urllib.error.URLError("x"), fp.GeciciHata), (TimeoutError(), fp.GeciciHata),
        ):
            with self.assertRaises(sinif) as yakalanan:
                self.iste(hata)
            self.assertNotIn("GIZLI", str(yakalanan.exception))

    def test_anahtar_yoksa_istek_atilmaz(self):
        with patch.dict(os.environ, {"IGNAV_KEY": ""}), patch.object(fp.urllib.request, "urlopen") as ac:
            with self.assertRaises(fp.AnahtarHatasi):
                fp.ignav_iste("one-way", {})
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

    def denet(self, tur, hata=None, config=None):
        with patch.object(fp, "ignav_iste", side_effect=hata), contextlib.redirect_stdout(io.StringIO()):
            return fp.on_denetim(tur, config or self.CONFIG, None, None)

    def test_anahtar_ve_kota(self):
        hazir = fp.IstekHatasi("departure_date_in_past", "x")
        kota, anahtar = fp.KotaHatasi("x"), fp.AnahtarHatasi("x")
        self.assertEqual([self.denet(t, hazir) for t in ("anahtar", "kota")], [0, 0])
        self.assertEqual([self.denet(t, kota) for t in ("anahtar", "kota")], [0, 1])
        self.assertEqual(self.denet("anahtar", anahtar), 1)
        self.assertEqual(self.denet("anahtar", fp.GeciciHata("x")), 0)

    def test_tarih(self):
        self.assertEqual(self.denet("tarih"), 0)
        eski = {"rotalar": [{**self.CONFIG["rotalar"][0], "tarihler": {"liste": [DUN]}}]}
        self.assertEqual(self.denet("tarih", config=eski), 1)


class BirlestirmeTestleri(unittest.TestCase):
    def birlestir(self, hucreler):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            (d / "p").mkdir()
            (d / "r.json").write_text(
                '{"sonuclar": [], "eski": 1, "kota": {"kullanilan": 40}}', encoding="utf-8")
            (d / "p/a.json").write_text(json.dumps({
                "rotaAnahtari": "IST-BER", "bolge": "Avrupa", "tamamlanmaZamani": "2027-01-01T00:00:00+00:00",
                "sonuclar": hucreler}), encoding="utf-8")
            with patch.object(fp, "OUTPUT_PATH", d / "r.json"), patch.object(
                fp, "HISTORY_PATH", d / "h.jsonl"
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
        self.assertEqual((kod, veri["basariSayisi"], veri["hataSayisi"], veri["kota"]["kalan"]), (0, 1, 1, 959))
        self.assertEqual(json.loads(gecmis)["kaynak"], "ignav")


if __name__ == "__main__":
    unittest.main()
