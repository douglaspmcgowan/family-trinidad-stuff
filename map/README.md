# Trinidad, Zoom by Zoom

A 3D relief map of Trinidad that runs from one file: open `index.html` in a browser. No server or network is needed.

- **Island:** 14 regional areas, sights, towns, peaks, highways, rivers, and five "how it works together" views.
- **Port of Spain:** neighbourhoods, streets, buildings and landmarks on a finer terrain.
- **Also:** time of day, guided tour, search, and links to a place (`index.html#hood-woodbrook`).

## Changing it

| To change | Edit |
|---|---|
| Words, colours, sights, tour | `src/content.js` |
| Port of Spain landmarks | `src/landmarks.json` |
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

## Sources

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL). Elevation: [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/). Some descriptions adapted from Wikipedia (CC BY-SA). [three.js](https://threejs.org) (MIT); Fraunces and Figtree fonts (OFL); licences in `vendor/`.
