/* Exercise every real UI state in offline Chromium, with no app or server. */
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('../../desktop/node_modules/playwright');

const modes = ['graded', 'diagnostic'];
const controls = {
  color: ['ref', 'c50', 'c100'],
  mottle: ['ref', 'b50', 'b100'],
  mono: ['ref', 'd50', 'd100', 'l50', 'l50d50', 'l50d100', 'l100', 'l100d50', 'l100d100'],
  combined: ['ref', 'all50', 'all100'],
  detailMono: ['ref', 'l50d50', 'l100d100'],
};
const groups = {
  color: ['color'],
  mottle: ['mottle'],
  mono: ['mono'],
  sweep: ['combined'],
  detail: ['combined', 'detailMono'],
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
  Object.assign(process.env, { TMPDIR: scratch, TEMP: scratch, TMP: scratch });
  let browser;
  try {
    browser = await launch();
    const page = await browser.newPage({ offline: true, viewport: { width: 1280, height: 900 } });
    const errors = { page: [], console: [], network: [] };
    page.on('pageerror', e => errors.page.push(e.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.console.push(msg.text()); });
    page.on('requestfailed', r => errors.network.push(`${r.url().slice(0, 100)}: ${r.failure()?.errorText}`));
    page.on('request', r => {
      if (r.url() !== url && !r.url().startsWith('data:')) errors.network.push(`Non-embedded resource ${r.url()}`);
    });
    await page.goto(url);
    const { rows, assets } = await page.evaluate(() => {
      const d = JSON.parse(document.querySelector('#review-data').textContent);
      return { rows: d.rows, assets: Object.keys(d.assets) };
    });
    const visited = new Set();
    let states = 0, maps = 0, changed = 0, roundedEqual = 0;
    const liveLadders = new Set();
    async function check(row, id, mode, amplified) {
      await page.waitForFunction(({ mode, id, amplified }) => {
        const { dataset } = document.querySelector('#pair');
        return dataset.ready === 'true' && dataset.mode === mode && dataset.state === id &&
          dataset.amplified === String(amplified);
      }, { mode, id, amplified });
      const seen = await page.evaluate(async ({ leftId, rightId, amplified }) => {
        const expected = data.assets[rightId];
        const base = document.querySelector('#left'), result = document.querySelector('#right');
        const decode = im => {
          const canvas = document.createElement('canvas');
          canvas.width = im.naturalWidth;
          canvas.height = im.naturalHeight;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(im, 0, 0);
          return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        };
        const a = decode(base), b = decode(result);
        let c = b;
        if (amplified) {
          const image = new Image();
          image.src = expected;
          await image.decode();
          c = decode(image);
        }
        let max = 0, ge4 = 0, ge8 = 0, mismatch = 0;
        const histogram = new Uint32Array(256);
        for (let i = 0; i < a.length; i += 4) {
          let d = 0;
          for (let j = i; j < i + 3; j++) {
            const abs = Math.abs(a[j] - c[j]);
            d = Math.max(d, abs);
            if (amplified && b[j] !== Math.min(abs * 12, 255)) mismatch++;
          }
          histogram[d]++;
          max = Math.max(max, d);
          ge4 += d >= 4;
          ge8 += d >= 8;
        }
        const count = a.length / 4;
        const rank = (count - 1) * .99;
        const at = wanted => {
          let total = 0;
          return histogram.findIndex(n => (total += n) > wanted);
        };
        const floor = at(Math.floor(rank)), ceil = at(Math.ceil(rank));
        const p99 = floor + (ceil - floor) * (rank - Math.floor(rank));
        return { max, p99, ge4, ge8, count, mismatch,
          dims: [base.naturalWidth, base.naturalHeight, result.naturalWidth, result.naturalHeight],
          correctSrc: base.src === data.assets[leftId] && (amplified || result.src === expected) };
      }, { leftId: row.images[mode].ref, rightId: row.images[mode][id], amplified });
      const [x,y,r,b] = row.rect;
      const actual = row.scores[id][mode];
      assert.deepEqual(seen.dims, [r-x,b-y,r-x,b-y], row.title);
      assert.equal(seen.correctSrc, true, row.title);
      assert.equal(seen.mismatch, 0, `${row.title} ${id} ${mode} map mismatch`);
      assert.equal(seen.max, actual.max, `${row.title} ${id} ${mode} decoded max`);
      assert.ok(Math.abs(seen.p99 - actual.p99) < 1e-8, "Decoded p99 mismatch");
      assert.equal(seen.ge4, Math.round(actual.ge4 * seen.count / 100));
      assert.equal(seen.ge8, Math.round(actual.ge8 * seen.count / 100));
      visited.add(row.images[mode].ref);
      visited.add(row.images[mode][id]);
      if (amplified) maps++;
      else {
        states++;
        if (id !== 'ref') {
          if (seen.max) {
            changed++;
            const kind = id.startsWith('all') ? 'combined' : id[0] === 'c' ? 'color' :
              id[0] === 'b' ? 'mottle' : 'mono';
            liveLadders.add(kind + '/' + mode);
          }
          else roundedEqual++;
        }
      }
    }

    for (const [group, choices] of Object.entries(groups)) {
      if (!rows.some(row => row.group === group)) continue;
      await page.locator('#tab-' + group).click();
      for (const [index, row] of rows.entries()) {
        if (row.group !== group) continue;
        await page.locator('#scene').selectOption(String(index));
        const visibleControls = choices.filter(c => c !== 'detailMono' || row.point);
        for (const mode of modes) {
          await page.locator('#display').selectOption(mode);
          for (const control of visibleControls) {
            const input = page.locator('#control');
            if (visibleControls.length > 1) await input.selectOption(control);
            const dark = page.getByRole('slider', { name: 'Dark Specks strength' });
            for (const [step, key] of controls[control].entries()) {
              await page.locator('#strength').fill(String(control === 'mono' ? Math.floor(step / 3) * 50 : step * 50));
              if (control === 'mono') {
                assert.ok(await dark.isVisible());
                await dark.fill(String(step % 3 * 50));
              } else {
                assert.equal(await dark.isVisible(), false);
              }
              await check(row, key, mode, false);
              await page.getByRole('button', {name: /Amplified Difference Map/}).click();
              await check(row, key, mode, true);
              await page.getByRole('button', {name: /Amplified Difference Map/}).click();
            }
            await page.getByRole('button', { name: 'Show Current on right' }).click();
            await check(row, 'ref', mode, false);
            await page.getByRole('button', { name: 'Show candidate on right' }).click();
          }
        }
      }
    }
    assert.deepEqual([...visited].sort(), assets.sort());
    const kinds = new Set(rows.flatMap(r => groups[r.group].filter(c => c !== 'detailMono' || r.point)).map(c => c === 'detailMono' ? 'mono' : c));
    for (const kind of kinds) {
      for (const mode of modes) assert.ok(liveLadders.has(kind + '/' + mode), `No real changes in ${kind} / ${mode}`);
    }
    if (rows.some(row => row.group === 'color') && rows.some(row => row.group === 'mottle')) {
      await page.locator('#tab-color').press('ArrowRight');
      assert.equal(await page.locator('#tab-mottle').getAttribute('aria-selected'), 'true');
      await page.getByRole('button', { name: '4×', exact: true }).click();
      assert.equal(await page.locator('#left').evaluate(im => im.width / im.naturalWidth), 4);
      await page.locator('.photo').first().evaluate(async el => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        el.scrollTo(19, 31);
      });
      await page.waitForFunction(() => [...document.querySelectorAll('.photo')].every(el => el.scrollLeft === 19 && el.scrollTop === 31));
      await page.getByRole('button', { name: '2×', exact: true }).click();
    }
    await page.locator('#methods summary').click();
    assert.equal(await page.locator('#invariants').isVisible(), true);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, { page: [], console: [], network: [] });
    console.log(`PASS · ${rows.length} crops · ${states} A/B states · ${maps} exact 12× maps · ${visited.size} valid PNGs · ${changed} changed states · ${roundedEqual} rounded equal · 0 broken images, console errors, page errors or failed requests.`);
  } finally {
    try { await browser?.close(); }
    finally { rmSync(scratch, { recursive: true, force: true }); }
  }
}

main().catch(e => { console.error(e); process.exitCode = 1; });
