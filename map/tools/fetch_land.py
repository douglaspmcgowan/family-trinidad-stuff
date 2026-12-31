"""Land-cover ground images for data/land/ from ESA WorldCover 2021, 10 m (CC BY 4.0).

Usage: python3 tools/fetch_land.py <folder to keep the 23 MB source tile in>
"""
import pathlib
import sys
import urllib.request

from PIL import Image

from build_boxes import BOXES

URL = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N09W063_Map.tif"
WEST, NORTH, PER_DEGREE = -63, 12, 12000      # the tile covers 3 x 3 degrees
# class -> colour; src/world.js (LAND_KEY) names the same colours
COLOURS = {10: "2f6b3a", 20: "86964a", 30: "b4c268", 40: "e3c15a", 50: "c9796a", 60: "cbb89a",
           80: "2b7a9e", 90: "62b0a0", 95: "17705c"}

Image.MAX_IMAGE_PIXELS = None
source = pathlib.Path(sys.argv[1]) / "wc.tif"
if not source.exists():
    urllib.request.urlretrieve(URL, source)
here = pathlib.Path(__file__).resolve().parent.parent / "data"
out = here / "land"
out.mkdir(exist_ok=True)
tile = Image.open(source)
palette = [0] * 768
for value, colour in COLOURS.items():
    palette[value * 3:value * 3 + 3] = bytes.fromhex(colour)
for key, (w, s, e, n) in BOXES.items():
    box = [round((w - WEST) * PER_DEGREE), round((NORTH - n) * PER_DEGREE),
           round((e - WEST) * PER_DEGREE), round((NORTH - s) * PER_DEGREE)]
    size = Image.open(here / "sat" / f"{key}.jpg").size
    crop = tile.crop(box).resize(size, Image.NEAREST)
    img = Image.frombytes("P", size, crop.tobytes())
    img.putpalette(palette)
    img.save(out / f"{key}.png", optimize=True)
    print(key, size, (out / f"{key}.png").stat().st_size // 1024, "KB")
