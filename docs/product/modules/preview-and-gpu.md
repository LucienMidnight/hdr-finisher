## December 23 — Native Clean Grain input for Film Look

When Film runs separately, Grade can expand the actual picture by the
effect reach before rounding to native Clean Grain tiles. Keep the
full source margin around each tile. Check every read against the
actual plan before drawing. For a larger read or a single pass, release
the unused upload when safe and admit the original wider request.
Source masks, explicit peaks and Show Noise retain their existing
coverage. [Neo checks](../../technical/performance-table.md#december-23-2026--smaller-native-clean-grain-uploads-on-the-neo).

## December 23 — Clean Grain Fit picture during native zoom

The compact viewer now releases idle Fit drawing buffers when it has
a native GPU Clean Grain tile plan. It retains the finished Fit texture,
prepared tiles and zoom levels. The same ownership and return rules as
Deep Clean apply. A failed allocation during the return must leave the
finished picture usable. [Native picture and peak checks](../../technical/performance-table.md#december-23-2026--clean-grain-native-zoom-and-the-neo-reserve)
matched exactly. The system reserve still failed during a pan.

## December 23 — Deep Clean Fit picture during native zoom

Compact Grade can keep the finished Fit texture as a placeholder and
release its drawing buffers when a bounded native Deep Clean draw takes
over. Only the sole viewer draw can do this, with Direct scopes detached
and no scope reader active. A finished picture alone cannot serve a
background draw that requires resident scratch. On return to the same
Fit size, admit the missing buffers and reuse the finished texture.
See the [memory checks](../../technical/performance-table.md#december-23-2026--deep-clean-memory-on-the-neo).

## December 22 - CPU preview source replacement

Whole-frame and bounded strip renders must reject a source replaced before
publication. Recheck the source under the cache lock after rendering or
measuring a missing peak on an existing frame. Neither old pixels nor a
peak may be published for the replacement. See `test_render_cache.py`.

## December 21 — Bloom and Deep Clean scratch

Bloom builds one prefix at a time. After copying it, release the private
canvas textures, temporary blend and replaced prefix, including when
another render or scope remains active. Keep the published Bloom map
under the shared reader rule. Each Deep Clean HSL or Bloom guide owns
its temporary blended image. Release it after its consumer submits.
Keep the reusable planes, live main image and exact 1024 guide rules.
Charge all submitted releases through queue completion. See the
[Neo trace and counterexamples](../../technical/performance-table.md#december-21-2026--shared-memory-checks-on-the-neo).

## December 21 — Cold zoom and Film Look review

**V1 decision.** On December 21 Steve accepted zoom and Film Look
responsiveness on the Neo after trying `4941b5a7`. Keep the current
exact zoom handoff and idle Deep Clean preparation for v1. Revisit
additional previews only if future evidence warrants the memory cost.

V1-031, code at `7505eeb8`. **Ready** describes the visible picture.
A zoomed view can be sharp while the whole photo still needs work.
In [Steve's Neo session](../../technical/performance-table.md#december-21-2026--cold-and-warm-zoom-during-editing-on-the-neo)
the 2.9 s Clean Grain hold occurred while frames continued. The later
Deep Clean cancellations and delay before Film Look appeared are a
separate observation. After warm-up, all 14 movements started within
18 ms. Steve accepts that brief transition from soft to sharp.

At the reviewed revision only Deep Clean could request the destination
above Fit while holding the old layout. Clean Grain could therefore
wait for a whole Fit even at 582%. The session did not record which
coverage check failed.

**Clean Grain follow-up.** Automatic single-view Grade can request
the destination patch above Fit when current detail runs out and Fit
is cold. Keep the layout until the exact patch covers the anchored
destination, even if the mounted base is from before enable. Native
moves use the original grid. Intermediate destinations use their own
display grid. Keep whole-picture fallback on refusal. Direct Fit,
Navigator pans and Compare retain their own rules. A large jump can
still wait several seconds for exact coverage. See the
[Neo replay](../../technical/performance-table.md#december-21-2026--cold-zoom-and-film-handoff-on-the-neo).

**Which older results still apply**

- [November 30 Clean Grain](../../technical/performance-table.md#november-30-2026--first-clean-grain-zoom-and-preview-peak-macbook-neo)
  showed the appeal of doing more in one pass. On DSC05622, Fit cost
  5.6 s versus 5.2 s and first 35% zoom fell from 7.0 to 1.4 s in
  that change group. Today's automatic Grade uses the display grid
  for intermediate Clean Grain views. On large sources under
  [Grade cache trimming](memory-and-caches.md#december-14--large-grade-photos-on-unified-memory)
  the full Clean Grain pass skips optional zoom sizes. A smaller
  workspace alone does not imply trimming. The [fixed half-resolution
  trial](#december-4-2026--bounded-grade-scheduling) failed the HDR
  comparison at 74%.
- [Deep Clean, formerly High ISO](../../technical/performance-table.md#december-8-2026--high-iso-step-32-middle-zoom-macbook-neo)
  can still share one optional intermediate level with Fit. The
  2817 px example cost 212 MB and helped several zooms. Near native,
  or without an admitted level, Grade uses the requested visible
  region. The [failed colour comparison](../../technical/performance-table.md#december-9-2026--fine-grain-covered-zoom-step-37-macbook-neo)
  at the same width was a **Fine Grain** experiment. Keep each
  method's approved sampling grid.
- The [December 19 zoom cover](#december-19-2026--keep-the-whole-picture-during-zoom-out)
  and [December 20 Navigator rule](#december-20--panning-after-an-edit)
  have different purposes. A complete earlier view can cover certain
  cold zooms. After an edit the Navigator outline can move while
  the photo waits for current coverage. Neither permits an older
  grade to count as ready.

**Other editors, checked December 21.** Treat the
[September review §3.3](../../technical/archive/preview-performance-architecture-feedback-2026-09-22.md#33-what-the-competitors-do-instead)
as an architectural hypothesis and the
[October comparison](../archive/Photo_Library_PRD_2026-10-09.md#appendix-a-what-other-apps-do-when-you-zoom-in)
as a browsing comparison. Public documentation supports narrower claims.

- Lightroom Classic can [prepare Library 1:1 previews](https://helpx.adobe.com/lightroom-classic/desktop/technical-support/performance-guidelines/optimize-performance-lightroom.html).
  In [Develop](https://helpx.adobe.com/lightroom-classic/desktop/process-and-develop-photos/develop-module-options.html)
  optional Smart Preview editing returns to originals at 100%.
- [Capture One Enhanced Denoise](https://support.captureone.com/hc/en-us/articles/35840235353117-Enhanced-Denoise)
  computes once in the background, shows progress and reuses the
  result across variants. Separate the reusable work from later edits.
  Copying its sidecar storage would be a separate product decision.
- [darktable 5.6](https://docs.darktable.org/usermanual/5.6/en/special-topics/opencl/multiple-devices/)
  separates navigation and histogram processing from the main image.
- [DxO PhotoLab](https://userguides.dxo.com/en/photolab/edit-pictures-with-the-customize-tab)
  offers DeepPRIME in a loupe or across the viewer and warns of full-view
  cost. Showing a different denoise method outside a loupe would change
  our editing experience.

These examples support separating immediate navigation from detailed
rendering. They establish no universal rule about which RAW pixels an
editor reads or whether it prepares every zoom size on enable.

## December 21 — Keep native detail through short zoom-outs

During compact Clean Grain navigation above 100%, draw beyond the
minimal compositor guard into the tiles of the ordinary navigation
margin. Limit the expansion to the space available at the same pane's
100% scale. Keep the existing memory admission checks. A fully covering
current sharp layer can then follow a short reversal. Continue to use
a single complete picture outside coverage and preserve exact refinement,
stationary edit behaviour and the Navigator hold. See the [Neo replay](../../technical/performance-table.md#december-21-2026--magnified-zoom-out-on-the-neo)
for the cost of reaching farther and the remaining large jumps.

## December 20 — Texture at 100%

During a Global Detail drag with separate Film tiles, keep the colour
and analysed bands that feed each Detail composite. Include the pixels
that downstream Local filters read beyond the visible tile, plus the
original neighbours for sharpening. Reuse requires the same upstream
grade, analysis settings and rectangles. Reapply the current Detail
strength, Local adjustments and Film every time. Ordinary draws, settling,
Proof and export keep their existing paths.
[Neo measurements](../../technical/performance-table.md#december-20-2026--native-texture-drags-on-the-neo).

## December 20 — Scope demand in Grade

With the graph closed or a readout selected, Grade keeps the settled
whole-picture peak measurement outside a selected region. It skips graph
rendering, readback and CPU fallback at every quality tier. The peak
measurement owns its recipe and cancellation checks. A refused measurement
has no hidden proxy reading to report. Visible graph fallback is unchanged.
Closing retires stale graph work. Reopening requests the current lane and
selection. Keep overlays, highlight anchors and picture refinement independent.

## December 20 — Panning after an edit

V1-116. Steve approved keeping the latest edit visible when a Navigator
drag would expose an older whole image. In the single Grade view the
outline follows the pointer immediately. If the destination leaves the
sharp patch, hold the photo until the current Fit image finishes on the
GPU. Apply only the latest destination, including reversals. Discard a
pending move if the photo or edit changes. Reuse sharp detail only for
the same grade and carry that identity through to Ready.

A current base or sufficient sharp coverage still allows immediate
movement. This uses the existing warm Fit path. Keep separate handling
for cold Clean Grain, High ISO, Compare and direct scrollbar movement.

Same-scale movement keeps one trailing detail request for an uncovered
pan. The existing whole-picture update can use resident inputs during
the pan while waiting for sharp detail. Keep the mounted picture until
the GPU fence, then apply the existing single-grade coverage rule.
The coordinator must not add an independent follow-up during this wait.
Navigator release advances the pending request. When Clean Grain pans
beyond the patch, the same timer owns the request whether the patch is
current or stale. Scroll events move the deadline until input stops.

On the 8 GB Neo, a native GPU Clean Grain viewport keeps the compositor
edge guard and full filter halos. Skip the speculative 18% on each side.
The whole-picture base covers movement. A small move beyond the guard
can require another patch. Keep the other zoom and hardware policies.

## December 20, 2026 — Compare at Fit (V1-109)

In automatic Grade preview, size the whole-picture working frame against
the single viewer. Fit, panning and the wheel stop still follow the visible
pane. Moving between layouts at the same custom zoom can expose a different
part of the picture. Check coverage immediately, even when the viewer's
outer dimensions stayed the same. Reuse the second rendition only while
its picture and requested size still match.

If a layout change interrupts a refinement, refresh the status and request
a missing view once when no newer edit, navigation or render owns it.
A superseded encode is a cancelled request. Actual GPU failures retain the
existing fallback policy. Keep the mounted frame while work finishes.

## December 19, 2026 — Keep the whole picture during zoom-out

Tiled Grade work checks the display format on a private one-pixel canvas.
Only the final copy may configure the viewer. This protects the mounted
photo when a peak measurement follows a display change or a new render
stops before it can present.

For a cold Clean Grain or Deep Clean zoom, an earlier grade can cover
motion only when all its tiles are present for the same photo, HDR or SDR
view and geometry. It cannot satisfy the new grade's sharp preview.
In automatic single-view zoom on Mac, the viewer resize observer handles
changes to the visible region. Repeated reports of an unchanged display
leave that work running. A real display or output change still refreshes
the picture. [Neo replay](../../technical/performance-table.md#december-19-2026--deep-clean-zoom-out-in-hdr-on-the-neo).

## December 18, 2026 — Peak Fit under a darkening Vignette

On a flat photo, equally bright source samples can all come from edges
that the Vignette darkens. Maximum Peak Fit now measures the Vignette
centre just after the strongest source candidate. It uses the rendered
grade's centre, including a moved centre or linked SDR. Both count
toward the same 16 distinct native patches and existing margin budget.
This affects the preview only. Scope selection, robust and manual peaks,
source colour, Proof and export are unchanged.

## December 16, 2026 — CPU-prepared Clean Grain preview

For [CPU-prepared Clean Grain](denoise.md#december-16--windows-cpu-clean-grain-reference)
round the final RGB after Evenness to the nearest representable half
before writing the preview texture. This avoids a second truncation
on the Windows GPU. A displayed channel may move by one step. Exclude
GPU-prepared layers even if their data resembles the CPU record flag.

## December 11, 2026 — Settled Clean Grain scope cache priority

Settled scopes and Peak Fit can reuse the viewer's exact Clean Grain
reduction only when the dimensions and recipe match. They can keep their
current measurement input within the existing five shared slots and byte
allowance. Older measurement levels and unvisited zoom prefetches yield
before prepared viewer inputs. The current scope input stays warm during
routine reclaim, but must still yield to real memory admission or critical
pressure. After zooming above Fit, a new viewer level can replace the
other Size's inactive Fit reduction before taking an unvisited prefetch
slot. The scope can then borrow that prefetch slot while the current Fit
and both HSL guides stay available. Shader, scale, scopes, peak and memory
ceilings are unchanged.
[MacBook Neo timings](../../technical/performance-table.md#december-11-2026--clean-grain-splotch-size-cache-macbook-neo).

## December 9, 2026 — Navigator scheduling

At settled zoom the Navigator starts when foreground render or scope work
finishes. It does not add a fixed wait or wait for the next scope timer.
Continuous zoom coalesces thumbnail requests. The current thumbnail stays on
screen until a matching replacement is ready to show. An unavailable Micro
Grain source still needs a newer matching whole picture. Transient cancellations
are bounded, with one eligible GPU retry before using the CPU. The diagnostic
log records one outcome with the wait and its longest blocker.

The healthy wanted-to-shown target is 100–200 ms. Fast checks verify immediate
admission once settled, but do not measure the GPU draw or on-screen latency
on a full photo. Fit still does not pre-warm the Navigator.

## December 4, 2026 — Screen-resolution Grade preview (review branch)

Automatic Grade preview renders to the physical display grid in custom
views below 100%. Native pixel mapping still starts at 100%. Fit's
processing size and manual resolution overrides stay in place. The new
middle zooms use the same picture scale during a drag and after release.
To keep this bounded, Clean Grain prepares just the visible tile's input
and sampling margin on the display grid, using native reconstruction as
the source. It does not allocate a full reduced photo for the viewport.

The branch review recorded colour differences for Steve's visual check
below 100%. Native zoom, Export, Proof, HDR ceiling, memory and Clean
Grain requirements remain unchanged. See the [current routing](#december-21--cold-zoom-and-film-look-review)
for the Deep Clean exception to the display grid.

On the local Steve-test fix, automatic custom zooms from above Fit to below
100% no longer fill in the offscreen photo or upload a whole source just to
prepare for panning. Panning requests the uncovered view. For resize,
quarter-turn, crop and flip, the source server reads and filters only the
requested display-grid strip. Straighten and perspective still use the
existing source-level geometry path. Fit, native zoom and manual resolution
overrides keep their existing policy.

Live waveform and vectorscope in tiled views use up to five small whole-photo
samples per second, and back off when the GPU is busy. A live scope can omit
Global Clarity until the current radius is ready, like the existing live
estimate before Denoise. The histogram still holds while dragging. Release
still requests the settled scope and its bounded Peak measurement.

## December 4, 2026 — Bounded Grade scheduling

A bounded GPU picture that has cleared its final presentation fence tells
the drag scheduler it is complete, even when it had to rebuild the tiles.
The scheduler still waits for Direct draws that have only submitted work.
The 60 fps scheduler cap, one in-flight drag frame, tile coverage and
complete-picture presentation checks are unchanged.

Stationary edits fetch the visible tile cores and their sampling margins
without fetching the padded pan box. The composition guard and previously
accepted picture stay in place. New views, pans and settled work that
needs the larger area still fetch the padding.

The earlier fixed half-resolution middle tier was faster, but the HDR
crop at 74% did not meet the original perceptual agreement limits. It
was rejected. The later display-resolution trial has a separate visual
review at those zooms. Clean Grain's first wide native repack and Film
Grain's finishing cost above Fit remain open.

Native Clean Grain now includes the incoming sharp canvas when choosing
whether to cache the optional packed colour endpoints. If those would not
fit alongside the canvas, the first zoom builds the existing compact exact
cores instead. Stationary Grade edits reuse the cores already built for that
view and trim excess padding as the cache share shrinks. No preview level,
pixel processing or budget changed.

## December 4, 2026 — Wide HSL Feather coverage map

Large-Feather Global HSL uses one low-resolution whole-frame coverage
map instead of resolving the same broad selection on every padded tile.
The renderer keeps this map until the picture upstream of HSL, its source
or its selection controls change. HSL colour-only adjustments reuse it.
Tile planning excludes HSL selection reach only when a compatible map is
available. The magnified Clarity prepass also samples this map. Clean Grain
uses one zoom-independent native reduction for the guide, keyed to its saved
calibration and current pixel controls. Tone and Feather changes reuse that
guide input without repeating the native reconstruction.
Map capture can be the first GPU work in a renderer. Delivery checks its
permission again after a cold guide source downloads and before GPU upload
or map submission. Show Selection charges the capture parameters and its
readback buffers against the same GPU budget through retirement.
Native HSL's full reach still applies to narrow
or mixed selections. Regional sampling clamps at the picture boundary, not the
current tile. See [Grade](grade.md#december-4-2026--wide-hsl-feather).

# Module PRD: Preview and GPU

- **Owner:** Steve
- **Master PRD:** [PRD](../PRD.md)
- **Last status check:** November 26, 2026, resource ownership and route contracts; numerical qualifications retain their dates.
- **Code:** frontend `webgpu-preview.js`, `webgpu-shaders.js`, `gpu-*.js`
  (including `gpu-param-layout.js`, `graph-scale.js`), `gpu-render-plan.js`,
  scopes UI; backend `render_cache.py`, `cpu_strips.py`, `preview.py`,
  `scopes.py`, `overlay.py`, `peak_*.py`.

## December 3, 2026 — Reuse packed native Color Splotches cores

The optional foreground route retains each 512 × 512 packed core under
the existing Denoise tile allowance. It blends the exact intersections
directly into the graph's half-float input. There is no packed halo
assembly or release conversion pass. Only the reconstruction key omits
Splotches strength. Clarity, Detail, HSL and Film keys still describe the
rendered strength. A new Evenness value still invalidates the color
cores. The route stays under the existing tile, GPU and app limits.

During continuous zoom, a Clean Grain reduction may use an already
completed matching level, but must not start or wait for a cold native
reduction. If zooming out needs a cold Clean Grain Fit rebuild and a
covering Fit canvas is already mounted, zoom moves immediately instead of
locking the viewer; the cold Fit rebuild starts after 200 ms of wheel
quiet and swaps in the exact Fit image when finished. Warm Fit underlayers
still draw immediately without waiting for wheel quiet.

## December 3, 2026 — Clean Grain workgroup fusion

Clean Grain reconstructs both separable box axes and the Wiener band's
energy and gain inside workgroups when device limits allow. Each group
recomputes the input halo it needs. The next dispatch still waits for
the completed output from all workgroups. Reflection, edge replication,
coarse cell phase, rolling box phase and the native colour bounds are
unchanged. Reconstruction keeps the separate B3 axes because fusing
them did not preserve the packed GPU bits.

Full-frame Evenness calibration fuses its B3 axes and energy/gain stages
separately. It still produces one partial per original 32 × 32 block
and accumulates partials in the same order. It stores only one float
channel for variance, gain and the horizontal gain mean. The existing
per-photo fit cache is now least-recently-used. It holds coefficients,
not any full-frame intermediates. No app or GPU limit changed.

## December 3, 2026 — Reuse the picture immediately before Film

Fit and bounded magnified Grade can keep an immutable half-float copy of
the picture after Color Grading, Detail and Locals. A matching Film,
Vignette or SDR Output Exposure edit starts from that picture. Edits above
the boundary, including Color Grading, still render the full graph. Film
reads the same linear values in linked HDR → SDR and independently graded
SDR. A stale generation cannot publish a partly filled checkpoint.

Histogram holds the last picture during a Grade slider drag and refreshes
from the exact settled result on release. Other scopes keep their existing
pacing. Grade does not submit another tile batch after cancellation. A
bounded no-growth replay that has already crossed its presentation fence
does not drain the queue a second time in the slider scheduler.

The MacBook Neo replay stayed inside both memory limits and improved
late zoom edits (3.3–3.6 → 9.9–11.8 FPS at 100%), but missed the cadence
targets. The biggest gap between live frames was 1.25 s on HSL Feather
at 74%. Fit Film Finish and native Clean Grain drag/release time also
remain open.
[Replay conditions and measurements](../../technical/performance-table.md#december-3-2026--late-grade-edits-macbook-neo).

## December 2, 2026 — Zooming out after a Grade edit

Zoom moves immediately while the sharp picture still covers the next view.
If the next scale would uncover a whole picture from an older grade, the
viewer keeps the current view until the matching whole picture is ready.
This also applies above Fit. An outward wheel burst that reaches Fit during
that wait stops there. A fresh gesture or an explicit zoom can go smaller.
Panning still moves immediately and can supersede a waiting zoom.

## December 2, 2026 — Phase 4 split-resolution Clean Grain

Grade and trial GPU delivery share one native reconstruction, with two fine
bands at native size, one at half size and two at quarter size. The 512 px
native Grade cores share the frame's four-pixel lattice with Fit strips.
Small and Large colour work use only the border their next stage reads.
Scratch on the three scales is admitted before allocation and remains charged
through retirement. The 2 GiB GPU budget and 4.0 GB whole-app ceiling are
unchanged. The established GPU delivery defaults and CPU fallback also stay
in place.

## December 2, 2026 — Phase 3 multiscale Detail

Texture uses frame-aligned half and quarter log-luminance grids, filtered and
sampled at the native pixels. Each bounded pass writes only the pyramid
cells needed by its output and any published packed bands. Sharpen keeps its
three-box convolution, exact physical-edge clamping and local extrema fence.
The cropped and uncropped Grade paths use the same float32 Sharpen input.

Eligible Global and Local Clarity use Tier F, a whole-frame one-eighth-scale
source prepared from the resident Fit picture. Each map sees its own ordered
grade input. Output maps are compact and keep their frame origin across panning,
Film and bounded redraws. Ordinary Global-only Grade reuses Tier F selection
scratch across drag ticks. Film and Local recipes keep the transient lease.
For native Clean Grain with Global Texture and no Film neighbourhood, batch
planning charges the actual scratch rectangle under the existing 64 MiB
growth cap. HSL selection can prepare fewer bands on that same scratch.
Native fallback keeps the required tile support, and full delivery pools
the exact native grading input. No change to the 2 GiB GPU or 4.0 GB app
limits. [Checks and measurements](../../technical/audits/2026-12-02-mac-interactivity-audit.md#phase-3--multiscale-detail).

## December 2, 2026 — Multiscale HSL candidate

The shared selection engine writes one native-resolution float32 brightness
guide and coarse chroma directly. It fits the guided coefficients and applies
Shift on a frame-aligned half grid, uses a quarter or eighth grid for Feather,
then reconstructs coverage against the native guide. Guided-filter maths and
retained per-channel coverage remain float32. Tile and strip overlaps use the
full filter support, and scratch and in-flight parameters are charged until
their GPU fence completes. The 2 GiB GPU and 4.0 GB app limits are unchanged.

## December 2, 2026 — Phase 0 exact Grade research

On the local research branch, ordinary bounded Grade can process adjoining
512-pixel cores together. Pan reuse and Detail band storage still use each
core's original position. The shared scratch rectangle is capped and can
fall back to one core at a time under pressure. Pointwise grades and
grades with only shared HSL or global Clarity retain the smaller graph.
The two-phase Film input,
native Clean Grain cores, HSL precision and delivery routes keep their
existing contracts.

Tiled Detail computes a float32 log-luminance plane once per packed-band
pass. Sharpen without Texture no longer computes Texture's blurs, and
global Clarity alone adds no Detail border. Reduced Clean Grain can reuse
Global HSL coverage without an original source texture. An unrelated
JavaScript exception is no longer recorded as a permanent Grain verdict.
[Verification and timings](../../technical/audits/2026-12-02-mac-interactivity-audit.md#phase-0--exact-grade-research).

## December 2, 2026 — Smaller Film tiles in magnified Grade

Eligible live and exact bounded Grade draws store the half-float picture
after Local Adjustments for just the pending tiles' Film neighbourhood. The same tile
graph then reads that picture to finish Film. Denoise and source fetching
still use the full composed reach. Phase A never counts as a presented tile.
Live HSL Feather changes within a 64 px halo bucket keep the same tile
graph and per-tile selection capacity. The retained HSL view can replace larger tile scratch after its GPU
fence under the unchanged 200 MB cap.

A stationary release keeps the drag's guarded viewport and allocation.
Navigation still pads its viewport. The ordinary exact draw skips its
unused tile peak readback and still fences GPU completion. Peak Fit,
Show noise, Show selection, Local Show mask, Deep Clean, catch-up,
measurements, Export and Proof keep the single-phase path and their
existing measurement rules. The intermediate picture is transient and
admitted against the existing GPU and app limits. [Measurements and parity](../../technical/audits/2026-12-02-mac-interactivity-audit.md#stage-2c--one-exact-path-for-bounded-grade)

## December 1, 2026 — Clean Grain Fit and Clarity planning

Exact Grade Fit can use the same prepared Clean Grain source metadata as
reduced zooms. It skips downloading the unused original Fit mip when the
dimensions and source are known and no active local adjustments need it.
Interactive approximations, original and noise views, scopes and local
adjustments keep their own source routes.

Clarity searches the visible map's coverage by row rather than checking
every texel in JavaScript. It schedules the same repair rectangles,
including sparse holes. There are no new persistent resources or budget
changes. This removed a measured short planning stall. The larger live
zoom-out hitch did not reproduce and remains open.
[MacBook Neo measurements](../../technical/performance-table.md#december-1-2026--clean-grain-fit-and-grade-frame-pacing-macbook-neo)

## December 1, 2026 — Grade zoom handoff and warm Clean Grain

The viewer keeps the last picture in place while the next tiled picture
finishes in the existing GPU target. It resizes or reconfigures a canvas
only when the final copy is ready to submit. A whole-picture refresh behind
a held sharp patch keeps the patch mounted until navigation can replay.
No preview canvas or persistent presentation texture was added.

Clean Grain keeps its reduced zooms and native tiles independently under
the shared graphics and app ceilings. On the reduced view, exact size and
colour-space metadata from the prepared source lets Grade read the reduced
Clean Grain picture without requesting an unused original mip. Active local
masks, Show Noise, original comparisons and fallback still get their own
source when needed.

The Grade status bar says **Loading fit resolution...**, **Loading native
resolution...**, or **Ready** for normal preview work. The information panel
still shows the processing size and route. The gesture log uses the mounted
picture's edge and checks it again before reporting a timeout.

The MacBook Neo replay did not reproduce Steve's black frames on the old
build. It did reproduce the cache loss and late source fetch, and the new
handoff is covered by a stalled-GPU regression. [Measurements](../../technical/performance-table.md#december-1-2026--grade-zoom-and-clean-grain-macbook-neo)

## December 1, 2026 — Grade pans immediately

> The [December 20 rule](#december-20--panning-after-an-edit) supersedes
> the prior-edit behaviour below for single-view Navigator pans.

Steve removed the 200 ms pan hold from November 30 (`6546554f`). On heavy
grades, the picture follows the pan without freezing or snapping back.
Newly exposed areas may briefly show the prior edit while the visible tiles
refine. Fit and zooms that show the whole photo still wait for a matching
picture when needed. Panning supersedes a waiting zoom.

## December 1, 2026 — Grade drag work and reuse (Batch 1, pending review)

Stationary bounded drags draw the visible pixels and a two-pixel compositor
guard on the existing 512-pixel grid. The padded target is unchanged, as are
the sampling neighbourhoods. Pan and settled renders still use the normal
padding. If navigation leaves the sharp patch, the viewer uses the covering
base while it refines, without mixing the patch with an older grade.

Global Clarity and packed Detail reuse the same base-grade identity. Film
edits after Detail leave both caches warm when their input and coverage
match. Sharpen Radius changes the packed bands, not the Clarity base map.
Local cache identities are unchanged. MacBook Neo timings and remaining
release checks are in the [performance table](../../technical/performance-table.md).

## November 30: HSL scratch follows the active view

The renderer only keeps the current Grade picture's Global HSL working set.
Returning to Fit replaces zoom scratch, rather than adding another residency.
Parked and released canvases no longer retain selection data. Same-size edits
can reuse the active allocation, including Direct selection results when its
inputs are unchanged. Idle scratch can be rebuilt after graphics or app
memory pressure. An encoder keeps an exclusive lease until it submits or
stops, and detaching the textures stays charged until the GPU is done.
The Direct and Tiled estimates now include the coarse grids as well.
Tiled Grade already shares prepared HSL coverage across its tiles and
Clarity reads when the existing working-set limit allows it. A warm atlas
can answer a smaller drag without shrinking, reselecting, or widening that
limit.

## November 30: visible Grade detail and Perspective Apply

Keep the mounted photo navigable while Perspective Apply prepares the exact
Denoise result. The retained draft is pending, never a completed Apply.
Clean Grain Fit reductions can resume completed strips after a zoom only
for the same source, geometry, controls and edit. Their partial textures
count against the existing cache allowance and cannot be displayed.

The viewer reports Ready only when the mounted Grade picture has the
requested detail across the visible area. A hidden sharp patch, a stale
grade or a pan onto unrefined tiles cannot borrow Ready from an accepted
render. Idle recovery asks for missing detail without toggling a control.
See the performance table for the same-Mac replay and the Fit time still open.

HSL's guided selection and spatial Feather now share neighbouring samples
inside each GPU workgroup instead of rereading them for every pixel. Feather
uses the same Gaussian reach and normalized coefficients, computes its
kernel once per dispatch, and skips Grow/Shrink and inactive lanes when it
can. There is no new rendering approximation or retained selection texture.
Exact 74–100% drag frames now arrive on the minimum Mac with the heavy test
grade. The under-three-second settle target remains open because the same
selection is still built separately for every Clarity chunk and output tile.

## November 30: panning while the picture behind catches up (superseded December 1)

After an edit at 70% and above, a pan can expose an area that still shows the
previous edit. Steve initially chose a short freeze rather than show the two
edits together, and to make the modules faster first, since that is the cause.
This held a pan for at most 200 ms once per edit. Steve removed the hold on
December 1. Pans no longer wait for the previous edit to be replaced.

## November 30: Peak Fit measures the denoised picture

Peak Fit's preview anchor comes from native patches of the brightest areas.
With Denoise and Detail both on, the patches' margins exceeded the fixed
measurement budget, nothing was measured and the too-high source-peak guess
darkened the preview's highlights. The brightest patches that fit the same
budget are now measured. Grain is applied in those patches from any view size;
before, a measurement made at Fit read the photo without Denoise. Simple
(Standard) Denoise still measures without Denoise from a Fit view, because its
noise model belongs to one size.

## November 30: middle zooms prepared with Fit

> Historical route. See the [current zoom review](#december-21--cold-zoom-and-film-look-review)
> for the display grid and large-source exception.

In this trial, the Fit pass also filled the middle-zoom
sizes (25%, 35% and 45% on the minimum Mac), prioritized by the real zoom
policy at 35%, 45% and 68% first on the same canonical `nativeEdge / 2^(step/2)`
step table. At the time, native tiles and reduced pictures shared one Denoise
cache allowance and displaced each other. The December 1 change separates
their local limits while retaining the shared memory ceilings. An interrupted
Fit resumes without prebuilding the middle levels. The reduced cache holds up to five sizes instead of three; its byte limit
is unchanged. Strips now stay inside one row of reconstruction tiles. Measured
pictures match a level built by its own zoom within 1 of 255.

Straightened and Perspective source tiles no longer rescan the photo's range
each time, and the reduced-level overshoot bound is computed once per tile.
The whole-frame working textures behind a peak measurement's Clarity map are
released as soon as the map is copied.

## November 26: frontend review validation

588 targeted Node checks pass across 56 GPU, scheduling, controls, mask,
geometry, Denoise, Film and scope test files. The PC shared HSL GPU/CPU oracle
passes all 35 whole/tile/reduced-scale cases, zero tile seams, Global/Local
equality, preparation reuse and invalidation, with no WebGPU validation errors.
The oracle now retires buffers immediately after submission and removes its
disposable profile. It ran through the native Electron wrapper and shared lock
at 2560x1440; Steve's running app stayed open. No shader arithmetic, tolerance,
budget or successful image result was changed. No end-to-end speedup is claimed.
The full suites and protected Vignette, Match SDR and delivery-finishing work
remain owned by their other reviewers.

## November 26: partial GPU allocation cleanup

HSL scratch growth and scope-resource creation now destroy any resources
already created if a later allocation throws. A failed scope allocation also
removes its empty pool. Forced mid-allocation regressions check both paths;
working-set sizes, successful allocation order and shaders are unchanged.

## November 26: Tone diagnostic device recovery

Tone clipping diagnostics discard the old engine when the Grade renderer's
WebGPU device changes. A failure on the old device no longer suppresses
preparation on its replacement. Pointer/animation-loop regression coverage
checks the replacement while keeping the same photo, lane and control.
The diagnostic shader and finished image are unchanged.

## November 26: unused helpers and stale planning comments

Removed the uncalled in-flight-promise accessor and HSL byte-summing method
(confirmed against frontend, tests, tools and docs). Delivery now reads its job
size directly instead of optionally calling a geometry helper that does not
exist and always fell back to that same size. Viewport/tile comments describe
the shipped region route; Auto-budget comments name the existing calibration.

## November 26: explicit HSL parameter-buffer retirement

HSL selection parameter buffers now join the existing retired-resource list.
They stay alive through command encoding and are explicitly destroyed after
submission or abandonment, including the tiled-render cleanup path. Previously
only outgrown textures used that cleanup; buffers depended on garbage collection.
No shader, selection arithmetic, cache cap or image output changes.

## November 26: presentation setup recovery

A throwing staleness check or canvas-resize callback releases the canvas gate
before propagating its error. Later pictures can acquire the same gate rather
than waiting forever. Callback-failure regression tests cover both boundaries;
successful serialization and stale-frame refusal are unchanged.

## November 27: Scopes readout and graph alignment

Histogram, Waveform and Vectorscope show Peak (preview or estimate), Brightest
1% (P99) and Median brightness. HDR also shows the share above the project
reference white and the share above the current display's reported peak. Show
the reported number directly, use 1,000 nits when unavailable, and update it
when the window changes displays. The current Windows display is matched to
native telemetry by its physical bounds. These are analysis readings, not
delivery or compression targets.

Each row has a plain-language tooltip and fits on one line without scrolling at
the minimum dock height. Plots start at the Scopes title's left edge. Waveform
axis labels sit to the right to keep the plot aligned without hiding its scale.

## November 26: scope encoding failure cleanup

Scope encoding now releases its busy pool slot and active-scope count when
buffer writes or command setup throw before readback begins. The readback and
encoding failure paths share the same cleanup. A forced device-error regression
checks recovery without changing the scope shader or successful analysis.

## November 26: mask batch failure cleanup

A failed mask batch aborts sibling requests and waits for all workers to unwind
before returning the error. This keeps the caller's shared scene-mask pin alive
through body-reader and GPU cleanup. The mask coordinator regression tests
cover delayed sibling cleanup and preservation of the original failure.
No shader, output, concurrency cap or memory allowance changes.

## November 16: measured stage costs and exact scope cleanup

The follow-up records named GPU completion-path increments, CPU profiling,
source transport, scope readback/unpack, histogram build/draw, per-run memory
and machine load. One-sample Film finish still takes ~22 ms per live Fit
picture; cold source preparation can cost seconds, and CPU scope analysis
adds 14–89 ms per build. Display-paced inputs still yield ~18 fps. See the
[performance table](../../technical/performance-table.md) for overlapping-stage
limitations, seven-pair draft-grain comparison and unimplemented priorities.

CPU histogram/waveform analysis now reuses four double-precision scratch
values within each call rather than allocating arrays and callbacks for each
sample. Arithmetic, sampling, statistics, bounds and full output values are
unchanged; no persistent cache or budget grows. The same actual scope buffer
measures 29.85→16.35 ms over nine alternating pairs, with exact payload equality.
This removes CPU stalls, not the GPU/source bottleneck; no end-to-end gain is
claimed. No shader, settled image, Proof or export implementation changes.

## November 16: stale zoom work and busy-frame recovery

DSC01287.ARW on the minimum Mac reproduces real multi-second zoom waits.
A new zoom now retires the prior scale's coordinator work immediately; panning
cancels running/pending catch-up. Deferred catch-up validates its scale and has
background priority. Its existing four-tile batches wait for device completion,
so a new action can stop offscreen work before the whole native frame is queued.
Idle catch-up and its exact tile/render maths remain. No shader, tile size,
quality, cache share or memory allowance changes; delivery/Proof/measurement
submission policy is unchanged.

The recovery watchdog also waits for scheduler frames queued or waiting on their
GPU fence. Previously it could restart a valid long render repeatedly. GPU
scopes defer while the first GPU picture is preparing and cancel older CPU
scopes when they take over; cancelling CPU work cannot mark a pending GPU
scope fresh. CPU-only settings, GPU failure fallback and Proof retain CPU scopes.

Neo / A18 Pro / 8 GB / 1408×794, saved Ektar/grain/halation/Tamron grade:
controlled zoom during catch-up drops median first refined picture 2.174→.502 s,
final viewport 2.639→.883 s (three pairs, same finished crop bytes). One repeated
4K adjustment drops 23.840→1.666 s after watchdog repair; ordinary warm 4K
remains ~1.7 s. Auto/Fit grain and Peak Fit settling remain costly, and 50%
cache returns are mixed. These are scoped gains, not general instant-preview
acceptance. Full conditions, limits and before/after records are in the
[performance table](../../technical/performance-table.md).

Final qualification on Neo / 1408×794, serial shared GPU lock: all 12 grain
GPU/CPU-export cases pass; tiled Film is byte-exact; the real tiled-admission
CPU-scope fallback, Retina zoom/settings and zoom-stall recovery drivers pass.
The latter converges a normal burst in .509 s without recovery, then restores
an intentionally orphaned native preview in 1.511 s with one watchdog re-arm.
The Retina harness now checks the existing one-source-pixel-per-display-pixel
contract, rather than assuming PC CSS pixels. No tolerance was relaxed.

Final fast suites: Node 1101 passed / one skipped; Python 3894 passed /
144 skipped / one existing xpass. Default 90-second plain-Electron Library:
9/9 requested viewport pictures, no errors or memory violations, independent
peak 2.367 GB; not whole-folder qualification. Sources/sidecars are hash-exact,
Steve's app was left open, and temporary half-size/synthetic inputs were
removed. Scratch finishes at 14.1 GB (under 100 GB). Evidence: performance table
and `codebase/output/stacked-raw-*.log`. No push, release or installer build.
Further approximation or a grain-cache budget change needs Steve's decision;
Steve should try the app after restarting before more responsiveness work.

## November 25: shared-memory admission in Grade

On unified memory, Grade checks for room before loading a source and
before allocating a render graph or swapping the presentation surface.
It reclaims unused inputs, drains submitted work and asks for a fresh
memory sample before refusing. A refusal does not clear the current
picture, and a settled edit or zoom can use a screen-sized CPU replacement.
Sharp and soft canvas backing images count once each while both are
live. Keeping the inputs for an already presented Denoise tile does not
allow the tile cache to grow beyond its existing share. See the
[memory policy](memory-and-caches.md#november-25-shared-memory-admission-for-grade-preview).

## November 21: correlated Grade Grain decisions

The desktop log includes the GPU configuration and the reason and memory
snapshot for Grade Grain refusals and retries. Grade cancels replaced work
without holding a failure against the source. Temporary failures can retry
once after recovery, including after device rebuild. Sticky source failures
go to the existing fallback. The timeline links preparation and the accepted
route to the originating Grade action.
[Diagnostic log and reason codes](../../technical/logging.md)
## November 21: unified memory and narrower Grain calibration scratch

Grade Grain checks whole-app headroom on Apple Silicon in addition to the
existing graphics budget. Background pressure queues reclaim until renders
and scopes finish. A live reservation can release an unused source proxy
while its own source and the visible picture stay resident.

Grain calibration stores its single-channel variance in `r32float` when the
device can compile that storage pipeline. It keeps float32 values and the
same arithmetic, saving 12 bytes per calibration scratch pixel. Resolve
scratch that is reused for multi-channel work retains its existing formats.

## November 21: bounded native work for Grade Grain

Fine and Clean Grain use a single haloed calibration rectangle at a time.
The 512-pixel row cores split at the existing 512-pixel tile boundaries.
The planner uses the device texture limit, storage binding limit and
readback-buffer limit and reduces the partial sums in their original order.
Fit processes output row and column bands when the full-width native strip
is too wide for the working texture or a single source-tile request. Its
Lanczos and local range windows remain anchored to the full image. Only the
reduced Fit picture stays on the GPU for later presentation.

Each upload keeps the existing two-slot Grade strip ring. Individual
source-tile requests fit the endpoint's rectangle limits and the device's
staging capacity. Native Clean Grain tiles include the original wavelet and
Small or Large colour margins. Micro Grain checks its Bayer endpoint, padded
storage, dispatch and texture limits before sharing bands. The existing
resident-source delivery size gate still applies. The
[Windows PC measurements](../../technical/performance-table.md#november-21--large-photo-grain-in-grade)
record route and memory at 2 GiB. The merged GPU and logging paths also
passed with Clean Small at Fit and 110%, and with Bayer Micro Grain at 110%.
Finished HDR/SDR comparison and the large Micro Fit check are pending.

## November 15: CPU preview diagnostics and grain cancellation

Grade CPU preview requests now write `grade_preview_cpu` to the existing backend
log, with source path, HDR/SDR lane, requested long edge and source-proportional
width/height, plus the browser's reason. Reasons distinguish an explicit CPU
setting, unavailable GPU (with renderer detail), a photo disabled by the existing
failure policy, unsupported locals, and the renderer's refusal/validation/budget
reason. No route eligibility, GPU retry rule, shader or tolerance changed.

Leaving Grade, changing lane or retiring a session aborts preview and instrument
requests and drops queued scopes. CPU previews now watch disconnects just as
instruments already do. Cancellation reaches grain between reduced-preview
samples, layers, field preparation stages and splat bands. The shared CPU pool
starts queued foreground work before scopes and carries cancellation/priority
into its workers. Already running NumPy calls finish their current operation.

One existing 128-row grain chunk owns grain scratch at a time across requests;
visible preview work takes precedence, and scopes abandon grain when a visible
preview is waiting. Grain no longer fills the shared CPU pool with simultaneous
large fields. This bounds overlapping grain allocations without changing the
RAM setting; it is not a guarantee that the entire app stays below 4 GB. Seeds,
chunk boundaries, all 4?16 preview samples and image maths are unchanged. Exact
regression fixtures were generated from `88775059` before these changes: both
lanes, both film types, native/2x2/4x4 sampling, and multiple row chunks.

The November 15 DSC07752.ARW incident still needs Steve's reproduction with
these diagnostics. RAW plus grain is supported on the GPU; the evidence proves
that grain made the CPU fallback expensive, not why that fallback was chosen.
The likely trigger is renderer refusal/failure or GPU eligibility state during
the lane switch; no unsupported-grain rule was found. Grain speed optimisation
remains separate Film Look open work 6.

Validation on the Windows PC (2560x1440), November 15: Node fast suite
995 passed / 1 skipped; Python fast suite 3543 passed / 43 skipped, with the
known unrelated `test_js_python_settings_agree` Windows path-separator failure.
The final CPU cancellation/priority/exact-pixel group passes 11 tests; browser
cancellation/reason tests pass. `grain-parity.js` passes all 12 cases and
`tiled-film-parity.js` passes, serially through the shared GPU lock. The first
app launch was blocked by a temporary syntax error in concurrent Library work;
backend import passed before the successful checks. No tolerance changed.
Logs: `codebase/output/grain-node-fast-final.log`, `grain-python-fast.log`,
`grain-behaviour-final.log`, `grain-gpu-parity.log`, `grain-gpu-tiled.log`.
Scratch output remains 46.2 GB. Steve's running app was left open; restart it
before reproducing so its backend and browser load these changes.

## November 14: Mac tiled scope harness correction

The unchanged base `87b91385` renders the admission-fallback fixture completely
and accepts the correct generation on the Mac. The failure was the driver's
hard-coded two-submission assertion, not a partially presented image: six
512-pixel tiles, batches of four, and a final presentation need three
submissions. The assertion now checks the batch-derived submission count,
complete processed area, non-cancellation and matching accepted/presentable
generations. It still exercises the real low-budget planner and requires
Tiled/WebGPU, no stale Direct scope texture, no GPU scope attempt, and a
fresh CPU scope. The final Mac check passes all of these. No renderer,
scheduler, batch size, memory budget or output changed.

This is a portable harness assumption, not proof of a Metal atomicity defect.
It can fail on a PC with the same tile/batch geometry; current PC hardware was
not available. The old evidence used four tiles, and the two-submission pin
dates from October 3, before the current six-tile observation. The current
release known-failure list does not enumerate this failure.

The lens driver also cancels setup preview timers/follow-ups before its
explicit comparison frame, avoiding Fit-versus-requested-size captures on
the smaller Mac window. Stable lens captures still miss the unchanged byte
gate; see the [Film Look follow-up](film-look.md). No shared shader or
export/delivery code was edited. The standalone Film panel helper passed on
unchanged base and final code. The subsequent release run identified the
combined-helper cause: the presets helper changed the collapsed class without
updating the disclosure button state. It now opens the real disclosure button;
the complete character/presets/panel UI follow-up passes. The separate extreme
HDR numerical case still fails on current code and v0.9.2.

MacBook Neo, Apple A18 Pro, 8 GB, 1408x794-point window setting; all GPU checks are serial
through `tools/gpu-run-lock.py`. Evidence:
`codebase/output/macparity-base-scope.log` and
`codebase/output/macparity-final-scope.log`.

The default 90-second plain-Electron Library smoke also ran on this final
test-only change: six of 33 pictures, incomplete-coverage failure, no memory
or responsiveness-limit violation. This matches the previously recorded Mac
stall class, not a demonstrated regression from these driver changes; it was
not investigated or rerun. Evidence:
`codebase/output/quick-library-check/macparity/report.json`.

## November 13–14: P1-C Library GPU recovery safety

Library development now permits at most one device-loss recovery for the same
work, then selects the CPU. The count survives requeue, reservation cancellation
and a loss before work registration; a lost device is counted once, not again
when its operation throws. The temporary budget clears only after development
and native handoff both succeed. Pixel rejection still goes straight to the
CPU even when device loss, reservation cancellation or an allocation error
arrives at the same time.

The session failure key now includes source identity, the existing backend
`PictureErrors` source/settings revision, source-quality identity, complete RAW
import settings, repair context and requested output sizes. Canonical object
and size ordering prevents equivalent work from bypassing a remembered
rejection. Changed sources/settings get their own opportunity; unchanged
permanent failures do not resubmit. This reuses the existing revision owner,
not a second persistent failure store; its explicit retry behaviour is unchanged.

Checks: behavioural regressions cover permanent rejection, changed settings,
the device-loss callback, admission cancellation, pre-registration loss,
native-handoff loss and successful recovery. The backend metadata check passes.
Real MacBook Neo GPU injection (`library-gpu-recovery.js`, shared lock,
1408x794 points) passes: permanent OOM makes one GPU attempt, two device losses
make two attempts total, both photos finish on the CPU, reservations clear and
no broken-photo record remains. No agreed limit was relaxed.
Logs: `codebase/output/p1c-library-recovery.log`,
`codebase/output/p1c-node-suite.log`, `codebase/output/p1c-python-suite.log`.

The default 90-second plain-Electron Library check runs without app errors
or memory-limit violations, but shows only 2/33 photos (first at 0.5 s; ten
never). No scene development completes, so this is not a Library progress
acceptance pass. The existing mixed-folder admission stall remains outside
this safety fix; no extra timing run or budget change was made. Evidence:
`codebase/output/quick-library-check/p1c-gpu-safety/report.json`.

The additional `library-temporary-recovery.js --invalid-input` real-app check
also stalled without a completed scenario; it was deliberately stopped after
about seven minutes, not rerun. Sidecar/cache cleanup completed. Its end-to-end
input-rejection-to-CPU scenario remains unqualified; see the Grade module and
`codebase/output/p1c-edge-cpu-fallback.log`.

Remaining, outside P1-C: narrow Grade's broad out-of-memory/timeout temporary
classification (proposal 3.10). PC hardware confirmation is still needed.

## November 11: backend preview recovery and SDR noise identity

A failed source-proxy resize now releases the pending render, so the next
preview or scope request can retry instead of waiting indefinitely. Reduced
SDR noise measurements distinguish the authored SDR base from the scene
source; switching that choice no longer reuses the other picture's noise
model. Successful export/Proof rendering and files are unchanged. Regression
checks compare recovered preview pixels/scopes and cached noise models with
fresh results.

## December 14 · Navigate after import

Steve approved resuming a waiting Navigate thumbnail when its own upload
finishes. The final preview and scopes can both settle before the upload
flag clears. Recheck the existing request against the current photo,
rendition, visibility and accepted picture. A superseded upload cannot
clear the next upload's flag or release its request.

## November 8: movable Navigate window

The Navigate window can be moved by dragging the solid top strip, marked
with two grip lines. Dragging the picture still pans the photo. Placement
lasts for the app session across photos, zoom and visibility changes; resizing
the viewer keeps the window inside its bounds. It starts at bottom-right on
app launch. No saved project or rendered output changes.

Validation: 847 JavaScript checks passed; Python had 3,084 passes and three
skips, with unrelated memory-poll timeout and existing Library cached-scene
failures. `view-tools-interaction.js` passed the new title drag, no-photo-pan,
hide/show, moved-thumbnail pan and viewer-boundary assertions before its
unrelated hidden Local Adjustments bypass button timeout. Local report:
`codebase/output/navigator-view-check.log`. The default Library check repeated
its existing drawing-gap failure (recorded in the performance table).

## 1. Purpose

Show the graded photo in true HDR, instantly, at any zoom, on the graphics
card, with scopes that can be trusted. The same GPU renderer is to become
the delivery renderer for export, Proof and Library pictures (see
[export-and-proof](export-and-proof.md)).

## 2. Principles (October 1, updated October 18, 2026)

1. **While editing, work is bounded by what is on screen.** Whole-image,
   full-resolution work happens at export and in Proof.
2. **Interactive work runs on the GPU.**
3. **Rigour goes where HDR matters.** Peak and highlight handling keep the
   tightest limits. Masks and tone only need to be perceptually identical.
4. **Cost per added local adjustment stays small and predictable.** More
   locals may cost speed, but there is never a cliff.
5. **No visible seams** when zooming, crossing a zoom threshold or panning.
6. **GPU and CPU agree within agreed tolerances,** not pixel for pixel. Since
   October 18, CPU export is no longer the exact reference (GPU first).

## 3. Decisions

| Decision | Date |
| --- | --- |
| Only the 60 measured lens cases and SDR Velvia physical chain replace the byte-mean gate with fixed perceptual caps shared by PC and Mac. Lens HDR-editing-lane mean ≤ 0.161, p99.9 ≤ 1.155; lens SDR mean ≤ 0.248, p99.9 ≤ 1.202; SDR Velvia physical chain mean ≤ 0.125, p99.9 ≤ 1.065. Three-repeat worst + 0.005 mean / + 0.020 p99.9, rounded upward to 0.001; 68 strictly passing lens cases, two-level byte p99.9 and structural/coverage checks stay strict. Both editing lanes here are SDR presentations (ΔE 2000); true HDR ΔE ITP and delivery ceilings are unchanged. See Film Look for measurements. | Steve, 2026-11-14 |
| Viewport-bounded preview: masks independent of resolution, small preview-against-export differences accepted, interactive work on the GPU. | Steve, 2026-10-01 |
| Stage tolerances (for example a painted-mask feather may differ by 2 of 255 levels) stay in force. Whole-image perceptual limits (ΔE 2000 / ΔE ITP, mean < 1.0, p99.9 ≤ 3.0) apply on top for delivery. | 2026-10-01, 2026-10-18 |
| GPU first for everything, including export. Superseded November 2 (next row). | Steve, 2026-10-18 |
| Speed where it is felt; the GPU where it pays: measure the whole wait first; a new GPU route needs about 50% or more off a noticeable wait, or a job the CPU can't do acceptably. Existing GPU routes (this preview, Library, delivery) stay. Master PRD philosophy 3. | Steve, 2026-11-02 |
| GPU failure rule: each GPU route makes one attempt, then uses its CPU fallback. A second GPU try only for a temporary failure outside the work (preemption, memory held by other work, device lost or renderer restarting, contention timeout). A result that fails a validity or range check, a compile or validation error, a job too large for the card, or no GPU goes straight to the CPU. Master PRD philosophy 3, "When a GPU attempt fails". | Steve, 2026-11-06 |
| Responsiveness is judged first by Steve using the app. A timing outside its tolerance that can't be explained is reported, and Steve tries the app before a test run is spent on it. | Steve, 2026-10 |

## 4. Current state (October 18, 2026)

**Built:** WebGPU renderer for the whole look (film stock, grain,
halation, Denoise, local adjustments and masks, geometry, lens), tiled
full-resolution rendering, viewport-bounded tiers with native zoom, GPU
scopes and navigation, GPU Match candidates, GPU memory budget (see
[memory-and-caches](memory-and-caches.md) for how VRAM and RAM budgets fit
together), device-loss
recovery, CPU fallback paths, preview-against-export comparison tools and
parity checks per stage.

SDR B&W anchor repair (October 21, 2026): hue-selective B&W now measures
its automatic maximum anchor on the existing bounded 1600-edge real-image
proxy. The packed peak-candidate atlas has unrelated neighbours and cannot
supply B&W's colour guide. Images within that edge use their native pixels;
larger images retain bounded editing measurement rather than a full-source
scan. The B&W parity check identifies the actual source working space and
compares GPU preview with CPU fallback preview. Its limits are unchanged.

**Open**

- PERF-04: background settle work at Full is cheap to feel but expensive to
  run. Suppressed at explicit Full in single view; auto tiers and compare
  keep the old behaviour by design.
- Optional full-resolution settle and faster refinement ("preview
  settling"). Not started.
- Linux: presentation-only dithering for HDR gradients (banding). Not built.
- Crop and Rotate may cost more speed than they should (11f). Not measured.
- REFWHITE-01: reference white on a file with its own HDR brightness.
  Behaviour unchanged.
- Known failures recorded in [known limitations](../../known-limitations.md):
  Black & White Direct/Tiled mismatch, uncompressed extreme HDR on
  Neutral, and the CF-SPEED, CF-DRIFT, CF-ROUTE and P3 rows marked "Later".

**GPU failure rule in preview (November 6, 2026, built).** The preview
failure policy (`render-failure.js`, `preview-pipeline.js`) makes at most one
GPU retry, only for a temporary cause: a timeout or network failure, out of
memory (other work may hold it) or a lost device. The frame stays on screen
during that retry. Card limits (too large for the adapter), validation,
unsupported graphs and unknown errors are not retried: that render uses the
CPU picture. Repeated validation failure (three in a row) now stops the GPU
only for that photo's Grade session instead of for the whole app. This is the
one place the rule's "already failed this session, go to the CPU" is not
applied at the first failure: the CPU preview is slow and refuses some graphs
(local adjustments, spatial film), so one failure does not switch a whole
photo to it. Initialization failure still disables the GPU everywhere.

**Whole-frame source memory refusal (November 26, 2026).** If the backend
cannot prepare the GPU source within available working memory, Grade tries
the CPU preview. If that preview also fails, the viewer shows Unavailable
with the reason and keeps any last valid picture. An obsolete request still
yields to the newer preview without showing an error.

**Native zoom after a straighten (November 26, 2026).** Grade needs the
geometry map's dimensions before it can fetch tiles. Ordinary maps sample at
most 49 coordinates, but the full-preview memory check could refuse them and
send the viewer down a whole-frame path it also could not afford. The check
now applies only to exact quarter turns made by combining the roll controls,
which allocate full-frame coordinate ramps. Image memory limits and rendered
pixels are unchanged. The overnight timeouts had no trace, but both live Mac
reproductions now finish with tiles. The driver reports the unmet condition
after a two-minute wait and has a six-minute attempt cap of its own.

## December 20, 2026 — Grade navigation and closed Scopes

Use the [continuous replay](../../technical/v1/scorecard.md#neo-grading-replay--v1-114)
for V1-115 and V1-116. Track first movement, the current grade, sharp
coverage and background completion separately. The collapsed panel can
still request a whole-picture graph after the image is sharp. Check both
settled and refinement work, the system reserve and fresh graph data on
reopen. The peak experiment is confined to the test window. The
[normal app run](../../technical/performance-table.md#december-20-2026--heavy-grade-navigation-on-the-neo)
failed the reserve check.

## 5. Open work, in order

1. **Completed; stale entry reconciled November 13:** export, Proof and
   Library pictures share the hidden GPU delivery renderer. Verified
   `desktop/main.js` creates the hidden `gpu-delivery.html` window; delivery
   implementation and qualification are recorded in Export and Proof.
2. Measure Crop and Rotate cost if Steve finds them slow.
3. **V1-031 · Slider feedback and SDR flicker.** Resume after the
   [security and token work](../../technical/briefs/v1-stabilization.md#v1-work-order).
   Keep the [December 21 acceptance](../../technical/v1/scorecard.md#december-21-neo-performance-pass)
   of warm zoom and Film Look. Recheck affected paths on the new Electron
   runtime. Preserve the [cold Fit evidence](denoise.md#december-21--unfinished-fit-work).
4. Linux HDR gradient dithering.
5. The "Later" performance rows, when Steve asks.
6. Narrow Grade's out-of-memory/timeout retry classification to established
   external contention; Library's P1-C recovery bound does not change it.
7. **Completed November 25:** Navigate and scopes recover after a
   refused zoom or auxiliary GPU request without waiting for native
   resolution. The scope peak remains labelled as a preview or estimate.
8. **Completed December 1:** a normal 70%+ visit no longer evicts the middle
   zooms. Genuine memory pressure can still reclaim them. The heavy-grade
   check reached 2.0 and 2.3 Exposure pictures/s at 80% and 100% on the MacBook
   Neo. Further native drag speed work remains open.

## 6. Detail and history

- Viewport-bounded design, tolerance policy and phase records:
  [Viewport_Bounded_GPU_Preview_PRD](../archive/Viewport_Bounded_GPU_Preview_PRD_2026-10-01.md)
  (section 15 lists everything deferred at the end of phase 3, and 16.22
  the phase 4 carry-overs)
- Earlier performance sprints: [GPU_Performance_Review](../archive/GPU_Performance_Review_Sprint_PRD_2026-09-29.md),
  [Viewport_ROI_Preview_Performance](../archive/Viewport_ROI_Preview_Performance_Sprint_PRD_2026-09-22.md),
  [Preview_Responsiveness_Tuning](../archive/Preview_Responsiveness_Tuning_Sprint_PRD_2026-09-25.md),
  [Stable_Exact_Full_Preview](../archive/Stable_Exact_Full_Preview_Sprint_PRD_2026-09-19.md),
  [Interactive_Preview_and_Scopes_Performance](../archive/Interactive_Preview_and_Scopes_Performance_Sprint_PRD.md),
  [Electron_Preview_Correctness](../archive/Electron_Preview_Correctness_Sprint.md)
- Full-tier deferred work (PERF-03 to PERF-07): [HDR_Finisher_PRD_v1.2 section 11b](../archive/HDR_Finisher_PRD_v1.2.md)
- Technical: [architecture, preview scheduling](../../technical/architecture.md),
  [highlight compression](../../technical/highlight-compression.md)

## November 6: graph frame polish

Histogram/waveform traces clip to their plotting frame; vectorscope density
clips to its circle. Curves and Exposure Bands clip their traces and share a
neutral device-pixel-aligned frame. Grid coordinates align to device pixels;
scales, samples, readings and label positions are unchanged. No image-render
or GPU changes. Grouped fast checks and graph review captures cover this UI.


The same November 6 frame/clip rule also covers both highlight-compression
charts, whose canvases now redraw at display resolution on resize. Their
transfer functions and values are unchanged.


Review follow-up: canvas outer borders are removed so each plotted graph has
one frame. The scope visual uses an explicit shrinking grid column to avoid
its intrinsic canvas size widening the narrow dock.


The narrow-window check also found a fixed 200 px readings width extending
past the compact grid track. Readings now follow their allocated width.


## November 8: SDR scope peak agreement

The GPU settled peak now measures sRGB display signal in SDR, matching the
CPU scope and the histogram bins. The September scope upgrade (`17ae1dfd`)
changed the CPU/binning domain but left the GPU peak reduction in linear light;
automatic settled measurement exposed that mismatch. HDR measurement and
rendered/exported pixels are unchanged. `gpu-scope-parity` passes all modes,
including SDR Exposure Bands, against the unchanged 3% peak limit.

## November 10: component-sheet graph frames and marks

Built: Curves, Exposure Bands, Highlight Compression and histogram canvases
paint panel-colour label gutters and restrict viewer fill to the grid rectangle.
End-label gutters are widened where needed. Exposure Bands uses a neutral
zero line, orange influence wash, and the shared yellow 4-by-3 dashed limit.
Highlight Compression uses a neutral curve, faint solid identity and labelled
yellow target line for HDR and SDR. Only graph drawing changes; all processing,
export/Proof output, tolerances and limits remain unchanged. Four-theme UI
review passes; grouped validation is in Desktop and release.

### December 6: Tiled downstream Detail pass budget remains open

All six real Direct/Tiled pictures still match. The stressed edit uses 60
physical analysis passes with a limit of 24. A same-sampler compact fusion
matched its half-float reference but cost over seven times more device time
in the tested compact stage and did not address the remaining Sharpen passes.
Replacing the hardware sampler with explicit bilinear arithmetic changed
samples. No shader, memory allowance, cache or pass check was changed.
The separate 20-pass batching estimate adds about 24 MB of GPU scratch and
is not adopted. [Windows replay](../../technical/audits/2026-12-05-pc-phase6-triage.md#december-6-tiled-detail-fusion-trial).
