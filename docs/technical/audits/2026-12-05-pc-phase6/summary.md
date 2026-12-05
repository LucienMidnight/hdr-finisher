# Grade module audit

## PC baseline and checks

AMD Ryzen 5 7600, RTX 4070 Ti, 63.17 GiB RAM, 2560×1440 at 1×, mains
power and the shared GPU lock. The four configurations took 116.2 minutes
wall time (typical Fit 37.2, large Fit 49.6, large 100% 26.1 and noisy Fit
3.3). The audit used five samples and two warm-ups per repeated step.
The application code was unchanged from db495b73. The Fit receipts name
24fd7e23 (timing records only). The later receipts name 092253f7, which
changed only AGENTS.md while the audit was in progress.

The matrix captured 43 of 49 rows. Typical Fit and large Fit each recorded
17/20, with the same Tone cold Denoise probe timeout, an unhittable HSL
range handle and an unhittable Local brush seed. These are gaps, not slow
or passing measurements. At 100% all seven requested modules and the
baseline completed. Both Denoise methods completed on the noisy Canon.
See the [full triage and retests](../2026-12-05-pc-phase6-triage.md).
Targeted rechecks later completed all six missing Fit rows. Fresh Tone
cold ON settled in 2.12 s / 4.25 s (typical / large). The initial
Tone rechecks found an already resident preparation instead, as intended.
Both HSL range checks recorded five native drags with saved range movement.
Both Local rows verified the authored brush after the overlay was ready.
The historical matrix and focused release verdict are unchanged.

| Exposure drag with Film | First GPU frame, ON minus OFF | Current-frame feedback, ON minus OFF | Settle, ON minus OFF |
| --- | ---: | ---: | ---: |
| 24.2 MP Canon at Fit | +11.2 ms | +48.3 ms | 0 ms |
| 50.1 MP Sony at Fit | +10.5 ms | +81.4 ms | +1.8 ms |
| 50.1 MP Sony at 100% | +9.2 ms | −120.3 ms | +10.7 ms |

Both Fit Exposure and Contrast passed the Film target of at most 100 ms
added to the first GPU frame and settle. The 100% run's large baseline
spread (218.7%) means the negative feedback delta is not evidence of an
improvement. Film's own Grain Amount drag at 100% first drew in 98.6 ms,
returned a current frame at 301.6 ms and settled in 7.6 ms.

The [November 29 Windows handover](../2026-11-29-pc/handover-to-mac.md)
has no module-impact-v1 data. Its 100% Film result was 13.5–13.9 visible
pictures/s on the owner's stacked heavy grade, with Mist enabled. This
run measures action-to-frame and settle on the current isolated module
without Mist. The old cold 100% Clean Grain result was 0.70 s in its native
core replay and today's 50.1 MP Sony was 2.11 s in this audit. The recipe,
source/route and timing method differ, so neither is a paired regression
comparison. The same-machine comparison tool correctly refused the old
folder. This run is the first comparable PC module-audit baseline.

On the large Sony with lens correction, cold Micro Grain used the CPU
by design, not because of a GPU result rejection. It settled in 39.37 s
at Fit and 10.95 s at 100%. Fit Micro Grain Amount peaked at 6.195 GB
against the 6.0 GB app setting. The other audit peaks were 5.316 GB
(typical Fit), 5.507 GB (large 100%) and 4.637 GB (noisy Fit). Nothing in
these samples crossed 6.6 GB. The noisy Canon's GPU cold settles were
1.99 s for Clean Grain and 19.58 s for Micro Grain.

Both extra Film checks passed untouched. On the odd developed-Grain frame,
finished GPU/CPU agreement was 0.050 mean and 0.270 p99.9 ΔE ITP in HDR.
CPU and GPU each had exact within-renderer full Proof/export bytes. In
the Film Grain ceiling matrix, all six renderer/codec runs matched full
Proof and export. Reduced CPU JPEG XL decoded to 1009.607 nits, inside
the existing 1010-nit post-encoding limit. No full-size artifact exceeded
1000 nits. Mist and the old Lens Filter checks were removed with
standalone Bloom. There was no Mist control to review.

Times are medians in ms. Deltas are module ON minus OFF. Memory is the sampled app footprint peak in MB.
Drain time is recorded in the JSON and does not trigger a flag.

## DSC00636.ARW at 100%

DESKTOP-QEEPV6H, 2560x1440 at 1×, ac, app 0.9.4 (092253f7565e178870e8c9bca3320398a67e8af9).
Baseline spread 218.7% (start, middle, end). [Run JSON](module-impact-large-100.json)

| Module / lane | Probe | First feedback Δ ms (%) | Settle Δ ms (%) | Peak Δ MB | Flags |
| --- | --- | ---: | ---: | ---: | --- |
| baseline / hdr | No paired probes | — | — | — | — |
| tone / hdr | probe.denoise.toggle_on | -2.2 (-2.9%) | -2.2 (-2.9%) | 2.9 | noise |
| tone / hdr | probe.denoise.toggle_off | 0.3 (0.5%) | 0.4 (0.6%) | 18.6 | noise |
| denoise / hdr | probe.tone.exposure.drag | -17.1 (-6.9%) | 5.3 | 138.5 | noise |
| denoise / hdr | probe.tone.contrast.drag | 251.3 (296.7%) | -0.6 (-9.2%) | 120.3 | impact |
| film / hdr | probe.tone.exposure.drag | -120.3 (-31.4%) | 10.7 (261.0%) | 244.9 | noise |
| film / hdr | probe.tone.contrast.drag | 133.4 (61.2%) | 16.3 | 299.5 | impact |
| film / hdr | probe.denoise.toggle_on | 30.4 (42.4%) | 30.3 (42.2%) | 337.4 | impact, memory |
| film / hdr | probe.denoise.toggle_off | 24.3 (38.6%) | 24.2 (38.4%) | 367.0 | memory |
| detail / hdr | probe.tone.exposure.drag | -190.9 (-68.5%) | 1.1 (33.3%) | 163.9 | noise |
| detail / hdr | probe.tone.contrast.drag | 23.9 (32.9%) | 4.0 (117.6%) | 170.0 | noise |
| detail / hdr | probe.denoise.toggle_on | 15.4 (21.0%) | 15.3 (20.8%) | 188.1 | — |
| detail / hdr | probe.denoise.toggle_off | 29.8 (47.3%) | 29.8 (47.3%) | 187.5 | — |
| local / hdr | probe.tone.exposure.drag | 133.2 (28.9%) | -11.1 (-59.7%) | 48.5 | noise |
| local / hdr | probe.tone.contrast.drag | -39.0 (-12.8%) | 1.2 (19.0%) | 66.1 | noise |
| local / hdr | probe.denoise.toggle_on | -40.7 (-27.6%) | -40.8 (-27.6%) | -27.9 | — |
| local / hdr | probe.denoise.toggle_off | 5.9 (7.3%) | 5.9 (7.3%) | 57.8 | noise |
| retouch / hdr | probe.tone.exposure.drag | 0.0 (0.0%) | -2.6 (-46.4%) | 28.1 | noise |
| retouch / hdr | probe.tone.contrast.drag | -371.6 (-81.4%) | -13.2 (-79.0%) | 107.7 | — |
| retouch / hdr | probe.denoise.toggle_on | -5.4 (-6.6%) | -5.6 (-6.9%) | 101.2 | noise |
| retouch / hdr | probe.denoise.toggle_off | -2.7 (-4.0%) | -2.6 (-3.8%) | 4.9 | noise |
| geometry / hdr | probe.tone.exposure.drag | -127.7 (-38.3%) | 4.4 (73.3%) | 2.7 | noise |
| geometry / hdr | probe.tone.contrast.drag | 141.6 (58.6%) | 13.3 (255.8%) | -98.1 | impact |
| geometry / hdr | probe.denoise.toggle_on | 62.5 (70.5%) | 62.4 (70.2%) | -82.8 | impact |
| geometry / hdr | probe.denoise.toggle_off | 44.5 (60.0%) | 44.5 (59.9%) | -54.4 | impact |

### First presented frames

| Module / lane | Step | State | First frame ms | First feedback ms |
| --- | --- | --- | ---: | ---: |
| baseline / hdr | cold.denoise.toggle_on | on | 2481.8 | 2482.8 |
| baseline / hdr | probe.tone.exposure.drag | on | 59.3 | 84.6 |
| baseline / hdr | probe.tone.contrast.drag | on | 53.1 | 133.6 |
| baseline / hdr | probe.denoise.toggle_on | on | 75.1 | 78.6 |
| baseline / hdr | probe.denoise.toggle_off | on | 60.7 | 63.8 |
| tone / hdr | own.tone.hdr-exposure.drag | on | 51.5 | 95.5 |
| tone / hdr | own.tone.hdr-contrast.drag | on | 52.2 | 216.5 |
| tone / hdr | own.tone.eye | on | 161.2 | 161.9 |
| tone / hdr | probe.tone.exposure.drag | on | 63.0 | 243.1 |
| tone / hdr | probe.tone.contrast.drag | on | 50.1 | 174.1 |
| tone / hdr | probe.denoise.toggle_on | on | 68.5 | 72.6 |
| tone / hdr | probe.denoise.toggle_off | on | 59.6 | 63.6 |
| tone / hdr | probe.denoise.toggle_on | off | 73.6 | 74.8 |
| tone / hdr | probe.denoise.toggle_off | off | 59.3 | 63.3 |
| denoise / hdr | own.denoise.clean_grain.toggle_on | on | 71.6 | 75.6 |
| denoise / hdr | own.denoise.clean_grain.toggle_off | on | 62.2 | 63.8 |
| denoise / hdr | own.denoise.clean_grain.amount.drag | on | 153.4 | 490.9 |
| denoise / hdr | cold.denoise.clean_grain.toggle_on | on | 2108.1 | 2112.4 |
| denoise / hdr | own.denoise.micro_grain.toggle_off | on | 73.7 | 76.0 |
| denoise / hdr | probe.tone.exposure.drag | on | 71.5 | 229.7 |
| denoise / hdr | probe.tone.contrast.drag | on | 59.5 | 336.0 |
| denoise / hdr | probe.denoise.toggle_on | on | 66.2 | 70.5 |
| denoise / hdr | probe.denoise.toggle_off | on | 50.7 | 55.1 |
| denoise / hdr | probe.tone.exposure.drag | off | 63.8 | 246.8 |
| denoise / hdr | probe.tone.contrast.drag | off | 55.6 | 84.7 |
| film / hdr | own.film.film-print_contrast.drag | on | 72.4 | 108.9 |
| film / hdr | own.film.film-look-strength.drag | on | 70.5 | 92.3 |
| film / hdr | own.film.film-halation-amount.drag | on | 66.5 | 172.1 |
| film / hdr | own.film.film-grain-amount.drag | on | 98.6 | 301.6 |
| film / hdr | own.film.film-scan_sharpening.drag | on | 73.4 | 99.2 |
| film / hdr | own.film.eye | on | 157.2 | 157.9 |
| film / hdr | probe.tone.exposure.drag | on | 74.8 | 262.9 |
| film / hdr | probe.tone.contrast.drag | on | 94.9 | 351.5 |
| film / hdr | probe.denoise.toggle_on | on | 99.0 | 102.1 |
| film / hdr | probe.denoise.toggle_off | on | 83.5 | 87.2 |
| film / hdr | probe.tone.exposure.drag | off | 65.6 | 383.2 |
| film / hdr | probe.tone.contrast.drag | off | 58.6 | 218.1 |
| film / hdr | probe.denoise.toggle_on | off | 67.0 | 71.7 |
| film / hdr | probe.denoise.toggle_off | off | 59.2 | 62.9 |
| detail / hdr | own.detail.detail-clarity.drag | on | 61.9 | 334.8 |
| detail / hdr | own.detail.detail-sharpen.drag | on | 69.2 | 103.5 |
| detail / hdr | own.detail.detail-clarity-radius.drag | on | 101.9 | 449.4 |
| detail / hdr | own.detail.eye | on | 161.3 | 161.9 |
| detail / hdr | probe.tone.exposure.drag | on | 58.5 | 87.8 |
| detail / hdr | probe.tone.contrast.drag | on | 48.7 | 96.5 |
| detail / hdr | probe.denoise.toggle_on | on | 84.1 | 88.9 |
| detail / hdr | probe.denoise.toggle_off | on | 87.6 | 92.8 |
| detail / hdr | probe.tone.exposure.drag | off | 73.3 | 278.7 |
| detail / hdr | probe.tone.contrast.drag | off | 37.8 | 72.6 |
| detail / hdr | probe.denoise.toggle_on | off | 69.5 | 73.5 |
| detail / hdr | probe.denoise.toggle_off | off | 59.8 | 63.0 |
| local / hdr | own.local.[data-local-grade="exposure"].drag | on | 54.2 | 303.9 |
| local / hdr | own.local.eye | on | 151.3 | 151.9 |
| local / hdr | probe.tone.exposure.drag | on | 119.9 | 593.8 |
| local / hdr | probe.tone.contrast.drag | on | 81.4 | 266.4 |
| local / hdr | probe.denoise.toggle_on | on | 105.2 | 106.9 |
| local / hdr | probe.denoise.toggle_off | on | 84.5 | 86.6 |
| local / hdr | probe.tone.exposure.drag | off | 84.5 | 460.6 |
| local / hdr | probe.tone.contrast.drag | off | 76.7 | 305.4 |
| local / hdr | probe.denoise.toggle_on | off | 147.1 | 147.6 |
| local / hdr | probe.denoise.toggle_off | off | 77.5 | 80.7 |
| retouch / hdr | own.retouch.retouch-size.drag | on | 1686.7 | 1686.9 |
| retouch / hdr | own.retouch.eye | on | 1036.2 | 1036.3 |
| retouch / hdr | cold.denoise.toggle_on | on | 2327.0 | 2328.6 |
| retouch / hdr | cold.denoise.toggle_on | off | 2298.1 | 2299.5 |
| retouch / hdr | probe.tone.exposure.drag | on | 43.4 | 78.7 |
| retouch / hdr | probe.tone.contrast.drag | on | 43.8 | 84.7 |
| retouch / hdr | probe.denoise.toggle_on | on | 71.7 | 75.9 |
| retouch / hdr | probe.denoise.toggle_off | on | 63.7 | 65.2 |
| retouch / hdr | probe.tone.exposure.drag | off | 54.4 | 78.7 |
| retouch / hdr | probe.tone.contrast.drag | off | 125.5 | 456.3 |
| retouch / hdr | probe.denoise.toggle_on | off | 76.5 | 81.3 |
| retouch / hdr | probe.denoise.toggle_off | off | 63.7 | 67.9 |
| geometry / hdr | own.geometry.straighten.drag | on | 772.7 | 773.9 |
| geometry / hdr | probe.tone.exposure.drag | on | 127.3 | 205.4 |
| geometry / hdr | probe.tone.contrast.drag | on | 110.4 | 383.3 |
| geometry / hdr | probe.denoise.toggle_on | on | 150.3 | 151.2 |
| geometry / hdr | probe.denoise.toggle_off | on | 118.2 | 118.7 |
| geometry / hdr | probe.tone.exposure.drag | off | 78.0 | 333.1 |
| geometry / hdr | probe.tone.contrast.drag | off | 59.9 | 241.7 |
| geometry / hdr | probe.denoise.toggle_on | off | 83.7 | 88.7 |
| geometry / hdr | probe.denoise.toggle_off | off | 69.3 | 74.2 |

### Exceptions

- tone / cold.denoise.toggle_on / on — Preparation already resident before enable.
- tone / cold.denoise.toggle_on / off — Preparation already resident before enable.
- tone / probe.tone.exposure.drag / off — Self-reference: probe belongs to the bypassed module.
- tone / probe.tone.contrast.drag / off — Self-reference: probe belongs to the bypassed module.
- denoise / cold.denoise.micro_grain.toggle_on / on — slow (settle 10952.1 ms)
- denoise / probe.denoise.toggle_on / off — Self-reference: probe belongs to the bypassed module.
- denoise / probe.denoise.toggle_off / off — Self-reference: probe belongs to the bypassed module.
- film / cold.denoise.toggle_on / on — Preparation already resident before enable.
- film / cold.denoise.toggle_on / off — Preparation already resident before enable.
- detail / cold.denoise.toggle_on / on — Preparation already resident before enable.
- detail / cold.denoise.toggle_on / off — Preparation already resident before enable.
- local / cold.denoise.toggle_on / on — Preparation already resident before enable.
- local / cold.denoise.toggle_on / off — Preparation already resident before enable.
- geometry / cold.denoise.toggle_on / on — Preparation already resident before enable.
- geometry / cold.denoise.toggle_on / off — Preparation already resident before enable.

### Flags

- noise — tone / probe.denoise.toggle_on
- noise — tone / probe.denoise.toggle_off
- noise — denoise / probe.tone.exposure.drag
- impact — denoise / probe.tone.contrast.drag
- slow — denoise / cold.denoise.micro_grain.toggle_on / on
- noise — film / probe.tone.exposure.drag
- impact — film / probe.tone.contrast.drag
- impact — film / probe.denoise.toggle_on
- memory — film / probe.denoise.toggle_on
- memory — film / probe.denoise.toggle_off
- noise — detail / probe.tone.exposure.drag
- noise — detail / probe.tone.contrast.drag
- noise — local / probe.tone.exposure.drag
- noise — local / probe.tone.contrast.drag
- noise — local / probe.denoise.toggle_off
- noise — retouch / probe.tone.exposure.drag
- noise — retouch / probe.denoise.toggle_on
- noise — retouch / probe.denoise.toggle_off
- noise — geometry / probe.tone.exposure.drag
- impact — geometry / probe.tone.contrast.drag
- impact — geometry / probe.denoise.toggle_on
- impact — geometry / probe.denoise.toggle_off

## DSC00636.ARW at Fit

DESKTOP-QEEPV6H, 2560x1440 at 1×, ac, app 0.9.4 (24fd7e239e4a5df65b75035243994fd0db9f728e).
Baseline spread 50.2% (start, middle, end). [Run JSON](module-impact-large-fit.json)

| Module / lane | Probe | First feedback Δ ms (%) | Settle Δ ms (%) | Peak Δ MB | Flags |
| --- | --- | ---: | ---: | ---: | --- |
| baseline / hdr | No paired probes | — | — | — | — |
| raw.cleanup / hdr | probe.tone.exposure.drag | 1.3 (4.7%) | 0.0 | -21.6 | noise |
| raw.cleanup / hdr | probe.tone.contrast.drag | -0.1 (-0.4%) | 0.0 | -12.2 | noise |
| raw.cleanup / hdr | probe.denoise.toggle_on | 3.7 (7.3%) | 3.6 (7.1%) | 2.4 | noise |
| raw.cleanup / hdr | probe.denoise.toggle_off | 0.0 (0.0%) | 0.0 (0.0%) | 9.0 | noise |
| raw.lens / hdr / _DSC7970.ARW | probe.tone.exposure.drag | -8.5 (-22.0%) | 0.0 | 11.0 | noise |
| raw.lens / hdr / _DSC7970.ARW | probe.tone.contrast.drag | 0.0 (0.0%) | 0.0 | 18.7 | noise |
| raw.lens / hdr / _DSC7970.ARW | probe.denoise.toggle_on | 0.1 (0.2%) | 0.1 (0.2%) | 33.6 | noise |
| raw.lens / hdr / _DSC7970.ARW | probe.denoise.toggle_off | -5.6 (-14.4%) | -5.6 (-14.4%) | 43.5 | noise |
| raw.highlights / hdr / IMG_3129.CR2 | probe.tone.exposure.drag | -2.6 (-8.6%) | 0.0 | 38.5 | noise |
| raw.highlights / hdr / IMG_3129.CR2 | probe.tone.contrast.drag | -5.7 (-19.1%) | 0.0 | 51.9 | noise |
| raw.highlights / hdr / IMG_3129.CR2 | probe.denoise.toggle_on | -0.3 (-0.6%) | -0.2 (-0.4%) | 56.3 | noise |
| raw.highlights / hdr / IMG_3129.CR2 | probe.denoise.toggle_off | 6.2 (18.9%) | 6.3 (19.2%) | 77.2 | noise |
| denoise / hdr | probe.tone.exposure.drag | 5.6 (18.4%) | 1.9 | 34.9 | noise |
| denoise / hdr | probe.tone.contrast.drag | 0.9 (3.0%) | 0.0 | 54.2 | noise |
| tone / hdr | error | — | — | — | — |
| bands / hdr | probe.tone.exposure.drag | 9.2 (30.6%) | 0.0 | 9.7 | noise |
| bands / hdr | probe.tone.contrast.drag | -0.3 (-0.9%) | 0.0 | -20.7 | noise |
| bands / hdr | probe.denoise.toggle_on | -8.6 (-11.3%) | -8.5 (-11.1%) | 28.8 | noise |
| bands / hdr | probe.denoise.toggle_off | -20.8 (-37.0%) | -20.8 (-36.9%) | -2.1 | — |
| curves / hdr | probe.tone.exposure.drag | -1.4 (-3.9%) | 0.0 | -17.1 | noise |
| curves / hdr | probe.tone.contrast.drag | 2.2 (7.0%) | 0.0 | -7.0 | noise |
| curves / hdr | probe.denoise.toggle_on | 4.0 (6.7%) | 3.9 (6.6%) | -13.5 | noise |
| curves / hdr | probe.denoise.toggle_off | -3.7 (-9.0%) | -3.7 (-9.0%) | -0.9 | noise |
| highlight_compression / hdr | probe.tone.exposure.drag | 15.4 (51.2%) | 222.4 | -7.0 | impact |
| highlight_compression / hdr | probe.tone.contrast.drag | 23.6 (77.4%) | 340.6 | -58.9 | impact |
| highlight_compression / hdr | probe.denoise.toggle_on | -10.3 (-14.1%) | -10.4 (-14.2%) | -1.1 | noise |
| highlight_compression / hdr | probe.denoise.toggle_off | 0.5 (1.3%) | 0.6 (1.5%) | 14.1 | noise |
| color / hdr | probe.tone.exposure.drag | -7.2 (-19.3%) | 0.0 | 23.6 | noise |
| color / hdr | probe.tone.contrast.drag | 0.0 (0.0%) | 0.0 | -35.9 | noise |
| color / hdr | probe.denoise.toggle_on | 0.9 (1.5%) | 0.9 (1.5%) | -26.4 | noise |
| color / hdr | probe.denoise.toggle_off | 2.6 (4.9%) | 2.7 (5.0%) | -10.9 | noise |
| wheels / hdr | probe.tone.exposure.drag | -7.5 (-19.7%) | 0.0 | 56.0 | noise |
| wheels / hdr | probe.tone.contrast.drag | -1.4 (-4.0%) | 0.0 | 59.1 | noise |
| wheels / hdr | probe.denoise.toggle_on | 7.4 (11.9%) | 7.3 (11.7%) | -38.4 | noise |
| wheels / hdr | probe.denoise.toggle_off | 3.1 (5.8%) | 3.1 (5.8%) | 46.1 | noise |
| hsl / hdr | error | — | — | — | — |
| bw / hdr | probe.tone.exposure.drag | 0.8 (2.7%) | -1.4 (-100.0%) | 3.7 | noise |
| bw / hdr | probe.tone.contrast.drag | 17.5 (57.9%) | -1.4 (-100.0%) | 31.4 | — |
| bw / hdr | probe.denoise.toggle_on | -0.9 (-1.4%) | -0.9 (-1.4%) | 2.3 | noise |
| bw / hdr | probe.denoise.toggle_off | 0.0 (0.0%) | -0.1 (-0.2%) | 29.7 | noise |
| vignette / hdr | probe.tone.exposure.drag | -24.6 (-36.9%) | 0.0 | 12.0 | — |
| vignette / hdr | probe.tone.contrast.drag | -4.0 (-11.1%) | -2.0 (-100.0%) | -23.1 | noise |
| vignette / hdr | probe.denoise.toggle_on | 6.2 (10.0%) | 6.3 (10.1%) | -12.9 | noise |
| vignette / hdr | probe.denoise.toggle_off | 6.4 (14.4%) | 6.4 (14.4%) | -17.4 | noise |
| detail / hdr | probe.tone.exposure.drag | -0.6 (-1.7%) | 0.0 | -12.4 | noise |
| detail / hdr | probe.tone.contrast.drag | 3.5 (11.6%) | 0.0 | -15.7 | noise |
| detail / hdr | probe.denoise.toggle_on | 3.8 (6.8%) | 3.8 (6.8%) | 53.7 | noise |
| detail / hdr | probe.denoise.toggle_off | -1.3 (-3.0%) | -1.3 (-3.0%) | 29.5 | noise |
| film / hdr | probe.tone.exposure.drag | 81.4 (205.6%) | 1.8 | 16.6 | impact |
| film / hdr | probe.tone.contrast.drag | 46.4 (127.8%) | 1.8 | -34.4 | impact |
| film / hdr | probe.denoise.toggle_on | 0.7 (1.1%) | 0.6 (0.9%) | 84.4 | noise |
| film / hdr | probe.denoise.toggle_off | 12.7 (22.8%) | 12.6 (22.6%) | 51.4 | noise |
| local / hdr | error | — | — | — | — |
| retouch / hdr | probe.tone.exposure.drag | -1.8 (-5.6%) | 0.0 | -19.4 | noise |
| retouch / hdr | probe.tone.contrast.drag | -0.1 (-0.3%) | 0.0 | 18.3 | noise |
| retouch / hdr | probe.denoise.toggle_on | 0.8 (1.5%) | 0.9 (1.7%) | -5.7 | noise |
| retouch / hdr | probe.denoise.toggle_off | 5.8 (14.9%) | 5.8 (14.9%) | 10.4 | noise |
| geometry / hdr | probe.tone.exposure.drag | -0.0 (-0.0%) | 0.0 | -320.4 | noise |
| geometry / hdr | probe.tone.contrast.drag | 18.3 (62.9%) | 0.0 | -321.1 | — |
| geometry / hdr | probe.denoise.toggle_on | 5.2 (9.7%) | 5.1 (9.5%) | -195.5 | noise |
| geometry / hdr | probe.denoise.toggle_off | 25.4 (65.1%) | 25.4 (65.0%) | -195.7 | — |
| sdr_match / sdr | probe.tone.exposure.drag | 17.6 (58.5%) | -229.9 (-100.0%) | 41.3 | — |
| sdr_match / sdr | probe.tone.contrast.drag | 63.5 (189.6%) | -246.2 (-100.0%) | -1.8 | impact |
| sdr_match / sdr | probe.denoise.toggle_on | 3.7 (5.9%) | 3.7 (5.9%) | -6.8 | noise |
| sdr_match / sdr | probe.denoise.toggle_off | -6.2 (-11.1%) | -6.2 (-11.1%) | -18.0 | noise |

### First presented frames

| Module / lane | Step | State | First frame ms | First feedback ms |
| --- | --- | --- | ---: | ---: |
| baseline / hdr | cold.denoise.toggle_on | on | 3471.7 | 3477.6 |
| baseline / hdr | probe.tone.exposure.drag | on | 24.3 | 24.9 |
| baseline / hdr | probe.tone.contrast.drag | on | 23.1 | 24.2 |
| baseline / hdr | probe.denoise.toggle_on | on | 48.1 | 52.8 |
| baseline / hdr | probe.denoise.toggle_off | on | 31.3 | 32.8 |
| raw.cleanup / hdr | own.raw.cleanup.raw-speck-threshold.drag | on | 5593.3 | 5594.4 |
| raw.cleanup / hdr | own.raw.cleanup.specks.click | on | 5325.6 | 5325.7 |
| raw.cleanup / hdr | own.raw.cleanup.hot-pixels.click | on | 5347.7 | 5348.7 |
| raw.cleanup / hdr | cold.denoise.toggle_on | on | 3568.2 | 3572.8 |
| raw.cleanup / hdr | probe.tone.exposure.drag | on | 24.8 | 29.0 |
| raw.cleanup / hdr | probe.tone.contrast.drag | on | 22.9 | 24.1 |
| raw.cleanup / hdr | probe.denoise.toggle_on | on | 51.3 | 54.6 |
| raw.cleanup / hdr | probe.denoise.toggle_off | on | 31.0 | 33.3 |
| raw.cleanup / hdr | cold.denoise.toggle_on | off | 3573.8 | 3577.2 |
| raw.cleanup / hdr | probe.tone.exposure.drag | off | 24.3 | 27.7 |
| raw.cleanup / hdr | probe.tone.contrast.drag | off | 22.7 | 24.2 |
| raw.cleanup / hdr | probe.denoise.toggle_on | off | 48.8 | 50.9 |
| raw.cleanup / hdr | probe.denoise.toggle_off | off | 32.0 | 33.3 |
| raw.lens / hdr | own.raw.lens.distortion.click | on | 2103.0 | 2103.8 |
| raw.lens / hdr | own.raw.lens.mode-off.apply | on | 1300.2 | 1301.0 |
| raw.lens / hdr | cold.denoise.toggle_on | on | 3102.9 | 3104.9 |
| raw.lens / hdr | probe.tone.exposure.drag | on | 27.6 | 30.1 |
| raw.lens / hdr | probe.tone.contrast.drag | on | 25.9 | 30.1 |
| raw.lens / hdr | probe.denoise.toggle_on | on | 50.5 | 50.7 |
| raw.lens / hdr | probe.denoise.toggle_off | on | 32.4 | 33.2 |
| raw.lens / hdr | cold.denoise.toggle_on | off | 3023.5 | 3023.9 |
| raw.lens / hdr | probe.tone.exposure.drag | off | 29.2 | 38.6 |
| raw.lens / hdr | probe.tone.contrast.drag | off | 27.5 | 30.1 |
| raw.lens / hdr | probe.denoise.toggle_on | off | 48.8 | 50.6 |
| raw.lens / hdr | probe.denoise.toggle_off | off | 33.0 | 38.8 |
| raw.highlights / hdr | own.raw.highlights.raw-highlight-threshold.drag | on | 2307.8 | 2307.8 |
| raw.highlights / hdr | own.raw.highlights.eye | on | 1763.8 | 1763.9 |
| raw.highlights / hdr | cold.denoise.toggle_on | on | 2109.5 | 2111.5 |
| raw.highlights / hdr | probe.tone.exposure.drag | on | 23.8 | 27.5 |
| raw.highlights / hdr | probe.tone.contrast.drag | on | 23.6 | 24.2 |
| raw.highlights / hdr | probe.denoise.toggle_on | on | 49.2 | 52.7 |
| raw.highlights / hdr | probe.denoise.toggle_off | on | 33.5 | 39.0 |
| raw.highlights / hdr | cold.denoise.toggle_on | off | 1581.5 | 1583.9 |
| raw.highlights / hdr | probe.tone.exposure.drag | off | 24.7 | 30.1 |
| raw.highlights / hdr | probe.tone.contrast.drag | off | 25.5 | 29.9 |
| raw.highlights / hdr | probe.denoise.toggle_on | off | 47.3 | 53.0 |
| raw.highlights / hdr | probe.denoise.toggle_off | off | 31.6 | 32.8 |
| denoise / hdr | own.denoise.clean_grain.toggle_on | on | 63.7 | 67.5 |
| denoise / hdr | own.denoise.clean_grain.toggle_off | on | 35.6 | 38.6 |
| denoise / hdr | own.denoise.clean_grain.amount.drag | on | 64.1 | 261.1 |
| denoise / hdr | cold.denoise.clean_grain.toggle_on | on | 4290.3 | 4295.8 |
| denoise / hdr | own.denoise.micro_grain.toggle_off | on | 34.5 | 34.6 |
| denoise / hdr | probe.tone.exposure.drag | on | 32.3 | 36.0 |
| denoise / hdr | probe.tone.contrast.drag | on | 30.8 | 31.1 |
| denoise / hdr | probe.denoise.toggle_on | on | 51.3 | 53.5 |
| denoise / hdr | probe.denoise.toggle_off | on | 35.5 | 38.8 |
| denoise / hdr | probe.tone.exposure.drag | off | 30.2 | 30.4 |
| denoise / hdr | probe.tone.contrast.drag | off | 28.1 | 30.2 |
| tone / hdr | own.tone.hdr-exposure.drag | on | 23.6 | 44.6 |
| tone / hdr | own.tone.hdr-contrast.drag | on | 30.0 | 43.0 |
| tone / hdr | own.tone.eye | on | 26.6 | 32.4 |
| bands / hdr | own.bands.tone-equalizer-band-value.drag | on | 15.9 | 33.0 |
| bands / hdr | own.bands.eye | on | 22.3 | 26.5 |
| bands / hdr | cold.denoise.toggle_on | on | 4510.4 | 4512.0 |
| bands / hdr | probe.tone.exposure.drag | on | 29.7 | 39.3 |
| bands / hdr | probe.tone.contrast.drag | on | 29.0 | 33.1 |
| bands / hdr | probe.denoise.toggle_on | on | 62.0 | 67.7 |
| bands / hdr | probe.denoise.toggle_off | on | 35.3 | 35.4 |
| bands / hdr | probe.tone.exposure.drag | off | 27.2 | 30.1 |
| bands / hdr | probe.tone.contrast.drag | off | 25.6 | 33.4 |
| bands / hdr | probe.denoise.toggle_on | off | 70.7 | 76.3 |
| bands / hdr | probe.denoise.toggle_off | off | 50.2 | 56.2 |
| curves / hdr | own.curves.luma.drag | on | 16.3 | 23.2 |
| curves / hdr | own.curves.eye | on | 27.7 | 33.3 |
| curves / hdr | probe.tone.exposure.drag | on | 30.6 | 34.3 |
| curves / hdr | probe.tone.contrast.drag | on | 28.5 | 33.8 |
| curves / hdr | probe.denoise.toggle_on | on | 60.5 | 63.4 |
| curves / hdr | probe.denoise.toggle_off | on | 37.2 | 37.5 |
| curves / hdr | probe.tone.exposure.drag | off | 31.0 | 35.7 |
| curves / hdr | probe.tone.contrast.drag | off | 27.8 | 31.6 |
| curves / hdr | probe.denoise.toggle_on | off | 54.6 | 59.4 |
| curves / hdr | probe.denoise.toggle_off | off | 40.4 | 41.2 |
| highlight_compression / hdr | own.highlight_compression.hdr-compression-start.drag | on | 21.0 | 25.5 |
| highlight_compression / hdr | own.highlight_compression.hdr-compression-detail.drag | on | 24.6 | 30.2 |
| highlight_compression / hdr | own.highlight_compression.eye | on | 29.7 | 33.1 |
| highlight_compression / hdr | probe.tone.exposure.drag | on | 45.2 | 45.5 |
| highlight_compression / hdr | probe.tone.contrast.drag | on | 47.2 | 54.1 |
| highlight_compression / hdr | probe.denoise.toggle_on | on | 57.7 | 62.7 |
| highlight_compression / hdr | probe.denoise.toggle_off | on | 39.1 | 39.6 |
| highlight_compression / hdr | probe.tone.exposure.drag | off | 28.4 | 30.1 |
| highlight_compression / hdr | probe.tone.contrast.drag | off | 30.2 | 30.5 |
| highlight_compression / hdr | probe.denoise.toggle_on | off | 67.5 | 73.0 |
| highlight_compression / hdr | probe.denoise.toggle_off | off | 36.1 | 39.1 |
| color / hdr | own.color.hdr-saturation.drag | on | 41.8 | 54.0 |
| color / hdr | own.color.hdr-tint.drag | on | 31.6 | 48.2 |
| color / hdr | own.color.eye | on | 36.0 | 44.4 |
| color / hdr | probe.tone.exposure.drag | on | 28.4 | 30.2 |
| color / hdr | probe.tone.contrast.drag | on | 27.9 | 30.2 |
| color / hdr | probe.denoise.toggle_on | on | 60.0 | 62.0 |
| color / hdr | probe.denoise.toggle_off | on | 50.5 | 56.2 |
| color / hdr | probe.tone.exposure.drag | off | 29.0 | 37.4 |
| color / hdr | probe.tone.contrast.drag | off | 28.8 | 30.2 |
| color / hdr | probe.denoise.toggle_on | off | 58.1 | 61.1 |
| color / hdr | probe.denoise.toggle_off | off | 49.6 | 53.6 |
| wheels / hdr | own.wheels.shadows-puck.drag | on | 24.5 | 28.4 |
| wheels / hdr | own.wheels.eye | on | 33.6 | 39.7 |
| wheels / hdr | probe.tone.exposure.drag | on | 27.5 | 30.5 |
| wheels / hdr | probe.tone.contrast.drag | on | 28.9 | 33.3 |
| wheels / hdr | probe.denoise.toggle_on | on | 64.6 | 69.6 |
| wheels / hdr | probe.denoise.toggle_off | on | 52.0 | 56.7 |
| wheels / hdr | probe.tone.exposure.drag | off | 29.1 | 38.0 |
| wheels / hdr | probe.tone.contrast.drag | off | 29.1 | 34.7 |
| wheels / hdr | probe.denoise.toggle_on | off | 60.2 | 62.2 |
| wheels / hdr | probe.denoise.toggle_off | off | 52.5 | 53.6 |
| hsl / hdr | own.hsl.hsl-global-panel [data-hsl-key="saturation"].drag | on | 33.6 | 36.9 |
| bw / hdr | own.bw.bw-reds.drag | on | 39.4 | 46.7 |
| bw / hdr | own.bw.eye | on | 41.2 | 43.2 |
| bw / hdr | cold.denoise.toggle_on | on | 4573.0 | 4573.4 |
| bw / hdr | probe.tone.exposure.drag | on | 30.6 | 30.8 |
| bw / hdr | probe.tone.contrast.drag | on | 32.7 | 47.7 |
| bw / hdr | probe.denoise.toggle_on | on | 56.7 | 61.4 |
| bw / hdr | probe.denoise.toggle_off | on | 42.3 | 44.8 |
| bw / hdr | probe.tone.exposure.drag | off | 28.3 | 30.0 |
| bw / hdr | probe.tone.contrast.drag | off | 25.4 | 30.2 |
| bw / hdr | probe.denoise.toggle_on | off | 56.9 | 62.3 |
| bw / hdr | probe.denoise.toggle_off | off | 42.1 | 44.8 |
| vignette / hdr | own.vignette.[data-path="current.vignette.amount"].drag | on | 26.2 | 30.2 |
| vignette / hdr | own.vignette.eye | on | 26.5 | 31.5 |
| vignette / hdr | probe.tone.exposure.drag | on | 36.2 | 42.1 |
| vignette / hdr | probe.tone.contrast.drag | on | 31.9 | 32.1 |
| vignette / hdr | probe.denoise.toggle_on | on | 63.5 | 68.3 |
| vignette / hdr | probe.denoise.toggle_off | on | 50.5 | 50.9 |
| vignette / hdr | probe.tone.exposure.drag | off | 35.0 | 66.7 |
| vignette / hdr | probe.tone.contrast.drag | off | 31.1 | 36.1 |
| vignette / hdr | probe.denoise.toggle_on | off | 59.6 | 62.1 |
| vignette / hdr | probe.denoise.toggle_off | off | 40.8 | 44.5 |
| detail / hdr | own.detail.detail-clarity.drag | on | 49.1 | 108.6 |
| detail / hdr | own.detail.detail-sharpen.drag | on | 57.4 | 89.1 |
| detail / hdr | own.detail.detail-clarity-radius.drag | on | 166.8 | 396.2 |
| detail / hdr | own.detail.eye | on | 172.9 | 173.6 |
| detail / hdr | probe.tone.exposure.drag | on | 30.5 | 35.6 |
| detail / hdr | probe.tone.contrast.drag | on | 29.7 | 33.7 |
| detail / hdr | probe.denoise.toggle_on | on | 57.1 | 59.7 |
| detail / hdr | probe.denoise.toggle_off | on | 41.6 | 42.0 |
| detail / hdr | probe.tone.exposure.drag | off | 30.6 | 36.2 |
| detail / hdr | probe.tone.contrast.drag | off | 28.1 | 30.2 |
| detail / hdr | probe.denoise.toggle_on | off | 51.4 | 55.9 |
| detail / hdr | probe.denoise.toggle_off | off | 39.7 | 43.3 |
| film / hdr | own.film.film-print_contrast.drag | on | 113.4 | 388.0 |
| film / hdr | own.film.film-look-strength.drag | on | 29.8 | 30.3 |
| film / hdr | own.film.film-halation-amount.drag | on | 42.6 | 99.6 |
| film / hdr | own.film.film-grain-amount.drag | on | 46.6 | 114.5 |
| film / hdr | own.film.eye | on | 37.0 | 38.4 |
| film / hdr | probe.tone.exposure.drag | on | 41.6 | 121.0 |
| film / hdr | probe.tone.contrast.drag | on | 36.7 | 82.7 |
| film / hdr | probe.denoise.toggle_on | on | 60.6 | 65.5 |
| film / hdr | probe.denoise.toggle_off | on | 63.3 | 68.4 |
| film / hdr | probe.tone.exposure.drag | off | 31.1 | 39.6 |
| film / hdr | probe.tone.contrast.drag | off | 30.8 | 36.3 |
| film / hdr | probe.denoise.toggle_on | off | 63.8 | 64.8 |
| film / hdr | probe.denoise.toggle_off | off | 52.7 | 55.7 |
| retouch / hdr | own.retouch.retouch-size.drag | on | 1036.4 | 1040.8 |
| retouch / hdr | own.retouch.eye | on | 653.5 | 657.6 |
| retouch / hdr | cold.denoise.toggle_on | on | 4610.5 | 4614.9 |
| retouch / hdr | cold.denoise.toggle_on | off | 7147.4 | 7148.4 |
| retouch / hdr | probe.tone.exposure.drag | on | 28.4 | 30.2 |
| retouch / hdr | probe.tone.contrast.drag | on | 28.5 | 30.1 |
| retouch / hdr | probe.denoise.toggle_on | on | 51.9 | 54.3 |
| retouch / hdr | probe.denoise.toggle_off | on | 40.5 | 44.8 |
| retouch / hdr | probe.tone.exposure.drag | off | 25.6 | 32.0 |
| retouch / hdr | probe.tone.contrast.drag | off | 28.7 | 30.2 |
| retouch / hdr | probe.denoise.toggle_on | off | 51.9 | 53.5 |
| retouch / hdr | probe.denoise.toggle_off | off | 35.5 | 39.0 |
| geometry / hdr | own.geometry.straighten.drag | on | 722.4 | 722.8 |
| geometry / hdr | probe.tone.exposure.drag | on | 29.2 | 30.1 |
| geometry / hdr | probe.tone.contrast.drag | on | 39.8 | 47.4 |
| geometry / hdr | probe.denoise.toggle_on | on | 58.4 | 58.9 |
| geometry / hdr | probe.denoise.toggle_off | on | 64.0 | 64.4 |
| geometry / hdr | probe.tone.exposure.drag | off | 24.9 | 30.1 |
| geometry / hdr | probe.tone.contrast.drag | off | 25.6 | 29.1 |
| geometry / hdr | probe.denoise.toggle_on | off | 52.0 | 53.7 |
| geometry / hdr | probe.denoise.toggle_off | off | 38.5 | 39.0 |
| sdr_match / sdr | own.sdr_match.entire.click | on | 3349.6 | 3350.3 |
| sdr_match / sdr | cold.denoise.toggle_on | on | 165.5 | 165.9 |
| sdr_match / sdr | probe.tone.exposure.drag | on | 29.7 | 47.7 |
| sdr_match / sdr | probe.tone.contrast.drag | on | 41.5 | 97.0 |
| sdr_match / sdr | probe.denoise.toggle_on | on | 65.4 | 65.9 |
| sdr_match / sdr | probe.denoise.toggle_off | on | 45.4 | 49.5 |
| sdr_match / sdr | probe.tone.exposure.drag | off | 28.1 | 30.1 |
| sdr_match / sdr | probe.tone.contrast.drag | off | 31.0 | 33.5 |
| sdr_match / sdr | probe.denoise.toggle_on | off | 59.0 | 62.2 |
| sdr_match / sdr | probe.denoise.toggle_off | off | 54.9 | 55.7 |

### Exceptions

- baseline / cold.denoise.toggle_on / on — slow (settle 3477.7 ms)
- raw.cleanup / own.raw.cleanup.raw-speck-threshold.drag / on — slow (settle 5313.7 ms)
- raw.cleanup / own.raw.cleanup.specks.click / on — slow (settle 5325.8 ms)
- raw.cleanup / own.raw.cleanup.hot-pixels.click / on — slow (settle 5348.8 ms)
- raw.cleanup / cold.denoise.toggle_on / on — slow (settle 3572.8 ms)
- raw.cleanup / cold.denoise.toggle_on / off — slow (settle 3577.3 ms)
- raw.lens / own.raw.lens.distortion.click / on — slow (settle 2103.9 ms)
- raw.lens / own.raw.lens.mode-off.apply / on — slow (settle 1301.0 ms)
- raw.lens / cold.denoise.toggle_on / on — slow (settle 3104.9 ms)
- raw.lens / cold.denoise.toggle_on / off — slow (settle 3024.0 ms)
- raw.highlights / own.raw.highlights.raw-highlight-threshold.drag / on — slow (settle 1989.2 ms)
- raw.highlights / own.raw.highlights.eye / on — slow (settle 1764.0 ms)
- raw.highlights / cold.denoise.toggle_on / on — slow (settle 2111.5 ms)
- raw.highlights / cold.denoise.toggle_on / off — slow (settle 1584.0 ms)
- denoise — App memory ceiling exceeded (6000 MB) in own.denoise.micro_grain.amount.drag/on.
- denoise / cold.denoise.clean_grain.toggle_on / on — slow (settle 4295.9 ms)
- denoise / cold.denoise.micro_grain.toggle_on / on — slow (settle 39371.7 ms)
- denoise / probe.denoise.toggle_on / off — Self-reference: probe belongs to the bypassed module.
- denoise / probe.denoise.toggle_off / off — Self-reference: probe belongs to the bypassed module.
- tone — page.waitForFunction: Timeout 120000ms exceeded.
- tone / cold.denoise.toggle_on / on — Preparation already resident before enable.
- bands / cold.denoise.toggle_on / on — slow (settle 4512.0 ms)
- bands / cold.denoise.toggle_on / off — Preparation already resident before enable.
- curves / cold.denoise.toggle_on / on — Preparation already resident before enable.
- curves / cold.denoise.toggle_on / off — Preparation already resident before enable.
- highlight_compression / cold.denoise.toggle_on / on — Preparation already resident before enable.
- highlight_compression / cold.denoise.toggle_on / off — Preparation already resident before enable.
- color / cold.denoise.toggle_on / on — Preparation already resident before enable.
- color / cold.denoise.toggle_on / off — Preparation already resident before enable.
- wheels / cold.denoise.toggle_on / on — Preparation already resident before enable.
- wheels / cold.denoise.toggle_on / off — Preparation already resident before enable.
- hsl — own.hsl.range-with-selection.drag/on: Cannot hit the hsl-range control at its authored position.
- hsl / own.hsl.range-with-selection.drag / on — own.hsl.range-with-selection.drag/on: Cannot hit the hsl-range control at its authored position.
- bw / cold.denoise.toggle_on / on — slow (settle 4573.6 ms)
- bw / cold.denoise.toggle_on / off — Preparation already resident before enable.
- vignette / cold.denoise.toggle_on / on — Preparation already resident before enable.
- vignette / cold.denoise.toggle_on / off — Preparation already resident before enable.
- detail / cold.denoise.toggle_on / on — Preparation already resident before enable.
- detail / cold.denoise.toggle_on / off — Preparation already resident before enable.
- film / cold.denoise.toggle_on / on — Preparation already resident before enable.
- film / cold.denoise.toggle_on / off — Preparation already resident before enable.
- local — Local brush: gesture must hit the visible picture at Fit.
- retouch / cold.denoise.toggle_on / on — slow (settle 4614.9 ms)
- retouch / cold.denoise.toggle_on / off — slow (settle 7148.4 ms)
- geometry / cold.denoise.toggle_on / on — Preparation already resident before enable.
- geometry / cold.denoise.toggle_on / off — Preparation already resident before enable.
- sdr_match / own.sdr_match.entire.click / on — slow (settle 3350.4 ms)
- sdr_match / cold.denoise.toggle_on / off — Preparation already resident before enable.

### Flags

- slow — baseline / cold.denoise.toggle_on / on
- noise — raw.cleanup / probe.tone.exposure.drag
- noise — raw.cleanup / probe.tone.contrast.drag
- noise — raw.cleanup / probe.denoise.toggle_on
- noise — raw.cleanup / probe.denoise.toggle_off
- slow — raw.cleanup / own.raw.cleanup.raw-speck-threshold.drag / on
- slow — raw.cleanup / own.raw.cleanup.specks.click / on
- slow — raw.cleanup / own.raw.cleanup.hot-pixels.click / on
- slow — raw.cleanup / cold.denoise.toggle_on / on
- slow — raw.cleanup / cold.denoise.toggle_on / off
- noise — raw.lens / probe.tone.exposure.drag
- noise — raw.lens / probe.tone.contrast.drag
- noise — raw.lens / probe.denoise.toggle_on
- noise — raw.lens / probe.denoise.toggle_off
- slow — raw.lens / own.raw.lens.distortion.click / on
- slow — raw.lens / own.raw.lens.mode-off.apply / on
- slow — raw.lens / cold.denoise.toggle_on / on
- slow — raw.lens / cold.denoise.toggle_on / off
- noise — raw.highlights / probe.tone.exposure.drag
- noise — raw.highlights / probe.tone.contrast.drag
- noise — raw.highlights / probe.denoise.toggle_on
- noise — raw.highlights / probe.denoise.toggle_off
- slow — raw.highlights / own.raw.highlights.raw-highlight-threshold.drag / on
- slow — raw.highlights / own.raw.highlights.eye / on
- slow — raw.highlights / cold.denoise.toggle_on / on
- slow — raw.highlights / cold.denoise.toggle_on / off
- noise — denoise / probe.tone.exposure.drag
- noise — denoise / probe.tone.contrast.drag
- slow — denoise / cold.denoise.clean_grain.toggle_on / on
- slow — denoise / cold.denoise.micro_grain.toggle_on / on
- noise — bands / probe.tone.exposure.drag
- noise — bands / probe.tone.contrast.drag
- noise — bands / probe.denoise.toggle_on
- slow — bands / cold.denoise.toggle_on / on
- noise — curves / probe.tone.exposure.drag
- noise — curves / probe.tone.contrast.drag
- noise — curves / probe.denoise.toggle_on
- noise — curves / probe.denoise.toggle_off
- impact — highlight_compression / probe.tone.exposure.drag
- impact — highlight_compression / probe.tone.contrast.drag
- noise — highlight_compression / probe.denoise.toggle_on
- noise — highlight_compression / probe.denoise.toggle_off
- noise — color / probe.tone.exposure.drag
- noise — color / probe.tone.contrast.drag
- noise — color / probe.denoise.toggle_on
- noise — color / probe.denoise.toggle_off
- noise — wheels / probe.tone.exposure.drag
- noise — wheels / probe.tone.contrast.drag
- noise — wheels / probe.denoise.toggle_on
- noise — wheels / probe.denoise.toggle_off
- noise — bw / probe.tone.exposure.drag
- noise — bw / probe.denoise.toggle_on
- noise — bw / probe.denoise.toggle_off
- slow — bw / cold.denoise.toggle_on / on
- noise — vignette / probe.tone.contrast.drag
- noise — vignette / probe.denoise.toggle_on
- noise — vignette / probe.denoise.toggle_off
- noise — detail / probe.tone.exposure.drag
- noise — detail / probe.tone.contrast.drag
- noise — detail / probe.denoise.toggle_on
- noise — detail / probe.denoise.toggle_off
- impact — film / probe.tone.exposure.drag
- impact — film / probe.tone.contrast.drag
- noise — film / probe.denoise.toggle_on
- noise — film / probe.denoise.toggle_off
- noise — retouch / probe.tone.exposure.drag
- noise — retouch / probe.tone.contrast.drag
- noise — retouch / probe.denoise.toggle_on
- noise — retouch / probe.denoise.toggle_off
- slow — retouch / cold.denoise.toggle_on / on
- slow — retouch / cold.denoise.toggle_on / off
- noise — geometry / probe.tone.exposure.drag
- noise — geometry / probe.denoise.toggle_on
- impact — sdr_match / probe.tone.contrast.drag
- noise — sdr_match / probe.denoise.toggle_on
- noise — sdr_match / probe.denoise.toggle_off
- slow — sdr_match / own.sdr_match.entire.click / on

## IMG_0790.CR2 at Fit

DESKTOP-QEEPV6H, 2560x1440 at 1×, ac, app 0.9.4 (092253f7565e178870e8c9bca3320398a67e8af9).
Baseline spread 0.0% (not captured). [Run JSON](module-impact-noisy-fit.json)

| Module / lane | Probe | First feedback Δ ms (%) | Settle Δ ms (%) | Peak Δ MB | Flags |
| --- | --- | ---: | ---: | ---: | --- |
| denoise / hdr | probe.tone.exposure.drag | 48.4 (160.3%) | 0.0 | 25.4 | impact |
| denoise / hdr | probe.tone.contrast.drag | -2.1 (-5.4%) | 1.6 | 17.3 | noise |

### First presented frames

| Module / lane | Step | State | First frame ms | First feedback ms |
| --- | --- | --- | ---: | ---: |
| denoise / hdr | own.denoise.clean_grain.toggle_on | on | 62.4 | 68.2 |
| denoise / hdr | own.denoise.clean_grain.toggle_off | on | 45.6 | 50.4 |
| denoise / hdr | own.denoise.clean_grain.amount.drag | on | 127.4 | 478.9 |
| denoise / hdr | cold.denoise.clean_grain.toggle_on | on | 1990.5 | 1991.1 |
| denoise / hdr | own.denoise.micro_grain.toggle_on | on | 74.7 | 78.1 |
| denoise / hdr | own.denoise.micro_grain.toggle_off | on | 68.0 | 70.8 |
| denoise / hdr | own.denoise.micro_grain.amount.drag | on | 178.6 | 286.9 |
| denoise / hdr | cold.denoise.micro_grain.toggle_on | on | 19579.2 | 19579.7 |
| denoise / hdr | probe.tone.exposure.drag | on | 37.3 | 78.6 |
| denoise / hdr | probe.tone.contrast.drag | on | 33.8 | 36.5 |
| denoise / hdr | probe.denoise.toggle_on | on | 56.9 | 62.9 |
| denoise / hdr | probe.denoise.toggle_off | on | 40.4 | 44.7 |
| denoise / hdr | probe.tone.exposure.drag | off | 28.5 | 30.2 |
| denoise / hdr | probe.tone.contrast.drag | off | 31.4 | 38.6 |

### Exceptions

- denoise / cold.denoise.clean_grain.toggle_on / on — slow (settle 1991.2 ms)
- denoise / cold.denoise.micro_grain.toggle_on / on — slow (settle 19579.8 ms)
- denoise / probe.denoise.toggle_on / off — Self-reference: probe belongs to the bypassed module.
- denoise / probe.denoise.toggle_off / off — Self-reference: probe belongs to the bypassed module.

### Flags

- impact — denoise / probe.tone.exposure.drag
- noise — denoise / probe.tone.contrast.drag
- slow — denoise / cold.denoise.clean_grain.toggle_on / on
- slow — denoise / cold.denoise.micro_grain.toggle_on / on

## IMG_7723.CR3 at Fit

DESKTOP-QEEPV6H, 2560x1440 at 1×, ac, app 0.9.4 (24fd7e239e4a5df65b75035243994fd0db9f728e).
Baseline spread 28.9% (start, middle, end). [Run JSON](module-impact-typical-fit.json)

| Module / lane | Probe | First feedback Δ ms (%) | Settle Δ ms (%) | Peak Δ MB | Flags |
| --- | --- | ---: | ---: | ---: | --- |
| baseline / hdr | No paired probes | — | — | — | — |
| raw.cleanup / hdr | probe.tone.exposure.drag | 1.8 (5.5%) | 0.0 | -5.5 | noise |
| raw.cleanup / hdr | probe.tone.contrast.drag | 3.0 (12.3%) | 0.0 | -18.0 | noise |
| raw.cleanup / hdr | probe.denoise.toggle_on | 2.5 (4.6%) | 2.5 (4.6%) | -4.0 | noise |
| raw.cleanup / hdr | probe.denoise.toggle_off | -0.5 (-1.3%) | -0.5 (-1.3%) | -46.0 | noise |
| raw.lens / hdr / _DSC7970.ARW | probe.tone.exposure.drag | -3.9 (-11.5%) | 0.0 | 75.0 | noise |
| raw.lens / hdr / _DSC7970.ARW | probe.tone.contrast.drag | -0.3 (-1.2%) | 0.0 | 66.3 | noise |
| raw.lens / hdr / _DSC7970.ARW | probe.denoise.toggle_on | -0.4 (-0.7%) | -0.5 (-0.9%) | 35.8 | noise |
| raw.lens / hdr / _DSC7970.ARW | probe.denoise.toggle_off | -0.2 (-0.5%) | -0.2 (-0.5%) | 35.5 | noise |
| raw.highlights / hdr / IMG_3129.CR2 | probe.tone.exposure.drag | -34.4 (-53.3%) | 0.0 | 58.2 | — |
| raw.highlights / hdr / IMG_3129.CR2 | probe.tone.contrast.drag | 8.8 (38.1%) | 0.0 | 62.6 | noise |
| raw.highlights / hdr / IMG_3129.CR2 | probe.denoise.toggle_on | 11.1 (26.1%) | 11.1 (26.0%) | 123.2 | noise |
| raw.highlights / hdr / IMG_3129.CR2 | probe.denoise.toggle_off | -3.5 (-9.1%) | -3.4 (-8.9%) | 58.6 | noise |
| denoise / hdr | probe.tone.exposure.drag | 5.3 (21.4%) | 0.0 | 10.5 | noise |
| denoise / hdr | probe.tone.contrast.drag | 5.9 (24.4%) | 0.0 | 21.2 | noise |
| tone / hdr | error | — | — | — | — |
| bands / hdr | probe.tone.exposure.drag | 6.6 (27.4%) | 0.0 | 25.9 | noise |
| bands / hdr | probe.tone.contrast.drag | 2.6 (10.8%) | 0.0 | -27.9 | noise |
| bands / hdr | probe.denoise.toggle_on | 0.1 (0.2%) | 0.1 (0.2%) | 24.5 | noise |
| bands / hdr | probe.denoise.toggle_off | 0.2 (0.6%) | 0.2 (0.6%) | 13.5 | noise |
| curves / hdr | probe.tone.exposure.drag | 0.1 (0.4%) | 0.0 | 96.3 | noise |
| curves / hdr | probe.tone.contrast.drag | 9.4 (38.7%) | 0.0 | 17.0 | noise |
| curves / hdr | probe.denoise.toggle_on | 0.6 (1.1%) | 0.5 (0.9%) | 65.5 | noise |
| curves / hdr | probe.denoise.toggle_off | 0.4 (1.2%) | 0.3 (0.9%) | 2.0 | noise |
| highlight_compression / hdr | probe.tone.exposure.drag | 6.9 (27.7%) | 169.4 (13030.8%) | -1.5 | impact |
| highlight_compression / hdr | probe.tone.contrast.drag | 10.0 (41.5%) | 161.7 (12438.5%) | -17.1 | impact |
| highlight_compression / hdr | probe.denoise.toggle_on | 1.4 (2.6%) | 1.4 (2.6%) | -39.2 | noise |
| highlight_compression / hdr | probe.denoise.toggle_off | 2.3 (6.9%) | 2.3 (6.9%) | 6.6 | noise |
| color / hdr | probe.tone.exposure.drag | -0.1 (-0.4%) | 0.0 | -9.9 | noise |
| color / hdr | probe.tone.contrast.drag | 5.8 (24.0%) | 0.0 | 6.5 | noise |
| color / hdr | probe.denoise.toggle_on | 5.5 (10.8%) | 5.6 (11.0%) | 11.6 | noise |
| color / hdr | probe.denoise.toggle_off | -5.2 (-13.6%) | -5.2 (-13.6%) | 11.4 | noise |
| wheels / hdr | probe.tone.exposure.drag | 8.6 (35.5%) | 0.0 | -36.0 | noise |
| wheels / hdr | probe.tone.contrast.drag | 4.4 (18.1%) | 0.0 | -10.4 | noise |
| wheels / hdr | probe.denoise.toggle_on | -0.5 (-0.9%) | -0.6 (-1.1%) | 39.8 | noise |
| wheels / hdr | probe.denoise.toggle_off | -5.7 (-14.8%) | -5.6 (-14.5%) | 14.6 | noise |
| hsl / hdr | error | — | — | — | — |
| bw / hdr | probe.tone.exposure.drag | 8.8 (35.6%) | 0.0 | -23.5 | noise |
| bw / hdr | probe.tone.contrast.drag | 0.2 (0.8%) | 0.0 | -67.6 | noise |
| bw / hdr | probe.denoise.toggle_on | -0.8 (-1.5%) | -0.8 (-1.5%) | 3.8 | noise |
| bw / hdr | probe.denoise.toggle_off | -0.1 (-0.3%) | -0.2 (-0.6%) | -18.1 | noise |
| vignette / hdr | probe.tone.exposure.drag | 0.0 (0.0%) | 0.0 | 6.0 | noise |
| vignette / hdr | probe.tone.contrast.drag | -4.9 (-16.6%) | -1.2 (-100.0%) | 23.7 | noise |
| vignette / hdr | probe.denoise.toggle_on | -2.3 (-4.1%) | -2.3 (-4.1%) | 14.4 | noise |
| vignette / hdr | probe.denoise.toggle_off | 0.2 (0.5%) | 0.2 (0.5%) | -6.3 | noise |
| detail / hdr | probe.tone.exposure.drag | 47.8 (205.2%) | 0.0 | -14.6 | impact |
| detail / hdr | probe.tone.contrast.drag | 10.1 (41.9%) | 0.0 | -26.1 | noise |
| detail / hdr | probe.denoise.toggle_on | 3.8 (7.6%) | 3.7 (7.4%) | 63.0 | noise |
| detail / hdr | probe.denoise.toggle_off | 0.1 (0.3%) | 0.2 (0.5%) | 44.3 | noise |
| film / hdr | probe.tone.exposure.drag | 48.3 (198.8%) | 0.0 | -36.3 | impact |
| film / hdr | probe.tone.contrast.drag | 13.6 (55.1%) | 0.0 | -5.9 | noise |
| film / hdr | probe.denoise.toggle_on | 5.9 (11.0%) | 5.9 (11.0%) | 62.8 | noise |
| film / hdr | probe.denoise.toggle_off | -0.4 (-1.1%) | -0.4 (-1.1%) | 64.7 | noise |
| local / hdr | error | — | — | — | — |
| retouch / hdr | probe.tone.exposure.drag | 0.1 (0.4%) | 0.0 | -0.8 | noise |
| retouch / hdr | probe.tone.contrast.drag | 2.1 (9.5%) | 0.0 | 3.3 | noise |
| retouch / hdr | probe.denoise.toggle_on | 5.8 (13.5%) | 5.7 (13.3%) | -23.5 | noise |
| retouch / hdr | probe.denoise.toggle_off | 0.2 (0.6%) | 0.2 (0.6%) | -3.6 | noise |
| geometry / hdr | probe.tone.exposure.drag | 0.1 (0.4%) | 0.0 | -233.9 | noise |
| geometry / hdr | probe.tone.contrast.drag | 1.9 (8.6%) | 0.0 | -235.0 | noise |
| geometry / hdr | probe.denoise.toggle_on | -0.4 (-0.8%) | -0.3 (-0.6%) | -297.4 | noise |
| geometry / hdr | probe.denoise.toggle_off | -0.3 (-0.9%) | -0.3 (-0.9%) | -219.5 | noise |
| sdr_match / sdr | probe.tone.exposure.drag | 22.5 (93.8%) | -164.1 (-100.0%) | 44.4 | — |
| sdr_match / sdr | probe.tone.contrast.drag | 18.1 (74.8%) | -170.8 (-100.0%) | 45.3 | — |
| sdr_match / sdr | probe.denoise.toggle_on | -5.0 (-8.9%) | -4.9 (-8.8%) | -5.8 | noise |
| sdr_match / sdr | probe.denoise.toggle_off | -0.6 (-1.8%) | -0.6 (-1.8%) | 14.5 | noise |

### First presented frames

| Module / lane | Step | State | First frame ms | First feedback ms |
| --- | --- | --- | ---: | ---: |
| baseline / hdr | cold.denoise.toggle_on | on | 2487.2 | 2488.1 |
| baseline / hdr | probe.tone.exposure.drag | on | 30.7 | 32.2 |
| baseline / hdr | probe.tone.contrast.drag | on | 29.1 | 31.2 |
| baseline / hdr | probe.denoise.toggle_on | on | 55.7 | 62.5 |
| baseline / hdr | probe.denoise.toggle_off | on | 34.9 | 36.7 |
| raw.cleanup / hdr | own.raw.cleanup.raw-speck-threshold.drag | on | 2571.9 | 2572.8 |
| raw.cleanup / hdr | own.raw.cleanup.specks.click | on | 2271.5 | 2271.6 |
| raw.cleanup / hdr | own.raw.cleanup.hot-pixels.click | on | 2257.0 | 2258.1 |
| raw.cleanup / hdr | cold.denoise.toggle_on | on | 2263.1 | 2263.3 |
| raw.cleanup / hdr | probe.tone.exposure.drag | on | 30.3 | 34.4 |
| raw.cleanup / hdr | probe.tone.contrast.drag | on | 21.4 | 27.3 |
| raw.cleanup / hdr | probe.denoise.toggle_on | on | 56.1 | 56.6 |
| raw.cleanup / hdr | probe.denoise.toggle_off | on | 34.8 | 38.4 |
| raw.cleanup / hdr | cold.denoise.toggle_on | off | 2263.2 | 2263.5 |
| raw.cleanup / hdr | probe.tone.exposure.drag | off | 29.0 | 32.6 |
| raw.cleanup / hdr | probe.tone.contrast.drag | off | 23.0 | 24.3 |
| raw.cleanup / hdr | probe.denoise.toggle_on | off | 51.7 | 54.1 |
| raw.cleanup / hdr | probe.denoise.toggle_off | off | 34.0 | 38.9 |
| raw.lens / hdr | own.raw.lens.distortion.click | on | 2271.3 | 2272.0 |
| raw.lens / hdr | own.raw.lens.mode-off.apply | on | 1503.8 | 1504.6 |
| raw.lens / hdr | cold.denoise.toggle_on | on | 3310.0 | 3312.0 |
| raw.lens / hdr | probe.tone.exposure.drag | on | 28.9 | 30.1 |
| raw.lens / hdr | probe.tone.contrast.drag | on | 21.7 | 24.2 |
| raw.lens / hdr | probe.denoise.toggle_on | on | 54.1 | 55.7 |
| raw.lens / hdr | probe.denoise.toggle_off | on | 34.9 | 38.8 |
| raw.lens / hdr | cold.denoise.toggle_on | off | 3253.6 | 3257.7 |
| raw.lens / hdr | probe.tone.exposure.drag | off | 30.4 | 34.0 |
| raw.lens / hdr | probe.tone.contrast.drag | off | 21.7 | 24.5 |
| raw.lens / hdr | probe.denoise.toggle_on | off | 51.6 | 56.1 |
| raw.lens / hdr | probe.denoise.toggle_off | off | 35.4 | 39.0 |
| raw.highlights / hdr | own.raw.highlights.raw-highlight-threshold.drag | on | 2333.0 | 2333.0 |
| raw.highlights / hdr | own.raw.highlights.eye | on | 1744.8 | 1745.0 |
| raw.highlights / hdr | cold.denoise.toggle_on | on | 1988.6 | 1990.3 |
| raw.highlights / hdr | probe.tone.exposure.drag | on | 28.4 | 30.2 |
| raw.highlights / hdr | probe.tone.contrast.drag | on | 25.2 | 31.9 |
| raw.highlights / hdr | probe.denoise.toggle_on | on | 50.5 | 53.7 |
| raw.highlights / hdr | probe.denoise.toggle_off | on | 33.5 | 34.8 |
| raw.highlights / hdr | cold.denoise.toggle_on | off | 1966.4 | 1966.5 |
| raw.highlights / hdr | probe.tone.exposure.drag | off | 30.7 | 64.6 |
| raw.highlights / hdr | probe.tone.contrast.drag | off | 23.0 | 23.1 |
| raw.highlights / hdr | probe.denoise.toggle_on | off | 41.1 | 42.6 |
| raw.highlights / hdr | probe.denoise.toggle_off | off | 33.3 | 38.3 |
| denoise / hdr | own.denoise.clean_grain.toggle_on | on | 53.7 | 57.6 |
| denoise / hdr | own.denoise.clean_grain.toggle_off | on | 32.1 | 33.1 |
| denoise / hdr | own.denoise.clean_grain.amount.drag | on | 34.8 | 43.1 |
| denoise / hdr | cold.denoise.clean_grain.toggle_on | on | 2016.7 | 2017.0 |
| denoise / hdr | own.denoise.micro_grain.toggle_on | on | 40.3 | 45.4 |
| denoise / hdr | own.denoise.micro_grain.toggle_off | on | 30.2 | 33.3 |
| denoise / hdr | own.denoise.micro_grain.amount.drag | on | 68.0 | 70.8 |
| denoise / hdr | cold.denoise.micro_grain.toggle_on | on | 9942.4 | 9943.2 |
| denoise / hdr | probe.tone.exposure.drag | on | 28.2 | 30.1 |
| denoise / hdr | probe.tone.contrast.drag | on | 26.5 | 30.1 |
| denoise / hdr | probe.denoise.toggle_on | on | 46.8 | 48.1 |
| denoise / hdr | probe.denoise.toggle_off | on | 31.1 | 33.1 |
| denoise / hdr | probe.tone.exposure.drag | off | 24.5 | 24.8 |
| denoise / hdr | probe.tone.contrast.drag | off | 23.3 | 24.2 |
| tone / hdr | own.tone.hdr-exposure.drag | on | 25.7 | 43.0 |
| tone / hdr | own.tone.hdr-contrast.drag | on | 21.8 | 42.4 |
| tone / hdr | own.tone.eye | on | 17.3 | 25.1 |
| bands / hdr | own.bands.tone-equalizer-band-value.drag | on | 15.4 | 24.4 |
| bands / hdr | own.bands.eye | on | 20.4 | 21.6 |
| bands / hdr | cold.denoise.toggle_on | on | 2143.0 | 2147.9 |
| bands / hdr | probe.tone.exposure.drag | on | 24.1 | 30.7 |
| bands / hdr | probe.tone.contrast.drag | on | 21.9 | 26.6 |
| bands / hdr | probe.denoise.toggle_on | on | 49.2 | 54.8 |
| bands / hdr | probe.denoise.toggle_off | on | 32.2 | 33.2 |
| bands / hdr | probe.tone.exposure.drag | off | 23.4 | 24.1 |
| bands / hdr | probe.tone.contrast.drag | off | 23.1 | 24.0 |
| bands / hdr | probe.denoise.toggle_on | off | 50.7 | 54.7 |
| bands / hdr | probe.denoise.toggle_off | off | 31.3 | 33.0 |
| curves / hdr | own.curves.luma.drag | on | 17.4 | 18.1 |
| curves / hdr | own.curves.eye | on | 21.8 | 23.4 |
| curves / hdr | probe.tone.exposure.drag | on | 24.1 | 24.2 |
| curves / hdr | probe.tone.contrast.drag | on | 24.5 | 33.7 |
| curves / hdr | probe.denoise.toggle_on | on | 51.0 | 55.1 |
| curves / hdr | probe.denoise.toggle_off | on | 31.2 | 33.5 |
| curves / hdr | probe.tone.exposure.drag | off | 22.2 | 24.1 |
| curves / hdr | probe.tone.contrast.drag | off | 23.9 | 24.3 |
| curves / hdr | probe.denoise.toggle_on | off | 50.2 | 54.5 |
| curves / hdr | probe.denoise.toggle_off | off | 31.2 | 33.1 |
| highlight_compression / hdr | own.highlight_compression.hdr-compression-start.drag | on | 15.1 | 18.0 |
| highlight_compression / hdr | own.highlight_compression.hdr-compression-detail.drag | on | 23.2 | 24.9 |
| highlight_compression / hdr | own.highlight_compression.eye | on | 25.5 | 35.3 |
| highlight_compression / hdr | probe.tone.exposure.drag | on | 24.6 | 31.8 |
| highlight_compression / hdr | probe.tone.contrast.drag | on | 24.9 | 34.1 |
| highlight_compression / hdr | probe.denoise.toggle_on | on | 50.6 | 55.7 |
| highlight_compression / hdr | probe.denoise.toggle_off | on | 31.7 | 35.4 |
| highlight_compression / hdr | probe.tone.exposure.drag | off | 24.7 | 24.9 |
| highlight_compression / hdr | probe.tone.contrast.drag | off | 23.4 | 24.1 |
| highlight_compression / hdr | probe.denoise.toggle_on | off | 50.1 | 54.3 |
| highlight_compression / hdr | probe.denoise.toggle_off | off | 32.3 | 33.1 |
| color / hdr | own.color.hdr-saturation.drag | on | 21.8 | 42.6 |
| color / hdr | own.color.hdr-tint.drag | on | 23.4 | 45.1 |
| color / hdr | own.color.eye | on | 26.3 | 27.4 |
| color / hdr | probe.tone.exposure.drag | on | 23.5 | 24.2 |
| color / hdr | probe.tone.contrast.drag | on | 24.4 | 30.0 |
| color / hdr | probe.denoise.toggle_on | on | 50.5 | 56.2 |
| color / hdr | probe.denoise.toggle_off | on | 32.8 | 33.0 |
| color / hdr | probe.tone.exposure.drag | off | 23.5 | 24.3 |
| color / hdr | probe.tone.contrast.drag | off | 23.2 | 24.2 |
| color / hdr | probe.denoise.toggle_on | off | 49.3 | 50.7 |
| color / hdr | probe.denoise.toggle_off | off | 33.6 | 38.2 |
| wheels / hdr | own.wheels.shadows-puck.drag | on | 20.3 | 24.1 |
| wheels / hdr | own.wheels.eye | on | 22.1 | 28.4 |
| wheels / hdr | probe.tone.exposure.drag | on | 24.3 | 32.8 |
| wheels / hdr | probe.tone.contrast.drag | on | 23.8 | 28.7 |
| wheels / hdr | probe.denoise.toggle_on | on | 49.7 | 55.3 |
| wheels / hdr | probe.denoise.toggle_off | on | 32.9 | 32.9 |
| wheels / hdr | probe.tone.exposure.drag | off | 23.6 | 24.2 |
| wheels / hdr | probe.tone.contrast.drag | off | 24.2 | 24.3 |
| wheels / hdr | probe.denoise.toggle_on | off | 52.0 | 55.8 |
| wheels / hdr | probe.denoise.toggle_off | off | 33.5 | 38.6 |
| hsl / hdr | own.hsl.hsl-global-panel [data-hsl-key="saturation"].drag | on | 25.7 | 30.9 |
| bw / hdr | own.bw.bw-reds.drag | on | 15.0 | 18.1 |
| bw / hdr | own.bw.eye | on | 19.8 | 21.5 |
| bw / hdr | cold.denoise.toggle_on | on | 2268.4 | 2268.8 |
| bw / hdr | probe.tone.exposure.drag | on | 24.8 | 33.5 |
| bw / hdr | probe.tone.contrast.drag | on | 24.5 | 24.6 |
| bw / hdr | probe.denoise.toggle_on | on | 49.9 | 54.1 |
| bw / hdr | probe.denoise.toggle_off | on | 30.8 | 33.0 |
| bw / hdr | probe.tone.exposure.drag | off | 23.0 | 24.7 |
| bw / hdr | probe.tone.contrast.drag | off | 24.3 | 24.4 |
| bw / hdr | probe.denoise.toggle_on | off | 51.6 | 54.9 |
| bw / hdr | probe.denoise.toggle_off | off | 30.9 | 33.1 |
| vignette / hdr | own.vignette.[data-path="current.vignette.amount"].drag | on | 19.3 | 24.0 |
| vignette / hdr | own.vignette.eye | on | 21.2 | 35.6 |
| vignette / hdr | probe.tone.exposure.drag | on | 29.6 | 30.1 |
| vignette / hdr | probe.tone.contrast.drag | on | 24.6 | 24.7 |
| vignette / hdr | probe.denoise.toggle_on | on | 50.5 | 54.2 |
| vignette / hdr | probe.denoise.toggle_off | on | 34.3 | 39.2 |
| vignette / hdr | probe.tone.exposure.drag | off | 29.5 | 30.1 |
| vignette / hdr | probe.tone.contrast.drag | off | 25.0 | 29.6 |
| vignette / hdr | probe.denoise.toggle_on | off | 52.4 | 56.5 |
| vignette / hdr | probe.denoise.toggle_off | off | 33.7 | 39.0 |
| detail / hdr | own.detail.detail-clarity.drag | on | 23.0 | 30.1 |
| detail / hdr | own.detail.detail-sharpen.drag | on | 25.7 | 33.1 |
| detail / hdr | own.detail.detail-clarity-radius.drag | on | 51.8 | 394.1 |
| detail / hdr | own.detail.eye | on | 162.1 | 162.6 |
| detail / hdr | probe.tone.exposure.drag | on | 31.1 | 71.1 |
| detail / hdr | probe.tone.contrast.drag | on | 26.8 | 34.2 |
| detail / hdr | probe.denoise.toggle_on | on | 50.4 | 54.0 |
| detail / hdr | probe.denoise.toggle_off | on | 34.3 | 38.7 |
| detail / hdr | probe.tone.exposure.drag | off | 22.7 | 23.3 |
| detail / hdr | probe.tone.contrast.drag | off | 22.9 | 24.1 |
| detail / hdr | probe.denoise.toggle_on | off | 48.4 | 50.2 |
| detail / hdr | probe.denoise.toggle_off | off | 33.7 | 38.6 |
| film / hdr | own.film.film-print_contrast.drag | on | 41.6 | 90.7 |
| film / hdr | own.film.film-look-strength.drag | on | 25.5 | 31.1 |
| film / hdr | own.film.film-halation-amount.drag | on | 43.3 | 106.5 |
| film / hdr | own.film.film-grain-amount.drag | on | 40.1 | 96.7 |
| film / hdr | own.film.eye | on | 27.0 | 39.8 |
| film / hdr | probe.tone.exposure.drag | on | 33.9 | 72.6 |
| film / hdr | probe.tone.contrast.drag | on | 30.6 | 38.3 |
| film / hdr | probe.denoise.toggle_on | on | 56.0 | 59.6 |
| film / hdr | probe.denoise.toggle_off | on | 35.2 | 35.4 |
| film / hdr | probe.tone.exposure.drag | off | 22.7 | 24.3 |
| film / hdr | probe.tone.contrast.drag | off | 24.1 | 24.7 |
| film / hdr | probe.denoise.toggle_on | off | 51.0 | 53.7 |
| film / hdr | probe.denoise.toggle_off | off | 35.1 | 35.8 |
| retouch / hdr | own.retouch.retouch-size.drag | on | 730.6 | 734.2 |
| retouch / hdr | own.retouch.eye | on | 346.1 | 348.7 |
| retouch / hdr | cold.denoise.toggle_on | on | 2277.2 | 2280.6 |
| retouch / hdr | cold.denoise.toggle_on | off | 1915.9 | 1916.4 |
| retouch / hdr | probe.tone.exposure.drag | on | 19.5 | 24.2 |
| retouch / hdr | probe.tone.contrast.drag | on | 19.2 | 24.1 |
| retouch / hdr | probe.denoise.toggle_on | on | 42.5 | 48.7 |
| retouch / hdr | probe.denoise.toggle_off | on | 31.9 | 33.3 |
| retouch / hdr | probe.tone.exposure.drag | off | 19.0 | 24.1 |
| retouch / hdr | probe.tone.contrast.drag | off | 16.4 | 22.0 |
| retouch / hdr | probe.denoise.toggle_on | off | 39.6 | 42.9 |
| retouch / hdr | probe.denoise.toggle_off | off | 30.9 | 33.1 |
| geometry / hdr | own.geometry.straighten.drag | on | 704.9 | 705.2 |
| geometry / hdr | probe.tone.exposure.drag | on | 20.4 | 25.1 |
| geometry / hdr | probe.tone.contrast.drag | on | 20.0 | 23.9 |
| geometry / hdr | probe.denoise.toggle_on | on | 47.8 | 48.5 |
| geometry / hdr | probe.denoise.toggle_off | on | 30.5 | 33.1 |
| geometry / hdr | probe.tone.exposure.drag | off | 20.2 | 25.0 |
| geometry / hdr | probe.tone.contrast.drag | off | 16.5 | 22.0 |
| geometry / hdr | probe.denoise.toggle_on | off | 43.0 | 48.9 |
| geometry / hdr | probe.denoise.toggle_off | off | 30.8 | 33.4 |
| sdr_match / sdr | own.sdr_match.entire.click | on | 3066.4 | 3067.0 |
| sdr_match / sdr | cold.denoise.toggle_on | on | 154.2 | 154.4 |
| sdr_match / sdr | probe.tone.exposure.drag | on | 24.0 | 46.5 |
| sdr_match / sdr | probe.tone.contrast.drag | on | 26.0 | 42.3 |
| sdr_match / sdr | probe.denoise.toggle_on | on | 48.8 | 50.9 |
| sdr_match / sdr | probe.denoise.toggle_off | on | 30.6 | 33.3 |
| sdr_match / sdr | probe.tone.exposure.drag | off | 22.6 | 24.0 |
| sdr_match / sdr | probe.tone.contrast.drag | off | 21.3 | 24.2 |
| sdr_match / sdr | probe.denoise.toggle_on | off | 51.1 | 55.9 |
| sdr_match / sdr | probe.denoise.toggle_off | off | 31.5 | 33.9 |

### Exceptions

- baseline / cold.denoise.toggle_on / on — slow (settle 2488.2 ms)
- raw.cleanup / own.raw.cleanup.raw-speck-threshold.drag / on — slow (settle 2281.9 ms)
- raw.cleanup / own.raw.cleanup.specks.click / on — slow (settle 2271.6 ms)
- raw.cleanup / own.raw.cleanup.hot-pixels.click / on — slow (settle 2258.1 ms)
- raw.cleanup / cold.denoise.toggle_on / on — slow (settle 2263.3 ms)
- raw.cleanup / cold.denoise.toggle_on / off — slow (settle 2263.6 ms)
- raw.lens / own.raw.lens.distortion.click / on — slow (settle 2272.0 ms)
- raw.lens / own.raw.lens.mode-off.apply / on — slow (settle 1504.7 ms)
- raw.lens / cold.denoise.toggle_on / on — slow (settle 3312.1 ms)
- raw.lens / cold.denoise.toggle_on / off — slow (settle 3257.8 ms)
- raw.highlights / own.raw.highlights.raw-highlight-threshold.drag / on — slow (settle 1982.2 ms)
- raw.highlights / own.raw.highlights.eye / on — slow (settle 1745.0 ms)
- raw.highlights / cold.denoise.toggle_on / on — slow (settle 1990.3 ms)
- raw.highlights / cold.denoise.toggle_on / off — slow (settle 1966.6 ms)
- denoise / cold.denoise.clean_grain.toggle_on / on — slow (settle 2017.1 ms)
- denoise / cold.denoise.micro_grain.toggle_on / on — slow (settle 9943.3 ms)
- denoise / probe.denoise.toggle_on / off — Self-reference: probe belongs to the bypassed module.
- denoise / probe.denoise.toggle_off / off — Self-reference: probe belongs to the bypassed module.
- tone — page.waitForFunction: Timeout 120000ms exceeded.
- tone / cold.denoise.toggle_on / on — Preparation already resident before enable.
- bands / cold.denoise.toggle_on / on — slow (settle 2148.0 ms)
- bands / cold.denoise.toggle_on / off — Preparation already resident before enable.
- curves / cold.denoise.toggle_on / on — Preparation already resident before enable.
- curves / cold.denoise.toggle_on / off — Preparation already resident before enable.
- highlight_compression / cold.denoise.toggle_on / on — Preparation already resident before enable.
- highlight_compression / cold.denoise.toggle_on / off — Preparation already resident before enable.
- color / cold.denoise.toggle_on / on — Preparation already resident before enable.
- color / cold.denoise.toggle_on / off — Preparation already resident before enable.
- wheels / cold.denoise.toggle_on / on — Preparation already resident before enable.
- wheels / cold.denoise.toggle_on / off — Preparation already resident before enable.
- hsl — own.hsl.range-with-selection.drag/on: Cannot hit the hsl-range control at its authored position.
- hsl / own.hsl.range-with-selection.drag / on — own.hsl.range-with-selection.drag/on: Cannot hit the hsl-range control at its authored position.
- bw / cold.denoise.toggle_on / on — slow (settle 2268.9 ms)
- bw / cold.denoise.toggle_on / off — Preparation already resident before enable.
- vignette / cold.denoise.toggle_on / on — Preparation already resident before enable.
- vignette / cold.denoise.toggle_on / off — Preparation already resident before enable.
- detail / cold.denoise.toggle_on / on — Preparation already resident before enable.
- detail / cold.denoise.toggle_on / off — Preparation already resident before enable.
- film / cold.denoise.toggle_on / on — Preparation already resident before enable.
- film / cold.denoise.toggle_on / off — Preparation already resident before enable.
- local — Local brush: gesture must hit the visible picture at Fit.
- retouch / cold.denoise.toggle_on / on — slow (settle 2280.6 ms)
- retouch / cold.denoise.toggle_on / off — slow (settle 1916.5 ms)
- geometry / cold.denoise.toggle_on / on — Preparation already resident before enable.
- geometry / cold.denoise.toggle_on / off — Preparation already resident before enable.
- sdr_match / own.sdr_match.entire.click / on — slow (settle 3067.0 ms)
- sdr_match / cold.denoise.toggle_on / off — Preparation already resident before enable.

### Flags

- slow — baseline / cold.denoise.toggle_on / on
- noise — raw.cleanup / probe.tone.exposure.drag
- noise — raw.cleanup / probe.tone.contrast.drag
- noise — raw.cleanup / probe.denoise.toggle_on
- noise — raw.cleanup / probe.denoise.toggle_off
- slow — raw.cleanup / own.raw.cleanup.raw-speck-threshold.drag / on
- slow — raw.cleanup / own.raw.cleanup.specks.click / on
- slow — raw.cleanup / own.raw.cleanup.hot-pixels.click / on
- slow — raw.cleanup / cold.denoise.toggle_on / on
- slow — raw.cleanup / cold.denoise.toggle_on / off
- noise — raw.lens / probe.tone.exposure.drag
- noise — raw.lens / probe.tone.contrast.drag
- noise — raw.lens / probe.denoise.toggle_on
- noise — raw.lens / probe.denoise.toggle_off
- slow — raw.lens / own.raw.lens.distortion.click / on
- slow — raw.lens / own.raw.lens.mode-off.apply / on
- slow — raw.lens / cold.denoise.toggle_on / on
- slow — raw.lens / cold.denoise.toggle_on / off
- noise — raw.highlights / probe.tone.contrast.drag
- noise — raw.highlights / probe.denoise.toggle_on
- noise — raw.highlights / probe.denoise.toggle_off
- slow — raw.highlights / own.raw.highlights.raw-highlight-threshold.drag / on
- slow — raw.highlights / own.raw.highlights.eye / on
- slow — raw.highlights / cold.denoise.toggle_on / on
- slow — raw.highlights / cold.denoise.toggle_on / off
- noise — denoise / probe.tone.exposure.drag
- noise — denoise / probe.tone.contrast.drag
- slow — denoise / cold.denoise.clean_grain.toggle_on / on
- slow — denoise / cold.denoise.micro_grain.toggle_on / on
- noise — bands / probe.tone.exposure.drag
- noise — bands / probe.tone.contrast.drag
- noise — bands / probe.denoise.toggle_on
- noise — bands / probe.denoise.toggle_off
- slow — bands / cold.denoise.toggle_on / on
- noise — curves / probe.tone.exposure.drag
- noise — curves / probe.tone.contrast.drag
- noise — curves / probe.denoise.toggle_on
- noise — curves / probe.denoise.toggle_off
- impact — highlight_compression / probe.tone.exposure.drag
- impact — highlight_compression / probe.tone.contrast.drag
- noise — highlight_compression / probe.denoise.toggle_on
- noise — highlight_compression / probe.denoise.toggle_off
- noise — color / probe.tone.exposure.drag
- noise — color / probe.tone.contrast.drag
- noise — color / probe.denoise.toggle_on
- noise — color / probe.denoise.toggle_off
- noise — wheels / probe.tone.exposure.drag
- noise — wheels / probe.tone.contrast.drag
- noise — wheels / probe.denoise.toggle_on
- noise — wheels / probe.denoise.toggle_off
- noise — bw / probe.tone.exposure.drag
- noise — bw / probe.tone.contrast.drag
- noise — bw / probe.denoise.toggle_on
- noise — bw / probe.denoise.toggle_off
- slow — bw / cold.denoise.toggle_on / on
- noise — vignette / probe.tone.exposure.drag
- noise — vignette / probe.tone.contrast.drag
- noise — vignette / probe.denoise.toggle_on
- noise — vignette / probe.denoise.toggle_off
- impact — detail / probe.tone.exposure.drag
- noise — detail / probe.tone.contrast.drag
- noise — detail / probe.denoise.toggle_on
- noise — detail / probe.denoise.toggle_off
- impact — film / probe.tone.exposure.drag
- noise — film / probe.tone.contrast.drag
- noise — film / probe.denoise.toggle_on
- noise — film / probe.denoise.toggle_off
- noise — retouch / probe.tone.exposure.drag
- noise — retouch / probe.tone.contrast.drag
- noise — retouch / probe.denoise.toggle_on
- noise — retouch / probe.denoise.toggle_off
- slow — retouch / cold.denoise.toggle_on / on
- slow — retouch / cold.denoise.toggle_on / off
- noise — geometry / probe.tone.exposure.drag
- noise — geometry / probe.tone.contrast.drag
- noise — geometry / probe.denoise.toggle_on
- noise — geometry / probe.denoise.toggle_off
- noise — sdr_match / probe.denoise.toggle_on
- noise — sdr_match / probe.denoise.toggle_off
- slow — sdr_match / own.sdr_match.entire.click / on

## Code findings

No findings supplied.
