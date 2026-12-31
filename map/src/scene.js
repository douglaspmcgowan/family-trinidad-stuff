/* Scene: landmarks, trees, traffic, boats, birds, clouds, flows and time of day. */
const MATS = new Map();
function mat(color, opts) {
  const key = color + JSON.stringify(opts || {});
  if (!MATS.has(key)) MATS.set(key, new THREE.MeshLambertMaterial({ color, ...opts }));
  return MATS.get(key);
}
const GLOW = [];   // materials that light up at night
function glowMat(color, glow) {
  const m = new THREE.MeshLambertMaterial({ color, emissive: glow, emissiveIntensity: 0 });
  GLOW.push(m); return m;
}
function part(group, geo, material, x, y, z, ry) {
  const m = new THREE.Mesh(geo, material); m.position.set(x || 0, y || 0, z || 0); if (ry) m.rotation.y = ry; group.add(m); return m;
}
const boxG = (w, h, d) => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
const cylG = (rt, rb, h, n) => new THREE.CylinderGeometry(rt, rb, h, n || 10).translate(0, h / 2, 0);
const coneG = (r, h, n) => new THREE.ConeGeometry(r, h, n || 8).translate(0, h / 2, 0);
const domeG = r => new THREE.SphereGeometry(r, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
const roofG = (w, h, d) => new THREE.ConeGeometry(Math.SQRT1_2, h, 4).rotateY(Math.PI / 4).scale(w, 1, d).translate(0, h / 2, 0);

function house(g, w, h, d, wall, roof, x, z) {
  part(g, boxG(w, h, d), glowMat(wall, '#6a4a16'), x, 0, z);
  part(g, roofG(w * 1.12, h * .6, d * 1.12), mat(roof), x, h, z);
}
function turret(g, r, h, wall, roof, x, z) {
  part(g, cylG(r, r, h, 8), glowMat(wall, '#6a4a16'), x, 0, z);
  part(g, coneG(r * 1.35, r * 2.6, 8), mat(roof), x, h, z);
}
function palm(g, x, z, s) {
  part(g, cylG(.0016 * s, .0026 * s, .034 * s, 5), mat('#8a6a48'), x, 0, z);
  for (let i = 0; i < 6; i++) {
    const leaf = part(g, coneG(.0035 * s, .022 * s, 4), mat('#2f8f4e'), x, .034 * s, z);
    leaf.rotation.set(0, 0, 1.9); leaf.rotation.y = i * Math.PI / 3; leaf.rotation.order = 'YZX';
  }
}

/* One small sculpted model per landmark kind; sizes are exaggerated like a toy city. */
const MODELS = {
  redhouse(g) {
    house(g, .09, .024, .036, '#c8452f', '#8c2f22', 0, 0);
    house(g, .024, .032, .046, '#d4533b', '#8c2f22', -.044, 0); house(g, .024, .032, .046, '#d4533b', '#8c2f22', .044, 0);
    part(g, cylG(.013, .013, .044), glowMat('#e8dcc6', '#6a4a16'));
    part(g, domeG(.015), mat('#a63a28'), 0, .044, 0);
    for (let i = -6; i <= 6; i++) part(g, cylG(.0013, .0013, .022, 6), mat('#f4e9d8'), i * .0062, 0, .021);
  },
  towers(g) {
    for (const x of [-.022, .022]) {
      part(g, boxG(.026, .17, .026), glowMat('#8fc0d6', '#c9a04a'), x, 0, 0, Math.PI / 4);
      for (let i = 1; i < 14; i++) part(g, boxG(.027, .0016, .027), mat('#dfeaef'), x, i * .012, 0, Math.PI / 4);
      part(g, coneG(.014, .014, 4), mat('#dfeaef'), x, .17, 0);
    }
    part(g, boxG(.09, .018, .055), glowMat('#e7ded0', '#6a4a16'));
  },
  napa(g) {
    part(g, boxG(.11, .008, .06), mat('#d9d2c4'));
    [[-.032, .7], [0, 1], [.032, .75]].forEach(([x, s]) => {
      const shell = new THREE.SphereGeometry(.03 * s, 16, 10, 0, Math.PI, 0, Math.PI / 2);
      const m = part(g, shell, glowMat('#fbfaf6', '#8b77c9'), x, .007, -.006); m.scale.set(.75, 1.25, 1);
      m.material.side = THREE.DoubleSide;
    });
  },
  clock(g) {
    house(g, .07, .026, .03, '#d9c7a3', '#9a3f33', 0, 0);
    part(g, boxG(.018, .06, .018), glowMat('#cfae82', '#6a4a16'));
    part(g, roofG(.022, .022, .022), mat('#9a3f33'), 0, .06, 0);
    part(g, boxG(.007, .007, .001), glowMat('#fffdf2', '#fff2b0'), 0, .046, .0095);
  },
  mansion(g) { house(g, .034, .024, .028, '#efe3cb', '#7f5a48', 0, 0); turret(g, .006, .034, '#efe3cb', '#7f5a48', .018, .012); },
  white(g) { house(g, .055, .022, .03, '#fbf7ec', '#8a8f96', 0, 0); for (let i = -3; i <= 3; i++) part(g, cylG(.0016, .0016, .02, 6), mat('#ffffff'), i * .008, 0, .018); },
  castle(g) {
    house(g, .032, .028, .028, '#b9ac98', '#5c5560', 0, 0);
    turret(g, .008, .048, '#c7baa4', '#5c5560', -.019, .012); turret(g, .006, .038, '#c7baa4', '#5c5560', .019, -.01);
    for (let i = -2; i <= 2; i++) part(g, boxG(.004, .005, .004), mat('#c7baa4'), i * .007, .028, .015);
  },
  church(g) {
    house(g, .03, .026, .06, '#e9d3ad', '#8d4b3a', 0, 0);
    for (const x of [-.014, .014]) { part(g, boxG(.012, .052, .012), glowMat('#e9d3ad', '#6a4a16'), x, 0, .032); part(g, coneG(.01, .022, 4), mat('#8d4b3a'), x, .052, .032); }
  },
  stadium(g) {
    const bowl = new THREE.CylinderGeometry(.11, .085, .026, 40, 1, true).translate(0, .013, 0);
    const b = part(g, bowl, mat('#e8e3da', { side: THREE.DoubleSide })); b.scale.z = .78;
    const grass = part(g, new THREE.CircleGeometry(.084, 40).rotateX(-Math.PI / 2), mat('#57a845'), 0, .004, 0); grass.scale.z = .78;
    part(g, boxG(.014, .002, .04), mat('#d8c27e'), 0, .004, 0);
    for (const [x, z] of [[-.09, -.07], [.09, -.07], [-.09, .07], [.09, .07]]) {
      part(g, cylG(.0014, .002, .08, 5), mat('#9aa3aa'), x, 0, z);
      part(g, boxG(.012, .007, .004), glowMat('#eef4ff', '#fff6d0'), x, .08, z);
    }
  },
  fort(g) {
    part(g, cylG(.036, .044, .018, 8), mat('#8f8878'));
    house(g, .024, .016, .018, '#f3ead8', '#a63a28', 0, -.004);
    part(g, cylG(.0009, .0009, .05, 5), mat('#ffffff'), .022, .018, .012);
    part(g, boxG(.016, .009, .001), mat('#da1f30'), .031, .058, .012);
    for (let i = 0; i < 4; i++) part(g, new THREE.CylinderGeometry(.0022, .003, .016, 6).rotateZ(Math.PI / 2), mat('#2b2b2b'), Math.cos(i * 1.57) * .03, .022, Math.sin(i * 1.57) * .03, -i * 1.57);
  },
  mandir(g) {
    house(g, .036, .02, .028, '#fff4dc', '#e2683c', 0, 0);
    for (const [x, s] of [[0, 1], [-.016, .6], [.016, .6]]) {
      part(g, domeG(.011 * s), glowMat('#ffb020', '#ff8a00'), x, .028 * s + .006, 0);
      part(g, cylG(.008 * s, .011 * s, .03 * s), mat('#fff4dc'), x, 0, 0);
      part(g, coneG(.0025 * s, .012 * s, 6), mat('#ffd23f'), x, .028 * s + .016, 0);
    }
  },
  obelisk(g) { part(g, boxG(.024, .006, .024), mat('#d8d2c4')); part(g, cylG(.0025, .0055, .055, 4), glowMat('#f1ece0', '#7d6a3a')); },
  hall(g) { house(g, .062, .022, .038, '#efd9b4', '#b4503a', 0, 0); },
  square(g) {
    part(g, cylG(.007, .009, .008, 12), mat('#d9d2c4'));
    part(g, cylG(.002, .003, .024, 8), glowMat('#e6e0d2', '#66d0ff'));
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; part(g, new THREE.IcosahedronGeometry(.009, 0), mat('#3f9a4a'), Math.cos(a) * .032, .012, Math.sin(a) * .032); }
  },
  palms(g) { for (let i = -5; i <= 5; i++) palm(g, i * .022, i % 2 ? .006 : -.006, .9); },
  trees(g) {
    for (let i = 0; i < 26; i++) {
      const x = (rand() - .5) * .16, z = (rand() - .5) * .12, s = .008 + rand() * .011;
      part(g, cylG(.0014, .002, s, 5), mat('#7a5a3c'), x, 0, z);
      part(g, new THREE.IcosahedronGeometry(s, 0), mat(['#2f7d3c', '#4a9a45', '#1f6a38', '#e8608a'][(rand() * 4) | 0]), x, s * 1.6, z);
    }
  },
  pan(g) {
    part(g, boxG(.05, .002, .04), mat('#c9b79a'));
    for (const [x, z] of [[-.014, -.006], [.014, -.006], [0, .012]]) {
      part(g, cylG(.011, .011, .014, 20), glowMat('#cfd8e3', '#57c8ff'), x, .002, z);
      part(g, new THREE.TorusGeometry(.011, .0012, 6, 20).rotateX(Math.PI / 2), mat('#8b98a8'), x, .016, z);
    }
    for (const x of [-.026, .026]) part(g, cylG(.001, .001, .038, 5), mat('#8a6a48'), x, 0, -.018);
    part(g, roofG(.064, .012, .05), mat('#ff006e'), 0, .038, -.006);
  },
  savannah(g) {
    part(g, boxG(.16, .02, .03), mat('#d8cbb0'), -.04, 0, .2);
    part(g, boxG(.17, .003, .036), mat('#b4503a'), -.04, .028, .2);
    for (let i = -5; i <= 5; i++) part(g, cylG(.0012, .0012, .03, 5), mat('#f1ece0'), -.04 + i * .015, 0, .186);
  },
};
const FOOTPRINT = { redhouse: .07, towers: .06, napa: .075, clock: .045, mansion: .028, white: .035, castle: .03, church: .045, stadium: .12, fort: .05, mandir: .03, hall: .038, pan: .03, square: .03, trees: .05, savannah: 0, palms: 0, obelisk: .02 };

const LANDMARKS = TOWNS.flatMap(t => t.data.landmarks.map(l => ({ ...l, z: l.y, town: t })));

function buildLandmarks(t) {
  const group = new THREE.Group();
  for (const l of LANDMARKS.filter(l => l.town === t)) {
    const g = new THREE.Group(); MODELS[l.model](g);
    g.scale.setScalar(1.15); g.position.set(l.x, heightAt(l.x, l.z), l.z); group.add(g); l.group = g;
  }
  return group;
}

/* Oil and gas storage tanks where the map records them. */
function tanks(t) {
  const list = t.data.tanks || [];
  const mesh = new THREE.InstancedMesh(cylG(1, 1, 1, 18), new THREE.MeshLambertMaterial({ color: '#e9e6de' }), list.length), o = new THREE.Object3D();
  list.forEach(([x, z, r], i) => { o.position.set(x, heightAt(x, z), z); o.scale.set(r, Math.min(.05, r * 1.1), r); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
  mesh.frustumCulled = false; return mesh;
}

/* ---------- vegetation ---------- */
function scatter(geo, material, spots, tint) {
  const mesh = new THREE.InstancedMesh(geo, material, spots.length), m = new THREE.Object3D(), c = new THREE.Color();
  spots.forEach(([x, y, z, s], i) => {
    m.position.set(x, y, z); m.scale.setScalar(s); m.rotation.y = rand() * 6; m.updateMatrix(); mesh.setMatrixAt(i, m.matrix);
    mesh.setColorAt(i, c.set(tint[(rand() * tint.length) | 0]));
  });
  mesh.frustumCulled = false; return mesh;
}
function islandForest(maskCtx) {
  const spots = [], want = PHONE ? 6000 : 15000;
  const W = maskCtx.canvas.width, H = maskCtx.canvas.height, px = maskCtx.getImageData(0, 0, W, H).data;
  for (let tries = 0; spots.length < want && tries < want * 14; tries++) {
    const x = ISLE.x0 + rand() * ISLE.w, z = ISLE.y0 + rand() * ISLE.d, m = ISLE.metres(x, z);
    const i = (((z - ISLE.y0) / ISLE.d * H) | 0) * W + (((x - ISLE.x0) / ISLE.w * W) | 0);
    if (px[i * 4] < 128 || townAt(x, z) || (m < 90 && rand() > .035)) continue;
    spots.push([x, heightAt(x, z) - .02, z, .5 + rand() * .7]);
  }
  return scatter(new THREE.ConeGeometry(.17, .42, 5).translate(0, .2, 0), new THREE.MeshLambertMaterial(), spots, ['#2f6f3a', '#3d8643', '#245c37', '#55983f']);
}
function townTrees(t) {
  const { field, areas, hoods } = t;
  const spots = [], blossom = [];
  const add = (x, z, s) => spots.push([x, heightAt(x, z), z, s]);
  const coast = (x, z) => t.coast.some(r => inRing(x, z, r));
  const want = PHONE ? 3500 : 8000;
  for (let tries = 0; spots.length < want && tries < want * 8; tries++) {
    const x = field.x0 + rand() * field.w, z = field.y0 + rand() * field.d, m = field.metres(x, z);
    if (!coast(x, z) || (m < 40 && rand() > .05) || (findArea(hoods, x, z) >= 0 && rand() > .1)) continue;
    add(x, z, .7 + rand() * .7);
  }
  for (const a of areas) {
    if (a.k !== 'green' && a.k !== 'wood') continue;
    const xs = a.p.map(p => p[0]), zs = a.p.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const n = Math.min(220, (x1 - x0) * (z1 - z0) * (a.k === 'wood' ? 2200 : 260));
    for (let i = 0; i < n; i++) {
      const x = x0 + rand() * (x1 - x0), z = z0 + rand() * (z1 - z0);
      if (inRing(x, z, a.p)) add(x, z, .55 + rand() * .7);
    }
  }
  // the ring of trees around the Savannah, with flowering poui
  const sav = LANDMARKS.find(l => l.id === 'savannah' && l.town === t);
  const ring = sav && areas.find(a => a.k === 'green' && inRing(sav.x, sav.z, a.p));
  if (ring) for (let i = 0; i < ring.p.length; i++) {
    const a = ring.p[i], b = ring.p[(i + 1) % ring.p.length], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / .022);
    for (let k = 0; k < n; k++) {
      const x = a[0] + (b[0] - a[0]) * k / n, z = a[1] + (b[1] - a[1]) * k / n;
      if (rand() > .72) blossom.push([x, heightAt(x, z), z, 1.3]); else add(x, z, 1.4);
    }
  }
  const crown = new THREE.IcosahedronGeometry(.01, 0).translate(0, .012, 0);
  const g = new THREE.Group();
  g.add(scatter(crown, new THREE.MeshLambertMaterial(), spots, ['#2f7d3c', '#4a9a45', '#1f6a38', '#6bab48']));
  g.add(scatter(crown, new THREE.MeshLambertMaterial(), blossom, ['#ffd60a', '#ff7aa2', '#ffb3c6', '#ffd60a']));
  return g;
}

/* ---------- things that move ---------- */
function measure(p) {
  const len = [0];
  for (let i = 1; i < p.length; i++) len.push(len[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  return { p, len, total: len[len.length - 1] };
}
function along(path, s) {
  let lo = 0, hi = path.len.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (path.len[mid] <= s) lo = mid; else hi = mid; }
  const a = path.p[lo], b = path.p[hi], f = (s - path.len[lo]) / ((path.len[hi] - path.len[lo]) || 1);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2(b[0] - a[0], b[1] - a[1])];
}
function riders(paths, n) {
  const sum = paths.reduce((s, p) => s + p.total, 0);
  return Array.from({ length: n }, () => {
    let r = rand() * sum, i = 0; while (i < paths.length - 1 && r > paths[i].total) r -= paths[i++].total;
    return { path: paths[i], s: rand() * paths[i].total, dir: rand() > .5 ? 1 : -1, v: .7 + rand() * .7 };
  });
}
function islandTraffic() {
  const paths = ISLAND_ROADS.filter(r => r.c < 2).map(r => measure(r.p)).filter(p => p.total > 1);
  const cars = riders(paths, PHONE ? 500 : 1100);
  const pos = new Float32Array(cars.length * 3), col = new Float32Array(cars.length * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const colors = ['#ffffff', '#ffd23f', '#ff5a3c', '#7fd4ff'].map(c => new THREE.Color(c));
  cars.forEach((c, i) => colors[i % 4].toArray(col, i * 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 2.6 * Math.min(devicePixelRatio, 2), sizeAttenuation: false, vertexColors: true, transparent: true }));
  pts.frustumCulled = false;
  pts.userData.tick = dt => {
    cars.forEach((c, i) => {
      c.s = (c.s + dt * .9 * c.v * c.dir + c.path.total) % c.path.total;
      const [x, z] = along(c.path, c.s);
      pos[i * 3] = x; pos[i * 3 + 1] = heightAt(x, z) + .09; pos[i * 3 + 2] = z;
    });
    g.attributes.position.needsUpdate = true;
  };
  return pts;
}
function townTraffic(t) {
  const paths = t.streets.filter(s => s.c <= 2).map(s => measure(s.p)).filter(p => p.total > .12);
  const cars = riders(paths, t.key === 'pos' ? (PHONE ? 220 : 520) : (PHONE ? 120 : 280));
  const mesh = new THREE.InstancedMesh(boxG(.0055, .0045, .012), new THREE.MeshBasicMaterial(), cars.length), o = new THREE.Object3D(), c = new THREE.Color();
  cars.forEach((_, i) => mesh.setColorAt(i, c.set(['#ffffff', '#e63946', '#1d3557', '#ffd166', '#2a9d8f', '#adb5bd'][i % 6])));
  mesh.frustumCulled = false;
  mesh.userData.tick = dt => {
    cars.forEach((car, i) => {
      car.s = (car.s + dt * .035 * car.v * car.dir + car.path.total) % car.path.total;
      const [x, z, a] = along(car.path, car.s), off = .0055 * car.dir;
      const px = x + Math.cos(a) * off, pz = z - Math.sin(a) * off;
      o.position.set(px, heightAt(px, pz) + .002, pz); o.rotation.y = a; o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  return mesh;
}

function boat(kind) {
  const g = new THREE.Group();
  const hull = (len, wid, h, color) => {
    const s = new THREE.Shape(); s.moveTo(-wid, -len); s.lineTo(wid, -len); s.lineTo(wid, len * .5); s.lineTo(0, len); s.lineTo(-wid, len * .5); s.closePath();
    part(g, new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, h, 0), mat(color));
  };
  if (kind === 'tanker') { hull(1, .18, .14, '#7a2e24'); part(g, boxG(.24, .24, .26), glowMat('#f4f1ea', '#ffd27a'), 0, .14, -.72); for (let i = -3; i < 4; i++) part(g, boxG(.2, .06, .12), mat('#9a9186'), 0, .14, i * .17); }
  if (kind === 'ferry') { hull(.7, .17, .12, '#ffffff'); part(g, boxG(.28, .14, .8), glowMat('#e8f1f8', '#ffd27a'), 0, .12, -.1); part(g, boxG(.29, .04, .7), mat('#da1f30'), 0, .26, -.12); }
  if (kind === 'sail') { hull(.22, .07, .06, '#ffffff'); const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(0, .52); s.lineTo(.28, .06); s.closePath(); part(g, new THREE.ShapeGeometry(s).rotateY(-Math.PI / 2), mat('#fff8e7', { side: THREE.DoubleSide }), 0, .1, -.08); }
  if (kind === 'pirogue') { hull(.16, .05, .05, ['#da1f30', '#ffd23f', '#1c9aa0'][(rand() * 3) | 0]); }
  const wake = new THREE.Shape(); wake.moveTo(0, -.3); wake.lineTo(.3, -2); wake.lineTo(-.3, -2); wake.closePath();
  g.userData.wake = part(g, new THREE.ShapeGeometry(wake).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .28, side: THREE.DoubleSide, depthWrite: false }), 0, .012, 0);
  return g;
}
function fleet() {
  const group = new THREE.Group(), list = [];
  const add = (kind, scale, pts, speed, loop) => {
    const b = boat(kind); b.scale.setScalar(scale); group.add(b);
    const path = measure(pts.map(p => toXZ(p[0], p[1])));
    list.push({ b, path, s: rand() * path.total, speed, dir: 1, loop });
    if (!speed) b.userData.wake.visible = false;
  };
  add('ferry', 1.1, [[10.641, -61.518], [10.66, -61.60], [10.645, -61.70], [10.70, -61.76], [10.82, -61.74], [10.90, -61.55], [10.93, -61.10], [11.0, -60.90]], 1.6);
  add('ferry', .7, [[10.638, -61.520], [10.55, -61.56], [10.40, -61.54], [10.285, -61.475]], 1.4);
  add('ferry', .09, [[10.6450, -61.5140], [10.6385, -61.5185], [10.630, -61.535], [10.6328, -61.560]], .06);
  for (const [lat, lon] of [[10.40, -61.52], [10.36, -61.56], [10.43, -61.57], [10.22, -61.70], [10.55, -61.66]]) add('tanker', .9, [[lat, lon], [lat + .004, lon + .01]], 0);
  for (const [lat, lon] of [[10.6345, -61.5215], [10.6315, -61.531], [10.6375, -61.527]]) add('tanker', .1, [[lat, lon], [lat + .001, lon + .002]], 0);
  add('sail', .9, [[10.66, -61.68], [10.62, -61.74], [10.66, -61.80], [10.70, -61.72], [10.66, -61.68]], .35, true);
  add('sail', .12, [[10.664, -61.556], [10.655, -61.57], [10.662, -61.585], [10.668, -61.568], [10.664, -61.556]], .02, true);
  add('sail', .12, [[10.650, -61.545], [10.640, -61.552], [10.648, -61.562], [10.655, -61.550], [10.650, -61.545]], .016, true);
  for (let i = 0; i < 7; i++) {
    const lat = 10.55 + rand() * .06, lon = -61.50 - rand() * .04;
    add('pirogue', .7, [[lat, lon], [lat + .02, lon - .03], [lat - .01, lon - .04], [lat, lon]], .12, true);
  }
  group.userData.tick = (dt, t) => {
    for (const f of list) {
      if (f.speed) {
        f.s += dt * f.speed * f.dir;
        if (f.loop) f.s %= f.path.total;
        else if (f.s > f.path.total || f.s < 0) { f.dir *= -1; f.s = Math.max(0, Math.min(f.path.total, f.s)); }
      }
      const [x, z, a] = along(f.path, f.s);
      f.b.position.set(x, .012 + Math.sin(t * 1.7 + f.path.total) * .006 * f.b.scale.x, z);
      f.b.rotation.y = a + (f.dir < 0 ? Math.PI : 0);
    }
  };
  return group;
}

/* Scarlet ibis over Caroni; corbeaux circling the hills. */
function flock(lat, lon, n, color, size, radius, height) {
  const geo = new THREE.BufferGeometry();
  const set = f => new Float32Array([0, 0, .35, -1, f, -.25, 0, 0, -.1, 0, 0, .35, 0, 0, -.1, 1, f, -.25]);
  geo.setAttribute('position', new THREE.BufferAttribute(set(0), 3));
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }), n), o = new THREE.Object3D();
  const [cx, cz] = toXZ(lat, lon);
  const birds = Array.from({ length: n }, () => ({ a: rand() * 1.6, r: radius * (.6 + rand() * .5), h: height + rand() * .35, o: rand() * radius * .2 }));
  const phase = rand() * 6;
  mesh.frustumCulled = false;
  mesh.userData.tick = (dt, t) => {
    geo.attributes.position.array.set(set(Math.sin(t * 9 + phase) * .55)); geo.attributes.position.needsUpdate = true;
    birds.forEach((b, i) => {
      const a = b.a + t * .09;
      o.position.set(cx + Math.cos(a) * b.r + Math.sin(i) * b.o, b.h + Math.sin(t + i) * .05, cz + Math.sin(a) * b.r * .65 + Math.cos(i * 2) * b.o);
      o.rotation.y = -a; o.scale.setScalar(size); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  return mesh;
}

function softSprite(inner) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const x = 128 + (rand() - .5) * 130, y = 128 + (rand() - .5) * 60, r = 24 + rand() * 46;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, inner); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  }
  return new THREE.CanvasTexture(c);
}
function clouds() {
  const tex = softSprite('rgba(255,255,255,.34)'), group = new THREE.Group();
  const list = [];
  for (let i = 0; i < 46; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    const north = i < 26;   // cloud gathers on the Northern Range
    s.position.set(-85 + rand() * 180, 3.6 + rand() * 2.4, north ? -36 + rand() * 14 : -35 + rand() * 90);
    const w = 7 + rand() * 11; s.scale.set(w, w * .55, 1); group.add(s); list.push(s);
  }
  group.userData.tick = (dt, t, dist, night) => {
    const o = Math.max(0, Math.min(1, (dist - 30) / 70)) * .5;
    group.visible = o > .01;
    for (const s of list) { s.position.x += dt * .35; if (s.position.x > 100) s.position.x = -100; s.material.opacity = o * (1 - night * .7) * (1 - .45 * SHARED.real.value); }
  };
  return group;
}
function stars() {
  const p = [];
  for (let i = 0; i < 900; i++) {
    const a = rand() * 6.283, e = .04 + rand() * 1.4, r = 900;
    p.push(Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  const s = new THREE.Points(g, new THREE.PointsMaterial({ color: '#fff6dd', size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false }));
  s.frustumCulled = false; return s;
}

/* ---------- connections ---------- */
function flowArcs(id) {
  const flow = FLOWS[id], group = new THREE.Group(), mats = [];
  flow.arcs.forEach(([a, b], i) => {
    const [ax, az] = toXZ(...a), [bx, bz] = toXZ(...b);
    const d = Math.hypot(bx - ax, bz - az);
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(ax, heightAt(ax, az) + .15, az),
      new THREE.Vector3((ax + bx) / 2, 2 + d * .28, (az + bz) / 2),
      new THREE.Vector3(bx, heightAt(bx, bz) + .15, bz));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { time: SHARED.time, color: { value: new THREE.Color(flow.color) }, len: { value: d }, off: { value: i * .37 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `uniform float time,len,off; uniform vec3 color; varying vec2 vUv;
        void main(){ float pulse = fract(vUv.x*len/7.0 - time*0.9 + off);
          float a = 0.55 + 0.45*smoothstep(0.45,1.0,pulse);
          gl_FragColor = vec4(mix(color, vec3(1.0), smoothstep(0.85,1.0,pulse)*0.7), a); }`,
    });
    mats.push(m);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 90, .5, 8), m));
    for (const [x, z] of [[ax, az], [bx, bz]]) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(1.0, 14, 10), new THREE.MeshBasicMaterial({ color: flow.color }));
      dot.position.set(x, heightAt(x, z) + .15, z); group.add(dot);
    }
  });
  group.userData.dispose = () => group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  return group;
}

/* ---------- time of day ---------- */
const SKY = [ // hour, top, horizon, sun colour, sun elevation, ambient sky, ambient ground, deep water, shallow, night
  [0, '#030a1c', '#122447', '#5b79b8', .9, '#31477a', '#1c2440', '#06182f', '#10445a', 1],
  [5, '#14204a', '#6a4a78', '#8a7ac0', .2, '#454a80', '#2a2a48', '#0b2342', '#175062', .85],
  [6.4, '#4f79b8', '#ffb38a', '#ffb070', .22, '#8089b0', '#6a5548', '#0f4a68', '#35a39c', .2],
  [9, '#4ea3e6', '#cfeaf5', '#fff0cf', .65, '#a7bcd6', '#86775c', '#0c5a7c', '#3fc4b4', 0],
  [13, '#3b93e0', '#d8f0fa', '#fffaf0', 1.2, '#aec4de', '#8a7d62', '#0a5f85', '#45cdbc', 0],
  [16.6, '#5b8ed0', '#ffdcaa', '#ffd089', .48, '#9ba2c0', '#8a6a4c', '#0d5070', '#3bb5a2', 0],
  [18.2, '#3c3f86', '#ff7e5f', '#ff8548', .14, '#7a6598', '#6a463e', '#123458', '#2a7f86', .3],
  [19.4, '#141a46', '#7a3f74', '#8b6ad0', .3, '#4a4a86', '#2c2646', '#0a2140', '#164c64', .85],
  [24, '#030a1c', '#122447', '#5b79b8', .9, '#31477a', '#1c2440', '#06182f', '#10445a', 1],
];
const ca = new THREE.Color(), cb = new THREE.Color();
function skyAt(hour) {
  let i = 0; while (i < SKY.length - 2 && hour > SKY[i + 1][0]) i++;
  const a = SKY[i], b = SKY[i + 1], f = Math.max(0, Math.min(1, (hour - a[0]) / (b[0] - a[0])));
  const col = k => '#' + ca.set(a[k]).lerp(cb.set(b[k]), f).getHexString();
  const num = k => a[k] + (b[k] - a[k]) * f;
  return { top: col(1), horizon: col(2), sun: col(3), elev: num(4), amb: col(5), ground: col(6), deep: col(7), shallow: col(8), night: num(9) };
}
