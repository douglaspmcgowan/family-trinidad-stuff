/* Exploring: place dots, hover cards, map styles, route and walking-reach tools, island layers. */
const CAT_INFO = {
  food: ['Food', '#e4572e'], night: ['Nightlife', '#8f5db7'], shop: ['Shops', '#ff5d8f'],
  culture: ['Culture', '#f2a900'], worship: ['Worship', '#8a6a4a'], school: ['Schools', '#2a9d8f'],
  health: ['Health', '#d62828'], sport: ['Sport', '#2f7de1'], nature: ['Parks', '#2e933c'],
  transport: ['Transport', '#10303a'], money: ['Banks', '#5c7c89'], civic: ['Public services', '#6d6875'],
  history: ['History', '#bc6c25'], stay: ['Hotels', '#c9184a'], industry: ['Industry', '#6c757d'],
  service: ['Services', '#3d5a80'],
};
/* How busy each kind of place usually is, by hour: [from, to, weight]. A typical pattern, not live data. */
const BUSY = {
  food: [[7, 10, .6], [11, 14, 1], [14, 17, .4], [17, 22, .85]], night: [[17, 20, .6], [20, 24, 1]],
  shop: [[9, 12, .8], [12, 16, 1], [16, 19, .6]], culture: [[10, 17, .5], [18, 22, .9]],
  worship: [[5, 8, .7], [8, 12, .5], [17, 20, .7]], school: [[7, 9, 1], [9, 14, .6], [14, 16, 1]],
  health: [[0, 24, .35], [8, 15, .9]], sport: [[5, 8, .8], [16, 21, 1]], nature: [[5, 8, .9], [8, 16, .3], [16, 19, 1]],
  transport: [[5, 9, 1], [9, 15, .5], [15, 19, 1], [19, 22, .4]], money: [[8, 14, 1]], civic: [[8, 16, .9]],
  history: [[9, 17, .5]], stay: [[0, 9, .7], [9, 18, .35], [18, 24, .8]], industry: [[0, 24, .5], [7, 16, .9]],
  service: [[8, 17, .8]],
};
const busyAt = (cat, h) => BUSY[cat].reduce((m, [a, b, w]) => (h >= a && h < b ? Math.max(m, w) : m), .08);

const POIS = TOWNS.flatMap(t => t.data.pois.map(([c, x, z, name, hood, blurb, when, source, unsure]) =>
  ({ cat: DATA.cats[c], x, z, name, hood: t.hoods[hood], town: t, blurb, when, source, unsure })));
const cats = new Set();          // categories the reader has switched on
let lens = 0, busyMode = false, tool = null, toolPts = [], toolGroup = null, dotsFocus = null, dayPlaying = false;

/* ---------- dots ---------- */
function makeDots(t) {
  const list = POIS.filter(p => p.town === t), n = list.length;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), c = new THREE.Color();
  list.forEach((p, i) => {
    pos.set([p.x, heightAt(p.x, p.z) + .012, p.z], i * 3);
    c.set(CAT_INFO[p.cat][1]).toArray(col, i * 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, vertexColors: true,
    uniforms: { dpr: { value: 1 }, glow: { value: 0 }, time: SHARED.time },
    vertexShader: `attribute float size; uniform float dpr, glow, time; varying vec3 vC; varying float vS;
      void main(){ vC = color; vS = size;
        gl_Position = projectionMatrix*viewMatrix*vec4(position,1.0);
        gl_PointSize = size*dpr*(1.0 + glow*0.12*sin(time*3.0 + position.x*40.0)); }`,
    fragmentShader: `uniform float glow; varying vec3 vC; varying float vS;
      void main(){ if (vS < 0.5) discard; float r = length(gl_PointCoord - 0.5)*2.0; if (r > 1.0) discard;
        float rim = smoothstep(0.58, 0.68, r);
        vec3 col = mix(vC, vec3(1.0,0.97,0.9), rim);
        float a = 1.0 - smoothstep(0.9, 1.0, r);
        if (glow > 0.5) { col = mix(vec3(1.0,0.95,0.75), vC, smoothstep(0.0,0.7,r)); a = pow(1.0 - r, 1.3); }
        gl_FragColor = vec4(col, a); }`,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false; pts.renderOrder = 5; pts.userData.list = list;
  return pts;
}
function refreshDots(t) {
  if (!t || !t.dots) return;
  const s = t.dots.geometry.attributes.size, base = PHONE ? 11 : 12;
  t.dots.userData.list.forEach((p, i) => {
    let v = 0;
    if (busyMode) { const b = busyAt(p.cat, hour); if (!cats.size || cats.has(p.cat)) v = b > .1 ? 6 + b * 24 : 0; }
    else if (cats.has(p.cat)) v = base + (p.blurb ? 3 : 0);
    if (dotsFocus === p) v = 24;
    p.shown = v > 0; s.array[i] = v;
  });
  s.needsUpdate = true;
  t.dots.material.uniforms.glow.value = busyMode ? 1 : 0;
}
const refreshAllDots = () => TOWNS.forEach(refreshDots);

function setCat(cat, on) {
  if (on === undefined) on = !cats.has(cat);
  cats[on ? 'add' : 'delete'](cat);
  refreshAllDots(); renderCats();
}
/* ---------- neighbourhoods by the numbers ---------- */
/* Worked out from the map's own data; the outlines are this map's, so the figures are guides. */
const statCache = new Map();
function statsOf(h) {
  if (statCache.has(h)) return statCache.get(h);
  const t = unpackTown(h.town);
  const km2 = h.rings.reduce((s, r) => s + Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2, 0);
  const inside = (x, z) => h.rings.some(r => inRing(x, z, r));
  const xs = h.rings.flat().map(p => p[0]), zs = h.rings.flat().map(p => p[1]), heights = [];
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += .06) for (let z = Math.min(...zs); z <= Math.max(...zs); z += .06) if (inside(x, z)) heights.push(t.field.metres(x, z));
  let street = 0;
  for (const s of t.streets) for (let i = 1; i < s.p.length; i++) {
    const [ax, az] = s.p[i - 1], [bx, bz] = s.p[i];
    if (inside((ax + bx) / 2, (az + bz) / 2)) street += Math.hypot(bx - ax, bz - az);
  }
  const mine = POIS.filter(p => p.hood === h);
  const sea = Math.min(...t.coast.flat().map(p => Math.hypot(p[0] - h.c[0], p[1] - h.c[1])));
  const out = {
    km2, places: mine.length, density: mine.length / Math.max(.05, km2), street, sea,
    food: mine.filter(p => p.cat === 'food' || p.cat === 'night').length,
    low: heights.length ? Math.min(...heights) : 0, high: heights.length ? Math.max(...heights) : 0,
    height: heights.length ? heights.reduce((a, b) => a + b, 0) / heights.length : 0,
  };
  statCache.set(h, out);
  return out;
}
const chosen = h => POIS.filter(p => p.hood === h && (!cats.size || cats.has(p.cat))).length;
const METRICS = {
  count: ['Places', chosen, v => String(v)],
  density: ['Places per km\u00b2', h => statsOf(h).density, v => String(Math.round(v))],
  food: ['Food and nightlife spots', h => statsOf(h).food, v => String(v)],
  height: ['Height above sea', h => statsOf(h).height, v => Math.round(v) + ' m'],
  street: ['Street length', h => statsOf(h).street, v => v.toFixed(v < 10 ? 1 : 0) + ' km'],
  km2: ['Size', h => statsOf(h).km2, v => v.toFixed(v < 10 ? 1 : 0) + ' km\u00b2'],
};
const RAMP = ['#fff3c4', '#fdbf6f', '#f4733f', '#c2244a', '#5c1a6b'];
function rampAt(k) {
  const at = Math.min(.999, Math.max(0, k)) * (RAMP.length - 1), i = at | 0;
  return new THREE.Color(RAMP[i]).lerp(new THREE.Color(RAMP[i + 1]), at - i);
}
let metric = null;
/* Writes the chosen figure on every neighbourhood name and colours the ground by it, town by town. */
function paintMetric() {
  const legend = $('#legend');
  labels.forEach(l => { if (l.kind === 'hood') { delete l.b.dataset.n; l.b.style.setProperty('--c', HOOD_LIST[l.next.i].info.color); l.w = 0; } });
  legend.hidden = !metric;
  for (const t of TOWNS) {
    const values = metric ? t.hoods.map(METRICS[metric][1]) : [], lo = Math.min(...values), hi = Math.max(...values);
    const colours = t.hoods.map((h, i) => (metric ? rampAt((values[i] - lo) / (hi - lo || 1)) : new THREE.Color(h.info.color)));
    if (t.mat) colours.forEach((c, i) => t.mat.uniforms.tints.value[i].copy(c));
    if (!metric) continue;
    labels.forEach(l => {
      if (l.kind !== 'hood' || HOOD_LIST[l.next.i].town !== t) return;
      const i = HOOD_LIST[l.next.i].local;
      l.b.dataset.n = METRICS[metric][2](values[i]); l.b.style.setProperty('--c', '#' + colours[i].getHexString());
    });
    if (t === activeTown) {
      legend.querySelector('b').textContent = METRICS[metric][0];
      const [a, b] = legend.querySelectorAll('span'); a.textContent = METRICS[metric][2](lo); b.textContent = METRICS[metric][2](hi);
    }
  }
}
function setMetric(next) {
  metric = next; paintMetric(); layout();
  document.querySelectorAll('[data-metric]').forEach(b => b.setAttribute('aria-pressed', b.dataset.metric === metric));
}
function metricButtons() {
  const wrap = el('div', 'opts');
  Object.entries(METRICS).forEach(([id, [name]]) => {
    const b = el('button', 'opt', name); b.type = 'button'; b.dataset.metric = id; b.setAttribute('aria-pressed', metric === id);
    b.onclick = () => setMetric(metric === id ? null : id);
    wrap.appendChild(b);
  });
  return wrap;
}
function rankTable(t) {
  const table = el('table', 'compare rank', '<thead><tr><th>Neighbourhood</th><th>km\u00b2</th><th>Places</th><th>Per km\u00b2</th><th>Height</th></tr></thead>');
  const body = el('tbody');
  [...t.hoods].sort((a, b) => statsOf(b).places - statsOf(a).places).forEach(h => {
    const s = statsOf(h), tr = el('tr', null, `<th><button type="button">${h.info.name}</button></th><td>${s.km2.toFixed(1)}</td><td>${s.places}</td><td>${Math.round(s.density)}</td><td>${Math.round(s.height)} m</td>`);
    tr.querySelector('button').onclick = () => { stopTour(); select({ type: 'hood', i: HOOD_LIST.indexOf(h) }); };
    body.appendChild(tr);
  });
  table.appendChild(body);
  return table;
}
/* The figures for one neighbourhood, each with its place among the others in the town. */
function glance(h) {
  const s = statsOf(h), all = h.town.hoods.map(statsOf), body = $('#panel-body');
  const rank = k => `${1 + all.filter(o => o[k] > s[k]).length} of ${all.length}`;
  const tile = (value, name, k) => `<div style="--k:${Math.max(.03, s[k] / Math.max(...all.map(o => o[k]), 1e-9))}"><dt>${name}</dt><dd>${value}</dd><small>${rank(k)}</small></div>`;
  body.appendChild(el('h3', null, 'At a glance'));
  body.appendChild(el('dl', 'glance', tile(METRICS.km2[2](s.km2), 'Size', 'km2') + tile(s.places, 'Places', 'places') +
    tile(Math.round(s.density), 'Per km\u00b2', 'density') + tile(s.food, 'Food and nightlife', 'food') +
    tile(METRICS.street[2](s.street), 'Streets', 'street') + tile(Math.round(s.height) + ' m', 'Average height', 'height')));
  body.appendChild(el('p', 'note', `Ground from ${Math.round(s.low)} to ${Math.round(s.high)} m. The centre is ${s.sea < 1 ? Math.round(s.sea * 1000) + ' m' : s.sea.toFixed(1) + ' km'} from the shore. Ranked against the other neighbourhoods here.`));
}

function renderCats() {
  if (metric === 'count') paintMetric();
  const bar = $('#cats'); if (!bar) return;
  if (!bar.childElementCount) {
    const all = el('button', 'cat all', 'All'); all.type = 'button';
    all.onclick = () => { const on = cats.size < DATA.cats.length; DATA.cats.forEach(c => cats[on ? 'add' : 'delete'](c)); refreshAllDots(); renderCats(); };
    bar.appendChild(all);
    DATA.cats.forEach(c => {
      const b = el('button', 'cat', CAT_INFO[c][0]); b.type = 'button'; b.dataset.cat = c;
      b.style.setProperty('--c', CAT_INFO[c][1]); b.onclick = () => setCat(c); bar.appendChild(b);
    });
  }
  bar.querySelectorAll('[data-cat]').forEach(b => b.setAttribute('aria-pressed', cats.has(b.dataset.cat)));
  bar.querySelector('.all').setAttribute('aria-pressed', cats.size === DATA.cats.length);
}

/* ---------- finding what is under the pointer ---------- */
const hv = new THREE.Vector3();
function screenOf(x, y, z) {
  hv.set(x, y, z).project(camera);
  return hv.z < 1 ? [(hv.x + 1) / 2 * W, (1 - hv.y) / 2 * H] : null;
}
function poiAt(px, py, radius) {
  const t = activeTown; if (!t || !t.dots || view.d > 12) return null;
  let best = null, bd = radius * radius;
  for (const p of t.dots.userData.list) {
    if (!p.shown) continue;
    const s = screenOf(p.x, heightAt(p.x, p.z) + .012, p.z);
    if (!s) continue;
    const d = (s[0] - px) ** 2 + (s[1] - py) ** 2;
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}
function streetAt(px, py, radius) {
  const t = activeTown; if (!t || view.d > 4) return null;
  const g = groundHit(px, py); if (!g) return null;
  const km = radius * view.d * fit() * 2 * Math.tan(camera.fov * Math.PI / 360) / H;
  let best = null, bd = km * km;
  for (const s of t.streets) {
    if (!s.name) continue;
    for (let i = 1; i < s.p.length; i++) {
      const [ax, az] = s.p[i - 1], [bx, bz] = s.p[i], dx = bx - ax, dz = bz - az;
      const k = clamp(((g[0] - ax) * dx + (g[1] - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const d = (g[0] - ax - dx * k) ** 2 + (g[1] - az - dz * k) ** 2;
      if (d < bd) { bd = d; best = s; }
    }
  }
  return best;
}

/* ---------- hover card ---------- */
const escapeHTML = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function countBy(list) {
  const n = {}; list.forEach(p => { n[p.cat] = (n[p.cat] || 0) + 1; });
  return Object.entries(n).sort((a, b) => b[1] - a[1]);
}
function describe(thing) {
  if (!thing) return null;
  if (thing.poi) {
    const p = thing.poi;
    return { kicker: CAT_INFO[p.cat][0] + ' \u00b7 ' + p.hood.info.name, title: p.name, text: p.blurb || '', color: CAT_INFO[p.cat][1] };
  }
  if (thing.street) return { kicker: ['Highway', 'Main road', 'Connector', 'Street'][thing.street.c] || 'Path', title: thing.street.name, text: '', color: '#7b6a55' };
  if (thing.tip) return thing.tip;
  const n = thing.next;
  if (n.type === 'region') { const r = REGION_LIST[n.i]; return { kicker: r.info.tag, title: r.name, text: r.info.mood, color: r.info.color }; }
  if (n.type === 'hood') {
    const h = HOOD_LIST[n.i];
    const top = countBy(POIS.filter(p => p.hood === h)).slice(0, 3).map(([c, k]) => `${k} ${CAT_INFO[c][0].toLowerCase()}`).join(' \u00b7 ');
    return { kicker: h.info.tag, title: h.info.name, text: h.info.mood, foot: top && 'Mapped here: ' + top, color: h.info.color };
  }
  if (n.type === 'city') { const i = TOWN_INFO[n.town]; return { kicker: i.kicker, title: i.name, text: i.mood, color: i.color }; }
  if (n.type === 'landmark') return { kicker: 'Landmark', title: n.item.name, text: n.item.text, color: '#10303a' };
  if (n.type === 'sight') return { kicker: 'Sight', title: n.item.name, text: n.item.text, color: '#d81f33' };
  return null;
}
let tipKey = '';
function showTip(thing, px, py) {
  const tip = $('#tip'), d = describe(thing);
  if (!d) { tip.classList.remove('on'); tipKey = ''; return; }
  if (d.title !== tipKey) {
    tipKey = d.title;
    const text = d.text && d.text.length > 130 ? d.text.slice(0, 127).replace(/\s+\S*$/, '') + '\u2026' : d.text;
    tip.innerHTML = `<small>${escapeHTML(d.kicker)}</small><b>${escapeHTML(d.title)}</b>${text ? `<p>${escapeHTML(text)}</p>` : ''}${d.foot ? `<em>${escapeHTML(d.foot)}</em>` : ''}`;
    tip.style.setProperty('--c', d.color || '#10303a');
  }
  const w = tip.offsetWidth, h = tip.offsetHeight;
  const x = px + 16 + w > W ? px - w - 16 : px + 16, y = py + 18 + h > H ? py - h - 14 : py + 18;
  tip.style.transform = `translate(${Math.max(6, x)}px,${Math.max(6, y)}px)`;
  tip.classList.add('on');
}
const hideTip = () => showTip(null);
function thingAt(px, py, radius) {
  const poi = poiAt(px, py, radius);
  if (poi) return { poi };
  const street = streetAt(px, py, radius * .7);
  if (street) return { street };
  const next = areaAt(px, py);
  return next ? { next } : null;
}

/* ---------- ribbons draped on the ground ---------- */
function ribbon(segments, width, lift) {
  // segments: [ax, az, bx, bz, colour]
  const pos = [], col = [], c = new THREE.Color();
  for (const [ax, az, bx, bz, color] of segments) {
    const len = Math.hypot(bx - ax, bz - az); if (!len) continue;
    const steps = Math.max(1, Math.ceil(len / Math.max(.02, width * 6)));
    const ox = -(bz - az) / len * width, oz = (bx - ax) / len * width, ex = (bx - ax) / len * width * .7, ez = (bz - az) / len * width * .7;
    c.set(color);
    for (let k = 0; k < steps; k++) {
      const x0 = ax + (bx - ax) * k / steps - ex, z0 = az + (bz - az) * k / steps - ez;
      const x1 = ax + (bx - ax) * (k + 1) / steps + ex, z1 = az + (bz - az) * (k + 1) / steps + ez;
      const y0 = heightAt(x0, z0) + lift, y1 = heightAt(x1, z1) + lift;
      for (const [x, y, z] of [[x0 + ox, y0, z0 + oz], [x1 - ox, y1, z1 - oz], [x0 - ox, y0, z0 - oz], [x0 + ox, y0, z0 + oz], [x1 + ox, y1, z1 + oz], [x1 - ox, y1, z1 - oz]]) {
        pos.push(x, y, z); col.push(c.r, c.g, c.b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: .93 }));
  mesh.frustumCulled = false; mesh.renderOrder = 4;
  return mesh;
}
function drop(group) {
  if (!group) return;
  scene.remove(group);
  group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
}

/* ---------- streets as a network: route between two points, reach on foot ---------- */
const SPEED = { walk: [4.8, 4.8, 4.8, 4.8, 4.8, 4.2], drive: [60, 38, 30, 22, 12, 0] };   // km/h, rough estimates
function graphOf(t) {
  if (t.graph) return t.graph;
  const ids = new Map(), at = [], out = [];
  const node = ([x, z]) => {
    const k = Math.round(x * 1000) + ',' + Math.round(z * 1000);
    let i = ids.get(k);
    if (i === undefined) { i = at.length; ids.set(k, i); at.push([x, z]); out.push([]); }
    return i;
  };
  for (const s of t.streets) for (let k = 1; k < s.p.length; k++) {
    const a = node(s.p[k - 1]), b = node(s.p[k]), len = Math.hypot(at[b][0] - at[a][0], at[b][1] - at[a][1]);
    out[a].push([b, len, s.c]); out[b].push([a, len, s.c]);
  }
  // keep the main connected network so a start point never lands on an island of path
  const comp = new Int32Array(at.length).fill(-1); let best = 0, bestN = 0;
  for (let i = 0, id = 0; i < at.length; i++) {
    if (comp[i] >= 0) continue;
    const stack = [i]; comp[i] = id; let n = 0;
    while (stack.length) { const u = stack.pop(); n++; for (const [v] of out[u]) if (comp[v] < 0) { comp[v] = id; stack.push(v); } }
    if (n > bestN) { bestN = n; best = id; }
    id++;
  }
  return (t.graph = { at, out, main: i => comp[i] === best });
}
function nearestNode(g, x, z) {
  let best = -1, bd = .25 * .25;
  g.at.forEach(([a, b], i) => { const d = (a - x) ** 2 + (b - z) ** 2; if (d < bd && g.main(i)) { bd = d; best = i; } });
  return best;
}
function shortest(g, start, mode, limit) {
  const time = new Float64Array(g.at.length).fill(Infinity), prev = new Int32Array(g.at.length).fill(-1), heap = [[0, start]];
  time[start] = 0;
  const up = i => { while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const down = () => { let i = 0; for (;;) { let m = 2 * i + 1; if (m >= heap.length) break; if (m + 1 < heap.length && heap[m + 1][0] < heap[m][0]) m++; if (heap[i][0] <= heap[m][0]) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; } };
  while (heap.length) {
    const [d, u] = heap[0], last = heap.pop();
    if (heap.length) { heap[0] = last; down(); }
    if (d > time[u] || d > limit) continue;
    for (const [v, len, c] of g.out[u]) {
      const sp = SPEED[mode][c]; if (!sp) continue;
      const nd = d + len / sp * 60;
      if (nd < time[v]) { time[v] = nd; prev[v] = u; heap.push([nd, v]); up(heap.length - 1); }
    }
  }
  return { time, prev };
}
const widthNow = () => clamp(view.d * .0026, .0035, .03);
function marker(x, z, color) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(widthNow() * 2.6, 14, 10), new THREE.MeshBasicMaterial({ color, depthTest: false }));
  m.position.set(x, heightAt(x, z) + .02, z); m.renderOrder = 6; return m;
}
function say(html) { const c = $('#toolbar'); c.hidden = !html; if (html) $('#toolmsg').innerHTML = html; }
function setTool(next) {
  tool = next; toolPts = []; drop(toolGroup); toolGroup = null;
  document.body.classList.toggle('tooling', !!tool);
  say(!tool ? '' : !activeTown ? 'Open one of the three towns first, then tap the streets.' :
    tool === 'route' ? 'Tap where you start.' : 'Tap a spot to see how far you can walk from it.');
  layout();
}
function toolClick(px, py) {
  if (!tool) return false;
  const t = activeTown, hit = t && groundHit(px, py);
  if (!t || !hit) { say('Open one of the three towns first, then tap the streets.'); return true; }
  const g = graphOf(t), n = nearestNode(g, ...hit);
  if (n < 0) { say('No mapped street close to that spot. Try nearer a road.'); return true; }
  if (tool === 'reach') {
    drop(toolGroup); toolGroup = new THREE.Group();
    const { time } = shortest(g, n, 'walk', 15), segs = [], w = widthNow() * .75;
    let km = 0;
    g.out.forEach((list, a) => list.forEach(([b, len]) => {
      if (a > b) return;
      const m = Math.max(time[a], time[b]); if (m > 15) return;
      km += len;
      segs.push([...g.at[a], ...g.at[b], m <= 5 ? '#d81f33' : m <= 10 ? '#f08a00' : '#7b3fc4']);
    }));
    toolGroup.add(ribbon(segs, w, .006), marker(...g.at[n], '#10303a'));
    scene.add(toolGroup);
    say(`<b>On foot from here</b><span class="key" style="--c:#d81f33">5 min</span><span class="key" style="--c:#f08a00">10 min</span><span class="key" style="--c:#7b3fc4">15 min</span><br>${km.toFixed(1)} km of streets within 15 minutes. Flat-ground estimate; hills take longer.`);
    return true;
  }
  if (toolPts.length !== 1 || toolPts[0].town !== t) {
    drop(toolGroup); toolGroup = new THREE.Group(); toolGroup.add(marker(...g.at[n], '#10303a')); scene.add(toolGroup);
    toolPts = [{ n, town: t }];
    say('Now tap where you are going.');
    return true;
  }
  const from = toolPts[0].n;
  toolPts = [];
  const results = ['walk', 'drive'].map(mode => {
    const { time, prev } = shortest(g, from, mode, Infinity);
    if (!isFinite(time[n])) return null;
    const path = []; for (let u = n; u >= 0; u = prev[u]) path.push(g.at[u]);
    let km = 0; for (let i = 1; i < path.length; i++) km += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
    return { path, km, min: time[n] };
  });
  const [walk, drive] = results;
  if (!walk) { say('No mapped way between those two spots. Tap a new start.'); return true; }
  const segs = walk.path.slice(1).map((p, i) => [...walk.path[i], ...p, '#d81f33']);
  toolGroup.add(ribbon(segs, widthNow(), .008), marker(...g.at[n], '#d81f33')); scene.add(toolGroup);
  say(`<b>${walk.km.toFixed(2)} km</b> \u00b7 about ${Math.max(1, Math.round(walk.min))} min on foot` +
    (drive ? ` \u00b7 ${Math.max(1, Math.round(drive.min))} min by car without traffic` : '') +
    '<br>Estimated from mapped streets; one-way rules are not included. Tap to start again.');
  return true;
}

/* ---------- island layers ---------- */
const INFRA = DATA.island.infra;
const LAYERS = {
  ferries: { name: 'Ferry and water taxi routes', color: '#ffffff', lines: () => INFRA.ferries },
  pipelines: { name: 'Mapped pipelines', color: '#ff9f1c', lines: () => INFRA.pipelines },
  power: { name: 'Power lines', color: '#ffe14d', lines: () => INFRA.power },
  industry: { name: 'Industrial land', color: '#7b2cbf', lines: () => INFRA.industry },
  facilities: { name: 'Hospitals, campuses, terminals', color: '#d81f33', points: () => INFRA.facilities },
};
const layerOn = {};
const FACILITY = { hospital: ['H', 'Hospital'], university: ['U', 'University'], ferry_terminal: ['F', 'Ferry terminal'], bus_station: ['B', 'Bus station'], power: ['\u26a1', 'Power plant'] };
function setLayer(id, on) {
  const layer = LAYERS[id], prev = layerOn[id];
  if (prev) { drop(prev.group); (prev.labels || []).forEach(l => { l.b.remove(); labels.splice(labels.indexOf(l), 1); }); delete layerOn[id]; }
  if (!on) return;
  const rec = (layerOn[id] = {});
  if (layer.lines) {
    const segs = [];
    for (const packed of layer.lines()) {
      const p = unpack(packed, 100);
      for (let i = 1; i < p.length; i++) segs.push([...p[i - 1], ...p[i], layer.color]);
    }
    rec.group = ribbon(segs, .22, .12); scene.add(rec.group);
  } else {
    const before = labels.length;
    layer.points().forEach(([kind, name, x, z]) => {
      const [icon, what] = FACILITY[kind];
      label('sight fac', `<i>${icon}</i>`, x, z, 0, 160, 8, () => showTip({ tip: { kicker: what, title: name, text: '', color: '#d81f33' } }, W / 2, H / 3), null, .3);
      labels[labels.length - 1].tip = { kicker: what, title: name, text: '', color: '#d81f33' };
    });
    rec.labels = labels.slice(before);
    labels.sort((a, b) => b.prio - a.prio);
  }
}

/* ---------- small overview map ---------- */
function makeMini() {
  const box = $('#mini');
  box.innerHTML = `<svg viewBox="${ISLE.x0} ${ISLE.y0} ${ISLE.w} ${ISLE.d}">${COAST.map(r => `<path d="M${r.filter((_, i) => i % 3 === 0).map(p => p.join(' ')).join('L')}Z"/>`).join('')}<circle id="minidot" r="2.6"/></svg>`;
  box.onclick = e => {
    const svg = box.querySelector('svg'), p = svg.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    const q = p.matrixTransform(svg.getScreenCTM().inverse());
    stopTour(); fly({ x: q.x, z: q.y });
  };
}
function updateMini() {
  const dot = $('#minidot'); if (!dot) return;
  dot.setAttribute('cx', view.x.toFixed(1)); dot.setAttribute('cy', view.z.toFixed(1));
  dot.setAttribute('r', clamp(view.d * .25, 2, 16).toFixed(1));
}

/* ---------- saved views ---------- */
const SAVE_KEY = 'trinidad-views';
let savedViews = (() => { try { return JSON.parse(localStorage.getItem(SAVE_KEY)) || []; } catch (e) { return []; } })();
function keepViews() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(savedViews)); } catch (e) { /* storage blocked: kept for this visit */ } }

/* ---------- the "Layers" sheet ---------- */
function renderLayers() {
  const box = $('#layers-body'); box.innerHTML = '';
  const group = title => { box.appendChild(el('h3', null, title)); const d = el('div', 'opts'); box.appendChild(d); return d; };
  const opt = (wrap, text, pressed, fn, color) => {
    const b = el('button', 'opt', escapeHTML(text)); b.type = 'button'; b.setAttribute('aria-pressed', pressed);
    if (color) b.style.setProperty('--c', color);
    b.onclick = () => { fn(); renderLayers(); }; wrap.appendChild(b); return b;
  };
  box.appendChild(el('h3', null, 'Colour and number each neighbourhood by'));
  const figures = metricButtons(); figures.addEventListener('click', () => renderLayers()); box.appendChild(figures);
  const styles = group('Map style');
  [['Satellite', 0, true], ['Land cover', 0, true, true], ['Painted', 0, false], ['Relief', 1], ['Quiet paper', 2]].forEach(([n, i, ground, land = false]) =>
    opt(styles, n, !busyMode && lens === i && (ground === undefined || (real === ground && cover === land)), () => { setBusy(false); setLens(i); if (ground !== undefined) setGround(ground, land); renderPanel(); }));
  if (cover) box.appendChild(el('ul', 'groundkey', LAND_KEY.map(([n, c]) => `<li style="--c:${c}">${n}</li>`).join('')));
  opt(styles, 'Busy by the hour', busyMode, () => { setBusy(!busyMode); });
  if (busyMode) {
    opt(styles, dayPlaying ? 'Pause the day' : '\u25b6 Play a day', dayPlaying, () => { dayPlaying = !dayPlaying; targetHour = null; });
    box.appendChild(el('p', 'note', 'Glows show when each kind of place is usually busy. A typical pattern, not live crowds. Drag the clock to scrub.'));
  }
  const show = group('Show');
  opt(show, 'Area colours and edges', showAreas, () => { showAreas = !showAreas; });
  opt(show, 'Place dots (all kinds)', cats.size === DATA.cats.length, () => $('#cats .all').click());
  Object.entries(LAYERS).forEach(([id, l]) => opt(show, l.name, !!layerOn[id], () => { setLayer(id, !layerOn[id]); if (!activeTown) return; select({ type: 'island' }); }, l.color));
  const tools = group('Tools');
  opt(tools, 'Route between two points', tool === 'route', () => { setTool(tool === 'route' ? null : 'route'); $('#layers').hidden = true; });
  opt(tools, 'How far can I walk?', tool === 'reach', () => { setTool(tool === 'reach' ? null : 'reach'); $('#layers').hidden = true; });
  const views = group('Saved views');
  opt(views, '+ Save this view', false, () => {
    savedViews.push({ name: $('#panel-title').textContent, view: { ...view } });
    savedViews = savedViews.slice(-8); keepViews();
  });
  savedViews.forEach((v, i) => {
    opt(views, v.name, false, () => { $('#layers').hidden = true; fly({ ...v.view }); });
    const x = opt(views, '\u00d7', false, () => { savedViews.splice(i, 1); keepViews(); });
    x.setAttribute('aria-label', 'Forget ' + v.name); x.classList.add('forget');
  });
}
function setLens(i) { lens = i; SHARED.lens.value = i; }
function setBusy(on) {
  busyMode = on; dayPlaying = false;
  setLens(on ? 2 : 0);
  refreshAllDots();
}
