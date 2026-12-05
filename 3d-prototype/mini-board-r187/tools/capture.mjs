#!/usr/bin/env node
// Headless Chromium capture / smoke test for the viewer (dev tool only; the viewer needs none of this).
//
//   node tools/capture.mjs shot   <out.png> [query]          e.g. shot renders/board.png "view=board&t=4.2&ss=2"
//   node tools/capture.mjs series <prefix> <query> <t,t,..>   one page, one frozen frame per time
//   node tools/capture.mjs test   [out-prefix]               loads all tiles, scans the circuit timeline, drives
//                                                            0-9 / S / R / O / Space / B / G / V, checks the r187
//                                                            HDR chain (bloom, GTAO, ?bloom=0&gtao=0), the
//                                                            shadow / GTAO caches, their suspension while
//                                                            a tile turns or the camera orbits, render-on-
//                                                            demand and the interactive budget (60 fps,
//                                                            dpr <= 1.5, bloom <= 960 px), and reports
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

    // --- load: all nine tiles, default view is the board, the circuit closes on every seam
    let s = await state();
    check([...TILES, 'empty_ceramic', 'heavy_core', 'aegis_clamp', 'splitter'].every((t) => s.loaded.includes(t)), 'all 9 tiles loaded', s.loaded.join(' '));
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
    check(s.cache.patches === 0 && !s.cache.liveGtao, 'no live AO patches, no per-frame depth copies (they are behind ?liveGtao=1)', `${s.cache.patches} patches`);
    const steady = await page.evaluate('window.viewer.info()');
    check(steady.steadyCalls > 0 && steady.steadyCalls < 120, 'a steady board frame stays under 120 draw calls (it was 131 with live patches, 253 before the caches)', `${steady.steadyCalls} calls, ${steady.steadyTriangles} triangles`);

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

    // --- 8 / 9 / S: the Arc 1 mechanisms and the Splitter, each alone on its tile (timeline scanned without
    //     rendering, then R and O)
    const scanView = () => page.evaluate(`(() => { const out = []; for (let i = 0; i <= 300; i++) out.push(window.viewer.sample(30 + ${P} * i / 300)); return out; })()`);
    for (const [key, type] of [['8', 'heavy_core'], ['9', 'aegis_clamp'], ['s', 'splitter']]) {
      const d0 = (await state()).cache.drawn;
      await page.keyboard.press(key);
      await until(`s.view === '${type}' && s.cache.drawn >= ${d0} + 2`, `the ${type} view has been drawn`); s = await state();
      check(s.view === type && s.tiles.length === 1 && s.tiles[0] === type, `key ${key.toUpperCase()} -> ${type} solo`);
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
    check(s.orbs >= 2, 'moving marbles feed the analytic shadow / light-pool shader', `${s.orbs} orbs`);
    const frame = () => page.evaluate('window.viewer.dataURL()');
    const base = await frame();
    // the cached frame is the frame: forcing a full rebuild of shadow map + GTAO gives the same picture
    const b0 = (await state()).cache;
    const rebuilt = await page.evaluate('(() => { window.viewer.STATIC.shadow = window.viewer.STATIC.ao = true; return window.viewer.dataURL(); })()');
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

    // --- the same switches as query parameters (same tab, reloaded: one software-GL context at a time)
    await page.goto(BASE + '?size=512&ui=0&t=32.17&bloom=0&gtao=0&vig=0', { waitUntil: 'load' });
    await page.waitForFunction('window.viewer && window.viewer.ready', null, { timeout: 120000 });
    const f = (await state()).fx;
    check(!f.bloom && !f.gtao && !f.vignette, '?bloom=0&gtao=0&vig=0 start with the passes off', JSON.stringify(f));

    // --- cached vs. the old per-frame path, same frozen frame: the picture must not change
    const load = async (q) => { await page.goto(BASE + '?size=768&ui=0&t=32.17' + q, { waitUntil: 'load' }); await page.waitForFunction('window.viewer && window.viewer.ready', null, { timeout: 120000 }); return frame(); };
    const cachedShot = await load('');
    const cachedInfo = await page.evaluate('window.viewer.info()');
    const liveShot = await load('&liveGtao=1');
    s = await state();
    check(s.cache.liveGtao && s.cache.patches >= 1, '?liveGtao=1 brings the live AO patches back', `${s.cache.patches} patches`);
    const legacyShot = await load('&gtaoCache=0&shadowCache=0');
    s = await state();
    const legacyInfo = await page.evaluate('window.viewer.info()');
    check(!s.cache.gtao && !s.cache.shadow && s.cache.shadowAuto, '?gtaoCache=0&shadowCache=0 restore the per-frame shadow map + GTAO', JSON.stringify(s.cache));
    const dl = await pixelDiff(liveShot, legacyShot);
    check(dl.max <= 12 && dl.over <= 60, 'cached frame with live patches matches the per-frame path', `max difference ${dl.max} / 255, ${dl.over} of ${dl.pixels} pixels differ by more than 4`);
    // default: marbles are shaded analytically instead of by GTAO, so only they may differ (3 marbles, ~40 px across at this size)
    const dd = await pixelDiff(cachedShot, legacyShot);
    check(dd.over <= 0.006 * dd.pixels, 'default cached frame matches the per-frame path everywhere but on the marbles', `max difference ${dd.max} / 255, ${dd.over} of ${dd.pixels} pixels (${(100 * dd.over / dd.pixels).toFixed(2)} %) differ by more than 4`);
    console.log(`board frame, per-frame path: ${legacyInfo.calls} calls, ${legacyInfo.frameTriangles} triangles; cached: ${cachedInfo.steadyCalls} calls, ${cachedInfo.steadyTriangles} triangles`);

    // --- the far ground (cheap material) meets the near ground (full kit material) without a seam
    const split = await load('&zoom=0.5&bloom=0'), whole = await (async () => { await load('&zoom=0.5&bloom=0&ground=full'); return frame(); })();
    const dg = await pixelDiff(split, whole);
    // (a seam would be a line of hundreds of pixels; a few lone pixels on the slab's silhouette flip with the ground's triangulation)
    check(dg.over <= 8, 'split ground (near: full material, far: no grain / shadow / marble loop) shows no seam', `${dg.over} of ${dg.pixels} pixels differ by more than 4 from the single full-material plane`);

    // --- interactive budget: a live window (no ?size=) on a 2x display, as on a MacBook
    await page.close();
    const live = await open('ui=0&perf=1', 0, { width: 1200, height: 750 }, 2);
    const li = await live.evaluate('window.viewer.info()'), hud = await live.evaluate(`document.getElementById('perf').textContent`);
    check(li.dpr === 1.5 && li.buffer[0] === 1800 && li.buffer[1] === 1125, 'live window on a 2x display renders at 1.5 device pixels per CSS pixel', `dpr ${li.dpr}, ${li.buffer.join('x')}`);
    check(li.fpsCap === 60 && li.msaa === 2, 'live window is capped at 60 fps, 2x MSAA', `cap ${li.fpsCap}, msaa ${li.msaa}x`);
    check(Math.max(...li.bloom) <= 960 && Math.max(...li.bloom) >= 900, 'bloom chain starts at no more than 960 px', li.bloom.join('x'));
    check(/cap 60/.test(hud) && /dpr 1\.5/.test(hud) && /gpu/.test(hud) && /bloom/.test(hud) && !/live patch/.test(hud), '?perf=1 shows the fps cap, dpr, gpu time, bloom size and no live patches');
    console.log(hud);
    const ticks = await live.evaluate(`new Promise((res) => { const d0 = window.viewer.PERF.frames; let n = 0; const tick = () => { ++n < 40 ? requestAnimationFrame(tick) : res([n, window.viewer.PERF.frames - d0]); }; requestAnimationFrame(tick); })`);
    check(ticks[1] <= ticks[0], 'never more than one frame per display refresh', `${ticks[1]} frames in ${ticks[0]} refreshes`);
    await live.goto(BASE + '?ui=0&dpr=2&fps=0&bloomMax=0', { waitUntil: 'load' });
    await live.waitForFunction('window.viewer && window.viewer.ready', null, { timeout: 120000 });
    const lo = await live.evaluate('window.viewer.info()');
    check(lo.dpr === 2 && lo.fpsCap === 0 && lo.bloom[0] === 1200, '?dpr=2&fps=0&bloomMax=0 lift the three caps', `dpr ${lo.dpr}, cap ${lo.fpsCap}, bloom ${lo.bloom.join('x')}`);
  } else if (mode === 'info') {                          // draw calls / triangles per view
    const t = Number(a1) || 32.11, VIEWS = ['board', 'pulse_core', 'booster_coil', 'rail_cannon', 'straight_pipe', 'elbow_pipe', 'pipes', 'empty_ceramic', 'heavy_core', 'aegis_clamp', 'splitter'];
    const page = await open('size=1024&ui=0&t=0', 1024);
    console.log('view            steady frame (calls / triangles)   rebuild frame = steady + bake (calls / triangles)   frame of a turn (R)        live AO patches');
    for (const v of VIEWS) {
      // first frame of a view rebuilds the shadow map + GTAO buffer; the second one is what the animation costs
      const first = await page.evaluate(`(() => { window.viewer.setView('${v}'); window.viewer.setTime(${t}); return window.viewer.info(); })()`);
      const i = await page.evaluate(`(() => { window.viewer.setTime(${t}); return window.viewer.info(); })()`);
      // a frame in mid-turn (solo views only): light shadow map, no GTAO. The turn is then run to its end.
      const turn = v === 'board' || v === 'pipes' ? null : await page.evaluate(`(async () => { const w = window.viewer; w.rotate(); w.frame(); await new Promise((r) => setTimeout(r, 60)); w.frame(); const i = w.info();
        for (let n = 0; n < 200 && w.state().lift !== 0; n++) { await new Promise((r) => setTimeout(r, 30)); w.frame(); } return i; })()`);
      console.log(`${v.padEnd(15)} ${String(i.calls).padStart(4)} / ${String(Math.round(i.frameTriangles)).padStart(7)}                    ${String(first.calls).padStart(4)} / ${String(Math.round(first.frameTriangles)).padStart(7)}  (bake ${first.bakeCalls} / ${Math.round(first.bakeTriangles)})                 ${turn ? `${String(turn.movingCalls).padStart(4)} / ${String(Math.round(turn.movingTriangles)).padStart(7)}` : '   (does not turn)'}            ${i.livePatches}`);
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
