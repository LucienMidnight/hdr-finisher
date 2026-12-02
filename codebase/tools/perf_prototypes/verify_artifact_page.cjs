/* Verify the standalone review in offline Chromium, with no app or server. */
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('../../desktop/node_modules/playwright');

const sweeps = {
  color: ['ref', 'c50', 'c100'],
  mottle: ['ref', 'b50', 'b100'],
  mono: ['ref', 'm50', 'm100'],
  light: ['ref', 'l50', 'l100'],
  dark: ['ref', 'd50', 'd100'],
  all: ['ref', 'all50', 'all100'],
};
const split = [
  ['ref', 'd50', 'd100'],
  ['l50', 'm50', 'l50d100'],
  ['l100', 'l100d50', 'm100'],
];
const groups = {
  color: ['Color Specks', { color: sweeps.color, rank: ['rank'] }],
  mottle: ['Background Mottling', { mottle: sweeps.mottle, b4: ['b4'] }],
  mono: ['Mono Specks (Dark & Light)', { split: split.flat(), mono: sweeps.mono, pre: ['pre'] }],
  sweep: ['Slider Sweeps & Combined', sweeps],
  detail: ['Detail Safety & Metrics', {
    all: sweeps.all, fullColor: ['c100'], rank: ['rank'], fullMono: ['m100'], pre: ['pre'], stress: ['stress'],
  }],
};

async function launch() {
  const executablePath = process.env.HDR_ARTIFACT_REVIEW_CHROMIUM || undefined;
  const args = ['--disable-gpu', '--disable-background-networking'];
  try {
    return await chromium.launch({ executablePath, args });
  } catch (error) {
    if (executablePath || !error.message.includes("Executable doesn't exist at")) throw error;
    return chromium.launch({ channel: 'chrome', args });
  }
}

async function main() {
  const html = path.resolve(process.argv[2] ??
    path.join(__dirname, '../../output/review-clean-grain-specks-mottle/index.html'));
  const url = pathToFileURL(html).href;
  const scratch = mkdtempSync(path.join(tmpdir(), 'hdr-clean-grain-review-'));
  // Playwright can leave empty directories when no managed browser is installed.
  // Give both browser attempts one disposable home for profiles and artifacts.
  Object.assign(process.env, { TMPDIR: scratch, TEMP: scratch, TMP: scratch });
  let browser;
  try {
    browser = await launch();
    const page = await browser.newPage({ offline: true, viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('requestfailed', r => errors.push(`${r.url().slice(0, 100)}: ${r.failure()?.errorText}`));
    page.on('request', r => {
      if (r.url() !== url && !r.url().startsWith('data:')) errors.push(`Non-embedded resource ${r.url()}`);
    });
    await page.goto(url);
    assert.equal(await page.getByRole('tab').count(), Object.keys(groups).length);
    const { rows, variants, assets } = await page.evaluate(() => ({
      rows: data.rows.map(({ group, title, shape, images }) => ({ group, title, shape, images })),
      variants: data.variants,
      assets: Object.keys(data.assets),
    }));
    const visited = new Set();
    let states = 0;

    async function pair(row, key, bypassed = false) {
      const label = `${row.title} / ${key}`;
      const expected = [row.images.ref, row.images[key]];
      const decoded = await page.evaluate(async names => {
        const left = document.querySelector('#left'), right = document.querySelector('#right');
        return Promise.all([left, right].map(async (im, i) => {
          await im.decode();
          return { matches: im.getAttribute('src') === data.assets[names[i]],
            shape: [im.naturalHeight, im.naturalWidth] };
        }));
      }, expected);
      assert.deepEqual(decoded, expected.map(() => ({ matches: true, shape: row.shape })), label);
      assert.equal(await page.locator('#candidate').textContent(), bypassed ? 'Current on right (A/B)' :
        key === 'ref' ? '0% · Current unchanged' : variants[key], label);
      assert.equal(await page.locator('#metrics tr.active th').textContent(), variants[key], label);
      expected.forEach(p => visited.add(p));
      states++;
    }

    const strength = (id, step) => page.locator(id).fill(String(step * 50));
    for (const [group, [tab, modes]] of Object.entries(groups)) {
      await page.getByRole('tab', { name: tab, exact: true }).click();
      const crops = rows.filter(r => r.group === group);
      assert(crops.length, `Missing crops for ${tab}`);
      assert.deepEqual(await page.locator('#scene option').allTextContents(), crops.map(r => r.title));
      for (const [index, row] of crops.entries()) {
        await page.locator('#scene').selectOption(String(index));
        if (group === 'mono') assert(split.flat().every(key => row.images[key]), row.title);
        const available = Object.entries(modes).filter(([, keys]) => keys.every(key => row.images[key]));
        assert.deepEqual(await page.locator('#mode option').evaluateAll(items => items.map(o => o.value)).then(v => v.sort()),
          available.map(([mode]) => mode).sort(), row.title);
        for (const [mode, keys] of available) {
          await page.locator('#mode').selectOption(mode);
          assert.equal(await page.locator('#darkstrength').isVisible(), mode === 'split');
          assert.equal(await page.locator('#strength').isVisible(), keys.length > 1);
          if (mode === 'split') {
            assert.equal(await page.getByRole('slider', { name: 'Light Specks strength' }).count(), 1);
            assert.equal(await page.getByRole('slider', { name: 'Dark Specks strength' }).count(), 1);
            for (const [light, darks] of split.entries()) {
              await strength('#strength', light);
              for (const [dark, key] of darks.entries()) {
                await strength('#darkstrength', dark);
                await pair(row, key);
              }
            }
          } else {
            for (const [step, key] of keys.entries()) {
              if (keys.length > 1) await strength('#strength', step);
              await pair(row, key);
            }
          }
        }
        await page.getByRole('button', { name: 'Show Current on right' }).click();
        await pair(row, 'ref', true);
        await page.getByRole('button', { name: 'Show candidate on right' }).click();
        await pair(row, available.at(-1)[1].at(-1));
      }
    }
    assert.deepEqual([...visited].sort(), assets.sort());

    await page.getByRole('tab', { name: 'Color Specks', exact: true }).press('ArrowRight');
    assert.equal(await page.getByRole('tab', { name: 'Background Mottling' }).getAttribute('aria-selected'), 'true');
    await page.getByRole('button', { name: '4×' }).click();
    assert.equal(await page.locator('#left').evaluate(im => im.width / im.naturalWidth), 4);
    await page.locator('.photo').first().evaluate(async el => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      el.scrollLeft = 19;
      el.scrollTop = 31;
    });
    await page.waitForFunction(() => [...document.querySelectorAll('.photo')].every(el => el.scrollLeft === 19 && el.scrollTop === 31));
    await page.getByRole('button', { name: '2×' }).click();
    assert.equal(await page.locator('#left').evaluate(im => im.width / im.naturalWidth), 2);
    await page.locator('#methods summary').click();
    assert.equal(await page.locator('#marks').isVisible(), true);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors, []);
    console.log(`Offline page passed ${rows.length} crops, ${states} comparison states and ${visited.size} embedded PNGs across all five tabs. No broken images or console errors.`);
  } finally {
    try { await browser?.close(); }
    finally { rmSync(scratch, { recursive: true, force: true }); }
  }
}

main().catch(e => { console.error(e); process.exitCode = 1; });
