# HDR Finisher v1 candidate

[Handoff](../v1/status.md) · [Register](../v1/issues.jsonl) · [Performance](../v1/scorecard.md) · [Stabilisation archive](../archive/briefs/v1-stabilization-2026-12-18.md)

## V1 work order

Steve approved the [release priorities](../../product/PRD.md#6-release-priorities)
on December 22, 2026. The maintenance audit (V1-121) is complete. Its
recommendations below now have an order in the [live handoff](../v1/status.md).
The December 18 private installer and December 21 performance pass remain
comparison evidence. Neither qualifies a new runtime.

1. **Stability · V1-122 through V1-125.** Start with Electron. Then address
   image decoding, Python tooling and residual advisories in that order.
   Use the [dependency review](#dependency-review) as a dated inventory.
   Check current upstream support and fixes before choosing versions.
   Isolate changes so failures can be attributed to one upgrade. Compare
   the installed and packaged libraries, including the offline Flatpak
   sources. Record outstanding platform checks for V1-051.
2. **Design · V1-126.** [Verified on the Neo](#december-22--v1-126-design-tokens).
   Preserve all themes, display scales and control states.
   The [Grade requirements](../../product/modules/grade.md#december-22--design-token-review)
   cover approval and checks.
3. **Performance and memory.** Resume the open [scorecard](../v1/scorecard.md)
   cases on the updated stack. Keep the original pressure events and
   unresolved [Windows follow-ups](../pc-followups.md). Compare like
   machines and settings. Recheck affected baselines after Chromium changes.
4. **Review and freeze.** Include the pending visual reviews in Steve’s
   [single hands-on pass](#one-physical-pass-for-steve). Record the result
   against each existing issue and resolve findings. Under V1-127, freeze
   the feature set and dependencies at a specific commit. Name the 1.0
   writer so V1-040 can capture redistributable projects, sidecars,
   presets and expected renders.
5. **Qualification · V1-050 and V1-051.** Follow the
   [qualification sequence](#qualification-sequence) on the frozen candidate.
   If code or dependencies change, identify the new build and repeat the
   affected checks. Keep evidence tied to the build actually tested.
6. **Publication preparation · V1-052.** Finalise the guide, release notes,
   limitations, README, screenshots and proposed GitHub metadata after
   qualification. Obtain Steve’s release decision and separate permission
   for external actions. Existing build, testing and publication rules
   in [AGENTS.md](../../../AGENTS.md) still apply.

**First after release.** Start [v1.1 Grade performance](v1-1-grade-performance.md)
from the qualified v1 build. General package updates and broad changes to RAW, colour
science and native codecs wait for v1.1 or later. Keep the
[architecture project](../code-map.md#after-v1) separate. Compare each
change against v1 before proceeding to the next one.

## December 23 · Mac review build and Windows handoff

The coordinator tested `e7ea491f` on the Neo. The [unpacked arm64
app](../../../codebase/output/v1-neo-dec23/local/mac-arm64/) is for the
[single review](#one-physical-pass-for-steve). The embedded revision,
signature and 61 media checks passed. All [74 desktop tests](../../../codebase/output/v1-neo-dec23/desktop.log)
and the [packaged smoke check](../../../codebase/output/v1-neo-dec23/smoke.log)
passed. Smoke used GPU disabled and skipped three layouts above the
851-point window limit. See the [Windows list](../pc-followups.md#december-23--windows-handoff-before-the-freeze).
The grouped fast suites below cover the same application code.
[Maintenance](../../../codebase/output/v1-neo-dec23/maintenance.log) passed.

[Library and Bloom results](../performance-table.md#december-23-2026--neo-library-and-delivery-before-handoff)
reopen V1-099 and V1-103. Real pressure breached reserve at 100%.
V1-119 also missed one AVIF on scroll. Preserve V1-083, V1-118 and
V1-120 for their own scenarios. Before freeze resolve these six memory
checks, the 13 hands-on checks and Windows findings. Keep the five
freeze and release tasks separate. No memory, image or timing guard
changed. This is a local review build and has no release approval.

## December 23 · V1-115 warning check deferred

Steve removed the wait for a natural macOS warning from v1. The
coordinator checked the [three runs](../performance-table.md#december-23-2026--smaller-native-clean-grain-uploads-on-the-neo)
with smaller uploads. Each passed all 19 steps with normal pressure
throughout. The remaining observation is a P2 [v1.1 follow-up](v1-1-grade-performance.md#start-here).
The earlier P1 incident at 1.164 GB remains on record. Recovery under
warning is unverified. Keep every limit and investigate any new breach.
V1-083, V1-118, V1-119 and V1-120 retain their own requirements.
The coordinator checked the remaining IDs against `942ea86b` and
prepared the [Windows handoff](../pc-followups.md#december-23--windows-handoff-before-the-freeze)
and [single review](#one-physical-pass-for-steve). [Node](../../../codebase/output/v115-decision.xB39Lj/node.log)
passed 2,042 with one skip. [Python](../../../codebase/output/v115-decision.xB39Lj/python.log)
passed 5,718 parallel and 54 serial with 117 skips and the existing
Starlette warning. Inventory, catalogue and maintenance passed.
The register change has no GPU path.

## December 23 · V1-115 smaller Film uploads

The coordinator used `1b5a3e75` on the Neo. [Native Grade](../performance-table.md#december-23-2026--smaller-native-clean-grain-uploads-on-the-neo)
now omits unused outer tiles from the RAW upload for a separate Film
pass. A different plan must prove coverage or obtain the wider source.
[147 focused checks](../../../codebase/output/neo-pass/v115/planning.log)
passed. The first fixture expected Show Noise and Scopes to round to
native cores. Corrected it to check their original unsnapped margins.

The [trial, final capture and standard replay](../../../codebase/output/neo-pass/v115/)
passed under normal pressure. Keep all earlier warning failures.
Steve subsequently deferred the warning check above. Check the
Texture response with Bloom during the consolidated hands-on pass.
[Node](../../../codebase/output/neo-pass/v115/source-fast/node.log)
passed 2,042 with one skip. [Python](../../../codebase/output/neo-pass/v115/source-fast/python.log)
passed 5,718 parallel and 54 serial with 117 skips and the existing
Starlette warning. Refreshed the inventory and test catalogue.
[Maintenance](../../../codebase/output/neo-pass/v115/source-fast/maintenance.log) passed.

## December 23 · V1-115 Clean Grain on the Neo

The coordinator [replayed the 19-step edit](../performance-table.md#december-23-2026--clean-grain-native-zoom-and-the-neo-reserve)
on `25a44985` and with earlier Fit buffer release. The compact native
viewer keeps the finished Fit texture and all prepared zoom inputs.
[Focused tests](../../../codebase/output/neo-pass/v115/focused.log)
passed 134, including the return after a failed scratch allocation.
[Separate comparisons](../../../codebase/output/neo-pass/v115/reduced/check.log)
matched every measured peak and native image. The first comparison
script assumed every pan had a slider release. Use the gesture start
for pan-only rows.

Keep V1-115 open. The standard run caught a warning on first zoom,
the revised one on first pan. Both lows preceded actual reclamation.
No scope graph was dispatched. At the revised instrumented pan warning
staging occupied 1.2 MB. GPU source proxies, denoise tiles and the
drawing workspace still occupied about 114, 185 and 119 MB. Preserve
the prepared tiles, zoom responsiveness and the 2 GB reserve.

Separate [peak and lane](../../../codebase/output/neo-pass/v115/peak.log)
and [region overlay](../../../codebase/output/neo-pass/v115/region.log)
checks passed after preview replacement, reopening Scopes, switching
to SDR and using Shift+R. These were normal-pressure fixture checks.
[Node](../../../codebase/output/neo-pass/v115/fast/node.log) passed
2,039 with one skip. [Python](../../../codebase/output/neo-pass/v115/fast/python.log)
passed 5,718 parallel and 54 serial with 117 skips and the existing
Starlette warning. Updated the inventory and catalogue. Maintenance passed.

## December 23 · V1-083 default RAW export and Proof

The coordinator checked `5b928387` on the 8 GB Neo. [All 20 files and
both independent Proofs](../performance-table.md#december-23-2026--default-raw-queue-and-proof-on-the-neo) matched.
[Pair and queue logs](../../../codebase/output/neo-pass/v083/) cover the
approved automatic CPU strips. No application or limit changes. The
worker at the end of lens correction on photo 15 was smaller. The
first Sony's encoder memory remained close to the earlier failure.
Neither run encountered a warning. Keep V1-083 blocked until a natural
warning during default RAW export or Proof. Match the two host readings
and process charges to the worker stage. Keep the earlier failures.

[Node](../../../codebase/output/neo-pass/v083/fast/node.log) passed
2,038 with one skip. [Python](../../../codebase/output/neo-pass/v083/fast/python.log)
passed 5,718 parallel and 54 serial with 117 skips and the existing
Starlette warning. Inventory unchanged. Maintenance passed.

## December 22 · Performance checks on the updated runtime

Neo coordinator on `5ea9668f`. [V1-031](../performance-table.md#december-22-2026--grade-feedback-and-sdr-zoom-on-electron-45)
covered 24 release-recipe gestures and the reported Deep Clean SDR zoom.
The zoom driver now uses the same 1 MiB inspector limits as the other
Grade probes. Both fault calibrations still ran. All three replays
crossed the reserve. Keep the memory work with V1-115 and V1-120.
Bring the remaining physical checks to the [single pass](#one-physical-pass-for-steve).

[V1-033 and V1-118](../performance-table.md#december-22-2026--resized-sony-sdr-transfer-on-electron-45)
reproduced the SDR source refusal with the hidden recorder disabled.
The host guard refused before the transfer. Check room between lanes
as well as the previous end-of-upload low. Preserve the refusal when
there is insufficient room and keep all confirmation and output checks.

[Node](../../../codebase/output/neo-pass/v1031-dec22/fast/node.log)
passed 2,032 with one skip.
[Python](../../../codebase/output/neo-pass/v1031-dec22/fast/python.log)
passed 5,701 parallel and 54 serial with 117 skips and the existing
Starlette warning. Inventory and maintenance passed.

### V1-118 · Resized delivery wait

Steve approved up to two seconds for the resized SDR stream after HDR.
The [Neo replay](../performance-table.md#december-22-2026--resized-sony-sdr-memory-wait)
stayed on GPU and kept exact Proof. The wait ran twice at the smaller
cap. V1-118 remains open for the earlier HDR peak and the SDR upload.
A broker fixture lacked resize dimensions. Jobs without both sizes
skip the wait. [Broker and stream tests](../../../codebase/output/neo-pass/sdr-wait/broker.log)
and the [delivery smoke check](../../../codebase/output/neo-pass/sdr-wait/smoke.log)
passed.
[Node](../../../codebase/output/neo-pass/sdr-wait/fast/node.log)
passed 2,032 with one skip.
[Python](../../../codebase/output/neo-pass/sdr-wait/fast/python.log)
passed 5,709 parallel and 54 serial with 117 skips and the existing
Starlette warning. Inventory and maintenance passed.

### December 23 · V1-120 Deep Clean on the Neo

The coordinator traced the [heavy Sony geometry sequence and separate SDR zoom](../performance-table.md#december-23-2026--deep-clean-memory-on-the-neo)
from `9030f72d`. In `e724af96` Grade fits Sony rows in strips, releases
developed inputs after the last overlapping remap and keeps the finished
Fit picture through zoom while freeing its drawing buffers. Keep the
shared filter, exact paired guide and all memory checks. No speed claim
during Spotlight indexing. The initial RAW warning in the control
preceded Deep Clean. The revised sequence still warned during first
Fit and native zoom. The separate SDR check also crossed reserve.

Steve approved a test only and wants to protect zoom. The coordinator
[compared the first 50% zoom](../performance-table.md#december-23-2026--deep-clean-first-intermediate-zoom-on-the-neo)
on `bde5c524` before geometry discards the 212 MB preview. Omitting it
saved 114 MB of sampled app peak at Fit but delayed the picture from
56 ms to 3.99 s and broke reserve on zoom and Luminance. Keep optional
preparation. Removed the temporary driver change. The separate
[geometry replay](../../../codebase/output/neo-pass/v120/overlap/native.json)
found 203 MB of GPU denoise work alongside 244 MB of geometry data
at the largest observed native allocation. The preview was gone.
All 12 actions finished with at least 3.092 GB available, normal
pressure only. [Picture checks](../../../codebase/output/neo-pass/v120/overlap/regions.log)
matched after accounting for the earlier, wider Apply rectangle.
At the next natural warning with normal preview admission, align GPU
allocations, both host readings and outside process charges. Keep the
earlier first Fit, native and SDR warnings open.
[Node](../../../codebase/output/neo-pass/v120/middle/fast/node.log)
passed 2,038 with one skip. [Python](../../../codebase/output/neo-pass/v120/middle/fast/python.log)
passed 5,718 parallel and 54 serial with 117 skips and the existing
Starlette warning. Inventory unchanged.

[Row tests](../../../codebase/output/neo-pass/v120/rows.log) passed 40.
[Graphics and source tests](../../../codebase/output/neo-pass/v120/scratch.log)
passed 103. The original row test caught both full-height blurs.
[Image comparisons](../../../codebase/output/neo-pass/v120/scratch-compare.log)
include the immediate Apply rectangle and its settled centre. Keep
the captured rectangles with the comparison scripts under v120.
[Node](../../../codebase/output/neo-pass/v120/fast/node-final.log)
passed 2,038 with one skip. [Python](../../../codebase/output/neo-pass/v120/fast/python.log)
passed 5,718 parallel and 54 serial with 117 skips and the existing
Starlette warning. Updated the 466-file inventory.
[Catalogue](../../../codebase/output/neo-pass/v120/catalogue.log)
and maintenance passed.

### V1-118 · Hidden delivery memory

The coordinator traced the two Sony cases from `2f50aae4` and retained
the [delivery changes](../performance-table.md#december-22-2026--sony-delivery-memory-on-the-neo)
in `dbf85268`. Removing the hidden display copy addressed the resized
peak. Native delivery still crossed the reserve with RGB alone. Collect
completed upload buffers during that transfer as well. Both final
runs stayed on GPU with exact files and Proof at normal pressure.
Keep V1-118 blocked pending natural warning samples for **each** case.
Match process charges and both host readings to each transfer and
the first low sample. Keep the approved wait, both caps and 2 GB floor.
V1-033 still needs Steve’s impression of the visible wait.

[Guard](../../../codebase/output/neo-pass/v118-trace/guard.log) and
[smoke](../../../codebase/output/neo-pass/v118-trace/smoke.log) passed.
The first Node run found stale catalogue counts from the earlier SDR
work. Regenerated from the refreshed inventory of 466 files.
[Node](../../../codebase/output/neo-pass/v118-trace/fast/node-final.log)
passed 2,035 with one skip.
[Python](../../../codebase/output/neo-pass/v118-trace/fast/python.log)
passed 5,711 parallel and 54 serial with 117 skips and the existing
Starlette warning. Maintenance passed.

### V1-119 · Library RAW transfers

The coordinator traced `eb892e82` on the Neo and retained `af39f67e`.
[Grid, Single, Build Previews and Grade return](../performance-table.md#december-22-2026--library-raw-preview-memory-on-the-neo)
passed at normal pressure. Cleanup alone missed the reserve in Single.
Separate lens channels changed pixels. The retained strip path kept the
original RGB calculation and passed the exact comparison. Preserve the
prior warning lows and the 30 s first scroll. The EXR still has little
margin when two 48 MP DNGs and a six-second CPU job run before it.

[Node](../../../codebase/output/neo-pass/v119/fast/node.log) passed
2,036 with one skip. [Python](../../../codebase/output/neo-pass/v119/fast/python.log)
passed 5,711 parallel and 54 serial with 117 skips and the existing
Starlette warning. Refreshed the 466-file inventory. Catalogue and
maintenance passed.

### V1-119 · Selected photo priority

Steve approved delaying large background developments while the selected
photo waits for memory. The coordinator reproduced the [queue jump](../../../codebase/output/neo-pass/v119-priority/before.log)
on `e8532900` for both a new selection and a promoted filmstrip request.
`e497c4e8` narrows the [system reserve exception](../archive/briefs/library-resource-scheduler-design-2026-10-30.md).
Small previews and visible pictures keep their usual checks. Large
background work can yield at a safe point and remains charged until
release. Filmstrip pictures may finish later.

[Single and grid](../performance-table.md#december-22-2026--selected-library-photo-priority-on-the-neo)
passed at normal pressure. The Sony yielded to the first selected DJI.
Keep V1-119 blocked until a natural warning. Record both host readings,
process charges and unspent grants through the next photo. Preserve the
30 s first scroll and 500 ms immediate Grade return fallback.

The [first Python run](../../../codebase/output/neo-pass/v119-priority/fast/python-first.log)
found a test double that rejected the selection flag. Kept the missing
RAW recovery and release checks with an isolated real scheduler.
[Focused checks](../../../codebase/output/neo-pass/v119-priority/focused-final.log)
passed 95. [Node](../../../codebase/output/neo-pass/v119-priority/fast/node.log)
passed 2,036 with one skip.
[Python](../../../codebase/output/neo-pass/v119-priority/fast/python.log)
passed 5,717 parallel and 54 serial with 117 skips and the existing
Starlette warning. Refreshed the 466-file inventory.
[Catalogue](../../../codebase/output/neo-pass/v119-priority/catalogue.log)
and maintenance passed.

## December 22 · Memory and performance review

Steve requested a [focused rerun](../performance-table.md#december-22-2026--film-finish-retest-on-the-neo)
on the current scheduler and Electron 45. Two paired Texture checks passed
on the Neo. Bypassing stock and grain did not double live updates.
No product change. V1-031 remains open for the release recipe.

The two-stage Opus review covered the seven open performance issues
and other editing and delivery paths. The coordinator verified the
[Library Clean Grain lead](../performance-table.md#december-22-2026--library-clean-grain-calculation-on-the-neo).
Steve approved the exact CPU recommendation. On `c8a34d7d` plus this change,
[uncached Build Previews](../performance-table.md#december-22-2026--build-previews-with-clean-grain-on-the-neo)
on the 16 MP Olympus took 36.79 → 10.14 s with identical preview bytes.
The 50 MP Sony crossed the reserve during RAW development on both versions.
Keep V1-119 open, including variable Grade returns. No packaged or Single
claim. The active Grade trace already reused denoising on every live Texture
draw. Keep V1-031 next and all existing limits.

Neo checks under `codebase/output/dec22-pair/`. Editor 2,032 passed,
one skipped after refreshing the tooltip line links and test catalogue.
Python 5,701 plus 54 serial passed, 117 skipped. See
`inventory/node-verified.log`, `inventory/python.log` and `build-check.log`.
The locked Library check passed cancellation, reopen, selected discard
and original preservation. Keep the failed reserve and immediate-return
probes with the paired results.

## December 22 · V1-126 design tokens

Neo coordinator from `647bd6e5`. The acceptance limit is zero change to
computed colours, typography, control dimensions, radii and effects for
the same page, state, theme, accent and scale. Ignore animation time and
photo content. The earlier stylesheet audit missed inline launcher rules
and the read-only browser Proof page. The latter is page chrome only.
Keep the media route, bytes, colour processing and all photo, picker,
overlay and graph data unchanged.

### Verification

Geometry `017d7fa9`, finishes `3a2dc201`, window and Proof `5fac42cf`.
The Neo verified the group on December 22. Editor 2,031 passed, one
skipped. Desktop 74 passed. Python 5,694 parallel and 54 serial passed,
117 skipped, with the existing Starlette test client warning. The test
inventory and catalogue are current. The handoff and maintenance checks
passed. See `codebase/output/v1-126/{editor,desktop,python}-final.log`.
The startup correction below is the sole approved visual difference.

### Exact matches

Reuse existing values for the 14 px select chevron, 17 px scope icon,
round wheel mask ink, disabled opacity and component sheet title leading.
Remove the duplicate strong and low accent calculations in JavaScript.
The shared palette already responds to the selected accent in all three
themes. This first pass needed no new values.

The [fast check](../../../codebase/tests/font-tokens.test.js) exercises
deliberately bad examples and accepts data colours and token-based
controls. The final check has no outstanding allowances by file
or category. Only the named sRGB pairs and proportions below are
approved in the palette. Preserve system colours in forced-colour mode.

Electron on the Neo compared the live editor and embedded Library against
`647bd6e5` at 1408 × 794 with 1, 1.25, 1.5 and 2 device pixel ratios.
Modern Dark, Default Light and Studio Gray each used purple, blue-gray
and a custom accent. Checked hover, keyboard focus, selected, disabled,
generated sliders, pseudo-elements and the open Settings dialog. Also
compared splash, launcher and browser Proof markup in isolated frames at
all four scales. The first harness detached the font definitions and
measured fallback widths. Keeping the same loaded fonts gave zero
differences in the sampled computed styles and sizes. The separate theme
driver passed selection, Library sync, keyboard outline and persistence.
The first pass is `61c8400c`, the check and inventory are `e8d47f19`.
Editor 2,031 passed and one skipped. Desktop 73 passed. Python
5,694 parallel and 54 serial passed, 117 skipped, with the existing
Starlette test client warning. Local evidence and the rerunnable
comparison are in `codebase/output/v1-126/` (`compare.js`, `compare.log`,
`compare-font.log`, `themes.log`, `editor.log`, `desktop.log`, `python.log`).
Run the comparison under the shared GPU lock through
`tests/run-in-electron.js` after any further extraction.

### Approved geometry

The Neo coordinator resumed from `51f7fbdf`. Steve approved all existing
corners, icon and logo sizes on December 22. Expanding each replacement
back to its value reproduced all nine affected style sources exactly,
including mixed square and round corners. Removed the interim allowances
for both categories. The focused appearance and style checks passed.

The existing 3, 5, 6 and 999 px corners cannot exactly reproduce the
remaining shapes. Use 1, 2, 4, 7 and 12 px for existing control and
panel corners, 50% for round marks, and 9 and 18 px for launcher fields
and card. Keep square corners at zero. Keep the 14 px chevron and
17 px eye. The other fixed glyph sizes have no matching icon scale.
Use 11, 12, 13, 15, 16, 18, 19, 20, 21, 22 and 28 px for Library marks,
window, menu, scope, Local, Retouch and toolbar icons. Keep the
font-relative 1 em tool and 46% folder. The product mark is 31 × 26 px,
the wordmark 131 × 40 px with a 26 px compact height, and the splash
mark 54 × 46 px. The splash background illustration is artwork.

### Approved finishes

Steve approved the primary button gradient as part of the plate and
extended the same decision to the existing finishes, shadows and
brightness effects on December 22. The exception covers these recipes in
the shared palette only. Expanded values matched the previous styles in
all six affected sources. The focused tests rejected unapproved blends,
including a changed percentage under an existing name.
A fixed swatch cannot track a custom accent or
the theme behind translucent controls. Use the original sRGB shares
below. The second colour contributes the remainder.

| Where | First colour and share | Second colour |
|---|---|---|
| Primary face, top and bottom | Accent 86%, 90% | White, black respectively |
| Primary edge | Accent 45% | Black |
| Modified fill, top and bottom | Accent 62%, 78% | White, black respectively |
| Scope, selection, perspective and geometry | Accent 16%, 18%, 12%, 14% | Raised |
| Match actions and active luma | Accent 8%, 24% | Panel |
| Luma focus and scope badge | Accent 12%, 13% | Transparent |
| Scope badge edge | Accent 62% | Hairline |
| Theme and frame hover | Accent 45% | Border |
| Slider | Accent 42% | Input |
| Checked track, top and bottom | Accent 58%, 68% | Deep, text respectively |
| False colour key and Library messages | Panel 64%, 88% | Transparent |
| Featured control and scope handle | Raised 45%, 88% | Transparent |
| Control body | Deep 72% | App |
| Presets | Viewer 64% | Transparent |
| Luma rail | Border 78% | Viewer |
| Good status edge and face | Ready 34%, 8% | Border, panel respectively |
| Local folder | Deep 22% | Transparent |
| Neutral slider | Muted 78% | Text |
| Checked knob | White 85% | Muted |

Keep the approved strong and low accent recipes (72% with white and
82% with black). Fixed ink for the navigator and knob is white.
Use the existing dark accent ink #120c08 or white as today. The
focus shadow is 0 0 3 px in the accent. The perspective and vignette
outlines have two deep shadows with zero offsets and blur radii of
1 and 2 px, or 1 and 1 px respectively. The component sheet adds an
inset 2 px horizontal accent with zero vertical offset on selected
rows. Hover brightness is 1.08
(launcher 1.12), unavailable controls use grayscale(1), logo inversion
is 1 and window glyphs use brightness(0) with 72%, 28% or 96% inversion
(dark/gray, light, hover). These effects have no matching material.

### Startup and browser Proof

Steve approved keeping the browser Proof surround, text and caption
at #0d1011, #eef2f2, #b9c3c3 and 14 px system-ui, sans-serif. Keep
black for the initial splash and fallback. He authorized correction
of a mismatch in Default Light. Its native window used #ededed before
the editor and Library painted #eaeaea. The background now comes from
the same theme value in both places. Modern Dark and Studio Gray still
start at #0c0c0c and #2e2e2e. This is the only appearance change and
is outside the page comparison.

The Neo comparison against `647bd6e5` found zero differences in the
sampled page styles and sizes across the themes, states, accents and
scales above. The Proof frame loaded its actual stylesheet. The public
link test fetched the styles and preserved the media bytes. An initial
single-case filter passed but selected no serial tests (exit 5).
The six desktop security cases then passed in a single process.
Theme settings confirmed all three window backgrounds match the app.
A disposable copy of the packaged folder layout resolved the same
four colours as development. Actual packaged tests remain in V1-051.
Local evidence under `codebase/output/v1-126/` includes `approved.log`,
`window.log`, `proof-page.log` and `focused.log`.

## December 22 · V1-129 linear DNG previews

Neo coordinator, security change `3249e1ac` and test correction `1b6d3792`.
The 42 MP DxO file includes a full SDR reference. The Library planned
a preview while the importer still needed 2,076,984,160 bytes above a
2 GiB reserve. The [two refusals](../performance-table.md#december-22-2026--dng-inspection-on-the-neo)
occurred after successful metadata parsing. Steve approved waiting.

Use the header estimate to wait for a fresh reading. When the GPU shares
RAM, require the greater of the existing CPU plus GPU charge and the
import peak. The scheduler still adds the entire GPU charge. The route
used for planning cannot authorise a decode. Reinspect before reading
pixels and preserve genuine rejections. Share the existing exception
for eligible reduced reads of operation-free root images at least 100 MP
with a long edge above 10,240 and no lookup table or SDR reference.

The [focused tests](../../../codebase/output/v1-129/target.log) passed
245 cases, including one byte short, exact fit, cancellation, changed
headroom, GPU accounting and reduced reads. [DxO alone](../../../codebase/output/v1-129/dxo.log)
and the [original three-photo sequence](../../../codebase/output/v1-129/mixed.log)
passed on both routes. All 12 whole-picture and border comparisons
passed in SDR and HDR. No GPU fallback. [Observed waits](../performance-table.md#december-22-2026--dng-inspection-on-the-neo)
include time waiting for memory.

[Python](../../../codebase/output/v1-129/python.log) passed 5,694 parallel
and 54 serial cases, 178 subtests and 117 skips. The existing Starlette
test-client warning remains. [Editor](../../../codebase/output/v1-129/editor.log)
passed 2,029 with one Windows skip. [Desktop](../../../codebase/output/v1-129/desktop.log)
passed 73. Refreshed the inventory and catalogue.

On `a3583d17` the [unpacked Mac build](../../../codebase/output/v1-129/build.log)
passed strict signature and revision checks, loaded all four native
helpers and contained no npm modules in the ASAR. The [packaged smoke
test](../../../codebase/output/v1-129/smoke.log) passed with GPU disabled,
including decoder checks, save, export, cancellation and shutdown.
The same three larger layouts exceeded the available screen height.
Maintenance passed. Keep cross-platform qualification under V1-051.

## December 22 · V1-125 dependency review

Neo coordinator from `074e671b`. Repeated the audits on December 22
with Node 22.23.5, npm 10.9.9 and Python 3.12.16. This is a dated
assessment. Repeat it at freeze and on the actual packages.

### DNG metadata

Steve approved refusing a DNG whose crop XMP declares an XML document
type. The Neo's Python uses Apple's Expat 2.7.4. A 2 MiB packet limit
does not bound entity expansion. The XML parser now stops at the document
type before processing the internal subset, including in UTF-16. This
protects both Grade and Library inspection. A cached or embedded thumbnail
can still be visible. The source remains untouched.

The initial ElementTree callback rejected the file but its C handler
could continue parsing. Use the direct Expat callback, which calls
`XML_StopParser` on an exception. Checked both 2.7.4 and 2.11.0 with
UTF-8 and UTF-16. All four stopped at the declaration with parser
status 35 (aborted), before the entity or element callbacks.

Before the change, two synthetic DNGs with declarations opened.
[Focused checks](../../../codebase/output/v1-125/dng.log) passed 68 cases
afterwards, including refusal, a harmless comment containing the same
text, a namespaced crop and orientation. All 50 test photos matched
their manifest. DJI and Leica still routed as mosaiced DNGs and DxO as
linear. Recheck the actual system parser and vendor fixes on each OS.
The [Library comparison](../performance-table.md#december-22-2026--dng-inspection-on-the-neo)
passed DJI and Leica. DxO reached the separate memory check and failed
twice on the forced CPU preview. The decoder required the full import
estimate including the SDR reference. The preview grant did not wait
for that amount. Preserve this finding and the full safety check.

### JavaScript and packaging

Clean installs passed for the browser tools (3 packages), desktop (287)
and [offline Flatpak](../../../codebase/output/v1-125/npm-offline.log)
(284 on the Mac). All three passed `npm ls --all`. The browser audit
and desktop `npm audit --omit=dev` returned zero. Flatpak lists the
builder as a production dependency of its separate build directory.
It copies only the packaged desktop app from that step.

Both [desktop](../../../codebase/output/v1-125/desktop-test-audit.json)
and [Flatpak](../../../codebase/output/v1-125/npm-test-audit.json)
still report five high and five moderate packages. The advisory lists
match. Six entries inherit the findings below through osx-sign 1.3.3,
universal 2.0.3 and the 26.15.3 builder, app-builder-lib, dmg-builder and
Squirrel packages. Even builder 26.18.0 requires the affected ranges.
Avoid npm's proposed downgrade to 24.13.3 and incompatible overrides.

| Affected component | Exposure and decision |
| --- | --- |
| tar 7.5.22 → 7.5.24 | Both locks and the offline cache now include the [PAX size fix](https://github.com/advisories/GHSA-ph3c-p786-j4rp). The 22 remaining advisories in the linked reports cover link traversal, header and framing confusion, hangs, errors and resource exhaustion. They require 8.0.0 or [8.0.2](https://github.com/advisories/GHSA-7c32-79xj-j3jp). Builder and node-gyp require 7.x. |
| minimatch 9.0.9 and 10.2.6 | Builder uses checked-in file patterns. Neither it nor universal requests [level 2 optimisation](https://github.com/advisories/GHSA-g3hv-75wg-m249) or calls [escape](https://github.com/advisories/GHSA-c859-jr93-m5j4). Fixes start at 11.0.1 and 11.0.8 respectively. |
| plist 3.1.0 | The [binary parser advisory](https://github.com/advisories/GHSA-rwwr-mcmf-whxp) lists versions below 5.0.1. This installed parser uses xmldom and has no binary parser. Inputs are build property lists. |
| semver 7.7.4 under app-builder-lib | [Range parsing](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) uses controlled build versions and package metadata. The top-level copy is 7.8.6. The builder requires ~7.7.3, excluding that fix. |

The tar extractor is reachable during builds. Electron uses ZIP and the
builder supplies checksums for tool archives such as 7zip and NSIS.
There are no native production npm modules needing node-gyp headers.
Flatpak also disables npm rebuild. No photo, project or downloaded
user archive goes through these packages. Preserve trusted checkouts,
verified downloads and private build caches. Reopen exposure before
allowing untrusted builds, new download sources or native npm modules.

### Python, native tools and offline sources

Compared PyPI's per-version advisory records across the installed,
fresh development and offline environments (96 distinct package/version
pairs). Both Mac environments passed `pip check`. The only active record
was [Pillow ImageMath](https://github.com/advisories/GHSA-rr9w-vmjp-9cg9)
through 13.0.0, with no published fix. No app, decoder or other installed
Python source in the clean environment invokes it. Recheck before freeze.

- Flatpak CPython 3.12.11 → [3.12.16](https://www.python.org/downloads/release/python-31216/)
  takes the 3.12 security fixes. Its bundled Expat 2.9.0 predates further
  [XML parser fixes](https://libexpat.github.io/doc/news/), including
  entity expansion and malformed UTF-16. Link 2.11.0 privately and check
  the loaded version and a parsed document during the build.
- Flatpak Perl 5.42.0 → [5.42.3](https://github.com/Perl/perl5/blob/v5.42.3/pod/perldelta.pod)
  includes the [compression update](https://www.cve.org/CVERecord?id=CVE-2026-4176).
  ExifTool reads compressed PNG metadata. Its source does not call the
  [affected checksum-combination functions](https://www.cve.org/CVERecord?id=CVE-2026-27171).
  The system Mac Perl 5.34.1 links Apple's zlib. Windows ExifTool 13.59.3
  and 13.69.0 both include perl532.dll and Compress::Raw::Zlib 2.100.
  Confirm loaded libraries and vendor fixes under V1-051 before release.
- Built the downloaded sources on the Neo in isolation. Python loaded
  Expat 2.11.0 without a shared Expat dependency. This XML-only check
  used a temporary build without several optional modules including SSL.
  Perl loaded Compress::Raw::Zlib 2.222 with zlib 1.3.2 and ran ExifTool
  13.59. The project interpreter and OS libraries were unchanged.
- Checked all 269 npm blobs and cache index entries against the lock,
  both Linux Electron ZIPs against the verified release checksum file,
  all 38 Python distributions against PyPI and their actual bytes, the
  three runtime archives and both ExifTool downloads. Confirmed the
  three native Git revisions and the peeled libavif tag. The [libavif
  1.4.2 workaround](https://github.com/AOMediaCodec/libavif/blob/v1.4.2/src/codec_aom.c)
  for libaom 3.13.2 concerns encoding a scaled first layer of a layered
  image. Our encoder does not request that mode.
- The [offline install](../../../codebase/output/v1-125/wheel-install.log)
  populated a separate target with 37 Linux x86-64 Python 3.12 wheels.
  All 36 applicable dependency constraints matched under Linux markers.
  V1-051 still needs the actual Linux SDK,
  isolated pyvips source build, installed Flatpak and desktop packages.

The final [Python run](../../../codebase/output/v1-125/python.log)
passed 5,693 parallel and 54 serial tests, with 117 skips, 178 subtests
and the existing Starlette test-client warning. [Editor](../../../codebase/output/v1-125/editor.log)
passed 2,029 with one Windows skip. [Desktop](../../../codebase/output/v1-125/desktop.log)
passed 73. Refreshed inventory and catalogue. Steve approved waiting
for full import headroom on the affected previews. Track that separately
as V1-129.

On `3249e1ac`, the [unpacked arm64 app](../../../codebase/output/v1-125/build.log)
passed strict local signature and revision checks. All four native helpers
loaded. The ASAR contained 40 entries and no npm modules. The first
launcher used a second copy of Playwright outside the test wrapper.
Using the runner's own copy exposed a [resize timeout](../../../codebase/output/v1-125/resize-timeout.log).
A secondary window reached 1100 points while the editor stayed at 1800.
Bind native checks to the editor page's window throughout. With the same
package, [smoke](../../../codebase/output/v1-125/smoke.log) passed the
runtime and decoder checks, edit, save, export, overwrite protection,
cancellation and shutdown. GPU disabled. The 851-point screen height
excluded the three larger layouts. Retain the failed profiles under
`codebase/output/v1-125/failed-smoke` for investigation.

## December 22 · V1-124 Python tools

Neo coordinator from `18dd98df`. Pin pytest 9.2.0 and setuptools 84.2.1
on Python 3.12. The [pytest temporary-directory fix](https://github.com/advisories/GHSA-6w46-j5rx-g56g)
starts at 9.0.3 and the [Windows wheel installation fix](https://github.com/advisories/GHSA-xmj3-9gf7-h52w)
at 84.1.0. These replace 8.4.2 and 81.0.0. Local setup changed only those
two packages. Keep xdist 3.8.0, automatic memory limits and the existing
PyInstaller range. The tested builder used 6.22.3. The Flatpak pyvips
build already supplies setuptools 84.2.1. Its wheel matched the SHA-256
in both the manifest and PyPI.

Used two clean Mac arm64 environments on Python 3.12.16. One held other
project packages at the previous versions. The other resolved the full
requirements afresh. Both passed `pip check`, as did the updated checkout.
The fresh resolution also passed the two profile tests and
[64 API and native cases](../../../codebase/output/v1-124/fresh-target.log).
Other newly resolved libraries were confined to that environment.

Before adding the new regression, both runners collected 5,807 parallel
and 53 serial cases, or 5,543 and 53 in portable mode. A first comparison
command passed a shell variable as arguments by mistake. Corrected it
and compared both phases. Three long string labels changed under
[pytest's shorter IDs](https://docs.pytest.org/en/stable/reference/reference.html#confval-parametrize_long_str_id_strategy).
With full labels requested for comparison, every ID and marker matched.
Keep the normal short labels. The [runner checks](../../../codebase/output/v1-124/target.log)
cover profile cleanup, worker counts and a miniature portable run.
The latter exercises the real xdist hook at 3 GiB available on an
8 GiB machine, verifies one worker and runs serial checks last.

All four [native libraries](../../../codebase/output/v1-124/compile.log)
compiled from scratch and loaded their exported functions. C and C++
research probes compiled, linked and ran. The MSVC factory loaded and
selected DLL output. V1-051 still needs actual Windows compilation.
Local setup and the three desktop release jobs now check installed
requirements. The Windows steps chain commands so npm cannot mask
a Python failure. [PowerShell 7.7.1 on the Neo](../../../codebase/output/v1-124/pwsh.log)
ran the two workflow steps with substitute commands. Both success cases
and all six injected failures returned the expected status.

[Python](../../../codebase/output/v1-124/python.log) passed 5,690 parallel
and 54 serial checks with 117 skips. All 5,861 IDs were accounted for.
Pytest also reported 178 passing subtests within those cases. The existing
Starlette test-client warning remains with the HTTP review. [Editor](../../../codebase/output/v1-124/editor.log)
passed 2,029 with one Windows skip. [Desktop](../../../codebase/output/v1-124/desktop.log)
passed 73. Refreshed the inventory and catalogue.

On `2385b3f8` the isolated [PyInstaller build](../../../codebase/output/v1-124/backend.log)
started without prebuilt helper libraries. All four compiled and
loaded from the [unpacked arm64 app](../../../codebase/output/v1-124/build.log).
Verified its signature and embedded revision. The [packaged smoke test](../../../codebase/output/v1-124/smoke.log)
passed decoder versions, import, editing, metadata, save, export,
overwrite protection, cancellation and shutdown. It disables the GPU.
No GPU driver directly tests pytest or setuptools. The 851-point screen
height excluded 1440 × 900, 1600 × 900 and 1920 × 1080. V1-051 retains
the frozen Mac, Windows, Linux and offline Flatpak builds and hardware
checks. Inventory, catalogue and maintenance checks passed.

## December 22 · V1-123 image decoders

Neo coordinator from `1a1a8049`. The Mac loaded Pillow 11.3.0,
pillow-heif 1.8.1 and libheif 1.23.6. The previous Windows x64 wheel
carried 1.23.6. Flatpak pinned Pillow 11.3.0 and pillow-heif 1.5.0
with libheif 1.23.1. The [binding update](https://github.com/bigcat88/pillow_heif/releases/tag/v1.9.0)
requires Pillow 13.0.0 and the [libheif 1.23.7 security release](https://github.com/strukturag/libheif/releases/tag/v1.23.7).
Desktop and all three Flatpak Pillow sources now use the selected pins.
The installed Mac binding reported libheif 1.23.7 and libde265 1.1.3.
Checked SHA-256 and resolved the CPython 3.12 Windows and Linux x64
wheels offline. Both carry 1.23.7 in the native library. V1-051 must
confirm what each installed package loads.

Library also loads a separate copy inside libvips. The [8.18.7 build](https://github.com/kleisauke/libvips-packaging/blob/v8.18.7/versions.properties)
used 1.23.5. The [8.18.8 build](https://github.com/kleisauke/libvips-packaging/blob/v8.18.8/versions.properties)
uses 1.23.7. Updated just the binary wheel and Flatpak pin, retaining
pyvips 3.2.0. The bundled notices match upstream byte for byte.
The new desktop and Flatpak smoke checks run inside the shipped backend,
exercise ICC support and require the four selected versions and the
HEVC decoder. The old combination failed this check as intended.
The embedded version comes from the native build recipe.

[Pillow ImageMath](https://github.com/advisories/GHSA-rr9w-vmjp-9cg9)
still affects 13.0.0. No patched version listed at review. No application
or Pillow decoder calls ImageMath. Recheck under V1-125 and before freeze.

Both curated iPhone originals matched their manifest hashes before and
after reading. Compared [previous](../../../codebase/output/v1-123/before.json)
and [updated](../../../codebase/output/v1-123/final.json) decoders in separate
processes. IMG_6705 and iPhone 16 Pro IMG_3324 matched at full resolution
on oriented samples, ICC, EXIF, available XMP, auxiliary IDs, gain-map
pixels, headroom, HDR and SDR. Sampled every sixth row and column of
both renditions for independent CPU Proof and export with separate render
caches. Ultra HDR JPEG and gain-map AVIF matched byte for byte across
both routes and all three environments. The first probe reused a temporary
output name. The overwrite guard stopped it, then unique names allowed
both comparisons. Separately compared [old](../../../codebase/output/v1-123/vips-old.log)
and [new](../../../codebase/output/v1-123/vips-new.log) libvips. Profiled
rotated TIFF and PNG, reduced samples, 16-bit PNG scratch and both
renditions of the reference AVIF were identical.

The [62 focused tests](../../../codebase/output/v1-123/target.log) include
camera metadata and rotation direction. The real iPhone test now requires
HDR reconstruction and an SDR reference even if both import routes lose
them together. [Library on the Neo](../performance-table.md#december-22-2026--image-decoders-on-the-neo)
passed 36 finished-pixel checks across 18 inputs and native zoom recovery
with the Pillow pair before the separate libvips change. ExifRead logged
three format warnings during fixture setup. All three generated HEIC
transfer cases and the real Apple map passed. No guard or budget changed.

The [first Python run](../../../codebase/output/v1-123/python-first.log)
caught a byte mismatch between a 13 × 789 scope and its preview.
[Pillow 13 changes pass order](https://github.com/python-pillow/Pillow/blob/13.0.0/src/libImaging/Resample.c#L821-L825)
when height reduction exceeds twice the width reduction. Keep horizontal
first for whole planes as for strips, including cropped windows, Library,
masks, export and the gain-map guide. [Focused rerun](../../../codebase/output/v1-123/resize.log)
passed 43 checks including the unchanged scope comparison and a new tall
export and mask test. On synthetic tall crops, the prior scope, preview,
window, export and mask samples matched again. One of 3,072 intermediate
Library bilinear samples differed by one float step between Pillow builds
with both using horizontal first. Both display PNGs matched, SDR ΔE 2000 was
zero and HDR ΔE ITP mean was below 0.000001 with p99.9 zero.

A separate native 3024 × 4032 Ultra HDR JPEG of IMG_6705 matched across
[old](../../../codebase/output/v1-123/full-before.json) and
[new](../../../codebase/output/v1-123/full-after.json) CPU Proof and
export, including the resize correction. [GPU delivery](../../../codebase/output/v1-123/proof.log)
passed all 11 renderer comparisons, HDR ceiling, independent Proof and watermark
identity. The existing lossy JPEG diagnostics include outside-target
cases. Only the deliberately injected Grade fault triggered recovery.

After the resize fix, [Python](../../../codebase/output/v1-123/python.log)
passed 5,690 parallel and 53 serial with 117 skips and the existing
Starlette test-client warning. [Editor](../../../codebase/output/v1-123/editor.log)
passed 2,029 with one Windows skip and [desktop](../../../codebase/output/v1-123/desktop.log)
passed 73. Refreshed inventory. The first offline resolution of the
three wheels omitted CFFI from the temporary folder. Both platforms
resolved with the existing CFFI and pycparser versions. No other
dependency changes. `pip check` passed.

Verified `4fcb83b4` on the Neo. The combined [Library repeat](../../../codebase/output/v1-123/source-final.log)
passed all 36 HDR and SDR comparisons. The [unpacked arm64 build](../../../codebase/output/v1-123/build.log)
passed strict signature and embedded revision checks. The [Mac smoke test](../../../codebase/output/v1-123/smoke.log)
and the [Flatpak check script run against the Mac backend](../../../codebase/output/v1-123/sidecar.log)
reported Pillow 13.0.0, pillow-heif 1.9.0, libheif 1.23.7, libde265 1.1.3
and libvips 8.18.8. Project open, metadata, save, export, overwrite,
cancel and shutdown passed. The software smoke test skipped 1440 × 900,
1600 × 900 and 1920 × 1080 at the screen’s 851-point height.
V1-051 retains the frozen packages and physical hardware checks.

## December 22 · V1-122 Electron runtime

Neo coordinator from `b99e79ff`. Keep the December 18 installer and the
December 21 measurements as historical comparisons. Only Electron changed
in the dependency trees. Builder 26.15.3 and Playwright 1.62.1 stayed fixed.

[Electron 45.8.2](https://releases.electronjs.org/release/v45.8.2) was
the latest stable patch at selection. The [support schedule](https://releases.electronjs.org/schedule)
lists April 27, 2027 as the tentative end of support. Recheck before
freeze. This version is outside the [sandboxed preload advisory](https://github.com/advisories/GHSA-qmv3-fv6v-rmhq)
range. The two npm audits each dropped from 11 to 10 affected packages.
Electron cleared. Five high and five moderate findings remain in the build
trees, including parents. V1-125 owns their disposition.

Verified a clean 287-package desktop install and an isolated 284-package
offline install from the Flatpak sources on the Mac with install scripts
disabled. The Linux x64 ZIP matched the release SHA-256 and contained
45.8.2. The x64 and arm64 hashes agree with the npm package. Removed the
unavailable Linux armv7l archive and its links. Linux support stays x86_64.
Maintenance checks the ZIP selected by the offline build. V1-051 still
needs actual Linux and Flatpak builds, sandbox, portal, Wayland and
hardware WebGPU tests, Windows HDR hardware and the frozen Mac package.

The 8 GB Neo ran 45.8.2 with Chromium 156.0.8078.159 and Node 24.24.0.
[Three launches and missing backend](../../../codebase/output/v1-122/startup/report.json)
passed with no survivors. The OS reported a sandboxed renderer, the frozen
bridge answered and the page had no Node access. A [forced renderer crash](../../../codebase/output/v1-122/recovery.log)
left a healthy backend and safe choices for unsaved work.
[Simulated HDR → SDR → HDR](../../../codebase/output/v1-122/display.log)
replaced each frame on WebGPU. [Ultra HDR JPEG](../../../codebase/output/v1-122/proof.log)
passed all 11 GPU and forced-CPU cases, including independent full-size
Proof, watermark identity, finished-pixel agreement and ceiling checks.
The lossy codec diagnostics still include outside-target cases. Only the
deliberate validation fault triggered Grade recovery.

[Library evidence](../performance-table.md#december-22-2026--electron-45-on-the-neo)
keeps reserve failures under V1-119 and a separate presentation failure
under V1-128. Runtime commit `da18de01`, grouped verification on `4d12d0b4`.
The [editor](../../../codebase/output/v1-122/editor.log) passed 2,029
checks with one Windows skip after correcting shifted source references
in the tooltip catalogue. Text stayed identical. [Desktop](../../../codebase/output/v1-122/desktop.log)
passed 73. [Python](../../../codebase/output/v1-122/python.log) passed
5,689 parallel and 53 serial, with 117 skips and the existing Starlette
test-client warning. Inventory and maintenance passed. Separate negative
checks rejected a stale Flatpak recipe and a stale offline archive.

Both unbundled Mac Electron ZIPs matched their published SHA-256.
The development apps lack complete bundle signatures. Verify the
[locally signed app](../../../codebase/output/v1-122/build.log) separately.
A fresh [backend](../../../codebase/output/v1-122/backend.log) and
unpacked arm64 build passed strict signature and embedded revision checks.
The framework and [running app](../../../codebase/output/v1-122/smoke.log)
both reported 45.8.2. Open, edit, save, export, overwrite and cancellation
passed. The screen reached 851 points, skipping 1440 × 900, 1600 × 900
and 1920 × 1080. The smoke test disables GPU rendering. Hardware checks
above used the development app. Removed the temporary build and kept
local receipts. Scratch remained 42.4 GB. No installer or publication.

### Single presentation during a memory poll

V1-128, Neo coordinator from `da18de01`. The TIFF trace shows a same-photo
restart, with no eviction reason recorded. A [controlled test](../../../codebase/output/v1-122/before.log)
reproduced a way to lose that draw. Library read a busy GPU while its own
draw was active. The draw finished during the asynchronous memory report.
Library then applied the earlier answer to the finished picture and
discarded it. Confirm a busy answer before discarding a selected surface
for other work. [Focused checks](../../../codebase/output/v1-122/after.log)
keep Grade preemption, genuine delivery requests and memory limits in
force. On 4d12d0b4 all 21 sharp presentations passed, including the TIFF.
The independent system reserve check failed again under V1-119.
The display check and timing limits are unchanged.

## December 21 · Neo performance pass from b719442e

Use the [18-row scorecard](../v1/scorecard.md#december-21-neo-performance-pass)
for the tested revisions, exclusions and earlier failures. All changes
are on stabilization/v1 in local development builds. No package, release
or cross-machine claim. V1-030 covers measurement only. Release readiness is separate.

* V1-031. [One Deep Clean pass](../performance-table.md#december-21-2026--one-deep-clean-native-pass-on-the-neo)
  removes the second native walk for a requested guide. It also avoids
  a 1024 warp after reclaim. First sensor filtering, halo changes, cold
  DJI, heavy drag cadence and peak settlement remain real costs.
* V1-033 and V1-118. Separate [debugger copies and resized delivery](../performance-table.md#december-21-2026--resized-sony-memory-and-recording-on-the-neo)
  from [native JPEG overlap](../performance-table.md#december-21-2026--native-jpeg-and-visible-proof-on-the-neo).
  Native publication, repeats and full-size Delivered passed on 3ded8c50
  code. A normal run cannot establish warning recovery.
* V1-083, V1-118, V1-119 and V1-120. Preserve 1.089 GB on the
  default Sony, later queue, Grade, native JPEG, resized JPEG, Library
  and geometry incidents. The repeated 20-photo queue kept 4.209 GB available.
  Recheck at natural pressure with both host readings and process charges.
  Do not weaken or add together the app and unified GPU budgets.
  [Memory follow-up](../performance-table.md#december-21-2026--shared-memory-checks-on-the-neo)
  through aefe8525 reduced Grade and delivery peaks. Keep the native
  handoff and Deep Clean warnings, intermittent first-scroll EXR miss
  and outstanding pressure coverage. Avoid new hard stops on individual
  draws. The previous cap suppressed an entire live gesture.
* V1-116. Inspect the actual screen. Window evidence alone is insufficient.
  Preserve immediate Navigator movement and the stationary hold until the
  current grade covers the new area.

### One physical pass for Steve

On the Neo use the [December 23 Mac build](../../../codebase/output/v1-neo-dec23/local/mac-arm64/HDR%20Finisher.app)
at `e7ea491f` for this pass. Quit any other copy first. The displayed
version is still 0.9.4. In Library include a scroll past the AVIF and a
100% switch from iPhone HEIC through DSC00264.ARW to the DxO DNG.
Report any blank or stale photo and any refusal. In the Bloom row,
compare the denoised Ultra HDR JPEG with Delivered and report any
visible colour or highlight change. The [decoded file comparison](../performance-table.md#december-23-2026--neo-library-and-delivery-before-handoff)
flagged a difference on one synthetic image.

Use the updated build before freeze. Include the [outstanding visual checks](../../product/PRD.md#7-waiting-on-steve)
in this session, recording V1-025, V1-053 through V1-060, V1-105 and
V1-116 individually. Capture the build, photo, grade and any refusal or
visible issue. Keep earlier approvals unless a relevant change affects them.

Use disposable edits and a new export folder. Work in one session.
For each row record **pass** or the photo, zoom, lane and what looked
wrong. A screenshot or short clip helps with flicker. Keep the earlier
approved Film speed separate from the visual comparison.

| Check | What to look for |
| --- | --- |
| V1-025, V1-055 | Match HDR on a masked eye, then compare the SDR result. Check skin, bright reflections and detail with extra headroom. Save any refusal message. |
| V1-053, V1-054 | Check Film stock, Grain and Halation at Fit and 100%. Compare standalone Bloom on a tight crop and a denoised photo with Delivered. Use the [December Grain](../../../codebase/output/film-grain-fast/review/index.html) and [Bloom](../../../codebase/output/bloom-parity/review/index.html) examples on the Neo as historical references. |
| V1-056, V1-057, V1-058 | On a portrait and a high-contrast scene, try highlight and shadow desaturation, Blacks through Highlights in both lanes, then Black & White presets, slider strength and fade points. Look for abrupt transitions. |
| V1-059, V1-060 | Try the HSL picker, selection preview, local hue edges and Feather. Check exposure warning wording, the shadow threshold and the RAW starting exposure sheet. |
| V1-105 | On DSC05622.ARW check the lips and nostril at [37%](../../../codebase/output/v1-manual-dec19/guard/DSC05622-mouth37-1.png) and [100%](../../../codebase/output/v1-manual-dec19/guard/DSC05622-mouth100-1.png). Use Large Splotch Size, Protect Color Edges off, full Color Noise, Grain Evenness and Color Splotches. On DSC00786.ARW check for a colour cast or box around the red T* and blue S before enabling Deep Clean. |
| V1-031, V1-116 | Follow steps 2 and 3 below. Watch the first Amount move, slider release and SDR zoom-out. Try Texture with Bloom on, then reverse a pan. Report any delay, wider flash, gap or older grade. |
| V1-033 | In step 4, judge the wait from export to a usable file for the 4,000 px Sony. |

1. Scroll a mixed Library, step through Sony and DJI in Single, open a
   42 MP Sony, then edit a masked eye, Match HDR, switch lanes, retouch,
   undo and redo. Save and reopen. Check the mask, retouch and grade.
2. Try Clean Grain Amount at Fit, intermediate and native zoom. Include
   74, 95, 100, 124.1 and 165% across HDR and SDR. After 100%, try
   the first Amount move at 124.1% on a heavy grade. Check whether it
   pauses before the photo changes. Watch release and
   return to Fit. Try Texture followed immediately by short reversals.
   Watch the photo for a wider flash, black patch or moving older edit.
   Open Scopes and peak, use the region overlay, hide and reopen them.
   Steve [accepted zoom and Film Look for v1](../v1/scorecard.md#december-21-neo-performance-pass)
   on the Neo at `4941b5a7`. No separate cold zoom replay is needed.
   Check Compare, Edge Feather, Film, Bloom and Local.
3. Switch while zoomed to DSC00786, enable Deep Clean, zoom out in SDR
   from 170.6% through 48.4% and 28.5% to Fit and watch for a flash.
   Apply perspective and crop in a heavy
   grade. Check the first Luminance drag and the Fit width at Apply.
4. Publish a saved repaired 4000 px Sony, open Delivered and toggle
   Auto and Force SDR. Judge the wait. Save a 50 MP edit and send one
   full-size Q100 16-bit JXL. Check both saved Library previews, switch
   to the next photo, cancel a second job and continue editing.

Windows navigation and physical Linux remain listed in the scorecard.
The [six-file queue](../performance-table.md#december-21-2026--extended-production-queue-on-the-neo)
and [two Sony and six mixed edits](../performance-table.md#december-21-2026--sony-and-mixed-editing-endurance-on-the-neo)
passed on 453b7a3c. Twelve zoom cycles held steady. On the 8 GB profile,
earlier retirement saved 255 MB at peak in Clean Grain and 114–157 MB
in Deep Clean. Keep the exact algorithm and existing separate limits.
Cold switching and intermediate release waits still matter. The one
hands-on pass above remains. Normal-pressure runs leave the earlier
warning incidents open, including the 1.270 GB Deep Clean trial.

## December 21 · V1-115 allocation review

[Measured on the Neo](../performance-table.md#december-21-2026--native-grade-allocation-overlap-on-the-neo)
against 3f84a843. Reuse each complete view's cached Clean Grain
tiles and retire disjoint Film Grain buffers before replacement.
Live resources on the first pan fell by 32 MB. First movement
and first visits were within 15% or 30 ms of baseline. Repeat
pan sharpened in 130 ms, down from 280 ms. Eight visible native
hashes matched. Both standard navigation and short reversals
passed without gaps. Timing and allocation traces are separate.

Keep the 2 GB reserve and existing limits. The rejected smaller
transfer trial crossed the reserve under pressure. The retained
code passed at normal pressure. At the next natural warning check
both estimates, app footprint, outstanding uploads and reclaim
against the first low sample. Avoid forcing pressure on Steve's Mac.

[Node](../../../codebase/output/v1-115/overlap/all-node.log) passed 2,008
with one skip. [Python](../../../codebase/output/v1-115/overlap/all-python.log)
passed 5,728 with 117 skips and the existing Starlette warning.
Inventory matched all 466 files.

## December 21 · Live pressure follow-up

V1-117 verified on `5fde1e8f`. [Panel review](../performance-table.md#december-21-2026--grade-control-updates-on-the-neo).
V1-115 remains open. [Grade memory incidents](../performance-table.md#december-21-2026--grade-memory-incidents-on-the-neo). The desktop relay worked
twice and the low preceded the trim twice. The integrated control
passed under normal pressure. Keep the warning runs as failures.
The allocation review above preserves warm revisits.

[Node](../../../codebase/output/v1-117-panels/all-node.log) and
[Python](../../../codebase/output/v1-117-panels/all-python.log)
passed 2,008 and 5,728 tests. 118 skipped. Existing Starlette
deprecation warning. [Focused checks](../../../codebase/output/v1-117-panels/focused.log)
and [warning report](../../../codebase/output/v1-117-panels/pressure-test.log).

## December 21 · Cross-module review

V1-117 expanded the panel optimization to Tone, Exposure Bands, Color,
Highlight Compression, wheel sliders and Film Look. Both HSL panels
reuse wheel geometry. [Grade control measurements](../performance-table.md#december-21-2026--grade-control-updates-on-the-neo) covers 13 representative
gestures and the limits of the result. See the live pressure follow-up above for V1-115.

## December 21 · Overnight handoff

On `stabilization/v1`, tested through `749b2bad`. Local commits only.
[Whole-cycle analysis](../performance-table.md#december-21-2026--texture-from-input-to-window-on-the-neo)
and [final live run](../performance-table.md#december-21-2026--neo-pressure-relay-and-delivery-checks).

* `ec5c0b22` reduced slider work. `20cfc533` overlaps offscreen
  preparation with the previous display callback. V1-117 verified
  for this workload. At 100%, four Texture sweeps rose from 18.42
  to 22.32 accepted updates/s. The sustained 10.49 s drag reached
  20.49/s. All six settled and four held hashes matched. This
  measures app updates. Physical panel cadence remains unknown.
* `b87eec8a` removed a redundant raw region. `19a37117` corrected
  input pacing in the linear test and recorded pressure events.
  `749b2bad` catches kernel warnings missed by the desktop relay.
  V1-115 and V1-083 stay open. The code reacted correctly in
  simulation. The final live runs had no warnings.
* The next physical check is V1-116, a brief wider view after a
  reversal. For Steve’s testing list, keep Local adjustments,
  Retouch, Proof and Export together. Include a masked eye after
  Match HDR and a pan immediately after a Texture change.

[Control and scheduler tests](../../../codebase/output/v1-117/cycle/target.log),
[tile tests](../../../codebase/output/v1-117/cycle/cores-unit.log),
[memory reader](../../../codebase/output/v1-117/cycle/memory-unit.log),
[pressure and route checks](../../../codebase/output/v1-117/cycle/pressure-unit.log),
[delivery log](../../../codebase/output/v1-117/cycle/delivery.log).
Local reproductions include the [cycle trace](../../../codebase/output/v1-117/cycle/trace.js)
and [sustained drag](../../../codebase/output/v1-117/cycle/sustain.js).

The [first Node run](../../../codebase/output/v1-117/cycle/node-first.log)
found ten stale tooltip source references. Regenerated those links
after verifying every wording cell. [Full Node rerun](../../../codebase/output/v1-117/cycle/all-node.log)
2,007 passed and one skipped. [Full Python](../../../codebase/output/v1-117/cycle/all-python.log)
5,728 passed and 117 skipped. Both Python phases reported the same
Starlette test-client deprecation. Collected counts agreed for all
466 test files. [Final catalogue checks](../../../codebase/output/v1-117/cycle/catalogue.log)
passed. The focused Python selection had no serial phase cases, so
both ran together in one process. No installer or release qualification.

## December 21 · Desktop pressure reader

V1-115 and V1-083. [Pressure and delivery checks](../performance-table.md#december-21-2026--neo-pressure-relay-and-delivery-checks).
The desktop now sees the same kernel signal as the reserve test.
The three missed polls produce one trim in replay. The live workflow,
two original-size deliveries and independent Proofs passed at normal
pressure. Preserve both earlier warnings until recovery is observed.

## December 21 · Pressure reported to Grade

V1-115 and V1-117. [Linear sweeps and pressure events](../performance-table.md#december-21-2026--timing-the-grade-test-input-on-the-neo).
The ordinary wide run passed. The desktop trace caught six macOS
warnings across three normal relay samples. Check the pressure
reader before changing cache policy.

## December 21 · Native zoom memory

V1-115. [Reconstructed tile reuse](../performance-table.md#december-21-2026--native-source-reuse-on-the-neo)
removed a redundant 89–117 MB raw region. The standard and short
replays passed including zoom, revisit and every final picture. A
longer instrumented run still hit 1.463 GB under pressure with the
region already gone. Separate host pressure from cache retention.
Keep the paired readings and inspect pressure notifications alongside
the next natural failure. V1-116 needs a physical display observation.

## December 21 · Native slider feedback

V1-117. [Whole-cycle measurements](../performance-table.md#december-21-2026--texture-from-input-to-window-on-the-neo).
The input handler used most of its time updating unrelated controls.
Narrow the update for independent module sliders. The presentation handoff reached 22.32/s
across four Texture drags. Held and settled pictures matched. Keep the
intermittent reserve failures open in V1-115.

## December 21 · Film finish during Texture

V1-117, app `6480e210`. [Neo timing and discarded changes](../performance-table.md#december-21-2026--film-finish-during-texture-drags-on-the-neo).
Stock colour took more time than grain. Even bypassing both left
preview changes about 50 ms apart. Two candidate changes together
gave 2.7% more updates in the fixed-view comparison, inside normal
variation. Neither was kept. Check the whole draw before another
Film shader change. Keep four full-run reserve failures with V1-115.
[Node](../../../codebase/output/v1-117/finish/all-node.log) and
[Python](../../../codebase/output/v1-117/finish/all-python.log) passed
with 2,001 and 5,726 tests, 118 skips and the existing Starlette warning.

## December 20 · Local and Film timing

V1-117, app `bbb2cd9d`. [Neo measurements](../performance-table.md#december-20-2026--local-and-film-during-texture-drags-on-the-neo).
Use [the optional stage measurements](../v1/scorecard.md#neo-grading-replay--v1-114)
for a breakdown and a separate ordinary run for responsiveness.
Both successful captures show Film leading Local during the drag.
Separate the combined Film finish and grain calculation next.
V1-115 retains the pressure warnings from excluded attempts.
[Node](../../../codebase/output/v1-117/stages/all-node.log) and
[Python](../../../codebase/output/v1-117/stages/all-python.log) passed
with 2,001 and 5,726 tests, 118 total skips and the existing Starlette
deprecation warning.

## December 20 · Texture at 100%

V1-117, `4ccbfcd3`. [Neo results](../performance-table.md#december-20-2026--native-texture-drags-on-the-neo).
Use [wide sweeps](../v1/scorecard.md#neo-grading-replay--v1-114)
for throughput. The standard 19 steps still cover ordinary use.
Reusing the complete inputs to Global Detail raised continuous Texture
from about 13 to 18–19 updates/s. All six settled samples and four
held Texture samples matched. Both final runs passed. One discarded
trial crossed the reserve on a macOS warning during a pan, tracked in
V1-115. Keep V1-117 open for the remaining Local and Film timing.
[Node](../../../codebase/output/v1-117/all-node.log) and
[Python](../../../codebase/output/v1-117/all-python.log) passed
with 2,000 and 5,726 tests respectively, 118 total skips and the
existing Starlette deprecation warning.

## December 20 · Navigator after an edit

V1-116, `8ffcc2fe`. [Neo results](../performance-table.md#december-20-2026--post-edit-navigator-handoff-on-the-neo).
Steve approved a brief hold for the current Fit image. The Navigator
outline moves immediately. The four captured exposure reversals cleared.
No black samples. One wider frame appeared twice in the isolated window
feed. The display stream missed those instants. Keep the physical panel
check open. Use [short pans](../v1/scorecard.md#neo-grading-replay--v1-114)
for this diagnostic and the unchanged 19 steps for comparisons.

The standard run passed. The control and extended runs failed V1-115
at macOS warnings, including a first wide pan before the short gestures.
Keep the 2 GB reserve. V1-117 covers drag performance separately.
[Node](../../../codebase/output/v1-116/display/all-node.log) and
[Python](../../../codebase/output/v1-116/display/all-python.log) passed
with 1,998 and 5,726 tests respectively, 118 total skips and the
existing Starlette deprecation warning.

## December 20 · Native pan memory

V1-115, `63d6406d`. [Neo results](../performance-table.md#december-20-2026--native-pan-memory-on-the-neo)
separate GPU process memory from WebGPU resources and upload buffers.
The previous source region stayed alive throughout the next draw.
Releasing it after the replacement arrived saved 118 MB on the first
pan. The standard replay passed under normal pressure. Keep V1-115
open for the next natural warning. V1-116 still needs visible pixel
checks. The earlier Sony delivery warning belongs to V1-083.

[Focused tests](../../../codebase/output/v1-115/charges/target.log)
passed 126. [Node](../../../codebase/output/v1-115/charges/all-node.log)
passed 1,996 with one skip. [Python](../../../codebase/output/v1-115/charges/all-python.log)
passed 5,726 with 117 skips and the existing FastAPI test client
deprecation warning. All 466 inventory counts matched. No package.

## December 20 · Exact shared Clean Grain image

V1-113 verified on `c7e491b0`. [Cold breakdown](../performance-table.md#december-20-2026--cold-bloom-breakdown-on-the-neo)
isolated repeated native filtering. Steve approved sharing that work
and keeping each effect on demand. Discarded the untreated and
double-resize trials. [Integrated results](../performance-table.md#december-20-2026--shared-clean-grain-image-for-bloom-and-hsl)
passed the two-photo byte comparisons and first drag. Clean Grain
stayed within the agreed slowdown allowance of 3% or 100 ms,
whichever is larger. Refusal keeps exact pixels with the original wait.

[Grain tests](../../../codebase/output/v1-113/cold/grain.log) cover admission,
strip coverage, interruption and invalidation. Fixed a missing cache
in the isolated test. The [first crop check](../../../codebase/output/v1-113/cold/delivery.log)
and [idle wait](../../../codebase/output/v1-113/cold/delivery-idle.log)
lost the native probe during a viewer redraw. [Tracing](../../../codebase/output/v1-113/cold/delivery-trace.log)
changed the timing. Gave the probe its own canvas and reran both Bloom
drivers successfully. Ordinary JPEG encoding diagnostics are in the
performance table. [HSL Feather after Bloom](../../../codebase/output/v1-113/cold/shared-hsl.log)
reused the shared texture with zero native strips. Grouped verification
passed [Node](../../../codebase/output/v1-113/cold/final-node.log)
1,995 with one skip and [Python](../../../codebase/output/v1-113/cold/final-python.log)
5,726 with 117 skips and the FastAPI test client deprecation warning.
All 466 inventory file counts matched. No app package or release qualification.

## December 20 · Test catalogue refresh

The [Node run](../../../codebase/output/v1-113/cold/all-node.log)
flagged stale entries after the previous inventory refresh. Regenerated
the two rows and verified [Node](../../../codebase/output/v1-113/cold/verified-node.log)
and [Python](../../../codebase/output/v1-113/cold/all-python.log).
The inventory already had the correct case counts.

## December 20 · Grade fixes

V1-115. [Focused checks](../../../codebase/output/v1-115/scope.log) passed.
The first [reopen](../../../codebase/output/v1-115/reopen/run.log) and
[lane trace](../../../codebase/output/v1-115/check-lane/run.log) timed out.
The [70 px fixture](../../../codebase/output/v1-115/peak-result/run.log)
cannot supply native patches below the tile API minimum. Kept its preview
case and verified the [new SDR lane and peak](../../../codebase/output/v1-115/reopen-current/run.log)
with a 300 px fixture. The [replay](../performance-table.md#december-20-2026--grade-fixes-on-the-neo)
still failed the host reserve check. Retired the test-only peak bypass.

V1-116. The [initial timer](../../../codebase/output/v1-116/pan.log),
[base](../../../codebase/output/v1-116/cover.log), [owner](../../../codebase/output/v1-116/owner.log)
and [release](../../../codebase/output/v1-116/release.log) unit checks passed.
The [two Neo replays](../performance-table.md#december-20-2026--grade-fixes-on-the-neo)
finished all pictures but failed reserve. Recheck release in the next group.

V1-117. The [allocator tests](../../../codebase/output/v1-117/cache.log)
passed, including pinned replacement and the two-view memory cap.
[Exposure and Halation](../performance-table.md#december-20-2026--grade-fixes-on-the-neo)
both exceeded 20 changes/s on the first post-Fit drag. Native pans still
crossed reserve. No shader changes.

V1-115–117. [Initial check](../../../codebase/output/v1-115/recheck.log)
caught two unrelated pan paths moving to the new timer and a test
checking full-frame area instead of region area. Limit the new path to
Clean Grain. Corrected the [timer](../../../codebase/output/v1-115/pan-owner.log)
and [frame size](../../../codebase/output/v1-115/owners.log) fixtures.
[Stale base](../../../codebase/output/v1-115/release.log) and
[both bases](../../../codebase/output/v1-115/unified.log) passed.
[Three replays](../performance-table.md#december-20-2026--grade-fixes-on-the-neo)
failed the host reserve. Keep the measured limits. Check the GPU
process footprint outside the allocator before changing cache policy.

V1-113. [Guide checks](../../../codebase/output/v1-113/guide.log),
[missing fixture cache](../../../codebase/output/v1-113/resume.log),
[corrected fixture](../../../codebase/output/v1-113/resume2.log)
and [upload cancellation](../../../codebase/output/v1-113/upload.log).
The final targeted run passed 105 tests. Retired the speculative Fit
experiment. The [interrupted first use](../performance-table.md#december-20-2026--grade-fixes-on-the-neo)
kept completed work and matched the control pixels. The full-image
calculation on a miss remains open.

Grouped verification through `bf1e25e5`. [First Node run](../../../codebase/output/v1-113/all-node.log)
found five failures. Loaded geometry and graph visibility in the isolated
harnesses and refreshed only source references in the tooltip catalogue.
[Focused rerun](../../../codebase/output/v1-113/fixtures.log) 18 passed.
[Node](../../../codebase/output/v1-113/verified-node.log) 1,995 passed,
one skipped. [Python](../../../codebase/output/v1-113/all-python.log)
5,726 passed, 117 skipped, FastAPI test client deprecation warning.
Refreshed inventory for the two files with new cases. The ordinary
suites do not qualify the host reserve or physical display. No package.

## December 20 · Grade replay investigation

`04108164` records the [test plan](../v1/scorecard.md#neo-grading-replay--v1-114)
before the four read-only investigations. Driver `ed59cbdc` on packaged
`55c953f8` distinguishes a handoff to navigation from a slider timeout.
[All 19 exact results](../../../codebase/output/v1-114/review/replay/run.log)
completed on the Neo. Host reserve failed on first zoom and around both
Texture pans. [Investigation and next checks](../performance-table.md#instrumented-grade-replay-on-the-neo)
cover hidden graphs, delayed base updates, Film Grain eviction and the
two first-Bloom delays. V1-113 and V1-115 through V1-117 remain open.
No renderer, budget or package change. [Node](../../../codebase/output/v1-114/review/all-node.log)
and [Python](../../../codebase/output/v1-114/review/all-python.log)
passed 7,717 checks with 118 skips. All 466 inventory counts matched.

## December 20 · Continuous Grade replay

V1-114, driver `9870a047`, packaged `55c953f8`. [One retained grade](../v1/scorecard.md#neo-grading-replay--v1-114)
reached all 19 final pictures, but the [normal run](../../../codebase/output/v1-114/standard/run.log)
failed the system reserve check during a 960 px scope request. V1-115
tracks that pressure, V1-116 the older grade during pans and V1-117 the
slow drags. No renderer changes. Keep the [peak experiment](../../../codebase/output/v1-114/peak-control/run.log)
separate from qualification.

[Initial](../../../codebase/output/v1-114/initial/run.log),
[host trace](../../../codebase/output/v1-114/trace/run.log) and
[tiled-only](../../../codebase/output/v1-114/peak-only/run.log) investigations
also missed reserve. [Measurements and interpretation](../performance-table.md#december-20-2026--heavy-grade-navigation-on-the-neo)
include the later 1,200 px work and controller limitations.
[Node](../../../codebase/output/v1-114/all-node.log) and
[Python](../../../codebase/output/v1-114/all-python.log) passed 7,717
checks with 118 skips. All 466 inventory counts matched.
[Catalogue and release runner](../../../codebase/output/v1-114/catalogue.log)
passed again after the diagnostic brief update.

## December 20 · Slider marker and Bloom follow-up

[HDR Finisher 0.9.4 · 55c953f8](../../../codebase/output/v1-marker/local/mac-arm64/HDR%20Finisher.app)
is a separate arm64 [verified local build](../../../codebase/output/v1-marker/signature.log).
The [layout comparison](../../../codebase/output/v1-marker/layout.log)
using [the slider fixture](../../../codebase/output/v1-marker/layout.cjs)
and [packaged check](../../../codebase/output/v1-marker/markers.log)
confirm the default triangle touches each rail. Label and value positions
are unchanged. [Node](../../../codebase/output/v1-marker/all-node.log) and
[Python](../../../codebase/output/v1-marker/all-python.log) passed 7,717
checks with 118 skips. No grade or pixel changes.

V1-113 remains open. The [Bloom replay](../performance-table.md#december-20-2026--first-bloom-with-clean-grain-on-the-neo)
confirmed that preparing a separate Clean Grain image stalls the first
adjustment even on a quiet machine.

## December 20 · Compare and Grade test app on the Neo

[Open HDR Finisher 0.9.4](../../../codebase/output/v1-dec20/local/mac-arm64/HDR%20Finisher.app)
at `0dbfa46e`. This local arm64 build includes V1-109 through V1-112.
The [signature check](../../../codebase/output/v1-dec20/signature.log)
passed and all 24 changed frontend files match the checkout. The installed
copy and previous test app are untouched.

- [Compare and Fit](../performance-table.md#december-20-2026--compare-and-fit-on-the-neo)
  settled with Clean Grain at both custom zoom and Fit. Keep watching for
  the original long pause in normal use. Cold Deep Clean remains separate.
- Check the [SDR header actions](../../../codebase/output/review/panel-order/sdr-panel.png),
  [compact Tone options](../../../codebase/output/review/tone-slider-hierarchy/modern-dark-global-hdr-tone-range-open.png)
  and [vectorscope guide](../../../codebase/output/review/scopes-readout/modern-dark-hdr-vector.png).
  The packaged [hover check](../../../codebase/output/v1-dec20/packed-help.log)
  passed at both window sizes. Steve's next review covers Local adjustments,
  Retouch, Proof and Export.
- [JavaScript](../../../codebase/output/v1-dec20/all-node.log) passed 1,991
  with one skip. [Python](../../../codebase/output/v1-dec20/all-python.log)
  passed 5,725 with 117 skips and two failures from a removed caption and
  a temporary extra source test. Moved the checks to live controls. All
  [81 frontend checks](../../../codebase/output/v1-dec20/frontend-python.log)
  then passed, including the two affected tests.
- The [first panel check](../../../codebase/output/v1-dec20/first-packed-panel.log)
  queried help on a hidden input. The [first order check](../../../codebase/output/v1-dec20/first-packed-order.log)
  lost the live GPU readback. Check visible hover help and use a snapshot
  of each submitted test draw after the viewer settles. The packaged
  [panel](../../../codebase/output/v1-dec20/packed-panel.log) and
  [order](../../../codebase/output/v1-dec20/packed-order.log) checks passed,
  including the long title with Reset and [identical sampled pixels](../../../codebase/output/review/panel-order/results.json)
  in each grade. The test changes after packaging affect no app files.

## December 20 · Photographic Tone on the Neo

V1-057 · [Separate test app](../../../codebase/output/v1-057/local/mac-arm64/HDR%20Finisher.app)
at `1517b3dd`. No installer or change to the installed copy. Review the
[revised controls](../../product/modules/grade.md#december-20-2026--photographic-tone-v1-057)
with a portrait, white fabric and a high-contrast scene. Older saved nonzero
values can change appearance in Global, Local and Match. Keep the visual
review open for Steve. The [first RAW check](../../../codebase/output/v1-057/photos.log)
and [revised RAW check](../../../codebase/output/v1-057/photos2.log) used the
same sampled input scenes.

The [Node](../../../codebase/output/v1-057/all-node-final.log) and
[Python](../../../codebase/output/v1-057/all-python.log) runs passed 7,713
tests with 118 skips. The first layout audit found two unused delivery peak
fields. Both slots are now reserved and the clipping preview reads the
actual output target. Rechecked linked SDR thumbnail behaviour separately.
[Global and Local](../../../codebase/output/v1-057/local-grade-reference-packed.log)
and [clipping](../../../codebase/output/v1-057/tone-preview-overlay-packed.log)
passed in the packaged app. The overlay driver logged an HTTP 409 after
browser close, with no page errors during the check.

The development app passed the signed-colour, Local, peak, overlay,
[Proof and export](../../../codebase/output/v1-057/tone-zones-delivery-final.log),
[local Match](../../../codebase/output/v1-057/local-sdr-match-final.log) and
[whole Match](../performance-table.md#december-20-2026--match-after-photographic-tone)
checks. Both Proof sizes matched their exports byte for byte. On the hue
chart ordinary lossy Ultra HDR JPEG exceeded the report-only HDR encoding
target. Finished CPU and GPU agreement and both ceiling checks passed.

## December 18 · Private Mac testing

Steve’s Apple silicon build is `588c8532`. The last app change
was the [Inpaint repair](../archive/briefs/v1-stabilization-2026-12-18.md#december-18--content-aware-inpaint)
at `c967d2ae`. Steve accepted the result and controls. The internal
version remains 0.9.4. Use the build commit to identify the candidate.
Steve approved the fast suites and packaged app checks for this private
installer only. Run the focused release checks for public qualification.

- Include [whole-picture Match](../../product/PRD.md#v1-manual-testing)
  in normal edits. V1-025 now tracks that check. The two October symptoms
  remain unexplained. Keep highlight preference separate under V1-055.
- Record visible waits, first Clean Grain Amount response at 100%, zoom
  flicker and resized Sony export time under V1-030, V1-031 and V1-033.
  Keep the earlier Sony reserve warning open under V1-083.
- Complete visual reviews V1-053 through V1-060 before sign-off. Recheck
  [Windows navigation](../pc-followups.md) on the PC. Preserve the first
  public writer’s projects, sidecars and presets under V1-040.
- Public qualification, package checks across platforms and final owner
  review stay open under V1-050 through V1-052. Keep local testing separate
  from permission to merge, push, tag or publish.

### Mac installer verification

`HDR-Finisher-v1-candidate-588c8532-macOS-arm64.dmg` in Downloads.
SHA-256 `b5fc4380ff626d28fba039ad315aea4222a208417508d0c32bc21e7c2f94fa78`.
Locally signed for private testing. No Apple notarisation or publication.

On the 8 GB Neo, [editor](../../../codebase/output/v1-mac-manual/node.log),
[desktop](../../../codebase/output/v1-mac-manual/desktop.log) and
[Python](../../../codebase/output/v1-mac-manual/python.log) suites passed
7,765 tests with 118 skips. The [editor rerun](../../../codebase/output/v1-mac-manual/node-final.log)
passed after the Match test update. [Native build](../../../codebase/output/v1-mac-manual/build.log)
passed 14 AVIF checks and one Ultra HDR check. [Image verification](../../../codebase/output/v1-mac-manual/verify.log)
covered hashes, signature, architecture, embedded revision and engine health.
The [mounted app](../../../codebase/output/v1-mac-manual/smoke.log) passed
open, edit, save, export, overwrite and cancellation. The screen could
not accommodate three layouts at 900 or 1080 points high.

The [first Match run](../../../codebase/output/v1-mac-manual/original-match.log)
expected success on the high-headroom TIFF. Its grade exceeded both safety
limits. On [recheck](../../../codebase/output/v1-mac-manual/match.log)
the error was visible, the document, revision and available history were
unchanged and Match was available again. On the second TIFF the denoised
CPU input and the GPU search with Denoise off both produced editable
results flagged for review. Both passed module isolation, rendered pixel,
Undo, Redo and Reset checks. Only test coverage changed after packaging.
See [request timings](../performance-table.md#december-18-2026--packaged-match-on-the-neo).
The original October cause remains unknown.

## How to operate the queue

The register is one JSON object per line, ordered within a phase. Run from
the Git root. No dependencies beyond Node are needed.

```sh
node codebase/tools/v1-status.cjs --list
node codebase/tools/v1-status.cjs --write
node codebase/tools/v1-status.cjs --check
```

The summary shows the single active item, otherwise the first open item
in the earliest unresolved phase. Within phase 2, follow V1-122 through
V1-126 in order. Read the full row before starting. Only the coordinator
edits the register. Order dependencies first. Create a new ID for each
independently fixable defect.
Keep historical evidence in its original location and link it via `source`.

- **P0** covers possible data loss, wrong files and wrong output. **P1**
  covers reliability, unsupported required workflows and qualification gaps.
  Neither can be deferred. **P2** covers substantial usability and performance
  issues. **P3** covers polish or maintenance. Priorities include risks under
  investigation. A historical failure alone does not prove a present bug.
- Keep `id`, `phase`, `priority`, `area`, `machine`, `title`, `source`,
  `action` and `accept`. Claim an `open` item as `active` with the base
  revision and owner in a `note`. Use `blocked` with `waiting` for a specific
  dependency. Use `deferred` only with Steve's recorded `decision`.
- Set `fix_commit` to the landed fix or null for a review. Mark `verified`
  only with `verification.revision` and `verification.result` covering
  machine, actual checks, outcomes and evidence location. Use the real
  commit after it exists. Distinguish historical evidence from qualification
  of a later build. Reopen affected rows when relevant behaviour changes.
- Regenerate status, check it and include it in the handoff commit. No
  generated summary confers release approval. Keep the module PRD, catalogues
  and performance ledger current under the existing rules.

## Qualification sequence

Enter after the [review and freeze](#v1-work-order) and V1-040 fixture
checks. Pre-freeze physical feedback and final release acceptance serve
different purposes. Carry the review results forward unless a fix affects them.

1. On the frozen revision, inspect [test selection and limits](../../../codebase/tests/release/README.md)
   and the [catalogue](../test-catalogue.md). The December 18 plan at `fb0b32ea`
   selected 134 checks across nine areas. It estimated 69 minutes plus
   15 untimed checks. Re-plan on the frozen revision. Account for the
   standalone DNG test’s Edge dependency and Windows-only checks.
   Respect the ordinary 30-minute and focused release 75-minute rules.
   Never divide a long run to evade approval.
2. Reconcile the [Mac audit](../audits/2026-12-06-mac/README.md),
   [Windows triage](../audits/2026-12-05-pc-phase6-triage.md) and
   [handover list](../pc-followups.md) against the register. The focused run
   omits three argument variants and four full-tier scenarios listed in
   V1-011/012. The delivery worker race has a later locked pass at `ce42f493`.
   Recheck the changed Detail guard in V1-017 before applying old counts.
3. Test the complete journey with disposable copies and protected inputs.
   Open RAW → Grade → Denoise → Crop and Perspective → Retouch → save →
   Library → reopen → Proof → Export → next photo. Also interrupt, cancel
   and recover. Compare the actual saved settings and files. Use the
   [scorecard](../v1/scorecard.md) for observed waits and memory.
4. Require passing focused checks before main integration under AGENTS.md.
   Record the tested revision and requalify changed code. Keep runner timing
   commits distinct. On approved main, verify non-publishing Windows, macOS,
   Linux and Flatpak builds and packaged smoke tests. Confirm physical GPU
   and HDR behaviour separately. Never infer Windows qualification from a
   successful recovery on the suspect card.
5. A week of ordinary editing on the frozen candidate remains recommended.
   Record regressions, independent review and owner acceptance. Prepare
   release-matched [public material](#decisions-and-follow-up) for Steve.
   He decides release timing. Obtain permission before pushing, tagging,
   publishing or changing live GitHub settings. Archive this handoff and
   refresh links when v1 ships.

## Repository maintenance

V1-121 · December 22, 2026 · MacBook Neo, clean `62b2bc07` on
`stabilization/v1`, 104 ahead of upstream, 1,071 ahead of main, neither
behind. 2,644 tracked files. Public release and desktop both 0.9.4.
Initial catalogue check clean. Preserve output, photos and archived evidence.
One integration and test owner. Use grouped fast checks and serial locked
interface checks. No release, timing sweep or change to output contracts.

- [x] Public release, GitHub metadata, setup, first photo and manual
- [x] Current technical docs, PRDs, links, maps and historical boundaries
- [x] Full tracked tree, hidden files, duplicate assets, paths, prototypes and packaging
- [x] Python, desktop, frontend, native, shaders, scripts and workflows
- [x] Dead code, comments, ownership and November/December deferrals
- [x] Tokens, themes, scale, splash, dialogs, panels and generated controls
- [x] Help coverage, keyboard access, copy and catalogue
- [x] Dependencies, notices, tools, CI and version decisions
- [x] Tests, inventory, prevention checks and agent guidance
- [x] Integrated verification, final diff, decisions and handoff

### Coverage and results

Review closed at `08920d3a` on the Neo. The checklist records the maintenance
pass, including review of the [November findings](../reports/sprint-cleanup-audit-2026-11-29.md)
and [December PC triage](../audits/2026-12-05-pc-phase6-triage.md). Physical platform checks and decisions below remain open.

| Area | Evidence and action |
|---|---|
| Root, .github, codebase, docs, packaging and prototypes | 2,624 tracked paths at review. Checked names, duplicate blobs, binary and generated content, ignored outputs and case portability. Removed 20 static Afacad and two unused Plex faces plus the unused family's licence. Kept the variable pair, all active weights and licences, watermark fonts, design references, prototypes, sample images, independent implementations and historic evidence. No changes to originals, user files, machine settings or installed packages. |
| Backend, Library and cache | Consolidated cache identities on move and duplicate fingerprint work. Removed unused aliases, worker pool, imports and test-only conversions and blurs. Tests cover production upload bytes, pyramid results and the memory endpoint. Two reproductions returned stale strip pixels or peaks before `eb3540df`. Both cached and fresh work now check the source before publishing. |
| Frontend, desktop and shaders | Removed unused GPU state and three uncalled WGSL helpers after checking generated strings and pins. Retained CPU, hardware, diagnostic and recovery paths. Removed assignment notes and stale history. Fixed tag replacement, dismissal and keyboard selection, dialog close cleanup and preset-specific warnings. No new default keybindings, pixel algorithms, budgets or project conversions. |
| Interface | Reviewed Library, Single, Grade and both lanes, RAW, geometry, masks, Retouch, Denoise, Film Look, Bloom, scopes, overlays, Proof, Export, dialogs, errors, preferences and splash in source. Checked generated rows, help inheritance and conditional states separately. Linked 18 sliders to labels, added wheel descriptions, corrected value entry and compare help and clarified disabled masks, formats and quality. Tooltip catalogue clean before and after, 1,247 → 1,253 sources. Dynamic names, native menus and individual options still need judgement. |
| Design | Used existing matching tokens. PostCSS found 31 declarations using colour mixes and 32 literal corner sizes (1, 2, 4, 7 or 12 px, including top corners). Current radii are 3, 5, 6 and 999 px. Preserve the current appearance pending approval. Reviewed 41 lines with important overrides, including layout and transient states. Image samples, picker colours and overlays are data. No new tokens or exemptions. |
| Public documentation and product records | Compared public tag and downloadable assets, current guide, controls, PRDs, architecture, code and documentation maps, setup, workflow, shortcuts, formats, troubleshooting, platform limits and PC handoff. Corrected save, match, clipping, local tools, shared curve scale, Peak, Bloom, Denoise and Proof. Linked a retired source to its tagged version. Preserved dated findings and public release notes. Added local issue forms. |
| Engineering checks | Ruff across Python, ESLint inspection of script, CommonJS and module sources, PostCSS and syntax/contract checks. Review included dynamically injected globals, destructuring, native bindings, fixtures and vendored code. The focused Ruff backend rules in [development](../development.md#checks-on-changes) pass. Broader exploratory diagnostics are not a zero-warning gate. Bash syntax and ShellCheck, four production C files with Clang, YAML, XML, npm manifests and spec file selection checked. PowerShell and Windows C++ tools inspected only. |
| Prevention | `npm run check:maintenance` from codebase runs in deterministic CI. Isolated negative examples caught broken file and heading links, reserved paths, stale versions, manifests and missing offline hashes. Editor and splash token checks cover typography and literal CSS colours. Real app tests inspect slider labels and help even in collapsed panels. Updated driver briefs, removed two personal Desktop defaults and refreshed 466 file records from isolated reports. Missing reports fail before replacing inventory. Existing measurement history retained. |

**Verification.** Complete phased Python on installed Python 3.12.16 passed
5,689 parallel and 53 serial, with 117 skips. The FastAPI test client reports
the Starlette httpx deprecation in both phases. Skips include Windows-only
behaviour, optional GALOSH and ONNX research tools, native AVIF and private or
large input cases. Editor passed 2,029, one Windows DLL exit-code skip.
Desktop passed 73. Both JavaScript suites repeated with the same results.
The last Python edits were comments and a film docstring. Executable syntax
trees matched and 310 focused tests passed. No tolerance changes.

**Locked app checks.** One at a time, with disposable profiles and the shared
GPU lock. `webgpu-shader-compilation`, `photo-library-stage-b`, `batch-export-ui`,
`theme-settings`, `grading-value-entry` and `ui-picker-help-selects` passed.
No unexpected CPU recovery. A stale metadata field access stalled the first
launch. Library setup initially waited for the wrong temporary path. The help
check initially expected a hidden control to show a popup. Fixed the access,
used disposable Library copies with explicit readiness and tested hidden
sources separately from visible help. All three themes, normal 1408 × 794
and minimum 1100 × 720 window coverage on the Mac at 2×. No complete
theme-by-scale matrix, physical Windows/Linux run, package build, slow sweep
or release qualification. Scratch output 42.4 GB at start and finish.

### Dependency review

December 22 snapshot from the local environment, manifests, npm audit, PyPI
and upstream release records. Versions below are candidates for testing.
The public tag remains v0.9.4. Use a clean environment per platform and
record a constraints file from each accepted build. A floating install can
otherwise select a different stack from the one tested here.

- `06bc899d` and `2b97fc05` align Playwright's floor at 1.62.1 and Flatpak
  application metadata at 0.9.4. Updated resolved xmldom 0.8.14 → 0.8.15,
  js-yaml 4.3.1 → 4.3.3 and cross-spawn 7.0.6 → 7.1.2 where present, then
  compatible brace-expansion, fast-uri, http-cache-semantics, semver and
  undici releases. Verified tarball digests and clean installs with scripts
  disabled (287 desktop, 284 offline Flatpak). The root browser tools have
  zero npm findings. Desktop and Flatpak each report the same 11 affected
  packages (six high, five moderate), including parent packages. Residual
  issues involve [Electron](https://github.com/advisories/GHSA-qmv3-fv6v-rmhq),
  [tar](https://github.com/advisories/GHSA-7c32-79xj-j3jp),
  [plist](https://github.com/advisories/GHSA-rwwr-mcmf-whxp),
  [minimatch](https://github.com/advisories/GHSA-c859-jr93-m5j4) and
  [semver](https://github.com/advisories/GHSA-rfgr-cjwv-66j6).
  Re-audit the complete builder tree before release. Avoid forcing major
  versions under consumers with incompatible ranges.
- The Flatpak offline recipe now supplies pyvips 3.2.0 and pyvips-binary
  8.18.7 plus isolated build inputs. All six distribution hashes checked
  against PyPI, Linux wheel resolution checked, synthetic import and read
  added to the build. Linux execution still required. Retain replaceable
  native libraries, LGPL notices and source access. Check bundle contents
  on each OS, including ExifTool, Perl, fonts, Lensfun and the Windows
  runtimes. Tracked DLLs and EXEs need a reproducible build provenance
  record before replacement. No downloaded binaries committed.
- Flatpak's generated sources differ from the Neo. They include FastAPI
  0.141.1, Starlette 1.6.0, NumPy 2.5.2, imagecodecs 2026.8.16, OpenEXR
  3.4.15 and pillow-heif 1.5.0. Regenerate and test on Linux when updating.
  Check native Denoise and gain-map helpers separately from their fallback
  paths. Keep Freedesktop 25.08, Electron BaseApp, Zypak and Node 24
  together until a clean sandbox launch, portal and Wayland check.
- [Electron releases](https://releases.electronjs.org/) and
  [support calendar](https://releases.electronjs.org/schedule).
  43.4.0 / Chromium 150.0.7871.224 → 45.8.2 / 156.0.8078.159.
  43.10.1 is a short bridge (January 5 end of support), 44.13.3 ends
  March 2 and 45 ends April 27, 2027. Test the supported landing version
  at implementation time. Pair with builder 26.15.3 → 26.18.0 and
  Playwright 1.62.1 → 1.66.1 in separate steps.
- [Node](https://nodejs.org/en/about/previous-releases) 22.23.5 with npm
  10.9.9 on the Neo. Prefer the CI 24 LTS line (24.24.0) for reproducible
  development over moving straight to 26.15.1 and npm 12.2.3. Checkout,
  setup-node and upload-artifact use current v7 majors. Test setup-python
  6 → 7.1 and download-artifact 7 → 8.0.2 with cross-job artifact and
  checksum handling. Only publication has write permission.
- [Python](https://www.python.org/downloads/) keep 3.12 for ABI compatibility,
  align Flatpak 3.12.11 to 3.12.16 after a Linux build, defer 3.15.3.
  [pytest advisory](https://github.com/advisories/GHSA-6w46-j5rx-g56g)
  and [setuptools advisory](https://github.com/advisories/GHSA-xmj3-9gf7-h52w)
  put fixed versions outside current caps. Test pytest 8.4.2 → 9.2.0
  (minimum 9.0.3) and setuptools 81 → 84.2.1 (minimum 84.1).
  Keep xdist 3.8.0 until 3.9.0 passes the memory policy. Verify private
  distutils compiler access on Windows. PyInstaller 6.22.3 unchanged.
- Local HTTP stack, installed → upstream candidates. FastAPI 0.162.6 →
  0.168.4, Uvicorn 0.54 → 0.58, python-multipart 0.0.33 → 0.0.37,
  Pydantic 2.14.3 → 2.14.4, Starlette 1.10 → 1.11.2, httpx 0.28.1 →
  0.29. Keep OpenTelemetry 1.45.2 below 1.46 until request tests exclude
  the 500 response regression seen with 1.46.0 when testing 1.46.2. Address the test-client
  warning as part of this update. `pip check` passed the present install.
- [Pillow](https://pypi.org/project/Pillow/) 11.3.0 → 13.0.0 and
  [pillow-heif](https://pypi.org/project/pillow-heif/1.9.0/) 1.8.1 → 1.9.0
  together. Verify the actual wheel carries the [libheif security fixes](https://github.com/strukturag/libheif/releases/tag/v1.23.7)
  beyond 1.23.6. Track [ImageMath](https://github.com/advisories/GHSA-rr9w-vmjp-9cg9)
  separately. No app use found. Check metadata, orientation, profiles and
  Apple gain maps on all platforms before relaxing the Pillow cap.
- Freeze pixel dependencies until reference comparisons. NumPy 2.5.4 →
  2.5.5, tifffile 2026.11.12 → 2026.12.12, ImageIO 2.38.1 → 2.39,
  OpenEXR 3.5.4 → 3.5.5, rawpy 0.27.1 → 0.28 (LibRaw 0.22.1 →
  0.22.3), OpenCV 5.0.0.93 → 5.1.0.95, libvips 8.18.7 → 8.18.8.
  Keep imagecodecs 2026.11.11, lensfunpy 1.18, colour-science 0.4.7
  and ExifRead 3.5.1. Check [libavif 1.4.2](https://github.com/AOMediaCodec/libavif/releases)
  against 1.4.1 for tiled images and [libultrahdr 2.0.2](https://github.com/google/libultrahdr/releases)
  against ad4a92ee. Keep Windows libjxl metadata SDK 0.12 separate from
  imagecodecs' 0.13 until profile tests pass. Compare ExifTool vendored
  13.59.3 → 13.69.0 with fresh hashes and metadata round trips.

### Decisions and follow-up

The [December 22 work order](#v1-work-order) supersedes the audit’s
recommendations. These estimates exclude time waiting for hardware or review.

| Work | Timing | Estimate |
|---|---|---|
| Supported Electron and browser checks | V1-122 | 2–4 days plus platform access |
| HEIF decoder security | V1-123 | 1–2 days |
| Python build and test security | V1-124 | 1–2 days plus target builds |
| Remaining build and runtime advisories | V1-125 | Depends on affected paths |
| Token compliance and safeguards | V1-126 | Half to one day plus review |
| Public presentation | V1-052 after qualification | Under half a day with approved inputs |
| General codec upgrades | v1.1 or later | 3–5 days for comparisons |
| Large-file refactors | Separate v1.1 project | 1–3 days per boundary |

Suggested GitHub description

> “Desktop HDR photo editor for RAW and rendered images. Grade HDR and SDR, proof the result and export gain-map JPEG or AVIF, or direct HDR JPEG XL.”

Keep the existing topics and consider `photo-editor`, `raw-processing`, `gain-map`, `ultra-hdr`, `jpeg-xl`, `webgpu`.
Use rights-cleared photographs on the qualified interface. Show Library,
HDR Grade, HDR/SDR comparison, local masks, Film Look, Proof and Export.
Check for private filenames, paths and metadata. Keep links pointed at the
public release until the new downloads exist. Prepare changes locally for
Steve’s approval.
