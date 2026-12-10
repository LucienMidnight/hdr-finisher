# Clean Grain upgrade mini sprint (December 9, 2026)

Working file for the sprint. Record what was tried, what was measured and
what Steve decided. When the sprint ends, move the outcome into the
[Denoise PRD](../../product/modules/denoise.md) (methods tried, decisions)
and archive this brief.

- Repo branch: `research/unified-multiscale-grade` (24 local commits ahead of
  origin on Dec 9, nothing pushed). Offline prototypes go in
  `prototypes/clean-grain-upgrade/`. Review pages go in
  `codebase/output/review/clean-grain-upgrade/`. App changes stay on
  `experiment/clean-grain-upgrade` until Steve approves the look.
- Agent briefs and advisor reports go in
  `~/HDR Finisher Tool/ai-handoff-2026-12-06-denoise/` with a `cg-` prefix.
  Same folder as the High ISO step briefs.
- Research library: `~/HDR Finisher Tool/denoise-research/INDEX.md`.

## 1. Goal (Steve, December 9)

Clean Grain is the **quick** Denoise. It should stay performant and be enough
for a nice filmic look on clean and moderately noisy photos, up to about
ISO 1600. It should not smooth the photo flat. It should turn noise into
pleasing, even, near-neutral grain, without blotches, spots or colourful
confetti. High ISO · Experimental stays the slow, heavy option. Clean Grain
may be renamed later.

Two problems to fix:

1. **Sharp edges are not preserved well.** Steve calls it edge contamination.
   High ISO solved this "quite neatly".
2. **Colour mottle.** High ISO handles it much better, though not completely.

Approach: borrow High ISO's processing steps where they are cheap enough.
Don't invent new ones first.

## 2. Hard constraints

- **Speed (Steve, Dec 9).** No fixed preparation budget. Report each
  candidate's cost (cold Fit, first native picture, rebuild, measured on
  `DSC00264.ARW` on the MacBook Neo) beside its visible gain, and Steve
  decides whether it is worth it. **Sliders must always stay very fast.**
  Live sliders keep blending prepared terms as they do today (Color
  Splotches live blend, Fit endpoints). A candidate that adds work to a
  slider move needs a design that keeps the slider live.
- **Clean Grain is the general-purpose denoiser (Steve, Dec 9).** It has to
  be easy to use and very tunable, unlike High ISO's heavy fixed recipe. New
  steps should map onto clear, existing or new user controls with sensible
  defaults, and should not be hidden, fixed costs.
  - Memory stays inside the existing 4 GB MacBook Neo app ceiling and
    current cache shares (`memory-and-caches.md`).
- **Clean Grain stays source-agnostic.** It runs on developed RGB from any
  source: Bayer, X-Trans (`DSCF6495.RAF`), DNG, HDR files and authored SDR.
  High ISO steps that need Bayer samples cannot move as they are. This
  covers Bayer NLM, the gated pilot, Bayer speck checks and the Sony row
  table. Only their RGB-domain ideas can transfer.
- **Look rules (Steve, Dec 7).** Fix the noise floor first, then edges.
  Prefer clean, neutral, fine grain over smoothing. Judge at 100% by eye at
  natural exposure, with no +EV boosting of review crops. Skin and colour
  rendition must not shift (Nov 20). No automatic shadow darkening.
- **Lightroom first** for anything new (copy its simple approach), and
  revisit a standard approach that failed only a numeric gate.
- **Output changes need Steve's approval** from real Grade screenshots, not
  CPU renders alone. Step 35 showed CPU crops look darker and softer than the
  app, so Steve could not judge them.
- **Delivery.** Clean Grain ships through export and Proof (CPU, and GPU
  where admitted). Any adopted change needs the CPU reference, WebGPU Grade,
  export and Proof to agree within the Denoise parity limits (mean < 1,
  p99 < 3, ΔE ITP HDR / ΔE 2000 SDR) and the exact HDR ceiling. This is
  "still strict" territory in AGENTS.md.

## 3. Photo set

ISO from file metadata. The main set is Steve's target range. Stress photos
only check that nothing breaks.

| Role | Photos |
| --- | --- |
| Main (ISO 500–1000) | `A7R00619.ARW` (500), `P7310465.ORF` (640), `DSC00264.ARW` (800, 42 MP timing photo), `DSC01212.ARW` (800), `P1010004.ORF` (800), `DSC08360.ARW` (1000) |
| Upper edge (3200) | `IMG_0790.CR2` (Canon fire scene), `PA310516.ORF`, `DSCF6495.RAF` (X-Trans, non-Bayer check) |
| Known edge crops | `DSC00786.ARW` blue S / metal 7 / gap (12800), `DSC00512.ARW` red logo (6400), `DSC05622.ARW` eye and cheek (10000, keep in every denoise test) |
| Clean control | One ISO 100 photo (e.g. `DSC04375.ARW`). Clean Grain must leave it essentially unchanged. |

Sony `_DSC7970.ARW` (ear shadow, Dec 3 lab) is ISO 6400. Phase 0
verified both the RAW EXIF sensitivity and recommended exposure index.

## 4. What exists today

### Clean Grain pipeline (built)

Adaptive wavelet filter with a measured noise model, an 18 px brightness
grain fit (Grain Evenness), and split resolution. The two finest brightness
bands and the fringe pass run native. The next band and Small splotches run
at half resolution. The coarsest bands and Large splotches run at quarter.
A guided lift brings colour corrections back to native. Then come the
Color Splotches pass (live blend), the 5×5 median bright-edge fringe pass
(Clean edge fringes, default on) and Protect color edges (default off).
Code: `denoise_clean_split.py`, `denoise_adaptive.py`, `denoise_grain.py`,
and the `split*` passes in `codebase/frontend/webgpu-preview.js`.

### High ISO pieces and whether they can transfer

| High ISO step | What it does | Domain | Transfer candidate? |
| --- | --- | --- | --- |
| Step 35b guarded ±7 px fringe repair | Chroma-only, shrink-only, shoulder-saturation and bright-ridge guards, non-negative bound | RGB, after demosaic | **Yes.** Grade initially tested it behind flags. Steve later chose the saved, default-off **Stronger fringe repair** checkbox, with CPU delivery support. Step 35 timing: Clean Grain settle 1.90 → 2.49 s (different warm states, not paired). Steve's decision is still open: "decide after a paired timing check". Neon found that today's 5×5 `splitFringe` barely fires. |
| Step 28 wide colour Wiener | Strength-2 Wiener on chroma in half-res band 2 and quarter-res bands 3–4, using measured noise, carried back by Clean Grain's own guided lift | RGB | **Yes, main mottle candidate.** It already uses Clean Grain's lift. It runs at reduced resolution, so it should be cheap. |
| Step 30 chromaticity-guided coarse bands | Coarse colour bands use chromaticity, so blue cannot bleed into neighbouring neutral tones. A channel that was non-negative is never pushed below zero. | RGB | **Yes, main edge-contamination candidate.** |
| Step 29/30 edge-tangent brightness smoothing | Smooths brightness along coherent edges, using the fringe repair's structure tensor. Backs off on strong edges. | RGB | **Maybe.** Cleaner ragged edges. Needs the structure tensor, which the guarded fringe pass already computes. |
| Step 13 shadow colour gate | Chroma fades to grey at constant luminance below about 1σ of read noise. Full and gentle (30% floor) versions. | RGB plus a noise model | **Maybe, gentle form only.** At ISO ≤1600 real dim colour matters more. Astra's full gate erased a dim red ring. |
| Step 30 gated neighbour speck check | Removes isolated bright and dark specks | Bayer | RGB analogue exists as the Dec 3 "Light/Dark Specks" lab (kept off). Low priority. |
| Bayer NLM, gated pilot, Step 36 halo pilot | Black/white clump removal, thin-gap preservation | Bayer, about 12 s per 42 MP | **No.** Too slow, and Bayer-only. |
| Sony row correction | Per-row offsets | Bayer, Sony | No. |

### Clean Grain candidates already prototyped but never decided

These were built offline for Clean Grain and never put to Steve as an app
change. The High ISO work moved on to Bayer NLM. Start from them; don't
rebuild them.

- **Dec 7 Step 4 `var-guide-fix`.** A real shipping bug. The Clean Grain
  threshold followed local brightness, so dark noise dips survived more than
  bright ones (dark/bright skew 1.31 → 1.03, shadow darkening −2.9% → +0.2%,
  no measurable cost). `prototypes/high-iso-denoise/step4-pits/`.
- **Dec 7 Step 2 `l1-gate-fix`.** The Color Cleanup Level 1 dark-shadow gate
  was saturating. The fix cut fine/broad colour −57%/−39% on the lifted
  Sony body and left the cheek unchanged. Skin blurred-p95 screen missed.
  `prototypes/high-iso-denoise/step2-colour-cleanup/`.
- **Dec 7 Astra `l2-gain-adj`** (0.8 L2 gain bend) and **Step 7 L2 chroma
  edge keep.** Blue S colour transition 6.75 → 6.20 px, halo −17%.
  `prototypes/high-iso-denoise/step6-best-stack/` and `step7-edges/`.
- **Dec 7 `best-grain` stack** (the four above plus 3 px neutral grain).
  Texture 10.65/8.04 → 5.83/4.53 px (DxO XD3 about 2.9). Broad colour
  −35%/−19%. Detail at least 0.957.
- **Dec 3 Colour Specks and Background Mottling lab.** Sony grey backdrop
  fine colour 0.27× current. Olympus sky broad colour 0.47×. Detail at least
  96.6%. Steve was asked to review "the two colour controls first" and no
  decision is recorded.
  [Research note](../research/clean-grain-specks-mottle-2026-12-03.md).
- **Dec 4 Grain Evenness decoupling.** Crop sign-off still open (PRD).

### Tried and rejected: don't repeat

| Idea | Why it failed | Source |
| --- | --- | --- |
| Luminance-exact (Y) wavelet basis | Dimmed lights | Dec 7 Step 1 |
| Measured/unbounded coarse decay, wide luma windows | Softened lettering and railing | Dec 7 Step 1 |
| Strong coarse chroma; "Safe" chroma | Greyed real colour detail (blue S / red T edge scores 0.91/0.41 → 0.78/0.23) | Dec 7 Steps 1b and 6 |
| Dark-pit damper | Small gain, +6–9 s | Dec 7 Step 4 |
| Confidence AHD vote; weighted AHD R/B clamp | Gain cancelled by the noise refit; clamp doubled demosaic time | Dec 7 Steps 5 and 7 |
| Cleaning flats much harder than edges (round 4) | Edges stayed noisy and mottled, and stood out more | Steve, Nov 20 |
| Brightness-guided colour cleanup; nearby patch healing | Bled across real detail; softened lashes and hair | Nov 18 |
| Whole-image smoothing for specks | Lost hair, faces and flame edges | Nov 18 |
| Dark Specks pass in Clean Grain | 7/12 Canon pits against a target of 10 | Nov 19 |
| Early Bayer blur (High ISO) | Softened lashes | Steve, Dec 8 Step 29 |
| Protect-near-clipped for fringes | Leaves real highlight fringes uncleaned | Steve, Step 34 |
| Grain fit with fixed grids or a smaller Fit image | Missed visual tolerance | Nov 20 |
| Fixed-order CPU tile arithmetic | AVIF gain map amplified tiny differences over p99.9 | Dec 6 |

## 5. Plan

Each phase ends with something Steve can look at. One decision at a time.

### Phase 0: baseline and advice (no output change)

- **Sol (`cg-0-baseline`).** Real Grade screenshots at natural exposure, at
  100% and Fit, on the main set, with Clean Grain at defaults. Mark the
  edge-contamination and mottle locations. Add paired MacBook Neo timings
  for cold Fit, Fit→100%, a Color Splotches drag and native rebuild, today
  versus the guarded-fringe flag. That timing pair is the check Steve asked
  for at Step 35. Confirm `_DSC7970` ISO.
- **Neon and Astra (`cg-0-consult`, read-only, run in parallel).** Using
  this file and the code, answer three questions. Which High ISO RGB steps
  give the most for edges and mottle at ISO ≤1600 per millisecond? What
  exactly causes Clean Grain's edge contamination? Is it wavelet shrinkage
  halos, the lift, splotch bleed or the fringe pass? Which undecided Dec 3
  and Dec 7 candidates still apply on top of today's split pipeline?

### Phase 1: offline candidates, one sheet

CPU prototypes on today's split Clean Grain. Each candidate alone, then the
best stack. Expected candidates, finalised after Phase 0: guarded fringe
(already on GPU), Step 30 chromaticity-guided coarse bands, Step 28 wide
colour Wiener, `var-guide-fix`, and optionally the gentle shadow gate and
edge-tangent smoothing. Each candidate gets an estimated GPU cost. Measures:
edge width and halo on the blue S, red T and logo; broad and fine chroma
on flats; grain size against DxO; signed shadow brightness; and the skin
screen on the cheek.

### Phase 2: Grade trial behind a dev switch

Port the shortlisted pieces to WebGPU Clean Grain on
`experiment/clean-grain-upgrade`, switchable like Step 35. Steve reviews
real Grade screenshots and paired timings. **Steve's decision point.**

Judge Splotches against the corrected ~23 fps baseline and the interleaved
stock replay, using the drag ledger's 15% noise allowance (with live picture
changes required). Cold Fit, zoom and Amount release use the ledger's 15% /
30 ms noise screen for interpretation, not as adoption budgets.

Control sketch, not built:

- **A · Protect color edges.** A checkbox can choose stock or edge-aware
  preparation. If this becomes a live Color Detail slider, prepare the two
  lifted colour endpoint contributions and blend only the affected chroma.
- **B · Color Smoothness.** Use stock (1.0×) and stronger (1.6×) L2–L4
  prepared colour endpoints, leaving Color Noise in control of total colour
  strength. A and B interact at L2. If independently draggable, keep only
  the active control's endpoints inside the current cache share. Blended
  wavelet deltas are provisional if following spot or fringe gates differ.
  For exact live interpolation, bake endpoints after those nonlinear gates
  and check the blend against the CPU. Do not keep four full native planes.
- **F · Color Splotches.** Bake F into the Splotches endpoint alongside the
  unchanged zero-Splotches result. This trial uses the existing live blend
  between those two. It does not run the spot search or change the evenness
  fit during a drag.

### Phase 3: land, deliver and review

Make the approved recipe the default. Update the CPU reference for export
and Proof. Run parity and HDR-ceiling checks and the relevant release
drivers (export/Proof are strict). Neon and Astra review the final diff.
Update the PRD, user guide and tooltips, then archive this brief.

## 6. Team

| Role | Agent | Use |
| --- | --- | --- |
| Coding, measuring, app trials | Codex `gpt-6.2-sol`, high | Phases 0–3. Commit each verified piece immediately and keep context small (Sol 400 crashes). |
| Consultants | Antigravity `gemini-4-neon`, Codex `gpt-6.2-astra` | Read-only advice and CPU sketches in scratch folders, no commits. Final review once Steve approves landing. |
| Coordinator | Claude | Briefs, this file, checks every 5–10 min, one decision at a time to Steve. |

GPU and Electron runs always go through `tools/gpu-run-lock.py`. Never
overlap them.

## 7. Log

| Date | Step | Result |
| --- | --- | --- |
| Dec 9 | Sprint opened | Docs reviewed (Denoise PRD, Dec 3 lab, Dec 7 Steps 1–13 notes, Step 28–36 High ISO, Step 35 Clean Grain guarded flag). Phase 0 started. |
| Dec 9 | Phase 0 Grade crops | 99 natural-exposure screenshots on the MacBook Neo, with matched Off, current and guarded frames at Fit and two detail views for each of 11 RAWs. The crop coordinates are in the [review page](../../../codebase/output/review/clean-grain-upgrade/baseline/index.html). No output or default change. |
| Dec 9 | cg-0 Astra consult | Measured on the blue S (CPU, ISO 12800). The main source of edge softening is wavelet chroma shrinkage at the native L0/L1 and half-res L2 levels (width 5.33 → 6.91 px). The lift, splotches and stock fringe each changed width by less than 0.03 px. Best first trial: L2 chroma edge keep plus coarse strength 2.0. Width 6.90 → 6.35 px, spill −24%, body broad chroma −6.9%. Astra's ranking: 1 L2 edge keep, 2 Step 28 strength, 3 var-guide-fix, 4 guarded fringe (timing decides), 5 Step 30 chromaticity bands (tested as a challenger). [Answer](../../../../ai-handoff-2026-12-06-denoise/cg-0-astra-answer.md) |
| Dec 9 | cg-0 Neon consult | CPU ablations. 1) Step 30 chromaticity-guided L2–L4 B3, with zero-Y and a non-negative coarse bound. Est. +15–30 ms; it reuses the h[3]/q[4] guides that are already built. 2) Stronger L2–L4 chroma Wiener (1.5–1.6×) with Step 7 L2 edge keep, plus RawTherapee-style low-saturation taper. Broad mottle −26 to −34% on DSC00264/DSC08360/DSC00786/cheek, neutral-collar bleed below today's. Est. +5–15 ms. 3) Guarded fringe. Lighthouse purple 154 → 4 and DSC08360 33 → 4. As coded +280–420 ms; a cheaper tensor option exists. New finding: Color Splotches is about 97% off in midtones and skies (`hi` gate), so midtone mottle survives. **Disagreement:** Astra measured Step 30 bands alone at +14.9% broad shadow chroma and more outside spill, so Phase 1 tests both orders. [Answer](../../../../ai-handoff-2026-12-06-denoise/cg-0-neon-answer.md) |
| Dec 9 | Phase 0 paired timing | Current → guarded medians on the 42 MP Sony: cold Fit 5.48 → 5.60 s, first 100% 580 → 666 ms, Amount release 2.18 → 2.35 s, Color Splotches 26.5 → 24.0 fps and exact release 65 → 66 ms. The old counter logged no live notices during a separate 60 Hz synthetic stream. Both variants settled on release. Stock GPU stage costs and protocol are in the [performance table](../performance-table.md#december-9-2026--clean-grain-guarded-fringe-pairing-macbook-neo). No recipe adopted. |
| Dec 9 | cg-0 Sol baseline | [Review page](../../../codebase/output/review/clean-grain-upgrade/baseline/index.html): 99 Grade frames, 11 RAWs, Off / current / guarded. Paired Neo timings, DSC00264, current → guarded: cold Fit 5.48 → 5.60 s, Fit→100% 580 → 666 ms, Amount release 2.19 → 2.35 s, Splotches drag 26.5 → 24.0 fps, release 65 → 66 ms. GPU stage costs per 42 MP Fit: wavelet 1249 ms, lift 278, splotches and guides 867, fringe 209, grain-fit 866, pack 62. **Follow-up:** the 60 Hz replay recorded zero live notices for both recipes. See cg-1b for why the counter missed live pictures. Commits `0a311227`, `815b9d15`. |
| Dec 9 | Phase 1 focused offline screen | [CPU review](../../../codebase/output/review/clean-grain-upgrade/phase1/index.html) and [measurements](../../../codebase/output/review/clean-grain-upgrade/phase1/metrics.json). The exhaustive matrix exceeded the half-hour estimate, so the sheet marks untested cells. The staged CPU image now matches the extended HDR Grade canvas at zero exposure. For the highest-ISO Sonys it also uses the matching Grade noise model and Evenness fit. No app or recipe change. |
| Dec 9 | Phase 1 first Grade candidate | Try A (half-grid colour edge keep) with B (1.6× L2–L4 colour strength) behind a switch. Blue S width 8.07 → 7.04 px, Sony camera-body broad chroma −21%, fine brightness grain +0.4%. The metal gap did not improve. D narrows the blue edge on its own but raises body broad chroma 23%. In A+B+D the edge narrows further to 6.37 px but body improvement falls to 2%. E increases fixed red-logo spill by 30% and is dropped. C protects vivid colour but negates cleanup on the red logo's warm wood. No default adopted. |
| Dec 9 | Phase 1 controls and fringe screen | Test F separately on Color Splotches. The ISO 500 cloud lost 13.4% broad and 10.3% fine chroma without changing fine brightness grain. Cheek F mean/p95 ΔE2000 was 0.05/0.20. The tapered A+B+C control was near stock on ISO 100 and the cheek, but untapered A+B still needs those two Grade checks. The final A+B+F+G lighthouse crop shows a weaker magenta rim, with almost no extra dark-sky cleanup versus A+B+F. Guarded fringe stays opt-in. All added GPU costs other than the existing paired wall timings remain estimates. |
| Dec 9 | cg-1b 60 Hz investigation | Stock Splotches kept drawing. The old counter lost notices once the next render started. The corrected replay measures the accepted GPU picture at refresh and confirms live pixel changes in independent compositor crops. Native Amount and Color Noise are slower because they need raw source and fresh reconstruction. A queue-only trial did not fix the cold wait and was dropped. [MacBook Neo replay](../performance-table.md#december-9-2026--clean-grain-30-and-60-hz-slider-replay-macbook-neo) |
| Dec 9 | Phase 2 Grade and parity | [190 Grade captures](../../../codebase/output/review/clean-grain-upgrade/phase2/index.html), Off / current / A+B / A+B+F / A+B+F+G. The same-input check covered samples from all 23 Phase 1 native crops across 12 RAWs. Worst ΔE2000 mean/p99: A+B 0.02091/0.04614, F 0.02089/0.04677, A+B+F 0.02100/0.04702, A+B+F+G 0.02241/0.10686. All 579,680 sampled stock pixels matched the pre-trial shader exactly. At the zoomed logo, a separately rasterized screenshot narrowly missed the p99 screen even with Denoise Off; the identical-input A+B check on that crop was 0.00453/0.02344. Keep G a separate review decision. Its largest screened visible change was the X-Trans window moulding (G added to A+B+F: 1.24 mean / 10.73 p99). [Parity receipt](../../../codebase/output/review/clean-grain-upgrade/phase2/parity.json) |
| Dec 9 | Phase 2 paired Neo timing | Stock / A+B+F / A+B+F+G medians on DSC00264. Cold Fit 5.44 / 5.34 / 5.59 s, first 100% 577 / 565 / 637 ms, Amount release 2.25 / 2.23 / 2.32 s, Splotches 28.5 / 28.0 / 28.5 fps. No fallback. Node and Python fast suites passed, as did the locked stock adaptive parity check. No recipe adopted. [Performance table](../performance-table.md#december-9-2026--clean-grain-abf-grade-trial-macbook-neo) |
| Dec 9 | cg-2 Grade trial (`experiment/clean-grain-upgrade`, `ac8e721a`, `842b198c`) | A, B and F are in WebGPU Clean Grain behind a test-mode gate. No new dispatches or textures. Switches off = byte-identical to `621e2281` (579,680 px). CPU/GPU worst 0.022 mean / 0.107 p99 ΔE2000. [Review](../../../codebase/output/review/clean-grain-upgrade/phase2/index.html): 190 captures, 12 RAWs. Neo DSC00264 medians, current → A+B+F → A+B+F+G: cold Fit 5.44 → 5.34 → 5.59 s, Fit→100% 577 → 565 → 637 ms, Amount release 2.25 → 2.23 → 2.32 s, Splotches drag 28.5 → 28.0 → 28.5 fps. **Waiting on Steve's review.** |
| Dec 10 | Steve's Phase 2 review | **A+B+F rejected as is.** No visible gain on most crops, and the red ROG logo (`DSC00512`) gets a strong red halo that current Clean Grain does not have (seen in `logo-100-ab`, so A or B causes it). Review captures were too small (downscaled window, 580 px crops). From now on: one problem per review (edges, then colour mottle, never combined), real Grade screenshots at full device resolution at 100% and 200%, shown at 1:1 pixels. Next: cg-3 edges only. |
| Dec 10 | cg-3 edges only | B alone reproduced the extra ROG halo strength. At 4 px outside the right edge, R−G excess was 0.07310 current / 0.07310 A / 0.07391 B / 0.07391 A+B, with reach unchanged at 9 px at the fixed floor. A is a small Blue S gain only (8.07 → 6.78 px). G visibly reduces the ISO 640 lighthouse rim at 100% and 200%, but whitens some ISO 800 neon colour. D narrows the S less than A (7.34 px) and Phase 1 body mottle rose 23%. Tangent was sub-visible. Only A and G were shown, separately, under existing test gates. [Review](../../../codebase/output/review/clean-grain-upgrade/edges/index.html): 48 registered 2816×1588 Grade PNGs from six RAWs. Same-input worst per-crop ΔE2000 mean/p99: current 0.01219/0.03909, A 0.01218/0.03921, G 0.01512/0.06062. All nine timed Splotches holds used the GPU at about 28.5–29.0 fps. [Timings](../performance-table.md#december-10-2026--clean-grain-edges-only-macbook-neo). No default or delivery change. |
| Dec 10 | Steve's edges review | **G kept as an off-by-default user switch** so Steve can test it more; it improved the lighthouse and other shown examples. **A, D and edge-tangent smoothing dropped** (no visible help). Next: cg-4 lands the G switch (CPU export/Proof + Grade, parity, Neon/Astra review), then the colour mottle round (B halo on the ROG logo to be rechecked there). |
| Dec 10 | cg-4 saved switch | **Stronger fringe repair** is off by default and saved under Clean edge fringes. Removed A from Grade and retired the G-only test flags. B/F remain test-only. Four native crops from the lighthouse and X-Trans RAWs remained byte-identical to the old recipe with the switch off. With it on, CPU/Grade worst ΔE2000 was 0.0133 mean / 0.0499 p99. CPU JPEG Ultra HDR Export and full-size Proof files matched exactly for both photos and passed the exact 1000-nit pre-encode ceiling. |
| Dec 10 | cg-6 Broad Mottle (`4427ca77`) | S advanced on its own. The CPU screen found better fine cleanup on all five flat crops, with broad cleanup better than N except on the table. N narrowed the blue edge and slightly reduced ROG spill, but weakened the red T* and changed the ISO 100 control, so it stayed offline. S retained 98.8% of the T* colour and left the ISO 100 and X-Trans Grade samples exact. The ROG shoulder stayed at 0.07310 red excess at 4 px and 9 px reach. The test-mode Grade endpoint gave at most 0.0148 mean / 0.0405 p99 ΔE2000 against CPU and unchanged stock on all 256,000 samples. [Review](../../../codebase/output/review/clean-grain-upgrade/mottle/index.html): 42 matching full-device Grade frames across seven spots at 100% and 200%. [Neo timings](../performance-table.md#december-10-2026--clean-grain-broad-mottle-macbook-neo): first 100% +127 ms, Splotches still about 30 fps with no fallback. No default or delivery change. |
| Dec 10 | cg-4 review + cg-4b fixes | Neon and Astra reviewed `dd186525`: GPU Export/Proof crashed with the switch on (delivery page missed `high-iso-gpu.js`, silent CPU fallback), on→off could leave a stale guarded frame, and the Grade check read a separate render. Fixed on `fix/clean-grain-stronger-fringe-review` and merged as `c41a89c0`: GPU Ultra HDR Export/Proof with zero fallbacks (SDR ΔE2000 0.0171/0.0562, HDR ΔE ITP 0.0241/0.0609, ≤1000 nits), presented-frame off→on→off check, tile/strip seam tests. Node 1,946 pass, Python 5,593 pass. Waiting on Steve to land the switch in the app. |
| Dec 10 | Steve's mottle review | **S (Broad Mottle) not strong enough.** It helps magenta mottle but is not close to High ISO. Next: cg-7 stronger colour mottle round (Neon and Astra push stronger variants on one shared CPU screen, then Sol ports the winner). Fringe switch landing still waiting on Steve. |
| Dec 10 | cg-8 stronger mottle (`3f33c82d`) | AW and CN both reach the test-only Grade endpoint and pass the five-crop 80% CPU screen. CN checks dark blue clumps against the wider tint. Its conspicuous cyan islands recede, but broad green/magenta clouds remain in the wide 200% body view. AW leaves a clear blue spot there. Red T* keep is 99.3% AW / 98.9% CN, and the dim ring keeps 88.9% / 89.0%. ROG spill does not grow. Worst CPU/GPU ΔE2000 mean/p99 is 0.01460/0.04046 AW and 0.01480/0.04027 CN. Stock bytes match across all 281,600 samples. [Review](../../../codebase/output/review/clean-grain-upgrade/mottle2/index.html): 64 full-device Grade frames at 100%/200%. [Paired Neo timings](../performance-table.md#december-10-2026--clean-grain-stronger-mottle-macbook-neo): cold Fit +3.86 s AW / +2.09 s CN, mostly repeated work in the wider overlap. Exact slider release remains around 48 ms, no fallback. No default or delivery change. |
| Dec 10 | cg-9 CN earbud speckles | The cg-8 blue-island override mistook the dark warm rim for blue relative to a wide tint contaminated by the lit logo. The local patch match now has to corroborate that tint. The two 200% samples changed from (67,0,0) and (30,0,0) to (24,6,2) and (7,0,0). The dark dots predate CN. Body and chair closure, red T* 98.9%, dim ring 89.0% and ROG halo passed. The new rim check passes on CPU and GPU, and the worst CN ΔE2000 mean/p99 is 0.01480/0.04027. Stock matches across 293,888 pixels. Recaptured only CN at all eight spots. [Grade review](../../../codebase/output/review/clean-grain-upgrade/mottle2/index.html) · [Neo timings](../performance-table.md#cn-earbud-guard-recheck): 7.20→7.11 s cold Fit and 917→898 ms Fit→100%, inside the timing-noise screen. Still test-only. |
| Dec 10 | cg-10 CN lettering surround | CN now estimates nearby plate colour without letting coherent ink vote. At 100%, red excess above/between the T* fell from 18.96/23.76 to 0.84/1.34 codes, and the stroke kept 96.2% of Current's red. The 4–30 px S ring fell from 7.94 to 1.80 codes of colour spread (High ISO 2.24) with unchanged blue ink. Current already has most of that ring noise. New T* and S checks pass on CPU and GPU, and the ROG rim and halo pass. Worst CN ΔE2000 mean/p99 is 0.01480/0.04193, with 528,992 switch-off pixels exact. Refreshed only the 16 CN frames. [Grade review](../../../codebase/output/review/clean-grain-upgrade/mottle2/index.html) · [Neo timings](../performance-table.md#cn-lettering-surround-recheck). No default or delivery change. |
| Dec 10 | cg-10b CN T* box seam | The old box-weighted ink surround made an abrupt, rectangular transition. A tapered Gaussian now feathers it, and CN reduces the weak magenta carried by patch matches only at the read-noise floor. At 100%, the horizontal/vertical chroma steps fell from 3.25/1.14 to 0.66/0.93 codes, with no added tile steps on CPU or GPU. Above/below/right of the old zone, R−G fell from 8.40/4.00/7.01 to 2.96/2.97/1.58 codes. High ISO is still cleaner above the letters. The T* stroke kept 96.2%, the dim ring 89.0%, and the S, ROG and flat-area checks passed. Worst CN ΔE2000 mean/p99 was 0.01480/0.04284 with all 766,560 switch-off pixels exact. Refreshed only CN. [Grade review](../../../codebase/output/review/clean-grain-upgrade/mottle2/index.html) · [Neo timings](../performance-table.md#cn-box-seam-recheck). No default or delivery change. |
| Dec 10 | cg-11 CN chair shadow colour | Grade replay of four revisions puts the regression at `73d28644`: scattered warm-fabric clusters seeded the lettering surround, which replaced the fabric colour with a near-neutral estimate. The existing wide guide now protects diffuse yellow-brown material above the noise floor. The registered 200% chair regained warmth (13.39 → 19.21 codes, Current 18.88) with less patch spread (7.60 → 3.83, AW 3.91) and no near-neutral patch (minimum 9.57). CPU/GPU hue and patch guards passed for chair, seat and body. The T* red clouds and plate seams, S ring, ROG and both camera-body pictures are unchanged, and seat and table changes are subvisible on the 200% flip. Worst CN parity 0.01480/0.04284 mean/p99 ΔE2000, 1,071,416 stock pixels exact. Refreshed only the 16 CN frames. [Grade review](../../../codebase/output/review/clean-grain-upgrade/mottle2/index.html) · [Neo timings](../performance-table.md#cn-chair-shadow-colour-recheck). Cold Fit stayed in tolerance. First 100% was +48 ms with no isolated cause, so Steve's hands-on check is next. No default or delivery change. |
| Dec 10 | cg-12 subtractive-only CN | T* red p99 7.75 → 3.44 codes at 100% (AW 5.07, High ISO 2.19), marked upper earbud rim cool gain 0, dim ring 89.1%, Grade plate steps 0.18/0.80 codes. Both routes cap per-pixel chroma, even during a live blend. Switch-off and stock delivery remain unchanged. The old chair minimum of 1.622 codes exceeds the maximum 1.590 the unchanged input can achieve under the cap. The chair, table and seat flat screens also miss their old broad/fine cleanup limits. Neo cold Fit 8.30 → 8.03 s and Fit→100% 984 → 998 ms, both inside the existing screen. No check was relaxed and no recipe was adopted. [CN before/after Grade review](../../../codebase/output/review/clean-grain-upgrade/mottle2/index.html). |
| Dec 10 | Steve's CN approval and cg-13 speed | **Steve approved the subtractive CN at `92538414` on all mottle2 views.** Retargeted chair CPU, GPU and Grade to the stock warmth/spread/coldest-patch screen. The three older additive CN flat closure targets now follow the approved subtractive chair, table and seat. CN shares patch reads and uses an 80 px halo. Worst captured ΔE2000 mean/p99 vs approved CN was 0.001391/0. Median paired CN overhead fell 2,244→1,330 ms for cold Fit and 372→268 ms for 100% on the Neo. The absolute Fit median did not improve on the slower control. Splotches still uses the same live blend. No default or delivery change. [Review](../../../codebase/output/review/clean-grain-upgrade/mottle2/index.html) · [Timings](../performance-table.md#cn-grade-speed-recheck). |
| Dec 10 | cg-14 CN saved switch (`b06e2e8e`) | Shipped only CN and its speed improvements as **Stronger mottle removal** under Color Splotches. Defaults on when no value is saved. Explicit off restores the `5c5c1324` Grade crop byte for byte. All 16 on crops matched the approved `2ff5d868` picture pixels exactly. Native worst ΔE2000 was 0.01480 mean / 0.04275 p99 with zero added chroma outside rounding allowance. Independent GPU Export and Proof passed with no fallback and matched file bytes. Pre-encode peak stayed within 1000 nits. Existing delivery policy is unchanged. Three Neo pairs measured a median 1.47 s extra at cold Fit and 249 ms at first 100%, with zero preparation during the held Splotches drag. [Timings](../performance-table.md#december-10-2026--shipping-stronger-mottle-removal-in-grade). |
| Dec 10 | cg-14b CN review fixes | Final Splotches compares against stock at the same strength, and Fit preserves the signed blend. The shared 112 px overlap takes the reproduced 3.23-code shadow seam below the one-code gate (GPU zero). Unfused GPU passed 119 and 125 dispatches with fused-equivalent results. At zero Evenness the CN luminance guide is unchanged from 1%. Corrected default-on renderer mapping and retired stale finished Library pictures without re-developing the scene. Off Grade still matches `5c5c1324` exactly. Across 16 on crops, worst ΔE2000 versus `1ab65bef` was 0.00155 mean / 0 p99. Worst native CPU/GPU agreement was 0.01479 / 0.04259. Both delivery switches hit the 1000-nit cap, matched CPU before encoding and changed actual codec inputs. Same-route Proof and Export were exact. No GPU fallback or held-drag tile work. [Neo timings and delivery diagnostic](../performance-table.md#december-10-2026--clean-grain-cn-review-fixes-macbook-neo). |
| Dec 10 | cg-14d signed-blend recheck | Grade prepared versus CPU delivery at 25/50/75% Splotches now has signed-shadow p99 ΔE2000 of 0.00575/0.00675/0.00870 (was 3.821 at 50%). Both use the stock chroma envelope and stay subtractive. A 9000×512 cold resident source completes the zero-Evenness guide on the Neo GPU. Tests catch a 96 px halo, missing fitted guide, undersized unfused slots, lost stock records at Fit, and a bypass of either delivery rendition. Grade off is still byte-identical to `5c5c1324`; the 16 enabled crops versus `2be02434` peak at 0.000408 mean / 0 p99 ΔE2000. Same-input native CPU/GPU worst 0.01479/0.04259, and synthetic Fit/native 0.06917/0.65039. CPU and GPU each changed HDR and SDR encoder inputs, with same-route exact Proof and Export, zero GPU fallbacks and a pre-encode peak no higher than 1000 nits. [Neo timings](../performance-table.md#december-10-2026--clean-grain-cn-signed-blend-recheck-macbook-neo). |
