# Unified multiscale Grade · Phase 1 · 2026-12-02

Research only. The standalone timings justify investigating these smaller work graphs.
The crop results do not qualify any candidate for shipping. The app was not changed.

## MacBook Neo WebGPU

Apple A18 Pro, Apple Metal 3 adapter, 8 GiB unified memory, 1408 × 794 point
Electron window. Five warm repeats per case, after one warmup for the tiled
case and two for the viewport cases. Time is wall time from command submission
to `queue.onSubmittedWorkDone()`. Peak is the sum of this graph's live GPU buffer
sizes and texture payload bytes, not the driver or whole-app footprint.

| Standalone workload | Median ms | Min–max ms | Peak bytes |
| --- | ---: | ---: | ---: |
| Clean Grain, 7968 × 5320 | 319.3 | 316.9–320.2 | 85,755,424 |
| Clean Grain, viewport | 12.4 | 11.9–13.8 | 174,184,480 |
| Global HSL, 4 px Feather | 3.3 | 2.7–3.5 | 64,283,648 |
| Global HSL, 16 px Feather | 3.4 | 2.8–4.4 | 64,283,648 |
| Global HSL, 48 px Feather | 3.4 | 2.6–4.2 | 59,618,048 |
| Detail, 3×3 Sharpen and 1.2% Clarity | 15.1 | 13.7–19.5 | 104,370,400 |
| Detail, 5×5 Sharpen and 1.2% Clarity | 14.6 | 13.2–15.9 | 104,370,400 |
| Detail, 5×5 Sharpen and 3% Clarity | 21.0 | 19.4–21.2 | 104,370,400 |
| Simplified Base + HSL + Detail, 48 px Feather and 1.2% Clarity | 13.6 | 13.4–14.6 | 155,692,000 |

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

The largest allocation is 166.1 MiB, below the 2 GiB GPU ceiling. The probe does
not measure whether an integrated app stays under 4.0 GB. The 5.24 s full
Clean Grain route, +137 ms incremental live HSL and 354 ms combined live Grade
are historical same-machine comparisons, not GPU kernel baselines.
Startup, command encoding, raw fit/development, pixel transfer and readback,
app work, transport and scheduling are excluded. No whole-wait speedup
is claimed. See the [original baselines](../performance-table.md).

## Offline crop decisions

- **Clean Grain** · Both variants cleared 11/11 fixed Canon spots and
  5/5 fixed Sony spots that rose above twice the local Off chroma grain
  (63 marked sites in all). This matches Current. The historical ±2 px
  check cleared Canon 7/8 versus Current 6/8 and Sony 7/7 for all versions.
  B did not improve those counts over A. Fixed Canon median residual was
  0.624× the local Off grain for both candidates versus 0.366× for Current.
  There were no new negative channels in the evaluated windows. Colour-only
  output held scene Y to float32 roundoff (max 4.77 × 10⁻⁷), not bit-for-bit.
  Dark flat Y grain RMS was 5.19× Current for Canon and 2.76× / 2.68× for
  Sony, at 1.51× and 1.08× the wavelength respectively. The target was
  within 15% RMS and 10% wavelength. Flame, red logo, stars, lighthouse
  light and foliage were close on peak and contrast checks. The dim red
  lettering changed substantially in microcontrast and is not qualified.
- **Global HSL** · 20 of 40 rows missed the proposed screen. The
  lifted, very noisy red lettering with Hue +55° was the largest
  difference (ΔE 2000 mean/p99 1.601/18.193, ΔE ITP 7.259/134.101).
  All five 48 px Feather rows passed (highest ΔE ITP p99 2.67).
  Narrow hue, Shift and Feather keep the visible edge agreement open.
- **Detail** · 45 of 54 rows passed, including all Texture-only and
  Clarity-only rows. The 3×3 Sharpen at the smooth Sony background had
  the largest departure (ΔE 2000 0.894/3.831, ΔE ITP 5.247/21.074).
  Retain the present Sharpen reference in any follow-up to isolate the
  Texture and Clarity gain.

Colour screens were proposed before measurement, not agreed shipping
tolerances: SDR ΔE 2000 mean ≤0.5 and p99 ≤2, HDR ΔE ITP mean ≤1 and
p99 ≤4. HDR metrics use a fixed 203-nit anchor and 1,000-nit shoulder.
The noisy lettering is displayed with a fixed +5 EV lift in every lane.

The overlap check compared independently padded windows of the same curated
viewport. All six offline cases had zero maximum scene-linear channel
difference. Packed GPU Grain agreed at all 128 sampled overlap pixels.
This samples tile consistency, not exhaustive seam or halo qualification.

The curated set contains the Canon and Sony marked scenes, red logo, stars,
lighthouse light, foliage, dark portrait and Sony lettering. The specific
`DSC09738.ARW` petal check is open. Foliage and lettering do not clear it.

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
