"""Satellite ground images for data/sat/ from Sentinel-2 cloudless 2016 (CC BY 4.0, EOX)."""
import io
import math
import pathlib
import urllib.request

from PIL import Image, ImageEnhance

from build_boxes import BOXES

out = pathlib.Path(__file__).resolve().parent.parent / "data" / "sat"
out.mkdir(parents=True, exist_ok=True)
WMS = ("https://tiles.maps.eox.at/wms?service=WMS&version=1.1.1&request=GetMap&layers=s2cloudless"
       "&styles=&srs=EPSG:4326&format=image/jpeg")
for key, (w, s, e, n) in BOXES.items():
    km_x = (e - w) * 111.32 * math.cos(math.radians((s + n) / 2))
    km_y = (n - s) * 110.57
    width = min(2048, round(km_x * 100))          # the source has 10 m pixels
    height = round(width * km_y / km_x)
    url = f"{WMS}&bbox={w},{s},{e},{n}&width={width}&height={height}"
    with urllib.request.urlopen(url, timeout=120) as r:
        img = Image.open(io.BytesIO(r.read())).convert("RGB")
    # the raw mosaic is dim: lift the shadows and the colour a little
    img = img.point([round(255 * (v / 255) ** 0.78) for v in range(256)] * 3)
    img = ImageEnhance.Color(img).enhance(1.12)
    img = ImageEnhance.Sharpness(img).enhance(1.35)
    img.save(out / f"{key}.jpg", quality=78, optimize=True, progressive=True)
    print(key, img.size, (out / f"{key}.jpg").stat().st_size // 1024, "KB")
