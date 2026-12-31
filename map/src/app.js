/* Camera, input, labels, panels and the render loop. */
const $ = s => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;

const view = { x: 0, z: 0, d: 420, yaw: -.6, pitch: 1.3 };
let flight = null, velocity = { x: 0, z: 0 }, hour = 9, targetHour = null;
let sel = { type: 'island' }, hoverId = 0, activeFlow = null, flowGroup = null, tour = null, showAreas = true, still = false;
let renderer, scene, camera, sun, hemi, isleMat, waterMat, activeTown = null, lmSkip = null, W = 1, H = 1, pad = { r: 0, b: 0 };
const movers = [], labels = [];

/* ---------- views ---------- */
const HOME = () => ({ x: W < H ? -16 : -4, z: 2, d: W < H ? 205 : 148, yaw: 0, pitch: 1.0 });
const townView = key => { const v = TOWN_INFO[key].view, [x, z] = toXZ(v.lat, v.lon); return { x, z, d: v.d, yaw: v.yaw, pitch: v.pitch }; };
const townOfRegion = i => Object.keys(TOWN_INFO).find(k => TOWN_INFO[k].region === REGION_LIST[i].info.key);
function fit() {
  // narrow free space needs the camera further back
  const aspect = (W - pad.r) / Math.max(1, H - pad.b);
  return clamp(Math.pow(1.35 / aspect, .86), .9, 2.8);
}
function fly(to, ms) {
  const from = { ...view };
  const end = { ...from, ...to };
  end.yaw = from.yaw + Math.atan2(Math.sin(end.yaw - from.yaw), Math.cos(end.yaw - from.yaw));
  const span = Math.hypot(end.x - from.x, end.z - from.z);
  const lift = Math.max(0, Math.log(Math.max(.1, span * .9)) - Math.max(Math.log(from.d), Math.log(end.d)));
  const dur = CALM ? 1 : ms || clamp(1100 + Math.abs(Math.log(end.d / from.d)) * 420 + span * 7, 900, 3600);
  flight = { from, end, lift, dur, t: 0 };
  velocity.x = velocity.z = 0; glide = null;
}
function stepFlight(dt) {
  if (!flight) return;
  flight.t = Math.min(1, flight.t + dt * 1000 / flight.dur);
  const t = flight.t, e = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2, { from, end } = flight;
  for (const k of ['x', 'z', 'yaw', 'pitch']) view[k] = from[k] + (end[k] - from[k]) * e;
  view.d = Math.exp(Math.log(from.d) + (Math.log(end.d) - Math.log(from.d)) * e + Math.sin(Math.PI * e) * flight.lift);
  if (t >= 1) flight = null;
}
function frameRings(rings, extra) {
  const pts = rings.flat(), xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, d: Math.max(x1 - x0, (z1 - z0) * 1.4) * (extra || 1.5) };
}
function level() {
  const inCity = !!townAt(view.x, view.z);
  if (inCity && view.d < 1.6) return 2;
  if (inCity && view.d < 20) return 1;
  return 0;
}

/* ---------- projection and picking ---------- */
const v3 = new THREE.Vector3();
function placeCamera() {
  const d = view.d * fit(), ty = view.x === undefined ? 0 : heightAt(view.x, view.z) * .7;
  const c = Math.cos(view.pitch);
  camera.position.set(view.x + Math.sin(view.yaw) * c * d, ty + Math.sin(view.pitch) * d, view.z + Math.cos(view.yaw) * c * d);
  const floor = heightAt(camera.position.x, camera.position.z) + .12 * Math.min(1, view.d);
  if (camera.position.y < floor) camera.position.y = floor;
  camera.lookAt(view.x, ty, view.z);
  camera.near = Math.max(.01, d * .03); camera.far = d * 6 + 2400;
  camera.setViewOffset(W, H, pad.r / 2, pad.b / 2, W, H);
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  SHARED.camDist.value = d;
}
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function rayAt(px, py) { ndc.set(px / W * 2 - 1, -(py / H) * 2 + 1); ray.setFromCamera(ndc, camera); return ray.ray; }
function planeHit(px, py, y) {
  const r = rayAt(px, py), t = (y - r.origin.y) / r.direction.y;
  return t > 0 && isFinite(t) ? [r.origin.x + r.direction.x * t, r.origin.z + r.direction.z * t] : null;
}
function groundHit(px, py) {
  const r = rayAt(px, py);
  let t = 0;
  for (let i = 0; i < 400; i++) {
    const x = r.origin.x + r.direction.x * t, y = r.origin.y + r.direction.y * t, z = r.origin.z + r.direction.z * t;
    const gap = y - heightAt(x, z);
    if (gap < .004) return [x, z];
    t += Math.max(.003, gap * .45);
    if (t > 2000 || (y < 0 && r.direction.y < 0)) return [x, z];
  }
  return null;
}
function areaAt(px, py) {
  const p = groundHit(px, py);
  if (!p) return null;
  const t = level() > 0 && townAt(...p);
  if (t) { const i = findArea(t.hoods, ...p); if (i >= 0) return { type: 'hood', i: HOOD_LIST.indexOf(t.hoods[i]) }; }
  const i = findArea(REGION_LIST, ...p);
  return i >= 0 && level() === 0 ? { type: 'region', i } : null;
}

/* ---------- saved places (kept in this browser only) ---------- */
const PLACES_KEY = 'trinidad-places';
const placeId = p => `${p.town.key}:${p.x}:${p.z}:${p.name}`;
let savedPlaces = (() => { try { return JSON.parse(localStorage.getItem(PLACES_KEY)) || []; } catch (e) { return []; } })();
function toggleSaved(p) {
  const id = placeId(p);
  savedPlaces = savedPlaces.includes(id) ? savedPlaces.filter(o => o !== id) : [...savedPlaces, id];
  try { localStorage.setItem(PLACES_KEY, JSON.stringify(savedPlaces)); } catch (e) { /* storage blocked: kept for this visit */ }
}
const savedList = () => savedPlaces.map(id => POIS.find(p => placeId(p) === id)).filter(Boolean);
// The list as plain text, to paste into a message: a shared page cannot read a link back.
const listText = list => 'My Trinidad places\n' + list.map(p => `- ${p.name} (${CAT_INFO[p.cat][0]}, ${p.hood.info.name}, ${TOWN_INFO[p.town.key].name})`).join('\n');
// What a neighbourhood has more of than its town does, from the listings.
function knownFor(h) {
  const mine = POIS.filter(p => p.hood === h), town = POIS.filter(p => p.town === h.town);
  return countBy(mine).filter(([, n]) => n >= 4)
    .map(([c, n]) => [c, n, n / mine.length / (town.filter(p => p.cat === c).length / town.length)])
    .filter(o => o[2] >= 1.3).sort((a, b) => b[2] - a[2]).slice(0, 3);
}

/* ---------- selection and panel ---------- */
const hoodIndex = id => HOOD_LIST.findIndex(h => h.id === id);
function select(next, noFly) {
  sel = next;
  if (next.type === 'island' && !noFly) fly(HOME());
  if (next.type === 'city') { next.town = next.town || 'pos'; if (!noFly) fly(townView(next.town)); }
  if (next.type === 'region' && !noFly) {
    const r = REGION_LIST[next.i], town = townOfRegion(next.i);
    if (town === 'pos') fly(townView('pos')); else fly({ ...frameRings(r.rings, 1.5), pitch: .8, yaw: 0 });
  }
  if (next.type === 'hood' && !noFly) {
    const h = HOOD_LIST[next.i], f = frameRings(h.rings, 1.7);
    fly({ ...f, d: clamp(f.d, 1.2, 4), pitch: .66, yaw: view.yaw });
  }
  if (next.type === 'poi') {
    dotsFocus = next.item; refreshAllDots();
    if (!noFly) fly({ x: next.item.x, z: next.item.z, d: Math.min(view.d, .9), pitch: .9, yaw: view.yaw });
  } else if (dotsFocus) { dotsFocus = null; refreshAllDots(); }
  if ((next.type === 'landmark' || next.type === 'sight') && !noFly) {
    const s = next.item;
    fly({ x: s.x, z: s.z, d: next.type === 'landmark' ? (s.id === 'savannah' ? 2 : .75) : 9, pitch: next.type === 'landmark' ? .92 : .55, yaw: view.yaw + .4 });
  }
  if (next.type !== 'flows') clearFlow();
  renderPanel();
  const hash = next.type === 'island' ? 'island' : next.type === 'city' ? TOWN_INFO[next.town].slug :
    next.type === 'region' ? 'region-' + REGION_LIST[next.i].info.key : next.type === 'hood' ? 'hood-' + HOOD_LIST[next.i].id :
    next.type === 'landmark' ? 'place-' + next.item.id : next.type === 'flows' ? 'connections' : '';
  if (hash) try { history.replaceState(null, '', '#' + hash); } catch (e) { /* sandboxed */ }
}
function fromHash() {
  const h = location.hash.slice(1);
  const town = Object.keys(TOWN_INFO).find(k => TOWN_INFO[k].slug === h);
  if (town) return { type: 'city', town };
  if (h === 'connections') return { type: 'flows' };
  if (h.startsWith('region-')) { const i = REGION_LIST.findIndex(r => r.info.key === h.slice(7)); if (i >= 0) return { type: 'region', i }; }
  if (h.startsWith('hood-')) { const i = hoodIndex(h.slice(5)); if (i >= 0) return { type: 'hood', i }; }
  if (h.startsWith('place-')) { const item = LANDMARKS.find(l => l.id === h.slice(6)); if (item) return { type: 'landmark', item }; }
  return null;
}

/* A small drawn scene for what each kind of place looks like. */
function vignette(kind, accent) {
  const sky = { beach: ['#8fd8ff', '#ffe9c2'], swamp: ['#ff8f6b', '#ffd39a'], temple: ['#ffb27a', '#ffe7b8'], derrick: ['#7b6aa8', '#ffc08a'], pan: ['#3b2f6b', '#ff8a6b'] }[kind] || ['#7ec8f0', '#fdeccb'];
  let s = `<svg viewBox="0 0 320 130" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Illustration"><defs><linearGradient id="sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs><rect width="320" height="130" fill="url(#sk)"/><circle class="v-sun" cx="248" cy="38" r="17" fill="#fff3c4"/>`;
  s += '<path d="M0 82 Q50 34 100 66 T200 52 T320 68 V130 H0Z" fill="#5d9a86" opacity=".75"/><path d="M0 94 Q70 58 150 86 T320 82 V130 H0Z" fill="#3e7f5c"/>';
  const ground = c => `<rect y="102" width="320" height="28" fill="${c}"/>`;
  const rect = (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`;
  const palmS = (x, y, k) => `<g class="v-sway" style="transform-origin:${x}px ${y}px"><path d="M${x} ${y} q${4 * k} -${22 * k} ${1 * k} -${40 * k}" stroke="#6d4c35" stroke-width="${3 * k}" fill="none"/>` +
    [[-22, 4], [-17, -10], [2, -15], [19, -8], [22, 7]].map(([dx, dy]) => `<path d="M${x + k} ${y - 40 * k} q${dx * k * .6} ${(dy - 8) * k} ${dx * k} ${dy * k}" stroke="#1f7a45" stroke-width="${4 * k}" stroke-linecap="round" fill="none"/>`).join('') + '</g>';
  const hut = (x, y, w, h, wall, roof) => rect(x, y - h, w, h, wall) + `<path d="M${x - 4} ${y - h} L${x + w / 2} ${y - h - w * .42} L${x + w + 4} ${y - h}Z" fill="${roof}"/>` + rect(x + w * .2, y - h * .7, w * .2, h * .35, '#2e4a62') + rect(x + w * .62, y - h * .62, w * .18, h * .62, '#6d4c35');
  const roofs = ['#e76f51', '#2a9d8f', '#e9c46a', '#d62828', '#8ecae6', '#ff7aa2'];
  switch (kind) {
    case 'towers': s += ground('#1f6f8b') + [[30, 40, 26], [62, 26, 22], [90, 20, 22], [120, 56, 30], [156, 46, 20], [182, 64, 34], [222, 54, 24], [252, 72, 36]].map(([x, y, w], i) => rect(x, y, w, 104 - y, i % 2 ? '#dbe7ee' : '#8fbcd4') + Array.from({ length: Math.floor((96 - y) / 8) }, (_, k) => rect(x + 3, y + 5 + k * 8, w - 6, 3, '#35627e')).join('')).join(''); break;
    case 'gingerbread': s += ground('#c9a46a') + [16, 86, 156, 226].map((x, i) => hut(x, 108, 56, 34, ['#fff1d6', '#bfe8df', '#ffd5c2', '#d9d0ff'][i], roofs[i]) + Array.from({ length: 9 }, (_, k) => `<circle cx="${x + 2 + k * 6.6}" cy="76" r="3" fill="#fff"/>`).join('')).join(''); break;
    case 'pan': s += ground('#2b2350') + Array.from({ length: 34 }, (_, i) => hut(4 + (i % 12) * 27 + (i % 24 > 11 ? 13 : 0), 66 + Math.floor(i / 12) * 14, 17, 10, roofs[(i * 5) % 6], '#f1faee')).join('') + [90, 160, 230].map((x, i) => `<ellipse cx="${x}" cy="${112 - i % 2 * 4}" rx="28" ry="9" fill="#dfe7f2"/><path d="M${x - 28} ${112 - i % 2 * 4} v12 a28 9 0 0 0 56 0 v-12" fill="#8c9bb3"/><ellipse cx="${x - 8}" cy="${111 - i % 2 * 4}" rx="7" ry="3" fill="#aab8cc"/><ellipse cx="${x + 10}" cy="${113 - i % 2 * 4}" rx="6" ry="2.6" fill="#aab8cc"/>`).join(''); break;
    case 'savannah': s += ground('#7ebd3f') + [20, 58, 262, 300].map((x, i) => `<rect x="${x - 2}" y="82" width="4" height="24" fill="#6d4c35"/><circle cx="${x}" cy="76" r="${18 + i % 2 * 4}" fill="${i % 2 ? '#ffd60a' : '#ff8fab'}"/>`).join('') + '<ellipse cx="165" cy="115" rx="92" ry="9" fill="none" stroke="#d9b877" stroke-width="4"/>' + palmS(110, 106, .8) + palmS(214, 108, .9); break;
    case 'mansion': s += ground('#6fae47') + hut(60, 108, 70, 38, '#efe3cb', '#8d4b3a') + hut(168, 108, 84, 44, '#d8cdb8', '#5c5560') + rect(156, 50, 18, 58, '#c7baa4') + '<path d="M153 50 L165 24 L177 50Z" fill="#5c5560"/>' + palmS(34, 110, 1) + palmS(284, 112, 1.1); break;
    case 'temple': s += ground('#2f8f8a') + rect(96, 84, 128, 22, '#fff4dc') + [[118, 16], [160, 25], [202, 16]].map(([x, r]) => `<path d="M${x - r} 84 Q${x - r} ${84 - r * 1.7} ${x} ${84 - r * 2} Q${x + r} ${84 - r * 1.7} ${x + r} 84Z" fill="#ffb020"/><rect x="${x - 1}" y="${74 - r * 2}" width="2" height="12" fill="#c0392b"/><path d="M${x} ${74 - r * 2} l12 4 -12 4Z" fill="#e4572e"/>`).join('') + [106, 134, 162, 190].map(x => rect(x, 90, 14, 16, '#b4503a')).join(''); break;
    case 'church': s += ground('#8fb35a') + hut(110, 108, 100, 42, '#e9d3ad', '#8d4b3a') + [98, 196].map(x => rect(x, 40, 26, 68, '#dcc298') + `<path d="M${x - 2} 40 L${x + 13} 10 L${x + 28} 40Z" fill="#8d4b3a"/>`).join('') + palmS(52, 110, 1); break;
    case 'derrick': s += ground('#3b3330') + [50, 128, 250].map((x, i) => `<path d="M${x} 108 L${x + 16} ${40 + i * 8} L${x + 32} 108 M${x + 5} 90 H${x + 27} M${x + 9} 72 H${x + 23} M${x + 5} 90 L${x + 23} 72" stroke="#2b2230" stroke-width="3" fill="none"/>`).join('') + [178, 204].map(x => rect(x, 78, 22, 30, '#cfd2d6')).join('') + rect(232, 56, 7, 52, '#b4503a') + '<circle class="v-puff" cx="236" cy="48" r="8" fill="#fff" opacity=".6"/>'; break;
    case 'fields': s += ground('#b9a94e') + Array.from({ length: 9 }, (_, i) => `<path d="M${-40 + i * 45} 130 L${130 + i * 8} 98" stroke="${i % 2 ? '#5e8f3a' : '#d9c46a'}" stroke-width="7"/>`).join('') + hut(228, 104, 34, 20, '#fff1d6', '#b4503a') + palmS(52, 106, .9); break;
    case 'beach': s += '<rect y="88" width="320" height="42" fill="#1fa9b8"/><path class="v-wave" d="M0 98 q20 -7 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0" stroke="#fff" stroke-width="3" fill="none" opacity=".8"/><path d="M0 130 V112 Q110 92 320 122 V130Z" fill="#f4d9a0"/>' + palmS(44, 116, 1.3) + palmS(84, 118, 1); break;
    case 'swamp': s += '<rect y="90" width="320" height="40" fill="#2f6f6a"/>' + Array.from({ length: 16 }, (_, i) => `<ellipse cx="${i * 22}" cy="${92 + (i % 3) * 3}" rx="18" ry="${10 + i % 4}" fill="#205c45"/>`).join('') + [[70, 38], [96, 50], [118, 34], [146, 46], [180, 30], [206, 44]].map(([x, y]) => `<path class="v-bird" d="M${x} ${y} q7 -8 12 0 q5 -8 12 0" stroke="#da1f30" stroke-width="3.4" fill="none" stroke-linecap="round"/>`).join(''); break;
    case 'harbour': s += ground('#1c6f8f') + [20, 54, 88, 122].map((x, i) => hut(x, 90 - i % 2 * 6, 28, 18, '#f4e6cf', roofs[i])).join('') + '<path d="M168 106 h110 l-14 18 h-86Z" fill="#7a2e24"/>' + rect(182, 92, 56, 14, '#e9c46a') + rect(246, 86, 20, 20, '#fff'); break;
    case 'yachts': s += ground('#168aad') + [60, 140, 220].map((x, i) => `<path d="M${x - 24} 108 h50 l-9 11 h-33Z" fill="#fff"/><path d="M${x} ${44 + i * 8} V106 H${x + 30}Z" fill="${['#fff8e7', '#e4572e', '#fff8e7'][i]}"/>`).join(''); break;
    case 'market': s += ground('#b08968') + [16, 90, 164, 238].map((x, i) => rect(x, 84, 62, 24, '#6d4c35') + `<path d="M${x - 4} 68 h70 l-6 18 h-58Z" fill="${roofs[i]}"/>` + Array.from({ length: 6 }, (_, k) => `<circle cx="${x + 8 + k * 9}" cy="86" r="5" fill="${['#ffb703', '#d62828', '#70e000'][(i + k) % 3]}"/>`).join('')).join(''); break;
    case 'stadium': s += ground('#6fae47') + '<ellipse cx="160" cy="96" rx="112" ry="30" fill="#e8e3da"/><ellipse cx="160" cy="98" rx="84" ry="18" fill="#4f9a3e"/>' + [56, 264].map(x => rect(x - 1, 36, 3, 56, '#6b7780') + rect(x - 9, 30, 19, 9, '#fff')).join(''); break;
    case 'fort': s += ground('#1f6f8b') + '<path d="M40 130 L106 66 H214 L282 130Z" fill="#4c7a45"/>' + rect(112, 56, 96, 20, '#8f8878') + Array.from({ length: 8 }, (_, i) => rect(112 + i * 13, 50, 7, 8, '#8f8878')).join('') + hut(142, 56, 36, 16, '#f3ead8', '#a63a28') + rect(199, 18, 2, 34, '#fff') + '<path d="M201 18 h22 v13 h-22Z" fill="#da1f30"/>'; break;
    default: s += '<path d="M0 108 Q80 62 170 102 T320 96 V130 H0Z" fill="#2c6b43"/>' + [44, 96, 222].map((x, i) => hut(x, 112 - i * 4, 30, 18, '#f4e6cf', roofs[i])).join('') + palmS(168, 110, 1);
  }
  return s + `<rect y="127" width="320" height="3" fill="${accent}"/></svg>`;
}

/* The ground itself as the panel's picture: cut out around the outlines or point given. */
function aerial(key, field, rings, point, color, span) {
  const img = SAT[key];
  if (!img) return null;
  const pts = rings ? rings.flat() : [point], xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const W_ = 720, H_ = Math.round(clamp(W_ * (Math.max(...zs) - Math.min(...zs)) / Math.max(.01, Math.max(...xs) - Math.min(...xs)), 300, 500));
  const wide = Math.max(span || 0, (Math.max(...xs) - Math.min(...xs)) * 1.15, (Math.max(...zs) - Math.min(...zs)) * 1.15 * W_ / H_);
  const tall = wide * H_ / W_, k = W_ / wide, sx = img.width / field.w, sz = img.height / field.d;
  const c = document.createElement('canvas'); c.width = W_; c.height = H_; c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'Satellite picture');
  const g = c.getContext('2d'); g.fillStyle = '#123f55'; g.fillRect(0, 0, W_, H_); g.imageSmoothingQuality = 'high';
  g.drawImage(img, (cx - wide / 2 - field.x0) * sx, (cz - tall / 2 - field.y0) * sz, wide * sx, tall * sz, 0, 0, W_, H_);
  g.setTransform(k, 0, 0, k, (wide / 2 - cx) * k, (tall / 2 - cz) * k);
  if (rings) { strokeLines(g, rings.map(r => [...r, r[0]]), 'rgba(6,20,30,.6)', 6 / k); strokeLines(g, rings.map(r => [...r, r[0]]), color, 3 / k); }
  else { g.lineWidth = 4 / k; g.strokeStyle = '#fff'; g.beginPath(); g.arc(cx, cz, 14 / k, 0, 7); g.stroke(); }
  return c;
}
function chips(items) {
  const wrap = el('div', 'chips');
  items.forEach(([label, next, color]) => {
    const b = el('button', 'chip', label); b.type = 'button';
    if (color) b.style.setProperty('--c', color);
    b.onclick = () => { stopTour(); select(next); };
    wrap.appendChild(b);
  });
  return wrap;
}
function renderPanel() {
  const body = $('#panel-body'); body.innerHTML = ''; body.scrollTop = 0;
  const art = (kind, color, shot) => {
    const f = el('figure', 'art', shot ? '' : vignette(kind, color));
    if (shot) { f.style.setProperty('--c', color); f.appendChild(shot); }
    body.appendChild(f);
  };
  const isle = (rings, point, color, span) => aerial('island', ISLE, rings, point, color, span);
  const head = (kicker, title, mood) => { body.appendChild(el('p', 'kicker', kicker)); body.appendChild(el('h2', null, title)); if (mood) body.appendChild(el('p', 'mood', mood)); };
  const para = t => body.appendChild(el('p', null, t));
  const sub = t => body.appendChild(el('h3', null, t));
  const list = items => { const u = el('ul', 'links'); items.forEach(t => u.appendChild(el('li', null, t))); body.appendChild(u); };
  const crumbs = [['Trinidad', { type: 'island' }]];

  const ground = (key, box, rings) => {
    const rows = landShare(key, box, rings); if (!rows.length) return;
    sub('What the ground is');
    body.appendChild(el('div', 'ground', rows.map(([, c, s]) => `<i style="width:${s * 100}%;background:${c}"></i>`).join('')));
    body.appendChild(el('ul', 'groundkey', rows.map(([n, c, s]) => `<li style="--c:${c}">${n} <b>${s < .01 ? '<1' : Math.round(s * 100)}%</b></li>`).join('')));
    const look = el('button', 'opt', cover ? 'Back to the satellite view' : 'See it on the map'); look.type = 'button'; look.id = 'see-land';
    look.onclick = () => { setBusy(false); setLens(0); setGround(true, !cover); renderPanel(); }; body.appendChild(look);
    body.appendChild(el('p', 'note', 'From satellite classification at 10 m (ESA WorldCover, 2021), so small yards and single trees can be missed.'));
  };
  const placeList = (list, limit) => {
    const u = el('div', 'places');
    list.slice(0, limit).forEach(p => {
      const b = el('button', 'place', `<b>${escapeHTML(p.name)}</b><small>${CAT_INFO[p.cat][0]}${p.unsure ? ' \u00b7 unconfirmed' : ''}${p.blurb ? ' \u00b7 ' + escapeHTML(p.blurb) : ''}</small>`);
      b.type = 'button'; b.style.setProperty('--c', CAT_INFO[p.cat][1]);
      b.onclick = () => { stopTour(); setCat(p.cat, true); select({ type: 'poi', item: p }); };
      u.appendChild(b);
    });
    body.appendChild(u);
  };
  const counts = list => {
    const wrap = el('div', 'bars'), rows = countBy(list), max = rows.length ? rows[0][1] : 1;
    rows.forEach(([c, n]) => {
      const b = el('button', 'barrow', `<span>${CAT_INFO[c][0]}</span><i style="width:${Math.max(3, n / max * 100)}%"></i><em>${n}</em>`);
      b.type = 'button'; b.style.setProperty('--c', CAT_INFO[c][1]); b.setAttribute('aria-pressed', cats.has(c));
      b.onclick = () => { setCat(c); b.setAttribute('aria-pressed', cats.has(c)); };
      wrap.appendChild(b);
    });
    body.appendChild(wrap);
  };
  const townCrumb = t => [TOWN_INFO[t.key].name, { type: 'city', town: t.key }];

  const savedSection = () => {
    const mine = savedList(); if (!mine.length) return;
    sub('Your saved places'); placeList(mine, mine.length);
    const copy = el('button', 'opt', 'Copy this list'); copy.type = 'button'; copy.id = 'copy-list';
    copy.onclick = () => {
      const text = listText(mine), show = () => { const t = el('textarea', 'listbox'); t.value = text; t.rows = 6; t.readOnly = true; copy.after(t); t.select(); };
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => { copy.textContent = 'Copied'; }, show); else show();
    };
    body.appendChild(copy);
  };

  if (sel.type === 'island') {
    art('beach', '#da1f30', isle(COAST, null, '#f6e7bd'));
    head('The island', 'Trinidad', 'Mountains in the north, a wide working plain, energy and farms in the south.');
    para('The southern of the two islands of Trinidad and Tobago, a few kilometres off Venezuela. Pick a region, or zoom all the way into one of three towns.');
    Object.entries(TOWN_INFO).forEach(([key, info]) => {
      const go = el('button', 'primary', 'Explore ' + info.name); go.style.background = `color-mix(in srgb, ${info.color} 72%, #000)`;
      go.onclick = () => { stopTour(); select({ type: 'city', town: key }); }; body.appendChild(go);
    });
    savedSection();
    sub('Three towns side by side');
    const keys = Object.keys(TOWN_INFO), n = (k, c) => POIS.filter(p => p.town.key === k && p.cat === c).length;
    body.appendChild(el('table', 'compare', `<thead><tr><th>Mapped places</th>${keys.map(k => `<th>${TOWN_INFO[k].short}</th>`).join('')}</tr></thead><tbody>` +
      DATA.cats.filter(c => keys.some(k => n(k, c))).map(c => `<tr><th>${CAT_INFO[c][0]}</th>${keys.map(k => `<td>${n(k, c)}</td>`).join('')}</tr>`).join('') + '</tbody>'));
    body.appendChild(el('p', 'note', 'Counts of places listed in OpenStreetMap and Overture Maps. A low number can mean less mapping, not fewer places.'));
    sub('Fourteen regions');
    body.appendChild(chips(REGION_LIST.map((r, i) => [r.name, { type: 'region', i }, r.info.color])));
    sub('Sights');
    body.appendChild(chips(SIGHT_ITEMS.map(s => [s.name, { type: 'sight', item: s }])));
  } else if (sel.type === 'city') {
    const t = townByKey(sel.town), info = TOWN_INFO[sel.town];
    crumbs.push([info.name, sel]);
    art(info.art, info.color, aerial(t.key, t.field, t.hoods.flatMap(h => h.rings), null, '#f6e7bd'));
    head(info.kicker, info.name, info.mood);
    para(info.text);
    savedSection();
    ground(t.key, t.field, t.hoods.flatMap(h => h.rings));
    sub('Neighbourhoods by the numbers');
    body.appendChild(metricButtons());
    body.appendChild(rankTable(t));
    sub('Neighbourhoods');
    body.appendChild(chips(t.hoods.map(h => [h.info.name, { type: 'hood', i: HOOD_LIST.indexOf(h) }, h.info.color])));
    sub('How it fits together');
    list(info.fits);
    if (info.timeline) { sub('Through time'); list(info.timeline); }
    const lms = LANDMARKS.filter(l => l.town === t && l.tier < 2);
    if (lms.length) { sub('Landmarks'); body.appendChild(chips(lms.map(l => [l.name, { type: 'landmark', item: l }]))); }
    const mine = POIS.filter(p => p.town === t);
    sub('What is here (tap to show on the map)'); counts(mine);
    const noted = mine.filter(p => p.blurb);
    if (noted.length) { sub('Places people go'); placeList(noted, 40); }
    if (t.data.extra.length) {
      sub('Also mentioned (not pinned)');
      list(t.data.extra.slice(0, 80).map(([name, hood, blurb]) => `<b>${escapeHTML(name)}</b>${hood ? ' (' + escapeHTML(hood) + ')' : ''}. ${escapeHTML(blurb)}`));
    }
    body.appendChild(el('p', 'note', 'Neighbourhood edges are drawn by this map as a guide; they are not official boundaries.'));
  } else if (sel.type === 'region') {
    const r = REGION_LIST[sel.i], i = r.info; crumbs.push([r.name, sel]);
    art(i.art, i.color, isle(r.rings, null, i.color));
    head(i.tag, r.name, i.mood); para(i.text);
    body.appendChild(el('dl', 'facts', `<div><dt>Main centre</dt><dd>${i.seat}</dd></div><div><dt>Mapped area</dt><dd>about ${r.area.toLocaleString('en')} km\u00b2</dd></div>`));
    ground('island', ISLE, r.rings);
    sub('How it connects'); list(i.links);
    const here = SIGHT_ITEMS.filter(s => findArea(REGION_LIST, s.x, s.z) === sel.i);
    if (here.length) { sub('Places here'); body.appendChild(chips(here.map(s => [s.name, { type: 'sight', item: s }]))); }
    const town = townOfRegion(sel.i);
    if (town) { const go = el('button', 'primary', 'Open the ' + TOWN_INFO[town].name + ' map'); go.onclick = () => select({ type: 'city', town }); body.appendChild(go); }
  } else if (sel.type === 'hood') {
    const h = HOOD_LIST[sel.i], i = h.info; crumbs.push(townCrumb(h.town), [i.name, sel]);
    art(i.art, i.color, aerial(h.town.key, h.town.field, h.rings, null, i.color));
    head(i.tag, i.name, i.mood); para(i.text);
    glance(h);
    ground(h.town.key, h.town.field, h.rings);
    const known = knownFor(h);
    if (known.length) { sub('Known for, going by listings'); list(known.map(([c, n, x]) => `<b>${CAT_INFO[c][0]}</b>: ${n} listed, ${x.toFixed(1)} times the town\u2019s usual share`)); }
    const life = h.town.data.life[i.name] || h.town.data.life[h.id];
    if (life) {
      if (life.daily_rhythm) { sub('A day here'); para(escapeHTML(life.daily_rhythm)); }
      if (life.do && life.do.length) { sub('What people do'); list(life.do.map(escapeHTML)); }
    }
    const here = LANDMARKS.filter(l => l.town === h.town && l.hood === h.id);
    if (here.length) { sub('Landmarks here'); body.appendChild(chips(here.map(l => [l.name, { type: 'landmark', item: l }]))); }
    const mine = POIS.filter(p => p.hood === h);
    if (mine.length) {
      sub('What is here (tap to show on the map)'); counts(mine);
      sub('Named places'); placeList([...mine].sort((a, b) => !!b.blurb - !!a.blurb || a.name.localeCompare(b.name)), 60);
    }
    sub('Next door');
    const near = h.town.hoods.filter(o => o !== h).map(o => [o, Math.hypot(o.c[0] - h.c[0], o.c[1] - h.c[1])]).sort((a, b) => a[1] - b[1]).slice(0, 4);
    body.appendChild(chips(near.map(([o]) => [o.info.name, { type: 'hood', i: HOOD_LIST.indexOf(o) }, o.info.color])));
  } else if (sel.type === 'landmark') {
    const l = sel.item, k = hoodIndex(l.hood), i = HOOD_LIST[k].info; crumbs.push(townCrumb(l.town), [i.name, { type: 'hood', i: k }], [l.name, sel]);
    art({ redhouse: 'mansion', towers: 'towers', napa: 'towers', clock: 'church', mansion: 'mansion', white: 'mansion', castle: 'mansion', church: 'church', stadium: 'stadium', fort: 'fort', mandir: 'temple', obelisk: 'savannah', hall: 'market', square: 'savannah', palms: 'savannah', trees: 'savannah', pan: 'pan', savannah: 'savannah' }[l.model], i.color, aerial(l.town.key, l.town.field, null, [l.x, l.z], i.color, .9));
    head('Landmark \u00b7 ' + i.name, l.name); para(l.text);
    body.appendChild(chips([['More of ' + i.name, { type: 'hood', i: k }, i.color]]));
  } else if (sel.type === 'poi') {
    const p = sel.item, k = HOOD_LIST.indexOf(p.hood); crumbs.push(townCrumb(p.town), [p.hood.info.name, { type: 'hood', i: k }], [p.name, sel]);
    head(CAT_INFO[p.cat][0] + ' \u00b7 ' + p.hood.info.name, escapeHTML(p.name));
    const keep = el('button', 'opt'); keep.type = 'button'; keep.id = 'save-place';
    const mark = () => { const on = savedPlaces.includes(placeId(p)); keep.textContent = on ? '\u2605 Saved' : '\u2606 Save this place'; keep.setAttribute('aria-pressed', on); };
    keep.onclick = () => { toggleSaved(p); mark(); }; mark(); body.appendChild(keep);
    if (p.unsure) para('<b>Unconfirmed.</b> Overture Maps is not sure of this listing. It may have closed, moved or never been here.');
    if (p.blurb) para(escapeHTML(p.blurb)); else para('A place listed in open map data. No description yet.');
    if (p.when) { sub('Usually busiest'); para(escapeHTML(p.when)); }
    if (p.source) { const a = el('a', 'source', 'Where this note comes from'); a.href = p.source; a.target = '_blank'; a.rel = 'noopener'; body.appendChild(a); }
    sub('Nearby');
    placeList(POIS.filter(o => o !== p && o.town === p.town).map(o => [o, Math.hypot(o.x - p.x, o.z - p.z)]).sort((a, b) => a[1] - b[1]).slice(0, 8).map(o => o[0]), 8);
  } else if (sel.type === 'sight') {
    const s = sel.item, r = findArea(REGION_LIST, s.x, s.z);
    if (r >= 0) crumbs.push([REGION_LIST[r].name, { type: 'region', i: r }]);
    crumbs.push([s.name, sel]);
    art(s.art, '#da1f30', isle(null, [s.x, s.z], '#da1f30', 7)); head('Sight', s.name); para(s.text);
    if (r >= 0) body.appendChild(chips([['More of ' + REGION_LIST[r].name, { type: 'region', i: r }, REGION_LIST[r].info.color]]));
  } else {
    crumbs.push(['Connections', sel]);
    head('How it works together', 'One island, many jobs', 'Pick a thread to see it move across the map.');
    const wrap = el('div', 'flows');
    Object.entries(FLOWS).forEach(([id, f]) => {
      const b = el('button', 'flow' + (activeFlow === id ? ' on' : ''), `<b>${f.name}</b><span>${f.text}</span>`);
      b.style.setProperty('--c', f.color); b.setAttribute('aria-pressed', activeFlow === id);
      b.onclick = () => { showFlow(id); renderPanel(); };
      wrap.appendChild(b);
    });
    body.appendChild(wrap);
    body.appendChild(el('p', 'note', 'The arcs show direction, not exact routes or pipelines.'));
    const links = DATA.island.links, src = o => (/^https?:/.test(o.source || '') ? ` <a class="source" href="${escapeHTML(o.source)}" target="_blank" rel="noopener">source</a>` : '');
    sub('On the map');
    const opts = el('div', 'opts');
    Object.entries(LAYERS).forEach(([id, l]) => {
      const b = el('button', 'opt', l.name); b.type = 'button'; b.style.setProperty('--c', l.color); b.setAttribute('aria-pressed', !!layerOn[id]);
      b.onclick = () => { setLayer(id, !layerOn[id]); b.setAttribute('aria-pressed', !!layerOn[id]); };
      opts.appendChild(b);
    });
    body.appendChild(opts);
    const maxi = (links.maxi || []).filter(m => !/tobago/i.test(m.area || ''));
    if (maxi.length) { sub('Maxi taxi colours'); list(maxi.map(m => `<b class="band" style="--c:${escapeHTML(m.band)}">${escapeHTML(m.band)}</b> ${escapeHTML(m.area || '')}${m.from && m.to ? ': ' + escapeHTML(m.from) + ' to ' + escapeHTML(m.to) : ''}${src(m)}`)); }
    const routes = links.routes || [];
    if (routes.length) { sub('Getting between places'); list(routes.map(r => `<b>${escapeHTML(r.from)} to ${escapeHTML(r.to)}</b> by ${escapeHTML(r.mode)}${r.minutes ? ', about ' + r.minutes + ' min' : ''}${r.rush_minutes ? ' (' + r.rush_minutes + ' at rush hour)' : ''}. ${escapeHTML(r.note || '')}${src(r)}`)); }
    if ((links.events || []).length) { sub('Through the year'); list(links.events.map(e => `<b>${escapeHTML(e.name)}</b> (${escapeHTML(e.month || '')}). ${escapeHTML(e.what || '')}${src(e)}`)); }
    if ((links.facts || []).length) { sub('Worth knowing'); list(links.facts.map(f => `<b>${escapeHTML(f.title)}</b>. ${escapeHTML(f.text)}${src(f)}`)); }
  }
  const nav = $('#crumbs'); nav.innerHTML = '';
  crumbs.forEach(([label, next], k) => {
    const b = el('button', null, label); b.type = 'button';
    if (k === crumbs.length - 1) b.setAttribute('aria-current', 'page');
    b.onclick = () => { stopTour(); select(next); };
    nav.appendChild(b);
  });
  $('#panel-title').textContent = crumbs[crumbs.length - 1][0];
}

function showFlow(id) {
  clearFlow();
  activeFlow = id; flowGroup = flowArcs(id); scene.add(flowGroup);
  fly({ ...HOME(), d: id === 'travel' ? 180 : 140, pitch: .66, yaw: -.12 });
}
function clearFlow() {
  if (!flowGroup) return;
  scene.remove(flowGroup); flowGroup.userData.dispose(); flowGroup = null; activeFlow = null;
}

/* ---------- labels ---------- */
function label(kind, text, x, z, min, max, prio, onClick, color, lift) {
  const b = el(onClick ? 'button' : 'div', 'lb ' + kind, text);
  if (onClick) { b.type = 'button'; b.onclick = e => { e.stopPropagation(); stopTour(); onClick(); }; }
  if (color) b.style.setProperty('--c', color);
  $('#labels').appendChild(b);
  labels.push({ b, x, z, y: heightAt(x, z) + (lift || 0), min, max, prio, kind, w: 0, h: 0, on: false });
}
let SIGHT_ITEMS = [];
function makeLabels() {
  SIGHT_ITEMS = SIGHTS.map(s => { const [x, z] = toXZ(...s.at); return { ...s, x, z }; });
  const tag = (i, next) => { labels[labels.length - 1].next = next; };
  REGION_LIST.forEach((r, i) => { if (townOfRegion(i)) return; label('region', r.name, r.c[0], r.c[1], 24, 1e9, 7 + r.area / 2000, () => select({ type: 'region', i }), r.info.color, .5); tag(i, { type: 'region', i }); });
  Object.entries(TOWN_INFO).forEach(([key, info], k) => {
    const [x, z] = toXZ(...info.pin);
    label('capital', (key === 'pos' ? '\u2605 ' : '') + info.name, x, z, 14, 1e9, 20 - k, () => select({ type: 'city', town: key }), info.color, .9);
    tag(k, { type: 'city', town: key });
  });
  SIGHT_ITEMS.forEach(s => { label('sight', `<i>${s.icon}</i><span>${s.name}</span>`, s.x, s.z, 3, 90, 5, () => select({ type: 'sight', item: s }), null, .35); tag(0, { type: 'sight', item: s }); });
  DATA.island.towns.forEach(([name, rank, x, z]) => {
    if (!Object.values(TOWN_INFO).some(i => i.name === name) && !(townAt(x, z) && rank > 0)) label('town r' + rank, name, x, z, 0, [110, 70, 26][rank], 4 - rank, null, null, .1);
  });
  DATA.island.peaks.slice(0, 7).filter(([name]) => !HOOD_LIST.some(h => h.info.name === name)).forEach(([name, x, z, m]) => label('peak', `\u25b2 ${name}<small>${m} m</small>`, x, z, 6, 75, 3, null, null, .2));
  [['Gulf of Paria', 10.42, -61.70], ['Caribbean Sea', 10.90, -61.28], ['Atlantic Ocean', 10.42, -60.82], ['Columbus Channel', 9.97, -61.45], ['to Venezuela \u2190', 10.62, -61.93], ['to Tobago \u2197', 10.93, -60.93]]
    .forEach(([t, lat, lon]) => { const [x, z] = toXZ(lat, lon); label('sea', t, x, z, 30, 1e9, 6, null); });
  HOOD_LIST.forEach((h, i) => { label('hood', h.info.name, h.c[0], h.c[1], .9, 14, h.info.major ? 16 : 10, () => select({ type: 'hood', i }), h.info.color, .09); tag(i, { type: 'hood', i }); });
  LANDMARKS.forEach(l => { label('mark', `<span>${l.name}</span>`, l.x, l.z, 0, [12, 5.5, 3.2, 1.8][l.tier], 14 - l.tier * 2, () => select({ type: 'landmark', item: l }), HOOD_LIST[hoodIndex(l.hood)].info.color, l.model === 'towers' ? .22 : .11); tag(0, { type: 'landmark', item: l }); });
  labels.sort((a, b) => b.prio - a.prio);
}
let chrome = [];
function updateLabels() {
  const taken = chrome.slice(), d = view.d;
  for (const l of labels) {
    let show = d >= l.min && d < l.max, sx = 0, sy = 0;
    if (show) {
      v3.set(l.x, l.y, l.z).project(camera);
      sx = (v3.x + 1) / 2 * W; sy = (1 - v3.y) / 2 * H;
      show = v3.z < 1 && sx > -40 && sx < W + 40 && sy > 0 && sy < H + 20;
      if (show && l.min === 0 && l.max < 130 && Math.hypot(camera.position.x - l.x, camera.position.z - l.z) > d * fit() * 2.6 + 1) show = false;
    }
    if (show) {
      if (!l.w) { l.w = l.b.offsetWidth; l.h = l.b.offsetHeight; }
      const tries = l.kind === 'region' || l.kind === 'capital' ? [[0, 0], [0, 26], [0, -26], [-l.w * .6, 0], [l.w * .6, 0], [-l.w * .5, 28], [l.w * .5, -28]] : [[0, 0]];
      show = tries.some(([ox, oy]) => {
        const x = sx + ox, y = sy + oy, r = [x - l.w / 2 - 3, y - l.h - 2, x + l.w / 2 + 3, y + 3];
        if (taken.some(t => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1])) return false;
        taken.push(r); l.b.style.transform = `translate3d(${(x - l.w / 2).toFixed(1)}px,${(y - l.h).toFixed(1)}px,0)`;
        return true;
      });
    }
    if (show !== l.on) { l.on = show; l.b.classList.toggle('on', show); if (l.b.tagName === 'BUTTON') l.b.tabIndex = show ? 0 : -1; }
  }
}

/* Street names are added when a town is first built. */
function streetLabels(t) {
  const seen = new Set();
  t.streets.filter(s => s.name && s.c <= 3).map(s => ({ ...s, m: measure(s.p) })).sort((a, b) => b.m.total - a.m.total).forEach(s => {
    if (seen.has(s.name) || seen.size > 170) return; seen.add(s.name);
    const [x, z] = along(s.m, s.m.total / 2);
    label('street', s.name, x, z, 0, s.c <= 2 ? 3.4 : 1.5, 1, null, null, .01);
  });
  labels.sort((a, b) => b.prio - a.prio);
}

/* ---------- towns are painted and built the first time they are visited ---------- */
function buildTown(t) {
  if (t.built) return;
  t.built = true;
  const maxTex = renderer.capabilities.maxTextureSize;
  unpackTown(t);
  const mask = maskMap(t.field, t.coast, 2048), ids = idMap(t.field, t.hoods, 2048);
  t.mat = terrainMaterial({
    paint: texture(groundOfTown(t, maxTex), false, renderer), ids: texture(ids, true, renderer), mask: texture(mask, false, renderer),
    lights: texture(townLights(t, maxTex), false, renderer), texel: new THREE.Vector2(1.3 / ids.width, 1.3 / ids.height),
  }, t.hoods);
  t.shore = texture(shoreMap(mask, 7), false, renderer);
  t.group = new THREE.Group(); t.group.visible = false; scene.add(t.group);
  t.group.add(new THREE.Mesh(terrainGeometry(t.field, 1), t.mat));
  const skip = LANDMARKS.filter(l => l.town === t && FOOTPRINT[l.model]).map(l => ({ x: l.x, z: l.z, r: FOOTPRINT[l.model] * 1.1 }));
  t.group.add(buildingsMesh(t, skip));
  t.props = new THREE.Group(); t.group.add(t.props);
  t.traffic = townTraffic(t);
  t.props.add(buildLandmarks(t), townTrees(t), t.traffic, tanks(t));
  t.dots = makeDots(t); t.group.add(t.dots); refreshDots(t);
  paintMetric();
  t.dots.material.uniforms.dpr.value = ratio;
  streetLabels(t);
}
/* ---------- ground: satellite picture or painted ---------- */
let forest = null;
const groundOfTown = (t, maxTex) => (real && SAT[t.key] ? paintTownReal(t, maxTex) : paintTown(t, maxTex));
function setGround(next, nextCover = false) {
  if (next === real && nextCover === cover) return;
  real = next; cover = nextCover; SHARED.real.value = next ? 1 : 0; forest.visible = !next;
  const maxTex = renderer.capabilities.maxTextureSize;
  const swap = (mat, canvas) => { mat.uniforms.paint.value.dispose(); mat.uniforms.paint.value = texture(canvas, false, renderer); };
  swap(isleMat, next && SAT.island ? paintIslandReal(maxTex) : paintIsland(maxTex));
  TOWNS.filter(t => t.built).forEach(t => swap(t.mat, groundOfTown(t, maxTex)));
}
function setActive(t) {
  if (t === activeTown) return;
  if (activeTown) activeTown.group.visible = false;
  activeTown = t;
  isleMat.uniforms.holeOn.value = t ? 1 : 0;
  waterMat.uniforms.cityOn.value = t ? 1 : 0;
  if (!t) return;
  buildTown(t); paintMetric();
  t.group.visible = true; SHARED.grow.value = 0;
  isleMat.uniforms.hole.value.set(t.field.x0, t.field.y0, t.field.x1, t.field.y1);
  waterMat.uniforms.city.value = t.shore;
  waterMat.uniforms.cityBox.value.set(t.field.x0, t.field.y0, t.field.w, t.field.d);
}

/* ---------- input ---------- */
let glide = null;   // wheel zoom still to be applied, eased over a few frames
function stepGlide(share) {
  if (!glide) return;
  const part = glide.left * share;
  zoomBy(Math.exp(part), glide.px, glide.py);
  glide.left -= part;
  if (Math.abs(glide.left) < .002) glide = null;
}
function zoomBy(factor, px, py) {
  flight = null;
  const before = px === undefined ? null : planeHit(px, py, heightAt(view.x, view.z) * .7);
  const next = clamp(view.d * factor, .35, 230), k = next / view.d;
  view.d = next;
  if (before) { view.x = before[0] + (view.x - before[0]) * k; view.z = before[1] + (view.z - before[1]) * k; }
}
function panPixels(x0, y0, x1, y1) {
  placeCamera();
  const y = heightAt(view.x, view.z) * .7, a = planeHit(x0, y0, y), b = planeHit(x1, y1, y);
  if (!a || !b) return [0, 0];
  const dx = clamp(a[0] - b[0], -view.d, view.d), dz = clamp(a[1] - b[1], -view.d, view.d);
  view.x = clamp(view.x + dx, -100, 100); view.z = clamp(view.z + dz, -80, 80);
  return [dx, dz];
}
function bindInput(canvas) {
  const points = new Map(); let moved = 0, gesture = null, downAt = 0, lastTap = 0, press = 0, held = false;
  const stage = $('#stage');
  const pos = e => [e.clientX, e.clientY];
  let onLabel = false, dragged = false;
  // capture only once a finger moves, so a still tap still clicks its label
  const hold = id => { try { stage.setPointerCapture(id); } catch (err) { /* synthetic pointer */ } };
  stage.addEventListener('click', e => { if (dragged) { e.stopPropagation(); e.preventDefault(); } }, true);
  stage.addEventListener('pointerdown', e => {
    if (points.size === 0) { onLabel = !!e.target.closest('.lb'); dragged = false; }
    if (e.target === canvas) hold(e.pointerId);
    stopTour(); flight = null; glide = null; velocity.x = velocity.z = 0;
    points.set(e.pointerId, { p: pos(e), rot: e.button === 2 || e.ctrlKey || e.shiftKey });
    if (points.size === 1) { moved = 0; downAt = performance.now(); }
    else moved = 99;
    gesture = null;
    // a finger held still shows the same card a mouse gets on hover
    clearTimeout(press); hideTip(); held = false;
    if (points.size === 1 && e.pointerType === 'touch') {
      const label_ = e.target.closest('.lb'), [px, py] = pos(e);
      press = setTimeout(() => {
        const l = label_ && labels.find(o => o.b === label_);
        const thing = l ? (l.tip ? { tip: l.tip } : l.next && { next: l.next }) : thingAt(px, py, 24);
        if (thing && moved < 9) { held = true; dragged = true; showTip(thing, px, py - 90); }
      }, 450);
    }
  });
  stage.addEventListener('pointermove', e => {
    const cur = points.get(e.pointerId);
    if (!cur) { if (e.pointerType === 'mouse') hover(e, canvas); return; }
    const [x0, y0] = cur.p, [x1, y1] = pos(e);
    if (moved > 8 || points.size > 1) { clearTimeout(press); hideTip(); }
    if (held) {
      if (Math.hypot(x1 - x0, y1 - y0) < 10) return;
      held = false; hideTip();   // the finger moved off: carry on as a drag
    }
    if (points.size === 1) {
      moved += Math.abs(x1 - x0) + Math.abs(y1 - y0);
      if (moved > 8 && !dragged) { dragged = true; hold(e.pointerId); }
      if (cur.rot) { view.yaw -= (x1 - x0) * .006; view.pitch = clamp(view.pitch + (y1 - y0) * .005, .22, 1.5); }
      else if (moved > 4) { const [dx, dz] = panPixels(x0, y0, x1, y1); velocity.x = dx * 60; velocity.z = dz * 60; canvas.classList.add('drag'); }
      cur.p = [x1, y1];
    } else if (points.size === 2) {
      if (!dragged) { dragged = true; points.forEach((_, id) => hold(id)); }
      const other = [...points.values()].find(q => q !== cur).p;
      const before = [(x0 + other[0]) / 2, (y0 + other[1]) / 2], after = [(x1 + other[0]) / 2, (y1 + other[1]) / 2];
      const d0 = Math.hypot(x0 - other[0], y0 - other[1]), d1 = Math.hypot(x1 - other[0], y1 - other[1]);
      let turn = Math.atan2(y1 - other[1], x1 - other[0]) - Math.atan2(y0 - other[1], x0 - other[0]);
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      // each finger reports on its own, so judge the gesture by how far both have travelled
      if (!gesture) gesture = { from: new Map([...points].map(([id, q]) => [id, q.p.slice()])), mode: null };
      cur.p = [x1, y1];
      if (!gesture.mode) {
        const [a, b] = [...points].map(([id, q]) => { const f = gesture.from.get(id); return { dx: q.p[0] - f[0], dy: q.p[1] - f[1], f }; });
        if (Math.min(Math.hypot(a.dx, a.dy), Math.hypot(b.dx, b.dy)) > 12) {
          const together = a.dy * b.dy > 0 && Math.abs(a.dy) > Math.abs(a.dx) * 1.5 && Math.abs(b.dy) > Math.abs(b.dx) * 1.5;
          gesture.mode = together && Math.abs(a.f[1] - b.f[1]) < 100 ? 'tilt' : 'free';
        } else if (Math.max(Math.hypot(a.dx, a.dy), Math.hypot(b.dx, b.dy)) > 45) gesture.mode = 'free';
      }
      if (gesture.mode === 'tilt') view.pitch = clamp(view.pitch + (after[1] - before[1]) * .007, .22, 1.5);
      else if (gesture.mode === 'free') {
        if (d0 > 10 && d1 > 10) zoomBy(d0 / d1, after[0], after[1]);
        view.yaw += turn;
        panPixels(before[0], before[1], after[0], after[1]);
      }
      cur.p = [x1, y1];
    }
  });
  const up = e => {
    if (!points.delete(e.pointerId)) return;
    canvas.classList.remove('drag');
    if (performance.now() - downAt > 400) velocity.x = velocity.z = 0;
    clearTimeout(press);
    if (points.size === 0 && moved < 9 && !onLabel && !held && e.type === 'pointerup') {
      velocity.x = velocity.z = 0;
      const now = performance.now();
      if (toolClick(e.clientX, e.clientY)) { lastTap = 0; return; }
      const poi = poiAt(e.clientX, e.clientY, e.pointerType === 'mouse' ? 12 : 24);
      if (poi) { select({ type: 'poi', item: poi }); lastTap = 0; return; }
      if (now - lastTap < 320) { const p = groundHit(e.clientX, e.clientY); if (p) fly({ x: p[0], z: p[1], d: Math.max(.5, view.d * .4) }, 800); }
      else { const a = areaAt(e.clientX, e.clientY); if (a) select(a); }
      lastTap = now;
    }
  };
  stage.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { hideTip(); hoverId = 0; } });
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  stage.addEventListener('contextmenu', e => e.preventDefault());
  stage.addEventListener('wheel', e => {
    e.preventDefault(); stopTour();
    const unit = e.deltaMode === 1 ? 30 : 1;
    const step = clamp(e.deltaY * unit, -220, 220) * (e.ctrlKey ? .01 : .0016);
    if (e.ctrlKey || CALM) zoomBy(Math.exp(step), e.clientX, e.clientY);
    else glide = { left: (glide ? glide.left : 0) + step, px: e.clientX, py: e.clientY };
  }, { passive: false });
  addEventListener('keydown', e => {
    if (/input|textarea|select/i.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
    const step = Math.max(8, Math.min(W, H) * .08), cx = W / 2, cy = H / 2;
    const act = {
      ArrowLeft: () => panPixels(cx, cy, cx + step, cy), ArrowRight: () => panPixels(cx, cy, cx - step, cy),
      ArrowUp: () => panPixels(cx, cy, cx, cy + step), ArrowDown: () => panPixels(cx, cy, cx, cy - step),
      '+': () => zoomBy(.75), '=': () => zoomBy(.75), '-': () => zoomBy(1.33),
      q: () => fly({ yaw: view.yaw - .4 }, 300), e: () => fly({ yaw: view.yaw + .4 }, 300),
      r: () => { view.pitch = clamp(view.pitch + .1, .22, 1.5); }, f: () => { view.pitch = clamp(view.pitch - .1, .22, 1.5); },
      Escape: () => {
        closeSearch(); hideTip();
        if (!$('#layers').hidden) { $('#layers').hidden = true; return; }
        if (tool) { setTool(null); return; }
        const town = sel.type === 'hood' ? HOOD_LIST[sel.i].town : (sel.type === 'landmark' || sel.type === 'poi') ? sel.item.town : null;
        select(town ? { type: 'city', town: town.key } : { type: 'island' });
      },
      '/': () => openSearch(),
      0: () => select(sel),
    }[e.key];
    if (act) { e.preventDefault(); stopTour(); flight = null; act(); }
  });
}
let hoverAt = 0;
function hover(e, canvas) {
  if (performance.now() - hoverAt < 50) return;
  hoverAt = performance.now();
  const b = e.target.closest && e.target.closest('.lb');
  let thing = null;
  if (b) { const l = labels.find(o => o.b === b); thing = l && (l.tip ? { tip: l.tip } : l.next ? { next: l.next } : null); }
  else if (e.target === canvas) thing = thingAt(e.clientX, e.clientY, 12);
  // the area under the pointer lights up even when a dot or street is in front of it
  const area = thing && thing.next ? thing.next : e.target === canvas ? areaAt(e.clientX, e.clientY) : null;
  hoverId = !area ? 0 : area.type === 'hood' ? HOOD_LIST[area.i].local + 1 : area.type === 'region' ? area.i + 1 : 0;
  canvas.style.cursor = tool ? 'crosshair' : thing && !thing.street ? 'pointer' : '';
  showTip(thing, e.clientX, e.clientY);
}

/* ---------- search ---------- */
function searchItems() {
  return [
    ...REGION_LIST.map((r, i) => [r.name, 'Region', { type: 'region', i }]),
    ...HOOD_LIST.map((h, i) => [h.info.name, 'Neighbourhood', { type: 'hood', i }]),
    ...LANDMARKS.map(l => [l.name, 'Landmark', { type: 'landmark', item: l }]),
    ...SIGHT_ITEMS.map(s => [s.name, 'Sight', { type: 'sight', item: s }]),
    ...Object.entries(TOWN_INFO).map(([town, i]) => [i.name, 'City map', { type: 'city', town }]),
    ...DATA.island.towns.map(([name, , x, z]) => [name, 'Town', { town: { x, z } }]),
    ...POIS.map(p => [p.name, CAT_INFO[p.cat][0] + ' \u00b7 ' + TOWN_INFO[p.town.key].short, { type: 'poi', item: p }]),
  ];
}
let found = [];
function openSearch() { $('#search').hidden = false; $('#q').value = ''; runSearch(); $('#q').focus(); }
function closeSearch() { $('#search').hidden = true; }
function runSearch() {
  const norm = s => s.toLowerCase().replace(/[\u2019'.]/g, '');
  const q = norm($('#q').value.trim()), all = searchItems();
  found = (q ? all.filter(i => norm(i[0]).includes(q)).sort((a, b) => norm(a[0]).indexOf(q) - norm(b[0]).indexOf(q)) : all.filter(i => i[1] !== 'Town' && i[2].type !== 'poi')).slice(0, 60);
  const box = $('#results'); box.innerHTML = '';
  if (!found.length) box.appendChild(el('p', 'note', 'No place by that name on this map.'));
  found.forEach(i => {
    const b = el('button', null, `<span>${escapeHTML(i[0])}</span><small>${i[1]}</small>`); b.type = 'button';
    b.onclick = () => pick(i); box.appendChild(b);
  });
}
function pick([, , next]) {
  closeSearch(); stopTour();
  if (next.type === 'poi') setCat(next.item.cat, true);
  if (next.town && !next.type) fly({ x: next.town.x, z: next.town.z, d: 7, pitch: .7 }); else select(next);
}

/* ---------- tour ---------- */
function startTour() {
  clearFlow(); tour = { i: -1, left: 0 };
  document.body.classList.add('touring'); $('#tour').setAttribute('aria-pressed', 'true'); layout();
}
function stopTour() {
  if (!tour) return;
  tour = null; targetHour = null;
  document.body.classList.remove('touring'); $('#tour').setAttribute('aria-pressed', 'false'); $('#caption').classList.remove('on'); layout();
}
function stepTour(dt) {
  if (!tour) return;
  tour.left -= dt;
  if (tour.left > 0) { if (!flight && !CALM) view.yaw += dt * .045; return; }
  tour.i = (tour.i + 1) % TOUR.length;
  const s = TOUR[tour.i], [x, z] = toXZ(s.view.lat, s.view.lon);
  fly(tour.i === 0 ? HOME() : { x, z, d: s.view.d, yaw: s.view.yaw, pitch: s.view.pitch }, 3400);   // the island stop fits any screen
  targetHour = s.time; tour.left = 9;
  const c = $('#caption'); c.innerHTML = `<b>${s.t}</b><span>${s.s}</span>`; c.classList.remove('on'); void c.offsetWidth; c.classList.add('on');
}

/* ---------- time ---------- */
function applyTime() {
  const s = skyAt(hour);
  const az = (hour - 12) / 12 * Math.PI * .9;
  SHARED.sunDir.value.set(-Math.sin(az) * Math.cos(s.elev), Math.sin(s.elev), Math.cos(az) * Math.cos(s.elev) * .55).normalize();
  SHARED.sunColor.value.set(s.sun).multiplyScalar(.72 * (1 - s.night * .55));
  SHARED.skyColor.value.set(s.amb).multiplyScalar(.78);
  SHARED.groundColor.value.set(s.ground).multiplyScalar(.62);
  SHARED.fogColor.value.set(s.horizon);
  SHARED.deep.value.set(s.deep); SHARED.shallow.value.set(s.shallow); SHARED.night.value = s.night;
  sun.position.copy(SHARED.sunDir.value); sun.color.copy(SHARED.sunColor.value); sun.intensity = 1.05;
  hemi.color.copy(SHARED.skyColor.value); hemi.groundColor.copy(SHARED.groundColor.value); hemi.intensity = 1.1;
  GLOW.forEach(m => { m.emissiveIntensity = s.night * .9; });
  document.body.style.setProperty('--sky-top', s.top);
  document.body.style.setProperty('--sky-low', s.horizon);
  const hh = Math.floor(hour), mm = Math.floor((hour - hh) * 60 / 15) * 15;
  $('#clock').textContent = `${(hh + 11) % 12 + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`;
  $('#time').value = hour;
}

/* ---------- layout and loop ---------- */
function layout() {
  W = innerWidth; H = innerHeight;
  document.body.style.setProperty('--dockh', $('#dock').offsetHeight + 'px');
  const sheet = matchMedia('(max-width: 760px)').matches, panel = $('#panel');
  const open = !panel.classList.contains('closed') && !document.body.classList.contains('touring');
  pad = { r: open && !sheet ? panel.offsetWidth + 16 : 0, b: sheet ? (document.body.classList.contains('touring') ? 90 : $('#dock').offsetHeight + (open ? Math.min(panel.offsetHeight, H * .5) : 40)) : 0 };
  if (renderer) { renderer.setSize(W, H, false); camera.aspect = W / H; }
  // keep labels out from under the controls
  chrome = [...document.querySelectorAll('[data-chrome]')].filter(e => e.offsetParent !== null || e.id === 'panel')
    .map(e => e.getBoundingClientRect()).filter(r => r.width && r.height && r.top < H && r.left < W).map(r => [r.left, r.top, r.right, r.bottom]);
  labels.forEach(l => { l.w = 0; });
}

let last = 0, frames = 0, slow = 0, ratio = 1, lastLevel = -1, lastHere = '', lastBusy = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
  const live = still ? 0 : dt;   // the Pause motion button stops everything that moves on its own
  const t = SHARED.time.value += CALM ? live * .25 : live;
  stepFlight(dt); stepTour(dt); stepGlide(1 - Math.exp(-dt * 18));
  if (!flight && (Math.abs(velocity.x) + Math.abs(velocity.z) > view.d * .01) && !document.querySelector('canvas.drag')) {
    view.x = clamp(view.x + velocity.x * dt, -100, 100); view.z = clamp(view.z + velocity.z * dt, -80, 80);
    const k = Math.exp(-dt * 5); velocity.x *= k; velocity.z *= k;
  }
  if (targetHour !== null) { hour += (targetHour - hour) * Math.min(1, dt * 1.2); applyTime(); }
  if (busyMode && Math.abs(hour - lastBusy) > .2) { lastBusy = hour; refreshDots(activeTown); }
  placeCamera();

  // a long flight passing over a town should not stop to build it
  const near = view.d < 34 ? townAt(view.x, view.z) : null;
  if (!near || near.built || !flight || flight.t > .72) setActive(near || null);
  const t_ = activeTown;
  SHARED.grow.value = clamp(SHARED.grow.value + (t_ && view.d < 18 ? dt / 2.2 : -dt / .8), 0, 1);
  if (t_) t_.props.visible = SHARED.grow.value > .35;
  if (dayPlaying) { hour += dt * 1.1; if (hour > 22) hour = 5; applyTime(); }

  isleMat.uniforms.tintAmt.value = showAreas ? clamp((view.d - 30) / 60, 0, 1) * (real ? .24 : .42) : 0;
  isleMat.uniforms.picked.value = sel.type === 'region' ? sel.i + 1 : 0;
  isleMat.uniforms.hover.value = level() === 0 ? hoverId : 0;
  if (t_) {
    const mine = sel.type === 'hood' && HOOD_LIST[sel.i].town === t_;
    t_.mat.uniforms.tintAmt.value = metric ? .66 : showAreas && !busyMode ? clamp((view.d - 1.2) / 3, 0, 1) * (real ? .12 : .22) : 0;
    t_.mat.uniforms.picked.value = mine ? HOOD_LIST[sel.i].local + 1 : 0;
    t_.mat.uniforms.hover.value = level() > 0 ? hoverId : 0;
    t_.traffic.userData.tick(live, t, view.d, SHARED.night.value);
  }

  for (const m of movers) if (m.parent) m.userData.tick(live, t, view.d, SHARED.night.value);
  scene.userData.stars.material.opacity = SHARED.night.value;
  scene.userData.stars.position.copy(camera.position);

  renderer.render(scene, camera);
  updateLabels();

  const lv = level();
  if (lv !== lastLevel) {
    lastLevel = lv; document.body.dataset.level = lv;
    if (!flight && !tour) {
      if (lv === 0 && (sel.type === 'city' || sel.type === 'hood' || sel.type === 'landmark' || sel.type === 'poi')) select({ type: 'island' }, true);
      else if (lv > 0 && sel.type === 'island' && activeTown) select({ type: 'city', town: activeTown.key }, true);
    }
    layout();
  }
  const here = level() > 0 && activeTown ? activeTown.key : 'island';
  if (here !== lastHere) {
    lastHere = here;
    document.querySelectorAll('[data-go]').forEach(b => b.setAttribute('aria-pressed', b.dataset.go === here));
  }
  updateMini();
  $('#needle').style.transform = `rotate(${view.yaw}rad)`;
  const perPx = view.d * fit() * 2 * Math.tan(camera.fov * Math.PI / 360) / H;
  const nice = [.02, .05, .1, .2, .5, 1, 2, 5, 10, 20, 50].find(n => n / perPx > 46) || 50;
  $('#scale i').style.width = Math.round(nice / perPx) + 'px';
  $('#scale span').textContent = nice < 1 ? nice * 1000 + ' m' : nice + ' km';

  // drop resolution if the device cannot keep up
  if (document.visibilityState === 'visible') { frames++; if (dt > .034) slow++; }
  if (frames >= 120) { if (slow > 70 && ratio > 1) { ratio = Math.max(1, ratio - .25); renderer.setPixelRatio(ratio); layout(); } frames = slow = 0; }
}

function wireUI() {
  // a mouse wheel has no sideways motion, so turn it into one for the category row
  $('#cats').addEventListener('wheel', e => { e.preventDefault(); $('#cats').scrollLeft += e.deltaY + e.deltaX; }, { passive: false });
  document.querySelectorAll('[data-go]').forEach(b => {
    b.onclick = () => { stopTour(); select(b.dataset.go === 'island' ? { type: 'island' } : { type: 'city', town: b.dataset.go }); };
  });
  $('#layers-open').onclick = () => { $('#layers').hidden = !$('#layers').hidden; if (!$('#layers').hidden) renderLayers(); };
  $('#layers-close').onclick = () => { $('#layers').hidden = true; };
  $('#tool-off').onclick = () => setTool(null);
  renderCats(); makeMini();
  $('#connect').onclick = () => { stopTour(); setTool(null); openPanel(true); select({ type: 'flows' }); if (!activeFlow) { showFlow('commute'); renderPanel(); } };
  $('#still').onclick = () => { still = !still; $('#still').setAttribute('aria-pressed', still); document.body.classList.toggle('still', still); };
  document.querySelector('.skip').onclick = e => { e.preventDefault(); openPanel(true); $('#panel').focus(); };
  $('#tour').onclick = () => (tour ? stopTour() : startTour());
  $('#zin').onclick = () => { stopTour(); fly({ d: clamp(view.d * .55, .35, 230) }, 450); };
  $('#zout').onclick = () => { stopTour(); fly({ d: clamp(view.d * 1.8, .35, 230) }, 450); };
  $('#north').onclick = () => fly({ yaw: 0 }, 600);
  $('#tilt').onclick = () => fly({ pitch: view.pitch > .75 ? .42 : 1.35 }, 700);
  $('#time').oninput = e => { targetHour = null; hour = +e.target.value; applyTime(); };
  $('#find').onclick = () => ($('#search').hidden ? openSearch() : closeSearch());
  $('#q').oninput = runSearch;
  $('#q').onkeydown = e => { if (e.key === 'Enter' && found[0]) pick(found[0]); if (e.key === 'Escape') closeSearch(); };
  $('#search-close').onclick = closeSearch;
  $('#handle').onclick = () => openPanel($('#panel').classList.contains('closed'));
  $('#help-open').onclick = () => { $('#help').hidden = !$('#help').hidden; };
  $('#help-close').onclick = () => { $('#help').hidden = true; };
  let swipe = null;
  $('#handle').addEventListener('pointerdown', e => { swipe = e.clientY; });
  $('#handle').addEventListener('pointerup', e => { if (swipe !== null && Math.abs(e.clientY - swipe) > 30) { e.preventDefault(); openPanel(e.clientY < swipe); } swipe = null; });
  $('#panel').addEventListener('transitionend', layout);
  addEventListener('resize', layout);
  addEventListener('hashchange', () => { const n = fromHash(); if (n) select(n); });
}
function openPanel(open) {
  $('#panel').classList.toggle('closed', !open); $('#handle').setAttribute('aria-expanded', open); layout();
}

function start() {
  const canvas = $('#map');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  ratio = Math.min(devicePixelRatio || 1, PHONE ? 1.75 : 2);
  renderer.setPixelRatio(ratio);
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); $('#lost').hidden = false; });
  canvas.addEventListener('webglcontextrestored', () => { $('#lost').hidden = true; });
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(36, 1, .1, 3000);
  sun = new THREE.DirectionalLight(); hemi = new THREE.HemisphereLight(); scene.add(sun, hemi);
  const maxTex = renderer.capabilities.maxTextureSize;

  const isleMask = maskMap(ISLE, COAST, Math.min(PHONE ? 2048 : 4096, maxTex));
  const isleIds = idMap(ISLE, REGION_LIST, Math.min(2048, maxTex));
  const maps = (paint, ids, mask, lights) => ({
    paint: texture(paint, false, renderer), ids: texture(ids, true, renderer), mask: texture(mask, false, renderer),
    lights: texture(lights, false, renderer), texel: new THREE.Vector2(1.3 / ids.width, 1.3 / ids.height),
  });
  isleMat = terrainMaterial(maps(real && SAT.island ? paintIslandReal(maxTex) : paintIsland(maxTex), isleIds, isleMask, islandLights(maxTex)), REGION_LIST, new THREE.Vector4());
  scene.add(new THREE.Mesh(terrainGeometry(ISLE, 1), isleMat));

  waterMat = waterMaterial(texture(shoreMap(isleMask, 5), false, renderer));
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2), waterMat));

  forest = islandForest(isleMask.getContext('2d')); forest.visible = !real; scene.add(forest);
  const traffic = islandTraffic(), boats = fleet(), sky = clouds(), st = stars();
  const ibis = flock(10.585, -61.455, 70, '#ff2b3d', .2, 3.2, .7), ibis2 = flock(10.643, -61.53, 9, '#ff2b3d', .022, .35, .25);
  const corbeaux = flock(10.69, -61.505, 8, '#1a1a1a', .03, .5, 1.1), far = flock(10.73, -61.28, 16, '#ffffff', .25, 5, 2.6);
  scene.add(traffic, boats, sky, st, ibis, ibis2, corbeaux, far);
  scene.userData.stars = st;
  movers.push(traffic, boats, sky, ibis, ibis2, corbeaux, far);

  makeLabels(); wireUI(); bindInput(canvas);
  if (matchMedia('(max-width: 760px)').matches) openPanel(false);

  const saved = (window.claude && window.claude.hot && window.claude.hot.data) || {};
  hour = saved.hour || 9;
  layout(); applyTime();
  Object.assign(view, { x: 0, z: 2, d: CALM ? 148 : 340, yaw: CALM ? 0 : -.75, pitch: CALM ? .95 : 1.25 });
  const deep = fromHash();
  select({ type: 'island' }, true);
  if (saved.view) Object.assign(view, saved.view);
  else if (deep) { select(deep); if (deep.type === 'flows') { showFlow('commute'); renderPanel(); } }
  else fly(HOME(), 3600);
  // the capital is ready before anyone asks for it
  setTimeout(() => buildTown(townByKey('pos')), 4200);
  if (window.claude && window.claude.hot && window.claude.hot.snapshot) window.claude.hot.snapshot(() => ({ view: { ...view }, hour }));
  requestAnimationFrame(now => { last = now; frame(now); $('#loading').classList.add('done'); setTimeout(layout, 700); });
  window.trinidad = { time: () => SHARED.time.value, view, fly, select, toXZ, labels, ready: true, POIS, setCat, setTool, townByKey, screenOf, heightAt, get town() { return activeTown && activeTown.key; }, setHour: h => { hour = h; applyTime(); },
    settle: () => { stepFlight(1e6); stepGlide(1); setActive(view.d < 34 ? townAt(view.x, view.z) || null : null); SHARED.grow.value = 1; velocity.x = velocity.z = 0; } };
}

/* Without WebGL: a flat, clickable drawing of the same regions. */
function flatMap(error) {
  console.error(error);
  $('#loading').classList.add('done');
  document.body.classList.add('flat');
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `${ISLE.x0} ${ISLE.y0} ${ISLE.w} ${ISLE.d}`); svg.id = 'flatmap';
  const info = el('div', null, '<h2>Trinidad</h2><p>This device could not start the 3D map, so here is the flat one. Tap a region.</p>'); info.id = 'flatinfo';
  REGION_LIST.forEach(r => {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', r.rings.map(ring => 'M' + ring.map(q => q.join(' ')).join('L') + 'Z').join(''));
    p.setAttribute('fill', r.info.color); p.setAttribute('tabindex', '0');
    const show = () => { info.innerHTML = `<h2>${r.name}</h2><p>${r.info.text}</p>`; };
    p.onclick = show; p.onfocus = show; svg.appendChild(p);
  });
  document.body.append(svg, info);
}

satReady.then(() => requestAnimationFrame(() => setTimeout(() => { try { start(); } catch (e) { flatMap(e); } }, 30)));
