# 🔄 SESSION HANDLE (ÁLLAPOTMENTŐ) — Web Gyakorlás & Vízállás Monitor
*Utolsó állapotmentés időpontja: 2026. augusztus 29. 15:45*

Ez a dokumentum a munkamenet teljes állapotmentő (handle) fájlja. Amikor egy új beszélgetést indítasz egy friss kontextusablakkal, elegendő erre a fájlra hivatkoznod (vagy a tartalmát bemásolnod), és a modell azonnal innen folytatja a munkát anélkül, hogy bármit újra el kellene magyaráznod.

---

## 📁 1. Projektek és Könyvtárstruktúra

A munkaterület (`/Users/szigethymarcell/Documents/web gyakorlás`) két önálló, kiemelkedő webes projektet tartalmaz:

### A) Magyarország Vízállás Monitoring Rendszer (`/víz`)
- **Cél**: Magyarország összes főbb folyójának és kiemelt tavának valós idejű hidrológiai monitoringja, letisztult interaktív térképpel, elvárt és aktuális szintek összehasonlításával.
- **Technológia**: Python (Flask 3.1.3), Leaflet.js, Tailwind CSS (CDN), Lucide Icons, Vanilla JS.
- **Állapot**: **Teljesen kész, működik, a szerver a háttérben fut a http://127.0.0.1:5000 címen.**
- **Fájlstruktúra**:
  - `app.py`: Flask szerver és REST API végpontok (`/`, `/api/stations`, `/api/lakes`, `/api/overview`, `/api/refresh`).
  - `hydro_service.py`: Élő web-scraper és állapotkalkulátor az Országos Vízjelző Szolgálat (hydroinfo.hu / OVF) szervereiről (`tables/tohid.html`, `tables/dunhid_a.html`, `tables/tishid_a.html`). 15 perces gyorsítótárral és azonnali manuális frissítéssel.
  - `stations_data.json`: 77 kiemelt magyarországi mérőállomás pontos földrajzi koordinátákkal, folyónevekkel, normál középvízszintekkel ("mennyi kéne"), árvízvédelmi fokozatokkal (I., II., III. fok), LKV és LNV értékekkel.
  - `static/hungary_mask.json`: 795 pontos RDP-algoritmussal egyszerűsített hivatalos országhatár poligon és fordított maszk.
  - `templates/index.html`: Letisztult, modern kétpaneles reszponzív felület (balra térkép, jobbra füles vizsgálati panel).
  - `static/css/style.css`: Egyedi animációk, pulzáló pontok, szinte észrevehetetlen természetes határmaszk és görgetősáv.
  - `static/js/map.js`: Leaflet térképvezérlő finomított fókuszmaszkkal és zoom-korlátozással.
  - `static/js/app.js`: Kliensoldali logika, dinamikus szintmérő mutató animáció és keresés/szűrés.
  - `README.md`: Részletes indítási és használati útmutató.

### B) Turizmus Monitor (`/` gyökérkönyvtár)
- **Cél**: 195+ ország globális turisztikai adatvizualizációja 737 autentikus, ellenőrzött városfotóval.
- **Fájlok**: `index.html`, `js/data.js`, `js/city_images.js`, `js/app.js`.

---

## 🌊 2. Vízállás Monitor Rendszer: Legújabb Döntések és Kialakítás

### Felhasználói kérések és megvalósításuk:
1. **Folyók és tavak legpontosabb, autentikus formája (`static/water_features.json`)**:
   - Korábbi stilizált, egyenes szakaszok és dobozszerű poligonok helyett **hivatalos OpenStreetMap hidrológiai vektoradatok** kerültek beépítésre RDP simítással.
   - **Tavak valós partvonala**:
     - Balaton (1140 koordinátapont — Tihanyi-félsziget, Keszthelyi-öböl, Siófok pontos rajzolata).
     - Velencei-tó (346 pont).
     - Fertő-tó (1128 pont).
     - Tisza-tó (325 pont medencékkel).
   - **Folyók természetes kanyarulatai és meanderei**:
     - Duna (teljes magyarországi folyam, Mosoni-Duna, Szentendrei-Duna).
     - Tisza (1000+ pontos kanyargó meder Tiszabecstől Szegedig).
     - Dráva, Mura, Rába, Maros, Körösök (Hármas-, Kettős-, Sebes-, Fehér-, Fekete-Körös, Berettyó), Sajó, Hernád, Bodrog, Ipoly, Zagyva, Zala, Sió, Szamos, Kraszna, Kapos, Lajta.
   - **Kattintásos Folyó- és Tó-vizsgálat (Oldalsó adatpanel)**:
     - Ha a felhasználó rákattint egy folyóra (Duna, Tisza, Rába, Dráva, Körösök, stb.) vagy tóra (Balaton, Velencei-tó, Fertő-tó, Tisza-tó):
       - A térkép kiemeli a vonalat/poligont fényes ciánkék színnel (`#38bdf8`).
       - Az oldalsáv automatikusan átvált az Elemzés fülre (`🌊 [Folyónév] Elemzés` vagy `🏞️ [Tónév] Elemzés`).
       - **Folyó esetén**: Folyó fejléc, összesítő statisztikák (állomásszám, átl. mederteltség, átl. eltérés a normáltól), szöveges hidrológiai diagnózis, a folyó fő referencia mércéjének szintmérő mutatója (`[LKV] -> [Most] -> [Normál] -> [Árvíz I-III]`), valamint az állomások folyásirány szerinti interaktív sora.
       - **Tó esetén**: Tónév, hivatalos mérce és mért szint, célvízszint sáv, vízhőmérséklet, vízhiány sáv, tavi diagnózis és a tóhoz tartozó mérőállomások.
       - Bármelyik állomásra rákattintva közvetlen állomásvizsgálóra vált, vissza gombbal a folyóhoz/tóhoz.
2. **Vízjelmentes, prémium csemperétegek & rétegváltó**:
   - A CartoDB korábbi "API KEY REQUIRED" vízjele megszűnt.
   - Helyette **Esri World Topo Map** (domborzati topográfia) az alapértelmezett, lágy hegy- és völgyrajzzal, ami organikus hátteret ad a vízfolyásoknak.
   - A térkép jobb alsó sarkában 3 állású gyorsváltó került elhelyezésre:
     - **Topográfia** (Esri Topo)
     - **OSM** (OpenStreetMap részletes utca/vízrajz)
     - **Letisztult** (Esri Light Canvas)
3. **Környező területek finom fókuszálása (NEM drasztikus)**:
   - A környező külföldi területek **lágy, 22%-os diszkrét sötétítést** kaptak (`fillColor: "#0f172a", fillOpacity: 0.22`), így Magyarország határai és vízrendszere tisztán és világosan érvényesül, de a szomszédos hegyek és a Dunát/Tiszát tápláló határontúli folyók is természetesen láthatóak maradnak.
   - Az országhatár egy vékony, elegáns kék vonallal (`#38bdf8`, vastagság: 1.4px, áttetszőség: 45%) van megjelölve.
4. **Természetes Zoom és Pásztázási Korlátozás**:
   - `minZoom: 6.3` (mobilon `5.9`): Nem engedi a térképet Európa vagy a Föld szintjéig kizoomolni; a legkisebb zoomnál is Magyarország és a közvetlen környezete tölti ki a képernyőt szellős margóval.
   - `PAN_BOUNDS`: `[44.2, 14.0]` és `[50.2, 25.0]` között rugalmas (`maxBoundsViscosity: 0.35`), így nem merev betonfalba ütközik a felhasználó, hanem természetes és kényelmes a navigáció.
5. **Kiemelt Tavak Állapota**:
   - **Balaton**: 43 cm (szabályozási cél: 100–120 cm, vízhiány: -67 cm, 22.0 °C).
   - **Velencei-tó**: 16 cm (optimális: 130–170 cm, kritikus hiány: -134 cm, 20.3 °C).
   - **Fertő-tó**: 4 cm (optimális: 80–110 cm, hiány: -76 cm).
   - **Tisza-tó**: 610 cm (Kiskörei vízlépcső által szabályozott nyári célérték: 735 cm).
6. **Folyók „Mennyi kéne hogy legyen és jelenleg mennyi” összehasonlító mutatója**:
   - Vizuális szintmérő sáv: `[LKV]` ➔ `[Most]` (animált nyíllal és értékkel) ➔ `[Normál]` ("mennyi kéne") ➔ `[I., II., III. fokú árvíz]` ➔ `[LNV]`.
   - Automatikus hidrológiai diagnózis magyar nyelven (pl. aszályos, normál vagy árhullámos szakasz).
   - 24 órás vízszintváltozás (áradó ↗, apadó ↘, változatlan →) és reggeli vízhozam ($m^3/s$).
7. **Globális névtér és Safari Script Scope Gotcha (`window.App` / `_getApp`)**:
   - Modern böngészőkben (kiemelten Safari/WebKit) a top-level `const App = (function(){...})()` nem íródik be a `window.App` alá.
   - A `map.js`-ből indított kattintások (`poly.on('click')`, `line.on('click')`, `marker.on('click')`) a `_getApp()` segédfüggvényen és a közvetlen `window.App = App;` exporton keresztül érik el megbízhatóan az `App` metódusait.
   - A script tagek `?v=2.2` cache-busting verziózást kaptak az azonnali érvényesülés érdekében.
8. **Kereső és Zoomolás Térbeli Elkülönítése**:
   - A korábbi elrendezésben a Leaflet beépített jobb felső (`topright`) zoom gombjai és a jobb felső lebegő keresősáv átfedték egymást (a keresőmező rálógott a `+` gombra, a `-` pedig alatta kandikált ki).
   - Eltávolítottuk a Leaflet ütköző beépített vezérlőjét, így a keresőmező önállóan, zavartalanul terül el a jobb felső sarokban.
   - A zoom gombokat (`+` / `-`) áthelyeztük a térkép jobb alsó sarkába (`bottom-16 right-4`), közvetlenül a rétegváltó és a teljes nézet gomb fölé, elegáns sötét vertikális kapszulaként Lucide ikonokkal.

---

## 🛠️ 3. Futtatás és Parancsok

A Flask alkalmazás elindítása:
```bash
cd "/Users/szigethymarcell/Documents/web gyakorlás/víz"
python3 app.py
```
Elérési cím: **http://127.0.0.1:5000**

Tesztelés:
```bash
python3 -c "from app import app; client = app.test_client(); print(client.get('/api/lakes').status_code)"
```
Szintaktikai ellenőrzés:
```bash
node -c static/js/map.js && node -c static/js/app.js
```

---

## 📌 4. Új Munkamenet Indításakor Teendők
Ha egy új csevegést kezdesz, a modell:
1. Azonnal elolvassa ezt a `SESSION_HANDLE.md` (és `SESSION_CONTEXT.md`) fájlt.
2. Teljes ismerettel bír a két létező projektről (Vízállás Monitor és Turizmus Monitor).
3. A felhasználó kérését közvetlenül innen folytatja (legyen szó új funkcióról, térképmódosításról, új diagramról vagy dizájnváltoztatásról).
