# Trinidad, Zoom by Zoom

A 3D relief map of Trinidad that runs from one file: open `index.html` in a browser. No server or network is needed.

- **Island:** 14 regional areas, sights, towns, peaks, highways, rivers, and five "how it works together" views.
- **Three towns:** Port of Spain, San Fernando and Point Fortin, with neighbourhoods, streets, buildings, landmarks and named places.
- **Ways of looking:** satellite ground (the default), painted, relief or quiet-paper styles, category dots, "busy by the hour", island layers (ferries, pipelines, power, industry, hospitals and terminals).
- **Point Fortin:** less certain Overture listings (confidence 0.3 to 0.6) are included and marked unconfirmed.
- **Land:** a land-cover style and a "What the ground is" breakdown for regions, towns and neighbourhoods, from ESA WorldCover 2021 (CC BY 4.0; `python3 tools/fetch_land.py <cache folder>`).
- **Figures:** each town compares its neighbourhoods in a table, and the map can be coloured and numbered by places, density, food, building height, streets or area.
- **Tools:** route between two points, 5/10/15-minute walking reach, saved views, hover cards (hold a finger on a phone).
- **Also:** time of day, guided tour, search, and links to a place (`index.html#hood-woodbrook`).

## Changing it

| To change | Edit |
|---|---|
| Words, colours, sights, tour | `src/content.js` |
| Town introductions, southern neighbourhoods | `src/towns.js` |
| Landmarks | `src/landmarks.json` |
| Researched notes on places, transport and events | `data/research/*.json` (then rebuild the data) |
| Dots, hover cards, styles, route and walking tools | `src/explore.js` |
| Terrain, water, buildings | `src/world.js` |
| Models, trees, traffic, sky | `src/scene.js` |
| Camera, touch, panels | `src/app.js`, `src/style.css`, `src/page.html` |

Then run `python3 tools/build.py`.

`data/map.json` is committed. To regenerate it from fresh downloads (needs `numpy`, `Pillow`, `shapely`):

```sh
tools/fetch_osm.sh /tmp/raw && python3 tools/fetch_dem.py /tmp/raw
python3 tools/build_data.py /tmp/raw
```

## What is approximate

- Heights are exaggerated, and most building heights are estimated.
- Where few buildings are mapped, small illustrative houses line the streets.
- Neighbourhood edges are drawn from place points; they are not official.
- Landmark models and panel pictures are drawings, not surveys or photos.
- Traffic, boats, birds and connection arcs are illustrative.
- "Busy by the hour" is a typical pattern for each kind of place, not measured crowds.
- Walking and driving times are estimates from mapped streets: no traffic, hills or one-way rules.
- Place counts reflect what OpenStreetMap and Overture Maps list; Point Fortin is thinner than the others. Overture listings are unverified and may be closed or misplaced.
- Research notes were gathered by AI helpers from public web pages. Place notes and "what people do" lists were then checked by AI against their source page; town introductions, neighbourhood blurbs and transport notes were only partly checked. No Google Maps data is used.

## Sources

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL); more places from the [Overture Maps Foundation](https://overturemaps.org) (CDLA Permissive 2.0, Apache 2.0, CC0). Elevation: [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/). Some descriptions adapted from Wikipedia (CC BY-SA); each researched note records its source page. [three.js](https://threejs.org) (MIT); Fraunces and Figtree fonts (OFL); licences in `vendor/`.

Satellite imagery: Sentinel-2 cloudless 2016 by EOX (https://s2maps.eu), CC BY 4.0, contains modified Copernicus Sentinel data 2016. `python3 tools/fetch_sat.py` refetches it.
