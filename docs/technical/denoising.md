# Denoising v2: Wavelet Cache Implementation Contract

Start with the [Denoise module PRD](../product/modules/denoise.md) for current behaviour, decisions, trial history and open work.

**December 1 update.** Clean Grain is the default. Saved Simple
(`method="standard"`) and method-less grades open as Clean Grain. The shared
adaptive wavelet filter in `denoise_adaptive.py` remains in use. Clean Grain
adds native brightness and colour processing in `denoise_grain.py`.
Experimental Fine Grain (`micro_grain`) uses signed Bayer preparation in
`denoise_micro_grain.py`. Both share noise measurement and its cache
boundary in `denoise_measurement.py`. Neither is the generated Ultra HDR
gain-map filter.

The dated updates below describe their development. Numbered sections 1-13
retain the August/September wavelet-cache design and acceptance history;
references there to `compact-haar-residual-v1`, preset recalculation and the
removed `denoise_reference` module are historical, not the current algorithm.
Do not recreate those superseded paths from this document.

**Status:** Approved implementation direction. Phases 0 and 1 are accepted on `feature/denoising`. Phase 2 WebGPU analysis/resolve and Phase 3 UI/document integration are implemented and pass the measured correctness, isolation, viewport, and packaged-Electron timing gates described below.

**The Phase 2 memory stop gate is closed, September 20, 2026.** It was open because sections 7 and 10 required an explicit per-device GPU byte budget that this contract did not define and that the browser WebGPU API does not expose. The [Stable Exact Preview sprint](../product/archive/Stable_Exact_Full_Preview_Sprint_PRD_2026-09-19.md) supplied the missing piece in its Phase 2: a user-controllable `maximumGpuMemoryGiB` budget with an `auto` default, an admission planner that enumerates every resource a render would hold and refuses Direct execution that does not fit, and categorized resident/transient/cached/peak diagnostics. The budget is a *configured* one rather than a driver heap reading, which is the honest form of the requirement — the API still does not expose heap usage, and nothing here pretends otherwise.

**Sections 6 and 9 are corrected below.** They told implementers not to build source-resolution tiling for v2. That instruction was right when it was written and is now superseded: sprint Phase 6 built it, and the reasons the instruction gave — invalidation, seam, handoff and viewport risk — are addressed by measurement rather than by avoidance.
**Decision date:** August 25, 2026.
**Pipeline baseline:** `95060fa`; see [Image Processing Pipeline](image-processing-pipeline.md).
**Research archive:** [Denoising Technology Watch — August 2026](denoising-technology-watch-2026.md) is background only and is not an implementation plan.

## November 19, 2026: bounded native zoom and JPEG Ultra HDR delivery

At 100% and higher, tiled Grade Denoise composites the padded visible region
into a viewport-sized surface. Tile positions and the photo's display size
still use native coordinates. The renderer releases the old processing-size
target, source and resolved tiles before allocating the replacement. The
viewer's swap chain keeps the last submitted picture until the new one copies
to it. Returning to Fit keeps the native picture in place until the Fit draw.

JPEG Ultra HDR selects the existing strip renderer when the finishing graph
supports it and a native GPU job will exceed the current whole-app budget.
The CPU uses the same Denoise stage and can share that preparation between
HDR and SDR with identical source and settings. The two finished renditions
use file-backed arrays under the existing full-size scratch allowance on
this route. The JPEG writer prepares its codec input in rows. The decoded
ceiling check reads the native HDR samples in bands and applies the same
colour conversion and peak test.

## December 4, 2026: separate Clean Grain brightness trial

Measure colour on the unadjusted split wavelet and bound each colour
correction against that same input. Add the signed Grain Evenness Y shift
after colour cleanup. The full-frame fit is reused across slider values,
including zero, for interactive preparation. CPU delivery can omit the fit
at zero when it does not need a reusable endpoint.

The 16-byte Clean Grain preparation stores three half-float RGB channels
with fringe cleanup, a half-float Evenness Y shift, and two half-float
splotch components. Fit reduces these fields independently before applying
the two strengths. Compact native GPU cores still use eight bytes per
pixel: splotches already mixed at their current strength, plus the separate
Y shift. Packed native cores can vary both strengths. The pointwise
composite uses the current saved settings, with no draft reconstruction.
CPU and WebGPU use the same processing order; the established perceptual
renderer tolerance still applies. The colour guard does not clamp a signed
channel change caused by the intentional brightness shift.

## December 2, 2026: split-resolution Clean Grain

The CPU and WebGPU Clean Grain recipe follows Variant A in the Phase 1b
research. It keeps the first two wavelet bands native, builds the third on
the half grid and the last two on the quarter grid. Small and Large splotch
repairs run at half and quarter resolution respectively. The bounded colour
lift preserves scene Y to float32 roundoff without introducing a negative
channel. The wavelet result itself remains signed.

Tiles start on the same four-pixel lattice, with replicated partial cells
only at physical edges. Native wavelet support is 76 px. Colour work adds
48 px for fringes alone, 52 or 68 px for Small, and 100 or 152 px for Large
(with the larger figures for protected edges). The reconstruction keeps a
512 px core. The two evenness coefficients still use the full-frame native
energy model. Sampling a fixed grid did not preserve the flat-grain target
on real RAWs. Fit and reduced zooms reconstruct before reducing. The older
Clean Grain description below records the previous recipe.

## November 19, 2026: experimental grain methods

When Even out harsh specks is enabled, Bayer development now protects small
lights before signed AHD. Positive residuals above 3.5 local sigma and
0.005 sensor units in red, green and blue must agree within the same 3×3
sensor neighborhood. The two-pixel margin around that support restores only
readings lowered by the clamp. The existing same-phase speck rules and dark
correction still apply. All three Denoise methods receive the protected source.

`DenoiseLiveControls.method` selects the reconstruction. Standard retains its
`adaptive-atrous-v1` model, control mapping, shaders and tile margin. The
experimental methods share its noise measurement. The backend fits scale and
offset for the radius-18 brightness gain averages on bands 1 and 2 by reducing
the retained energy over the frame. The WebGPU resolve reuses its existing
scratch textures for the two separable box filters. Zero evenness uses the
Standard accumulation pass.

Clean Grain compares colour against the local light and preserves scene Y.
The 12-pixel Small reach is the default. Large adds a 28-pixel pass. A large
colour difference that persists in a surrounding direction gets less cleanup.
The wide pass pulls less colour around bright features and in structured
areas. A separate five-pixel median residual keeps a narrow bright-fringe
correction. Dark Specks and its patch search have been removed.

Clean Grain prepares native geometry-fixed pixels once per
decoded source, rendition and preparation recipe. The first request uses
the native noise model. Zoom and pan request regions of the same result.
Fit regions use the usual Lanczos filter and local range limit. The screen
draw applies the stored correction strength on the GPU. During an Amount
or other base-setting drag, wavelet feedback remains available until the
new preparation commits on release. Color Splotches updates the prepared
colour blend live when **Clean color splotches** is on. **Clean edge fringes**
has its own saved switch and applies its correction independently of splotch
strength. With both switches off and zero evenness, Clean Grain uses the
Simple reconstruction.

The temporary result holds float32 RGB with the fringe correction applied
and two float16 opponent corrections for the splotch blend, packed into
16 bytes per pixel. It is reserved under the existing full-size
disk allowance before preparation starts. Grade checks physical free space
and, if the allowance is short, evicts only as many oldest disposable
full-size previews as it needs. Eviction and reservation share the ledger's
publication transaction. Protected previews, the open photo's detail scene
and active scratch are excluded. The backend records the reservation decision
and Grade shows which storage limit refused it. Reads and writes use bounded
regions. Grade retains the original for bypass and Show noise. Closing,
source replacement and preparation replacement release the reservation.
Startup reclaims abandoned scratch. Cached GPU regions still use the
existing Denoise tile allowance.

Toggling colour cleaning replaces the preparation and reuses the brightness
fit when its inputs match. Source, geometry, noise model, Recalculate and
the settings that affect brightness are part of the fit identity.
Small applies its 12-pixel splotch correction to the original normalised
chroma. Large applies its 28-pixel pass after Small and any fringe correction.
Both suppress corrections near a coherent colour boundary. The edge check
compares opposing samples across the edge and repeats the comparison
five pixels in either direction along it. It checks that the nearer pair
captures enough of the colour transition to distinguish an edge from a
gradual colour change. Small and Large keep their native margins. Fringe-only
uses a smaller margin. Micro Grain still uses its original combined colour
recipe.

In Grade at display-selected magnified zoom, Clean Grain reconstructs at
native resolution inside the visible region and its padding. The compositor
applies zoom and pan immediately. The previous sharp region and a
budgeted recent region fill what they cover, with the prepared full-picture
layer behind them. The requested viewport governs the coverage check before
submission. Fit's reduced result survives moderate idle reclaim for the
current preparation. Critical pressure and reservations can reclaim cached
regions and the reduced result under the existing GPU allowance.

The GPU brightness fit overlaps one strip upload with the previous strip's
GPU work and maps the accumulated partials once, then sums in the original
strip, band and block order. At zero evenness it skips the fit and probes the
native frame dimensions. Raising evenness prepares the fit before presenting
that setting. The action log includes fit and reduced cache decisions,
source fetch and upload, fit waits, GPU render, presentation and refusal
details.

Grade and Show noise use WebGPU. Proof and export use the same GPU reconstruction
when admitted and retain the CPU fallback. The experimental CPU delivery filters
geometry-fixed pixels before grading. HDR limiting is still downstream. Scene
reference tests use absolute 0.000002 and relative 0.00001 tolerances. Finished
SDR uses ΔE 2000 and HDR uses ΔE ITP, mean < 1 and p99 < 3. See [round 5](research/denoise-v1-2026-11-16/round5-relative-colour-and-patch.md).

The speed reference is generated by
[`speed_baseline.py`](../../codebase/tools/denoise_eval/speed_baseline.py).
The crop arrays use the fixed sensor rectangles and full-frame finishing,
with a 1000-nit HDR target. Spot scores use the original Fine Grain reference
to fix the grain threshold at each mark. The real-app
[`denoise-grain-latency.js`](../../codebase/tests/performance/denoise-grain-latency.js)
driver records preparation and the last accepted picture at Fit, 100% and
110%. The backend separates grain fit from the concurrent wavelet, colour,
packing and scratch writes. Those worker totals overlap. The renderer
records correction-region reads, texture upload submission and presentation.

## November 17, 2026: informative noise calibration

Steve approved the joint brightness-bin and calibration-block repair from
[the dark-noise investigation](research/denoise-v1-2026-11-16/dark-noise-strength.md).
Clipped, featureless highlights must not stand in for quiet shadow noise.
The shipping algorithm remains `adaptive-atrous-v1`; controls, D1 defaults,
compact model layout, reconstruction shaders and tail correction are unchanged.
This is not the separate hot-pixel/remaining-speck cleanup.

CPU and GPU measurement reject a 16×16 calibration block when at least 25%
of its Immerkaer responses have magnitude at most
`32 * float32 epsilon * max(abs(scene luminance), 1e-20)`.
Among eligible blocks they retain the quietest 25% by fine Y-band spread
(including ties), then take the calibrated 10th percentile per component/band.
Brightness observations still use positive smoothed luminance, 12 bins between
the 2nd and 98th percentiles, at least 1,000 positive pixels and 500 pixels per
bin, the lowest-gradient 30%, and 25th-percentile absolute high-pass response.
A bin with zero variance or at least 25% exactly zero responses is excluded.
GPU histogram statistics retain their existing quantile approximation; its
new zero counters are exact, and its small-filter window boundaries reflect
like CPU measurement. No full-statistics readback or persistent pixel cache
is added; existing measurement admission/budgets remain unchanged.

Both hosts fit the same nonnegative subsets of relative/shot/read variance
after scaling brightness by its maximum and variance by its median. Relative
residual weights use sqrt(pixel count) / max(scaled variance, 0.02); the read
term retains the 2%-of-minimum-informative-variance floor. New thresholds are
owned by CPU `CALIBRATION_RULES` and sent in the measurement description.
Subsets are tried as c, a, b, ca, cb, ab, cab; residual improvements at most
1e-12 in scaled weighted units retain the first subset. This resolves
underidentified/repeated-brightness fits consistently without accepting a
looser CPU/host agreement test.
If no informative brightness bin or fewer than eight informative blocks
remain, **both** shape and band selection fall back to the previous estimator;
there is no recursive retry or mix of repaired shape and censored calibration.
`adaptive-measure-informative-v4` invalidates CPU model and managed GPU/source
measurement caches without changing saved sliders or the returned model layout.

Result-based fast regressions cover signed and positive flame reproductions,
ordinary-photo model stability (0.1% relative), exact legacy fallback on clean
flats/fewer than eight blocks, cache invalidation, and CPU/GPU-host fit and
selection (1e-6 relative, 1e-12 absolute for zero coefficients). Synthetic
shadow-only versus flame-context predicted finest-band sigma allows 10% for
different finite sample counts; this is not a relaxed finished-image limit.
Existing research tests now expect shipping output to match the approved
adapter rather than to denoise less than it. No existing tolerance is loosened.

**Combined validation repair, November 17:** the GPU histogram now preserves
exact brightness quantiles when all values in the selected bucket are equal.
Its former within-bucket interpolation moved a clipped plateau boundary upward,
mixed plateau and shadow observations, then rejected the whole bin. The existing
13 boundaries are refined through compact min/max reductions in the same
histogram; bin count, measurement allowance, CPU estimator, filter and tolerances
are unchanged. Revision v4 invalidates models made with the faulty boundary.
The existing driver's `--synthetic-only` mode exercises its same three generated
cases without the unrelated missing EXR dependency; it skips the real corpus
and 42 MP timing and is explicitly partial coverage. All 12 finished comparisons
and exact finished HDR caps pass; the formerly failing bright-flame HDR tail at
Amount 0.85 falls from 5.319 to 0.226 (limit <3). The full corpus remains blocked
by the missing noise-free EXR.

**GPU validation pending:** do not infer parity from the unchanged resolve
shaders. Include `gpu-denoise-measurement.js` (now also generates clipped flame,
signed flame and noiseless-plateau cases), `denoise-adaptive-parity.js`, and
`gpu-delivery-smoke.js` (GPU/CPU Denoise export and shared full-size Proof)
in Steve's combined approved slow run
with signed RAW development and the hot-pixel checkbox. Finished SDR ΔE2000
and HDR ΔE ITP remain mean <1, p99 <3, with the exact unencoded HDR ceiling.
The delivery smoke's opt-in fixture includes noise and a clipped plateau at 192×128,
so informative calibration is exercised rather than the small-image fallback;
the 72×48 delivery/Proof size and every comparison limit remain unchanged.
Other callers retain the original 96×64 fixture.

## November 17, 2026: approved shipping defaults (D1)

For `adaptive-atrous-v1`, Amount and Color Noise start at 0.75; Detail
Recovery, Luminance and the four noise-size controls start at 0.5. Denoise
still starts disabled in both lanes. New documents/photos, the Default preset,
group reset, slider double-click reset and CPU/GPU fallback controls agree.
Saved grades and user presets retain their explicit values, with no migration.
This changes starting controls only; the algorithm and all tolerances stay fixed.
See [decision D1](briefs/denoise-v1-quality-trial-2026-11-16.md#7-open-questions-for-steve-collected-asked-together).

## October 26, 2026: GPU noise measurement

The shared renderer now measures the adaptive model on WebGPU. Actual source
windows (at most 1 MP) pass through the existing opponent/B3 filters; GPU
histograms provide variance quantiles and GPU reductions provide block/band
statistics. The host fits compact statistics only. GPU work is serialized per
device and admitted within the configured GPU budget; CPU measurement remains
fallback. Reconstruction shaders and the exact HDR ceiling are unchanged.

`denoise_measurement.py` transports bounded source windows and keeps models in
the managed Library preview cache. Source identity, measured size, resampling
geometry, authored SDR source and algorithm version determine reuse. Finishing
controls and rendition names do not. Native source measurements are independent
of geometry, matching the established native reconstruction contract. Reduced
previews retain geometry in the identity. Stale edit/source work cannot publish.
Grade, Library, export and Proof use the same frontend acquisition method; GPU
export does no CPU measurement before queueing. Full-size Proof inherits the
photo identity; reduced Proof pixels remain distinct.

Finished-pixel acceptance is recorded in the Library and Export/Proof PRDs:
SDR Delta E 2000 and HDR Delta E ITP mean <1, p99 <3; no colour maximum. The
Highlight compression ceiling remains exact. GPU and CPU measurements may differ.
Every backend measurement/reuse logs route, size, elapsed time and usage.
Native Library measurement reads the same stored scene samples directly,
avoiding unrelated Grade peak-candidate setup. CPU fallback delivery retains
its native model in the same source-pixel cache.

## 1. Purpose

This document is the canonical plan for the next authored-image denoising attempt. It replaces the previous broad research and prototype proposals.

The goal is not merely to make a good still denoiser. It is to make denoising behave like a native finishing control:

- the main controls remain smooth while dragged;
- Enable/Disable is an immediate A/B comparison;
- Exposure, Color, Film, scopes, zoom, and scrolling do not trigger denoise analysis;
- expensive choices are explicit recalculation events, not unruly sliders;
- the disabled path remains the established pre-denoise pipeline;
- HDR range, lane semantics, and export ordering remain correct.

The central design is to analyze a stable proxy once into a compact multiscale wavelet cache, then resolve different denoise strengths cheaply from that cache.

## 2. Non-negotiable product contract

### 2.1 A slider means interactive

Every denoise slider must produce a meaningful result during the drag, ideally in the next presented frame. A control that requires wavelet re-analysis is not a slider.

The initial live controls are:

- **Amount**
- **Luminance**
- **Color Noise**
- **Detail Recovery**

These controls may only reweight or recombine cached data. They must not decode the source, rebuild geometry, repeat wavelet analysis, change preview tier, recreate WebGPU, or request an encoded preview.

A fine/coarse balance control may become live later only if profiling proves it is also a reconstruction-only operation.

### 2.2 Expensive settings are locked analysis settings

Settings that change the decomposition or noise model use presets or an explicit value plus a **Recalculate Denoise** action. Examples include:

- noise character or apparent noise-size preset;
- analysis level count or quality;
- photo/render source model;
- a future custom analysis parameter.

Changing one of these settings marks the denoise analysis as pending. Recalculation is asynchronous, cancellable, single-flight, and latest-wins. The previous valid image remains visible until the replacement is complete, then the new cache and resolved proxy swap atomically.

Initial preset names should stay modest until tuned against a real corpus. A reasonable starting set is **Photo / Fine**, **Photo / Mixed**, **Render / Fine**, **Render / Coarse**, and **Custom**, with **Photo / Fine** as the default candidate.

Noise size is preset-driven because it is usually stable enough to choose once, but it is not universally constant. Sensor noise is fine-grained; demosaic can create larger chroma structures; resampling and compression change apparent scale; Monte Carlo render noise has different structure. If profiling later proves that size only changes cached-band weights, it may graduate to a live control.

### 2.3 A/B must be immediate

The geometry-corrected original proxy is always retained. Once analysis exists, the resolved denoised proxy is retained too.

- **Off** selects the original proxy.
- **On** selects the current resolved denoised proxy.
- Toggling does not run analysis or reconstruction.
- The Off route uses the untouched established shader/pipeline, not a per-pixel `if (denoiseEnabled)` added to its hot path.

The canvas rectangle, source identity, zoom, scroll position, and 200% inspection point never change during a toggle, recalculation, or cache handoff.

## 3. Processing order

The user may adjust denoise late in the finishing workflow, but its processing position should be early:

```text
decode and normalize to scene-linear ACEScg
    -> stable preview proxy
    -> geometry
    -> wavelet analysis / denoise source selection
    -> Exposure and global tone
    -> Color
    -> Local adjustments
    -> Film effects and vignette
    -> output resize / sharpen where applicable
    -> authored grain
```

This placement is intentional:

- **After geometry:** the cache represents the image the user actually sees, and the existing CPU/GPU boundary already provides a geometry-corrected source. Geometry changes are infrequent and may explicitly invalidate analysis.
- **Before Exposure and Color:** ordinary grading remains independent of denoise. Putting analysis after grading would make those controls invalidate it or would analyze creatively amplified noise.
- **Before structure, sharpening, film, and grain:** later operations must not sharpen noise before removal, and authored grain must never be mistaken for source noise.

HDR Finisher currently receives an already developed and normalized RGB source. Therefore v2 is a universal scene-linear RGB wavelet denoiser, not a darktable-style camera-profiled RAW redevelopment stage.

Processing order and UI order are separate concerns. It is fine for Denoise to appear as a finishing tool while executing before the grade.

## 4. Wavelet model

### 4.1 What is cached

A wavelet decomposition separates an image into a smooth low-frequency base and signed detail coefficients at several spatial scales. These are not binary masks. They describe how image values differ from coarser representations.

The implementation should derive a compact set of removable-noise residuals, such as:

- fine and medium luminance residuals;
- fine and medium chroma residuals;
- an ambiguous detail/noise residual used by Detail Recovery.

The exact coefficient shrinkage and edge/detail confidence math must first be defined in a deterministic CPU reference. The GPU implementation must preserve those semantics.

A conceptual live resolve is:

```text
removed = amount * (
    luminance * cachedLumaResiduals
  + colorNoise * cachedChromaResiduals
  - detailRecovery * cachedCoherentDetail
)

denoised = original - removed
```

The production formula will need bounded weights and safeguards, but the architectural rule is fixed: live controls combine cached evidence; they do not repeat analysis.

### 4.2 HDR and color requirements

Analysis and reconstruction operate in the documented scene-linear ACEScg working space. They must:

- preserve negative finite values where the pipeline permits them;
- preserve values above reference white;
- avoid normalization to `[0, 1]`;
- avoid display-referred gamma-space filtering;
- keep neutral settings equivalent to the original source within the defined precision tolerance;
- keep authored HDR and SDR lane behavior explicit and testable.

Luminance/chroma separation must be numerically defined for the working space rather than borrowed from an 8-bit display-referred algorithm.

## 5. Runtime architecture

```text
geometry-corrected proxy -----------------------------> original proxy
           |
           +-> structural wavelet analysis -> cached residual pyramid
                                                  |
live slider weights ------------------------------> fast GPU resolve
                                                  |
                                                  v
                                           denoised proxy

original/denoised source selector -> established grade -> scopes -> presentation
```

There are two execution classes:

1. **Analysis:** expensive, asynchronous, and run only when the source, geometry, proxy identity, algorithm, or locked analysis settings change.
2. **Resolve:** a small GPU pass that recombines cached residuals when a live denoise slider changes.

The resolved denoised proxy is itself cached. Moving Exposure, Color, Curves, Film controls, locals, or scopes must reuse it; those changes run neither analysis nor denoise resolve.

### 5.1 Cache identity

The analysis key contains only inputs that truly affect analysis:

```text
session/source identity
authored lane identity
proxy long-edge tier
geometry signature
analysis preset or custom structural values
denoise algorithm/version
```

Live weights are not part of the analysis key. They belong to the resolved-proxy key/state.

Since September 20, 2026 this key is a single function, written twice and pinned once: `denoise_cache_identity()` in `backend/hdr_finisher/denoise_tiles.py` and `denoiseCacheIdentity()` in `frontend/webgpu-preview.js`. Both are asserted against the shared literals in `tests/fixtures/denoise-cache-identity.json`, by `tests/test_denoise_tiles.py` and `tests/denoise-cache-identity.test.js` respectively, so neither can drift without the other's test failing. That matters because a CPU analysis and a GPU analysis of the same document must agree on what is cached and on when it is stale; two independently written key builders that merely looked similar would not guarantee that.

A tile identity is the same string with the tile rectangle appended, so per-tile evidence is addressable under the same rules.

### 5.2 First use and recalculation

On first Enable, if no valid cache exists, retain the original image while building the default analysis asynchronously. The UI reports that denoise is preparing; it does not resize or replace the canvas. Completion creates the first resolved proxy and swaps it atomically.

For later structural changes:

1. edit a preset or custom value;
2. mark the analysis dirty without disturbing the current image;
3. press **Recalculate Denoise**;
4. build a new cache in the background;
5. discard stale completions and atomically install only the latest result.

Scopes continue to describe the currently presented source. They do not churn during analysis and update normally after the atomic swap.

### 5.3 Isolation from the baseline hot path

The denoise-enabled source route and its resources are created lazily. With denoise unused or Off:

- allocate no coefficient textures or denoise intermediates;
- dispatch no analysis or resolve pass;
- add no denoise work to encoded-preview requests or scope scheduling;
- preserve the established base shader and presentation behavior.

Before implementing wavelets, benchmark a selector-only seam using two known test textures. This proves source selection and atomic handoff without confusing integration overhead with denoise math.

## 6. Proxy scale, zoom, and tiling

The first implementation uses the existing stable 1K/2K/4K proxy tiers. A 4K proxy is the authoritative interactive denoise source at the 4K tier. At 200% zoom the user is inspecting enlarged 4K pixels, not requesting a hidden full-resolution denoise job.

### Superseded, September 20, 2026

> **Previous instruction, kept for the record:** "Do not build an interactive ROI or source-resolution tile scheduler for v2. It adds invalidation, seam, handoff, and viewport risks before evidence says it is necessary. Revisit it only if real-device testing proves a 4K cached result is inadequate."

That instruction was a reasonable default in the absence of evidence, and it is now superseded by sprint Phase 6, which built the tiling and produced the evidence the instruction asked for.

The risk it named was seams, and seams turned out not to be a risk at all here — not because they were measured small, but because the decomposition makes them impossible. `compact-haar-residual-v1` is a Haar transform over non-overlapping 2x2 blocks: level 0 reads source `[2q, 2q+1]`, level 1 reads the level-0 low band at `[2r, 2r+1]`, and no stage reads outside its own block. A tile therefore needs **no halo**. What it needs is to sit on the same block grid the whole image uses, which is one rule:

> a denoise tile origin must be a multiple of `2 ** levels`

with tiles contiguous so the last tile in each row and column runs to the image edge, and a trailing span shorter than two pixels absorbed into its neighbour. Edge padding then matches too, because the reference pads only when a dimension is odd and the only tile with an odd dimension is the one ending at the image edge.

The consequence is stronger than "no visible seam": tiled analysis and tiled reconstruction are **bit-identical** to the whole-image routines. `tests/test_denoise_tiles.py` asserts array equality across one to four levels, several tile sizes, odd and partial-edge dimensions, and includes a test that a deliberately misaligned grid *does* differ, so the equality is not vacuous. `tests/denoise-tiled-parity.js` asserts the same on the GPU against the renderer's own whole-image path, including odd proxies.

Invalidation, handoff and viewport risk are addressed by the cache identity in section 5.1, which excludes the live reconstruction controls, and by the region reconstruction below.

### Zoom and pan from cached evidence

A reconstruction may be restricted to a region, which rebuilds only the tiles that region touches, from evidence that is already resident, with no analysis. The rectangle actually rewritten is the union of those tiles rather than the exact request, because a tile is the smallest unit whose evidence indexing lines up; the renderer reports that rounded rectangle so a caller can tell what is current.

Full-resolution export is different again: it may later use internal tiles or strips with correct halos to bound memory. That implementation detail must never leak into interactive zoom or canvas ownership.

## 7. Memory contract

Memory is a first-class acceptance criterion. A 4096 × 3072 RGBA16F texture is approximately 96 MiB. Original plus resolved proxies are already about 192 MiB before coefficients, scratch storage, the established grading pipeline, or authored lanes.

A naïve undecimated pyramid with five full-resolution RGBA16F bands would add roughly 480 MiB and is not acceptable. Prefer:

- a decimated/mip-like pyramid, whose total samples approach about 4/3 of one full-resolution image;
- packed precision appropriate to the evidence, for example `r16float` luma and `rg16float` chroma only after accuracy tests;
- reusable scratch textures;
- caches for only the active source/lane/tier;
- a measured per-device GPU byte budget and graceful allocation failure;
- explicit eviction of inactive tiers/lanes before the active coefficient cache.

Once built, coefficients for the active document, lane, and preview tier remain resident while interactive denoise controls are in use. Evicting them on every panel close would break the slider contract. Any constrained-device fallback, such as offering a 2K analysis instead of 4K, must be explicit and tested rather than a silent quality change.

Measure the current pipeline's real GPU footprint before choosing the final representation. The estimates above are guardrails, not proof that a particular device has enough headroom.

### Measured, September 20, 2026

The guardrails above have been replaced by measurement. `tests/performance/denoise-memory-trace.js` runs a native-resolution analysis and a live reconstruction at each size and reads the renderer's own categorized diagnostics, on an NVIDIA Lovelace adapter with the shipped `auto` 2 GiB budget:

| Source | Levels | Evidence | Resolved | Analysis scratch | Reconstruction scratch | Peak | Budget |
|---|---:|---:|---:|---:|---:|---:|---:|
| 6000 x 4000 (24.0 MP) | 2 | 180.0 MB | 192.0 MB | 2.6 MB | 2.1 MB | 1341.3 MB | 2147.5 MB |
| 6000 x 4000 (24.0 MP) | 4 | 191.3 MB | 192.0 MB | 2.8 MB | 2.8 MB | 1353.2 MB | 2147.5 MB |
| 5320 x 7968 (42.4 MP) | 2 | 317.9 MB | 339.1 MB | 2.6 MB | 2.1 MB | 1042.5 MB | 2147.5 MB |
| 5320 x 7968 (42.4 MP) | 4 | 337.8 MB | 339.1 MB | 2.8 MB | 2.8 MB | 1063.1 MB | 2147.5 MB |
| 7680 x 4320 (33.2 MP) | 2 | 248.8 MB | 265.4 MB | 2.6 MB | 2.1 MB | 1850.6 MB | 2147.5 MB |
| 7680 x 4320 (33.2 MP) | 4 | 264.4 MB | 265.4 MB | 2.8 MB | 2.8 MB | 1866.0 MB | 2147.5 MB |

Evidence lands close to the predicted "about 4/3 of one full-resolution image" once decimation is accounted for, and confirms the decimated pyramid choice.

**Analysis scratch is 2.6 to 2.8 MB at every size.** That is the measured consequence of tiling the analysis: the transient low-band chain now follows the 1024-pixel denoise tile instead of the source, where a whole-image two-level chain at 42.4 MP would have been about 106 MB held at once. It is the figure to watch if the tile size ever changes.

**What is still whole-frame.** The resolved proxy is one full-size `rgba16float` texture and remains the largest single denoise allocation. Region reconstruction writes into it rather than replacing it, so zoom and pan are cheap in *work* but not yet in *residency*. Making the resolved image per-tile as well requires the grading path to source from resolved tiles, which is a render-path change rather than a denoise one; it is recorded as remaining work rather than claimed.

## 8. Export contract

Deep Clean (saved method `high_iso`) develops native Bayer before grading
either rendition. The delivery renderer uses Grade's source stream format,
native tiles, lens grid, scene terms and blend shader. HDR and SDR borrow
one resolved native source. Resized Proof shrinks after grading, as Export
does. It cannot substitute a developed RGB proxy for the Bayer source.
The CPU fallback ports the qualified offline reference into the backend's
bounded delivery graph. The broker reuses cached exact Grade terms for a
matching reduced guide (RAW identity, Lensfun, shader adapter, recipe and
size). It does not enlarge a reduced Grade view to make a native export. The native renderer uses the exact HDR cap after finishing.


Full-resolution export comes only after interactive isolation passes. It uses the same semantic analysis settings and live weights through a deterministic CPU reference or a proven equivalent implementation.

- Process the full-resolution normalized source, never upscale the preview proxy.
- Bound memory with strips/tiles and sufficient multiscale halo, or another proven bounded decomposition.
- Preserve scene-linear HDR range and authored HDR/SDR relationships.
- Match GPU preview behavior within documented tolerances.
- Keep resize/sharpen ordering deliberate and keep authored grain after denoise.

Export must not be added while preview performance or viewport stability is still unresolved.

## 9. Implementation sequence and stop gates

Each phase stops for measurement and review before the next one begins.

### Phase 0 — Baseline and selector seam

- Record real Electron timings, frame cadence, GPU memory, and viewport state on representative ORF, TIFF, and EXR documents at 1K/2K/4K.
- Add instrumentation that distinguishes analysis, resolve, grading, scopes, proxy requests, allocations, and presentation.
- Implement and benchmark only the lazy source selector and atomic swap.
- Verify that the unused/Off path remains the existing pipeline with no hidden denoise resources or work.

Implementation note, August 25, 2026: the diagnostic seam lazily retains an original geometry-corrected proxy and one known resolved test texture, switches the pre-grade bind source without changing the established WGSL grade shader, and records proxy, allocation, grading, scope, presentation, selector, analysis, and resolve telemetry. Packaged Electron runs passed the ORF, TIFF, and EXR 1K/2K/4K selector gates on an NVIDIA Lovelace adapter. The ORF measurements used `P2160774.ORF` read-only from the user-authorized external photo corpus. Phase 0 is accepted.

### Phase 1 — CPU reference

- Define one deterministic compact decimated wavelet decomposition.
- Define luminance/chroma residual extraction, coherent-detail evidence, shrinkage, and reconstruction.
- Add neutral, finite-value, negative-value, HDR-headroom, residual, and repeatability tests.
- Validate photo and render samples before optimizing.

Implementation note, August 25, 2026: `hdr_finisher.denoise_reference` defines the deterministic `compact-haar-residual-v1` reference. It uses a two-level decimated 2x2 Haar pyramid, ACEScg AP1 luminance coefficients, `R-Y`/`B-Y` chroma components, explicit preset noise sigmas scaled analytically per Haar level, bounded removable-coefficient confidence, one coherent-detail scalar per coefficient, and reconstruction-only live weights. Noise sigma is a locked analysis setting rather than a live control; this avoids a non-portable global median/readback step in the WebGPU port. The reference retains signed float32 values without range normalization or display transfer functions. Neutral, finite-value, negative-value, HDR-headroom, cache-size, repeatability, luma/chroma independence, synthetic photo, synthetic render, real ORF, and linear EXR checks pass. Phase 1 is accepted for the Phase 2 port; preset tuning remains deferred to Phase 4.

### Phase 2 — WebGPU analysis cache and resolve

- Port the approved reference semantics to lazy WebGPU analysis.
- Implement narrow cache keys, reusable scratch storage, memory accounting, cancellation, and atomic latest-wins installation.
- Keep one default preset until the cache and live resolve pass all performance gates.
- Cache both the original and resolved denoised proxies.

Implementation note, August 25, 2026: `compact-haar-residual-v1` is ported to two WebGPU analysis dispatches and one direct two-level reconstruction dispatch. The persistent cache is six decimated `rgba16float` evidence textures plus one full-size resolved `rgba16float` proxy; analysis scratch is destroyed after queue completion, live resolves reuse the resolved allocation, and failed/stale candidates are destroyed without replacing the last valid selector. CPU/GPU comparison over 768 RGB samples has maximum absolute error `0.0009765625` (tolerance `0.002`). Final packaged ORF measurements on an NVIDIA Lovelace adapter were: 1K analysis-to-present `49.1 ms`, resolve p95 `5.5 ms`; 2K `89.8 ms`, `14.8 ms`; 4K `209.9 ms`, `22.8 ms`. All live thresholds, latest-wins checks, unrelated-grade isolation, scope thresholds, and zero encoded-preview-request checks pass. Logical denoise residency is `11.6 / 46.4 / 185.6 MiB` at 1K/2K/4K, while total instrumented pipeline residency is `44.5 / 159.3 / 594.9 MiB`. These are resource-size totals, not driver heap measurements. The missing explicit per-device budget prevented final Phase 2 acceptance at the time.

Correction, September 20, 2026: that budget now exists, and this note's description of the cache is out of date. Analysis is tiled on a `2 ** levels` grid with a reusable per-tile scratch chain, evidence is a set of per-tile decimated `rgba16float` textures rather than six whole-image ones, and reconstruction is per tile with an optional region. The results are bit-identical to the whole-image path described above. See section 6 and the measured table in section 7.

### Phase 3 — UI and document integration

- Add the four live sliders and locked preset/recalculation workflow.
- Add Preparing, Ready, Dirty, Recalculating, and recoverable Error states.
- Persist settings with explicit schema/version semantics without broadening unrelated adjustment signatures.
- Test rapid toggling, dragging, zooming, scrolling, lane switching, scopes, reload, and proxy-tier changes.

Implementation note, August 25, 2026: the current branch adds lane-specific, schema-versioned denoise settings; the four reconstruction-only controls; locked **Photo / Fine**, **Photo / Mixed**, **Render / Fine**, and **Render / Coarse** methods; a **Custom** editor for one through four wavelet scales, threshold, and scene-linear luma/chroma noise levels; explicit Recalculate; A/B; and Off, Preparing, Ready, Dirty, Recalculating, and recoverable Error states. Two-scale methods keep the direct resolve path. One-, three-, and four-scale methods use the generic decimated reconstruction pipeline with persistent scratch textures and parameter buffers allocated with the analysis cache, so live drags perform no allocation or analysis. These starting method values are provisional engineering defaults; Phase 4 corpus work must tune or reject them before product acceptance. The active 1K/2K/4K tier is pinned while its original/resolved pair is retained, and switching to an inactive lane evicts the previous lane's coefficient/resolved cache. Source and packaged ORF UI runs pass at every proxy tier, including 200% zoom/scroll stability, rapid reversal, A/B, preset/recalculate, Exposure isolation, lane eviction/restoration, and retained-original disable. A source-build WebGPU run also exercises four-scale analysis, persistent-scratch reconstruction, live resolve reversal, unrelated Exposure isolation, and resource eviction. Backend tests cover schema validation, undo/redo, project round-trip, and RAW-redevelopment preservation. This phase is implemented for evaluation but is not accepted ahead of the unresolved Phase 2 memory stop gate.

An aggressive **Photo / Mixed** manual test at 4K and 659% zoom exposed visible 8x8 tiling in smooth skin when Amount, Luminance, and Color Noise approached 100%. The cause was equal reconstruction strength at every decimated Haar level, which allowed coarse photographic structure to be removed like fine noise. CPU and WebGPU reconstruction now use the same conservative per-level weights (`1.0`, `0.55`, `0.25`, `0.1` from fine to coarse). A maximum-strength three-level regression preserves at least 65% of a deterministic third-level structural pattern, preventing coarse structure from collapsing into block averages while retaining full fine-scale control.

### Phase 4 — Corpus tuning and additional presets

- Tune a small photo/render corpus across fine noise, coarse chroma, smooth gradients, skin, foliage, stars, text, CG edges, and HDR highlights.
- Add presets only when they correspond to measurably different analysis behavior.
- Profile memory/device classes and define any explicit quality fallback.

### Phase 5 — Full-resolution export parity

- Add the memory-bounded full-resolution implementation.
- Validate preview/export parity, edge halos, seams, HDR range, output order, and 24–42 MP memory behavior.

Do not add local denoise masks, neural models, or multiple algorithms between these phases.

Correction, September 20, 2026: source-resolution interactive tiling was on that list and has since been built, under sprint Phase 6, with bit-identical results and measured memory. The rest of the list stands.

## 10. Acceptance gates

All timings are measured in the packaged Electron application on named reference hardware, not inferred from headless tests.

### Disabled and unrelated-control behavior

- Denoise unused/Off allocates no denoise resources and dispatches no denoise work.
- Off output follows the established source route, with any transport tolerance documented.
- Existing visible sliders preserve the pipeline baseline: p95 response no worse than 50 ms, first scope no worse than 100 ms, settled scope no worse than 250 ms, no encoded-preview requests, and no stale final scope.
- With a resolved denoised proxy selected, unrelated grade controls run no wavelet analysis or resolve. Their p95 regression should remain within 10% of measured baseline unless a tighter measured threshold is adopted.

### Interactive denoise behavior

- Enable/Disable presents the selected cached source on the current or next animation frame and records zero analysis/resolve calls.
- Live denoise sliders target p95 resolve-to-present of at most 16.7 ms at 1K/2K and at most 33 ms at 4K on reference hardware, with no main-thread stalls or interaction queue buildup.
- Rapid slider reversal is latest-wins; releasing a control cannot present an older value afterward.
- Recalculation keeps the old valid frame interactive, accepts cancellation/replacement, and installs only the newest cache.

### Stability and correctness

- Zoom, scroll, CSS canvas rectangle, aspect ratio, and inspection point remain unchanged across toggles, recalculation, completion, lane changes, and 1K/2K/4K transitions.
- Rapid A/B at 200% does not trigger analysis, tier swaps, or encoded preview work.
- Scopes match the presented original or denoised source and settle without stale results.
- Device loss, allocation failure, project reload, undo/redo, and document switching recover without corrupting the base pipeline.
- Neutral resolve matches the original within the defined precision tolerance.
- CPU and GPU references agree within documented numerical and visual tolerances.
- Residual inspection shows targeted noise rather than coherent edges, texture, color boundaries, or HDR highlight structure.
- Peak and sustained GPU memory remain within the explicit device budget at every supported tier.

If a phase fails one of these gates, isolate and fix that phase. Do not compensate by adding more caches, algorithms, preview requests, or UI complexity.

## 11. Explicitly out of scope for v2

- camera/ISO profile databases and RAW re-development;
- darktable-style camera-domain profiled denoise parity;
- NLM, BM3D, OIDN, ONNX, or other neural modes;
- local denoise masks or one denoiser per local layer;
- interactive full-source ROI/tile refinement;
- downloadable models or multiple selectable engines;
- sophisticated recovery of externally authored grain;
- full-resolution export before interactive gates pass.

These may be researched later, but they must not broaden the first wavelet-cache implementation.

## 12. Why this differs from darktable and RawTherapee

darktable's pixelpipe and profiled denoise demonstrate two useful principles: module order matters, and wavelet modes can separate multiscale luma/chroma treatment. darktable can place denoise early because it owns camera-domain RAW development and camera/ISO noise profiles. HDR Finisher currently begins from an already developed, normalized RGB source, so copying that exact stage or profile model would be false precision.

RawTherapee likewise offers multiscale luminance/chrominance controls and preview considerations, but its editor owns a different RAW pipeline and processing graph. The transferable lesson is to separate expensive analysis from cheap parameter application—not to reproduce its module wholesale.

Useful background:

- [darktable pixelpipe and module order](https://docs.darktable.org/usermanual/development/en/special-topics/pixelpipe-and-module-order/)
- [darktable denoise (profiled)](https://docs.darktable.org/usermanual/development/en/module-reference/processing-modules/denoise-profiled/)
- [RawTherapee Noise Reduction](https://rawpedia.rawtherapee.com/Noise_Reduction)

## 13. Rollback record that must remain visible

The August 25, 2026 authored-image prototype was fully rolled back. Manual Electron testing showed severe slider lag at 1K even when denoise had not been used, plus proxy-tier/viewport instability during denoise updates. Restoring the pre-denoise frontend, shader, model, and backend restored responsiveness.

This proves that the former integration and hot-path shape was unacceptable. It does **not** prove that bilateral math alone caused the failure; the exact low-level bottleneck was not isolated. The selector-first sequence and instrumentation gates above exist to prevent that ambiguity from recurring.

There is currently no authored-image denoise stage in import, preview, grading, locals, or full-resolution export.

The separate JPEG Ultra HDR delivery-only gain-map cleanup remains active. It filters generated gain-map data during publishing and must never be described or reused as authored-image denoising.
