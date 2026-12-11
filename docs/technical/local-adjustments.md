# Local adjustments

## November 16: per-parent Match SDR (N4)

`LocalAdjustment.sdr_match` optionally stores a snapshot signature and finished
proxy fit metrics. `POST /api/session/{id}/local/{parent_id}/sdr-match` requires
the current edit revision. It computes before mutation and commits one existing
`update_local` command, replacing only `sdr_grade` and its match record. The
inverse restores the exact prior local. No-op/refused fits add no history.
Sub-mask selection resolves to the parent in the UI; no bulk operation exists.

The fit uses a 256px source pair and authoritative lane-specific masks,
including hue selection from each lane's HSL-stage picture. Repaired source,
lane Denoise, authored SDR when enabled, project reference white and geometry
remain inputs. Actual finished HDR on/off renders supply a mapped difference;
the current finished SDR with that parent neutralised supplies the baseline.
All globals/other locals stay fixed. Detail is copied, not fitted; local curves
remain identity. Film, final compression/cap and gamut mapping are evaluated
after overlapping locals. See [local Match details](sdr-match.md#local-match-sdr-n4).

Every read derives **Out of date** from the current recipe, masks, geometry,
order, reference white, source interpretation, repairs and Denoise. Names and
derived source-peak readback caches are excluded (their authored inputs remain
included). Optimistic stroke acknowledgements merge this marker without
replacing newer mask edits. Neither staleness nor a disabled contribution
triggers an automatic rematch. Match records persist in ordinary project JSON;
there is no schema migration or alternate renderer.

## November 16: shared five-control Local Tone (N3a)

Each layer applies Exposure/Contrast first, freezes its own luminance and
brightest delivery-channel guide, then runs the same `tone.py` operation as
global Tone: Blacks, Shadows, Midtones, Highlights, Whites. Local colour,
HSL, curves, wheels and Detail follow; mask × opacity mixes the completed
layer into its input. Each next layer freezes a fresh guide. CPU and WGSL
share the global/local curve implementation, not the retired linear zone
basis. Strengths are −100…+100. Center/Width defaults are −1.5/5, 0/4,
Highlights +2.25/4.5 EV HDR or +1.75/3.5 EV SDR. Slider travel matches global
Center −8…+8 and Width .5…12 EV; typed/model bounds remain −12…+12 and
.5…24. G=.18×D; D=.18 HDR or 100/203 SDR; HDR P follows the parent target
and project reference, SDR P=1, including HC bypass. The mask does not
change a Tone range or the limiter calculation.

GPU LOCAL grows from 23 to 34 named slots; the first 23 retain positions.
Parent Tone context reaches direct, tiled/delivery and peak-candidate paths.
No persistent full-frame guide/cache is added. Finished thumbnail version
v7 and screen-preview v6 invalidate derived pictures only. Stored nonzero
local Tone edits (including materialized SDR Match locals) change rendering;
there is no pre-1.0 compatibility renderer or recipe conversion. Shared
read-only projects remain byte-for-byte untouched.

Local Match proposals now use bounded calls to the real local renderer;
HDR proposals inherit the project reference/target and preserve the HDR
grade’s own enabled flag. Complete materialization still certifies through
actual Film Look, output compression and gamut mapping. This does not solve
the separate global equal-Film-input/highlight-colour problem; see the N3a
section in [M1 measurements](reports/m1-colour-follow-up-2026-11-15.md).

## October 27: selection edge controls

Global recipes and hue leaves persist `edge` (−8..8 source px), `edge_feather`
(0..64 source px for Global HSL, 0..16 for hue leaves), and `edge_detail`
(0..100, default 50). Missing fields take
those defaults. At 50, guided epsilon is exactly .03; otherwise it is
`.03 * 10^((50-detail)/25)`, with zero guide coefficients at detail 0.
After the existing refinement, separable max/min grows/shrinks coverage by
`abs(edge)*scale`, interpolating adjacent integer radii. Feather is a separable
Gaussian with sigma `edge_feather*scale/2`, truncated at ceil(4 sigma).
The interpolated coarse chroma's subtraction and neutral gate caps the
coverage after Grow/Shrink and before the Gaussian. Feather can cross these
boundaries, but excluded hues and neutrals do not seed it. Edge=Feather=0
skips shaping entirely.
Reach increases by ceil(abs(edge)*scale)+ceil(2*edge_feather*scale); the tile
planner and hue-band overlap include it. GPU passes reuse coefficient A/B
once refinement has consumed them; allocation formulas stay unchanged.
Guided GPU passes share their source neighbourhood within an 8×8 workgroup
and keep the original summation order. Feather reuses symmetric Gaussian
weights and the overlapping samples along each axis. This does not alter
the CPU reference kernel or tile reach.
The packed HSL channel stride is 140 floats, retaining all 32 ranges;
slots 6/7 hold Edge/Feather and slot 136 holds detail. Selection preparation
and its cache key stay independent of all three controls.

UI sliders are on Global channels and Local hue leaves (Local HSL recipes
remain pointwise and do not expose these spatial controls). Single hue leaves
with default geometry now use the existing `gpuLumaMaskOverlayOptions` route;
the overlay reads the same GPU mask texture as application, including tiled
views and the current lane. Global Show selection is still the CPU 1600-edge
proxy overlay; combined/transformed Local overlays retain their existing CPU
route. Those fidelity limitations are open, not evidence of native agreement.

Review generator: `node tests/run-in-electron.js tools/hsl-seam-repro.js --review`
with `HDR_FINISHER_ELECTRON_WINDOW_SIZE=2560x1440`; copies Balanced Rock into
`output/hsl-edge-controls`, captures both luminance directions and selection
variants, and writes `index.html`. Numeric tile-join coverage is checked by
`tests/hsl-selection-engine.js`. On October 27 Steve requested final delivery,
Proof and ceiling checks be held until he approves that page.

## October 27: shared pre-HSL selection (Global HSL built)

`HslSelectionGpu` (`frontend/hsl-selection-gpu.js`) and its CPU reference
`hsl_selection.py` are one selection for Global HSL and the Local hue mask.
Input is a fields texture `(a/L, b/L, log2 L, 1)` of the HSL stage input in
D65 linear sRGB, rendered by the base shader's `hslFieldsFragmentMain` (same
prefix as the base pass; the HDR or SDR lane is chosen with if/else, because
WGSL `select()` evaluates both lanes). Preparation (range-independent):
area-average relative chroma on a frame-anchored grid of `cell` pixels,
Gaussian blur on that grid, then a guide texture `(log2 L, protection, box
mean, box variance)`. Selection (per four channels): qualify the coarse grid
(include/subtract ranges, neutral floor), guided-filter coefficients and
refinement at full resolution, times protection (now always 1: the
bright-edge exclusion was removed on October 27, 2026, at Steve's request,
because it left bright dots when darkening; the slot and the surround radius
in `reach` are kept so a future edge control needs no layout change); output rgba32float array
layers, one lane per channel. Geometry by processing scale `s` (GPU
`SOURCE_PIXEL_SCALE`, CPU `source_pixel_scale`, clamped .05..1): cell
`max(1, round(4s))`, sigma `4s/cell` cells, taps `ceil(4 sigma)`, guided radius
`max(1, round(4s))`, surround `max(1, round(2s))`; reach
`cell*(taps+2) + 2*guide + surround + 2` (36 at s = 1). Rounding is
JavaScript `Math.round` on both sides.

Renderer integration (`webgpu-preview.js`): bind slot 7 is a
`texture_2d_array` of coverage (a 1x1 placeholder elsewhere; the base shader
then stays per pixel). `p[199] HSL_SHARED_SELECTION` is set by `buildParams`
when channels are active. Direct renders keep a per-canvas engine keyed by the
source texture, the denoise state and every parameter slot above HSL; a range
change reuses preparation; `commit()` after submit makes the cache valid.
Local Detail bands follow the ordered input, then their amount changes reuse packed tiles.
`composedReach` adds the selection reach to the tile halo and the planner
charges `64 + 16*ceil(channels/4)` bytes per pixel. CPU `apply_stage(...,
shared_selection=scale)` applies the same coverage; CPU strips refuse active
HSL. Stage 2: the Local hue mask uses the same selection (see the Grade PRD's
Stage 2 note): GPU leaves from `loadGpuHueLeaf` (banded, keyed by lane and
the settings above HSL), CPU leaves from the frame's stage input via
`hue_mask.stage`; region mask compiles refuse hue leaves (whole frame only).
Checks: `tests/hsl-selection-engine.js` (GPU vs CPU, halo tile, reuse),
`tests/hsl-selection-delivery.js` (real photo export/Proof), `test_hsl_selection.py`.


## October 27: selection overlay containment (Part 1)

HSL Show selection is an absolute image in `previewPrimaryPane`, positioned
against the actual preview rectangle by `syncOverlayPlacement`, including
zoom/pan and frame replacement. The pane and scrolling viewer clip it; it is
never a fixed child of document.body. Workflow/disclosure cleanup invalidates
pending replies as well as removing the mounted image and clearing all pressed
buttons. Existing photo/lane/mode identity invalidation remains in place.
Unselected pixels have zero alpha; selected pixels use cyan at up to 115/255
alpha, preserving the photo rather than dimming the unselected image.

`syncLocalMaskOverlayViewport` now intersects the actual photo, pane and viewer.
Hue/Luma/other mask drawings and Retouch source marks share that bounded canvas.
Luma's GPU overlay now also explicitly requires Grade, and workflow navigation
clears the Local overlay button and schedules removal of baked Luma tint.
Their existing Grade-only visibility and redraw hooks remain in use. Coverage,
colour processing, CPU/GPU export, Highlight compression and native hue-field
preparation are unchanged. The registered `hsl-overlay-review.js` Electron check
covers panel/scope samples, several zooms, disclosure/mode cleanup and populated
Library cleanup on disposable assets. Reviewed screenshots live in
`codebase/output/hsl-smooth/index.html`.

Global HSL still computes pointwise stage-input hue. The previous Green crop
observation does not establish quality for Steve's Yellow settings. Native
shared HSL selection preparation and its rendering/speed checks remain open;
no smoothing improvement or Library timing result is claimed in Part 1.


Local adjustments are an ordered stage between global color grading and post-local finishing. Film Look, vignette, and final grain therefore retain their existing order, including the grain-last contract.

## V1 additions planned (Steve, October 21, 2026)

- **Retouch brush, built:** Inpaint, Heal and Clone publish repaired native
  pixels for Grade, Library, Proof and export. The Grade module PRD records
  current routes and validation; the October plan below is historical.
- **Hue-selection mask, built October 27:** `hue_range` is an ordinary mask
  leaf with nullable `hue_center`, `hue_width` (half-range), `hue_smoothness`,
  `saturation_floor` and mask opacity. Null centre selects nothing. Photo
  click/drag uses 5×5 fixed-source neighborhoods; circular mean and 90th-percentile
  angular spread plus 4° determine the sampled interval (minimum ±8°).
  Oklab hue/relative chroma are measured after ACEScg→linear sRGB conversion
  on the same geometry-transformed repaired source as Luma. Angular distance
  wraps across 0°; cubic smoothstep fades beyond the full range. A relative
  chroma floor plus 4% ramp excludes neutrals without brightness dependence.
  No clipping at reference white or lane-dependent hue measurements occur.
  Overlay, combined masks and GPU finishing use the shared compiled mask.
  CPU fallback consumes full compiled coverage or exact bounded regions. Hue
  selections always compile on native pixels before preview reduction. Existing document/sidecar,
  revision/history and Library replay paths serialize it without migration.
  Plain Hue/range/Smoothness/Exclude neutrals sliders reuse Local styling.
  The Grade PRD records editor references, defaults and photographic review.

### Native hue refinement (October 27, 2026)

`hue_mask.py` prepares only selection fields, leaving photo RGB untouched.
After the existing ACEScg → D65 linear-sRGB → Oklab conversion, normalize a/b
by absolute L. A 7×7 bilateral filter (source-pixel radius 3, spatial sigma
1.5, range sigma .10) smooths relative a/b plus .10×log2(AP1 luminance).
Signed/HDR working values are retained. Angular smoothstep and the existing
4% Exclude neutrals ramp then operate on that denoised chroma. A 5×5 Gaussian
(sigma .85) refines coverage, capped by the unblurred colour coverage to avoid
bleeding across excluded-colour boundaries. This deliberately favours slight
erosion over halos. Image-space geometry is applied only after native selection.

Protection reduces positive fine luminance contrast over .20–.90 EV against a
5×5 local mean, and colour disagreement over .025–.10 relative chroma where
absolute local contrast exceeds .08–.35 EV. Relative chroma below .005–.02
is independently suppressed to keep neutral boundaries clean. These are fixed
defaults, not new controls. They suppress bright thin highlights/fringes at any
exposure, including above reference white; they cannot identify every aberration
or sensor clipping value. Broad bright colour may still be selected. There is
no absolute scene-white cutoff. Expression inversion/opacity/combine still
operate after this leaf; a null hue centre remains empty even when inverted.

Fields pack hue to uint16 (about .0055° steps), square-root-encoded relative
chroma to a byte (full neutral-control range retained), and protection to a
byte. One weakly identified immutable source can retain at most 192 MiB,
separate from the unchanged 96/160 MiB compiled-mask LRU. Closing/replacing its
source releases that identity. Mutable inputs and small bounded regions are
recomputed. Preparation uses 128-row strips and cancellation checkpoints;
control changes use lookup tables and 256-row coverage strips. The complete
source-pixel reach is five pixels, including mask refinement. Native region
compilation includes it; reduced region requests use full native coverage.
`SessionRenderCache` reduces the finished native byte mask onto the source
proxy's exact geometry grid, retaining r8 transport for GPU and overlay.
Colour-only mask graphs avoid allocating unused native coordinate grids.

The review generator `tools/hue_mask_smooth_review.py` opens Balanced Rock
read-only, caches its development under output, and saves matched native and
five-times bush/flower crops, mask/overlay, independent HDR/SDR results and
native-selection Fit comparisons. It retains the saved global grade, with an
inactive invalid saved SDR threshold normalized only in the review copy.
Global Green HSL hue/luminance diagnostics are included: no same conspicuous
fault was observed there, so HSL/Show selection and exact neutral bypass stay
unchanged. Synthetic behavior, native-region/full and proxy tests live in
`test_hue_mask.py`; `hue-mask-delivery.js` exercises real GPU preview, CPU and
GPU float finishing, high-precision encoded AVIF perceptual agreement,
Proof/export identity and exact decoded HDR ceiling. No tolerances changed.
Measurements, codec limitation, defaults and final validation are recorded in
the Grade PRD's October 27 hue-refinement note.

Retouch and hue selection are implemented. The
[Grade module PRD](../product/modules/grade.md) owns their current scope and
implementation status.

## Retouch brush development plan (October 21, 2026)

**Historical plan, superseded by the Grade module PRD:** the isolated CPU
prototype grew into the integrated Retouch brush. Inpaint uses the GPU with
CPU fallback; saved Heal and Clone use the float64 CPU solver. Repairs read
the immutable original and composite in saved order, so adding or removing a
spot cannot change completed donors. The following problem statement and
development sequence record the October 21 plan, not remaining work.

### Problem and intended result

Sensor dust can leave many visible spots in a photograph, with no repair
tool in HDRF. Provide one Retouch brush within the local adjustment module:
click over a spot or paint over an irregular defect, inspect the repair,
and refine or undo it without leaving the app.

| Mode | Behaviour | Initial technical target |
| --- | --- | --- |
| Inpaint (default) | Automatically reconstruct the painted region from suitable surroundings; no source click required. | CPU PatchMatch, using Krita Smart Patch as the principal reference. |
| Heal | User chooses a source; transfer its texture and adapt it to the destination's surrounding tone and colour. | CPU darktable/GIMP-style boundary-matching healing. |
| Clone | User chooses a source; copy it directly through a feathered mask. | CPU masked source copying. |

Start with dust, small blemishes and modest unwanted details. Large object
removal, neural generation and frequency-separated retouching are later
possibilities, not first-version requirements. Inpainting here does not
require an AI model.

### Decisions and reasoning

- **One tool, several engines:** share gestures, size, feather, strength,
  selection, history and saved repair records. Show source alignment only
  for Heal/Clone; show search and quality options only for Inpaint.
- **CPU first, GPU later (Steve):** darktable felt slightly slower than
  preferred but usable, especially given its flexibility. Establish useful
  repair quality and a working CPU fallback before experimenting with a
  GPU engine. This is a specific exception to the general GPU-first rule.
- **PatchMatch is the inpainting target:** searching for existing image
  patches offers a general basis for textured as well as smooth repairs.
  Krita provides a concrete implementation with patch-size and accuracy
  controls. This is a reason to prototype it, not a measured claim that it
  is faster or better than every alternative in HDRF.
- **OpenCV is a comparison baseline:** Telea and Navier-Stokes fill inward
  from the defect boundary and may suffice for small spots on smooth
  backgrounds. Compare them cheaply before committing to the adapted
  engine. Float support is single-channel; HDR RGB needs adaptation and
  numerical validation, not an 8-bit conversion.
- **Borrow algorithms, avoid application dependencies:** isolate a small
  processing component rather than embed Krita or darktable. CPU-intensive
  loops should use compiled code where needed; keep them off the UI thread.
- **Preserve HDR:** process floating-point working pixels, including values
  above 1 and legitimate negative values. Do not clip repairs into SDR
  range. The colour space used to score source matches may differ from
  reconstruction space; establish it through the quality prototype.
- **Compute repairs when their inputs change:** cache completed patches.
  Repainting, changing repair settings or changing upstream pixels must
  invalidate affected results. Downstream grading must not repeat a search.
- **Deterministic results:** persist the algorithm version, settings and
  random seed or resolved source mapping needed for reproducible repairs.
  Zoom, tile boundaries, reopening and export must not choose new patches.

### Interaction requirements

- A click creates a spot repair; a drag creates one brushed repair and one
  undo step. Size, feather and strength are shared controls.
- Select, bypass, delete and refine an existing repair. Overlays show its
  extent and, for Heal/Clone, its editable source.
- Inpaint automatically searches a bounded neighbourhood, excluding the
  defect. Provide Retry for another candidate and optional source-search
  region control; expose patch size and quality under advanced settings.
- A retry is an intentional edit recorded in history. A failed or cancelled
  solve leaves the last valid image visible and does not overwrite it.
- Run jobs in a background worker with cancellation and revision checks;
  stale results cannot attach to a different image or newer edit.

### Development steps and completion gates

The isolated part of step 1 is implemented; its visual acceptance and all
integration steps remain open. Mark implementation built only after commit.

1. **Quality prototype and algorithm choice.** Assemble representative dust
   on skies/gradients, textured foliage/ground, edge-crossing spots, image
   borders and HDR highlights. Compare a bounded CPU PatchMatch prototype
   with OpenCV where practical. Confirm no halos, obvious repeated texture,
   lost gradients or clipped highlights on the selected examples. Steve
   judges whether quality and responsiveness are useful before expansion.
2. **Specify integration before wiring the engine.** Decide exact pipeline
   placement, repair ordering, interaction with existing local grades,
   geometry and denoise, and whether repairs are shared between HDR/SDR or
   lane-specific. UI placement in Local Adjustments does not settle render
   placement. Resolve these in the Grade PRD before implementation.
   Define source-space coordinates, operation schema, algorithm/version/
   seed handling, cancellation, cache keys and memory ownership.
3. **Deliver Inpaint end to end.** Implement the isolated CPU engine,
   bounded search, defect exclusion and masked reconstruction. Wire click/
   stroke input, advanced controls, Retry, selection, bypass/delete, undo/
   redo, project save/reopen and cache invalidation. Full-resolution repair
   results must stay stable across preview tiers; scale cached results for
   display rather than independently choosing replacements at each zoom.
4. **Add Heal and Clone.** Reuse the brush and operation infrastructure;
   add source picking, editable source offset and aligned/non-aligned
   sampling. Define whether later repairs can sample earlier repairs.
   Honour those dependencies when recomputing or parallelizing patches.
5. **Complete rendering and delivery integration.** Feed CPU-generated
   patches into the existing GPU preview without moving the whole grade
   onto the CPU. Cover CPU fallback, scopes, Proof, export and Library
   pictures. Fetch source regions outside the viewport/crop as needed.
   Reconstruct across tile boundaries with sufficient context; never solve
   each output tile independently. Bound worker buffers, queued work,
   cached patches and GPU uploads within existing memory budgets.
6. **Validate and tune the first release.** Steve tests real dusty photos,
   many spots, long strokes, overlapping repairs and edits after cropping.
   Check untouched areas, HDR range, reopen determinism, undo/redo, stale
   job rejection and device-loss fallback. Measure only after documenting
   proposed responsiveness/memory tolerances under AGENTS.md. Follow its
   fast-check policy and focused GPU checks; delivery changes require all
   relevant export/Proof checks. Existing perceptual and HDR ceiling
   requirements remain in force.
7. **Later GPU experiment.** Preserve the operation/engine boundary and
   working CPU fallback. Prototype bounded GPU patch search and healing,
   batch independent repairs and cache results. Compare quality and actual
   interaction latency before replacing the CPU path. A successful CPU
   release does not depend on completing this experiment.

### References and reuse notes

- [Krita Smart Patch controls](https://docs.krita.org/en/reference_manual/tools/smart_patch.html)
  and [PatchMatch implementation](https://github.com/KDE/krita/blob/master/plugins/tools/tool_smart_patch/kis_inpaint.cpp):
  primary inpainting reference; inspected file is GPL-2.0-or-later.
- [darktable Retouch](https://github.com/darktable-org/darktable/blob/master/src/iop/retouch.c)
  and [healing solver](https://github.com/darktable-org/darktable/blob/master/src/common/heal.c):
  unified tool and float healing references; inspected files are
  GPL-3.0-or-later. Its OpenCL healing wrapper currently copies patches to
  the CPU solver and back; it is not an entirely GPU healing implementation.
- [GIMP healing algorithm guide](https://developer.gimp.org/core/algorithm/healing/):
  background for the healing approach adapted by darktable.
- [OpenCV inpainting API](https://docs.opencv.org/4.x/d7/d8b/group__photo__inpaint.html):
  lightweight comparison methods, with documented input-format constraints.
- [Resynthesizer](https://github.com/bootchk/resynthesizer):
  secondary texture-synthesis reference if PatchMatch results disappoint.
  [LaMa](https://github.com/advimman/lama) remains a later neural option,
  with separate HDR, runtime and model-distribution work.

HDRF declares GPL-3.0. Before importing code, check the exact revision,
file-level licences, provenance and dependencies, and record attribution
in THIRD_PARTY_NOTICES.md. The references above are research targets, not
dependencies already integrated or benchmarked in HDRF.

### CPU prototype outcome (October 21; quality update October 22, 2026)

`codebase/backend/hdr_finisher/retouch.py` owns the isolated `RepairEngine`
interface, float32 RGB ROI input, explicit algorithm/settings/PCG64 seed,
and completed replacement rectangle. `retouch_jobs.py` owns background work,
revision checks and completed-result caching. Neither is called by the app.
Heal, Clone, GPU repair, project records and interactive controls are unbuilt.

The small adaptation follows Krita's alternating nearest-neighbour propagation,
shrinking random search and overlapping patch reconstruction. It uses batched
Jacobi updates, linear working-RGB SSD in float64 and equal source-patch
votes. Version `hdrf-patchmatch-cpu-v2` separates smooth local tone from patch
detail: a quadratic fitted to the clean ring around the defect guides tone;
patch means are removed for matching and donor means are aligned to the guide
for reconstruction. A strong RGB edge or poor quadratic fit disables that
alignment and uses ordinary patch matching with plane initialisation. These
heuristics are versioned prototype choices, not visual acceptance tolerances.
All fitting and donor statistics exclude marked defects; dirty pixels cannot
influence the fill. It does not use Krita's
multiscale EM, integer distances, similarity curve or application classes.
NumPy executes the large gathers/reductions in compiled code. The Python
control loop runs on a dedicated backend thread, outside the UI thread.
This is a dust quality experiment, not parity with Krita Smart Patch.

**Texture follow-up, October 22 (after Steve's review):** version
`hdrf-patchmatch-cpu-v3` keeps the first PatchMatch reconstruction for broad
tone/structure, then detects substantial fine-detail loss relative to a clean
surrounding ring. Only affected small repairs get a coherent-detail pass:

- Select one contiguous donor context rather than average different donors.
  Match the clean boundary's pattern and contrast. Contrast matching prevents
  SSD from preferring a flat patch simply because random noise is uncorrelated.
- With smooth tone continuation, remove the donor's fitted quadratic tone and
  add the destination's. With structural context, match actual boundary RGB.
- Smoothly correct the donor at the known boundary. A screened correction
  anchors broad tone to the PatchMatch result for structural context; fine
  donor gradients remain. This is automatic Inpaint reconstruction, not a
  user-selected Heal mode or a finished healing implementation.
- Gate this pass on the first result having less than half the clean ring's
  3x3 high-pass power, above a float-precision floor. These are versioned
  heuristics, not quality acceptance tolerances. The ring excludes pixels
  whose 3x3 neighbourhood touches any known defect, so dirty boundaries cannot
  trigger the gate or influence the donor selection.
- The defect bounding box must fit 33px per axis. Its context adds the patch
  radius on each available side; the **whole donor context** must be in-bounds
  and defect-free. Search at most 2048 seeded candidates in 64-window chunks;
  use 256 bounded correction iterations, checking cancellation every eight.
  Candidate-chunk boundaries also check cancellation. Larger/source-starved
  repairs retain the first PatchMatch result and may still smooth texture.

These additions are HDRF code, not newly imported application code. The
completed patch records an optional native `(dx,dy)` coherent-donor offset;
the NNF centres remain the first PatchMatch proposals. Inspect the offset as
well as those centres when tracing where final detail came from. The existing
worker, revision checks, completed cache and native-source solve boundary apply
to the entire pass. Its constants are pinned by the algorithm version; no v2
engine is kept for compatibility and no saved project currently uses it.

Prototype constraints and ownership:

- Caller supplies one full-resolution search ROI, at most 256 pixels on each
  axis, with at most 4096 defect pixels and 8192 affected patch centres.
  Larger work is rejected; it is not silently split into independent solves.
- Patch radius is 1..5; iterations 1..12. Defaults are radius 3, six iterations,
  seed 20261021, algorithm `hdrf-patchmatch-cpu-v3`. Settings validate before
  use. The ROI defines the search extent; fetching it from a whole source is
  intentionally a later integration task.
- All nonzero blend-mask coverage is excluded from donors. An additional
  boolean mask excludes other known defects. A candidate's **entire patch**
  must be inside the ROI and free of every excluded pixel. Other excluded
  defects also carry no matching weight. Reconstruction uses original float
  source samples, never 8-bit colour or clipped SDR values.
- Results contain only the defect bounding rectangle, with exact copies in
  any holes outside the mask. Feather alpha blends in float64 before float32
  storage. No channel clamp is applied; non-finite inputs/results are rejected.
- Worker submission owns bounded copies; one solve runs and one may wait.
  Extra submissions are rejected. Cancellation/revision checks run before
  work, each iteration/random-search stage, before caching and at acceptance.
  Closing cancels work, drains the worker and releases completed cache owners.
- A completion carries document identity, upstream-source identity and edit
  revision. The future app integration must recheck these **under the session
  lock while publishing**; worker acceptance alone cannot make an external
  session mutation atomic. Cancelled/failed/stale jobs never publish an image.
- The default completed cache is 8 MiB, configurable up to 64 MiB; eviction is
  by bytes. Keys include the exact ROI pixels, masks, ROI origin/shape,
  upstream identity, algorithm and settings/seed. Downstream revisions can
  reuse a completed solve. Upstream changes cannot reuse it incorrectly.
  Scratch is bounded by ROI/target/patch caps; peak RSS and cancellation
  latency at the caps have not been qualified.
- Future preview tiers and export tiles must sample/compose this one completed
  source-space repair. They must not call the solver per tile or per zoom.
  Cross-platform bit identity is not promised; same-version local reruns are
  tested exactly. Future engine changes require a new algorithm version.

**Inspect/reproduce:** from `codebase`, run
`.venv/Scripts/python.exe tools/retouch_prototype.py`, then open
`output/retouch-prototype/index.html`. The ignored output folder contains
enlarged labelled PNGs, `results.json` with settings/versions and diagnostic
errors, and per-case `.npz` files containing clean, dirty and repaired float
arrays, mask, source/target patch centres and optional coherent-donor offset.
`texture-comparison.png` enlarges the affected 32px regions side by side with
the prior result when supplied. No test project is opened or
modified. At the original prototype milestone, `opencv-python-headless` was a comparison dependency,
not a shipped requirement; the inspected environment used OpenCV 5.0.0
(wheel 5.0.0.93) and NumPy 2.5.3. Without cv2 the study explicitly skips it. Since October 27, hue refinement
requires the pinned OpenCV runtime; both packaging specifications retain its
full bundled licence/third-party notices.

For the October 22 real-background study, append these arguments (one command):

```text
--photo local-test-media/inputs/linear-dng/dxo-linear/DSC06885_DxO.jpg --crop sky:500:450 --crop sand:2800:1610 --crop foliage:3380:735 --crop horizon:700:980
```

These are native 96px JPEG crops with controlled injected dust, **not natural
dust validation**. Embedded ICC profiles are converted to sRGB; untagged images
are assumed sRGB, then linearised and converted to working ACEScg. The source
hash and crop centres are recorded. The photo and projects are never written.
Optional `--baseline output/retouch-prototype-v2` compares the pre-texture-update
arrays after checking fixture identity; that ignored snapshot exists locally,
not in Git. There is no retained old engine or project compatibility code. `--output` can
keep separate runs. PNGs now convert ACEScg to linear sRGB before their common
per-row range mapping and sRGB encoding; they are SDR inspection proxies, not
finished HDR renderings. Unclipped float arrays remain the numerical evidence.

Evaluation policy, proposed before measuring: untouched pixels and local
same-settings/seed reruns must be exact. Repair error against synthetic clean
pixels is diagnostic linear-RGB RMSE, **not** a perceptual acceptance threshold.
Steve's inspection remains the quality gate. There is no accepted interaction
latency or memory-performance target yet; these isolated timings do not
establish one or change existing rendering tolerances.

Texture follow-up regression policy, proposed before the independent noise
checks: retain 50–150% of the clean fixture's adjacent-difference RMS. This
coarse range detects blur or excessive amplification despite finite random
sample variation. It is not a visual acceptance band or a replacement for
finished-output perceptual tolerances. The viewer also records 3x3 high-pass
RMS as a diagnostic. Different plausible random samples may increase clean-
reference pixel RMSE while looking more natural; do not optimise RMSE alone.

**Tested:** eight deterministic synthetic fixtures: flat sky, linear gradient,
periodic and stochastic textures, straight edge, curved HDR highlight, negative-channel
gradient and image border. Float range, full-patch donor exclusion, untouched
pixels, reproducibility, feather blending, queue ownership, stale/cancelled
completion rejection and byte-bounded caching have behavior tests. Added
regressions cover gradient continuation, curved HDR improvement and horizontal/
vertical colour boundaries without changing existing tolerances. Excluded
values up to `1e30` cannot affect donor statistics. All twelve study cases
reproduced repaired pixels and source/target mappings exactly on a second run.
The October 22 comparison sheet was visually inspected. The v1 dark highlight
depression is substantially reduced: diagnostic masked linear-RGB RMSE fell
from 1.526 to 0.165 on this fixture. The gradient/negative gradient are restored
to float precision; periodic texture improves and the straight edge remains
intact. This is useful progress, **not a passed overall quality gate**.
In v2, the four real-background crops looked promising on sky, sand and horizon
but foliage and random texture became too smooth. Steve confirmed that specific
problem and asked for texture work. The v3 full sheet and texture close-ups were
then inspected: fine detail is retained in stochastic texture, photo sky,
sand and foliage. The other eight study repairs (flat sky, gradient, periodic
texture, edge, highlight, negative gradient, border and photo horizon) remain
pixel-for-pixel identical to v2. All untouched pixels remain exact.

On stochastic texture, diagnostic high-pass RMS changes from 0.006 to 0.025
against clean 0.024; the smooth patch is no longer obvious in the comparison.
Foliage retains sharper detail, but the donor changes leaf shapes; this is not
recovery of the original hidden pixels. Pixel RMSE rises on the four changed
cases despite the improved texture strength. Local contrast may mismatch and
larger/irregular repairs can still fall back to averaging. Steve accepted the
v3 examples on October 22 and approved proceeding to interactive integration.
At his request, further natural-dust testing is deferred to his manual tests
once the tool and settings exist; it is not a prerequisite for integration.
Natural dust, general photographic quality and halo-free repairs remain
unvalidated. Added tests cover independent monochrome/colour noise,
HDR/negative range, full context exclusion including extreme dirty values,
noisy borders, bounded fallbacks and cancellation during texture work. All
twelve v3 cases reproduced pixels, NNF proposals and coherent donor offsets
exactly on a second local run.

OpenCV is compared per float32 channel, with no 8-bit RGB conversion.
The initial v1 comparison favoured Navier-Stokes on smooth gradients, borders
and the curved highlight, and PatchMatch on periodic texture and the straight
edge. The viewer retains those baselines alongside the improved v2 results.
Direct scene-range Telea gives severe scale-dependent error,
even on a flat field. A second Telea baseline reversibly maps the known RGB
range to 0..255 **in float32**, then maps the result back; this is much better.
It still loses texture and softens the edge. Both variants are retained in
the viewer/arrays so the direct-float problem is not mistaken for evidence
against a properly adapted baseline. These examples do not establish a
universal algorithm winner. Steve's acceptance applies to these inspected
examples, not a claim of general photographic validation. Natural-dust tests
will be manual after tool/settings implementation.

### Integration audit and decisions (not wired)

UI placement and image-processing placement are separate choices:

| Existing component | Reuse / proposed boundary |
| --- | --- |
| `frontend/mask-gestures.js`, `mask-controls.js`, `mask-overlay.js` | Reuse source-coordinate conversion, size/feather cursor, stroke sampling and overlays. Commit one repair per completed gesture; keep a draft out of history. Retouch gets a distinct operation, not a local grade or content-dependent mask. |
| `models.py` BrushStroke / EditDocument / EditCommand; `sessions.py` | Reuse finite normalized uncropped-source coordinates, UUIDs, expected revision, inverse commands and history groups. Add ordered `repairs` records and explicit create/update/delete/retry commands only after integration decisions. |
| `projects.py`, frontend project IO, Library sidecars | Save the operation recipe in EditDocument, not transient patch buffers. Invalidate/recompute from the original on reopen using pinned engine/settings/seed; resolved mapping storage remains an option if engine-version stability needs it. No schema change in this milestone. |
| `adjustments.py`, `local_adjustments.py` | Existing local grades run after global colour/Detail and before Film Look/vignette/grain. Do not insert donor search inside the 512px local tile loop. Keep that order and compose precomputed repairs separately. |
| `render_cache.py` | Reuse source epochs, bounded region readers and frame invalidation. Provide repaired native-source windows before deriving proxies; cache completed repairs independently of downstream grades. Never grade the whole photo on CPU just to upload a repaired patch. |
| `mask_work.py`, `library_worker.py`, `import_jobs.py` | Reuse cooperative checkpoint/revision patterns. Keep repair work off the Library decode worker; coordinate priority/memory with the scheduler when integrating. Prototype has its own bounded worker and is not yet scheduled by the app. |
| Denoise / authored SDR Match / delivery | Denoise is lane-specific source processing; Match can supply another source image. Their interaction must be explicit before wiring. No preview/Proof/export/Library output changes here and no existing GPU driver covers this disconnected engine. |

Recommended processing position: repair interpreted native ACEScg source once,
before geometry, lane denoise and grading; show its controls in Local
Adjustments. That keeps crop/zoom/grading from changing donor search and lets
denoise smooth repaired boundaries. It also means donors include original
noise, and any interpretation/RAW changes invalidate the solve. Repair order
should be stable document order, with each later repair sampling completed
earlier repairs; overlap creates serial dependencies and cache invalidation
of following dependent repairs. All known defect masks should exclude donors,
unless a previously repaired region is explicitly treated as valid.

Steve confirmed these decisions individually on October 22:

- Repairs are shared by HDR and SDR, before the independent grades.
- Apply repairs before crop/rotation and lane denoise.
- Luminance/colour selections inspect the repaired fixed source. Grading still
  cannot move selection boundaries. Interactive Inpaint now uses this contract.
- Changing repairs shows **Rematch required** when Match has been used or
  an imported authored SDR rendition exists. Retain the controls until explicit
  Rematch. Code inspection corrected the earlier description: current Match
  materializes ordinary editable controls, not a separate baked picture. Generated
  SDR uses the repaired source immediately with those retained controls. An
  imported authored SDR picture stays unchanged until explicitly replaced through
  Match; ACEScg patches are never copied into its independent SDR RGB pixels.

The interactive prototype below carries source identity through preview, masks,
Match, Proof, export and Library. The complete three-mode tool remains unbuilt.

### Native brush adapter (October 22, 2026)

`retouch_recipe.py` adds an isolated `InpaintRecipe` and preparation/composition
helpers. The following interactive milestone connects them to EditDocument,
session commands and the UI.

- The JSON recipe pins source dimensions, normalized uncropped-source points,
  native radius, hardness, a half-open native search rectangle, raster version,
  engine settings and seed. Source radius is 0.5..32px and one gesture has at
  most 512 samples; the existing ROI/defect/patch-work caps still apply. No
  automatic subdivision or silent stroke truncation is allowed.
- Rasterization reuses the existing local brush's disc/capsule feathering and
  pressure rules in native square pixels. It has no flow accumulation/erase
  controls. It checks cancellation between capsules and rejects excessive
  work before reading source pixels. Only actual image borders may clip a
  footprint; a search rectangle cannot cut off part of a stroke.
- Preparation takes a `(top,left,bottom,right)` native window reader and an
  optional boolean known-defect reader. The app must supply interpreted source
  with preceding completed repairs and run preparation on a backend worker.
  The adapter owns bounded input snapshots and checks shape/type/range. It
  cannot verify the source epoch; the owning session must do that atomically.
- Composition copies intersections of already blended, completed patches into
  the requested native window, in dependency order. No solver or extra feather
  blend is invoked per window. The session must ensure that the patches belong
  to the same source and repair dependency revision.

Behavior tests cover JSON replay through the existing worker/cache, native
roundness on a non-square source, sparse/repeated samples, feathering, border
clipping, invalid/oversized/empty strokes, input ownership, cancellation and
exact agreement across different read-window boundaries. These are adapter
tests, not interactive preview/export parity tests. At that adapter-only
milestone there were no project-schema or render-path changes. Ordered records,
history, session publication and the brush are now connected as described in
the interactive prototype section below.

The saved Inpaint record now contains a stable ID, name, enabled state and
versioned recipe (stroke, native search rectangle, settings and seed). Opacity
and donor offsets remain possible future Heal/Clone work, not implemented
Inpaint fields. Runtime metadata adds document/source/operation revisions and
cache keys; no preview scale or output tile identity may influence the solve.

## State contract

`EditDocument` is the versioned public document. It contains the source reference and SHA-256 fingerprint, source-interpretation override, global `AdjustmentState`, and up to 256 ordered `LocalAdjustment` records. Every local record owns a stable UUID, name, bypass and opacity state, one shared recursive `MaskExpression`, and independent HDR and SDR `LocalGrade` payloads. Mask-expression nodes also carry stable IDs and an enabled state so the UI can address, bypass, and change the blend operator of individual sub-masks without splitting the owning local grade.

The local-adjustment stack uses an explicit two-step creation contract. A mask tool may be selected before pressing `+`, or `+` may create a transient **Pick a tool** row that is materialized only after a tool is selected. Once materialized, the row's tool is fixed and the creation-tool strip is locked while that row is selected; pressing `+` or creating a sub-mask opens a new tool choice. **Create sub-mask** in a parent adjustment's overflow menu creates the same transient picker as an indented child row. A sub-mask row has its own bypass and overflow controls; its overflow menu exposes Union, Intersection, and Subtract, but cannot create deeper sub-masks.

Selecting a sub-mask switches the editing overlay to a three-color comparison: parent-only coverage is red, child-only coverage is blue, and shared coverage is explicitly composited as bright magenta. These colors are derived from the two mask rasters rather than stacked translucent tints, so overlap remains unambiguous through feathered boundaries. Selecting the parent row returns to the normal configurable overlay color and displays the final mask resolved through the sub-mask's current blend mode. Tool controls and on-canvas gizmos are scoped to the selected row, so a child's Gradient handles, Path controls, or Brush cursor never leak into its parent's editor (and vice versa).

Mask leaves use normalized coordinates in the uncropped source. Supported shipping leaves are brush strokes, linear gradients, four-handle scene-EV luminance ranges, and closed paths with sharp or smooth Bezier nodes. A path retains the scalar `feather` baseline and adds optional `feather_mode` and `feather_nodes` fields. `feather_mode` defaults to `symmetric`, preserving schema-version-1 projects; new paths use `outer_boundary`, where `feather_nodes` is an independently editable closed Bezier boundary. Path anchors remain inside the source, while Bezier handles and feather anchors/handles may extend by one normalized source extent outside it. All values must be finite, both boundaries must be simple and contain at least three nodes, and a materialized feather boundary must contain the inner path. Sampled point and sampled gradient records are serializable, but evaluate to an empty mask unless `HDR_FINISHER_ENABLE_SAMPLED_MASKS=1`; release builds must keep that flag off until the documented IP review is complete.

### Path interaction contract

Path creation is an uncommitted canvas draft. Left-click adds a sharp corner; dragging past the pointer threshold creates a smooth node with symmetric handles. Clicking the first node or pressing Enter closes a three-or-more-node draft. Interacting elsewhere also closes a valid draft, while Escape or leaving a draft with fewer than three nodes cancels it. A draft is not sent to the edit history until it closes.

Closed paths have explicit Path and Feather edit modes. Only the active boundary exposes nodes and the selected node's handles, though both boundaries stay visible. Left-clicking a segment inserts a node with an exact cubic split; straight segments create sharp nodes and curved segments create smooth nodes. Right-click, Delete, or Backspace removes the selected node down to the three-node minimum. Sharp retracts the selected handles. Smooth derives a tangent from neighboring anchors; dragging either smooth handle preserves collinearity while keeping independent handle lengths.

Keyboard editing mirrors pointer editing: bracket keys select the previous or next node, `H` cycles node/in/out targets, arrow keys nudge the active target, `S` and `M` choose Sharp or Smooth, Enter splits the following segment, and Delete/Backspace removes. The selected-node status is announced in the controls, and the canvas carries the complete accessible command summary.

Entering Feather mode on a legacy symmetric path deliberately materializes the closest uniform outer boundary. The global Feather slider offsets the current feather shape by its delta, preserving local deviations; Reset Feather Shape rebuilds a uniform boundary at the current baseline. Invalid feather drags are clamped at the last simple, containing geometry. Feather anchors and handles may remain outside the image so edge masks are editable.

The Luma tool presents the active false-color preset bands as clickable quick ranges in the side panel, followed by a two-handle logarithmic reference-nit range for precise lower/upper-edge edits. A second two-handle Refine Range maps that complete reference interval to its full width and can move either final edge inward without changing the reference bounds. Presets and viewport samples reset refinement to the full reference interval. The final refined range automatically receives a 0.75 EV tonal ramp before spatial feathering and opacity. Viewport clicks and drags sample small neighborhoods from the fixed geometry-transformed ACEScg source, reject median-absolute-deviation outliers, smooth dragged samples, and quantize the result to quarter-stop bounds. The first picker gesture replaces the broad default interval, later gestures expand it, and Alt gestures contract the nearest side of the continuous interval. The picker never samples the displayed grade or PQ/SDR preview transport.

Linear gradients are full density at the first point and fade to zero at the second. Two ordered on-axis controls place the two-thirds and one-third falloff anchors. A signed fan control bows the zero-density boundary, and per-gradient opacity is applied to both the red editing overlay and the rendered grade. Optional four-handle scene-EV refinement can protect shadows or highlights.

Mask algebra is deliberately soft:

- Union: `max(a, b)`
- Intersection: `a * b`
- Subtraction: `a * (1 - b)`
- Inversion: `1 - a`
- Final influence: `clamp(mask * opacity)`

Content-dependent masks always inspect the fixed geometry-transformed ACEScg source. Local grades and local ordering cannot move selection boundaries. Scene luminance is `log2(Y / 0.18)` using AP1 luminance weights.

Standalone Luma Feather is a post-selection spatial smoothing stage. It is evaluated after the scene-EV trapezoid has been constructed and before expression Invert and mask Opacity, using the same peak-preserving float blur as the Brush whole-mask control but a calmer Luma-specific response. The Luma UI follows a linear source-space radius from 0 to 0.09 (half the former maximum, with a substantially calmer low end); Brush retains its existing response curve. Luma masks with non-zero Feather are compiled full-frame so tiled rendering cannot introduce seams. The red editing overlay and applied local grade both consume this compiled result.

## Synchronization and history

The session exposes `GET/PUT /api/session/{id}/edit-state` and `POST /api/session/{id}/edit-commands`. Commands carry an expected revision. A mismatch returns HTTP 409 with both expected and current revisions; preview, scope, proof, and export requests can also require an exact `edit_revision`.

The history stores forward and inverse commands, not image snapshots. It retains at most 100 entries or 64 MiB, clears redo after divergent edits, and coalesces browser slider gestures at change/settle boundaries.

## Rendering and caches

CPU preview and export share the pre-local/local/post-local ordering. The local stage processes 512 by 512 float tiles and reuses the destination tile; export does not allocate one full-resolution mask or image per layer. Preview masks compile to byte masks and live in a separate LRU: 96 MiB through a 1600-pixel proxy and 160 MiB above that. Simple leaf masks have a spatial identity that excludes `mask_opacity`; their cached byte mask is compiled at unit opacity and the influence scalar is applied afterward. Boolean expressions keep exact per-leaf opacity in their identity and evaluation. Grade-only and simple mask-opacity changes therefore reuse the spatial mask, while geometry or structural mask signatures compile a new entry. Adjusted-frame invalidation retains the spatial-mask LRU; source replacement clears it. Full adjusted frames remain inside the existing bounded frame cache.

WebGPU uploads compiled masks as budgeted `r8unorm` textures and applies supported pixel-local grades between the global base pass and Film Look using reusable RGBA16F ping-pong surfaces. The local-parameter uniform carries both adjustment opacity and simple-leaf mask opacity, so opacity drags do not request, compile, transfer, or upload masks. The overlay uses the same spatial canvas with draw-time alpha. A mask-signature LRU avoids uploading grade-only and mask-opacity-only changes. Curves or grading-wheel combinations that the local shader does not yet cover fall back to the authoritative CPU renderer. Packing mask textures into arrays and batching eight locals per shader pass is the remaining performance phase before the 16/32/64-layer targets can be signed off.

Local controls use the shared preview scheduler. Pixel-local opacity and grade changes render on the next animation frame. Structural masks keep the last valid adjusted image while an exact draft compiles; the mask-draft lane aborts superseded requests and admits a response only when generation, edit revision, selected local, and mask signature still match. Scope requests receive the current draft local stack at reduced interactive resolution, supersede older work, and never blank the last valid scope. Settled/refinement work remains generation checked.

Outer-boundary path feathering is full coverage inside the inner path, zero outside the feather boundary, and a smooth distance-based falloff through the annulus. Distance uses the image's shorter edge as its unit so a nominal offset is visually equal on non-square sources. Overlay drafts, preview, scopes, export, and CPU fallback share this evaluator. Legacy `symmetric` paths retain the previous centered boundary feather until editable feathering is deliberately enabled.

## Project files

`.hdrfinisher` files are atomically replaced ZIP containers with a manifest and compressed JSON edit document. They contain no source pixels. The first save of an uploaded temporary source requires the durable original path and verifies its SHA-256 fingerprint. Open validates the fingerprint and enters an explicit relink flow when the stored path is missing or changed. Projects never restore automatically at launch.

### Interactive CPU Inpaint prototype (October 22, 2026)

Local Adjustments is the authoring location. Repair processing is a source
operation, before crop/rotation, content-dependent mask evaluation and lane
Denoise/grades. It is not a local grade and the Local Adjustments grade bypass
switch does not bypass repairs; each repair has its own enabled checkbox.

`EditDocument.repairs` stores ordered `RepairRecord` objects: ID, name, enabled
state and the complete versioned `InpaintRecipe`. `set_repairs` participates in
existing expected-revision commands, inverse history, undo/redo, project storage
and recovery. Unknown repair engines/raster versions fail opening rather than
silently selecting a different algorithm. No source pixels enter the project.

`retouch_source.py` prepares one native bounded window per enabled repair on a
backend request thread and solves it using `RepairWorker`'s dedicated worker.
Later repairs read completed earlier repairs. Current/future marked defects
exclude donor patches, including marks in intersecting search windows. Input
pixels/settings/seed/source interpretation determine the completed-patch cache
key; grades, zoom and output tiles never select a different donor. Revision,
source ownership and cancellation are rechecked before atomic publication.
Failed, cancelled or superseded work retains the previous document and source.
A request ID covers cancellation that reaches the server before queued work.

The renderer presently consumes a contiguous native NumPy source, so publishing
active repairs allocates one extra full native frame, copied in cancellable row
bands. The original owner remains for recomputation/disable. Admission uses the
existing 2 GiB/15% host reserve and allows bounded worker overhead. This is a
memory limitation, not a full-frame solve or CPU grade. There is no broad timing or
extra-memory acceptance claim; the focused warm-view measurements below do not
cover all source sizes, geometry, Denoise configurations or startup contention. Follow-up: a source-window overlay provider
could avoid the extra owner without changing solved patches.

Publishing replaces `SessionRenderCache`'s source, invalidates mask/source/mip
identities, and refreshes frontend source textures and Denoise models. Proxy,
viewport, Match, scopes, Proof and delivery consume that same repaired native
owner. Proof request caching includes its source epoch. Library scene identity
includes repair recipes; repair-bearing scenes use native CPU preparation once
before reducing stored scene sizes, with GPU finishing retained.

To inspect in the development app: open a photo, choose **Grade → Local
Adjustments → Inpaint brush**, set Size in original-photo pixels, and click or
paint a small dust spot. Select its list entry to edit settings or Retry (next
explicit seed); use its checkbox/Remove, Undo/Redo or Cancel. Save/reopen retains
the recipe. Search is at most 256×256 native pixels; long/oversized strokes fail
with a message rather than being independently divided. Heal/Clone are not
available. Steve will perform natural-dust testing manually; none is claimed.

Validation: backend behavior checks cover native publication, cached replay,
float HDR/negative values, exact project reopen and undo/redo, cancellation both
before and during work, newer-edit rejection, invalid batch rollback, repaired
luminance selections, retained SDR controls/rematch state, Library native source,
and an encoded full-size Proof matching export after source-cache invalidation.
`tests/retouch-interaction.js` exercises an actual pointer gesture in Electron,
checks that finished GPU preview pixels lose the synthetic dark spot, and covers
history, Retry, enable/remove and cancellation arriving before the edit request.
Inspectable screenshots: `codebase/output/retouch-interaction/before.png` and
`after.png`. These are synthetic smoke checks, not photographic acceptance.
The earlier v3 comparison viewer remains `codebase/output/retouch-prototype/index.html`.

Next concrete work: Steve retries the brush responsiveness and painted strokes
on his photos/settings. Cold-source/Denoise preparation and transformed-source
refresh remain performance follow-ups before Heal/Clone or a GPU repair engine.

### Responsiveness follow-up (October 22, 2026)

Steve reported slow waiting and painting that did not work. Initial proposed
performance target, recorded before measurement: under one second for a small
default dust click, so isolated spots feel responsive. Algorithm, settings and
seeded repair pixels are preserved; no new solve runs at preview scale.

The cursor now retains its canvas allocation and coalesces redraws to animation
frames. Pointer samples remain complete. A translucent footprint shows the
painted stroke; live messages explain when it exceeds Search. A valid dragged
stroke and an oversized rejected stroke are covered by actual Electron input,
including repaired preview pixels and unchanged history on rejection. The first
checks did not explain Steve's failed painting attempt. Read-only inspection of
his running app subsequently found Size 100 and the status "Choose a valid size
between 1 and 64." The numeric field allowed an unsupported manually typed
value, so every stroke was rejected with feedback he missed. Size entries now
return to 1–64 on change and before processing (blank entries restore 12), and
the range is printed beside the control. The Electron regression first failed
on the retained value 100, then passed with correction to 64, saved radius 32
and repaired preview pixels. It covers both blur and a direct click from the
uncommitted input. Processing bounds have not been increased. Steve's open
window's Size field was corrected to 64 without changing the photo; he still
needs to assess the current brush on his own image.

For untransformed native source textures (whole or region), source refresh
retains the texture and uploads intersections with old/new repair search boxes
through the existing revision/epoch-checked source-tile route. All derived
masks, grades, peak measurements and Denoise caches are still invalidated. A
fresh ROI can use the retained source's working-space metadata without accepting
an old graded frame. Reduced/resampled textures are discarded; geometry or any
refresh refusal uses the normal reload. No reduced tier is patched approximately.
Failed/superseded partial uploads discard retained textures. An obsolete GPU
scope source request returning 409 stands down until the new presentation.

`tests/performance/retouch-latency.js` alternates three full reloads with three
bounded refreshes in one 6000×4000 synthetic photo at 100% zoom, after initial
source/model preparation. Default diameter 12, Search 96, patch radius 3 and six
iterations are unchanged. The completed run measured 0.67–0.82 seconds to a new
presentation with bounded refresh versus 1.03–1.33 seconds for full reload;
median improvement about 37%. Native texture updates transferred 72 KiB in the paired run (144 KiB when both
whole and regional native textures were resident), rather than another complete
183 MiB source upload.
The isolated default 96×96 engine solve measured about 70 ms on a synthetic
stochastic patch. These are focused measurements on this machine, not a general
performance guarantee. Early clicks overlapping source/Denoise preparation
were slower and remain open. Results: `codebase/output/retouch-latency/result.json`.

Eight fast behavior tests check changed/untouched native pixels, region offsets,
stale/refused/truncated updates, held-texture memory accounting and transformed-source
fallback. The Inpaint
Electron check also compares a refreshed preview sample with a full reload.
The repair algorithm, project recipes and delivery processing are unchanged.

### Retouch GPU execution — October 28, 2026

GPU first replaces the October 21 CPU-first decision. CPU and GPU use the same
seeded proposals, Jacobi propagation order and candidate acceptance rules. CPU
candidate scores partition across all logical cores, preserving each reduction
order. Clone sampling and native texture finishing also use below-normal lanes.
The shared CPU preview renderer is unchanged. Steve accepted three seconds warm
native and two seconds Fit; GPU retains the one-second target. Accepted actual
paint-to-frame samples and the two Clone misses are in the Grade module PRD.

Bounded Retouch jobs reuse the delivery queue's cancellation, priority and memory
controls. Inpaint transfers the entire donor search rectangle. Clone and Heal
include full source sample rectangles and Heal's boundary ring. A region reader
rejects undeclared dependencies; preparation matches whole-photo input exactly.
Seven real GPU cases compare bounded jobs with whole-photo GPU reads exactly and
verify deterministic replay. No new saved field or algorithm token was added.
Numerical recipe parameters travel in uniforms, allowing spots with different
bounds to reuse compiled pipelines without changing arithmetic or phase order.

Session patches retain the existing two-owned-ROI/cache limits. The source is
composited only where the stroke mask is nonzero, in saved order; frozen donor
exclusions remain per recipe. Proof/export and selections consume that source.
Each transient route record follows a completed patch and saved-grade replay;
CPU fallback is visible and logged for the photo, including mixed repair and
finishing routes. Full Proof equals the delivered bytes for all three tools on
GPU and CPU. Library repair work runs inside its existing source-development
lease, reading the immutable unrepaired planes and scattering masked patches
before measurements/reduction. Tiled DNG repairs retain an explicit CPU fallback.

Inside-footprint differences have no numerical gate: Steve judges labelled
DSC04375 native and Fit crops in `codebase/output/retouch-review/index.html`.
Outside repairs the existing finished-image tolerances remain unchanged. No
pinned shader, tolerance, budget, saved field or CPU preview path was changed.

Saved-grade opening transfers its successful replay worker/cache into the open
session instead of closing it. Failed replay still closes the candidate worker.
Retouch jobs inherit the existing source-work priority/cancellation context:
interactive 0, Library CPU source fallback 15, batch 20. Cancellation is checked
before cached-patch reuse and during GPU or CPU work. These are transient owners
and scheduling values; there are no new saved fields or pixel algorithm changes.

### Saved Heal and Clone replay, November 24, 2026

Heal and Clone now use the float64 transfer reference before Grade, Proof,
export or Library finishing. Bounded groups of independent repairs use
below-normal CPU lanes. A group reads the immutable original, and its
ordered results are consumed before allocating the next group. Inpaint
retains the GPU route and its CPU fallback. The former GPU transfer kernels
remain available to the GPU comparison drivers.

The Library's source token carries the validated repair recipes and native
rectangles. Each Heal/Clone batch is at most 16 MiB of gathered pixels or
masked patch data. The GPU gathers the rectangles with one readback and
scatters one uploaded batch using a shared pipeline and ordered dispatches.
An oversized transfer uses CPU scene development. Inpaint prepares and
consumes one bounded GPU packet at a time and reuses immutable uniforms and
bind groups when dispatch parameters repeat. The source, sidecar, grant
and publication checks prevent stale pixels from being accepted.

The CPU Library helper runs replay at source priority 15. Its replay phase
has a 2 s setup allowance plus 250 ms per enabled repair, capped at 30 s
across the job. Overrun cancels that request without restarting the helper.
The restart deadline still applies to native decode. Original-file reading
for a GPU scene gates helper pictures only during preparation, while the
foreground signal keeps background indexing paused through development.
