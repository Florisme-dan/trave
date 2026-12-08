const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.argv[2] || 'playwright');

(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, offline: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(pathToFileURL(path.resolve('.pages/index.html')).href);
    await page.waitForFunction(() => window.travelTree); await page.evaluate(() => travelTree.ready);
    await page.evaluate(() => { const s = travelTree.scene; s.setRunning(false); s.setRotation(false, 1, 1); s.flight = null; });
    await page.locator('#night-toggle').click();
    const measure = () => page.evaluate(() => {
      const s = travelTree.scene, a = s.atmosphere, u = a.sky.material.uniforms;
      if (!u.meteorStyles) return { missingTracks: true };
      const visible = s.scene.children.filter(o => o.visible && o !== a.sky); visible.forEach(o => { o.visible = false; });
      const gl = s.renderer.getContext(), pixel = new Uint8Array(4);
      const sample = (time, active = true, night = true) => {
        a.effectTime = time; a.mix = night ? 1 : 0; a.set(night, active); s.renderer.render(s.scene, s.camera);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return u.meteorStyles.value.flatMap((v, i) => v.x > .1 ? [{ i, head: u.meteorPaths.value[i].toArray(), brightness: v.x }] : []);
      };
      const normal = [6.5, 7.5, 8.5].map(t => sample(t));
      const shower = [32, 34, 36].map(t => sample(t));
      const quiet = [0, 1.5, 16, 20, 23, 40, 44, 47, 64].map(t => sample(t));
      const afterShower = sample(44), off = sample(32, false), day = sample(32, true, false);
      const first = sample(7), next = sample(7.2);
      const speeds = first.flatMap(m => {
        const n = next.find(other => other.i === m.i);
        return n ? [Math.hypot(n.head[0] - m.head[0], n.head[1] - m.head[1])] : [];
      });
      // Synchronized frames include shader execution, including the busiest shower.
      const start = performance.now();
      for (let i = 0; i < 20; i++) sample(32 + i / 60);
      const showerMs = (performance.now() - start) / 20, calls = s.renderer.info.render.calls;
      visible.forEach(o => { o.visible = true; }); sample(32);
      return { normal, shower, quiet, afterShower, off, day, speeds, showerMs, calls };
    });
    const desktop = await measure();
    assert.ok(!desktop.missingTracks, 'independent simultaneous meteor tracks must exist');
    assert.ok(desktop.quiet.every(frame => frame.length === 0), 'meteor groups must leave long, completely quiet intervals');
    assert.ok(desktop.normal.every(frame => frame.length >= 2 && frame.length <= 3), 'normal sky shows multiple simultaneous meteors: ' + JSON.stringify(desktop));
    assert.ok(Math.max(...desktop.shower.map(frame => frame.length)) >= 5, 'occasional showers contain at least five simultaneous meteors');
    assert.ok(desktop.afterShower.length <= 3 && desktop.afterShower.every(m => m.i < 3), 'showers end instead of permanently filling the sky');
    assert.ok(desktop.normal[0].some((m, i, all) => all.slice(i + 1).some(n => Math.hypot(m.head[0] - n.head[0], m.head[1] - n.head[1]) > .15)), 'meteor heads are spatially staggered');
    assert.ok(desktop.speeds.length >= 2 && Math.max(...desktop.speeds) < .04 && Math.max(...desktop.speeds) - Math.min(...desktop.speeds) > .001, 'meteors move slowly at independent speeds');
    for (const frame of [...desktop.normal, ...desktop.shower]) for (let i = 0; i < frame.length; i++) for (let j = i + 1; j < frame.length; j++) {
      const a = frame[i].head, b = frame[j].head;
      assert.ok(a[2] * b[2] + a[3] * b[3] > .99999, 'simultaneous meteors must travel in the same parallel direction');
      assert.ok(Math.abs((a[0] - b[0]) * -a[3] + (a[1] - b[1]) * a[2]) > .025, 'parallel tracks remain separated, including their long tails');
    }
    assert.ok(desktop.off.length === 0 && desktop.day.length === 0 && desktop.calls === 1, 'all meteor tracks respect day/effects switches within one sky pass');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.resolve('.local/night-meteor-shower.png') });
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForFunction(() => travelTree.scene.width === 390);
    const mobile = await measure();
    assert.ok(mobile.shower.every(frame => frame.length <= 5) && Math.max(...mobile.shower.map(frame => frame.length)) >= 3, 'phone retains a smaller shower');
    assert.ok(mobile.shower.flat().every(m => m.head[0] > 0 && m.head[0] < 390 / 844 && m.head[1] > 0 && m.head[1] < 1), 'phone meteor heads stay in frame');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => travelTree.scene.reducedMotion);
    const reduced = await measure(); assert.ok(reduced.shower.every(frame => frame.length === 0), 'reduced motion disables all shower tracks');
    assert.deepEqual(errors, []);
    console.log('PASS: simultaneous independent meteors, occasional shower, longer tails, mobile cap, motion switches and single sky pass', {
      normalCounts: desktop.normal.map(f => f.length), showerCounts: desktop.shower.map(f => f.length), quietCounts: desktop.quiet.map(f => f.length),
      phoneCounts: mobile.shower.map(f => f.length), desktopShowerMs: desktop.showerMs, phoneShowerMs: mobile.showerMs,
    });
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
