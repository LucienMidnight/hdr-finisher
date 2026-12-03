# Sprint PRD — Real-Time Grading Consistency & Clean Grain Artifacts Lab v2

**Date:** December 3, 2026  
**Repository:** `/Users/stevenfuncke/HDR Finisher Tool/ai`  
**Active Branch:** `research/unified-multiscale-grade` (base HEAD `d2bfe722`, 10 local commits ahead of `3bf0a21c`; **DO NOT PUSH** to GitHub without Steve's explicit approval)  
**Target Hardware & Hard Ceilings:** MacBook Neo — Apple A18 Pro, 6 cores, 8 GB unified RAM, **4.0 GB strict whole-app physical footprint ceiling**, **2 GiB GPU preview budget**, `1408 × 794` points at 2× DPR locked Electron window, **100 GB** `codebase/output/` ceiling.

---

## 1. Executive Summary & Goals

Phases 0–4 and overnight Tracks 1–4 brought zoomed-in (`124.1%`) Exposure grading with Clean Grain + HSL + Detail + Portra 400 Natural up to **~20 FPS (`49–50 ms` median)**, fixed the zoomed HSL eyedropper cursor and pre-Film zoom-out flash/jump, cut Clean Grain `Color Splotches` release to **28 ms**, and brought **every** full-size Export & Proof route (including neutral GPU Proof) safely under **4.0 GB**.

Four concrete gaps remain before this branch feels consistently real-time and visually complete:
1. **Clean Grain Artifacts Lab v1 was visually invisible:** Measuring actual 8-bit sRGB PNGs in `codebase/output/review-clean-grain-specks-mottle/` revealed max changes of only **0–2 levels out of 255** for Background Mottling and Mono Specks, because over-timid filter vetoes strangled the effects AND the offline review skipped Steve's saved `.hdrf` grades (Film Look + Detail + HSL).
2. **Inconsistent full-control coverage:** We lack a post-multiscale matrix across *all* grading controls and zoom levels (`Fit`, `74%`, `100%`, `124%`) showing median FPS, worst-frame hitches, first-frame delay, settle time, and peak RAM.
3. **Mid-drag hitches (`115–505 ms`) & Fit cadence (`16–18 FPS` vs `20–30 FPS` target):** Occasional single-frame spikes still interrupt `50 ms` median drags, late sliders (Film Look, Color Grading, Vignette, Output Exposure) needlessly re-run upstream HSL/Detail/Locals, and Fit heavy stacks sit just under 20 FPS (with Finish/Presentation and Black Pro-Mist/Halation as primary Fit GPU costs).
4. **Clean Grain's own `Amount` slider & 42 MP Fit settle:** Native `Amount` runs at **~7 FPS (`143 ms`, `1.65 s` release)** and 42 MP Fit Clean Grain takes **4.54 s enable / 4.99 s Amount release** (`3.16 s` full-frame 86-dispatch/tile GPU solve + `0.92–1.26 s` full-frame calibration), well short of our **≤ 1–1.5 s** Fit target and **15–20+ FPS** consistency goal.

---

## 2. Hard Rules & Non-Negotiable Constraints

1. **Read `/Users/stevenfuncke/HDR Finisher Tool/ai/AGENTS.md` first** and obey every testing, memory, output-budget, and plain-language reporting rule.
2. **Never push to GitHub** without Steve's explicit approval. Every section gets its **own clean local commit** on `research/unified-multiscale-grade`.
3. **One heavy MacBook Neo GPU/RAM workload at a time:** This is an 8 GB unified-memory laptop. Never run concurrent Electron GPU tests or heavy 42 MP Python RAW scripts alongside Electron benchmarks.
4. **GPU lock wrapper (mandatory for every Electron/GPU run):**
   ```sh
   HDR_FINISHER_ELECTRON_WINDOW_SIZE=1408x794 TMPDIR=/tmp .venv/bin/python tools/gpu-run-lock.py --label <name> -- ...
   ```
   executed from `/Users/stevenfuncke/HDR Finisher Tool/ai/codebase`.
5. **Never relax any ceiling or tolerance:** 4.0 GB whole-app physical footprint, 2 GiB GPU budget, HDR ceiling ≤ 1000 nits, Proof byte-identical to Export on GPU and CPU, zero tile/strip seams, zero new negative RGB channels, exact scene Y on colour-only passes, Canon flat brightness grain RMS ~0.998× (±15%), Sony ~1.045× (±15%), 16/16 fixed spots cleared, Micro Grain untouched.
6. **Zero stray processes & scratch hygiene:** After every section (and after any transient Codex 400 error!), check `ps aux | grep -E "Electron|uvicorn|gpu-run-lock"` and kill orphaned test runs before continuing. Keep `tools/output_size.py` ≤ 100 GB.
7. **Section 1 stays offline-only:** Do NOT ship new Clean Grain UI sliders during this sprint; Steve will inspect the updated visual review page first and decide which sliders to integrate next.

---

## 3. Model & Sub-Agent Orchestration Plan

Call `orchestrator_capabilities` once at the start of the new thread to verify exact provider/model/option IDs before invoking any delegate:
- **Pre-Sprint Plan Review (Section 0):** **Claude Opus 5.5 (`medium`)** (`claudeAgent` / `claude-opus-5-5`, `effort: "medium"`). Must review this PRD before any implementation begins. *(If `claudeAgent` is unavailable or rate-limited, report cleanly to Steve before substituting.)*
- **Implementation Sub-Agents (Sections 1–4):**
  - **Codex `gpt-6.2-sol` (`reasoningEffort: "medium"`, fast mode if supported by provider catalog)** for well-scoped harness/profiling, UI/caching/plumbing, and doc/test tasks.
  - **Codex `gpt-6.2-sol` (`reasoningEffort: "high"`, fast mode if supported by provider catalog)** for heavy/complex algorithm research (Section 1 filter tuning), WebGPU shared-memory shader fusion, Clean Grain cached calibration, and multiscale Film spatial effects (Sections 3–4).
  - *Capability note:* Check `orchestrator_capabilities` for Codex's exact fast-mode option ID (`serviceTier` / `fastMode` / etc.). As of `2026-12-03`, `codex` / `gpt-6.2-sol` exposed `reasoningEffort` and `cyberAccessProgram` only — if fast mode is not listed in `orchestrator_capabilities`, do **not** pass an invalid option key; note it explicitly to Steve and use the exact supported `reasoningEffort`.
- **End-of-Sprint Dual Independent Review (Section 5):**
  - **Claude Opus 5.5 (`medium`)** AND **Gemini 4 Neon** (`antigravity` / `gemini-4-neon`, `thought_level: "high"`) run independent senior reviews of the complete sprint diff (`d2bfe722..HEAD`).
- **Check-ins & resilience:** Schedule periodic check-in timers during long delegated runs (always kill active timers immediately when a task finishes or fails). After any transient Codex 400 error, check `git status` and kill any orphaned test processes before launching a clean continuation.

---

## 4. Ordered Sprint Sections (One Commit Per Section)

### Section 0 — Pre-Sprint Architecture Review (No Commit)
- **Reviewer:** Claude Opus 5.5 (`medium`).
- **Brief:** Review this PRD against the current codebase (`d2bfe722`) and `AGENTS.md`. Flag any ordering hazards, memory-budget risks on 8 GB unified RAM, GPU↔CPU parity pitfalls (especially around mid-pipeline caching, multiscale Black Pro-Mist/Halation, cached Clean Grain calibration, and workgroup-memory shader fusion), or blind spots in the Interactivity Lab design.
- **Outcome:** Incorporate concrete architectural guardrails into Section 1–4 delegate briefs (if any major scope conflict arises, keep changes strictly bounded and document the decision).

---

### Section 1 — Clean Grain Artifacts Lab v2 (Offline Research & Side-by-Side Review Fix)
- **Sub-Agent:** Codex `gpt-6.2-sol` (`high`, fast mode if available).
- **Scope:** Research-only (`codebase/tools/perf_prototypes/`, `codebase/output/review-clean-grain-specks-mottle/`, `docs/technical/research/`). Zero shipping app/UI edits.
- **Problem to fix:** v1 ([clean_grain_artifacts.py](file:///Users/stevenfuncke/HDR%20Finisher%20Tool/ai/codebase/tools/perf_prototypes/clean_grain_artifacts.py)) produced max 0–2 sRGB levels of change on Background Mottling and Mono Specks and skipped Steve's saved `.hdrf` grades.
- **Required Changes:**
  1. **Render through Steve's real saved `.hdrf` grades** (Film Look + Detail + HSL + Exposure + Denoise from `/Users/stevenfuncke/Desktop/noisy photos/P7310446.ORF.hdrf`, `DSC00786.ARW.hdrf`, `_DSC7970.ARW.hdrf`, `DSC05622.ARW.hdrf`), plus provide a toggle/view for **Graded (real app look)** vs **Ungraded lifted diagnostic** AND an **Amplified Difference Map (e.g., 8×–16× abs diff)** toggle on `index.html`!
  2. **Rebuild the three filters so `0% → 50% → 100%` makes a genuinely clear, eye-visible improvement** (while staying natural and detail-safe):
     - **Background Mottling:** Remove the self-defeating `dc_scale = 0.055` 4th-power choke and `1 - ramp(|band|, 0.05, 0.12)` veto. Use true coarse chroma separation (32–160 px at 1/4 & 1/8 scale) guided by **luma structure + long coherent colour edges** (not suppressing visible low-frequency colour clouds on clean shadows, mid-tones, skies, or walls!). Keep zero scene-Y change and zero new negatives.
     - **Color Specks:** Detect both **1-pixel AND 2×2 / 3×3 multi-pixel demosaiced chroma specks** (e.g., 5×5 / 7×7 neighbourhood comparison so adjacent pixels inside a 2–3 px colour speck don't trigger the edge-continuation veto!) while preserving real long coloured edges (red `T*` lettering, coloured signs, lips/eyes). Keep zero scene-Y change and zero new negatives.
     - **Mono Specks (Dark & Light):** Remove the blanket chroma/shadow/bright kill-switches (`chroma > 0.095`, `surround < 0.007`, `bright > 0.18`) that zeroed out Olympus sky & Canon dark scenes! Implement an authentic dark-speck and light-speck impulse filter (e.g., directional 4-axis rank/second-nearest-neighbour outlier test in log/VST luma, supporting both 1 px and compact 2×2 specks) with independent `Light Specks` and `Dark Specks` sliders so Steve can visually judge speck cleanup vs. star/glint/grain preservation on the Detail Safety tab!
  3. **Automated Visibility & Safety Gate (mandatory before finishing!):**
     - Assert **real visible 8-bit sRGB impact** at 100% on the target artifact crops (not just linear-space ratios that round to ±1 level in 8-bit!). Report actual 8-bit sRGB `max`, `p99`, `% pixels ≥ 4`, and `% pixels ≥ 8` alongside linear metrics!
     - Assert **0.0 (or float32-roundoff) tile-overlap seams** across 4/8-aligned joins, **0 new negative channels**, **exact scene Y** on colour-only passes, **flat brightness grain RMS** within ±15%, and clear honest measurements on **Red `T*` lettering, stars, lighthouse, foliage, and skin**.
  4. Update `docs/technical/research/clean-grain-specks-mottle-2026-12-03.md` with honest v2 results and slider recommendations, verify every tab/state in `index.html` via `verify_artifact_page.cjs` (0 broken images, 0 console errors), confirm fast Node/catalogue/prototype tests pass, check `output_size.py` ≤ 100 GB.
- **Deliverable & Commit:** Separate local commit on `research/unified-multiscale-grade` (`Section 1: Rebuild Clean Grain specks & mottling offline review with real grades and visible filter range`).

---

### Section 2 — Full-Control Interactivity Lab & Hitch Profiler (Baseline Matrix)
- **Sub-Agent:** Codex `gpt-6.2-sol` (`medium`, fast mode if available).
- **Scope:** Build a clean, repeatable MacBook Neo interactivity profiling driver (e.g. `codebase/tests/performance/grade-realtime-matrix.js`) + visual HTML heatmap report (`codebase/output/review-realtime-matrix/index.html`, compact < 5 MB) + baseline docs.
- **Matrix Coverage (on curated `DSC05622.ARW` 42.4 MP with realistic heavy stack: Clean Grain + Global HSL + Detail + Local + Film Look):**
  - **Zoom levels:** `Fit`, `74%`, `100%`, `124.1%`.
  - **Controls (drag gestures + settle):**
    - Base/Tone: `Exposure`, `Shadows` (or `Contrast`), `Luma Curve`
    - Global HSL: `Saturation`, `Edge Feather` (wide 48 px)
    - Detail: `Texture`, `Clarity`, `Sharpen`
    - Local Adjustments: `Local Exposure` / `Local Clarity` / `Local Mask fan`
    - Film Look: `Print Contrast`, `Black Pro-Mist`, `Halation`, `Film Grain` (Portra 400 Natural active)
    - Late Stage: `Vignette` / `Color Grading`
    - Clean Grain: `Amount`, `Color Splotches`, `Small ↔ Large`, `Fit Enable`
    - Overhead comparison: `Scopes (Histogram) Open` vs `Scopes Collapsed`
  - **Metrics per cell:** median draw interval (ms & FPS), p95 & **worst-frame hitch (ms)**, first-frame delay (ms), release-to-exact (ms), live draw count, peak whole-app RAM (GB), and **hitch attribution** (which internal wait/stage caused each >100 ms hitch: GPU wait, memory admission, scratch resize, upstream recompute, scope readback, etc.).
- **Deliverable & Commit:** Separate local commit (`Section 2: Add full-control real-time interactivity lab and MacBook Neo baseline`).

---

### Section 3 — Hitch Elimination, Mid-Pipeline Checkpoint Cache & Fit / Film Spatial Speedup
- **Sub-Agent:** Codex `gpt-6.2-sol` (`high`, fast mode if available).
- **Scope:** Guided directly by Section 2's heatmap & hitch attribution, eliminate the biggest consistency bottlenecks across grading:
  1. **Eliminate mid-drag `150–505 ms` worst-frame hitches:**
     - Audit `waitForSubmittedWork()`, `admitGradeMemory()`, scratch reallocations, and scope/histogram triggers during active slider drags. Stabilize drag scratch graphs and defer non-essential drains/census waits until pointer-up where safe (never relaxing the 4.0 GB / 2 GiB caps!).
  2. **Bounded Mid-Pipeline Checkpoint Cache for late sliders:**
     - Cache the upstream graded image right before late stages (Film Look / Color Grading / Vignette / Output Exposure) — tracked in `gpuAllocator`, pinned only while active, evicted automatically under memory pressure — so dragging late sliders skips recomputing Global HSL, Detail, and Locals and hits **25–60 FPS**!
  3. **Fit Presentation + Multiscale Film Spatial Effects (`Black Pro-Mist` & `Halation`):**
     - Audit the #1 Fit pass (**Finish & Presentation**) and live Scope overhead during Fit drags to lift Fit heavy stacks from **16–18 FPS → 20–30 FPS**.
     - Where justified by Section 2's timings, move **Black Pro-Mist** and/or **Halation** wide blurs onto the shared frame-aligned multiscale pyramid (matching CPU Export/Proof within strict HDR ΔE ITP / SDR ΔE 2000 tolerances, 0 tile seams, byte-identical Proof = Export!).
- **Required Verification (all under `gpu-run-lock.py`):**
  - Re-run the Section 2 Interactivity Lab matrix and compare before/after FPS, worst-frame hitches, and peak RAM.
  - `tests/grade-film-spatial-parity.js` (exact pixel match, ≤ 4.0 GB), `tests/performance/grade-heavy-zoom.js` (0 blank/stale/lone-patch, ≤ 4.0 GB).
  - Full `tests/hsl-selection-delivery.js --all` (Neutral, Global HSL, Local, Detail, Clean Grain — ALL ≤ 4.0 GB, Proof = Export byte-identical, ≤ 1000 nits, GPU/CPU ΔE passing).
  - Full fast suites: `node --test tests/*.test.js`, `node tools/test-catalogue.cjs --check`, `TMPDIR=/tmp .venv/bin/python tools/test-python.py`.
- **Deliverable & Commit:** Update `performance-table.md`, `2026-12-02-mac-interactivity-audit.md` (or new `2026-12-03` audit), module docs; separate local commit (`Section 3: Eliminate mid-drag hitches, add mid-pipeline checkpoint cache, and speed up Fit/Film spatial`).

---

### Section 4 — Clean Grain Real-Time Sliders & 42 MP Fit Speedup
- **Sub-Agent:** Codex `gpt-6.2-sol` (`high`, fast mode if available).
- **Scope:** Close the last two real-time gaps (**42 MP Fit `4.54–4.99 s` → target `≤ 1.5–2.0 s`** and **Native Clean Grain `Amount` `7 FPS / 1.65 s` → target `15–20+ FPS` / `< 0.5 s` settle**) with **ZERO visual regression** on Variant A quality:
  1. **Instant Full-Frame Evenness Calibration (`0.92–1.26 s → < 50 ms` on slider drags):**
     - Compute and cache a compact per-photo band-energy / variance summary once when Clean Grain activates on a photo (independent of `Amount`, `Luminance`, `Color Noise`, `Detail Recovery`, `Grain Evenness`).
     - Recalculate exact full-frame `fit[0]` and `fit[1]` directly from that cached summary on every slider move — strictly verified against the exact Canon (~0.998×) & Sony (~1.045×) flat brightness grain gate and 16/16 fixed spots! (Never fall back to the rejected 31%-grain sampling shortcut.)
  2. **Workgroup Shared-Memory WGSL Fusion for Split-Resolution Clean Grain (`86 dispatches/tile → ~14–24`):**
     - Fuse separable `b3`/box/energy/gain/delta/guide passes using `var<workgroup>` shared memory in WGSL (`webgpu-shaders.js`, `webgpu-preview.js`) to cut DRAM round-trips across 64 Fit tiles and native viewport tiles, bringing Fit GPU reconstruction (`3.16 s` today) much closer to our Phase 1b `~300 ms` hardware ceiling!
     - Keep CPU `denoise_clean_split.py` and WebGPU in exact parity (odd-edge tiles, zero seams, GPU↔CPU ΔE well inside tolerance).
  3. **Interactive `Amount` drag responsiveness (lab-verified):**
     - Measure native `Amount` drag with #1 + #2 first; if live drag cadence is still below 15 FPS, prototype & test endpoint-blended live `Amount` preview (`0% ↔ current/100%`) during pointer drag snapping to exact Wiener on release — keep ONLY if release settle is fast (< 0.4 s), has no jarring visual pop, and stays strictly under 4.0 GB / 2 GiB!
- **Required Verification (all under `gpu-run-lock.py`):**
  - Marked Canon/Sony flat brightness grain (~0.998× / ~1.045×) + 16/16 fixed spots + 0 new negatives + exact scene Y + 0 tile/strip seams.
  - `tests/denoise-adaptive-parity.js`, `tests/grain-large-photo-parity.js` (50 MP 8/8 checks, ≤ 4.0 GB), `tests/full-tier-denoise.js`.
  - `tests/hsl-selection-delivery.js --clean-grain` & `--clean-grain-sdr-only` (Proof = Export byte-identical, ≤ 1000 nits, ≤ 4.0 GB).
  - `tests/performance/grade-heavy-zoom.js`, `tests/grade-film-spatial-parity.js`, re-run Section 2 Interactivity Lab matrix, plus full Node + Python + catalogue suites.
- **Deliverable & Commit:** Update performance docs & audit; separate local commit (`Section 4: Accelerate Clean Grain calibration and fuse WebGPU workgroup passes`).

---

### Section 5 — Dual Multi-Model Final Review, Remediation & Steve's Electron Test Handoff
- **Reviewers (parallel read-only audits of `d2bfe722..HEAD`):**
  1. **Claude Opus 5.5 (`medium`)** — deep architecture, GPU/RAM lifecycle, parity, and subtle edge-case audit.
  2. **Gemini 4 Neon** — independent second-opinion audit covering shader correctness, memory ceilings, test honesty, and user-facing regressions.
- **Remediation:** Fix any confirmed High/Medium findings cleanly in a separate local commit (`Section 5: Address Opus and Gemini sprint review findings`), re-running every touched verification gate + fast suites + `tools/output_size.py` ≤ 100 GB + confirming zero stray test processes.
- **Final Handoff to Steve:**
  1. Launch a **detached HDR Finisher Electron window** on HEAD (`nohup env -u ELECTRON_RUN_AS_NODE ./node_modules/.bin/electron . >/tmp/hdr-finisher-manual.log 2>&1 &` from `codebase/desktop`) so a T3 server restart cannot close Steve's window!
  2. Present an inline visual before/after sprint scorecard (`html_preview` → `html_render`) + clickable links to:
     - **Section 1 Clean Grain Specks & Mottling Review Page v2** (`codebase/output/review-clean-grain-specks-mottle/index.html`)
     - **Section 2–4 Real-Time Interactivity Heatmap** (`codebase/output/review-realtime-matrix/index.html`)
     - Updated performance table & audit docs
  3. Provide a **clear, itemized hands-on test checklist** for Steve to walk through in the open Electron window (covering every fixed/accelerated area from last night + today's sprint), and ask for his approval before pushing `research/unified-multiscale-grade` or integrating any Section 1 sliders!
