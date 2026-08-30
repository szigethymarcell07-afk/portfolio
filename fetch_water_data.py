#!/usr/bin/env python3
"""
Fetch accurate river linestrings and lake polygons for Hungary from OpenStreetMap Overpass API,
simplify them lightly with Douglas-Peucker, and save as GeoJSON.
"""

import urllib.request
import ssl
import json
import math
import sys

ctx = ssl._create_unverified_context()

def query_overpass(query):
    url = "https://overpass-api.de/api/interpreter"
    headers = {"User-Agent": "HungaryWaterMonitor/1.0 (contact: hydro@vizallas.hu)"}
    req = urllib.request.Request(url, data=query.encode("utf-8"), headers=headers)
    with urllib.request.urlopen(req, context=ctx, timeout=90) as resp:
        return json.loads(resp.read().decode("utf-8"))

def rdp_simplify(points, epsilon):
    """Ramer-Douglas-Peucker simplification on [lat, lon]"""
    if len(points) <= 2:
        return points

    dmax = 0.0
    index = 0
    end = len(points) - 1

    def perpendicular_distance(pt, line_start, line_end):
        dx = line_end[0] - line_start[0]
        dy = line_end[1] - line_start[1]
        mag = math.hypot(dx, dy)
        if mag == 0:
            return math.hypot(pt[0] - line_start[0], pt[1] - line_start[1])
        return abs(dy * pt[0] - dx * pt[1] + line_end[0] * line_start[1] - line_end[1] * line_start[0]) / mag

    for i in range(1, end):
        d = perpendicular_distance(points[i], points[0], points[end])
        if d > dmax:
            index = i
            dmax = d

    if dmax > epsilon:
        rec1 = rdp_simplify(points[:index + 1], epsilon)
        rec2 = rdp_simplify(points[index:], epsilon)
        return rec1[:-1] + rec2
    else:
        return [points[0], points[end]]

def fetch_lakes():
    print("Fetching lakes from Overpass...")
    # Relations: Balaton (1638031), Velencei-to (3120533), Ferto (28066), Tisza-to (88511)
    q = """
    [out:json][timeout:90];
    (
      relation(1638031); // Balaton
      relation(3120533); // Velencei-to
      relation(28066);   // Ferto
      relation(88511);   // Tisza-to
    );
    out geom;
    """
    data = query_overpass(q)
    lake_features = []

    for rel in data.get("elements", []):
        rel_id = rel.get("id")
        tags = rel.get("tags", {})
        name = tags.get("name:hu", tags.get("name", "Ismeretlen tó"))
        print(f"Processing lake: {name} (ID: {rel_id})")

        outer_segments = []
        for m in rel.get("members", []):
            if m.get("type") == "way" and m.get("role") in ("outer", ""):
                geom = m.get("geometry", [])
                if geom:
                    coords = [[round(p["lat"], 5), round(p["lon"], 5)] for p in geom]
                    outer_segments.append(coords)

        rings = []
        remaining = list(outer_segments)

        while remaining:
            current_ring = remaining.pop(0)
            changed = True
            while changed:
                changed = False
                for i, seg in enumerate(remaining):
                    if math.hypot(current_ring[-1][0] - seg[0][0], current_ring[-1][1] - seg[0][1]) < 0.0015:
                        current_ring.extend(seg[1:])
                        remaining.pop(i)
                        changed = True
                        break
                    elif math.hypot(current_ring[-1][0] - seg[-1][0], current_ring[-1][1] - seg[-1][1]) < 0.0015:
                        current_ring.extend(list(reversed(seg))[1:])
                        remaining.pop(i)
                        changed = True
                        break
                    elif math.hypot(current_ring[0][0] - seg[-1][0], current_ring[0][1] - seg[-1][1]) < 0.0015:
                        current_ring = seg[:-1] + current_ring
                        remaining.pop(i)
                        changed = True
                        break
                    elif math.hypot(current_ring[0][0] - seg[0][0], current_ring[0][1] - seg[0][1]) < 0.0015:
                        current_ring = list(reversed(seg))[:-1] + current_ring
                        remaining.pop(i)
                        changed = True
                        break

            simplified_ring = rdp_simplify(current_ring, 0.0003)
            if len(simplified_ring) >= 4:
                if simplified_ring[0] != simplified_ring[-1]:
                    simplified_ring.append(simplified_ring[0])
                rings.append(simplified_ring)

        if rings:
            rings.sort(key=len, reverse=True)
            # Pick top rings that have significant points
            main_rings = [r for r in rings if len(r) > 15]
            if not main_rings:
                main_rings = [rings[0]]
            
            lake_features.append({
                "type": "Feature",
                "properties": {
                    "id": rel_id,
                    "name": name,
                    "type": "lake"
                },
                "geometry": {
                    "type": "Polygon",
                    "coordinates": main_rings[0]
                }
            })

    return lake_features

def fetch_rivers():
    print("Fetching rivers from Overpass...")
    river_names = [
        "Duna", "Mosoni-Duna", "Szentendrei-Duna", "Ráckevei-Duna", "Ráckevei-Soroksári Duna",
        "Tisza",
        "Dráva", "Drava",
        "Mura",
        "Rába", "Raab",
        "Maros", "Mureș",
        "Hármas-Körös", "Kettős-Körös", "Fekete-Körös", "Fehér-Körös", "Sebes-Körös", "Körös", "Crișul", "Barcău",
        "Berettyó",
        "Sajó", "Slaná",
        "Hernád", "Hornád",
        "Bodrog",
        "Ipoly", "Ipeľ",
        "Zagyva",
        "Zala",
        "Sió", "Sió-csatorna",
        "Szamos", "Someș",
        "Kraszna", "Crasna",
        "Kapos", "Lajta"
    ]
    name_regex = "|".join(river_names)
    q = f"""
    [out:json][timeout:90];
    (
      way["waterway"="river"]["name"~"^({name_regex})"](45.7, 16.0, 48.7, 23.0);
      way["waterway"="canal"]["name"~"Sió"](46.6, 18.0, 47.1, 18.8);
    );
    out geom;
    """
    data = query_overpass(q)
    ways = data.get("elements", [])
    print(f"Fetched {len(ways)} river ways")

    grouped = {}
    for w in ways:
        name = w.get("tags", {}).get("name", "").strip()
        canon = name
        if "Mosoni-Duna" in name: canon = "Mosoni-Duna"
        elif "Szentendrei-Duna" in name: canon = "Szentendrei-Duna"
        elif "Ráckevei" in name or "Soroksári" in name: canon = "Ráckevei-(Soroksári)-Duna"
        elif "Duna" in name or "Donau" in name: canon = "Duna"
        elif "Tisza" in name: canon = "Tisza"
        elif "Dráva" in name or "Drava" in name: canon = "Dráva"
        elif "Mura" in name: canon = "Mura"
        elif "Rába" in name or "Raab" in name: canon = "Rába"
        elif "Maros" in name or "Mureș" in name: canon = "Maros"
        elif "Crișul Alb" in name or "Fehér-Körös" in name: canon = "Fehér-Körös"
        elif "Crișul Negru" in name or "Fekete-Körös" in name: canon = "Fekete-Körös"
        elif "Crișul Repede" in name or "Sebes-Körös" in name: canon = "Sebes-Körös"
        elif "Hortobágy–Berettyó" in name or "Berettyó" in name or "Barcău" in name: canon = "Berettyó"
        elif "Hármas-Körös" in name: canon = "Hármas-Körös"
        elif "Kettős-Körös" in name: canon = "Kettős-Körös"
        elif "Fekete-Körös" in name: canon = "Fekete-Körös"
        elif "Fehér-Körös" in name: canon = "Fehér-Körös"
        elif "Sebes-Körös" in name: canon = "Sebes-Körös"
        elif "Berettyó" in name: canon = "Berettyó"
        elif "Sajó" in name or "Slaná" in name: canon = "Sajó"
        elif "Hernád" in name or "Hornád" in name: canon = "Hernád"
        elif "Bodrog" in name: canon = "Bodrog"
        elif "Ipoly" in name or "Ipeľ" in name: canon = "Ipoly"
        elif "Zagyva" in name: canon = "Zagyva"
        elif "Zala" in name: canon = "Zala"
        elif "Sió" in name: canon = "Sió"
        elif "Szamos" in name or "Someș" in name: canon = "Szamos"
        elif "Kraszna" in name or "Crasna" in name: canon = "Kraszna"
        elif "Kapos" in name: canon = "Kapos"
        elif "Lajta" in name: canon = "Lajta"

        geom = w.get("geometry", [])
        if not geom: continue
        pts = [[round(p["lat"], 5), round(p["lon"], 5)] for p in geom]
        pts = rdp_simplify(pts, 0.00035)
        if len(pts) >= 2:
            grouped.setdefault(canon, []).append(pts)

    river_features = []
    for river_name, segs in grouped.items():
        chains = []
        remaining = list(segs)

        while remaining:
            curr = remaining.pop(0)
            changed = True
            while changed:
                changed = False
                for i, seg in enumerate(remaining):
                    if math.hypot(curr[-1][0] - seg[0][0], curr[-1][1] - seg[0][1]) < 0.003:
                        curr.extend(seg[1:])
                        remaining.pop(i)
                        changed = True
                        break
                    elif math.hypot(curr[-1][0] - seg[-1][0], curr[-1][1] - seg[-1][1]) < 0.003:
                        curr.extend(list(reversed(seg))[1:])
                        remaining.pop(i)
                        changed = True
                        break
                    elif math.hypot(curr[0][0] - seg[-1][0], curr[0][1] - seg[-1][1]) < 0.003:
                        curr = seg[:-1] + curr
                        remaining.pop(i)
                        changed = True
                        break
                    elif math.hypot(curr[0][0] - seg[0][0], curr[0][1] - seg[0][1]) < 0.003:
                        curr = list(reversed(seg))[:-1] + curr
                        remaining.pop(i)
                        changed = True
                        break
            chains.append(curr)

        is_major = river_name in ("Duna", "Tisza", "Dráva")
        is_medium = river_name in ("Rába", "Maros", "Hármas-Körös", "Kettős-Körös", "Sebes-Körös", "Sajó", "Hernád", "Ipoly", "Bodrog", "Zala", "Sió", "Szamos")

        for line in chains:
            river_features.append({
                "type": "Feature",
                "properties": {
                    "name": river_name,
                    "tier": "major" if is_major else ("medium" if is_medium else "minor")
                },
                "geometry": {
                    "type": "LineString",
                    "coordinates": line
                }
            })

    return river_features

def main():
    lakes = fetch_lakes()
    rivers = fetch_rivers()

    output = {
        "type": "FeatureCollection",
        "lakes": lakes,
        "rivers": rivers,
        "count_lakes": len(lakes),
        "count_rivers": len(rivers)
    }

    out_file = "/Users/szigethymarcell/Documents/web gyakorlás/víz/static/water_features.json"
    with open(out_file, "w", encoding="utf-8") as f:
        json.dump(output, f, ensure_ascii=False, indent=2)

    print(f"Successfully saved {len(lakes)} lakes and {len(rivers)} river segments to {out_file}")

if __name__ == "__main__":
    main()
