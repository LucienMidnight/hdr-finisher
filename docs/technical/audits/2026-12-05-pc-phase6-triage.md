# Windows PC Phase 6 triage — December 5, 2026

The original focused check at `db495b73` was **NOT READY**. All 131 drivers finished in 179.7 active runner minutes: 108 first-attempt passes, two retry passes, 20 non-timeout failures and one timeout. That receipt is unchanged by individual rechecks. The release runner's exact-message registry classified none as registered known failures. The product classifications below use stronger contextual evidence where available. No result was demonstrated to originate in `33e1f92a..db495b73`. Twelve individual checks later passed with test-only or fixture corrections, and nine original failures remained unresolved at that point. These rechecks are not a new focused release verdict.

Windows PC, AMD Ryzen 5 7600, RTX 4070 Ti with intermittent invalid GPU results, 2560×1440 window and the same 6.0 GB setting. All real-app tests held the shared lock. The three protected project hashes stayed unchanged. See the [Phase 6 module baseline](2026-12-05-pc-phase6/summary.md). Receipts are in `codebase/output/release-checks/2026-12-05T08-24-32-785Z-e66f6b35786b123e8a53/` and `codebase/output/audits/2026-12-05-pc-phase6/`.

## 21 release failures and two retry passes

**Test only** means the app, rendered pixels, output files and saved grades/presets are unchanged. **Approval** means the proposed product choice may change a picture, saved data or behavior. No numerical check, deadline, limit, budget or agreement was relaxed. When the trace stops at a symptom, the row separates that verified stopping point from the unproven underlying cause. Class **b** means a documented limitation or a failure mechanism verified to predate the tested commit range. Class **c** means the regression origin is unproven, even if the stopping point was reproduced. No class **a** failure was demonstrated. The original runner counts and exact-message categories are separate from this triage.

| Check | Root cause and evidence | Proposed disposition and effect |
| --- | --- | --- |
| RAW Pixel Cleanup Delivery (b) | **Hardware exposed by test route.** Both attempts stopped at `HDRLibraryGpuRaw.liveScene` with 2 and 7 impossible Edge Colour pixels. This is the GPU-only entry, below `HDRLibraryScenes.load`, which owns the real CPU recovery. The test never measured that recovered scene. | Use real Library scene orchestration. On the opted-in PC only, require one typed bad-result rejection, a CPU completion for the same photo/size and the existing full-frame, bright-percentile, delivery and UI gates. Strict by default. Test only. |
| SDR Linked Render (c) | The first original attempt completed 0-1 preview and direct, then stopped before a result for 0-1 tiled. The old driver logged only after the GPU and CPU check. It also shared a device-wide validation stack with live Grade work. The exact 900 s wait was not reproduced. | Dedicated test GPUDevice now runs identical production render paths without the live Grade scheduler. Staged render, validation, readback and CPU-comparison breadcrumbs remain. All 24 comparisons passed with worst mean 0.0417 and p99.9 0.1404 against unchanged 1 / 3 guards. No production rendering or deadline changed. |
| JPEG XL High Fidelity (c) | Both original startup receipts stall at Python runtime (45.441 and 45.395 s), before the first program phase or a codec assertion. The test capture hook eagerly loaded NumPy and the exporter stack in sitecustomize, outside startup phase reporting. The exact cause of the original slow import is unproven. | The unpackaged sidecar now installs instrumentation after monitored backend imports; only the batch worker installs it at interpreter boot. A helper-process regression checks no numerical backend loads and no capture is created at ordinary Python startup. Isolated before and after rechecks passed in 52.4 s and 57.4 s, including Quick and batch captures, fidelity, ceiling and Proof checks. No deadline or codec change. |
| Grade Panel Order (b) | **Stale test.** Line 19 pins the Mac's 1408×794 viewport on every platform. The PC correctly opened at 2560×1440. Since the original Grade order check, standalone Bloom was intentionally added after Film and before Vignette (`319e380f`). | Assert the configured exact-size viewport and the complete approved module order including Bloom. Keep the before/after SHA-256 checks. Test only. |
| HSL Selection Engine (b) | **Product exactness defect / known Windows CPU mismatch.** `hsl_selection_fixture.py:68` rejects independently prepared tile interiors before Electron. Both attempts differed at 158/1800 weights, max 1.49e-8. This was the alternate-origin CPU filter mismatch, not a GPU failure. | Regional filters now keep the whole frame's column positions in bounded compact rows. The locked GPU/CPU driver passes with zero tile or band seams. Whole-frame arithmetic is unchanged. |
| Control Panel Polish (c) | Both original attempts saw main Grade controls shrink from 304 to 289 px when Tone Range triggered the native scrollbars. | Fixed with the approved permanent 15 px track. At 2560 × 1440, all ten checked surfaces had identical content widths with and without overflow. The painted track stayed visible, and the two arrows and thumb only painted when needed. All three Grade modes kept 321 px of content width. Workspace alignment passed in three themes with native scrolling, and Retouch Transfer passed. Fit and overflow screenshots are under `codebase/output/control-panel-polish/`. |
| Overlay Backlog (b) | The old check required a cold picture during a Grade drag. The existing foreground ticket protected a moving drag but expired while the pointer was held still. | Fixed using the same ticket. The retained tile stayed visible, cold work yielded during movement and while held still, and it caught up in 2.77 s after release against the 10 s gate. Grade's first visible feedback was 11.3 → 11.2 ms and p95 frame gaps 151.5 → 155.5 ms (+2.6%, within the existing 5% timing noise). Both runs painted 200 frames. Backend growth was 25.0 MB against the unchanged 2 GiB cap. All 39 stale requests yielded to the latest overlay. 70 Node and 83 Python scheduler/picture tests passed. |
| Desktop Electron Smoke (b) | **Stale and racing test.** Attempt 1 counted zero built-ins immediately after opening an asynchronously loaded popup; retry loaded them and then rejected the old Clean Cinema description. `319e380f` intentionally changed the text with removal of Lens Filter. The actual stock and paper assertions remain the useful result checks. | Wait for the popup's rows, still require exact built-in count, no Delete controls, and the same applied stock/paper/full recipe shape. Assert the current intended description. Test only. |
| Proof Grade Diagnostic (b) | **Stale test.** Target peak is already nested under the closed Simulate a display disclosure at `33e1f92a`. Both attempts failed before generation. The script also waits for an eager simulation and an old `hdr` button that no longer exist. Current user guide and passing Proof Size check separate Auto/Force SDR from simulation on request. | Open disclosure explicitly, verify decoded Auto and Force SDR use the exact same delivered artifact, then request a 1000-nit simulation of that artifact and capture it. Keep both formats and protected project relink/decoding checks. Test only. |
| Export Presets Interaction (b) | **Stale test.** `15793531` explicitly preserves the full Q88 Ultra HDR Web Default. `export-ui.js` and Export and Proof PRD agree (Q85 SDR base, 4:2:0, full Q88 gain map). The driver still asserts Q90 from the older brief. | Change only the stale exact expected value to 88. Keep other values and preset workflow checks. Changing the product back to 90 would alter delivered bytes/preset behavior and is not proposed. Test only. |
| Grain Sampling (b) | **Stale test.** The driver calls removed WGSL `grainCount(float)`; `df61535f` replaced it with production `grainCountU` over the same 24-bit hash. Both fail shader compilation before checking packed values or reduced RMS. | Call the production integer helper. Keep exact NumPy packing comparisons and every existing RMS bound. If any genuine numeric difference remains, keep it failing and obtain approval before any image change. Test only. |
| Library Exposure Culling (b) | **Missing setup fixture.** It originally silently browsed hard-coded `output/test-photos/badminton-42mp`, absent in this worktree, then waited 120 s for the first original canvas. The originals are available but are not a pristine substitute: on recheck the selected DSC07254 has a saved sidecar and the backend explicitly chose the edited development route, rather than the required camera picture. The old test also hardcodes two separate copied Canon paths in `--canon`. | Allow an explicit existing RAW folder, fail fast for absent inputs, and reuse the established RAW-only comparison copies for Canon, leaving the curated originals and their sidecars read-only. Restore the documented shared RAW-only cache once and never rewrite originals or grades. Setup/test only. |
| Library Focus Camera (b) | **Missing setup fixture.** Correctly refuses the same missing badminton staging folder. The original folder is not a pristine substitute. The first recheck reached Single, then hit the same 120 s camera-only wait as Exposure after selecting the existing edited photo. | Use the restored shared RAW-only cache and keep every navigation, no-development, and delayed-refinement assertion. Setup only. |
| Library Grade Saving (b) | The Autosave-off close path skipped an already-known conflict and displayed the ordinary Unsaved changes prompt. | Fixed. Real Electron Close shows Grade changed elsewhere first, without an ordinary Save button. Cancel leaves the same dirty draft and the external file byte-identical. 23 Grade and transition unit checks and 51 backend grade checks passed. |
| Local Adjustments Interaction (c) | The old driver did not classify proxy-stream at all. It also treated every same-revision regional abort as fatal, even if a complete current picture had taken over. In the transport, a replacement could actually inherit a cancelled same-key upload until the retiring owner exited. | Source transport shares only a live flight and cannot remove its replacement when the old owner exits. Regression covers both signal abort and a superseded owner, and checks received pixels. The complete driver passed in 26.2 s. It still rejects same-source cancellation without a matching exact, visible, complete picture. |
| Sharpen Blur Reference (b) | **Stale shader harness.** Its vertical test pass binds the original RGBA source at binding 0; `detailBoxSample` reads the packed horizontal result from binding 0 for vertical. For sigma 0.3 it reads original alpha plus raw blue near 1 instead of expected −12 log luminance (error 13.000244). The actual packing works on separate horizontal/vertical inputs. | Bind the real horizontal result and use named current shader parameters. Keep every CPU fixture, edge case and the 0.00002 bound. Test only. |
| Tiled Direct Parity (b) | The 12 downstream Local rebuilds really receive changed input after the Global Clarity radius edit. The current exact Texture graph needs half-grid pooling and horizontal and vertical Texture, plus the Sharpen horizontal and packed vertical passes. The unchanged Global cache correctly hits. This is 12 ? 5 physical passes, not duplicate requests or a counting bug. | Open. A two-pass implementation needs exact fusion of real work, including prior half-float rounding, frame-edge clamps and the current texture sampler. Validate intermediate pixels and device time before replacing the kernels. Do not drop Texture passes, relabel dispatches, accept different pixels or raise 24. |
| Library Grade Paste (b) | **Stale test.** Both attempts see 12 visible SDR groups where the old test hardcodes 11. Standalone Bloom was intentionally added before today's range. The linked layout still hides SDR groups. | Pin exact 12 groups and Bloom's presence separately in independent SDR, exact zero in linked mode, and retain the compact dimensions and actual save/undo checks. Test only. |
| Library Live Picture (c) | Strict fresh readback reproduced 1.278 mean / 4.655 p99.9 SDR ?E. Variant checks first diverged when Denoise was enabled, before Film or encoding. The test comparator denoised the ACES scene but then graded the untouched authored SDR reference. | Give each lane its own same-key canvas capture. Compare with the production CPU lane-source and Denoise filter selection, as used by Library CPU and export. All original photos and six cumulative variants pass. Edited SDR is 0.03390 mean / 0.07424 p99.9, with unchanged limits and product pixels. |
| Library Export Live Tiles (b) | **Hardware and a separate throughput contract.** The guard rejected a real SDR anchor (5.998e36) and, on the retry, 249 nonphysical finished HDR values (max 7.125e37). The job reported a completed CPU file, but the old test requires the GPU route before measuring retained tiles and its 5% paired budget. Today's intentional guard made the pre-existing hardware issue visible to that assertion. | Apply the PC allowance only to proven safety-rejection → CPU output and log it. Preserve the completed-file, retained-tile/no redraw and 5% throughput gates; compare same-renderer timing on a known-good card if the fault makes the pair incomparable. No new tolerance. |
| Edge Colour RAW (b) | **Hardware exposed by test route.** The two attempts rejected 2 and 3 impossible Library GPU pixels. This driver shares the RAW Cleanup Delivery route and independent CPU comparisons. The synthetic Edge Colour GPU driver passed. | Same deliberate, validated CPU-recovery case as RAW Cleanup Delivery. Do not treat missing rejection, compilation, timeouts, device loss or mismatched CPU pixels as passing. Test only. |
| Tone Preview Overlay, flaky (c) | The forcing test injected synthetic generations 500/501 while the real Grade coordinator could still accept generation 1. Cancelling the drag scheduler does not drain that coordinator. The original failing generation was 1, not 500. | Drain both Grade lanes first, fail if either synthetic frame is overwritten by live work, and keep the exact latest-frame and release assertions. Locked Windows recheck passed in 68.6 s (includes lock wait). Product pixels and interaction unchanged. |
| GPU Delivery Smoke, flaky (c) | Original attempt hit a Node Playwright edit-state socket hangup between case comparisons. The request used Playwright?s keep-alive pool against Uvicorn?s five-second idle-close window. There is no evidence of a backend exit or a bad GPU frame at that point. | Read the current document through the renderer?s authenticated fetch, then keep the checked revision PUT and every delivery gate. Locked Windows smoke passed all cases, including forced validation rejection with correct CPU recovery and authored SDR Proof identity. No internal retry or product change. |

## Grade audit, Film checks and runner recovery

| Configuration / issue | Evidence and class | Proposed disposition and effect |
| --- | --- | --- |
| Typical Fit and large Fit: Tone | The original disjoint waits did not report their failing predicate. Both reruns after Local completed with resident preparation, and fresh Tone-first runs produced actual cold samples. | Both rows complete. Cold ON settled in 2.12 s (typical) and 4.25 s (large), with the original deadline. Keep diagnostics for exact-frame identity, Denoise readiness and queue state. No timeout reproduced and no product fix claimed. |
| Typical Fit and large Fit: HSL | The audit scrolled the SVG into view but its actual move handle could still be blocked by sticky panel chrome. The initial rechecks then exposed the same driver assumption on the Tone Exposure probe. | Center the actual SVG handle and center an obstructed control before timing. Still require the real pointer target and prove the saved range moved. Both full rows now pass with five range samples. No component-layout change. |
| Typical Fit and large Fit: Local | The tool selected a draft before the animation-frame update armed the brush overlay. | Wait for the actual editing overlay at Fit, then hit-test and exercise the same normalized brush stroke. Both 12-step rows complete, including saved stroke coordinates, without an app behavior change. |
| Large Fit: Micro Grain memory and latency | The GPU Bayer source endpoint deliberately refuses applied lens correction. Of the 39.37 s cold CPU time to a current picture, the backend measured 5.994 s preparation, 30.234 s native reconstruction, 0.836 s lens correction, and 1.262 s reduction. Fit Amount peaked at 6.195 GB (5.290 GB before a drag). Independent process maxima were 4.144 GB backend and 1.448 GB GPU process. | Optimize exact CPU reconstruction, not the 0.836 s lens stage. First budget the native float RGB assembly and live tile workspaces against fresh existing whole-app headroom, then reduce concurrent scratch without changing tile boundaries or values. If that costs too much latency, prototype streaming the existing Lensfun and resize samples without retaining a second full RGB plane. Verify byte-exact reduced output on the same photo and leave the allowance unchanged. No memory or speed fix adopted yet. |
| Full-size and reduced Film Grain delivery | Both separately requested checks passed untouched, including finished CPU/GPU agreement, within-renderer exact full Proof/export bytes and the ceiling matrix. Reduced CPU JPEG XL decoded at 1009.607 nits, within the existing 1% encoder allowance. Mist is absent, so its old controls and tests are not applicable. | No change to Film output or HDR checks. Preserve the three-codec evidence. The independent Grain Sampling compile issue is triaged above. |
| Release restart / Windows state checkpoints | The initial interrupted RAW attempt's log also contains a Node semispace allocation failure. Its trigger is not established. Two later checkpoint renames threw Windows EPERM while a monitor had the live state open. With log-only monitoring, the same worktree completed from checkpoint. Only owned test Electron trees were stopped. | Treat active checkpoints as write-only to external monitoring on this volume. Retain receipts, check ownership before resuming, and keep health monitoring on append-only logs. No deadline, heap or retry changes. |

The three error rows in each Fit run caused both Fit drivers to exit 1.
The other audit configurations and both standalone Film checks exited 0.
November 29 has no matching module JSON. See the baseline report for the
contextual comparison with that handover.

## PC allowance implementation

Steve's decision is recorded in [AGENTS.md](../../../AGENTS.md#when-a-check-fails)
at 092253f7. The Windows machine settings use
**allowGpuSafetyFallback = "verified-cpu"**. The explicit string works with
older readers of the shared file, and the override used by this worktree
sets the same option. An absent/false flag, a non-Windows platform, an
unrecognized error, an uncorrelated or retried rejection, and a missing
CPU completion cannot qualify. The runner logs matching typed CPU notes
with driver, attempt, event, count and reason in both summary formats,
without overriding the driver exit status. Application error handling is
unchanged.


## Independent Windows rechecks

The original release receipt is unchanged. Each recheck used a separate GPU
lock and disposable app profile. Logs and exit receipts are under
`codebase/output/pc-phase6-rechecks/`.

| Check | New observation |
| --- | --- |
| Export Presets Interaction | Pass (17.1 s). Exact JPEG gain-map quality was Q88 and the other preset assertions remained in force. |
| Grain Sampling | Pass (9.1 s). The production integer count compiled. Exact packed values and reduced RMS passed. |
| Sharpen Blur Reference | Pass (10.1 s). The vertical pass read the real packed horizontal output and met the original numeric bound. |
| Grade Panel Order | Pass (21.1 s). Exact configured 2560×1440 viewport, full approved order, and unchanged rendered test-pattern hashes. |
| Library Grade Paste | Pass (36.2 s). Exact independent count including Bloom and linked hidden groups. |
| Desktop Electron Smoke | Pass (27.2 s). Exact loaded preset count and selected Clean Cinema recipe/label. |
| Proof Grade Diagnostic | Pass (32.1 s). Both AVIF and Ultra HDR JPEG decoded the same Delivered artifact in Auto and Force SDR and requested the explicit 1000-nit simulation. |
| Library Export Live Tiles | Pass with five verified CPU recovery notes in 226.8 s. Two invalid SDR Peak Fit anchors and three finished HDR guards (247, 124 and 122 samples) were followed by completed nonempty CPU exports. Both paired pages used the same renderer for each photo (two CPU pairs and one GPU pair). Tile retention, no redraw, and the original +5% gate passed (+3.14%, 26.582 s closed vs 27.418 s open per photo). This does not qualify three native GPU pairs on a known-good card. |
| Library Focus Camera | Pass (31.2 s) on the restored forty RAWs, DSC07147–DSC07186 without sidecars. First Focus was 0.818 s. Nine distinct next-photo steps, delayed native refinement and no development all passed. |
| Edge Colour RAW | Pass with one verified recovery (184.8 s). The Sony GPU guard rejected nine bad pixels. Its restored Library CPU scene passed whole and bright-region SDR and HDR comparisons (HDR whole mean 0.0200, p99.9 0.0603 ΔE ITP). Canon used GPU. Both Proof/export files matched exactly and decoded peaks stayed below 998 nits. |
| RAW Pixel Cleanup Delivery | Pass with one verified recovery (198.8 s). Six invalid Sony GPU pixels were rejected, and the resulting Library CPU scene passed all original whole and bright-region comparisons (HDR whole mean 0.0200, p99.9 0.0603 ΔE ITP). Canon used GPU. Proof/export were byte-identical and both peaks were below 996 nits. The UI made one combined re-development after applying the stored draft. |
| Library Exposure Culling | Pass (22.2 s) on the shared RAW-only set and established two camera-only Canon copies. First Exposure after Focus took 1.386 s, next photos 1.036–1.441 s. Both Canon registered maps and PNG reads passed. Whole app peaked at 3.812 GB under the same 6.0 GB setting. |

The first new RAW check reached the genuine Library CPU recovery for one
invalid Sony Edge Colour pixel, but the next retained GPU scene had not been
published to the exact-pixel endpoint. Its 404 is a driver setup bug, not a
render mismatch. Publishing the retained scene uses the existing store
operation. The first new cleanup check rejected a Sony RAW transport sample
at 6.208736192736864e21 (half-float limit 65504); its otherwise successful CPU
route was not recognized by the first version of the tooling. The policy now
recognizes that exact typed rejection and checks the same CPU completion
and pixel comparisons. The second trial also exposed the one-attempt wrapper around the GPU rejection, which the tool now correlates exactly before accepting CPU completion. One is the count of the first offending sample
observed, because that guard stops scanning immediately. The final two RAW reports are in `codebase/output/edge-colour-raw/1796479224354/comparison.json` and `codebase/output/edge-colour-raw/1796479409091/comparison.json`. The final cleanup run hit Edge Colour rather than the transport guard, so transport acceptance is covered by the reproduced event shape and unit test, not another natural occurrence.

The RAW-only cache restored the original Exposure and Focus navigation conditions. Exposure then reached the Canon API assertion instead of timing out. Both curated Canon paths carry saved sidecars, and the API correctly returns no camera map for a graded source. The test now reuses the existing Library RAW Overlay copies without those sidecars, keeping its camera frame, PNG and app-memory checks intact. The full Exposure receipt is `codebase/output/exposure-culling.json`. Both Proof diagnostic screenshots and results are under `codebase/desktop/output/proof-grade-diagnostic/`.

The original release sampled more than 6.0 GB in Edge Colour RAW (6.347),
RAW Pixel Cleanup Delivery (6.321), HSL delivery (6.299), Library Codec
Native (6.123), Library Export Live Tiles (6.109) and Library Temporary
Recovery (6.034). Large Fit Micro Grain Amount sampled 6.195 GB. None
of these Phase 6 samples exceeded the existing 6.6 GB allowance.

The 6,346,964,992-byte release sample was the second Edge Colour RAW
attempt, profile QOxO8W, during Library development of DSC00264.ARW,
after the delivery turn and before the bad-pixel rejection. The sampled
GPU process charged 3.926 GB, main Python 0.958 GB, and the hidden delivery
renderer 0.054 GB. The broker reported no active grants and returned under
6 GB after about one second. Do not attribute it to Micro Grain, the hidden
renderer, or CPU fallback. Investigate overlapping GPU lifetimes and the
existing transfer/retirement handoff across delivery and Library admission.
The sample does not identify an individual GPU allocation.


## Full fast suites after the checks

Node passed 1,844 tests with one skip. Python parallel passed 5,402 with
65 skips and the same six pre-existing exactness failures. It reproduced
one HSL alternate-origin failure, one lens-corrected Micro Grain preview
failure and four Clean Grain tile/strip exactness failures. Python serial
passed 51 with one skip, including the Library helper and simulated spool
resource/deadline coverage. The current fast run found no additional
Python failure. Logs are under `codebase/output/pc-phase6-fast/`.

## Final implementation recheck

Node passed 1,846 tests (one skip). Python parallel passed 5,404 (65 skips)
with only the four known Clean Grain exactness failures listed below. The
serial phase passed 51 (one skip), including delivery spool recovery. These
are results from the combined worktree after the individual rechecks. The
three protected project SHA-256 hashes still match the original release
receipt. Logs are in codebase/output/pc-phase6-round-a and the two Fit audit
folders are codebase/output/audits/2026-12-05-pc-round-a and
codebase/output/audits/2026-12-05-pc-round-a-focused.

The December 6 fixes do not loosen any tolerance, memory limit, deadline
or agreement. The known-good Windows GPU qualification is still separate.

## Windows fast-suite exactness follow-up

- **HSL alternate origin and lens-corrected Micro Grain — fixed (`dcb4d089`).**
  Shape-sensitive rounding in `cv2.sepFilter2D`, not a missing halo or a lens
  mapping error. Disabling OpenCV optimized dispatch passed both checks but
  changed normal output. Instead, the window uses the whole-frame column
  layout in bounded compact bands, leaving whole-frame filters untouched.
  The Python HSL and all eight Micro Grain cases passed. The locked Electron
  HSL engine passed with exact CPU and GPU tile interiors and exact GPU
  band joins. A seven-shape comparison against `f3284e76` found zero changed
  whole-frame HSL weights (3,044,655) or Detail values (2,029,770).
- **GPU spool simulation — fixed (`89b05727`).** The original test could
  drop the exception from a failed delete and continue heartbeats for an
  unclaimed job (which intentionally has no render-idle deadline). Holding
  `request.json` open reproduced WinError 32, a surviving job and a blocked
  wait; the original interrupted run does not identify its conflicting
  handle. The replacement orders deletion and restoration with events,
  verifies uncached CPU fallback, then claims a new job and checks both exact
  result lanes. No app timeout or broker logic changed.
- **Four Clean Grain cases — original Round B diagnosis.** The first independent
  drifts are `rgb @ LUMA` / `adaptive @ LUMA` in `denoise_clean_split.py`
  and OpenCV's split B3 filter and `cv2.magnitude` dispatch (`denoise_grain.py`).
  The luma dot disagrees with the same input columns at a different array
  width, including with OpenCV optimization disabled. On a full-width strip,
  the first difference for Small/Fringes is in the coarse noise magnitude
  before the chroma lift, even though the input planes still match. One
  OpenBLAS and OpenCV worker did not fix it. Fixed-order contractions,
  B3 taps and magnitude passed all four exact assertions in a disposable
  experiment, but changed the normal CPU output below. The units are
  channel samples out of 570,678 and max absolute scene-linear difference.

  | Clean Grain case | Existing tile / strip mismatches | Samples changed by experiment in normal CPU render |
  | --- | ---: | ---: |
  | Small, Fringes on, Evenness 0 | 2,267 / 24 | 388,638 |
  | Small, Protect edges, Evenness .65 | 3,004 / 11 | 406,544 |
  | Large, Fringes on, Evenness 1 | 3,200 / 33 | 413,042 |
  | Large, Protect edges, Evenness .5 | 1,774 / 0 | 404,067 |

  Existing tile drift peaked at 3.73e-9. The experiment's maximum normal-path
  change was 4.47e-8 in each case. It did not measure encoded-file changes.
  None of the experimental code or altered outputs was adopted. The exact
  checks still fail and the Windows release triage still has open items.

### December 6: Clean Grain delivered output check

Steve approved a change of about 4.47e-8 in the CPU scene only if there was
no visible change. The candidate fixed all four exact tile and strip
checks, without modifying them (52 focused Denoise and delivery unit tests
passed, 16 skipped). The largest scene-linear difference was **2.98e-8**
in all four cases. Each case has 570,678 channel samples.

| Case | Scene samples changed | 8-bit SDR preview codes changed | 10-bit decoded HDR preview codes changed | Decoded gain-map HDR mean / p99.9 ΔE ITP |
| --- | ---: | ---: | ---: | ---: |
| Small, Fringes, Evenness 0 | 314,868 (55.2%) | 1 | 1,037 | 0.299 / 5.936 |
| Small, Protect edges, Evenness .65 | 342,498 (60.0%) | 0 | 1,149 | 0.318 / 5.744 |
| Large, Fringes, Evenness 1 | 351,106 (61.5%) | 2 | 927 | 0.360 / 4.902 |
| Large, Protect edges, Evenness .5 | 338,603 (59.3%) | 0 | 600 | 0.203 / 4.519 |

The SDR preview changed by at most one code, including the HDR-on-SDR
preview. Dithered 8-bit JPEG input changed at most three codes per image by
one level, but all four actual JPEG payloads and decoded samples matched
exactly with and without dither. Before AVIF encoding, 25–36 neutral HDR
YUV codes and 27–41 RGB PQ codes changed by one level. Actual decoded
10-bit HDR AVIF preview changed by at most three levels. A +4 EV HDR grade
on the same low-key fixtures gives the exported AVIF gain map real HDR
headroom. Each pair's decoded 10-bit SDR base matched exactly, but the
decoded HDR p99.9 exceeded the existing **3.0** gate. Control runs encoding
the baseline twice had byte-identical gain-map files and no decoded
differences despite up to 42 differing baseline float samples.

**Not adopted.** The candidate and all changes to pixels were removed.
The four Windows exactness failures remain open. The comparison script,
candidate diff and two receipts are under `codebase/output/` with
`compare-clean-grain` or `clean-grain-not-adopted` in their names.

### December 6: Where AVIF amplifies Clean Grain rounding

CPU-only replay on the Windows PC at `ac0934dc`, using the saved candidate
and bundled libavif 1.4.1 / libaom 3.13.2. No GPU work or fallback. This traces
the actual raised HDR delivery inputs, unlike the earlier neutral pre-encode
counts. The four 454 × 419 pairs differ by **65–81 HDR YUV samples by one
code** and **one to three SDR samples by one code**. Finished HDR p99.9 ΔE
ITP is at most 0.000037. Every repeat baseline file is byte-identical.

| Stage | Four Clean Grain pairs |
| --- | --- |
| SDR AV1 item, decoded SDR Y/U/V, ISO gain metadata and AVIF item properties | Exact in all four. No shift in gain min/max, gamma, offsets, headrooms or reconstruction dimensions. |
| Half-resolution 10-bit map before lossy AV1, read back through a lossless Q100 map | 94–118 of 143,010 samples differ, by at most 14 codes. Gain calculation and normalization have not spread the change across the map. |
| Same map after ordinary Q85 AV1 | 34,916–54,538 samples differ (24–38%), by up to 65 codes. Only the gain-map AV1 item changed. |
| Reconstructed HDR from Q85 / Q100 | p99.9 ΔE ITP 4.519–5.936 / 0–0.545. |

For the first pair, standalone AV1 encoding of each extracted Q100 map
recreated the exact shipping Q85 gain-map bitstream and decoded planes.
That reproduces the large difference without container metadata or HDR
reconstruction. Changing only HDR inputs reproduced the pair's 5.936
p99.9, while changing only SDR inputs gave 1.507. The amplifier is lossy
AV1 coding of the map (its prediction, transform, quantization and filter
decisions), not run-to-run randomness or pixel alignment. This does not
isolate a particular internal libaom mode decision. In the pinned
[libavif combine pipeline](https://github.com/AOMediaCodec/libavif/blob/v1.4.1/apps/avifgainmaputil/combine_command.cc),
gain-map quality is set after the map is computed.

The risk is not specific to Clean Grain or synthetic scenes. Two 640px
whole-photo renders from curated Sony `DSC04375.ARW` and Canon `IMG_0114.CR2`
with +2 EV in HDR, and an unchanged SDR input, were compared with their HDR
floats advanced by one float32 step. That changed 163 / 149 HDR YUV samples
by one code. Q85 p99.9 was **3.628 / 5.619** with unchanged metadata and
SDR. Q100 reduced that to **0.703 / 0**, with files **4.33× / 2.54×** as
large. These show exposure, not that every photo or every near-identical
pair will visibly differ, or a by-eye judgment.

Q95 lowers the four fixture comparisons to 2.084–2.466, but the Canon
photo still reaches 3.297. Q100 contains the measured gain-map amplification
in all six pairs; it cannot make different inputs identical or stabilize a
lossy SDR base. It changes Q85 baseline HDR by p99.9 **5.954–9.473** and
files by **2.54×–9.60×** across the six small replays. Keep it as a possible
opt-in codec trial, not a default or prerequisite for Clean Grain. Any
product change needs Steve's approval, real-size memory/size and ceiling
qualification, and confirmation in outside viewers. No setting or check
was changed. Replay: `codebase/output/avif-sensitivity-dec6.py`.

### December 6: AVIF agreement test inventory

Steve kept Web Default unchanged and chose Maximum Fidelity for comparison
tests. The test paths below were checked against their actual format, input,
and assertion. Only the test encodes change.

| Check | What is compared and what remains enforced |
| --- | --- |
| Photo Framing; Hue Mask | Independently encoded CPU/GPU exports. The finished and decoded HDR/SDR pair must pass the existing perceptual limits, and each same-renderer full-size Proof is still byte-identical to export. |
| HDR Ceiling Delivery; Highlight Delivery Floor; bright-edge ceiling and compliant-byte Python checks | Export vs full-size Proof on each renderer, or the same compliant encode with ceiling verification on/off. Byte equality stays exact. Reduced Proof is a different size, so it is checked on its own. |
| HDR Ceiling Cost | The separate AVIF Export/Proof identity check uses Maximum Fidelity. The Q90 checked/unchecked timing controls isolate the cost of peak validation and keep their settings. |
| Open/Export Baseline `--check-delivery-agreement` | Independent repeat and full-size Proof jobs are compared at each boundary and decoded against each other when bytes differ. This diagnostic uses the existing perceptual gate and reports any byte mismatch separately. Timing-only and Proof-only runs keep their previous settings. |
| Denoise/Grain Latency, opt-in full-size AVIF Export and Proof; real-project Proof identity; native Python Proof and Watermark | Byte identity stays exact. Timing-only AVIF runs do not change. |
| Batch vs Single; bounded vs whole-frame export; current vs pre-file-backed Clean Grain/delivery | Batch checks exact decoded HDR/SDR arrays and gain metadata for two photos and a virtual copy. Bounded finishing and Clean Grain keep the exact file-byte checks. The other Clean Grain tile/strip assertions compare unencoded arrays and do not change. |
| Export Parity | The selected delivered file is decoded against the retained Fit presentation. This is a preview diagnostic across different sizes/representations. File validity, declared precision and the HDR ceiling remain gates. |
| Sidecar vs saved project | Both independent AVIF exports and their full-size Proofs must match byte for byte. The existing Maximum Fidelity hunk in the shared `test_library_grades.py` was verified in the fast run and left uncommitted as requested. The Canon sidecar also participates in the AVIF Open/Export Baseline above. |
| Edge Colour RAW, GPU Delivery Smoke/Repeat, Library vs Export | These pairs use Ultra HDR JPEG, JPEG XL, SDR or unencoded pixels, not two AVIFs. No unrelated format or assertion changes. |
| Codec-specific controls | The Web Default smoke checks a real encode, 10-bit 4:2:0 primary, half-sized gain map, HDR metadata and decoded ceiling, and reports fidelity to its own encoder inputs. Reimport generation, precision/chroma settings, existing AVIF imports and production Proof display tiles retain their own codec/transport behavior. The Encoding Drift and gain-map sweep labs intentionally measure codec sensitivity at several qualities and report it without a renderer gate. |

The Windows AVIF Framing pair moved from **0.5055 / 2.9018** to
**0.1203 / 1.9324** decoded HDR mean / p99.9 ΔE ITP. Finished input agreement
stayed at **0.0108 / 0.0512**. Hue Mask already used Maximum Fidelity and
stayed at **0.1916 / 2.0245** decoded HDR, now a hard gate. Both kept
full-size Proof byte identity. HDR Ceiling Delivery kept **2/2** exact
AVIF Export/Proof matches. Its highest decoded peak across both renderers
and both Proof sizes moved from **989.56 to 1003.23 nits** (limit **1010**).
Highlight Delivery Floor kept **4/4** exact AVIF matches across the two
reference whites and both renderers. The Web Default smoke measured
**0.3113 / 0.3113** HDR against its own encoder input, report only.
At 640 px, HDR Ceiling Cost kept **1/1** exact AVIF match, with the decoded
full-size Proof peak moving from **998.46 to 994.28 nits** on DSC00264.
The Q90 timing controls retained the same decoded results.

Export Parity passed file and ceiling checks in all six AVIF scenarios.
A replay from the same captured finished inputs compared the old Q90 encode
with Maximum Fidelity:

| Scenario | Own-source HDR ΔE ITP mean / p99.9 | Retained-preview code-level mean / p99 |
| --- | --- | --- |
| Detail | 2.6975 / 66.7611 → 0.4441 / 1.6756 | 3.14 / 71.59 → 1.72 / 30.92 |
| Denoise | 2.6699 / 80.5018 → 0.4973 / 1.6843 | 5.58 / 100.47 → 3.69 / 45.30 |

The retained-preview comparison is still a diagnostic, not a
pixel-equivalence gate at different render sizes.

The native Sony Open/Export Baseline matched **3/3** pairs byte for byte
before and after, with **0 / 0** decoded pair error. The two exports and
full-size Proof each used a separate GPU job. The fast native AVIF checks
also passed the former/new Clean Grain delivery (**8/8** cases), bounded
finishing (**2/2**), batch/single (**3/3 photos**), and the exact full-size
Proof, watermark and sidecar/project cases. The standalone saved DSC00950
project also matched **1/1** full-size Proof against export. It opened the
fingerprint-matched curated RAW without rewriting either file.

The real 18 MP `IMG_0790.CR2` Clean Grain CPU diagnostic failed exact
full-size Export/Proof identity at Maximum Fidelity. A second locked replay
reproduced both original hashes. The source, encoding options and number of
encode attempts matched, but both finished HDR and SDR frames already
differed before AV1, as did both encoder-input planes. Finished HDR peaks
were **2132.72 / 2123.62 nits** for Export / Proof, and decoded peaks were
**2133.68 / 2124.73 nits** against the same 10,000-nit transport ceiling.
Decoded HDR mean / p99.9 was **1.3738 / 19.8149 ΔE ITP**, over both limits.
SDR was **0.0852 / 1.1659 ΔE 2000**, within limits. There is no same-fixture
legacy-quality receipt for this failing native case.
Full-size Proof requested exact measurements for both lanes and reused
the native Denoise measurement. Export did not request the lane measurements.
That is an upstream difference to isolate, not proof of its root cause. The
exact hash assertion is unchanged.

No changed AVIF assertions failed in the fast Python pass. The parallel
suite had **5,399 passes, 65 skips and 28 failures**: four existing
unencoded Clean Grain tile/strip exactness failures, 23 concurrent Library
grade/schema failures, and the known Library helper startup timeout.
The first Node run had **1,855 passes, one skip and one failure** because
the concurrent Library tooltips had not yet been regenerated. The rerun
passed **1,856**, with one skip.

The Python serial phase had **45 passes, one skip and six failures**. Five
were Library helper/process recovery tests. The other was the simulated
queued GPU job. Its IPC shared buffer disappeared before the render upload
under load, outside AVIF rendering and encoding. The isolated locked
rerun passed with the same 200 ms fake-render deadline.

### December 6: Clean Grain exactness route after the AVIF replay

Keep the fixed-order candidate out: it changes the ordinary Q85 delivery
by more than Steve's 3.0 visibility limit on all four fixtures. The
production full-image CPU resolver and serial delivery already share the
same 512-pixel owner-tile renderer, including its filter halos and physical
edges. Preserve those owner tiles and the current whole-image operation
order. Prototype carrying the owner layout into alternate windows and strip
requests, including the BLAS contraction positions and the OpenCV vector and
tail shapes at full, half and quarter scales. Crop only after applying the
colour correction in the owner's layout. If shape-aware operators cannot
reproduce the owner arithmetic, render and crop intersecting owner tiles in
bounded batches, without keeping a second full image. Neither is built.

First verify old 512-tile output and the independent whole-frame reference,
including alternate tile and strip seams, partial cells, 512 boundaries and
a native-sized noisy photo. Then require identical finished floats,
codec-input planes and delivered files when rendering the prior export
recipe. Do not turn the four assertions into comparisons of one layout
against itself. Time and account for extra owner-region work before
enabling it in Grade. No tolerance or output decision is needed to try
this exact route.

The [MacBook Neo audit](2026-12-02-mac-interactivity-audit.md#phase-2--multiscale-hsl-candidate)
records exact HSL seams and clean Python runs. The [December Mac ledger](../briefs/realtime-drag-ledger-2026-12-04.md)
also records passing fast suites without these failures. These are historical
Mac records, not a new run of the Windows worktree on the Mac.


## Round B exactness and working room

Ryzen 5 7600 / RTX 4070 Ti at 2560 x 1440 with the same 6.0 GB setting.
Independent census sampled Windows private commit at 200 ms for the RAW
Library replay. These are focused rechecks, not a new release verdict.

- **Tiled Direct Parity remains red (179e9afc, test only).** Draining
  live Grade work removed a competing presentation from the test.
  Standard, maximum-radius and Denoise scenes compared byte-exact at
  both tile sizes. The repeat and final-Local Amount drag did not
  re-analyse bands. The Global Clarity edit hit all six Global entries
  and rebuilt 12 downstream Local entries, at five real passes per
  entry. The 24-pass gate still reports 60. Radius change took 20.2 ms
  for the instrumented render, not just Detail on the device. The
  [drag ledger](../briefs/realtime-drag-ledger-2026-12-04.md#december-5-exact-downstream-local-detail-budget-windows-pc)
  sizes a 20-pass three-tile batch and a 24-pass fusion. Neither has a
  verified product implementation. No pixels, shader, or pass gate changed.
- **Micro Grain memory bounded in the focused replay (7a166a5d).** The
  CPU owns the lens-corrected route. Fit Amount peaked at 5.712 GB
  (earlier 6.195 GB), including a lower idle baseline (4.980 instead of
  5.290 GB). At 100% it peaked at 3.984 GB. All matching compositor
  fingerprints remained identical at Fit and at 100%. The tight-memory
  fixture exercised the alternate file-backed assembly, checked exact
  values and checked scratch and reservation release. Fit cold settle
  was 33.45 s (earlier 39.37), including 4.76 s prepare, 25.72 s native
  work, 0.82 s Lensfun, 0.12 s gain and 1.24 s reduction. Native cold at
  100% was 8.94 s (earlier 10.95). The focused run had less resident
  work, so the difference is not a speed fix. A CPU probe of 12 native
  core regions matched hashes at one to six workers. Three workers took 2.36 s;
  six took 1.70 s but would call for 960 MB of concurrent tile scratch
  rather than 480 MB and would not halve the whole wait. There is no new
  GPU route. Cold throughput remains open.
- **Edge Colour Library memory below 6 GB in the focused checks
  (78dd7f2c, ddc4de8a).** The first candidate sampled 5.692 GB while the
  GPU was working before rejection, but 7.150 GB later as the CPU helper
  overlapped a resident GPU process. A subsequent run stalled admission
  because freeing buffers did not promptly retire the prior hidden RAW
  device's private memory. The hidden worker now retires its dedicated
  scratch device before handing back the turn. The CPU recovery maps its
  guides and two native blur work planes, and reuses the identical blur
  and its last input. The final forced Sony recovery sampled 5.573 GB
  before rejection and 5.977 GB over the Library phase, with one
  successful CPU completion (18.40 s). Canon used the GPU and peaked at
  5.405 GB (8.13 s). The separate Grade import samples, not charges from
  the Library stage, reached 6.101 GB on Sony and 6.508 GB on Canon and
  remain open. The Canon trace still showed Sony proxy work around the
  handoff, with 3.036 GB in the GPU process and 1.511 GB in the main
  backend at the nearby census. The trace does not identify a single
  unreleased allocation. Synthetic GPU comparisons at three Expand values plus
  non-finite/out-of-range guards passed. Real RAW comparisons all passed,
  including Sony recovered Library HDR mean/p99.9 of 0.01995/0.06029
  Delta E ITP. The independent Library memory gates passed for both photos.
- **Edge Colour RAW still fails Sony delivered identity.** The renderer
  did separate GPU turns for Proof and Export. Both files had the same
  decoded 993.724-nit peak after the existing ceiling correction, but
  1,978 pixels differed in maximum decoded HDR channel nits (p99.9
  difference 13.26 nits). The decoded SDR base was identical. Canon's
  delivered files matched byte for byte and both peaked at 997.204 nits.
  The earlier generic ArrayBuffer error was the test attempting to
  report a binary diff. The test now states the exact mismatch and retains
  the same assertion. This was not a typed invalid-delivery rejection and
  is not covered by the PC allowance. The separate GPU turns and actual
  HDR difference are verified. A GPU fault is not proven. Reproduce on a
  known-good GPU before choosing a product change to delivery pairing.


Final fast suites after the fixture and lifetime checks at 3612d57a:
Node 1,846 passed and one skipped. Python parallel 5,408 passed, 65
skipped, and only the four known Clean Grain exactness failures. Python
serial 51 passed and one skipped. The inventory and test catalogue were
regenerated. All three protected project hashes match the release
receipt. The original Phase 6 verdict did not change.

## December 6 combined verification

Node: 1,846 passed, one skipped. Python serial: 51 passed, one skipped.
Python parallel: 5,405 passed, 65 skipped, four known Clean Grain failures
and three source-only layout checks that still expected the old class
lists. The affected layout checks passed after their fixtures were updated
for the approved rail change (31 passed on the targeted rerun). No rendered
layout, pixel, memory or deadline assertion was loosened.

### December 6: Edge Colour delivery receipt cross-check

The driver asks both Export and full-size Proof to render from the full
Grade source with the same 1,024-pixel long-edge finishing settings. Its
2,560-pixel Grade and Library proxy comparisons are separate. Rechecking
the two retained earlier pass receipts `1796479224354` and `1796479409091`
found both actual JPEGs at 684 × 1024 for Sony and 1024 × 683 for Canon,
with matching bytes in all four pairs. Both deliveries reported GPU
with no delivery fallback. Sony's **Library** CPU recoveries from 9 and 6
bad GPU pixels passed the independent whole-image and bright-region checks.
Canon used GPU in both stages.

These retained files are not the later Round B failures. They show the
same output size and GPU route can produce a match. The later Sony
disagreement still does not qualify as a verified CPU delivery recovery.
It needs a fresh locked repro with source, finished, codec-input and file
hashes, the actual dimensions and the typed delivery events. Keep the
byte-identity check and do not share or copy a file to satisfy it.

Combined CPU-only verification at `ac0934dc`: 1,846 Node passes (one
skip), and 5,408 parallel / 51 serial Python passes (65 / one skip). Only
the four documented Clean Grain cases failed on unchanged product code.
All four passed in the disposable fixed-order replay, which is not
approved for delivery. Logs in `codebase/output/avif-sensitivity-*.log`.

### December 6: Grade close, overlay and control panel recheck

On the Windows PC at 2560 × 1440 with the same 6.0 GB setting, both locked
Library Grade Saving variants passed. The first passes through the workflow
found a release posting on a closed window message channel and a race after
Cancel while the backend had not acknowledged the choice. The fixes keep
the final backend release and wait for the conflict reply. Both native
close choices and both photo-switch choices then passed with the unchanged
sidecar and original-file assertions.

Overlay Backlog passed, including the retained picture, 39 superseded
requests and 2.89 s cold catch-up after release. Workspace Panel Alignment
with unified scrollbars and Control Panel Polish passed across the three
themes and ten permanent tracks. No GPU safety recovery was reported.
The 53 focused Node tests passed. The fast Node rerun passed 1,854 with
one skip, after refreshing the moved tooltip's source line only. Python
parallel had 5,408 passes, 65 skips and the same four Clean Grain failures.
Python serial passed 51 with one skip. There was no new Python failure.

### December 6: Fresh Edge Colour delivery replays

Three locked runs at `fe14c08c`, 2560 × 1440, with fresh profiles and
independent GPU work for each action. Every matching pair also had the
same full source, pre-encode HDR and SDR floats, JPEG HDR-half and SDR
staging files and final encoded bytes. The final decoded peaks after the
existing correction were 993.724 nits (Sony) and 997.204 (Canon).

| Run | Sony Export / Proof | Canon Export / Proof | Delivery rejections | Library safety recovery |
| --- | --- | --- | --- | --- |
| 1 | GPU / GPU, 684 × 1024, 517,486 bytes each | GPU / GPU, 1024 × 683, 494,154 bytes each | None | None; both used GPU |
| 2 | GPU / GPU, 684 × 1024, 517,486 bytes each | GPU / GPU, 1024 × 683, 494,154 bytes each | None | None; both used GPU |
| 3 | GPU / GPU, 684 × 1024, 517,486 bytes each | GPU / GPU, 1024 × 683, 494,154 bytes each | None | None; both used GPU |

All three passed the unchanged driver. No mismatch repeated, so these
runs don't identify a divergence or implicate the card in the earlier
Sony failure. That incident and known-good GPU qualification stay open.
Hashes and per-action receipts: `codebase/output/codex-pc-dec6-six-step/edge-identity-*`.

### December 6: Clean Grain owner-layout crop trial

CPU-only Windows replay at `0a32467b`. Solve the existing 512-pixel
owner and its existing halo, apply colour before cropping, and retain
at most one finished owner core while serving alternate 132-pixel tiles
or 124-row strips. Compare to the independent whole-frame calculation
and shipping serial delivery separately. None of this changes product
code. No GPU or fallback is involved.

Across the four 419 × 454 cases, the owner crop disagreed with the
independent reference by up to 42 samples and with current serial
delivery by up to 42. Across both owner boundaries at 523 × 731, the
alternate tile and strip cases differed from the whole-frame reference
by 1,906 and 1,900 samples. The tile matched shipping serial floats but
the strip differed by six. The largest difference was 3.73e-9, and two
repeated unmodified whole-image calls differed by seven and six float
samples. Owner shapes alone did not remove the existing repeat drift.

The cross-boundary trial took 6.40 s for tiles and 4.40 s for strips
with a one-owner cache (20 and 12 solves), vs 1.23 s for the original
four-owner serial render. This is a bounded synthetic trial, not a Grade
drag timing. No candidate advanced past exact scene floats, so no new
encoder or native-photo validation was warranted. The unchanged focused
suites reported 43 passes and the same four failures. Keep the byte and
visibility gates. Scratch probe and receipt: `codebase/output/codex-pc-dec6-six-step/clean-owner-layout.*`.

### December 6: Grade Edge Colour app memory

Windows PC, 2560 × 1440, 6.0 GB, no other AVIF encoding process. External
private-commit census every 200 ms from import request through exact Grade
presentation. The baseline used `d3cb69dc`. The delivery worker's pixel
arithmetic and allowance did not change in the plane-transfer candidate.

| Grade import route | Forced Library-recovery sequence, baseline → candidate | Candidate normal |
| --- | ---: | ---: |
| Sony, deliberate CPU reference | 4.191 → 4.206 GB | 4.148 GB |
| Sony, GPU Edge Colour | 5.775 → 5.526 GB | 5.408 GB |
| Canon, deliberate CPU reference | 5.524 → 5.036 GB | 3.762 GB |
| Canon, GPU Edge Colour | 6.568 → 5.992 GB | 4.646 GB |

All four stress-route peaks were inside the Edge Colour reconstruction
phase, not Library development. At Canon's GPU peak the active GPU
process was 3.157 → 3.180 GB, backend 1.406 → 1.485 GB, Library helper
0.591 → 0.589 GB and the Electron Browser host 646.2 → 134.5 MB. Most of
the improvement was on the host. Canon passed the 6.0 GB sample by 7.6 MB.
The 6.101 GB earlier Sony Grade peak did not recur. Don't read the normal
sample or the small stress margin as a whole-release memory qualification.

The stress driver deliberately rejected one Sony Library GPU result per
run. Its unchanged CPU recovery passed at 5.929 → 5.527 GB. Canon Library
used GPU at 5.475 → 4.913 GB. The candidate's ordinary GPU Library run
peaked at 5.639 and 4.518 GB with no recovery. All six Grade and Library
proxy buffers matched exactly between stress runs. The ordinary candidate
both passed and matched the earlier source, pre-encode frames, JPEG staging
and final file hashes. No pixel check or limit changed.

**Delivery failure remains separate.** Every stressed Sony pair used GPU
for Proof and Export with no delivery rejection, 684 × 1024. Export/Proof
bytes were 518,503/518,782 in the first run, 518,533/518,769 in the traced
replay, and 518,510/518,801 after the transport change. Canon's pair stayed
GPU/GPU and exact at 1024 × 683, 494,154 bytes each. The traced Sony
replay had matching full source, finished SDR, decoded SDR and JPEG gain
metadata. The first finished HDR float hashes already differed. The two
baseline stressed pairs differed at 2,008/2,007 reconstructed HDR pixels.
On an identical action across replays, decoded gain values varied within
the same affected regions. This localizes the fault to HDR work before
encoding. It does not distinguish a bad memory cell from driver or app GPU
state. The independent CPU Library recovery does not qualify the delivery
failure. Preserve the byte gate and check a known-good GPU.

Targeted tests: 17 Python and two Node passed. Full verification:
1,854 Node passes and one skip. Python parallel 5,408 passes, 65 skips
and only the four known Clean Grain failures. Python serial 51 passes
and one skip. Refreshed the changed test entries. Stage and file receipts:
`codebase/output/codex-pc-dec6-six-step/edge-memory-*` and
`codebase/output/codex-pc-dec6-six-step/edge-identity-20261206-103924-*`.

### December 6: Tiled Detail fusion trial

Windows PC at `b35eb8cb`, locked 2560 × 1440, competing encode absent.
All six standard, maximum-radius and Denoise Direct/Tiled comparisons
had zero differences. The 24-pass gate still sees 60 and fails. The
instrumented radius render took 23.2 ms, not a GPU-only measurement.

A separate WebGPU probe varied clamp edges and tile origins (706 × 624
at even origin and 705 × 623 at odd origin). Explicit half packing left
zero changed components when fusing pool with horizontal Texture, and
also when fusing all three compact stages while retaining the existing
sampler. At 96 GPU executions per timestamp group, the three compact
passes took 0.00956 ms per tile. The exact fused pass took 0.0683–0.0710
ms, about 7.1–7.4 times as long, and alone would only remove two of each
stack's five passes. Explicit bilinear substitution for the hardware
sampler changed 80,941/81,188 native pixels. The probe does not qualify a
full two-pass Detail stack. No CPU fallback was involved.

Don't adopt either fusion. The existing batching estimate is 20 passes
with about 24 MB additional scratch at the stated upper-bound tile size.
It groups the same work and has no measured full-render speed or exact
stack verification. No scratch allowance was added. Receipts:
`codebase/output/codex-pc-dec6-six-step/tiled-*.log`.

### December 6: Large Fit Micro Grain and CPU scaling

Locked Windows run at `b27ebac7`, Ryzen 5 7600 / RTX 4070 Ti, configured
2560 × 1440 (outer window reported 2576 × 1448), 6.0 GB. No competing
AVIF process. The 50.09 MP Sony `DSC00636.ARW` used applied Lensfun
and the CPU grain source. The driver reached the exact current Fit
picture in 38.48 s, without a GPU-fenced intermediate. Peak app private
commit was 3.464 GB (2.663 GB baseline). Native reconstruction took
29.285 s with three workers, source preparation 5.016 s, Lensfun
0.863 s, source finishing 0.490 s and reduction 1.352 s. The isolated
Fit Amount step settled in 32.90 s and peaked at 3.894 GB. These are not
matched memory comparisons to the earlier fully populated Grade session.

An offline repeat rendered and hashed all 144 unmodified native cores
with the same RAW and Micro controls. Its peaks are for the standalone
Python process, not the app. No GPU or safety fallback was involved.

| Workers | Native work | Standalone peak | Existing scratch estimate | Matching cores against first take |
| --- | ---: | ---: | ---: | ---: |
| 3, first | 28.88 s | 1.069 GB | 480 MB | Reference |
| 6 | 18.76 s | 1.473 GB | 960 MB | 142/144 |
| 12 | 17.12 s | 2.719 GB | 1,920 MB | 144/144 |
| 3, repeat | 28.64 s | 1.352 GB | 480 MB | 142/144, same hashes as six workers |

Even the fastest native time projects a whole wait around 26.6 s, a
31% saving if all other stages stayed fixed. That is not an app result.
Both wider runs exceed the unchanged 600 MB working class, and the
same-worker repeat means the baseline needs investigation before any
new concurrency claim can be byte-exact. No worker cap or GPU route
changed. Start with exact native working buffers, not a Lensfun GPU
port based on this estimate.

The module driver and 55 focused CPU preview checks passed. The driver's
close exceeded its 5 s graceful
wait and required owned-process cleanup, with no survivors. No installed
app was stopped. Receipts: `codebase/output/codex-pc-dec6-six-step/micro-fit*`
and `codebase/output/codex-pc-dec6-six-step/micro-core-scaling.jsonl`.

### December 6: CPU Grain repeat drift

Windows PC, `410e15a5`, OpenCV 5.0.0 with IPP 2026.0.0. In the
[offline replay](../../../codebase/tools/perf_prototypes/denoise_cpu_repeat.py),
keep both 105 × 114 float32 inputs unchanged and vary only the preallocated
`cv2.magnitude` destination address (0 or 16 modulo 32). A 64-way
source/destination address sweep produced two results with either one
or twelve OpenCV threads, differing at two samples by at most 1.49e-8.
Both source addresses can stay fixed to reproduce it. With IPP off all
64 calls at each thread setting gave one different result, so disabling
IPP globally would change the kernel's arithmetic. No scheduler or
BLAS thread change is required to reproduce the drift.

Clean Grain first diverged in the magnitude used for its quarter-scale
chroma noise, with identical split-plane inputs. Across the four 419 × 454
cases, 24 shipping serial repeats per case (12 each at one and twelve
OpenCV threads) produced up to four outputs. Fixing destination alignment
at 32 bytes produced one output per case in 24 repeats, including on a
523 × 731 fixture with four owners. Against shipping samples the trial
changed at most 42 of 570,678 channels (0.0074%), by at most 1.86e-9.
The 8-bit SDR/HDR-on-SDR and decoded 10-bit HDR preview codes matched in
the four delivery replays. Both gain-map AVIF and Ultra HDR JPEG matched
file bytes and decoded HDR/SDR (mean and p99.9 zero), as did SDR JPEG.
This is not the earlier fixed-order candidate.

The four original alternate tile tests still fail with fixed alignment
(1,767–3,173 channels, max 3.73e-9). A separate recheck found all four
full-width strip results exact on those fixtures. The bounded owner-crop
route now reproduces serial delivery on both shapes, but the 523 × 731
result still differs from the independent whole-frame reference in
1,900 channels. Preserving existing owner dimensions alone does not
resolve the shape-dependent luma and B3 filtering already isolated in
Round B.

Five unmodified three-worker Sony Micro Grain replays localized drift
to the same two right-edge cores out of 144, before Lensfun. The same
IPP address dependency reproduced both variants with identical
magnitude inputs. The first differing magnitude is in colour-noise
measurement; swapping only that call was not sufficient to change the
published core. With IPP off, the address swap stopped changing either
core. One unmodified core produced two hashes in 20 same-thread repeats
(13 channels, 3.73e-9); controlling the address reproduced two hashes
in the other core (35 of 325,632 channels, 0.0107%, max 1.49e-8 before RAW
gain). The fixed-address trial gave one hash per core in 20 repeats at
each of one and twelve OpenCV threads. The two-core batch also matched
in six repeats each with one and three outer workers. These are tested
configurations, not a portability guarantee.

An offline 1610px lens-corrected Fit replay propagated these native
variants to three of 5,192,250 scene channels (0.000058%, max 1.86e-9).
The Fit replay and both native core crops changed zero 8-bit SDR or
10-bit HDR preview input codes. Their gain-map AVIF and Ultra HDR JPEG
were byte-identical with zero decoded difference. These trials do not
qualify a full-size 50 MP export.
No product changes were adopted. The alignment trial needs Steve's
decision on selecting a float result, before tackling separate Clean Grain
window exactness or wider Micro Grain reconstruction.

Fast checks on unchanged product code: Node 1,854 passed, one skipped.
Python parallel 5,408 passed, 65 skipped and the four documented Clean
Grain tile failures. Python serial 51 passed, one skipped. With the
disposable alignment harness, the focused Denoise, delivery, strip and
render-cache set had 295 passes and the same four failures. No check was
edited.

The locked app cold check first picked up an older saved grade through
the shared photo alias. The test-mode Grade notice correctly stopped
that attempt. The retry named the already staged RAW directly, verified
the same SHA-256, and selected only Micro Grain. It passed in 38.04 s
to current Fit at a 3.613 GB app peak (6.0 GB setting). The close took
the owned-process cleanup path with no survivors. No original photo or
saved grade was changed.

At the admitted three outer workers, a complete fixed-alignment native
replay matched all 144 Sony cores across four runs with OpenCV threads
12, 4, 1, 12. It found no speed gain. More outer workers still do not
fit the unchanged class. The next speed experiment is to shorten the
live workspace without changing tile arithmetic, then remeasure the
whole wait. See the [performance row](../performance-table.md#december-6-2026--cpu-grain-repeat-follow-up-windows-pc).
Local receipts are `codebase/output/denoise-repeat-*-dec6.log` and the
two app driver JSONs under `codebase/output/denoise-repeat-*-app-dec6/`.

### December 6: Full-native CPU Grain alignment pilot

On the Windows Ryzen 5 7600 PC, baseline `713f1caa`, OpenCV with IPP
and the unchanged 6.0 GB setting. The candidate aligned only the magnitude
destination to 32 bytes, including the native colour-pair scratch that
OpenCV updates in place. The CPU exporter and encoders were unchanged.
Native RAWs and sidecars were read-only. Sony used the default RAW grade
with Clean Small. Canon used the readable portions of its curated grade
with Micro controls 0.85 / 0.85 / 0.35. Both used a 1,000-nit ceiling.

- **DSC08360, 6024 × 4024, Clean Grain, AVIF:** three baseline renders had
  two scene hashes. At most one in 72,721,728 channels changed (fraction
  1.38e-8), by 1.16e-10. Both candidate renders selected the same baseline
  scene. All five finished renditions matched exactly and the five AVIFs
  matched at 1,383,941 bytes. The exact finished peak was 1,000 nits and
  the delivered peak was 975.391 nits after two codec retries.
- **IMG_0114, 3464 × 5202, Micro Grain, Ultra HDR JPEG:** the two baseline
  renders differed at 40 of 54,059,184 scene channels (fraction 7.40e-7),
  maximum 7.45e-9. Before versus candidate differed at up to 46 channels
  (fraction 8.51e-7), with the same maximum. The two candidate scene and
  finished renders were exact repeats. All four JPEGs matched at 19,542,352
  bytes. The finished peak was exactly 1,000 nits and delivered peak was
  950.630 nits after one codec retry.
- **DSC05622, 7968 × 5320, Clean Grain, HDR JPEG XL:** this used the saved
  portrait's Clean Large settings and readable grade sections. The older
  Film Look overrides were unsupported and omitted in every run. The
  before/after pair differed at 24 of 127,169,280 scene channels (fraction
  1.89e-7), maximum 2.33e-10, and at zero 10-bit HDR preview codes. The
  2,012,989-byte files matched. Finished and decoded peaks were 304.726 and
  306.600 nits against a 1,000-nit target. A fresh-process candidate repeat
  matched its scene, finished frame and file hashes exactly. This HDR-only
  format has no SDR rendition. The budget did not allow a second baseline
  export.

No 8-bit SDR preview code changed in the two dual-rendition cases and no
10-bit HDR preview code changed in any case. With the same delivered bytes
there is no decoded before/after colour difference and the conditional
own-source fidelity comparisons were not needed.

The locked `denoise-adaptive-parity.js` run passed at 2560 × 1440. The
921,041 packed tile/strip pixels matched exactly and CPU/GPU differences
passed the driver's existing fraction and worst-sample limits. Node had
1,854 passes and one skip. Python had 5,408 parallel passes and 65 skips,
51 serial passes and one skip, and only the same four known Clean Grain
tile/strip exact failures. No guards were changed.

**Decision:** not adopted. Finish the native grid of three photos × two
methods × three codecs before reconsidering. Start with two independent
exports per version and add baseline repeats when needed to measure the
existing drift. For any differing file, compare both decoded renditions
where present and compare each file to its own finished frame. Keep the
existing exact ceiling and preview-code gates. The 15 other combinations
and the second portrait baseline are roughly 90–120 minutes on this PC,
so run them in approved batches. The small local
replay script, candidate patch, and numeric receipts are under
`codebase/output/grain-alignment-*`. No full-size scratch is retained.
