## December 22 · Interface maintenance

Local, Color wheels and Vignette sliders use their visible labels. Wheel pads announce hue and saturation. Compare, Fit and 100% have no default Grade shortcuts. Double-click a value or press Enter to edit.

## December 21 — Updating Grade controls during a drag

Slider input updates the edited value, affected readouts, resets and
lane state. Tone keeps peak inputs current and draws the graph once
per frame. Compression endpoints refresh together. Film sliders update
their stock override and stage summary. Presets, stock changes and other
compound edits still reconcile the full panel. HSL keeps the source
and result rings mounted and updates their colors and range handles.
Local and global edits share that wheel. Rendering and grade values
are unchanged.

## December 21 — Tiled Grade presentation

For a stationary, full detail tiled drag, start the newest pending edit
once the preceding GPU work finishes and the frame cap allows it.
Keep the next draw offscreen until the last canvas callback. Recheck
the view and edit before replacing the displayed picture. Keep one GPU
frame in flight. Release, replacement and cancellation end the handoff.
See [the Neo replay](../../technical/performance-table.md#december-21-2026--texture-from-input-to-window-on-the-neo).

## December 21 — Global slider feedback

For individual Detail, Bloom, Vignette and Black & White slider edits
update the readout, accessible value, row, module Reset and lane indicator
immediately. Preserve typed values and full refreshes for changes affecting
multiple controls.

## December 20 — Independent Bloom startup

Bloom builds its light map on first use. Amount reuses the map.
Threshold and Radius reuse its input. Upstream edits can invalidate
either one. Steve approved sharing the exact filtered 1024 px image
with HSL Feather when Clean Grain processes Fit. Neither effect runs
until requested. Keep the same native filter and sampling positions
in Grade, Proof and export. Never resize the Fit preview to get this image.

[Neo first use and live drag](../../technical/performance-table.md#december-20-2026--shared-clean-grain-image-for-bloom-and-hsl)
cover V1-113. An absent or evicted image still requires native work.

## December 20, 2026 — Compact Grade controls (V1-111)

In Solo, finish folding the previous module before measuring the new one.
Scroll the Grade panel only when the title would be obscured or the first
controls would be below the viewport. Account for pinned rendition tabs.

Touch the tip of the home triangle to the lower edge of the rail, including
compact controls. Keep row spacing, value emphasis and module Reset. Omit passive
dots on sliders. Use a small Reset action for a deliberate Film slider
override, including a deliberate choice of the stock value. Keep room
for snap labels when Shift is held. The + beside a slider opens the
individual controls underneath. Tone exposes Center and Width and Sharpen
exposes Radius and Threshold. Corresponding disclosures share session
state across renditions and Global and Local. No disclosure edits a grade.

In Global SDR, each of the 12 rendition modules has a one-time M action
before presets and visibility. Keep its name and scope in hover and
keyboard help. Tone also fits Exposure Bands. Bloom copies HDR settings
without changing SDR bypass. Preserve the existing per-module rules for
matching and linking. The full Match HDR and selected Local adjustment
remain separate actions.

## December 20, 2026 — Vectorscope skin hue guide (V1-112)

Draw one dashed radius from neutral toward the upper left in both grades.
Use 123° counterclockwise from positive Cb, with positive Cr up. Keep the
guide legible over the trace at minimum height. It changes no samples or
image pixels. The [Resolve Colorist Guide](https://documents.blackmagicdesign.com/UserManuals/DaVinci-Resolve-20-Colorist-Guide.pdf#page=159)
describes using skin hue as a reference. The [vectorscope convention](https://fetchmedia.tools/docs/vector/vectorscope/)
informs the angle. Lighting and individual complexions vary.

## December 20, 2026 — Slider help (V1-110)

Show the same explanation on a slider and its heading after the usual
2.5 seconds. Read the current heading when help opens so changes to the
control, platform gesture or peak limit appear immediately. Preserve
control-specific warnings and the separate typing help on editable values.
Keep the channel key on the clipping preview itself.

## December 20, 2026 — Photographic Tone (V1-057)

Steve approved keeping five controls and separating white surfaces from the
delivery peak. Use a single luminance reading per input pixel in stops from
18% of the lane’s reference white. Keep Tone after Exposure Bands and before
creative controls, with the same curve after local Exposure and Contrast.
Each of the five contributions uses the original brightness. Changing Target
Peak, cropping, zooming or adding a bright object cannot move a range.
Leave Highlight Compression, clipping diagnostics and output limits intact.

- Blacks gives up to ±1.2 stops in deep shadows and fades smoothly from
  −4.5 to −1 stop. Retain the small neutral offset below ⅛ grey for black
  lift and intentional clipping.
- Shadows, Midtones and Highlights keep their existing centres and widths.
  Full positive travel gives 1.3, 1.2 and 1.2 stops at the HDR centres.
  Cap each at 0.3 times its full width in stops to keep narrow ranges safe.
  This gives 1.05 stops for the narrower default SDR Highlights.
- Whites starts at +1 stop, reaches ±1 stop at +3.25 and eases to half
  strength by +8.25. A 203-nit neutral at Whites +50 reaches about 261 nits
  before finishing. The taper limits the extra pressure on Peak Fit.
- Keep a linear slope of at least 0.1 before deliberate black crush.
  Bound the combined gain and derivative over intervals in one dimension.
  Blend toward identity only when needed. Use the same limiter for the
  histogram and waveform. All-zero Tone is an exact bypass.

Preview, CPU and GPU delivery, Proof, local fits and Match use this response.
Existing nonzero edits and presets can render differently without rewriting
the photo or recipe. Neither protected DSC00264 project uses nonzero Tone.
Check by eye on the Neo before closing V1-057.

On a neutral ramp with Peak Fit starting at 800 nits, a 1,000-nit target
and a 2,000-nit input peak, Whites from 0 to +100 previously darkened a
600-nit patch. Require the 203, 600 and 1,400-nit samples to brighten
through each quarter of positive travel for input peaks of 2,000, 3,200,
5,000 and 10,000 nits. Test the exact ceiling in delivery nits.

Five reduced Sony and Canon RAW samples included DSC05622, where the
brightest luminance was below reference white and Whites +50 still lifted
the bright areas. Peak Fit is picture dependent. The taper reduced the
largest observed drop on DSC01287 at +100 from 7 to 3 nits. About 0.0007%
of the sampled pixels darkened by more than one nit on that photo. Use
Fixed cap when a peak measured elsewhere in the picture must have no effect.

## December 19, 2026 — Grade panel and HSL selection

Solo starts off, lasts for the session and closes other disclosures when
a module opens in Global or Local. It does not bypass closed modules.
The global Tint rail reads Magenta / Green Tint in the same order as
the full gradient. Values and colour direction are unchanged. The main
SDR tab action reads Match HDR or Rematch HDR. The Local button continues
to target the selected adjustment only.

Keep sampling modes together under the wheel. Distinguish the selection
toggle from picking and reset one modified channel beside its name.
Before a channel changes colour, its selection can use the next free
GPU slot without increasing the colour pass count. Share the same
whole-frame Feather guide and visible source used by active channels.
If that optional layer cannot be admitted, keep drawing the grade.
CPU Global masks use the same 1,600 px limit while held and settled.

The one outstanding readback may finish within its gesture when more
input arrives for the same channel. Reject stale source changes and
require the latest selection on release. If a new grade is scheduled,
wait for settlement before asking for a standalone overlay draw.
Replacement or cancellation releases that wait. Check the actual mask and
the rate of visible updates separately. See the December 19 drag ledger.

## December 19, 2026 — Curves precision

The first 16 CSS pixels of ordinary point travel on each axis apply
one quarter of that distance. Further movement follows the pointer at
normal speed. Ctrl retains the existing fine adjustment. Click, keyboard,
point placement, grade values and curve interpolation are unchanged.

## December 19, 2026 — Match masked exposure changes

Whole Match translates each local grade once. The old ramp fit evaluated
the shoulder slope on values already compressed to SDR. Multiple bright
HDR samples collapsed to near-white and voted for a much weaker lift in
shadows. Weight each pair by the smaller pre-compression slope and try the
median body gain as the initial Exposure, keeping it only when loss falls.
This also gives individual Match a better starting point. A separate
local refusal logs the quality metrics and preserves the previous grade.

On a neutral shadow ramp a 1.45-stop adjustment formerly gave about
0.2–0.6 stops and now gives 1.45. The individual gradient fit passed
the same colour gates. Repeat Match to get the change. Saved recipes
do not change on open. Steve’s December 19 unsaved brush edit was
unavailable for an exact replay.

## December 18, 2026 — Standard Inpaint on texture

[V1-024](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#december-18--content-aware-inpaint).
Steve rejected the blurred circle on the petal above the insect in DSC04375
and accepted the revised spot at 100%. Steve also accepted placing and
moving repairs, Heal and Clone source selection and undo for v1.

Standard Inpaint chooses its own source. For a textured hole too large for the single donor pass, start
at the best supported boundary and match overlapping clean patches by
structure and colour. Feed their positions and pixels to the existing
seeded CPU and GPU search. Keep the smooth surface fit on gradual slopes.
When the search works at reduced size, restore the fine detail of the
matching full-size source block before the final brush blend.

Use the same saved bounds, other repair exclusions, hardness and seed.
Replaying a pre-release Standard Inpaint repair can change its appearance
in Grade, Library, Proof and export. No saved fields changed. Other Inpaint
methods, Clone and Heal keep their previous treatment. AI-assisted filling
is a possible v2 direction. It is outside v1.

## December 18 — Opening Perspective after typed edits

[V1-104](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#december-18--perspective-after-typed-edits).
When a grade change is still saving, wait for its acknowledged revision
before preparing a new Perspective base. Discard requests from a closed
draft, changed photo or different lane. An existing GPU base can still
draw immediately during a drag.

## December 18 — Preserve the look of public 1.x grades

**Steve’s decision, 2026.** Later 1.x releases must reopen valid grades
saved by earlier public 1.x releases with their original appearance.
This applies to projects and Library sidecars with the same original
photo, including virtual copies. Preserve the meaning of settings in
portable grading presets when applied to the same inputs. The original
photo remains necessary. Earlier apps must protect saves they cannot
fully understand. Pre-1.0 files stay outside the promise.

Opening, browsing, regenerating a preview, Proof and export must agree
about the saved look. Neither opening nor autosave opts a photo into
a different rendering. If a meaningful change could affect an existing
grade, explain which adjustment is affected and warn before continuing
with an edit that would change its look. Keep unrelated edits safe.
Hold changes that cannot preserve existing work until v2. The damaged
file recovery rules below still apply to damaged files.

**Proposed approach.** Treat the initial 1.0 rendering as the baseline.
When two interpretations become necessary, remember which one the
grade uses independently of the last app that saved it. Preserve that
choice across Save As, history and copies. Include it in preview and
render cache identity. Offer a comparison and an upgraded copy before
switching. A change that alters no saved look needs no upgrade prompt.

**V2 direction for review.** An optional library upgrade could convert
grades and suggest corrections for changed tools. Keep originals
recoverable, identify uncertain conversions for review and let the
user decline. No automatic corrections or library migration approved
for 1.x. See [V1-040](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#december-18--public-grade-compatibility)
for the remaining release checks.

## December 16 — Windows whole-picture SDR Match

The [headless CPU check](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#v1-019--whole-match-through-the-cpu-session)
matched all nine current loads. Worst body mean ΔE2000 was 0.8474
rounded up, below 2. One Undo restored each document. Two deliberately
unsafe fits left prior edits and history intact. Preserve November’s
three refusals. Saved Film Look and Denoise settings have loading
notices, including Ektar 100 falling back to no stock on P8060847.
Keep the page GPU search, local colour outliers and the separate
highlight review visible. No target or safety threshold changed.

## December 11, 2026 — Detail sliders: one per detail size (Steve's decision)

**Status: Texture and Clarity built for review.** Steve found Global Clarity far too
weak (+100 moves a typical pixel by about 0.017 stops). Six overlapping
controls had also built up in Detail. The target replaces them with one
slider per detail size, ordered fine to broad, in the model used by
Lightroom (Texture, Clarity, Dehaze) and darktable (local contrast).

| Slider | Job | Detail size |
| --- | --- | --- |
| Texture | Pores, fabric, foliage, fine stone grain; leaves edges and smooth areas alone | ~2–10 px |
| Clarity | Punch on surfaces and shapes: faces, rocks, clouds | ~10–100 px, fixed |
| Dehaze (later) | Haze and depth across large areas | large share of the frame |
| Sharpen (+ Radius, Threshold) | Edge crispness, in its own Sharpening subgroup | 1–3 px |

Goals shared by Texture, Clarity and Dehaze:

- **Visible strength.** +100 is obvious on a busy photo at Fit, roughly
  doubling contrast at that detail size. −100 smooths it to about flat
  without inverting contrast.
- **Brightness may rise.** Highlight Compression must handle any brightness
  the controls add, so the HDR ceiling rules still hold on every path.
- **No visible halo** at strong edges at +100, judged at 100%.
- **Noise:** not boosting noise is desirable but not a hard requirement.
  Test each control with Denoise on and off to check they work well together.
- **Realtime:** 100–200 ms drags, and preview matches export.
- **Brushes and masks:** every slider is available as a local adjustment,
  unless something technically blocks it (for example, a large
  performance cost), which must be reported to Steve.

**Build for Steve’s review.** Texture and Clarity are available in Global and
Local Detail, including brush and mask grades. Sharpen retains its radius and
threshold. The old Softness, Microcontrast and Clarity Radius are retired.
Saved values for them are ignored without converting or rewriting projects.
Dehaze is not built.

Both new controls use signed log-luminance bands and leave RGB ratios alone
before finishing. Positive Texture uses the prototype’s five- and fifteen-tap
filters at 0.865 strength. Negative Texture keeps Round 1’s compact filter.
Clarity uses four quarter-grid octaves with a continuous fourth-power range
weight at 0.87 stops. Its positive gain is 1.52 and its negative gain is 0.70.
Negative Texture lowers that smoothing gain by up to 30% where the bands
overlap. The tuning constants live in
`backend/hdr_finisher/detail_size.py` and the corresponding Detail block of
`frontend/webgpu-shaders.js`.

Automatic Peak Fit measures the same grade with only Texture and Clarity set
to zero. The actual pixels, including any brighter Detail, still go through
the output shoulder and ceiling. Manual Peak Fit is unchanged.

Tiled Grade holds amount-independent bands in the existing Detail tile cache.
Changing an earlier local invalidates later bands, because later locals read
the earlier mask result.

**Open work.** Fit and some zooms below native still grade a reduced input
without the same caching as Tiled Grade. An exact native-first match at those
sizes is open. The natural-exposure eye crop gains 1.36× band contrast at
Clarity +100 (target about 1.7×). Stone gains 1.35× and the distant sky median
does not darken. Steve can compare the review crops before further strength
tuning. Native WebGPU Grade agreed with CPU Export in both lanes on the
385 × 257 fixture with Texture and Clarity active. The brightest HDR sample
was 999.998 nits in Grade and 1000 in Export. Full-size RAW Proof with
Detail active remains open. See the [drag ledger](../../technical/briefs/realtime-drag-ledger-2026-12-04.md).

## December 5 — Windows exact CPU hue selection and Texture windows

Local hue-mask regions and CPU Texture previews keep the original frame's
filter columns on each compact grid. OpenCV's vector and scalar loops can
round differently when a window ends at a different column. Only haloed
windows use bounded full-width filter rows; whole-frame filtering and the
shader paths are unchanged. Exact mask tests cover odd origins and physical
corners. The lens-corrected Micro Grain comparison was part of the trial
retired on December 11.

## December 5, 2026 — Windows Edge Colour qualification

The Windows PC's intermittent RTX 4070 Ti result rejection is a hardware
finding. For testing, Steve's decision in AGENTS.md (092253f7) permits a
typed bad-GPU-result rejection followed by verified CPU development on
this explicitly opted-in Windows PC. The RAW drivers still enforce the
whole-photo and brightest-five-percent comparisons and delivery checks.
Missing output, compilation/validation errors and timeouts do not qualify.
Minimum Mac and unconfigured machines stay strict. Product routing and
pixels are unchanged. [Phase 6 triage](../../technical/audits/2026-12-05-pc-phase6-triage.md)

## December 5, 2026 — Denoise is a shared adjustment (Steve's decision)

Steve: "move Denoise into the global adjustment area so it's locked between
SDR and HDR." Built: one Denoise per photo, shown with the other shared
modules (RAW, Crop, Perspective) in the Global tab above the HDR grade / SDR
grade tabs, and applied to both renditions in preview, Proof and export.
Match, Rematch and Revert rendition leave it alone; Denoise presets and Paste
grade treat it as one shared group. Older grades with Denoise per rendition
open with Denoise off (no conversion before 1.0). Details:
[Denoise module](denoise.md#december-5---one-denoise-for-hdr-and-sdr-steves-decision).

## December 4, 2026 — Live scopes during drags (review branch)

Histogram, Waveform and Vectorscope can update during a slider drag. Live
Grade scopes use a smaller whole-picture sample while the picture keeps
priority. A magnified GPU view still uses the compact whole-picture estimate
without Denoise rather than substituting a crop of the viewport. The
settled distribution, native peak estimate and delivery checks keep the
existing precision. See the [drag ledger](../../technical/briefs/realtime-drag-ledger-2026-12-04.md#live-scope-follow-up--proposed-acceptance)
for measured limits and open timing work.

On December 5, the integrated Mac replay showed the settled graph within
300 ms in all 18 open-scope cases. The peak estimate can still arrive
later, and Waveform can cost picture cadence. See the
[integrated measurements](../../technical/performance-table.md#december-5-2026--integrated-grade-scopes-macbook-neo).

## December 4, 2026 — Faster Global Clarity

**Decision (Steve, December 4):** the new Clarity looks better; merged
(`7b8f8337`). Global Clarity reads a small, whole-frame
contrast field from the developed picture before Denoise, Exposure and colour
grading. Source, crop and orientation, the authored SDR base, or Radius can
replace it. Exposure, Amount and zoom reuse it. The field's edge-aware
surround avoids rims around strong boundaries and the live graded brightness
determines which midtones receive the effect. All preview and delivery routes
sample the same signed half-float field in whole-frame coordinates. Texture,
Sharpen and ordered Local Clarity keep their own behaviour. Existing grades
with nonzero Global Clarity can render differently without migration. The
reduced Fit pipeline as a whole is not asserted to match native delivery.

Do not merge before Steve judges the positive and negative Clarity crops at
`codebase/output/clarity-speed/review/index.html`. Research and measurements
are in the [drag ledger](../../technical/briefs/realtime-drag-ledger-2026-12-04.md#clarity-candidate).

## December 4, 2026 — Fast Global HSL with optional Edge Feather

**Decision (Steve, December 4).** Use Lightroom's fast colour selection as
the starting point, but retain a simple Feather where a hard colour cut
looks rough. More expensive cleanup can wait until the photos demonstrate
a need for it. Steve approved the crops on December 4; merged in `c4eac57e`.

**What changed.** Each pixel is selected independently in Oklab. Range is
the full-strength hue band and Hue softness is a smooth cubic falloff into
overlapping neighbouring hues. Add and Subtract still work. Low relative
chroma protects neutrals, and an absolute chroma fade protects faint colour
speckle in deep shadows. Edge Feather keeps its 0–64 source-pixel range. It
adds a separable blur of the colour weights on a whole-picture grid capped
at 1024 pixels across the long edge, after crop and orientation. The
stronger of native and blurred weight wins, so the coarse map cannot erase
small selected details. It adds no tile border. Zero skips the map.
Show selection shows that same combined weight and Amount in Grade.
Grow/Shrink and Edge Detail are gone. Saved Global HSL grades, including
DSC05622, can look different. The removed fields are ignored, as with Lens
Filters. Local HSL and Local Hue masks retain their visual behaviour.
Finished Library thumbnails rebuild without invalidating the source cache.

**Why not reuse an Exposure-independent selection?** Uniform linear
exposure alone preserves hue and relative chroma. But Global HSL follows the
lane's exposure, contrast, scene colour, Black & White, Tone Equalizer and
primaries, and the absolute chroma protection is signal-dependent. The
saved grade uses nonlinear upstream controls. Reusing a pre-Exposure key
would choose different colours. The compact source is reusable, and HSL
Hue/Saturation/Luminance and downstream edits do not rebuild the weights
unless a recipe becomes active or inactive.

**Adobe reference.** Classic and Camera Raw's Mixer adjusts a named hue
wherever it appears in the picture. Adobe's targeted adjustment can move
more than one colour slider, consistent with overlapping bands. Point Color
samples a colour and narrows or broadens the match in Hue, Saturation and
Luminance, with Range, Variance and a range preview. Adobe documents no
spatial Feather in the global Mixer or Point Color, and does not publish
its band curves, neutral or shadow thresholds, or exact range falloff.
The cubic rolloff and chroma ramps above are our implementation, not a claim
to reproduce Adobe's coefficients. Adobe handles chroma speckle separately
in Detail, with Color Noise Reduction, Color Detail and Smoothness.
[Lightroom Classic Color Mixer](https://helpx.adobe.com/lightroom-classic/desktop/process-and-develop-photos/color-mixer.html) ·
[Camera Raw colour tools](https://helpx.adobe.com/camera-raw/desktop/using/make-color-tonal-adjustments-camera.html) ·
[Adobe's Point Color introduction](https://blog.adobe.com/en/publish/2023/10/10/powerful-photo-editing-easier-than-ever-explore-latest-from-lightroom-adobe-max-2023) ·
[Adobe's noise controls](https://helpx.adobe.com/lightroom/desktop/edit-photos/edit-photos.html#adjust-photo-details).

**Open work.** Compare native HDR and SDR colour edges and deep shadows in
`codebase/output/hsl-lightroom/review/index.html`. Decide whether the simple
Feather is enough before adding cleanup tools. See the
[drag ledger](../../technical/briefs/realtime-drag-ledger-2026-12-04.md)
for timings and delivery checks.

## December 4, 2026 — Texture: compact band accepted; strength to revisit

**Decision (Steve, December 4).** Steve reviewed the compact Texture crops
(`codebase/output/texture-redesign/review/index.html`) and saw no difference
from the previous Texture, so he accepted the compact half-grid band
(about 7–30 px features, 11 native px of tile support instead of 76).
Built (merged December 4, `aa20773e`): this band runs for Global and Local Detail on CPU
and GPU, with no change to the slider range. Existing grades with nonzero
Texture, including Steve's DSC05622 grade, use the new band without migration.
Finished Library pictures rebuild without invalidating source development.

**Open work — Fit accuracy (pre-existing, not caused by Texture).** Native
preview and output use the compact band. The normal reduced Fit still grades a smaller source rather
than downsampling the finished native result. On the Canon RAW delivery
case, its HDR difference from either export was about 2.55 mean and 38.2
at the 99.9th percentile (limits are mean below 1 and percentile at most 3).
A native-first tiled experiment passed those limits against both exports but
took 1.29 s including readback, versus 88 ms for reduced Fit on the same
photo. That experiment is not in the live path. The old Texture on
`30783d22` gave the same gap (2.53 mean / 38.2 p99.9), so this is a
limitation of reduced Fit for strong Detail grades, tracked separately. See the
[drag ledger](../../technical/briefs/realtime-drag-ledger-2026-12-04.md).

**Open work — Steve to revisit: Texture is too subtle.** Steve: "the texture
effect is so subtle in HDRF that it almost does nothing. We probably need to
strengthen that later." Before v1.0, compare our Texture range with
Lightroom Texture / Capture One Structure / DxO Fine contrast at matching
slider values, propose a stronger scale, and show Steve crops at +30/+60/+100.
Do not change the strength without Steve's crop approval.

## December 4, 2026 — Wide HSL Feather

When all active Global HSL channels use Edge Feather 32 or higher on a
frame larger than the map, Grade uses a coverage map made from a
1024-pixel copy of the picture at the input to HSL. At wide Feather the
native guided reconstruction already reduces to low-frequency coverage.
Colour changes still apply to the original pixel. Fit, tiled Grade,
Proof, Export and Show Selection sample the map in whole-frame coordinates.
The map uses the final crop and orientation. For GPU Clean Grain the
guide reduces the native reconstruction with the selected calibration and
controls. Fit can generate the map input and its own picture from the same
native strips. CPU preview and delivery also reduce the native Clean Grain
result, rather than denoising a smaller picture to build the guide. CPU
Micro Grain first crops and orients its native Bayer reconstruction, then
reduces it for the guide shared by Grade, Show Selection and delivery. CPU
Bloom uses the same coverage as the main grade to build its light source.
Show Selection refreshes if another channel changes whether the wide map applies.
Local Hue masks, smaller Feather settings and mixed wide/narrow Global
grades retain the existing guided selection.

The HSL map can change the look very slightly where small bright or
colourful details no longer drive the selection at native resolution.
Crop review is under `codebase/output/step1-wide-maps/review`.
The rest of the wide-effect work is still open. Clarity continues to use
its existing native and reduced maps, and Halation and Texture still
use their existing filters. Tone Equalizer has no spatial halo.

## December 3, 2026 — Bloom

Bloom is a separate finishing module after Film Look and before Vignette.
It has Amount (0 by default), Threshold (50) and Radius (40), plus bypass.
A soft knee, firefly suppression and hue preservation work automatically.

The renderer takes a fixed, approximately 1024-pixel whole-photo grade
without Detail, Halation, Grain, Film Resolution, Scan Sharpening, Vignette or
output highlight compression. It builds and folds six pyramid levels. Fit,
native zoom and GPU delivery use the same frame-relative map definition,
with no extra tile halo. WebGPU holds the prefix separately from the map, so
Amount reuses both and Threshold or Radius rebuilds only the map. The HDR
delivery ceiling is still applied after Bloom.

## Follow-up from the November 13 investigation

The [investigation plan](../../technical/archive/briefs/next-version-investigation-sprint-2026-11-13.md)
finished with 12 research reports and a [proposal](../../technical/briefs/proposal-next-version-2026-11-13.md)
whose first three phases Steve approved. That closed the investigation, not
the implementation. Steve accepted Retouch on December 18 and moved the historical
Match report to [candidate testing](../PRD.md#v1-manual-testing).

## December 2: Phase 3 multiscale Detail

Phase 3 introduced matching half-scale fine and quarter-scale coarse Texture
on CPU and GPU, since superseded on the compact Texture feature branch above.
Clarity at wider radii can use a single whole-frame map per stage in magnified
Grade, so a large-radius Local does not have to rebuild the same neighbourhood
for every tile. Narrow radii and a missing Fit source keep the native map route.
In delivery, the maps come from the exact graded source, not the reduced editing
picture. Local Clarity reads its own unmasked candidate after preceding locals
and is mixed through its mask afterward.

The controls, processing order and shipping Sharpen filter, threshold and halo
fence are unchanged. Existing grades with nonzero Texture or Clarity can look
slightly different. This is a research-branch implementation, with visual
acceptance on Steve's photos still open.
[Checks and measurements](../../technical/audits/2026-12-02-mac-interactivity-audit.md#phase-3--multiscale-detail).

## December 2: Multiscale HSL candidate

The research branch uses the same selection maths for Global HSL and Local
hue masks in Grade, CPU fallback, Export and Proof. It solves the edge fit
at half resolution and applies it against native brightness, so a selection
can still follow a fine edge. Shift runs on the half grid. Feather runs on
the quarter grid up to 24 source pixels and the eighth grid above that.
The controls and their units stay the same. Existing selections can look
slightly different, including with Feather at zero.

Active Global HSL **Show selection** paints each completed readout into the
same overlay canvas. It keeps the last visible selection while a new one
arrives and does not ask the CPU for a competing mask during a native drag.
CPU and Local HSL fallback still update that canvas when their masks are ready.

## November 30: HSL Feather follows a region across colours

Global HSL and Local hue masks use colour and neutrality to decide where
the selection starts, then let Feather spread it into neighbouring pixels.
This removes holes around neutrals and excluded hues, especially in noisy
shadows. Grow and Shrink by themselves still respect those exclusions.
Existing grades with Feather enabled may look different. Zero Feather
keeps the previous behaviour. Finished Library pictures rebuild with the new
rendering version without invalidating source developments.

For an active Global HSL adjustment, **Show selection** takes its coverage
from the Grade picture's renderer, including Amount. This uses the same
selection at Fit and in zoomed tile interiors. The CPU overlay remains
available while the renderer has no matching coverage and for inactive
channels and Local HSL. It no longer replaces a matching renderer overlay.
On the noisy 42 MP Mac test, the 1600 px CPU overlay differed from rendered
coverage by 10–12 percentage points at the 95th percentile at 35–100% zoom.
The GPU overlay reads that coverage directly, then samples it for display.

## November 29: Grade reliability follow-ups

Both Grade split views have a draggable divider. The arrow keys move the
focused divider in its direction of travel. Its position carries across the
split views for the app session. Side-by-side, Proof and exports are unchanged.

Heal and Clone use the CPU by design. Grade reports a Retouch fallback only
when the renderer gives a fallback reason, such as an Inpaint attempt that
could not run on the GPU. Naming a repair, including undo or redo of its
name, keeps the same source pixels and existing mask and Denoise preparation.
A slider change made during a repair survives the repair's acknowledgement.

A clean sidecar check no longer replaces an edit made while the check was
in flight. The next check can surface the usual conflict. Grade pauses Global
edits and ignores preset replies for a session being replaced. An HDR-to-SDR Match
that has lost its photo or revision stops before another candidate and does
not retry on the CPU. Genuine failures for a current Match still fall back
and require the same certification.

## November 27: keep the denoised rendition in Compare

A lane switch keeps the already finished whole picture in the comparison
canvas when the GPU can copy it safely. Switching to SDR for Match no longer
discards the HDR picture and waits for a second, much slower CPU render of
the same grade. Two split views and two side-by-side views reuse the picture
while its source, geometry and HDR edit are unchanged. If the current frame
cannot be copied or is no longer current, Compare still renders the actual
lane-specific grade on the backend. It does not substitute an undenoised frame.

## November 27: live HSL selection and more room to feather

**Show selection** follows changes to the wheel's colour band and its
Range, Softness, and spatial edge controls using one smaller preview at a
time. It keeps up with new input without writing each drag step, and
replaces the draft with the detailed overlay after release. Colour
adjustments stay on their existing render paths.

**Range** sets the fully selected hues. **Softness** extends the fade to
neighbouring hues and is unchanged (1 to 90 degrees). **Feather** smooths
the mask across the photo, not across the colour wheel. It now sits beside
Softness and reaches 64 instead of 16 source pixels in Global HSL. Existing
settings, including zero, still give exactly the same result. The separate
Local Hue mask controls and Local HSL have not gained spatial controls.

On a straight, saturated colour boundary at native scale, the transition
from 10% to 90% coverage was 11 pixels without Feather. At minimum, middle
and maximum, old widths were 11, 15 and 24 pixels. New widths are 11, 42
and 82 pixels. On a uniform hue 40 degrees from the centre of a
15-degree half-width band, minimum, middle and maximum Softness gave
0%, 43% and 81% coverage. They address different things. The optional names
**Hue softness** and **Edge feather** await Steve's decision.

## November 27: make Tone sliders peers

Steve approved full-width peer sliders in Global HDR and SDR Tone and in
Local Light. Only Center and Width are subordinate. Shadows, Midtones and
Highlights each have a quiet Range disclosure with a live EV summary, a changed
dot and the existing histogram range preview. The disclosure starts closed and
is shared per zone across both renditions and Global/Local for the session.
Opening it does not edit the grade or save anything into a project or preset.
Slider values, defaults, resets, undo and Match are unchanged.

## November 27: one scale for HDR and SDR Curves

Steve approved the same settings across both renditions and gentler tonal
changes. All four global and local curves use the same scene-relative ACEScg
scale. A 5% change in graph height is about 0.55 stop at middle grey and about
half a stop near reference white and above. December 19 supersedes the
original direct pointer movement for small drags. HDR labels use the project reference white. SDR marks its white and
leaves the shaded headroom editable. Curves do not clip that headroom.

Whole-photo Match, local Match and Match HDR curves copy the HDR points
unchanged. The fit does not author curves, and the local tone fit does not
count an HDR curve twice. Saved non-neutral curves use the new interpretation
with no migration. Film Look, Grain, Halation, Vignette and Tone keep their
previous transfer or pivot.

Windows qualification used the eight saved test copies with an in-memory
S-luma curve and teal–orange RGB curves, plus WCFA0332's existing HDR Luma
curve. All 17 fits copied the points exactly. Sixteen stayed at or below the
body mean ΔE 2000 target of 2. P1011900 with S-luma measured 2.52 and stayed
Needs review. The acceptance gates are unchanged. The small local review is
at `codebase/output/review/shared-curves/index.html`. See the [completed Curves brief](../../technical/archive/briefs/shared-curves-2026-11-27.md).

## November 27: SDR exposure comp and Match

Steve approved a separate **SDR exposure comp** slider below Exposure. In
generated, authored and linked SDR it changes the finished picture after Film
Look and Vignette, before Highlight Compression and the final gamut map.
Zero EV leaves the SDR untouched. It remains active when Tone is bypassed.
Whole-picture Match HDR and Match HDR tone keep Exposure at the effective HDR Exposure
and fit this separate output gain to the brighter SDR Match target. Contrast,
Exposure Bands and Highlight Compression remain editable. Match acceptance
guards and the saved adjustment schema did not change.

## November 27: SDR Match aims for brighter main tones

Steve approved a roughly one-stop increase to the Match target: "1 stop
following textbook convention sounds right. Just like in HDR, I expect
myself and other users to spend time tuning highlights if anything. The
main tones should be as similar as possible after the button-press."

Match uses 0.985 linear placement at HDR reference white before a smooth
shoulder starting at 0.75. The body/shoulder split follows the new target.
Generated SDR placement, existing saved grades, and Match safety thresholds
are unchanged. Highlight appearance remains open for Steve's visual review.

**PC qualification remains open.** The new target improved main-tone
brightness on committed fits, but the 2 Delta E 2000 body target was not
met on all photos. Three of the nine refused at the unchanged guards,
including _DSC7970, rather than replacing their SDR grades. Alternate
Highlight Compression starting points and stronger safety weighting did not
recover the refused samples in diagnostic trials. No new colour controls or
rendering changes were added to force a pass.

## November 27: SDR Match fits the picture

Steve approved fitting Exposure first, Contrast only when HDR uses it, five
gentle Exposure Bands points and a fitted Highlight Compression Start. Match
chooses between Soft Ceiling and Peak Fit. The five SDR Tone zone strengths stay
neutral. No residual RGB curves or colour-slider corrections are authored.
This fit initially kept the old target. Highlight output rendering and Match acceptance gates stay unchanged.

HSL and Curves have one-shot copy actions. Tone and Highlight Compression
have one-shot fitting actions that preserve the other SDR modules. Each is
one Undo step. The shared-curves decision above extends verbatim copying to
whole-photo and local Match. Steve's visual review of highlights is open.

PC qualification used the eight saved grades in the brief. All eight committed
and met the body mean Delta E 2000 limit of 2 (range 0.036?1.450), with both the
flower and the black-and-white photo marked matched. Fireworks and DSC07654
still show Needs review at the existing gates. No synthetic RGB curve was
introduced. See the [performance row](../../technical/performance-table.md#november-27--windows-sdr-match-picture-fit)
and the local Target / Old / New review.

## November 26: wider Vignette Midpoint

Midpoint now covers 0?200% on both slider and typed value. The start radius is
`0.15 + 1.40 * midpoint / 100`, in units of half the shorter frame dimension.
At default centre, Roundness and Scale, 100% reaches near the corners of a 3:2
frame; 200% extends beyond them. Feather keeps its existing width. CPU rendering,
GPU preview/delivery and the on-image outline use the same radius.

Steve explicitly requested preservation of saved edits for this change.
The nested Vignette recipe carries `midpoint_scale_version: 2`; unmarked saved
recipes load with Midpoint divided by two (old 100 becomes 50), exactly retaining
the previous radius. This applies wherever that recipe loads: sidecars, projects,
presets and copied grades. Repeated save/load does not divide again. The default
is now 25%, retaining the previous default appearance. Fractional values survive.
The containing project/sidecar schema versions stay unchanged: the version belongs
to the shared Vignette recipe. Older apps reject the new field under their strict
schema, or their saved-grade recovery may offer to omit it; omitting it would
interpret the smaller number on the old scale and change the look. Keep an
original copy when going back to an older app; new saves are not backwards compatible.

Focused checks: legacy-pixel equality and round trips, expanded radius, typed
limits and outline geometry; hardware preview and CPU/GPU PNG delivery use
finished SDR Delta E 2000 mean ? 1 and p99.9 ? 2 (below/near visible differences).
No existing parity tolerance is changed.
Targeted Python and Node checks passed. The locked PC hardware check passed
at 100% and 200% in both editing lanes and for actual CPU/GPU PNG exports;
finished SDR mean Delta E 2000 stayed below 0.001, p99.9 was zero.
Old saved-recipe rendering remained byte-exact against the previous equation.

## November 26: repair name edits under memory pressure

Renaming a saved repair, including undo and redo of its name, reuses the
published native pixels before checking memory for a new frame. Pixel-changing
repair edits still pass the existing memory admission check. Regression tests
cover all three name-edit operations with no memory available above the reserve.

## November 26: native CPU Retouch preview under memory pressure

The repair edit was already saved when the Mac refused the next 24 MP
preview. It was charging the whole-frame render cost even when the viewer
requested strips. When the full-frame render does not fit, an untransformed
native picture with a supported grade can now use the existing strip
renderer, including when the viewer requests it directly. It packs the
same RGBA pixels in bands and keeps the same host reserve when checking
inputs, output and scratch. Unsupported grades or a second memory
refusal still retain the last good picture.

## November 26: deleting a Retouch spot in Grade

Removing a saved spot restores original native pixels and composites any
surviving overlapping repairs in saved order. Inpaint isn't rerun for
unrelated spots. The edit passes the changed native footprints to preview
publication. Warm Fit levels reuse filtered pixels outside those footprints
and their filter margins. The viewer patches the affected part of the
displayed Fit texture rather than uploading the whole texture again. Peak
evidence is rescanned only for intersecting cells when already cached.
Cold or large edits can still use the full resize. No new cache, saved field,
memory allowance or repair algorithm was introduced.

The latency driver deletes saved Inpaint spots. It does not measure creating
or retrying a repair. The November 24 Heal/Clone CPU change (`62d79a99` on
`feat/denoise-v1`) explicitly retained the Inpaint GPU route with CPU fallback
and is not in this branch. Both final locked Mac runs passed the one-second
guard at 100% and Fit. See the performance table for the matched measurements.

## November 26: exact Retouch GPU input comparison

The GPU kernel driver now independently builds one packet through the production
bounded reader and one directly from the frozen whole photo. It checks exact
metadata and packet bytes, then compares the resulting pixels and donor centres
bit for bit using the same production shader. The old test injected a
whole-photo addressing branch into one shader, causing Metal to round 11 Donor
Texture channels and 193 native Original Texture channels differently despite
identical source bytes and donor centres. All seven cases pass twice on the
minimum Mac. The production repair computation and comparison limit did not change.

## November 24, 2026: Saved Heal and Clone replay

Heal and Clone use the float64 CPU solver for saved and visible repairs in
Library, Grade, Proof and export. Independent repairs can solve across the
available cores from the original source. The app composites them in saved
order so overlaps and donor locations keep their meaning. Inpaint still
attempts the GPU with the existing CPU fallback. Expected Heal and Clone CPU
work is recorded as the renderer in diagnostics. Only an actual fallback
shows the fallback notice.

## November 19, 2026: Signed channels in SDR output

The final SDR gamut mapping eases negative channels into display black at
any brightness before calculating perceptual hue. The same rule covers dark
sensor noise and saturated midtones such as fire-lit skin. Legal colours
pass through unchanged. Pixels above SDR white still use the highlight
projection, now calculated from the prepared colour. Grade, Proof and export
share the rule on CPU and GPU. RAW retains signed editing data and HDR uses
its existing path. Finished SDR Library thumbnails and screen previews get a
new cache identity. Previously built SDR screen previews can be rebuilt when
the originals are available.

## November 19, 2026: Denoise zoom and delivery memory

Start with the [Denoise module PRD](denoise.md) for current behaviour, decisions, trial history and open work.

Native Denoise zoom draws a sharp patch over a display-sized picture of
the whole photo. During a drag or Navigate jump, newly exposed areas show
the softer picture immediately. A completed patch takes over only if it
covers the current view. Both layers use the same geometry and rendition.
The last complete picture stays on screen until its replacement is ready,
including while the softer layer is refreshed after a grade change. Both
Grain layers share highlight measurements from the same native preparation,
so rebuilding the softer layer cannot trigger another measurement and redraw.
JPEG Ultra HDR can use the existing bounded CPU grade when its GPU delivery would
exceed the memory ceiling and the graph supports strips. JPEG Ultra HDR
input packing and decoded peak verification work in rows. The wait and
memory results, including any remaining overages, are in the
[performance table](../../technical/performance-table.md).

Warm native zoom and the isolated full-size Standard export of the Sony
passed the 4 GB gate. Sony Standard full-size Proof still exceeds the gate
while building its decoded reference views. Fine and Clean Sony delivery
needs a fresh-profile check after the full-size Proof memory work, and Canon
Standard delivery needs rechecking with the final GPU admission estimate.

Fine-to-Clean Grain now reuses the native Fine Grain pixels for the same
source, geometry, noise fit and base controls. The 110% switch took 2.63 s on
the Canon and 5.05 s on the Sony, from 13.54 s and 32.96 s. Changing a base
control still prepares fresh pixels. The app publishes the Clean Grain
result when the colour pass completes.

Grade measures Grain noise from the native source on the first render,
including when the photo opens at Fit. If an edit replaces the preparation,
Grade keeps the last complete picture while it requests the current one.

The four-photo comparison covers 54 fixed crops across all three methods.
The finished CPU crops from the Standard and Fine Grain preparations were
identical to the reference. Clean Grain's largest crop mean and p99 were
0.00037 and 0.0051 for SDR ΔE 2000, and 0.00112 and 0.0169 for HDR ΔE ITP.
Every marked count held. Clean Grain retained 13 colour spots and 1 pit on
the Canon, 22 and 2 on the Sony, and 13 and 4 on the portrait.

### Whole-photo GPU preparation estimate

The trial stopped at the estimate. The candidate would reduce grain energy
across the whole photo, then filter tiles and read back their finished
pixels to the native scratch file. Clean Grain would add colour cleanup on
the same native grid. The existing 110% Fine Grain writer held its lock for
6.17 s Canon and 19.47 s Sony. It could overlap GPU filtering, but it starts
after the grain fit and still has to finish before the final draw.

Using Standard's measured whole-image GPU draw of 0.55 s Canon and 1.72 s
Sony as a planning proxy for the fit pass, and the observed 0.57 s and
0.81 s from the end of preparation to the final frame, makes the estimate
with the current writer **7.5–9 s Canon and 22–26 s Sony**. The Sony write
time alone exceeds the 17 s goal. For cold Clean Grain the corresponding
estimate is **8.5–12 s Canon and 22–29 s Sony**. Its 110% baseline spent
7.46 s and 18.99 s in the locked writer. The range allows for the GPU colour
pass to overlap writing once the global fit is ready.

A native input and prepared output on the GPU at once would add about
0.58 GB Canon or 1.36 GB Sony. Bounded tiles would need an estimated
0.12–0.20 GB of additional GPU scratch, transfers and readback on this
unified-memory Mac. These are projections, with measured native scratch
writing as the limiting step.

## November 19, 2026: Denoise speed baseline and acceptance

The Denoise reference covers Standard, Fine Grain and Clean Grain at
defaults, with Even out harsh specks ×2.5. It uses the fixed railing-light
RAW `DSC01212.ARW`, the Canon `IMG_0790.CR2`, the Sony `_DSC7970.ARW` and the
marked portrait `DSC05622.ARW`. The review page uses the fixed areas and
1:1 Retina SDR crops. The downloadable native crop arrays include
scene-linear ACEScg, finished linear SDR and finished BT.2020 HDR in nits.
The MacBook Neo waits and timing conditions are in the [performance table](../../technical/performance-table.md).

Future speed changes must match these reference crops with finished SDR
ΔE 2000 and HDR ΔE ITP mean < 1 and p99 < 3. The marked colour and pit counts
must hold for each method and photo. The usual Proof/export agreement and
the exact pre-encode HDR target still apply. The 4 GB whole-app ceiling on
the MacBook Neo remains the first item for the speed work.

### Proposed speed work in order

These ranges are projections from the [MacBook waits](../../technical/performance-table.md).
Repeat the same action with the same zoom, source and method before taking
a speed claim.

1. **Keep zoom and delivery inside 4 GB.** Drop textures tied to the old
   zoom dimensions before loading the next ones. Keep the last complete
   picture visible through the change and use a drawing surface sized to
   the display. At 42 MP a single full-size RGBA16F surface is about 339 MB.
   The corresponding display-sized surface is at most 36 MB on this Mac.
   The Sony Fine Grain zoom-out reached 4.87 GB, so releasing the surface
   alone covers only part of the 0.87 GB excess. Check live and retiring
   source buffers and the retained tiles together. Budget separately for
   native delivery, where the Sony Standard CPU fallback reached 6.82 GB.
   With the same region read, Fine Grain zoom-out would still take about
   **1.1–1.3 s Canon / 3.1–3.4 s Sony**. Retiring a texture too early could
   briefly show an old frame or leave an area blank.
2. **Reuse Fine Grain pixels when switching to Clean Grain.** The same
   grain fit is already reused. Reuse the resolved RGB for the same source,
   controls and geometry too, then calculate the colour correction from
   those native pixels. Publish the new result only when complete and stay
   inside the existing scratch allowance. The observed 110% switch was
   13.54 s Canon / 32.96 s Sony. Removing repeated wavelet work and allowing
   time to read the saved tiles projects **6–8 s Canon / 13–17 s Sony**.
   Stale RGB or missing neighbours could change grain or create seams.
3. **Compute each wavelet core once on a fresh preparation.** Fine Grain
   currently pays for the downstream colour margin. Clean Grain can share
   finished pixels across adjacent colour tiles. Preserve the filter reads
   across every boundary. On the Fine Grain 110% preparation, roughly 28%
   less wavelet tile work projects **12–13 s Canon / 28–30 s Sony** from
   14.40 / 34.06 s. The risk is rounding differences at seams or a shift in
   fine grain.
4. **Reuse already drawn Fit pixels on warm zoom-out.** Reading the
   correction took about 1.05 s on the Canon and 3.09 s on the Sony during
   the Fine Grain zoom-out. Reuse a Fit result for the unchanged recipe
   within the existing allowances when one is ready. Project **0.3–0.8 s
   Canon / 0.6–1.3 s Sony** on that warm action. A changed zoom target or
   grade could pick stale pixels. Compare both native and Fit results.

The 110% correction uploads used about 0.04–0.05 s of submission time. The
CPU filter work is the larger opportunity. Reassess a new GPU filter route
after the CPU changes and the memory fix. To justify it against this Fine
Grain 110% baseline, the whole wait would need to land near 7 s on the Canon
and 17 s on the Sony. A GPU port adds CPU/GPU parity and unified-memory risk.

## November 19, 2026: Clean Grain app-test follow-up

Steve requested halo and colour protection after testing Clean Grain. Small
is the new default. Clean Grain pulls less broadly around bright lights
and large colour differences, with a narrow pass for edge fringes. Dark
Specks is removed. The one isolation trial required a dark centre to have
brighter samples on every side and brought 7 of 12 Canon pits and 4 of 5
Sony pits to grain level. The three sampled Canon and Sony shadow groups,
plus the Sony shirt, were within the proposed colour tolerance. The Canon
pit count missed the required 10, so the slider and preparation were removed.
Previously saved Clean Grain grades using Dark Specks lose that correction.

Both experimental methods had been fitting the source at the current
preview size. At Fit, Clean Grain's native-pixel reaches covered several
times as much of the scene. The renderer now reuses one prepared native
result from disk across zoom and pan. The existing Grade memory limit and
full-size disk allowance apply. Fit versus native and real MacBook waits
are recorded with the associated checks. The Sony zoom-out still sampled
above the 4 GB whole-app ceiling. See the [performance table](../../technical/performance-table.md).

Fine Grain's colour gains match Standard's. Its changed brightness gain can
make the existing colour more conspicuous when the scene is mapped to the
screen. In Steve's aligned screenshots the planter rim increased from
13.5 to 14.5 display code values in red-minus-blue contrast, while its peak
brightness gradient fell from 24.4 to 22.3 codes per screenshot pixel.
The screenshots show a planter, while the approved IMG_0790.CR2 fixture is
the fire-dancer photo. The planter measurements therefore use the supplied
screenshots. An edge-aware brightness gain could preserve Standard's
brightness behaviour on steep edges. Fine Grain's filter is unchanged.

On the round 5 mark set, Small at 100% brought **11/28 Canon** and
**22/24 Sony** colour marks to grain level. Canon's target was 20. Six
Canon colour marks rendered black from negative scene luminance. A
colour-only correction cannot lift their centres. The same fixed SDR
views gave these ΔE 2000 readings against Fine Grain.

| Area | Mean | p95 |
| --- | ---: | ---: |
| Canon highlight rings, pooled | 0.083 | 0.392 |
| Sony highlight rings, pooled | 0.204 | 1.091 |
| Canon flame | 0.243 | 1.293 |
| Canon centre face | 0.407 | 2.243 |
| Canon left face and hair | 0.474 | 2.938 |
| Canon grass skirt | 0.615 | 3.214 |
| Sony eye and lashes | 0.506 | 2.161 |
| Sony hair | 0.806 | 2.948 |
| Sony ear | 0.389 | 1.710 |

All 20 Canon rings and 19 of 20 Sony rings meet the per-ring mean <1 and
p95 <3 limits. The Canon skirt misses the detail tail limit. The actual
planter's after-fix result still needs the source photo. Colour acceptance
remains open under the [follow-up brief](../../technical/briefs/denoise-clean-grain-fixes-2026-11-19.md).

## November 19, 2026: experimental Fine Grain and Clean Grain

Steve chose to add Fine Grain and Clean Grain next to Standard for hands-on
testing. Fine Grain uses the 18-pixel brightness-grain match from round 4.
Clean Grain defaults to the round 5 combination of large colour splotch cleanup
and nearby dark-pit repair. All three share the noise model and the eight
existing controls. Method and added controls belong to the same saved settings,
copy/paste and presets. Standard stays the default for new and existing grades.

Steve approved a whole-photo grain fit before preview and a preparation wait
shown in the status line. Color Splotches and Dark Specks blend live after
preparation. Grain Evenness prepares again after release when needed. Grade and
Show Noise use WebGPU, as they do for Standard. Proof and export retain their CPU
fallback at the existing perceptual tolerance. Signed RAW and Pixel cleanup
stay in place. The guide recommends Even out harsh specks at ×2.5 for RAWs.
The experiment exposes the observed coloured rims and softer faces, lashes
and fine hair. Steve's visual acceptance and any decision to ship remain open.
The AI method stays deferred to v2.

The two default experimental CPU results match the research rows exactly on
the full signed 18 MP Canon and 42 MP Sony inputs. The MacBook Neo timings are
in the [performance table](../../technical/performance-table.md). The
three-fixture synthetic GPU measurement comparison passes all 36 finished
comparisons. The full measurement corpus still needs a noise-free linear
EXR render at least 540×540 in HDR Test Images.

## November 17, 2026: informative Denoise measurement (Steve's decision)

Steve approved excluding uninformative brightness bins **and** quiet calibration
blocks together, as recommended by the
[dark-noise report](../../technical/research/denoise-v1-2026-11-16/dark-noise-strength.md).
Clipped, featureless flame/lamp/sky areas no longer falsely report nearly zero
noise beside noisy shadows. CPU and GPU share eligibility thresholds and a
scaled nonnegative variance fit, with the complete previous-estimator fallback
when too little informative evidence remains. Measurement revision
`adaptive-measure-informative-v3` prevents old models from being reused.

`adaptive-atrous-v1`, reconstruction, controls and D1 defaults remain unchanged.
Existing saved grades with Denoise enabled may clean noisy shadows differently,
including flame/highlight test fixtures and any such test projects; saved slider
values do not change. No old-project compatibility route is added. Ordinary
fixture models remain within 0.1%; fast CPU/host-fit checks do not establish GPU
finished-pixel parity. GPU validation remains open below; this is not a claim
that all signed dark-shadow pits or demosaic specks are solved.

Combined validation on November 17 found and fixed a GPU histogram boundary
error: a constant clipped plateau could absorb the adjacent shadow bin before
that bin was excluded. Exact plateau boundaries now retain those shadow
observations, within the existing histogram and budget. Measurement identity
advances to `adaptive-measure-informative-v4`. The three generated real-GPU
cases pass all 12 finished-pixel comparisons; full-corpus qualification still
needs the missing noise-free EXR. The algorithm, controls and limits stay fixed.

Final fast checks on the 8 GB MacBook under the shared lock: Node **1,101 pass,
one skip, zero failures**; Python **4,105 pass, 155 skips, one xpass, zero
failures**, with the existing Starlette/httpx deprecation warning. The two
research flame expectations now require agreement with shipping instead of
stronger cleaning than shipping; no tolerance was loosened. The protected
`DSC00264-four-masks.hdrfinisher`, `DSC00264-fifty-locals.hdrfinisher` and
`DSC00950.hdrfinisher` all have Denoise off in both lanes, so this measurement
fix does not change their saved appearance unless Denoise is enabled. Their
files were read only and were not rewritten.

## November 17: signed RAW scene inputs; no Denoise algorithm change

Steve's signed-development decision preserves below-black Bayer readings through
source Denoise/model setup, HDR/generated-SDR exposure and local grading. Local
zero-contrast exposure is an exact signed multiplication; local-stack, active
Detail and vignette no longer floor working RGB incidentally. Statistical/log
guides stay positive; negative Blacks deliberately crushes to zero. Authored SDR
keeps its independent decoder contract. The adaptive algorithm and approved D1
controls stay unchanged; only the signed-source model identity advances.

Saved sliders stay unchanged, while rebuilt RAW shadows/Film/local grades and
Match inputs can change. This is not an invisible bug fix or a speck-cleanup
claim. CPU result-based identity, ±6 EV, signed stage and exact-cap cases are
covered; real GPU/Denoise/Library/Proof/export qualification remains open under
the slow-validation approval gate. X-Trans signed demosaicing remains open.

## November 17: residual-noise cleanup trial (research only)

Committed CPU research adapters `994152ca` / `f8f6e22b` retain current Denoise
and its approved D1 defaults. Four classical outlier/chroma variants were
measured; the conservative surrounding-brightness version gains only .062 dB
on held-out scene-weighted pairs, still loses fine text and leaves the Canon
ringed shadow specks. It is **not selected for shipping** as Denoise
(Experimental). No requirement, tolerance, model dependency, cache allowance
or production rendering changed. Native Mac research costs and the proposed
GPU/CPU path are in
[speck-cleanup.md](../../technical/research/denoise-v1-2026-11-16/speck-cleanup.md).
The harness gains explicit lifted-shadow residual tails and twelve fixed
review rows with an experimental column; D2 and the wider trial remain open.

## November 17, 2026: Denoise shipping defaults (Steve's decision D1)

Steve approved Amount 0.75, Color Noise 0.75 and Detail Recovery 0.5 for
`adaptive-atrous-v1`, from the November 16 quality trial. Luminance and all
four noise-size controls stay at 0.5; Denoise starts off. Backend, frontend,
GPU fallback, new-photo/project values, the Default preset, group reset and
double-click reset use these values. Saved grades and user presets keep their
explicit values; there is no migration or change to the algorithm or tolerances.
The December 1 decision supersedes the Amount default for Clean Grain only.
New grades and resets now start at 60%. See the [Denoise module](denoise.md).
The CPU research shipping-default adapter follows the document model; earlier
research measurements remain historical results with their recorded controls.
D2 and the remaining quality-trial work stay open in
[the brief](../../technical/briefs/denoise-v1-quality-trial-2026-11-16.md).

## November 16: Denoise quality-trial measurement harness

Phase 1 CPU-only research tooling is committed in `da0d5ace`: bounded Bayer
and ACEScg inputs, provisional per-camera noise fits, deterministic targets,
off/current-Denoise adapters, contract measurements and a small static review.
The app's Denoise and controls are unchanged. Baseline shows substantial noise
reduction but loss of high-ISO edge/detail; no replacement is selected or
approved, and no proposed tolerance is relaxed. Calibration remains limited
by single noisy frames and missing clean/dark pairs. See
[the baseline](../../technical/research/denoise-v1-2026-11-16/harness-baseline.md)
and [the active brief](../../technical/briefs/denoise-v1-quality-trial-2026-11-16.md).
Phase 2 RawNIND linear/Bayer research adapters and strength comparisons are
recorded in [the prototype report](../../technical/research/denoise-v1-2026-11-16/rawnind-prototype.md).
Neither qualifies: linear improves high-ISO noise but fails low-ISO fidelity,
detail/halo and HDR/exposure safeguards; Bayer changes clean fine detail and
uses an explicit AHD fallback on out-of-domain real sensor inputs. The separate
unclipped Bayer native timings are experimental extrapolation, not qualification.
The later November 16 verification supersedes those Bayer measurements: its
research adapter now clips normalised sensor input as upstream does and anchors
global gain to AHD camera RGB. All eight real crops now use neural inference;
full strength improves ISO 6400/25600 fidelity but still fails low ISO,
detail/halo/colour and real-structure requirements. The pinned upstream
reference also changes clean fabric/text. Earlier native Bayer timings do not
include the revised AHD anchor pass. No shipping replacement is selected.
The current Denoise remains unchanged; classical comparison and Steve's visual
decision remain open. No tolerance, cache allowance or shipping dependency changes.

Committed research tooling `20f2224a` adds an explicitly CC0 RawNIND noisy/clean
subset, with documented held-out versus seen-by-RawNIND labels and crop-only
registration/exposure matching. The [public-pairs results](../../technical/research/denoise-v1-2026-11-16/public-pairs.md)
score 52 crops / 11 scenes / four cameras; four held-out scenes survive input
screens. All candidates above ISO 6400 are excluded, not qualified. Default
Denoise reduces real noise; tuning trades edge/detail for small aggregate
fidelity gains. This addresses a research-input gap, not laboratory calibration
or a shipping denoiser decision. Current defaults and quality limits stay fixed.

## November 16: safe linked SDR built and scoped qualification

Whole-photo Match now tries the trial's body/colour-best output tail, then
requires all existing acceptance checks; linked ordering alone uses Steve's
approved target-relative rule below. Failure runs the unchanged independent
fitter and retains a short reason. The SDR panel shows Linked to HDR, Unlink,
and an explicit post-Film SDR output exposure. HDR creative edits flow live;
SDR pre-Film edits return to ordinary independent rendering. HDR locals run
once before Film; editing an SDR local unlinks in that same Undo transaction.
Refused/no-op Local Match keeps the link; whole Match retains N4 consent.

CPU reference, direct/tiled WebGPU stage selection and saved opt-in fields
are implemented. No migration or default link: only photos re-Matched by the
user and accepted as linked change SDR rendering. HDR remains unchanged;
the protected DSC00950 and saved DSC00264 projects are not reinterpreted.
Scoped Mac qualification: Node 1,091 pass / one skip; Python 3,875 pass /
144 skips / one xpass. All 24 linked preview/direct/tiled finished-float cases
pass across all four SDR HC modes and late exposure, with grain, lens,
halation, Detail and overlapping/hue HDR locals (worst
mean 0.054 / P99.9 0.168 Delta E00). Real linked Match, live HDR changes,
visible link/unlink, global/local edits, Undo/Redo and N4 confirmation pass.
Linked GPU/CPU export and reduced/full Proof identity pass; HDR finished
inputs remain unchanged. Existing SDR Film stock (33), tiled grain, gamut,
local Detail, delivery smoke/repeat/CPU, Proof size and all-codec ceiling
checks pass. The older Match GPU driver still stops at its pre-existing
fixture preparation failure, before Match. Library viewport 9/9 passes.

The 49-case trial corpus now gives **34 linked / 15 fallback**, versus
**23 / 26** with the old absolute ordering rule. Of the 35 RAW/look cases,
**29 link / 6 fall back**. Fallback retains two matched, ten needs-review and
three refused chart fits; no refused fit is counted as a valid colour result.
Linked chart bright hue/stop P95 is <=0.660 Delta E00; linked RAW highlight
P95 is 0.015–1.705. Accepted fallback RAW highlights remain 7.734–8.930.
These are residuals against the same Match target, not direct HDR/SDR equality.

Controlled 24 MP Film-on Fit slider waits on the Neo: linked median
66.6→65.3 ms (normal noise); independent 104.9→82.7 ms, with overlapping wide
sample ranges. This does not prove a general fix for Steve's slow real-photo
case. See the performance table and report section 10.

**Open qualification:** Steve's visual review; the older browser-Match fixture;
full-native RAW × all-stock/lens/grain coverage and the remaining release
selection listed in report section 10. No full release or native five-RAW
matrix qualification is claimed from the bounded trial.

## Earlier November 16 checkpoint: linked SDR remained blocked (history)

Steve's option B is accepted but not exposed. The tail-acceptance checkpoint
reproduces the equal-input trial's 49 body passes but only 30 ordering and
35 white-growth passes. A bounded 28,560-candidate chart search finds no
general simple tail retaining the bright-colour improvement with the unchanged
safeguards (only Velvia 100% passes in each chart). This is not an impossibility
proof or a completed link implementation. No Grade control, Match action,
recipe, local grade, renderer or tooltip changes. HDR and saved-project output
are unchanged by this attempt; GPU/delivery and whole-slider speed work remain
pending an accepted tail. [Full checkpoint and proposed local contract](../../technical/reports/film-look-equal-input-trial-2026-11-16.md#9-option-b-implementation-checkpoint-no-shipping-change).

## November 16: Grade panel order and Peak placement

Steve approved this presentation-only order in both HDR and SDR: Highlight
Compression → Tone → Exposure Bands → Curves → Color sliders → HSL → Color
wheels → Black & White → Detail → Film Look → Vignette. RAW highlight recovery,
Denoise, Crop & Rotate and Perspective remain above these sections. Shared
sections move as the same live controls between lanes; folding, presets,
bypass, reset, modified state, keyboard navigation and section scrolling retain
their existing behaviour. This is not a change to processing order.

Highlight Compression keeps its normal module header. HDR **Peak** (the existing
delivery target) comes first in every mode, then Mode, applicable controls, the
graph and Advanced highlight controls. SDR begins with the fixed line **Peak:
SDR white (100%)**. When a known current/primary display peak is below the HDR
target, an advisory below Peak explains the display limitation. **Use this
display** changes the target only on click, rounded to the ordinary slider step
and clamped to its range, in one undoable edit. Unknown telemetry or a target
that fits produces no note. Opening the panel, changing lanes or refreshing
telemetry never changes the target. Recipes, saved-file formats, defaults and
rendered output are unchanged.

Verification: the fast suites pass (1,086 JavaScript checks, one skipped;
3,802 Python checks, 144 skipped, one expected failure now passing). The focused
`tests/grade-panel-order.js` Electron driver opens both lanes and checks the
actual module order, mode visibility, shared folding/preset ownership, reset,
bypass, focus order, sticky chrome and one-step display-target Undo/Redo. Its
128×64 finished GPU picture readbacks are exactly equal with the previous and
new panel ordering in both lanes. No rendering, recipe-definition or saved-file
code changed. The 90-second Library viewport check shows all nine visible
photos without errors. Review captures at 1408×794 live under
`codebase/output/review/panel-order/`; the display-note capture uses deliberately
supplied 613-nit telemetry, not a claim about this Mac's measured display.

## November 16: visible photo sampling mode

HSL Pick/Add/Subtract and Local hue/luminance range tools show a pipette over
the photo, using the existing picker and gizmo state. The vector cursor uses
opposing theme inks and a tip hotspot, including on Retina displays. HSL keeps
its existing repeated-pick behaviour until Stop picking or Escape. Local range
Escape cancels sampling and hides its gizmo; Show gizmo arms it again. Mode,
session, lane and workflow changes clear the relevant picker. There is no
white-balance eyedropper in the current app.

December 2: the pipette stays visible over the photo at magnified zoom,
including regional Clean Grain and Micro Grain previews. The surrounding
mat and Navigator keep their own cursors and interactions.

December 4: closing or bypassing Global or Local HSL ends its picker, drops
any pending sample, and restores the normal photo cursor unless a separate
Local Hue or Luma gizmo is still armed. Reopening or re-enabling HSL does not
resume picking. Bypassed Local masks cannot sample or apply a pending result.

## November 16: Start HDR from SDR (N5 / X2) not enabled

An unexposed research fitter copies known SDR creative settings into ordinary
HDR controls, translates wheel tint vectors in the reverse direction, captures
the finished SDR target (including an authored base), and fits ten visible
tone/colour controls in a physical, reference-white-aware comparison space.
It preserves masks, SDR and the existing HDR peak. A bypassed HC seeds Fixed
cap at 80% of that peak; an enabled mode/settings are retained. Film renders
normally once in HDR; no inverse forward-shoulder attenuation is used.

**This is not a built user action.** Eleven of twelve synthetic/five-RAW
Film-off/Portra cases fail the frozen body/family gates. No button, mutation
endpoint, feature flag, confirmation or eligibility flow exposes the fitter.
The normal application cannot call it, and saved grades/output are unchanged.
The bounded delivery check passes ceilings, not colour equivalence. Existing
document-swap Undo was checked; an X2-specific Undo action remains unbuilt.
See the [N5 research report](../../technical/reports/n5-start-hdr-2026-11-16.md).
M1/M1d are still not solved.

## November 16: local Match SDR (N4 / X1)

On the SDR side of a selected local adjustment, **Match SDR** names its
parent and fits that adjustment's HDR **change**, not the whole photo's look.
A selected sub-mask still acts on its parent; there is no bulk local action.
The explanation is “Matches this adjustment only. Global grade and mask stay
unchanged.” SDR global grading and every other local stay independent.

The bounded real-renderer fit replaces only that parent's SDR local grade.
It includes overlapping locals, Film Look, final compression/cap and gamut
mapping, copies Detail without optimising it, and writes no hidden curve
correction. Masks, IDs, order, shared opacity and the HDR grade are unchanged.
One Undo restores the previous SDR local. Repeating the action calculates a
fresh replacement, never an additional correction. Relevant later edits show
**Out of date**, without automatically rematching. Empty, negligible or
disabled contributions make no edit; an inadequate fit retains prior settings
and explains why. Whole-picture Match still replaces every SDR local and now
asks before overwriting individually matched or non-neutral SDR local grades.

Qualification and safe refusals: [N4 sprint result](../../technical/briefs/sprint-0-9-3-feedback-2026-11-15.md#n4-result-november-16-macbook-neo--a18-pro--8-gb).
This does **not** solve the global M1/M1d colour/Film issue.

## November 16: N3a Local Tone built; Match colour/Film work remains open

Local Tone now uses the global five-control curves in CPU and GPU: local
Exposure/Contrast → frozen layer guide → Blacks/Shadows/Midtones/Highlights/
Whites → colour/HSL/curves/wheels/detail → mask × opacity. Strengths are
−100…+100; existing Center/Width components, lane defaults and reset behaviour
match global Tone. The December 20 revision removes the target dependency. The real Local
panel fits HDR and SDR at 1408×794 and 1100×720 using existing tokens.

Match's local translator now calls the real local renderer in a bounded fit,
keeps the HDR grade's own enabled flag and certifies the materialized recipe
through the real SDR tail. This is **not** the full M1/M1d rebuild: global Match
still changes pre-Film exposure and does not constrain highlight colour.
A bounded equal-exposure/prefix-plus-post-Film probe fails the unchanged body
colour gate with Portra/Ektar/Velvia at 50%; it is not installed. Global-only
176/224-patch and five-RAW comparisons are identical to pre-N3a `5bc997f3`.
**The HDR→SDR colour shift is not fixed across colours, with or without Film.**
Soft Ceiling remains the measured best-found Match mode; ordinary SDR defaults
stay Peak Fit. No gate, tolerance, memory budget or hidden renderer changes.

Stored nonzero local Tone (including materialized Match locals) changes output
without migration. Protected DSC00950 has such edits; the two DSC00264 local
fixtures have zero Tone and do not gain an N3a Tone change. All three files
remain untouched. Finished Library caches advance to thumbnail v7 / screen v6.
See the sprint brief N3a result and existing M1 report for comparisons,
validation, the browser-Match fixture block and unqualified paths. N4 must not
assume equal Film input/highlight colour is solved.

## November 16: N3b Tone diagnostics (preview only)

Hover or drag Blacks, Shadows, Midtones, Highlights, Whites, Center or Width
to see a neutral-ray range trace on the histogram/waveform. It
uses photographic grey, the current zone weights and the combined limiter.
Local traces include layer opacity **before the spatial mask**.
The trace shows the range before Film Look. The clipping view uses the finished delivery channels.

Alt/Option-drag global/local Blacks or Whites replaces the active image with
a **finished, post-look/post-cap** clipping diagnostic. Following Steve's
November 16 correction, this uses the familiar photographic clipping view:
Whites replaces the photo with black, with solid white where all channels
reach the endpoint; Blacks replaces it with white, with solid black where all
channels reach black. Partial clipping uses the affected RGB channels directly
as diagnostic data: red, green, blue, yellow, cyan or magenta. No dots, dashes,
alternating channels, drag-start comparison, SDR-white or display-overrange
markings remain. No explanatory panel covers the photo; the existing
visually-hidden status remains. Tooltips say Option on Mac and Alt on Windows.
Endpoint contact counts, including the existing 0.1% white / 1e-6 black
numerical tolerance; there is no additional near-clipping or faint-shade band.
An endpoint alone is not proof of lost detail. HDR white means the Highlight
Compression Peak/target, not SDR white; SDR white means its finished white.

GPU-only clipping reads the existing accepted finished scope texture; tiled
presentation uses the existing compact scope-proxy route. No grading/export
shader or recipe changes, full-resolution cache, persistent image readback,
new UI token or Auto. Diagnostics are at most 640 pixels on the long edge;
the GPU allocator accounts for the canvas and parameters, released
on exit. On a CPU preview, the range remains available and clipping is
explicitly unavailable. Cancellation, Alt release and leaving Grade clear it.
The updated `tests/tone-preview-overlay.js` checks every pixel in known
single-, mixed- and all-channel regions in both lanes, accepted-frame matching
for direct/tiled sources, local/global gestures, release and export/recipe
invariance. Review captures overwrite `codebase/output/review/clipping-view/`.
The compact diagnostic can miss isolated full-resolution clipped pixels.

December 21, 2026. Hovering a Tone slider can prepare the diagnostic
before the first Grade draw. Its private buffer uses the shared float
parameter layout even when the main buffer has yet to be allocated.
The [Neo check](../../technical/performance-table.md#december-21-2026--cold-zoom-and-film-handoff-on-the-neo)
covers cold start, current-frame matching and unchanged Ultra HDR files.

November 16 solid-view validation: the focused Electron driver passes all
6,144 synthetic diagnostic pixels, live HDR/SDR and local gestures, cold/direct/
tiled/delayed frame matching, immediate release, unchanged finished frames and
byte-identical Ultra HDR exports with either diagnostic active. Mac Option and
Windows Alt tooltip unit checks pass. Python: 3,802 passed, 144 skipped and one
unexpected pass. Full Node: 1,090 passed, one skipped; its only failure is the
tooltip catalogue's concurrent Highlight Compression source edits, not Tone
rows (those are refreshed). The default 90-second Library check did not pass:
9/33 photos shown and `Whole-app memory: system reserve`; no unrelated repair
or repeat run. See `codebase/output/quick-library-check/clipping-view/report.json`.

## November 16: N2 global Tone and C4 wheel ranges

The December 20 decision supersedes the endpoint gates and strengths below.
The original five-control block covered HDR, generated SDR and authored SDR.
Blacks, Shadows, Midtones, Highlights, Whites. It reads one frozen input guide
(Y and brightest delivery-channel M), after foundation/Exposure Bands and before
HSL, curves, wheels, locals and Film Look. No early Blacks or duplicate global
zone pass remains. Narrow neutral-floor Blacks and top-stop Whites are gated
away from broad zones; combined parameter-only interval bounds preserve tonal
order. Zero settings bypass exactly. Whites alone at −100 gives .775P; +100
gives one pre-look stop of overdrive. Enabled final HC still owns the ceiling.

Coordinator's approved anchor is implemented: D_HDR=.18, G_HDR=.0324;
D_SDR=100/203, G_SDR=.08866995074 (authored SDR shares these display units).
Default Shadows Center/Width −1.5/5 EV; Midtones 0/4 EV; Highlights HDR
+2.25/4.5 EV, SDR +1.75/3.5 EV. Global/local wheel ranges now use the same
photographic-grey anchor in CPU/GPU and Match's existing primaries translation.
The October 27 global-tone decision is superseded by this approved design.

Intentional pixel changes affect non-zero global Blacks/zones and non-neutral
wheels, including local wheels; no pre-1.0 migration renderer. Finished Library
cache identities advance. Match has only a bounded fitting adaptation; no gate
or tolerance changes. Local Tone/Match rebuild remains N3a and range/clipping
preview remains N3b. Existing tokens, controls, resets and clipboard categories
are reused. See the [Tone design](../../technical/briefs/tone-endpoints-design-2026-11-15.md)
for the overlap table and the sprint brief N2 result for validation evidence.

## November 15: W6 focus, module actions and compact Frame menu

Module headers now follow the same DOM/Tab and visual order: name, changed
dot + Reset, Presets, eye. Reset sits beside the name and stays hidden when
unchanged (the existing Perspective retry exception remains); Presets is always
visible beside the eye. Pointer-clicked fields stay without a focus ring while
typing; Tab/F6 navigation restores keyboard rings, including Export's fields.
Frame and Border remain expanded in a compact two-column Frame menu with
full-width thickness sliders; opening/resizing clamps it inside the viewport.
No grade, framing calculation, photo pixels or saved settings changed.

Real Electron on MacBook Neo / 8 GB: all three themes pass at 1408×794 and
1100×720; Frame fits without scrolling, header DOM/visual order agrees and
pointer typing / keyboard focus behave as intended. Captures and assertions:
`codebase/output/review/w6-interface/` and `tools/w6-interface-review.cjs`.
Node fast suite: 1,008 passed, one skipped. Python: 3,452 passed / 144 skipped /
one unexpected pass; grain-reference and cache-publication failures are outside
W6 in concurrent W1 work. Visual sign-off pending; no new tokens.

# Module PRD: Grade

## November 15: H1 picking investigation and asynchronous selection fixes

Two confirmed interaction defects are fixed without changing colour maths,
GPU shaders, selection edges or numerical tolerances:

- Local Hue (and the shared Luma sampler) could send an old edit revision
  while an upstream grade save was still being acknowledged. The backend
  rejected the photo click with `edit_revision_mismatch`, leaving the colour
  selection unchanged. Sampling now waits for global/local saves, then edits
  the current acknowledged mask rather than an obsolete JavaScript object.
- An HSL sample already being processed could still alter the selection after
  Stop/Escape, or after stopping and rearming the same picker. Results now
  belong to that specific picking activation and Local adjustment. Local
  range results also reject changed lanes/masks and superseded gestures.

The Local failure reproduces in real Electron on the MacBook Neo with the
shared DSC00264.ARW, both on this sprint and on detached `55e8bb5f` (before
the sprint). It is not a new tooltip/focus/wheel-rendering regression. History
places the missing HSL cancellation guard in the October 23 integration
(`af4403f6b`); Local Hue inherited the unsynchronised range sampler when it
was introduced October 27 (`93f04c424`). No bisect of sprint commits is needed.

`tests/hsl-picking.js` checks actual Global/Local HSL buttons and photo clicks,
the returned pixel's hue, wheel-handle dragging, sampling-gizmo canvas pixels
and drag points, a delayed upstream acknowledgement, and Stop/Escape in HDR
and SDR on the minimum Mac. Its RAW is a reusable isolated test copy, not
Steve's original. New fast checks cover delayed/stale/reordered responses;
CPU checks verify the clicked pre-HSL pixel selects its patch and excludes
the opposite hue. Hue GPU/CPU preview, export and Proof checks pass unchanged.
Evidence: `codebase/output/hsl-h1/result.json`.

Final checks: Python 3,497 passed / 144 skipped / 1 xpassed; targeted picking
Node checks 14 passed. Full Node run: 1,056 passed / 1 skipped, with one
unrelated concurrent `grade-opening.test.js` failure (`geometrySignature is
not defined`). The default 90-second Library smoke failed its system-reserve
memory check and pictured 7 of 9 expected viewport photos. These Library
findings are outside H1; neither guard was relaxed and no broad rerun was made.

The broader report of an idle picker or gizmo never working was not reproduced:
normal photo picking and drawing work in both lanes. Steve should recheck his
original photo/sequence; this is a scoped fix, not proof that every reported
symptom is resolved. The previously reported HSL stage-cache failures also
do not reproduce: all 47 original integration cases pass on both revisions.


## November 15: M1 all-colour follow-up (research; not fully fixed)

Steve's correction is confirmed: Match's remaining error is not blue-only.
The original patch population reproduces the quoted `55e8bb5f` table exactly;
a separate sRGB-only run shows why changing the fitter's supporting patches
changes the numbers. Both versions were rematched, Film off and Portra 400 /
Ektar 100 / Velvia 100 at 50%, over all hues, three saturations and -4..+3
stops. [Complete tables and stage attribution](../../technical/reports/m1-colour-follow-up-2026-11-15.md)
include Delta E00, defined hue shift, chroma ratio and Delta L for inherent,
residual and total differences. This is MacBook Neo / A18 Pro / 8 GB research
against measured HEAD `83fb8f8c`, not a new output implementation.

The clipping fix helps body colours, but bright target-reproduction errors
remain and some regress. With the original wide-control population, Film-off
green +2 maximum residual is 11.945 ->23.904 Delta E00; +3 is 14.278 ->25.131.
Film-off -1-stop maximum across the seven colours improves 3.113 ->1.024;
remaining darkness is mainly the neutral/image fit, not highlight compression.
HEAD's -1-stop chroma ratios at 75% saturation are 1.000 with essentially no
hue shift. Near-white pixels with undefined hue are not reported as rotations.

Five shared RAWs were developed once with canonical <=512-pixel source
development and reused on both versions: A7R00619, DSC00264, IMG_3129,
IMG_0790 (people/fire) and IMG_7723 (foliage). Whole-image and skin-colour,
red, green, cyan, blue, magenta and highlight selections cover all stocks.
DSC00264 Film-off green P95 residual worsens 6.542 ->11.928 Delta E00;
its highlight P95 worsens 8.174 ->16.227 despite its accepted body score.
IMG_0790 still has 4.724 whole-image P95 residual. Each version accepts 18/20
RAW/stock fits; IMG_7723 Portra and Ektar are refused at unchanged gates.
Colour-family masks are diagnostic colour proxies, not skin segmentation.

The SDR shoulder/gamut boundary still precedes Exposure Bands and contrast;
the fitted lifts raise already-compressed colours above white, and the final
gamut mapper removes their remaining chroma. The current fitter's body gates
exclude highlights; its finished-highlight refinement fits luminance, not
highlight colour or future exposure edits. M1d also remains: at +1 stop the
median SDR Film input is 22% lower for Portra/Ektar and 32% lower for Velvia
than the common-space HDR input in the sRGB-only experiment.

A7R00619 +0.5 EV reproduces the 11.594-point white-area growth. Exposure Bands
raises the white fraction from 0.437%/0.542% to 12.516%/22.375%
(untrimmed/trimmed), then contrast/final mapping takes it to 15.432%/27.026%.
Peak Detail 35 reduces growth to 0.154 points but worsens highlight P95
2.559 ->9.836 Delta E00 and body luma P95 0.011817 ->0.059226, outside the
current candidate's normal matched 0.030 gate. No counterfactual is installed.

No further general pixel fix was shown to avoid a colour/brightness or
editability trade-off. Steve must decide the complete-target fitting policy
and M1d placement before that redesign. No renderer, CPU/GPU order, Match
gate, tolerance, budget, shader pin or protected project changes here.
M1 remains open; M1a remains the scoped premature-clipping correction.

Validation, grouped once: Node 1,030 passed / one skipped; Python 3,484 passed /
144 skipped / one unexpected pass (262.25 s). All Match tests pass in that
suite. Sequential Electron checks through the machine GPU lock: gamut parity
passes 1,245 vectors (maximum linear-channel difference 0.0000110511);
`sdr-match-gpu-interaction.js` still fails with "Could not prepare the HDR
Match browser fixture" before Match. It was not retried or repaired in this
task. GPU Match interaction and full-resolution/encoded export are not claimed
as validated by the reduced CPU research. Evidence and logs are retained at
`codebase/output/review/m1-all-colours/`; the committed report retains the
complete original-population comparison tables.

## November 15: N1 final Highlight Compression (output change)

Built on CPU and WebGPU: Fixed cap is an additional mode using Start/Target
only, with the approved fixed-knee exponential curve and common RGB gain.
Peak Fit, Soft Ceiling and Clip retain their curves, saved settings and defaults.
Generated and authored SDR now run HC after Film Look, grain and finishing,
before the unconditional sRGB gamut mapper. No early SDR shoulder remains.
Neutral Curves retain headroom; active curves extend their endpoint slopes.
HDR retains its final target ceiling and encoded-delivery checks. Finished
Library thumbnail/screen versions advance; retained scene developments are reused.
SDR output sharpening also retains an extended above-white guide and exact
flat-pixel identity on CPU/GPU; extreme neutral-paper GPU storage uses the
existing scaled representation. New Match recipes use Soft Ceiling so the
final knee does not depend on a measured peak; all acceptance/editability
gates stay unchanged. Existing materialized recipes keep their saved modes.
N2's five-control Tone block is not part of this change. M1 remains open for
N3a's complete-target colour fit and Film-input exposure work.

## November 15: W3 wheels and SDR colour headroom (output change; M1a built)

C1–C3 are implemented together on CPU and WebGPU. Wheels no longer clamp the
whole image when enabled: pixels outside an active wheel's range are exact
passthrough, and tiny strengths approach the neutral result continuously,
including signed near-black colours. Positive Balance favours Highlights and
negative Balance favours Shadows, globally and locally. Existing HDR/SDR
range definitions are retained; C4 remains Steve's separate decision. Match
keeps Balance's meaning and now translates local wheel hue/strength between
ACEScg and linear sRGB, as it already did for global wheels.

The puck uses one 45%-of-pad radius for drawing and input. Grabbing anywhere
on a puck retains the grab offset; a stationary press/move produces no grade
write. A puck at 40% stays at 40%, rather than jumping to 36%. No visual
tokens, colours or saved fields are added.

M1a is implemented with its existing gates unchanged. SDR contrast
retains RGB and luminance headroom and scales all channels together. Film
Look's strength mix, structure, vignette and delivery finishing retain
headroom until the existing adaptive OKLCh sRGB gamut mapper finishes the
picture. The CPU delivery branch defers that boundary until after output
resize/sharpening; WebGPU preview/scopes and delivery use the same mapper.
The SDR shoulder stays in its original position. Final SDR pixels remain
finite and within [0, 1], even when the shoulder is bypassed. HDR's delivery
ceiling is unchanged. Existing nonzero Balance/wheel edits and SDR grades
that formerly clipped before finishing intentionally render differently.

On MacBook Neo (A18 Pro, 8 GB), the W5 saved synthetic recipe gives denim at
0 stops / 75% saturation, Film off: 5.522 -> 0.430 Delta E 2000 against
Match's own target; hue error 14.688 -> 0.231 degrees. Velvia 50% gives
3.282 -> 0.162 Delta E 2000. These isolate the renderer change by keeping
the same recipe and target. Shared RAW checks use canonical reduced RAW
source development (long edge <=512), HDR Exposure +0.2 / Contrast +0.12 /
Saturation +0.10 and the research luma curve, Film off, then actual Match.
Before/after renders share the resulting editable recipe and target.
A7R00619.ARW's 44,539 blue pixels improve at P95 from 5.232 -> 1.336 Delta E
2000 and 18.085 -> 0.282 degrees absolute hue error. IMG_3129.CR2's 6,312
blue pixels remain 0.092 Delta E 2000 at P95: this grade does not push that
selection above white. DSC00264.ARW's 6,203 blue pixels remain 0.475 at P95
(before 0.475149, after 0.475035); 82 blue pixels change by >0.0001 linear
RGB. Blue selection: B > 1.2R, B > 1.05G, luma 0.02–0.9
on Match's target. All measured final SDR ranges remain [0, 1].

**Stop condition resolved:** `test_calibrated_scene_materializes_into_normal_visible_modules`
passes its unchanged editable-exposure guard. Match's neutral/body fit did not
measure its finished highlights; Peak Detail stayed at zero while Exposure
Bands and finishing could raise values above white after the early shoulder.
A bounded final Peak Detail search now minimizes the finished highlights'
mean luminance error against the same target. Trials retain each body quality
gate the initial recipe satisfies and cannot increase the clipped-white area.
The renderer, target and normal editable modules are unchanged by this fit.
Existing materialized recipes keep their saved controls; use Rematch to obtain
the revised highlight placement. There is no migration or hidden correction.

On the calibrated scene, Peak Detail is 5 instead of 0. A +0.5 EV SDR trim
now grows the >=0.999-luma fraction from 16.416% to 16.826%, or 0.410
percentage points (draft: 16.865% to 18.145%, or 1.279; allowance: 1.000).
This reduces the white area rather than passing by clipping more before the
trim. Body P95 luma error improves 0.026266 -> 0.018561; OKLab P95 is
0.038819 -> 0.039884, still inside the normal matched 0.040 gate and the
unchanged review 0.050 gate. The result remains `matched`. Robust-body
exposure response remains useful: P5 luminance increase 0.043655, median
brightness ratio 1.466. No tolerance or Match acceptance gate is relaxed.
The earlier alternative ceiling (OKLab P95 0.056) remains unadopted.

Fresh measurements retain all fixed-recipe hue gains listed above, and
rematching the three shared RAWs retains their blue P95 results exactly to
six decimals: A7R00619 1.336329, DSC00264 0.475035, IMG_3129 0.091916
Delta E 2000. Fresh synthetic Film-off denim is 0.013713 Delta E 2000;
that is a newly fitted recipe, not the saved W5 recipe's 0.430484 comparison.
All measured final SDR ranges remain [0, 1].

Additional full-frame RAW +0.5 EV diagnostics are not a universal one-point
gate: A7R00619 grows 11.594 points with both the draft and completed fitter
(pre-W3 clipping: 5.482); DSC00264 improves 1.262 -> 1.082 and IMG_3129
0.969 -> 0.606. M1a passes the existing calibrated-scene guard; it does not
claim that every RAW can receive +0.5 EV without losing highlight area.
Measurements and scripts: `/private/tmp/hdr-m1a/` (MacBook Neo, 8 GB).

Completion validation on the same Mac, with no changed tolerances: all 38
Match materialization/state/input-reuse/remote-candidate tests pass (including
the unchanged exposure guard and three new highlight-fit safety cases).
Node: 1,027 passed / one skipped. Full Python: 3,469 passed / 144 skipped /
one unexpected pass / 11 unrelated failures, in frontend inventory, the two
HSL stage-cache cases, Library native/GPU ownership and RAW reader admission;
their exact names and failures are in `python-fast.log` in the scratch folder.

One sequential GPU group through `tools/gpu-run-lock.py` passes gamut parity
(1,245 vectors), tone/Film delivery, delivery smoke and the 90-second Library
check. Finished SDR mean/p99.9 error is 0.009702/0.160948 Delta E 2000;
finished HDR is 0.035002/0.126557 Delta ITP. Proof and export bytes agree;
the decoded delivery peak is 986.059 nits below the unchanged 1000-nit cap.
The existing encoded-HDR report-only percentile diagnostics still exceed
their stricter diagnostic caps; no verdict is redefined. The known
`sdr-match-gpu-interaction.js` failure still occurs while preparing its HDR
fixture, before Match; real-browser Match interaction is not claimed as
validated. Remote half-float candidate exploration/CPU certification passes
in the focused Python tests. Current logs: `/private/tmp/hdr-m1a/`.

Tests intentionally updated: Film strength is checked before the nonlinear
final gamut mapper with its original 2e-6 tolerances; Match is judged by its
finished pixels and original quality gates rather than requiring corrective
RGB curves or rejection of a lens recipe that now reaches `needs_review`.
The one-percentage-point exposure guard remains intact and now passes. New CPU
and Node checks cover wheel continuity, unchanged out-of-range pixels,
Balance direction, local Match translation, stationary puck, above-white
contrast hue, Film strength headroom, legal final gamut and delivery finishing.

Earlier draft validation before the final Match fit, MacBook Neo / 8 GB / 1408x794:
Node suite 1,024 passed,
one skipped. Full Python run: 3,466 passed / 144 skipped / one unexpected
pass / 11 failed; three W3 expectations were subsequently updated as described
above. Focused final CPU validation: 275 passed and the unchanged Match
exposure guard failed; `test_adjustments.py` separately passes all 226 after
the blend-test update. The eight unrelated full-run failures were tooltip
wording and Library native/raw ownership/source-release checks; left to W1/W7.

All Electron/GPU runs used the shared lock, sequentially. Global wheel /
contrast / final-gamut probe passes 37 cases (296 pixels, existing 2e-6 gate);
local grade passes 28 cases (224 pixels, existing 2e-6 gate). The analytic SDR
gamut parity driver, all 33 SDR Film stock cases and the 90-second Library
check pass. Velvia's fixed physical-chain caps pass: mean 0.119114 / p99.9
1.044660 Delta E 2000. Extended tone/wheels/contrast/Film delivery passes:
finished SDR mean 0.009702 / p99.9 0.160948 Delta E 2000; HDR mean 0.035002 /
p99.9 0.126557 Delta ITP, Proof/export byte equality, decoded peak 986.059
nits below 1000. GPU delivery smoke also passes its existing verdict.
The encoded-HDR JPEG comparisons remain report-only in those drivers and
exceed their stricter percentile diagnostic; no gate is changed here.
`sdr-match-gpu-interaction.js` fails while preparing its HDR fixture, before
Match is invoked; no measurement from that driver is claimed. Initial local
and delivery checks exposed the remaining clamps, which were fixed and the
checks rerun successfully. Scratch output remains 12.8 GB, under 100 GB.

## November 15: W1 import waits for paste release (R3)

The real Grade import manager now waits for running paste preparation to
acknowledge memory release before its large source allocation. Grade priority
still arrives immediately, prompting paste to yield at its existing safe points.
Cancellation while waiting remains responsive. Two real-manager blocked-import
regressions pass, including cancellation; this does not implement W2 P3's pause
of Library redraws/warm-up or change Grade's RAW processing, budgets or pixels.

## November 15: W1 local Detail CPU headroom correction (R1/R4)

The earlier PC correction already retained headroom in the GPU's local Detail
pass, but two CPU local-stage returns still clipped SDR to white. Both now
retain nonnegative values above white after Detail and mask mixing, until Film
Look and final finishing. This is an intentional output change for existing
SDR grades using local Detail; HDR processing and agreed limits are unchanged.
The existing pre-Detail curve boundary is shared by both renderers and is not
changed here. Finished Library pictures also receive new finishing versions;
source scene-development versions stay unchanged.

On the MacBook Neo (A18 Pro, 8 GB, 1408x794), the locked end-to-end
`local-detail-film-parity.js` compares the real SDR GPU preview with the CPU
export branch, including a full-coverage local at Exposure +1 / Clarity +21 /
Sharpen +55 before Film Look. Portra 400 and Velvia 100 pass the existing
mean <1 / p99.9 <=3 Delta E 2000 limits (worst 0.231 / 0.742).
The second locked driver passes all 84 isolated global/local Detail cases.
The first new-driver attempt failed only in its Python reference import path;
that helper was corrected before the passing run. CPU regressions cover Detail
headroom and exact preservation outside a mask. No broad sweep or tolerance
change; full-native real-RAW output remains outside this bounded qualification.

## November 15: SDR Detail highlight headroom

Detail's Texture/Clarity/Sharpen stage precedes Film Look. Its CPU and global/
local GPU implementations now retain values above display white until finishing;
the SDR lane still limits the final output to white. Previously, any changed
Detail sample was clipped to 1 before Film Look could develop its highlight
range. This produced a flat shelf in DSC07585.ARW at Clarity +21 / Sharpen +55.
The correction also reaches CPU fallback, GPU delivery and Proof through their
shared renderers; amounts, radii, halo bounds and HDR behaviour are unchanged.
Existing SDR grades with above-white input to active Detail intentionally regain
that lost highlight range. No saved-file migration or tolerance change.

Validation on Windows: 84 isolated GPU global/local Detail cases pass; the
1024px DSC07585 scene proxy and saved grade, with Denoise/grain omitted for
isolation, pass finished GPU-preview/CPU colour agreement (mean Delta E 2000
0.245, p99.9 1.994; existing 1/3 limits). Each route's full-size JPEG Proof is
byte-identical to its Export. Decoded GPU/CPU JPEG agreement remains outside
that limit with Detail bypassed too (SDR p99.9 5.516 bypassed, 5.816 enabled);
this is not waived or repaired here. Native-size original-photo validation
with Denoise/grain remains unverified. Review crops and metric conditions:
`codebase/output/review/detail-highlights/`.

**November 29 audit follow-up.** Direct and Tiled Grade no longer generate the
packed Texture and Sharpen bands when Global Clarity is the only active Detail
control. Clarity keeps its own brightness map. Local Detail still gets its
working textures, and switching on Texture or Sharpen restores the Global
bands. At 3072px the before/after GPU renders produced identical preview RGB
bytes. First-to-fenced render timings are in the performance table.

**November 29 PC fix.** Sharpen's halo guard now limits only the change that
Sharpen adds. It no longer trims existing Texture or Clarity when Amount
moves off zero or Threshold blocks the edge. The guard, Threshold and radius
are unchanged.

New grades, locals and resets start Sharpen Threshold at 1 instead of 10
(owner decision, November 29), so soft detail responds after Denoise. Sharpen
stays after Denoise and starts at Amount 0. Grades that store a Threshold keep
it. On noisy photos with Denoise off, raise Threshold to keep grain from being
sharpened. A noise-aware Threshold was researched and not adopted.

**December 1 Clarity default.** New global and local grades and resets start
at **1.20% of the image diagonal**, up from 0.75%. This puts Clarity's
midtone contrast on broader shapes, so the effect is less concentrated around
fine edges. It stays near the low end of the 0.2–3.0% range because a wider
radius needs more neighbouring pixels, particularly for Local Clarity,
which reads beyond each GPU tile. Global Clarity uses its own reduced
brightness map. Clarity Amount still starts at zero, so a neutral grade does
no Clarity work. Stored global and local radii are unchanged.



## November 14: round 2 fixed chrome and joined dividers

Steve's review confirmed that the compact open metadata rail covered the
left of the viewer, status and scopes headers; zoomed-photo scrolling itself
was already contained. Opening metadata now reserves the rail width, so all
three rows remain visible at Fit and 119% even after panning. Its chevron flips
directly between left/right rather than rotating through a corner-shaped
intermediate state. Scope controls leave their rightmost collapse action clear;
the folded header still exposes the reopen action. The chart fits its remaining
height while long numerical readings scroll separately. No scope maths changes.
Modern Dark (unchanged original palette) and Default Light replace the retired
Default Dark review pair; round 2 captures live in
`codebase/output/ui-polish-1114/round2/` with one-CSS-pixel containment checks.

The source rail retains its outer edge when collapsed or displayed as the
compact open panel. Its title, identity and disclosure dividers reach both
edges. The scopes status/readings boundary now meets the toolbar and graph
boundary without inset gaps; the right control-panel edge remains shared
with its splitter. The first round's Default themes have open/collapsed captures at
1408×794 in `codebase/output/ui-polish-1114/`. Joined-edge rounding allowance
is one CSS pixel, recorded in the design guideline. No preview, shader,
adjustment, scope calculation or saved state changes; visual sign-off pending.

## November 14: Mac HSL picker input

The armed picker used the entire photograph's bounding rectangle, even where
zoom and pan put it behind the controls. Its document-level pointer handler
could therefore swallow a slider press and sample an invisible part of the
photo instead. This is present in plain base as well as P1-B; it is not a
Retina coordinate-doubling error. The fix admits presses only on the visible
main preview, excluding controls, while retaining full-photo normalized
coordinates. Behavioural regressions cover 1x/2x, pan, control exclusion and
application of the returned hue. Final Node fast suite: 966 pass / one skip;
Python fast suite: 3,354 pass / 145 skip / one expected failure now passing.
The Python command used its own shell as `HDR_FINISHER_DESKTOP_PID`, so the
app-memory checks counted that test's process tree, not sibling T3 agents.
No budget was changed. Native tests now confirm the trap at 100% in HDR and
SDR, with both plain and exact Steve-stacked grades, and no interception after
the fix. Normal image clicks sample and apply the returned colour at 2x;
there is no doubled-coordinate or broken-response explanation. The separate
Exposure investigation also reproduces the native trap on plain base
`9d1ac847` and confirms that programmed edits still render. No speculative
backend, Denoise or scheduler fix was added here.

### Visible-area selection

Global Show selection can now request just the visible part of the existing
1600-pixel CPU stage. The working crop includes the selection engine's full
neighbourhood, grow/shrink and feather reach, with its coarse grid anchored
to the original frame. Returned coverage is positioned in full-photo
coordinates and refreshed after pan/zoom. The previous overlay stays in place
until its replacement has decoded; panning coalesces behind an in-flight
selection instead of launching overlapping viewport jobs. Fit and Local retain the whole-frame
route. Lossless lower-compression PNG encoding also avoids unnecessary work
at Fit. Global sampling no longer looks up a proxy before checking its
existing bounded stage cache. No new cache or memory allowance, shader,
finished preview processing, Proof or export change is introduced. Exact
decoded overlay-pixel comparisons
cover cropped versus whole-frame coverage, including non-default edge controls
and frame borders. Native whole-wait tests on the MacBook Neo meet the existing
<1 s warm Show selection target at Fit and 100% in HDR and SDR for both grades.
At 100%, medians improve 85–91% for HDR and 45–53% for SDR. Full-frame mask
preparation and PNG encoding were the avoidable work; the remaining SDR stage
input still takes about half a second. First shows can still exceed 1 s.
The performance table holds the conditions and paired numbers. Steve's
original sidecar hash is unchanged. Shared HSL GPU/CPU selection-engine and
native real-RAW overlay checks pass, including pan/zoom, panel/scope pixels,
disclosure, mode and workflow cleanup. A regression caught and fixed an
overlay replacement gap during viewport refresh. Coverage/temporary-output
results are in `codebase/output/hsl-selection-engine/result.json` and
`codebase/output/hsl-smooth/`. The default 90 s Library smoke remains an
unrelated failure (6/33 pictures; system-reserve memory flag), recorded in
Known limitations without a rerun or budget change. No output tolerance is relaxed.
application of the returned hue. The isolated picker fix from `e7b5fae9` is
included locally as `18f826e8`; selection-speed work is not included. Grouped
validation is recorded with the stacked-grade investigation below. The Python
command uses its own shell as `HDR_FINISHER_DESKTOP_PID`, so app-memory checks
count that test's process tree, not sibling T3 agents. No budget was changed.
Native Exposure confirmation with Pick armed now passes on the exact saved
stacked grade, including the previously intercepted 100% control position.

## November 14: stacked-grade 100% edit investigation

Steve's saved `DSC00264.ARW` grade includes stock/print adjustments and a
Black Pro-Mist lens filter (strength 0.5, size 1.53); Denoise is off in the
captured sidecar. The Desktop and Photos RAW copies have the same SHA-256.
The original files, sidecars and Library entry are not changed by this work.

Fresh plain base `3cee977b` accepts Exposure edits with this exact grade at
Fit and at 100%, including a moderate Chromium pressure notification during
the run. This does not establish safety under every OS-pressure condition,
but the captured case is not evidence of an endless memory-grant wait or a
backend deadlock. HSL's separate investigation reproduces an input trap on
both `87b91385` and `bbd6978d`: while Pick is armed, the oversized 100% canvas
rectangle extends over controls outside the visible photo. Some pointer
events become colour samples instead of edits. That code is unchanged by
P1-B. This branch includes that isolated input-scoping fix and its
old-behaviour regressions, not a speculative scheduler fix.

`tests/grade-zoom-responsive.js` covers the separate rendering question with
the real RAW, native Exposure dragging at Fit/100%, changed visible photo
pixels, exact current-generation acceptance, and latest-wins edits issued
during Denoise setup. It reuses one shared test RAW and an isolated profile.
`--grade` reads a copied sidecar beside a temporary hard link to the test RAW;
without it, the driver builds representative stacked Film settings. The link
shares the one stored photo's bytes, creates no second RAW copy and is removed
with its sidecar after the run. It never writes an existing photo's sidecar.
The driver is registered for focused release selection.
The existing proposed 10% Grade timing band applies; watchdogs detect a
missing result, not a new responsiveness allowance. Timings and final
validation outcomes are recorded below and in the performance table.

Final native comparison: plain base `9d1ac847` (only a test-photo document
added since `3cee977b`, identical production code) swallows the 100% Exposure
drag with Pick armed. Exposure stays at -0.5 instead of 0.5 and the visible
photo does not change; the same native drag works at Fit. With `18f826e8`,
both native drags change Exposure and visible pixels, and current exact
Direct/Fit and Tiled/100% frames are accepted. The pane itself shares the
oversized canvas rectangle on this layout; the dropzone is the actual clip,
so checking the pane rectangle alone would not establish the regression.

The subsequent Denoise toggle with three newer Exposure edits finishes on
both base and fixed code. The final value is 0.75, Denoise is Ready and 135
tiles actually reconstruct; neither run uses a CPU preview fallback. This
rules out a Denoise/backend deadlock in this reproduction, not every possible
backend fault. No renderer, scheduler, shader, GPU retry, memory allowance,
Proof or export change is needed for this input bug. Film-heavy 100% work
still takes seconds; this fix does not promise faster image processing.

Validation on this branch: Node 963 passed / one skipped; Python 3,316 passed /
145 skipped / one expected failure now passing. The initial Python launch
counted sibling T3 processes and had 13 memory-dependent failures; the
isolated-shell launch passes without mocking memory or changing a limit.
The default 90-second Library smoke still fails system reserve and pictures
only six of 33 eligible photos. That separate minimum-Mac Library issue is
retained, reported to its investigation and not rerun or repaired here.
Evidence: `codebase/output/denoise-100-repro/{base-final,p1b}.json`, the
corresponding backend logs and `codebase/output/quick-library-check/denoise-100/report.json`.
The self-contained release fixture also passes without Steve's private grade
file; its representative Film controls and latest-wins Denoise case are
checked in `codebase/output/denoise-100-repro/default.json`.

**Steve to try:** the original photo at 100% with Pick still armed, then
Exposure and Denoise. Controls should now receive the input; judge the
remaining Film-processing wait by hand before further speed work.

## November 14: P1-B bounded Show selection stage

This checkpoint predates the picker/visible-area fix above. Its synthetic
timings remain history; the newer RAW measurements supersede the HSL speed
open item, not the remaining Film work.

Global HSL sampling now retains the pre-HSL CPU pixels, at most one entry per
rendition, in the existing aggregate Grade array LRU. The 600 MB array cap is
unchanged. Source replacement, geometry, processing scale, colour context and
upstream controls invalidate it; HSL ranges, Show selection visibility, curves,
Film Look and other downstream controls do not. HDR and SDR never share an
entry. SDR authored-reference selection and its upstream highlight controls
are included. Local picking keeps its existing stage-specific route.

MacBook Neo, A18 Pro / 8 GB, 1408x794 points, reusable synthetic 24 MP TIFF,
unpackaged Electron, shared GPU lock, no concurrent suites: the original paired
warm SDR Show selection is 0.674–0.699 s at Fit and 0.749–0.801 s at 100%,
against 0.684–0.700 / 0.766–0.799 s on base. The final-code clean pass on
November 14 (`f542c0a8` plus test-harness repairs) is 0.783–0.798 s at Fit and
0.899–1.079 s at 100%; range edits are 0.863 / 0.934 s, first shows
1.455 / 1.465 s. This exceeds the agreed 10% timing band and one warm 100%
show misses the <1 s target. The cause is not established; Steve should try
it before another timing run. No visible speed gain or final HSL speed
acceptance is claimed, and no speculative GPU-overlay route was added.
The bounded cache removes repeated upstream evaluation without changing the
selection engine or any preview, Proof or export processing.

Validation: upstream/lane/reference/geometry/source-replacement/trim behavior
tests; real GPU HSL selection-engine parity and reuse; real-RAW overlay
containment and pan/zoom/section/workflow cleanup. The overlay driver now uses
visible interface probes rather than PC-only coordinates, accepts the number
of thumbnails the viewport actually admits, and reuses its single RAW copy.
The final native selection engine, prototype, integration and real-RAW overlay
checks pass. Global and local HSL GPU/forced-CPU full-size delivery also pass
their existing perceptual allowances, encoded HDR ceilings and exact
Proof/export byte identity. The full covering-driver/base-comparison ledger is
in the Film Look PRD; the baseline worktree was separately prepared on this Mac.
PC whole-wait confirmation and Steve's visual review remain open. Timings are
in the performance table; final capture is
`codebase/output/performance/p1bv/final-timing.json`, overlay review captures
are in `codebase/output/hsl-smooth/`. No PC baseline is replaced.

### P1-B Exposure after Denoise — not reproduced

The existing anchor-needed/presentation listeners already queue exact highlight
measurement in the background once the current Denoise frame has settled.
This task makes no Denoise or anchor-scheduling production change. On the
isolated MacBook synthetic 24 MP scene, the first Exposure result after Denoise
took 27.7–36.1 ms before and 35.5–44.6 ms after the grouped preview changes.
The driver waits for pending anchor work to finish before issuing Exposure,
so these are idle-after-Denoise observations, not a check of an edit racing
the background measurement. The reported extra anchor wait was not reproduced
or ruled out. The difference exceeds the
10% Grade timing tolerance and is unexplained. Per the responsiveness rule,
do not chase another timing run before Steve tries the app.

**Decisions for Steve:** try Exposure immediately after Denoise on a real RAW;
if the pause is visible, capture that case before changing the existing
background scheduler. Confirm the original PC case at the release point.
Also try Show selection at 100% and Print Contrast after the unexplained
final-pass timing changes above; do not rerun simply to get a nicer number.
P1-B is not closed: Film remains below 20 frames/s, final HSL speed acceptance
is incomplete, and original-fixture/output-limit gaps are listed in the Film
Look module. No memory allowance or image tolerance changed.

## November 13–14: P1-C Edge-colour rejection safety

The shared Edge-colour kernel now rejects a bad input scan immediately,
before reconstruction or the no-clipping return. Non-finite input and input
whose existing 32x range allowance overflows float32 go straight to the CPU;
they cannot hide a finite-but-wrong output. Output rejection is unconditional.
The backend independently applies the same conservative 32x allowance to
the trusted CPU source magnitude and ACEScg-to-BT.2020 matrix gain, rejecting
implausible finite output as well as NaN and infinity. Good input is neither
clamped nor processed differently; shader maths and parity limits are unchanged.

MacBook Neo comparison (A18 Pro, 8 GB, 1408x794 points): the three hardware
kernel cases pass their existing CPU parity check. Deliberate NaN, infinity
and impossible-magnitude input each report CPU fallback, without a second GPU
attempt. Real DSC00264.ARW and IMG_3129.CR2 Edge colour also complete cleanly
on the GPU in both Grade and Library, unlike the PC rejections recorded below.
The strict real-RAW driver passes existing finished SDR/HDR perceptual checks,
including bright regions, byte-identical Proof/export and decoded HDR ceilings.
GPU delivery encounters host-memory admission refusals (3.41 / 1.60 GiB needed,
0.00 GiB safely available); both deliveries finish through the accepted CPU
fallback. This qualifies that fallback, not full-source GPU delivery on this
Mac. No long graphics-card diagnosis and no budget relaxation.

Behavioural tests exercise early input refusal, returned-pixel plausibility,
unchanged valid output, one submission and released resources. Checks:
`gpu-edge-colour.js` and `edge-colour-raw.js` pass; the focused Edge/Library
Python group has 51 passes. The combined fast Node suite has 942 passes and
one skip; Python has 3,171 passes, 176 skips, one xpass and 25 unrelated Retouch
failures (24 memory refusals and one cancellation-wait assertion). These were
not repaired or rerun. Repeat the strict checks on the PC before release. Logs:
`codebase/output/p1c-edge-kernel.log`, `codebase/output/p1c-edge-delivery.log`.

An additional real-app input-rejection-to-CPU check
(`library-temporary-recovery.js --invalid-input`) stalled without reporting a
scenario result and was stopped after about seven minutes, within the overnight
slow-test limit. Its forced renderer shutdown is not a spontaneous app crash;
the driver restored its sidecar and removed its temporary cache. This extra
end-to-end scenario remains unqualified on the Mac; the kernel input refusals
and backend CPU-selection regressions pass. No rerun or diagnosis was attempted.
Log: `codebase/output/p1c-edge-cpu-fallback.log`.

## November 11: W11 HSL / Match speed investigation

Post-W9 three-trial checks still miss the one-second bar in SDR. Built-in Red
Show selection takes 1.45-1.96 s; HDR takes 0.39-0.76 s. Hiding takes 19-33 ms.
The show request rebuilds the SDR HSL input on the CPU; highlight compression
and gamut mapping dominate. Reusing the GPU stage needs an overlay-specific
implementation and pixel checks, beyond a small safe release patch.

Match entire takes 1.10-1.44 s on the modest +0.15 EV recipe. Most of the wait
is the colour fit itself, including 11 GPU candidates and CPU certification,
with only 0.06-0.14 s from response to display. No product speed change was
retained; candidates, quality gates, output pixels and memory remain unchanged.
The driver now supports focused nonempty HSL selection checks, records hide
time/request timing, retains Match stage timings and accepts the successful
modest recipe explicitly. Performance-table section 5 holds conditions,
raw evidence, detailed attribution and proposed follow-up work.

Checks after rebasing onto local main: 921 Node tests and 33 focused Python
HSL/Match tests passed. No backend code changed. Graphics measurements ran
serially under the shared lock; the focused HSL run reported no app errors.

## November 11: W10 control coverage follow-up

W10 used 89.4 minutes of serialized graphics runs including startup/shutdown,
within the 90-minute allowance. Rebased fast checks passed: 921 Node tests;
3,246 Python tests, 55 skipped. 233 controls have three timings; 229 demonstrated
the intended response/reset in at least one view. 57 separate gesture checks were
also timed; 92 controls satisfied every measured rendition/view/input condition.
This is response coverage, not complete release or picture-quality sign-off.

Real Push/Pull buttons and typed percentages passed after `38821253` (44%
stored correctly in both renditions). Existing W9 evidence also confirms
normalized Denoise entry 70% stores 0.7; its hashed excerpt is retained in the
W10 results folder, without another graphics run. Charts resolved
missing-hue/crop cases.
Sharpen radii 0.8 and 1.34 share the native 3x3 blur kernel; 2.2 changes it.
Local reset comparisons must use the photograph before/after: grade edits
intentionally hide the mask preview. Visible separated repair fixtures qualify
Method, Standard Inpaint Hardness, Feather and Texture at native view. Fit may
hide those small differences. Inpaint/Heal/Clone creation/removal, repair bypass,
Curves, Bands, wheel pads, committed geometry, HSL picking and basic history/
reset/bypass gestures were exercised. No application formula changed.

The 42 MP RAW rebuilds take about 4-14 seconds, an accepted heavy-work exception.
Match changed/reverted in both views at 1.20-1.21 seconds before W9; HSL Show
selection took 1.40-1.42 seconds. W11 subsequently confirmed both speed misses; see the investigation above. A stronger
recipe was correctly refused by the existing colour-safety gate (OKLab P95 0.066 exceeds 0.05). W9's merged wake-up
fix removes the 200 ms poll and qualifies the targeted Retouch references;
Denoise retains a 26 ms excess and Film/lens drags remain below 20/s. W10 made
no speed fix and did not rerun graphics after merging W9, having reached its
allowance. Two smaller pre-W9 reference crossings are retained, not waived.

Remaining prerequisites/workflows are explicit in performance-table section 5:
custom geometry/guide fields, manual lens/profile selection, full Boolean/Hue
mask authoring, perspective guides, repair moves/retry/cancel and preset I/O.
Every retained no-change row has a disposition in `w10-triage.json`. Superseded
409 bodies, Match safety refusal and driver errors remain in the raw evidence.
All W10 results are in the main checkout's
`codebase/output/performance/grade-0-9-2/`. Original RAW hash is unchanged.

## November 11: W9 post-tool measurement scheduling

A pending highlight-anchor measurement now wakes when the exact foreground
picture is presented and again when its GPU completion wait retires. The
existing active-input, current-generation, photo and lane guards still decide
whether it may start; the 200 ms poll remains a fallback. This removes idle
waiting without changing the measurement, processing formulas or delivery.
The focused investigation distinguishes restored Amount/Opacity values from
a tool actually being disabled. Timing qualification and remaining cold-probe
and Film Look drag limits are recorded in performance-table.md section 5. Retouch's
sampled reference medians are within the combined slowdown allowance; Denoise's
cold active/default-reset probes remain about 26 ms above their current baseline.
Actual tool-off and repeated unchanged-source references return to normal.
Color Grading's sampled native controls settle in tens of milliseconds; the old
roughly 0.8 s endpoint included offscreen catch-up. Film Look remains below the
20 presentations/s drag target; no render-graph change was retained.

Post-rebase checks: 921 Node tests passed; 3,244 Python tests passed, 55
skipped. Adaptive Denoise preview/export parity, all six Retouch GPU/forced-CPU
Proof/export identity cases, and highlight-compression parity passed under the
shared graphics lock. The scheduling regression suite covers current input,
photo/lane replacement and a GPU completion wait retiring after presentation.
The standard Library smoke had no photo errors or memory violation, but repeated
the existing drawing-gap failure (1,134 ms versus 250 ms); see the performance
table for conditions and the retained report. No unrelated repair or rerun.

## November 11: Denoise asynchronous work stays with its photo

Denoise toggle completions, analysis results (including failures), queued
slider reconstructions and drag-release catch-up now check their owning photo
and runtime generation. Switching photos or replacing the document discards
old work before it saves settings, changes status or requests another preview.
Turning Denoise off saves before the redraw, so a quick photo switch keeps
the change on its original photo. Enabling retains its original HDR/SDR lane.
No processing formula, project schema or delivery code changed.

Checks: eight delayed-operation Node regressions cover photo replacement and
normal completion. Full-suite and focused app results are in the commit note.

## November 11: 0.9.2 Grade performance review

The release diagnostic inventories static and JavaScript-created Grade controls,
then records per-control Fit/100% presentation waits, typed entries, reset picture
checks, drag presentations and Exposure-reference probes before/active/after reset.
The shared sprint limits are under 1.0 s settled, at least 20 presentations/s for
pointwise drags, and no reference slowdown over both 25% and 20 ms. Heavy reconstruction may be
an explicitly recorded exception. This review is **not complete release sign-off**;
coverage gaps and unresolved observations remain open in performance-table.md
section 5 and `codebase/output/performance/grade-0-9-2/summary.json`.

The review found and fixed typed percentages in generic slider readouts: their
unit was cached before the populated readout appeared, so entering 70% could
clamp a 0–1 value to 1. The readout now captures its displayed unit before
starting an edit. A behaviour regression reproduces the failure and covers
successive percentage entries. Processing formulas and stored-value rendering
are unchanged; the W10 app rerun is recorded below.

The W1 phase stopped at its two-hour measurement allowance: 188 distinct control
values had repeated observations, and 174 changed/restored the picture in at
least one lane/view. This is partial response evidence. At W1 handback, SDR Exposure remained
roughly 0.23–0.25 s after Denoise/Retouch versus roughly 0.03–0.04 s before;
some Film Look pointwise drags were about 15 presentations/s. These exceed the
shared slowdown/drag limits; the targeted W9 follow-up above supersedes the named
conditions. Unmeasured panels and authoring gestures remain open. No heavy-reconstruction exception or whole-Grade acceptance
is claimed. The complete bounds/options inventory, raw archive and coverage
ledger are under the performance output folder cited above.

Post-rebase checks: 918 Node tests passed; 3,244 Python tests passed and 55
were skipped. The percentage regression failed before the fix and passes after
it. Graphics measurements ended at the allowance; no post-fix app timing or
preview/export agreement result is claimed. No rendering formula changed.

## November 11: graph gutters and sidebar room

Graph gutters are transparent so axis labels sit on the owning module surface,
including Curves, HDR/SDR Exposure Bands, Highlight Compression and the analysis
histogram. Only the plot gets the viewer fill; Curves keeps its coloured zones.
The existing `--grade-w` token now sets the default and splitter minimum at
336 px (previously 320 px). Exposure Bands action labels and Curves nit labels stay on one line;
the window minimum remains 1100 px. No processing or saved-file changes.

Review: `codebase/output/review/component-pass/index.html`, graph follow-up
section, Default Dark/Light at minimum and normal width. Visual sign-off is
pending Steve's review.

## November 8: Retouch selection visibility and Local brush size keys

Selecting a repair in the list restarts its Retouch tool so its labelled
circles and move controls appear even after the tool was turned off. Local
Brush now uses `[` and `]` to shrink and enlarge the brush by about 10%,
within the existing Size slider limits, for painting and erasing. Its status
bar hints include these keys. Shortcuts leave focused inputs and other mask
tools alone; existing strokes are unchanged.

Checks: 847 JavaScript tests passed; 3,085 Python tests passed, three skipped,
with the existing unrelated Library cached-scene failure. Both focused app
checks passed (`retouch-transfer-interaction.js`, `brush-mask-interaction.js`).
The default Library check repeated its existing drawing-gap failure; details
are in the performance table.

## November 8: Retouch two-click repairs, labelled circles and tool key hints (Steve's decisions)

Steve reshaped how Retouch is used
([brief](../../technical/archive/briefs/codex-brief-retouch-gizmo-and-tool-shortcuts-2026-11-08.md)).
Built the same day:

- **Heal and Clone take two clicks.** The first click sets the source and the
  second makes a round repair the size of the brush; a drag paints a stroke.
  The tool is then ready for a new source. Shift-click (or Shift-drag) keeps
  the source for the next repair. There is no "Keep source" switch.
- **Labelled circles.** The selected repair, and the live brush while placing
  one, show a cyan **Source** and an amber **Destination** circle, each with a
  label outside it. Labels grow with zoom through the type tokens (11–16 px).
  The joining line runs only between the circle edges.
- **Moving a repair.** Hovering a circle of the selected repair highlights it;
  dragging it (after 4 screen pixels) moves it, and a plain click always picks
  a new source, even on a circle. Holding Alt makes the source follow the
  pointer and Ctrl (Cmd on macOS) the destination; a click places it and
  releasing the key without clicking puts it back. A move keeps the repair's
  settings and seed and is one undo step. Moving the destination moves the
  whole stroke; the source stays where it is.
- **Keys.** Up and Down select repairs one at a time (in the list or over the
  photo), Delete removes the selected repair, `[` and `]` change the brush
  size by about 10%, and Escape steps back: discard the stroke, clear the
  unused source, clear the selection, then turn the tool off.
- **No crosshair, no centre dot** over the photo; the brush ring is the
  cursor.
- **Play and Pause are removed.** Choosing a tool starts it, clicking the lit
  tool button turns it off, and entering the Retouch tab starts the current
  tool.
- **Standard inpaint is the default** whenever a photo is opened, replacing the
  October 23 "Preserve original texture" default. Saved repairs keep their
  method.
- **Status bar key hints.** Over the photo, the right of the status bar lists
  the keys of the tool in use (Retouch by step; Local Brush, Gradient, range
  and Path masks). Over a panel it lists the slider keys. At most four items;
  the least important drop off when the bar is narrow. Other tools can add
  their own list (`frontend/key-hints.js`).

No saved fields, repair pixels or export/Proof output changed. Checks: fast
suites (845 JavaScript; 3,085 Python, one unrelated Library failure in
`test_library_live.py`), `retouch-interaction.js`,
`retouch-transfer-interaction.js` (now also covering Alt-click, destination
drag with undo, click-on-circle and Shift-click) and `control-panel-polish.js`.
Review crops: `codebase/output/review/retouch-gizmo/`. Look and feel is
Steve's to judge.

## November 8: Path points outside the photo stay grabbable (Steve's decision)

Steve decided that Path points and their Bezier handles placed outside the
photo must stay visible and grabbable. The October 27 containment repair had
bounded the shared Local/Retouch canvas to the photo, which also clipped
those points and stopped them receiving the pointer. While a Path (or a Path
draft) is selected in Local with its gizmo shown, the canvas now covers the
visible viewer again; the mask tint, exact mask, brush paint, sub-mask
comparison and the Path's own draft fill are still clipped to the photo, so
only the outline, points and handles reach past its edge. Retouch, Brush,
Gradient, Luma and hue masks keep the photo-bounded canvas from October 27.
No grade, mask arithmetic or export changed. Checks: `path-mask-interaction.js`
(out-of-image handle hit, drag and hover) and `hsl-overlay-review.js`.

## November 7: startup theme redraw

Theme changes redraw editor graphs only after editor state and elements have
loaded. This fixes startup warnings introduced by `bf220721`; empty Grade
graphs still redraw after initialization. No grading or output changes.

## November 3: Grade pause follow-up diagnostics (Batch 3d2)

Pause transitions now identify their request/control owner and action. Helper
hold changes also record all remaining owners, including overlapping holds;
worker status exposes those owners to settings-writer diagnostics. This is
logging only in `68f1145`.

The follow-up reproduces the failure on exact `68c3a1f` app source using
DSC06615.ARW's reusable copy and normal UI handlers: scopes CPU requests retain
middleware holds after the Library-tab click; helper 3/2, writer 1/0 and no
completed grade save. With logging, the outstanding owners are three
`POST /api/session/.../scopes` requests. The old real-session log has no owner
identity, so scopes are confirmed in the matching reproduction, inferred for
Steve's original interval rather than retrospectively proven.

Grade request holds are now revocable view leases. Leaving Grade/Proof,
hiding the page or closing the session revokes them; returning cannot revive
an old request's lease. Queued/active scope and overlay requests are cancelled,
and hidden Grade cannot enqueue more scopes. Input holds are serialized so
an acquisition cannot arrive after its release. Request exceptions still
release through `finally`. Grade render/gesture holds no longer gate the tiny
settings writes, so saving cannot wait behind its own scopes. Other owners
keep their independent holds. No memory allowance, processing or saved format
changes. Focused checks: 18 frontend scope/gesture tests and 74 backend
worker/writer/grade tests passed (the new save fixture's initial invalid root
was corrected).

The updated check uses the grid double-click, slider/typed-value events,
Library-tab click, F from the grid, Compare with 2L1B8631.CR2, a separate
keyboard tab-return trial and the normal Close control. It does not call the
Grade open/save/leave functions directly. Every queued save must finish within
one second, and both Compare panes must identify distinct finished pictures.

Final acceptance is **not passed**. On `4306c34`, the helper releases and the
save completes in 461 ms, but full screen times out at 60 seconds among 50
mixed files; Compare, the final keyboard trial and the settle phase are not
reached. Peak memory is 5.807 GB, outside the unchanged rule. Logs show photo
development waiting for memory admission, rather than a retained Grade pause.
An earlier fixed-code iteration reached full screen, Compare and keyboard
return but failed memory/unfinished foreground work, so it does not qualify
acceptance either. Further memory/loading work remains open.

Native RAW Single passes all 18 screen/native pixel comparisons and its memory
rule. The standard 90-second Library check with ten Single steps completes
pictures and passes memory, but still fails the existing drawing-gap limit
(3.942 seconds versus 250 ms). These remaining failures were recorded without
changing limits or expanding this pause fix. Full-suite results: 755 JavaScript passed; 2,997 Python passed, three skipped; zero failures.
The first full Python run found one outdated delivery-test substitute that did
not accept owner/Grade arguments (2,996 passed, three skipped). It now records
those arguments without weakening the delivery exclusions; its 16 focused
tests pass. The final Python suite follows that test-only correction.
Evidence: `codebase/output/quick-library-check/batch3d2-{baseline,exact-photo,grade-return}/report.json`,
`codebase/output/quick-library-check/batch3d2/report.json` and
`codebase/output/library-gpu-raw-single/1793682039136/comparison.json`.


## November 3: Grade gesture pause release (Batch 3d)

Canvas tools can consume pointer release before the old bubbling listener sees
it, leaving `client:grading` set: the helper and settings writer wait forever,
and a durably queued grade never reaches its sidecar. This predates Batch 3c;
shared-source clearing does not own this pause. Release now runs in window
capture, including cancellation/lost capture, and when leaving Grade or hiding
the page. Tool errors cannot skip it. Save errors still use the existing error
reporting and durable pending-write retry. No memory, pixel or file-format rule
changes. The focused before/after Grade-save, full-screen, Compare and pause
regression passes after failing on `9587a8c`. Full results and remaining unrelated
limits are recorded in [Photo Library](photo-library.md#november-3-grade-gesture-pause-release-batch-3d).


## October 31: long file names stay inside the Metadata rail

Steve saw the line scan's file name, and the "DNG import is experimental"
note under it, run past the left rail's edge. The name has no spaces, so it
could not break, and it widened the whole summary section. The summary now
keeps to the rail's width and long names break anywhere (`styles.css`,
`.source-summary`). Checked in the page: without the fix the box ended 10 px
past the rail; with it, inside.

## October 30: 100% zoom on wide photos

Steve saw the 297 MP line-scan DNG (72,480 × 4,096) disappear with
"[object Object]" when zooming in. This is not a regression; v0.9.1 fails the
same way.

At 100% (and at zooms whose processing size passes 8,192 px), the tiled GPU
path presents the whole frame in one texture. Grade requested WebGPU's default
8,192 px texture limit, so any picture wider than that failed on the GPU:
- the line scan;
- Steve's 50 MP Sony DSC00636.ARW, at 8,660 px;
- likewise 61 MP Sony and 100 MP Fujifilm files.

Those pictures fell back to the slower CPU preview. The CPU preview accepts at
most 16,384 px, so the line scan was refused. FastAPI's list-shaped refusal was
shown raw.

**Fixed:**
- Grade requests the adapter's own texture limit (16,384 on Steve's card), so
  pictures up to that width render at 100% on the GPU (DSC00636 checked, no
  CPU fallback).
- CPU previews are capped at 16,384 px: a wider picture shows that size scaled
  up instead of nothing.
- Status messages unpack every error shape.

Checks: JS fast checks (3 known failures); `performance/budget-route.js`
passed. `full-tier-preview.js` cannot run (known `importTestPattern` harness
defect).

**Open (design):**
- Pictures wider than the GPU's texture limit need viewport-only rendering at
  100% (draw only what is on screen, as darktable and Lightroom do). Until
  then, the line scan's 100% view is a 16,384 px CPU picture scaled up.
- Opening the line scan in Grade takes 20–30 s. Its backend process holds
  about 3.7 GB and spikes to 9.7 GB, so the app runs well over its 4 GB
  ceiling. See the Library scheduler design, section 7.3 (very large
  pictures).

## October 28: Graceful handling of old, damaged and newer grades (Steve, v1)

Prompted by the tone-slider change: every Library thumbnail failed because
stored grades still carried the removed Lift/Gamma/Gain and Shadow fields.
Fixed the same day (1b71ced): all saved data reads through one forgiving
reader (`projects.validate_saved`), and remembered Library errors retry when
the readable settings change. Steve wants the app to expect breaking changes
between versions and handle them gracefully. **Required for v1:**

1. **A picture is never blank because of its grade.** If a grade cannot be
   applied, the Library, Grade and Proof show the photo ungraded (the
   default look) with a clear warning badge, not an empty error tile.
2. **Keep what still works, section by section.** A section that cannot be
   read (a value out of range, a wrong type, a damaged local or mask) falls
   back to that section's defaults; every other section keeps its settings.
   The photo records which sections were not read and why.
3. **The user chooses.** A plain message names the sections and offers:
   **Continue without them** (save the working remainder), **Revert to
   original**, or **Leave as is** (keep showing the warning). Nothing is
   overwritten until the user chooses; the untouched original grade is kept
   as a backup alongside the photo so a later version can still read it.
4. **Newer grades are protected from older versions.** Every saved grade
   records the app version and a per-section format version. When a version
   opens a grade written by a newer one, it shows what it can, says the
   grade came from a newer version, and never autosaves over it without the
   user agreeing; the original is kept.
5. **Say when a look will change.** When an update removes or reworks a
   setting that a photo uses (as with Lift/Gamma/Gain on October 27), the
   photo says so in plain words. Pre-1.0 values may be dropped. The
   [December 18 decision](#december-18--preserve-the-look-of-public-1x-grades)
   supersedes the automatic conversion plan for public 1.x grades.

Applies everywhere saved grades are read: projects, Library settings files,
virtual copies, history, presets, stored Library pictures, batch export and
queued deliveries. Live edits stay strict. Brief:
`docs/technical/archive/briefs/codex-brief-graceful-grades-2026-10-28.md`.

### October 28 implementation record

- Saved-grade reader and persistence foundation: recover panel sections through
  `projects.validate_saved`, skip unreadable locals/repairs, retain notices,
  record writer/section versions, and block unapproved replacement. Project
  backups live inside the project; Library backups use grade history and the
  existing durable writer, including read-only-folder recovery.
- Checks for this commit: 22 focused reader/on-disk choice checks passed.
  The intended old rejection expectation now checks section recovery.
- Recovery choices now use the existing Library attention dialog for one photo
  or selected warnings; Single has an attention button and Grade/Proof share
  the existing source badge. Saving pauses while a choice is needed. Look-only
  notices can be dismissed without rewriting the grade. Source defaults are
  used for an unreadable whole grade; a frozen Retouch recipe that fails replay
  is individually skipped and named, never regenerated with another fill.
- Checks: 36 focused reader/choice/Library checks passed, plus four additional
  default/replay/dismissal checks. Electron shows four real-photo-copy tiles,
  three warnings, unchanged files on Leave and an original backup on Continue.
  Required JavaScript checks: 644 passed, two unrelated existing failures in
  `library-scenes.test.js` (decoder failure) and `library-single-ready.test.js`
  (missing HDRLibraryScreenPreviews). Final full-suite results are below.
- Design proposal for Steve: retain the existing attention dialog and badge
  styling, adding the same attention button to Single's caption. No restyling.

### October 28 completion record

Built the v1 graceful-grade mechanism and choices. Missing source metadata
keeps readable finishing settings; malformed Film Look preset values reach the
reader before frontend expansion. Batch results display the grade warning using
their existing results text; output rendering/encoding was not changed.

Final checks: 46 relevant recovery/project/Library checks pass (45 in the last
focused run, plus the named repair check after correcting its fixture name).
Three result-based preset UI checks and six portable-file checks pass. The
Electron driver passes with all four copied-photo tiles, three warning badges,
unchanged Leave bytes, and a backed-up Continue. Live repair engines and live
schema validation remain strict; saved unknown repairs now skip with their
original retained, and saved old schema projects show defaults with a warning.
Those two former rejection assertions were updated for this intended behavior.

Required full checks: JavaScript 648 passed, 2 unrelated failures remain
(`library-scenes.test.js` and `library-single-ready.test.js`). Python 2,664
passed, 3 skipped, 15 failed in the full run; the three relevant failures now
pass (source identity handling and the two intentionally changed expectations).
The remaining 12 are unrelated: five Windows timestamp/LRU cases, two alternate
stream cases, two Recycle Bin recovery cases, GPU nanosecond identity, the
already-known missing SourceReference luminance fixture, and the already-known
CaptureCache missing `defer_store` fixture. They were not modified or rerun.
No tolerances were changed, no installer was built and nothing was pushed.

Small review and logs: `codebase/output/graceful-grades/` (`grid.png`,
`warning.png`, `scan.json`, `js-tests.log`, `python-tests.log`,
`focused-tests.log`, `app-check.log`). This is the only review folder retained;
it can be deleted after Steve's review. The one downscaled shared photo is in
`codebase/output/test-photos/graceful-grades/` for reuse. Disposable test profiles
and scratch folders are removed. The final output-size result is recorded with
the local completion commit. Design remains proposed for Steve's review: the
existing-style attention button in Single's caption; all other warning surfaces
reuse existing badges/dialogs.

### October 28 recovery boundary and scan record

An unreadable project grade JSON now takes the default-photo/relink path rather
than failing as a grade. Explicit replacement backs up the untouched text.
Denoise recovery is per rendition, keeping the other lane. Both added checks
pass. Historical default values only suppress irrelevant notices; they do not
convert old features or change readable grades.

Read-only scan: 155,879 indexed source paths; 166 settings/project files read;
2 photo items and 21 projects would show a notice, chiefly used removed Film
Look/Tone settings and three unreadable grade formats. No file changed during
the scan. Four historical grades would also warn if restored. The three
protected projects were included. Full paths, affected panels and reasons are
in `codebase/output/graceful-grades/scan.json`. The reusable read-only scanner
is `codebase/tools/scan_saved_grades.py`; it opens SQLite in read-only mode and
does not start Library services, decode sources or enqueue writes.

### October 28 preset record

Presets now pass through the same saved-grade reader before application, with
readable group settings and explicit choices for damaged or newer data. Import,
export and rename retain writer/section versions; explicit preset replacement
keeps a content-addressed original file (or a browser preference backup).
Six portable-preset tests pass, including future-version round trips. The full
JavaScript run retains the two unrelated failures recorded above.

### October 28 export/Proof grade-notice follow-up

The two blocked protected-project drivers opened
`D:/Photos/Play_Raw/Fantastic light over village - AdamFromCanada/DSC00950.hdrfinisher`.
An isolated Electron observation confirmed the **Grade needs attention** dialog
and its Leave as is / Revert to original / Continue without them choices.
The active retired fields were `global_adjustments.{hdr,sdr}.film_look.` plus
`print_strength`, `print_toe`, `print_shoulder`, `color_density`, `red_response`,
`green_response`, `blue_response`, `highlight_desaturation`, `shadow_desaturation`,
`bloom_amount`, `bloom_sensitivity`, `bloom_highlight_detail`; also HDR
`film_look.halation_sensitivity` and HDR `lift`, `gamma`, `gain`.
Both Film Look sections are enabled at strength 100; print strength is 62,
HDR bloom amount 8, SDR bloom amount about 6.44. The notice is warranted.

The saved-grade reader now excludes retired Film Look warnings when the section
is off, and excludes print toe/shoulder, bloom and halation sensitivity when
their historical effect gates were off. Strength zero remains quiet. This
changes notice accuracy only; it restores no retired processing or migration.
The two drivers share one role-and-choices helper that clicks **Leave as is**,
without saving or dismissing the warning permanently. Proof now prints its own
PASS line after completing its diagnostic and records the observed notice.

`export-file-browser-interaction` imports a disposable fresh `hdr_headroom.tiff`;
its failure is a hidden `#jpeg-chroma-subsampling` select, not a popup. It remains
unchanged under U1 in the October 24 remediation plan. No Retouch, export or
Proof processing, timeout, limit, or dialog design changed.

Validation: required JavaScript checks: 650 passed, the same two Library
failures (`library-scenes` decoder failure and missing `HDRLibraryScreenPreviews`).
Python: 2,715 passed, 3 skipped, 3 unrelated failures: preset header source
contract, Library RGB publication guard, and the Retouch Library cache test's
missing `defer_store` keyword. The 18 new active/inactive Film Look cases pass.
Only the three requested drivers ran, one at a time in 2560x1440 Electron:

- Proof: `PASS proof-grade-diagnostic`, both AVIF gain map and Ultra HDR JPEG.
- Preview/export: `status: complete`; `pixelsPaired`, `tone`, `masks`, `peak`
  all true, `projectUnchanged: true` (with `--enforce`).
- Export/file-browser: U1 remains; `selectOption` times out because the JPEG
  subsampling control is not visible. No dialog intercepts it.

Logs and comparison result: `codebase/output/grade-notice-fix/`. All three
protected project SHA-256 hashes match their pre-run values. DSC00950 still
shows its warranted notice; both protected DSC00264 test projects and the
fresh disposable export TIFF are quiet. Large captures, temporary source/cache
copies, the disposable export fixture and this run's pytest TEMP tree were
removed; referenced comparison crops and result files remain. Scratch output
is below 1 GB after cleanup.

## October 27: Tone sliders replace Lift/Gamma/Gain (Steve's decision, v1)

**Naming rule for the whole app.** "Exposure" always means an equal change in
stops: every pixel by the same ratio, never curved. A slider named after a
tone (Blacks, Shadows, Midtones, Highlights) is a curve on that part of the
range that fades smoothly and leaves the other tones alone. Tone ranges are
measured in stops from middle grey, so a name means the same in HDR and SDR.
Tools that look at the surrounding area (none yet) get a different kind of
name. Research and reasoning: chat of October 27 (Lightroom, Capture One,
Resolve, darktable, DxO).

**Global Tone, for v1 (HDR and SDR alike):**

| Control | Behaviour |
| --- | --- |
| Exposure | Unchanged: equal change in stops. |
| Contrast, Pivot | Unchanged. |
| Blacks | Moves the dark end of the range. Replaces HDR "Shadow / Black" (`shadow_lift`) and SDR "Shadow". |
| Shadows | Brightens or darkens the shadow zone in stops. Leaves black alone. Center and Width set the zone. |
| Midtones | Same for the middle zone, black and white held. Center and Width. |
| Highlights | Same for the bright zone. Leaves the brightest tones alone, so it never moves the peak that Highlight compression measures. Center and Width. |
| Highlight compression | Unchanged. Owns the bright end; no Whites or Highlight Recovery slider. |

- Shadows, Midtones and Highlights keep the Pivot/Range work from
  Lift/Gamma/Gain, renamed Center and Width, shown in stops, so people who do
  not use curves can aim at the histogram directly. While dragging any of
  them, the histogram shows the zone being changed.
- The separate Lift/Gamma/Gain group is removed in both lanes. SDR's
  display-referred Lift/Gamma/Gain maths goes; both lanes use the stop-based
  zones. Existing grades that used Lift/Gamma/Gain or Shadow change; pre-1.0,
  no migration.
- Tones never swap order at any setting (existing HDR rule).
- Local adjustments already have Blacks/Shadows/Midtones/Highlights in stops
  with fixed zones, and SDR Match fits through them. For v1 they stay as they
  are. Open: whether Local Highlights should also leave the brightest tones
  alone and gain Center/Width (this changes Match's fitting).
- HSL Luminance under this rule (rename to Exposure, add Shadows/Highlights per
  colour) is not decided.
- Brief (done, archived): `docs/technical/archive/briefs/codex-brief-tone-zones-2026-10-27.md`.

**Built October 27 (Claude), awaiting Steve's by-eye review.**
- Maths (CPU `adjustments.py`, GPU `webgpu-shaders.js`, limits in
  `gpu-params.js`): stops are measured from 0.18 in each lane's working
  space (scene-linear for HDR and generated SDR; display-linear for the
  zones in SDR, which run where Lift/Gamma/Gain ran, after SDR highlight
  placement, so SDR white sits about 2.5 stops above). Blacks multiplies by
  2^(stops) on the darkest tones, full at -7 stops and none from -3. Each zone
  adds stops x (1 - smoothstep(0, Width/2, |stop - Center|)).
- Defaults (same both lanes): Shadows -2.5 / 5, Midtones 0 / 4, Highlights
  +1.25 / 2.5 (Center / Width, stops). Highlights ends at SDR white and below
  HDR speculars.
- **Scale (Steve, October 27): every tone slider is a strength, -100 to
  +100.** Blacks 100 = 2 stops on the darkest tones. A zone's 100 is the most
  it can move its centre without tones swapping order (0.6 x Width/2 stops:
  1.5 Shadows, 1.2 Midtones, 0.75 Highlights at default widths; wider zones go
  further), so the whole slider travel is useful. Center and Width stay in
  stops (EV).
- Tone order: where overlapping zones would still fold the curve (slope
  below 0.1), all three shrink together just enough. A single zone at
  +/-100 is never reduced.
- Zones are part of Tone (Tone's bypass and Reset). The Lift/Gamma/Gain group,
  `primaries_section_enabled`, `shadow_lift` and SDR `shadow` are removed; GPU
  slots 4-7 and 54-59 are renamed, not moved. Hovering a zone tile shows its
  band on the scope (HDR band now at project reference white x 2^stop, the
  correct grey placement; SDR on the encoded signal).
- In HDR, Highlights works under Highlight Compression, so its visible effect
  is small, especially on an SDR screen. Judge on an HDR display.
- Affected real projects: one, the virtual copy in
  `D:\Photos\Play_Raw\Sunset on ferry -silicoid\IMG_3129.CR2.hdrf` (HDR Lift
  0.105, Gamma 0.555, Gain -0.22). Its HDR grade loses those values on open.
- Checks: fast JS and Python (known Library failures only); new
  `tests/test_tone_zones.py`, `tests/tone-zones.test.js` (GPU and CPU limits
  identical) and `tests/tone-zones-delivery.js` (GPU finished pixels equal CPU:
  HDR mean dITP 0.03, SDR mean dE2000 0.007; Proof equals export; peak 975
  nits, rerun after the strength scale). Review page:
  `codebase/output/tone-zones/index.html`.

## October 28: HSL performance investigation completed

Measured first, then fixed two main costs without changing selection mathematics
or quality. New drag inputs were retiring exact GPU work before a picture could
finish. Global HSL and active Local hue masks now finish the current interactive
snapshot, then take the newest input; source, lane, geometry and release still
cancel obsolete work. Local hue selection also processed offscreen pixels. A
single hue leaf now processes the requested tiles plus the full supported
Edge/Feather neighbourhood, with frame-anchored grids and source-relative offsets.
Fixed maximum padding preserves source preparation during Edge/Feather drags.
Combined masks retain their existing route. No shader or parameter-slot changes.

Targets proposed before measuring: defaults within 10% of earlier Fit/100%
timings; Edge +3, Feather 8, detail 75 at least 24 frames/s at Fit/100% on 24 MP;
paired changes within 10% count as noise. Existing picture tolerances unchanged.
The brief's Balanced Rock is actually 3464 x 5202 (18 MP), so also measured a
true 6024 x 4024 (24 MP) photo and 7968 x 5320 (42 MP). Both lanes, default and
non-default edges, Fit/100/400%, selection controls, grade sliders and navigation
are covered (the additional 24 MP pair covers Fit/100%).

Completed pictures per second during Range/Edge/Feather/detail drags, non-default
edges, SDR/HDR across the measured photos:

| Action | Before | After |
| --- | --- | --- |
| Global HSL at 100% | 0 | 14-20 |
| Global HSL at 400% | 0-5 | 26-35 |
| Local hue mask at 100% | 0-2 | 9-14 |
| Local hue mask at 400% | 0-3 | 51-56 |

Fit remains about 50 frames/s (Global 43-50, Local 48-53). Local 400% settled
selection-edit median fell from 176 to 44 ms; Local 100% from 169 to 130 ms.
Global 100% settled selection-edit median remains about 61 ms: pacing makes
completed pictures visible rather than making each calculation faster. For
example, Balanced Rock Global SDR 100% range previously dispatched 552 copies
of each selection pass but displayed zero frames; afterwards 504 copies display
20 frames. On 42 MP HDR, Local selection shrinks from 42.4 MP to 7.1 MP at
100% and 1.38 MP at 400%, reducing 11 bands to two or one.

The 100% target is **not met**. True 24 MP non-default Global drags give 18-19
frames/s (Luminance 18, unrelated Exposure 23); Local selection gives 9-12,
while Local Exposure reuses the mask at 54. Global Exposure changes the source
and correctly rebuilds the Local mask (9-10 frames/s). Global per-tile selection
and Local multi-band preparation remain costly. Defaults also do not consistently
restore the earlier 27-28 frames/s Luminance result. No coarser preview or skipped
edge controls were used to meet a target.

Navigation measured separately, including deferred refinement rather than just
Ready on the old picture: native pan response stays about 13 ms and finishes
refinement in 149-160 ms, including the existing 140 ms delay. Native zoom
refinement remains about 180-190 ms. Fit-to-55% zoom varies with source preparation
(about 0.06-0.49 s with non-default edges; first/default cold runs can exceed 2 s).
Global CPU Show selection remains slow (roughly 0.5-1.8 s). Local Show mask after
navigation regressed from a native median 26 to 124 ms (range 25-158 ms); the
regional cache/overlay handoff needs follow-up. One 42 MP Fit overlay took 550 ms.
Keep these visible rather than describing every operation as faster.

Commit records:

- Measurement driver and stale packing assertion: registered
  `codebase/tools/hsl-performance.js`; replaced the obsolete literal PARAM_COUNT
  assertion with behavioural all-13-channel/32-range coverage, including the last
  edge field. Baseline matrix saved before changing preview code.
- Drag pacing: focused pacing/packing/coordinator checks pass. Native shared
  selection GPU/CPU checks pass; reviewed the non-default 423% seam reproduction,
  no tile lines seen. Fast suites have only the Library failures named below.
- Regional Local selection: 24 real-GPU comparisons on 18/42 MP, SDR/HDR,
  100/400%, Edge +3/-3/+0.75, Feather 8, detail 75 have nonempty visible coverage
  identical to the full-mask route (mean/p99 difference zero). Global and Local
  HSL delivery checks pass existing neutral-relative colour limits; hue-mask
  delivery passes its perceptual limits; Proof equals export and the 1000-nit
  ceiling holds. Steve approved the longer validation on October 28.
- Closeout: final before/after matrices and eight navigation-only paired runs
  complete. Driver now records immediate response and deferred refinement
  separately; syntax and diff checks pass. Brief archived; unfinished speed
  targets remain under Open work below.

Final fast checks: JS 644 pass / 2 unrelated failures (library-scenes GPU fallback
fixture decoder failure; library-single-ready missing HDRLibraryScreenPreviews).
Python 2657 pass / 3 skip / 2 unrelated failures (RGB SourceReference fixture lacks
luminance; native-source CaptureCache mock lacks defer_store). No tone code edited.

Repeatable driver: `codebase/tools/hsl-performance.js`. Raw timings, GPU pass
counts, crop comparisons and check logs: `codebase/output/hsl-performance/`.
Use `navigation-before/after-*.json` for navigation; original baseline navigation
had artificial wait floors. True 24 MP baseline uses the same build with old
pacing and full-mask processing restored in the page (`--baseline`). Archived
brief: `docs/technical/archive/briefs/codex-brief-hsl-performance-2026-10-27.md`.

## October 27: HSL selection edge controls

The shared selection now accepts Edge grow/shrink (−8..+8 source pixels),
Feather (0..16 source pixels), and Edge detail (0..100, default 50). Zero
Edge/Feather and detail 50 preserve the existing selection exactly. The
GPU and CPU use the same operations; HSL colour response curves are unchanged.
Grow/shrink operates on coverage, then a Gaussian softens it. Subtracted
colours and the neutral floor cap shaped coverage so growth cannot fill
excluded areas. Detail changes guided-filter regularization; 0 ignores the
lightness guide. Preparation stays independent of all three controls.

Spatial reach adds ceil(abs(Edge)*scale) + ceil(2*Feather*scale) to the existing
halo, including Local hue bands. Edge passes reuse the two coefficient
textures, so scratch bytes per pixel do not increase. The packed HSL channel
stride is 140 floats (32 ranges retained; Edge/Feather in 6/7, detail in 136).
Missing saved fields use defaults; no migration code.

Built: Global channel sliders below Softness, Local hue-leaf sliders, plain
source-pixel readouts and tooltips, reset/history/saving through the existing
controls. The Local single hue-leaf Show mask uses the existing applied-mask
GPU overlay (as Luma already did), with the render's lane and tiles; this path
requires default geometry. Combined masks and transformed geometry still use
the existing CPU overlay. Global Show selection includes all controls through
the shared CPU engine, but remains a 1600-pixel overlay enlarged at zoom; it
has not yet been made an exact view of the applied GPU selection.

Checks: native GPU/CPU selection passes for full/half scale and halo tiles,
including maximal/fractional settings. GPU tile interiors equal the whole
frame exactly (no row/column discontinuity); range and edge edits reuse
preparation and pass the proposed timing allowance. CPU defaults equal the
previous formula exactly; saved values and Global/Local equality pass.
Real-app tiled 423% review captures cover both −2 and +0.8 EV, HSL off,
defaults, Edge −3/+3, Feather 6, detail 0/100, and Show selection:
`codebase/output/hsl-edge-controls/index.html`. Inspected crops show no tile
line. These screenshots are visual evidence, not a numeric full-photo
preview/export comparison.

Fast checks: JavaScript 639 passed, two unrelated Library failures (decoder
fallback; missing HDRLibraryScreenPreviews). Python 2640 passed, three skipped,
three unrelated failures (stale literal PARAM_COUNT assertion, missing Library
SourceReference luminance fixture, retouch Library mock missing defer_store).
The focused selection Python tests pass. Before Steve's hold, the non-default
Global full-photo delivery check passed within the existing perceptual margin,
with identical Proof/export bytes and the ceiling intact. The Local run was
interrupted on request; it is not a pass.

**Open (Steve, October 27):** review the page before running final export/Proof
and ceiling validation once. Hold those checks until Steve approves the look;
keep the brief active. Also resolve the remaining Global and combined/fallback
Local overlay fidelity limits above before claiming every overlay route matches
the applied native selection. Library-specific output validation and cold
interactive timing on large photos remain unverified for this change.

## October 27: HSL selection fixes after Steve's review

- Horizontal line at magnified zoom (Balanced Rock, Yellow Luminance -2 EV,
  423%): the tile planner did not give tiles the selection's halo when HSL was
  the only neighbourhood tool. Fixed (b08d47d); the selection now declares its
  halo. Reproduce with `codebase/tools/hsl-seam-repro.js`.
- Bright-spot protection removed (Steve's decision). It excluded pixels about
  23% brighter than their 5x5 surround, plus darker rims of mismatched colour,
  so darkening left harsh bright dots that no range could select. Small bright
  spots now follow their surroundings for both Global HSL and the Local hue
  mask. Brightening a colour now also brightens tiny bright edges beside it;
  the Highlight compression ceiling is unchanged. Tests now expect bright edges
  and specks to be selected with their area. Crops:
  `codebase/output/hsl-seam/index.html`.
- A bypassed tool hides what it draws on the picture: HSL Show selection
  (Global; Local when the adjustment or Local Adjustments is off), Vignette
  overlay and centre handle, and Local mask overlays and handles when Local
  Adjustments is off. Denoise's Show noise already followed its bypass.

**Open:** visual review and held output validation, plus overlay fidelity limits (see above).

## October 27: Local hue mask on the shared selection (Stage 2, validation ongoing)

The Local hue mask now selects with the shared Light selection from the lane's
picture just before HSL, like Global HSL. GPU: `loadGpuHueLeaf` builds the
leaf from the render's own source and settings (whole frame, tiles' region,
or as a leaf of a combined mask), in 4 MP bands with the selection's reach as
overlap, into an r16float mask; entries are keyed by lane and everything
above HSL. CPU: the grade passes its HSL stage input to the local stack
(`hue_mask.stage`); mask endpoints capture it with `capture_stage_input`
(they carry no lane, so they use HDR; renders use their own lane). The hue
picker samples the same picture for the current lane. Unsampled leaves stay
empty, also inverted. The old source-pixel route (0c9b407: bilateral fields
cache, native reduction) is removed; old-route tests were rewritten.
`HDRHueMaskSharedSelection = false` switches only the GPU producer off.

Checks: hue-mask-delivery passes; hue-mask/HSL/local Python tests pass;
`hsl-selection-delivery --local` stays within the agreed margin (HDR +0.14,
SDR +0.03 over the neutral gap; ceiling holds). Local app crops at 100/272/527%
in SDR and HDR, and 15/21 degrees in SDR, were captured on tiled GPU renders;
the logs show GPU hue leaves. The comparison page is
`codebase/output/hsl-smoothing-built/index.html`; Local before images are from
the old route. Reviewed app crops show smoother brightening, with fine branches
and edges retained. Show mask captures at 100/272/527% show no visible tile
seam, but do not establish an exact match to the applied mask: the overlay is a
separate HDR-lane CPU mask at Fit resolution (675 x 1013 on this photo), enlarged
at zoom, whereas the picture uses lane-specific GPU tiles.

Local timings on copied photos, SDR (seconds): the tool's enable/first
preparation measurement was 0.041/0.045 at Fit/100% for 24 MP, and 0.033/0.042
for 42 MP. The mask was set up before these measurements, so they do not prove
cold preparation time. Range changes were 0.042-0.054 / 0.129-0.141 at 24 MP,
0.039-0.053 / 0.135-0.169 at 42 MP. Local Exposure drag remained live at about
31 frames/s. The 24 MP target was about 0.3 s; these measurements are below it. The old 24 MP route measured 0.52 s at Fit and 1.3-5.8 s at 100%.

The delivery test's full-size Proof/export mismatch is a stale Proof cache:
its key omits the session's Local adjustments when the request omits edit
revision (the app supplies a revision). The retained Local Proof files equal the
previous neutral exports byte for byte on both GPU and CPU. Fixed with
Steve's approval (October 27): the Proof cache key now includes the Local
adjustments the render applies, like Denoise. Only reuse changes, never pixels.
Checked: `hsl-selection-delivery --local` (full-size Proof now equals the
export on GPU and CPU), `hue-mask-delivery`, `proof-size-interaction`, and the
Proof signature/identity Python tests.

**Still open (Stage 2):** Show mask must display the exact applied Local hue
mask at each zoom and lane, including tiled views. Cold first-preparation
timing has not been isolated.

## October 27: shared colour selection built for Global HSL (Stage 1)

Global HSL now selects through the shared Light selection
(`frontend/hsl-selection-gpu.js`, CPU reference `hsl_selection.py`), on the
GPU first. Before the base pass a fields pass renders the picture exactly as
HSL receives it (after exposure, white balance and colour edits) and the
selection runs on it; the base pass then reads one coverage per active
channel instead of judging each pixel alone. Distances are source pixels
converted by the processing scale (chroma averaged over 4x4 source pixels,
Gaussian sigma 4 source pixels, guided filter radius 4; the bright-edge
protection was removed later the same day, see above), so Fit, every zoom, tiles and export select the same area of the photo.
The coarse grid is anchored to the frame, and the tile halo includes the
selection's reach (36 processing pixels at 100%), so tiles match the whole
frame exactly. Whole-frame renders reuse the selection per canvas until the
source or anything above HSL changes; HSL's own sliders and later stages
reuse it. Range edits redo only the selection, not the preparation. A cached
selection counts only once the frame that wrote it is submitted. Tiles
recompute their own selection each render (measured cheap, below). The
memory planner counts 80 bytes per pixel for one to four channels.

The CPU fallback runs the same maths at its own processing scale. CPU strip
rendering refuses active HSL (it reads a neighbourhood) and renders whole
frame. Show selection for Global HSL uses the same maths at a 1600-px proxy
(was per pixel at 1000 px); it is not a readback of the GPU frame, so at
other sizes it can differ in fine detail, not in what is selected. HSL at
neutral is unchanged: no channel is packed and the route is skipped.

Design choices not settled by Steve's decisions, chosen closest to Lightroom:
the Uniformity target hue is still taken per pixel (Uniformity pulls hues
together, so noise there does not speckle); Local HSL inside a Local
adjustment still judges each pixel, since only Global HSL and the hue mask
were in scope. `HDRHslSharedSelection = false` switches the route off.

Checks: shared-selection engine GPU against CPU (full, reduced scale, halo
tile): mean difference below 0.0000001; `hsl-integration` passes (SDR mean
0.92, HDR mean 0.77, peak 990 nits); new `hsl-selection-delivery` on a copy of
Balanced Rock passes. That photo's full-size GPU and CPU RAW exports already
differ with HSL neutral (HDR mean 1.80 / SDR 0.81, outside the general
limits; existing, not investigated). Proposed and used tolerance: active HSL
may add at most 0.15 mean and 0.5 p99 to that neutral gap, well below the
just-noticeable level; it added 0.00 HDR and 0.02 SDR. Every file stays under
1000 nits and full-size Proof equals the export. `gpu-delivery-smoke`,
`hsl-overlay-review` and `hue-mask-delivery` pass.

App review (SDR and HDR, 100/272/527%): the bush and flowers brighten evenly
without speckle, branches stay sharp, no glow onto rock or sand. Lift with
Yellow +0.80 EV, measured on the pixels the old route lifted: bush +0.58 EV
(before +0.64), flowers +0.44 EV (before +0.65); whole-crop average unchanged
(bush +0.42 vs +0.41, flowers +0.26 vs +0.27). Same as the Light test page.
Timings (settled render, SDR, s): 24 MP Fit first preparation 0.03, range
change 0.03; 100% range change 0.05 (old route 0.03). 42 MP Fit 0.04/0.03,
100% 0.06 (old 0.04). HSL Luminance drag: 28 frames/s (old 29) at 24 MP,
27 (old 28) at 42 MP.

## October 27: Library return check after HSL / hue work

One disposable-profile app run used 25 copied 42 MP badminton RAWs and a copy
of Balanced Rock, with Global Yellow 15/21 degrees, +0.80 EV, uniformity 0%,
amount 100%, and Local hue 109 degrees, 24/41 degrees, neutrals 4%, +1.05 EV.
No live database or original-photo folders were written. The warmed skip-Grade
return showed first/25th pictures in 0.25/0.46 s; after Grade, 0.37/0.55 s.
Both app screenshots were reviewed: all 25 cells contain pictures. These are
embedded camera previews, not finished thumbnails. Grade reached an exact
frame before leaving; cancellation during pending preparation was not exercised.
The first return was 46%
slower (0.12 s), outside a proposed 20% paired-run allowance, but below the
1.46 s ordinary-folder baseline. One pair does not establish a regression.
Cold copied-folder rows took 6.64 s to become usable; first/25th pictures took
6.96/7.55 s. No clear Grade-return cause was established, so no Library fix
or Library PRD change was made.

The read-only 12:40-12:48 Bangkok log extract places the reported 12:43 events
immediately after app startup. HDR Test Images had 3.48 s Library GPU wait;
first picture was 4.39 s. Play_Raw first/25th pictures were 1.04/11.62 s.
The 8.99 s reconciliation and 41.22 s startup upkeep overlap those requests;
that timing alone does not prove upkeep caused the delay. Five failed picture
attempts all name Balanced Rock and unreadable saved edits. No compatibility
repair was added under the pre-1.0 rule. These log timings do not implicate
Grade selection preparation: Global selection is still inline in the current
shader and Local hue preparation still runs on the CPU. Cancellation/yield
for the new inactive engine remains open with its app integration.

Reproduction: `tools/hsl-library-return-review.js`, through the disposable
Electron launcher, expects 25 copied ARWs in `output/hsl-library-return/ordinary`,
an empty sibling folder, and a copied `IMG_0114.CR2`; set the launcher's
`HDR_FINISHER_ELECTRON_TEST_USER_DATA` to a fresh disposable profile.
`tools/hsl_library_log_window.py` reads the explicitly dated Bangkok log window.
Reviewed captures and JSON: `codebase/output/hsl-library-return/index.html`.
This does not complete the shared-engine app screenshots, zoom checks, drag
speed or bush-lift measurements; no smoothing appearance claim is made.


Batch validation: JavaScript fast checks ran once (637 passed, two known
failures); Python fast checks ran once (2,632 passed, three skipped, two known
failures, 8m29s). The four unchanged failures are `library-scenes`,
`library-single-ready`,
`test_rgb_description_precedes_pixels_and_keeps_publication_guards[None]`, and
`test_library_native_source_uses_same_repair_before_reduction`. New CPU
selection behavior checks passed. The isolated GPU selection driver passed;
its initial WGSL compiler-name/conversion errors were corrected before commit.
The disposable Library comparison completed and its three screenshots were
reviewed. No production render path changed, so strict finished-image checks
were not run; they remain mandatory before activation. Validation stayed
within Steve's 75-minute allowance. No push was made.

## October 27: shared colour-selection decision and staged implementation

Stage 2 partial implementation: Local hue controls now adapt directly to the
inactive shared engine through `selectHue(leaf)` / CPU `select_hue`. Hue,
half-range, smoothness and saturation floor map to one ordinary HSL range.
The real-GPU driver verifies exact equal coverage at equal Global/Local
settings and an empty unsampled hue mask, without rebuilding preparation.
Shipping Local hue-mask compilation remains active on its old CPU source route.
Replacing that route, stage-input picking, mask algebra, native overlay and
all delivery consumers remains open; this adapter is not app integration.

Steve chose Light from 7489135. Both Global HSL and the Local hue mask must
select the image immediately before global HSL, after exposure, white balance
and upstream colour edits (Option A). HSL corrections and Local Exposure reuse
prepared selection data; upstream changes invalidate it. Existing hue masks may
change selection before 1.0; no migration is wanted. Keep both control layouts.
A future Local colour wheel must require only a frontend change.

Stage 1 partial implementation: the isolated GPU component
`frontend/hsl-selection-gpu.js` accepts a native pre-HSL D65 linear-sRGB
texture. It area averages relative Oklab chroma at quarter resolution and
Gaussian smooths it (sigma 1 coarse pixel, about eight source pixels).
Selection is interpolated to native pixels, refined with a 9x9 luminance-guided
filter, and protected against bright edges and chroma disagreement. Included
and subtracted ranges, neutral exclusion and circular targets share that path.
The CPU reference is `hsl_selection.py`. Neither component is loaded by the
app; Global HSL still uses the current pointwise shader. This is infrastructure,
not a completed speckling fix.

The isolated GPU check passes noisy-patch smoothing, neutral boundary and
bright-fringe rejection, CPU coverage agreement and preparation reuse and
invalidation. Coverage mean difference was below 0.000001; these engineering
coverage checks do not establish finished-image perceptual acceptance.
Shipping shaders, tolerances and Highlight compression are unchanged.
Batch fast-check results are recorded in the Library return note above.

Still required before activation: split the production base pass at pre-HSL;
native selection ownership, memory admission and cancellation; transport into
Global HSL, tiles, reduced preview, Show selection, CPU fallback, export, Proof
and Library pictures. App screenshots at 100%, 272% and 527%, 24/42 MP speed,
bush lift comparison and strict finished-image checks remain open. Native
temporary-texture cost and first-preparation latency are not accepted for app
use. The previous Local comparison compounded smoothing and used different
settings/lanes; it does not establish that current Local selection is better.


## October 27: Global HSL investigation (Part 2 remains open)

Using a disposable Electron profile and a copy of Balanced Rock, reproduced the
Global Yellow +0.80 EV report in HDR and SDR at 100% and 272%, with the
adjustment on and bypassed. The photo starts from default grade. The Local hue
recheck used hue 109°, range 24°, smoothness 41°, exclude neutrals 4% and
Local Exposure +1.05 EV; the sampled vegetation appeared smoother. Matched
whole-window captures and their limits: `codebase/output/hsl-smooth/part2-investigation.html`.
The capture scripts are `codebase/tools/hsl-smoothing-review.js` and
`codebase/tools/hsl-smoothing-local-review.js`.

A CPU-only experiment, outside the app, applies the Local hue preparation to
the actual Global HSL input on one cropped, single-range recipe. On a synthetic
noisy-colour/neutral/bright-fringe example its selection standard deviation
inside the patch fell from 0.150 to 0.000, and the fringe mean from 1.000 to
0.000 (`codebase/tools/hsl_smoothing_probe.py`). This is a candidate, not an
integrated feature or an acceptance test.
It does not handle all recipes and has not established GPU/CPU/export agreement,
native-pixel scale across preview levels, selection-overlay agreement, or the
24 MP responsiveness target. Global HSL remains pointwise and unfixed.
The disposable Electron captures and CPU diagnostic ran; no GPU/export
acceptance check is claimed for the candidate. Fast checks: 637 JavaScript
and 2,628 Python passed, 3 Python skipped; the four known failures remain
`library-scenes`, `library-single-ready`,
`test_rgb_description_precedes_pixels_and_keeps_publication_guards[None]`
and `test_library_native_source_uses_same_repair_before_reduction`.

## October 27: Show selection containment repair (Part 1)

Reproduced Steve's Balanced Rock / IMG_0114.CR2 Global HSL Yellow report in
Electron at 113% before editing: the fixed, body-level image darkened Metadata,
Control Panel, toolbar and scopes, then survived return to Library. HSL now
mounts inside the clipped primary photo pane and follows the shared preview
placement hook on zoom and pan. Selection uses a translucent cyan tint;
unselected pixels remain transparent rather than darkening the photo.
Disclosure changes and workflow navigation clear the pressed state and reject
late responses. Existing session/lane/Global–Local–Retouch identity guards remain.
The Local canvas used by hue masks, Luma and Retouch source indicators is also
bounded by the photo/viewport intersection rather than the viewport alone.
Luma's GPU overlay now also explicitly requires Grade, and workflow navigation
clears the Local overlay button and schedules removal of baked Luma tint.
No grade or export arithmetic changed.

The focused Electron check passes sampled panel, toolbar and scope pixels,
photo alignment at Fit, 75%, 100%, 113% and 125%, collapse, another section,
mode change and return to a populated disposable Library. A tightened pass keeps
selection active throughout zoom/pan, checks SDR, and checks Proof/Export cleanup;
it passes. Whole-window
before/after screenshots: `codebase/output/hsl-smooth/index.html` (reviewed).
The initial harness used a non-desktop import grant; corrected to the desktop
bridge. A subsequent check used the wrong Tone selector; corrected to hdr-tone.
The completed check passes. The screenshot page states the Library comparison
limits; it does not establish an ordinary-folder speed result. Fast checks ran once: 637 JavaScript passed, 2,628 Python passed and 3 skipped
(Python 8m16s). The four supplied known failures remain: library-scenes,
library-single-ready, test_rgb_description_precedes_pixels_and_keeps_publication_guards[None],
and test_library_native_source_uses_same_repair_before_reduction. None was
investigated, changed or rerun. The later Local workflow guard was covered by
the final focused Electron check; the fast suites were not repeated. That
check initially used a pending Luma row incorrectly; it now authors a valid
range and commits mask content, and passes.

**Still open from this brief:** Part 2 global HSL smoothing, native selection
reuse and speed measurements; Part 3 matched ordinary
folder timings and the October 27 12:43 log investigation. The earlier Green
channel crop observation does not close Steve's Yellow / +0.80 EV report.
Native HSL guide transport would alter shared shader resources and requires
strict preview/fallback/export validation. Estimated complete validation,
including native real-photo checks: 35–45 minutes; Steve subsequently authorized
continuing Part 2 with that estimate. No Part 2 rendering change or Part 3 conclusion is claimed.


## October 26: GPU Denoise preparation

Noise measurement now runs on the renderer's graphics card for Grade, Library,
GPU export and Proof. The CPU remains the fallback for an unavailable, failed
or insufficient-memory GPU. Export no longer performs CPU noise measurement
before entering the GPU queue. Bounded source windows retain actual pixels:
at most 1 MP, without resizing; the host fits only compact GPU statistics.
Reconstruction and Highlight compression arithmetic are unchanged.

Measurements are kept as versioned JSON in the managed Library preview cache.
They survive visits and restarts while that cache is retained. Identity includes
source pixels, size and resampling geometry, excluding finishing controls and
HDR/SDR names. Full-size Grade/export/Proof share the native source measurement;
reduced pictures measure their own pixels. Authored SDR bases stay separate.
Clearing/evicting preview data or changing source interpretation requires a new
measurement. GPU allocation respects the existing memory budget and Library
admission; repeated requests within a page share work. Proof inherits its source
owner's identity, with a distinct identity for a reduced source.

Proposed before implementation: finished SDR mean Delta E 2000 <1 and p99 <3;
finished HDR mean Delta E ITP <1 and p99 <3 against the current CPU measurement.
Steve allows approximate measurement and CPU/GPU differences; preview and export
must agree perceptually. No per-pixel colour maximum; Highlight compression is
an exact ceiling allowing only encoder rounding. All 13 existing Denoise corpus
cases passed at two strengths in both renditions: worst HDR mean 0.152/p99 2.350,
SDR mean 0.012/p99 0.124. Existing GPU reconstruction parity and Full-tier Denoise
checks passed. Real 42 MP RAW preparation: CPU 809–969 ms, GPU 169–176 ms (about 93 ms
compute), two matched runs excluding RAW development. Fallback delivery also
keeps/reuses the native measurement; no usable GPU is required to retain it.
Final fast-suite results and focused reruns are recorded in the
[Library status block](photo-library.md#start-here-library-responsiveness-status-october-26-2026).

**Photo framing (October 24, 2026).** Background retains the viewer-surround
preference. Frame authors the saved two-layer photo frame with grouped undo/redo;
Fit includes it and 100% retains photo-pixel mapping. Requirements and validation
belong to [Export and Proof](export-and-proof.md#8-photo-framing--requirements-recorded-october-24-2026).

**Toggle knob (October 24, 2026).** Shared on/off switches use Steve’s darker v002 transparent Blender knob render over the existing recessed track, chosen to make its shading easier to see on Steve’s HDR screen. The track remains 46 by 20 px; the 24 px knob extends slightly above and below its rails. Checked state, focus and keyboard behaviour remain unchanged; knob motion respects reduced-motion preferences.

**Panel alignment (October 24, 2026).** Left and right rails remain adjustable on Grade, Proof and Export. The logo, File menu and left-panel content share a consistent leading edge. The Control Panel title occupies the shared preview-header height with a divider immediately beneath it; Global / Local / Retouch remain full-width tabs.

- **Owner:** Steve
- **Master PRD:** [PRD](../PRD.md)
- **Last status check:** October 23, 2026, HSL integration against the code.
- **Code:** backend `adjustments.py`, `detail.py`, `finishing.py`,
  `local_adjustments.py`, `mask_softness.py`, `mask_work.py`,
  `denoise_adaptive.py`, `sdr_match*.py`, `sessions.py`, `projects.py`,
  `models.py`; frontend panel files (see the
  [code map](../../technical/code-map.md)), `group-presets.js`,
  `grade-saving.js`, `sdr-match-ui.js`.

**Control Panel presentation (October 23, 2026).** Global / Local / Retouch
are full-width tabs. Module titles use the neutral uppercase RAW Development
title token; one changed-state dot sits to the right of the title. Object key
order and numeric roundoff below 1e-12 are not edits (UI comparison only). HDR/SDR switching avoids redundant control moves to
preserve scrolling. Local tools sit below the adjustment list, followed by
visible mask actions, then Brush settings and Mask settings; there is no More
menu for these actions. Retouch has an explicit Inpaint Brush and Stop painting
control (removed November 8: the tool buttons now turn painting on and off), and its preview overlay accepts painting in Retouch mode. Shared
HDR/SDR metadata captions above these controls are removed. The panel title is centered in the shared preview-header height; the scrollbar track stays visible at a fixed width
with or without overflow in all three modes.

**Wheel presentation (October 23, 2026).** HSL and Color Wheels share primary
colour directions (red upper left, yellow top, blue lower right), with more
saturated hue bands. Grading wheels have eight radial sections. HSL channel
buttons remain round. Pick / Add / Subtract are persistent modes; Show selection
is a separate pressed-state button that displays the mask overlay. Wheel
numeric fields use the existing recessed instrument surfaces.

## 1. Purpose

Grade one photo into two excellent renditions, HDR and SDR, while seeing
true HDR. The controls should be photographic, predictable and quick, and
every edit must be undoable.

## 2. Scope

- The HDR and SDR lanes and their panels: Tone, Highlight Compression,
  Exposure Bands (tone equalizer), Color (including Highlight/Shadow
  Desaturation, built October 27), Lift/Gamma/Gain (becoming Tone's
  Shadows/Midtones/Highlights for v1), Base Rendition
  (SDR), HSL, Curves, Color Grading, Detail, Black & White, Vignette, Denoise.
- Crop, rotate, straighten, perspective, lens corrections.
- Local adjustments and masks (brush, gradients, luminance, colour,
  combined masks). V1 must add a healing brush in the local adjustment
  module (one Retouch brush with Inpaint, Heal and Clone modes) and hue
  selection as a local-adjustment mask. Hue selection is built. Steve accepted Retouch on December 18.
- Match entire HDR grade (SDR Match).
- Group presets, history and undo, saving (autosave and explicit save),
  projects.

Film Look has its own module ([film-look](film-look.md)). The renderer
that draws the preview belongs to [preview-and-gpu](preview-and-gpu.md).

## 3. Decisions

| Decision | Date |
| --- | --- |
| HDR and SDR are independent branches after source interpretation. An HDR control never changes the SDR side, and the reverse. | 2026-08 |
| “Let's share methods between HDR and SDR for now.” Both renditions offer the same Denoise methods and use the same preparation code. Grade reuses Grain preparation for identical source pixels and preparation settings, including after Recalculate. Authored SDR has its own preparation. Denoise settings remained per rendition until December 5. | Steve, 2026-11-20 |
| Denoise is a global adjustment, locked between HDR and SDR: one saved Denoise for both renditions. | Steve, 2026-12-05 |
| HDR controls stay continuous at neutral, keep luminance order and add no hidden ceiling. Values above the curve range pass through. | 2026-08 |
| Detail (Texture, Clarity, Sharpen) is corrective and separate from Film Look's fixed-scale character. Global Detail runs after the colour grade and before local adjustments; local Detail runs inside each local grade. | 2026-09 |
| Match entire HDR grade captures the whole HDR recipe (global, locals, Detail, Film Look, vignette, grain) and builds an SDR base from it. SDR controls stay as trims. Rematch and Revert are single history steps. | 2026-09 |
| ~~HDR Lift/Gamma/Gain is deprecated now that Exposure Bands exists.~~ Superseded: Lift/Gamma/Gain in both lanes becomes Tone's Shadows/Midtones/Highlights with Center and Width, plus Blacks; see the October 27 tone note at the top. | 2026-08; replaced by Steve 2026-10-27 |
| Naming rule: "Exposure" is always an equal change in stops; tone names (Blacks, Shadows, Midtones, Highlights) are curves on that part of the range, measured in stops from middle grey. | Steve, 2026-10-27 |
| COLOR-DESAT-01 is built in both Color lanes, after Saturation/Vibrance and before HSL; zero amounts are exactly neutral. Starts and fade widths await by-eye review. | Steve’s October 26 brief; built 2026-10-27 |
| A healing brush in the local adjustment module and hue selection as a local-adjustment mask are required for v1. Hue selection is built. Steve accepted Retouch on December 18. | Steve, 2026-10-21 |
| Retouch starts on the CPU, preserving a fallback for later GPU work. Inpaint is the default, targeting PatchMatch with Krita as the main reference; Heal follows darktable/GIMP and Clone shares the brush infrastructure. See the [development plan](../../technical/local-adjustments.md#retouch-brush-development-plan-october-21-2026). Quality/performance are not yet validated. | Steve, 2026-10-21 |
| Retouch (all Inpaint methods, Clone and Heal) moves to GPU execution, replacing the October 21 CPU-first decision. CPU fallback must use the same parallel search, iteration order, seeds and candidate rules; route fallback must be visible and logged per photo. No new saved fields. Outside repair footprints existing finished-image tolerances remain; inside, Steve judges labelled crops, with mean and p99.9 differences reported as information. | Steve, 2026-10-28 |
| Warm CPU fallback targets: three seconds native, two seconds Fit on 24 MP. Keep shared CPU preview unchanged; GPU target remains one second native and Fit. Retain the reported Clone timing misses as usable. | Steve, 2026-10-28 |
| Retouch repairs are shared by HDR/SDR and run before crop/rotation and denoise. Content-dependent selections see the repaired source. After repair changes, show Rematch required and retain existing SDR Match controls until an explicit Rematch. The current Match materializes editable controls, not a separate baked photo; imported authored SDR remains independent until explicitly replaced through Match. | Steve, 2026-10-22 |
| The inspected v3 PatchMatch examples are accepted for proceeding with implementation. Skip further natural-dust study work; Steve will test natural dust manually when the tool and settings exist. This is not general photographic validation. | Steve, 2026-10-22 |
| Smoother sun and bright-sky gradients: prototype an AgX-style **Attenuate** Highlight Color mode beside the existing modes so Steve can switch between them, with an Attenuation control; the existing modes stay. Judged by eye on HDR crops (sunset IMG_3129), not by hue metrics. | Steve, 2026-10-22 |
| Luma follows Gradient: default settings remain unused until a range edit or photo sample (Gradient until placement). Unused rows convert on another tool and disappear when left, without history. | Steve, 2026-10-23 |
| Control Panel uses Global / Local / Retouch modes, a shared HDR grade / SDR grade folder choice and separate Match action. Section numbers are removed; disclosures use triangles. Local tools create adjustments directly and Erase moves into Brush settings. Retouch gets its own panel. | Steve, 2026-10-23 |
| Slider drags make one undo step per gesture. | 2026-08 |
| Only the current project schema is accepted; older projects are rejected with a message. No migration before 1.0. | 2026-10 |

## 4. Current state (October 18, 2026)

**Built:** all panels listed above, local adjustments and masks, geometry
and lens corrections, Denoise, Black & White, SDR Match, group presets
(save, apply, delete), autosave, history, projects.

**Not built or open**

- **V1 Retouch brush (healing requirement):** Inpaint, Heal and Clone in
  the local adjustment module. CPU first; later GPU work is separate.
  Not built. Follow the [development plan](../../technical/local-adjustments.md#retouch-brush-development-plan-october-21-2026);
  shared source placement and explicit SDR Rematch behavior are decided above;
  complete feature remains unbuilt until release validation is finished; Heal/Clone
  prototypes were added October 23 (see the later note).
  **Prototype implemented October 21:** isolated bounded CPU PatchMatch engine,
  background jobs/cancellation/revision guard, completed-patch cache and a
  synthetic comparison viewer. Float HDR/negative preservation and donor
  exclusion are tested. **Quality update October 22:** clean-context tone
  continuation substantially reduces the curved-highlight depression and
  restores smooth gradients. The viewer adds four real-photo backgrounds
  with injected dust. **Texture follow-up after Steve's review:** v3 restores
  lost detail using one coherent, boundary-matched donor for affected small
  spots. Stochastic texture, photo sky, sand and foliage retain fine detail;
  the other eight study results are unchanged from v2. Foliage shapes can
  still change, and larger/source-starved repairs can still smooth detail.
  Steve accepted these examples and approved interactive integration on October
  22. Natural-dust testing is deferred to his manual use of the tool/settings;
  no natural-dust validation is claimed.
  **Integration groundwork October 22:** a serializable source-space stroke
  recipe, bounded native-window preparation and completed-patch composition
  are implemented separately from the app. JSON replay through the worker/cache
  and exact agreement across read-window boundaries are tested.
  **Interactive Inpaint prototype October 22:** Local Adjustments now offers
  source-space click/stroke input, native size/hardness, bounded search, patch
  radius, iterations, explicit seed, Retry, selection, enable/remove and Cancel.
  Each completed gesture is a revisioned history edit; ordered recipes save in
  projects and replay before all preview levels, masks, Match, Proof, export and
  Library source reduction. Repairs share interpreted native source before crop,
  rotation and lane Denoise; GPU finishing remains in use. Completed patches
  are cached independently of grades; the October 23 follow-up below fixes
  the original changing current/future donor exclusions.
  Cancellation and newer edits retain the last valid document/picture. Proof's
  cache includes the source epoch. See the technical plan for checks and use.
  Publication currently needs one additional full native image owner, admitted
  against the existing host memory reserve; solves remain bounded. Large or
  source-starved strokes can fail explicitly. Heal, Clone, source picking,
  broader performance work and Steve's manual natural-dust testing remain open.
  **Responsiveness follow-up October 22:** brush redraws reuse the overlay canvas
  and coalesce to animation frames; painted coverage and live Search-limit
  feedback are visible. Actual dragged-stroke repair/rejection is tested.
  Untransformed native GPU sources refresh bounded solved pixels while derived
  caches still reset; transformed/reduced sources use the existing reload path.
  Three paired 24 MP warm-view measurements reached 0.67–0.82 seconds versus
  1.03–1.33 seconds with full reload (about 37% median improvement), with the
  same default algorithm/settings. This meets the initial one-second target in
  that focused case. Cold source/Denoise preparation, transformed views and
  Steve's assessment of brush responsiveness remain open. No broad speed or
  natural-dust acceptance is claimed; the complete three-mode tool is unbuilt.
  **Size-entry fix October 22:** Steve's running brush had Size 100, beyond the
  prototype's 1–64 native-pixel range, so strokes were rejected. Manual Size
  entries now return to the supported range on commit and before processing;
  blank entries restore 12. The range is printed beside Size. A corrected 100→64
  entry is covered by an actual click, saved radius and repaired preview pixels.
  The processing bounds are unchanged; larger dust spots remain outside this milestone.
  **Larger automatic Inpaint October 23:** brush diameter reaches 1,024 native
  pixels. Search bounds follow stroke size; patch radius, iterations and seed
  are internal, with Retry choosing another seed. Size and Hardness remain
  visible. Large strokes use conservative donor exclusion and a bounded working
  scale before native feathering; the existing small-spot solver budgets stay
  unchanged. Large repairs can soften fine texture and still need Steve's
  assessment. Very long or source-starved strokes can fail with an explanation.
  Pointer sampling follows brush size and painting no longer rebuilds the recipe
  on every pointer move. Warm small-spot performance keeps the existing
  one-second target (focused follow-up: 0.70–1.04 seconds while the Python
  suite was running); no general latency guarantee is claimed.
  **Stable corrections and brush follow-up October 23:** hardness defaults to
  10%; changing Size redraws the brush cursor without pointer movement. Each
  repair uses the immutable original and prior-defect footprints frozen in its
  recipe. Adding/removing unrelated repairs cannot change its donor selection;
  Retry explicitly changes the seed. Publication rebuilds only changed painted
  footprints and their overlapping repairs; GPU refresh uploads only changed
  regions. Exact stability and full project replay pass, including a disabled
  repair cache. Old repair projects may replay differently under this corrected
  donor policy. The acceptance target is Steve's maximum one second through the
  presented frame: the focused warm 24 MP check with twelve spots (new spots
  100 native pixels) measured 0.34–0.68 seconds for native-view deletion and
  0.80–0.94 seconds at fit. Startup, active Denoise preparation, transformed
  views and very large overlapping strokes are not a general latency guarantee.
  `tools/retouch_detail_study.py` reproduces a labeled synthetic comparison and
  standalone viewer in `output/retouch-detail-study/`. Stronger interiors with
  outer feathering remove broad defects better than the 10% soft brush, but
  soften texture. A two-band original-detail prototype retains grain/pattern
  alignment on luminance blotches, but also retains opaque-object outlines.
  A clean-strip donor-detail prototype replaces grain without recovering its
  original pixel alignment and can mismatch structured patterns. Descriptive
  tone error, texture correlation and strength are reported against known
  clean references; they do not establish natural-photo quality acceptance.
  Basis: [darktable frequency separation](https://docs.darktable.org/usermanual/development/en/darkroom/processing-modules/wavelets/).
  Steve subsequently requested selectable in-app prototypes for real-photo
  testing; see the October 23 prototype controls note below. Validation: focused
  recipe/integration checks and both Retouch Electron drivers passed; required
  fast suites: 585 JavaScript checks and 2,424 Python checks passed (3 Python
  skips); their existing unrelated failures remain (3 edit-sync helper failures
  and 6 frontend wording contracts).
- **Hue mask refinement (October 27):** native-source colour confidence is
  prepared with a seven-pixel bilateral neighbourhood in relative Oklab chroma
  and log luminance. Photo luminance/texture is never blurred. The finished
  coverage receives a conservative five-pixel Gaussian refinement, capped by
  the colour selection so it cannot spread onto excluded colours. Positive
  fine luminance detail and inconsistent edge colour reduce influence; this
  also works above reference white without a hidden HDR ceiling. Existing Hue,
  range, Smoothness, Exclude neutrals, opacity, invert and combine controls stay;
  an unsampled hue leaf stays empty even when inverted. No new sliders.
  Defaults favour smooth objects and protecting bright thin detail; very fine
  coloured twigs/petals can receive less adjustment. Protection is an image
  heuristic, not a chromatic-aberration detector or absolute clipping detector;
  broad bright saturated areas can remain selected.
  Preview levels reduce a native compiled selection rather than measuring hue
  again on mips. Overlay/drafts, native regions, CPU fallback and GPU delivery
  use the same evaluator; bounded regions include the five-source-pixel reach.
  One immutable source retains four packed bytes/pixel within a separate
  192 MiB preparation limit (about 96/168 MB at 24/42 MP). The existing spatial
  mask LRU remains unchanged. Repaired/replaced sources get a new identity.
  Balanced Rock review: `codebase/output/hue-mask-smooth/index.html`, with the
  saved global grade, requested 109°/±24°/41°/4%/+1.05 EV, matched bush/flower
  overlays and results at 100% and 500%, both lanes, native-selection Fit, true
  HDR AVIF and SDR-view PNG. Steve's source and sidecar were read only. An
  inactive saved SDR desaturation-start value of 1.0 is clamped to .99 only in
  the review copy because today's schema rejects it; its amount is zero.
  Global Green HSL +35° Hue and +1.05 EV Luminance diagnostics showed no similarly
  conspicuous speckling in these crops, so global/local HSL arithmetic and Show
  selection remain unchanged; neutral HSL remains exactly identical. This is
  a narrow photo check, not general HSL photographic acceptance.
  Synthetic noisy patch: mean selection 1.000, standard deviation <.00001;
  neutral area and bright fringe both zero. Native region/whole-image and
  reduced-overlay checks cover zoom independence and mask opacity. Active
  finished GPU/CPU floats passed existing mean <1 / p99.9 ≤3 limits, as did
  decoded 12-bit 4:4:4 AVIF gain-map output (HDR mean .119/p99.9 1.968;
  SDR mean .013/p99.9 .060). GPU and CPU Proof were byte-identical to their
  respective exports; decoded peak ≤998.89 nits at target 1000.
  The first 8-bit JPEG synthetic stress comparison exceeded the same HDR
  percentile limit (4.19), despite close pre-encoding agreement. The old
  hue-delivery driver explicitly accepted JPEG codec differences; the revised
  driver instead asserts the unchanged limits on high-precision encoded output.
  JPEG stress agreement remains a limitation, not a relaxed acceptance limit.
  The unrelated real-photo ceiling driver stopped at a Proof/export byte
  mismatch with no locals; both produced files measured 798.09 nits at an
  800-nit target.
  End-to-end native mask compilation on 24/42 MP takes 4.15/7.22 seconds
  initially, then about 258/459 ms per hue-control update with prepared colour
  cached (three warm updates each). Exposure and opacity reuse the spatial mask.
  Packed preparation costs four bytes per source pixel (96/168 MB here),
  bounded to one source and 192 MiB. Steve should judge slider responsiveness;
  this is an added native-selection cost, not an export speed improvement.
  Editor research confirmed angular Smoothness and image-guided mask feathering,
  without assuming vendors' internal denoisers:
  [Capture One](https://support.captureone.com/hc/en-us/articles/360002601738-Adjusting-a-color-range),
  [darktable](https://docs.darktable.org/usermanual/3.6/en/darkroom/masking-and-blending/masks/refinement-controls/).
- **V1 hue-selection mask, built October 27:** Local → Hue creates an unused
  empty selection until a photo click/drag samples it. Repeat sampling replaces
  the colour. Hue centre, angular half-range, Smoothness and Exclude neutrals
  use existing sliders. Combined masks retain Union, Subtract and Intersection.
  Selection measures geometry-transformed repaired ACEScg source before lane
  grades, exactly where Luma measures it, using exposure-invariant Oklab hue
  and relative chroma. The overlay, CPU fallback and GPU finishing consume the
  same compiled selection. Projects/sidecars, Proof and Library replay the leaf;
  completed sampling and slider gestures use the existing single-step history.
  Defaults: ±16° half-range, 12° smoothstep falloff, relative chroma floor 4%
  with a further 4% smooth transition. Sampling fits the circular mean and 90th
  percentile spread plus 4°, minimum ±8°. There is no migration.
  Reference patterns: [Lightroom Color Range](https://helpx.adobe.com/lightroom-classic/desktop/process-and-develop-photos/masking.html)
  click/drag sampling, [darktable parametric hue/chroma](https://docs.darktable.org/usermanual/3.6/en/darkroom/masking-and-blending/masks/parametric/)
  and [Capture One range/Smoothness](https://support.captureone.com/hc/en-us/articles/360002601738-Adjusting-a-color-range).
  The implementation reuses HDRF's HSL Oklab maths and Luma source contract.
  Real-photo review: `codebase/output/hue-mask/index.html` (HDR AVIF and SDR PNG,
  Fit and 100%); Steve should sample skin or kit, refine, and combine with Brush.
  Focused chart check passes neutral exclusion, smooth edges, HDR scaling and
  JSON replay. `hue-mask-delivery.js` passes active HDR/SDR GPU finishing
  against CPU export maths within the existing mean <1 / p99.9 ≤3 limits;
  encoded output remains below 1000 nits and Proof equals export bytes.
  Initial SDR Peak Fit chart comparison also failed with a neutral local grade;
  that unrelated baseline mismatch was isolated, not repaired or tolerated away.
  The focused hue verdict uses ordinary SDR output and HDR Peak Fit.
  Fast suites run once after Part 2.

- **COLOR-DESAT-01 built October 27:** independent Highlight and Shadow
  Desaturation amounts (0–100%, default 0) and range starts in each lane's
  Color section. Reuses the old Film Look luminance-neutral mixing, after
  Saturation/Vibrance and before HSL. Zero amounts bypass exactly. Smoothstep
  highlight fade runs from 100% to 400% of HDR reference white (scene 0.18),
  or 50% to 100% SDR white. Shadow fade runs from 12.5% down to 3.125% of
  lane white. Starts are adjustable; amounts combine with a 100% cap.
  Mixing preserves AP1 luminance and stays within each pixel's channel
  extrema; downstream compression retains the exact delivery ceiling.
  Project/sidecar serialization, normal slider undo/reset/presets and entire
  HDR Match transfer carry all four fields. Match copies amounts and shadow starts;
  SDR clamps a copied HDR highlight start above its range to 99% white.
  GPU preview and peak analysis share the same function; CPU fallback agrees.
  Focused neutral/luminance/continuity/replay/Match checks and active finished
  GPU/CPU comparisons cover the change. Proof equals export bytes, and the
  encoded HDR check remains below 1000 nits. The known accepted JPEG
  differences remain; strict comparisons use finished float pixels.
  Review: `codebase/output/color-desat/index.html` (read-only badminton RAW,
  off/40%/100%, Fit and 100%, HDR AVIF and SDR PNG). Steve should judge the
  starts and fade widths by eye. Fast-suite results follow below.

- **Presets window management** (PRESETS-01), built October 27 (see section 5): rename, confirmed Update, import and
  selected export are built; Steve’s app check is pending.
- **Match entire HDR grade fault** reported October 11. The
  [first record](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#december-18--match-history)
  separates an earlier colour mismatch after success from a later
  failure. Neither source nor the exact message is known. The whole
  Match refusal test protects the previous grade, both history stacks
  and a subsequent retry. The original incident remains unverified.
- **Local Clarity** (brush or mask) uses a wider per-tile reach on the native
  fallback route. Phase 3 uses a shared whole-frame map for eligible radii
  and keeps the narrow-radius fallback (CLARITY-01).
- **HDR Lift/Gamma/Gain** is still shown (deprecation pending).
- **Local-grade transfer between lanes** (copy a local grade or mask from
  HDR to SDR). Not started.
- **Black & White** is built; slider strength, fade points and preset
  values wait on Steve's testing (BW-01).
- Legacy shader inputs 156 (`FILM_LOOK_ENABLED`) and 157
  (`FILM_FINISH_STRENGTH`) are still in the parameter layout; whether they
  are still read is unconfirmed.
- Save state shows beside the photo name. The dot on the Grade tab when
  seen from the Library is missing.
- **Attenuate (AgX-style) Highlight Color, prototype (October 22):** built
  for HDR and SDR on CPU and WebGPU, with Attenuation 0–90% (default 20%;
  0% equals per-channel rolloff). Its shoulder stays concave so Highlight
  Detail can no longer make orange–magenta bands (fixed October 22).
  Smooth color rolloff got the same protection for hue (Steve approved,
  October 22) while its brightness and greys stay as before, so existing
  grades change only where colours used to band. GPU matches the CPU within the existing
  parity tolerance (`tests/highlight-attenuate-parity.js`). Open: Steve's
  judgement on real photos, whether it becomes the default, and the SDR look
  (not reviewed). See the
  [technical reference](../../technical/highlight-compression.md#attenuate-agx-style-prototype).

### Control Panel modes — first implementation (October 23, 2026)

HSL was fast-forwarded into local main at af4403f on Steve's instruction.
The Control Panel now has Global, Local and Retouch modes, shared folder tabs
and Match action, unnumbered triangle disclosures, and Color sliders / Color
wheels display names. Viewer tools end on mode changes. Local settings have
fold-outs, a four-tool strip and More menu. Retouch uses instrument sliders,
folded Advanced settings, newest-first repairs and selected-row Retry/Remove.
Existing processing, saved fields, bounds and Match actions are retained.

The unused-adjustment lifecycle is now implemented as a session-only draft,
excluded from processing and saved documents. Brush becomes used on its first
stroke, Gradient on placement, Path on completion, and Luma on a range edit or
photo sample (Steve approved the Luma rule October 23). Another tool converts
an unused draft; another row, mode or photo discards it without a history edit.
Creation and first content use one create command. New behavior checks cover
drafts, conversion, repeated tool clicks, row selection and first-content edits;
they have not been run. Interaction-driver migration and real-app screenshots
were pending at the time. Tests are deferred until after Steve tunes HSL, explicitly
requested October 23; only JavaScript syntax and diff whitespace were checked.
All eight reference PNGs were reviewed. The reference server responds on
127.0.0.1:8139; Codex queued its browser tab, but this chat has no controllable
browser surface for rendered inspection or app screenshots. HSL design and
real-photo review remain after the control-panel work. Heal/Clone prototypes
are now available; their quality review remains open (October 23 note below).

**Done (Steve, October 28, 2026).** Steve confirmed the Control Panel modes
work is finished. The brief is archived at
`docs/technical/archive/briefs/codex-brief-control-panel-modes-2026-10-23.md`;
the approved mock-up and reference screenshots stay in
`docs/design/control-panel-wireframes/`. Later presentation changes (no More
menu, full-width tabs, header alignment) are recorded under "Control Panel
presentation" and "Panel alignment" in section 4. Electron drivers that still
expect the old panel layout are repaired under the prerelease remediation
plan (`docs/technical/briefs/prerelease-remediation-plan-2026-10-24.md`,
groups U1 to U3), not here.

## December 20, 2026 — Testing a heavy Grade session

The [Neo replay](../../technical/v1/scorecard.md#neo-grading-replay--v1-114)
keeps edits through zoom, pan and Fit. Use it to check whether the latest
grade stays visible during navigation and whether controls stay responsive
after returning to Fit. A correct final image can follow a long stretch
showing the previous edit. V1-116 and V1-117 track those issues. Keep
the [first Bloom case](../../technical/performance-table.md#december-20-2026--first-bloom-with-clean-grain-on-the-neo)
separate because the heavy grade already uses HSL Feather.

## 5. Open work, in order

### December 22 · Design token review

**V1-126.** Complete this after the security work and before resuming
performance work. Use the [guidelines](../../design/HDR_Finisher_Design_Guidelines.md),
[component sheet](../../design/component-sheet.html) and
[runtime tokens](../../../codebase/frontend/visual-tokens.css). Start with
the [audit findings](../../technical/briefs/v1-stabilization.md#coverage-and-results).
Consolidate identical uses. For missing values, show Steve the purpose,
exact value and why an existing token cannot match it. Obtain approval
before adding a token or exception. Preserve the current appearance.

Compare all three themes and relevant display scales, including disabled,
focus, selected and hover states, generated controls, dialogs and splash.
Keep image and data colours separate. Extend automated checks to catch
new hardcoded styles and colour mixing.

Steve approved all existing corner, icon and logo sizes on December 22.
Keep the lower corners square on controls with only the top corners rounded. Relative
icon dimensions must continue to follow the text or tile size.
Steve approved the existing gradients as complete button plates, along
with the other [listed finishes and effects](../../technical/briefs/v1-stabilization.md#proposed-values-for-steve).
Only the shared palette may blend the approved colour pairs. New recipes
require approval. Custom accents must still update all finishes.

The first pass reuses the disabled opacity, chevron, 17 px glyph and
mask values. The active accent now drives the existing strong and low
palette entries directly. Review the [outstanding values](../../technical/briefs/v1-stabilization.md#proposed-values-for-steve)
before changing any remaining controls.

### Existing Grade checks

- **Informative Denoise measurement GPU validation pending (November 17).**
  Combine measurement parity (including signed/positive flame and clean flats),
  adaptive reconstruction and Proof/export Denoise parity with signed RAW
  development and the hot-pixel checkbox in one Steve-approved slow validation.
  Keep SDR ΔE2000 / HDR ΔE ITP mean <1, p99 <3 and the exact finished HDR ceiling.
  Fast checks exercise the GPU path's host fit/selection only, not GPU dispatch.

- **HSL performance follow-up, October 28:** the non-default 24 frames/s
  target at 100% remains unmet (Global 18-19, Local 9-12 on true 24 MP).
  Reduce Global per-tile repeated selection and Local multi-band preparation
  while preserving current coverage. Investigate regional-mask cache reuse when
  showing Local masks after navigation (native median 26 -> 124 ms). Global CPU
  Show selection still takes 0.5-1.8 s; prefer the applied GPU mask. Combined hue
  masks still use the old full-region route. Steve's by-eye responsiveness review
  remains the judge; do not trade picture quality for a timing target.

**V1 scope (Steve, October 26, 2026):** items 1, 3, 8 and 9 and the new
Sharpen review below are v1. Item 2 waits on Steve's recorded photo. Item 4
(the tone sliders replacing Lift/Gamma/Gain) became v1 on October 27. Item 5
(the PIPE-01, DETAIL-01 and CLARITY-01 reviews) is after v1. Items 6 and 7 are unchanged and not v1 requirements.

- **Sharpen v1 accepted by Steve, October 27, 2026.** Keep the method.
  The earlier impression came from judging zoomed out; sharpening works at
  100%. Global and local Detail use the existing tooltip style to remind:
  “Judge sharpening at 100% zoom.” No rendered pixels changed.
- **V2 sharpening exploration:** use the October 27 comparison below as the
  starting point for methods that amplify noise less: deconvolution/capture
  sharpening, edge or noise masking, and darktable’s diffuse-or-sharpen
  approach. Compare quality and processing cost before choosing.
- **V2: consider a Defringe tool (Steve, November 19, 2026).** In the Canon
  night test, lit edges kept an orange-yellow colour fringe in the retired
  methods. Clean Grain removes it as part of its colour cleanup. A dedicated
  Defringe tool would act only along high-contrast edges, without other
  Denoise changes. Not v1; no design yet. The original comparison is recorded
  ([brief](../../technical/briefs/denoise-clean-grain-fixes-2026-11-19.md)).

1. **Built October 27:** Highlight and Shadow Desaturation in Color
   (COLOR-DESAT-01), awaiting Steve’s by-eye review; see section 4.
2. Steve will [try Match while editing the candidate](../PRD.md#v1-manual-testing) (V1-025).

October 27 layout follow-up: the preset search has its own 32px input row
above the independently scrolling list, with the existing text-field styling.
This corrects the collapsed search row reported in Steve’s screenshot.
Verified actual dialog HTML/CSS at 1440 × 900 and 640 × 480: input stays
32px high, list scrolls, and Save current remains visible; screenshots reviewed.
Fast checks: JavaScript 637 passed / 2 failed; Python 2,608 passed / 2 failed /
3 skipped. Only the four previously named failures remain: library-scenes,
library-single-ready, RGB description [None], and native-source CaptureCache.
No GPU processing check applies to this HTML/CSS layout correction.

3. **PRESETS-01 finishing touches, October 27.** Search opens focused, filters
   built-in and saved names without case sensitivity, and shows a plain empty
   result. Arrows and Enter apply filtered choices; Escape clears then closes.
   Single exports suggest `<name>-preset.json`, preserving case, replacing
   spaces with hyphens and removing illegal filename characters; multiple
   exports use the section plus `-presets.json`. The save name remains editable.
   Focused filename/filter checks: passed; fast suites deferred to batch end.
   Steve should try search, arrows/Enter, two Escapes and single/multiple export.
   Saved
   presets support Rename, confirmed Update from current settings, selected
   export to JSON and import through the existing preset storage. Name clashes
   keep both with “(imported)” (numbered for repeated clashes); built-ins have
   no rename/update/delete actions. Import validates every record and group
   before saving. Native buttons, checkboxes, Tab/Space/Enter and existing
   prompt/confirmation dialogs retain keyboard operation. Projects and settings
   files are unaffected. Small round-trip/clash/identity checks: 3 passed; batch fast-check
   results are recorded below. Steve should select two presets, export/import,
   rename one and confirm/cancel Update.
4. **V1 (Steve, October 27, 2026):** Tone's Blacks, Shadows, Midtones and
   Highlights replace Lift/Gamma/Gain and Shadow / Black in both lanes (see
   the tone note at the top). Built October 27; awaiting Steve's review.
5. Reviews before 1.0: whole-pipeline order (PIPE-01) and native-to-Fit
   Detail agreement.
6. Local-grade transfer between lanes (its own piece of work).
7. Remove unused legacy shader inputs, if confirmed unused.
8. **Required for v1 (Steve, October 21, 2026):** healing brush in the
   local adjustment module, and hue selection as a local-adjustment mask.
   Hue selection is built (section 4). Retouch was accepted December 18.
9. Claude's design pass on the integrated global/local HSL panel, then
   Steve's real-photo HDR review. The required hue-selection mask remains
   built separately October 27 in item 8.
10. **Shared colour selection (Steve, October 27):** Global HSL is built on
   the shared Light selection (Stage 1, see the October 27 note). The Local
   hue mask is built on it in Stage 2; exact Show mask and the existing Proof
   cache issue remain open (see the Stage 2 note). Open: halve the selection's 80-byte
   per-pixel scratch (half-float storage) if memory becomes a problem; a GPU
   readback for Show selection if its 1600-px proxy ever disagrees visibly.

### Sharpen investigation — October 27, 2026

**Investigation complete; Steve accepted the method for v1 on October 27.
Delivery discrepancy remains open. No pixel code or sharpening method changed.** The comparison is
`codebase/output/sharpen-review/index.html`, with two read-only badminton RAWs,
DSC07147.ARW and DSC07178.ARW. Off, default, working and strong are matched
512-pixel crops at 100%, in SDR PNG and true HDR PQ AVIF; a labeled tone-mapped
PNG fallback is available. The page was opened in Chrome: all 16 images loaded
at 512 × 512, and the actual layout/crops were inspected. Loader defaults,
without saved grades or Denoise, are explicit in `recipe.json`; photo folders
were not written. Scripts under `codebase/tools/sharpen_review*` reproduce it.

**What it does.** Sharpen is a luminance unsharp mask in exposure stops: take
log2 brightness, subtract a blurred brightness image, and add a scaled portion
of that difference. The blur approximates a Gaussian using three separable box
passes, so radius changes are quantized rather than continuously changing every
sample. Amount (0–200) scales that added contrast; zero is off, and the default
is zero. Radius (0.3–3 original pixels, default 0.8) sets the width of affected
edges. Threshold (0–100, default 1) rejects small contrast differences: 100
means 0.5 EV, default 1 means 0.005 EV, with a smooth 0.04 EV transition. It
is a contrast gate, not a subject-edge/noise mask. A high-ISO grain sample may
still qualify. The change is applied as one RGB gain to preserve colour ratios.

A 3 × 3 local-extrema fence bounds the excursion to 12% of the local log range,
capped at 0.25 EV. This limits halos, but does not promise no visible edging.
The strong real-photo crops visibly boost noise, especially skin, and edge
contrast; they do not restore focus or motion detail. The moderate setting is
Amount 80 / Radius 0.8 / Threshold 10; strong is 200 / 3 / 0. Off and default
are intentionally identical, not mislabeled active sharpening.

**Order and viewing size.** Source interpretation and Denoise precede grading.
Global Detail follows Primaries, HSL, Curves and Color Grading, after tone
controls; Texture and Clarity contributions are computed before Sharpen within
Detail. The local-grade stack follows, then Film Look and Vignette. Final
highlight compression follows those effects. Export output sharpening is a
separate edge-aware, two-scale filter after output resizing; it does not reuse
Grade’s Sharpen filter. It was disabled in this review’s exports.

HDR uses ACEScg luminance and preserves values above SDR white; SDR uses linear
sRGB luminance and clamps changed RGB to 0–1. Both use the same contrast method,
so HDR does not have an independent capture-sharpening algorithm. The final HDR
compression, when enabled, limits the finished brightness, not the Sharpen
stage itself. All twelve decoded exports stayed below the 1000-nit target
(maximum 184.824 nits). These crops do not exercise specular edges near that
target; this is not a general bright-edge ceiling or halo proof.

At 100%, the detail preview uses native pixels. At Fit, a screen preview scales
the radius by proxy/source size (with a 0.3-pixel floor); a radius below 0.35
processing pixels makes the blur a passthrough. For a 7968-pixel photo in a
2560-pixel screen preview, default Radius 0.8 falls into that cutoff even with
Amount raised. The Radius 0.3 endpoint also does nothing at native size.
This shared CPU/GPU behavior explains an apparently dead control at Fit; it is
a limitation of the current scale/filter policy, not evidence of a disconnected
slider. A thumbnail quick draw is likewise unsuitable for judging fine detail.

**Checks and disagreement.** The existing Electron `detail-control-reference`
passed all 80 global/local HDR/SDR cases using its unchanged limits (relative
luminance p99 ≤2%, maximum ≤5%). A separate production-path check exported
padded crops through actual GPU and forced CPU delivery: two photos × off,
working, strong × two renderers, Ultra HDR JPEG quality 100, 4:4:4, full-size
quality-100 gain map, no dithering/resizing/output sharpening. Renderer labels
confirmed each route. Decoded HDR and SDR comparisons used the existing finished
colour limits: mean <1 and p99.9 ≤3, without a per-pixel maximum.

**October 27 follow-up:** the values below compare GPU and CPU finished
exports. Actual native preview captures now locate the main split after
rendering, at JPEG/gain-map encoding and subsequent gain-map smoothing. Both
renderers agree with the preview before encoding; both miss finished limits.
Steve accepts the slight JPEG differences for v1 and defers encoding-quality
work to v2 (October 27); measured failures and tolerances remain unchanged.
See [Export and Proof findings and v1 decision](export-and-proof.md#october-27-finished-export-agreement-investigation)
and `codebase/output/export-agreement/index.html`. No Sharpen or export pixel
change was made.

**Export agreement failed even with Sharpen off.** Off HDR mean 1.048–1.217,
p99.9 5.725–6.816; off SDR mean 0.226–0.246, p99.9 3.044–3.148. Active HDR
worst mean 1.421 / p99.9 9.070; active SDR worst mean 0.359 / p99.9 3.469.
All twelve lane comparisons exceeded at least one limit. This is an existing
production delivery discrepancy demonstrated with a neutral Detail stage;
the isolated Sharpen check passes. Do not claim GPU preview, CPU fallback and
export agree end-to-end. Record it as an open delivery issue; no speculative
pixel fix or tolerance relaxation was made in this investigation. Full numbers
and decoded brightness checks are beside the crops in `export-agreement.json`.

**Comparison and one recommendation.**
[darktable’s classic Sharpen](https://docs.darktable.org/usermanual/4.2/en/module-reference/processing-modules/sharpen/)
uses unsharp mask; its newer
[diffuse or sharpen](https://docs.darktable.org/usermanual/development/en/module-reference/processing-modules/diffuse/)
models and reverses blur with iterative, edge-oriented processing, at much
higher computational cost. [Lightroom’s documentation](https://helpx.adobe.com/lightroom-classic/desktop/process-and-develop-photos/retouch-photos.html)
describes Amount, Radius, Detail and a separate edge Masking control, and
recommends judging at 100%; it does not disclose its exact filter there.
HDR Finisher has a simple contrast threshold rather than that separate masking
control or deconvolution/capture-sharpening stage.

Steve decided **keep the present method for v1**, judged at 100%, with the
in-app reminder (October 27). Trade-off: fast processing and verified isolated CPU/GPU
behavior, but limited blur recovery, disappearing small-radius effects at Fit
and noise amplification. More advanced sharpening is v2 exploration. The production delivery
agreement failure is accepted for v1, with improvements deferred to v2; its
measurements must not be marked passed.

Part 2 validation: no pixel changes; fast checks deferred to this batch’s end.
Steve should hover Sharpen in Detail and judge the effect at 100%.

### October 27 four-part batch: final validation

Fast suites ran once after all four parts: JavaScript 637 passed / 2 failed;
Python 2,608 passed / 2 failed / 3 skipped (6 min 32 s). The five small preset
filename/filter tests passed earlier. Syntax and diff checks passed. Exactly
two disposable D:\Photos profiles ran (one before, one after), followed by the
focused export investigation and two existing delivery checks. No export,
Proof, shader or tolerance changes; no strict before/after pixel-change sweep
was needed. No push or installer build. Unrelated fast failures, unchanged:

- `library-scenes`: decoder failure while joining development-ahead loses its CPU fallback.
- `library-single-ready`: isolated fixture omits `HDRLibraryScreenPreviews`.
- `test_rgb_description_precedes_pixels_and_keeps_publication_guards[None]`: RGB SourceReference luminance fixture mismatch.
- `test_library_native_source_uses_same_repair_before_reduction`: CaptureCache fixture lacks `defer_store`.

The focused export findings (including stricter smoke HDR agreement and the
full-size RAW Proof mismatch) are in [Export and Proof](export-and-proof.md#october-27-finished-export-agreement-investigation).
Steve should try preset search/keyboard/export naming, hover Sharpen and judge
at 100%, open D:\Photos and scroll continuously, and inspect the matched crops.

### October 27 batch validation

Fast suites ran once at batch end: JavaScript 635 passed / 2 failed;
Python 2,608 passed / 2 failed / 3 skipped. Unrelated failures, unchanged:

- `library-scenes`: selected photo joining development-ahead loses its CPU fallback when the GPU decoder fails (`decoder failed`).
- `library-single-ready`: the isolated fixture does not define `HDRLibraryScreenPreviews`.
- `test_rgb_description_precedes_pixels_and_keeps_publication_guards[None]`: RGB SourceReference luminance fixture mismatch.
- `test_library_native_source_uses_same_repair_before_reduction`: CaptureCache fixture lacks the `defer_store` keyword.

Part 1 used exactly one disposable-database D:\Photos profile; no second
profile after final corrections. Part 2’s three small portable-preset checks
passed. Part 3’s existing 80-case Detail reference passed; the twelve decoded
GPU/CPU export lane comparisons exceeded finished-colour limits even with
Sharpen off, as reported above. No rendered-pixel change or tolerance change.
Generated photo crops and logs stay local under ignored `codebase/output/`;
reproduction scripts and these findings are committed. No push.

### HSL integration and handoff (October 23, 2026)

Built in the app: independent HDR/SDR channels, one selection per local
grade, wheel and keyboard handles, Pick/Add/Subtract photo sampling, selection
overlay, per-channel reset, section bypass/reset, Adjustment Presets, undo,
project/saved-grade serialization and selective Library paste. Global HSL runs
after Primaries and before Curves; local HSL runs after White Balance/Saturation
and before Curves/Color Grading. Steve approved these local placements and
copying HSL selections, corrections and bypass unchanged into editable SDR
Match grades; colour-wheel translation and highlight-only attenuation do not
apply. Neutral HSL is exact passthrough, including the GPU early return.

For Claude:

- Global settings are `hdr.hsl_section_enabled` / `sdr.hsl_section_enabled`
  and `hdr.hsl` / `sdr.hsl`, each `{channels: [...]}`. A channel has `id`,
  `name`, `kind` (`all`, `band`, `custom`) and `recipe`. All plus eight ordered
  bands are fixed; four Custom channels may be added (13 total).
- Local `hdr_grade` / `sdr_grade` have `hsl_section_enabled` and `hsl`, one
  recipe. A recipe has `version: 1`, `ranges`, `hue` (±180°), `saturation`
  (±100%), `luminance` (±2 EV), `uniformity` (0–100) and `opacity` (0–1).
  Each range has `center` (0–360°), `width` (1–180° core half-width),
  `feather` (1–90°) and `subtract`. Maximum 32 ranges per channel, 416 per
  global lane and 32 per local grade. Limits are enforced and shown in the
  panel; a band keeps one included range. No migration code was added.
- Panel and styles: `codebase/frontend/hsl-panel.js`, `hsl.css`; markup in
  `index.html`. Existing slider, token, history and preset machinery is used.
  Shared JS engine: `hsl-engine.js`; production shader: `hsl-shader.js`.
  Python fallback and selection: `backend/hdr_finisher/hsl.py`; actual stage
  taps and overlay: `hsl_sampling.py`. The prototype imports the shared JS
  engine, so its engine is not a second maintained copy.
- The prototype's Oklab/OKLCh operation, signed/HDR handling, grey protection,
  max inclusion/exclusion, circular uniformity and default band centres and
  widths are retained. Global channels add deltas measured from the same
  input, in one GPU operation on the app device. Approved CAT02 conversions
  connect ACEScg HDR to D65 linear sRGB. Original GPU slots 0–197 are unchanged;
  slots 198/199 are count/reserved, then 13 blocks of 136 floats (1968 total).
- Picking averages a 5×5 neighbourhood in linear light from the real HSL
  stage input, including disabled local grades. Requests use a 1000-pixel
  proxy (bounded 256–1600), up to 512 stroke samples and the existing
  256-local limit. Local selection overlays include the grade's mask.
  Section/lane/session changes reject stale selections.
- Picker refinement (October 23, 2026): overlapping sampled hue ranges
  merge into a wider arc, including across red. Disjoint colours keep separate
  arcs; included and subtracted ranges merge independently. Dragging through
  nearby colours expands the selection without accumulating wheel handles.
- The prototype remains runnable; only its engine import path changed.
  The hue-selection mask leaf is not built by this integration.

Validation for the frontend integration commit: 573 JavaScript tests passed;
2,414 Python tests passed and 3 skipped. The registered HSL app driver passed
picker/add/subtract, wheel mouse/keyboard/delete, channel switching, one-step
undo/redo, preset save/apply, local grading, selection overlay, GPU preview,
exact neutral GPU passthrough and active GPU/CPU export/Proof. A final wheel
interaction exposed focus restoring to a non-focusable arc; focus now returns
to the keyboard handle and the driver waits for the edit acknowledgement
before measuring its mouse position. The final app check passed.
The unchanged finished-file limits are mean <1 and p99.9 ≤3 (ΔE2000 for SDR,
ΔITP for HDR). Neutral colour-stage checks and existing neutral GPU/CPU
export/Proof checks passed; the real-photo 800-nit ceiling check passed on
both renderers, with Proof byte-identical to export. No tolerances changed.
The initial suites exposed old parameter-count, section-count and model
serialization expectations; these were updated for the new HSL fields and
buffer tail, retaining all original parameter positions. The model test now
checks settings round trips and cache identity behaviour instead of a JSON
text hash. An unrelated Library source-file replacement check failed in the
initial Python run; no Library source ownership code was changed. It passed
in the final complete suite, with no outstanding fast-suite failures.

Known broader rendering limit: a highly saturated synthetic sweep (HSV
saturation .8, exposure levels −5 through +5) already exceeds the existing
GPU/CPU finished-file perceptual limits with HSL bypassed. The HSL arithmetic
probe agrees within the prototype limits and the moderate all-hue delivery
fixture passes the unchanged limits with HSL active. General photographic
acceptance, especially HDR appearance, still needs Steve's review; this work
does not claim that the unrelated saturated stress case is fixed.

### HSL prototype direction (Steve, October 22, 2026)

Steve approved building an isolated HSL/color-range prototype, leaving Claude
to refine the frontend. Share the eventual color operation between global
and local grades and share selection controls with the required hue mask.
The picker supports Pick, Add and Subtract: maintain disjoint included ranges
and feathered exclusions rather than filling every hue between samples.

The standalone prototype is in `codebase/tools/hsl-prototype/`; its README
documents the engine API, launch command, validation and frontend handoff.
It provides one multi-range correction, a GPU implementation with CPU
fallback, a photo picker and a demonstration local ellipse. It now shares its JS engine with the integrated app. Independent channels,
pipeline placement and persistence are built; Claude's design pass, Steve's
HDR visual acceptance and the hue-mask leaf remain open. This does not mark
the v1 hue-selection mask built.

Steve's decisions (October 22, 2026), after trying the prototype: the global
module uses DxO-style channels (All plus eight bands, each with its own edit,
refinable with the picker) plus up to four Custom channels for any
multi-colour pick. A local grade uses one multi-colour selection with one
edit, and the bands are quick starts. Both share one engine and one wheel.
Wheel ranges are control points; right-click deletes, as with path nodes.
Presets use the app's Adjustment Presets dialog. Global HSL runs after
Primaries and before Curves in both HDR and SDR; local HSL sits in the same
relative place inside each local grade. Codex builds the integration
(archived brief: `docs/technical/archive/briefs/codex-brief-hsl-integration-2026-10-22.md`); Claude
does a design pass afterwards.

## 6. Out of scope

Pixel painting and retouching beyond the required v1 Retouch brush,
layers and compositing, AI-based selection.

## 7. Detail and history

- Original tool definitions: [HDR_Finisher_PRD_v1.2 section 6](../archive/HDR_Finisher_PRD_v1.2.md);
  deferred items (Denoise, Clarity, Black & White, NEXT-01, PIPE-01,
  DETAIL-01): sections 11a to 11b of the same file.
- Local adjustments: [GPU_Local_Adjustments_and_Live_Scopes_Sprint_PRD](../archive/GPU_Local_Adjustments_and_Live_Scopes_Sprint_PRD.md),
  [local adjustments technical](../../technical/local-adjustments.md)
- Denoise: [denoising](../../technical/denoising.md)
- SDR Match: [sdr-match](../../technical/sdr-match.md)
- Minor bugs (all closed except MINOR-08, shelved):
  [Next_Sprint_Minor_Bug_Backlog](../archive/Next_Sprint_Minor_Bug_Backlog.md)
- User guide: [grade HDR](../../user-guide/grade-hdr.md),
  [grade SDR](../../user-guide/grade-sdr.md),
  [controls reference](../../user-guide/grading-controls-reference.md)

### Inpaint prototype controls — October 23, 2026

Steve requested the comparison methods inside the app for real-photo testing.
Standard inpaint remains the default with 10% hardness. The method menu adds
Edge feather, Preserve original texture and Replace texture from donors, each
marked prototype. All three reconstruct a full interior before applying an
independent edge feather (default 25% of radius); texture methods add a 0–100%
amount (default 100%). Original detail retains the native 5×5 high-pass residual
for tone/blotch correction. Donor detail uses clean PatchMatch correspondences
at native pixel phase, replacing rather than doubling the filled high-frequency
residual. Unlike the study's manual clean-strip donor, this selects donors
automatically. Pattern alignment and unwanted original-object outlines still
need Steve's real-photo assessment. Filtering runs in cancellable 64-row bands.

Apply settings updates a selected repair with its existing seed, frozen donor
exclusions and search rectangle when Size is unchanged. Retry explicitly changes
the seed. Methods, feather and amount save/replay with the repair and support
undo/redo across all shared-source consumers. Inner and outer cursor rings show
the full correction core and feather extent.

Validation criteria: Standard output unchanged; zero Texture amount equals Edge
feather exactly; deterministic saved replay, unchanged pixels outside the stroke,
finite unclamped HDR/negative values, and identical finished source for preview,
Proof and export. Known analytic texture fixtures check actual original-versus-
donor residual selection; natural-photo quality is deliberately left to Steve.
The existing one-second warm 24 MP deletion target also applies to donor-detail
repairs in the focused benchmark.

Validation outcome: both focused Electron drivers passed, including all three
prototype controls, same-seed Apply, undo/redo and bounded/full GPU refresh
agreement. Warm 24 MP multi-spot deletion measured 0.35–0.49 seconds at native
view and 0.81–0.96 seconds at fit, within the one-second target. The required
fast suites passed 585 JavaScript and 2,444 Python checks (3 Python skips);
only the known 3 edit-sync helper failures and 6 frontend wording-contract
failures remain. No test limits were relaxed. Real-photo quality acceptance
remains with Steve.

### Real-photo inpaint direction — October 23, 2026

Steve tested small dark spots on a textured real photo. Preserve original
texture with 71% Edge feather and 100% Texture amount worked well; Edge feather
alone still smoothed the center, and donor texture blended poorly. New brush
repairs now start with the successful original-texture settings. The other
methods remain available for comparison, and selecting a saved repair restores
its own recorded method and settings. This is acceptance of the direction for
small dark spots, not general acceptance for larger object removal.

Validation: focused Electron interaction passed with the new 71%/100% painted
recipe and saved-repair settings restoration. Required checks: 585 JavaScript
and 2,444 Python passes, 3 Python skips; the same 3 edit-sync helper failures
and 6 frontend wording failures remain. Processing and timing limits unchanged.

### Clone and Heal prototypes — October 23, 2026

Steve requested both brushes and supplied DSC00264.ARW for graded-photo
testing. Clone transfers user-selected original working pixels directly; Heal
transfers native source texture plus a harmonic boundary-difference correction
(smooth RGB correction on a maximum 128-by-128 grid; donor texture is never
resized). This follows the boundary-matching principle described in the
[GIMP healing reference](https://developer.gimp.org/core/algorithm/healing/),
with an independently implemented matrix-free conjugate-gradient solve. The existing Retouch CPU-first
exception applies; preview still uses the GPU after native source publication.

Both tools share Size, Edge feather, Opacity, source-space strokes, Apply
settings, selection, bypass, removal, history and saved replay. Alt-click or
Set source picks an anchor; each stroke starts at that anchor, maintaining a
fixed source offset while dragging. Cyan source circle and connector show
where pixels come from; selecting a saved repair restores its source. Choose
a new source and Apply to refine it. Retry remains Inpaint-only. Source pixels
come from the immutable interpreted original, before grading and prior repairs;
source strokes crossing the photo edge fail without replacing the last result.
Clone is direct copying; Heal is explicitly prototype pending Steve’s quality
review, especially across high-contrast edges, image borders and large strokes.

Validation criteria: exact integer-offset core copying and zero-opacity identity;
correct feather math; constant-tone healing preserves known donor checker detail
within 2e-7 on the small fixture and 5e-6 on the large bounded-grid fixture;
finite HDR/negative values without clipping; cancellation, stable saved/history
replay and shared Proof/export pixels. App tests cover both source-picking paths,
dragging, opacity and source editing. The supplied-photo comparison uses a
disposable copy with the saved global grade and RAW import settings, omitting
existing repairs; owner RAW/sidecar hashes must stay unchanged. Photo quality
is a labeled visual comparison, not an invented numerical acceptance gate.

The first graded-photo pass exposed a 2.2-second Heal update versus about
0.8 seconds for Clone. The harmonic solver now uses conjugate gradients rather
than repeated relaxation, with the same boundary constraints and maximum grid
size. The photo update target for this follow-up is one second through the
updated frame, leaving the established numerical fixture limits unchanged.

Validation outcome: both focused Electron drivers passed, including Inpaint
regression and manual-source controls, source edits, opacity and history. The
supplied-photo check used Steve’s saved grade on a disposable RAW copy, omitted
15 existing repairs for comparison, and verified unchanged owner RAW/sidecar
hashes. The final measured paint-to-frame times were 0.80 seconds for Clone and
1.24 seconds for Heal (down from 2.22); Heal remains above the one-second aim
and needs Steve’s responsiveness/quality assessment before more timing work.
Labeled crops and an HTML viewer are generated in output/retouch-transfer/.
Required checks: 585 JavaScript and 2,458 Python passes, 3 Python skips. The
same unrelated 3 edit-sync helper and 6 frontend wording failures remain. No
existing test tolerance or performance budget was relaxed.

### Compact Local and Retouch stacks — October 23, 2026

Steve requested six visible compact rows and a permanent scrollbar rail in
Local, with the same presentation in Retouch. Both stacks now use a fixed
six-row viewport with 32-pixel rows; the outer surface owns scrolling, so
there is no nested list scrollbar. The track remains painted and reserved
when the stack is empty or short. Retouch puts all Inpaint, Heal and Clone
repairs together at the top, with tool icons directly below and explicit
method labels in each row. Resume and Stop painting are compact icon actions.

Choosing any repair-tool icon clears the selected saved repair and activates
that tool for a new repair on the next stroke. Each tool has an independent
brush draft (size, feather, opacity and source); selecting an existing row
still restores that repair for Apply. Sources and drafts reset between photos.
Repair pixels, saved recipes and processing limits are unchanged.

Validation: the focused Electron panel and Clone/Heal checks passed, covering
six-row fit, seventh-row overflow, nontransparent short-list rails, shared
list ordering, independent sources/settings, and creating mixed repair jobs
without changing earlier jobs. Existing pixel, source editing, history and
preview checks passed. Required JavaScript: 585 passes and the same 3 unrelated
edit-sync helper failures. Python: 2,457 passes, 3 skips, the same 6 frontend
wording failures plus an unrelated Library source-ownership test failure
(`test_source_ownership_merges_tiers_promotes_and_rejects_stale_publication`,
expected ValueError not raised). No Library or pixel-processing code changed.


### Use the whole machine — October 25, 2026

Gamut, brush, grain and Denoise CPU work now share a machine-sized pool instead of half-CPU/eight-worker limits. Nested work runs inline to avoid pool deadlock. Retouch keeps the existing two-ROI memory allowance while allowing independent solves to overlap. Full limits, scratch timings and validation are recorded in
[Photo Library Part A](photo-library.md#part-a--use-the-whole-machine-october-25-2026).

### October 27 hue masks / Color desaturation batch checks

Fast suites ran once for both parts: JavaScript 636 passed / 3 failed;
Python 2,621 passed / 3 failed / 3 skipped. One failure in each suite was
an expected contract update: the peak shader now includes Color desaturation,
and saved branch ordering includes its four fields. Those expectations were
updated (no tolerance changes); focused shader/layout checks pass (12),
serialization contracts pass (2), and Color neutral/Match checks pass (2).
Four unrelated failures remain: library-scenes; library-single-ready;
`test_rgb_description_precedes_pixels_and_keeps_publication_guards[None]`;
`test_library_native_source_uses_same_repair_before_reduction` (CaptureCache
lacks `defer_store`). No broad GPU sweep or installer build was run.

### October 27 native hue refinement checks

Fast suites ran once: JavaScript 637 passed / 2 failed; Python 2,627 passed /
2 failed / 3 skipped. The four unchanged failures are:
- `library-scenes` (CPU fallback reports decoder failed).
- `library-single-ready` (`HDRLibraryScreenPreviews` undefined).
- `test_rgb_description_precedes_pixels_and_keeps_publication_guards[None]`.
- `test_library_native_source_uses_same_repair_before_reduction` (`defer_store`).

The seven hue behaviour tests pass (six in the focused run, plus the mixed
Hue/feathered-Luma test after correcting its fixture's operator spelling).
They cover native region/geometry agreement, reduction of native coverage,
neutral/fringe protection, HDR exposure invariance, unsampled inverted masks,
full Exclude neutrals range, opacity/invert and soft combinations. The focused
GPU delivery driver passes native preview and CPU fallback agreement plus
high-precision HDR/SDR export and Proof. The independent real-photo ceiling
check's unrelated Proof byte mismatch and JPEG stress limitation are recorded
in the refinement note above. Packaging specifications parse; no installer or
broad GPU sweep was built/run. Photo and sidecar remained read-only.

### Retouch GPU execution — October 28, 2026

All four Inpaint methods, Clone sampling and Heal boundary correction now run
on the GPU through bounded jobs in the existing delivery queue. Jobs contain
the complete Inpaint donor rectangle, source samples and Heal boundary ring.
Seven hardware cases (including exclusions, native reduction and all methods)
are deterministic on replay and exactly match whole-photo GPU reads. The CPU
and GPU share seeded proposal generation, Jacobi phase order and candidate rules;
all measured donor choices agree. CPU scoring, sampling and finish work use
machine-sized below-normal-priority lanes. Shared CPU preview is unchanged.

Completed patches are reused in the session under the existing cache limits.
No saved fields were added. Preview, Proof, export and batch export disclose
CPU repair fallback per photo in the app and log, including a reused CPU patch
with GPU finishing. Saved-grade reopening preserves those transient route
records. Full Proof and export files are identical for all three tools on both
routes; saved-grade batch exports use the requested route and disclose fallback.
Heal remains labelled a prototype pending Steve's visual review.

Warm synthetic 24 MP, 12 px spot, actual pointer-down through accepted frame
plus two animation frames (two passes after warm-up):

| Tool | GPU native | GPU Fit | CPU native | CPU Fit |
| --- | --- | --- | --- | --- |
| Inpaint | 0.558–0.590 s | 0.805–0.846 s | 2.890–2.988 s | 1.158 s |
| Clone | 0.426–0.488 s | 0.851–1.348 s | 2.884–3.084 s | 1.043–1.048 s |
| Heal | 0.517–0.596 s | 0.805–0.923 s | 2.838–2.899 s | 1.040–1.114 s |

Steve accepted these timings as usable on October 28. GPU target remains one
second; CPU targets are three seconds native and two seconds Fit. The two Clone
misses are retained, with no separate CPU search or shared-preview optimization.
A later shader parameter change lets different spots reuse compiled pipelines;
these accepted timing samples precede that change and were not rerun to chase
numbers. Results: `codebase/output/retouch-gpu-latency/result.json` and
`codebase/output/retouch-cpu-fallback/result.json`.

DSC04375 review: `codebase/output/retouch-review/index.html`, labelled GPU/CPU
native and Fit pictures of each tool on one disposable copy. Finished SDR
inside-footprint mean and p99.9 ΔE 2000 are reported next to the crops as
information only; no inside numeric gate. Existing finished-image limits apply
outside repairs. Owner photo and sidecar hashes are unchanged. Old saved repair
recipes can replay with different donors because both routes now use the shared
parallel search; this includes the DSC04375 copy and repair test fixtures.

Validation: seven GPU kernel cases; GPU/CPU delivery, full Proof byte identity
and batch route/disclosure checks for all three modes; bounded context tests,
patch reuse and cancellation checks. Fast checks at the first checkpoint:
Node 650 passed / 2 existing failures; Python 2687 passed / 3 skipped / 3 existing
failures. Existing failures are preset-header wording, RGB publication guard,
repair mock's `defer_store`, selected-source CPU fallback mock, and Single's
missing screen-preview mock. Final fast checks: Node 650 passed / the same two
existing failures; Python 2697 passed / three skipped / the same three existing
failures (431 s). No installer or push.

The approved 19-driver export/Proof group completed in 31.2 minutes at 0980635:
14 passed; five failed after one retry each. No unfinished checks and no relaxed
limits. All three protected project hashes stayed unchanged. Failures:

- `proof-grade-diagnostic`: a dialog intercepted the Proof tab click.
- `export-file-browser-interaction`: export control selection timed out.
- `preview-export-compare`: a dialog intercepted Fit after HDR region capture;
  no complete comparison verdict was produced.
- `library-export-menu`: HDR peak option visibility assertion failed.
- `edge-colour-raw`: Library GPU edge-colour reconstruction reported 63 invalid
  pixels, then 65 on retry, and refused that GPU result. These RAW cases have no
  repairs. The separate GPU edge-colour kernel driver passed.

The runner reports NOT READY for those five; this is not a clean release result.
The passing checks include HSL Global and Local delivery, tone zones, Color
desaturation, hue masks, GPU Denoise measurement, presets, export parity, Proof
sizing, batch UI, GPU smoke, the real-RAW HDR ceiling (GPU and CPU, full Proof
byte identity), HSL integration and framing. Logs and aggregate outcomes:
`codebase/output/retouch-export-proof/results.json`. These unrelated failures
were retained, not repaired or hidden in this Retouch task.

Final follow-up retains the completed replay worker/cache in an opened session,
with failed candidate replay still cleaned up. Repairs inherit existing source
priority/cancellation (interactive 0, Library 15, batch 20) rather than always
requesting interactive priority. Ten focused route/cache/cancellation checks
pass. The six actual GPU/CPU tool delivery cases passed again after this change,
including saved batch replay, fallback notices and full Proof/export byte
identity (`codebase/output/retouch-delivery-final.log`). The HSL driver keeps its
shared test-photo copy instead of deleting it. The Library stage capture and
Steve's accepted 0.8 s cold overhead are recorded in the Library module.

Finished SDR differences inside the DSC04375 repair footprints, information only:

| Tool | Mean ΔE 2000 | p99.9 ΔE 2000 |
| --- | ---: | ---: |
| Inpaint | 0.000002667 | 0.000009180 |
| Clone | 0.000001112 | 0.000004504 |
| Heal | 0.000001460 | 0.000005540 |

The rounded 8-bit crop pairs are identical; Steve's visual judgement remains the
acceptance criterion inside repairs. The viewer labels native and Fit GPU/CPU
pictures and states its source recipe and single-spot scope.


### November 4 — Library picture follow-up checkpoint

Saved-picture publication waits for the current presented frame. Tiled Fit can
reuse Grade's bounded scope picture or produce that picture after presentation,
without changing the viewer canvas. Zoom/overlay exceptions retain finishing
fallback. Saving rules, rendering controls, Export and Proof are unchanged.
The Library PRD records confirmed second-photo installation and incomplete timing acceptance. The
auxiliary scope canvas serializes scope and publication rendering; publication
can reuse its completed picture before histogram analysis finishes.

### November 4 — Control Panel visual follow-up

Steve authorized the v1 Control Panel layout: Both renditions above shared
controls, Per rendition with a pinned joined HDR/SDR switch below them, and
an SDR-only recessed Match row with a stale-match attention rule. Folder
borders are removed. Local puts New adjustment/tools before Masks · HDR + SDR;
Retouch puts its shared-before-crop note and repair tools before the list.
Toolbar icon buttons keep fixed padding-free targets; comparison icons and
zoom controls have sufficient width. Header actions occupy one row with compact
preset/reset columns, and bypass eyes suppress the old text glyph.

Validation: all 800 JavaScript checks pass; the real Electron review passes
menu hover, button containment, panel modes and SDR-only Match in all three
themes. Review captures: `codebase/output/v1-control-panel-fixes/`. The default
Library check reports no picture errors or memory violation, with an existing
frame-pause limitation recorded in the performance table. Python: 3,051 passed, 3 skipped; the pre-existing
`test_remembered_failure_does_not_hide_current_grade_cached_scene` still expects
422 but gets 200. It was left unchanged. Output remains 29.2 GB, below 100 GB.

### November 4 — Focus, headings and status polish

Pointer clicks/drags no longer draw a focus rectangle. Keyboard/assistive
focus uses neutral theme text ink. Module names consistently use sentence case,
including Raw development, Highlight reconstruction, Exposure bands, Highlight
compression, Crop & rotate, Black & white and Film look. Raw and source
headings inherit the correct title font; nested Film and color-wheel headings follow sentence
case. Panel titles and small marking labels keep their specified uppercase.
Zoom now reads minus, slider, plus, percentage, with a compact centered track
and no stretched enclosing shadow. Status entries have no top rule or raised
shadow, and Dismiss follows its message instead of sitting at the far edge.
The real-Electron review covers pointer/Tab focus, titles, zoom layout, status
action spacing and Export preview/grid transitions in all three themes.

Validation: 800 JavaScript tests pass. Full Python run: 3,049 passed and
3 skipped, with two old capitalization pins and the known Library cached-scene
failure. The two wording pins were replaced by real displayed-heading/style
checks; all 28 affected Python checks pass. The existing Library failure
(expected 422, received 200) was left alone. Real-Electron checks pass in all
three themes; captures and `review.json` are in
`codebase/output/v1-control-panel-fixes/`. Logs are
`codebase/output/focus-titles-{node,python,focused,library}.log` and
`codebase/output/control-panel-review.log`. Output remains 29.2 GB.

## November 6: shared underline tabs

Global/Local/Retouch, HDR/SDR, Proof preview, curve channels, scope dock and
wheel ranges use the same underline selection rule as workflow tabs. The
HDR/SDR switch retains its position and gets a larger readable label. This
changes only presentation; keyboard and saved grade behavior stay in place.
Validation is grouped in the final UI polish review.


November 6 accent polish: modified modules have a neutral dot beside Reset;
eyes are neutral when enabled, stronger when bypassed, and enabled switch
tracks are filled. Autosave uses ready green. Grouped final checks follow.


November 6 text-size trial: panel labels use 14.5 px (from 13.5), scope statistics and
the modifier hint line use 12 px, scope badges 11 px, Reset 14 px, and
thumbnail names 11.5 px. Fonts are
unchanged. Steve chooses the final sizes from before/after review captures.


## November 6: one range-selectable Color wheel

Shadows/Midtones/Highlights tabs expose one wheel at a time, keeping the
existing independent per-range values and saved format. The wheel has a
neutral centre, narrow hue ring, neutral spokes and visible puck. Modified
range dots, numeric °/% units, arrow-key tabs and selected-range double-click
reset are present. Steve's visual sign-off is pending in the UI polish review.
No grade processing changed; grouped checks include range retention/reset.


The November 6 screenshot review found the existing one-row Grade header
height clipped its mode tabs into the next label. The header now contains
both rows naturally; the updated captures verify the correction.


Final November 6 UI validation is recorded in [Desktop and release](desktop-and-release.md#november-6-ui-polish-validation-and-review). Text size and wheel appearance remain Steve's screenshot sign-off; no saved grade values or rendering changed.


Round 1 used a dark neutral wheel centre; round 2 below replaces it with
a transparent centre and an outlined puck in every theme. No colour tokens
were added.


## November 6: bypass-eye alignment (built)

The eye mask and diagonal strike are positioned from the same button centre,
independent of anonymous text/grid rows, in every theme.

## November 6: resize rails (built)

Grade, source, Library side panels, scopes dock and media-browser preview use
one-pixel divider tracks with overlapping nine-pixel invisible grab targets.
Existing pointer, keyboard and double-click handlers remain in place.

## November 6: Color wheels module reset (built)

The existing whole-module Reset is given sufficient header space for its
label and changed dot. It restores Shadows, Midtones, Highlights, Blending
and Balance together; wheel double-click still resets only the selected range.

## November 6: Color wheel drawing (built)

The panel shows through the wheel centre. Eight uniform SVG spokes and two
inner circles form a polar grid, and every theme uses an outlined puck.
The colour ring and pointer/value mapping are unchanged. Tabs are unchanged.

## November 10: component-sheet control plates

Built: joined tabs have equal tracks, centred labels and individual lift/press
shadows, with the Control Panel inset above and below. Crop/Rotate are named
icon-only tool plates. Fields are rounded recessed wells with internal units;
dropdowns lift and brighten their chevron on hover. RAW switches are plain
rows and Film section switches omit Enabled/Disabled copy. Titles use the
approved sentence-case section/subsection fonts and ending hairlines.
Keyboard handlers, tooltips, changed dots and saved grades are unchanged.
Grouped validation and the small two-theme review are in Desktop and release.


## November 13: fresh-photo disclosures

Built: opening a photo from Library, import, a project or recent files closes
Grade modules and RAW settings. Background reloads of the current photo preserve
the open modules. Adjustments are unchanged.

## November 13: expanded module headers

Built: expanded module headers use the panel surface and shared divider-below
token above the raised controls. Disclosure buttons retain visible keyboard focus.

## November 13: Film Look list order

Built: Portra 400 Natural is first in the built-in Looks. Preset identity and
recipes are unchanged; opening or resetting Film Look still starts Neutral.

## November 13: preset row selection

Built: Adjustment Presets rows select by click, Ctrl/Cmd toggle and Shift
range; Space/Enter select and arrows move between rows (Ctrl/Cmd arrows move
focus only). Export selected uses that selection. Search/reload clears selection
and its range anchor. Applying, renaming and deleting remain separate actions.

## November 13: crop shading

Built: crop mode shades only outside the frame. The cutout uses the same
normalized bounds as the frame on entry, drag, resize and aspect changes,
including a rotated image. Crop processing and exported pixels are unchanged.

## November 14: compact Metadata dismissal

The reserved Metadata rail now dismisses after an outside target receives its
click. Dismissing on pointer-down moved the framing/toolbar button before
pointer-up and swallowed the first click on the minimum Mac. The same framing
UI steps succeed on v0.9.2 before its missing local encoder stops delivery.
Clicks that open Metadata keep it open; the pre-click open state is captured
before dismissal. No grade, rendering, framing dimensions or delivery settings change.

### November 27, 2026: Unified scrollbars and status borders

The Grade Control Panel (Global, Local and Retouch), both boxed stacks,
and the shared Metadata and Scopes areas use the Library's 15 px native
scrollbar. The stacks show six rows before scrolling. The Grade and Proof
status rows have a top hairline.

**December 6 decision, supersedes the overflow-only panel layout.** Keep the
painted track and hairline on the Grade Control Panel, both boxed stacks
and Metadata, whether or not the content fits. The thumb and arrows only
appear with overflow. This keeps the Tone Range and other controls the same
width as sections open and close. Scopes, a readout rather than a control
panel, keeps an overflow-only lane.
