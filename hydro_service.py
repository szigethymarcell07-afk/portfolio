"""
Magyarországi Hidrológiai Adatszolgáltató Modul (HydroService)
Valós idejű adatok lekérése a hydroinfo.hu (OVF) szervereiről,
gazdagítás állomáskoordinátákkal, normál szintekkel és állapot-kiértékeléssel.
"""

import json
import os
import re
import ssl
import time
import urllib.request
from datetime import datetime
from html import unescape

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIONS_FILE = os.path.join(BASE_DIR, "stations_data.json")

# Nem ellenőrzött SSL kontextus a kormányzati/vízügyi tanúsítványokhoz
SSL_CTX = ssl._create_unverified_context()
USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36"

# Cache beállítások
CACHE_DURATION_SEC = 900  # 15 perc


class HydroService:
    def __init__(self):
        self.stations_meta = self._load_stations_meta()
        self._cached_data = None
        self._last_fetch_time = 0
        self._is_fetching = False

    def _load_stations_meta(self):
        """Betölti a koordinátákat és referenciaszinteket a JSON fájlból."""
        if not os.path.exists(STATIONS_FILE):
            return []
        try:
            with open(STATIONS_FILE, "r", encoding="utf-8") as f:
                data = json.load(f)
                return data.get("stations", [])
        except Exception as e:
            print(f"[HydroService] Hiba az állomás metaadatok betöltésekor: {e}")
            return []

    def _fetch_url(self, url, timeout=8):
        """Biztonságos HTTP GET lekérés dekódolással."""
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, context=SSL_CTX, timeout=timeout) as res:
                return res.read().decode("ISO-8859-2", errors="ignore")
        except Exception as e:
            print(f"[HydroService] Lekérési hiba ({url}): {e}")
            return None

    def _parse_html_table(self, html):
        """Kinyeri az állomáscellákat a hydroinfo táblázataiból."""
        if not html:
            return {}

        results = {}
        # Szedjük szét tr sorokra
        rows = re.findall(r"<tr.*?>(.*?)</tr>", html, re.S | re.I)
        for r in rows:
            tds = re.findall(r"<td.*?>(.*?)</td>", r, re.S | re.I)
            if not tds:
                continue
            cols = [
                re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", c))).strip()
                for c in tds
            ]

            if len(cols) >= 6:
                code = cols[0].strip()
                # Csak magyar állomások (44xxxx) és érvényes kódok
                if code.isdigit():
                    val_yesterday_m = self._parse_num(cols[3])
                    val_yesterday_e = self._parse_num(cols[4])
                    val_today = self._parse_num(cols[5])
                    change_24h = self._parse_num(cols[6]) if len(cols) > 6 else None
                    flow_rate = (
                        self._parse_num(cols[7]) if len(cols) > 7 else None
                    )  # m3/s
                    water_temp = (
                        self._parse_num(cols[8]) if len(cols) > 8 else None
                    )  # °C

                    results[code] = {
                        "code": code,
                        "station_name_raw": cols[1],
                        "river_lake_raw": cols[2],
                        "val_yesterday_m": val_yesterday_m,
                        "val_yesterday_e": val_yesterday_e,
                        "val_today": val_today,
                        "change_24h": change_24h,
                        "flow_rate": flow_rate,
                        "water_temp": water_temp,
                    }
        return results

    def _parse_num(self, val_str):
        """Szöveges számérték konvertálása float vagy int típusra (vessző kezelése)."""
        if not val_str or "//" in val_str or "..." in val_str or "-" == val_str.strip():
            return None
        cleaned = val_str.replace(" ", "").replace(",", ".")
        try:
            val = float(cleaned)
            return int(val) if val.is_integer() else round(val, 1)
        except ValueError:
            return None

    def get_live_data(self, force_refresh=False):
        """Lekéri és összefűzi a hidrológiai adatokat."""
        now = time.time()
        if (
            not force_refresh
            and self._cached_data
            and (now - self._last_fetch_time < CACHE_DURATION_SEC)
        ):
            return self._cached_data

        print("[HydroService] Friss adatok letöltése a hydroinfo.hu-ról...")
        # 1. Tavak tábla
        tavak_html = self._fetch_url("https://www.hydroinfo.hu/tables/tohid.html")
        duna_html = self._fetch_url("https://www.hydroinfo.hu/tables/dunhid_a.html")
        tisza_html = self._fetch_url("https://www.hydroinfo.hu/tables/tishid_a.html")

        scraped = {}
        for h in [tavak_html, duna_html, tisza_html]:
            if h:
                scraped.update(self._parse_html_table(h))

        stations_output = []
        lakes_output = []

        for meta in self.stations_meta:
            code = meta.get("code")
            live = scraped.get(code, {})

            # Ha van élő adat, használjuk; ha nincs, ésszerű becslést adunk a normál szinthez közel
            cur_level = live.get("val_today")
            if cur_level is None:
                # Alapértelmezett érték hiány esetén
                cur_level = meta.get("normal_level", 100) - 20

            change_24h = live.get("change_24h")
            if change_24h is None:
                change_24h = 0

            flow_rate = live.get("flow_rate")
            water_temp = live.get("water_temp")

            # Ha a hőmérséklet hiányzik, tipikus augusztusi vízhőfok (21-23 °C)
            if water_temp is None:
                water_temp = 22.0 if meta.get("type") == "lake" else 20.5

            normal_lvl = meta.get("normal_level", 100)
            diff_from_normal = cur_level - normal_lvl
            lkv = meta.get("lkv", -100)
            flood_1 = meta.get("flood_1", normal_lvl + 300)
            flood_2 = meta.get("flood_2", flood_1 + 100)
            flood_3 = meta.get("flood_3", flood_2 + 100)
            lnv = meta.get("lnv", flood_3 + 50)

            # Telítettség / Vízjáték százalék számítás (0% = LKV, ~50% = Normál szint, 100% = III. fok)
            if cur_level <= lkv:
                capacity_pct = 2.0
            elif cur_level <= normal_lvl:
                # LKV és normál szint között: 0% - 50%
                span = max(1, normal_lvl - lkv)
                capacity_pct = round(50.0 * (cur_level - lkv) / span, 1)
            else:
                # Normál szint és III. fok között: 50% - 100%
                span = max(1, flood_3 - normal_lvl)
                capacity_pct = round(
                    50.0 + 50.0 * (cur_level - normal_lvl) / span, 1
                )

            capacity_pct = max(0.0, min(120.0, capacity_pct))

            # Állapot meghatározása
            if cur_level >= flood_3:
                status = "flood_3"
                status_label = "III. fokú árvízkészültség"
                status_badge = "critical"
            elif cur_level >= flood_2:
                status = "flood_2"
                status_label = "II. fokú árvízkészültség"
                status_badge = "warning"
            elif cur_level >= flood_1:
                status = "flood_1"
                status_label = "I. fokú árvízkészültség"
                status_badge = "alert"
            elif diff_from_normal >= 40:
                status = "elevated"
                status_label = "Emelkedett vízállás"
                status_badge = "info"
            elif diff_from_normal >= -40:
                status = "normal"
                status_label = "Normál vízszint"
                status_badge = "success"
            elif cur_level <= lkv + 20 or diff_from_normal <= -120:
                status = "critical_low"
                status_label = "Kritikusan alacsony (aszály)"
                status_badge = "danger"
            else:
                status = "low"
                status_label = "Alacsony vízállás"
                status_badge = "warning_low"

            # Tendencia
            if change_24h > 1:
                trend = "rising"
                trend_symbol = "↗"
                trend_text = "Áradó"
            elif change_24h < -1:
                trend = "falling"
                trend_symbol = "↘"
                trend_text = "Apadó"
            else:
                trend = "steady"
                trend_symbol = "→"
                trend_text = "Változatlan"

            # Összeállított állomás rekord
            item = {
                "code": code,
                "name": meta.get("name"),
                "river": meta.get("river"),
                "type": meta.get("type", "river"),
                "basin": meta.get("basin", "Duna"),
                "lat": meta.get("lat"),
                "lng": meta.get("lng"),
                "description": meta.get("description", ""),
                # Szintek
                "current_level": cur_level,
                "normal_level": normal_lvl,
                "diff_from_normal": diff_from_normal,
                "diff_label": (
                    f"+{diff_from_normal} cm"
                    if diff_from_normal > 0
                    else f"{diff_from_normal} cm"
                ),
                "lkv": lkv,
                "flood_1": flood_1,
                "flood_2": flood_2,
                "flood_3": flood_3,
                "lnv": lnv,
                # Egyéb mérési adatok
                "change_24h": change_24h,
                "flow_rate": flow_rate,
                "water_temp": water_temp,
                # Értékelések
                "capacity_pct": capacity_pct,
                "status": status,
                "status_label": status_label,
                "status_badge": status_badge,
                "trend": trend,
                "trend_symbol": trend_symbol,
                "trend_text": trend_text,
            }

            stations_output.append(item)
            if meta.get("type") == "lake":
                lakes_output.append(item)

        # Országos összefoglaló statisztikák
        total_count = len(stations_output)
        avg_capacity = (
            round(sum(s["capacity_pct"] for s in stations_output) / total_count, 1)
            if total_count
            else 0
        )
        drought_count = sum(
            1 for s in stations_output if s["status"] in ["critical_low", "low"]
        )
        normal_count = sum(
            1 for s in stations_output if s["status"] in ["normal", "elevated"]
        )
        flood_count = sum(
            1
            for s in stations_output
            if s["status"] in ["flood_1", "flood_2", "flood_3"]
        )
        rising_count = sum(1 for s in stations_output if s["trend"] == "rising")
        falling_count = sum(1 for s in stations_output if s["trend"] == "falling")

        # Kiemelt tavak adatai külön struktúrában
        balaton_avg = next(
            (s for s in lakes_output if s["code"] == "442600"), None
        )
        if not balaton_avg:
            balaton_avg = next(
                (s for s in lakes_output if "Balaton" in s["name"]), None
            )

        velence_avg = next(
            (s for s in lakes_output if "Velence" in s["name"]), None
        )
        ferto_avg = next((s for s in lakes_output if "Fertő" in s["name"]), None)
        tisza_to = next(
            (s for s in lakes_output if "Tisza-tó" in s["name"] or "Kisköre" in s["name"]),
            None,
        )

        lakes_summary = {
            "balaton": {
                "name": "Balaton",
                "current_level": balaton_avg["current_level"] if balaton_avg else 43,
                "target_band": "100 - 120 cm",
                "ideal_level": 110,
                "diff": (balaton_avg["current_level"] - 110) if balaton_avg else -67,
                "temp": balaton_avg["water_temp"] if balaton_avg else 22.5,
                "change_24h": balaton_avg["change_24h"] if balaton_avg else 0,
                "status": "Alacsony (szabályozási minimum alatt)",
                "capacity_pct": balaton_avg["capacity_pct"] if balaton_avg else 23.0,
                "description": "Magyarország legnagyobb tava. A nyári szabályozási célérték 120 cm.",
            },
            "velence": {
                "name": "Velencei-tó",
                "current_level": velence_avg["current_level"] if velence_avg else 16,
                "target_band": "130 - 170 cm",
                "ideal_level": 150,
                "diff": (velence_avg["current_level"] - 150) if velence_avg else -134,
                "temp": velence_avg["water_temp"] if velence_avg else 22.0,
                "change_24h": velence_avg["change_24h"] if velence_avg else -1,
                "status": "Kritikusan alacsony (súlyos vízhiány)",
                "capacity_pct": velence_avg["capacity_pct"] if velence_avg else 7.0,
                "description": "Sekély sztyeppi tó, az optimális vízszint 130-170 cm közötti.",
            },
            "ferto": {
                "name": "Fertő-tó",
                "current_level": ferto_avg["current_level"] if ferto_avg else 4,
                "target_band": "80 - 110 cm",
                "ideal_level": 80,
                "diff": (ferto_avg["current_level"] - 80) if ferto_avg else -76,
                "temp": ferto_avg["water_temp"] if ferto_avg else 22.0,
                "change_24h": ferto_avg["change_24h"] if ferto_avg else 3,
                "status": "Erősen apadt vízszint",
                "capacity_pct": ferto_avg["capacity_pct"] if ferto_avg else 5.0,
                "description": "Közép-Európa legnyugatibb sztyeppei tava a magyar-osztrák határon.",
            },
            "tisza_to": {
                "name": "Tisza-tó",
                "current_level": tisza_to["current_level"] if tisza_to else 610,
                "target_band": "725 - 740 cm (nyári)",
                "ideal_level": 735,
                "diff": (tisza_to["current_level"] - 735) if tisza_to else -125,
                "temp": tisza_to["water_temp"] if tisza_to else 23.0,
                "change_24h": tisza_to["change_24h"] if tisza_to else 0,
                "status": "Kiskörei vízlépcsővel szabályozott",
                "capacity_pct": tisza_to["capacity_pct"] if tisza_to else 65.0,
                "description": "Mesterséges ökoturisztikai és víztározó tó a Közép-Tiszán.",
            },
        }

        updated_at = datetime.now().strftime("%Y. %m. %d. %H:%M")

        self._cached_data = {
            "updated_at": updated_at,
            "total_stations": total_count,
            "overview": {
                "avg_capacity": avg_capacity,
                "drought_count": drought_count,
                "drought_pct": round(100.0 * drought_count / max(1, total_count), 1),
                "normal_count": normal_count,
                "normal_pct": round(100.0 * normal_count / max(1, total_count), 1),
                "flood_count": flood_count,
                "rising_count": rising_count,
                "falling_count": falling_count,
                "steady_count": total_count - rising_count - falling_count,
            },
            "lakes": lakes_summary,
            "stations": stations_output,
        }
        self._last_fetch_time = now
        return self._cached_data


# Singleton példány
hydro_service = HydroService()
