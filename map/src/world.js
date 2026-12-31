/* Geometry, painted textures and shaders for the island and the city. */
const DATA = JSON.parse(document.getElementById('mapdata').textContent);
const [LAT0, LON0, KX, KY] = DATA.origin;
const toXZ = (lat, lon) => [(lon - LON0) * KX, (LAT0 - lat) * KY];
const VEX = 2.2;          // terrain vertical exaggeration
const BEX = 1.8;          // building vertical exaggeration
const PHONE = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;

/* ---------- data helpers ---------- */
function unpack(arr, scale) {
  const out = []; let x = 0, y = 0;
  for (let i = 0; i < arr.length; i += 2) { x += arr[i]; y += arr[i + 1]; out.push([x / scale, y / scale]); }
  return out;
}
function makeField(h) {
  const bin = atob(h.b64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const v = new Int16Array(bytes.buffer);
  const f = { ...h, v, w: h.x1 - h.x0, d: h.y1 - h.y0 };
  f.has = (x, z) => x >= h.x0 && x <= h.x1 && z >= h.y0 && z <= h.y1;
  f.metres = (x, z) => {
    const fx = Math.min(h.nx - 1.001, Math.max(0, (x - h.x0) / f.w * (h.nx - 1)));
    const fz = Math.min(h.ny - 1.001, Math.max(0, (z - h.y0) / f.d * (h.ny - 1)));
    const i = fx | 0, j = fz | 0, a = fx - i, b = fz - j, k = j * h.nx + i;
    return v[k] * (1 - a) * (1 - b) + v[k + 1] * a * (1 - b) + v[k + h.nx] * (1 - a) * b + v[k + h.nx + 1] * a * b;
  };
  return f;
}
const ISLE = makeField(DATA.island.h);
const TOWNS = Object.entries(DATA.towns).map(([key, d]) => ({ key, data: d, field: makeField(d.h), built: false }));
const townByKey = key => TOWNS.find(t => t.key === key);
const townAt = (x, z) => TOWNS.find(t => t.field.has(x, z));
const heightAt = (x, z) => { const t = townAt(x, z); return 0.035 + (t ? t.field : ISLE).metres(x, z) / 1000 * VEX; };

const COAST = DATA.island.coast.map(c => unpack(c, 100));
const REGION_LIST = DATA.island.regions.map(r => ({
  ...r, info: REGIONS[r.name], rings: r.rings.map(c => unpack(c, 100)),
}));
// Neighbourhoods of every town in one list; `local` is the index inside its own town.
const HOOD_LIST = [];
for (const t of TOWNS) {
  t.hoods = t.data.hoods.map((h, local) => ({ ...h, town: t, local, info: HOODS[h.id], rings: h.rings.map(c => unpack(c, 1000)) }));
  HOOD_LIST.push(...t.hoods);
  t.coast = t.data.coast.map(c => unpack(c, 1000));
}
function inRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
const findArea = (list, x, z) => list.findIndex(a => a.rings.some(r => inRing(x, z, r)));

let seed = 11;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/* ---------- canvas painting ---------- */
function canvasFor(field, width) {
  const c = document.createElement('canvas');
  c.width = width; c.height = Math.round(width * field.d / field.w);
  const g = c.getContext('2d', { willReadFrequently: true });
  const s = width / field.w;
  g.setTransform(s, 0, 0, s, -field.x0 * s, -field.y0 * s);   // draw in kilometres
  return { c, g, s };
}
function trace(g, pts, close) {
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  if (close) g.closePath();
}
function fillRings(g, rings, style) {
  g.fillStyle = style; g.beginPath(); rings.forEach(r => trace(g, r, true)); g.fill();
}
function strokeLines(g, list, style, width) {
  g.strokeStyle = style; g.lineWidth = width; g.lineJoin = g.lineCap = 'round';
  g.beginPath(); list.forEach(l => trace(g, l, false)); g.stroke();
}
function blob(g, x, z, r, color, alpha) {
  const gr = g.createRadialGradient(x, z, 0, x, z, r);
  gr.addColorStop(0, color); gr.addColorStop(1, color.slice(0, 7) + '00');
  g.globalAlpha = alpha; g.fillStyle = gr; g.fillRect(x - r, z - r, r * 2, r * 2); g.globalAlpha = 1;
}

const ISLAND_ROADS = DATA.island.roads.map(([c, p]) => ({ c, p: unpack(p, 100) }));
const RIVERS = DATA.island.rivers.map(([, p]) => unpack(p, 100));

function paintIsland(maxTex) {
  const W = Math.min(PHONE ? 2048 : 4096, maxTex);
  const { c, g } = canvasFor(ISLE, W);
  fillRings(g, COAST, '#8fbb5a');
  g.save(); g.beginPath(); COAST.forEach(r => trace(g, r, true)); g.clip();
  // patchwork of fields, pasture and cane on the lowlands
  const fields = ['#a9c766', '#7fae4e', '#c4c56f', '#94bd57', '#d3b873', '#6f9f49', '#b7cf74'];
  for (let i = 0; i < 26000; i++) {
    const x = ISLE.x0 + rand() * ISLE.w, z = ISLE.y0 + rand() * ISLE.d, m = ISLE.metres(x, z);
    if (m > 75) continue;
    g.save(); g.translate(x, z); g.rotate(rand() * .8 - .4);
    g.globalAlpha = .55; g.fillStyle = fields[(rand() * fields.length) | 0];
    g.fillRect(0, 0, .25 + rand() * .8, .2 + rand() * .55); g.restore();
  }
  // forest canopy on the hills, thicker and darker with height
  const canopy = ['#3f7d3d', '#2f6b39', '#4d8c42', '#285c36', '#5b9a46'];
  for (let i = 0; i < 90000; i++) {
    const x = ISLE.x0 + rand() * ISLE.w, z = ISLE.y0 + rand() * ISLE.d, m = ISLE.metres(x, z);
    if (m < 60 && rand() > .09) continue;
    g.globalAlpha = Math.min(.9, .35 + m / 500);
    g.fillStyle = canopy[(rand() * canopy.length) | 0];
    g.beginPath(); g.arc(x, z, .12 + rand() * .3, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
  // wetlands: mangrove greens laced with water
  for (const [lat, lon, rx, rz] of [[10.578, -61.458, 4.2, 5], [10.40, -61.075, 6, 7], [10.215, -61.53, 5.5, 3], [10.085, -61.89, 4, 2.6], [10.618, -61.19, 3, 2]]) {
    const [x, z] = toXZ(lat, lon);
    for (let i = 0; i < 900; i++) {
      const a = rand() * 7, r = Math.sqrt(rand());
      g.globalAlpha = .5; g.fillStyle = ['#2f7f6a', '#3d8f6f', '#5aa08a', '#276556'][(rand() * 4) | 0];
      g.beginPath(); g.ellipse(x + Math.cos(a) * r * rx, z + Math.sin(a) * r * rz, .1 + rand() * .42, .08 + rand() * .22, rand() * 3, 0, 7); g.fill();
    }
  }
  g.globalAlpha = 1;
  // towns as clusters of roofs
  const roofs = ['#f4e6cf', '#e8b08a', '#d9785a', '#c9d6dd', '#fff3df'];
  for (const [, rank, x, z] of DATA.island.towns) {
    const n = [700, 230, 45][rank], spread = [2.4, 1.5, .55][rank];
    for (let i = 0; i < n; i++) {
      const a = rand() * 7, r = Math.pow(rand(), .8) * spread, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (ISLE.metres(px, pz) > 140) continue;
      g.fillStyle = roofs[(rand() * roofs.length) | 0]; g.globalAlpha = .85;
      g.fillRect(px, pz, .07 + rand() * .07, .06 + rand() * .06);
    }
  }
  g.globalAlpha = 1;
  strokeLines(g, RIVERS, '#5fb6c4', .09);
  const by = c => ISLAND_ROADS.filter(r => r.c === c).map(r => r.p);
  strokeLines(g, by(2), '#fff7e6', .08);
  strokeLines(g, by(1), '#7a5a3a', .22); strokeLines(g, by(1), '#ffe2a8', .12);
  strokeLines(g, by(0), '#7a3a24', .36); strokeLines(g, by(0), '#ff9d5c', .22);
  g.restore();
  strokeLines(g, COAST.map(r => [...r, r[0]]), '#f6e7bd', .17);   // sand line
  return c;
}

/* Region/neighbourhood id map: red channel = index + 1. */
function idMap(field, list, width) {
  const { c, g } = canvasFor(field, width);
  g.fillStyle = '#000'; g.fillRect(field.x0, field.y0, field.w, field.d);
  list.forEach((a, i) => fillRings(g, a.rings, `rgb(${i + 1},0,0)`));
  return c;
}

function maskMap(field, rings, width) {
  const { c, g } = canvasFor(field, width);
  g.fillStyle = '#000'; g.fillRect(field.x0, field.y0, field.w, field.d);
  fillRings(g, rings, '#fff');
  return c;
}
/* Blurred land mask: tells the water how close the shore is. */
function shoreMap(mask, radius) {
  const small = document.createElement('canvas');
  small.width = 512; small.height = Math.round(512 * mask.height / mask.width);
  const sg = small.getContext('2d', { willReadFrequently: true }); sg.drawImage(mask, 0, 0, small.width, small.height);
  const img = sg.getImageData(0, 0, small.width, small.height), w = small.width, h = small.height;
  let src = new Float32Array(w * h), dst = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) src[i] = img.data[i * 4];
  for (let pass = 0; pass < 3; pass++) {
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let s = 0;
        for (let k = -radius; k <= radius; k++) {
          const px = Math.min(w - 1, Math.max(0, x + k * dx)), py = Math.min(h - 1, Math.max(0, y + k * dy));
          s += src[py * w + px];
        }
        dst[y * w + x] = s / (radius * 2 + 1);
      }
      [src, dst] = [dst, src];
    }
  }
  for (let i = 0; i < w * h; i++) img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = src[i];
  sg.putImageData(img, 0, 0);
  return small;
}

function islandLights(maxTex) {
  const { c, g } = canvasFor(ISLE, Math.min(2048, maxTex));
  g.fillStyle = '#000'; g.fillRect(ISLE.x0, ISLE.y0, ISLE.w, ISLE.d);
  g.globalCompositeOperation = 'lighter';
  for (const [, rank, x, z] of DATA.island.towns) {
    blob(g, x, z, [5, 2.8, 1][rank], '#ff9a3c', [.8, .55, .35][rank]);
    const n = [900, 260, 40][rank];
    for (let i = 0; i < n; i++) {
      const a = rand() * 7, r = Math.pow(rand(), .9) * [3, 1.8, .6][rank];
      g.fillStyle = rand() > .2 ? '#ffcf7a' : '#cfe8ff'; g.fillRect(x + Math.cos(a) * r, z + Math.sin(a) * r, .09, .09);
    }
  }
  strokeLines(g, ISLAND_ROADS.filter(r => r.c === 0).map(r => r.p), '#a0602a', .13);
  strokeLines(g, ISLAND_ROADS.filter(r => r.c === 1).map(r => r.p), '#6a401c', .09);
  return c;
}

/* ---------- satellite ground ---------- */
const SAT = {};
let real = true;       // satellite ground; the painted ground is one of the Layers styles
const LAND = {};       // ESA WorldCover classes, painted in the colours below
let cover = false;     // land-cover ground instead of the satellite picture
const LAND_KEY = [['Trees', '#2f6b3a'], ['Built-up', '#c9796a'], ['Grass', '#b4c268'], ['Farm crops', '#e3c15a'], ['Shrubs', '#86964a'],
  ['Bare ground', '#cbb89a'], ['Water', '#2b7a9e'], ['Mangrove', '#17705c'], ['Marsh', '#62b0a0']];
const satReady = Promise.all([['satdata', SAT], ['landdata', LAND]].flatMap(([id, into]) => Object.entries(JSON.parse(document.getElementById(id).textContent)).map(([k, src]) =>
  new Promise(done => { const i = new Image(); i.onload = () => { into[k] = i; done(); }; i.onerror = done; i.src = src; }))));
const groundPicture = key => (cover && LAND[key]) || SAT[key];
/* How much of each kind of ground lies inside some outlines, as [name, colour, share]. */
const landCache = new Map();
function landShare(key, box, rings) {
  const img = LAND[key], id = key + JSON.stringify(rings[0].slice(0, 4)) + rings.length;
  if (!img) return [];
  if (landCache.has(id)) return landCache.get(id);
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.beginPath();
  for (const r of rings) r.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo']((x - box.x0) / box.w * c.width, (z - box.y0) / box.d * c.height));
  g.clip(); g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, c.width, c.height).data, want = LAND_KEY.map(([, h]) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)));
  const n = want.map(() => 0); let all = 0;
  for (let k = 0; k < px.length; k += 4) {
    if (px[k + 3] < 250) continue;
    let best = 0, gap = 1e9;
    want.forEach(([r, gr, b], i) => { const d = Math.abs(px[k] - r) + Math.abs(px[k + 1] - gr) + Math.abs(px[k + 2] - b); if (d < gap) { gap = d; best = i; } });
    n[best]++; all++;
  }
  const out = LAND_KEY.map(([name, color], i) => [name, color, n[i] / (all || 1)]).filter(o => o[2] >= .005).sort((a, b) => b[2] - a[2]);
  landCache.set(id, out);
  return out;
}

function paintIslandReal(maxTex) {
  const { c, g } = canvasFor(ISLE, Math.min(PHONE ? 2048 : 4096, maxTex));
  g.imageSmoothingQuality = 'high';
  g.drawImage(groundPicture('island'), ISLE.x0, ISLE.y0, ISLE.w, ISLE.d);
  const by = k => ISLAND_ROADS.filter(r => r.c === k).map(r => r.p);
  g.globalAlpha = .55; strokeLines(g, RIVERS, '#4d93a3', .07);
  g.globalAlpha = .7; strokeLines(g, by(1), '#ffe2a8', .07); strokeLines(g, by(0), '#ffb066', .13);
  g.globalAlpha = 1;
  strokeLines(g, COAST.map(r => [...r, r[0]]), '#e9ddb8', .08);
  return c;
}
function paintTownReal(t, maxTex) {
  const { field, coast, areas, streets, waterways, piers } = unpackTown(t);
  const { c, g } = canvasFor(field, Math.min(PHONE ? 2048 : 4096, maxTex));
  g.imageSmoothingQuality = 'high';
  g.drawImage(groundPicture(t.key), field.x0, field.y0, field.w, field.d);
  g.globalAlpha = .3; fillRings(g, areas.filter(a => a.k === 'green').map(a => a.p), '#5fae3d');
  g.globalAlpha = .6; fillRings(g, areas.filter(a => a.k === 'water').map(a => a.p), '#3f97ab');
  g.globalAlpha = .75; strokeLines(g, waterways, '#4d93a3', .008);
  const cls = n => streets.filter(s => s.c === n).map(s => s.p);
  const widths = [.02, .015, .011, .0075, .0045], fills = ['#ffb066', '#ffdc97', '#fdf0cc', '#f7f1e3', '#eae4d4'];
  g.globalAlpha = .4; for (let i = 4; i >= 0; i--) strokeLines(g, cls(i), '#2c2418', widths[i] + .004);
  for (let i = 4; i >= 0; i--) { g.globalAlpha = [.95, .9, .82, .68, .5][i]; strokeLines(g, cls(i), fills[i], widths[i]); }
  g.globalAlpha = .7; strokeLines(g, cls(5), '#f7efdd', .0018);
  g.globalAlpha = 1;
  bakeShadows(g, t);
  strokeLines(g, piers, '#cbbfa8', .014);
  return c;
}
/* Morning shadows painted on the ground beside every building, so blocks read as solid. */
function bakeShadows(g, t) {
  g.fillStyle = 'rgba(8,16,28,.34)'; g.beginPath();
  for (const [, hm, packed] of t.data.buildings) {
    const ring = unpack(packed, 1000), dx = -Math.min(hm, 40) * .00075, dz = Math.min(hm, 40) * .00028;
    trace(g, ring.map(p => [p[0] + dx, p[1] + dz]), true); trace(g, ring, true);
    ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length]; trace(g, [p, q, [q[0] + dx, q[1] + dz], [p[0] + dx, p[1] + dz]], true); });
  }
  g.fill('nonzero');
}
/* Colour of the satellite picture at a point of a town, for roofs. */
function satSampler(t) {
  if (!SAT[t.key]) return null;
  const c = document.createElement('canvas'); c.width = SAT[t.key].width; c.height = SAT[t.key].height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(SAT[t.key], 0, 0);
  const px = g.getImageData(0, 0, c.width, c.height).data, f = t.field;
  return (x, z, out) => {
    const i = Math.min(c.width - 1, Math.max(0, (x - f.x0) / f.w * c.width | 0));
    const j = Math.min(c.height - 1, Math.max(0, (z - f.y0) / f.d * c.height | 0));
    const k = (j * c.width + i) * 4;
    return out.setRGB(px[k] / 255, px[k + 1] / 255, px[k + 2] / 255);
  };
}

/* ---------- town painting ---------- */
/* Unpack a town's drawing data the first time it is needed. */
function unpackTown(t) {
  if (t.streets) return t;
  const d = t.data;
  t.areas = d.areas.map(([k, p]) => ({ k, p: unpack(p, 1000) }));
  t.streets = d.streets.map(([c, p, name]) => ({ c, p: unpack(p, 1000), name }));
  t.waterways = d.waterways.map(p => unpack(p, 1000));
  t.piers = d.piers.map(p => unpack(p, 1000));
  return t;
}

function paintTown(t, maxTex) {
  const { field, coast, areas, streets, waterways, piers, hoods } = unpackTown(t);
  const { c, g } = canvasFor(field, Math.min(PHONE ? 2048 : 4096, maxTex));
  fillRings(g, coast, '#b4cb86');
  g.save(); g.beginPath(); coast.forEach(r => trace(g, r, true)); g.clip();
  const canopy = ['#3f7d3d', '#2f6b39', '#4d8c42', '#6aa04c', '#285c36'];
  for (let i = 0; i < 52000; i++) {
    const x = field.x0 + rand() * field.w, z = field.y0 + rand() * field.d, m = field.metres(x, z);
    if (m < 45 && rand() > .08) continue;
    g.globalAlpha = Math.min(.92, .3 + m / 220); g.fillStyle = canopy[(rand() * canopy.length) | 0];
    g.beginPath(); g.arc(x, z, .012 + rand() * .03, 0, 7); g.fill();
  }
  g.globalAlpha = .48;
  hoods.forEach(h => fillRings(g, h.rings, h.info.open ? '#8dc63f' : '#f1e3c6'));
  g.globalAlpha = .2; hoods.forEach(h => fillRings(g, h.rings, h.info.color));
  g.globalAlpha = 1;
  const colors = { green: '#8ccb55', wood: '#4d8c42', port: '#cdbfae', civic: '#efd9ae', commercial: '#e3cfc0', water: '#4fb3c4' };
  for (const kind of ['commercial', 'port', 'civic', 'wood', 'green', 'water']) {
    fillRings(g, areas.filter(a => a.k === kind).map(a => a.p), colors[kind]);
  }
  strokeLines(g, waterways, '#4fb3c4', .014);
  const cls = n => streets.filter(s => s.c === n).map(s => s.p);
  strokeLines(g, cls(5), '#f7efdd', .0022);
  const widths = [.028, .021, .016, .011, .006];
  for (let i = 4; i >= 0; i--) strokeLines(g, cls(i), '#7b6a55', widths[i] + .005);
  const fills = ['#ffb066', '#ffd68a', '#fff0c2', '#fffaf0', '#f4ecdc'];
  for (let i = 4; i >= 0; i--) strokeLines(g, cls(i), fills[i], widths[i]);
  bakeShadows(g, t);
  g.restore();
  strokeLines(g, coast.map(r => [...r, r[0]]), '#efe3c0', .022);
  strokeLines(g, piers, '#cbbfa8', .014);
  return c;
}
function townLights(t, maxTex) {
  const { field, streets } = unpackTown(t);
  const { c, g } = canvasFor(field, Math.min(2048, maxTex));
  g.fillStyle = '#000'; g.fillRect(field.x0, field.y0, field.w, field.d);
  g.globalCompositeOperation = 'lighter';
  const cls = n => streets.filter(s => s.c === n).map(s => s.p);
  strokeLines(g, cls(3), '#3a2408', .016); strokeLines(g, cls(2), '#70420f', .022); strokeLines(g, cls(1), '#9a5a16', .03); strokeLines(g, cls(0), '#c06a20', .034);
  for (const s of streets) {
    if (s.c > 3) continue;
    for (let i = 0; i < s.p.length; i++) if (rand() > .45) { g.fillStyle = '#ffd590'; g.fillRect(s.p[i][0], s.p[i][1], .007, .007); }
  }
  return c;
}

/* ---------- shaders ---------- */
const SHARED = {
  time: { value: 0 }, night: { value: 0 }, grow: { value: 0 },
  sunDir: { value: new THREE.Vector3(.4, .8, .3) },
  sunColor: { value: new THREE.Color() }, skyColor: { value: new THREE.Color() },
  groundColor: { value: new THREE.Color() }, fogColor: { value: new THREE.Color() },
  deep: { value: new THREE.Color() }, shallow: { value: new THREE.Color() },
  camDist: { value: 100 }, lens: { value: 0 }, real: { value: 1 },
};
const NOISE = `
  float hashN(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
  float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
    return mix(mix(hashN(i),hashN(i+vec2(1,0)),f.x), mix(hashN(i+vec2(0,1)),hashN(i+vec2(1,1)),f.x), f.y); }
  float cloudShade(vec2 p, float t){ vec2 q = p*0.16 + t*vec2(0.022,0.009);
    return 1.0 - 0.26*smoothstep(0.52, 0.82, vnoise(q) + 0.45*vnoise(q*2.7) - 0.18); }`;
const FOG = `
  uniform vec3 fogColor; uniform float camDist;
  vec3 haze(vec3 c, vec3 wp){ float d = distance(wp, cameraPosition);
    return mix(c, fogColor, smoothstep(camDist*1.25, camDist*3.6+20.0, d)); }`;

function texture(canvas, nearest, renderer) {
  const t = new THREE.CanvasTexture(canvas);
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (nearest) { t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.anisotropy = 1; }
  return t;
}

function terrainMaterial(maps, list, cityBox) {
  const tints = list.map(a => new THREE.Color(a.info.color));
  while (tints.length < 24) tints.push(new THREE.Color(0));
  return new THREE.ShaderMaterial({
    extensions: { derivatives: true },
    uniforms: {
      ...SHARED, paint: { value: maps.paint }, ids: { value: maps.ids }, mask: { value: maps.mask },
      lights: { value: maps.lights }, idTexel: { value: maps.texel }, tints: { value: tints },
      tintAmt: { value: 0 }, pickAmt: { value: cityBox ? 0.5 : 0.3 }, picked: { value: 0 }, hover: { value: 0 },
      hole: { value: cityBox || new THREE.Vector4() }, holeOn: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){ vUv = uv; vN = normal; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      uniform sampler2D paint, ids, mask, lights; uniform vec2 idTexel; uniform vec3 tints[24];
      uniform vec3 sunDir, sunColor, skyColor, groundColor; uniform float night, time, tintAmt, pickAmt, holeOn; uniform int lens; uniform int picked, hover; uniform vec4 hole;
      uniform float real; varying vec2 vUv; varying vec3 vN; varying vec3 vW; ${FOG} ${NOISE}
      int idAt(vec2 p){ return int(floor(texture2D(ids,p).r*255.0+0.5)); }
      void main(){
        if (texture2D(mask,vUv).r < 0.5) discard;
        if (holeOn > 0.5 && vW.x > hole.x && vW.x < hole.z && vW.z > hole.y && vW.z < hole.w) discard;
        vec3 col = texture2D(paint,vUv).rgb;
        if (lens == 1) {   // relief: colour by height, with 50 m contour lines
          float m = max(vW.y - 0.035, 0.0) / 2.2 * 1000.0;
          col = mix(vec3(.55,.74,.45), vec3(.86,.82,.48), smoothstep(10.0, 90.0, m));
          col = mix(col, vec3(.72,.48,.28), smoothstep(90.0, 320.0, m));
          col = mix(col, vec3(.96,.93,.88), smoothstep(380.0, 850.0, m));
          float c50 = abs(fract(m / 50.0 - 0.5) - 0.5) / max(fwidth(m / 50.0), 1e-4);
          col *= 1.0 - 0.28 * (1.0 - min(c50, 1.0)) * step(8.0, m);
        } else if (lens == 2) {   // quiet: faded paper so dots and lines stand out
          col = mix(vec3(dot(col, vec3(.3,.55,.15))), vec3(.93,.88,.76), 0.62);
        }
        int id = idAt(vUv);
        if (id > 0) {
          vec3 tint = tints[0];
          for (int i=0;i<24;i++) if (i == id-1) tint = tints[i];
          float lum = dot(col, vec3(.3,.55,.15));
          float amt = tintAmt;
          if (id == picked) amt = max(amt, pickAmt + 0.07*sin(time*2.4)); else if (picked > 0) amt *= 0.6;
          if (id == hover) amt = max(amt, 0.42);
          col = mix(col, tint * (0.55 + lum*0.75), amt);
          float edge = 0.0;
          if (idAt(vUv+vec2(idTexel.x,0.0)) != id || idAt(vUv-vec2(idTexel.x,0.0)) != id ||
              idAt(vUv+vec2(0.0,idTexel.y)) != id || idAt(vUv-vec2(0.0,idTexel.y)) != id) edge = 1.0;
          vec3 line = (id == picked || id == hover) ? vec3(1.0,0.97,0.86) : mix(tint, vec3(1.0,0.95,0.82), 0.55);
          col = mix(col, line, edge * max(min(amt*2.2,1.0), 0.16));
        }
        vec3 n = normalize(vN);
        float diff = max(dot(n, sunDir), 0.0);
        vec3 light = mix(groundColor, skyColor, n.y*0.5+0.5) + sunColor * diff;
        col *= light;
        col = mix(col, col*col*(3.0-2.0*col), 0.28 - 0.14*real);
        // grain up close, where the satellite pixels run out, and clouds passing over
        col *= 1.0 + (vnoise(vW.xz*240.0) + vnoise(vW.xz*610.0) - 1.0) * 0.13 * real * (1.0 - smoothstep(2.0, 8.0, camDist));
        col *= mix(cloudShade(vW.xz, time), 1.0, night) * (1.0 + 0.24 * real * (1.0 - night));
        vec3 glow = texture2D(lights,vUv).rgb;
        float twinkle = 0.88 + 0.12*sin(time*3.0 + vW.x*97.0 + vW.z*131.0);
        col += glow * night * 1.5 * twinkle;
        gl_FragColor = vec4(haze(col, vW), 1.0);
      }`,
  });
}

function terrainGeometry(f, step) {
  const nx = Math.floor((f.nx - 1) / step) + 1, ny = Math.floor((f.ny - 1) / step) + 1;
  const g = new THREE.PlaneGeometry(1, 1, nx - 1, ny - 1), p = g.attributes.position, uv = g.attributes.uv;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const u = i / (nx - 1), v = j / (ny - 1), x = f.x0 + u * f.w, z = f.y0 + v * f.d, k = j * nx + i;
    p.setXYZ(k, x, 0.035 + f.metres(x, z) / 1000 * VEX, z);
    uv.setXY(k, u, 1 - v);
  }
  g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
}

function waterMaterial(isleShore) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...SHARED, isle: { value: isleShore }, city: { value: isleShore }, cityOn: { value: 0 },
      isleBox: { value: new THREE.Vector4(ISLE.x0, ISLE.y0, ISLE.w, ISLE.d) },
      cityBox: { value: new THREE.Vector4(0, 0, 1, 1) },
    },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `
      uniform sampler2D isle, city; uniform vec4 isleBox, cityBox; uniform float time, night, cityOn;
      uniform vec3 deep, shallow, sunDir, sunColor; varying vec3 vW; ${FOG}
      float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      float waves(vec2 p){ return noise(p + vec2(time*.21, time*.13)) + .5*noise(p*2.3 - vec2(time*.34, -time*.19)) + .25*noise(p*5.1 + vec2(-time*.5, time*.41)); }
      void main(){
        vec2 p = vW.xz;
        vec2 iu = (p - isleBox.xy)/isleBox.zw, cu = (p - cityBox.xy)/cityBox.zw;
        float inIsle = step(0.0,iu.x)*step(iu.x,1.0)*step(0.0,iu.y)*step(iu.y,1.0);
        float near = texture2D(isle, vec2(iu.x,1.0-iu.y)).r * inIsle;
        // fade to the finer city shoreline without a visible seam at its edges
        vec2 rim = smoothstep(vec2(0.0), vec2(0.15), cu) * smoothstep(vec2(0.0), vec2(0.15), 1.0-cu);
        float fine = cityOn * rim.x * rim.y * (1.0 - smoothstep(14.0, 36.0, camDist));
        if (fine > 0.0) near = mix(near, texture2D(city, vec2(cu.x,1.0-cu.y)).r, fine);
        float scale = clamp(26.0/camDist, 0.22, 14.0);
        float e = 0.22;
        vec2 q = p*scale;
        float h = waves(q), hx = waves(q+vec2(e,0.0)), hz = waves(q+vec2(0.0,e));
        float rough = mix(0.55, 0.3, smoothstep(12.0, 90.0, camDist));
        vec3 n = normalize(vec3((h-hx)*rough, 0.32, (h-hz)*rough));
        vec3 col = mix(deep, shallow, smoothstep(0.0, 0.5, near));
        float silt = smoothstep(-8.0, 45.0, p.y) * smoothstep(20.0, -30.0, p.x);   // Orinoco outflow
        col = mix(col, vec3(.36,.47,.36)*(1.0-night*0.75), silt*0.5);
        col *= 0.9 + 0.2*h/1.75;
        vec3 view = normalize(cameraPosition - vW);
        float spec = pow(max(dot(reflect(-sunDir, n), view), 0.0), 90.0);
        col += sunColor * spec * mix(0.8, 0.22, smoothstep(12.0, 90.0, camDist));
        float fres = pow(1.0 - max(dot(n, view),0.0), 3.0);
        col = mix(col, fogColor, fres*0.35);
        float surf = smoothstep(0.16, 0.5, near);
        float band = smoothstep(0.62, 1.0, sin(near*46.0 - time*1.7 + noise(p*scale*2.0)*3.0));
        col = mix(col, vec3(0.93,0.98,0.95)*(1.0-night*0.6), band*surf*0.55);
        gl_FragColor = vec4(haze(col, vW), 1.0);
      }`,
  });
}

/* Buildings: one mesh, rising from the ground as you arrive. */
function buildingsMesh(t, skip) {
  const pos = [], nor = [], col = [], base = [], uvw = [];
  const tmp = new THREE.Color(), wall = new THREE.Color(), seen = new THREE.Color();
  const sample = satSampler(t);
  const push = (x, y, z, nx, ny, nz, c, by, u) => { pos.push(x, y, z); nor.push(nx, ny, nz); col.push(c.r, c.g, c.b); base.push(by); uvw.push(u); };
  for (const [hi, hm, packed] of t.data.buildings) {
    const ring = unpack(packed, 1000);
    let cx = 0, cz = 0; ring.forEach(p => { cx += p[0]; cz += p[1]; }); cx /= ring.length; cz /= ring.length;
    if (skip.some(s => (s.x - cx) ** 2 + (s.z - cz) ** 2 < s.r * s.r)) continue;
    const ys = ring.map(p => heightAt(p[0], p[1]));
    const low = Math.min(...ys) - .004, top = heightAt(cx, cz) + hm / 1000 * BEX;
    const roofs = t.hoods[hi].info.roof;
    tmp.set(roofs[(rand() * roofs.length) | 0]);
    if (hm > 30) wall.set(rand() > .5 ? '#9fc3d4' : '#d8e1e6'); else wall.set('#f6ecdc').lerp(tmp, .3);
    if (sample) tmp.lerp(sample(cx, cz, seen).multiplyScalar(1.18), .5);
    const pts = ring.map(p => new THREE.Vector2(p[0], p[1]));
    const cw = THREE.ShapeUtils.isClockWise(pts);
    let run = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      let dx = b[0] - a[0], dz = b[1] - a[1]; const len = Math.hypot(dx, dz) || 1;
      const nx = (cw ? -dz : dz) / len, nz = (cw ? dx : -dx) / len;
      const quad = [[a, low, run], [b, low, run + len], [b, top, run + len], [a, low, run], [b, top, run + len], [a, top, run]];
      if (cw) { [quad[1], quad[2]] = [quad[2], quad[1]]; [quad[4], quad[5]] = [quad[5], quad[4]]; }
      for (const [p, y, u] of quad) push(p[0], y, p[1], nx, 0, nz, wall, low, u);
      run += len;
    }
    if (hm < 12 && ring.length <= 6) {   // a hip roof: every wall slopes up to one point
      const reach = ring.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cz), 0) / ring.length;
      const apex = top + Math.min(.0035, reach * .45) * BEX;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const u = [a[0] - cx, top - apex, a[1] - cz], v = [b[0] - cx, top - apex, b[1] - cz];
        let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const l = Math.hypot(...n) * (n[1] < 0 ? -1 : 1) || 1; n = n.map(q => q / l);
        for (const [x, y, z] of [[cx, apex, cz], [b[0], top, b[1]], [a[0], top, a[1]]]) push(x, y, z, n[0], n[1], n[2], tmp, low, -1);
      }
    } else for (const tri of THREE.ShapeUtils.triangulateShape(pts, [])) {
      for (const k of tri) push(ring[k][0], top, ring[k][1], 0, 1, 0, tmp, low, -1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('tone', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('base', new THREE.Float32BufferAttribute(base, 1));
  g.setAttribute('run', new THREE.Float32BufferAttribute(uvw, 1));
  g.computeBoundingSphere();
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { ...SHARED },
    vertexShader: `
      attribute vec3 tone; attribute float base; attribute float run; uniform float grow;
      varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vRun; varying float vH;
      void main(){ vC = tone; vN = normal; vRun = run;
        vec3 p = position; float delay = fract(sin(base*913.7)*437.5)*0.4;
        float g = clamp((grow - delay)/0.6, 0.0, 1.0); g = 1.0 - pow(1.0-g, 3.0);
        vH = (p.y - base)*g; p.y = base + vH; vW = p;
        gl_Position = projectionMatrix*viewMatrix*vec4(p,1.0); }`,
    fragmentShader: `
      uniform vec3 sunDir, sunColor, skyColor, groundColor; uniform float night, time;
      varying vec3 vC; varying vec3 vN; varying vec3 vW; varying float vRun; varying float vH; ${FOG} ${NOISE}
      float hash(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*45758.5453); }
      void main(){
        vec3 n = normalize(vN);
        float diff = max(dot(n, sunDir), 0.0);
        vec3 col = vC * (mix(groundColor, skyColor, n.y*0.5+0.5) + sunColor*diff);
        col *= mix(cloudShade(vW.xz, time), 1.0, night);
        if (vRun >= 0.0) {
          col *= 0.8 + 0.2*smoothstep(0.0, 0.02, vH);
          vec2 cell = vec2(floor(vRun/0.0065), floor(vH/0.0062));
          vec2 f = vec2(fract(vRun/0.0065), fract(vH/0.0062));
          float win = step(0.25,f.x)*step(f.x,0.75)*step(0.28,f.y)*step(f.y,0.72);
          float fine = 1.0 - smoothstep(1.2, 3.2, camDist);
          col = mix(col, col*0.62, win*fine);
          float lit = step(0.55, hash(cell + floor(vW.xz*40.0)));
          col += vec3(1.0,0.74,0.36) * night * lit * mix(0.28, win*1.15, fine);
        } else {
          col += vec3(0.25,0.16,0.08)*night*0.25;
        }
        gl_FragColor = vec4(haze(col, vW), 1.0);
      }`,
  });
  return new THREE.Mesh(g, m);
}
