const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const film=require("../frontend/film-character.js");

for (const recipe of [{bloom_amount:20}, {stock_overrides:"damaged"}, "damaged"]) {
  test(`saved Film Look reaches recovery before unknown or damaged data is discarded: ${JSON.stringify(recipe)}`, async () => {
    let requested;
    const state={groupPresetContext:{groupId:"hdr-film-look",group:"film-look",lane:"hdr",paths:["hdr.film_look"]},adjustments:{hdr:{film_look:film.expand({})},sdr:{exposure:.7}}};
    const before=JSON.stringify(state.adjustments);
    const context=vm.createContext({state,Map,console,HDRFilmCharacter:film,els:{groupPresetStatus:{}},
      window:{HDRDialogs:{choose:async()=>"leave"}},
      fetch:async(url,options)=>{requested=JSON.parse(options.body);return {ok:true,json:async()=>({value:requested.value,notice:{reason:"Needs attention"}})};}});
    vm.runInContext(fs.readFileSync(require.resolve("../frontend/group-presets.js"),"utf8"),context);
    await context.applyGroupPreset({groupId:"hdr-film-look",values:{"hdr.film_look":recipe},app_version:"99.0.0",section_versions:{film_look:9}});
    assert.equal(requested.app_version,"99.0.0");
    assert.equal(requested.section_versions.film_look,9);
    if(typeof recipe === "string")assert.equal(requested.value.hdr.film_look,recipe);
    else for(const [key,value] of Object.entries(recipe))assert.deepEqual(requested.value.hdr.film_look[key],value);
    assert.equal(JSON.stringify(state.adjustments),before);
  });
}

test("a Global preset cannot change the retiring grade while a reload is pending", async () => {
  const {declarations} = require("./frontend-source.js");
  const response = Promise.withResolvers();
  const state = {
    session: {session_id: "original"},
    groupPresetContext: {groupId: "hdr-tone", group: "tone", lane: "hdr", paths: ["hdr.exposure"]},
    adjustments: {hdr: {exposure: 0}},
  };
  let replacing = false, requests = 0;
  const noop = () => {};
  const context = vm.createContext({
    state, HDRGradeSaving: {replacing: () => replacing},
    fetch: () => { requests++; return response.promise; },
    syncControlsFromState: noop, syncCurveControlsFromState: noop, drawCurveEditor: noop,
    drawToneEqualizerEditor: noop, renderControlState: noop, renderVignetteCenter: noop,
    invalidatePreview: noop, debouncePreview: noop,
  });
  vm.runInContext(declarations("applyGroupPreset", "presetPathAllowed", "setGroupPresetPathValue",
    "getValueByPath", "setValueByPath", "resolveAdjustmentPath") + "\nfunction closeGroupPresetDialog() {}", context);
  const preset = {groupId: "hdr-tone", values: {"hdr.exposure": 1}};
  const reading = context.applyGroupPreset(preset);
  replacing = true;
  const duringReload = context.applyGroupPreset(preset);
  response.resolve({ok: true, json: async () => ({value: {hdr: {exposure: 1}}})});
  await Promise.all([reading, duringReload]);
  assert.equal(state.adjustments.hdr.exposure, 0);
  assert.equal(requests, 1);
});

test("a preset whose method is unavailable applies the saved reader's default Denoise", async () => {
  const {declarations} = require("./frontend-source.js");
  const state = {
    session: {session_id: "photo"},
    groupPresetContext: {groupId: "denoise", group: "denoise", paths: ["denoise.controls"]},
    denoise: {enabled: true, controls: {method: "high_iso"}},
  };
  const defaults = {enabled: false, controls: {method: "clean_grain", amount: .6}};
  const context = vm.createContext({
    state,
    fetch: async (_url, options) => {
      const {value} = JSON.parse(options.body);
      assert.equal(value.enabled, true);
      assert.equal(value.controls.method, "micro_grain");
      return {ok: true, json: async () => ({value: defaults, notice: null})};
    },
    window: {HDRDialogs: {choose: () => assert.fail("A defaulted preset must not ask for a choice")}},
    setDenoiseEnabled: async enabled => {state.denoise.enabled = enabled;},
    commitDenoiseControl: async () => assert.fail("Changing only controls would leave Denoise on"),
  });
  vm.runInContext(declarations("applyGroupPreset", "presetPathAllowed", "setGroupPresetPathValue",
    "getValueByPath", "setValueByPath", "resolveAdjustmentPath") + "\nfunction closeGroupPresetDialog() {}", context);
  await context.applyGroupPreset({groupId: "denoise", values: {"denoise.controls": {method: "micro_grain"}}});
  assert.equal(JSON.stringify(state.denoise), JSON.stringify(defaults));
});
