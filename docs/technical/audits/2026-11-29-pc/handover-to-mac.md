# PC round, November 29, 2026: handover to the Mac

Branch `fix/pc-round-2026-11-29`, from `sprint/cleanup-audit-2026-11-28` at `cae17066`. Nothing is merged to main. Photos, logs and crops stay on the PC. PC and Mac timings are separate baselines.

## What the owner decided

- Improve the real work; no tricks to make it feel fast. A softer picture of the **current** grade for a moment is fine. An older grade, flashing, a lone patch or a blank frame is not. The previous picture stays until the new one replaces it.
- While editing, draw only what is in view; zooming out must be fast and smooth. He tried the zoom work on the PC and likes it.
- Sharpen Threshold starts at 1 for new grades (saved grades keep theirs). Sharpen stays after Denoise.
- Live scopes stay on while zoomed in. Workflow tabs do not wait for saving.
- Denoise look must not change; byte-identical is the target so he need not check quality.
- The coordinating agent checks running work every 5 or 10 minutes (AGENTS.md).

## Done on the PC

| Area | Result (PC, single runs) |
| --- | --- |
| Grain, saves, Match, Library, divider, Sharpen clamp | See the module PRDs and performance table |
| Grade saving | Edits no longer wait for the recovery write. "Saving…" means a crash could lose the edit. Lock order is marks, then session |
| Flashing while dragging | Sharp patch hidden on 0 of 292 frames (was all) |
| Detail | Band tiles 3.9 GB to 59 MB; blur at tile inner edges uses the fast path (44 to 8.5 ms); passes cover only pixels needed |
| Film finish at 100% | 46.5 to 4.0 megapixels, 36 to 3.6 ms; heavy-grade drag 7 to 13.5-13.9 pictures/s, 20 byte comparisons identical |
| Zoom | 0 stale, blank or lone-patch frames in 6,071; wheel back to near Fit 3.56 s to 11 ms; drags at 30/45/60% from 0 to 20/18/12 pictures/s |
| Native Denoise cores (`6b55e54c`, `0c734dd7`) | Each native pixel reconstructed once into 512 px cores. After wheeling in from Fit: 80% 1.64 to 11.5 pictures/s, 100% 7.6 to 13.9, 125% 15.7 to 21.0; first picture at 80% 1.17 s to 0.23 s; cold 100% 0.98 to 0.70 s; Denoise cache 964 to 226 MB; uncovered pans 1.36 to 0.76 s and 0.77 to 0.23 s. Centre and corner crops byte-identical; at the top photo edge 14 of 196,608 samples differ (max 0.0034 linear, p99 0): the old overlapping tiles started the colour repair's rolling sums at different places. Standard, SDR, large splotches, locals and device loss not checked on the GPU |
| Logs | `slider_gesture`, `zoom_gesture` and `pan_gesture` summaries. They show a slow drag's cause directly |

`heavy-grade.json` beside this file is the owner's heavy grade settings (HDR with Portra, print, halation, Pro-Mist, grain, Texture, Clarity, Sharpen). Use it for every preview timing: light grades hid the problems.

Measure pictures that are **visible** (which canvas is shown, at which generation), not accepted renders. The first scope and zoom checks counted renders and passed while the picture was hidden.

## Start on the Mac

**Mac progress, November 29:** items 0, 1, 2 and 5 are done (status at the top of
`review-findings.md`; numbers in the performance table). Open on the Mac: item 3,
item 4 (Steve's own photo), drag speed at 70-100% (1 to 1.7 pictures/s, GPU
bound), and the 8 s first picture at 30-45%. Back on the PC: re-run
`tests/performance/grade-heavy-zoom.js` and check C1 to C4 by hand.

0. **Apply `review-findings.md` first** (beside this file). None of it is applied yet.
   - C5: unused middle-zoom Denoise levels (up to 629 MB) stay protected and can crowd out the 100% Denoise cores, most likely on 8 and 16 GB machines. Smallest fix is small and is the likely reason for 45% not sharpening under 4 GB together with I4.
   - C1: after the graphics device is lost the old canvas counts as current, so nothing redraws.
   - C2, C3, C4: zooming or panning can stick, blur or show a lone patch when the GPU refuses a picture, after a lane switch or RAW redevelop, or when the window is resized.
   - I1: the gesture log counts Denoise rebuilds up to twice, so read `denoise_resolves` as an upper bound.
   - I9 removes the 14 changed edge samples; Peak Fit crop extension is judged safe (Area 3).

1. **Middle zooms on the 8 GB MacBook Neo.** A 4 GB cap simulation kept the Fit picture at 45% and never sharpened. Check on the real machine: memory admission of the reduced Clean Grain level, and whether the 70% cutoff to native is right there.
2. **Native Denoise cores on 8 GB**: memory admission with Library work running, clean fallback when a view's cores do not fit, and edge pixels again. Reproduce with Fit, wheel to 80%, first Exposure drag, uncovered pan, cold 100%, Fit, and read the gesture logs.
3. Held views on Standard Denoise and SDR took 77-124 ms on the PC (aim under 50).
4. The owner's own photo: confirm the slow stretches at about 70-100% zoom are gone (PC log before: 1.3 pictures/s at 80%, 827 Denoise rebuilds in 15 pictures).
5. The film and Detail crop applies only with Highlight Compression off. Extend it to Peak Fit with the same peak, byte-checked. Native Micro Grain is excluded.
6. 1024 px tiles gave 19-20 pictures/s on the PC but change Denoise tile boundaries and memory; not shipped.

## Queued

- **Library work during Grade.** Wanted: a ticket and priority scheme so background work yields at its next step and resumes; extend the existing scheduler, do not build a second one. PC log: Library pictures overlapped film drags at 5-7 pictures/s with pauses up to 4.1 s; not proven to be the cause.
- **Pause after the RAW loading bar.** 6.7-7.3 s before the picture: noise measurement 1 s, first denoised Fit picture 5.5-5.7 s, in which one strip waited about 5.8 s after its data arrived.
- Not reproduced: the 48 s save stall, the 27 s Match, the 5.8 s SDR zoom.
- CPU Detail parity driver (`tiled-cpu-detail-parity.js`) stopped on a local mask tile; not a mismatch, still owed.
- Owner decisions, one at a time: Clarity Radius default, highlight compression start (Peak Fit, Preserve color, 40% as the trial), Re-develop source button, lens resampler and demosaic sprint.
- Owed from the sprint, with the owner's OK: HSL delivery `--all`, library-grade-saving ×3, Film delivery checks, Grade module audit, focused release check.
