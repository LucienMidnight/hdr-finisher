# Waiting on the other machine

The [handover rule](../../AGENTS.md#waiting-on-the-other-machine) is in AGENTS.md. These are its working lists.

**On the PC, after the first pull of the Mac work (November 14):**

Checked November 14 on the PC; setup and the 50 test photos, lock, file commands, drawing gap, Library
GPU recovery, HDR ceiling and film/lens parity passed and are removed.
Do not rebuild `library-mixed-v1` or switch its defaults until the Library
speed comparison is finished. Still open:

1. Edge colour with real RAWs on the PC GPU: `edge-colour-raw.js` fails twice
   with 55 and 54 invalid GPU pixels in Library development; the safety check
   rejects them and uses the CPU. Matches Steve's November 13 decision 7 (PC
   card suspected); keep until he decides.

**December 16, Windows.** [V1-013, V1-065 and V1-066](briefs/v1-stabilization.md#december-16--windows-clean-grain-and-media).
Detail and both exFAT picker grades passed. The four offline Clean
Grain comparisons now agree exactly. Two V1-092 preview checks passed
after the final rounding change. All required media matched. Keep the 17 additional files separate from any claim of
an identical folder. No new GPU delivery or release qualification.

**PC confirmation from the 0.9.3 focused Mac release check (November 14):**

0.9.3 was released after the three Mac memory regressions in item 4 were fixed
(`703e7e58`); the rest are follow-ups, not waivers. Full inventory,
same-Mac v0.9.2 comparisons and exact errors: [`docs/known-limitations.md`](../known-limitations.md),
“Focused 0.9.3 release check on the minimum Mac”. Do not loosen guards.

3. Confirm generated-SDR peak reduction and the extreme HDR Film case.
   Both reproduce on v0.9.2 on this Mac. (Adaptive Denoise readback was a test
   transport bug, fixed November 25; it now passes on the Mac.)
4. Confirm zoomed Denoise, Film/Lens 4K-to-Full, repeated GPU delivery and live
   Export tiles on the PC. On the Mac these were fixed by `703e7e58` and pass.
5. Confirm Library Stage A real-format drawing, Stage C filter-clear drawing,
   native RAW Single, temporary recovery, live native detail and
   precision-source preparation. Same-Mac tag comparisons
   reproduce these failures; see the separate DNG comparison qualification.
6. November 26 PC follow-up: the noise-free EXR requirement and lab case are
   retired at Steve's request. DSC00950 review drivers explicitly relink their
   disposable session to the curated RAW (matching source hash), without
   rewriting the protected project. The PC has the separate
   `saved-grades/DSC07060.ARW.hdrf`. No current driver requires that edit.
7. [December 16 PC checks](briefs/v1-stabilization.md#v1-067--windows-import-and-cache-checks)
   verified headless Edge launch. [Live JPEG XL and ISO AVIF](briefs/v1-stabilization.md#december-16--windows-library-colour-and-preview-storage)
   passed after V1-095. Confirm full Grade DNG imports and DNG warp GPU
   preparation at the unchanged limit. Keep the Mac ISO miss separate.
8. Check the two UI fixes (compact Metadata first click and shared status bar
   over an iframe modal), Mac physical-footprint overlay sampling, and the
   portable test harness changes, including exited-child memory census handling.
   The final 90-second Library viewport smoke passes. Framing passes; grade paste passes only the
   runner retry (stale metadata on the first post-fix attempt). Local adjustment
   overlay and codec-source checks also have explicit flaky results.

**Cleanup and performance sprint (Mac, November 28–29), Phase 6 on the PC:**
9. Focused release complete, not ready. The [Windows module baseline](audits/2026-12-05-pc-phase6/summary.md) remains a historical record. Targeted rechecks closed the Tone, HSL and Local gaps at both Fit sizes. See the [full triage and individual rechecks](audits/2026-12-05-pc-phase6-triage.md).

The targeted Windows rechecks now pass for JPEG XL High Fidelity, SDR Linked
Render, Local Adjustments Interaction, Tone Preview Overlay, GPU Delivery
Smoke and Library Live Picture. The original release verdict is unchanged.
Control Panel Polish now passes with the approved permanent track. The December 6
Windows recheck also passed both Library Grade Saving variants, Overlay
Backlog and the unified-scrollbar Workspace Panel Alignment check. In the December 5 run Tiled
Direct Parity matched the rendered bytes but took 60 analysis passes
against 24 for Clarity Radius. The fixed-size replacement in `a7f4950e`
removed that control and the corresponding test. V1-065 verified the
current Sharpen Radius and zero-analysis drag checks on December 16.
[Neo evidence](briefs/v1-stabilization.md#v1-017--current-detail-and-hsl-checks). The focused
Micro Grain drag and Edge Colour Library subphases now sampled below 6 GB.
The Micro Grain cold Fit follow-up was retired with that method on December 11. Edge Colour RAW still fails
the Sony Proof/Export encoded identity check in Round B. Three fresh
December 6 ordinary GPU replays matched independently at every recorded
boundary. The Sony mismatch recurred in the separate run with injected
Library CPU recovery, traced to the pre-encode HDR GPU result. Physical
cause is unproven and there was no delivery safety recovery. The Grade
plane-transfer change brought the stressed Sony/Canon peaks to 5.526/5.992
GB, with exact Grade proxies and an unchanged 6.0 GB cap. Canon's stress
margin is only 7.6 MB. Keep the original release failure open. See the
[round B evidence and next steps](audits/2026-12-05-pc-phase6-triage.md#round-b-exactness-and-working-room).

Item 10 is complete. Mist was removed, and both [Windows Film delivery
checks](audits/2026-12-05-pc-phase6/summary.md) passed. The minimum Mac's Film
and Grain Fit/100% timing is in the [December hybrid trial ledger](briefs/realtime-drag-ledger-2026-12-04.md).

**Windows delivery follow-up (December 5):** The focused HSL, shared
Denoise split Compare and Halation/Waveform checks passed on the PC.
Earlier default Sony and Canon runs diverged before encoding, despite
matching post-lens inputs. The app now rejects impossible finished HDR
and SDR values and implausible SDR Peak Fit anchors, discards the GPU
pair, and renders on CPU without a GPU retry. Generated SDR shares the
original GPU source's byte charge and lifetime. No valid output pixels
or limits changed. The card's intermittent corruption is not fixed and
in-range corruption is not ruled out. Recheck GPU delivery and Proof on a
known-good Windows card before qualifying the platform. On this PC,
**Force CPU for export, Proof and stored Library previews** remains the
way to bypass suspect GPU rendering entirely, with a speed trade-off. The
[Windows delivery baseline and trial](performance-table.md#december-5-2026--raw-open-proof-and-delivery-baseline-windows-pc)
are separate from the minimum-Mac measurements. The
[locked guard recheck](performance-table.md#december-5-2026--finished-delivery-rejection-windows-pc)
matched both exports and full-size Proof for all four photo/format pairs.
The independent process-tree sample of 6.810 GB on instrumented Canon
AVIF Proof exceeded the 6.6 GB allowance even though the app census on
that action was 6.521 GB. [December 16 paired controls](performance-table.md#december-16-2026--windows-canon-proof-memory)
isolated retained upload memory in Electron. [Repeated transfers](briefs/v1-stabilization.md#v1-015--windows-transfer-reliability)
lowered the peak by 1.877 GB at a cost of 14.11 s across 14 actions.
The approved integration is [paused](briefs/v1-stabilization.md#v1-015--windows-production-transfers) after two socket failures. Repeat the direct HTTP candidate and investigate the CPU Proof versus GPU JPEG colour failure. Keep the original memory failure open. Separately, keep the known-good
GPU recheck. Steve approved the December 5 Windows Phase 6 run. Its
verified CPU recoveries do not close item 1, which still needs a known-good
GPU to qualify that route.

The Windows fast Node suite passed (1,839 passed, one skipped). In the
Python suite on unchanged product code, six exactness assertions failed
(HSL alternate-origin masks, Micro Grain lens-corrected preview and four
Clean Grain tile/strip cases). The simulated GPU-delivery spool deletion
test stalled, and stopping its isolated worker accounts for the seventh
reported failure. The simulation now sequences request, deletion and
heartbeat restoration explicitly. The old test could ignore a Windows
sharing violation from its deletion thread and keep an unclaimed request
alive indefinitely. The replacement verifies the CPU fallback is not cached
and the next submission delivers the two exact simulated GPU outputs. The serial phase passed (51 passed, one skipped).
Evidence: `codebase/output/pc-dec5-focused/python-tests.log`. No guard
was relaxed. This was not a Phase 6 run.

The delivery boundary follow-up reran the fast suites. Node passed
1,840 with one skip. Python reported the same six exactness failures.
The three other parallel-phase failures (legacy lock timeout, Library
source helper timeout and the concurrently updated Proof layout
contract) all passed on an isolated recheck. The serial phase passed
51 with one skip, and the simulated spool deletion did not stall.

**Single-view update:** Auto and Force SDR now show the same Delivered
artifact without eager reference views. The boundary investigation above
did not change that behavior. In the forced-CPU Sony check, AVIF and Ultra
HDR JPEG each matched at the finished-pixel, codec-input and file
boundaries across two exports and full-size Proof. See the
[single-view and boundary results](performance-table.md#december-5-2026--one-delivered-proof-viewer-windows-pc).

The finished-result guard recheck had 1,842 Node passes and one skip.
Python parallel had 5,401 passes and 65 skips. The six known exactness
assertions still failed. The separately known Library helper startup
timeout also recurred under parallel load and passed by itself. Python
serial had 51 passes and one skip. No limits or deadlines were changed.


**Windows fast-suite exactness follow-up:** HSL alternate-origin masks and
lens-corrected Micro Grain viewports now use the parent frame's filter columns
and pass their original exact comparisons. A reference replay against
`f3284e76` found zero changed whole-frame writes across 3,044,655 HSL weights
and 2,029,770 Detail colour samples. The locked HSL GPU/CPU driver also
passed with exact tile and band seams. The four Clean Grain cases were still open at this checkpoint.
The exactness candidate met Steve's scene-linear bound but exceeded the
existing visibility limit after HDR AVIF encoding and was not adopted.
The isolated gain-map encode reproduces the difference, so the next route
preserves the existing delivery tile arithmetic rather than changing the
codec or tolerances. See the
[exactness plan](audits/2026-12-05-pc-phase6-triage.md#december-6-clean-grain-exactness-route-after-the-avif-replay).

The full follow-up run passed 1,846 Node tests with one skip. Python parallel
passed 5,404 with 65 skips and only the four Clean Grain failures above.
Python serial passed 51 with one skip. The spool simulation passed in the
parallel run. Receipts are under `codebase/output/pc-dec5-round-b-fast/`.

**December 6 Mac bug audit fixes ([audit](audits/2026-12-06-mac/README.md)):**

10. [Windows file checks](briefs/v1-stabilization.md#v1-021-and-v1-094--windows-file-protection)
    passed R4-8 thumbnail recovery on NTFS and exFAT and R1-7 owned
    process shutdown. R1-1/R6-1 passed both live AVIF overwrite checks
    after V1-094. View a rendition-test export (W-1 badge) on the PC's HDR display.
