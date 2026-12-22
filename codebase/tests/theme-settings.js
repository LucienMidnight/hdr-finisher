const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('playwright');
const {defaultAppMemoryBytes} = require('../desktop/lib/application-preferences');
const minimum = defaultAppMemoryBytes();
const backgrounds = require('../desktop/lib/window-backgrounds').readWindowBackgrounds(false).themes;
const out = process.env.HDR_FINISHER_REVIEW_DIR ? path.join(process.env.HDR_FINISHER_REVIEW_DIR, 'theme-settings') : path.resolve(__dirname, '../output/review/theme-settings');
fs.mkdirSync(out, {recursive:true});
(async () => {
 const browser = await chromium.launch({headless:true});
 try {
  const page = await browser.newPage();
  await page.goto(process.env.HDR_FINISHER_URL);
  await page.waitForFunction(() => document.body.dataset.ready === 'true');
  await page.evaluate(() => document.fonts.ready);
  // Saved lower preferences use the normal minimum clamp; Settings and the
  // backend must agree without a preference migration.
  if (await page.evaluate(() => Boolean(desktop?.setPreferences))) {
   await page.evaluate(async () => desktop.setPreferences({ ...HDRApplicationShell.preferences(), appMemoryBytes: 2500000000 }));
   await page.reload();
   await page.waitForFunction(() => document.body.dataset.ready === 'true');
   assert.equal(await page.evaluate(() => HDRApplicationShell.preferences().appMemoryBytes),minimum);
  }
  await page.evaluate(() => HDRApplicationShell.openSettings('performance'));
  await page.waitForFunction(text => document.getElementById('settings-app-memory-status').textContent.includes(text),
    `Default on this computer: ${(minimum/1e9).toFixed(1)} GB`);
  assert.equal(await page.locator('#settings-app-memory').getAttribute('min'),String(minimum/1e9));
  assert.equal(await page.locator('#settings-app-memory').inputValue(),String(minimum/1e9));
  const refused = await page.request.post(new URL('/api/library/memory-setting',page.url()).href,{data:{bytes:2500000000}});
  assert.equal(refused.status(),400);
  await page.locator('#settings-app-memory-default').click();
  await page.waitForFunction(() => HDRApplicationShell.preferences().appMemoryBytes === null);
  await page.locator('#settings-close').click();
  const palettes = {};
  for (const theme of ['modern-dark','default-light','studio-gray']) {
   await page.evaluate(() => HDRApplicationShell.openSettings('appearance'));
   await page.locator(`[data-theme-option="${theme}"]`).click();
   await page.waitForFunction(t => document.querySelector('#library-frame').contentDocument.documentElement.dataset.theme === t, theme);
   palettes[theme] = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return Object.fromEntries(['--app','--panel','--text','--muted','--border'].map(k => [k,style.getPropertyValue(k).trim()]));
   });
   assert.equal(backgrounds.get(theme),palettes[theme]['--app'], `${theme} window matches the app before first paint`);
   assert.equal(await page.locator('.theme-option').count(),3);
   await page.keyboard.press('Tab');
   await page.locator(`[data-theme-option="${theme}"]`).focus();
   const focusOutline = await page.locator(`[data-theme-option="${theme}"]`).evaluate(e => {
    const style = getComputedStyle(e);
    return { style: style.outlineStyle, width: style.outlineWidth };
   });
   assert.deepEqual(focusOutline, { style: 'solid', width: '2px' }, `${theme}: selected theme keeps keyboard focus visible`);
   await page.locator('#settings-dialog').screenshot({path:path.join(out,theme+'-settings.png')});
   await page.locator('#settings-close').click();
   if (theme === 'modern-dark' && process.argv.includes('--update-preview')) await page.screenshot({path:path.join(out,'modern-dark-app.png')});
  }
  assert.equal(palettes['modern-dark']['--panel'],'#121212');
  await page.evaluate(() => HDRApplicationShell.openSettings('appearance'));
  await page.locator('[data-theme-option="modern-dark"]').click();
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.ready === 'true');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme),'modern-dark');
  for (const tab of ['general','performance','appearance','locations','shortcuts','updates','diagnostics']) {
   await page.evaluate(t => HDRApplicationShell.openSettings(t),tab);
   const sizes = await page.locator(`[data-settings-panel="${tab}"]`).evaluate(e => {
    const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
    return [...e.querySelectorAll('p,label,button,select,input,small,.theme-option-desc')].filter(visible).map(el => ({text:el.textContent.slice(0,35),size:parseFloat(getComputedStyle(el).fontSize)}));
   });
   for (const entry of sizes) assert.ok(entry.size >= 14.5, `${tab}: ${JSON.stringify(entry)}`);
   assert.equal(await page.locator('.settings-nav button').first().evaluate(e => getComputedStyle(e).fontSize),'16px');
   await page.locator('#settings-dialog').screenshot({path:path.join(out,tab+'.png')});
  }
  await page.locator('#settings-close').click();
  if(process.platform==='darwin'){
   assert.equal(await page.locator('.unified-menu-button').isVisible(),false,'macOS uses its native menu, covered by desktop electron-smoke');
   console.log('PASS three themes, Library sync, reload persistence and Settings type; native Mac menu covered by desktop smoke');
   return;
  }
  await page.locator('.unified-menu-button').click();
  const rect = await page.locator('.window-menu-bar').evaluate(e => {
   const r=e.getBoundingClientRect(), b=document.querySelector('.unified-menu-button').getBoundingClientRect(), s=getComputedStyle(e);
   return {left:r.left,iconLeft:b.left+4,border:s.borderLeftWidth};
  });
  assert.ok(Math.abs(rect.left-rect.iconLeft)<1,JSON.stringify(rect));
  assert.equal(rect.border,'2px');
  await page.locator('.window-menu-trigger').first().hover();
  assert.equal(await page.locator('.window-menu-popover').first().isVisible(),true);
  assert.equal(await page.locator('.window-menu-popover').first().evaluate(e=>getComputedStyle(e).borderLeftWidth),'2px');
  await page.screenshot({path:path.join(out,'menu.png'),clip:{x:0,y:0,width:600,height:550}});
  await page.keyboard.press('Escape');
  console.log('PASS three themes, Library sync, reload persistence, Settings type and menu alignment/borders');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
