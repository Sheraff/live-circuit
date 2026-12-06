#!/usr/bin/env node
// Headless Chromium capture / smoke test for the viewer (dev tool only; the viewer needs none of this).
//
//   node tools/capture.mjs shot   <out.png> [query]          e.g. shot renders/board.png "view=board&t=4.2&ss=2"
//   node tools/capture.mjs series <prefix> <query> <t,t,..>   one page, one frozen frame per time
//   node tools/capture.mjs test   [out-prefix]               loads all tiles, scans the circuit timeline, drives
//                                                            0-9 / S / A / M / N / X / D / R / O / Space / B / G / V, checks the r187
//                                                            HDR chain (bloom, GTAO, ?bloom=0&gtao=0), the
//                                                            shadow / GTAO caches (never rebuilt by the
//                                                            simulation), their suspension while a tile
//                                                            turns or the camera orbits, the 27-tile duel
//                                                            (13 types, 8+ marbles, 0 rebuilds), render-on-
//                                                            demand and the live window (native dpr up to
//                                                            2, display rate, FXAA, bloom pyramid, ?stress=24), and reports
//                                                            console errors
//   node tools/capture.mjs info   [t]                        draw calls + triangles of every view: a steady
//                                                            animated frame, a rebuild frame, the old path
//
// Needs a playwright-core install + a Chromium binary somewhere on the machine:
//   PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core  CHROMIUM=/path/to/chrome
// (defaults probe the usual npx / ms-playwright cache locations).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const PORT = process.env.PORT || 8786;
const BASE = `http://127.0.0.1:${PORT}/`;
const home = os.homedir();

function findPlaywright() {
  const cands = [process.env.PLAYWRIGHT_CORE];
  const npx = path.join(home, '.npm/_npx');
  if (fs.existsSync(npx)) for (const d of fs.readdirSync(npx)) cands.push(path.join(npx, d, 'node_modules/playwright-core'));
  for (const c of cands) if (c && fs.existsSync(path.join(c, 'package.json'))) return c;
  throw new Error('playwright-core not found; set PLAYWRIGHT_CORE');
}
function findChromium() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  const cache = path.join(home, '.cache/ms-playwright');
  const dirs = fs.readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse();
  for (const d of dirs) {
    const p = path.join(cache, d, 'chrome-linux64/chrome');
    if (fs.existsSync(p)) return p;
    const p2 = path.join(cache, d, 'chrome-linux/chrome');
    if (fs.existsSync(p2)) return p2;
  }
  return '/usr/bin/google-chrome';
}

const require = createRequire(import.meta.url);
const { chromium } = require(findPlaywright());
const browser = await chromium.launch({
  executablePath: findChromium(), headless: true,
  // portable software rasteriser: identical pixels on any machine, but only a few fps
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
const errors = [];
async function open(query, size = 1024, viewport = { width: size, height: size }, deviceScaleFactor = 1) {
  const page = await browser.newPage({ viewport, deviceScaleFactor });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
  await page.goto(BASE + '?' + query, { waitUntil: 'load' });
  // fail fast (and say why) when the page throws or a shader does not compile
  await page.waitForFunction('window.viewer && window.viewer.ready', null, { timeout: 120000 }).catch((e) => {
    console.log('VIEWER DID NOT START:\n' + errors.join('\n').slice(0, 4000));
    throw e;
  });
  return page;
}
async function grab(page, out) {
  const url = await page.evaluate('window.viewer.dataURL()');
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'));
}

const [mode, a1, a2, a3] = process.argv.slice(2);
const query = (q) => { const u = new URLSearchParams(q || 't=0'); if (!u.has('size')) u.set('size', '1024'); if (!u.has('ui')) u.set('ui', '0'); return u; };
try {
  if (mode === 'shot') {
    const q = query(a2);
    const page = await open(q.toString(), Number(q.get('size')));
    await page.waitForTimeout(300);
    await grab(page, a1);
    console.log('wrote', a1, JSON.stringify(await page.evaluate('window.viewer.info()')));
  } else if (mode === 'series') {                        // one page, several frozen times: <prefix> <query> <t1,t2,...>
    const q = query(a2);
    const page = await open(q.toString(), Number(q.get('size')));
    for (const t of a3.split(',')) {
      await page.evaluate(`window.viewer.setTime(${Number(t)})`);
      await page.waitForTimeout(150);
      await grab(page, `${a1}_${t}.png`);
      console.log('wrote', `${a1}_${t}.png`);
    }
  } else if (mode === 'eval') {                          // shot after running a JS snippet (look-dev experiments)
    const q = query(a2);
    const page = await open(q.toString(), Number(q.get('size')));
    const snippet = a3.startsWith('@') ? fs.readFileSync(a3.slice(1), 'utf8') : a3;
    const res = await page.evaluate(snippet);
    await page.waitForTimeout(200);
    await grab(page, a1);
    console.log('wrote', a1, JSON.stringify(res));
  } else if (mode === 'test') {
    // Condition-based (not time-based): software GL in headless Chromium runs at a few fps.
    const out = a1 || 'renders/test';
    const page = await open('size=768&ui=1', 768);
    const state = () => page.evaluate('window.viewer.state()');
    const until = (expr, label) => page.waitForFunction(`(() => { const s = window.viewer.state(); return ${expr}; })()`, null, { timeout: 120000 })
      .catch(() => { errors.push(`[test] timed out waiting for: ${label}`); });
    const check = (ok, label, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? '  ' + detail : ''}`); if (!ok) errors.push(`[test] ${label} ${detail}`); };
    const TILES = ['pulse_core', 'booster_coil', 'rail_cannon', 'straight_pipe', 'elbow_pipe'];

    // max channel difference between two PNG data URLs, and how many pixels differ by more than 4 levels
    const pixelDiff = (a, b) => page.evaluate(async ([a, b]) => {
      const px = async (url) => { const im = new Image(); im.src = url; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
        const g = c.getContext('2d'); g.drawImage(im, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
      const A = await px(a), B = await px(b);
      let max = 0, over = 0;
      for (let i = 0; i < A.length; i += 4) { const d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2])); if (d > max) max = d; if (d > 4) over++; }
      return { max, over, pixels: A.length / 4 };
    }, [a, b]);

    // --- load: all thirteen tiles, default view is the board, the circuit closes on every seam
    let s = await state();
    check([...TILES, 'empty_ceramic', 'heavy_core', 'aegis_clamp', 'splitter', 'alternator_gate', 'momentum_bend', 'resonator', 'shuttle_2x'].every((t) => s.loaded.includes(t)), 'all 13 tiles loaded', s.loaded.join(' '));
    check(s.view === 'board' && s.tiles.length === 7, 'default view is the 3x3 mini-board with 7 tiles on the circuit', s.tiles.join(' > '));
    check(s.decor.length === 1 && s.decor[0] === 'empty_ceramic', 'one empty_ceramic tile sits beside the circuit', s.decor.join(' '));
    check(s.seamGap < 1e-6 && s.seamKink < 1e-9 && s.problems.length === 0, 'track is continuous across all 6 seams', `gap ${s.seamGap.toExponential(1)} kink ${s.seamKink.toExponential(1)}`);
    await grab(page, `${out}_board.png`);
    check(s.revision === '187', 'three.js is r187', `r${s.revision}`);
    check(s.fx.hdr && s.fx.msaa === 4, 'scene renders into a half-float 4x MSAA target', JSON.stringify(s.fx));
    check(s.fx.bloom && s.fx.gtao && s.fx.vignette, 'bloom, GTAO and vignette are on by default');

    // --- the circuit itself: scan one period of the frozen timeline (no rendering)
    const P = await page.evaluate('window.viewer.T.period');
    const scan = await page.evaluate(`(() => { const out = []; for (let i = 0; i <= 300; i++) { const t = 30 + ${P} * i / 300; out.push(window.viewer.sample(t)); } return out; })()`);
    const moving = scan.map((f) => f.marbles.filter((m) => m.phase !== 'seated').length);
    check(Math.min(...moving) >= 2 && Math.max(...moving) <= 3, '2-3 marbles travelling at all times', `min ${Math.min(...moving)} max ${Math.max(...moving)}`);
    const peak = (j) => scan.reduce((b, f, i) => (f.arches[j] > b[0] ? [f.arches[j], i] : b), [0, 0]);
    const [p1, i1] = peak(0), [p2, i2] = peak(1);
    check(p1 > 0.95 && p2 > 0.95 && i1 !== i2, 'both arches pulse, one after the other', `peaks ${p1} @${i1}, ${p2} @${i2}`);
    const sizes = scan.flatMap((f) => f.marbles.filter((m) => m.phase === 'track').map((m) => m.size));
    check(Math.abs(Math.min(...sizes) - 1) < 1e-3 && Math.abs(Math.max(...sizes) - 1.15) < 1e-3, 'marble grows 15% through the booster', `size ${Math.min(...sizes)} -> ${Math.max(...sizes)}`);
    const glows = scan.flatMap((f) => f.marbles.filter((m) => m.phase === 'track').map((m) => m.glow));
    check(Math.max(...glows) > 3 * Math.min(...glows), 'boosted marble glows brighter', `glow ${Math.min(...glows)} -> ${Math.max(...glows)}`);
    check(scan.some((f) => f.pulse.plungerX > 0.025) && scan.some((f) => f.pulse.plungerX < -0.012), 'pulse core cocks and kicks its plunger');
    check(scan.some((f) => f.marbles.some((m) => m.phase === 'cup')), 'marble lands in the cannon cup');
    check(scan.some((f) => f.cannon.charge > 0.95), 'capacitor jewel charges');
    check(scan.some((f) => f.cannon.recoil < -0.02) && scan.some((f) => f.cannon.bolt > 0.3), 'barrel recoils and the bolt fires');
    await page.evaluate('window.viewer.play()');

    // --- GPU budget: while the circuit runs, the shadow map and the GTAO buffer are kept, not redrawn
    s = await state();
    check(s.cache.gtao && s.cache.shadow && !s.cache.shadowAuto, 'shadow map and GTAO are cached (three does not auto-update the shadow map)', JSON.stringify(s.cache));
    check(s.cache.shadowBakes >= 1 && s.cache.aoBakes >= 1, 'both were built once for this view');
    const c0 = s.cache;
    await until(`!s.paused && s.cache.drawn >= ${c0.drawn} + 4`, 'four animated frames'); s = await state();
    check(s.cache.shadowBakes === c0.shadowBakes && s.cache.aoBakes === c0.aoBakes && !s.cache.lastShadow && !s.cache.lastAO,
      'animated frames rebuild neither the shadow map nor the GTAO buffer', `${s.cache.drawn - c0.drawn} frames, rebuilds ${s.cache.shadowBakes - c0.shadowBakes} / ${s.cache.aoBakes - c0.aoBakes}`);
    check(s.cache.unasked.shadow === 0 && s.cache.unasked.ao === 0 && s.cache.movers >= 2 && s.cache.moverDraws >= 1,
      'the simulation has caused no rebuild: the plunger and the barrel are drawn into the moving parts\' own small map instead', `${s.cache.movers} moving casters, ${s.cache.moverMap} px map, ${s.cache.moverDraws} draws`);
    const steady = await page.evaluate('window.viewer.info()');
    check(steady.steadyCalls > 0 && steady.steadyCalls <= 106, 'a steady board frame costs no more draw calls than before the renderer overhaul (106)', `${steady.steadyCalls} calls, ${steady.steadyTriangles} triangles`);
    check(steady.kitPrograms <= 8 && steady.programs <= 32, 'the whole kit is at most 8 shader programs: two tiers (base, detail) of three.js\'s own variants (it was one per combination of features: 16 on this board)', `${steady.kitPrograms} kit programs, ${steady.programs} in all`);

    // --- kit v2: one palette, static batches, shared contact decals
    const kit2 = await page.evaluate(`(() => { const w = window.viewer, pal = w.manifest.palette, out = { surfaces: pal.surfaces.length, emissive: pal.emissive.length, unused: pal.unused, stray: [], loose: [], calls: {}, decals: {}, marble: [] };
      const known = new Set([...pal.surfaces, ...pal.emissive, ...Object.keys(pal.clones), 'ContactShadow']);
      for (const [type, L] of Object.entries(w.lib)) {
        let calls = 0; const movers = new Set(L.meta.movers);
        L.scene.traverse((o) => { if (!o.isMesh) return; calls++;
          if (!known.has(o.material.name)) out.stray.push(type + ':' + o.material.name);
          if (/Marble/.test(o.name) || /Marble/.test(o.material.name)) out.marble.push(type + ':' + o.name);
          const owner = o.parent && o.parent.isGroup ? o.parent.name : o.name;
          if (!/^S_/.test(o.name) && o.name !== 'ContactShadow' && !movers.has(owner) && !movers.has(o.name)) out.loose.push(type + ':' + o.name); });
        out.calls[type] = calls;
        const d = L.scene.getObjectByName('ContactShadow');
        (out.decals[L.meta.contact.key] ||= new Set()).add(d ? d.material.uuid + '/' + d.material.map.uuid : 'none');
      }
      for (const k of Object.keys(out.decals)) out.decals[k] = [...out.decals[k]];
      return out; })()`);
    check(kit2.surfaces <= 24 && kit2.emissive <= 6 && kit2.stray.length === 0 && kit2.unused.length === 0,
      'one factory palette: at most 24 surface materials + 6 emissive presets across all 13 tiles, every one in use, nothing outside it', `${kit2.surfaces} surfaces + ${kit2.emissive} emissive presets${kit2.stray.length ? '; stray: ' + kit2.stray.join(' ') : ''}${kit2.unused.length ? '; unused: ' + kit2.unused.join(' ') : ''}`);
    check(kit2.loose.length === 0 && kit2.marble.length === 0, 'everything that never moves is a static batch (S_<Material>); only movers are nodes of their own, and no tile ships a marble', kit2.loose.concat(kit2.marble).join(' ') || Object.entries(kit2.calls).map(([t, n]) => `${t} ${n}`).join(', '));
    check(Object.keys(kit2.decals).sort().join() === '1x1,1x2,1x3' && Object.values(kit2.decals).every((d) => d.length === 1 && d[0] !== 'none'),
      'three shared contact-shadow decals (1x1, 1x2, 1x3): every tile of a footprint draws the very same material and texture', Object.entries(kit2.decals).map(([k, d]) => `${k}: ${d.length}`).join(', '));
    // a part that no longer has a node is found through the tile's metadata: the batch made of that part alone
    const batchOf = (type, part) => page.evaluate(`(() => { const b = Object.entries(window.viewer.lib['${type}'].meta.batches).filter(([, v]) => v.parts.length === 1 && v.parts[0] === '${part}').sort((x, y) => y[1].triangles - x[1].triangles)[0]; return b ? b[0] : null; })()`);

    // --- 1..5 solo views, 0 back to the board
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press(String(i + 1));
      s = await state();
      check(s.view === TILES[i] && s.tiles.length === 1, `key ${i + 1} -> ${TILES[i]} solo`);
      await grab(page, `${out}_${TILES[i]}.png`);
    }
    await page.keyboard.press('6'); s = await state();
    check(s.view === 'pipes' && s.tiles.length === 2, 'key 6 -> straight + elbow');
    // --- 7: the blank tray, alone (no track, so no marbles) and turning cleanly
    const e0 = (await state()).cache.drawn;
    await page.keyboard.press('7');
    await until(`s.view === 'empty_ceramic' && s.cache.drawn >= ${e0} + 2`, 'the empty_ceramic view has been drawn'); s = await state();
    check(s.view === 'empty_ceramic' && s.tiles.length === 0 && s.decor.length === 1 && s.marbles.length === 0, 'key 7 -> empty_ceramic solo, no circuit, no marbles');
    await grab(page, `${out}_empty_ceramic.png`);
    await page.keyboard.press('r');
    await until('s.spinDeg === -90 && s.lift === 0', 'empty_ceramic settled at -90'); s = await state();
    check(s.spinDeg === -90 && s.lift === 0, 'R rotates the empty_ceramic tile 90 deg and settles');
    await page.click('button[data-view="empty_ceramic"]'); s = await state();
    check(s.view === 'empty_ceramic', 'the Empty button works');
    await page.keyboard.press('0'); s = await state();
    check(s.view === 'board', 'key 0 -> mini-board');
    await page.keyboard.press('r'); await page.waitForTimeout(300); s = await state();
    check(s.spinDeg === 0 && s.lift === 0, 'R leaves the board alone');

    // --- 8 / 9 / S / A / M / N / X: the mechanisms, each alone (timeline scanned without rendering, then R and O).
    //     The Resonator and the Shuttle are pieces of several cells: not links of a circuit (`pieces`, not `tiles`)
    const scanView = () => page.evaluate(`(() => { const out = []; for (let i = 0; i <= 300; i++) out.push(window.viewer.sample(30 + ${P} * i / 300)); return out; })()`);
    for (const [key, type] of [['8', 'heavy_core'], ['9', 'aegis_clamp'], ['s', 'splitter'], ['a', 'alternator_gate'], ['m', 'momentum_bend'], ['n', 'resonator'], ['x', 'shuttle_2x']]) {
      const d0 = (await state()).cache.drawn;
      await page.keyboard.press(key);
      await until(`s.view === '${type}' && s.cache.drawn >= ${d0} + 2`, `the ${type} view has been drawn`); s = await state();
      if (type === 'resonator' || type === 'shuttle_2x') check(s.view === type && s.tiles.length === 0 && s.pieces.length === 1 && s.pieces[0] === type, `key ${key.toUpperCase()} -> ${type} alone on the 3x3 board, as one piece`, `pieces ${s.pieces.join(' ')}`);
      else check(s.view === type && s.tiles.length === 1 && s.tiles[0] === type, `key ${key.toUpperCase()} -> ${type} solo`);
      const sc = await scanView();
      if (type === 'heavy_core') {
        const on = [0, 1, 2].map((b) => sc.findIndex((f) => f.heavy.bars[b] > 0.9));
        const kick = sc.findIndex((f) => f.heavy.plungerX > 0.025);
        check(on[0] > 0 && on[0] < on[1] && on[1] < on[2] && on[2] < kick, 'heavy core lights its three charge bars one after the other, then fires', `frames ${on.join(' < ')} < kick ${kick}`);
        check(sc.some((f) => f.heavy.bars.every((b) => b > 0.9)) && sc.some((f) => f.heavy.bars.every((b) => b < 0.05)), 'all three bars are lit before the kick and dark after it');
        check(sc.some((f) => f.heavy.plungerX < -0.012) && kick > 0, 'heavy core cocks and kicks its plunger');
        const hm = await page.evaluate('(() => { const m = window.viewer.lib.heavy_core.meta; return { movers: m.movers, parts: Object.keys(m.triangles) }; })()');
        check(hm.movers.includes('Plunger') && !hm.movers.includes('Arms') && hm.parts.includes('Arms'), 'the plunger is the only moving part: the two arms beside it are static', hm.movers.join(' '));
        const launch = sc.findIndex((f) => f.marbles.some((m) => m.phase === 'launch'));
        const reach = Math.max(...sc.flatMap((f) => f.marbles.filter((m) => m.phase === 'launch').map((m) => m.s)));
        check(launch > 0 && Math.abs(launch - kick) <= 6 && reach > 0.45, 'the kick launches the marble down the exit rails to the port', `launch @${launch}, kick @${kick}, reaches s ${reach}`);
        await page.evaluate('window.viewer.setTime(31.3)');
      } else if (type === 'splitter') {
        const halves = (f) => f.marbles.filter((m) => m.phase === 'half');
        const hit = sc.findIndex((f) => halves(f).length === 2), before = sc[Math.max(hit - 1, 0)];
        check(hit > 0 && before.marbles.length === 1 && before.marbles[0].phase === 'track' && Math.abs(before.marbles[0].size - 1) < 1e-3 && sc.every((f) => halves(f).length !== 1),
          'one full-size marble rolls in; it parts into two halves in the same frame', `split @${hit}`);
        const sizes = sc.flatMap((f) => halves(f).map((m) => m.size)), child = await page.evaluate('window.viewer.lib.splitter.meta.anchors.childScale');
        check(child < 1 && Math.abs(Math.max(...sizes) - child) < 1e-3, 'the two halves are slightly smaller marbles', `size ${Math.max(...sizes)} (x${child})`);
        // (three.js z = -tile y: the left output is the N port, the right one the S port)
        const far = (sign) => Math.max(...sc.flatMap((f) => halves(f).map((m) => sign * m.pos[2])));
        check(far(-1) > 0.5 && far(1) > 0.5 && sc.every((f) => halves(f).length !== 2 || Math.abs(halves(f)[0].pos[2] + halves(f)[1].pos[2]) < 1e-3),
          'the halves leave together through the two opposite side ports', `reach ${far(-1)} / ${far(1)}`);
        const peak = sc.reduce((b, f, i) => (f.splitter.flash > b[0] ? [f.splitter.flash, i] : b), [0, 0]);
        const level = await page.evaluate(`(() => { window.viewer.sample(${sc[peak[1]].t}); const m = window.viewer.lib.splitter.mats.SparkWarm.color; return Math.max(m.r, m.g, m.b); })()`);
        check(peak[0] > 0.9 && Math.abs(peak[1] - hit) <= 1 && level > 3 && sc[hit - 1].splitter.spark < 0.012, 'a spark flashes at the prow the moment the marble parts, far over the bloom threshold (and is hidden just before)', `flash ${peak[0]} @${peak[1]}, HDR level ${level.toFixed(2)}`);
        const exiting = sc.find((f) => halves(f).length === 2 && Math.abs(halves(f)[0].pos[2]) > 0.36);
        check(exiting && exiting.splitter.spark > 0.05 && exiting.splitter.spark < 0.4, 'a small ember still glints on the edge while the halves roll out', exiting ? `level ${exiting.splitter.spark}` : '');
        await page.evaluate(`window.viewer.setTime(${exiting ? exiting.t : 30.95})`);
      } else if (type === 'alternator_gate') {
        // two periods: one marble turned out of the side port, the next one straight on
        const sc2 = await page.evaluate(`(() => { const out = []; for (let i = 0; i <= 720; i++) out.push(window.viewer.sample(30 + ${2 * P} * i / 720)); return out; })()`);
        const A = await page.evaluate('window.viewer.lib.alternator_gate.meta.anchors'), SP = await page.evaluate('window.viewer.manifest.spec');
        const of = (k) => sc2.flatMap((f) => f.marbles.filter((m) => m.k === k));
        const far = (k, axis, sign) => Math.max(...of(k).map((m) => sign * m.pos[axis]));
        // (three.js: x = tile x, z = -tile y. Side port = S = +z, straight port = E = +x)
        check(of(10).length > 50 && of(11).length > 50 && of(10).every((m) => m.lane === 0) && of(11).every((m) => m.lane === 1) && far(10, 2, 1) > 0.5 && far(10, 0, 1) < 0.01 && far(11, 0, 1) > 0.5 && far(11, 2, 1) < 0.01,
          'marbles alternate: one is turned 90 deg out of the side port, the next rolls straight through', `#1 reaches z ${far(10, 2, 1).toFixed(3)}, #2 reaches x ${far(11, 0, 1).toFixed(3)}`);
        const near = (f) => f.marbles.some((m) => Math.hypot(m.pos[0] - A.pivot[0], -m.pos[2] - A.pivot[1]) < A.swingRadius + SP.marbleR);
        const inside = sc2.filter(near);
        check(inside.length > 40 && inside.every((f) => f.gate.state !== 'switching') && inside.some((f) => f.gate.state === 'turn') && inside.some((f) => f.gate.state === 'straight'),
          'the cam is at rest whenever a marble is within its reach: Turn for the first, Straight for the second', `${inside.length} frames`);
        const sw = sc2.map((f, i) => (f.gate.state === 'switching' ? i : -1)).filter((i) => i >= 0), first = sc2.findIndex((f) => f.gate.state === 'switching');
        // (the gate itself waits for a boosted marble plus 10 mm to be out of the cam's circle)
        const reach = A.swingRadius + SP.marbleR * SP.marbleBoost + 0.010, within = (f) => f.marbles.some((m) => Math.hypot(m.pos[0] - A.pivot[0], -m.pos[2] - A.pivot[1]) < reach);
        const gone = sc2.findIndex((f, i) => i > 0 && within(sc2[i - 1]) && !within(f));
        check(first > 0 && Math.abs(first - gone) <= 2 && sc2.some((f) => f.gate.f === 0) && sc2.some((f) => f.gate.f === 1) && sc2.some((f) => f.gate.f > 0.4 && f.gate.f < 0.6) && sc2.every((f, i) => i === 0 || f.gate.angleDeg <= sc2[i - 1].gate.angleDeg + 1e-9) && sc2.every((f) => f.gate.state === 'switching' || Math.abs(f.gate.angleDeg / 180 - Math.round(f.gate.angleDeg / 180)) < 1e-9)
            && sc2.every((f) => f.gate.state === 'switching' || (((Math.round(-f.gate.angleDeg / 180) % 2) + 2) % 2 === 1) === (f.gate.state === 'straight')) && Math.abs(sc2[0].gate.angleDeg - sc2[sc2.length - 1].gate.angleDeg - 360) < 1e-6,
          'as soon as a marble is clear the turntable turns over, always clockwise: 180 deg to Straight, another 180 deg on to Turn after the next one', `clear @${gone}, switch starts @${first}, ${sw.length} frames in motion; ${sc2[0].gate.angleDeg} to ${sc2[sc2.length - 1].gate.angleDeg} deg over two marbles`);
        const T0 = A.gears.find((g) => g.name === 'Turntable').teeth, G = Object.fromEntries(A.gears.map((g) => [g.name, g]));
        check(T0 === 56 && G.GearIdler.ratio === -T0 / G.GearIdler.teeth && G.GearDriven.ratio === T0 / G.GearDriven.teeth && G.GearPinion.ratio === -T0 / G.GearPinion.teeth && !G.CamDot && !(await page.evaluate('Object.keys(window.viewer.lib.alternator_gate.mats).some((n) => n === "CamGlow")')),
          'gear ratios are the tooth counts: -N1/N2 at every mesh', A.gears.filter((g) => g.teeth).map((g) => `${g.name} ${g.teeth}T x${g.ratio.toFixed(3)}`).join(', '));
        check(sc2.every((f) => A.gears.every((g) => Math.abs(f.gate.gears[g.name] - g.ratio * f.gate.angleDeg) < 1e-3 + 6e-4 * Math.abs(g.ratio))) && sw.some((i) => Math.abs(sc2[i].gate.gears.GearPinion) > 300),
          'the whole gear train turns with the cam, in those ratios, in every frame');
        const rest = (st) => sc2.find((f) => f.gate.state === st && f.gate.f === (st === 'turn' ? 0 : 1));
        const lamp = (t) => page.evaluate(`(() => { window.viewer.sample(${t}); const m = window.viewer.lib.alternator_gate.mats; return ['LEDTurnGlow', 'LEDStraightGlow'].map((n) => [m[n].emissiveIntensity, Math.max(m[n].color.r, m[n].color.g, m[n].color.b)]); })()`);
        const lt = await lamp(rest('turn').t), ls = await lamp(rest('straight').t);
        check(lt[0][0] > 3 && lt[1][0] === 0 && lt[1][1] < 0.05 && ls[1][0] > 3 && ls[0][0] === 0 && ls[0][1] < 0.05 && rest('turn').gate.leds.join() === '1,0' && rest('straight').gate.leds.join() === '0,1',
          'LEDTurn glows (HDR) in the Turn state, LEDStraight in the Straight state; the other one is dark charcoal', `turn ${lt.map((l) => l[0].toFixed(1))}, straight ${ls.map((l) => l[0].toFixed(1))}`);
        // zero clipping: every marble against the cam (as built, turned by the gate angle), its pivot pin, the rails and the bed
        const seg = (px, py, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], u = Math.min(1, Math.max(0, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(px - a[0] - dx * u, py - a[1] - dy * u); };
        let camGap = Infinity, railGap = Infinity, bedGap = Infinity, guided = Infinity;
        for (const f of sc2) for (const m of f.marbles) {
          if (m.size < 0.999) continue;
          const x = m.pos[0], y = -m.pos[2], z = m.pos[1], r = SP.marbleR * m.size, a = -f.gate.angleDeg * Math.PI / 180;
          const dx = x - A.pivot[0], dy = y - A.pivot[1], cx = A.pivot[0] + dx * Math.cos(a) - dy * Math.sin(a), cy = A.pivot[1] + dx * Math.sin(a) + dy * Math.cos(a);
          const O = A.cam.outline;
          let d = Infinity, inPoly = false;
          for (let i = 0, j = O.length - 1; i < O.length; j = i++) {
            d = Math.min(d, seg(cx, cy, O[j], O[i]));
            if ((O[i][1] > cy) !== (O[j][1] > cy) && cx < (O[j][0] - O[i][0]) * (cy - O[i][1]) / (O[j][1] - O[i][1]) + O[i][0]) inPoly = !inPoly;
          }
          camGap = Math.min(camGap, (inPoly ? -d : d) - r);
          if (f.gate.state === 'turn' && m.lane === 0) guided = Math.min(guided, d - r);
          for (const rail of A.rails) for (let i = 1; i < rail.length; i++) railGap = Math.min(railGap, Math.hypot(seg(x, y, rail[i - 1], rail[i]), z - A.railZ) - A.railR - r);
          bedGap = Math.min(bedGap, z - r - A.bedZ);
        }
        check(camGap > 0.001 && railGap > -1e-4 && bedGap > -1e-4, 'zero clipping: no marble ever cuts into the cam, a rail or the bed',
          `closest: cam ${(camGap * 1000).toFixed(1)} mm, rails ${(railGap * 1000).toFixed(2)} mm, bed ${(bedGap * 1000).toFixed(2)} mm`);
        check(guided < 0.008, 'the turned marble runs along the cam\'s concave face', `${(guided * 1000).toFixed(1)} mm off it at the closest`);
        // the cam and the gears cast their shadow from a small map of their own: redrawn when they have moved, and only then
        const mid = sc2[sw[Math.floor(sw.length / 4)]].t, still = rest('turn').t;
        const bakes = async (t) => { const a = (await state()).cache; await page.evaluate(`window.viewer.setTime(${t})`); const b = (await state()).cache;
          return { movers: b.moverDraws - a.moverDraws, fixed: b.shadowBakes - a.shadowBakes + b.aoBakes - a.aoBakes }; };
        const b1 = await bakes(still), b2 = await bakes(still), b3 = await bakes(mid), b4 = await bakes(mid);
        check(b2.movers === 0 && b3.movers === 1 && b4.movers === 0 && b1.fixed + b2.fixed + b3.fixed + b4.fixed === 0,
          'the moving parts\' map is redrawn when the cam has moved and kept while it stands still; the shadow map and the GTAO buffer are not rebuilt either way',
          `still ${b1.movers}/${b2.movers}, turned ${b3.movers}/${b4.movers}, static rebuilds ${b1.fixed + b2.fixed + b3.fixed + b4.fixed}`);
        await grab(page, `${out}_alternator_gate_switching.png`);
        const turning = sc2.find((f) => f.gate.state === 'turn' && f.marbles.some((m) => m.lane === 0 && Math.abs(m.pos[0] + m.pos[2]) < 0.02 && m.pos[2] > 0.01));
        await page.evaluate(`window.viewer.setTime(${turning ? turning.t : 30.7})`);
      } else if (type === 'resonator') {
        const M = await page.evaluate('(() => { const m = window.viewer.lib.resonator.meta; return { cells: m.cells, ports: m.ports, footprint: m.footprint, A: m.anchors }; })()');
        const A = M.A, SP = await page.evaluate('window.viewer.manifest.spec'), R = await page.evaluate('window.viewer.RESON'), v0 = await page.evaluate('window.viewer.T.v0');
        check(M.cells.length === 3 && M.cells.map((c) => c.join()).join(' ') === '0,-1 0,0 0,1' && M.ports.length === 5 && M.ports.filter((p) => p.role === 'out' && p.side === 'E').length === 3 && M.ports.filter((p) => p.role === 'in' && p.side === 'W').length === 2,
          'the piece is three cells in a row round its centre cell, with five ports: a pipe through each wing, one exit from the core', M.ports.map((p) => `${p.side}@${p.cell.join()}`).join(' '));
        // (three.js: x = piece x, z = -piece y. Lane 0 = left wing = cell (0, -1) = z +1; lane 1 = right wing; lane 2 = the induced orb)
        const lane = (f, l) => f.marbles.find((m) => m.lane === l && m.k === 10);
        const wing = sc.filter((f) => lane(f, 0) && lane(f, 1));
        check(wing.length > 100 && wing.every((f) => Math.abs(lane(f, 0).pos[0] - lane(f, 1).pos[0]) < 1e-3 && Math.abs(lane(f, 0).pos[2] - 1) < 1e-3 && Math.abs(lane(f, 1).pos[2] + 1) < 1e-3),
          'two marbles run through the two wings side by side, each on its own rails', `${wing.length} frames`);
        const inside = wing.filter((f) => Math.abs(lane(f, 0).pos[0]) < 0.49), dx = inside.slice(1).map((f, i) => (lane(f, 0).pos[0] - lane(inside[i], 0).pos[0]) / (f.t - inside[i].t));
        check(inside.length > 80 && dx.every((v) => Math.abs(v - v0) < 0.02) && inside.every((f) => [0, 1].every((l) => Math.abs(lane(f, l).size - 1) < 1e-3)) && Math.max(...wing.map((f) => lane(f, 0).pos[0])) > 0.5,
          'the wing marbles roll straight through, port to port, untouched: same speed, same size', `${Math.min(...dx).toFixed(3)} .. ${Math.max(...dx).toFixed(3)} tiles/s`);
        const under = wing.filter((f) => Math.abs(lane(f, 0).pos[0]) < A.archDepth / 2), gap = Math.min(...under.map((f) => A.wings[0].arch[2] + A.archInnerR - (lane(f, 0).pos[1] + SP.marbleR)));
        check(under.length > 10 && gap > 0.10, 'they pass under the pickup arches with room to spare', `${gap.toFixed(3)} over the marble, ${under.length} frames under an arch`);
        // the order of events: arches flare -> the pulse runs in along both couplers -> the ring lights -> the orb grows -> it is fired
        const iArch = sc.findIndex((f) => f.reson.arch[0] > 0.3 && f.reson.arch[1] > 0.3), iRun = sc.findIndex((f) => f.reson.run >= 0), iCpl = sc.findIndex((f) => f.reson.coupler[0] > 0.5 && f.reson.coupler[1] > 0.5);
        const iRing = sc.findIndex((f) => f.reson.ring > 0.25), iBorn = sc.findIndex((f) => lane(f, 2)), iFire = sc.findIndex((f) => lane(f, 2) && lane(f, 2).phase === 'launch');
        check(iArch > 0 && iArch <= iRun && iRun < iCpl && iCpl < iRing && iRing <= iBorn && iBorn < iFire,
          'both arches flare, the pulse runs in along both couplers, the core ring lights, a third orb grows in the dish, and it is fired', `frames ${iArch} <= ${iRun} < ${iCpl} < ${iRing} <= ${iBorn} < ${iFire}`);
        const runs = sc.filter((f) => f.reson.run >= 0).map((f) => f.reson.run), peakA = Math.max(...sc.map((f) => Math.min(...f.reson.arch)));
        check(runs.length >= 8 && runs.every((r, i) => !i || r > runs[i - 1]) && peakA > 0.97 && sc.some((f) => f.reson.arch.every((a) => a < 0.02) && f.reson.coupler.every((c) => c < 0.02) && f.reson.ring < 0.02 && f.reson.run < 0),
          'the pulse travels inward once per pass; arches, couplers and ring are all dark again when the piece idles', `${runs.length} frames of ripple, arch peak ${peakA}`);
        const lamp = (t) => page.evaluate(`(() => { window.viewer.sample(${t}); const m = window.viewer.lib.resonator.mats; return ['ArchLeftGlow', 'ArchRightGlow', 'CouplerLeftGlow', 'CouplerRightGlow', 'CoreRingGlow'].map((n) => m[n].emissiveIntensity); })()`);
        const iPeakA = sc.reduce((b, f, i) => (f.reson.arch[0] > sc[b].reson.arch[0] ? i : b), 0), iPeakR = sc.reduce((b, f, i) => (f.reson.ring > sc[b].reson.ring ? i : b), 0);
        const hotA = await lamp(sc[iPeakA].t), hotC = await lamp(sc[iCpl + 3].t), hotR = await lamp(sc[iPeakR].t), idle = await lamp(sc[295].t);
        check(hotA[0] > 5 && hotA[1] > 5 && hotC[2] > 4 && hotC[3] > 4 && hotR[4] > 4 && idle.every((v) => v < 1.1),
          'arch arcs, coupler bars and the core ring flare far over the bloom threshold, and idle as dull amber', `arch ${hotA[0].toFixed(2)}, coupler ${hotC[2].toFixed(2)}, ring ${hotR[4].toFixed(2)}, idle ${idle[0].toFixed(2)}`);
        const three = sc.filter((f) => [0, 1, 2].every((l) => lane(f, l) && lane(f, l).size > 0.9));
        check(three.length > 40, 'all three marbles are in play together', `${three.length} frames (${(three.length * P / 300).toFixed(2)} s) with three full-size marbles`);
        const seated = sc.filter((f) => lane(f, 2) && lane(f, 2).phase === 'seated'), launch = sc.filter((f) => lane(f, 2) && lane(f, 2).phase === 'launch').map((f) => lane(f, 2));
        check(seated.length > 30 && seated.every((f) => Math.hypot(lane(f, 2).pos[0], lane(f, 2).pos[2]) < 1e-4 && Math.abs(lane(f, 2).pos[1] - A.core.marbleRest[2]) < 0.002) && Math.abs(seated[seated.length - 1].reson.seat - 1) < 0.02
          && sc.some((f) => f.reson.seat === 0), 'the induced orb grows seated in the golden dish, the dish glows under it and goes dark when it has left', `${seated.length} frames seated`);
        check(launch.length > 30 && launch.every((m) => Math.abs(m.size - A.core.grow) < 1e-3) && Math.abs(A.core.grow - 1.12) < 1e-9, 'the induced orb is 12 % larger than the two that made it', `size ${launch[0].size}`);
        // (its way out, in the plane of the exit: over the coil, down onto the rails outside the bezel's gap)
        const r = SP.marbleR * A.core.grow, seg = [[A.core.coilInnerR, A.core.coilZ[0]], [A.core.coilR, A.core.coilZ[1]]];
        const dist = (m) => { const [a, b] = seg, t = Math.max(0, Math.min(1, ((m.pos[0] - a[0]) * (b[0] - a[0]) + (m.pos[1] - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2)));
          return Math.hypot(m.pos[0] - a[0] - t * (b[0] - a[0]), m.pos[1] - a[1] - t * (b[1] - a[1])) - r; };
        const clear = Math.min(...launch.map(dist)), far = Math.max(...launch.map((m) => m.pos[0])), wide = Math.max(...launch.map((m) => Math.abs(m.pos[2])));
        const C = A.core, lipX = Math.sqrt(C.coilR ** 2 - (C.railGauge / 2 - C.railR) ** 2);
        check(C.lipZ === C.bedZ && C.coilZ[0] < C.lipZ && C.railStart > lipX && C.socketRimZ < C.coilZ[0],
          'the lip of the copper bowl is flush with the slate bed of the exit (no step), and the exit rails start outside it: nothing cuts the copper',
          `lip and bed at z ${C.lipZ}, bowl ${((C.lipZ - C.coilZ[0]) * 1000).toFixed(0)} mm deep, rails from x ${C.railStart} (the lip is at ${lipX.toFixed(4)} there)`);
        const railGap = Math.min(...launch.map((m) => Math.hypot(Math.max(C.railStart - m.pos[0], 0), Math.hypot(C.railGauge / 2, m.pos[1] - C.railZ)) - C.railR - r));
        const dishGap = Math.min(...launch.map((m) => Math.min(Math.hypot(C.cup[0] - m.pos[0], m.pos[1] - C.cup[1]), Math.hypot(C.socketR - m.pos[0], m.pos[1] - C.socketRimZ)) - r));
        check(dishGap > 0.001 && railGap > -2e-4, 'the orb leaves the bowl without touching the dish, and comes down on the rails only once it is over them',
          `${(dishGap * 1000).toFixed(1)} mm clear of the dish, ${(railGap * 1000).toFixed(2)} mm off the rails at the closest`);
        check(clear > 0 && far > 0.49 && wide < 1e-4 && A.core.exitGap > r + 0.03, 'it is lifted out of the copper bowl, out through the gap in the bezel and down the +X exit rails to the port', `${clear.toFixed(4)} clear of the coil, reaches x ${far.toFixed(3)}, gap ${(2 * A.core.exitGap).toFixed(3)} for a ${(2 * r).toFixed(3)} orb`);
        const after = sc.filter((f) => lane(f, 2) && lane(f, 2).phase === 'track');
        check(after.length > 5 && after.every((f) => lane(f, 2).pos[0] > 0.49), 'it rolls on out of the core port, like the other two out of theirs');
        const both = three[Math.floor(three.length * 0.12)];
        await page.evaluate(`window.viewer.setTime(${both.t})`); s = await state();
        check(s.orbs === 3 && s.marbles.length === 3, 'all three marbles light the piece: three sets of decals (shadow, light pool) and mirror images', `${s.orbs} marbles with decals`);
      } else if (type === 'shuttle_2x') {
        // two periods: the carriage over track A for one pair of marbles, over track B for the next
        const sc2 = await page.evaluate(`(() => { const out = []; for (let i = 0; i <= 600; i++) out.push(window.viewer.sample(30 + ${2 * P} * i / 600)); return out; })()`);
        const M = await page.evaluate('(() => { const m = window.viewer.lib.shuttle_2x.meta; return { cells: m.cells, ports: m.ports, posed: m.posed, movers: m.movers, A: m.anchors }; })()');
        const A = M.A, SP = await page.evaluate('window.viewer.manifest.spec'), v0 = await page.evaluate('window.viewer.T.v0');
        check(M.cells.map((c) => c.join()).join(' ') === '0,0 0,1' && M.ports.length === 4 && M.ports.filter((p) => p.role === 'in' && p.side === 'W').length === 2 && M.ports.filter((p) => p.role === 'out' && p.side === 'E').length === 2,
          'the piece is two cells side by side with four ports: a straight track through each', M.ports.map((p) => `${p.side}@${p.cell.join()}`).join(' '));
        check(['ShuttleHead', 'ShuttleLED'].every((n) => M.movers.includes(n) && M.posed.includes(n)), 'the carriage and its strips are the two moving parts', M.movers.join(' '));
        // (three.js: x = piece x, z = -piece y; the piece's origin cell, track A, stands at z = +1, track B at z = 0. k = 10, 11: the two pairs)
        const zOf = [1, 0], pair = (f, k) => f.marbles.filter((m) => m.k === k), dbl = (f, k) => pair(f, k).find((m) => m.lane === k % 2), plain = (f, k) => pair(f, k).find((m) => m.lane !== k % 2);
        // (docked: from the moment the pair appears until the orb under the carriage has rolled clear of it)
        const docked = (k) => sc2.filter((f) => dbl(f, k) && dbl(f, k).pos[0] < A.head.hx + SP.marbleR * A.grow);
        check([10, 11].every((k) => docked(k).length > 80 && docked(k).every((f) => !f.shuttle.moving && Math.abs(f.shuttle.f - k % 2) < 1e-9 && f.shuttle.lane === k % 2)),
          'the carriage is docked over track A while the first orb passes under it, over track B for the second', `f ${docked(10)[0].shuttle.f} / ${docked(11)[0].shuttle.f}, ${docked(10).length} / ${docked(11).length} frames`);
        const both = (k) => sc2.filter((f) => dbl(f, k) && plain(f, k));
        check([10, 11].every((k) => both(k).length > 100 && both(k).every((f) => Math.abs(dbl(f, k).pos[2] - zOf[k % 2]) < 1e-3 && Math.abs(plain(f, k).pos[2] - zOf[1 - k % 2]) < 1e-3)),
          'each pair runs the two tracks together: one under the carriage, one on the open track', `${both(10).length} / ${both(11).length} frames with both`);
        const grown = (k) => { const run = sc2.filter((f) => dbl(f, k)).map((f) => dbl(f, k)); const a = run.filter((m) => m.pos[0] < -0.2 && m.pos[0] > -0.49), b = run.filter((m) => m.pos[0] > 0.2 && m.pos[0] < 0.49);
          return { before: a[a.length - 1], after: b[0], mono: run.filter((m) => Math.abs(m.pos[0]) < 0.49).every((m, i, r) => !i || m.size >= r[i - 1].size - 1e-9), n: run.length }; };
        const gA = grown(10), gB = grown(11);
        check([gA, gB].every((g) => g.before && g.after && Math.abs(g.before.size - 1) < 1e-3 && Math.abs(g.after.size - A.grow) < 1e-3 && g.mono) && Math.abs(A.grow - 1.18) < 1e-9,
          'both doubled orbs go in at full size and come out 18 % larger: on track A, then on track B', `A ${gA.before.size} -> ${gA.after.size}, B ${gB.before.size} -> ${gB.after.size}`);
        check([gA, gB].every((g) => g.after.glow > g.before.glow + 0.3 && g.after.pos[1] > g.before.pos[1] + 0.01), 'a doubled orb glows brighter and rides higher on the same rails', `glow ${gA.before.glow} -> ${gA.after.glow}, ride ${gA.before.pos[1]} -> ${gA.after.pos[1]}`);
        const plains = [10, 11].flatMap((k) => sc2.filter((f) => plain(f, k) && Math.abs(plain(f, k).pos[0]) < 0.49).map((f) => plain(f, k)));
        check(plains.length > 200 && plains.every((m) => Math.abs(m.size - 1) < 1e-3 && Math.abs(m.pos[1] - SP.marbleRideZ) < 1e-4), 'the orb on the open track rolls past its ring as it came', `${plains.length} frames`);
        // clearances: the orb under the carriage, and the carriage over everything it crosses
        const inTunnel = [10, 11].flatMap((k) => sc2.filter((f) => dbl(f, k) && Math.abs(dbl(f, k).pos[0]) < A.head.hx).map((f) => dbl(f, k)));
        const roof = Math.min(...inTunnel.map((m) => A.head.tunnelTop - (m.pos[1] + SP.marbleR * m.size))), side = A.head.tunnelHw - SP.marbleR * A.grow;
        check(inTunnel.length > 40 && roof > 0.03 && side > 0.03 && A.clearanceOverRims > 0.01 && A.rodZ - A.bearingR - A.grownTopZ > 0.05,
          'the orb passes through the tunnel with room to spare; the carriage clears both rims and both pairs of rails; the rods pass over a grown orb', `roof ${roof.toFixed(3)}, side ${side.toFixed(3)}, rims ${A.clearanceOverRims}, rods ${(A.rodZ - A.bearingR - A.grownTopZ).toFixed(3)}`);
        // the carriage as built: measured off the ShuttleHead mesh in the library (docked over track A; three.js z = -y)
        const box = await page.evaluate(`(() => { const o = window.viewer.lib.shuttle_2x.scene.getObjectByName('ShuttleHead'), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
          o.traverse((m) => { if (!m.isMesh) return; const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) [p.getX(i), p.getY(i), p.getZ(i)].forEach((v, a) => { lo[a] = Math.min(lo[a], v); hi[a] = Math.max(hi[a], v); }); });
          return { lo, hi, mats: Object.keys(window.viewer.lib.shuttle_2x.mats) }; })()`);
        const Hd = A.head, noseEnd = box.hi[2], tailEnd = -box.lo[2], wide = box.hi[0] - box.lo[0];
        check(Math.abs(noseEnd - Hd.dockNose) < 2e-3 && Math.abs(tailEnd - Hd.dockTail) < 2e-3 && Math.abs(wide - 2 * Hd.hx) < 2e-3 && Hd.nose > Hd.tail + 0.08 && (Hd.nose + Hd.tail) / wide > 1.6,
          'the carriage is oblong along the rods and not symmetric: a long pointy nose toward track A\'s stanchion, a blunt tail toward track B\'s',
          `housing ${(Hd.nose + Hd.tail).toFixed(3)} long x ${wide.toFixed(3)} wide; nose ${Hd.nose} / tail ${Hd.tail} from the tunnel; with bushes and tubes ${noseEnd.toFixed(3)} / ${tailEnd.toFixed(3)}`);
        check(Hd.tubeUnderBevel[0] > 0.01 && Hd.tubeUnderBevel[1] < 0.04 && Hd.topHx > Hd.noseHx + 0.005 && Hd.topHx < 0.7 * Hd.hx && Hd.topHxTail < 0.6 * Hd.topHx && Hd.bayHx < Hd.topHxTail && Hd.crownZ > Hd.tunnelTop + 0.03 && Hd.bayHx < Hd.topHx && A.rodX < 0.0505 && A.rodR >= 0.015,
          'the flat top is wider than the nose face at the nose and narrows toward the tail; the two bronze tubes the carriage rides on lie under the facets that narrow it and show in the openings cut in them',
          `rods r ${A.rodR} at +-${A.rodX}, tubes r ${A.bearingR}, ${(Hd.tubeUnderBevel[0] * 1000).toFixed(0)} to ${(Hd.tubeUnderBevel[1] * 1000).toFixed(0)} mm under each facet; top ${(2 * Hd.topHx).toFixed(3)} wide at the nose, ${(2 * Hd.topHxTail).toFixed(3)} at the tail, of ${(2 * Hd.hx).toFixed(3)} (nose face ${(2 * Hd.noseHx).toFixed(3)}), opening in it ${(2 * Hd.bayHx).toFixed(3)}`);
        // (the stanchions are static: they are the one part of the gunmetal batch; what they are made of is in the metadata)
        const stanch = await batchOf('shuttle_2x', 'Stanchions');
        const posts = await page.evaluate(`(() => { const L = window.viewer.lib.shuttle_2x, o = L.scene.getObjectByName('${stanch}'), lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
          const names = Object.values(L.meta.batches).filter((b) => b.parts.includes('Stanchions')).map((b) => L.meta.clones[b.material] || b.material);
          o.traverse((m) => { if (!m.isMesh) return; const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) { const k = p.getZ(i) > -0.5 ? 0 : 1, v = Math.abs(p.getZ(i) + (k ? 1 : 0)); lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); } });
          return { names, lo, hi }; })()`);
        check(stanch && posts.names.length > 0 && !posts.names.some((n) => /Brass/.test(n)) && Math.abs(posts.lo[0] - posts.lo[1]) < 1e-4 && Math.abs(posts.hi[0] - posts.hi[1]) < 1e-4,
          'the two stanchions are the same and carry no brass: the bronze is all on the carriage', `materials ${[...new Set(posts.names)].join(' ')}; both reach from ${posts.lo[0].toFixed(3)} to ${posts.hi[0].toFixed(3)} from their track`);
        // the slide: smooth, one way then back, and never over a marble
        const slides = [10, 11].map((k) => sc2.filter((f) => f.shuttle.moving && f.shuttle.k === k).map((f) => f.shuttle.f));
        const smoothRun = (r, up) => r.length > 60 && r.every((v, i) => !i || (up ? v >= r[i - 1] : v <= r[i - 1]) && Math.abs(v - r[i - 1]) < 0.04) && Math.abs(r[r.length - 1] - r[0]) > 0.99;
        check(smoothRun(slides[0], true) && smoothRun(slides[1], false), 'between pairs the carriage slides along the rods from track A to track B, and back after the next pair, in small steps', `${slides[0].length} + ${slides[1].length} frames, largest step ${Math.max(...slides[0].map((v, i, r) => (i ? v - r[i - 1] : 0))).toFixed(4)}`);
        const reach = SP.marbleR * A.grow, swept = sc2.filter((f) => f.shuttle.moving && f.marbles.some((m) => Math.abs(m.pos[0]) < A.head.hx + SP.marbleR * m.size && (1 - m.pos[2]) - f.shuttle.f > -A.head.nose - reach && (1 - m.pos[2]) - f.shuttle.f < A.head.tail + reach));
        check(swept.length === 0 && sc2.some((f) => f.shuttle.moving && f.marbles.length > 0), 'it sets off while the marbles are still rolling out, and never sweeps over one', `${swept.length} frames in the way`);
        const headZ = (t) => page.evaluate(`(() => { window.viewer.sample(${t}); const o = window.viewer.scene.getObjectByName('ShuttleHead'), l = window.viewer.scene.getObjectByName('ShuttleLED'); return [o.position.z, l.position.z]; })()`);
        const hz0 = await headZ(sc2.find((f) => pair(f, 10).length).t), hz1 = await headZ(sc2.find((f) => pair(f, 11).length).t), hzm = await headZ(sc2.find((f) => f.shuttle.moving && Math.abs(f.shuttle.f - 0.5) < 0.05).t);
        check(Math.abs(hz0[0]) < 1e-9 && Math.abs(hz1[0] + 1) < 1e-9 && hzm[0] < -0.4 && hzm[0] > -0.6 && [hz0, hz1, hzm].every((h) => h[0] === h[1]),
          'the ShuttleHead part itself (and ShuttleLED with it) is one tile further along the rods over track B', `z ${hz0[0]} -> ${hzm[0].toFixed(3)} -> ${hz1[0]}`);
        // lights: the strips flare with the orb under them; the ring under the carriage is the bright one
        const lamp = (t) => page.evaluate(`(() => { window.viewer.sample(${t}); const m = window.viewer.lib.shuttle_2x.mats; return ['ShuttleGlow', 'PadLeftGlow', 'PadRightGlow'].map((n) => m[n].emissiveIntensity); })()`);
        const peak = (k) => sc2.reduce((b, f, i) => (f.shuttle.k === k && f.shuttle.flare > sc2[b].shuttle.flare ? i : b), sc2.findIndex((f) => f.shuttle.k === k));
        const hotA = await lamp(sc2[peak(10)].t), hotB = await lamp(sc2[peak(11)].t), idle = await lamp(sc2[295].t);
        check(sc2[peak(10)].shuttle.flare > 0.97 && sc2[peak(11)].shuttle.flare > 0.97 && hotA[0] > 5 && hotB[0] > 5 && idle[0] < 1 && Math.abs(dbl(sc2[peak(10)], 10).pos[0]) < 0.03,
          'the emerald strips flare far over the bloom threshold as each doubled orb passes under the carriage, and idle dull', `flare ${hotA[0].toFixed(2)} / ${hotB[0].toFixed(2)}, idle ${idle[0].toFixed(2)}`);
        check(hotA[1] > 4 && hotA[1] > 2.5 * hotA[2] && hotB[2] > 4 && hotB[2] > 2.5 * hotB[1] && hotA[2] > 1 && hotB[1] > 1,
          'the ring under the docked carriage is the bright one, the other a dim glow: they swap with the carriage', `A docked ${hotA[1].toFixed(2)} / ${hotA[2].toFixed(2)}, B docked ${hotB[1].toFixed(2)} / ${hotB[2].toFixed(2)}`);
        // the frame of the concept: carriage over B, its orb just out of the tunnel, the other one at the ring of track A
        const shotAt = sc2.find((f) => dbl(f, 11) && dbl(f, 11).pos[0] > 0.18 && plain(f, 11));
        await page.evaluate(`window.viewer.setTime(${shotAt.t})`); s = await state();
        check(s.orbs === 2 && s.shuttle.f === 1 && Math.abs(plain(s, 11).pos[0]) < 0.12, 'both marbles of a pair light the piece (two sets of decals) while the carriage doubles the one on track B', `${s.orbs} orbs, open-track orb at x ${plain(s, 11).pos[0]}`);
      } else if (type === 'momentum_bend') {
        const A = await page.evaluate('window.viewer.lib.momentum_bend.meta.anchors');
        const peaks = [0, 1, 2, 3].map((j) => sc.reduce((b, f, i) => (f.bend.pulse[j] > b[0] ? [f.bend.pulse[j], i] : b), [0, 0]));
        check(peaks.every((p) => p[0] > 0.97) && peaks[0][1] < peaks[1][1] && peaks[1][1] < peaks[2][1] && peaks[2][1] < peaks[3][1],
          'the four coil LEDs flare one after the other as the marble passes each band', `frames ${peaks.map((p) => p[1]).join(' < ')}`);
        const lamp = (t) => page.evaluate(`(() => { window.viewer.sample(${t}); const m = window.viewer.lib.momentum_bend.mats; return [1, 2, 3, 4].map((n) => m['CoilGlow' + n].emissiveIntensity); })()`);
        const hot = await lamp(sc[peaks[1][1]].t), idle = await lamp(sc[280].t);
        check(hot[1] > 5 && hot[1] > 5 * idle[1] && idle.every((v) => v < 1), 'a flaring band is far over the bloom threshold; idle bands are a dull amber slit', `flare ${hot[1].toFixed(2)}, idle ${idle[1].toFixed(2)}`);
        const one = sc.map((f) => f.marbles.find((m) => m.k === 10)), v = (i) => (one[i] && one[i - 1] ? Math.hypot(one[i].pos[0] - one[i - 1].pos[0], one[i].pos[2] - one[i - 1].pos[2]) / (sc[i].t - sc[i - 1].t) : 0);
        const iIn = one.findIndex((m) => m && m.s > 0.14), iOut = one.findIndex((m) => m && m.s > A.bendEnd + 0.14);
        const vin = v(iIn + 1), vout = v(iOut + 1);
        check(iIn > 0 && iOut > iIn && Math.abs(vout / vin - A.gain) < 0.25 && one.slice(iIn, iOut).every((m, i, a) => !i || m.rush >= a[i - 1].rush),
          'the marble accelerates all the way round the bend: it leaves faster than it came in', `${vin.toFixed(2)} -> ${vout.toFixed(2)} tiles/s (x${(vout / vin).toFixed(2)}, gain ${A.gain})`);
        const inBend = one.filter((m) => m && m.s > 0.12 + A.bendStart + 0.01 && m.s < 0.12 + A.bendEnd - 0.01);
        // the track is banked: the cross-section turns about the inner lip of the trough (u = away from the bend centre)
        const SPB = await page.evaluate('window.viewer.manifest.spec'), sm = (x) => { x = Math.min(Math.max(x, 0), 1); return x * x * (3 - 2 * x); };
        const tip = (u, z, th) => [A.bank.pivot[0] + (u - A.bank.pivot[0]) * Math.cos(th) - (z - A.bank.pivot[1]) * Math.sin(th), A.bank.pivot[1] + (u - A.bank.pivot[0]) * Math.sin(th) + (z - A.bank.pivot[1]) * Math.cos(th)];
        const bankOf = (m) => { const phi = (m.s - 0.12 - A.bendStart) / (A.bendEnd - A.bendStart); return phi <= 0 || phi >= 1 ? 0 : A.bank.deg * Math.PI / 180 * sm(phi / A.bank.ramp) * sm((1 - phi) / A.bank.ramp); };
        let off = 0, seat = 0, top = 0;
        for (const m of inBend) {
          const th = bankOf(m), u = Math.hypot(m.pos[0] - A.bendCentre[0], -m.pos[2] - A.bendCentre[1]) - A.bendRadius, want = tip(0, SPB.marbleRideZ, th);
          off = Math.max(off, Math.abs(u - want[0]), Math.abs(m.pos[1] - want[1])); top = Math.max(top, th);
          for (const sgn of [-1, 1]) { const r = tip(sgn * A.railGauge / 2, A.railZ, th); seat = Math.max(seat, Math.abs(Math.hypot(u - r[0], m.pos[1] - r[1]) - Math.hypot(A.railGauge / 2, SPB.marbleRideZ - A.railZ))); }
        }
        const lift = Math.max(...inBend.map((m) => m.pos[1])) - SPB.marbleRideZ, flat = one.filter((m) => m && m.phase === 'track' && (m.s < 0.12 + A.bendStart || m.s > 0.12 + A.bendEnd));
        check(inBend.length > 20 && off < 1e-3 && seat < 1e-3 && inBend.every((m) => Math.abs(m.size - 1) < 1e-3),
          'it stays on both rails round the banked bend, the same size all the way', `${inBend.length} frames, ${(off * 1000).toFixed(2)} mm off the banked centre line, ${(seat * 1000).toFixed(2)} mm off the rails`);
        check(Math.abs(top * 180 / Math.PI - A.bank.deg) < 0.2 && lift > 0.012 && flat.length > 10 && flat.every((m) => Math.abs(m.pos[1] - SPB.marbleRideZ) < 1e-4),
          'the track is banked into the turn and dead flat at both ports', `${(top * 180 / Math.PI).toFixed(1)} deg over the middle (marble ${(lift * 1000).toFixed(1)} mm up), ${flat.length} flat frames outside the bend`);
        const partsB = await page.evaluate('Object.keys(window.viewer.lib.momentum_bend.meta.triangles)');           // the parts it is built from (they are batched per material in the .glb)
        check(!partsB.some((n) => /ExitClamps|Kerb|Trim/.test(n)) && ['Spine', 'Coil1', 'Coil4', 'ClampScrews', 'Stator'].every((n) => partsB.includes(n))
          && (A.spine.radius - A.spine.tubeR) * Math.sin(A.spine.endDeg * Math.PI / 180) > 0.03 && A.bendCentre[0] + A.clampFootR < 0.5 - 0.07 - 0.03,
          'plain kit track ends (no brackets, no kerb, no trim); the rubber tube and its clamps stay on the floor, clear of the rim',
          `tube ends ${((A.spine.radius - A.spine.tubeR) * Math.sin(A.spine.endDeg * Math.PI / 180) * 1000).toFixed(0)} mm short of the wall`);
        check(one[iOut].glow > one[iIn].glow + 0.4, 'the boosted marble glows brighter', `glow ${one[iIn].glow} -> ${one[iOut].glow}`);
        const trail = sc.findIndex((f) => f.bend.trail > 0.9), streak = sc.findIndex((f) => f.bend.streak > 0.5);
        check(trail > iIn && sc[iIn].bend.trail === 0 && streak > trail && sc.some((f) => f.bend.streak === 0 && f.bend.trail === 0),
          'a boost trail builds up behind the marble; a streak shoots out of the exit as it leaves, and both are gone when the tile idles', `trail @${trail}, streak @${streak}`);
        await page.evaluate(`window.viewer.setTime(${sc[Math.max(streak - 4, trail)].t})`);
      } else {
        check(sc.some((f) => f.marbles.some((m) => m.phase === 'cup')), 'marble arrives in the aegis cup');
        const grip = sc.findIndex((f) => f.aegis.grip > 0.95), up = sc.findIndex((f) => f.aegis.rise > 0.95);
        check(grip > 0 && up > grip && sc.some((f) => f.aegis.grip < 0.02), 'the clamps close on the marble, then the plasma barrier forms', `grip @${grip}, barrier @${up}`);
        const open = sc.find((f) => f.aegis.grip < 0.02), mid = sc.filter((f) => f.aegis.swing > 0.02 && f.aegis.swing < 0.98);
        check(open && open.aegis.swing > 0.98 && open.aegis.lift > 0.98 && sc[grip].aegis.swing < 0.02 && sc[grip].aegis.lift < 0.02 && mid.length > 2 && mid.every((f) => f.aegis.lift <= f.aegis.swing),
          'open: arms swung out on their studs, heads lifted; closing: the heads drop only once the arms are in', `${mid.length} frames in motion`);
        const fizz = sc.filter((f) => f.aegis.rise > 0.02 && f.aegis.rise < 0.98);
        check(fizz.length > 4 && fizz.every((f) => f.aegis.paneVisible && f.aegis.paneScaleY === 1) && sc.some((f) => f.aegis.rise === 0 && !f.aegis.paneVisible),
          'the barrier fizzles in and out at full size (it never retracts), and is not drawn at all when off', `${fizz.length} fizzling frames`);
        const peak = Math.max(...sc.map((f) => f.aegis.shield));
        check(peak > 1.2 && sc.some((f) => f.aegis.shield === 0), 'LED bar and barrier flare, and go dark when the tile idles', `peak level ${peak}`);
        const held = sc.find((f) => f.aegis.rise > 0.95 && f.aegis.grip > 0.95);
        await page.evaluate(`window.viewer.setTime(${held ? held.t : 31.6})`);
      }
      await grab(page, `${out}_${type}.png`);
      await page.evaluate('window.viewer.play()');
      await page.keyboard.press('r');
      await until('s.spinDeg === -90 && s.lift === 0', `${type} settled at -90`); s = await state();
      check(s.spinDeg === -90 && s.lift === 0, `R rotates the ${type} tile 90 deg and settles`);
      if (type === 'shuttle_2x') {                         // the piece turns about the middle of the board (its track B cell), rods and carriage with it
        const stanch = await batchOf('shuttle_2x', 'Stanchions');
        const at = await page.evaluate(`['${stanch}', 'ShuttleHead'].map((n) => { const o = window.viewer.scene.getObjectByName(n), c = new o.position.constructor(), lo = c.clone().setScalar(Infinity), hi = c.clone().setScalar(-Infinity), p = c.clone();
          o.updateWorldMatrix(true, true); o.traverse((m) => { if (!m.isMesh) return; m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox;
            for (let k = 0; k < 8; k++) { p.set(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z).applyMatrix4(m.matrixWorld); lo.min(p); hi.max(p); } });
          return [hi.x - lo.x, hi.z - lo.z, (lo.x + hi.x) / 2, (lo.z + hi.z) / 2]; })`);
        check(at[0][0] > 1.6 && at[0][1] < 0.5 && Math.abs(Math.abs(at[0][2]) - 0.5) < 0.02 && Math.abs(at[0][3]) < 0.02,
          'R turns the whole 1x2 piece: the gantry now runs along X, from the middle cell of the board to its neighbour', `gantry ${at[0][0].toFixed(2)} x ${at[0][1].toFixed(2)}, centred at ${at[0][2].toFixed(2)}, ${at[0][3].toFixed(2)}`);
        await until('!s.cache.aoStale && s.cache.aoFade === 1 && !s.shuttle.moving', 'GTAO back after the turn, carriage docked');
        await until('s.shuttle.moving', 'the carriage slides on the turned piece'); s = await state();
        const c0 = s.cache;
        await until(`s.cache.drawn >= ${c0.drawn} + 3 && s.shuttle.moving`, 'three frames of the slide'); s = await state();
        check(s.cache.shadowBakes === c0.shadowBakes && s.cache.aoBakes === c0.aoBakes && s.cache.aoFade === 1 && s.cache.moverDraws - c0.moverDraws >= 3,
          'while the carriage slides, its own small shadow map follows it frame by frame; the shadow map and the GTAO buffer are not rebuilt (nothing snaps, nothing fades)',
          `${s.cache.drawn - c0.drawn} frames: movers' map +${s.cache.moverDraws - c0.moverDraws}, shadow +${s.cache.shadowBakes - c0.shadowBakes}, GTAO +${s.cache.aoBakes - c0.aoBakes}`);
        await until('!s.shuttle.moving', 'the carriage has docked'); const c1 = (await state()).cache;
        await until(`s.cache.drawn >= ${c1.drawn} + 4 && !s.shuttle.moving`, 'four frames docked'); s = await state();
        check(s.cache.shadowBakes === c1.shadowBakes && s.cache.aoBakes === c1.aoBakes, 'docked, both stay cached while the marbles roll', `${s.cache.drawn - c1.drawn} frames: shadow +${s.cache.shadowBakes - c1.shadowBakes}, GTAO +${s.cache.aoBakes - c1.aoBakes}`);
      }
      if (type === 'resonator') {                          // the whole bar turns about its centre cell
        const names = [await batchOf('resonator', 'ArchLeftLED'), await batchOf('resonator', 'ArchRightLED'), await batchOf('resonator', 'Socket')];   // (static parts: found as batches)
        const at = await page.evaluate(`${JSON.stringify(names)}.map((n) => { const o = window.viewer.scene.getObjectByName(n), c = new o.position.constructor(), p = c.clone(); let k = 0;
          o.updateWorldMatrix(true, true); o.traverse((m) => { if (m.isMesh) { m.geometry.computeBoundingBox(); c.add(m.geometry.boundingBox.getCenter(p).applyMatrix4(m.matrixWorld)); k++; } });
          return [c.x / k, c.z / k]; })`);
        check(Math.abs(Math.abs(at[0][0] - at[1][0]) - 2) < 0.05 && Math.abs(at[0][1] - at[1][1]) < 0.05 && Math.hypot(at[2][0], at[2][1]) < 0.02,
          'R turns the whole 3-cell bar about its centre cell: the wings now lie along X, the core has not moved', `arches at x ${at[0][0].toFixed(2)} / ${at[1][0].toFixed(2)}, core at ${at[2].map((v) => v.toFixed(3)).join(', ')}`);
      }
      await until('!s.cache.aoStale && s.cache.aoFade === 1', 'GTAO back after the turn');
      const iso = (await state()).cam;
      await page.keyboard.press('o');
      await page.mouse.move(384, 384); await page.mouse.down();
      await page.mouse.move(520, 330, { steps: 12 }); await page.mouse.up();
      await until(`s.orbit && Math.abs(s.cam[0] - ${iso[0]}) > 0.5`, 'orbit moved the camera'); s = await state();
      check(s.orbit && Math.abs(s.cam[0] - iso[0]) > 0.5, `O orbits (${type})`); await grab(page, `${out}_orbit_${type}.png`);
      await page.keyboard.press('o');
      await until(`!s.orbit && !s.returning && s.cam.every((v, i) => Math.abs(v - [${iso}][i]) < 0.002)`, 'camera back at iso'); s = await state();
      check(!s.orbit && s.cam.every((v, i) => Math.abs(v - iso[i]) < 0.002), `O returns to the locked iso camera (${type})`);
      await page.click(`button[data-view="${type}"]`); s = await state();
      check(s.view === type, `the ${type} button works`);
    }
    await page.keyboard.press('0');

    // --- R: 90 deg rotation of a solo tile
    await page.keyboard.press('2');
    const v0 = (await state()).cache.drawn;
    await until(`s.cache.drawn >= ${v0} + 2`, 'the view switch has been drawn');         // (its own rebuild is not the turn's)
    const q0 = (await state()).cache;
    await page.keyboard.press('r');
    await until('s.lift > 0.008 && s.spinDeg < -5', 'mid turn'); s = await state();
    check(s.cache.aoBakes === q0.aoBakes && s.cache.shadowBakes === q0.shadowBakes && !s.cache.lastAO && !s.cache.lastShadow,
      'a turning tile rebuilds neither the GTAO buffer nor the full shadow map', `GTAO +${s.cache.aoBakes - q0.aoBakes}, shadow +${s.cache.shadowBakes - q0.shadowBakes}`);
    check(s.cache.aoStale && s.cache.aoFade < 1, 'the stale GTAO is faded out of the picture while the tile turns', `fade ${s.cache.aoFade}`);
    check(s.cache.lastLight && s.cache.shadowLight > q0.shadowLight && s.cache.shadowMap === 1024, 'the turning tile keeps a light (half-size) shadow map', `${s.cache.shadowLight - q0.shadowLight} light maps, ${s.cache.shadowMap} px`);
    const midInfo = await page.evaluate('window.viewer.info()');
    check(midInfo.movingCalls > 0 && midInfo.movingCalls < 70, 'a frame of the turn stays under 70 draw calls (it was 93: full shadow map + full GTAO)', `${midInfo.movingCalls} calls, ${midInfo.movingTriangles} triangles`);
    await until('s.spinDeg === -90 && s.lift === 0', 'settled at -90'); s = await state();
    check(s.spinDeg === -90 && s.lift === 0, 'R rotates the solo tile 90 deg and settles', `spin ${s.spinDeg}`);
    check(s.cache.aoBakes === q0.aoBakes + 1 && s.cache.shadowBakes === q0.shadowBakes + 1 && s.cache.shadowMap === 2048 && !s.cache.aoStale,
      'the turn ends on exactly one clean rebuild of the shadow map and the GTAO buffer', `GTAO +${s.cache.aoBakes - q0.aoBakes}, shadow +${s.cache.shadowBakes - q0.shadowBakes}, ${s.cache.shadowMap} px`);
    await grab(page, `${out}_rot90.png`);
    await page.keyboard.press('r');                                 // (a forced frame, like this capture, is always complete: full shadow map, fresh GTAO)
    await until('s.lift > 0.008 && s.spinDeg < -95', 'mid second turn'); await grab(page, `${out}_rot_mid.png`);
    await until('s.spinDeg === -180 && s.lift === 0', 'settled at -180');
    const r0 = (await state()).cache;
    await until(`s.cache.drawn >= ${r0.drawn} + 3`, 'three frames after the turn'); s = await state();
    check(s.cache.shadowBakes === r0.shadowBakes && s.cache.aoBakes === r0.aoBakes, 'once it has settled, both are cached again');
    await page.keyboard.press('r'); await page.keyboard.press('r');
    await until('s.spinDeg === -360 && s.lift === 0', 'full turn'); s = await state();
    check(s.spinDeg === -360, 'R x4 = full turn');

    // --- O: free orbit and back, on a solo view and on the board
    for (const key of ['2', '0']) {
      await page.keyboard.press(key);
      const d0 = (await state()).cache.drawn;
      await until(`s.cache.drawn >= ${d0} + 2`, 'the view switch has been drawn');       // (its own rebuild is not the camera's)
      const iso = (await state()).cam, o0 = (await state()).cache;
      await page.keyboard.press('o');
      await page.mouse.move(384, 384); await page.mouse.down();
      await page.mouse.move(520, 330, { steps: 12 }); await page.mouse.up();
      await until(`s.orbit && Math.abs(s.cam[0] - ${iso[0]}) > 0.5`, 'orbit moved the camera'); s = await state();
      check(s.orbit && Math.abs(s.cam[0] - iso[0]) > 0.5, `O orbits (${s.view})`); await grab(page, `${out}_orbit_${s.view}.png`);
      // (software GL draws a few frames a second: the camera "settles" between two mouse events, so the
      //  number of re-traces is not asserted here, only that each one waited for a still camera)
      await until('!s.cache.aoStale && s.cache.aoFade === 1', 'GTAO re-traced and faded back in once the camera is still'); s = await state();
      const moved = s.cache.drawn - o0.drawn;
      check(s.cache.aoBakes > o0.aoBakes && s.cache.aoBakes - o0.aoBakes < moved && s.cache.shadowBakes === o0.shadowBakes && s.cache.shadowLight === o0.shadowLight,
        `an orbiting camera suspends the GTAO, re-traces it when it settles and never touches the shadow map (${s.view})`, `${moved} frames, GTAO +${s.cache.aoBakes - o0.aoBakes}, shadow +${s.cache.shadowBakes - o0.shadowBakes}`);
      await page.keyboard.press('o');
      await until(`!s.orbit && !s.returning && s.cam.every((v, i) => Math.abs(v - [${iso}][i]) < 0.002)`, 'camera back at iso'); s = await state();
      check(!s.orbit && s.cam.every((v, i) => Math.abs(v - iso[i]) < 0.002), `O returns to the locked iso camera (${s.view})`);
    }

    // --- Space: pause / resume; a paused, still view draws nothing at all
    await until('!s.cache.aoStale && s.cache.aoFade === 1', 'GTAO back after the camera returned');
    await page.keyboard.press('Space'); const t0 = (await state()).t;
    await page.waitForTimeout(1500); const p0 = (await state()).cache;       // (the frame in flight when Space was pressed has landed)
    await page.waitForTimeout(700); s = await state();
    check(s.paused && s.t === t0, 'Space pauses', `t ${s.t}`);
    check(s.cache.drawn === p0.drawn && s.cache.skipped > p0.skipped, 'paused and still: nothing is redrawn (render on demand)', `drawn +${s.cache.drawn - p0.drawn}, skipped +${s.cache.skipped - p0.skipped}`);
    await page.keyboard.press('Space'); await until(`!s.paused && s.t > ${t0} + 0.05`, 'resumed'); s = await state();
    check(!s.paused && s.t > t0, 'Space resumes', `t ${s.t}`);

    // --- B / G / V: live A/B of the post chain, and each one really changes the picture
    await page.keyboard.press('Space');
    await page.evaluate('window.viewer.setTime(32.17)');          // cannon firing, arches lit, three marbles out
    s = await state();
    check(s.orbs >= 2, 'moving marbles get their decals (shadow, contact, light pool) and are in the metals\' gleam grid', `${s.orbs} marbles with decals`);
    const frame = () => page.evaluate('window.viewer.dataURL()');
    const base = await frame();
    // the cached frame is the frame: forcing a full rebuild of shadow map + GTAO gives the same picture
    const b0 = (await state()).cache;
    const rebuilt = await page.evaluate('(() => { const S = window.viewer.STATIC; S.shadow = S.ao = S.told = true; return window.viewer.dataURL(); })()');
    s = await state();
    check(s.cache.shadowBakes === b0.shadowBakes + 1 && s.cache.aoBakes === b0.aoBakes + 1 && rebuilt === base, 'a forced rebuild of shadow map + GTAO reproduces the cached frame bit for bit');
    for (const [key, name] of [['b', 'bloom'], ['g', 'gtao'], ['v', 'vignette']]) {
      await page.keyboard.press(key); s = await state();
      const off = await frame();
      check(!s.fx[name] && off !== base, `${key.toUpperCase()} switches ${name} off (picture changes)`);
      await page.keyboard.press(key); s = await state();
      check(s.fx[name] && (await frame()) === base, `${key.toUpperCase()} switches ${name} back on (picture restored)`);
    }
    await page.click('#btn-bloom'); s = await state(); check(!s.fx.bloom, 'bloom button works'); await page.click('#btn-bloom');
    await page.keyboard.press('Space');

    // --- buttons do the same as the keys
    await page.click('button[data-view="rail_cannon"]'); s = await state();
    check(s.view === 'rail_cannon', 'view buttons work');
    await page.click('#btn-pause'); s = await state(); check(s.paused, 'pause button works'); await page.click('#btn-pause');
    await page.click('button[data-view="board"]');

    const fps = await page.evaluate(`new Promise((res) => { let n = 0; const t0 = performance.now(); const tick = () => { n++; performance.now() - t0 < 2000 ? requestAnimationFrame(tick) : res(+(n / 2).toFixed(1)); }; requestAnimationFrame(tick); })`);
    console.log('info', JSON.stringify(await page.evaluate('window.viewer.info()')), 'fps(this GL backend)', fps, JSON.stringify(await page.evaluate('window.viewer.gl()')));

    // --- the duel: two 4x4 boards, every tile type at once (key D)
    await page.keyboard.press('Space'); s = await state();                 // (freeze it: the scans below set the clock themselves)
    if (!s.paused) await page.keyboard.press('Space');
    await page.keyboard.press('d'); s = await state();
    check(s.view === 'duel', 'D shows the duel view');
    await page.click('button[data-view="board"]'); await page.click('button[data-view="duel"]'); s = await state();
    check(s.view === 'duel', 'the Duel button works');
    check(s.loaded.length === 13 && s.types.length === 13, 'all 13 tile types are loaded and every one of them stands on the two boards', s.types.join(' '));
    check(s.placed >= 20 && s.placed <= 28, 'more than 20 tiles are placed (two 4x4 boards)', `${s.placed} tiles in ${s.circuits.length} circuits`);
    check(s.seamGap < 1e-6 && s.seamKink < 1e-9 && s.problems.length === 0, 'every circuit of the duel is continuous across its seams', `gap ${s.seamGap.toExponential(1)} kink ${s.seamKink.toExponential(1)}`);
    {
      // two periods of the frozen timeline (the gate and the shuttle alternate): how many marbles, and does one ever jump?
      const PD = s.period;
      const duel = await page.evaluate(`(() => { const w = window.viewer, P = ${PD}, out = { min: 99, max: 0, sum: 0, n: 0, jumps: [], seen: {} };
        const far = (a, list) => !list.some((b) => Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1], a.pos[2] - b.pos[2]) < 0.05);
        const hi = (k, v) => { out.seen[k] = Math.max(out.seen[k] ?? -1e9, v); }, lo = (k, v) => { out.seen[k] = Math.min(out.seen[k] ?? 1e9, v); };
        let prev = null;
        for (let t = 40; t < 40 + 2 * P; t += 0.01) {
          const f = w.sample(t), m = f.marbles;
          out.min = Math.min(out.min, m.length); out.max = Math.max(out.max, m.length); out.sum += m.length; out.n++;
          // a full-size marble that is there in one sample and nowhere near in the next has jumped (a piece hands its marble over: it must not)
          if (prev) { for (const a of prev) if (a.size > 0.6 && far(a, m)) out.jumps.push(t.toFixed(2)); for (const b of m) if (b.size > 0.6 && far(b, prev)) out.jumps.push(t.toFixed(2)); }
          prev = m;
          hi('plunger', f.pulse.plungerX); hi('bars', Math.min(...f.heavy.bars)); hi('arch', Math.max(...f.arches)); hi('bolt', f.cannon.bolt); hi('recoil', -f.cannon.recoil);
          hi('shield', f.aegis.shield); hi('grip', f.aegis.grip); hi('spark', f.splitter.flash); hi('coils', Math.max(...f.bend.pulse)); hi('streak', f.bend.streak);
          hi('gateHi', f.gate.f); lo('gateLo', f.gate.f); hi('carriageHi', f.shuttle.f); lo('carriageLo', f.shuttle.f); hi('flare', f.shuttle.flare); hi('ring', f.reson.ring); hi('wing', Math.max(...f.reson.arch));
        }
        out.mean = +(out.sum / out.n).toFixed(2); return out; })()`);
      check(duel.min >= 8 && duel.max <= s.pool && s.pool >= 64, 'at least 8 marbles are rolling at every instant; the pool holds 64 and no shader loops over them', `min ${duel.min}, mean ${duel.mean}, max ${duel.max}`);
      check(duel.jumps.length === 0, 'no marble ever jumps: the Resonator and the Shuttle hand theirs over to the circuits they feed without a seam', duel.jumps.slice(0, 6).join(' '));
      const z = duel.seen;
      check(z.plunger > 0.025 && z.bars > 0.9 && z.arch > 0.95 && z.bolt > 0.3 && z.recoil > 0.02 && z.shield > 0.9 && z.grip > 0.99 && z.spark > 0.5 && z.coils > 0.9 && z.streak > 0.5
        && z.gateHi === 1 && z.gateLo === 0 && z.carriageHi === 1 && z.carriageLo === 0 && z.flare > 0.9 && z.ring > 0.8 && z.wing > 0.95,
        'every mechanism runs: plungers, charge bars, arches, cannon bolts, shields and jaws, the splitter\'s spark, the bend\'s coils and streak, the gate\'s cam, the shuttle\'s carriage, the resonator',
        Object.entries(z).map(([k, v]) => `${k} ${+v.toFixed(2)}`).join(', '));
      // steady simulation: step the clock through two whole periods, drawing every frame. Nothing static may be rebuilt
      await page.evaluate('window.viewer.setTime(40)');
      const d0 = (await state()).cache;
      const stepped = await page.evaluate(`(() => { const w = window.viewer; let n = 0, calls = 0, most = 0; for (let t = 40.3; t < 40 + 2 * ${PD}; t += 0.05) { w.setTime(t); const i = w.info(); n++; calls += i.calls; most = Math.max(most, i.calls); } return { n, mean: Math.round(calls / n), most }; })()`);
      s = await state();
      check(s.cache.shadowBakes === d0.shadowBakes && s.cache.aoBakes === d0.aoBakes && s.cache.unasked.shadow === 0 && s.cache.unasked.ao === 0,
        '0 shadow-map rebuilds and 0 GTAO rebuilds while the duel runs (jaws, cams, carriage, plungers and barrels all move)', `${stepped.n} frames over two periods: shadow +${s.cache.shadowBakes - d0.shadowBakes}, GTAO +${s.cache.aoBakes - d0.aoBakes}, movers' map +${s.cache.moverDraws - d0.moverDraws}`);
      check(s.cache.moverDraws - d0.moverDraws >= stepped.n - 2 && s.cache.movers >= 20, 'the moving parts are grounded by their own map, redrawn as they move', `${s.cache.movers} moving casters, ${s.cache.moverMap} px`);
      const di = await page.evaluate('window.viewer.info()');
      check(di.batched.batches >= 20 && di.batched.merged >= 100, 'repeated static tiles are drawn as instanced batches', `${di.batched.merged} meshes in ${di.batched.batches} InstancedMesh`);
      check(stepped.most <= 335 && di.kitPrograms <= 10 && di.programs <= 44, 'the duel frame: draw calls and shader programs stay bounded', `${stepped.mean} calls a frame on average (most ${stepped.most}), ${Math.round(di.frameTriangles).toLocaleString()} triangles, ${di.kitPrograms} kit programs of ${di.programs}, ${di.textures} textures`);
      await page.evaluate('window.viewer.setTime(41.9)');
      await grab(page, `${out}_duel.png`);
      // and with the clock running
      await page.keyboard.press('Space');
      const r0 = (await state()).cache;
      await until(`!s.paused && s.cache.drawn >= ${r0.drawn} + 5`, 'five animated frames of the duel'); s = await state();
      check(s.cache.shadowBakes === r0.shadowBakes && s.cache.aoBakes === r0.aoBakes && s.marbles.length >= 8, 'running live: 8+ marbles, nothing rebuilt', `${s.cache.drawn - r0.drawn} frames, ${s.marbles.length} marbles`);
      await page.click('button[data-view="board"]');
    }

    // --- the same switches as query parameters (same tab, reloaded: one software-GL context at a time)
    await page.goto(BASE + '?size=512&ui=0&t=32.17&bloom=0&gtao=0&vig=0', { waitUntil: 'load' });
    await page.waitForFunction('window.viewer && window.viewer.ready', null, { timeout: 120000 });
    const f = (await state()).fx;
    check(!f.bloom && !f.gtao && !f.vignette, '?bloom=0&gtao=0&vig=0 start with the passes off', JSON.stringify(f));

    // --- cached vs. the old per-frame path, same frozen frame: the picture must not change
    const load = async (q) => { await page.goto(BASE + '?size=768&ui=0&t=32.17' + q, { waitUntil: 'load' }); await page.waitForFunction('window.viewer && window.viewer.ready', null, { timeout: 120000 }); return frame(); };
    const cachedShot = await load('');
    const cachedInfo = await page.evaluate('window.viewer.info()');
    const legacyShot = await load('&gtaoCache=0&shadowCache=0');
    s = await state();
    const legacyInfo = await page.evaluate('window.viewer.info()');
    check(!s.cache.gtao && !s.cache.shadow && s.cache.shadowAuto, '?gtaoCache=0&shadowCache=0 restore the per-frame shadow map + GTAO', JSON.stringify(s.cache));
    // default: marbles are shaded analytically and moving parts from their own map instead of by the shadow map + GTAO, so only they may differ
    // (3 marbles, ~40 px across at this size; the plunger and the barrel)
    const dd = await pixelDiff(cachedShot, legacyShot);
    check(dd.over <= 0.006 * dd.pixels, 'default cached frame matches the per-frame path everywhere but on the marbles and the moving parts', `max difference ${dd.max} / 255, ${dd.over} of ${dd.pixels} pixels (${(100 * dd.over / dd.pixels).toFixed(2)} %) differ by more than 4`);
    console.log(`board frame, per-frame path: ${legacyInfo.calls} calls, ${legacyInfo.frameTriangles} triangles; cached: ${cachedInfo.steadyCalls} calls, ${cachedInfo.steadyTriangles} triangles`);
    const dm = await pixelDiff(cachedShot, await load('&movers=0'));
    check(dm.over >= 20 && dm.over <= 0.004 * dm.pixels, 'the moving parts\' shadow is in the picture (?movers=0 takes it out, and nothing else)', `${dm.over} of ${dm.pixels} pixels differ by more than 4`);

    // --- the far ground (cheap material) meets the near ground (full kit material) without a seam
    const split = await load('&zoom=0.5&bloom=0'), whole = await (async () => { await load('&zoom=0.5&bloom=0&ground=full'); return frame(); })();
    const dg = await pixelDiff(split, whole);
    // (a seam would be a line of hundreds of pixels; a few lone pixels on the slab's silhouette flip with the ground's triangulation)
    check(dg.over <= 8, 'split ground (near: full material, far: no grain / shadow / marble loop) shows no seam', `${dg.over} of ${dg.pixels} pixels differ by more than 4 from the single full-material plane`);

    // --- interactive budget: a live window (no ?size=) on a 2x display, as on a MacBook
    await page.close();
    const live = await open('ui=0&perf=1', 0, { width: 1200, height: 750 }, 2);
    const li = await live.evaluate('window.viewer.info()'), hud = await live.evaluate(`document.getElementById('perf').textContent`), ls = await live.evaluate('window.viewer.state()');
    check(li.dpr === 2 && li.buffer[0] === 2400 && li.buffer[1] === 1500, 'live window on a 2x display renders at its native 2 device pixels per CSS pixel', `dpr ${li.dpr}, ${li.buffer.join('x')}`);
    check(li.fpsCap === 0 && li.msaa === 0 && li.aa === 'fxaa' && ls.fx.fxaa, 'live window on a 2x display: the display\'s refresh rate (no cap), no multisampling, FXAA in the composite', `cap ${li.fpsCap}, msaa ${li.msaa}x, aa ${li.aa}`);
    check(li.bloom[0] === 600 && li.bloom[1] === 375 && li.bloomLevels >= 6 && !li.bloomFast, 'the bloom is a pyramid that starts at a quarter of the frame', `${li.bloom.join('x')}, ${li.bloomLevels} levels`);
    check(ls.cache.aoBuffer[0] === 1200 && ls.cache.aoBuffer[1] === 750, 'the cached GTAO buffer is one texel per CSS pixel on a 2x display', ls.cache.aoBuffer.join('x'));
    check(/fps/.test(hud) && /display rate/.test(hud) && /dpr 2/.test(hud) && /gpu/.test(hud) && /cpu/.test(hud) && /steady/.test(hud) && /programs/.test(hud) && /marbles/.test(hud) && /during simulation/.test(hud) && /aa fxaa/.test(hud) && /pyramid/.test(hud) && /pool 64/.test(hud),
      '?perf=1 shows fps, gpu ms, cpu ms, steady draw calls and triangles, shader programs, marbles and their pool, shadow / GTAO rebuilds, target size, dpr, the anti-aliasing and the bloom pyramid');
    console.log(hud);
    const ticks = await live.evaluate(`new Promise((res) => { const d0 = window.viewer.PERF.frames; let n = 0; const tick = () => { ++n < 40 ? requestAnimationFrame(tick) : res([n, window.viewer.PERF.frames - d0]); }; requestAnimationFrame(tick); })`);
    check(ticks[1] <= ticks[0], 'never more than one frame per display refresh', `${ticks[1]} frames in ${ticks[0]} refreshes`);
    await live.goto(BASE + '?ui=0&aa=msaa&bloom=fast', { waitUntil: 'load' });
    await live.waitForFunction('window.viewer && window.viewer.ready', null, { timeout: 120000 });
    const la = await live.evaluate('window.viewer.info()'), las = await live.evaluate('window.viewer.state()');
    check(la.aa === 'msaa' && la.msaa === 2 && !las.fx.fxaa && la.bloomFast && las.fx.bloom, '?aa=msaa brings back the multisampled target (2x on a 2x display), ?bloom=fast the 4-tap first pass', `aa ${la.aa}, msaa ${la.msaa}x, fxaa ${las.fx.fxaa}, fast ${la.bloomFast}`);
    await live.goto(BASE + '?ui=0&dpr=1.5&fps=60&aoScale=1&msaa=4', { waitUntil: 'load' });
    await live.waitForFunction('window.viewer && window.viewer.ready', null, { timeout: 120000 });
    const lo = await live.evaluate('window.viewer.info()'), los = await live.evaluate('window.viewer.state()');
    check(lo.dpr === 1.5 && lo.fpsCap === 60 && lo.bloom[0] === 450 && lo.msaa === 4 && lo.aa === 'msaa' && !los.fx.fxaa && los.cache.aoBuffer[0] === 1800, '?dpr=1.5&fps=60&aoScale=1&msaa=4 override the defaults (?msaa= alone: no FXAA, as in v2)',
      `dpr ${lo.dpr}, cap ${lo.fpsCap}, bloom ${lo.bloom.join('x')}, msaa ${lo.msaa}x, aa ${lo.aa}, GTAO ${los.cache.aoBuffer.join('x')}`);
    // the benchmark page: the duel in a live window with the HUD
    await live.goto(BASE + '?view=duel&perf=1', { waitUntil: 'load' });
    await live.waitForFunction('window.viewer && window.viewer.ready && window.viewer.PERF.frames >= 3', null, { timeout: 180000 });
    const bs = await live.evaluate('window.viewer.state()'), bh = await live.evaluate(`document.getElementById('perf').textContent`);
    check(bs.view === 'duel' && !bs.paused && bs.marbles.length >= 8 && bs.cache.unasked.shadow === 0 && bs.cache.unasked.ao === 0 && /0 during simulation/.test(bh),
      '?view=duel&perf=1 opens the running benchmark: 8+ marbles, no rebuild caused by the simulation', `${bs.placed} tiles, ${bs.marbles.length} marbles, ${bs.cache.drawn} frames`);
    console.log(bh);
    // more marbles than v2 could shade: ?stress=24 puts extra ones on every circuit's rails
    await live.goto(BASE + '?view=duel&perf=1&stress=24', { waitUntil: 'load' });
    await live.waitForFunction('window.viewer && window.viewer.ready && window.viewer.PERF.frames >= 3', null, { timeout: 180000 });
    const st = await live.evaluate(`(() => { const w = window.viewer, P = w.T.period, out = { min: 999, max: 0, orbsMin: 999 };
      for (let t = 40; t < 40 + 2 * P; t += 0.3) { w.setTime(t); const s = w.state(); out.min = Math.min(out.min, s.marbles.length); out.max = Math.max(out.max, s.marbles.length); out.orbsMin = Math.min(out.orbsMin, s.orbs); }
      const s = w.state(), i = w.info(); return { ...out, pool: s.pool, programs: i.programs, kitPrograms: i.kitPrograms, unasked: s.cache.unasked, calls: i.calls }; })()`);
    check(st.min >= 24 && st.max <= st.pool && st.pool === 64 && st.orbsMin >= 24 && st.unasked.shadow === 0 && st.unasked.ao === 0,
      '?stress=24: 24 or more marbles at every instant, each with its decals and in the gleam grid, no cap, no rebuild', `${st.min} to ${st.max} marbles (pool ${st.pool}), ${st.orbsMin}+ with decals, ${st.calls} calls, ${st.kitPrograms} kit programs of ${st.programs}`);
    await live.goto(BASE + '?view=duel&perf=1&stress=24&orbs=0', { waitUntil: 'load' });
    await live.waitForFunction('window.viewer && window.viewer.ready && window.viewer.PERF.frames >= 3', null, { timeout: 180000 });
    const so = await live.evaluate('window.viewer.state()');
    check(so.orbs === 0 && so.marbles.length >= 24, '?orbs=0 switches the marbles\' decals and mirror images off (A/B)', `${so.orbs} with decals, ${so.marbles.length} marbles`);
  } else if (mode === 'info') {                          // draw calls / triangles per view
    const t = Number(a1) || 32.11, VIEWS = ['board', 'pulse_core', 'booster_coil', 'rail_cannon', 'straight_pipe', 'elbow_pipe', 'pipes', 'empty_ceramic', 'heavy_core', 'aegis_clamp', 'splitter', 'alternator_gate', 'momentum_bend', 'resonator', 'shuttle_2x', 'duel'];
    const page = await open('size=1024&ui=0&t=0', 1024);
    console.log('view            steady frame (calls / triangles)   rebuild frame = steady + bake (calls / triangles)   frame of a turn (R)        tiles / marbles');
    for (const v of VIEWS) {
      // first frame of a view rebuilds the shadow map + GTAO buffer; the second one is what the animation costs
      const first = await page.evaluate(`(() => { window.viewer.setView('${v}'); window.viewer.setTime(${t}); return window.viewer.info(); })()`);
      const i = await page.evaluate(`(() => { window.viewer.setTime(${t}); return window.viewer.info(); })()`);
      // a frame in mid-turn (solo views only): light shadow map, no GTAO. The turn is then run to its end.
      const turn = v === 'board' || v === 'pipes' || v === 'duel' ? null : await page.evaluate(`(async () => { const w = window.viewer; w.rotate(); w.frame(); await new Promise((r) => setTimeout(r, 60)); w.frame(); const i = w.info();
        for (let n = 0; n < 200 && w.state().lift !== 0; n++) { await new Promise((r) => setTimeout(r, 30)); w.frame(); } return i; })()`);
      console.log(`${v.padEnd(15)} ${String(i.calls).padStart(4)} / ${String(Math.round(i.frameTriangles)).padStart(7)}                    ${String(first.calls).padStart(4)} / ${String(Math.round(first.frameTriangles)).padStart(7)}  (bake ${first.bakeCalls} / ${Math.round(first.bakeTriangles)})                 ${turn ? `${String(turn.movingCalls).padStart(4)} / ${String(Math.round(turn.movingTriangles)).padStart(7)}` : '   (does not turn)'}        ${String(i.tiles).padStart(3)} / ${i.marbles}`);
    }
    console.log(JSON.stringify(await page.evaluate('window.viewer.info()')));
    // what each pass costs: the board again with one pass off at a time, then with both off
    for (const off of [['gtao'], ['bloom'], ['gtao', 'bloom']]) {
      await page.evaluate(`window.viewer.setView('board'); window.viewer.setTime(${Number(a1) || 32.11}); ${off.map((n) => `window.viewer.setFx('${n}', false);`).join(' ')}`);
      await page.evaluate('window.viewer.dataURL().length');                // forces one frame with the new chain
      const i = await page.evaluate('window.viewer.info()');
      console.log(`board, ${off.join(' + ')} off: ${i.calls} calls, ${i.frameTriangles} triangles`);
      await page.evaluate(`${off.map((n) => `window.viewer.setFx('${n}', true);`).join(' ')}`);
    }
    // what a view costs on its own: a fresh page each (programs, textures and geometries add up over a session)
    console.log('fresh page        steady calls / triangles    programs (kit + pipeline)   textures  geometries  materials  tiles  marbles');
    for (const v of ['board', 'duel', 'resonator', 'shuttle_2x', 'aegis_clamp', 'alternator_gate']) {
      await page.goto(BASE + `?size=1024&ui=0&view=${v}&t=${t}`, { waitUntil: 'load' });
      await page.waitForFunction('window.viewer && window.viewer.ready', null, { timeout: 120000 });
      const i = await page.evaluate(`(() => { window.viewer.setTime(${t}); window.viewer.setTime(${t}); return window.viewer.info(); })()`);
      console.log(`${v.padEnd(17)} ${String(i.calls).padStart(4)} / ${String(Math.round(i.frameTriangles)).padStart(7)}             ${String(i.programs).padStart(3)} (${i.kitPrograms} + ${i.programs - i.kitPrograms})                 ${String(i.textures).padStart(4)}      ${String(i.geometries).padStart(4)}       ${String(i.materials).padStart(4)}   ${String(i.tiles).padStart(4)}     ${String(i.marbles).padStart(3)}`);
    }
    // the old path, for reference: shadow map + full-frame GTAO redrawn every frame
    await page.goto(BASE + '?size=1024&ui=0&t=0&gtaoCache=0&shadowCache=0', { waitUntil: 'load' });
    await page.waitForFunction('window.viewer && window.viewer.ready', null, { timeout: 120000 });
    for (const v of VIEWS) {
      const i = await page.evaluate(`(() => { window.viewer.setView('${v}'); window.viewer.setTime(${t}); window.viewer.setTime(${t}); return window.viewer.info(); })()`);
      console.log(`per-frame path (?gtaoCache=0&shadowCache=0)  ${v.padEnd(15)} ${i.calls} calls, ${Math.round(i.frameTriangles)} triangles`);
    }
  } else {
    throw new Error('usage: capture.mjs shot <out.png> [query] | series <prefix> <query> <t1,t2,..> | test [out-prefix] | info [t]');
  }
} finally {
  await browser.close();
}
if (errors.length) { console.log('CONSOLE ERRORS/WARNINGS:\n' + errors.join('\n')); process.exitCode = 2; }
else console.log('console: clean (0 errors, 0 warnings)');
