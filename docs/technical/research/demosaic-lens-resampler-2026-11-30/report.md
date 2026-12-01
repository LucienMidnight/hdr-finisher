# Demosaicing, Lens Correction Resampling, and Grid-Worm Artifacts — Research Report (November 30, 2026)

**Status:** **Complete (December 1, 2026).**
- **Phase 1 (shipped):** Keys `a = -0.75` + signed central 2×2 local min/max clamp + no-TCA RGB weight reuse (`M1-10`) across Grade CPU, Micro Grain CPU, Library CPU bands, and Library WebGPU (`f533115e`, MacBook Neo rebuild/baselines `44f23a49`).
- **Phase 1b (shipped):** Post-vignette, pre-TCA brightness + colour noise-floor fix across Grade WebGPU, CPU fallback, Library, Export, and Proof (`f7f94667`), visually verified by Steve at ISO 10,000.
- **Phase 2 (decided — keep Signed AHD):** Read-only 3-way Bayer demosaic trial (**Signed AHD vs. Signed RCD vs. Signed LMMSE**) completed on MacBook Neo; Steve approved **keeping Signed AHD as the default** (LMMSE ruled out; Signed RCD kept documented as a future speed/optional-mode note only).
- **Merged with MacBook Neo performance sprint** (`3f9cbce7`, including Steve's December 1 Grade pan-hold removal `9dcd5035`). Ready for Steve's combined in-app test before final MacBook Neo GPU/timing verification.
**Audit team:** Four parallel Codex `gpt-6.2-sol` (high) research audits synthesized by Gemini 4 Neon:
1. Demosaic codebase & prior internal research audit
2. Lens correction & grid-artifact root-cause audit
3. Demosaic–Lens–Denoise coupling & v1 constraints audit
4. Bundled toolchain, licensing, and industry/open-source demosaic benchmark audit

**Sprint reference:** `docs/technical/audits/2026-11-29-pc/handover-to-mac.md` (line 59: *"lens resampler and demosaic sprint"*).

---

## Executive Summary

1. **The square/grid worm pattern when Lens Correction is turned on is primarily a Lens Correction resampling defect, not just a demosaicing issue.**
   - Grade's Lensfun warp (`codebase/backend/hdr_finisher/lens_correction.c:65-102`) uses **2×2 bilinear interpolation**.
   - Under a smooth distortion warp, bilinear alternates between **100% noise variance / 100% sharpness** at whole-pixel intersections and **25% noise variance / 21% diagonal detail** at half-pixel intersections—a **4:1 variance (2:1 RMS) waffle grid**.
   - Signed AHD supplies directional micro-worms inside the whole-pixel cells, TCA can shift the grid slightly per color channel, and Grade's normal **Simple** and **Clean Grain** Denoise modes run *after* Lensfun and can accentuate the louder cells against the blurred bands.
2. **Fastest, highest-ROI v1 improvement (Phase 1):** Replace bilinear in Lensfun (`lens_correction.c` + matching Library GPU/CPU warp paths) with a **locally clamped 4×4 bicubic resampler**—trialling **Keys `a = -0.75`** (already used by HDR Finisher's DNG `WarpRectilinear`) against **Catmull–Rom `a = -0.5`** (darktable's default lens warp). Clamp to the **signed local 4×4 source min/max** (never `[0, 1]`) to preserve below-black sensor noise and >1.0 HDR speculars while preventing ringing halos. This improves **both Bayer and Fujifilm X-Trans** immediately.
3. **Fujifilm X-Trans surprise win & remaining gap:** Full-size X-Trans RAWs are **already** running LibRaw's **3-pass Markesteijn** (even though `raw_import.py:721` passes `rawpy.DemosaicAlgorithm.AHD`, LibRaw `0.22.1` maps quality `3` on 6×6 CFA to 3-pass Markesteijn) plus Opposed Color highlight reconstruction. The real X-Trans gap is that LibRaw's path outputs **unsigned 16-bit RGB** (clipping below-black shadow noise) and skips pre-demosaic Bayer cleanup.
4. **Bayer demosaic direction (Phase 2, conditional on Phase 1 crops):**
   - **Do NOT make LMMSE the default.** Our November 17 signed RawTherapee LMMSE port (`docs/technical/research/denoise-v1-2026-11-16/lmmse-demosaic.md`) was **~5× slower** on the MacBook Neo (`7.11 s` Canon / `17.13 s` Sony vs `1.38 s` / `3.72 s` for AHD), default Denoise erased most of its clean-detail lead, flame-edge dark tails worsened (`0.129% → 0.513%`), and no GPU shader exists.
   - **Do NOT add Dual Demosaic (RCD+VNG4) for v1.** Two 42 MP float32 RGB buffers cost >1 GB extra RAM on an 8 GB MacBook Neo, and its flat-vs-edge contrast mask recreates the noisy-edge-against-smooth-flat seam Steve already rejected in Denoise Round 4 (`docs/product/modules/denoise.md:293`).
   - **Best candidate if Bayer demosaic still needs an upgrade after Phase 1:** a **signed C + WGSL port of RCD (Ratio Corrected Demosaicing)**—darktable's current Bayer default, GPLv3-compatible, GPU-friendly (upstream OpenCL exists), and stronger on fine diagonals/stars than AHD—with a safe near-zero fallback for signed shadows and joint testing with Denoise.

---

## 1. Root Cause of the Square/Grid Worm Artifacts

### 1.1 Bilinear Phase Modulation in `lens_correction.c`
- Grade computes **exact per-pixel float32 XY coordinates** from Lensfun (64-row strips with whole-frame Y-seed replay, no sparse coordinate grid; `lens_correction.py:17,226,274`, `lens_correction.c:41`). Distortion and TCA are **already combined into one single image gather per channel** (`raw_import.py:1502`, `lens_correction.c:65`).
- However, the pixel lookup at `lens_correction.c:90,102` is **bilinear**:
  - For fractional position `(f_x, f_y)`, independent white-noise variance scales by `((1 - f_x)^2 + f_x^2) * ((1 - f_y)^2 + f_y^2)`:
    - Whole/whole `(0, 0)`: **100% variance** (1.0× RMS)
    - Half/whole `(0.5, 0)`: **50% variance** (0.71× RMS)
    - Half/half `(0.5, 0.5)`: **25% variance** (0.50× RMS)
  - 1D squared frequency response is `1 - 4 f (1 - f) sin²(ω / 2)`: low frequencies barely move (mean brightness stays flat), while high-frequency grain and fine detail collapse in half-pixel bands.
- **In-memory reproduction with the shipping C sampler:** Running `lens_correction.c` on a `2000 × 2000` white-noise image with a smooth 2% scale change (no Lensfun, no AHD, no strips/tiles) measured variances of **0.961, 0.490, and 0.245** at whole/whole, half/whole, and half/half phases, and checkerboard RMS of **1.0, 0.0, 0.0**. Near a 2% distortion gradient, horizontal and vertical blur bands cross roughly every ~50 pixels, forming visible square/rectangular cells.

### 1.2 Interaction with AHD, TCA, and Denoise
- **AHD supplies directional texture inside the cells:** Signed Bayer AHD (`signed_ahd.c:47,90,130`) chooses between horizontal and vertical candidates via Lab homogeneity, raising 1-pixel noise correlation from `0.004` on raw Bayer to `0.26` (luma) and `0.63` (chroma) (`grain-size-and-colour.md:35`). Half-pixel X shifts attenuate narrow vertical strokes; half-pixel Y shifts attenuate horizontal strokes; whole-pixel cells keep both at full contrast.
- **TCA can tint the grid:** Per-channel R/G/B coordinates land at slightly different fractional phases, causing subtle channel phase beats (`lens_correction.c:71`). Vignetting alone is a pointwise gain (`raw_import.py:1677`) and does not mix neighbors, though it makes shadow texture and corner noise louder (`variance × g²`).
- **Simple & Clean Grain Denoise run *after* Lensfun:**
  - Normal Grade pipeline: `RAW cleanup → Opposed → Signed AHD → WB/ACEScg → Edge Colour → Lensfun (vignette + bilinear warp) → Denoise (Simple / Clean Grain) → Detail/Sharpen` (`raw_import.py:491`, `denoise_measurement.py:309`).
  - Simple (`standard`) fits a position-blind scene noise law `cY² + aY + b` (`denoise_adaptive.py:99,244`) and applies Wiener-like wavelet retention. It scrubs softer half-pixel bands harder while preserving louder whole-pixel squares and coherent AHD worms as apparent detail.
  - Clean Grain averages retention gains across a radius-18 box (`denoise_grain.py:54,178`), which smooths gain transitions but does **not** remove a phase modulation already baked into the wavelet coefficients; its color-splotch pass can skip repeated/edge-like patches while cleaning quieter surroundings. Downstream Sharpen further reveals surviving structure.
- **Exact Micro Grain reverses the order:** It filters Bayer → demosaics → runs late RGB denoise → applies Lensfun **last** (`denoise_micro_grain.py:459,571`). Thus Lensfun modifies residual noise after Micro Grain, rather than corrupting Micro Grain's noise fit.
- **Separate Library-only grid risk:** Library GPU RAW (`library_gpu_raw.py:399`, `library-gpu-raw.js:376,458,569`) and the bounded `.arw` CPU band path (`library_cpu_bands.py:135`) interpolate a **coarse ~16-pixel Lensfun coordinate grid** plus bilinear image sampling. That is separate from Grade's per-pixel map and must be checked independently if a ~16 px pattern appears only in Library.

### 1.3 Resampler Kernel Comparison (Interior Pixels, In-Memory Measurement)
Diagonal detail tested at `0.35 cycles/pixel` on each axis (whole/whole → half/half phase). Step overshoot is % of step height before local clamping.

| Kernel | 2D White-Noise Variance (min–max) | Variance Ratio (max/min) | Diagonal Detail (whole → half) | Worst Step Overshoot (unclamped) | Taps / ch | Notes |
|---|---:|---:|---:|---:|---:|---|
| **Bilinear (current)** | 25–100% | **4.0×** | 100% → 21% | 0.0% | 4 | Severe waffle grid; heavy half-phase blur |
| **Catmull–Rom (`a = −0.5`)** | 41–100% | **2.4×** | 100% → 40% | 7.4% | 16 | **darktable default** lens warp; gentler overshoot |
| **Keys (`a = −0.75`)** | 52–100% | **1.9×** | 100% → 52% | 11.1% | 16 | **HDRF DNG `WarpRectilinear`** kernel; trial #1 |
| **Lanczos-2 (normalized)** | 41–100% | **2.4×** | 100% → 40% | 8.5% | 16 | Similar half-phase to Catmull–Rom, more overshoot |
| **Lanczos-3 (normalized)** | 62–100% | **1.6×** | 100% → 74% | 11.8% *(14.8% impulse)* | 36 | Sharpest, but 36 taps + strong HDR impulse ringing |
| **Mitchell–Netravali (`B=C=1/3`)** | 33–63% | **1.9×** | 68% → 31% | 3.6% | 16 | Low ringing, but softens even integer-phase pixels |

- **Critical HDR clamping rule:** Clamp the resampled pixel to the **signed local 4×4 source min/max** (compare full 4×4 vs central 2×2/3×3 clamp on bright LEDs/stars), **never** `[0, 1]` or zero. This preserves negative ACEScg values and HDR highlights > 1.0 while preventing new local extremes/ringing halos (consistent with HDR Finisher's local Lanczos clamp in `loader.py:276` and `preview.py:200`).
- **Speed baseline (MacBook Neo):** Shipping bilinear Lensfun took **0.127 s at 18 MP** and **0.262 s at 42.4 MP** in isolated runs (`performance-table.md:2178,2216`). Keep the native strip loop, reuse X/Y cubic weights across RGB when TCA is off (also addresses audit finding `M1-10`), and avoid full-frame gather temporaries (42 MP RGB input + output is already ~1.0 GB).

---

## 2. Current Demosaic Inventory & Prior Internal Research

### 2.1 Every Demosaic Path in HDR Finisher
| Route | Algorithm & Implementation | Key Details / Limits |
|---|---|---|
| **Bayer CPU (Grade & Library fallback)** | **Signed AHD** in compiled native C shared lib (`signed_ahd.c`, `signed_raw.py`, `raw_import.py:721`) | Preserves negative below-black values, caps upper transport at 65,535, 8-row strip halos. Neo: **1.66 s (18 MP) / 3.41 s (42 MP)** out of `3.30 / 6.43 s` total RAW dev (`performance-table.md:8610`). |
| **Bayer WebGPU (Library)** | **Signed AHD** in WGSL (`library-gpu-raw.js:253,918`) | Same algorithm, signed integer candidates + 65,536-entry Lab LUT with signed toe; qualified on finished pictures within perceptual tolerance. Historical PC p50: **266 ms** demosaic / **2.48 s** cold RAW dev. |
| **Bayer WebGPU / CPU (Grade Micro Grain)** | **Signed AHD** reusing Library WGSL passes (`library-gpu-raw.js:468`, `denoise_micro_grain.py:280,441`) | Separate regional re-development after Bayer filtering. Isolated viewport: **120/182 ms CPU vs 8.9/7.1 ms WebGPU** (`performance-table.md:3164`). Excludes X-Trans, DNG, Edge Colour, Retouch; falls back to CPU when Lensfun or non-neutral Geometry is active (slow: **23–55 s** on lens replays, `findings-M1.jsonl:9`). |
| **Fuji X-Trans (CPU only)** | **Unsigned Markesteijn 3-pass** via LibRaw `0.22.1` (`raw_import.py:721` passes `AHD=3`, which LibRaw dispatches to 3-pass Markesteijn on 6×6 CFA) | Full-size bridge runs Opposed Color highlight repair on 6×6 mosaic, skips Bayer hot-pixel/speck cleanup and Micro Grain, outputs unsigned 16-bit RGB (clips below-black noise). Warm Library CPU: **3.01–3.20 s**, `587.7 MB` private commitment. GPU X-Trans is V2. |
| **Mosaic DNG** | **CPU Signed AHD** (with mandatory opcodes) using LibRaw's prepared `color_matrix` (`raw_import.py:309,443`) | Mandatory `OpcodeList3` (`GainMap` + `WarpRectilinear` with Keys `a = -0.75`) runs before DNG color conversion; suppresses Auto Lensfun to prevent double correction. GPU accelerates opcodes/color tail, not demosaic. |

### 2.2 Lessons Already Proved by Prior Internal Research (`docs/technical/research/denoise-v1-2026-11-16/`)
- **Signed AHD vs Unsigned AHD (`signed-shadows.md`):** Fixed true-black lifted bias (`+.001409 → -.000011`), adopted for shadow fidelity, not a speck fix (`+4 EV` Canon dark islands rose `86 → 144` with unchanged Denoise).
- **Signed Bilinear, Custom Directional MMSE, Light CFA Smoothing (`demosaic-noise.md`):** Bilinear lost **17% MTF50** and **3.07 dB** on fine text. Custom MMSE gained `~0.56 dB` held-out SDR but added halos, color text fringes, fabric interference, and ringed pits. Light pre-demosaic CFA smoothing made dark tails *worse*.
- **Faithful RawTherapee LMMSE Port (`lmmse-demosaic.md`):**
  - Pre-Denoise clean text jumped `23.31 → 29.33 dB` and fabric `22.44 → 32.49 dB` with less false color; held-out `+0.25 dB SDR / +0.20 dB HDR`.
  - **Failed as a default:** scalar Neo dev took **7.11 s / 17.13 s** vs AHD **1.38 s / 3.72 s** (~5× slower); default Denoise erased much of the detail gain; flame-edge dark tails worsened (`0.129% → 0.513%`); Sony fine lettering worsened; no GPU shader.
- **Pre-demosaic Round 4 (`predemosaic-round4.md`, `denoise.md:293`):** Steve explicitly rejected strong flat-vs-edge splits because noisy edges looked jarring next to clean flats—directly relevant to Dual Demosaic (`RCD+VNG4`).

---

## 3. Environment, Licensing & Industry Comparison

### 3.1 Installed Packages & Native Build Toolchain
- **Python runtime:** `rawpy 0.27.1` (LibRaw `0.22.1`, **GPL2 and GPL3 packs OFF** on Mac/Win/Linux wheels — so `AMAZE` and LibRaw `LMMSE` raise `NotSupportedError`; Bayer `LINEAR`, `VNG`, `PPG`, `AHD`, `DCB`, `DHT`, `AAHD` work unsigned; X-Trans `PPG=2` is 1-pass Markesteijn and `AHD=3`/`DCB=4` are 3-pass Markesteijn, both unsigned), `lensfunpy 1.18.0` (Lensfun `0.3.4`), `opencv-python-headless 5.0.0.93` (note OpenCV's Lanczos is Lanczos-4, and stock Bayer demosaic rejects signed float/int16), `numpy 2.5.4`, `Pillow 11.3.0`, `pyvips 3.2.0`. No SciPy/Numba/Cython.
- **Native C shipping path:** `codebase/tools/build_signed_ahd.py` already compiles 4 native C shared libraries (signed AHD, lens correction, denoise filters, gain-map filtering) with MSVC on Windows and Clang/GCC on macOS/Linux, invoked by PyInstaller and release CI. Any new lens resampler or signed demosaicer slots cleanly into this exact C build path.
- **License compatibility:** HDR Finisher is **GPLv3** (`LICENSE`). Compatible with **darktable** (GPLv3), **RawTherapee** (GPLv3), **RCD** (GPLv3), **DCB** (BSD-3), and **LibRaw** (LGPL 2.1 option). Avoid LibRaw's deprecated GPL2-only pack (use maintained darktable/RawTherapee/RCD sources instead).

### 3.2 Industry & Open-Source Benchmark
| Editor | Bayer Default | High-ISO / Special Bayer | X-Trans | Lens Warp Kernel | Lens vs Denoise Order |
|---|---|---|---|---|---|
| **HDR Finisher** | Signed AHD (C + WGSL) | Signed AHD + pre-cleanup / exp. Micro Grain | Unsigned Markesteijn 3-pass (LibRaw) | **Bilinear** (DNG uses Keys `−0.75`) | Lens → Denoise *(Micro: Denoise → Lens)* |
| **darktable 5.6** | **RCD** (CPU + OpenCL) | **LMMSE**, AMaZE, Dual (`RCD+VNG4`) | Markesteijn 1-pass (default), 3-pass, FDC, Dual | **Catmull–Rom `−0.5`** *(Lanczos-3 is resize)* | **Denoise → Lens** (`iop_order.c`) |
| **RawTherapee** | **AMaZE** / RCD | **LMMSE**, IGV, Dual (`AMaZE/RCD+VNG4`) | **Markesteijn 3-pass**, 1-pass, `3-pass+fast` | **Bicubic `−0.85`** (interior) | **Denoise → Lens** (`simpleprocess.cc`) |
| **Lightroom / ACR** | Undisclosed (optional CNN Raw Details) | Joint AI Denoise (Bayer + X-Trans) | Undisclosed / Raw Details / AI Denoise | Undisclosed | Joint AI at RAW stage |
| **Capture One / DxO** | Undisclosed / DeepPRIME joint AI | DeepPRIME XD3 (joint demosaic+denoise+CA) | Undisclosed / DeepPRIME XD3 | Undisclosed | Joint AI at RAW stage |

---

## 4. Constraints Any Upgrade Must Respect (`AGENTS.md` & Module PRDs)

- **Minimum hardware:** MacBook Neo (6-core A18 Pro, 8 GB unified RAM, **4 GB whole-app planning ceiling**); Windows PC (16 GB, 6 GB ceiling). Every feature must work within the 4 GB Mac ceiling; avoid >1 GB dual full-frame RGB scratch.
- **Signed scene-linear ACEScg:** Preserve below-black negative values and above-white HDR headroom on all paths; never add an early `[0, 1]` clamp.
- **Exact HDR ceiling:** Finished pixels before encoding must never exceed the highlight compression target (0% allowance pre-encode; +1% decoded allowance).
- **Parity & test guards:**
  - `film-parity-limits.cjs` "lens" guards are **Film Look Lens Filter** (Pro-Mist), **not** Lensfun RAW correction—so Lensfun changes do not touch Film Look parity.
  - Lensfun/demosaic changes *do* affect `test_lens_correction.py`, `test_signed_raw_development.py`, `test_micro_grain_cpu_preview.py`, and Library-to-Grade parity (`p99.9 <= 3` in SDR ΔE2000 / HDR ΔE ITP). Update Library's GPU/CPU Lensfun warp in lockstep with Grade's `lens_correction.c`.
- **Speed rule:** Measure whole user-visible waits separately on PC and Mac (never compare PC vs Mac numbers directly).

---

## 5. Phased Execution Plan (Next Steps on PC)

### Phase 1 — Confirm Grid Mechanism & Upgrade Lens Correction Resampler *(Do First)*
1. **Diagnostic crop confirmation (before editing shipping code):**
   - Pick an affected RAW with a Lensfun profile (e.g., `_DSC7970.ARW` or Steve's named photo from `<photosRoot>/HDR Test Images`).
   - Capture native 100% crops (flat/midtone + fine edge + high-contrast highlight) across:
     - **Lens states:** Off, Vignetting only, Distortion only, Distortion + TCA.
     - **Denoise states:** Off, Simple, Clean Grain (colour pass off & on), Exact Micro Grain (Sharpen = 0).
   - Confirm visually whether the square grid tracks the bilinear fractional-phase crossings and measure how much residual worming remains once the bilinear warp is replaced.
2. **Prototype & compare locally clamped 4×4 bicubic kernels in `lens_correction.c`:**
   - Candidates: **Keys `a = −0.75`** (primary), **Catmull–Rom `a = −0.5`** (gentler comparison), and optionally **Mitchell–Netravali** (low-ringing reference).
   - Clamp each output channel to the **signed local 4×4 source min/max** (also test tighter central-neighbor clamp on bright LEDs/point lights).
   - Optimize no-TCA weight reuse across RGB (`M1-10`) so 4×4 bicubic stays fast on both PC and MacBook Neo.
   - Generate small side-by-side HTML review crops (under `codebase/output/review/lens-resampler/`) and measure whole Lens Apply wait + isolated Lensfun timing on PC.
3. **Once Steve approves the winning kernel:**
   - Ship it in `lens_correction.c` AND update Library's GPU/CPU Lensfun warp (`library-gpu-raw.js`, `library_cpu_bands.py`) so Library and Grade match.
   - Update `test_lens_correction.py` and run targeted fast tests + Library-to-Grade parity check.

### Phase 2 — Bayer Demosaic Trial (`Signed RCD` vs `Signed AHD`, With Denoise) *(After Phase 1 Visual Sign-Off)*
- Inspect Phase 1 crops (with the grid gone) on both clean low-ISO detail (text, fabric, diagonals, foliage) and high-ISO noisy shadows **with Simple and Clean Grain Denoise ON**.
- If Bayer demosaic detail or residual AHD worms still warrant improvement for v1:
  - Build a bounded **signed C prototype of RCD** (ported from GPLv3 darktable/RCD reference, preserving negative values with a safe near-zero ratio fallback—no zero floor).
  - Benchmark head-to-head against signed AHD on the `denoise_eval` corpus **both before and after Simple & Clean Grain Denoise** (checking low-ISO sharpness/diagonals/false color, high-ISO dark tails/clumps/worms, and CPU runtime/memory).
  - Only commit to shipping RCD if it delivers a clear visual win *after Denoise* and can be matched in a bounded WGSL shader for Library + Micro Grain parity.

### Phase 3 — Fuji X-Trans Signed Shadows & Pipeline Order *(Decision After Phases 1–2)*
- **Fuji X-Trans:** Phase 1 immediately fixes lens-grid artifacts on Fuji RAWs. If Steve wants Bayer-equivalent below-black shadow accuracy on Fuji for v1 (or v1.1), prototype a **signed C port of Markesteijn** (comparing signed 1-pass vs 3-pass against current unsigned LibRaw 3-pass, before and after Denoise).
- **Denoise-before-Lensfun ordering:** Only pursue if Phase 1 still leaves objectionable corner-noise inconsistency from vignetting or warp-before-denoise coupling, since it requires reworking Grade's developed-scene cache boundaries.

---

## 6. Phase 1b (TCA Noise Floor) & Phase 2 (Bayer Demosaic Trial) — December 1, 2026

### 6.1 Phase 1b — Why TCA Triggered Clean Grain Worms, Blue Rings & Blue Smudges (`f7f94667`)
In-app testing by Steve on an ISO 10,000 Sony portrait (`DSC05622.ARW`, Clean Grain 50%, 500% crop at optical centre) showed that **Phase 1 Keys 2×2 fixed Distortion alone** (Distortion-only matched Lens-Off, and Vignetting-only matched Lens-Off), while turning **Lateral Chromatic Aberration (TCA)** on alone still produced a carpet of centre luminance worms, a near-corner blue ring, and a centre blue smudge.

- **Measured root cause (not extra raw noise):**
  - Before Denoise, TCA actually *reduced* finest-band luminance RMS slightly on `DSC05622.ARW` (`5.63 / 4.57 / 2.77` → `5.34 / 3.75 / 1.82` ×10⁻³ at centre / mid / corner). Running TCA in Camera RGB instead of ACEScg did **not** fix the worms (`1.03 / 3.58` vs `0.93 / 3.39` ×10⁻³) and increased Olympus corner noise (`3.19 → 5.21`).
  - Instead, Lensfun's TCA pass (and automatic framing scale) softens high frequencies more strongly away from the optical centre, so **35.5% of outer blocks** passed Clean Grain's flat-block cut vs. **10.5% of inner blocks**. Clean Grain's noise fit (`a`, `b`) fell **3.1× / 4.7×** on `DSC05622` (**3.1× / 3.6×** on `_DSC7970`), dropping effective **Band 0 brightness variance to 51–54%** of Lens-Off while the optical centre remained near full noise strength (leaving **4.7× more** fine residual noise after Clean Grain 50%).
  - Simultaneously, the skewed fine-to-medium chroma ratio caused `denoise_adaptive.py` to under-predict **coarse Chroma Bands 2–4** (down to **40–57%** of true power), letting 8–32 px blue rings and blue smudges slip past Clean Grain 50% even when Band 0 brightness alone was floored.
- **Shipping fix (`f7f94667`):**
  - Only when Lensfun actually remaps a RAW for **TCA**, HDR Finisher captures a lightweight post-vignetting, pre-warp brightness and colour noise reference right before `correct_frame` and applies a monotonic per-band floor (`max` in the uncollapsed pre-warp basis, without double-counting or lowering any band below the post-warp estimate) across **Grade WebGPU, Grade CPU fallback, Library, Export, and Proof**. Authored SDR bases keep their own measurement, non-TCA / non-RAW paths are untouched, and unfloored TCA caches are invalidated.
- **Verification (6 RAWs, 22 locations, 340 tiles, CPU 8×8 and simulated Grade 4×4; review in `codebase/output/review/tca-denoise/index.html`):**
  - `DSC05622.ARW` (ISO 10,000): marked corner coarse colour noise dropped **44–48%** (blue ring gone), optical-centre fine brightness noise dropped **89–95%** (worms and blue smudge gone), deep-shadow mean changed **< 1%**, no edge halos.
  - `DSC00786.ARW` (ISO 12,800) & `_DSC7970.ARW` (ISO 6,400): centre/mid worms and corner flecks reduced with no corner texture loss.
  - `PC131157.ORF` (strongly vignetted Olympus wide-angle): corner stayed natural (`≤ 0.16%` brightness shift, no over-smoothing).
  - `DSCF6495.RAF` (Fuji X-Trans 18 mm manual): reduced colour speckling, no new pattern or halo.
  - `DSC04375.ARW` (ISO 100 fine detail): petal veins, insect, pollen, and edges preserved (`max mean ΔE00 0.39`).
  - Visually confirmed in-app by Steve on ISO 10,000 (`DSC05622`) with Auto D+T+V + Clean Grain 50%.

### 6.2 Phase 2 — 3-Way Signed Bayer Demosaic Trial (`Signed AHD` vs. `Signed RCD` vs. `Signed LMMSE`)
**Decision (Steve, December 1, 2026): Keep Signed AHD as the shipping Bayer default.** Rule out Signed LMMSE for shipping; keep Signed RCD documented here only as a future speed or optional-mode reference.

All three demosaicers were fed the **exact same pre-demosaic signed Bayer mosaic** (hot-pixel removal + Even Out Harsh Specks `×2.0` + Opposed Color highlight reconstruction) and sent through the shipping **Keys 2×2 Lensfun + post-vignette pre-TCA brightness & colour noise floor** pipeline across **18 native crops from 6 curated Bayer RAWs** at Denoise Off, Clean Grain 50% (plus Luminance 63% on `DSC05622`), and Clean Grain 60%. Review outputs: `codebase/output/review/demosaic-phase2/index.html` and `summary-check.png`.

#### MacBook Neo Full-Frame CPU Demosaic Speed & Peak Process Memory
Medians of 3 full-frame runs after 1 warm-up (demosaic stage only; excludes RAW decode, Lensfun, Denoise, and display; peak MiB includes prepared mosaic + RGB output). AHD and RCD used 6 workers; LMMSE used the existing scalar RawTherapee adapter (`codebase/tools/denoise_eval/candidates/lmmse_demosaic.py`).

| Bayer frame | Signed AHD (shipping) | Signed RCD (6-worker C prototype) | Signed LMMSE (scalar adapter) |
|---|---:|---:|---:|
| 18.02 MP · `IMG_0790.CR2` | 0.310 s / 613 MiB | **0.116 s / 606 MiB** (`2.7×` faster) | 4.723 s / 700 MiB (`15.2×` slower) |
| 24.22 MP · `IMG_7723.CR3` | 0.577 s / 676 MiB | **0.149 s / 638 MiB** (`3.9×` faster) | 6.236 s / 851 MiB (`10.8×` slower) |
| 42.39 MP · `DSC05622.ARW` | 0.942 s / 1,056 MiB | **0.300 s / 1,023 MiB** (`3.1×` faster) | 11.303 s / 1,418 MiB (`12.0×` slower) |

#### Synthetic Signed Correctness (Signed RCD Prototype)
- Passed all four Bayer CFA layouts with zero black-level bias (max `|mean| = 9.41 × 10⁻⁶` on zero-mean Gaussian noise at `σ = 0.001`), exact `> 1.0` HDR reproduction (`1.25 / 1.60 / 1.90`), bit-identical strip seams (24- vs 40-row strips), and finite bounded impulse response (zero effect beyond 10 px).
- The widened LMMSE guard handled Opposed Color samples up to `2.255×` white without clipping input, though constant-HDR tests still showed overshoot in interpolated channels at the physical sensor border.

#### Quantitative & Visual Comparison Across Crops (With Keys 2×2 + TCA Floor + Clean Grain)

| Check | Signed AHD | Signed RCD | Signed LMMSE |
|---|---:|---:|---:|
| ISO 10,000 wall grain directionality (`DSC05622`), Off → 50% → 60% | `0.031 → 0.002 → 0.002` | `0.012 → 0.002 → 0.004` | `0.003 → 0.007 → 0.008` |
| ISO 12,800 body compact 2×2 sites (`DSC00786`), Off → 50% → 60% | `752 → 0 → 0` | `634 → 0 → 0` | `458 → 0 → 0` |
| ISO 6,400 shirt compact 2×2 sites (`_DSC7970`), Off → 50% → 60% | `782 → 0 → 0` | `736 → 0 → 0` | `459 → 0 → 0` |
| Canon flame-shadow dark tails (`IMG_0790`), 50% / 60% | `3.68% / 2.92%` | **`1.01% / 0.29%`** | `1.86% /` **`0.25%`** |
| Sony lit-sign dark tails (`2025_0730_1331_3`), 50% / 60% | **`1.87% / 1.28%`** | `3.24% / 1.80%` | `3.68% / 1.58%` |
| ISO 100 finest detail at 60% (`DSC04375`), vein / pollen RMS ×1,000 | `0.843 / 0.949` | `0.891 / 0.897` | `0.844 / 0.909` |
| Neutral chart false-colour RMS ×1,000, Off → 60% | `1.702 → 0.390` | `1.425 → 1.164` | **`0.070 → 0.064`** |
| Neutral chart fine-detail amplitude at 60% (% of truth) | `20.5%` | **`22.3%`** | `7.4%` |

#### Visual Conclusions & Why Signed AHD Remains the Default
1. **Signed AHD pairs best with Clean Grain overall:** Once Phase 1 (Keys 2×2) and Phase 1b (pre-TCA brightness & colour floor) are active, Clean Grain 50% and 60% eliminate almost all visual difference on ISO 10,000 walls/corners/eyes (`DSC05622`), ISO 6,400 shirt/eye (`_DSC7970`), and ISO 100 detail (`DSC04375`). AHD stays neutral in colour, avoids blue/cyan edge ringing, and produces a predictable noise floor that lets fewer isolated specks survive Denoise.
2. **Why Signed LMMSE is ruled out:** While LMMSE produces smaller, finer raw grain before Denoise (visibly cleaner on `2025_0730_1331_3` raw lettering), that quieter background causes Clean Grain to measure a lower noise floor so **more isolated sharp specks poke through Denoise** (visible in `IMG_0790` shadow 50% and `DSC00786` body 50%). LMMSE also introduces **blue/cyan/magenta ringing along high-contrast dark edges** (`DSC00786` menu 50%) and greenish-cyan blotchiness on flat grey (`DSC00786` flat 50%), loses the most fine chart detail at 60% (`7.4%` vs `20.5%` AHD / `22.3%` RCD), and runs **10.8–15.3× slower** (`11.30 s` at 42 MP) with higher peak RAM (`1,418 MiB`).
3. **Why Signed RCD is kept only as a future note (not shipped now):** Visually after Clean Grain 50–60%, RCD is essentially a **draw** with AHD: RCD looks noticeably cleaner in `IMG_0790`'s deep shadow and flame edge, whereas AHD looks cleaner on `DSC00786`'s ISO 12,800 camera body (RCD left **+38%** more fine residual luma grain at 50%), `DSC00786` flat grey (two tiny specks on RCD), and `2025_0730_1331_3`'s lit sign edge. Although RCD ran **2.7–3.9× faster** at the isolated CPU demosaic step (~0.64 s saved at 42 MP), shipping it would require building and qualifying matching CPU, Library WebGPU, and Micro Grain WGSL implementations to avoid route divergence, for only ~10–15% off a cold 42 MP RAW open and no clear visual gain after Clean Grain.
4. **Criteria to revisit in the future:** Revisit Signed RCD only if a future performance pass specifically targets cold RAW open latency and ~0.64 s at 42 MP justifies full CPU + WebGPU + Micro Grain parity work (or if an optional demosaic selector is ever added). Do not revisit LMMSE unless a fast, multi-threaded, low-ringing variant resolves both the 11–15× slowdown and the Clean Grain speck-survival trade-off. Remaining tiny 2×2 specks and Clean Grain default strength (e.g. 60%) are better addressed directly in Denoise / RAW speck cleanup rather than by changing demosaicers.
