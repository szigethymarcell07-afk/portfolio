/**
 * Magyarország Vízállás Monitor - Térképkezelő Modul (MapModule)
 * Leaflet.js integráció letisztult csemperéteggel, színkódolt hidrológiai markerekkel.
 */

const MapModule = (function () {
  let map = null;
  let markersLayer = null;
  let waterBodiesLayer = null;
  let markersMap = new Map(); // station.code -> Leaflet marker
  let selectedMarker = null;

  // Magyarország geometriai középpontja és határai
  const HUNGARY_CENTER = [47.1625, 19.5033];
  const HUNGARY_BOUNDS = L.latLngBounds([45.72, 16.05], [48.65, 22.95]);
  // Kényelmes regionális határ: megakadályozza Európa távoli részeire való elcsúszást, de nem merev fal
  const PAN_BOUNDS = L.latLngBounds([44.2, 14.0], [50.2, 25.0]);
  // Természetes minimális zoom: kényelmesen látszik az egész ország környezetével együtt, de nem enged világnézetig kicsinyíteni
  const MIN_ZOOM = window.innerWidth < 768 ? 5.9 : 6.3;
  // Csemperétegek: vízjelmentes, letisztult források
  const BASEMAPS = {
    topo: L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
      {
        maxZoom: 18,
        attribution: "Esri Topo",
      }
    ),
    osm: L.tileLayer(
      "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        maxZoom: 19,
        subdomains: "abc",
        attribution: "OpenStreetMap",
      }
    ),
    light: L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
      {
        maxZoom: 16,
        attribution: "Esri Light",
      }
    ),
  };
  let currentBasemap = "topo";

  function init() {
    map = L.map("map", {
      center: HUNGARY_CENTER,
      zoom: MIN_ZOOM + 0.3,
      minZoom: MIN_ZOOM,
      maxZoom: 14,
      maxBounds: PAN_BOUNDS,
      maxBoundsViscosity: 0.35, // Lágy, rugalmas ellenállás
      zoomControl: false,
      attributionControl: false,
    });

    // Alapértelmezett letisztult, vízjelmentes csemperéteg hozzáadása
    BASEMAPS[currentBasemap].addTo(map);

    waterBodiesLayer = L.layerGroup().addTo(map);
    markersLayer = L.layerGroup().addTo(map);

    // Magyarország körüli lágy, finom fókusz maszk betöltése
    _loadHungaryMask();

    // Főbb vízfolyások és tavak hivatalos, pontos geometriájának betöltése
    _loadWaterBodies();

    // Kezdő nézet: kényelmesen illeszkedik Magyarországra
    map.fitBounds(HUNGARY_BOUNDS, { padding: [25, 25] });
  }

  function switchBasemap(name) {
    if (!BASEMAPS[name] || name === currentBasemap) return;
    map.removeLayer(BASEMAPS[currentBasemap]);
    BASEMAPS[name].addTo(map);
    currentBasemap = name;
  }

  async function _loadHungaryMask() {
    try {
      const res = await fetch("/static/hungary_mask.json");
      const data = await res.json();
      if (!data || !data.boundary) return;

      // Leaflet formátum: [lat, lng]
      const hungaryPolygon = data.boundary.map((p) => [p[1], p[0]]);

      // Nagy külső téglalap
      const worldOuterRing = [
        [85, -180],
        [85, 180],
        [-85, 180],
        [-85, -180],
        [85, -180],
      ];

      // Finom, lágy homályosító réteg kívül (nem fekete lyuk, csak diszkrét háttérbe szorítás)
      L.polygon([worldOuterRing, hungaryPolygon], {
        stroke: false,
        fillColor: "#0f172a",
        fillOpacity: 0.22, // Diszkrét, lágy fedettség (22%)
        interactive: false,
        className: "hungary-outside-mask",
      }).addTo(map);

      // Finom, vékony országhatár jelölés
      L.polyline(hungaryPolygon, {
        color: "#38bdf8",
        weight: 1.4,
        opacity: 0.45,
        dashArray: "4, 4",
        interactive: false,
        className: "hungary-border-outline",
      }).addTo(map);
    } catch (err) {
      console.warn("Nem sikerült betölteni a határmaszkot:", err);
    }
  }

  const lakeFeatures = new Map(); // normalized lake name -> { name, poly, bounds }
  const riverFeatures = new Map(); // canon river name -> { name, lines: [], bounds }
  const exactRiverFeatures = new Map(); // exact feature name -> { name, lines: [], bounds }
  let selectedWaterLayers = [];
  let resetWaterStyleFn = null;

  function _getApp() {
    if (typeof window !== "undefined" && window.App) return window.App;
    if (typeof App !== "undefined") return App;
    return null;
  }

  function _canonicalRiverName(rawName) {
    const n = (rawName || "").toLowerCase().trim();
    if (n.includes("duna") && !n.includes("mosoni") && !n.includes("szentendrei")) return "Duna";
    if (n.includes("tisza") && !n.includes("tó") && !n.includes("to")) return "Tisza";
    if (n.includes("dráva") || n.includes("drava")) return "Dráva";
    if (n.includes("mura")) return "Mura";
    if (n.includes("rába") || n.includes("raab")) return "Rába";
    if (n.includes("sajó") || n.includes("sajo")) return "Sajó";
    if (n.includes("hernád") || n.includes("hernad")) return "Hernád";
    if (n.includes("bodrog")) return "Bodrog";
    if (n.includes("ipoly")) return "Ipoly";
    if (n.includes("maros")) return "Maros";
    if (n.includes("zagyva")) return "Zagyva";
    if (n.includes("zala")) return "Zala";
    if (n.includes("sió") || n.includes("sio")) return "Sió";
    if (n.includes("kapos")) return "Kapos";
    if (n.includes("lajta")) return "Lajta";
    if (n.includes("szamos")) return "Szamos";
    if (n.includes("kraszna")) return "Kraszna";
    if (n.includes("körös") || n.includes("koros") || n.includes("berettyó") || n.includes("berettyo")) return "Körösök";
    if (n.includes("mosoni")) return "Mosoni-Duna";
    if (n.includes("szentendrei")) return "Szentendrei-Duna";
    return rawName;
  }

  function _canonicalLakeName(rawName) {
    const n = (rawName || "").toLowerCase().trim();
    if (n.includes("ferto") || n.includes("fertő")) return "Fertő";
    if (n.includes("velence")) return "Velencei-tó";
    if (n.includes("tisza")) return "Tisza-tó";
    return "Balaton";
  }

  function _highlightWaterLayers(layers, styleModifier) {
    if (resetWaterStyleFn) {
      resetWaterStyleFn();
    }
    if (!layers || layers.length === 0) return;

    const savedStyles = layers.map((layer) => ({
      layer,
      style: {
        color: layer.options.color,
        weight: layer.options.weight,
        opacity: layer.options.opacity,
        fillOpacity: layer.options.fillOpacity,
        fillColor: layer.options.fillColor,
      },
    }));

    layers.forEach((layer) => {
      const newStyle = typeof styleModifier === "function" ? styleModifier(layer) : styleModifier;
      layer.setStyle(newStyle);
      const el = layer.getElement ? layer.getElement() : null;
      if (el) el.classList.add("active-water");
    });

    selectedWaterLayers = layers;

    resetWaterStyleFn = () => {
      savedStyles.forEach((item) => {
        item.layer.setStyle(item.style);
        const el = item.layer.getElement ? item.layer.getElement() : null;
        if (el) el.classList.remove("active-water");
      });
      selectedWaterLayers = [];
      resetWaterStyleFn = null;
    };
  }

  function _findLake(name) {
    const canon = _canonicalLakeName(name).toLowerCase();
    for (const [key, lake] of lakeFeatures.entries()) {
      if (key.includes(canon) || canon.includes(key)) {
        return lake;
      }
    }
    return null;
  }

  function _findRiver(name) {
    const exact = exactRiverFeatures.get((name || "").toLowerCase().trim());
    if (exact) return exact;

    const canon = _canonicalRiverName(name).toLowerCase();
    const byCanon = riverFeatures.get(canon);
    if (byCanon) return byCanon;

    for (const [key, river] of riverFeatures.entries()) {
      if (key.includes(canon) || canon.includes(key)) {
        return river;
      }
    }
    return null;
  }

  function focusWaterBody(type, name, clickLatLng = null) {
    if (!map) return;

    if (type === "lake") {
      const lake = _findLake(name);
      if (lake) {
        _highlightWaterLayers([lake.poly], {
          fillColor: "#38bdf8",
          fillOpacity: 0.75,
          weight: 3.2,
          color: "#38bdf8",
        });

        const bounds = lake.poly.getBounds();
        const norm = (name || "").toLowerCase();
        let maxZoom = 11.2;
        let padding = [45, 45];

        if (norm.includes("balaton")) {
          maxZoom = 10.5;
          padding = [35, 35];
        } else if (norm.includes("velence")) {
          maxZoom = 12.0;
          padding = [65, 65];
        } else if (norm.includes("tisza")) {
          maxZoom = 11.8;
          padding = [50, 50];
        } else if (norm.includes("fert")) {
          maxZoom = 11.0;
          padding = [40, 40];
        }

        map.flyToBounds(bounds, {
          padding: padding,
          maxZoom: maxZoom,
          duration: 1.3,
          easeLinearity: 0.25,
        });
      }
    } else if (type === "river") {
      const river = _findRiver(name);
      if (river && river.lines.length > 0) {
        _highlightWaterLayers(river.lines, (l) => ({
          color: "#38bdf8",
          weight: (l.originalStyle?.weight || 2.5) + 2.8,
          opacity: 1.0,
        }));

        if (clickLatLng) {
          map.flyTo([clickLatLng.lat, clickLatLng.lng], 10.5, {
            duration: 1.3,
            easeLinearity: 0.25,
          });
        } else {
          const bounds = river.bounds;
          const latSpan = bounds.getNorth() - bounds.getSouth();
          const lngSpan = bounds.getEast() - bounds.getWest();
          const maxSpan = Math.max(latSpan, lngSpan);

          if (maxSpan <= 1.2) {
            map.flyToBounds(bounds, {
              padding: [45, 45],
              maxZoom: 11.0,
              duration: 1.3,
              easeLinearity: 0.25,
            });
          } else {
            const anchors = {
              Duna: [47.53, 19.05],
              Tisza: [47.18, 20.20],
              Dráva: [45.85, 18.00],
              Rába: [47.30, 16.90],
              Maros: [46.25, 20.20],
            };
            const canon = _canonicalRiverName(name);
            const center = anchors[canon] || bounds.getCenter();
            map.flyTo(center, 10.3, {
              duration: 1.3,
              easeLinearity: 0.25,
            });
          }
        }
      }
    }
  }

  async function _loadWaterBodies() {
    try {
      const res = await fetch("/static/water_features.json");
      const data = await res.json();
      if (!data) return;

      // 1. Tavak (Balaton, Velencei-tó, Fertő, Tisza-tó) pontos partvonala
      if (data.lakes) {
        data.lakes.forEach((lake) => {
          const coords = lake.geometry.coordinates;
          const name = lake.properties.name;

          const poly = L.polygon(coords, {
            color: "#0284c7",
            weight: 1.8,
            fillColor: "#38bdf8",
            fillOpacity: 0.38,
            smoothFactor: 1.0,
            className: "water-polygon",
          });
          poly.originalStyle = {
            color: "#0284c7",
            weight: 1.8,
            fillColor: "#38bdf8",
            fillOpacity: 0.38,
          };

          poly.bindTooltip(
            `<div class="font-bold text-xs text-sky-200">🌊 ${name}</div><div class="text-[10px] text-slate-300">Kattints a részletes adatokhoz</div>`,
            { sticky: true, className: "custom-leaflet-tooltip" }
          );

          poly.on("mouseover", () => {
            if (!selectedWaterLayers.includes(poly)) {
              poly.setStyle({ fillOpacity: 0.65, weight: 2.5, color: "#0369a1" });
            }
          });
          poly.on("mouseout", () => {
            if (!selectedWaterLayers.includes(poly)) {
              poly.setStyle(poly.originalStyle);
            }
          });
          poly.on("click", (e) => {
            L.DomEvent.stopPropagation(e);
            focusWaterBody("lake", name, e.latlng);
            const app = _getApp();
            if (app && typeof app.selectWaterBody === "function") {
              app.selectWaterBody("lake", name, false);
            }
          });

          waterBodiesLayer.addLayer(poly);
          lakeFeatures.set(name.toLowerCase().trim(), { name, poly, bounds: poly.getBounds() });
        });
      }

      // 2. Folyók autentikus meanderes vonalai
      if (data.rivers) {
        data.rivers.forEach((river) => {
          const coords = river.geometry.coordinates;
          const name = river.properties.name;
          const tier = river.properties.tier;

          let baseWeight = 2.2;
          let baseOpacity = 0.65;
          let baseColor = "#0284c7";

          if (tier === "major") {
            baseWeight = 3.6;
            baseOpacity = 0.80;
            baseColor = "#0369a1";
          } else if (tier === "medium") {
            baseWeight = 2.5;
            baseOpacity = 0.70;
            baseColor = "#0284c7";
          } else {
            baseWeight = 1.8;
            baseOpacity = 0.55;
            baseColor = "#38bdf8";
          }

          const line = L.polyline(coords, {
            color: baseColor,
            weight: baseWeight,
            opacity: baseOpacity,
            smoothFactor: 1.0,
            lineCap: "round",
            lineJoin: "round",
            className: `river-polyline river-${tier}`,
          });
          line.originalStyle = {
            color: baseColor,
            weight: baseWeight,
            opacity: baseOpacity,
          };

          line.bindTooltip(
            `<div class="font-bold text-xs text-sky-200">🌊 ${name}</div><div class="text-[10px] text-slate-300">Kattints a részletes adatokhoz</div>`,
            { sticky: true, className: "custom-leaflet-tooltip" }
          );

          line.on("mouseover", () => {
            if (!selectedWaterLayers.includes(line)) {
              line.setStyle({ weight: baseWeight + 1.8, opacity: 0.95, color: "#38bdf8" });
            }
          });
          line.on("mouseout", () => {
            if (!selectedWaterLayers.includes(line)) {
              line.setStyle(line.originalStyle);
            }
          });
          line.on("click", (e) => {
            L.DomEvent.stopPropagation(e);
            focusWaterBody("river", name, e.latlng);
            const app = _getApp();
            if (app && typeof app.selectWaterBody === "function") {
              app.selectWaterBody("river", name, false);
            }
          });

          waterBodiesLayer.addLayer(line);

          // Eltárolás pontos név szerint
          const exactKey = name.toLowerCase().trim();
          if (!exactRiverFeatures.has(exactKey)) {
            exactRiverFeatures.set(exactKey, { name, lines: [], bounds: L.latLngBounds() });
          }
          const exactObj = exactRiverFeatures.get(exactKey);
          exactObj.lines.push(line);
          coords.forEach((pt) => exactObj.bounds.extend(pt));

          // Eltárolás kanonikus név szerint is (pl. Körösök, Duna)
          const canonName = _canonicalRiverName(name);
          const canonKey = canonName.toLowerCase().trim();
          if (!riverFeatures.has(canonKey)) {
            riverFeatures.set(canonKey, { name: canonName, lines: [], bounds: L.latLngBounds() });
          }
          const canonObj = riverFeatures.get(canonKey);
          canonObj.lines.push(line);
          coords.forEach((pt) => canonObj.bounds.extend(pt));
        });
      }
    } catch (err) {
      console.warn("Nem sikerült betölteni a vízrajzi réteget:", err);
    }
  }

  function getStatusColor(status) {
    switch (status) {
      case "critical_low":
        return "#ef4444"; // Élénk vörös
      case "low":
        return "#f59e0b"; // Borostyán sárga
      case "normal":
        return "#10b981"; // Smaragdzöld
      case "elevated":
        return "#0284c7"; // Kék
      case "flood_1":
        return "#eab308"; // Sárga
      case "flood_2":
        return "#f97316"; // Narancs
      case "flood_3":
        return "#dc2626"; // Mélyvörös/lila
      default:
        return "#38bdf8";
    }
  }

  function renderStations(stations) {
    markersLayer.clearLayers();
    markersMap.clear();

    stations.forEach((station) => {
      if (!station.lat || !station.lng) return;

      const color = getStatusColor(station.status);
      const isLake = station.type === "lake";
      const isCritical = station.status === "critical_low";
      const isFlood = station.status.startsWith("flood");

      let markerHtml = "";
      if (isLake) {
        // Tavi négyzetes/vízcsepp marker
        markerHtml = `
          <div class="hydro-marker ${isCritical ? 'pulse-critical' : ''}">
            <div class="hydro-marker-lake" style="background-color: ${color};">
              <svg class="w-3 h-3 text-white fill-current" viewBox="0 0 24 24"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>
            </div>
          </div>
        `;
      } else {
        // Folyami kör alakú pont marker
        markerHtml = `
          <div class="hydro-marker ${isCritical ? 'pulse-critical' : ''} ${isFlood ? 'pulse-flood' : ''}">
            <div class="hydro-marker-dot" style="background-color: ${color};"></div>
          </div>
        `;
      }

      const icon = L.divIcon({
        className: "custom-div-icon",
        html: markerHtml,
        iconSize: isLake ? [24, 24] : [16, 16],
        iconAnchor: isLake ? [12, 12] : [8, 8],
      });

      const marker = L.marker([station.lat, station.lng], { icon: icon });

      // Részletes letisztult buborék tooltip
      const diffSign = station.diff_from_normal > 0 ? "+" : "";
      const diffClass = station.diff_from_normal < -40 ? "text-amber-300" : (station.diff_from_normal > 40 ? "text-sky-300" : "text-emerald-300");

      const tooltipContent = `
        <div class="text-left font-sans">
          <div class="font-bold text-white text-xs flex items-center justify-between gap-2">
            <span>${station.name}</span>
            <span class="text-[10px] text-slate-400 font-normal">${station.river}</span>
          </div>
          <div class="mt-1 flex items-baseline gap-2">
            <span class="text-sm font-black text-cyan-300">${station.current_level} cm</span>
            <span class="text-[10px] ${diffClass}">Normálhoz: ${diffSign}${station.diff_from_normal} cm</span>
          </div>
          <div class="text-[10px] text-slate-300 mt-0.5">
            ${station.status_label}
          </div>
        </div>
      `;

      marker.bindTooltip(tooltipContent, {
        className: "custom-leaflet-tooltip",
        offset: [0, -10],
        direction: "top",
      });

      marker.on("click", (e) => {
        L.DomEvent.stopPropagation(e);
        focusLocation(station.lat, station.lng, 10.5, station.river);
        highlightMarker(station.code);
        const app = _getApp();
        if (app && typeof app.selectStation === "function") {
          app.selectStation(station.code, false);
        }
      });

      markersLayer.addLayer(marker);
      markersMap.set(station.code, marker);
    });
  }

  function highlightMarker(stationCode) {
    if (selectedMarker) {
      const el = selectedMarker.getElement();
      if (el) el.querySelector(".hydro-marker")?.classList.remove("selected");
    }

    const marker = markersMap.get(stationCode);
    if (marker) {
      selectedMarker = marker;
      const el = marker.getElement();
      if (el) el.querySelector(".hydro-marker")?.classList.add("selected");
      marker.openTooltip();
    }
  }

  function focusLocation(lat, lng, zoom = 10.5, waterName = null) {
    if (!map) return;
    map.flyTo([lat, lng], zoom, {
      duration: 1.3,
      easeLinearity: 0.25,
    });

    if (waterName) {
      const lake = _findLake(waterName);
      if (lake) {
        _highlightWaterLayers([lake.poly], {
          fillColor: "#38bdf8",
          fillOpacity: 0.75,
          weight: 3.2,
          color: "#38bdf8",
        });
      } else {
        const river = _findRiver(waterName);
        if (river && river.lines.length > 0) {
          _highlightWaterLayers(river.lines, (l) => ({
            color: "#38bdf8",
            weight: (l.originalStyle?.weight || 2.5) + 2.8,
            opacity: 1.0,
          }));
        }
      }
    }
  }

  function resetView() {
    if (!map) return;
    if (resetWaterStyleFn) {
      resetWaterStyleFn();
    }
    if (selectedMarker) {
      const el = selectedMarker.getElement();
      if (el) el.querySelector(".hydro-marker")?.classList.remove("selected");
      selectedMarker.closeTooltip();
      selectedMarker = null;
    }
    map.fitBounds(HUNGARY_BOUNDS, {
      padding: [25, 25],
      maxZoom: 8,
      duration: 0.8,
    });
  }

  function zoomIn() {
    if (map) map.zoomIn();
  }

  function zoomOut() {
    if (map) map.zoomOut();
  }

  return {
    init,
    renderStations,
    highlightMarker,
    focusLocation,
    focusWaterBody,
    resetView,
    switchBasemap,
    zoomIn,
    zoomOut,
    getStatusColor,
  };
})();

if (typeof window !== "undefined") {
  window.MapModule = MapModule;
}
