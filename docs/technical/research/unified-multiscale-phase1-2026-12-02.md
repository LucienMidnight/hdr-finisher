# Unified multiscale Grade · Phase 1 & Phase 1b · 2026-12-02

Research only. Phase 1b tuned all three offline prototypes after the initial Phase 1
crop screen, bringing **HSL to 40/40**, **Detail to 54/54**, and **Clean Grain
dark-flat brightness grain to within 0.2–4.5% of Current** while keeping standalone
Apple A18 Pro GPU times in the ~3.5–8.5 ms (124% viewport) and 297 ms (42 MP Grain)
range. The shipping app was not changed.

## MacBook Neo WebGPU (Phase 1b tuned kernels)

Apple A18 Pro, Apple Metal 3 adapter, 8 GiB unified memory, 1408 × 794 point
Electron window. Five warm repeats per case, after one warmup for the tiled
case and two for the viewport cases. Time is wall time from command submission
to `queue.onSubmittedWorkDone()`. Peak is the sum of this graph's live GPU buffer
sizes and texture payload bytes, not the driver or whole-app footprint.

| Standalone workload | Median ms | Min–max ms | Peak bytes |
| --- | ---: | ---: | ---: |
| Clean Grain, 7968 × 5320 | 297.4 | 294.3–298.4 | 85,755,424 |
| Clean Grain, viewport | 11.9 | 11.7–12.0 | 174,184,480 |
| Global HSL (`s=2` Fast Guided Filter), 0 px Feather | 4.0 | 4.0–4.0 | 87,093,248 |
| Global HSL (`s=2` Fast Guided Filter), 4 px Feather | 6.1 | 5.9–6.3 | 136,859,648 |
| Global HSL (`s=2` Fast Guided Filter), 16 px Feather | 4.7 | 4.6–5.0 | 113,531,648 |
| Global HSL (`s=2` Fast Guided Filter), 48 px Feather | 5.1 | 4.5–5.3 | 112,365,248 |
| Detail, shipping Sharpen (7-tap) and 1.2% Clarity | 3.9 | 3.8–4.3 | 77,281,636 |
| Detail, shipping Sharpen (7-tap) and 3% Clarity | 3.5 | 3.4–3.6 | 77,281,636 |
| Simplified Base + HSL + Detail, 48 px Feather and 1.2% Clarity | 8.5 | 8.4–8.7 | 181,350,436 |

Viewport work uses a 1920 × 1080 native proxy for 124% zoom, including a single
offscreen SDR draw. The 42.39 MP run streams 56 tile cores (1000 × 768,
80 px halo, 60.28 MP padded work) from a mirrored region of the verified
`DSC05622.ARW`. It writes one reusable output tile, not a full-size output.
The Detail graph includes whole-image Clarity filtering on a prepared 996 × 665
source plane. Combined uses simplified Base and that source plane, not a new
Tier-F map after Base and HSL. Grain uses approximate per-pixel gain and
directional colour repair, not the complete CPU noise-fit or colour algorithm.
The single-range HSL and Detail shaders are also workload prototypes, not GPU
pixel-equivalent ports of the offline candidates.

The largest allocation is 172.9 MiB, below the 2 GiB GPU ceiling. The probe does
not measure whether an integrated app stays under 4.0 GB. The 5.24 s full
Clean Grain route, +137 ms incremental live HSL and 354 ms combined live Grade
are historical same-machine comparisons, not GPU kernel baselines.
Startup, command encoding, raw fit/development, pixel transfer and readback,
app work, transport and scheduling are excluded. No whole-wait speedup
is claimed. See the [original baselines](../performance-table.md).

## Offline crop decisions (Phase 1b)

- **Clean Grain** · Removing the erroneous per-channel non-negative clamp from
  the adaptive brightness delta and calibrating decimated band variance factors
  brought dark-flat brightness grain right onto Current: Canon flat Y RMS is
  **0.998× Current** (`0.000797` vs `0.000799`, wavelength `5.652` vs `5.673` px,
  down from 5.19× in Phase 1) and Sony grey Y RMS is **1.045× Current**
  (`0.000648` vs `0.000620`, wavelength `4.280` vs `4.140` px, down from 2.76×),
  both well inside the ±15% RMS / ±10% wavelength targets. Both variants cleared
  **11/11** fixed Canon spots and **5/5** fixed Sony spots (and **7/8** Canon
  peak spots vs Current's **6/8**; **7/7** Sony peak). Fixed Canon median colour
  residual improved from 0.624× to **0.454× (A) / 0.449× (B)** of Off grain
  (vs Current 0.358×); Variant B trimmed residual slightly over A without
  changing the cleared count. Zero new negative channels and zero scene-Y errors
  beyond float32 roundoff (`max 5.96 × 10⁻⁸`). Red `'T*'` lettering contrast and
  colour RMS matched Current (`5.10%` vs `5.00%`; `26.17%` vs `26.20%`).
- **Global HSL** · Switching to a Darktable-style `s = 2` `f32` Fast Guided
  Filter (`q = clamp(up(mean_a) · I_native + up(mean_b), 0, 1)`) cleared
  **40 of 40** recipes (up from 20/40). The worst case (noisy +5 EV red `'T*'`
  lettering, Grow +4 px) dropped from ΔE 2000 `1.601 / 18.193` (ΔE ITP
  `7.259 / 134.101`) to **ΔE 2000 `0.080 / 0.910`** (**ΔE ITP `0.301 / 3.822`**),
  with mean mask difference `0.0027` (`41.57%` vs `41.64%` coverage).
- **Detail** · Retaining exact shipping Sharpen alongside Pyramid Texture and
  Tier-F Clarity cleared **54 of 54** recipes (up from 45/54). The worst case
  across all 54 crops was smooth background Texture −50 at **ΔE 2000 `0.009 / 0.525`**
  (**ΔE ITP `0.023 / 0.343`**).

Colour screens were proposed before measurement, not agreed shipping
tolerances: SDR ΔE 2000 mean ≤0.5 and p99 ≤2, HDR ΔE ITP mean ≤1 and
p99 ≤4. HDR metrics use a fixed 203-nit anchor and 1,000-nit shoulder.
The noisy lettering is displayed with a fixed +5 EV lift in every lane.

The overlap check compared independently padded windows of the same curated
viewport. Clean Grain A, Clean Grain B and all three HSL checks had **0.0**
maximum difference. Detail combined had `1.61 × 10⁻⁵` maximum difference,
traced to OpenCV `cv2.boxFilter`'s float32 sliding-sum rounding in shipping
Sharpen's 3-box Gaussian (`1.22 × 10⁻⁴` on the raw blur). Packed GPU Grain
agreed at all 128 sampled overlap pixels (`0` mismatches).

The curated set contains the Canon and Sony marked scenes, red logo, stars,
lighthouse light, foliage, dark portrait and Sony lettering. The specific
`DSC09738.ARW` petal check remains open. Foliage and lettering do not clear it.

## Reproduce locally

From `codebase`. This overwrites the compact review output. The fixture is
derived from the verified RAW and belongs in scratch, not the repository.

```sh
fixture=$(mktemp /tmp/hdr-multiscale.XXXXXX)
export TMPDIR=/tmp PYTHONDONTWRITEBYTECODE=1
PYTHONPATH=backend .venv/bin/python -m tools.perf_prototypes.review --gpu-fixture "$fixture"
PYTHONPATH=backend .venv/bin/python -m tools.perf_prototypes.verify_overlap "$fixture"
HDR_FINISHER_ELECTRON_WINDOW_SIZE=1408x794 TMPDIR=/tmp .venv/bin/python tools/gpu-run-lock.py \
  --label unified-multiscale-phase1 -- node tests/run-in-electron.js tools/perf_prototypes/webgpu_probe.js "$fixture"
PYTHONPATH=backend .venv/bin/python -m tools.perf_prototypes.review_page
rm -f "$fixture"
```

Open `codebase/output/review-unified-multiscale/index.html` for all crops,
individual marked sites, ΔE and per-repeat timings.

Validation on the Neo: catalog check, Node suite (1,798 passed, 1 skipped),
Python suite (5,364 passed, 126 skipped, 1 xpass across both phases),
GPU readback and offline overlap checks. The review is 16.7 MB with
396 verified PNGs. No shipping sources or tests were changed.
