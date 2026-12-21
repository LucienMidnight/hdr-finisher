const assert = require("node:assert/strict");
const { test } = require("node:test");
const model = require("../frontend/tone-preview-model.js");
const tone = require("../frontend/tone-engine.js");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

for (const [platform, modifier] of [["darwin", "Option"], ["win32", "Alt"]]) {
  test(`${platform} endpoint tooltips name the platform's drag modifier`, () => {
    const controls = ["hdr.blacks", "hdr.whites", "sdr.blacks", "sdr.whites", "blacks", "whites"].map(controlPath => {
      const label = { dataset: {}, classList: { add() {} } };
      return { dataset: controlPath.includes(".") ? { path: controlPath } : { localGrade: controlPath }, closest: () => ({ querySelector: () => label }), label };
    });
    const window = { hdrFinisherDesktop: { platform }, HDRTonePreviewModel: model, addEventListener() {} };
    const context = vm.createContext({
      window,
      document: { querySelectorAll: () => controls, addEventListener() {}, getElementById: () => null },
      MutationObserver: class { observe() {} },
    });
    for (const file of ["shortcut-labels.js", "tone-preview-ui.js"]) {
      vm.runInContext(fs.readFileSync(path.join(__dirname, "../frontend", file), "utf8"), context);
    }
    for (const control of controls) {
      assert.ok(control.label.dataset.tooltip.includes(`${modifier}-drag`));
      assert.ok(!control.label.dataset.tooltip.includes("Alt/Option"));
    }
  });
}

test("Tone gestures recognize all global and local ranges without matching unrelated controls", () => {
  for (const prefix of ["", "hdr.", "sdr."]) {
    for (const zone of ["blacks", "shadows", "midtones", "highlights", "whites"]) {
      assert.equal(model.control(prefix + zone).zone, zone);
      for (const suffix of ["_center", "_width"]) assert.ok(model.control(prefix + zone + suffix));
    }
  }
  for (const path of ["hdr.exposure", "shared.blacks", "color_grading.shadows", "midtones_width_extra", ""]) assert.equal(model.control(path), null);
});

test("Effective neutral-ray ranges use photographic grey and overlapping shelves in both lanes", () => {
  for (const hdr of [false, true]) {
    const grey = 0.18 * (hdr ? 0.18 : 100 / 203);
    const sample = (zone, luminance, selected = {}) => model.influence(selected, hdr, zone, luminance, tone);
    assert.equal(sample("midtones", grey).weight, 1);
    assert.equal(sample("midtones", grey / 4).weight, 0);
    assert.equal(sample("blacks", 0).weight, 1);
    assert.ok(sample("blacks", grey / 4).weight > 0);
    assert.equal(sample("blacks", grey / 2).weight, 0);
    assert.equal(sample("whites", grey * 2).weight, 0);
    const diffuse = sample("whites", grey / .18).weight;
    assert.ok(diffuse > .7 && diffuse < 1);
    assert.equal(sample("whites", grey / .18, { highlight_compression_target_nits: 4000 }).weight, diffuse);
    assert.equal(sample("whites", grey * 2**3.25).weight, 1);
    assert.equal(sample("whites", grey * 2**9).weight, .5);
    assert.equal(sample("midtones", 0).weight, 0);
    assert.equal(sample("midtones", grey, { tone_section_enabled: false }).weight, 0);
  }
});

test("Effective ranges include the real combined limiter without moving the frozen guide", () => {
  const branch = { blacks: 100, shadows: -100, midtones: 100, highlights: -100, whites: -100,
    midtones_center: -4, midtones_width: 12, shadows_width: 12, highlights_width: 12 };
  const limiter = tone.parameters(branch, true)[3];
  assert.ok(limiter > 0 && limiter < 1);
  const actual = model.influence(branch, true, "midtones", 0.0324 * 2 ** -4, tone);
  assert.ok(actual.weight <= limiter);
  assert.equal(actual.limiter, limiter);
});

for (const lane of ["hdr", "sdr"]) test(`Disabled ${lane.toUpperCase()} local grades have no diagnostic influence`, () => {
  const local = { hdr_grade: { enabled: true }, sdr_grade: { enabled: true } };
  local[`${lane}_grade`].enabled = false;
  for (const selected of ["hdr", "sdr"]) {
    const result = model.influence(local[`${selected}_grade`], selected === "hdr", "blacks", 0, tone);
    assert.equal(result.weight, selected === lane ? 0 : 1);
    assert.equal(result.limiter, selected === lane ? 0 : 1);
  }
});

test("Finished endpoint contact and overshoot count, but nearby tones do not", () => {
  for (const peak of [1, 1000 * 0.18 / 203]) {
    assert.equal(model.endpoint(peak, { peak }), true);
    assert.equal(model.endpoint(peak * 1.2, { peak }), true);
    assert.equal(model.endpoint(peak * 0.9995, { peak }), true);
    assert.equal(model.endpoint(peak * 0.998, { peak }), false);
  }
  assert.equal(model.endpoint(0, { black: true }), true);
  assert.equal(model.endpoint(-0.2, { black: true }), true);
  assert.equal(model.endpoint(0.0000005, { black: true }), true);
  assert.equal(model.endpoint(0.000002, { black: true }), false);
  for (const post of [NaN, Infinity, -Infinity]) assert.equal(model.endpoint(post), false);
});

test("Display guidance maps reported physical nits, not headroom against an assumed project white", () => {
  assert.equal(model.displayPeak({ max_luminance_nits: 1000 }, 100), 1.8);
  assert.equal(model.displayPeak({ nominal_headroom: 2, sdr_white_nits: 100 }, 100), 0.72);
  assert.equal(model.displayPeak({ nominal_headroom: 2 }), 0);
  assert.equal(model.displayPeak(null), 0);
});


test("Tone preview replaces its diagnostic engine after the renderer device changes", () => {
  const listeners = new Map();
  let nextFrame;
  const engines = [];
  class Element {
    constructor() { this.dataset = {}; this.classList = { add() {}, remove() {}, contains: () => true }; }
    matches() { return true; }
    closest() { return null; }
    getClientRects() { return [{}]; }
    setAttribute() {}
    append() {}
  }
  const input = new Element();
  input.dataset.path = "hdr.blacks";
  input.isConnected = true;
  const renderer = { available: true, device: {} };
  const window = { HDRShortcuts: { isMac: () => false }, HDRTonePreviewModel: { control: () => ({ lane: "hdr", zone: "blacks", dimension: "amount" }),
    influence: () => ({ limiter: 1, weight: 1 }) },
    HDRTonePreviewGpu: class {
      constructor(gpu) { this.device = gpu.device; this.ready = Promise.resolve(); engines.push(this); }
      destroy() { this.destroyed = true; }
    }, addEventListener() {} };
  const context = vm.createContext({ window, Element,
    state: { activeWorkflow: "grade", currentView: "hdr", session: { session_id: "photo" }, adjustments: { hdr: {} } },
    document: { querySelectorAll: () => [], getElementById: () => null, createElement: () => new Element(),
      addEventListener: (name, handler) => listeners.set(name, handler) },
    els: { previewPrimaryPane: new Element() }, MutationObserver: class { observe() {} },
    geometryDraftActive: () => false, denoiseNoiseViewActive: () => false, geometrySignature: () => "{}",
    projectReferenceWhiteNits: () => 203, uiToken: () => "ink", drawHistogram() {},
    requestAnimationFrame: callback => { nextFrame = callback; return 1; } });
  context.state.gpuPreview = renderer;
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../frontend/tone-preview-ui.js"), "utf8"), context);
  listeners.get("pointerover")({ target: input });
  nextFrame();
  assert.equal(engines.length, 1);
  const oldDevice = renderer.device;
  renderer.device = {};
  nextFrame();
  assert.equal(engines.length, 2);
  assert.equal(engines[0].destroyed, true);
  assert.equal(engines[0].device, oldDevice);
  assert.equal(engines[1].device, renderer.device);
});

test("Tone can prepare its own shader inputs before the first Grade draw", async () => {
  const { HDRGpuParamLayout } = require("../frontend/gpu-param-layout.js");
  const window = { HDRGpuParamLayout, HDRWebGPUShaders: { SHADER_SOURCE: "" } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../frontend/tone-preview-gpu.js"), "utf8"),
    { window, GPUShaderStage: {}, GPUBufferUsage: {} });
  const buffers = new Set();
  const device = {
    createBindGroupLayout() {}, createPipelineLayout() {}, createShaderModule() {},
    createBuffer({ size }) {
      const buffer = { size, destroy() { buffers.delete(buffer); } };
      buffers.add(buffer);
      return buffer;
    },
    async createRenderPipelineAsync() { return {}; },
  };
  const canvas = { getContext: () => ({ configure() {}, unconfigure() {} }) };
  const renderer = { device, paramBuffer: null };
  const preview = new window.HDRTonePreviewGpu(renderer, canvas);
  await preview.ready;
  assert.equal(preview.params.size, new Float32Array(HDRGpuParamLayout.count).byteLength);
  assert.equal(renderer.paramBuffer, null);
  preview.destroy();
  assert.equal(buffers.size, 0);
});
