#!/usr/bin/env node
// A website on an iPhone, two ways: Playwright's WebKit (the engine Safari is built on; any computer), or the iPhone
// simulator's own Safari with real touches and its keyboard (--simulator; a Mac with Xcode and `appium` with its xcuitest driver).
// usage: node iphone.mjs <address> [--simulator] [--steps <file.mjs>] [--out <folder>]
// The steps file's default export is `async phone => {}`, the same for both; `phone` is what `webkit` and `connect` return.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AT = 'http://127.0.0.1:4723';
const wait = ms => new Promise(r => setTimeout(r, ms));
const byNumber = (a, b) => a.localeCompare(b, 'en', { numeric: true });

// The newest iOS that has an iPhone, and its newest plain or Pro model.
export function pickPhone(devices) {
  const byAge = Object.entries(devices).filter(([k]) => /iOS/.test(k)).sort(([a], [b]) => byNumber(b, a));
  for (const [system, list] of byAge) {
    const phones = list.filter(d => /^iPhone/.test(d.name));
    const plain = phones.filter(d => /^iPhone \d+( Pro)?$/.test(d.name)).sort((a, b) => byNumber(a.name, b.name));
    if (phones.length) return { ...(plain.pop() || phones[0]), system: system.split('.').pop() };
  }
  throw new Error('this Mac has no iPhone simulator');
}

export async function askAppium(method, route, body) {
  const reply = await fetch(AT + route, { method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(route === '/session' ? 900000 : 60000) });
  const { value } = await reply.json();
  if (!reply.ok) throw new Error(`${route}: ${value?.error} ${value?.message}`);
  return value;
}

// What both kinds of phone share. js(f, ...args) runs a function in the page.
function common(js, sleep) {
  const failed = [];
  let count = 0;
  return {
    js, sleep,
    find: (selector, text) => js((selector, text) => {
      const e = [...document.querySelectorAll(selector)].find(e => !text || e.textContent.trim() === text || e.getAttribute('aria-label') === text);
      if (!e) return null;
      const v = e.getBoundingClientRect();
      if (v.top < 60 || v.bottom > visualViewport.height - 10) e.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = e.getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    }, selector, text || null),
    ok(yes, what) { count += 1; console.log(`${yes ? 'ok  ' : 'FAIL'} ${what}`); if (!yes) failed.push(what); return Boolean(yes); },
    result: () => ({ count, failed: [...failed] }),
    async until(f, ms = 25000, ...args) {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) if (await js(f, ...args).catch(() => false)) return true;
      return false;
    },
  };
}

// Playwright's WebKit at an iPhone's size. There is no on-screen keyboard, and a drag moves the page by script.
export async function webkit({ site, out, page, sleep = wait }) {
  const js = (f, ...args) => page.evaluate(`(${f}).apply(null, ${JSON.stringify(args)})`);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const phone = {
    ...common(js, sleep), errors,
    async go(where = '') { await page.goto(new URL(where, site).href); },
    shot: name => page.screenshot({ path: path.join(out, `${name}.png`) }),
    film: () => async () => {}, // the whole visit is filmed
    async tap(selector, text) {
      const p = await phone.find(selector, text);
      if (!p) throw new Error(`nothing to tap: ${selector} ${text || ''}`);
      await page.touchscreen.tap(p[0], p[1]);
    },
    drag: (x, y, x2, y2) => js((dx, dy) => scrollBy(dx, dy), x - x2, y - y2),
    async type(selector, text) {
      await phone.tap(selector);
      phone.ok(await js(q => document.activeElement === document.querySelector(q), selector), `a tap puts the caret in ${selector}`);
      await page.keyboard.type(text);
      phone.ok(await js(q => document.querySelector(q).value, selector) === text, `${selector} holds what was typed`);
    },
  };
  return phone;
}

// The simulator. ask(method, route, body) speaks to Appium; sim(...words) runs `xcrun simctl`.
export async function connect({ site, out, udid, session, ask = askAppium, sim, sleep = wait, record = spawn }) {
  const s = `/session/${session}`;
  let top = null;
  const js = (f, ...args) => ask('POST', `${s}/execute/sync`, { script: `return (${f}).apply(null, arguments)`, args });
  const glass = (what, args) => ask('POST', `${s}/execute/sync`, { script: `mobile: ${what}`, args: [args] });
  // Where the page starts on the glass differs by model, so one touch finds it. That touch never reaches the page.
  const findTop = async () => {
    for (let i = 0; i < 5; i += 1) {
      await js(() => {
        const kinds = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click'];
        window.phoneHeard = null;
        const hear = e => { if (e.type === 'pointerdown') window.phoneHeard = e.clientY; e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault(); };
        kinds.forEach(k => addEventListener(k, hear, { capture: true, passive: false }));
        window.phoneStop = () => kinds.forEach(k => removeEventListener(k, hear, { capture: true }));
      });
      await glass('tap', { x: 40, y: 300 });
      await sleep(1500);
      const heard = await js(() => { window.phoneStop(); return window.phoneHeard; });
      if (typeof heard === 'number') return 300 - heard;
    }
    throw new Error('the page never heard a touch');
  };
  const phone = {
    ...common(js, sleep),
    async go(where = '') { await ask('POST', `${s}/url`, { url: new URL(where, site).href }); },
    shot: name => sim('io', udid, 'screenshot', path.join(out, `${name}.png`)),
    // Returns the function that ends the film.
    film(name) {
      const f = record('xcrun', ['simctl', 'io', udid, 'recordVideo', '--codec', 'h264', '--force', path.join(out, `${name}.mp4`)], { stdio: 'ignore' });
      return () => new Promise(done => { f.on('exit', done); f.kill('SIGINT'); setTimeout(done, 15000).unref(); });
    },
    async tap(selector, text) {
      top ??= await findTop();
      const p = await phone.find(selector, text);
      if (!p) throw new Error(`nothing to tap: ${selector} ${text || ''}`);
      await glass('tap', { x: Math.round(p[0]), y: Math.round(p[1] + top) });
    },
    async drag(x, y, x2, y2) {
      top ??= await findTop();
      await glass('dragFromToForDuration', { fromX: Math.round(x), fromY: Math.round(y + top), toX: Math.round(x2), toY: Math.round(y2 + top), duration: 0.05 });
    },
    // Taps the box, types on the phone's own keyboard, then checks the text went in and the box is still in view.
    async type(selector, text) {
      await phone.tap(selector);
      await sleep(1800);
      phone.ok(await js(q => document.activeElement === document.querySelector(q), selector), `a tap puts the caret in ${selector}`);
      const web = (await ask('GET', `${s}/contexts`)).map(c => c.id || c).find(c => /^WEBVIEW/.test(c));
      await ask('POST', `${s}/context`, { name: 'NATIVE_APP' });
      try {
        const element = Object.values(await ask('GET', `${s}/element/active`))[0];
        await ask('POST', `${s}/element/${element}/value`, { text });
      } finally { await ask('POST', `${s}/context`, { name: web }); }
      await sleep(600);
      const got = await js(q => { const e = document.querySelector(q), r = e.getBoundingClientRect(); return { value: e.value, seen: r.top >= 0 && r.top + 30 < visualViewport.height }; }, selector);
      phone.ok(got.value === text, `${selector} holds what was typed`);
      phone.ok(got.seen, `${selector} is in view while typing`);
    },
  };
  return phone;
}

// What runs with no steps file: true of any page.
export async function anyPage(phone) {
  await phone.go();
  phone.ok(await phone.until(() => document.readyState === 'complete' && document.body.innerText.trim().length > 0), 'the page opens and shows text');
  await phone.sleep(3000);
  await phone.shot('1-opened');
  phone.ok(await phone.js(() => document.documentElement.scrollWidth <= innerWidth), 'nothing runs off the side');
  const small = await phone.js(() => [...document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea, select')].filter(e => parseFloat(getComputedStyle(e).fontSize) < 16).length);
  phone.ok(small === 0, 'no box makes Safari zoom in (text under 16 px)');
  if (await phone.js(() => document.documentElement.scrollHeight > innerHeight + 200)) {
    await phone.drag(200, 500, 200, 200);
    await phone.sleep(2000);
    phone.ok(await phone.js(() => scrollY > 50), 'the page scrolls');
    await phone.shot('2-scrolled');
  }
  if (phone.errors) phone.ok(phone.errors.length === 0, `no errors in the page ${phone.errors.slice(0, 3).join('; ')}`.trim());
}

function options(argv) {
  const o = { out: 'iphone' };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--simulator') o.simulator = true;
    else if (argv[i] === '--steps' || argv[i] === '--out') o[argv[i].slice(2)] = argv[i += 1];
    else o.site ??= argv[i];
  }
  if (!/^https?:\/\//.test(o.site || '') || !o.out || ('steps' in o && !o.steps)) throw new Error('usage: node iphone.mjs <address> [--simulator] [--steps <file.mjs>] [--out <folder>]');
  return o;
}

// Playwright from the project, this folder or a global install.
function loadPlaywright() {
  const roots = [process.cwd(), path.dirname(fileURLToPath(import.meta.url)), process.env.APPDATA && path.join(process.env.APPDATA, 'npm'), path.join(path.dirname(process.execPath), '..', 'lib')].filter(Boolean);
  for (const root of roots) {
    try { return createRequire(path.join(root, 'x.js'))('playwright'); } catch { /* the next one */ }
  }
  throw new Error('Playwright is not installed: npm install playwright, then npx playwright install webkit');
}

async function perform(phone, run) {
  try { await run(phone); } catch (e) { phone.ok(false, `stopped: ${e.message}`); try { await phone.shot('stopped'); } catch { /* the picture is an extra */ } }
  return phone.result();
}

async function onWebkit({ site, out }, run) {
  const { webkit: engine, devices } = loadPlaywright();
  const name = Object.keys(devices).filter(n => /^iPhone \d+( Pro)?$/.test(n)).sort(byNumber).pop();
  const browser = await engine.launch();
  try {
    console.log(`${name}, Playwright WebKit ${browser.version()}`);
    const context = await browser.newContext({ ...devices[name], recordVideo: { dir: out } });
    const result = await perform(await webkit({ site, out, page: await context.newPage() }), run);
    await context.close();
    return result;
  } finally { await browser.close(); }
}

async function onSimulator({ site, out }, run) {
  if (process.platform !== 'darwin') throw new Error('the iPhone simulator runs only on a Mac; leave out --simulator to use WebKit here');
  const sim = (...words) => execFileSync('xcrun', ['simctl', ...words], { encoding: 'utf8', timeout: 600000, windowsHide: true });
  const device = pickPhone(JSON.parse(sim('list', 'devices', 'available', '-j')).devices);
  console.log(device.name, device.system);
  if (device.state !== 'Booted') sim('boot', device.udid);
  sim('bootstatus', device.udid, '-b');
  const appium = spawn('appium', ['--log-level', 'error:debug', '--log', path.join(out, 'appium.log')], { stdio: 'inherit', windowsHide: true });
  process.on('exit', () => appium.kill());
  let session;
  try {
    for (let i = 0; i < 90; i += 1) { try { await askAppium('GET', '/status'); break; } catch { await wait(1000); } }
    const alwaysMatch = { platformName: 'iOS', browserName: 'Safari', 'appium:automationName': 'XCUITest', 'appium:udid': device.udid, 'appium:noReset': true, 'appium:isHeadless': true,
      'appium:simulatorStartupTimeout': 600000, 'appium:newCommandTimeout': 600, 'appium:wdaLaunchTimeout': 600000, 'appium:wdaStartupRetries': 2, 'appium:webviewConnectTimeout': 60000 };
    // The first start builds Appium's helper and can time out once.
    for (let i = 0; i < 2 && !session; i += 1) try { session = (await askAppium('POST', '/session', { capabilities: { alwaysMatch } })).sessionId; } catch (e) { console.log(String(e.message).slice(0, 900)); }
    if (!session) throw new Error('Safari in the simulator did not answer');
    const phone = await connect({ site, out, udid: device.udid, session, sim });
    const end = phone.film('film');
    try { return await perform(phone, run); } finally { await end(); }
  } finally {
    if (session) await askAppium('DELETE', `/session/${session}`).catch(() => {});
    appium.kill();
  }
}

async function main() {
  const o = options(process.argv.slice(2)), began = Date.now();
  const run = o.steps ? (await import(pathToFileURL(path.resolve(o.steps)).href)).default : anyPage;
  fs.mkdirSync(o.out, { recursive: true });
  const { count, failed } = await (o.simulator ? onSimulator : onWebkit)(o, run);
  console.log(`${count - failed.length} of ${count} checks passed in ${o.simulator ? 'the iPhone simulator' : 'WebKit'} in ${Math.round((Date.now() - began) / 1000)} s; pictures and film in ${o.out}`);
  process.exit(failed.length || !count ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(e => { console.error(e.message); process.exit(1); });
