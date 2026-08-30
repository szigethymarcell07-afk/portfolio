/**
 * Magyarország Vízállás Monitor - Fő Alkalmazás Logika (App)
 * Adatlekérés, UI interakciók, szintmérő animációk és keresés.
 */

const App = (function () {
  let allStations = [];
  let filteredStations = [];
  let lakesData = {};
  let overviewData = {};
  let selectedStation = null;
  let activeFilter = "all";
  let activeTab = "lakes";
  let currentParentWaterBody = null;

  async function init() {
    // Inicializáljuk a térképet
    MapModule.init();

    // Lucide ikonok inicializálása
    lucide.createIcons();

    // Eseménykezelők bekötése
    _bindEvents();

    // Adatok betöltése a backendről
    await fetchAllData();

    // Alapértelmezetten válasszuk ki Budapestet az elemzőben referenciaként
    const defaultStation = allStations.find((s) => s.code === "442027") || allStations[0];
    if (defaultStation) {
      _populateInspector(defaultStation, false);
    }
  }

  function _bindEvents() {
    // Vissza a folyóhoz / tóhoz gomb
    const backBtn = document.getElementById("ins-back-to-parent-btn");
    if (backBtn) {
      backBtn.addEventListener("click", () => {
        if (currentParentWaterBody) {
          selectWaterBody(currentParentWaterBody.type, currentParentWaterBody.name, true);
        }
      });
    }

    // Folyó címke kattintása az állomáslapon (közvetlen ugrás a folyóra)
    const riverBadge = document.getElementById("ins-river-badge");
    if (riverBadge) {
      riverBadge.addEventListener("click", () => {
        if (selectedStation && selectedStation.river) {
          selectWaterBody("river", selectedStation.river, true);
        }
      });
    }

    // Frissítés gomb
    const refreshBtn = document.getElementById("refresh-btn");
    refreshBtn.addEventListener("click", async () => {
      const icon = refreshBtn.querySelector(".refresh-icon");
      icon.classList.add("spinning");
      refreshBtn.disabled = true;

      try {
        const res = await fetch("/api/refresh", { method: "POST" });
        const json = await res.json();
        if (json.success) {
          await fetchAllData();
        }
      } catch (err) {
        console.error("Hiba a frissítés során:", err);
      } finally {
        icon.classList.remove("spinning");
        refreshBtn.disabled = false;
      }
    });

    // Térkép visszaállítása gomb
    document.getElementById("reset-view-btn").addEventListener("click", () => {
      MapModule.resetView();
    });

    // Zoom gombok eseménykezelői (külön a keresőtől a jobb alsó sarokban)
    const zoomInBtn = document.getElementById("zoom-in-btn");
    if (zoomInBtn) {
      zoomInBtn.addEventListener("click", () => {
        MapModule.zoomIn();
      });
    }
    const zoomOutBtn = document.getElementById("zoom-out-btn");
    if (zoomOutBtn) {
      zoomOutBtn.addEventListener("click", () => {
        MapModule.zoomOut();
      });
    }

    // Csemperéteg váltó gombok (Topográfia, OSM, Letisztult)
    const basemapBtns = document.querySelectorAll(".basemap-btn");
    basemapBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        let type = "topo";
        if (btn.id === "basemap-osm-btn") type = "osm";
        else if (btn.id === "basemap-light-btn") type = "light";

        basemapBtns.forEach((b) => {
          b.classList.remove("active", "bg-sky-600", "text-white", "shadow");
          b.classList.add("text-slate-400");
        });
        btn.classList.add("active", "bg-sky-600", "text-white", "shadow");
        btn.classList.remove("text-slate-400");

        MapModule.switchBasemap(type);
      });
    });

    // Szűrőgombok
    const filterBtns = document.querySelectorAll(".filter-btn");
    filterBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        filterBtns.forEach((b) => {
          b.classList.remove("active", "bg-sky-600", "text-white", "shadow");
          b.classList.add("text-slate-400");
        });
        btn.classList.add("active", "bg-sky-600", "text-white", "shadow");
        btn.classList.remove("text-slate-400");

        activeFilter = btn.getAttribute("data-filter");
        _applyFilters();
      });
    });

    // Keresőmező
    const searchInput = document.getElementById("search-input");
    const clearBtn = document.getElementById("search-clear-btn");

    searchInput.addEventListener("input", (e) => {
      const val = e.target.value.trim();
      clearBtn.classList.toggle("hidden", val === "");
      _applyFilters();
    });

    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        _handleSearchSubmit();
      }
    });

    clearBtn.addEventListener("click", () => {
      searchInput.value = "";
      clearBtn.classList.add("hidden");
      _applyFilters();
      searchInput.focus();
    });

    const searchIcon = searchInput.parentElement?.querySelector("[data-lucide='search']");
    if (searchIcon) {
      searchIcon.style.cursor = "pointer";
      searchIcon.title = "Keresés és ráközelítés (Enter)";
      searchIcon.addEventListener("click", () => {
        _handleSearchSubmit();
      });
    }

    // Oldalsáv fülek váltása
    document.getElementById("tab-lakes-btn").addEventListener("click", () => _switchTab("lakes"));
    document.getElementById("tab-inspector-btn").addEventListener("click", () => _switchTab("inspector"));
    document.getElementById("tab-list-btn").addEventListener("click", () => _switchTab("list"));

    // Tó-kártyák kattintás eseménye
    const lakeCards = document.querySelectorAll(".lake-card");
    lakeCards.forEach((card) => {
      card.addEventListener("click", () => {
        const code = card.getAttribute("data-lake-code");
        const lakeTitle = card.querySelector("h3")?.textContent?.trim();
        if (lakeTitle) {
          selectWaterBody("lake", lakeTitle, true);
        } else if (code) {
          const lat = parseFloat(card.getAttribute("data-lat"));
          const lng = parseFloat(card.getAttribute("data-lng"));
          if (lat && lng) {
            MapModule.focusLocation(lat, lng, 10.5);
          }
          selectStation(code);
        }
      });
    });

    // Lista rendező gombok
    document.getElementById("sort-name-btn").addEventListener("click", () => {
      filteredStations.sort((a, b) => a.name.localeCompare(b.name, "hu"));
      _renderStationsList();
    });

    document.getElementById("sort-diff-btn").addEventListener("click", () => {
      filteredStations.sort((a, b) => a.diff_from_normal - b.diff_from_normal);
      _renderStationsList();
    });
  }

  async function fetchAllData() {
    try {
      // Párhuzamos lekérés
      const [overviewRes, lakesRes, stationsRes] = await Promise.all([
        fetch("/api/overview"),
        fetch("/api/lakes"),
        fetch("/api/stations"),
      ]);

      overviewData = await overviewRes.json();
      const lakesJson = await lakesRes.json();
      lakesData = lakesJson.lakes;
      const stationsJson = await stationsRes.json();
      allStations = stationsJson.stations;

      // Fejléc és statisztikák frissítése
      _updateHeaderStats();

      // Tavak panel frissítése
      _updateLakesPanel();

      // Térkép és állomáslista frissítése
      _applyFilters();

      // Frissítési idő kiírása
      if (stationsJson.updated_at) {
        document.getElementById("last-updated-text").textContent = stationsJson.updated_at;
      }
    } catch (err) {
      console.error("Adatbetöltési hiba:", err);
    }
  }

  function _updateHeaderStats() {
    const o = overviewData.overview || {};
    document.getElementById("header-avg-capacity").textContent = `${o.avg_capacity || 0}%`;
    document.getElementById("header-drought-count").textContent = `${o.drought_count || 0} állomás`;
    document.getElementById("header-normal-count").textContent = `${o.normal_count || 0} állomás`;
  }

  function _updateLakesPanel() {
    // Balaton
    const b = lakesData.balaton;
    if (b) {
      document.getElementById("lake-balaton-level").textContent = `${b.current_level} cm`;
      document.getElementById("lake-balaton-temp").textContent = `${b.temp || "--"} °C`;
      document.getElementById("lake-balaton-diff").textContent = `${b.diff} cm vízhiány`;
      const balatonPct = Math.max(5, Math.min(100, Math.round((b.current_level / 120) * 100)));
      document.getElementById("lake-balaton-progress").style.width = `${balatonPct}%`;
    }

    // Velencei-tó
    const v = lakesData.velence;
    if (v) {
      document.getElementById("lake-velence-level").textContent = `${v.current_level} cm`;
      document.getElementById("lake-velence-temp").textContent = `${v.temp || "--"} °C`;
      document.getElementById("lake-velence-diff").textContent = `${v.diff} cm kritikus hiány`;
      const velencePct = Math.max(5, Math.min(100, Math.round((v.current_level / 170) * 100)));
      document.getElementById("lake-velence-progress").style.width = `${velencePct}%`;
    }

    // Fertő-tó
    const f = lakesData.ferto;
    if (f) {
      document.getElementById("lake-ferto-level").textContent = `${f.current_level} cm`;
      document.getElementById("lake-ferto-temp").textContent = `${f.temp || "--"} °C`;
      document.getElementById("lake-ferto-diff").textContent = `Eltérés: ${f.diff} cm`;
      const fertoPct = Math.max(5, Math.min(100, Math.round((f.current_level / 110) * 100)));
      document.getElementById("lake-ferto-progress").style.width = `${fertoPct}%`;
    }

    // Tisza-tó
    const t = lakesData.tisza_to;
    if (t) {
      document.getElementById("lake-tisza-level").textContent = `${t.current_level} cm`;
      document.getElementById("lake-tisza-temp").textContent = `${t.temp || "--"} °C`;
      const tiszaPct = Math.max(5, Math.min(100, Math.round((t.current_level / 740) * 100)));
      document.getElementById("lake-tisza-progress").style.width = `${tiszaPct}%`;
    }
  }

  function _normalizeText(str) {
    return (str || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  function _applyFilters() {
    const searchInput = document.getElementById("search-input");
    const searchVal = searchInput ? searchInput.value.trim().toLowerCase() : "";
    const searchNorm = _normalizeText(searchVal);

    filteredStations = allStations.filter((s) => {
      // Típus és állapot szűrő
      if (activeFilter === "lake" && s.type !== "lake") return false;
      if (activeFilter === "river" && s.type !== "river") return false;
      if (activeFilter === "drought" && !["critical_low", "low"].includes(s.status)) return false;

      // Szöveges keresés (ékezetes és ékezetmentes támogatással)
      if (searchVal) {
        const matchName = s.name.toLowerCase().includes(searchVal) || _normalizeText(s.name).includes(searchNorm);
        const matchRiver = s.river && (s.river.toLowerCase().includes(searchVal) || _normalizeText(s.river).includes(searchNorm));
        const matchBasin = s.basin && (s.basin.toLowerCase().includes(searchVal) || _normalizeText(s.basin).includes(searchNorm));
        if (!matchName && !matchRiver && !matchBasin) return false;
      }

      return true;
    });

    // Térképi markerek renderelése a szűrt állomásokkal
    MapModule.renderStations(filteredStations);

    // Lista renderelése
    _renderStationsList();

    // Számláló frissítése
    document.getElementById("station-count-badge").textContent = filteredStations.length;
    document.getElementById("list-total-count").textContent = filteredStations.length;
  }

  function _handleSearchSubmit() {
    const searchInput = document.getElementById("search-input");
    if (!searchInput) return;

    const rawVal = searchInput.value.trim();
    if (!rawVal) return;

    const val = rawVal.toLowerCase();
    const valNorm = _normalizeText(rawVal);
    searchInput.blur(); // Billentyűzet elrejtése mobilon/tableten

    // 1. Kiemelt tavak keresése (Balaton, Velencei-tó, Fertő-tó, Tisza-tó)
    const isBalaton = valNorm.includes("balaton") || valNorm === "balcsi";
    const isVelence = valNorm.includes("velence");
    const isFerto = valNorm.includes("ferto");
    const isTiszaTo = valNorm.includes("tisza-to") || valNorm.includes("tiszato") || valNorm.includes("tisza to");

    if (isBalaton) {
      selectWaterBody("lake", "Balaton", true);
      return;
    }
    if (isVelence) {
      selectWaterBody("lake", "Velencei-tó", true);
      return;
    }
    if (isFerto) {
      selectWaterBody("lake", "Fertő-tó", true);
      return;
    }
    if (isTiszaTo) {
      selectWaterBody("lake", "Tisza-tó", true);
      return;
    }

    // 2. Pontos állomás / településnév egyezés (pl. Budapest, Szeged, Siófok, Tiszabercel, Győr)
    const exactStation = allStations.find(
      (s) => s.name.toLowerCase() === val || _normalizeText(s.name) === valNorm
    );
    if (exactStation) {
      selectStation(exactStation.code, true);
      return;
    }

    // 3. Folyónév egyezés (pl. Duna, Tisza, Dráva, Rába, Sajó, Bodrog, Hernád, Maros, Ipoly, stb.)
    const riverDefinitions = [
      { canon: "Duna", keys: ["duna", "danube"] },
      { canon: "Tisza", keys: ["tisza"] },
      { canon: "Dráva", keys: ["drava"] },
      { canon: "Rába", keys: ["raba", "raab"] },
      { canon: "Maros", keys: ["maros", "mures"] },
      { canon: "Mura", keys: ["mura"] },
      { canon: "Sajó", keys: ["sajo"] },
      { canon: "Hernád", keys: ["hernad"] },
      { canon: "Bodrog", keys: ["bodrog"] },
      { canon: "Ipoly", keys: ["ipoly"] },
      { canon: "Zagyva", keys: ["zagyva"] },
      { canon: "Zala", keys: ["zala"] },
      { canon: "Sió", keys: ["sio"] },
      { canon: "Kapos", keys: ["kapos"] },
      { canon: "Körösök", keys: ["koros", "korosok", "berettyo", "sebes-koros", "fekete-koros", "feher-koros", "kettos-koros", "harmas-koros"] },
      { canon: "Szamos", keys: ["szamos"] },
      { canon: "Kraszna", keys: ["kraszna"] },
      { canon: "Lajta", keys: ["lajta"] },
      { canon: "Mosoni-Duna", keys: ["mosoni-duna", "mosoniduna"] },
      { canon: "Szentendrei-Duna", keys: ["szentendrei-duna", "szendreiduna"] },
    ];

    const exactRiver = riverDefinitions.find((r) =>
      r.keys.some((k) => k === valNorm) || _normalizeText(r.canon) === valNorm
    );
    if (exactRiver) {
      selectWaterBody("river", exactRiver.canon, true);
      return;
    }

    // 4. Állomásnév előtag egyezés (pl. "szol" -> Szolnok, "budap" -> Budapest, "tiszab" -> Tiszabercel)
    const startsStation = allStations.find(
      (s) => s.name.toLowerCase().startsWith(val) || _normalizeText(s.name).startsWith(valNorm)
    );
    if (startsStation) {
      selectStation(startsStation.code, true);
      return;
    }

    // 5. Részleges folyónév egyezés (pl. "dun" -> Duna, "tisz" -> Tisza, "drav" -> Dráva)
    const partialRiver = riverDefinitions.find((r) =>
      r.keys.some((k) => k.startsWith(valNorm) || valNorm.startsWith(k)) ||
      _normalizeText(r.canon).startsWith(valNorm)
    );
    if (partialRiver) {
      selectWaterBody("river", partialRiver.canon, true);
      return;
    }

    // 6. Részleges állomásnév egyezés (bárhol szerepel a névben)
    const partialStation = allStations.find(
      (s) => s.name.toLowerCase().includes(val) || _normalizeText(s.name).includes(valNorm)
    );
    if (partialStation) {
      selectStation(partialStation.code, true);
      return;
    }

    // 7. Ha van éppen aktív szűrt találat (a szűrt lista legelső eleme)
    if (filteredStations && filteredStations.length > 0) {
      selectStation(filteredStations[0].code, true);
      return;
    }
  }

  function _renderStationsList() {
    const container = document.getElementById("stations-card-list");
    container.innerHTML = "";

    if (filteredStations.length === 0) {
      container.innerHTML = `
        <div class="text-center py-8 text-slate-500 text-xs">
          Nincs a keresési feltételeknek megfelelő mérőállomás.
        </div>
      `;
      return;
    }

    filteredStations.forEach((s) => {
      const card = document.createElement("div");
      card.className =
        "p-3 rounded-xl bg-slate-900/70 hover:bg-slate-850 border border-slate-800/80 hover:border-sky-500/40 transition cursor-pointer flex items-center justify-between text-xs";

      const diffSign = s.diff_from_normal > 0 ? "+" : "";
      const diffColor =
        s.diff_from_normal < -40
          ? "text-red-400"
          : s.diff_from_normal > 40
          ? "text-sky-400"
          : "text-emerald-400";

      let statusDotClass = "bg-emerald-500";
      if (s.status === "critical_low") statusDotClass = "bg-red-500";
      else if (s.status === "low") statusDotClass = "bg-amber-400";
      else if (s.status === "elevated") statusDotClass = "bg-sky-400";
      else if (s.status.startsWith("flood")) statusDotClass = "bg-purple-500";

      card.innerHTML = `
        <div class="flex items-center gap-2.5">
          <span class="w-2.5 h-2.5 rounded-full ${statusDotClass} shrink-0"></span>
          <div>
            <div class="font-bold text-white flex items-center gap-1.5">
              <span>${s.name}</span>
              <span class="text-[10px] text-slate-400 font-normal">(${s.river})</span>
            </div>
            <div class="text-[11px] text-slate-400 mt-0.5">
              Normál: <strong class="text-slate-300">${s.normal_level} cm</strong> • Mederteltség: <strong class="text-slate-300">${s.capacity_pct}%</strong>
            </div>
          </div>
        </div>
        <div class="text-right">
          <div class="font-black text-sm text-cyan-300">${s.current_level} cm</div>
          <div class="text-[10px] font-semibold ${diffColor}">${diffSign}${s.diff_from_normal} cm</div>
        </div>
      `;

      card.addEventListener("click", () => {
        selectStation(s.code);
        if (s.lat && s.lng) {
          MapModule.focusLocation(s.lat, s.lng, 10.5);
        }
      });

      container.appendChild(card);
    });
  }

  function selectStation(code, zoomMap = true) {
    const station = allStations.find((s) => s.code === code);
    if (!station) return;

    selectedStation = station;

    // Térképi marker kiemelése
    MapModule.highlightMarker(station.code);

    // Ha kértük a zoomolást, fókuszáljunk az állomásra és emeljük ki a folyót
    if (zoomMap && station.lat && station.lng) {
      MapModule.focusLocation(station.lat, station.lng, 10.5, station.river);
    }

    // Elemző panel feltöltése
    _populateInspector(station, true);

    // Automatikusan váltsunk az Állomás Elemzés fülre
    _switchTab("inspector");
  }

  function _populateInspector(station, animate = true) {
    document.getElementById("tab-inspector-title").textContent = `${station.name} Elemzés`;

    // Al-nézetek váltása
    document.getElementById("ins-station-subview").classList.remove("hidden");
    document.getElementById("ins-river-subview").classList.add("hidden");
    document.getElementById("ins-lake-subview").classList.add("hidden");

    // Vissza gomb szülő folyóhoz / tóhoz
    const backBtn = document.getElementById("ins-back-to-parent-btn");
    const backLabel = document.getElementById("ins-back-to-parent-label");
    if (currentParentWaterBody && backBtn && backLabel) {
      backBtn.classList.remove("hidden");
      backLabel.textContent = `Vissza a(z) ${currentParentWaterBody.name} áttekintéséhez`;
    } else if (backBtn) {
      backBtn.classList.add("hidden");
    }

    document.getElementById("ins-river-badge").textContent = station.river;
    document.getElementById("ins-code").textContent = `#${station.code}`;
    document.getElementById("ins-name").textContent = station.name;
    document.getElementById("ins-desc").textContent = station.description || "";

    // Státusz címke
    const badgeEl = document.getElementById("ins-status-badge");
    badgeEl.textContent = station.status_label;

    if (station.status === "critical_low") {
      badgeEl.className = "inline-block px-2.5 py-1 text-xs font-bold rounded-full bg-red-500/20 text-red-400 border border-red-500/40";
    } else if (station.status === "low") {
      badgeEl.className = "inline-block px-2.5 py-1 text-xs font-bold rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/40";
    } else if (station.status === "normal") {
      badgeEl.className = "inline-block px-2.5 py-1 text-xs font-bold rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40";
    } else if (station.status === "elevated") {
      badgeEl.className = "inline-block px-2.5 py-1 text-xs font-bold rounded-full bg-sky-500/20 text-sky-400 border border-sky-500/40";
    } else {
      badgeEl.className = "inline-block px-2.5 py-1 text-xs font-bold rounded-full bg-purple-500/20 text-purple-400 border border-purple-500/40";
    }

    // Trend
    const trendEl = document.getElementById("ins-trend");
    const trendSign = station.change_24h > 0 ? "+" : "";
    trendEl.innerHTML = `<span>24h változás:</span> <strong class="text-slate-100">${trendSign}${station.change_24h} cm ${station.trend_symbol}</strong>`;

    // Szintek
    document.getElementById("ins-current-level").innerHTML = `${station.current_level} <span class="text-xs font-normal text-slate-400">cm</span>`;
    document.getElementById("ins-normal-level").innerHTML = `${station.normal_level} <span class="text-xs font-normal text-slate-400">cm</span>`;
    document.getElementById("ins-capacity-pct").textContent = `${station.capacity_pct}% mederteltség`;

    // Eltérés és kiértékelés szöveg
    const diffEvalEl = document.getElementById("ins-diff-eval");
    if (station.diff_from_normal < -40) {
      diffEvalEl.textContent = `${station.diff_from_normal} cm vízhiány`;
      diffEvalEl.className = "text-[11px] font-bold text-red-400 mt-0.5";
    } else if (station.diff_from_normal > 40) {
      diffEvalEl.textContent = `+${station.diff_from_normal} cm többlet`;
      diffEvalEl.className = "text-[11px] font-bold text-sky-400 mt-0.5";
    } else {
      diffEvalEl.textContent = "Optimális átlag";
      diffEvalEl.className = "text-[11px] font-bold text-emerald-400 mt-0.5";
    }

    // Vízhőfok és Vízhozam
    document.getElementById("ins-temp").textContent = station.water_temp ? `${station.water_temp} °C` : "Nincs adat";
    document.getElementById("ins-flow").textContent = station.flow_rate ? `${station.flow_rate} m³/s` : "Nincs mért hozam";

    // Határértékek
    document.getElementById("ins-lkv").textContent = `${station.lkv} cm`;
    document.getElementById("ins-norm-val").textContent = `${station.normal_level} cm`;
    document.getElementById("ins-flood1").textContent = `${station.flood_1} cm`;
    document.getElementById("ins-flood3").textContent = `${station.flood_3} cm`;

    document.getElementById("ins-detail-lkv").textContent = `${station.lkv} cm`;
    document.getElementById("ins-detail-norm").textContent = `${station.normal_level} cm`;
    document.getElementById("ins-detail-f1").textContent = `${station.flood_1} cm`;
    document.getElementById("ins-detail-f2").textContent = `${station.flood_2} cm`;
    document.getElementById("ins-detail-f3").textContent = `${station.flood_3} cm`;
    document.getElementById("ins-detail-lnv").textContent = `${station.lnv} cm`;

    // Interaktív Szintmérő Mutató Kiszámítása
    _calculateGaugePosition(station);

    // Folyómeder Keresztmetszeti Profil Kiszámítása
    _calculateRiverbedProfile(station, "meder");

    // Hidrológiai Diagnózis Generálása
    _generateDiagnosis(station);

    // Frissítsük a Lucide ikonokat a panelben
    lucide.createIcons();
  }

  function _calculateGaugePosition(station) {
    const cur = station.current_level;
    const norm = station.normal_level;
    const lkv = station.lkv;
    const f3 = station.flood_3;

    let pct = 50;

    if (cur <= lkv) {
      pct = 5;
    } else if (cur <= norm) {
      // LKV (5%) és Normál (50%) között
      const ratio = (cur - lkv) / Math.max(1, norm - lkv);
      pct = 5 + ratio * 45;
    } else if (cur <= f3) {
      // Normál (50%) és III. fok (92%) között
      const ratio = (cur - norm) / Math.max(1, f3 - norm);
      pct = 50 + ratio * 42;
    } else {
      pct = 95;
    }

    pct = Math.max(4, Math.min(96, pct));

    const arrowEl = document.getElementById("ins-gauge-arrow");
    const tagEl = document.getElementById("ins-gauge-current-tag");

    if (arrowEl) arrowEl.style.left = `${pct}%`;
    if (tagEl) tagEl.textContent = `Most: ${cur} cm`;
  }

  function _calculateRiverbedProfile(station, prefix = "meder") {
    if (!station) return;

    const cur = station.current_level !== undefined ? station.current_level : 0;
    const norm = station.normal_level !== undefined ? station.normal_level : 250;
    const lkv = station.lkv !== undefined ? station.lkv : 50;
    const f1 = station.flood_1 || Math.round(norm * 1.6);
    const diff = station.diff_from_normal !== undefined ? station.diff_from_normal : (cur - norm);

    // Meder geometria Y koordináták (viewBox: 460 x 200)
    // Mederfenék Y: 160 px (itt van az LKV szint)
    // Gátkorona Y: 35 px (töltés magasság)
    // Magasság tartomány: 160 - 35 = 125 px
    const yBed = 160;
    const yCrest = 35;
    const heightSpan = yBed - yCrest; // 125 px

    // Skálázási referencia: mederfenéktől (lkv) a gátkoronáig
    const topRef = Math.max(f1, norm * 1.6, cur * 1.15);
    const valSpan = Math.max(80, topRef - lkv);

    function toY(val) {
      const pct = (val - lkv) / valSpan;
      const clamped = Math.max(0.02, Math.min(0.96, pct));
      return yBed - clamped * heightSpan;
    }

    const yCur = toY(cur);
    const yNorm = toY(norm);
    const yF1 = toY(f1);

    // Rézsű dőlése (0.52 faktor):
    // Bal part: x = 50 + (y - 35) * 0.52
    // Jobb part: x = 410 - (y - 35) * 0.52
    function getLeftX(y) {
      return 50 + Math.max(0, Math.min(125, y - yCrest)) * 0.52;
    }
    function getRightX(y) {
      return 410 - Math.max(0, Math.min(125, y - yCrest)) * 0.52;
    }

    const xCurLeft = getLeftX(yCur);
    const xCurRight = getRightX(yCur);
    const xNormLeft = getLeftX(yNorm);
    const xNormRight = getRightX(yNorm);

    // 1. Víztest sokszög és vízfelszín vonal
    const waterPoly = document.getElementById(`${prefix}-water-poly`);
    if (waterPoly) {
      waterPoly.setAttribute(
        "points",
        `115,${yBed} 345,${yBed} ${xCurRight.toFixed(1)},${yCur.toFixed(1)} ${xCurLeft.toFixed(1)},${yCur.toFixed(1)}`
      );
    }
    const waterSurface = document.getElementById(`${prefix}-water-surface`);
    if (waterSurface) {
      waterSurface.setAttribute("x1", xCurLeft.toFixed(1));
      waterSurface.setAttribute("y1", yCur.toFixed(1));
      waterSurface.setAttribute("x2", xCurRight.toFixed(1));
      waterSurface.setAttribute("y2", yCur.toFixed(1));
    }

    // 2. Elvárt normál szint vonal és címke
    const normLine = document.getElementById(`${prefix}-normal-line`);
    if (normLine) {
      normLine.setAttribute("x1", (xNormLeft - 22).toFixed(1));
      normLine.setAttribute("y1", yNorm.toFixed(1));
      normLine.setAttribute("x2", (xNormRight + 15).toFixed(1));
      normLine.setAttribute("y2", yNorm.toFixed(1));
    }
    const normTag = document.getElementById(`${prefix}-normal-tag`);
    if (normTag) {
      normTag.setAttribute("transform", `translate(${Math.min(375, xNormRight + 8).toFixed(1)}, ${(yNorm - 8).toFixed(1)})`);
    }
    const normTagText = document.getElementById(`${prefix}-normal-tag-text`);
    if (normTagText) {
      normTagText.textContent = `Normál: ${norm} cm`;
    }

    // 3. Jelenlegi vízszint mutató címke (a meder közepén, a vízfelszín felett)
    const curTag = document.getElementById(`${prefix}-current-tag`);
    if (curTag) {
      const tagY = Math.max(22, yCur - 2);
      curTag.setAttribute("transform", `translate(230, ${tagY.toFixed(1)})`);
    }
    const curTagText = document.getElementById(`${prefix}-current-tag-text`);
    if (curTagText) {
      curTagText.textContent = `Most: ${cur} cm`;
    }

    // 4. Vízhiány zóna és méretnyíl (ha a vízszint a normál alatt van)
    const deficitPoly = document.getElementById(`${prefix}-deficit-poly`);
    const diffArrowGroup = document.getElementById(`${prefix}-diff-arrow-group`);
    const badgeStatus = document.getElementById(`${prefix}-badge-status`);

    if (cur < norm) {
      if (deficitPoly) {
        deficitPoly.setAttribute("style", "display: block;");
        deficitPoly.setAttribute(
          "points",
          `${xNormLeft.toFixed(1)},${yNorm.toFixed(1)} ${xNormRight.toFixed(1)},${yNorm.toFixed(1)} ${xCurRight.toFixed(1)},${yCur.toFixed(1)} ${xCurLeft.toFixed(1)},${yCur.toFixed(1)}`
        );
      }
      if (diffArrowGroup) {
        diffArrowGroup.setAttribute("style", "display: block;");
        const arrowX = Math.max(68, xCurLeft - 18);
        const arrow = document.getElementById(`${prefix}-diff-arrow`);
        if (arrow) {
          arrow.setAttribute("x1", arrowX.toFixed(1));
          arrow.setAttribute("y1", yNorm.toFixed(1));
          arrow.setAttribute("x2", arrowX.toFixed(1));
          arrow.setAttribute("y2", yCur.toFixed(1));
        }
        const badgeBg = document.getElementById(`${prefix}-diff-badge-bg`);
        const badgeText = document.getElementById(`${prefix}-diff-badge-text`);
        const midY = (yNorm + yCur) / 2;
        if (badgeBg) {
          badgeBg.setAttribute("x", (arrowX - 58).toFixed(1));
          badgeBg.setAttribute("y", (midY - 7).toFixed(1));
        }
        if (badgeText) {
          badgeText.setAttribute("x", (arrowX - 29).toFixed(1));
          badgeText.setAttribute("y", (midY + 3.5).toFixed(1));
          badgeText.textContent = `${diff} cm`;
        }
      }
      if (badgeStatus) {
        badgeStatus.className = "px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-red-500/20 text-red-400 border border-red-500/30";
        badgeStatus.textContent = `${diff} cm vízhiány a mederben`;
      }
    } else {
      if (deficitPoly) deficitPoly.setAttribute("style", "display: none;");
      if (diffArrowGroup) diffArrowGroup.setAttribute("style", "display: none;");
      if (badgeStatus) {
        if (cur > (f1 || norm * 1.5)) {
          badgeStatus.className = "px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/40";
          badgeStatus.textContent = "Árhullám / Magas mederteltség";
        } else {
          badgeStatus.className = "px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40";
          badgeStatus.textContent = `+${diff} cm normál mederteltség`;
        }
      }
    }

    // 5. Árvíz I. fok vonal
    const floodLine = document.getElementById(`${prefix}-flood1-line`);
    const floodText = document.getElementById(`${prefix}-flood1-text`);
    if (f1 && f1 > norm) {
      if (floodLine) {
        floodLine.setAttribute("style", "display: block;");
        floodLine.setAttribute("y1", yF1.toFixed(1));
        floodLine.setAttribute("y2", yF1.toFixed(1));
      }
      if (floodText) {
        floodText.setAttribute("style", "display: block;");
        floodText.setAttribute("y", (yF1 - 4).toFixed(1));
        floodText.textContent = `Árvíz I. fok: ${f1} cm`;
      }
    } else {
      if (floodLine) floodLine.setAttribute("style", "display: none;");
      if (floodText) floodText.setAttribute("style", "display: none;");
    }

    // 6. LKV szöveg
    const lkvText = document.getElementById(`${prefix}-lkv-text`);
    if (lkvText) {
      lkvText.textContent = `Mederfenék • LKV: ${lkv} cm`;
    }

    // 7. Alsó statisztikai számok
    const statCur = document.getElementById(`${prefix}-stat-current`);
    if (statCur) statCur.textContent = `${cur} cm`;
    const statCap = document.getElementById(`${prefix}-stat-cap`);
    if (statCap) statCap.textContent = `${station.capacity_pct || 0}% teltség`;
    const statNorm = document.getElementById(`${prefix}-stat-norm`);
    if (statNorm) statNorm.textContent = `${norm} cm`;
    const statDiff = document.getElementById(`${prefix}-stat-diff`);
    if (statDiff) {
      statDiff.textContent = `${diff > 0 ? "+" : ""}${diff} cm`;
      statDiff.className = `text-xs font-black mt-0.5 ${diff < -40 ? "text-red-400" : (diff > 40 ? "text-sky-400" : "text-emerald-400")}`;
    }
    const statDiffLabel = document.getElementById(`${prefix}-stat-diff-label`);
    if (statDiffLabel) {
      statDiffLabel.textContent = diff < -40 ? "vízhiány a mederből" : (diff > 40 ? "többlet vízállás" : "normál tartomány");
    }
  }

  function _generateDiagnosis(station) {
    const cur = station.current_level;
    const norm = station.normal_level;
    const diff = station.diff_from_normal;
    const name = station.name;
    const river = station.river;

    let diagnosis = "";

    if (station.type === "lake") {
      if (diff < -50) {
        diagnosis = `
          A <strong class="text-white">${river} (${name})</strong> jelenlegi vízállása <strong class="text-red-400">${cur} cm</strong>, 
          amely jelentősen, <strong class="text-red-400">${Math.abs(diff)} cm-rel</strong> marad el az ideális szabályozási célértéktől (${norm} cm). 
          A tó vízállása jelenleg erősen alacsony, aszályos időszakra jellemző állapotban van.
        `;
      } else {
        diagnosis = `
          A <strong class="text-white">${river} (${name})</strong> vízállása <strong class="text-emerald-400">${cur} cm</strong>, 
          amely megfelel az elvárt optimális tartománynak. A meder telítettsége kiegyensúlyozott.
        `;
      }
    } else {
      if (diff < -80) {
        diagnosis = `
          A <strong class="text-white">${name}</strong> mérőállomáson a <strong class="text-white">${river}</strong> jelenlegi vízállása 
          <strong class="text-amber-300">${cur} cm</strong>, ami <strong class="text-red-400">${Math.abs(diff)} cm-rel</strong> alacsonyabb az elvárt normál középvízszintnél (${norm} cm). 
          A meder telítettsége alacsony (${station.capacity_pct}%), árhullám nem fenyeget, a vízjárás apadó/kisvizes tendenciát mutat.
        `;
      } else if (diff >= -80 && diff <= 40) {
        diagnosis = `
          A <strong class="text-white">${name}</strong> szakaszon a <strong class="text-white">${river}</strong> vízállása 
          <strong class="text-emerald-400">${cur} cm</strong>. Ez szinte pontosan megegyezik a folyószakasz elvárt normál középvízszintjével (${norm} cm). 
          A folyó állapota hidrológiai és hajózási szempontból is optimális.
        `;
      } else if (station.status.startsWith("flood")) {
        diagnosis = `
          <span class="text-red-400 font-bold">FIGYELEM:</span> A <strong class="text-white">${name}</strong> szakaszon a <strong class="text-white">${river}</strong> vízállása 
          <strong class="text-red-400">${cur} cm</strong>, ami meghaladja a(z) ${station.status_label} szintjét! 
          Árvízvédelmi felkészültség vagy védekezés szükséges.
        `;
      } else {
        diagnosis = `
          A <strong class="text-white">${name}</strong> szakaszon a vízállás <strong class="text-sky-300">${cur} cm</strong>, 
          amely <strong class="text-sky-300">+${diff} cm-rel</strong> magasabb a megszokott középvízszintnél. Kisebb árhullám vonul le a folyón.
        `;
      }
    }

    document.getElementById("ins-diagnosis-box").innerHTML = diagnosis;
  }

  function _switchTab(tabName) {
    activeTab = tabName;

    // Fül gombok stílusa
    const tabs = ["lakes", "inspector", "list"];
    tabs.forEach((t) => {
      const btn = document.getElementById(`tab-${t}-btn`);
      const content = document.getElementById(`tab-${t}-content`);

      if (t === tabName) {
        btn.classList.add("active", "text-sky-400", "border-sky-500");
        btn.classList.remove("text-slate-400", "border-transparent");
        content.classList.remove("hidden");
      } else {
        btn.classList.remove("active", "text-sky-400", "border-sky-500");
        btn.classList.add("text-slate-400", "border-transparent");
        content.classList.add("hidden");
      }
    });

    // Ha az elemzőre váltunk, rajzoljuk újra a gauge és meder pozíciót ha van kiválasztott állomás
    if (tabName === "inspector" && selectedStation) {
      setTimeout(() => {
        _calculateGaugePosition(selectedStation);
        _calculateRiverbedProfile(selectedStation, "meder");
      }, 50);
    }
  }

  function selectWaterBody(type, name, zoomMap = true) {
    if (zoomMap && typeof MapModule !== "undefined" && typeof MapModule.focusWaterBody === "function") {
      MapModule.focusWaterBody(type, name);
    }
    if (type === "lake") {
      _populateLakeInspector(name);
      _switchTab("inspector");
    } else if (type === "river") {
      _populateRiverInspector(name);
      _switchTab("inspector");
    }
  }

  function _populateLakeInspector(rawName) {
    const lower = (rawName || "").toLowerCase();
    let lakeKey = "balaton";
    let defaultCode = "442600";
    if (lower.includes("ferto") || lower.includes("fertő")) {
      lakeKey = "ferto";
      officialName = "Fertő-tó";
      defaultCode = "442613";
    } else if (lower.includes("velence")) {
      lakeKey = "velence";
      officialName = "Velencei-tó";
      defaultCode = "442558";
    } else if (lower.includes("tisza")) {
      lakeKey = "tisza_to";
      officialName = "Tisza-tó";
      defaultCode = "444536";
    } else {
      lakeKey = "balaton";
      officialName = "Balaton";
      defaultCode = "442600";
    }

    const lakeInfo = lakesData[lakeKey] || {
      name: officialName,
      current_level: 0,
      ideal_level: 100,
      diff: 0,
      target_band: "100 - 120 cm",
      temp: 20,
      capacity_pct: 10,
      change_24h: 0,
      status: "Adatfeldolgozás...",
      description: "Hivatalos vízrajzi mérőállomás.",
    };

    currentParentWaterBody = { type: "lake", name: officialName };

    // Fül címének beállítása
    document.getElementById("tab-inspector-title").textContent = `🏞️ ${officialName} Elemzés`;

    // Al-nézetek váltása
    document.getElementById("ins-station-subview").classList.add("hidden");
    document.getElementById("ins-river-subview").classList.add("hidden");
    document.getElementById("ins-lake-subview").classList.remove("hidden");

    // Fejléc adatok
    document.getElementById("lake-ins-name").textContent = officialName;
    document.getElementById("lake-ins-desc").textContent = lakeInfo.description || "";
    const codeEl = document.getElementById("lake-ins-code");
    if (codeEl) codeEl.textContent = `#${defaultCode}`;

    const statusBadge = document.getElementById("lake-ins-status-badge");
    statusBadge.textContent = lakeInfo.status || "Normál vízállás";
    if (lakeKey === "velence" || (lakeInfo.diff && lakeInfo.diff < -100)) {
      statusBadge.className = "inline-block px-2.5 py-1 text-xs font-bold rounded-full bg-red-500/20 text-red-400 border border-red-500/40";
    } else if (lakeInfo.diff && lakeInfo.diff < -30) {
      statusBadge.className = "inline-block px-2.5 py-1 text-xs font-bold rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/40";
    } else {
      statusBadge.className = "inline-block px-2.5 py-1 text-xs font-bold rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/40";
    }

    const trendSign = (lakeInfo.change_24h || 0) > 0 ? "+" : "";
    const trendText = (lakeInfo.change_24h || 0) > 0 ? "Áradó" : ((lakeInfo.change_24h || 0) < 0 ? "Apadó" : "Változatlan");
    document.getElementById("lake-ins-trend").innerHTML = `<span>Tendencia:</span> <strong class="text-slate-100">${trendText} (${trendSign}${lakeInfo.change_24h || 0} cm)</strong>`;

    // Metrikák
    document.getElementById("lake-ins-current-level").textContent = `${lakeInfo.current_level} cm`;
    document.getElementById("lake-ins-capacity").textContent = `${lakeInfo.capacity_pct || 10}% kapacitás`;
    document.getElementById("lake-ins-target").textContent = lakeInfo.target_band || "--";

    const diffVal = lakeInfo.diff || 0;
    const diffSign = diffVal > 0 ? "+" : "";
    const diffLabel = diffVal < 0 ? `${diffVal} cm vízhiány` : (diffVal > 0 ? `+${diffVal} cm többlet` : "Optimális szint");
    document.getElementById("lake-ins-diff").textContent = diffLabel;
    document.getElementById("lake-ins-diff-bar-text").textContent = diffLabel;

    document.getElementById("lake-ins-temp").textContent = lakeInfo.temp ? `${lakeInfo.temp} °C` : "Nincs mért adat";

    // Progress bar szélesség
    const maxVal = (lakeInfo.ideal_level || 100) * 1.35;
    const barPct = Math.max(5, Math.min(100, (lakeInfo.current_level / maxVal) * 100));
    const progressBar = document.getElementById("lake-ins-progress-bar");
    progressBar.style.width = `${barPct}%`;

    if (lakeInfo.current_level < (lakeInfo.ideal_level || 100) * 0.4) {
      progressBar.className = "bg-red-500 h-full rounded-full transition-all duration-700";
    } else if (lakeInfo.current_level < (lakeInfo.ideal_level || 100) * 0.8) {
      progressBar.className = "bg-gradient-to-r from-red-500 to-amber-500 h-full rounded-full transition-all duration-700";
    } else {
      progressBar.className = "bg-emerald-500 h-full rounded-full transition-all duration-700";
    }

    // Skála címkék
    document.getElementById("lake-ins-scale-target").textContent = `Cél (${lakeInfo.ideal_level || 100} cm)`;
    document.getElementById("lake-ins-scale-max").textContent = `Max (${Math.round(maxVal)} cm)`;

    // Szöveges hidrológiai diagnózis
    let diagHtml = "";
    if (lakeKey === "balaton") {
      diagHtml = `A <strong>Balaton</strong> átlagos vízállása jelenleg <strong>${lakeInfo.current_level} cm</strong>, ami jelentősen elmarad a 110 cm-es nyári szabályozási célértéktől (${Math.abs(diffVal)} cm vízhiány). A Sió-zsilip zárva tart, a tó mederteltsége alacsony, a vízhőmérséklet ${lakeInfo.temp} °C körül alakul.`;
    } else if (lakeKey === "velence") {
      diagHtml = `A <strong>Velencei-tó</strong> agárdi mércéje <strong>${lakeInfo.current_level} cm</strong>-t mutat, ami <strong>kritikusan alacsony</strong> szintet jelent az optimális 130–170 cm-es sávhoz képest (${Math.abs(diffVal)} cm hiány). Az északi nádasok és a dinnyési medence fokozott aszályos nyomás alatt áll.`;
    } else if (lakeKey === "ferto") {
      diagHtml = `A <strong>Fertő-tó</strong> fertőrákosi állomásán a vízállás <strong>${lakeInfo.current_level} cm</strong>. A sekély sztyeppi tó vízszintje erősen időjárásfüggő, jelenleg apadt állapotban van az elvárt 80–110 cm-es tartományhoz képest (${Math.abs(diffVal)} cm eltérés). Vízhőmérséklete: ${lakeInfo.temp} °C.`;
    } else {
      diagHtml = `A <strong>Tisza-tó</strong> a Kiskörei Vízlépcső felvizeként üzemel, jelenlegi szintje <strong>${lakeInfo.current_level} cm</strong> (nyári szabályozott cél: 735 cm). Vízszintje a vízügyi kezelő általi tározási szabályozás szerint stabil. Vízhőmérséklet: ${lakeInfo.temp} °C.`;
    }
    document.getElementById("lake-ins-diagnosis").innerHTML = diagHtml;

    // Tavi mérőállomások listázása
    const lakeStations = allStations.filter((s) => 
      s.type === "lake" && (
        s.river === officialName || 
        s.basin === officialName || 
        s.river.includes(officialName) || 
        s.name.toLowerCase().includes(officialName.toLowerCase()) ||
        (lakeKey === "ferto" && s.river.includes("Fertő")) ||
        (lakeKey === "velence" && s.river.includes("Velence")) ||
        (lakeKey === "tisza_to" && s.river.includes("Tisza-tó")) ||
        (lakeKey === "balaton" && s.river.includes("Balaton"))
      )
    );

    const stationsContainer = document.getElementById("lake-ins-stations-container");
    stationsContainer.innerHTML = "";

    if (lakeStations.length === 0) {
      stationsContainer.innerHTML = `<div class="text-xs text-slate-500 italic p-2">Nincs külön mért parti állomás rögzítve.</div>`;
    } else {
      lakeStations.forEach((st) => {
        const card = document.createElement("div");
        const diffSignSt = st.diff_from_normal > 0 ? "+" : "";
        const diffClassSt = st.diff_from_normal < -40 ? "text-amber-400" : (st.diff_from_normal > 40 ? "text-sky-300" : "text-emerald-400");
        const dotColor = MapModule.getStatusColor ? MapModule.getStatusColor(st.status) : "#38bdf8";

        card.className = "flex items-center justify-between p-2.5 rounded-xl bg-slate-950/60 hover:bg-slate-900 border border-slate-800/80 hover:border-sky-500/40 cursor-pointer transition";
        card.innerHTML = `
          <div class="flex items-center gap-2.5">
            <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background-color: ${dotColor}"></span>
            <div>
              <div class="text-xs font-bold text-slate-100">${st.name}</div>
              <div class="text-[10px] text-slate-400">${st.description || st.river}</div>
            </div>
          </div>
          <div class="text-right">
            <div class="text-xs font-black text-cyan-300">${st.current_level} cm</div>
            <div class="text-[10px] ${diffClassSt}">${diffSignSt}${st.diff_from_normal} cm</div>
          </div>
        `;
        card.addEventListener("click", () => {
          MapModule.focusLocation(st.lat, st.lng, 10.5);
          selectStation(st.code);
        });
        stationsContainer.appendChild(card);
      });
    }

    // Görgessünk a panel tetejére
    document.querySelector(".custom-scrollbar")?.scrollTo({ top: 0, behavior: "smooth" });
    lucide.createIcons();
  }

  function _populateRiverInspector(rawName) {
    let canon = rawName;
    if (rawName.includes("Duna")) canon = "Duna";
    else if (rawName.includes("Tisza")) canon = "Tisza";
    else if (rawName.includes("Dráva") || rawName.includes("Drava")) canon = "Dráva";
    else if (rawName.includes("Mura")) canon = "Mura";
    else if (rawName.includes("Rába") || rawName.includes("Raab")) canon = "Rába";
    else if (rawName.includes("Körös") || rawName.includes("Berettyó")) canon = "Körösök";
    else if (rawName.includes("Sajó")) canon = "Sajó";
    else if (rawName.includes("Hernád")) canon = "Hernád";
    else if (rawName.includes("Bodrog")) canon = "Bodrog";
    else if (rawName.includes("Ipoly")) canon = "Ipoly";
    else if (rawName.includes("Maros")) canon = "Maros";
    else if (rawName.includes("Zagyva")) canon = "Zagyva";
    else if (rawName.includes("Zala")) canon = "Zala";
    else if (rawName.includes("Sió")) canon = "Sió";
    else if (rawName.includes("Lajta")) canon = "Lajta";

    currentParentWaterBody = { type: "river", name: canon };

    // Folyóhoz tartozó állomások kigyűjtése
    let riverStations = allStations.filter((s) => {
      if (s.type === "lake") return false;
      if (canon === "Körösök") {
        return s.river && (s.river.includes("Körös") || s.river.includes("Berettyó"));
      }
      return s.river === canon || (s.river && s.river.includes(canon)) || (canon === "Duna" && s.river.includes("Duna"));
    });

    if (riverStations.length === 0) {
      riverStations = allStations.filter((s) => s.basin === canon || (s.basin && s.basin.includes(canon)));
    }
    if (riverStations.length === 0) {
      riverStations = allStations.filter((s) => s.river && s.river.toLowerCase().includes(canon.toLowerCase()));
    }

    // Folyásirány szerinti rendezés (Észak -> Dél vagy Nyugat -> Kelet)
    if (canon === "Duna" || canon === "Tisza" || canon === "Ipoly") {
      riverStations.sort((a, b) => b.lat - a.lat);
    } else if (canon === "Dráva" || canon === "Rába") {
      riverStations.sort((a, b) => a.lng - b.lng);
    } else if (canon === "Körösök") {
      riverStations.sort((a, b) => b.lng - a.lng);
    }

    // Fül címének beállítása
    document.getElementById("tab-inspector-title").textContent = `🌊 ${canon} Elemzés`;

    // Al-nézetek váltása
    document.getElementById("ins-station-subview").classList.add("hidden");
    document.getElementById("ins-lake-subview").classList.add("hidden");
    document.getElementById("ins-river-subview").classList.remove("hidden");

    // Statisztikák számítása
    const count = riverStations.length;
    const avgCap = count > 0 ? Math.round(riverStations.reduce((sum, s) => sum + (s.capacity_pct || 0), 0) / count * 10) / 10 : 0;
    const avgDiff = count > 0 ? Math.round(riverStations.reduce((sum, s) => sum + (s.diff_from_normal || 0), 0) / count) : 0;

    let droughtCount = riverStations.filter((s) => s.status === "critical_low" || s.status === "low").length;
    let floodCount = riverStations.filter((s) => s.status.startsWith("flood")).length;
    let risingCount = riverStations.filter((s) => s.trend === "rising").length;
    let fallingCount = riverStations.filter((s) => s.trend === "falling").length;

    let overallStatus = "Alacsony vízállás";
    let statusBadgeClass = "bg-amber-500/20 text-amber-400 border-amber-500/30";
    if (floodCount > 0) {
      overallStatus = "Árvízi készültség";
      statusBadgeClass = "bg-red-500/20 text-red-400 border-red-500/40";
    } else if (droughtCount >= count * 0.6) {
      overallStatus = "Aszályos / Kisvíz";
      statusBadgeClass = "bg-red-500/15 text-red-400 border-red-500/30";
    } else if (droughtCount === 0) {
      overallStatus = "Normál vízszint";
      statusBadgeClass = "bg-emerald-500/20 text-emerald-400 border-emerald-500/40";
    }

    let dominantTrend = "Változatlan";
    if (risingCount > fallingCount) dominantTrend = "Áradó tendenciájú (↗)";
    else if (fallingCount > risingCount) dominantTrend = "Apadó tendenciájú (↘)";

    // Fejléc adatok
    document.getElementById("river-ins-name").textContent = `${canon} folyó`;
    const isMajor = canon === "Duna" || canon === "Tisza" || canon === "Dráva";
    document.getElementById("river-ins-tier-badge").textContent = isMajor ? "Magyarországi főfolyam" : "Kiemelt mellékfolyó";
    document.getElementById("river-ins-desc").textContent = `A(z) ${canon} folyó ${count} aktív vízrajzi állomásának monitoring adatai.`;

    const statusBadge = document.getElementById("river-ins-status-badge");
    statusBadge.textContent = overallStatus;
    statusBadge.className = `inline-block px-2.5 py-1 text-xs font-bold rounded-full border ${statusBadgeClass}`;

    document.getElementById("river-ins-trend").innerHTML = `<span>Tendencia:</span> <strong class="text-slate-100">${dominantTrend}</strong>`;

    // Metrikák
    document.getElementById("river-ins-count").textContent = `${count} állomás`;
    document.getElementById("river-ins-avg-capacity").textContent = `${avgCap}%`;
    document.getElementById("river-ins-capacity-eval").textContent = avgCap < 20 ? "Alacsony mederteltség" : (avgCap < 60 ? "Közepes mederteltség" : "Magas telítettség");

    const avgDiffSign = avgDiff > 0 ? "+" : "";
    document.getElementById("river-ins-avg-diff").textContent = `${avgDiffSign}${avgDiff} cm`;

    // Szélsőértékek
    if (count > 0) {
      const sortedByDiff = [...riverStations].sort((a, b) => a.diff_from_normal - b.diff_from_normal);
      const minSt = sortedByDiff[0];
      const maxSt = sortedByDiff[sortedByDiff.length - 1];
      document.getElementById("river-ins-min-station").textContent = `${minSt.name} (${minSt.diff_from_normal} cm)`;
      document.getElementById("river-ins-max-station").textContent = `${maxSt.name} (${maxSt.diff_from_normal > 0 ? '+' : ''}${maxSt.diff_from_normal} cm)`;
    } else {
      document.getElementById("river-ins-min-station").textContent = "Nincs adat";
      document.getElementById("river-ins-max-station").textContent = "Nincs adat";
    }

    // Diagnózis szöveg
    let riverDiag = "";
    if (count === 0) {
      riverDiag = `A <strong>${canon}</strong> szakaszon jelenleg nincs közvetlen automatikus OVF mérőállomás bekötve a rendszerbe.`;
    } else {
      riverDiag = `A <strong>${canon}</strong> folyó magyarországi szakaszán ${count} kiemelt mérőállomás adatait kísérjük figyelemmel. ` +
        `A folyó jelenlegi állapota <strong>${overallStatus.toLowerCase()}</strong>, a mederteltség átlagosan <strong>${avgCap}%</strong>-os. ` +
        `Az elvárt normál középvízszinthez képest átlagosan <strong>${avgDiffSign}${avgDiff} cm</strong> az eltérés. ` +
        (fallingCount > risingCount ? `A vízjárás több szakaszon apadó tendenciát mutat, jelentős árhullám nem tapasztalható.` : 
         (risingCount > fallingCount ? `Több szakaszon vízszintemelkedés és áradó tendencia regisztrálható.` : `A folyó vízszintje kiegyenlített, stabil.`));
    }
    document.getElementById("river-ins-diagnosis").innerHTML = riverDiag;

    // Referencia állomás kiválasztása
    let refCode = null;
    if (canon === "Duna") refCode = "442027"; // Budapest
    else if (canon === "Tisza") refCode = "444501"; // Szolnok
    else if (canon === "Dráva") refCode = "446199"; // Barcs
    else if (canon === "Rába") refCode = "442134"; // Győr
    else if (canon === "Körösök") refCode = "444371"; // Gyoma
    else if (canon === "Sajó") refCode = "444293"; // Felsőzsolca
    else if (canon === "Hernád") refCode = "444322"; // Hidasnémeti
    else if (canon === "Bodrog") refCode = "444283"; // Sárospatak
    else if (canon === "Ipoly") refCode = "442172"; // Balassagyarmat
    else if (canon === "Maros") refCode = "444396"; // Makó
    else if (canon === "Zagyva") refCode = "444543"; // Hatvan
    else if (canon === "Sió") refCode = "442181"; // Simontornya
    else if (canon === "Zala") refCode = "442541"; // Zalaegerszeg
    else if (canon === "Lajta") refCode = "442602"; // Mosonmagyaróvár
    else if (canon === "Mura") refCode = "446501"; // Letenye

    const refStation = riverStations.find((s) => s.code === refCode) || riverStations[0];

    if (refStation) {
      document.getElementById("river-ins-ref-name").textContent = refStation.name;
      document.getElementById("river-ref-lkv").textContent = `${refStation.lkv} cm`;
      document.getElementById("river-ref-norm").textContent = `${refStation.normal_level} cm`;
      document.getElementById("river-ref-f1").textContent = `${refStation.flood_1} cm`;
      document.getElementById("river-ref-f3").textContent = `${refStation.flood_3} cm`;

      // Gauge mutató kiszámítása
      const cur = refStation.current_level;
      const norm = refStation.normal_level;
      const lkv = refStation.lkv;
      const f3 = refStation.flood_3;
      let pct = 50;
      if (cur <= lkv) pct = 5;
      else if (cur <= norm) pct = 5 + ((cur - lkv) / Math.max(1, norm - lkv)) * 45;
      else if (cur <= f3) pct = 50 + ((cur - norm) / Math.max(1, f3 - norm)) * 42;
      else pct = 95;
      pct = Math.max(4, Math.min(96, pct));

      document.getElementById("river-ref-gauge-arrow").style.left = `${pct}%`;
      document.getElementById("river-ref-gauge-tag").textContent = `Most: ${cur} cm`;

      // Folyómeder Keresztmetszeti Profil Kiszámítása
      _calculateRiverbedProfile(refStation, "river-meder");
      const riverRefNameEl = document.getElementById("river-meder-ref-name");
      if (riverRefNameEl) riverRefNameEl.textContent = refStation.name;

      document.getElementById("river-ins-ref-btn").onclick = () => {
        selectStation(refStation.code);
      };
    }

    // Folyásirány szerinti állomások kártyáinak generálása
    document.getElementById("river-ins-list-count").textContent = count;
    const container = document.getElementById("river-ins-stations-container");
    container.innerHTML = "";

    riverStations.forEach((st) => {
      const card = document.createElement("div");
      const diffSignSt = st.diff_from_normal > 0 ? "+" : "";
      const diffClassSt = st.diff_from_normal < -40 ? "text-amber-400" : (st.diff_from_normal > 40 ? "text-sky-300" : "text-emerald-400");
      const dotColor = MapModule.getStatusColor ? MapModule.getStatusColor(st.status) : "#38bdf8";

      card.className = "flex items-center justify-between p-2.5 rounded-xl bg-slate-950/60 hover:bg-slate-900 border border-slate-800/80 hover:border-sky-500/40 cursor-pointer transition";
      card.innerHTML = `
        <div class="flex items-center gap-2.5">
          <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background-color: ${dotColor}"></span>
          <div>
            <div class="text-xs font-bold text-slate-100 flex items-center gap-1.5">
              <span>${st.name}</span>
              <span class="text-[10px] text-slate-500 font-normal">(${st.river})</span>
            </div>
            <div class="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
              <span>${st.status_label}</span>
              <span>•</span>
              <span class="text-slate-300 font-mono">${st.trend_symbol} ${st.change_24h > 0 ? '+' : ''}${st.change_24h} cm/24h</span>
            </div>
          </div>
        </div>
        <div class="text-right">
          <div class="text-xs font-black text-cyan-300">${st.current_level} cm</div>
          <div class="text-[10px] ${diffClassSt}">${diffSignSt}${st.diff_from_normal} cm</div>
        </div>
      `;
      card.addEventListener("click", () => {
        MapModule.focusLocation(st.lat, st.lng, 10.5);
        selectStation(st.code);
      });
      container.appendChild(card);
    });

    // Görgessünk a panel tetejére
    document.querySelector(".custom-scrollbar")?.scrollTo({ top: 0, behavior: "smooth" });
    lucide.createIcons();
  }

  function filterByKeyword(keyword) {
    const searchInput = document.getElementById("search-input");
    const clearBtn = document.getElementById("search-clear-btn");
    if (searchInput) {
      searchInput.value = keyword;
      if (clearBtn) clearBtn.classList.remove("hidden");
      _applyFilters();
      _switchTab("list");
    }
  }

  return {
    init,
    selectStation,
    selectWaterBody,
    filterByKeyword,
  };
})();

// Globálisan elérhetővé tesszük a window objektumon
if (typeof window !== "undefined") {
  window.App = App;
}

// Indítás a DOM betöltődésekor
document.addEventListener("DOMContentLoaded", () => {
  App.init();
});
