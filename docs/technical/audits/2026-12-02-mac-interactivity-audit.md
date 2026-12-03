# December 2, 2026 — MacBook Neo Grade responsiveness and RAW open

**Start with native Clean Grain reuse.** At 74% the stress grade drew no new
picture during any measured drag and took 17–23 seconds after release to
settle. A traced Exposure edit spent 8.0 seconds preparing the visible
denoised region on the CPU, then 8.5 seconds in the foreground tile-render
window. At Fit, most controls kept drawing 14–18 pictures a second. The
one large Fit wait was a Clean Grain Amount change, which took 7.1 seconds
to settle even though it drew during the drag.

The shipped change is separate. Opening two 42 MP Sony RAWs got to the
first Grade picture 0.23–0.67 seconds sooner in four paired trials, with
byte-identical developed source pixels.

## Live Grade, ranked by time to settle

MacBook Neo, Apple A18 Pro, 6 cores, 8 GB unified memory, 4,000,000,000-byte
app ceiling. Locked disposable Electron at 1408 × 794 points and 2× DPR.
The GPU preview budget remained 2 GiB. The source was the curated
`DSC00264.ARW` (5320 × 7968 after orientation). Baseline is `ad319bee`.
The supplemental single-gesture rows used the same Grade and Scopes
code and the pixel-identical faster RAW preparation.

The [heavy HDR grade](2026-11-29-pc/heavy-grade.json) was augmented with
Global Red HSL Saturation +35, a hue range centred at 80° (95° width, 22°
softness) and 16 px Edge Feather. A linear gradient Local ran from (0.25,
0.35) to (0.75, 0.65) with fan 0.25, exposure +0.2, HSL saturation +30 in a
120° range centred at 80°, Clarity 35 at 0.25% radius, and Sharpen 30. Film
included Portra 400, Black Pro-Mist, Grain and Halation. Clean Grain started at 70%.
Highlight Compression was bypassed except for the Peak Fit probes.
Histogram was open except for the collapsed-dock row, which also enlarged
the viewport. Fit processed an 858 px long edge with the dock open.

Rows measure the whole stack while dragging a control, **not** that
module's isolated shader cost. First is first changed GPU presentation
after input, observed after GPU completion and an animation callback.
Settle is release to the final exact presentation. Gap is the median
interval between changed pictures during each drag. The table uses
per-gesture medians across the indicated number of trusted pointer drags,
nominally 2.1 s each. At native zoom some pointer calls stalled longer.
Zero pictures/s means no changed picture arrived before release, not a
blank screen. Use 5% as ordinary timing noise and treat single runs as
diagnostic. A slower time on one control can reflect cache state rather
than the control itself.

### Fit

| Rank | Control or condition | n | First (ms) | Pictures/s | Gap (ms) | Settle (ms) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | Clean Grain Amount | 2 | 150.2 | 11.86 | 78.8 | 7137.2 |
| 2 | Exposure, Peak Fit on | 2 | 186.5 | 15.06 | 59.4 | 479.0 |
| 3 | Local mask fan | 2 | 237.1 | 15.67 | 57.7 | 116.5 |
| 4 | Exposure, Peak Fit off matched | 1 | 283.8 | 13.62 | 59.8 | 82.8 |
| 5 | HSL saturation, feather off | 2 | 271.3 | 14.78 | 59.6 | 80.5 |
| 6 | Local Clarity | 2 | 287.9 | 14.87 | 57.8 | 77.2 |
| 7 | HSL edge feather | 2 | 298.0 | 14.24 | 59.3 | 75.6 |
| 8 | Film Print Contrast | 1 | 246.7 | 15.71 | 55.2 | 71.3 |
| 9 | Film Black Pro-Mist | 1 | 287.1 | 16.57 | 53.7 | 59.7 |
| 10 | Clarity | 2 | 285.3 | 14.94 | 59.1 | 58.4 |
| 11 | Exposure, scopes collapsed | 2 | 307.8 | 14.00 | 61.8 | 58.2 |
| 12 | Local HSL | 2 | 301.3 | 14.10 | 60.8 | 56.2 |
| 13 | Exposure | 2 | 269.2 | 16.39 | 52.1 | 51.8 |
| 14 | Sharpen | 2 | 192.6 | 11.65 | 59.7 | 50.0 |
| 15 | HSL saturation, feather 16 px | 2 | 282.5 | 14.90 | 57.4 | 48.9 |
| 16 | Film Grain | 2 | 161.0 | 18.43 | 50.8 | 39.7 |
| 17 | Film Halation | 2 | 261.0 | 17.35 | 54.1 | 39.4 |
| 18 | Peak Fit Detail | 2 | 171.2 | 17.22 | 51.3 | 27.3 |

### 74%

| Rank | Control or condition | n | First (ms) | Pictures/s | Gap (ms) | Settle (ms) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | Film Halation | 2 | 23831.7 | 0.00 | — | 21703.0 |
| 2 | Clean Grain Amount | 2 | 23672.4 | 0.00 | — | 21557.3 |
| 3 | HSL edge feather | 2 | 23296.7 | 0.00 | — | 21098.3 |
| 4 | Exposure, Peak Fit off matched | 1 | 23171.3 | 0.00 | — | 21053.3 |
| 5 | HSL saturation, feather 16 px | 2 | 22658.8 | 0.00 | — | 20525.3 |
| 6 | Exposure | 2 | 22589.2 | 0.00 | — | 20440.6 |
| 7 | Film Black Pro-Mist | 1 | 20787.4 | 0.00 | — | 18646.5 |
| 8 | HSL saturation, feather off | 2 | 20573.3 | 0.00 | — | 18452.7 |
| 9 | Local Clarity | 2 | 20350.3 | 0.00 | — | 18237.0 |
| 10 | Film Print Contrast | 1 | 20263.9 | 0.00 | — | 18146.8 |
| 11 | Clarity | 2 | 19822.6 | 0.00 | — | 17698.4 |
| 12 | Film Grain | 2 | 19777.5 | 0.00 | — | 17693.5 |
| 13 | Local mask fan | 2 | 19721.3 | 0.00 | — | 17617.9 |
| 14 | Sharpen | 2 | 19097.1 | 0.00 | — | 17425.9 |
| 15 | Local HSL | 1 | 19171.6 | 0.00 | — | 17037.9 |

### 100%

| Rank | Control or condition | n | First (ms) | Pictures/s | Gap (ms) | Settle (ms) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | HSL saturation, feather 16 px | 2 | 10873.7 | 0.00 | — | 7556.5 |
| 2 | Clean Grain Amount | 1 | 1168.4 | 0.23 | — | 6748.6 |
| 3 | HSL edge feather | 1 | 5603.1 | 0.00 | — | 3398.3 |
| 4 | Film Black Pro-Mist | 1 | 887.9 | 0.82 | 680.1 | 3218.2 |
| 5 | Exposure | 2 | 1344.5 | 0.39 | — | 3180.0 |
| 6 | Clarity | 2 | 1073.5 | 0.62 | 808.7 | 3128.0 |
| 7 | Exposure, Peak Fit off matched | 1 | 1312.3 | 0.40 | — | 3120.7 |
| 8 | HSL saturation, feather off | 1 | 6171.8 | 0.00 | — | 3068.9 |
| 9 | Local mask fan | 1 | 819.1 | 0.91 | 700.1 | 2899.0 |
| 10 | Local Clarity | 1 | 833.2 | 0.90 | 708.8 | 2852.7 |
| 11 | Sharpen | 2 | 905.5 | 0.81 | 928.8 | 1744.5 |
| 12 | Film Halation | 1 | 835.9 | 0.94 | 1282.4 | 890.7 |
| 13 | Film Grain | 1 | 765.2 | 0.91 | 701.3 | 659.3 |
| 14 | Film Print Contrast | 1 | 716.0 | 1.43 | 685.5 | 658.4 |

Peak Fit on and the collapsed dock did not settle at 74% within the
observation window. Those conditions were not qualified at 100% either.
The 100% Local HSL input did not register, so there is no timing for it.
Several 100% rows are single samples. The Feather-on saturation repeats
settled in 3.37 and 11.74 s, so the ranking there is diagnostic.

### Where native redraw spends its time

At 74%, the baseline Exposure redraw worked on **32 foreground tiles**.
Each 512 × 512 output tile could require a 560 px border on each side
(1632 × 1632 input). The renderer reported 84.9 million processing pixel
visits and 105.3 million HSL selection pixel visits, not distinct pixels.
One redraw had 43 Denoise resolves, one hit, zero native Denoise cores
and zero hits on either the global or Local Detail cache. Its 64 misses
produced 128 Detail analysis passes. Turning off HSL Feather shortened
the 74% saturation settle from 20.53 to 18.45 s, but still drew nothing
during the drag. The slower native route is not a GPU memory allowance
to raise. Its full graph was estimated at 7.2–7.9 GB of logical resources
against the 2 GiB preview budget in the separate trace, hence the tiled route.

At 100%, the visible rectangle was smaller. The first warm Exposure example
needed 18 foreground tiles with 70 cached native Denoise cores and no
resolves. It still had 36 combined Detail cache misses and 72 analysis
passes. Scope work did not explain this stall. The ordinary heavy fixture
has neutral HSL and no Local. Its separate baseline Exposure drags drew
2.0 pictures/s at 74% and 2.7 at 100%, so passing that driver does not
clear the larger stress stack.

The following process costs come from separate probes. They are ranked
within comparable clocks only and should not be added across clocks.

| Rank in 74% wall trace | Process | Observed time | What the clock includes |
| ---: | --- | ---: | --- |
| 1 | Foreground tile rendering window | 8546 ms | 18-tile presentation in the profiled 74% Exposure edit, including waits and overlapping work. The same trace also logged 32 requested/analysis tiles and 128 Detail analysis passes. |
| 2 | Visible Clean Grain region preparation | 7997 ms | CPU route for a 4192 × 2656 region in that edit. Starts after input has finished. Tile uploads and repeated spatial work follow. |
| 3 | Settled scope readback and unpack | 79.2 ms | Separate readback after presentation. Includes 73.6 ms waiting on the GPU and 5.6 ms unpacking. |
| 4 | Denoise model handoff after release | 11.2 ms | Warm model in that edit. Not representative of a cold calibration. |

The separate cold Clean Grain enable at Fit took 7275 ms. Whole-photo
calibration was 1227 ms and reduced-picture generation took 5847 ms.
For warm Fit Exposure in the baseline matrix, median direct GPU render
was 35.1 ms, Histogram payload construction 7.0 ms and direct CPU
encode/submit 0.4 ms. HSL panel updates during HSL drags were about 2 ms
at Fit and 3–4 ms at 74%. CPU encoding and Scopes are not the large waits.

The shader timestamp probe below ranks **non-overlapping GPU timestamp
advances** for the submitted passes over one Exposure gesture per zoom.
Per-pass end timestamps overlap on Metal, so an interval is only counted
from the later of the last seen end or this pass's start. This is trace
attribution, not exclusive shader time or the whole gesture. It omits the
CPU region preparation window and idle gaps. Do not add it to the wall table.

| Fit rank | Pass group | Fit (ms) | 74% rank | 74% (ms) |
| ---: | --- | ---: | ---: | ---: |
| 1 | Finish and presentation | 646.3 | 4 | 690.6 |
| 2 | Black Pro-Mist | 187.0 | 5 | 130.7 |
| 3 | HSL selection and Feather | 156.6 | 1 | 1133.5 |
| 4 | Global Detail and Clarity map | 99.6 | 3 | 778.8 |
| 5 | Local candidate, mask and Detail | 51.3 | 2 | 812.8 |
| 6 | Film spatial effects and Halation | 32.4 | 9 | 18.0 |
| 7 | Base grading | 14.4 | 6 | 53.8 |
| 8 | Film response and scan | 11.9 | 7 | 50.3 |
| 9 | Denoise tile apply | 11.3 | 10 | 12.4 |
| 10 | Scope and peak passes | 4.1 | 8 | 48.8 |

## RAW open, ranked by the baseline stage median

New RAW open used both cleanup toggles at the default speck threshold of
2.5, Opposed Colour highlight reconstruction, Signed AHD and automatic
Lensfun. LibRaw unpack was
timed directly, not inferred from a progress label. Two timed fresh
Electron/backend sessions per variant and photo in alternating order,
using the same file bytes and warm filesystem caches. The ranked stages
below are for the rotated `DSC00264.ARW`, including distortion and TCA
but no Lensfun vignetting table. Clean Grain is off on a new RAW.

Backend stage ranges are milliseconds. Source indexing includes render
cache preparation (342–382 ms before) and the remaining source fingerprint
and file-backed session work. Lens coordinates are the scheduling phase
marker. The full correction overlaps coordinate batches and remapping,
and background fingerprint work overlaps other stages. The rows are not
parts of an additive stopwatch. First picture arrived 731–834 ms after
the backend preparation duration was accounted for in the baseline. That
remainder includes grant/job setup, polling, activation and first render.

| Rank | RAW stage | Before (ms) | After (ms) |
| ---: | --- | ---: | ---: |
| 1 | Speck cleanup | 1757–1985 | 1377–1413 |
| 2 | Signed AHD demosaic | 935–981 | 984–985 |
| 3 | Opposed Colour highlight reconstruction | 794–874 | 862–887 |
| 4 | Lensfun distortion/TCA remap | 787–861 | 841–844 |
| 5 | Final source fingerprint and indexing | 768–784 | 754–762 |
| 6 | Hot-pixel cleanup | 537–621 | 601–615 |
| 7 | Source HDR analysis | 454–475 | 477–487 |
| 8 | Orientation | 339–369 | 364 |
| 9 | Camera RGB to ACEScg | 183–186 | 184–188 |
| 10 | Pre-TCA noise measurement | 181–185 | 192–203 |
| 11 | Bayer noise configuration | 121–132 | 129–151 |
| 12 | Lensfun profile lookup | 72–82 | 66–69 |
| 13 | Camera RGB normalization | 50 | 48–50 |
| 14 | LibRaw unpack | 37–43 | 41–45 |
| 15 | RAW calibration | 38–41 | 43–44 |
| 16 | Sensor fingerprint | 35–39 | 38–41 |
| 17 | Transport diagnostics | 27–29 | 30 |
| 18 | Source metadata inspect | 9–42 | 7–10 |
| 19 | Lensfun coordinates phase marker | 4–5 | 4–5 |

## What changed

**Keep the RAW speedup.** Two Bayer phases of the same strip now run together
on the existing import pool when that pool is active. Their outputs and
light-evidence samples occupy disjoint positions. Light protection still
runs after all four phases. The pixel math and row-strip boundaries are
unchanged. A serial caller still uses the same calculation serially.

| Pair | RAW | Speck cleanup (ms) | Backend prepare (ms) | Action to first picture (ms) | Less wait | Sampled whole-app peak (GB) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | DSC00264.ARW | 1757 → 1377 | 7042 → 6908 | 7877 → 7646 | 2.9% | 1.440 → 1.334 |
| 2 | DSC00264.ARW | 1985 → 1413 | 7592 → 7026 | 8322 → 7773 | 6.6% | 1.703 → 1.379 |
| 3 | DSC05622.ARW | 2171 → 1540 | 6786 → 6160 | 7581 → 6913 | 8.8% | 1.470 → 1.204 |
| 4 | DSC05622.ARW | 2160 → 1530 | 6755 → 6288 | 7518 → 7045 | 6.3% | 1.411 → 1.191 |

Speck cleanup fell 22–29% and all four screen waits improved (median paired
improvement 6.5%). The 2.9% pair is within ordinary timing noise by itself.
Memory figures are peaks of one-second physical-footprint samples of the
Electron process tree. Scratch for a second phase is temporary, so the
lower observed process-tree peaks do not imply that parallelism uses less
scratch. Separate untimed parity runs hashed the full developed ACEScg
float32 bytes after Lensfun. Source analysis and the repair counts matched
exactly as well.

| RAW | Tamed sensor samples, both versions | Matching developed source SHA-256 |
| --- | ---: | --- |
| `DSC00264.ARW` | 82,284 | `eaf41bc425c822e01bab1e346254acaf71c2243e98cd9b39c399d0d86d4798a4` |
| `DSC05622.ARW` | 434,022 | `b23238dc87d952881c9653f43a27e52e23469a5678dd19434d728eace07fa6aa` |

**Do not keep the Scopes candidate.** Selecting the two exact brightness
ranks without sorting all pixels reduced Fit Histogram calculation time.
But the Exposure drag pace and first-picture wait did not improve
repeatably, and settle samples overlapped. At 100% there was one changed
picture per drag with either version. Both implementations returned
identical payloads on a captured GPU sample across HDR/SDR, Histogram,
Waveform and Vectorscope, in RGB and luma modes (12 comparisons). The
fixed-grade 192 × 128 point screen crop matched within each zoom across
all trials. The paired run peaked at 3.916 GB sampled whole-app physical
footprint.
No Scopes or Grade code ships from the trial.

| Control | Zoom | Drags per variant | First (ms) | Pictures/s | Median gap (ms) | Settle (ms) | Scope payload (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Exposure, Histogram open | Fit | 3 | 82.7 → 82.5 | 16.06 → 16.13 | 61.3 → 63.2 | 76.3 → 40.0 | 8.60 → 5.35 |
| Exposure, Histogram open | 100% | 2 | 1285.2 → 1229.3 | 0.40 → 0.41 | — | 3152.0 → 3122.5 | 6.60 → 5.60 (1 before, 2 after payloads) |

At Fit the settle ranges were 38.7–81.5 ms before and 38.8–75.1 ms with
the candidate. One paired run got slower and the live frame gap did not
improve. The result does not warrant changing the exact readout path.

## What to try next

These are estimates for the whole wait, not benchmark results. They are
not additive. Keep finished pixels identical and the whole app below 4 GB.

| Priority | Next experiment | Estimated user-visible benefit | Trade-off and memory | Effort |
| ---: | --- | --- | --- | --- |
| 1 | Reuse native Clean Grain cores for the visible region plus the HSL/Detail borders. If the region does not fit, qualify streaming smaller exact chunks before going to the CPU region. | Seek 4–8 s off the 74% stress settle and a first updated live picture. The profiled CPU region alone took 8.0 s. | Engineering only. High risk of competing with reduced levels for RAM. No increase to the cache or app ceiling. | 3–5 days |
| 2 | Pass each stage only the pixels its next consumer needs. Measure Local and global Detail halos separately and hold exact HSL coverage through colour-only edits where inputs still match. | Seek another 2–5 s at 74% and 0.3–1 s in the warm 100% example. The 74% trace attributed 2.7 s of GPU advances to HSL and both Detail groups. | Engineering only with exact crop/edge agreement. Should reduce scratch traffic. Medium memory risk from holding coverage, high seam risk if cropped too far. | 3–6 days |
| 3 | Reuse Clean Grain work that is upstream of Amount, and rebuild only the part that depends on the final value. | Seek 1–3 s off the ~7 s Fit Amount settle. | Engineering only if upstream reuse is exact. Retained intermediates can raise memory. Blending two finished strengths would change the look and is not part of this proposal. | 3–5 days |
| 4 | Test a bounded live picture of the current grade, then replace it with the same exact native picture. Only consider if the exact route still cannot draw during a drag. | Aim for an updated picture within 250–500 ms instead of no changed picture during the 74% gesture. Exact settle may be unchanged. | UX trade-off. Temporary softness only, never an older grade labelled current. Low-to-medium memory if it shares an existing reduced level. | 2–4 days |
| 5 | Investigate an exact strip-local hot-pixel cleanup with the same boundaries and a fixed scratch bound. | Seek 0.15–0.30 s off RAW open in cases like the 0.54–0.62 s hot-pixel stage here. | Engineering only. Use the existing worker pool and avoid simultaneous large scratch. | 1–3 days |
| 6 | Orient as Signed AHD stores its result on rotated RAWs and avoid a second post-correction copy when publishing the mapped source. | Seek 0.2–0.6 s off rotated RAW opens. The measured orientation was 0.34–0.37 s. | Engineering only. Likely lowers RAM. Check odd and transposed edges and owned lifetime for delivery. | 2–4 days |

Keep Signed AHD as decided. A new demosaic is a visual decision and would
not fix native grading. Reducing scope updates is also a UX trade-off and
does not address the measured 74% critical path.

## Verification and limits

The full fast suites passed on the final files. Node reported 1,777 passed
and one skipped. Python reported 5,364 passed, 126 skipped and one
non-strict unexpected pass across the parallel and serial phases. The
existing strip-seam parity check now exercises both serial and parallel
cleanup without adding cases to the inventory.

The locked `tests/performance/grade-heavy-zoom.js` check passed at Fit,
30%, 45%, 60%, 74%, 80% and 100%. It reported zero blank or lone-patch
frames, zero stale zoom samples and a 3.427 GB peak whole-app physical
footprint across 321 samples. The separate HSL and Local stress matrix
also had no blank or lone patches, but its baseline Fit Clean Grain
Amount probe observed four frames briefly tagged exact against a
different grade key. The standard fixture result does not clear that
stress finding.

The augmented 74% stress run also had two samples above the 4 GB
ceiling, peaking at 4.154 GB around 57 seconds into the run and well after
RAW open.
A short replay of the same setup with the serial RAW path reached 3.914 GB.
At the 4.154 GB peak, the GPU helper held 2.781 GB and the backend held
0.599 GB. These are different snapshots of the Grade workload, not a proven
memory delta from RAW cleanup. The augmented recipe is not qualified
against the 4 GB limit. Keep memory capture on when investigating native
Denoise reuse and overlapping tiles.

## Stage 1 — Native Clean Grain core reuse

The replay at `82784f66` found two different stalls. On the GPU, a
74% HSL edit briefly reduced the halo from 560 to 492 pixels. Its 70
already-ready cores occupied 293.6 MB, just above the recomputed
284.5 MB allowance. All 18 foreground tiles and six Clarity chunks
were covered, nothing was pending or missing, and there were no
reused tiles inflating that count. After the refusal, the padded redraw
needed 348.7 MB against 304.0 MB with 18 missing cores. It fell back
to 44 overlapping regional resolves. The probe's approximate coverage
flag used an overestimate of the Denoise margin. The first rejection
was the budget, not missing input. Both plans held the raster region
`(0, 1906, 5320, 4380)` and were not cache-only.

The forced CPU route was already prepared by the time the paired
74% run reached its first warmup request, unlike the separate cold
8.0 s preparation trace above. The warm drags still transferred 2.08,
2.01 and 1.74 GB of overlapping inputs. The backend had already written
the requested native pixels to scratch. The repeated work was getting
those same bytes to the renderer and applying them over every halo.

Stage 1 keeps one reconstruction lattice per frame. On the GPU, the
existing pack and blend now run once per 512 × 512 core, caching the
same half-float pixels the Grade graph used to read from its blended
halo. The 74% footprint fell from 348.7 MB to 174.3 MB for the padded
88-core view. Cache-only reads can release the duplicated original ROI
when no mask needs source pixels. A changed halo retires the previous
working graph before allocating its replacement when the queue is
idle. Neither change calls for eviction of the separate reduced
Clean Grain pictures.

On CPU fallback, the browser requests native 512 × 512 packed fields
in pairs. Edge cores are clipped to the physical frame and transport
staging is charged until the upload fence. HSL, Clarity and Grade tiles
assemble their inputs from those same cores. The backend still uses
its own scratch lattice. The raw packed field test stitches across
both 512 boundaries and both short physical edges and compares bytes
with the original halo read. If the CPU core set cannot be admitted,
the native draw refuses rather than downloading a batch of packed
halos. A temporary GPU calibration failure can refresh stale headroom
outside a drag before using the existing retry. Permanent failures do
not retry on the same device.

The GPU rehearsal had zero regional resolves on all six warm drags.
See the [paired timings](../performance-table.md#december-2-2026--stage-1-native-clean-grain-macbook-neo)
for first picture, live pace and release-to-exact settle. A warm 3984 px
reduction served the GPU 100% → 65% step. Film halo reach, the
200 MB HSL coverage cap and the 4 GB whole-app ceiling did not change.

### Stage 1 verification

The ordinary heavy-zoom driver passed Fit and 30–100%, with no blank,
lone-patch or stale zoom samples. The whole app peaked at 2.940 GB
over 378 samples. The GPU 74% stress screenshot matched the saved
baseline byte for byte. The original 100% screenshot followed timed
drags whose last control values could differ by run. A fixed-grade
100% replay matched the baseline PNG and all 1,762,332 raw
half-float pixels in a paired direct-from-Fit capture. The CPU renderer
matched its own baseline exactly at both 74% and 100%, including all
4,983,652 raw half-float pixels. The two algorithms are not byte-identical
to one another, as already seen in their baseline captures. After Stage 1
their finished HDR agreement was ΔE ITP mean/p99 of 0.0055/0.143 at 74%
and 0.0058/0.147 at 100%.

A separate pressure probe exposed the old whole-photo path when Fit had
fallen back to the backend and a zoom intent had no premeasured rectangle.
That run reached 4.297 GB with no native plan. The final code honours the
bounded zoom intent and requires a region for native CPU preparation.
With backend Fit and a missing request rectangle explicitly forced, the
paired reference drew native cores with zero full native source transfers
and peaked at 3.491 GB. Its 19.77 s first 74% picture includes the cold CPU
preparation from that forced starting state, not the warm redraw timing.

The Global HSL delivery check passed the renderer agreement and
encoded ceiling checks. Each route's full-size Proof was byte-identical
to its export. The separate 50 MP `grain-large-photo-parity.js` driver
timed out at the CPU SDR Fit transition after the same six captures on
both Stage 1 and `82784f66`. That driver did not reach its aggregate
comparison, so it does not certify Stage 1.

The final Node suite passed 1,780 with one skip. Python passed 5,364
with 126 skips and one non-strict unexpected pass. The packed-core seam
check passed in that suite. Stage 2's Film halo work is untouched.

## Stage 2 — Bounded HSL and stage-local Film

The HSL cap now compares what will be held **after** a scratch-to-view
swap. The allocator still charges positive growth conservatively. A stale
foreground view waits for its retirement fence before admission. At 74%,
both Saturation drags in the 2a-only check hit the view at a 560 px halo
with no refusal. One Exposure drag initially switched to per-tile
scratch on `fits-cap`. The scratch retirement now takes the foreground
fence too. During the Stage 2 matrix, no 74% GPU Exposure drag switched
routes. At 100% one drag fell back once on shared-memory headroom and
returned to the view. That was a pressure refusal, not a stale key
triggering an allocation on top of retiring scratch.

Live Grade takes a bounded half-float copy of the post-Local picture,
then finishes Film on the existing foreground tiles. The first phase
fills only the intersection of each 512 px core and the Film input
rectangle. Its tiles never update the presented-tile cache. The full
composed reach is still available to source fetching and native Denoise.
With the augmented grade at 74%, the shared work texture dropped from
1632² to 1208². A typical live draw had 40 upstream and 18 Film tiles,
a 67.3 MB intermediate, and separate 45.2 MB HSL coverage and 56.2 MB
band scratch. Local gradients made no backend mask-tile requests.

The live halo stayed in one 64 px bucket during the 74% Edge Feather
replay. The live tile graph did not resize between Feather ticks. A
changed Feather recipe still rebuilds its exact HSL view and temporary
selection bands. This check does not establish zero HSL allocations.
Detail and Mist results keep their input identity checks. Bucketing does
not make a changed input valid in an old cache.

### Why one 100% Exposure drag settled slowly

The 4.62 s result from Stage 1 was not a stable 100% penalty. A slow
`5cf0135d` replay took 5.73 s from release at 100%. It completed a
15-tile live draw with six Clarity chunks, then an 18-tile padded redraw
with only two new Clarity chunks. Those draws took 1.97 and 3.83 s.
At 74% the last draw of a comparable replay was 18 live tiles with
six chunks and took 1.57 s. The slower route did not refill more of the
Clarity map. It did one more, wider-footprint draw after release.

The separate timestamp replay did not reproduce the slow 100% settle.
It finished its 15 live tiles and six Clarity chunks before release
and was exact 17 ms later, compared with 1.46 s after release at 74%.
Both zooms reconstructed zero native Grain cores during that replay.
Over the whole gestures, non-overlapping GPU timestamp advances were
2.52 s at 74% and 1.71 s at 100% for global Detail and Local passes
together. Clarity map passes were 77 and 54 ms, respectively.
These are GPU trace totals, not additive parts of the release wait.
That supports the extra redraw explanation and rules out a larger
Clarity refill in the observed slow 100% case. It does not recover
per-pass attribution for the original 4.62 s sample.

The [paired control replay](../performance-table.md#december-2-2026--stage-2-hsl-and-live-film-macbook-neo)
includes the faster live cadence and the slower exact releases on some
controls. The 74% CPU Saturation, Clarity and Halation replays often took
the unchanged, padded 32-tile route on release. A later trace of
`63112c37` distinguished the viewport expansion and route change from
misses in each individual cache. See Stage 2c below.

### Settled peak readback

The ordinary foreground `peakTarget` scans every pixel in each tile's
valid halo. Its value is returned in `metrics.exactPeak` and exposed
through the renderer's diagnostics. The normal viewer acceptance path
does not use that value for either the picture or the scope panel. The
awaited readback does also pace the render queue.

The same reduction code has **separate** consumers. `measureEditingPeak`
aggregates its own bounded analysis patches. `measureExactScopePeakInner`
uses that result for the scope's Peak estimate and editing measurement
evidence. Proof and Export use the evidence for comparison warnings
against their own measurements, not to set output pixels. The
`highlightAnchorOnly` route consumes its own pre-compression reduction
to cache a Peak Fit anchor and drive the shoulder. Peak diagnostics and
tests also read the metric directly. None of those are the ordinary
settled Grade draw's returned peak. Stage 2 leaves the settled draw and
all explicit peak requests on the original path so changing the
reduction domain and its backpressure can be considered separately.

## Stage 2c — One exact path for bounded Grade

A release that needed a redraw could restart on a different graph even
though the zoom and visible rectangle had not moved. In the 74% trace
on `63112c37`, the guarded 18-tile live picture (40 upstream tiles)
was followed by a 32-tile, uncropped refinement. The old 1208² graph
was fenced and retired before creating the 1632² graph. CPU-prepared
Clean Grain's packed assembly grew from 968² to 1632². The GPU colour
reconstruction kept a 512² assembly shape, but rebuilt that texture
with the graph. Specific slow releases from that trace:

| Clean Grain preparation and drag | Refinement draw | HSL view reused | Detail misses | Mist tile hits / requests | Denoise resolves |
| --- | ---: | --- | ---: | ---: | ---: |
| CPU 74% Saturation | 5.04 s | No | 64 | 0 / 32 | 0 |
| CPU 74% Clarity | 4.68 s | Yes | 64 | 0 / 32 | 0 |
| CPU 74% Halation | 5.15 s | No | 64 | 0 / 32 | 0 |
| GPU 74% Local Clarity | 5.11 s | No | 32 | 0 / 32 | 0 |

All four refinements invalidated the Mist frame key. Three did not
reuse the HSL view, but the slow Clarity release did, so HSL
reallocation alone does not explain the wait. None of these four
reconstructed Denoise cores. They rebuilt the assembly surface and
read more of the existing cores. In a separate CPU 74% Exposure
release, the wider route did upload 18 missing prepared cores.
These are observed timings and misses for selected redraws, not
medians or an attribution of all Stage 2 waits.

Ordinary bounded Grade now uses the same bucket and split Film path
at live, settled and refinement tiers. A stationary release can use
the same guarded visible area as its drag. Navigation still pads the
view, and the pan cache never marks a partly drawn tile as complete.
Whole-frame catch-up remains single-phase. The explicit peak,
Peak Fit, Proof, Export and diagnostic viewing paths retain their
original reduction rules. The ordinary draw no longer copies the
unused peak grid, but still waits for submitted GPU work before ending
the generation. The temporary Film input remains charged through its
retirement fence. Upstream coverage includes the adaptive Denoise
read margin unless the pixels come from prepared cores.

The permanent GPU test reads the actual retained RGBA16F bytes at 74%
and 100%, top-left and bottom-right, with Mist, Halation, Scatter,
Structure, Scan sharpening, global Texture, HSL Feather and
Local Clarity. It found a Stage 2 warm-cache bug: Texture's edge
guide samples outside the composite rectangle, but a packed-band hit
only copied the composite rectangle. Cold draws filled the wider
rectangle and matched. With the hit copying the correct read
footprint, all 9,721,564 visible pixels matched the uncropped,
forced-single-phase reference at each of the three Grade tiers in
the padded-reference to guarded-view comparison. It also asserts that
live, settled and refinement draws use the same graph and Denoise
assembly objects. This pass sampled a 3.585 GB app footprint peak.

The [paired replay](../performance-table.md#december-2-2026--stage-2c-exact-grade-release-macbook-neo)
recorded 28 graph and assembly replacements after baseline releases and
none after Stage 2c releases. All 30 candidate release refinements used
the 1208² graph. Some still needed new HSL or post-HSL data for a
different final slider value. For example, 74% Local Clarity refinements
reused the HSL view and had zero Detail misses in both Grain routes,
while changes to Saturation still invalidated downstream Detail and
Mist. That is input invalidation, not a tier switch. Peak whole-app
physical memory across the two candidate matrix runs was 3.590 GB.
The baseline CPU run sampled 4.141 GB once during Saturation.

The standard heavy Grade driver reported zero blank, stale or lone-patch
samples in 33 actions through Fit and 30–100%. A warm 100% → 65% return
used the retained 3984 px reduced Clean Grain level and showed the exact
view in 206 ms with no Denoise resolves. Whole-app physical footprint
peaked at 2.969 GB across 321 samples.

The exact scope check still matched Direct at both tile sizes, preserved
the viewer and scope source, and displayed “Peak (estimate)” or “Peak
(preview)” according to measurement availability. The bounded Peak Fit
driver also passed HDR and SDR maximum and robust anchor checks after
relinking a disposable copy of the protected fixture to the matching
Mac RAW. Global HSL delivery
passed renderer agreement, the encoded HDR ceiling and byte-identical
Proof/Export on both delivery routes. The separate full-size delivery
run sampled **4.062 GB**, failing the whole-app memory gate even though
the delivery assertions passed. That run uses Fit and the delivery path,
not the bounded Grade path changed here. Delivery memory is not cleared
by this audit.

## Stage 3 — Exact Clean Grain slider responsiveness

Native Grade stores up to one temporary packed Color Splotches set while
the slider is down and the correction is already enabled. Its key
includes the source, calibration and reconstruction controls, but not
the strength of the final colour blend. HSL, Clarity and finished pixels
still key on that strength. If the view fits the original allowance, the
renderer retires the stale blended set before allocating the packed
cores. The final colour is blended back into the original half-float
format in budgeted batches on release. A cancelled, moved or evicted
view drops the temporary set. Fit and CPU-backed preparation keep their
existing routes.

The [paired drag timings](../performance-table.md#december-2-2026--stage-3-clean-grain-controls-macbook-neo)
cover Fit, 74% and 100% in both grades. Native counts below are the union
of foreground read halos and Clarity chunks, with no extra cache padding.
MB are decimal. The budget comes from the draw's existing native allowance
and can change with other resident resources. Fit does not use native cores.

| Grade and zoom | Amount baseline live / settled | Splotches baseline live / settled | Stage 3 Splotches view and decision |
| --- | --- | --- | --- |
| Standard 74% | 40 / 60 cores, 83.9 / 125.8 MB vs 194–206 / 275–286 MB | 60 cores, 125.8 MB vs 271–278 / 271 MB | 40 cores, 167.8 MB packed vs 180–185 MB. Admitted. |
| Standard 100% | 35 / 40, 73.4 / 83.9 MB vs 210–280 / 278 MB | 40 cores, 83.9 MB vs 277–302 MB. No separate settle plan. | 35 cores, 146.8 MB packed vs 265–267 MB. Admitted. |
| Stress 74% | 70 / 88, 146.8 / 174.3 MB vs 202–219 / 293–309 MB | 88 cores, 174.3 MB vs 285–286 / 286–295 MB | 70 cores, 293.6 MB packed vs 179–186 MB. Blended fallback. |
| Stress 100% | 63–70 / 70, 132.1–146.8 / 146.8 MB vs 222–293 / 231–291 MB | 70 cores, 146.8 MB vs 290 / 293 MB | 63 cores, 264.2 MB packed. The roughly 264 MB allowance did not cover both the set and a release output slot. Blended fallback. |

A 225 ms hold on a fit-dependent slider can start calibration without
touching the live selector. Any newer Denoise slider input aborts that
speculative work. A matching in-flight fit is shared on release.
A Grade-only second strip texture can be admitted without increasing
the two upload slots or changing the order of partial reductions. A
shrink or delivery cancels the warm-up before its own work begins. The
resident Export/Proof calibration still follows its original route.
A Fit-sized provisional Denoise picture cannot be accepted as exact for
the next Grade key. The paired replay found 63 frames tagged exact
against a different Grade key, including two at Fit, and none after.

A separate fresh-Fit timestamp replay loaded the `3d3ca0b5` renderer.
Among the 36 reduction submissions, non-overlapping Metal timestamp
advances were 3.40 s for adaptive reconstruction and Grain Evenness,
1.84 s for colour cleanup and packing, and 0.45 s for resizing. This
breakdown omits transport, calibration, Grade and gaps between work.
The instrumented gesture took 8.16 s from release to exact. It is a
diagnostic, not a timing-table trial.

### Stage 3 parity and memory

The standard-grade GPU byte check compared cold blended draws with the
packed gesture and its converted output for strengths 0, 0.37 and 1.
At both 74% and 100%, on both physical corners, every retained
half-float core and visible half-float picture matched. After release,
pointer cancellation, zoom or session replacement there were zero
temporary packed core bytes. The same probe matched Fit's packed
reduced texture and every calibration coefficient after an Amount edit
against a cold run without prefetch. Release joined the warm work and
logged a cache hit. The byte run peaked at 3.951 GB across 362 samples.

The Film spatial driver now exercises Local Texture and requires
global Detail hits on both settled and refinement draws. It matched
all 9,721,564 visible pixels at each of the three tiers. Its forced
reference and readback run sampled **4.093 GB once** despite passing
the pixel assertions, with 1.105 GB in the backend and 2.401 GB in
the GPU helper at that sample. That run does not clear the memory
ceiling. The paired normal control replays peaked at 3.763 GB.

The ordinary heavy-zoom driver passed 33 actions with no stale, blank
or lone-patch samples. The warm 100% → 65% step showed the held
3984 px reduction in 203 ms with no new resolves. In an extra warm
74% check no Denoise cores rebuilt on Exposure, HSL Saturation or
Clarity. HSL Saturation and Clarity reused the HSL view on all four
foreground draws each. Exposure reused it on the first draw, then
recomputed coverage for changed HSL inputs. The combined run peaked
at 3.456 GB across 359 samples.

The calibration and reduced-picture bytes are qualified, but the
time saved by prefetch alone was not isolated from parallel Grade
work.

After the Stage 3 review fixes (`e73ee215`: flushing deferred Denoise
saves on session switch or `pagehide`, checking the packed Color
Splotches budget before evicting warm blended cores, and cleaning up on
`lostpointercapture`), the locked full-size Global HSL Export/Proof
driver (`tests/hsl-selection-delivery.js`) passed on MacBook Neo
(neutral HDR ΔE ITP 0.0237 / 0.0642, SDR ΔE 2000 0.0139 / 0.0526, GPU
peak 981.52 nits; Global HSL HDR ΔE ITP 0.0268 / 0.1025, SDR ΔE 2000
0.0135 / 0.0518, GPU peak 1000.00 nits; GPU export 8.16 s / 11.67 s).
That standalone driver run did not sample whole-app RAM, so the Stage 2c
4.062 GB delivery memory sample and the 4.093 GB forced Film reference
sample remain open items outside normal Grade dragging.

The fast suites passed with 1,790 Node tests and one skip (after
`e73ee215`), and 5,364 Python tests, 126 skips and one non-strict
unexpected pass.

## Phase 0 — Exact Grade research

Reduced Clean Grain can skip the raw mip. Its textureless metadata used
to reach the HSL cache's texture-keyed WeakMap and throw after reduction
had already succeeded. Matching the atlas to the resolved reduction
and its blend strength removed the exception. JavaScript exceptions no
longer permanently mark the photo's GPU Grain preparation invalid.
Both 3984 px and 2817 px warm zoom-outs stayed on GPU reduction with
Global HSL active. [Paired timings](../performance-table.md#december-2-2026--phase-0-exact-grade-macbook-neo).

Bounded Grade groups adjoining cores without widening cache entries or
the Denoise allowance. Phase A still never accepts a presented tile. Both
phases use the same scratch graph on release. Texture keeps its original
arithmetic and HSL keeps its full-float fields and guide. Bounded Detail
loads a precomputed float32 log-luminance plane for horizontal blur.
Sharpen-only no longer computes or reads Texture bands.

On the MacBook Neo the permanent Film spatial check matched **9,721,564
visible half-float pixels per tier** at 74% and 100%, in both physical
corners, with zero graph or Denoise assembly replacements across live,
settled and refinement. The separate same-photo comparison against
`3bf0a21c` matched every captured half-float byte at Fit, 100% and 124.1%
with Global HSL, Texture, Sharpen, Clarity, Clean Grain and Film active
(4,011,506 pixels). The ordinary heavy-zoom driver found zero blank,
stale or lone-patch samples over 25 actions through Fit and 30–100%.
The highest app physical footprint sampled across the candidate checks
was **3.591 GB** in the permanent Film test.

At 124.1% the 15-core replay ran HSL + Detail as five or six rectangles.
It removed 21–22% of haloed graph area, not the proposed 3–4.5 MP target.
The warm Grain gesture improved from 401 to 354 ms between completed
draws, while the no-Grain repeat stayed within the 10% cadence band.
The larger attachments slowed HSL-only in the first 15-core rehearsal,
so the final code retains the small graph when there is no repeated
Detail or Film work. Steve's original 1.4 MP viewport and grade were
not replicated exactly. The slower no-Grain HSL + Detail release in
this replay is still open for a real-session check.

The fast suites passed with 1,798 Node tests and one skip, catalogue
in sync, and 5,364 Python tests, 126 skips and one non-strict unexpected
pass.

## Phase 2 — Multiscale HSL candidate

The shared Global HSL and Local hue selection uses a Darktable-style
float32 half-grid guided fit, native-brightness reconstruction, half-grid
Shift and quarter/eighth-grid Feather. On the MacBook Neo, the isolated
GPU/CPU engine check measured exactly zero tile and band seams. Its largest
sampled coverage error against CPU was 0.00000592 on a 0–1 scale.

Full-size Ultra HDR JPEG on `IMG_0114.CR2` passed the unchanged finished
renderer gates on the GPU and forced CPU. Proof matched Export byte for
byte on each route. Finished and decoded peaks stayed at or below 1000 nits.
The decoded-pair and own-source JPEG differences are diagnostic and do not
replace the finished renderer comparison.

| Case | HDR ΔE ITP mean / p99.9 | SDR ΔE 2000 mean / p99.9 | Finished GPU / CPU peak (nits) | Highest decoded peak (nits) |
| --- | ---: | ---: | ---: | ---: |
| Neutral | 0.0237 / 0.0642 | 0.0139 / 0.0526 | 981.516 / 981.450 | 940.362 |
| Global HSL | 0.0268 / 0.1025 | 0.0135 / 0.0517 | 999.9998 / 1000.000 | 983.793 |
| Local hue | 0.0370 / 0.1806 | 0.0165 / 0.0664 | 999.9999 / 1000.000 | 978.975 |

The delivery driver's image checks passed, but independent 250 ms samples
of the entire app reached **4.332 GB**, over the unchanged 4.0 GB limit.
The neutral-only delivery replay on `be91ea5f` reproduced the overage
before Phase 2 at **4.221 GB** during GPU Proof. This isolates a pre-existing
delivery memory issue, not a before/after estimate of the active HSL case.
Image parity does not clear that memory gate. No Phase 2 commit was made.

The heavy Grade zoom driver reported zero blank, stale or lone-patch
frames at Fit and 30–100%, peaking at **3.117 GB**. The Film spatial
driver matched all 9,721,564 visible half-float pixels in each of the
three Grade tiers at 74% and 100%, with the existing Detail reuse
assertions intact. That check peaked at **3.402 GB**. Both ran at the
1408 × 794 MacBook Neo window size with the shared GPU lock.

The [paired replay](../performance-table.md#december-2-2026--phase-2-multiscale-hsl-candidate-macbook-neo)
held the same 15 cores at 124.1%. With warm Clean Grain, HSL + Detail
improved from 314.4 to 100.8 ms between completed draws, and 48 px Feather
with 4 px Shift improved from 395.1 to 65.7 ms. Both exact reduced zoom-outs
completed in about 100 ms on the GPU. Peak whole-app footprint in the
candidate replay was **2.853 GB**.

The full fast reruns finished with 1,800 Node passes and one skip, and
5,366 Python passes, 126 skips and one non-strict unexpected pass. The
generated catalogue matches the updated test inventory.

## Phase 3 — Multiscale Detail

Texture moves to a frame-aligned half/quarter pyramid for both Global and
Local Detail. Magnified Grade can build a whole-frame Tier F Clarity map
instead of redoing wide Local Clarity inside every tile. Full delivery
derives its maps from the native grade. The shipping Sharpen kernel and
fence stay in place. Cropped and uncropped Grade share the float32
Sharpen input, and bounded Texture writes only the sampled pyramid cells.

The [paired 124.1% replay](../performance-table.md#december-2-2026--phase-3-multiscale-detail-macbook-neo)
uses 15 native cores on the same MacBook Neo and includes the built-in
Portra 400 Natural preset. The 2 GiB GPU budget and 4.0 GB app memory
ceiling are unchanged.

Full-size Ultra HDR JPEG on `IMG_0114.CR2` with Global and Local Detail
passed the existing finished-pixel gates. HDR ΔE ITP mean / p99.9 was
0.0870 / 0.2180 and SDR ΔE 2000 was 0.0143 / 0.0547. Finished GPU and
forced-CPU HDR both reached exactly 1000 nits, and both decoded files
peaked at 996.534 nits. Proof matched Export byte for byte on each route,
and the active Detail case peaked at **3.833 GB**. The neutral comparison
also passed the image checks, but its GPU Proof reached **4.337 GB**,
reproducing the separate, pre-existing delivery-memory overage in Phase 2.
That neutral route remains unqualified at 4.0 GB.

The Film + HSL + Global and Local Detail check compared 9,721,564 RGBA16F
pixels per tier at 74% and 100%, on opposite frame edges. The live, settled
and refinement draws each matched the uncropped route exactly. Peak
whole-app footprint was **3.261 GB**. The heavy-zoom driver recorded zero
blank, stale or lone-patch frames and peaked at **3.505 GB**. Clarity's
CPU/GPU check peaked at **1.194 GB**, with a worst added mean of 0.017
eight-bit levels and p99.9 of 1. The tiled Detail check passed the
existing seam limit at 255, 256 and 512 px and peaked at **1.587 GB**.
The isolated Detail reference exercised all 84 Global and Local HDR/SDR
control cases on the production packer without changing its limits. The
largest p99 luminance error was 0.140%, and the largest individual error
was 0.242%.

The full Node suite passed 1,802 tests with one skip. The Python suite
passed 5,368 with 126 skips and one non-strict unexpected pass. The
generated catalogue matches the updated fast-test inventory.

An additional native Clean Grain replay matched all 1,145,952 visible
half-float pixels with the 15 cores drawn one at a time and in six
batches. The comparison peaked at **3.256 GB**.

## Phase 4 — Split-resolution Clean Grain

Variant A replaces the Clean Grain reconstruction on CPU and WebGPU. The
four-pixel source grid is shared by native preview cores, Fit and delivery.
CPU tile and strip joins pass byte for byte including partial edge cells.
Magnified Grade retains the same 512 px cache cores. Larger splotch settings
reserve their new scratch before replacing the old one. On CPU fallback,
large Fit requests use bounded native windows and one upload fence per region
instead of asking a 15-second request to reconstruct almost a whole RAW.
Micro Grain and GPU budgets are unchanged.

The candidate sampled calibration missed the real-image flat-grain gate,
leaving only 31.4% of the reference brightness grain in the Canon dark
patch. It was discarded. With the original full-frame calibration, the
Canon and Sony brightness RMS ratios are **0.998** and **1.045**.
Wavelength ratios are **0.996** and **1.034**. That passes the existing
±15% RMS and ±10% wavelength limits. The fixed spots cleared **11/11**
and **5/5**. The peak-anchored spots cleared **7/8** and **7/7**. No
colour-repair patch introduced a negative channel or a scene-Y error
beyond float32 roundoff.

The [paired MacBook Neo measurements](../performance-table.md#december-2-2026--phase-4-split-resolution-clean-grain-macbook-neo)
show 6.687 s for Fit enable and 5.973 s for Fit Amount release-to-exact,
down from 7.307 and 6.653 s. The native reconstruction and reduction still
take over four seconds. Native Amount settled in 2.533 rather than 2.692 s
and produced 29 completed draws instead of eight over the action. The
combined warm replay used a 24-core padded plan rather than the requested
15-core warm plan. All three warm cases remained below 3.482 GB.

On `IMG_0114.CR2`, full-size trial GPU and forced-CPU Ultra HDR JPEG Proof
matched their respective Export bytes, including the SDR rendition. HDR
ΔE ITP mean / p99.9 was **0.0348 / 0.0841** and SDR ΔE 2000 was
**0.0176 / 0.0590** before encoding. Finished peaks were 948.233 and
948.335 nits on GPU and CPU. The highest decoded peak was 931.577 nits.
Peak whole-app footprint was 2.687 GB on GPU and 2.093 GB on CPU. Standalone
SDR JPEG also passed the finished colour check, with a decoded GPU/CPU
ΔE 2000 of 0.1148 / 1.7993. Standalone SDR has no Proof endpoint. The
decoded Ultra HDR GPU/CPU HDR diagnostic was 0.8003 / 6.2398. It is outside
its report-only target. The existing acceptance gates are unchanged.
The separate neutral GPU delivery/Proof overage reproduced at **4.224 GB**.
It is not a pass at 4.0 GB, and the active GPU delivery trial does not change
the default delivery policy.

Before restoring full-frame calibration, heavy zoom passed with zero blank,
stale or lone-patch frames, at **3.066 GB**.
Film, HSL and Detail with Clean Grain matched all **9,721,564** visible
RGBA16F pixels in each of the three Grade tiers at 74% and 100%, at
**3.328 GB**. An Exposure edit reused 12 Denoise tiles without recomputing
any, and matched a fresh draw exactly. The zoom seam check found zero levels
of difference. Direct at 4K Fit and Tiled at native Full both passed bypass.
Show noise restored the exact Grade picture and stayed out of saved edits.
The 50 MP `DSC00636.ARW` matrix passed all eight HDR/SDR GPU-versus-CPU
comparisons at Fit and 110%, with colour cleanup on and off. With cleanup
on, the worst mean was 0.01512 ΔE ITP and the worst SDR p99 was 0.56620
ΔE 2000. The whole check peaked at **2.183 GB**. Micro Grain's unchanged
GPU Fit path also ran successfully on that RAW.

Node passed 1,804 with one skip. The complete Python run passed 5,373 with
126 skips and one non-strict unexpected pass. After restoring full-frame
calibration, the 88 focused Denoise, Export and Library cache tests also
passed. The catalogue is current. The separate quick Library trial ran
during the offline crop audit and failed its system-reserve guard, not the
4.0 GB whole-app limit. It is not counted as a pass.

The follow-up viewer fixes rechecked the three gates with full-frame
calibration restored. Heavy zoom passed with no stale, blank or lone-patch
frames at 3.644 GB. The isolated Library check drew all nine eligible
pictures at 2.962 GB. The exact Film parity check passed twice at up to
3.331 GB after a first-run mismatch that the original frontend and two
fresh reruns did not reproduce. [Verification](../performance-table.md#december-2-2026--grade-zoom-and-colour-picking-regression-macbook-neo).

## Track 2 — Exact WebGPU Clean Grain fusion and wide Fit tiles

This change keeps Variant A. The larger Fit tiles cut duplicated border
work but leave the four-pixel sampling grid and full native reduction
intact. Their temporary planes are reserved under the existing GPU and
whole-app limits. A refusal before work starts takes the original 512 px
plan. Magnified Grade still uses 512 px cache cores. The fused passes keep
the original float32 operation order, and full-frame calibration keeps
every 32 × 32 partial and its summation order.

The six comparisons with the original GPU implementation had zero
differing output bytes, including Large, packed output, Evenness off and
colour cleanup off. Full-frame calibration coefficients were also exact.
The permanent seam check compares all 921,041 packed pixels across
original tiles, wide tiles and an unaligned stream split at an odd source
size. Both comparisons passed with zero differing fields. The 50 MP
verification caught a lifetime bug in the initial wide plan: cleanup
released the reduced picture instead of a temporary texture. Cleanup now
keeps the picture by identity, both on completion and when pausing. The
seam driver also stops a wide Fit reduction after one strip and checks
that resuming uses the same picture and returns the exact finished pixels.
The unchanged CPU recipe kept the Canon and Sony flat brightness grain at
0.998× and 1.045×, cleared all 16 fixed spots and added no negative
channels or scene-luminance errors beyond float32 roundoff.

The [paired MacBook Neo replay](../performance-table.md#december-3-2026--track-2-clean-grain-gpu-fusion-and-wide-fit-macbook-neo)
improved Fit enable from 5.64 to 4.54 s and Fit Amount release from 7.03
to 4.99 s. The Fit solve moved from 192 to 64 tiles and 18,432 to 5,504
dispatches. Reconstruction and reduction, including transfers, still
account for 3.16 s of the 4.54 s enable wait. Keep the exact full native
route. No separate low-risk transfer or pass change was identified that
would remove a substantial part of the remaining wait.

After the cleanup fix, the 50 MP `DSC00636.ARW` driver passed all eight
GPU/CPU HDR and SDR comparisons at Fit and 110%, with or without colour
cleanup. The peak was 3.087 GB. Denoise bypass passed at Direct 4K Fit and
Tiled native Full. Heavy zoom on `DSC00264.ARW` showed zero
blank, stale or lone-patch frames at 3.102 GB. Film spatial parity had
zero differing bytes across 9,721,564 half-float pixels in each of the
live, settled and refinement tiers, at 3.249 GB.

Active Large Clean Grain on `IMG_0114.CR2` passed the trial Ultra HDR JPEG
delivery gates. GPU Proof matched GPU Export byte for byte, and CPU Proof
matched CPU Export byte for byte, including the SDR rendition. Finished
GPU/CPU mean and p99.9 were 0.0348 / 0.0841 ΔE ITP for HDR and
0.0176 / 0.0590 ΔE 2000 for SDR. Finished peaks were 948.233 nits on GPU
and 948.335 nits on CPU. The highest decoded peak was 931.577 nits. The
decoded HDR GPU/CPU difference remained 0.8003 / 6.2398, outside its
report-only target. Standalone SDR JPEG passed finished colour agreement
and its decoded diagnostic was 0.1148 / 1.7993 ΔE 2000. Standalone SDR
JPEG has no Proof endpoint. The finished-colour and 1,000-nit gates were
not changed. The peak across both delivery trials was 2.625 GB.

The full Node suite passed 1,807 tests with one skip. The Python suite
passed 5,373 with 126 skips and one non-strict unexpected pass. The
generated test catalogue matches. Scratch output ended at 26.1 GB, below
the 100 GB limit, and no Electron or backend test processes remained.

## December 3 follow-up — Neutral GPU delivery below 4.0 GB

The MacBook Neo paired process-tree replay on `IMG_0114.CR2` measured
**4.214 GB before and at most 3.399 GB after** across GPU Export and full-size
Proof. At the old peak, the second GPU render overlapped the preceding
upload still charged to Electron main, full-frame output in the hidden
renderer and GPU process, and Python's shared handoff arrays. The new
Denoise-off native Ultra HDR route processes and hands off bounded row
bands. Python lends the validated RGB scratch to the encoder without
another spill. The new peak is during encoding, not GPU readback.
Grade caches and the existing Clean Grain delivery policy are unchanged.

The original WebSocket experiment reached 2.751 GB but raised neutral
GPU export to 13.393 s. The bounded HTTP route took 7.871 s in the
paired replay, versus 6.986 s before and 10.331 s for forced CPU after.
With the final transfer reservation, the replay took 7.449 s on GPU
and 10.166 s on forced CPU.
Neither the 4.0 GB app ceiling nor the 2 GiB GPU budget changed.
[Process breakdown and timing conditions](../performance-table.md#december-3-2026--bounded-neutral-gpu-export-and-proof-macbook-neo)

Neutral Proof matched its Export byte for byte on both GPU and CPU.
Both neutral exports also kept their baseline SHA-256 digests.
The finished HDR GPU/CPU mean and p99.9 were 0.0237 / 0.0642 ΔE ITP,
and SDR was 0.0139 / 0.0526 ΔE 2000. Finished HDR peaks were 981.516
and 981.450 nits, and the highest decoded result was 940.362 nits.
The existing report-only decoded/encoding fidelity diagnostics did not
change and are not acceptance passes.

The full HSL replay, Global and Local Detail, and active Large Clean
Grain trial all passed the existing finished colour checks. GPU and CPU
matched their respective full-size Proof bytes in each HDR case. No
finished HDR pixel exceeded 1,000 nits, and the highest decoded peak
was 996.534 nits in the Detail case. All tested delivery routes stayed
below 4.0 GB. Standalone SDR JPEG has no Proof endpoint.

Heavy Grade zoom passed at 3.536 GB with no blank, stale or lone-patch
frames. Film matched every visible byte in all three Grade tiers,
including the global Detail cache checks, at 3.745 GB. The GPU delivery
smoke check passed.

Fast checks passed. Node passed 1,808 with one skip. Python passed
5,379 with 126 skips and one non-strict unexpected pass. The generated
test catalogue matches.

## December 3 — Full-control real-time baseline

The new Section 2 matrix uses a different Sony RAW and a fixed, heavier
recipe than the December 2 probes above. It is a new comparison baseline,
not a speed regression claim against those earlier tests.

### Findings on the minimum Mac

The 90-cell run took 7.7 minutes. 89 cells verified
exact settle. Timed out at 12 seconds without verified exact settle: 74% Splotch Size (Small → Large).
The largest measured inter-draw hitch was **968.4 ms**
(100% Clean Grain Amount). The largest first/live/tail gap was
**4390.2 ms** (124.1% Color Splotches, 0 live draws).
The nominal 1.5 s Splotches gesture ran for 4.39 s at 124.1%, with
zero live draws and a 5.35 s wait for first feedback. That is a
feedback gap, not a measured interval between frames.
The slowest verified release settle was 8751.6 ms
(74% Clean Grain Amount). All exact Fit rows used a 1285 px
processing edge; the verified magnified settles used the native 7968 px
edge. The live draft does not inherit the settle's edge or label.

| Histogram closed → open | Median FPS | Worst live gap (ms) | Exact settle (ms) |
| --- | ---: | ---: | ---: |
| Fit Exposure | 10.1 → 8.8 (-1.3) | 119.9 → 132.8 (+12.9) | 393.6 → 485.8 (+92.2) |
| Fit Print Contrast | 11.6 → 10.3 (-1.3) | 200.7 → 132 (-68.7) | 375.3 → 438.7 (+63.4) |
| 124.1% Exposure | 5.5 → 6 (+0.5) | 275.4 → 265.7 (-9.7) | 889.5 → 856.7 (-32.8) |
| 124.1% Print Contrast | 2.9 → 6 (+3.1) | 656.5 → 199.7 (-456.8) | 1345.4 → 946.8 (-398.6) |

The comparison includes the smaller visible viewport when Scopes are open.
It is useful for user-perceived overhead, but it does not isolate the
Histogram kernel from that layout change.

1. **Section 3, start with existing queue waits.** For live gaps alone the
   overlapping evidence ranked GPU queue wait (147.9 s), upstream preparation
   (28.5 s), unattributed time (4.3 s) and GPU scope requests (2.6 s).
   Look at the recorded generations before attributing a queue drain to the
   latest slider tick. Memory admissions did not dominate the measured
   overlap. A clean timing result must still preserve exact viewport coverage.
2. **Check late-stage reuse before tuning individual Film kernels.**
   At Fit, Print Contrast, Black Pro-Mist and Halation were
   11.6, 11.4 and 10.5 FPS respectively. At 100% they were 3.6, 3.3 and
   3.4 FPS. Film-heavy controls share the
   broader upstream and queue costs. This run cannot assign device time
   separately to Finish/Presentation, Mist and Halation. Use a separate
   pass probe before deciding which Film spatial pass to move.
3. **Section 4, split calibration from reconstruction.** Fit cold enable
   was 4314.2 ms (0.94 s calibration and 3.19 s Fit solve/cache).
   Fit Amount was 5168.2 ms (1.42 s calibration, 3.67 s solve/cache). These are
   existing wait windows, not shader pass costs. The warm-enable result
   (134.1 ms) shows why the cold and warm conditions cannot
   be combined. On native zoom, prioritize the zero-live-draw cases and the
   two size transitions independently from the better Fit Splotches settle.

### Replay and evidence

From `codebase/`, run:

```sh
HDR_FINISHER_ELECTRON_WINDOW_SIZE=1408x794 TMPDIR=/tmp .venv/bin/python \
  tools/gpu-run-lock.py --label section2-realtime-matrix -- \
  node tests/run-in-electron.js tests/performance/grade-realtime-matrix.js \
  --output output/review-realtime-matrix-after \
  --baseline output/review-realtime-matrix/baseline.json
```

Omit both flags for the baseline folder. A first complete run freezes
`baseline.json`; repeat runs never overwrite it. Every run emits
`matrix.json` and a self-contained `index.html`. Use a separate output
directory for comparisons. The optional `--filter '^(Fit|124.1)/exposure/'`
selects cells by zoom, control and Scopes state. A filtered run is useful
for diagnosis but cannot establish a new baseline.

- The driver verifies the curated `DSC05622.ARW` source hash and opens it
  without a project or sidecar. The saved result records the full authored
  HDR recipe, including Portra 400 Natural, Black Pro-Mist, Halation, a
  48 px HSL Feather, Detail and one active linear-gradient Local.
- The window is 1408 × 794 points at 2× DPR. The viewport is centered at
  each zoom. The nominal drag path is 60 pointer moves at 25 ms intervals.
  Recorded input counts are the changes the controls actually emit.
  The size selector and enable button are discrete, so they have no live
  FPS. The initial Fit enable warms Clean Grain for the remaining rows.
  The warm re-enable keeps the caches. Both size transitions are measured.
  The disposable profile uses the defaults without opting into Faster
  Dragging.
- A live draw is an animation-frame observation of newly presented Grade
  pixels covering the view, not a GPU submission or a hardware scanout.
  The median and p95 are computed across intervals between live draws.
  The worst live gap also includes first feedback and the last-draw-to-release
  gap. Exact requires the final grade key, HDR lane, render generation,
  requested processing edge and full visible coverage, with refinement
  idle. It can confirm a final live picture that survives release unchanged.
- Analysis spans observe existing waits only. The report assigns overlapping
  time once, prioritizing queue waits over nested stages, and leaves uncovered
  time unattributed. A scope span can overlap an image hitch without causing
  it. Film and Finish encode timings are CPU-side observations, not
  separate GPU pass timings. Upstream preparation also encompasses waits. For a causal GPU-pass split, use the separate
  pass probe after the headline run.
- The app's 500 ms nominal memory relay supplies sampled physical footprint.
  The allocator high-water separately records GPU ledger charges, including
  reservations and deferred retirements. Neither changes the app budget.
  The 4.074 GB session peak was outside the measured cell windows. The
  peak timestamp was not retained, so this run cannot localize that excursion
  to a particular setup or restore operation. Keep this memory case open.
  One gesture per cell is directional. Recheck changes larger than 15% and
  30 ms before assigning a timing delta to a code change.

## December 3 — Section 3 separate GPU pass probe

The probe used the same MacBook Neo, 42.4 MP Sony recipe and viewport as
the baseline. It ran before the implementation, in a separate locked
Electron session. Ten cells at Fit and 100% captured WebGPU timestamps.
The figures below are average positive end-time increments per command
buffer containing the named pass, not sums of overlapping pass intervals or
whole-gesture times. A magnified draw can submit several buffers.

| Pass or request | Fit | 100% |
| --- | ---: | ---: |
| `finishFragmentMain` | 43–48 ms | 10.8–11.2 ms per participating buffer |
| `scanFragmentMain` | 0.76–0.84 ms | 1.09–1.16 ms per participating buffer |
| Visible composite, including output mapping | 0.30–0.34 ms | 0.31–0.32 ms per participating buffer |
| Diagnostic peak tile pass | 0–0.07 ms | 0–0.07 ms |
| Mist extraction and eight Gaussian lobes, on misses | 17.6–24.9 ms | 4.1–4.4 ms per participating buffer |
| Halation qualified extraction and two blur passes | 2.1–2.4 ms | 0.38–0.41 ms per participating buffer |

Fit Histogram's live GPU scope shader added 0.42–0.64 ms per request, but
the end-to-end `scope-requests.js` spans typically took 8–32 ms, with
one 84 ms request. The final exact scope refresh is a separate operation.
The optional live requests now stand down during a Grade drag. The
untimed scope refresh and the exact finished output ceiling paths still run.

The large Fit cost is the physical Film Finish, not the final blit or
Halation blur. The cold Mist cost is worth avoiding on repeated inputs,
but the spatial passes already use the frame's 1×/2×/4× lattice. A second
reduction of the wide lobes was not justified by the measured warm misses.
No changes were made to their physical radius, discrete tap support,
normalization, edge addressing or Halation's signal-before-pooling order.
The CPU comparison uses `lens_filter.py` and `cpu_strips.py` for the
unchanged reference.

Probe evidence is `codebase/output/review-realtime-matrix/section3-pass-before.json`.
To replay, run the matrix driver as a separate lock invocation with
`--filter '^(Fit|100)/(exposure|print|mist|halation)/' --pass-probe output/review-realtime-matrix/section3-pass-before.json`.

## December 3 — Section 3 checkpoint and queue changes

The renderer can reuse a validated post-Local `rgba16float` picture.
The input key includes the source and device epoch, source rendition,
working scale and linear space, full upstream recipe, analytic mask
recipe, and covered viewport halo. It does not include the advancing
slider generation. Publication checks that the generation is still current.
The checkpoint is unavailable to auxiliary and delivery renders. Locals
whose masks need a separately generated backend asset use the ordinary
path. An optional cache refusal does not change image quality.

The queue audit found a second completion wait after an already-fenced
bounded draw and work that could enter a tile batch after supersession.
Both paths now retain their ownership and atomic publication fences
without starting that unnecessary work. Clean Grain's reduced blend and
overlapping Direct scratch are charged through GPU retirement. The
original over-ceiling sample did not preserve a timestamp or process split,
so these are confirmed accounting gaps, not a claim that either alone
caused that exact sample.

The full replay kept all 90 cells and the frozen `baseline.json`. The new
report and data are `index.html` and `matrix.json` alongside it in
`codebase/output/review-realtime-matrix/`. Both circuits verified 89/90 exact settles.
The same 74% Small → Large timeout remains. Overall queue-wait overlap
across active gaps fell from 149.5 to 114.2 seconds when both queue-wait
labels are combined. It is still the largest overlap, and that sum is not
a measure of exclusive engine time.
Print Contrast used the checkpoint on 15 of 16 observed Fit pictures
and every observed scopes-collapsed magnified picture. All four Color
Grading cells had zero checkpoint hits.

| Histogram closed → open | Baseline FPS → Section 3 FPS | Baseline open settle cost → Section 3 |
| --- | ---: | ---: |
| Fit Exposure | 10.1 → 8.8 / 10.2 → 9.8 | +92.2 → +0.3 ms |
| Fit Print Contrast | 11.6 → 10.3 / 11.4 → 12.0 | +63.4 → −30.0 ms |
| 124.1% Exposure | 5.5 → 6.0 / 4.6 → 6.4 | −32.8 → −88.5 ms |
| 124.1% Print Contrast | 2.9 → 6.0 / 13.1 → 17.7 | −398.6 → −18.5 ms |

The zoom pairs still compare different visible viewport sizes. The matrix
does not isolate layout from the effect of deferring live scope work.

The new session peak was 3,955,044,712 bytes, sampled during 124.1% Color
Splotches. The GPU process was charged 2.669 GB, the Grade renderer
0.805 GB, main Electron 0.096 GB, the hidden renderer and utility helper
0.076 GB together, and Python and its helpers 0.309 GB. The renderer
still charged 665 MB of pending GPU retirement at that sample. Do not
subtract it as if it were free, or add the ledger to the process peak.
The highest sampled renderer ledger at any point was 1,644,861,208 bytes.

Section 4 still has work on full-frame Clean Grain calibration, Fit GPU
reconstruction and native drag feedback. Color Splotches rendered
no live picture at 74%, 100% or 124.1%, and the 74% Amount release took
9.33 s. The slowest Fit drag was Color Splotches at 3.5 FPS. The worst
inter-draw delay now came from 74% HSL Feather (1.25 s), not Film. The
physical Fit Film Finish is also still the ceiling for warm late edits.

The heavy Grade zoom driver found zero blank, stale or lone-patch
frames and peaked at 3.644 GB. Neutral, Global HSL, Local HSL, Global and
Local Detail and active Large Clean Grain delivered successfully below 4.0 GB (highest 3.414 GB
for Local HSL). The HDR Proof files were byte-identical to their
respective GPU or CPU exports and all finished HDR peaks were at or below
1,000 nits. The highest decoded peak was 996.534 nits in Detail. A first
Detail run refused neutral GPU delivery because its 2.700 GB reservation
could not fit beside 1.320 GB of measured memory. The fresh retry passed
without changing admission. The standalone SDR JPEG Clean Grain check also passed
finished-pixel agreement and has no Proof endpoint.

The final `grade-film-spatial-parity.js` replay found zero differing
RGBA16F pixels at 74% and 100%, at both corners, for live, settled and
refinement frames against the uncropped exact reference. The changed
Halation frame at 100% bottom-right also matched with a confirmed
checkpoint hit. Peak app footprint was 3.272 GB. An earlier attempt
could not capture the edited checkpoint because the graph or Denoise
assembly changed.

The added `hsl-selection-delivery.js --film-spatial` case checked Mist +
Halation on an odd 4097 × 1025 image. Finished GPU/CPU agreement passed
whole-frame (mean / P99.9 HDR 0.1326 / 1.4291 ΔE ITP, SDR 0.0395 /
0.3156 ΔE 2000). Film strip joins and SDR edges passed. The HDR
outer-eight-pixel bands failed the same 3.0 P99.9 limit at exactly
3.7170085 ΔE ITP both before and after Section 3. The before run
replayed the five changed frontend files from frozen revision
`ba173d77` against the same fixture, harness and unchanged backend.
Both runs kept GPU and CPU Proof byte-identical to their respective
exports. The finished peaks stayed at or below 1,000 nits and the highest
decoded peak was 999.360 nits. The regional guard still fails on this
fixture. This is a pre-existing output difference, not a tolerance waiver.

Fast verification passed with 1,810 Node cases and one skip, the
generated test catalogue, and 5,379 Python passes, 126 skips and one
non-strict unexpected pass.

## December 3 — Section 4 exact Clean Grain

The whole 90-cell replay verified exactly current pictures in every cell.
The formerly timed-out 74% Small → Large change settled in 4.158 s,
and Large → Small in 2.875 s instead of 8.241 / 8.755 s in Sections 2
and 3. Stationary Clean Grain changes had been classified as new padded
views. They now redraw the guarded visible rectangle when the same
viewport is already mounted. This preserves the old picture until the
new rectangle is complete. A real pan, zoom or geometry change still
gets its normal coverage. The exact 74% Amount release uses the same
bounded route and fell to 3.617 s from 8.752 / 9.334 s.

The replay peaked at 3,976,474,552 bytes whole-app physical footprint
during 74% Exposure, and 1,683,779,788 bytes in the GPU ledger. Counts
are separate on unified memory. Both passed the unchanged 4.0 GB and
2 GiB gates. The revised observer no longer charges an open timing span
from a previous cell again in every later cell. It did not change the
gestures, exactness gate, sample cadence or the frozen Section 2 receipt.

Fused dispatches share their own replicated horizontal/vertical halo
and preserve the original accumulation at each axis. The device exposed
16,384 bytes of workgroup storage and 256 invocations, plus 256 lanes
per X/Y axis. The largest fused kernel needs 14,144 bytes and 8 × 8 lanes.
The full-frame fit uses the same 32 × 32 partials and ordered CPU totals.
Its scalar variance, gain and mean textures lower the measured
calibration scratch reservation from 84 to 60 bytes per scratch pixel.
The alternate two-channel B3 calibration and the split reconstruction
B3 fusion failed bit comparisons and were discarded. The selected
fit path matched all six tested setting combinations exactly, including
the no-change Color Noise and nonzero Evenness check. The slowest of 12
warm fit lookups took 0.2 ms in the real renderer.

The packed comparison used 921,041 pixels (1147 × 803), a strip break at
row 613 and native and wide tiles. Small fell from 86 to 67 dispatches
per tile and Large from 94 to 74, short of 14–24. Old versus new Small
and Large had zero different packed components. Large also had zero
different components between tile layouts and the interrupted Fit
resume matched the uninterrupted packed result. Finished adaptive
preview stayed within 0.44× the existing half-float allowance versus
the Python reference.

The native paced Color Splotches path no longer requests settled-tier
work for every pointer value. The matrix saw no live draw at 74%,
100% or 124.1%. GPU queue waits covered most of the no-draw interval at
100% and 124.1%. At 74%, most of the interval was not attributed by the
probe, and its exact release also got slower in this replay. The Fit limits and native Amount FPS / settle goals were
not met. No endpoint approximation was shipped. Even if interpolation
made drag feedback immediate, the current exact-release route was still
2.018–3.617 s at native zoom, above the <0.4 s acceptance requirement.
An older fit used by the existing live preview is marked approximate
when it no longer matches. Delivery is unchanged.

The independent marked gate redeveloped the verified Canon and Sony
RAWs and scored the original fixed sites with shipping CPU reconstruction.
Flat brightness grain RMS was 0.997725× and 1.045143× respectively.
It cleared 11/11 Canon and 5/5 Sony spots, with zero new negative RGB
channels and no scene-Y changes beyond float32 roundoff. Max scene-Y
error across those verification windows was 4.77 × 10⁻⁷ on Canon and
4.47 × 10⁻⁸ on Sony. Micro Grain's Bayer recipe was not changed.

The 50 MP replay passed 8/8 finished HDR and SDR checks at Fit and 110%,
with GPU Micro Grain Fit still working and a 3.086 GB app peak. Full-tier
Denoise bypass passed for both Direct and Tiled. Heavy zoom produced
zero blank, stale or lone-patch frames (3.611 GB). Film spatial parity
had zero differing RGBA16F pixels, including its edited checkpoint
check (3.276 GB). The default standalone SDR JPEG path passed GPU/CPU
agreement (maximum 2.002 GB). Standalone SDR JPEG has no Proof endpoint.
With the documented Grain and streamed trial flags, Ultra HDR Proof was
byte-identical to Export on both the GPU and forced-CPU routes. Maximum
peak was 948.335 nits before encoding and 931.577 nits after decoding,
with a 2.628 GB maximum app footprint. Finished HDR GPU/CPU mean /
P99.9 were 0.0348 / 0.0841 ΔE ITP. The report-only encoded diagnostic
was outside its target. The first invocation without the trial flags
correctly selected the default CPU Ultra HDR route and could not prove
GPU delivery. [Default-route log](../../../codebase/output/review-realtime-matrix/section4-default-delivery.log)

Fast checks passed with 1,811 Node passes and one skip, the generated
test catalogue, and 5,379 Python passes, 126 skips and one non-strict
unexpected pass.

[Three-way timings](../performance-table.md#december-3-2026--section-4-exact-clean-grain-macbook-neo)
and [local 90-cell heatmap](../../../codebase/output/review-realtime-matrix/index.html).
