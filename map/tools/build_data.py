"""Turn raw OSM + elevation downloads into the compact data/map.json the page embeds.

Usage: python3 build_data.py <raw-dir>
World units are kilometres east (x) and south (y) of ORIGIN.
"""
import base64, json, math, os, sys
import numpy as np
from PIL import Image
from shapely.geometry import LineString, MultiPoint, Point, Polygon, box
from shapely.ops import linemerge, polygonize, unary_union, voronoi_diagram

RAW = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
LAT0, LON0 = 10.45, -61.30
KX, KY = 111.32 * math.cos(math.radians(LAT0)), 110.57
ISLAND_BBOX = (-61.95, 10.02, -60.89, 10.87)   # w, s, e, n
POS_BBOX = (-61.575, 10.628, -61.470, 10.718)

def xy(lon, lat):
    return ((lon - LON0) * KX, (LAT0 - lat) * KY)

def load(name):
    with open(f"{RAW}/{name}.json") as fh:
        return json.load(fh)["elements"]

def line(geom):
    return [xy(p["lon"], p["lat"]) for p in geom]

def centre(el):
    if "center" in el:
        return xy(el["center"]["lon"], el["center"]["lat"])
    if "geometry" in el:
        pts = line(el["geometry"])
        return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
    return xy(el["lon"], el["lat"])

def flat(coords, scale):
    """Delta-encoded integer list: small numbers, small file."""
    out, px, py = [], 0, 0
    for x, y in coords:
        ix, iy = round(x * scale), round(y * scale)
        out += [ix - px, iy - py]
        px, py = ix, iy
    return out

def polys(geom):
    if geom.is_empty:
        return []
    if geom.geom_type == "Polygon":
        return [geom]
    return [g for part in getattr(geom, "geoms", []) for g in polys(part)]

def lines(geom):
    if geom.is_empty:
        return []
    if geom.geom_type == "LineString":
        return [geom]
    return [g for part in getattr(geom, "geoms", []) for g in lines(part)]

def clean(poly):
    return poly if poly.is_valid else poly.buffer(0)

# ---------------------------------------------------------------- coastline
segments = [LineString(line(w["geometry"])) for w in load("coast") if len(w.get("geometry", [])) > 1]
merged = linemerge(segments)
rings = []
for ln in lines(merged):
    if ln.is_ring and len(ln.coords) > 3:
        rings.append(clean(Polygon(ln.coords)))
rings.sort(key=lambda p: -p.area)
main = next(p for p in rings if p.contains(Point(xy(-61.25, 10.45))))
assert 4000 < main.area < 5600, f"Trinidad area looks wrong: {main.area:.0f} km2"
west, east = xy(ISLAND_BBOX[0], 10)[0], xy(ISLAND_BBOX[2], 10)[0]
islands = [main] + [p for p in rings if p is not main and p.area > 0.03
                    and west < p.centroid.x < east and p.centroid.y < xy(-61, 10.55)[1]]
land = unary_union(islands)
print(f"island {main.area:.0f} km2, {len(islands)} land polygons")

# ---------------------------------------------------------------- elevation
tiles = {}
def tile_px(z, x, y):
    if (z, x, y) not in tiles:
        rgb = np.asarray(Image.open(f"{RAW}/dem/{z}_{x}_{y}.png").convert("RGB"), dtype=np.float32)
        tiles[(z, x, y)] = rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768
    return tiles[(z, x, y)]

def sample(lon, lat, z):
    n = 2 ** z * 256
    px = (lon + 180) / 360 * n
    py = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n
    ix, iy = np.floor(px).astype(int), np.floor(py).astype(int)
    fx, fy = px - ix, py - iy
    out = np.zeros(px.shape, dtype=np.float32)
    for dx, dy, wt in ((0, 0, (1 - fx) * (1 - fy)), (1, 0, fx * (1 - fy)),
                       (0, 1, (1 - fx) * fy), (1, 1, fx * fy)):
        gx, gy = ix + dx, iy + dy
        vals = np.zeros(px.shape, dtype=np.float32)
        for tx, ty in set(zip((gx // 256).ravel().tolist(), (gy // 256).ravel().tolist())):
            m = (gx // 256 == tx) & (gy // 256 == ty)
            vals[m] = tile_px(z, tx, ty)[gy[m] % 256, gx[m] % 256]
        out += vals * wt
    return out

def heightfield(bbox, nx, ny, z):
    w, s, e, n = bbox
    lon, lat = np.meshgrid(np.linspace(w, e, nx), np.linspace(n, s, ny))
    h = sample(lon, lat, z)
    h = np.clip(h, 0, 1000).round().astype("<i2")
    x0, y0 = xy(w, n)
    x1, y1 = xy(e, s)
    return {"nx": nx, "ny": ny, "x0": x0, "y0": y0, "x1": x1, "y1": y1,
            "b64": base64.b64encode(h.tobytes()).decode()}, h

island_h, ih = heightfield(ISLAND_BBOX, 440, 360, 11)
pos_h, ph = heightfield(POS_BBOX, 232, 202, 14)
print("max elevation island", int(ih.max()), "pos", int(ph.max()))

def elevation_at(x, y):
    lon, lat = x / KX + LON0, LAT0 - y / KY
    return float(sample(np.array([lon]), np.array([lat]), 11)[0])

# ---------------------------------------------------------------- coast rings
coast = [flat(p.simplify(0.06).exterior.coords, 100) for p in islands]

# ---------------------------------------------------------------- regions
regions = []
for rel in load("admin"):
    name = rel["tags"].get("name")
    if rel["tags"].get("admin_level") != "4" or name == "Tobago":
        continue
    outer = [LineString(line(m["geometry"])) for m in rel["members"]
             if m["type"] == "way" and m.get("role") != "inner" and len(m.get("geometry", [])) > 1]
    area = unary_union([clean(p) for p in polygonize(unary_union(outer))])
    on_land = area.intersection(main)
    parts = [p for p in polys(on_land) if p.area > 0.5]
    assert parts, f"no land for region {name}"
    biggest = max(parts, key=lambda p: p.area)
    c = biggest.representative_point() if not biggest.contains(biggest.centroid) else biggest.centroid
    regions.append({"name": name, "area": round(sum(p.area for p in parts)),
                    "c": [round(c.x, 2), round(c.y, 2)],
                    "rings": [flat(p.simplify(0.09).exterior.coords, 100) for p in parts]})
assert len(regions) == 14, [r["name"] for r in regions]

# ---------------------------------------------------------------- roads, rivers
def network(elements, classes, tol, key):
    groups = {}
    for el in elements:
        cls = classes(el.get("tags", {}))
        if cls is None or len(el.get("geometry", [])) < 2:
            continue
        groups.setdefault(cls, []).append(LineString(line(el["geometry"])))
    out = []
    for cls, segs in groups.items():
        for ln in lines(linemerge(segs)):
            out.append([cls, flat(ln.simplify(tol).coords, 100)])
    print(key, len(out))
    return out

RANK = {"motorway": 0, "trunk": 0, "primary": 1, "secondary": 2}
roads = network(load("roads"), lambda t: RANK.get(t.get("highway")), 0.07, "roads")
rivers = network(load("rivers"), lambda t: 0, 0.1, "rivers")

# ---------------------------------------------------------------- towns, peaks
towns, seen = [], set()
for el in load("places"):
    t = el["tags"]
    kind, name = t.get("place"), t.get("name")
    if kind not in ("city", "town", "village") or not name or name in seen:
        continue
    x, y = xy(el["lon"], el["lat"])
    if not land.buffer(0.5).contains(Point(x, y)):
        continue
    seen.add(name)
    towns.append([name, {"city": 0, "town": 1, "village": 2}[kind], round(x, 2), round(y, 2)])
peaks = []
for el in load("nature"):
    t = el.get("tags", {})
    if t.get("natural") == "peak" and t.get("name"):
        x, y = centre(el)
        if land.contains(Point(x, y)):
            peaks.append([t["name"], round(x, 2), round(y, 2), round(elevation_at(x, y))])
peaks = sorted(peaks, key=lambda p: -p[3])[:14]
print("towns", len(towns), "peaks", [(p[0], p[3]) for p in peaks[:5]])

# ---------------------------------------------------------------- Port of Spain
w, s, e, n = POS_BBOX
pos_box = box(*xy(w, n), *xy(e, s))
pos_land = main.intersection(pos_box)

GREEN = {"park", "garden", "pitch", "golf_course", "recreation_ground", "grass", "cemetery",
         "meadow", "village_green", "grave_yard", "stadium", "grassland"}
WOOD = {"wood", "forest", "scrub", "wetland"}
areas, waterways, piers = [], [], []
for el in load("pos_land"):
    t = el.get("tags", {})
    geoms = [el["geometry"]] if "geometry" in el else [
        m["geometry"] for m in el.get("members", []) if m.get("role") == "outer" and "geometry" in m]
    for g in geoms:
        pts = line(g)
        if t.get("man_made") in ("pier", "breakwater"):
            piers.append(flat(pts, 1000))
            continue
        if "waterway" in t:
            waterways.append(flat(LineString(pts).simplify(0.004).coords, 1000))
            continue
        kinds = {t.get("leisure"), t.get("landuse"), t.get("natural"), t.get("amenity")}
        kind = ("water" if "water" in kinds or "reservoir" in kinds or "basin" in kinds else
                "green" if kinds & GREEN else "wood" if kinds & WOOD else
                "port" if kinds & {"harbour", "port", "industrial"} else
                "civic" if kinds & {"school", "university", "hospital", "marketplace", "religious"} else
                "commercial" if kinds & {"commercial", "retail", "parking"} else None)
        if kind and len(pts) > 3:
            areas.append([kind, flat(Polygon(pts).simplify(0.004).exterior.coords, 1000)])

streets = []
CLASS = {"motorway": 0, "trunk": 0, "primary": 1, "secondary": 1, "tertiary": 2,
         "residential": 3, "unclassified": 3, "living_street": 3, "service": 4,
         "pedestrian": 4, "footway": 5, "path": 5, "steps": 5, "track": 5}
for el in load("pos_roads"):
    tags = el.get("tags", {})
    cls = CLASS.get(tags.get("highway", "").replace("_link", ""))
    if cls is None or len(el.get("geometry", [])) < 2:
        continue
    ln = LineString(line(el["geometry"])).simplify(0.003)
    streets.append([cls, flat(ln.coords, 1000), tags.get("name", "") if cls <= 3 else ""])

# Neighbourhood seeds. OpenStreetMap has place points, not borders, so borders
# drawn from these seeds are approximations and the page says so.
# (id, lat, lon)
SEEDS = [
    ("downtown", 10.6515, -61.5110), ("newtown", 10.6655, -61.5205), ("woodbrook", 10.6633, -61.5265),
    ("stclair", 10.6720, -61.5225), ("stjames", 10.6730, -61.5335), ("mucurapo", 10.6655, -61.5385),
    ("federation", 10.6760, -61.5263), ("cocorite", 10.6795, -61.5452), ("westmoorings", 10.6780, -61.5555),
    ("belmont", 10.6680, -61.5065), ("gonzales", 10.6640, -61.4975), ("laventille", 10.6495, -61.4925),
    ("morvant", 10.6590, -61.4780), ("sealots", 10.6440, -61.5015), ("stanns", 10.6785, -61.5060),
    ("cascade", 10.6805, -61.4950), ("maraval", 10.6930, -61.5215), ("eastdry", 10.6560, -61.5030),
    ("savannah", 10.6692, -61.5142), ("gardens", 10.6752, -61.5143),
]

buildings, footprints = [], []
for el in load("pos_bld") + load("pos_bld2"):
    g = el.get("geometry", [])
    if len(g) < 4:
        continue
    p = Polygon(line(g))
    if not p.is_valid or p.area < 0.000025:
        continue
    t = el.get("tags", {})
    height = None
    try:
        if "height" in t:
            height = float(t["height"].split()[0])
        elif "building:levels" in t:
            height = float(t["building:levels"]) * 3.3
    except ValueError:
        pass
    known = height is not None
    simple = p.simplify(0.0025)
    if simple.geom_type != "Polygon" or len(simple.exterior.coords) < 4:
        continue
    footprints.append((p.centroid, p.area, simple, height, known, t))

# Squares and the Savannah must not be buried under a neighbourhood colour.
seeds_xy = [xy(lon, lat) for _, lat, lon in SEEDS]
urban = unary_union([f[2].buffer(0.11, 2) for f in footprints]).buffer(0.06, 2).buffer(-0.07, 2)
reach = unary_union([Point(p).buffer(1.05) for p in seeds_xy])
extent = unary_union([urban, *[Point(p).buffer(0.33) for p in seeds_xy]]).intersection(reach).intersection(pos_land)
cells = polys(voronoi_diagram(MultiPoint(seeds_xy), envelope=pos_box.buffer(3)))
hoods = []
for (hid, lat, lon), seed in zip(SEEDS, seeds_xy):
    cell = next(c for c in cells if c.contains(Point(seed)))
    parts = [q for q in polys(cell.intersection(extent)) if q.area > 0.02]
    assert parts, f"empty neighbourhood {hid}"
    hoods.append({"id": hid, "c": [round(seed[0], 3), round(seed[1], 3)],
                  "rings": [flat(q.simplify(0.015).exterior.coords, 1000) for q in parts]})

hood_index = {h["id"]: i for i, h in enumerate(hoods)}
TALL = {"downtown": (7, 24), "newtown": (6, 12), "woodbrook": (4, 8), "westmoorings": (5, 11),
        "sealots": (3, 6)}
rng = np.random.default_rng(7)
for c, area, simple, height, known, t in footprints:
    nearest = min(range(len(SEEDS)), key=lambda i: (seeds_xy[i][0] - c.x) ** 2 + (seeds_xy[i][1] - c.y) ** 2)
    hid = SEEDS[nearest][0]
    if not known:
        lo, hi = TALL.get(hid, (3.5, 7))
        height = float(rng.uniform(lo, hi)) + (4 if area > 0.0012 else 0)
    buildings.append([nearest, round(height), flat(simple.exterior.coords[:-1], 1000)])
# Much of the hillside east of the city has streets but few mapped buildings.
# Fill those gaps with small illustrative houses so the map does not show
# lived-in hills as empty ground. The page says these are illustrative.
CELL = 0.03
taken = set()
for c, *_ in footprints:
    taken.add((int(c.x // CELL), int(c.y // CELL)))
def crowded(x, y):
    i, j = int(x // CELL), int(y // CELL)
    return any((i + a, j + b) in taken for a in (-1, 0, 1) for b in (-1, 0, 1))
mapped = len(buildings)
open_ground = unary_union([clean(Polygon(unpack_area)) for unpack_area in (
    [(sum(a[1][0:i + 1:2]) / 1000, sum(a[1][1:i + 2:2]) / 1000) for i in range(0, len(a[1]), 2)]
    for a in areas if a[0] in ("green", "wood", "water", "port"))])
homes = unary_union([Polygon([(x, y) for x, y in ring]) for ring in
                     [list(q.exterior.coords) for q in polys(extent)]])
no_fill = {hood_index["savannah"], hood_index["gardens"], hood_index["downtown"]}
for el in load("pos_roads"):
    if el.get("tags", {}).get("highway") != "residential" or len(el.get("geometry", [])) < 2:
        continue
    road = LineString(line(el["geometry"]))
    d = 0.012
    while d < road.length:
        a, b = road.interpolate(d - 0.004), road.interpolate(d + 0.004)
        ux, uy = b.x - a.x, b.y - a.y
        size = math.hypot(ux, uy) or 1
        ux, uy = ux / size, uy / size
        for side in (-1, 1):
            off = side * float(rng.uniform(0.012, 0.019))
            cx, cy = (a.x + b.x) / 2 - uy * off, (a.y + b.y) / 2 + ux * off
            pt = Point(cx, cy)
            if crowded(cx, cy) or not homes.contains(pt) or open_ground.contains(pt):
                continue
            nearest = min(range(len(SEEDS)), key=lambda i: (seeds_xy[i][0] - cx) ** 2 + (seeds_xy[i][1] - cy) ** 2)
            if nearest in no_fill:
                continue
            hw, hd = float(rng.uniform(0.004, 0.0065)), float(rng.uniform(0.0035, 0.0055))
            ring = [(cx + ux * s * hw - uy * t * hd, cy + uy * s * hw + ux * t * hd)
                    for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            buildings.append([nearest, int(rng.integers(3, 7)), flat(ring, 1000)])
        d += float(rng.uniform(0.019, 0.027))
print("buildings", len(buildings), "mapped", mapped, "streets", len(streets), "areas", len(areas))

# Landmarks: coordinates come from the OSM feature with the given name.
named = {}
for f in ("pos_poi", "pos_land", "pos_bld", "pos_bld2"):
    for el in load(f):
        nm = el.get("tags", {}).get("name")
        if nm and "highway" not in el["tags"] and ("center" in el or "geometry" in el or "lat" in el):
            named.setdefault(nm, centre(el))
with open(f"{HERE}/../src/landmarks.json") as fh:
    wanted = json.load(fh)
landmarks = []
for lm in wanted:
    pt = named.get(lm["osm"])
    assert pt, f"landmark not in data: {lm['osm']}"
    landmarks.append({**lm, "x": round(pt[0], 3), "y": round(pt[1], 3)})

out = {
    "origin": [LAT0, LON0, KX, KY],
    "island": {"h": island_h, "coast": coast, "regions": regions, "roads": roads,
               "rivers": rivers, "towns": towns, "peaks": peaks},
    "pos": {"h": pos_h, "coast": [flat(p.simplify(0.008).exterior.coords, 1000) for p in polys(pos_land)],
            "areas": areas, "streets": streets, "waterways": waterways, "piers": piers,
            "hoods": hoods, "buildings": buildings, "landmarks": landmarks},
}
os.makedirs(f"{HERE}/../data", exist_ok=True)
with open(f"{HERE}/../data/map.json", "w") as fh:
    json.dump(out, fh, separators=(",", ":"))
print("map.json", os.path.getsize(f"{HERE}/../data/map.json") // 1024, "KB")
