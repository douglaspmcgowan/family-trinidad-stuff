// Browser checks for the built page. Usage: node tools/e2e.js (needs Playwright)
const { chromium, devices } = require('playwright');
const URL_ = require('url').pathToFileURL(require('path').join(__dirname, '..', 'index.html')).href;
const out = require('os').tmpdir() + '/';
const args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
let fails = 0;
const ok = (name, cond, extra) => { if (!cond) fails++; console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' ' + extra : '')); };
async function open(browser, opts, hash) {
  const ctx = await browser.newContext(opts);
  const p = await ctx.newPage(); p.errs = [];
  p.setDefaultTimeout(150000);   // software rendering can take a long time per frame
  p.on('pageerror', e => p.errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error') p.errs.push(m.text().slice(0, 300)); });
  await p.goto(URL_ + (hash || ''));
  await p.waitForFunction(() => (window.trinidad && document.getElementById('loading').classList.contains('done')) || document.body.classList.contains('flat'), null, { timeout: 200000 });
  return p;
}
const V = p => p.evaluate(() => ({ ...trinidad.view }));
const tick = p => p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
const settle = async p => { await p.evaluate(() => trinidad.settle()); await tick(p); };
const crumbs = p => p.$$eval('#crumbs button', b => b.map(x => x.textContent).join(' > '));

(async () => {
  const b = await chromium.launch({ args });
  // ---- desktop
  let p = await open(b, { viewport: { width: 1280, height: 800 } });
  await settle(p);
  let a = await V(p);
  await p.mouse.move(400, 400); await p.mouse.down(); await p.mouse.move(560, 470, { steps: 6 }); await p.mouse.up(); await tick(p);
  let c = await V(p); ok('mouse drag pans', Math.hypot(c.x - a.x, c.z - a.z) > 3);
  await p.mouse.wheel(0, -200); await tick(p);
  ok('wheel zooms in', (await V(p)).d < c.d * .85);
  a = await V(p); await p.mouse.move(400, 400); await p.mouse.down({ button: 'right' }); await p.mouse.move(500, 370, { steps: 5 }); await p.mouse.up({ button: 'right' }); await tick(p);
  c = await V(p); ok('right-drag turns and tilts', Math.abs(c.yaw - a.yaw) > .2 && Math.abs(c.pitch - a.pitch) > .05);
  await p.keyboard.press('ArrowRight'); await p.keyboard.press('+'); await tick(p);
  ok('keys move and zoom', (await V(p)).d < c.d);

  await p.click('#layers-open'); await p.click('#layers-body [data-metric=count]');
  ok('neighbourhoods show place counts', await p.$$eval('.lb.hood[data-n]', e => e.length > 30 && e.some(x => +x.dataset.n > 0)));
  await p.click('#layers-body [data-metric=count]');
  for (const n of ['Painted', 'Satellite']) await p.click(`#layers-body button:has-text("${n}")`);
  ok('ground switches', await p.$eval('#layers-body [aria-pressed=true]', e => e.textContent === 'Satellite'));
  await p.click('#layers-close');
  const clock = () => p.evaluate(() => trinidad.time());
  await p.click('#still'); await tick(p); const t0 = await clock(); await tick(p);
  ok('pause motion stops the clock', (await clock()) === t0);
  await p.click('#still'); await tick(p); ok('motion resumes', (await clock()) > t0);
  await p.click('#crumbs button:first-child'); await settle(p);
  const chaguanas = p.locator('.lb.region.on', { hasText: 'Chaguanas' });
  await chaguanas.click({ force: true }); await settle(p);
  ok('click region label', (await crumbs(p)) === 'Trinidad > Chaguanas', await crumbs(p));
  await p.click('#crumbs button:first-child'); await settle(p);
  const spot = await p.evaluate(() => { const l = trinidad.labels.find(l => l.b.textContent === 'Mayaro-Rio Claro'); const r = l.b.getBoundingClientRect(); return [r.x + r.width / 2 + 10, r.y + r.height + 30]; });
  await p.mouse.click(...spot); await settle(p);
  ok('click on the land selects the region', (await crumbs(p)).startsWith('Trinidad > '), await crumbs(p));

  await p.click('[data-go=pos]'); await settle(p);
  ok('Port of Spain button', (await crumbs(p)) === 'Trinidad > Port of Spain' && (await V(p)).d < 10);
  await p.locator('#panel .chip', { hasText: 'Belmont' }).first().click(); await settle(p);
  ok('neighbourhood chip', (await crumbs(p)).endsWith('Belmont'));
  ok('neighbourhood figures and aerial picture', (await p.$$('#panel .glance div')).length === 6 && !!(await p.$('#panel .art canvas')));
  await p.locator('#panel .place').first().click(); await settle(p); await p.click('#save-place');
  await p.evaluate(() => trinidad.select({ type: 'city', town: 'pos' })); await settle(p);
  ok('a saved place is listed for copying', !!(await p.$('#copy-list')) && (await p.evaluate(() => JSON.parse(localStorage.getItem('trinidad-places')).length)) === 1);
  await p.locator('#panel .chip', { hasText: 'Belmont' }).first().click(); await settle(p);
  ok('ground breakdown', (await p.$$('#panel .groundkey li')).length >= 2);
  await p.click('#see-land'); await tick(p);
  ok('land cover view toggles', /satellite/i.test(await p.textContent('#see-land')));
  await p.screenshot({ path: out + 'e_land.png' });
  await p.click('#see-land'); await tick(p);
  ok('hash tracks view', (await p.evaluate(() => location.hash)) === '#hood-belmont');
  await p.keyboard.press('Escape'); await settle(p);
  ok('escape steps out', (await crumbs(p)) === 'Trinidad > Port of Spain', await crumbs(p));

  await p.click('#find'); await p.fill('#q', 'red ho'); await p.keyboard.press('Enter'); await settle(p);
  ok('search opens landmark', (await crumbs(p)).endsWith('The Red House'), await crumbs(p));
  await p.screenshot({ path: out + 'e_redhouse.png' });
  await p.click('#find'); await p.fill('#q', 'zzzz'); ok('empty search says so', await p.isVisible('#results .note')); await p.click('#search-close');

  for (const sel of ['#zin', '#zout', '#north', '#tilt']) await p.click(sel);
  await p.click('#help-open'); ok('help opens', await p.isVisible('#help')); await p.click('#help-close');
  await p.fill('#time', '20'); await tick(p); ok('time slider', (await p.textContent('#clock')) === '8:00 pm', await p.textContent('#clock'));

  await p.click('#tour'); await p.waitForTimeout(2500);
  ok('tour runs', await p.isVisible('#caption') && (await p.getAttribute('#tour', 'aria-pressed')) === 'true');
  await settle(p); await p.waitForTimeout(2000); await p.screenshot({ path: out + 'e_tour.png' });
  await p.mouse.click(600, 300); ok('touching the map ends the tour', (await p.getAttribute('#tour', 'aria-pressed')) === 'false');
  await p.click('#connect'); await settle(p);
  for (const name of ['Gas and oil', 'Water from the hills', 'From farm to market', 'Sea and air']) await p.locator('.flow', { hasText: name }).click();
  ok('every connection thread', (await p.locator('.flow.on').textContent()).startsWith('Sea and air'));
  // every place in the panel can be opened without throwing
  const bad = await p.evaluate(async () => {
    const before = [];
    document.getElementById('find').click();
    const q = document.getElementById('q'); q.value = ''; q.dispatchEvent(new Event('input'));
    const names = [...document.querySelectorAll('#results button span')].map(s => s.textContent);
    for (const n of names) {
      if (document.getElementById('search').hidden) document.getElementById('find').click();
      [...document.querySelectorAll('#results button')].find(x => x.firstChild.textContent === n).click();
      if (!document.querySelector('#panel h2')) before.push(n);
    }
    return { n: names.length, before };
  });
  ok('open places from the list', bad.before.length === 0, `${bad.n} opened`);
  ok('no errors (desktop)', p.errs.length === 0, p.errs.slice(0, 4).join(' | '));
  await p.context().close();

  // ---- towns, dots, hover card, tools, layers
  p = await open(b, { viewport: { width: 1280, height: 800 } });
  const pointAt = () => p.evaluate(() => {
    const { POIS, screenOf, heightAt, town } = trinidad;
    for (const q of POIS) {
      if (q.town.key !== town || !q.shown) continue;
      const s = screenOf(q.x, heightAt(q.x, q.z) + .012, q.z);
      if (s && s[0] > 80 && s[0] < 700 && s[1] > 150 && s[1] < 600 && document.elementFromPoint(...s).id === 'map') return { s, name: q.name };
    }
  });
  for (const [key, title] of [['sf', 'San Fernando'], ['pf', 'Point Fortin'], ['pos', 'Port of Spain']]) {
    await p.click(`[data-go=${key}]`); await settle(p); await p.waitForTimeout(1500);
    ok(title + ' opens', (await crumbs(p)) === 'Trinidad > ' + title && (await p.evaluate(() => trinidad.town)) === key, await crumbs(p));
    ok(title + ' has neighbourhoods and places', (await p.$$('#panel .chip')).length > 5 && (await p.$$('#panel .barrow')).length > 3);
    await p.screenshot({ path: out + `e_${key}.png` });
  }
  await p.click('#cats [data-cat=food]'); await p.evaluate(() => trinidad.setCat('worship', true)); await tick(p);
  let dot = await pointAt(); ok('category chip shows dots', !!dot);
  if (dot) {
    await p.mouse.move(dot.s[0] - 3, dot.s[1]); await p.waitForTimeout(150); await p.mouse.move(...dot.s); await p.waitForTimeout(400);
    ok('hover card names what is under the mouse', await p.$eval('#tip', e => e.classList.contains('on') && e.textContent.length > 3));
    await p.mouse.click(...dot.s); await settle(p);
    ok('clicking a dot opens the place', (await crumbs(p)).split(' > ').length === 4, await crumbs(p));
  }
  await p.click('[data-go=pos]'); await settle(p);
  const tap = async (dx, dy) => { await p.mouse.click(420 + dx, 420 + dy); await p.waitForTimeout(500); };
  const tool = async n => { await p.click('#layers-open'); await p.locator('#layers .opt', { hasText: n }).click(); };
  await tool('How far can I walk?'); await tap(0, 0);
  ok('walking reach', (await p.textContent('#toolmsg')).includes('within 15 minutes'), await p.textContent('#toolmsg'));
  await p.screenshot({ path: out + 'e_reach.png' });
  await tool('Route between two points'); await tap(-120, -40); await tap(120, 60);
  ok('route between two points', /km.*on foot/.test(await p.textContent('#toolmsg')), await p.textContent('#toolmsg'));
  await p.screenshot({ path: out + 'e_route.png' });
  await p.click('#tool-off');
  for (const n of ['Relief', 'Quiet paper', 'Busy by the hour', 'Painted']) { await tool(n); await p.click('#layers-close'); await tick(p); if (n !== 'Painted') await p.screenshot({ path: out + 'e_' + n.split(' ')[0] + '.png' }); }
  await p.click('#crumbs button:first-child'); await settle(p);
  for (const n of ['Ferry and water', 'Mapped pipelines', 'Power lines', 'Industrial land', 'Hospitals']) { await tool(n); await p.click('#layers-close'); }
  await tick(p); ok('island layers draw', (await p.$$('.lb.fac')).length > 3);
  await p.screenshot({ path: out + 'e_layers.png' });
  await tool('+ Save this view'); ok('view saved', (await p.$$('#layers .opt.forget')).length === 1); await p.click('#layers-close');
  await p.click('#connect'); await settle(p); ok('connections lists routes and events', (await p.textContent('#panel-body')).includes('Through the year'));
  ok('no errors (towns and tools)', p.errs.length === 0, p.errs.slice(0, 4).join(' | '));
  await p.context().close();

  // ---- phone, real touch events
  p = await open(b, { ...devices['iPhone 13'], deviceScaleFactor: 1 });
  await settle(p); await p.screenshot({ path: out + 'p_island.png' });
  const cdp = await p.context().newCDPSession(p);
  const touch = async (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, i) => ({ x: q[0], y: q[1], id: i })) });
  const gesture = async (from, to) => { await touch('touchStart', from); for (let k = 1; k <= 6; k++) await touch('touchMove', from.map((q, i) => [q[0] + (to[i][0] - q[0]) * k / 6, q[1] + (to[i][1] - q[1]) * k / 6])); await touch('touchEnd', []); await tick(p); };
  a = await V(p); await gesture([[150, 300]], [[260, 360]]); c = await V(p); ok('one-finger drag pans', Math.hypot(c.x - a.x, c.z - a.z) > 3);
  a = c; await gesture([[150, 300], [240, 300]], [[90, 300], [300, 300]]); c = await V(p); ok('pinch zooms', c.d < a.d * .7, `${a.d.toFixed(0)} -> ${c.d.toFixed(0)}`);
  a = c; await gesture([[140, 250], [250, 250]], [[140, 390], [250, 390]]); c = await V(p); ok('two-finger slide tilts', Math.abs(c.pitch - a.pitch) > .15, `${a.pitch.toFixed(2)} -> ${c.pitch.toFixed(2)}`);
  a = c; await gesture([[145, 300], [245, 300]], [[160, 250], [230, 350]]); c = await V(p); ok('twist turns', Math.abs(c.yaw - a.yaw) > .3);
  await p.tap('[data-go=pos]'); await settle(p); ok('tap Port of Spain', (await crumbs(p)) === 'Trinidad > Port of Spain');
  await p.tap('#handle'); await p.waitForTimeout(1500); ok('sheet opens', !(await p.$eval('#panel', e => e.classList.contains('closed'))));
  await p.locator('#panel .chip', { hasText: 'Woodbrook' }).first().tap(); await settle(p); await p.tap('#handle'); await p.waitForTimeout(1500); await settle(p);
  await p.screenshot({ path: out + 'p_hood.png' });
  await p.tap('[data-go=sf]'); await settle(p); await p.waitForTimeout(1500);
  await touch('touchStart', [[195, 330]]); await p.waitForTimeout(900);
  ok('long press shows the card', await p.$eval('#tip', e => e.classList.contains('on')));
  await touch('touchEnd', []); await tick(p); await p.screenshot({ path: out + 'p_sf.png' });
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok('no sideways scroll', overflow <= 0, String(overflow));
  const small = await p.$$eval('#dock button, #tools button', els => els.filter(e => e.getBoundingClientRect().height < 36).length);
  ok('dock touch targets at least 36px', small === 0, String(small));
  await p.setViewportSize({ width: 844, height: 390 }); await p.waitForTimeout(2500); await p.screenshot({ path: out + 'p_landscape.png' });
  ok('no errors (phone)', p.errs.length === 0, p.errs.slice(0, 4).join(' | '));
  await p.context().close();

  // ---- deep link, reduced motion, context loss
  p = await open(b, { viewport: { width: 1000, height: 700 }, reducedMotion: 'reduce' }, '#hood-stjames');
  await p.waitForTimeout(3000);
  ok('deep link opens a neighbourhood', (await crumbs(p)).endsWith('St. James'), await crumbs(p));
  await p.evaluate(() => { const g = document.getElementById('map').getContext('webgl2'); window.ext = g.getExtension('WEBGL_lose_context'); ext.loseContext(); });
  await p.waitForTimeout(1000); ok('context loss shows a notice', await p.isVisible('#lost'));
  await p.evaluate(() => ext.restoreContext()); await p.waitForTimeout(6000);
  ok('context comes back', !(await p.isVisible('#lost')));
  await p.screenshot({ path: out + 'e_restored.png' });
  await p.context().close(); await b.close();

  // ---- no WebGL at all
  const n = await chromium.launch({ args: ['--disable-webgl', '--disable-3d-apis'] });
  p = await open(n, { viewport: { width: 1000, height: 700 } });
  ok('flat fallback without WebGL', await p.isVisible('#flatmap') && (await p.$$('#flatmap path')).length === 14);
  await p.screenshot({ path: out + 'e_flat.png' });
  await n.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
