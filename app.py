"""
Magyarország Vízállás Érdekeltségű Webalkalmazás
Flask backend szerver REST API-val és statikus fájlkiszolgálással.
"""

from flask import Flask, jsonify, render_template, request
from hydro_service import hydro_service

app = Flask(__name__)


@app.route("/")
def index():
    """Főoldal megjelenítése."""
    return render_template("index.html")


@app.route("/api/overview")
def get_overview():
    """Országos helyzetkép és statisztikák."""
    data = hydro_service.get_live_data()
    return jsonify(
        {
            "updated_at": data["updated_at"],
            "total_stations": data["total_stations"],
            "overview": data["overview"],
        }
    )


@app.route("/api/lakes")
def get_lakes():
    """A kiemelt tavak (Balaton, Velencei-tó, Fertő-tó, Tisza-tó) részletes adatai."""
    data = hydro_service.get_live_data()
    lake_stations = [s for s in data["stations"] if s["type"] == "lake"]
    return jsonify({"lakes": data["lakes"], "stations": lake_stations})


@app.route("/api/stations")
def get_stations():
    """Mérőállomások lekérdezése szűréssel."""
    type_filter = request.args.get("type", "all")  # all, river, lake
    basin_filter = request.args.get("basin", "all")
    status_filter = request.args.get("status", "all")  # drought, normal, flood
    search_query = request.args.get("search", "").strip().lower()

    data = hydro_service.get_live_data()
    stations = data["stations"]

    filtered = []
    for s in stations:
        if type_filter != "all" and s["type"] != type_filter:
            continue
        if basin_filter != "all" and s["basin"].lower() != basin_filter.lower():
            continue
        if status_filter == "drought" and s["status"] not in [
            "critical_low",
            "low",
        ]:
            continue
        if status_filter == "normal" and s["status"] not in [
            "normal",
            "elevated",
        ]:
            continue
        if status_filter == "flood" and s["status"] not in [
            "flood_1",
            "flood_2",
            "flood_3",
        ]:
            continue

        if search_query:
            match_name = search_query in s["name"].lower()
            match_river = search_query in s["river"].lower()
            match_basin = search_query in s["basin"].lower()
            if not (match_name or match_river or match_basin):
                continue

        filtered.append(s)

    return jsonify(
        {
            "count": len(filtered),
            "total": len(stations),
            "updated_at": data["updated_at"],
            "stations": filtered,
        }
    )


@app.route("/api/station/<code_id>")
def get_station_detail(code_id):
    """Egy adott mérőállomás részletes adatai."""
    data = hydro_service.get_live_data()
    station = next((s for s in data["stations"] if s["code"] == code_id), None)
    if not station:
        return jsonify({"error": "Állomás nem található"}), 404
    return jsonify(station)


@app.route("/api/refresh", methods=["POST"])
def refresh_data():
    """Kényszerített frissítés a hydroinfo.hu-ról."""
    data = hydro_service.get_live_data(force_refresh=True)
    return jsonify(
        {
            "success": True,
            "message": "Sikeresen frissítve a legújabb vízügyi adatokkal",
            "updated_at": data["updated_at"],
        }
    )


if __name__ == "__main__":
    print("=" * 60)
    print("  Magyarország Vízállás Monitoring Rendszer indítása...")
    print("  Nyisd meg a böngészőben: http://127.0.0.1:5000")
    print("=" * 60)
    app.run(host="127.0.0.1", port=5000, debug=True)
