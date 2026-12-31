"""Turn raw OSM + elevation downloads into the compact data/map.json the page embeds.

Usage: python3 build_data.py <raw-dir>
World units are kilometres east (x) and south (y) of ORIGIN.
"""
import base64, json, math, os, sys
import numpy as np
from shapely.prepared import prep

from build_boxes import BOXES
from PIL import Image
from shapely.geometry import LineString, MultiPoint, Point, Polygon, box
from shapely.ops import linemerge, polygonize, unary_union, voronoi_diagram

RAW = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
LAT0, LON0 = 10.45, -61.30
KX, KY = 111.32 * math.cos(math.radians(LAT0)), 110.57
ISLAND_BBOX = BOXES["island"]   # w, s, e, n

# Each town: bbox (w, s, e, n), elevation grid, neighbourhood seeds (id, lat, lon).
# OpenStreetMap has place points, not borders, so borders drawn from the seeds
# are approximations and the page says so.
TOWNS = {
    "pos": {"bbox": BOXES["pos"], "grid": (232, 202), "reach": 1.05, "seeds": [
        ("downtown", 10.6515, -61.5110), ("newtown", 10.6655, -61.5205), ("woodbrook", 10.6633, -61.5265),
        ("stclair", 10.6720, -61.5225), ("stjames", 10.6730, -61.5335), ("mucurapo", 10.6655, -61.5385),
        ("federation", 10.6760, -61.5263), ("cocorite", 10.6795, -61.5452), ("westmoorings", 10.6780, -61.5555),
        ("belmont", 10.6680, -61.5065), ("gonzales", 10.6640, -61.4975), ("laventille", 10.6495, -61.4925),
        ("morvant", 10.6590, -61.4780), ("sealots", 10.6440, -61.5015), ("stanns", 10.6785, -61.5060),
        ("cascade", 10.6805, -61.4950), ("maraval", 10.6930, -61.5215), ("eastdry", 10.6560, -61.5030),
        ("savannah", 10.6692, -61.5142), ("gardens", 10.6752, -61.5143)]},
    "sf": {"bbox": BOXES["sf"], "grid": (180, 230), "reach": 1.3, "seeds": [
        ("sfdowntown", 10.2781, -61.4652), ("sfhill", 10.2806, -61.4585), ("marabella", 10.3073, -61.4519), ("pointeapierre", 10.3200, -61.4545),
        ("monrepos", 10.2833, -61.4501), ("stjosephvillage", 10.2900, -61.4470), ("pleasantville", 10.2711, -61.4480),
        ("gulfview", 10.2607, -61.4747), ("laromain", 10.2432, -61.4870), ("corinth", 10.2663, -61.4397),
        ("tarodale", 10.2800, -61.4359), ("golconda", 10.2525, -61.4401), ("duncan", 10.2556, -61.4617)]},
    "pf": {"bbox": BOXES["pf"], "grid": (220, 162), "reach": 1.2, "seeds": [
        ("pfcentre", 10.1759, -61.6827), ("techier", 10.1711, -61.6711), ("egypt", 10.1657, -61.6760),
        ("newvillage", 10.1585, -61.6774), ("hollywood", 10.1606, -61.6840), ("fanny", 10.1510, -61.6932),
        ("capdeville", 10.1466, -61.7008), ("ligoure", 10.1700, -61.6910), ("cliftonhill", 10.1863, -61.6740),
        ("cochrane", 10.1881, -61.6428), ("guapo", 10.1782, -61.6486)]},
}
NO_FILL = {"savannah", "gardens", "downtown", "pointeapierre", "sfhill"}
TALL = {"downtown": (7, 24), "newtown": (6, 12), "woodbrook": (4, 8), "westmoorings": (5, 11),
        "sealots": (3, 6), "sfdowntown": (5, 14)}
# Place categories, in the order the page lists them.
CATS = ["food", "night", "shop", "culture", "worship", "school", "health", "sport",
        "nature", "transport", "money", "civic", "history", "stay", "industry", "service"]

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
print("max elevation island", int(ih.max()))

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

# ---------------------------------------------------------------- towns in detail
GREEN = {"park", "garden", "pitch", "golf_course", "recreation_ground", "grass", "cemetery",
         "meadow", "village_green", "grave_yard", "stadium", "grassland"}
WOOD = {"wood", "forest", "scrub", "wetland"}
CLASS = {"motorway": 0, "trunk": 0, "primary": 1, "secondary": 1, "tertiary": 2,
         "residential": 3, "unclassified": 3, "living_street": 3, "service": 4,
         "pedestrian": 4, "footway": 5, "path": 5, "steps": 5, "track": 5}

def have(name):
    return os.path.exists(f"{RAW}/{name}.json")

def category(t):
    a, shop, tour, leis = t.get("amenity"), t.get("shop"), t.get("tourism"), t.get("leisure")
    if a in ("restaurant", "fast_food", "cafe", "food_court", "ice_cream") or shop in ("bakery", "pastry"):
        return "food"
    if a in ("bar", "pub", "nightclub", "casino"):
        return "night"
    if a == "place_of_worship":
        return "worship"
    if a in ("school", "college", "university", "kindergarten"):
        return "school"
    if a in ("hospital", "clinic", "pharmacy", "doctors", "dentist", "veterinary"):
        return "health"
    if a in ("theatre", "arts_centre", "cinema", "library", "community_centre") or tour in ("museum", "gallery", "attraction", "artwork", "zoo", "viewpoint"):
        return "culture"
    if tour in ("hotel", "guest_house", "hostel", "motel", "apartment"):
        return "stay"
    if a in ("bank", "atm", "bureau_de_change"):
        return "money"
    if a in ("police", "fire_station", "townhall", "courthouse", "post_office", "prison") or t.get("office") in ("government", "diplomatic") or a == "embassy":
        return "civic"
    if a in ("bus_station", "ferry_terminal", "fuel", "taxi", "parking") or t.get("public_transport") or t.get("highway") == "bus_stop":
        return "transport"
    if "historic" in t:
        return "history"
    if leis in ("pitch", "stadium", "sports_centre", "fitness_centre", "swimming_pool", "track", "golf_course", "marina"):
        return "sport"
    if leis in ("park", "garden", "playground", "nature_reserve") or t.get("natural") in ("beach", "peak", "spring", "cliff"):
        return "nature"
    if t.get("man_made") in ("works", "storage_tank", "chimney", "flare"):
        return "industry"
    if shop or a == "marketplace":
        return "shop"
    return None

# Overture Maps places (open licence) fill in what OpenStreetMap lacks. Only kinds someone would look for;
# services run from people's homes (beauty, repairs, professional) are left out.
OVERTURE = {
    "food": "restaurant casual_eatery fast_food_restaurant cafe coffee_shop food_and_drink",
    "night": "bar lounge music_venue",
    "shop": "shopping fashion_and_apparel_store hardware_home_and_garden_store food_and_beverage_store electronics_store "
            "flowers_and_gifts_store department_store convenience_store farmers_market specialty_store vehicle_parts_store "
            "sporting_goods_store books_music_and_video_store",
    "culture": "library community_center event_venue",
    "worship": "christian_place_of_worship hindu_place_of_worship muslim_place_of_worship religious_organization",
    "school": "place_of_learning preschool elementary_school high_school specialty_school college_university",
    "health": "hospital outpatient_care_facility dental_clinic pharmacy_and_drug_store health_care",
    "sport": "sport_or_fitness_facility gym swimming_pool stadium_arena sport_or_recreation_club",
    "nature": "beach park",
    "transport": "pier travel_and_transportation",
    "money": "bank_or_credit_union",
    "civic": "government_office government_department courthouse",
    "history": "historic_site",
    "stay": "hotel lodging",
    "industry": "manufacturer",
    "service": "personal_or_beauty_service personal_care_and_beauty_store wellness_service automotive_service professional_service "
               "printing_service home_service social_or_community_service corporate_or_business_office real_estate_service "
               "technical_service animal_or_pet_service b2b_service b2b_industrial_and_machine_service travel_service "
               "event_or_party_service family_service financial_service tutoring_service wholesaler "
               "physical_medicine_and_rehabilitation diagnostics_imaging_or_lab_service education",
}
OVERTURE = {kind: cat for cat, kinds in OVERTURE.items() for kind in kinds.split()}

def overture(key):
    path = f"{RAW}/{key}_overture.geojson"
    if not os.path.exists(path):
        return []
    with open(path) as fh:
        features = json.load(fh)["features"]
    least = 0.3 if key == "pf" else 0.77   # the thin town takes less sure listings too, marked unconfirmed
    out = []
    for f in sorted(features, key=lambda f: -(f["properties"].get("confidence") or 0)):
        p = f["properties"]
        cat, name = OVERTURE.get(p.get("basic_category")), (p.get("names") or {}).get("primary")
        if cat and name and '\ufffd' not in name and 2 < len(name) <= 60 and (p.get("confidence") or 0) >= least:
            out.append((cat, name.strip(), *xy(*f["geometry"]["coordinates"]), p["confidence"] < 0.6))
    return out

def norm(s):
    s = s.lower().replace("&", "and").replace("saint ", "st ")
    s = "".join(ch if ch.isalnum() else " " for ch in s)
    return " ".join(w for w in s.split() if w not in ("the", "of"))

def research(key):
    path = f"{HERE}/../data/research/{key}.json"
    if not os.path.exists(path):
        return {}
    with open(path) as fh:
        return json.load(fh)

with open(f"{HERE}/../src/landmarks.json") as fh:
    WANTED = json.load(fh)

def build_town(key, cfg):
    bbox, seeds = cfg["bbox"], cfg["seeds"]
    w, s, e, n = bbox
    field, grid = heightfield(bbox, *cfg["grid"], 14)
    town_box = box(*xy(w, n), *xy(e, s))
    town_land = main.intersection(town_box)

    areas, waterways, piers, tanks = [], [], [], []
    for el in load(f"{key}_land"):
        t = el.get("tags", {})
        geoms = [el["geometry"]] if "geometry" in el else [
            m["geometry"] for m in el.get("members", []) if m.get("role") == "outer" and "geometry" in m]
        for g in geoms:
            pts = line(g)
            if t.get("man_made") in ("pier", "breakwater"):
                piers.append(flat(pts, 1000))
                continue
            if t.get("man_made") == "storage_tank" and len(pts) > 3:
                c = Polygon(pts)
                tanks.append([round(c.centroid.x, 3), round(c.centroid.y, 3), round(math.sqrt(c.area / math.pi), 3)])
                continue
            if "waterway" in t:
                if len(pts) > 1:
                    waterways.append(flat(LineString(pts).simplify(0.004).coords, 1000))
                continue
            kinds = {t.get("leisure"), t.get("landuse"), t.get("natural"), t.get("amenity")}
            kind = ("water" if kinds & {"water", "reservoir", "basin"} else
                    "green" if kinds & GREEN else "wood" if kinds & WOOD else
                    "port" if kinds & {"harbour", "port", "industrial"} else
                    "civic" if kinds & {"school", "university", "hospital", "marketplace", "religious"} else
                    "commercial" if kinds & {"commercial", "retail", "parking"} else None)
            if kind and len(pts) > 3:
                areas.append([kind, flat(Polygon(pts).simplify(0.004).exterior.coords, 1000)])

    # Streets keep every junction point when simplified, so the page can route on them.
    ways = [el for el in load(f"{key}_roads") if len(el.get("geometry", [])) > 1
            and CLASS.get(el.get("tags", {}).get("highway", "").replace("_link", "")) is not None]
    uses = {}
    for el in ways:
        for p in el["geometry"]:
            k = (p["lat"], p["lon"])
            uses[k] = uses.get(k, 0) + 1
    streets = []
    for el in ways:
        tags, g = el["tags"], el["geometry"]
        cls = CLASS[tags["highway"].replace("_link", "")]
        kept, start = [], 0
        for i in range(1, len(g)):
            if i == len(g) - 1 or uses[(g[i]["lat"], g[i]["lon"])] > 1:
                piece = list(LineString(line(g[start:i + 1])).simplify(0.003).coords)
                kept += piece if not kept else piece[1:]
                start = i
        streets.append([cls, flat(kept, 1000), tags.get("name", "") if cls <= 3 else ""])

    seeds_xy = [xy(lon, lat) for _, lat, lon in seeds]
    footprints = []
    raw_bld = load("pos_bld") + load("pos_bld2") if key == "pos" else load(f"{key}_bld")
    for el in raw_bld:
        g = el.get("geometry", [])
        if len(g) < 4:
            continue
        p = Polygon(line(g))
        if not p.is_valid or p.area < 0.000025:
            continue
        t = el.get("tags", {})
        if t.get("man_made") == "storage_tank":
            continue
        height = None
        try:
            if "height" in t:
                height = float(t["height"].split()[0])
            elif "building:levels" in t:
                height = float(t["building:levels"]) * 3.3
        except ValueError:
            pass
        simple = p.simplify(0.0025)
        if simple.geom_type != "Polygon" or len(simple.exterior.coords) < 4:
            continue
        footprints.append((p.centroid, p.area, simple, height))

    # Squares and parks must not be buried under a neighbourhood colour.
    reach = unary_union([Point(p).buffer(cfg["reach"]) for p in seeds_xy])
    urban = unary_union([f[2].buffer(0.11, 2) for f in footprints]).buffer(0.06, 2).buffer(-0.07, 2)
    extent = unary_union([urban, *[Point(p).buffer(0.33) for p in seeds_xy]]).intersection(reach).intersection(town_land)
    cells = polys(voronoi_diagram(MultiPoint(seeds_xy), envelope=town_box.buffer(3)))
    hoods = []
    for (hid, lat, lon), seed in zip(seeds, seeds_xy):
        cell = next(c for c in cells if c.contains(Point(seed)))
        parts = [q for q in polys(cell.intersection(extent)) if q.area > 0.02]
        assert parts, f"empty neighbourhood {hid}"
        hoods.append({"id": hid, "c": [round(seed[0], 3), round(seed[1], 3)],
                      "rings": [flat(q.simplify(0.015).exterior.coords, 1000) for q in parts]})

    def nearest(x, y):
        return min(range(len(seeds)), key=lambda i: (seeds_xy[i][0] - x) ** 2 + (seeds_xy[i][1] - y) ** 2)

    rng = np.random.default_rng(7)
    buildings = []
    for c, area, simple, height in footprints:
        i = nearest(c.x, c.y)
        if height is None:
            lo, hi = TALL.get(seeds[i][0], (3.5, 7))
            height = float(rng.uniform(lo, hi)) + (4 if area > 0.0012 else 0)
        buildings.append([i, round(height), flat(simple.exterior.coords[:-1], 1000)])
    # Many streets have few mapped buildings. Fill the gaps with small illustrative
    # houses so lived-in ground does not look empty; the page says so.
    CELL = 0.03
    taken = {(int(c.x // CELL), int(c.y // CELL)) for c, *_ in footprints}
    def crowded(x, y):
        i, j = int(x // CELL), int(y // CELL)
        return any((i + a, j + b) in taken for a in (-1, 0, 1) for b in (-1, 0, 1))
    mapped = len(buildings)
    open_ground = unary_union([clean(Polygon(
        [(sum(a[1][0:i + 1:2]) / 1000, sum(a[1][1:i + 2:2]) / 1000) for i in range(0, len(a[1]), 2)]))
        for a in areas if a[0] in ("green", "wood", "water", "port")])
    homes = unary_union([Polygon(q.exterior.coords) for q in polys(extent)])
    for el in ways:
        if el["tags"].get("highway") != "residential":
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
                i = nearest(cx, cy)
                if seeds[i][0] in NO_FILL:
                    continue
                hw, hd = float(rng.uniform(0.004, 0.0065)), float(rng.uniform(0.0035, 0.0055))
                ring = [(cx + ux * p * hw - uy * q * hd, cy + uy * p * hw + ux * q * hd)
                        for p, q in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
                buildings.append([i, int(rng.integers(3, 7)), flat(ring, 1000)])
            d += float(rng.uniform(0.019, 0.027))

    # Named places, by category, with researched notes where the names match.
    notes = {}
    for p in research(key).get("places", []):
        if p.get("name") and p.get("blurb"):
            notes.setdefault(norm(p["name"]), p)
    pois, seen, used, named = [], [], set(), {}
    elements = load(f"{key}_places") + load(f"{key}_land")
    if key == "pos":
        elements += load("pos_poi") + load("pos_bld") + load("pos_bld2")
    for el in elements:
        t = el.get("tags", {})
        name = t.get("name")
        if not name or "highway" in t and t["highway"] != "bus_stop":
            continue
        if not ("center" in el or "geometry" in el or "lat" in el):
            continue
        x, y = centre(el)
        if not town_box.contains(Point(x, y)):
            continue
        named.setdefault(name, (x, y))
        cat = category(t)
        if cat is None or "place" in t:
            continue
        if any(nm == norm(name) and abs(a - x) + abs(b - y) < 0.25 for nm, a, b in seen):
            continue
        seen.append((norm(name), x, y))
        entry = [CATS.index(cat), round(x, 3), round(y, 3), name, nearest(x, y)]
        note = notes.get(norm(name))
        if note:
            used.add(norm(name))
            entry += [note["blurb"], note.get("when") or "", note.get("source") or ""]
        pois.append(entry)

    on_land = prep(town_land)
    for cat, name, x, y, unsure in overture(key):
        if not on_land.contains(Point(x, y)):
            continue
        n = norm(name)
        if not n or any((nm in n or n in nm) and abs(a - x) + abs(b - y) < 0.25 for nm, a, b in seen if len(nm) > 3 or nm == n):
            continue
        seen.append((n, x, y))
        entry = [CATS.index(cat), round(x, 3), round(y, 3), name, nearest(x, y)]
        note = notes.get(n)
        if note and n not in used:
            used.add(n)
            entry += [note["blurb"], note.get("when") or "", note.get("source") or ""]
        if unsure:
            entry += [""] * (8 - len(entry)) + [1]
        pois.append(entry)

    landmarks = []
    for lm in WANTED:
        if lm.get("town", "pos") != key:
            continue
        pt = named.get(lm["osm"])
        assert pt, f"landmark not in data: {lm['osm']}"
        landmarks.append({**lm, "x": round(pt[0], 3), "y": round(pt[1], 3)})

    # Researched places the map data does not pin: listed by neighbourhood, never placed by guess.
    hoods_research = research(key).get("hoods", {})
    extra = [[p["name"], p.get("hood", ""), p["blurb"], p.get("source") or ""]
             for k, p in notes.items() if k not in used]
    print(key, "buildings", len(buildings), "mapped", mapped, "streets", len(streets), "areas", len(areas),
          "places", len(pois), "noted", len(used), "unpinned", len(extra))
    return {"h": field, "coast": [flat(p.simplify(0.008).exterior.coords, 1000) for p in polys(town_land)],
            "areas": areas, "streets": streets, "waterways": waterways, "piers": piers, "tanks": tanks,
            "hoods": hoods, "buildings": buildings, "landmarks": landmarks, "pois": pois,
            "extra": extra, "life": hoods_research}

towns_out = {k: build_town(k, cfg) for k, cfg in TOWNS.items()}

# ---------------------------------------------------------------- island infrastructure
def lines_of(elements, keep, tol):
    out = []
    for el in elements:
        t = el.get("tags", {})
        if not keep(t):
            continue
        geoms = [el["geometry"]] if "geometry" in el else [m["geometry"] for m in el.get("members", []) if "geometry" in m]
        for g in geoms:
            if len(g) > 1:
                out.append(flat(LineString(line(g)).simplify(tol).coords, 100))
    return out

infra_raw, transit_raw = load("infra"), load("transit")
infra = {
    "ferries": lines_of(transit_raw, lambda t: t.get("route") == "ferry", 0.1),
    "pipelines": lines_of(infra_raw, lambda t: t.get("man_made") == "pipeline", 0.1),
    "power": lines_of(infra_raw, lambda t: t.get("power") == "line", 0.15),
    "industry": [flat(Polygon(line(el["geometry"])).simplify(0.05).exterior.coords, 100)
                 for el in infra_raw if el.get("tags", {}).get("landuse") == "industrial"
                 and len(el.get("geometry", [])) > 3 and Polygon(line(el["geometry"])).area > 0.05],
    "facilities": [],
}
for el in infra_raw:
    t = el.get("tags", {})
    kind = t.get("amenity") if t.get("amenity") in ("hospital", "university", "ferry_terminal", "bus_station") else (
        "power" if t.get("power") == "plant" else None)
    if kind and t.get("name") and ("center" in el or "geometry" in el or "lat" in el):
        x, y = centre(el)
        if land.buffer(0.5).contains(Point(x, y)):
            infra["facilities"].append([kind, t["name"], round(x, 2), round(y, 2)])
print("infra", {k: len(v) for k, v in infra.items()})

out = {
    "origin": [LAT0, LON0, KX, KY],
    "cats": CATS,
    "island": {"h": island_h, "coast": coast, "regions": regions, "roads": roads,
               "rivers": rivers, "towns": towns, "peaks": peaks, "infra": infra,
               "links": research("links")},
    "towns": towns_out,
}
os.makedirs(f"{HERE}/../data", exist_ok=True)
with open(f"{HERE}/../data/map.json", "w") as fh:
    json.dump(out, fh, separators=(",", ":"), ensure_ascii=False)
print("map.json", os.path.getsize(f"{HERE}/../data/map.json") // 1024, "KB")
