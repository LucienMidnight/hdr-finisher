# V1.1 · Bake expensive effects for smoother Grade navigation

**First project after v1 ships.** Steve, December 22, 2026. Start from the
qualified v1 build. Keep this work separate from the [v1 release](v1-stabilization.md#v1-work-order)
and the [large-file refactors](../code-map.md#after-v1). The designs below
are experiments. No change to v1 hardware requirements, output or budgets.

## What Steve wants

Aim for **30 visible updates per second** during slider drags, zoom and pan
on the 8 GB Neo. Steve finds most sliders acceptable around 20 today.
Start with zoom, especially zooming out after an edit. A processing wait
when enabling a heavy effect is acceptable if subsequent edits and
navigation reuse the result. Report what that wait buys the photographer.

**Reconsider what each algorithm does.** Steve is happy to replace an
expensive method with a simpler one that gives an equally good or better
artistic result. Compare the pictures before committing to the old maths.
Give real detail, texture, colour and artefacts particular scrutiny in Denoise.
Show Steve representative crops and motion before adopting a changed look.
Keep the chosen result consistent across preview, Library, Proof and export.
Protect existing 1.0 projects and discuss any change to their appearance
before shipping it. Keep current parity checks, HDR ceilings and memory limits.

## Start here

1. Replay the [heavy Neo grade](../v1/scorecard.md#neo-grading-replay--v1-114)
   on the released build. Also replay the [cold zoom and Film sequence](../performance-table.md#december-21-2026--cold-zoom-and-film-handoff-on-the-neo).
   Include the first zoom after enabling Denoise, a large zoom-out to an
   intermediate size, a reversal, new territory and a repeat after a pause.
   Repeat with a light grade. Separate motion from time to sharp detail.
   Steve deferred [V1-115](v1-stabilization.md#december-23--v1-115-warning-check-deferred)
   on December 23. If macOS warns during the heavy replay with Scopes
   closed, capture both host readings and process charges through the next
   zoom, pan and revisit. Check the 2 GB reserve and preserve the earlier
   1.164 GB failure for comparison.
2. Inventory each intermediate result. Record its inputs, size, resolution,
   current lifetime, location, reuse count, reason for rebuilding and time
   to compute, save and restore it. Trace a real miss through to the screen.
   Start with [existing cache ownership](../code-map.md#clean-grain-upload-ownership-v1-042-december-14-2026)
   and [disk allowances](../../product/modules/memory-and-caches.md#5-disk-allowances).
3. Prototype a complete denoised image **before creative grading** for one
   active photo. Use existing Grade for the remaining work. Compare the
   same gestures with and without the bake, including the initial cost.
   Then try the single luminance map for Film grain independently.

## First prototype · Denoise

Think of a baked simulation. Calculate once, reuse it until one of its
actual inputs changes, and keep cheap controls live. Distinguish measuring
noise, reconstructing clean colour and adding creative Film grain.

* **Baseline.** Clean Grain already packs editable corrections and can
  reuse overlapping native tiles. Its temporary disk path uses 16 bytes
  per pixel, about 678 MB for the 42.39 MP Sony. Deep Clean can keep the
  filtered sensor at four bytes per pixel. Further development, assembly
  and reduction still cost time. Find which work survives a change of zoom.
* **Compare two representations.** A finished, full-resolution denoised
  image is cheaper to read but fixes the Denoise settings until a rebuild.
  Packed corrections or independent maps can keep selected sliders live.
  Test signed corrections, greyscale where sufficient, independent values
  packed into channels, and lossless compression. Measure precision in dark
  HDR areas and colour edges. A brightness map alone cannot restore colour.
* **Reuse across sizes.** Compare tiled native storage alone with native
  plus a small complete Fit and selected intermediate levels produced in
  the same pass. Read the visible tiles with enough neighbouring pixels
  for filters. Check reduced results against the approved sampling at each
  scale. Keep only useful levels. Avoid a second full image in RAM.
* **Invalidation.** Exposure, HSL, Texture and Film edits should reuse a
  valid upstream bake. Test changing source, repairs, RAW settings, geometry,
  lens correction, method, Denoise parameters and authored SDR separately.
  A change downstream of a stored stage should leave that stage intact.
  Include recipe version and source identity. Exercise undo, rapid switches,
  cancellation, reopen and eviction. Only complete, current data may appear.
* Compare automatic preparation with an explicit **Bake** action or icon
  for Denoise or Film Look. Show cost, progress and when a rebuild is needed.
  Preserve the editable recipe and original. A Film bake of finished pixels
  becomes stale after an upstream edit. Prefer reusable components where
  they avoid this. Decide on UI after measuring the benefit.

## Scratch storage · how much should live on disk?

Steve accepts **local SSD scratch as a v1.1 minimum on every machine**.
Photos may stay on HDD, DAS or NAS. Default to the user's local system
drive, normally C: on Windows, in an application-owned writable folder.
Explore a location setting for another SSD, a size limit, usage display
and safe clearing. Keep scratch independent of originals and sidecars.
Decide the allowance and retention policy from evidence with Steve.

* Audit existing scratch, scene caches, protected previews and duplicate
  data first. Count bytes per photo, peak temporary space, bytes written
  per session and what survives close, restart and a recipe change.
* Compare recomputation, warm memory, SSD reads after RAM eviction, and
  reopening after restart. Distinguish OS file-cache hits from actual disk
  reads. Compare compressed and uncompressed tiles, random pan reads and
  sequential Fit reads. Include decompression, upload, queue waits and
  file-backed memory in the result. Measure the number of reuses needed
  to repay preparation and writing.
* Test the Neo's internal SSD, then Steve's Windows desktop with originals
  on its HDD DAS and scratch on the system SSD. Compare with local originals
  on that desktop. Try HDD scratch as a diagnostic and NAS originals when
  available. Record connection, drive and free space for each run.
* Test normal and constrained RAM, repeated photo switches, low disk space,
  a missing or read-only scratch drive, interrupted writes and recovery.
  Reserve space first, publish complete files atomically, discard corrupt
  entries and rebuild safely. Keep reads bounded and interruptible. Reclaim
  only disposable, unused files. Preserve originals and protected previews.
  Keep the Neo's 4 GB app, 2 GiB GPU and 2 GB available-system-memory rules.

## Film Look · Steve's single-map experiment

Today colour grain can cache several responses per layer and interpolate
according to film development. The complete three-layer table at 24 bytes
per pixel would be about 1 GB at 42 MP. The current renderer limits coverage
and also uses a smaller cache. A single 8-bit map would be about 42 MB
before compression. These are storage estimates, not measured savings.

1. From the original developed RAW, bake **one whole-image luminance map**
   showing where shadows and highlights lie. Try full resolution first,
   then smaller maps and different precision. Define the equivalent input
   for rendered files. Keep the map aligned through crop and rotation.
2. Use one deterministic procedural grain calculation anchored in photo
   coordinates. Combine original luminance with the current local luminance
   after exposure and other edits feeding Film. Use simple curves to vary
   placement, strength and character. Start luminance-only, with no colour
   analysis or bank of precomputed responses. Keep seed and scale stable.
3. Judge shadow lifts, clipped highlights, smooth skies, skin, saturated
   colour, film formats and dark HDR gradients. Check for repetition,
   swimming grain, seams, flicker, strength changes with zoom and loss of
   the desired colour character. Compare Fit and intermediate views with
   a reduced full-resolution result, plus native crops and delivered files.

Separate grain from stock colour, print, scanning, Halation and Bloom.
Try compact stock tables and reusable light-spread maps where their inputs
stay stable. Check which exposure or threshold changes require an update.
The [Film bypass](../performance-table.md#december-22-2026--film-finish-retest-on-the-neo)
alone gave little improvement to Texture dragging. Measure zoom separately.

## Simplify repeated work and keep the whole view coherent

[Global Clarity](../../product/modules/grade.md#december-4-2026--faster-global-clarity)
already uses a source contrast map up to 768 px across with live weighting.
Try the same idea for Local Clarity and compare ordered overlapping masks.
The 48 warm Local analysis passes were six per batch across eight batches.
Four analyse different scales on a reduced grid. Try fewer scales, combining
passes and reducing repeated reads of overlapping tile margins. Time the
combined grade as well as each change. Judge halos, edge detail and texture.

Zooming out can reveal pixels outside the prepared region. A stale grade,
hard boundary or blank area is unacceptable. Evaluate a complete, current
lower-resolution graded preview beneath sharp tiles. Count its cost after
every edit. Until coverage is coherent, keep the existing safe handoff.
Only then try cursor-first sharpening and background preparation nearby.
Neither hides a long wait for a correct picture.

## Decision after the prototypes

Bring Steve a comparison against released v1 with paired pictures and the
same gesture sequence. Show first motion, sustained visible changes, worst
pause, time to correct sharp detail, release jumps, activation, revisit,
reopen, peak memory and disk usage. Record cold and warm runs separately.
Check actual screen behaviour alongside renderer timings. Prioritise a
2× improvement to a meaningful wait or reaching smooth 30 fps. Account for
cost shifted to activation, the next edit, export or background work.
Recommend what to bake, where to keep it, which controls remain live and
what to drop. Record chosen designs in the module PRDs before implementation.
