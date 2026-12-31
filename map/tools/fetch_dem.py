"""Download Terrarium elevation tiles (AWS Open Data) into <raw-dir>/dem."""
import concurrent.futures as cf, math, os, sys, urllib.request

def tile(lon, lat, z):
    n = 2 ** z
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n

out = os.path.join(sys.argv[1], "dem")
os.makedirs(out, exist_ok=True)
jobs = []
for z, (w, s, e, n) in ((11, (-61.99, 9.98, -60.86, 10.90)), (14, (-61.60, 10.605, -61.45, 10.74)),
                        (14, (-61.496, 10.232, -61.418, 10.332)), (14, (-61.718, 10.138, -61.622, 10.208))):
    x0, y0 = tile(w, n, z)
    x1, y1 = tile(e, s, z)
    jobs += [(z, x, y) for x in range(int(x0), int(x1) + 1) for y in range(int(y0), int(y1) + 1)]

def get(job):
    z, x, y = job
    path = f"{out}/{z}_{x}_{y}.png"
    if not os.path.exists(path):
        url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
        urllib.request.urlretrieve(url, path)

with cf.ThreadPoolExecutor(8) as pool:
    list(pool.map(get, jobs))
print(len(jobs), "tiles")
