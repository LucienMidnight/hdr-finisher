const { importTestPattern } = require("./helpers/import-test-pattern");
const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { pythonExecutable } = require("../tools/lib/platform.cjs");

const baseUrl = process.env.HDR_FINISHER_URL || "http://127.0.0.1:8765";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

(async () => {
  const browser = await chromium.launch({
    headless: true,
    channel: "msedge",
    args: ["--enable-unsafe-webgpu", "--enable-features=Vulkan,UseSkiaRenderer"],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await importTestPattern(page);
    await page.waitForFunction(() => state.session?.session_id && state.gpuPreview?.available).catch(async error => {
      console.error(await page.evaluate(() => ({session:state.session?.session_id,gpu:state.gpuPreview?.detail}))); throw error;
    });

    const result = await page.evaluate(async () => {
      const renderer = state.gpuPreview;
      const drain = async () => {
        const deadline = performance.now() + 120000;
        while (state.gpuDraftInFlight || state.previewScheduler?.frameInFlight
          || state.scopeRequestInFlight || state.gpuScopeRequestInFlight
          || state.pendingScopeRequest || state.pendingGpuScopeRequest
          || pendingHighlightAnchors.size || exactHighlightAnchorInflight.size) {
          if (performance.now() > deadline) throw new Error("Automatic work did not settle");
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        state.previewScheduler.cancel();
        window.clearTimeout(state.refreshTimer);
        state.renderCoordinator.cancelCatchUp(state.currentView);
        state.renderCoordinator.cancelPan(state.currentView);
      };
      await drain();
      const device = renderer.device;
      const texture = device.createTexture({
        size: { width: 3, height: 1 },
        format: "rgba32float",
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      const source = new Float32Array([
        10, 0.1, 0.1, 1,
        0.1, 10, 0.1, 1,
        0.1, 0.1, 10, 1,
      ]);
      device.queue.writeTexture({ texture }, source, { bytesPerRow: 3 * 16 }, { width: 3, height: 1 });
      const params = new Float32Array(160);
      params[2] = 0.7;
      params[8] = 0.5;
      params[9] = 0.1845;
      params[110] = 1;
      const measured = await renderer.measureToneAdjustedPeak(
        { texture, width: 3, height: 1 },
        params,
        "maximum",
        `saturated-test-${performance.now()}`,
      );
      const luma = ([r, g, b]) => 0.2722287 * r + 0.6740818 * g + 0.0536895 * b;
      const toneRgb = (pixel) => {
        let rgb = pixel.map((value) => value * 2 ** params[2]);
        const y = Math.max(luma(rgb), 0);
        const stops = Math.log2(Math.max(y, 1e-8) / params[9]);
        const target = params[9] * 2 ** Math.max(-32, Math.min(32, stops * 2 ** params[8]));
        rgb = rgb.map((value) => value * target / y);
        return rgb;
      };
      const tone = (pixel) => Math.max(...toneRgb(pixel));
      const expected = Math.max(tone([10, 0.1, 0.1]), tone([0.1, 10, 0.1]), tone([0.1, 0.1, 10]));
      params[110] = 2;
      const measuredSmooth = await renderer.measureToneAdjustedPeak(
        { texture, width: 3, height: 1 },
        params,
        "maximum",
        `saturated-bt2020-test-${performance.now()}`,
      );
      const toBt2020 = ([r, g, b]) => [
        1.0260187082 * r - 0.0221655448 * g - 0.0038531634 * b,
        -0.0017230808 * r + 1.0023190716 * g - 0.0005959908 * b,
        -0.0051099278 * r - 0.0216355504 * g + 1.0267454781 * b,
      ];
      const expectedSmooth = Math.max(
        ...toBt2020(toneRgb([10, 0.1, 0.1])),
        ...toBt2020(toneRgb([0.1, 10, 0.1])),
        ...toBt2020(toneRgb([0.1, 0.1, 10])),
      );
      // N1: SDR Peak Fit measures finished display-linear pixels, after Film
      // Look/finishing. Source-prefix reduction no longer defines its anchor.
      const sdrParams = new Float32Array(window.HDRGpuParamLayout.count);
      sdrParams[159] = 1;
      sdrParams[110] = 2;
      const finishedPipeline = await renderer.ensurePeakReductionPipeline("finishedPeakReductionMain");
      const measuredSdrGenerated = await renderer.runPeakReduction(finishedPipeline,
        texture, 3, 1, sdrParams, "maximum", `sdr-finished-${performance.now()}`);
      const expectedSdrGenerated = 10;
      sdrParams[1] = 1;
      const measuredSdrAuthored = await renderer.runPeakReduction(finishedPipeline,
        texture, 3, 1, sdrParams, "maximum", `sdr-authored-finished-${performance.now()}`);
      const expectedSdrAuthored = 10;
      texture.destroy();

      Object.assign(state.adjustments.hdr, {
        highlight_section_enabled: true,
        highlight_compression_mode: "peak_fit",
        highlight_compression_peak_measurement: "maximum",
        highlight_compression_color_handling: "smooth_rolloff",
        highlight_compression_start_nits: 400,
        highlight_compression_target_nits: 1000,
        exposure: 0.7,
        contrast: 0.5,
      });
      const activeHdrGpuEligible = gpuPreviewEligible("hdr");
      invalidatePreview("hdr");
      await syncGlobalEditState();
      await drain();
      renderer.peakReductionCache.clear();
      renderer.requestedCanonicalHighlightKeys.clear();
      const longEdge = requiredProcessingLongEdge();
      const originalMeasure = renderer.measureToneAdjustedPeak.bind(renderer);
      let reductions = 0;
      let completedReductions = 0;
      renderer.measureToneAdjustedPeak = async (...args) => {
        reductions += 1;
        try {
          return await originalMeasure(...args);
        } finally {
          completedReductions += 1;
        }
      };
      const originalEditingMeasure = renderer.measureEditingPeak;
      const anchors = [];
      renderer.measureEditingPeak = function (...args) {
        const pending = originalEditingMeasure.apply(this, args);
        if (args.at(-1)?.highlightAnchorOnly) {
          const entry = { interacting: Boolean(state.previewScheduler?.interacting), completed: false };
          anchors.push(entry);
          pending.then((value) => {
            entry.completed = true;
            entry.anchor = value?.highlightAnchor || null;
            entry.metrics = value?.metrics || null;
          }, () => {});
        }
        return pending;
      };
      // Current rendering defers one canonical bounded anchor until interaction
      // ends. Neither foreground frame runs the old whole-image reduction.
      state.previewScheduler.beginInteraction();
      const interactiveRendered = await renderGpuDraft("hdr", { longEdge, tier: "interactive" });
      await new Promise((resolve) => setTimeout(resolve, 250));
      const interactiveReductions = completedReductions;
      const interactiveAnchors = anchors.length;
      const pendingDuringInteraction = pendingHighlightAnchors.size;
      state.previewScheduler.endInteraction();
      const settledRendered = await renderGpuDraft("hdr", { longEdge, tier: "settled" });
      await drain();
      const settledReductions = reductions;
      const settledAnchors = anchors.map((entry) => structuredClone(entry));
      renderer.measureEditingPeak = originalEditingMeasure;
      renderer.measureToneAdjustedPeak = originalMeasure;

      const low = await renderer.analyzeScope(els.previewCanvas, { width: 64, height: 32, tier: "settled" });
      const high = await renderer.analyzeScope(els.previewCanvas, { width: 256, height: 128, tier: "settled" });
      const lowPeak = Math.max(...low.cellPeaks);
      const highPeak = Math.max(...high.cellPeaks);
      const acceptedSourceSerial = state.acceptedPresentation?.sourceSerial;
      const acceptedGeneration = state.acceptedPresentation?.generation;
      state.adjustments.hdr.exposure = 0.71;
      invalidatePreview("hdr");
      await syncGlobalEditState();
      const staleScopeApplied = await refreshScopes(scopeLongEdge("interactive"), { tier: "interactive", lane: "hdr" });
      const staleScopeRetainedUpdating = els.scopeFreshness.classList.contains("updating");
      const refreshedRendered = await renderGpuDraft("hdr", { longEdge, tier: "settled" });
      const currentScopeApplied = await refreshScopes(scopeLongEdge("settled"), { tier: "settled", lane: "hdr" });
      // Exercise the actual final shader in isolation, with float32 readback.
      // This catches matrix/unit rounding without involving a lossy encoder.
      const P = window.HDRGpuParamLayout.indices;
      const exactModule = device.createShaderModule({code: window.HDRWebGPUShaders.SHADER_SOURCE + `
        @compute @workgroup_size(64) fn exactCeilingMain(@builtin(global_invocation_id) id: vec3u) {
          if (id.x >= arrayLength(&gamutParityInputs)) { return; }
          gamutParityOutputs[id.x] = vec4f(applyOutputHighlights(gamutParityInputs[id.x].rgb), 1.0);
        }`});
      const exactPipeline = await device.createComputePipelineAsync({layout:"auto", compute:{module:exactModule,entryPoint:"exactCeilingMain"}});
      const count = 128;
      const inputBuffer = device.createBuffer({size:count*16,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
      const outputBuffer = device.createBuffer({size:count*16,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
      const readBuffer = device.createBuffer({size:count*16,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
      const paramBuffer = device.createBuffer({size:window.HDRGpuParamLayout.count*4,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
      const group = device.createBindGroup({layout:exactPipeline.getBindGroupLayout(0),entries:[
        {binding:1,resource:{buffer:paramBuffer}},{binding:10,resource:{buffer:inputBuffer}},{binding:11,resource:{buffer:outputBuffer}}]});
      async function applyExactHighlights(values, params) {
        device.queue.writeBuffer(inputBuffer,0,values);device.queue.writeBuffer(paramBuffer,0,params);
        const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();
        pass.setPipeline(exactPipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(count/64);pass.end();
        encoder.copyBufferToBuffer(outputBuffer,0,readBuffer,0,count*16);device.queue.submit([encoder.finish()]);
        await readBuffer.mapAsync(GPUMapMode.READ);
        const output = new Float32Array(readBuffer.getMappedRange().slice(0));
        readBuffer.unmap();
        return output;
      }
      let ceilingCases = 0, largestOvershoot = 0;
      for (const hdr of [false,true]) for (const reference of [100,203]) for (const target of [203,600,1000,4000]) for (const mode of [1,2,3,4]) for (const colour of [0,1,2,3]) {
        const limit = hdr ? target*.18/reference : 1;
        const values = new Float32Array(count*4);
        for(let i=0;i<count;i++) { const v = i<4 ? limit : limit*(i/count)*4;
          values.set([v,v*(i%3===0?1:.13),v*(i%3===1?1:.37),1],i*4); }
        const params = new Float32Array(window.HDRGpuParamLayout.count);
        params[P.HDR_LANE]=hdr?1:0;params[P.HIGHLIGHT_MODE]=mode;
        params[P.HIGHLIGHT_TARGET]=limit;params[P.HIGHLIGHT_TARGET_NITS]=target;
        params[P.PROJECT_REFERENCE_WHITE_NITS]=reference;params[P.HIGHLIGHT_START]=limit*.4;
        params[P.HIGHLIGHT_ANCHOR]=limit*4;params[P.HIGHLIGHT_SOFTNESS]=60;
        params[P.HIGHLIGHT_PEAK_DETAIL]=.35;params[P.HIGHLIGHT_COLOR_HANDLING]=colour;
        const output = await applyExactHighlights(values, params);
        for(let i=0;i<count;i++) {
          const rgb=Array.from(output.slice(i*4,i*4+3));
          // Float32 conversion at the same delivery boundary as the CPU checker.
          const nits=hdr ? toBt2020(rgb).map(v=>Math.fround(Math.fround(Math.fround(v)/Math.fround(.18))*reference)) : rgb;
          const peak=Math.max(...nits), cap=hdr?target:1;
          if(!Number.isFinite(peak)||peak>cap) throw Error(`Exact ceiling failed: ${JSON.stringify({hdr,reference,target,mode,i,rgb,peak})}`);
          largestOvershoot=Math.max(largestOvershoot,peak-cap);
        }
        ceilingCases++;
      }
      const signedCases = [];
      const signed = [[.12,-.10,.03],[-.10,.1,.012],[.05,.06,-.12],
        [-.04,-.06,.08],[.10,-.06,.12],[.16,.004,-.04]];
      for (const overTarget of [false, true]) {
        const target = 600;
        const over = target * .18 / 203 * 1.00001;
        const inputs = overTarget ? [...signed, [over, over, over]] : signed;
        const values = new Float32Array(count * 4);
        inputs.forEach((rgb, i) => values.set([...rgb, 1], i * 4));
        const params = new Float32Array(window.HDRGpuParamLayout.count);
        params[P.HDR_LANE] = 1;
        params[P.HIGHLIGHT_MODE] = 3;
        params[P.HIGHLIGHT_TARGET] = target * .18 / 203;
        params[P.HIGHLIGHT_TARGET_NITS] = target;
        params[P.PROJECT_REFERENCE_WHITE_NITS] = 203;
        const output = await applyExactHighlights(values, params);
        signedCases.push({ inputs, pixels: inputs.map((_, i) => Array.from(output.slice(i * 4, i * 4 + 3))), target });
      }
      for(const buffer of [inputBuffer,outputBuffer,readBuffer,paramBuffer])buffer.destroy();
      return {
        ceilingCases,
        largestOvershoot,
        signedCases,
        measured,
        expected,
        measuredSmooth,
        expectedSmooth,
        measuredSdrGenerated,
        expectedSdrGenerated,
        measuredSdrAuthored,
        expectedSdrAuthored,
        activeHdrGpuEligible,
        interactiveRendered,
        settledRendered,
        interactiveReductions,
        settledReductions,
        interactiveAnchors,
        pendingDuringInteraction,
        settledAnchors,
        lowPeak,
        highPeak,
        sourceSerial: high.sourceSerial,
        acceptedSourceSerial,
        applicationGeneration: high.applicationGeneration,
        acceptedGeneration,
        staleScopeApplied,
        staleScopeRetainedUpdating,
        refreshedRendered,
        currentScopeApplied,
        replacementCurrent: state.acceptedPresentation?.generation === state.previewGeneration.hdr,
        // Kept: a falsy render is otherwise undiagnosable from a failure message.
        lastRefusal: state.lastGpuDraftRefusal || null,
        lastRenderRefusal: state.gpuPreview?.lastRenderRefusal || null,
      };
    });

    result.signedParity = JSON.parse(execFileSync(pythonExecutable(), ["-c", `
import json,sys
from dataclasses import asdict
import numpy as np
from hdr_finisher.adjustments import clip_hdr_output_target
from hdr_finisher.delivery_colour import compare_finished_pixels
from hdr_finisher.hdr_ceiling import channel_nits
from hdr_finisher.models import AdjustmentState

results=[]
for fixture in json.load(sys.stdin):
    state = AdjustmentState()
    target = state.hdr.highlight_compression_target_nits = fixture["target"]
    src = np.array([fixture["inputs"]], np.float32)
    gpu = np.array([fixture["pixels"]], np.float32)
    cpu = clip_hdr_output_target(src, state)
    delta = compare_finished_pixels(cpu, gpu, "hdr")
    peaks = [float(channel_nits(img).max()) for img in (src, cpu, gpu)]
    assert max(peaks[1:]) <= target, peaks
    assert delta.passed, delta
    results.append(dict(peaks=peaks, **asdict(delta)))
print(json.dumps(results))
`], { input: JSON.stringify(result.signedCases), encoding: "utf8",
      env: { ...process.env, PYTHONPATH: path.resolve(__dirname, "../backend") } }));
    delete result.signedCases;
    assert(Math.abs(result.measured - result.expected) / result.expected < 0.00002,
      `Image-based saturated peak reduction diverged: ${JSON.stringify(result)}`);
    assert(Math.abs(result.measuredSmooth - result.expectedSmooth) / result.expectedSmooth < 0.00002,
      `Image-based BT.2020 peak reduction diverged: ${JSON.stringify(result)}`);
    assert(Math.abs(result.measuredSdrGenerated - result.expectedSdrGenerated) / result.expectedSdrGenerated < 0.00002,
      `Generated-SDR linear-sRGB peak reduction diverged: ${JSON.stringify(result)}`);
    assert(Math.abs(result.measuredSdrAuthored - result.expectedSdrAuthored) / result.expectedSdrAuthored < 0.00002,
      `Authored-SDR linear-sRGB peak reduction diverged: ${JSON.stringify(result)}`);
    assert(result.activeHdrGpuEligible === true,
      `Final-output HDR compression did not remain on WebGPU: ${JSON.stringify(result)}`);
    assert(result.interactiveRendered && result.settledRendered
      && result.interactiveReductions === 0 && result.settledReductions === 0
      && result.interactiveAnchors === 0 && result.pendingDuringInteraction > 0,
    `Foreground rendering did not defer bounded anchor work: ${JSON.stringify(result)}`);
    assert(result.settledAnchors.length === 1 && result.settledAnchors[0].completed
      && !result.settledAnchors[0].interacting
      && Number.isFinite(result.settledAnchors[0].anchor?.value)
      && result.settledAnchors[0].metrics?.bounded === true
      && result.settledAnchors[0].metrics.processedBound > 0
      && result.settledAnchors[0].metrics.processedBound <= 4194304,
    `One canonical anchor did not complete within the unchanged pixel budget: ${JSON.stringify(result)}`);
    assert(Math.abs(result.lowPeak - result.highPeak) / Math.max(result.highPeak, 1e-8) < 0.0001,
      `Settled scope peak changed with analysis resolution: ${JSON.stringify(result)}`);
    assert(result.sourceSerial === result.acceptedSourceSerial
      && result.applicationGeneration === result.acceptedGeneration,
    `Scope source identity does not match the accepted presentation: ${JSON.stringify(result)}`);
    assert(result.staleScopeApplied === false && result.staleScopeRetainedUpdating,
      `A stale WebGPU source was presented for a newer edit: ${JSON.stringify(result)}`);
    assert(result.replacementCurrent && result.refreshedRendered && result.currentScopeApplied,
      `The matching replacement preview did not recover: ${JSON.stringify(result)}`);
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
