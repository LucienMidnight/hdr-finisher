## December 13, 2026 — Return to Library from Grade (MacBook Neo)

Local `fix/clean-grain-consistent` after `7058c775`. Steve's log showed
ten thumbnails reused at 17:23:11.382. Grade began preparing all
7968 × 5320 pixels on the CPU 152 ms later. The photo remained open.

Replayed DSC05622 with the heavy grade, Bloom 42/25/63, prepared Clean
Grain and scopes collapsed at 1408 × 794. At 21.512% the grid was ready
at the first sample (317 ms). Grade restarted Denoise at 529 ms and the
status still said “Loading preview...” at 17.84 s. Switching during a
wheel zoom to 95% also let a delayed draw start at 208 ms.

After suspending both retries and the navigation thumbnail, the status
stayed Ready throughout 4.1–4.2 s per visit at 21.512%, mid-zoom to 95%
and Fit. No Grade renders or Denoise requests started in Library. All
three returns to Grade reached exact idle. The 95% view kept its zoom
and showed the navigation thumbnail.

## December 13, 2026 — Clean Grain bypass (MacBook Neo)

Local `fix/clean-grain-consistent` after `92fb17be`. Steve's DSC05622
log showed a successful zoom to 95.765%, a CPU preview after
`bloom-map-unavailable` at 14:29:43, then a failed 92,890,880-byte
scratch request at 14:30:32 with only 24,673,992 bytes of app headroom.
That second preparation stopped on close after 42.37 s. The original
CPU preview was still outstanding.

Replayed the heavy DSC05622 grade with Bloom (42/25/63), small Splotches,
Protect Color Edges off and scopes collapsed, 1408 × 794 at 2× on the
8 GB A18 Pro. Visited 109.3%, 346.9%, 52.1%, 27.3% then 95.765%.
Before bounding bypass, off took 2.28 s and swap buffers reached
933 MB. On hit the same Bloom refusal. Stopped the test after more
than three minutes waiting on CPU. After bounding bypass, off took
1.47 s with 134 MB of swap buffers. On took 1.71 s and restored the
same full visible pixel hash. Off at 74% took 1.57 s. On with a zoom
to 95.765% 90 ms later took 1.90 s. All times through exact idle.
No CPU preview request on either fixed toggle.

A separate forced recalculation at 95.765% on the heavy grade reached
exact GPU idle in 6.69 s with a second scratch allocation blocked.
The renderer made no second request. Amount and Color Noise at Fit,
74% and 95% gave median gaps of 33–35, 65–68 and 61–90 ms respectively,
with live changes and equal held/released samples in all six cases.

## December 13, 2026 — Prepared Clean Grain (MacBook Neo)

Local `fix/clean-grain-consistent` after `a9d60be7` with
`HDR_FINISHER_PREPARED_GRAIN=1`. DSC05622, 8 GB A18 Pro, 1408 × 794
at 2×, heavy HSL, Detail, Local and Film grade, scopes collapsed.
Prepared views. Typical gap is the median of each slider's median
interval between live pictures. All ten controls through 95%, Amount,
Color Noise and Fine Noise above that. Release measured after holding
the last input to read the displayed picture.

| Zoom | Pictures per drag | First picture | Typical gap (range of medians) | Release to final picture |
|---|---:|---:|---:|---:|
| 95% | 8–16 | 83–238 ms | 68 (63–117) ms | 85–483 ms |
| 74% | 8–19 | 82–213 ms | 67 (64–118) ms | 92–117 ms |
| Fit | 8–47 | 15–129 ms | 42 (32–133) ms | Already shown |
| 100% | 12–17 | 82–432 ms | 67 (64–70) ms | 95–128 ms |
| 124.1% | 17–23 | 67–98 ms | 51 (49–51) ms | 94–207 ms |
| 165% | 18–27 | 36–101 ms | 50 (35–50) ms | 68–110 ms |

Across the same eight main sliders as the previous run, typical gaps
fell from 449 to 79 ms at 95% and 518 to 68 ms at 74%. All 39 samples
changed during the drag and matched the released samples byte
for byte (Fit screenshots and three half-float strips per zoomed view). No loading messages or CPU fallbacks. Peak reported
app use was 2.98 GB and GPU use 1,072 MiB. Input spacing varies by
control. Detail Recovery had fewer steps than Amount or Color Noise.
Individual pauses can exceed 200 ms. First change exceeded that mark
for Evenness at 95%, Detail Recovery at 74% and Amount at 100%.

With immediate release and 31 Amount inputs, Fit showed 31 live
changes, first after 14 ms, median gap 36 ms and no final wait.
At 74% and 95% it showed 13 and 14 changes, first after 117 and 150 ms,
median gaps 67 and 65 ms, final waits 132 and 103 ms respectively.
A separate development trace timed the native preparation alone at
3.56 s for Fit, 803 ms for a fresh 95% window and 2.84–3.18 s for
a missing 960-pixel analysis copy. These costs can recur on view
changes or eviction. They are excluded from the warm slider numbers.

With the previous algorithm and Splotches and Fringes disabled, the
Amount gap was 235 ms at 95% and 313 ms at 74% (421 and 498 ms
enabled). Moving both brightness and colour preparation out of the
drag removes the remaining repeated work.

The original and prepared paths passed the adaptive parity driver.
Prepared packed tiles matched the separate dispatches across 921,041
pixels, including resumed Fit and crop checks. At 1500 × 1000 the
direct GPU result used at most 0.66× the half-float allowance against
Python. Fit versus reduced native HDR ΔE ITP mean/p99.9 was
0.036/0.193 and SDR ΔE 2000 was 0.017/0.109. At Amount 15, 70 and
100 the dark-edge cache check peaked at HDR 0.216/1.998 and SDR
0.051/0.255 against the direct renderer.

On IMG_0114.CR2 with optional GPU Grain delivery, the first wide
Feather Proof switched to CPU. Six guide workers held 1.57 GB and
left 295 MB for the GPU graph. With at most three on this machine,
Proof had 1.92 GB available on replay. No increase to the 4 GB limit.

Full-size Q95 Ultra HDR with full gain map passed. On each renderer
Proof matched Export byte for byte with neutral and wide HSL Feather.
GPU / CPU export took 15.39 / 30.06 s neutral and 23.42 / 82.45 s wide.
Wide HDR ΔE ITP mean / p99.9 was 0.0485 / 0.5085 and SDR ΔE 2000 was
0.0190 / 0.1105. Wide GPU / CPU peaks were 999.998 / 1000 nits before
encoding and the decoded peak was 992.71 nits. JPEG encoding fidelity
remains outside the report-only targets. The separate decoded CPU/GPU
JPEG comparison also remained outside the HDR diagnostic target at
1.069 / 8.910 neutral and 1.125 / 9.282 wide.

Deep Clean with the trial enabled on DSC05622 showed 25–39 live changes
at Fit, 9–17 at 74% and 11–17 at 100% across Luminance, Color, Grain
and Shadow Color. All 12 drags passed without a loading message.

## December 13, 2026 — Native Clean Grain calculations (MacBook Neo)

Local `fix/clean-grain-consistent` against `447fb303`. DSC05622 on the
8 GB A18 Pro, 1408 × 794 at 2×, heavy HSL, Detail, Local and Film grade,
scopes collapsed. Same-day replays of the eight main controls at each
zoom. Typical gap is the median of the sliders' median gaps during
motion. Color Noise had only one live picture in the old 74% run.

| Zoom | Live pictures per drag | First change | Typical gap, old → new | New gap range |
|---|---:|---:|---:|---:|
| 95% | 2–3 | 417–766 ms | 452 → 449 ms | 383–482 ms |
| 74% | 2 | 515–754 ms | 602 → 518 ms | 498–667 ms |

Amount improved from 465 to 421 ms at 95% and from 589 to 498 ms
at 74%. Coarse Noise slowed from 604 to 667 ms at 74%. The 95%
overall change is within run variation. Release after a comparison
hold took 110–594 ms across both zooms. All 16 held HDR strips were
byte-identical to their released samples. All 16 settled viewport
hashes matched the prior build. No loading messages during motion or
CPU fallbacks. Peak reported app use was 3.42 GB and GPU use 1,139 MiB.

Separate Amount replay with immediate release, same machine and grade.

| Zoom | Live changes | First / median gap | Release to final picture |
|---|---:|---:|---:|
| 95% | 3 | 461 / 446 ms | 0.65 s |
| 74% | 2 | 635 / 499 ms | 0.75 s |
| Fit | 1 | 4.68 s / no second change | 4.36 s |

The same 31 inputs took 5.96 s at Fit and 1.45 s at both intermediate
zooms. Fit passed the live-picture count but still missed a normal
short drag. The full-photo calculation remains on the critical path.

The odd-size tile test matched all 921,041 packed pixels, including
the alternate workgroup path. CPU agreement and Fit comparisons passed
with and without colour cleaning. On IMG_0114.CR2 with opt-in GPU
Ultra HDR delivery, Proof matched Export bytes on each renderer, with
neutral and wide Feather. GPU / CPU export took 21.29 / 34.29 s neutral
and 23.28 / 76.55 s wide. Wide HDR ΔE ITP mean / p99.9 stayed at
0.0525 / 0.3643 and SDR ΔE 2000 at 0.0198 / 0.1097. The respective
GPU, CPU and decoded HDR peaks were 999.998, 1000 and 997.49 nits.
The known decoded JPEG pair diagnostic remained outside its HDR target
at 1.054 / 9.954 with wide Feather.

## December 12, 2026 — Stable Clean Grain detail (MacBook Neo)

Local `fix/clean-grain-consistent` after `c7e0c43c`, based on
`340e3848`. MacBook Neo A18 Pro, 8 GB, Electron 1408 × 794 at 2×.
DSC05622, heavy HSL, Detail, Local and Film grade, scopes collapsed.
The first three rows use immediate release. The remaining rows hold
the last value for comparison and count pictures during motion only.

| Action | Live changes | First / median gap | Release to final picture |
|---|---:|---:|---:|
| Amount at 95% | 3 | 551 / 427 ms | 1.24 s |
| Amount at 74% | 2 | 586 / 582 ms | 0.87 s |
| Amount at Fit | **0** | none | 3.43 s |
| Eight main sliders at 95% with hold | 2–3 | 521–819 / 410–597 ms | 98–505 ms |
| Eight main sliders at 74% with hold | 1–2 | 621–1276 / 567–636 ms where measurable | 99–505 ms |
| Splotches and Evenness at 74% and 95% | 13–18 | 68–454 / 66–69 ms | 92–110 ms |
| Splotches and Evenness at Fit | 31–47 | 15 / 34–35 ms | 0 ms |
| Amount at 95% with Bloom 45 | 3 | 506 / 422 ms | 107 ms |
| Amount at 100% and 124.1% | 5–8 | 502–829 / 389–479 ms | 84–91 ms |

Use `tests/performance/grade-realtime-matrix.js --denoise-sliders`
with `--filter '^(74|95)/clean-'`, `--release-samples --settled-hash`.
All 20 rows had identical held and final HDR strips, no loading message
and no fallback. The highest sampled app usage was 3.40 GB. At Fit the
held and final Amount screenshots matched. The zero-picture assertion
failed on both Fit Amount runs. Of 3433 ms after immediate release, 3418
were in the full native solve and reduction. For release timings omit
both capture flags and filter to `^(Fit|74|95)/clean-amount/`.

Deep Clean, same Sony with Lensfun Auto. Twelve drags reached the exact
picture with no loading message. Changes per drag were 25–39 at Fit,
9–18 at 74% and 11–17 at 100%, release 0–93 ms.

**Delivery.** Native IMG_0114.CR2, Ultra HDR JPEG Q95, full gain map,
1000 nits. The unchanged `340e3848` and transfer-only trial had the same
wide Feather HDR p99.9 ΔE ITP of 3.423. Using the CPU native estimate
alone brought that to 0.365. With the shared reference, final HDR
mean / p99.9 was 0.0525 / 0.3643 and SDR ΔE 2000 was 0.0198 / 0.1097.
The CPU change from the original finished picture measured 0.0555 /
0.6221 HDR and 0.0122 / 0.1720 SDR.

With `HDR_FINISHER_GPU_GRAIN_DELIVERY=1`, the full
`hsl-selection-delivery.js --clean-grain --wide-feather` check passed.
Proof matched Export bytes on each renderer, neutral and wide. Neutral
took 18.77 s GPU / 32.09 s CPU. Wide took 22.19 s GPU / 70.31 s CPU.
The extra reference raised cold CPU time from 42.95 s to about 107 s
before parallel tile processing. Wide peaks were 999.998 nits on GPU,
1000 on CPU and 997.49 decoded. The compressed files still differed
between renderers, HDR 1.018 / 9.504 neutral and 1.054 / 9.954 wide.
These decoded JPEG comparisons are diagnostic. GPU delivery stays opt-in.

## December 12, 2026 — Clean Grain delivery investigation (MacBook Neo)

On IMG_0114.CR2, full-size Ultra HDR JPEG, opt-in GPU Clean Grain and
wide HSL Feather, a native strip transfer failed on the SDR guide. The
worker fell back to CPU, failing the Mac check. A separate trial reusing
the matching native half-float input completed on the GPU. Neutral HSL
took 16.68 s on GPU and 34.01 s on CPU. Wide Feather took 23.83 s on GPU
and 42.95 s on CPU. Proof matched Export bytes on each renderer for both
settings. Wide Feather peaked at 999.998 nits GPU, 1000 CPU and 988.32
decoded. The neutral peaks were 947.67, 954.76 and 967.67 respectively.

**Failed agreement.** HDR mean / p99.9 ΔE ITP on the finished images
was 0.136 / 2.084 neutral and 0.182 / 3.423 wide, exceeding 3.000
with wide Feather. SDR mean rose from 0.063 to 0.264, more than the
allowed 0.15 increase. The earlier transfer failure prevented a finished
wide comparison on the original delivery route. The later baseline and shared-estimate comparison above isolate the sampling difference.
The December 4 numbers predate changes to HSL and the separate CPU and
GPU noise estimates. No tolerance changed. The two local driver logs are
`codebase/output/live-review/first-delivery.log` and
`codebase/output/live-review/delivery.log` in the review worktree.
Run `tests/hsl-selection-delivery.js --clean-grain --wide-feather`
through the locked Electron runner with `HDR_FINISHER_GPU_GRAIN_DELIVERY=1`.

## December 12, 2026 — Clean Grain source reuse (MacBook Neo)

MacBook Neo A18 Pro, 8 GB, Electron 1408 × 794 at 2×. Local
`fix/clean-grain-live-review` after `fff2525c` (renderer base
`340e3848`). Same DSC05622, wide HSL Feather, Detail, Local and Film.
The capture replay holds the last value before mouse-up to compare three
HDR strips. Only changes during motion count. The hold can shorten the
release wait. Immediate mouse-up probes at 95% took 5.78–7.22 s
with GPU timestamps enabled.

| Action on MacBook Neo | Changed pictures | First / median gap | Release to exact |
| --- | ---: | ---: | ---: |
| Amount at 74%, with capture | 2 | 674–718 / 602–612 ms | 5.66–6.24 s |
| Amount at 95%, with capture | 2–3 | 517–575 / 424–444 ms | 0.59–6.27 s |
| Amount at 95%, also Bloom 45, with capture | 2 | 470 / 661 ms | 5.88 s |
| Amount at Fit, immediate release | 0 | — | 4.95 s |
| Color Splotches / Evenness at Fit | 31 / 47 | 16–17 / 33–35 ms | 0–5 ms |

All eight main controls drew at least once at both intermediate zooms.
The 74% sample showed 1–2 changes each and the 95% sample 2–3.
On this Mac, the original `340e3848` Amount capture showed none at 74%
and one at 95%, first at 1.30 s. The full
visible released Amount picture matched the corresponding original bytes
at both zooms. For the same final value, Amount's held versus released
ΔE ITP was 0.139 mean / 0.583 p99 at 74% and 0.136 / 0.540 at 95%.
With Bloom at 95% it was 0.135 / 0.513. Luminance had the largest
difference at 0.364 / 1.811 at 74% and 0.355 / 1.716 at 95%.
The paired Amount run peaked at 3.59 GB app and 1.30 GiB GPU allocator.
At Fit, the drag cancelled 17 HSL guide attempts. Release spent 1.33 s
on calibration and 3.47 s on native reduction and its guide companion.

The separate fixed-measurement, unfiltered-guide trial showed three
Amount pictures and two Luminance pictures at 95%, first at 500 and
550 ms. It reached exact 216 and 579 ms after capture, but changed
finished colour beyond the visual limit.
[Findings](briefs/realtime-drag-ledger-2026-12-04.md#december-12--clean-grain-source-reuse).

Using a fixed cleaned HSL reference instead gave two to three changed
pictures at 95%, first in 485–553 ms, median gap 467–469 ms. Release
after capture took 213–242 ms. This was a single-photo preview trial
with unchanged HSL and no Bloom. Neither trial is enabled.

The split GPU trace at 95% showed two changes, first at 550 ms then
450 ms later, with an immediate release wait of 5.78 s. Rebuilding
detail took about 149 ms on the second picture. Colour cleanup and
packing took about 114 ms and shrinking another 23 ms. The three sampled
strips for each of ten sliders at each zoom stayed inside the drag limits.
The Advanced controls could leave Evenness behind a sticky header in
the replay. Centring that slider before dragging gave nine changes at
74% and 18 at 95% after Coarse, with no loading notices.

Deep Clean, DSC05622 with Lensfun Auto, 12 slider drags on the same Mac.
Fit showed 25–39 changes, 74% showed 9–17 and 100% showed 11–17.
First pictures took 16–35, 31–34 and 32–448 ms respectively. All reached
the exact picture and none displayed a loading notice.

## December 12, 2026 — Prepared Clean Grain Amount (MacBook Neo)

DSC05622.ARW on the MacBook Neo (A18 Pro, 8 GB, Electron 1408 × 794
points at 2×) under the shared GPU lock. The heavy recipe uses HSL
Feather, Detail, Local and Portra Film. The light recipe uses Exposure
and Shadows with identical Clean Grain settings. The baseline renderer
is `340e3848`. The prototype blended natively prepared Amount 0.25 and
0.80, then released at 0.51 through the existing exact renderer.

| Zoom | Heavy baseline Amount, live pictures / first / exact release | Light baseline Amount | Heavy prepared Amount trial | Trial SDR ΔE2000 mean / p99 |
| --- | --- | --- | --- | ---: |
| Fit | 0 / — / 4.67 s | 16 / 87 ms / 5.43 s | 31 / 15 ms / 4.37 s | 0.32 / 1.71 |
| 74% | 0 / — / 6.90 s | 1 / 1,512 ms / 2.67 s | 14 / 84 ms / 830 ms | 0.32 / 2.05 |
| 95% | 2 / 1,277 ms / 7.15 s | 1 / 1,003 ms / 2.71 s | 14 / 81 ms / 631 ms | 0.30 / 2.05 |

The held capture can give the exact fit time to warm before release. Live
counts stop at the end of pointer motion. The first Fit trial kept both
endpoint textures pinned across release and doubled the HSL/reduction
work, reaching exact in 8.05 s. Dropping those pins at release eliminated
that extra work. The stock heavy Luminance release spent 1.2 s fitting
and 3.3 s on the native reduction and HSL guide at Fit, and took 7.25 s
to reach an exact picture at 95%. Whole-session light peak was 3.32 GB
app and 1.35 GiB allocator.

Two lower-memory Fit trials also drew 31 pictures. The blend with the
unfiltered reduced source was first at 17 ms and released in 4.31 s,
but measured ΔE2000 1.65 mean / 6.91 p99. Adding the display-grid slider
delta to the current native reduction was first at 15 ms and released
in 4.53 s, with ΔE2000 0.35 / 2.11. Neither qualified. The heavy
baseline was split at the 11-minute limit. The second replay supplied
the last seven 165% rows. Each baseline includes 24 exact visible native
picture hashes.

A separate square-root weighting trial showed 16 live pictures at 74%
(first 87 ms, exact release 6.01 s) and 11 at 95% (83 ms, 688 ms). Matching
HDR presentation strips measured ΔE ITP 0.76 mean / 5.57 p99 at 74% and
0.71 / 5.36 at 95%. This exceeded the p99 limit of 2.

[Heavy matrix](../../codebase/output/live-clean-grain-fit/base-heavy/matrix.json)
· [Heavy 165% continuation](../../codebase/output/live-clean-grain-fit/base-heavy-165/matrix.json)
· [Light matrix](../../codebase/output/live-clean-grain-fit/base-light/matrix.json)
· [Prepared Amount trial](../../codebase/output/live-clean-grain-fit/endpoint-window/trial.json)
· [SDR colour measurements](../../codebase/output/live-clean-grain-fit/endpoint-window/color-difference.json)
· [HDR colour measurements](../../codebase/output/live-clean-grain-fit/endpoint-hdr/color-difference.json)

## December 12, 2026 — Live Denoise sliders (MacBook Neo)

DSC05622.ARW, MacBook Neo (A18 Pro, 8 GB), shared GPU lock, Electron
1408 × 794 points at 2×. Clean Grain uses the heavy HSL, Detail, Local and
Film grade. Deep Clean uses Lensfun Auto and its own ungraded RAW replay.
Both tests count changed slider values at compositor refresh. The tables
below label the time to an exact picture separately from the Clean Grain
driver's full settle time, which can include other pending work.

| Clean Grain Amount on the heavy grade | Dec 3, `319e380f` live count / first | Dec 10, `5d704454` live count | Merge base `b9ec2803` live count / settle |
| --- | ---: | ---: | ---: |
| Fit | 14 / 83 ms | 0 | 0 / 4.95 s |
| 74% | 1 / 1.12 s | 0 | 0 / 2.43 s |
| 100% | 7 / 532 ms | 0 | 0 / 1.65 s |
| 124.1% | 6 / 427 ms | 0 | 0 / 1.34 s |
| 165% | — | — | 0 / 0.93 s |

The same Fit Amount replay on the two adjacent December 4 commits reproduced
the break. `cf0e5efe` showed seven live pictures, first at 135 ms, and
settled in 5.60 s. `3ad2c698` showed zero, with twelve HSL guide refusals
and a 5.35 s settle. Both reached an exact final frame.

At `b9ec2803`, Clean Grain Color Splotches gave 31,
16, 16, 18 and 24 visible changes at the same five zooms. First pictures
took about 16 ms at Fit and 50–105 ms above Fit. The baseline emitted a
resolution loading message during both Amount and Splotches at every zoom.
The same message appeared during the Deep Clean drags, including its fast
Fit and 74% rows.

On Deep Clean the `5d704454` comparison used the same Sony and Lensfun Auto,
with Exposure and Clarity also run before the native rows. Fit showed 18–22
live pictures per hold and settled in 12–47 ms. At 100% it resolved all 20
Grade tiles per frame and showed zero live Denoise pictures, settling in
599–1,101 ms. `b9ec2803` at 100% settled in 550–901 ms, with two changed
values presented per slider. The wider native working rectangle
already caused repeat work before the latest merge.

**Clean Grain release comparison.** Hold the last Amount value until its
provisional picture is visible, then release without moving the control.
The rejected display-grid trial measured ΔE2000 1.57 mean / 9.46 p99 at Fit
(SDR compositor capture), and ΔE ITP 1.35 / 7.22 at 74% (HDR presentation
strips). At native zoom, reusing the fit and guides measured ΔE ITP
0.14 / 0.60 at 100%, 0.16 / 0.66 at 124.1% and 0.16 / 0.68 at 165%.
The provisional screen was tested against a mean of 1 and p99 of 2. The
released native pictures also had to match the baseline bytes exactly.
[Captured release comparison](../../codebase/output/live-denoise-sliders/release-jump/color-difference.json)

| Clean Grain, zoom | Amount live pictures / first / release to exact, baseline → branch | Color Splotches live pictures / first / release to exact, baseline → branch |
| --- | --- | --- |
| Fit | 0 / — / 4.93 s → 0 / — / 5.06 s | 31 / 16 / 0 ms → 31 / 16 / 0 ms |
| 74% | 0 / — / 1.70 s → 0 / — / 1.70 s | 16 / 104 / 143 ms → 6 / 848 / 165 ms |
| 100% | 0 / — / 954 ms → 7 / 817 / 694 ms | 16 / 102 / 116 ms → 13 / 109 / 182 ms |
| 124.1% | 0 / — / 614 ms → 8 / 636 / 903 ms | 18 / 66 / 84 ms → 21 / 66 / 97 ms |
| 165% | 0 / — / 212 ms → 8 / 465 / 489 ms | 24 / 52 / 65 ms → 23 / 52 / 94 ms |

The cold 74% Splotches take rebuilt the visible reduction for 752 ms before
the first change. Two previous branch trials showed a 102–170 ms first
picture. The final branch sampled 3.60 GB app and 1.58 GiB allocator peaks.
All six complete visible native viewports matched `b9ec2803` byte for byte.
The zero-picture gate failed for Fit and 74% Amount. Every sampled drag
showed the Denoise update status without a resolution loading message.
[Clean Grain replay](../../codebase/output/live-denoise-sliders/final-clean/matrix.json)

The earlier branch trial also drew Clean Grain Luminance and Finest at
100%, 124.1% and 165%. First Luminance was 510, 394 and 248 ms, with
9–10 pictures per hold. First Finest was 484, 405 and 252 ms, with 7–9
pictures per hold. Luminance still needed 4.28–4.84 s to display the exact
released grade. These controls were outside the final paired hash replay.
[Additional Clean Grain controls](../../codebase/output/live-denoise-sliders/qualified-clean/matrix.json)

| Deep Clean, zoom | Luminance | Color | Grain | Shadow Color kept |
| --- | --- | --- | --- | --- |
| Fit | 38 / 34 / 48 → 38 / 34 / 53 | 36 / 17 / 44 → 33 / 36 / 43 | 25 / 17 / 0 → 25 / 34 / 0 | 39 / 18 / 46 → 35 / 36 / 46 |
| 74% | 17 / 33 / 60 → 17 / 32 / 48 | 18 / 34 / 63 → 17 / 32 / 48 | 9 / 34 / 45 → 9 / 22 / 45 | 13 / 34 / 47 → 13 / 33 / 47 |
| 100% | 2 / 432 / 550 → 16 / 128 / 83 | 2 / 467 / 901 → 17 / 133 / 44 | 2 / 369 / 570 → 11 / 34 / 66 | 2 / 367 / 799 → 12 / 32 / 65 |
| 124.1% | 14 / 850 / 63 → 32 / 31 / 48 | 35 / 32 / 54 → 32 / 33 / 66 | 21 / 34 / 64 → 21 / 34 / 50 | 22 / 30 / 66 → 23 / 34 / 52 |
| 165% | 12 / 346 / 64 → 17 / 33 / 49 | 18 / 18 / 43 → 18 / 32 / 59 | 9 / 34 / 56 → 9 / 34 / 56 | 13 / 32 / 47 → 13 / 34 / 48 |

Deep Clean entries give changed pictures / first ms / release to exact ms,
`b9ec2803` → branch. Cropping the exact pointwise working rectangle and using
covering Lensfun terms across zooms removed the 100% repeat work and the
first-drag wait at tighter zooms. All twenty slider rows drew live without a
resolution loading message. Twelve complete visible native viewports matched
the baseline bytes and sampled app memory peaked at 3.11 GB. Deep Clean
with neighbourhood effects was outside this replay.
[Deep Clean replay](../../codebase/output/live-denoise-sliders/final-deep.json)

## December 11, 2026 — Deep Clean delivery on the MacBook Neo

Target: about 10 s per action, with ±5% run-to-run variation treated as
timing noise. Each action starts from an open session in a disposable app
profile. Ultra HDR JPEG Q95,
1000-nit guarantee, native size, Deep Clean L127/C133/Grain37/Shadow43,
Stronger light-halo cleanup on and Clean edge fringes off.

| Action | Conditions | MacBook Neo |
| --- | --- | --- |
| Deep Clean GPU Export | P7310446.ORF, 4640×3472, Lensfun off, smoke and finished-parity capture on 6ad6ed7e | 24.7–29.0 s, no fallback |
| Deep Clean CPU Export | Same native ORF, forced CPU with finished-parity capture on 6ad6ed7e | 266.3 s, 1.62 GB peak |
| Deep Clean GPU Export / Proof | Same ORF, 1200×898 finishing, d1e5ac24 | 10.0 / 9.8 s, byte-identical, 1.68 / 1.79 GB peak |
| Deep Clean CPU Export / Proof | Same ORF and 1200×898 finishing, forced CPU on efc49860 | 214.2 / 218.0 s, byte-identical, 1.40 / 1.43 GB peak |
| Deep Clean GPU Export | DSC05622.ARW, 7968×5320, Lensfun Auto, 6ad6ed7e | 63.4 s driver wait with DevTools recording, 3.87 GB peak. Superseded for speed comparisons by the controlled rerun below. |
| Deep Clean GPU Proof | Same Sony grade and full-size settings, independent GPU turn | 60.7 s driver wait with DevTools recording, 3.85 GB peak, byte-identical to Export |
| Deep Clean CPU Export | Same native Sony grade, forced CPU with finished-parity capture on d1e5ac24 | 947.2 s, 2.67 GB peak |

On the Sony, the GPU turn took 45.4 s for Export and 42.1 s for Proof.
The native scene accounted for 24.2 / 23.2 s (Bayer search 14.8 / 13.8 s).
Finishing, readback and encoder handoff took 20.0 / 17.9 s. The actual
Export wait also included 3.4 s of CPU Bayer preparation and native file
encoding and verification. The decoded Sony pair peaked at 561.4 nits.
On the Sony CPU run, native reconstruction including Lensfun took 930.2 of
947.2 seconds. GPU delivery took 57.4 s inside the backend in that comparison;
the instrumented request took 90.4 s end to end, so it is not the
un-instrumented GPU timing baseline. Finished GPU/CPU HDR ΔE ITP was
0.0333 mean / 0.0785 p99.9 and SDR ΔE2000 was 0.0160 / 0.0641. The
pre-encode peaks were 557.979 and 558.044 nits.
On the native ORF CPU run, the reconstruction takes nearly the entire wait.
Finished GPU/CPU HDR ΔE ITP was 0.0363 mean / 0.0737 p99.9, and SDR
ΔE2000 was 0.0163 / 0.0427, below 0.5 / 3. Pre-encode HDR peaks were
999.998 and 999.282 nits. Independently rendered native Grade ORF samples
(three 256×192 crops; fixed cap and pointwise finishing) matched delivery
at HDR 0.000007 mean / 0.000026 p99.9 and SDR 0.00806 / 0.02595.
The 1200 px Proof initially took 21.0 s on 6ad6ed7e because it prepared the
scene twice. The retained endpoints remove the second turn, and reconstructed
Proof still returns a picture. The decoded pairs peaked at 278.7 nits on GPU
and 285.2 on CPU. Reducing the CPU delivery does not skip native Bayer
development, which took 212.7 of the 214.2 s Export wait.


## December 11, 2026 — Deep Clean delivery speed follow-up

MacBook Neo A18 Pro / 8 GB, 1408×794, same opened RAWs, Deep Clean
L127/C133/Grain37/Shadow43 and Ultra HDR JPEG settings as above. One sample
per action. The baseline is `ce42f493`. The after values are from this branch. Other system work
caused critical pressure during the large GPU trial, so its wall times do
not establish a regression or a speedup on an idle machine.

| Action | Baseline | After | Result |
| --- | ---: | ---: | --- |
| P7310446.ORF native CPU Export | 266.3–274.0 s | 193.9 s | 27–29% shorter, 1.94 GB app peak. |
| Same native CPU Proof | Not timed | 177.5 s | Independent action, identical Export bytes, 1.75 GB app peak. |
| P7310446.ORF native GPU Export / Proof | 24.7–29.0 s / not previously timed | 33.34 / 33.23 s | Both exact against the saved baseline, 2.08 / 2.04 GB peak. The later baseline capture with pre-encode instrumentation took 31.86 s to return, so this does not establish an end-to-end gain. |
| DSC05622.ARW native GPU Export / Proof, Lensfun Auto | 63.42 / 60.74 s driver wait | 79.34 s driver wait / not observed | Historical DevTools-on runs, not app wait. Export backend 47.11 s, 3.62 GB app peak. The Proof file was published before the test cutoff, and both files match the old SHA-256. |

The new separate Bayer search took 87.5 s of native ORF CPU Export. Other
RAW and scene reconstruction took 92.5 s. Finished HDR ΔE ITP against the
old CPU path was 0.00001150 mean / 0.00004090 p99.9. SDR ΔE2000 was
0.00000400 / 0.00001648. The finished HDR peak was exactly 999.2821655 nits
on both versions, below the 1000-nit ceiling. The new Export and Proof
decoded to 742.61 nits. A synthetic per-channel Lensfun comparison also
matched the former float32 sampler exactly. CPU Sony and reduced ORF were
not repeated within the 30-minute slow-check allowance.

Native GPU moves three float32 channels instead of four, with no additional
renderer packet copy. Sony worker time fell from 45.41 / 42.14 to
35.03 / 35.01 s. Finishing and handoff went from 20.04 / 17.88 to
11.91 / 12.36 s, while native scene assembly still took 22.23 / 21.90 s
and Bayer search alone took 12.41 / 12.60 s. The ORF finish-and-handoff
stage took 4.54 / 4.12 s compared with 5.75 s in the fresh baseline Export.
On the final Sony run, the driver received Export 32.23 s after the
backend timing ended. It reached the 2.6-minute run cap without receiving
Proof, but the backend logged the published Proof and a direct byte
comparison of its file passed. The identical Sony and ORF files decode
to the baseline peaks of 561.42 and 736.17 nits respectively.
The reduced ORF GPU route kept byte identity and reconstructed its Proof
during the strip trial (14.90 / 13.88 s during system pressure). The final
RGB path does not change resized delivery, so these are not new target
timings for that route. The unretained larger RGBA trial under critical
system memory pressure is not evidence of a product speedup or regression.

### Sony native GPU Export with network recording off

MacBook Neo A18 Pro / 8 GB, 1408×794 Electron, December 11. Four fresh
locked turns, alternating `ce42f493` then `dab48a93` twice. Same read-only
DSC05622.ARW, Lensfun Auto, native 7968×5320, same Deep Clean grade and
Q95 Ultra HDR JPEG with full Q95 gain map and 1000-nit guarantee. The
same driver timed the browser request, final filename and response.
DevTools Network logging was off during the export, but app networking,
GPU and safety checks stayed on. macOS pressure was normal before each
run and at every five-second sample. Pre-run free estimates in order
were 67%, 64%, 62%, 62%, with no increase in swap use.

| Stage | `ce42f493`, runs 1 / 2 | `dab48a93`, runs 1 / 2 |
| --- | ---: | ---: |
| Request → published JPEG | 37.69 / 37.42 s | 37.03 / 35.81 s |
| Request → app renderer receives complete response | 37.71 / 37.43 s | 37.04 / 35.83 s |
| Backend before GPU worker | 3.50 / 3.41 s | 3.42 / 3.39 s |
| GPU worker, total | 26.61 / 26.48 s | 25.14 / 25.40 s |
| Of that, native scene | 22.08 / 22.08 s | 21.76 / 22.25 s |
| Of that, final GPU finishing and handoff | 3.55 / 3.39 s | 2.49 / 2.29 s |
| Backend after GPU worker, including encoder preparation, encode, validation and publish | 7.59 / 7.54 s | 8.47 / 7.04 s |
| Peak observed app memory | 2.65 / 2.65 GB | 2.65 / 2.65 GB |

The whole request-to-file wait averaged 37.55 → 36.42 s, about 3% shorter
and inside the 5% timing noise band. The GPU handoff itself saved about
1.1 s. Its measured socket portion on the new route was 1.97 / 1.81 s.
The older worker did not split that out. The native scene remains the
largest cost. All four JPEGs matched the exact baseline SHA-256
`a818bf825da5ddd7ab2ac4b07a5953848efcf6b0d8f28c10b6d5cad5b5d1f1f4`.
No output or memory-limit changes. Proof speed was not retimed in this
comparison.

A separate four-run series with DevTools Network recording on reproduced
34–38 seconds of waiting **after** the app renderer already had the
response. The validated file was already published and the backend had
answered within milliseconds. The Electron process had a busy DevTools
thread and an idle main thread while Playwright drained copies of the
hidden GPU worker's large WebSocket pixel messages. Turning off only
DevTools Network logging reduced this test-only return delay to 2–16 ms
and also removed load from GPU delivery itself. Neither the debugger-on
times nor the earlier 63.42 / 79.34 s driver waits are valid app speed
comparisons. The real app does not record or wait for that debug traffic.

For this driver, `export_seconds` and `proof_seconds` now measure the
renderer request through reading the response. `*_driver_seconds` adds
the test round trip, with `*_driver_return_seconds` identifying the delay
after reading the response. Use plain Electron or turn off debugger
network collection for a speed comparison. Merely subtracting the
return lag still leaves the debugger's load in the render.
[Per-run memory and timing evidence](../../codebase/output/deep-clean-export-speed/gap/).


## December 10–11, 2026 — Single Grade open and Ultra HDR export (MacBook Neo)

MacBook Neo (Mac17,5, A18 Pro, 8 GiB), `5d704454`, locked 1408 × 794
Electron. One `open-export-baseline.js` replay, DSC08360 24 MP, the default
new-RAW look and full-size Ultra HDR JPEG Q85 with full Q88 gain map.

| Action | December 5 same-Mac range | This replay |
| --- | ---: | ---: |
| RAW open → exact Fit | 4.2–6.6 s | 3.97 s |
| Export → success | 7.7–10.9 s | 7.45 s |

No CPU fallback or ceiling retries. RAW development took 1.79 s, lens
remap 0.52 s, and session indexing 0.46 s. The export recorded 0.85 s for
encode and 0.49 s for metadata. The app reported 3.84 GB peak during export.
[Single-photo receipt](../../codebase/output/speed-round-2026-12-10/open-export.json).

## December 10–11, 2026 — Heavy Clean Grain matrix recheck (MacBook Neo)

MacBook Neo (Mac17,5, A18 Pro, 8 GiB), `5d704454`, locked 1408 × 794
Electron at 2×. Same DSC05622 heavy Grade recipe, seed and 90-cell order
as December 5 `53828da5`. The first pass reached 89 exact results and had
an external CPU workload during part of the run. The one clear recheck
reached all 90, no CPU fallback, peak app 3.87 GB. Flag beyond 15%, with
the existing 30 ms settle noise floor for substantial changes.

| Action, release to exact visible result | December 5 | First pass | Recheck |
| --- | ---: | ---: | ---: |
| Fit Splotch Size Small → Large | 10.39 s | >12 s cutoff | 8.86 s |
| 100% Splotch Size Small → Large | 1.02 s | 8.29 s | 6.90 s |
| 124.1% Splotch Size Small → Large | 0.39 s | 7.82 s | 5.80 s |
| 124.1% Splotch Size Large → Small | 0.08 s | 7.33 s | 3.92 s |
| 100% Color Splotches | 114 ms | 161 ms | 312 ms |
| 124.1% Exposure | 57 ms | 233 ms | 176 ms |

Both passes traced the native Size regressions to repeated Clean Grain
Fit preparation. Amount still gave no live picture at any zoom, taking
3.73–4.54 s to an exact picture on the recheck. The cold Fit enable and
Fit Bloom spikes did not reproduce. The [comparison JSON](../../codebase/output/speed-round-2026-12-10/matrix-comparison.json)
keeps all three samples keyed by cell and separates exact picture, full
settle and live cadence.

## December 10–11, 2026 — High ISO Grade speed round (MacBook Neo)

MacBook Neo (Mac17,5, A18 Pro, 8 GiB), product `5d704454`, locked
1408 × 794 Electron at 2×, Lensfun Auto, scopes collapsed. One disposable
profile, two ungraded 42 MP RAWs. The 38 cells reached an exact GPU picture.
These are baseline measurements for this driver. The December 8–9 High ISO
replays used different photos, lenses, slider steps, or zoom sequences.

| Exact picture action | DSC05622 | _DSC7970 |
| --- | ---: | ---: |
| Open plain RAW → Fit | 6.75 s | 8.32 s |
| First High ISO enable at Fit | 23.74 s | 25.01 s |
| Fit Denoise sliders, release / live pictures per second | 12–47 ms / 12.5–14.8 | 17–64 ms / 4.7–11.8 |
| Fit → 100% / native pan / 100% → Fit | 2.92 s / 1.16 s / 29 ms | 3.00 s / 1.23 s / 76 ms |
| 100% Denoise sliders, release / live pictures per second | 599–1,101 ms / 0 | 579–684 ms / 0 |
| Fit Stronger light-halo cleanup, on / off | 22.40 s / 0.43 s (disk hit) | 22.62 s / 23.69 s (disk miss) |

Native Exposure reached 25.5–27 live pictures/s and both Grade sliders
settled within 47 ms at either zoom. Clarity still ran at 8.7–10.7 pictures/s
at Fit and 17.9–19.3 at 100%. The 100% Denoise drags retain the prior Fit
Exposure and Clarity edits. Their foreground renders resolve all 20 visible
tiles in each pass, while Exposure and Clarity hit all 20 cached mixes.
The cold Fit and halo misses processed 216 native cores. On cold enable,
Bayer search alone took 13.3–14.3 s and late Bayer development 5.1–5.3 s
inside the whole wait. Plain open plus first enable sums to 30.49–33.33 s
of waiting. This is not a saved High ISO grade reopen. Peak app 3.29 GB.
[Raw replay](../../codebase/output/speed-round-2026-12-10/high-iso.json).

## December 8, 2026 — High ISO Step 28 native pan and cold 74% (MacBook Neo)

MacBook Neo (A18 Pro), 1408 × 794, Lensfun Off, fresh profiles under the
shared GPU lock. Before is the combined Step 24 merge `a12ee04c`. The cold
74% timer starts when High ISO is enabled on the ordinary RAW already shown
at 74%, matching the standalone Step 24 replay (`5ec46336`). The acceptance
target is under 10 s on each photo. Replays use the existing 5% timing band.

The 50 MP default pan reproduced the 2.78 s wait after the merge. The
native traces on `dbb9dd18` and `a12ee04c` took 1.97 and 1.93 s. Both drew
15 Grade tiles and resolved six High ISO tiles before presentation. The
merged trace spent 756 ms fetching a 31.5 MB ordinary RGB viewport before
the 376 ms native redraw. A second trace with that upload skipped drew
the same tiles in 414 ms and settled in 1.21 s. Native panning can now use
the exact Bayer reconstruction with the current viewport's source metadata
when the grade needs no original pixels for masks or Show Noise. The
scene-noise fit runs two independent windows at a time in the original
reduction order. The two-worker trial reached 10.17 s cold at 74% on the
50 MP file. Unrotated, lens-off display tiles then gained Fit's exact GPU
batching. [Pre-merge trace](../../codebase/output/review/high-iso-denoise/step28-premerge-default/timings.json) ·
[Merged trace](../../codebase/output/review/high-iso-denoise/step28-before-pan-trace/timings.json) ·
[Upload-skip trial](../../codebase/output/review/high-iso-denoise/step28-after-pan-trace/timings.json) ·
[Two-worker trial](../../codebase/output/review/high-iso-denoise/step28-trial-cold-74/timings.json)

| MacBook Neo action | DSC00786 (42 MP), before → after | DSC00636 (50 MP), before → after |
| --- | ---: | ---: |
| Cold High ISO at Fit, default replay | 18.71 → 19.97 s | 23.43 → 23.37 s |
| Cold High ISO at 74% | 8.07 → 7.18 s | 10.66 → 9.99 s |
| Fit → 74% | 1.65 → 0.89 s | 2.11 → 1.19 s |
| Pan at 74% after Fit | 1.23 → 1.22 s | 2.12 → 1.23 s |
| Pan at 74% after a cold start | 2.32 → 1.93 s | 3.60 → 3.20 s |
| Pan at 100% in the default replay | 1.48 → 1.17 s | 2.78 → 1.20 s |
| Slowest held slider step at Fit / 100% | 74 / 95 → 69 / 83 ms | 50 / 139 → 32 / 83 ms |
| Held / released Luminance at 74% after Fit | 66 / 145 → 63 / 127 ms | 64 / 195 → 50 / 78 ms |
| Held / released Luminance after a cold 74% start | 68 / 148 → 66 / 63 ms | 68 / 216 → 63 / 262 ms |
| Cold 74% → 100% | 0.85 → 0.77 s | 1.50 → 2.12 s |
| Peak app memory across the three timing replays | 2.68 → 2.80 GB | 3.41 → 3.48 GB |

The second cold Fit replay, run as part of Fit → 74%, took 20.10 → 19.96 s
and 23.31 → 23.38 s. The 50 MP cold zoom to 100% still had to fetch its
first native RGB viewport, which took 1.16 s in the final run. Its 74%
control release spent 9 ms drawing after the settle request reached the
renderer. Cold 74% opened in 9.24 / 11.92 s on standalone Step 24.
[Default before](../../codebase/output/review/high-iso-denoise/step28-before-default/timings.json) ·
[Default after](../../codebase/output/review/high-iso-denoise/step28-default/timings.json) ·
[Fit-to-74% before](../../codebase/output/review/high-iso-denoise/step28-before-fit-74/timings.json) ·
[Fit-to-74% after](../../codebase/output/review/high-iso-denoise/step28-fit-74/timings.json) ·
[Cold 74% before](../../codebase/output/review/high-iso-denoise/step28-before-cold-74/timings.json) ·
[Cold 74% after](../../codebase/output/review/high-iso-denoise/step28-cold-74/timings.json)

Both Sony photos matched their prior persisted Fit terms and slider hashes
with Lensfun Off and Auto. Their 74% terms and five slider mixes matched
the full-width replay and the standalone Step 24 receipts at both measured
positions. At 100%, the whole visible pan matched a redraw through the
ordinary RGB source path byte for byte in all four photo and lens pairs.
Step 15a matched the three verified Bayer sources and all 26 crop and gate
comparisons. Its metrics file was byte-identical to Step 26b.
[Grade verification](../../codebase/output/review/high-iso-denoise/step28-parity/timings.json) ·
[Step 15a verification](../../codebase/output/review/high-iso-denoise/step28-step15/metrics.json)

## December 8, 2026 — High ISO Step 26b Fit batching with Step 25 (MacBook Neo)

MacBook Neo (A18 Pro), 1408 × 794, fresh Electron profile under the shared
GPU lock. The left values below are the earlier Step 25 Grade receipt for
the same product code as `fe4a03ed`. The right values are one run with
Step 26 batching added in this commit. Step 24 work could share the Mac's
CPU time. The separate replays use Step 25's 5% timing band.

| MacBook Neo action | DSC00786 (42 MP), Step 25 → Step 26b | DSC00636 (50 MP), Step 25 → Step 26b |
| --- | ---: | ---: |
| Cold High ISO at Fit, Lensfun Off | 22.90 → 20.13 s | 27.81 → 23.71 s |
| First Lensfun Auto at Fit | 19.37 → 17.70 s | 22.23 → 19.25 s |
| Fit → 100% | 1.88 → 2.05 s | 2.12 → 2.06 s |
| Pan at 100% | 1.37 → 1.47 s | 1.45 → 1.67 s |
| Slowest slider step at Fit | 100 → 59 ms | 63 → 59 ms |
| Slowest slider step at 100% | 83 → 90 ms | 83 → 84 ms |
| Sampled whole-app peak | 3.30 → 3.32 GB | 3.38 → 3.42 GB |

The Bayer search overlapped the CPU scene fit. The cumulative wait for its
validated model was 0.3 ms on each cold Fit before the late batches, even
with 3.78 and 2.07 s of CPU model work. Both photos matched all four
persisted Fit term hashes and all 16 slider mix hashes across Lensfun Off
and Auto. Warm reopen used the saved Fit terms without reading Bayer
again. Step 15a verified three RAWs and passed all 26 crop and gate
comparisons. Its metrics file matched Step 25 byte-for-byte, including
the worst mean ΔE 2000 of 0.00002310 and zero p99 throughout.
[Step 25 Grade receipt](../../codebase/output/review/high-iso-denoise/step26b/step25-grade-reference.json) ·
[Step 26b Grade receipt](../../codebase/output/review/high-iso-denoise/step26b/timings.json) ·
[Step 15a metrics](../../codebase/output/review/high-iso-denoise/step26b/step15-metrics.json)

## December 8, 2026 — High ISO Step 26 precision and Fit overhead (MacBook Neo)

MacBook Neo (A18 Pro), 1408 × 794 points, base `944e8b83`. Five percent
is the smallest useful whole-action gain. The experimental half-precision
Bayer search had a separate 15% minimum and had to pass all 26 exact-GPU
crop comparisons (mean ΔE 2000 < 1, p99 < 3).

| Bayer search only, ABBA on the MacBook Neo | DSC00786 (42 MP) | DSC00636 (50 MP) |
| --- | ---: | ---: |
| Whole photo, 896 px cache-fill cores | 13.98 → 12.71 s (−9.1%) | 16.86 → 15.23 s (−9.7%) |
| Unclipped 100% viewport, 448 px cores | 2.88 → 2.57 s (−10.7%) | 3.15 → 2.83 s (−10.1%) |

ABBA entries are the mean of two runs per shader. The viewport was
2816 × 1588 physical pixels with full overlapping native cores. Inputs
were resident for the test and timings exclude source preparation and
work after Bayer search. The Neo exposes `shader-f16`. The trial kept
accumulation, the patch-box sum, and pilot gate arithmetic in float32. It
converted samples to half after scaling signed Bayer by 1/8 and variance
by 1/128, and bounded the normalized residual before squaring. The speed
criterion failed on both RAWs and at both sizes, so production remains
float32. The image gate passed 26/26. Both maxima were on the row-corrected
Sony dim ring, mean 0.011411 (gentle) and p99 0.582005 (full).
[Interleaved timings](../../codebase/output/review/high-iso-denoise/step26-half/timings.json) ·
[Crop scores and native PNG filenames](../../codebase/output/review/high-iso-denoise/step26-half/metrics.json).

The 896 px late-development trial used the Clean Grain-style up-front
workspace check, with a 448 px fallback on refusal. It kept the same
448 px reduction rectangles and the order of additions to each output
pixel, but that was not sufficient. On the 42 MP Sony the persisted Fit
terms and three of four Lensfun-Off slider mix hashes changed. Lensfun
Auto, still on 448 px tiles, matched all five hashes. The wide
late-development path is not kept. Late shader work was 4.39 s in the
wide trial versus 6.33 s in the initial 448 px run. The runs had different
CPU load and do not establish a matched whole-action gain.

The retained 448 px path groups the cached Bayer copy, row correction,
and late development passes in one submission per tile. Its scratch
textures are reused only within the serialized Fit build and released
after it. No sampling, float accumulation, cache share, or memory ceiling
changed. The main Grade replay matched the baseline SHA-256 of the full
persisted float32 terms and each of four rendered slider mixes, on both
Sonys and with Lensfun Off and Auto. It used the directly served app after
the test-only route override closed during the cache transfer.

| Grade work on the MacBook Neo | DSC00786 (42 MP) | DSC00636 (50 MP) |
| --- | ---: | ---: |
| Cold Fit Bayer GPU work other than NLM | 6.64 → 4.87 s | 8.08 → 5.77 s |
| Same work, separate candidate run | 4.84 s | 5.99 s |
| Whole-app peak across the Off/Auto Grade replay | 3.19 → 2.75 GB | 3.38 → 2.98 GB |

The GPU rows include row correction, cached Bayer copies and late
development, but exclude sensor preparation, Bayer search, image
reduction, and Lensfun assembly and remapping. The direct 448 px replay
cut measured time in those stages by 27–29% with identical pictures.
The Step 15a replay verified all three RAWs, passed all 26 comparisons and
matched the previous full error receipt (worst mean ΔE 2000 0.0000231,
p99 zero). Shared CPU load varied substantially over the whole trial. [Initial Grade baseline](../../codebase/output/review/high-iso-denoise/step26-before/timings.json) ·
[Direct exact replay](../../codebase/output/review/high-iso-denoise/step26-direct-after/timings.json).

Cold Fit showed more variation than the late GPU stages. The two old
Grade runs spanned 24.90–29.26 s (42 MP) and 29.35–35.09 s (50 MP).
The three new observations spanned 27.92–35.26 s and 30.27–46.25 s.
The lighter-load samples in the last shared lock were 29.26 → 27.92 s
and 35.09 → 30.27 s. In the direct parity replay alone, source
preparation took 12.67/22.81 s versus 5.65/6.30 s in the initial baseline.
Do not use those whole-action ranges as a controlled speed comparison.
[Repeated baseline](../../codebase/output/review/high-iso-denoise/step26-repeat-before/timings.json) ·
[Repeated candidate](../../codebase/output/review/high-iso-denoise/step26-repeat-after/timings.json).

On `247747e0`, both 74% requests still refused the whole reduced-plane
allocation before preparing any Bayer tile. With a fresh High ISO request
at an already-set 74% zoom, the old/new time to refusal was 0.71/0.69 s
on the 42 MP Sony and 0.18/0.21 s on the 50 MP Sony. From an accepted
Fit picture, Step 23 and this replay reported 0.93/0.51 s and 1.34/0.91 s
to the same refusal. These are not load times. There was no accepted
74% picture to pan or adjust. [Cold 74% baseline](../../codebase/output/review/high-iso-denoise/step26-cold74-before/timings.json) ·
[Cold 74% replay](../../codebase/output/review/high-iso-denoise/step26-cold74-after/timings.json) ·
[Fit to 74% replay](../../codebase/output/review/high-iso-denoise/step26-fit74-after/timings.json).

## December 8, 2026 — High ISO Step 24 visible 74% (MacBook Neo)

At `944e8b83`, the 1408 × 794 Neo could not show either Sony at 74%.
The full reduced grid needed 1.86 GB of slider terms for DSC00786 and
2.19 GB for DSC00636 before any reduction. Both allocations were refused
at the existing graphics budget. The previous Fit picture stayed on
screen, so there is no before timing for an accepted 74% picture, pan
or slider update.

A 74% draw now requests the existing Grade viewport's tile footprint, not
the whole reduced frame. Its Bayer and Lensfun samples, reduction grid and
accumulation order are unchanged. A pan keeps overlapping term tiles and
releases offscreen tiles before preparing new ones. Fit keeps the whole-photo
path. The shared RAW preparation and Bayer transfer are unchanged.

On the 1408 × 794 MacBook Neo, Lensfun Off, measured from the Grade
action to an accepted picture. The cold 74% test enables High ISO after
the ordinary RAW is already visible at 74%. The Fit baseline is Step 23,
measured with parallel CPU load. Do not count the difference at Fit as a
speed gain. The bounds-only change does not speed up Fit.

| MacBook Neo action | DSC00786 (42 MP), before → after | DSC00636 (50 MP), before → after |
| --- | ---: | ---: |
| Cold High ISO at Fit | 29.06 → 26.02 s | 37.68 → 30.20 s |
| Cold High ISO at 74% | Refused in 0.30 s → 9.24 s | Refused in 0.18 s → 11.92 s |
| Fit → 74% | Refused in 0.93 s → 1.60 s | Refused in 1.34 s → 2.33 s |
| Pan at 74% after Fit | No picture → 1.32 s | No picture → 1.85 s |
| Pan after a cold 74% start | No picture → 2.22 s | No picture → 3.48 s |
| Held Luminance 100 → 60 at 74% after Fit | No picture → 66 ms | No picture → 51 ms |
| Luminance release at 74% after Fit | No picture → 66 ms | No picture → 96 ms |
| Cold 74% → 100%, no High ISO Fit prepared | No 74% picture → 0.78 s | No 74% picture → 1.63 s |
| Peak app memory, cold 74% replay | 1.79 GB, refused → 2.73 GB | 2.27 GB, refused → 3.11 GB |
| Peak app memory, Fit-to-74% replay | Not sampled → 2.53 GB | Not sampled → 3.10 GB |

The first 74% picture used 36 of 216 native cores and 48 of 260,
respectively. The measured pan reused 60% of the terms. There was no
approximate High ISO picture. The cold replay ran no Fit reduction on the
pan, slider move or transition to native. Its held Luminance step took
68 / 48 ms and its release took 63 ms on both photos. Cold first load is
still above 10 s on the 50 MP file. [Cold baseline](../../codebase/output/review/high-iso-denoise/step24-baseline-cold-74/timings.json) ·
[Cold 74%, pan and native handoff](../../codebase/output/review/high-iso-denoise/step24-bounded-cold-qualified/timings.json) ·
[Fit, pan and slider replay](../../codebase/output/review/high-iso-denoise/step24-bounded-fit/timings.json)

The Grade parity run matched all five float32 terms and five slider mixes
byte-for-byte against the full-width 74% reference at both pan positions,
on both photos, with Lensfun Off and Auto. The persisted Fit terms and
slider hashes matched the previous receipts. Step 15a passed all 26
crop/gate comparisons (worst mean ΔE 2000 0.0000231, p99 zero). The
both-lens Grade replay peaked at 2.96 / 3.08 GB with the bounded display
surface. [Grade parity receipt](../../codebase/output/review/high-iso-denoise/step24-parity-final/timings.json)

## December 8, 2026 — High ISO Step 20 cold Fit (MacBook Neo)

Click to accepted exact picture on the A18 Pro Neo at 1408 × 794, after
opening an ordinary Grade session with Lensfun Off. A fresh Electron
profile for each run kept Fit cold. Baseline `9478404d` with instrumentation
and the candidate ran consecutively in one shared GPU lock. Five percent is
the smallest useful whole-action change. A CPU-contended first screen was
not used for the comparison.

| MacBook Neo action or stage | DSC00786 (42 MP) | DSC00636 (50 MP) |
| --- | ---: | ---: |
| Cold High ISO at Fit | 27.48 → 25.92 s | 32.32 → 28.87 s |
| RAW decode and cleanup | 3.75 → 0.80 s | 4.30 → 0.86 s |
| Sony row fit, before | 2.51 s | 3.31 s |
| Noise model, before | 1.37 s | 1.40 s |
| Bayer upload, before | 0.22 s | 0.29 s |
| Exact Bayer NLM search, before | 12.38 s | 14.69 s |
| Other GPU preparation, before | 6.71 s | 7.77 s |
| Reduction, before | 0.18 s | 0.21 s |
| Other setup and presentation, before | 0.34 s | 0.36 s |

Grade's existing sensor cleanup fit and repair list avoid a repeat cleanup
on a matching RAW. It still unpacks Bayer and measures Sony rows before
applying the repairs. Full persisted float32 Fit terms and the default and
three extreme slider previews matched the baseline byte-for-byte. A trial
of bounded row strips matched the original row fits but was slower, so the
row algorithm did not change.
[Before](../../codebase/output/review/high-iso-denoise/step20-before/timings.json) ·
[After](../../codebase/output/review/high-iso-denoise/step20-final/timings.json)

### First Lensfun Auto

| MacBook Neo action or stage | DSC00786 (42 MP) | DSC00636 (50 MP) |
| --- | ---: | ---: |
| First Lensfun Auto at Fit | 22.42 → 19.06 s | 20.65 → 20.84 s |
| GPU Fit plane build with Lensfun | 12.81 → 9.36 s | 11.00 → 10.67 s |
| GPU late preparation within that build | 9.82 → 6.33 s | 7.64 → 7.45 s |

Fit can look ahead in the Lensfun remap to retain soon-needed native tiles
in the same cache slots. It does not rerun the Bayer search. The 50 MP
action change is within the 5% noise band. The wait outside the GPU Fit
build still takes about 10 s, including ordinary Grade RAW replacement.
The 42 MP source's ordinary CPU RAW decode alone took 4.10 s including
1.70 s for Lensfun. Pairing remap output tiles was exact, but did not
reliably beat the prior first-Auto timings and was discarded.

With Auto and Off each compared independently, both photos' float32
Fit terms and four rendered slider pictures matched bit-for-bit.
Warm reopen stayed at 4.65/5.69 s without a Bayer transfer. The longest
slider update at Fit or 100% was 84 ms. The largest whole-app peaks were
3.212/3.404 GB, below 4 GB. The Step 15a verified-source replay passed
all 26 crop/gate comparisons.

## December 8, 2026 — High ISO Step 17 persisted Fit (MacBook Neo)

The real Grade driver reopens a disposable saved project at 1408 × 794 and
waits for the exact High ISO picture. Starting from Lensfun Off, it also
builds Auto's different Fit result, then switches off and reuses the
original terms. No cached Bayer file is needed. The two warm reopens each
made zero High ISO Bayer requests. Disk load to resident Fit terms took
148–171 ms. Each Fit file holds
88.2 MB of float32 terms before its integrity digest.

| MacBook Neo action | DSC00786 (42 MP) | DSC00636 (50 MP) |
| --- | ---: | ---: |
| Cold High ISO at Fit | 27.83 s | 32.42 s |
| Fit → 100% | 1.99 s | 2.11 s |
| Pan at 100% | 1.47 s | 1.48 s |
| First Lensfun Auto at Fit | 22.31 s | 21.10 s |
| Lensfun Off at Fit, cache hit | 4.25 s | 4.33 s |
| Reopen saved Grade at Fit, cache hit | 4.67 s | 6.09 s |
| Sampled whole-app peak | 3.067 GB | 3.265 GB |

Fit cache restore reproduced the default preview and all three extreme
slider combinations byte-for-byte. Source, output size, lens recipe and GPU
identity misses, corruption fallback and lossless restore were checked
separately. Cold Fit and the first Lensfun Auto still pay for exact processing.
[Both-photo run](../../codebase/output/review/high-iso-denoise/step17/timings.json)

## December 8, 2026 — High ISO Step 17 filtered-Bayer reuse (MacBook Neo)

Whole action to accepted Grade picture, both runs alone in the shared GPU
lock at 1408 × 794. Baseline `c2f8901e`, equivalent code after the
prototype-only `fb68437f`, then the implementation in this commit. Treat
changes within 5% as timing noise because Step 16 paired runs overlapped
by several percent.

| MacBook Neo action | DSC00786 (42 MP), before → after | DSC00636 (50 MP), before → after |
| --- | ---: | ---: |
| Cold High ISO at Fit | 30.75 → 27.63 s | 38.59 → 32.79 s |
| Fit → 100% | 4.20 → 1.81 s | 4.21 → 1.94 s |
| Pan at 100% | 1.89 → 1.53 s | 2.18 → 1.38 s |
| Apply Lensfun Auto at Fit | 54.09 → 21.67 s | 45.34 → 20.72 s |
| Sampled whole-app peak | 2.385 → 2.552 GB | 2.610 → 2.874 GB |

The slowest accepted slider update was 83 ms. The original Lensfun
path kept the Bayer upload but cleared the native and Fit picture caches.
Rebuilding the overlapping lens source regions repeated Bayer NLM.
The new route keeps the lens-independent NLM result, not the rendered
picture. Cold Fit runs NLM on larger cores, then develops and reduces in the
original 448 px order. The locked Step 15a replay passed all 26 checks and
the reused native-stage and slider-plane samples were bit-identical,
including across both 896 px filter boundaries.
[Baseline](../../codebase/output/review/high-iso-denoise/step17/before.json) ·
[Retained Bayer run](../../codebase/output/review/high-iso-denoise/step17/filtered.json)

## December 8, 2026 — High ISO Step 15b in Grade (MacBook Neo)

The compact native planes retain the two neutral correction terms once per
pixel at float32 precision. That keeps the visible sensor tile set resident
through all four drags. The final locked run used the same 1408 × 794 setup
with no other test suite running. The implementation is in the same commit
as this record.

| MacBook Neo action | DSC00786, 42 MP | DSC00636, 50 MP |
| --- | ---: | ---: |
| Cold High ISO at Fit | 36.15 s | 42.48 s |
| Fit → 100% | 4.59 s | 4.61 s |
| Pan at 100% | 2.05 s | 2.28 s |
| Fit Luminance / Color | 41–64 / 25–54 ms | 18–24 / 32–39 ms |
| Fit Grain / Shadow Color | 18–36 / 18–47 ms | 31–95 / 32–38 ms |
| 100% Luminance / Color | 64–180 / 52–62 ms | 49–129 / 50–64 ms |
| 100% Grain / Shadow Color | 81–83 / 82 ms | 81–84 / 78–82 ms |
| Apply Lensfun Auto at Fit | 61.56 s | 51.02 s |
| Sampled app peak | 2.147 GB | 2.503 GB |
| High ISO Bayer transfers | 1 | 1 |

All accepted slider updates, including each initial movement, fell below
200 ms. Cold Fit remains above the accepted 14–17 second first-build target.
[Final timings](../../codebase/output/review/high-iso-denoise/step15b-grade/timings.json)

### Initial implementation

Both Sony RAWs opened in the locked 1408 × 794 Electron window with Lensfun
off. The driver times an action until the requested picture is accepted.
Fit and 100% each have three accepted updates per slider. The full Python
test suite was also running on the Mac during this first measurement.

| MacBook Neo action | DSC00786, 42 MP | DSC00636, 50 MP |
| --- | ---: | ---: |
| Cold High ISO at Fit | 44.10 s | 56.12 s |
| Fit → 100% | 6.14 s | 6.93 s |
| Pan at 100% | 3.89 s | 4.60 s |
| Fit Luminance / Color | 33–79 / 32–126 ms | 46–239 / 30–178 ms |
| Fit Grain / Shadow Color | 32–53 / 16–87 ms | 25–100 / 26–134 ms |
| 100% first drag update | 3.20–4.50 s | 3.48–3.72 s |
| 100% later Luminance / Color | 101–118 / 91–125 ms | 83–127 / 82–127 ms |
| 100% later Grain / Shadow Color | 97–113 / 80–122 ms | 92–121 / 95–118 ms |
| Apply Lensfun Auto at Fit | 101.48 s | 87.70 s |
| Sampled app peak | 2.307 GB | 2.607 GB |
| Bayer fetches through Lensfun and all measured edits | 1 | 1 |

This experimental build processes the exact Step 13 tiles at Fit. It still
misses the 14–17 s initial cold target. Native first movements rebuilt tiles
after the previous release. Later movements reused the prepared planes. Lensfun
redeveloped the underlying RAW picture and remapped the prepared sensor recipe
without a second High ISO Bayer transfer.
[First-run timings](../../codebase/output/review/high-iso-denoise/step15b-grade/first-run-timings.json)

## December 8, 2026 — High-ISO Step 16 exact speck repair (MacBook Neo)

Same MacBook Neo (A18 Pro, 8 GB, Metal WebGPU), locked Electron at
1408 × 794, 448 px source cores. The stock Step 15a and the new exact
speck kernel ran twice per case, in opposite variant order, with the same
resident signed RAW and both gates. These are submission-to-completion
and upload timings, excluding RAW preparation and test fixture transport.
Use the paired values below for the comparison. Sustained-load timings
varied more than in the earlier, shorter baseline run.

| Native case | Speck stage, stock → exact Step 16 | Upload + GPU, stock → exact Step 16 | Pruned trial only, upload + GPU |
| --- | ---: | ---: | ---: |
| 42 MP DSC00786 | 4.36 → 0.97 s | 35.67 → 32.16 s | 23.49 s |
| 50 MP DSC00636 | 4.77 → 1.23 s | 39.74 → 38.74 s | 27.90 s |
| DSC00786 100% clipped viewport | 118.3 → 28.9 ms | 1043 → 860 ms | 656 ms |

The entries are medians of two runs. The 50 MP whole-frame ranges
overlap (36.93–42.54 s stock, 37.34–40.13 s exact Step 16), so they do
not establish an overall 50 MP gain. The speck stage itself is faster in
every run. No larger tile or NLM math change was adopted. Even with the
exact repair speed-up, cold whole-frame processing misses 10 s.

The 896 px tile reduced the separate 42 MP whole-frame diagnostic from
32.48 s to 28.05 s but raised peak GPU allocation from 44 MB to 143 MB
and slowed processing the same 100% view without clipping tiles from
1.16 s to 2.65 s. Keep the 448 px shared lattice. The fringe eigenvector
and pair-variance reciprocal alternatives did not save time on the whole
42 MP photo. Large offset batches, subgroup shuffles, weight early-out,
and alternate staging did not show a repeatable win.

The 2,172-offset trial is not used by the app. Its worst exact-vs-pruned
ΔE 2000 mean/p99 were 1.119/5.192 for the full gate and 1.664/8.154 for
gentle, both on the dim ring. Five of the 18 crop/gate pairs exceeded the
original thresholds. [Native crop sheet and stage timings](../../codebase/output/review/high-iso-denoise/step16-pruned/index.html)
· [Exact-kernel and tile screens](../../codebase/output/review/high-iso-denoise/step16-pruned/exact-tuning.json).

## December 7, 2026 — High-ISO Step 15a WebGPU baseline (MacBook Neo)

Standalone tile pipeline on the MacBook Neo (A18 Pro, 8 GB, Metal WebGPU),
research base `ca03d4d9`, implementation in the same commit as this entry.
Locked 1408 × 794 Electron, 448 px cores. One run per whole photo and
three warm 100% viewport trials on the same 42 MP RAW. These are native
denoise timings, not Grade open, Fit presentation, or export timings.
The table times upload or each submission through completion. Both gates
are run from the same retained result.

| MacBook Neo stage | DSC00786, 42 MP | DSC00636, 50 MP | DSC00786, 1408 × 794 at 100% |
| --- | ---: | ---: | ---: |
| Decode and RAW preparation (once) | 2.50 s | 3.55 s | Reused |
| Sony split-bank row fit (once) | 1.93 s | 3.37 s | Reused |
| Scene-noise fit (once) | 1.01 s | 1.22 s | Reused |
| Tile upload | 0.281 s | 0.361 s | 9–10 ms |
| Subtract row offsets | 0.139 s | 0.177 s | 4–6 ms |
| Staged Bayer NLM and guides | 16.12 s | 20.18 s | 466–487 ms |
| Green reconciliation | 0.314 s | 0.399 s | 9–11 ms |
| Float confidence AHD | 0.880 s | 1.075 s | 25–27 ms |
| Fine grain and guides | 0.882 s | 1.086 s | 26–27 ms |
| Edge fringe repair | 1.142 s | 1.391 s | 34–36 ms |
| Chroma speck repair | 2.604 s | 3.195 s | 74–78 ms |
| Guided colour cleanup | 0.777 s | 0.981 s | 21–23 ms |
| Shadow gate, full / gentle | 0.189 / 0.154 s | 0.233 / 0.194 s | 5.1–5.2 / 4.1–4.8 ms |
| Upload + GPU stages, both gates | **23.48 s** | **29.27 s** | **684–707 ms** |
| Driver wall, incl. diagnostic tile transport | 45.49 s | 56.95 s | 1.38–1.64 s |
| Peak GPU allocator charge | 42.9 MB | 42.9 MB | 41.2 MB |
| Sampled Electron and backend physical footprint | 0.953 GB | 0.938 GB | 0.919–0.920 GB |
| Separate CPU preparation peak RSS | 1.62 GB | 1.76 GB | Reused |

The fixture fetch and debugger transport added 21.55/27.13 s on full
frames and 0.65–0.67 s per viewport. They are not a Grade latency estimate.
The app census is under the unchanged 4 GB limit, with RAW preparation
measured as an isolated helper. An active, graded photo is not included.
The two banks disagreed on all four DSC00636 phases, so its row fit applied
zero correction. The 10 s whole-action target is not met, even without
test transport, Grade or display work. The gate itself is suitable for
warm reuse, but the cold viewport does not fit the realtime drag budget.
[Review and metrics](../../codebase/output/review/high-iso-denoise/step15-app-baseline/index.html)

## December 7, 2026 — Offline Step 9 Bayer NLM sweep (MacBook Neo)

Prototype in the same commit as this entry, measured from research base
`8929c30f`. One serial observation per setting on seven native 512×512
crops. Variant timings charge the shared patch matching used by that
setting. Full-frame preparation, scoring and writes are outside the timing.

| Machine / action | Range across seven crops | Conditions |
| --- | ---: | --- |
| MacBook Neo A18 Pro / Step 8 NLM reference | 6.82–9.72 s | Original 368 px context. Includes green reconciliation and crop confidence AHD. |
| MacBook Neo A18 Pro / search 10 | 0.91–1.05 s | 128 px context and the same green reconciliation and crop AHD. |
| MacBook Neo A18 Pro / search 30 | 7.08–8.21 s | Same 128 px context. Fewer broad shadow colour patches by eye. |
| MacBook Neo A18 Pro / balanced | 3.91–4.56 s | 128 px context. Includes both weights, both crop developments and residual blend. |

[Control sweep and crop timings](../../prototypes/high-iso-denoise/step9-nlm-sweep/NOTES.md).

## December 7, 2026 — Offline Step 8 Bayer denoise crops (MacBook Neo)

Prototype in the same commit as this entry, measured on research base
`666a7d3b`. One serial observation per native 512×512 crop. These are
informational kernel/stack timings, not a whole-photo wait or speed target.

| Machine / action | Range across five crops | Conditions |
| --- | ---: | --- |
| MacBook Neo A18 Pro / Step 6 and frozen AHD controls | 1.22–1.70 s | Crop stack only after full-frame development and fit. |
| MacBook Neo A18 Pro / joint float Bayer NLM | 7.03–9.91 s | Includes green-phase reconciliation and crop confidence AHD, with up to 368 px input context on each side. |
| MacBook Neo A18 Pro / joint float Bayer NL-Bayes | 11.26–15.95 s | Same scope, two covariance passes. |
| MacBook Neo A18 Pro / NLM plus wide colour and grain | 7.12–10.04 s | Same NLM path plus guided colour and neutral grain, excluding scoring and PNG writes. |

[Per-crop results](../../prototypes/high-iso-denoise/step8-bayer-patch/NOTES.md#grain-calibration-and-timing).

## December 6, 2026 — Shared Clean Grain noise estimate trial (Windows PC)

Same Ryzen 5 7600 / RTX 4070 Ti, 6.0 GB setting, 2560 × 1440, locked
disposable Electron. The candidate on `7b8785c2` was not adopted.

| Action | Observation | Conditions |
| --- | --- | --- |
| IMG_0790, cold native noise model request | WebGPU 179.5 ms → shared CPU 678.0 ms (+498.5 ms). Shared cache hit 2.3 ms. | Same image and session, GPU measurement pipeline prewarmed. One observation of each path, fast tests in background. The fit changed from 16 to 64 windows. |
| IMG_0790, full-size Maximum Fidelity AVIF, active 1000-nit target | GPU Export 128.9 s, GPU Proof artifact 143.3 s, CPU Export 108.9 s. | Independent jobs and the existing exact encoded-peak option. GPU retried twice and CPU once. Not comparable to the uncapped baseline below. GPU Proof and Export matched bytes. |
| Sony DSC08360 and Canon IMG_0114, full-size Q100 Ultra HDR JPEG | Sony GPU Export / Proof artifact / CPU Export 35.2 / 34.1 / 29.6 s. Canon 24.6 / 24.5 / 21.3 s. | Independent jobs, existing streamed GPU trial. GPU Export and Proof matched bytes for both photos. Decoded CPU/GPU HDR p99.9 exceeded 3 on both. |

HDR GPU/CPU agreement on IMG_0790 was 0.096 / 6.089 before encoding and
1.278 / 20.943 after decode, mean / p99.9 Delta E ITP. Neither passed the
unchanged <1 / ≤3 gate. The candidate passed the seven delivery smoke
cases, 1,858 Node tests and 5,550 Python tests. The four known Clean Grain
tile/strip assertions still failed. Receipts and the unadopted patch:
`codebase/output/clean-grain-shared-fit-dec6/`.

## December 6, 2026 — Separate delivery noise estimates (Windows PC)

Denoise measurement fix `56188f1a`. Ryzen 5 7600 / RTX 4070 Ti, 6.0 GB,
2560 × 1440, Maximum Fidelity AVIF, disposable Electron.

| Full-size diagnostic | Export wall time | Proof to visible | Result |
| --- | ---: | ---: | --- |
| Canon IMG_0790, 18 MP Clean Grain, cold CPU | 67.3 s | 69.8 s | Exact after separate CPU measurements |
| Canon IMG_0790, 18 MP Clean Grain, warmed CPU | 63.6 s | 66.3 s | Exact after Grade published its GPU measure |
| Canon IMG_0790, 18 MP Clean Grain, opt-in GPU | 60.9 s | 63.2 s | Exact when each job independently ran on GPU; the immediate Proof after Export fell back to CPU at the app limit and did not match |
| Sony DSC08360, 24 MP, forced CPU | 41.7 / 42.2 s | 50.6 s | Three of three pairs exact |
| Sony DSC08360, 24 MP, GPU with CPU Proof fallback | 43.4 / 45.3 s | 57.2 s | GPU repeated exactly; guard rejected 246 invalid Proof pixels. CPU fallback passed decoded HDR at 0.597 / 2.922 |
| Canon IMG_0114, 18 MP, GPU | 57.7 / 56.1 s | 63.4 s | Three of three pairs exact |

These are diagnostic timings, not a speed comparison. The 18 MP CPU
pairs peaked at 4.86 GB, and the independent GPU cases at 5.74 GB.
Scratch receipts: `codebase/output/noise-estimator-dec6/` and
`codebase/output/open-export-baseline/`.

## December 6, 2026 — Maximum Fidelity AVIF test run (Windows PC)

At `251736e8` on the Ryzen 5 7600 / RTX 4070 Ti PC, 2560 × 1440, the
locked opt-in Sony DSC08360.ARW check observed **65.2 and 63.8 s** for
two independent 24 MP exports and **71.3 s** to visible full-size Proof.
The three Q100 artifacts were byte-identical (123.6 MB each), no GPU
fallback, with a sampled **5.534 GB** peak on Proof. These observations
include agreement instrumentation and concurrent fast-test load. This
is a test-only setting, not a Web Default speed comparison.

The standalone read-only DSC00950 project check on the same PC took
**194.3 s** for CPU export and **191.7 s** for full-size CPU Proof, with
the project cropped to 4608 × 4608. The 31.4 MB files were identical,
and the project and its curated RAW were unchanged.

The separate 18 MP Clean Grain CPU case observed **65.8 s** for Export
and **67.6 s** for full-size Proof, but failed exact file identity. A
boundary-instrumented replay reproduced the mismatch. These are diagnostic
waits, not qualifying performance results.

## December 6, 2026 — Overlay Backlog (Windows PC)

Ryzen 5 7600 / RTX 4070 Ti, 2560 × 1440, 6.0 GB, disposable Electron.
Baseline `c6f81419` vs `6113db36`, same HEIC grade and 30-second drag.
First presented feedback was 11.3 → 11.2 ms, and p95 frame gap 151.5 →
155.5 ms (+2.6%, within 5% measurement noise), with 200 frames from 204
moves in both. Cold picture catch-up after release was 2.77 s with the new
hold. Both runs kept the retained tile. Backend growth was 25.0 MB after
the change against the unchanged 2 GiB guard.

December 6 lifecycle recheck on the same Windows PC and settings,
`7866ad47` plus the Grade conflict-reply fix: cold catch-up was 2.89 s
against the existing 10 s gate. First feedback was 16.5 ms, p95 frame
gap 175.8 ms, and 189 pictures were presented from 193 moves. Backend
growth was 39.4 MB. A separate CPU encoder was running, so this is a
correctness replay, not a controlled drag-speed comparison. No GPU
safety recovery was reported.

## December 6, 2026 — Independent Edge Colour Delivery (Windows PC)

Three fresh locked Electron profiles, `fe14c08c`, Ryzen 5 7600 /
RTX 4070 Ti, 2560 × 1440, 6.0 GB. Grade first GPU picture was
15.418–16.619 s for Sony and 6.609–6.850 s for Canon. Separate Library
GPU preparation was 4.851–5.168 s and 2.477–2.915 s, respectively.
Both actions produced the same file per photo across the three takes.
No GPU safety fallback in Library, Export or Proof. The deliberate CPU
Grade references aren't fallback samples. These replays do not close
the earlier unexplained delivery mismatch or the separate RAM gate.

Clean Grain CPU lab, `0a32467b` on the same PC: a 523 × 731
cross-boundary owner-crop trial took 6.40 s for alternate tiles and
4.40 s for alternate strips, vs 1.23 s for the shipping serial render.
Neither alternate form passed all exactness checks. No app timing or
performance improvement is claimed for this prototype.

## December 6, 2026 — Grade Edge Colour handoff (Windows PC)

Ryzen 5 7600, RTX 4070 Ti, 2560 × 1440, unchanged 6.0 GB. Same two RAWs
and 200 ms memory census, `d3cb69dc` baseline and one-plane candidate.
No competing AVIF process. First current GPU Grade picture was 15.815 →
15.437 s Sony and 5.715 → 6.772 s Canon in the stress sequence. The
candidate normal replay was 15.590/6.697 s, within the earlier normal
range. These are single observations, not a claimed speed gain or a
controlled estimate of transfer overhead. The Sony Library injected
rejection completed on CPU in both stress runs. No delivery recovery.
[Peak memory, routes and file agreement](audits/2026-12-05-pc-phase6-triage.md#december-6-grade-edge-colour-app-memory).

## December 5, 2026 — Phase 6 round B (Windows PC)

Ryzen 5 7600, RTX 4070 Ti, 2560 x 1440, 6.0 GB app setting. The focused
Micro Grain replay used the same DSC00636 RAW bytes and recipe with fewer
preceding modules. These differences are measured observations, not
isolated speed gains. Cold cells are single samples.

| Action | Earlier | Round B | Tested code and conditions |
| --- | --- | --- | --- |
| Micro Grain cold Fit settle | 39.37 s | 33.45 s | 7a166a5d, RAW-only copy, CPU with Lensfun. Native work 30.234 to 25.715 s; no throughput fix claimed. |
| Micro Grain Fit Amount | 0.895 s settle, 6.195 GB peak | 0.723 s, 5.712 GB | 7a166a5d. Process baseline 5.290 to 4.980 GB; all matching compositor fingerprints unchanged. |
| Micro Grain cold settle at 100% | 10.95 s, 4.738 GB | 8.94 s, 3.419 GB | 7a166a5d. Native Amount peaked at 3.984 GB; all four prior fingerprints matched. |
| Tiled stacked Detail, Global Clarity radius | 60 analysis passes | 60 passes, 20.2 ms instrumented render | 179e9afc. Six byte-exact Direct/Tiled comparisons; 24-pass gate still fails. This is not device-only timing. |
| Edge Colour, Library phase | 6.347 GB before release rejection | 5.977 GB Sony, 5.405 GB Canon | 78dd7f2c and ddc4de8a. Sony forced typed recovery 18.40 s; Canon GPU 8.13 s. Separate Grade import samples reached 6.101 GB (Sony) and 6.508 GB (Canon). |

[Comparability, recovery, and outstanding checks](audits/2026-12-05-pc-phase6-triage.md#round-b-exactness-and-working-room).

## December 5, 2026 — Phase 6 module timing (Windows PC)

Ryzen 5 7600 and RTX 4070 Ti, 2560×1440, mains, 6.0 GB app ceiling,
db495b73 application code. Medians of five repeated gestures with two
warm-ups, with single cold Denoise probes. These are the first comparable
PC module-audit rows, not a matched replay against November 29.

| Action | Current observation | Conditions |
| --- | --- | --- |
| Film ON minus OFF, Exposure at Fit | +11.2 / +10.5 ms first GPU frame, 0 / +1.8 ms settle | Typical Canon / large Sony, both below +100 ms |
| Film Grain Amount at 100% | 98.6 ms first GPU frame, 301.6 ms current feedback, 7.6 ms settle | Large Sony, Tiled, high baseline spread |
| Micro Grain at Fit and 100% | 39.37 s and 10.95 s cold settle | Large Sony, CPU for unsupported GPU lens correction. Cold Fit backend: 5.994 s preparation, 30.234 s native reconstruction, 0.836 s Lensfun, 1.262 s reduction. Fit Amount drag sampled 6.195 GB (5.290 GB baseline). |
| Edge Colour RAW release peak | 6.347 GB private commit | Second attempt, Sony DSC00264 Library GPU development, before rejection. GPU process 3.926 GB; main Python 0.958 GB. Below existing 6.6 GB brief peak allowance, above 6 GB setting. |

[Full PC baseline and targeted rechecks](audits/2026-12-05-pc-phase6/summary.md).
On the same Windows PC at Fit, the fresh Tone-first rechecks measured
cold Denoise settle of 2.12 s (typical Canon) and 4.25 s (large Sony).
These fill two missing measurements, not a paired speed comparison.

JPEG XL High Fidelity isolated runner: 52.4 s before and 57.4 s after
scoping the capture hook, one run each on this PC at 2560x1440. Both full
drivers passed. These are end-to-end receipts, not evidence of a speedup.
The original 45.4 s failures were before the first Python program phase.

## December 5, 2026 ? Finished delivery rejection (Windows PC)

Windows PC (Ryzen 5 7600, RTX 4070 Ti, 64 GB RAM, HDR, 2560 ? 1440,
Electron 43.4), guard commit `dd468c9c`. The locked agreement check used
two separate exports and a fresh full-size Proof per format, matching
encoding controls, with dithering and descriptive export metadata off.
Each action had its own GPU job. Auto and Force SDR used the same
Delivered file without an artifact rebuild or reconstruction.

| Photo and format | Export wall time | Full-size Proof to visible | Export repeat bytes | Both exports vs. Proof bytes | Perceptual agreement |
| --- | ---: | ---: | --- | --- | --- |
| Sony DSC08360 default RAW ? AVIF | 22.48?22.49 s | 26.59 s | Identical | Identical | Pass |
| Sony DSC08360 default RAW ? Ultra HDR JPEG | 9.62?9.75 s | 12.10 s | Identical | Identical | Pass |
| Canon IMG_0114 curated sidecar ? AVIF | 23.06?23.64 s | 27.45 s | Identical | Identical | Pass |
| Canon IMG_0114 curated sidecar ? Ultra HDR JPEG | 9.33?9.40 s | 11.80 s | Identical | Identical | Pass |

The identical files imply zero decoded HDR ?E ITP and SDR ?E 2000
differences (mean and P99.9). The finished HDR and SDR float hashes for
each photo also match the earlier clean GPU captures. Those earlier
captures used a different dithering setting for encoding.

**Active 1,000-nit Clip.** Canon +3 EV, authored before opening the
disposable project. Full-size AVIF and Ultra HDR JPEG Proof both used
GPU-rendered HDR and SDR. The exact pre-encode maximum was 1,000.000 nits
for every encode attempt. The unchanged encoder ceiling correction
finished at 997.904 nits (AVIF, four corrections) and 999.841 nits
(JPEG, five corrections). These were encoder corrections, not GPU
render retries or CPU rerenders. The JPEG Proof was visible in 46.13?46.98 s
and passed the same-file toggle. Its file and every codec input matched
byte-for-byte before and after the exact reduction optimization. An in-app grade notice blocked the
AVIF take's toggle step after its capped artifact was built and shown.
The uncapped AVIF recheck acknowledged that notice without altering the
grade and passed the toggle.

**Memory.** The app census peaked at 6.488 GB on Sony JPEG export and
6.521 GB on Canon AVIF Proof. Both exceeded the 6.0 GB setting and
were below the 6.6 GB brief allowance. The independent, once-per-second
Windows process-tree sampler caught 6.810 GB during that instrumented
Canon AVIF Proof, above the 6.6 GB allowance. Its cause was not isolated
and the run does not clear the memory gate. On the capped JPEG Proof,
the app census peaked at 5.321 GB and the independent sampler at
4.928 GB across the two takes. Neither limit was changed.

**Fallback.** The default Sony and Canon agreement runs and the capped
Proof renders had no CPU fallback or naturally rejected GPU result.
The injected HDR red value (10??), SDR value (1.01), and SDR Peak Fit
anchor (10??) each logged one rejection and fell straight to CPU. All
three delivered JPEGs matched the separately forced-CPU file. Two
valid GPU controls matched each other before and after the injections.

**Guard cost.** On the same PC, a warm 6,024 ? 4,024 float32 buffer
scanned in 128-row bands took a median **8.9 ms per uncapped lane**
and **335 ms for an active-cap HDR lane** (nine passes, no rendering
or encoder). Reducing the three transport channels with two elementwise
maxima brought the capped scan down from 744 ms without changing
a single peak bit in the reference comparison at either project white.
The uncapped HDR bound is 65,504? before sharpening, or about 5.06?10??
with sharpening (the bounded WGSL target luminance divided by the
sharpening floor, rounded outward). The SDR Peak Fit check adds no
texture readback or GPU submission.

Machine-readable receipt: `codebase/output/open-export-baseline/pc-dec5-delivery-guard.json`.
Windows GPU qualification still needs a known-good card. No Phase 6 or
release sweep was run.

## December 5, 2026 — One Delivered Proof viewer (Windows PC)

Windows PC (Ryzen 5 7600, RTX 4070 Ti, 64 GB RAM, 2560 × 1440 at 1×),
HDR enabled, Chromium 150 / Electron 43.4. One locked uninstrumented
Sony DSC08360 take, same default grade and format settings as the Windows
baseline below. Auto displayed the actual temporary full-size artifact.
Force SDR and Auto kept that file and made no reconstruction or build
requests. Explicit simulation still requested one reference view on demand
in the separate Proof size/finishing interaction check.

| Full-size Sony Proof to visible picture | Before | One Delivered viewer | New sampled app peak |
| --- | ---: | ---: | ---: |
| AVIF gain map | 57.1 s | 18.2 s | 6.12 GB |
| Ultra HDR JPEG | Not measured | 9.8 s | 6.29 GB |

Both new peaks were below the 6.6 GB brief peak allowance. The instrumented
AVIF diagnostic take reached 6.67 GB and is not used for the normal-view
memory comparison. No memory limit, color conversion, or highlight ceiling
changed. These were default grades without an active peak target.

**Display validity.** Against the same encoded SDR primaries with their
gain maps removed, Force SDR differed by at most one 8-bit display code
value in the cropped 720 px pictures for both formats. Mean absolute
display-code differences were 0.156 for AVIF and 0.001 for JPEG. The Auto
control differed by 7.776 and 6.200 respectively on the HDR display.

**Initial agreement bug.** Neither Sony Proof hash matched the saved export in
the normal run. In the diagnostic run, the two standalone GPU AVIF
exports and the AVIF Proof used the same requested encoding settings.
Each job's HDR Y4M hash was different, and so was each SDR Y4M hash.
This places the observed AVIF divergence before libavif compression and
rules out the new viewer and container metadata as the explanation for
that divergence. The third diagnostic row is full-size Proof by action
ID and artifact SHA-256. Its `proof:false` flag was wrong because the
name check saw the dot-prefixed encoder staging file.

**Boundary follow-up, same Windows PC.** The post-lens source bytes
matched within each group. Both formats already differed in the finished
GPU HDR floats, upstream of AVIF Y4M or JPEG linear HDR/SDR JPEG staging.
Two Sony GPU export takes differed at 36 HDR samples for AVIF and 21 for
Ultra HDR JPEG. The six captured Sony SDR frames were byte-identical.
Canon also returned impossible HDR values, and one pair of its AVIF
exports differed in SDR by ΔE 2000 mean 40.83 (limit below 1). Some HDR
values were large enough to overflow the standard HDR perceptual metric.
These are not perceptual passes. The bad HDR values were concentrated in
red samples and reached about 10³⁸ in scene-linear RGB. The nonstreamed
GPU handoff checks finiteness, so such values can reach the encoder
without being rejected. This matches the PC's prior GPU-corruption
symptoms. It does not identify a deterministic grade or encoder defect.

The second Sony take moved the HDR outliers to different coordinates
despite the same source. A targeted SDR texture probe found identical
bytes in its sampled region through tile rendering and both float
copies. The region first differed in the output-mapped texture, before
readback. In two jobs its maximum red fell from 0.917 to about 1.6×10⁻¹¹.
That further localizes the SDR failure to GPU finishing. It does not
establish which GPU operation first corrupts the HDR lane.

Native decode confirms the Canon AVIF difference is visible in delivery,
not merely a byte mismatch. The two exports scored mean / P99.9
5.038 / 36.753 ΔE ITP for HDR and 40.723 / 96.726 ΔE 2000 for SDR.
Against the first export, the full-size Proof also missed both limits.
The repeat Sony AVIF take also failed both measures after native decode
(mean 6.055 HDR and 13.357 SDR between the two ordinary exports).
Canon Ultra HDR JPEG's first two GPU exports differed before encoding.
A fresh, full-texture-probed take had no HDR outliers and both exports
and full-size Proof matched byte for byte at every recorded boundary.
This is a clean diagnostic take of an intermittent issue, not a fix.
Its sampled app peak was 5.653 GB.

In a separate Canon run with a 1,000-nit Clip target and +3 EV, the GPU
AVIF input reached exactly 1,000.000 nits and did not go over in any
attempt. The first encode reconstructed to 2,511.849 nits and was not
published. The existing local correction finished at 997.904 nits.
The later Proofs in that take fell back to CPU after Grade preemption
and did not have the authored cap enabled. They are not capped GPU
Proof checks. The run's sampled app peak was 5.339 GB. There was no
change to either limit or the retry policy.

The instrumented Sony run peaked at 6.629 GB during its second JPEG
export and at 6.433 GB during Proof. This diagnostic crossed the 6 GB
setting and the export sample also crossed the 6.6 GB brief allowance.
It is not a normal-view memory comparison or a limit waiver.

Forced CPU on Sony used the same post-lens source hash as the GPU runs.
Two ordinary exports and a full-size Proof matched at every recorded
boundary in both formats, including the finished float frames and file
bytes. The sampled CPU app peak was 4.413 GB.

Evidence: `codebase/output/open-export-baseline/pc-proof-native-sony.json`,
`pc-proof-implemented-sony.json`, and the base comparison and input
hash receipts under `codebase/output/proof-force-sdr/`. The boundary
follow-up is in `codebase/output/open-export-baseline/pc-dec5-proof-export-boundaries.json`.

## December 5, 2026 — Delivered-first Proof trial (Windows PC, not enabled)

Same Windows PC, `9f084128` product code, Sony DSC08360 default grade,
2560 × 1440, one isolated Electron take under the shared lock. The
test-only probe showed the decoded full-size Delivered AVIF in the normal
Proof viewer, then let the original alternate-view requests continue
under the unchanged serial tile lock. The early picture and the final
view used the same verified 6024 × 4024 file. Both alternate views still
finished. No change to the renderer, encoder, HDR ceiling or app limits.

| Sony Proof milestone | Existing take | Delivered-first trial |
| --- | ---: | ---: |
| Artifact ready | 23.6 s | 17.8 s |
| Delivered picture visible | 57.1 s | 18.1 s |
| All views ready | 57.1 s | 41.8 s |
| Sampled app peak | 6.06 GB | 6.43 GB (5.79 GB up to first picture) |

The useful result is within the trial: the same picture was visible
23.7 s sooner than Ready for all views, a 57% shorter initial wait.
The two takes also differed in encode and tile times, so the full
57.1-to-18.1 s difference is not attributable to sequencing. The
6.43 GB trial peak stayed below the 6.6 GB brief allowance, but was higher
than in the baseline take. Do not ship it on this evidence.

**Existing agreement issue verified beyond file bytes.** The Windows
default Sony Proof and export again had different hashes. Native decode
found 1,421 different 10-bit base YUV samples of 36.36 million. The
3-stop HDR reconstruction differed in 39.26 million of 72.72 million
10-bit samples, with mean absolute difference 0.865 code levels. These
are sample comparisons, not perceptual acceptance tests. Even the
separate Sony export hashes differed between fresh takes, so the cause
is not isolated to Proof's UI or to metadata. No proof of an HDR ceiling
regression from these unbounded default recipes. Keep the existing
agreement requirement. The early-publish experiment remains diagnostic.

Evidence: `codebase/output/open-export-baseline/pc-dec5-delivered-first-sony.json`
and `codebase/output/pc-dec5-focused/sony-delivered-first/decoded-comparison.json`.

## December 5, 2026 — RAW open, Proof and delivery baseline (Windows PC)

Windows PC (Ryzen 5 7600, RTX 4070 Ti, 64 GB RAM, 2560 × 1440 at 1×),
product code at `9f084128`. One validated fresh Electron take per photo
under the shared GPU lock. Sony DSC08360.ARW used the default new-RAW
look. Canon IMG_0114.CR2 used its curated sidecar. Both used AVIF q85
with a half-size gain map, then Ultra HDR JPEG q85 with a full-size q88
gain map, then full-size AVIF Proof. No active HDR target or retries in
these default recipes. No portrait delivery was run.

| Photo | RAW open → exact Fit | AVIF export | Ultra HDR JPEG export | Full-size Proof → visible Delivered | App peak, Proof |
| --- | ---: | ---: | ---: | ---: | ---: |
| Sony, 24 MP | 5.5 s | 15.9 s | 10.6 s | 57.1 s | 6.06 GB |
| Canon, 18 MP | 3.6 s | 20.7 s | 8.4 s | 61.4 s | 5.59 GB |

**Where the wait went.** Sony spent 2.66 s in RAW development, 0.44 s
in the lens remap and 0.87 s drawing the settled Grade picture after the
source was attached. Canon RAW development took 1.50 s and the settled
draw took 0.71 s. GPU AVIF rendering and handoff took 4.65 / 4.16 s for
Sony / Canon and the encoder itself took 9.11 / 14.76 s. JPEG's GPU
render and post-render preparation dominated the measured wait more
than the helper itself. No GPU pixel rejection or delivery fallback.

**Proof.** The AVIF artifact was ready in 23.6 / 23.0 s, followed by
33.4 / 38.4 s for the pair of serialized alternate target reconstructions.
The default Delivered view waited for both even though it shows the
artifact, not either reconstructed tile. The Sony sampled peak crossed
the 6 GB setting and triggered trims, but stayed below the 6.6 GB brief
peak allowance. Full settled recovery was not measured. Both files used
the GPU, but on this PC **neither default-recipe AVIF Proof SHA-256
matched its export**. These are timings, not a Proof/export identity
qualification.

The first attempts successfully wrote AVIF files but were rejected by
the harness before the remaining actions. On Windows, Electron's
backend log uses the launcher's PID and the raw trace uses the Python
worker's PID. The campaign now matches the one trace's format, exact
source path and all logged slices to the same export action, with
all file, completion and dimension assertions intact. Verified receipts:
`codebase/output/open-export-baseline/pc-dec5-verified-sony/` and
`pc-dec5-verified-canon/`.

## December 5, 2026 — Focused Grade checks (Windows PC)

Windows PC (Ryzen 5 7600, RTX 4070 Ti, 64 GB RAM, 2560 × 1440 at 1×),
`9f084128`. Isolated real Electron runs under the shared GPU lock. HSL
collapse released the picker cursor in both HDR and SDR, cancelled the
pending sample and did not rearm on reopening. On DSC08360, split HDR/SDR
Compare showed the current shared Denoise revision on both panes after
turning it on in HDR, switching to SDR, turning it off there and returning
to HDR. The inactive SDR pane initially used its normal CPU-rendered
Denoise picture. This was not an invalid-GPU-pixel fallback.

Single Halation drag per zoom and dock state, with the observers and
authored heavy DSC05622 Clean Grain, HSL, Detail, Local and Portra recipe
from the Grade matrix. Native window and content viewport both verified.

| Zoom | Pictures/s, closed → Waveform | Matching Waveform updates/s | Release to graph / peak / exact picture |
| --- | ---: | ---: | ---: |
| Fit | 31.86 → 28.44 | 12.28 | 106 / 257 / 257 ms |
| 74% | 25.90 → 25.27 | 11.43 | 167 / 308 / 745 ms |

All four pictures settled exactly on WebGPU, and the settled graph and
peak fingerprints matched. Live matching Waveform frames trailed the
picture by at most 46 ms at Fit and 14 ms at 74%. The Fit picture rate
was 10.7% lower with Waveform open, just outside the proposed 10% goal.
The 74% drop was 2.4%. Both live picture rates met the 20–30 fps target.
One take per condition is not an estimate of normal variance. Sampled
whole-app peak 5.46 GB (during recipe preparation), GPU allocator peak
1.74 GiB. No invalid GPU-pixel fallback in these takes.
Evidence: `codebase/output/pc-dec5-focused/` (`hsl.log`, `compare.json`,
`scope.json`, and the focused driver).

## December 5, 2026 — Integrated heavy Grade matrix (MacBook Neo)

MacBook Neo (A18 Pro, 8 GB, 1408 × 794 at 2×), `53828da5`, DSC05622
42 MP with Clean Grain, HSL, Detail, Local and Portra Film. Same gesture
protocol and RAW as the qualified `79afa9b1` baseline. One locked take.
All 90 cells settled exactly, with 3.80 GB app and 1.39 GiB GPU peaks.

| Zoom | Regular live control cadence, scopes collapsed | Release to exact picture |
| --- | ---: | ---: |
| Fit | 15–30 fps | 255–423 ms, excluding cold Bloom |
| 74% | 14–35 fps | 714–917 ms |
| 100% | 15–36 fps | 711–896 ms |
| 124.1% | 19–35 fps | 713–877 ms |

Cold Bloom at Fit did not draw during the 1.50 s drag. The first frame came
0.66 s after release (0.39 s in the earlier take), and settled at 0.97 s.
Clean Grain Amount still showed no live frames. It settled in 6.7 s at
Fit and 6.6 s at 74% this time, up from 5.0 and 5.1 s. At 100% and 124.1%
it took 5.1 and 4.6 s.
Fit Small → Large was still the slowest Clean Grain Size operation at
10.4 s. Timing spans point to Clean Grain solve/calibration during the
overlapping HSL whole-picture preparation, not to the scope paint.
The single before/after take does not establish the cause of the timing
increase. Evidence: `codebase/output/review-realtime-matrix-integration-dec5/matrix.json`.

## December 5, 2026 — Integrated Grade scopes (MacBook Neo)

MacBook Neo (A18 Pro, 8 GB, 1408 × 794 at 2×), `8a2c3056`, DSC05622 heavy
stack with Clean Grain. Isolated `grade-realtime-matrix.js --scope-study` under
the shared GPU lock, one Exposure and Halation drag per mode and zoom.

| Zoom | Picture cadence with scopes open | Matching scope updates/s | Release to graph | Release to peak estimate |
| --- | ---: | ---: | ---: | ---: |
| Fit | 18–20 fps | 10.2–11.7 | 42–121 ms | 275–393 ms |
| 74% | 20–29 fps | 9.8–12.3 | 131–237 ms | 308–344 ms |
| 124.1% | 20–25 fps | 10.5–11.5 | 117–212 ms | 275–333 ms |

All 24 cells reached exact settle. The graph and peak update had the same
fingerprint; all matching scope frames trailed the picture by less than
70 ms. The graph met the 300 ms goal in all 18 open cells. The peak number
met it in only three, but arrived within 300 ms of the graph in all 18.
Sixteen cells met the live scope cadence goal. Opening the dock cost over
10% of the shown picture rate in three Halation cells (Fit Waveform, 74%
Histogram and Waveform). Other cells went faster with it open, so one take
does not isolate the cost. Peak app/GPU memory was 3.27 GB / 1.08 GiB.
Evidence: `codebase/output/review-scopes-integration-dec5/matrix.json`.

## December 5, 2026 — Mac AVIF ceiling checker trial (not enabled)

MacBook Neo (A18 Pro, 8 GB), `d51e3e38` plus the unlanded macOS native
transport candidate. Paired full-size CPU AVIF exports from already open RAW
pixels, Q85, 1000-nit Highlights target, ordinary 1% encoding allowance. One
ordered pair per photo with mode order reversed on Canon. The control uses
the existing intermediate PNG. The trial passes the same reconstructed
samples as raw RGB16. Neither uses different encoder settings.

| Photo | CPU export, PNG → raw | All decoded ceiling checks, PNG → raw | Attempts |
| --- | ---: | ---: | ---: |
| DSC08360.ARW | 86.5 → 63.7 s | 44.2 → 23.5 s | 3 |
| IMG_0114.CR2 | 23.9 → 19.2 s | 10.1 → 5.5 s | 1 |

The AVIFs matched byte for byte, and every decoded peak and correction grid
matched. This saves work only on AVIF deliveries that run a ceiling check,
not the default Canon and Sony exports measured below or Proof tile builds.
The macOS build, 110 targeted Python tests, and the locked all-codec
CPU/GPU ceiling and Proof identity check passed. The candidate is not on
this branch. Full candidate suites and the one final portrait rerun were
not completed.

## December 5, 2026 — Open and export baseline (MacBook Neo)

MacBook Neo (A18 Pro, 8 GB), 1408 × 794 window, `192c7721`
(`research/unified-multiscale-grade`, without `fix/hdr-peak-ring`). One fresh
app per launch: cold open → exact Fit → 50% → 100%, then full-size AVIF and
JPEG Ultra HDR exports with app defaults (AVIF q85, half-size gain map;
JPEG q85, gain map q88 full). Sony and Canon: two launches with the export
order swapped. Portrait: one launch (Steve stopped the repeat). Sony
DSC08360 used the default new-RAW look. Canon IMG_0114 used its curated
`.hdrf` (no Denoise, no HDR target). Portrait DSC05622 used Steve's recipe
(Clean Grain HDR Denoise; SDR Denoise off; Peak Fit 300-nit target). Other
agents' GPU runs used the shared lock between launches.
Rerun: `node tests/performance/open-export-baseline-campaign.cjs --reps 2`.
Open and zoom times come from the first driver version, which timed frames by their
animation-frame timestamp and could read up to one frame early. One portrait
first-frame reading was −26 ms. The fixed driver times each frame inside its callback.

| Photo | Open → exact Fit | 50% / 100% exact | AVIF export | JPEG Ultra HDR | Route, ceiling retries |
| --- | ---: | ---: | ---: | ---: | --- |
| Sony 24 MP | 4.2–6.6 s | 0.5–0.7 / 0.1–0.2 s | 17.3–28.6 s | 7.7–10.9 s | GPU, 0 (no target) |
| Canon 18 MP | 3.1–3.2 s | 0.4 / 0.2 s | 16.6–24.0 s | 6.3–12.7 s | GPU, 0 (no target) |
| Portrait 42 MP | 26.3 s | 0.5 / 1.2 s | 606 s | 249 s | CPU (Clean Grain policy), AVIF 3, JPEG 2 |
| Sony full-size Proof (AVIF, to observed Ready status) | | | 64.4 s | | GPU, 0 |

AVIF was slower in the first launch, where it ran first, than in the second,
where it ran after JPEG: Sony 28.6 vs 17.3 s (GPU render 4.4 vs 2.8 s,
encoder 17.4 vs 10.4 s, same bytes) and Canon 24.0 vs 16.6 s. JPEG does not
show the same pattern: Sony 7.7 s first vs 10.9 s second, Canon 6.3 s first vs
12.7 s second. With two launches, order and launch-to-launch variation are not
separated, so this is an AVIF-only observation and the cause is unknown.

**Open stages (backend, ms).** Sony: RAW development 1,830–2,940, lens remap
560–1,070, session indexing 490–630, analysis 450–570, colour 140–210, then
0.5–0.9 s from backend ready to first frame. Canon: development 1,270–1,290,
analysis 260, indexing 180–210, 0.6–0.8 s to first frame. Portrait: development 7,410, lens remap 1,530, indexing 1,350, analysis 890,
colour 570, with the backend ready at 12.0 s and the saved grade attached at 12.8 s. The
Clean Grain Denoise preview then took 13.4 s to the first frame at 26.2 s:
Clean Grain fit 1.93 s, grain source preparation 1.76 s, reduction 5.20 s,
and about 1.3 s and 2.8 s of unlogged gaps before reduction and before the frame.

**Export stages.** Sony AVIF (GPU): render of both renditions 4.5–6.9 s
(GPU turn 2.8–4.4 s, of which readback handoff to the backend 1.3–2.4 s),
AVIF encoder 10.4–17.4 s, y4m preparation 1.4–2.6 s, validation 0.9–1.5 s.
JPEG Ultra HDR (GPU): GPU turn 2.9–4.2 s, JPEG encode 0.9–1.1 s, metadata
0.5–0.7 s; 4–6 s is not attributed by the export clock (gain map and
container steps are untimed). Canon has the same shape (GPU creative 1.0–1.9 s).

**Portrait AVIF, 606 s.** The CPU rendered because Clean Grain GPU export is
still a trial (`cpu_delivery_policy`). Render 303 s: Film Grain 168 s,
Denoise 65 s, tone/colour 21 s, Detail 10 s, Bloom 8 s, Halation 7 s, SDR
lane 8 s. Then four encode+check attempts: 80, 88, 66 and 69 s (encode
28–41 s, decoded ceiling check 31–43 s each). Decoded peaks were 386.6,
301.8, 304.7 nits and then a pass, against a 300-nit target with 303
allowed. The second attempt was already within 1% but had to retry, because
only the first and last attempts may use the allowance. Retries cost 227 s
(37%) and the 22.7 MB file follows from the noisy SDR base. Portrait JPEG,
249 s: render 229 s (Film Grain 133 s, Denoise 40 s). Encoding took 4.85 s
across all three attempts, of which 1.69 s was the first. From the first
retry at 236.5 s to completion took 12.5 s; the JPEG decode check is untimed.

**Proof.** The full-size AVIF Proof artifact took 26.2 s, the same as an
export. The in-app reconstructions decode it again at full size. The two
simultaneous HTTP requests took 20.1 s and 37.9 s; the driver did not record
which target each request used. Full-size
tiles build one at a time to bound memory, so the 37.9 s includes the first
tile's build and is the combined wait, not an additional 37.9 s of SDR work.

**Memory.** Whole Electron tree (macOS footprint, includes main process,
renderer/GPU helpers, backend and encoders); the app's own census reads the
same. The historical sampler could include post-action cleanup; these are
sampled peaks, not exact maxima. Opens 1.2–2.6 GB. Every Sony and Canon AVIF export and the Sony JPEG
exports peaked at **4.0–5.5 GB** (renderer/GPU 2.5–2.8, Electron main
0.4–1.7, backend 0.9–1.2). Full-size Proof peaked at 5.5 GB. Some are above
the 4.4 GB brief-peak allowance for the 4 GB app setting; each export logged
a moderate cache-trim request.
Portrait CPU exports peaked at 4.3 / 3.6 GB, with 2.1 GB in the AVIF
encoder. No macOS pressure stop and no CPU fallback on Sony or Canon.
**Repeated export order (same Mac and commit, additional trace spans).** Four
fresh launches, Sony and Canon each with JPEG/JPEG/AVIF/AVIF and the opposite
order. The first AVIFs were 18.3 s Sony and 16.6 s Canon. AVIFs after JPEG
were 20.3–21.3 s and 16.4–17.1 s respectively. No consistent first-export
penalty. All AVIF bytes matched within each photo. JPEG usually took
7.2–8.7 s (Sony) and 5.5–6.1 s (Canon). The slow repetitions were 12.4 s
(Sony, slower GPU turn and post-render preparation) and 16.4 s (Canon, CPU
fallback). Do not mix the fallback with the GPU timing or hash comparison.
In the ordinary GPU JPEG runs, render and handoff accounted for 4.3–5.1 s
Sony and 3.1–3.6 s Canon. Encoder input preparation took 1.86–1.95 s Sony
and 1.24–1.29 s Canon. The native JPEG helper itself took 0.72–0.75 s and
0.48–0.54 s respectively. These trace spans nest, so they are not additional
times on top of the render and encoder totals.

**Verified on the refreshed base `5cf4328c`, same Mac and defaults.** In
one locked launch each, Sony and Canon opened to exact Fit in 5.3 and 2.7 s,
with exact 50%/100% zooms in 0.6/0.1 and 0.4/0.2 s. AVIF took 19.4 and
16.0 s and Ultra HDR JPEG took 7.3 and 5.6 s (all GPU). Sony full-size AVIF
Proof took 62.6 s to its decoded on-screen picture, with the same SHA-256
as the export. Its sampled app footprint reached 5.49 GB, above the brief
4.4 GB peak allowance. Neither Sony nor Canon used an HDR ceiling check in
these default-recipe runs. No new portrait run.
[Verified reports](../../codebase/output/open-export-baseline/resume-verified/summary.md).

**Integration check at `53828da5`, same Mac and default formats.** One
new locked launch per recipe: Sony and Canon opened to exact Fit in 4.9
and 3.4 s. AVIF took 19.6 and 20.7 s and Ultra HDR JPEG took 8.1 and 7.1 s
(all GPU, no HDR ceiling check). Full-size Sony AVIF Proof reached the
decoded picture in 52.2 s and matched the export byte for byte. It again
exceeded the 4.4 GB brief peak allowance (5.15 GB app footprint). The
Canon AVIF sample also reached 4.42 GB. This was one diagnostic pair, not
a speed win. No portrait rerun. Evidence:
`codebase/output/open-export-baseline/2026-12-05T04-11-35-39082/`.

Evidence: the retained December 5 `open-export-baseline/dec5` and
`chunk3/exp1` diagnostics from the two measurement worktrees.

## December 5, 2026 — Settled scope graph before its peak estimate (MacBook Neo)

MacBook Neo, 1408 × 794 points at 2× DPR, same DSC05622 heavy stack and
Exposure/Halation gestures, `5637ca9f` → `9c25759e`, separate takes under the
shared lock (`grade-realtime-matrix.js --scope-study`). The settled graph now
appears as soon as its own read finishes. Its peak stays labelled
"Peak (preview)" and the badge says Updating until the native peak estimate
lands, then only that number changes.

| Zoom | Release to settled scope, before | Release to settled graph, after | Release to peak estimate, after |
| --- | --- | --- | --- |
| Fit | 586–783 ms | 50–188 ms | 405–606 ms |
| 74% | 654–1,223 ms | 154–542 ms | 494–888 ms |
| 124.1% | 548–766 ms | 134–274 ms | 477–707 ms |

17 of 18 graphs arrived within 300 ms; 74% Exposure Vectorscope took 542 ms.
All 18 graph fingerprints matched the previous take, and the provisional and
final graphs were identical. All 24 pictures settled exactly. Live code was
unchanged; this take measured 11/18 cadence passes (misses 8.9–9.9/s) and
15/18 picture-rate passes (Fit Waveform ×2 and Fit Halation Vectorscope lost
16–23%), so read live cadence differences against the previous take as run
variance. Peak memory 3.079 GB app, 1.090 GiB allocator. Evidence:
`codebase/output/scopes-live-speed/graphfirst/matrix.json`.

## December 4, 2026 — Live scope action-to-paint follow-up (MacBook Neo)

MacBook Neo, 1408 × 794 points at 2× DPR, same generated heavy HDR
DSC05622.ARW stack and trusted Exposure/Halation slider gestures.
`7bac5f27` → review candidate `5637ca9f`, run separately under the shared
lock. The matrix records the animation frame following the scope canvas
draw as the first opportunity to see it. Read both gestures as a range,
not a run-to-run confidence interval.

| Zoom | Histogram updates/s | Waveform updates/s | Vectorscope updates/s | Release to settled scope |
| --- | --- | --- | --- | --- |
| Fit | 0 → 10.22–10.37 | 6.00–7.18 → 9.36–9.40 | 6.82–7.75 → 8.58–10.75 | 596–1,332 → 586–783 ms |
| 74% | 0 → 8.51–9.55 | 2.83–3.05 → 6.99–8.12 | 2.98–3.63 → 8.36–10.11 | 823–2,198 → 654–1,223 ms |
| 124.1% | 0 → 8.93–9.77 | 2.73–3.79 → 7.00–8.94 | 2.91–3.63 → 7.87–9.63 | 823–2,081 → 548–766 ms |

Candidate first-scope feedback was 43–130 ms at Fit, 90–189 ms at 74%,
and 85–132 ms at 124.1%. Max lag among matching picture/scope generations
was 144, 76, and 48 ms respectively. Six of 18 scope-open cells met the
cadence target. Seven missed the picture-rate guard. The biggest loss was
Fit Exposure with Waveform, 21.2 pictures/s collapsed versus 11.8/s open.
All six 74% cells stayed within the picture-rate guard on this take.
No cell reached settled scope in 300 ms. The native peak step alone took
390–585 ms on the candidate.

All 24 pictures settled and all 18 settled scope graph fingerprints
matched. Peak memory was 3.182 → 3.196 GB app and 1.093 → 1.090 GiB GPU
allocator. The 4.0 GB and 2 GiB caps stayed unchanged. No whole-picture
scope was replaced by viewport pixels. Scope/picture attribution and the
proposed targets are in the [ledger](briefs/realtime-drag-ledger-2026-12-04.md#live-scope-follow-up--proposed-acceptance).
Evidence: `codebase/output/scopes-live-speed/{before,after}/matrix.json`.

## December 4, 2026 — Steve-test scope and display-window follow-up (MacBook Neo)

Matched waveform replays on `5f2b5c0c` and the fix branch with the same
DSC05622 Grade, 1408 × 794 points, 2× DPR, scopes open and Clean Grain on.
Steve's app was closed. The fix run overlapped the fast CPU test suite.
Read the scope counts as a cadence check and the picture timing as a
trade-off, not as an isolated GPU benchmark.

| Action | Live scope updates/s, before → after | Median picture ms, before → after |
| --- | ---: | ---: |
| Fit Exposure | 8.44 → 7.07 | 63.7 → 70.4 |
| Fit Halation | 8.27 → 8.09 | 52.1 → 64.8 |
| 74% Exposure | 0 → 4.15 | 49.9 → 67.8 |
| 74% Halation | 1.27 → 4.10 | 42.9 → 65.8 |
| 124.1% Exposure | 1.31 → 3.83 | 50.0 → 50.3 |
| 124.1% Halation | 1.95 → 3.97 | 42.2 → 61.7 |

All six candidate gestures settled exactly. The candidate reached 2.970 GB
whole app and 1.090 GiB GPU allocator versus 3.166 GB and 1.072 GiB before.
At 74% Exposure the longest live wait including startup and tail fell
from 252 to 118 ms on these takes despite the slower median interval.
Evidence: `codebase/output/steve-dec4-{before,after}/matrix.json` in this test
worktree. The [ledger](briefs/realtime-drag-ledger-2026-12-04.md#steves-december-4-test-session)
records Steve's longer waits and the scope-mode caveat.

In a separate CPU-only comparison on a generated 3976 × 2660 source
(three takes, same MacBook Neo with background CPU tests), the cold
1028 × 642 display-window request with a 64-pixel halo went from 318 to
122 ms median. A warmed Clarity Radius change went from 408 to 29 ms
median for constructing the field, with identical result bytes. These
exclude backend transport and the GPU picture, and are not a replay of
Steve's 7968-pixel RAW or the whole zoom/action wait.

The locked DSC05622 Peak Fit replay settled all nine Exposure, Halation
and Clarity Radius gestures exactly at Fit, 74% and 124.1%, with scopes
collapsed. Clarity Radius's median picture interval was 105, 138 and
104 ms respectively, with 1,484, 1,728 and 1,739 ms to final Ready.
The run reached 3.181 GB app and 1.093 GiB GPU allocator. The editing
Peak check sampled 16 native patches in 241 ms and still returned the
same peak from one batched map as from 16 separate maps.

The locked Denoise-off DSC05622 waveform replay at 74% used four display
windows and no 507 or whole-source request. During Exposure it showed a
changed picture at 287 ms, then took 143 ms per picture (median), with
2.91 scope updates/s and 825 ms to exact Ready after release. Peak memory
was 2.717 GB app and 0.535 GiB GPU allocator.

## December 4, 2026 — Screen-resolution Grade at 74% (MacBook Neo)

Stock `535cd56d` → local candidate `15d964a7`, 1408 × 794 points at 2×
DPR, HDR with scopes collapsed. Cadence is the time between completed
app pictures while dragging. Saved DSC05622.ARW grade averages two
takes. The generated heavy grade used one take per cell.

| 74% control | Saved grade, milliseconds | Generated grade, milliseconds |
| --- | ---: | ---: |
| Exposure | 82.4 → 51.1 | 132.5 → 52.4 |
| Clarity | 80.6 → 50.0 | 133.6 → 59.1 |
| Texture | 79.8 → 50.0 | 139.8 → 50.6 |
| Grain Amount | 51.5 → 37.7 | 117.8 → 42.1 |
| Halation | 51.0 → 35.0 | 106.8 → 37.4 |

Both >15% and >30 ms are required to count. Exposure and Clarity on
the saved grade and all five generated-grade controls cleared that
rule at 74%. No Fit, 100% or 124.1% cell moved by both thresholds.
All 60 gestures reached an exact settle. Candidate peaks were 3.073 GB
app / 1.010 GiB allocator for the saved grade and 3.109 GB / 1.088 GiB
for the generated grade. See the
[drag ledger](briefs/realtime-drag-ledger-2026-12-04.md#screen-resolution-grade-below-100-december-4).

## December 4, 2026 — Halation tile-border feasibility (MacBook Neo)

Steve's saved DSC05622.ARW grade, `9612b9cd`, 1408 × 794 points at 2× DPR.
Removing GPU Halation completely was a timing diagnostic, not a candidate
picture or a change to the editor. The 74% Exposure drag took 82.8 ms per
picture in both stock gestures, 78.9 and 69.3 ms with normal planning and
Halation omitted, and 79.1 and 79.6 ms with the split Film route retained.
That last variant removed the 60 px Film reach, dropping the total
aligned border from 72 to 12 px and scheduled work from 11.712 to 9.969 MP.
No result met both the 15% and 30 ms thresholds. The
[drag ledger](briefs/realtime-drag-ledger-2026-12-04.md#tile-cost-and-halation-feasibility)
has the other zooms and failed exact tile trials.

An instrumented stock picture at 74% took 79.0 ms. Timed GPU passes
accounted for 56.6 ms, including Film Finish 25.4 ms at 4.829 MP and
Base Grade 10.0 ms at 5.589 MP. The app's publish tail after the GPU's last
write was 10.1 ms. Comparable examples were 64.8 ms at 100% and 44.0 ms
GPU-complete at Fit (36.1 ms between app observer callbacks, which can
precede completion at Fit). See the [exclusive frame budget](briefs/realtime-drag-ledger-2026-12-04.md#one-live-picture-with-gpu-and-waiting-time-on-one-clock).

## December 4, 2026 — Late Film edits with Local masks (MacBook Neo)

Steve's DSC05622.ARW, 1408 × 794 points at 2× DPR, HDR with scopes
collapsed. Two fps readings per cell, stock `4c9aeffc` → candidate.
Bloom uses the matching longer gesture from the separate stock run.
The Scan baseline disables only pre-Film and Finish reuse with Grain left
enabled. All 48 candidate gestures reached exact GPU Ready. The stock
40, longer Bloom baseline and separate eight Scan baseline gestures also
reached exact GPU Ready.
Fit is the existing reduced route, not a new Fit-to-export parity result.

| Drag | Fit | 74% | 100% | 124.1% |
| --- | ---: | ---: | ---: | ---: |
| Exposure | 20.1/27.9 → 22.2/28.3 | 11.5/11.4 → 12.0/12.0 | 15.2/19.3 → 19.5/15.9 | 20.3/20.4 → 20.0/20.1 |
| Print Contrast | 20.3/19.9 → 18.3/20.0 | 11.2/10.3 → 16.0/15.8 | 17.3/16.8 → 21.3/19.9 | 20.0/18.4 → 23.6/26.1 |
| Scan Sharpening | 20.3/23.3 → 30.1/29.3 | 10.0/9.9 → 21.3/20.6 | 16.0/16.4 → 29.4/29.2 | 22.7/22.5 → 28.8/29.9 |
| Grain Amount | 21.8/21.4 → 21.9/21.7 | 12.0/12.0 → 19.4/16.9 | 19.2/15.6 → 26.0/26.9 | 26.2/23.5 → 24.6/25.6 |
| Halation Amount | 20.2/20.1 → 23.0/23.3 | 12.1/11.8 → 19.3/19.6 | 18.4/17.3 → 25.0/29.8 | 24.1/26.5 → 25.4/26.8 |
| Bloom Amount | 19.9/20.4 → 29.8/30.1 | 12.3/13.1 → 29.2/26.5 | 19.9/19.3 → 36.4/30.1 | 20.8/20.6 → 35.7/36.1 |

At 74%, both Scan, Halation and Bloom gestures and one gesture each
of Print and Grain saved more than 15% and 30 ms per picture. No saved
gesture slowed by both. The 48-gesture candidate peaked at 3.208 GB app
and 1.118 GiB GPU allocator. The 40-gesture stock peaks were 3.168 GB
and 1.118 GiB. The separate Scan baseline peaked at 3.232 GB and
1.127 GiB.

On the Canon IMG_0114.CR2 matrix grade with a composed gradient/luminance
Local, Print at 74% reached exact GPU Ready in both takes per arm but
the draws did not report pre-Film hits. Cadence was 10.6/10.1 →
10.2/10.1 fps (94.6/99.0 → 98.0/98.6 ms), with peaks of 3.317 →
3.292 GB and 1.161 → 1.165 GiB. With Global Clarity off in both arms,
the no-hit result was 11.7/10.1 → 10.8/11.2 fps (85.7/99.5 →
92.7/89.1 ms), peaking at 3.389 → 3.356 GB and 1.161 → 1.164 GiB.
Neither comparison establishes a speed change on that photo. See the
[Film timing ledger](briefs/realtime-drag-ledger-2026-12-04.md#film-finish-measurement).

All 90 cells in the fixed matrix reached exact GPU Ready in 329.9 s versus
336.0 s in the Clarity receipt. Using both thresholds, faster/slower counts
were 1/0 steady cadence, 4/0 first live picture, 8/3 longest drag gap, and
8/2 release to Ready. The biggest slower Ready reading was 74% HSL
Saturation (829 → 965 ms), a single gesture. Peaks
were 3.595 → 3.560 GB app and 1.392 → 1.390 GiB allocator. This matrix
uses a gradient and does not exercise the later raster-only return of
borrowed Grain space.

## December 4, 2026 — Global Clarity candidate (MacBook Neo)

Steve's DSC05622.ARW saved grade, 1408 × 794 points at 2× DPR, HDR with
scopes collapsed, two gestures per control and zoom. Baseline `118e3629`
and the Clarity candidate each reached exact GPU Ready in all 24 gestures.
Values are the two gesture fps readings, before → candidate. Fit uses the
existing reduced route on both builds.

| Drag | Fit | 74% | 100% | 124.1% |
| --- | ---: | ---: | ---: | ---: |
| Exposure | 27.6/24.0 → 21.4/28.0 | 9.4/8.1 → 10.2/10.3 | 14.1/14.4 → 16.3/15.7 | 19.8/20.0 → 20.4/20.5 |
| Clarity | 25.6/27.0 → 29.1/26.1 | 9.9/10.0 → 11.7/11.7 | 15.0/15.4 → 19.8/17.4 | 20.2/20.0 → 20.7/20.9 |
| Texture | 20.1/20.1 → 20.3/20.2 | 10.0/9.6 → 11.7/11.9 | 16.0/16.2 → 19.3/19.8 | 20.1/20.0 → 20.0/22.5 |

Native Exposure still grades 11.71/6.84/4.41 MP at 74/100/124.1%, with a
72 px composed tile halo in both runs. Global Clarity adds no separate
tile border. Peak app memory was 3.236 → 3.222 GB and allocator memory
1.156 → 1.118 GiB. Timing moves at native zoom do not clear the joint
15% and 30 ms noise guard. See the [drag ledger](briefs/realtime-drag-ledger-2026-12-04.md#clarity-candidate).

The matched synthetic matrix, compared with the HSL receipt (which does
not include the scope readback fix above), reached 90/90 exact in 341.5 →
336.0 s. Its peak app memory was 3.638 → 3.595 GB and allocator memory
1.395 → 1.392 GiB. Above both noise thresholds the faster/slower counts
were 1/1 steady cadence, 14/4 first draw, 9/11 longest gap and 2/4 release to
Ready. No steady-cadence delta on the saved grade cleared both thresholds.

## December 4, 2026 — Read the settled scope peak once (MacBook Neo)

Matched eight filtered matrix cells at 1408 × 794 points and 2× DPR, on
`a220af00` before and after batching native peak-patch readbacks. All eight
reached exact Ready on both runs. One gesture per cell, so the existing
15% and 30 ms noise guard applies. Release to Ready, in milliseconds:

| Control | Before | After |
| --- | ---: | ---: |
| Fit Exposure | 431 | 378 |
| Fit Exposure, Histogram | 379 | 363 |
| Fit HSL Feather | 423 | 361 |
| Fit Texture | 383 | 350 |
| Fit Print | 463 | 378 |
| Fit Print, Histogram | 450 | 344 |
| Fit Vignette | 422 | 393 |
| 74% Luma Curve | 964 | 964 |

The photo was already exact within 0–28 ms of release at Fit in both runs.
The Finish-to-Ready gain is the scope work, not a faster photo draw. Peaks
were 3.240 → 3.173 GB whole app and 1.129 → 1.129 GiB GPU allocator. See
the [drag ledger](briefs/realtime-drag-ledger-2026-12-04.md#fit-release-follow-up).

## December 4, 2026 — Pointwise Global HSL (MacBook Neo)

Steve's DSC05622.ARW saved grade, 1408 × 794 points at 2× DPR, HDR with
scopes collapsed, two repeats per control and zoom. Compared stock
`60aa4876` with `feat/hsl-lightroom`. All 32 main gestures and all 16
Exposure/Feather follow-up gestures returned to exact GPU Ready on each
build. Fit uses the existing reduced route on both builds.

| Drag (fps) | Fit | 74% | 100% | 124.1% |
| --- | ---: | ---: | ---: | ---: |
| Exposure | 20.2 → 27.9 | 5.6 → 9.1 | 8.4 → 14.3 | 11.0 → 19.7 |
| HSL Saturation | 18.5 → 19.7 | 8.4 → 9.7 | 12.0 → 13.8 | 14.0 → 19.3 |
| HSL Hue | 19.1 → 20.0 | 8.3 → 9.6 | 11.7 → 13.7 | 14.6 → 19.2 |
| HSL Feather | 19.8 → 20.0 | 5.7 → 9.9 | 8.2 → 14.1 | 10.1 → 20.0 |
| Texture | 20.0 → 20.2 | 10.0 → 10.0 | 17.2 → 16.6 | 20.1 → 20.2 |

Exposure and HSL Feather clear both 15% and 30 ms per picture at all
three native zooms. No other listed change clears both. The native tile
border falls from 148 to 72 px, and the area scheduled at 74 / 100 / 124.1%
falls from 15.17 / 8.32 / 5.50 MP to 11.71 / 6.84 / 4.41 MP. Main replay
peaks were 3.395 → 3.574 GB app and 1.209 → 1.479 GiB GPU. The Feather
follow-up peaked at 3.449 → 3.291 GB and 1.210 → 1.156 GiB.

The compact Texture matrix reference and this build matched all 90 cells.
All reached their intended exact tier, in 332.6 → 341.5 s. Above both noise
thresholds, faster/slower counts were 0/0 steady interval, 5/11 first draw,
8/8 longest gap and 0/19 release to Ready. The biggest slower release was
Fit Clean Grain Small (7.04 → 9.47 s), a single gesture. Matrix peaks were
3.610 → 3.638 GB whole app and 1.397 → 1.395 GiB GPU. Receipts:
`codebase/output/hsl-lightroom/`.

## December 4, 2026 — Compact Texture on top of Film Grain (MacBook Neo)

Steve's saved DSC05622.ARW grade, 1408×794 points at 2× DPR, HDR with
scopes collapsed. Two repeats per cell, `30783d22` against
`feat/compact-texture`. All 16 gestures returned to Ready at their required
tier. Fit uses reduced Direct on both builds, not native-first Fit.

| Drag (fps) | Fit | 74% | 100% | 124.1% |
| --- | ---: | ---: | ---: | ---: |
| Exposure | 20.1 → 20.0 | 5.2 → 5.5 | 8.4 → 8.3 | 9.7 → 10.2 |
| Texture | 20.0 → 20.0 | 5.7 → 10.0 | 9.0 → 16.5 | 15.7 → 20.0 |

Only Texture at 74% and 100% cleared both 15% and 30 ms per picture.
Peaks changed from 3.356 to 3.340 GB app and 1.203 to 1.209 GiB of GPU
allocations. The separate real RAW Fit comparison on IMG_0114.CR2 took
88 ms with reduced Direct versus 1.29 s with native-first tiled reduction,
both including readback. The native-first result passed the finished HDR
picture tolerance but is not enabled. Receipts:
`codebase/output/texture-redesign/production/`.

The latest Film Grain matrix and this run matched all 90 cell keys. All
settled at the expected tier in 332.6 s versus 324.3 s. Above both 15% and
30 ms, one steady interval improved and none slowed, but ten releases
took longer and two took less time. The largest slower release was Clean
Grain Small at Fit (3.14 → 7.04 s). Matrix peaks were 3.610 GB app and
1.397 GiB GPU, up from 3.488 GB and 1.394 GiB.

## December 4, 2026 — Film Grain exposure lookup (MacBook Neo)

Steve's DSC05622.ARW saved grade, `tests/performance/grade-peak-fit-speed.js`,
two repeats per cell, baseline `ac1ab079`, 1408×794 window, all 16 gestures
settled exact. Peaks 3.556 GB app / 1.421 GiB GPU (before 3.308 / 1.201).

| Drag | Fit | 74% | 100% | 124.1% |
| --- | --- | --- | --- | --- |
| Exposure | 12.3 → 20.2 fps | 4.6 → 5.3 | 7.5 → 8.4 | 8.7 → 10.0 |
| Film Grain Amount | 19.9 → 19.9 | 5.3 → 6.0 | 9.6 → 9.7 | 19.9 → 19.2 |

Only the Fit Exposure change clears the >15% and >30 ms rule. 90-cell matrix:
all exact, 376.9 → 324.3 s total; steady interval 30 faster / 1 slower.
Single-gesture outliers: Clean Grain Size at 124.1% settle 1.23 → 6.18 s;
one 100% Exposure first update 165 → 557 ms.

## December 4, 2026 — Stable 74% Grade drags (MacBook Neo)

MacBook Neo, A18 Pro / 8 GB, 1408 × 794 points at 2× DPR,
DSC05622.ARW with Clean Grain, wide HSL, Detail, Local and Film. The
`5c70fa7b` trace at 74% Exposure drew twice at 1.1 fps. The initial view
cached 226.5 MB of packed Clean Grain cores before charging the canvas.
The next edit refused those already-built cores and repacked 12 overlapping
regions per frame. The matched focused replay built the existing 113.2 MB
compact cache, reused the 35 visible cores without reconstruction and drew
11 times at 6.1 fps.

| Action | Two consecutive full replays | Conditions |
| --- | --- | --- |
| 74% early Grade edits | 5.8–6.6 fps, 7–14 live draws | 12 controls per run, including Exposure at 6.0 fps / 11 draws in both |
| Entire 90-cell matrix | 90/90 exact in 319.8 / 321.9 s | 3.582 / 3.527 GB whole-app peak, both below 3.983 GB on the prior full run |
| GPU allocator high-water | 1.390 GiB in both | Unchanged 2 GiB budget |

The cold guide for a changed Clean Grain setting uses the existing smaller
work tiles while a native Grade view holds memory. Neither preview density
nor the delivery route changes. Evidence is in
`codebase/output/collapse74-trace-fit74/`, `collapse74-candidate-fit74/`,
`collapse74-final-a/` and `collapse74-final-b/` below the same output root.

## December 4, 2026 — Cold Grade mip footprint (MacBook Neo)

MacBook Neo, A18 Pro / 8 GB, 1408 × 794 points at 2× DPR,
DSC05622.ARW. At `c872224a`, the 90-cell matrix reached 4,189,548,592 bytes
of whole-app physical footprint during setup for 74% Exposure. With the
native HSL Clean Grain guard alone the replay still reached 4,166,660,000
bytes there. The backend log tied that spike to a cold source-proxy
response, with no CPU HSL Clean Grain calibration in the replay.

With the bounded cold mip in `daa8acc3` and the frontend review changes in
the shared working tree, all 90 cells settled exactly in 334.5 s. Whole-app
footprint peaked at **3,885,542,992 bytes** during setup for 74% Clean Grain
Amount, below the unchanged 4,000,000,000-byte ceiling. GPU allocator peak
was 1,491,982,660 bytes, separately below 2 GiB. Evidence is in
`codebase/output/backend-final/matrix/matrix.json`.

The shared locked delivery check on the same MacBook Neo used `IMG_0114.CR2`,
native Ultra HDR JPEG and opt-in GPU Clean Grain. Wide Feather passed with
1000-nit finished peaks on both renderers, 997.44 nits decoded and 0.1533
p99.9 ΔE ITP between the finished renderers. Full-size Proof and Export were
byte-identical on each renderer.

| Export recipe | GPU export | CPU export | Whole-app peak, GPU / CPU |
| --- | ---: | ---: | ---: |
| Clean Grain, neutral HSL | 20.817 s | 37.326 s | 2.732 / 2.174 GB |
| Clean Grain, wide HSL Feather | 28.603 s | 55.434 s | 3.205 / 2.789 GB |

The locked odd-frame Bloom/Halation check on the same MacBook Neo compared
4,199,425 Direct and Tiled preview pixels without a difference. Native
Ultra HDR export took 3.746 s on GPU and 7.647 s on CPU, peaking at 1.892
and 1.886 GB respectively. Both renderer paths matched their Proof bytes,
and the finished HDR result stayed at 1000 nits on both (999.93 decoded).

## December 4, 2026 — Step 1 review fixes (MacBook Neo)

MacBook Neo, A18 Pro / 8 GB, 1408 × 794 points at 2× DPR,
DSC05622.ARW. The Step 2 reference is `cf0e5efe`. The review-fix
working tree on that base was compared by cell key. All 90 cells settled
exactly in 336.8 s, with peaks of 3.830 GB app and 1.384 GiB GPU.
The focused replay was 34/34 exact in 154.8 s at 3.663 GB app and
1.324 GiB GPU.

Exposure, HSL, Curve and Color Grading stayed within the noise rule for
first draw, median and p95 live intervals, and settle in the full replay.
At 74%, Exposure rose from 1.2 to 2.0 fps, HSL Saturation from 5.4 to
5.7 fps and HSL Feather from 4.9 to 5.3 fps. The focused replay reached
5.9 / 6.1 / 6.1 fps respectively. At 124.1%, HSL Feather's worst live
gap rose from 168.7 ms to 272.7 ms full and 233.3 ms focused. Median
improved from 91.0 to 74.3 ms and settle from 804.7 to 784.0 ms in the
full replay. The traces suggest a scope readback coinciding with upstream
tile work and GPU queue waits while the coverage map is changing.
Steve accepted that isolated tail hitch.

Remaining Clean Grain timing exceptions in the full replay are below.
Numbers are Step 2 → review fixes with Scopes collapsed.

| Action | Measurement | Before → after | Conditions |
| --- | --- | --- | --- |
| Fit Amount | Live presents / settle | 8 → 0 / 5601.2 → 5233.7 ms | MacBook Neo, collapsed Scopes |
| 74% Amount | Live presents / settle | 1 → 0 / 1781.4 → 4650.5 ms | MacBook Neo, collapsed Scopes |
| 100% Amount | Live presents / settle | 5 → 0 / 1772.5 → 4365.2 ms | MacBook Neo, collapsed Scopes |
| 124.1% Amount | Live presents / settle | 6 → 0 / 1198.7 → 1177.1 ms | MacBook Neo, collapsed Scopes |
| Fit, 74%, 100%, 124.1% Size (Small → Large) | Settle | 5956.3 → 9727.6 / 3237.7 → 6909.4 / 1558.1 → 5706.1 / 1240.9 → 5039.7 ms | MacBook Neo, collapsed Scopes |
| 74% Size (Large → Small) | Settle | 1558.8 → 4609.6 ms | MacBook Neo, collapsed Scopes |
| Fit and 124.1% Splotches | p95 live interval | 84.7 → 188.3 / 150.3 → 222.1 ms | MacBook Neo, collapsed Scopes |
| 74% Splotches | Longest wait without a live present | 3704.8 → 4902.4 ms | MacBook Neo, collapsed Scopes |

The native Clean Grain guide reuses its input across grade edits and can
take a second output from the Fit reconstruction. New Amount or Size at
native zoom still needs a whole-photo solve for the exact guide, and Fit
falls back to a separate solve if the companion reduction was not admitted.
Splotches showed sparse, queue-sensitive tail samples. Fit delivered 21
live presents versus 2 before with 3.4 ms settle versus 146.9 ms before.

Resolving Clean Grain only at the guide's compact size was faster but
failed finished HDR agreement (7.240 p99.9 ΔE ITP). The native-derived
guide passed combined Clean Grain and wide Feather delivery at 0.153
p99.9. Proof and Export matched byte for byte on both renderers, with a
1000-nit finished ceiling and 997.44 nits decoded. Bounded GPU delivery
peaked at 3.252 GB. Full and focused records are under
`codebase/output/step1-fix/matrix-full` and
`codebase/output/step1-fix/matrix-focus-exact`.

Backend review-fix check on the same MacBook Neo and window, with
`IMG_0114.CR2`, native Ultra HDR JPEG, and the GPU Clean Grain trial enabled.
Proof and Export again matched byte for byte on each renderer. Finished HDR
was capped at 1000 nits and the wide-Feather renderer difference was 0.1533
p99.9 ΔE ITP. These are single QA samples, not a speed comparison.

| Export recipe | GPU export | CPU export | Whole-app peak, GPU / CPU |
| --- | ---: | ---: | ---: |
| Clean Grain, neutral HSL | 18.601 s | 32.879 s | 2.797 / 2.173 GB |
| Clean Grain, wide HSL Feather | 26.833 s | 44.807 s | 3.271 / 2.758 GB |
| Denoise off, neutral HSL | 7.194 s | 13.307 s | 3.198 / 2.718 GB |
| Denoise off, wide HSL Feather | 13.091 s | 29.707 s | 3.529 / 2.969 GB |

In the Denoise-off wide case, the fresh census reduced the GPU Proof
grant from 1,222,313,760 to 1,176,012,552 bytes. Proof stayed on the GPU
and matched Export byte for byte. The finished HDR ceiling remained
1000 nits, with 994.30 nits decoded and a GPU/CPU difference of 0.1071
p99.9 ΔE ITP.

## December 4, 2026 — Grade frame breakdown and queue fences (MacBook Neo)

Apple A18 Pro / 8 GB, 1408 × 794 points at 2× DPR, curated Sony
DSC05622.ARW. The before column uses the Step 1 wide-HSL matrix
(`17fd0bd4`). The after replay uses the fence-only change on that base,
matched by gesture, zoom and scope setting.

| Action | Before → after | Conditions |
| --- | --- | --- |
| Exposure at 74% | 1.2 → 1.2 fps | MacBook Neo, collapsed Scopes, native level |
| HSL Saturation at 100% | 7.6 → 9.2 fps | MacBook Neo, collapsed Scopes, native level |
| Shadows at 124.1% | 9.9 → 11.8 fps | MacBook Neo, collapsed Scopes, native level |
| Bloom at 100% | 20.3 → 36.8 fps | MacBook Neo, collapsed Scopes, one gesture per replay |
| Full Grade matrix | 90/90 exact in 318.1 s | MacBook Neo, 3.850 GB app and 1.513 GiB GPU peak, below the unchanged limits |

The 100% early-slider intervals were predominantly GPU work. They covered
about 20 visible 512 px tiles and typically spent 66–77 ms at the
presentation queue fence. Developed Film Grain accounted for about 28–31 ms
of timestamps per warmed interval. At 74% the first Exposure trace spent
about 1.09 s in Clean Grain packing. There is no 20 fps scheduler cap.
Removing the second fence helps some drags but did not bring early native
sliders to 20 fps. Timing changes are directional on this single replay.

A separate 90-cell half-resolution trial reached 15.8 fps at 74% Exposure,
but the HDR center crop differed from native Grade by 4.344 at the ΔE ITP
99.9th percentile, above the existing 3.0 limit, so it was reverted.
Full comparison and breakdown are in
`codebase/output/step2-zoom-levels/matrix/comparison.md` and
`codebase/output/step2-zoom-levels/notes.md`.

### Focused Fit rerun of the queue-fence change

The reported Fit drop did not repeat with the same focused cell order on
the MacBook Neo. Step 1 parent → fence-only change: Exposure 19.9 → 27.4 fps
(17.0 → 26.3 with Histogram), Luma Curve 15.3 → 15.3 fps and Color Grading
15.0 → 15.1 fps. Each cell reached exact settle. Exposure varied more
across full and focused runs than it did consistently with either version.

## December 4, 2026 — Wide HSL Feather coverage map (MacBook Neo)

Same curated DSC05622.ARW recipe and 1408 × 794 points at 2× DPR, by cell
key against the `319e380f` run. The change was built on `38efab48`; the
Evenness merge only affects comparison of Clean Grain cells.

| Action | Before → after | Conditions |
| --- | --- | --- |
| Exposure at 74% | 2.76 → 0.89 s to exact settle | MacBook Neo, first magnified drag, no measurable FPS before, 1.2 fps after |
| HSL Edge Feather at 74% / Fit | 0.8 → 5.5 / 19.7 → 13.4 fps | MacBook Neo, collapsed Scopes; the smaller halo does not eliminate the map's own rebuild cost |
| Color Grading at 74% / 124.1% | No measurable FPS → 5.9 / 12.0 → 15.0 fps | MacBook Neo, collapsed Scopes |
| Full Grade matrix | 90/90 exact settles in 300.8 s; 3.765 GB peak, 1.499 GiB GPU | MacBook Neo, same photo, Fit and three zooms; physical footprint and allocator peaks are separate |

Native HSL selection read reach is now zero for the 48 px Feather recipe
(previously 135 px); the measured composed tile halo with the existing
Clarity tier is 104 px. Some controls slowed, and most magnified drags
remain short of 20 fps. An earlier render that kept a full creative
intermediate for the compact HSL pass reached 4.356 GB; the qualifying
run uses only selection scratch and waits for it to retire before native
allocations. Full comparison and crops:
`codebase/output/step1-wide-maps/matrix/comparison.md` and
`codebase/output/step1-wide-maps/review/index.html`.

## December 3, 2026 — Bloom delivery qualification (MacBook Neo)

One 4097 × 1025 fixture with Bloom, Halation and Vignette, using the
1408 × 794 window and full-size Ultra HDR JPEG. The Bloom working copy was
based on `2db0d88e`. Fit and native preview shared the map, and the native
Direct and Tiled render surfaces matched byte for byte.

| Route | Export wall time | Peak app footprint during delivery check |
| --- | ---: | ---: |
| GPU | 3.43 s | 1.95 GB |
| Forced CPU | 6.65 s | 1.91 GB |

Proof matched export byte for byte on both routes. Both finished HDR
renders peaked at 1000 nits. These are delivery samples, not slider-drag
measurements.

## December 4, 2026 — Grain Evenness decoupling trial (MacBook Neo)

Compared with `319e380f` using `grade-realtime-matrix.js --evenness-study`
on the Apple A18 Pro / 8 GiB Neo at 1408 × 794 points, 2× DPR. The
centered `DSC05622.ARW` recipe uses Color Splotches at 80%, Portra 400
Natural, Mist, Halation, HSL, Detail and Local. Clean Grain rows have
Histogram open. Film Grain controls were sampled with Scopes collapsed.
One gesture per cell: treat changes over both 15% and 30 ms as signals
to recheck, not conclusions from a single sample.

| Zoom | Evenness first changed picture, ms | Evenness release to exact, ms | Live draws |
| --- | ---: | ---: | ---: |
| Fit | 5399 → 33 | 3915 → 75 | 0 → 10 |
| 74% | 3601 → 1751 | 1898 → 949 | 0 → 0 |
| 100% | 4202 → 650 | 1712 → 896 | 0 → 1 |
| 132% | 2455 → 569 | 1248 → 781 | 0 → 4 |
| 400% | 634 → 517 | 840 → 780 | 3 → 7 |

The finished replay reused native or reduced inputs on every Evenness row.
The resolve counter, which includes Histogram work, fell from 18–199 to
3. A first prototype sample still rebuilt 48 regions at 74% after a cache
miss. The full Grade draw is still slow at native zoom even with reuse.
The existing Fit cache was available after the 400% edit. In the warm run
the wheel went below Fit, so the driver explicitly returned to Fit. The
correct picture and settled Histogram took 839 ms from the last wheel
event, with no cold reduction or blank picture. The old run hit the cold
wheel-to-Fit stop and took 3685 ms, so these are different interactions.

The eight other Clean Grain sliders were sampled at Fit. None was slower
outside the replay band. Color Splotches at 100% regressed from 584 to
935–1283 ms to first feedback on the two trial samples, with more missing
cores. Release stayed at 830–849 ms. Fit, 74% and 132% Splotches had no
slowdown outside the band. The old 400% Splotches row actually ran at Fit
after the wheel probe and is excluded. The full Clean Grain and Film
Grain timing files are in `codebase/output/film-grain-investigation/shared/`.

Peak whole-app footprint was 3.822 GB and peak GPU allocator use was
1590 MiB. The full-size Clean Grain Ultra HDR JPEG check matched Proof
and Export bytes on both GPU and forced CPU. Peak finished HDR was
947.67 / 948.34 nits, within the unchanged 1000-nit ceiling, and GPU/CPU
finished colour agreement passed. Ultra HDR JPEG export was 19.95 / 34.60 s,
at 2.66 / 2.11 GB delivery footprint. Standalone SDR JPEG export was
6.53 / 27.09 s. These delivery times are samples, not before/after
measurements. The crop review is separate from this timing result.

## December 3, 2026 — Clean Grain slider and wheel-to-Fit follow-up (MacBook Neo)

Compared with `97106d44` on the Apple A18 Pro / 8 GiB MacBook Neo at
1408 × 794 points, 2× DPR, using the centered `DSC05622.ARW` HDR stack
with Portra 400 Natural, Mist, Halation, HSL, Detail, Local and Histogram
open. Replay with `tests/performance/grade-realtime-matrix.js --pass2`
through the GPU lock. Interval and FPS use successive visible pictures,
not input events. The 132% Splotches median only has one interval in
each run. A dash means no live pictures, not a fast frame.

| Control | Zoom | Live FPS (median interval) before → after | First changed picture (ms) | Release to exact (ms) |
| --- | --- | --- | ---: | ---: |
| Color Splotches | Fit | 6.2 (161.5 ms) → 5.8 (173.1 ms) | 15.8 → 16.1 | 3.2 → 4.3 |
| Color Splotches | 132% | 6.7 (149.9 ms) → 6.0 (167.0 ms) | 1183.7 → 633.5 | 850.9 → 865.1 |
| Grain Evenness, Color Splotches active | 132% | — → — | 5268.9 → 5182.4 | 1277.1 → 1689.5 |
| Grain Evenness, Color Splotches active | 400% | — → — | 2084.2 → 2205.8 | 996.2 → 1129.8 |

The first changed frame at 132% Color Splotches arrived sooner. Sustained
speed did not improve in this sample. At 132% and 400%, Evenness is
still too slow with color cleanup on. Steve's 1.0–1.1 and 2.4 FPS live
observations are separate from this heavier replay with no live pictures.

After the 400% edit, the first cold reduction began 214 ms after the
last wheel input. The view reached exact Fit and a settled Histogram
in 3.607 s, with an 18.7 ms worst animation-frame gap and zero blank
or stale frames. Steve's log had a 3.130 s cold reduction during zoom.
The change moves cold work out of the wheel burst. It does not make the
reduction or the held transition instant. The replay peaked at 3.424 GB
app and 1462.5 MiB GPU allocator, separate measurements on unified memory.

## December 3, 2026 — Film Finish and Show Selection follow-up (MacBook Neo)

On the Apple A18 Pro / 8 GiB MacBook Neo at 1408 × 794, the focused
`DSC05622.ARW` run replayed the same centered Clean Grain, Mist and Halation
grade against `ccdc2a2b`, with Detail, HSL and Local bypassed. Median visible
drag intervals for Film Look Strength improved from 83.1 to 33.3 ms at Fit
and 83.7 to 50.0 ms at 100%. Vignette improved from 72.8 to 49.8 ms at Fit
and 72.4 to 50.1 ms at 100%. Mist Strength reused the blur at both scales,
but the 100% drag did not get faster. The 100% pre-Film region fell from
62.8–73.0 MiB to 37.1 MiB. At 59.6%, Tone Equalizer's usual draw covered
5.89 million processed pixels instead of 11.02 million. Its median drag
interval was 111.9 ms, down from 117.1 ms, and release to exact was 837.0
ms, down from 897.5 ms. The 25.3% Curves draw saved only 0.5% of its work
area and did not get faster. The final focused replays peaked at 3.254 GB
app and 1066.8 MiB GPU allocator high-water.
With Detail, HSL and Local active at 100%, Vignette improved from 91.3 to
49.8 ms between visible frames. Global HSL Show Selection delivered
2.5 to 11.5 mask updates/s over the same live range drag. The final run
had 119 animation frames without a blank mask, a surface replacement
or a CPU mask request during the drag.
The separate Finish probe did not justify a half-float shortcut. The Film
shader and its rounding stay unchanged. Evidence is in
`codebase/output/responsiveness-pass1/`.

## December 3, 2026 — Full-control Grade baseline (MacBook Neo)

Apple A18 Pro, 8 GiB, 1408 × 794 points at 2× DPR, HDR on curated 42.4 MP
`DSC05622.ARW`. One centered, authored heavy stack with Clean Grain,
48 px HSL Feather, Detail, a gradient Local and Portra 400 Natural with
Black Pro-Mist and Halation. Section 2 diagnostic on `b9da925e`
plus the observer. Full matrix 90 cells in 461.7 s.
FPS and timing ranges below are for drag controls with Scopes collapsed.
A first or last feedback gap is included in the “worst live gap” column.
FPS is omitted when there are fewer than two draws. The 74% Small → Large
size change did not verify exact settle before 12 seconds and is retained
as a censored observation.

| Zoom | Observed median FPS range | Worst inter-draw ms | Worst live gap ms | Verified exact settle range (ms) |
| --- | ---: | ---: | ---: | ---: |
| Fit | 5.2–11.7 | 302 | 302 | 2.2–5168.2 |
| 74% | 2.5–2.9 | 963.6 | 1452 | 1048.4–8751.6 |
| 100% | 1.1–3.8 | 968.4 | 1536.5 | 987–3017.2 |
| 124.1% | 1.4–6 | 878.3 | 4390.2 | 889.5–2464.7 |

Peak sampled whole-app physical footprint was **4.074 GB** (908
samples, 501 ms mean spacing, 500 ms nominal). Within measured cells it
was 3.861 GB (Fit Small → Large). The session peak exceeded the unchanged
4.0 GB ceiling outside the timed cells. GPU allocator high-water was
**1597.4 MiB** (Fit Splotch Size (Small → Large)), separate from physical RAM.

Fit Clean Grain cold enable was 4314.2 ms versus 134.1
ms warm. Fit Amount was 6.8 FPS and 5168.2 ms to
exact. For hitches over 100 ms, exclusive wall-time overlaps ranked
GPU queue waits (183.5 s), upstream preparation (80.1 s), GPU scope
requests/readback (36.0 s) and Fit Clean Grain solve/cache (14.7 s).
Unattributed time was 5.1 s. The upstream span includes existing waits.
These are aggregate overlaps across gestures, not per-pass kernel timings.
Scope pairs, limitations and the Section 3–4 priorities are in the
[Mac interactivity audit](audits/2026-12-02-mac-interactivity-audit.md#december-3--full-control-real-time-baseline).

## December 3, 2026 — Late Grade edits (MacBook Neo)

Same A18 Pro, 8 GiB, 1408 × 794 points at 2× DPR, curated 42.4 MP Sony
and heavy HDR recipe as the frozen `ba173d77` Section 2 matrix. Scopes
collapsed in the rows below. “Late” is Print Contrast, Black Pro-Mist,
Halation, Film Grain and Vignette. Before and after each use one native
gesture per cell. The Section 3 comparison is in `index.html` and
`matrix.json` alongside the unchanged `baseline.json` under
`codebase/output/review-realtime-matrix/`.

| Zoom | Observed FPS range, all drags | FPS range, late drags | Worst late inter-draw gap (ms) |
| --- | ---: | ---: | ---: |
| Fit | 5.2–11.7 → 3.5–14.4 | 10.2–11.6 → 10.5–14.4 | 213.5 → 202.7 |
| 74% | 2.5–2.9 → 2.3–7.4 | 2.6–2.9 → 5.6–7.4 | 410.3 → 361.1 |
| 100% | 1.1–3.8 → 1.0–11.8 | 3.3–3.6 → 9.9–11.8 | 327.5 → 232.8 |
| 124.1% | 1.4–6.0 → 1.4–15.0 | 2.9–5.1 → 13.1–15.0 | 656.5 → 166.6 |

The 90-cell replay took 439.2 s versus 461.7 s. Exact settle again verified
in 89 cells. At 74%, Clean Grain Small → Large again did not verify exact
within 12 seconds. The worst measured inter-draw gap across all controls
increased from 968.4 ms (100% Clean Grain Amount) to 1,247.2 ms (74% HSL
Feather). The largest first/live/tail gap fell from 4,390.2 to 1,591.5 ms.
Fit 20–30 FPS and 25–60 FPS late Grade were not reached. From the measured
late cases, 100% Print Contrast reached 11.8 FPS versus 3.6 and 124.1%
Print Contrast reached 13.1 FPS versus 2.9.

Sampled session memory was **4.074 → 3.955 GB**, including setup and
transitions (877 samples after). GPU allocator high-water was 1,597.4 MiB
in the frozen timed baseline and 1,568.7 MiB across the new run, below
2 GiB. The new physical peak was during native Color Splotches at 124.1%.
[Pass timings, process split and Scope pairs](audits/2026-12-02-mac-interactivity-audit.md#december-3--section-3-checkpoint-and-queue-changes).

Same-machine delivery rechecks with the original-size `IMG_0114.CR2`
and the Ultra HDR conditions below took 7.7–9.3 / 9.8–10.9 s for neutral
GPU / forced CPU Export, 14.4 / 54.0 s for Global HSL, 10.6 / 32.2 s for
Local HSL, and 10.9 / 22.7 s for Global and Local Detail. Active Large
Clean Grain took 16.3 / 30.4 s for Ultra HDR and 6.0 / 23.9 s for
standalone SDR. These are qualification replays, not speed claims about
delivery. The maximum Export/Proof footprint was 3.414 GB.

## December 3, 2026 — Section 4 exact Clean Grain (MacBook Neo)

The same calibrated 42.4 MP Sony, heavy Grade stack, A18 Pro / 8 GiB
and 1408 × 794 point window at 2× DPR. One gesture per cell, Scopes
collapsed for the times below. Section 4 was measured with the working
tree for this change on top of `8710feaa`. It leaves the frozen Section 2
`baseline.json` intact and replaces the local heatmap and matrix.

| Action | Section 2 `ba173d77` | Section 3 `8710feaa` | Section 4 |
| --- | ---: | ---: | ---: |
| Fit cold enable, exact | 4.314 s | 4.696 s | 4.728 s |
| Fit warm enable, exact | 134.1 ms | 140.1 ms | 133.9 ms |
| Fit Amount, live / exact | 6.8 FPS / 5.168 s | 6.6 FPS / 5.584 s | 6.0 FPS / 5.547 s |
| 74% Amount, live / exact | 0 draws / 8.752 s | 0 draws / 9.334 s | 0 draws / 3.617 s |
| 100% Amount, live / exact | 1.1 FPS / 2.567 s | 1.0 FPS / 2.865 s | 0.9 FPS / 2.896 s |
| 124.1% Amount, live / exact | 1.4 FPS / 2.465 s | 1.4 FPS / 2.432 s | 1.4 FPS / 2.018 s |
| 74% Small → Large, exact | >12 s | >12 s | 4.158 s |
| Native Color Splotches, exact (74% / 100% / 124.1%) | 2.718 / 3.017 / 1.661 s | 2.716 / 4.000 / 3.330 s | 3.751 / 2.883 / 1.049 s |
| Full matrix, exact cells / wall time | 89/90 / 461.7 s | 89/90 / 439.2 s | 90/90 / 416.1 s |
| Peak app footprint / GPU ledger | 4.074 GB / 1597.4 MiB | 3.955 GB / 1568.7 MiB | 3.976 GB / 1605.8 MiB |

The new fit itself took 982.7 ms for cold enable and 1520.1 ms for the
Fit Amount gesture. The slowest of 12 warm fit lookups took 0.2 ms
in the real renderer. The exact Fit reconstruction/cache stages took
3558.8 and 3888.7 ms respectively. Fewer GPU dispatches did not produce a
measurable Fit speedup on this replay. Both Fit and live native Amount
missed their speed targets. At 74%, 100% and 124.1%, Color Splotches
still drew no frames during the gesture. The peak footprint includes
startup, restores and viewport transitions. The worst live inter-draw
gap was 1398.2 ms at 100% Amount.

The same Neo's opt-in delivery recheck on the full-size Canon
`IMG_0114.CR2` took 18.8 / 32.8 s for GPU / forced-CPU Ultra HDR
Export and 6.8–7.8 / 25.6–26.8 s for standalone SDR JPEG. These are
qualification replays with different cache histories from Section 3,
not a delivery speed claim.

[Section 4 explanation and verification](audits/2026-12-02-mac-interactivity-audit.md#december-3--section-4-exact-clean-grain).

## December 3, 2026 — Bounded neutral GPU Export and Proof (MacBook Neo)

Compared `b2500539` with the bounded handoff, then replayed with the final
admission estimate. A18 Pro MacBook Neo, 8 GiB, 1408 × 794 points, fresh
Electron profiles and the shared GPU lock. Original-size 3464 × 5202
`IMG_0114.CR2`, Ultra HDR JPEG
Q95, 4:4:4, full Q95 gain map, no Denoise or output sharpening, 1,000-nit
target. The separate process-tree census sampled physical footprint about
every 150–200 ms. Neither the 4.0 GB app ceiling nor the 2 GiB GPU budget
changed.

| Action | Before → bounded handoff | Peak physical footprint |
| --- | ---: | ---: |
| Neutral GPU Export, request to saved file | 6.986 → 7.872 s | 3.589 → 2.823 GB |
| Neutral GPU full-size Proof, Export immediately before it | 7.916 → 9.086 s, including the artifact fetch | 4.214 → 3.350 GB |
| Neutral forced-CPU Export / full-size Proof | 9.547 / 9.975 → 10.331 / 10.681 s | 3.318 → 2.602 GB across both |

At the old Proof peak, Electron main held 1.105 GB, the hidden delivery
renderer 0.983 GB, the GPU process 0.961 GB, and Python's main backend
0.768 GB. Grade's renderer held 0.187 GB. The peak was during the second
whole-frame GPU handoff. With bounded readback and direct RGB scratch writes,
the new peak occurs during native encoding, after the big GPU allocations
have retired. The ordinary in-app meter read 4.109 → 3.350 GB. Earlier
neutral replays reached 4.224–4.337 GB. These are individual timings, not a
new speed baseline.

The final admission check also reserves a full job's HTTP transfer bytes
because Electron can retain acknowledged bands. The follow-up Proof
reached 3.399 GB in the independent census and 3.390 GB in the app meter.
The GPU exported in 7.449 s versus 10.166 s forced CPU in that replay.

Full delivery verification on the same Mac measured the request-to-file
Export time, with peak memory sampled across Export and Proof. Each HDR
Proof was byte-identical to its own Export.

| Grade | GPU / CPU Export (s) | Peak GPU / CPU app footprint (GB) |
| --- | ---: | ---: |
| Neutral, three final replays | 7.421–7.740 / 9.859–10.182 | 3.390 / 3.296 |
| Global HSL | 10.930 / 50.624 | 2.760 / 2.736 |
| Local hue mask | 11.269 / 31.737 | 3.355 / 3.337 |
| Global and Local Detail | 12.311 / 24.875 | 3.287 / 2.293 |
| Large Clean Grain, Ultra HDR JPEG trial | 17.027 / 31.221 | 2.685 / 2.087 |
| Large Clean Grain, standalone SDR JPEG trial (no Proof) | 5.990 / 23.618 | 1.886 / 2.025 |

December 4, `535cd56d` plus the single-encode Ultra HDR fix in this commit.
Same MacBook Neo, neutral RAW and Q95/4:4:4 test settings, with the full Python
suite and offline encoding trials also active. The one GPU / forced-CPU
export measured 23.21 / 28.72 s, with 2.664 / 2.618 GB app footprint across
Export and Proof. These timings are not comparable to the isolated baseline.
Same-renderer Proof bytes and pre-encode renderer agreement passed. The
highest decoded peak was 997.91 nits.

On the same Neo, the heavy Grade zoom and drag driver on `DSC00264.ARW`
peaked at 3.536 GB. First sharp frames at 30/45/60/80/100% took
163/314/176/1,775/187 ms. There were no blank, stale or lone-patch
frames. Film spatial parity on that RAW peaked at 3.745 GB with zero
differing bytes across 9,721,564 visible pixels in each Grade tier.

## December 3, 2026 — Track 2 Clean Grain GPU fusion and wide Fit (MacBook Neo)

Paired `cfcc4163` → the commit containing this note on the A18 Pro
MacBook Neo, 8 GiB, 1408 × 794 points at 2× DPR, with fresh profiles and
the shared GPU lock. Source `DSC05622.ARW`, 7968 × 5320, lens correction
off, Small splotches and fringes on, Evenness 0.65. No fast suites were
running during this pair. Each drag was one 3.15 s trusted pointer replay.
Whole action and release are measured to the exact picture. Physical
footprint samples cover the whole app at 500 ms. Both builds kept the
2 GiB GPU budget and 4.0 GB app ceiling.

| Action | Whole action (s) | Release to exact (s) | Peak RAM (GB) |
| --- | ---: | ---: | ---: |
| Fit enable | 5.641 → 4.540 | — | 1.890 → 2.659 |
| Fit Amount | 10.248 → 8.198 | 7.034 → 4.992 | 2.718 → 2.402 |
| First 124.1% native picture, 15 cores | 0.472 → 0.495 | — | 2.328 → 2.359 |
| Native Amount | 5.012 → 4.820 | 1.830 → 1.647 | 2.523 → 2.846 |
| Native Color Splotches | 3.406 → 3.333 | 0.163 → 0.028 | 3.160 → 2.720 |
| Native Small → Large | 0.582 → 0.508 | — | 2.386 → 2.284 |
| Native Large → Small | 0.266 → 0.248 | — | 2.386 → 2.284 |

Fit enable reconstructed 64 tiles and 5,504 dispatches instead of 192
tiles and 18,432 dispatches. Reconstruction, source transport and reduction
together took 4.119 → 3.162 s. Full-frame calibration took 1.088 → 0.915 s
with identical coefficients. For Fit Amount the completed reduction took
4.003 → 3.640 s and calibration took 1.272 → 1.201 s. The whole release
also includes how much work finished during the drag and any cancellation
or scheduling wait. The largest remaining part of Fit enable is still the
3.16 s reconstruction and reduction of the full 42 MP photo.

Fit Amount replay delivered 44 → 47 live draws with a median 70.5 →
56.8 ms between draws. Native Amount gave 18 → 16, median 164.0 → 143.2 ms,
with a later first live draw (713 → 1,090 ms) but a shorter exact release.
Native Color Splotches gave 40 → 51 live draws with a median 49.7 →
35.4 ms. These are single replays, not repeatability bounds.

Native first used 1,440 → 1,290 reconstruction dispatches for the same
15 cores. Native Amount encoded 14,016 → 12,556 dispatches for 146 tile
resolves across the gesture and release. Its full-frame calibration took
1.402 → 1.260 s. Hardware timestamp probes either disturbed admission or
returned invalid timestamps on this Mac, so these are dispatch counts and
wall times for the GPU route, not isolated GPU execution times.

Warm Exposure was measured separately per grade, after one warm-up drag
in that grade. The wide case uses 48 px Feather, 4 px Shift and Local
Clarity. The Film case uses the expanded Portra 400 Natural preset.

| 124.1% warmed Exposure drag | Live draws | Median / worst draw interval (ms) | Release to exact (ms) | Peak RAM (GB) |
| --- | ---: | ---: | ---: | ---: |
| Clean Grain + HSL + Detail | 49 → 46 | 49.3 / 377.7 → 50.3 / 399.8 | ≤793 → 60 | 2.465 → 2.515 |
| Clean Grain + Wide HSL + Detail + Local Clarity | 43 → 42 | 47.3 / 457.9 → 49.7 / 504.9 | 95 → 95 | 2.359 → 2.649 |
| Clean Grain + HSL + Detail + Portra 400 Natural | 44 → 47 | 50.1 / 401.0 → 49.1 / 114.9 | 76 → 111 | 2.342 → 2.648 |

The baseline standard Exposure replay did not capture an exact presentation
event after release. Its readiness observation is an upper bound in the
table, not evidence of a comparable release gain. Median warm Exposure
draw intervals stayed near 50 ms in all three cases.

On the same Mac, active Large Clean Grain `IMG_0114.CR2` trial exports
took 16.006 s on GPU and 28.873 s on CPU for Ultra HDR JPEG, with peaks
of 2.625 and 2.129 GB across Export and Proof. Standalone SDR JPEG took
6.790 and 25.113 s with peaks of 2.145 and 2.040 GB. The default delivery
routing did not change.

## December 2, 2026 — Grade zoom and colour picking regression (MacBook Neo)

MacBook Neo A18 Pro, 8 GiB, 1408 × 794 points at 2× DPR. Each Electron
check ran alone under the GPU lock with the unchanged 2 GiB GPU budget and
4.0 GB whole-app ceiling. The Grade checks used the restored full-frame
Clean Grain calibration. Code is the commit containing this note, based on
`5fc182e7`.

| Action | Observed | Conditions |
| --- | --- | --- |
| Heavy Grade zoom and drag | 0 stale, 0 blank, 0 lone-patch frames. Peak physical footprint 3,643,666,408 bytes. | `DSC00264.ARW`. First sharp frames at 30/45/60/80/100% took 235/307/191/2,204/198 ms. The corresponding returns to Fit took 19/30/40/15/41 ms. |
| Wheel down to Fit after a magnified Film edit | 21 frames at 150%, then 3 at 10.7681% Fit. 0 stale, 0 blank, 0 lone-patch frames and no change in scale after reaching Fit. | Same RAW and grade, with the idle refresh disabled and the requested whole-picture draw delayed by the test. Proxy edge changed from 7,968 px to 858 px. |
| Film spatial parity | 0 differing bytes across 9,721,564 pixels per tier on two fresh reruns. Peaks 3,330,993,552 and 3,292,638,152 bytes. | Same RAW, opposite corners at 74% and 100%, live/settled/refinement. The first run differed by 211,251 bytes per tier at 74% bottom-right. An original-frontend comparison and both reruns were exact with no change to the guard. |
| Plain Library viewport quick check | 9/9 photos drawn, first at 0.4 s, no errors. Peak physical footprint 2,961,748,040 bytes. | `track1-library`, frozen mixed fixture, no concurrent CPU audits. 93.307 s including launch, longest drawing gap 67 ms. |

The same heavy Grade check used the eyedropper at Fit and regional zoom,
checked three Global HSL modes and both Local range tools, and verified
both Navigator cursors and drag actions.

## December 2, 2026 — Phase 4 split-resolution Clean Grain (MacBook Neo)

The sampled calibration was rejected because it left only 31% of the
reference brightness grain in the flat Canon patch. Keep the full-frame
fit. The native CPU and WebGPU split reconstruction and bounded Fit source
transport do not need a recipe shortcut or a change to either memory cap.

Paired against `334c4753` on the A18 Pro MacBook Neo, 8 GiB, 1408 × 794
points at 2× DPR and a 2 GiB GPU budget. The disposable Grade sessions used
`DSC05622.ARW` (7968 × 5320), lens correction off, Small splotches and
fringes on, and Evenness 0.65. The app samples the whole process tree at
500 ms. GPU work time includes reconstruction and its transfers. Release
time is the wait to the exact picture after a 3.15 s pointer drag.

| Action | Whole action or release (s), Phase 3 → 4 | GPU reconstruction (s), Phase 3 → 4 | Peak RAM (GB), Phase 3 → 4 |
| --- | ---: | ---: | ---: |
| Fit enable | 7.307 → 6.687 | 4.722 → 4.114 | 2.224 → 1.827 |
| Fit Amount drag, full / release | 9.900 / 6.653 → 9.220 / 5.973 | 4.911 → 4.510 | 2.717 → 2.752 |
| First 124.1% native picture, 15 cores | 1.329 → 1.253 | 0.348 → 0.288 | 2.154 → 1.760 |
| Native Amount drag, full / release | 5.965 / 2.692 → 5.765 / 2.533 | 0.333 → 0.272 | 2.844 → 2.747 |
| Native Color Splotches drag, full / release | 4.040 / 0.652 → 3.886 / 0.635 | cached blend | 3.126 → 2.760 |
| Native Small → Large | 1.281 → 1.212 | 0.423 → 0.339 | 2.111 → 2.328 |
| Native Large → Small | 1.000 → 0.966 | 0.154 → 0.121 | 2.042 → 2.176 |

Full-frame Fit enable calibration took 1.277 → 1.152 s. Fit Amount
calibration took 1.592 → 1.281 s. Fit is still well above the 1–1.5 s
target because it reconstructs all 42 MP before reducing. Native Amount
produced 8 → 29 completed draws. Color Splotches was already a cached blend
with a near-identical 34.2 → 34.4 ms median. These are individual replays,
not timing ranges.

The warmed combined grade used the same 1656 × 692 visible rectangle on
both builds. The editor's padded warm plan settled with 24 native Denoise
cores on both, rather than the 15 counted on the initial ungraded zoom.
The wide case used 48 px Feather, 4 px Shift and Local Clarity. The Film
case used the expanded Portra 400 Natural preset.

| 124.1% warm Exposure drag | Draw interval median / worst (ms) | Release to exact (ms) | Peak RAM (GB) |
| --- | ---: | ---: | ---: |
| Clean Grain + HSL + Detail | 76.6 / 390.0 → 62.8 / 383.6 | 722.5 → 728.1 | 3.155 → 3.482 |
| Clean Grain + Wide HSL + Detail + Local Clarity | 89.7 / 329.7 → 82.8 / 356.0 | 743.7 → 724.1 | 2.464 → 2.393 |
| Clean Grain + HSL + Detail + Portra 400 Natural | 103.3 / 327.4 → 92.9 / 315.8 | 807.5 → 809.6 | 2.512 → 2.578 |

Full-size `IMG_0114.CR2` delivery used Large Clean Grain on both lanes.
Trial streamed Ultra HDR GPU Export took 19.371 s with a 2.687 GB peak
across Export and Proof. Forced CPU took 33.413 s at 2.093 GB. Standalone
SDR JPEG Export took 6.687 s at 1.939 GB on GPU and 27.584 s at 2.014 GB
on CPU. The separate neutral GPU Export/Proof check peaked at 4.224 GB,
outside the unchanged 4.0 GB limit.

## December 2, 2026 — Phase 3 multiscale Detail (MacBook Neo)

Paired `20d6df67` → Phase 3 on the same Apple A18 Pro MacBook Neo (8 GiB),
fresh profiles and the shared GPU lock at 1408 × 794 points and 2× DPR.
One 3.15 s Exposure drag per row on `DSC05622.ARW` (7968 × 5320),
at 124.1% with the same 1656 × 692 native viewport and fifteen 512 px
cores. Lens correction and Peak Fit were off. Detail used Texture +40,
Clarity +42 at 0.75%, and Sharpen 80 at 0.8 px and Threshold 10. Ordinary
HSL used 12 px Feather and zero Shift. Stress adds 48 px Feather, 4 px
Shift and a Local Clarity +42 gradient at 1.2%. Clean Grain was warm
(0.7 Amount, Small, splotch and fringe cleanup, Evenness 0.65). Film was
off except for the unchanged built-in Portra 400 Natural recipe.

Intervals are between completed live GPU draws. Release-to-exact is
measured from pointer-up. Processed MP counts haloed tile rectangles
(including both halves of split Film), excluding selection and Clarity
prepasses. The 250 ms RAM samples cover the whole app process tree,
including the backend and GPU process. One replay each does not establish
a timing range.

| Exposure drag | Median interval (ms) | Worst interval (ms) | Release to exact (ms) | Processed MP | Peak RAM (GB) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Detail, no Grain | 54.3 → 46.4 | 79.3 → 100.3 | 47.1 → 1.9 | 5.14 → 5.60 | 1.786 → 2.405 |
| HSL + Detail, no Grain | 93.9 → 64.2 | 116.2 → 115.4 | 61.3 → 2.5 | 6.49 → 6.94 | 2.261 → 2.596 |
| Wide HSL + Detail + Local Clarity, no Grain | 530.1 → 117.8 | 558.4 → 139.7 | 582.9 → 80.9 | 47.21 → 11.29 | 3.019 → 2.815 |
| Sharpen only, no Grain | 34.6 → 39.0 | 63.1 → 79.1 | 8.6 → 14.0 | 4.03 → 3.99 | 2.764 → 2.848 |
| Detail, warm Clean Grain | 59.3 → 48.5 | 92.5 → 74.0 | 59.0 → 29.7 | 5.14 → 5.55 | 2.498 → 2.472 |
| HSL + Detail, warm Clean Grain | 96.1 → 68.2 | 107.4 → 88.9 | 81.8 → 23.5 | 6.58 → 6.97 | 2.527 → 2.565 |
| Wide HSL + Detail + Local Clarity, warm Clean Grain | 520.8 → 127.3 | 524.7 → 201.8 | 587.5 → 113.6 | 47.31 → 11.33 | 2.948 → 2.578 |
| Sharpen only, warm Clean Grain | 36.8 → 37.5 | 82.9 → 103.9 | 1.8 → 27.5 | 4.05 → 4.01 | 2.767 → 2.503 |
| HSL + Detail + Portra 400 Natural, warm Clean Grain | 190.5 → 132.8 | 200.5 → 169.4 | 253.2 → 128.9 | 13.25 → 14.18 | 2.904 → 2.786 |

Across the complete replays, peak whole-app footprint was **3.019 →
2.848 GB**. Ordinary warm HSL + Detail took **68.2 ms** between
completed pictures in this pair. Three additional warm replays measured
69.4, 70.4 and 71.25 ms; the final build did not meet the 65 ms target.
Their whole-app test run peaked at 2.994 GB. The wide stress case removed about three quarters of haloed work by using one whole-frame
Local Clarity map per draw. With Portra, processed tile area increased
even though cadence and release time improved. Sharpen-only cadence
stayed close to baseline, with some worse intervals or release times.
The GPU budget remained 2 GiB.

Full-size Ultra HDR JPEG on the same MacBook Neo with `IMG_0114.CR2`
took 7.774 / 11.731 s for neutral GPU / CPU export and 12.371 / 25.353 s
with Global and Local Detail active. Each Proof matched its Export.
Active Detail peaked at **3.833 GB** across delivery. The pre-existing
neutral GPU Proof overage reproduced at **4.337 GB**.
[Finished colour and ceiling results](audits/2026-12-02-mac-interactivity-audit.md#phase-3--multiscale-detail).

## December 2, 2026 — Phase 2 multiscale HSL candidate (MacBook Neo)

Paired `be91ea5f` → Phase 2 working tree on Apple A18 Pro, 8 GiB, locked
Electron at 1408 × 794 points and 2× DPR, with fresh profiles. Curated
`DSC05622.ARW` (7968 × 5320), lens correction, Peak Fit and Film off.
One 3.15 s Exposure pointer replay per case at 124.1%, using the same
1656 × 692 native viewport and fifteen 512 px cores. The disposable replay
was rebuilt from the documented conditions. Ordinary HSL used 12 px
Feather and zero Shift, matching Phase 0's 5.99 MP baseline graph. Times
are intervals between completed live draws, not display refreshes.

| Exposure drag | Median interval (ms) | Worst interval (ms) | Release to exact (ms) |
| --- | ---: | ---: | ---: |
| HSL, no Grain | 131.1 → 46.9 | 148.6 → 81.9 | 163.2 → 48.7 |
| HSL, warm Clean Grain | 162.5 → 46.9 | 186.5 → 79.6 | 92.7 → 13.0 |
| HSL + Detail, no Grain | 301.5 → 100.3 | 379.8 → 123.5 | 364.4 → 103.0 |
| HSL + Detail, warm Clean Grain | 314.4 → 100.8 | 348.3 → 128.6 | 365.1 → 107.5 |
| Feather 48 px + Shift 4 px, no Grain | 381.5 → 65.8 | 402.9 → 108.6 | 712.5 → 42.4 |
| Feather 48 px + Shift 4 px, warm Clean Grain | 395.1 → 65.7 | 409.1 → 86.8 | 437.8 → 58.8 |

| Warm exact zoom-out, Global HSL + Clean Grain | Before → candidate (ms) |
| --- | ---: |
| 100% → 65%, 3984 px | 179.6 → 100.2 |
| 100% → 30%, 2817 px | 132.6 → 99.3 |

Both zoom-outs used GPU reduced Grain. The whole-app footprint peaked at
**2.648 → 2.853 GB** in the paired replays (250 ms samples), below 4.0 GB.
The GPU budget was 2 GiB. The biggest cadence gain was wide Feather, even
though the graph still touched 9.2–9.4 MP. These single gestures do not
establish run-to-run ranges.

On the same MacBook Neo, the locked `IMG_0114.CR2` delivery check produced
byte-identical full-size Proof and Export on each renderer. Ultra HDR JPEG
GPU / forced-CPU export took 7.994 / 9.896 s neutral, 10.864 / 50.621 s with
Global HSL, and 11.600 / 32.067 s with a Local hue mask. Colour agreement
and both HDR ceilings passed, but delivery sampled **4.332 GB**, above the
4.0 GB app cap. [Phase 2 image results and memory audit](audits/2026-12-02-mac-interactivity-audit.md#phase-2--multiscale-hsl-candidate).

## December 2, 2026 — Phase 0 exact Grade (MacBook Neo)

MacBook Neo, Apple A18 Pro, 8 GiB unified memory, 2 GiB GPU and 4.0 GB
whole-app caps. Same curated `DSC05622.ARW`, 7968 × 5320, fresh profiles,
GPU lock, 1408 × 794 points at 2× DPR, lens correction and Peak Fit off.
Before is `3bf0a21c` and after is this research revision. Exposure rows
are one 3.15 s pointer replay each at 124.1%, with Film off and the
1656 × 692 viewport spanning 15 original cores. Area counts haloed graph work, not the separate HSL and
Clarity pre-passes. Intervals are between completed live draws, not
physical display scans. Changes within 10% are inconclusive in these
single-gesture samples.

| Exposure drag | Graph MP | Median / worst interval (ms) | Release to exact (ms) |
| --- | ---: | ---: | ---: |
| Both off, no Clean Grain | 3.93 → 3.93 | 35 / 103 → 35 / 116 | 2 → 2 |
| HSL only, no Clean Grain | 5.99 → 5.99 | 133 / 141 → 143 / 154 | 2 → 26 |
| Detail only, no Clean Grain | 5.92 → 5.14 | 65 / 103 → 66 / 99 | 11 → 3 |
| HSL + Detail, no Clean Grain | 8.39 → 6.56 | 318 / 328 → 335 / 344 | 298 → 369 |
| Sharpen only, no Clean Grain | 5.92 → 4.09 | 49 / 91 → 39 / 72 | 4 → 3 |
| Both off, warm Clean Grain | 3.93 → 3.93 | 35 / 91 → 35 / 90 | 4 → 3 |
| HSL only, warm Clean Grain | 5.99 → 5.99 | 157 / 173 → 172 / 184 | 2 → 5 |
| Detail only, warm Clean Grain | 5.92 → 5.14 | 71 / 341 → 68 / 118 | 16 → 42 |
| HSL + Detail, warm Clean Grain | 8.39 → 6.63 | 401 / 754 → 354 / 366 | 645 → 326 |
| Sharpen only, warm Clean Grain | 5.92 → 4.09 | 53 / 193 → 43 / 82 | 21 → 24 |

Detail's 15 cores ran as five or six bounded rectangles. Sharpen-only
lost 50 px of border per side (58 → 8). The largest live work graph in the
replay was 96.7 MB after, including the float32 Detail plane. Peak
whole-app physical footprint for the 15-core replays was **2.962 →
2.965 GB**, sampled every 250 ms. The candidate run also included two
zoom-outs. The warm HSL + Detail drag improved, but the no-Grain replay
settled more slowly despite processing fewer pixels. Single gestures
do not establish a consistent settle-time gain.

| Warm zoom-out, Global HSL on | Before | After |
| --- | ---: | ---: |
| 100% → 65%, 3984 px | 14.720 s | 114–116 ms |
| 100% → 30%, 2817 px | 18.953 s | 131–134 ms |

Each baseline threw the WeakMap TypeError and recorded a permanent GPU
validation refusal before using CPU-prepared Grain. Neither candidate
threw or left a failure latch. The GPU drew both exact reductions
without the original mip upload. The standard heavy-zoom check sampled
**3.352 GB** with zero blank, stale or lone-patch frames. See the
[byte parity and scope of evidence](audits/2026-12-02-mac-interactivity-audit.md#phase-0--exact-grade-research).

## December 2, 2026 — RAW open and live Grade (MacBook Neo)

MacBook Neo, Apple A18 Pro, 8 GB unified memory, 4 GB app ceiling. Locked
disposable Electron at 1408 × 794 points, 2× DPR. Two timed fresh backend
opens per photo and variant, paired in alternating order with warm filesystem
caches. Both RAW cleanups, Opposed Colour, Signed AHD and automatic Lensfun.
Before uses the serial speck cleanup from `ad319bee`. After is this revision.
Numbers in each timing range are the observed minimum and maximum.

| Action | Before | After |
| --- | ---: | ---: |
| `DSC00264.ARW` open → first Grade picture | 7.877–8.322 s | 7.646–7.773 s |
| `DSC00264.ARW` speck cleanup | 1.757–1.985 s | 1.377–1.413 s |
| `DSC05622.ARW` open → first Grade picture | 7.518–7.581 s | 6.913–7.045 s |
| `DSC05622.ARW` speck cleanup | 2.160–2.171 s | 1.530–1.540 s |
| Peak sampled whole-app physical footprint, timed RAW opens | 1.411–1.703 GB | 1.191–1.379 GB |

First picture was 0.23–0.67 s sooner in all four pairs (median paired
reduction 6.5%). Complete developed float32 image bytes and source analysis
matched exactly on both RAWs in separate hash runs. The extra phase scratch
is bounded to two phases of one strip. The lower measured peaks are not a
claim that scheduling two phases inherently uses less memory.

The exact Scopes candidate was **not kept**. Fit Histogram payloads took
8.60 → 5.35 ms but a live Exposure drag stayed at 16.06 → 16.13 pictures/s
and 82.7 → 82.5 ms to first picture. At 100% settle was 3.152 → 3.123 s.
The [ranked Grade and RAW audit](audits/2026-12-02-mac-interactivity-audit.md)
separates these from the 74% stress-stack stall and documents the remaining
work. No preview or scope code changed.

The locked ordinary heavy-zoom check passed through Fit and 30–100%
(including 74%) with zero blank, lone-patch or stale zoom samples and a
3.427 GB sampled app peak. The separate augmented HSL/Local stress recipe
briefly reached 4.154 GB at 74% after RAW had already opened. That recipe
is not qualified at 4 GB and remains open in the audit.

## December 2, 2026 — Stage 1 native Clean Grain (MacBook Neo)

Apple A18 Pro, 8 GB unified memory, 1408 × 794 points at 2× DPR,
2 GiB preview budget and 4.0 GB whole-app ceiling. Locked fresh Electron
on the 42 MP `DSC00264.ARW`, with the augmented Local, HSL Feather,
Clarity and Film grade from the [audit](audits/2026-12-02-mac-interactivity-audit.md#stage-1--native-clean-grain-core-reuse).
Before is `82784f66`. After is this revision. Single trusted drags per
row, nominally 2.1 s, with 5% ordinary variation. CPU preparation was
forced by a calibration validation refusal without turning off native
zoom. Rendering the grade still runs on the GPU. The last two columns
describe the final recorded draw, not the sum of all work in the drag.

| Clean Grain route | View and drag | First changed picture (s) | Live pictures/s | Release to exact (s) | Resolves / hits / cores | HSL view hit |
| --- | --- | ---: | ---: | ---: | --- | --- |
| GPU | 74% Exposure | 1.63 → 1.51 | 0.61 → 0.65 | 2.38 → 1.49 | 0/70/70 → 0/70/70 | no → no |
| GPU | 74% HSL Saturation | 22.35 → 1.14 | 0.00 → 0.54 | 20.21 → 2.39 | 44/0/0 → 0/70/70 | no → no |
| GPU | 74% Clarity | 19.75 → 2.15 | 0.00 → 0.44 | 17.67 → 2.01 | 32/0/0 → 0/70/70 | no → no |
| GPU | 100% Exposure | 14.73 → 6.71 | 0.00 → 0.00 | 12.58 → 4.62 | 24/0/0 → 0/70/70 | no → no |
| GPU | 100% HSL Saturation | 3.18 → 0.99 | 0.00 → 0.46 | 11.55 → 3.14 | 24/0/0 → 0/70/70 | no → no |
| GPU | 100% Clarity | 1.80 → 0.78 | 0.33 → 1.39 | 3.29 → 2.78 | 7/63/70 → 0/70/70 | no → yes |
| CPU | 74% Exposure | 13.12 → 1.63 | 0.00 → 0.63 | 11.02 → 1.51 | 44/0/0 → 0/70/70 | no → no |
| CPU | 74% HSL Saturation | 13.24 → 1.26 | 0.00 → 0.69 | 11.10 → 1.24 | 41/3/0 → 0/70/70 | no → yes |
| CPU | 74% Clarity | 11.92 → 1.18 | 0.00 → 0.45 | 9.77 → 5.69 | 31/1/0 → 18/70/88 | no → no |
| CPU | 100% Exposure | 7.89 → 5.93 | 0.00 → 0.00 | 5.75 → 3.80 | 17/7/0 → 0/70/70 | no → no |
| CPU | 100% HSL Saturation | 8.03 → 0.94 | 0.00 → 0.93 | 5.91 → 3.18 | 17/7/0 → 0/70/70 | no → no |
| CPU | 100% Clarity | 7.70 → 0.68 | 0.00 → 1.39 | 5.51 → 3.46 | 17/1/0 → 0/70/70 | no → yes |

Whole-app physical footprint sampled every 0.2 s peaked at
**4.501 → 3.834 GB** on the GPU route and **3.449 → 3.637 GB**
with forced CPU preparation. These are peaks over each full run, not
ceilings or steady allocations. No blank or lone-patch samples in the
augmented runs. GPU 100% → 65% reached exact at 2.414 s (before 2.598 s)
using the kept 3984 px reduction, no native resolves. The CPU-backed
65% reduction still uses its preexisting backend path and took 8.13 s
(before 7.21 s).

Warm 74% GPU drags resolved no native cores. Forced CPU transferred
0 bytes of packed Clean Grain during its warm Exposure and HSL drags,
eliminating about 2 GB per drag. First 74% CPU picture took
6.256 → 3.997 s, with an initial 293.6 MB packed core transfer. A later
padded draw fetched the additional cores rather than downloading their
neighbours again. A deliberately cold zoom from backend Fit, without a
premeasured viewport, took 19.77 s and drew native cores at a 3.491 GB
peak. The earlier unbounded route in that diagnostic reached 4.297 GB.

The standard heavy stack with no HSL or Local additions passed through
Fit and 30–100% at a 2.940 GB sampled peak with no blank, stale or
lone-patch frames. Its 74% and 100% Exposure drags drew 1.7 and 2.3
pictures/s. The augmented 100% Exposure drag still drew no updated
picture until release in this replay.

## December 2, 2026 — Stage 3 Clean Grain controls (MacBook Neo)

Paired locked Electron runs on Apple A18 Pro, 8 GB unified memory,
1408 × 794 points at 2× DPR, 2 GiB GPU preview budget and 4.0 GB
whole-app ceiling. Before is `3d3ca0b5` and after is Stage 3. Both
use the 42 MP `DSC00264.ARW` and the same GPU Clean Grain recipe.
Standard is the heavy Grade fixture. Stress adds Global HSL Feather
and the Local gradient from the audit, with the Histogram open.

Two real pointer drags for each condition and version, moving in
opposite directions. Each requested approximately 2 seconds of input.
Native pointer calls sometimes took longer, so live cadence divides by
the measured drag duration. The pause rows add a 1.1-second hold
before lifting the pointer. First means the first observed changed
picture, even when it comes after release. Exact is the final accepted
grade after the GPU fence and an animation callback. Zero live pictures
does not mean the previous picture went blank. Timings are medians,
and each memory number is the larger of the two peaks sampled at 200 ms.

| Grade | Zoom | Drag | First picture (s) | Live pictures/s | Release to exact (s) | Peak app (GB) |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| Standard | Fit | Amount | 0.09 → 0.23 | 5.22 → 4.79 | 7.71 → 8.59 | 2.619 → 2.648 |
| Standard | Fit | Amount, pause | 0.12 → 0.13 | 3.59 → 4.44 | 8.10 → 7.70 | 2.540 → 2.697 |
| Standard | Fit | Color Splotches | 0.05 → 0.06 | 5.31 → 5.40 | 0.00 → 0.00 | 1.868 → 1.909 |
| Standard | 74% | Amount | 2.22 → 2.21 | 0.56 → 0.57 | 5.52 → 5.57 | 3.688 → 3.755 |
| Standard | 74% | Amount, pause | 1.86 → 1.84 | 0.55 → 0.54 | 4.38 → 4.43 | 3.247 → 3.274 |
| Standard | 74% | Color Splotches | 19.44 → 4.55 | 0.00 → 0.00 | 3.90 → 0.21 | 3.465 → 3.500 |
| Standard | 100% | Amount | 2.14 → 2.04 | 0.53 → 0.54 | 3.80 → 3.89 | 2.763 → 2.803 |
| Standard | 100% | Amount, pause | 1.61 → 1.55 | 0.68 → 0.69 | 3.39 → 3.50 | 2.742 → 2.783 |
| Standard | 100% | Color Splotches | 10.06 → 3.68 | 0.00 → 0.00 | 1.33 → 0.19 | 2.784 → 2.709 |
| Stress | Fit | Amount | 0.12 → 0.25 | 4.30 → 5.13 | 8.11 → 7.93 | 2.700 → 2.800 |
| Stress | Fit | Amount, pause | 0.20 → 0.21 | 3.59 → 5.07 | 8.27 → 7.51 | 2.392 → 2.822 |
| Stress | Fit | Color Splotches | 0.11 → 0.08 | 4.88 → 4.89 | 0.02 → 0.03 | 2.514 → 2.619 |
| Stress | 74% | Amount | 3.81 → 3.77 | 0.29 → 0.30 | 9.43 → 9.32 | 3.497 → 3.519 |
| Stress | 74% | Amount, pause | 3.50 → 3.42 | 0.29 → 0.29 | 7.96 → 8.11 | 3.450 → 3.476 |
| Stress | 74% | Color Splotches | 20.09 → 20.47 | 0.00 → 0.00 | 8.83 → 5.78 | 3.704 → 3.763 |
| Stress | 100% | Amount | 5.42 → 5.34 | 0.17 → 0.18 | 6.16 → 6.28 | 3.293 → 3.298 |
| Stress | 100% | Amount, pause | 3.10 → 3.34 | 0.32 → 0.30 | 5.64 → 6.73 | 3.341 → 3.267 |
| Stress | 100% | Color Splotches | 6.37 → 10.86 | 0.00 → 0.00 | 4.19 → 3.15 | 3.248 → 3.312 |

The standard 74% and 100% drags admitted the packed set. They showed
the first changed Color Splotches picture much sooner but still did not
show a changed picture before release in these timings. The augmented
grade did not consistently fit packed and kept using the exact blended
path. At Fit the stress pause settled 8.27 → 7.51 s, and at native zoom
most Amount timings remained mixed. Use 5% as ordinary variation and
treat the two-trial stress 100% Color Splotches first-picture regression
as an observed limit, not a universal slowdown. All 12 paused releases
hit calibration in Stage 3, versus none before.

The full replays peaked at 3.688 → 3.755 GB standard and
3.704 → 3.763 GB stress. No Stage 3 sample exceeded the ceiling. The
replays observed 63 stale exact labels before and none after. The ordinary
heavy-zoom check returned from 100% to the warm 3984 px level at 65% in
203 ms and peaked at 3.456 GB including its warm 74% cache checks.
A separate forced Film reference readback passed byte parity but
sampled 4.093 GB once. See the [Stage 3 audit](audits/2026-12-02-mac-interactivity-audit.md#stage-3--exact-clean-grain-slider-responsiveness)
for the core allowance and Fit GPU timing breakdown.

## December 2, 2026 — Stage 2c exact Grade release (MacBook Neo)

Paired replay of `63112c37` and Stage 2c on the Apple A18 Pro MacBook
Neo, 8 GB unified memory, 1408 × 794 points at 2× DPR, 2 GiB preview
budget and 4.0 GB whole-app ceiling. Same augmented `DSC00264.ARW`
grade as Stage 2, with separate CPU and GPU Clean Grain preparation.
Both preparation routes use GPU Grade. Three trusted drags per row
and revision, nominally 2.1 s each. First and pace use changed visible
keys sampled on animation frames. Release uses the first observed
accepted Ready generation, not the end of any later redundant render.
The peaks are sampled whole-app physical bytes in decimal GB. Use
5% as ordinary timing noise and do not compare these medians with the
earlier replay as if the last pointer tick and cache state were identical.

| Clean Grain preparation | View and drag | First changed key (s) | Live keys/s | Release to exact (s) | Sampled peak (GB) |
| --- | --- | ---: | ---: | ---: | ---: |
| GPU | 74% Exposure | 0.08 → 0.07 | 0.99 → 1.40 | 0.99 → 1.85 | 3.486 → 3.115 |
| GPU | 74% HSL Saturation | 0.05 → 0.05 | 1.86 → 1.88 | 5.52 → 1.29 | 3.561 → 3.546 |
| GPU | 74% Clarity | 0.06 → 0.04 | 1.77 → 1.81 | 4.67 → 0.52 | 3.591 → 3.546 |
| GPU | 74% Local Clarity | 0.06 → 0.06 | 1.83 → 2.37 | 0.49 → 0.38 | 3.728 → 3.432 |
| GPU | 74% Edge Feather | 0.07 → 0.06 | 0.93 → 0.92 | 1.01 → 0.69 | 3.641 → 3.242 |
| GPU | 74% Halation | 0.05 → 0.05 | 1.89 → 1.86 | 5.11 → 0.48 | 3.664 → 3.412 |
| GPU | 100% Exposure | 0.06 → 0.07 | 1.09 → 1.08 | 0.83 → 0.86 | 3.330 → 2.982 |
| GPU | 100% HSL Saturation | 0.06 → 0.07 | 1.68 → 1.67 | 0.55 → 0.54 | 3.329 → 2.733 |
| GPU | 100% Clarity | 0.07 → 0.05 | 2.09 → 2.18 | 0.42 → 0.42 | 3.420 → 2.873 |
| GPU | 100% Local Clarity | 0.11 → 0.05 | 2.54 → 3.05 | 0.33 → 0.30 | 3.209 → 3.431 |
| GPU | 100% Edge Feather | 0.30 → 0.07 | 0.94 → 1.10 | 0.86 → 0.88 | 3.097 → 2.964 |
| GPU | 100% Halation | 0.05 → 0.04 | 2.17 → 2.25 | 2.62 → 0.42 | 3.195 → 3.028 |
| CPU | 74% Exposure | 0.08 → 0.08 | 0.90 → 0.90 | 1.06 → 1.03 | 3.722 → 3.466 |
| CPU | 74% HSL Saturation | 0.08 → 0.05 | 1.36 → 1.38 | 0.70 → 0.69 | 4.141 → 2.879 |
| CPU | 74% Clarity | 0.05 → 0.06 | 1.76 → 1.67 | 5.30 → 0.53 | 3.553 → 3.391 |
| CPU | 74% Local Clarity | 0.06 → 0.05 | 2.05 → 2.81 | 4.80 → 0.70 | 3.772 → 3.400 |
| CPU | 74% Edge Feather | 0.39 → 0.07 | 0.80 → 0.92 | 0.63 → 0.65 | 3.568 → 3.590 |
| CPU | 74% Halation | 0.05 → 0.05 | 1.88 → 1.88 | 0.50 → 0.50 | 2.935 → 3.136 |
| CPU | 100% Exposure | 0.08 → 0.08 | 1.05 → 1.07 | 0.88 → 0.90 | 2.981 → 2.857 |
| CPU | 100% HSL Saturation | 0.08 → 0.06 | 1.61 → 1.61 | 0.56 → 0.60 | 2.629 → 3.187 |
| CPU | 100% Clarity | 0.05 → 0.06 | 2.13 → 2.12 | 2.69 → 0.42 | 3.398 → 2.898 |
| CPU | 100% Local Clarity | 0.05 → 0.05 | 2.82 → 2.91 | 3.03 → 0.35 | 3.433 → 3.272 |
| CPU | 100% Edge Feather | 0.09 → 0.06 | 1.05 → 1.08 | 0.92 → 0.90 | 3.380 → 2.994 |
| CPU | 100% Halation | 0.06 → 0.04 | 2.18 → 2.21 | 0.40 → 0.42 | 2.734 → 3.310 |

The sum of the twelve release medians was **23.40 → 8.62 s** for GPU
preparation and **21.48 → 7.69 s** for CPU preparation. Most live
rates held or improved. GPU 74% Exposure was an exception on release
(0.99 → 1.85 s), despite faster live cadence. Two Stage 2c trials
finished a live draw and then rendered the changed final input on the
same graph. The longest release in that row fell from 6.11 s to 1.94 s.
CPU 74% Saturation's median was already below one second on this
baseline, but its longest release fell from 5.25 s to below one second.
The paired CPU Halation samples did not reproduce the earlier 5.01 s
median. A separate baseline trace did reproduce the padded Halation
draw, and no paired Stage 2c release used it.

The 28 post-release graph and Denoise assembly replacements became
zero. The 30 Stage 2c post-release refinements all reused the 1208²
graph. HSL, Mist and Detail can still miss when the final edit changes
their actual inputs. No refinement reconstructed new Denoise cores.
Across the full replays at 0.2 s polling, stage 2 peaked at **3.728 GB
(GPU)** and **4.141 GB (CPU)**. The 4.141 GB saturation sample was a
baseline ceiling failure, not a pass. Stage 2c peaked at **3.546 GB
(GPU)** and **3.590 GB (CPU)**, with no sample over the ceiling.

The standard heavy Grade replay also kept the previously prepared
3984 px level on a warm 100% → 65% return. It showed the exact reduced
view in 206 ms with zero new Denoise resolves, and sampled a 2.969 GB
whole-app peak. This is a separate check, not a matrix row.

See the [release trace and exact pixel check](audits/2026-12-02-mac-interactivity-audit.md#stage-2c--one-exact-path-for-bounded-grade).

## December 2, 2026 — Stage 2 HSL and live Film (MacBook Neo)

Apple A18 Pro, 8 GB unified memory, 1408 × 794 points at 2× DPR,
2 GiB GPU preview budget, 4.0 GB app ceiling. The same augmented
`DSC00264.ARW` grade as Stage 1. The CPU rows force only Clean Grain
preparation to the CPU. Grade still renders on the GPU. Before is
`5cf0135d`. After is the Stage 2 measurement candidate. Each row is the
median of three trusted pointer drags, nominally 2.1 s. Use 5% as the
ordinary noise floor. Final HSL hits are counts across the three last
tiled draws. Refusals count completed Stage 2 tiled draws during each
replay. The original route did not log refusal codes.

First and live pace here sample changed visible picture keys at animation
frames. They are not independent measurements of GPU completion or
display scanout. Release to exact uses the accepted Ready generation.
A reported 0.00 s means that generation was already on screen at release.
The memory column is the maximum sampled whole-app physical footprint
for the three replays, not a median or a logical GPU total.

| Clean Grain route | View and drag | First changed key (s) | Live keys/s | Release to exact (s) | Final HSL hits | Stage 2 HSL refusals | Sampled peak (GB) |
| --- | --- | ---: | ---: | ---: | ---: | --- | ---: |
| GPU | 74% Exposure | 0.18 → 0.17 | 0.62 → 0.85 | 1.45 → 0.64 | 1/3 → 2/3 | — | 3.575 → 3.835 |
| GPU | 74% HSL Saturation | 0.10 → 0.12 | 1.15 → 1.33 | 1.16 → 0.64 | 3/3 → 3/3 | — | 3.409 → 3.479 |
| GPU | 74% Clarity | 0.10 → 0.09 | 0.78 → 1.73 | 5.42 → 0.53 | 1/3 → 3/3 | — | 3.523 → 3.403 |
| GPU | 74% Local Clarity | 0.18 → 0.07 | 0.46 → 1.76 | 1.77 → 5.47 | 0/3 → 1/3 | fits-cap ×1 | 3.740 → 3.743 |
| GPU | 74% Edge Feather | 0.15 → 0.14 | 0.57 → 0.81 | 1.53 → 1.15 | 0/3 → 0/3 | — | 3.454 → 3.500 |
| GPU | 74% Halation | 0.15 → 0.10 | 0.64 → 1.37 | 1.84 → 0.50 | 0/3 → 1/3 | — | 3.752 → 3.525 |
| GPU | 100% Exposure | 0.20 → 0.15 | 0.75 → 0.91 | 1.17 → 0.94 | 0/3 → 0/3 | admit-app-headroom ×1 | 3.552 → 3.339 |
| GPU | 100% HSL Saturation | 0.09 → 0.10 | 1.41 → 1.88 | 2.85 → 3.42 | 2/3 → 2/3 | — | 3.395 → 3.447 |
| GPU | 100% Clarity | 0.11 → 0.13 | 1.33 → 2.01 | 2.74 → 3.65 | 2/3 → 1/3 | — | 3.416 → 3.473 |
| GPU | 100% Local Clarity | 0.06 → 0.09 | 1.36 → 1.81 | 0.62 → 0.36 | 3/3 → 3/3 | — | 3.424 → 3.592 |
| GPU | 100% Edge Feather | 0.14 → 0.13 | 0.78 → 0.89 | 3.19 → 0.99 | 0/3 → 0/3 | — | 3.451 → 3.354 |
| GPU | 100% Halation | 0.11 → 0.12 | 1.35 → 1.89 | 0.61 → 0.44 | 2/3 → 2/3 | — | 3.491 → 3.554 |
| CPU | 74% Exposure | 0.20 → 0.13 | 0.80 → 1.04 | 1.20 → 0.64 | 2/3 → 2/3 | — | 3.717 → 3.229 |
| CPU | 74% HSL Saturation | 0.24 → 0.16 | 0.65 → 1.40 | 1.28 → 6.00 | 3/3 → 2/3 | — | 3.655 → 3.691 |
| CPU | 74% Clarity | 0.23 → 0.24 | 0.78 → 1.87 | 0.98 → 5.83 | 2/3 → 3/3 | — | 3.346 → 3.494 |
| CPU | 74% Local Clarity | 0.06 → 0.24 | 1.40 → 1.69 | 0.99 → 0.48 | 2/3 → 2/3 | — | 3.460 → 3.570 |
| CPU | 74% Edge Feather | 0.28 → 0.27 | 0.46 → 0.70 | 6.45 → 6.05 | 0/3 → 0/3 | — | 3.664 → 3.613 |
| CPU | 74% Halation | 0.12 → 0.23 | 0.80 → 1.58 | 0.07 → 5.01 | 2/3 → 2/3 | — | 3.308 → 3.625 |
| CPU | 100% Exposure | 0.23 → 0.23 | 0.66 → 1.08 | 0.00 → 0.97 | 0/3 → 0/3 | — | 3.161 → 3.274 |
| CPU | 100% HSL Saturation | 0.22 → 0.13 | 0.89 → 1.89 | 0.01 → 3.37 | 3/3 → 2/3 | — | 3.160 → 3.316 |
| CPU | 100% Clarity | 0.19 → 0.21 | 1.16 → 1.90 | 3.05 → 0.45 | 2/3 → 3/3 | — | 3.266 → 3.402 |
| CPU | 100% Local Clarity | 0.21 → 0.21 | 1.25 → 2.18 | 3.00 → 0.39 | 3/3 → 3/3 | — | 3.266 → 3.469 |
| CPU | 100% Edge Feather | 0.24 → 0.22 | 0.65 → 0.91 | 3.57 → 0.96 | 0/3 → 0/3 | — | 3.287 → 3.221 |
| CPU | 100% Halation | 0.20 → 0.13 | 1.24 → 2.34 | 3.10 → 3.21 | 3/3 → 2/3 | — | 3.311 → 3.384 |

Whole-run peaks at 0.2 s intervals were **3.752 → 3.835 GB** for GPU
preparation and **3.717 → 3.691 GB** for CPU preparation. The live picture
key rate went up in all measured rows. Release latency did not improve
uniformly. In particular, after several 74% CPU drags, the exact release
was a 32-tile padded refinement, not an 18-tile cropped live draw. The
74% CPU Saturation, Clarity and Halation medians include that longer
refinement. Do not read the table as a claim that all waits improved.

## December 1, 2026 — Clean Grain Fit and Grade frame pacing (MacBook Neo)

Apple A18 Pro, 8 GB unified memory, 4 GB app ceiling, 2 GiB preview budget.
Locked native Electron, 1408 × 794 at 2× DPR. Curated `DSC05622.ARW`
(7968 × 5320) with Clean Grain Small, Clarity 42, Sharpen 164, Portra 400,
Film Grain and halation. The disposable grade uses full native geometry
and disables Local Adjustments so no local mask needs an original mip.
Before is `0d6f70cd`. After is this table's revision. Allow 5% for timing
noise and compare cache hits separately from system-pressure rebuilds.

| Action | Before | After |
| --- | ---: | ---: |
| Whole-photo Grain calibration | 1,207–1,252 ms | 1,078–1,114 ms |
| Whole-photo reduction to 1546, 1992, 2817 and 3984 px | 5,440–5,686 ms | 5,218–5,220 ms |
| Cold saved-grade open → first exact Fit Ready | 14,438–15,318 ms | 13,728–14,239 ms |
| Original Fit mip fetch and upload on this route | 664–756 ms | skipped |
| Warm 100% → 65% / 65% → 30% | 314–391 / 342–360 ms | 332–373 / 344 ms |
| Peak sampled whole-app physical footprint | 3.43–3.62 GB | 3.40–3.48 GB |

Both warm returns hit the reduced levels with zero source mip fetches.
One after replay received an OS moderate-pressure signal at 3.48 GB and
reclaimed 296.7 MB of middle levels and 201.3 MB of native tiles. The first
65% → 30% then took 5.72 s and the later return to 65% took 5.12 s. The
unchanged policy reclaims on real pressure even below the app ceiling.
The repeat had no reclaim and both returns were warm. Footprint is the
highest successful 200 ms process-tree sample, not an instantaneous peak.

The separate profiled baseline measured 22 calibration strips in 1,127 ms,
including 1,070 ms in fetch/upload and 52 ms in explicit wait and readback.
They sent 390 MB over 63 tile responses. Summed server stages were 132 ms
for lookup and geometry extraction and 426 ms for range checks and
half-float packing. HTTP body receipt summed to 517 ms. There is no image
decoding in JavaScript. The sampled renderer CPU profile attributed about
56 ms to copies through the mapped staging ring. The endpoint returns a
memory view with no extra Python serialization copy after packing. The GPU
path advanced 913 ms, much of it during the transfer.

The reduction took 5,253 ms in that trace. It streamed native pixels again
(534 MB over 71 responses, including the larger reconstruction and resize
halos). Lookup and extraction summed to 186 ms and packing to 569 ms, with
690 ms summed body receipt and about 80 ms of sampled renderer staging.
The GPU path advanced about 4,298 ms through reconstruction and 483 ms
through resizing. These are ordered timestamp end-time increments, not
exclusive GPU engine times. Requests overlap each other and the GPU, so
these numbers cannot be added to the wall time. Steady reduction was
mainly reconstruction, not a sequential HTTP or JavaScript upload stall.

Sharing exact tap reads and reusing the two precomputed wavelet blurs
leaves tap order and scratch size unchanged. In the separate profiled
candidate, the calibration GPU path dropped from 913 to 746 ms. The
reduction's gain smoothing and horizontal energy passes together went
from about 1,145 to 669 ms, though the total reduction saved less. Fit also
avoids its unfiltered mip without keeping a full native copy between the
two passes.

| Trusted wheel descent | Before worst gesture frame gap | After worst gesture frame gap |
| --- | ---: | ---: |
| 307% → 161% | 18.7 ms | 18.6–18.8 ms |
| 161% → 105% | 18.6–18.7 ms | 18.7 ms |
| 105% → 94% | 18.6–18.7 ms | 18.5–18.7 ms |
| 94% → 65% | 18.6 ms | 18.6–18.7 ms |
| 65% → 30% | 18.7 ms | 18.7 ms |

Steve's live 466–550 ms gaps (and 1,067–1,400 ms outliers) did not reproduce.
A separate baseline replay used up to 67 trusted wheel inputs per gesture.
Its largest observed animation callback gap during the descent was 58 ms.
A CPU profile on a regular return to 65% isolated a 55 ms main-thread task,
mostly Clarity map planning and the per-texel coverage scan, with 9 ms of
garbage collection. Row searches request the same missing bounds. In the
paired warm return the animation callback gap dropped from 64.4 ms to
18.1–18.3 ms. No blank animation samples appeared during the zooms. The
live half-second hitch remains open and is not attributed to Clarity.

## December 1, 2026 — Grade zoom and Clean Grain (MacBook Neo)

Apple A18 Pro, 8 GB unified memory, 4 GB app ceiling, 2 GiB preview
budget, 1408 × 794 at 2× DPR. Locked Electron on the curated 42.4 MP
`DSC05622.ARW`, with the November 29 heavy grade. One paired before/after
replay at the default dock height (1285 px Fit), then a trusted wheel
replay with the dock adjusted to 1546 px Fit. Before is `48d5ffad`. After
is the Grade zoom handoff and Clean Grain changes in this table's revision.
Times are from input to the first animation sample with the requested,
covering picture and its matching accepted frame.

| Action | Before, s | After, s | After, 1546 px Fit, s |
| --- | ---: | ---: | ---: |
| 150% → 65%, 3984 px | 2.32 | 0.74 | 0.85 |
| 65% → 30%, 2817 px | 1.82 | 0.56 | 0.63 |
| 100% → 65%, 3984 px | 8.19 | 0.77 | 0.80 |

The first two baseline requests loaded unused source mips (1.64 s and
1.25 s). The baseline return to 65% instead rebuilt Clean Grain for 7.45 s.
Both after runs hit all three reductions, with no source mip fetch. All four
reductions were still resident at the end of the cache sequence. The later
141.4% sample reported moderate pressure and reclaimed 296.7 MB of middle
levels, making the first HSL-off descent cold again. This is real pressure
reclaim, not a native zoom clearing the cache on entry.

Peak sampled whole-app footprint was 3.07 GB before and 3.54–3.55 GB after.
The 1546 px run's renderer ledger peaked at 1.47 GB resident. The matched
runs kept the same maximum one sharp canvas plus the base, with no extra
persistent presentation allocation. The settled center crops matched
byte-for-byte across the paired HSL replays.

The old build captured 0 black frames in 174 compositor samples; the
matching after replay captured 0 in 146, and the trusted wheel replay
captured 0 in 249. None reproduced the owner's intermittent black frames.
All ten gestures in each run settled. The trusted 13.5% → 39.7% reversal
reported the displayed 3984 px level, not the 1546 px base. The app status
bar showed the three specified labels.

The separate locked `grade-heavy-zoom.js` run on `DSC00264.ARW` passed with
zero stale, lone-patch or blank frames. Exposure produced 2.0 and 2.3
pictures/s at 80% and 100%, with both pans settling. The row samples peaked
at 3.03 GB app footprint. Both runs used the same ceilings.

## December 1, 2026 — Grade foreground with Library work (MacBook Neo)

Apple A18 Pro, 8 GB unified memory, 4,000,000,000-byte app ceiling,
1408 × 794 points at 2× DPR, user app closed. One locked Electron run on
`fcd39b59` plus the Batch 2 working diff. Fit view on `DSC00264.ARW`
(42.4 MP), the November 29 heavy HDR global adjustments, a trusted Exposure drag, and
eleven uncached 6 MP RGB scenes using the normal Library WebGPU path.
One completed scene was present before the drag. These are baseline
observations, not pass/fail timing limits.

| Action | Observed |
| --- | ---: |
| First drag input → first changed picture | 37.5 ms |
| First drag input → settled sharp picture | 1,203.1 ms |
| Longest gap during the drag | 85.6 ms |
| Ticket acquire → last Library GPU submission | −5.4 ms (before acquire) |
| Library click → workflow change | 10.0 ms |
| Library click → first visible tile | 174.2 ms |
| Peak whole-app physical footprint (94 samples, 250 ms interval) | 2,174,774,384 bytes |

The driver intercepted real WebGPU submissions. None occurred during the
ticket. Two Library jobs yielded at a checkpoint, zero failure retries were
spent, all 12 scenes were reusable, and 12 manually paused thumbnails
completed on release. The foreground ticket was already clear when Library
became active.

The separate locked `denoise-zoomed-region.js` run on the same Mac and window
passed at 100% on its 7968 × 5320 noisy TIFF. Only the visible source region
was denoised, 61.6% of the view changed, bypass was exact, and the region
matched the whole-frame reference to zero transport levels. After a
straighten, Denoise used a region again.

## December 1, 2026 — Grade drag Batch 1 (MacBook Neo)

Apple A18 Pro, 8 GB unified memory, 4 GB app ceiling, 1408 × 794 points at
2× DPR, user app closed. Locked Electron runs on `DSC00264.ARW` (42.4 MP,
5320 × 7968) with the November 29 PC audit's saved heavy grade in HDR
(Clean Grain, Clarity, Sharpen, Portra, print, Pro-Mist, halation and grain).
Before is `3482942d`. After is the uncommitted Batch 1 diff. Medians below
are visible-picture intervals in five-second drags. The after range is
two runs, with 5% treated as normal timing noise.

| Zoom | Padded → stationary tiles | Exposure picture interval, ms | Print Contrast picture interval, ms | Exposure release → Ready, ms | Print Contrast release → Ready, ms | Release + immediate pan → Ready, ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 74% | 32 → 18 | 1,051 → 617–665 | 1,116 → 316–349 | 2,079 → 2,339–2,662 | 2,127 → 1,796–1,918 | 3,405 → 3,510–3,706 |
| 80% | 32 → 18 | 1,017 → 600–634 | 1,034 → 216–250 | 2,159 → 2,217–2,384 | 2,221 → 1,779–2,000 | 3,087 → 3,137–3,332 |
| 100% | 18 → 15 | 633 → 483–498 | 634 → 285–301 | 1,243 → 440–1,764 | 1,271 → 1,195–2,333 | 2,128 → 2,271–2,316 |

The ordinary heavy-zoom driver showed 1.0 → 1.7, 1.0 → 1.7 and
1.7 → 2.3 Exposure pictures/s at 74%, 80% and 100%. Fit held at 23.7.
The two large pans no longer showed a partial sharp patch over the prior
grade (23 such frames before, zero after). There were zero blank
frames or generation rollbacks. A covering prior picture remains visible
while a newer edit is pending. The separate cold 80% zoom took 11.71 → 13.03 s
on the regional Denoise route. The strict key no longer shares Clarity
between native-core and regional reconstruction, adding 12 Clarity reads
in that run.

At fixed Exposure +0.32 EV and Print Contrast 14 or 23, all 54 sampled
32 × 32 output patches matched byte for byte, including edges. The timed
fixture has HSL enabled but neutral. Print Contrast held the Clarity and
Mist versions across each drag. The 80% warm frames ran zero packed Detail
analysis passes, and Sharpen Radius 0.80 → 0.90 kept the same Clarity map
with no new chunks while recomputing packed bands.

The separate spatial HSL Feather pair enabled Yellow and Green (saturation
25, hue −8/+12, Edge 1.5, Feather 10) on the same stack. Another 54 of 54
patches matched at the same zooms and coordinates. At 74% Print Contrast
reused the already prepared 57.6 MB coverage, with zero new Clarity chunks.
The HSL atlas stayed optional under the existing 200 MB working-set cap.

The independent 400 ms OS census measured app peak / minimum system
availability of 3.55 / 1.26 GB before and 3.10 / 3.18 GB, then 3.62 / 1.41 GB after.
The Feather after run was 3.52 / 1.21 GB. The 4 GB limit passed, but
the 2 GB system reserve did not pass consistently.
The same padded presentation surfaces, 143 MB tile graph and memory limits
were used for the timed stack.
Drag-speed gains were repeatable, but 74% Exposure release and immediate
100% pan did not pass the no-regression gate. Keep this candidate for
review, not as a fully qualified performance baseline.

The evidence is under `codebase/output/performance/` in
`grade-batch1-before.json`, `grade-batch1-heavy-after.json`,
`grade-batch1-matched-before.json`, `grade-batch1-matched-final.json`,
`grade-batch1-matched-verify.json`, `grade-batch1-parity-before.json`,
`grade-batch1-feather-before.json` and `grade-batch1-feather-after.json`.
The repeat's optional Feather probe stopped when it found the neutral
fixture (`grade-batch1-matched-verify.log`). It had already completed the
timed rows, fixed-input captures and Sharpen Radius probe. The separate
Feather pair completed with the explicit recipes above.

## November 30, 2026 — Keys bicubic Lensfun resampler (MacBook Neo)

MacBook Neo (Apple A18 Pro, 8 GB unified memory, 6 cores, 1408 × 794), branch `research/demosaic-lens-resampler-2026-11-30` at `32bd34f6`, shipping `lens_correction.dylib` rebuilt via `./codebase/tools/setup.sh` (`-O3 -std=c11 -ffp-contract=off -fno-fast-math`), shared GPU run lock, user app closed. Separate MacBook Neo baseline (never compared with the Windows PC table below). Medians and `(min–max)` ranges of three warmed runs after one warmup per case; Grade Lens Apply timings hit `RawLensCheckpoint` on every measured run and run through backend source-ready (before frontend presentation). Same-Mac bilinear `correct_frame` baselines from November 22 are shown where measured (`127 ms` on `IMG_0790.CR2`, `262 ms` on `_DSC7970.ARW`).

| Photo & correction | Same-Mac bilinear `correct_frame` (Nov 22) | Shipping Keys 2×2 `correct_frame` | Shipping Keys 2×2 backend Lens Apply (checkpoint hit) | Notes |
| --- | ---: | ---: | ---: | --- |
| `IMG_0790.CR2` (18.0 MP, D only) | 127 ms (125–130) | 169 ms (134–286) | 455 ms (448–464) | Manual Canon EF-S 18–135 mm IS at 55 mm (Auto found ambiguous IS/STM/USM variants; no vignette table); no-TCA RGB reuse |
| `IMG_0790.CR2` (18.0 MP, D+T) | — | 236 ms (229–250) | 535 ms (532–539) | Same manual Canon profile; per-channel RGB coordinates |
| `_DSC7970.ARW` (42.4 MP, D only) | 262 ms (256–263) | 375 ms (375–384) | 1,538 ms (1,452–1,557) | Auto Sigma 65 mm f/2; no-TCA RGB reuse |
| `_DSC7970.ARW` (42.4 MP, D+T) | — | 622 ms (600–706) | 1,660 ms (1,655–1,709) | Auto Sigma 65 mm f/2; per-channel RGB coordinates |
| `DSC05293.ARW` (42.4 MP, D+V) | — | 373 ms (367–373) | 1,943 ms (1,933–1,956) | Auto Tamron 17–28 mm at 17 mm; Lens Apply includes 533 ms (530–535) vignette |
| `DSC05293.ARW` (42.4 MP, D+T+V) | — | 594 ms (586–598) | 2,187 ms (2,162–2,212) | Includes 531 ms (528–540) vignette + HDR analysis + cache rebuild |
| `DSCF6495.RAF` (16.3 MP Fuji X-Trans, D+V) | — | 134 ms (134–135) | 598 ms (588–652) | Manual Fujifilm X-E2S + XF 18–55 mm at 18 mm; includes 93 ms (91–102) vignette |
| `DSCF6495.RAF` (16.3 MP Fuji X-Trans, D+T+V) | — | 223 ms (222–226) | 706 ms (687–713) | Includes 90 ms (86–101) vignette |

Peak backend memory during the 8-case timing run stayed well inside the 4 GB Mac ceiling (`2.24 GiB` physical footprint on `DSC05293.ARW`, `2.52 GiB` RSS on `_DSC7970.ARW`), with zero OOMs. On `IMG_0790.CR2` with Auto (no profile matched, 0 `correct_frame` calls), checkpoint-hit Apply took `315 ms` (`302–328 ms`, TCA off) and `314 ms` (`312–322 ms`, TCA on).

Targeted real-app checks on the MacBook Neo under `gpu-run-lock.py` (1408 × 794):
- **Library GPU vs Grade CPU parity** (`tests/library-gpu-raw.js`, 43.2 s) passed all 5 RAWs:
  - `2025_0730_1331_3.arw` (42 MP, Lensfun D+T): GPU `602 ms`, CPU `6.75 s`, SDR ΔE 2000 mean `0.0057` / p99.9 `0.0313`, HDR ΔE ITP mean `0.0193` / p99.9 `0.0661`.
  - `A7R00619.ARW` (42 MP, Lensfun D+T+V): GPU `546 ms`, CPU `7.78 s`, SDR ΔE 2000 mean `0.0121` / p99.9 `0.0482`, HDR ΔE ITP mean `0.0256` / p99.9 `0.0664`.
- **Quick Library with Single steps** (`tools/quick-library-check.cjs --label=lens-keys-mac --single`, 94.2 s): passed with 0 errors; all 10 Single steps completed (median sharp `1,542 ms`, slowest `DJI_0071.DNG` `13,503 ms`); longest frame gap `200 ms`, longest main-thread block `227 ms` (both under 250 ms); independent process-tree peak `2.80 GB` (under 4 GB ceiling), minimum available RAM `3.69 GB` (above 2 GB system reserve). Evidence: `codebase/output/quick-library-check/lens-keys-mac/report.json`.

## November 30, 2026 — Keys bicubic Lensfun resampler (Windows PC)

Windows PC (AMD Ryzen 5 7600, dedicated GPU, 2560 × 1440), branch `research/demosaic-lens-resampler-2026-11-30`. Replaces 2×2 bilinear in Grade CPU (`lens_correction.c`), Micro Grain CPU viewports, Library CPU planar bands, and Library WebGPU RAW (`library-gpu-raw.js`) with Keys bicubic (`a = -0.75`), signed central 2×2 local min/max clamp, and no-TCA RGB weight reuse (`M1-10`). Medians of three warmed runs after one warmup (shipping `lens_correction.dll` compiled with `/O2 /fp:strict`).

| Photo & correction | Shipping bilinear `correct_frame` | Shipping Keys 2×2 `correct_frame` | Shipping Keys 2×2 backend Lens Apply (checkpoint hit) | Notes |
| --- | ---: | ---: | ---: | --- |
| `_DSC7970.ARW` (42.4 MP, D only) | 192 ms | 215 ms (204–231) | 1,328 ms (1,312–1,391) | Sigma 65 mm f/2; no-TCA RGB reuse |
| `_DSC7970.ARW` (42.4 MP, D+T) | 220 ms | 361 ms (354–369) | 1,470 ms (1,468–1,470) | Per-channel RGB coordinates |
| `DSC05293.ARW` (42.4 MP, D+V) | 157 ms | 203 ms (202–204) | 2,001 ms (1,985–2,031) | Tamron 17 mm; Lens Apply includes 718 ms vignette |
| `DSC05293.ARW` (42.4 MP, D+T+V) | 184 ms | 346 ms (336–346) | 2,157 ms (2,141–2,203) | Includes vignette + HDR analysis + cache rebuild |
| `DSCF6495.RAF` (16.3 MP Fuji X-Trans, D+V) | 87 ms | 83 ms (82–85) | 610 ms (610–626) | Manual Fujifilm X-E2S + XF 18–55 mm at 18 mm |
| `DSCF6495.RAF` (16.3 MP Fuji X-Trans, D+T+V) | 85 ms | 140 ms (139–145) | 688 ms (688–688) | |

Library GPU vs Grade CPU parity (`tests/library-gpu-raw.js` under `gpu-run-lock.py`, 2560 × 1440) passed all 5 RAWs:
- `2025_0730_1331_3.arw` (42 MP, Lensfun D+T): GPU `389 ms`, SDR ΔE 2000 mean `0.0077` / p99.9 `0.0464`, HDR ΔE ITP mean `0.0357` / p99.9 `0.4293`.
- `A7R00619.ARW` (42 MP, Lensfun D+T+V): GPU `472 ms`, SDR ΔE 2000 mean `0.0248` / p99.9 `0.3242`, HDR ΔE ITP mean `0.0540` / p99.9 `0.5876`.

## November 30, 2026 — First Clean Grain zoom and preview peak (MacBook Neo)

A18 Pro, 8 GB, 1408 × 794, GPU lock, 4 GB ceiling, single runs. 42 MP DSC05622 copy
with the saved grade (Clean Grain, Film, Clarity, Sharpen); wait is action to exact Ready.

| Action | Before (`ffc954e4`) | After |
| --- | --- | --- |
| First 35% / 45% zoom, no Perspective | 7.0 / 7.0 s | 1.4 / 1.6 s |
| First 35% zoom, Perspective -30 | 13.9 s | 1.9 s |
| First 45% zoom, Perspective -30 | 12.3 s (part-fixed) to 18.5 s (long session) | 3.0 s |
| First 35% zoom when its level was dropped for a 74% view | - | 5.4 s |
| Fit Grain preparation, no Perspective | 5.2 s without the zoom levels | 5.6 s with them |
| Overshoot bound, 2817 px Perspective level | 3.76 s | 0.15 s |
| Perspective source tile, fixed cost each | about 90 ms | under 1 ms |
| Graphics memory held at Fit after the peak measurement | 694 MB | 584 MB (both with the zoom levels) |

`grade-heavy-zoom.js`, `DSC00264.ARW`, heavy grade, before → after: 30% 9.9 → 1.2 s; 45%
11.2 → 2.0 s; 80% 4.8 → 4.2 s; drags equal or faster (80% 1.0, 100% 1.7 pictures/s);
late 30% / 45% steps 8.1 / 8.8 → 6.6 / 6.7 s; pan mismatch 6 pictures → 0.

After the Neon review fixes (one Peak Fit measurement shared by Fit and every zoom): first
74% zoom 4.1 → 2.4 s and graphics memory 694 → 495 MB at Fit in the heavy grade; other rows
within run-to-run noise. Back to 35% after 74% is 5.0 s.

After the Film black noise guard and Fit prewarm priority / native-tile trimming fixes (`7faafcc5`,
Sol 6.2 High review): 68% zoom after a geometry change (`perspective_horizontal` −30 → 0) with
HSL Blue Feather 64 on, after visiting 100%, dropped from 6.2 s (8.5 s before trimming unpinned
100% tiles) to 3.3 s (35% 2.1 s, 45% 0.8 s, `denoiseTileMB` 0 at Fit, app 2.46 GB / 4 GB).
`grade-heavy-zoom.js` passed with 0 lone/blank/stale frames: 30% 1.3 s, 45% 2.3 s, 100% 2.3 s,
peak app memory 3.21 GB / 4 GB.

Preview against export, 100% HDR centre, p99 luminance: 13.4% → 1.2% (no Perspective),
13.5% → 1.2% (Perspective). Single stray pixels (28–36%) are unchanged and also present
with Highlight Compression off.

## November 30, 2026 — Exact HSL Feather and guided-filter speed

MacBook Neo, A18 Pro, 8 GB, 1408 × 794, disposable Electron under the
GPU lock. Same 42 MP test copy with Clean Grain, Film Look, Clarity 42 and
Sharpen 164/radius 2.65, blue HSL Feather 64, Show selection off. Before is
`80831b9b`; after is this workgroup change. Some after samples overlapped
the fast-check suite, so these are observed ranges, not a hard speed limit.

| Action | Before | After |
| --- | --- | --- |
| 74% Luminance edits | 14.42–21.22 s (two edits) | 5.55–8.28 s (two edits) |
| 74% drag | No picture while dragging in the original session | First exact native picture at 3.82 and 3.99 s in two 6.4 s drags; latest edit settles 6.48–7.02 s after release |
| 100% drag | No picture while dragging in the original session | First exact native picture at 2.16 and 2.19 s; two frames per drag; release settles in 3.11–3.24 s |
| Fit drag | About 120 ms per picture | About 110–125 ms per picture over two runs on the same grade |
| 35% Exposure | 1.29–1.68 s in the memory-fix replay | 0.87–0.99 s (three edits), with no refusal |

A comparable 74% Luminance edit still processes 71.2 million selection
pixels in 36 foreground tiles and 28 Clarity chunks. Longer samples can
include another viewport pass. The time saved here is less work per
pixel, not fewer tiles, sample quality or new retained coverage. Sharing
selection across tiles and Clarity chunks is the remaining opportunity.

## November 30, 2026 — HSL scratch lifetime and zoom replay

MacBook Neo, A18 Pro, 8 GB, 1408 × 794, shared GPU lock, disposable
Electron session. Private 42 MP Sony copy with HSL blue Feather 64, Detail,
Film Look and Clean Grain. Base `bb7c1581` session handoff versus this
HSL lifetime change. Two Fit/35/45/61/74/100/74/35/Fit traversals. These
are app-reported texture bytes, not the whole process or driver overhead.

| Action | Before | After |
| --- | --- | --- |
| HSL scratch across zoom replay | 714 MB after one earlier traversal | 59–97 MB at newly rendered zoom levels, 124 MB at Fit in both rounds. One working set at each sample. |
| Exposure edit at 35%, HSL already on | Refused in Steve's longer session | All four accepted (1.29–1.68 s to an accepted presentation). |
| Cold 74% zoom with the saved stack | Not remeasured for this change | 21.98 / 25.93 s to acceptance. Some other steps reused an accepted level; not a claim of speed improvement. |

## November 29, 2026 — Simple Denoise warm native bypass

MacBook Neo, A18 Pro, 8 GB, 1408 × 794, shared GPU lock, lens correction off.
IMG_7723.CR3 in HDR at 100%, 6024-pixel processing. Three alternating
off/on pairs per case in one disposable Electron session. The comparison
disabled first-viewport tile retention only for the old policy. The timing
is the whole enable action through the GPU completion fence. The restored
picture matched the first exact picture in every sampled crop.

| Action | Old policy | First exact viewport seeds admitted tiles | Coverage |
| --- | --- | --- | --- |
| First enable with warm preparation but an empty tile cache | 302 ms median (282–374) | 281 ms (281–297) | 0 versus 24 retained tiles. No first-draw speed claim. |
| Next enable after bypass | 289 ms median (281–289) | 61 ms (59–65) | 0 versus 24 cache hits. No cache limit changed. |

## November 29, 2026 — Mac fast Film Look (consistent Grain and eight-lobe Mist), whole slider wait

MacBook Neo, A18 Pro, 8 GB, 1408×794, GPU lock, nothing else running. Driver
`tests/performance/grade-module-impact.js --module baseline,film`, five samples and two warmups.
Before: sprint head `47d90f46`. After: branch `film-fast-look` at `e41e2038`; `33cbc94c` only changes
the parity tests and adds a callback. Recipe: Portra 400, Black Pro-Mist 1/8, Halation, Grain.
The table shows medians of `first_frame_ms` / `settle_ms`. IMG_7723.CR3 is 24 MP; DSC00636.ARW is 50 MP.

| Action | Before | After | Conditions |
| --- | --- | --- | --- |
| Exposure drag with Film on, 24 MP Fit | 164 ms / 725 ms | 59 ms / 52 ms | Film off: 22 ms / 1 ms |
| Exposure drag with Film on, 50 MP Fit | 141 ms / 714 ms | 55 ms / 22 ms | Film off: 22 ms / 3 ms |
| Film own sliders, both photos at Fit | 65–98 ms / 528–563 ms | 45–61 ms / 15–21 ms | Print contrast, Look strength, Lens, Halation, Grain |
| Denoise on with Film on, 24 MP Fit | 631 ms | 81–95 ms | |
| Exposure drag with Film on, 50 MP at 100% | 1358 ms / 1903 ms | 555 ms / 909 ms | Film off: 435 ms / 105 ms |
| Film own sliders, 50 MP at 100% | 930–1047 ms / 1641–1765 ms | 383–400 ms / 412–457 ms | |
| Peak footprint during the Film run | Fit 1.6 GB, 100% 2.5 GB | Fit 1.6 GB, 100% 2.5 GB | No new caches |

## November 29, 2026 — Grade renderer audit dispositions

Same MacBook Neo, A18 Pro, 8 GB, 1408×794, mains power and shared GPU lock.
These existing pairs put a bound on the gain from an extra cache, not a
new performance promise. The audit floor is the larger of 15 ms and 10%.

| Action | Effect on / off | Conditions |
| --- | --- | --- |
| Exposure first feedback with B&W mix, Fit | 32.9 / 32.6 ms (24 MP); 35.3 / 33.4 ms (50 MP) | Five interleaved samples, Direct, at `29b3f93a`. Turning off the whole effect saves at most 1.9 ms in these cases. No separate guide cache. |
| Contrast first feedback with B&W mix, Fit | 33.1 / 34.0 ms (24 MP); 35.7 / 34.9 ms (50 MP) | Same audit. This does not cover native or stacked HSL. |
| Whole tiled render with stock plus low-radius Halation | 30 / 28 ms | Earlier matched 2.26 MP production probe, Mist and Grain off. The same probe with Mist on took 3.11–3.18 s vs about 3.10 s with Halation off. Leave that work uncached. |
| Clarity-only GPU-fenced preview, Direct | 68.6 → 38.8 ms | Five interleaved pairs on the 3072px synthetic test pattern, cold Clarity coverage on each sample. Old band demand forced in the same renderer. Preview RGB bytes identical. Excludes pointer scheduling. |
| Clarity-only GPU-fenced preview, Tiled | 114.7 → 69.4 ms | Same test, 512px tiles. Measures the render through GPU completion, not the full drag gesture. |

## November 28, 2026 — Fast Film Grain, isolated GPU work

MacBook Neo, A18 Pro / 8 GB, 1408×794, shared GPU lock. The production Grain
functions from `aee3d656` and `91a06728` ran as isolated HDR renders on the
same tone-mapped RAW inputs (35 mm, Size 50, Amount 28, Chroma 40, Colour
Negative). Five warmed, alternating GPU timestamp samples, with the
corresponding no-Grain draw subtracted. Fit uses the full processing raster.
100% uses the central 1024×1024 native-pixel tile, with each photo's full frame
size and its real tile origin. This times Grain work, not the full action to
visible picture. The later silver-shadow calibration does not change Colour
Negative. Values are milliseconds, median (range).

| Photo | Fit, old → new | 100% tile, old → new |
| --- | --- | --- |
| IMG_7723.CR3 (24 MP, Fit 1283×856) | 483.59 (481.49–494.86) → 6.68 (6.62–6.75) | 23.40 (23.33–23.40) → 2.10 (2.10–2.16) |
| DSC00636.ARW (50 MP, Fit 1283×857) | 509.15 (489.23–514.52) → 6.68 (6.62–6.95) | 21.95 (21.89–22.02) → 2.10 (2.10–2.16) |

Both Fit measurements are below the 25 ms Grain budget. Raw timestamps:
`codebase/output/f1-grain/gpu.json`.

## November 28, 2026 — Fast Film Grain, native CPU export

MacBook Neo, A18 Pro / 8 GB, shared run lock. Native SDR PNG from already
developed Canon and Sony RAWs with Portra 400 and Grain Amount 28, Size 50,
Chroma 40, 35 mm, and no Mist. Two matched runs per field, alternating
order. The candidate differs from base `aee3d656` only in Film Grain field
(`d0f1e21c`). Decode is outside the export wait. The Grain stage includes
the stock work that consumes its density. Values are seconds, median
(range). The larger Canon candidate spread makes the precise gain there
less certain, but the ranges do not overlap.

| Photo | Entire export, old → new | Grain and stock stage, old → new |
| --- | --- | --- |
| IMG_7723.CR3, 24 MP | 45.97 (45.47–46.48) → 29.54 (25.77–33.31) | 42.59 (42.06–43.12) → 25.21 (22.48–27.94) |
| DSC00636.ARW, 50 MP | 86.84 (86.52–87.16) → 53.51 (53.38–53.64) | 77.14 (76.71–77.56) → 43.76 (43.66–43.87) |

Raw timings: `codebase/output/f1-grain/cpu-export.json`.

## November 28, 2026 — Film Mist cache-miss benchmark (F2)

MacBook Neo, Apple A18 Pro, 8 GB, 1408×794 at 2×, shared GPU lock.
HDR Grade Exposure drags on real RAWs with Portra 400, Black Pro-Mist
(strength 0.3, size 1, 35 mm), Halation and Scan enabled, Grain off to
isolate Mist. Values are GPU milliseconds from the weight pass through the
last blur pass, with one untraced warmup, three traced drags and cache hits
excluded. At 100%, each sample sums the native viewport tiles' Mist time,
excluding the separate reduced continuity picture. Values are medians and
ranges, not the whole wait the user sees.

| Black Pro-Mist cache miss | Old 27 lobes, `aee3d656` | Eight lobes with symmetric taps, `e8c183db` |
| --- | ---: | ---: |
| IMG_7723.CR3, 24 MP Fit | 105.15 (98.37–111.94) | 19.01 (18.81–27.20) |
| DSC00636.ARW, 50 MP Fit | 85.92 (80.28–90.77) | 16.25 (16.12–24.77) |
| IMG_7723.CR3, 100%, 24 native tiles | 266.90 (239.34–278.27) | 80.81 (74.91–87.36) |
| DSC00636.ARW, 100%, 21 native tiles | 297.27 (267.78–310.18) | 82.51 (76.81–86.77) |

Both Fit medians are below 25 ms. Each Canon drag's first miss was 25.95–27.20
ms, while all 19 later Canon misses were 18.81–19.40 ms. The Sony's first misses
were 23.46–24.77 ms. Before symmetric weight reuse, the eight-lobe Canon trial
at `7e689ff3` was 24.77 ms median (23.53–32.77). The timing does not qualify
the whole Film stack's first presentation or settle, which also includes Grain.

On the same Neo, forced-CPU native SDR JPEG export (quality 90, decoded source,
same Film recipe, Grain off). Three interleaved samples per version measured
with the shared lock, changing only the Mist kernel from `aee3d656` to
`7e689ff3`. Times in seconds are medians (ranges).

| Photo | Whole export before → after | Mist stage before → after |
| --- | ---: | ---: |
| IMG_7723.CR3, 24 MP | 21.21 (20.93–27.14) → 19.69 (17.64–22.11) | 5.41 (5.01–7.48) → 4.96 (4.84–5.81) |
| DSC00636.ARW, 50 MP | 39.94 (39.72–42.08) → 41.18 (39.70–41.54) | 10.64 (10.40–13.84) → 10.59 (10.23–11.07) |

The 24 MP export median was 7.2% shorter and the 50 MP median was 3.1% longer.
The ranges overlap at both sizes, so this does not establish a reliable CPU
export speedup. Full-size CPU convolution retains the same bounded FFT blocks.

## November 28, 2026 — Mac Library viewport check after EXIF startup fix

MacBook Neo, 1408×794, shared GPU lock, plain Electron, 90-second frozen
`library-mixed-v1` viewport check at `3bfa3ec7`. All nine eligible viewport
photos appeared, with the first at 0.5 s. The check failed its unchanged
250 ms drawing limit with one 434 ms frame gap. Only selected and visible
metadata was requested, and both reads completed before that gap. This run
did not start the parallel EXIF pool. No speed comparison is claimed.
Evidence: `codebase/output/quick-library-check/sem-fix/report.json`.

## November 28, 2026 — Grade audit first presented GPU frame

MacBook Neo, A18 Pro, 8 GB, 1408×794 at 2×, mains power, shared GPU lock.
HDR Fit on IMG_7723.CR3, three measured samples after one warmup, app
`a361c44a` with the new audit clock. Values are medians with
sample ranges in parentheses. This is a measurement change, not an app
speedup.

| Action | First GPU-fenced presentation | Still-current feedback |
| --- | ---: | ---: |
| Bands value drag | 30.7 ms (19.7–33.6) | 48.9 ms (45.8–149.5) |
| Exposure drag with Film on | 169.1 ms (167.7–184.3) | 1,179.3 ms (1,067.5–1,603.1) |

The Bands check expected a median within 30 ms of the earlier ~50 ms
animation-frame observation to allow for frame scheduling. The earlier
diagnostic actually recorded fences at 25–35 ms and the following
animation-frame checks at 40–49 ms, consistent with the new clock ending
at the fence.

## November 28, 2026 — Mac Grade module audit, before and after the cleanup sprint

MacBook Neo, A18 Pro, 8 GB, 1408×794, mains power, GPU lock, nothing else running.
Driver `tests/performance/grade-module-impact.js` (five samples, two warmups). Baseline at
`cd664192`. After: Fit at `a6df0067`, Denoise re-check and 100% at `f68540d5`. Typical photo
is IMG_7723.CR3 (24 MP); large is DSC00636.ARW (50 MP). Medians. "First" means the first
picture still current at the next frame (see the measurement note in
`docs/technical/audits/2026-11-28-mac-after/README.md`). Data:
`docs/technical/audits/2026-11-28-mac/` and `docs/technical/audits/2026-11-28-mac-after/`.

| Action | Before | After | Conditions |
| --- | --- | --- | --- |
| Exposure drag with Film on, typical Fit | first 3.09 s, settle 1.32 s | first 1.00 s, settle 0.76 s | Portra 400, Black Pro-Mist, Halation, Grain. Film off: first 0.05 s. Still about 1 s over Steve's 100–200 ms aim; see the Film research in the sprint brief. |
| Exposure drag with Film on, large Fit | first 1.89 s, settle 0.92 s | first 1.45 s, settle 0.78 s | Same recipe |
| Film own sliders, typical Fit | settle 0.63–0.65 s | settle 0.55–0.60 s | Look strength, Lens, Halation, Grain, Print contrast |
| Exposure drag with Highlight Compression (Peak Fit Maximum), typical / large Fit | settle 0.39 / 0.44 s | settle 0.30 / 0.32 s | O4 |
| Denoise back on, typical Fit | 0.05 s | 0.06 s | The O2-1 memory fix made this 3.2 s (Micro Grain 7.1 s) at `a6df0067`; `f68540d5` keeps the bypassed picture |
| Highest memory during the 100% large run | 4.34 GB footprint, 3.14 GB GPU process | 3.63 GB footprint, 1.77 GB GPU process | Denoise, Film, Detail, Local and Geometry at 100%. Before, it exceeded the 4,000 MB Mac ceiling |
| Micro Grain on at 100%, large | settle 7.95 s | settle 1.34 s | |
| Clean Grain Amount drag at 100%, large | settle 0.71 s | settle 0.17 s | |
| Exposure drag with Film on at 100%, large | first 7.24 s, settle 4.80 s | first 4.58 s, settle 1.90 s | |
| Unchanged RAW Apply, Sony _DSC7970.ARW 42 MP | 5.57 s | 0.33 s | O3; changed RAW controls still do the full work |
| Black Pro-Mist GPU time, quick lens fixture 1520 px HDR / SDR | 2.59 / 1.81 s | 0.78 / 0.59 s | O1, pixel-identical |

### November 29 audit driver verification

MacBook Neo, A18 Pro, 8 GB, 1408×794, 2× DPR, mains power, shared GPU lock,
tooling at `a73be6ef`. Typical Canon IMG_7723.CR3, two samples and one warmup
per state. This verifies control placement and evidence collection, not an
app speed change. At 100%, the native Local exposure drag settled in 75–80 ms
and the selected Heal resize and Apply in 1309–1372 ms. Both retained distinct
ON/OFF pictures. At Fit the HDR Highlight Compression cap measured
599.999832 nits ON versus 3547.84 nits OFF, and the Start drag moved from
200 to 300 nits without changing the 600-nit target.
The focused Film rerun at `6f6b0b87` hit the Halation Amount slider at the
stock-relative upper stop. Both samples moved its UI value from 200 to 164
and settled in 16–35 ms. The typical Fit checks and the archived large Fit
checks in `2026-11-28-mac` used matching recipe hashes and returned distinct
ON/OFF pictures for all affected modules. Lens and RAW Highlight
Reconstruction use their dedicated RAW fixtures in both runs.

## November 29, 2026 — Mac Grade RAW settings, paired HDR Fit rebuilds

MacBook Neo, A18 Pro, 8 GB, 1408×794, shared GPU lock. Baseline has
the approved RAW fixes through `87b1f964`, before the three performance
changes. Candidate is `c9c81152` with bounded parallel signed Bayer
development, the Lensfun checkpoint and the unclipped RAW fast path.
One warmup and four alternating changes per photo. The wait includes the
source replacement and GPU completion of the new exact Grade picture.
Seconds shown as median (range). The noise allowance was 10%,
since the two app runs shared the Mac with other audit workers.

| RAW setting | Before | After |
| --- | ---: | ---: |
| Even Out Specks, 24 MP Canon IMG_7723.CR3 | 3.64 (3.49–4.09) | 2.44 (2.23–2.45) |
| Even Out Specks, 50 MP Sony DSC00636.ARW | 6.69 (6.40–7.41) | 5.12 (5.09–5.34) |
| Repeat Lensfun distortion, 42 MP Sony _DSC7970.ARW | 5.04 (5.03–5.09) | 2.07 (1.94–2.46) |
| Opposed Color clipping threshold, Canon IMG_3129.CR2 | 5.30 (4.77–5.58) | 4.54 (4.26–4.97) |

The Lensfun result is for repeat changes after the first change builds the
checkpoint. All 20 matching settings, including the warmups, produced
identical SHA-256 hashes of the developed 960 px RGBA32F HDR proxy. The clipped
Canon improvement is the least certain: its ranges overlap, unlike the other
three. In isolation on the unclipped 50 MP Sony, the clipping precheck reduced
the stage from 159–166 ms to 18–20 ms and removed about 250 MB of transient
arrays. The exact cleanup sensor hash took 45–54 ms on the same photo and
stays in place, since it is less than 2% of the measured whole wait.

## November 28, 2026 — Mac Library fallback for a source too large for the GPU

MacBook Neo, A18 Pro, 8 GB, 1408×794, v0.9.4 plus the change in this commit.
Separate fresh plain-Electron profiles under the GPU lock, installed app
closed, existing 4 GB app setting and system reserve. The same verified
DSC04375.ARW and saved grade as in the preceding diagnosis were used, with
only the repairs removed in the disposable control. One diagnostic observation
per route, not a general thumbnail speed comparison.

| Action | Grid request to presented thumbnail | Result |
| --- | --- | --- |
| DSC04375 with the seven saved repairs | 6.35 s, previously not pictured in 27 s | One terminal GPU refusal, no GPU development or retry, then a fresh CPU grant with no admission wait. The source ran for 5.95 s and logged replay of all seven repairs. App tree peaked at 1.83 GB, minimum system availability was 3.61 GB, and the quick check passed. |
| DSC04375 control with no repairs | 1.48 s | GPU development as before, no fallback. The app drew the thumbnail, but independent system availability briefly reached 1.08 GB and the harness failed the unchanged system-reserve check, as in the pre-change control. |

No changes to original RAWs, grades, the 2 GB system reserve, app/GPU budgets,
estimates or repair algorithms. Full fast checks completed with no failures
(Node 1,583 passed, one skipped. Python 5,147 passed in the parallel phase,
47 passed in the serial phase, 126 skipped and one existing expected failure
passed). Evidence is in
`codebase/output/quick-library-check/mac-gpu-capacity-{repair,control}-verify/`
(`backend.log`, `memory.jsonl` and `report.json`) and
`codebase/output/thumb-admission-verification/` (`real-app-summary.json` and
the fast test logs).

## November 28, 2026 — Mac Library thumbnail reservation, paired repair test

MacBook Neo, A18 Pro, 8 GB, 1408×794, v0.9.4 app code at `2bf59b84`
(only documentation since release). One curated DSC04375.ARW in a fresh grid
and disposable profile per run, installed app closed, GPU lock held. The
control kept the same grade apart from emptying the disposable repair list.
Independent physical-footprint census at ~0.25 s measures increments within
each run, not exact allocations or a safe replacement budget.

| Recipe | Grid request to picture | Memory |
| --- | --- | --- |
| Original seven saved repairs | Not shown in 27 s, never admitted; cancelled at 27.09 s | 2.405 GB job estimate plus 2 GB system reserve versus 4.04–4.29 GB available after the folder opened. The census never saw the repair work run. No system-reserve breach. |
| Same grade without repairs | 1.43 s, no queue; admitted source work 1.04 s | 1.724 GB job estimate versus 1.410 GB sampled app-footprint increase (0.692 → 2.102 GB), and GPU job peak 1.211 GB versus its 1.424 GB GPU lease. The picture passed coverage, but the harness observed available RAM below the unchanged 2 GB reserve after admission. |

A saved repair uses the 48-byte/photosite complex GPU reservation, compared
with 32 for this same source without repairs. The 0.681 GB increase comes
entirely from that rule, not file size. Replaying the production scheduler
with the observed grants, 4.29 GB available reproduces `system reserve` for
the repaired job. An idle synthetic 4.50 GB supply clears system admission
but still gives `GPU memory`: the job's 2.110 GB GPU requirement plus 93.3 MB
of draw headroom exceeds the observed 2 GiB GPU budget by 55.8 MB, even with
zero external GPU work. The no-repair request admits with the same settings.
This is a scheduler result, not a measurement of repaired GPU allocations.
No reserve, budget, admission policy, app code or original photo/grade changed.
Focused scheduler tests: 52 passed. Evidence: `codebase/output/quick-library-check/mac-thumb-reservation-{repair,plain}-1128/`
(`backend.log`, `memory.jsonl`, `report.json` and `repair`'s `scheduler-replay.json`).

## November 28, 2026 — Mac Library memory capture with other apps open

MacBook Neo, A18 Pro, 8 GB, 1408×794, 4 GB default app ceiling, v0.9.4 code
with parent `0e9f63c4` (documentation only since the release). Two fresh plain
Electron profiles, each under the shared GPU lock, with the installed app closed.
T3 Code, Safari and Notes left open. Read-only curated RAWs reused by hard link,
with disposable copies of their grades. Independent app census and macOS
pressure/availability sampled every ~0.25 s, other app footprints once a second.

| Action | Screen wait | Admission and memory |
| --- | --- | --- |
| Show `_DSC7970.ARW` alone | 3.15 s grid request to display | No queue, 2.75 s admitted work. macOS was normal at admission (3.95 GB available) and changed to warning near the end of development. |
| Open a cold three-RAW grid | DSC00264: 1.53 s; _DSC7970: 26.24 s; DSC04375 not shown in 45 s | DSC00264 started immediately. _DSC7970 queued 23.51 s and ran for 2.42 s. macOS was at warning for 88 of 93 samples during that wait (median reported availability 2.25 GB). It returned to normal near admission (4.04 GB). DSC04375 stayed behind the system reserve until the scenario stopped its request at 45.03 s. |

The batch began at normal pressure and switched to warning 1.11 s after the
folder opened. HDRF's observed process-tree peak was 2.15 GB, below its 4 GB
ceiling. The other measured footprints stayed steady through the delayed
picture: T3 Code and its non-test children 1.26–1.29 GB, Safari's own processes
0.21 GB, Notes 0.04 GB, and WebKit services 0.89 GB (not attributed to a single
app). The 1.72 GB source estimate needs at least 3.72 GB before other outstanding
reservations. DSC04375's 2.41 GB estimate needs at least 4.41 GB, more than was
observed even at normal pressure. When macOS reports warning, HDRF switches
from normal-pressure pageable headroom to the conservative Mach reading. The
jump between those readings is not a direct change in the number of free bytes.

Both harnesses observed available memory below the 2 GB reserve and failed that
check. Batch coverage was 2/3, with no visibility failure. This reproduces real
system pressure and app-side admission, not a GPU stall or a measured spike in
another app. The batch is not a controlled reproduction of the earlier 42 s
installed wait. No artificial load, code or policy change. Evidence is in
`codebase/output/quick-library-check/mac-thumbnail-stall-{single,batch}-1128/`
(`backend.log`, `memory.jsonl`, `system-memory.jsonl`, `report.json`). The single
run's per-app footprint grouping was not used because it included test children.

## November 28, 2026 — v0.9.4 installed Mac Library log review

One live session of the installed `v0.9.4` (`3d585bee`) on the MacBook Neo,
A18 Pro, 8 GB unified memory, 4 GB app ceiling. Local time 10:17–10:21.
Times are from existing desktop/backend logs, not a controlled benchmark.

| Action | Observed time | Conditions |
| --- | --- | --- |
| Open noisy photos, show a camera preview and then the eight fresh grid thumbnails | First camera preview 0.50 s after folder click; finished thumbnails 19.26–42.35 s from their grid requests | Source queue 16.63–38.89 s, admitted preparation/development and handoff 0.80–2.90 s. For DSC05293 and _DSC7970, the queue took 34.64 of 38.15 s and 38.89 of 42.35 s respectively. Both were held by the existing 2 GB system reserve and finished on the GPU route. |
| Open HDR Test Images and show uncached grid thumbnails | 6.40–16.00 s on initial visit; 1.17–2.66 s for two previously cancelled RAW requests and 18.64 s for DSC01287.exr on return | The EXR queued for 16.78 s on the system reserve and ran for 1.63 s, after startup upkeep had already finished. Two prior slow RAWs (DSC01204 and DSC01244) restored their finished thumbnails in 0.11 s on return. |

All 16 fresh grid thumbnails in this trace completed on the GPU route, with
no CPU fallback. Two float TIFFs had no embedded JPEG stand-in. Finished
thumbnail cache keys changed from v3 to v7 between `v0.9.3` and `v0.9.4`,
requiring regeneration on first use after upgrade. That increases the number
of jobs needing memory, but reopening does not bypass the reserve for pictures
still missing from the cache. The observed limit is admission before source
development, not a stalled GPU. The historical grant records do not identify
what held system memory at admission. No app, cache, or memory policy changed.

## November 28, 2026 — v0.9.4 Mac release rechecks

MacBook Neo, A18 Pro, 8 GB, at 1408×794. Standalone Electron runs under the shared GPU lock.

| Check | Result | Conditions |
| --- | --- | --- |
| Library live tiles, Export closed / open | 17.766 / 17.920 s per photo (+0.87%), within the unchanged 5% allowance | Parent `8dfdeb5f` plus test fixture correction. DSC00264 and DSC04375 use bounded CPU strips at the unchanged 4 GB default, DSC00512 uses GPU. One warmup plus three closed and three open native exports. No progress redraws. `library-export-live-tiles.log`. |
| Overlay backlog | 42.7 s complete | Parent `7472bfba`. Required 30 s drag alone exceeds the old 30 s runner deadline; the existing growth guard and recovery pass. |
| Library precision sources | 57.3 s complete | Parent `7472bfba`. 640/2560 source pairs, preemption/re-admission and Grade pixel comparisons. EXR CPU/GPU median preparation 7.92/3.42 s, float TIFF 0.367/0.109 s. |
| Denoise measurement | 57.6–63.8 s complete | Parent `7472bfba` and final Denoise code `3696dc16`. Remaining corpus without the retired EXR, then 42 MP Grade. 676–696 ms CPU model / 136–140 ms GPU model including transport (66 ms GPU compute). |
| DSC00950 100% preview against pre-encode export | 171.59 s for both lanes and all six viewports | Parent `84fd0991` plus mounted detail capture correction. Native-relinked protected project, unchanged pixel and mask gates, exact GPU editing and offline CPU export reference. |
| Library rendition matrix | 30.30 s after TIFF measurement correction | Parent `231d7369` plus reduced TIFF float32 noise inputs. BT.709 HDR p99.9 3.261 before and 0.170 after, with the 3.0 limit unchanged. |

## November 29: SDR Match with Clean Grain (Windows PC)

| Action | Before | After | Conditions |
| --- | ---: | ---: | --- |
| CPU materialization with Clean Grain | 9.27 s median | 8.56 s median | Windows PC, same 384 x 256 IMG_3129 proxy and Detail/local grade, three alternating-order pairs vs cae17066, excluding file open and UI. 175 trials each, 34 fewer full creative renders. Recipe, status and quality scores identical. |
| Match to exact SDR picture, Clean Grain off | Not paired | 4.48 s | Windows PC Electron, same IMG_3129 test copy, lighter HDR grade, 2560 x 1440, cold Match proxy. 175 GPU candidates, 4.12 s request including 27 ms CPU certification. |
| Match to exact SDR picture, Clean Grain on | Not paired | 7.60 s | Same Electron session with Clean Grain enabled, lighter grade and warm proxy. 5.46 s request including 61 ms in Denoise. The GPU cannot read the filtered Match proxy, so candidates stayed on the CPU. |
| Whole SDR Match on the DSC05622 saved grade | 2.38 s | 1.54 s | Same Windows PC and in-process warmed 384 x 256 proxy, Clean Grain enabled, Film off. Before is 4708e347. No file open or UI. 125 candidates in both. |
| Whole SDR Match, same photo with Film enabled | 10.82 s | 6.24 s | As above with saved Portra stock enabled. 125 candidates in both. |
| Whole SDR Match, same photo with Film and HDR contrast +0.12 | 14.24 s | 8.65 s | 144 candidates in both. Identical recipes, quality and status for all three CPU rows. |
| Exact repeat on the DSC05622 saved grade | 2.38 s | 0.15 s | Same Windows PC and warmed proxy. Reuses a previous CPU recipe only when source, target and grade inputs are exact. Runs a fresh CPU render and quality checks, with no candidate search on a hit. |

## November 27: Brighter SDR Match target (PC)

Match click to exact SDR presentation, or to refusal, in disposable Electron at
2560 x 1440 under the shared GPU lock. Prior target at `400eb1e4`; brighter
target at `4b6d2a2a`. One timed attempt per saved grade and target, excluding
project open. Nine photo copies, including the current _DSC7970.ARW grade.

| Action | Prior target | Brighter target | Conditions |
| --- | ---: | ---: | --- |
| Match SDR, click to settled picture | 4.92-10.69 s GPU (8 photos), 27.51 s CPU (one candidate timeout) | 4.56-7.12 s GPU (6 photos) | All successful GPU fits were certified on CPU. |
| Match SDR, click to refusal | None | 37.24-47.47 s (3 photos) | GPU attempt followed by CPU fallback; the unchanged safety gates refused both fits. |

The new target does not meet the nine-photo qualification. The flower
(DSC09738), beach (PC290598) and reported _DSC7970 photo were refused, and
some successful fits exceeded the body colour-error limit. The paired
pictures, brightness, colour errors and settings replace the earlier local
review at `codebase/output/review/sdr-match-tone-fit/index.html`.

## November 27: Windows shared-curves qualification

Single diagnostic runs on Steve's PC with disposable Electron at 2560×1440
under the shared GPU lock. Tested code at `aab6d698`. These are test-case
timings and not an app-wide latency comparison.

| Action | Time | Conditions |
| --- | ---: | --- |
| Whole Match request with copied HDR Red curve | 2.86 s | Synthetic HDR headroom fixture, 170 GPU candidates and CPU certification. The run completed as Needs review at the existing gates. |
| Export request with active HDR Luma and Red curves | 35.59 s GPU / 40.79 s forced CPU | Saved DSC04375 grade, JPEG Ultra HDR at 4,000 pixels, 1,000-nit target. Export, full-size Proof and decoded verification together took 66.22 / 87.05 s. Both decoded at 999.09 nits, and each Proof was byte-identical to its route's export. |
| Mixed Library viewport after picture-cache version bump | 90 s smoke | All 30 eligible viewport photos pictured. First, tenth and twentieth pictures at 1.1, 1.6 and 22.0 s, on the frozen v1 fixture. No release speed comparison. |

## November 27: HSL live selection check (PC)

On Windows PC at 2560x1440, a fresh Electron profile with the GPU lock and a
disposable saved grade of _DSC7970.ARW (Clean Grain and Film Look) showed a
changed selection overlay about 0.93 s after the start of a six-step wheel
drag, before pointer-up. The detailed overlay replaced it on release.
One real-app behaviour check on the Compare/HSL fix checkout, with the fast
Python suite also running. This is not a warm frame-rate benchmark or a new
performance tolerance.

## November 27 ? Windows SDR Match picture fit

Compare button click to the exact SDR presentation (or refusal), with the
saved grade already open, in disposable Electron at 2560?1440 under the shared
GPU lock. Baseline `ff49cb97`, picture fit `2d1251ef`. Use the existing 10%
Grade timing tolerance,
since it leaves room for ordinary PC run-to-run variation. The reference photos
are the eight PC-only copies named in the [brief](briefs/sdr-match-tone-fit-2026-11-27.md).

| Action | Before | Picture fit | Conditions |
| --- | ---: | ---: | --- |
| Match SDR, click to settled picture | 6.70?34.17 s for seven successful matches; flower refused at 55.72 s | 4.60?6.90 s, all eight committed | One timed trial per saved grade and version, PC WebGPU, source already open. All eight new fits used GPU candidates and CPU certification. |

The seven previously successful photos were all faster. The median for those
same seven photos fell from 18.56 s to 5.73 s. The flower and black-and-white
photo now both report matched at the unchanged gates. Per-photo timings,
settings, perceptual measurements and images are in the local review at
`codebase/output/review/sdr-match-tone-fit/index.html`.


## November 27: release-driver speed work blocked on PC

HSL delivery now has a `--all` mode: one neutral case, the global edit, then
reset global HSL and test the local hue mask alone. Release registration uses
`args: ["--all"]` without the old `--local` follow-up. All original
full-resolution renderer, HDR ceiling, Proof-byte and added-difference gates
remain. This removes one duplicate neutral GPU/CPU export+Proof pair and one
app launch; no measured speed claim is available yet.

| Attempt | PC observation | Conditions |
| --- | --- | --- |
| HSL standalone global baseline | 25.70 s, failed before driver start | Electron target closed during initial page load. |
| HSL standalone local baseline / startup retry | 186.71 s, failed before driver start | 180 s startup timeout; no launch process handle. |
| RAW Single baseline | 44.83 s, failed before reference comparison | First RAW GPU development rejected an invalid finite-half-float sample (1.31e21), consistent with this PC's known faulty VRAM. No profile was produced. Driver unchanged. |

Windows PC, 2560x1440, shared GPU run lock; direct release-equivalent Electron
launchers, per Agent01's instruction because other workers were editing the
shared checkout. Baseline HSL invocations retained their original standalone
behavior while `362673ec` added combined mode. Whole launcher times exclude
lock queueing. Evidence: `codebase/output/test-driver-speed/before.json` and
adjacent `*-before.log`. No valid before/after comparison, after GPU run or
next-driver work; stop after the startup retry. Four behavioral HSL driver
tests pass at `8f658a27`, including local gate failure and standalone modes.
Further real-app validation is required before treating combined mode as
qualified. Output remains 36.7 GB (100 GB limit).

## November 27: Neutral extreme scanner saturation qualification (PC)

| Action | Result | Conditions |
| --- | --- | --- |
| Film parity release driver with exposure and UI follow-ups | 408.736 s; STOPPED on final UI Electron startup/shutdown verification. Main matrix and 72 exposures passed; not a complete-driver speed comparison. | Windows PC / NVIDIA Lovelace / 2560x1440, exclusive GPU wrapper, d487a8a9. Startup timeout also reproduced without concurrent Python tests. Evidence: codebase/output/release-checks/2026-11-27T05-44-22-681Z-43634390507ec9a031f1/. Prior attempt: EPERM replacing progress file, then startup timeout. |
| Required Node/Python checks | Node 66.881 s (1,549 passed / 1 skipped); Python 914.41 s (5,245 passed / 56 skipped, including 48 serial checks). | Same Windows PC, d487a8a9 change set. Python wrapper was redirected through PowerShell, which reports native stderr as an error despite both pytest phases passing; no assertions failed. Logs: codebase/output/film-neutral-{node,python}.log. No app-speed claim. |

## November 27: Film stock parity driver transport (PC)

| Action | Observation | Conditions |
| --- | --- | --- |
| Complete Film stock parity release driver, including exposure and UI follow-ups | 212.596 s, completed; 1 known failure, 0 new, 0 unfinished. Earlier d7da33c1 attempt hit its 900 s deadline during exposure; retry/cap left the 1804.206 s selection unfinished. | Windows PC / NVIDIA Lovelace / 2560x1440 machine window, exclusive shared GPU lock, 8ba7be54. The driver's byte comparison remains 1200x800. Exact in-renderer histogram replaces millions of CDP values and sorted copies; no app speed claim or deadline change. Different completion states prevent a full-run speed ratio. Evidence: codebase/output/release-checks/2026-11-27T05-13-07-686Z-90e04d6b10d96bf309ff/. |

## November 27: CPU Library progress and native band sampling (PC)

| Action | Before | After | Conditions |
| --- | --- | --- | --- |
| 50 MP DSC00636.ARW CPU scene preparation, 640 with shared 2560 companion | 56.4 s | 26.1 s (54% less wait) | Windows PC, 12 logical CPUs / 64 GB, curated read-only RAW, fresh disposable Library cache, cProfile, shared GPU lock; open user app retained. Baseline d5a76c0c versus this change. Intermediate native horizontal reduction alone: 51.3 s, including 31.6 s in NumPy planar lens sampling; native sampling removes that bottleneck. No full-resolution, lens, highlight, cleanup or measurement work skipped. Single samples establish the large gain, not a narrow timing guarantee. |
| Frozen mixed Library viewport | 26/30 at 90 s; helper restarted three times, then stopped | 30/30; all viewport photos pictured by 79.1 s, zero helper restarts | Same PC/2560x1440/frozen v1/plain Electron/shared GPU lock, faulty VRAM exercising four real CPU recoveries, user app retained. Own suites finished before final run. First/ten/twenty pictures 0.9/1.4/22.2 s. Final `codebase/output/quick-library-check/cpu-library-partition/report.json`, base 6c734ec0 plus this change. Earlier timeout/native-sampling-only run reached 28/30: queued recovery memory reservations serialized behind one worker; sharing the existing CPU foreground partition cleared them. |
| Library drawing / whole-app peak | Longest reported frame gap 91 ms, main-thread block 106 ms; peak 5.688 GB | No recorded long frame gaps, longest main-thread block 55 ms, peak 5.804 GB (+2.0%) | Same final run and transport-recovery-final baseline. Existing drawing and memory guards pass without relaxed limits; this is faulty-card fallback qualification, not a healthy-GPU performance benchmark. Memory peak includes concurrently active admitted CPU recovery jobs. |


## November 27: GPU transport recovery investigation (PC)

| Action | Observation | Conditions |
| --- | --- | --- |
| Mixed Library viewport, original rejection reproduced | 28/30 in 90 s; same DSC00264.ARW / DSC01226.ARW transport errors as Film qualification. First/ten/twenty: 1.0/1.5/21.2 s. | Windows PC, 2560x1440, frozen v1 verified by hash, shared GPU lock, plain Electron, 8a488025 before this fix. `codebase/output/quick-library-check/transport-investigation/report.json`. |
| Mixed Library viewport, early validation + fair CPU recovery | Still incomplete: 26/30 in 90 s; first/ten/twenty 0.9/1.6/21.5 s; peak 5.67 GB. Existing memory/drawing limits pass. Four corrupt RAW developments reach CPU recovery, then hit the existing decoder deadline and exhaust helper restarts. | Same PC/fixture/lock; own CPU suites finished before launch; commit containing this note. No tolerance or deadline changed. `codebase/output/quick-library-check/transport-recovery-final/report.json` and `backend.log`. Not a speed qualification or a successful Library smoke. |
| RAW decoder before/after TIFF correctness diagnostic | Both full 42 MP RGB arrays byte-identical, finite; DSC00264 peak 1.6372, DSC01226 peak 2.8520. Individual CPU decode events 11.6-17.1 s, not a performance comparison. | Loader from d7443be9 parent versus current loader, identical current dependencies/default RAW settings; reused read-only v1 run photos. Early GPU check/CPU tests overlapped part of this correctness diagnostic. |
| Full Python correctness run | Parallel: 5190 passed, 56 skipped in 860.51 s; serial: 46 passed in 62.76 s; runner wall 933.07 s. | Current PC, four bounded workers; early RAW correctness diagnostic/app run overlapped first part. Do not compare speed against the isolated baseline below. Two added scheduler tests passed separately with the 61-case focused scheduler suite. `codebase/output/transport-investigation-python.log`. |

## November 27: Film Look qualification Library smoke (PC)

| Action | Observation | Date / commit | Conditions |
| --- | --- | --- | --- |
| Mixed Library viewport, Film Look qualification | Incomplete: 28/30 expected viewport photos in 90 s. First/ten/twenty pictures 1.2/1.7/24.0 s; longest picture gap 16.7 s. No speed comparison or improvement claim. | 2026-11-27, commit containing this note | Windows PC, 2560x1440, plain Electron, shared GPU lock, frozen library-mixed-v1. Full Python run completed before launch. DSC00264.ARW and DSC01226.ARW rejected by GPU RAW finite-half-float transport; no Film-stage error. Memory limits pass, external app peak 2.739 GB. Evidence: `codebase/output/quick-library-check/film-library-final/report.json`. |

## November 26-27: bounded parallel Python tests (PC)

| Action | Serial baseline | Parallel runner | Conditions |
| --- | --- | --- | --- |
| Full Python suite, 5,088 collected cases | 949.56 s (15m 50s) | 604.66 / 588.89 s (10m 05s / 9m 49s), 36-38% less wall time | Windows PC, nominal 64 GB RAM, 12 logical CPUs; CPU-only. Four xdist workers followed by 45 serial process/deadline cases. Each full run: 5,032 passed / 56 skipped. `194d01c9` + this tooling change; baseline after token-contract repairs. Whole runner time includes both phases, collection and startup. Original pixel/data fixtures and all deadlines/tolerances retained; no cases removed. [Logs and counters](../../codebase/output/test-speed-2026-11-27/results.json). |

## November 26: HSL resource-retirement correctness diagnostic (PC)

| Action | Observed | Conditions |
| --- | --- | --- |
| Shared HSL oracle range edit / edge edit | 3.7 / 3.6 ms | Windows PC, 2560x1440, isolated Electron profile, exclusive GPU lock; `dd9b8269` + `57439f70`. Single correctness run, not a user-action timing or before/after speed comparison. Existing driver timing guard unchanged. All 35 CPU/GPU cases and zero-seam/reuse checks pass after immediate post-submit buffer retirement. Evidence: `codebase/output/hsl-selection-engine/result.json`. |

## November 26 - Batch progress result lookup

| Action | Before | After | Conditions |
| --- | --- | --- | --- |
| Batch grid progress refresh JavaScript (DOM stand-ins, not compositor time) | 63.45-72.42 ms; median 66.90 ms | 4.11-8.84 ms; median 5.60 ms | Windows PC, Node 24, actual `renderGrid` extracted into the `batch-grid.test.js` harness; 2,000 photos / 4,000 results, rows retained, one warm-up per arm and nine alternating pairs. Before: `a5e46ad3`; after: same base with one result-grouping pass per refresh. 5% noise allowance. Badge precedence, active progress, selected state and row identity unchanged. No claim about end-to-end screen time. |

Local evidence links under `codebase/output/` refer to ignored measurement
artifacts. They may be absent on another device or after scratch cleanup;
the dated results below remain the record, not a promise those files ship.

## November 26 - Library/shell review visibility-limited check

| Action | Result | Conditions and evidence |
| --- | --- | --- |
| Plain-app Library viewport check | Invalid: renderer hidden/occluded, incomplete viewport coverage; timer probe 1161 ms against 250 ms limit. No qualified screen timing or before/after claim. | Windows PC, 2560x1440, shared GPU lock, 90-second default scenario, `f52c06cb` shared checkout including Library cancellation/refresh fixes and desktop close-save fix. Steve's app stayed open. `codebase/output/quick-library-check/library-shell-review/report.json`. Repeat only with the test window visible. |

## November 26 - FIFO GPU-lock fixture timing

The shared wrapper now admits new waiters in registration order. Disposable
subprocess/temporary-lock tests use 50 ms polling; production retains its
5-second wait interval. All 9 applicable tooling tests pass (2 platform skips).
With the same new FIFO coverage, reducing test-only polling took the group
from 27.23 s to 16.60 s and the three-waiter FIFO case from 17.40 s to 6.38 s.
Concurrent load varied (setup 1.57 s versus 5.87 s); these are observations,
not an app/GPU performance claim. Evidence: `codebase/output/test-infra-fifo-tests.txt`
and `codebase/output/test-infra-fifo-tests-after.txt`. No real GPU was used.

## November 26 - Python review timing and profile cleanup

One serial full run with `--durations=50` during concurrent edits: 1,391.36 s,
4,934 passed / 30 failed / 56 skipped. The lead reviewer's clean pre-review
baseline was 1,203 s, 4,962 passed / 56 skipped; this run is not an after-speed
comparison. Failures were in memory polling (1), HSL paste (1), Library paste
(22) and RAW cleanup state (6), forwarded to their reviewers.
The slowest calls were real batch/two-version encoding (37.54 s), the 5,000-file
cache accounting test (28.28 s), full-size Proof identity AVIF/JPEG/JXL
(23.79/22.79/14.31 s), and the 10,000-failure Library flood test (16.21 s).
Those input sizes and all real codec cases remain: reducing them would remove
the behavior or scale being tested. Capability discovery is already cached.
The lock-fixture polling improvement is measured separately above; the final
full-suite time remains for the lead reviewer after all concurrent work ends.
Evidence: `codebase/output/test-infra-durations-baseline.txt`.

That full run also exposed a Windows teardown error: a process-cached SQLite
ledger held the disposable profile open. Pytest now closes handles belonging
only to its own temporary profile before deleting it. A child-pytest regression
checks successful exit and actual directory removal (passed in the focused
run; `codebase/output/test-infra-profile-cleanup.txt`). Production is unchanged.

## November 26 - Test infrastructure (PC review)

Test-only changes on `integrate/pc-tests-review-2026-11-26`; app behavior and
GPU waits are unchanged. Single observations during concurrent review, with
5% treated as timing noise rather than a regression. From `codebase`,
`npm run test:release -- --plan` took 19.81 s before and 5.81 s after lazy
photo-path/project lookup and avoiding irrelevant history-log reads. The
selection grew from 123 to 124 drivers during other reviewers' work, so this
is not a controlled benchmark. The command launches no drivers.
The targeted runner checks took 68.47 s before (28 passing) and 41.56 s after
(30 passing, including the photo-path checks); process/Git tests dominate.
Evidence: `codebase/output/test-infra-release-plan-{before,after}.txt`,
`test-infra-runner-targeted.txt` and `test-infra-runner-after.txt` in the
same output directory. Python full-suite after-time is deferred until all
reviewers finish; no full-suite speedup is claimed here.

## November 26 - Native large export, GPU versus CPU on Windows

Windows 11 PC, Ryzen 5 7600 / RTX 4070 Ti, unpackaged Electron at 2560×1440,
`76f1cf12`, 8 GB diagnostic ceiling, one native HDR JPEG XL Q95/12-bit
Library export per arm. No Grade photo held. Time is batch start to finish,
including RAW development, encode, validation and finished-pixel capture.
Peak is sampled private commit for the test app tree, not dedicated VRAM.

| Source | CPU wait / peak | GPU wait / peak | Finished HDR agreement |
| --- | --- | --- | --- |
| DSC00636.ARW, 50.09 MP, default grade | 155.7 s / 5.857 GB | 177.3 s / 8.174 GB | Fail. Extreme finite samples in the GPU render made ΔE ITP non-finite. |
| DSC04375.ARW, 42.39 MP, saved grade | 157.4 s / 5.740 GB | 131.5 s / 7.536 GB | Pass. ΔE ITP mean 0.02246 / P99.9 0.06071. |

Single observations, not speed baselines. JXL encoding was 103–118 s per
arm. The initial 6 GB DSC00636 Ultra HDR JPEG probe selected bounded CPU
and stopped at the codec's 8192-pixel width limit (65.4 s, 3.921 GB).
[Settings, method and caveats](research/large-export-cpu-default.md).

## November 26 - PC repeated-delivery follow-up

Windows PC, 2560x1440, commit fef365cb (fix/overnight-report-followups), Steve's Electron
app still open on the shared GPU. gpu-delivery-repeat's post-change rounds took
80.2 s then 43.0 s, each including export, full-size Proof and two read-only
ceiling decodes. These are test-round times, not export-only speed measurements
or a before/after performance comparison. Both stayed on GPU and matched exactly.
Evidence: codebase/output/gpu-delivery-repeat/result.json.

## November 16: controlled draft-grain comparison and interactive stage costs

**The earlier slowdown is not reproduced consistently; its cause remains
unestablished. No grain, settled-picture, Proof or export change is made here.**
The one production cleanup removes temporary arrays/callbacks from CPU scope
analysis, preserving its arithmetic and complete numerical output.

### Parent versus `4e84549e`

Neo / A18 Pro / 8 GB / 1408×794 points, saved DSC01287 Ektar/grain/halation/
Tamron grade, Auto processing. Both arms use the same current diagnostic driver,
photo, sidecar, preferences and disposable Electron profile. A serves the exact
three changed production-file blobs from parent `e61a3a88`; B serves those from
`4e84549e`. Asset hashes and successful interceptions are recorded. No scope
cleanup was installed during this comparison. The GPU lock serializes all runs
against the other worker; no existing Electron was closed.

Seven complete pairs: A1 B1 B2 A2 A3 B3 B4 A4 B5 A5 A6 B6 B7 A7. Each arm
has 42 native Fit drags and seven repetitions of each zoom transition. The
diagnostic timing band was ±10% before measuring, not an acceptance waiver.
These medians count only accepted frames still current when GPU completion is
observed, followed by animation-frame callback; they are not submission times
or physical display scanout measurements.

| Measure | Parent A | Draft commit B | Median change |
| --- | ---: | ---: | ---: |
| Native Fit drag | 17.54 fps | 17.46 fps | −0.5% |
| Release to last current exact frame | 1.169 s | 1.192 s | +2.0% |
| Release through all idle/anchor/fence guards | 1.279 s | 1.306 s | +2.1% |
| 100%, first / final exact | .819 / 1.444 s | .819 / 1.437 s | −0.1% / −0.4% |
| Return 50%, first / final exact | 1.102 / 2.464 s | 1.218 / 1.678 s | +10.6% / −31.9% |
| Return Fit, first / final exact | .337 s | .347 s | +3.1% |

The original .718→2.455 s first 100% frame and 1.336→3.206 s final frame
do not recur as a consistent revision effect. Paired first-100% differences
range −33.3% to +67.8%; paired release-to-final differences range −5.9% to
+5.5%. The 50% first-frame median is just outside the diagnostic band: paired
changes range −6.0% to +44.7% (four slower, three faster). Its final-frame
changes range −44.0% to +60.5%. Do not label those mixed results a speedup,
prove grain caused them, or claim memory caused them. There is no justified
grain revert from these data; a smaller 50% first-frame regression remains
unresolved. Steve should try 100%→50% before another timing sweep.

Each report includes one-second available-memory/load/app-process samples and
start/end process CPU/RSS snapshots, with action wall-clock timestamps. RAM
below is sampled **available** RAM in decimal GB, not process RSS or a peak
between samples; the unchanged reserve is 2 GB. Fit-drag samples are mostly
3–4 GB available, but zooms repeatedly fall below reserve. This is not a
clean, unloaded-machine experiment: other open Electron, T3/WebKit and OS work
remain, and the six-core machine's one-minute load reaches 8.82. The lock
prevents another test driver overlapping, not those other applications.

| Pair | A available GB / load-1 range | B available GB / load-1 range |
| --- | --- | --- |
| 1 | .90–4.55 / 3.47–4.92 | 1.07–5.58 / 4.52–5.70 |
| 2 | 1.13–5.41 / 8.07–8.82 | .85–5.67 / 4.96–7.54 |
| 3 | 1.03–5.50 / 6.56–8.27 | .94–5.41 / 5.67–7.63 |
| 4 | .99–5.41 / 5.65–6.93 | .86–5.41 / 4.47–5.86 |
| 5 | 1.06–5.76 / 5.42–6.93 | 1.11–4.64 / 4.56–6.34 |
| 6 | .91–5.15 / 3.31–4.03 | 1.01–5.76 / 5.06–6.29 |
| 7 | 1.04–5.93 / 3.56–4.71 | 1.20–6.01 / 4.56–4.99 |

Two comparison launches failed before opening the photo (`A6-startup-failed`,
then A8): `HDRTonePreviewModel is not defined`, followed by the unchanged
60-second app-ready timeout. A6's one retry succeeded; comparison stopped at
seven complete pairs when A8 failed. They remain in the evidence, not in
successful action statistics. An old-scope stage launch later hit the same
startup failure; no startup code or timeout was changed to get a pass.

### Where the time goes

One pre-cleanup Fit drag and 100%→50%→Fit sequence were profiled with named
GPU pass timestamps and the renderer CPU profiler. GPU pass intervals overlap
on this tile GPU. The following are ordered **completion-path increments**
(each pass's end beyond the greatest previous end), not sums of overlapping
raw pass durations or independently isolated module benchmarks.

| GPU module / pass | Fit drag, per picture (21 live pictures) | 100%, total | Return 50%, total | Return Fit, total |
| --- | ---: | ---: | ---: | ---: |
| Base / tone / lens | .40 ms | 5.83 ms | 6.95 ms | 1.11 ms |
| Film response (two passes) | .15 ms | 2.49 ms | 1.44 ms | .13 ms |
| Halation extract + horizontal/vertical blur | 1.62 ms | 2.95 ms | 13.24 ms | 4.65 ms |
| Film finish (grain / vignette) | **22.08 ms** | **249.82 ms** | **1308.36 ms** | **251.20 ms** |
| Scanner / Detail | .71 ms | 12.98 ms | 6.49 ms | .72 ms |
| Picture compositing | .34 ms | 6.23 ms | 2.82 ms | .33 ms |
| Peak patch reduction | not in live pictures | 21.95 ms | 15.66 ms | — |
| Scope extraction (unnamed probe pipelines) | 2.16 ms over three commands | — | 1.11 ms | .79 ms |
| Placeholder compositing | — | 45.74 ms | 7.80 ms | — |

The live GPU picture takes about 26 ms; grain still dominates even with one
sample. Denoise and local adjustments are not active in this saved grade; this
is not a profile of every possible module. Fit's whole drag-plus-settle action
also does 48 native peak-patch renders; its total GPU increments are 1068 ms,
including 931 ms in Film finish. That is cumulative work, not release latency.

| Other stage | Fit drag + settle | 100% | Return 50% | Return Fit |
| --- | --- | --- | --- | --- |
| Full action, including idle guards | 2.473 s; release at 1.146 s | .997 s | 4.827 s | 1.758 s |
| CPU command encode→submit, median / max | .10 / .40 ms | .20 / .40 ms | .30 / .80 ms | .40 / .70 ms |
| Scheduler queue | median 5.2 ms, max 27.6 ms | no new slider frames | no new slider frames | no new slider frames |
| Source preparation | 96 patch requests, 529 ms cumulative | viewport await 285 ms | region await 3353 ms; first tile 3054 ms | existing source reused |
| Scope map/readback wait | 1.4–248.3 ms | none completes in action | 319.5 / 387.5 ms | 270.9 ms |
| Scope unpack | 2.5–6.7 ms | — | 17.2 / 11.2 ms | 17.1 ms |
| CPU histogram build | 14.5–47.1 ms each, 145.3 ms total | — | 68.6 / 89.2 ms | 66.8 ms |
| CPU histogram draw | 1.1–1.4 ms each | — | 5.4 / 3.2 ms | 3.8 ms |

A whole-frame `/proxy/hdr` request starts during 100%, takes 3.538 s, and
finishes during the return to 50%; its corresponding awaited preparation
stage is 3.546 s. These concurrent/continuing requests must not be added to
each other or to GPU waits. Scope map time includes queued picture rendering,
not just transfer. The first Fit histogram finishes earlier scope work during
the drag, so it is interference, not a newly requested live histogram.

Native Playwright moves arrive roughly every 40–67 ms. A separate three-drag
display-paced check sends inputs every ~16.7 ms yet still completes only
18.80 / 17.47 / 18.90 current pictures per second. The native driver therefore
does not establish a maximum, but removing its round-trip pacing does **not**
make dragging fast. GPU completion and presentation/scheduler pacing remain.

### Three priorities and the one shipped cleanup

1. **Grain / Film finish:** 22.08 ms per live picture, 251 ms for the settled
   Fit return, 1.308 s cumulative at 50%. Proposal: reuse coordinate-only
   hash/noise work across edits with unchanged geometry/seed, retaining the
   exact signal-dependent arithmetic, sample positions and existing memory
   budget. Engineering estimate, not measured: 5–10 ms off a live picture
   (~10–20% of the observed ~55 ms cadence if presentation pacing allows it),
   50–125 ms off a single settled Fit wait when that geometry's cache is warm;
   no cold-cache gain is claimed. Needs byte-exact qualification;
   not implemented and no reduced finished sample count is proposed as a fix.
2. **Source preparation / stale scale work:** the 50% viewport waits 3.353 s
   for source preparation while a preceding whole-frame request continues.
   Proposal: propagate zoom cancellation into stale whole-frame decode/upload
   and prioritize the demanded viewport, reusing only correctly keyed source
   slots within existing budgets. Plausible whole-wait saving 0.3–1.5 s in
   this cold-return case, not a measured promise; source identity and fallback
   make this too risky for this patch.
3. **CPU histogram allocations:** 14.5–89.2 ms per build. Shipped: one
   per-call four-double scratch buffer replaces per-pixel RGB/spread/map
   arrays and channel callbacks; all operation order, sampling, bins, stats
   and output values stay exact. No retained cache, texture or budget grows.

The actual 256×384 settled DSC01287 scope buffer is run through old and new
implementations in the same Electron renderer, warmed three times, then nine
interleaved pairs of two calls. Median CPU build falls **29.85→16.35 ms
(−45.2%, 13.50 ms saved)**; complete payload JSON matches exactly. Another
108 full-object cases and the committed 16-case numerical golden test cover
HDR/SDR, full/cropped histogram/waveform and vectorscope behavior.

For a single build on the critical path, the demonstrated gain is ~14 ms,
about 1% of the ~1.2 s release wait; it does not promise a dragging/zoom
speedup. Profile before/after wall samples are recorded but are not controlled
enough to attribute: 100% .997→.728 s, 50% 4.827→2.972 s, Fit 1.758→.406 s,
while Fit drag release-to-last-exact worsens .283→.723 s. Different background
work and input cadence dominate those samples. The old-scope paired application
profile was blocked by the startup error, so **no whole-app gain is claimed**.

Evidence (local, ignored output): `codebase/output/performance/grain-ab/`:
`summary.json`, A1–A7/B1–B7 JSON/logs, startup-failure records, `stages.json`,
`stage-summary.json`, `scope-before.json` (failed), `scope-after.json` (includes
the exact-output paired benchmark), and `cadence.json`. Reproduction and timing
definitions: `codebase/tests/performance/README.md`. `zoom-comparison.html`
shows all seven first-100% pairs rather than hiding their variation.

### Validation and boundaries

- Final Node: **1108 passed, one skipped**. Initial inventory failure was
  fixed by registering the diagnostic helper, not excluding or weakening the
  inventory check. `fast-node-final.log`.
- Final Python: **3894 passed, 144 skipped, one existing xpass**; one existing
  Starlette deprecation warning. Two initial failures pinned the old function
  signature/array syntax. They now execute the frontend and compare actual
  HDR/SDR histogram bins, normalization, waveform grids, peaks and clipping to
  the CPU. A new exact-double matrix fingerprint retains the coefficient
  guarantee independently of source wording. No tolerance was relaxed.
  `fast-python-final.log`, `scopes-python-focused.log`.
- `grain-sampling.js`: all **36** frozen settled/export fields and existing
  one-sample drafts byte-identical; native bypass exact. `grain-sampling.log`.
- `tiled-film-parity.js`: direct/tiled and cross-tile-size grain/vignette
  comparisons exact, including zero differing bytes in the view-map case;
  bounded batches and one presentation copy pass. `tiled-film-parity.log`.
- `gpu-delivery-smoke.js`: GPU/CPU finished-render agreement passes: HDR
  mean/p99.9 ΔE ITP .0335/.0765; SDR mean/p99.9 ΔE 2000 .0193/.0588. Denoise
  delivery guards and watermarked full-Proof/export file hashes pass on both
  renderers. Each encoding's own-source fidelity passes. The separately
  reported decoded-pair HDR diagnostic has p99.9 3.377; it is not the
  finished-render agreement gate and is not hidden or relaxed.
  `gpu-delivery-smoke.log`.
- Default 90-second plain-Electron Library check: **9/9 requested viewport
  pictures**, no errors or memory violation; independent app peak **3.190 GB**.
  This is not whole-folder qualification (nine of 33 eligible photos are
  pictured). `quick-library.log`.
- Reusable DSC01287 source/sidecar hashes remain exact after all checks; the
  Desktop originals were not modified. Final scratch **14.5 GB**, below
  100 GB; the disposable candidate source was removed. No other worker's
  process was killed, no budget/gate changed, and no push was made.

## November 16: grain sample-count investigation and draft-only routing

**Decision pending Steve's crop review. Settled previews, Proof and export
keep their existing sample placement, count and arithmetic.** The new central
setting is `HDRWebGPUShaders.GRAIN_SAMPLE_COUNTS` (`draft: 1`, `settled: 16`).
These are caps, not forced counts: the existing settled rule is
`min(4, ceil(1 / sourcePixelScale))²`, with the existing single centre sample
at 100%. For these two photos that means 16 at Fit 1024, four at Fit 4096
and 50%, and one at 100%/native export.

### What was measured

MacBook Neo / Apple A18 Pro / 8 GB, Electron window 1408×794, shared GPU
lock, no concurrent own test suite. Two real RAWs: the reusable investigation
copy of DSC01287 and curated DSC00264. Neither RAW nor sidecar was saved.
64 groups cover both photos, both HDR/SDR lanes, Fit 1024/4096, 50%/100%,
and four settings: saved Ektar baseline Amount 19.46 / Size 19.60, strong
Amount 80 / Size 19.60, fine 80 / 0, coarse 80 / 100. Chroma is 40,
colour-negative 35 mm. “Default” in the evidence means that saved baseline,
not factory grain-off defaults (Amount 0 / Size 50).

This is an **isolated production grain-field experiment**, not the whole
Film/export chain: real-photo linear pixels are explicitly tone-mapped to
`linear / (1 + linear)`; HDR uses twice that base in ACEScg. The production
grain function acts on this base. GPU timestamps cover the full Fit frame
or a 1024×1024 zoom viewport; quality covers the central 256×256 display
pixels, without enlarging or rescaling the crops. One warm-up and two timed
draws per group/count; the table pools those timings by median. This is a
bounded diagnostic, not a new acceptance gate or cross-machine benchmark.

Colour differences are after Gaussian blur, sigma 0.75 display pixel:
HDR ΔE ITP and SDR ΔE00, using the app's finished-colour comparison.
RMS is measured per linear channel on grain-on minus grain-off. Power is
the 32-bin radial average of the windowed, mean-removed noise spectrum;
the table reports its relative L1 distance from the reference. Full channel
RMS, spectra and high-frequency ratios remain in `results.json`.
The 16-cap benchmark was byte-equal to the production default in every group.

### Fit 1024: cost and worst quality differences

Colour columns are the worst mean / P99.9 across the two photos and four
settings in each lane. RMS range includes every channel and both lanes.
Power distance 0.369 means 36.9%, not 0.369%.

| Sample cap | GPU ms/frame | HDR ΔE ITP mean / P99.9 | SDR ΔE00 mean / P99.9 | RMS/reference range | Worst power distance |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 19.3 | .829 / 3.055 | .127 / .812 | 1.423–3.921 | 12.004 |
| 2 | 38.5 | .597 / 2.307 | .092 / .623 | 1.244–2.770 | 6.382 |
| 4 | 78.1 | .432 / 1.697 | .066 / .449 | 1.055–1.989 | 2.522 |
| 6 | 121.4 | .352 / 1.381 | .053 / .367 | 1.033–1.639 | 1.340 |
| 8 | 164.2 | .296 / 1.166 | .045 / .293 | 1.025–1.416 | .878 |
| 12 | 246.1 | .193 / .750 | .029 / .194 | 1.006–1.154 | .369 |
| 16, current | 326.1 | 0 / 0 | 0 / 0 | 1–1 | 0 |

### Larger display scales

Counts at or above the existing count produce the same pixels. Differences
among their timings are not extra samples or a speed claim. Full timings
for all seven caps at every scale are in `results.json`.

| Scale / cap | Effective samples | GPU ms/frame | HDR mean / P99.9 | SDR mean / P99.9 | RMS/reference range | Worst power distance |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Fit 4096 / 1 | 1 | 335.4 | .556 / 2.128 | .079 / .426 | 1.021–1.633 | 1.192 |
| Fit 4096 / 2 | 2 | 626.5 | .337 / 1.357 | .048 / .271 | 1.014–1.273 | .446 |
| Fit 4096 / 4 | 4 | 1254.5 | 0 / 0 | 0 / 0 | 1–1 | 0 |
| Fit 4096 / 6, 8, 12, 16 | 4 | 1259.5, 1303.2, 1283.9, 1304.4 | 0 / 0 | 0 / 0 | 1–1 | 0 |
| 50% / 1 | 1 | 26.9 | .573 / 2.159 | .082 / .485 | 1.029–1.658 | 1.249 |
| 50% / 2 | 2 | 54.3 | .344 / 1.412 | .049 / .305 | 1.015–1.283 | .465 |
| 50% / 4 | 4 | 118.4 | 0 / 0 | 0 / 0 | 1–1 | 0 |
| 50% / 6, 8, 12, 16 | 4 | 121.4, 123.1, 119.2, 118.8 | 0 / 0 | 0 / 0 | 1–1 | 0 |
| 100% / every cap | 1 | 24.5–26.6 | 0 / 0 | 0 / 0 | 1–1 | 0 |

**Recommendation:** one sample for temporary drafts only. Keep the current
scale-dependent rule for settled/Proof/export until Steve decides. If he
wants a cheaper small-Fit final, review 12 first: about 25% less isolated
grain time than 16, versus about 50% for eight, but up to 15.4% more RMS
grain and a 36.9% power-spectrum change. Eight reaches 41.6% more RMS; blur
colour alone wrongly makes it look harmless. There is no universal
“indistinguishable” knee: 12 is the conservative review candidate, not an
approved final count. Keep four at 4K/50%, one native, and the old rule at
other scales until those scales are separately qualified.

A smarter **unshipped CPU prototype** scales the single-sample noise to
match reference variance, calibrated on DSC01287 and tested without refitting
on DSC00264. At Fit 1024 HDR, held-out RMS ratios are .965–1.055; power
distance .204–.315; worst colour mean .470 / P99.9 1.778. The calibrated
gains for baseline/strong/fine/coarse are .326/.321/.260/.677. This preserves
texture energy much better than raw one-sample grain, but changes individual
grain positions. No GPU time was measured for this extra blend, and it is
not production prefiltering. A GPU implementation and full-chain HDR/SDR
qualification remain necessary before using it for finals.

### Draft implementation and whole-wait measurements

Direct interactive sliders already used one sample before this change.
The implementation now also honours existing `coarse` requests, including
tiled drafts, and keeps draft tiles separate from exact tiles. Approximate
peaks cannot become exact scope anchors. Delivery and measurement always
bypass the cheaper route; ordinary settled pan/catch-up stays exact.

Same DSC01287 saved grade/window/preferences before and after, three drags
per slider. FPS counts current GPU-completed frames before release;
settle is release to the final current GPU-completed frame. Timings keep
the existing ±10% noise band, not a newly relaxed gate.

| Whole-wait action | Before | After |
| --- | --- | --- |
| Fit Exposure drag FPS | 19.3, 19.6, 17.8 | 17.7, 18.3, 18.0 |
| Fit Whites drag FPS | 15.2, 16.4, 17.2 | 12.7, 16.8, 18.2 |
| Exposure release settle ms | 270, 1083, 993 | 283, 1165, 1279 |
| Whites release settle ms | 1804, 290, 1112 | 2234, 292, 1287 |
| First 50% zoom: first / final ms | 2552 / 4119 | 3095 / 3095 |
| 100% zoom: first / final ms | 718 / 1336 | 2455 / 3206 |
| Return 50%: first / final ms | 1361 / 2412 | 1549 / 2765 |
| Return Fit: completed ms | 304 | 332 |
| Warm 100%: first / final ms | 522 / 1055 | 697 / 1312 |
| Final Fit: completed ms | 328 | 345 |

**No normal-interaction speed-up demonstrated.** All measured zoom/pan
frames were exact, `coarse=false`; therefore the newly connected coarse
route was not exercised by those gestures. Median drag FPS 17.49→17.87 is
noise, while median settle 1038→1222 ms and some zooms were slower outside
the noise band. No cause is established; Steve should try the app before
another timing investigation. The isolated 16→1 grain reduction is about
94%, but it is not a measured whole-app gain from this patch. In particular,
this does not solve the existing .3–1.9 s settle wait or prove faster zoom.

### Review files and qualification

All review files live under this permitted scratch folder:
`/Users/stevenfuncke/HDR Finisher Tool/ai/codebase/output/performance/grain-samples/`.
`crop-paths.txt` lists all 192 absolute crop paths. Same-region SDR sheets
are left 16, centre 12, right eight. Extra sheets show 16 / raw draft one /
variance-matched prototype one. HDR files are separate 16-bit Rec.2020/PQ
PNG pairs with cICP tags, plus 12-bit 4:4:4 AVIFs (extra 12-bit rounding).
HDR-to-PQ uses the app's scene-linear authoring-white conversion. HDR-lane
SDR sheets are normalized viewing aids, not HDR renditions.

Representative filenames in that folder:

- `DSC01287-fit1024-strong-sdr-16-12-8-sdr.png`
- `DSC00264-fit1024-strong-sdr-16-12-8-sdr.png`
- `DSC01287-fit1024-default-hdr-{16,12,8}-pq.avif` (and `.png`)
- `DSC00264-fit1024-default-hdr-{16,12,8}-pq.avif` (and `.png`)

Reviewed SDR sheets show the extra raw one-sample noise, without obvious
moiré in those regions. The high-frequency spectrum ratios are aliasing
diagnostics, not proof of no moiré. Fine/coarse crops and full-chain HDR
visual sign-off remain open; two photos do not establish every-scene safety.

Library viewport smoke pictured 9/9 requested images, first .6 s, but **failed
the unchanged system-reserve guard**: available RAM 1.737 GB versus the
2.000 GB minimum. Independent app-tree peak was 3.238 GB; no app-ceiling
excess was recorded. The cause is not attributed to this change, and the
check was not rerun or loosened. Evidence:
`codebase/output/quick-library-check/grain-draft/report.json`.

Focused checks: 36 frozen-reference settled/draft shader cases byte-exact;
12 GPU-preview/CPU-export grain agreement cases pass unchanged limits;
tiled Film/grain parity byte-exact. Fast Node: 1103 pass, one skip; Python:
3894 pass, 144 skip, one xpass. Evidence: `results.json`, `measurements.json`,
`shader-regression.json`, `before.json`, `after.json` and test logs in the
same scratch folder. The input planes and half-float captures were removed
after analysis. No quality gate, tolerance, memory budget or protected file
changed. No full release or encoded-delivery matrix is claimed here.
Final scratch check: 14.2 GB total, below the unchanged 100 GB limit.

## November 16: DSC01287 preview scheduling fixes

Same MacBook Neo / A18 Pro / 8 GB, 1408×794 / DPR 2, default 4 GB and
unchanged saved grade as the investigation below. Production baseline
`ad829254`; final scheduling changes in this commit. No shader, pixel maths,
quality setting, cache allowance or memory limit changes. Timing band ±10%.

| Whole action-to-picture wait | Before | After | Conditions / result |
| --- | --- | --- | --- |
| 100% zoom interrupts an already submitted 50% catch-up: first refined viewport | Median 2.174 s; empirical p95 2.592 s | Median .502 s; p95 .768 s | Three controlled pairs; 77% less median wait. Same source, grade, shaders and budgets; before restores only former scheduling methods from `ad829254` in the disposable renderer. Catch-up must have submitted **rendering**, not just a source upload. |
| Same action, final visible viewport | Median 2.639 s; p95 2.707 s; range 1.900–2.714 s | Median .883 s; p95 1.240 s; range .880–1.279 s | **67% less median whole wait.** GPU-completion fence + animation frame, still-current serial. All six 320×200 final screenshots have identical SHA-256 `d7285b3d…356858`. This is visible-crop regression evidence, not full export qualification. |
| Ordinary 100% zooms in the full interaction run | Final 3.482 / 2.878 s | 1.126 / 1.025 s | Same real RAW and native control sequence. 50% is mixed: first 3.144→3.320 s, warm return .746→2.259 s. Previously completed offscreen work can make an old cached return faster; no blanket all-zoom gain. |
| First 4096-tier exposure adjustment after tier preparation | 23.840 s; 26 presentations of the **same** edit generation | 1.666 s, two presentations | One causal before/after observation; watchdog mistook a submitted frame waiting on its device fence for idle/lost work. Does not set a new speed target or prove a common first-tier time. |
| Warm 4096-tier exposure edits | 1.844–1.855 s | 1.718–1.728 s | Two samples each, within 10%; ordinary exact grain cost remains. `tiers-native.json` / `tiers-final.json`; first exploratory `probe-native.json` 4096 captures were not reliably settled and are excluded. |
| Native Fit drag feedback/cadence | Exposure first-input feedback 66–82 ms; Whites 59–100 ms. Median/p95 completed-frame gaps: Exposure 49.7/76.8 ms; Whites 56.1/68.0 ms | No large Fit gain claimed | Three native drags each. Before displayed throughput Exposure 18.6–18.8/s, Whites 14.6–17.1/s. Final exact/Peak Fit can still take roughly .3–1.9 s after release. Scope-only A/B did not reliably improve waits; its obsolete startup CPU scope goes from ~37 s of discarded work to no request. |
| Same grade on quarter-pixel-count image | Native RAW 5320×7968, 42.39 MP: fixed 2048 edge final 1.558–1.600 s | 2660×3984, 10.60 MP EXR derivative: .467–.495 s | Controlled same-photo area downsample, lens/reconstruction baked before reduction, identical creative grade. At the same preview dimensions native grain uses 16 samples, derivative uses 4; this is not a RAW-decode or EXR-import speed comparison. Fit still uses 16 on both, so cost does not simply follow source megapixels. |
| Fixed 1024 edge, full grade versus grain off | Final .405–.571 s; median GPU timestamp 337 ms | Grain off .054–.084 s; GPU 13.5 ms | Three warm changes; halation off GPU 327 ms, neutral Detail off 332 ms. Stock-off bypass also removes Film/grain and does not isolate stock maths. Grain-off is diagnostic only, never a shipped look. |
| Native final grade versus grain-off diagnostic, zoom | 50% 1.850 s; 100% 1.330 s | .300 / .552 s | One observation each, differing cache warmth. Upper-bound evidence for a future preview-quality decision, not promised savings from a particular approximation. |
| RAW import toggles | Lens off re-development 8.28 s; reconstruction off 11.67 s; restore 13.25 s | Interactive exposure still .35–2.10 s across those sessions | Diagnostic individual re-developments, not controlled opening-speed comparisons. Development/remap happen on import/settings changes, not per slider/zoom. RAW and copied sidecar hashes remain exact. |

The whole-frame catch-up formerly queued up to 176 tiles / 73.4 MP including
halos behind the visible region. It now has background priority, yields after
one existing four-tile batch, and is cancelled immediately by a new zoom/pan.
Old-scale timers cannot dispatch into the new scale. Idle catch-up still
finishes the same tiles, preserving exact offscreen coverage. The watchdog now
recognises queued/device-fenced scheduler work; genuinely orphaned work still
re-arms. GPU scopes defer until the first picture and cancel older CPU scopes.

At Fit the active Film grain visits three dye layers and up to 16 subpixel
samples. At 50% it uses four, at native 100% one; zooming out is not necessarily
cheaper. Source proxies are reused during ordinary edits. Zoom requests bounded
regions; halation is quarter-grid/halo work, not a full-native blur redone per
tile. Peak Fit and whole-picture scopes can run additional bounded measurements
and redraws. No new grain cache or budget is proposed here.

Memory: OS charged-tree samples reach 4.23 GB before, 4.36 GB in the scope-only
run, ~4.03 GB in the final full interaction run; one-second sampling is not a
strict peak qualification. macOS pressure remains normal (level 1); existing
swap is ~1.69 GiB before and ~2.08 GiB after intervening suites/fixture work.
This does not establish swap caused by the 4 GB default. No budget was raised.
Steve's real preferences were read-only: Auto resolution/rendering, Faster
dragging off, automatic memory setting, matching the primary reproduction.

Evidence: `codebase/output/performance/stacked-raw/{before-fenced,after,final,
race-before,race-after,tiers-native,tiers-final,probe-native,probe-half,raw,
ablate,profile}.json`, corresponding backend logs and six small race crops.
The source derivative is disposable and removed after qualification. Preliminary
race probes that caught upload instead of rendering were overwritten; a run
whose opening overlapped the Node suite was replaced by the quiet final A/B.
Final qualification on implementation `d26ed3ed` plus the portable zoom-driver
window: grain parity 12/12, byte-exact tiled Film, tiled-admission CPU-scope
fallback, Retina preview-resolution/settings and native zoom-stall recovery all
pass. The old resolution check initially assumed one CSS pixel per source
pixel; it now checks the existing physical-display-pixel contract with the
same one-pixel guard, and passes. No rendering or tolerance change was needed.

| Qualification action | Observation | Conditions / evidence |
| --- | --- | --- |
| Normal zoom/local burst / deliberately orphaned native preview | .509 s, no re-arm / 1.511 s, one re-arm | Same Neo/window/lock, generated 7968×5320 input; watchdog-off control stays stalled for 6.047 s. `output/stacked-raw-zoom-gpu.log`. Recovery is preserved; no output-quality or new timing gate. |
| Default Library viewport smoke | First .4 s; 9/9 requested pictured; independent peak 2.367 GB; harness 92.937 s | Neo / 1408×794 / 4 GB default, frozen v1, plain Electron, no concurrent own fast suite. No errors, reserve or app-memory violations. The 24 unvisited pictures do not count as whole-folder qualification. `output/quick-library-check/stacked-raw/report.json`. |
| Final fast suites | Node 1101 pass / 1 skip, 12.26 s; Python 3894 pass / 144 skips / one existing xpass, 268.50 s | Same Neo, run after all GPU work; `output/stacked-raw-{node,python}-qualified.log`. No failures. Suite duration is not product latency. |

Source/sidecar SHA-256 guards match both the reusable copy and Steve's untouched
originals. Generated half-size EXR/sidecar and the task-created synthetic zoom
TIFF were removed; one reusable RAW/grade copy remains. Scratch is **14.1 GB**
(start 13.7), below 100 GB. Only linked numeric reports/logs and six small race
crops remain. The crops and `output/performance/stacked-raw/summary.html` can
be deleted after review. No release sweep, push or installer build was run.

**Decision left for Steve:** any further grain approximation during zoom/pan
would change draft pixels and needs his approval. The grain-off measurements
bound potential benefit but do not predict a particular new method. Keep
settled preview/export agreement and current budgets; no such change is built.

## November 25, 2026 — Grade shared-memory admission and Scan Sharpening strips

Grade shared-memory admission (`3757b324`), MacBook Neo, 42 MP Sony, Clean
Grain Small at 110%: first sharp picture 4.01 s, wide pan 0.78 s, sampled
app peak 2.485 GB against the 4 GB ceiling. Partial replay only: neither
Electron replay completed (one expected Standard when the app defaulted to
Clean Grain; the other stopped on a separate 640 px Library preparation), so
the full replay peak is unverified.

Scan Sharpening strip halo (`101d532d`), MacBook Neo, 1600 px DSC00264
ceiling fixture: single export requests across three codecs took
1.94–7.63 s on the GPU and 1.98–12.39 s on the CPU. Ceiling and full-size
Proof identity passed. A 42.4 MP RAW exported to CPU JPEG Ultra HDR at
native size and 4000 px with export and Proof byte-identical, peaking at
3.16 GB across backend and encoder helpers (4 GB limit). No speed
comparison.

## November 29, 2026 — Clean Grain frame-phase trial (I9, not shipped)

MacBook Neo, Apple Metal 3 hardware, 1408 × 794 Electron window and shared
GPU lock. Synthetic 1025 × 1019 float32 frame. Nine alternating, warmed
512 × 512 legacy tile reconstructions at the same unaligned origin compare
the current shader at `cb44ee20` against a frame-anchored 16-pixel prototype.
The numbers include command encoding and the GPU completion fence, not the
full interaction.

| Action | Current | Frame-phase prototype |
| --- | --- | --- |
| Reconstruct one 512 × 512 Clean Grain tile | 25.0 ms (21.7–27.0) | 23.8 ms (21.8–25.1) |

The prototype was dropped on exactness, not speed. A native packed core
followed by the production blend and the Direct unpacked output still
differed at the top edge (2 of 13,568 32-bit words) and interior (4 of
33,792), with no difference at the left edge (0 of 13,568). Both shaders
differed at the same words. Like-for-like packed and unpacked comparisons
were exact independently. The native colour delta is rounded to half
precision before blending, while Direct uses the unrounded delta.

## November 24, 2026 — Clean Grain zoom and Fit on the Windows PC

DSC09738.ARW, HDR saved grade, Clean Grain Small, both colour passes on,
display-selected resolution, 2560×1440 Electron under the shared GPU lock.
The baseline used the `b3cd5f21` frontend on the same PC. The updated runs
used `perf/clean-grain-zoom`. These are short action-to-settled-view
samples. Treat differences within 10% as timing
variation because source reads and GPU scheduling vary between runs.

| Action | Before | After |
| --- | ---: | ---: |
| Open the saved grade at Fit | 23.76 s | 23.20–23.74 s on focused colour runs, 30.01 s while fast checks ran |
| Re-enable a warm Fit result | 64 ms | 65–72 ms |
| Fit to 60.6%, exact view | 6.21 s | 2.74–2.75 s |
| 60.6% to 100% | 3.48 s | Already sharp inside the previous native region. 0.74–0.80 s including capture and idle wait |
| First pan to an uncovered region at 100% | 1.13 s | 1.46–1.50 s |
| Pan back into a held region | 1.01 s | 4–6 ms through the input handler, without another draw |
| Return to Fit | 2.46 s | 0.13 s |

The earlier Fit calibration in the PC logs was 2.4–3.3 s. A cold spot check
of the new calibration took 1.98 s over 22 chunks, with 1.92 s cumulative
fetch and upload and 78 ms waiting on GPU validation and final readback.
These stages overlap. At zero evenness, the app skipped the fit. Raising
evenness ran it again or reused the matching fit. The first pan into
uncovered territory needs another draw, so it remains slower in this sample.

## November 24, 2026 — Sony Micro Grain Exposure after a memory trim

MacBook Neo (A18 Pro, 8 GB), unpackaged Electron at 1408 × 794 points under
the shared GPU lock. One warm Exposure edit per cell on Sony
`_DSC7970.ARW` in HDR Grade. The second edit followed a requested moderate
CPU and GPU cache trim in the same short session. Times are from committing
Exposure to the first exact picture. The check used a 20% band for
single-run timing noise.

| Lens and zoom | Warm | After trim | Route |
| --- | ---: | ---: | --- |
| Off, Fit | 0.090 s | 0.079 s | GPU Direct |
| Off, 31% | 0.716 s | 0.705 s | GPU Tiled |
| Auto, Fit | 0.277 s | 0.216 s | CPU cache hit for both edits |
| Auto, 31% | 0.817 s | 25.403 s | CPU cache hit, then a 24.628 s Micro rebuild |

The cold Fit enable with Lens Off produced two HDR GPU presentations. Warm
Lens Off Exposure edits produced one or two. Lens Auto used the CPU because
the active lens profile is unsupported by GPU Micro Grain.

The Auto 31% timing exposed a remaining priority error in the checked build.
The histogram used a smaller cached source after the visible preview
finished, so periodic cleanup kept that smaller result in place of the
31% source. The follow-up regression test reproduces that sequence and
passes once foreground reads alone set eviction priority. The timing above
predates that follow-up and covers a short session with a requested trim.

### November 24 re-check after the histogram and comparison cache fixes

MacBook Neo (A18 Pro, 8 GB), unpackaged Electron at 1408 × 794 points under
the shared GPU lock, on the cache follow-up based on `3d90d674`. Sony
`_DSC7970.ARW` in HDR Grade with Micro Grain. Each value is one Exposure
commit to the first exact picture after that edit. Each lens setting used
its own app session, with a warm edit followed by an edit after a requested
moderate CPU and GPU trim. Processing edges were 1285 px at Fit and 2817 px
at 31%. The comparison uses the same 20% single-run timing band.

| Lens and zoom | Warm | After trim | Route |
| --- | ---: | ---: | --- |
| Off, Fit | 0.071 s | 0.097 s | GPU Direct |
| Off, 31% | 0.381 s | 0.085 s | GPU Tiled |
| Auto, Fit | 0.226 s | 0.206 s | CPU cache hit for both edits |
| Auto, 31% | 0.684 s | 0.862 s | CPU cache hit for both edits |

At Auto 31%, the post-trim edit fell from 25.403 s to 0.862 s. The backend
logged a 0.02 ms lookup of the 2817 px Micro source for that edit.

## November 24, 2026 — Grade local masks at 100%

MacBook Neo (A18 Pro, 8 GB), Electron at 1408 × 794 points and 2× under
the shared GPU lock. One run per case, Lens Auto, HDR Grade. Times are to
the first exact current picture and fresh settled Histogram. Memory is a
one-second process-tree physical-footprint sample in decimal GB, not a
hardware peak. The test-only EXIF pause shim let Grade start on a host with
exhausted POSIX semaphores; production memory and processing limits did not change.

| 100% action | Exact picture / Histogram before → after | Sampled peak app memory before → after |
| --- | --- | ---: |
| Sony `_DSC7970.ARW`, 12 locals, enable | Neither by 60.7 s → 16.68 / 18.49 s | 9.11 → 5.41 GB |
| Canon `IMG_3129.CR2`, 12 locals, enable | 17.34 / 19.11 s → 7.84 / 10.08 s | 7.06 → 5.97 GB |
| Canon `IMG_0790.CR2`, 12 locals, edit/release | 10.8–17.6 s picture → 7.55 / 10.39 s | — → 5.77 GB |
| Sony `_DSC7970.ARW`, Hue, enable | — → 0.80 / 1.94 s | — → 1.53 GB |
| Canon `IMG_3129.CR2`, Hue, enable | 1.32 / 2.04 s on fresh launch → 1.07 / 1.84 s | 1.91 → 2.26 GB |

Sony Overlap went from 55 mask-batch and 47 source-stream memory refusals to
zero. Wide Luma feathering still needs the entire 323 MiB source on that
viewport: it arrives via bounded tile requests once, rather than repeated
whole-frame streams. The Hue-only picture source is 41.6 MiB on both photos
(Canon was 138.3 MiB). A previous pressured Canon Hue run recorded 61 source
refusals. There were no 507s in the after sweep, including at Fit and 31%.
Cold Overlap at Fit took 0.26–0.34 s picture / 0.64–2.85 s Histogram; at 31%
it still took 10.36–14.76 s picture / 11.39–15.26 s Histogram. Cold Hue at
Fit and 31% stayed under 0.38 s picture / 0.58 s Histogram.

The Canon native Overlap enable went from 216 logical mask tiles and 12 batch
requests to 144 tiles and 3 requests. Identical local mask definitions share
one result. Bounded batches send one region when the overlapping tile halos
fit, and can reuse it for contained requests with the same mask, source and
geometry. The first version still fetched three batches on a same-viewport
rerender. The review fixes retain the presented tiles under opportunistic
memory reclaim, carry the source epoch through every upload route, and keep
background Histogram masks from cancelling foreground masks.

| 12 locals at 100%, reviewed build | Enable picture | Exposure edit picture | Pan to exact viewport |
| --- | ---: | ---: | ---: |
| Sony `_DSC7970.ARW` | 17.87 s | 15.48 s | 15.26 s |
| Canon `IMG_3129.CR2` | 8.96 s | 8.14 s | 7.43 s |

Both Exposure edits reused 54 of 54 CPU-backed tile placements and sent no
mask POSTs. Each pan reused 30 of 54 and sent three successful batches for
newly visible tiles. These single-run timings overlapped the fast test suites;
the counters exclude separate GPU-only masks. The Sony did not get well under
the original 16.7 s cold reference: 14.78 s of its Exposure render was in the
tiled picture stage despite zero CPU mask misses.
Three Local Clarity layers at 2.75% radius still make every tile pay a 626 px
detail halo on the Canon and 994 px on the Sony. The Canon still processes
about 55 million pixels for an 18 MP frame. Separating those local map
pre-passes, as for Global Clarity, requires preserving the input from preceding
locals.

The earlier nine-patch Overlap check changed the source route, not the mask
route. The new check compared every RGBA sample in the 2054 × 858 far-corner
viewport on `IMG_0790.CR2` (5202 × 3464), including tile joins, the right and
bottom edges, and a sharp path at high coordinates. Four shared mask regions
matched 72 legacy whole-image mask tile responses with zero differing samples
out of 7,049,328. The old endpoint refused with 507 on this host; only the
reference run bypassed its admission gate and serialized the GETs. Mask
arithmetic was unchanged. GPU Luma stayed on the same route on both sides.
At the opposite corner, the Hue and Local Clarity viewport with Black & White
matched both the five-band whole-source and single-band references with the
four-pixel guide active. The far-corner Hue and Local Clarity crop also matched
the whole Hue mask on the same full source, with no differing samples in either
viewport. The right edge is off the four-pixel grid; the bottom edge is on it.
The automated crop test also checks an off-grid bottom edge. These are preview
checks, not whole-image export parity.

With the unused Local Clarity passes pruned, both v4 Sony runs at 100% kept
the same reuse as v3: Exposure reused all 54 placements with no mask requests
(7.51–7.91 s picture vs 8.09 s); pan reused 30 of 54 with three requests
(7.68–8.41 s vs 8.24 s). Panning stopped an intentionally held CPU Histogram
fallback in 2–14 ms and the replacement reached Settled. Clean Grain with
12 locals stayed on GPU and delivered the picture in 22.95–23.87 s.

Masks v6 reuses one offscreen render target for robust Highlight Anchor
measurements. On the same MacBook Neo at 100%, Gradient + Hue, Hue intersected
with unfeathered Luma, and Hue combined with an unfeathered Brush stayed in
the viewport on both Sony and Canon. All six 2054 × 858 viewports matched the
whole-frame GPU route exactly, including the frame edges and tile joins
(42,295,968 RGBA samples; no differences). These are preview checks. Compound
Hue with feathered Luma keeps the whole-source route: the bounded GPU result
did not match it on the 42 MP Sony.

Sony showed the picture in 0.61–0.77 s, compared with 4.59–4.85 s when the
whole frame was forced; Canon took 0.68–0.87 s versus 2.16–2.34 s. Sony
Clean Grain with Gradient + Hue settled at 100% in 9.18 s picture / 10.04 s
Histogram, with no HTTP 507s; v5 timed out after two memory refusals.

[Compound Hue viewport comparison](../../codebase/output/grade-sweep/batch6-masks-v6-parity.json) ·
[Sony Clean Grain reproduction](../../codebase/output/grade-sweep/batch6-masks-v6-grain.json)

[Sony baseline](../../codebase/output/grade-sweep/sony-overlap-alone.json) ·
[Canon baseline](../../codebase/output/grade-sweep/canon3129-native-fill.json) ·
[After sweep](../../codebase/output/grade-sweep/batch6-masks-exact.json) ·
[Reviewed reuse](../../codebase/output/grade-sweep/batch6-masks-v2-reuse-fixed.json) ·
[Full-viewport legacy comparison](../../codebase/output/grade-sweep/batch6-masks-v2-parity.json) ·
[Hue crop and band comparisons](../../codebase/output/grade-sweep/batch6-masks-v2-hue-edges.json)

## November 24, 2026 — Skip unused packed bands for Local Clarity

MacBook Neo (A18 Pro, 8 GB), Electron at 1408 × 794 points and 2×, HDR Grade,
Lens Auto, shared GPU lock. One before/after sample per action. At 100%, the
12-local stack has three Clarity layers at +45 and 2.75% radius, with no local
Texture or Sharpen. Times are seconds to the exact picture / fresh Histogram;
panning keeps the same Histogram, so no fresh Histogram is expected.

| Action | Sony `_DSC7970.ARW` (42 MP) | Canon `IMG_3129.CR2` (18 MP) |
| --- | ---: | ---: |
| Enable 12 locals at 100% | 17.09 / 19.99 → 9.66 / 13.61 | 8.42 / 10.65 → 6.10 / 7.79 |
| Exposure 0 → +0.55 at 100% | 15.51 / 18.59 → 8.67 / 12.08 | 7.57 / 10.09 → 5.31 / 7.14 |
| Pan to exact viewport at 100% | 15.14 → 9.62 | 7.06 → 4.84 |
| Enable a single Clarity local at 100% | 3.12 / 5.89 → 1.30 / 2.06 | 1.98 / 2.68 → 1.17 / 1.83 |
| Exposure edit at Fit, same stack | 0.287 / 2.50 → 0.284 / 2.35 | 0.279 / 3.06 → 0.304 / 2.00 |

The 18 foreground tiles for Exposure skipped 108 packed Texture/Sharpen draws
and 54 tile-cache copies on each RAW. The tiled picture stage fell from 14.81
to 8.01 s on Sony and 7.26 to 5.06 s on Canon; neither the tile apron nor the
Clarity algorithm changed. All six visible RGBA16F buffers matched byte for
byte (centered and lower-right at 100%, entire Fit frame, each RAW), with
identical measured peaks on both 100% Exposure edits. Sony's three tested
actions reached the sub-10-second picture target, so suffix cropping and
shared native Clarity maps were not implemented. The Histogram still takes
12.08 s on Sony after the Exposure edit.

GPU timestamps from five foreground Exposure batches, in seconds, before →
after. Metal overlaps passes, so each row assigns the gap between consecutive
pass completions; these are not isolated shader times. The matched run with
and without pruning used the same app build and produced the same viewport bytes.

| GPU pass | Sony | Canon |
| --- | ---: | ---: |
| Ordinary local | 0.565 → 0.534 | 0.269 → 0.245 |
| Detail candidate | 0.147 → 0.148 | 0.070 → 0.067 |
| Packed horizontal | 3.474 → 0 | 0.995 → 0 |
| Packed vertical | 3.049 → 0 | 0.879 → 0 |
| Clarity reduce | 0.104 → 0.087 | 0.052 → 0.044 |
| Clarity level | 0.050 → 0.046 | 0.013 → 0.011 |
| Clarity horizontal blur | 0.005 → 0.004 | 0.004 → 0.004 |
| Clarity vertical blur | 0.005 → 0.004 | 0.005 → 0.004 |
| Detail composite | 0.936 → 0.853 | 0.444 → 0.395 |
| Final mask mix | 0.098 → 0.092 | 0.040 → 0.038 |
| Foreground batches, all passes | 8.84 → 2.16 | 2.96 → 0.99 |

The [apron analysis](../../codebase/output/local-clarity-apron/report.md) found
112.50 MP of padded tile area on Sony and 56.01 MP on Canon, against unions of
17.83 and 12.06 MP. Shared ordered maps could reduce repeated work across those
tiles, but this area comparison does not predict time savings or guarantee
matching pixels.

[Before](../../codebase/output/grade-sweep/batch8-before.json) ·
[After](../../codebase/output/grade-sweep/batch8-after.json) ·
[Unmodified GPU baseline](../../codebase/output/grade-sweep/batch8-before-profile.json) ·
[Paired GPU timestamps](../../codebase/output/grade-sweep/batch8-profile-pair.json)

## November 24, 2026 — Film Resolution and Detail blur

MacBook Neo (A18 Pro, 8 GB), Electron at 1408 × 794 points and 2× under
the shared GPU lock. One warm HDR Grade edit per case, from the edit to
the first exact picture. Fit used Direct; 31% and 100% used Tiled.
Image Softness was 80 and Microcontrast −50 in both recipes; Film Resolution
was 0 on Super 8 and 10 on 35 mm. Times are milliseconds, before → after.

| RAW / gate | Fit | 31% | 100% |
| --- | ---: | ---: | ---: |
| `IMG_3129.CR2` (18 MP) / Super 8 | 339 → 252 | 487 → 236 | 1,290 → 350 |
| `_DSC7970.ARW` (42 MP) / Super 8 | 406 → 276 | 1,013 → 300 | 1,467 → 330 |
| `IMG_3129.CR2` / 35 mm | 217 → 249 | 251 → 235 | 305 → 231 |
| `_DSC7970.ARW` / 35 mm | 349 → 311 | 304 → 279 | 452 → 273 |

Super 8 at 100% saved 0.94–1.14 s. Small timing shifts are not conclusive:
neutral controls moved by −46 to +45 ms. The GPU filters across rows and
then columns, sharing full-precision sums without another picture-sized
texture. The blur radius and tile borders are unchanged.

For a separate whole-picture Canon comparison at 1201 px with a custom
1 mm gate, Direct and Tiled finished pixels matched exactly. Against the
old shader, each preview route moved by p99.9 ΔE 0.015 SDR / 0.051 HDR.
GPU delivery, resized and sharpened to 900 × 600 before encoding, moved by
0.010 SDR / 0.030 HDR. All were below the 0.5 review threshold.

On a synthetic image with the same 1 mm gate, finished GPU and CPU delivery
matched within the existing caps (mean / p99.9: SDR 0.010 / 0.046; HDR
0.045 / 0.161). Proof matched the exported Ultra HDR JPEG byte for byte on
both renderers, and its decoded peak was under 1,000 nits. The enforced
preview-versus-export check also passed on a separate 675 × 450 synthetic
fixture with the same recipe: HDR p99 luminance difference was 0.241%, and
every SDR pixel was within one 8-bit level.

[Before timings](../../codebase/output/separable-detail/before.json) ·
[After timings](../../codebase/output/separable-detail/after.json) ·
[Finished-pixel comparison](../../codebase/output/separable-detail/parity.json) ·
[Export checks](../../codebase/output/separable-detail/export-proof.json) ·
[Preview versus export](../../codebase/output/separable-detail/preview-export.json)

## November 24, 2026 — Grade Micro Grain Histogram at zoom

MacBook Neo (A18 Pro, 8 GB), Electron at 1408 × 794 points and 2× under
the shared GPU lock. HDR Grade on the 42 MP Sony `_DSC7970.ARW`, Lens Auto
applied, Micro Grain luminance at 55%. Each row measures one Exposure commit
to its exact picture and to the Histogram outcome, from `787754f2` plus the
working fixes. The probe primes the whole-picture cache through a preview
request; forced evictions are test controls, not automatic app actions.

| Zoom and cache state | Exact picture | Histogram outcome |
| --- | ---: | --- |
| 100%, no whole-picture Micro source | 0.914 s | Unavailable at 0.912 s |
| 100%, whole-picture source warmed, first edit at zoom | 3.173 s | Fresh at 3.246 s |
| 100%, whole-picture and viewport caches warm | 0.912 s | Fresh at 1.001 s |
| 31%, whole-picture source warm | 0.816 s | Fresh at 1.533 s |
| 31%, source evicted before edit | 25.059 s | Fresh at 25.263 s |
| 31%, source evicted between picture and Histogram | 0.811 s | Unavailable at 0.816 s |

Fresh results use a 960 px whole-picture Micro preview, not the zoomed patch.
At 31%, a cold picture itself rebuilt the whole-picture source; the Histogram
reused it. When the source is missing at request time, the Histogram clears,
offers Fit view, and does not start a rebuild. Picture timings include two
paint callbacks; the status can change just before that measurement ends.

The previous Grade sweep used drag/release, so picture times are not a matched
speed comparison: 100% pictures took 0.695–0.844 s but the Histogram was still
Updating at 70 s with no scope request; at 31%, pictures took 0.759–0.804 s and
the old undenoised Histogram appeared idle after 1.98–2.02 s.

[Sweep baseline](../../codebase/output/grade-sweep/sony-micro-fill.json) ·
[Sony cache-case trace](../../codebase/output/overnight/micro-scope-app.json)

The follow-up on the same Sony and window size checked Micro slider changes,
Fit recovery, and Denoise toggles, including with GPU Preview disabled.
Times are from the action to the picture and to the Histogram outcome.

| Action | Exact picture | Histogram outcome |
| --- | ---: | --- |
| 100%, Exposure, cold whole-picture source | 1.166 s | Unavailable at 1.161 s |
| 100%, Exposure, warm whole-picture source | 3.724 s | Settled at 3.839 s |
| 100%, new Micro strength | 4.112 s | Unavailable at 4.239 s |
| Return to Fit after Unavailable | 26.884 s | Settled at 27.150 s |
| Fit, new Micro strength | 25.884 s | Settled at 26.162 s |
| Fit, Denoise off / back on | 0.027 / 28.837 s | Settled at 0.480 / 29.080 s |
| Fit, switch to CPU-only preview | 0.269 s | Settled at 0.368 s |
| Fit, CPU-only Denoise off / back on | 0.297 / 0.378 s | Settled at 0.751 / 0.484 s |

Cold Fit runs spent 25–29 s preparing the picture; the Histogram then reused
its whole-picture Micro source. The Fit strength edit changed the bins, and
warm Micro bins matched across the CPU-only switch and off/on round trip.
The ineligible Edge Colour case passed the API pixel-histogram comparison.
After reopening in GPU mode, a Histogram refresh settled in 33 ms. These
are single-run observations, not speed comparisons.

[Sony review follow-up trace](../../codebase/output/overnight/micro-scope-app-v2.json)

## November 24, 2026 — Exact Mist glow reuse

MacBook Neo (A18 Pro, 8 GB), Electron at 1408 × 794 points and 2× under
the shared GPU lock. Warm IMG_3129.CR2 in HDR Grade at 31% zoom,
1841 × 1229 pixels and twelve 512 px tiles. The reconstructed recipe used
Vision3 250D and 2383, grain 23.616, halation 3.571 at radius 0.347,
and Black Pro-Mist 1/8 at size 1. Timing starts at the control input and
ends at the first exact presentation for that edit. The exploratory timing
tolerance is 20% for window and app activity.

| Action | Before (`787754f2`) | With exact glow reuse |
| --- | ---: | ---: |
| Grain amount edit, median of three | 3.19 s | 1.13 s |
| Mist strength edit, median of three | 3.18 s | 1.14 s |
| First Film Look on | 3.17 s | 3.17 s |

[Before](../../codebase/output/mist-speed/render-path-baseline.json)
· [After](../../codebase/output/mist-speed/render-path-mist-final.json)
· [Parity and memory check](../../codebase/output/mist-speed/final-tiled-parity.log)

Final runs ranged from 1.13–1.16 s for Grain and 1.13–1.25 s for Mist
strength. In a separate six-tile parity check at 1520 px, turning Mist off
released 22.6 MiB of tracked GPU glow textures in each lane (HDR and SDR).
Cached and uncached Grain, Mist strength, halation, and stock edits matched
exactly on both render routes; the HDR check kept Standard Denoise on.

Only exact glow reuse remains. The half- and quarter-resolution trial was
removed: strong Pro-Mist and CineBloom showed ringing and tile joins, the
trial still needed the tile halo, and it disabled exact glow reuse. Delivery
and CPU preview are unchanged. The rejected trial's [comparison crops and
measurements](../../codebase/output/mist-speed/) are retained as evidence.

## November 24, 2026 — Grade Edge colour with no clipped seeds

MacBook Neo (A18 Pro, 8 GB), Electron at 1408 × 794 points and 2× under the
shared GPU lock. One matched enable per photo and build, HDR Grade at 31% zoom,
Lens Auto, clipping threshold 0.98, Expand 0.5%, fresh app profile for each run.
Baseline `787754f2`; after is the same HEAD with the uncommitted Edge colour
change. Peak app memory is the one-second process-tree physical-footprint
sample, not logical GPU memory. The clipped control allows up to 10% regression
in timing or sampled peak memory to account for run-to-run variation.

| RAW | Picture before → after | Settled Histogram before → after | Peak app memory before → after | Edge colour stage before → after |
| --- | ---: | ---: | ---: | ---: |
| `_DSC7970.ARW` (42 MP, no seeds) | 12.11 → 5.50 s | 13.02 → 6.19 s | 6.55 → 1.81 GB | 5.11 s → 29 ms |
| `IMG_0790.CR2` (18 MP, 3.04% seeds) | 5.58 → 5.29 s | 6.01 → 5.89 s | 4.29 → 3.76 GB | 2.43 → 2.64 s |

The Sony skipped the Edge colour GPU handoff and kept the original developed
pixels. Its full RAW development fell from 9.27 to 3.48 s. The Canon still
ran Edge colour on the GPU with the same seed fraction and clip luminance. The
earlier full Grade sweep's Sony result (19.04 s picture, 20.69 s Histogram)
came from a longer session and is not the matched baseline.

[Before trace](../../codebase/output/grade-sweep/edge-before.json) ·
[After trace](../../codebase/output/grade-sweep/edge-after.json)

## November 24, 2026 — Grade geometry at 100% on 42 MP Sony

MacBook Neo (A18 Pro, 8 GB), Electron at 1408 × 794 points and 2× under
the shared GPU lock. `_DSC7970.ARW`, 7968 × 5320 source pixels, Lens Auto,
HDR Grade. The picture clock requires an exact frame for the current edit;
it does not count the previous picture moving. Peak app memory is the
one-second process-tree physical-footprint sample in decimal GB. These
are single-run comparisons with a 15% exploratory timing band, not a
matched benchmark for effects other than geometry.

| Action at 100% | Exact picture / fresh Histogram before → after | HTTP 507s before → after | Sampled peak app memory before → after |
| --- | --- | ---: | ---: |
| Crop enable | Neither by 22 s → 1.61 / 1.79 s | 166 → 0 | 2.86 → 1.88 GB |
| Rotate enable | Neither by 22 s → 1.87 / 4.09 s | 164 → 0 | 3.53 → 3.33 GB |
| Rotate edit/release, warm-1 | Neither by 25 s → 1.57 / 4.12 s | 166 → 0 | 2.08 → 3.27 GB |
| Perspective enable | Neither by 22 s → 2.25 / 4.59 s | 160 → 0 | Not sampled → 2.14 GB |

Rotate's pan after the warm edit went from timing out at 25 s with no
accepted frame to presenting the same, now-current edit in 0.69 s. A pan
does not request another Histogram. The first native pixels for all three
tools came from source tiles, not a native whole-image stream; no processing
tier was reduced. Fit and 31% all reached exact pictures and fresh scopes.
At Fit, Perspective's picture took 0.86 → 1.00 s (just outside the 15% band);
the Histogram was within the band (2.89 → 3.21 s).

With the backend's test memory snapshot reporting 3.25 GiB safely available
(below the old 3.41 GiB estimate), all three 100% enables again accepted the
current generation with zero 507s: Crop 0.88 / 1.11 s, Rotate 2.50 / 4.64 s,
Perspective 1.50 / 3.81 s. Sampled peak across geometry actions in that run
was 2.31 GB. No production memory limit changed.

[Sweep baseline](../../codebase/output/grade-sweep/sony.json) ·
[Rotate baseline](../../codebase/output/grade-sweep/sony-rotate-fill.json) ·
[Fit, 31% and 100%](../../codebase/output/grade-sweep/sony-geometry-bounded.json) ·
[Constrained admission](../../codebase/output/grade-sweep/sony-geometry-headroom.json)

**Review follow-up:** The first frame now replaces the old picture before
measuring the post-edit viewport. A repeat cold sweep gave exact picture /
fresh Histogram of Crop 1.20 / 1.45 s, Rotate 2.42 / 5.28 s, and Perspective
3.69 / 6.86 s, with zero 507s. Crop was faster than the first fix, while
Rotate and Perspective were slower in this single repeat.

In a separate combined-edit run on the same Sony at 100%, exact picture times
(Denoise off / Clean Grain on) were Rotate 4.35 / 11.21 s, large Crop
2.38 / 8.03 s, Perspective 3.16 / 7.44 s, and a fully visible small Crop
0.53 / 0.71 s. Opposite-edge pans settled in 0.61 / 0.79 s. Both lane
round trips, the luminance local, 31%, and small-crop Fit passed with no
natural 507s. An injected 507 during an SDR lane switch recovered in 4.32 s
without a whole-frame CPU retry. These timings are not a matched benchmark.

[Repeat cold sweep](../../codebase/output/grade-sweep/sony-geometry-round2.json) ·
[Combined-edit trace and screenshots](../../codebase/output/overnight/geometry-review/)

**Patch-first follow-up (`787754f2` plus working-tree changes):** The current
sharp tiles now replace the old geometry before the viewer changes size.
A fully visible crop does not need a background image. On an edge pan that
needs one, sharp tiles draw first; the optional softer background then uses the
standard 1600 px source level instead of building a custom level. The first
far pan can briefly show a blank area while the new tiles arrive; it does not
show any of the old geometry at the new position.

| Exact picture at 100% | Round 1, Denoise off | Round 2, off / Clean Grain | Patch-first, off / Clean Grain |
| --- | ---: | ---: | ---: |
| Rotate | 1.87 s | 4.35 / 11.21 s | 0.74 / 7.52 s |
| Large Crop | 1.61 s | 2.38 / 8.03 s | 0.67 / 6.32 s |
| Perspective | 2.25 s | 3.16 / 7.44 s | 0.64 / 6.16 s |
| Small Crop | — | 0.53 / 0.71 s | 0.28 / 0.50 s |

The first far pan with Denoise off presented sharp tiles in 0.70 s. The
opposite-edge Clean Grain pan submitted sharp tiles in 0.93 s; no fresh grain
calibration was recorded for that pan. Both HDR/SDR round trips passed, as did
a Rotate while viewing SDR. The 31% step took 1.12 s, and explicit Full at Fit
took 0.12 s on the small crop, using native tiles rather than a full-image
source stream. There were no natural 507s. Two injected 507 responses during
a Denoise-off toggle recovered in 4.21 s with no whole-image CPU retry.

These are single runs, not a matched benchmark; for example, a heavily loaded
run showed 3.16 s for Rotate with Denoise off. This check does not establish a
new memory peak or scope timing. Clean Grain calibration accounted for
6.36 of the 7.52 s Rotate (18 native chunks). A crop changes the samples and
their boundary neighbours; a warp changes both the noise and its correlation
between pixels. Unwarped or visible-only calibration could save time but would
generally produce different pixels, so the fit stays keyed to the geometry.

[Patch-first trace and screenshots](../../codebase/output/overnight/geometry-review-r3-confirmed/) ·
[Immediate edge pan](../../codebase/output/overnight/geometry-review-r3-confirmed/04-off-pan-far-in-flight.png)

**Round 4 (MacBook Neo, not timed):** At 100% with non-neutral geometry, the
sharp patch now draws first after geometry changes, grade edits, lane changes,
and pans. When only part of the photo is visible, a separate 1600 px background
render starts after the patch is shown. It does not hold up foreground renders
or scopes, and new interaction cancels it. An immediate far pan can still show
a blank area if that background is not ready; it must not reuse old geometry.
Electron launched, but its Python backend could not start because macOS had
exhausted POSIX semaphores (`Errno 28` with 137 GiB free). No Round 4 timings or
screenshots were captured; the numbers and images above are from Round 3.

**Round 5 (November 24, 2026):** The sharp patch still draws first. The
1600 px whole-picture fill now waits until the renderer is idle and does not
share GPU working buffers with foreground pictures, scopes or the navigator.
New work cancels it rather than waiting for it to finish. Panning inside the
sharp patch keeps the fill. An immediate far pan can briefly expose blank
space instead of showing the old geometry.

Real Electron at 100% on the 42 MP Sony `_DSC7970.ARW` with Lens Auto,
same MacBook Neo, 1408 × 794 window and shared GPU lock. Because the host
was out of POSIX semaphores, a test-only shim replaced the Library EXIF
pause event. Times from input to first exact HDR picture, in seconds:

| Action | R3 Denoise off | R5 Denoise off | R3 Clean Grain | R5 Clean Grain |
| --- | ---: | ---: | ---: | ---: |
| Rotate | 0.74 | 1.38 | 7.52 | 11.60 |
| Large crop | 0.67 | 0.96 | 6.32 | 7.69 |
| Perspective | 0.64 | 0.64 | 6.16 | 9.02 |

These are individual runs on different worktree snapshots, not a controlled
benchmark. Round 5 was slower in five of six samples. The exact picture after
an immediate far pan or a double pan took 1.55–1.63 s from the last movement.
The later fill arrived 5.36–6.71 s from the first movement with Denoise off.

Histogram bins, peak, normalization and clipping matched with the fill on
and off in HDR (with and without Clean Grain) and SDR (with Clean Grain).
An injected Reset memory refusal kept the previous picture and cleared the
temporary Straighten transform; the automatic retry drew exact at 100%
after 4.00 s. Fit and 31% worked. A separate retry at 99% reached the backend
but hit the host limit for that full-frame route (3.41 GiB needed, 2.96 GiB
available); the viewer was not stuck waiting for geometry.

[Round 5 report and screenshots](../../codebase/output/overnight/geometry-review-r5/report.md) ·
[Main trace](../../codebase/output/overnight/geometry-review-r5/results.json) ·
[Histogram A/B](../../codebase/output/overnight/geometry-review-r5/scope-confirm/results.json) ·
[Reset retry](../../codebase/output/overnight/geometry-review-r5/reset-confirm/results.json)

**Round 6 (November 24, 2026):** With Lens Auto and 1.3° Rotate, 75%, 90%,
and 99% all select the Sony's 7968 px processing step. From Fit, all six
checks (Denoise off and Clean Grain) painted the current visible area at
native resolution with no HTTP 507s. The existing actual-size small-crop
path still paints the sharp picture first. The 65% lower processing step
is unchanged; an exploratory run there still hit a whole-proxy memory refusal.

A settled scope change cancelled a live fill before waiting for its GPU
resources. In a test that held the fill just before painting, the cancellation
took about 0.1 ms and the new scope appeared in about 58 ms. The fill reported
51.7 MB of temporary GPU textures without asking the export worker to yield.

The Sony's full-source export used the CPU even at idle because of its
3.41 GiB memory estimate. A matched pair of GPU exports from a 3000 px JPEG
gave 3.44 s at idle and 3.69 s with the fill held live; the GPU portion was
2.10 s and 2.07 s, respectively. Neither export was asked to yield. This
checks scheduling, not throughput. During a separate export, foreground
Rotate and pan did take priority and the export finished on the CPU.

One cold/warm check per action using the repeated Round 5 timing setup:

| Edit | Off, cold / warm | Clean Grain, cold / warm |
| --- | ---: | ---: |
| Rotate | 0.63 / 0.59 s | 8.90 / 0.73 s |
| Large Crop | 0.30 / 0.29 s | 2.85 / 0.23 s |
| Perspective | 0.59 / 0.57 s | 8.42 / 0.64 s |

No slowdown stood out against the repeated Round 5 measurements; one pair
per action cannot establish a speed change. The first Clean Grain fit still
dominates cold Rotate and Perspective.

[Round 6 app trace](../../codebase/output/overnight/geometry-review-r6/results.json) ·
[Round 6 export trace](../../codebase/output/overnight/geometry-review-r6/export/results.json) ·
[Round 6 timing runs](../../codebase/output/overnight/geometry-timing-r6/) ·
[Round 5 repeated timings](../../codebase/output/overnight/geometry-timing-r5/report.md)

## November 23, 2026 — Grade Film Look edits and exact grain at zoom

MacBook Neo (A18 Pro, 8 GB), real Electron at 1408 × 794 points and 2×,
under the shared GPU lock. Warm IMG_3129.CR2 at 31% zoom, 1841 × 1229
processing pixels, HDR Grade. The recipe was reconstructed with Vision3,
2383, grain 23.6, halation 3.6 and Black Pro-Mist 1/8. The baseline is
`e0acf2a9`. The intermediate column has the discrete-edit and scope fix.
The final column includes slider scheduling and exact grain pruning. The
exploratory timing tolerance is 20% due to window and app activity.
Click timings end at the first exact presentation for the current edit.
Release timings start at pointerup.

| Action | Baseline | Discrete-edit fix | Final |
| --- | ---: | ---: | ---: |
| Film Look on, zoomed | 6.31 s | 3.28 s | 3.17 s across two warm toggles |
| Tone eye, zoomed | 6.41 s | 3.35 s | 3.18 s |
| Halation input, zoomed | 6.30 s | 3.35 s | 3.21 s |
| Film Look on with grain disabled, zoomed | 4.27 s | 2.26 s | 2.24 s with the matched recipe |
| Film Look off, zoomed | 46–49 ms | 163–174 ms | 156–169 ms |
| Film Look on at Fit, feedback then exact | 24 / 141 ms | 23 / 143 ms | 13 / 132 ms |
| Grain drag release at the value already rendering | — | 6.17 s, five foreground attempts and two complete tile passes | 2.88 s, one foreground attempt and one complete tile pass |
| Grain drag release at a new value | — | 6.10 s, five foreground attempts and two complete tile passes | 5.91 s, two foreground attempts and two complete tile passes |

The settled zoomed edits produced one foreground tile pass and one settled
scope request. The whole-frame follow-up reused all 12 tiles. The intermediate
slider run provides the matched release-to-Ready comparison and retains the
old slider behavior. One final Film Look toggle was interrupted by an Electron
display-state update. Its 6.19 s trace was repeated twice once the display
had settled.
[Intermediate trace](../../codebase/output/film-look-grade-diagnostic/render-path-part1-scope.json)
[Final trace](../../codebase/output/film-look-grade-diagnostic/render-path-final.json)
[Warm repeats](../../codebase/output/film-look-grade-diagnostic/render-path-final-warm.json)
[Matched grain-disabled run](../../codebase/output/film-look-grade-diagnostic/render-path-final-warm-grainless.json)

The follow-up check on the same Mac and recipe repeated Film Look on at
3.17 s and the same-value grain release at 2.88 s. With Faster dragging
enabled, continuous slider input presented two softer frames (at 0.92 s
and 1.56 s), cancelled the pending coarse work on release and showed the
exact frame 3.24 s after release.
[Follow-up trace](../../codebase/output/film-look-grade-diagnostic/render-path-final-warm-review.json)

After the brush and release fixes, the same Mac, photo, zoom and Film Look
recipe showed the Film Look On picture in 3.31 s (within the 20% tolerance).
With a painted brush adjustment selected, three `]` presses saved the larger
brush without a GPU draw or scope refresh. Changing adjustment opacity to 60%
showed one exact zoomed picture in 3.29 s and one settled scope at 3.83 s.
The later whole-frame catch-up took 16 ms from draw to presentation.
[Brush and release trace](../../codebase/output/film-look-grade-diagnostic/brush-release-electron.json)

The 512 px tiles used a 104 px halo and processed 4.05 million pixels for a
2.26 million-pixel picture. Warm full-look timing was 3.11–3.18 s. Turning
off grain took 2.20 s. Turning off mist took 0.66–0.68 s and reduced the halo
to 12 px. Turning off halation took 3.10 s with mist still on. Halation with
stock and both mist and grain off took 30 ms versus 28 ms for stock alone and
23 ms with stock bypassed. Each tile with mist runs one extract and 27
horizontal/vertical blur pairs before applying diffusion. The CPU encoded
the 12 tiles in about 3–7 ms. The 32 KiB peak readback spent roughly 3.1 s
waiting for the queued graph to complete. Per-pass timestamp intervals
overlapped or included queued work on this GPU, so feature costs come from
matched wall-clock probes. The GPU processing scale was 0.353 in this
fixture, so exact grain drew nine spatial samples over three colour layers
for every pixel.

Pruning impossible grain candidates in the Grade tile shader kept all
18,100,712 bytes and the measured peak identical in the production
before/after compare. Repeated isolated renders used the exact same grain
samples. Full look render time fell from a 3.18 s median to 2.96 s. With
mist off it fell from 663 to 553 ms. The production pair measured 3.14 to
3.10 s. In two additional byte-exact pairs, a silver grain map at 1000 px
and a 1841 px single-sample native-scale simulation exercised the same
pruning. Native-scale colour grain with scan sharpening took 92 to 62 ms
in that probe. Tile-size probes at 256, 768 and 1024 px took 5.54, 2.60 and
2.36 s. The latter two matched pixels and peak on this photo with tile
scratch of 69 and 109 MB versus 37 MB at 512 px. The shipping tile size
remains 512 px.
[Stage and tile probe](../../codebase/output/film-look-grade-diagnostic/grain-profile.json)
[Matched pixel and timing comparison](../../codebase/output/film-look-grade-diagnostic/grain-profile-compare.json)

The Python grain profile used a deterministic 256 × 256 RGB patch on the
same Mac. CPU native uses one sample and took 48 ms. Most profiled time was
in the band splat (31 ms of 47 ms). CPU proxy scale 0.31 used 16 samples and
took 3.59 s, mostly in cell construction and allocation, hashing and band
splats. CPU export uses the native one-sample kernel.
[CPU grain profile](../../codebase/output/film-look-grade-diagnostic/cpu-grain-profile.json)

## November 23, 2026 — Grade Film Look warm zoom

MacBook Neo (A18 Pro, 8 GB, Electron 1408 × 794 at 2×), uncommitted change
on `a6c626c6`. On IMG_3129.CR2 with the saved Copy 1 Film Look and grain,
three warm zooms at the same processing size (1841 px) completed in
1.1–2.7 ms from input to the zoom handler returning. The same-machine
baseline took 494–505 ms. The histogram starts after 200 ms of quiet and
waits for foreground rendering. It appeared 0.72–3.99 s after the single
zooms and 0.91 s after the last of five rapid steps, with one pass for the
sequence. The settled values matched a separate refresh. An Exposure edit
immediately after zoom produced an updated histogram.
[Timing evidence](../../codebase/output/film-look-grade-diagnostic/zoom-quiet-timing.json)
After the review fixes, a rerun (direct GPU route, so not like-for-like with
the tiled run above) measured 2.6–7.2 ms per warm zoom and one histogram
refresh 259 ms after the last of five rapid steps.
[Final timing evidence](../../codebase/output/film-look-grade-diagnostic/zoom-quiet-review-timing.json)

## November 23, 2026 — MacBook Neo Grade-open sharing & native encoder probe (Steps 5–6)

MacBook Neo (A18 Pro, 8 GB), macOS 27, real unpackaged Electron app
(`1408 × 794`) under the shared GPU lock. Step 5 keeps large (`>= 256 MiB`)
Grade source frames in read-only scratch files and shares Grade's original
decoded pixels and authored SDR reference with the batch worker by hardlink (or
spill copy) when the source file and decode recipe match (ignoring Auto Lensfun
resolved profile/database labels). Continuous 1 Hz whole-app physical-footprint
sampling across every run (resilient to transient macOS exiting-child `EPERM`
races). Decimal GB.

| Source and profile (same photo open in Grade) | Format | Wall time | Whole-app peak | Peak process split | Shared source / outcome |
| --- | --- | ---: | ---: | --- | --- |
| 42 MP Sony A (1920 px + frame, `export-speed-app.js`) | `avif_gain_map` | 135.33 s (was 137.3 s) | **1.655 GB** (was 5.04 GB, -3.39 GB) | Electron 0.77 + worker 0.73 + backend 0.15 GB | File-backed Grade; 0 trims, 0 Grain reclaims; golden SHA-256 exact (`ff3961ee9b4e…`); `maxGapS` 0.27 s |
| 42 MP Sony A-native (34 MP cropped) | `avif_gain_map` | 163.60 s | **3.190 GB** | `avifgainmaputil` 1.81 + Electron 0.98 + worker 0.23 + backend 0.17 GB | `sharedSource: true`; exact SHA-256 (`2ad132186e81…`); `maxGapS` 0.28 s |
| 42 MP Sony Max (34 MP, **all stages on**) | `avif_gain_map` | 345.95 s | **3.951 GB** (was 9.963 GB fail headless) | `avifgainmaputil` 2.10 + Electron 1.45 + worker 0.23 + backend 0.18 GB | `sharedSource: true`; exact SHA-256 (`9be69993101b…`); `maxGapS` 0.26 s |
| 61 MP synthetic EXR A-native | `jpegxl_hdr` | 159.37 s | **3.527 GB** | backend 2.36 + Electron 1.03 + worker 0.14 GB | `sharedSource: true`; `maxGapS` 0.26 s |
| 100 MP synthetic EXR A-native | `jpegxl_hdr` | 348.42 s | 4.910 GB (3.587 GB headless) | backend 2.55 + worker 1.42 + Electron 0.94 GB | `sharedSource: true`; `maxGapS` 0.29 s (batch worker 1.43 GB; Grade interactive 100 MP preview/mask caches held 2.55–2.90 GB in backend) |
| 100 MP synthetic EXR A-native | `sdr_jpeg` | 299.08 s | 5.269 GB (3.577 GB headless) | backend 2.95 + worker 1.42 + Electron 0.90 GB | `sharedSource: true`; `maxGapS` 0.38 s (same Grade 100 MP backend retention; direct EXR `share_grade_source` unit check exact SHA-256) |

**Step 6 — Native encoder memory probe (no code or output-byte changes):**
Bundled `avifgainmaputil 1.4.1 (libaom 3.13.2)`, `avifdec` and `avifenc` measured
directly on 42 MP, 61 MP and 100 MP Y4M pairs (decimal GB):

| Resolution | `avifgainmaputil combine` single → `--grid` | `avifdec` single → `--grid` | `avifgainmaputil tonemap` single → `--grid` | Notes |
| --- | ---: | ---: | ---: | --- |
| 42 MP (`7968 × 5320`) | 2.472 → 2.490 GB (`4×2`) | 3.223 → 0.574 GB | 2.234 → 1.670 GB | Fits under 4 GB with app + Grade |
| 61 MP (`9600 × 6354`) | 3.449 → 3.437 GB (`4×4`) | 4.617 → 0.509 GB | 3.187 → 2.321 GB | Encoder alone 3.45 GB (~4.3–4.5 GB with Electron + Grade); `avifenc -j 1/2/all` flat at 1.31–1.33 GB (`-j 1` 13.47 s vs `-j all` 4.47 s, changes bytes) |
| 100 MP (`12000 × 8334`) | **5.539 → 5.626 GB** (`4×4`) | 7.542 → 0.827 GB | 5.226 → 3.802 GB | Exceeds 4 GB on encoder alone; `ultrahdr_app` also enforces an upstream `8192 × 8192` hard cap |

`avifgainmaputil` has no `--jobs` flag and holds both full Y4M frames plus gain-map
buffers in RAM before grid tiling, so no byte-identical CLI flag reduces `combine`
peak memory. Bringing 61–100 MP native AVIF under 4 GB requires either warning/guiding
8 GB machines toward HDR JPEG XL (already 3.53 GB at 61 MP with Grade open, 3.59 GB
at 100 MP headless) or a Steve-approved custom tiled-grid libavif encoder (changes
AVIF bytes).

## November 23, 2026 — MacBook Neo staged strip pipeline (Step 4)

MacBook Neo (A18 Pro, 8 GB), macOS 27, headless one-worker CPU batch and real
Electron app (`1408 × 794`) under the shared GPU lock. Step 4 on `c080f8f5`
moves channel-by-channel geometry, disk-backed spatial masks, Detail (Texture,
Clarity, Sharpen), Local Adjustments, Lens Filter, Film Resolution, Halation,
fused Film Grain + Stock, Scan Sharpening, Look Strength, Image Structure, and
Vignette onto a 2-file ping-pong disk-backed strip pipeline, and reuses the
pre-compression HDR frame for `linked_to_hdr` SDR. Decimal GB.

| Source and profile | Format | Step 0 → Step 4 wall time | Step 0 → Step 4 peak | Result / SHA-256 |
| --- | --- | ---: | ---: | --- |
| 42 MP Sony A (1920 px + frame, headless) | `avif_gain_map` | 105.71 → 101.90 s | 6.423 → **2.091 GB** (-4.33 GB) | Golden SHA-256 exact (`ff3961ee9b4e…`) |
| 42 MP Sony A (**real app, Grade open**) | `avif_gain_map` | 137.3 → 166.1 s | 5.04 → **2.432 GB** (-2.61 GB) | Golden SHA-256 exact; 0 trims, 0 Grain reclaims; worker 0.62 GB |
| 42 MP Sony A-native (34 MP cropped) | `avif_gain_map` | 117.51 → 121.81 s | 6.783 → **2.703 GB** (-4.08 GB) | Exact SHA-256 (`2ad132186e81…`); worker 0.65 + encoder 1.98 GB |
| 42 MP Sony Max (34 MP, **all stages on**) | `avif_gain_map` | 245.11 s (fail) → 253.68 s | 9.963 → **3.273 GB** (-6.69 GB) | Exact SHA-256 (`9be69993101b…`); worker 0.81 + encoder 2.39 GB |
| 42 MP Sony B (native) | `avif_gain_map` | 28.61 → 30.87 s | 3.662 → **3.187 GB** (-0.48 GB) | Golden SHA-256 exact (`ccfeedf49d0e…`) |
| 61 MP synthetic EXR A-native | `jpegxl_hdr` | — → 122.92 s | — → **2.578 GB** | Exported natively (`56e1385cd4b8…`) |
| 100 MP synthetic EXR A-native | `sdr_jpeg` | — → 171.68 s | — → **3.577 GB** | Exported natively (`16ec18613dac…`; peak in `geometry`) |
| 100 MP synthetic EXR A-native | `jpegxl_hdr` | — → 209.93 s | — → **3.587 GB** | Exported natively (`424f840e375b…`; peak in `geometry`) |

## November 23, 2026 — MacBook Neo bounded B&W, HSL and output finishing (Step 3)

MacBook Neo (A18 Pro, 8 GB), macOS 27, headless one-worker CPU batch under the
shared lock. Step 3 on `95c10725` extends bounded strips to guided Black &
White, Global HSL (`shared_selection` with frame-aligned halo), whole-channel
Lanczos resize, haloed output multiscale sharpening, highlight compression,
streaming photo framing, and in-place watermark patching. Shifted `roll`
windows and Pillow banded `box=` Lanczos both altered pixel bits, so roll stays
whole-frame until Step 4's shared channel-by-channel geometry stage and resize
uses whole-channel Pillow. Decimal GB.

| Source and profile | Format | Wall time | Peak footprint | Result |
| --- | --- | ---: | ---: | --- |
| 42 MP Sony A (1920 px + frame) | `avif_gain_map` | 97.22 s | — | Golden SHA-256 unchanged (`ff3961ee9b4e…`) |
| 42 MP Sony B (native) | `avif_gain_map` | 31 s | — | Golden SHA-256 unchanged (`ccfeedf49d0e…`) |
| 100 MP EXR + Clean Grain + B&W + Global HSL + Sharpen + Frame + Watermark | `sdr_jpeg` | 234.02 s | **2.525 GB** | Exported natively (render 1.75 GB; `develop_raw` 2.52 GB) |
| 100 MP EXR + Clean Grain + B&W + Global HSL + Sharpen + Frame + Watermark | `jpegxl_hdr` | 274.72 s | **2.719 GB** | Exported natively (render < 1.7 GB; encode 2.72 GB) |

## November 23, 2026 — MacBook Neo file-backed export memory (Step 2)

MacBook Neo (A18 Pro, 8 GB), macOS 27, headless one-worker CPU batch under the
shared lock. Step 2 on `420d212b`; same sources, grades and presets as Steps
0–1. Figures are decimal GB. After an initial test with `MallocLargeCache=0`
and per-row unbuffered tile writes regressed wall time by 30–45% (Profile A
123.33 s), Step 2 keeps the normal macOS allocator, uses writable scratch
mappings closed before readback, writes large (>= 256 MiB) EXR/TIFF/RAW loads
directly into file-backed storage, routes HDR/SDR JXL and Ultra HDR through
file-backed delivery, and releases batch sources before the final encode.

| Source and format | Step 0 → Step 2 wall time | Step 0 → Step 2 peak | Result |
| --- | ---: | ---: | --- |
| 42 MP Sony A, AVIF (1920 px + frame) | 105.71 → 96.80 s (-8.4%) | 6.423 → 3.804 GB (-2.62 GB) | Golden SHA-256 unchanged (`ff3961ee9b4e…`) |
| 42 MP Sony B, AVIF (native) | 28.61 → 31.94 s | 3.662 → 3.170 GB (-0.49 GB) | Golden SHA-256 unchanged (`ccfeedf49d0e…`); worker during encode 1.16 → 0.65 GB |
| 42 MP Sony B, Ultra HDR JPEG | 19.95 → 22.38 s | 3.986 → 2.943 GB (-1.04 GB) | Same SHA-256 (`6837353d3464…`); worker during encode 2.02 → 0.98 GB |
| 42 MP Sony B, HDR JPEG XL | 28.79 → 32.02 s | 4.157 → 1.758 GB (-2.40 GB) | Same SHA-256 (`c8f0b6a1e578…`); now uses bounded strips |
| 42 MP Sony B, SDR JPEG | 14.44 → 16.47 s | 2.534 → 1.711 GB (-0.82 GB) | Same SHA-256 (`25dfd32eba69…`) |
| 100 MP synthetic EXR B, HDR JPEG XL | 74.42 → 76.00 s (+2.1%) | 6.951 → 2.521 GB (-4.43 GB) | Same SHA-256 (`15d617854a59…`) |
| 100 MP synthetic EXR B, SDR JPEG | 44.34 → 50.03 s | 4.725 → 2.528 GB (-2.20 GB) | Same SHA-256 (`cd4f347d406f…`); denoise 4.66 → 1.71 GB |
| 192 MP TIFF B, SDR JPEG | 89.77 s (failed) → 95.66 s (exported) | 7.434 → 4.089 GB (-3.35 GB) | Exported and passed Pillow verify (`7e2eaad36b47…`) |

The Mac probe confirmed that file-backed `mmap("w+")` charges only ~0.2 MB to
macOS `phys_footprint`, while macOS `DefaultMallocZone` retains freed large
heap allocations and ignores `malloc_zone_pressure_relief`. Bypassing the heap
for large decoded sources avoids polluting that cache without paying the
~30–38% page-fault penalty of `MallocLargeCache=0`. Evidence: `step2b-*-run.json`
under `codebase/output/export-memory-2026-11-23/`.

In Electron on the same Mac, the saved `DSC04375` 4000 px Ultra HDR export,
full-size Proof and decode took 15.11 s on GPU and 18.60 s on forced CPU.
Proof matched its export byte for byte on each route; both decoded to 1008.58
nits against the 1000-nit target (within the 1% encoded allowance). Evidence:
`codebase/output/gpu-delivery-ceiling/1795399332012/result.json`.

## November 23, 2026 — MacBook Neo whole-frame export memory (Step 1)

MacBook Neo (A18 Pro, 8 GB), macOS 27, headless one-worker batch under the
shared lock; Sony 42 MP `_DSC7970.ARW`, AVIF gain map, same grades and presets
as Step 0. Step 1 is the working tree on `bcd6c16a`. Decimal GB.

| Profile | Wall time, Step 0 → Step 1 | Process tree peak | Worker peak | Worker during `encode/encode` | SHA-256 |
| --- | ---: | ---: | ---: | ---: | --- |
| A — 34 MP cropped, 1920 px + frame | 105.71 → 89.35 s (-15.5%) | 6.423 → 4.390 GB (4.167 GB at 2 workers) | 6.356 → 4.323 GB | 4.763 → 2.591–2.668 GB | unchanged (`ff3961ee9b4e…`) |
| B — native size, bounded strips | 28.61 → 29.10 s | 3.662 → 3.689 GB | 2.301 → 2.425 GB | 1.163 → 1.166 GB | unchanged (`ccfeedf49d0e…`) |
| Max — 34 MP, all creative + finishing stages | 245.11 s (failed) → 193.65 s (exported) | 9.963 → 5.592 GB (-4.37 GB) | 9.896 → 5.526 GB | — → 4.191 GB (+2.40 GB encoder) | exported (`9be69993101b…`) |

After shrinking Film Grain's row band dynamically to keep all six CPU cores
active inside the 192 MiB scratch cap, Profile A dropped from 105.71 s to
89.35 s (fused Film Grain + Stock 52.5 s across both lanes vs 53.9 s separate
before Step 0; Tone & Colour 12.5 → 5.1 s; Vignette 1.9 → 0.54 s) while
keeping the golden SHA-256 identical. Profile Max dropped 4.37 GB (removing
the float64 Global HSL spike) and now completes framing and AVIF encoding.
The remaining Profile A / Max whole-frame buffers (Geometry, Masks, Detail,
Halation, Framing) and worker encode-time retention are addressed in Steps 2–4.

## November 23, 2026 — MacBook Neo export memory baselines (Step 0)

MacBook Neo (A18 Pro, six cores, 8 GB), macOS 27, AC power, `feat/denoise-v1`
after the Step 0 review fixes and single-worker `< 16 GB` batch default.
Headless batch export through `tools/export_speed_profile.py` under the shared
GPU lock, with 4 Hz process-tree sampling and per-stage peak attribution
(decimal GB; no Electron window).

* **2-photo batch (42 MP Sony `_DSC7970.ARW`, Profile B native AVIF)**:
  `parallel=2` (old `< 16 GB` default) 47.26 s, **6.482 GB** peak (two
  `avifgainmaputil` helpers overlapping at 4.79 GB); `parallel=1` (new default)
  57.59 s, **3.687 GB** peak, identical SHA-256 `ccfeedf49d0e...`.

| Source & profile | Format | Wall time | Peak footprint | Dominant stage & process split | Outcome / SHA-256 |
| --- | --- | ---: | ---: | --- | --- |
| Sony 42 MP, Profile A (1920 px + frame) | `avif_gain_map` | 105.71 s | 6.423 GB | `sdr/tone_colour` (worker 6.36 GB; `avifgainmaputil` 0.16 GB) | exported, `ff3961ee9b4e...` (golden) |
| Sony 42 MP, Profile A-native (34 MP cropped) | `avif_gain_map` | 117.51 s | 6.783 GB | `sdr/tone_colour` (worker 6.72 GB; `avifgainmaputil` 1.98 GB) | exported, `2ad132186e81...` |
| Sony 42 MP, Profile Max (34 MP, all stages on) | `avif_gain_map` | 245.11 s | 9.963 GB | `sdr/tone_colour` (worker 9.90 GB, float64 Global HSL) | failed at framing (out of available RAM) |
| Sony 42 MP, Profile B (bounded strips) | `avif_gain_map` | 28.61 s | 3.662 GB | `encode/encode` (worker 1.16 + `avifgainmaputil` 2.46 GB) | exported, `ccfeedf49d0e...` (golden) |
| Sony 42 MP, Profile B | `jpeg_ultrahdr` | 19.95 s | 3.986 GB | `encode/encode` (worker 2.02 + `ultrahdr_app` 1.93 GB) | exported, `6837353d3464...` |
| Sony 42 MP, Profile B | `jpegxl_hdr` | 28.79 s | 4.157 GB | `encode/encode` (worker 4.09 GB; whole-frame path) | exported, `c8f0b6a1e578...` |
| Sony 42 MP, Profile B | `sdr_jpeg` | 14.44 s | 2.534 GB | `sdr/denoise` (worker 2.47 GB) | exported, `25dfd32eba69...` |
| Synthetic 61 MP EXR (`9600×6354`), Profile B | `avif_gain_map` | 49.34 s | 5.094 GB | `encode/encode` (worker 1.34 + `avifgainmaputil` 3.70 GB) | exported, `304f938e8cd4...` |
| Synthetic 61 MP EXR, Profile B | `jpeg_ultrahdr` | 29.61 s | 3.273 GB | `encode/encode` (worker 2.54 + `ultrahdr_app` 0.67 GB) | failed (`ultrahdr_app` hard cap `8192×8192`) |
| Synthetic 61 MP EXR, Profile B | `jpegxl_hdr` | 40.53 s | 4.877 GB | `encode/encode` (worker 4.81 GB; whole-frame path) | exported, `361791288a0a...` |
| Synthetic 61 MP EXR, Profile B | `sdr_jpeg` | 25.51 s | 3.248 GB | `sdr/denoise` (worker 3.18 GB) | exported, `7c493e8c4001...` |
| Synthetic 100 MP EXR (`12000×8334`), Profile B | `avif_gain_map` | 91.85 s | 7.247 GB | `encode/encode` (worker 1.91 + `avifgainmaputil` 5.84 GB) | exported, `8828ab35874b...` |
| Synthetic 100 MP EXR, Profile B | `jpeg_ultrahdr` | 58.46 s | 4.551 GB | `hdr/denoise` (worker 4.49 GB) | failed (`ultrahdr_app` hard cap `8192×8192`) |
| Synthetic 100 MP EXR, Profile B | `jpegxl_hdr` | 74.42 s | 6.951 GB | `hdr/output_finishing` (worker 6.88 GB; whole-frame path) | exported, `15d617854a59...` |
| Synthetic 100 MP EXR, Profile B | `sdr_jpeg` | 44.34 s | 4.725 GB | `sdr/denoise` (worker 4.66 GB; `develop_raw` 3.26 GB) | exported, `cd4f347d406f...` |
| Real 192 MP `pano_192mp.tif` (`16000×12000`), Profile B | `sdr_jpeg` | 89.77 s | 7.434 GB | worker render + Pillow validation | failed (`MAX_IMAGE_PIXELS` bomb guard during JPEG verify) |

## November 22, 2026 — MacBook Neo CPU AVIF export with Clean Grain

MacBook Neo (A18 Pro, six cores, 8 GB), macOS 27, AC power, `feat/denoise-v1`
from `a654d7f9`. Headless batch export through `BatchExports` and its isolated
worker, the same code the app runs, timed by `tools/export_speed_profile.py`
under the shared GPU lock. A disposable copy of the 42 MP Sony `_DSC7970.ARW`.
Peak is the sampled Apple physical footprint of the export process tree
(driver, worker and encoder; no Electron window), in decimal GB.

* **Profile A**: the Santorini recipe from
  `codebase/tests/fixtures/export-speed/` unchanged (its crop gives
  7206 × 4706 on this photo), `play_raw` preset: AVIF gain map, 1920 px long
  edge, frame. Whole-frame CPU path.
* **Profile B**: the photo's own grade with Clean Grain Small in HDR and SDR,
  native-size AVIF gain map, no frame. Bounded strip path.

| Profile | Build | Wall time | Peak footprint | AVIF SHA-256 |
| --- | --- | ---: | ---: | --- |
| A | Baseline `a654d7f9`, three runs | 147.9–156.5 s | 6.12–6.51 GB | `ff3961ee9b4eaccd969ee9844459961474e866a32b6bf8e5be5e0159e67a04a9` |
| A | After `928e7414`, three runs | 99.6–106.3 s | 5.90–6.15 GB | same |
| B | Baseline `a654d7f9`, three runs | 29.8–34.0 s | 3.80–3.81 GB | `ccfeedf49d0e88dd81ad286fd53e2e89a57e2d1e388ff50bb835318002dc5c05` |
| B | After `8b300c10`, three runs | 26.7–28.5 s | 3.67–3.70 GB | same |

Profile A's peak is the worker alone (6.44 GB at about 90 s, the start of the
SDR rendition), so this export already exceeded the 4 GB whole-app ceiling
before any change, and still does (open in the Export and Proof PRD).
Every change kept both files byte-identical. A first Y4M version that
converted six bands ahead raised Profile B's peak to 4.00–4.05 GB and was
replaced by splitting each band's rows.

Stage time from the `export_timing` records, seconds, HDR + SDR (after:
mean of the three runs):

| Stage | Profile A before | Profile A after | Profile B before | Profile B after |
| --- | ---: | ---: | ---: | ---: |
| Film Grain | 31.5 + 32.2 = 63.7 | 15.6 + 15.7 = 31.3 | — | — |
| Film stock | 11.7 + 11.5 = 23.2 | 11.6 + 11.0 = 22.6 | — | — |
| Tone and colour | 6.0 + 7.2 = 13.2 | 5.4 + 7.0 = 12.5 | 0.2 + 0.3 | 0.2 + 0.3 |
| Brush mask | 5.3 + 5.5 = 10.8 | 4.8 (once) | — | — |
| Detail | 4.1 + 5.0 = 9.1 | 3.2 + 3.2 = 6.4 | — | — |
| Geometry | 3.1 + 4.9 = 8.0 | 3.0 (once) | 0 | 0 |
| Halation | 3.2 + 3.8 = 7.0 | 1.9 + 1.9 = 3.8 | — | — |
| Clean Grain (model and Grain) | 5.9 (shared) | 5.7 (shared) | 7.8 (shared) | 6.4 (shared) |
| Local stack | 1.8 + 2.2 = 4.0 | 1.6 + 1.7 = 3.3 | — | — |
| Vignette | 1.0 + 1.5 = 2.5 | 1.0 + 0.9 = 1.9 | — | — |
| Strip render | — | — | 0.7 + 2.5 = 3.3 | 0.6 + 2.2 = 2.8 |
| RAW development | 3.8 | 4.0 | 4.5 | 3.8 |
| Output finishing, compression, framing | 1.4 | 1.4 | 0 | 0 |
| Y4M preparation | 0.3 | 0.2 | 4.2 | 2.0 |
| Encoder | 1.2 | 1.1 | 12.1 | 11.1 |
| Validate and metadata | 0.1 | 0.1 | 0.7 | 0.6 |
| Unattributed | 0.1 (0.09%) | 0.1 (0.09–0.12%) | 0.3 (0.99%) | 0.04–0.14 (0.16–0.51%) |

Film stock and Clean Grain already ran on the CPU pool; tone and colour is a
dozen separate steps, none above 5% of the wait. Steps 4a–4d were Film Grain
on up to six workers in 32-row chunks, the SDR geometry pass and brush mask
done once, no halation map unless shown, and exact parallel box blurs and
Y4M band conversion.

Progress (headless batch, 0.1 s polling of the queue): never backwards in
any run. Profile A longest pause 1.08 s in both runs after the overrun fix
(`d5492b37`; up to 2.12 s before it), 5% at 2.1 s (2% of the wait);
Profile B longest pause 1.1–1.3 s, 5% at 2.0–2.1 s (7–8% of the wait).

**Real app, Profile A with the same photo open in Grade**
(`tests/performance/export-speed-app.js`, unpackaged Electron at
1408 × 794, `02add6cf`): 137.3 s from Export to finished (131.9–137.3 s over
three runs), whole-app peak 5.04 GB (4.97–5.17 GB, sampled once a second),
AVIF SHA-256 equal to the headless file. The Export page and status bar never
went back, longest pause 0.31 s (the page polls every 0.5 s), 5% at 2.8 s
(2% of the wait). Memory: cache trims with 40 MB, 12 MB and 0 MB of
rebuildable cache, then `cache_trim_paused` and silence through the end of
the export and one more cool-down (`budget_pressure`, OS pressure none);
Grade's Grain reclaim twice, then none. Before the guard's second revision
the same run logged 3 trims and 5–6 Grain reclaims spread over the export.

## November 22, 2026 — Windows private commit

Windows PC, Ryzen 5 7600 and GeForce RTX 4070 Ti, unpackaged Electron at
2560 × 1440 under the shared GPU lock. Fixed 6 GB whole-app default
with the private-commit implementation in `2887a469`.
Delivery used the same 42 MP Sony `_DSC7970.ARW`, Clean Grain Small,
Lensfun off, CPU delivery, Q90 AVIF Gain Map and peak guarantee as the
previous Windows run. Memory peaks below are sampled private commit in
decimal GB.

| Action | To result | Whole-app private commit | Memory outcome |
| --- | ---: | ---: | --- |
| Cold launch, no photo open | 5 samples at 15–19 s after the window was ready | 1.714 GB idle | No Grade source or active reservations |
| Full-size AVIF export | 56.81 s | 5.388 GB peak | 0.612 GB below the limit |
| Full-size AVIF Proof | 101.91 s | 5.194 GB peak | 0.806 GB below the limit |
| 90-second Library viewport | 1.20 s to first picture, 60.7 s to the 30th | 5.558 GB in-app peak, 5.391 GB independent peak, 2.512 GB at end | All 30 eligible photos pictured |

The delivery rerun kept the export's native CPU noise measurement for Proof
by holding back the renderer's native GPU measurement publication in the
test. The first unpinned run reproduced the existing R2-7 race: the export
matched, then Proof picked up the GPU measurement that finished during
export and its bytes differed. With the same measurement, export, Proof and
both Proof tiles matched the previous hashes, with tile peaks of 329.3 HDR
and 162.2 SDR nits and 0% clipping. The export and Proof SHA-256 was
`2183cf282d1079f58e1da00b2f4f36a58b1505022888d2c79da167a3e0e941c1`.
Neither delivery action logged a memory refusal, a trim or a ceiling retry.

Library had one moderate cache trim when the in-app sample crossed the
5.4 GB cache target. The 6.83 GB estimate for the line-scan DNG correctly
hit the admission limit. There were no spurious refusals or trim loops.
The app and independent sampler have different sampling clocks.

A real child process committed 128 MiB and touched every page. Allowing
1 MiB for the interpreter and pipe handshake, its charge rose by 128.25 MiB
(6,500,352 to 140,980,224 bytes). `EmptyWorkingSet` reduced the working
set from 147,492,864 to 1,208,320 bytes, with the charge still at
140,980,224 bytes. Mocked headroom tests covered each limiting source and
the 16 GiB budget tests confirmed that default cache shares stayed flat.
[Windows memory policy](../product/modules/memory-and-caches.md#november-22-windows-private-commit-and-6-gb-default)

## November 22, 2026 — Windows PC Grade Micro Grain with Lensfun

Windows PC with a Ryzen 5 7600 and GeForce RTX 4070 Ti, unpackaged Electron
at 2560 × 1440 under the shared GPU lock. Sony `_DSC7970.ARW` (42 MP),
signed AHD, speck cleanup ×2.5, GPU Auto, generated SDR and the default 4 GB
app limit. One `--micro-lens-memory` replay at `4ee831eb` and one at
`3cc51a90`. Peaks are independently sampled proportional resident memory
in decimal GB. Short actions can use the preceding sample.

| Action | Seconds before → after | Whole app GB before → after | Backend GB before → after | GPU helper GB before → after |
| --- | ---: | ---: | ---: | ---: |
| Open at Fit | 18.011 → 19.085 | 2.428 → 2.477 | 1.538 → 1.617 | 0.471 → 0.452 |
| Micro Grain at Fit, lens off | 19.453 → 20.012 | 2.099 → 2.099 | 0.920 → 0.941 | 0.597 → 0.617 |
| Zoom to 78%, lens off | 5.808 → 6.027 | 2.819 → 2.827 | 1.555 → 1.546 | 0.588 → 0.593 |
| Lensfun Auto at 78% | 46.296 → 41.282 | 3.155 → 3.397 | 2.053 → 2.262 | 0.570 → 0.580 |
| Exposure +0.25 EV | 2.035 → 2.014 | 2.618 → 2.495 | 1.056 → 1.077 | 0.568 → 0.563 |
| HDR to generated SDR | 2.546 → 2.484 | 2.435 → 2.445 | 1.227 → 1.252 | 0.564 → 0.555 |
| Generated SDR to HDR | 0.064 → 0.064 | 2.350 → 2.445 | 1.131 → 1.252 | 0.563 → 0.548 |
| Return to Fit | 0.012 → 0.081 | 2.350 → 2.415 | 1.131 → 1.157 | 0.563 → 0.547 |
| Return to 78% | 0.078 → 0.012 | 2.350 → 2.415 | 1.131 → 1.157 | 0.563 → 0.547 |

Both Lensfun runs kept zoom and pan. The current run built only the 4096 px
Micro preview for the lens change and reused the GPU's matching Bayer
preparation in 13 ms. The two lens stages together fell from 6.169 to
0.580 s. Exposure and generated SDR reused the 4096 px source. All four
reduced HDR and generated SDR SHA-256 comparisons matched. Micro scratch
closed in the targeted success and cancellation tests for both coordinate
layouts. The highest sampled current summed Windows working set was
3.953 GB during the full replay.

At 78%, with Micro using the native 7968 px processing step, the
3473 × 1877 finished HDR viewport matched the same region of the
7968 × 5320 whole-photo GPU surface byte for byte. An 800 px horizontal
scroll produced a new sharp region covering the view. The RAW reload
tests also passed pan clamping when the frame became smaller.

## November 22, 2026 — Windows PC native Lensfun

Windows PC, Ryzen 5 7600 (6 cores, 12 threads). Three alternating pairs
of fresh RAW development processes per photo at `4ee831eb` and `3cc51a90`,
using signed AHD and speck cleanup ×2.5. Canon used the manual EF-S
18–135 mm IS profile because Auto found no unique match. Sony used the
automatic Sigma 65 mm F2 profile. Peak is the backend lifetime working
set read immediately after lens correction, before finishing SDR.

| RAW | Lens seconds before, median (range) | Lens seconds after, median (range) | Peak MB before, median (range) | Peak MB after, median (range) |
| --- | ---: | ---: | ---: | ---: |
| Canon `IMG_0790.CR2`, 5202 × 3464 | 1.289 (1.279–1.324) | 0.145 (0.145–0.148) | 588.5 (587.9–589.2) | 590.9 (585.7–591.2) |
| Sony `_DSC7970.ARW`, 7968 × 5320 | 2.694 (2.666–2.743) | 0.254 (0.254–0.255) | 1204.1 (1203.2–1204.5) | 1220.8 (1216.9–1230.5) |

All six runs per photo matched on corrected float32 pixels, SDR float32
pixels and finished 8-bit SDR. The 21 targeted Lensfun tests passed,
including exact comparisons against whole-frame correction for both
coordinate layouts and RAW profile selection. No strip warnings appeared
during normal development. Setup built `lens_correction.dll`. The PyInstaller
backend also loaded the bundled DLL and applied Lensfun Auto to the Sony.

## November 22, 2026 — Windows PC AVIF delivery memory

Windows PC with a Ryzen 5 7600 and GeForce RTX 4070 Ti, unpackaged
Electron at 2560 × 1440 under the shared GPU lock. Full-size
`_DSC7970.ARW` (7968 × 5320), Clean Grain Small, Lensfun off, CPU delivery,
Q90 AVIF Gain Map and peak guarantee on. One run on `1d0b6720` before
file-backed delivery and one on `3cc51a90`. The control used the full-size
CPU noise measurement saved by the current export. Both Proof runs reused
that exact measurement.

| Action | To result before → after | App meter GB before → after | Summed working sets GB before → after |
| --- | ---: | ---: | ---: |
| Full-size AVIF export | 52.65 → 57.87 s | 4.615 → **3.568** | 5.375 → **4.099** |
| Full-size AVIF Proof | 106.50 → 101.79 s | 4.582 → **3.483** | 5.904 → **4.029** |

This run used proportional resident Windows pages for its then-current 4 GB budget. Both
actions stayed below that limit. Summing the ordinary Windows process working
sets counts shared pages in each process that maps them and exceeded 4 GB
by 99 MB for export and 29 MB for Proof.

The delivered AVIF and full-size Proof artifact shared the same SHA-256 in
both revisions (`2183cf282d1079f58e1da00b2f4f36a58b1505022888d2c79da167a3e0e941c1`).
Both Proof tile files and all reported tile statistics matched. HDR and SDR
tile peaks were 329.3 and 162.2 nits, respectively, with 0% clipped for each.
The logs recorded zero ceiling retries. Targeted tests exercised ceiling
retry isolation, banded AVIF tile parity and endpoint eviction. Electron
removed the Proof scratch root on normal quit. After the forced quit of the
full Proof run, a relaunch swept the abandoned artifact, tiles and endpoints
once the test root was aged past the five-minute grace period.

## November 22, 2026 — Weighted Bayer fit checks

MacBook Neo, A18 Pro and 8 GB, unpackaged Electron at 1408 × 794 under the
shared GPU lock. These are individual qualification runs with the weighted
fit from R2-4 at `b5b2ac1c`.

| Action | DSC00264.ARW | IMG_3129.CR2 | Conditions |
| --- | ---: | ---: | --- |
| RAW open to first Grade picture, CPU / GPU | 22.80 / 21.48 s | 9.70 / 7.83 s | Both RAW cleanups on, Edge Colour highlights |
| Library GPU development | 10.72 s | 5.57 s | Saved Grade settings, 2560 px Library scene |
| GPU JPEG Ultra HDR export | 4.94 s | 1.64 s | 1024 px delivery, encoded Proof matched export byte for byte |

Canon `IMG_0790.CR2` full-size CPU Micro Grain JPEG Ultra HDR export took
29.03 s with harsh-speck cleanup on and Lensfun off, after GPU Grade
captures at 110%. The quick Library viewport check showed the first picture
at 0.30 s and all nine visible pictures by 30 s.
[QUAL-1 colour comparisons](briefs/sprint-denoise-gpu-logging-2026-11-21.md#qual-1--exposure-independent-quality-fixes-output-changes)

## November 22, 2026 — MacBook Neo Micro Grain with lens memory

MacBook Neo, A18 Pro and 8 GB unified memory, unpackaged Electron at
1408 × 794 under the GPU lock. Sony `_DSC7970.ARW`, 42 MP, signed AHD,
speck cleanup ×2.5, GPU Auto, generated SDR and the 4 GB app ceiling.
Baseline `a2aca788` already has exact Lensfun coordinate strips. The after
run uses the scratch change in `13f9d673`. One run per version. Time is to
the accepted Grade picture and peaks are sampled
physical footprint in decimal GB. The Lensfun Auto action includes RAW
re-development and restoring 78% zoom after Grade opens the new source
at Fit.

| Action | Seconds before → after | Whole-app GB before → after | Backend GB before → after | Reduced Micro cache before → after |
| --- | ---: | ---: | ---: | --- |
| Open at Fit | 9.75 → 10.76 | 2.156 → 2.133 | 1.555 → 1.516 | — |
| Enable Micro at Fit, lens off | 18.09 → 19.42 | 2.160 → 2.224 | 1.112 → 1.073 | — |
| Zoom to 78%, lens off | 5.05 → 5.16 | 4.084 → 4.110 | 1.461 → 1.463 | — |
| Enable Lensfun Auto and return to 78% | 59.31 → 61.99 | 4.044 → 4.050 | 2.068 → 2.144 | Dropped → kept |
| Exposure +0.25 EV | 37.05 → 38.96 | 3.947 → 4.452 | 2.187 → 2.112 | Kept after rebuilding both times |
| HDR → generated SDR | 2.42 → 2.32 | 3.580 → 3.468 | 1.746 → 1.631 | Reused both times |
| Generated SDR → HDR | 0.10 → 0.11 | 3.036 → 2.992 | 1.160 → 1.216 | Kept both times |
| Return to Fit | 0.01 → 0.01 | 3.036 → 2.898 | 1.160 → 1.019 | Kept both times |
| Return to 78% | 0.01 → 0.01 | 3.036 → 2.898 | 1.160 → 1.019 | Kept both times |

Very short actions can use the immediately preceding census sample. The first
4096 px Micro preparation, isolated from RAW re-development, peaked at
3.854 → 3.452 GB whole-app. The new Exposure run still rebuilt the preview
after a whole-app pressure spike and cache trim. The Lensfun Auto action
peaked during RAW re-development, before that Micro preparation.
The Chromium GPU helper peaked at 1.845 GB during the lens-off zoom and
1.759 GB during Lensfun Auto in the after run. The reduced HDR and generated
SDR preview files matched SHA-256 in both runs.

[Before](../../codebase/output/micro-lens-mem/before.jsonl) ·
[After](../../codebase/output/micro-lens-mem/after.jsonl) ·
[Run details](../../codebase/output/micro-lens-mem/result.txt)

## November 22, 2026 — MacBook Neo Grade memory

MacBook Neo, A18 Pro with 8 GB unified memory, unpackaged Electron at
1408 × 794. Each replay used the shared GPU lock and the default 4 GB app
ceiling. Sony `_DSC7970.ARW` is a 42 MP signed AHD source with speck cleanup
×2.5. The before measurement is the stored Micro lens replay. The after
measurement is the review-fix retry at `44b50d60`. Peak columns are the
independently sampled physical footprint in decimal GB. The three peak
columns can refer to different samples during the same action.

| Action | Seconds before → after | Whole app GB before → after | Backend GB before → after | GPU helper GB before → after |
| --- | ---: | ---: | ---: | ---: |
| Open at Fit | 10.76 → 9.78 | 2.133 → 1.819 | 1.516 → 1.229 | 0.485 → 0.485 |
| Enable Micro at Fit, lens off | 19.42 → 17.16 | 2.224 → 2.207 | 1.073 → 1.047 | 0.675 → 0.684 |
| Zoom to 78%, lens off | 5.16 → 4.59 | 4.110 → 3.270 | 1.463 → 1.590 | 1.845 → 0.902 |
| Enable Lensfun Auto and return to 78% | 61.99 → 74.26 | 4.050 → 3.258 | 2.144 → 1.960 | 1.759 → 0.705 |
| Exposure +0.25 EV | 38.96 → 2.11 | 4.452 → 3.562 | 2.112 → 1.411 | 1.694 → 0.973 |
| HDR → generated SDR | 2.32 → 2.34 | 3.468 → 3.218 | 1.631 → 1.360 | 0.949 → 1.041 |
| Generated SDR → HDR | 0.11 → 0.10 | 2.992 → 3.218 | 1.216 → 1.360 | 0.892 → 0.993 |
| Return to Fit | 0.01 → 0.07 | 2.898 → 3.108 | 1.019 → 1.146 | 0.892 → 0.993 |
| Return to 78% | 0.01 → 0.01 | 2.898 → 3.233 | 1.019 → 1.139 | 0.892 → 1.089 |

All nine actions stayed below 4 GB. The automatic SDR upload is absent in
both review-fix runs; on retry, the SDR switch dropped from the pre-fix
3.740 GB whole-app / 1.461 GB GPU helper to 3.218 / 1.041 GB and reused the
4096 px Micro source. The first run took 34.96 s on an intermittent CPU cache
miss also seen before the fixes. All four preview SHA-256 hashes matched in
both runs. Lensfun zoom handling is unchanged. The shortest actions can
include the preceding census sample.

The isolated lens-off GPU helper snapshot rose from 0.517 GB at Fit to
1.755 GB at 78%. IOSurface rose from 92 to 764 MB and unmapped graphics
from 289 to 715 MB. The app reported a 7968 × 5320 canvas and a 339 MB
retained target at 78%. At the settled capture, source proxies were 74 MB
and all Grade allocations reported by the app were 562 MB. The OS
categories include backing outside the app's allocation counters.
A paired GPU capture held the same 2631 × 1097 finished pixels in the
339 MB whole-photo surface and the new 43 MB viewport surface. The
captured pixels matched byte for byte, and panning filled the new view.
The picture also matched in a screen crop sampled before and during
RAW re-development. The preset ROI pan-cache driver hit the same
retained-frame assertion on the baseline and this branch.

[Before replay](../../codebase/output/micro-lens-mem/after.jsonl) ·
[Pre-fix replay](../../codebase/output/grade-mem/after.jsonl) ·
[After-fix retry](../../codebase/output/grade-mem/after-fixes.jsonl) ·
[After-fix first run](../../codebase/output/grade-mem/after-fixes-first.jsonl) ·
[Run details](../../codebase/output/grade-mem/result.txt)

Scope-eviction follow-up (this commit, same MacBook Neo, photo and locked window): HDR → generated SDR reused the 4096 px Micro source in 2.622 s (3.366 GB whole app / 1.430 GB backend / 1.113 GB GPU helper), versus the earlier 34.960 s cache miss and 2.336 s cache hit. All nine action peaks stayed below 4 GB (max 3.557 GB), and all four SHA-256 hashes matched. [Replay and per-action peaks](../../codebase/output/grade-mem/scope-evict.jsonl)

## November 22, 2026 — Native Lensfun correction

MacBook Neo, A18 Pro and 8 GB unified memory. The isolated check ran three
alternating pairs of fresh development processes per RAW, using the previous
strip path at `4ee831eb` and the native path at `95cbb930`. The peak is
the backend's lifetime physical footprint at the end of correction, before
SDR finishing, in decimal MB.

| RAW and profile | Lens seconds before, median (range) | Lens seconds after, median (range) | Peak MB before, median (range) | Peak MB after, median (range) |
| --- | ---: | ---: | ---: | ---: |
| Canon `IMG_0790.CR2`, 5202 × 3464, EF-S 18–135 mm IS | 0.857 (0.817–0.873) | 0.127 (0.125–0.130) | 892.2 (883.9–896.1) | 853.4 (853.2–853.5) |
| Sony `_DSC7970.ARW`, 7968 × 5320, Sigma 65 mm F2 | 1.930 (1.923–1.959) | 0.262 (0.256–0.263) | 1,771.0 (1,767.0–1,773.3) | 1,705.6 (1,705.5–1,705.7) |

The corrected float32 image and the float and 8-bit sRGB SDR finish
matched on both RAWs. The six Sony TCA workers use at most 73.4 MB for
coordinate strips, plus 3.5 MB for the reference prefix and row seeds.
The Canon uses 50.2 MB in total at its width. The output image and
calibrated signed vignetting scratch are separate and do not overlap the
coordinate generation on the same photo.

The Grade replay used unpackaged Electron at 1408 × 794 under the GPU lock
with Sony `_DSC7970.ARW`, signed AHD, speck cleanup ×2.5, GPU Auto and
the 4 GB ceiling. The comparison is the kept-zoom run from the
[preceding check](#november-22-2026--lens-correction-speed) against one
replay at `c779c36c`. The three peaks are sampled independently in decimal GB.

| Action | Seconds before → after | Whole app GB before → after | Backend GB before → after | GPU helper GB before → after |
| --- | ---: | ---: | ---: | ---: |
| Open at Fit | 9.925 → 9.759 | 1.933 → 2.090 | 1.322 → 1.466 | 0.365 → 0.492 |
| Micro Grain at Fit, lens off | 20.556 → 18.456 | 2.224 → 2.243 | 1.112 → 1.151 | 0.669 → 0.712 |
| Zoom to 78%, lens off | 7.711 → 4.923 | 2.698 → 3.620 | 0.997 → 1.915 | 0.895 → 0.927 |
| Lensfun Auto at 78% | **55.381 → 40.307** | 3.221 → 3.354 | 1.985 → 1.996 | 0.580 → 0.608 |
| Exposure +0.25 EV | 2.181 → 2.172 | 3.136 → 3.118 | 1.043 → 1.063 | 0.876 → 0.873 |
| HDR to generated SDR | 2.518 → 2.502 | 3.108 → 3.104 | 1.211 → 1.203 | 1.045 → 1.049 |
| Generated SDR to HDR | 0.112 → 0.131 | 3.108 → 3.066 | 1.211 → 1.122 | 1.013 → 1.012 |
| Return to Fit | 0.008 → 0.007 | 3.056 → 3.183 | 1.126 → 1.132 | 1.013 → 1.073 |
| Return to 78% | 0.087 → 0.084 | 3.164 → 3.183 | 1.237 → 1.132 | 1.088 → 1.073 |

| Lensfun Auto stage | Before, s | After, s |
| --- | ---: | ---: |
| RAW read, decode and development before Lensfun | 17.867 | 10.534 |
| Lensfun on developed RAW | 3.394 | 0.618 |
| Bayer read, cleanup, reconstruction and noise fit | 0.014 (reused) | 0.012 (reused) |
| Micro Grain full-resolution render | 25.115 | 23.296 |
| Lensfun on the Micro Grain RGB | 3.425 | 0.361 |
| Micro source gain and scratch flush | 0.301 | 0.296 |
| Resize to preview size | 2.012 | 1.978 |
| Preview encode | 1.623 | 1.730 |
| Request handoff, Grade finishing and frontend wait | 1.620 | 1.482 |

The two lens stages saved 5.84 seconds in this replay. The non-lens
RAW development stage varied between runs. The full-resolution Micro
render is still the largest part of the wait. Exposure and generated SDR
reused the 4096 px source, and all four preview hashes matched the Grade
memory baseline. The highest sampled action was 3.620 GB during the
lens-off zoom. The memory sampler dropped one reading when a short-lived
`ps` process exited. Each action had a peak sample or used the immediately
preceding sample for the shortest actions.

The paired Library RAW driver passed. Canon and Sony GPU thumbnails
appeared in 0.712 and 0.864 seconds. The Sony CPU reference with Lensfun
took 5.14 seconds, versus 6.81 seconds previously. Its Lensfun stage took
0.417 seconds. Both cameras had the same reported perceptual differences
as the previous run. Canon Micro Grain Grade at 110% versus CPU delivery
passed with Lensfun off. HDR ΔE ITP mean 0.150 and p99 2.277, SDR ΔE 2000
mean 0.174 and p99 0.519, delivery peak 1000 nits. Full-size JPEG Ultra HDR
delivery took 30.55 seconds.

[Paired RAW measurements](../../codebase/output/native-lens/real-photo.jsonl)
· [Grade replay](../../codebase/output/native-lens/after.jsonl)
· [Backend stages](../../codebase/output/native-lens/after-backend.log)

## November 22, 2026 — Lens correction speed

MacBook Neo, A18 Pro with 8 GB unified memory, unpackaged Electron at
1408 × 794, Sony `_DSC7970.ARW` (42 MP), signed AHD, speck cleanup ×2.5,
Micro Grain on GPU Auto and the default 4 GB ceiling. Locked timing from
the action to the accepted Grade picture. The instrumented baseline uses
`39e66bf1`; the kept-zoom run uses the Bayer reuse in `4a3e1d4d`. The
three physical-footprint peaks are sampled independently in decimal GB.

| Action | Seconds before → after | Whole app GB before → after | Backend GB before → after | GPU helper GB before → after |
| --- | ---: | ---: | ---: | ---: |
| Open at Fit | 9.758 → 9.925 | 2.235 → 1.933 | 1.634 → 1.322 | 0.291 → 0.365 |
| Micro Grain at Fit, lens off | 18.575 → 20.556 | 2.221 → 2.224 | 1.100 → 1.112 | 0.683 → 0.669 |
| Zoom to 78%, lens off | 4.942 → 7.711 | 3.426 → 2.698 | 1.740 → 0.997 | 0.903 → 0.895 |
| Lensfun Auto at 78% | **81.141 → 55.381** | 3.578 → 3.221 | 2.119 → 1.985 | 0.710 → 0.580 |
| Exposure +0.25 EV | 2.412 → 2.181 | 3.584 → 3.136 | 1.405 → 1.043 | 0.953 → 0.876 |
| HDR to generated SDR | 2.515 → 2.518 | 3.309 → 3.108 | 1.439 → 1.211 | 1.038 → 1.045 |
| Generated SDR to HDR | 0.109 → 0.112 | 3.212 → 3.108 | 1.220 → 1.211 | 0.993 → 1.013 |
| Return to Fit | 0.086 → 0.008 | 3.212 → 3.056 | 1.220 → 1.126 | 0.993 → 1.013 |
| Return to 78% | 0.007 → 0.087 | 3.347 → 3.164 | 1.237 → 1.136 | 1.072 → 1.088 |

| Lensfun Auto stage | Before, s | After, s |
| --- | ---: | ---: |
| RAW read, decode and development before Lensfun | 8.774 | 17.867 |
| Lensfun on developed RAW | 3.127 | 3.394 |
| Bayer read, cleanup, reconstruction and noise fit | 6.577 | 0.014 (reused) |
| Micro Grain full-resolution render | 47.512 | 25.115 |
| Lensfun on the Micro Grain RGB | 6.845 | 3.425 |
| Micro source gain and scratch flush | 0.606 | 0.301 |
| Resize to preview size | 3.302 | 2.012 |
| Preview encode | 1.894 | 1.623 |
| Request handoff, Grade finishing and frontend wait | 2.478 | 1.620 |

The original flow completed a 1600 px Fit build, then returned to 78% and
built the requested 4096 px preview. The Fit build used 34.416 seconds in
the Micro source stage. It was where the 6.577-second sensor preparation
ran, so the second request could already reuse it. The two requests each
rendered the native image and remapped different copies of the same Micro
result. The kept-zoom run issued only the 4096 px request and reused the
GPU's matching Bayer preparation. The two remaining Lensfun passes correct
different images, the default developed RAW and the reconstructed Micro
RGB. Final encode to renderer completion took about 13 ms before and
25 ms after (the before value uses the zoom-completion event).

The old `scope-evict` replay finished in 54.019 seconds when it cancelled
1285 and 1600 px work. The new replay removes the extra request in either
case. A second observation with overlapping focused Python tests reached
53.289 seconds at 78% (11.748 seconds in RAW development, including 3.015
seconds in Lensfun). Use the unshared run above for the other action
timings. The 21.261-second RAW development and 7.711-second lens-off zoom
were slower in that run. The cause is unconfirmed. Both versions use the
same RAW decode and lens-off GPU zoom paths.

All actions stayed under 4 GB. All four reduced-preview SHA-256 hashes
matched the Grade memory baseline, including the generated SDR view.
Exposure and generated SDR reused the reduced source. Canon Micro
Grade at 110% versus CPU delivery passed (HDR ΔE ITP mean 0.150 / p99 2.282,
SDR ΔE 2000 mean 0.174 / p99 0.519; delivery peaked at 1000 nits). Canon CPU
JPEG Ultra HDR delivery took 30.44 seconds. The Library RAW check passed
on Canon and Sony, with Lensfun applied on the Sony. The GPU-backed
thumbnail took 0.72 / 0.84 seconds respectively, compared with 2.17 / 6.81
seconds for the CPU reference development in that driver.

[Profile summary](../../codebase/output/lens-speed/result.txt) ·
[Baseline](../../codebase/output/lens-speed/before.jsonl) ·
[Kept zoom](../../codebase/output/lens-speed/after.jsonl) ·
[Canon parity](../../codebase/output/lens-speed/parity.log) ·
[Library RAW](../../codebase/output/lens-speed/library-gpu-raw.log)

## November 22, 2026 — MacBook Neo Proof memory

MacBook Neo, A18 Pro, 8 GB, unpackaged Electron at 1408 × 794 under the shared
GPU lock. The same 42 MP Sony `_DSC7970.ARW` Clean Small test ran Q90 full-size
CPU delivery with Lensfun off, export first and Proof second. The baseline
is the November 21 MEM-1 run at `113a1c92`. The follow-up adds banded Proof
reconstruction on `a4debeb4`. Peaks are sampled macOS physical footprint.

| Action | To result before → after | Whole-app peak (B) before → after | Backend peak (B) before → after |
| --- | ---: | ---: | ---: |
| AVIF Gain Map export | 72.82 → 72.52 s | 6,688,700,888 → 6,940,474,176 | 5,842,867,576 → 6,066,001,536 |
| AVIF Gain Map Proof | 124.44 → 120.73 s | 11,014,604,392 → 6,746,209,040 | 10,193,674,712 → 5,948,184,072 |

Proof's whole-app peak fell 39%. The AVIF artifact and export SHA-256 matched
each other and the baseline. Both tile IDs and statistics also matched.
Synthetic AVIF and JPEG XL tile checks matched the whole-frame tile bytes,
unrounded peak nits and clipped percentage.

The new Proof peak is in the Python backend during full-frame HDR PQ/Y4M
preparation for the AVIF artifact, before the combine helper starts. The
backend accounts for 5.948 GB of the 6.746 GB peak. Later, the ceiling
check sampled `avifdec` at 4.039 GB within a 6.487 GB whole-app sample.
Once the artifact was ready, the largest logged tile sample was 5.044 GB,
including one `avifgainmaputil` at 2.585 GB and Python at 1.646 GB.
Meeting the 4 GB ceiling will require bounded AVIF preparation and ceiling
decoding, plus reducing the overlap between the retained Proof endpoints
and the tile helper's memory. [Driver log](../../codebase/output/proof-mem/avif-proof.jsonl) · [Run details](../../codebase/output/proof-mem/result.txt)

### Banded AVIF encoder inputs and ceiling check

Same MacBook Neo and 42 MP Sony delivery settings. The earlier Proof memory
run predates Steve's weighted Bayer fit, which the driver uses for RAW cleanup.
A second locked run with the delivery code from `0b9c6877` isolates the memory
change on the current fit. Each row is one run, with macOS physical footprint
sampled across the whole app.

| Action and revision | To result | Whole-app peak (B) | Backend peak (B) |
| --- | ---: | ---: | ---: |
| Export, earlier Proof memory run | 72.52 s | 6,940,474,176 | 6,066,001,536 |
| Export, same-revision control | 67.43 s | 7,025,867,752 | 6,178,952,904 |
| Export, banded preparation and ceiling check | 59.24 s | **5,541,590,864** | **4,682,568,264** |
| Proof, earlier Proof memory run | 120.73 s | 6,746,209,040 | 5,948,184,072 |
| Proof, same-revision control | 116.34 s | 6,949,927,888 | 6,150,116,992 |
| Proof, banded preparation and ceiling check | 105.50 s | **5,355,190,528** | **3,905,065,400** |

Export's whole-app and backend peaks both occurred during CPU rendition
rendering. Proof's whole-app peak occurred during tile tone-mapping, with
`avifgainmaputil` at 2.902 GB and Python at 1.650 GB. Its largest Python
sample occurred earlier while rendering the authored Proof endpoints.
The largest logged sample during the new ceiling check was 4.279 GB for
export and 4.232 GB for Proof, with `avifgainmaputil` reconstructing HDR.
In the same-revision control, `avifdec` alone reached 4.039 GB in a 6.480 GB
Proof ceiling-check sample.

The banded run and same-revision control produced identical export, artifact
and tile bytes, tile measurements and zero ceiling retries. They share a new
hash after the Bayer fit change. Both whole-app peaks remain above 4 GB.
Further reductions need less CPU render scratch and less overlap between the
retained Proof endpoints and the native tile helper.
[Driver log](../../codebase/output/proof-mem-2/avif-proof.jsonl) ·
[Run details](../../codebase/output/proof-mem-2/result.txt)

### File-backed frames and split Proof tile encoding

Same 42 MP Sony, full-size CPU Q90 AVIF Gain Map, Clean Small, Lensfun off
and peak guarantee on. The MacBook Neo used the 4 GB setting and a disposable
profile seeded with the CPU noise measurement from the whole-frame control.

| Action | To result before → after | Whole-app peak (B) before → after | Backend peak (B) before → after | Peak scratch with profile (B) |
| --- | ---: | ---: | ---: | ---: |
| AVIF Gain Map export | 59.24 → 55.10 s | 5,541,590,864 → **3,594,121,984** | 4,682,568,264 → 1,181,517,840 | 1,529,548,800 |
| Full-size AVIF Proof | 105.50 → 95.58 s | 5,355,190,528 → **3,564,122,976** | 3,905,065,400 → 1,170,639,416 | 1,564,164,096 |

The native helper led both whole-app peaks. It used 2.106 GB during export’s
ceiling reconstruction and 2.102 GB while tone-mapping the first Proof tile
to Y4M. The Python backend used 0.658 GB and 0.673 GB at those samples. Its
separate peaks were early in rendition preparation. Scratch peaks include
the disposable profile. Earlier runs did not sample scratch disk use.

Export and the Proof artifact matched SHA-256
`ff42ef7d45b291da5251ca354b7908845cb37ea68318d18a205c054a6a4bc431`.
Both Proof tiles, the retained endpoints and the displayed statistics
matched. The encoder accepted the first attempt in both actions.
[Driver log](../../codebase/output/proof-mem-3/avif-proof.jsonl) ·
[Run details](../../codebase/output/proof-mem-3/result.txt)

### November 22 — PROOF-MEM-3 review check

MacBook Neo, review fixes through `bd29d74f`. The locked Electron run used
the same Sony RAW, Clean Small, seeded CPU noise measurement, Q90 gain map,
1408 × 794 window and 4 GB app limit.

| Action | To result | Whole-app peak (B) |
| --- | ---: | ---: |
| AVIF Gain Map export | 58.82 s | 3,635,475,296 |
| Full-size AVIF Proof | 98.23 s | 3,764,139,112 |

Export, the Proof artifact, both tiles and both retained endpoints matched
the earlier hashes. The tile statistics also matched and neither action
retried its encode. The native tone-map helper accounted for 197 MB of the
200 MB increase in the sampled Proof peak. The temporary driver's teardown
failed after both results had been recorded. The production sweep removed
the abandoned test root when aged. [Driver log](../../codebase/output/proof-mem-3b/avif-proof.jsonl)

## November 21 — Byte-exact Lensfun strips on MacBook Neo

MacBook Neo, A18 Pro and 8 GB unified memory. Isolated CPU RAW development
with Lensfun 0.3.4 via lensfunpy 1.18.0 and the `2ac61a8f` whole-frame
path as reference. Three fresh processes for each method and photo.
The kernel's peak physical footprint is read at the end
of lens correction, before finishing. Both methods use the same float32
RAW input, profile and bilinear remap. Values are decimal MB.

| RAW | Whole-frame coordinates, median (range) | Exact strips, median (range) | Median peak RAM saved |
| --- | ---: | ---: | ---: |
| Canon `IMG_0790.CR2`, 5202 × 3464, manual EF-S 18–135 mm IS | 1,349.3 (1,348.9–1,353.6) | 887.5 (887.3–888.8) | 461.8 MB |
| Sony `_DSC7970.ARW`, 7968 × 5320, Auto Sigma 65 mm F2 | 2,826.1 (2,824.1–2,838.7) | 1,768.3 (1,764.3–1,768.4) | 1,057.9 MB |

Both RAWs matched every coordinate in both layouts, the corrected float32
image, the finished float SDR image and its 8-bit sRGB encoding. These
peaks cover the backend process through lens correction. Windows
confirmation is open.
[R2-6](briefs/sprint-denoise-gpu-logging-2026-11-21.md#mem-1--one-memory-budget-on-the-macbook-neo-overnight)
· [Mac measurements and hashes](../../codebase/output/r2-6-lens/)

## November 21, 2026 — MacBook Neo MEM-1

MacBook Neo, A18 Pro and 8 GB unified memory, app `0.9.3` at `113a1c92`.
Unpackaged Electron at 1408 × 794 points under the shared GPU lock, disposable
profiles, default 4,000,000,000-byte app ceiling and the unmodified 7968 × 5320
Sony `_DSC7970.ARW` with harsh-speck cleanup ×2.5. GPU Auto selected 2 GiB
except in the Custom run. Grade times end at the accepted sharp frame, or
the accepted reduced frame for lens-on Micro. Slider times start at release.
Memory is sampled macOS physical footprint, in decimal GB unless given in bytes.
The frame time and peak sample can fall at different points within an action.
A dash means the action finished between memory samples. [Run logs](../../codebase/output/mem-1-mac/)

### Grade

| Method and action | To picture | Accepted Grain route | Peak app RAM |
| --- | ---: | --- | ---: |
| Clean Small, Auto, enable at HDR Fit | 8.94–9.08 s | GPU, exact 1285 px | 2.34–2.37 GB |
| Clean Small, Auto, zoom to 110% | 0.71–0.73 s | GPU, exact native region | 2.09–2.10 GB |
| Clean Small, Auto, pan at 110% | 0.68–0.69 s | GPU, exact native region | 2.68–3.16 GB |
| Clean Small, Auto, release Grain Evenness | 1.18 s | GPU, exact native region | 2.40 GB |
| Clean Small, Custom 0.25 GiB, enable at HDR Fit | 18.75 s | CPU preparation, WebGPU draw, exact 1285 px | 2.00 GB |
| Clean Small, Custom 0.25 GiB, zoom to 110% | 0.51 s | CPU preparation, WebGPU draw, exact native region | 1.73 GB |
| Clean Small, Custom 0.25 GiB, pan at 110% | 1.02 s | CPU preparation, WebGPU draw, exact native region | 2.92 GB |
| Clean Small, Custom 0.25 GiB, release Grain Evenness | 2.42 s | CPU preparation, WebGPU draw, exact native region | 2.00 GB |
| Micro, Auto, lens off, cold enable at HDR Fit | 20.90 s | GPU, exact 1285 px | 2.19 GB |
| Micro, Auto, lens off, zoom to 110% | 1.78 s | GPU, exact native region | 2.55 GB |
| Micro, Auto, lens off, pan to second region | 1.63 s | GPU, exact native region | 3.06 GB |
| Micro, Auto, lens off, release Luminance | 1.38 s | GPU, exact native region | 2.90 GB |
| Micro, Auto, lens off, release Color | 0.81 s | GPU, exact native region | 2.83 GB |
| Micro, Auto, lens off, release Detail | 0.78 s | GPU, exact native region | 2.71 GB |
| Micro, Auto, lens off, return to Fit | 15.49 s | GPU, exact 1285 px | 2.64 GB |
| Micro, Auto, lens off, Fit HDR → generated SDR | 0.054 s | GPU, exact 1285 px, reused Fit | — |
| Micro, Auto, lens off, Fit generated SDR → HDR | 0.045 s | GPU, exact 1285 px, reused Fit | — |
| Micro, Auto, Lensfun Auto, enable at 78% | 46.95 s | CPU, reduced 4096 px | **5.465 GB** |
| Micro, Auto, Lensfun Auto, Exposure +0.25 EV at 78% | 46.99 s | CPU, reduced 4096 px, fresh preparation | **4.794 GB** |
| Micro, Auto, Lensfun Auto, HDR → generated SDR at 78% | 45.90 s | CPU, reduced 4096 px, fresh preparation | **4.455 GB** |
| Micro, Auto, Lensfun Auto, generated SDR → HDR at 78% | 0.034 s | CPU, reduced 4096 px, returned to prepared picture | 2.72 GB |
| Micro, Auto, Lensfun Auto, return to Fit | 0.010 s | CPU, existing reduced 4096 px picture | — |
| Micro, Auto, Lensfun Auto, return to 78% | 0.010 s | CPU, existing reduced 4096 px picture | — |

At 110%, Micro held the same crop through all three sliders. At 78% it held
the crop through Exposure and both lane changes and returned to the same
position after Fit. No blocks or colour bands were visible in the sampled
GPU pan, GPU SDR Fit, or lens-on HDR and SDR views. The CPU run described
the 4096 px picture as limited and said export was full size. The backend
logged 44.58 s of initial preparation, 44.72 s of fresh preparation on the
Exposure action, and 43.58 s on the first SDR switch. The largest process
at the initial 78% peak was Python, 2,710,195,296 bytes, followed by the
Chromium GPU helper at 2,228,798,976 bytes. The retained source and
original shared 508,677,120 bytes, and the reported working cache was empty
at that sample. The same sample has 2,201,518,176 backend bytes beyond the
retained source.

An allocation replay of the first lens-on action found **1,017,354,240 B**
in full-frame Lensfun coordinates, **508,677,120 B** each in its input
and output, **508,677,120 B** in the retained Grade source, and
**84,779,520 B** in the prepared Bayer sensor. The trace did not identify
a separate Bayer tile cache allocation. At the sample's 2,741,521,672 B
backend footprint, those named arrays leave **113,356,552 B** unassigned.
The GPU helper reached **2,561,476,120 B** at the replay's
**5,843,088,176 B** whole-app peak. Its internal allocations were beyond
the scope of the backend trace.
[Micro lens allocation trace](../../codebase/output/mem-1-mac/micro-lens-allocation.jsonl)

On cold GPU Micro Fit, the source preparation request lasted 7.73 s and
the exact reduction stage lasted 12.96 s. The 66 Bayer region responses
occupied 11.25 s of wall time across this action and transferred 228.2 MB.
The final submission reached the presentation callback in 6.7 ms. The
first 110% pan took 1.63 s, including nine Bayer responses spanning 0.75 s
and 15.6 MB of data. The measured region work totalled 0.79 s, includes
fetches, and overlaps the measured proxy work. Submission to presentation
took 8.1 ms. The app timings cannot split GPU upload, demosaic, Grain
resolve and reduction into separate hardware times. The Metal trace was
unavailable. [Micro Grade log](../../codebase/output/mem-1-mac/grade-micro-off-1.jsonl)

### Native AVIF Gain Map export and Proof

Clean Small on both generated renditions, Lensfun off, Q90, original
size, no metadata, peak guarantee on and CPU delivery selected as in the
checklist. Proof followed export in the same profile with a 1000-nit target.
Both completed and the encoded Proof and export hashes matched.
The separate Windows PC observation was about 6.2 GB for the standalone
backend working set. Mac physical footprint is a different measure and
includes memory charged to the process after macOS compresses it.
[Mac driver results](../../codebase/output/mem-1-mac/avif-proof.jsonl)

| Action and accepted route | To result | Whole-app peak | Backend peak | Largest process and stage at both peaks |
| --- | ---: | ---: | ---: | --- |
| Full-size AVIF Gain Map export, CPU | 72.82 s | **6,688,700,888 B** | **5,842,867,576 B** | Python backend, HDR Y4M preparation before the combine helper |
| Full-size AVIF Gain Map Proof, CPU | 124.44 s | **11,014,604,392 B** | **10,193,674,712 B** | Python backend, full-size Proof reconstruction after the encoded artifact was ready |

At each peak Grade retained **508,677,120 B**. The source and Retouch
original shared those bytes and the Library cache census reported 0 B.
Each finished float32 RGB rendition is **508,677,120 B**. The one shared
Grain result has the same byte size during render. It is released before
the export writes Y4M and Proof's file-backed copy is unmapped before AVIF
encoding and final reconstruction. Proof retains two endpoint planes of
**508,677,120 B** each, the authored HDR and the SDR converted to the
matrix working space. The SDR conversion runs in bands and precedes the
final Proof peak. The two Proof reconstruction requests can overlap.

After deducting the source and two known full-frame planes, the baseline
backend samples leave **4,316,836,216 B** in export and **8,667,643,352 B**
in Proof without individual allocation attribution. The process census
assigns the remaining **845,833,312 B** and **820,929,680 B**, respectively,
to the other app processes in those samples.

The allocation replay put **6,121,287,044 B** of live traced allocations
at the sampled **5,833,348,568 B** export backend footprint. Its stack
was converting the finished HDR rendition to BT.2020 PQ for Y4M.
A nearby allocation snapshot includes the retained source and both finished
renditions at **508,677,120 B** each, a full-frame BT.2020 intermediate
of the same size, and four PQ transfer arrays totalling **2,034,708,480 B**.

During Proof reconstruction, both target requests were in the gain-map
formula simultaneously. One stack sample identifies **5,086,771,200 B**
in ten distinct named arrays. Two are the shared endpoints. Each request
holds its own clipped endpoints, log-gain and normalized gain planes.
A nearby allocation snapshot attributes **9,156,188,160 B** to
reconstruction temporaries from gain and RGB math and array clipping,
in addition to **1,526,031,360 B** for the retained source and endpoints.
At the replay's **10,804,945,872 B** backend footprint peak, the live
allocation census read **10,445,206,055 B**. Traced allocation sizes and
charged footprint measure different things. The original peaks above use
the uninstrumented run. [Backend allocation trace](../../codebase/output/mem-1-mac/avif-proof-allocation.jsonl)

The AVIF combine helper was recorded at **1,968,604,960 B** during export
and **1,928,627,976 B** during Proof. Export's `avifdec` reached
**3,948,924,096 B** in a separate peak-check sample. During Proof tile
encoding, one `avifgainmaputil` process was sampled at **2,779,089,392 B**
and an earlier sample had two helpers at **2,028,717,904 B** and
**1,531,905,488 B** concurrently. The largest whole-app samples in the table
had no AVIF helper. [Delivery log](../../codebase/output/mem-1-mac/avif-proof-backend.log)

## November 21 — Windows PC Denoise follow-up (INT-2)

Unpackaged Electron at 2560 × 1440 under the shared GPU lock. Sony
`_DSC7970.ARW` (7968 × 5320), harsh-speck cleanup ×2.5, fresh app per
condition. Tests used the existing 10% timing allowance and required peak
RAM not to rise. RAM is sampled across the whole app in decimal GB.

| Grade action at `0e1563d4` | OpenCV one thread | OpenCV default (12) | Conditions |
| --- | ---: | ---: | --- |
| CPU Micro Grain, first sharp at 110% | 11.13 s / 2.12 GB | 9.92 s / 2.20 GB | Lensfun Auto, verified CPU region and exact native presentation |
| CPU Micro Grain, settled Fit | 31.24 s / 3.61 GB | 27.28 s / 3.74 GB | From the first 110% frame to exact 1610 px Fit |
| Forced-CPU Clean Small, first sharp at 110% | 4.13–4.14 s | 4.15–4.16 s | Lens off, Evenness 0.65, native model warmed in Grade |
| Forced-CPU Clean Small, peak and all native tiles | 2.12–2.34 GB / 11.89–12.20 s | 2.37–2.47 GB / 11.77–12.05 s | Two fresh apps per setting in one-thread, default, default, one-thread order |

Both Clean Small settings used five workers, with 29 foreground and 218
background tiles in every run. Tile completion time was similar. The earlier
one-thread RAM increase at `35a6b9ce` did not repeat at the integrated tip.
Per-process samples showed transient peaks in Python and Chromium at
different times, leaving the cause of the earlier increase unresolved.
The default was faster for Micro Grain but raised its RAM at both views.
The shipping setting stays at one thread.

For AVIF Gain Map delivery, both revisions exported the same Sony Clean Small
grade at native size, Q90, dithering off, with CPU delivery forced. Each run
used a fresh profile. The cold session never opened Grade. The warm session
waited for its finished Grade preview and native GPU noise measurement.

| CPU AVIF export | Cold | After Grade |
| --- | ---: | ---: |
| Round-one base `deb2fc6f` | 80.79 s | 79.50 s |
| Integrated tip `0e1563d4` | 64.89 s | 64.04 s |

Both revisions produced cold SHA-256
`42b82f61a4c7f818b339cd3026937683b846641fc5d4a304dbb5b2f050351fdb`
and warm SHA-256
`845c9495f9a6146ee857872072287379df8179d18e925d3d1bf724ba5ec3adbb`.
Across all decoded pixels, the cold-to-warm difference was HDR ΔE ITP
0.669 mean / 2.075 p99 and SDR ΔE 2000 0.136 mean / 0.663 p99.
Cold delivery measured the native source on the CPU. Warm delivery reused
the GPU noise model under the same native cache key, a behavior already
present in round one. Export behavior remains open for Steve's decision.

## November 21 — Windows PC Denoise triage (INT-2)

Unpackaged Electron at 2560 × 1440, Sony `_DSC7970.ARW` (7968 × 5320),
lens off and harsh-speck cleanup ×2.5. Each sample used a fresh app under
the GPU lock. RAM is sampled whole-app use in decimal GB. The existing 10%
timing allowance applies.

| Action | First sharp at 110% | All 247 native tiles | Peak RAM | Revision or condition |
| --- | ---: | ---: | ---: | --- |
| Forced CPU Clean Small | 4.01 s | 14.73 s | 2.21 GB | Round one, `411f0cc6`. INT-2a had sampled 2.38 GB here. |
| Forced CPU Clean Small | 4.02 → 3.81 s | 14.76 → 12.29 s | 2.42 → 2.19 GB | Immediately before and after CG-2, `386c05d0` → `ad5e7554`. |
| Forced CPU Clean Small | 3.76 → 3.68 → 3.59 s | 12.36 → 12.27 → 12.25 s | 2.42 → 2.47 → 2.42 GB | After MG-1 (`665c06b5`), pre-MEM-1 (`35a6b9ce`), and integrated triage (`6bb48eee`). |
| Forced CPU Clean Small | 3.53–3.55 → 3.54–3.59 s | 12.08–12.10 → 12.15–12.22 s | 2.05–2.15 → 2.38–2.65 GB | Same `35a6b9ce` code, alternated OpenCV default (12 threads) and MG-1's one-thread setting across four fresh apps. |

The same-revision comparison isolates MG-1's startup OpenCV setting as a
contributor to the peak increase first seen in INT-2a (2.38 → 2.61 GB).
The largest resident process varied between runs. Changing OpenCV's
process-wide setting during a request is unsafe, and reverting it at
startup would also change threading for Micro Grain's tile workers. The
startup setting remains as shipped.

For MEM-1, SHA-256 matched on the finished GPU Clean Small HDR and SDR
Grade frames at Fit and 110%. The comparison used `35a6b9ce`, the first
parent of the MEM-1 merge, and the integrated `6bb48eee`.

With matching GPU Grade warm-up, full-size CPU AVIF Gain Map export was
62.03 → 67.71 s (peak whole app 7.15 → 7.21 GB) from `35a6b9ce` to
`6bb48eee`. Export SHA-256 matched: `25eb92e41746dcb64694de5291384026ca447fa0548440da223f96ffa9d2a2d2`.
Proof produced the same file hash on both revisions. The exploratory
pre-MEM-1 cold export differed from its Proof before the Grade warm-up was
matched. Proof took 103.82 s after the warm-up on `6bb48eee`; the cold
pre-MEM-1 observation was 108.94 s, with different starting caches.

## November 21 — Windows PC interim Denoise integration (INT-2a)

Unpackaged Electron at 2560 × 1440, Sony `_DSC7970.ARW` (7968 × 5320)
from the shared staged copy, harsh-speck cleanup ×2.5, one observation per
condition under the same GPU lock. Times start at the user action. RAM is
sampled whole-app use in decimal GB. Use the existing 10% timing allowance
for shared-machine variation.

| Action | Comparison | Conditions |
| --- | --- | --- |
| Lens-corrected CPU Micro Grain, first sharp at 110% | 10.07 s, 2.11 GB | `35a6b9ce`, Lensfun Auto, native AVIF viewport. Earlier MG-2 RGBA8 sample was 10.38 s, 2.05 GB. |
| Lens-corrected CPU Micro Grain, settled Fit | 29.30 s, 3.43 GB | `35a6b9ce`, straight from the initial 110% picture, exact 1610 px AVIF. Earlier MG-2 sample after panning was 27.30 s, 3.43 GB. |
| Forced CPU Clean Small, first sharp at 110% | 3.48 → 3.50 s | Same `35a6b9ce` code, OpenCV default (12 threads) → shipping one thread. Lens off, CPU preparation and WebGPU presentation. A temporary launch hook restored the OpenCV default at the startup call, then was removed. |
| Forced CPU original-size Q90 SDR JPEG export with Clean Small | 19.13 → 18.01 s | Same OpenCV pair. Timed from Export to the completed file and status. JPEG bytes were identical. |
| Forced CPU Clean Small, first sharp / all native tiles / peak RAM | 3.85 → 3.50 s / 14.01 → 11.84 s / 2.38 → 2.61 GB | `411f0cc6` → `35a6b9ce`, isolated apps in the same locked run, lens off. Current tip also measured 2.48 GB with OpenCV at its default. The revision comparison includes the other round-two changes. |

## November 21 ? Windows PC CPU Micro Grain visible area

Windows PC, Ryzen 5 7600, unpackaged Electron at 2560 ? 1440, Sony
`_DSC7970.ARW` (7968 ? 5320), HDR Grade, Lensfun Auto applied and harsh-speck
cleanup ?2.5. MG-2 uses the region renderer in `2fbd9672`, based on `52c94217`. Use the existing 10% timing
allowance for shared-machine variation. RAM is sampled whole-app use in
decimal GB. The locked runs used RGBA8 for native detail. Separate targeted
checks cover the final HDR AVIF response, whose viewer latency remains open.

| Action | Earlier observation | MG-2 verification | Conditions |
| --- | ---: | ---: | --- |
| First CPU Micro Grain picture | 58.04 s / 3.07 GB | 10.38 s / 2.05 GB | Earlier MG-1 was a reduced 4096 px picture at 78% with the withdrawn Lensfun strip trial. MG-2 is sharp native detail at 110%. |
| Pan to the far corner | No native detail | 3.81 s / 1.95 GB | At 110%, outside the initial tile region. The first MG-2 run sampled 2.68 GB during the pan. |
| Fit immediately after panning | ? | 0.012 s | Approximate 960 px underlayer at Fit layout. |
| Settled CPU Micro Grain Fit | 29.93 s / 4.10 GB | 27.30 s / 3.43 GB | 1610 px. The final Fit follow-up releases cached tiles as their pixels are copied into the whole frame. |

Both native Sony regions (centre and lower right, about 43 MB of float32
pixels together) matched independent whole-frame CPU development and Grade
byte for byte. Canon Lensfun coverage used signed inputs with distortion,
TCA, vignette and indexed crop/rotation. The cold Sony first picture is
still about ten seconds. MacBook Neo memory has yet to be measured.
## November 21 — AVIF Gain Map and full-size Proof Grain sharing

Windows PC, standalone production CPU export and Proof on Sony
`_DSC7970.ARW` at 7968 × 5320, with Clean Grain Small in both renditions.
Default encoding settings and developed RAW, from invocation to encoded
result or ready Proof artifact. One sample per action and revision.
Before was `52c94217`. After was DLV-1 on `sprint/delivery-grain-share`.
The initial five-minute GPU lock expired during the last arm, so only the
after Proof sample was completed in a second locked run. Export before
included a cold noise-model measurement of about one second. The other
arms reused that model. Peak RAM is the standalone backend working set
sampled every 20 ms, with a 5% allowance for sampling variation.

| Action | Wait before → after | Peak RAM before → after | Grain renders |
| --- | ---: | ---: | ---: |
| AVIF Gain Map export | 54.51 → 44.88 s | 6.211 → 6.206 GB | 2 → 1 |
| Full-size AVIF Proof | 94.56 → 60.08 s | 6.212 → 6.205 GB | 4 → 1 |

All four encoded files had SHA-256
`dc36fa40678dfe5070ad831d3d4e99b0c1894a6677cd544ea282db124634ef8c`.
Both rendered Proof endpoints matched their own before hashes as well.
The one shared RGB Grain frame is 508,677,120 bytes at this resolution.
The native AVIF path already exceeded the 4 GB app ceiling in this CPU test.

## November 21 — Windows PC GPU Grain Fit scheduling trial

Windows PC, unpackaged Electron at 2560 × 1440 and a 2 GiB graphics
setting. Sony `_DSC7970.ARW` (7968 × 5320), HDR Grade, lens correction
off, harsh-speck cleanup ×2.5. One locked Electron run on base
`411f0cc6`, first with the original renderer and then with the trial
renderer. The second arm reused the backend process. In particular,
the full cold Clean and Micro enable waits include startup and source
preparation, and their differences cannot be attributed to the shaders
or queue changes alone.

| Action | Original renderer | Trial renderer | Timed stage |
| --- | ---: | ---: | --- |
| Micro Color at 110% (62%, 43%, 71%) | 1.94 / 1.68 / 1.65 s | 1.61 / 1.81 / 1.73 s | The three settled waits showed no consistent gain. |
| Micro enable to exact Fit | 24.15 s | 12.67 s | Exact native reduction 15.02 → 12.47 s. |
| Cold Clean Small enable to exact Fit | 8.79 s | 4.18 s | Native fit 1.79 → 1.86 s, native reduction 2.49 → 2.18 s. |

The GPU produced matching full-frame SHA-256 hashes in all five pairs.
The two Fit captures were 1610 × 1075 and included all four photo edges
after the native strip reduction. The three native captures were 2462 ×
1333 and included partial tiles. All five pairs stayed on the GPU. The run
used wall-clock stage timing. It did not collect per-pass GPU timestamps.

`bef10902` keeps the Fit scheduling change: two cores sharing one Bayer
band submit together, and at most two Fit reduction rectangles are queued.
Clean did not use the experimental halo trim, so its reduction stage
isolates the scheduling change. The Micro trial also trimmed late colour
work. That trim did not consistently improve the slider and was dropped.
The timing of Micro Fit with the final scheduling-only patch still needs an
isolated pair. AHD resource pooling, calibration fetch overlap and
measurement-submit batching remain open without measured user-visible gains.
On the MacBook Neo, profile the AHD, wavelet and colour passes separately,
and check Fit queue overlap and peak app memory on both the Canon and Sony.

## November 21 — Adaptive Denoise parity check

Unpackaged Electron on the Windows PC at 2560 × 1440, with a 1500 × 1000
synthetic noisy TIFF. The driver selects Standard explicitly and uses CPU
preparation with WebGPU reconstruction for Fine and Clean Grain. These
single observations include diagnostic readback.

| Action | Pre-sprint `f424bbdd` | Sprint `629d8898` with updated driver |
| --- | ---: | ---: |
| Fine Grain preparation and readback | 1.33 s | 1.28 s |
| Clean Grain preparation and readback | 1.20 s | 1.28 s |
| Clean Grain live blend and readback | 0.68 s | 0.67 s |

## November 21 — Grade Grain forced-budget recovery replay

Windows PC, RTX 4070 Ti, unpackaged Electron at 2560 × 1440, working changes
based on `0ab656bb`. Clean Grain Small at Fit on the approved 7968 × 5320
`_DSC7970.ARW`, lens off and harsh-speck cleanup ×2.5. This single
forced-budget replay verifies routing and gives no same-condition speed comparison.

| Action | Total wait | Conditions |
| --- | ---: | --- |
| Enable under forced Grain budget | 23.11 s to return with CPU Grain ready | 128 MiB test budget. The backend spent 16.65 s preparing Grain. |
| Restore Auto and retry | 5.81 s to accepted GPU picture | Same action ID, prior noise measurement reused. The entire two-phase action took 28.92 s. |

## November 21 — Windows PC CPU Grain sprint

Windows PC, isolated Electron at 2560 × 1440, Sony `_DSC7970.ARW`
(7968 × 5320), Clean Grain Small, lens correction off and harsh speck
cleanup at ×2.5. Grain preparation was forced to the CPU with normal GPU
presentation. The baseline `f424bbdd` and the first implementation ran in
one GPU-lock session. Rounds two and three each used one more locked session
under the same conditions, building on `dbe4a215` and `68944ed0` respectively.

| Action | Baseline | First implementation | Round two | Round three | Conditions |
| --- | ---: | ---: | ---: | ---: | --- |
| Enable at 110% to the first sharp picture | 21.94 s | 17.34 s | 4.74 s | 4.25 s | Windows PC, cold Grade preparation, HDR |
| Release Grain Evenness at 110% to the matching sharp picture | 19.62 s | 15.80 s | 3.11 s | 2.63 s | Windows PC, HDR, whole-photo grain fit reused |
| Whole-photo preparation, enable / release | 17.28 / 15.63 s | 17.49 / 15.83 s | 15.07 / 13.30 s | 15.69 / 13.98 s | Windows PC, from preparation start to all native tiles ready |
| Sampled peak whole-app RAM, enable / release | 2.21 / 2.39 GB | 2.34 / 2.57 GB | 2.54 / 2.74 GB | 2.33 / 2.24 GB | Windows PC, through native fill, decimal GB |
| Backend RAM at the whole-app peak, enable / release | — / 1.22 GB | — | 1.23 / 1.41 GB | 0.96 / 0.85 GB | Windows PC, charged bytes at each action's whole-app peak |

Round two met the quarter-wait target of 5.49 s. Whole-photo preparation
improved by 13% on enable and 15% on release. On enable the cached noise-model
request took 7 ms, grain fit 1.16 s, scratch setup 4 ms and the visible-tile
batch 1.49 s. The renderer
loaded reduced and native source proxies, then drew 12 GPU tiles for the
visible picture. The quick underlayer issued no prepared Fit read.
The native queue logged 29 foreground and 218 background CPU tiles across
the enable. Summed worker times were about 74 s each for wavelet and colour,
and 0.69 s for writes. The 2.74 GB release peak included 1.41 GB charged to
the backend and 1.08 GB across the two largest Electron processes.

Round three capped simultaneous native Grain workspaces across Grade and
Library at five on the 12-logical-CPU PC. The isolated Sony backend peaked
at 0.92 GB working set, down from 1.31 GB with round two's twelve workers.
Both returned to about 0.61 GB at fill completion. The same source, scratch
reservation and cache produced byte-identical native pixels and sampled Fit
reads on both Sony and Canon. The locked run met the first-picture and RAM
targets. The 30% whole-photo speed target remains open.

The Windows PC offline comparison against `f424bbdd` matched the bytes of
the entire native image and sampled Fit reads for Sony `_DSC7970.ARW` and
Canon `IMG_0790.CR2`. On the Sony, the contiguous layout reduced summed
worker time writing scratch from 12.45 s to about 0.70 s. Round two matched
the bytes again after switching to append-on-write scratch, batching scratch
reads and reusing wavelet and colour arrays. The 768-pixel trial with six
workers finished the Sony in 10.73 s and peaked at 1.53 GB in the offline
backend. The same trial series measured 1.33 GB for the baseline backend.
Twelve workers with 768-pixel tiles raised that peak to 2.32 GB for 10.64 s.
The app keeps the existing 512-pixel tile size.
## November 21 — Windows PC native Clean Grain colour

One locked run on the CG-2 build in unpackaged Electron at 2560 × 1440.
Sony `_DSC7970.ARW` (7968 × 5320), Clean Grain Small, lens correction off,
harsh speck cleanup ×2.5 and a cached noise model. Grain ran on the CPU
with GPU presentation. The CPU-1 values are its round-three enable sample.

| Action | CPU-1 | CG-2 |
| --- | ---: | ---: |
| Enable at 110% to the first sharp picture | 4.25 s | 4.19 s |
| Whole-photo preparation through all native tiles | 15.69 s | 14.16 s |
| Sampled peak whole-app RAM through native fill | 2.33 GB | 2.42 GB |

Whole-photo preparation was 18% faster than the original 17.28 s enable
baseline. The 30% target remains open, and the sampled RAM rose by 0.09 GB
against CPU-1. All 859 native Canon and Sony tiles matched the bytes of the
original preparation across both splotch sizes. An earlier Sony corner probe
showed two differing float32 values before packing. The original OpenCV
magnitude stage reproduced that variation when compared with itself, and
the complete repeat matched even before packing.

## November 21 — Large-photo Grain in Grade

Windows PC, unpackaged Electron at 2560 × 1440, 2 GiB graphics setting,
device texture edge 16,384, HDR Grade and lens correction off. Measured
once on the GPU-1 implementation based on `f424bbdd`, from action start
through the settled picture. Fine Fit includes the first calibration.
Clean Small Fit reused the calibration. The 110% rows are warm zoom
transitions using a 2462 × 1332 native viewport. App peak is sampled
whole-app memory. GPU peak is the larger of the renderer's logical estimate
and the recorded resident-plus-reservation total, in bytes.

| Input | Method | View | GPU wait (s) | Fit / reduction reservations (B) | GPU peak (B) | App peak (B) |
| --- | --- | --- | ---: | --- | ---: | ---: |
| DSC00636.ARW, 8660 × 5784 | Fine | Fit | 15.28 | 85,599,904 / 108,601,968 | 232,531,688 | 1,969,376,105 |
| DSC00636.ARW | Fine | 110% | 1.80 | Reused | 284,674,512 | 2,117,039,245 |
| DSC00636.ARW | Clean Small | Fit | 6.12 | Reused / 158,722,864 | 389,847,792 | 3,179,560,955 |
| DSC00636.ARW | Clean Small | 110% | 1.30 | Reused | 406,139,312 | 2,202,131,890 |
| Synthetic linear TIFF, 9504 × 6336 | Fine | Fit | 7.94 | 85,599,904 / 106,361,336 | 231,337,560 | 2,722,068,767 |
| Synthetic linear TIFF | Fine | 110% | 2.02 | Reused | 323,593,752 | 3,219,134,752 |
| Synthetic linear TIFF | Clean Small | Fit | 6.14 | Reused / 156,157,368 | 406,279,304 | 3,646,434,739 |
| Synthetic linear TIFF | Clean Small | 110% | 1.32 | Reused | 483,514,248 | 2,529,585,441 |

The prior calibration refused both sizes at either zoom before reserving
GPU Grain memory. CPU fallback wait and memory were not measured in this
run. In a separate locked Windows PC merge check at the same graphics setting,
the Sony stayed on the GPU in Clean Small at Fit and 110%, and in Bayer Micro
Grain at 110%. The correlated log recorded 85,599,904 B for calibration,
158,722,864 B for Clean Fit reduction and 77,083,920 B per admitted Micro
Bayer region. Finished-pixel CPU agreement and the large Bayer Micro Fit
check remain open.

## November 21 — CPU Micro Grain tile workers

Windows PC, Ryzen 5 7600, unpackaged Electron at 2560 × 1440 under the shared
GPU lock. Sony `_DSC7970.ARW` (7968 × 5320), Lensfun Auto, harsh-speck
cleanup ×2.5, 78% zoom. The GPU refused Micro Grain with lens correction on.
Use the existing 10% timing allowance for these single observations and
for the separate CPU export comparison. Grade RAM is the sampled whole-app
peak in decimal GB.

| Action | Before | With tile workers and trial lens strips | Conditions |
| --- | ---: | ---: | --- |
| First CPU Micro Grain picture | 84.07 s | 58.04 s | Windows PC, HDR, reduced 4096 px picture. Before is the TRI-1 Full-tier measurement. |
| Peak app RAM during first picture | 3.58 GB | 3.07 GB | Windows PC, same Grade observations. |

The replay on `411f0cc6` logged 82.88 s for the CPU preview request and showed
the reduced picture. The driver initially waited for a full-resolution picture
and skipped baseline export. It accepted the reduced picture on the changed
run. The five-minute lock expired while the app was exporting. The Lensfun
strip trial later failed byte parity and was withdrawn. The 58.04 s and
3.07 GB observations include the trial and need a repeat on the final code.

A separate paired Windows PC run called the production CPU exporter directly,
after opening the same RAW. Original-size Q90 Ultra HDR JPEG, both renditions
on Micro Grain, the HDR peak guarantee enabled and metadata off. Export time
was 100.46 s on `411f0cc6` and 59.71 s on `2309417c`. The encoder wrote the
same SHA-256 on both: `8d5256cf05dacbc6c540e4075e22c5b832714eaaaa438993be4d61802a858706`.
Lens-corrected RAW development and native Micro Grain output also matched
byte for byte on Canon `IMG_0790.CR2` (manual EF-S 18–135 profile) and the
Sony (Auto). The paired JPEG exports used the Sony.

## November 21 — CPU Micro Grain source reuse

Windows PC, Ryzen 5 7600, unpackaged Electron at 2560 × 1440 under the shared
GPU lock. Sony `_DSC7970.ARW` (7968 × 5320), Lensfun Auto applied, speck cleanup
at ×2.5, 78% zoom, Full tier. The GPU refused Micro Grain because lens
correction was on, so Grade presented the 4096 px CPU picture. Timing starts
at the action and ends after the updated picture appears. Repeated timings
use a 10% noise allowance. Peak app RAM is sampled across the app's processes
against the existing 4 GB Denoise ceiling. Fast tests were running during
parts of the measurements.

| Action | Before (`deb2fc6f`) | With source reuse | Peak app RAM before / after | Conditions |
| --- | ---: | ---: | ---: | --- |
| First Micro Grain picture | 83.79 s | 84.07 s | 3.63 / 3.58 GB | Windows PC, cold CPU Micro preparation at 78%, HDR. |
| Exposure +0.25 | 81.17 s | 2.04 s | 3.71 / 2.57 GB | Windows PC, same HDR view and Micro controls. |
| Switch to generated SDR | 79.25 s | 2.42 s | 3.86 / 2.33 GB | Windows PC, same zoom and Micro controls, no inactive-lane prefetch. |

The new run computed the Micro source once (81.92 s); the two later actions
each logged a source cache hit. The first lens-corrected preview still needs
a cold check on the MacBook Neo.

## November 21 — Denoise CPU fallback waits

MacBook Neo, A18 Pro and 8 GB, working changes based on `ed7e4a83`.
The 7968 × 5320 Sony `_DSC7970.ARW` used Clean Grain Small and harsh speck
cleanup at ×2.5. Allow 10% variation when comparing repeated runs under the
same conditions. These measurements describe the remaining work.

| Action | Total wait | Denoise work | Conditions |
| --- | ---: | ---: | --- |
| Enable at 110% with cold CPU preparation, HDR and generated SDR | 20.54 / 20.62 s | 17.54 / 17.53 s to prepare the whole photo | Isolated Electron at 1408 × 794, forced CPU Grain preparation with normal GPU presentation. From enable to the matching exact picture. |
| Release Grain Evenness at 110% | 18.08 s | 15.11 s to build new prepared pixels | Same Electron check, HDR. The brightness-grain fit was reused. |
| Enable at Fit with CPU preparation already available, HDR and generated SDR | 2.58 / 2.41 s | Existing preparation read at Fit size | Same Electron check, matching exact picture. |
| CPU preview after two Exposure edits, 1600 px | 1.50 / 0.72 s | 0.66 / 0.29 s to measure noise again | Isolated backend only, lens off. First request included the cold source resize. Repeating the same Exposure took 0.16 s with no measurement. |
| CPU preview after two Exposure edits, 4096 px | 4.86 / 3.85 s | 0.57 / 0.58 s to measure noise again | Same backend check. Repeating the same Exposure took 0.96 s with no measurement. |

The CPU preview timings include response encoding. Browser display is outside
that measurement. Whole-photo CPU preparation and CPU preview noise
measurement still use their existing algorithms.

The 90-second Library smoke drew all nine visible photos, first in 0.4 s.
The test app peaked at 2.87 GB. The system reserve check failed when available
memory fell to 1.25 GB against the 2 GB floor. Steve's Electron window was
open throughout. [Library run](../../codebase/output/quick-library-check/denoise-fixes/report.json)

## November 20 — Streamed GPU JPEG export trial

MacBook Neo, 8 GB; original size, Q90, 1,000-nit Ultra HDR target, and the
faster November 20 CPU route. Timing is Export click to saved file and success
status. Peaks are sampled whole-app physical footprint in decimal GB. The
asterisk marks the final uncompressed strip connection; other readings are
from the first streamed implementation and its rechecks. A pressure stop
is not a completed export.

| RAW and Denoise | Format | CPU (s) | GPU (s) | GPU peak (GB) |
| --- | --- | ---: | ---: | ---: |
| Canon, off | Ultra HDR | 20.04 | 17.75 | 3.012 |
| Canon, Fine Grain | Ultra HDR | 21.33 | 24.48 | 2.951 |
| Canon, Clean Grain Small | Ultra HDR | 28.57 | 20.52 | 3.122 |
| Canon, Clean Grain Large | Ultra HDR | 33.68 | 24.73 | 3.117 |
| Canon, off | SDR JPEG | 3.85 | 2.64 | 1.967 |
| Canon, Fine Grain | SDR JPEG | 6.27 | 16.61–38.22 | 2.74 or less |
| Canon, Clean Grain Small | SDR JPEG | 9.26 | 4.94–39.28 | 2.71 or less |
| Canon, Clean Grain Large | SDR JPEG | 13.45 | 4.89* (5.05–5.44 earlier) | 1.986* |
| Sony, off | Ultra HDR | Pressure stop | Pressure stop* | No completed peak (last sample: 2.941*) |
| Sony, Fine Grain | Ultra HDR | 25.38 | 26.49* | 3.771* |
| Sony, Clean Grain Small | Ultra HDR | 32.60 | 31.19* | 3.761* |
| Sony, off | SDR JPEG | 6.45 | 5.41 | 3.024 |
| Sony, Fine Grain | SDR JPEG | 11.64 | 8.42 | 3.023 |
| Sony, Clean Grain Small | SDR JPEG | 19.84 | 10.20–12.64 | 2.986 |

Before this work, Canon Fine Grain/Small Clean Grain GPU Ultra HDR peaked at
3.54/3.70 GB; Canon Large stopped. Sony was refused before upload at a **5.332 GB
estimate**, not a measured peak. Only the Canon-size Clean Grain Large SDR
case qualified for the new default: 60–64% shorter wait and passing colour
checks. [Memory, parity and default decision](briefs/gpu-export-memory-2026-11-20.md)

## November 20 — Micro Grain in Grade and delivery

MacBook Neo, A18 Pro, 8 GB, macOS 27.0.1. Unpackaged Electron, 1408 × 794 window, lens correction off, signed AHD, harsh-speck cleanup ×2.5. One action-to-presented-picture observation per cell. The Canon Grade measurements are from the same session; the Sony run stopped on system memory pressure after Micro Grain, before the other methods. Peak is sampled whole-app physical footprint, in decimal GB.

| RAW / method | Enable at 110% (s) | Slider at 110% (s) | 800 px pan (s) | Fit quick / exact (s) | Grade peak (GB) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Canon IMG_0790.CR2 / Standard | 0.60 | 0.46 | 0.45 | — / 0.11 | 2.55 |
| Canon / Clean Grain, Small | 1.58 | 0.05 | 0.27 | — / 2.52 | 2.20 |
| Canon / Micro Grain | 5.52 | 1.26 | 0.82 | 0.08 / 6.07 | 2.09 |
| Sony _DSC7970.ARW / Micro Grain | 7.27 | 1.24 | 1.20 | 0.10 / 16.00 | 2.81 |

The dash means no separate quick presentation was observed. The single slider action changed Standard Luminance or Clean/Micro Color from its current value to 62%. Micro Grain keeps the previous picture until the new viewport is ready. Grouping adjacent Bayer tiles shortened the Canon slider wait from 1.76 s to 1.26 s, still above the isolated 0.25–0.30 s feasibility estimate.

Original-size Ultra HDR JPEG delivery, Q90 and a 1,000-nit target. The three Sony export observations are from the same session and use the CPU. Canon Micro Grain delivery ran separately before the Grade Bayer band change, which does not affect delivery.

| RAW / method | Export wait / peak | Full-size Proof wait / peak |
| --- | ---: | ---: |
| Canon / Micro Grain | 31.50 s / 2.68 GB | 46.11 s / 2.62 GB |
| Sony / Standard | 22.72 s / 3.47 GB | — |
| Sony / Clean Grain, Small | 29.24 s / 3.46 GB | — |
| Sony / Micro Grain | 67.10 s / 3.49 GB | 95.57 s / 3.48 GB |

Micro Grain Proof and export JPEGs are byte-identical on each RAW. [Design and validation](briefs/denoise-micro-grain-app-2026-11-20.md)

## November 20 — Denoise from the Library with real clicks

MacBook Neo, A18 Pro, 8 GB, 1408 × 794. Normal `npm start` Electron with an isolated profile; Canon `IMG_0790.CR2` copied from HDR Test Images into scratch. Clicks use the real switch and menu. Times are milliseconds from the trusted click/selection to the matching exact WebGPU picture, not to the end of saving or Library thumbnail work. One sample per entry. Each step checked the visible centre pixels, the menu on successive frames, the acknowledged edit, and the sidecar on disk. The photo started without a grade, then reopened into a new session with its saved enabled Standard grade; it reopened again with enabled Micro. No source originals were modified.

| Denoise method | Fit Off / warm On | 110% Off / warm On |
| --- | ---: | ---: |
| Standard | 36 / 31 | 131 / 484 |
| Fine Grain | 22 / 34 | 212 / 333 |
| Clean Grain | 24 / 32 | 111 / 332 |
| Micro Grain | 162 / 31 | 136 / 99 |

| From ↔ to, enabled | Fit forward / back | 110% forward / back |
| --- | ---: | ---: |
| Standard ↔ Fine | 46 / 88 | 614 / 598 |
| Standard ↔ Clean | 47 / 100 | 919 / 577 |
| Standard ↔ Micro | 49 / 81 | 849 / 580 |
| Fine ↔ Clean | 45 / 47 | 990 / 499 |
| Fine ↔ Micro | 46 / 47 | 835 / 449 |
| Clean ↔ Micro | 48 / 50 | 850 / 598 |

Fresh Standard On: 314 ms. First selection at Fit: Fine 3.00 s, Clean 2.82 s, Micro 7.98 s. First Micro selection at 110%: 1.57 s. Rapid Micro → Clean settled on Clean in 47 ms at Fit and 877 ms at 110%. Before the fix, the pointer could not make the second pick while the menu disabled itself, and at 110% the screenshot still showed the preceding method even when Micro's exact GPU frame was ready. After the fix, the pixels changed on all toggles and method pairs, and every pick kept its label through settlement. The measured app footprint peaked at 2.60 GB; exact native detail still needs more work than a cached Fit switch.

Steve's November 20 Desktop session (started 19:01:50 local) saved `358187…` = Clean Off, `7ec8fc…` = Clean On, `99be63…` = Micro On, `eb04d4…` = Micro Off. The independent SDR grade stayed Fine On. Neither these identities nor the click tests showed a stale Standard save or undo. The source hand-off rejected his current grade because the Desktop photo had a saved grade in the Library database but no indexed file row. Current grades now qualify independently of that file row; genuinely stale hand-offs are still refused. This changes background Library work, not which method Grade loads. At 110% the Library can still finish its own whole-photo redraw because Grade only has a visible region.

The 1.61 s CPU event in Steve's session was Bayer noise measurement, not CPU rendering of the Grade picture. His session logged 83 Micro region requests, 478 HDR source-tile requests and a 1.93 GB sample. The Micro region requests feed Bayer data to WebGPU; the HDR tile requests deliver developed source pixels. In the click run, first Fit Micro used 28 distinct Bayer requests; prepared Fit Micro switches needed none. At 110%, the measured Micro pair switches used 12–19 distinct Bayer regions, and other native switches commonly requested 36 distinct HDR tiles. The counts are not 36 retries of one tile, but returning to methods at 110% can still transfer source tiles again. The test passed 62 measured transitions. The separate plain Electron Library quick check pictured the scratch Canon. Receipts: `codebase/output/denoise-clicks-{rapid-before,trace,final,final-backend}.log`.

## November 20 — Denoise transitions and Micro Grain throughput

MacBook Neo, A18 Pro, 8 GB, 1408 × 794. Normal `npm start` Electron with an isolated profile. Canon `IMG_0790.CR2`, 110%, signed AHD, lens off and speck cleanup ×2.5. Times are seconds to a matching exact Grade presentation, not completion of background scopes. A dash means no new picture during the observation. The transition comparison is pre-Micro `12a945bf`, `ccad5c92` before the fixes, and the transition fix with the initial speed patch, from `normal-prebuild-retry.log`, `normal-before.log` and `normal-canon-final.log`. Repeated observations are shown as ranges; cold numbers include initial preparation.

| Method | Pre-Micro off / warm on | Off, before → after | Warm on, before → after |
| --- | ---: | ---: | ---: |
| Standard | 0.07 (another redraw at 1.41) / 0.45 | 0.09 (another redraw at 1.52) → 0.16 | 0.49 → 0.47 |
| Fine Grain | no redraw / 0.27 | — → 0.11 | 0.33 → 0.29 |
| Clean Grain | no redraw / 0.33 | — → 0.11 (another redraw at 0.25) | 0.37 → 0.33 |
| Micro Grain | unavailable | 0.14 → 0.11 | 0.06 → 0.06 |

| From → to, while enabled | Pre-Micro | Before | After transition fix |
| --- | ---: | ---: | ---: |
| Standard → Fine | 0.51 warm / 1.37 cold | 0.57 warm / 1.47 cold | 0.58–0.61 warm |
| Fine → Standard | 0.44 | 0.50 | 0.51 |
| Standard → Clean | 0.74 | 0.77 | 0.78 |
| Clean → Standard | 0.45 | 0.50 | 0.49 |
| Standard → Micro | unavailable | 5.47 cold | 5.58 cold |
| Micro → Standard | unavailable | 0.50 | 0.55 |
| Fine → Clean | 0.33–0.72 | 0.34–0.78 | 0.38–0.79 |
| Clean → Fine | 0.29 | 0.30–0.34 | 0.33 |
| Fine → Micro | unavailable | 1.36–1.37 | 1.33 |
| Micro → Fine | unavailable | 0.32–0.36 | 0.31 |
| Clean → Micro | unavailable | 1.34–1.37 | 1.33–1.35 |
| Micro → Clean | unavailable | 0.35–0.37 | 0.49 |

Cold Standard enable was 1.11 → 1.17 s. A same-turn Micro bypass-to-Clean selection then drew Clean at Fit in 0.06 s. The 12 settled directions all landed on the selected menu and source. No settled menu rollback or silent CPU fallback was observed in either matrix. The method race reproduced in a regression test and in the normal pre-Micro app: with a 0.25 s save delay, bypassing Clean then immediately enabling and selecting Fine left the menu and saved edit on Fine, but the Grade source on Clean/original, with no exact replacement in 40 s.

| Micro Grain wait | Earlier integrated | Normal-app before | Normal-app optimized |
| --- | ---: | ---: | ---: |
| Canon Color at 110% (62%, 74%) | 1.26 | 1.35 / 1.55 | 0.80 / 0.70 |
| Canon 800 px pan at 110% | 0.82 | 0.95 | 0.97 |
| Canon quick / exact Fit | 0.08 / 6.07 | 0.10 / 6.82 | 0.11 / 4.45 |
| Sony Color at 110% (62%, 74%) | 1.24 | — | 0.75 / 0.72 |
| Sony 800 px pan at 110% | 1.20 | — | 1.31 |
| Sony quick / exact Fit | 0.10 / 16.00 | — | 0.11 / 12.07 |

| Canon Color profile at 110%, seconds | Before | Optimized |
| --- | ---: | ---: |
| Action to exact presentation, with profiling | 1.28–1.29 | 0.67–0.68 |
| Three Bayer requests to headers (CPU correction plus request wait) | 0.81–0.82 | 0.17–0.18 |
| Bayer response bodies | 0.021–0.022 | 0.022–0.023 |
| AHD GPU pass intervals | 0.033–0.037 | 0.027 |
| Late wavelet and repair GPU pass intervals | 0.495–0.497 | 0.476–0.480 |
| Tiled Grade and other GPU pass intervals | 0.397–0.408 | 0.353–0.355 |
| Small readbacks, wall time per map | 0.015–0.023 | 0.016–0.020; late map 0.432–0.438 |

GPU rows combine overlapping Metal timestamp intervals within each category for work submitted before the exact presentation. The categories overlap one another and cannot be added or subtracted from elapsed time to estimate CPU idle, and the Grade group includes other renderer work. The three Bayer headers cost 0.86–1.06 s before and 0.17–0.24 s warm in separate runs. There is no full-pixel readback in the normal presentation; the small readback can wait behind queued GPU work, so the late map is not a transfer cost. For comparison, isolated 512-pixel tile probes measured AHD at 0.007–0.009 s and the late wavelet and repair at 0.255–0.260 s. The 0.30 s slider target and faster pans remain open. Receipts: `codebase/output/micro-grain-app/normal-{profile-before,canon-throughput,sony-throughput,profile-timing-after,profile-parity-before,profile-parity-after}.log`.

| Fresh profile with finished-pixel capture | Before | Optimized |
| --- | ---: | ---: |
| Canon Color at 110% (62%, 74%) | 1.20 / 1.23 | 1.26 / 0.70 |
| Canon quick / rebuilt exact Fit | 0.09 / 5.86 | 0.09 / 4.45 |
| Sony Color at 110% (62%, 74%) | 1.40 / 1.25 | 0.99 / 0.79 |
| Sony quick / rebuilt exact Fit | 0.09 / 15.90 | 0.12 / 12.86 |

At 74% Color, all eight finished-pixel pairs matched byte for byte: Canon and Sony, HDR and SDR, at 110% and exact Fit. The reduced-source cache was dropped before Fit, and the HDR timings include a confirmed native reduction. The 110% captures were 2542 × 1068; Fit was 1294 × 862 on Canon and 1291 × 862 on Sony. This checks Grade parity, not a new encoded export ceiling measurement. Native delivery and its highlight limiter were not changed. The Canon throughput runs sampled up to 2.37 GB of total app memory; the logged samples are not a continuous peak measurement. Receipts: `codebase/output/micro-grain-app/cold-{IMG_0790.CR2,_DSC7970.ARW}-{before,after}.log`.

## November 20 — Integrated byte-identical CPU JPEG export changes

MacBook Neo, A18 Pro, six cores, 8 GB, macOS 27.0.1 on AC. Unpackaged
Electron at 1408 × 794. Before `12a945bf`, after `d3836494`. Both used
the same Denoise code, CPU delivery, original dimensions, 0 EV, signed AHD,
speck cleanup 2.5 and lens correction off. SDR used Q90. Ultra HDR used
Q90, a full Q90 gain map, 4:2:0, automatic dither, a 1,000-nit target and
matching generated SDR. Metadata and sharpening were off.

One observation per completed case after Grade settled. Time starts with the
Export click and ends when the saved file and success status are available.
Whole-app peaks are sampled physical footprints in decimal GB. Interrupted
rows show the last observed maximum through the stop. Each run used the shared
GPU lock and stopped on system pressure, swap growth or the 4 GB app limit.

| RAW and Denoise | Format | Before (s) | After (s) | Peak before → after (GB) | Byte comparison |
| --- | --- | ---: | ---: | ---: | --- |
| Canon, Denoise off | Ultra HDR | 30.65 | 20.55 | 2.62 → 2.50 | Identical |
| Canon, Denoise off | SDR | 8.12 | 3.47 | 2.35 → 1.46 | Identical |
| Canon, Fine Grain | Ultra HDR | 33.40 | 23.56 | 2.30 → 2.26 | Identical |
| Canon, Fine Grain | SDR | 4 GB stop | 6.21 | 4.18 → 1.64 | No completed pair |
| Canon, Clean Grain Small | Ultra HDR | 44.48 | 30.67 | 2.40 → 2.24 | Identical |
| Canon, Clean Grain Small | SDR | 4 GB stop | 9.37 | 4.00 → 1.65 | No completed pair |
| Canon, Clean Grain Large | Ultra HDR | 48.03 | 32.70 | 2.40 → 2.39 | Identical |
| Canon, Clean Grain Large | SDR | Pressure stop | 14.05 | 3.58 → 1.65 | No completed pair |
| Sony, Denoise off | Ultra HDR | Pressure stop | Pressure stop | 2.63 → 2.65 | No completed pair |
| Sony, Denoise off | SDR | 16.81 | 6.05 | 3.40 → 2.12 | Identical |
| Sony, Fine Grain | Ultra HDR | 33.32 | 26.73 | 3.34 → 3.38 | Identical |
| Sony, Fine Grain | SDR | Pressure stop | 11.92 | 2.12 → 2.14 | No completed pair |
| Sony, Clean Grain Small | Ultra HDR | 41.15 | 35.50 | 3.34 → 2.86 | Identical |
| Sony, Clean Grain Small | SDR | Pressure stop | 21.35 | 3.92 → 2.37 | No completed pair |

Canon is `IMG_0790.CR2` at 5202 × 3464 and Sony is `_DSC7970.ARW` at
7968 × 5320. The six completed Ultra HDR pairs and both Denoise-off SDR
pairs matched byte for byte. The five traced Ultra HDR pairs had identical
decoded peak sequences and retry counts. The highest sampled peak for a
completed after run was 3.382 GB.

Canon Clean Grain Large saved 15.33 s (32%) and landed at 32.70 s, ahead of
the plan's 39–41 s forecast from its earlier 46.9 s wait. Sony Clean Grain
Small saved 5.65 s (14%) and landed at 35.50 s against the same forecast
from its earlier 43.3 s wait.

All five bounded stand-alone SDR Denoise runs completed at 1.64–2.37 GB.
The legacy runs stopped before publication, leaving native byte parity open
for those five cases. Sony Denoise-off Ultra HDR stopped on system pressure
on both versions. The matching cases above use full-size exports from the
two actual app versions.

[Implementation and measured stages](briefs/export-speed-plan-2026-11-20.md#integrated-result) ·
[Local timings, peaks and JPEG hashes](../../codebase/output/export-speed-app-2026-11-20/receipt.json)

## November 20 — CPU export speed prototypes

MacBook Neo, Apple A18 Pro, six cores, 8 GB, macOS 27.0.1, AC power.
App checkout `a217b2db`, shared GPU lock and macOS pressure/swap watcher.
Native signed AHD RAWs with speck cleanup 2.5 and lens off. HDR JPEG Ultra
HDR Q90, full-size map Q90, 4:2:0, auto dither, 1,000-nit Highlights and
generated SDR. No sharpening or metadata. The timings below are backend
stages with the RAW already open, except the two earlier app waits used
for the forecast. Peak figures are sampled process-tree physical footprint.

| Photo and action | Current | Prototype | Conditions and result |
| --- | ---: | ---: | --- |
| Canon `IMG_0790.CR2`, 5202 × 3464, Clean Grain Large, native HDR JPEG codec | 16.07–18.61 s | 12.00–12.13 s | Reused SDR inputs across retries, exact filter and compact decoded check. 4 passes in both, finished 1,000.00 nits, final decoded 999.00 nits, same JPEG bytes as app. Sampled 1.88 GB current and 1.65–1.74 GB exact bundle. |
| Sony `_DSC7970.ARW`, 7968 × 5320, Clean Grain Small, native HDR JPEG filter/repack and ceiling decode | 5.60 s | 3.41 s | Exact filter and compact check from the same native unfiltered encode. One pass, same JPEG bytes as app. Finished peak 388.65 nits, decoded 397.76 nits. Separate preparation with finished peak scan 5.30 s, unchanged native helper 1.26 s and 1.92 GB. First helper run stopped on OS pressure. |
| Canon native SDR finishing within Ultra HDR | 4.83 s | 2.12 s | Same denoised input, shared CPU pool, identical finished float bytes. HDR strip baseline 2.50 s. |
| Sony native SDR finishing within Ultra HDR | 3.80 s | 3.30 s | Same denoised input, shared CPU pool, identical finished float bytes. More aggressive two-worker test reached 2.41 s, while threading the HDR strips moved 2.97 → 3.38 s. |
| Canon native stand-alone SDR JPEG, Denoise off | 5.70 s | — | Completed current CPU export, Q90, 1.82 GB. Two attempts with native Fine Grain stopped on memory pressure and swap growth. |
| Canon native stand-alone SDR JPEG, Fine Grain Small | Pressure stops | 7.95 s | Bounded strip rendering and quantization, Q90. Completed prototype at 1.24 GB. |
| Canon 2601 × 1732 stand-alone SDR JPEG, Fine Grain Small | 3.61 s / 1.94 GB | 2.80 s / 0.67 GB | Same half-width and half-height input passed to both backends. Exact JPEG bytes. |
| Canon HDR, stronger local ceiling correction | 12.00 s exact bundle, 4 passes | 9.47 s, 3 passes | Rejected. Decoded 994.44 nits, SDR exact, HDR ΔE ITP mean 0.321 and P99.9 10.754. |
| Canon HDR, smoothing removed | 16.07–18.61 s, 4 passes | 9.93 s, 3 passes | Rejected. Initial peak rose from 1,224.88 to 1,561.60 nits. Final 993.67 nits. SDR exact, HDR ΔE ITP mean 11.26 and P99.9 48.97. File grew 12.05 → 22.25 MB. |
| Sony HDR, smoothing removed, filter/repack | 3.61 s | 0.62 s | Rejected. First decoded peak stayed 397.76 nits. SDR exact, HDR ΔE ITP mean 0.505 and P99.9 3.187. |
| Projected full Canon / Sony HDR export with exact changes | 46.91 / 43.33 s earlier real-app waits | About 39–41 s each | Forecast from same-Mac stage savings. Integrated app results are above. |

[Recommendations and evidence](briefs/export-speed-plan-2026-11-20.md)

## November 20 — Micro Grain Grade feasibility

MacBook Neo, A18 Pro, 8 GB unified memory, macOS 27.0.1, AC power.
Branch checkout at `e30b7c0d`. Electron 1408 × 794 under the shared
GPU lock, with the full suites idle. Canon `IMG_0790.CR2` and Sony
`_DSC7970.ARW`, Bayer highlights reconstructed, harsh-speck cleanup ×2.5,
lens correction off. Probe times use a native core of about 2430 × 1024
plus the round 3 haloes. Each GPU run fences submitted work. The figures
exclude UI and are warm medians unless a range is shown.

| Stage or action | Canon | Sony | Conditions |
| --- | ---: | ---: | --- |
| Signed AHD, CPU | 120 ms | 182 ms | Already prepared Bayer input. |
| Signed AHD, WebGPU | 8.9 ms | 7.1 ms | Resident input, four passes with shared Lab votes, about 116 MB logical allocation. |
| Round 3 late passes, 512 px tiles | 260 ms | 256 ms | Resident demosaiced viewport, default Color, about 144 MB logical allocation. |
| Round 3 late passes, 1280 px tiles | 202 ms | 203 ms | Same viewport and default Color, about 364 MB logical allocation. |
| Round 3 late passes, 1024 px tiles, Color 0% | 120 ms | 117 ms | No Small repair, about 274 MB logical allocation. |
| Round 3 late passes, simulated Fit | 1.78 s | 4.42 s | Repeated 512-pixel-tiled viewport over the approximate frame area. Bayer, transfer, reduction and Grade are additional. |
| Round 3 complete CPU viewport update | 0.94–1.22 s | 1.04–1.27 s | Three Luminance edits, one CPU thread, includes exact demosaic and filtering after 123 / 105 ms initial Bayer setup. |

The two isolated GPU stages passed finished HDR ΔE ITP and SDR ΔE 2000
at +3 EV. The higher mean / p99 for the late comparisons was 0.038 /
0.084 HDR and 0.010 / 0.028 SDR. The fixed comparison finish kept HDR
at or below 1000 nits. The allocations above are GPU resources in the
probe. The 4 GB whole-app gate for Micro Grain remains unverified.

The exact viewport probe was above the 150 ms warm first-picture
target before upstream Bayer work and the Grade draw. A live blend of
closely spaced exact samples also missed the colour gates. This stopped
the app integration. [Design and quality results](briefs/denoise-micro-grain-app-2026-11-20.md)

Both attempts to time Standard and Clean Grain in the same Grade session
were stopped by macOS memory pressure during app startup. In the earlier
MacBook Neo Grade trial, Clean Grain colour drags at 110% settled in
123–137 ms. Those are historical app waits and the values above cover
only the isolated GPU or CPU work.

## November 20 — Denoise export and full-size Proof attribution

MacBook Neo, A18 Pro, 6 cores, 8 GB unified memory, macOS 27.0.1, AC
power. Unpackaged Electron at 1408 × 794 under the shared GPU lock.
App code from `35b28d99`, measured in the `2aafece6` to `e8226aea`
checkout. Default delivery selection unless marked trial. Original
dimensions, JPEG Ultra HDR Q90, full gain map, 1,000-nit Highlights and
Proof target, generated SDR with the same Grain controls, metadata and
sharpening off. Native Bayer RAW with harsh-speck cleanup at 2.5 and lens
correction off. Durations start at the UI action except where indicated.
Memory is sampled whole-app physical footprint in decimal GB.

| Photo and action | Wait (s) | Peak (GB) | Conditions and result |
| --- | ---: | ---: | --- |
| Canon opening RAW to a sharp Grade view | 4.41–5.55 | 1.22 highest sampled | Fresh profiles. About 1.7 s harsh-speck cleanup and 0.7 s signed AHD. Outside delivery wait. |
| Sony opening RAW to a sharp Grade view | 9.17–10.30 | 1.32 sampled in trial open | Fresh profiles. Trial RAW development 7.79 s including 4.24 s cleanup and 2.58 s AHD. Outside delivery wait. |
| Canon Fine Grain, full-size Proof, automatic CPU, 0 EV | 46.65–47.49 | 2.41 across warm-up and two repeats | Warm-up 45.01 s. Three JPEG encode/check passes per action. Three matching Proof JPEG hashes. |
| Canon Fine Grain, full-size Proof, automatic CPU, +0.015 EV | 52.00 | 2.52 | Separate fresh artifact in continuous attempt, four JPEG codec passes. |
| Canon Clean Grain Small, full-size Proof, automatic CPU, 0 EV | 51.45–54.34 | 2.48 | Two observations, four JPEG codec passes per action and identical Proof JPEG bytes. Spread just above 5%. |
| Sony Clean Grain Small, trial HDR export, CPU fallback | Stopped after 25.6 from admission | 2.14 before stop | GPU refused before upload. Noise model 1.98 s, fit 0.96 s, remaining Grain 15.16 s and HDR strip render 6.17 s. System memory pressure stopped the SDR pass. |
| Sony Fine and Clean Small, full-size Proof, automatic CPU | Stops during first build | — | Three startup attempts stopped on macOS system pressure, once with observed swap growth. Earlier completed Sony runs are below. |
| Canon Fine Grain, full-size Proof memory review, automatic CPU | 610.01 monitoring, 47.49 first sharp | 1.958 | One fresh build and six HDR/SDR/delivered view changes. Highest after the first minute 1.529 GB, final 1.328 GB. Normal OS pressure and no swap growth throughout. |
| Canon Fine and Clean Small, successive full-size Proof builds, automatic CPU | Stopped at about 3 min 20 s and 7 min in separate runs | 2.52 maximum on completed actions | Three and two builds completed, respectively. OS pressure stopped the next build in each. The 10-minute review above uses a single build. |
| Canon Clean Grain Large, HDR export, automatic CPU | 46.91 | 2.402 | Four JPEG codec passes. CPU Grain plus whole-photo fit 8.17 s, native noise model 1.43 s. |
| Canon Clean Grain Large, full-size Proof after export, automatic CPU | 59.95 | 2.378 | Four new JPEG codec passes. Identical bytes to export. |
| Canon Clean Grain Large, HDR export, GPU trial | Two pressure stops | — | First stopped during GPU work, after one temporary yield to Grade. Retry also stopped before a finished result. |
| Canon Clean Grain Large, HDR export, automatic CPU repeat | OS pressure stop | — | OS pressure stopped the second attempt. One completed run is listed above. |
| Canon Fine and Clean Small, HDR export, GPU trial repeats | OS pressure stops | — | No new completed file. Earlier trial rows below include successful GPU exports and Proofs. |
| Canon Fine Grain, stand-alone SDR JPEG export, automatic CPU | OS pressure stop | — | Swap grew during the attempt. No completed file. |
| Sony Clean Grain, CPU backend-only RAW open | 7.41 | 1.28 process tree | Diagnostic without Electron. OS pressure stopped before export finished. |

[Detailed breakdown, method and evidence](briefs/denoise-export-proof-breakdown-2026-11-20.md)

## November 20 — Fine and Clean Grain GPU delivery trial

Export and full-size Proof can share the graphics-card reconstruction used
in Grade. The admitted trial skips CPU Grain preparation and its disk
scratch. It passes the finished HDR and SDR pixels to the encoder in
32-row strips. If the job cannot use the GPU, both outputs use the CPU.
The trial stays off by default: no measured case qualified on both the
whole wait and the 4 GB memory cap. Standard and Fine Grain with zero Grain
Evenness keep their existing delivery selection.

MacBook Neo, A18 Pro, 8 GB unified memory, macOS 27.0.1, AC power.
Unpackaged Electron at 1408 × 794 under the shared GPU lock, with the
fast suites idle. Native JPEG Ultra HDR at quality 90, 1,000-nit Proof,
HDR Highlight enabled, original dimensions, no metadata. Each entry is
one action-to-result wait / sampled whole-app physical footprint. Proof
was requested immediately after export, not measured from a cold start.

| Photo and method | CPU export (s / GB) | Trial export (s / GB) | CPU full Proof (s / GB) | Trial full Proof (s / GB) |
| --- | ---: | ---: | ---: | ---: |
| Canon `IMG_0790.CR2`, Fine | 42.282 / 2.226 | 33.797 / 3.542 GPU | 52.453 / 1.914 | 39.895 / 3.062 GPU |
| Canon, Clean | 47.313 / 2.396 | 27.156 / 3.702 GPU | 57.764 / 1.922 | 34.047 / 3.393 GPU |
| Sony `_DSC7970.ARW`, Fine | 34.627 / 3.365 | 51.729 / 3.387 CPU fallback | 66.496 / 3.338 | 76.940 / 3.389 CPU fallback |
| Sony, Clean | 43.329 / 3.360 | 64.429 / 3.355 CPU fallback | 72.844 / 3.319 | 87.213 / 3.392 CPU fallback |

The Sony was refused before the GPU allocated its full-size working set.
Those trial numbers show the CPU fallback stayed under the cap. The separate
Grade preview could still start work in those earlier Sony trial sessions,
so their times do not measure a GPU speedup or a fallback penalty. The
isolated Canon pairs shortened export / Proof waits by 20% / 24% (Fine)
and 43% / 41% (Clean); neither cut the wait approximately in half. The
Canon's successful GPU turns took 5.173 s and 6.542 s, including about
1.45 s each for readback and handoff, with no CPU Grain scratch. Fine
yielded once to the shared GPU budget before completing. Focus next on
full-image finishing, codec work and Proof display rather than just the
Grain computation. The earlier Clean Grain baselines used different Grade
or run conditions and are not the denominators for these speedups.

On the delivery calibration fixture, Fine Grain and both Clean Grain
sizes passed finished GPU-versus-CPU colour checks. Worst mean / p99:
0.025 / 0.0563 ΔE ITP in HDR, below 1 / 3, and 0.0104 / 0.0332
ΔE 2000 in SDR. Both routes stayed at or below 1,000 nits before encoding.
The separate saved-RAW JPEG check reached 1,008.578 nits after encoding;
the JPEG Ultra HDR, AVIF and JPEG XL ceiling checks peaked at 1,009.607 nits
across both renderers, below the 1,010-nit allowance. Full-size Proof and
export matched byte for byte within each tested renderer. Those byte checks
do not compare the GPU's encoded bytes to the CPU's.

Delivery smoke, Proof size, both fast suites and the quick Library check
passed. The protected-project Proof identity driver could not open its
Windows source path on this Mac; the fixture was not modified and all
three protected SHA-256 hashes passed. Native Canon and Sony checks verify
Proof/export identity independently. Receipts:
`codebase/output/denoise-grain-delivery/`.

## November 20 — Clean Grain Large pan and Grade rollout

MacBook Neo, A18 Pro, 8 GB unified memory, macOS 27.0.1, AC power.
Unpackaged Electron at 1408 × 794 under the shared GPU lock, with the
fast suites idle. Canon `IMG_0790.CR2` and Sony `_DSC7970.ARW`; signed RAW
development, harsh-speck cleanup ×2.5, both routes set to Large. Times
are action-to-finished-picture; memory is the whole app's sampled
physical footprint in decimal GB. Each row is one observation per route.

| HDR wait or peak | Canon CPU → GPU | Sony CPU → GPU |
| --- | ---: | ---: |
| First sharp at 110% (s) | 12.509 → 2.049 | 35.989 → 3.698 |
| Fit (s) | 12.101 → 3.815 | 30.068 → 8.900 |
| Evenness drag (s) | 11.511 → 1.534 | 29.773 → 1.547 |
| Small pan (s) | 0.200 → 0.033 | 0.418 → 0.028 |
| Wide pan, with capture (s / GB) | 0.459 / 1.863 → 0.315 / 2.059 | 0.464 / 2.175 → 0.470 / 2.504 |
| Wide pan, independent repeat without capture (s / GB) | — | 1.278 / 2.207 → 0.831 / 3.287 |
| Peak across paired Grade checks (GB) | 2.751 → 2.501 | 4.231 → 3.034 |

The original failing Sony result was 0.573 s on GPU versus 0.459 s on
CPU. Large was running colour passes over halo pixels it did not need,
and the pan fetched and uploaded pixels the graphics card already held.
The current code keeps the same reach, filters only the pixels subsequent
passes read, and fetches just the missing strip when a horizontal pan can
reuse a source region from the same revision. The Sony transfer fell from
48.92 MB to 22.36 MB. The captured pair was within 1.4% and the repeat was
35% faster; the no-capture repeat spent more time drawing the underlying
picture on both routes. Clean Grain is now enabled in Grade alongside Fine.
With the GPU setting left at its default, wide pans took 0.339 s on
Canon and 0.438 s on Sony. The highest sampled waits were 2.457 GB and
2.976 GB, respectively. On Canon, Show original and bypass both restored
the exact finished pixels of the undenoised picture, even after GPU Grain
had been cached.

Across finished Grade pixels and tile joins, the worst mean / p99 was
0.012 / 0.143 ΔE ITP in HDR and 0.116 / 0.625 ΔE 2000 in SDR. Both
GPU pan overlaps and the injected Canon SDR CPU fallback matched their
reference pixels exactly. At +3 EV, the four Clean Large HDR ceiling
captures (Fit and 110% on both photos) had zero pixels above 600 nits;
the highest was 599.99994 nits. Receipts:
`codebase/output/denoise-grain-delivery/`.

## November 20 — Fine Grain enabled in Grade

MacBook Neo with A18 Pro, 8 GB unified memory and macOS 27.0.1 on AC.
Unpackaged Electron at 1408 × 794 points under the shared GPU lock.
Canon `IMG_0790.CR2` and Sony `_DSC7970.ARW`, signed RAW development,
lens correction off and harsh-speck cleanup at ×2.5. The CPU figures are
the same-machine baseline in `b675f81a`. The GPU figures come from a fresh
default-on run after the memory incident, with the fast suites idle.
Times run from the action to the finished picture. Peak memory is sampled
for the whole app, in decimal GB.

| Wait or peak | Canon CPU → default GPU | Sony CPU → default GPU |
| --- | ---: | ---: |
| HDR first sharp at 110% (s) | 5.564 → 1.612 | 13.307 → 4.411 |
| HDR Fit (s) | 4.594 → 2.214 | 9.483 → 4.593 |
| HDR Evenness drag settled (s) | 5.303 → 0.128 | 11.495 → 0.133 |
| HDR small pan (s) | 0.203 → 0.030 | 0.407 → 0.026 |
| HDR wide pan (s) | 0.439 → 0.350 | 0.642 → 0.526 |
| Generated SDR at 110% (s) | 2.434 → 0.314 | 4.182 → 0.348 |
| Generated SDR Fit (s) | 1.083 → 0.110 | 2.181 → 0.106 |
| Peak whole app (GB) | 2.807 → 1.964 | 4.356 → 3.015 |

Fine Grain is on by default in Grade when selected and enabled. The
original picture stays bounded at native zoom, with the Grain preparation
and final colour processing skipped when bypassed. The Canon Show original
and bypass captures matched the undenoised Grade pixels byte for byte.
One injected Canon failure called the CPU preparation once and showed the
CPU picture in 4.654 seconds. The repeated quick Library check showed all
9 viewport pictures, with a first picture in 0.4 seconds and a 2.781 GB
whole-app peak. The pre-repeat Library run and incomplete Fine Grain
runs were discarded as rollout evidence.

The paired finished-colour results from `b675f81a` still apply to the
same Fine Grain reconstruction. The worst mean / p99 was 0.059 / 0.187
ΔE ITP in HDR and 0.121 / 0.766 ΔE 2000 in SDR. The default-on ceiling
recheck found zero finished pixels above 600 nits on both photos, at Fit
and 110%. The exact counts are in the Clean Grain trial section below.

## November 20 — Clean Grain GPU trial in Grade

MacBook Neo with A18 Pro, 8 GB unified memory and macOS 27.0.1 on AC.
Unpackaged Electron at 1408 × 794 points under the shared GPU lock, with
the fast suites idle. Canon `IMG_0790.CR2` and Sony `_DSC7970.ARW`, signed
RAW development, lens correction off and harsh-speck cleanup ×2.5. Each
figure is one action-to-picture observation. Both routes capture finished
pixels. The physical footprint includes Electron, the GPU process, Python
and helpers, and the preceding 500 ms of each timed wait. The Fine-to-Clean
switch uses a fresh Evenness value at 92% on both routes so there is no
matching Clean tile. Small and wide pans move 180 and 550 screen pixels.

| Wait or peak | Small Canon CPU → GPU | Small Sony CPU → GPU | Large Canon CPU → GPU | Large Sony CPU → GPU |
| --- | ---: | ---: | ---: | ---: |
| HDR first sharp at 110% (s) | 8.620 → 1.880 | 23.045 → 3.480 | 12.929 → 2.169 | 30.082 → 3.733 |
| HDR Fit (s) | 7.985 → 3.013 | 18.702 → 7.510 | 12.077 → 4.017 | 32.059 → 9.983 |
| HDR Evenness drag settled (s) | 8.231 → 1.419 | 18.787 → 1.349 | 11.794 → 1.819 | 28.651 → 1.825 |
| HDR small pan (s) | 0.200 → 0.024 | 0.427 → 0.036 | 0.204 → 0.027 | 0.391 → 0.028 |
| HDR wide pan (s) | 0.459 → 0.375 | 0.479 → 0.494 | 0.452 → 0.455 | 0.459 → 0.573 |
| Color Splotches drag at 110% (s) | 2.872 → 0.137 | 5.544 → 0.127 | 2.916 → 0.123 | 5.466 → 0.134 |
| Color Splotches drag at Fit (s) | 0.120 → 0.116 | 0.130 → 0.118 | 0.146 → 0.112 | 0.164 → 0.116 |
| Splotch Size change at 110% (s) | 11.357 → 0.881 | 27.904 → 1.192 | 7.381 → 0.749 | 17.059 → 0.865 |
| Fine Grain to Clean Grain at 110% (s) | 3.933 → 0.881 | 7.651 → 0.883 | 6.399 → 1.065 | 15.818 → 1.084 |
| Generated SDR at 110% (s) | 8.666 → 0.569 | 20.704 → 0.634 | 12.752 → 0.589 | 30.611 → 0.820 |
| Generated SDR Fit (s) | 1.116 → 0.127 | 2.035 → 0.105 | 0.991 → 0.120 | 2.269 → 0.109 |
| Peak whole app (GB) | 2.606 → 2.553 | 4.259 → 2.938 | 2.693 → 2.539 | 4.782 → 3.002 |

**Off by default.** The Sony Large wide pan took 25% longer than the CPU.
That misses the agreed 5% timing band. The GPU finished the two first
sharp pictures 78–88% sooner across the two sizes and stayed under 4 GB.
The largest GPU peak in the separate +3 EV ceiling checks was 3.244 GB
(Sony Large Fit).

Both reaches reuse the Fine Grain whole-photo fit. The GPU computes
visible padded tiles at native zoom and filters bounded strips at Fit.
Fit reduces the base picture and signed colour delta separately, so
the viewer can blend the delta live at any strength. The GPU checks
recorded no CPU Grain preparation requests on a successful draw.
Small and Large share the same measurement, and generated SDR reuses
matching results from HDR. In the focused Canon Fit size check,
Small to Large showed the first update in 0.170 s and settled in 4.160 s.
The whole-photo fit was reused throughout that change.

All 16 Clean Grain finished-picture comparisons passed. The worst mean /
p99 was 0.012 / 0.143 ΔE ITP in HDR and 0.116 / 0.624 ΔE 2000 in SDR,
against limits of <1 / <3. Samples around tile and strip joins also
passed (worst p99 0.136 HDR and 0.630 SDR). The overlapping HDR pan pixels
were identical on both photos with each reach. An injected Canon fault
made one GPU attempt and one CPU preparation for each reach. Both
fallback pictures were byte-identical to their normal CPU SDR Fit capture.

The HDR ceiling checks ran at +3 EV with a 600-nit target. For each of
Fine Grain, Clean Grain Small and Clean Grain Large, **0 of 7,609,384**
finished HDR pixels exceeded 600 nits on Canon and Sony at Fit and 110%.
The highest was 599.999939 nits in every capture, measured before the
display transform or encoding.

The full suites ran separately under the lock. JavaScript passed 1,126
with one skipped. Python passed 4,316 with 150 skipped and one unexpected
pass. The repeated Library and Fine Grain results and the paired Clean
Grain runs replace the measurements taken during the memory incident.

Reproduce from `codebase` with `--phase2=cpu` and `--phase2=gpu` and the
same capture folder for both runs. Use `--clean-grade=small` or
`--clean-grade=large`, and use `--ceiling-only` with the GPU route for
the exact HDR check. [Latency driver](../../codebase/tests/performance/denoise-grain-latency.js) ·
[Finished-pixel comparator](../../codebase/tests/helpers/denoise_grade_comparison.py)

## November 20 — Fine Grain GPU reuse in Grade

MacBook Neo, A18 Pro, 8 GB, macOS 27.0.1, on AC. Unpackaged Electron at
1408×794 under the shared GPU lock, using `IMG_0790.CR2` (Canon) and
`_DSC7970.ARW` (Sony). The same Grade settings ran with the CPU and GPU
Fine Grain routes. Each timing is one real-app observation including the
finished-pixel capture; pan waits end when the visible area is fully sharp.
The pans move 180 and 550 screen pixels respectively. Memory is the sampled
whole-app physical footprint, in decimal GB, including the preceding 500 ms
and the settle after the picture. The HDR capability override is test-only.

| Wait or peak | Canon CPU → GPU | Sony CPU → GPU |
| --- | ---: | ---: |
| HDR first sharp at 110% (s) | 5.564 → 2.127 | 13.307 → 5.444 |
| HDR Fit (s) | 4.594 → 2.706 | 9.483 → 6.412 |
| HDR Evenness drag, settled (s) | 5.303 → 0.133 | 11.495 → 0.136 |
| HDR small pan (s) | 0.203 → 0.016 | 0.407 → 0.033 |
| HDR wide pan (s) | 0.439 → 0.395 | 0.642 → 0.490 |
| Generated SDR at 110% (s) | 2.434 → 0.735 | 4.182 → 0.866 |
| Generated SDR Fit (s) | 1.083 → 0.113 | 2.181 → 0.128 |
| Peak whole app (GB) | 2.807 → 2.086 | 4.356 → 2.568 |

The whole-photo measurement survived zoom, Fit, a matching HDR/SDR switch
and Evenness changes. HDR Fit still filters and reduces the native photo on
its first visit; generated SDR at the same settings reuses that reduced
picture. The SDR rows are warm from HDR, not the cold SDR 110% comparison
in Phase 1. First Evenness feedback took 121 ms Canon and 71 ms Sony in the
final run (77/129 ms in the preceding bounded run). Small pans stayed
inside the existing sharp patch. Wide pans retained the whole-photo picture
while filling the newly visible area. In the first bounded run the Canon
wide pan was 0.460 s; with the trial's wait after scrolling shortened from
140 to 70 ms, the final run beat CPU on both photos.

Phase 1 reached 4.74 GB on Sony; its repeat reached 4.216 GB. The first
strip-bounded run still hit 4.216 GB during calibration: about 1.914 GB in
the GPU helper, 1.520 GB in the Python backend and 0.496 GB in the main
renderer, with 0.286 GB in other processes. The full-size source and render
targets from the bypassed zoom view could overlap calibration. The
trial now keeps that view bounded and retires unused targets before
measurement. Sony calibration reserves 103.43 MB: 37.10 MB for the source
strip, 32.52 MB for scratch, 33.55 MB for upload staging and responses,
and 0.25 MB for statistics and readback. HDR Fit reserves 155.78 MB for its
source, filtered strip, resize scratch, output and uploads. These logical
reservations do not include the driver or backend footprint. Both photos
passed 4 GB on both bounded passes (highest: Canon 2.167 GB, Sony 2.598 GB).
In the final Sony pass the largest sample was during first measurement,
including 1.184 GB in Python, 0.563 GB in the GPU helper and 0.536 GB in
the main renderer.

All eight finished-picture comparisons passed (worst HDR mean/p99:
0.059/0.187 ΔE ITP; SDR: 0.121/0.766 ΔE 2000). The shared areas of both
pans were pixel-identical on each photo. At +3 EV, the first exact check
found a float rounding overshoot of 600.000061 nits. A trial-only rounding
guard corrected it: **0 of 7,609,384 finished HDR pixels** exceeded 600 nits
across Fit and the sharp 110% patch on both photos; the maximum was
599.999939 nits in all four captures, measured before display or encoding.
An injected Canon GPU failure used one CPU preparation and showed its
picture in 6.471 s. Proof and export did not change.

**Off by default.** The final GPU run beat the paired CPU run on each timed
wait, but the first sharp HDR picture was slower than the previous GPU
trial (1.78/4.56 s in Phase 1 vs 2.127/5.444 s). Keep the bounded route
available for development without trading away that first-picture gain.
Next: Clean Grain in Grade.

Reproduce from `codebase` with the commands below, replacing `ROUTE` with
`cpu` and `gpu` for the first command. Fast checks: 1,125 JavaScript passed
(one skipped); 4,316 Python passed (150 skipped, one unexpected pass); quick
Library check passed.

```sh
HDR_FINISHER_ELECTRON_WINDOW_SIZE=1408x794 .venv/bin/python tools/gpu-run-lock.py --label fine-grain-ROUTE --minutes 10 -- node tests/run-in-electron.js tests/performance/denoise-grain-latency.js --phase2=ROUTE
.venv/bin/python tests/helpers/denoise_grade_comparison.py output/denoise-grain-phase2
HDR_FINISHER_ELECTRON_WINDOW_SIZE=1408x794 .venv/bin/python tools/gpu-run-lock.py --label fine-grain-ceiling --minutes 10 -- node tests/run-in-electron.js tests/performance/denoise-grain-latency.js --phase2=gpu --ceiling-only
.venv/bin/python tests/helpers/denoise_grade_comparison.py output/denoise-grain-phase2 --ceiling
```

## November 20 — Phase 1 Fine Grain on the GPU in Grade

MacBook Neo, A18 Pro, 8 GB, macOS 27.0.1 on AC. Unpackaged Electron at
1408×794 under the shared GPU lock. Canon `IMG_0790.CR2` (fire-dancer) and
Sony `_DSC7970.ARW` (portrait), with the same Grade controls on both routes.
These are single real-app observations, including finished-pixel capture,
not isolated filter timings. The HDR display capability override is test-only.
Memory is the sampled whole-app physical footprint, in decimal GB, including
the GPU process and backend. The sample window includes the preceding 500 ms.

| Photo | Lane | First sharp 110%, CPU → GPU (s) | Settled Fit, CPU → GPU (s) | Evenness drag settled (first GPU response), CPU → GPU (s) | Pan, CPU → GPU (s) | Peak whole app, CPU → GPU (GB) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Canon | HDR | 5.61 → 1.78 | 4.41 → 3.01 | 4.81 → 0.130 (0.079) | 0.207 → 0.601 | 2.62 → 2.57 |
| Sony | HDR | 12.50 → 4.56 | 13.94 → 7.02 | 12.02 → 0.132 (0.066) | 0.412 → 0.684 | 3.91 → **4.74** |
| Canon | SDR | 6.08 → 2.05 | 0.95 with CPU reuse → 3.14 without GPU reuse | — | — | 2.47 → 2.43 |
| Sony | SDR | 12.44 → 3.51 | 1.99 with CPU reuse → 7.04 without GPU reuse | — | — | 2.74 → 3.04 |

The measured CPU waits replace the design's 8.32 s / 15.87 s estimates
for this comparison. HDR 110% was 68% faster for Canon and 64% for Sony.
HDR Fit was 32% faster for Canon and about 50% for Sony. SDR Fit is not a
cold-to-cold comparison: the CPU already had matching preparation from
110%; the GPU still had to filter at native resolution and reduce. Both
HDR pans regressed. A separate repeated Sony HDR 110% run also exceeded
4 GB (4.72 GB). **The trial remains disabled by default.**

| Photo | Lane and metric | Fit mean / p99 | 110% mean / p99 |
| --- | --- | ---: | ---: |
| Canon | HDR, ΔE ITP | 0.041 / 0.171 | 0.049 / 0.187 |
| Sony | HDR, ΔE ITP | 0.055 / 0.161 | 0.059 / 0.185 |
| Canon | SDR, ΔE 2000 | 0.008 / 0.370 | 0.121 / 0.624 |
| Sony | SDR, ΔE 2000 | 0.031 / 0.766 | 0.029 / 0.687 |

All eight finished-pixel comparisons met mean <1 and p99 <3. The shared
area before and after each HDR pan was pixel-identical, and the sharp
area covered the viewport. This checks for seams across tiles in those
views, not every pan direction or an independent visual sign-off. The
existing HDR limiter was unchanged; the exact pre-encode ceiling was not
independently qualified. Successful GPU draws used no CPU Fine Grain
preparation. An injected GPU failure at Canon SDR Fit made one attempt,
then one successful CPU Grain preparation and presented the CPU picture
in 4.42 s.

Reproduce from `codebase`: run the
[real-app driver](../../codebase/tests/performance/denoise-grain-latency.js)
once per route by substituting `cpu` and `gpu` for `ROUTE`, then compare
the captures. The GPU driver records both photos before returning failure
when it observes a memory overage.

```sh
HDR_FINISHER_ELECTRON_WINDOW_SIZE=1408x794 .venv/bin/python tools/gpu-run-lock.py --label fine-grain-ROUTE --minutes 10 -- node tests/run-in-electron.js tests/performance/denoise-grain-latency.js --phase1=ROUTE
.venv/bin/python tests/helpers/denoise_grade_comparison.py output/denoise-grain-phase1
```

## November 20 — Native JPEG Ultra HDR Proof on the 8 GB MacBook Neo

Baseline `8632bfa2` versus the bounded JPEG Proof change. MacBook Neo A18 Pro
(6 cores, 8 GB unified memory), macOS 27.0.1, AC power, 1408 × 794 Electron
window, fresh profiles and the shared GPU lock. Full-size Q90 JPEG Ultra HDR
with Denoise enabled for both renditions. CPU delivery was selected to use the
same renderer and metadata was disabled for the source-file comparison. Each
pair uses the same developed RAW, grade and measured Denoise model. Sony and
Canon Standard had the 1,000-nit HDR limit enabled. Canon Fine Grain and
Clean Grain used the RAW's default Highlights setting and the optional JPEG
codec-limit check. All Proof views used the 1,000-nit display target.

| Photo | Method | Proof peak before → after (GB) | Build Proof to painted picture (s) | Separate export before → after (s / GB) |
| --- | --- | ---: | ---: | ---: |
| Canon IMG_0790.CR2 | Standard | 5.84 → 2.57 | 92.57 → 73.08 | 51.28 / 2.69 → 50.33 / 2.55 |
| Canon IMG_0790.CR2 | Fine Grain | 5.92 → 2.28 | 59.53 → 31.70 | 31.94 / 2.30 → 24.28 / 2.08 |
| Canon IMG_0790.CR2 | Clean Grain | 6.19 → 2.11 | 62.33 → 37.14 | 31.55 / 2.23 → 32.33 / 2.09 |
| Sony _DSC7970.ARW | Standard | 13.53 → 3.53 | 105.18 → 68.36 | 40.06 / 3.55 → 35.04 / 3.53 |
| Sony _DSC7970.ARW | Fine Grain | 13.36 → 3.46 | 149.05 → 111.87 | 59.68 / 3.49 → 71.18 / 3.42 |
| Sony _DSC7970.ARW | Clean Grain | 12.50 → 3.45 | 129.57 → 73.29 | 67.16 / 3.42 → 61.31 / 3.42 |

One sample per cell, with the separate export before the Proof click. The app
memory reading sums the Apple physical footprint of the Electron process tree,
including codec helpers. The time includes encoding, reconstruction, decoding
and presentation. Input and finished-pixel hashing added about 1–2 seconds to
the measured delivery work in both builds. The Sony Fine Grain export varied
with the time spent in native Denoise preparation (9.72 → 28.08 s). These
single export samples give no export speed estimate.

The export JPEG, Proof JPEG and both AVIF comparison images have identical
SHA-256 hashes before and after in every row. The Canon Standard finished
render reached 1,000 nits exactly. Its decoded retries matched at 1196.294,
1065.454, 1002.068 and 999.965 nits, with only the final file delivered. The
existing 4 GB cap and finished and encoded peak rules apply throughout.
Evidence is in `codebase/output/full-proof-memory/comparison.json`.

## November 20 — Byte-identical CPU speedups for Denoise Grain

| Action | Canon IMG_0790.CR2 | Sony _DSC7970.ARW | Conditions |
| --- | ---: | ---: | --- |
| First Fine Grain switch at 110%, estimated whole wait | 11.52 → 8.32 s (28% less wait) | 25.69 → 15.87 s (38% less wait) | MacBook Neo, A18 Pro / 6 cores / 8 GB, macOS 27.0.1, plugged in. CPU fit plus preparation and scratch writes: 5.53 → 2.33 s Canon, 15.24 → 5.42 s Sony, medians of three alternating A/B runs per RAW against `c96d6e7e`. Same verified RAW per photo, already developed, same model and controls, six tile workers, OpenCV configured for six threads, OMP/BLAS limited to one. Shared machine, 1-minute load 1.66–6.61; allow 5% timing noise. |

The estimate subtracts the measured CPU time saved from the November 19
110% action-to-picture readings, holding the rest of the wait fixed. It is
not a new whole-app median. The Clean Grain CPU export-source step went from
6.46 to 2.96 s (Canon) and 17.30 to 7.54 s (Sony); this excludes rendering
and encoding the export.

The locked Electron spot check (1408 × 794, one run on the shared checkout)
reached the exact Fine Grain picture in 4.42 s Canon / 9.65 s Sony. Clean
Grain reused Fine Grain RGB, with no wavelet work, at 3.92 / 7.12 s. These
are unpaired observations with other edits in the checkout; they do not
replace the estimates or establish a Clean Grain switch speedup. Fine Grain
peaked at 2.13 / 2.56 GB; the Sony Standard enable sampled 4.17 GB, above
the unchanged 4 GB gate. The separate locked CPU/GPU JPEG Ultra HDR
delivery and full-size Proof identity smoke passed for all three methods.

Both approved RAWs had identical stored fit bytes, packed Fine and Clean
preview hashes (whole frame, native region, reduced image), and full-resolution
Clean CPU export-source hashes at each step. Large-splotch direct Clean
preparation also matched before and after. All five existing Grain tests
passed on both versions with identical captured outputs. The one-channel
matrix shortcut was excluded because it changed Sony's stored fit.
[Local A/B receipts and exact-check scripts](../../codebase/output/denoise-exact-speed-2026-11-20).

## November 20 — Grade Grain reuse between HDR and SDR

MacBook Neo A18 Pro, 8 GB, 1408 × 794 points. Separate Electron profiles
under the shared GPU lock. Canon IMG_0790.CR2 at Fit. Same Fine Grain
preparation controls on both renditions, with SDR generated from the same
source. Each wait ends at the exact WebGPU picture. These are single runs.

| Grade action | Before | After | Result |
| --- | ---: | ---: | --- |
| Enable Fine Grain in SDR after HDR is ready | 0.92 s | 0.91 s | Both reuse the existing preparation. |
| Switch to SDR after Recalculate in HDR | 13.34 s | 0.33 s | SDR reuses the refreshed result. Previously it spent 12.07 s preparing the same source again. |
| Maximum sampled whole-app memory across the sequence | 1.63 GB | 1.55 GB | Both below the 4 GB ceiling. |

Before is the `3411e81e` app. After is the implementation in this commit.
Different preparation settings and an authored SDR base each need their
own preparation. The locked Denoise delivery smoke returned the same
perceptual metrics before and after.

## November 20 — Canon zoom, Library and Match on the minimum Mac

MacBook Neo A18 Pro, 8 GB, 1408 × 794 points and the shared GPU lock.
Canon IMG_0790.CR2 unless named otherwise. These are observations from
the November 20 checks on the `3411e81e` app with the driver fixes, plus
the confirmed Match case after the Grade reuse change. PC timings have
their own baseline.

| Action | Mac time | Conditions |
| --- | ---: | --- |
| Canon SDR at Fit, with Denoise off / Standard / Fine / Clean | 0.06 / 0.25 / 13.04 / 5.22 s | First settled view for each state, starting with an already open RAW. Fine-to-Clean uses the existing preparation. |
| Canon SDR Fit → 100%, off / Standard / Fine / Clean | 2.34 / 2.89 / 3.13 / 1.31 s | Maximum whole-app footprint 2.03 GB across the SDR check, below the 4 GB ceiling. |
| Canon HDR Fit → 100%, Standard / Fine / Clean | 0.51 / 0.80 / 0.62 s | Exact viewport presentation, after Fit has prepared the method. All pan stops and the cropped and rotated SDR run passed. |
| 640-pixel HDR Library Grain, Fine / Clean | 0.48 / 0.35 s to error | Live draw never received the completed correction region. Existing CPU fallback graph took 3.36 / 2.82 s including decode and missed the colour gate. |
| 640-pixel HDR Library trials, Fine / Clean | 0.59 / 0.73 s for warm Grade result; 0.67 / 0.55 s at 1280; 4.41 / 7.17 s exact | CPU probes start with a decoded RAW. Warm Grade reading also excludes the original preparation. Only the exact export route agrees with export. No Library rendering change shipped. |
| Match to the exact SDR picture | Canon linked 4.09 s; hibiscus independent 3.71 s; separately edited Canon independent 5.47 s | Photographs already open, one run each. The 5.47 s case uses the Canon at +1 EV with a 120/450-nit HDR compression range. |
| Match refusal, Canon +1 EV and 120/300 nits | 9.27 s | Prior SDR grade preserved. P95 colour 0.077 against the 0.050 safety limit. |

[November 20 Mac report](briefs/denoise-mac-open-items-2026-11-20.md)

## November 19 ? Windows Automatic Match certification

Windows PC, separate Electron profiles at 2560?1440 under the shared GPU lock.
Median of three trials on each side, from button click to the exact SDR picture
on screen. Import was complete before timing. The update changes the tests only.

| Photo | Before ? after | Route and exact P95 OKLab |
| --- | ---: | --- |
| IMG_0790.CR2, HDR exposure +0.2 EV | 3.16 ? 3.41 s | Linked SDR, 0.00170 |
| DSC04375.ARW, HDR exposure +2 EV | 4.09 ? 4.24 s | Independent fit, 12 GPU candidates, 0.00618 |

Both routes passed their existing checks in every timed run and stayed within
the existing 10% Grade timing tolerance. The independent fit never fell back.
The baseline is `0ce4eaec`. Evidence in `codebase/output`:
`sdr-match-baseline.log`, `sdr-match-parity.log` and `sdr-match-final-timing.log`.
The Canon's independent route remains unqualified. A separate +1 EV HDR
grade with 120/300-nit highlight compression was refused after CPU fitting
gave 0.061 exact P95 OKLab against the 0.050 gate.

In the calibrated TIFF diagnostic, linking was bypassed to match the Python
bridge fixture. All 25 real GPU candidates were compared to their exact CPU
renders. For CPU-black pixels, the GPU's worst per-candidate 99th percentile
was zero. Worst per-candidate P95 GPU-to-CPU OKLab was 0.00053. Exact Match
certification was 0.02561 OKLab against 0.050, with median luma error 0.01614
(the CPU-only fixture fit measures 0.01593). The mock's artificial 0.002
black lift instead gave 0.05454 exact OKLab and correctly triggered fallback.

## November 19 — Denoise zoom and JPEG Ultra HDR on the minimum Mac

MacBook Neo, A18 Pro, 8 GB, Electron at 1408×794 under the shared GPU lock.
Same approved RAWs, Grade defaults and RAW cleanup as the baseline below.
The figures are single elapsed observations. Memory is the maximum sampled
whole-app physical footprint in decimal GB. The sample window includes the
preceding 500 ms. Compare timing movements against the existing 5% band.

| Photo | Method | 110% wait before → after (s) | 110% memory before → after (GB) | 110% → Fit (s) | Fit → 100% (s) | 100% → 110% (s) | Warm zoom peak (GB) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Canon | Standard | 1.54 → 0.41 | 2.43 → 2.10 | 0.26 | 0.40 | 0.37 | 1.87 |
| Canon | Fine Grain | 14.40 → 11.52 | 2.73 → 2.01 | 1.25 | 0.68 | 0.25 | 1.78 |
| Canon | Clean Grain | 13.54 → 2.63 | 2.68 → 1.81 | 0.97 | 0.60 | 0.21 | 1.79 |
| Sony | Standard | 2.85 → 0.46 | 4.45 → 3.78 | 0.28 | 0.42 | 0.35 | 3.78 |
| Sony | Fine Grain | 34.06 → 25.69 | 4.69 → 2.28 | 2.21 | 0.63 | 0.21 | 2.14 |
| Sony | Clean Grain | 32.96 → 5.05 | 4.52 → 2.14 | 1.87 | 0.56 | 0.24 | 2.14 |

On both photos, the final native drawing surfaced the visible region at each
zoom and passed the viewer coverage check. The display buffer at 110% was
about 2430 × 1015, about 20 MB per HDR surface. The 42 MP full drawing buffer
would use 339 MB per HDR surface. Standard's shorter last-picture wait
includes the removal of a whole-image catch-up render after the viewport was
already drawn. Cold Fine Grain timing varies with preparation and I/O.

The Clean Grain switch reused the whole-photo fit and native Fine Grain RGB
and ran zero wavelet tiles. It was faster than the projected 6–8 s Canon
and 13–17 s Sony.

The intermediate two-photo run repeated cold Fit and 100%, one Detail
Recovery drag and 100% → Fit and back for each method. Its native surface was
still full size. These are timing observations from that intermediate build.

| Photo | Method | Fit first (s) | 100% first (s) | Detail Recovery drag (s) | 100% → Fit (s) |
| --- | --- | ---: | ---: | ---: | ---: |
| Canon | Standard | 0.31 | 0.26 | 0.12 | 0.10 |
| Canon | Fine Grain | 12.37 | 13.45 | 0.17 | 0.85 |
| Canon | Clean Grain | 16.24 | 16.43 | 0.12 | 0.98 |
| Sony | Standard | 1.16 | 0.40 | 0.12 | 0.24 |
| Sony | Fine Grain | 31.78 | 34.72 | 0.20 | 1.89 |
| Sony | Clean Grain | 40.54 | 41.81 | 0.16 | 1.86 |

### JPEG Ultra HDR delivery

Full-size quality 90 exports with Denoise enabled for both renditions.
Reduced Proof uses a 1200 px artifact at a 1000-nit display target. Time and
whole-app peak appear together below. A dash marks a missing baseline.

| Photo | Method | Export before (s / GB) | Export after (s / GB) | Reduced Proof before → after (s) | Reduced Proof after (GB) |
| --- | --- | ---: | ---: | ---: | ---: |
| Canon | Standard | 20.45 / 4.76 | 12.57 / 4.23 | 5.73 → 2.72 | 3.25 |
| Canon | Fine Grain | — | 27.76 / 3.14 | — → 3.10 | 2.88 |
| Canon | Clean Grain | — | 34.10 / 3.50 | — → 2.89 | 2.98 |
| Sony | Standard | 69.32 / 6.82 | 38.67 / 3.75 | 3.83 → 2.60 | 3.77 |
| Sony | Fine Grain | 90.22 / 6.57 | 45.56 / 5.91 | 3.75 → 4.67 | 4.77 |
| Sony | Clean Grain | 111.39 / 6.63 | 52.84 / 5.96 | 3.85 → 3.48 | 4.39 |

Canon Standard ran on the GPU before the last change to account for overlapping
readback and upload arrays in admission. The final Canon Standard delivery
route still needs a measured check. Canon Fine and Clean used file-backed CPU
strips. Sony Standard reduced Proof was measured in the earlier bounded-zoom
run. The last Sony run reached **119.12 s / 13.50 GB** for Standard full-size
Proof. The spike came from decoded Proof reconstruction after encoding. The
subsequent Sony Fine and Clean export and reduced Proof peaks include memory
left by full-size Proof. The earlier Sony measurements also exceeded 4 GB for
those modes, before the file-backed export destination was built. The final
fresh-profile memory qualification for those combinations remains open.

[Real-app timing driver](../../codebase/tests/performance/denoise-grain-latency.js)

## November 19 — Windows Grade Grain preparation race

The live log from `4479f494` shows two Fine Grain preparations for the same
Canon 5202 × 3464 HDR source. They took 18.12 s and 15.69 s. The first draw
measured noise at the 1611 px Fit size and the backend fitted the native
source separately. Publishing the native noise measurement led to a second
preparation and expired the token the viewer was still using. Scratch
reservation succeeded both times. These are observations from Steve's
Windows session at 2560 × 1440.

The fix was checked on the same Canon RAW in HDR on Windows, Electron at
2560 × 1440 under the shared GPU lock. The disposable grade used default
Grade settings and Even out harsh specks at ×2.5. These are single
input-to-picture observations.

| Action | Wait |
| --- | ---: |
| Enable Fine Grain at Fit | 17.57 s |
| Fine Grain Fit → 100% | 1.80 s |
| Fine → Clean Grain at 100% | 4.20 s |
| Clean Grain 100% → Fit | 1.09 s |

The Clean switch reused the Fine Grain RGB. The pan and Navigate checks kept
the whole picture mounted, including 112 Fine and 124 Clean frames that
needed the softer layer. Across 3,400 samples there were no blank viewers or
error statuses.

## November 19 — Windows Grade Denoise picture stability

Windows PC, Electron at 2560 × 1440 under the shared GPU lock, Canon
`IMG_0790.CR2` in Grade HDR with Highlight Compression Peak Fit (Maximum)
and Even out harsh specks at ×2.5. Baseline: `91406215`. The holds ran for
31 seconds at each zoom. The baseline samples started five seconds after
the first exact picture. The fixed samples also waited for initial highlight
and scope work to finish. Soft swaps after one +0.25 EV exposure change
were counted over the next ten seconds at 100%.

| Method | Fit requests before → after (source / Grain / proxy) | 100% requests before → after (source / Grain / proxy) | Soft swaps while still at 100% | Soft swaps after exposure change |
| --- | --- | --- | ---: | ---: |
| Standard | 35 / 0 / 0 → 0 / 0 / 0 | 0 / 0 / 0 → 0 / 0 / 0 | 0 → 0 | 3 → 0 |
| Fine Grain | 0 / 0 / 0 → 0 / 0 / 0 | 662 / 329 / 19 → 0 / 0 / 0 | 9 → 0 | 4 → 0 |
| Clean Grain | 0 / 0 / 0 → 0 / 0 / 0 | 892 / 471 / 27 → 0 / 0 / 0 | 14 → 0 | 4 → 0 |

The app requested zero new Grain preparations during the holds in both
builds. The fixed run had no 507 responses and peaked at 1.96 GB whole-app
memory. Scroll and Navigate tests kept the whole photo visible in 1,315
sampled pan frames and reached sharp coverage at each stop. The soft layer
covered newly exposed areas in 100 Standard, 148 Fine and 145 Clean frames.

Single waits with the fix were 0.52 s to enable Standard at Fit and 14.14 s
to switch from Standard to Fine at 100%. Fine to Clean at 100% took 4.04 s
and finished without an error. Fit to 100% took 0.67 s for Standard, 1.73 s
for Fine and 1.76 s for Clean. Fine and Clean returned from 100% to Fit in
1.19 s and 1.13 s.

## November 19 — Denoise after the railing-light fix

MacBook Neo, A18 Pro, 8 GB, Electron at 1408×794 under the shared GPU lock.
The decoded-pixel baseline is commit `5d04daa0`. The runs add timing diagnostics
around the existing rendering paths. The input RAWs are the 18.02 MP Canon
`IMG_0790.CR2`, 42.39 MP Sony `_DSC7970.ARW` and 42.39 MP atrium
`DSC01212.ARW`, with lens correction Off and Even out harsh specks at ×2.5.
Fit drew 1288×858 on the Canon and 1285×858 on the Sony. The marked portrait
`DSC05622.ARW` is part of the image reference.

Each value is one observation. Times are seconds from the action to the last
accepted picture, or to completion shown in Export. Export uses full-size
quality 90 JPEG Ultra HDR, with the method applied to both renditions. Proof
builds and visibly presents a reduced 1200 px JPEG Ultra HDR at a 1000-nit
display target. Memory is the app's sampled physical footprint in decimal GB,
with the usual 500 ms census. A sub-sample peak can be higher.

| Photo | Method | Fit first | 100% first | 110% enable / switch | Recalculate at Fit | 100% → Fit | Fit → 100% | Pan at 100% | Full export | Reduced Proof | Peak GB |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Atrium | Standard | — | — | 2.77 | — | — | — | — | — | — | 4.11 |
| Atrium | Fine Grain | — | — | 32.85 | — | — | — | — | — | — | 4.31 |
| Atrium | Clean Grain | — | — | 32.72 | — | — | — | — | — | — | 4.23 |
| Canon | Standard | 0.28 | 1.55 | 1.54 | 0.08 | 0.10 | 1.05 | 0.91 | 20.45 | 5.73 | 4.76 |
| Canon | Fine Grain | 11.22 | 13.81 | 14.40 | 12.99 | 1.16 | 0.50 | 0.41 | — | — | 2.73 |
| Canon | Clean Grain | — | — | 13.54 | — | — | — | — | — | — | 2.68 |
| Sony | Standard | 0.36 | 2.67 | 2.85 | 0.09 | 0.10 | 1.87 | 0.89 | 69.32 | 3.83 | 6.82 |
| Sony | Fine Grain | 31.13 | 31.49 | 34.06 | 30.97 | 3.19 | 0.64 | 1.00 | 90.22 | 3.75 | 6.57 |
| Sony | Clean Grain | 38.76 | 38.88 | 32.96 | 38.02 | 2.64 | 0.16 | 0.58 | 111.39 | 3.85 | 6.63 |

### First preparation breakdown

Model requests are time spent in network requests for the noise model. Setup
includes the noise model and, for experimental methods, native backend setup.
Grain fit and filter plus writes are elapsed backend stages inside setup. The
four worker values are cumulative time across parallel tiles and overlap.
File-write time measures submitting bytes to the scratch file. Region reads
cover the request intervals without double-counting overlapping requests.
Upload is time spent submitting texture writes. Tile rendering can include
some of those reads and uploads. Paint delay is the time after the final
submit to the observed frame.

| Photo | Method | First action | Rendering route | Whole wait | Model requests | Setup | Grain fit | Filter + writes | Worker wavelet / colour / pack / write | Region reads | Upload | GPU resolve | Render / submit | Paint delay |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Atrium | Standard | 110% | Tiled (streamed) | 2.77 | 0.12 | 0.13 | — | — | — | — | — | — | 1.662 | 0.017 |
| Atrium | Fine Grain | 110% | Tiled (streamed) | 32.85 | 0.01 | 31.94 | 8.28 | 23.60 | 117.57 / 0.00 / 0.94 / 15.17 | 0.94 | 0.047 | — | 0.841 | 0.013 |
| Atrium | Clean Grain | 110% | Tiled (streamed) | 32.72 | 0.61 | 31.84 | 0.00 | 31.17 | 114.41 / 34.77 / 1.37 / 20.28 | 1.36 | 0.042 | — | 0.816 | 0.005 |
| Canon | Standard | Fit | direct | 0.28 | 0.09 | 0.18 | — | — | — | — | — | 0.05 | 0.000 | 0.008 |
| Canon | Standard | 100% | Tiled (streamed) | 1.55 | 0.00 | 0.00 | — | — | — | — | — | — | 0.568 | 0.016 |
| Canon | Standard | 110% | Tiled (streamed) | 1.54 | 0.00 | 0.01 | — | — | — | — | — | — | 0.546 | 0.030 |
| Canon | Fine Grain | Fit | direct | 11.22 | 0.00 | 10.35 | 2.22 | 8.12 | 39.95 / 0.00 / 0.29 / 5.18 | 0.80 | 0.007 | 0.82 | 0.000 | 0.026 |
| Canon | Fine Grain | 100% | Tiled (region) | 13.81 | 0.00 | 13.04 | 3.10 | 9.93 | 43.10 / 0.00 / 0.34 / 6.84 | 0.48 | 0.042 | — | 0.524 | 0.013 |
| Canon | Fine Grain | 110% | Tiled (streamed) | 14.40 | 0.01 | 13.84 | 3.96 | 9.87 | 47.82 / 0.00 / 0.38 / 6.17 | 0.40 | 0.040 | — | 0.486 | 0.025 |
| Canon | Clean Grain | 110% | Tiled (streamed) | 13.54 | 0.00 | 12.99 | 0.00 | 12.98 | 48.69 / 14.89 / 0.61 / 7.46 | 0.40 | 0.038 | — | 0.490 | 0.027 |
| Sony | Standard | Fit | direct | 0.36 | 0.16 | 0.27 | — | — | — | — | — | 0.06 | 0.000 | 0.003 |
| Sony | Standard | 100% | Tiled (streamed) | 2.67 | 0.01 | 0.01 | — | — | — | — | — | — | 1.664 | 0.019 |
| Sony | Standard | 110% | Tiled (streamed) | 2.85 | 0.12 | 0.13 | — | — | — | — | — | — | 1.722 | 0.010 |
| Sony | Fine Grain | Fit | direct | 31.13 | 0.00 | 29.09 | 6.71 | 22.37 | 107.14 / 0.00 / 0.89 / 16.50 | 1.96 | 0.010 | 1.98 | 0.000 | 0.025 |
| Sony | Fine Grain | 100% | Tiled (region) | 31.49 | 0.01 | 30.41 | 7.72 | 22.67 | 111.97 / 0.00 / 0.83 / 14.03 | 0.47 | 0.046 | — | 0.741 | 0.023 |
| Sony | Fine Grain | 110% | Tiled (streamed) | 34.06 | 0.02 | 33.30 | 8.03 | 25.23 | 120.41 / 0.00 / 0.99 / 19.47 | 0.50 | 0.045 | — | 0.689 | 0.008 |
| Sony | Clean Grain | Fit | direct | 38.76 | 0.00 | 35.82 | 6.96 | 28.85 | 109.02 / 35.87 / 1.33 / 19.16 | 2.44 | 0.423 | 2.88 | 0.000 | 0.015 |
| Sony | Clean Grain | 100% | Tiled (region) | 38.88 | 0.00 | 37.65 | 7.60 | 30.04 | 117.14 / 36.33 / 1.39 / 17.61 | 0.53 | 0.044 | — | 0.850 | 0.025 |
| Sony | Clean Grain | 110% | Tiled (streamed) | 32.96 | 0.09 | 32.06 | 0.00 | 31.97 | 119.45 / 36.55 / 1.42 / 18.99 | 0.63 | 0.042 | — | 0.843 | 0.008 |

### Each slider at Fit

The three input samples span about 80 ms. Standard and Color Splotches are
timed through release. The common sliders in Fine Grain and Clean Grain show
their last live feedback while held. Grain Evenness draws its first changed
picture after release. Recalculate above shows a complete experimental rebuild
with the selected method.

| Slider at Fit | Canon Standard | Canon Fine | Canon Clean | Sony Standard | Sony Fine | Sony Clean |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Amount | 0.13 | 0.19 | — | 0.17 | 0.24 | 0.13 |
| Detail Recovery | 0.12 | 0.15 | — | 0.17 | 0.14 | 0.15 |
| Luminance | 0.23 | 0.15 | — | 0.15 | 0.15 | 0.14 |
| Color Noise | 0.20 | 0.14 | — | 0.12 | 0.14 | 0.19 |
| Finest | 0.18 | 0.14 | — | 0.13 | 0.15 | 0.14 |
| Fine | 0.12 | 0.13 | — | 0.22 | 0.14 | 0.13 |
| Medium | 0.17 | 0.13 | — | 0.17 | 0.14 | 0.15 |
| Coarse | 0.25 | 0.14 | — | 0.12 | 0.18 | 0.14 |
| Grain Evenness | — | 12.59 | — | — | 26.78 | 33.16 |
| Color Splotches | — | — | — | — | — | 0.15 |

### Memory at 110%, zoom-out and export

The gate is 4.00 GB. The 4.55 GB Sony Clean Grain zoom-out from the earlier
native-preparation run remains a failure. The fresh measurements below include
the earlier Denoise action in the 500 ms sampling window at very short actions.

| Measured memory | Standard | Fine Grain | Clean Grain |
| --- | ---: | ---: | ---: |
| Canon 110% | 2.43 | 2.73 | 2.68 |
| Sony 110% | 4.45 | 4.69 | 4.52 |
| Atrium 110% | 4.11 | 4.31 | 4.23 |
| Canon 100% → Fit | 2.66 | 2.67 | — |
| Sony 100% → Fit | 4.38 | 4.87 | 4.34 |
| Canon full export | 4.76 | — | — |
| Sony full export | 6.82 | 6.57 | 6.63 |

At 110% each action started one client preparation, with zero cancellations,
stale preparations or restarts in the trace. Standard showed Preparing then
Ready. Both method switches showed Recalculating then Ready, with the previous
picture available while work ran. Fine Grain and Clean Grain each issued one
successful native preparation request. Clean Grain reused the whole-photo
grain fit from Fine Grain.

Both 100% and 110% requested the native processing edge. The 110% sequence
used tiled streaming from Standard through both switches. The fresh 100%
experimental activations used tiled visible-region transport. Fit used the
direct renderer with downsampled reads from the same type of native
preparation. The sequence and the percentage both differ between the
samples. On the Sony, Fine Grain spent 33.25 of 34.06 s inside setup at 110%,
and the last tiled render used 0.69 s. A repeated preparation did not account
for the long wait in the observed run.

All three Sony full exports completed on CPU after GPU memory admission.
They reached 6.57–6.82 GB. The Sony Fine Grain zoom-out reached 4.87 GB,
and the Sony Clean Grain zoom-out reached 4.34 GB on this run. Both cross
the 4 GB gate. Canon Standard export completed on GPU and reached 4.76 GB.

The timed extension stopped at the agreed cutoff. Open cases are Canon
Fine Grain full export and Proof, and Canon Clean Grain at Fit and 100%,
including Recalculate, zoom, pan, slider drags, full export and Proof.
The atrium was timed at 110%. The portrait was used for image comparison.

[Timing driver](../../codebase/tests/performance/denoise-grain-latency.js) ·
[Reference review](../../codebase/output/review/denoise-speed-baseline/index.html) ·
[Local timing receipts](../../codebase/output/denoise-validation)

## November 19 — Experimental Denoise in the app

MacBook Neo, A18 Pro, 8 GB, Electron at 1408×794, shared GPU lock. Native
18.02 MP Canon IMG_0790.CR2 and 42.39 MP Sony _DSC7970.ARW, with Even out
harsh specks at ×2.5. Fit used 1288×858 and 1285×858, respectively. Preparation
runs from the control action to the exact picture at the requested zoom.
The first preview can be a different picture that appears while work runs.
These are single action-to-screen measurements, with the photo already open.

### Original build (ea6aaaef)

The earlier 1.68 s Clean Grain preparation readings were measured at Fit.
The updated driver reproduced Steve's 30-second wait at 100%.

| Action | 18 MP Canon | 42 MP Sony |
| --- | ---: | ---: |
| Fine Grain, first preparation at Fit | 1.17 s | 0.46 s |
| Fine Grain, first preparation at 100% | 3.83 s | 9.95 s |
| Fine Grain, Recalculate at Fit | 0.46 s | 0.29 s |
| Fine Grain, 100% to Fit | 0.28 s | 0.44 s |
| Fine Grain, Fit to 100% | 3.92 s | 9.77 s |
| Clean Grain, first preparation at Fit | 2.03 s | 2.41 s |
| Clean Grain, first preparation at 100% | 33.86 s | 74.83 s |
| Clean Grain, Recalculate at Fit | 1.70 s | 1.63 s |
| Clean Grain, 100% to Fit | 35.99 s | 100.10 s |
| Clean Grain, Fit to 100% | 31.43 s | 82.16 s |

At 100%, backend Clean Grain preparation took 32.32 s of the Canon's
33.86 s and 72.91 s of the Sony's 74.83 s. On the Canon, the 18 correction
requests transferred 72 MiB and took 0.92 s in total. The zoom-out runs
each rebuilt the Fit result, repeated native preparation, and then rebuilt
Fit again. The sampled pans reused their preparation. The Sony pan drew
in 0.53 s. One Canon pan stalled for 88.78 s during reported system memory
pressure, with two correction reads totaling 0.12 s and no preparation.

The earlier drag and native export trials used this build. The drag clock
ran to the next accepted frame. Native JPEG Ultra HDR export used the GPU,
quality 90, with the 1000-nit target.

| Action | 18 MP Canon | 42 MP Sony |
| --- | ---: | ---: |
| Fine Grain, Amount drag | 98–102 ms | 98–348 ms |
| Clean Grain, Color Splotches drag | 100–117 ms | 100–115 ms |
| Clean Grain, Dark Specks drag | 100–110 ms | 97–102 ms |
| Fine Grain, native export | 16.56 s | 45.21 s |
| Clean Grain, native export | 43.18 s | 124.81 s |

### Native grain preparation

Same MacBook Neo, RAWs, settings, window and lock. These action-to-screen
samples cover the disk-backed implementation in this branch. Canon samples
precede the visible-region-only follow-up. Sony Clean Grain's 100% and
navigation samples use the follow-up. The Sony Fine Grain run precedes it.
The cases that moved by more than 10% are shown with the zoom and pan waits.

| Action | 18 MP Canon | 42 MP Sony |
| --- | ---: | ---: |
| Fine Grain, first preparation at Fit | 13.25 s | 26.70 s |
| Fine Grain, first preparation at 100% | 14.27 s | 38.19 s |
| Fine Grain, Recalculate at Fit | 12.32 s | 27.90 s |
| Fine Grain, 100% to Fit | 0.92 s | 2.02 s |
| Fine Grain, Fit to 100% | 1.07 s | 5.15 s |
| Fine Grain, pan at 100% | 0.90 s | 0.90 s |
| Clean Grain, first preparation at Fit | 15.50 s | 35.61 s |
| Clean Grain, first preparation at 100% | 18.22 s | 31.86 s |
| Clean Grain, Recalculate at Fit | 15.57 s | 33.30 s |
| Clean Grain, 100% to Fit | 1.24 s | 2.79 s |
| Clean Grain, Fit to 100% | 1.04 s | 0.13 s |
| Clean Grain, pan at 100% | 0.90 s | 0.45 s |

Every sampled experimental pan and zoom reused the same native result.
A Fit photo fills the viewer and does not take a pan. Canon Clean Grain
at Fit spent 3.00 s fitting the grain and 11.53 s filtering and writing
the temporary result. At 100% those stages took 3.07 s and 12.47 s.
The shortest candidate for further CPU savings is to render each wavelet
tile once and reuse its neighbouring finished pixels for the colour pass,
cutting repeated work in tile overlaps. This is a proposed optimization.

The Sony result occupies 678,236,160 bytes on disk. Its native source is
508,677,120 bytes. In the visible-region follow-up, the whole-app physical
footprint still reached 4,547,194,712 bytes during 100%-to-Fit. The disk
allowance passed. The 4 GB whole-app memory limit remains a failing gate.
Native RAW export timings for this revision are unmeasured.

[Timing driver](../../codebase/tests/performance/denoise-grain-latency.js)

## November 18 — Relative colour and patch repair (Denoise research)

MacBook Neo, A18 Pro, 8 GB, research code `c2364570`. Native 18.02 MP Canon
IMG_0790.CR2 and 42.39 MP Sony _DSC7970.ARW. Three full-frame CPU runs per
photo through the shared lock with the app CPU pool and one thread per
OpenCV/BLAS operation. Seconds are medians and observed ranges. Signed RAW
development and the noise model are ready before these clocks start.
Even keep includes its whole-photo grain fit. Added times after Even keep
include reading and writing the complete result. The order of those passes
reverses on the middle run.

| Action | Canon 18.02 MP | Sony 42.39 MP | Conditions |
| --- | ---: | ---: | --- |
| Today, full CPU Denoise resolve | 3.29 (2.85–3.66) | 9.11 (7.54–9.12) | MacBook Neo, shipping Denoise, tamed RAW ready |
| Even keep brightness 18 px | 6.13 (4.90–6.46) | 14.43 (13.49–15.04) | MacBook Neo, grain fit + resolve |
| Green/magenta channel balance (strong) | +0.82 (0.77–0.89) | +2.06 (2.01–2.16) | MacBook Neo, after Even keep |
| Relative colour cleanup (gentle) | +0.57 (0.48–0.59) | +1.34 (1.30–1.38) | MacBook Neo, after Even keep |
| Relative colour cleanup (strong) | +0.59 (0.47–0.65) | +1.32 (1.32–1.45) | MacBook Neo, after Even keep |
| Relative colour cleanup (large splotches) | +1.07 (0.89–1.20) | +2.50 (2.47–2.54) | MacBook Neo, after Even keep |
| Nearby patch healing | +3.19 (2.20–3.21) | +5.83 (5.78–5.98) | MacBook Neo, after Even keep |
| Whole-area patch averaging | +6.68 (5.65–8.17) | +15.97 (15.26–16.04) | MacBook Neo, after Even keep |
| Large-splotch colour cleanup + nearby healing | +3.63 (3.12–3.93) | +8.32 (8.23–9.42) | MacBook Neo, both passes after Even keep |
| Even keep 18 px + large-splotch colour cleanup + nearby healing | 9.76 (8.01–10.39) | 22.75 (21.72–24.47) | MacBook Neo, sum per run, tamed RAW and model ready |
| AI Denoise reference | 11.16 | 29.88 | MacBook Neo, one guarded Bayer AI render each, including RAW preparation and highlight blending, Canon reused from round 4 and Sony disk-backed |

Noisy is the developed source with Denoise off. This is an offline study and
the clocks exclude app interaction, display conversion and writing review
images. [Round 5 results](research/denoise-v1-2026-11-16/round5-relative-colour-and-patch.md)

## November 18 — Even keep brightness and targeted specks (research)

MacBook Neo, A18 Pro, 8 GB, base `f2e57fef` with the research tools in this
commit. Three paired native runs with the shared CPU pool and the shared lock.
The same signed, tamed frame and Denoise noise model are already available at
each size. Canon IMG_0790.CR2 and Sony DSC04375.ARW. Numbers are medians with
observed ranges in seconds. Small differences inside the timing spread describe
the sample. These are CPU resolve and post-pass times.

| Action | 18.02 MP | 42.39 MP | Conditions |
| --- | ---: | ---: | --- |
| Today, full CPU resolve | 3.59 (2.97–3.86) | 9.46 (8.30–9.52) | MacBook Neo, production baseline |
| Even keep 18 px, local average only | +0.09 (0.04–0.32) | +0.08 (0.06–0.95) | MacBook Neo, paired against Today |
| Even keep 18 px, local grain-weighted | +0.16 (0.02–0.58) | +0.60 (0.51–1.37) | MacBook Neo, paired against Today |
| Even keep 18 px, grain-matched, including fit | +2.92 (2.69–3.55) | +6.31 (6.16–7.33) | MacBook Neo, paired against Today |
| Grain fit only | 2.57 (2.30–2.62) | 6.08 (6.02–6.08) | MacBook Neo, per-photo grain adjustment |
| Hue unify, strong | +3.66 (3.34–3.68) | +8.75 (8.71–8.83) | MacBook Neo, direct extra pass |
| Green/magenta cleanup, strong | +0.88 (0.81–0.95) | +2.14 (2.11–2.47) | MacBook Neo, direct extra pass |
| Green/magenta channel balance, strong | +0.88 (0.80–0.98) | +2.16 (2.13–2.40) | MacBook Neo, direct extra pass |
| Dark clump breakup, strong | +0.43 (0.41–0.45) | +1.29 (0.98–1.30) | MacBook Neo, direct extra pass |
| Dark clump breakup, Medium only, strong | +0.62 (0.55–0.62) | +1.48 (1.45–1.50) | MacBook Neo, direct extra pass |
| Grain-matched 18 px + strong channel balance + strong clump breakup | +4.13 (4.02–4.96) | +9.78 (9.54–10.74) | MacBook Neo, summed incremental costs against Today |

[Round 4 results](research/denoise-v1-2026-11-16/even-keep-round4.md)

## November 18 — Canon speck strength ladders (research)

MacBook Neo, A18 Pro, 8 GB. Two opposite-order single-worker CPU sweeps under
the shared lock on the same 18.02 MP `IMG_0790.CR2` frame, started from
`a20dd944` with the research scripts in this commit. The observed baseline
spread exceeds the earlier ±10% descriptive allowance. Ranges describe these
runs. The timings measure native filtering with the developed frame and model
already available, except for AI’s separate original-RAW route.

| Action | Observed seconds | Conditions |
| --- | ---: | --- |
| Signed AHD with Even out ×2.5, and shared noise measurement | 3.23 and 1.65 | One preparation before both sweeps |
| Shipping Denoise | 4.86–5.80 | Native baseline resolve |
| Even keep, energy-matched / band removal | 13.30–19.78 / 3.74–4.30 | Energy-matched timing includes 9.66–10.40 s of whole-frame calibration |
| Stronger Denoise | 3.92–5.84 | Fine and Medium resolve, all tested targets and strengths |
| Fill pits inside / after Denoise | 6.47–8.22 / 7.14–8.58 | Native resolve plus fill. Brightness-only post-pass takes 2.26–2.55 s |
| Whole-image smoothing | 4.90–6.00 | Shipping resolve plus smoothing. Combined 8-pixel step adds 0.14 s |
| RawNIND Bayer with protected Opposed reconstruction | 14.40 | One cold original-RAW run. Model stage 9.69 s, child sampled peak 1.53 GB |

[Canon speck strength ladders](research/denoise-v1-2026-11-16/canon-speck-ladder.md)

## November 18 — Marked colour speck trials (research)

Paired native CPU resolve timings use the existing ±10% descriptive allowance
because timings vary between runs on the same machine. The trial goal is about
1 second added at 18 MP. The scope starts with the developed image and a shared
noise model and ends at the reconstructed colour-only result. App slider latency
is a separate gate.

| Action | 18.02 MP, seconds | 42.39 MP, seconds | Conditions |
| --- | ---: | ---: | --- |
| Today + Even out source, Denoise resolve | 3.51 (3.05–3.62) | 8.66 (8.59–8.96) | November 18, MacBook Neo A18 Pro/8 GB, `f0bb2405` with research scripts in this commit. IMG_0790.CR2 and DSC04375.ARW, same tamed source and noise model, shared CPU pool, three alternated runs under the shared lock. |
| A, wide colour after Denoise | +1.16 (+1.06–1.29) | +3.05 (+2.34–3.33) | Same Mac, median and range of paired differences against today. |
| A, wide colour before Denoise | +4.86 (+4.79–5.37) | +12.21 (+11.40–12.68) | Same Mac and pairing. Includes the second resolve needed to hold baseline luminance. |
| B, brightness-guided colour inside Denoise | +0.58 (+0.23–0.85) | +0.67 (+0.36–0.68) | Same Mac and pairing. One wavelet solve. |

[Trial and review](research/denoise-v1-2026-11-16/colour-speck-trials.md)

## November 18 — Denoise keep-factor diagnostic

| Action | Observed wall time | Conditions |
| --- | ---: | --- |
| Produce the six-photo same-site attribution receipt | 18.83 s | MacBook Neo, A18 Pro, 8 GB, `c91546bc`, shared lock, single-worker CPU, one complete receipt run. Native-size noise sample windows plus 512 px test crops, seven whole-photo noise fits, exact CPU reconstruction check. Research command to JSON only. Peak process-tree RSS 0.814 GB. [Receipt](research/denoise-v1-2026-11-16/keep-survivors-receipt.json). |

## November 17: optional harsh-speck sensor clamp (minimum Mac)

MacBook Neo / A18 Pro / 8 GB, shared GPU lock, window setting 1408×794,
OpenMP3/BLAS1, approved originals read-only. Implementation based on `b1d0e63e`,
recorded in this implementation commit. Three observations per setting,
alternating Off/On/On/Off/Off/On on the same unpacked source; the ±10%
descriptive allowance was proposed in the trial log before measurement.
No existing tolerance, limit or budget changes. Hot pixels off, speck threshold
2.5, included absolute floor .005. Source open/unpack, EXIF, lens, WB/matrix,
Denoise, UI and delivery are excluded: this is sensor cleanup + Opposed + signed
AHD to camera RGB, not action-to-screen latency or a claimed speedup.

| Action, same Mac | Off → On (median; observed range) | Added development / cleanup step |
| --- | --- | --- |
| 18.02 MP Canon IMG_0790.CR2 | .929 s (.913–.935) →2.134 s (2.103–2.196) | +1.205 s; cleanup 1.213 s (1.191–1.254), including noise fit |
| 42.39 MP Sony DSC04375.ARW | 2.485 s (2.472–2.636) →5.238 s (5.235–5.248) | +2.753 s; cleanup 2.751 s (2.699–2.771), including noise fit |

Off invokes neither noise fitting nor clamping (exact sample and developed-pixel
result tests); only the pre-existing development work remains. All timing
spreads are inside the declared allowance. Receipt:
`codebase/output/raw-speck-cleanup/measurement.json`; reusable read-only tool
`codebase/tools/measure_raw_specks.py` also records the no-floor/.001/.002/.005
comparison. .005 reduces clean changed readings by 95.2% and total correction
by 81.3%; noisy changed readings and total correction are exactly unchanged.

Focused real-app timings for this control (`bb8c9b1e` plus qualification drivers
in this commit; same Mac/date/window, disposable profiles, existing 4GB setting,
serial shared lock):

| Action | Observed range | Conditions |
| --- | --- | --- |
| Two-photo Edge Grade import →first picture, both cleanup options enabled | CPU 10.491–25.811 s; GPU 7.866–23.915 s | DSC00264.ARW and IMG_3129.CR2; complete request/display path, threshold2.5; Library saved-GPU scene 5.965–11.539 s |
| Same two-photo Edge check, both options off | CPU 8.004–19.544 s; GPU 5.487–18.066 s | Separate regression invocation, same sources; Library 3.607–6.246 s. These are validation observations, not alternating whole-wait performance pairs or a new budget |
| Five-photo default Library GPU RAW thumbnail request | .678–1.023 s, GPU development .158–.475 s | Existing five-source corpus, Off; CPU comparison development 2.66–9.88 s; different routes, no speedup claim |
| Plain 90-second Library viewport check | First picture .6 s; total runner 93.93 s; 9/9 visited photos pass | Frozen library-mixed-v1, visible plain Electron, both cleanup options off; unvisited photos are outside this default check |
| Ten-step plain-Electron Single check | Open .382 s; steps .099–10.518 s (median1.597); sequence32.826 s, total runner94.20 s; pass | Same frozen fixture, visible window, default cold/source routes; descriptive validation timings, no new responsiveness gate |


Receipts: `codebase/output/raw-speck-cleanup/{gpu-delivery,edge-colour-raw,library-gpu-raw}.log`
and `codebase/output/edge-colour-raw/1794927668959/comparison.json` (enabled),
plus `codebase/output/quick-library-check/speck-{plain,single}/report.json`.

Fast qualification on this same Mac: Node 15.56 s (1,108 pass / one skip),
Python 319.30 s (4,236 pass / 155 skips / one xpass), focused sensor/state 2.44 s
(53 pass). These are validation durations, not application-response timings.

## November 17: green–magenta colour cleanup (research only)

MacBook Neo / Apple A18 Pro / 8 GB / one CPU-native thread, November 17, 2026;
adapter `cc48b535`, exact source/inventory hashes in each receipt. Shared machine
lock, no overlapping heavy job, unchanged 2.5 GB research tree-RSS guard.
Complete RAW open/normalization/signed research AHD, global corrected model,
default Denoise and colour cleanup; every native pixel consumed. 768px cores,
64px sensor-development and 66px Denoise context; larger context than earlier
32px readers. Single observations, inherited ±10% descriptive allowance.
**These are CPU research-pipeline costs, not action-to-screen or GPU timings.**
No app code/default/budget changes and no shipping recommendation.

| Same-Mac action | Canon 18.02 MP, s | Sony 42.39 MP, s |
| --- | ---: | ---: |
| Signed current Denoise, no taming | 9.56 | 19.11 |
| Approved 2.5σ taming | 12.01 | 25.37 |
| Taming + green balancing | 12.06 | 25.48 |
| Taming + camera-G median1 | 14.03 | 27.15 |
| Taming + camera-G median3 | 13.57 | 28.40 |
| Taming + median1 preserving Y | 12.99 | 27.65 |
| Taming + targeted GM2/area25 | 16.21 | 33.38 |
| Taming + green + targeted GM | 15.41 | 33.13 |
| Taming + GM + orange–blue | 18.73 | 40.20 |
| Taming + local-MAD post5×5 | 13.77 | 30.67 |
| Taming + guarded pre9×9 | 89.80 | 193.82 |
| Taming + guarded post9×9 | 47.71 | 115.04 |
| Taming + unguarded post9×9 | 25.01 | 61.39 |

Retained measurement guards total 37.8 minutes excluding lock waits, withdrawn
preliminaries and standard suites; maximum sampled tree RSS 2.244 GB. Strong
post9×9 adds 13.0/36.0 seconds over taming and suppresses 61% of counted GM
islands, but removes about 59% of real simulated-star GM signal. Protected
pre9×9 has little extra cleanup for its much larger cost. No new GPU route or
speed claim is justified; an accepted operation would need bounded CPU work
and the existing GPU route, with end-to-end qualification.

Evidence: `codebase/output/denoise-v1/chroma-cleanup/` native/phase JSON and
logs; [research result](research/denoise-v1-2026-11-16/chroma-cleanup.md).

Standard validation, same Mac: Node TAP body **14.88 s** (1,107 pass / one
skip), Python pytest body **260.40 s** (4,227 pass / 155 skips / one xpass).
Python guard including startup/shutdown 262.16s / 2.124 GB.
Corrected normal-system-temp invocations; the initial output-tree/temp-name
fixtures produced false failures, with no test/app changes. Standard Library
90-second observation takes **93.86s** including launch/shutdown,
no picture errors, 9/33 pictured in viewport scope, five valid stored pictures;
first-picture observation .4s, longest gap 7s. This is not a full-collection or
new responsiveness pass. The initial attempt mistakenly used the research
2.5 GB CPU supervisor and stopped after 16.56s; standard app limits are unchanged.
No broad GPU sweep, installer or push. Final output **13.3 GB**; review 16.215 MB.


## November 17: signed RAW validation follow-up (minimum Mac)

MacBook Neo / A18 Pro / 8 GB, November 17, unpackaged 1408x794, baseline
`7e444686`, current signed build `c3b7a3ed` plus the signed-vignetting correction
in this record's commit. Shared GPU lock, one app check at a time, no heavy
concurrent workload. These are observed validation durations, not a speed
claim, changed budget or new performance gate. All picture gates stay fixed.

| Action, same Mac | Observed duration / outcome | Conditions |
| --- | --- | --- |
| Five-photo Library GPU RAW qualification | 31.7 s final driver; all five pass | Includes CPU finished-picture oracle. A7 whole thumbnail request .872 s, GPU step .430 s; separate Grade CPU decode 7.89 s. Different paths, not a whole-user-wait comparison or speedup claim |
| RAW Single comparisons | 141–151 s including launch/oracle/shutdown; 14/18 pass on both builds | Four older failures exposed before later UI/detail waits; no completed Single/native UI timing |
| Zoomed Denoise | Initial refusal 23.8 s; quiet HEAD stopped at 103.6 s, baseline at 242.5 s | Both reach Full reference and the same straighten stall; stopped waits are not completion timings |
| Live Export tile check | 43.6–49.6 s to required-GPU assertion failure | CPU export completes on both builds; 5.332 GB fixed charge exceeds 4 GB, so no seven-export timing comparison |
| Plain-Electron 90-second Library check | Hard timeout in observe; 188.6 s including shutdown | 130-second deadline; no pictured-coverage or responsiveness pass claimed |

Retained real-app invocation windows total **23m22s**, conservatively including
launcher/shutdown and the earlier selector attempt; CPU isolation trials bring
slow validation to **about 26 minutes**. Ledger/logs:
`codebase/output/denoise-v1-followup/check-times.json`. This does not include
setup, code inspection/editing or final fast suites. No timings are compared
with PC baselines. The existing 5% live-tile allowance remains unchanged and
was not reached in these failing runs.
Final fast suites on the same Mac: Node **12.28 s**, 1,103 pass / one skip;
Python **263.53 s**, 4,215 pass / 155 skips / one xpass, existing deprecation
warning only. These are test durations, not application-response measurements.

## November 17: production Pixel cleanup CPU step

MacBook Neo / A18 Pro / 8 GB, November 17, 2026, sensor implementation
`63196460`. Shared machine lock, NumPy/BLAS one thread, one observation per source;
inherited ±10% descriptive allowance. Production `configuration` plus `apply`,
using the approved original RAWs after unpack, signed per-phase normalization,
256-row repair strips and no saved camera profile. No full-size photo copies or
retained timing scratch. Off skips both operations. These are **step costs**,
not action-to-screen waits, speed improvements or GPU timings; source
open/unpack, AHD, highlight reconstruction, rendering and delivery are excluded.

| Action, same Mac | Noise estimate + filter = total added CPU step | Conditions |
| --- | --- | --- |
| Canon 18.02 MP, cleanup on | .110 + .209 = .319 s | IMG_0790.CR2, visible 5202×3464; three candidates repaired |
| Sony 42.39 MP, cleanup on | .112 + .483 = .595 s | 2025_0730_1331_3.arw, visible 7968×5320; no candidates repaired |

Integration fast-check clocks on the same Mac: complete Node suite 14.79 s
(1,103 passed / one skipped), complete Python suite 270.46 s (4,125 passed /
155 skipped / one xpassed). These are validation durations, not app waits.
Final focused filter/state checks take 1.08/1.49 s (20/4 passed) after the added
fixture cases and mechanical test-file split, on the same Mac.

## November 17: signed Bayer production-helper development cost

MacBook Neo / A18 Pro / 8 GB, signed Bayer integration, same source and machine
for both routes. Shared machine lock; LibRaw OpenMP team 3, BLAS 1, serial
Grade row bands, signed native AHD one C thread/256-row strips. One observation
per condition, inherited ±10% descriptive timing allowance (not a correctness
gate or speed claim). Source open/unpack, demosaic/orientation and existing
normalise/WB/ACEScg tail are included. EXIF, highlight reconstruction, lens,
Denoise, rendering and action-to-screen waits are excluded.

| Action, same Mac | Unsigned control → signed production helper | Conditions |
| --- | --- | --- |
| Canon 18.02 MP development | .895 → 1.054 s; added .158 s | IMG_0790.CR2; AHD .417 → .607 s; finite output, unchanged maximum 3.05624 |
| Sony 42.39 MP development | 2.129 → 2.495 s; added .366 s | 2025_0730_1331_3.arw; AHD 1.225 → 1.879 s; finite output, unchanged maximum 2.91165 |

The added whole development subclock is about 17–18%; faster float transport
normalisation partly offsets the extra signed AHD work. This is an explained
correctness cost, not an unexplained timing drift. No GPU cost, memory pass,
parallel Library throughput or complete user-wait result is inferred. Production
code and conditions are pinned by this entry's signed RAW integration commit;
the unsigned comparison is the explicitly frozen research control, not a shipping
compatibility path. No extra timing scratch is retained.

## November 17: single-photo hot pixel filter (research only)

Research implementation `227dcaf6` / `b486999d`; no production integration.
MacBook Neo A18 Pro / 8 GB, CPU one thread, shared machine lock and unchanged
2.5 GB process-tree guard. Native RAW → normalisation → optional hot filter →
bounded AHD/global adaptive model/shipping-default Denoise; no UI, geometry,
lens or Opposed color. One observation per condition, inherited ±10%
descriptive allowance. Whole-pipeline differences are noise, not speedups.

| Research action, same Mac | Result | Conditions / evidence |
| --- | --- | --- |
| 18.02 MP Canon: filter disabled → enabled | Whole wait 8.361 → 8.144 s; added filter .190 s; process peak .720 → .811 GB | `output/denoise-v1/hot-pixel/native-IMG_0790.json`; 768px cores, 86px Denoise + 16px AHD halos, no RGB frame cache |
| 42.39 MP Sony: filter disabled → enabled | Whole wait 17.045 → 16.933 s; added filter .471 s; process peak .892 → 1.098 GB | `native-2025_0730_1331_3.json`; identical native protocol |
| Quick / full / supplementary point decisions | 7.831 / 62.489 / 5.844 s; peak process .549 / .753 / .554 GB | `quick.json`, `full.json`, `point-decisions.json`; fresh four-method runs, not app wait |
| Frozen optics / corpus / public splits | Optics 29.450 s; corpus guard 15.040 s; held-out 43.357 s / seen 75.251 s | 3,456 point trials; 18 RAW entries / 15 supported; 19 held-out / 33 seen crops; descriptive harness throughput, not app wait |
| Added-step GPU parity and expanded optics group | Guard 46.490 s / 1.538 GB tree RSS | `gpu-optics-guard.json`; 35 kernel cases pass, common CPU downstream; no native GPU speed claim |
| Required fast checks | Node 12.912 s; Python 266.69 s | 1,091 passed / one skipped; 3,999 passed / 155 skipped / one xpassed; no failures; `node.log`, `python.log` |

Decision and limitations: `research/denoise-v1-2026-11-16/raw-pixel-cleanup.md`,
“Single-photo hot pixel filter (November 17)”. Earlier map-backed timings
below describe a different historical algorithm and are not comparisons.

## November 17: signed RAW shadows (research only)

MacBook Neo / A18 Pro / 8 GB, one CPU/native thread, signed AHD prototype
`e44d75b3`; extra RawNIND decision baseline `0fcca1b1`. Shared machine lock,
unchanged 2.5 GB sampled process-tree guard. Single runs, existing ±10%
descriptive allowance; **no action-to-screen performance claim**. Native
development sums include shared unpack, AHD and normalise/ACEScg subclocks,
not Denoise, highlights, lens, final rendering or all harness overhead.
Current rawpy also orients; signed native strips stay sensor-oriented.

| Research action, same Mac | Time / sampled peak tree RSS | Conditions |
| --- | --- | --- |
| Canon 18.02 MP current / signed development | .840 / 1.088 s; .819 GB combined command | IMG_0790.CR2, ISO3200. Added .248 s. AHD .537 / .651 s; tail .288 / .393 s; signed sensor subtract .029 s. |
| Sony 42.39 MP current / signed development | 1.976 / 2.518 s; 1.332 GB combined command | 2025_0730_1331_3.arw, ISO4000. Added .542 s. AHD 1.299 / 1.539 s; tail .661 / .919 s; signed sensor subtract .044 s. |
| Quick / full quality | 14.04 / 80.34 s; .634 / .754 GB guard peaks | 23 / 35 cases; signed and clipped-control fresh, frozen Off/current/RawNIND scores reused with hashes; no errors. |
| Public held-out / seen quality | 47.60 / 93.84 s; .583 / .579 GB | 19 / 33 crops, four / seven scenes, reported separately; equal-scene weighting. |
| Final decision crops / neutral and exposure safety | 31.03 / 4.14 s guarded commands; 1.092 / .468 GB | Twelve decision rows, seven new columns plus fresh RawNIND baseline. Four neutral levels × eight seeds; 12 CPU-compression ±6 EV cases. |
| Required Node / final ORT-enabled Python checks | 12.04 / 254.20 s | Node 1091 passed, one skipped; Python 4010 passed, 150 skipped, one xpassed. Final Python guard 255.73 s / 2.005 GB; no failures. |

Signed development improves synthetic/neutral bias, not the real Canon speck
problem; native costs are **development-only**, not whole-app changes. No
GPU port, budget change or shipping integration. Full audit, limitations and
receipt links: [signed-shadows.md](research/denoise-v1-2026-11-16/signed-shadows.md).
Initial Python without ORT was 275.88 s (4005 passed / 155 skipped / one
xpassed), not a controlled regression comparison. Optional ORT 1.32.0 was
installed from the local package cache, enabling five additional tests.

## November 17: RAW Pixel cleanup (research only)

MacBook Neo / A18 Pro / 8 GB, one CPU thread, prototype `78f93157`.
Shared machine lock, unchanged 2.5 GB process-tree guard, single runs with
±10% descriptive allowance. No app integration or whole-screen speed claim.
The sparse-map probe is a hypothetical timing grid, not detected real faults;
its values are discarded. Native whole waits include normalisation, global
adaptive-model analysis, AHD and shipping `.75/.5/.75/.5` Denoise, plus the
separately timed empty/sparse-map probes. No full-frame float cache or spool.

| Research action, same Mac | Whole wait / peak process RSS | Pixel cleanup split / conditions |
| --- | --- | --- |
| 18.02 MP native RAW → AHD → Denoise | 7.186 s / .675 GB | Empty map .0054 s; sparse map .0207 s (260 coordinates), accumulated over all reads. IMG_0790.CR2; 768px cores, 86px Denoise + 16px AHD context. |
| 42.39 MP native RAW → AHD → Denoise | 16.026 s / .718 GB | Empty map .0138 s; sparse map .0752 s (651 coordinates). 2025_0730_1331_3.arw; same bounded native sweep. |
| Optional native per-CFA diagnostic scan, 18.02 / 42.39 MP | 2.237 / 4.537 s to sensor-audit result | Scan subclock 1.925 / 4.349 s; not required for map repair. Process peak .326 GB on Sony, then .364 GB after Canon in the same process (cumulative). 256-row strips with conservative border gaps. |
| Quick / full quality | 5.171 / 41.498 s; .546 / .749 GB process RSS | 23 / 35 cases; two fresh adapters plus exact current-pixel control. Unchanged Off/current/RawNIND quality scores reused with hashes. |
| Public held-out / seen quality | 24.396 / 45.732 s; .577 / .578 GB process RSS | 19 / 33 paired cases, kept separate; same fresh/reused policy. |
| Known-defect positive controls / decision crops | 4.524 / 33.938 s guarded command wall | .444 / 1.108 GB tree RSS; seven generated charts / twelve native 288px decision rows. |
| Required fast checks | Node 11.86 s; Python 265.20 s | Node 1091 passed, one skipped. Python 3980 passed, 150 skipped, one xpassed; guard succeeded. |

Map repair is cheap, but no independent calibration is supplied for the real
photos, so all no-map pixels stay exactly Off/current Denoise. No demonstrated
Canon-speck quality gain or new GPU route is claimed. Algorithm, clipping and
CPU/GPU placement qualifications: [raw-pixel-cleanup.md](research/denoise-v1-2026-11-16/raw-pixel-cleanup.md).
Receipts: `codebase/output/denoise-v1/raw-pixel-cleanup/`; decision PNGs are
regenerated in place, 11.69 MB. Original photographs are neither copied nor
modified by these runs.

## November 17: residual speck/chroma cleanup (research only)

MacBook Neo / A18 Pro / 8 GB, one CPU thread, prototype `994152ca` /
`f8f6e22b`, final surrounding-brightness variant. Shared lock, unchanged 2.5 GB
process-tree guard, ±10% descriptive timing allowance. CPU standalone waits
end at resolved linear pixels, not presentation; no controlled speedup or
shipping GPU claim. App Denoise and memory allowances stay unchanged.

| Research action | Whole wait / peak OS RSS | Relevant split | Conditions |
| --- | --- | --- | --- |
| 18.02 MP residual cleanup, cold native | 25.51 s / 1.174 GB | cleanup 14.15 s; bands 4.03 s; default resolve 1.13 s; cached resolve 1.14 s | Mac; IMG_0790.CR2; bounded 768px cores, 86px halo, original RAW read only. AHD/cache disk I/O included. |
| 42.39 MP residual cleanup, cold native | 59.68 s / 1.221 GB | cleanup 34.94 s; bands 9.88 s; default resolve 2.85 s; cached resolve 2.75 s | Mac; 2025_0730_1331_3.arw; bounded 768px cores, 86px halo, original RAW read only. AHD/cache disk I/O included. |
| quick research set | 38.43 s / 1.111 GB tree RSS | Not a product wait | Mac; seven adapters for quality sets, twelve rows/seven method columns for decision; no adapter errors. |
| heldout research set | 91.14 s / 0.993 GB tree RSS | Not a product wait | Mac; seven adapters for quality sets, twelve rows/seven method columns for decision; no adapter errors. |
| full research set | 166.23 s / 1.259 GB tree RSS | Not a product wait | Mac; seven adapters for quality sets, twelve rows/seven method columns for decision; no adapter errors. |
| seen research set | 162.52 s / 1.050 GB tree RSS | Not a product wait | Mac; seven adapters for quality sets, twelve rows/seven method columns for decision; no adapter errors. |
| decision research set | 30.20 s / 1.103 GB tree RSS | Not a product wait | Mac; seven adapters for quality sets, twelve rows/seven method columns for decision; no adapter errors. |
| Cached 512² control resolve | median 13.82 ms; p95 15.02 ms; max 16.04 ms | zero Amount 0.12 ms | Mac; eight live controls × 0/.5/1; no analysis repeated. Full controls command 2.58 s / .630 GB tree RSS. |

Same-kernel shipping estimate from measured cleanup/default subclocks: added
CPU preparation 14–16 s at 18 MP / 35–38 s at 42 MP (roughly 19–22 s at
24 MP), excluding source loading, existing wavelet work and presentation.
Quality does not justify this cost or a GPU port. Report and receipts:
[speck-cleanup.md](research/denoise-v1-2026-11-16/speck-cleanup.md),
`codebase/output/denoise-v1/speck-cleanup/`.

Final fast checks on Mac, `7690bb0e`: Node 11.94 s (1091 passed, one skipped);
Python 246.77 s / 1.935 GB guarded tree RSS (3958 passed, 150 skipped, one
xpassed). Focused 23 checks pass in 2.04 s after the live colour projection
fix; the full Python suite was then rerun. Logs are in the same output folder.

## November 16: pilot-guided empirical Wiener (research only)

MacBook Neo / Apple A18 Pro / 8 GB, one CPU thread, tooling `e35fc744`,
adapters `e8335fd9`, masked public-pair merge `1951c081`; ORT 1.32.0 only
in the worktree venv. Shared machine lock and unchanged 2.5 GB process-tree
RSS guard. Single-run measurements; descriptive ±10% allowance, no regression
comparison. Native whole waits end at resolved ACEScg, **not on screen**.
Temporary full-frame/cache disk I/O is included and scratch is removed.
No Electron, GPU, production cache/budget change or shipping speedup claim.

| Research action | Whole wait / peak RSS | Pilot / bands+gains / resolve | Conditions / evidence |
| --- | --- | --- | --- |
| Canon 18.02 MP, tuned-both | 22.36 s / 0.943 GB | 5.05 / 10.56 / 2.82 s | Mac; IMG_0790.CR2, ISO3200, read-only approved corpus. Decode+AHD 1.97 s, noise fit 1.77 s. |
| Canon 18.02 MP, Bayer-both | 22.27 s / 1.380 GB | 7.44 / 9.22 / 2.32 s | Same Mac/photo, later run after public-pair ranking; not a controlled speed comparison. Decode+AHD 1.62 s, fit 1.46 s. |
| Canon 18.02 MP, Bayer-luma | 29.57 s / 1.380 GB | 9.92 / 11.72 / 3.93 s | Same Mac/photo; corrected full-strength neural pilot, precomputed unity-WB AHD exposure anchor. |
| Sony 42.39 MP, tuned-both | 54.60 s / 1.536 GB | 12.31 / 28.86 / 7.40 s | Mac; 2025_0730_1331_3.arw, ISO4000, read-only corpus. Decode+AHD 3.97 s, noise fit 1.85 s. |
| Sony 42.39 MP, Bayer-both | 57.27 s / 1.871 GB | 18.28 / 26.86 / 6.62 s | Same Mac/photo, later single run; 77 neural tiles. Decode+AHD 3.71 s, fit 1.62 s. |
| Sony 42.39 MP, Bayer-luma | 66.13 s / 1.658 GB | 21.71 / 29.08 / 9.34 s | Same Mac/photo; native sensor orientation, 77 neural tiles. |
| Full quality set, 11 adapters | 299.34 s / 1.609 GB | Not a UI action | Mac; 27 synthetic + eight real cases, full/half scores, zero adapter errors. |
| Public pairs, 11 adapters | 402.03 s / 1.228 GB | Not a UI action | Mac; reused verified CC0 subset, 52 crops / 11 scenes / four cameras. Four held-out and seven seen-by-RawNIND scenes reported separately, full/half valid-mask scores, zero errors. |
| Live controls, cached 512² | 15.38–63.15 ms, median 28.06 ms, p95 37.41 ms; bypass 0.08–0.42 ms | No pilot/decomposition | Mac; six variants × three ISOs × Amount/Color Noise 0/.5/1 on two scenes. Entire sweep 129.47 s / 1.200 GB guarded. |
| Independent grids / detail review | 37.76 / 26.86 s | Not a UI action | Mac; worst sampled peaks 1.151 / 1.234 GB. |
| Final merged fast checks | Python 275.96 s / 2.124 GB; Node 21.27 s | Not product performance | Mac; Python 3944 passed, 151 skipped, 1 xpassed; Node 1091 passed, 1 skipped. No failures. |

Evidence: `codebase/output/denoise-v1/pilot-wiener/` JSON/guard receipts and
`review/index.html`; scope, half-scale fairness, control/quality failures and
explicitly **estimated** GPU traffic costs are in
[pilot-wiener.md](research/denoise-v1-2026-11-16/pilot-wiener.md).
The FP32 native cache used 3.24/7.63 GB of temporary disk, not retained RAM.
No variant satisfies the complete quality contract; shipping Denoise is unchanged.

## November 16: RawNIND Bayer verification (research only)

MacBook Neo / Apple A18 Pro / 8 GB; tooling `6fe14d32`, verified Bayer
sensor-domain/gain correction, ORT 1.32.0 CPUExecutionProvider, one native
thread, shared machine lock and 2.5 GB sampled process-RSS abort guard.
Standalone research-tool durations, **not action-to-screen waits**. No GPU,
timing repeat, native-photo benchmark or speedup claim. The existing ±10%
descriptive timing allowance is unchanged; five-adapter and eight-adapter
quality durations are not comparable performance baselines.

| Research action | Duration / sampled peak process RSS | Conditions / evidence |
| --- | --- | --- |
| Corrected full quality set | 103.0 s / 1.377 GB | 27 synthetic + eight real crops; off/current/Bayer .5/.75/1; zero adapter errors. `output/denoise-v1/rawnind/results-full.json`, quality guard. |
| Pinned reference and bias probe | 54.8 s / 1.406 GB | Nine clean scenes, two unbinned low-ISO crops, canonical/literal demo colour paths and actual TIFF readback, eight real shadow-bias cases, developed exposure −6…+6. `output/denoise-v1/verify/reference.json`, verify guard. |
| Final Python fast suite | 265.3 s / 2.062 GB | 3,917 passed, 147 skipped, one xpassed; system TEMP under the research guard, optional local verified models present. `output/denoise-v1/verify/python-tests.log`. |
| Final Node fast suite | 15.3 s | 1,091 passed, one skipped, zero failures. `output/denoise-v1/verify/node-tests.log`. |

Earlier Bayer native timings below are retained history, **not timings of the
corrected adapter**: it now needs an extra AHD pass to anchor exposure in
camera RGB and uses upstream [0,1] sensor clipping. A new native speed/memory
qualification has not been run. The unchanged linear rows remain historical
measurements of that variant. Full quality, provenance and limits are in
[Verification, November 16](research/denoise-v1-2026-11-16/rawnind-prototype.md#verification-november-16).

## November 16: public noisy/clean RAW pairs (research only)

MacBook Neo / Apple A18 Pro / 8 GB; base `045f5442`, pair tooling `20f2224a`,
one native CPU thread, serial shared machine lock, no Electron/GPU. One
descriptive run per action; ±10% timing noise allowance, no accepted budget
changed. These end at research arrays/results, **not** a picture on screen.

| Action | Measured time | Peak RSS | Conditions / evidence |
| --- | ---: | ---: | --- |
| Verify/register/brightness-match public RAW pairs | 39.44 s (40.18 s guarded wall) | 0.367 GB | 43 verified RAWs, 31 candidate pairs; 52 retained 512px crops / 11 scenes / four cameras. Rejections are preserved, not retried with looser screens. |
| Off/default/tuned-PSNR/tuned-sharp pair baselines | 119.11 s (120.05 s guarded wall) | 0.588 GB | 208 crop-method evaluations; masked SDR/HDR metrics, small review, zero adapter errors; ISO 1600/3200/6400 only. |
| Darktable-profiled pair interface smoke | 0.036 s adapter / 1.29 s guarded wall | 0.117 GB | Exactly one 96px crop, finite output, no fallback; no quality score. RawNIND model and GALOSH binary absent, skipped. |
| Python fast suite with pair tooling | 280.73 s (282.99 s guarded wall) | 2.062 GB | 3928 passed / 149 skipped / one xpassed; no failures, no guard abort. |

Peak is the larger available OS/process-tree measurement; watchdog threshold
2.3 GB leaves room below the 2.5 GB research cap. The downloaded RAWs total
1.170 GB; download plus prepared bundles 1.540 GB; review/contact sheet
9.975 MB. Evidence: `codebase/output/denoise-v1/datasets/prepare-guard.json`,
`public-pairs/{results-pairs,summary,baseline-guard,interface,interface-guard}.json`,
and `public-pairs-pytest-guard.json` under the same `denoise-v1` folder.
See [public-pairs.md](research/denoise-v1-2026-11-16/public-pairs.md) for licence,
held-out contamination, exclusions, quality tables and limits. No shipping
performance/quality pass or full-frame cost extrapolation is claimed.

## November 16: RawNIND full-frame CPU prototype (research only)

MacBook Neo / Apple A18 Pro / 8 GB; ONNX Runtime 1.32.0 CPUExecutionProvider,
tooling `7bce787f`, one thread, fixed 512 input tiles, mirror edges, frame-global gain, native
WB/camera colour tail. One run per row, under the shared machine lock, 2.5 GB
process-RSS abort guard; no Electron/GPU or app integration. These waits end at
a prepared ACEScg array, not a picture on screen. Source/result arrays are
temporary disk-backed files. No timing regression or accelerator-gain claim;
the harness's proposed ±10% descriptive allowance is unchanged.

| Measured native action | Decode/prep / session / inference / stitch-colour s | Total wait / peak process RSS | Conditions / evidence |
| --- | --- | --- | --- |
| 18.02 MP Canon / RawNIND linear | 1.033 / 0.060 / 27.596 / 1.297 | 30.010 s / 1.371 GB | IMG_0790.CR2, ISO 3200, 140 retained-core tiles; app-native AHD normalisation. |
| 18.02 MP Canon / RawNIND Bayer | 0.366 / 0.068 / 6.986 / 0.432 | 7.858 s / 1.064 GB | Same sensor, 35 tiles, phase-correct RGGB packing; explicit unclipped experimental extrapolation. |
| 42.39 MP Sony / RawNIND linear | 2.133 / 0.155 / 59.628 / 2.863 | 64.842 s / 2.243 GB | 2025_0730_1331_3.arw, ISO 4000, 294 retained-core tiles, app-native AHD normalisation and portrait orientation. |
| 42.39 MP Sony / RawNIND Bayer | 0.235 / 0.047 / 15.828 / 0.975 | 17.101 s / 1.519 GB | Same sensor, 77 tiles; explicit unclipped experimental extrapolation outside [0,1], not default fallback or qualified quality. |

Native pixel-proportional 24 MP totals are **estimates**, 36.71–39.97 s linear /
9.68–10.47 s Bayer, not measured actions or preparation-budget passes. Whole-app
peak/settled memory, display, GPU/ANE, export reuse and 61 MP are unmeasured.
Quality rejects both variants and all measured strengths; no shipping change.
Evidence: `codebase/output/denoise-v1/rawnind/full-*.json`, guard receipts,
`results-full.json`, `probes.json` and `review/index.html`; contracts and
coverage limits are in [the prototype report](research/denoise-v1-2026-11-16/rawnind-prototype.md).

## November 16: classical Denoise CPU prototypes (minimum Mac, research only)

MacBook Neo / A18 Pro / 8 GB; one native CPU thread, shared cross-worktree
run lock, no Electron/GPU. Measurement base `01992e9c`, prototype code
`f032d924` (later build-only clock/Windows conventions do not alter filtering). Descriptive one-run
timings with ±10% noise allowance; no accepted speed budget changed.
These include all-corpus calibration and crop writing, not screen presentation
or a packaged/whole-app memory measurement. The stages exclude that overhead.

| Action | Prep / filter / develop | Research wall | Peak RSS | Conditions / evidence |
| --- | --- | --- | --- | --- |
| NumPy profiled wavelets, IMG_0790.CR2, 18.02 MP | 2.28 / 132.46 / 2.01 s | 143.47 s | 1.787 GB | Native sensor, ISO 3200; 1024px core +254 halo, bounded mapped scratch. |
| NumPy profiled wavelets, 2025_0730_1331_3.arw, 42.39 MP | 2.18 / 314.93 / 4.91 s | 328.85 s | 1.638 GB | Native sensor, ISO 4000; same reference. |
| Serial FP32 C GALOSH calibrated, IMG_0790.CR2, 18.02 MP | .49 / 30.52 / 1.68 s | 39.42 s | .995 GB | Native sensor, ISO 3200; 768px core +160 halo, global fit/anchor. |
| Serial FP32 C GALOSH calibrated, 2025_0730_1331_3.arw, 42.39 MP | .51 / 65.21 / 3.95 s | 76.16 s | 1.244 GB | Native sensor, ISO 4000; same reference. |
| Current Denoise tuning | — | 119.91 s | 1.070 GB | 81 settings ×27 full-set synthetic scenes, in-sample PSNR and MTF-constrained choices. |
| Full thirteen-variant quality comparison | — | 665.97 s | 1.150 GB | 27 synthetic +8 real crops, all §3.2 harness metrics; zero adapter errors, 17.31 MB review including native crops. |

Peak is the greater of OS parent high-water and 0.2s sampled process-tree RSS;
all runs stay below the 2.5 GB research cap. Full quality-run totals and
conditional native-C cost estimates are in
[classical-prototypes.md](research/denoise-v1-2026-11-16/classical-prototypes.md).
Evidence: `codebase/output/denoise-v1/full-*.json`, matching guard receipts,
`classical-tuning.json` and `review/index.html`. No C wavelet or WGSL speed
estimate is a measured pass; no current-app speed-up is claimed.

## November 16: Denoise candidate CPU load smoke (research only)

MacBook Neo / A18 Pro / 8 GB, ORT 1.32.0 CPUExecutionProvider, one thread,
batch one, CPU arena/memory pattern disabled; one synthetic 512-square tensor
per model, sequential cold invocation. Other-worker CPU activity possible.
These are descriptive load checks, not production action-to-picture waits or
an accepted speed comparison; no performance tolerance is changed.

| Candidate / action | Measured time | Conditions / evidence |
| --- | ---: | --- |
| RawNIND linear: session / one 512×512 RGB tile | 0.033 / 0.358 s | 576 MB OS peak RSS, finite output; same ONNX hash as November 13 B1. |
| RawNIND Bayer: session / one 512×512 packed tile → 1024×1024 RGB | 0.026 / 0.328 s | 606 MB OS peak RSS, finite output; no RAW decode, demosaic/color tail or presentation included. |

Evidence: `codebase/output/denoise-v1/candidates/{cpu-smoke.json,smoke_cpu.py}`.
Source, model hashes, licence checks, uncertain 24/61 MP extrapolations and
adapter instructions: [candidate survey](research/denoise-v1-2026-11-16/candidates.md).
No GPU/Electron run. Commit containing this note; no shipping code changed.

## November 16: offline Denoise quality harness (minimum Mac)

MacBook Neo / A18 Pro / 8 GB; CPU only, one native thread, no Electron/GPU.
Harness `da0d5ace`; app reference `0ba5593f` (exact app base is recorded in
`docs/technical/research/denoise-v1-2026-11-16/harness-baseline.md`). Timings
cover corpus ISO inventory and calibration, crop development, both off/current
Denoise adapters, every metric/probe and review writing. Proposed timing noise
band ±10%; these shared-machine full runs vary beyond it (38.6–48.5 s), so this
is a descriptive range, not an app speed or regression claim. No budget changed.

| Action | Observed wait | Conditions / retained evidence |
| --- | --- | --- |
| Quick quality set | 11.4–13.9 s; latest 13.9 s, peak process RSS 0.82 GB | 21 generated cases + two real 512 px crops; <120 s budget. `codebase/output/denoise-v1/results-quick.json`. |
| Full quality set | 38.6–48.5 s; latest 38.6 s, peak process RSS 1.14 GB | 27 synthetic cases (including two binned low-ISO photos) + eight real 640 px crops. Latest review 15.2 MB; `results-full.json` and `review/index.html` beside the quick JSON. Both sets below the 2.5 GB process limit. |

Quality conclusions and provisional sensor-fit limits are in the harness baseline.
No GPU, production export/Proof or whole-photo preparation speed was measured.

## November 16: DSC01287 saved-grade lag investigation (minimum Mac)

MacBook Neo / A18 Pro / 8 GB, actual 1408×794 / DPR 2, default 4 GB,
shared GPU lock, disposable unpackaged Electron profile. Reusable copy of
Steve’s DSC01287.ARW and unchanged Nov 16 sidecar (Ektar 100%, grain 19.46,
size 19.60, halation 3.57/.451, automatic Tamron lens correction, RAW highlight
reconstruction; no locals/Denoise). Baseline `5d1e9c01`. Timing noise band
±10%; any optimisation must retain exact final pixels. No speed target changed.

| Action | Baseline wait | Conditions / evidence |
| --- | --- | --- |
| Open to first GPU-completed picture / final anchor settlement | 8.04 / 9.82 s | Lens remap 2.21 s, coordinate build .293 s, RAW development 2.04 s in initial diagnostic; Steve’s original first-frame event was 7.07 s. Different clocks: presentation events precede GPU completion. |
| Native Fit Exposure drag | First feedback .090–.128 s; final visible frame .282–1.076 s after release | Three drags, 20 moves each; exact grain restored after release. |
| Native Fit Whites drag | First feedback .114–.149 s; final visible frame .303–1.939 s after release | Three drags, same input method; automatic Peak Fit measurement can redraw the settled picture. |
| Zoom in to 50–100% | First refined tiles .746–2.612 s; final .746–3.482 s | Four zooms including cached return. Held lower-resolution picture changes scale first. |
| Pan at 50–100% | New tile completion .184–2.603 s, or held tiles reused without rendering | Compositor moves the held picture first. Initial no-wait diagnostic undercounted pan refinement; excluded. |
| Return to Fit | .315–.338 s GPU-completed frame | Two observations. |
| Switch HDR/SDR at Fit | .277–.330 s GPU-completed frame | Six switches; first SDR additionally waits for source/anchor preparation (final observation 1.26 s). |
| Grain ablation at fixed 1024 processing edge | Full grade .405–.571 s → grain off .054–.084 s | Three warmed exposure changes; disabled-grain picture is diagnostic only, never shipped. Both early labels 1600/2400 normalized to 1024; they are not 1600/2400 measurements. |
| Halation / neutral Detail ablation at that same edge | .397–.470 / .399–.526 s | Little gain versus full grade. Stock off also bypasses Film/grain; not an isolated stock-maths cost. |
| Renderer CPU profile, exposure then zoom | 1.325 / .562 s total actions | CPU samples chiefly idle (1.538 s), program .330 s, scope payload .060 s; no full RAW development/lens remap per interactive frame. Separate profiled run, not subtracted from unprofiled baselines. |

Evidence under `codebase/output/performance/stacked-raw/`: `before-fenced.json`,
`ablate.json`, `profile.json` and corresponding backend logs. Completed-frame
clock is GPU fence plus animation frame, retaining only still-current serials;
it bounds device completion/presentation opportunity, not physical scanout.
Initial `before.json` retains submission-only evidence and the pan-timing flaw,
not a second screen baseline. The startup CPU scope runs for ~37 s behind
already visible GPU previews and is a candidate for cancellation/deferment.

## November 16: bounded native high-fidelity JPEG XL (minimum Mac)

MacBook Neo / A18 Pro / 8 GiB, 1408×794, one run at a time under the shared
GPU lock. Final native Electron runs use Steve's 4 GB minimum/default; 1000-nit
Fixed cap, native dimensions, neutral creative grade, no resize/sharpen/frame/
metadata. Times include production render, encode, exact quantized-source
verification, validation and the diagnostic finished-input capture. Import /
manual interpretation and separate perceptual analysis are excluded from export
waits. These are descriptive timings (paired noise tolerance ±10%), not an
across-machine speed claim. GPU-request means the existing renderer chooses
GPU or its bounded CPU fallback; it is not a forced/waived GPU pass.

| Native input | Whole-app peak | CPU HDR / SDR export | GPU-request HDR / SDR | Full Proof | Result |
| --- | ---: | --- | --- | --- | --- |
| PQ AVIF · 4000×2666 · 10.7 MP | 2.813 GB | 8.15 / 8.05 s | **GPU** 6.99 / 3.88 s | CPU 16.35 s / GPU 5.97 s; exact file bytes | Pass; minimum available RAM 4.724 GB |
| `_DSC6328.jpg` · 3833×7778 · 29.8 MP | 2.782 GB | 19.08 / 13.58 s | Bounded **CPU** 18.78 / 12.72 s | CPU 24.54 s; both exports match its bytes | Pass; minimum available RAM 3.608 GB |
| LR AVIF · 5304×7952 · 42.2 MP | 3.591 GB | 26.57 / 19.87 s | Later request safely refused | CPU 35.15 s; exact file bytes | **Scoped:** HDR, SDR and Proof succeed, but system availability reaches 1.212 GB; sustained-session reserve check fails |
| Panorama · 16000×12000 · 192 MP | No native run | — | — | — | Native source preflight refuses; no successful ordinary/native export claimed |

Evidence: `codebase/output/review/jpegxl-high-fidelity/app-native-4000000000-*.json`.
The 42.2 MP peaks by stage are HDR 2.544 GB, full Proof 3.144 GB, SDR 3.570 GB;
import owns the 3.591 GB maximum. A 6 GB cap does not create system headroom.
The separate header-only 6 GB refusal and cache/swap conditions are in the
memory/default section below. No tested photo is shown to require only 6 GB.

The standalone CPU helper uses the loader's decoded source; Electron resolves
the explicit interpretation gate via Rec.2020/PQ for AVIF or sRGB for JPEG.
For the LR AVIF those routes produce different HDR sources: helper lossless
HDR is 110.17 MB, Electron HDR 72.01 MB. **Size ratios below use the same helper
source/render for each pair; they never mix the two interpretations.** This is
not an assertion of source interpretation agreement. SDR LR is 64.30 MB in both.

| Same-source native CPU input / lane | Lossless effort-3 size | Ordinary Q95 size | Ratio | Own-source mean / P99.9 |
| --- | ---: | ---: | ---: | --- |
| 10.7 MP · HDR | 18,779,678 B | 4,704,145 B | 3.99× | HDR ΔE ITP 0.0841 / 0.1837 |
| 10.7 MP · SDR | 9,544,640 B | 4,690,221 B | 2.04× | SDR ΔE00 0.2095 / 0.7751 |
| 29.8 MP · HDR | 57,406,105 B | 12,248,349 B | 4.69× | 0.0778 / 0.1793 |
| 29.8 MP · SDR | 38,822,620 B | 14,078,481 B | 2.76× | 0.000004 / 0.000018 |
| 42.2 MP · HDR | 110,173,101 B | 25,095,468 B | 4.39× | 0.0916 / 0.2141 |
| 42.2 MP · SDR | 64,296,622 B | 28,325,669 B | 2.27× | 0.2051 / 0.7273 |

All six high-fidelity helper cases pass the unchanged mean <1 / P99.9 ≤3,
exact finished ceiling and encoded +1% allowance. Ordinary codec fidelity is
report-only, not a new gate. At 10.7 MP, effort 3 costs **11.0% HDR / 7.8% SDR**
versus the old effort-7 lossless files; quantized samples are unchanged.
Standalone high-fidelity waits are HDR/SDR 5.27/6.77 s, 16.38/12.61 s,
23.76/21.36 s for these three sizes. Native encode alone is 1.40/1.19 s,
4.34/3.51 s and 6.30/6.54 s; validation/render/capture account for the rest.
The ordinary 42.2 MP Q95 helper takes HDR 62.40 s / SDR 19.47 s after bounded
preparation and ceiling decoding; its own-source analysis is not timed in those
waits. Compressed payloads remain byte buffers in the existing API.

Where RAM went: whole-frame CPU intermediates dominated generated SDR. The
existing exact CPU strip renderer removes them for eligible native grades;
spatial/unsupported graphs keep conservative admission. Chunked libjxl input
removes the full quantized frame for integer lossless, and 128-row preparation
bounds conversion scratch for ordinary JXL too. Scanline sample/ceiling checks
avoid full decoded float images; Proof converts its unique CPU SDR output in
place. 10.7 MP high-fidelity worker render/encode peaks fall from HDR 1.913 /
SDR 4.435 GB to 0.432 / 0.382 GB. At 42.2 MP, ordinary Q95 HDR worker peak
falls from the interrupted 4.949 GB run to 2.344 GB; final SDR worker peak,
including high-fidelity and Q95, is 2.040 GB. Worker peaks exclude Electron.

Evidence in the same folder: `native-bounded.json` (includes the interrupted
pre-fix ordinary comparison), `native-sdr-bounded-final.json`, and
`native-q95-hdr-42.json`. Eight focused export/Proof drivers pass in the bounded
JXL follow-up, followed by the native 4 GB checks above; the final 4 GB Library
and Settings checks pass below. The file-picker locator still exists: baseline
passes alone, and waiting for initial browse completion closes a typed-path
initialization race; patched driver passes all four outputs. This is not a
concurrent-GPU experiment. Broader unrun matrices are listed in Export/Proof.
Windows/packaged, 60 MP, native spatial graphs and sustained 42.2 MP acceptance
remain open. No tolerance, encoded allowance or physical reserve changed.

## November 16: approved 4 GB minimum/default (MacBook Neo)

Steve's November 16 decision makes 4 GB the minimum/default on macOS, Windows
and Linux, explicitly including 8 GB machines. The adjustable maximum and
physical reserve stay unchanged. MacBook Neo / A18 Pro / 8 GiB, 1408×794,
plain Electron, shared GPU lock; frozen v1 fixture and default 90-second viewport
check. Revision `95a2a8f5`; this is not a whole-folder survey or a speed claim.

| Check | Result | Evidence / scope |
| --- | --- | --- |
| Default Library viewport | Pass: 9/9 requested pictured, first at 0.8 s | `codebase/output/quick-library-check/memory-4gb-minimum/report.json`; 24 unvisited photos excluded from scope |
| Whole-app memory | 3.220 GB peak; 0.799 GB settled | No app violation; minimum system availability 4.209 GB, no reserve breach; independent 250 ms census |
| Responsiveness | Longest redraw gap 50 ms; main-thread delay 76 ms | Zero redraw gaps >100 ms; existing 250 ms limit unchanged |
| Settings | Lower saved preference clamps to 4 GB; API rejects below 4 GB; Use default and 4.0 GB minimum/default display pass | Locked `tests/theme-settings.js`, all three themes |
| 6 GB setting, headroom analysis only | Leaves 2.59 GB of this Mac's 8.59 GB for macOS/other apps, versus 4.59 GB at 4 GB; variable cache shares become 2.279× the 4 GB sizes | No 6 GB workload/swap experiment. End-of-session pressure normal (1); existing swap about 1.54 GiB. `codebase/output/review/jpegxl-high-fidelity/memory-setting-headroom.json` |
| 192 MP at a 6 GB setting | Header-only refusal: import work 4.950 GB, safely available 3.780 GB after unchanged 2 GiB native reserve | `panorama-6gb-preflight.json` in the same evidence folder. No native pixels allocated, no successful export claimed |

The larger minimum restores existing 4 GB retained-cache shares; derived RAW
lanes on this Mac rise 1→2 and retained GPU pictures 2→10. Foreground priority,
12-RAW-file count, scheduler concurrency policy and GPU budget are unchanged.
Full cache numbers and platform defaults (16/32/64 GB: 4 GB) are in the memory
module. Fast Node 1,091 pass / one skip; desktop preferences 4 pass; memory/RAW/
reduced group 75 pass. Final full Python: 3,893 pass / 144 skip / one xpass; two old-minimum
expectations were updated as intended. Subsequent refusal-message/guard
follow-up: 169 affected tests pass / 16 skip.

## November 16: safe-link Film slider baseline on MacBook Neo

| Action | Existing guard | Observation | Conditions / evidence |
| --- | --- | --- | --- |
| Independent SDR Exposure with Film on, control input to exact current SDR picture | Exploratory ±10% timing noise; no new budget | Median 104.9→82.7 ms; samples 86.5–138.9→58.4–129.8. Wide overlap; no stable general speedup established. | Neo A18 Pro / 8 GB, actual viewport 1408×794 / DPR 2, same generated 24.064 MP repeated HDR scene, warmed Fit processing 1290px, Portra 400 50%, grain/halation off, four normal input/change actions plus two animation frames. Before restores only the former eager WGSL pre-Film branch; after selects only the active branch. Shared GPU lock, no concurrent own CPU suite. Revision `7a3f28c1` plus the measured branch/UI work; `codebase/output/performance/safe-link/controlled-{before,after}.json`. |
| Linked HDR Exposure change to exact current SDR picture, Film on | Same ±10% noise; link stays active | Median 66.6→65.3 ms; samples 63.7–81.8→64.3–85.7. Normal timing noise; linked speed essentially unchanged. | Same Neo/source/window/Film/Fit and controlled before/after; HDR Exposure handler while viewing SDR. Full action-to-current-picture clock, no per-stage subtraction. This does not reproduce Steve's original slow real photo or native 100% editing. |
| Earlier Print Exposure diagnostic | Required Mac window | Excluded from comparison: old sweep forced viewport 2560×796 despite the 1408×794 launch setting. HDR 139–548 / SDR 680–2560 ms are diagnostic-only. | Same Neo, existing 24 MP TIFF, frozen independent baseline `80cf7ccc`; `before.json`. Replaced by the machine-sized controlled comparison above; no gain claim from this run. |
| Fast qualification, complete suites | Existing expectations; no speed target | Node 1,091 pass / one skip, 14.66 s; Python 3,875 pass / 144 skips / one xpass, 235.24 s | Neo / 8 GB, shared checkout while JPEG XL worker continued separately; no own GPU overlap. Final numerical/history changes covered; `output/safe-link-node-last.log`, `output/safe-link-python-last.log`. Suite runtime, not product latency. |
| Default Library viewport quick check | 90s, unchanged memory/reserve/coverage guards | 9/9 requested pictured, no errors; tree peak 3.03 GB; harness 93.62 s | Neo / 1408×794 / shared GPU lock, frozen v1, fresh plain Electron; `output/quick-library-check/safe-linked-sdr/report.json`. Viewport-only check; no full-library speed claim. |

## November 16: equal-input Film research on MacBook Neo

| Action | Existing guard | Observation | Conditions / evidence |
| --- | --- | --- | --- |
| Option-B Film-on slider, input to current picture on screen | Must measure the whole wait on this Mac; no new speed budget set | **Not measured before/after.** Implementation stopped at tail acceptance; no linked renderer or speed improvement is shipped. The paired CPU timings below are not whole-slider latency. | November 16, linked-SDR tail checkpoint (`60239f7a`); no app/GPU performance run or new optimisation. Tail results: `reports/film-look-equal-input-trial-2026-11-16.md`, section 9. |
| Paired CPU HDR + SDR renders, existing separate Film vs shared scene Film | Exploratory ±10% timing noise; not a shipping speed budget | Film on: median 259.2–458.1 ms before, 167.8–254.6 ms shared; paired reduction 34.6–44.4%. Film off 68.0→52.0 ms. Some three-sample spreads exceed ±10%; not a stable per-stock ranking or whole-wait claim. | Neo A18 Pro / 8 GB, threads=2, DSC00264 498×333 proxy, 3 warmed alternating-order samples, frozen backend `ab0645be`; grain/halation off. `output/review/film-equal-input-trial-2026-11-16/cpu-pair-timing.json`. Source decode, Match fit, UI and encode excluded. |
| CPU SDR alone and shared output tail | Same exploratory conditions; no new GPU route justified | Film-on standalone medians 115.6–152.4 ms old, 122.3–168.8 ms trial; already-shared output tail 20.8–29.9 ms. Different sweeps have different thermal/noise conditions; do not subtract these from the separate paired run. | Same Neo/proxy/backend/threads, 3 warmed samples. `cpu-timing.json` and the full per-stock table in `reports/film-look-equal-input-trial-2026-11-16.md`. No native-size extrapolation. |
| GPU equal-input prototype | One locked GPU attempt, then CPU fallback | No timing/parity: research WGSL compilation failed (`common` reserved). Variable corrected, syntax checked, not rerun. No driver-fault or GPU speed claim. | Neo / 1408×794; own Electron through shared lock, Steve's app left open. `output/review/film-equal-input-trial-2026-11-16/gpu.log`. |

## November 16: exact-ceiling scoped validation on MacBook Neo

| Action | Existing guard | Observation | Conditions / evidence |
| --- | --- | --- | --- |
| 1600px real-photo HDR export request to completed response | Exact decoded ceiling; no new timing gate | GPU 5.785–7.708 s; CPU 5.256–9.445 s across Ultra HDR/AVIF/JXL; all export/reduced/full Proof targets pass. No before/after speed claim. | Neo A18 Pro / 8 GB / 1408×794, shared lock, default bounded DSC00264 fixture, sharpening off; `0a524303` during shared-checkout work. `output/ceiling-followup/delivery.json`. Encoder correction/validation included, source setup and Proof time excluded from these export waits. |
| Library viewport quick check | Default 90 s, existing memory/reserve/drawing guards | First picture .5 s; run 93.115 s including harness; nine of 33 eligible pictured, no errors; independent peak 2.973 GB. Viewport only. | Same Neo/window/lock, frozen v1, fresh plain Electron; no concurrent own fast suite. `output/quick-library-check/exact-highlight-ceiling/report.json`, shared-checkout HEAD `cdb30ac5`. |
| Full Python fast validation | Existing test expectations; no new timing gate | 266.19 s; 3,800 pass, two obsolete 1% allowance pins fail; final focused 287 pass after tightening pins to exact 1000 nits | Same Neo, no overlapping own Electron run; `850f2e45` plus concurrent UI edits. Not a product speed measurement. `output/review/n4-local-match/exact-python-fast.log`; final focused 9.88 s. |

## November 16: picker, help and select UI smoke (MacBook Neo)

| Action | Existing guard | Observation | Conditions / evidence |
| --- | --- | --- | --- |
| Library viewport quick check | Default 90 s; unchanged whole-machine 2 GB reserve | All 9 requested pictures drawn, first 0.5 s, no photo errors or drawing-gap failure; **failed system reserve** (available 1.48 GB at external tree peak 3.10 GB). | Neo A18 Pro / 8 GB / 1408×794, plain Electron through the shared GPU lock, frozen v1, Steve's app kept open; `850f2e45`. Diagnostic smoke only, no speed comparison or limit change. `codebase/output/quick-library-check/picker-help-selects/report.json`. No repeat to chase this unrelated memory guard. |

## November 16: menu/shortcut validation on MacBook Neo

| Action | Existing guard | Observation | Conditions / evidence |
| --- | --- | --- | --- |
| Library viewport quick check | Default 90 s, 250 ms drawing-gap ceiling, existing app memory ceiling/reserve | All 9 expected pictures; first 0.5 s; no coverage or memory errors; peak 2.976 GB; run 93.183 s. **Failed drawing-gap guard:** one 367 ms frame gap; longest main-thread block 140 ms. Needs Steve's responsiveness check before a repeat; no relaxed guard. | Neo A18 Pro / 8 GB / 1408×794, fresh plain Electron, frozen v1, shared GPU lock; `11d8675f` during concurrent shared-checkout work. `output/quick-library-check/menu-shortcuts/report.json`. Not a speed comparison. |

## November 16: N3a validation on MacBook Neo

| Action | Existing guard | Observation | Conditions / evidence |
| --- | --- | --- | --- |
| Library viewport, first picture / coverage | Default 90 s, system reserve and existing app memory ceiling | Isolated pass: first .3 s; all 9 requested pictures; no errors. Initial concurrent fast/research CPU run hit reserve and pictured 7/9; repeated once after that load ended. | Neo A18 Pro / 8 GB / 1408×794; plain Electron under shared GPU lock; frozen v1 unchanged. `output/quick-library-check/n3a-isolated/report.json`; viewport check only, not whole-folder survey. |
| CPU Match materialization, decoded research RAWs | Existing body/colour, exposure-room and editable-recipe gates; no new timing gate | Accepted-case ranges: pre-N3a .688–3.262 s, final .656–3.057 s; discarded tail-search prototype 1.626–14.028 s. No speed claim. | Same Neo, identical <=512-edge arrays of five requested RAWs, four Film cases, variable CPU validation load; decode/UI wait excluded so not whole-wait speed qualification. `output/review/n3a-match-2026-11-16/{5bc997f3,final,n3a}/raw_states.json`. The prototype is not installed. |

## November 15–16: N1 validation on MacBook Neo

| Action | Existing guard | Observation | Conditions / evidence |
| --- | --- | --- | --- |
| Library viewport quick check, first picture / run | Default 90 s, existing 4 GB setting and system reserve; viewport coverage | Isolated pass: first 0.4 s, 9/9 requested pictures, external tree peak 3.053 GB, 92.513 s including launch. Initial concurrent-CPU run first 0.5 s / 9/9 but system-reserve failure. | Neo A18 Pro / 8 GB / 1408x794, fresh plain Electron, frozen v1, venv shared GPU lock; `9c2232d3` + N1 follow-up. Not a speed comparison or whole-folder survey. `output/quick-library-check/n1-isolated/report.json` and `n1-final/report.json`. |
| CPU Match materialization, reduced research RAWs | Existing Match colour/luma/editability gates; no new timing gate | Accepted-case range before 1.249–5.980 s, after 1.019–6.043 s; refusals excluded from this range | Same Neo; five retained <=512px source arrays, Film off / Portra 400 50%, 2875c6a5 before vs N1 follow-up after. Research CPU work, source already decoded, under varying validation load; not UI whole-wait timing or a speedup claim. `output/review/n1-highlight-compression/raw-{before,after}/raw_states.json`; raw logs include refusals. |
| Four-mode delivery correctness driver | Existing perceptual/ceiling/Proof gates; no new time limit | Final invocations 5.671–6.284 s including launch, one at a time | Same Neo/window/lock, 192px synthetic hue input →128px with standard sharpening; Fixed cap / Peak Fit / Soft Ceiling / Clip, GPU and CPU export/Proof. Driver runtime, not user export latency. `output/review/n1-highlight-compression/gpu-finishing-final.json`. |

## November 15: H1 HSL investigation diagnostic (MacBook Neo)

| Action | Existing rule | Observed before H1 fixes | Conditions / evidence |
| --- | --- | --- | --- |
| Global HSL Show selection, request to decoded/drawn overlay | Existing warm <1 s goal; no tolerance changed | HDR Fit 0.380–1.659 s, 100% 0.048–0.128 s; SDR Fit 1.090–1.289 s, 100% 0.781–1.223 s. SDR does not consistently meet the existing warm goal. | November 15, Neo A18 Pro / 8 GB / 1408×794 / DPR 2, exclusive shared GPU lock, fresh Electron profile, shared DSC00264.ARW, plain grade; `40c939b2` checkout with concurrent W2 work. Five toggles per lane/zoom, including initial preparation and final Feather edit. Correctness diagnostic, not a paired performance comparison or a new speed qualification. `codebase/output/performance/hsl-h1/before.json`; picker/control scoping passed all four combinations. H1 changes request ordering/cancellation only; no speedup claim. |

## November 15: W2 ready Grade thumbnail return (MacBook Neo)

| Action | Target | Before → after / latest | Conditions / evidence |
| --- | --- | --- | --- |
| Return as soon as current edited 640px thumbnail is ready, action to shown picture | Existing 500ms clean-handoff goal; do not wait for other lane/screens | Committed-frontend diagnostic before 153–295 ms; after 161–404 ms (no isolated speedup). Native after 101–137 ms, current-revision confirmation 102–103 ms, final format-first 100–224 ms | Neo A18 Pro / 8 GB / 1408×794, shared lock, reusable DSC04375/DSC00264 copies, existing 4 GB setting, tiled Grade Fit, both photos. Native `desktop/library-grade-picture-check.cjs` checks changed Grid/filmstrip/stored-screen pixels; last mode explicitly flushes/saves and matches the new revision before immediate return. Committed `97078dba` frontend comparison served without altering checkout, through more intrusive Electron/Playwright instrumentation. Do not compare its absolute whole waits with plain native results. `codebase/output/quick-library-check/w2-p2-{final,current,format-first}/report.json`, `output/w2-p2-{before-ready,after-ready}/result.json`. |
| Saved-grade availability to edited picture, including capture and publication | ≤500 ms, unchanged; **not consistently qualified** | Intrusive before 6.12–8.06 s / after 1.41–4.70 s, noise-dominated. Native initial after 396–444 ms; explicit current save before format-first 542/603 ms; final 403/696 ms. Final capture 93/124 ms, store 219/324 ms | Same native conditions. Concurrent agents; native initial load 3.76–5.81, explicit-current 3.26–4.52, final 2.33–4.36. No further rerun to chase the spread. Generic quick drawing-gap qualification is invalid because this special diagnostic returns no animation probe; it does not show the app hid. One initial after run fails the unchanged physical reserve gate (peak 3.76 GB); later current/final memory gates pass at 3.45/3.72 GB. No memory waiver or relaxed timing. Commit containing this note. |

## November 15: W2 Library Denoise redraw (MacBook Neo)

| Action | Rule | Before → after | Conditions / evidence |
| --- | --- | --- | --- |
| Warm unchanged 640px Library Denoise draw, whole request to completed GPU draw | Exact setup identity and identical repeat pixels; existing 5% timing noise rule, no speed gate | Before setup replacement 28.8 / 37.2 ms; reuse 12.4 / 50.2 ms. Control-only draw 69.3 / 71.5 ms | Neo A18 Pro / 8 GB / 1408×794, shared GPU lock, published generated noisy 1500×1000 TIFF, same-process warm comparison by toggling the production reuse flag. Both runs prove same selector/scratch, exact unchanged pixels and changed control output; final also resets through another finishing transport key, retaining scratch but retiring resolved pixels. Concurrent agents; final fast Python suite overlaps the short draw. Timing spread is noise-dominated and not a felt-speedup claim. `codebase/output/w2-denoise/library-redraw.json`, `w2-p4-{library-final,exact-source}.log`. Existing Grade parity readback fails; tile-cache stalls at 2° geometry and is stopped after about nine minutes (`w2-p4-tile-state.json`). All limits unchanged. Commit containing this note. |

## November 15: W2 Grade opening priority (MacBook Neo)

| Action | Existing target | Before → after | Conditions / evidence |
| --- | --- | --- | --- |
| Same full RAW to first Grade picture, idle / while real paste prepares another RAW | Paste contention ≤max(250 ms, 10% of idle); full wait measured, no segment excluded | Before 8.170 / 7.932 s; initial busier after 8.810 / 8.971 s (+161 ms); final subscribed-window after 8.433 / 7.323 s (no added wait). Pass | Neo A18 Pro / 8 GB / 1408×794, shared lock, fresh Electron/backend per pair, existing 4 GB test setting and unchanged gates. DSC04375.ARW 7952×5304 redeveloped on every import; real IMG_0790.CR2 paste starts 150 ms before Grade. OS cache not flushed; later GPU pipelines warm. Before load 3.95–4.67; busier after 2.89–4.07 with fast Python/concurrent agents; final 3.30–4.14. Not a RAW speedup comparison. Final channel observation starts pause 22–24 ms after request and resumes 16–20 ms after first presentation; cached-only window receives both. Native/safe-point release wait before 194 ms, busier after 286 ms, final 227 ms; these are release waits, not isolated native-decode timings, and none is subtracted. `codebase/output/w2-p3-{before-qualified,after,qualified-final}.json`. Commit containing this note. |

## November 15: W2 RAW/Lensfun stages (MacBook Neo)

| Action / stage | Comparison rule | Measured result | Conditions / evidence |
| --- | --- | --- | --- |
| Full RAW open, action to first picture / exact picture plus scopes | Existing 5% ordinary timing noise; diagnostic, no RAW speedup claimed | Before first 7.93–8.17 s / exact 8.28–8.75 s; final first 7.32–8.43 s / exact 7.64–9.00 s | November 15, MacBook Neo A18 Pro / 8 GB, 1408×794, shared GPU lock, fresh Electron/backend per pair, unchanged selected 4 GB app ceiling and memory gates. Each import re-develops full DSC04375.ARW (7952×5304); second row is a new full import during real IMG_0790.CR2 paste preparation. OS caches are not flushed; second-row GPU pipelines are warm. Concurrent agents: before load 3.95–4.67; final load 3.30–4.14. Conditions differ; variation is noise-dominated for RAW speed comparison. `codebase/output/w2-p3-before-qualified.json`, `w2-p3-qualified-final.json`. Instrumentation unchanged between comparisons. |
| Full RAW decode/development; Lensfun coordinates; vignette call; remap; profile/modifier; first/exact presentation after backend ready | Measure and report only; no rewrite | Final 2.61–2.78 s; 0.449–0.518 s; <0.001 s; 2.27–2.34 s; 0–0.080 s; first 0.110–0.964 s / exact+scopes 0.426–1.531 s | Same final pair, auto unique Sony ILCE-7RM3 / Tamron E 35mm F2.8 F053. This profile has no calibrated vignetting: the near-zero call is not a calibrated-vignette benchmark. Before decode 2.66–2.73 s, coordinates 0.426–0.467 s, remap 2.42–2.71 s; unchanged math. **No-go for now**: coordinates plus remap are only about 32–36% of the whole final wait even if removed entirely; exact strip fusion can save less. Memory benefit and other calibrated lenses remain unmeasured. No pre-lens cache, sampled GPU handoff or implementation rewrite. Commit containing this note. |

## November 15: W7 tooltip wait (MacBook Neo)

| Action | Target / tolerance | Result | Conditions / revision |
| --- | --- | --- | --- |
| Hover to shared tooltip | About 2.5 s; 2.4–2.9 s allows timer/frame scheduling; hidden at 2.2 s | 2.502–2.504 s; passes | November 15, MacBook Neo A18 Pro / 8 GB, real Electron through shared GPU lock. Main 1408×794; iframe 1408×750; native Library pop-out 1408×796; Settings dialog top layer. Keyboard focus also waits; click/Escape dismiss immediately. `codebase/output/review/w7-interface/checks.json`; code in `66d744cf`, `68e0882f` and the commit containing this note. Every neighbour waits; no speed comparison is claimed. |

## November 15: W2 paste feedback (MacBook Neo)

| Action | Target | Before → after | Conditions / evidence |
| --- | --- | --- | --- |
| Confirm Paste to old pixels hidden and preparation feedback painted | About 100 ms | Old pixels 214–410 ms, no preparation message → both 10–12 ms (final rerun) | MacBook Neo A18 Pro / 8 GB, 1408×794 points, shared GPU lock, real Electron, deterministic PNG targets including a virtual copy. Same driver serves `97078dba` frontend for before without altering checkout; query-suffixed asset interception was corrected before the retained baseline. Confirmation-event to next qualifying animation frame; full preparation/transaction/redraw/Undo still checked. Concurrent agents; before one-minute load 4.21, after 2.65. Load differs, so no precise speedup ratio is claimed. `codebase/output/library-grade-paste/{before,after}.json`, `output/w2-p1-{before,final}.log`. Commit containing this note. |

## November 15: W6 photo context menu (MacBook Neo)

| Action | Target / comparison tolerance | Result | Conditions / revision |
| --- | --- | --- | --- |
| Right-click photo to first visible menu frame | ≤100 ms; differences within 20 ms or 20% (whichever is larger) are ordinary event/frame scheduling noise | Before 15.9–40.9 ms (median 26.6); after 2.4–13.8 ms (median 8.6); passes | November 15, MacBook Neo A18 Pro / 8 GB, 1408×794 points, shared GPU lock, disposable real Electron, six curated SDR photos, five actual right-clicks per version. Before serves frontend files from `7d745d28` without altering the checkout; after is the commit containing this note. Concurrent W1 backend edits are shared, so this is a diagnostic frontend comparison, not an isolated backend benchmark. Browser-clock contextmenu event to next menu-visible animation frame; excludes Playwright polling. `codebase/output/review/w6-interface/{before,after}.json`. A held-response check independently proves ordinary commands open while Revert waits and a late answer cannot reopen a closed menu. |

November 15, collapse-button alignment (commit containing this note): Windows PC, 2560x1440, frozen mixed-v1 fixture, shared GPU lock, plain Electron; Python fast checks running concurrently. First/ten pictures 2.3/2.9 s; all 30 visited viewport pictures drawn, no errors or memory violation. Diagnostic smoke only, not an isolated speed comparison. Report: `codebase/output/quick-library-check/collapse-buttons/report.json`.

## November 15: Detail highlight fix validation (Windows PC)

The default frozen-v1 Library viewport smoke did not finish observation before
its unchanged 130-second harness deadline. Windows PC, 2560x1440, shared GPU
lock, this commit (parent `620ad023`), disposable plain-Electron profile;
`codebase/output/quick-library-check/detail-highlights/report.json`. This is a
failed smoke check, not an action-latency baseline. No timing budget changed.

## November 15: Pin-folder command feedback (Windows PC)

| Action | Target | Result | Conditions / revision |
| --- | --- | --- | --- |
| Pin folder / Unpin folder, through list feedback | <1 s | Pin 0.015 s; Unpin 0.076 s | November 15, Windows PC, 2560x1440, isolated Electron folder-controls check under shared GPU lock; this commit, parent `6b92f6da`. Disposable one-photo folder, startup/background work enabled. Pin starts at API request, ends at next folder-list animation frame using returned pins; Unpin starts before confirmation click, ends after list removal and status. Steve's running app untouched. |
| Pin / Unpin / unpin impact, request response with upkeep blocked | <1 s | 0.037 / 0.003 / 0.123 s | November 15, Windows PC, same revision; FastAPI TestClient, synthetic 140,000-file SQLite Library, background worker held at upkeep gate, no picture decode. Confirms requests do not wait for reconciliation; not a large-Library on-screen measurement. Earlier diagnosed real-app Pin wait was about 68 s while full reconciliation ran inside the request. |

## November 26: zoomed Denoise after a straighten

MacBook Neo, A18 Pro, 8 GB, 1408x794-point lock setting. Unpackaged Electron
under the shared GPU lock on the November 26 geometry-map fix. Times include
launch and shutdown. These are driver checks, not Grade response benchmarks.

| Check | Result | Conditions |
| --- | --- | --- |
| Normal zoomed Denoise | 4/5 passed in 23.26–33.66 s | One run stopped in 19.35 s because the deliberately requested whole-frame parity reference was refused at 0.00 GiB of safe headroom, before the straighten. |
| Whole-frame reference admission recheck | 5/5 passed in 21.42-25.02 s | Unchanged driver and limits, with a temporary admission trace. Normal macOS pressure, 0.64-2.80 GiB safely available across 7968px native-stream requests; 288 MiB required. Every reference matched the region to zero levels. |
| Zoom after straighten, with memory contention | Passed in 36.88 s | 900 MiB competing allocation. The 7968px map returned 200 while a full preview required 3.41 GiB and only 3.12 GiB was safely available. |
| Zoom after straighten, display asleep | Passed in 29.63 s | Display asleep before launch and at exit. The map returned 200 with 2.64 GiB safely available versus 3.41 GiB required by a full preview. The full source stream still refused with 507, and the tiled picture succeeded. |

All passes kept bypass exact and the visible patch matched the whole-frame
reference exactly. A forced settle timeout named the blocked zoom refinement
timer and exited without waiting for the release runner.

Earlier failures occurred at the forced whole-frame reference, not the
region render. At three refusals macOS reported warning pressure and the
Mach reader measured 0.98-1.29 GiB available. Adjacent `vm_stat` samples
independently gave 0.76-1.21 GiB. This leaves zero above the unchanged 2 GiB
reserve. The native stream borrows the resident pixels and charges only the
existing fixed overhead and two encoding strip copies. The check does not
subtract app reservations or charge the resident image again. No memory
accounting or limit changed.

Proposed driver change if the reference keeps flaking: capture the regional
result and finish its bypass and straighten checks in the first Electron
session. Replay the same source, grade and viewport in a fresh session for
the whole-frame reference, before warming the region caches. Keep the
same-size capture and one-level comparison, and still prove that the tiled
pass never fetched the whole source.

## November 26: CPU DNG correction on the minimum Mac

MacBook Neo, A18 Pro, 8 GB, 1408×794 points. Shared GPU lock for every run.
Before uses the November 25 app baseline at `0f64b37f` and the identical
November 25 opcode implementation (`367b37d1`) for the standalone phase probe.
After is this change on the November 26 checkout. Each successful app pair
uses a fresh unpackaged Electron profile and the unchanged
`library-dng-warp.js --sample` driver with the two original RAWs linked into
disposable folders. One observation per photo per route, not a percentile or
a guarantee under memory pressure. The existing 10% diagnostic timing band
is not an extension of Steve's 15 s target.

| Library folder open → developed DNG thumbnail | CPU before → after | GPU before → after | CPU after, first decode |
| --- | ---: | ---: | ---: |
| DJI_0071-2, 48 MP | 59.06 → 13.87 s | 4.68 → 4.57 s | 11.90 s |
| Leica X2, 16 MP | 48.81 → 3.93 s | 2.00 → 1.62 s | 2.92 s |

The after times above are when the DNG is visible alongside the small PNG,
not when the unrelated PNG first appears. DJI's first app CPU decode spent
2.22 s in LibRaw development and float buffer preparation, 0.50 s in GainMap,
8.73 s in warp and 0.34 s in DNG colour. Leica spent 0.91 s developing,
1.72 s in warp and 0.13 s in DNG colour, with no GainMap. The remaining wait
includes analysis, session setup, reduction and drawing. An earlier DJI
attempt was refused before decoding (1.63 GiB estimated, 1.60 GiB safely
available). The fresh retry passed without changing admission or the RAM cap.

Standalone full-image CPU preparation on the same Mac, one observation per
condition. This isolates decode and corrections, without Electron or the
Library scheduler. Columns are seconds, before → after.

| Photo | LibRaw read and development | GainMap | Warp | DNG colour and crop | ACEScg normalization | Analysis | Loader total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| DJI_0071-2 | 1.91 → 2.01 | 6.17 → 0.44 | 30.21 → 8.94 | 0.36 → 0.40 | 0.74 → 0.74 | 0.75 → 0.75 | 40.42 → 13.70 |
| Leica X2 | 0.89 → 0.81 | — | 8.96 → 1.53 | 0.10 → 0.15 | 0.33 → 0.48 | 0.30 → 0.44 | 10.76 → 3.57 |

DJI's final warp used 37.5 process-CPU seconds in 8.94 s of wall time.
Standalone Python peak RSS was 1,743 → 1,516 MiB for DJI and 895 → 927 MiB
for Leica. Both full-resolution after outputs had the same SHA-256 as the
previous CPU outputs. All eight real-photo HDR/SDR whole-picture and border
comparisons against GPU passed at the existing limits. The 59 synthetic
GPU cases passed with worst absolute error 0.00000510, plus the existing
cancellation, budget and allocation-failure checks.

## November 26: Library DNG Activity during development

MacBook Neo, A18 Pro, 8 GB, 1408×794 points. Two full
`library-dng-warp.js` runs in disposable unpackaged Electron profiles under
the shared GPU lock, on the commit containing this note. These are driver
observations, including any waits, not a new app speed comparison or limit.

| DNG | Browse to both grid tiles (CPU / GPU, s) | Explicit 640 px request (CPU / GPU, s) |
| --- | --- | --- |
| DJI_0071-2 | 16.23–16.46 / 4.89–4.95 | 0.041–0.046 / 0.018–0.024 |
| DxO optical correction only | 0.220–0.248 / 0.194–0.195 | 10.55–13.15 / 3.93–11.46 |
| Leica X2 | 4.14–4.33 / 1.88 | 0.033–0.039 / 0.020–0.021 |

The November 25 release run at `0f64b37f` already showed the DxO separation:
the grid filled in 0.216–0.266 s, but the CPU decode took 8.37 s and GPU input
preparation took 2.55 s. In the November 26 failing run the DxO CPU grid
filled in 0.190 s and its decode took 5.77 s. The corrected driver observed
zero DxO source-running samples at grid fill and 176–992 named samples
during the explicit 640 and 2560 px requests in each route/run. The photo
was named while the matching source actually ran in all six route cases
per run. No app behavior or output tolerance changed.

## November 26: Linear DNG Library memory admission

MacBook Neo, A18 Pro, 8 GB, 1408×794 points, unpackaged Electron under the
shared GPU lock. Default 4.0 GB app ceiling and unchanged OS/GPU reserves.
These are observed waits, not a new time limit.

| DxO optical-correction DNG (42.2 MP) | CPU + GPU reservation on unified memory | Source grant result |
| --- | ---: | --- |
| Merged `2fc09428`, GPU Library preview | 1.181 + 2.092 = 3.273 GB | 664.9 s waiting before refusal, in a roughly 750 s driver run |
| Denoise alone at `3067a98e`, GPU-only sample | 1.181 + 2.092 = 3.273 GB | Stalled after 60.5 s, still waiting when stopped after over four minutes |
| RGB-pass calculation (`2c7cf1e3`) | 1.181 + 1.105 = 2.286 GB | Four grants waited 0–0.518 s. Both full drivers passed in 116.52 and 116.89 s |

The old grant waited on whole-app memory, GPU room and the OS reserve, then
collected and reclaimed memory. When it refused, 1.129 GB already in use plus
the 3.273 GB reservation exceeded the protected turn's 4.4 GB allowance by
2.1 MB. No GPU source decode ran in either failing comparison. Denoise
added 4 bytes per pixel for signed Bayer candidates to a shared estimate,
including this already-demosaiced RGB file. The CPU GainMap/Warp work did
not run on it. The corrected estimate covers the full RGB input, three
planes, the compact highlight mask and one-plane reduction. Its embedded
SDR frame runs after the first frame frees its GPU buffers, not alongside it.

DxO's explicit 640 px GPU development took 3.67–3.78 s. The GPU allocation
peak was 1.035 GB on each grant. The largest measured whole-app increase
during a grant was 1.402 GB. Both runs passed all three DNGs on both routes,
all 59 synthetic geometry cases, and the existing finished-pixel and border
checks. No tolerance, admission limit or output changed.

## November 26: Library signed Bayer detail and Edge colour admission

MacBook Neo, A18 Pro, 8 GB, 1408×794 points, unpackaged Electron under the
shared GPU lock. Default 4.0 GB app ceiling, 2 GiB shared GPU budget and
93.3 MB reserved for drawing.

| 42.56 MP Bayer source | GPU reservation before | Corrected GPU reservation |
| --- | ---: | ---: |
| Ordinary native detail | 2.110 GB | 1.429 GB |
| Edge colour without saved repairs | 2.110 GB | 1.940 GB |

At merged `74286a54`, the old estimate plus draw room exceeded the shared
GPU cap by 55.8 MB before any other GPU work. The whole-app estimate was
2.405 GB including the CPU decode. Stage C, GPU RAW Single and Live Native
timed out at their 90, 120 and 180-second waits respectively. Temporary
Recovery reached its 300-second runner deadline before the forced invalid
pixels could exercise the CPU fallback.

Denoise alone at `3067a98e` reproduced the Stage C and Live Native
timeouts. Temporary Recovery had the same ungranted GPU reservation after
60.3 s and was stopped once diagnosed. GPU RAW Single on that branch
stopped earlier, at a separate native crop parity assertion before Single
zoom. The merged reference run passed those pixel comparisons.

The first two native checks were rerun after `c3de03d6` and `ab71e60f`, on
the same Mac with a fresh Electron profile each time. Elapsed times cover
Electron launch to driver completion and exclude waiting for the GPU lock.

| Driver | Passes | Elapsed | What finished |
| --- | ---: | ---: | --- |
| Stage C | 2/2 | 51.0–71.3 s | 100% RAW zoom and pan, then both DNG variants. The source files were unchanged. |
| Live Native | 2/2 | 40.1–46.1 s | Fit remained visible until native detail arrived, and later zooms reused the scene. PNG and RAW drawing used 217 MB and 410 MB, below their working budgets. |

### CPU recovery after GPU Edge colour rejection

Once GPU admission was restored, Temporary Recovery exposed a separate CPU
deadline on the 42.56 MP Sony RAW. Under concurrent test load the ordinary
decoder used 8.1–8.6 s in RAW development alone against an 8.79 s allowance
for work outside reconstruction. The helper restarted after the ordinary
deadline, even though reconstruction itself finished in 13.9–14.5 s, under
its separate 66 s allowance. That run failed after 112.9 s.

RAW transport diagnostics now reduce each channel directly and skip the
exact-65535 count pass when that channel's maximum is below 65535. The same
statistics and pixels are retained. With fresh profiles, Temporary Recovery
passed both faults in both runs (32.0–32.1 s total), leaving no durable error
or outstanding grant. RAW development took 5.4–5.5 s and CPU Edge colour
8.9 s. These observations were under different host load, so they are not a
controlled speed comparison. No decoder, reconstruction or memory limit changed.

### GPU RAW Single memory and pixel comparison

An early recheck got through native zoom and passed all 18 pixel comparisons
but recorded 1.62 GB of OS headroom just after starting the full-size CPU
Grade reference alongside Electron. A separate loaded run also fell below
the reserve before the comparison could start. Neither run counted as a pass.
The driver now checks navigation and memory with Electron open, then closes
it before running the same pixel comparison on the saved pictures.

Both final runs passed all 18 HDR/SDR pixel comparisons and the unchanged
memory and navigation checks. Whole-app peak was 3.18–3.25 GB, settling to
2.06–2.13 GB with no OS reserve violation. Native preparation plus crop took
5.0–5.7 s, prepared-neighbour navigation took 67 ms in each run, and the
complete driver took 158.3–158.6 s. No pixel or memory tolerance changed.

## November 29: Native Retouch publication audit

MacBook Neo A18 Pro, 8 GB, 1408×794 points, DPR 2, AC, unpackaged Electron
under the shared lock. `DSC00636.ARW` (50.09 MP), audit at 100% following
Local, base `fb25f2d6` with the shutdown diagnostic in the working tree.
The two Heals were placed at Fit as the audit driver specifies. The resize
and bypass below were measured at 100%. One diagnostic sample per action,
not a repeatable baseline or a substitute for the established targets.

| Action | Whole wait to current picture | Native copy within backend replay |
| --- | ---: | ---: |
| Apply the new size of one of two Heals | 2.851 s | 0.168 s of 0.806 s |
| Hide one Heal with another still active | 1.106 s | 0.099 s of 0.101 s |

The second seed needed 0.107 s of copying and 0.381 s of solve work. Even
making the copy instantaneous would remove only about 6% and 9% of the two
measured waits. Both actions briefly added about 0.6 GB to whole-app footprint.
Revisit the ownership rewrite if transient memory, rather than wait time,
proves to be the blocker. Evidence: `output/audits/w4/retouch-audit`.

Separate fresh-session check at true 100% (`0d344e86`, same machine and RAW):
both Heals saved. From before the two clicks to acknowledgement and the GPU
fence took 1.35 s and 1.82 s, with 48 ms and 64 ms in the copy. This does not
reproduce the original refusal and does not measure a speedup.
Evidence: `output/audits/w4/retouch-native/results.log`.

## November 26: Grade Retouch spot removal

MacBook Neo A18 Pro, 8 GB, 1408x794 points, unpackaged Electron under the
shared GPU lock. Warm 6000x4000 synthetic photo with twelve saved Inpaint
spots (one 12 px dust repair, eleven 100 px Donor Texture spots). Times
are from clicking Remove to the accepted picture.

| Action | Target | Before, instrumented | After this change |
| --- | --- | --- | --- |
| Delete a saved Inpaint spot at 100% | ≤ 1 s | 0.832–0.975 s | 0.201–0.511 s |
| Delete a saved Inpaint spot at Fit | ≤ 1 s | 0.920–1.419 s | 0.192–0.489 s |

Three removals per view in the pre-fix trace and in each of two final runs.
The old driver also ran a separate retry experiment during setup. The final
driver prepares the same spots in a single transaction at Fit and times only
deletion, requiring the new exact picture. A repeat using the old code and the
final protocol completed the first two 100% removals (0.628 and 0.746 s),
then timed out before reaching Fit.

The pre-fix trace showed zero solves on deletion, 27–119 ms for the native
snapshot copy/composite, 450–815 ms to install it, and a fresh 8.6 MiB Fit
texture upload. The new Fit path transfers 24.5–25 KiB of changed Fit pixels per
removal, in addition to the existing native patch. The earlier partial fix
without retained Fit textures still hit 1.106 s once. The final runs kept all
twelve deletions under budget. No timing, pixel or memory guard was loosened.
Evidence: `output/retouch-nov26-original/trace-summary.json`,
`output/retouch-nov26-isolated/result.json` and
`output/retouch-nov26-isolated-repeat/result.json`.

## November 25: overnight focused release check on the minimum Mac

MacBook Neo A18 Pro, 8 GB, 1408x794 points, unpackaged Electron under the
shared GPU lock, nothing else running. Release check at `0f64b37f`
(`output/release-checks/2026-11-25T15-01-15-425Z-aba82431f3ce8c9999c5`),
re-checks at `321dac3c`. Observations from the drivers' own logs.

| Action | Target | Mac result | Conditions / evidence |
| --- | --- | --- | --- |
| Remove a Retouch spot, action to accepted picture | <= 1 second | Failed: 100% 0.89–1.22 s, Fit 0.97–2.42 s (three runs); best run 100% 0.89–0.90 s, Fit 1.22–1.24 s | `retouch-latency.js`, release run and runner re-check at `321dac3c`. Still over target at Fit. |
| DSC00264.ARW (42 MP Sony) Grade first frame, CPU / GPU | ~10 s whole wait (Steve) | 15.6 / 13.4 s | `edge-colour-raw.js`, one observation each; Library scene 4.7 s. Over Steve's 10-second wish. |
| IMG_3129.CR2 Grade first frame, CPU / GPU | ~10 s | 6.7 / 4.4 s | Same driver; Library scene 3.2 s. |
| DNG on the CPU route, first to finished | — | DJI_0071-2 59.1 s (decode 56.5 s); Leica X2 48.8 s (decode 15.4 s) | `library-dng-warp.js` CPU comparison. GPU route for the same files: 4.7 s and 2.0 s. Only reached when the GPU route falls back. |
| Ultra HDR JPEG export, GPU / CPU | — | 12.0–36.4 / 15.6–45.2 s | `hsl-selection-delivery.js`, eight exports. |
| Library RAW development (grid / native 100%) | — | cold 1.36–1.72 s, reuse 4.5–7.5 ms, native 2.53–2.85 s | `library-gpu-raw-single.js` at `65da0dd0` (Lensfun row fix adds about 9 ms to preparation). Per-RAW app time 0.61–0.91 s in `library-gpu-raw.js`. |
| Library export of 42 MP RAW at the 4 GB default | — | CPU strips (GPU working set 4.03 GB + 1.3 GB start > 4.00 GB ceiling); attempt under ~44 s including launch | `library-export-live-tiles.js`; deliberate since `005c3610`. Native exports above about 27 MP use CPU strips at the default. Awaiting Steve's decision. |

## November 14: focused 0.9.3 release on the minimum Mac

| Action | Existing guard | Mac result | Conditions / evidence |
| --- | --- | --- | --- |
| Remove a Retouch spot, action to accepted picture | <= 1 second | Failed: 1.513–1.773 s at Fit in the fresh release retry | MacBook Neo A18 Pro, 8 GB, 1408x794 points; `1a8e1605`; `output/release-checks/2026-11-14T09-20-34-322Z-2955fd5c575d41a6432e`. Same driver also exceeds 1 second on v0.9.2 on this Mac. PC timings are a separate baseline. |
| Film/Lens 4K to exact Full | Driver's existing 15-minute attempt deadline | Release check: two timeouts; tag: 55.9 s. Memory follow-up: pre-fix quieter run passes in about 55.1 s, fixed run passes in about 55.6 s | November 14, MacBook Neo A18 Pro / 8 GB / 1408x794, A7R00619.exr, parent `6c68faa1` plus this commit. Follow-up times are Electron process creation to driver shutdown, not isolated tier-switch latency. Whole matrix passes unchanged; live same-snapshot diagnostics show old Full admission would refuse some uploads. Load-dependent admission, not a speedup; no deadline or budget changed. `output/mac-memory-regression/{trace,after}-film.log`. |
| Repeated independent GPU export plus full-size Proof | Original 3 / 2 GiB test caps, exact repeats and Proof identity, existing encoded ceiling | Both GPU; 14.975 / 15.039 s per export/Proof/decode pair | November 14, same Mac/window, parent `6c68faa1` plus native-source-stream correction; DSC04375 saved 1000-nit grade, 4000px JPEG. Before: Full host refusal, CPU fallback. `output/gpu-delivery-repeat/result.json`; no CPU timing comparison. |
| Library export, Export page closed / open | Open-page average <= closed + 5% | 35.339 / 33.614 s per photo; passes | November 14, same Mac/window, shared GPU lock, parent `6c68faa1` plus this commit; DSC00264/DSC04375/DSC06615, unchanged full GPU JPEG export settings, one warmup then three closed and three open exports. All GPU, including Sony; live tiles draw. `output/mac-memory-regression/live-tiles.log`. |

The final 90-second default Library viewport smoke at `257c17ae` passes:
first picture 0.3 s, all six requested rows drawn, independent process-tree
peak 2.725 GB, no memory violation or frame-gap failure. Conditions: same
MacBook Neo A18 Pro / 8 GB, 1408x794 points, frozen v1 normal-filter fixture,
plain Electron, no DevTools, shared GPU lock. This is six of 33 folder rows,
not a whole-folder survey and not a speedup comparison. Evidence:
`codebase/output/quick-library-check/release093-final-memory/report.json`.

The memory-admission follow-up in this commit also passes the 90-second
viewport smoke: six of six requested pictures, both DJI DNGs developed,
first picture 0.9 s, peak app footprint 3.063 GB, minimum available 5.068 GB,
longest drawing gap 50 ms. The separate frozen-v1 `--survey --all-files`
run pictures 47/50 (not the earlier 48/50): first/ten/forty 0.4/1.5/39.9 s,
app peak 2.582 GB, minimum available 4.724 GB, no memory violation or
photo-work error. DSC01287.exr, LR-classic-hdr-source-test-1.avif and
pano_192mp.jpg remain unpictured; no full-folder pass is claimed. Same MacBook
Neo / 8 GB / 1408x794, fresh default 4 GB profiles, unchanged reserve,
shared lock, plain Electron. CPU/load: viewport 33.8% / 2.91–3.67; survey
42.1% / 2.40–3.48. External load differs from the allocator comparison;
these are regression/coverage checks, not a new speed comparison. Retained
allocator memory improvement is supported; exact 48-photo coverage is not
reconfirmed. Evidence: `output/quick-library-check/mac-memory-regression/`
and `mac-memory-regression-survey/`.

Other measurements in release logs are diagnostic, not new performance targets.
The release failure inventory and limits on comparison evidence are in
`docs/known-limitations.md` under the focused 0.9.3 Mac release record.

# Performance table

## November 16: renderer-split validation conditions

| Action | Observed time | Conditions |
| --- | --- | --- |
| HSL neutral full-size JPEG export | GPU 12.465 s; CPU 19.873 s | MacBook Neo / A18 Pro / 8 GB / 1408×794; shared GPU lock, IMG_0114.CR2, local-HSL driver, actual finished-pixel capture enabled. CPU codec research overlapped; diagnostic times only, not a speed comparison or baseline. `codebase/output/review/encoding-fidelity-fixes/hsl-selection-delivery.log`; `7089958c`. |

## November 16: N4 local Match SDR (MacBook Neo)

| Action / stage | Observation | Conditions / evidence |
| --- | --- | --- |
| Bounded local fitting only | 0.164–3.111 s across 18 cases; RAW-derived proxies 1.204–3.111 s. Diagnostic, not a whole-action latency acceptance or speedup claim | Neo A18 Pro / 8 GB; CPU real renderer, 256px edge, synthetic plus DSC00264.ARW / IMG_3129.CR2; gradient/brush/hue, Film off/Portra 50%, overlap. Source decode, mask preparation, request and presentation are excluded; some fast validation concurrent. `codebase/output/review/n4-local-match/measurements.json`. |
| Default Library viewport smoke | 90 s passed; 9/9 viewport pictures, no photo/app errors, 50 ms longest drawing gap (250 ms guard), external peak 3.137 GB | Plain Electron 1408×794, shared GPU lock, frozen library-mixed-v1, no new memory setting. Not a whole-folder/Single check or speed comparison; fast suites overlap the tail. `codebase/output/quick-library-check/n4-local-match/report.json`. |

November 15 live hang investigation: **Windows PC**, installed **0.9.3**,
2560x1440 machine setting; normal use of `20261114 Lucas 8 bday`, with bulk
paste preparation and Grade work overlapping. Read-only inspection of
`%APPDATA%/hdr-finisher-desktop/logs/backend.log`; no controlled timing run
or before/after comparison. Checkout inspected: `89e6371a`; installed build
commit not established.

| Action | Observed | Conditions / result |
| --- | --- | --- |
| Open DSC07571.ARW in Grade during bulk paste | First frame 47.7 s; controls 49.1 s | Click 09:05:16 local; CPU paste preparation active. App memory reached 11.67 GB at 09:06:15 against the selected 4 GB ceiling, with no active Library grants reported. Paste preparation was still advancing at 09:12:39; this is overload evidence, not proof of a deadlock. |

November 15 scheduled paste app check, **Windows PC**, unpackaged checkout
working tree leading to `10559a2c` (November 15 preparation plan),
2560x1440, shared GPU lock, disposable profile; Python suite running concurrently.
`library-gpu-raw-paste.js`, DSC06615.ARW: cold full-import preparation **16.822 s**,
three concurrent stored-start reuse requests **0.056 s**; unchanged paste wrote
no sidecar. This is a functional smoke observation, not a speed comparison or a
new timing limit. Result: `codebase/output/library-gpu-raw-paste/1794709619156/result.json`.
The observed incident above has not been remeasured in normal use.

December 6 Windows PC recheck with the grade-only writer fixes (commit
containing this note), development Electron, 2560×1440, shared GPU lock and a
disposable profile: cold DSC06615.ARW preparation **12.679 s**, three concurrent
stored-start reuse requests **0.111 s**. Unchanged paste wrote no sidecar.
Functional smoke only. Result: `codebase/output/library-gpu-raw-paste/1796541128555/result.json`.

## November 14: native allocator release on the minimum Mac

Code: requested merge `82758935` plus this commit's backend allocator policy.
MacBook Neo, Apple A18 Pro, 8 GB unified memory, six cores, 1408x794 points;
shared GPU lock, same v1 fixture, fresh **4 GB app profiles**, unchanged **2 GB
system reserve**, all original budgets/rates/accuracy gates. Electron's allocator
was held at mode 0 in both captures; only backend/helpers changed from mode 0
to `MallocSpaceEfficient=1`. Other agents remained active. CPU is whole-machine
busy percentage; load is the one-minute range. Existing 5% timing tolerance and
250 ms frame-gap limit apply. Coverage, rather than an isolated speed ratio,
is the result: different external load prevents a precise speedup claim.

| Capture | Pictures | First / ten / forty | Peak app / minimum available RAM | Frame gap | Conditions: MacBook Neo CPU / load |
| --- | --- | --- | --- | --- | --- |
| Before allocator, viewport | 6/6 requested, 6/33 folder | 0.4 s / — / — | 4.219 / 1.216 GB | 66 ms | 18.7% / 2.00–3.13; reserve fails |
| After allocator, viewport | 6/6 requested, 6/33 folder | 0.4 s / — / — | 2.674 / 4.209 GB | 67 ms | 20.4% / 1.94–3.44; all smoke gates pass |
| Before allocator, scrolling | 35/50 | 0.5 / 1.0 / absent | 4.772 / 1.013 GB | 51 ms | 35.4% / 2.32–3.58; reserve/settling/coverage fail |
| After allocator, scrolling | 48/50 | 0.5 / 1.0 / 46.6 s | 3.214 / 3.350 GB | <50 ms | 32.3% / 2.78–4.76; all memory gates pass, coverage fails |
| After repeat, busier scrolling | 48/50 | 0.7 / 1.4 / 54.0 s | 3.026 / 1.371 GB | <50 ms | 55.1% / 5.43–7.45; reserve/coverage fail under competing workload |

The unchanged default viewport asks for only six photos at this window and
thumbnail size; the other 27 normal-filter rows are unvisited. Scrolling with
`--survey --all-files` separately requests all 50 physical v1 photos. Times
below are browse/scroll action to each first picture, among pictures produced.
Unpictured jobs remain in denominators. Grant totals include retries and later
work, not just first pictures. UnGranted includes cancelled/waiting/refused
requests; it does not mean decode failure. No per-photo decode failures were
reported in these two captures.

| Type | Before: pictured; seconds | After: pictured; seconds | Grants granted/ungranted; longest wait seconds, before → after |
| --- | --- | --- | --- |
| ARW | 9/12; 0.71–85.67 | 12/12; 0.68–23.05 | 9/6; 49.09 → 12/0; 18.40 |
| AVIF | 2/3; 7.63–38.84 | 2/3; 6.82–7.53 | 2/1; 51.09 → 2/1; 2.95 |
| CR2 | 2/2; 0.59–30.73 | 2/2; 0.35–0.58 | 2/1; 0.71 → 2/0; 0.00 |
| CR3 | 1/1; 30.83–30.83 | 1/1; 0.36–0.36 | 1/1; 0.65 → 1/0; 0.00 |
| DNG | 4/6; 0.97–38.70 | 6/6; 0.95–17.85 | 9/6; 52.32 → 9/1; 10.50 |
| EXR | 0/2; — | 1/2; 24.98–24.98 | 0/3; 51.09 → 1/1; 26.72 |
| HDR | 0/1; — | 1/1; 23.71–23.71 | 0/1; 51.09 → 1/0; 17.48 |
| HEIC | 1/2; 87.38–87.38 | 2/2; 7.37–19.41 | 1/1; 52.31 → 2/0; 13.33 |
| JPEG | 4/5; 0.54–36.58 | 5/5; 0.55–34.92 | 6/2; 52.30 → 6/0; 31.05 |
| JXL | 2/2; 13.26–43.50 | 2/2; 19.93–27.39 | 6/1; 7.30 → 6/0; 3.72 |
| NEF | 2/2; 30.82–31.16 | 2/2; 0.45–0.55 | 2/2; 0.56 → 2/0; 0.00 |
| ORF | 2/2; 30.95–30.96 | 2/2; 0.45–0.51 | 2/2; 0.53 → 2/0; 0.00 |
| PFM | 0/1; — | 1/1; 26.53–26.53 | 0/1; 51.09 → 1/0; 20.29 |
| PNG | 2/3; 6.06–31.56 | 3/3; 0.67–30.52 | 2/3; 51.09 → 3/1; 22.71 |
| RAF | 1/1; 30.52–30.52 | 1/1; 0.28–0.28 | 1/1; 0.75 → 1/0; 0.00 |
| RW2 | 1/1; 31.03–31.03 | 1/1; 0.48–0.48 | 1/1; 0.49 → 1/0; 0.00 |
| TIFF | 2/4; 33.40–33.89 | 4/4; 1.83–22.17 | 2/6; 51.09 → 4/1; 16.89 |

Routes before → after: embedded JPEG **19 → 19**, developed RAW **2 → 4**,
saved grade **1 → 5**, decoded HDR **6 → 13**, decoded SDR **7 → 7**.
Per-photo type, route, action time, full grant lifecycle/bytes/waits/refusals,
and failures are in each capture's `photos.json`; `memory.jsonl` records
machine load and process memory, `report.json` records every failed gate.

Native summaries previously found empty large-allocation regions of about
1.4 GiB backend and 604 MiB helper, partly swapped. In the bounded allocator
probe, mode 0 retained 588 MB after freeing 579 MB; mode 1 returned to 7.5 MB.
Public malloc pressure relief released zero in both cases. MacBook Neo load
endpoints 2.83/2.83; 0.034/0.036 s diagnostic subprocesses, not app timings.
The backend launch now sets Apple's space-efficient allocation mode; child
helpers inherit it. No cache or app memory number changes. Late live backend/
helper charge after the successful survey is approximately 127/71 MB.

Remaining missing photos are `DSC01287.exr` and
`LR-classic-hdr-source-test-1.avif`. EXR's unified source/GPU grant is
2.947 GB (1.336 GB GPU); it waits 26.7 s before scrolling cancels it.
AVIF asks for 3.439 GB (1.330 GB GPU). One AVIF wait snapshot has 4.381 GB
physical headroom before the protected reserve, hence 2.381 GB available
for admission: short **1.058 GB**. A 0.5 GB reserve cut buys at most 0.5 GB
and would not admit it there. Existing CPU estimates are about 1.06 GB EXR /
2.11 GB AVIF, suggesting route work before changing reserve; no CPU-route
qualification is claimed. The attempted admission-triggered CPU fallback was
removed after its 90-second survey produced only 40/50 and breached reserve
(4.216 GB sampled peak; CPU 61.8%, load 5.92–11.19). The heavy external load
prevents attributing that regression solely to the experiment.

Final allocator-only pixel check: `library-rgb-source.js --precision
--picture-only`, MacBook Neo, shared lock, disposable 4 GB profile, 1920-long-
edge photographic input: **14/14 pass**, unchanged mean <1 / p99.9 <=3;
worst mean 0.081594, worst p99.9 0.393557. Harness 24.13 s including fixture
generation; sampled CPU 73.9%, load 4.01–4.90; preparation 0.267–0.889 s is a
diagnostic, not browse latency. Full native/preemption qualification remains
open; its assertions were not relaxed. Final retained code's fast suites:
Node 985 pass/1 skip; Python 3,411 pass/144 skip/one existing xpass.
The rejected CPU fallback was removed byte-for-byte to the tested version.

PC note (no extra run): the 85bba832 first/ten 5.6/7.6 s versus earlier isolated
0.8–1.2 s can plausibly involve the stale visibility snapshot and camera work
waiting behind heavy admission. Both existed in that code and both have fixes
on this branch. The larger PC viewport requests more concurrent pictures.
The supplied PC aggregate log lacks per-photo admission/visibility evidence;
this is a plausible explanation, not a confirmed cause or measured PC fix.
The allocator change applies only on macOS.

Evidence: `codebase/output/quick-library-check/8gb-allocator-{before,after}-survey/`,
`8gb-allocator-{before,after}-viewport/`, `8gb-allocator-repeat-survey/`,
`8gb-allocator-cpu-survey/`; `codebase/output/8gb-allocator-policy.log`,
`8gb-allocator-accuracy.log`, `8gb-allocator-accuracy-load.json`,
`8gb-allocator-{node,python}-tests.log`. Approximately 11 of Steve's additional
15 locked minutes used; no further slow checks started. Six GB usable RAM
supports 48/50 here, but complete mixed-folder acceptance remains open.


## November 14: earlier Library measurements before allocator release

Code: baseline `2a0c70e7`; final production `126a93b1`; focused pixel mode
`f1bd02f1`. **Every row below uses the MacBook Neo, A18 Pro, 8 GB unified RAM,
six cores, 1408x794 points, plain Electron, shared GPU lock, unchanged v1
photos and fresh profiles.** The unchanged smoke selects the existing **4 GB
app setting**, rather than the 2.5 GB startup default; the physical reserve
remains 2 GB. Four other agents were active; no own fast suite overlapped the
qualified captures. CPU is whole-machine busy percentage; load is the OS
one-minute range. Timing tolerance 5%; frame-gap limit 250 ms. No budget,
rate, cache share, processing arithmetic or image tolerance changed.

The ordinary 300-point grid requests six of 33 normal-filter rows. Whole-folder
coverage is measured separately by `--survey --all-files`, using the normal
minimum thumbnail control and scrolling through the same 50 physical photos.
Unvisited rows are recorded separately from missing requested pictures.

| Capture/action | Pictures | Whole action-to-picture timing | Frame gap | Conditions: machine, CPU mean / load range |
| --- | --- | --- | --- | --- |
| Loaded before viewport | 6/6 visited; 6/33 folder | first 2.5 s | 67 ms | MacBook Neo; 54.8% / 13.77–15.79; census stopped after 17.3 s |
| Loaded before survey | 40/50 | first 0.5 s; 40th 79.2 s | 434 ms | MacBook Neo; 34.5% / 3.78–6.82; census stopped after 62.1 s |
| Quieter before viewport | 5/6 visited; 5/33 folder | first 0.8 s; sixth absent at 90 s | 83 ms | MacBook Neo; 33.9% / 4.02–8.11; complete 94.0 s census |
| Quieter before survey | 40/50 | first 0.5 s; 40th 73.3 s | 50 ms | MacBook Neo; 32.8% / 3.52–5.74; complete 92.5 s census |
| Final viewport | 6/6 visited; 6/33 folder | first 0.4 s; all six by 15 s | 200 ms | MacBook Neo; 25.4% / 1.93–2.89; complete 92.4 s census |
| Final survey | 40/50 | first 0.5 s; ten 0.9 s; 40th 55.5 s | 50 ms | MacBook Neo; 33.4% / 2.25–3.40; complete 92.6 s census |
| Large linear DNG alone | 1/1 | 9.5 s to first picture | none >=50 ms | MacBook Neo; 29.7% / 2.42–3.05; 30 s scenario, 33.2 s census; hard link to unchanged v1 source |

The early two censuses ended prematurely and cannot qualify a full run. The
observer now retries a disappearing-child census once, continues observing,
and reports early termination. The quieter repeats are the before comparison;
changing external load prevents an isolated percentage-speed claim.

The final two mixed runs still fail the physical reserve (minimum available
1.057/1.089 GB). Their peaks are 4.229/4.430 GB; the survey also exceeds the
unchanged 4.4 GB absolute allowance by about 30 MB. The loaded before survey
already reached 4.679 GB. These are failures, not minimum-Mac acceptance.
The isolated DNG passes all smoke gates, peaks at 1.445 GB and has at least
5.068 GB available: its mixed-folder failure is admission/retention, not an
inherent inability to display it.

### By type: quieter before → final survey

Times below are browse/scroll action to each first picture, among pictures
that appeared; absent pictures remain in the counts. The grant wait includes
unfinished and cancelled work, not just successful decodes. No broken-photo
decode failures were reported in either survey. Per-photo production paths,
all grants/waits/refusals and failures are in each capture's `photos.json`.

| Type | Pictured before → after | Action to first picture, seconds: before → after | Longest after grant wait |
| --- | --- | --- | --- |
| ARW | 11/12 → 12/12 | 1.00–43.33 → 0.59–26.69 | 22.5 s |
| AVIF | 2/3 → 2/3 | 3.51–10.79 → 7.57–9.12 | 4.3 s |
| CR2 | 2/2 → 2/2 | 0.52–0.72 → 0.39–0.52 | 0.0 s |
| CR3 | 1/1 → 1/1 | 4.07 → 0.43 | 0.0 s |
| DNG | 5/6 → 5/6 | 1.41–25.29 → 0.85–23.92 | 52.0 s |
| EXR | 0/2 → 0/2 | — → — | 26.9 s |
| HDR | 1/1 → 0/1 | 39.70 → — | 21.0 s |
| HEIC | 1/2 → 1/2 | 19.86 → 25.52 | 48.1 s |
| JPEG | 4/5 → 4/5 | 0.48–1.51 → 0.47–2.50 | 55.0 s |
| JXL | 2/2 → 2/2 | 4.51–11.77 → 11.49–13.30 | 5.7 s |
| NEF | 2/2 → 2/2 | 0.81–1.22 → 0.47–0.61 | 0.0 s |
| ORF | 2/2 → 2/2 | 2.35–2.60 → 0.49–0.54 | 0.0 s |
| PFM | 0/1 → 0/1 | — → — | 21.0 s |
| PNG | 2/3 → 2/3 | 2.18–6.96 → 0.78–6.18 | 21.0 s |
| RAF | 1/1 → 1/1 | 2.03 → 0.29 | 0.0 s |
| RW2 | 1/1 → 1/1 | 2.90 → 0.51 | 0.0 s |
| TIFF | 3/4 → 3/4 | 3.14–32.18 → 1.86–29.95 | 25.4 s |

All 19 ungraded camera pictures use embedded JPEGs: 0.523–4.065 s before,
0.286–1.114 s after. RAF/CR3/ORF/RW2 now request their approved 64 MB instead
of 0.37–0.59 GB derived from sensor dimensions; those five final previews have
zero grant wait. Saved grades pictured increase from three to four, with
8.283–43.326 s before and 5.491–26.693 s after. Developed RAWs remain three;
finished HDR files fall from eight to seven within this 90-second visit.
The Radiance HDR file is the lost case; overall folder completion has not
improved beyond 40/50. Slow saved-grade/decode work and later heavy admission
remain open, even though the camera lane is prompt.

At the final survey's end, charged app memory is still 2.601 GB, including
backend 1.357 GB and helper 0.655 GB. A waiting reduced linear-DNG request is
2.110 GB including GPU, making 4.711 GB together, above 4.4 GB. The large JPEG
request is 2.654 GB, making 5.255 GB together. Lowering the system reserve by
0.5 GB buys at most 0.5 GB of physical headroom; it changes neither app-side
shortfall, and would not cover the observed approximately 0.94 GB physical
reserve shortfall. No reserve change is proposed or made.

Two focused diagnostics are excluded from the timing comparison:

- Allocation tracing: MacBook Neo, CPU 32.3%, load 2.19–3.31, 93.9 s harness.
  Backend charged memory 1.688 GB with 26.9 MB of traced live Python/NumPy
  allocations (tracking begins when the memory module imports); reported caches total about 85 MB across the app.
- Native memory summary: MacBook Neo, CPU 27.1%, load 2.03–3.05, 93.1 s
  harness, `vmmap -summary` sampled at about 65 s. The backend has a 1.4 GiB
  **empty** large-allocation region (368.8 MiB resident, about 1.0 GiB swapped),
  plus fragmented small zones; the helper has 604.2 MiB of empty large regions
  (488.9 MiB resident). These are retained freed allocator regions, not live
  Python photos. Swapped sizes are not additional physical RAM. A shortage-only
  Python collection/native pressure-relief experiment did not materially
  unblock the folder and was removed; further native-release work is open.

Focused finished-picture qualification: `library-rgb-source.js --precision
--picture-only`, MacBook Neo, shared lock, 4 GB disposable profile, photographic
input bounded to 1920 long edge; CPU 41.1%, load endpoints 1.94/2.55, 15.6 s
including fixture generation. Seven cases/14 HDR-SDR comparisons pass the
unchanged perceptual mean <1 / p99.9 <=3 gates; worst mean 0.0816, worst p99.9
0.3936. Paired picture preparation is 0.176–0.579 s in this diagnostic driver,
not a Library browsing benchmark. The full native/preemption driver remains
separate: earlier attempts stopped on native memory refusal or a missing
stored native scene, before finished-pixel comparison. Its assertions stay
intact; no native qualification is claimed here.

Evidence under `codebase/output/quick-library-check/`: `8gb-before`,
`8gb-survey-before`, `8gb-before-quieter`, `8gb-survey-before-quieter`,
`8gb-reader-final`, `8gb-survey-reader-final`, `8gb-line-scan-reader-final`,
`8gb-allocation-diagnostic`, `8gb-native-memory-diagnostic`. Each normal capture
retains `report.json`, `photos.json`, `host.json`, `memory.jsonl` and backend
logs. Native summaries are in the last diagnostic directory. Pixel evidence:
`codebase/output/8gb-picture-accuracy.log` and `8gb-accuracy-host.json`.

November 14 PC check after the Mac Phase 1 work (`85bba832`; **Windows PC**,
dedicated GPU; 2560x1440 unpackaged Electron; shared GPU lock, checks run one
at a time, no concurrent suites). First PC run of the Phase 1 drivers, so the
Grade rows are a new PC baseline, not a comparison.

| Action | Observed | Conditions / result |
| --- | --- | --- |
| Mixed Library 90-second smoke | First/ten pictures 5.6/7.6 s; 29/33 pictured; longest frame gap 236 ms | Drawing gap inside the 250 ms limit (earlier PC runs 649–1,758 ms). First picture well above the earlier isolated PC 0.8–1.2 s, unexplained; Steve to try Library. Same four photos not pictured as before. Peak 1.65 GB |
| SDR Show selection, Fit cold / warm / range edit | 2.432 s / 0.370–0.388 s / 0.559 s | `grade-speed.js`, grade-24mp.tiff; warm passes <1 s |
| SDR Show selection, 100% cold / warm / range edit | 0.086 s / 0.072–0.073 s / 0.071 s | Same driver |
| Film Stock Color / Print Contrast / Grain Amount / lens Strength drag | 33.2 / 15.0 / 35.0 / 35.1 frames/s | SDR Fit; Print Contrast below the 20 frames/s target |
| First Exposure after idle Denoise | 13.7–14.5 ms | Same driver, three observations |
| GPU delivery ceiling, DSC04375 full export GPU / forced CPU | 29.1 / 103.7 s | `gpu-delivery-ceiling.js`; decoded peaks 1003.9 / 1009.3 nits, inside the 1% encoding allowance |
| Library CPU fallback after GPU loss | 0.240 s | `library-gpu-recovery.js`; one recovery, then CPU |

Evidence: `codebase/output/quick-library-check/pc-waiting-list/report.json`,
`codebase/output/performance/p1b/pc.json`.
November 14 UI-polish round 2 mandatory Library smoke (commit containing this
record): **MacBook Neo**, Apple A18 Pro, 8 GB unified RAM, 1408×794-point
unpackaged Electron, plain quick-check launcher through the shared GPU lock,
frozen mixed v1 fixture, 90 seconds. First picture 0.5 s; six of 33 eligible
photos pictured; ten never reached. It repeats the documented incomplete
coverage and additionally reports the existing system-reserve guard (available
memory below 2 GB). Fast suites had finished. No throughput acceptance claim,
limit change, rerun or Library investigation for this presentation-only work.
Evidence: `codebase/output/quick-library-check/ui-polish-r2/report.json`.

November 14 UI-polish mandatory Library smoke (commit containing this record):
**MacBook Neo**, Apple A18 Pro, 8 GB unified RAM, 1408×794-point unpackaged
Electron, plain quick-check launcher under the shared GPU lock, frozen mixed
v1 fixture, 90 seconds. First picture 0.4 s; six of 33 eligible photos pictured
by the end; ten never reached. This repeats the existing incomplete-coverage
failure, not a UI speed comparison or a new throughput qualification. No
memory/responsiveness acceptance error was reported. No rerun or scheduler
investigation for this presentation-only change. Evidence:
`codebase/output/quick-library-check/ui-polish-1114/report.json`.

November 14 mandatory HDR check, paired GPU cost (commit containing this
record): **MacBook Neo**, Apple A18 Pro, 8 GB unified RAM, 6 cores,
1408×794-point unpackaged Electron; shared GPU lock. IMG_0114.CR2 and
DSC00264.ARW are prepared as 1600px linear-ACEScg EXRs before import. JPEG
Ultra HDR quality 90/default 4:2:0 and gain-map settings, no output sharpening,
Highlight Compression enabled at 1000 nits. Measure export request to response
(render/cache lookup, encode, check/correction, validation and publication);
source preparation/import and file-dialog time are excluded. The diagnostic
bypasses only the post-encode check for its baseline; that unchecked switch
is not available to users with Highlight Compression on. One warm-up, then
two measured exports per policy; policy order alternates. Other agents may
use CPU/RAM, but GPU/Electron checks never overlap.

| Case | Unchecked diagnostic mean | Checked delivery mean | Added whole wait |
| --- | --- | --- | --- |
| IMG_0114 dim control (−6 EV), no correction | 0.409 s | 0.891 s | about 0.482 s; one encode/decode, decoded peak 14.147 nits |
| IMG_0114 (+3 EV), correction needed | 0.706 s | 2.796 s | 2.090 s; three encodes/decodes, 1400.631 → 1028.661 → 993.623 nits |
| DSC00264 (+3 EV), correction needed | 0.686 s | 4.216 s | 3.530 s; four encodes/decodes, 1302.686 → 1008.395 → 1008.395 → 999.368 nits |

The decode itself takes 0.373–0.378 s for the clean control. The agreed
5% timing-noise allowance applies to whole waits. The dim unchecked control
varies 6.1% around its mean (0.384–0.434 s), beyond it; its added cost is
therefore approximate, 0.44–0.53 s. Other pairs stay within 5% of their mean.
No additional run was made; Steve should try exports before further timing
work. These are bounded warm-photo measurements, not native RAW throughput
or costs at larger export sizes. Evidence: `codebase/output/ceiling-followup/cost.json`.

Other observations from the same Mac checks (no renderer speed comparison):

| Action | Observed | Conditions / qualification |
| --- | --- | --- |
| Real-photo all-codec export/Proof matrix | GPU export requests 1.37–16.41 s; CPU 1.96–12.21 s | 1600px DSC00264-derived EXR, quality 90, +3 EV, 1000-nit target; different codecs, one request each. All six pairs and 800px/1600px Proof pass; full Proof equals export. |
| Native 42MP GPU request falling back to CPU | 69.35 s backend export total | DSC00264.ARW 7968×5320, output JPEG 1600px; GPU host estimate 3.41 GiB with safely available 0.00 GiB. One attempt then accepted CPU export; native GPU route not qualified. |
| Library 90-second smoke | First picture 1.2 s; six of 33 pictured | Same Mac/window, shared lock, mixed private fixture folder; fails system reserve and coverage. Not investigated or rerun here. |

The six-case encoded Proof check also passes the new 1% ceiling rule, with
977.461–994.067-nit peaks. Logs/results: `codebase/output/ceiling-followup/`,
Library report `codebase/output/quick-library-check/ceiling-followup/report.json`.

November 14 encoding-allowance follow-up (commit containing this record),
**MacBook Neo**, Apple A18 Pro, 8 GB unified RAM, 6 cores. Preliminary CPU
codec/correction diagnostic: IMG_0114.CR2 and DSC00264.ARW loaded once and
reduced to 1600 px **before** creating the session, +3 EV, 1000-nit target,
quality 90/default codec settings. One warm-up pair then one measured pair
per photo, alternating policy order. Whole in-process CPU exports include
rendering, encode, checking/correction and ordinary validation; import and
independent audit decodes are outside the wait. Other CPU tests and Steve's
app overlapped: these observations are **not** an isolated before/after
qualification, nor native-RAW export timings. Agreed timing noise allowance
for the isolated follow-up is 5%.

| Codec | Check bypassed (diagnostic only) | Check and correction enabled |
| --- | --- | --- |
| jpeg_ultrahdr | 0.91–1.27 s | 2.65–3.49 s |
| avif_gain_map | 2.73–2.92 s | 13.93–15.83 s |
| jpegxl_hdr | 1.23–1.59 s | 1.70–1.86 s |

A separate native-source probe (DSC00264.ARW, 7968×5320, ordinary CPU render
then JPEG resize to 1600 px, same grade, concurrent Python suite/manual app)
took 42.45 s for one export. No native-source CPU before/after claim follows
from that single observation. The isolated bounded GPU request timing is recorded above.
Compact preliminary evidence:
`codebase/output/ceiling-followup/cpu-small-matrix.json`.

November 14 Mac export-ceiling fix (`9bfea9e5`; MacBook Neo, Apple A18
Pro, 8 GB, 6 cores; 1408x794 points; unpackaged Electron, shared GPU lock;
other agents active, uncontrolled available memory). These are observations,
not a before/after speed comparison or timing qualification:

| Action | Observed | Conditions / result |
| --- | --- | --- |
| Balanced Rock full-size Ultra HDR export, neutral / Global HSL / local hue-mask grades | GPU 11.5–25.0 s; forced CPU 19.6–50.6 s | `IMG_0114.CR2`, 1000-nit target, quality 95, 4:4:4, full gain map, no sharpening; already-open photo; request-to-export response, excluding import/Proof. Global and local drivers pass their existing relative perceptual checks, exact decoded ceiling and full-size Proof identity. |
| Synthetic GPU/forced-CPU export smoke | GPU 1.052 s; forced CPU 0.041 s | Tiny fixture, first GPU submission includes startup; backend-reported total, not user action-to-screen. GPU and CPU full-size Proof identity and watermark checks pass; not representative speed evidence. |
| Synthetic Edge-colour GPU kernel, 400x400 | 0.121–0.406 s | Expand 0, 0.5, 3; existing parity and rejected-invalid-result CPU fallback pass. Kernel time only, not action-to-screen; no optimisation or controlled before/after comparison. |
| Mixed Library 90-second smoke | First picture 0.5 s; 6/33 pictured; longest frame gap 399 ms | Incomplete coverage and gap above the unchanged 250 ms limit; no sustained memory violation. App peak 3.891 GB; independent charged-process peak 4.123 GB settles within the existing grace period. Not Library acceptance; ask Steve to try it before another timing run. |

Evidence: `codebase/output/mac-export/final/` and
`codebase/output/quick-library-check/mac-export-ceiling/report.json`.
No new speed claim, tolerance or budget is introduced.
November 14 fixed preview-parity drift guards (`fix/gpu-parity-limit`, commit
containing this record; base `3f232e0b`): **MacBook Neo**, Apple A18 Pro,
8 GB unified RAM, 6 cores, native Apple Metal, 1408x794-point window,
unpackaged Electron; shared GPU lock for every Electron run. Steve approved
three measurements and worst + 0.005 mean / + 0.020 p99.9 ΔE, rounded upward
to 0.001. All 63 affected cases have zero observed spread across three
measurements each: independent processes for lens, repeated complete captures
in one process for Velvia (plus a fresh-process final check). The driver presents SDR in both editing lanes, so
these are full finished-pixel ΔE 2000 measurements, not HDR ΔE ITP or peak
qualification. No production rendering or performance improvement is claimed.

| Calibration / check | Driver duration | Result / conditions |
| --- | --- | --- |
| Full lens baseline, 128 cases | 835.3 s | MacBook Neo; 68 strict passes / 60 mean-gate misses. Duration includes six unused partial-repeat cases before intentionally yielding to critical 100% checks; only the complete first matrix is retained. |
| Two further lens measurements, 60 affected cases each | 447.5–494.6 s each | MacBook Neo; identical per-case metrics across all three runs. Third run overlaps low-priority Python tests; diagnostic duration, not a controlled speed baseline. |
| Velvia physical chain, three repeats in both lanes | 117.0 s total | MacBook Neo; HDR added-byte mean 0.073473 stays strict; SDR 0.104330 misses 0.1. SDR finished mean/p99.9 0.119114/1.044660, identical across three runs. |
| Final gates applied to saved measurements | Not a render timing | MacBook Neo data; 254/254 pass: 248 lens comparisons plus six film comparisons. Explicit replay, not a fresh full-matrix render. |
| Lens caps, HDR editing lane / SDR editing lane | Accuracy result | MacBook Neo calibration; worst mean/p99.9 0.155865/1.134869 and 0.242057/1.181764; caps 0.161/1.155 and 0.248/1.202. Byte p99.9 remains ≤ 2 levels; the 68 strictly passing lens cases retain mean ≤ 0.1 levels. |
| 1520-pixel GPU render / CPU reference stages | 0.291–5.054 s / 0.338–2.470 s | MacBook Neo; pooled full baseline and affected repeats, differing lens reaches and cold/warm work; not action-to-screen or a speed comparison. |
| 2400-pixel GPU render / CPU reference stages | 0.217–3.873 s / 1.172–8.798 s | MacBook Neo; pooled full baseline and affected repeats, differing lens reaches and cold/warm work; not action-to-screen or a speed comparison. |
| SDR Velvia caps | Accuracy result | MacBook Neo calibration; mean ≤ 0.125 / p99.9 ≤ 1.065. Same fixed caps on PC and Mac; PC confirmed November 14 (Velvia mean 0.074 / p99.9 0.989; all 128 full lens and 8 quick cases pass). |
| Final live quick lens set | 40.2 s | MacBook Neo; 8/8 pass the fixed caps with native Apple Metal, requested dimensions and opaque coverage; same eight cases also measured three times in calibration. |
| Final live Velvia case | 51.8 s | MacBook Neo; 2/2 pass: HDR remains on its byte gate; SDR uses the fixed full-pixel caps. Native Apple Metal, no software fallback. |
| Default Library first picture / coverage at 90 s | 0.6 s / 6 of 33 | MacBook Neo; same current branch, plain Electron, shared lock; system-reserve warning and incomplete coverage. Separate existing Library limitation, not parity acceptance; no investigation or rerun. |
| Final Node fast suite | 13.5 s | MacBook Neo; 957 passed, one skipped, no failures; includes full-pixel comparator, exact case selection and numeric caps. |
| Final Python fast suite, quiet full rerun | 219.4 s | MacBook Neo; 3,313 passed, 145 skipped, one xpassed; GPU lock excludes competing GPU memory. |

The first two lens measurements were followed by a hold for the priority
Exposure/Denoise and HSL checks; long repeats do not hold one lock across
multiple drivers. The first concurrent Python run hit 11 native-Library
memory-admission failures under GPU pressure; no test or memory budget was
changed. The quiet full rerun, protected from concurrent GPU work with the same shared lock, passes all 3,313 tests (145 skipped, one xpassed) in 219.4 s; the initial contention run took 362.7 s.
Evidence: `codebase/output/parity-limits/` (`lens-three.json`, `film-three.json`,
`gate-replay.json`, per-run logs and final validation reports). Scratch output ends at 6.2 GB (100 GB limit). All generated
pixel scratch is removed; the reports are small. Initial preparation checks
also passed (Node 955/one skipped, Python 3,305/153 skipped/one xpassed,
13.6 s and 298.1 s respectively, before private-media links were ready).
November 14 curated-photo input verification (`tests/one-photo-folder`, commit
containing this record): **MacBook Neo**, A18 Pro, 8 GB unified memory,
1408x794-point window, unpackaged Electron, shared GPU lock. The retargeted
`library-gpu-raw-paste.js` uses `DSC06615.ARW` instead of `DSC07072.ARW`.
Cold CPU preparation was **7.405 s**, GPU-prepared source reuse **0.027 s**
(three concurrent requests; unchanged paste wrote no sidecar). This is a
single diagnostic run with a different photo, not a new controlled speed
baseline or a comparison with PC timings. No performance change is claimed.
Result: `codebase/output/library-gpu-raw-paste/1794632531948/result.json`.

## November 14: stacked RAW 100% edit investigation

Machine: **MacBook Neo**, Apple A18 Pro, 8 GB unified RAM, 6 cores,
1408x794-point unpackaged Electron, shared GPU lock. Source is the reusable
42 MP Sony `DSC00264.ARW` test copy, with Steve's saved stacked Film grade
from the 10:11 sidecar. Final baseline is plain base `9d1ac847` (only a
test-photo document added since `3cee977b`, no production change). Fixed code
is P1-B `bbd6978d` plus the picker-only fix `18f826e8`; neither this fix nor
the driver changes image processing. Existing proposed Grade timing
variation is 10%. These are diagnostic observations, not a claimed speed
improvement or a new timing allowance. No rerun was made to chase a number.

| Action | Observed wait | Conditions / result |
| --- | --- | --- |
| Base Exposure at Fit | 0.032–0.985 s | MacBook Neo; two programmed input/change edits to exact frame acceptance; first exploratory driver, not native input or a compositor stopwatch |
| Base Exposure at 100% | 1.849–2.175 s | MacBook Neo; same edits, exact current-generation Tiled/WebGPU acceptance; no hang; moderate Chromium pressure notification during run |

The final registered driver includes native input, a visible-photo pixel
check and two animation frames before ending each wait. Both final runs
retain the exact copied Film settings. Times include the programmed native
drag itself, not just its release. They must not be compared with the
exploratory acceptance-only clock above as a speedup.

| Action | Plain base | Fixed P1-B | Conditions / result |
| --- | --- | --- | --- |
| Native Exposure, Fit, Pick armed | 0.988 s | 0.454 s | MacBook Neo; six-step native pointer drag; actual Exposure and visible photo change; subsequent programmed Fit edit 0.054 / 0.066 s |
| Native Exposure, 100%, Pick armed | Input swallowed; no edit or photo change | 3.709 s | MacBook Neo; control is inside oversized canvas/pane bounds but outside dropzone clip; base's 0.274 s failure observation is not a render completion |
| Programmed Exposure, 100%, fixed code | Not repeated in final base run | 2.031 s | MacBook Neo; bypasses native input interception; earlier base programmed edits above already complete |
| Denoise enabled at 100%, then three newer Exposure edits | 3.351 s | 2.885 s | MacBook Neo; latest value 0.75, Ready, 135 reconstructed tiles, current exact frame, no CPU preview fallback |
| Self-contained release fixture: native Fit / native 100% / programmed 100% / Denoise plus newer edits | Not a paired baseline | 0.418 / 2.846 / 1.938 / 2.515 s | MacBook Neo; same representative Film settings, default RAW import rather than the copied saved grade; programmed Fit 0.055 s; all checks pass |

Native failures are attributed to the inherited picker trap, not to the GPU
or a memory wait. Film-heavy 100% rendering still takes seconds and Steve
should judge that remaining wait before more speed work. No own fast suite
overlapped the final native runs; other agents were active on the machine.
The default 90-second Library smoke remains unrelated and failing: first
picture 0.5 s, six of 33 pictures and system-reserve refusal (not a new timing
baseline).

Evidence: `codebase/output/denoise-100-repro/{base,base-final,p1b,default}.json` and
their backend/run logs; original log/grade excerpts in that folder;
`codebase/output/quick-library-check/denoise-100/report.json`.

November 14 Mac GPU parity diagnostics (`fix/mac-gpu-parity`, commit containing
this record, base `87b91385`): **MacBook Neo**, Apple A18 Pro, 8 GB unified RAM,
6 cores, 1408x794-point window setting, unpackaged Electron, shared GPU lock. Test-only changes;
no performance improvement is claimed. Fast suites and other agents' CPU work
overlapped portions of the captures, so these are not controlled baselines and
are not compared with PC numbers or judged against the 5% timing tolerance.

| Diagnostic action | Observed range | Conditions / result |
| --- | --- | --- |
| Lens matrix, 1520-pixel explicit GPU render / CPU reference | 0.292–4.991 s / 0.481–1.863 s | 64 cases, full matrix; stages only, not action-to-screen; includes different lens reaches and cold pipeline work |
| Lens matrix, 2400-pixel explicit GPU render / CPU reference | 0.219–3.336 s / 1.730–4.158 s | 64 cases, full matrix; same caveats; 68/128 strict parity passes overall, unchanged from supplied base |
| Strongest-glow quick matrix, 1520-pixel GPU render / CPU reference | 2.172–3.464 s / 0.400–1.693 s | Eight cases; 0/8 strict byte gates; not a speed comparison with full-matrix cases |
| Tiled admission fixture, explicit GPU render | 0.033 s | Six tiles, four per batch, three submissions; correct complete generation and CPU scope; renderer stage only, scope wait not timed |
| Default Library, first picture / coverage after 90 s | 0.5 s / six of 33 | Same Mac and final test-only change; ten pictures never reached; no memory or responsiveness-limit violation; existing incomplete-coverage failure, not a controlled speed comparison |

Evidence: `codebase/output/macparity-final-full.log`,
`macparity-final-quick.log`, `macparity-final-scope.log`, and
`codebase/output/quick-library-check/macparity/report.json`. Whole action-to-screen
timings were not measured in the parity diagnostics; the Library first-picture
time is the separate plain-Electron smoke observation.
## November 14: Mac HSL picker and visible-area selection

MacBook Neo, Apple A18 Pro, 8 GB; built-in Retina display, 1408x794-point
unpackaged Electron, measured devicePixelRatio 2, exclusive shared GPU lock.
CPU suites run separately from these measurements. Same cached DSC00264.ARW
and machine before/after; plain grade and Steve's exact saved stacked grade
(Film and Denoise equality guards; saved Denoise is off in both renditions).
Ordinary source opening uses temporary same-volume hardlinks and copied
settings, never per-run RAW copies or writes to Steve's files.

Base is `bbd6978d` plus the isolated picker fix `e7b5fae9`. The Before run
re-registers the old `bbd6978d` picker and disables viewport cropping; its
backend still uses the full-frame P1-B CPU selection/PNG route. After is the
visible-area implementation in this commit, including lossless fast PNG
compression and avoiding a redundant Global proxy lookup. All 40 selection
recipes match between runs. Existing 10% timing band and <1 s warm target
are unchanged. Each value below is the median of three warm toggles,
including request, image decode and two animation frames, not GPU kernel time.

| Grade / rendition / zoom | Before | After | Result |
| --- | --- | --- | --- |
| Plain / HDR / Fit | 0.372 s | 0.271 s | <1 s passes |
| Plain / HDR / 100% | 0.470 s | 0.071 s | 85% faster; <1 s passes |
| Plain / SDR / Fit | 0.936 s | 0.731 s | <1 s passes |
| Plain / SDR / 100% | 1.006 s | 0.549 s | 45% faster; <1 s passes |
| Steve stacked / HDR / Fit | 0.512 s | 0.289 s | <1 s passes |
| Steve stacked / HDR / 100% | 0.636 s | 0.056 s | 91% faster; <1 s passes |
| Steve stacked / SDR / Fit | 1.024 s | 0.786 s | <1 s passes |
| Steve stacked / SDR / 100% | 1.201 s | 0.568 s | 53% faster; <1 s passes |

Every warm After toggle is below 1 s, not just its median. Warm 100% mask
preparation + selection + PNG drops from 0.363–0.575 s to 0.009–0.024 s.
The old path worked on all 1068x1600 proxy pixels even at 100%; the new
overlay is about 330x176 pixels plus the full working halo. No GPU readback
or full-native-size HSL mask is involved. Remaining SDR stage-input work is
about 0.48–0.61 s; it is not removed or replaced with approximate pixels.
The separate range edit at 100% drops from 0.468–0.665 s to 0.049 s in HDR,
and 0.984–1.062 s to 0.501–0.614 s in SDR (plain/stacked cases).

First shows are not the warm acceptance test: plain HDR Fit still takes
1.615 s; first SDR 100% shows take 1.076–1.187 s. These are first toggles
in the driver, not cold-OS or cold-disk measurements. No instant-first-show
claim is made. All native on-photo picks apply the returned hue and their
requests match the actual pointer's normalized CSS coordinates at 2x. The
old picker traps native control presses at 100% in both grades/renditions;
the fixed picker traps none. Evidence:
`codebase/output/performance/hsl-mac/{before,after}.json`, produced by
`codebase/tests/performance/hsl-picker-speed.js`.

Required Library smoke, same MacBook Neo, November 14, working tree on
`e7b5fae9`, 1408x794 points, plain Electron without CDP, exclusive GPU lock,
33-file mixed fixture, 90 s: first picture 0.5 s; 6/33 eligible pictures
shown. Failure retained: incomplete coverage and the system-reserve memory
flag (app-sampled peak 3.507 GB). This is not a Library speed-gain or complete
minimum-machine qualification claim; no unrelated rerun or memory-limit
change. Evidence: `codebase/output/quick-library-check/hsl-mac/report.json`.

## November 14: P1-B Grade, paired MacBook checks

MacBook Neo, Apple A18 Pro, 8 GB unified RAM; 1408x794-point unpackaged
Electron under the shared GPU lock; no overlapping suites. Baseline
`87b91385`, production `f542c0a8`; November 14 strict follow-up has test-only
launcher/capture repairs and no production edits. Reusable synthetic
`codebase/output/test-photos/grade-24mp.tiff`, not a real RAW. Grade timing
tolerance: 10% (proposal); PC results remain separate. Show selection includes
request, overlay decode and two animation frames. Evidence:
`codebase/output/performance/p1b/{before,after}.json`; final clean pass
`codebase/output/performance/p1bv/final-timing.json`. Diagnostic trace is
separate from paired timings; the After column now records final code.

| Action | Before | After | Conditions / result |
| --- | --- | --- | --- |
| SDR Show selection, warm Fit | 0.684–0.700 s | 0.783–0.798 s | MacBook; three warm show/hide cycles; <1 s passes, outside prior 10% band; Steve to try |
| SDR Show selection, warm 100% | 0.766–0.799 s | 0.899–1.079 s | MacBook; same bounded 1600-pixel CPU overlay; one of three misses <1 s; outside prior 10% band |
| SDR selection range edit, Fit / 100% | 0.746 / 0.765 s | 0.863 / 0.934 s | MacBook; edge feather edit, pre-HSL pixels reused; outside prior 10% band |
| SDR first show, Fit / 100% | 1.235 / 1.049 s | 1.455 / 1.465 s | MacBook; first call at each zoom, not the warm acceptance; outside prior 10% band |
| Film Stock Color drag | 1.80 frames/s | 16.96 frames/s | MacBook; SDR Fit; displayed frames during 150 programmed input events; exact release; below 20 frames/s |
| Film Print Contrast drag | 0.25 frames/s | 7.41 frames/s | MacBook; SDR Fit; exact release; below 20 frames/s; >10% below earlier 8.35, unexplained; Steve to try |
| Film Grain Amount drag | 1.80 frames/s | 16.85 frames/s | MacBook; SDR Fit; same driver; exact release; below 20 frames/s |
| Film lens Strength drag | 0.86 frames/s | 12.42 frames/s | MacBook; SDR Fit; same driver; exact release; below 20 frames/s |
| First Exposure after idle Denoise | 27.7–36.1 ms | 35.5–44.6 ms | MacBook; synthetic scene, three observations after anchor work finishes; does not exercise an edit racing the anchor; unexplained change exceeds 10%, Steve to try before another run |

Film rows measure the whole event-to-presentation throughput, not GPU kernel
time or native pointer input. Earlier paired implementation rates were 17.28 /
8.35 / 17.40 / 13.12 frames/s; diagnostic-only trace rates were 17.55 / 8.42 /
17.05 / 13.66. Final Stock, Grain and lens are within the agreed 10% of their
paired implementation values, so no investigation is warranted. Final Print
and HSL are outside it, unexplained; no repeat timing run was made, per the
responsiveness rule. The final pass follows the conservative withdrawal of
tiled approximation and preview-glow lifetime fixes. Denoise was explicitly
excluded (`--skip-denoise`) to avoid chasing its already-recorded unexplained
movement before Steve tries the app. No Denoise scheduler change was made.
P1-B stays partial: no 20 fps or final HSL speed acceptance. The Grade and Film
Look PRDs hold the validation ledger and Decisions for Steve.

November 16 solid Tone clipping-view validation: default 90 s quick Library
check, MacBook Neo / A18 Pro / 8 GB, 1408x794-point plain Electron through the
shared GPU lock, default mixed 33-photo fixture, Steve's app left open and
parallel workers active. Head before the implementation commit: `ab0645be`
plus the solid-view changes. First picture 0.5 s; 9/33 by 90 s, ten never.
Failed with `Whole-app memory: system reserve`; not a speed acceptance or an
isolated comparison. No repeat timing run or Library changes. Evidence:
`codebase/output/quick-library-check/clipping-view/report.json`.

November 14 P1-B validation's default 90 s quick Library check: **MacBook**
Neo / A18 Pro / 8 GB, 1408x794-point plain unpackaged Electron, GPU lock,
default mixed 33-photo fixture, no overlapping tests. Branch `f542c0a8` plus
test-only validation repairs: first picture 2.0 s, 6/33 by 90 s, ten never.
Base `87b91385`: first 2.8 s, same 6/33 by 90 s, ten never. Both exit for
incomplete coverage; neither reports a memory violation. This is an existing
minimum-machine Library qualification gap, not a P1-B speed or complete
Library pass. Evidence: `codebase/output/performance/p1bv/quick-library.json`
and `quick-library-base.json`; no speed-gain claim from these single observations.

November 14 macOS file-command smoke (working tree based on `696a3fd6`,
`p1/mac-file-commands`; MacBook Neo, A18 Pro, 8 GB, 6 cores; 1408x794 points;
unpackaged plain Electron under the shared GPU lock; disposable synthetic
96x128 scene-linear Rec.2020 EXR, not a real-photo workload): first picture
0.7 s; 1/1 eligible pictures shown; 5,400 frames over 90 s, no recorded frame
gap or timer block above the harness thresholds, no memory violation. Independent
app peak 0.731 GB. Observation only, not a speed comparison or whole-folder RAW
qualification; existing tolerances unchanged. The initial SDR-PNG fixture was
ineligible under normal Library filters and was replaced, not treated as a pass.
Evidence: `codebase/output/quick-library-check/filecmd-mac/report.json`.

November 13–14 P1-C safety validation (Edge safety `1d64ab23`; Library safety
committed with this follow-up; MacBook Neo, A18 Pro, 8 GB unified RAM, 6 cores; 1408x794 points;
unpackaged Electron under the shared GPU lock; other agents' fast suites
running, uncontrolled headroom). Observations only, not a speed comparison:

| Action | Observed | Conditions / result |
| --- | --- | --- |
| Synthetic Edge-colour GPU kernel, 400x400 | 0.147–0.508 s | Expand 0, 0.5, 3; existing parity passes; kernel time only, not action-to-screen |
| DSC00264.ARW Grade first frame, CPU / GPU | 21.300 / 24.567 s | One observation each; GPU Edge reconstruction clean; concurrent work, no speed claim |
| DSC00264.ARW Library GPU scene | 9.667 s | Clean Edge-colour result; existing source development route |
| IMG_3129.CR2 Grade first frame, CPU / GPU | 11.173 / 9.337 s | One observation each; GPU Edge reconstruction clean; concurrent work, no speed claim |
| IMG_3129.CR2 Library GPU scene | 22.117 s | Clean Edge-colour result; existing source development route |
| Both RAWs, export / Proof | Pass, not timed separately | GPU full-source admission refuses 3.41 / 1.60 GiB with 0.00 GiB safely available; CPU fallback finishes; existing perceptual, byte-identity and decoded-ceiling checks pass |
| Synthetic unsupported Library source, CPU fallback | 0.180 s | `library-gpu-recovery.js`; one CPU development; cached reopening reuses its result |
| Default mixed Library, first / ten pictures | 0.500 s / never by 90 s | 2/33 shown; no completed scene development, app error or memory-limit violation; existing admission stall, not a progress acceptance pass; no own fast suite running during this capture |
| Additional real-app Edge input-rejection fallback check | No completed scenario; stopped at about 7 min | `library-temporary-recovery.js --invalid-input`; deliberate renderer shutdown to end stalled check and run cleanup; not a completed action time or performance baseline |

Evidence: `codebase/output/p1c-edge-kernel.log`,
`codebase/output/p1c-edge-delivery.log`,
`codebase/output/p1c-edge-cpu-fallback.log`,
`codebase/output/quick-library-check/p1c-gpu-safety/report.json`. PC values elsewhere remain separate
baselines; these runs do not judge a timing regression.
November 14 guarded macOS available-memory correction (working tree on
`fix/macos-available-memory`, parent `10eb390d`; app code unchanged after
capture): **MacBook** Neo, Apple A18 Pro, 8 GB unified memory, 6 cores;
1408x794-point plain Electron; shared 33-photo mixed fixture; **other agents
running**, with this task's full Python suite also running throughout the
90-second observation. The existing quick-check scenario selects a 4 GB
app ceiling after launching at the default 2.5 GB; no setting or budget
changed in this fix. First picture **0.6 s**, ten never, **6/33 shown by
90 s**; both DJI 8000x6000 DNGs now develop without photo-work errors.
The check still **fails system reserve**: 22/386 independent samples have
1.192–1.770 GB available against the unchanged 2 GB reserve, through the
conservative fallback rather than the normal-pressure percentage. App peak
3.618 GB; longest frame gap 167 ms passes the 250 ms limit. This is not a
default-ceiling acceptance or a controlled speed comparison: the existing
5% whole-wait tolerance cannot turn differing load/ceiling conditions into
a speedup claim. Steve should try Library before another timing run.
Evidence: `codebase/output/quick-library-check/fixmem/report.json`,
`backend.log`, `memory.jsonl`; full fast suites and the exact-pixel Retouch
interaction check pass (logs in the same folder).

November 14 P1-A unrelated-mark acceptance (`p1a/library`, same MacBook
conditions as the quick-check observation below; other agents running):
deterministic backend tests hold rename hashing or cache work behind an event
while the actual settings writer runs. In both cases the unrelated rating is
acknowledged within 250 ms and its sidecar contains the new rating within
1 s, before the blocked file work is released. These are threshold assertions,
not a native macOS or physical slow-storage timing baseline. Real Mac
rename/move/delete were refused in that P1-A observation; the November 14 native
Mac file-command port supersedes the refusal, not the timing baseline. Their
whole-command completion time is still unqualified. PC native/recovery and
slow-storage qualification remains required. No tolerance was relaxed.

November 14 P1-A drawing/cache work (working tree based on `10eb390d`,
`p1a/library`; MacBook, Apple A18 Pro, 8 GB; other agents running;
1408x794 points; locked plain Electron; existing reserve and allowances):
the initial 90-second quick check showed 2/33 photos, first picture 0.8 s,
maximum recorded frame gap 117 ms, no timer block, app peak 0.818 GB and no
memory violation. That old harness exited successfully despite incomplete
coverage and had no explicit visibility evidence: not gap qualification.
After the changes, the two 90-second observations gave first picture
0.3–0.5 s, still only 2/33 photos; 5,400 animation frames, no recorded frame
gap of 50 ms or more, no timer block, app peak 0.779–0.792 GB and no memory
violation. The latest run (`3c6033e1` plus native visibility instrumentation)
confirms both document visibility and no native hide/minimise events throughout;
the corrected harness exits unsuccessfully for incomplete coverage. In the
earlier observation both 48 MP DJI DNGs reported insufficient safely available
memory; the latest leaves developments waiting without a photo-error result.
No admission limits were changed. No controlled speed comparison is claimed;
the PC's 1–3 s gap was not reproduced on the Mac; confirm on the PC at the
release point. The unchanged drawing-gap tolerance is 250 ms; incomplete
coverage prevents whole-folder acceptance. Local evidence retained:
`codebase/output/quick-library-check/p1a-before/report.json` and
`codebase/output/quick-library-check/p1a-after/report.json`.


November 13 P1-E fresh-worktree tooling smoke (`98a88b2a`; MacBook Neo,
Apple A18 Pro, 8 GB, 6 cores; 1408x794 points; setup-only worktree with spaces
in its path; plain Electron through the in-repo lock; fast suites finished):
first picture 3.2 s; 7 of 33 shown by 90 s; ten never. Longest frame gap 216 ms
is inside the unchanged 250 ms limit; no memory-limit violation. The two
8000x6000 DJI DNGs were refused because available system memory could not be
measured, the existing Step 0 Mac gap; most other developments waited. This
checks tooling, not a controlled speed comparison or completed Library
acceptance. Evidence: `codebase/output/p1e-tooling/library-report.json`.

November 13 minimum-hardware fix (`2202eddd`, app code identical during capture):
MacBook, Apple A18 Pro, 8 GB unified memory, 6 cores; 1408x794-point plain
Electron window; default 2.5 GB app ceiling; shared main-checkout 33-photo mixed
fixture via `--folder=library-mixed-v1-run`; no concurrent fast suite from this
task during the Library run, other system work not controlled. First picture
1.7 s, ten never, 2/33 shown by 90 s. No unknown-memory refusals or repeated
DNG failures; heavy work stays queued at system reserve (1.982–2.504 GB
available, unchanged 2 GB reserve), so development/decode/GPU times are not
measurable in this run. Independent app peak 0.833 GB, sparse app-log peak
0.625 GB; five reserve-breach samples make this a failed memory check.
Not a speed comparison with the older Mac or PC observations. Proposal before
measurement: 5% tolerance for Mac whole waits; changed headroom prevents a
speedup claim. Evidence: `codebase/output/quick-library-check/minimum-hardware/`.
The initial default command failed fixture discovery from the worktree;
protected tooling was not edited.

November 13 review of the earlier MacBook `ef29f60e` step-0 log: the 32 refused
DNG grants hold work for a summed 4.078 s (overlapping, not a whole-screen
wait). The completed TIFF source records 0.992 s decode and 0.730 s GPU;
those are stage observations, not a screen-time benchmark. Remaining waits
are admission, so no slow-decoder conclusion or estimate change follows.
Evidence: main checkout `codebase/output/quick-library-check/mac-step0/backend.log`.


November 13 first MacBook quick Library check (MacBook, Apple A18 Pro, 8 GB unified memory, 6 cores; `ef29f60e` plus Mac set-up fixes; 1408x794-point window, the largest the built-in screen gives; default mixed Library): first picture 0.5 s, ten never; 7 of 33 shown by 90 s; peak 0.989 GB; no memory violation. New Mac baseline, not compared with PC rows. Developments wait for room under the 8 GB memory ceiling (estimates 1.2–1.5 GB each), and both DJI 8000x6000 DNGs are refused because macOS available memory cannot be measured (no psutil; `SC_AVPHYS_PAGES` is missing on macOS). Evidence: `codebase/output/quick-library-check/mac-step0/report.json`.

November 13 page-hints UI smoke (working tree, parent `3f298547`, plain Electron, default mixed Library, Python finished): first/ten/twenty pictures 1.0/2.5/6.7 s; 29 of 33 shown by 90 s. No application errors or memory violations; responsiveness failed with one 1758 ms frame gap (250 ms limit). Cause unexplained; Steve should try Library before another timing run. Evidence: `codebase/output/quick-library-check/status-hints/report.json`.

November 13 status-bar UI smoke (working tree, parent `8d5706ec`, 2560x1440 plain Electron, default mixed Library, sequential validation): first/ten/twenty pictures 1.2/4.2/8.0 s; 29 of 33 shown by 90 s. No application errors, memory violations or responsiveness-limit failures. This UI smoke is not a controlled speed comparison. Evidence: `codebase/output/quick-library-check/status-bar/report.json`.


November 12 watermark/Library polish smoke (parent `b2ce850d`, branch
`feat/watermark-and-library-polish`, 2560x1440 plain Electron, default mixed
Library, concurrent full Python suite): first/ten/twenty pictures 4.4/5.0/25.8 s;
29 of 33 shown by 90 s; sampled peak 3.035 GB. No application errors or memory
violations; existing responsiveness limits fail at 649 ms drawing gap and
670 ms main-thread block. This is a smoke observation under concurrent load,
not an isolated comparison. Evidence:
`codebase/output/quick-library-check/watermark-library-polish/report.json`.
The GPU delivery smoke's original 72px Denoise fixture export took 7.10 s;
this tiny fixture/encoding check is not a photo export speed benchmark.


How long each action in HDR Finisher takes, against its target. Use it to
choose performance work, and to spot regressions: a new measurement well
outside its recorded range needs a one-line note, even when it is still
inside the target.

Started October 30, 2026 by Claude from the module PRDs and the October 30
logs. Keep it current: whenever a change, test or log review produces a
timing, update its row (range, date, commit, conditions) in the same commit.

November 12 integer SDR ICC detection smoke (parent `1eae2dcb`, plain
Electron, default mixed Library, concurrent full Python suite): first/ten/
twenty pictures 6.1/8.1/12.2 s; 29 of 33 shown by 90 s, sampled peak 2.872 GB.
No reported errors or failed photos. Concurrent test load makes this a smoke
observation, not an isolated performance comparison.
Evidence: `codebase/output/quick-library-check/icc-integer-srgb-transfer/report.json`.

November 11 W7 delivery-yield smoke check (parent `53f7ec2e`, delivery-yield change;
2560x1440 plain Electron, default mixed Library, default memory allowance):
first/ten/twenty pictures 0.8/1.6/6.3 s, 29 shown by 90 s; sampled peak
3.015 GB. The check failed its existing 250 ms drawing-gap limit (1,128 ms);
no application errors were reported. No investigation or rerun of that
unrelated responsiveness failure. This is a smoke check, not a paired speed
measurement. Evidence: `codebase/output/quick-library-check/w7-delivery-yield/report.json`.

November 11 W7 delivery checks (parent `53f7ec2e`, delivery-yield change;
2560x1440 Electron, saved DSC07060, 4000 px, JPEG 95/4:4:4/full gain map,
sharpening off): export plus full-size Proof and peak decoding took 42.862 s
on the GPU and 314.084 s forced CPU. Both pairs are byte-identical and below
800 nits. These are single validation turns, not a paired speed comparison;
the CPU turn is slower than the earlier recorded 120-second class run and
needs an ordinary user trial before any new performance investigation.
Evidence: `codebase/output/w7-gpu-delivery-ceiling.log`.
Independent GPU export/Proof/decoding turns at 3/2 GiB admission caps took
44.238-45.236 s; both pairs and both independent exports are byte-identical.
Evidence: `codebase/output/gpu-delivery-repeat/result.json`.

November 11 W15 unsupported-source recovery check (driver repair on parent
`7650661b`, 2560x1440 Electron, disposable profile and synthetic PNG): CPU
fallback preparation took 224 ms, with exactly one CPU development and no
additional development on cached reopen. This is one source-stage observation,
not a whole-screen timing or a speedup comparison. Existing 30-second test
deadline is unchanged. Evidence: `codebase/output/w15-gpu-recovery/driver.log`.

November 11 W16 JXL control-path fix (release/library-jxl-helper, rebased on
`7650661b`; 2560x1440 Electron, shared graphics lock):
`library-codec-source.js` completed all three CPU/GPU cold-source repetitions.
CPU/GPU median source waits were JXL 0.883/0.429 s, AVIF 0.625/0.327 s,
HEIC 0.641/0.335 s. These are validation observations, with the fast Python
suite also running, not a paired performance claim. JXL no longer exhausts
the helper restart limit. The driver later failed in the existing stored-source
pixel comparator (`library_rgb_compare.py:53`, missing `.npz`, StopIteration);
finished pixel parity from that driver is therefore unqualified. The Python
helper regression independently checks decoded JXL scene pixels.
Evidence: `codebase/output/w16-codec.log`.

The standard 90-second Library smoke check passed on `ecb6dd05` under the
same lock: first/ten/twenty pictures 1.2/2.0/9.4 s, 29 shown by 90 seconds,
2.885 GB sampled peak, no reported errors or failed photos. This mixed-folder
smoke observation is not a JXL speed baseline. Report:
`codebase/output/quick-library-check/w16-jxl-helper/report.json`.

## How to read and update it

November 11 W14 scroll-cache driver repair (parent `790b4a4d`, Electron,
2560x1440, disposable profile, Steve's badminton folder read-only): returning
four screens to the top reused 20 visible tiles in 12.4 ms, with zero backend
picture requests, zero redevelopment and exact displayed pixels. This is one
bounded cache check, not a speed comparison. Earlier diagnostic returns were
11.3 and 178.5 ms while capture-time metadata was still changing grid order;
the reproduced failure moved the original first photo to index 44. The driver
now waits for the complete list and uses filename order. No app timing or
cache allowance changed. Evidence: `codebase/output/w14-scroll-cache/`.

* **Target:** an agreed target (with who agreed it and when) or
  "proposed". Only Steve agrees targets.
* **Measured:** a range (p50 to max, or min to max), never a single best
  run. Timings vary run to run; judge them against the target and the range
  (AGENTS.md, "Work within tolerances").
* **Conditions:** what was measured. Cold means never prepared. Warm means
  stored pictures existed. It also gives the folder, the commit, and
  Steve's machine or a disposable copy. Steve's photos are on D:, a
  removable exFAT drive, so file reads are slower than an internal SSD.
* **Status:** Met, Not met, Unknown (no target or no recent measurement),
  or Baseline (a regression reference with no target).
* **Sources:** Steve's runs, read from
  `%APPDATA%\hdr-finisher-desktop\logs\backend.log` with
  `codebase/tools/summarize_library_log.py --since "YYYY-MM-DD HH:MM"`;
  scripted runs (for example `codebase/tools/measure-library-cold-mixed.cjs`);
  the dated PRD entries named in each row.
* Stage names in the logs (`page_picture_*`, `picture_*`, `startup_phase`)
  are given so the next measurement can be found quickly.

November 11 W8 backend audit smoke (`6a932355`; 2560x1440 plain
Electron, reused mixed Library fixture, default 90-second check): no photo
errors, unreadable stored pictures, zeroed channels or memory violations.
Drawing cadence fails: largest frame gap 1,425 ms against the unchanged
250 ms limit; largest timer block 81 ms. The existing drawing-gap failure
category is unchanged; this is a smoke check, not a paired speed baseline.
Evidence: `codebase/output/quick-library-check/w8-backend-deep/report.json`.

November 11 W2 Grade audit smoke check (`1b3ca447`; 2560x1440 plain
Electron, default mixed Library, concurrent fast Python suites): first/ten/
twenty pictures at 2.8/3.5/11.8 s, 29 shown by 90 s; peak RAM 2.823 GB.
No photo errors or zeroed channels. Existing drawing-gap failure repeated:
1,684 ms against the unchanged 250 ms limit. This smoke run is not a
comparable speed baseline. Evidence:
`codebase/output/quick-library-check/w2-audit-grade/report.json`.

November 10 dark-theme/Settings smoke check (parent aa9b6128, working tree;
2560x1440 plain Electron, default mixed Library, concurrent Python suite):
first/ten/twenty pictures 9.1/15.0/18.2 s, 29 shown by 90 s. No reported
check errors. This is a UI smoke check, not a comparable speed baseline.
Evidence: `codebase/output/quick-library-check/theme-settings/report.json`.

November 10 softer-button/text follow-up (parent 3b24e344, working tree;
2560x1440 plain Electron, default mixed Library, concurrent Python suite):
first/ten/twenty pictures 14.9/15.5/21.9 s, 29 shown by 90 s.
No reported check errors. UI smoke check, not a comparable speed baseline.
Evidence: `codebase/output/quick-library-check/theme-soften/report.json`.

## November 11: Smart Album timeout investigation

Latest real session (10:33:58-10:44:04 Bangkok, after `1782b749`) has seven
memory-controller timeouts during Smart Album candidate rebuilds. Associated
marks-lock holds are 8.094-9.328 s; recorded backend loop lag reaches 2.773 s.
The completed sample before the first timeout is 2.743 GB, no OS pressure.
This is log correlation, not a whole-action speed measurement. The follow-up
moves preparation outside the marks lock and bounds JSON encoding; no speedup
claim or changed timing/memory tolerance. Validation results follow below.

Follow-up validation (working tree based on `1782b749`, 2560x1440 Electron,
concurrent full Python suite): 155,000-row editor opens in 8.8 ms / 1.9 ms warm,
rule recount 180.7 ms and page timer gap 11 ms. A same-server HTTP heartbeat
runs throughout the large-index workflow with the existing 2 s abort deadline;
none times out. This validates backend responsiveness during candidate work,
not real-library click-to-grid speed. Normal 90-second mixed Library smoke:
first/ten/twenty pictures 4.1/5.9/11.5 s, 29 shown, no reported errors or
memory breach; largest frame gap 140 ms passes the existing 250 ms limit.
Whole-app memory settles under the existing target. No speedup claim from
these non-isolated smoke timings. Evidence: `codebase/output/memory-controller-smart-electron.log`
and `codebase/output/quick-library-check/memory-controller/report.json`.

Steve's real-app log at `%APPDATA%/hdr-finisher-desktop/logs/backend.log`
(November 11, Bangkok time; running commit not identified) records candidate
marks-lock holds of 9.031-11.657 s at 09:04:42 and 09:05:07, and backend
heartbeat lag of 9.930-10.663 s immediately afterwards. Ten memory-controller
HTTP requests time out during these two intervals against their existing
2 s deadline. Nearby completed memory samples show 2.95-3.41 GB, no pressure
and no waiting admission. This establishes stalled backend service, not a
memory-budget shortage; the exact executing stack during the later loop lag
was not captured. Click-to-grid time is not recorded, so the candidate lock
timing must not be presented as the whole opening wait. Regression tolerance
for comparable whole waits remains the existing 5%; no memory or timing
limits are changed by this investigation.

November 11 Smart Album checks (working tree based on `74f2f29c`,
2560x1440 Electron; concurrent full Python suite): real 155,000-row editor
opens in 26.7 ms cold / 2 ms warm, rule recount 190.9 ms and largest page
timer gap 11 ms. These measure editor responsiveness, not album click-to-grid.
Smart Album workflow passes, including marks joining/leaving and Undo.
Default 90-second mixed Library smoke: first/ten/twenty pictures 1.7/4.3/10.2 s,
29 pictured by the end; no photo errors or memory breach, independent process
peak 3.419 GB. One 1.558 s frame gap fails the unchanged 250 ms limit (timer
block 59 ms, no recorded long tasks). No rerun or responsiveness repair;
Steve's normal-use check remains the next step. Evidence:
`codebase/output/smart-album-electron.log` and
`codebase/output/quick-library-check/smart-album/report.json`.

Final Smart Album persisted-grid check (same working-tree base and concurrent
Python suite): 155,000-row editor opens in 8.9-10.6 ms / 1.7-1.8 ms warm, recount
170.8-180.5 ms, timer gap 10.7-11.1 ms. Fresh controller restores 15,500 saved matches
with worker construction forbidden; this validates indexed-first behavior,
not a real-library click-to-grid timing. Original stress harness was updated
to route the new grid API and expect matched saved rows instead of shared
all-library array identity. Evidence:
`codebase/output/smart-album-final-electron.log`.

## 1. Startup

| Action (from → to) | Target | Measured | Conditions | Status |
| --- | --- | --- | --- | --- |
| Launch → window visible | Proposed: under 0.5 s | 0.33 s | Oct 30 18:18, Steve's machine, 1c0d45a | Met |
| Launch → backend ready | — | 1.93 s (backend imports 1.40 s) | same | Baseline |
| Launch → page ready | — | 2.83 s | same | Baseline |
| Launch → helper ready | — | 3.54 s | same | Baseline |
| Launch → first folder listed | — | 3.06 s | same | Baseline |
| Launch → first finished thumbnail | — | 8.19 s | same, first folder had no stored pictures | Baseline |
| Startup cache reconciliation (background) | Proposed: must never delay visible work | 31.4 s | same (`startup_phase cache_reconciliation`) | Unknown |
| All startup upkeep (background) | as above | 75.6 s | same (`startup_upkeep_finished`) | Unknown |
| Large-library launch (155,879 indexed): backend / page / thumbnails | Open | 2.45 / 3.99 / 12.14 s | Oct 26, disposable launch (photo-library.md, App startup) | Baseline |

## 2. Opening folders and the grid

November 10 sidebar/JXL integration smoke (working tree based on `9d281d14`,
2560x1440 plain Electron, disposable profile, default 50-photo mixed fixture,
no concurrent tests): first picture 0.9 s, ten 2.5 s, twenty 7.3 s. One
1.237-second frame gap fails the unchanged 250 ms responsiveness limit;
longest timer block 107 ms, no photo errors or memory breach, peak 2.870 GB.
Single observation, no speedup claim or new budget; Steve judges normal use
before more timing work. `codebase/output/quick-library-check/jxl-fixes/report.json`.

November 10 log review supersedes the foreground-freeze interpretation of the
Pro Max smoke below: its 10,396 ms gap occurred 11:02:07-11:02:17 in idle
observation, roughly 44 s after detail. Regular one-second timer cadence,
no long tasks and continuing backend/memory samples suggest background-window
throttling. Visibility telemetry is absent, so leave the raw failure and
threshold intact; Steve reports normal responsiveness and no rerun is needed.

Actual user JXL log at 12:42:23: GPU unsupported-source rejection then one
CPU fallback (helper work 213 ms, source preparation 167 ms). Grade first frame
622 ms; Library grid navigation to picture 5.567 s included 4.489 s in the
thumbnail-cache scheduling interval. These are single descriptive log
observations from Steve's existing app, not a new timing run or speedup claim;
the logs do not prove chosen interpretation or correct colour. Conditions:
ordinary user session, hardware/window/visibility not instrumented.
Evidence: `codebase/output/review/apple-investigation/responsiveness-logs.json`.

November 10 Lee Zavitz Pro Max app check (`8eacf8ee`, 2560x1440,
90-second disposable Electron profile, concurrent CPU-only delegated checks):
all five camera pictures appear by 0.6 s. Single first open 410 ms, forward
steps 266-327 ms, return steps 74-88 ms. These are camera-picture navigation,
not five new full RAW developments. One 100% detail request draws in 4.909 s.
The run fails with a 10,396 ms drawing gap and 1,005 ms main-thread block
(limit 250 ms); no picture errors or zeroed channels, peak app 1.700 GB.
No repeat or timing investigation before Steve tries the app. Evidence:
`codebase/output/quick-library-check/apple-validation/report.json`.

November 10 ProRAW CPU recovery smoke (working tree based on `9d7d9e6a`,
2560x1440 Electron, disposable profile, concurrent Python suite): IMG_0284
source preparation was 2.208 s, then cache reopen required no CPU decode.
This is one descriptive source-stage observation, not a whole-screen timing,
new timing budget, or speedup claim. Evidence:
`codebase/output/iphone-proraw-electron.log`. Whole-screen iPhone-copy smoke: Single open/arrow to the matching screen
canvas 4.103-4.619 s across IMG_0284, IMG_0431 and IMG_1047; 100% detail
click to draw 4.516 s (one observation). All three pictures draw with no
photo errors or zeroed channels. A 2,461 ms drawing gap fails the existing
250 ms limit, while the largest timer block is 66 ms; no repeat or timing
investigation before Steve tries the app. Peak counted app 1.608 GB.
Evidence: `codebase/output/quick-library-check/iphone-proraw-detail/report.json`.

The default mixed 90-second check passes: no photo errors, no over-limit
frame gaps or main-thread blocks, peak 2.770 GB. Its first/ten/twenty-picture
observations are 5.7/8.9/14.9 s (concurrent Python suite). Evidence:
`codebase/output/quick-library-check/iphone-proraw/report.json`.

November 8 unsupported-DNG incident (pre-fix live app log, working tree
on `3b1fd4ff`): the 2021-folder log showed repeated GPU-memory
waits of roughly 30-41 s for iPhone DNGs, with 5,032,650,480 bytes requested
per job. Header-only route selection now sends known unsupported DNGs to CPU
before GPU admission. These Apple samples still reject LinearizationTable
metadata; this is a routing repair, not a faster Apple decoder.

Final-code Samsung DNG smoke (November 8, working tree on `3b1fd4ff`,
2560x1440, disposable cold profile, concurrent Python suite): CPU preparation
1.24-1.41 s across thumbnail/screen/native requests. User waits: Single input
to matching canvas 1.663 s; 100% click to detail drawn 2.307 s. These are
descriptive observations, not a new budget or a measured speedup. The check
flags a 1,265 ms drawing gap against the unchanged 250 ms limit; no timer
block or picture error, peak app 1.082 GB. The default mixed 90-second check
also timed out in observe at its 130-second deadline; not rerun.
Evidence: `codebase/output/quick-library-check/dng-cpu-detail/report.json`
and `codebase/output/quick-library-check/dng-cpu-fallback/report.json`;
CPU stage events: `codebase/output/quick-library-check/dng-cpu-detail/scenario.json`.

November 8 movable Navigate window smoke check (working tree on `034d07c0`,
default 90-second mixed grid, concurrent Python suite): drawing gap 1,576 ms
exceeds the unchanged 250 ms limit; no picture errors or memory breach
(peak 2.822 GB). This repeats the existing Library drawing-pause failure;
not investigated or rerun for this viewer interaction change.
Evidence: `codebase/output/quick-library-check/navigator-drag/report.json`.

November 8 Retouch selection / Local brush keys smoke check (working tree on
`6c6ceb34`, default 90-second mixed grid, concurrent Python suite): drawing
gap 1,922 ms exceeds the unchanged 250 ms limit; timer block 114 ms, no
picture errors or memory breach (peak 3.252 GB). This repeats the existing
Library drawing-pause failure; no repeat or investigation for this UI fix.
Evidence: `codebase/output/quick-library-check/retouch-local-brackets/report.json`.

November 6 unified-toolbar UI smoke check (`c05e6f0f`, 2560x1440,
90-second mixed grid, no concurrent fast suites): drawing gap 843 ms exceeds
the unchanged 250 ms limit; timer block 86 ms. No picture errors or memory
breach (peak 2.911 GB). The existing drawing-pause issue was not investigated
or rerun for this visual task; Steve should try browsing before more timing
work. Evidence: `codebase/output/quick-library-check/ui-polish/report.json`.

November 6 header-alignment check (parent `220e99b`, CSS working tree;
2560x1440, default 90-second mixed grid): frame gaps up to 61 ms and timer
blocks up to 53 ms, within the existing 250 ms limit; no picture errors or
memory violation. First picture 32.9 s, 25 shown by 90 s. The Python fast
suite was running concurrently, so this is a UI smoke check rather than a
comparable throughput baseline. Evidence:
`codebase/output/quick-library-check/header-alignment/report.json`.

November 4 focus/title/Export polish (parent 98ac764; 2560×1440, default
90-second mixed-grid check): maximum frame gap 1,594 ms against the 250 ms
limit, maximum timer block 142 ms. No picture errors or memory violation.
The existing frame-pause limitation remains; no repeat or investigation was
run for this visual change. Evidence:
`codebase/output/quick-library-check/focus-titles-export/report.json`.


November 4 Control Panel follow-up (parent bf22072; same 2560×1440 default
90-second mixed-grid check): maximum frame gap 1,491 ms against the 250 ms
limit; timer block 132 ms. Picture and memory checks pass. This repeats the
existing responsiveness limitation from the preceding visual pass; no repeat
or performance investigation was run. Steve should judge responsiveness when
trying the app. Evidence:
`codebase/output/quick-library-check/control-panel-fixes/report.json`.


November 4 visual-refinement check (working tree; 2560×1440, default 90-second
mixed-grid scenario): frame gaps ranged to 1,682 ms (one over 250 ms), timer
blocks to 117 ms, 29 pictures shown by 30 seconds, no picture failures and no
memory-limit violation. The frame pause is outside the responsiveness target;
no causal performance investigation or repeat run belongs to this visual pass.
Evidence: `codebase/output/quick-library-check/v1-visual-refinement/report.json`.
Steve should judge responsiveness when trying the new appearance.

Nov 2 memory fixes (`library-avif-gainmap-gpu`, `87bcb28`), cold 90 s quick
checks, default 4 GB and two developments. Play_Raw AVIF copy (22 files):
shown by 30/60 s 12/15 -> 17/22, needs-memory 7 -> 0, external peak 4.0 ->
2.63 GB, settled (never before). HDR Test Images copy: 24 by 90 s, peak
3.54 GB, settled, 0 refusals, 0 memory-check timeouts; longest frame gap
3.0-3.6 s (pre-existing). Library EXR read: longest backend stall 0.90 ->
0.04 s, decode 1.04 -> 1.06 s (`DSC01287.exr`).

Nov 1 Fuji X-Trans repair (`library-xtrans-thumbnails`, local): final guarded
Lanczos CPU scene development 640/2560 is 3.009-3.204 s warm, 3.193-3.325 s
first-use; incremental private peak 587.7 MB, approved reservation 740.413 MB.
Earlier bilinear route, cold plain 90 s grid: camera preview 1.811 s after RAF
tile request; developed presentation 37.021 s including queue. Grid 22/27 by
30/60 s, external peak 3.585 GB, longest frame gap 70 ms. Same-day ae1396a
production baseline: 22/26, 3.763 GB, 96 ms. Ten Single steps: open 2335 ms,
preview 30 ms, median 2363 ms, maximum 6184 ms; no frame gap >=50 ms.
Final filter/estimate cold grid check (`xtrans-final`): RAF preview 0.807 s,
developed 37.545 s including queue; grid 23/27 by 30/60 s, external peak
3.543 GB, longest frame gap 61 ms. No ceiling/reserve violation, settled
below target. See scheduler 7.20; Steve requested no further sweeps.

Nov 1 PNG round-trip removal (`8e5396a`), Library RGB decode edge 2560,
warm filesystem, median of three: `_DSC6510-1.png` 4176.0 -> 2875.0 ms;
`IMG_6717.PNG` 153.1 -> 27.0 ms; `pano_192mp.png` 2324.4 -> 1961.4 ms.
Decoded bytes identical in every repeat. `output/png-roundtrip-comparison.json`.


Nov 1, detached-check/freeze commits (parent `4d07bd4`), cold name-sort, 4 GB,
2560x1440, 90 s: grid frame gap 418 -> 97 ms, Single 133 -> 61 ms; timer
blocks 424 -> 105 / 150 -> 81 ms. Single open 2401 ms (preview 26), ten steps
median 2243, max 8185, prepared 12 ms. Peaks 3.941/3.391 GB. Reports:
`output/quick-library-check/{strict-before-grid,strict-before-single,transfer-final-grid,transfer-final-single}/report.json`.
Older Playwright wall times below are historical instrument-dependent values;
section 7.19 records the corrected ordering and reconciliation.


| Action (from → to) | Target | Measured | Conditions | Status |
| --- | --- | --- | --- | --- |
| Library live-grid / GPU recovery | Required focused release drivers pass | Both pass: 73.899 / 7.469 s; no flaky or known-failure classification; protected hashes unchanged | Nov 1 `5f400db`; separate focused release-runner selections | Met |
| Library picture preservation | Deterministic pairs identical; otherwise mean dE2000 <1, p99.9 <=3 | 176 SDR/HDR lane pairs exact, max difference 0, all finite; 44 files x 640/2560 | `4d07bd4` picture code vs final; `output/library-freeze-pixels/comparison.json` | Pass for renderable fixtures; six existing source gates unverified |
| Grade coexistence: fresh phase0 folder | Pause <1000 ms; ordinary <5000; resume <2000; edit saved | Pause 4110/3251 ms; ordinary 4114/3256; resume 346/1408; exposure 0.125 saved twice; protected hashes unchanged | Nov 1 `8e5396a` production code; `output/grade-final-{a,b}/report.json`; unchanged Grade driver | **Pause fails both runs**; other required checks pass |
| Component-sheet mixed Library grid smoke | Existing frame-gap limit 250 ms; memory ceiling unchanged | First/ten/twenty pictures 1.2/1.9/8.9 s; frame gap 1,680 ms; peak 3.432 GB | Nov 10 `3afcdc2b`, default 90 s, concurrent Python suite; `quick-library-check/component-pass/report.json` | Frame-gap failure; GPU-invalid-pixels for DSC01226.ARW; not a speed baseline |
| Locked mixed 50: detached window responsiveness | No frame/timer interval >250 ms; diagnose frame gaps >100 ms | Grid frame gap 418 -> 91-97 ms; Single 133 -> 55-61 ms. Latest timer blocks 109/70 ms; peaks 4.108/3.476 GB, settled | Nov 1 PNG fix `8e5396a`; 90 s cold name-sort, 4 GB, 2560x1440; `quick-library-check/{strict-before-grid,strict-before-single,transfer-final-grid,transfer-final-single,png-final-grid,png-final-single}` | Met, no frame gaps above 100 ms in final runs |
| Library PNG decode: `_DSC6510-1.png` | Remove redundant round trip; unchanged pixels | Median 4176 -> 2875 ms (range after 2874-2908) | Nov 1 PNG fix `8e5396a`; edge 2560, warm filesystem, three repeats; `output/png-roundtrip-comparison.json` | 31% faster; exact bytes |
| Library PNG decode: `IMG_6717.PNG` | same | 153 -> 27 ms (27.0-27.4) | same | 82% faster; exact bytes |
| Library PNG decode: `pano_192mp.png` | same | 2324 -> 1961 ms (1953-1977) | same | 16% faster; exact bytes |
| Locked mixed 50: whole-pass GPU submission | >=16 / >=28 at 30 / 60 s; <=4.4 GB; zero ordinary reclaims | 20 shown at 30 s, 31 by 60 s (before) -> 26-27 at 30 s, 31 by 41-50 s (after); mean development GPU 1364 -> 820 ms; independent peak 4.263 GB, no reclaim | Nov 1, `b5f9bfb`, isolated cold 2560x1440, 4 GB; `output/quick-library-check/{claude-verify-c663354,passfix-b,passfix-e}/report.json`; grid pictures match at mean dE2000 0.040, p99.9 2.55 | Speed improved; 28 by 30 s not met |
| Locked mixed 50: Single input to full picture (`--single`) | Prepared <300 ms; app trace agreement about 50 ms (Nov 1 brief) | Open 2225 ms (preview 29); ten steps median 2151, max 5621; prepared 12 ms | Nov 1 PNG fix `8e5396a`; cold name-sort, 4 GB, 2560x1440; `output/quick-library-check/png-final-single/report.json`; longest frame gap 55 ms | Met for prepared steps and timing agreement; cold preparation still takes seconds |
| Locked mixed 50: memory diagnosis | >=16 shown by 30 s; >=28 by 60 s; <=4.4 GB; zero ordinary reclaims | Baseline 17–18 / 31 shown at 30 / 60 s; backend peak 4.308 GB; independent peak **4.420309 GB**; one EXR reclaim | Nov 1, unchanged `94f996d`, isolated cold 2560x1440, default 4 GB; `output/quick-library-check/memory-before{,250}/report.json`; independent median cadence 339 ms, settled <3.4 GB; scheduler 7.16 | Historical baseline: memory/reclaim failed; DNG correction since approved |
| Locked mixed 50: DNG route + EXR header gate | >=16 / >=28 at 30 / 60 s; <=4.4 GB; zero ordinary reclaims | Final repeats 20–22 / 31; independent peak 3.982–4.000 GB; settled 2.749–2.757 GB; zero reclaims | Nov 1, `b6754a2`, isolated cold 2560x1440, 4 GB; `output/quick-library-check/memory-final-{a,b}/report.json`; 250 ms observer, medians 250 / 253 ms | Met; final phase0 / Grade / release also pass |
| HDR Test Images: ordinary-wait incident | Ordinary jobs must not cause blanket reclamation | 14 developments in 75 s; visible waits up to 30 s; four reclaims | Nov 1, `9da80c9`, real session 1793504808 only; 43/111 thumbnail cache hits; corrected-driver acceptance pending in scheduler 7.15 | Regression confirmed; fix not yet qualified |
| HDR Test Images: guard follow-up cold first screen | Smooth ordinary-folder filling, no cache reclamation | **Failed**: 5 pictures by stop at 32.002 s; first screen incomplete; longest completion gap 6.981 s | Nov 1, `c9507e3`, disposable full-tree copy, isolated cold profile, 2560x1440, default 4 GB; peak 4.490 GB exceeded 4.4; zero reclaims/collections before stop, zero queued-idle interval in grant trace; no controller/probe timeouts. Warm and other slow checks deferred by Steve. Scheduler 7.15. |
| Default mixed phase0, 27: memory correction | 22 finish; <=4.4 GB, settle <3.4 GB | 22 finished; all outcomes 68.586 s; peak 4.024668 GB; settled 2.566558 GB; only permitted AVIF reclaim | Nov 1, `b6754a2`, 4 GB, 2560x1440, 250 ms observer; `output/cold-mixed/memory-final-phase0/report.json` | Met |
| Grade line scan: memory correction pause / ordinary / resume | Pause <1 s; ordinary <5 s; resume <2 s | 0.919 / 0.926 / 0.748 s; close/save 0.244 s | Nov 1, `b6754a2`, `output/phase3a-grade/report.json`; exposure 0.125 saved; protected projects unchanged | Met |
| Default mixed phase0, 27: Decision 21 | 22 finish; four interpretation/X-Trans reasons; AVIF memory notice | 22 finished; all 27 outcomes by 49.131 s; last thumbnail 48.424 s | Nov 1, `f780e3b`, default 4 GB, 2560×1440; `decision21-final-phase0/report.json`; peak 3.754 GB, settled <3.4 GB, reserve intact | Met |
| Cold Aceh 48: Decision 21 first / second screen | First within 5% of 13.8 / 14.1 s respectively | First 14.383 / 13.601 s; second 21.762 / 20.661 s | Nov 1, `f780e3b`, cold 2560×1440, 48/48 twice, peaks 2.236 / 2.333 GB; `decision21-aceh-{one,two}/report.json` | Met |
| Grade line scan: Decision 21 pause / ordinary / resume | Pause <1 s; ordinary <5 s; resume <2 s; close/save near 0.4 s | 0.509 / 0.518 / 0.319 s; close/save 0.354 s | Nov 1, `f780e3b`, final `output/phase3a-grade/report.json`; exposure 0.125 saved | Met; earlier slow-run cause unresolved |
| Default mixed phase0, 27: Decision 20 final outcomes | 23 finish; four existing interpretation/X-Trans reasons | 20 finished; three source memory notices; four existing refusals; all outcomes checked at 34.6 s | Nov 1, `42a0ede`, default 4 GB, 2560×1440; `decision20-final-phase0/report.json`; AVIF notice at 29.018 s; peak 3.592 GB, settled <3.4 GB, reserve untouched | Queue stall fixed; 23-finished target not met |
| Cold Aceh 48: Decision 20 first / second screen | First within 5% of 13.2 / 13.5 s respectively | First 13.783 / 14.062 s; second 20.585 / 21.157 s | Nov 1, `42a0ede`, two cold 2560×1440 runs; all 48 finish twice; RAM 2.265–2.348 GB; `decision20-aceh-{one,two}/report.json` | Met |
| Grade line scan: Decision 20 pause / ordinary picture / resume | Pause <1 s; ordinary <5 s; resume <2 s | 2.705 / 3.001 / 0.729 s; close/save 2.591 s; folder click 170 ms | Nov 1, `42a0ede`, `output/decision20-grade-report.json`; exposure 0.125 saved, protected projects unchanged | Pause target not met; save/resume met; no extra rerun |
| Scroll back to three recently finished screens | Each screen under 0.5 s, no blanks or redevelopment (Oct 31 brief) | 12.4–22.7 ms, 96 cells | Nov 1, scroll diagnosis commit; 200 mixed disposable photos, 2560×1440, 367 MB retained within 512 MiB; `scroll-verified/report.json` | Met for this bounded case; pressure/beyond-capacity loss not reproduced |
| Isolated previously unfinished phase0 files → finished thumbnail | Default 4 GB / 4.4 GB transient limit | 5.56–19.65 s for the 13 supported files; four explicit source-route refusals in 0.98–1.64 s | Nov 1 big-file fix commit; isolated copies, TIFF saved interpretation retained; AVIF transport peak 3.786 GB | Met individually; mixed default remains 10/27 at 106 s, idle queue blocked |
| Cold Aceh 48: first / second screen, final scroll/big-file checks | First screen within 5% of Part C (12.98 / 14.26 s) | First 13.195–13.547 s; second 19.635–20.928 s | Nov 1, `3cf7a9e`, two cold 2560×1440 runs; RAM 2.304–2.367 GB, whole-card GPU 4.058–4.093 GB | Met |
| Cold Aceh: folder open → all 30 visible camera previews | Regression reference | 1.725–1.807 s | Same final pair, `3cf7a9e` | Baseline |
| Folder open → rows usable | 0.5 s end to end (photo-library.md) | 31–164 ms | Oct 30 18:18; 10–453-photo folders | Met |
| Very large folder → first 256 rows / first picture / 25th picture | Regression baseline (Steve, Oct 27) | 3.81 / 4.20 / 5.40 s | Oct 27, 155,877 rows, 015baf7 | Baseline |
| Folder open → first camera preview (RAW) | Under 0.2 s (tier 0, Steve Oct 12) | 0.14–0.29 s | Oct 30 18:18 | Met |
| Camera preview extraction (backend only) | — | p50 56 ms, max 143 ms | Oct 30 18:18 (`picture_camera_preview_ready`) | Baseline |
| Camera preview request → on screen in the grid, while photos develop | p95 under 0.5 s (phase 3a brief) | p50 1.507–1.551 s / p95 2.410–2.783 s / max 2.630–2.847 s | Oct 31 phase 3a.2, two quiet cold Aceh repeats, 48 previews each, 2560×1440 isolated profiles | Not met |
| Visible cell shows any picture | 1 s p90 (Oct 18) | — | needs a fresh measurement | Unknown |
| Visible cell shows its real picture | about 2 s p90 (Oct 18) | — | needs a fresh measurement | Unknown |
| Second launch: visible thumbnails | 90% within 100 ms (Oct 18) | Folder-reopen proxy: 0/27 within 100 ms, all in 181–211 ms; before 242–1,928 ms. Scroll-back 27/27 within 100 ms before/after | Nov 1, `589d39d` working tree against `72f75fb`; 65 s cold fill, fixture copies on removable exFAT D:, disposable cache on C:, 2560×1440. App relaunch not separately timed | 100 ms target not met; Steve accepted measured speed Nov 1 |
| Folder open → first finished thumbnail, stored pictures | — | 0.52 s (25th 2.06 s) | Oct 30 18:18, badminton | Baseline |
| Folder open → first finished thumbnail, cold RAW | — | 4.4–8.8 s | Oct 30 18:18, Kiddos Batik, 20241117 | Baseline |
| Cold JPEG grid: first screen of 24 / second screen | ≤26.51 / 51.59 s (24.1 / 46.9 s +10%) | 29.442–32.111 / 56.064–57.203 s | Oct 31 phase 3a.2, Aceh repeats 6/7, peaks 3.598/3.712 GB, all 48 finished, zero failures/timeouts | Not met |
| Thumbnail cache check per cell | No photo-drive check before stored redisplay (Nov 1) | Per-cell probe removed for finished hits: 8.8 ms first identity snapshot / 46.6 ms complete local read+checks for all 27; stored lookup-through-GPU-copy 182–202 ms per cell. Before: live-plan 104–1,334 ms per reopened cell | Nov 1, `589d39d` working tree vs `72f75fb`; same fixture/cache conditions as above; grouped times are not per-cell probe times | Source-free path built; overall 100 ms target not met |
| Folder disk check | — | 33 ms–5.3 s | Oct 30 18:18, 10–453 photos | Baseline |
| Large scroll disk check | Regression baseline (Oct 27) | 64 s | photo-library.md, Start here | Baseline |
| Back to grid after Single or fullscreen | — | 0.4–4.2 s, some over 5 s | Oct 26 (photo-library.md) | Unknown |

Phase 3a.2 Grade coexistence, October 31 (this change, disposable
phase0 photos, 2560×1440; `output/phase3a-grade/report.json`):

| Action | Target | Measured | Conditions | Status |
| --- | --- | --- | --- | --- |
| Grade line scan + ordinary folder → first small photo | <5 s | 1.978 s | Oct 31 phase 3a.2, Grade retains 3.563 GB | Met |
| Folder with large photo → Grade pause message | <1 s from cell shown | 1.573 s from folder opening | Cell-visible timestamp not captured; older harness folder-to-pause assertion fails | Not qualified |
| Folder click while cells wait | <0.5 s | 23 ms | Oct 31 phase 3a.2, selected listed folder | Met for measured case |
| Close photo in Grade → empty Grade / Library resume | Save first; resume <2 s after close | Close including save 1.926 s; resume 0.696 s later | Oct 31 phase 3a.2, saved exposure 0.125 verified on disk | Met |

Phase 3a.2 mixed-format qualification stopped at **4.022 GB** during AVIF:
ten of 27 files finished; 226 memory requests had no timeout. Admission at
2.271 GB measured + 1.603 GB estimate fit the ceiling; decoder charge then
reached 1.765 GB. No oversized-alone exception applied at stop. Per-file status
and timings: `codebase/output/cold-mixed/phase0-3a2/per-file-results.csv`.
Unfinished files are not declared failures. Bounded large-picture routes remain
unfinished, and no approved estimate is changed. Grade's timing run has no
independent memory observer and does not qualify the 4 GB limit.

Additional phase 3a.2 observations (same quiet Aceh repeats, this change):

| Action | Target | Measured | Conditions | Status |
| --- | --- | --- | --- | --- |
| Folder click → all initially visible quick previews, including partial rows | Reported measure, approved by Steve; formal p95 target unchanged | 30/30 by 5.008–5.884 s; visible request p95 2.473–2.791 s | First viewport, repeats 6/7 | Unknown |
| Longest Library request spanning trim or starting within 1 s after | <1 s (fix brief) | 0.822–1.066 s | One moderate trim each; live-developed request | Not met in run 7 |
| Development places maximum / time-weighted mean | Maximum two (Steve) | 2 / 1.413–1.430 | GPU completion releases place; saving still holds memory | Met |
| Active saving places | Provisional maximum two, approved by Steve | 2 in both repeats | Permanent limit awaiting decision | Met |

Reports/logs/screens: `codebase/output/cold-mixed/aceh-3a2-{6,7}/`.
Production corrections: local commit `f4dc71d`. The measurement-tools follow-up
records request/grant events and visible previews, writes per-file results even
on an early stop, and captures native-memory dumps on request. The focused RAW
driver reuses permanent copies and expects the existing unsupported PNG route
to refuse explicitly. Run 7 includes the final cached-only HTTP census refinement. Native memory
ownership evidence is in design 7.6 and the memory module; it does not enlarge
any share. RAW pixel-check stdout: `codebase/output/phase3a2-raw3.txt`.

Phase 3c, October 31 (after `2b37557`, this change), one disposable cold run
per condition, 2560x1440. No Aceh repeat pairs. Decimal GB; independent
whole-app census, zero observer timeouts. Evidence under
`codebase/output/cold-mixed/phase3c-*`, per-file CSV and JSON; source-boundary
probes in `codebase/output/phase3c/route-peaks.jsonl`.

| Action | Target | Latest measured | Conditions | Status |
|---|---|---|---|---|
| Cold Aceh 48: first / second viewport | <=26.51 / 51.59 s historical target | 24.910 / 41.252 s | Partial rows included (30 initial cells); 48 finished; 3.618 GB peak | Within target in one run; no repeat-pair qualification |
| Quick preview request -> screen | p95 <0.5 s | p50 1.4751 / p95 2.2861 / max 2.3655 s | 48 ordinary photos | Not met |
| Folder click -> all initially visible quick previews | Report, no pass/fail target (decision 15) | 30/30 by 2.9996 s; slowest IMG_3212.JPG, 2.9996 s from folder / 2.3655 s from request | Includes partial rows | Reported |
| Live setting 4 -> 8 -> 4 GB | No setting-change stall >1 s or failure | 62 / 22 ms; frame gap <=89.7 ms during changes | Same browsing run; earlier folder-load gap 2.7925 s | Met for settings; broader browsing stall remains |
| Line scan, active / from folder | <=27 s active | 12.4656 s alone; 12.667 s active / 47.161 s from open mixed | 16 GB, approved rates; source 10.7978-11.268 s | Time met |
| Line scan whole-app incremental peak | <=1 GB | 1.225794703 GB (baseline 0.984061070, peak 2.209855773 GB) | Cold app, line alone; isolated source increment 389.565 MB | Not met |
| Default mixed phase0, 27 | All finish or needs-memory, <=4 GB | Strict stop at 4.002060571 GB during AVIF | Approved rates | Not met |
| Raised mixed phase0, 27 | Line + 192 MP finish | 57.3 s overall; line 47.161 s; 192 JPEG/PNG/TIFF 38.07/42.13/44.16 s | 16 GB, 5.402632183 GB peak; 22 finish / 5 refusals | Giant requirement met; all-file acceptance open |
| 100 MP JPEG/PNG/TIFF beside other work | Measured; proposed rates awaiting Steve | 7.886/7.953/7.983 s; all source grants overlap, none alone; peak 2.478308200 GB | One 4 GB test-only comparison at proposed 6/8/6 MB per MP; override removed | Measured, approval pending |
| 192 MP needs-memory -> raise setting -> finish | Same folder, no broken-photo receipt | 8.200/9.767/10.508 s from open, notices cleared | 4 -> 16 GB, approved rates, peak 3.057958322 GB | Met |
| Reduced JPEG source, 100/192 MP | Report | 0.137/0.261 s; +322.154/791.076 MB | Fresh process, source-boundary only | Reported |
| Reduced PNG source, 100/192 MP | Report | 0.792/2.369 s; +568.809/1101.330 MB | Same | Reported |
| Reduced TIFF source, 100/192 MP | Report | 0.562/0.458 s; +400.610/258.233 MB | Same | Reported |
| Reduced linear DNG source, 297 MP | Report | 10.834 s; +389.565 MB | 10240-edge source, full line read | Reported |
| LR-classic AVIF source, 42.177 MP | Approved 38 bytes/pixel estimate | 16.262 s; +1.883587143 GB including external decoder | Full gain reconstruction; propose 56 MB/MP, awaiting Steve | Estimate insufficient |

Phase 3c.2 Part A, October 31, based on ad1402d, one default 4 GB cold mixed
run: **stopped at 4.011418177 GB** with the sole active development grant for
the Lightroom AVIF at the approved 56 bytes/pixel (2.361934848 GB).
Memory acceptance failed; no complete-folder, first/second-screen or complete
quick-preview time is claimed. No repeat was run. Evidence:
codebase/output/cold-mixed/phase3c2-default/report.json and memory.jsonl.
Parts B/C and the remaining acceptance runs stopped under the brief's explicit
AVIF condition; previous timing rows remain the last complete measurements.

Phase 3c.2 Part B, October 31 (branch `library-gpu-scheduling`, commit
5282827), one disposable cold run per condition, 2560x1440, default 4 GB.
Evidence: `codebase/output/cold-mixed/aceh-3c2-partb-{one,two}/report.json`,
`codebase/output/cold-mixed/phase3c2-partb-default/report.json`,
`codebase/output/library-gpu-recovery/`, `codebase/output/phase3a-grade/`.

| Action | Target | Latest measured | Conditions | Status |
|---|---|---|---|---|
| Cold Aceh 48, two GPU developments: first / second viewport | <=26.51 / 51.59 s historical target | 27.424 / 43.451 s | All 48 finished; peak 3.741 GB; developments overlapped; 0 duplicate asks, 0 timeouts | Second viewport within target; first 3.4% over, one run |
| Cold Aceh 48, one GPU development: first / second viewport | Same historical target, comparison run | 28.622 / 47.721 s; peak 3.420 GB | Same folder, `HDR_FINISHER_LIBRARY_GPU_DEVELOPMENTS=1` | Two is faster (4% / 9%); two stays |
| Folder click -> all initially visible quick previews | Report, no pass/fail target (decision 15) | 30/30 by 1.965 s; slowest IMG_3212.JPG, 1.264 s request | Two-development run; includes partial rows | Reported |
| Grid of 3 RAW + 1 PNG, cold | Grid completes | 6.722 s to four drawn cells; each reuse 18-22 ms | 2560x1440, isolated profile; release runner PASS | Met |
| Default mixed phase0, 27, 4 GB | Peak within ceiling +10% briefly, settle below ceiling - 600 MB | Peak 3.420 GB (no excursion); settled immediately | Completion unchanged from Part A: 10 finish, 3 need-memory, 14 still developing at stop | Memory met; completion open |
| Line-scan DNG open in Grade, Library browsing | Pause <1 s; first ordinary <5 s; resume <2 s | Pause 543 ms; first ordinary 551 ms; resume 212 ms | 4 GB ceiling; small edit saved | Met |
| Forced Library GPU OOM and device loss | Photos finish; no broken records | OOM: 2 attempts then visible CPU route; loss twice: 2 attempts then visible CPU route | `tests/library-gpu-recovery.js`, release runner PASS | Met |

## Part C: requested scene tiers (October 31, 2026)

Code `9a746fa` / final navigation check `28240ef`, branch
`library-gpu-scheduling`; cold isolated profiles at 2560x1440, default 4 GB,
two GPU developments, unchanged approved estimates and Auto half-card budget.
Times for second screens are cumulative from folder opening. Decimal GB.
Evidence: `codebase/output/cold-mixed/aceh-partc-{one,two}/report.json`,
`phase0-partc-default/report.json`, `output/library-live-grid/result.json`,
`output/phase3a-grade/report.json`. GPU memory samples cover the whole card,
including the desktop and other apps, not app-only allocation.

| Action | Target | Latest measured | Conditions | Status |
|---|---|---|---|---|
| Cold Aceh 48, first / second viewport, run one | First roughly 2–3x faster than Part B's 27.424 s | 12.978 / 20.380 s | All 48 finished; peak RAM 2.109 GB, whole-card GPU 3.793 GB (initial 2.404 GB) | First 2.11x faster |
| Cold Aceh 48, first / second viewport, run two | Same | 14.257 / 21.991 s | All 48 finished; peak RAM 2.236 GB, whole-card GPU 3.885 GB (initial 2.393 GB) | First 1.92x faster |
| Folder click to all initially visible camera previews | Report (decision 15) | 30/30 by 1.848 / 1.924 s | Slowest IMG_3212.JPG both runs, request 1.159 / 1.229 s; p95 request 1.135 / 1.200 s | Reported; old <0.5 s request target still unmet |
| Cold grid, 3 RAW + 1 PNG | All finish, only 640 developments | 6.207 s | Release runner PASS; GPU loss/restore, M20 included | Met |
| Cold-grid photo opened in Single | 2560 now | 1.761 s | DSC07061.ARW; next/previous soon priority 50 | Met |
| Prepared Single neighbour step | Fast | 17 ms | DSC07072.ARW; no unfinished screen work after leaving Single | Met; active abort covered by focused test |
| Default mixed 27, 4 GB | Ceiling +10%, settle below 3.4 GB, reserve hard | Peak 3.173 GB, no excursion; settled | 10 finish, 6 quick-only, 3 need-memory, 8 unfinished at 131.947 s; same completion as Part B | Memory met; all-target-outcomes assertion fails, completion open |
| Line-scan in Grade with Library browsing | Pause <1 s; first ordinary <5 s; resume <2 s | Pause 464 ms, ordinary 471 ms, resume 122 ms; close/save 324 ms | Small edit saved, protected projects unchanged; driver log-path fix `9fb6b25` | Met |

An initial narrower reservation refused IMG_1150.tiff (9/27 finished). Restored
the approved reservation without changing rates/formulas and repeated the affected
measurements above. Initial Single timing was 1.830 s / neighbour 13 ms; final
values above supersede it. The final grid/recovery release runs pass without
retry. Initial grid-driver failures exposed cache-retention and race assumptions;
these were corrected to exercise the intended tiered behavior.

## 3. Developing a photo (per photo)

| Action | Target | Measured | Conditions | Status |
| --- | --- | --- | --- | --- |
| Cold RAW development, whole | — | p50 2.48 s, p90 3.37 s, max 6.58 s | Oct 30 18:18, 54 developments | Baseline |
| RAW: sensor read | — | p50 0.54 s, max 4.13 s | same (`sensor_ms`) | Baseline |
| RAW: GPU work | — | p50 1.29 s, max 2.71 s | same (`gpu_ms`) | Baseline |
| RAW GPU stages: demosaic / highlights / lens / reduce / upload / readback | — | p50 266 / 421 / 316 / 72 / 38 / 29 ms | same | Baseline |
| RAW: hand-off to the backend | — | p50 0.52 s, max 1.30 s | same (`handoff_ms`) | Baseline |
| JPEG development, whole | — | median 1.76 s (was 5.18 s before 1c0d45a) | Oct 30, Aceh copies | Baseline |
| JPEG: GPU / readback / hand-off | — | median 0.61 s / 138 ms / 0.92 s | same | Baseline |
| Hand-off request, 2560 / 640 picture | — | median 672 ms / 80 ms | same | Baseline |
| Half-float conversion, 2560 picture | — | 60–80 ms (was about 1.4 s) | Oct 30, 1c0d45a | Baseline |
| Highlight reconstruction, 42 MP, GPU | 1 s | about 3.2 s | Oct 24 | Not met |
| EXR decode to GPU | — | 2.92 s (one file) | Oct 30 18:18 | Baseline |
| Very large picture: 297 MP line-scan DNG, first grid thumbnail / stored thumbnail | — | 12.3 s / 0.37–0.70 s | Oct 30 logs, HDR Test Images | Baseline |
| Very large picture: line-scan DNG backend preparation | — | about 25 s (colour 4.9 s, conversion 7.7 s, analysis 7.6 s, indexing 4.9 s) | Oct 22 log | Baseline |
| Ultra HDR first picture / large gain-map AVIF | 1 s (cold non-RAW sharp draw, Steve Oct 26) | 1.87 s / 12.70 s | Oct 26, local copies | Not met |
| CPU fallback RAW development | — | 8–10 s | photo-library.md | Baseline |
| Backend source decode (GPU route), warm: RAW sensor / JPEG 42 MP / PNG 42 MP / TIFF 48 MP / HEIC 24 MP / EXR 42 MP / gain-map AVIF 42 MP | — | 0.10–0.45 s / 0.29 s / 2.98 s / 0.64 s / 1.74 s / 1.52 s / 16.0 s | Oct 30 phase 0, copies in `output/test-photos/phase0` | Baseline |
| CPU route: X-Trans RAF / JPEG XL / EXR without colour tags | — | 3.3 s / 1.0–1.1 s / 3.1 s | same | Baseline |
| Quick preview, today vs reduced decode: Nikon NEF, Canon CR3/CR2, 30 MP JPEG, 42 MP JPEG | — | 125 / 100 / 107 / 338 / 217 ms → 40 / 37 / 35 / 251 / 95 ms | same; reduced decode not built | Baseline |
| Direct Library RAW GPU pixel check, DSC07060.ARW | Existing perceptual limits | 3.004 s app / 1.164 s GPU; SDR mean/p99.9 ΔE2000 0.0182/0.0590; HDR 0.0266/0.0769 | Oct 31 phase 3a.2, fresh profile, 2560×1440; permanent photo copy; one focused GPU driver | Met |
| Library Denoise measurement (reused) | — | p50 6.6 ms, max 58 ms | Oct 30 18:18 | Baseline |

## 4. Single, fullscreen and Compare

| Action | Target | Measured | Conditions | Status |
| --- | --- | --- | --- | --- |
| Full-size zoom click to detail drawn (native frame held, 32 MB pieces) | No timing target yet | 42 MP ARW 6.54 s (hand-off 3.88 s); 48 MP TIFF 11.81 s (hand-off 6.64 s) | Nov 5, uncommitted on ff9aeac; same photos and settings as the row below; one run each | From 9.24 s and 16.33 s; frame built once instead of four times |
| Full-size zoom click to detail drawn (streamed hand-off) | No timing target yet | 42 MP ARW 9.24 s (hand-off 4.42 s); 48 MP TIFF 16.33 s (hand-off 7.15 s) | Nov 5, uncommitted streamed hand-off on 08a82ab; DSC00264.ARW and DSC04375_DxO_clipped_target.tif copies, 4 GB, 2560 x 1440, idle, --single --steps=0 --fullscreen --detail; one run each | 42 MP was 8.93 s (hand-off 3.81 s) before; 48 MP was refused. Speed follow-up open |
| 42 MP fullscreen zoom input to full-size detail drawn | No timing target; must admit with room | 12.23 s (one functional check) | Nov 5, zoom admission fix on bdde83e; existing DSC00264.ARW fixture copy, 7952 x 5304, 4 GB, 2560 x 1440; --single --steps=0 --fullscreen --detail --seconds=6; output/quick-library-check/zoom-detail-focused | Detail delivered; zero refusal, no speed claim |
| Same check: Single open / window responsiveness | No frame/timer interval >250 ms | Open 4.442 s; maximum frame gap 165 ms, timer block 174 ms | Same Nov 5 functional check; cold selected-photo preparation, Python fast suite running outside app tree | Responsiveness passed; timing is diagnostic only |
| Unedited-RAW SDR policy smoke check: Single open / ten steps | Existing responsiveness limit: no frame/timer interval >250 ms | Open 1.838 s; steps 0.081-11.034 s; max frame gap 176 ms, timer block 199 ms | Nov 6, parent `d05c673` with SDR policy changes; plain Electron 2560x1440, mixed fixture, HDR enabled, Python suite concurrent; `codebase/output/quick-library-check/raw-sdr/report.json` | Responsiveness passed; mixed cold/prepared navigation timings are diagnostic, not a speed comparison |
| Unedited RAW camera picture, Single input to presentation | — | 78–599 ms (seven RAWs, includes first open) | Nov 3, Batch 4a implementation `75f1de9` (run before commit, final small fixes covered by fast tests); mixed fixture copy, 90 s `--single`, default RAW/mezzanine filter; `codebase/output/quick-library-check/batch4a/report.json` | Baseline; no development for those camera-picture files |
| Required development, Single input to presentation | — | Edited ARWs 1.768–1.899 s; two DNGs without usable camera pictures 11.278–11.409 s | Same run; no ahead development | Baseline; required cold development still takes seconds |
| Batch 4a window responsiveness | No frame/timer interval >250 ms | Frame gap 4438 ms; timer block 62 ms; external peak 3.773 GB, settled 1.526 GB | Same run, 31 eligible files, ten Single steps; memory ceiling/target unchanged | Not met for frame gap; retained for Batch 4c |
| Stored screen preview: first / next SDR / HDR draw | about 100 ms | 226 / 115 / 162 ms | Oct 26, disposable restart | Not met |
| Cold non-RAW sharp draw (JPEG) | within 1 s (Steve, Oct 26) | 0.85–0.9 s | Oct 26, 8b64302 | Met |
| Fullscreen sharp draw, cold RAW (CR2) | — | 2.52 s | Oct 30 18:18, 2L1B8631.CR2 | Baseline |
| Fullscreen sharp draw stages: lease wait / pixel fetch / render / draw | — | 132 / 110 / 32 / 291 ms | same, n = 2 | Baseline |
| Stored scene pixel fetch (2560) | — | 65–150 ms | photo-library.md | Baseline |
| Graded Denoise sharp draw | 0.5 s (PRD open work) | about 0.57 s combined | Oct 26 | Not met |

## 5. Grade (editing)

<!-- grade-sweep-start -->
### 0.9.2 Grade control review (November 11, 2026)

**233 controls timed three times; 229 demonstrated the intended response and restoration in at least one view. 57 separate gesture checks were also timed. 92 satisfied all measured rendition/view/input checks.** This is response coverage, not picture-quality or release sign-off.

**Slowest:** raw edge colour expand: 13.64 s; raw highlight method: 13.26 s; lens focal: 6.33 s. Heavy RAW rebuilds are permitted exceptions. Ordinary editing (W11 post-W9): SDR HSL Show selection median 1.48 s (up to 1.96 s); SDR Match entire median 1.19 s (up to 1.44 s); denoise color: 0.98 s. Three-trial medians; older W1 timings include background drain and are upper bounds.

**Problems:** W9 fixed the roughly 200 ms anchor poll (`0dc12ce8`): Retouch reference medians now meet the combined allowance; Denoise retains a 26 ms excess. Film/lens drags remain below 20/s. W9's targeted detail is preserved below. Before that merge, W10 found smaller reference increases at SDR Vignette Centre Y (25 to 46 ms after reset) and native HDR Bias (34 to 56/59 ms); other pre-fix crossings are flagged below; these were not rerun after W9. W11 confirmed both misses after W9: SDR Show selection still rebuilds its CPU stage; Match spends its time in colour fitting. No product speed change was retained; see W11 findings below. **Fixed:** `38821253` percentage entry passed the app rerun (44% stored correctly); Push/Pull's real buttons passed both renditions/views.

**Untested:** remaining mode/profile fields, brush/gradient/Hue-mask parameters, complete Boolean authoring, perspective/custom geometry, repair move/list actions and preset I/O were not qualified within the bounded review. Missing view/input checks and the remaining actions in each gesture family are explicit below. Unchanged sampled crops are fixture exceptions where the other view demonstrated change/reset.

**W11 investigation, November 11, 2026 (`5359ea80`, after W9):** three trials
per rendition/view, 2560x1440 Electron, shared lock acquired with
`run_grade_batch.py`'s atomic acquisition/ownership helpers. Original comparison
and Match ran serially under one acquisition; a focused visible-selection
check used a second completed acquisition. No application code, pixels, cache
sizes or budgets changed. Raw reports/profiles and runner logs are in the main
checkout's `codebase/output/performance/grade-0-9-2/w11/`: `w11-match-before.json`,
`w11-hsl-profile.json`, `w11-profile.log`; an interrupted accidental duplicate
authoring launch is labelled superseded in `w11-hsl-before.json`.

The final HSL check selects built-in Red, rather than the authoring driver's
empty Custom recipe. HDR show: Fit 0.390-0.756 s, native 0.475-0.508 s; SDR
show: Fit 1.470-1.961 s, native 1.452-1.661 s. Hide: 0.019-0.033 s, with no
HSL sampling request. SDR sampling requests account for 1.426-1.729 s of
the whole wait; the cold Fit trial also includes about 0.23 s of UI/settlement
overhead. A standalone CPU profile of the same chart's Red selection explains
the repeated cost: about 1.14 s rebuilding the SDR stage (0.70 s highlight
compression, 0.40 s gamut mapping), plus roughly 0.33 s preparing/selecting
coverage and PNG/response overhead. This is CPU reconstruction, not a full
preview re-upload/recompile caused by visibility. Proposed follow-up: expose
the existing GPU HSL stage/coverage for the overlay, with independent overlay
pixel checks and budget accounting; that is larger than a safe release patch.
Reusing another cached overlay would add retained memory and needs an explicit
design within the existing allowance.

Match backend request time is 1.012-1.123 s warm, 1.300 s cold; the cold
source proxy costs 0.234 s. The fit renders 11 GPU candidates, including nine
exposure-refinement candidates. Exposure refinement costs 0.489-0.551 s,
neutral tonal fitting 0.164-0.215 s, and CPU certification 0.131-0.137 s;
the remaining stages build/score the target and merge the fit. GPU candidate
wait (included in those stages) is 0.226-0.283 s. Request completion to settled
picture adds about 0.06-0.14 s. This is genuinely colour-fit time; removing
preview scheduling cannot bring it below one second. Proposed follow-up:
profile repeated fit statistics/candidate scoring for reuse while preserving
the selected recipe and certification; do not reduce candidates or relax the
quality gate as a release shortcut. No small safe product fix was found.

Limits: under 1 s; pointwise Fit drags at least 20 presentations/s. A reference slowdown counts only above **25% and 20 ms together**. Met = measured checks passed; Not met (real problem) = measured limit crossed; Exception = stated reason; Untested = missing evidence.

| Control | Range | Fit (s) | 100% (s) | Fit drag (presentations/s) | Status / open check | Photo / commit |
| --- | --- | --- | --- | --- | --- | --- |
| commands / undo redo | Discrete / see inventory | 0.044-0.089 | 0.056-0.076 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-24mp.tiff / `8cfdb24a` |
| crop grid density | 2 to 16 | 0.014-0.014 | Not measured | Not measured / N/A | Untested: Driver could not finish; Driver error (see JSON); Typed input unverified; typed value differs from entered value; Missing Fit/100% check; Missing rendition | grade-24mp.tiff / `ab3d8f55` |
| crop guide | Discrete / see inventory | 0.014-0.014 | Not measured | Not measured / N/A | Untested: Missing Fit/100% check; Missing rendition | grade-24mp.tiff / `ab3d8f55` |
| black and white / aquas | -100 to 100 | 0.031-0.039 | 0.057-0.057 | 33.0-34.1 | Not met (real problem): Exposure reference over both 25% and 20 ms slower with effect active; Missing rendition | grade-24mp.tiff / `85950a7f` |
| black and white / blues | -100 to 100 | 0.026-0.035 | 0.052-0.062 | 32.1-32.8 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| black and white / greens | -100 to 100 | 0.026-0.043 | 0.050-0.050 | 32.3-34.6 | Untested: Missing rendition | grade-24mp.tiff / `85950a7f` |
| black and white / magentas | -100 to 100 | 0.026-0.026 | 0.050-0.050 | 31.5-31.5 | Untested: Missing rendition | grade-24mp.tiff / `85950a7f` |
| black and white / oranges | -100 to 100 | 0.033-0.033 | 0.051-0.051 | 31.8-32.2 | Untested: Missing rendition | grade-24mp.tiff / `85950a7f` |
| black and white / purples | -100 to 100 | 0.038-0.041 | 0.047-0.054 | 33.7-33.9 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| black and white / reds | -100 to 100 | 0.040-0.042 | 0.064-0.064 | 32.0-33.5 | Untested: Missing rendition | grade-24mp.tiff / `85950a7f` |
| black and white / yellows | -100 to 100 | 0.033-0.040 | 0.050-0.050 | 32.9-32.9 | Untested: Missing rendition | grade-24mp.tiff / `85950a7f` |
| black and white section enabled | Discrete / see inventory | 0.026-0.027 | 0.037-0.037 | Not measured / N/A | Untested: Missing rendition | grade-24mp.tiff / `85950a7f` |
| color grading / balance | -100 to 100 | 0.028-0.041 | 0.038-0.063 | 33.1-35.2 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| color grading / blending | 0 to 100 | 0.034-0.038 | 0.033-0.054 | 32.8-34.3 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| color grading / highlights / hue | 0 to 360 | 0.029-0.029 | 0.045-0.048 | Not measured / N/A | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| color grading / highlights / luminance ev | -1 to 1 | 0.026-0.028 | 0.052-0.052 | 32.7-33.1 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| color grading / highlights / saturation | 0 to 100 | 0.027-0.034 | 0.051-0.061 | Not measured / N/A | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| color grading / midtones / hue | 0 to 360 | 0.034-0.041 | 0.049-0.057 | Not measured / N/A | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| color grading / midtones / luminance ev | -1 to 1 | 0.027-0.029 | 0.036-0.049 | 33.9-34.9 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| color grading / midtones / saturation | 0 to 100 | 0.025-0.027 | 0.051-0.058 | Not measured / N/A | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| color grading / shadows / hue | 0 to 360 | 0.028-0.031 | 0.046-0.052 | Not measured / N/A | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| color grading / shadows / luminance ev | -1 to 1 | 0.029-0.040 | 0.047-0.064 | 32.5-32.9 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| color grading / shadows / saturation | 0 to 100 | 0.027-0.029 | 0.047-0.062 | Not measured / N/A | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| color grading section enabled | Discrete / see inventory | 0.024-0.032 | 0.043-0.047 | Not measured / N/A | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| detail / clarity amount | -100 to 100 | 0.031-0.036 | 0.062-0.065 | 31.6-34.9 | Not met (real problem): Exposure reference over both 25% and 20 ms slower with effect active | grade-24mp.tiff / `4f5a5e14` |
| detail / clarity radius percent | 0.2 to 3 | 0.026-0.034 | 0.052-0.060 | 31.9-33.3 | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset | grade-24mp.tiff / `4f5a5e14` |
| detail / microcontrast | -100 to 100 | 0.030-0.033 | 0.060-0.064 | 31.8-32.8 | Met (measured observations only) | grade-24mp.tiff / `4f5a5e14` |
| detail / sharpen amount | 0 to 200 | 0.034-0.039 | 0.045-0.054 | 30.9-33.7 | Not met (real problem): Exposure reference over both 25% and 20 ms slower with effect active; Fixture: sampled picture unchanged; Exception: native Detail judgement demonstrated change/reset; reduction at Fit hides fine sharpening. | grade-colour-chart.tiff / `05e34f85` |
| detail / sharpen radius px | 0.3 to 3 | 0.027-0.028 | 0.048-0.054 | 31.8-33.0 | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active | grade-colour-chart.tiff / `05e34f85`; grade-colour-chart.tiff / `8cfdb24a` |
| detail / sharpen threshold | 0 to 100 | 0.028-0.028 | 0.050-0.052 | 31.9-32.5 | Not met (real problem): Exposure reference over both 25% and 20 ms slower with effect active; Fixture: sampled picture unchanged; Exception: native Detail judgement demonstrated change/reset; reduction at Fit hides fine sharpening. | grade-colour-chart.tiff / `05e34f85` |
| detail / softness | 0 to 100 | 0.033-0.046 | 0.057-0.059 | 32.0-34.2 | Met (measured observations only) | grade-24mp.tiff / `4f5a5e14` |
| detail / texture amount | -100 to 100 | 0.030-0.037 | 0.051-0.052 | 30.4-31.3 | Not met (real problem): Exposure reference over both 25% and 20 ms slower with effect active | grade-24mp.tiff / `4f5a5e14` |
| detail section enabled | Discrete / see inventory | 0.137-0.146 | 0.143-0.149 | Not measured / N/A | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset | grade-24mp.tiff / `4f5a5e14` |
| film look / film resolution | 0 to 100 | 0.035-0.040 | 0.060-0.065 | 15.5-16.0 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / film stock | Discrete / see inventory | 0.046-0.057 | 0.060-0.063 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / grain amount | 0 to 100 | 0.041-0.047 | 0.061-0.066 | 15.2-15.8 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `4881e885` |
| film look / grain capture geometry | Discrete / see inventory | 0.035-0.035 | 0.054-0.065 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `8cfdb24a` |
| film look / grain chroma | 0 to 100 | 0.036-0.042 | 0.065-0.069 | 15.0-15.7 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / grain custom height mm | 1 to 500 | 0.041-0.046 | 0.065-0.067 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `4881e885` |
| film look / grain custom width mm | 1 to 500 | 0.038-0.044 | 0.054-0.064 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / grain enabled | Discrete / see inventory | 0.034-0.051 | 0.050-0.065 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / grain film format | Discrete / see inventory | 0.033-0.035 | 0.061-0.064 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / grain film type | Discrete / see inventory | 0.036-0.042 | 0.057-0.066 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / grain highlight response | 0 to 150 | 0.035-0.042 | 0.060-0.065 | 15.0-15.8 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / grain midtone response | 0 to 150 | 0.036-0.037 | 0.064-0.066 | 15.4-15.9 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / grain shadow response | 0 to 150 | 0.036-0.036 | 0.065-0.067 | 15.8-15.9 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / grain size | 0 to 100 | 0.034-0.036 | 0.064-0.067 | 15.7-16.0 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / grain softness | 0 to 100 | 0.038-0.040 | 0.065-0.065 | 15.7-16.3 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / grain view map | Discrete / see inventory | 0.042-0.046 | 0.065-0.069 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / halation amount | 0 to 100 | 0.033-0.042 | 0.065-0.071 | 15.0-15.8 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / halation enabled | Discrete / see inventory | 0.030-0.035 | 0.060-0.063 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / halation hue offset | -100 to 100 | 0.036-0.037 | 0.065-0.065 | 15.3-16.5 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / halation radius | 0 to 2 | 0.036-0.041 | 0.064-0.069 | 15.5-16.6 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / halation saturation | 0 to 100 | 0.031-0.048 | 0.062-0.066 | 15.2-16.1 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / halation view map | Discrete / see inventory | 0.048-0.054 | 0.055-0.059 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / highlight contrast | -100 to 100 | 0.041-0.060 | 0.065-0.065 | 0.0-0.0 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / lab levels | Discrete / see inventory | 0.042-0.075 | 0.065-0.065 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `8cfdb24a` |
| film look / lens filter | Discrete / see inventory | 0.036-0.042 | 0.277-0.281 | Not measured / N/A | Not met (real problem): Exposure reference over both 25% and 20 ms slower with effect active | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / lens size | 0.25 to 4 | 0.060-0.066 | 0.295-0.295 | 9.7-11.5 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / lens strength | 0.125 to 2 | 0.059-0.060 | 0.272-0.281 | 10.8-11.2 | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active; drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / look strength | 0 to 100 | 0.035-0.035 | 0.063-0.069 | 0.0-16.0 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / print contrast | -100 to 100 | 0.042-0.047 | 0.059-0.060 | 0.0-0.0 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / print exposure | -3 to 3 | 0.046-0.046 | 0.063-0.075 | 16.0-16.3 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `4881e885` |
| film look / print paper | Discrete / see inventory | 0.036-0.036 | 0.065-0.070 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / push pull | -2 to 2 | 0.046-0.047 | 0.060-0.065 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `4881e885` |
| film look / scan sharpening | 0 to 100 | 0.036-0.037 | 0.065-0.065 | 15.4-15.6 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `8cfdb24a` |
| film look / shadow contrast | -100 to 100 | 0.036-0.042 | 0.065-0.069 | 0.0-0.0 | Not met (real problem): Exposure reference over both 25% and 20 ms slower with effect active; drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / stock color | 0 to 100 | 0.035-0.035 | 0.065-0.071 | 15.4-15.6 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / stock exposure | -3 to 3 | 0.041-0.042 | 0.065-0.065 | 15.2-16.5 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / stock preflash | 0 to 100 | 0.036-0.036 | 0.061-0.065 | 15.0-15.8 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / stock print tint | -100 to 100 | 0.035-0.039 | 0.059-0.064 | 15.8-16.2 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / stock print warmth | -100 to 100 | 0.035-0.036 | 0.059-0.068 | 14.7-16.0 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / stock separation | -100 to 100 | 0.034-0.036 | 0.065-0.066 | 15.5-16.1 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look / stock tone | 0 to 100 | 0.029-0.035 | 0.060-0.066 | 15.7-15.7 | Not met (real problem): drag below 20 presentations/s; review whether pointwise | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| film look section enabled | Discrete / see inventory | 0.036-0.042 | 0.035-0.046 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `3507d48e`; grade-24mp.tiff / `4881e885` |
| hsl section enabled | Discrete / see inventory | 0.033-0.041 | 0.045-0.048 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `4f5a5e14` |
| vignette / amount | -100 to 100 | 0.033-0.035 | 0.050-0.051 | 32.2-34.4 | Exception (fixture; other view passed): Fixture: sampled picture unchanged; Fixture: sampled native crop unchanged; full-frame change/reset demonstrated. Native visual effect remains unqualified. | grade-24mp.tiff / `dbf9912e` |
| vignette / feather | 0 to 100 | 0.026-0.033 | 0.043-0.068 | 31.2-33.1 | Exception (fixture; other view passed): Fixture: sampled picture unchanged; Fixture: sampled native crop unchanged; full-frame change/reset demonstrated. Native visual effect remains unqualified. | grade-24mp.tiff / `dbf9912e` |
| vignette / highlight protection | 0 to 100 | 0.026-0.032 | 0.047-0.052 | 31.9-33.9 | Exception (fixture; other view passed): Fixture: sampled picture unchanged; Fixture: sampled native crop unchanged; full-frame change/reset demonstrated. Native visual effect remains unqualified. | grade-24mp.tiff / `dbf9912e` |
| vignette / midpoint | 0 to 100 | 0.034-0.047 | 0.047-0.051 | 32.9-33.8 | Exception (fixture; other view passed): Fixture: sampled picture unchanged; Fixture: sampled native crop unchanged; full-frame change/reset demonstrated. Native visual effect remains unqualified. | grade-24mp.tiff / `dbf9912e` |
| vignette / roundness | -100 to 100 | 0.030-0.042 | 0.051-0.053 | 31.4-32.5 | Exception (fixture; other view passed): Fixture: sampled picture unchanged; Fixture: sampled native crop unchanged; full-frame change/reset demonstrated. Native visual effect remains unqualified. | grade-24mp.tiff / `dbf9912e` |
| vignette / scale x | 25 to 300 | 0.026-0.032 | 0.048-0.052 | 31.5-33.9 | Exception (fixture; other view passed): Fixture: sampled picture unchanged; Fixture: sampled native crop unchanged; full-frame change/reset demonstrated. Native visual effect remains unqualified. | grade-24mp.tiff / `dbf9912e` |
| vignette / scale y | 25 to 300 | 0.031-0.039 | 0.039-0.059 | 32.4-32.8 | Exception (fixture; other view passed): Fixture: sampled picture unchanged; Fixture: sampled native crop unchanged; full-frame change/reset demonstrated. Native visual effect remains unqualified. | grade-24mp.tiff / `dbf9912e` |
| vignette section enabled | Discrete / see inventory | 0.025-0.031 | 0.043-0.051 | Not measured / N/A | Exception (fixture; other view passed): Fixture: sampled picture unchanged; Fixture: sampled native crop unchanged; full-frame change/reset demonstrated. Native visual effect remains unqualified. | grade-24mp.tiff / `dbf9912e` |
| curves / blue / add | Discrete / see inventory | 0.037-0.069 | 0.805-0.812 | Not measured / N/A | Untested: Canvas gesture diagnostic; use ordinary control reference rows for surrounding actions | grade-24mp.tiff / `4881e885` |
| curves / blue / drag | Discrete / see inventory | 0.019-0.031 | 0.764-0.769 | Not measured / N/A | Untested: Canvas gesture diagnostic; use ordinary control reference rows for surrounding actions | grade-24mp.tiff / `4881e885` |
| curves / blue / remove | Discrete / see inventory | 0.036-0.049 | 0.781-0.784 | Not measured / N/A | Untested: Canvas gesture diagnostic; use ordinary control reference rows for surrounding actions | grade-24mp.tiff / `4881e885` |
| curves / green / add | Discrete / see inventory | 0.040-0.047 | 0.789-0.794 | Not measured / N/A | Untested: Canvas gesture diagnostic; use ordinary control reference rows for surrounding actions | grade-24mp.tiff / `4881e885` |
| curves / green / drag | Discrete / see inventory | 0.031-0.038 | 0.759-0.770 | Not measured / N/A | Untested: Canvas gesture diagnostic; use ordinary control reference rows for surrounding actions | grade-24mp.tiff / `4881e885` |
| curves / green / remove | Discrete / see inventory | 0.037-0.046 | 0.778-0.785 | Not measured / N/A | Untested: Canvas gesture diagnostic; use ordinary control reference rows for surrounding actions | grade-24mp.tiff / `4881e885` |
| curves / luma / add | Discrete / see inventory | 0.038-0.040 | 0.790-0.793 | Not measured / N/A | Untested: Canvas gesture diagnostic; use ordinary control reference rows for surrounding actions | grade-24mp.tiff / `4881e885` |
| curves / luma / drag | Discrete / see inventory | 0.020-0.032 | 0.758-0.762 | Not measured / N/A | Untested: Canvas gesture diagnostic; use ordinary control reference rows for surrounding actions | grade-24mp.tiff / `4881e885` |
| curves / luma / remove | Discrete / see inventory | 0.039-0.068 | 0.776-0.780 | Not measured / N/A | Untested: Canvas gesture diagnostic; use ordinary control reference rows for surrounding actions | grade-24mp.tiff / `4881e885` |
| curves / red / add | Discrete / see inventory | 0.041-0.045 | 0.805-0.805 | Not measured / N/A | Untested: Canvas gesture diagnostic; use ordinary control reference rows for surrounding actions | grade-24mp.tiff / `4881e885` |
| curves / red / drag | Discrete / see inventory | 0.019-0.040 | 0.767-0.769 | Not measured / N/A | Untested: Canvas gesture diagnostic; use ordinary control reference rows for surrounding actions | grade-24mp.tiff / `4881e885` |
| curves / red / remove | Discrete / see inventory | 0.035-0.057 | 0.778-0.781 | Not measured / N/A | Untested: Canvas gesture diagnostic; use ordinary control reference rows for surrounding actions | grade-24mp.tiff / `4881e885` |
| denoise amount | 0 to 1 | 0.100-0.320 | 0.909-0.927 | 41.1-42.1 | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active; Typed input unverified; typed value differs from entered value | grade-24mp.tiff / `38cb95a1` |
| denoise bypass | Discrete / see inventory | 0.027-0.041 | 0.799-0.812 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `38cb95a1` |
| denoise coarse | 0 to 1 | 0.088-0.290 | 0.945-0.945 | Not measured / N/A | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active; Driver could not finish; Driver error (see JSON); Typed input unverified; typed value differs from entered value; Missing rendition | grade-24mp.tiff / `38cb95a1` |
| denoise color | 0 to 1 | 0.082-0.280 | 0.951-0.976 | Not measured / N/A | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active; Driver could not finish; Driver error (see JSON); Typed input unverified; typed value differs from entered value | grade-24mp.tiff / `38cb95a1` |
| denoise detail | 0 to 1 | 0.083-0.319 | 0.938-0.951 | 36.5-41.3 | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active; Typed input unverified; typed value differs from entered value | grade-24mp.tiff / `38cb95a1` |
| denoise fine | 0 to 1 | 0.054-0.281 | 0.940-0.945 | Not measured / N/A | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active; Driver could not finish; Driver error (see JSON); Typed input unverified; typed value differs from entered value | grade-24mp.tiff / `38cb95a1` |
| denoise finest | 0 to 1 | 0.051-0.284 | 0.906-0.963 | Not measured / N/A | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active; Driver could not finish; Driver error (see JSON); Typed input unverified; typed value differs from entered value | grade-24mp.tiff / `38cb95a1` |
| denoise luminance | 0 to 1 | 0.070-0.308 | 0.945-0.957 | Not measured / N/A | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active; Driver could not finish; Driver error (see JSON); Typed input unverified; typed value differs from entered value | grade-24mp.tiff / `38cb95a1` |
| denoise medium | 0 to 1 | 0.053-0.283 | 0.951-0.951 | Not measured / N/A | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active; Driver could not finish; Driver error (see JSON); Typed input unverified; typed value differs from entered value; Missing rendition | grade-24mp.tiff / `38cb95a1` |
| frame custom hex | Discrete / see inventory | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| frame custom swatch | Discrete / see inventory | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| geometry / crop handle apply | Discrete / see inventory | 0.338-0.338 | 0.197-0.197 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows; Needs investigation: gesture picture mismatch; Missing rendition; Driver: a full-frame crop corner is offscreen at 100%; unpanned pointer drag did not reach a handle. Fit drag and native ratio Apply passed. | grade-24mp.tiff / `8cfdb24a` |
| geometry / crop ratio apply | Discrete / see inventory | 0.293-0.293 | 0.401-0.401 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows; Missing rendition | grade-24mp.tiff / `8cfdb24a` |
| geometry / flip horizontal | Discrete / see inventory | 0.271-0.271 | 0.422-0.422 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows; Missing rendition | grade-24mp.tiff / `8cfdb24a` |
| geometry / flip vertical | Discrete / see inventory | 0.294-0.294 | 0.431-0.431 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows; Missing rendition | grade-24mp.tiff / `8cfdb24a` |
| geometry / rotate left | Discrete / see inventory | 0.212-0.212 | 0.416-0.416 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows; Missing rendition | grade-24mp.tiff / `8cfdb24a` |
| geometry / rotate right | Discrete / see inventory | 0.226-0.226 | 0.371-0.371 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows; Missing rendition | grade-24mp.tiff / `8cfdb24a` |
| geometry / straighten apply | Discrete / see inventory | 0.791-0.791 | 0.597-0.597 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows; Missing rendition | grade-24mp.tiff / `8cfdb24a` |
| hdr / bands / add remove | Discrete / see inventory | 0.039-0.039 | 0.052-0.052 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-24mp.tiff / `8cfdb24a` |
| hdr / bands / drag | Discrete / see inventory | 0.180-0.180 | 0.160-0.160 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-24mp.tiff / `8cfdb24a` |
| hdr / bands / keyboard vertical | Discrete / see inventory | 0.073-0.073 | 0.069-0.069 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-24mp.tiff / `8cfdb24a` |
| hdr / blacks | -100 to 100 | 0.032-0.032 | 0.816-0.816 | 35.0-35.0 | Untested: Typed input unverified | grade-24mp.tiff / `596419d9` |
| hdr / blue hue | -30 to 30 | 0.040-0.040 | 0.806-0.806 | 30.1-30.1 | Untested: Typed input unverified | grade-24mp.tiff / `89af21fb` |
| hdr / blue purity | -95 to 95 | 0.030-0.030 | 0.815-0.815 | 32.9-32.9 | Untested: Typed input unverified | grade-24mp.tiff / `89af21fb` |
| hdr / commands / tone bypass | Discrete / see inventory | 0.077-0.077 | 0.071-0.071 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-24mp.tiff / `8cfdb24a` |
| hdr / commands / tone reset undo | Discrete / see inventory | 0.073-0.073 | 0.074-0.074 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-24mp.tiff / `8cfdb24a` |
| hdr / contrast | -1 to 1 | 0.038-0.038 | 0.855-0.855 | 32.5-32.5 | Untested: Typed input unverified | grade-24mp.tiff / `596419d9` |
| hdr / contrast pivot | 0.02 to 1 | 0.035-0.035 | 0.766-0.766 | 34.0-34.0 | Untested: Typed input unverified | grade-24mp.tiff / `596419d9` |
| hdr / exposure | -4 to 4 | 0.038-0.038 | 0.806-0.806 | 33.3-33.3 | Untested: Typed input unverified | grade-24mp.tiff / `596419d9` |
| hdr / green hue | -30 to 30 | 0.054-0.054 | 0.815-0.815 | 31.7-31.7 | Untested: Typed input unverified | grade-24mp.tiff / `89af21fb` |
| hdr / green purity | -95 to 95 | 0.047-0.047 | 0.830-0.830 | 31.6-31.6 | Untested: Typed input unverified | grade-24mp.tiff / `89af21fb` |
| hdr / highlight compression attenuation | 0 to 90 | 0.051-0.051 | 0.054-0.054 | 33.0-33.0 | Met (measured observations only) | grade-24mp.tiff / `8cfdb24a` |
| hdr / highlight compression bias | -100 to 100 | 0.038-0.038 | 0.046-0.046 | 32.5-32.5 | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active | grade-24mp.tiff / `b5966e15` |
| hdr / highlight compression color handling | Discrete / see inventory | 0.049-0.049 | 0.058-0.058 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `b5966e15` |
| hdr / highlight compression manual peak nits | 100 to 100000 | 0.031-0.031 | 0.056-0.056 | 32.3-32.3 | Met (measured observations only) | grade-24mp.tiff / `8cfdb24a` |
| hdr / highlight compression mode | Discrete / see inventory | 0.030-0.030 | 0.049-0.049 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `b5966e15` |
| hdr / highlight compression peak detail | 0 to 100 | 0.035-0.035 | 0.053-0.053 | 31.3-31.3 | Met (measured observations only) | grade-24mp.tiff / `b5966e15` |
| hdr / highlight compression peak measurement | Discrete / see inventory | 0.042-0.042 | 0.040-0.040 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `b5966e15` |
| hdr / highlight compression softness | 0 to 100 | 0.033-0.033 | 0.044-0.044 | 31.3-31.3 | Met (measured observations only) | grade-24mp.tiff / `8cfdb24a` |
| hdr / highlight compression start nits | 100 to 4000 | 0.029-0.029 | 0.053-0.053 | 29.5-29.5 | Untested: Reset unverified | grade-24mp.tiff / `b5966e15` |
| hdr / highlight compression target nits | 200 to 10000 | 0.031-0.031 | 0.050-0.050 | 30.7-30.7 | Untested: Reset unverified | grade-24mp.tiff / `b5966e15` |
| hdr / highlight desaturation | 0 to 100 | 0.037-0.037 | 0.817-0.817 | 32.1-32.1 | Untested: Typed input unverified | grade-24mp.tiff / `89af21fb` |
| hdr / highlight desaturation start | 0.01 to 16 | 0.032-0.032 | 0.048-0.048 | 31.7-31.7 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| hdr / highlight section enabled | Discrete / see inventory | 0.029-0.029 | 0.045-0.045 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `b5966e15` |
| hdr / highlights | -100 to 100 | 0.028-0.028 | 0.044-0.044 | 32.3-32.3 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| hdr / highlights center | -8 to 8 | 0.027-0.027 | 0.050-0.050 | 35.6-35.6 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| hdr / highlights width | 0.5 to 12 | 0.029-0.029 | 0.052-0.052 | 33.7-33.7 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| hdr / midtones | -100 to 100 | 0.045-0.045 | 0.839-0.839 | 33.4-33.4 | Untested: Typed input unverified | grade-24mp.tiff / `596419d9` |
| hdr / midtones center | -8 to 8 | 0.027-0.027 | 0.038-0.038 | 31.5-31.5 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| hdr / midtones width | 0.5 to 12 | 0.035-0.035 | 0.849-0.849 | 35.0-35.0 | Untested: Typed input unverified | grade-24mp.tiff / `596419d9` |
| hdr / red hue | -30 to 30 | 0.035-0.035 | 0.820-0.820 | 31.9-31.9 | Untested: Typed input unverified | grade-24mp.tiff / `89af21fb` |
| hdr / red purity | -95 to 95 | 0.034-0.034 | 0.815-0.815 | 30.8-30.8 | Untested: Typed input unverified | grade-24mp.tiff / `89af21fb` |
| hdr / saturation | -1 to 1 | 0.034-0.034 | 0.810-0.810 | 32.3-32.3 | Untested: Typed input unverified | grade-24mp.tiff / `89af21fb` |
| hdr / shadow desaturation | 0 to 100 | 0.039-0.039 | 0.844-0.844 | 35.0-35.0 | Untested: Typed input unverified | grade-24mp.tiff / `89af21fb` |
| hdr / shadow desaturation start | 0.001 to 1 | 0.030-0.030 | 0.041-0.041 | 31.8-31.8 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| hdr / shadows | -100 to 100 | 0.037-0.037 | 0.898-0.898 | 33.8-33.8 | Untested: Typed input unverified | grade-24mp.tiff / `596419d9` |
| hdr / shadows center | -8 to 8 | 0.032-0.032 | 0.860-0.860 | 34.7-34.7 | Untested: Typed input unverified | grade-24mp.tiff / `596419d9` |
| hdr / shadows width | 0.5 to 12 | 0.045-0.045 | 0.806-0.806 | 32.4-32.4 | Untested: Typed input unverified | grade-24mp.tiff / `596419d9` |
| hdr / tint | -1 to 1 | 0.037-0.037 | 0.808-0.808 | 34.0-34.0 | Untested: Typed input unverified | grade-24mp.tiff / `89af21fb` |
| hdr / tint hue | -180 to 180 | 0.038-0.038 | 0.048-0.048 | 31.9-31.9 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| hdr / tint purity | 0 to 20 | 0.041-0.041 | 0.830-0.830 | 31.7-31.7 | Untested: Typed input unverified | grade-24mp.tiff / `89af21fb` |
| hdr / tone equalizer section enabled | Discrete / see inventory | 0.028-0.028 | 0.047-0.047 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `6a95bff6` |
| hdr / tone equalizer smoothing | 0 to 1 | 0.028-0.028 | 0.057-0.057 | 33.1-33.1 | Met (measured observations only) | grade-24mp.tiff / `6a95bff6` |
| hdr / vibrance | -1 to 1 | 0.038-0.038 | 0.825-0.825 | 32.5-32.5 | Untested: Typed input unverified | grade-24mp.tiff / `89af21fb` |
| hdr / white balance kelvin | 2000 to 12000 | 0.035-0.035 | 0.803-0.803 | 30.0-30.0 | Untested: Typed input unverified | grade-24mp.tiff / `89af21fb` |
| hsl / add | Discrete / see inventory | 0.101-0.501 | 0.115-0.524 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-colour-chart.tiff / `8cfdb24a` |
| hsl / custom add delete | Discrete / see inventory | 0.048-0.060 | 0.079-0.081 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-colour-chart.tiff / `8cfdb24a` |
| hsl / edge | -8 to 8 | 0.034-0.035 | 0.074-0.078 | 30.2-31.9 | Met (measured observations only) | grade-24mp.tiff / `4f5a5e14` |
| hsl / edge detail | 0 to 100 | 0.032-0.040 | 0.071-0.073 | 29.7-31.1 | Met (measured observations only) | grade-24mp.tiff / `4f5a5e14` |
| hsl / edge feather | 0 to 16 | 0.041-0.041 | 0.075-0.076 | 30.7-31.9 | Not met (real problem): Exposure reference over both 25% and 20 ms slower with effect active | grade-24mp.tiff / `4f5a5e14` |
| hsl / feather | 1 to 90 | 0.032-0.040 | 0.069-0.070 | 27.7-31.4 | Not met (real problem): Exposure reference over both 25% and 20 ms slower with effect active | grade-24mp.tiff / `4f5a5e14` |
| hsl / hue | -180 to 180 | 0.053-0.053 | 0.069-0.071 | 29.4-30.2 | Met (measured observations only) | grade-24mp.tiff / `4f5a5e14` |
| hsl / luminance | -2 to 2 | 0.037-0.056 | 0.071-0.073 | 29.8-31.0 | Met (measured observations only) | grade-24mp.tiff / `4f5a5e14` |
| hsl / opacity | 0 to 1 | 0.032-0.041 | 0.069-0.070 | 30.0-31.4 | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Typed input unverified; typed value differs from entered value | grade-24mp.tiff / `4f5a5e14` |
| hsl / pick | Discrete / see inventory | 0.103-0.515 | 0.113-0.532 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-colour-chart.tiff / `8cfdb24a` |
| hsl / saturation | -100 to 100 | 0.041-0.044 | 0.073-0.074 | 29.7-31.0 | Met (measured observations only) | grade-24mp.tiff / `4f5a5e14` |
| hsl / selection toggle | Discrete / built-in Red channel | 0.390-1.961 | 0.475-1.661 | Not measured / N/A | Not met: SDR show exceeds 1 s; HDR show meets; hide 0.019-0.033 s. Decoded overlay/state and photograph restoration verified; surrounding Exposure references not measured | grade-colour-chart.tiff / `5359ea80`, November 11 W11 |
| hsl / subtract | Discrete / see inventory | 0.091-0.512 | 0.111-0.519 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-colour-chart.tiff / `8cfdb24a` |
| hsl / uniformity | 0 to 100 | 0.034-0.046 | 0.072-0.075 | 30.4-30.9 | Met (measured observations only) | grade-24mp.tiff / `4f5a5e14` |
| hsl / width | 1 to 180 | 0.038-0.046 | 0.071-0.074 | 28.7-29.3 | Met (measured observations only) | grade-24mp.tiff / `4f5a5e14` |
| lens aperture | 0.1 to 128 | 6.024-6.024 | Not measured | Not measured / N/A | Exception (heavy RAW; remaining gaps listed): Gesture only; surrounding Exposure references are in value-control rows; settled preview at or over 1 second; Typed input unverified; Missing Fit/100% check; Missing rendition; Heavy real-RAW reconstruction/re-development; owner allows waits over one second. Other missing checks remain open. | grade-review-raw.ARW / `4881e885` |
| lens ca | Discrete / see inventory | 5.867-5.867 | Not measured | Not measured / N/A | Exception (heavy RAW; remaining gaps listed): Gesture only; surrounding Exposure references are in value-control rows; settled preview at or over 1 second; Missing Fit/100% check; Missing rendition; Heavy real-RAW reconstruction/re-development; owner allows waits over one second. Other missing checks remain open. | grade-review-raw.ARW / `4881e885` |
| lens distance | 0.01 to 1000000 | 6.110-6.110 | Not measured | Not measured / N/A | Exception (heavy RAW; remaining gaps listed): Gesture only; surrounding Exposure references are in value-control rows; settled preview at or over 1 second; Typed input unverified; Missing Fit/100% check; Missing rendition; Heavy real-RAW reconstruction/re-development; owner allows waits over one second. Other missing checks remain open. | grade-review-raw.ARW / `4881e885` |
| lens distortion | Discrete / see inventory | 6.174-6.174 | Not measured | Not measured / N/A | Exception (heavy RAW; remaining gaps listed): Gesture only; surrounding Exposure references are in value-control rows; settled preview at or over 1 second; Missing Fit/100% check; Missing rendition; Heavy real-RAW reconstruction/re-development; owner allows waits over one second. Other missing checks remain open. | grade-review-raw.ARW / `4881e885` |
| lens focal | 0.1 to 2000 | 6.334-6.334 | Not measured | Not measured / N/A | Exception (heavy RAW; remaining gaps listed): Gesture only; surrounding Exposure references are in value-control rows; settled preview at or over 1 second; Typed input unverified; Missing Fit/100% check; Missing rendition; Heavy real-RAW reconstruction/re-development; owner allows waits over one second. Other missing checks remain open. | grade-review-raw.ARW / `4881e885` |
| lens mode | Discrete / see inventory | 4.153-4.153 | Not measured | Not measured / N/A | Exception (heavy RAW; remaining gaps listed): Gesture only; surrounding Exposure references are in value-control rows; settled preview at or over 1 second; Missing Fit/100% check; Missing rendition; Heavy real-RAW reconstruction/re-development; owner allows waits over one second. Other missing checks remain open. | grade-review-raw.ARW / `4881e885` |
| lens profile | Discrete / see inventory | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| lens profile search | Discrete / see inventory | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| lens vignetting | Discrete / see inventory | 6.036-6.036 | Not measured | Not measured / N/A | Exception (heavy RAW; remaining gaps listed): Gesture only; surrounding Exposure references are in value-control rows; settled preview at or over 1 second; Missing Fit/100% check; Missing rendition; Heavy real-RAW reconstruction/re-development; owner allows waits over one second. Other missing checks remain open. | grade-review-raw.ARW / `4881e885` |
| local adjustments /  | 0 to 100 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| local exposure | -8 to 8 | 0.034-0.040 | 0.048-0.060 | 35.8-44.7 | Untested: Reset unverified; Driver compared mask preview before the first grade edit with the photograph after it; editing intentionally hides the mask. Photo-to-photo native rerun restores exactly. | grade-24mp.tiff / `5f7250c4`; grade-24mp.tiff / `8cfdb24a` |
| local opacity | 0 to 1 | 0.029-0.036 | 0.051-0.053 | 32.7-34.6 | Untested: Typed input unverified; typed value differs from entered value | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local overlay color | Discrete / see inventory | 0.028-0.030 | 0.040-0.043 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / author brush | Discrete / see inventory | 0.221-0.239 | Not measured | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows; Missing Fit/100% check; Missing rendition | grade-24mp.tiff / `8cfdb24a` |
| local / author linear gradient | Discrete / see inventory | 0.166-0.167 | Not measured | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows; Missing Fit/100% check; Missing rendition | grade-24mp.tiff / `8cfdb24a` |
| local / author luminance range | Discrete / see inventory | 0.123-0.132 | Not measured | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows; Missing Fit/100% check; Missing rendition | grade-24mp.tiff / `8cfdb24a` |
| local / author path | Discrete / see inventory | 0.159-0.174 | Not measured | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows; Reset unverified; Missing Fit/100% check; Missing rendition | grade-24mp.tiff / `8cfdb24a` |
| local / blacks | -2 to 2 | 0.040-0.048 | 0.047-0.052 | 33.2-40.7 | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / contrast | -2 to 2 | 0.030-0.042 | 0.057-0.059 | 34.5-36.2 | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / detail / clarity amount | -100 to 100 | 0.033-0.036 | 0.063-0.068 | 34.1-36.1 | Not met (real problem): Exposure reference over both 25% and 20 ms slower with effect active | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / detail / clarity radius percent | 0.2 to 3 | 0.059-0.064 | 0.077-0.084 | 36.9-40.3 | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / detail / sharpen amount | 0 to 200 | 0.031-0.037 | 0.077-0.085 | 34.5-42.3 | Not met (real problem): Exposure reference over both 25% and 20 ms slower with effect active; Fixture: sampled picture unchanged; Driver error (see JSON); Exception: native Detail judgement demonstrated change/reset; reduction at Fit hides fine sharpening. | grade-24mp.tiff / `5f7250c4`; grade-24mp.tiff / `8cfdb24a` |
| local / detail / sharpen radius px | 0.3 to 3 | 0.059-0.061 | 0.073-0.082 | 32.6-34.9 | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active; Reset unverified | grade-24mp.tiff / `5f7250c4`; grade-colour-chart.tiff / `8cfdb24a` |
| local / detail / sharpen threshold | 0 to 100 | 0.057-0.060 | 0.075-0.086 | 32.2-33.8 | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active; Fixture: sampled picture unchanged; Exception: native Detail judgement demonstrated change/reset; reduction at Fit hides fine sharpening. | grade-24mp.tiff / `5f7250c4`; grade-colour-chart.tiff / `8cfdb24a` |
| local / detail / texture amount | -100 to 100 | 0.027-0.037 | 0.047-0.062 | 33.6-50.3 | Not met (real problem): Exposure reference over both 25% and 20 ms slower with effect active | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / duplicate delete | Discrete / see inventory | 0.027-0.032 | Not measured | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows; Missing Fit/100% check; Missing rendition | grade-24mp.tiff / `8cfdb24a` |
| local / highlights | -2 to 2 | 0.030-0.036 | 0.038-0.054 | 35.5-35.6 | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / hsl / feather | 1 to 90 | 0.041-0.042 | 0.068-0.072 | 29.0-29.3 | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / hsl / hue | -180 to 180 | 0.046-0.053 | 0.070-0.076 | 29.3-29.6 | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / hsl / luminance | -2 to 2 | 0.041-0.047 | 0.065-0.072 | 30.1-30.3 | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / hsl / opacity | 0 to 1 | 0.046-0.048 | 0.072-0.073 | 28.9-29.9 | Untested: Typed input unverified; typed value differs from entered value | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / hsl / saturation | -100 to 100 | 0.039-0.042 | 0.069-0.074 | 29.5-30.5 | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / hsl / uniformity | 0 to 100 | 0.041-0.044 | 0.074-0.077 | 29.3-30.2 | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / hsl / width | 1 to 180 | 0.042-0.047 | 0.065-0.082 | 28.9-29.2 | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / invert | Discrete / see inventory | 0.053-0.054 | Not measured | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows; Missing Fit/100% check; Missing rendition | grade-24mp.tiff / `8cfdb24a` |
| local / midtones | -2 to 2 | 0.034-0.034 | 0.056-0.066 | 33.5-35.9 | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / saturation | -1 to 3 | 0.027-0.035 | 0.056-0.056 | 35.8-35.8 | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / shadows | -2 to 2 | 0.033-0.033 | 0.055-0.057 | 34.7-35.0 | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / tint | -2 to 2 | 0.038-0.038 | 0.052-0.055 | 35.4-37.5 | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / vibrance | -1 to 3 | 0.032-0.035 | 0.037-0.058 | 33.5-41.4 | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| local / white balance kelvin | 1000 to 25000 | 0.033-0.036 | 0.052-0.060 | 32.8-34.9 | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| mask / brush flow | 1 to 100 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| mask / brush hardness | 0 to 100 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| mask / brush opacity | 1 to 100 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| mask / brush radius | 0.002 to 0.2 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| mask / edge | -8 to 8 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| mask / edge detail | 0 to 100 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| mask / edge feather | 0 to 16 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| mask / feather softness | 0 to 100 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| mask / gradient fan | -100 to 100 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| mask / hue center | 0 to 360 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| mask / hue smoothness | 1 to 90 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| mask / hue width | 1 to 180 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| mask / mask feather | 0 to 100 | 0.035-0.047 | 0.063-0.077 | 35.0-37.5 | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| mask / mask opacity | 0 to 100 | 0.027-0.033 | 0.051-0.059 | 38.3-41.7 | Met (measured observations only) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| mask / mask shift edge | -100 to 100 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| mask / range / Dark fade / 0 | -24 to 24 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| mask / range / Dark full / 1 | -24 to 24 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| mask / range / Light fade / 3 | -24 to 24 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| mask / range / Light full / 2 | -24 to 24 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| mask / range / Lower reference nit edge / 0 | -10.987264012072538 to 5.622376462364273 | 0.029-0.053 | 0.067-0.075 | 0.0-0.0 | Not met (real problem): Driver could not finish; drag below 20 presentations/s; review whether pointwise; Driver error (see JSON) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| mask / range / Lower refined edge / 0 | 0 to 1 | 0.041-0.042 | 0.071-0.071 | 0.0-0.0 | Not met (real problem): Driver could not finish; drag below 20 presentations/s; review whether pointwise; Driver error (see JSON) | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| mask / range / Upper reference nit edge / 1 | -10.987264012072538 to 5.622376462364273 | 0.043-0.053 | 0.065-0.097 | 0.0-0.0 | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active; drag below 20 presentations/s; review whether pointwise; Driver error (see JSON) | grade-24mp.tiff / `5f7250c4`; grade-colour-chart.tiff / `8cfdb24a` |
| mask / range / Upper refined edge / 1 | 0 to 1 | 0.027-0.045 | 0.078-0.080 | 0.0-0.0 | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active; Fixture: sampled picture unchanged; Driver could not finish; drag below 20 presentations/s; review whether pointwise; Driver error (see JSON); Fixture/prerequisite inconclusive: no sampled difference is not a demonstrated app defect; consult W10 chart rerun. | grade-24mp.tiff / `5f7250c4`; grade-colour-chart.tiff / `8cfdb24a` |
| mask / saturation floor | 0 to 100 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| perspective horizontal | -100 to 100 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| perspective rotate | -45 to 45 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| perspective vertical | -100 to 100 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| photo border color | Discrete / see inventory | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| photo border enabled | Discrete / see inventory | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| photo border slider | 0 to 50 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| photo border unit | Discrete / see inventory | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| photo border value | 0 to  | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| photo frame color | Discrete / see inventory | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| photo frame enabled | Discrete / see inventory | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| photo frame slider | 0 to 50 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| photo frame unit | Discrete / see inventory | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| photo frame value | 0 to  | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| photo framing enabled | Discrete / see inventory | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| raw edge colour expand | 0 to 3 | 13.642-13.642 | Not measured | Not measured / N/A | Exception (heavy RAW; remaining gaps listed): settled preview at or over 1 second; Missing Fit/100% check; Missing rendition; Heavy real-RAW reconstruction/re-development; owner allows waits over one second. Other missing checks remain open. | grade-review-raw.ARW / `4881e885` |
| raw highlight method | Discrete / see inventory | 13.257-13.257 | Not measured | Not measured / N/A | Exception (heavy RAW; remaining gaps listed): settled preview at or over 1 second; Missing Fit/100% check; Missing rendition; Heavy real-RAW reconstruction/re-development; owner allows waits over one second. Other missing checks remain open. | grade-review-raw.ARW / `4881e885` |
| raw highlight threshold | 0.5 to 1.5 | 6.127-6.127 | Not measured | 0.0-0.0 | Exception (heavy RAW; remaining gaps listed): settled preview at or over 1 second; Missing Fit/100% check; Missing rendition; Heavy real-RAW reconstruction/re-development; owner allows waits over one second. Other missing checks remain open. | grade-review-raw.ARW / `4881e885` |
| retouch feather | 0 to 100 | 0.314-0.624 | 0.278-0.617 | Not measured / N/A | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active; Fixture: sampled picture unchanged; Fixture: method pairs can coincide on uniform donors. Marked, separate repairs and Standard versus Original Texture are the qualifying rerun; no disconnected control is established. Fixture: native defect/edge probes changed and reset; Fit downsampling hides the small repair-setting difference. | grade-24mp.tiff / `a8d1b318`; grade-retouch-defects.tiff / `8cfdb24a` |
| retouch hardness | 0 to 100 | 0.331-0.709 | 0.270-0.600 | Not measured / N/A | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active; Fixture: sampled picture unchanged; Driver could not finish; Driver error (see JSON); Typed input unverified; typed value differs from entered value; Fixture: method pairs can coincide on uniform donors. Marked, separate repairs and Standard versus Original Texture are the qualifying rerun; no disconnected control is established. Fixture: native defect/edge probes changed and reset; Fit downsampling hides the small repair-setting difference. | grade-24mp.tiff / `a8d1b318`; grade-retouch-defects.tiff / `8cfdb24a` |
| retouch method | Discrete / see inventory | 0.324-0.600 | 0.274-0.628 | Not measured / N/A | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active; Fixture: sampled picture unchanged; Fixture: method pairs can coincide on uniform donors. Marked, separate repairs and Standard versus Original Texture are the qualifying rerun; no disconnected control is established. Fixture: native defect/edge probes changed and reset; Fit downsampling hides the small repair-setting difference. | grade-24mp.tiff / `a8d1b318`; grade-retouch-defects.tiff / `8cfdb24a` |
| retouch opacity | 0 to 100 | 0.333-0.617 | 0.265-0.624 | Not measured / N/A | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active | grade-24mp.tiff / `a8d1b318` |
| retouch size | 1 to 1024 | 0.332-0.653 | 0.307-0.690 | Not measured / N/A | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active | grade-24mp.tiff / `a8d1b318` |
| retouch texture | 0 to 100 | 0.349-0.603 | 0.265-0.624 | Not measured / N/A | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Exposure reference over both 25% and 20 ms slower with effect active; Fixture: sampled picture unchanged; Fixture: method pairs can coincide on uniform donors. Marked, separate repairs and Standard versus Original Texture are the qualifying rerun; no disconnected control is established. Fixture: native defect/edge probes changed and reset; Fit downsampling hides the small repair-setting difference. | grade-24mp.tiff / `a8d1b318`; grade-retouch-defects.tiff / `8cfdb24a` |
| retouch / create remove / clone | Discrete / see inventory | 0.606-0.606 | Not measured | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows; Missing Fit/100% check; Missing rendition | grade-retouch-defects.tiff / `8cfdb24a` |
| retouch / create remove / heal | Discrete / see inventory | 0.604-0.604 | Not measured | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows; Missing Fit/100% check; Missing rendition | grade-retouch-defects.tiff / `8cfdb24a` |
| retouch / create remove / inpaint | Discrete / see inventory | 0.620-0.620 | Not measured | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows; Missing Fit/100% check; Missing rendition | grade-retouch-defects.tiff / `8cfdb24a` |
| retouch / repair bypass | Discrete / see inventory | 0.318-0.318 | Not measured | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows; Reset unverified; Missing Fit/100% check; Missing rendition; Driver baseline included the active Retouch cursor; clicking the list moves the pointer off the photo. Repair enabled-state returned, but clean-picture reset was not captured. | grade-retouch-defects.tiff / `8cfdb24a` |
| sdr tone equalizer band value | -2 to 2 | 0.031-0.031 | 0.056-0.056 | 31.4-31.4 | Untested: Missing rendition | grade-24mp.tiff / `6a95bff6` |
| sdr / bands / add remove | Discrete / see inventory | 0.039-0.039 | 0.048-0.048 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-24mp.tiff / `6a95bff6` |
| sdr / bands / drag | Discrete / see inventory | 0.178-0.178 | 0.189-0.189 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-24mp.tiff / `6a95bff6` |
| sdr / bands / keyboard vertical | Discrete / see inventory | 0.050-0.050 | 0.067-0.067 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-24mp.tiff / `6a95bff6` |
| sdr / bands / match hdr | Discrete / see inventory | 0.059-0.059 | 0.061-0.061 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-24mp.tiff / `6a95bff6` |
| sdr / blacks | -100 to 100 | 0.029-0.029 | 0.073-0.073 | 34.5-34.5 | Untested: Latest rerun incomplete: sdr-tone-settled.json; early first-exact observation; complete-settlement rerun required; Typed input unverified | grade-24mp.tiff / `d5bd061e` |
| sdr / blue hue | -30 to 30 | 0.051-0.051 | 0.850-0.850 | 33.2-33.2 | Untested: Typed input unverified | grade-24mp.tiff / `888364f4` |
| sdr / blue purity | -95 to 95 | 0.049-0.049 | 0.811-0.811 | 31.5-31.5 | Untested: Typed input unverified | grade-24mp.tiff / `888364f4` |
| sdr / commands / tone bypass | Discrete / see inventory | 0.043-0.043 | 0.066-0.066 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-24mp.tiff / `8cfdb24a` |
| sdr / commands / tone reset undo | Discrete / see inventory | 0.075-0.075 | 0.069-0.069 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-24mp.tiff / `8cfdb24a` |
| sdr / contrast | -1 to 1 | 0.051-0.051 | 0.073-0.073 | 34.9-34.9 | Untested: Latest rerun incomplete: sdr-tone-settled.json; early first-exact observation; complete-settlement rerun required; Typed input unverified | grade-24mp.tiff / `d5bd061e` |
| sdr / contrast pivot | 0.02 to 0.98 | 0.047-0.047 | 0.082-0.082 | 34.2-34.2 | Untested: Latest rerun incomplete: sdr-tone-settled.json; early first-exact observation; complete-settlement rerun required; Reset unverified; Typed input unverified | grade-24mp.tiff / `d5bd061e` |
| sdr / exposure | -4 to 4 | 0.039-0.039 | 0.072-0.072 | 31.0-31.0 | Untested: Latest rerun incomplete: sdr-tone-settled.json; early first-exact observation; complete-settlement rerun required; Typed input unverified | grade-24mp.tiff / `d5bd061e` |
| sdr / green hue | -30 to 30 | 0.050-0.050 | 0.852-0.852 | 29.0-29.0 | Untested: Typed input unverified | grade-24mp.tiff / `888364f4` |
| sdr / green purity | -95 to 95 | 0.040-0.040 | 0.890-0.890 | 33.8-33.8 | Untested: Typed input unverified | grade-24mp.tiff / `888364f4` |
| sdr / highlight compression attenuation | 0 to 90 | 0.034-0.034 | 0.035-0.035 | 32.9-32.9 | Met (measured observations only) | grade-24mp.tiff / `b5966e15` |
| sdr / highlight compression bias | -100 to 100 | 0.028-0.028 | 0.059-0.059 | 30.6-30.6 | Met (measured observations only) | grade-24mp.tiff / `b5966e15` |
| sdr / highlight compression color handling | Discrete / see inventory | 0.040-0.040 | 0.041-0.041 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `b5966e15` |
| sdr / highlight compression manual peak percent | 100 to 10000 | 0.031-0.031 | 0.051-0.051 | 32.2-32.2 | Met (measured observations only) | grade-24mp.tiff / `b5966e15` |
| sdr / highlight compression mode | Discrete / see inventory | 0.035-0.035 | 0.059-0.059 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `b5966e15` |
| sdr / highlight compression peak detail | 0 to 100 | 0.032-0.032 | 0.052-0.052 | 32.8-32.8 | Met (measured observations only) | grade-24mp.tiff / `b5966e15` |
| sdr / highlight compression peak measurement | Discrete / see inventory | 0.041-0.041 | 0.055-0.055 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `b5966e15` |
| sdr / highlight compression softness | 0 to 100 | 0.029-0.029 | 0.051-0.051 | 30.1-30.1 | Met (measured observations only) | grade-24mp.tiff / `b5966e15` |
| sdr / highlight compression start percent | 1 to 99 | 0.039-0.039 | 0.046-0.046 | 31.5-31.5 | Exception (fixture; other view passed): Fixture: sampled picture unchanged; Fixture/prerequisite: prepared HDR Fit with manual headroom and Start 2% demonstrated change/reset. Original sampled conditions stayed unchanged; this does not qualify their native visual effect. | grade-hdr-pattern.tiff / `8cfdb24a` |
| sdr / highlight desaturation | 0 to 100 | 0.040-0.040 | 0.895-0.895 | 34.2-34.2 | Untested: Typed input unverified | grade-24mp.tiff / `888364f4` |
| sdr / highlight desaturation start | 0.01 to 0.99 | 0.035-0.035 | 0.056-0.056 | 31.9-31.9 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| sdr / highlight section enabled | Discrete / see inventory | 0.029-0.029 | 0.050-0.050 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `b5966e15` |
| sdr / highlights | -100 to 100 | 0.032-0.032 | 0.062-0.062 | 32.8-32.8 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| sdr / highlights center | -8 to 8 | 0.027-0.027 | 0.062-0.062 | 36.5-36.5 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| sdr / highlights width | 0.5 to 12 | 0.029-0.029 | 0.053-0.053 | 33.5-33.5 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| sdr / match entire | Discrete / HDR exposure +0.15, saturation 0 | 1.117-1.442 | 1.103-1.146 | Not measured / N/A | Not met: colour fit itself exceeds 1 s; changed picture and revert verified in both views | grade-24mp.tiff / `5359ea80`, November 11 W11 |
| sdr / midtones | -100 to 100 | 0.052-0.052 | 0.082-0.082 | 32.0-32.0 | Untested: early first-exact observation; complete-settlement rerun required; Typed input unverified | grade-24mp.tiff / `d5bd061e` |
| sdr / midtones center | -8 to 8 | 0.027-0.027 | 0.053-0.053 | 31.0-31.0 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| sdr / midtones width | 0.5 to 12 | 0.055-0.055 | 0.071-0.071 | 31.1-31.1 | Untested: early first-exact observation; complete-settlement rerun required; Typed input unverified | grade-24mp.tiff / `d5bd061e` |
| sdr / red hue | -30 to 30 | 0.054-0.054 | 0.890-0.890 | 30.3-30.3 | Untested: Typed input unverified | grade-24mp.tiff / `888364f4` |
| sdr / red purity | -95 to 95 | 0.053-0.053 | 0.902-0.902 | 32.7-32.7 | Untested: Typed input unverified | grade-24mp.tiff / `888364f4` |
| sdr / saturation | -1 to 1 | 0.044-0.044 | 0.896-0.896 | 32.5-32.5 | Untested: Typed input unverified | grade-24mp.tiff / `888364f4` |
| sdr / shadow desaturation | 0 to 100 | 0.036-0.036 | 0.816-0.816 | 33.5-33.5 | Untested: Typed input unverified | grade-24mp.tiff / `888364f4` |
| sdr / shadow desaturation start | 0.001 to 1 | 0.039-0.039 | 0.052-0.052 | 32.0-32.0 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| sdr / shadows | -100 to 100 | 0.034-0.034 | 0.074-0.074 | 30.1-30.1 | Untested: Latest rerun incomplete: sdr-tone-settled.json; early first-exact observation; complete-settlement rerun required; Typed input unverified | grade-24mp.tiff / `d5bd061e` |
| sdr / shadows center | -8 to 8 | 0.043-0.043 | 0.064-0.064 | 32.5-32.5 | Untested: Latest rerun incomplete: sdr-tone-settled.json; early first-exact observation; complete-settlement rerun required; Typed input unverified | grade-24mp.tiff / `d5bd061e` |
| sdr / shadows width | 0.5 to 12 | 0.030-0.030 | 0.072-0.072 | 32.0-32.0 | Untested: early first-exact observation; complete-settlement rerun required; Typed input unverified | grade-24mp.tiff / `d5bd061e` |
| sdr / tint | -1 to 1 | 0.038-0.038 | 0.886-0.886 | 32.8-32.8 | Untested: Typed input unverified | grade-24mp.tiff / `888364f4` |
| sdr / tint hue | -180 to 180 | 0.034-0.034 | 0.053-0.053 | 31.5-31.5 | Met (measured observations only) | grade-colour-chart.tiff / `05e34f85` |
| sdr / tint purity | 0 to 20 | 0.051-0.051 | 0.854-0.854 | 34.4-34.4 | Untested: Typed input unverified | grade-24mp.tiff / `888364f4` |
| sdr / tone equalizer section enabled | Discrete / see inventory | 0.030-0.030 | 0.036-0.036 | Not measured / N/A | Met (measured observations only) | grade-24mp.tiff / `6a95bff6` |
| sdr / tone section enabled | Discrete / see inventory | Not measured | Not measured | Not measured / N/A | Untested: Invalid: overlapping GPU drivers after non-atomic PowerShell directory creation on November 11; excluded from timing acceptance; Missing Fit/100% check; Missing rendition | grade-24mp.tiff / `c3b5a65e` |
| sdr / vibrance | -1 to 1 | 0.032-0.032 | 0.847-0.847 | 34.8-34.8 | Untested: Typed input unverified | grade-24mp.tiff / `888364f4` |
| sdr / white balance kelvin | 2000 to 12000 | 0.035-0.035 | 0.873-0.873 | 30.6-30.6 | Untested: Typed input unverified | grade-24mp.tiff / `888364f4` |
| shared / false color band anchor | Discrete / see inventory | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| shared / false color ceiling nits | Discrete / see inventory | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| shared / geometry / custom ratio / height | 0.01 to  | 0.013-0.013 | Not measured | Not measured / N/A | Untested: Fixture: sampled picture unchanged; Typed input unverified; Missing Fit/100% check; Missing rendition; Fixture: ratio constraints do not change committed pixels until a crop is authored and Apply is pressed; use the committed crop gesture row. | grade-24mp.tiff / `ab3d8f55` |
| shared / geometry / custom ratio / width | 0.01 to  | 0.011-0.011 | Not measured | Not measured / N/A | Untested: Fixture: sampled picture unchanged; Typed input unverified; Missing Fit/100% check; Missing rendition; Fixture: ratio constraints do not change committed pixels until a crop is authored and Apply is pressed; use the committed crop gesture row. | grade-24mp.tiff / `ab3d8f55` |
| shared / geometry / ratio mode | Discrete / see inventory | 0.014-0.014 | Not measured | Not measured / N/A | Untested: Fixture: sampled picture unchanged; Missing Fit/100% check; Missing rendition; Fixture: ratio constraints do not change committed pixels until a crop is authored and Apply is pressed; use the committed crop gesture row. | grade-24mp.tiff / `ab3d8f55` |
| shared / geometry / straighten angle | -45 to 45 | Not measured | Not measured | Not measured / N/A | Untested: Driver could not finish; Driver error (see JSON); Needs three trials; Reset unverified; Typed input unverified; Missing Fit/100% check; Missing rendition | grade-24mp.tiff / `ab3d8f55` |
| shared / local adjustments enabled | Discrete / see inventory | 0.023-0.047 | 0.041-0.048 | Not measured / N/A | Untested: Reset unverified | grade-24mp.tiff / `4881e885`; grade-24mp.tiff / `5f7250c4` |
| shared / overlay mode | Discrete / see inventory | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| shared / overlay opacity | 0.1 to 1 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| shared / overlay threshold | 10 to 4000 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| tone equalizer band value | -2 to 2 | 0.034-0.034 | 0.054-0.054 | 31.5-31.5 | Untested: Typed input unverified; Missing rendition | grade-24mp.tiff / `6a95bff6` |
| vignette center x | 0 to 100 | 0.026-0.052 | 0.039-0.048 | Not measured / N/A | Untested: Typed input unverified | grade-24mp.tiff / `dbf9912e` |
| vignette center y | 0 to 100 | 0.025-0.027 | 0.033-0.035 | Not measured / N/A | Not met (real problem): Exposure reference over both 25% and 20 ms slower after reset; Typed input unverified | grade-24mp.tiff / `dbf9912e` |
| vignette / centre handle | Discrete / see inventory | 0.122-0.139 | 0.120-0.164 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-24mp.tiff / `8cfdb24a` |
| wheels / highlights / pad reset | Discrete / see inventory | 0.143-0.174 | 0.167-0.175 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-colour-chart.tiff / `05e34f85` |
| wheels / midtones / pad reset | Discrete / see inventory | 0.165-0.175 | 0.167-0.174 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-colour-chart.tiff / `05e34f85` |
| wheels / shadows / pad reset | Discrete / see inventory | 0.164-0.174 | 0.156-0.162 | Not measured / N/A | Untested: Gesture only; surrounding Exposure references are in value-control rows | grade-colour-chart.tiff / `05e34f85` |
| zoom readout | Discrete / see inventory | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| zoom slider | 0 to 100 | Not measured | Not measured | Not measured / N/A | Untested: no run | - |
| Curves remaining actions | keyboard point movement | Not measured | Not measured | Not measured | Untested: bounded review; measured actions are listed individually above | `frontend/curve-editor.js` |
| Exposure Bands remaining actions | horizontal movement and influence wheel/bracket gestures | Not measured | Not measured | Not measured | Untested: bounded review; measured actions are listed individually above | `frontend/tone-equalizer.js` |
| Color wheels remaining actions | range keyboard navigation, module reset and pad throughput | Not measured | Not measured | Not measured | Untested: bounded review; measured actions are listed individually above | `frontend/color-wheels.js` |
| HSL remaining actions | wheel/range handles, range removal and Local picker | Not measured | Not measured | Not measured | Untested: bounded review; measured actions are listed individually above | `frontend/hsl-panel.js` |
| Local masks remaining actions | Hue sampling, Boolean combinations, Bezier/edge modes, fan, native authoring and list rename/reorder | Not measured | Not measured | Not measured | Untested: bounded review; measured actions are listed individually above | `frontend/mask-controls.js; frontend/mask-gestures.js; frontend/local-adjustments-ui.js` |
| Retouch remaining actions | source/destination moves, list/retry/cancel and native paint creation | Not measured | Not measured | Not measured | Untested: bounded review; measured actions are listed individually above | `frontend/retouch-ui.js` |
| Geometry remaining actions | perspective guides and crop-guide variants | Not measured | Not measured | Not measured | Untested: bounded review; measured actions are listed individually above | `frontend/geometry-tools.js` |
| Vignette remaining actions | Pick centre, overlay toggle and handle keyboard movement | Not measured | Not measured | Not measured | Untested: bounded review; measured actions are listed individually above | `frontend/color-wheels.js` |
| Film Look remaining actions | stage shortcuts, per-stock reset dots and SDR copy | Not measured | Not measured | Not measured | Untested: bounded review; measured actions are listed individually above | `frontend/group-presets.js; frontend/adjustment-controls.js` |
| Grade commands remaining actions | preset save/import/export and remaining group-copy actions | Not measured | Not measured | Not measured | Untested: bounded review; measured actions are listed individually above | `frontend/sdr-match-ui.js; frontend/group-presets.js; frontend/adjustment-controls.js` |

**Conditions and evidence:** fresh W10 24 MP TIFF resized from the same RAW (W1 original TIFF was not retained; not an identical baseline), repeated colour/detail chart, marked-photo Retouch fixture and a disposable 42 MP Sony RAW with 714,405 clipped sensels. Windows/Electron, NVIDIA GPU, 2560x1440, DPR 1. Atomic shared lock, batches under about 15 minutes. No preview/export colour agreement or HDR ceiling sign-off is claimed by these signatures.

All evidence is in the main checkout's `codebase/output/performance/grade-0-9-2/`: `summary.json`, `timings.csv`, `w10-triage.json`, `w10-fixtures.json` and the named batch reports. They retain exact samples, commit/hash, prerequisites and errors. W1's archive and failed attempts remain intact; later incomplete attempts never erase earlier timings.

**Error triage:** captured source-tile 409 bodies confirm superseded edit revisions; Denoise/peak 409s are recoverable obsolete-work refusals. W1 did not capture bodies, so its exact refusal reason remains unconfirmed. Current-preview settlement is required. Fractional Push/Pull and Match saturation 30 instead of 0.3 were driver mistakes, as were hidden/detached-field waits and waiting for a rotation draft before Apply. The stronger Match recipe was correctly refused by the existing quality gate (OKLab P95 0.066 exceeds 0.05); a modest exposure-only fit passed. Unknown errors stay open; expected cancellation/refusal is retained and classified rather than suppressed.

<!-- grade-sweep-end -->
### W9 targeted slowdown follow-up (November 11, 2026)

Implementation: `0dc12ce8` (rebased onto local `main` `8d55516f`). Same-day
partial improvement, **not whole-Grade release acceptance**. No pixel formula,
export/Proof path, memory allowance or acceptance tolerance changed.

Windows / RTX 4070 Ti / Electron, 2560x1440, SDR Fit for tool/reference probes;
6000x4000 TIFF regenerated once from the shared DSC00264.ARW because W1's
scratch TIFF was absent. Original W1 TIFF byte identity is not established.
Three trials per condition, atomic shared GPU lock; final timings without
W9 fast suites; other workspace activity uncontrolled. Endpoint: exact current-generation presentation,
including pending automatic anchors, plus two animation frames, not physical
scan-out. Native background catch-up is measured separately. The combined HDR/SDR
control rows pool three change samples per lane; the reference rows contain
three samples per listed condition.

The confirmed post-tool cost is a cold highlight-anchor measurement following
a changed source, plus an avoidable 200 ms polling delay. Denoise's reconstruction
version changes and Retouch's source refresh invalidate the old measurement.
Restoring Amount/Opacity is another source change, not disabling the tool.
Repeated Exposure without another tool edit is fast even before this fix.
The fixture enables/prepares Denoise before Amount and creates three repairs
before Opacity; the baseline is before that parameter edit, not a blank grade.
The measurement was requested about 9-10 ms after input but dispatched about
210 ms after input. Presentation can arrive before the scheduler's GPU fence
retires; waking both at presentation and after that fence removes the idle poll
while retaining every foreground/interaction/generation/session guard.

| Exposure reference at SDR Fit | Before parameter edit (current final run) | Effect active | Amount/Opacity restored | Tool actually off |
| --- | --- | --- | --- | --- |
| denoise-amount | 40-69 ms (median 41) | 60-67 ms (median 67) | 62-77 ms (median 67) | 27-47 ms (median 32) |
| retouch-opacity | 28-95 ms (median 55) | 54-83 ms (median 65) | 60-80 ms (median 74) | 28-108 ms (median 35) |

Before the scheduling fix, W9 Retouch active/reset medians were 235/231 ms,
with subsequent unchanged-source probes 22-34 ms. W1 recorded Denoise
235/245 ms and Retouch 235/233 ms, versus 31-36 ms before the tool edit.
W9's pre-fix Denoise trace also shows the 200 ms delay, but overlapped the
Python suite and is trace evidence, not an isolated speed-ratio baseline.

**Remaining:** Denoise active/reset medians 67/67 ms versus 41 ms before
still exceed both 25% and 20 ms (about 26 ms). This is not waived. Retouch's
65/74 ms medians versus 55 ms before are within the combined allowance in
this run. Both tool-off medians and repeated unchanged-source medians return
to normal; individual cold probes vary, including 108 ms on Retouch disable.
Further removal of the cold measurement cost needs profiling/coordination of
shared anchor/readout GPU work, estimated 1-2 hours plus focused parity; not
attempted as another release-day scheduler change.

| Targeted control / condition | Change to settled picture (range and median) | Other observation |
| --- | --- | --- |
| `denoise-amount`, SDR Fit | 113-125 ms (median 117) | Reset sampled pixels restored; not a preview/export parity claim |
| `retouch-opacity`, SDR Fit | 377-996 ms (median 389) | Reset sampled pixels restored; not a preview/export parity claim |
| `current.color_grading.shadows.saturation`, HDR/SDR 100% | 33-54 ms (median 41) | Background completion remains about 0.75-0.84 s |
| `current.color_grading.shadows.luminance_ev`, HDR/SDR 100% | 32-85 ms (median 49) | Background completion remains about 0.75-0.84 s |
| `current.color_grading.blending`, HDR/SDR 100% | 32-67 ms (median 51) | Background completion remains about 0.75-0.84 s |
| `current.film_look.lens_strength`, SDR Fit | 37-82 ms (median 82) | Drag 10.5-11.5 presentations/s; below 20 |
| `current.film_look.stock_color`, SDR Fit | 39-50 ms (median 41) | Drag 15.8-16.0 presentations/s; below 20 |
| `current.film_look.grain_amount`, SDR Fit | 30-51 ms (median 44) | Drag 14.9-16.5 presentations/s; below 20 |
| `current.film_look.print_exposure`, SDR Fit | 33-45 ms (median 44) | Drag 15.6-16.5 presentations/s; below 20 |

**Color Grading:** the old 0.76-0.83 s observations included the coordinator's
700 ms offscreen whole-frame catch-up. The selected pointwise controls above
settle in 32-85 ms at 100%; no render-path fix is needed or claimed. This is
sampling of saturation, luminance and blending in both lanes, not requalification
of every wheel gesture.

**Film Look:** no fix retained. In the selected drags, scheduler frame durations
including GPU completion are about 47-66 ms for stock controls and 76-117 ms
for lens strength. Proxy/mask awaits and CPU encode/submit are under about
1 ms on the inspected warm frames; stock-colour drags have no new GPU refusal.
The current exact Film Look graph/device completion is the dominant wait,
not repeated source upload or compilation. These observations do not isolate
individual shader passes. Reusing/specializing unchanged stages within existing
resources needs a multi-hour render-graph/shader change and film/lens parity;
there is no demonstrated cheap safe release-day fix. No budget or resolution
policy changed to raise the frame-rate number.

Evidence retained locally: `codebase/output/performance/w9-profile/{denoise,retouch}.json`
(pre-fix traces), `w9-after/{denoise,retouch}.json` (presentation-only trial,
not final), `w9-final/{denoise,retouch}.json` (final wake including GPU fence),
and `w9-after/{color-grading,film-look}.json`. Reports name their base commit;
uncommitted scheduling edits in the timing runs are the implementation now in
`0dc12ce8`. Retouch final was run after that rebase. All sampled controls
changed and restored their sampled picture. Superseded source-tile HTTP 409
errors remain recorded; these diagnostics alone are not pixel acceptance.
Final post-rebase fast checks: Node 921 passed; Python 3,244 passed, 55 skipped.
Serial locked GPU checks passed: adaptive Denoise against export Python (no
samples outside its half-float allowance), Retouch GPU/forced-CPU delivery
(six Proof/export identity cases), and highlight-compression/anchor scheduling
parity. Logs: `codebase/output/w9-{denoise-adaptive-parity,retouch-delivery,gpu-highlight-compression-parity}.log`.

Standard 90-second Library smoke at `0dc12ce8`, plain Electron 2560x1440,
shared mixed photo copies, no W9 fast suite concurrently: first/ten/twenty
pictures 1.2/2.7/6.7 s; 29 of 33 shown by 90 s, four not shown. No photo
errors or memory violation; independent peak 3,034,693,042 bytes under 4 GB.
The existing drawing-gap failure category repeats: 1,134 ms versus the
unchanged 250 ms gate. No rerun or unrelated investigation. This is a
functional smoke, not a Grade speed comparison. Report:
`codebase/output/quick-library-check/w9-slowdowns/report.json`.
End scratch census: 35.0 GB, overwhelmingly the shared test-photo junction,
below the unchanged 100 GB limit. Failed launch scratch removed; reports and
check logs retained, with no output files committed.

The W1/W10 control ledger above includes pre-W9 timings; W9 supersedes only the
named conditions above. Other lanes, zooms and controls were not rerun.

| Action | Target | Measured | Conditions | Status |
| --- | --- | --- | --- | --- |
| Local tool enable, 24 MP, Fit / 100% | about 0.3 s | 0.041 / 0.045 s | grade.md | Met |
| Local range change, 24 MP, Fit / 100% | about 0.3 s | 0.042–0.054 / 0.129–0.141 s | grade.md | Met |
| Local Exposure drag | — | about 31 frames/s | grade.md | Baseline |
| Retouch, warm small spot | 1 s | 0.70–1.04 s | grade.md, Oct 23 | Met (borderline) |
| Local brush erase release to settled mask (synthetic) | No agreed timing target | 206 ms (one observation) | Nov 8, working tree on 6c6ceb34; brush-mask-interaction.js during bracket-key check, Electron with concurrent Python suite; not a throughput comparison | Unknown |
| Open the 297 MP line-scan DNG in Grade → first frame | — | import 19–30 s; first frame 34 s | Oct 30, Steve's app and disposable copies; backend holds 3.7 GB, spikes to 9.7 GB | Baseline |
| Open a 50 MP ARW (DSC00636) in Grade → import | — | 7.8–9.6 s | Oct 30, disposable copy, headless Edge | Baseline |
| Rating save (background) | — | about 110 ms | photo-library.md | Baseline |
| Grade import, Sony 42 MP DSC07187.ARW, CPU / GPU trial | First frame <2.5 s proposed; about 2x faster opening | CPU 6.090 s; GPU trials 5.610-5.929 s (final 5.929 s); backend peak 3.728 / 1.525 GB | Nov 2, `grade-gpu-raw`, draft based on `3abfd5b`; shared AHD correction in this commit; disposable Electron profile, 2560x1440, test-photo copy, independent 0.1 s process census; import-job totals, not first frame | Speed target not met; Sony HDR fails; Grade GPU route disconnected |
| Grade import, Canon IMG_7723.CR3, CPU / GPU trial | Report import total and backend peak | 1.826 / 3.453 s; backend 1.405 / 1.370 GB | Nov 2, same baseline draft, before shared AHD correction; one paired run; same isolated conditions | GPU slower; finished SDR/HDR passed before correction; not rerun afterward |
| Grade import, Olympus P1010004.ORF, CPU / GPU trial | Report import total and backend peak | CPU 1.652 s; GPU 2.793-3.287 s; final corrected run 2.973 s, backend 1.117 / 0.672 GB | Nov 2, same branch and isolated conditions; CPU baseline plus GPU investigations; corrected full-size SDR/HDR checks pass | GPU slower; shared correction retained, Grade handoff stopped |

November 2 stop decision: the final Sony trial's full readback cost 3.318 s.
The 3.7/1.5 GB figures above are backend working sets, including Python
helpers, not the whole app. Sony whole-app peaks were 5.116/4.190 GB, so the
whole-app ceiling is not qualified. The final Sony trial included a denser
four-pixel lens grid and larger transfer bands, both removed after the HDR
failure (mean 1.06388, p99.9 7.58581). The mismatch was traced to sampled
lens coordinates losing Lensfun's fine-scale full-size variation. No agreed
number changed. Steve chose to stop; the uncommitted Grade GPU draft stays
on this branch only. Results: `codebase/output/test-grade-gpu-raw/paused-results.json`.

## 6. Export and Proof

| Action | Target | Measured | Conditions | Status |
| --- | --- | --- | --- | --- |
| Batch export pace | 5 s per photo | about 5.2 s per photo (GPU turn 2.7 s) | export-and-proof.md, Oct 20 | Not met (close) |
| Full-size single export | under 15 s | 24 s | same | Not met |
| Full-size Ultra HDR export, CPU | — | about 33 s | Oct 19 | Baseline |
| GPU export then full-size Proof of the same grade | — | 57 s (was 133 s: Proof rendered again) | Nov 8, `gpu-delivery-ceiling`, DSC07060, 4000 px long edge, includes app start-up work; Proof now reuses the export's render | Baseline |
| Independent export plus full-size Proof, W5 repeatability probe | — | GPU 56.3–80.3 s per pair; forced CPU 411.7 s | Nov 11, parent `40c633c9`, DSC07060 saved 800-nit grade, 4000 px, 2560x1440 Electron, fast suites running concurrently; includes two peak decodes; diagnostic, not a speed comparison | No timing qualification |
| Ultra HDR JPEG file write, 42 MP, by step | Part of the single-export target | 13.1 s total: HDR half-float prepare and raw write 1.95 s; SDR to 8-bit sRGB with dither 2.33 s; SDR JPEG 0.23 s; raw SDR write 0.27 s; ultrahdr_app encode 2.56 s; gain-map clean-up pass 5.43 s (its tool runs 0.21 s, the rest is Python filtering) | Nov 2, main `120a394`, synthetic 7968×5304 picture, quality 95, 4:4:4, full-size gain map, 12-core machine; pixel steps single-threaded, filter 2–3 threads | Ceiling check (philosophy 3): per-pixel steps are about 9.4 s, about 39% of a 24 s export, so not a GPU case; using all cores is the cheaper route |

Ceiling checks, November 2 (philosophy 3; no code built). AVIF gain-map
decode per step, fresh process, Steve's machine, nothing else running
(`decode_avif`; the Library skips the colour-conversion step, so its wait is
inspect + HDR rebuild + SDR rendition):

| File (MP) | Helper AV1 decode | Helper HDR rebuild | Rest of rebuild step | SDR rendition | Colour conversion (Grade only) | Peak memory above baseline: rebuild step / other steps |
| --- | --- | --- | --- | --- | --- | --- |
| DSC01848_finished.avif (13.7) | 1.58 s | 2.95 s | 0.13 s | 0.33 s | 4.41 s | 1.75 / ≤0.42 GB |
| DSC00264_finished.avif (18.0) | 1.81 s | 3.69 s | 0.15 s | 0.37 s | 5.73 s | 2.31 / ≤0.58 GB |
| LR-classic-hdr-source-test-1.avif (42.2) | 3.90 s | 9.18 s | 0.23 s | 1.07 s | 13.92 s | 1.89 / ≤1.16 GB |

The HDR rebuild is 57–61% of the Library's AVIF wait and the step that sets
its memory peak (the helper already uses all 12 cores), so a GPU rebuild
passes the bar and could also let two AVIFs develop at once. Grade's AVIF
colour conversion (4.4–13.9 s) is a CPU-cores case, not a GPU one.

November 2 integrated AVIF baseline (`fe2c3c0`, unchanged main code),
`node tools/quick-library-check.cjs --folder=avif-gainmap --label=avif-gainmap-before`,
isolated test profile, default 2560x1440, cold picture caches, two reusable
copies (DSC01848 and DSC00264 only; the 42 MP comparison was not run):

| File | RGB decode | Native AV1 / HDR rebuild | Request to completed development | Folder open to shown |
| --- | --- | --- | --- | --- |
| DSC01848_finished.avif | 6.609 s | 2.259 / 3.552 s | 8.178 s | 8.775 s |
| DSC00264_finished.avif | 7.835 s | 2.745 / 4.201 s | 9.060 s | 9.632 s |

Both native helpers already overlapped. 2/2 pictures shown at 30 and 60 s;
fill 9.632 s. Independent process-tree charge peaked at **5,912,424,444 bytes**,
above 4.4 GB; the >4 GB episode lasted 5.293 s and settled below target.
Backend-reported app-memory peak was 5.412 GB (not backend-only process RAM).
No failed pictures or zeroed stored channels (2 audited); no frame/timer
interval above the harness thresholds. Evidence:
`codebase/output/quick-library-check/avif-gainmap-before/{report.json,backend.log,memory.jsonl}`.
The earlier 57-61% claim describes the decoder boundary, not the measured
whole screen wait: native reconstruction here is 43-46% of request-to-developed
time. Avoiding the second SDR decode could add savings, but no GPU speed or
memory improvement has been measured. Stopped before implementation under
the brief's code-contradiction protocol for Steve's admission-order decision.
No estimates, budgets, picture identities or processing code changed.

## 7. Background work and plumbing

| Action | Target | Measured | Conditions | Status |
| --- | --- | --- | --- | --- |
| Memory check (`/api/library/memory`) | under its 2 s timeout | Longest 110.5–339.7 ms; 0 timeouts in 112 + 121 requests | Oct 31 phase 3a.2, Aceh repeats 6/7, independent observer | Met |
| Memory pressure: Chromium signals and cache trims, cold Aceh run | None below target; at most one per level rise plus one per 10 s | One moderate trim/relay in each repeat; zero memory-refusal signals | Oct 31 phase 3a.2, target 3.40 GB; moderate relay collects page garbage | Met |
| Longest marks-lock hold | 250 ms | 375 ms (reconcile) | Oct 29 | Not met |
| Index metadata read, 12 files | — | 9.7 ms warm in parallel | photo-library.md | Baseline |
| Recovery work | — | 2,044 pieces in one session, longest 14.8 s | Oct 30 18:18 | Unknown |
| Helper folder scan | — | p50 13 ms, max 47 ms | Oct 30 18:18 | Baseline |

## 8. Gaps to fill

No recent number for:

* Grade: opening a photo, slider latency at Fit and 100% for each tool,
  HDR/SDR switch.
* Library: HDR/SDR switch in the grid, paste to many photos, rename, move
  and Delete.
* A cold-launch measurement of each startup target.
* One timing per supported file type (scheduler design, phase 0).

October 31 acceptance clarification: the stopped phase 3c.2 AVIF sample
(4.011418177 GB) passes the new ceiling +10% peak rule. Completion, duration
and settling were not observed; no new timing is claimed. The default mixed
folder will be rerun after Parts B/C. See scheduler design decision 16.


November 1 Grade regression rerun on unchanged `b3d5eed`: pause 469 ms,
first ordinary 477 ms, close/save 402 ms, resume 261 ms. Exposure saved;
all existing limits pass. Earlier 2.705 s pause not reproduced; cause unresolved.
Evidence: `codebase/output/grade-regression-baseline.json`.



November 1, Single priority and core-shared decoding (commits `2cca525`,
`469af11`, `3b60ebc`, `a951a4b`). Library `--single`, 2560x1440, 4 GB, cold
profile. App time is the photo's own key-press (or click) to the 2560
picture; wall is the harness including its own polling.

| Measure | Before (`84cad99`) | After |
| --- | --- | --- |
| Single open, app time | not recorded | 1270 ms |
| Single open, harness wall | 5551 ms | 5384 ms |
| Step median, app time | not recorded | about 300 ms |
| Step median, harness wall | 15298 ms | 158-9903 ms (varies) |
| Prepared neighbour, app time | not recorded | 9-49 ms |
| Unprepared RAW, app time | not recorded | 302 ms |
| Unprepared HEIC, app time | not recorded | 3133 ms |
| Cold 90 s grid, shown at 30 s / 60 s | 26-27 / 31 | 25 / 31 |
| Cold 90 s grid peak, backend | 4.253 GB | 3.749 GB |
| Phase0 presented | 22/27 | 22/27 |
| Phase0 peak | 4.025 GB | 3.912 GB |
| Aceh first screen | 13.8 s | 12.8 s, 14.6 s |
| Aceh second screen | 14.1 s | 18.4 s, 23.6 s (not reproduced) |
| Grade pause / first ordinary / close / resume | 919 / 926 / 244 / 748 ms | 987 / 994 / 333 / 678 ms (one run 1324 ms pause) |
| Longest single GPU submission | 42 ms (highlights mean) | 195 ms (PNG reduce), 121 ms ARW upload |

Decode, Single edge 2560, median of three:

| File | Before | After |
| --- | --- | --- |
| `_DSC6510-1.png`, 223 MB, 16-bit | 5084 ms | 4956 ms |
| `iphone_16_pro_IMG_3324.HEIC` | 2474 ms | 1666 ms |
| `IMG_6705.HEIC` | 1428 ms | 1013 ms |
| `DSC08883.avif` | 6167 ms | 4744 ms |
| `-4_stops...DSC08883_03.avif` | 6906 ms | 5597 ms |
| `LR-classic-hdr-source-test-1.avif` | 30326 ms | 24574 ms |

Handoff per photo: request 9-86 ms, accept 86-310 ms, describe 6-27 ms.

November 2 AVIF memory correction (after `d54a2c1`, Steve's approved
measured-peak-plus-25% method; GPU reconstruction dropped): the uncommitted
3 GB gain-map floor admitted neither AVIF at default 4 GB (1.989 GB peak,
no picture after 90 s). It is discarded. Decoder-only GPU feasibility measured
a combined 3.092 GB for the two helpers before reconstruction/handoff;
with the roughly 1.85 GB app baseline this already exceeds 4.4 GB before a
margin. Removing reconstruction at zero cost projected only 40.5/43.6%
whole-wait savings; Steve explicitly rejected that GPU route.

AOM 3.13.2's row-threaded path allocated full-frame superblock coefficient/
palette buffers in the base and map, about 1.03/1.37 GB at 13.7/18.0 MP.
Unchanged helper: one thread peaked 0.699/0.916 GB but AV1 decode took
6.150/6.351 s; two threads already peaked 1.729/2.292 GB; 12 threads
1.742/2.305 GB. Reconstruction added 0.41/0.54 GB in full base RGBA,
rescaled map YUV/RGBA and output RGBA while decoder scratch remained alive.
The fix opts only the helper into tile-only AOM decoding, copies exact
base/map planes and metadata, then destroys the decoder before reconstruction.
The existing reconstruction patch needed its loop index declared before the
OpenMP loop for MSVC C; arithmetic is unchanged.

Complete decode-tree peaks (Python, helper, console hosts) are now
**539,377,662 / 686,570,347 / 1,580,237,384 bytes** at 13.7/18.0/42.2 MP,
versus 1.807/2.369/1.944 GB. Decode boundary 2.150/2.485/5.090 s; whole offline
calls 2.249/2.609/5.401 s. CPU-normalized fallback peaks 0.532/0.682 GB for
the smaller files, whole calls 6.782/8.705 s (existing bounded/in-place colour
conversion). Native RGB16 SHA256 matches the old helper on all three real
files, and the existing exact native transport/fallback test passes.
Largest measured peak-per-pixel plus 25% is 49.12, rounded up to **50 bytes/
pixel** for header-confirmed gain-map AVIF source/CPU jobs, 64 MB minimum.
Plain AVIF source remains 56; quick previews, budgets and picture identities
are unchanged. Estimates at 14/18/42 MP: 0.70/0.90/2.10 GB. These measurements
cover the specified files; other encodings still rely on estimation/overrun
records. See the native helper README for the buffer sizes and build recipe.

`avif-memory-after`: cold isolated profile, 2560x1440, unchanged default 4 GB,
same two reusable AVIFs. Both grants overlap with zero admission wait.
Independent peak **2,823,742,605 bytes**, no memory violation, settles below
target; 2/2 shown, clean stored-channel audit, no cadence/errors failures.
Folder-open-to-shown **8.680/9.347 s**, versus 8.775/9.632 baseline: within
agreed 5% timing noise, no substantial whole-wait speed claim. Native AV1/
reconstruction stages: 0.307/1.005 and 0.536/1.378 s. Memory is the goal.

`avif-memory-mixed`: three existing reusable RAW copies temporarily moved
into the folder then restored. Peak **2,561,039,210 bytes**, no violation,
settles below target; all five pictures shown by 9.260 s, clean channels.
Camera previews decoded in 0.521-0.582 s, 0 ms admission wait, before native
AVIF work began. Full camera jobs waited 0 / 6.609 / 6.906 s for development/
saving places while AVIF jobs occupied them. A **4,704 ms drawing gap** failed
cadence acceptance; main-thread lateness stayed below 100 ms.

`avif-camera-overlap`: measurement-only wrapper delayed camera preview
requests by 1.2 s and was restored byte for byte. Preview grants at
1.941-1.951 s from folder open had **0 ms admission wait** during AVIF work.
Canon extraction finished in 37/50 ms. IMG_3129 preview presented at 2.035 s
while DSC01848 native work ran about 1.876-3.281 s. IMG_0114 decoded at
2.031 s but presented at 6.990 s: a **4,953 ms drawing gap** delayed it.
Backend fast-lane delivery is confirmed; continuous on-screen preview flow
is not fully qualified. Peak 2,566,915,214 bytes, no violation, settles below
target; 5/5 shown, clean channels. Full camera jobs waited 0 / 6.532 / 6.828 s.
The earlier pre-correction mixed check also failed cadence (1,958 ms); no
cause or UI repair is claimed. Steve should try the folder before further UI
investigation. Do not compare the staggered run's fill timing with normal runs.

Evidence: `codebase/output/test-avif-admission/{thread-memory,native-memory-after,full-memory-after,cpu-memory-before,exact-baselines,decode-pair}.json`;
`codebase/output/quick-library-check/{avif-admission-after,avif-memory-after,avif-memory-mixed,avif-camera-overlap}/`.

Validation for this correction: exact native transport/fallback 1 passed;
focused gain-map/admission checks 64 passed. Full Node checks: 723 passed,
5 existing failures (camera/cached loading shape, repeat coalescing,
screen-neighbour demand, Single finished canvas). Full Python checks:
2964 passed, 3 skipped, 9 existing failures (preset header scope, neutral
scene identity, reduced giant fast lane, simultaneous CPU tiers, RGB
publication guard, source baseline instrumentation, decoder error wrapping,
cache budget, retouch cache signature). Logs:
`codebase/output/test-avif-admission/{node-tests-memory,pytest-memory}.log`.
No GPU driver directly covers native AOM decoding; the real-app checks
exercise the existing GPU development route. Output remains about 26.9 GB
under the 100 GB limit; native build intermediates and decoded RGB copies
were removed, reusable photo copies retained.

### November 2, 2026 — Batch 2 Library validation

One isolated 90-second quick Library run at 2560x1440 with the existing mixed
fixture folder and unchanged memory settings. These observations are not a
controlled speed comparison; OS file cache was not flushed.

| Action | Observed | Acceptance / result |
| --- | --- | --- |
| Folder open to first / 10 / 20 pictures shown | 8.6 / 16.5 / 29.0 s | One run; 28 visible pictures shown by 60 s |
| Longest drawing gap | 2,934 ms | Failed unchanged 250 ms limit; main-thread lateness 95 ms |
| DSC00264.ARW Grade first frame, CPU / GPU | 37.953 / 13.571 s | One observation each in edge-colour driver; later Library GPU development stopped on three invalid pixels |

Quick-run memory acceptance and stored-colour checks passed. The existing JXL
source-colour gate remained unsupported. The edge-colour driver did not reach
Export/Proof, so no output-agreement claim follows from these timings. Later
failures were left for the relevant batches; no limits or budgets changed.
Evidence: `codebase/output/quick-library-check/batch2/{report.json,backend.log,scenario.json}`,
`codebase/output/edge-colour-raw/1793630579320/results.json`, and
`codebase/output/batch2-edge-colour.log`. See the Library module PRD's Batch 2
validation note for the fast suites, other drivers and cleanup.


### November 3, 2026 — Batch 3 DNG / shared RGB validation

Current Batch 3 DNG correction, isolated Electron at 2560x1440, unchanged
settings and uncontrolled OS cache. These are validation observations, not
a speed comparison. The focused DNG driver's first CPU mixed folder did not
finish within its existing 240-second wait, after synthetic geometry passed;
photographic DNG CPU/GPU completion was not measured. The shared RGB precision
check passed, with preparation waits of 0.30–2.34 s across seven mixed-size
JPEG/PNG/TIFF/EXR cases. Ultra HDR and the combined codec case closed their
Electron windows before reporting a comparison or usable preparation wait.
Evidence: `codebase/output/batch3/{dng,rgb-precision,rgb-ultrahdr,rgb-ultrahdr-codecs}.log`.


**Batch 3 native / Single validation, November 3, 2026.** Current Batch 3
native handoff correction; isolated Electron at 2560x1440, unchanged limits.
The focused RAW Single driver completes full-size GPU development but does
not finish its native save handoff; stopped after roughly five minutes.
A brief whole-app memory peak was 8.25 GB against the unchanged 4 GB ceiling;
this run does not qualify native detail. No CPU/GPU speed claim follows.
The 90-second quick check completed ten Single steps: open 1.36 s; steps
0.019–7.05 s, median 2.09 s. Longest drawing gap 4,088 ms fails the existing
250 ms limit; main-thread lateness was 83 ms. Memory and stored-colour checks
pass (3.56 GB peak, no breach). One observation, not a controlled comparison;
no additional timing runs pursued these existing Library responsiveness issues.
Evidence: `codebase/output/batch3/native-handoff.log` and
`codebase/output/quick-library-check/batch3/{report,scenario}.json`.


### November 3, 2026 — Batch 3b native RAW handoff

Three 7968 x 5320 ARWs, one reusable copy under `output/test-photos/library-live-grid`,
isolated Electron at 2560x1440, unchanged limits. Native GPU development through
retained-source crop completes in **3.85–4.08 s**; cold grid/screen preparation
**1.08–1.81 s**, screen cache reuse **14–21 ms**. These are action timings,
not a proposed new timing target. Bounded handoff/packing and request-scoped native
scene sharing replace the previous incomplete five-minute handoff. Final driver
and whole-app acceptance are recorded in photo-library's Batch 3b entry.
Evidence: `codebase/output/library-gpu-raw-single/1793665307761/result.json`.

The same native Single interaction steps to its prepared neighbour in 302 ms.
The plain 90-second mixed-folder quick check completes ten Single steps:
16-6,875 ms, median 2,289 ms; a 4,781 ms drawing gap fails the existing 250 ms
limit. This already-open drawing pause is outside Batch 3b. Python fast checks
were running during these measurements, so no timing regression/speedup claim
is inferred. `codebase/output/quick-library-check/batch3b/report.json`.

Full Python suite, one invocation on the final Batch 3b code: 463.22 s
(2,994 passed, three skipped). Earlier diagnostic full invocations completed
in 409.49-504.96 s as regressions were added; the old 15-minute stall did not
recur. Final JavaScript suite: 741 passes in 9.89 s. No fast-check timing target
changed. `codebase/output/batch3b/{pytest-acceptance,node-final}.log`.

### November 3, 2026 — Batch 3c retention ownership and acceptance

Source fix `6f4275e`, isolated 2560x1440 plain Electron, default 4 GB, reusable
HDR Test Images copy, 60 seconds of grid followed by six 30-second settling
windows. Whole scenario 267.44 s, harness 275.38 s. First/ten/twenty pictures
7.6/20.4/49.9 s. This mixed retention workload is not a cadence qualification:
its longest picture gap is 41.7 s. Exact `2896f3e` production source with the
same stronger checker takes 263 s and fails at 4.922 GB with unfinished jobs
after Grade return, close and scrolling. Fixed source clears Grade-return jobs,
settling at 2.710 GB (close 1.525), Single exit 1.860 and Compare exit 2.352 GB.
It still fails at a separate Grade-import peak of 4.870 GB and eight unfinished
foreground jobs 30 s after same-folder scrolling (3.259 GB). Steve kept the
import peak out of scope; full retention acceptance remains open.
Evidence: `codebase/output/quick-library-check/{batch3c-retention-baseline,batch3c-retention}/report.json`.

Native RAW source preparation, three 7968 x 5320 reusable ARWs: cold screen
1.032–1.514 s, screen reuse 12.7–15.8 ms, native development through crop
3.526–3.926 s. No new timing target or speed claim; limits and resolution
unchanged. Evidence: `codebase/output/library-gpu-raw-single/1793668211849/result.json`.

The native RAW driver passes all 18 finished-pixel comparisons; prepared neighbour
13 ms, whole-app peak 4.315 GB, final 1.961 GB, within unchanged acceptance.
`codebase/output/library-gpu-raw-single/1793668211849/{comparison,memory-summary}.json`.

Default 90-second quick check with ten Single steps, serial after the RAW check:
98.36 s harness, Single open 1457 ms (first preview 31 ms), ten steps 10–5407 ms,
median 2116 ms. Peak 2.978 GB, final 1.478 GB, memory passes. Drawing gap 4492 ms
fails the unchanged 250 ms limit, consistent with the already-open 3b drawing
pause; no extra timing investigation. `codebase/output/quick-library-check/batch3c/report.json`.
Full JavaScript suite: 745 passes, zero failures, 9.71 s. Full Python suite, one
invocation: 2994 passed, three skipped, zero failures, 502.47 s. Fast-check logs:
`codebase/output/quick-library-check/batch3c-{node,pytest}.log`. No timing target changed.


### November 3, 2026 — Batch 3d Grade pause release

Focused plain-Electron `--grade-return --folder=library-live-grid --seconds=15`,
2560x1440, isolated profile, reusable ARWs: the exact starting Grade script from
`9587a8c` leaves the save queued through the existing 10-second disk-save gate;
helper 6 pauses / 5 resumes, writer 1 / 0. The harness injects a consumed release
with the same propagation behavior as HSL/Retouch, then edits HDR Exposure.
Steve's log does not identify his exact gesture. No exception around the pause
or save appears in backend.log; desktop.log has no exception in that session.

With the capture fix (`6836fd9`, finalized as `841c3bc` with ordinary window blur
kept separate), all observed pauses resume, three queued saves reach sidecars
in 0.115–0.132 s, full screen and Compare finish, and the 30-second post-close
checkpoint has no foreground jobs and settles at 1.290 GB; peak 3.097 GB. This
qualifies the focused save/return sequence, not the separate large-corpus peak
or scrolling failures left open in 3c. No timing or memory target changed.
Evidence: `codebase/output/quick-library-check/{batch3d-before,batch3d-grade-return}/report.json`.


Native RAW preparation in this batch: cold screen 1.048–1.572 s; screen reuse
13.2–14.5 ms; native crop/handoff 4.086–4.389 s across the same three 42 MP ARWs.
All 18 pixel checks pass. The default mixed 90-second quick check opens Single
in 3.746 s; ten steps have median 3.157 s and maximum 6.905 s. Drawing gap
4.019 s still fails the existing 250 ms rule (3c: 4.492 s); no new timing
investigation or relaxed limit. Memory passes, peak 3.044 GB, final 1.570 GB.
Evidence: `codebase/output/quick-library-check/batch3d/report.json` and
`codebase/output/library-gpu-raw-single/1793679786582/comparison.json`.


### November 3 — Batch 3d2 Grade pause follow-up

The exact `68c3a1f` app source fails the revised UI-event workload after the
Library tab click: helper 3 pauses / 2 resumes, writer 1 / 0, no completed
save. A logging-only reproduction (`68f1145`) identifies three CPU scopes
requests as outstanding owners. The prior small ungraded-RAW fixture passed
and saved in 110–126 ms; it did not exercise the expensive saved DSC06615
grade. Reports: `codebase/output/quick-library-check/batch3d2-{baseline,exact-photo,reproduce}/report.json`.
Fixed code `4306c34` saves in 461 ms with the Grade hold released. Final UI
acceptance fails: full screen does not finish within 60 seconds, Compare and
settle are not reached, and peak memory is 5.807 GB. Source/development logs
show memory admission delays, not a retained Grade pause. An earlier fixed
iteration finished full screen/Compare and saved in 627–691 ms but failed
memory/unfinished work; it is not an acceptance pass. No budget changed.
Evidence: `codebase/output/quick-library-check/batch3d2-grade-return/report.json`.

Native RAW passes 18 pixel comparisons and memory acceptance: cold screen
1.111–1.696 s, reuse 12.3–13.4 ms, native crop/handoff 3.695–7.075 s, resident
neighbour 11 ms. Peak 4.368 GB is a 1.62-second bounded episode accepted by the
existing memory rule; final 1.992 GB. The standard mixed 90-second check opens
Single in 1.462 s; ten steps median 1.968 s, maximum 5.580 s. Drawing gap
3.942 s fails the unchanged 250 ms limit; memory passes, peak 3.607 GB, final
1.521 GB. No repeat or separate performance investigation.
Evidence: `codebase/output/library-gpu-raw-single/1793682039136/{comparison,memory-summary}.json`
and `codebase/output/quick-library-check/batch3d2/report.json`.


## November 3 — Batch 3f recovery investigation (not accepted)

Native receiving-buffer refusal used to hold the producer and poll until the
unchanged 45 s timeout; it now releases the attempt before fresh admission.
Historical failures occurred under memory pressure but contain no chunk-level
record proving the memory-controller timeout shares the same cause.

Steve's decision, November 3, 2026: CPU edge-colour reconstruction after GPU
invalid-pixel rejection alone gets 66 s, approximately twice the slower measured
32.70 s, with a fixed 120 s upper cap. Actual 42 MP ARW reconstruction: 29.47 s;
48 MP DJI developed pixels with a controlled brightest-one-percent clipping mask:
32.70 s (the usual DJI opcode route does not run this reconstruction). Full ARW
decode plus reconstruction measured 36.56 s. Existing helper and decoder deadlines
outside this reconstruction stage stay unchanged. Work is cancellable and has
its own background lane; it yields to Grade and foreground memory demand.
Evidence: `codebase/output/batch3f/cpu-measurements.json`.

The scoped stage completes in the app in 28.2-28.8 s, but ordinary preparation
outside it still exceeds the unchanged approximately 8.8 s ARW deadline. Final
buffer-lifetime cleanup and lazy Grade peak scanning still fail acceptance:
reconstruction completes in 28.22-28.33 s, ordinary preparation times out during
reduction, and peak app memory reaches 6.91 GB against the unchanged 4 GB ceiling.
Slow testing stopped after this one additional run, as Steve requested.
Baseline 2e0d7bf fails both forced faults; fixed save-timeout recovery passes;
fixed invalid-output CPU recovery has not passed. No other budget was relaxed.
Evidence: `codebase/output/batch3f/{baseline,fixed}-faults.json`.


Batch 3f native RAW acceptance passes all 18 perceptual pixel checks and the
unchanged memory rule. Cold screen 1.127–1.830 s; reused screen 14.6–15.9 ms;
native crop/handoff 3.711–4.152 s. Peak 4.303 GB has a 1.501 s bounded episode;
settled memory 1.971 GB, no memory violation. These are diagnostic ranges,
not a controlled speed comparison. Evidence:
`codebase/output/batch3f/raw-{timings,comparison,memory-summary}.json`.

Batch 3f final fast checks: 765 JavaScript tests passed; 3,019 Python tests
passed, 3 skipped, zero failures. The initial Python run exposed 46 failures
from widening a shared source-context tuple; a48a803 fixes that common cause.
The final forced save-timeout check passes; invalid-GPU CPU display fails.
Evidence: `codebase/output/batch3f/{fixed-faults,final-app-evidence}.json`.

## November 3 - Batch 3g focused recovery/native checks

Diagnostic observations on 2560x1440 Electron, local test-photo copies, starting
from ab5023b. No timing threshold changes or controlled speed claim:

| Action | Observed | Conditions/result |
| --- | --- | --- |
| DSC00264 invalid GPU reconstruction | Clean on GPU attempt 2; four scans | One forced first-output rejection; no CPU route, remembered failure or stranded grant |
| DSC00264 forced two-output rejections, CPU reconstruction | 28.05-28.78 s | The existing 66 s reconstruction allowance is enough, but later preparation exceeds its unchanged deadline; helper recovery stopped after evidence; logged app peak 6.138 GB |
| Three 42 MP RAW cold screens | 1.135-1.651 s | RAW Single regression passes all 18 existing HDR/SDR screen/crop comparisons |
| Reused screen | 13.8-15.8 ms | Same run; native handoff 3.715-4.196 s; prepared neighbour 14 ms |
| Native RAW whole-app memory | Peak 4.332 GB; settled 1.940 GB | Existing bounded-episode rule passes, no violation; OS reserve untouched |
| Grade-return diagnostic full screen, DSC07060.ARW | Quick thumbnail 4.1 ms; sharp draw published 2.724 s | November 3, Batch 3g diagnostic; foreground selected-photo source request confirmed; navigated away before final physical-presentation event, so no complete visible-sharp timing |
| Grade-return diagnostic session | 209.336 s total | Three RAW test copies, one tracing-enabled session including edit, Library, F, Compare, 60 s idle, trim and explicit Grade close; no scenario errors |
| Backend working-set trim, idle after Grade | 711 MB before, 10 MB immediate, 62 MB after 500 ms | Private commit unchanged at 1,462 MB; live Grade source 509 MB; one-off diagnostic only |

Evidence: `codebase/output/batch3g/{retry,both-invalid,raw-single}.log`,
`both-invalid-observed.json` and `monitor-events.json` in that folder, plus
`codebase/output/library-gpu-raw-single/1793698355066/` JSON records.
The stopped baseline real-app injection was rejected by CSP before recovery ran;
the fast behavioral loop regression instead fails against ab5023b (one attempt)
and passes against the fixed implementation (two). No slow reruns.


Diagnostic evidence: codebase/output/batch3g/diagnostic-summary.json and
codebase/output/quick-library-check/batch3g-diagnostic/{report,scenario,trim}.json.
The memory module records the interpretation and renderer roles. All four app
checks recorded no slow-memory-endpoint or event-loop-lag events. Final fast
checks: 768 JavaScript passed; 3,023 Python passed, 3 skipped; zero failures.
The final worker-framing follow-up passed 44 affected Python checks separately.

## November 4 — Batch 4b Grade picture hand-off (completion, parent 51ba95c)

Plain Electron, 2560x1440, three reusable `library-live-grid` test copies,
4 GB ceiling. Saving policy and autosave wait unchanged. Docked timings measure
picture readiness in the retained hidden Library pool, not hidden-window
scanout. Detached check uses visible windows side by side.

| Action | Target | Observed | Conditions/result |
| --- | --- | --- | --- |
| Saved grade available → Library picture ready | 500 ms | Autosave 435 ms; manual Save 422 ms; detached 249 ms | HDR Grade capture; screen and thumbnail stored before publication. Earlier checkpoint 374–519 ms. Concurrent full Python sweep: autosave 734 ms, manual 488 ms; that autosave run missed target |
| Slider release → Library picture ready | Log separately; autosave wait unchanged | Autosave 1.575 s; manual Save 1.945 s; detached 1.498 s | Manual case deliberately waits 1.5 s with autosave off; Library keeps its saved grade during that wait |
| Return from Grade → retained grid | No blank tiles or redraw | Zero blank tiles in 30 frames; two untouched thumbnails reused exactly | Three-photo acceptance; no edited-picture redraw on return. Detached update also had zero blank tiles |

Evidence: `codebase/output/quick-library-check/batch4b/{report,scenario}.json`
and `backend.log`. Final acceptance has no scenario errors. No broad speed or
responsiveness claim; Batch 4c/4d work remains separate.


## November 4 — Batch 4b follow-up (incomplete checkpoint, parent 41d20c8)

Plain Electron, 2560x1440, reusable DSC03819/DSC00264 42 MP copies, HDR
Library rendition, +1 EV, Fit forced tiled. Separate full Python suite finished
before the final app run. These results supersede the earlier event-only
sign-off; the target remains unchanged.

| Action | Target | Observed | Conditions/result |
| --- | --- | --- | --- |
| Saved grade available → installed Library picture | 500 ms | First docked 539 ms; second docked 567 ms; popped-out 450 ms | All three route `Grade picture`, all three install times confirmed; docked cases still miss target |
| Grade capture / storage | Diagnostic | First 104 / 403 ms; second 102 / 414 ms; popped-out 26 / 387 ms | Reused or bounded Grade full-frame picture; storage remains a substantial wait |
| Slider release → installed picture | Log separately | First 1.836 s; second 1.837 s; popped-out 1.820 s | Existing save rules unchanged |
| Visible tile pixels after exposure | Must differ | 100%, 97%, 59% of interior crop changed | First/second docked and popped-out; real Electron screenshots, not publication events; screen/filmstrip pixels not separately verified |

Evidence: `codebase/output/quick-library-check/batch4b-followup/{pixels,report,scenario}.json`
and six before/after PNGs. The focused run peaked at 5.14 GB and settled at
2.16 GB. The memory ceiling-plus-10% check also fails; no allowances changed. This is an incomplete checkpoint, not release acceptance.

## November 4, 2026 — batch 5a partial checkpoint

Measured on parent `8d2d442` and the batch 5a working tree, isolated Electron
2560×1440, reused real-photo copies; no photo originals written. Indicative
Library load-to-two-frames harness timings, not a controlled normal-navigation
benchmark. Initial renderer setup excluded; original first-run costs included;
new pixel readback overhead excluded; Python tests overlapped part of the run.

| Action | Target | Before → after | Conditions / result |
| --- | --- | --- | --- |
| Edited 42 MP DSC07060.ARW first sharp | about 2 s | 7.857 → 2.026 s | +0.7 exposure; exact baseline HDR pixels; source/transfer 751 ms, GPU 527 ms, quantiles 34 ms, metadata handoff 204 ms, direct upload 90 ms; remaining setup/draw/presentation about 420 ms |
| Edited Nikon D7500 NEF first sharp | faster | 4.446 → 1.645 s | Same temporary global grade; exact HDR pixels; source/transfer 825 ms, GPU 300 ms, quantiles 38 ms, metadata 174 ms; remaining draw/presentation about 307 ms |
| DxO 16-bit TIFF first sharp | about 3 s | 5.564 → 2.332 s | Corrected RGB half precision, exact HDR pixels; source/transfer 1016 ms, GPU 805 ms, quantiles 31 ms, metadata 210 ms; remaining draw/presentation 269 ms |
| TIFF source band reduction | RAW-like | 2.554 → 0.573 s | 5304×7952 → 3416×5120 uint16; old standalone profile vs app observation, OS cache differs; new reads 122 ms; pipeline default workers 12, bounded in-flight 4 |
| Compressed float TIFF source reduction (48 MP Deflate, float predictor) | RAW-like | 1.533 → 0.724–0.864 s | DJI_0072-2.tif 8000×6000 → 5120×3840 float32, alone, warm OS cache; strip bands on 12 workers replace libvips sequential reading; luminance difference mean 0, max 0.7%; numpy peak 440 MB (result 236 MB). Nov 4 |
| Stop an unwanted TIFF read | prompt | 10–16 s kept running → 94 ms | Same file, told to stop 0.15 s in; plain, compressed and tiled routes checked in tests. Nov 4 |
| Stored-screen miss check | tens of ms | 13–39 ms | Local indexed stamp/grade only; offline source unit check passes |
| First same-session stored sharp | <0.5 s | 0.899–1.093 s | Not met: decode/pack 68–75 ms, body fetch 862–1017 ms, setup/upload/draw 37–76 ms |
| Restart stored ARW / NEF sharp | <0.5 s | 0.243 / 0.259 s | Met in API harness; next loads 0.136 / 0.183 s; no scan call; corrected TIFF restart remains open |
| Mixed Library Single smoke | ten steps, frame gap ≤250 ms | stops at step 1; frame gap 3680 ms | Not qualified: expired grants; app peak 2.696 GB |

Whole-app focused peaks: 3.406 GB (three-photo run), 2.734 GB (corrected TIFF).
No paired original peak: the proposed +5% comparison is unproven. No allowance
changes. Heavy local/geometry/denoise grades retain the fallback handoff; 5a
remains partial. Evidence retained in `codebase/output/batch5a/results.json`,
`restart.json` and `stages.json`, plus `output/quick-library-check/batch5a/report.json`.

## November 4, 2026 — batch 5a follow-up (heavy grades)

Real navigation, plain Electron 2560×1440, `quick-library-check --single --back`
on copies of Steve's edited photos (`output/test-photos/batch5-edited`, real
sidecars): before = `1f0a959`, after = this commit; fresh profile each, then a
restart with the same profile (`--keep-profile`, `--warm`). Navigation to the
presented sharp picture (app clock). Run-to-run spread about ±15%.

| Action | Target | Before → after | Conditions / result |
| --- | --- | --- | --- |
| Edited 42 MP ARW, perspective + crop + brush mask, first sharp | about 2 s | 3.36 → 2.27–2.52 s | 20250412_0039.ARW. Hand-off 0.78 → 0.47 s (no description round trip, half-float planes, no base64 copy); warp 354 → 164 ms (channels on 3 cores); one scene rebuild instead of two (−130 ms). Left: pixel fetch with CPU warp about 370 ms, brush mask about 350 ms (CPU mask compile) |
| Edited NEF, denoise on, first sharp | faster | 4.79 → 1.82–2.20 s | DSC_3931.NEF. GPU noise measurement 2.1 s CPU fallback → 0.12–0.17 s: the draw lease now includes the measurement's buffers |
| Edited film-scan TIFF, crop only, first sharp | faster | 3.50 → 1.94–2.24 s | 2026-03-30-0072.tif. Plain crops draw from the page's developed planes (no hand-off before the draw) |
| 16-bit DxO TIFF first sharp | about 3 s | 2.10 → 1.89–2.27 s | DSC04375_DxO_clipped_-1.5EV.tif, direct draw |
| Same-session reopen (Single, back) | <0.5 s | 0.14–0.17 → 0.14–0.22 s | Stored screen pictures; the 0.9–1.1 s above was the API harness reopening 4 s after a save |
| Reopen after restart | <0.5 s | — → 0.15–0.26 s | All four from stored screen pictures, no development |
| 48 MP float TIFF in mixed folder, first sharp | about 3 s | not shown → 19.8 s | DJI_0071-2.tif, newly visible (first-browse mezzanine fix). 15.4 s queued behind grid developments, 4.2 s TIFF reduction under contention. Not met |

Finished pixels (stored screen pictures, SDR and HDR): ARW and both TIFFs
identical to the before build; NEF within the denoise GPU/CPU tolerance
(HDR ΔE ITP mean 0.15, p99 1.75; SDR ΔE2000 mean 0.18, p99 1.20). Maximum
HDR 758 nits (1000-nit ceiling). Peaks: 1.95–2.45 GB (four-photo runs) against
1.72–2.16 GB before; mixed quick check 3.28 GB (33 photos now shown) against
2.86 GB (31).

## November 4, 2026 — batch 5b partial checkpoint

Plain Electron, 2560×1440, test-photo copies only. Before = local `66bb77b`;
after = batch 5b working tree. Navigation is input to matching sharp canvas plus
next animation frame, not physical display scanout. Existing ±15% timing spread
and mean <1 / p99.9 ≤3 perceptual limits are unchanged. Cold busy opens intentionally
enter fullscreen before the grid's first picture; idle opens wait for grid work
to finish and therefore have already paid initial renderer startup. The difference
is real for that user action, but does not isolate contention from startup cost.

| Case | Before → after | Result / remaining cost |
| --- | --- | --- |
| Film-scan TIFF first open, four edited photos, SDR | 32.646 → 2.056 s | Abandoned atomic-reservation/source-claim wait removed |
| Forced missing GPU grant on same TIFF | Intermediate broken retry 27.458 → 2.796 s | One retry logged; retained transfer resumes about 0.137 s after retry, no 202 source-claim wait |
| Heavy ARW first sharp, SDR | Paired 2.988 → 2.551 s; brief 5a 2.3–2.5 s | Still above about 2 s; HDR 2.482 s |
| Denoised NEF first sharp, SDR | 1.858 → 1.909 s | Within timing spread; HDR 2.753 s, above the earlier 1.82–2.20 s range |
| DxO 16-bit TIFF first sharp, SDR | 2.112 → 2.273 s | Within timing spread; HDR 2.424 s |
| Film-scan TIFF first sharp, HDR | Warm 5a baseline used for pixels, not cold timing → 2.172 s | Fresh changed-profile run |
| Busy fullscreen 48 MP float TIFF | Brief 19.8 → 7.195 s; idle 2.225 s | Target +about 1 s NOT met. Source-claim polling 0; draw queue 0.6 ms; first sharp render 3.889 s vs idle 0.120 s |
| Busy fullscreen heavy ARW | 7.011 s; idle 1.978 s | Target +about 1 s NOT met. Source-claim polling 0; draw queue 0.4 ms; first sharp render 4.983 s vs idle 0.379 s; source admission about 0.36 s |
| Float TIFF read/prepare | Brief 4.2 s under contention → 1.291 s busy / 0.993 s idle | HTTP source readiness about 1.618 / 1.204 s. Contains TIFF decode, shrink and preparation; individual file-read/decode/shrink subdivisions are not instrumented. No further TIFF algorithm change in 5b |
| Same-session back, SDR/HDR | 5a 0.14–0.26 → 0.007–0.240 s | Preserved |
| Restart reopen, HDR | 5a 0.15–0.26 → first 0.343 s; next 0.202 / 0.149 s | First over 0.3 s; remaining back opens 0.002–0.220 s; no development for measured sharp stored pictures |
| Screen perspective diagnostic | Serial/channels 214 → row bands 105 ms | Synthetic 1708×2560 RGB, same perspective, CPU-only; not a whole-open claim. ARW brush mask request still about 277–308 ms |
| Standard quick, same 31 photos | Saved batch4a median 0.415 → 0.485 s | +17%, slightly outside ±15%; versus brief's approximate 0.55 s, −12%. The 1.7 s/33-photo comparison was not like-for-like |

Same-set steps (seconds, saved batch4a → final): DJI DNGs 11.409→8.482 and
11.278→11.325; DSC00264 1.899→1.931; DSC01204 .176→.297; DSC01212 .092→.084;
DSC01226 1.768→1.690; DxO DNG .415→.485; DSC01244 .078→.077;
DSC01286 .099→.092; DSC01287 .114→.089. Median is selected by the DxO DNG step;
DSC01204 and DxO DNG are slower beyond ±15%. Their Single cache lookups rose 83→155 ms and 77→123 ms respectively; the cause
of that extra lookup/display latency was not isolated, and no source-decode
regression was established. Total Single
sequence 35.496→32.596 s. One DSC00264 trace starts 1.666 s after input, so the
1.931 s whole wait above is used rather than its misleading .267 s inner timer.
DNG thumbnail speed remains out of scope. A separate initial 31-photo diagnostic
exposed a 40.916 s DNG step from a completed thumbnail retaining its claim until
the 30-second deferred save; publishing it for late sharp demand removes that wait.

Pixels: all eight stored screen pictures (four photos × SDR/HDR) have perceptual
mean and p99.9 = 0 against 5a, with no pixel exclusion. Decode uses the same
redisplay clamp as the app. HDR peaks: ARW 758.21, NEF 227.70, film TIFF 148.33,
DxO TIFF 195.39 nits; compression-enabled samples stay below 1000 nits. Native
and export resampling paths are unchanged; this is screen-picture verification.

Memory: do not mix the app-log estimate with the independent whole-process census.
Paired four-photo SDR log peak 2.098→2.073 GB, census 2.670→2.763 GB; final
forced-recovery census 2.522 GB; fresh HDR census 2.597 GB. Restart census 1.471 GB.
5a's latest reduced frame is held for five seconds with float32 pixels/proxies/masks;
page direct-scene buffers and temporary decoder allocations also overlap. That
ownership explains expected transient growth, but the historic 1.72–2.16→1.95–2.45 GB
rise was not isolated allocation by allocation. Final 31-photo census 4.074 GB,
204 ms above 4 GB, settled 1.608 GB, no existing memory-check violation. No budget
or retention allowance was changed. Memory reduction remains open where it would
preserve speed.

Some fresh profiles show a 3.565–4.122 s window drawing gap despite main-thread
blocks under 0.14 s. Cold busy first sharp rendering takes 3.9–5.0 s. Startup or
shader compilation is a hypothesis, not a proved cause; these checks fail the
frame-gap acceptance. Steve should try the busy-folder action in his real library
before spending another slow run. Compare priority is covered behaviorally; no
new real-app Compare run was made.

Evidence (ignored local output): `output/quick-library-check/batch5b-*` report,
scenario and backend logs; `output/batch5b/comparison.json` and `output/batch5b-cpu.log`.
Total real-app checks 524.85 s (8 min 45 s), below the requested about ten minutes.
Fast checks: JavaScript 786 passed; Python 3049 passed, 3 skipped, 1 failed
(`test_library_live.py::test_remembered_failure_does_not_hide_current_grade_cached_scene`,
expected 422, got 200). That same focused test fails on unmodified committed 5a
backend code; it is pre-existing and was left unchanged. Logs: `output/batch5b-node.log`,
`output/batch5b-pytest.log`, `output/batch5b-baseline-python.log`. Output
remains 29.1 GB, below 100 GB; temporary profiles removed and fixture TIFF names
restored. No release sweep, installer or push.

## November 4, 2026 - batch 5c partial checkpoint

Copied photos, isolated plain Electron profiles, actual screen crops and
independent whole-app process census. Budget and tolerances unchanged. Stand-in
pixels below are screen captures, not presentation-event assertions.

| Check | Result | Acceptance |
| --- | --- | --- |
| TIFF busy / idle, docked SDR | 6.486 / 2.050 s (baseline 6.827 / 1.851 s) | Busy gap still fails +about 1 s; no worthwhile speed gain claimed |
| TIFF busy, docked HDR / popped SDR / popped HDR | 6.486 / 7.178 / 7.368 s | Cold cost remains; popped HDR idle 2.382 s |
| Heavy edited 20250412_0039.ARW busy / idle | 6.665 / 2.421 s | Busy gap still fails; same recipe and copied folder |
| TIFF first reopen after 2.1 s | Dock SDR .212 s; dock HDR .232 s; pop SDR .376 s; pop HDR .467 s; idle pop HDR .340 s | Stored screen fetch, no source development for reopen; initial alleged cache miss was two distinct source paths |
| Actual waiting stand-in pixels | Dock SDR TIFF 17 samples, pop HDR TIFF 21, edited ARW 22; Compare 3 TIFF / 12 ARW | None black. Other cold matrix cases lacked stand-ins, so full original-incident acceptance remains open |
| Explicit TIFF zoom too large to save | One 1,012,323,328-byte refusal; zero source/GPU starts and zero preparation retries during 5 s | Pass; header-only admission before work. Fit starts zero detail jobs |
| Final focused memory | 2.34-3.59 GB peak; 1.60-2.64 GB final | Below 4 GB and existing +10% elastic allowance; settles below 3.4 GB |
| Standard Single check | Step 9 timeout at scan DNG needing about 6.8 GB | Incomplete; out-of-scope large DNG admission, no budget change |

The original black screen did not reproduce in the baseline idle capture.
The change fixes the empty native surface covering the stored Fit picture,
explicit Fit/zoom demand, and stand-in visibility/ownership in Single/Compare.
It does not establish that these hazards explain Steve's observed incident.
No finishing/shader/export/Proof path changed; batch 5b's numerical output
qualification was not repeated. A rejected pipeline-preparation experiment was
removed because the whole wait changed only 6.827 to 6.298 s.

Evidence (ignored local output): output/quick-library-check/batch5c-before,
batch5c-before-idle, batch5c-final-*, batch5c-arw-busy, batch5c-arw-idle,
batch5c-refusal and batch5c-detail-final (report/scenario/backend logs;
wait-check.json and small PNG crops). batch5c-smoke records the DNG timeout.
The opt-in `--batch5c` quick-check helper now records pixels, Compare, and the
explicit zoom event/refusal. Initial helper runs needed navigation/Compare
corrections; those runs are not counted as acceptance passes. Total slow
validation reached roughly ten minutes including those corrections; stopped
here without another sweep. PRD 5c remains partial.

Fast checks: JavaScript 794 passed. Python 3051 passed, 3 skipped, 1 pre-existing failure
(`test_library_live.py::test_remembered_failure_does_not_hide_current_grade_cached_scene`,
expected 422, got 200; same failure recorded in 5b). Full fast-suite logs:
`output/batch5c-node.log`, `output/batch5c-pytest.log`. Output remains
29.1 GB (start/end), below 100 GB; rejected-experiment scratch removed. No push, installer or release sweep.


### November 4, 2026 - Batch 5c timed follow-up

Busy-grid cold opening is improved but remains open against the approximately
2-second idle result. First-use pipeline compilation accounted for 4.14 seconds
in the isolated probe (finish 1.43 seconds, HSL fields 0.45 seconds). Prior GPU
queue work took only 0.4 ms. Library now creates pipelines on demand and prepares
core pipelines sequentially while the requested source loads. Descriptors and
processing math are unchanged. TIFF first draw improved from 6.49 to 3.54 seconds;
heavy ARW from 6.67 to 4.65 seconds. TIFF encoding/completion: 82/109 ms;
ARW: 1047/819 ms, including 281 ms mask preparation. These stages overlap source
preparation and are not an additive decomposition of the whole wait. Parallel
compilation was rejected after RAW regressed to 9.37 seconds.

Evidence: codebase/output/quick-library-check/batch5c-cold-probe,
batch5c-compile-probe, batch5c-overlap-tiff and batch5c-overlap-arw.
Popped-out SDR visibility coverage reproduced one black frame on reopen while
a thumbnail stand-in existed (batch5c-visible-sdr-pop); this remains open.
Docked HDR visibility passed (batch5c-visible-hdr-dock). Python: 3051 passed,
3 skipped, one previously known library-live failure (expected 422, got 200).
The 15-minute follow-up ended without further app checks.


## November 4, 2026 - Batch 5d startup preparation (parent caa8218)

Plain Electron, no DevTools, 2560 x 1440, existing copied photos. Busy timing
runs explicitly wait for an active grid source/draw, not just listed rows.
Whole wait is fullscreen action to first sharp presentation. Values are single
observations; the brief's approximately +1 s idle allowance is the target.

| Photo | 5c busy | 5d immediate, nothing ready | 5d prepared, grid busy | 5c idle | Prepared minus idle | Result |
| --- | --- | --- | --- | --- | --- | --- |
| 16-bit TIFF | 3.544 s | 3.234 s | 2.123 s | 2.050 s | +0.073 s | Met |
| Heavy ARW | 4.651 s | 4.499 s | 3.023 s (second launch) | 2.421 s | +0.602 s | Met |

App start to first grid thumbnail: preparation enabled 4.507 s, suppressed
4.555 s (-1.0%); folder-to-thumbnail 896/941 ms (-4.7%). Meets <=10% regression.
Preparation starts after that first thumbnail; it reads/develops no photo.
A second launch reuses Dawn cache: main preparation 5.059 -> 1.562 s; quick
0.343 -> 0.384 s. Cache holds 134 entries / 7,570,202 bytes both launches;
external shader blobs retain identical hashes. The normal desktop profile's
Dawn cache was valid (7,655,408 bytes, recorded corruption zero). Historical
"Invalid cache (current) size" was not reproduced and cannot be assigned to a
particular cache from that text alone. Chromium emits it from generic
[blockfile cache validation](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/net/disk_cache/blockfile/backend_impl.cc).

| Visibility, captured pixels through entry and reopen | Reopen sharp | Minimum lit fraction | Result |
| --- | --- | --- | --- |
| Docked SDR | 233 ms | 0.9363 | Pass |
| Docked HDR | 456 ms | 0.9356 | Pass |
| Popped-out SDR | 404 ms | 0.3390 | Pass |
| Popped-out HDR | 362 ms | 0.3390 | Pass |

Popped-out crops include surrounding black during window transitions. No black
sample after the first visible stand-in in any combination. Real display
changes still invalidate pictures; fullscreen bounds notifications no longer do.

Preparation held approximately 17.5-22.9 MB extra dedicated GPU memory and
557-845 MB shared GPU-addressed memory (WDDM process counters include driver
and renderer overhead; no exact per-pipeline allocation API). Independent
whole-app visibility peaks 3.12-3.40 GB remain within existing limits. No budget
or processing/output-math changes, including the exact HDR peak limit.

Evidence: `codebase/output/quick-library-check/batch5d-busy-{immediate,ready}-{tiff,arw}`,
`batch5d-visible-{dock,pop}-{sdr,hdr}`, `batch5d-grid-control`, `batch5d-ready-arw`,
`batch5d-restart-tiff`. The last pair supplies cache inventories and preparation
timings; its earlier timing helper did not require an active grid and those
first-sharp times are not used in the busy table above. Pixel PNG crops and
`wait-check.json` accompany the visibility reports. Slow checks: 8.2 minutes
total. Node 797 passed; Python 3051 passed, 3 skipped, the same known library-live
422/200 failure as 5b/5c. Fast logs: `codebase/output/batch5d-{node,pytest}.log`.
Output 29.1 -> 29.2 GB; temporary profiles and rejected-run scratch removed, test photos retained.


November 4 thumbnail-stall fix (parent `e34dfea`, this change; 2560 x 1440,
isolated plain Electron): after Grade handoff, the ten visible DxO optical
DNG camera pictures in original `HDR Test Images/DXO_PL_exported` appear
0.464-0.829 s after browse, no measured-memory waits; JPEG extraction alone
89-171 ms. Grade fallback handoff remains 1.973 s from availability / 3.408 s
from release (not the clean-picture <=500 ms route). This run is a memory
diagnostic, not a clean-handoff speed acceptance. Forced delivery collection
after that handoff took 105 ms including a 100 ms measurement delay, but
left 1.187 GB of live buffers. Standard 90-second grid: 29 pictures, no
acceptance errors, external peak 3.202 GB. Evidence:
`codebase/output/quick-library-check/thumbnail-memory/{scenario,report}.json`
and `thumbnail-memory-standard/report.json`. Prompt delivery-buffer release
and Grade peak memory remain open; see the thumbnail-stall brief.


November 5 hidden delivery lifetime (parent `be9f70b`; this change; isolated
Electron, 2560 x 1440): DSC07060.ARW 4000 x 2671 GPU delivery turns are
6.547 -> 6.705 s for export (+2.42%) and 2.768 -> 2.697 s for Proof (-2.58%);
both meet the 5% allowance. Complete export 28.370 -> 28.619 s (+0.88%).
Before/after export and Proof have the same encoded hash and 798.184-nit peak
against 800 nits. The DSC07061 edge-colour job pair is 5.138 -> 4.305 s;
this is one cold-profile pair, not a repeatable speed improvement claim.
Private bytes fall from 1.745 GB peak to 42.6 MB at two seconds (42.1 MB
pre-job), within 200 MB; the idle collector's ~415 ms observation is already
within tolerance. The previous loop held 1.230 GB at two seconds. No large
photo backing stores remain in the post-job heap. Keep existing idle GC.
DxO grid after Grade: ten pictures in 0.275-0.671 s, zero measured-memory
waits. Standard 90-second grid: 33 pictures, 3.290 GB external peak, passes.
Focused Grade peak remains 5.234 GB, outside the existing allowance; separate
Grade peak work remains. Evidence and exact conditions: archived
`library-thumbnail-memory-stall-2026-11-04.md`,
`codebase/output/delivery-lifetime/export-proof.json` and
`codebase/output/quick-library-check/delivery-lifetime-{before,after,standard}/`.


## November 5 - Batch 4c fault recheck (parent 9b3ca14)

Plain Electron 2560x1440, edited TIFF, SDR docked, default allowances.
Baseline entry/reopen/arrow return: 1.701 / 0.225 / 0 s; extended input runs
1.840-1.887 / 0.215-0.223 / 0 s. These are diagnostic observations, not
cold-speed qualification: the extended input probe had already entered the
photo. The committed harness moves that probe after timing. No speed claim.
Before/after errors: held F, deselected fullscreen lead and stream anchor
all reproduce before and pass after. No black frame or automatic zoom in
either. Fixed run external memory peaks at 3.685 GB and settles at 2.504 GB.
Evidence: `codebase/output/quick-library-check/batches45-{fault-baseline,scroll-before,fixed}`.

### November 5: Library/Grade native-owner follow-up

Paired Grade opening in the same Windows app/source: 5.674/5.706 s, within
5%, after warm-up (6.787 s). This is a live-scene diagnostic, not retained
backend-native qualification: native retained counters stayed zero. Peak
4.834 GB fails the unchanged 4.4 GB allowance; 60-second idle 1.986 GB.
Explicit retained-native attempts were refused before pairing. Conditions:
November 5, parent f37514b plus native gate changes; reusable hdr-test copies,
plain Electron, 2560x1440, no overlapping GPU run. Evidence:
`codebase/output/quick-library-check/batches45-grade-native-sampled/` and
`codebase/output/batches45-grade-native-{owner,smaller}.log`.

### November 5: Grade picture publication follow-up

Saved-grade availability to Library picture, plain Electron 2560x1440,
reusable two Sony RAW copies, tiled Fit, separate docked/popped-out launches:
SDR docked 380-387 ms (met 500 ms); HDR docked 442 ms/6.585 s (second misses;
6.239 s capture, 263 ms store). Popped-out SDR/HDR 0.992/3.376 s (not met).
Whole-app peaks 4.779-5.177 GB fail the unchanged 4.4 GB allowance. November 5,
parent 3ceb233 plus deferred screen encoding; no overlapping GPU runs.
Grid/filmstrip crops change in all four modes; separate stored-screen crops
change for docked HDR/SDR only. Evidence:
`codebase/output/quick-library-check/batches45-handoff-{dock,pop}-{hdr,sdr}/`.

### November 5: rapid fullscreen functional probe

Plain Electron, 2560x1440, reusable library-mixed-v1-run, default cold app,
parent f17239c plus rapid-navigation harness: first/reopen/back sharp waits
3.346/0.273/0 s. These are diagnostic conditions, not the prepared-pipeline
latency acceptance. Eight rapid arrow samples stay at Fit with visible
finished/stand-in pixels; scenario and independent memory checks pass
(peak 3.418 GB). Evidence:
`codebase/output/quick-library-check/batches45-rapid/`.

### November 5: Grade transient memory reduction (parent 3eea538)

Plain Electron, 2560x1440, default 4 GB, existing Sony 42 MP test-photo
copies, one app check at a time. Earlier checks in this task used parent
2a75f50; final checks include the separate fullscreen-selection commit
3eea538. No allowance, output arithmetic or delivery code changed. Proposed
hand-off timing tolerance recorded before measuring: 5% against previous
whole waits; existing 500 ms goal and paired-Grade 5% remain unchanged.

| Action | Final measurement | Acceptance |
| --- | --- | --- |
| Docked HDR saved-grade availability to picture | 474 ms / 6.061 s | First within 500 ms, second misses. First versus earlier 442 ms exceeds proposed 5%; Steve should try responsiveness before more timing investigation. Second improved from 6.585 s; no speed follow-up in this task. |
| Docked SDR availability to picture | 388-390 ms | Meets 500 ms and within 5% of earlier 380-387 ms |
| Popped-out HDR / SDR availability to picture | 3.259 / 0.914 s | Still miss 500 ms; earlier 3.376 / 0.992 s |
| Grade opening before / after retained native detail | 5.488 / 5.549 s (warm-up 6.673 s) | Paired result within existing 5% |
| Whole-app peaks, docked HDR / SDR; popped-out HDR / SDR | 4.199 / 4.185; 4.327 / 4.286 GB | All pass unchanged 4.4 GB; final samples 2.281-2.650 GB |
| Retained-native contention / full-screen native zoom peak | 4.005 / 3.373 GB | Pass; final samples 1.701 / 1.551 GB |

Full-screen native-detail development-to-draw log span is 3.803 s (draw
3763.5 ms); six-second observation, not a new speed acceptance. Native
contention establishes 508.7 MB retained bytes and observes zero retained/
upload bytes after Grade. Grid/filmstrip pixel changes pass all four hand-off
modes; stored-screen crops pass both docked modes. No other app errors.

Intermediate 128-row bands already reduced docked HDR/SDR peaks to
4.254/4.308 GB and retained-native peak to 3.784 GB, but popped-out HDR still
peaked at 4.561 GB (SDR 4.289 GB). That led to final 32-row bands. Intermediate
hand-offs: docked HDR 481 ms/6.193 s, SDR 365-414 ms; popped-out HDR/SDR
3.169/0.949 s. Intermediate paired Grade 6.426/6.747 s passes existing 5%
(warm-up 7.356 s). The first native attempt stopped on its folder-idle
precondition before Grade measurement; the selected-photo scenario then
passed. Do not treat these diagnostics as another speed baseline.

Evidence: `codebase/output/quick-library-check/memory-peak-handoff-{dock,pop}-{hdr,sdr}/`,
`memory-peak-native-selected/`, `memory-peak-zoom/`; isolated allocation/hash
census in `codebase/output/memory-peak-{diagnostic,after-final}.log`. The memory
PRD owns the peak breakdown. Two real decoded RAW arrays are byte-identical
before/after. No broad driver sweep was run.

## November 5: Library GPU-first native zoom

Parent `0860be2` plus this implementation; plain Electron, 2560 x 1440,
default 4 GB, idle, existing mixed-folder copies on D:. Single observed runs,
not a distribution. The harness now measures zoom-button click to native canvas
drawn. The supplied before figures were measured on `08ef96e`.

| Action | Target | Before -> after | Peak whole-app memory | Result |
| --- | --- | --- | --- | --- |
| 42 MP DSC00264.ARW click to detail | 2.5 s +10% | 6.54 -> 1.788 s | 2.092 GB | Met for the eligible grade; saved HDR Denoise temporarily disabled and exact sidecar restored |
| 48 MP DSC04375_DxO_clipped_target.tif click to detail | 3.5 s +10% | 11.81 -> 3.037 s | 2.264 GB | Met |
| Busy batch5c memory acceptance | <=4.4 GB | Existing busy scenario | 3.276 GB | Passed, no app errors |

Evidence: `codebase/output/quick-library-check/zoom-gpu-{raw-neutral,tiff-final,busy}/`.
The first-round RAW check with its saved Denoise enabled correctly kept the
backend route (2.628 GB peak). A preliminary TIFF run exposed a shader compile
error, fixed before acceptance; a subsequent draw revealed a full-size source
texture retry, replaced with reuse of the already packed regional proxy.
No timing target, numerical allowance or pinned finishing shader changed.

The final RAW run includes the pre-presentation empty-channel GPU guard; the
existing 99% exact-zero rejection rule is unchanged. The earlier eligible RAW
run before that guard measured 2.051 s / 1.863 GB. Both meet the agreed target.
Grade's unchanged source/viewport transport diagnostic completed its regional
source in 55.7 ms (first tile 44.3 ms), Fit source in 168.9 ms, with exact visible
ROI agreement. These are transport diagnostics, not end-to-end Grade timings.
Its app census peaked at 1.229 GB; the focused native GPU driver census peaked
at 1.916 GB (neither is the independent sampler used for the zoom rows).

## November 6: edited DSC00264.ARW opening in Grade (edge colour)

Steve's app log (one opening, Library running): click to first frame 48.7 s,
of which Edge colour 33.7 s on the CPU after the GPU result had one invalid
pixel; rest of RAW development 7.8 s; retouch reapply 6.4 s.

| Action | Before → after | Conditions / result |
| --- | --- | --- |
| CPU Edge colour, 42 MP synthetic clip, standalone | 26.8–27.2 → 8.6–9.0 s | 12 logical CPUs; strips on the shared CPU pool; output bit-identical; standalone peak 6.2 → 5.07 GB |
| DSC00264.ARW Grade first frame, CPU forced (edge colour) | 37.953 s (Nov 2) → 16.6–16.8 s (edge colour 9.0 s) | `edge-colour-raw.js`, Electron 2560x1440, two runs |
| DSC00264.ARW Grade first frame, GPU route | 13.571 s (Nov 2, GPU accepted) → 26.0–26.3 s | Both GPU attempts rejected on this machine's faulty graphics memory in both runs, then CPU (edge colour 19.5–19.8 s); driver's GPU assertion fails for that reason |

### November 6: CPU Edge colour memory

| Action | Before → after | Conditions / result |
| --- | --- | --- |
| CPU Edge colour working memory, 42 MP | 28.3–29.2 → 10.5 full-size planes (about 4.8 → 1.8 GB) | tracemalloc above inputs, synthetic clip; output bit-identical; 9.6–10.5 s |
| Library CPU route after rejected GPU result, DSC00264, whole-app peak | 5.11 / 4.60 GB over ceiling → no over-ceiling event; largest sample 3.46 GB | `library-temporary-recovery.js`, Electron 2560x1440, isolated cache; CPU reconstruction 9.3–10.0 s |

### November 6: virtual-copy refresh

Parent a5f9db6 plus the virtual-copy refresh fix; plain Electron at 2560x1440,
4 GB setting, existing library-live-grid unedited RAW, disposable profile restored
by the harness. Proposed timing variation allowance: 5%; no existing target changed.
Confirmation to selected copy with a visible picture: before, not reached within
60 s; after, 214 ms (54.5 ms create request). The listing was being reused and
compact rows misread virtual IDs as extensions. Evidence:
`codebase/output/quick-library-check/v1-copy-{before,after}/`.
The ordinary camera-preview probe (hdr-test unedited _DSC0956.ARW) reached its
first visible picture at 199 ms and 2560 surface at 250 ms; it does not qualify
heavy-grade cold drawing. Evidence: `quick-library-check/v1-cold-heavy/`.

### November 6: Grade-to-Library idle scope wait

Parent 2ea6408, publication wait fix, plain Electron 2560x1440/default 4 GB,
hdr-test reusable copies, two tiled-Fit photos. Existing 500 ms target and 5%
variation allowance unchanged. Docked HDR first/second 429/974 ms after,
438 ms/6.796 s before. Second capture waiting: 5.917 s to below 1 ms;
post-fix capture 215 ms, storage 585 ms. Pixel-change checks pass for grid,
filmstrip and stored screen; second photo still misses 500 ms.
The first diagnostic and the 5.438 s heavy-ARW cold probe overlapped the fast
Python suite, so that heavy-probe timing is diagnostic under CPU contention,
not acceptance. The 1.394 s library-live-grid probe used a neutral grade and
camera preview; it does not qualify heavy grades or GPU cold drawing.
Evidence: `codebase/output/quick-library-check/v1-handoff-{diagnostic,wait,after}/`
and `v1-heavy-{cold,real}/`. One intermediate app run failed because of an
editing error; the file was restored and syntax checked before the final run.

### November 6: embedded TIFF stand-in and four-mode hand-off follow-up

Parent 1d92c83 plus shared mezzanine admission/embedded-preview work. Plain
Electron 2560x1440, default 4 GB, isolated profiles. Reusable synthetic float TIFF
3000x2000 with 64x32 embedded JPEG: first captured stand-in sample 122 ms,
nonblack through sharp replacement at 2.768 s. This is preview visibility, not a
new sharp speed target. Evidence: `quick-library-check/v1-mezzanine-standin/`.

Final hand-off modes using hdr-test copies: docked SDR 347-385 ms (passes 500 ms),
popped-out HDR 716 ms and SDR 827 ms (still fail). Grid, filmstrip and separate
stored-screen crop-change checks pass in all modes. No output tolerance changed.
Evidence: `quick-library-check/v1-handoff-{dock-sdr,pop-hdr,pop-sdr}/`.

### November 6: true heavy-grade immediate entry

Parent 1d92c83 plus mezzanine fixes, fresh plain Electron at 2560x1440/default
4 GB, preserved batch5-edited/20250412_0039.ARW with perspective/crop/brush,
no competing suite: 4.18-4.21 s selection to sharp. The 5% timing-variation
proposal is unchanged; the ordinary-first-open goal is still unmet. A redundant
header-query experiment stayed within that variation and was removed; no speed
gain is claimed. The old 5d prepared-busy result remains accepted, but does not
qualify true immediate entry. Evidence: `quick-library-check/v1-heavy-cold-final/`
and `v1-heavy-header-after/`.

### November 6: heavy-grade virtual-copy indexing

Parent 1d92c83 plus the mezzanine/copy-index fixes (mezzanine committed as
618beb0), fresh plain Electron 2560x1440/default 4 GB, preserved batch5-edited
20250412_0039.ARW with perspective/crop/brush. Existing proposed 5% timing
variation unchanged. Confirmation to selected copy with picture: before,
16.17-16.34 s; after, 1.797 s. The original create request was 136 ms; an old
observed-document expansion removed the new copy until the next folder check.
The copy grade is now indexed in its creation transaction and observed-document
expansion honors a newer acknowledged baseline. No source redevelopment or
pixel change is needed for this fix. Evidence:
`quick-library-check/v1-copy-heavy/`, `v1-copy-heavy-trace/`, `v1-copy-heavy-after/`.

The heavy-copy benchmark exits nonzero on its existing 250 ms frame-gap check:
startup gap 1.734 s before / 1.934 s after, with a later 352 ms gap in the final
run. The copy picture wait improved, but cold-folder responsiveness remains
open under 5b. No frame-gap limit or timing target was relaxed.

Final normal-TEMP fast validation: 813 Node; Python 3,077 passed/three skipped,
with only the known remembered-failure check failing. The final 90-second
standard Library run (v1-copy-index-final) has no picture/memory error but fails
its unchanged 250 ms frame-gap limit at 1.855 s. Earlier v1-loose-final passed.
No repeat was used to seek a lower number; cold responsiveness stays open in 5b.
Output ended at 29.5 GB (started 29.3 GB).

### November 7: Focus and Exposure on undeveloped RAW photos

Tolerance (brief, November 7): the first grid overlay on a camera preview
within 1.5× a developed photo of the same file. Driver
`tests/library-raw-overlays.js`, 2560×1440, fresh profile, cold maps
(hard-linked copies under new names), parent 3874f17, commits fd9298d and
40048320, two runs.

| Action | Target | Latest measured | Conditions | Status |
|---|---|---|---|---|
| Grid, E key to first Exposure overlay, undeveloped RAW (camera preview) | ≤ 1.5× developed | 1.331 to 2.372 s | 3 RAWs (DSC07060.ARW, IMG_0114.CR2, IMG_3129.CR2) | Met (about 1.0×) |
| Grid, S key to first Focus overlay, undeveloped RAW | Report | 1.853 to 2.876 s | Same folder, Exposure already on | Baseline |
| Grid, E key to first Exposure overlay, developed RAW | Reference | 1.341 to 2.359 s | 2 RAWs (DSC07060, IMG_3129 under new names), after Develop | Baseline |
| Single, S key to first Focus overlay (half / full), undeveloped RAW | Report | 3.40 s / 10.85 to 11.89 s | DSC07060.ARW; full map is the native RAW decode | Baseline |
| Camera-preview registration added to each RAW map | Report | about 0.1 to 0.4 s | ECC at 640 px; DSC07060 0.40 s, IMG_3129 0.12 s (script) | Baseline |


November 8 grid-rail follow-up (uncommitted on `3e207088`, 2560x1440,
90-second default mixed-folder check, concurrent Python suite): first picture
2.8 s, ten 7.4 s, twenty 10.8 s; no picture errors. Functional layout check,
not a speed comparison. Report: `codebase/output/quick-library-check/grid-rails/report.json`.

| Saved grade available ? Library picture ready (Nov 8 fullscreen/thumbnail check) | 500 ms | 288?358 ms | Uncommitted on 2a65d14b; 90 s quick check, library-live-grid disposable copies, autosave + manual save, SDR Library, concurrent Python suite; zero blank tiles, two untouched thumbnails reused; output/quick-library-check/fullscreen-return/report.json |
| Return from Grade ? edited thumbnail (Steve's 8807 log review) | No blank tiles | 48.5 ms (one observation) | Nov 8, running app; saved Portra 400 on PA168807.ORF; thumbnail loaded and shown on return, PA168806.ORF stayed ungraded. Diagnostic, no performance comparison |
| Library Stage A cold-folder diagnostic | No speed qualification | 41.579 s (one observation, not a range) | November 7, 2026; 4b8a549a + driver repair; 2560x1440, D:/Photos/HDR Test Images, concurrent CPU suite; first metadata 40.503 s, first pixel request 40.396 s; peak three probes | Diagnostic only |

## November 26: Library Stage A asset-policy recheck

| Action | Target | Result | Conditions |
| --- | --- | --- | --- |
| Open the cold HDR Test Images folder to its first picture | Diagnostic only, no speed qualification | First metadata 385–395 ms, first pixel request 392–402 ms, first completed picture 815–816 ms. Peak two concurrent picture requests. | MacBook Neo, A18 Pro, 8 GB, 1408x794, two locked Electron Stage A passes on `3cd32a5e` plus the asset-policy test fix. No before/after speed comparison. |

### November 8, 2026 ? focused release-check repair

Measured on main `50822a19` plus this grouped repair, serial shared-lock Electron,
2560 x 1440; warm processes and uncontrolled OS disk cache. Driver setup now
explicitly develops ungraded fixtures and publishes retained scenes before a
route switch. These are diagnostic preparations, not a new whole-folder target.

| Action | Observed | Conditions / result |
| --- | --- | --- |
| RGB scene preparation, paired 640/2560 requests | JPEG median CPU 3.27 s / GPU 0.38 s; PNG 1.28 s / 0.49 s | Three fresh paths per route, alternating order; HDR/SDR pixel limits unchanged. Native disk planes use the stored diagnostic route; viewer retention is checked separately. |
| RAW paste preparation | Cold CPU 6.60 s; reused GPU-prepared source 0.039 s | DSC07072.ARW, three concurrent reuse requests; unchanged paste wrote no sidecar. |
| Denoise 42 MP measurement | CPU 0.795 s / GPU 0.181 s, compute 0.111 s | Single Grade measurement; corpus finished-pixel comparisons passed. |
| Export with live tiles, Export closed / open | 26.010 / 25.941 s per photo; warm-up 28.931 s | Same three reusable ARWs, GPU Ultra HDR JPEG, maximum fidelity; within the existing 5% allowance, no progress-driven tile redraws. |

Additional codec-source three-repeat medians in the same repair: CPU/GPU JXL
0.868/0.337 s, direct AVIF 1.435/1.061 s, HEIC 0.574/0.290 s. These are source
preparations, not displayed-picture timings. The large precision-source timing
run remains incomplete at measured-memory admission; no speed claim follows.

### November 8: precision-source memory-ownership repair

`d4b2b401`, shared-lock Electron 2560x1440, default 4 GB, disposable test
profile; three fresh paths per route, alternating order, warm processes and
uncontrolled OS cache. CPU suite overlapped this diagnostic. These are scene
preparations, not timings to a displayed picture; no new speed qualification.

| Action | Observed | Conditions / result |
| --- | --- | --- |
| EXR paired 640/2560 scene preparation | Median CPU 8.887 s / GPU 4.013 s | All repeats complete, including formerly blocked gpu-2.exr |
| Float TIFF paired 640/2560 scene preparation | Median CPU 5.782 s / GPU 3.773 s | All repeats complete |

The driver then fails its unchanged starting HDR source-peak assertion
(1188.2466 versus 1180.0155 nits); finished-pixel comparison is not reached.
No image tolerance or budget was changed. Log: `codebase/output/precision-fix-source.log`.

Precision-rendition in the same locked validation: seven fixture scene
preparations 0.425-1.202 s (JPEG/PNG, edited PNG/16-bit TIFF, signed layered
EXR, BT.709 TIFF, 100-nit-reference-white EXR); all HDR/SDR finished-pixel
comparisons pass. Log: `codebase/output/precision-fix-rendition.log`.

### November 8: precision-source peak diagnosis

`e22f4f20` plus diagnostic-only assertion context; shared-lock Electron,
2560x1440, disposable test profile, default memory, concurrent final Python
suite, warm processes and uncontrolled OS cache. Three alternating fresh paths
per route. These are preparation times, not action-to-displayed-picture timings;
no speed qualification or budget change follows.

| Action | Observed | Conditions / result |
| --- | --- | --- |
| EXR paired 640/2560 preparation | Median CPU 8.454 s / GPU 3.324 s | All repeats complete |
| Float TIFF paired 640/2560 preparation | Median CPU 4.342 s / GPU 3.353 s | All repeats complete; then unchanged starting-source-peak assertion fails |
| CPU input preparation probes | TIFF reduced 0.881 s / native 0.370 s; EXR native 1.616 s | Single read-only probes isolating the peak difference; decoder plus metadata only, not whole Library wait |

Log: `codebase/output/precision-peak-source.log`. The TIFF peak changes before
GPU processing, from full-source 1180.0155 nits to reduced-source 1188.2466 nits.
Historical October 31 reduction reproduces it. See the Library module PRD's
November 8 peak diagnosis; no assertion or numerical tolerance was relaxed.

## November 8 — Grade picture installed on return to the Library (uncommitted on ae64cbb2)

| Action | Target | Observed | Conditions/result |
| --- | --- | --- | --- |
| Saved grade available → Library picture ready (Library hidden) | 500 ms | Autosave 358 ms; manual Save 255 ms | `quick-library-check.cjs --grade-handoff --grade-handoff-sdr`, plain Electron 2560x1440, library-live-grid copies; picture now installed on return, so this is ready time |
| Return to Library → edited tile replaced | Log separately | 41 ms | Old tile shown until then; 0 blank frames over 30 frames |


### November 10: Exposure overlay investigation (no app changes)

Baseline commit `50c8597c`. Diagnostic comparison band proposed before runs:
10% for normal variation, not a change to an acceptance target. Fresh-profile
Electron at 2560 x 1440, existing shared
`output/test-photos/gpu-denoise-measurement/DSC07060.ARW` (42 MP Sony RAW),
no photo copies or development, uncontrolled OS disk cache. One app run;
these observations are not ranges or a general performance qualification.
The endpoint is a populated visible overlay canvas, excluding display scan-out.

| Action | Measured | Conditions |
|---|---|---|
| E to first Exposure, cold map | 1.827 s | Map request 1.606 s; reported map construction 1.533 s; PNG response 8.5 ms. Remaining time includes input, decoding/drawing and automation observation. |
| E to Exposure, map retained in memory | Grid 11 ms; Single 16 ms | Same photo/session; validation still requests the stored map. |
| CPU map stages, process/OS warm | 0.995-1.050 s | Two standalone diagnostics: exposure source 0.865-0.910 s (includes mask math 0.521-0.535 s and luminance preparation 47-95 ms); pooling 82-84 ms; preview extraction 8-19 ms; registration 37-39 ms. Nested stages must not be added together. |
| Isolated RAW threshold/mask calculation | Existing 0.733-0.741 s; scratch candidate 0.337-0.365 s | Three paired in-memory runs, same RAW. Candidate uses scalar black/white levels on repeating sensor-pattern slices instead of full-frame level arrays; both full-resolution Boolean warning masks compare exactly. No production code changed; not a whole-wait result. |

The candidate saves about 0.37-0.40 s in this isolated calculation. Against
the observed 1.827 s app wait this suggests roughly 20% less waiting, provided
the saving carries through. It does not establish an end-to-end improvement.
Other RAW patterns, channel levels, orientations and formats remain untested
for the candidate. The first failed harness attempt could not create a hard
link on D:; the successful run reused an existing test-photo folder instead.
Log: `codebase/output/exposure-investigation.log`. Scratch scripts removed.


### November 10: Exposure CPU implementation

Baseline `3c257e43` records the earlier app observation on `50c8597c`.
Implementation on that baseline, same existing 42 MP Sony
`output/test-photos/gpu-denoise-measurement/DSC07060.ARW`, fresh disposable
profile, Electron 2560 x 1440, one photo, no concurrent parent test suite;
OS disk cache uncontrolled. Same E-key to populated visible canvas endpoint
and proposed 10% diagnostic comparison band. These are single observations,
not a speed qualification across photos or a new acceptance target.

| Action | Earlier observation | After implementation | Status |
|---|---|---|---|
| Cold map, E key to visible Exposure | 1.827 s | 1.337 s | About 27% less waiting; synthetic mask equality and RAW app behavior pass |
| Retained map, E key to visible Exposure | 11 ms | 8 ms | Immediate; no regression claim based on millisecond variation |

Log: `codebase/output/exposure-implementation-check.log`. Repeating sensor
slices avoid full-frame black/white level arrays. The check also verifies
Focus full refinement survives Exposure toggles without developing the RAW.


November 10 grouped-fix Library smoke (`13d56cf0` plus deletion changes,
2560 x 1440, default 90-second mixed-folder run, concurrent Python suite):
first picture 1.1 s, ten 1.8 s, twenty 10.3 s; no picture/memory errors.
Functional smoke, not a speed comparison. Report:
`codebase/output/quick-library-check/exposure-delete-fixes/report.json`.
The Delete UI check initially exceeded its unchanged 30-second wait while
fresh deletion searched the existing Recycle Bin. Fresh-present files now
skip that recovery search; the full mixed-delete and neighbour-navigation
driver passes within its original timeouts. No deletion speed target or
numeric end-to-end improvement is claimed.


### November 10: Focus first-result work

Baseline `7194e20f`, then the Focus changes on it. Proposed comparison band
before measurement: 10%, diagnostic only; existing acceptance limits unchanged.
Fresh disposable profile, Electron 2560 x 1440, Single with filmstrip on the
same existing 42 MP `output/test-photos/gpu-denoise-measurement/DSC07060.ARW`;
no photo copies/development, no concurrent parent test suite during timing,
OS disk cache uncontrolled. One app observation per version, not a camera
benchmark or a statistical range. Endpoint is populated overlay canvas,
excluding display scan-out.

| Action | Before | After | Assessment |
|---|---|---|---|
| S to first half Focus overlay | 2.366 s | 1.861 s | About 21% less waiting |
| S to full Focus refinement | 10.299 s | 9.311 s | Within 10% band; no clear improvement claimed |
| Retained map, S to Focus | 18 ms | 17 ms | Immediate; ordinary variation |

Before/after logs: `codebase/output/focus-investigation.log` and
`codebase/output/focus-after.log`. Before has two simultaneous half metadata
requests, one failing; after has one half and one full, both successful.
A separate warm-process CPU diagnostic of the old calculation found native
source decode/preparation 3.466 s and Focus analysis 3.058 s; the latter
included two identical fine smoothing passes of about 0.56 s each. Quick
source decode was 0.629 s and analysis 0.774 s. Those isolated stages exclude
app scheduling and cannot be added to the app observations; they explain
why source preparation and full analysis remain the next full-quality costs.
Stage log: `codebase/output/focus-stages.log`. Only duplicate requests and
identical fine smoothing were removed; output quality and budgets unchanged.


Focus grouped-check Library smoke (November 10, `7194e20f` plus Focus changes,
2560 x 1440, 90-second mixed-folder check, concurrent Python suite, Focus off):
first picture 0.9 s, ten 2.0 s, twenty 7.4 s, peak 2.982 GB; no picture/memory
errors. Existing 250 ms frame-gap gate failed at 1,952 ms. This is the already
recorded general Library drawing-gap class, outside Focus work; no rerun,
limit change or investigation. Report:
`codebase/output/quick-library-check/focus-shared-maps/report.json`.


### November 10: next overlay wins, read-only CPU prototypes

No app implementation change after `c38609b2`. Same shared 42 MP Sony RAW,
warm/uncontrolled OS cache, standalone CPU processes, no concurrent parent
check or new photo copies. Existing 10% diagnostic app band and exact Focus
map/noise checks are unchanged. These are isolated paired experiments,
not action-to-overlay measurements, and cannot be added as an app speed claim.

| Experiment | Current stage | Prototype stage | Agreement / limitation |
|---|---|---|---|
| Focus analysis, existing OpenCV separable filters, same weights and axis/edge order | 2.521 s | 1.210 s | Finished small map byte-identical on this RAW; noise differs by -2.21e-8. Noisy and sharp-edge controls were also tried. Not accepted as an exact replacement. |
| Focus analysis, native coarse filter only, original fine/noise path | 2.916 s | 1.775 s | Noise exact; one of 165,834 map cells differs. Not accepted as an exact replacement. |
| Full source loading without constructing a Grade session | 3.764 s | 3.231 s | All source pixels exactly equal on this RAW. Still includes 0.717 s of HDR classification, which Focus does not consume. |

Logs: `codebase/output/focus-native-prototype.log`,
`focus-coarse-native-prototype.log`, `focus-source-only-prototype.log`.
Different experiment baselines are not cross-run comparisons. No test,
threshold, precision guarantee or agreement tolerance was weakened. OpenCV
is already an installed dependency. Production adoption needs whole-wait
measurement and output checks; no whole-wait gain is measured here.


### November 10: source-only Focus and full-map reuse acceptance

Based on `9d7d9e6a`; native filters rejected, existing math unchanged.
2560 x 1440 Electron, fresh disposable profiles, existing 42 MP Sony RAW
`output/test-photos/gpu-denoise-measurement/DSC07060.ARW`, Single+filmstrip,
no parent suite during timing; OS cache and other workspace activity not
controlled. Existing 10% diagnostic band, no acceptance limit changed.
Two cold observations, including timing phases completed before a later
renderer-reload harness error; the corrected complete check also tests disk
reuse. The whole-wait endpoint is populated overlay canvas, not scan-out.

| Action | Observed | Assessment |
|---|---|---|
| S to initial Focus | 1.851-1.877 s | Same as prior 1.861 s within timing band |
| S to full Focus | 8.295-9.852 s | Prior 9.311 s lies in the range; no firm cold gain claimed |
| Retained full validation/show | 36-43 ms | Immediate; validates full without half work |
| Disk-only full, half map absent, fresh Library renderer | 35 ms (one observation) | No half construction requested; actual full cache reused |

Evidence: `codebase/output/focus-options-app.log`,
`focus-options-observations.json` (both cold observations),
`focus-options-parity.log` (exact Sony/Canon source arrays),
`focus-options-interface.log`, `focus-options-unit.log`.
No extra image copies or new cache allowances. Source-only loading is kept
for removing unused setup with identical pixels; its cold whole-wait benefit
is not established by these observations.

Grouped 90-second Library smoke, Focus off, concurrent Python and unrelated
DNG work: first picture 3.5 s, ten 4.9 s, twenty 12.4 s; peak 3.196 GB and no
picture/memory errors. Existing frame-gap gate fails at 2,007 ms. Functional
smoke, not an overlay performance comparison; no rerun or tolerance change.
Report: `codebase/output/quick-library-check/focus-source-and-reuse/report.json`.


### November 10: camera-first cold RAW Focus culling

Based on `1ee69b99`, camera-first implementation in this commit. Steve's
new goal is roughly one second to a useful provisional overlay per photo;
precise RAW detail may follow. Existing 10% diagnostic comparison band stays
unchanged. The quick map intentionally measures the camera JPEG, so it is
not a precision-equivalent comparison with the previous RAW half map.

2560 x 1440 Electron, fresh disposable profiles with no pre-existing overlay
maps, shared `output/test-photos/badminton-42mp` (forty 42 MP Sony RAWs),
Single+filmstrip then fullscreen. Embedded picture is visible before S;
folder-open latency is excluded. No parent suites during these timings.
OS cache/other workspace activity uncontrolled. Endpoint: populated current
picture's overlay canvas, not physical display scan-out. Two final runs:
after listing settled and pressing S as soon as a camera picture appears
while the folder is still filling in. Each navigates nine new photos;
subsequent maps can be prefetched during that same cold folder visit.

| Action | Current observations | Conditions / limit |
|---|---|---|
| S to first camera Focus | 0.815 s settled listing; 1.184 s early scan | Approximately one second; early condition is 184 ms over 1.0 s, not a universal under-one-second guarantee |
| Next photo to picture + camera Focus, Single/filmstrip | 109-263 ms | Six subsequent photos in each run, maps may already be prepared by filmstrip |
| Next photo in fullscreen to picture + camera Focus | 80-94 ms | Three further photos in each run |
| Camera-map construction inside helper | 422-578 ms | Includes extraction, conversion and analysis; excludes admission/transport/presentation |

Both complete runs confirm no native full build during rapid navigation,
then a full map after dwelling; Focus does not publish development. Earlier
background-priority exploratory runs gave 1.237-1.960 s first presentation
and prompted the selected-picture admission/ordering fix; they are not the
current result. The initial driver misread `cache_hit` (the API validates
published cache after every build); final coldness is checked before S by
asserting no `.map.npz` files exist in the disposable profile. An intermediate
priority trial exposed the old API priority restriction; fixed before final
runs. These driver issues did not require changing an acceptance tolerance.

Evidence: `codebase/output/focus-camera-cold-priority.log` (settled),
`focus-camera-cold-early.log` (early scan; ten distinct photos),
`focus-camera-cold.log` (earlier background-priority exploration).
Standalone diagnostic `focus-camera-stages.log`: source extraction/conversion
0.227 s, analysis 0.089 s on DSC07187, outside app contention; not additive
to an app saving claim. No GPU route, RAW copies or new cache allowance.

The grouped 90-second Library Single smoke passes: no errors, ten Single
steps, peak 2.419 GB, longest drawing gap 212 ms (250 ms gate). First picture
1.1 s, ten pictures 5.3 s; Focus off with concurrent Python tests, so these
are functional smoke figures, not Focus performance measurements. Report:
`codebase/output/quick-library-check/focus-camera-culling/report.json`.


### November 10: Exposure one-second target, temporary CPU/scheduling trial

Based on 8eacf8ee; no production edits retained. Existing 10% diagnostic band
unchanged. 2560 x 1440 Electron, fresh disposable profiles, shared forty-photo
badminton-42mp Sony RAW folder. First camera picture visible before E, early
folder scan; OS cache/other workspace activity uncontrolled. No concurrent
parent suite. Endpoint: current-picture overlay canvas, not physical scan-out.
Each case is one observation plus three immediate ArrowRight steps; later
results may be prefetched. Focus-on cases press S, wait for camera map, then E.

| Case | Current first E | Selected priority + exact mask trial | Remaining next-photo tail |
|---|---|---|---|
| Exposure alone | 1.440 s | 0.996 s | Current 3.170 s; trial 2.100 s |
| Exposure with Focus on | 3.056 s | 1.314 s | Current 3.378 s; trial 1.959 s |

Current first helper work is 0.979/0.938 s, with little helper yield; alone
has about 0.345 s dispatch-to-helper admission, Focus adds much more waiting.
The trial keeps approved memory estimates and allowances unchanged; selected
Exposure uses priority 30 and existing main lane, filmstrip 85/kept. It
preserves sensor masks and registration. It is not consistent one-second
culling yet. A further reserved-browser-slot trial gives first E 1.033 s
alone / 0.774 s with Focus, but tails 1.770/1.763 s; not kept. The alone
change is within the diagnostic band, not an improvement claim. Full individual
navigation observations are in the diagnostic JSON/logs below.

Isolated candidate mask stages: Sony DSC07187 358 to 169 ms, Canon portrait
IMG_0114 164 to 73 ms, Canon landscape IMG_3129 154 to 76 ms, masks exactly
equal. Synthetic phase/tiny/odd/channel/float cases also match. In-app trial
retains full colour-map verification and fallback; pooled masks stay exact.
An initial incomplete-CFA tiny-frame error was fixed before passing parity.
The old priority test is intentionally inapplicable during foreground trial,
not loosened; it passes again with all 40 focused checks after restoration.

Isolated Sony build: make 0.641 s, total 0.664 s; raw mask 353 ms, pooling
about 40 ms twice, registration luminance 67 ms, embedded JPEG extraction
19 ms, ECC 35 ms. Cache cleanup hit a Windows-held SQLite ledger after that
first result and stopped a second sample. Later three-RAW mask diagnostic
completed: sensor access 49 ms Sony, 248-286 ms Canon. Separate diagnostic
costs are not additive app savings. A GPU transfer/filter would leave RAW
reading/admission intact and has no evidenced 50% whole-wait benefit.

Reserved-slot next-photo trace, alone: browser queue under 1 ms; filmstrip
request waits about 1.035 s before a cancelled helper, replacement selected
request waits 0.757 s before 0.881 s work. With Focus, selected helper queue
0.445 s and work 0.791 s. Prioritize admission/cancellation/source readiness
rather than browser concurrency or dropping verified placement.

Evidence in codebase/output: exposure-cold-{alone,focus}.log,
exposure-prototype-{alone,focus}.{log,json}, exposure-reserved-{alone,focus}.
{log,json}, exposure-stages.log, exposure-mask-prototype.log,
exposure-prototype-parity.log, exposure-restored-checks.log.


November 10 implementation experiment 1, based on 91b374c7: mask-only change,
original priority/admission untouched, same Sony burst/early scan/fresh
profile/2560x1440 conditions and existing 10% diagnostic band. First E alone
1.199 s; next 3.199/0.108/0.100 s. Focus-on first 2.983 s; next
2.459/0.084/0.088 s. One observation each, later maps may be prefetched. Alone
first improves versus 1.440 s; Focus-on first remains within band of 3.056 s.
Do not attribute the larger scheduling-prototype gains to mask changes.
Evidence: codebase/output/exposure-mask-only{,-focus}.json and matching app
logs; exposure-mask-only-unit.log. No concurrent parent suites.


November 10 implementation experiment 2, mask simplification plus selected
Exposure priority/main lane. Same conditions/band as experiment 1. First E
0.880 s alone, next 3.481/0.097/0.114 s; with Focus first 1.654 s, next
1.462/1.158/2.144 s. First presentation improves, consistent one-second
navigation not achieved. No memory rate/allowance change. Evidence:
codebase/output/exposure-selected{,-focus}.json and matching app logs.


November 10 implementation experiment 3, pending-job sharing added to
experiment 2 with unchanged memory rates: alone E 1.073 s, next
3.014/0.098/0.091 s; Focus E 1.631 s, next 1.445/0.947/2.504 s. Same
conditions/10% band. No reliable overall benefit; the extra source/epoch
job table, promotion callbacks and 150 ms handoff grace were removed.
Evidence codebase/output/exposure-shared{,-focus}.json and app logs;
exposure-shared-unit.log. No repeated runs to chase a number.

Separate standalone Windows RSS measurement of the retained mask path,
2 ms sampling after native-library initialization, one fresh process per
photo; concurrent Python checks, so no speed claim from these runs. Source
masking/pooling/alignment only; no retained cache or picture copies. Candidate
sizing uses the existing measured-peak-plus-25% method, no approved rate
changed. Sony DSC07187: 385.6 MB increase, 9.10 bytes/visible sensor pixel;
Canon IMG_0114 167.0 MB, 9.27; Canon IMG_3129 167.3 MB, 9.24. Including
25% headroom gives 11.37-11.59 bytes/pixel in these cases, versus the current
CPU-development reservation rate 25. This supports a limited rate-12 trial
on tested ARW/CR2 flat RAWs, not a universal rate or whole-app memory proof.
Unknown/other formats must retain the existing estimate. Keeping a changed
estimate remains Steve's decision. Evidence exposure-memory-{sony,canon-
portrait,canon-landscape}.log; script tools/exposure-memory-diagnostic.py.


November 10 final memory-reservation experiment, after fast suites completed:
retained mask/selected priority plus temporary Exposure-only 12 bytes/raw
sensor pixel for flat ARW/CR2; CPU lane/count/limits unchanged, other formats
keep CPU estimate. Same fresh-profile Sony/early-scan/band conditions. Alone
E 1.332 s, next 2.652/0.100/0.096 s; Focus E 1.921 s, next
1.110/1.764/0.095 s. No dependable overall improvement; estimate restored,
not proposed for adoption from this trial. Evidence exposure-memory-trial
{,-focus}.json and app logs. No production rate change retained.

Final retained implementation remains experiment 2 (0.880/1.654 s first E,
not a claim that all cold navigation meets one second). Full fast suites run
once after removing shared-job prototype; the memory trial afterward was
restored byte-for-byte. Functional 90-second Single smoke, Focus off and
concurrent Python tests: first picture 1.0 s, ten 7.4 s, peak 2.545 GB,
longest drawing gap 194 ms, no errors. Smoke report is authoritative for its
exact figures: codebase/output/quick-library-check/exposure-mask-priority/
report.json. These are not Exposure performance comparisons.


Follow-up temporary combined reservation/classification trial: Exposure
uses its own diagnostic job kind (not a full-development slot) plus the
same measured rate-12 eligibility/fallback. Alone E 1.322 s, next
1.487/0.100/0.101 s; Focus E 1.640 s, next 1.805/1.481/0.087 s.
Source files restored byte-for-byte afterwards. Next-photo tails improve
versus retained experiment 2, while first activation alone regresses;
not a universal one-second result. Keeping a lowered approved reservation
was pending Steve's decision at that point. It is superseded by the approved,
header-only production implementation below. Evidence exposure-kind-trial{,-focus}.json and app logs. All trials
are single observations under the earlier recorded conditions, not a timing
range or a repeated paired confidence estimate.


### November 10: approved Exposure reservation, header-only implementation

Based on f5997117; Steve approved rate 12 for verified flat ARW/CR2.
Production eligibility uses TIFF/JPEG headers; the earlier raw_type probe
silently unpacked RAW pixels before admission and is not retained. This
corrects both admission safety and unnecessary first-request work. The new
job kind does not spend full-development slots; conservative fallback keeps
both old CPU bytes and CPU kind for unsupported/uncertain input.

Same shared forty-photo Sony burst, fresh disposable profiles, 2560x1440,
first picture ready before E, OS cache/workspace activity uncontrolled,
existing 10% diagnostic band. No concurrent parent suite for speed samples.
Rapid alone: E 1.173 s; next 0.210/2.172/0.102 s. Rapid with Focus: E
1.400 s; next 1.011/1.629/0.110 s. Paced with Focus (one second after each
shown map before next): E 1.078 s; next 1.387/0.109/0.098 s. Sampled whole-app
maximum from grant logs 2,436,798,165 bytes; ceiling 4,000,000,000. The three
navigation observations may include same-visit prefetch. Endpoint is current
picture's populated overlay canvas, not physical scan-out. One observation
per condition; no claim all cold photos appear in one second.

Evidence: codebase/output/exposure-approved{,-focus}.json and app logs;
exposure-approved-paced-memory.json and app log; actual real ARW/CR2 grant
kind/bytes in exposure-approved-real-reservations.log. Functional concurrent-
Python Canon/combined-overlay run: E 6.020 s, next 4.511/1.603/2.621 s,
sampled peak 2,714,490,580 bytes; both Canon maps aligned and PNGs served.
These CPU-contention timings are not comparisons to isolated samples.
Evidence exposure-approved-canon-functional.json and app log. Source photos
were reused read-only; no RAW copies or changed cached-map allowance.


Additional cancellation acceptance, Focus on, eight ArrowRight events at
100 ms intervals without waiting for maps: first E 1.444 s; the entire
keypress burst plus current-map recovery took 2.344 s. Sampled whole-app
peak 2,657,284,091 bytes against 4 GB ceiling, within unchanged protected
peak rule; no source development or page errors. This is recovery evidence,
not eight individual overlay latencies. Evidence exposure-approved-cancel-
memory.json and app log. No concurrent parent suite in this run.

Grouped functional Single smoke: 90 seconds, concurrent Python checks,
Focus off; no errors, sampled peak 3.464 GB, longest drawing gap 124 ms.
Report codebase/output/quick-library-check/exposure-reservation/report.json
owns its picture-load timings; they are not Exposure speed comparisons.


## November 10: component-sheet appearance smoke

At 3afcdc2b, the standard 90-second mixed Library check (concurrent Python
suite, no speed comparison) showed first/ten/twenty pictures in 1.2/1.9/8.9 s.
Its longest drawing gap was 1,680 ms, outside the existing 250 ms limit;
main-thread block 143 ms, sampled peak 3.432 GB and no memory violation.
DSC01226.ARW reported invalid GPU development pixels; five files were not
shown by the end. No unrelated processing investigation, rerun or budget
change. Report: codebase/output/quick-library-check/component-pass/report.json.

## November 11: W3 original-file command audit

Target (Steve, release task): single-photo action under 1 s, with marks and
settings not blocked. **Not met / screen completion unverified.** Working
change based on 40c633c9; cache bookkeeping commit in this branch.

| Backend plan + execute | Before | After |
| --- | --- | --- |
| Rename | 4.329-11.543 s | 1.001-1.074 s |
| Move | 4.266-4.294 s | 0.789-0.803 s |
| Delete | 4.172-4.316 s | 0.968-1.398 s |

Two trials per action on November 11, same machine, disposable NTFS profile
and tiny original with marks/grade/copies; disposable Bin adapter (no real
Recycle Bin). A private copy of Steve's library-pictures directory started
with 5,475 files / 966 MB; explicit initial usage reconciles retired entries
before each timed action. No live cache, original or protected project is
written. Whole backend command includes planning, durable checkpoints,
sidecar/index changes and completion, but excludes dialog time, UI refresh,
real RAW hashing and Windows recycling. First before Rename is colder;
subsequent runs are OS-cache warm. Do not claim those cold/warm numbers as a
like-for-like speed ratio. A separate first-copy Rename probe took 20.813 s.

Before, size reconciliation alone takes 3.313-3.482 s on every action;
after, changed files update the existing ledger directly. Remaining archive
metadata scanning still holds marks/settings-writer locks. A source-keyed
cache-file index is proposed, requiring publication/eviction/recovery tests;
not attempted as a same-day design change. Under-one-second screen completion
on Steve's cache remains unqualified. No tolerance or budget changed.

### November 25: Library Delete, two originals on the MacBook Neo

| Backend action | Before | After |
| --- | ---: | ---: |
| Delete two originals without sidecars, preview + confirm | 140–148 ms | 114–121 ms |
| Delete two originals with unchanged sidecars, preview + confirm | 151–153 ms | 123–138 ms |

MacBook Neo, local APFS, seven warm trials per case with two disposable 32 MiB
files in the same folder. Compared with `9ed134f2`. The system Trash call was
substituted with a local no-replace move into a disposable folder. The native
bookmark and content checks still ran. These times exclude the confirmation
dialog, UI repaint and background membership upkeep. A 10% difference is
treated as timing noise on this short test because filesystem flushes vary.
The separate native Electron check passed actual Trash and Undo. Steve's
large Library and click-to-screen time were not measured.

| Phase median, ms | No sidecars before → after | Unchanged sidecars before → after |
| --- | ---: | ---: |
| Preview | 30.86 → 30.10 | 35.95 → 36.25 |
| Confirm to backend result | 110.57 → 86.40 | 116.10 → 87.27 |
| Uncontended command lane and writer wait | <0.01 → <0.01 | <0.01 → <0.01 |
| Conflict scan / marks read | 0.15 / 2.54 → 0.04 / 1.96 | 0.16 / 8.05 → 0.05 / 7.55 |
| SHA-256 across phases | 126.98 → 102.78 | 127.86 → 102.62 |
| Prepare settings | 0.70 → 0.50 | 4.28 → 0.52 |
| Durable command checkpoints | 4.03 → 3.90 | 6.92 → 5.17 |
| Recovery bookmark / substitute Trash move | 0.92 / 0.20 → 0.89 / 0.19 | 1.57 / 0.37 → 1.53 / 0.36 |
| Receipt verification | 24.94 → 25.24 | 25.20 → 25.27 |
| Index updates / picture cleanup | 0.16 / 0.44 → 0.15 / 0.45 | 0.15 / 0.46 → 0.14 / 0.46 |

Phase timings overlap. Receipt verification includes its SHA-256 and settings
preparation includes its own checkpoints. The hashing reduction is one
full read per original on a fresh command with stable file identities.

Local evidence: codebase/output/w3-audit/timings-before.json,
timings-after.json and measurement harness/logs in the same folder.

W3 standard smoke after rebasing onto fdba7f9a (tested cd978c83): plain
Electron, 2560x1440, disposable profile and shared mixed run-photo copies,
concurrent Python suite. First/ten/twenty pictures: 1.1/1.5/9.2 s; 29 shown
by 90 s. No photo errors or memory breach (external peak 3.189 GB), but
3,149 ms drawing gap against the unchanged 250 ms limit. No rerun or timing
investigation before Steve's normal-use trial. This is a smoke observation,
not original-file action speed acceptance. Evidence:
codebase/output/quick-library-check/w3-audit/report.json.


## November 11: W20 framing interpretation smoke

At `cf1f499f` (rebased onto `de8b5b25`), the standard 90-second mixed Library
check passed: no application/photo errors, no memory violation, 85 ms longest
drawing gap within the unchanged 250 ms limit. First/ten/twenty pictures:
1.0/1.4/5.9 s; 29 shown at 90 s; external peak 3.277 GB. Plain Electron,
2560x1440, disposable profile, shared run-photo copies, shared GPU lock;
Python and Node suites had finished. This is a smoke observation, not a speed
comparison. Evidence: codebase/output/quick-library-check/w20-framing/report.json.


### November 15, 2026: Refresh thumbnail correctness check (Windows PC)

| Action | Observation | Date / commit | Conditions |
| --- | --- | --- | --- |
| Refresh thumbnail, Grid / filmstrip / Single | Refreshed canvases confirmed in all three views; no new latency baseline or speedup claim | 2026-11-15, commit containing this note | Windows PC, 2560x1440, plain Electron `--refresh --folder=library-live-grid`, existing 4 GB harness setting. First attempt recorded a 370 ms frame gap (250 ms guard); its Single transition was a test error. Corrected attempt passes; full Python suite and other project work were active. Evidence: `codebase/output/quick-library-check/refresh-pictures/`. |

### November 15: button tier Library smoke (Windows PC)

| Action | Observation | Date / commit | Conditions |
| --- | --- | --- | --- |
| Mixed Library viewport | 90-second smoke passed; first/ten/twenty pictures 1.0/1.7/9.6 s; no speed comparison | 2026-11-15, commit containing this note | Windows PC, 2560x1440, shared GPU lock, plain Electron, frozen library-mixed-v1; fast Node/Python suites active concurrently. Viewport scope only (30/33 eligible pictured), no app errors or memory violation. Evidence: `codebase/output/quick-library-check/button-tiers/report.json`. |

## November 16: opt-in high-fidelity JPEG XL qualification (minimum Mac)

Native-photo timings are descriptive, not a speedup claim. Any paired timing
comparison uses the existing 5% noise tolerance; no new speed or size gate is
set. Machine: MacBook Neo, A18 Pro / 8 GB, fresh CPU worker per photo, one at a
time under `gpu-run-lock.py`, default 2.5 GB app ceiling and existing physical
reserve. Sources are SHA-256-approved originals read in place. Native export
uses default creative settings, a 1000-nit Fixed cap, original dimensions,
no output sharpening/frame/metadata; Web Default comparison is Q90, 12-bit
HDR/no dither or 8-bit SDR/Auto dither. Instrumentation captures the actual
finished input; the export wait includes that test-only capture, validation
and HDR ceiling decoding. Decode timing is a separate pixel-only import,
without histogram analysis. Source loading and colour-difference measurement
are excluded from export time. Values and final per-stage memory samples:
`codebase/output/review/jpegxl-high-fidelity/native-final.json`; revision
`779382d9` plus the memory-admission follow-up containing this record.

| Native input / lane | High-fidelity bytes (Q90 bytes; ratio) | Native encode / separate decode (s) | Instrumented export (s) | Mean / P99.9 |
| --- | --- | --- | --- | --- |
| 5M071612_finished.avif · 1433×1920 · HDR | 3,905,845 (748,411; 5.22×) | 2.748 / 0.352 | 3.583 | 0.0899 / 0.1966 |
| 5M071612_finished.avif · 1433×1920 · SDR | 1,813,596 (724,866; 2.50×) | 1.805 / 0.310 | 2.091 | 0.2606 / 0.8642 |
| DSC_3931_01.jpg · 2000×1168 · HDR | 815,192 (469,989; 1.73×) | 0.780 / 0.241 | 1.396 | 0.0438 / 0.1886 |
| DSC_3931_01.jpg · 2000×1168 · SDR | 807,855 (497,634; 1.62×) | 0.747 / 0.201 | 1.303 | 0.0210 / 0.1146 |
| IMG_6717.PNG · 1170×2532 · HDR | 1,625,325 (314,620; 5.17×) | 1.802 / 0.353 | 2.654 | 0.0756 / 0.1941 |
| IMG_6717.PNG · 1170×2532 · SDR | 738,164 (388,995; 1.90×) | 1.296 / 0.306 | 2.073 | 0.0315 / 0.5250 |

All three native inputs pass both lanes; HDR is ΔE ITP and SDR is ΔE00.
Every high-fidelity encode is one round; no correction re-encode is needed.
Exact finished/decoded HDR peaks: Urban 757.499/757.659 nits, JPEG
203.018/203.038, PNG 203.018/203.038 (see JSON for final exact values).
Sampled full worker-tree charged peaks (including diagnostics and ordinary
comparisons) are 0.925 / 0.917 / 1.165 GB, respectively, below the 2.5 GB
default; physical reserve stays above its minimum. This standalone CPU census
does not certify a complete Electron native-photo session.

The 10.7 MP PQ AVIF is refused by the new high-fidelity app memory admission
before either lane renders. The 42.2 MP LR source and largest 16000×12000
panorama fail the diagnostic native working-set preflight; no full-source
decode/encode is attempted for them. Largest-photo delivery remains open,
not a pass or a memory-budget waiver. Before admission, the 10.7 MP standalone
diagnostic reached HDR 1.913 GB and generated SDR 4.435 GB charged; the latter
also breached the physical reserve. `memory-stages.json` records the stages;
`oversized-preflight.json` retains the 42.2 MP refusal.
No comparison speedup or cross-machine inference is claimed.


| Check | Result | Conditions |
| --- | --- | --- |
| Library viewport smoke | 90 s; first picture 0.4 s; all 9 requested pictures, no errors; independent app peak 2.458 GB | Neo / 8 GB / 1408×794, plain Electron, shared lock, frozen v1 unchanged. `output/quick-library-check/jxl-high-fidelity/report.json`; not whole-folder qualification. |

## November 26: Library live grid and GPU loss

MacBook Neo, A18 Pro, 8 GB, 1408×794. Two `library-live-grid.js` passes
under the shared GPU lock with disposable Electron profiles and caches, three
Sony RAWs and one PNG. Measured in the commit containing this note. Browse
starts after fixture preparation. The roughly 10 s user-wait target is not a
new test timeout. The existing 120 s grid checks are unchanged.

| Action | Before | After (two passes) |
| --- | --- | --- |
| Browse to all expected tiles shown | The seven actual folder entries drew in 0.33–0.40 s from the first picture request. Three extra RAWs were on disk, so the four-cell recovery assertion timed out. | 0.76–1.34 s from Browse, all four isolated fixtures shown |
| Forced device loss to CPU pictures shown | At `367b37d1`, the first CPU jobs queued for 27.6–28.4 s, until a finished GPU scene's deferred save cleared the hold. From first CPU job submission to last helper job completion was 28.3–29.1 s in the two Nov 25 release attempts and Nov 26 reproduction. No equivalent on-screen assertion passed. | 1.18–2.09 s |
| GPU made available again to all four live tiles | Not reached by the old driver | 2.11 s, or 3.30–4.20 s total from loss through restored live drawing |
| Prepared scene reuse (per photo) | — | 23–33 ms |
| Open Single / step to the next photo (2560 edge) | — | 0.27–0.66 s / 0.29–0.44 s |

### Noise-model research — November 17, 2026

Research revision `8b818d38`, not a shipping speed change. Every measurement
uses the MacBook Neo A18 Pro / 8 GB, CPU one native thread, shared GPU lock
and unchanged 2.5 GB research process-tree guard. Native clocks cover RAW
open through all resolved pixels in bounded AHD/filter tiles; they exclude
UI, live-control cache and disk persistence. Model-analysis subclocks overlap
AHD and must not be summed. One observation per condition; existing ±10%
descriptive allowance, no cross-machine comparison or speedup claim.

| Action / input | Current → corrected | Conditions / evidence |
| --- | --- | --- |
| Native 18.02 MP Canon RAW to Denoise result | 6.878 → 7.564 s; model analysis 1.737 → 2.002 s; filtering 3.496 → 3.770 s; peak RSS .662 → .666 GB | Neo A18 Pro / 8 GB / CPU one thread; `output/denoise-v1/noise-model-raw-specks/native-{current,corrected}-IMG_0790.json` |
| Native 42.39 MP Sony RAW to Denoise result | 15.266 → 15.819 s; model analysis 1.994 → 2.022 s; filtering 9.434 → 9.877 s; peak RSS .715 → .714 GB | Neo A18 Pro / 8 GB / CPU one thread; same folder, `native-{current,corrected}-2025_0730_1331_3.json` |
| Corpus audit / synthetic quick / synthetic full | Guard walls 45.125 / 37.553 / 165.868 s; full peak tree RSS 1.569 GB | Neo A18 Pro / 8 GB / CPU one thread; `audit-guard.json`, `quick-guard.json`, `full-guard.json`; all adapters including historical RAW handoff |
| Public held-out / seen matrices | Guard walls 94.621 / 165.609 s; peak tree RSS 1.135 / 1.102 GB | Neo A18 Pro / 8 GB / CPU one thread; `heldout-guard.json`, `seen-guard.json`; separate groups, not speed benchmarks |
| Historical RAW-stage prototype, stopped for separate agent | Canon total 8.249 s / repair .434 s; Sony total 17.028 s / repair .961 s; clean probes 51.105 s guard wall | Neo A18 Pro / 8 GB / CPU one thread; `native-raw-*.json`, `clean-guard.json`; completed before scope change, no further RAW work or shipping recommendation |
| Final model-only decision crops | 36.238 s guard wall; 1.117 GB peak tree RSS; 8.916 MB retained | Neo A18 Pro / 8 GB / CPU one thread; `decision-model-only-guard.json`, `output/denoise-v1/decision/manifest.json`; 12 fixed 256-pixel rows, historical RAW columns removed |

The stable fit does not clean the lifted Canon shadows and is not proposed for
shipping. Quality findings, final crop evidence and integration limits:
`research/denoise-v1-2026-11-16/noise-model-and-raw-specks.md`.

### November 21 — Lensfun coordinate-strip trial

| Action | Observation | Conditions / evidence |
| --- | --- | --- |
| Lens coordinate and remap peak, Canon 18 MP | 1,098 → 585 MB process working set | Windows PC, `35a6b9ce`, `IMG_0790.CR2`, manual EF-S 18–135 mm IS, full-height versus 128-row coordinate requests in fresh processes |
| Lens coordinate and remap peak, Sony 42 MP | 2,323 → 1,198 MB process working set | Windows PC, `35a6b9ce`, `_DSC7970.ARW`, Lensfun Auto, same trial |

Both cameras changed finished SDR pixels. The [MEM-1 trial](briefs/sprint-denoise-gpu-logging-2026-11-21.md#mem-1--one-memory-budget-on-the-macbook-neo-overnight)
records the perceptual comparison. The coordinate strips stay out of the app.

### Library check environment investigation — November 17, 2026

| Action | Observation | Conditions / evidence |
| --- | --- | --- |
| Plain Library observation at `2db4de36` | Outer 130 s deadline; diagnostic reproduction reaches the final animation-frame wait, but its last frame is over 110 s old | MacBook Neo A18 Pro / 8 GB / 1408×794, shared GPU lock, fresh isolated profiles, frozen v1. Safari fullscreen on the active desktop; Library document hidden after 20 frames, native window visible/non-minimized but unfocused. This is an invalid drawing measurement, not a Library speed regression or speed comparison. `output/quick-library-check/observe-diagnostic-progress/{report.json,quick-diagnostic.json,backend.log}`. |
| Final plain / Single checks at `f65abf62` | Harness exits with explicit hidden/occluded-window failures in 95.746 / 6.979 s, not timeouts; plain scenario 90.895 s, Single stops at step 1 | Same Neo / 8 GB / 1408×794, shared lock, fresh isolated profiles, frozen v1, fast suites finished before app runs. Not valid performance baselines or passing checks. Plain additionally fails the existing system reserve and settled-memory guards (peak 3.546 GB); attribution not investigated. `output/quick-library-check/observe-final-{plain,single}/report.json` and `quick-diagnostic.json`. |

## November 24, 2026 — Grade RAW pixel cleanup

MacBook Neo (A18 Pro, 8 GB). Each RAW control change reopens the source and
develops the whole sensor, even at Fit. In the baseline with cleanup off,
Sony `_DSC7970.ARW` (42 MP) spent 3.41 s in demosaic, 0.23 s in highlight
reconstruction and 0.48 s in Lensfun (6.43 s total RAW development); Canon
`IMG_3129.CR2` (18 MP) spent 1.66 s, 0.40 s and under 0.01 s respectively
(3.30 s total, no matching automatic lens correction).

In the separate cold sensor-only runs, ×2.5 Harsh Specks cleanup (including
noise estimation) went from 5.19 to 2.73 s on Sony and 2.83 to 1.26 s on
Canon. Hot Pixels alone took about 0.9–1.0 s on Sony and went from 0.97 to
0.63 s on Canon; Sony had no hot repairs and Canon had 13. With both on, a
previously unseen ×2.9 still runs the speck scan; the backend sample went
from 6.39 to 2.56 s of cleanup on Sony and 3.10 to 0.87 s on Canon. The
before software checked all 24 neighbours across each whole plane. It now
checks them only at candidate sites, after the same component and level
rules. Hot-pixel candidate vetting and repair are batched, with the same
directional ties. Both still read unchanged strip context.

When a downstream lens edit or toggle back to the same settings needs a new
development, it reuses the noise fit and the exact changed sensor samples,
not a copy of the sensor or an RGB frame. The cache is limited to 24 MiB and
16 entries per process and uses the source file identity and Bayer metadata.
On the matching ×2.5 lens and toggle-back rows, cleanup dropped to 11 ms on
Sony and about 1 ms on Canon; demosaic still ran. A Grade exposure edit does
not reopen or reclean the RAW at all.

All 30 whole-sensor and 22 fully developed image comparisons against the
previous code matched SHA-256 byte for byte, with identical cleanup counts.
This includes Hot Pixels alone, Harsh Specks alone, both together at ×2.5
and ×2.9, and both together at ×2 and ×4; the sensor comparison covered all
four thresholds for each speck mode. Fujifilm `DSCF6495.RAF` is X-Trans 6×6;
the Bayer cleanup remained unsupported and left its sensor and developed
pixels unchanged. The new cache test passes with this patch and fails on
the previous code, which reruns all three cleanup operations on an identical
sensor during a lens edit and an off/on toggle.

**Time to the exact picture in Grade, in seconds (before → after).**
Electron used the app's staged RAW replacement path under the GPU lock.
All 76 timed actions per version presented the final generation at the
requested zoom without a cutoff. Canon 100% uses the completed baseline
rerun. These are one-sample waits under different shared machine loads:
even the cleanup-off control moved, so the whole wait difference is not
all due to this change. In particular, Sony Hot Pixels alone did not show a
reliable enable improvement. Exposure edits were 0.05–0.23 s across both
runs and made no RAW-import requests.

| RAW | Zoom | Cleanup | Enable ×2.5 | New ×2.9 | Back to ×2.5 | Lens off | Toggle off | Toggle on |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Sony | Fit | Hot | 6.45 → 7.28 | — | — | 6.14 → 5.45 | 5.16 → 5.41 | 5.81 → 5.10 |
| Sony | Fit | Specks | 14.11 → 7.98 | 12.63 → 7.72 | 12.47 → 5.25 | 12.65 → 5.11 | 6.33 → 4.79 | 13.24 → 4.73 |
| Sony | Fit | Both | 13.45 → 8.25 | 13.39 → 7.47 | 13.06 → 4.99 | 15.02 → 5.17 | 6.33 → 5.07 | 12.98 → 5.00 |
| Sony | 100% | Hot | 7.55 → 6.00 | — | — | 7.39 → 5.16 | 6.27 → 5.01 | 10.00 → 5.18 |
| Sony | 100% | Specks | 14.80 → 7.46 | 15.59 → 7.50 | 20.38 → 5.81 | 18.10 → 4.96 | 9.48 → 11.71 | 17.19 → 8.61 |
| Sony | 100% | Both | 20.14 → 8.59 | 23.91 → 7.74 | 24.41 → 5.50 | 22.06 → 5.20 | 15.85 → 5.20 | 20.40 → 5.20 |
| Canon | Fit | Hot | 6.32 → 2.90 | — | — | 6.00 → 2.62 | 4.39 → 2.61 | 5.41 → 2.46 |
| Canon | Fit | Specks | 9.60 → 3.43 | 8.42 → 3.40 | 7.70 → 2.44 | 8.96 → 2.62 | 4.04 → 2.43 | 7.98 → 2.49 |
| Canon | Fit | Both | 8.84 → 3.65 | 8.27 → 3.38 | 7.89 → 2.41 | 7.68 → 2.65 | 3.50 → 2.42 | 6.59 → 2.41 |
| Canon | 100% | Hot | 3.32 → 3.08 | — | — | 3.32 → 2.83 | 2.79 → 2.85 | 3.12 → 2.61 |
| Canon | 100% | Specks | 4.84 → 3.80 | 4.87 → 3.61 | 4.65 → 2.63 | 4.81 → 2.82 | 2.63 → 2.65 | 4.65 → 2.87 |
| Canon | 100% | Both | 5.10 → 4.08 | 5.36 → 3.59 | 5.16 → 2.58 | 5.35 → 2.80 | 2.65 → 2.59 | 4.94 → 2.60 |

[Grade baseline](../../codebase/output/grade-sweep/batch7-pixel-before.jsonl) ·
[Canon 100% baseline rerun](../../codebase/output/grade-sweep/batch7-pixel-before-canon100.jsonl) ·
[Grade after](../../codebase/output/grade-sweep/batch7-pixel-after.jsonl)

Faster options that would change what the app shows, not implemented:

- A reduced first picture at Fit could hide some of Sony's 3–5 s full
  demosaic wait. It would not speed up the final exact picture or help at
  100%.
- A simpler speck model could save part of the remaining 1–3 s cold scan
  on these files. It could also change which stars, fine texture and bright
  edges are protected. An exact alternative for repeats would be to reuse a
  developed result, subject to the app's existing memory limit.

[Sensor byte hashes before](../../codebase/output/overnight/batch7-sensor-before.jsonl) ·
[after](../../codebase/output/overnight/batch7-sensor-after.jsonl) ·
[Developed hashes and stages before](../../codebase/output/overnight/batch7-stages-before.jsonl) ·
[after](../../codebase/output/overnight/batch7-stages-after.jsonl) ·
[Developed endpoint hashes before](../../codebase/output/overnight/batch7-develop-ends-before.jsonl) ·
[after](../../codebase/output/overnight/batch7-develop-ends-after.jsonl)
## November 24, 2026 — Saved Retouch replay on the Windows PC

Cold Library grid before from the owning app log on `b3cd5f21`. After uses
disposable copies of the same two photos and sidecars, requested together
at 640 px in locked, unpackaged Electron at 2560 × 1440. The harness measures
from request through draw and two animation frames. The older operation was
real navigation with other Library activity, so the whole waits are indicative.
The comparison uses 5% as the timing noise band for repeated conditions.

| Photo | Retouch before | Retouch after | Whole wait before / after |
| --- | ---: | ---: | ---: |
| P7080774.ORF, 84 Heal repairs, GPU-developed source | 28.422 s | 0.747 s in Library | 38.32 / 11.72 s |
| IMG_0432.CR2, four Heal repairs, CPU-developed source | 3.6–3.9 s | 0.125–0.134 s in a standalone run of the same replay function | 52.11 / 11.49 s |

The ORF used one batch. Gather and readback took 21 ms, recipe read,
validation and planning took 68 ms, the backend batch took 642 ms wall
time with a 181 ms slowest solve, and upload and scatter took 8.5 ms.
The browser request took 673 ms including the backend batch. The CR2
CPU replay took 9–10 ms to copy the source, 116–124 ms to solve and
0.25–0.27 ms to composite. Its slowest solve took 115–124 ms. The
single-core reference solve alone measured 296–329 ms on the ORF
and 179–182 ms on the CR2, before replay, transport and copying.

Inside the saved repair masks, mean and maximum absolute scene-linear RGB
differences against the old GPU kernels were 2.11e-9 and 2.38e-7 for the
ORF, and 1.53e-9 and 1.49e-8 for the CR2. Both comparisons used the same
native scene pixels per photo. ORF finished mean and p99.9 were
0.00000936 and 0.000188 ΔE ITP for HDR, and 0.00000347 and 0.0000930
ΔE 2000 for SDR. The CR2 straightens before finishing, so the raw repair
mask was used only for scene-linear figures. The review shows both saved
grades with Denoise bypassed to isolate Retouch. Its HDR AVIFs and SDR PNGs
are in `codebase/output/review/retouch-cpu-heal/`.

## November 26: HSL delivery after leaving Grade

MacBook Neo, A18 Pro, 8 GB, 1408×794, shared GPU lock. Two runs of
`hsl-selection-delivery.js` on the shared checkout based on `74286a54`.
The driver now leaves Grade before delivery, as the app does. These are
export-request-to-result times, excluding Proof and comparison, with fast
checks overlapping the first run. No new speed comparison is inferred.

| Photo and edit | GPU export | Forced-CPU export | Existing checks |
| --- | ---: | ---: | --- |
| Balanced Rock, neutral | 8.84–12.44 s | 9.93–13.71 s | Renderer agreement, HDR ceiling and byte-identical Proof pass both runs |
| Balanced Rock, Global HSL | 14.60–21.05 s | 45.67–62.59 s | Same checks pass. HDR ΔE ITP mean/p99 0.0267/0.0761 vs neutral 0.0237/0.0523 |

## November 26: native CPU Retouch preview after repair edits

MacBook Neo, A18 Pro, 8 GB, 1408×794, shared GPU lock. Two fresh-profile
runs on the generated 24 MP photo in `retouch-cpu-fallback.js`. Values are
click to visible Raw RGBA8 for the four warm samples per row. The backend
recorded 19 native strip requests per run and no preview memory refusals.
The 3 s native target is informational in this driver. One inpaint sample
took 3.10 s.

| Repair | Fit | Native |
| --- | ---: | ---: |
| Inpaint | 0.71–1.19 s | 2.33–3.10 s |
| Clone | 0.51–0.74 s | 2.11–2.20 s |
| Heal | 0.51–0.63 s | 2.11–2.30 s |

## November 26: GPU delivery after clicking Export in Grade

MacBook Neo, A18 Pro, 8 GB, 1408×794, shared GPU lock. Two fresh-profile runs
per HSL variant with the Grade preview recovery timer kept idle in Export.
Times are export request to result, excluding Proof and comparison. These
are verification runs, not a speed comparison.

| Balanced Rock edit | GPU export | Forced-CPU export | HDR ΔE ITP mean / p99 |
| --- | ---: | ---: | ---: |
| Neutral | 6.94–7.71 s | 9.05–9.58 s | 0.0237 / 0.0523 |
| Global HSL | 14.10–14.39 s | 42.91–43.11 s | 0.0267 / 0.0761 |
| Local hue mask | 15.48–15.62 s | 28.06–28.98 s | 0.0358 / 0.1479 |

All four runs pass the existing HDR and SDR renderer agreement, encoded HDR
ceiling and byte-identical full-size Proof checks.


## November 26: CPU HSL obsolete protection-plane cleanup (PC)

The old bright-spot protection plane was uniformly one. Removing it preserves
selection pixels exactly (nine signed/HDR, scale and edge-control comparisons)
and avoids one retained float32 plane. At 2048 x 1536, prepared-selection arrays
fall from 26,738,688 to 14,155,776 bytes: 12 MiB saved.

CPU `prepare` plus `select`, including all preparation and mask processing,
measured median 451.31 ms before and 469.40 ms after over five paired samples
(one warmup omitted, same deterministic 3 MP RGB array). The 4.0% change is
inside the existing 5% comparison band; no speedup or whole-app latency claim.
Other reviewers and Steve's app were running on the PC. This is an allocation
cleanup and CPU diagnostic, not a new timing baseline or GPU qualification.

## November 29, 2026 ? Grade edit recovery and Library publication

On the Windows PC, the DSC05622.ARW session recorded one 47.86 s Library
lock hold in edit recovery, followed by 2.66 s, 3.66 s and about 4.1 s. The
Denoise redraw itself was about 0.3 s. One event-loop lag sample reached 3.82 s.
The E fix keeps the recovery commit before acknowledgement. It removes the
edit's status lookup and avoids the duplicate recovery write on autosave
when the exact acknowledged document is already safe, leaving one SQLite
write transaction instead of two in that case. A stalled-commit test confirms
that the remaining durability wait is still present. A simulated slow
Library settings read no longer blocks the next Grade edit. No comparable
app-session timing was run, so there is no after figure for the 47.86 s stall.

## November 29: heavy grade zooms and drags (MacBook Neo, Mac baseline)

`tests/performance/grade-heavy-zoom.js`, `DSC00264.ARW` (42 MP) with the owner's
`heavy-grade.json` (Clean Grain, Portra, print, halation, Pro-Mist, Grain,
Detail), 1408x794 window, 4 GB app ceiling, single runs. Pictures are the ones
visible, not accepted renders. "Before" is commit `8350b9d3` (review fixes only).

| Action | Before | After |
| --- | --- | --- |
| Fit drag | 22 pictures/s | 22-25 |
| 30% first sharp / drag | 8.7-10.3 s / 4.5 | 8.0 s / 5 |
| 45% first sharp / drag | 10.1 s / 2.5 | 8.9-9.0 s / 2.7 |
| 60% | mostly never sharp (capacity refused, Fit enlarged) | uses the 45% level: instant after 45% / 3.7 |
| 80% first sharp | 12.3-15.5 s | 3.9-4.5 s |
| 80% drag / release to settled | 0 / 11-13 s | 1.0 / under 0.3 s |
| 100% drag (after 80%) / settled | 0-0.3 / 7-8 s | 1.7 / under 0.1 s |
| Stale, lone-patch or blank frames | 0 | 0 |

Middle zooms reduce the whole native photo once per level (about 8 s). Trial,
not shipped: 1024 px tiles at 100% gave 2.0-2.3 pictures/s for 131 MB more.

## November 30: heavy Grade modules at 100% (MacBook Neo, Mac baseline)

`grade-module-impact.js --photo large --zoom 100 --samples 2 --warmup 1` at `97edf14d`,
50 MP `DSC00636.ARW`, 1408x794, each module in its own app launch. Graphics memory is
the WebGPU allocator's; the module alone, Denoise off.

| Module | Own drag, first / settle | Exposure drag with it on | Graphics memory |
| --- | --- | --- | --- |
| None | - | 36 / 16 ms | 183 MB after Denoise |
| HSL | 380 / 400-770 ms | 377 / 755 ms | 389 MB (723-838 MB with Denoise) |
| Detail | 410-430 / 110 ms | 495 / 157 ms | 260-277 MB (470-651 MB with Denoise) |
| Film | 120-140 / 120-550 ms | 152 / 353 ms | 177 MB (414-573 MB with Denoise) |
| Clean Grain amount | 291 / 631 ms | 50 / 24 ms | 609 MB during the drag |
| Micro Grain (CPU: lens correction on) | settles 3.3 s | - | backend 1.0-1.2 GB, app 2.7 GB |
| Straighten | 1,051 / 769 ms | 49 / 53 ms | graphics process 1.5 GB, app 1.67 to 2.35 GB |
| Highlight Compression | 43 / 92 ms | 42 / 365 ms | small |
| Local | 88 / 81 ms | 40 / 64 ms | 150 MB |

First Denoise on at 100%: 2.0-2.2 s plain, 2.9-3.3 s with Detail, HSL or Film, 7.1 s with
Geometry. 36 Exposure drags at Fit without test tooling: page process 140 to 236 MB,
flat after the second round, 111 MB after a minute idle. No leak; the page-process
figures in the audits include the test tool and only their differences are usable.


## November 30: Grade navigation during whole-picture rebuild (MacBook Neo)

Steve’s session, 42 MP RAW, Clean Grain on, HSL off, 1408 × 794, 4 GB ceiling,
Nov 29 code (base `bb7c1581f`). At 35–335% the Fit underlayer fallback ran at
1582 px and occupied 5.0–7.6 s before the next magnified view could draw.
Uncovered pans sometimes ended after 2.5 s without a tile request. Navigation
now interrupts a held Fit request and draws the magnified viewport first.
The regression checks dispatch while Fit is still unresolved, with no
wall-clock tolerance, and verifies the old Fit cannot replay.

Same Mac, separate locked Electron launches, copied 42 MP RAW, Clean Grain
and Detail on, HSL off, 1408 × 794 points, 4 GB app ceiling, 1282 px Fit.
Paired scripted replay, `bb7c1581` versus `6dee040a` plus the coverage fix
below. These are one run each, not a stable throughput baseline. The script
made the same zoom changes while the corrected Fit was preparing. It sampled
the mounted layout after each action, including an 85 ms observation delay.

| Check | Before | After |
| --- | --- | --- |
| 100% while Perspective Apply waited for calibration | Layout stayed at Fit (664 px wide) | 3805 px by the 165 ms sample; Fit returned to 664 px by the 127 ms sample |
| Zoom-in, 100%, wheel and slider during the interrupted rebuild sequence | Layout stayed at 664 px until the sharp draw | Layout changed by the 137–185 ms samples; navigator and direct scrolling moved the picture too |
| Perspective Apply to first exact magnified picture | 10.35 s | 9.60 s |
| Pan outside the mounted patch | No exact patch at the next reported Ready after a 14.36 s hold | Rendering started within the 88 ms sample, exact coverage in 0.41 s |
| Perspective Apply to exact Fit after the scripted navigation | 24.98 s | 18.58 s, including user-script time between actions |
| Detail drags followed by 154%, 164%, 212% and pan, three rounds | Two Ready frames over the 1282 px base at 186–212% | Zero false Ready frames, all three rounds ended with visible 7968 px coverage |

Calibration for the transformed source was 7.17 / 6.35 s versus 1.97 /
1.21 s before Perspective. Calibration and reduction asked for different
warped rectangles (no matching payload requests in the trace). The backend
already warps only each requested output window, so neither an exact-request
cache nor moving Denoise to the unwarped source was appropriate. After a 1.21 s
interrupted Fit reduction the replay resumed at the second strip; the
remaining reduction took 8.40 s. This run reached the ~10 s goal for the
first sharp magnified view, not for the full Fit rebuild. The Detail replay
proves the false Ready state, not that it would stay stuck until toggled.

## November 30: Magnified Global HSL coverage reuse on MacBook Neo

42 MP private RAW copy, blue Feather 64 plus active Green, Clarity 42,
Sharpen 164, Film and Clean Grain, 1408 × 794 points, 4 GB app ceiling.
Three Luminance changes per view in a real app. Baseline `5e5d2742`; retained
coverage `8d9363db`. These timings include request and
viewer settle, not just GPU dispatch. Fit uses the same direct path.
Compare Fit medians within 15% for this replay because it includes
IPC and animation-frame variation.

| View / action | Before | After | Conditions |
| --- | ---: | ---: | --- |
| Fit Luminance settles | 152–239 ms | 83–274 ms | Medians 195 and 191 ms; Fit allocation unchanged |
| 74% Luminance settles | 4.47–6.54 s | 1.90–2.54 s | 36 foreground tiles, 28 Clarity chunks and zero Denoise resolves on all six edits |
| 100% Luminance settles | 2.81–2.84 s | 1.17–2.30 s | 21 foreground tiles, 18 Clarity chunks; one coverage eviction and rebuild |
| First zoom from Fit to 74% | 9.10 s | 8.19 s | One observation each; includes rebuilding 66 native Denoise cores |

At 74% the cold build processed 29.35 million selection pixels and retained
108.3 MB of exact two-channel coverage. Warm Luminance edits processed zero
selection pixels. Clarity still fills its reduced brightness map after
Luminance changes the source that map measures. These results are not a
claim that a cold view or a magnified drag meets the feedback target.

Follow-up `a50b3ca4` on the same MacBook Neo and saved grade. Preview targets
with retained coverage and forced per-tile selection matched byte for byte
in all ten same-view comparisons (368.4 MB of `rgba16float` pixels). At both
74% and 100% the cases covered two active channels with different Feather,
Feather 64 and 0, Grow and Shrink, Uniformity, pan, and changes to Exposure,
Detail and Film. Zeroing Blue while Green remained active reused the warm
coverage in both views and still matched the per-tile picture exactly.

An earlier stress replay of foreground and forced per-tile transitions
reached 268.0 MB of HSL allocations when old scratch was still retiring.
The follow-up counts both live and retiring HSL allocations and waits for
scratch from the old foreground view. Its two zoom rounds (Fit, 35%, 61%,
74%, 100%, 74%, 35%, Fit) peaked at 151.6 MB of tracked HSL allocations,
including queued retirement, with 35.4 MB resident at both round ends.
Cold native requests that did not qualify for retained coverage drew per
tile. These are GPU resource-accounting figures, not process footprint.

### Paired held-slider replay

Same MacBook Neo, 1408 × 794-point window and saved 42 MP Grade as above.
Two drags per control and view on `5e5d2742` and `a50b3ca4`, with the same
values in both runs. The scripted drag holds for the first exact picture,
then sends three more inputs 90 ms apart. First picture and interval are
measured while the slider is held, after the GPU finishes each picture.
Settle is the time from release to the current exact picture and viewer Ready.
All ranges below are milliseconds, baseline → follow-up.

| View / drag | First exact picture | Interval to second exact picture | Release to Ready |
| --- | ---: | ---: | ---: |
| Fit / Luminance | 132–152 → 113–169 | 126–436 → 171–249 | 7–8 → 10 |
| Fit / Saturation | 110–147 → 169–179 | 108–194 → 118–170 | 2–5 → 4–21 |
| Fit / Exposure | 100–109 → 95–127 | 100–103 → 103–107 | 4–5 → 4 |
| 74% / Luminance | 1,678–3,040 → 309–460 | 2,808–2,905 → 451–537 | 2,780–2,782 → 421–458 |
| 74% / Saturation | 1,851–2,793 → 465–488 | 2,809–2,816 → 513–531 | 2,796–2,859 → 395–463 |
| 74% / Exposure | 2,096–2,883 → 487–1,523 | 2,814–2,828 → 1,516–1,530 | 2,819–2,882 → 1,420–1,421 |
| 100% / Luminance | 1,241–1,874 → 265–318 | 1,703–1,742 → 291–309 | 1,676–1,689 → 240–297 |
| 100% / Saturation | 1,070–1,780 → 277–287 | 1,719–1,721 → 295–296 | 1,698–1,702 → 236–247 |
| 100% / Exposure | 1,338–1,778 → 287–1,059 | 1,692–1,756 → 938–1,063 | 1,691–1,696 → 913–919 |

Magnified Luminance and Saturation both reused coverage and ran zero HSL
selection pixels on the last picture in each drag. Exposure changes the
input to HSL, so it still rebuilds coverage. Fit stayed on Direct. The two
Fit Saturation first pictures were slower in the follow-up sample, so the
replay does not establish a Fit improvement.

A separate two-edit, 74% Luminance settle ablation (normal full settle,
not a held slider) took 1.851–1.859 s with Clarity and Film, 1.718–1.721 s
with Clarity off, and 0.822–0.831 s with both off. The same 36 foreground
tiles drew throughout, with zero Denoise resolves and zero HSL selection
pixels. Removing Clarity saved about 0.13 s in this grade. Removing Film
next saved about 0.89–0.90 s. Those are whole-wait differences, not isolated
GPU kernel timings. No downstream stage was changed.

The HSL integration, selection delivery and hue-mask delivery fixtures passed
their finished-renderer limits, Proof checks and delivery ceiling. Separately,
the enforced 100% HDR centre preview-versus-export driver on this saved grade
failed tone and editing peak both before and after. The 1,758,224 preview
pixels were byte-identical between `5e5d2742` and `a50b3ca4`. On both, p99
luminance error against CPU export was 13.457% and p99 OKLab error was 0.05120.
The preview scope read 257.7 nits against 299.6334 nits of exported luminance.
The export channel peak stayed at the requested 300 nits. The brush mask
passed on both. This existing difference is separate from HSL coverage reuse.

## December 1, 2026 — Mac Grade-to-Export HSL handoff

MacBook Neo, A18 Pro, 8 GB, 1408×794, `f915151c` plus the Export handoff
fix in this commit. Locked Electron, curated `IMG_0114.CR2`, original size,
Ultra HDR JPEG, output finishing off. Neutral, Global HSL and Local hue-mask
export plus full-size Proof finished in 6 min 54 s total. These are single
qualification observations, not a speed comparison.

| Settings | First GPU export | Forced CPU export |
| --- | ---: | ---: |
| Neutral | 6.28 s | 9.05 s |
| Global HSL | 10.61 s | 41.27 s |
| Local hue mask | 11.59 s | 28.33 s |

Every export used the requested renderer. Finished GPU/CPU HDR and SDR
agreement and same-renderer Proof bytes pass. Highest finished channel peak
was 1000 nits and highest decoded peak was 979.1 nits. The Ultra HDR encoding
fidelity checks remain report-only, not a failure of renderer agreement.

## December 1, 2026 — Mac CPU Detail tile seam driver

MacBook Neo, A18 Pro, 8 GB, 1408×794, `f915151c` plus the driver fix.
The locked driver completed in 6.7 s with both local masks exercised at
256 and 512 pixels per tile. A timed overlap between a deferred Grade redraw
and a mask read reproduced the original mask-tile refusal with the old
driver and passed with the new driver. No app rendering settings changed.

## December 1, 2026 — Mac Highlight Compression starting recipe

MacBook Neo, A18 Pro, 8 GB, app code at `f915151c`. Curated RAWs read-only,
203 nits reference white, Denoise off, neutral creative settings except the
listed exposure. Standalone timings are medians of seven warm 1024 px CPU
grade renders after RAW development. Match used the production backend fit
at its normal 384 px analysis size. Comparisons within 10% of CPU timings
are not treated as gains.

| RAW and exposure | Standalone SDR p99 / p99.9 luminance (% white), shipping → trial | Standalone SDR CPU (ms), shipping → trial | Match status, both |
| --- | ---: | ---: | --- |
| Sunset on ferry (`IMG_3129.CR2`), +1.5 EV | 46.6 / 73.0 → 62.0 / 76.7 | 92 → 40 | Needs review |
| Fire dancers (`IMG_0790.CR2`), +1.5 EV | 84.7 / 85.0 → 100 / 100 | 103 → 79 | Matched |
| Balanced Rock (`IMG_0114.CR2`), 0 EV | 69.1 / 74.1 → 73.3 / 79.0 | 93 → 50 | Matched |

Here shipping means HDR bypassed and generated SDR Peak Fit / Smooth color
rolloff / 50%, and trial means the same HDR bypass with SDR Peak Fit /
Preserve color / 40%. Standalone HDR was unchanged. The Match fit picked
Soft Ceiling and Start 82.5%, 80% and 85%, respectively, for both variants.
P95 Match luma and OKLab errors were unchanged within each pair. The
single CPU Match observations were 1.55–2.86 s, not a Match speed comparison.

On the same Mac in locked Electron (1408×794), the real Match button used
155 GPU candidates and final CPU certification for each of the two bright
photos and each variant. The fitted SDR recipes were byte-identical within
each pair. Alternating which variant ran first, button-to-settled-picture
time was 2.69 → 2.63 s for the ferry and 2.73 → 2.74 s for the fire dancers.
These single pairs show no meaningful Match speed difference.

As a separate stress test, enabled HDR Peak Fit at 400/1000 nits with the two
colour modes. The 5299 and 5164 nit uncapped channel peaks both reached,
without exceeding, 1000 nits with either colour mode. On the sunset,
p99.9 HDR luminance was 887 nits with Smooth color rolloff and 795 nits with
Preserve color. Median chromaticity movement among coloured pixels in the
brightest 2% fell from 17.2 to 5.5 points on the sunset and from 11.8 to 5.9
on the fire photo. This is distance between normalized RGB ratios times 100,
not a perceptual threshold. Standalone SDR movement changed from 21.3 to 21.5,
16.8 to 19.4 and 10.1 to 6.0, respectively. HDR CPU render cost was about
1 ms bypassed, 49–88 ms enabled with Smooth color rolloff and 23–39 ms
enabled with Preserve color. These are proxy render costs, not UI latencies.

## December 6, 2026 — Tiled Detail fusion lab (Windows PC)

Ryzen 5 7600 / RTX 4070 Ti, 2560 × 1440, `b35eb8cb`, 6.0 GB. All six
pictures matched. Radius change used 60 physical analysis passes and
23.2 ms instrumented wall time. Separate 96-execution GPU timestamp
groups for the 706 × 624 even and 705 × 623 odd work tiles put the
original compact portion at 0.00956 ms and the exact compact fusion at
0.0683–0.0710 ms each. This is not full-graph device time. No fallback
was involved and no candidate was adopted.

## December 6, 2026 — Large Fit Micro Grain cold wait (Windows PC)

Ryzen 5 7600 / RTX 4070 Ti, `b27ebac7`, 2560 × 1440 configured, 6.0 GB.
Lens-corrected `DSC00636.ARW` (50.09 MP) reached the exact Fit picture
in 38.48 s, with 29.29 s of native CPU work and a 3.464 GB app peak.
Fit Amount was 32.90 s after release, 3.894 GB peak in this isolated run.
CPU is required with this lens correction, not a GPU safety recovery.
Offline native work took 28.64–28.88 s at three workers, 18.76 s at six,
and 17.12 s at twelve. The fastest would save about 31% of the whole
wait by projection, but requires 1.92 GB of tile scratch and the repeat
exactness check remains open. No speed change was adopted.

## December 6, 2026 — CPU Grain repeat follow-up (Windows PC)

Ryzen 5 7600 / RTX 4070 Ti, production code at `410e15a5`, 2560 × 1440,
6.0 GB, no competing encoders. Locked HDR Fit on the same hash-verified
50.09 MP Sony RAW, using the staged file without a legacy grade. Cold
Micro Grain reached the current 1610px picture in **38.04 s** (38.45 s
drained) with a **3.613 GB** app private-commit peak. The earlier 38.48 s /
3.464 GB sample is comparable for the cold wait and budget, not a speed
change. Fit Amount took 33.32 s after release with a 4.473 GB sampled peak.
Lens correction required CPU native Grain. No product pixel, scratch
or timing limit changed.

With three outer tile workers and fixed alignment in the offline trial,
OpenCV thread settings 12, 4, 1 and 12 again all gave the same 144 core
hashes. Native work took 29.06–29.14 s and standalone private commit
peaked at 1.018–1.141 GB including the retained source and runtime. No
meaningful gain (10% whole-wait threshold for the single cold samples).
The scratch model was 480 MB for each run and would be 640 MB at four
outer workers, over the unchanged 600 MB class. No speed-up adopted.

## December 6, 2026 — Full-native CPU Grain alignment pilot (Windows PC)

Ryzen 5 7600, baseline `713f1caa` and the uncommitted alignment-only
candidate, fixed 6.0 GB setting. These are qualification times including
frame capture and hash validation, with fast suites overlapping some runs.
No speed comparison or speed target.

| Action | Time per export | Conditions |
| --- | ---: | --- |
| DSC08360 Clean Grain → AVIF | 120–153 s | 24 MP, 1,000-nit target, three encode attempts per export |
| IMG_0114 Micro Grain → Ultra HDR JPEG | 59–76 s | 18 MP, 1,000-nit target, two encode attempts per export |
| DSC05622 Clean Grain → HDR JPEG XL | 174–194 s | 42 MP, 1,000-nit target, no retry |

## December 8, 2026 — Fine Grain Fit and lens-on controls (MacBook Neo)

Step 21 against `0374e858`. MacBook Neo A18 Pro, 8 GB, 1408 × 794,
unpackaged Electron and the shared GPU lock. Sony `_DSC7970.ARW` (42 MP).
`denoise-grain-latency.js --micro-lens-memory --micro-stages --micro-pixel-hashes`.
Timings run from the action to the accepted exact picture. Another job
used CPU on the Neo during parts of the comparison. The brief set 5%
as the minimum useful gain, with repeats to account for variation.

| Action | Step 19 base | Step 21 |
| --- | ---: | ---: |
| Enable Fine Grain at Fit, lens off | 15.41–20.98 s | 11.77–16.07 s |
| Fit → 78%, lens off | 5.71–6.86 s | 6.01–6.72 s |
| Lensfun Auto at 78% | 11.72–13.17 s | 12.45–14.34 s |
| Luminance 50% → 60% at 78%, lens on | 4.92–5.83 s | **2.82–2.83 s** |

Fit source preparation fell from 3.57–5.02 s to 1.03–1.50 s across four
replays with the same Fit code. Grade reuses the RAW import noise fit and
cleanup repairs when the original mosaic and file identity match. Native
loops reduce Bayer preparation work while keeping the OpenCV neighbourhood
filters and the existing float32 operation order. Exact Fit still processes
66 bands. The zoom and Lensfun rows use the final two timed replays. RAW
redevelopment remains part of the lens toggle.

A stationary lens-on control edit with a pointwise grade can use the guarded
visible rectangle. The reduction keeps the original padded view's strip,
Bayer band and resampling coordinates. Luminance used 9 bands instead of 18.
The separate held-input check showed Luminance, Colour and Detail previews
in 358, 321 and 324 ms before the exact redraw. The interactive previews
use the existing draft route. The full timed replay peaked at 3.81 GB. A
separate trial that kept extra Bayer guides was dropped after an SDR switch
fell back under moderate memory pressure.

All nine standard finished captures matched the Step 19 replays byte for
byte. Eleven captures, including a pan away and back, matched the same
build with the visible-rectangle optimisation disabled. The finished
replays stayed on the GPU. In the separate locked CPU-export parity run,
HDR Delta E ITP mean/p99 was 0.120/0.509 at Fit and 0.084/0.163 in the 100%
corner. SDR Delta E 2000 was 0.378/1.656 and 0.290/0.743. All four passed
the existing mean < 1 and p99 < 3 limits.

## December 8, 2026 — Fine Grain zoom waits (MacBook Neo)

MacBook Neo A18 Pro, 8 GB, 1408 × 794, unpackaged Electron, Sony
`_DSC7970.ARW` (42 MP). Shared GPU lock, another agent active on the Mac.
`denoise-grain-latency.js --micro-lens-memory --micro-stages --micro-pixel-hashes`.
Times are from each action to the accepted Grade picture. The before range
covers two `fb68437f` replays. The final branch replay has only the lens-off
zoom change. Treat changes within 10% as timing noise and distinguish cache
rebuilds and workload variation from a change in the render path.

| Action | Before | Final replay | Wait breakdown |
| --- | ---: | ---: | --- |
| Enable Fine Grain at Fit, lens off | 15.82–20.48 s | 19.97 s | 3.53–4.85 s Bayer source preparation and 12.13–15.20 s native reconstruction and reduction before. Fit unchanged. |
| Fit → 78%, lens off | 14.59–16.80 s | **6.94 s** | Native reconstruction and reduction fell from 13.18–15.30 s to 5.42 s, and Bayer band requests from 66 to 18. An earlier run of the same zoom path took 7.27 s. |
| Lensfun Auto at 78% | 10.23–16.31 s | 12.62 s | The slower baseline spent 6.01 s in RAW redevelopment (including 3.37 s Lensfun) and 5.02 s in native viewport reconstruction and reduction. Lens-on path unchanged. |
| Luminance 50% → 60% at 78%, lens on | 4.31–5.05 s | 5.16 s | 3.48–4.21 s in native viewport reconstruction and reduction before. Final draw spent 4.34 s there, including 18 Bayer responses totaling 3.87 s. Slider path unchanged. |

Bayer response times overlap with GPU work. At Fit the 66 responses alone
summed to 11.23–14.09 s in the baseline. Two overlapping CPU requests made
Fit slower, and doubling the width of a Fit band changed pixels. Neither
trial shipped. Sliding Luminance changes rounded Bayer samples before
AHD, so the already-demosaiced RGB is not reusable across slider values.
The final replay also rebuilt the generated SDR viewport once after a
moderate-pressure cache eviction (6.59 s versus 2.28 s with the cache hit).

The zoom change skips bands outside the required display region without
moving the original strip or core boundaries. Starting strips at the
viewport's edges was fast but changed the captured bytes, so was rejected.
All nine finished capture hashes matched the baseline in the final run,
including lens-off 78% at 6215 × 4150. The app stayed on GPU and peaked at
3.56 GB. CPU fallback and delivery were not changed. The separate locked
Lensfun parity replay met the unchanged CPU export gates (mean < 1,
p99 < 3). HDR ΔE ITP mean/p99 was 0.120/0.509 at Fit and 0.084/0.163
at the 100% corner. SDR ΔE 2000 was 0.321/0.925 and 0.290/0.743.

## December 7, 2026 — Fine Grain with lens correction, and Step 13 cost (MacBook Neo)

MacBook Neo, A18 Pro with 8 GB, `03604b0d`, unpackaged Electron at
1408 × 794 under the GPU lock. Sony `_DSC7970.ARW` (42 MP),
`--micro-lens-memory` replay, two runs. Action to accepted Grade picture.

| Action | Seconds (run 1 / run 2) | Whole app GB |
| --- | ---: | ---: |
| Micro Grain at Fit, lens off (GPU) | 15.9 / 15.9 | 1.59 |
| Zoom to 78%, lens off (GPU) | 14.0 / 14.4 | 2.80 |
| Lensfun Auto at 78% (CPU, 4096 px reduced) | 36.1 / 38.8 | 3.19 |
| Fine Grain Luminance 50% → 60% at 78%, lens on (CPU) | — / 36.0 | 3.43 |

Lens-on waits: RAW redevelopment with Lensfun about 3.9 s (lens toggle
only), then CPU Micro full-resolution render 25.1–30.9 s, Lensfun on the
Micro RGB 0.8–1.0 s, resize to 4096 px 2.0–2.3 s, preview encode 1.7 s.
The slider release re-renders the whole photo on the CPU (86% of its
wait). Exposure and SDR switches reuse the source (1.9–2.7 s).

After enabling the GPU Lensfun grid in Grade, same MacBook Neo, RAW and
1408 × 794 locked replay, based on `ed0d8304`. Grade rebuilt only the
visible part of the 6,215 px zoom level. No CPU Grain preparation ran.

| Action at 78%, lens on | CPU before → GPU after | Whole-app peak after |
| --- | ---: | ---: |
| Lensfun Auto | 36.1–38.8 s → 12.36 s | 3.20 GB |
| Fine Grain Luminance 50% → 60% | 36.0 s → 4.06 s | 3.19 GB |

The first GPU trial rebuilt the whole zoom level in 24.21 s on Lensfun
Auto. Reusing the existing visible-area reduction kept the filter and
remap on the native grid and removed the extra whole-photo work. Lens-off
Fit and first 78% draw in the final replay were 15.11 and 13.47 s.

The finished GPU Grade picture met the unchanged CPU export limits
(mean < 1, p99 < 3) with Lensfun on. HDR ΔE ITP mean/p99 was
0.120/0.509 at Fit and 0.084/0.163 in the 100% corner. SDR ΔE 2000
was 0.321/0.925 and 0.290/0.743. All four captures stayed on the GPU.

Step 13 high-ISO prototype (offline single-core NumPy, timed on a
1024 × 1024 centre tile and scaled by area): Sony `DSC00786.ARW` about
1,148 s (19 min) per photo, Canon `IMG_0790.CR2` about 459 s. Bayer
NLM search-30 with pilot is 82–84%, speck evidence 9–11%, guided
colour cleanup 5%; everything else is under 2% combined. Per-photo
setup (noise fit, Sony row fit) is 2–4 s.

## December 8, 2026 — High ISO Step 22 review (MacBook Neo)

MacBook Neo A18 Pro, 8 GB, unpackaged Electron at 1408 × 794 under the
shared GPU lock. Grade used the curated Sony RAWs with Lensfun Off.
The 42 MP DSC00786.ARW comparison is from `4f5baf5d` to the compact
guide change. The probe forced Fit cache misses to expose GPU rebuilds.
Times are input to accepted Grade picture. The practical slider target
is about 100 ms.

| 42 MP Fit action | Before | With compact guide |
| --- | ---: | ---: |
| Enable Global HSL with Feather | 16.79 s | 8.81 s |
| Held High ISO Luminance update with Global HSL | 16.53–16.60 s | 30–96 ms |
| Release High ISO Luminance with Global HSL | Interactive picture stayed mounted | 57 ms to settled |

Each held update previously rebuilt both the 1024 px HSL guide and the
1285 px Fit picture. Each exact reduction took about 8 s. The compact guide
keeps its existing reduction grid and shares it with Bloom at the same
size. The corrected HSL replay rebuilt neither reduction while dragging.
The guide holds 56 MB on this photo under the existing graphics and
whole-app admission checks. Enabling Bloom with the HSL guide already
resident took 1.15 s and reused the guide. With both effects on, the two
held steps took 127 and 33 ms, and release settled in 52 ms. No High ISO
reductions repeated in those steps.

| 50 MP DSC00636.ARW at `4f5baf5d` | Time to picture | Whole-app peak | Peak before Bayer response |
| --- | ---: | ---: | ---: |
| Cold High ISO Fit | 35.23 s | 2.32 GB | 2.32 GB |
| Saved Grade reopen, forced Fit cache miss | 41.92 s | 3.10 GB | 2.02 GB |

The 50 MP run forced the Fit cache to miss and fetched the Bayer source
once per action. Both actions fit under 4 GB, so the row fit retains its
existing arithmetic. The separate two-Sony Grade replay matched the
Step 20 Fit term bytes and all four slider capture hashes with Lensfun Off
and Auto. Peak app charge was 3.13/3.38 GB and the slowest slider steps
were 83/95 ms for the 42/50 MP photos.

## December 8, 2026 — Idle re-time after the night's merges (MacBook Neo)

Branch `research/unified-multiscale-grade` at `eff4b8ec` (Steps 15b–22),
1408 × 794 window, no other jobs running. One run each; earlier rows show
the run-to-run spread on this fanless Mac.

| High ISO · Experimental | 42 MP DSC00786 | 50 MP DSC00636 |
| --- | ---: | ---: |
| Cold Fit (no saved planes) | 22.4 s | 28.9 s |
| — of which Bayer NLM | 11.6 s | 14.4 s |
| — RAW source (decode, Sony rows, noise model) | 4.6 s | 5.8 s |
| Fit → 100% | 2.2 s | 1.8 s |
| Pan at 100% | 1.4 s | 1.7 s |
| First Lensfun Auto at Fit | 18.1 s | 20.4 s |
| Slowest slider step, Fit / 100% | 53 / 83 ms | 91 / 81 ms |
| Whole-app peak | 2.61 GB | 2.87 GB |

First Lensfun Auto is dominated by RAW redevelopment; the Lensfun Fit
planes themselves took 9.2 / 10.8 s and reused the filtered Bayer NLM.

| Fine Grain, 42 MP Sony `_DSC7970` (`--micro-lens-memory`) | Time |
| --- | ---: |
| Open at Fit | 6.8 s |
| Enable Fine Grain at Fit, lens off | 10.7 s |
| Zoom to 78%, lens off | 4.9 s |
| Lensfun Auto at 78% | 10.5 s |
| Exposure +0.25 EV | 0.8 s |
| HDR → generated SDR / back | 2.4 / 1.0 s |
| Return to Fit, lens on | 10.9 s |
| Return to 78% | 1.5 s |
| Luminance 50% → 60% at 78%, lens on | 2.4 s |

The memory gate could not read process usage in this run
(`proc_pid_rusage failed`), so no Fine Grain peak is recorded here; Step 21
measured 3.81 GB.

## December 8, 2026 — Step 27 binned Bayer High ISO Fit screen (MacBook Neo)

Offline CPU look test at `944e8b83`, Lensfun Off and 1285 × 858 Fit.
No new app or GPU timing. The binned route misses the picture gate, so
these are estimates only and exact native Fit remains unchanged.

| MacBook Neo | 42 MP Sony DSC00786 | 50 MP Sony DSC00636 |
| --- | ---: | ---: |
| Exact cold Fit, previously measured idle | 22.4 s | 28.9 s |
| Exact Bayer NLM, previously measured idle | 11.6 s | 14.4 s |
| Binned NLM, scaled from idle | 0.75 s | 0.93 s |
| Binned NLM + late work and reduction, scaled from idle | 2.3 s | 3.1 s |
| Binned NLM + late work and reduction, using loaded Step 23 trace | 3.2 s | 4.1 s |

The estimate scales NLM by one-quarter of pixels × 960/3720 offsets,
and variable late work by one-quarter of pixels. It does not measure
fixed overhead, the unmodified source preparation (4.6/5.8 s idle), a
74% path, sliders, or app memory. [Look gate, PNGs and estimate assumptions](../../prototypes/high-iso-denoise/step27-fit-binned/NOTES.md).

## December 8, 2026 — High ISO Step 25 source preparation (MacBook Neo)

Baseline `944e8b83`. MacBook Neo, 1408 × 794, shared GPU lock. A 5% change
is the smallest useful timing difference because concurrent work and this
fanless Mac move individual samples. Only the High ISO source path changed.

CPU row screen on original signed Bayer, seconds for all four phases.
The two-worker bands keep the full OpenCV blurs, and preserve each bank's
support counts and full-row float64 sums exactly on both photos.

| Sony RAW | Whole-plane scratch, one phase at a time | Banded scratch, one phase | Banded scratch, two phases |
| --- | ---: | ---: | ---: |
| DSC00786, 42 MP | 2.70 | 2.00–2.17 | 1.79–1.80 |
| DSC00636, 50 MP | 5.12 | 2.34–2.55 | 1.99–2.47 |

The 50 MP starting sample was slower than the earlier 3.4 s idle baseline,
so it is not a repeatable 2.6–3.1 s gain. Three workers took 1.57 / 1.86 s
in a single screen. Two workers keep one fewer large double-precision
phase in memory. The row fit still gates search, but no longer gates
Bayer upload. A native-float WebGPU row fit was not substituted for the
double-precision support and correlation values. The adaptive scene fit
keeps its original single-worker estimator and runs alongside GPU search.

A separate CPU worker-count sweep used two samples per count in
1–2–3–4–4–3–2–1 order during other test work. Figures are the midpoint in
milliseconds and speedup relative to one worker. In the busiest sample set
the 50 MP one-worker row fit ranged from 3.41 to 7.42 s, so scaling in this
table is diagnostic, not an app speed claim.

| Workers | 42 MP banded rows | 50 MP banded rows | 42 MP noise model | 50 MP noise model |
| --- | ---: | ---: | ---: | ---: |
| 1 | 3,485 ms / 1.00× | 5,414 ms / 1.00× | 3,800 ms / 1.00× | 4,581 ms / 1.00× |
| 2 | 2,948 ms / 1.18× | 4,425 ms / 1.22× | 2,138 ms / 1.78× | 2,230 ms / 2.05× |
| 3 | 2,505 ms / 1.39× | 3,311 ms / 1.64× | 2,310 ms / 1.64× | 1,791 ms / 2.56× |
| 4 | 3,099 ms / 1.12× | 2,249 ms / 2.41× | 1,899 ms / 2.00× | 1,626 ms / 2.82× |

All four counts returned the same Sony row table bytes, reliable-row counts,
split correlations and gains on both photos. Each noise-worker count returned
the same complete model, including every band sigma. The cleaned sensor and
complete packed calibration matched the original version exactly on both RAWs.
Noise fitting uses one worker in the app because more workers would compete
with the renderer while search already hides this calculation.

Single-phase-at-a-time A/B/B/A stopwatch, same RAWs and CPU contention as the
worker sweep. Numbers are the midpoint of two runs and sum all four phases.
This separates the cheaper expression of the same fit from the extra worker.

| CPU row operation | 42 MP before → after | 50 MP before → after |
| --- | ---: | ---: |
| Pack signed phase | 202 → 328 ms | 626 → 243 ms |
| Full σ8 Gaussian blur | 1,226 → 1,299 ms | 1,639 → 2,062 ms |
| Gradient and flat mask | 1,714 → 1,006 ms | 3,285 → 1,261 ms |
| Vertical (1,49) Gaussian prediction | 321 → 360 ms | 423 → 450 ms |
| Clip residual | 916 → 593 ms | 1,860 → 661 ms |
| Bank counts and sums | 465 → 600 ms | 1,194 → 615 ms |
| Row curve and correlation vote | 19 → 13 ms | 25 → 8 ms |

The flat masks, supporting counts, signed float64 sums and offset bytes in
this stopwatch matched across all runs. Both blurs retained the same kernel,
precision and full sensor border. The gains come from keeping the gradient,
flatness, clipping and masking scratch small, not from changing the blurs.
The 42 MP bank sum timing did not improve in this screen.

Full Grade replay, Lensfun Off for cold timing, with a separate exactness
pass using Auto and an exact cache reopen. The before column uses the
quieter original-build Grade replay also used in Step 26. An additional
original-build replay during concurrent CPU tests was slower (36.01 /
56.13 s at Fit) and is not a speed comparison. Its Fit term and slider
hashes independently agreed with the quieter original-build replay.

| Grade stage or action | 42 MP before → after | 50 MP before → after |
| --- | ---: | ---: |
| RAW unpack and cleanup | 676 → 670 ms | 716 → 753 ms |
| Sony row fit | 3,065 → 2,191 ms | 3,968 → 2,673 ms |
| Bayer upload, now during row fit | 237 → 328 ms | 278 → 364 ms |
| Adaptive noise fit, now during GPU NLM | 1,670 → 1,618 ms | 1,333 → 1,614 ms |
| Source ready for NLM | 5,653 → 2,867 ms | 6,298 → 3,432 ms |
| Cumulative wait for the scene fit once needed | Serial source prerequisite → 0.2 ms | Serial source prerequisite → 0.4 ms |
| Cold Fit accepted | 24.90 → 22.90 s | 29.35 → 27.81 s |
| Pan at 100% | 1.47 → 1.37 s | 1.73 → 1.45 s |
| Slowest slider step, Fit / 100% | 61 / 89 → 100 / 83 ms | 65 / 84 → 63 / 83 ms |
| Whole-app peak across Grade replay | 3.19 → 3.30 GB | 3.38 → 3.38 GB |

GPU Bayer search took 12.06 → 12.90 s and 14.40 → 15.40 s, respectively,
across these separate sessions. The source becomes ready much sooner, but
GPU timing variation means the full wait does not fall by that entire amount
in this comparison. The four slider mixes and float32 Fit term hashes
matched exactly for both photos with Lensfun Off and Auto, and reopening
from a saved Fit cache skipped the Bayer upload. No quality or memory
limit was changed.

Step 15a reverified the packed input and calibration on all three reference
RAWs and passed all 26 crop/gate comparisons. The largest mean ΔE 2000 was
0.0000231 and every p99 was zero. No shader arithmetic changed.

Back-to-back original and candidate Electron profiles under one shared GPU
lock, 1408 × 794, Lensfun Off. This pair times the first accepted picture
rather than waiting for the preview queue to go idle. Current High ISO
still tries to allocate the whole reduced frame at 74%, even with this
faster source preparation.

| Grade action | 42 MP before → after | 50 MP before → after |
| --- | ---: | ---: |
| Cold Fit accepted | 26.00 → 23.23 s (10.6% shorter) | 30.40 → 27.54 s (9.4% shorter) |
| Fit → 74%, time to graphics-memory refusal | 532 → 464 ms | 448 → 469 ms |
| Enable High ISO cold at 74%, time to graphics-memory refusal | 185 → 173 ms | 166 → 167 ms |
| Pan or move a High ISO slider at 74% | No accepted High ISO frame in either run | No accepted High ISO frame in either run |

Paired source-ready time fell from 5,308 → 2,798 ms and 5,922 → 3,365 ms.
The unchanged scene model took 1,438 → 2,690 ms and 1,386 → 2,237 ms while
sharing the hardware, but the search was already running when it finished.
The accumulated wait once a scene tile needed the model was 0.4 / 0.5 ms.
GPU search itself stayed within the 5% timing band (12.74 → 13.04 s and
15.46 → 15.35 s). More scene workers would save CPU fit time, with no useful
reduction in the accepted Fit wait on these runs.

## December 8, 2026 — High ISO edge colour and slider range (MacBook Neo)

MacBook Neo / A18 Pro / 8 GB, 1408 × 794 Electron window, Lensfun Off, fresh
profile for each pass. The baseline was `9ae68e7f` and the paired runs used
that base with the Step 28 edge-colour change. Cold Fit is measured from
enabling High ISO on a ready RAW. Fit → 100% is measured to the first exact
native picture. Each timing is one run. The step-3 trial used 24 packed cells
of context. The selected step-4 recipe uses 30.

| RAW | Cold Fit, previous / step 4 / step 3 | Fit → 100%, previous / step 4 / step 3 |
| --- | ---: | ---: |
| DSC05622 | 17.99 / 20.16 / 20.70 s | 2.11 / 2.31 / 2.19 s |
| DSC00786 | 19.36 / 20.01 / 20.34 s | 1.88 / 2.43 / 2.20 s |
| DSC05293 | 19.87 / 21.34 / 20.62 s | 1.95 / 2.30 / 2.00 s |

DSC05622 exceeded the 5% cold-Fit tolerance, so both reaches were measured.
Step 3 improved time to 100% in these runs. Its cold Fit was slower on both
timed slider photos. On DSC05622's vertical shadow edge, step 4 removed more
of the blue band in the real Grade crop. The selected version stays at step
4. The earlier 22.4 / 28.9 s morning reference was DSC00786 / DSC00636
with the standard Grade replay.

On DSC05622 and DSC00786 the held Fit steps took 16–79 ms and successive
native steps took 50–99 ms with values up to 200%. The first native slider
step after zoom took 399 / 466 ms, compared with 282 / 434 ms in the paired
baseline. The compact comparison timed the initial zoom without held Fit
slider steps. Unpacked captures and exact timing receipts are in
`codebase/output/review/high-iso-denoise/step28/`.

A separate cache and display parity replay on DSC00786 matched the full-width
reference strips at 74% with Lensfun Off and Auto, matched six Fit mixes on
saved-grade reopen, and used one Bayer read. The app peaked at 3.24 GB.

## December 8, 2026 — High ISO specks and edges (MacBook Neo)

Step 28 (`d07194fc`) and Step 29 ran in fresh 1408 × 794 Electron windows
on the MacBook Neo, 8 GB, with Lensfun Off. Cold Fit starts when High ISO
is enabled on the ready RAW. Fit → 100% ends at the first exact native
picture. Both runs used the same Grade controls and crop positions.

| RAW | Cold Fit, before → after | Fit → 100%, before → after |
| --- | ---: | ---: |
| DSC05622 | 20.16 → 19.59 s | 2.31 → 2.24 s |
| DSC00786 | 20.01 → 19.77 s | 2.43 → 2.33 s |

Cold Fit passed the +5% tolerance on both photos. After the change, the
held Luminance and Color steps took 16–82 ms at Fit and 53–84 ms at 100%
after the first native move. That first move took 447/499 ms, compared
with 399/466 ms before. [Crops and timing receipts](../../codebase/output/review/high-iso-denoise/step29/app/index.html)

## December 8, 2026 — High ISO Step 30 Grade speed (MacBook Neo)

MacBook Neo / A18 Pro / 8 GB, 1408 × 794 Electron window, normal brightness.
The Lensfun Off app crop replay compares Step 29 (`80908fc6`) with the
Step 30 look fix (`997feb77`). Cold Fit on DSC05622/DSC00786 took
19.26/19.15 s before and 23.05/21.70 s after. Both exceed the 5% timing
tolerance. The look adds the packed impulse check and heavier colour
guidance to preparation. The figures are action-to-ready and do not
isolate their costs from differences in source preparation.

The separate Lensfun Auto replay compares the same Step 30 look before
and after the scheduling and cache changes, on one fresh app profile per
replay. Held time is input to the visible frame and excludes the first
move. Each median and worst uses six successive held frames.

| RAW | Cold Fit | Fit → 100% | First Luminance move | Held median / worst |
| --- | ---: | ---: | ---: | ---: |
| DSC05622 | 24.56 → 24.33 s | 2.93 → 1.93 s | 291 → 88 ms | 471/525 → 44/55 ms |
| DSC00786 | 24.31 → 25.71 s | 3.10 → 2.83 s | 528 → 523 ms | 427/528 → 43/60 ms |

The two native picture hashes match across the speed change. Every
held step hit all 15 Grade tiles' remaps. GPU waits recorded across the
frame fell from 103/121 to 1/3. DSC00786 still waits about half a second
on the first move despite hitting all 15 remaps. The one Auto cold Fit
sample on DSC00786 also exceeded a 5% change, by less than one percentage
point. No Fit algorithm or budget changed in the speed work.

Warm wheel steps at 231% and 519% settled in 253–266 ms, including the
200 ms wheel quiet window, and returning to warm Fit took 79–82 ms. No
whole Fit built during those steps. Opening High ISO required one Bayer
GET per photo. Two subsequent bypass/enable cycles incurred no additional
GETs. The separate baseline replay incurred zero for DSC05622 and two
for DSC00786. A second replay started with no High ISO Fit picture.
DSC00786 took 2.10 s from 519% to 231% and 266 ms going back, without
a whole-photo build at either magnification. Only returning to Fit
started the actual 18.90 s cold reduction, and bypass/re-enable still
used the one initial Bayer transfer.

DSC00786 matched both Lensfun modes' persisted Fit terms, six Fit mixes
each and the visible 74% strip comparisons. The two native photo hashes
above match the pre-speed build and the full visible native pan also
matched its original upload route. The paired Fit and visible-region
hash replay peaked at 3.29 GB against the existing 4 GB ceiling.

[Normal-brightness crops and receipts](../../codebase/output/review/high-iso-denoise/step30/app/index.html)

## December 8, 2026 — High ISO Step 31 zoom coverage (MacBook Neo)

MacBook Neo / A18 Pro / 8 GB, 1408 × 794 Electron window, Lensfun Auto,
DSC00786.ARW. One wheel replay each at `e0dbd6c5` and with the Step 31
change, including a Luminance edit at 195.8% that invalidates the old Fit
picture. Fit measured 16.1% in this window. Sharp time starts with the
gesture and includes the wheel burst and quiet interval.

| Action | Sharp time before → after | Worst frame gap after |
| --- | ---: | ---: |
| Five zoom-outs ending above 100% | 0.47–0.77 → 0.46–0.92 s | 18.6 ms |
| Zoom-outs ending at 94.5%, 71.2%, 49.6% and 41.5% | 2.65 / 4.75 / 7.92 / 10.34 → 3.20 / 4.88 / 7.79 / 10.87 s | 18.7 ms |
| Cold High ISO at 519%, then zoom out to 231% | 1.55 s with Step 31 | 18.6 ms |
| Cold High ISO at 519%, then zoom out to 41.5% | About 19 s with Step 31, including the burst and the held view. The gesture logger stopped before sharp detail arrived. | 18.7 ms in the logged window |

The first move after the Luminance edit held the old sharp view for 32 ms
while reblending resident Fit terms. The old run showed the stale Fit
picture during seven zoom-outs after the edit. The new run
observed coverage by the current High ISO Fit picture or the sharp region
on all 2,723 sampled animation frames. Starting at 519% with High ISO Fit
unprepared, the viewer kept the covered region on all 1,491 sampled
frames until each destination could replace it. Both runs with the fix
started zero cold whole-photo reductions above Fit. Sharp detail at
intermediate zooms remains the speed work.

[Wheel replay and coverage](../../codebase/output/review/high-iso-denoise/step31/after/replay.json) ·
[Mid-gesture at 41.5%](../../codebase/output/review/high-iso-denoise/step31/after/41.5.png)

## December 8, 2026 — High ISO Step 32 middle zoom (MacBook Neo)

MacBook Neo / A18 Pro / 8 GB, 1408 × 794 Electron window, DSC00786.ARW,
Lensfun Auto. Against the locked Step 31 replay at `650df64a`, with the
same Luminance edit at 195.8%. The last column starts at the final wheel
step, separating processing from the synthetic burst (40 steps for the
jump to 41.5%). This is a 42 MP test, not a 61 MP qualification.

| Zoom-out | Step 31 first input to sharp | Step 32 first input to sharp | Step 32 last step to sharp |
| --- | ---: | ---: | ---: |
| 116 → 94.5% | 3.20 s | 0.70 s | 568 ms |
| 94.5 → 71.2% | 4.88 s | 0.33 s | 167 ms |
| 71.2 → 49.6% | 7.79 s | 0.40 s | 166 ms |
| 284.5 → 41.5% | 10.87 s | 1.45 s | 154 ms |

The warm middle views shared the 2,817 px level and started no native
reduction. The step to 94.5% still reduced the visible region. Its last
run read 2,055 × 859 pixels across 18 native cores, down from the
2,560 × 1,024 region and 28 cores in the batched trial without Grade
edge clipping. All 1,272 sampled frames stayed covered, with an 18.8 ms
maximum gap. No new whole-photo reduction started above Fit.

Cold Fit with Auto was 24.22 s on Step 31 and 22.92–24.53 s in the Step 32
replays. The companion takes 212 MB. The final warm Auto replay sampled
2.52 GB across the app; the older 3.29 GB Step 30 measurement came from a
different, stressed replay.

Lensfun Off on DSC00786 reached 94.5% in 0.59 s and the three warm middle
stops in 167 ms each after the last wheel step. Cold High ISO at 519%,
without Fit, reached 41.5% in 9.57 s Auto and 9.49 s Off from first input
(7.84 and 7.75 s from the last step). Neither built Fit during the replay.
The two cold runs stayed covered and sampled 2.23 GB Auto and 2.18 GB
Off. Warm Off reached 2.71 GB. One initial Fit → 383.8% gesture with
Lensfun Off had a 31.7 ms gap. Its zoom-out gaps stayed at or below 18.8 ms.
DSC05622 Auto reached the three warm middle stops in 164–170 ms after
the last step, with an 18.8 ms worst gap and a 2.61 GB peak.

The paired Clean Grain zoom replay on DSC00786 kept the same pixels at
the three middle stops. Fit was 4.76 → 4.72 s and the middle-zoom sharp
times changed by at most 1.7%. The worst sampled frame gap was larger in
the single after run (68.0 vs 34.3 ms), despite similar sharp times.
The cold 74% check with Local Hue and Luminance Range masks passed.

The separate exactness diagnostic peaked at 3.59 GB while exercising
reopen, Lensfun changes, pan and readback. Lensfun Off and Auto kept
the exact Step 30 float32 Fit terms and six Fit mixes per mode. The
clipped 74% terms and five mixes matched full-width strips before and
after a pan in both modes. Cached-source native pans also matched.
[Exactness receipt](../../codebase/output/review/high-iso-denoise/step32/app/terms-parity/timings.json)

Against exact per-zoom reductions, natural-exposure SDR crop mean ΔE 2000
was 0.42 / 0.48 / 0.56 at 41.5 / 49.6 / 71.2%. p99.9 was
1.37 / 1.56 / 1.92, with maxima of 5.48 / 2.53 / 2.83. The crop pairs
use the exact reduction on the left and the prepared middle level on the
right, without an exposure lift.
[Locked warm Auto replay](../../codebase/output/review/high-iso-denoise/step32/app/final-auto/replay.json) ·
[41.5% crop](../../codebase/output/review/high-iso-denoise/step32/app/comparison-auto/pair-41.5.png) ·
[49.6% crop](../../codebase/output/review/high-iso-denoise/step32/app/comparison-auto/pair-49.6.png) ·
[71.2% crop](../../codebase/output/review/high-iso-denoise/step32/app/comparison-auto/pair-71.2.png)

## December 8, 2026 — Grade slider priority Step 33 (MacBook Neo)

The Step 30 1408 × 794 Lensfun Auto replay at `e0dbd6c5` measured first
100% High ISO slider moves of 523 ms on DSC00786 and 88 ms on DSC05622,
with held medians of 43 and 44 ms. Those are historical, not Step 33
before/after results. A cache hit on all 15 remap tiles rules out a
remap rebuild for that 523 ms move. In the Step 32 implementation,
offscreen peak probes and Fit transfers can hold the same source queue
as the edit. The individual waits in the recorded 523 ms episode were
not timed.

The Step 33 check uses the same machine, a fresh profile for each
photo order and Lensfun mode, immediate and 450 ms idle first moves
and a real High ISO pointer gesture. The target is about 100 ms for the
first DSC00786 Lensfun Auto move, with no held-frame regression beyond
5% timing noise and with existing Fit and zoom checks unchanged.

On a plain locked replay after the boot-time script replacement routing
had been removed, the long first move followed the second Auto RAW.
DSC05622 took 471 ms in Step 32. The render started at +3 ms, but the
old Fit cache upload held the source queue until +429 ms. Offscreen
source uploads overlapped that wait. Only 5 ms elapsed from the first
resident Lensfun remap to submission. A separate instrumented trace
found another wait at the shared GPU budget request as background
uploads and periodic reports accumulated. Those instrumented timings
are not the paired replay. Peak uploads now keep one patch of lookahead,
periodic reports do not overlap, and cancelled measurements release
their claim request. Foreground GPU admission is still required.

On the Neo, DSC00786 Auto at 100% went from 74 / 42 to 54 / 42 ms
first/held immediately and 75 / 29 to 41 / 29 ms after idle. The real
pointer gesture was 46 ms on both sides. DSC05622 Auto's 471 / 42 ms
became 42 / 32 ms. Reversing Auto reproduced the long wait on DSC00786
itself: the Fit upload held the old queue until +417 ms and the frame
took 456 ms. The same replay after the change was 43 ms first and 39 ms
held, while the trusted pointer result stayed about 46 ms. DSC05622 was
slow even when first, so order was not the cause by itself. Reversing
the Off replay gave DSC00786 622 → 119 ms and DSC05622 557 → 123 ms.
The remaining DSC00786 Off wait was foreground native GPU tile work,
not another long Fit save.

In the main paired Grade replay, Auto Fit was 24.34 → 25.15 s on
DSC00786 and 24.46 → 24.61 s on DSC05622. Off Fit was 21.77 → 21.86 s
and 21.31 → 21.57 s, respectively. Those pairs were within 5%, but the
reversed Auto DSC00786 Fit was 24.35 → 26.05 s. Some held and Clean/Fine
samples were slower. Fine Grain still takes about a second at 100%.
All 16 main and cross-order pairs matched their viewport pixels,
histogram and bounded peak estimates exactly. The eight High ISO pointer
replays also matched their settled scope. All 52 High ISO CPU/GPU
comparisons passed, with all 13 metric records identical to Step 32.

In the standalone High ISO Auto zoom replay, all 1,256 frames stayed
covered and peak app footprint was 2.61 GB. The same 2,817 px level gave
234 / 82 / 167 ms from the final wheel step at 71.2 / 49.6 / 41.5%.
The 71.2% stop missed roughly 200 ms in this run. Worst frame gap was
18.7 ms, and no new Fit reduction ran above Fit. Its cold Fit (27.46 s)
was slower than the historical 22.92 s Step 32 zoom run. Keep that
historical comparison separate from the paired Grade replay.
[Driver and receipts](../../codebase/output/review/high-iso-denoise/step33/)

## December 8, 2026 — Guarded High ISO fringe replay, Step 35b (MacBook Neo)

At `058ce524`, locked Electron at 1408 × 794 and Lensfun Auto. One
replay of the Step 33 wheel sequence on DSC00786, then the immediate
100% slider replay on DSC00786 and DSC05622. The Step 33 figures are
the previous MacBook Neo runs, not a fresh paired baseline. The 5%
regression check did not pass.

| Action | Step 33 | Guarded Step 35b |
| --- | ---: | ---: |
| DSC00786 cold Fit, wheel replay | 27.46 s | 28.52 s |
| Wheel, worst sampled frame gap | 18.7 ms | 50.8 ms |
| Warm 71.2%, 49.6%, 41.5% after the last wheel step | 234 / 82 / 167 ms | 102 / 234 / 232 ms |
| DSC00786 first Luminance move at 100% | 54 ms | 76 ms |
| DSC05622 first Luminance move at 100% | 42 ms | 75 ms |

All 1,284 wheel samples stayed covered, with no extra whole-photo Fit
reduction above Fit. The same middle level was reused. Away from the
three high-zoom outliers, wheel frame gaps stayed at or below 18.8 ms.
The DSC00786 first-move renderer began at +3.7 ms on both builds. The
first cached native work started at +12 vs +13 ms, but foreground
submission moved from +30 to +55 ms. On DSC05622 the first GPU completion
wait was 18 vs 32 ms. Neither move waited on a Fit save or on the High
ISO source queue. The traces do not establish that the new fringe pass
caused the slower samples. Have Steve try the wheel and first slider move
before another timing run. The Clean Grain opt-in capture was not a
paired timing comparison.
[Replay and receipts](../../codebase/output/review/high-iso-denoise/step35b/)

## December 9, 2026 — High ISO halo pilots, Step 36 (MacBook Neo)

Local experiment at `93fbfd7e`. MacBook Neo (Mac17,5), locked 1408 × 794
Electron, Lensfun Auto, natural exposure. For each RAW, start from an
accepted undenoised Grade and discard all High ISO prepared terms
between Current, Fix 1 and Fix 2. Cold Fit uses ordinary batching.
Measure guides separately in the same order with a diagnostic fence
and no Fit disk cache. No CPU test suite overlapped either timing run.

| Action | Current | Fix 1 | Fix 2 |
| --- | ---: | ---: | ---: |
| DSC00512 cold Fit | 5.50 s | 5.65 s | 5.94 s |
| DSC00512 guide prep, all 15 filter tiles | 98 ms | 146 ms | 121 ms |
| DSC05293 cold Fit | 24.81 s | 26.15 s | 25.91 s |
| DSC05293 guide prep, all 54 filter tiles | 437 ms | 650 ms | 554 ms |

Fix 2 on the logo and Fix 1 on the spotlight exceeded the 5% working
comparison band for this single ordered cold Fit sample. Direct guide
prep added 48 / 213 ms with Fix 1 and 23 / 118 ms with Fix 2. Those
figures do not account for all of the wall-time difference. The raw
search and blending are unchanged. Try the candidates in Grade before
another timing run. The first changed Color picture took 24–29 ms
across all six ordinary cases. Neither the move nor its release
called tile preparation. The rejected early replay found a changed
sensor key that retired the cache on edits. The final recipe identity
is separate from that stable key.

Both candidates suppress the spotlight oval and the logo halo.
Fix 1 stays closer to Current on every guard crop. It restores median
colour match weights to 78.6 on the logo and 197.3 on the spotlight
from 1.4 and 2.5, compared with Fix 2's 167.0 and 378.0. All three
recipes passed 52 CPU/GPU comparisons each, with worst mean ΔE 2000
of 0.00547 and p99 zero. Neither candidate is on by default.
[Grade review and timing receipts](../../codebase/output/review/high-iso-denoise/step36/)

## December 9, 2026 — Landed High ISO halo cleanup, Step 36b (MacBook Neo)

MacBook Neo (Mac17,5), locked 1408 × 794 Electron, Lensfun Auto.
From research base `81de6cb3`, with the two edge-stopping CPU recipes at
`038710d3` and the default/checkbox implementation in this landing
change. The Grade check starts from an undenoised picture, with a fresh
test profile and ordinary Fit batching. The Step 36 numbers came from a
separate run. They are not a paired cold-Fit speed comparison.

| Action | Step 36 Fix 1 | Landed Fix 1 |
| --- | ---: | ---: |
| DSC00512 cold Fit | 5.65 s | 5.43 s |
| DSC05293 cold Fit | 26.15 s | 23.68 s |
| DSC00512 first Color picture at Fit | 29.1 ms | 35.1 ms |
| DSC05293 first Color picture at Fit | 23.9 ms | 32.3 ms |

The earlier trial's spotlight penalty was +1.35 s against the old
Gaussian pilot (24.81 s). The landed single sample did not reproduce
it. Both first Color samples missed the 5% comparison, but neither
prepared any new tiles during the move or release.

For zoom, run the same Steps 31/32 wheel sequence on DSC00786 from the
archived Step 36 Fix 1 app (`293e1693`) and the landed default, on the
same Mac and with a new test profile each time. Lensfun Auto and the
middle zoom level were the same. All 1,263 landed animation samples
stayed covered and no extra Fit reduction ran above Fit. The full
wait from the first wheel step to the ready picture was within 5%
at all 12 stops (largest increase +3.9%). The wait after the **last**
step exceeded 5% at four stops, most noticeably at 41.5% (83 → 167 ms),
where both runs used the same resident level and neither logged new
display-plane preparation. The largest frame gap was 34.1 ms versus
33.5 ms on the archived app. This replay does not isolate a cause for
the later settling or first Color results. Try them in Grade before
spending another timing run.

The four landed logo and spotlight crops matched the corresponding
approved modes within the existing Denoise display tolerance. The
spotlight crops were pixel-identical. The previous picture stayed
pixel-identical during the toggle, with no uncovered frame in the
254 samples. Both modes wrote and reread distinct Fit files.
[Grade, wheel and parity receipts](../../codebase/output/review/high-iso-denoise/step36b/)

## December 9, 2026 — High ISO checkbox zoom, Step 36c (MacBook Neo)

MacBook Neo (Mac17,5), locked 1408 × 794 Electron, Lensfun Auto, fresh
profile. Compared against Step 36b (`49a7d440`). The final DSC05293
replay sampled 4,527 covered frames and no uncovered frames.

- **Stronger light-halo cleanup at 234%.** The exact native patch changed
  after 2.8 s. In the immediate wheel-out to 58.8%, the first frame moved
  in 16.5 ms with no hold. The cold visible patch took 4.29 s to sharpen.
  Steve's Step 36b session held the old zoom on a similar gesture for 9.0 s.
  The exact Fit and 2,817 px middle level were both resident after 28.5 s
  from the toggle, including the intervening wheel work. After that the
  58.8% → 47.2% zoom-out was sharp in 200 ms without rebuilding any terms.
- **Clean edge fringes at 234%.** The exact patch changed after 1.28 s.
  Fit and the same middle level were resident after 9.2 s. Winding out to
  47.2% started in 16.8 ms and settled in 1.18 s across the full wheel
  burst, with no new display or Fit terms.
- **Return to the saved default at 100%.** The disk read and upload
  took 289 ms and rendered zero native cores. The toggle and return to
  exact Fit took 7.4 s end to end, including replacing the native patch
  before leaving 100%. The optional middle level finished in the
  background 29.0 s after the toggle. Fit did not wait for it.

The Steps 31/32 warm wheel replay on DSC00786 stayed within 5% of the
Step 36b full gesture-to-ready waits at all 12 stops (-4.5% to +1.3%).
All 1,255 frame samples were covered, no extra whole-photo Fit
reduction ran above Fit, and the peak measured app footprint was
2.62 GB. Some last-step-to-sharp samples varied by more than 5%
despite unchanged routes and levels (for example 400 → 421 ms at
166%). The ordinary initial cold Fit also took 25.10 s here versus a
single 23.71 s sample in Step 36b. These are separate observations,
not regressions established by the warm replay. Steve should try the
updated zoom before another timing run.
[Locked recipe and wheel receipts](../../codebase/output/review/high-iso-denoise/step36c/)

## December 9, 2026 — High ISO picture coverage, Step 36d (MacBook Neo)

Locked 1408 × 794 Electron, Lensfun Auto, fresh disposable profiles, base
commit `b03de190`. The baseline compositor replay confirmed that opening
DSC05622 from DSC05293 cleared Grade for the load (635 uncovered samples).
The final replay used copies of both saved grades and found no black or
uncovered frame in 3,020 compositor samples, including the 20.46 s photo
handoff. The loads are different workloads, not a speed comparison.

The 2,817 px middle level returned at idle on both photos without first
leaving 288% zoom. After pressure reclaim, 47.2% → 58.8% settled on that
level in 0.24–0.29 s across the whole synthetic gesture. On DSC05622, the
saved Brush and Film grade's first 288% → 52.2% middle draw was sharp in
3.58 s including the wheel burst. Before the mask repair, it was refused
altogether despite the middle level being resident. The brush's exact
strip result matched the full mask at both Fit and the middle level.

The Steps 31/32 replay on DSC00786 had 1,257 covered samples, no uncovered
samples and no extra whole-picture reduction above Fit. The 284.5% →
41.5% middle stop was sharp 167 ms after the last wheel step. Across the
12 full waits, one exceeded the 5% slowdown gate against Step 36c
(272.9% → 195.8%, 1.270 → 1.351 s, +6.4%). All other stops were no more
than 3.6% slower. The native route and 18.6 ms peak frame gap at the slow
stop were unchanged within the existing wheel gap allowance. Steve should
try that native stop by eye before another timing run.
[Locked compositor and wheel receipts](../../codebase/output/review/high-iso-denoise/step36d/)

## December 9, 2026 — Fine Grain covered zoom, Step 37 (MacBook Neo)

MacBook Neo, 1408 × 794 locked Electron, curated 42 MP RAWs with disposable
copies of the saved grades, and one run per photo and revision. Baseline `2a017d99`.
Time runs from the action to an accepted exact Grade picture. A gesture
includes its synthetic wheel input. The two slider columns are not a
speedup claim. The captured-pixel sampler runs alongside these timings.

| MacBook Neo action | DSC05293 before → exact covered route | DSC05622 before → exact covered route |
| --- | ---: | ---: |
| Enable Fine Grain at Fit | 11.93 → 12.20 s | 26.76 → 25.31 s |
| Detail release at Fit | 10.88 → 12.17 s | 26.29 → 25.84 s |
| Luminance release at 100% | 2.56 → 2.69 s | 16.81 → 16.52 s |
| Colour release at 230% | 1.28 → 1.30 s | 15.05 → 14.47 s |
| First 230% → 55% after the edit | 18.26 → 6.89 s | 21.22 → 9.13 s |
| Repeat 42% → 55%, same settings | 1.78 → 1.76 s | 2.34 → 3.04 s |
| Whole-app high water during the measured photo actions | 2.48 → 2.52 GB | 2.87 → 2.86 GB |

The two cold post-edit zooms used the existing 4,382 px processing
lattice and renderer. Skipping the Fit rebuild cut the wait by 57–62%. The
repeat zooms hit the reduced-picture cache without a Bayer request but
still paid to draw Grade. Returning to cold Fit still owes the full
reduction. On DSC05622 the compact 1,024 px HSL guide alone took 12.84 s
of the 100% release and 12.69 s of the 230% release. The fast and first
slider, cold load and one-second warm zoom targets remain open.
The heavy grade's first 55% → 42% stop took 19.31 s instead of 11.29 s.
The first reduction was superseded after 7.06 s and restarted at the
same size. The retry finished on the GPU with no pressure refusal.
The trigger for that supersession is unknown. Try that stop in Grade
before another timing run.

The prepared 2,817 px trial had 0.25–0.31 s repeated warm zooms, but
three of its four natural-exposure Grade crop comparisons missed the
mean <1 / p99.9 <3 Delta E 2000 gate. The worst p99.9 was 10.674,
so the trial was removed. The bounded display canvas trial also failed
at 4,382 px (worst 1.186 mean / 12.827 p99.9) and was removed.
The retained display route passed on the two fixed-framing 55%
Grade crops (worst 0.0371 mean / 1.0301 p99.9). No processing-size
or finished-colour tolerance changed.

The paired DSC00786 wheel replays used the same Mac, setup and script.
No full stop slowed more than 1.1% for High ISO (12
stops) or 2.5% for Clean Grain (four stops), inside the 5% limit.
The baseline compositor captured 808 uncovered frames when the photo
changed. The retained route showed none in its 1,709-frame confirmation,
including the photo switch and the cold and cached Fit handoffs.
A cached Fit return on DSC05293 took 30 ms and made no Bayer request.
A cold Fit still required 12.03–13.87 s on the two photos.
[Locked replay receipts and trial crops](../../codebase/output/review/fine-grain/step37/)

## December 9, 2026 — Clean Grain guarded-fringe pairing (MacBook Neo)

| Action | Speed bar | Observation | Machine and conditions |
| --- | --- | --- | --- |
| Clean Grain cold Fit, first 100%, Amount release and native Color Splotches, current → guarded fringe | Judge the preparation cost beside the visible gain. Keep sliders fast. | Medians (ranges), current → guarded: cold Fit **5.48 (5.24–5.50) → 5.60 (5.50–5.80) s**; Fit→100% **580 (549–580) → 666 (598–666) ms**; Amount release **2.18 (2.15–2.44) → 2.35 (2.33–2.37) s**; drag **26.5 (25.0–27.5) → 24.0 (22.5–26.0) fps**; drag release to exact **65 (49–65) → 66 (64–67) ms**. | MacBook Neo A18 Pro / 8 GB, Grade 1408×794, `217289a6`, `DSC00264.ARW` (5320×7968, lens Auto, default Clean Grain). Three interleaved A/B pairs after an uncounted warm-up pair. Fit force-rebuilt calibration and split reduction on an already developed RAW, then first native at 100%. Amount 60→45%. Splotches 100→40% at 30 distinct inputs/s for 2 s. Exact GPU paint, no CPU fallback. |

Each Splotches drag reused its grain fit. Both variants delivered 21–24
split tile encodes across a drag and release, with no full reduced-picture
rebuild. In a separate 60 Hz stress pair (100→30→80%), the old
presentation-notice counter recorded zero live frames for either variant.
Both reached exact GPU output after release, in 82 ms (current) and 63 ms
(guarded). The stock replay below confirmed compositor updates that the
counter missed.

On one separate stock Fit, the timestamped GPU passes spent **1,249 ms**
on wavelet bands, **278 ms** on guided lift, **867 ms** on splotches and
shared colour guides, **209 ms** on the stock fringe pass, **866 ms** on
grain-fit calibration kernels and **62 ms** packing the output. The
diagnostic times the same dispatches with stage boundaries inserted into
the fused split passes, so these are GPU-cost estimates. Source reads,
resize and presentation are not in those numbers. Wall time was 5.45 s,
including 1.49 s of calibration and 3.92 s of split reconstruction and
reduction.
[Review crops and timing receipts](../../codebase/output/review/clean-grain-upgrade/baseline/)

## December 9, 2026 — Clean Grain 30 and 60 Hz slider replay (MacBook Neo)

| Action | 30 Hz target | 60 Hz target | Machine and conditions |
| --- | ---: | ---: | --- |
| Warm Color Splotches, synthetic, old counter → accepted GPU frames at refresh | 0 → 23.1 fps | 0 → 23.0 fps | MacBook Neo A18 Pro / 8 GB, Grade 1408×794, stock `46ccaa81`, DSC00264.ARW (42 MP, lens Auto), 100% zoom. Same two runs and app code for both counts. All 60/120 inputs reached the slider at 30.1/60.0 Hz. |
| Warm Color Splotches, trusted mouse | 26.8 fps | 22.6 fps | Same Mac and setup. After Chromium coalescing, the slider received 29.5/51.2 inputs/s. |

These are counting corrections, not app speedups. The December 9 phase 0
stock 30 Hz notice rate (26.5 fps median) was possible when the next render
had not yet started at the callback. Its zero at 60 Hz contradicts the
compositor, not the shader. Independent 60 Hz capture changed before release.
The exact GPU release check still uses the settled frame notice.

The same 100% replay found a separate cold-source gap. Amount showed **0/0
fps** on the 30/60 Hz synthetic and mouse holds. Trusted input arrived at
29.7/59.7 Hz, and exact release took 2.80/3.42 s. Color Noise showed **0/0 fps**
synthetically and **0/2.9 fps** with trusted input (29.9/52.6 Hz), then
settled in 711/477 ms after mouse-up. These are two-second holds in one
replay, not steady-state reconstruction estimates. Both controls can stall
before preparing the first visible Denoise tiles. Routing them through the
Splotches queue did not remove that source wait.

All 12 releases reached exact GPU frames. Eight matched before/after
compositor crops had identical hashes. In a separate held 60 Hz Splotches
capture, four of four compositor crops showed distinct changes from idle.
[Replay receipts](../../codebase/output/review/clean-grain-upgrade/baseline/)

## December 9, 2026 — Clean Grain A+B+F Grade trial (MacBook Neo)

Medians (ranges), Sony `DSC00264.ARW`, 42 MP, lens Auto, Grade 1408×794,
4 GB app setting, app revision `ac8e721a`. Three interleaved triplets with
rotating order, after an uncounted warm-up triplet. Cold Fit forces fresh
grain calibration and reduction on the already developed RAW, then first
100%, then Amount 60→45%, then a 2 s Color Splotches drag at 30 inputs/s.

| Clean Grain recipe | Cold Fit | Fit→100% | Amount release | Splotches drag | Splotches exact release | Machine |
|---|---:|---:|---:|---:|---:|---|
| Current | 5.44 (5.37–5.72) s | 577 (562–600) ms | 2.25 (2.22–2.44) s | 28.5 (28.0–29.0) fps | 66 (65–75) ms | MacBook Neo, A18 Pro / 8 GB |
| A+B+F | 5.34 (5.21–5.36) s | 565 (549–565) ms | 2.23 (2.15–2.37) s | 28.0 (28.0–28.5) fps | 52 (50–76) ms | MacBook Neo, A18 Pro / 8 GB |
| A+B+F+G | 5.59 (5.47–5.63) s | 637 (624–652) ms | 2.32 (2.26–2.33) s | 28.5 (28.5–28.5) fps | 63 (50–63) ms | MacBook Neo, A18 Pro / 8 GB |

All nine measured holds reused the prepared grain fit and presented 56–58
live GPU pictures. The accepted-frame-at-refresh counter stayed above the
~23 fps reference. All actions finished on the GPU. The timing differences
are inside the ledger noise allowance. The screenshots remain the decision
point, especially the change at the bright X-Trans window with G enabled.
[Timing receipt](../../codebase/output/review/clean-grain-upgrade/phase2/timings.json)

## December 10, 2026 — Clean Grain edges only (MacBook Neo)

Medians (ranges), Sony `DSC00264.ARW`, 42 MP, lens Auto, Grade 1408×794,
4 GB app setting, app revision `57736507` with the unchanged test gates.
Three rotating triplets after an uncounted warm-up. Cold Fit forces fresh
grain calibration and reduction on the already developed RAW. Then first
100%, Amount 60→45%, and a two-second Color Splotches hold at 30 inputs/s.

| Recipe | Cold Fit | Fit→100% | Amount release | Splotches drag | Splotches exact release | Machine |
|---|---:|---:|---:|---:|---:|---|
| Current | 5.37 (5.30–6.19) s | 564 (547–597) ms | 2.27 (2.18–2.28) s | 28.5 (28.0–29.5) fps | 51 (50–64) ms | MacBook Neo, A18 Pro / 8 GB |
| A, edge keep | 5.26 (5.21–5.33) s | 549 (549–566) ms | 2.15 (2.13–2.17) s | 29.0 (28.5–29.0) fps | 50 (50–62) ms | MacBook Neo, A18 Pro / 8 GB |
| G, guarded fringe | 5.61 (5.54–5.71) s | 632 (599–632) ms | 2.37 (2.22–2.57) s | 28.5 (28.5–29.0) fps | 66 (54–66) ms | MacBook Neo, A18 Pro / 8 GB |

The medians are inside the existing 15% / 30 ms interpretation screen.
G's largest absolute median change was about +245 ms cold Fit. The first
100% frame was +68 ms. All nine holds reused grain preparation and showed
56–59 accepted live GPU frames. All actions settled exactly on the GPU.
[Timing receipt](../../codebase/output/review/clean-grain-upgrade/edges/timings.json)

## December 10, 2026 — Clean Grain Broad Mottle (MacBook Neo)

Medians (ranges), 42 MP Sony `DSC00264.ARW`, lens Auto, 1408×794 Grade
window, 4 GB app setting. Test-gated Broad Mottle on `4427ca77`. Three
interleaved pairs after one warm-up per recipe.
Cold Fit forces fresh grain calibration and reduction on the already
developed RAW. First 100%, Amount 60→45%, and a two-second Color Splotches
hold at 30 inputs/s use the same probe as the edges-only round.

| Recipe | Cold Fit | Fit→100% | Amount release | Splotches drag | Splotches exact release | Machine |
|---|---:|---:|---:|---:|---:|---|
| Current | 6.37 (5.69–6.77) s | 619 (584–626) ms | 2.39 (2.12–2.55) s | 29.4 (29.0–30.0) fps | 65 (62–78) ms | MacBook Neo, A18 Pro / 8 GB |
| S, Broad Mottle | 6.35 (6.01–6.49) s | 746 (746–781) ms | 2.29 (2.27–2.39) s | 30.0 (29.5–30.0) fps | 64 (59–75) ms | MacBook Neo, A18 Pro / 8 GB |

The first 100% picture takes 127 ms longer (+20.5%, outside the 15% / 30 ms
screen). The larger tile overlap and extra endpoint preparation run at
this point, before the picture is ready. Cold Fit, Amount release,
Splotches cadence and exact release remain within the screen. Each timed
hold reused its grain preparation and painted 58–60 distinct live frames.
All finished on the GPU.
[Timing receipt](../../codebase/output/review/clean-grain-upgrade/mottle/timings.json)

## December 10, 2026 — Stronger fringe repair delivery smoke (MacBook Neo)

| Action | Recorded backend export time | Conditions |
| --- | ---: | --- |
| Export native-size Ultra HDR with Stronger fringe repair | GPU 0.93–1.09 s, reference CPU 0.26–0.49 s | MacBook Neo A18 Pro / 8 GB, 1408×794, `dd186525` plus the cg-4b review fix, two passing 192×128 fixture exports per route, Large Clean Grain, 1000 nits. No GPU fallback. The final run submitted a separate Proof job. These tiny-fixture times are not a photo export speed baseline. |

## December 10, 2026 — Clean Grain stronger mottle (MacBook Neo)

Medians (ranges) on 42 MP Sony `DSC00264.ARW`, lens Auto, 1408×794 Grade,
4 GB app setting, app revision `c653e190` plus the AW/CN test-gated change.
Three rotating Current/AW/CN triplets after one warm-up
per recipe. Cold Fit forces a new grain fit and reduction on the
already-developed RAW. First 100%, Amount 60→45%, and a two-second
Splotches hold use the same probe as the Broad Mottle round.

| Recipe | Cold Fit | Fit→100% | Amount release | Splotches drag | Splotches exact release | Machine |
|---|---:|---:|---:|---:|---:|---|
| Current | 5.08 (5.06–5.18) s | 534 (534–566) ms | 2.09 (1.92–2.09) s | 29.5 (29.5–30.0) fps | 49 (32–50) ms | MacBook Neo, A18 Pro / 8 GB |
| AW | 8.94 (8.87–9.20) s | 1,312 (1,283–1,317) ms | 2.79 (2.66–2.80) s | 27.5 (25.0–29.0) fps | 48 (45–66) ms | MacBook Neo, A18 Pro / 8 GB |
| CN | 7.17 (7.13–7.40) s | 899 (899–916) ms | 2.27 (2.22–2.37) s | 30.0 (29.5–30.0) fps | 47 (47–54) ms | MacBook Neo, A18 Pro / 8 GB |

The cold Fit and first 100% changes exceed the 15% / 30 ms timing
screen. AW's Amount release also exceeds it. CN's Amount release and
both live/exact Splotches medians remain inside. All nine holds reused
the fit and settled on GPU.

Cold Fit reduction, not grain calibration, explains the increased wait.
The same 72 tiles and 1024×768 Fit cores took 3.52 s Current, 7.37 s AW
and 5.61 s CN in the paired runs. The separate GPU trace added pass
boundaries for attribution. Existing wavelet, lift, Splotches/guide and
fringe stages grew by 2.33 s AW and 1.38 s CN. The post-stock preparation
took a further 1.47 s AW and 0.65 s CN, of which 0.25 s was CN patch
matching. The test-only halos add 200 px and 120 px per side respectively.
The larger experimental wait is real even with the existing wide Fit
cores.

Larger cores alone buy less now that Fit is already using the wide
route, and their working planes would cost more on the Neo. A shared
whole-frame quarter/eighth guide is realistic to prototype. A half-float
RGBA guide of each size is about 26 MB total at 42 MP, before companion
planes. It would move the wide searches off the repeated native tile
work, although AW would still need its native cleanup. Neither route
was timed or admitted under the memory budget in this trial.
[Paired timing receipt](../../codebase/output/review/clean-grain-upgrade/mottle2/timings.json) ·
[Separate GPU stage trace](../../codebase/output/review/clean-grain-upgrade/mottle2/stage-costs.json)

### CN earbud guard recheck

Three paired Grade runs on the same 42 MP Sony and 1408×794 window, after
one warm-up per variant. Only the CN delta shader changed between runs
(`327bd8e8` vs the local hue guard). A forced recalculation rebuilt the
fit and reduction before measuring the first 100% picture.

| CN recipe | Cold Fit median (range) | Fit→100% median (range) | Machine |
|---|---:|---:|---|
| Before | 7.20 (7.19–7.58) s | 917 (881–951) ms | MacBook Neo, A18 Pro / 8 GB |
| Earbud guard | 7.11 (7.07–7.51) s | 898 (882–915) ms | MacBook Neo, A18 Pro / 8 GB |

Both medians are inside the existing 15% / 30 ms timing-noise screen.
All accepted pictures stayed on the GPU. The guard adds no dispatch
and does not run during live blending.
[Paired timing receipt](../../codebase/output/review/clean-grain-upgrade/mottle2/cn-guard-timings.json)

### CN lettering surround recheck

Locked Grade runs on the same `DSC00264.ARW`, 1408×794 window and
4 GB app setting. Measured the full recipe at `f69c8091` and after
the cg-10 surround change, not just a swap of the last shader. Each
session excluded warm-ups, with six baseline runs and three changed
runs. Cold Fit rebuilt the calibration and reduction before measuring
the first painted 100% frame.

| CN recipe | Cold Fit median (range) | Fit→100% median (range) | Machine |
|---|---:|---:|---|
| Before | 6.99 (6.71–7.31) s | 907 (881–922) ms | MacBook Neo, A18 Pro / 8 GB |
| Lettering surround | 7.59 (7.43–8.17) s | 915 (904–916) ms | MacBook Neo, A18 Pro / 8 GB |

Cold Fit rose 0.60 s (8.6%), inside the existing 15% / 30 ms
median screen. First 100% rose 8 ms. All frames stayed on GPU. The
surround calculation reuses existing work planes and runs during
endpoint preparation, not while blending the slider.
[Timing receipt](../../codebase/output/review/clean-grain-upgrade/mottle2/cn-letter-timings.json)

### CN box seam recheck

December 10 full-recipe Grade runs on the same DSC00264.ARW, with a
1408×794 window and 4 GB app setting. Each locked session excluded its
warm-up and measured three cold recalculations followed by the first
painted native frame. All accepted frames stayed on the GPU.

| CN recipe | Cold Fit median (range) | Fit→100% median (range) | Machine |
|---|---:|---:|---|
| Before (`73d28644`) | 7.35 (7.18–7.87) s | 887 (881–1,064) ms | MacBook Neo, A18 Pro / 8 GB |
| Tapered surround and noise-floor cast guard | 7.57 (7.47–7.79) s | 936 (918–965) ms | MacBook Neo, A18 Pro / 8 GB |

Cold Fit rose 3.0%, within the 15% screen. First 100% rose 49 ms against
the fresh baseline, outside the 30 ms screen, and 21 ms against the
earlier cg-10 median above. The fresh ranges overlap. The timed
viewport work varied between 18–30 tile encodes before and 18–32 after.
Even the matched 18-tile pair was 55 ms apart. The difference is before
presentation, but the receipt does not isolate its cause. Steve's
hands-on check is next before spending another timing run.
[Timing receipt](../../codebase/output/review/clean-grain-upgrade/mottle2/cn-seam-timings.json)

### CN chair shadow-colour recheck

December 10, DSC00264.ARW at 1408×794 and the 4 GB app setting. Both
locked sessions measured three cold reconstructions and first painted native
frames after a warm-up. All frames used the GPU.

| CN recipe | Cold Fit median (range) | Fit→100% median (range) | Machine |
|---|---:|---:|---|
| Before (`a96d54a1`) | 7.57 (7.47–7.79) s | 936 (918–965) ms | MacBook Neo, A18 Pro / 8 GB |
| Diffuse warm-material guard | 8.30 (7.95–9.63) s | 984 (950–1,158) ms | MacBook Neo, A18 Pro / 8 GB |

Cold Fit rose 9.7%, inside the 15% screen. Fit→100% rose 48 ms, outside
the 30 ms screen. The extra wait is before submission, not the 3–7 ms
it takes to present. The zoom ranges overlap and native tile counts vary
(18–32 before, 18–32 after). The trace does not distinguish the candidate
arithmetic from native preparation or GPU scheduling. Steve should try
the zoom by hand before a further timing run.
[Timing receipt](../../codebase/output/review/clean-grain-upgrade/mottle2/cn-shadow-timings.json)

### CN subtractive-only cleanup

December 10, DSC00264.ARW at 1408×794 and the 4 GB app setting. Both
locked sessions measured three fresh Fit reconstructions and the first
painted native frame after a warm-up. All frames used the GPU.

| CN recipe | Cold Fit median (range) | Fit→100% median (range) | Machine |
|---|---:|---:|---|
| Before (`fc9041a1`) | 8.30 (7.95–9.63) s | 984 (950–1,158) ms | MacBook Neo, A18 Pro / 8 GB |
| Subtractive-only CN with the red-floor and earbud corrections (cg-12) | 8.03 (7.99–8.14) s | 998 (979–998) ms | MacBook Neo, A18 Pro / 8 GB |

Both changes are inside the existing 15% / 30 ms screen. Native zoom
encoded 18–31 tiles after the change and 18–32 before it. No pass or
texture was added. Candidate remains test-only due to the conflicting
legacy chair warmth check.
[Timing receipt](../../codebase/output/review/clean-grain-upgrade/mottle2/cn-cg12-timings.json)


### CN Grade speed recheck

December 10, 42 MP Sony `DSC00264.ARW`, 1408×794 Grade window, lens Auto,
4 GB app setting. Two sessions of three alternating stock/CN pairs after
one warm-up per recipe. Cold Fit forces a fresh grain calibration and
reduction on the already developed RAW. Fit→100% reuses the calibration.
Amount release is 60→45%. Every action stayed on GPU.

| Session / recipe | Cold Fit | Fit→100% | Amount release | Splotches drag | Exact release | Machine |
|---|---:|---:|---:|---:|---:|---|
| Before, stock | 5.416 (5.065–5.637) s | 576 (531–597) ms | 2.135 (2.067–2.308) s | 28.5 fps | 47 ms | MacBook Neo, A18 Pro / 8 GB |
| Before, CN `92538414` | 7.699 (7.309–8.767) s | 965 (948–982) ms | 2.434 (2.379–2.630) s | 29.5 fps | 63 ms | MacBook Neo, A18 Pro / 8 GB |
| After, stock | 6.439 (6.388–6.581) s | 661 (646–679) ms | 2.479 (2.417–2.739) s | 29.5 fps | 72 ms | MacBook Neo, A18 Pro / 8 GB |
| After, CN with 80 px halo and shared patch reads (cg-13) | 7.799 (7.769–9.342) s | 929 (911–953) ms | 2.905 (2.497–3.180) s | 28.5 fps | 68 ms | MacBook Neo, A18 Pro / 8 GB |

Median paired overhead (CN minus its stock take) fell 2,244→1,330 ms on
Fit and 372→268 ms on the first 100% frame. The unchanged control's cold
Fit was 19% slower in the second session, so the absolute CN Fit median
does not demonstrate a speedup. The paired Amount release excess was
244→426 ms on the slower control, within the 15% interpretation relative
to the whole wait. The live blend is unchanged.

| GPU trace stage, before optimization | Extra CN Fit | Extra CN first 100% | Machine |
|---|---:|---:|---|
| Grain calibration | 6 ms | Reused | MacBook Neo, A18 Pro / 8 GB |
| Wavelet bands | 592 ms | 109 ms | MacBook Neo, A18 Pro / 8 GB |
| Guided lifts | 147 ms | 27 ms | MacBook Neo, A18 Pro / 8 GB |
| Splotches and stock colour guides | 465 ms | 79 ms | MacBook Neo, A18 Pro / 8 GB |
| Fringe | 113 ms | 19 ms | MacBook Neo, A18 Pro / 8 GB |
| CN guide, delta and pack vs stock pack | 356 ms | 47 ms | MacBook Neo, A18 Pro / 8 GB |
| Quarter/eighth patch matching | 240 ms | 32 ms | MacBook Neo, A18 Pro / 8 GB |
| Untraced wall-time difference | 253 ms | 60 ms | MacBook Neo, A18 Pro / 8 GB |

The separate trace has 72 Fit and 18 zoom tiles per recipe with the same
cores. Native GPU preparation dominates. Fit calibration fetch/upload
took 1.34/1.52 s in aggregate (overlapping the GPU), and GPU validation
and the fit-statistics readback together waited 65/53 ms stock/CN. CN
adds no pixel readback or CPU colour filter. The residual includes
overlapped inputs, resampling and presentation and is not assigned to CPU
work alone.
[Timings](../../codebase/output/review/clean-grain-upgrade/mottle2/cn-cg13-timings.json)
· [GPU profiles](../../codebase/output/review/clean-grain-upgrade/mottle2/cn-cg13-profile.json)


## December 11, 2026 — Clean Grain Splotch Size cache (MacBook Neo)

MacBook Neo (A18 Pro, 8 GiB), Electron 43.4.0 at 1408 × 794 points, 2×,
fixed DSC05622.ARW heavy Grade recipe and grain seed. App baseline
`5d704454` compared with `7ffd5562` plus the cache change in this commit.
The ordered prefix follows the bisect through the 88th cell. The full
matrix repeats that same prefix and adds two histogram cells. The timer is
release to the first accepted exact picture, not the scope/peak idle time.
The full-matrix timing screen is more than 15% and more than 30 ms.

The bisect traced the 100% reverse slowdown after guarded-fringe
normalization to eviction of the exact Small guide, not to an observed
key mismatch. The fit and pixel recipes stay unchanged.


| Zoom | Dec 10 Small → Large | Dec 11 prefix / full | Dec 10 Large → Small | Dec 11 prefix / full |
| --- | ---: | ---: | ---: | ---: |
| Fit | 8.858 s | >12 s (timeout) / 9.472 s | 6.726 s | 0.132 / 0.067 s |
| 74% | 6.141 s | 1.769 / 1.484 s | 4.501 s | 1.876 / 1.270 s |
| 100% | 6.904 s | 2.111 / 1.176 s | 1.328 s | 4.728 / 1.500 s |
| 124.1% | 5.796 s | 2.781 / 0.506 s | 3.916 s | 0.438 / 0.135 s |

The prefix reached 87/88 exact with no recorded fallback or renderer
error. A concurrent Detail research process used about 1.4 GB and CPU
during the run. It was not a clean comparison. Fit Small → Large reached
the 12 s driver timeout seen on the first Dec 10 attempt as well. At 100%
forward and 124.1% in both directions the HSL preparation was 0.8–4.0 ms,
so those waits did not come from a whole-picture Grain solve. The 100%
reverse spent 3.775 s in HSL preparation. That span includes waits, so
the duration alone does not establish a guide miss. Peak app
footprint was 3.817 GB and allocator high-water was 1,258 MB, within the
unchanged 4 GB and 2 GiB limits. [Prefix receipt](../../codebase/output/splotch-size-scope-cache/prefix-a/matrix.json).


GPU output check based on `tests/denoise-display-range-masks.js`: both
warm and freshly rebuilt settled scopes matched the 1285 × 858 GPU Fit
picture byte for byte, including scope colour and all peak samples. The
viewer source was unchanged by either measurement. The original cold
74% mixed-mask GPU and bounded-transport checks also passed.
[GPU check log](../../codebase/output/splotch-size-scope-cache/pixel-proof.log).


The full replay of `b96000c0` reached **90/90 exact** with no renderer
errors, fallback or Fit timeout. Peak app footprint was 3.958 GB (3.874 GB
on Dec 10) and allocator high-water was 1.558 GB (1.492 GB on Dec 10).
Both stayed within the unchanged limits. In the two 124.1% Size clicks
and the 100% forward click HSL preparation was only 0.5–2.4 ms on the full
replay. The 100% reverse still spent 1.308 s preparing HSL, versus 1.137 s
on Dec 10. It is within the relative regression screen, but neither 100%
direction met the one-second target on this replay.

**Outside the comparison screen:** 11 non-Size exact-picture flags (eight
positive baselines, plus three that had already reached the exact picture
at release on Dec 10). The largest were 100% and 124.1% Amount, up from
3.872/3.729 s to 4.848/4.845 s, mostly cold HSL preparation. At 74%, Color
Splotches went 123 → 614 ms with about 0.54 s extra GPU queue wait. Other
exact-picture flags were 31–73 ms slower. Ten non-Size rows also crossed
the background settle screen. In the three biggest scope cases (74%
Exposure, Curve and HSL Saturation), the picture itself still took 63–127
ms, but the separate scope rebuilt for 3.82–4.27 s and idle settlement
moved from 0.79–0.81 s to 4.02–4.48 s. This is a partial fix, not a
regression-free sign-off. A follow-up needs to keep the current exact
scope level resident through the 74% rotation and check why the 100%
reverse guide goes cold under that history.
[Full receipt](../../codebase/output/splotch-size-scope-cache/full/matrix.json).


### Follow-up: the inactive Fit slot

The first Dec 10 pass independently had the same three 74% edits settled
in 0.75–0.81 s, with a 11–24 ms scope pass. The candidate's slow scopes
were new. An exact-order trace up through 100% showed what filled the
five slots immediately after zooming to 74%: the current and inactive
1,285-edge Fit reductions, two 1,024-edge HSL guides and the viewport
reduction. The new viewport had discarded the unused 2,817-edge prefetch
rather than the inactive Fit reduction. The 960-edge scope could not
keep its exact pixels. The foreground can now retire that inactive Fit
recipe first, and the scope can use the unvisited prefetch slot. The
active Fit, both guides, byte allowance and hard memory reclaim are
unchanged. [Cache trace](../../codebase/output/splotch-size-scope-cache/trace-v4.log).

The full ordered replay of `d81bdb2f` reached 90/90 exact with no fallback
or renderer errors. The three 74% scope passes were back at 10–15 ms and
total settle was 0.76–0.80 s. The 74% Color Splotches release is back within
the screen (123 → 100 ms), as are 100% and 124.1% Amount (3.872/3.729 s →
3.870/3.675 s). Peak app footprint fell to 3.634 GB and allocator
high-water to 1.401 GB. Warm and freshly rebuilt scope pictures and peak
samples again matched the 1285 × 858 Fit picture byte for byte.
[Full receipt](../../codebase/output/splotch-size-scope-cache/slot-full/matrix.json)
· [GPU pixel check](../../codebase/output/splotch-size-scope-cache/slot-pixels.log).

Seven non-Size exact-picture comparisons crossed 15% and 30 ms on this
full replay, all earlier than 144 ms and at most 56 ms slower. The
remaining large flag was background 100% Exposure settle, 0.807 → 3.566 s
with a single cold 3.398 s scope pass. It was 0.754 s in the `b96000c0`
trace. Fit Exposure also settled 0.228 s later. The 100% reverse Size
click still exceeds the one-second target. The `b96000c0` trace retained
both HSL guides through that click despite a 1.075 s HSL preparation span,
so it does not establish a key mismatch or new guide eviction. Timing
qualification remains open for those waits.


| Zoom | Dec 10 Small → Large | Follow-up full / short | Dec 10 Large → Small | Follow-up full / short |
| --- | ---: | ---: | ---: | ---: |
| Fit | 8.858 s | 8.320 / 8.356 s | 6.726 s | 0.057 / 0.055 s |
| 74% | 6.141 s | 0.808 / 0.874 s | 4.501 s | 0.125 / 0.112 s |
| 100% | 6.904 s | 0.907 / 0.923 s | 1.328 s | 1.429 / 0.108 s |
| 124.1% | 5.796 s | 0.270 / 0.405 s | 3.916 s | 0.095 / 0.074 s |

The 24-cell repetition used the bisect's shorter ordered history, not the
124.1% exact prefix. All pictures were exact and no fallback occurred.
The 100% reverse is still history-dependent (0.108–1.429 s). The extra
locked GPU work was about 13 minutes, including the trace, full replay,
short replay and pixel comparison. No further timing runs were started.
[Short receipt](../../codebase/output/splotch-size-scope-cache/slot-short/matrix.json).


The final Node suite passed (1,952 passed, one skipped). The Python
suite passed in the first round (5,592 passed, 129 skipped and the
existing non-strict XPASS); the follow-up only changed the JavaScript
cache policy. Scratch output started and ended at 15.7 GB.

## December 12, 2026 — Detail review build (MacBook Neo)

| Action | Observation | Revision and conditions |
| --- | --- | --- |
| Texture drag | First changed picture at Fit / 74 / 100 / 124.1% in 20 / 117 / 109 / 110 ms. Final exact picture at 0 / 59 / 105 / 33 ms after release. | MacBook Neo A18 Pro, 8 GB, locked 1408 × 794 Electron. Detail review change on `3ce94b75`, DSC05622.ARW, heavy Clean Grain/HSL/local/Film drag recipe, scopes folded. |
| Clarity drag | First in 14 / 77 / 83 / 67 ms. Final exact at 32 / 107 / 80 / 16 ms. | Same MacBook Neo run, one gesture per cell. Zero means already exact at release. |
| Masked Clarity drag | First in 18 / 70 / 87 / 71 ms. Final exact at 0 / 174 / 126 / 106 ms. | Same MacBook Neo run, active linear-gradient local. |
| Background Ready after Detail | 133–158 ms at Fit and 730–873 ms zoomed. The picture was already up by 174 ms in every zoomed cell. | Same MacBook Neo run. Includes separate scope/peak readback, not just picture presentation. |

[Drag ledger with scope and caveats](briefs/realtime-drag-ledger-2026-12-04.md#december-12--fixed-size-texture-and-clarity).

## December 12, 2026 — Combined Detail and Deep Clean build (MacBook Neo)

MacBook Neo A18 Pro, 8 GB, locked 1408 × 794 Electron. One replay per
action on the merge of `a7f4950e` and `8c3a5f74`, during the parallel
Python suite.

| Action | Observation | Conditions |
| --- | --- | --- |
| Deep Clean native GPU Export / Proof | 22.1 / 21.8 s from request to result. Both JPEGs matched `8c3a5f74` byte for byte. | P7310446.ORF, 4640 × 3472, Ultra HDR Q95, Lensfun off, Detail zero and 1000-nit target. |
| Deep Clean resized GPU Export / Proof | 11.4 / 11.7 s. The two JPEGs matched byte for byte and the finished HDR peak was 383.798 nits. | Same ORF, 1200 × 898 output, Texture +52, Clarity +64, HDR Peak Fit at 1000 nits. |
| Clarity drag at 100% zoom | First change in 121 ms and exact final picture in 83 ms from release. Background Ready took 782 ms. | DSC05622.ARW, heavy Grade stack and scopes folded. WebGPU at native resolution throughout. |

[Verification receipts](../../codebase/output/detail-sliders-app/MERGE-HANDOFF.md).
