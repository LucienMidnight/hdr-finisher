const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const fs = require("node:fs"), path = require("node:path");
const { createLocalAdjustment, selectLocalDraft } = require("./helpers/local-adjustments");

async function verifyPermanentTrack(page, owner, output, name, collapsible = null) {
 await owner.waitFor({state:"visible"});
 const read = (tall) => owner.evaluate((node, tall) => {
  node.querySelector(":scope > [data-scroll-fixture]")?.remove();
  const probe = document.createElement("div");
  probe.dataset.scrollFixture = "";
  probe.style.cssText = `min-block-size:${tall ? node.clientHeight * 2 : 0}px;flex:none;grid-column:1/-1`;
  if(tall) node.append(probe);
  node.scrollTop = 0;
  const css = getComputedStyle(node);
  return {
   width: node.clientWidth, gutter: node.offsetWidth - node.clientWidth - node.clientLeft - parseFloat(css.borderRightWidth),
   x: node.clientLeft + node.clientWidth, y: node.clientTop,
   height: node.clientHeight, scrollHeight: node.scrollHeight, overflow: node.scrollHeight > node.clientHeight,
   track: css.getPropertyValue("--panel"), edge: css.getPropertyValue("--hairline"),
  };
 }, tall);
 const sample = async (layout, stage) => {
  const box = await owner.boundingBox();
  const {gutter,height} = layout;
  const x = Math.round(box.x + layout.x), y = Math.round(box.y + layout.y);
  const shot = await page.screenshot({path:path.join(output,`${name}-${stage}-track.png`),scale:"css", clip:{x,y,width:gutter,height}});
  const painted = await page.evaluate(async ({image, layout}) => {
   const bitmap = new Image();
   bitmap.src = "data:image/png;base64," + image;
   await bitmap.decode();
   const canvas = document.createElement("canvas");
   canvas.width = bitmap.width; canvas.height = bitmap.height;
   const ctx = canvas.getContext("2d");
   ctx.drawImage(bitmap,0,0);
   const {data:pixels} = ctx.getImageData(0,0,canvas.width,canvas.height);
   ctx.fillStyle = layout.track; ctx.fillRect(0,0,2,1);
   ctx.fillStyle = layout.edge; ctx.fillRect(0,0,1,1);
   const {data:reference} = ctx.getImageData(0,0,2,1);
   const zones = {up:0, thumb:0, down:0, hairline:0};
   for(let y=3;y<canvas.height-3;y++){
    const same=(x,j)=>[0,1,2].every(i=>Math.abs(pixels[(y*canvas.width+x)*4+i]-reference[j*4+i])<=2);
    if(same(0,0)) zones.hairline++;
    for(let x=3;x<canvas.width-3;x++){
     if(!same(x,1)){
      if(y<canvas.width) zones.up++;
      else if(y>=canvas.height-canvas.width) zones.down++;
      else zones.thumb++;
     }
    }
   }
   return zones;
  }, {image:shot.toString("base64"),layout});
  assert(painted.hairline > height/2, `${name} ${stage} shows its painted track and hairline: ${JSON.stringify(painted)}`);
  const handle = [painted.up,painted.thumb,painted.down];
  assert(handle.every(pixels=>stage==="overflow" ? pixels>0 : pixels===0),
    `${name} ${stage} shows arrows and thumb only when it scrolls: ${JSON.stringify(painted)}`);
  await owner.screenshot({path:path.join(output,`${name}-${stage}.png`)});
 };
 const hideOptionalContent = (hide) => collapsible?.evaluate((node,hide) => {
  if (hide) node.style.setProperty("display", "none", "important");
  else node.style.removeProperty("display");
 }, hide);
 let hidden = false;
 try {
  await page.mouse.move(0,0);
  let fits = await read(false);
  if (fits.overflow && collapsible) {
   await hideOptionalContent(true);
   hidden = true;
   fits = await read(false);
  }
  assert.equal(fits.gutter,15,`${name} reserves the track when content fits`);
  assert.equal(fits.overflow,false,`${name} fit fixture: ${JSON.stringify(fits)}`);
  await sample(fits,"fits");
  const overflow = await read(true);
  assert(overflow.overflow,`${name} has scrollable content`);
  assert.equal(overflow.gutter,fits.gutter);
  assert.equal(overflow.width,fits.width,`${name} content never changes width`);
  await sample(overflow,"overflow");
  return fits.width;
 } finally {
  await read(false);
  if(hidden) await hideOptionalContent(false);
 }
}

async function verifyToneHierarchy(page) {
 const review = path.resolve("output/review/tone-slider-hierarchy");
 const capture = process.argv.includes("--tone-review");
 const measurement = {};
 const measure = (panel) => panel.evaluate(element => {
  const box = node => node.getBoundingClientRect();
  const typography = node => {
   const {fontFamily, fontSize, fontWeight, fontVariantNumeric} = getComputedStyle(node);
   return [fontFamily, fontSize, fontWeight, fontVariantNumeric];
  };
  return [...element.querySelectorAll(".tone-primary")].map(row => {
   const label = row.querySelector("label"), output = row.querySelector("output");
   const rail = row.querySelector(".slider-track"), input = row.querySelector('input[type="range"]');
   return {
    label: label.textContent, x: box(rail).x, labelX: box(label).x, width: box(rail).width, trackHeight: box(rail).height,
    hitHeight: box(input).height, labelFont: typography(label), valueFont: typography(output),
    stacked: box(label).bottom <= box(rail).top,
   };
  });
 });
 const snapshot = async (panel, name) => {
  if (!capture) return;
  await panel.screenshot({path: path.join(review, name + ".png")});
 };
 const globalTone = lane => page.locator('[data-group="' + lane + '-tone"]');
 const localLight = page.locator('[data-local-grade-section="light"]');
 const heading = panel => panel.locator(".tone-range-heading").first();
 const change = (input, value) => input.evaluate((element, value) => {
  element.value = value;
  element.dispatchEvent(new Event("input", {bubbles: true}));
  element.dispatchEvent(new Event("change", {bubbles: true}));
 }, value);

 // Exercise each group, including peers in inactive panels, without editing the photo.
 const optionGroups = await page.evaluate(() => {
  const before = JSON.stringify(state.adjustments);
  const groups = {};
  for (const button of document.querySelectorAll(".slider-options-toggle")) {
   const key = button.dataset.sliderOptions;
   const body = document.getElementById(button.getAttribute("aria-controls"));
   const label = button.previousElementSibling;
   if (!label?.control || !button.getAttribute("aria-label") || !button.dataset.tooltip?.trim()
    || !body?.hidden || !body.querySelectorAll('input[type="range"]').length
    || button.getAttribute("aria-expanded") !== "false") throw Error("Invalid slider options for " + key);
   (groups[key] ||= []).push({ button, body });
  }
  for (const peers of Object.values(groups)) {
   for (const [expand, trigger] of [[true, peers[0]], [false, peers.at(-1)]]) {
    trigger.button.click();
    for (const {button, body} of peers) {
     if (body.hidden === expand || button.getAttribute("aria-expanded") !== String(expand)) throw Error("Slider options out of sync");
    }
   }
  }
  if (before !== JSON.stringify(state.adjustments)) throw Error("Slider disclosure edited the grade");
  return Object.fromEntries(Object.entries(groups).map(([key, peers]) => [key, peers.length]));
 });
 assert.deepEqual(optionGroups, { shadows: 3, midtones: 3, highlights: 3, sharpen: 2 });
 const hdr = globalTone("hdr");
 await page.locator("#grade-mode-global").click();
 if (await hdr.locator(".group-toggle").getAttribute("aria-expanded") === "false") await hdr.locator(".group-toggle").click();
 const trigger = heading(hdr);
 assert.equal(await trigger.getAttribute("aria-expanded"), "false", "Tone ranges should start closed.");
 assert(await trigger.evaluate(button => HDRTooltips.textFor(button).length > 0));
 const rangeId = await trigger.getAttribute("aria-controls");
 const range = page.locator("#" + rangeId);
 const width = range.locator('input[id$="-width"]');
 assert.equal(await range.isVisible(), false);
 await trigger.focus();
 assert.equal(await width.evaluate(input => { input.focus(); return document.activeElement === input; }), false,
  "A closed Range must not receive focus.");
 await page.keyboard.press("Enter");
 assert.equal(await trigger.getAttribute("aria-expanded"), "true");
 assert.equal(await range.isVisible(), true);
 assert.equal(await heading(globalTone("sdr")).getAttribute("aria-expanded"), "true");
 assert.equal(await heading(localLight).getAttribute("aria-expanded"), "true");
 assert.equal(await hdr.locator('.tone-range-heading[aria-expanded="true"]').count(), 1);
 for (const target of [hdr.locator("#hdr-shadows"), trigger, width]) {
  await target.hover();
  await page.waitForFunction(() => HDRTonePreview.selection()?.zone === "shadows" && !HDRTonePreview.selection()?.local);
 }
 const widthValue = range.locator("output").last();
 const defaultWidth = await widthValue.textContent();
 assert(await trigger.evaluate(button => button.previousElementSibling?.matches("label") &&
   button.closest(".control-heading")?.querySelector("output") && !button.textContent.includes("EV")),
   "Advanced controls belong beside the parent label, without a second readout.");
 const nextRowOffsets = () => hdr.evaluate(panel => {
  const rail = panel.querySelector("#hdr-shadows").closest(".range-shell").querySelector(".slider-track");
  const heading = panel.querySelector("#hdr-midtones").closest(".control-row").querySelector(".control-heading");
  return ["label", "output"].map(selector => heading.querySelector(selector).getBoundingClientRect().top - rail.getBoundingClientRect().bottom);
 });
 const initialOffsets = await nextRowOffsets();
 await change(hdr.locator("#hdr-shadows"), 10);
 await change(width, 6);
 assert.notEqual(await widthValue.textContent(), defaultWidth);
 assert.deepEqual(await nextRowOffsets(), initialOffsets, "Showing the markers must leave the next label and value in place.");
 for (const slider of [hdr.locator("#hdr-shadows"), width]) {
  assert(await slider.evaluate(input => {
   const row = input.closest(".control-row"), label = row.querySelector("label");
   const dot = getComputedStyle(label, "::before");
   const triangle = row.querySelector(".slider-home-index");
   return (dot.content === "none" || dot.display === "none")
    && triangle?.getClientRects().length && getComputedStyle(triangle).visibility === "visible"
    && triangle.getBoundingClientRect().top === row.querySelector(".slider-track").getBoundingClientRect().bottom;
  }), "The home marker must touch the bottom of each rail without a redundant blue dot.");
 }
 await hdr.locator("#hdr-shadows").dblclick();
 assert.equal(Number(await hdr.locator("#hdr-shadows").inputValue()), 0);
 assert.equal(Number(await width.inputValue()), 6, "Resetting a main slider must leave its Range alone.");
 await width.dblclick();
 assert.equal(Number(await width.inputValue()), 5);
 assert.equal(await widthValue.textContent(), defaultWidth);
 await trigger.focus();
 await page.keyboard.press("Space");
 assert.equal(await trigger.getAttribute("aria-expanded"), "false");
 assert.equal(await range.isVisible(), false);
 assert.equal(await heading(globalTone("sdr")).getAttribute("aria-expanded"), "false");
 assert.equal(await heading(localLight).getAttribute("aria-expanded"), "false");

 await createLocalAdjustment(page, "linear_gradient");
 if (capture) fs.mkdirSync(review, {recursive: true});
 for (const theme of ["default-light", "modern-dark"]) {
  await page.evaluate(theme => {
   HDRApplicationShell.openSettings("appearance");
   document.querySelector('[data-theme-option="' + theme + '"]').click();
  }, theme);
  await page.locator("#settings-close").click();
  const rows = measurement[theme] = {};
  for (const [name, panel, lane] of [
   ["global-hdr-tone", hdr, "hdr"], ["global-sdr-tone", globalTone("sdr"), "sdr"], ["local-light", localLight, "hdr"],
  ]) {
   await page.evaluate(lane => switchLane(lane), lane);
   await page.locator(name === "local-light" ? "#grade-mode-local" : "#grade-mode-global").click();
   if (name !== "local-light" && await panel.locator(".group-toggle").getAttribute("aria-expanded") === "false") {
    await panel.locator(".group-toggle").click();
   }
   await page.evaluate(() => document.fonts.ready);
   assert(await panel.isVisible(), name + " must be visible before measuring.");
   rows[name] = await measure(panel);
   assert.equal(rows[name].length, name === "local-light" ? 7 : name === "global-sdr-tone" ? 9 : 8);
   if (name === "global-sdr-tone") {
    assert.deepEqual(rows[name].slice(0, 2).map(row => row.label), ["Exposure", "SDR exposure comp"]);
    const comp = panel.locator("#sdr-output-exposure");
    await change(comp, 1);
    assert.match(await panel.locator('output[data-value-path="sdr.output_exposure"]').innerText(), /^\+?1\.00 EV$/);
    await comp.dblclick();
    assert.equal(Number(await comp.inputValue()), 0);
   }
   await snapshot(panel, theme + "-" + name);
   const button = heading(panel);
   await button.click();
   if (name === "local-light") {
    await button.hover();
    await page.waitForFunction(() => HDRTonePreview.selection()?.zone === "shadows" && HDRTonePreview.selection()?.local);
   }
   const sliders = await panel.locator(".tone-range-body:visible").locator('input[type="range"]').evaluateAll(inputs =>
    inputs.map(input => ({
     x: input.getBoundingClientRect().x, trackHeight: input.closest(".range-shell").querySelector(".slider-track").getBoundingClientRect().height,
     width: input.getBoundingClientRect().width, hitHeight: input.getBoundingClientRect().height,
    })));
   assert.equal(sliders.length, 2);
   assert(sliders.every(row => row.trackHeight < rows[name][0].trackHeight && row.hitHeight === rows[name][0].hitHeight
    && row.x > rows[name][0].x && row.width < rows[name][0].width), JSON.stringify({name, sliders, primary: rows[name][0]}));
   assert.deepEqual(await measure(panel), rows[name], "Opening Range must not resize the main rails.");
   await snapshot(panel, theme + "-" + name + "-range-open");
   await button.click();
  }
  const reference = rows["global-hdr-tone"][0];
  for (const row of Object.values(rows).flat()) {
   assert(row.stacked, JSON.stringify(row));
   for (const dimension of ["x", "labelX", "width", "trackHeight", "hitHeight"]) {
    assert(Math.abs(row[dimension] - reference[dimension]) < 1, JSON.stringify({dimension, row, reference}));
   }
   assert.deepEqual(row.labelFont, reference.labelFont);
   assert.deepEqual(row.valueFont, reference.valueFont);
  }
 }
 if (capture) fs.writeFileSync(path.join(review, "computed-tone-hierarchy.json"), JSON.stringify(measurement, null, 2) + "\n");
 console.log("PASS: Global/Local Tone rail alignment, keyboard disclosure, live values, reset isolation and zone preview in light/dark.");
}

async function assertSoloTitleVisible(trigger) {
 const bounds = await trigger.evaluate(async element => {
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const rail = element.closest(".grade-rail");
  const header = rail.querySelector(".grade-header");
  const tabs = element.closest(".lane-folder-shell, .local-lane-folder")?.querySelector(".grade-folder-tabs");
  const title = (element.closest(".control-group-header") || element).getBoundingClientRect();
  return { start: Math.max(header.getBoundingClientRect().bottom, tabs?.getBoundingClientRect().bottom || 0),
   title: title.top, firstControl: title.bottom + title.height, end: rail.getBoundingClientRect().bottom };
 });
 assert(bounds.title >= bounds.start - 1 && bounds.firstControl <= bounds.end + 1,
  "Solo should reveal the heading and first control below the sticky tabs: " + JSON.stringify(bounds));
}

// Steve's December 19 notes #07 and #08: the Tint spectrum stays visible, and
// HSL sampling, selection and channel reset read as separate groups.
// Compare incremental feedback with a clean panel refresh on a disposable
// grade. Run synchronously so no queued save can see the temporary values.
async function verifySliderFeedback(page) {
 const result = await page.evaluate(() => {
  const lane = state.currentView, original = state.adjustments;
  const refresh = () => { syncControlsFromState(); renderControlState(); };
  const read = () => ({
   values: [...els.valueOutputs].map(out => [out.dataset.valuePath, out.textContent]),
   sliders: [...els.controls].filter(el => el.type === "range").map(el =>
    [el.dataset.path, el.value, el.getAttribute("aria-valuetext"), el.disabled]),
   modified: [...document.querySelectorAll(".control-row.modified,.control-group.modified,[data-wheel-range].modified")]
    .map(el => el.dataset.controlPath || el.dataset.group || el.dataset.wheelRange),
   overrides: [...document.querySelectorAll("[data-stock-reset]:not([hidden])")].map(el => el.dataset.stockReset),
   stages: [...document.querySelectorAll(".film-stage-summary,.film-stage-mod")].map(el => [el.textContent, el.title]),
  });
  const paths = [lane + ".tint",lane + ".tint_hue",lane + ".exposure","current.color_grading.shadows.luminance_ev",
   "current.film_look.grain_amount","current.film_look.halation_amount","current.film_look.print_contrast"];
  if (lane === "hdr") paths.push("hdr.tone_equalizer_smoothing","hdr.highlight_compression_target_nits","hdr.highlight_compression_start_nits");
  else paths.push("sdr.highlight_compression_start_percent");
  const errors = [];
  try {
   state.adjustments = structuredClone(original);
   HDRFilmCharacter.select(state.adjustments[lane].film_look,"kodak_portra_800");
   refresh();
   for (const path of paths) {
    const el = document.querySelector(`input[data-path="${path}"]`);
    if (el?.type !== "range") throw Error("Missing slider " + path);
    const old = el.value;
    el.value = path.endsWith("target_nits") ? el.min : el.value === el.max ? el.min : el.max;
    if (el.value === old) throw Error("No movement " + path);
    el.dispatchEvent(new Event("input",{bubbles:true}));
    flushToneControlState();
    const fast = read();
    refresh();
    const full = read();
    for (const key of Object.keys(fast)) {
     if (JSON.stringify(fast[key]) !== JSON.stringify(full[key])) {
      const i = full[key].findIndex((v,i)=>JSON.stringify(v)!==JSON.stringify(fast[key][i]));
      errors.push({path,key,live:fast[key][i],refreshed:full[key][i]});
     }
    }
   }
   return {errors,count:paths.length,lane};
  } finally {
   state.adjustments = original;
   refresh();
  }
 });
 assert.deepEqual(result.errors, []);
 console.log("PASS",result.lane,result.count,"slider refresh comparisons");
}

async function verifyTintRailAndHslGroups(page) {
 const tint = await page.evaluate(() => {
  const read = input => {
   const shell = input.closest(".range-shell"), track = getComputedStyle(shell.querySelector(".slider-track")), fill = getComputedStyle(shell.querySelector(".slider-fill"));
   return {track: track.backgroundImage, fill: [fill.backgroundImage, fill.backgroundColor], modified: shell.dataset.modified};
  };
  const probe = document.createElement("div"); probe.style.background = "var(--rail-tint-spectrum)"; document.body.append(probe);
  const spectrum = getComputedStyle(probe).backgroundImage; probe.remove();
  return ["#hdr-tint", "#sdr-tint", 'input[data-local-grade="tint"]'].map(selector => {
   const input = document.querySelector(selector), home = input.value;
   const rest = read(input);
   // Visual state only: no input event, so the grade is untouched.
   input.value = String(Number(input.max) * .6); updateRangeVisual(input);
   const moved = read(input);
   input.value = home; updateRangeVisual(input);
   return {selector, spectrum, rest, moved};
  });
 });
 for (const row of tint) {
  assert.equal(row.rest.modified, "false", JSON.stringify(row)); assert.equal(row.moved.modified, "true", JSON.stringify(row));
  for (const state of [row.rest, row.moved]) {
   assert.equal(state.track, row.spectrum, `Tint rail must show its full spectrum: ${JSON.stringify(row)}`);
   assert.deepEqual(state.fill, ["none", "rgba(0, 0, 0, 0)"], `No value fill may cover the Tint spectrum: ${JSON.stringify(row)}`);
  }
 }

 const group = page.locator('[data-group="hsl"]'), toggle = group.locator(".group-toggle");
 const wasCollapsed = await toggle.getAttribute("aria-expanded") === "false";
 if (wasCollapsed) await toggle.click();
 const panel = page.locator("#hsl-global-panel");
 const modes = () => panel.locator("[data-hsl-mode]").evaluateAll(buttons => buttons.map(button => {
  const css = getComputedStyle(button), box = button.getBoundingClientRect();
  return {mode: button.dataset.hslMode, pressed: button.getAttribute("aria-pressed"), look: [css.color, css.backgroundColor, css.boxShadow].join("|"), top: box.top, left: box.left, right: box.right};
 }));
 const assertMode = async expected => {
  const rows = await modes();
  assert.deepEqual(rows.map(row => row.pressed), rows.map(row => String(row.mode === expected)), JSON.stringify(rows));
  const chosen = rows.find(row => row.mode === expected);
  for (const row of rows.filter(row => row !== chosen)) assert.notEqual(row.look, chosen.look, `The chosen sampling mode must look different: ${JSON.stringify(rows)}`);
  // One joined plate: same row, segments touching (1 px edge between them).
  for (let i = 1; i < rows.length; i++) assert(rows[i].top === rows[0].top && rows[i].left - rows[i - 1].right <= 1.5, JSON.stringify(rows));
 };
 await assertMode("pick");
 await panel.locator('[data-hsl-mode="add"]').click();
 await assertMode("add");
 assert.equal(await panel.locator('[data-hsl-action="stop"]').isVisible(), true, "Stop picking appears while sampling.");
 await page.keyboard.press("Escape");
 assert.equal(await panel.locator('[data-hsl-action="stop"]').isVisible(), false);
 await panel.locator('[data-hsl-mode="pick"]').click(); await page.keyboard.press("Escape");
 await assertMode("pick");
 const selection = panel.getByRole("button", {name: "Show selection", exact: true});
 assert.equal(await selection.getAttribute("aria-pressed"), "false");
 const layout = await panel.evaluate(host => {
  const limit = host.getBoundingClientRect().right + .5;
  return [...host.querySelectorAll(".hsl-sampling > *, .hsl-title > *, .hsl-channels > *, .hsl-customs > *")]
   .filter(node => !node.hidden).every(node => node.getBoundingClientRect().right <= limit);
 });
 assert(layout, "HSL rows must fit the Control Panel width without overflow.");

 const reset = panel.locator('[data-hsl-action="reset"]');
 assert.equal(await reset.isVisible(), false, "An unchanged channel shows no channel Reset.");
 await panel.locator('input[data-hsl-key="saturation"]').evaluate(input => {
  input.value = "20"; input.dispatchEvent(new Event("input", {bubbles: true})); input.dispatchEvent(new Event("change", {bubbles: true}));
 });
 assert.equal(await reset.isVisible(), true);
 const beside = await panel.evaluate(host => {
  const name = host.querySelector(".hsl-title strong").getBoundingClientRect(), button = host.querySelector('[data-hsl-action="reset"]').getBoundingClientRect();
  return {sameRow: Math.abs((name.top + name.bottom) - (button.top + button.bottom)) / 2 <= 2, gap: button.left - name.right};
 });
 assert(beside.sameRow && beside.gap >= 0 && beside.gap <= 16, `Channel Reset sits beside the channel name: ${JSON.stringify(beside)}`);
 assert.match(await reset.getAttribute("aria-label"), /channel/);
 await reset.click();
 assert.equal(await reset.isVisible(), false);
 assert.equal(await group.evaluate(node => node.classList.contains("modified")), false, "Channel Reset restores the neutral HSL module.");
 if (wasCollapsed) await toggle.click();
 console.log("PASS: Tint spectrum at rest and moved, HSL sampling plate, selection toggle, fit and channel Reset.");
}

(async () => {
 const browser = await chromium.launch(), page = await browser.newPage();
 const errors = []; page.on("pageerror", e => errors.push(e.message));
 const output = path.resolve(process.env.HDR_FINISHER_PANEL_REVIEW_OUTPUT || "output/control-panel-polish"); fs.mkdirSync(output, {recursive:true});
 try {
  await page.goto(process.env.HDR_FINISHER_URL || "http://127.0.0.1:8765");
  const data = await page.evaluate(() => {
   const c=document.createElement("canvas");c.width=192;c.height=128;
   const ctx=c.getContext("2d");ctx.fillStyle="#889aaf";ctx.fillRect(0,0,192,128);ctx.fillStyle="#222";ctx.fillRect(94,62,4,4);
   return c.toDataURL().split(",")[1];
  });
  await page.locator("#file-input").setInputFiles({name:"panel-check.png",mimeType:"image/png",buffer:Buffer.from(data,"base64")});
  await page.waitForFunction(()=>state.session&&!state.importInProgress&&document.body.dataset.workflow==="grade",null,{timeout:120000});
  await page.waitForFunction(()=>activePreviewElement()?.getBoundingClientRect().width>0,null,{timeout:10000});
  const gradeRail = page.locator(".grade-rail");
  const trackWidths = {};
  const checkTrack = async (owner, name, collapsible) => {trackWidths[name] = await verifyPermanentTrack(page, owner, output, name, collapsible);};
  await checkTrack(gradeRail,"grade-global",page.locator("#control-mode-global .lane-folder-shell"));
  const chrome = await page.evaluate(() => {
   const header = document.querySelector('#grade-workflow-panel .control-title-row');
   const title = header.querySelector('.panel-title');
   const row = header.getBoundingClientRect(), text = title.getBoundingClientRect();
   return { contained: text.top >= row.top && text.bottom <= row.bottom, centreError: Math.abs((text.top + text.bottom - row.top - row.bottom) / 2), height: row.height };
  });
  assert.equal(chrome.height, 40);
  assert(chrome.contained, 'Control Panel title escapes its title row');
  assert(chrome.centreError <= 1, 'Control Panel title is not vertically centred');
  const initial=await page.evaluate(()=>{
   const group=document.querySelector('[data-group="film-look"]');
   const title=group.querySelector('.control-group-name'),raw=document.querySelector('#raw-settings-toggle > span');
   const a=getComputedStyle(title),b=getComputedStyle(raw);
   return {filmModified:group.classList.contains('modified'),title:[a.color,a.fontSize,a.textTransform],raw:[b.color,b.fontSize,b.textTransform],ev:formatControlValue('current.film_look.print_exposure',.14),hslModified:document.querySelector('[data-group="hsl"]').classList.contains('modified')};
  });
  console.log('Initial panel',initial);
  assert.equal(initial.filmModified,false,'neutral film must not appear edited');assert.equal(initial.hslModified,false,'neutral HSL must not appear edited');assert.deepEqual(initial.title,initial.raw);assert.equal(initial.ev,'+0.14 EV');
  const solo = page.locator("#grade-solo");
  const tone = page.locator('[data-group="hdr-tone"] .group-toggle');
  const curves = page.locator('[data-group="curves"] .group-toggle');
  const beforeSolo = await page.evaluate(() => JSON.stringify(state.adjustments));
  await tone.click();
  await curves.click();
  assert.equal(await tone.getAttribute("aria-expanded"), "true");
  await solo.click();
  await curves.click();
  assert.equal(await tone.getAttribute("aria-expanded"), "true");
  await curves.click();
  assert.equal(await tone.getAttribute("aria-expanded"), "false");
  await assertSoloTitleVisible(curves);
  // Closing a tall section above Film Look used to leave its title offscreen.
  const film = page.locator('[data-group="film-look"] .group-toggle');
  await tone.click();
  await assertSoloTitleVisible(tone);
  await film.click();
  await assertSoloTitleVisible(film);
  await tone.click();
  await assertSoloTitleVisible(tone);
  await curves.click();
  await curves.click();
  await solo.click();
  assert.equal(await page.evaluate(() => JSON.stringify(state.adjustments)), beforeSolo);
  await verifyTintRailAndHslGroups(page);
  await verifySliderFeedback(page);
  await page.locator('[data-group="color-grading"] .group-toggle').click();
  await page.screenshot({path:path.join(output,'global.png')});
  const positions=await page.evaluate(()=>{
   const rail=document.querySelector('.grade-rail');rail.scrollTop=120;
   return {top:rail.scrollTop};
  });
  await page.evaluate(()=>switchLane('sdr'));
  assert.equal(await page.evaluate(()=>document.querySelector('.grade-rail').scrollTop),positions.top,'SDR tab changed control-panel scroll');
  await verifySliderFeedback(page);
  await page.evaluate(()=>switchLane('hdr'));
  await selectLocalDraft(page,"brush");
  await solo.click();
  const light = page.locator('[data-local-grade-section="light"] details.control-foldout');
  const color = page.locator('[data-local-grade-section="color"] details.control-foldout');
  await color.locator("summary").first().click();
  assert.equal(await light.evaluate(el => el.open), false);
  await assertSoloTitleVisible(color.locator("summary").first());
  await light.locator("summary").first().click();
  assert.equal(await color.evaluate(el => el.open), false);
  await assertSoloTitleVisible(light.locator("summary").first());
  await solo.click();
  await gradeRail.evaluate(rail => { rail.scrollTop = 0; });
  const local=await page.evaluate(()=>{
   const r=s=>document.querySelector(s).getBoundingClientRect();const list=r('#local-adjustment-list'),tools=r('#control-mode-local .local-tool-strip'),actions=r('#local-mask-actions'),icon=r('[data-local-tool="brush"] .local-tool-icon');
   return {listTop:list.top,list:list.bottom,toolBottom:tools.bottom,actions:actions.top,icon:[icon.width,icon.height],more:!!document.querySelector('.local-more-menu'),visible:getComputedStyle(document.querySelector('#local-mask-actions')).display};
  });
  // November 4 layout: New adjustment tools above the Masks list, mask actions below it.
  assert(local.listTop>=local.toolBottom&&local.actions>=local.list,`Local order: ${JSON.stringify(local)}`);assert.equal(local.icon[0],local.icon[1]);assert.equal(local.more,false);assert.notEqual(local.visible,'none');
  const compact=await page.evaluate(()=>{
   const surface=document.querySelector('#local-adjustments-panel > .local-stack-surface');
   const list=document.getElementById('local-adjustment-list'),style=getComputedStyle(surface);
   const empty=document.getElementById('local-empty');
   const lane=()=>surface.offsetWidth-surface.clientWidth-surface.clientLeft-parseFloat(style.borderRightWidth);
   const short=lane();
   // The unused brush is not a saved row. Give the real list seven layout-only rows.
   empty.style.display='none';
   while(list.children.length<7){
    const row=document.createElement('li');
    row.className='local-adjustment-item';row.dataset.layoutFixture='true';
    row.textContent=`Test adjustment ${list.children.length+1}`;list.append(row);
   }
   const rows=[...list.children].map(row=>row.getBoundingClientRect());
   return {short,height:surface.clientHeight,sixFit:rows[5].bottom<=surface.getBoundingClientRect().bottom,seventhBelow:rows[6].bottom>surface.getBoundingClientRect().bottom,heights:rows.map(r=>r.height),nested:getComputedStyle(list).overflowY,gutter:lane()};
  });
  assert.equal(compact.height,204);assert(compact.sixFit&&compact.seventhBelow);assert(compact.heights.every(h=>h===34));
  assert.equal(compact.short,15);assert.equal(compact.gutter,15);assert.equal(compact.nested,'visible');
  await page.screenshot({path:path.join(output,'compact-local.png')});
  await page.evaluate(()=>{
   document.querySelectorAll('[data-layout-fixture]').forEach(row=>row.remove());
   document.getElementById('local-empty').style.removeProperty('display');
  });
  await checkTrack(page.locator("#local-adjustments-panel > .local-stack-surface"),"local-stack");
  await checkTrack(gradeRail,"grade-local",page.locator("#control-mode-local .local-lane-folder"));
  await page.screenshot({path:path.join(output,'local.png')});
  await verifyToneHierarchy(page);
  await page.locator('#grade-mode-retouch').click();
  const railChrome = await page.locator(".grade-rail").evaluate(rail => {
    const header = rail.querySelector(".control-title-row");
    const rect = rail.getBoundingClientRect();
    const style = getComputedStyle(rail);
    return { edge: rect.right - header.getBoundingClientRect().right,
      overflowing: rail.scrollHeight > rail.clientHeight,
      rightBorder: parseFloat(style.borderRightWidth),
      gutter: rail.offsetWidth - rail.clientWidth - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth) };
  });
  assert.equal(railChrome.gutter, 15, "Outer rail always reserves the track");
  assert(Math.abs(railChrome.edge - railChrome.rightBorder - railChrome.gutter) <= 1, "Grade title divider must reach the lane or outside edge");
  const tool=await page.evaluate(()=>`#retouch-mode-${retouchUI.mode}`);
  await page.locator(tool).click();assert.equal(await page.evaluate(()=>retouchUI.active),false);
  await page.locator(tool).click();assert.equal(await page.evaluate(()=>retouchUI.active),true);
  const point=await page.evaluate(()=>{const r=activePreviewElement().getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};});
  await page.mouse.click(point.x,point.y);
  await page.waitForFunction(()=>!retouchUI.busy&&state.editDocument.repairs.length===1,null,{timeout:60000});
  await page.screenshot({path:path.join(output,'retouch.png')});
  await checkTrack(gradeRail,"grade-retouch");
  await checkTrack(page.locator(".repair-stack-surface"),"repair-stack");
  if (await page.locator(".source-rail").evaluate(node=>node.classList.contains("collapsed")))
   await page.locator("#source-rail-expand").click();
  await checkTrack(page.locator(".source-rail"),"metadata");
  await page.locator('[data-workflow-tab="proof"]').click();
  await checkTrack(page.locator("#proof-workflow-panel"),"proof-settings");
  const photo=path.resolve('tests/fixtures/sdr_gradient.png');
  await page.evaluate(async photo=>{await desktop.grantSourcePath(photo);await batchExport.open([photo],{fromLibrary:true});},photo);
  await page.locator('.batch-photo').click();
  assert.equal(await page.locator('.batch-photo').getAttribute('aria-selected'),'true');
  const outline=await page.locator('.batch-photo').evaluate(e=>{const c=getComputedStyle(e,'::after');return {above:[...e.querySelectorAll('img,canvas')].every(child=>Number(c.zIndex)>(Number(getComputedStyle(child).zIndex)||0)),border:parseFloat(c.borderTopWidth),pointer:c.pointerEvents};});
  assert(outline.above&&outline.border>0);assert.equal(outline.pointer,'none');
  // The preset name is edited in Save as / Rename dialogs (afffa1f4); measure the visible destination field.
  await page.waitForSelector('#batch-directory',{state:'visible'});
  const sections = page.locator(".batch-settings-scroll > details[open]");
  const expanded = await sections.elementHandles();
  for (const section of expanded) await section.evaluate(node => { node.open = false; });
  await checkTrack(page.locator(".batch-settings-scroll"),"export-settings");
  for (const section of expanded) await section.evaluate(node => { node.open = true; });
  await page.screenshot({path:path.join(output,'export.png')});
  assert.equal(await page.locator('.batch-preset-help').count(),0);
  const field=await page.locator('#batch-directory').evaluate(e=>({height:e.getBoundingClientRect().height,box:getComputedStyle(e).boxSizing}));assert(field.height>=34,`Export field: ${JSON.stringify(field)}`);assert.equal(field.box,'border-box');
  await page.evaluate(()=>HDRApplicationShell.openSettings("general"));
  await checkTrack(page.locator(".settings-content"),"application-settings");
  await page.locator("#settings-close").click();
  await page.locator('[data-workflow-tab="import"]').click();
  const library=page.frameLocator("#library-frame");
  const details=library.locator("#details");
  if (!await details.isVisible()) await library.locator("#collapse-right").click();
  await checkTrack(details,"library-details");
  console.log("Stable content widths in CSS pixels:",JSON.stringify(trackWidths));
  assert.deepEqual(errors,[]);console.log('PASS: title spacing, stable painted tracks, overflow-only native arrows and thumb, EV readout, stable SDR scroll, local actions, round icons, retouch brush stroke and export fields');
 } catch(error) {
  console.error('Panel diagnostics',await page.evaluate(()=>({errors:typeof state==='undefined'?null:state.gpuPreview?.detail,workflow:document.body.dataset.workflow,retouch:typeof retouchUI==='undefined'?null:{active:retouchUI.active,busy:retouchUI.busy},status:document.querySelector('#retouch-status')?.textContent})).catch(()=>null),errors);
  await page.screenshot({path:path.join(output,'failure.png')}).catch(()=>{});throw error;
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
