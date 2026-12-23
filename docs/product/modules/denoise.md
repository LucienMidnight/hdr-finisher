## December 23 — Clean Grain and split Film reads

The [native Film input](preview-and-gpu.md#december-23--native-clean-grain-input-for-film-look)
omits unused outer rows and columns from the GPU upload. Keep the
512 px reconstruction grid, full neighbourhood and prepared tiles.
[Neo comparison](../../technical/performance-table.md#december-23-2026--smaller-native-clean-grain-uploads-on-the-neo)
matched all eight native pictures and 20 peaks. Steve [deferred the
warning check](memory-and-caches.md#december-23--native-film-source-admission) to v1.1.

## December 23 — Clean Grain at native zoom

On the compact profile release idle Fit drawing buffers once a native
Clean Grain draw has its own workspace. Keep the finished image,
reduced inputs and native tiles for return visits. [Eight native
pictures and 20 peak values](../../technical/performance-table.md#december-23-2026--clean-grain-native-zoom-and-the-neo-reserve)
matched. Keep the 2 GB reserve failure under V1-115.

## December 23 — Deep Clean during Sony upload and native zoom

Grade fits Sony row offsets in full-width strips while the Bayer source
uploads. Keep 512 output rows per strip, the 32-row Gaussian radius and
one extra row for the gradient. Reflect only at the true sensor edges.
Keep the existing numeric promotion, two workers, holdout columns and
whole-sensor bank agreement. The synchronous delivery path is unchanged.

In compact Grade the corrected native viewport can now release a developed
input as soon as all tiles that need it have finished reading it. Count
overlap after lens correction and perspective. A missing or partly covered
tile keeps its inputs. Recheck current coverage after each completed
remap. Keep the filtered Bayer, the paired exact guide and the corrected
tiles for live controls. [Neo checks and pending warnings](../../technical/performance-table.md#december-23-2026--deep-clean-memory-on-the-neo).

## December 22 — Library Clean Grain

Steve approved testing the exact CPU route after the two-stage review.
Prepared 640 and 2560 px Library tiles use the ordered compiled loops
already used in delivery, with the existing NumPy fallback. Matching
2560 px draws in either order can transfer completed disk tiles within
one live scene. Check the source identity, epoch, geometry, refresh,
measured model and reconstruction controls again on the second draw.
Never share with an authored SDR base. No cross-photo cache or extra
workers. Each draw still releases its GPU resources.

[Build Previews on the Neo](../../technical/performance-table.md#december-22-2026--build-previews-with-clean-grain-on-the-neo)
was 3.63× faster on the Olympus with matching HDR and SDR bytes.
Keep the Sony reserve failure open. Active Grade already uses native
GPU cores and gains nothing from sharing these Library tiles.

## December 21 — Unfinished Fit work

Code review at `7505eeb8`. [Steve's session](../../technical/performance-table.md#december-21-2026--cold-and-warm-zoom-during-editing-on-the-neo)
shows repeated reductions with identical dimensions. Dimensions alone
cannot tell us how many had identical inputs.

- **Deep Clean.** The [December 19 change](#december-19--deep-clean-fit-during-a-zoomed-switch)
  lets a matching zoom to Fit finish an existing background reduction.
  A foreground Fit still belongs to its draw. When that draw aborts,
  `high-iso-grade.js` releases the unfinished bands, paired guide and
  optional level. The filtered sensor can survive. An idle refresh
  in `denoise-ui.js` can start another pass. A different viewport or
  guide can interrupt the first.
- **Film Look.** A stock preview, restore and commit can each invalidate
  a draw (`film-select-preview.js`, `render-coordinator.js`). Film runs
  after Denoise. A stock change alone need not change the underlying
  denoise terms, but the displayed grade must still change. The log
  lacks selection timestamps and individual cancellation causes.
- **Clean Grain.** `preview-pipeline.js` and `webgpu-preview.js` can save
  finished strips for certain same-edit navigation interruptions.
  Background underlayers, changed edits and partial viewports do not
  qualify. Check the cancellation reason and whether the checkpoint
  was saved and resumed before diagnosing a restart.

**Follow-up · V1-031.** An automatic foreground Deep Clean Fit can
now finish its ungraded planes after a downstream edit replaces the
draw. Keep the same photo, source, lane, geometry, lens, recipe,
dimensions and device. Retain the exact paired guide only on its own
grid. Recheck before blending. Only the latest valid draw may present.
Yield to a different target, cancellation for other reasons or memory
pressure. A zoomed enable now gets the same idle Fit preparation as
a method switch when Fit is absent. The existing viewer status reports
active background work. See the [Neo results](../../technical/performance-table.md#december-21-2026--cold-zoom-and-film-handoff-on-the-neo).

**Open work.** The first sensor filter still takes seconds. A 1456 × 972 Fit
alone holds about 113 MB of terms (five 16-byte planes per pixel).
That exceeds the [96 MiB disk entry limit](memory-and-caches.md#december-8-exact-high-iso-bayer-reuse-in-grade).
Disk reuse on reopen would not rescue an unfinished pass. Keeping
the terms alive longer can increase overlap even without another copy.
Preserve the exact 1024 guide and existing limits. See the
[zoom review](preview-and-gpu.md#december-21--cold-zoom-and-film-look-review).

## December 21 — Deep Clean core lifetime on the compact Grade profile

Keep the filtered Bayer, prepared Fit planes, exact guide and corrected
viewport. With the filtered sensor available in compact Grade, release
each developed input core after its last scheduled Fit read. After all
corrected tiles cover a native viewport, release the remaining developed
inputs. Disposal follows submitted work. A later geometry or pan may need
fresh development from the retained sensor. Delivery, a resident-only
source and larger profiles retain their previous strategy. The
[Neo replay](../../technical/performance-table.md#december-21-2026--deep-clean-input-lifetime-on-the-neo)
kept the exact Luminance picture. Warning headroom remains open.

## December 21 — Deep Clean guide and Fit trial on the Neo

[Heavy geometry replay](../../technical/performance-table.md#december-21-2026--deep-clean-geometry-and-live-guides-on-the-neo)
found duplicate assembly with HSL Edge Feather and Bloom. A full precision
second grid in the native walk saved 6–8 s on enable and about 4 s on Apply
in the trial. Two trials missed live Luminance and
one Apply capture differed. A separate control also missed the drag.
It reloaded the 1024 proxy in 2.737 s after release. HSL and Bloom
now share the prepared Deep Clean selector's confirmed guide dimensions
for the current source. They can reconstruct from the native planes even
when the RAW proxy has been evicted. Never guess a transformed size.

The [integrated pass](../../technical/performance-table.md#december-21-2026--one-deep-clean-native-pass-on-the-neo)
uses one native walk for the requested full precision Fit and 1024
guide once the confirmed dimensions are available. Both remain distinct
grids. Declined extra storage falls back to separate work. The optional
zoom scheduling trial was removed. Keep the reserve failure open.

## December 21 — Native Clean Grain tile coverage

The previous readiness check asked for tiles in the padding around
a source transfer that no draw used. The [Neo trace](../../technical/performance-table.md#december-21-2026--native-source-reuse-on-the-neo)
found 24 reads versus 35 or 42 tiles in the padded area. Remember
the actual packed reads of each complete native view, bounded by the
number of cached tiles. A partial pan cannot replace a full list.
Keep only keys so the allocator remains free to evict. Check source,
preparation, pixel controls and view before reuse. Plan every current
read again. [Returning to a view](../../technical/performance-table.md#december-21-2026--native-grade-allocation-overlap-on-the-neo)
now skips a large upload while its tiles remain. Even one pixel over a missing
tile boundary requires the source again. Reconstruction, blend and
delivery are unchanged.

## December 20 — Shared Clean Grain image for Bloom and HSL

Steve approved one native pass for Fit and the 1024 px creative
guide on matching, untransformed Grade sources. Both outputs sample
the same prepared components directly at their own positions. Keep
the reference blend separate from live slider values. Walk down one
column at a time and carry its last filtered rows to the next strip.
After interruption, resume only a matching Fit layout and rebuild
the leading overlap. Never publish an incomplete guide.

Keep the normal Fit path when the extra work cannot fit. A missing
guide can still be prepared separately. Neither an untreated source
nor a second resize of Fit is acceptable. [Neo results](../../technical/performance-table.md#december-20-2026--shared-clean-grain-image-for-bloom-and-hsl).

## December 20 — On-demand Grade guides

On an untransformed matching GPU Clean Grain source, use the known
native dimensions, colour space and source epoch to request the small
Bloom or HSL image. Both use native strips. Skip the unfiltered preview
download. Preserve the source-backed paths for transforms, other source
lanes, CPU preparation and delivery.

Only interrupted Bloom guide work can resume across grade revisions.
It must still match the photo, lane, original source, epoch, geometry,
calibration, guide controls, device generation and strip layout. Keep
completed strips in the existing bounded cache. A partial entry cannot
be displayed. An interrupted Fit calculation still requires the same edit.

The [first combined trial](../../technical/performance-table.md#december-20-2026--grade-fixes-on-the-neo)
added time by filtering overlapping rows again. The shared pass above
replaces that trial.

## December 19 — Deep Clean Fit during a zoomed switch

The existing background job can finish when a Fit click or continuous
zoom needs its exact dimensions on the same picture. Only a running
whole-picture reduction can do this. A different viewport, source,
recipe or guide interrupts it. The foreground still owns presentation.
No extra image, cache allowance, quality tier or rendering method.
Measure sensor filtering and cancelled work separately in diagnostics.
See the [Neo replays](../../technical/performance-table.md#december-19-2026--deep-clean-fit-adoption-on-the-neo).
The cold sensor filter remains open in V1-030.

## December 19 — Clean Grain neutral background support

Steve reported grey-blue patches on lips and a nostril. Reproduced at 37%
on DSC05622 with Large Splotch Size, Protect Color Edges off and full
Color Noise, Grain Evenness and Color Splotches. Zero Splotches removed
both. The cleanup for the surround of saturated marks could neutralise a
coherent colour with virtually no neutral samples.

The first trial faded the mark below the denominator floor. A sliver
remained above the lip. Instead, cap the seed at the existing saturation
point and fade the repair in only as neutral support grows from 2% to
10%. Use the same quarter-grid calculation in Python and WebGPU. This
keeps the existing patch match, overlap, blend, luminance and budgets.
The repeat [37%](../../../codebase/output/v1-manual-dec19/guard/DSC05622-mouth37-1.png)
and [100%](../../../codebase/output/v1-manual-dec19/guard/DSC05622-mouth100-1.png)
views cleared the visible patches. Check the older lettering examples
and the new portrait with Steve before release. The portrait regression
requires over half the red-minus-blue channel difference of the zero
Splotches control in each small warm patch. The old repair lost more
than half in both places. This is a local diagnostic for visible
neutralisation, independent of the existing finished colour limits.

The 50 MP Sony passed GPU and CPU comparisons at Fit and 110% in HDR
and SDR. The three dark RAWs produced matching independent Proof and
export frames and files under the normal CPU policy. The pre-encode
and decoded HDR ceilings held. These checks do not cover the exact
unsaved portrait grade.

Saved Clean Grain edits can change where weakly supported recovery
previously ran. Finished Library thumbnails refresh. The historical
Stronger mottle control stays hidden in the prepared renderer, including
when checkbox styles request flex layout.

## December 16 — Windows CPU Clean Grain reference

V1-013. The four December 6 failures reproduced on Windows at
`c96b12a7`. Since the hybrid was adopted, these checks explicitly select
the offline split reference. Its tile and strip windows now keep the
whole photo’s row alignment and final partial vector at native, half and
quarter resolution. Project the colour correction before trimming the
window. The independent full-frame calculation and exact equality checks
stay intact. The prepared renderer used by the app keeps its original
windows, arithmetic and memory budget. The earlier rejected fixed-order
experiment stays out.

**V1-092 · CPU-assisted preview.** Steve approved rounding the final
preview RGB to the nearest half-precision value after Evenness on
December 16. Halfway values use the even neighbour. Only CPU-prepared
Clean Grain records take this step. Keep the earlier colour mix,
GPU-prepared layers, Proof and export unchanged. In two
[Windows checks](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#december-16--windows-clean-grain-and-media)
the worst difference at 100% stayed within 0.88 times the existing
allowance. Keep the signed and halfway cases across a tile boundary
alongside the independent photo comparison.

## December 16 — Bayer cleanup before demosaic

The [RAW preparation changes](import-and-raw.md#december-16--bounded-exr-reads-and-signed-raw-preparation)
retain the existing Bayer noise observations, support and clamp.
They do not change hybrid Clean Grain, its calibration or the
Color Splotches control.

## December 15 — Compact Clean Grain Fit on smaller Neo photos

V1-089. A 24 MP Canon triggered a reserve failure at Fit after a
50 MP Sony. On the 8 GB Neo use the existing native 512 px tile
workspace for split Clean Grain in Grade even below the large-photo
cache threshold. Keep optional zoom preparation, HSL guides, source
coverage, reconstruction, cache shares and delivery unchanged.
[Canon agreement and six edits](../../technical/performance-table.md#december-15-2026--compact-clean-grain-fit-on-macbook-neo).

## December 15 — Native Clean Grain delivery on the Neo

Steve approved production integration after the six-photo trial.
For the [qualified recipe](export-and-proof.md), the hidden delivery
renderer uses the worker’s native noise measurement and existing split
Clean Grain calibration. It reconstructs the source in 4096 × 512
sections with the existing overlap, then hands one checked source to
both CPU renditions. Independent HDR and SDR edits can use the same
source. Keep the approved hybrid reconstruction and default Color
Splotches at 100%. Moving the slider still works and uses CPU delivery
outside the tested controls. No change to Grade or the deferred blue S work.
[Neo evidence](../../technical/performance-table.md#december-15-2026--integrated-clean-grain-on-macbook-neo).

## December 15 — Clean Grain delivery sampling

[Neo checks](../../technical/performance-table.md#december-15-2026--sampling-clean-grain-highlights-on-macbook-neo)
found the Sony's required correction in 0.21 s after GPU Clean Grain
and CPU finishing. A uniformly spaced sample missed it. This affects
only test delivery after the grade. Keep the approved hybrid appearance
and controls unchanged. The [six-photo check](../../technical/performance-table.md#december-15-2026--six-clean-grain-exports-on-macbook-neo)
repeated all three results exactly. The subsequent [production check](../../technical/performance-table.md#december-15-2026--six-production-clean-grain-exports-on-macbook-neo)
verified scheduling and mixed-renderer reporting for both passes.

## December 15 — Worker Clean Grain experiment

The [cold worker trial](../../technical/performance-table.md#december-15-2026--live-sony-batch-trial-on-macbook-neo)
uses the worker's noise model with the approved GPU calibration and
native reconstruction. The full Sony colour result reproduced the
earlier readback, including the strict peak. Keep the CPU delivery policy
and existing preview. No new defaults or approval for GPU delivery.
Steve approved [batch progress](../../technical/performance-table.md#december-15-2026--batch-progress-on-macbook-neo)
based on completed Clean Grain work. The existing CPU tile and row
notifications drive the batch meter without altering reconstruction.
The [worker diagnostic](../../technical/performance-table.md#december-15-2026--combined-clean-grain-trial-on-macbook-neo)
now counts checked sections by pixel area and records the Grain route
separately. Its Sony export with experimental JPEG XL correction matched
the earlier GPU Proof and finished frame. The shipping renderer, controls
and image stay unchanged. Require more sources and sustained checks.

## December 15 — Native Clean Grain readback experiment

Steve approved a test-only check on the 50 MP Sony. The existing GPU
renderer can reconstruct small sections and return every native pixel.
After the same CPU HDR finish, all runs met the colour and peak limits.
[Measurements and failures](../../technical/performance-table.md#december-15-2026--sony-native-gpu-readback-on-macbook-neo)
show about 10 s for combined preparation, reconstruction and readback
including assembly. The first two offline comparisons breached the
system reserve. Finishing the CPU reference before assembling the GPU
frame passed, including two optional full-size JPEG XL trials. The two
trial files matched each other. One correction kept both below the
strict 1000-nit target. The approved appearance and delivery policy
stay unchanged. Proof agreement, concurrent memory and actual batch
pace remain unverified for this method.

## December 14 — Ordered Clean Grain delivery calculations

Steve approved the two V1-081 optimisations. The prepared CPU tile uses
the existing native filter library for four-tap interpolation and the
brightness and colour guided lift. Keep the original tap order, float32
rounding, edge handling and three-tile scheduling. Unsupported layouts,
offset lookups and older libraries still use NumPy. The delivery scope
ends on tile return or error. Grade previews and Deep Clean keep their
existing implementations. See [verification](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#december-14--v1-081-integration).

## December 14 — Normal RAW export investigation

V1-081. The approved hybrid took about 147 s of each 50 MP Sony export
under the three-tile memory policy. A [local experiment](../../technical/performance-table.md#december-14-2026--normal-raw-export-investigation-on-macbook-neo)
combined interpolation and edge-aware colour reconstruction into ordered
float32 loops. Interior tiles took about half the time with the same bytes.
In the [headless batch comparison](../../technical/performance-table.md#december-14-2026--sony-batch-worker-comparison-on-macbook-neo)
the denoising stage took 49 s instead of 114 s. The final files matched.
Steve subsequently approved integration. [Integrated checks](../../technical/performance-table.md#december-14-2026--integrated-sony-delivery-on-macbook-neo)
measured 40.53 s for Clean Grain in the worker and 58.0–58.4 s in the
app. Both returns passed and the independent Proof matched the original
delivery exactly. The existing full-frame GPU trial exceeds the Neo memory
ceiling for this source. Keep the approved appearance and memory policy.

## December 14 — Large Clean Grain CPU deliveries on the Neo

V1-079. The backend still grew during denoising after both saved thumbnails
finished. Steve approved limiting the full-frame writer to three outstanding
reconstruction tiles when the input meets the existing large Grade condition
on 8 GB unified memory. Keep one queued tile per available worker up to
that cap. Preserve the tile boundaries, full precision, alpha and progress.
The ordinary preview, streaming guide, larger hosts and smaller pictures
keep their current scheduling. Large deliveries may take longer.

## December 14 — Clean Grain Fit on the Neo

V1-079. A 50 MP photo could exhaust the host reserve with a single Fit
reduction. Steve approved using the existing 512 px native tiles in place
of extra 1024 × 768 scratch and preparing optional zoom levels on demand
while the [large Grade condition](memory-and-caches.md#december-14--large-grade-photos-on-unified-memory)
applies. Fit and the first zoom may take longer. Keep the same full native
reconstruction, sampling positions, required guides and approved appearance.

## December 14 — Clean Grain delivery scheduling

Steve approved one outstanding full-image render tile per CPU worker
for V1-078. Submitting all 204 Sony tiles at once kept a saved Library
thumbnail waiting past its 15-second deadline. Refill as workers finish
so the same queue can serve the thumbnail. Keep the tile boundaries,
fit reduction, colour calculations, progress and memory limits unchanged.
The separate streaming band writer still joins each band before reuse.

## December 14 — Clean Grain camera review

**Approved for v1.** On December 14 Steve approved the hybrid Clean
Grain appearance at `2d56994d` on the MacBook Neo. This closes V1-008.
Keep the shared noise measurement, brightness protection, live controls
and existing quality limits. Color Splotches stays adjustable and starts
at 100%. The remaining [blue S edge issue](#7-open-work-and-next-steps)
is future work. Track slider responsiveness separately in V1-031.

**Why the hybrid changed.** Steve found excess grain and mottle on the
camera body at 100% in the earlier fast trial. He wanted the shadow
cleanup of the Stronger version with live feedback and separate control
over brightness and colour noise. The fast trial left fine coloured
speckle and omitted the wider patch repair. Bringing the repair back alone would
leave the fine noise. Reusing it with a stronger colour blend removed
much of the speckle but left coarse brightness noise in the camera
body. Each of the four live brightness bands now follows the ACEScg
luminance of the complete reconstructed band. Keep the gentler response
for medium and coarse texture. Bring fine brightness and colour closer
to the prepared result at the default settings. The top of the colour
range has less effect, especially at high Amount. Zero Amount still
bypasses the effect. Colour changes retain the V1-009 brightness guard.

The first hybrid prepared too much brightness cleanup. The unchanged
Detail check found no texture above its sharpening threshold at native
scale. Preparing everything at the normal defaults restored detail but
missed the HDR limit at full strength. Keep the colour preparation at
Amount 80 and Color Noise 90. Reduce its Luminance from 85 to 40.
This puts the brightness solve close to the default edit while retaining
strong colour cleanup. These are internal preparation values. Users
still start at Amount 60, Luminance 50 and Color Noise 75.

Prepare the older subtractive correction once with the same 112 px
overlap. Include it in the Splotches blend regardless of the hidden
preference. Reuse existing work planes. Storing the full correction
missed the HDR limit, even with a wider scale search. Centre the spot
contribution at half strength in the 16-byte record and keep five scales.
The noise measurement and limits are unchanged. Regenerate finished
Library pictures. Existing Clean Grain edits, presets and exports may
look different without changing their stored values.

**Keep Color Splotches adjustable at 100% by default.** On DSC00786,
100% left less broad shadow variation than 50%. In DSC05622 the iris
lost some warmth, even with edge protection. The effect on DSC05293
was smaller but the chair also became less warm. Use Luminance and
Color Noise for the main balance. Back off Splotches to recover colour
in small features. See the [five-photo review](../../../codebase/output/v1-008/index.html)
and [approved revision and checks](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#december-14--v1-008-hybrid-trial).

## December 14 — Denoise comparisons stay offline

V1-043. Launching with either old QUAL-1 variable now gives the standard
colour protection, RAW cleanup and cache keys. Only the offline crop
review can substitute the trial thresholds. Its comparison has a separate
RAW cache identity and restores the default even after an interruption.
The [three fresh dark RAW comparisons](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#v1-043--isolate-denoise-research)
matched the normal Proofs and exported files exactly.

## December 13 — Clean Grain for v1

Steve chose prepared Clean Grain for its live controls on the Neo.
Grade, Library, Proof and Export use one recipe across launches. Reopening
an existing Clean Grain project or applying a preset can change both the
preview and the exported picture. Denoise stays off on new photos.
The shared measurement, Deep Clean and the separate delivery route
policy stay in place. No migration or per-project renderer choice.
The [December 14 dark RAW checks](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#v1-016--full-size-clean-grain-on-dark-raws)
confirmed full-size CPU Proof and Export agreement. Compression remains
a separate visual review consideration.

The prepared recipe retains the stored Stronger mottle removal value
but hides the checkbox and ignores that value. The December 14 hybrid
uses the stronger repair within Color Splotches. The earlier approved
V1-002 checks remain available as historical references in the
unpackaged test harness.
Their results describe the split renderer only.

**December 14 · V1-009.** Steve approved correcting the fast trial’s
brightness error. Equal RGB averages can hide a change in ACEScg
brightness. At the actual slider weights, project the colour correction
onto constant luminance. Limit each decrease to the available positive
channel value. Distribute only the removed luminance to the increases.
Apply this to wavelet colour plus fringe repair, then to Color Splotches.
This protects signed shadows without a sudden change when one channel
rounds across zero. The CPU, GPU and packed fallback use the same rule.

The earlier common scale and then continuous bounding alone still failed
the dark HDR preview check. The half-strength reference lost too much
precision near black. Moving the reference alone hurt low strength.
Carrying fine-band rounding into the coarse band or tuning the shared
scale alone was insufficient. Store the fully corrected reference, carry
the rounding and choose the best of five adjacent scales at preparation.
Keep 16 bytes per pixel and the same live controls. Test the shader’s
brightness before half-float storage and the finished picture after it.
See [tests and shadow review](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#v1-009--colour-and-brightness).

## December 13 — V1-004 renderer comparison

On the Neo at `31677ca1`, three disposable projects retained the same
Denoise settings, including Stronger mottle removal on. The normal
renderer reproduced all five Grade crops exactly after relaunch. The
prepared trial rendered all five differently. Camera shadows showed
more coloured noise. The camera body measured mean 6.98 and p99 16.88
ΔE 2000 between recipes. Neither recipe showed a sampled change on
release. The normal renderer failed the live Amount check at Fit.
[Same edits and exports](../../../codebase/output/v1-004/index.html) ·
[Drag results](../../technical/performance-table.md#december-13-2026--v1-004-clean-grain-comparison-macbook-neo)

Each renderer’s full-size CPU Proof matched its own Ultra HDR JPEG
byte for byte on DSC00512. Changing the launch recipe changed the
delivered photo. The decoded SDR base crop differed by mean 1.25 and
p99 3.73 ΔE 2000 between recipes. Each stayed within the HDR ceiling.
The Library distinguished both finished cache keys in both renditions
for all three edits, while retaining the source key. These comparisons
describe two different algorithms. All agreed quality limits still apply.

## December 13 — Stronger mottle removal on the v1 branch

Before V1-004, the split renderer included Steve’s subtractive colour repair
from `a8a5d7bc`. The checkbox below Color Splotches starts on, including
when a project, sidecar or preset omits it. Explicit off restores the
previous v1 branch recipe. New photos still start with Denoise off.
The choice follows the shared edit through Library paste, Grade, Proof
and Export. Reset restores on. At zero Splotches the switch is disabled
and its value is retained.

The correction matches patches at quarter and eighth resolution. The CPU
and GPU use 112 native pixels of overlap to keep the last samples at tile
joins. Both use the fitted brightness guide even at zero Grain Evenness.
At partial strength the correction cannot exceed the chroma of either
the native or prepared stock blend. Preserve signed shadows and the
native channel floor. Where a clipped fringe prevents the compact record
from representing that blend, keep the stock pixel. Reduced zoom carries
the stock bound through resizing. Moving Splotches blends the prepared
results without repeating the patch search.

**December 13 decision · V1-002.** Steve approved keeping the December 12
shared noise measurement and using the [new reference pictures](../../../codebase/output/clean-grain-cn/index.html)
from `55ae0756` with all limits unchanged. Ten of the 16 views differed
from December 10. The eight camera and two logo views passed against
the old pictures when only the old measurement was restored. The upper
earbud rim showed no cool gain against stock with the same measurement.
Retain the December 10 pictures for diagnosis. The normal comparison
pins the new 16 Grade images and three matching stock controls by
checksum. Keep mean ΔE 2000 below 0.3 and p99 below 1.5 on each view.
The prepared trial is a separate V1-004 decision.

## December 13 — Deep Clean with Perspective and Crop

Steve saw noise return after applying Perspective while Deep Clean stayed
switched on. He chose support across Grade, Proof and Export. The old
geometry refusal affected all three. Existing enabled grades now render
Deep Clean through these edits with their saved settings.

Deep Clean works on the original Bayer grid. After orientation and Lensfun,
Grade and GPU delivery map each corrected tile back to that grid, including
the neighbouring pixels for bicubic sampling. They transform the five
linear slider terms before reducing them for display. Crops, flips and
right-angle turns alone use direct pixel selection. The CPU route applies
the existing geometry operation to the developed result. Even-sized
sensor cells can yield an odd-sized corrected picture.

A geometry edit keeps the sensor work. Rebuilding the corrected Fit view
took about six seconds on the two Sony photos on the MacBook Neo. Repeating
the warp during slider movement made native zoom slow. Reusing corrected
tiles brought all four controls to 7–11 live pictures per second at 124%.
See [measurements](../../technical/performance-table.md) and
[cache policy](memory-and-caches.md).

## December 14 — Repeated Mac display reports

A duplicate report interrupted Clean Grain Fit after the large GPU
reservation, then prepared CPU Grain in a hidden Grade view. Keep a
current foreground reduction at the same Fit size on an unchanged Mac
screen. The renderer rechecks the surface before presentation. Ignore
duplicates while Library is active. Changed display capabilities and
window sizes still redraw. Keep the same pixels, zoom levels and limits.
[Neo replay](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#december-14--v1-076-duplicate-display-reports).

## December 13 — Leaving Grade with Denoise enabled

The Grade preview watchdog and a pending wheel zoom could independently
restart full-photo CPU Denoise in Library. Both now respect the pause
when leaving for Library. [Library behaviour](photo-library.md#december-13-2026--keep-grade-paused-in-library).

## December 13 — Clean Grain off/on at display zoom

Steve reported a stuck “Loading fit resolution” at about 96% after
comparing Denoise off and on. With a prepared GPU Clean Grain result
parked, keep the original picture on a visible patch above Fit and
below 100% in automatic Grade zoom. This keeps enough room for Bloom
when turning Denoise back on. When recalculating, carry the existing
GPU workspace across if large enough. Replace the calibration and
invalidate the prior rendered pixels as usual. The heavy DSC05622
replay restored the exact denoised view after the toggle.
[Measurements](../../technical/performance-table.md#december-13-2026--clean-grain-bypass-macbook-neo).

## December 13 — Prepared Clean Grain trial

Steve wants live control over fine detail with colour correction enabled.
He accepts a new look and a one-time wait when enabling Denoise. The
existing Clean Grain picture is a visual reference. A visible change
when releasing a slider is unacceptable.

**Launch.** The trial originally required a separate Mac launcher.
V1-004 retired that launcher and the environment override. The
[decision above](#december-13--clean-grain-for-v1) applies to every launch.

**Original trial preparation, superseded by the December 14 hybrid.** Reuse the existing shared noise model and
Evenness fit. Work on native pixels with the existing margins. Compute
one wavelet result at Amount 80, Luminance 85, Color Noise 90, Detail
Recovery 50 and all four sizes 50. Keep four separate brightness
corrections. Run bounded fringe and splotch cleanup against that fixed
result, including edge protection. Keep the two colour corrections
and the Evenness shift separate. The GPU caches the layers for the
current window or Fit. A new source, new view outside coverage, eviction,
recalculation, correction switch or Splotch Size change can require work.

**What stays live.** Amount drives both brightness and colour. Detail
Recovery changes the two finest brightness bands. The four size controls
now affect brightness only. Color Noise weights the combined wavelet
colour and fringe correction and scales the Splotches contribution.
Evenness follows the Fine and Medium brightness weights. At a given
slider value the same mix applies during motion and on release. CPU
delivery rebuilds the same layers by tile with full precision. CPU
fallback retains its existing packed transfer with the other strengths
applied before transfer. Only the GPU layer cache targets live feedback.

**Results.** With the optional GPU delivery path, the first wide HSL
Feather Proof fell back to CPU. The concurrent CPU guide calculation
reserved 1.57 GB. Limiting it to three workers on the 8 GB unified
host allowed GPU Proof to complete. The final CPU and GPU checks
passed for neutral and wide Feather at the exact 1000-nit limit.
All 39 Grade drags on the Mac changed the picture and held the same
sampled pixels on release. The earlier two-result blend, reduced
input and screen-sized correction trials failed the detail requirement.
This version applies the same prepared corrections to both pictures.

**Open work.** Check slider response with Steve (V1-031). Verify the
behaviour on the PC and other GPU drivers. See the [drag ledger](../../technical/briefs/realtime-drag-ledger-2026-12-04.md#december-13--prepared-clean-grain)
and [measurements](../../technical/performance-table.md#december-13-2026--prepared-clean-grain-macbook-neo).

## December 13 — Native Clean Grain calculations

The GPU combines neighbourhood calculations for the brightness and
colour guides and stores variance with the second native blur. The
separate-pass path remains available on smaller devices and acts as the
exact reference in the tile test. These changes keep the December 12
recipe, tile dimensions, memory limits and Deep Clean unchanged.

Larger tiles, a combined guide reduction and a single-pass two-axis blur
gave mixed results at Steve's zooms. Keep the separate blur axes and
preserve float32 rounding before subtracting the local mean. All 16
slider and zoom combinations matched the previous finished viewport
and showed identical sampled pixels before and after release.

**Open work.** Feedback on the heavy grade still takes more than
100–200 ms. Fit needed 4.68 s for its first change. See the [native calculation
trials](../../technical/briefs/realtime-drag-ledger-2026-12-04.md#december-13--native-clean-grain-calculations)
and [timings](../../technical/performance-table.md#december-13-2026--native-clean-grain-calculations-macbook-neo).

## December 12 — Stable Clean Grain detail across release

Steve accepts a small change to existing Clean Grain grades so that a
held value and the released picture look the same. The previous preview
trial could change individual pixels on release. The revised renderer
uses one recipe for both. Existing project files need no conversion.

- Grade, Export and Proof share the native CPU estimate for Clean Grain.
  The old WebGPU estimate sampled 16 windows where CPU used up to 64
  and repeatedly picked the same columns for fine noise. The generic
  WebGPU estimate, Library live scenes and Deep Clean stay separate.
  The authored SDR base is measured after geometry. A scene estimate
  retains its source noise floor.
- Evenness now measures residual grain at reference strengths. The GPU
  and CPU prepare the same reference for wide HSL Feather and Bloom.
  Amount is 60, Color Noise 75, Luminance, Detail Recovery and all four
  noise sizes 50, Evenness and enabled Color Splotches 100. Keep the
  actual correction switches and Splotch Size. A new source, geometry,
  repair or relevant guide recipe still invalidates the affected work.
  Bypass remains untreated.
- The displayed picture uses the actual sliders. Below native zoom the
  viewer filters original pixels for the visible rectangle and margins
  before shrinking on the final output grid. The padded source window
  stays inside the existing allowance. Splotches and Evenness can reuse
  the reduced channels directly. Fit covers the whole native photo.
  The faster reduced-input Fit preview failed the release comparison.

**Open work.** The eight main controls still need faster native
reconstruction for 100–200 ms feedback on the heavy grade. Fit still
misses the short drag. See the [drag ledger](../../technical/briefs/realtime-drag-ledger-2026-12-04.md#december-12--stable-clean-grain-detail)
and [action timings](../../technical/performance-table.md#december-12-2026--stable-clean-grain-detail-macbook-neo).
The shared estimate corrects the IMG_0114 wide Feather comparison.
The December 6 dark-photo and encoding limitations still apply to
opt-in GPU delivery.

## December 12 — Prepared Clean Grain Amount at Fit and below native

The target also applies at 95%, near Steve's editing zoom. On DSC05622,
the heavy Grade showed no live Amount pictures at Fit or 74% and two at 95%.
The same Clean Grain settings with Exposure and Shadows showed feedback at
Fit, with one live Amount picture at each intermediate zoom.

A prototype blended two prepared native reductions and kept HSL Feather
guide reuse during the hold. At Fit, 74% and 95%, the first Amount picture
arrived in 15, 84 and 81 ms. The SDR release difference passed at Fit
and exceeded the p99 target at the two intermediate zooms. The
square-root blend also exceeded the HDR p99 target at 74% and 95%.
A 95% Amount pair held 164 MB of the available 234 MB reduced-picture
cache. Blending the unfiltered reduction or applying a display-grid
delta to the native anchor also exceeded the Fit colour limit.
Whole-range, all-slider interactive preview remains open.
[MacBook Neo measurements](../../technical/performance-table.md#december-12-2026--prepared-clean-grain-amount-macbook-neo)

## December 12 — Live Denoise in a loaded picture

Steve wants each pixel-changing slider to show a changed image within about
100–200 ms, continue changing during the drag and settle to the exact grade
on release. This applies at Fit, 74%, 100%, 124.1% and about 165%. The status
reports a Denoise update when the loaded picture is still mounted. Opening a
new photo and loading a new view retain their loading status.

Clean Grain can use the last brightness-grain fit and matching HSL Feather
and Bloom guides while drawing a magnified viewport. A release rebuilds the
required fit, guides and native reductions for the final values. Color
Splotches uses the prepared blend when available. Applying the filter to the
display-grid source as a Fit or 74% shortcut produced a visible jump on
release in the heavy grade trial. Work on a responsive reduced preview
remains open. Deep Clean can reuse more Lensfun terms by preparing only the
visible pixels for a Grade without any neighbourhood stages. Admission uses
the existing memory limits. [Drag findings](../../technical/briefs/realtime-drag-ledger-2026-12-04.md#december-12--live-denoise-sliders)

## Dec 11, 2026: Steve retired Fine Grain; Deep Clean + Clean Grain remain

Clean Grain remains selected by default, with Denoise off. An unsupported
saved method uses the default Denoise settings without a dialog. Opening
the two curated grades that used Fine Grain, `IMG_0790.CR2.hdrf` and
`_DSC7970.ARW.hdrf`, does not rewrite them. Deep Clean still uses the same
signed Bayer development in Grade and native GPU/CPU delivery. The dated
trials below remain as a record of earlier recipes and measurements.

### December 11 — Keep Clean Grain Size guides warm

The settled histogram and Peak Fit use the same Clean Grain reconstruction
as before. Matching reduced levels are borrowed without taking over the
viewer's place in the cache. A measurement's own level may replace stale
measurement work or an as-yet unused zoom prefetch, but not a prepared
viewer level. When the viewer returns to an already prepared Splotch Size
pair after an Amount edit, it releases the temporary Amount guide.
Above Fit the viewer gives up the inactive Fit recipe before an unvisited
prefetch, which leaves a slot the exact scope can use.
[MacBook Neo timings](../../technical/performance-table.md#december-11-2026--clean-grain-splotch-size-cache-macbook-neo).

## December 6 — Shared Clean Grain noise estimate trial, not adopted

Steve approved changing GPU Clean Grain if it matched the approved CPU
delivery. The trial gave WebGPU Grade, Export and Proof the same native
64-window CPU noise fit as CPU delivery. Generated SDR reused the HDR scene
fit and an independent authored SDR base measured its geometry-fixed pixels.
Matching the GPU windows and columns alone would still leave a different
histogram fit, so sharing the CPU result was the cheaper exact calibration.

The candidate is **not built**. Even with identical noise estimates, the
18 MP frame failed the HDR limit before encoding at 0.096 mean / 6.089
p99.9 Delta E ITP. Of the 45,957 pixels above 3, 99.85% had a CPU HDR
maximum channel below 1 nit. Trace those deep shadows through Clean Grain
reconstruction and HDR finishing before revisiting the estimator. The
four existing CPU tile/strip exactness failures are still separate.
See [Export and Proof](export-and-proof.md#december-6--shared-clean-grain-fit-trial)
for the encoded result.

## December 6 — Separate CPU and GPU delivery measurements

Steve approved using the cold CPU Export noise estimate for all CPU Export
and Proof renders. A warm Grade can no longer replace it with a GPU estimate.
GPU delivery shares genuine GPU estimates with Grade but does not use CPU
delivery estimates or Grade's CPU fallback. CPU and GPU estimates are not
yet interchangeable. The sampling and reconstruction algorithms are unchanged.

On the 5202 × 3464 Canon IMG_0790 scene, CPU delivery measured 64 original
256 × 256 windows (4.19 million pixels). WebGPU measured 16 (1.05 million).
The variance fit changed from a = 0.000102696 and b = 0.000000753039 to
a = 0.000102025 and b = 0.000000733315 (−0.65% and −2.62%, c = 0
on both). Relative band sigmas moved +0.47% to +1.49% for luma,
+2.61% to +4.68% for the first colour component, and +6.56% to +9.94%
for the second. On the same 16 windows both variance terms and the
coarser band sigmas agreed within 0.013%.

The remaining disagreement comes from fine-band tail sampling, not
float precision. GPU takes every 64th pixel, repeatedly selecting the
same four columns in each 256-pixel window. On the exact same scene and
windows, changing only CPU tail sampling to that stride reproduced the
GPU fine-band sigmas within 0.007%. The two finest sigmas of the second
colour component rose from 1.7555 / 0.8191 to 1.8732 / 0.8730,
against GPU's 1.8733 / 0.8731. Staggering the sampled columns returned
those values to 1.7616 / 0.8216, but does not address the smaller GPU
window grid.

This remains the built behavior. The shared fit trial above did not
qualify a replacement.

## December 5 — Whole-picture CPU Micro Grain admission

The preview checks fresh app headroom for its native RGB assembly and its
existing tile workspaces. It submits fewer unchanged tiles at once when less
scratch fits. If private RGB plus one workspace cannot fit for a reduced
lens-corrected view, it assembles the same native pixels in job-owned scratch
and keeps the existing Lensfun and reduction order. The scratch lease remains
held until submitted tiles finish, even if a new adjustment supersedes them.
The full reconstruction still dominates a cold lens-corrected Fit result.

## December 5 — Windows exact Micro Grain viewports

For a lens-corrected Micro Grain viewport with Texture, the compact CPU
filter uses the parent frame's column layout. This fixes a rounding drift
from OpenCV's vector and scalar filter loops; no lens arithmetic or whole-frame
Texture pixels changed. All eight crop, turn, flip, Texture and scan cases
still pin exact visible pixels against the full grade.

**Clean Grain open work, December 6.** Windows CPU tiles and strips can
round differently from the whole image. Fixed-order luma, B3 and magnitude
made all four exact checks pass and changed at most 2.98e-8 scene-linear.
However, the AVIF gain-map encoder amplified the change at a few decoded HDR
pixels. All four cases exceeded the existing p99.9 Delta E ITP limit of 3,
with repeat baseline exports byte-identical. Steve approved only an
invisible change, so the candidate was not adopted. Keep the exact checks
and the colour limits. The gain-map stage isolation ruled out a measurement
artefact. Do not adopt the fixed-order change with the current encoder.
The next route should preserve the existing CPU render exactly. Keep its
512-pixel owner tiles and use their original arithmetic wherever a different
window or strip needs the same pixels. Qualify the old finished CPU output
and the four exact checks before adopting any layout change.
[Windows measurements](../../technical/audits/2026-12-05-pc-phase6-triage.md#december-6-clean-grain-delivered-output-check)

The owner-layout crop trial kept the original CPU arithmetic but still
failed exact float agreement with the production serial renderer and the
independent whole-frame calculation. Current whole-image CPU renders also
differed slightly between a few identical calls. No tile, strip or export
change was adopted. Isolate the existing repeat drift before revisiting the
owner layout. The current encoder and all four exact checks stay in place.

**CPU repeat drift isolated, December 6.** In both Grain methods, the
Windows OpenCV/IPP magnitude result can change when only the destination
address changes, including with one CPU thread. Fixed 32-byte alignment
stabilized the tested repeats without changing the arithmetic or the
quality controls. The trial selects one float result and can change a
few rendered samples, so it is not built. It is separate from Clean
Grain's width-dependent filter rounding. All four exact tile tests
still fail, even though the 419 × 454 full-width strips match in the
trial. Leave renderer, encoder, memory and test limits unchanged.
[Repeat and delivery evidence](../../technical/audits/2026-12-05-pc-phase6-triage.md#december-6-cpu-grain-repeat-drift).

**Full-native alignment follow-up, December 6.** The same alignment-only
candidate removed scene-linear repeat drift in the full-size Sony Clean Grain
and Canon Micro Grain trials. No SDR or HDR preview codes changed and the
delivered AVIF and Ultra HDR JPEG matched the unmodified exports byte for byte.
The portrait Clean Grain HDR JPEG XL also matched, with only one baseline
export. Steve approved adopting the fix on these three results (December 6),
so the alignment-only change is built. The remaining 15 photo, method and
codec combinations and a second portrait baseline run with the next focused
release check. The separate Clean Grain tile exactness problem remains open.
[Native trial](../../technical/audits/2026-12-05-pc-phase6-triage.md#december-6-full-native-cpu-grain-alignment-pilot)

### December 5 - One Denoise for HDR and SDR (Steve's decision)

Steve, December 5, 2026: "move Denoise into the global adjustment area so
it's locked between SDR and HDR." His portrait DSC05622 had Clean Grain on in
HDR and Denoise off in SDR, which left noisy specks in the SDR picture.

Built: a photo now has one Denoise (on/off, method and every slider). It sits
with the other shared modules in Grade's Global tab, above the HDR grade / SDR
grade tabs, and applies to both renditions. The saved grade stores one
`denoise` block (`schema_version` 2) instead of one per rendition. Preview,
Proof and export of both renditions read the same settings; each rendition
still prepares its own pixels, because an authored SDR has its own source.
Changing Denoise while viewing one rendition marks the other one's
preparation out of date. Match, Rematch and Revert rendition leave Denoise
alone. Denoise presets and Paste grade treat it as one shared group.

Old grades are not converted (pre-1.0 rule). A grade saved with Denoise per
rendition opens with Denoise off; when it had Denoise on, Grade shows the
usual "settings from an older version were replaced" notice. Saved
"HDR Denoise"/"SDR Denoise" presets no longer appear.

### December 4 - Grain Evenness decoupling trial (crop sign-off open)

The prototype measures spots and edge fringes on the pre-Evenness
wavelet. Grain Evenness then adds a separately stored brightness
correction. Changing it no longer invalidates prepared colour work.
Fit and native zoom can reuse their existing cache space, but a missing
native tile still needs reconstruction. The saved control values and
Micro Grain do not change. Existing Clean Grain pictures can look
different. The original flat-grain and spot gates pass on both photos.
The lifted Canon shadows still show a visible difference (worst crop
mean Delta E 2000 of 0.65 and worst p99 of 6.53). Review the Canon and
Sony 1:1 crops before adopting this
order. [MacBook Neo replay](../../technical/performance-table.md#december-4-2026--grain-evenness-decoupling-trial-macbook-neo)

### December 3 - Color Splotches cache reuse and the wheel-to-Fit handoff

Magnified Grade can keep the existing packed Color Splotches inputs when
they fit the native Denoise tile allowance and the whole-app limit. A
strength drag uses those same inputs from the first frame through release.
It does not convert the whole view to a second cache on release. Views that
cannot afford the packed route still use the blended half-float route.

Grain Evenness is different. Color cleanup measures the wavelet result,
including Evenness. Local brightness, noise, normalized chroma, spot
weights and the signed-channel bound all depend on that result. Neither
blending two cleaned pictures nor adding one fixed color delta preserves
the exact pixels between the endpoints. A deterministic 119 × 83 spot
fixture differed in 16 RGB channels even after half-float rounding. The
exact Evenness rebuild remains open
for speed work, including the first cold Fit after an Evenness edit. No
lower-quality blend was substituted. Micro Grain and delivery are unchanged.

When zooming out needs a cold Fit Clean Grain rebuild, Grade never locks
zoom on the old scale: if a covering Fit canvas is already mounted, zoom
moves immediately and defers the cold rebuild until 200 ms of wheel quiet.
The exact Fit picture replaces the older Fit base and the settled scope
refresh follows. Warm Fit zoom-outs still draw immediately (~5-15 ms).
[MacBook Neo replay](../../technical/performance-table.md#december-3-2026--clean-grain-slider-and-wheel-to-fit-follow-up-macbook-neo)

### December 3 - Exact Clean Grain fit reuse and bounded slider release

Grade keeps the four most recently used exact brightness-grain fits for
the open photo. A hit moves that fit to the front without recompiling
shaders or reading the source again. Amount, Luminance, Fine and Medium
Noise and Detail Recovery still affect the full-frame measurement.
Color Noise, Color Splotches and changes between nonzero Evenness levels
do not change its coefficients. A new setting still measures the whole
source. An earlier fit can give drag feedback, but never marks a newer
picture exact.

At native zoom, a stationary Clean Grain slider or size change redraws
the guarded visible region. Pan, zoom and geometry changes keep the
normal coverage rules. Color Splotches can finish a live snapshot
before moving on to the newest input. It still needs to build the
packed colour cores if they are absent, so feedback may come only
after release on a large view. Micro Grain is unchanged.

**December 9 follow-up.** The reported 60 Hz Color Splotches stall was a
test counter dropping notices when the next draw started before the
current draw's animation-frame callback. Compositor captures confirm the
stock app continued changing the visible picture throughout the hold.
The measurement now samples the accepted GPU picture at refresh time.
Amount and Color Noise do not share the fast prepared Splotches blend.
A native Amount edit can spend its whole hold waiting for source pixels.
Sending it through the Splotches draw queue still needed those pixels, so
that experiment was dropped. No picture, cache or scheduling changes were
made.
[MacBook Neo replay](../../technical/performance-table.md#december-9-2026--clean-grain-30-and-60-hz-slider-replay-macbook-neo)

### December 3 - Less GPU work for the same Clean Grain picture

Fit reduces the same full native Clean Grain result using 1024 × 768
reconstruction tiles when their temporary work space fits. If admission
refuses the larger work space, Fit uses the original 512 px tiles before
allocating it. Native zoom still uses its 512 px cache cores. WebGPU folds
adjacent reconstruction and full-frame calibration stages together without
changing the sample grid, reduction order, controls or limits.
[MacBook Neo verification](../../technical/audits/2026-12-02-mac-interactivity-audit.md#track-2--exact-webgpu-clean-grain-fusion-and-wide-fit-tiles)

### December 2 - Exact Clean Grain slider work in Grade
### December 2 - Split-resolution Clean Grain

Clean Grain keeps the two finest brightness bands and edge-fringe cleanup at
native resolution. It uses half-resolution work for the next band and Small
spots, and quarter-resolution work for the coarsest bands and Large spots.
It lifts the colour correction back with the surrounding brightness and
colour as guides. Spot and fringe correction preserve scene brightness and
never turn a non-negative channel negative. Fine Grain · Experimental
keeps its Bayer recipe.

The controls and saved grades are unchanged. Existing Clean Grain pictures
can look different. Library rebuilds the affected finished pictures without
rebuilding the RAW. Fit still reduces a full native Clean Grain result, so it
does not trade away the grade at the smaller view. CPU tiles and delivery
strips use the same four-pixel grid as WebGPU.
[MacBook Neo verification](../../technical/audits/2026-12-02-mac-interactivity-audit.md#phase-4--split-resolution-clean-grain)

When the visible native view fits the existing budget, Color Splotches
uses the same packed reconstruction through a drag and returns to
half-float cores on release. It still rebuilds those cores when the
packed set does not fit. Fit can warm the next calibration during a
held slider pause, and release reuses a matching result. A provisional
Fit picture is not exact for a newer grade. No pixel recipe or memory
allowance changed.
[MacBook Neo measurements](../../technical/audits/2026-12-02-mac-interactivity-audit.md#stage-3--exact-clean-grain-slider-responsiveness)

### December 2 - Native Clean Grain reuses 512 × 512 cores

Magnified Grade uses the same frame-aligned Denoise inputs for picture,
HSL and Clarity work. The CPU backup sends one packed tile per core
instead of resending the whole border for every reader. The GPU stores
the exact blended half-float input, so other grade edits in a warm
view do not rebuild those cores. Native GPU Color Splotches changes rebuild
the affected cores instead of blending cached endpoints. Fit and reduced
zoom still retain their separate endpoints for live blending.
[MacBook Neo verification](../../technical/audits/2026-12-02-mac-interactivity-audit.md#stage-1--native-clean-grain-core-reuse)

### December 1 - Less repeated work in Clean Grain

GPU calibration and reconstruction reuse the first two wavelet blurs
already needed for the noise map. Neighbouring Grain samples share tap
reads without changing the additions or edge rules. Grade Fit can use
prepared source metadata instead of downloading an unused original mip.
The native strip transfers, output levels, cache and memory limits are
unchanged. [MacBook Neo measurements](../../technical/performance-table.md#december-1-2026--clean-grain-fit-and-grade-frame-pacing-macbook-neo)

### December 1 - Simple is retired

Clean Grain is the default in both HDR and SDR. Denoise still starts off.
At that point, Fine Grain remained available for supported Bayer RAWs.

Projects, Library sidecars, pasted grades and presets that used Simple
(`standard`) or omitted the method now use Clean Grain. The two methods use the
same sliders, so the switch keeps those settings and leaves other
edits alone. The rendered noise and colour can look different. Opening an
older project does not rewrite its file. Library rebuilds finished pictures
when the recipe changes, without invalidating the underlying RAW development.
Export and Proof use the same converted recipe as Grade.

### November 29 - Warm Clean Grain Fit comparisons

A bypassed Clean Grain Fit view keeps one matching prepared picture during
ordinary cache reclaim. Turning Denoise back on can reuse it. Critical
pressure and new allocations can still reclaim it.

At native zoom, Simple can keep the first exact viewport's tiles and reuse
them after an off/on comparison. Temporary drag pictures still need a repeat
draw before they can fill that cache.

### November 29 - Denoise in whole-photo SDR Match

Whole-photo Match fits a denoised HDR target against denoised SDR
candidates. Since December 5 both renditions share one Denoise, so Match no
longer copies Denoise settings. Its quality
readout describes a bounded analysis, not native delivery.
[SDR Match](../../technical/sdr-match.md#november-29-denoise-during-whole-photo-match)

### November 29 - Global HSL sampling

The Global HSL picker and Show selection use the selected rendition and
its Denoise settings on bounded CPU proxies. With Denoise bypassed
they use the original. The reduced source approximates native-zoom
Denoise, and Micro Grain uses the quick wavelet recipe instead of Bayer
development. There is no extra GPU readback while editing HSL.

### November 29 - Independent Local Adjustments bypass

The shared Local Adjustments eye is saved for both renditions. Turning
Denoise on or off no longer resets it, including when a Denoise save is
already in flight.

### November 29 - Micro Grain after crop Undo

Undoing a crop that sent Micro Grain to the CPU lets it use the GPU again
when the restored source and geometry are eligible.

### November 27 - Denoise in HDR/SDR comparisons

The inactive comparison pane now uses the backend's lane-specific denoised
preview whenever that rendition has Denoise enabled. Its former direct GPU
render could silently draw the original source because the renderer owns only
one lane/scale's Denoise selector; that original was then marked finished.
The active viewer and single-view lane switches retain their existing GPU
preparation path. Before / After intentionally keeps its original image.

Comparisons wait for the denoised backend image and decode it before display.
A photo, lane, layout, mode, geometry or preview-generation change discards an
obsolete result. Denoise-off comparisons explicitly select the original GPU
source. This avoids replacing the active lane's preparation, at the cost of
CPU preparation time for the inactive denoised rendition. Node regressions
cover both lanes, four compare layouts, all methods, deferred completion and
stale results; targeted Denoise document/adaptive/Grain Python checks pass (38 tests).
The full Node suite passed (1,534 passed, one skipped). After the shared GPU
lock cleared, a disposable Electron smoke passed all four layouts in both
active lanes with Standard Denoise on a generated noisy 640 x 480 source;
each comparison decoded and displayed its denoised backend cache image. This
checks presentation and routing, not perceptual pixel parity on the faulty PC GPU.

### November 26 - Reference corpus and calibration checks

Steve retired the lab's noise-free render reference and its render-only noise
case: a real render is not a noise-free reference. The lab keeps photographic
references with processed and RAW noise; it no longer stops for an absent EXR.
The calibration recomputation test allows 0.002% relative numerical rounding,
not a change to shipping constants or pixels. Explicit float32 scalar dots on
PC versus NumPy matmul move the seeded quantiles by up to 0.00114%; the Mac
reported about 6e-7 absolute. Browser/CPU constants remain pinned exactly.

### November 26 - Micro Grain response cleanup

Superseded, conflicting and failed Bayer responses cancel their unread bodies
before returning the existing error. This releases transport buffers and
connections without changing successful samples or the GPU pipeline.
Transport regression tests cover all three refusal paths, cancellation failure
and successful body reads.

# Module PRD: Denoise

**November 24, 2026 Clean Grain navigation and colour.** Intermediate zooms use native regions, and recent sharp regions stay available under the existing memory allowance. Separate per-rendition switches control colour splotches and edge fringes. Both default on. The splotch pass protects coherent colour boundaries. MacBook Neo real-app confirmation remains open.

The petal-edge comparison on `DSC09738.ARW` isolated the halo to the
splotch pass. Opposing samples could span the petal and background, and
the resulting correction changed the transition between them. The new
edge check reduces that correction. On Canon `IMG_0790.CR2`, the previous
and revised Small passes both cleared 11 of the 32 marked locations with
colour contrast above twice the surrounding grain. [PC timings](../../technical/performance-table.md#november-24-2026--clean-grain-zoom-and-fit-on-the-windows-pc)

The retired combined setting is ignored when a grade opens. The five
sidecars found with it were `_DSC7970.ARW.hdrf`, `DSC00786.ARW.hdrf`,
`DSC02059.ARW.hdrf`, `DSC09738.ARW.hdrf` and `Santorini2026_0068.CR3.hdrf`.
Only the saved HDR grade of `DSC09738.ARW` had the old switch off.

**November 21, 2026 working changes.** New lanes start with Clean Grain selected and Denoise off. Grade defaults to the GPU for the Grain methods. The experimental Bayer method uses signed Bayer samples. Its export and full-size Proof use the CPU source stage.

**November 23, 2026 export speed.** CPU AVIF Gain Map export with Clean Grain is faster and shows real progress; Clean Grain itself was under 10% of that wait, so GPU Grain delivery stays deferred. [Export and Proof](export-and-proof.md#november-23--faster-cpu-clean-grain-avif-export-real-progress-quiet-trims)

## December 11 — Deep Clean delivery (Steve's decision)

The Bayer-first method is named **Deep Clean · Experimental**. It still
saves as `high_iso`, with the same controls and no migration. Export and
Proof use native Bayer processing before the
creative grade, with the same four sliders and both saved recipe switches.
A smaller Proof resizes the delivered image after its native creative grade.
Ordinary even-cell Bayer RAW and Lensfun are supported. Crop and Perspective
work in Grade, Proof and Export. Retouch, Edge Colour and authored SDR
remain excluded.

Qualification targets set before measurement: finished SDR ΔE2000 and HDR
ΔICtCp (ΔE ITP) mean ≤0.5 and p99.9 ≤3. The mean is below the just-noticeable
level and the tail limits local differences. Compare CPU/GPU, Grade versus
delivery and Export/Proof. The exact finished HDR ceiling, 1% encoded
allowance and app memory budgets do not change. Delivery speed target is
about 10 seconds per action.

CPU delivery now searches each packed Bayer cell once, then lets the
unchanged native scene tiles read the overlapping borders from a temporary
file. ARM64 processes four cells at a time with the same search and ordered
accumulation. On the Lensfun path the slider fields are blended once per
source pixel and the native sampler keeps the same channel maps, green
extra-cleanup map and baseline-only ringing guard. The same RAM admission
limits still apply. This does not change Grade or share its private GPU
textures. Native ORF Export was 27–29% shorter on the Neo. It still misses
the 10-second target, and the Sony and 1200-pixel CPU times need a rerun.

For native, unframed, unsharpened GPU delivery, the encoder now receives only
the three original float32 channels, with no unused alpha or second renderer
copy. The server still checks every finished pixel and the exact HDR limit.
Sony finished-pixel handoff dropped from 18–20 to 12 s, and both GPU files
remain byte-identical to the old picture. No end-to-end GPU speedup was
established. The native scene rebuild and the wait to receive the finished
result are still open. Reduced and sharpened finishing are unchanged.
[Measurements](../../technical/performance-table.md#december-11-2026--deep-clean-delivery-speed-follow-up)

## 1. Purpose and goals

Remove sensor noise without harming structure or sharpness. Clean up brightness grain, colour specks and broad shadow blotches while keeping real texture, small lights, edges and highlight detail. The result must hold up in SDR and HDR, including lifted shadows. Steve judges the photos at normal viewing size and at 100%. [November 16 quality trial](../../technical/briefs/denoise-v1-quality-trial-2026-11-16.md#1-goal-steve-november-16-2026)

On November 20 Steve asked for every method to feel like Standard on the GPU: smooth, fast and responsive while dragging sliders. He finds other apps, including DxO, cleaner and faster. GPU processing is the likely route. The aligned Canon quality comparison confirms that DxO Standard leaves finer grain. A matched speed comparison is still open. [DxO comparison](../../technical/research/denoise-v1-2026-11-16/dxo-comparison.md) · [GPU design study](../../technical/briefs/denoise-grain-gpu-design-2026-11-20.md)

## 2. Current behaviour

Denoise works on developed camera RAWs, HDR files and renders. It measures noise from the open source and uses that measurement to treat flat areas more strongly than textured areas. In the rendering pipeline it runs before exposure, colour, Detail, Black & White, Film Look and local grades. Film Look Grain is added later. JPEG Ultra HDR can also clean up its generated gain map as part of encoding. [Denoise guide](../../user-guide/denoise.md) · [Processing order](../../technical/image-processing-pipeline.md)

### Methods and controls

**Deep Clean · Experimental (introduced as High ISO in Step 15b).** Grade prepares the Step 13 recipe on
the GPU for supported ordinary Bayer RAWs. Lensfun, Crop and
Perspective are supported. Edge Colour highlight reconstruction, retouch repairs and an
authored SDR base make the method unavailable. Deep Clean reuses Grade's exact
RAW noise fit and sparse pixel repairs when the sensor and settings match.
Sony row offsets are still measured before those repairs. Fit uses the whole
photo. Above Fit and below native zoom, Grade can reuse a prepared middle
level or reduce the visible tiles and their required margins on the full
photo's sampling grid. Pans keep the overlapping slider terms and prepare
the newly visible area. Exact visible reductions batch the same GPU passes
as Fit, including Lensfun. At native
zoom Grade prepares the visible native tiles. With current frame metadata,
it can draw straight from the High ISO tiles for views without local
adjustments, mask overlays or Show Noise. Grade retains the previous picture
until the exact result is ready. Zooming to native can keep a covering
display window mounted without first building a whole Fit picture. Fit can
retain the exact filtered Bayer for the selected photo. Native zoom, pan
and Lensfun reuse it rather than repeating the search, then run the same colour processing
and remap. When a Lensfun Fit picture is built, Grade keeps the native
tiles it will need soonest rather than developing some tiles twice.
The larger Fit search tiles do not change the native tile size
or the order in which the Fit picture is summed. Grade starts preparation
when an eligible saved High ISO grade opens and cancels it when the photo
changes. A matching disk-cached Fit picture can open without preparing the
sensor, with the same float32 slider planes and no approximation.

| Setting | Range | Default |
| --- | --- | --- |
| Luminance | 0–200% | 100% |
| Color | 0–200% | 100% |
| Grain | 0–50% | 15% |
| Shadow Color kept | 0–100% | 0% |

On the sensor grid, let `Y` be neutral luminance and `C = RGB − Y` the
colour difference. Let `r = smoothstep(0.25, 1, guide)` and `F` be the
fine luminance residual. For slider fractions `l, c, g, s`, the rendered
scene is
`B + (1−l)(Yoriginal−Yclean) + (1−c)(Coriginal−Cclean·r)
+ (g−0.15)F + c·s(Cclean−Cclean·r)`,
where `B` is the approved full-gate picture with 15% grain. At 30% Shadow
Color the filtered colour is kept by `0.30 + 0.70·r`. The original blend
reaches its full weight at 100%. From 100% to 200%, Luminance adds a small
edge-aware brightness smooth. Color adds a stronger wavelet correction and
a small guided colour smooth. The extra colour follows the full shadow gate.
Grade prepares the extra corrections with the standard cleanup, and the
sliders blend them live. Three native layers and the existing five reduced
layers hold all the corrections. Lensfun uses the usual Keys sampling with
its anti-ringing clamp on the baseline. The added corrections follow the
green-channel geometry to keep their brightness and colour effects separate.

**December 8, Step 28 edge colour.** Steve chose Neon's Fix 1 after seeing
the DSC05622 cheek crop. The wider colour cleanup removes the blue/yellow
optical fringe revealed by noise reduction. Astra's RAW-domain averaging
removed less of the fringe. High ISO applies a strength-2 Wiener correction
after guided colour using the photo's measured noise in half-resolution band
2 and quarter-resolution bands 3 and 4. Band 4 uses step 4. Clean Grain's
luminance-preserving guided lift carries the chroma correction back to native
pixels. The full-strength colour correction is part of the
100% result, and dropping Color to 0% restores the original colour. Existing
High ISO grades use the new colour cleanup when opened. The app rebuilds
their disposable Fit caches with the new recipe.

**December 8, Step 29 specks and edges.** Steve chose Neon's Fix A after
reviewing the DSC05622 eye at Luminance 100% and 200%. He rejected the early
Bayer blur because it softened lashes and deferred an Edge Smoothness
slider. The Bayer search now caps the centre weight at the strongest
neighbour match and uses the broader colour estimate's brightness where the
luminance search finds too few matches. High ISO smooths brightness along
coherent edges using the fringe repair's direction and leaves flat areas
outside this directional pass. Luminance above 100% blends in a stronger
edge smooth and a five-by-five brightness smooth whose centre weight is
limited by its strongest neighbour. The offline CPU reference uses the same
recipe. Grade rebuilds existing High ISO Fit disk entries and still blends
the prepared corrections when the controls move.

On the CPU eye replay, the default reduced strong specks from 119 to one
and rim roughness from 3.09 to 1.80, with lash contrast of 7.35 and flat
iris grain RMS of 2.01. Luminance at 200% left zero strong specks. Two
flat-texture patches beside the Blue S kept displayed grain RMS within
0.01 display levels in the app captures.
[MacBook Neo crops and timing](../../technical/performance-table.md#december-8-2026--high-iso-specks-and-edges-macbook-neo)

**December 8, Step 30 edge and colour repair.** Steve approved Neon's
Step 30 look on December 8. The small residual in the ear shadow on
`_DSC7970` is an accepted trade-off for cleaner flat shadows.

Rare Bayer structures keep their own signal. A gated neighbour check
removes isolated bright and dark specks without replacing connected ridges
with the broader colour fit. The edge-tangent repair now backs off on
strong edges. The existing coarse colour bands use chromaticity to stop
blue bleeding into adjacent neutral tones and cannot push a non-negative
channel below zero. Colour's 200% endpoint uses the same guided bands.
Grade and the CPU reference share the recipe and the Fit cache identity
changed. All four sliders still blend the prepared terms.

The production CPU replay retained 98.6% of pre-Step-28 Blue S edge
strength and 88.4% of the metal ridge strength. Blue minus red in the gap
was 2.55 display levels on average and 9 at p95. The eye kept four strong
specks, 1.69 tangent RMS and 7.36 lash RMS. The cheek dipole was 0.20.
The regenerated CPU and GPU references passed all 52 gate and strength
comparisons, with worst mean ΔE 2000 of 0.00515 and p99 zero.

**December 8, Step 30 Grade speed.** Above Fit, zooming out updates the
visible region without preparing a whole-photo reduction. An actual Fit
can reuse warm terms and defers any cold reduction until wheel motion
stops. Lensfun remaps share the existing native tile allowance and are
clipped to the working viewport. Drag frames reuse those terms and blend
in the Grade command batches. A view that does not fit takes the original
bounded route. Bypass keeps the compatible Bayer source for this photo.
[MacBook Neo replays](../../technical/performance-table.md#december-8-2026--high-iso-step-30-grade-speed-macbook-neo)

**December 8, Step 31 High ISO zoom coverage.** The viewer uses the current
denoised Fit picture while sharp detail catches up. After an edit at native
zoom, it can refresh that picture from resident High ISO terms. If there is
no matching Fit picture or resident terms, it keeps the last covered view
until the visible region at the requested zoom is ready. Wheel input above
Fit does not start a cold whole-photo reduction. An actual return to Fit
can build one after wheel motion settles.
[MacBook Neo coverage and timings](../../technical/performance-table.md#december-8-2026--high-iso-step-31-zoom-coverage-macbook-neo)

**December 8, Step 32 High ISO middle zoom.** Fit can prepare one middle
level from the same 448 px native development pass. It shares the Clean Grain
level table and optional cache admission, with packed slider terms at 40
bytes per pixel instead of 80. The viewer draws only the region it needs and
reblends the current controls. The level is discarded on incompatible
source, Lensfun or geometry changes. Near-native zoom, a cold zoom with no
usable level, and views that cannot afford the cache use the exact visible
reduction. Its edge tiles stop at the actual Grade input rectangle, with
neighbourhood effects retaining their required margins. Native and exact
Fit keep their existing precision. A disk-only Fit reopen does not run
native preparation just to fill an optional zoom level. Clean Grain keeps
its existing display lattice.
[Locked measurements and comparisons](../../technical/performance-table.md#december-8-2026--high-iso-step-32-middle-zoom-macbook-neo)

**December 23, V1-120.** Steve approved a test of omitting this level
on the Neo and wants to protect zoom speed. [First zoom to 50%](../../technical/performance-table.md#december-23-2026--deep-clean-first-intermediate-zoom-on-the-neo)
took 56 ms with the level and 3.99 s without it. The larger reduction
on demand also crossed the memory reserve. Keep optional preparation
and the existing path when memory cannot admit it.

**December 8, Step 33 Grade slider priority.** Grade stops pending scope
and peak measurements when an edit takes priority and resumes them when it
settles. The regular scopes can still update during a pause. High ISO's
offscreen peak patches yield at a GPU stage boundary, without replacing the
view's prepared native tiles. Exact Fit saving borrows the source queue for
one bounded GPU copy at a time. Census, readback mapping and file upload stay
outside that queue. A resident draw does not wait for a stale memory census
unless the last sample showed the app over its ceiling. Intermediate
slider blends do not replace reusable settled tiles or reusable Clean Grain
endpoints. Bounded peak estimation uploads the current patch and looks one
patch ahead instead of uploading every region together. Periodic GPU
activity reports cannot stack up ahead of a new Grade draw, and cancelled
measurements stop waiting for a shared GPU reservation. The visible draw
still checks and waits for the reservation if needed. The recipes,
precision, zoom levels and cache limits are unchanged.
[Step 33 verification](../../technical/performance-table.md#december-8-2026--grade-slider-priority-step-33-macbook-neo)

**December 8, Step 35b guarded High ISO fringe repair (Steve's decision).**
Grade and the CPU reference now use the full-strength ±7 px repair. It
reduces chroma only, backs off when both shoulders are more saturated or
miss a bright ridge, and cannot make a non-negative channel negative.
Steve chose it after reviewing the logo, Blue S and lighthouse. It cut
nearly pure-red logo pixels from 14,947 to 2,836. A faint purple rim can
remain where the old recipe removed it completely. The shorter, half
strength and guided-colour alternatives are not part of Grade.

High ISO and Clean Grain share the checked-by-default **Clean edge
fringes** checkbox. In High ISO, off skips only the fringe colour update,
not the edge-tangent brightness smoothing. Toggling it rebuilds the
correction planes without re-uploading Bayer. On and off use distinct Fit
entries, and caches from the old recipe are rebuilt. Clean Grain still
uses its 5×5 median by default. See the December 10 decision below for
its separate, saved stronger option.

The MacBook Neo Grade replay matched the approved logo, Blue S and
lighthouse at the default controls. All 52 regenerated CPU/GPU gate
and strength comparisons passed (worst mean ΔE 2000 of 0.00528 and
p99 zero). The GPU check also kept the edge-tangent brightness endpoints
byte-identical with the checkbox on and off.
[Approved Grade crops](../../../codebase/output/review/high-iso-denoise/step35/index.html)

**December 9, Step 36b High ISO light-halo cleanup (Steve's decision).**
Fix 1 is the default after Steve found Fix 2 better on some photos and
worse on others. Near bright lights a median-guided bilateral pilot keeps
the patch search from losing matches. Fix 1 uses σ = 3 for the pilot and
σ = 2 for variance. The High ISO-only **Stronger light-halo cleanup** option
is off by default. On uses Fix 2's shared σ = 2 guide and can soften fine
detail a little. The old unbounded guide is not selectable.

The checkbox is saved with the grade. Changing it keeps the last picture
visible while Grade rebuilds the requested view. It reuses the RAW upload,
not the previous Bayer filter or correction planes. Each option can save
and reopen its own exact Fit terms. Previously saved High ISO grades use
Fix 1 and rebuild old Fit terms. Export and Proof still refuse enabled
High ISO rather than delivering an undenoised image. The parity CPU code
is an offline reference, not a delivery implementation. Both modes
passed all 52 CPU/GPU comparisons. The locked Grade check also verified
the approved crops, uninterrupted picture coverage and independent Fit
cache reuse. [MacBook Neo verification and timings](../../technical/performance-table.md#december-9-2026--landed-high-iso-halo-cleanup-step-36b-macbook-neo)

**December 9, Step 36c High ISO recipe changes at zoom.** Changing
**Stronger light-halo cleanup** or **Clean edge fringes** first refreshes
the visible view. The last Fit picture of the same photo can cover zoom
motion in the meantime, but is not accepted as the new recipe. Grade
prepares that recipe's exact Fit and optional middle zoom at idle under the
existing memory limits. A matching cached Fit is usable without rebuilding
the picture from Bayer. The optional middle zoom is rebuilt separately if
it was not resident. [MacBook Neo zoom replay](../../technical/performance-table.md#december-9-2026--high-iso-checkbox-zoom-step-36c-macbook-neo)

**December 9, Step 36d High ISO picture coverage.** Switching photos in
Grade keeps the outgoing High ISO picture and its layout during the import
until the new photo has pixels. The outgoing picture is not a preview of
the new photo. On the same photo, only a complete mounted picture can cover
a wider zoom while Fit is cold. Returning from another Denoise method at
zoom, or losing a zoom level to an allocation, schedules Fit and middle
recovery at idle. No memory allowance or Denoise recipe changed.
The DSC05622 replay also exposed a separate refusal from its feathered
brush mask. That viewport now uses the exact mask strips without loading
an unused colour mip. The mask's pixels and the admission limits are
unchanged.
[Compositor replay on MacBook Neo](../../technical/performance-table.md#december-9-2026--high-iso-picture-coverage-step-36d-macbook-neo)

| Control | Default | What it does |
| --- | --- | --- |
| Denoise switch | Off in HDR and SDR | Off shows the original source through the current grade without rebuilding Denoise. On reuses compatible preparation. The previous picture stays visible until the selected result is ready. |
| Method | Clean Grain | Evens out brightness grain and reduces colour splotches. Deep Clean · Experimental is also available for supported Bayer RAWs. |
| Amount | 60% | Overall cleaning. At 50% it uses the measured amount. At 0% it leaves the input alone. |
| Detail Recovery | 50% | Returns fine detail that would otherwise be removed with noise. |
| Luminance | 50% | Brightness noise removal. Sits directly under Amount, which scales it and Color Noise by the same factor (Steve, November 25). |
| Color Noise | 75% | Colour noise removal at every size, before splotch cleanup. Shown in the main panel (not Advanced) since November 25, because it is the strongest control for colour blotches. |
| Finest · 1–2 px | 50% | Pixel speckle. |
| Fine · 2–4 px | 50% | Small grain. |
| Medium · ~8 px | 50% | Soft blotches. |
| Coarse · 16–32 px | 50% | Broad cloudy patches. Each size slider uses the measured amount at 50% and leaves that band alone at 0%. |
| Grain Evenness | 100% | Evens out retained brightness grain using the fitted 18-pixel setting. At 0% it does not even out the grain. |
| Clean edge fringes | On | Clean Grain and High ISO share the fringe colour switch. High ISO keeps its brightness smoothing when this is off. |
| Stronger fringe repair | Off | Clean Grain only, shown when Clean edge fringes is on. Changes colour without changing brightness. Grade, Export and Proof use the saved setting. |
| Stronger light-halo cleanup | Off | Deep Clean only. Cleans noise more strongly next to bright lights, with a possible loss of fine detail. |
| Protect color edges | Off (Steve, November 25) | Keeps splotch cleanup from blending the two colours of a sharp colour boundary that continues at least 15 pixels each way. Other hues on the edge and splotches in flat areas are still cleaned (November 25 retune; the first version protected splotch rims across flat backgrounds). Off restores the November 24 pre-tuning splotch cleanup. Unavailable while Color Splotches is 0%. Temporary tuning switch (November 25). |
| Color Splotches | 100% | Pulls outlying colour toward nearby colour while protecting coherent colour edges and preserving scene luminance. Blends live once prepared. At 0% splotch cleanup has no effect; this replaced the Clean color splotches checkbox on November 25. Older grades saved with that checkbox off show 0%, and raising the slider prepares the splotch pass again. |
| Stronger mottle removal | Hidden | Saved value retained. The approved hybrid includes the stronger cleanup in Color Splotches for every saved value. |
| Splotch Size | Small | Clean Grain. Small has a 12-pixel reach. Large adds a 28-pixel pass. Changing reach can require new preparation. |
| Advanced | Collapsed initially | Reveals the four noise sizes. |
| Show noise | Off | Displays what Denoise removed. Scopes keep the normal picture and update when the noise view closes. |
| Recalculate Denoise | On request | Refreshes the measurement and preparation. The last good picture stays visible while work runs. A failed attempt offers a retry. |
| Reset and Default preset | Clean Grain and the values above | Restore the starting settings. Saved grades and presets carry the method and controls. |

Clean Grain combines the adaptive wavelet filter with a brightness-grain fit, optional protection for colour boundaries and a separate bright-edge fringe pass. The status line shows Off, Preparing, Ready, Dirty, Recalculating or Error. A view change can mark the measurement Dirty while the last good result stays visible. The sliders and Splotch Size stay editable while Denoise prepares and after a failure. Rapid committed edits prepare the latest settings together. Leaving Grade or changing the source discards obsolete work and clears its busy status. [Denoise guide](../../user-guide/denoise.md) · [Technical contract](../../technical/denoising.md#november-19-2026-experimental-grain-methods) · [Grade controls](../../../codebase/frontend/denoise-ui.js)

### HDR, SDR and rendering routes

One Denoise applies to both renditions (Steve, December 5, 2026). HDR and generated SDR share preparation code. Grade and delivery share Grain preparation when the source pixels match, which is always the case for a generated SDR. Authored SDR uses its own source and preparation with the same settings, and cannot use Deep Clean. [Grade decisions](grade.md#3-decisions) · [November 20 Mac checks](../../technical/briefs/denoise-mac-open-items-2026-11-20.md#3-shared-hdr-and-sdr-denoise-methods--done)

| Where | Work done |
| --- | --- |
| Grade, shared wavelet filter | WebGPU measures bounded windows when available. Large frames use up to sixteen 256 × 256 windows, with a small fit on the host. CPU measurement is the fallback. The model is reused while sliders move. When Clean Grain's extra passes are off, Fit draws the reduced picture and native zoom filters the padded visible region. The whole-photo underlayer stays visible. |
| Grade, GPU Clean Grain | On by default when Clean Grain is selected and Denoise is active. Measures a whole-photo brightness fit in strips and applies Small or Large colour correction with the checkbox on. Fit downsamples the base picture and signed colour correction independently. The viewer blends the retained correction live as Color Splotches changes. At native zoom, Splotch Size computes the visible tiles with the selected reach and keeps the previous picture until they are ready. A horizontal pan can reuse overlapping source pixels. At Fit a quick view can appear while the exact native-strip result finishes. Denoise off, bypass and Show original skip GPU Grain. |
| Grade, CPU Grain | The CPU returns a preparation token after the fit and scratch reservation. The first sharp native draw fetches the visible cores in bounded pairs. Once the picture is sharp, pan requests use the usual padding. Overlapping requests share work already in flight, and other tiles fill at lower priority on the same CPU pool. Fit can show a quick wavelet preview while its exact read waits for and reduces native tiles. The cache reserves 16 bytes per pixel up front. The temporary file grows one contiguous tile at a time. A matching Fine-to-Clean switch reuses the fit and neighbouring RGB before adding colour correction. |
| Grade fallback | A permanent GPU failure gets one attempt, then a CPU denoised picture. A Full request that needs the bounded whole-preview fallback can be reduced to the existing 4096-pixel edge and is labelled reduced. Show noise uses the GPU. |
| Library | A saved developed grade can supply its Denoise settings and cached noise model. Quick GPU draws can read Grain corrections and hold them through presentation. Library reports that Deep Clean was not applied rather than substituting another recipe. Expiry on a current draw falls back to the CPU once. Cancelled draws stop. HDR draws use the saved highlight target. The small-picture colour mismatch is open. |
| Export and Proof | Both use the one saved Denoise for both renditions, including an authored SDR base. Native export and full-size Proof process the full delivery image. Clean Grain normally uses CPU delivery. Supported SDR JPEG jobs with Large colour cleaning can stream from the GPU, and opt-in trials cover other eligible jobs. GPU Proof and export share the reconstruction and avoid temporary CPU Grain preparation files. The GPU sends finished pixels in bands, but some finishing and encoder inputs still need full-size images. Eligible JPEG Ultra HDR CPU jobs render in strips with file-backed output. Reduced Proof has its own size and source identity. Full-size Proof follows the same delivery settings, including watermark, and is checked for byte identity with export on the same route. |

CPU filtering uses the app's worker pool and ordered float32 native filters with a NumPy fallback. The GPU queue serializes measurement per device. Downstream Grade edits can reuse prepared Denoise pixels. Keep the picture in place through zoom, pan and preparation changes. [Technical contract](../../technical/denoising.md) · [CPU worker policy](../../../codebase/backend/hdr_finisher/cpu_budget.py) · [Export and Proof](export-and-proof.md) · [November 20 audit](../../technical/briefs/denoise-mac-open-items-2026-11-20.md#5-overnight-bug-fix-report--november-20-2026)

### November 21: Grade Grain fallback and retry

Grade records the Grain GPU decision, refusal, retry and final route with
the same action ID as any CPU Grain preparation it starts. Temporary GPU
memory, transport and device failures can get one retry after recovery.
Temporary source keys expire after 30 seconds. Size, shader validation and
unsupported inputs stay recorded for that source key. The existing CPU
correction and GPU draw paths still render the same pixels.
[Diagnostic log and reason codes](../../technical/logging.md)

An unclassified Grain GPU failure can retry once after the renderer acquires
a replacement GPU device. The failure stays recorded on the original device.

Normal GPU Grain work adds no route message. The Denoise status line explains
CPU preparation, reduced preview size or an unavailable method when those
conditions apply. It reports CPU preparation even when the GPU draws the
picture. It shows progress when CPU work takes more than two seconds.
**Retry on GPU** uses the one-retry policy for eligible temporary failures.

### November 21: CPU Micro Grain reuse in Grade (retired December 11)

Grade reuses the same reduced Micro Grain pixels across Exposure and other
downstream edits and views that use the same preview size. A replacement
request can join work already running for that photo, Micro controls, lens
state and preview size. Changing the controls or size computes a new result
using the prepared Bayer sensor and noise model. Both are evictable under
the existing Grade cache allowance and are released on source change or
Grade close. The reduced CPU preview is labelled with its processing size
in the status bar.

### November 24: Grade Histogram on the CPU Micro Grain route

After the current picture arrives, the Histogram reuses a cached whole-picture
Micro Grain preview with matching source, lens settings and Denoise controls.
It applies the current grade for the visible rendition. If the matching source
is missing, the Histogram clears, shows Unavailable and suggests Fit view.
It does not measure just the visible patch, use undenoised pixels or start its
own Micro Grain rebuild. [Sony timings](../../technical/performance-table.md#november-24-2026--grade-micro-grain-histogram-at-zoom)

### November 21: CPU Micro Grain tile workers

The first CPU Grade picture, export and full-size Proof use the same
native tiles and filtering. Independent tiles and noise-measurement windows
use the shared CPU pool. At most three full tile workspaces fit in the
existing 600 MB allowance. OpenCV runs one thread inside each worker. The
prepared model remains in the Micro source for this round. Full-frame CPU
lens correction produces coordinates in strips using Lensfun's original
whole-frame row positions. Mac and Windows tests matched the original
corrected and finished bytes. The Windows development app and packaged
backend both used the native Lensfun library.
[Windows Lensfun confirmation](../../technical/performance-table.md#november-22-2026--windows-pc-native-lensfun)
· [Windows PC measurements](../../technical/performance-table.md#november-21--cpu-micro-grain-tile-workers)
· [Mac lens measurements](../../technical/performance-table.md#november-21--byte-exact-lensfun-strips-on-macbook-neo)

### November 21: CPU Micro Grain visible area first

At 100% or above, Grade can prepare just the native Bayer tiles needed for
a visible CPU Micro Grain picture. Crop, quarter turns and flips map directly
to indexed pixels. Lens correction checks all remap samples and channels on
the viewport, including the edges, with eight output pixels of scroll padding
and a two-pixel margin beyond the bilinear input footprint. Native tile
dimensions and filter halos are the same as for the full photo.

The viewer keeps a reduced original behind the native detail while panning
and when returning to Fit. A lower-priority worker develops one offscreen tile at a
time when app memory pressure allows it. Settled Fit consumes the retained
tiles as it builds the whole frame and prepares any missing ones on demand.
Grade operations that need full-frame statistics or spatial reconstruction,
resampled geometry and extreme or non-finite lens maps fall back to the
whole-photo route. HDR displays use the same AVIF preview encoder as the
whole-photo CPU route. [Windows PC measurements](../../technical/performance-table.md#november-21--windows-pc-cpu-micro-grain-visible-area)

### November 21: Faster CPU Grain backup

CPU previews reuse a compact noise model across Exposure and other finishing edits. The model depends on the source pixels, rendition, geometry, processing size and measurement version. Concurrent previews share a measurement. The CPU Grain scratch reservation and the existing tile dimensions still apply. [Windows PC measurements](../../technical/performance-table.md#november-21--windows-pc-cpu-grain-sprint)

Native CPU Grain limits simultaneous wavelet and colour workspaces across Grade and Library. Visible tiles still enter the pool before queued background tiles. On the Windows PC, five workspaces brought peak app memory down from 2.74 GB to 2.33 GB, below the 2.39 GB baseline. The Sony reached its first sharp picture at 110% in 4.25 s against the 5.49 s target. The 30% whole-photo speed target remains open. [Windows PC measurements](../../technical/performance-table.md#november-21--windows-pc-cpu-grain-sprint)

Clean Grain now runs the colour arithmetic in native C and keeps the
OpenCV neighbourhood filters and magnitude operations. Backend noise model
storage and in-flight measurements live in one module, with each route's
source identity preserved. The CPU uses the same fixed white-noise
calibration values as the browser. The Windows tile comparison matched
prepared bytes for both splotch sizes on Canon and Sony. The Mac build and
checks are pending. [Windows PC CG-2 measurement](../../technical/performance-table.md#november-21--windows-pc-native-clean-grain-colour)

### November 21 — Grade Grain on large photos

Fine and Clean Grain calibrate at native resolution in rectangles with the
existing overlaps. The GPU sums only the non-overlapping core pixels, keeping
the same block and tile order as the whole-width calibration. Grade's exact
Fit picture reconstructs bounded native rectangles and resizes with the
original full-frame sampling grid. Micro Grain retains its Bayer region
requirements and uses smaller Fit bands when two cores cannot share a Bayer
request. At 110%, Grade draws the native viewport and its reconstruction halos.

Windows PC with a 2 GiB graphics setting, the 50 MP Sony and a synthetic
61 MP linear TIFF each presented Fine and Clean Grain Small on the GPU at
Fit and 110%. The merged Clean Small route passed again on the Sony and
logged correlated reservations. Bayer Micro Grain also stayed on the GPU on
that Sony at 110%.

The integration check found a wrong tile in generated SDR at 110% while
Grain was prepared on the CPU. Background peak measurements could overwrite
the drawing settings for a visible tile. Peak measurements now keep their own
GPU settings. Both the 50 MP and 42 MP Sony photos passed finished HDR and SDR
agreement at Fit and 110% for Fine and Clean Grain Small. Micro Grain drew on
the GPU at Fit on the 50 MP photo.
The 61 MP TIFF still needs finished parity and the minimum Mac needs
validation. [Large-photo measurements](../../technical/performance-table.md#november-21--large-photo-grain-in-grade)

### November 21 — GPU Grain Fit scheduling

Grade can start preparing the next native Fit rectangle while the previous
one reduces on the GPU. It queues at most two reduction rectangles and
waits for them before releasing their shared textures. Micro Grain batches
the cores from a single developed Bayer band. The GPU still uses the same
tile boundaries, source halos and resize arithmetic. The minimum Mac still
needs timing and whole-app memory checks. [Windows PC timings and parity trial](../../technical/performance-table.md#november-21--windows-pc-gpu-grain-fit-scheduling-trial)

### RAW Pixel cleanup

Pixel cleanup belongs to the RAW source recipe and runs before Bayer demosaicing and highlight reconstruction. Both **Remove hot pixels** and **Even out harsh specks** start on for new photos. Hot-pixel removal targets isolated bright sensor readings and has no strength control. **Speck threshold** runs from ×2 to ×4 and starts at **×2.5**. Lower values generally act more strongly. Select **Re-develop source** to apply cleanup and any pending Lens correction changes together for Library, Grade, export and Proof. Both cleanup options require eligible Bayer data. X-Trans, linear DNG and non-RAW inputs are ineligible.

With both enabled, hot-pixel removal runs first, followed by the signed clamp for unusually bright or dark readings. The hot-only GPU RAW route remains available. Deep Clean reuses the same weighted Bayer noise estimate. The fit keeps deep-shadow blocks with measurable variation, and below-black averages contribute to the read-noise estimate at zero shot signal. Missing sensor noise estimates leave the source untouched. The November 19 protection keeps small lights where red, green and blue agree, including the atrium railing light. Fine stars and thin lettering can still soften. The user's guide recommends trying ×2.5 before Denoise on noisy RAWs. Clean Grain receives the developed pixels; Deep Clean starts from the cleaned sensor. [Import and RAW](import-and-raw.md) · [Denoise guide](../../user-guide/denoise.md#choose-a-method)

## 3. Steve's decisions

| Date | Decision | Source |
| --- | --- | --- |
| 2026-11-16 | Try a better Denoise for v1. Choose by visible noise removal, sharpness and structure. Steve approves any shipping replacement after seeing it. | [Quality trial](../../technical/briefs/denoise-v1-quality-trial-2026-11-16.md#1-goal-steve-november-16-2026) |
| 2026-11-17 | D1. Start at Amount and Color Noise 75%, Detail Recovery, Luminance and every size 50%. Leave Denoise off by default. Saved grades keep their set values. | [Grade D1](grade.md#november-17-2026-denoise-shipping-defaults-steves-decision-d1) · [076b1501](https://github.com/LucienMidnight/hdr-finisher/commit/076b1501) |
| 2026-11-17 | Replace D2 after the blind review. Keep retuned Standard and try a separate classical method for leftover specks and blotches. Any standalone RawNIND Bayer option must be chosen by the user in Denoise and work with highlight reconstruction. Defer it beyond v1 if required. | [Quality-trial decisions](../../technical/briefs/denoise-v1-quality-trial-2026-11-16.md#7-open-questions-for-steve-collected-asked-together) · [AI design revisions](../../technical/research/denoise-v1-2026-11-16/ai-experimental-design.md#0-steves-revisions-november-17-2026-override-the-sections-below) |
| 2026-11-17 | Exclude featureless clipped brightness bins and quiet blocks together when measuring noise. Fall back to the previous estimator if too little evidence remains. | [Grade measurement decision](grade.md#november-17-2026-informative-denoise-measurement-steves-decision) · [e3e72205](https://github.com/LucienMidnight/hdr-finisher/commit/e3e72205) |
| 2026-11-17 | Preserve below-black Bayer readings through development and editing so the user decides where to crush shadows. Add Remove hot pixels and optional Even out harsh specks. Both start off. | [Import and RAW](import-and-raw.md) · [Hot-pixel decision](https://github.com/LucienMidnight/hdr-finisher/commit/a3adf819) · [Harsh-speck build](https://github.com/LucienMidnight/hdr-finisher/commit/bb8c9b1e) |
| 2026-11-19 | Add Fine Grain and Clean Grain as experimental choices beside Standard. Allow whole-photo setup with visible status. After the app trial, default to Small, protect bright edges and remove Dark Specks after its detail and spot checks fell short. AI waits for v2. | [Experimental modes brief](../../technical/archive/briefs/denoise-experimental-grain-modes-2026-11-19.md) · [Clean Grain follow-up](../../technical/briefs/denoise-clean-grain-fixes-2026-11-19.md) · [Grade follow-up](grade.md#november-19-2026-clean-grain-app-test-follow-up) |
| 2026-11-19 | Fix the railing-light colour shift first, retain the two-similar-neighbours rule, then capture the reference. Approve bounded zoom/delivery, Fine-to-Clean reuse and a GPU preparation estimate before a port. | [Railing-light brief](../../technical/archive/briefs/denoise-harsh-specks-baseline-speed-2026-11-19.md) · [Speed brief](../../technical/briefs/denoise-speed-memory-gpu-prep-2026-11-19.md) |
| 2026-11-20 | Share methods and preparation between HDR and SDR for now. Reuse identical prepared pixels but keep the saved settings per rendition (settings per rendition replaced on December 5). | [Grade decisions](grade.md#3-decisions) · [User guide](../../user-guide/denoise.md#hdr-and-sdr) · [Mac report, commit `50945dfa`](../../technical/briefs/denoise-mac-open-items-2026-11-20.md#commits-and-checks) |
| 2026-11-20 | Move the current Grain methods to the graphics card. Enable Fine Grain in Grade. Enable Clean Grain there only after its colour, HDR ceiling, memory, speed and fallback checks pass. Export and Proof follow in the next phase. | Steve’s November 20 decision · [GPU study](../../technical/briefs/denoise-grain-gpu-design-2026-11-20.md) |
| 2026-11-20 | Targets for pre-demosaic Denoise research, after comparing DxO PhotoLab on the Canon fire-dancer. **Grain size:** aim for DxO Standard's fine grain (about 3 px). **Colour rendition:** keep ours. Clean Grain's skin tones are the best by far; DxO pushed skin towards an unnatural red, and Denoise must not shift hue or saturation. **Colour smoothing:** at least as smooth as Clean Grain. **Detail:** keep more than DxO Standard's default, which gives up too much; do not use DxO's detail retention as the target. **Tone:** no automatic shadow darkening or strong default curve. DxO darkened the shadows a lot even with corrections off; in HDR Finisher, users set tone themselves, so Denoise must keep shadow brightness. | Steve, November 20 · [DxO comparison](../../technical/research/denoise-v1-2026-11-16/dxo-comparison.md) |
| 2026-11-20 | Put round 3 pre-demosaic Denoise (`balance-0.7-L0.2-C0.7`) into the app as a fourth experimental method beside Standard, Fine Grain and Clean Grain, with **Luminance, Color and Detail** sliders. Keep Fine Grain for now so all four can be compared in the app; keep Clean Grain as an option because its larger, softer grain can suit some photos. **Reject round 4's approach:** cleaning flat areas much harder than edges left the edges noisy and mottled, and the very clean flat areas made them stand out more. Don't separate flat and edge strength strongly. After this method is in the app, pause pre-demosaic research. | Steve, November 20 · [Round 3](../../technical/research/denoise-v1-2026-11-16/predemosaic-round3.md) · [Round 4](../../technical/research/denoise-v1-2026-11-16/predemosaic-round4.md) |
| 2026-11-20 | Build Micro Grain on the graphics card in Grade now, even though each slider update takes about 0.25–0.3 s at native zoom, about twice Clean Grain's wait. Keep the previous picture visible while updates arrive. At Fit, show a quick approximate picture first, then the exact one. Speed up the later passes afterwards. Sliders that only apply on release are not wanted. | Steve, November 20 · [Feasibility](../../technical/briefs/denoise-micro-grain-app-2026-11-20.md) |
| 2026-11-22 | Adopt the weighted Bayer noise fit for RAW Pixel cleanup and Micro Grain after reviewing the QUAL-1 crops. | Steve, November 22 · [R2-4](../../technical/briefs/sprint-denoise-gpu-logging-2026-11-21.md#round-2-decisions-for-steve) |
| 2026-12-01 | New and reset Clean Grain settings start at Amount 60%. Color Noise stays at 75%. Saved grades and presets keep their stored Amount. | Steve, December 1 |
| 2026-12-05 | Move Denoise into the global (shared) adjustments so it is locked between HDR and SDR. One saved Denoise applies to both renditions in Grade, Proof and export. Replaces the November 20 "settings per rendition" decision. No conversion of older grades before 1.0. | Steve, December 5 · [Section above](#december-5---one-denoise-for-hdr-and-sdr-steves-decision) |
| 2026-12-07 | High-ISO denoise direction: fix the noise floor first (colour splotches, black/white clumps), then edges, then speed. Keep real texture as fine, near-neutral clean grain rather than smoothing it away. Judge at 100% by eye against DxO XD3; detail scores that count noise as detail are secondary. Carry `grain-best`, `grain-mix-fine-15+colour-guided-high+search-30` and `…+match-low` into Step 11 with Neon's gated pilot. Nothing ships until Steve approves crops. | Steve, December 7 |
| 2026-12-07 | New high-ISO prototype base: `grain-mix-fine-15+colour-guided-high+search-30+pilot` (Step 11). Next: edge colour fringes and colour specks (Step 12), Canon shadow cast and Sony row/column banding (Astra). | Steve, December 7 |
| 2026-12-07 | Carry both Step 13 shadow colour gates forward: the full gate (`edge-best+shadow-gate`, strongest shadow cleanup) and the gentle gate (`edge-best+shadow-gate-gentle`, 30% colour floor, keeps more real dim colour evenly). The full gate may remove too much real colour (dim red ring). `all-best`'s patchy colour protection is not carried. Final choice after in-app tests on more photos. | Steve, December 7 |
| 2026-12-07 | Fine Grain with lens correction and the Step 13 recipe run on the GPU first; tune them there, then speed up the CPU backup later. Use the CPU for a step only where it is faster. | Steve, December 7 |
| 2026-12-07 | Speed target for Step 13: like Clean Grain, a few seconds of loading per photo, then real-time sliders. Accepted a 14–17 s load for the first in-app build while tuning continues. | Steve, December 7 |
| 2026-12-07 | Step 15a GPU baseline approved after the 100% side-by-side review. Step 13 gets four live sliders (defaults reproduce the approved recipe): Luminance 0–100% (100%), Color 0–100% (100%), Grain 0–50% (15%), Shadow Color 0–100% kept (0% = full gate; 30% = gentle gate), replacing the two-way gate switch. | Steve, December 7 |
| 2026-12-08 | **Open — Steve to test.** The High ISO row correction is currently Sony-only: the code checks the camera maker. It measures a small brightness offset per sensor row and Bayer phase in flat areas, and applies it only as far as two interleaved column sets agree, so photos without banding should be left nearly unchanged. Steve will try it on other sensor types (Canon, Nikon, others) and decide whether it should be on by default for every camera. Also make it faster (2.6–3.4 s on the CPU before any GPU work; Step 25 is trying threads and overlap). | Steve, December 8 |

## 4. Quality and performance requirements

- **Finished images.** Compare HDR with ΔE ITP and SDR with ΔE 2000. Denoise parity requires mean <1 and p99 <3. Delivery also requires p99.9 ≤3 where the delivery driver applies that gate. The same perceptual limits apply when comparing different CPU/GPU routes. Scene comparisons for the experimental methods use absolute tolerance 0.000002 and relative tolerance 0.00001. [Denoising contract](../../technical/denoising.md) · [Delivery requirements](export-and-proof.md) · [Mac qualification](../../technical/briefs/denoise-mac-open-items-2026-11-20.md)
- **HDR range.** Keep signed finite scene values and values above reference white through Denoise. The finished HDR image must stay at or below its saved highlight target before encoding, with zero allowance. Encoded rounding allows up to 1% over the target. For a 1000-nit target, these are 1000 and 1010 nits. The November 20 all-codec check measured a decoded high of 1009.61 nits. [Highlight compression](../../technical/highlight-compression.md) · [Mac qualification](../../technical/briefs/denoise-mac-open-items-2026-11-20.md)
- **Candidate quality.** The trial proposes at least 90% of clean-edge sharpness, 85–115% of clean texture energy per band, and flat-patch brightness and colour noise at or below 50% and 30% of the noisy input. Check seams, halos, colour bleed, invented detail and exposure consistency from −6 to +6 EV. These are research targets. The proposed sharpness exception at ISO 25600 is unconfirmed. [Quality-trial contract](../../technical/briefs/denoise-v1-quality-trial-2026-11-16.md#3-quality-contract-proposed-tolerances-phase-1)
- **Clean Grain detail trial.** Compare the 3–20 px rings around 20 bright lights per photo, and the marked detail areas, against Fine Grain. The trial uses SDR ΔE 2000 mean <1 and p95 <3. At default Small, aim for 20/28 Canon and 22/24 Sony colour marks at grain level. [Clean Grain follow-up brief](../../technical/briefs/denoise-clean-grain-fixes-2026-11-19.md)
- **Memory.** Use the 8 GB MacBook Neo as the minimum. The Mac acceptance ceiling for these runs is **4 GB whole-app** (4,000,000,000 bytes), including Electron, GPU-process host memory, Python and helpers. The separate system headroom check also applies. The app-wide memory policy permits a brief elastic peak up to 4.4 GB and calls for settling below 3.4 GB at the default. The November 19–20 Denoise checks use the stricter 4 GB gate. On Windows the app uses a 6 GB private-commit limit on the 16 GB minimum specification. Grain scratch shares the existing 10 GB full-size disk allowance. The 42 MP Sony uses about 678 MB on disk per native preparation. [Windows memory policy](memory-and-caches.md#november-22-windows-private-commit-and-6-gb-default) · [Older quality trial](../../technical/briefs/denoise-v1-quality-trial-2026-11-16.md) · [November 20 Mac checks](../../technical/briefs/denoise-mac-open-items-2026-11-20.md)
- **Speed.** Measure from the action to the settled picture. Record first enable, warm zoom and pan, slider response and release, Recalculate, export and Proof separately. Compare before and after on the same machine within the existing 5% timing band for the Grain measurements. A new GPU route should roughly halve the wait it targets. Existing GPU paths keep a CPU fallback. [Repository rules](../../../AGENTS.md) · [GPU study](../../technical/briefs/denoise-grain-gpu-design-2026-11-20.md)

### Measured waits

All rows are from the 8 GB MacBook Neo. The November 20 app figures are individual observations on already developed photos. The performance table owns the full history and run conditions.

| Date and action | Canon IMG_0790.CR2 | Sony _DSC7970.ARW |
| --- | ---: | ---: |
| Nov 20 · Micro Grain slider at 110% / quick Fit / exact Fit | 1.26 / 0.08 / 6.07 s | 1.24 / 0.10 / 16.00 s |
| Nov 20 · 110% to exact picture, Standard / Fine / switch Fine to Clean | 0.61 / 4.42 / 3.92 s | 0.68 / 9.65 / 7.12 s |
| Nov 20 · Fine Grain CPU fit, prep and disk writes, paired medians before → after | 5.53 → 2.33 s | 15.24 → 5.42 s |
| Nov 20 · SDR Fit, Off / Standard / Fine / switch Fine to Clean | 0.06 / 0.25 / 13.04 / 5.22 s | Unconfirmed |
| Nov 20 · Switch to generated SDR after HDR Recalculate, with matching Fine Grain | 13.34 → 0.33 s | Unconfirmed |
| Nov 19 · Warm Fit → 100%, Standard / Fine / Clean | 0.40 / 0.68 / 0.60 s | 0.42 / 0.63 / 0.56 s |
| Nov 19 · Native JPEG Ultra HDR export at quality 90, Standard / Fine / Clean | 12.57 / 27.76 / 34.10 s | 38.67 / 45.56 / 52.84 s |
| Nov 19 · Reduced Proof at 1200 px, Standard / Fine / Clean | 2.72 / 3.10 / 2.89 s | 2.60 / 4.67 / 3.48 s |
| Nov 19 · Standard full-size Proof | Unconfirmed | 119.12 s at 13.50 GB |

The November 20 A/B preparation savings imply a whole-wait estimate of **8.32 s Canon / 15.87 s Sony** at 110% when subtracted from the November 19 app baseline. The separate 4.42 / 9.65 s observations have no paired app baseline. Some earlier Sony delivery peaks followed the full-size Proof spike. The matched fresh-profile CPU Proofs now peak at 2.11–3.53 GB. [Performance table](../../technical/performance-table.md) · [GPU study baselines](../../technical/briefs/denoise-grain-gpu-design-2026-11-20.md#recommendation-for-steve)

### Test coverage

Use the locked [release driver inventory](../../../codebase/tests/release/drivers.json) and the [repository test rules](../../../AGENTS.md#how-much-to-test). Key checks cover model measurement and reconstruction, real Grade drags and viewport coverage, Library reuse, RAW cleanup, CPU/GPU delivery, Proof identity and the HDR ceiling. The November 20 report records which ran, including 36 synthetic measurement comparisons and real Denoise delivery with authored SDR. The blocked corpus and protected-project checks are below. The [document map](#8-document-map) links the drivers by task. [November 20 tests and limits](../../technical/briefs/denoise-mac-open-items-2026-11-20.md#tests-and-limits)

## 5. Methods tried

**December 9 — Clean Grain offline edge and colour screen.** The focused
Phase 1 candidate is half-grid colour edge keep plus 1.6× coarse colour
Wiener. It narrowed the blue S and reduced the adjacent broad camera-body
mottle while retaining fine brightness grain. Coarse chromaticity guidance
narrowed the edge further in the stack but gave back almost all the mottle
gain. The quarter-grid variance guide increased red-logo spill and was
dropped. The low-saturation boost taper helped preserve vivid colour but
also shut off needed cleanup in the warm wood. The full native matrix was
stopped at its time guard. This is an offline recommendation for a
switchable Grade trial, not a recipe or default change.
[Clean Grain sprint](../../technical/briefs/clean-grain-upgrade-sprint-2026-12-09.md#7-log)

**December 9 — Clean Grain Grade trial (experiment branch only).** A keeps
colour at edges in L2, B increases L2–L4 colour strength by 1.6×, and F
relaxes peak suppression in the Splotches endpoint from 97% to 50%. These
changes run in existing WebGPU preparation passes. No controls, defaults,
grade fields or delivery recipes change. The renderer-only mask requires
`HDR_FINISHER_CLEAN_GRAIN_UPGRADE=1` in desktop test mode. The separate
guarded fringe switch stays opt-in. [Trial protocol and control sketch](../../technical/briefs/clean-grain-upgrade-sprint-2026-12-09.md#phase-2-grade-trial-behind-a-dev-switch)

The Phase 2 review has 190 real Grade captures on 12 RAWs. On 23 native
crop samples, stock is byte-exact against the pre-trial shader, and the
worst CPU prototype/GPU ΔE2000 mean/p99 is 0.0224/0.1069
(limits <1/<3). A+B+F stays close to stock on the ISO 100 control
(0.046/0.191 display mean/p99). Review guarded fringes separately, especially
the visibly changed X-Trans window moulding. No recipe adopted.
[Grade review](../../../codebase/output/review/clean-grain-upgrade/phase2/index.html)
· [Paired Neo timings](../../technical/performance-table.md#december-9-2026--clean-grain-abf-grade-trial-macbook-neo)

**December 10 — Clean Grain edges only (experiment branch only).** Steve
rejected A+B+F. B alone reproduced the stronger red spill outside the ROG
logo because its stronger coarse colour shrinkage smooths across that
boundary. A alone stayed at stock there. Stock widens the blue S edge from
5.89 px Off to 8.07 px. A brings it to 6.78 px, with a small local visual
gain and no convincing general improvement. G visibly removes the lower
purple fringe on the ISO 640 lighthouse and trims the straw's green fringe,
but also whitens some yellow-green neon detail at ISO 800. Keep G separate
and opt-in for review. Offline coarse chromaticity guidance (D) narrows the
blue edge less than A and the Phase 1 screen found 23% more broad colour
mottle on the camera body. The offline edge-tangent pass had no convincing
gain. Neither advanced to Grade. Nothing was adopted.
[Full-pixel Grade review](../../../codebase/output/review/clean-grain-upgrade/edges/index.html)
· [Paired Neo timings](../../technical/performance-table.md#december-10-2026--clean-grain-edges-only-macbook-neo)

**December 10 — Stronger fringe repair (Steve's decision, built on the
experiment branch).** The optional Clean Grain checkbox is directly below
**Clean edge fringes** and appears only while that parent is checked. The
default still uses the stock median and does not change the picture. The
stronger recipe uses the guarded ±7 px shoulders from the High ISO trial
on Clean Grain's colour, before Grain Evenness, without tangent brightness
smoothing. HDR and SDR share the saved setting. It follows project and
Library grades, Denoise presets and Library paste. Both CPU and GPU
implement the same repair, including the Export and Proof paths. Turning
off the parent bypasses both recipes but remembers the stronger preference.
It can mute intentional bright colour, such as neon. On the MacBook Neo,
the switch-on native crop comparisons against the CPU were at most
0.0133 mean and 0.0499 p99 ΔE2000 across the lighthouse and X-Trans window.
Stock crop samples matched the old recipe byte for byte on both routes.
For both RAWs, CPU JPEG Ultra HDR Export and full-size Proof produced
identical files. No encoder input exceeded 1000 nits, and the accepted
decodes peaked at 966.13 and 999.94 nits respectively.

The follow-up fixes make Grade, GPU delivery and Photo Library use the
same guarded shader. A switch in either direction invalidates mismatched
Fit frames and prevents reuse of CPU tiles from the other recipe. The
stock median remains unchanged. The Grade check now observes the displayed
Fit crop across off, on and off again, separately from renderer parity.

Steve dropped A, D and edge-tangent smoothing. A's Grade shader branch
is removed, and D and tangent remain offline research. B and F remain
test-only for the separate colour-mottle round. The former fringe test flags
are removed. Earlier timing for G is in the [paired Neo timings](../../technical/performance-table.md#december-10-2026--clean-grain-edges-only-macbook-neo).

**December 10 — Broad Mottle (test mode, experiment branch only).**
A 17-cell quarter-size colour average cleans more of the chair, booth seat,
camera body and T* surround than the guided multiscale replacement. The
guided replacement wins on the table's broad variation, but it weakens
the red T* and changes the cheek and ISO 100 control more. It did not
advance. Broad Mottle preserves the tested ISO 100 and X-Trans
samples. It does not add red at the ROG logo's fixed outer shoulder.

Broad Mottle works on the existing full-strength Color Splotches picture,
at constant luminance. A local hue check protects dim lettering and the
correction tapers near bright detail. The zero-strength picture is untouched.
The same two prepared endpoints support live blending. On the Neo the
first 100% picture took 127 ms longer, while the Splotches slider still
drew about 30 fps. The paired cold Fit and Amount release medians stayed
within the timing-noise screen. This is a review candidate, not a new
default or a change to Export or Proof. [Grade review](../../../codebase/output/review/clean-grain-upgrade/mottle/index.html)
· [Paired Neo timings](../../technical/performance-table.md#december-10-2026--clean-grain-broad-mottle-macbook-neo)

**December 10 — Stronger colour mottle (test mode, experiment branch only).**
Steve found Broad Mottle too weak at 200%. AW now tests a protected wide
average with an eighth-size colour guide and fixed-luminance correction.
CN tests quarter- and eighth-size patch matching. Its dim-colour guard
was protecting isolated blue/cyan noise, so CN now checks those islands
against the wider tint in very dark areas. Real dim blue in an otherwise
neutral shadow is the case to watch. Each candidate closes at least 80%
of the broad and fine colour gap to High ISO on the five fixed CPU crops.
AW/CN retain 99.3%/98.9% of red T* and 88.9%/89.0% of the dim red ring.
Blue S width and ROG halo stay inside their exact limits. ISO 100 and
X-Trans controls stay exact on the CPU screen.

Both recipes change only the prepared full-strength Splotches endpoint.
Grade can still blend it live with the original zero point. Neither
shipping Grade nor Photo Library, Proof or Export changes. Both
candidates are ready for Steve's review. No new default is proposed.
[Grade review](../../../codebase/output/review/clean-grain-upgrade/mottle2/index.html)

**December 10 — CN earbud edge guard (test mode only).** Steve preferred CN
on most crops, but found scattered red speckles inside the dark ROG earbud
rim. CN's blue-island override was treating the shadow as blue relative to
the wide average, then borrowing red from the lit lettering. It now accepts
the wider tint only where the edge-aware local match agrees. The signed
shadow blend stays in place to avoid reopening the isolated blue/cyan marks.
Dark dots were already present in Current and AW. This change preserves the
mottle, red T*, dim ring and halo checks without changing the default.

**December 10 — CN lettering surround (test mode only).** Steve found a
wide red cloud around the T* and colour speckles on the grey plate next
to the blue S. The T* still contaminated CN's wide tint even with the
earbud guard. The blue S mostly inherited Current's speckle because the
edge envelope switched ordinary CN off there. CN now uses a separate
estimate of nearby low-chroma colour around coherent saturated marks.
The ink locates the correction but does not contribute to that estimate.
Resolved colour protects the stroke, without reserving the entire edge
neighbourhood. The blue S transition narrows from 7.58 to 7.10 px.
The ISO 100 and X-Trans Grade samples stay exact. Beyond that Grade
sample, the larger offline X-Trans crop has a small CN-only difference
(ΔE2000 mean 0.0033, p99 0.0973). Current Clean Grain and the delivery
paths are unchanged.

**December 10 — CN lettering box seam (test mode only).** The square
surround kernel and fast confidence ramp made a visible rectangle around
the T*. The new surround uses a Gaussian with tapered outer taps inside
the same tile halo. Outside the old zone, ordinary CN was already active
but matched other patches with the same magenta bias. CN now reduces that
bias only at the read-noise floor and only when the wide colour estimate
supports it. Blanket low-light neutralisation was rejected because it
weakened the dim red ring and missed the seat's broad cleanup target.
The Grade seam fell from 3.25 to 0.66 codes horizontally and from 1.14 to
0.93 vertically. Continuous and tiled native outputs matched on both
routes. The stroke keeps 96.2% of its displayed red, and the dim ring
keeps 89.0% of its colour. Current, AW and delivery are unchanged.
[Grade review](../../../codebase/output/review/clean-grain-upgrade/mottle2/index.html)

**December 10 — CN chair shadow colour (test mode only).** The lettering
surround introduced in `73d28644` mistook clusters on brown upholstery for
ink and replaced real diffuse colour with an estimate biased toward neutral.
CN now retains the ordinary patch match where the existing wide guide
supports yellow-brown material above the shadow noise floor. The change
adds no passes or texture storage and does not affect stock Clean Grain, AW
or delivery. At 200%,
chair red-over-blue warmth rose from 13.39 to 19.21 codes (Current 18.88),
patch spread fell from 7.60 to 3.83 (AW 3.91, High ISO 2.75), and the
least warm patch rose from 0.01 to 9.57. Matched native CPU and GPU tests
check hue and large patches on the chair, seat and camera body.
[Grade review](../../../codebase/output/review/clean-grain-upgrade/mottle2/index.html)

**December 10 — CN subtractive-only cleanup (experiment, not adopted).**
Both patch grids could agree on red bias at the read-noise floor outside
the T* lettering mask, while the earlier wide cast test usually left it
alone. CN now attenuates the positive red component at that floor. Near the
earbud's lit logo, the lettering surround also removed real warmth from
the upper rim. A local warm-rim guard keeps that resolved colour. Steve
requires CN not to add chroma at any pixel. The prepared CPU and WebGPU
corrections cap its magnitude against stock Clean Grain, including during
the existing live blend. No new pass or texture, and no default or delivery
change. At 100% the T* background red tail fell from 7.75 to 3.44
codes (AW 5.07, High ISO 2.19). The marked earbud rim matches stock and the
dim ring keeps 89.1% of its colour. The T* stroke and seam checks pass.

At the end of cg-12 the old chair gate still blocked adoption. On the same
stock input, fixed luminance and the new chroma cap imply an upper bound
of 1.590 codes for the weakest native warmth patch, below the old 1.622
minimum. Changing hue cannot bridge that gap. The Grade chair is also
cooler than the prior additive CN trial.

**December 10 — Steve approved the subtractive CN look at `92538414`.**
The CPU, GPU and Grade chair now compare to stock Clean Grain. Mean warmth
must stay within 1.5 codes or be warmer, patch spread must not grow and the
coldest patch must not cool. The older additive version met a generic 80%
broad/fine cleanup-gap target on chair, table and seat, while the approved
subtractive version does not. Those CN-only checks now pin the approved
results to within the next lower percentage point (74/56%, 67/49%, 76/51%).
The chair/seat/body hue and patch variation tests, the other CN targets, the
AW targets and the hard subtractive rule are unchanged. [Grade review](../../../codebase/output/review/clean-grain-upgrade/mottle2/index.html)

**December 10 — Test-only CN Grade speed pass.** The per-tile native halo
is 80 px instead of 120 px. The farthest coarse taps can reflect sooner
near a tile join. The two chroma match grids also share their reflected
guide reads within each compute group, with the same patch weights and
accumulation. There is no persistent guide atlas, new per-drag work, default
or delivery change. The same-Neo median paired CN overhead dropped
2,244→1,330 ms for cold Fit and 372→268 ms for 100%. The unchanged stock
control was slower in the second session, so the absolute cold-Fit
median did not improve. The approved colour comparison passed every
registered view, and CPU/GPU parity, exact switch-off and the
subtractive-only checks passed.
[Timings](../../technical/performance-table.md#cn-grade-speed-recheck)

Round 3 shipped as **Fine Grain · Experimental** and was retired December 11. The round 4 flat-area-only treatment is not included. [App design and evidence](../../technical/briefs/denoise-micro-grain-app-2026-11-20.md)

| Date | What was tried | Result and disposition |
| --- | --- | --- |
| 2026-08-25 | First interactive prototype, then an isolated Haar wavelet cache | The first integration caused lag even at 1K and unstable zoom and was rolled back. The next build separated preparation from slider changes. It gained aligned tiles in September and was removed from the app on October 6 after adaptive Denoise took over. [Technical history](../../technical/denoising.md) · [September tile evidence](../../technical/archive/phase-6-tiled-denoise-evidence-2026-09-20.md) · [4fb9fbd3](https://github.com/LucienMidnight/hdr-finisher/commit/4fb9fbd3) |
| 2026-09-26 to 10-26 | Adaptive wavelets, viewport work and GPU noise measurement | Kept the measured noise model and live size controls. The October review found native outliers and intermediate-zoom problems. Forcing native at every zoom was slower and left outliers. Kept stepped source sizes and bounded native work. GPU measurement later replaced the large CPU step on the common path. [Adaptive build](https://github.com/LucienMidnight/hdr-finisher/commit/0dff45b1) · [Review](../../technical/denoise-accuracy-review-plan-2026-10-04.md) · [Follow-ups](../../technical/denoise-followups-2026-10-04.md) · [GPU measurement](../../technical/denoising.md#october-26-2026-gpu-noise-measurement) |
| 2026-11-16 | Candidate survey, fixed harness and public noisy/clean pairs | Shortlisted RawNIND linear/Bayer, darktable wavelets and GALOSH. Public evidence covered 52 crops from 11 scenes, with four held-out scenes after screening. Kept the harness and pairs for comparisons. Camera fits from single noisy frames are provisional. [Survey](../../technical/research/denoise-v1-2026-11-16/candidates.md) · [Harness](../../technical/research/denoise-v1-2026-11-16/harness-baseline.md) · [Public pairs](../../technical/research/denoise-v1-2026-11-16/public-pairs.md) |
| 2026-11-16 | Standalone RawNIND linear RGB and Bayer AI | Stronger high-ISO cleanup. Linear RGB failed low-ISO fidelity, edges and HDR/exposure screens. Bayer with upstream-style clipping and an AHD gain reference improved high ISO but still altered clean fabric/text, colour and fine structure. Kept Bayer as a research reference. [RawNIND prototypes](../../technical/research/denoise-v1-2026-11-16/rawnind-prototype.md) |
| 2026-11-16 | Tuned Standard, darktable profiled wavelets, GALOSH RAW, and self/neural-pilot Wiener | Darktable softened detail. GALOSH left structured shadow artefacts. Self-pilot Wiener barely improved on tuned Standard. Bayer-guided Wiener led held-out pairs, but no hybrid passed the full contract and Steve preferred tuned Standard or standalone AI in the blind review. Kept tuned defaults as D1. [Classical trials](../../technical/research/denoise-v1-2026-11-16/classical-prototypes.md) · [Wiener trial](../../technical/research/denoise-v1-2026-11-16/pilot-wiener.md) · [D1/D2](../../technical/briefs/denoise-v1-quality-trial-2026-11-16.md#7-open-questions-for-steve-collected-asked-together) |
| 2026-11-17 | RawNIND Bayer with Opposed/Edge highlights | Blending protected reconstructed highlights left visible grain changes at joins. Other routes changed the flame or lost necessary highlight repair. Standalone AI remains deferred to v2. [AI design](../../technical/research/denoise-v1-2026-11-16/ai-experimental-design.md) · [Highlight trials](../../technical/research/denoise-v1-2026-11-16/ai-highlights.md) |
| 2026-11-17 | Residual speck filters, robust fit and informative blocks | Median and guided colour filters gave modest improvements and lost fine text. A solver change alone left ringed specks. The informative block and brightness-bin repair restored useful calibration next to clipped lights and was kept. The Canon pits remain. [Residual cleanup](../../technical/research/denoise-v1-2026-11-16/speck-cleanup.md) · [Noise-model diagnosis](../../technical/research/denoise-v1-2026-11-16/noise-model-and-raw-specks.md) · [Dark-noise trial](../../technical/research/denoise-v1-2026-11-16/dark-noise-strength.md) |
| 2026-11-17 | Signed AHD, directional demosaic, Bayer-plane smoothing and faithful RawTherapee LMMSE | Signed AHD reduced artificial shadow bias and was kept. Alternative demosaics and smoothing failed to remove the Canon pits reliably. Faithful LMMSE also took about twice as long as signed AHD plus Denoise on the Neo. [Signed shadows](../../technical/research/denoise-v1-2026-11-16/signed-shadows.md) · [Demosaic trials](../../technical/research/denoise-v1-2026-11-16/demosaic-noise.md) · [LMMSE](../../technical/research/denoise-v1-2026-11-16/lmmse-demosaic.md) |
| 2026-11-17 | Hot-pixel filter, early soft outlier clamp and green–magenta cleanup | Kept single-photo hot-pixel removal and harsh-speck clamping as optional RAW controls. The early ×2.5 clamp reduced conspicuous islands from 547 to 141 across 11 flat review areas, with risks to stars and lettering. Strong colour-only cleanup damaged fine coloured detail and stayed in research. [Hot pixels](../../technical/research/denoise-v1-2026-11-16/raw-pixel-cleanup.md) · [Early taming](../../technical/research/denoise-v1-2026-11-16/early-outlier-taming.md) · [Chroma trials](../../technical/research/denoise-v1-2026-11-16/chroma-cleanup.md) |
| 2026-11-18 | Fixed speck areas, marked colour trials and Canon strength ladders | Steve marked 238 spots. The trial checked all 54 review areas. Brightness-guided colour cleanup faded many but bled across real detail. Fine/Medium-only cleanup and stronger local noise left pits. Whole-image smoothing cleared obvious specks at the cost of hair, faces and flame edges. Kept the marks and crop ladders as evidence. [Trial plan](../../technical/research/denoise-v1-2026-11-16/speck-rnd-proposal.md) · [Colour marks](../../technical/research/denoise-v1-2026-11-16/colour-speck-trials.md) · [Canon ladder](../../technical/research/denoise-v1-2026-11-16/canon-speck-ladder.md) |
| 2026-11-18 | Even keep, local hue limits and dark clump breakup | Kept the 18 px brightness-grain match as the Fine Grain basis. Two faster local averages changed the texture. Adding strong colour balance and dark breakup helped selected marks but changed stars, lettering and fabric. [Round 4](../../technical/research/denoise-v1-2026-11-16/even-keep-round4.md) |
| 2026-11-18 | Relative colour, nearby patch healing and whole-area patch averaging | The combined pass cleared 22/28 colour marks and 12/12 pits on Canon, and 24/24 colour marks and 5/5 pits on Sony. Relative colour informed Clean Grain. Nearby healing softened lashes and hair and changed the flame edge. Whole-area averaging left many pits. [Round 5](../../technical/research/denoise-v1-2026-11-16/round5-relative-colour-and-patch.md) |
| 2026-11-19 | Fine Grain and Clean Grain in the app, followed by native setup and light protection | Kept the experimental choices. Switched from preview-sized Grain preparation to native preparation to keep the look stable through zoom. Changed Clean Grain to Small by default and removed Dark Specks after the isolation trial reached 7/12 Canon pits against a target of 10, and 4/5 Sony pits. Fixed the RAW railing-light shift and recorded crops and waits. [Experimental build](../../technical/archive/briefs/denoise-experimental-grain-modes-2026-11-19.md) · [Clean follow-up](../../technical/briefs/denoise-clean-grain-fixes-2026-11-19.md) · [Railing baseline](../../technical/archive/briefs/denoise-harsh-specks-baseline-speed-2026-11-19.md) |
| 2026-11-19 | Bounded zoom and JPEG delivery, Fine-to-Clean reuse, GPU preparation estimate | Kept viewport-sized draw surfaces, bounded eligible JPEG CPU delivery and Fine-to-Clean RGB reuse. The full-photo GPU plan still had to read back and write the file. At 7.5–9 s Canon / 22–26 s Sony it missed the speed gate and stopped at the estimate. [Speed round 1](../../technical/briefs/denoise-speed-memory-gpu-prep-2026-11-19.md) |
| 2026-11-20 | Shared HDR/SDR refresh; faster CPU filters, brightness-only grain fit and smaller Fine Grain tile margins | Kept all three speed changes. CPU filter and preparation outputs were byte-identical on both reference RAWs. A one-channel shortcut changed the Sony fit and was dropped. Commits `50945dfa`, `a9ce4b18` and `764af1c0`. [Measurements](../../technical/performance-table.md) |
| 2026-11-20 | Bounded Fine Grain WebGPU prototype with the CPU fit supplied | Warm visible-region compute was 134 ms Canon / 123 ms Sony at 110%. Six finished-pixel comparisons passed. A smaller Fit image and fixed grids for the grain fit missed the visual tolerance. Kept the prototype as the basis for the next design. [GPU study, commit `61bc91f6`](../../technical/briefs/denoise-grain-gpu-design-2026-11-20.md) |
| 2026-11-20 | Phase 1 Fine Grain GPU trial in Grade | Whole-photo strip measurement, visible tiles, live Evenness and native-strip Fit reduction ran in the app. All eight finished-pixel comparisons passed; the HDR pan overlap was identical on both photos. One injected failure used one CPU preparation and produced the CPU Fine Grain picture. Not enabled by default: Canon HDR Fit improved by only 32%, pans took longer, and Sony reached 4.74 GB. [Phase 1 measurements](../../technical/performance-table.md#november-20--phase-1-fine-grain-on-the-gpu-in-grade) |
| 2026-11-20 | Fine Grain GPU reuse and memory follow-up in Grade | Reused whole-photo measurements, reduced Fit results and filtered tiles. Kept the whole-photo picture in place on pans and bounded strip uploads and measurement scratch. Matching SDR Fit reused the HDR result; both photos stayed under 4 GB. Finished colour and both pan overlaps passed. A rounding guard for this trial fixed the initial one-step overshoot: no finished HDR pixels exceeded 600 nits in the recheck. [Follow-up measurements](../../technical/performance-table.md#november-20--fine-grain-gpu-reuse-in-grade) |
| 2026-11-20 | Native JPEG Proof reconstruction and HDR ceiling correction in bands | Kept the scoped change. Both photos and all three Denoise methods passed the 4 GB check with identical export and Proof files in fresh CPU delivery profiles. [Measurements](../../technical/performance-table.md#november-20--native-jpeg-ultra-hdr-proof-on-the-8-gb-macbook-neo) |
| 2026-11-20 | Linear Bayer Denoise before demosaic; no grain add-back | Tried packed wavelets, guided filtering and guided filtering with separate brightness and colour strength after harsh-speck cleanup. The last was best: at matched brightness noise, Canon shadow grain fell from 8.0 to 4.4 px and Sony from 14.8 to 3.1 px, but colour mottling and detail failed. Three atrium light cores survived exactly. Standalone MacBook Neo GPU work took 7.5 ms warm at 110%; not an app wait. Research only. [Pre-demosaic study](../../technical/research/denoise-v1-2026-11-16/predemosaic-denoise.md) |
| 2026-11-20 | Pre-demosaic round two: independent brightness and colour wavelets | Tried per-phase, simple opponent and noise-whitened splits with five wavelet scales; compared three shrink rules, colour edge guidance, detail protection, green-direction gating and a lighter later Standard pass. Simple opponent plus local BayesShrink led the matched Canon and Sony comparison: grain fell from 8.0 to 4.0 px and 14.8 to 3.9 px, but 21/63 marks worsened and neither photo matched Clean Grain's shadow colour. No passing point at 0–150% Color; no new GPU timing or app changes. [Round two, scores and crops](../../technical/research/denoise-v1-2026-11-16/predemosaic-round2-wavelet-colour.md) |
| 2026-11-20 | DxO PhotoLab reference on the Canon fire-dancer | DxO Standard left 2.9–3.0 px brightness grain versus 7.9–8.4 px in Clean Grain. Both Off developments started at 3.5–4.7 px. On the floor DxO Standard kept 48% of its Off brightness noise and 15% of the 8–32 px colour noise. It darkened the deepest patches substantially while keeping strong flame colour boundaries. It failed the existing zero-worse marks and .90 texture screens, yet fewer of Steve's marks stood out from their own surrounding grain. The report proposes Canon research targets for grain size, colour, verified structure, marks and lights. [Measurements and 1:1 crops](../../technical/research/denoise-v1-2026-11-16/dxo-comparison.md) |
| 2026-11-20 | Pre-demosaic round three: two-stage colour and brightness cleanup | The best split brought Canon shadow and floor grain to 3.30/3.39 px, reduced broad colour blotches to 28%/27% of Clean Grain, and kept smoothed face, skin, skirt and flame colours within 0.26 ΔE of Denoise Off. But fine brightness grain stayed too visible in Sony hair, and the ISO 10000 crop did not show convincing individual strands. Kept Clean Grain. No app change or GPU timing. [Round three, measurements and 1:1 crops](../../technical/research/denoise-v1-2026-11-16/predemosaic-round3.md) |
| 2026-11-20 | Structure protection and brightness tail trimming in pre-demosaic round four | The two-band brightness pass after round three's Bayer and colour stages left Canon dark and floor noise at 28% and 40% of Off with 3 px grain. Skin colour held and Sony portrait hair read more clearly. The ISO 10000 strands still did not read, and a few Canon marks stood out more as surrounding grain fell. Keep Clean Grain. Favour stronger mid-band cleanup in confirmed flats and assess mark contrast separately. [Round four, strength sweep and 1:1 crops](../../technical/research/denoise-v1-2026-11-16/predemosaic-round4.md) |
| 2026-11-20 | Micro Grain, round 3 | GPU Grade, CPU delivery. The three live controls take the place of the common sliders. Fit uses a reduced scene-wavelet preview then exact native strips. Slider-sample interpolation missed colour limits and was not used. [Design and measurements](../../technical/briefs/denoise-micro-grain-app-2026-11-20.md) |
| 2026-12-03 | Residual color specks, broad color mottling, and independent light and dark specks after split-resolution Clean Grain | On the Sony gray backdrop, fine color excursions fell 25% and broad color variation fell 56%. Mono cleanup was weaker and cannot always distinguish an unresolved star from a hot pixel. Review the two color controls first. No shipping controls or defaults changed. [Research and offline review](../../technical/research/clean-grain-specks-mottle-2026-12-03.md) |
| 2026-12-07 | Overnight high-ISO prototypes (offline CPU, crop sheets; Astra and Gemini 4 Neon reviews) | **Kept for Steve's review:** variance-guide fix (the Clean Grain threshold followed local brightness, so dark noise dips survived more than bright ones: dark/bright skew 1.31 → 1.03, shadow darkening −2.9% → +0.2%, no measurable cost); Colour Cleanup Level 1 dark-shadow gate fix (lifted Sony body fine/broad colour −57%/−39% vs −16%/−6% for approved Level 1; DSC05622 cheek unchanged); half-grid L2 luminance gain adjustment; optional 3 px neutral grain; L2 chroma edge keep (blue S edge 6.75 → 6.20 px, halo −17%). Combined `best-grain`: broad shadow colour −35% Sony / −19% Canon, texture 10.7/8.0 → 5.8/4.5 px (DxO XD3 ~2.9), detail ≥ 0.96. **Rejected:** luminance-exact basis (dimmed lights), measured coarse decay and wide luma windows (softened lettering/railing), dark-pit damper (small gain, +6–9 s), confidence-weighted AHD vote (−44% streaks before denoise, gone after the noise refit), strong coarse chroma, weighted AHD R/B clamp (little finished gain, doubles demosaic time). Black dashes and the gap to XD3 remain. Not built. [Prototypes](../../../prototypes/high-iso-denoise/) |
| 2026-12-07 | Step 8 joint float Bayer patches, wide colour and 3 px grain (offline CPU) | NLM with reconciled green phases and confidence AHD beat the two-pass NL-Bayes trial on the shadow floor. Wide colour removes the visible clouds and the NLM finalist has zero linear clump area on all three XD3-defined shadow masks. Canon's 40–160 px colour remains 1.52× XD3 and its mean orange cast is separate from mottling. Added grain matches fine scene-Y RMS but produces more display clipping on Sony body/booth. Wide colour softens the blue lettering and flattens some local cheek colour. Research only, no app changes. [Step 8 results](../../../prototypes/high-iso-denoise/step8-bayer-patch/NOTES.md) |
| 2026-12-07 | Step 9 Bayer NLM control sweep (offline CPU) | A 30-packed-pixel search reduced the strongest visible shadow mottling, with a small detail trade-off and the Canon cast still present. Fine brightness-only blend-back at 15% made the smooth output look more natural and kept zero measured clumps on the two shadow crops. Full-band 15% brought colour speckles and Canon clumps back. Strongly reduced brightness smoothing brought coloured edge flecks. Low gradient protection added little by eye. The balanced combination gives restrained texture recovery for Steve's review. [Step 9 results](../../../prototypes/high-iso-denoise/step9-nlm-sweep/NOTES.md) |
| 2026-12-07 | Step 10 Clean Grain on Steve's Step 9 pick (offline CPU) | The base was Steve's pick: strength 75%, brightness 50%, colour 100%, 6 px patch. Fine neutral blend-back at 15% kept the texture; full-band brightness blend-back at 15–40% brought shadow clumps back (Canon CDF 5–21%). A colour-only joint bilateral cleanup after demosaic, guided by Y, cut fine chroma from 15/27% to about 1/2% of median Y with brightness untouched; it rounds the blue S rim by about 1.6 px. A match-count protection had little effect. The existing guarded speck cleanup missed the Canon magenta speck; the colour cleanup muted it. Neon's diagnosis: the Bayer NLM itself fills thin dark gaps (railing posts 24 → 33 px) and bleeds near-isoluminant colour (eyelid into eye). This is because ~1σ features vanish under the patch cost's noise floor. A gated coarse-pilot distance restored the gap width in Neon's test and is under test in Step 11. [Step 10 results](../../../codebase/output/review/high-iso-denoise/step10-clean-grain/NOTES.md) (Neon's write-up is in the local handoff folder `ai-handoff-2026-12-06-denoise/neon-railing-advice.md`, outside Git) |
| 2026-12-07 | Step 11 gated coarse pilot in the Bayer NLM match cost (offline CPU) | Neon's remedy adds a dead-zone gated distance between lightly blurred copies (σ 3 packed) so ~1σ broad features stop being averaged across. On Steve's three Step 10 picks it restored the railing gaps (search-30 pick: gap 28 → 71 px, posts 62 → 23 px), separated the red T from its background (right stem 8.3 px off-reference → 15.9 px matched to DxO) and halved the warm eyelid bleed (R−B −1 → −12), with Canon shadow clumps and broad colour unchanged within 5%. Stronger gating and a colour-only gate added little. Not a speck remover: the Canon magenta mark remains. Top pick: `grain-mix-fine-15+colour-guided-high+search-30+pilot`. [Step 11 results](../../../codebase/output/review/high-iso-denoise/step11-gated-pilot/NOTES.md) |
| 2026-12-07 | Step 12 edge colour fringes and colour specks (offline CPU); Astra on the Canon cast and Sony banding | The blue S cyan rim is already in the denoised Bayer colour samples; confidence AHD strengthens it. A cross-edge "shoulder" chroma repair cut the rim's green excursion from 4.8/1.7 to 0.2/0.9 (DxO 0) with outline widths unchanged. A chroma impulse repair, run before the guided colour step, removed the Canon magenta speck's colour (50 → 0) and left a small brightness point. The Canon shadow orange cast comes from flash white balance with no flash, which amplifies a near-empty blue channel; black levels are correct. A shadow colour gate fading chroma below ~1σ read noise brought the shadow from 37.9 to 4.5 Lab units from DxO with the face unchanged; it may grey real dim colour. Sony row banding is per-frame, not fixed; per-phase row offsets before NLM cut it 11–14%, subtle at 100%. Column banding is not supported by evidence. Step 13 combines these. [Step 12 results](../../../codebase/output/review/high-iso-denoise/step12-edge-colour/NOTES.md) |
| 2026-12-07 | Step 13 combined: Step 12 edge repairs + Sony row correction + shadow colour gate (offline CPU) | The shadow colour gate (chroma fades to grey at constant luminance below ~1σ read noise, measured on 3 px blurred denoised luminance) removed the remaining broad colour clouds. Broad chroma vs DxO went from 2.07/1.83× to 0.39/0.34× on Sony and from 4.10/4.02× to 0.64/0.75× on Canon, with clumps and Step 12 outlines unchanged. The Sony body sits at ~0.37σ, inside the gate. Astra's full gate erased real dim colour (1% of a dim red ring kept). A 30% floor kept 31%. `all-best` uses a 13% floor plus coherent-colour protection and keeps 66% of the ring and 91% of a dim shirt, but the ring's colour returns as uneven red patches. Row correction is subtle at 100%. [Step 13 results](../../../codebase/output/review/high-iso-denoise/step13-combined/NOTES.md) |
| 2026-12-07 | Steps 14–15a: staged WebGPU NLM and the complete high-ISO baseline | Step 14 staged NLM took 12.8 s for 42 MP, 15.5 s for 50 MP and 0.27–0.31 s for the 100% test window. Its DN limit missed because of float rounding. The bounded Step 15a tile now runs through the shadow gate without a CPU fallback. All nine published crops and all four additional Sony row-corrected crops passed both gates (26 comparisons, worst ΔE 2000 mean 0.000024, p99 zero). The published full and gentle columns did not use row correction, so the Sony row-on comparison has its own matching CPU reference. Neither comparison carries the `all-best` colour protection. The full and gentle gates reuse one pre-gate picture and guide. Not connected to Grade, delivery or Library. [Step 14 study](../../../prototypes/high-iso-denoise/step14-gpu-nlm/NOTES.md) · [Step 15 review](../../../codebase/output/review/high-iso-denoise/step15-app-baseline/index.html) · [MacBook Neo timings](../../technical/performance-table.md#december-7-2026--high-iso-step-15a-webgpu-baseline-macbook-neo) |
| 2026-12-08 | Step 15b: High ISO in Grade | One streamed Bayer source and optional Sony row table feed the GPU tile pipeline. The four sliders blend five cached correction planes. The locked Sony blue-S replay matched the prior full gate exactly in native float RGB, with and without row correction. The CPU comparison passed both gates with worst mean ΔE 2000 of 0.000017 and p99 of zero. |
| 2026-12-08 | Step 16 exact high-ISO GPU speck repair | The speck pass finds only the two middle ranks of the 28-pixel annulus, preserving the two medians and the finished picture. All 26 Step 15a crop/gate comparisons pass with unchanged per-stage and scene-linear error measurements. On the Neo the 42 MP speck pass took 4.36 → 0.97 s in paired runs, with upload and GPU work falling from 35.67 to 32.16 s. Bayer NLM and the 448 px shared lattice stay unchanged. The faster pruned NLM trial is diagnostic only and exceeded the quality limits on five of 18 crop/gate pairs. [Paired timings](../../technical/performance-table.md#december-8-2026--high-iso-step-16-exact-speck-repair-macbook-neo) · [Pruned crop sheet](../../../codebase/output/review/high-iso-denoise/step16-pruned/index.html) |
| 2026-12-08 | Step 17 exact High ISO reuse across Grade views | Kept: Grade reuses the exact native Bayer result across Fit, zoom and pan, and a reopened grade uses its saved exact Fit planes. MacBook Neo, 42 MP / 50 MP Sony: cold Fit 27.8 / 32.4 s, Fit→100% 2.0 / 2.1 s, pan 1.5 s, first Lensfun 22.3 / 21.1 s, reopen with saved planes 4.7 / 6.1 s; sliders ≤84 ms; peak 3.27 GB. Step 15a comparisons unchanged. |
| 2026-12-08 | Step 18 near and far (multiresolution) Bayer NLM, offline CPU | **Not adopted; exact Step 13 search kept.** Four variants (fine radius 10 or 12, with quarter-resolution far offsets, at 18–22% of the exact offset work, est. 2.3–3.6 s NLM for 42 MP) each passed only 4 of 18 crop/gate pairs (face and cheek). Worst p99 ΔE 18–20 on the gentle-gate Sony dim ring; B variants closed railing gaps by 4–10 px. [Notes](../../../prototypes/high-iso-denoise/step18-multires/NOTES.md) |
| 2026-12-08 | Step 20 exact High ISO cold Fit and first Lensfun | Kept reuse of the ordinary Grade RAW cleanup and nearest-use tile retention for Lensfun Fit. The 42 MP first Auto action fell from 22.42 to 19.06 s. The 50 MP first Auto stays about 21 s. Full Fit terms and all four slider mixes matched before and after, with Auto and Off. Bounded Sony row strips and paired remap output regions were exact but did not earn a speed change. [Paired timings](../../technical/performance-table.md#december-8-2026--high-iso-step-20-cold-fit-macbook-neo) |
| 2026-12-08 | Step 25 exact High ISO source preparation | Sony row fitting keeps the full double-precision blurs and the original vote and sums. It fits two Bayer phases at a time using small bands of scratch while cleaned Bayer uploads. The unfiltered scene noise fit runs unchanged alongside the GPU search. The picture still requires the exact fit before grain and guides, so there is no draft. [Timings and exactness](../../technical/performance-table.md#december-8-2026--high-iso-step-25-source-preparation-macbook-neo) |
| 2026-12-08 | Step 26 scaled half-precision Bayer NLM | **Not adopted.** All 26 exact-GPU crop comparisons passed. Worst ΔE 2000 mean 0.011411 and p99 0.582005, both on the row-corrected Sony dim ring. Bayer search improved 9–11% on the Neo, short of the 15% minimum. Production remains float32. [Paired timings and crops](../../technical/performance-table.md#december-8-2026--high-iso-step-26-precision-and-fit-overhead-macbook-neo) |
| 2026-12-08 | Step 26 exact High ISO Fit overhead | **Kept 448 px development.** Each Fit tile groups the late GPU passes, reuses its Bayer rectangle on a cache hit and borrows scratch from the same Fit job. The Bayer search overlaps Step 25's scene noise fit. The late batch starts once the validated model is ready. The wider 896 px trial changed persisted terms and three slider mix hashes, so it was dropped. Both Sony photos kept identical 448 px Fit terms and all four slider mixes with Lensfun Off and Auto. [Original trial](../../technical/performance-table.md#december-8-2026--high-iso-step-26-precision-and-fit-overhead-macbook-neo) · [Combined run with Step 25](../../technical/performance-table.md#december-8-2026--high-iso-step-26b-fit-batching-with-step-25-macbook-neo) |
| 2026-12-08 | Step 27 High ISO from binned Bayer at Fit (offline CPU) | **Not adopted.** Against exact Lens Off Fit planes for 42/50 MP Sony, the +2 EV default falls outside the SDR gate and HDR fails at default without the lift. Worst whole-frame HDR p99.9 190.37/34.44 vs limit 3. Keep exact native Step 13. No app changes. [Fit PNGs and results](../../../prototypes/high-iso-denoise/step27-fit-binned/NOTES.md) |
| 2026-12-08 | Step 24 exact High ISO visible tiles above Fit | Both Sony RAWs now show High ISO at 74% within the existing memory ceiling. The first picture took 9.24 / 11.92 s on the Neo and Fit → 74% took 1.60 / 2.33 s. A cold 74% view can pan, update sliders or move to native without preparing Fit. The held Luminance step was 48–68 ms. Visible terms and five slider mixes were byte-identical to the full-width reference, with Lensfun Off and Auto. [Replays](../../technical/performance-table.md#december-8-2026--high-iso-step-24-visible-74-macbook-neo) |
| 2026-12-08 | Step 28 High ISO native pan and cold 74% | Native Grade uses the Bayer reconstruction directly when existing frame metadata identifies the source and the view requires no original RGB. Two workers fit the scene-noise windows in their original reduction order, and unrotated Lensfun Off display tiles use Fit's GPU batching. On the MacBook Neo the 50 MP pan settled in 1.20 s and the two cold 74% pictures took 7.18 / 9.99 s, with a peak of 3.48 GB. [Timings and checks](../../technical/performance-table.md#december-8-2026--high-iso-step-28-native-pan-and-cold-74-macbook-neo) |

## 6. Problems encountered and known limitations

- Deep Clean is experimental. Grade still requires the GPU. Export and Proof
  use the same native shader recipe with a CPU fallback. Library pictures
  can still show the grade without Deep Clean.
- Local and whole-grade SDR Match and CPU Global HSL sampling use the ordinary source when Deep Clean is active.
- Deep Clean refuses new Bayer preparation if the RAW differs from the file Grade opened. Lensfun and the RAW cleanup recipe key the appropriate Fit caches. The file check uses device, inode, size and modified time, not ctime: macOS changes ctime when a dropped Desktop photo gets an access record (December 8). A refusal is shown once and the picture stays without Deep Clean until the photo is reopened or its RAW settings change; Grade does not retry it.
- Deep Clean releases the Bayer preparation when the photo or sensor recipe changes, the method changes, or the active grade becomes ineligible. Bypass keeps the compatible preparation without drawing from it. Releasing a Deep Clean slider settles the picture with the released controls and updated highlights.
- Build Previews skips Deep Clean grades and reports **Denoise not applied**. Library does not serve saved finished screens or thumbnails for them. Grade shows the same notice on an inactive comparison that uses undenoised pixels.
- Deep Clean keeps one compact exact guide alongside Fit for Global HSL and Bloom. The 50 MP Sony stayed under 4 GB on cold Fit and on a saved-grade reopen with a forced cache miss, so the Bayer row fit is unchanged. [Measurements](../../technical/performance-table.md#december-8-2026--high-iso-step-22-review-macbook-neo)
- **High-ISO Step 15a float diagnostics:** The worst NLM difference was 0.00244 DN
  in the Sony cheek crop, ten float32 ULPs at a 3477 DN sample. The largest untreated Blue S difference
  (0.000408 scene-linear) reproduced exactly by perturbing the CPU AHD input by
  one float32 ULP in the input neighbourhood. The quantized Lab vote makes the
  direction discrete. The larger fringe-stage outliers reproduced by moving
  the OpenCV shoulder sample one 1/32-pixel interpolation bin. After guided
  colour and gating, the worst scene-linear max/p99.9 were
  0.0000312/0.000000349. The Canon shadow single/tiled replay was exact, and
  the Blue S single/tiled replay measured zero display ΔE. These are not
  exact CPU/GPU scene-value guarantees. [Per-stage results](../../../codebase/output/review/high-iso-denoise/step15-app-baseline/metrics.json)
- **Denoise toggle and method switching:** Off now draws the original without waiting for the save and retries if the revision changes underneath it. The menu stays usable during preparation and a new pick takes priority over older work. Historical pointer and visibility results are in the [real-click timings and session findings](../../technical/performance-table.md#november-20--denoise-from-the-library-with-real-clicks)

| Problem | Status on November 20 |
| --- | --- |
| Micro Grain live controls | **Historical; retired December 11.** The Canon slider takes about 0.70–0.80 s at 110%, still above the 0.30 s target and slower than the earlier 0.05 s Clean Grain result. Pan did not improve. Exact Fit is about 4.45 s on Canon and 12.07 s on Sony, compared with the earlier 6.07 s and 16.00 s. [Performance table](../../technical/performance-table.md#november-20--denoise-transitions-and-micro-grain-throughput) |
| 640-pixel HDR Library Grain mismatch | **Open.** The Canon draws now complete. Fine was 18.42 / 77.59 / 198.65 and Clean 18.56 / 79.32 / 192.57 ΔE ITP (mean / p99 / p99.9) against the resized native export. Limits are <1 / <3 / ≤3. Off also missed. Neither reading prepared Grain at 640 nor finishing at 1280 then reducing passed. Exact native finish then resize took 4.41 s Fine / 7.17 s Clean after decode. [Mac Library trials and audit](../../technical/briefs/denoise-mac-open-items-2026-11-20.md) |
| Full-size JPEG Proof memory | **Fixed on the measured CPU route.** Decoded views and peak correction run in bands. All six native Sony and Canon cases passed the 4 GB app cap and matched their baselines byte for byte. The Canon Standard retry preserved the exact 1,000-nit finished cap and delivered 999.965 nits. [Memory and timings](../../technical/performance-table.md#november-20--native-jpeg-ultra-hdr-proof-on-the-8-gb-macbook-neo) |
| Sony Standard at 110% | **Open.** The November 20 spot check sampled 4.17 GB against the 4 GB Denoise gate. Canon holds and pans stayed within budget. [Performance table](../../technical/performance-table.md) |
| Fine Grain GPU rollout | **Historical; retired December 11.** The fresh run beat the CPU waits and stayed under 4 GB on the MacBook Neo. Canon Show original and bypass restored the same finished pixels as Denoise off. [Rollout measurements](../../technical/performance-table.md#november-20--fine-grain-enabled-in-grade) |
| Clean Grain GPU rollout | **On by default in Grade.** Less halo work and reuse of overlapping source pixels closed the Large wide-pan gap on the Sony. The paired run was within 1.4% of the CPU and a repeat was 35% faster. Finished colour, tile joins and fallback stayed within the limits. [Clean Grain measurements](../../technical/performance-table.md#november-20--clean-grain-large-pan-and-grade-rollout) |
| Match at 300 nits | **Safe refusal.** On Canon at +1 EV and a 120/300-nit compression range, Mac p95 colour was 0.077 and PC 0.061 against 0.050. Mac kept the prior independent SDR grade and revision. At 120/450 nits Mac completed in 5.47 s and marked it Needs review. [Match check](../../technical/briefs/denoise-mac-open-items-2026-11-20.md#4-match-with-the-canons-separate-sdr-grade--done-with-one-refusal) |
| Fixture follow-up | **November 26:** the noise-free EXR requirement and lab render case are retired at Steve's request. DSC00950 review drivers explicitly relink their disposable session to the curated RAW with the matching saved source hash; the protected project is unchanged. DSC07060.ARW.hdrf remains a separate missing fixture. Full GPU measurement is not newly certified by this fixture cleanup. |
| Coarse brightness grain | **Confirmed on the Canon.** Off grain sizes are similar in the shadows and slightly larger in DxO on the floor. DxO Standard keeps more of the 2–4 px brightness pattern relative to the 8–32 px pattern. Clean Grain favours larger sizes. The TIFFs show the difference between the complete developments and cannot identify DxO's internal filter. [DxO spectrum](../../technical/research/denoise-v1-2026-11-16/dxo-comparison.md#spectral-fingerprint-of-dxo-standard) |
| Cleaning the mosaic before demosaic | **Open; no shipping candidate.** Separate early wavelets made the grain finer but did not clear colour, marks, detail or the full small-light check. The ISO 10000 holdout lost most hair texture; the atrium's light centres matched unfiltered development but one light's surrounding contrast changed by 11%. Separate RAW controls still interacted after demosaic. A lighter, retuned Standard pass was not a rescue. Keep current methods and no grain add-back. For the next trial, aim for 3–4 px Canon grain with less neighbour correlation at preserved shadow brightness. Try a separate, edge-aware colour pass and compare it with the earlier shadow-only later treatment. Score real texture, mark visibility and light surroundings before GPU or app work. [DxO-based research targets](../../technical/research/denoise-v1-2026-11-16/dxo-comparison.md#proposed-targets-for-the-next-early-bayer-trial) Grade still needs a Bayer-to-viewport route if a candidate passes. [Round two](../../technical/research/denoise-v1-2026-11-16/predemosaic-round2-wavelet-colour.md) |
| Colour mottling and fine detail | **Open.** Lifted shadows can retain broad colour patches. Clean Grain's Small correction brought 11/28 Canon and 22/24 Sony colour marks to grain level in the app-test follow-up. Canon's target was 20. Six marked Canon centres rendered black from negative scene luminance, so a colour-only correction cannot lift them. Wider correction can pull colour near lights or soften detail. The Fine Grain planter rim looked more saturated after display mapping. The actual planter's after-fix appearance is unconfirmed. [Grade follow-up](grade.md#november-19-2026-clean-grain-app-test-follow-up) · [Marked areas](../../technical/research/denoise-v1-2026-11-16/round5-relative-colour-and-patch.md) |

### November 20 overnight audit

All nine fixes below are committed on the branch in `de20bf58` and `5105a4cc`. The audit report records the fixtures and full checks. [Overnight audit](../../technical/briefs/denoise-mac-open-items-2026-11-20.md#5-overnight-bug-fix-report--november-20-2026)

| Finding | Fix and evidence |
| --- | --- |
| 1. Authored SDR delivery ignored Denoise | Export and Proof now denoise the authored SDR. Real Grade vs CPU export was 0.198 / 0.622 / 0.730 ΔE 2000 (mean / p99 / p99.9). CPU full-size Proof and export bytes matched. |
| 2. Match and Undo could take the wrong SDR source | Separate GPU cache keys keep generated ACEScg and authored linear sRGB apart. Match switched to the generated source and Undo restored the authored source and Denoise selection in the app check. |
| 3. Library Grain expired before the first read | The preparation lives through the draw. Both Canon Grain draws completed. A current draw can fall back once on expiry, while a cancelled draw stops. |
| 4. Grade fallback could drop Denoise | A forced failure made one GPU attempt and then showed denoised CPU pixels. A bounded Full fallback above 4096 pixels explains the reduced size. |
| 5. Recalculate could stay busy forever | Failed saves, unavailable GPU and expired preparation now end in a retryable error. |
| 6. Cancelled Grain work kept running | Stale reads and uploads stop. Stale fits cannot launch tile work. A fit already inside a numerical operation can finish, and its result is discarded. |
| 7. Library replaced the saved highlight target | Both routes use the saved target. The CPU test that previously reached 832 nits now stays at or below its saved 400 nits before encoding. |
| 8. Panorama Fit failed | The 18,001-pixel case requests a supported Fit measurement within the existing API limit. |
| 9. HDR thumbnails survived RAW decoder changes | Finished HDR thumbnails are invalidated when the source-development or decoder identity changes. The test verifies a cache miss after the decoder changes. |

## 7. Open work and next steps

| Work | Status and next check |
| --- | --- |
| V1-031 · Cold zoom and Film Look | [Compatible replacement draws](#december-21--unfinished-fit-work) share Fit. Check long cold waits and the physical handoff. |
| Clean Grain colour on the camera’s blue S | **After v1.** Steve saw bright coloured patches along the edge of the blue S on DSC00786.ARW. They are slightly worse than with the earlier Stronger renderer. He accepted this for v1 because he expects users to choose Deep Clean for a photo like this. Revisit the [approved 200% crop](../../../codebase/output/v1-008/pictures/DSC00786-s7-corrected.png) beside the [earlier crop](../../../codebase/output/v1-008/pictures/DSC00786-s7-normal-prior.png). Aim to reduce the patches while preserving the blue lettering, nearby metal detail and shadow cleanup. |
| Live Clean Grain and Deep Clean sliders | **Open until the whole zoom matrix meets the response target.** A visible picture during the hold is required. Check first response, cadence, exact settle and any perceptible change at release. [MacBook Neo measurements](../../technical/performance-table.md#december-12-2026--live-denoise-sliders-macbook-neo) |
| Deep Clean delivery speed | **Available; the MacBook Neo misses the roughly 10-second target at native size.** On the 42 MP Sony the biggest costs are native tile development and finishing/readback. An exact reduced Grade cache can supply a delivery guide but cannot stand in for the native picture. [Timings and breakdown](../../technical/performance-table.md#december-11-2026--deep-clean-delivery-on-the-macbook-neo) |
| TCA and Denoise | **Visually confirmed at ISO 10,000; timing/GPU checks pending.** For RAW photos that Lensfun actually remaps for chromatic aberration, a post-vignette, pre-remap brightness and colour reference is used as a monotonic lower bound for the post-remap noise estimate across Grade WebGPU, CPU fallback, Library, Export, and Proof, without weakening vignetted corners (`f7f94667`). Authored SDR bases keep their own measurement. Companion Phase 2 Bayer demosaic trial confirmed keeping Signed AHD over RCD and LMMSE; remaining 2×2 specks and Clean Grain default strength (e.g. 60%) will be revisited after testing the merged branch. [Research report & Phase 2 decision](../../technical/research/demosaic-lens-resampler-2026-11-30/report.md#6-phase-1b-tca-noise-floor--phase-2-bayer-demosaic-trial-december-1-2026) · [TCA crops](../../../codebase/output/review/tca-denoise/index.html) · [Phase 2 demosaic crops](../../../codebase/output/review/demosaic-phase2/index.html) |
| Grain on the GPU | **Clean Grain is enabled in Grade.** The delivery trial stays opt-in: the Canon did not save enough of the total wait, and the full-size Sony was refused under the 4 GB cap. Investigate full-image finishing and encoding costs before trying another delivery rollout. [Measured waits, memory and checks](../../technical/performance-table.md#november-20--fine-and-clean-grain-gpu-delivery-trial) · [November 20 GPU study](../../technical/briefs/denoise-grain-gpu-design-2026-11-20.md) |
| GPU fallback, CPU backup speed and logs | **Sprint started November 21.** The Mac's silent switch of Clean Grain to the CPU is unexplained: PC tests at the Neo's likely 2 GiB graphics setting stayed on the GPU. The sprint adds app-wide logs with reason codes, releases old graphics memory and retries once before falling back, prepares the visible CPU area first, and keeps photos above 8,192 pixels on the GPU in bounded pieces. [Sprint brief](../../technical/briefs/sprint-denoise-gpu-logging-2026-11-21.md) · [PC fallback measurements](../../technical/briefs/denoise-gpu-fallback-memory-2026-11-21.md) |
| Grain size and colour | **Canon benchmark measured.** The next trial should preserve signed shadow brightness while reducing broad colour separately from fine brightness grain. Keep the fixed marks and visually check recognizable detail. Repeat the Sony and atrium checks before adopting the Canon targets. [Grain and colour tests](../../technical/research/denoise-v1-2026-11-16/grain-size-and-colour.md) · [DxO benchmark](../../technical/research/denoise-v1-2026-11-16/dxo-comparison.md) |
| High-ISO overnight candidates | **Bayer NLM line in progress (December 7).** Steps 1–7 were superseded by Bayer NLM before demosaic (Steps 8–10), which removes black/white clumps. Steve chose Step 11's `…search-30+pilot` as the base; Steps 12–13 added edge fringe and speck repair, a shadow colour gate and Sony row correction; Steve carries both shadow colour gates (full and gentle) forward and will choose after in-app tests on more photos. Still open: a faint rim on the blue S right bend, a faint magenta surround near the red T, railing softer than DxO, and speed. Nothing goes into 0.9.5 until Steve approves crops. Sheets in `codebase/output/review/high-iso-denoise/`. [Prototypes](../../../prototypes/high-iso-denoise/) |
| High ISO halo pilot (Steps 36 and 36b) | Fix 1 selected as the default. Fix 2 is the saved **Stronger light-halo cleanup** option. Both keep the 61 × 61 search and live slider blending unchanged. The Gaussian pilot is kept in offline historical references only. [Step 36 comparison](../../technical/performance-table.md#december-9-2026--high-iso-halo-pilots-step-36-macbook-neo) |
| High-ISO Grade integration (Step 15b) | Experimental method with live slider planes in Grade. Both Sony RAWs stayed below 4 GB and all accepted slider updates stayed below 200 ms at Fit and 100%. On the Neo exact Step 20 cold Fit took 26–29 s, first Lensfun Auto 19–21 s and cached reopen 4.6–5.7 s. Continue on the ordinary RAW replacement cost for first Auto. Start saved High ISO work earlier only if Library selection and scrolling stay responsive. Qualify intermediate reduced zooms near the cache limit and review the row-on Sony and Lensfun look with Steve. December 11 adds delivery without changing this Grade path. Grade's own CPU fallback remains open. [MacBook Neo timings](../../technical/performance-table.md#december-8-2026--high-iso-step-20-cold-fit-macbook-neo) |
| Export reuse | **On hold.** Export and Proof can share their GPU delivery result when admitted. Matching HDR and generated SDR share the Grain fit; an authored SDR base is measured separately. The CPU still has its existing Fine-to-Clean and identical-rendition reuse. Keep the trial off by default until a shorter whole delivery wait is measured under 4 GB. [GPU delivery design](../../technical/briefs/denoise-grain-gpu-design-2026-11-20.md) |
| Library colour and experimental acceptance | **Open.** Isolate the mismatch with Off as a control. Compare exact saved thumbnails when a native render already exists. Review the fixed crop set and Steve's marks before accepting either Grain method for release. [Library trials](../../technical/briefs/denoise-mac-open-items-2026-11-20.md) · [Clean Grain acceptance](../../technical/briefs/denoise-clean-grain-fixes-2026-11-19.md) |
| Exposure-independent grain and RAW cleanup | **Weighted Bayer fit adopted November 22.** Colour protection and RAW cleanup floors remain off by default while their noise references are redesigned and checked with exposure-matched crops. [Historical QUAL-1 results](../../technical/briefs/sprint-denoise-gpu-logging-2026-11-21.md#qual-1--exposure-independent-quality-fixes-output-changes) · [Local review page](../../../codebase/output/review/grain-quality/index.html) |
| Noise measurement: CPU and GPU agreement | **Later, after v1 (Steve, November 21).** A CPU export of a photo not opened in Grade on this machine measures noise on the CPU (up to 64 windows, full tail scan). After Grade, export reuses Grade's GPU measurement (4×4 windows, 16,384-sample tail). The Sony Clean Grain AVIF differs by HDR ΔE ITP 0.669 / 2.075 (mean / p99), within limits. On one machine, Grade, Proof and export already share one measurement. Fix by measuring the same windows on both. That is an output change for one of the two paths. Do not store models in grades. [Sprint brief R2-7](../../technical/briefs/sprint-denoise-gpu-logging-2026-11-21.md) |

## 8. Document map

### Product, guide and technical references

- Product requirements and related modules. [Master PRD](../PRD.md) · [Grade](grade.md) · [Import and RAW](import-and-raw.md) · [Photo Library](photo-library.md) · [Export and Proof](export-and-proof.md) · [Preview and GPU](preview-and-gpu.md) · [Memory and caches](memory-and-caches.md) · [Film Look](film-look.md)
- Help for people using the app. [Denoise](../../user-guide/denoise.md) · [Grading controls](../../user-guide/grading-controls-reference.md) · [Typed values](../../user-guide/typed-values-reference.md) · [Import](../../user-guide/import.md) · [Proof](../../user-guide/proof.md) · [Export](../../user-guide/export.md)
- Implementation and measurements. [Denoising contract and Haar history](../../technical/denoising.md) · [Code map](../../technical/code-map.md) · [Processing order](../../technical/image-processing-pipeline.md) · [Photo Library](../../technical/photo-library.md) · [SDR Match](../../technical/sdr-match.md) · [Highlight compression](../../technical/highlight-compression.md) · [Performance table](../../technical/performance-table.md) · [Known limitations](../../known-limitations.md) · [Test photos](../../technical/test-photos.md)
- Earlier investigations. [Technology watch](../../technical/denoising-technology-watch-2026.md) · [AI feasibility](../../technical/research/next-version-2026-11-13/b1-ai-denoise.md) · [September tiling](../../technical/archive/phase-6-tiled-denoise-evidence-2026-09-20.md) · [October review plan](../../technical/denoise-accuracy-review-plan-2026-10-04.md) · [October follow-ups](../../technical/denoise-followups-2026-10-04.md)

### Briefs and research

- Current briefs. [v1 quality trial](../../technical/briefs/denoise-v1-quality-trial-2026-11-16.md) · [Clean Grain fixes](../../technical/briefs/denoise-clean-grain-fixes-2026-11-19.md) · [Speed, memory and GPU preparation](../../technical/briefs/denoise-speed-memory-gpu-prep-2026-11-19.md) · [Mac open items and overnight audit](../../technical/briefs/denoise-mac-open-items-2026-11-20.md) · [WebGPU Grain design](../../technical/briefs/denoise-grain-gpu-design-2026-11-20.md)
- Archived briefs. [Completed Speck R&D prompt](../../technical/archive/briefs/denoise-speck-rnd-prompt-2026-11-18.md) · [Experimental Fine and Clean Grain](../../technical/archive/briefs/denoise-experimental-grain-modes-2026-11-19.md) · [Harsh specks, baseline and speed](../../technical/archive/briefs/denoise-harsh-specks-baseline-speed-2026-11-19.md)
- All notes in the [November v1 research folder](../../technical/research/denoise-v1-2026-11-16/) are linked from [Methods tried](#5-methods-tried). The in-progress grain-size note is tracked under [Open work](#7-open-work-and-next-steps). Review inputs and tools. [Steve's areas](../../../codebase/tools/denoise_eval/steve-areas-2026-11-18.json) · [Steve's marks](../../../codebase/tools/denoise_eval/steve-marks-2026-11-18.json) · [Quality harness](../../../codebase/tools/denoise_eval/README.md) · [Fixed crop and speed baseline](../../../codebase/tools/denoise_eval/speed_baseline.py)

### Test drivers

- Noise model and parity. [GPU measurement](../../../codebase/tests/gpu-denoise-measurement.js) · [Adaptive GPU/CPU reconstruction](../../../codebase/tests/denoise-adaptive-parity.js) · [CPU model windows](../../../codebase/tests/test_denoise_model_windows.py) · [Native model](../../../codebase/tests/test_denoise_native_model.py) · [Informative calibration](../../../codebase/tests/test_denoise_informative.py) · [Measurement and preparation](../../../codebase/tests/test_denoise_measurement.py) · [Adaptive filter](../../../codebase/tests/test_denoise_adaptive.py) · [Grain filters](../../../codebase/tests/test_denoise_grain.py) · [Document settings](../../../codebase/tests/test_denoise_document.py)
- Grade and Library. [Full tier](../../../codebase/tests/full-tier-denoise.js) · [Zoomed region](../../../codebase/tests/denoise-zoomed-region.js) · [Pan, enable, drag](../../../codebase/tests/denoise-pan-enable-drag.js) · [Noise only](../../../codebase/tests/denoise-noise-view.js) · [Progressive disclosure](../../../codebase/tests/denoise-progressive-disclosure.js) · [Tile cache](../../../codebase/tests/denoise-tile-cache.js) · [Library reuse](../../../codebase/tests/library-denoise-reuse.js) · [Library setup](../../../codebase/tests/library-denoise-setup.test.js)
- Interactive ownership. [One active analysis](../../../codebase/tests/denoise-analysis-singleflight.test.js) · [Host fit](../../../codebase/tests/denoise-measurement-fit.test.js) · [Edit ownership](../../../codebase/tests/denoise-ownership.test.js) · [Picture presentation](../../../codebase/tests/denoise-preview-presentation.test.js) · [Source load ownership](../../../codebase/tests/denoise-source-load-ownership.test.js)
- Timings and diagnostics. [Grain latency](../../../codebase/tests/performance/denoise-grain-latency.js) · [Drag region](../../../codebase/tests/performance/denoise-drag-region.js) · [Input coalescing](../../../codebase/tests/performance/denoise-input-coalescing.js) · [Native/intermediate probe](../../../codebase/tests/performance/denoise-native-intermediate-probe.js) · [Scale identity](../../../codebase/tests/performance/denoise-scale-identity.js) · [Selector seam](../../../codebase/tests/performance/denoise-selector-seam.js) · [Stale source](../../../codebase/tests/performance/denoise-stale-source.js) · [Accuracy stages](../../../codebase/tests/performance/denoise-accuracy-stages.py) · [Intermediate parity](../../../codebase/tests/performance/denoise-intermediate-parity.py) · [Source-aligned continuity](../../../codebase/tests/performance/denoise-source-aligned-continuity.py) · [Proxy fixture generator](../../../codebase/tests/performance/generate-denoise-proxy-fixtures.py)
- RAW and delivery. [RAW Pixel cleanup](../../../codebase/tests/raw-pixel-cleanup.js) · [RAW cleanup delivery](../../../codebase/tests/raw-pixel-cleanup-delivery.js) · [Hot-pixel filter](../../../codebase/tests/test_raw_pixel_cleanup.py) · [Harsh-speck filter](../../../codebase/tests/test_raw_speck_cleanup.py) · [GPU delivery smoke, including Denoise and authored SDR](../../../codebase/tests/gpu-delivery-smoke.js) · [CPU Denoise export](../../../codebase/tests/test_export_denoise_parity.py) · [Delivery ceiling](../../../codebase/tests/gpu-delivery-ceiling.js) · [Repeat delivery](../../../codebase/tests/gpu-delivery-repeat.js) · [Proof size](../../../codebase/tests/proof-size-interaction.js) · [Proof/export identity](../../../codebase/tests/performance/proof_export_identity.py) · [Proof/Grade diagnostic](../../../codebase/desktop/tests/proof-grade-diagnostic.js) · [Preview/export comparator](../../../codebase/tests/performance/preview-export-compare.js)
- CPU quality research. [Harness](../../../codebase/tests/test_denoise_eval.py) · [Public pairs](../../../codebase/tests/test_denoise_public_pairs.py) · [RawNIND](../../../codebase/tests/test_denoise_rawnind.py) · [Classical](../../../codebase/tests/test_denoise_classical.py) · [Pilot Wiener](../../../codebase/tests/test_denoise_pilot_wiener.py) · [Dark noise](../../../codebase/tests/test_denoise_dark_noise.py) · [Demosaic](../../../codebase/tests/test_denoise_demosaic_noise.py) · [LMMSE](../../../codebase/tests/test_denoise_lmmse.py) · [Noise model and specks](../../../codebase/tests/test_denoise_noise_model_specks.py) · [Residual specks](../../../codebase/tests/test_denoise_speck_cleanup.py) · [Early outliers](../../../codebase/tests/test_denoise_early_outlier.py) · [Chroma cleanup](../../../codebase/tests/test_denoise_chroma_cleanup.py) · [Hot pixels](../../../codebase/tests/test_denoise_hot_pixel.py)
- Release registration and run rules. [Driver inventory](../../../codebase/tests/release/drivers.json) · [Release checks](../../../codebase/tests/release/README.md) · [GPU run lock](../../../codebase/tools/gpu-run-lock.py)

### Key source files

- Grade, measurement and GPU. [Denoise controls](../../../codebase/frontend/denoise-ui.js) · [Noise measurement](../../../codebase/frontend/denoise-measurement.js) · [Preview routing](../../../codebase/frontend/preview-pipeline.js) · [WebGPU renderer](../../../codebase/frontend/webgpu-preview.js) · [Compute shaders](../../../codebase/frontend/webgpu-shaders.js) · [Project documents](../../../codebase/frontend/project-documents.js) · [Saved defaults and controls](../../../codebase/backend/hdr_finisher/models.py) · [SDR Match](../../../codebase/frontend/sdr-match-ui.js)
- CPU and RAW source. [Measurement and scratch ownership](../../../codebase/backend/hdr_finisher/denoise_measurement.py) · [Signed Bayer source](../../../codebase/backend/hdr_finisher/denoise_bayer.py) · [Deep Clean](../../../codebase/backend/hdr_finisher/denoise_high_iso.py) · [Adaptive Denoise](../../../codebase/backend/hdr_finisher/denoise_adaptive.py) · [Native Grain](../../../codebase/backend/hdr_finisher/denoise_grain.py) · [Filter wrapper](../../../codebase/backend/hdr_finisher/denoise_filters.py) · [Native C filters](../../../codebase/backend/hdr_finisher/denoise_filters.c) · [CPU worker policy](../../../codebase/backend/hdr_finisher/cpu_budget.py) · [Hot pixels](../../../codebase/backend/hdr_finisher/raw_pixel_cleanup.py) · [Harsh specks](../../../codebase/backend/hdr_finisher/raw_speck_cleanup.py)
- Library and delivery. [Library GPU](../../../codebase/frontend/library-gpu.js) · [Library RAW GPU](../../../codebase/frontend/library-gpu-raw.js) · [Library live](../../../codebase/backend/hdr_finisher/library_live.py) · [Stored screen previews](../../../codebase/backend/hdr_finisher/library_screen_previews.py) · [CPU preview](../../../codebase/backend/hdr_finisher/preview.py) · [GPU delivery](../../../codebase/frontend/gpu-delivery.js) · [Exporters](../../../codebase/backend/hdr_finisher/exporters.py) · [Proof](../../../codebase/backend/hdr_finisher/proofing.py) · [HDR ceiling](../../../codebase/backend/hdr_finisher/hdr_ceiling.py)

### December 6: Cold lens-corrected Fit on the former CPU route

The large Sony Fit cold replay took 38.48 s to the current picture,
including 29.29 s of native CPU reconstruction. At the time, lens correction
required the CPU, rather than rejecting a GPU result. The cold app
peak was 3.464 GB. The offline 12-worker reconstruction was faster, but
its estimated 1.92 GB of tile scratch exceeds the unchanged 600 MB
working class. Two existing three-worker renders also differed in two
core hashes. This is a historical Fine Grain measurement; that CPU route was retired December 11.
[Windows replay](../../technical/audits/2026-12-05-pc-phase6-triage.md#december-6-large-fit-micro-grain-and-cpu-scaling).
