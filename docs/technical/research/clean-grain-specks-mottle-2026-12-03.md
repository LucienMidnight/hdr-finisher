# Clean Grain residual specks and background mottling · December 3, 2026

**Review the two color controls first.** The gray Sony portrait backdrop is the clearest win. At full strength Background Mottling cut broad color variation there by 56%, and Color Specks cut the strongest fine color excursions by 25%. Both leave scene brightness alone. The tested Mono Specks control helps some backgrounds, but does little in deep shadows and cannot reliably tell every unresolved star from a hot pixel. Keep it experimental, with no automatic application.

[Open the offline A/B review](../../../codebase/output/review-clean-grain-specks-mottle/index.html). Start on **Background Mottling** with the Sony side portrait, then try **Detail Safety & Metrics** on **Red T*** and **Isolated star A**. The five tabs show 38 same-pixel crops at 2× or 4×. The right image can flip to Current. **Mono Specks (Dark & Light)** opens with separate controls and uses all nine rendered combinations of 0%, 50% and 100% Light and Dark on each of its five crops. Nothing in the app changed.

## Source and saved settings

The baseline calls Phase 4's actual CPU delivery tile stages from `denoise_clean_split.py` via `denoise_grain._split_tile`, with the shipping 512-pixel cores, scene-wide fitted noise and grain-evenness settings, and the pre-TCA noise floor when present. A focused check compares the bounded reference against the whole-scene shipping resolver exactly. This is not the older Phase 1 CPU helper, a GPU capture, or a full-grade screenshots comparison.

The four sidecar fingerprints match the verified RAW originals in `HDR Test Images`. Sidecars were read without changes. HDR Denoise was enabled in all four, and SDR Denoise was off. Across all four, Color Noise, Color Splotches and Grain Evenness were 100%, Clean Fringes was on and Protect Color Edges was off. Saved RAW treatment used as-shot WB, AHD, highlight reconstruction, hot-pixel removal and Even Out Harsh Specks.

| RAW | Amount / Luminance / Detail Recovery | Finest / Coarse | Splotch Size | Saved HDR grade worth noting |
| --- | ---: | ---: | --- | --- |
| P7310446.ORF | 60 / 50 / 50% | 50 / 50% | Small | 0 EV, no active sharpening or clarity |
| DSC00786.ARW | 75 / 64 / 50% | 67 / 40% | Small | 0 EV, Clarity 31, Sharpen 100 at 0.8 px |
| _DSC7970.ARW | 60 / 67 / 75% | 50 / 79% | Small | 0 EV, Clarity 31, Sharpen 94 at 2.5 px, Microcontrast 14 |
| DSC05622.ARW | 50 / 50 / 64% | 50 / 72% | Large | +0.4 EV and Shadows +40. Detail was off despite saved Clarity 42 and Sharpen 141 |

The Olympus lens auto mode had no applied profile, and the three Sony lenses were corrected in the saved-setting comparisons. RAW speck threshold was 2.5× except the close portrait at 2.0×. The comparison uses saved Exposure with a fixed display lift per crop. It deliberately omits downstream tone grading, sharpening, clarity, and display HDR, which can exaggerate residual specks or alter their appearance. The alternate lens-off Sony preserves Phase 1/1b's authored mark positions. Other curated controls use the documented lens-off ×2.5 research development. Sensor coordinates and exact same-pixel crop bounds are in the local evidence JSON.

## Why the three marks survived

- **Color specks.** Half-resolution `hc = pool(native_c, 2)` can dilute a single-pixel chroma peak to one quarter of its pre-pool excursion. The existing fringe lane covers bright edges and is gated by the local peak ramp at Y 0.065–0.125, so it is not a general shadow speck detector. Tested a 3×3 component rank comparator and a native 3×3/5×5 opponent-chroma detector. The latter checks four directions for continuation, rejects coherent color/luma edges and moves only the isolated center toward its neighborhood.
- **Background mottling.** The spot-stage multiplier `1 - 0.97 * hi` leaves only 3% of its otherwise available correction at local peak Y ≥ 0.125. This is a local highlight test, not a direct sRGB threshold. The five wavelet bands end at a nominal 16–32 px, and a wide filter footprint is not the same as shrinking the chroma on 32–128 px structures. The trial uses a range-weighted band between nominal 16 and 128–160 px references, at 1/4 and 1/8 resolution. Luma structure and coherent chroma boundaries, not brightness, gate it. The coarse filter itself is color/luma guided before a second guided lift, so the blur cannot freely borrow color across a boundary. Darktable separates its Y0U0V0 luma/chroma wavelet curves and allows more coarse-chroma correction. RawTherapee's Lab wavelets also have coarse-chroma controls. This trial adapts the principle and does not copy either implementation or imply an exact level-number match. [Darktable profiled denoise](https://docs.darktable.org/usermanual/development/en/module-reference/processing-modules/denoise-profiled/#wavelets-y0u0v0-color-mode) · [RawTherapee wavelet source, 5.12](https://github.com/RawTherapee/RawTherapee/blob/5.12/rtengine/ipwavelet.cc)
- **Dark and light specks.** A large isolated outlier can look like high band energy to a local Wiener filter, so it can survive while ordinary grain gets quieter. RawTherapee's impulse routine detects absolute Lab-L high-pass departures against the nearby high-pass envelope, then excludes flagged neighbors during repair. Our signed asinh-normalized trial instead uses a 5×5 median target, a 3×3 noise estimate, four pairs of opposite neighbors at two radii and quiet-dark / point-light guards. It treats both signs separately. It was tried both before and after the wavelet with the same base fit. [RawTherapee impulse routine, 5.12](https://github.com/RawTherapee/RawTherapee/blob/5.12/rtengine/impulse_denoise.cc)

## Results that matter for the decision

Percent reductions below are against the same Phase 4 crop, not percent of defects eliminated. The speck measure is mean excursion at the highest 0.5% of fixed baseline residual pixels of each sign or chroma. Broad chroma RMS is measured independently with a difference of Gaussians at σ 6 and 27 px. Auto windows are selected from curated regions based on Current, never the size of a candidate's improvement. Neither real-pixel proxy can distinguish all real texture from noise.

| Test at 100% | Change vs Current | Where it did not help |
| --- | --- | --- |
| Color Specks, native multi-scale | 20% lower color tail in Olympus sky, 25% on saved Sony gray backdrop, 23% on the close-portrait backdrop and 28% on the lens-off Sony crop | 5% on the Sony camera-body shadow, 8% in the Canon shadow |
| Color Specks, 3×3 rank only | 32% lower in Olympus sky and 31% on the Sony camera body | Less effective in the lens-off Sony backdrop, and removed more of the red T* edge signal. Keep as an aggressive comparator |
| Background Mottling, 1/8 | 19% lower broad chroma RMS in the dark dusk sky (Y .0034), 21% on the close-portrait backdrop (Y .0062), 56% on gray (Y .041), 4% in the Olympus sky (Y .074), and 22% on the brighter concrete (Y .262) | Essentially unchanged in the deepest Canon and Sony camera-body shadows. The 1/4 variant reduced the gray result by only 11% and the wall by 4% |
| Mono Specks, post-wavelet | Sony gray backdrop light −11.6%, dark −6.0%. Dark camera-body pits −6.0%. Close portrait light −2.8%, dark −4.7% | Essentially unchanged in the Olympus and Canon crops. Pre-wavelet changed neither tail by even 1% in any measured mono crop |
| All three, Sony gray backdrop at 50% / 100% | Color −13% / −26%, broad chroma −30% / −56%, light −5% / −10%, dark −3% / −7% | Does not remove all fine peaks. The Olympus example is mostly a color-speck change |

The historical check did not validate a marked-speck cleanup claim. At the 38 fixed Canon and 25 fixed Sony marks, only two Canon sites and no Sony sites were still beyond 2.5× the local chroma residual in *this* Phase 4 baseline. Neither candidate brought either Canon site under that original noise threshold. The auto-selected residual cohorts above answer a different question.

On the Sony gray backdrop, **Light 50% / Dark 100%** lowered the light and dark tails by 5.8% and 6.0%, respectively. **Light 100% / Dark 50%** lowered them by 11.6% and 3.1%. Moving the controls separately therefore changes primarily the targeted sign. The measures are not perfectly independent because they are recomputed from the filtered pixels and their neighborhoods.

**Preservation screens.** Combined at 100% retained 99.5% of projected red T* color-edge signal (98.9% for 3×3 rank only). Eyes, lashes, foliage and shadow texture kept at least 97.1% of the selected combined detail signals. The brightest tested point in Pleiades, three manually isolated stars, the lighthouse and the glowing red logo retained 100.0% of the scene-linear peak and 3×3 point core at the reported precision. Post-wavelet fine Y RMS was 99.0–100.0% of Current across the real mono crops, well within 85–115%. Deterministic tests use known 1-pixel and 2×2 outliers, a thin color line, a bright glint, a dark-field unresolved point, and a color boundary beside known mottling at Y .006, .047 and .25. They test both coarse grids. The unprotected mono variant destroys the synthetic unresolved point even though the named real stars survive that stress variant. No single-frame proof can tell an unsupported one-pixel star from a hot pixel in every sky.

Both color controls project the correction to zero scene Y and use shipping `_bounded` before adding it. No values went negative where their baseline channel was nonnegative. Largest color-only Y change was 5.96e−8; none exceeded the relative float32 rounding allowance. Mono intentionally changes Y at detected sites and is also bounded. All real padded-window comparisons matched **0.0** scene-linear RGB at common cores spanning shipping tile joins, including both coarse-grid phases and the pre-wavelet mono input. Synthetic checks also exercise odd physical frame edges.

## Proposed controls, if the visuals are worth pursuing

**First decision for Steve.** Try Color Specks and Background Mottling separately on the review. If they fix what you see without taking away color you want, take those two to the next qualification pass. Keep both off at 0% for existing and new photos until further evidence supports a default. A useful manual starting point is 50%.

| Proposed photographer label | What it does | What could break |
| --- | --- | --- |
| **Color Specks** | Removes tiny isolated colored flecks. It does not change the existing Color Splotches result | Fine isolated colored dots without surrounding structure can resemble noise. Keep edge protection integral to the filter |
| **Background Mottling** | Reduces broad, subtle color clouds on smooth surfaces without softening brightness grain | Real color gradients and low-contrast skin color can be mistaken for a cloud. Use a lighter touch on skin and verify at normal viewing size |
| **Dark Specks** and **Light Specks** | Independent experimental controls after Denoise. The review also has a linked Mono Specks control for comparison | Neither is ready for default use. If more research is approved, qualify **Dark Specks** on its own first. Leave Light off on night skies or specular-heavy work because an unresolved star can resemble a hot pixel |

**Relationship to the existing controls.** Amount continues to govern the main denoise and 0% bypasses the entire Denoise module. Residual controls operate after a nonzero Amount and have their own strengths. Color Splotches and Splotch Size keep their current Small/Large colored-clump roles. Protect Color Edges stays with that existing pass and cannot turn off the new filters' hard detail guards. Grain Evenness regulates brightness-grain distribution, not individual specks. Do not introduce an extra size knob for any new pass, and do not expose three new controls by default just because the prototype has them.

## WebGPU feasibility, not a speed or memory qualification

For an A18 Pro using the shipping 1024×768 Fit core, the residual chain needs up to 152 native pixels of overlap. The 1/8 grid uses frame-origin modulo 8 even when a native window starts at 4 modulo 8. Candidate-off paths skip the passes. Proposed GPU implementation uses small fixed sorting networks, separable boxes, paired-neighbor tests, pooled taps and a guarded four-tap lift. No full-frame reduction is needed after the shipping fit.

| Additional work at nonzero strength | Approximate dispatches |
| --- | --- |
| Color Specks | 6–8 native, with guide generation, rank and local-noise passes, directional check and compose |
| Background Mottling | 4–6 native and 5–7 coarse, including pooling, four separable coarse passes, guard, lift and compose |
| Mono Specks | 6–8 native. The two polarities share the same detector and scratch |
| All enabled | 16–22 native plus 5–7 coarse before any fusion or reuse |

Budget about **67 MiB extra tile scratch** for a separate streamed residual stage using three native rgba32float equivalents and three 1/8 equivalents, with reuse and one live tile. Existing Phase 4 texture payload for those Fit cores is roughly 196–270 MiB depending on its color halo. Expanding every Phase 4 plane for one fused dispatch chain would add roughly another 114–134 MiB of Phase 4 scratch and materially increase reprocessing. Prefer reading Phase 4's padded output into reusable residual tiles. Don't retain three full-size correction maps or duplicate device buffers in host RAM. That stage estimate is comfortably below 2 GiB, but **does not prove whole-app RAM below 4.0 GB** or predict interactive waits. Verify tracked GPU allocation, whole-app peak RAM, fit and zoom slider latency and CPU/WebGPU image parity on the minimum Mac before integrating. [Phase 1b hardware and timings for context](unified-multiscale-phase1-2026-12-02.md#macbook-neo-webgpu-phase-1b-tuned-kernels)

## Reproduction and checks

From `codebase`, use the verified RAW library and either the original read-only sidecars or their settings recorded in the evidence JSON. The second render command reproduces this gallery without needing the sidecar files. It reads the evidence before replacing the finished page.

```sh
TMPDIR=/tmp PYTHONPATH=backend .venv/bin/python -B -m tools.perf_prototypes.review_artifacts --sidecars "/path/to/noisy photos"
TMPDIR=/tmp PYTHONPATH=backend .venv/bin/python -B -m tools.perf_prototypes.review_artifacts --recorded-settings output/review-clean-grain-specks-mottle/evidence.json
TMPDIR=/tmp PYTHONPATH=backend .venv/bin/python -B -m pytest -q tools/perf_prototypes/test_clean_grain_artifacts.py -p no:cacheprovider
HDR_FINISHER_ELECTRON_WINDOW_SIZE=1408x794 TMPDIR=/tmp .venv/bin/python tools/gpu-run-lock.py --label clean-grain-review -- node tools/perf_prototypes/verify_artifact_page.cjs
```

Verification uses Playwright Chromium if installed, then local Google Chrome. Set `HDR_ARTIFACT_REVIEW_CHROMIUM` to use a specific executable. With networking off, the check exercised 310 comparison states and decoded all 163 embedded PNGs. This includes both slider sets, A/B, linked panning, zoom and keyboard tabs. The gallery opens directly without a server. Its only retained output is the self-contained HTML, the small source-size PNGs and the evidence JSON (17.7 MB total). No real-app GPU check directly covers these offline-only candidates.
