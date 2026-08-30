# 🌊 Magyarország Vízállás Monitoring Rendszer

Modern, letisztult, interaktív Python-alapú webalkalmazás Magyarország folyóinak és tavainak vízállás-monitoringjához, az Országos Vízjelző Szolgálat (hydroinfo.hu / OVF) legfrissebb valós idejű adataival.

---

## ✨ Főbb Funkciók

- 🗺️ **Letisztult Magyarország Térkép (Leaflet)**:
  - Folyók és tavak stilizált kiemelése.
  - Színkódolt mérőállomás markerek állapottól függően (aszályos/kritikusan alacsony vörös, alacsony borostyán, normál zöld, emelkedett kék, árvíz lila).
  - Interaktív pont-kijelölés, sima ráközelítés és buborékos adatösszefoglaló.
- 🏞️ **Kiemelt Tavak Állapota**:
  - **Balaton** (Siófoki mérce és 4 mérőállomás átlaga, szabályozási szint: 100–120 cm).
  - **Velencei-tó** (Agárd, optimális szint: 130–170 cm).
  - **Fertő-tó** (Fertőrákos, optimális: 80–110 cm).
  - **Tisza-tó** (Kiskörei vízlépcső által szabályozott nyári célvízszint: 735 cm).
  - Vízhiány / többlet mértéke, vízhőmérséklet és telítettségi szint.
- 📊 **„Mennyi kéne hogy legyen vs. Jelenleg mennyi” (Folyók elemzése)**:
  - Vizuális szintmérő sáv: LKV (történeti minimum) ➔ Jelenlegi vízállás ➔ Normál szint ("mennyi kéne") ➔ I., II., III. fokú árvízvédelmi készültség ➔ LNV (történeti csúcs).
  - Automatikus hidrológiai diagnózis és magyar nyelvű szöveges értékelés.
  - 24 órás vízszintváltozás (áradó / apadó / változatlan tendencia) és mérhető vízhozam (m³/s).
- 🔍 **Gyorsszűrők és Kereső**:
  - Szűrés: Összes, Csak tavak, Folyók, Aszályos/alacsony szakaszok.
  - Azonnali szöveges keresés állomásra, folyóra vagy vízgyűjtőre (pl. *Budapest, Tisza, Duna, Tokaj, Siófok*).
- 🔄 **Élő Adatfrissítés**:
  - Egy kattintásos újraszinkronizálás a hydroinfo.hu hivatalos táblázataival.

---

## 🚀 Indítás

A program futtatásához mindössze Python szükséges (a Flask már elérhető a környezetben):

```bash
# Lépj be a projekt mappájába:
cd "/Users/szigethymarcell/Documents/web gyakorlás/víz"

# Indítsd el a szervert:
python3 app.py
```

Ezután nyisd meg a böngésződben:
👉 **http://127.0.0.1:5000**

---

## 📁 Fájlstruktúra

```
├── app.py                     # Flask webkiszolgáló és REST API végpontok
├── hydro_service.py           # Valós idejű hydroinfo web-scraper és állapotkalkulátor
├── stations_data.json         # Gazdagított állomásadatbázis (koordináták, küszöbértékek)
├── templates/
│   └── index.html             # Letisztult Tailwind + Leaflet felhasználói felület
├── static/
│   ├── css/
│   │   └── style.css          # Egyedi animációk, markerek és görgetősáv
│   └── js/
│       ├── map.js             # Térképkezelés, rétegek, markerek
│       └── app.js             # UI állapotkezelés, szintmérő mutató és kereső
└── README.md                  # Dokumentáció
```
