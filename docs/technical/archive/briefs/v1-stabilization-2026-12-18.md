# HDR Finisher v1 stabilisation · 13–18 December 2026

Archived after the Retouch review at `fb0b32ea`. The entries below record
what was known at each checkpoint. See the [candidate handoff](../../briefs/v1-stabilization.md)
for the current plan and the [PRD](../../../product/PRD.md#v1-manual-testing) for Steve’s Match check.

Started 13 December 2026 · MacBook Neo · local integration base `9703b209`

[Current work](../../v1/status.md) · [Issue register](../../v1/issues.jsonl) · [Performance](../../v1/scorecard.md) · [Thread prompts](../../v1/threads.md)

## December 18 · Content-aware Inpaint

**V1-024.** Neo at `1054bcaf` plus this fix. Steve rejected the soft
circle above the insect and accepted the revised [60 px spot at 100%](../../../../codebase/output/retouch-review/index.html).
Same DSC04375 grade, first repair, seed, radius and 75% hardness. The
[earlier fill](../../../../codebase/output/retouch-review/earlier-native.png)
exceeded the 33 px single-donor range. Averaging unrelated patches lost
the diagonal texture. Matching overlapping neighbourhoods from the
boundary inward supplied a better starting image and donor positions.
Seeding the image alone still blurred fine detail. Seeding positions
too continued a known stripe pattern. On smooth curves the first trial
introduced false structure. Preserve the quadratic fit where neighbouring
slopes change gradually.

The [100 and 300 px tests](../../../../codebase/output/v1-024/red.log)
still lost fine grain during enlargement. Sample the difference between
the winning native block and its enlarged low-resolution image at the
same pixel offset. Keep the original blend. The [Retouch set](../../../../codebase/output/v1-024/focus.log)
passed 126 cases, with no serial cases selected. [Nine GPU cases](../../../../codebase/output/v1-024/gpu-kernels.log)
replayed exactly from bounded and full inputs, including the larger
brush. All donor positions agreed. [Six PNG pairs](../../../../codebase/output/v1-024/texture-comparison.log)
matched at native size and Fit. All eight Clone and Heal PNG hashes
matched the previous run. No change outside the spot in any native crop.
Source and sidecar hashes held. [The full review](../../../../codebase/output/v1-024/texture-review.log)
uses a CPU RAW setup before creating the repair GPU.

[Inpaint gestures](../../../../codebase/output/v1-024/final-interaction.log)
and [Clone and Heal controls](../../../../codebase/output/v1-024/final-transfer-interaction.log)
passed. The [ten delivery cases](../../../../codebase/output/v1-024/final-delivery.log)
covered Standard Inpaint, original texture, Clone and Heal, both normal
and forced CPU. Batch routes, disclosure and full Proof byte equality
passed. The [seven-repair Sony](../../../../codebase/output/v1-024/saved-sony.log)
passed the same Proof equality on both routes and decoded below 1000 nits.
[Timing context](../../performance-table.md#december-18-2026--inpaint-texture-on-the-neo).

Two tiny-fixture launches reached the first edit before the hidden
worker's initial poll. The [first failure](../../../../codebase/output/v1-024/delivery-http.log)
and [explicit reason](../../../../codebase/output/v1-024/delivery-trace.log)
show why the GPU-only test now waits for the existing worker readiness
signal. No app startup or retry change. The [response trace](../../../../codebase/output/v1-024/worker-delivery.log)
also shows Grade taking priority at reservation and late progress reports
on those expired jobs. The GPU resumed successfully. The [original run](../../../../codebase/output/v1-024/delivery.log)
retains the initial messages.

The [old Library identity](../../../../codebase/output/v1-024/library-red.log)
could return a blurred preview even after updating the repair algorithm.
Version only enabled Standard Inpaint in scene identities and indexed
thumbnails. Both screen lanes follow the scene. All [27 cache checks](../../../../codebase/output/v1-024/library.log)
passed. The [Sony Library replay](../../../../codebase/output/v1-024/final-library.log)
accepted all nine uploads and reused the same picture on the second draw.

Steve accepted the brush controls for v1, including placement, moving
repairs, choosing a source and undo. Clone and Heal looked OK. No new
controls or model download. Grouped checks passed after the Library fix.
[Python](../../../../codebase/output/v1-024/python-final.log) passed 5,716
with 117 skips and the Starlette test client deprecation warning.
[JavaScript](../../../../codebase/output/v1-024/node-final.log) passed 1,976
with one skip. [Desktop](../../../../codebase/output/v1-024/desktop-final.log)
passed 73.

## December 18 · Retouch close-ups

**V1-024.** Neo at `ff8f8f09`. The [original comparison](../../../../codebase/output/retouch-review/earlier-native.png)
used the first saved DSC04375 spot alone. The updated page above retains this crop.
The other six repairs were omitted. Standard Inpaint used the saved 30 px
radius and 75% hardness. Clone and Heal used a source 2% of the photo
width to the left. [All three GPU repairs](../../../../codebase/output/v1-024/review.log)
completed. The RAW setup measurement before Lensfun always logs “CPU
fallback” in the standalone Python loader. It runs before the repair GPU
is created. No GPU repair was refused.

[Compared with repairs off](../../../../codebase/output/v1-024/before.log),
none of the three methods changed a pixel outside the 2,832-pixel
footprint in the native crop. All six GPU and CPU PNG pairs matched
exactly at native size and Fit. The original RAW and sidecar still match
the manifest. The [differences before rounding](../../../../codebase/output/v1-024/earlier-difference.json)
inside the spot are informational.

The dark line above the insect disappears under the saved repair, with
a softer area on the petal. [Three CPU comparisons](../../../../codebase/output/v1-024/methods.log)
keep the location, radius and seed. Standard with 10% hardness leaves
some of the mark. Preserve original texture retains a thin line. Replace
texture from donors fills it with more visible texture on this example.
Both texture methods used 71% feather and 100% texture. The initial comparison included these crops and the original. No
default or saved recipe changed. The [revised result and acceptance](#december-18--content-aware-inpaint)
above supersede the initial review.

## December 18 · Vignette preview

**V1-077.** On the Neo the [original TIFF](../../../../codebase/output/v1-064/dock.log)
had two problems. The centre handle covered the reading, and
[even with it hidden](../../../../codebase/output/v1-077/peak.log) the GPU read
255 where the CPU read 240. Flat source candidates tied along the edges.
The darkened samples gave Maximum Peak Fit 0.3433, a quarter of the peak.
Steve approved including the Vignette centre within the existing budget
and checking the unobstructed photo. The new flat-source test failed
before the fix. [43 focused checks](../../../../codebase/output/v1-077/peak-unit.log)
passed after it.

The [unchanged untagged TIFF](../../../../codebase/output/v1-077/fixed.log)
still requested a colour choice. The new measurement was 1.3730. Both
routes read 240 at 65% across. Centre, near and far read 255, 240 and 175
on screen. Doubling horizontal scale brought the far sample to 240 and
kept the vertical sample at 174. The separate [tagged sRGB control](../../../../codebase/output/v1-077/tagged.log)
read 128, 112 and 73. Across the actual displayed frames, mean and p99.9
ΔE 2000 were 0.015 and 0.598 for TIFF, 0.006 and 0.973 for sRGB. Both
passed the existing 1 and 2 limits. Both restored the controls, passed
the remaining viewer checks and kept Perspective on the GPU. No source
interpretation, output setting or limit changed.

Grouped checks including V1-025 and V1-104 passed on the Neo.
[Python](../../../../codebase/output/v1-077/python.log) passed 5,706 with
117 skips and the Starlette test client deprecation warning.
[JavaScript](../../../../codebase/output/v1-077/node.log) passed 1,976 with
one skip. [Desktop](../../../../codebase/output/v1-077/desktop.log) passed 73.

## December 18 · Match history

**V1-025.** The [original note](../../../product/archive/Photo_Library_PRD_2026-10-09.md#8-build-order)
first appeared in `4f078fcb` on October 11 at 21:46 WIB. The first
symptom, wrong colours after a successful Match, was a few days
earlier. On October 11 automatic Match failed. The note explicitly
says no photos or error were recorded. Do not assume one source, a
particular error or a Library cause. That revision could return a
safety refusal with P95 luma and OKLab values, a revision conflict
or a different failure. The text in the code is not a record of the
message displayed to Steve.

The accessible Mac project history begins November 14. It describes
a later shift in blue jeans with Film Look and a separate manual
comparison of print warmth and preflash. [The November investigation](../../briefs/sprint-0-9-3-feedback-2026-11-15.md)
and the [December Windows cases](#december-17--windows-pause) cover
related risks. They do not identify the October files.

The [Neo refusal control](#december-18--whole-match-refusal) now runs in
`test_sdr_match_editable.py`. The target, command and quality check are
real. Only candidate pixels are deliberately wrong. The check requires
the original document, revision, dirty state, Undo and Redo contents,
successful recovery and one-step restoration. [Four focused tests](../../../../codebase/output/v1-025/guard.log)
passed at `8b1d5d07` plus the test. No Match output or limits changed.
Keep the two historical symptoms open pending primary evidence.

## December 18 · Perspective after typed edits

**V1-104.** The [untagged viewer check](../../../../codebase/output/v1-077/plain.log)
on the Neo at `526ebe0b` requested revision 7 while revision 8
was already committed. The same GPU-to-CPU fallback occurred at
revisions 9 and 10 in the December 14 dock check. A sequence of typed
values can leave a save in flight before Perspective opens. Wait for
the edit queue to finish and recheck the draft owner before requesting
the base. The waiting and cancellation tests first failed in five cases.
[77 focused checks](../../../../codebase/output/v1-077/wait-focus.log)
then passed. The [Perspective journey](../../../../codebase/output/v1-077/perspective.log)
passed, including deliberately forced failure handling. The [tagged
viewer control](../../../../codebase/output/v1-077/typed.log) now requires
the typed draft to stay on the available GPU. It passed. Neither test
settles the untagged gradient under V1-077.

## December 18 · Public grade compatibility

**V1-040.** Steve set the [1.x preservation rule](../../../product/modules/grade.md#december-18--preserve-the-look-of-public-1x-grades).
The October 28 warning and backup system protects newer saves.
The current saved-grade reader replaces app and section version stamps
with the current values after checking them. Library grade equality
ignores those stamps. They cannot, on their own, select an earlier
rendering after a resave. No new file field or legacy renderer is
required to establish the first baseline. Before a later change can
alter a saved look, keep its rendering choice through saving, preview
regeneration, Proof and export. Block the change in 1.x if this is
impossible. A v2 upgrade remains a proposal.

[Neo rehearsal](../../../../codebase/output/v1-040/compare.log), `b888f8f3`,
writer and reader 0.9.4. Reused the [synthetic fixtures](#v1-040--reopening-sample-edits).
Project, sidecar and Save As returned identical CPU pixels for each
of HDR and SDR. A half-stop control changed both. A simulated newer
save required a choice and wrote nothing. The original four hashes
held. [26 preset and project checks](../../../../codebase/output/v1-040/presets.log)
and [58 grade and project checks](../../../../codebase/output/v1-040/grades.log)
passed. [Local CPU references](../../../../codebase/output/v1-040/rehearsal-cpu.npz)
exercise this comparison only. They do not qualify a future release.

When the 1.0 writer is named, freeze redistributable originals, grades,
preset, expected edits and rendered HDR and SDR references from that
build. Cover a preset applied to a known input, relinking, Save As and
reopening. Check appearance under the existing perceptual limits and
preserve exact edit, source, history and overwrite protections. Include
a fixture for each later affected module before changing it. Test a
declined upgrade, a copy, and an unrelated edit when an upgrade exists.

## December 18 · Whole Match refusal

**V1-025.** The October 11 fault is still unidentified. Steve no
longer has the original photo or error. The missing evidence is the
source and saved grade, action sequence, observed colours and exact
message. See the [history search](#december-18--match-history).

[Neo control](../../../../codebase/output/v1-025/refusal.log) at `b888f8f3`.
Use the synthetic Match TIFF in an isolated session with SDR exposure
+0.25, one prior Undo and one Redo available. Supply saturated green
CPU candidates as in the [Windows control](#v1-019--whole-match-through-the-cpu-session).
The real whole-picture safety check refused them. The full edit
document, revision, dirty state and both history stacks stayed identical.
Redo and Undo worked. Normal candidates then returned `needs_review`
and one Undo restored the previous grade. The source hash held.
This checks preservation only. Do not attribute this message to October.

## December 18 · Native GPU buffer release

**V1-103.** The release event for the Sony accounted for 508,677,120
bytes. The GPU process stayed near 1.18 GB until well into the next
CPU import. The old draw was finished and its buffers destroyed.
Submitting an empty batch and requesting a completion notification
lets the queue retire those resources before another draw. The CPU
grant still waits for measured headroom. No new cache allowance,
extra draw or change to pixel values. The [two Neo checks](../../performance-table.md#december-18-2026--releasing-sony-detail-on-the-neo)
cover ordinary navigation and a forced Fit eviction. The original
DNG pressure readings remain recorded separately from batch V1-083.

**V1-099 through V1-103.** Grouped verification on the 8 GB Neo at
`f3cbf585` plus V1-103. [Editor](../../../../codebase/output/v1-099/node.log)
1,969 passed, one skipped. [Python](../../../../codebase/output/v1-099/python.log)
5,705 passed, 117 skipped, with a Starlette test-client deprecation
warning in each phase. [Desktop](../../../../codebase/output/v1-099/desktop.log)
73 passed. Total 7,747 passed, 118 skipped. No physical Windows or
package qualification. Local Stage C evidence under
`codebase/output/v1-099/` includes the observer, logs and failed
profiles. The forced poll exception was a temporary diagnostic.

## December 18 · Rebuilding Fit

**V1-102.** A failed ready-memory poll evicts the Fit canvas and
restarts Single. The old restart hid the separate native canvas too.
A controlled poll failure reproduced the lost HEIC detail with zoom,
selection and centre unchanged. The first spontaneous failure did
not log its trigger. Keep the crop only for an identical Single
identity. The forced eviction passed after the fix. The permanent
test also changes grade during rebuild. Stage C checks the same
visible crop on both sides of the screenshot. See [Neo evidence](../../performance-table.md#december-18-2026--fit-eviction-on-the-neo).
Track the independent DNG pressure warning in V1-103.

## December 18 · DNG detail

**V1-100.** The selected DNG has a full SDR reference and uses the CPU by
design. The first memory check covers the detail handoff. The CPU grant
then admitted 1.055 GB while the decoder needed 2.077 GB plus its own
2 GiB reserve. A refusal after starting is deliberately remembered.
Steve approved waiting for that import requirement before starting.
Use a fresh reading and retain all final checks. Skip the unused
peak search during native preparation. Avoid expanding the already
half-float reference before the cache conversion. See [Neo evidence](../../performance-table.md#december-18-2026--native-dng-on-the-neo).

**V1-101.** The stored route goes straight to a draw. Clearing idle
renderers did not prevent the 0.28 GiB host check from refusing the
preview. Expanding both renditions held 1.013 GB in the backend while
the previous GPU work was retiring. Read one immutable NPZ member on
demand and defer peak indexing. The same frame can still draw both.
Two focused tests compare each lane bit for bit in both orders and
check resident bytes. A late preview refusal now keeps its warning.
[Stored control](../../performance-table.md#december-18-2026--native-dng-on-the-neo).

## December 18 · Native HEIC

**V1-099.** The Neo could not reserve both a complete decoder and GPU
development at once. Steve approved using the existing transfer stages.
The first trial displayed the photo but breached the host reserve.
The HEIC had two renditions in one buffer. Keep the original wire bytes
and fill separate buffers in the receiving worker. Drain each 4 MiB
upload before the next and release each rendition before processing it.
A GPU lease waits for the server to release the stream. Avoid waiting
for the 30-second screen texture timer by saving and releasing that
same screen entry before requesting detail. Preserve any replacement
that arrives during the save.

[Neo checks](../../performance-table.md#december-18-2026--native-heic-on-the-neo)
include a fresh profile and a separate stored-DNG control. Keep V1-100
and V1-101 separate. The first concerns decoder admission and the second
concerns drawing a stored scene. The October 11 Match note in Grade
section 5 reports wrong colours followed by a failure. Steve no longer
has the original photo or message.

## December 18 · Neo zoomed navigation

**V1-097.** On `e3a2f9f8` the filmstrip click selected the DNG at 100%
with centre (0.692, 0.5). The DNG screen preview was current. Sony's
old native canvas was hidden. No detail was loading. Steve confirmed
the click should keep the zoom and position, like the arrow keys.
An initial test probe tried to read request bodies omitted by the
debugger. It now reads the small admission response instead.
Both actions now request detail at selection. Stage C checks the
visible canvas after panning and clicking, then checks the three
curated photos. Keep inspector copies bounded during the test.

**V1-098.** With the HEIC prepared in a disposable profile, releasing
its backend frame forced a fresh memory reading. A direct GPU photo
uses a different path. Library released the Sony buffers, then checked
the DNG against a recent sample. No backend frame was left to trigger
a refresh. A refusal stayed attached to the selection even after memory
fell. This demonstrates the failure mechanism on the Neo. The Windows
cause has not been confirmed.

Steve approved one recheck after 500 ms. A selected, uncached detail
request that could fit waits without holding a source slot. It checks
the cache and a fresh process reading before development. Moving away
cancels the wait. A persistent shortage keeps the preview and warning.
A later rejection during development does not repeat GPU work. A plan
can also report insufficient room for new work when a direct GPU scene
is already available. The observed Sony draw reused that scene correctly.

[Neo results and remaining limits](../../performance-table.md#december-18-2026--neo-zoomed-library-selection).
The PNG checks inject two denials, then one followed by a real check.
The first leaves a visible preview and warning. The second shows the
correct full detail. The Windows readings were replayed in the API test.
Recheck Windows with real photos before qualification. Local logs are
under [v1-097](../../../../codebase/output/v1-097). The stored HEIC was
prepared with `library_live.develop_cpu` for edges 640, 2560 and 100000
in the test profile before launch. Sony was uncached. The separate
two-photo click check used the same test with the first transition
by filmstrip and stopped after Sony. The tracked test still requires
all three native pictures, including the last DNG.

## December 18 · Windows handoff to the Neo

**Next on MacBook Neo.** Pull `stabilization/v1` and verify the revision.
Start with V1-097 and V1-098. Steve prefers long portable work on the
Neo. Keep the sustained queue, performance and eventual frozen-build
runs there. Windows packaging and physical checks for V1-051 still need
an approved candidate. No installer, main merge or release was made.

**V1-014.** Steve approved using the available RTX 4070 Ti for v1 without
waiting for another card. The [timings and file comparisons](../../performance-table.md#december-18-2026--windows-delivery-and-library-rechecks)
cover DSC08360 and IMG_0114 at full resolution, then DSC00264 and IMG_3129
in the separate clipped-highlight driver. Six pair comparisons per
full-size camera had no recorded difference at source, finished pixels,
codec input or file. Both clipped Proofs matched their JPEG exports in
each run. All 16 Grade and Library comparisons passed on each run.
No synthetic rejection was injected.

The Sony Library safety check caught one invalid pixel on the first
run and five on the second. CPU recovery passed both times. Live Export
tiles recovered four invalid SDR anchors including warmup and one HDR
rejection involving 121 pixels. These are real rejections even at low
sampled VRAM. Keep the December 5–6 undetected Sony failure visible.
A separate known-good card remains useful for independent diagnosis
after v1. No assumption that the current hardware is reliable.

**V1-021 and V1-066.** The encoded JPEG and AVIF watermark test decoded
both lanes, checked the badge and verified full-size Proof identity.
Steve saw the brighter HDR tile on the physical Windows display using
the [JPEG](../../../../codebase/output/pc-v1-18/test-badge/test.jpg).
The December 16 manifest result stands for the required set only.
Steve approved leaving all 17 additional files in place.

**V1-067.** Tests on product `d346c88b`, harness `fa533717`.
[Local evidence](../../../../codebase/output/pc-v1-18) includes run logs
and two-second GPU samples. Local files do not travel with Git.

- The full Library clipboard, status, multi-target and Undo driver passed
  with clipboard access available. Earlier access denial remains recorded.
- The initial Local Adjustments trace failed on three aborted activity
  reports. Steve approved checking explicit cancellation plus successful
  replacement. The tracked run verified all three against matching
  request bodies, aborted signals and later success by the same client.
- The Windows runner avoids large inspector copies. The live Export test
  passed timing, renderer, output and redraw checks. December 17 repeated
  delivery passed both budgets. The 6.056 GB first Edge Colour reading
  remains above the limit. Only the bounded capture repeat passed.
- Stage C now uses a persistent three-file cache, sorted selection and
  visible native canvas checks. The final tracked run passed 4284 × 5712
  HEIC, 5320 × 7968 ARW and 5304 × 7954 DNG. Keep both issues below.
- Python passed 5,708 with 107 skips. Desktop passed 68 with five skips. Editor initially failed only the stale catalogue row for 118 broker cases. Regeneration and full editor retry passed 1,960 with one skip. Total 7,736 passes and 113 skips.

**V1-097.** December 17 `test-named-stage-c` clicked DNG from a zoomed
RAW. Selection changed but native detail stayed false for 90 seconds.
The old canvas path alone does not prove stale pixels were visible.
Arrow handling updates `detailRequested` before selection. Check the
click path on the Neo. Steve requested the fix be handled there.

**V1-098.** Separate arrow navigation issue. Three Windows runs refused
Sony detail shortly after releasing the HEIC scene. At 4.495–4.573 GB
resident plus 1.012 GB requested, the 5.4 GB target correctly prevented
admission. Bounding debug responses and capturing the displayed canvas
did not reliably avoid it. In one run resident memory later fell to
3.504 GB, but no detail appeared within 90 seconds. The diagnostic
designed to try Z twice never encountered a refusal. The next tracked
run also passed. Investigate release timing and memory sampling before
considering a bounded retry. Preserve the original guard.

## December 17 · Windows pause

**V1-019.** On the RTX 4070 Ti at `fedfb656` (documentation only since
`2194de29`), all nine matched through the normal page GPU search and
CPU certification, including the three earlier refusals. Each made one
revision, preserved stored HDR and restored the full document on Undo.
Worst P95 luminance and OKLab errors were 0.025622 and 0.022061 against
0.06 and 0.05. Keep the earlier refusal controls and old Film notices.
The first DSC09738 probe compared a page value recalculated by analysis
(504.4794 to 500.9202 nits). Stored edit state stayed at 500.9202.
Original photo and grade hashes were unchanged.

CPU certification pairs at 384 pixels, ΔE2000 mean / P99.9. All body
means passed 2. Local errors on P8060847 and the P1011900 shoulder
remain relevant to Steve's V1-055 visual review.

| Photo | Candidates | Body | Shoulder |
|---|---:|---:|---:|
| _DSC7970.ARW | 125 | 0.0060 / 0.0079 | 0.5353 / 2.7690 |
| DSC07654.ARW | 155 | 0.0500 / 0.3795 | 0.9134 / 4.5501 |
| DSC07708.ARW | 125 | 0.0652 / 0.3951 | 0.4909 / 2.7852 |
| DSC07721.ARW | 125 | 0.0778 / 0.5030 | 0.7714 / 2.3280 |
| DSC09738.ARW | 163 | 0.3901 / 1.2606 | 0.8025 / 6.2549 |
| P1011900.ORF | 124 | 0.6071 / 4.6187 | 2.7304 / 13.1653 |
| P8060847.ORF | 145 | 0.7109 / 16.3533 | 1.1850 / 16.1926 |
| PC290598.ORF | 154 | 0.0459 / 0.8459 | 0.5291 / 1.9387 |
| WCFA0332.HEIC | 145 | 0.8669 / 1.8857 | 0.5573 / 4.2822 |

**V1-067.** Local [Windows evidence](../../../../codebase/output/pc-v1-17)
uses disposable profiles and the shared GPU lock. Read each run log
individually. The queue was stopped by request during the last repeat.
The last driver's own lock release records its exit.

- Generated SDR reached 10 as expected. Zoomed Denoise passed region,
  bypass and whole-image checks. Film/Lens passed 4K to Full, all 64
  stock comparisons including extreme HDR, 72 exposures and preset UI.
  Framing and compact Metadata passed. Grade DNG passed eight checks.
  Library DNG passed 59 geometry and 12 picture comparisons at default limits.
- Stage A, temporary recovery, live native, precision-source preemption,
  three RAWs against Grade and codec sources passed. Keep earlier flaky
  results, December 16 ISO/JPEG XL and census evidence, and Mac checks separate.
- Repeated GPU delivery initially lost Playwright while both windows
  remained alive. Omitting hidden delivery network recording on Windows
  as in the baseline passed the diagnostic and tracked rerun with 3 and
  2 GiB grants. Proof matched each file byte for byte. Keep the progress
  404 in the log. Live Export tiles hit the 256 MiB DevTools buffer.
  Rerun with the pending runner change and unchanged 5% limit.
- Stage C passed filter clear. Shared fixtures contained an extra DNG.
  DOM order could count a photo twice. A sorted run verified distinct
  HEIC, ARW and DNG at native size. The tracked rerun overflowed DevTools
  (296691134 bytes). Finish reusable fixture isolation and investigate
  recording before rerunning. Separately, clicking DNG in the filmstrip
  from zoomed RAW selected DNG but native stayed false for 90 seconds
  (`test-named-stage-c`). Check detailRequested and agree behaviour
  with Steve before an app change. Arrow navigation worked.
- Native text paste failed in the tag and plain controls. Windows denied
  clipboard access (5). Rerun on a clipboard-enabled desktop. The isolated
  grade dialog, status, redraw, virtual copies and Undo passed.
  Local Adjustments twice aborted POST /api/delivery/gpu/activity.
  Trace cancellation and replacement before changing any assertion.
- Paused before the grouped suites. Test-only edits remain in the
  working tree. No app or limit change. Independent GPU qualification,
  physical HDR review and frozen release checks remain separate.

## December 16 · Windows Library colour and preview storage

**V1-067.** [JPEG XL](../../../../codebase/output/v1-pc-dec16/jxl-live.log)
opened the real P3/PQ source without an override. Grade reached exact
WebGPU presentation. Both sidebar menus passed. All seven Library
sources passed HDR and SDR at 203 nits, including P3, sRGB and BT.2020
under PQ and HLG. Worst mean / P99.9 rounded up were 0.026463 / 0.063601
in HDR and 0.018989 / 0.079398 in SDR. The 100-nit check remains CPU only.

**V1-095.** [Original ISO AVIF failure](../../../../codebase/output/v1-pc-dec16/iso-live.log).
The four native files existed. The comparison could not find the first
screen preview by its exact source key. The test folder is a Windows
junction. The cache queued the resolved path on D while the viewer asked
to save the path on C. The request returned success without finding any
pending previews. A [small reproduction](../../../../codebase/output/v1-pc-dec16/iso-alias-before.log)
failed only for a second spelling of the same path. Resolve the physical
source before matching. Verify its key before using an alias. Preserve
the displayed path and the original publication checks.

[Nine focused cases](../../../../codebase/output/v1-pc-dec16/iso-alias-guard.log)
passed, including refusal on changed source before disk publication.
The [unchanged real driver](../../../../codebase/output/v1-pc-dec16/iso-resolved.log)
passed on reference, urbanscape, HDR-base and edited AVIFs. It verified
CPU reconstruction, GPU colour preparation, peak measurements, both
stored sizes against Grade at the original 0.001 absolute and relative
limits, native reuse and eight finished colour checks. The Windows
failure is resolved. The earlier Mac miss still needs a Mac repeat.

## December 16 · Windows headless PC checks

`02786092`, Windows PC, local [receipts](../../../../codebase/output/v1-pc-dec16).
CPU work used idle priority and three logical processors during other GPU
activity. No speed or peak memory conclusions. No installed app profile,
personal edit, original or renderer changed.

### V1-019 · Whole Match through the CPU session

For each [verified input](#december-16--windows-sdr-match-sources), open
the saved grade with the current reader in a separate file-backed session.
Call `apply_sdr_match_action` on the whole picture with no browser bridge.
Observe the candidate and target at the normal quality check, without
altering either. Compare all body pixels at or below the 0.75 knee separately
from the shoulder using ΔE2000. The last two columns are the app’s own
P95 checks with its normal shadow floor, limits 0.06 and 0.05. The input
is the 384-pixel analysis proxy, 203-nit white. Denoise loaded off in all
nine. Both lanes loaded the same film stock name on each photo.

| Photo | Loaded stock | Locals | Body mean | Body P99.9 | Shoulder mean | P95 luma | P95 OKLab |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| _DSC7970.ARW | none | 0 | 0.000003 | 0.000 | 0.534 | 0.000000 | 0.000000 |
| DSC07654.ARW | fujifilm pro 400h | 0 | 0.046497 | 0.372 | 0.907 | 0.000944 | 0.001307 |
| DSC07708.ARW | kodak portra 400 | 0 | 0.062864 | 0.391 | 0.486 | 0.000932 | 0.000821 |
| DSC07721.ARW | kodak portra 400 | 0 | 0.073264 | 0.499 | 0.767 | 0.001330 | 0.002138 |
| DSC09738.ARW | kodak portra 400 | 0 | 0.382561 | 1.252 | 0.801 | 0.011684 | 0.007863 |
| P1011900.ORF | none | 1 | 0.609515 | 4.607 | 2.736 | 0.020765 | 0.016300 |
| P8060847.ORF | none | 2 | 0.713239 | 16.370 | 1.186 | 0.021432 | 0.022055 |
| PC290598.ORF | kodak gold 200 | 0 | 0.042004 | 0.840 | 0.520 | 0.001186 | 0.001108 |
| WCFA0332.HEIC | none | 0 | 0.847332 | 2.086 | 0.526 | 0.029489 | 0.015077 |

All nine returned matched, including the three November refusals.
Each changed one revision, preserved HDR and restored the complete
loaded document on one Undo. All photo and sidecar hashes stayed fixed.
Every body mean met the ≤2 target. Keep the high local errors visible,
especially P8060847 (Ektar 100 now loads as no stock in both lanes)
and the fireworks. P8060847’s mean body RGB channel span was 0.000071.
Highlights remain for V1-055. The earlier failures stand for those older
grades. This run does not check the page GPU search or certify appearance.

In separate disposable [flower](../../../../codebase/output/v1-pc-dec16/control-refusal-DSC09738.ARW.json)
and [two-local](../../../../codebase/output/v1-pc-dec16/control-refusal-P8060847.ORF.json)
controls, replace only the test candidates with saturated green. Both
hit the actual safety refusal. The previous SDR, locals, full document,
revision, dirty flag and Undo/Redo counts stayed identical.

### V1-067 · Windows import and cache checks

- [JPEG XL](../../../../codebase/output/v1-pc-dec16/jxl-oracle.json). The verified
  real P3/PQ sample and six P3, sRGB and BT.2020 PQ/HLG fixtures supplied
  structured DATA profiles. At 100 and 203 nits Grade needed no override.
  All 14 CPU source comparisons passed against the independent decoder
  calculation including negative-channel handling. Worst mean ΔE ITP
  0.000014, worst P99.9 0.000044 (rounded up). See the [live Windows check](#december-16--windows-library-colour-and-preview-storage) above.
- ISO gain-map AVIF. CPU Library development of reference, urbanscape,
  HDR-base and edited samples published both 2560 and native files.
  The original key lookup found all eight files. Each reopened from cache
  and both stored planes agreed with Grade at the unchanged 0.001 absolute
  and relative tolerances. The [first diagnostic](../../../../codebase/output/v1-pc-dec16/avif-cpu.log)
  finished comparisons but failed temporary folder cleanup because its
  SQLite connection was open. Closed the disposable process ledger before
  cleanup on [repeat](../../../../codebase/output/v1-pc-dec16/avif-cpu-repeat.json).
  Identical receipts. See V1-095 above for the live Windows result.
- [Headless Edge](../../../../codebase/output/v1-pc-dec16/edge-launch.log)
  159.0.4402.55 opened two 2560 × 1440 pages under the shared lock.
  The cached Leica, DJI and DxO DNG hashes and sizes matched the manifest.
  This establishes the prerequisites only. No GPU DNG render.
- [67 focused tests](../../../../codebase/output/v1-pc-dec16/pc-headless-checks.log)
  passed, covering Match state and bridge, gain maps, DNG and memory
  accounting. Exited Mac children used simulated process rows. The Mac
  physical footprint and independent Canon Proof memory checks stay open.

## December 16 · Windows export checks

### V1-015 · Windows memory accounting control

The curated IMG_0114.CR2, its grade and DSC08360.ARW matched the
manifest by size and SHA-256. On Windows the driver’s once-per-second
process sample and the app both call `app_memory.process_tree` and charge
private commit. They run at different times. The driver groups its
second sample by process category and the page records the app total
when it receives the message. The app can reuse a recent census.
Separate maxima alone cannot identify the cause of the 6.810 GB peak.

In a [headless control](../../../../codebase/output/v1-pc-dec16/windows-census.log)
fresh app and driver polls agreed on the owned process IDs before,
during and after a test helper. Both counted its 39,464,960 private
bytes and both dropped it on exit. This does not clear the actual
Proof memory limit. Keep the 6.6 GB brief and 5.4 GB settled limits.

**December 16 · quiet PC.** [Matched Canon traces](../../performance-table.md#december-16-2026--windows-canon-proof-memory)
pair Windows private commit samples about every 0.21 s with the app’s
monotonic capture ID, page receipt and action events. Use the same
2560 × 1440 isolated Electron driver under the shared lock with
`--photo canon --check-delivery-agreement --memory-trace`. Select
`--formats avif_gain_map` for AVIF alone. Add `--canon-web-default` to
replay the December 5 preset. The default format list adds two Ultra HDR
JPEG exports before either Proof. The current grade loader warns about
older Film Look settings. Leave the original grade untouched.

On the mixed run Electron main grew by about 288 MB per full-size RGBA
upload (3,464 × 5,202 × 16 = 288,315,648 bytes). At the independent AVIF
Proof peak of 5.865 GB it held 2.116 GB, including only about 13 MB JS
heap in use and 4 MB external in the closest Node sample. The next
readings show release during a moderate trim. At 3.923 and 3.938 s after
Proof started, the app and observer counted the same process IDs.
GPU process private commit rose from 1.555 to 1.688 GB. That accounts
for nearly the entire 133 MB gap. The encoder had yet to start. Do not
subtract these bytes or add device VRAM. The old 6.810 GB reading lacks
these rows and still stands. V1-015 remains open.

**Test only.** The recorded [first row attempt](../../../../codebase/output/v1-pc-dec16/canon-rows.log)
and [repeat](../../../../codebase/output/v1-pc-dec16/canon-rows-repeat.log)
both lost their test connection after the first AVIF. Both first files and
their codec inputs matched the ordinary first export. The repeat logged
pending DevTools writes larger than 268,435,456 bytes. The initial
recording control looked for the hidden window before it opened and
stopped before testing. The runner now waits for that window.

For the controlled pair use both formats, Web Default and
`--without-delivery-recording` on both runs. This stops Playwright's
Network subscription on the hidden delivery window only. It uses the
pinned Playwright session and must fail explicitly if that session is
unavailable. Keep the visible page, backend, all in-flight processes,
independent job IDs, exact files and Proof checks. Add
`--canon-socket-rows` for the test-hook comparison. It posts the same
finished RGBA values in at most 32 rows per message through the existing
WebSocket path. The renderer and encoder are unchanged.

On the second ordinary upload run the app caught 5.947 GB and the
observer 5.655 GB. The GPU process rose from 1.566 to 1.857 GB between
3.876 and 3.896 s. Either clock can miss a brief peak. Use both.
With row transfer, Electron main peaked at 0.104 GB against 2.116 GB.
All six finished files, encoder attempts and numerical sources matched
the original mixed control. The cost was 9.36 s across the six actions.
The repeat and fault checks below keep the production transfer unchanged.

### V1-015 · Windows transfer reliability

[Paired evidence](../../performance-table.md#december-16-2026--windows-canon-transfer-reliability).
Use `--canon-sets 3` on both paired runs. The same document stays
open and every save gets a new GPU job. The ordinary control reached
5.984 GB. In the 32-row trial that fell to 4.107 GB. Across 14
actions the extra wait was 14.11 s. All 14 results matched the
control byte for byte. The December 5 peak of 6.810 GB still counts.
Keep the 6.6 GB peak, settled limit below 5.4 GB and system reserve.

Run `--canon-batch-recovery jpeg_ultrahdr` or `avif_gain_map` separately
on the 32-row control. In a disposable delivery window, wait for two
acknowledged packets and hold the next one for cancellation via the
real batch endpoint. Recheck the empty destination after subsequent
jobs. For faults, close the socket or change one component at (1, 64).
Check the exact rejection, one GPU attempt, CPU reason, same source,
finished HDR and SDR, encoder inputs and final bytes against a fresh
forced CPU job. Require a later clean GPU job and ordinary full Proof
without restarting.

CPU and GPU files can differ. All six fallback files matched forced
CPU exactly. All four cancellations left empty folders. The five clean
JPEG and two clean AVIF worker files matched their GPU controls.
The Maximum Fidelity AVIF pair passed both decoded colour gates.
JPEG recovery covered both faults on each lane. AVIF covered HDR
disconnect and invalid SDR. Both formats covered both cancellations.

The [first cancellation probe](../../../../codebase/output/open-export-baseline/canon-rel-03.json)
cancelled without a file. Its test counter skipped the held packet on
release and failed the row-order check. Routing release back through
the counter corrected the test. No checks weakened. One unidentified
404 in the [short control](../../../../codebase/output/v1-pc-dec16/canon-rel-01.log)
remains unattributed. The [long control](../../../../codebase/output/v1-pc-dec16/canon-rel-05.log)
logged a late progress POST for a retired AVIF job. Its ID matched the
successful GPU receipt and exact file. Keep the message in the logs.

This is one photo on the suspect card, with duplicate hidden-window
network capture disabled. It does not qualify the Windows GPU, an
active ceiling, Neo memory or a 20-photo queue. Keep the trial
in tests until Steve decides whether the measured cost is acceptable
for large Windows gain-map transfers. Recheck the unmodified app path
after any integration, including cancellation and fallback.

### V1-015 · Windows production transfers

Steve approved integrating the smaller transfers. Paused on December
16 at his request before the extended direct-transfer checks. The
working candidate is **unqualified**. The earlier trial switch has been
removed. The observer records the actual request. The Windows baseline
omits duplicate hidden-window binary recording and checks server errors.

After the [queue repair](#v1-096--retired-windows-delivery), the socket
path twice failed to open its SDR connection, in [JPEG Proof](../../../../codebase/output/v1-pc-dec16/canon-win-02-worker.log)
and in the [last healthy worker control](../../../../codebase/output/v1-pc-dec16/canon-win-03-worker.log).
The cause of the connection failures is unknown. Both jobs reported
CPU and matched the earlier forced CPU file. All six GPU JPEG exports
matched their earlier GPU file. Comparing the CPU Proof with the GPU
exports failed the colour gate. The test stopped on the first pair
group before retaining numerical differences. The diagnostic now keeps
failed comparisons and checks decoded JPEG worker controls as well as AVIF.
No retry or guard changes. Keep the discrepancy open.

The candidate sends the same float rows in acknowledged local HTTP
requests. [December 16 measurements](../../performance-table.md#december-16-2026--windows-direct-row-candidate).
Steve approved the December 17 run. Use the locked Windows open-export
baseline with `--photo canon --formats
avif_gain_map,jpeg_ultrahdr --check-delivery-agreement --memory-trace
--canon-web-default`. Add `--canon-sets 3`, then separately
`--canon-batch-recovery jpeg_ultrahdr` and `--canon-batch-recovery avif_gain_map`.

**December 17 · RTX 4070 Ti.** Candidate `84219c32` and the docs-only
head `5ec75f0b` have identical app and test code. All twelve saves and
both Proofs matched their format's earlier GPU control byte for byte.
The AVIF worker run passed. The JPEG worker run passed its cancellation,
one-attempt fault recovery and later GPU jobs, and failed its decoded
CPU/GPU colour gate. All six injected faults across the two worker runs
matched their independent forced-CPU files and all four cancellation
destinations stayed empty. The four HTTP 404s were delayed row uploads
for the cancelled jobs. The two earlier SDR socket-open failures
produced exact CPU files. This replay used direct HTTP for both lanes.
[Timings and memory](../../performance-table.md#december-17-2026--windows-canon-direct-row-qualification).

Both Windows private-commit totals reconciled against their process
rows. At the JPEG relay peak the observer counted the same process IDs
94 ms earlier. The Electron GPU process accounted for 874.8 MB of the
875.1 MB difference between those samples. The larger readings remained
within the 6.6 GB brief limit and settled below 5.4 GB. The historical
6.810 GB breach stands. Keep V1-014 separate.

**JPEG colour.** The fresh CPU and GPU Proofs, worker controls and the
December 16 socket-fallback comparison reproduced the same two file
hashes for their respective renderers. The finished HDR and SDR
inputs also matched the hashes recorded in the original comparison.
Before encoding, mean / P99.9 were 0.0423 / 0.2815 HDR and
0.0159 / 0.1493 SDR. After JPEG reconstruction they were
1.6592 / 14.9372 HDR and 0.2395 / 3.7792 SDR, against mean below 1
and P99.9 at most 3. The decoded maxima were 61.2229 ΔE ITP at
(3294, 5175) and 13.1004 ΔE 2000 at (1755, 3191). There were
3,185,493 HDR and 54,550 SDR pixels above 3. The embedded JPEG base
differed by up to 18 / 19 / 20 RGB code values and the gain map by
134 / 127 / 171. This is repeatable amplification of small finished
input differences through the JPEG delivery codec. The failure is
visible in the stored renditions, and the healthy GPU files repeat
exactly across days. Review any proposed JPEG output change with Steve.
[Per-channel values and coordinates](../../../../codebase/output/v1-pc-dec17/jpeg-finished-differences.json).

**JPEG isolation, December 17 at 87527467.** Fresh locked Canon Proofs
and all four finished arrays matched their earlier SHA-256 values. Replaying
the writer offline reproduced both files byte for byte. The Web Default
SDR codes after flooring and 8-bit rounding passed at 0.0308 / 0.9804
(mean / P99.9 Delta E 2000). Of 54,059,184 channel samples, 1,518,309
differed by one code and 307 by more. Compressing the base at Q85 with
4:2:0 and decoding it raised the pair to 0.2395 / 3.7792.

Starting from the GPU control, swap one input and rebuild the full-size
Q88 gain map from the compressed base each time. Compare every decoded
pixel with the production colour check at 203 nits.

| Changed input | HDR mean / P99.9 Delta E ITP |
|---|---:|
| CPU compressed SDR base only | 1.2509 / 14.8418 |
| CPU HDR with GPU base and GPU peak | 0.8528 / 10.1146 |
| CPU HDR with GPU base and CPU peak | 0.8528 / 10.1146 |
| Both CPU inputs | 1.6592 / 14.9372 |

Either input alone can fail. The effects overlap. Peak metadata did
not explain the failure. A Q100 map alone gave 1.0598 / 5.7576.
Even sharing the CPU base with a Q100 map gave 0.6656 / 4.8632.
Q100 for both with 4:4:4 gave SDR 0.2300 / 2.6805 and HDR
1.1461 / 5.6790 at 47.7 MB versus 7.4 MB. Keep the preset and limits.
These controls isolate the amplification to base compression and the
gain-map path. They do not separate map calculation from map compression.
Review [matched crops](../../../../codebase/output/jpeg-isolation-17/review.html)
as sRGB previews. Actual HDR appearance needs an HDR display.
Local [swaps](../../../../codebase/output/jpeg-isolation-17/probe.log),
[controls](../../../../codebase/output/jpeg-isolation-17/steps.log) and
[shared base](../../../../codebase/output/jpeg-isolation-17/shared.log).

**Renderer precision, December 17 at b6423457.** Steve saw no visible
difference in the daylight crops and requested CPU/GPU isolation. The
following measurements use the original Canon, Denoise off, no resize
or sharpening. A fresh forced CPU Proof matched the prior SHA-256.
An offline strip replay using its captured source and adjustments
matched every finished CPU channel. The GPU reference is the previously
verified full-size Proof. The original worst single pixel before encoding
was 0.655 HDR or 0.366 SDR. No pixel crossed 3 in either lane.

The source transport requests rgba16f and the GPU stores the graded
picture in rgba16float before final output mapping. Model these separately
in CPU scratch using nearest half on input and rounding toward zero at
creative storage. The latter is an empirical fit for this Windows GPU,
not a portable rounding guarantee. For SDR, round before peak measurement
and highlight compression. Compare all 18,019,728 pixels against GPU.

| CPU replay | HDR mean absolute RGB error | SDR mean absolute RGB error |
|---|---:|---:|
| Unmodified | 0.000039300 | 0.000116949 |
| Half source only | 0.000028295 | 0.000073158 |
| Creative storage only | 0.000028735 | 0.000087568 |
| Both | 0.000000822 | 0.000002441 |

Both steps cut mean absolute channel error by 97.9% per lane. Exact
three-channel pixel matches reached 96.74% HDR and 85.90% SDR.
Pre-encode mean / P99.9 fell to 0.00172 / 0.08643 HDR and
0.00072 / 0.03538 SDR. Rounding SDR only after output mapping left
0.00002175 mean absolute RGB error. Rounding HDR to nearest at both
steps left 0.00002727. The residual arithmetic differences remain
unattributed. This experiment adjusted CPU scratch only.

With the unchanged Web Default writer, differing base channel codes
fell from 1,518,616 to 36,078. Decoded SDR passed at 0.01596 / 2.03661.
HDR mean passed at 0.13221 but P99.9 still failed at 9.47596. Keep
CPU precision and the original gate. Do not ship this emulation.
Local [replay](../../../../codebase/output/precision17/replay.log),
[SDR storage](../../../../codebase/output/precision17/creative.log) and
[delivery check](../../../../codebase/output/precision17/verify.log).


**Partial POST with a 1,000-nit cap.** The broker regression reproduced
HTTP 500 on a client disconnect after part of a row. The shared pixel
receiver now handles that disconnect as HTTP 409 without crediting the
incomplete upload. In the real app the backend recorded 4,096 of
1,773,568 bytes for SDR row 64 after two complete acknowledgements.
The two cancellations stayed empty. The interrupted job used one GPU
attempt and matched the forced-CPU file, and the next GPU job and full
Proof matched the initial GPU control. The highest pre-encode value was
1,000 nits and every final reconstruction reached 999.84 nits. The
existing colour gate still failed for the capped JPEG controls.
[Fault receipt](../../../../codebase/output/v1-pc-dec17/in-flight-capped.json).

The grouped Python run passed 5,703 with 112 skipped. Five of those
skips came from the isolated photo cache and passed against the
restored read-only Library fixtures. The first editor run failed its
disposable-profile negative case because the test temp path contained
`test-`. The full retry passed 1,960 with one skip after using a
neutral temp path. Desktop passed 68 with five skips. Final coverage
was 7,736 passes and 113 skips. The changed broker inventory records
118 cases, which also passed as an isolated group. V1-015 remains open
for JPEG colour qualification.

### V1-096 · Retired Windows delivery

The [first production replay](../../../../codebase/output/v1-pc-dec16/canon-win-01.log)
failed queue reliability despite exact files. The [backend log](../../../../codebase/output/v1-pc-dec16/canon-win-01-queue.log)
shows a successful GPU turn followed by a queue poll trying to reopen
released source memory (WinError 2, HTTP 500). The job directory still
contained a request for that same mapping. A separate late progress
404 belonged to a successful JPEG. Preserve both observations.

Holding the real request open across completion reproduced the
[same error with the prior cleanup](../../../../codebase/output/v1-pc-dec16/canon-win-lock-before.log).
Recursive cleanup could delete the claim and cancellation markers while
Windows kept the request. The original reader is unknown. Remove the
request first on Windows. On failure retain the markers through the
next sweep and exclude cancelled work from the busy signal.
[15 focused checks](../../../../codebase/output/v1-pc-dec16/canon-win-lock-after.log)
passed, including a poll during the lock, collection after release,
preemption, rejection of stale uploads and transfer selection.
The Windows baseline now fails on hidden HTTP 5xx responses even when
all published files match.

**December 17 verification.** The candidate sustained fourteen fresh
GPU jobs with zero HTTP 5xx responses, queue errors or WinError 2.
The spool watcher started after the first two requests and observed
the remaining twelve retire while the app stayed open. The spool was
empty at the end. The JPEG and AVIF worker runs observed all seventeen
and twelve directories respectively, including cancelled jobs, and
finished with empty spools. The Windows locked-request and live
preemption regressions passed in the 118-case broker suite and in
the grouped Python suite.
[Sustained request trace](../../../../codebase/output/v1-pc-dec17/sustained-spool.jsonl).

### V1-021 and V1-094 · Windows file protection

[NTFS](../../../../codebase/output/v1-pc-dec16/file-safety-NTFS.log)
and [exFAT](../../../../codebase/output/v1-pc-dec16/file-safety-exFAT.log)
each passed 20 tests and skipped two POSIX cases. All five damaged RAW
thumbnail cases discarded the bad entry and served the rebuilt cache.
[Windows shutdown](../../../../codebase/output/v1-pc-dec16/owned-stop.log)
stopped an owned test backend and its encoder child. A second stop was
safe and an unrelated control kept writing. Only the physical HDR badge
review remains for V1-021.

**P0 · V1-094.** The [different-file control](../../../../codebase/output/v1-pc-dec16/windows-identity.log)
preserved a replacement even with identical size and modification time
on both drives. Node and Python agreed on the file ID, size and timestamp.
A fresh approval succeeded. The [same-file probe](../../../../codebase/output/v1-pc-dec16/windows-equal-size-edit.log)
showed a different risk. With an immediate equal-length edit, the old
approval was accepted 1/3 times on NTFS and 3/3 on exFAT.

The [shared export executor](../../../../codebase/output/v1-pc-dec16/windows-equal-stage.log)
then staged disposable test bytes and changed the approved file in place
after 0.2, 0.5, 0.5 and 1.0 seconds. No timestamp manipulation. NTFS
asked again 4/4 times. On exFAT the 0.2 s and one 0.5 s case overwrote
changed bytes because all identity fields were identical. Preserve this
failure. No user files involved. Steve approved checking contents on December 16.

V1-094 now checks a streamed SHA-256 fingerprint at the prompt, on
approval and immediately before replacement. The last check and rename
are separate operations. The deterministic last-byte change got through
both before rendering and during staging on each volume before the fix.
Afterwards [NTFS](../../../../codebase/output/v1-pc-dec16/overwrite-final-NTFS.log)
and [exFAT](../../../../codebase/output/v1-pc-dec16/overwrite-final-exFAT.log)
each passed 19 checks with two POSIX skips, including read failure cleanup.
In the real app on [NTFS](../../../../codebase/output/v1-pc-dec16/overwrite-ntfs.log)
and [exFAT](../../../../codebase/output/v1-pc-dec16/overwrite-exfat.log),
Cancel kept the equal-length edit after a second prompt. A replacement
during GPU work survived until fresh approval. CPU and GPU AVIFs validated.

## December 16 · Windows delivery reply

**V1-093.** During V1-092 verification, an intentionally bad SDR
WebSocket result was rejected, then a fresh job reused CPU fallback.
The [initial failure](../../../../codebase/output/v1-pc-dec16/round-python.log)
showed a generic delivery failure followed by two cache hits. A
[traced repeat](../../../../codebase/output/v1-pc-dec16/round-retry-diagnostic.log)
reproduced this twice with HTTP. Windows denied opening the published
`result.json`, hiding the job-specific rejection from the worker.

On Windows only, wait one 30 ms poll after this permission error and
read the same reply once more unless cancelled. Three injected file
cases failed [before](../../../../codebase/output/v1-pc-dec16/round-locked-before.log).
All [nine focused cases](../../../../codebase/output/v1-pc-dec16/round-locked-after.log)
passed with the change, including persistent denial and cancellation.
[Forty rounds](../../../../codebase/output/v1-pc-dec16/round-retry-confirm.log)
of six invalid-pixel cases passed 240/240. Check the reported reason,
both lanes, no GPU resubmission and a fresh job on the next request.

The [real-app guard](../../../../codebase/output/v1-pc-dec16/round-result-guard.log)
ran separately on Windows under the shared lock in a disposable
2560 × 1440 profile. Injected HDR, SDR and SDR Peak Fit faults each
logged one rejection and used one GPU turn. All three Ultra HDR JPEGs
matched the forced CPU file byte for byte. The unmodified GPU files
before and after also matched each other. This small synthetic test
does not qualify the PC GPU for V1-014.

Final local suites passed 7,721 with 113 skips. [Python](../../../../codebase/output/v1-pc-dec16/round-final-python.log)
passed 5,641 parallel and 52 serial, [editor](../../../../codebase/output/v1-pc-dec16/round-final-editor.log)
1,960 and [desktop](../../../../codebase/output/v1-pc-dec16/round-final-desktop.log)
68. Existing Starlette deprecation warning. No new Mac or hosted run.

## December 16 · Windows SDR Match sources

V1-019, `9d3b0b46`. Read the eight original saved examples under
`output/test-photos/sdr-match-tone-fit` and the separate cached
`_DSC7970.ARW.hdrf`. All nine photos matched their saved SHA-256
fingerprints, including DSC09738, PC290598 and _DSC7970 from the
[three refusals](../../performance-table.md#november-27-brighter-sdr-match-target-pc).
All nine edits produced HDR and SDR Film Look notices in the current
loader. Eight also reported Denoise, with WCFA0332.HEIC the exception.
P8060847.ORF’s saved HDR Ektar 100 loads with no stock. Preserve the
originals. A current-loader comparison must record the loaded grades
before measuring Match and keep the historical results separate.
No Match action or grade write in this inventory.

## December 16 · Windows Clean Grain and media

Windows PC, 2560 × 1440, isolated checkout of `stabilization/v1` from
`c96b12a7`. The [hosted deterministic run](https://github.com/LucienMidnight/hdr-finisher/actions/runs/49709005973)
passed on that parent. It does not cover the following local changes.

**V1-013.** All four CPU split reference cases failed before the fix.
The full-width strips agreed in a separate diagnostic. Misaligned tile
windows affected the wavelet and fringe magnitude, and cropping before
the last colour projection could change a sample even with matching
inputs. Keep the original independent 419 × 454 calculation. Align
the offline windows outward and project before cropping. All four
132 × 132 tile and 124-row strip comparisons passed exactly. Require
partial windows and also exercise the resolver on 132 px tiles with
Evenness off. Four prepared CPU outputs (419 × 454 and 537 × 731,
Color Splotches 100% and 83%) matched their pre-change SHA-256 hashes.
The Mac renderer, release limits and tests for encoded files remain
unchanged. Keep the earlier AVIF failure on the discarded arithmetic.

**V1-066.** The PC setup verified all 61 manifest entries, including
the ten November RAWs and the protected project. No missing or changed
entries. The cached `saved-grades/DSC07060.ARW.hdrf` names DSC07060.ARW.
No active test or tool requires it. The DSC00950 relink is independent.
The extra-file check reports 17 additional files. Leave them in place.
Use only verified sources in individual checks. Do not qualify a
whole-folder run against this directory.

- Eight additional HDR Finisher edits for A7R00619.exr, DSC00786.ARW,
  DSC05293.ARW, DSC05622.ARW, IMG_0790.CR2, IMG_3129.CR2, PC131157.ORF
  and _DSC7970.ARW.
- Two XMPs for DSC01212 and DSC05622, three DxO sidecars for DSC00786,
  DSC05293 and DSC05622, and four IMG_0790 DxO TIFF variants.

**V1-065.** Windows, shared lock and disposable 2560 × 1440 desktop.
Direct and tiled comparisons at 256 and 512 px had zero differing
pixels. The six-tile Detail stack reused all 18 analyses on repeat
and local Amount, rebuilt 12 on global Amount, and rebuilt 6 + 12 on
Sharpen Radius. The exFAT picker check used `DSC00264.ARW`, plain
and with a disposable current Clean Grain and Portra 400 grade at
50 in both lanes. At Fit and 100%, HDR and SDR, 56/56 requests returned
200, including 40 overlays and eight picks. No Exposure interception.
The original RAW and grade still matched the manifest. The cached
RAW matched and the working folder returned to having no sidecar.
Functional coverage only, 1× display and `--check-only`. Separate
the original Mac Retina check and any future timing comparison.

**Windows preview failure, V1-092.** `denoise-adaptive-parity.js`
passed the dark-edge comparisons and all three packed comparisons
(921,041 pixels), then failed the 1500 × 1000 Clean Grain comparison
at 100% with colour cleaning enabled. The driver deliberately uses
CPU preparation and a GPU blend here. The same failure occurred on
the original `c96b12a7` renderer. The candidate's full CPU reference
matched the original bytes. No GPU fallback cleared the failure.

Replaying the packed base, colour and Evenness terms showed two
conversions toward zero, after the colour mix and after adding Evenness.
That replay matched all 4,500,000 captured RGB values. 1,540 exceeded
the existing half-precision allowance (0.0342%, limit strictly below
0.01%, worst ratio 1.098). With just the final write rounded to nearest
in an offline calculation, zero exceeded it and the worst ratio was
0.879. This could shift a displayed channel by 0.0004883 on this image.
The original runs stopped at this assertion.

**V1-092 verified on Windows.** Steve approved the preview trial on
December 16. Round only the final CPU-prepared RGB after Evenness.
The [first run](../../../../codebase/output/v1-pc-dec16/round-preview.log)
and [repeat](../../../../codebase/output/v1-pc-dec16/round-confirm.log)
passed under the shared lock in separate 2560 × 1440 profiles on the
RTX 4070 Ti. Both reached 0.88 times the allowance at worst. The repeat
counted 0 of 4,500,000 outside it and checked rounding exactly across
adjacent partial tiles, including signed values, highlights and ties.
All three packed comparisons matched across 921,041 pixels. HDR and
SDR Fit versus downscaled 100% comparisons passed, as did dark edges,
Color Splotches zero versus off, reuse and Recalculate. The driver
explicitly selects CPU preparation with GPU blending. Keep GPU-prepared
layers, Proof, export and limits unchanged. This check does not resolve
V1-014 delivery or V1-083 on the Neo.

[Windows records](../../../../codebase/output/v1-pc-dec16) include the
original four failures, focused repeat, editor, desktop and Python
suites, Detail, picker and both failing preview runs. The original
suites passed (7,718 passed, 113 skipped). On the preview change the
editor (1,960), desktop (68) and serial Python (52) checks passed.
Parallel Python passed 5,637 with one failure in the separate Windows
delivery handoff after a deliberate SDR rejection. Keep the
[failed run](../../../../codebase/output/v1-pc-dec16/round-python.log)
and [file access diagnostic](../../../../codebase/output/v1-pc-dec16/round-retry-diagnostic.log).
No hosted checks on these local changes.

**December 16 · V1-088 verified on the Neo.** [Three committed surveys](../../performance-table.md#december-16-2026--first-scroll-verification-on-macbook-neo)
on `db141566` showed 50/50 each. EXR appeared at 27.535–29.734 s.
Keep the 30 s first scroll for release. Its smallest margin was only
0.266 s. No colour decision for DSC01287.exr. The app recovered after
a deliberately dropped AVIF response. Keep the earlier missed photos.
Normal macOS pressure across 1,092 samples. Minimum available 3.865 GB.
One secondary Mach estimate was 1.839 GB. Keep the independent Sony
V1-083 warning open. Local checks 7,717 passed, 114 skipped. No push.

**December 16 · V1-088.** [EXR and RAW preparation](../../performance-table.md#december-16-2026--first-scroll-exr-on-macbook-neo)
preserved samples. A separate failed AVIF transfer left its source
claimed. Retain 42/50 and the earlier first-scroll misses. Check
interrupted transfers and repeat the all-files survey.

**December 16 · Integrated Mac checks.** [Local suites](../../performance-table.md#december-16-2026--integrated-library-checks-on-macbook-neo)
on `f7c0f8ef` passed 7,711 with 114 skipped. No hosted CI on this
revision. V1-088 remains active. The EXR waited 26.86–27.69 s for room
before the first scroll. Retain all the existing memory limits.

**December 16 · V1-091.** [Unpacked Mac app](../../performance-table.md#december-16-2026--mac-library-package-check-on-macbook-neo)
on `d8b07b55` passed the decoder, notices, signature and corrected
overwrite check. Keep skipped larger layouts separate. No installer.

**December 16 · Mac Library integration.** Steve approved the
[dedicated decoder](../../performance-table.md#december-16-2026--mac-library-avif-integration-on-macbook-neo).
All four AVIF pairs matched. Both original surveys showed the AVIF
and missed the EXR on the first scroll. Keep V1-088 open. Preserve
the separate V1-083 warning, Grade import and delivery path.

**December 16 · Local checks.** [Neo suites](../../performance-table.md#december-16-2026--local-suites-on-macbook-neo)
on `9fc19b45` passed 7,704 checks with 114 skipped. The Mac used its
ordinary decoder. The separate Library surveys still need reliable
50/50 coverage. Hosted CI, PC checks and release qualification remain
separate.

**December 16 · V1-088.** [Isolated native AVIF trial](../../performance-table.md#december-16-2026--isolated-avif-decoder-on-macbook-neo)
matched all four files, both renditions. AVIF appeared in both full
surveys. First-screen EXR still missed one scroll. A global install
also affects Grade and delivery decodes. Keep the trial separate pending
Steve’s decision about Library-only integration. No new colour assumption.

**December 16 · Neo verification.** [Six mixed edits](../../performance-table.md#december-15-2026--compact-clean-grain-fit-on-macbook-neo)
passed after a smaller Fit workspace on the Canon. [Saving, recovery,
launch and cancellation](../../performance-table.md#december-16-2026--library-and-recovery-on-macbook-neo)
passed. V1-086 and V1-087 passed reserve and GPU checks.
[Single](../../performance-table.md#december-16-2026--single-display-rows-on-macbook-neo)
now passes the drawing limits. Keep V1-088 cold folder coverage and
V1-083 default Sony delivery open. No Windows or candidate credit.

**December 15 · Neo follow-up.** [Cold Library failures](../../performance-table.md#december-15-2026--cold-library-checks-on-macbook-neo)
reopen coverage under normal desktop activity. V1-086 tracks overlapping
DNG and CPU memory, V1-087 the late TIFF preview, V1-088 the original
50-photo survey. Keep V1-083 independent. The default Sony warning,
earlier failures and all limits stand. Steve authorised testing through
this thread. Keep changes local and Windows qualification separate.

**Aim.** A photographer can edit, save, reopen, inspect and deliver the intended
picture on supported hardware without losing work. Protect that workflow with
repeatable checks so later features can be evaluated against v1.

Use the [master PRD](../../../product/PRD.md) for scope, module PRDs for decisions
and [AGENTS.md](../../../../AGENTS.md) for testing, permission and machine rules.
Keep new feature ideas outside the stabilisation queue unless Steve approves
a scope change. Preserve the existing quality, memory and timing limits.

## December 15 · V1-081 production integration

Steve approved production integration for v1 on the Neo. Use normal
macOS and T3 activity in real-world qualification. Keep the original
memory rules, all failure evidence and the default CPU queue distinct.
[Delivery scope](../../../product/modules/export-and-proof.md) and
[measurements](../../performance-table.md#december-15-2026--integrated-clean-grain-on-macbook-neo).
Exercise the hidden renderer through normal delivery scheduling. The
instrumented production checks observe the broker and real file, with
no idle Grade transfer or substituted renderer. Retain explicit CPU
and diagnostic controls. Leave hardware-wide policies for after v1.

[Committed production controls](../../performance-table.md#december-15-2026--production-clean-grain-controls-on-macbook-neo)
on `b810dc4e` passed cold delivery, fresh Proof and forced refusal.
The default Sony repeat held the reserve under normal pressure. Keep
V1-083 open. Steve approved a separate production six-photo run after
the local suites. Use `--batch=production-six` with the original controls,
same queue order and acceptance rules below. Require six distinct broker
admissions, six worker processes and matching mixed-renderer reports.
The experimental bridge must stay unused.

[Production result](../../performance-table.md#december-15-2026--six-production-clean-grain-exports-on-macbook-neo) on
`bd684d5c` passed 6/6 in 209.77 s. Sony 60.36 and 60.87 s. Six unique
GPU admissions, CPU finishing, exact references and truthful progress.
Normal pressure through 861 samples. Peak 2.246 GB, minimum available
4.209 GB, secondary minimum 2.087 GB. The six exports cover three
originals. Keep the 20 distinct default originals on `cb866ea7`
separate. Neither establishes a Windows result or qualifies a release.

[Grouped local suites](../../../../codebase/output/v1-081/integrated/checks)
passed 1,955 editor, 73 desktop and 5,670 Python checks. One editor and
113 Python skips. Existing Starlette deprecation warning. All 466
inventory counts matched. The catalogue and runner subset passed 39
with one skip, already included. The complete editor repeat after the
driver update also passed. No new hosted run. No push.

### V1-083 after integration

[Default Sony and Canon](../../performance-table.md#december-15-2026--default-pair-after-clean-grain-integration-on-macbook-neo)
on `bd684d5c` matched the CPU controls and both new full-size Proofs.
The paired observer saw normal pressure in 440 samples. The earlier
1.089 GB failure remains open. The original automatic 20-photo run
lacks simultaneous host readings. Keep the distinct inputs and order
if repeating it. Steve approved one [integrated repeat](../../performance-table.md#december-15-2026--paired-20-photo-reserve-check-on-macbook-neo).
20/20 matched on `8da7ff9e`. No pressure change to diagnose. Keep
the original failure open. Steve subsequently authorised necessary
testing in this thread. The shared lock and all limits still apply.

### V1-085 open Grade reserve

[Two-edit production check](../../performance-table.md#december-15-2026--open-grade-reserve-failure-on-macbook-neo) on `8da7ff9e` failed the reserve
during the first edit and its return to Library. Preserve all three
open Grade failures. Require the full two-edit control on any fix.

[Recorder control](../../performance-table.md#december-15-2026--grade-debugger-storage-on-macbook-neo)
passed both edits after three unsuccessful app experiments. Keep
the fix confined to inspector storage for this macOS JPEG XL driver.
[Standard launcher](../../performance-table.md#december-15-2026--verified-grade-returns-on-macbook-neo)
at `dc91c42a` passed both edits and every return check. Peak 2.121 GB,
minimum available 3.865 GB. Both host readings recorded. No app policy
or pixel changes. V1-083 remains separate. Keep its original failure
and capture the next pressure transition during ordinary use.

[Local suites](../../../../codebase/output/v1-081/integrated/observer-checks)
passed 1,956 editor, 73 desktop and 5,670 Python checks. One editor
and 113 Python skips. Existing Starlette deprecation warning. Inventory
matched all 466 files. The catalogue and release-runner subset passed
39 with one skip, already included. No new hosted run or PC testing.

## December 15 · V1-081 sustained Clean Grain check

[Committed Sony and Canon results](../../performance-table.md#december-15-2026--committed-highlight-sampling-on-macbook-neo)
passed at `a50d1b24`. Steve approved one 6–9 minute check, two passes
through DSC00636.ARW, IMG_7723.CR3 and P1010004.ORF. Keep the approved
default 20-photo queue separate. Run `--batch=six` on the Neo in the
same locked disposable setup. Use one queue, six fresh workers and
unique sequence names. Time submission to each publication and final
completion. Require exact control files, frames and maps, one GPU
attempt per photo, unchanged validation and ceilings, all six worker
footprints, settled memory and the original host reserve. At the third
publication require the remaining estimate within the same 25% because
the second half repeats the first. Never reach 100% early. Keep load and
screen-lock evidence. No renderer or output approval.

[Result](../../performance-table.md#december-15-2026--six-clean-grain-exports-on-macbook-neo)
on `a50d1b24` plus the six-photo helper. All six validated files,
frames and maps matched their references. No GPU fallback. The half
estimate, publication order and memory limits passed. This used two
passes of three photos. It does not qualify the shipping route, a
quiet comparison or a longer run. Keep both experiments isolated.
The [observer replay](../../../../codebase/output/v1-081/sample/six-replay.log)
also rejected early completion, the wrong map and misordered outputs.

[First grouped checks](../../../../codebase/output/v1-081/sample/checks) on
`a50d1b24` and [final checks](../../../../codebase/output/v1-081/sample/six-checks)
including the new driver each passed 1,955 editor, 73 desktop and
5,660 Python checks. One editor and 113 Python skips. The existing
Starlette deprecation warning remains. Inventory counts matched all
466 files. The focused catalogue and runner selection passed 39 with
one skip, already covered by the editor suite. No hosted run or PC
qualification for these local changes.

### Before production approval

At the six-photo checkpoint the [delivery broker](../../../../codebase/backend/hdr_finisher/gpu_delivery.py)
did not stream Clean Grain JPEG XL. Its existing full-frame trial
would budget 4,709,860,608 bytes for the original Sony before the
desktop or other inputs. That is 50,089,440 pixels at 12 bytes for
the source and 76 for the working estimate, plus 288 MiB. It already
exceeds the 4 GB ceiling. Do not enable it or lower the estimate.

The successful diagnostic instead used an idle Grade renderer, bounded
GPU sections and a disposable file handoff. Before considering production,
exercise that bounded work under normal delivery priority, cancellation
and live shared reservation checks, including the CPU transfer. Test
competition from Grade, a refusal before work starts and a rejected
return after one attempt. Preserve manual CPU, all cache boundaries and
the original default-grade policy. Seek Steve's approval before any
shipping or appearance change.

The [export and Proof responses](../../../../codebase/backend/hdr_finisher/models.py)
have one renderer field. The [batch result](../../../../codebase/frontend/batch-export.js)
also shows its fallback reason. Preserve separate evidence for Grain,
finishing and encoding so a successful mixed route is distinguishable
from a rejected GPU result that completed on CPU. Verify the actual
app report and matching Proof as well as the diagnostic. No change
to these contracts was made.

## December 15 · V1-081 bright-pixel check

[Sampling trial](../../performance-table.md#december-15-2026--sampling-clean-grain-highlights-on-macbook-neo)
on the 8 GB Neo. Preserve the original 50 MP Sony at full size.
Run `tests/performance/grain-native-readback.js` through the shared
lock and Electron launcher. Use `--batch=gpu-sample` or
`--batch=default-sample`. The first evenly spaced trial missed and
failed the time estimate. The normal route still corrected the file.
The new sample checked fewer pixels and found a real overshoot. Require
the predicted plane and all real decodes to match the control maps.
Use the ordinary correction loop with its exact retry order and private
scratch. Check the validated digest against the delivered file.
A deliberate miss with `--batch=gpu-miss` passed both ordinary decodes.
Cancellation during prediction with `--batch=cancel-predict` stopped
without publication. A fresh full-size Proof and one-attempt CPU
recovery passed. Preserve the first Canon transfer and Olympus estimate
failures. The six-photo result above covers a short sustained run. App route reporting remains open.

For the additional cameras, use `--batch=survey` and a single
`--photo=IMG_7723.CR3` or `--photo=P1010004.ORF`. Each runs CPU, ordinary
GPU and sampled GPU workers in order. Compare every finished pixel to CPU,
then require the GPU files, frames and all peak maps to agree exactly.
These runs share a desktop and do not establish sustained or quiet speed.
Keep the survey's test estimates separate from approved V1-082 and
the original 50 MP CPU progress check. No shipping change.

## December 15 · V1-083 desktop observation and V1-081 sample

[Default delivery](../../performance-table.md#december-15-2026--sony-desktop-memory-on-macbook-neo)
passed under the shared lock. Keep simultaneous observations on the next
short trials. Group the local suites with the sampling change.
Budget 0.5 s for the sample, under a tenth of the wasted 5.22 s.
Keep 5% timing noise and all prior delivery, progress and memory gates.
Only a rounded value strictly over the limit can trigger full prediction.
A miss still requires normal correction, real decoding and validation.

## December 15 · V1-081 combined Sony diagnostic

[Worker results](../../performance-table.md#december-15-2026--combined-clean-grain-trial-on-macbook-neo). Keep the
original `--batch=cpu` and `--batch=gpu` controls. Only the separate
`--batch=gpu-predict` experiment anticipates one correction. Compare
both full map digests to the real GPU control. Require identical GPU
Proof and file hashes, real final decode and validation, the same
colour and ceiling limits and simultaneous memory checks. Keep the
2 s maximum gap during completed sections and check the remaining time
within 25% at the last section, consistent with the existing CPU rule.
The earlier failed progress run and the CPU reserve warnings stay recorded.

The [default Sony control](../../performance-table.md#december-15-2026--sony-without-correction-on-macbook-neo)
found no correction and 5.22 s of extra work. Keep prediction off by
default. Test whether a small sample can prove that a correction is
needed before paying for the full map. A miss must retain normal
encoding, real decoding, correction and validation. Before considering
production, measure quiet matched waits and check multiple photos. Keep the app
renderer unchanged pending Steve's approval. No Windows result.

[Local checks](../../../../codebase/output/v1-081/combined/checks) passed
1,955 editor, 73 desktop and 5,660 Python checks. One editor and 113
Python skips, existing Starlette warning. Counts matched in all 466
inventory files. Catalogue and runner passed 39 with one skip.

## December 15 · V1-081 and V1-083 automatic Neo delivery

Steve approved a narrow CPU selection for the tested default RAW batch
recipe and matching full-size Proof. [The two-photo check](../../performance-table.md#december-15-2026--automatic-raw-strips-on-macbook-neo)
requires automatic selection, actual strip use, the original CPU digests
and fresh Proof identity. Keep the first Sony and Canon in order.
Use the existing shared lock and `--batch=queue-smoke` with CPU forcing
off. The diagnostic GPU row modes alone bypass this new choice and
retain the old app ceiling check. Never count experimental runs as
automatic delivery. The [broader decision](../../../product/modules/export-and-proof.md#6-open-work-in-order)
is after v1. Keep the separate CPU warning in the register.

[Local checks](../../../../codebase/output/v1-083/neo/checks) passed 1,955
editor, 73 desktop and 5,660 Python checks. One editor and 113 Python
skips, existing Starlette warning. All 466 inventory counts matched.
Catalogue and runner passed with one skip. [Focused tests](../../../../codebase/output/v1-083/neo/policy.log)
passed 177 with three skips. These include 24 new cases for hardware,
recipe boundaries, explicit CPU selection and switching between CPU
strips and a GPU pair. Platform simulations do not qualify Windows.
[Locked repeat on 31c316ae](../../../../codebase/output/v1-083/neo/committed.log)
passed both automatic deliveries and fresh Proofs.

Steve approved one [automatic 20-photo repeat](../../performance-table.md#december-15-2026--automatic-20-raw-queue-on-macbook-neo).
On `cb866ea7`, 20/20 delivered and matched the original CPU files exactly.
No forced CPU selection, fallback, early 100% or reserve breach. Last file
at 434.33 s. Minimum available 4.381 GB. Background work prevents quiet
timing acceptance. Retain the earlier CPU warning and separate Clean
Grain workload. Steve confirmed this choice for v1 after the full queue.
[Replaying the earlier Sony warning](../../performance-table.md#december-15-2026--sony-reserve-replay-on-macbook-neo)
found similar app charges at the end of encoding in all four trials.
Capture simultaneous system readings and other process memory if it
recurs. Keep the earlier reserve failure and the 2 GB requirement.

## December 15 · V1-084 late batch upload

[Neo cancellation](../../performance-table.md#december-15-2026--late-batch-upload-on-macbook-neo)
exposed a race between worker cleanup and the GPU's final upload. Reject
returns after retirement without hiding a live mapping error. [Broker
and edge checks](../../../../codebase/output/v1-084/after.log) passed 96 with
two Windows skips. [Focused](../../../../codebase/output/v1-084/stronger.log)
and [complete GPU delivery smoke](../../../../codebase/output/v1-084/gpu.log)
passed on the Neo under the shared lock. Renderer agreement, Proof and
peak gates held. Retain Ultra HDR encoding and decoded-pair diagnostics
outside their report-only targets. The simulated validation failure
still used one GPU attempt then CPU. The [locked repeat](../../../../codebase/output/v1-084/metadata.log)
cancelled with the Sony intact and no server traceback. The memory check
failed independently. Keep that evidence in V1-083.
[Regression checks](../../../../codebase/output/v1-084/checks) passed 1,955 editor,
73 desktop and 5,636 Python checks with one editor and 113 Python skips.
Existing Starlette warning. Inventory counts matched across 466 files,
including three new upload cases. Catalogue and runner passed with one skip.
[On 29b219cc](../../../../codebase/output/v1-084/committed.log), 96 checks
passed again with the same two Windows skips.

## December 15 · V1-081 live worker and V1-082 progress

Steve approved this test-only handoff. [Live results](../../performance-table.md#december-15-2026--live-sony-batch-trial-on-macbook-neo)
cover two assisted files, a matched CPU reference, exact full-size
Proof, simultaneous memory and cancellation. Background tasks exclude
the waits from comparison. An intentionally damaged return went straight
to CPU but the reserve failed while the screen locked. Keep the failure.
The trial uses the idle Grade renderer and disposable file exchange.
It does not implement normal delivery scheduling, production route
reporting, multiple photos or a new GPU admission policy.

On a quiet unlocked Neo, use the shared lock and
`node tests/run-in-electron.js tests/performance/grain-native-readback.js`
with one of `--batch=reject`, `--batch=default`, `--batch=cpu`,
`--batch=gpu`, `--batch=pair`, `--batch=proof` or `--batch=cancel`.
Keep the 5% timing rule. Confirm the load log independently.
Keep the separate prediction experiment off. [Unlocked recovery](../../performance-table.md#december-15-2026--batch-progress-on-macbook-neo)
matched the original CPU file with one rejection and 3.865 GB minimum
available. The new matched pair passed file, colour, peak and memory
checks. System activity still prevents speed acceptance. The later combined diagnostic adds section reports and its own stage costs.
The [grouped checks](../../../../codebase/output/v1-082/checks) passed
1,955 editor, 73 desktop and 5,633 Python checks. One editor skip,
113 Python skips and the existing Starlette warning. All 466 test file
counts matched after the seven new cases. Catalogue, runner and Library
Activity checks passed after regeneration. No hosted run.

Keep the original Sony as a separate control for the approved queue.
Steve approved V1-082 on December 15.
Count completed Clean Grain tiles in batch. Require monotonic progress
and no 100% until all requested files are published. Check the estimate,
multiple photos, cancellation and partial results. On the full Sony,
allow at most 2 seconds between changes while CPU tiles are completing.
That covers four half-second worker reports and uneven tile completion.
For the stock CPU Sony check the remaining time halfway through the
tiles against actual time to publication. Allow 25% for the initial
estimate since a single highlight correction costs another encode.
Keep speed, memory and file validation independent.

V1-082 verified at `6a429f09`. All 55 focused tests passed on the commit.
The full-size CPU queue had a longest gap of 1.04 s across 204 tiles.
The halfway estimate was 86 s with 82.43 s left. Cancellation after
one experimental GPU section left no file and stopped at 13.41%.
The 20-photo progress check simulates worker results. It supplies no
evidence of sustained speed or memory.

## December 15 · V1-081 and V1-083 sustained queue

Steve approved one real default-grade batch of 20
distinct camera RAWs with one full-size guaranteed Q100 16-bit HDR
JPEG XL per input, estimated 10–20 minutes on AC. Use the normal
delivery policy and a disposable queue, leaving saved edits untouched.
Include the 50 MP Sony and keep its separate Clean Grain control.
Record submission to first and last publication, every interval, peak
and settled memory, reserve, renderer decisions, file identity, size,
precision, decoding and peak checks for every output. Keep failures.
Use `--batch=queue-smoke` on the first two files before `--batch=queue`.
Keep the 5% timing rule and all memory gates. Steve asked to continue
through the screensaver. Record lock state and background load and keep
affected times separate from quiet speed acceptance. No settings changes.
Two reserve failures on the second photo blocked the original queue. Use the
same inputs with `--batch=queue-rows-smoke` to isolate the existing
file-backed GPU transfer after normal preflight. The corresponding
20-input diagnostic is `--batch=queue-rows`. Neither changes production.
The row trial passed once then breached reserve on photo two. Use
`HDR_FINISHER_FORCE_CPU_DELIVERY=1` with `--batch=queue-cpu-smoke` then
`--batch=queue-cpu` as a separate CPU control. That control alone did not qualify automatic delivery.
For `--batch=queue-socket-smoke` require the existing acknowledged
32-row transfer to match the first Canon GPU file byte for byte. Keep
the original preflight and host reserve.

[Observed outcome](../../performance-table.md#december-15-2026--twenty-default-raws-on-macbook-neo) on `9d98569c` plus the queue observer.
The CPU control published and validated 20/20 in 430.46 s. The 750
progress changes never regressed or reached 100% early. No lock was
observed. Background work rules out quiet timing acceptance. Keep the
separate CPU Sony warning and both automatic Canon failures open.
The socket test fell back to CPU after a network error. Its repeat
hit the system reserve. Keep original traces and the GPU failure.
Independent Canon CPU Proof matched the delivery byte for byte.
A locked repeat still breached reserve with reduced DevTools metadata.
V1-084 tracks a late GPU upload after cancellation. [Canon HDR colour](../../performance-table.md#december-15-2026--default-canon-colour-on-macbook-neo)
passed over the entire image at `29b219cc` using the existing finished-input
capture and the two-photo CPU and GPU row modes. Both reproduced their
respective files. Seek approval before changing the automatic route. Limit
the proposal to bounded CPU strips on the 8 GB Neo for the tested default
original-size HDR JPEG XL recipe and matching Proof. Record the selection
honestly. Keep the earlier CPU warning and all reserve tests in scope.
[Local suites](../../../../codebase/output/v1-083/checks) passed 1,955 editor,
73 desktop and 5,633 Python checks, with 114 skips and the existing
Starlette warning. All 466 inventory counts matched. Catalogue and
release runner checks passed with one skip.
No shipping changes and no Windows coverage from these runs.

## December 15 · V1-083 Mac memory control

The [standalone replay](../../performance-table.md#december-15-2026--default-sony-allocator-control-on-macbook-neo)
identified a missing desktop allocator setting in the test environment.
The corrected worker and the original in-memory Proof control matched
the default file and passed reserve. The profiler now mirrors the Mac
worker setting. The default-grade desktop run matched the original
file with 3.780 GB minimum available. Retain the original failures
and keep sustained reserve open. Profile tests cover environment restoration after
success and failure. No shipping change.

## December 15 · Short checks and V1-081 follow-up

Steve approved continuing short, focused tests such as two or three
minute repeats without further questions, including beyond the cumulative
slow-test allowance. Keep the other [testing and approval rules](../../../../AGENTS.md).
Long runs such as the 20-photo queue still require agreement.

On `b6acf125` plus diagnostic changes, finishing the reference first and
tagging memory samples by stage passed the [original Sony check](../../performance-table.md#december-15-2026--sony-native-gpu-readback-on-macbook-neo).
The optional `HDR_FINISHER_GRAIN_READBACK_JXL=1` run hands the returned
pixels to the existing CPU finish and JPEG XL backend. Both trial files
passed the exact peak guarantee after one correction and matched each
other. Retain the CPU renderer label, the two original reserve failures
and timing exclusions. No GPU delivery enabled. The current worker has
yet to transport these pixels from a cold start or match full-size Proof.

The [default-grade control](../../performance-table.md#december-15-2026--default-sony-batch-and-proof-on-macbook-neo)
keeps the same source and export preset. Highlights are off at import,
so the preset guarantee checks the codec limit. Keep the edited 1000-nit
case separate. V1-083 tracks the intermittent reserve problem despite
a successful repeat. Memory experiments remain outside the app.

For a separate test of integer JPEG XL rounding, require exact equality
to the [original worker](../../../../codebase/output/v1-081/stock.stages)
for both complete brightness maps and final file. Time from submission
through publication. Keep real final decode, validation and every ceiling.
Use the same 5% timing tolerance and memory rules.

The [isolated trial](../../performance-table.md#december-15-2026--sony-jpeg-xl-rounding-trial-on-macbook-neo)
passed both map checks, file identity, validation and memory in 81.55 s
for one worker output. Avoid enabling prediction generally. It costs
4.55 s on this photo and a file without overshoot needs only one encode
already. Measure the cold GPU transfer, full-size Proof and simultaneous
memory before any delivery change. See the subsequent automatic 20-photo result above.

[Grouped checks](../../../../codebase/output/grain-native-readback/reference-first-checks)
passed 1,955 editor, 73 desktop and 5,626 Python cases. One editor and
113 Python skips. Existing Starlette warning. All 466 inventory file
counts matched. Catalogue and generated handoff checks passed.
The diagnostic changes are local. No production renderer, pixel,
memory budget or test-photo changes.

## December 15 · V1-081 GPU readback diagnostic

Steve authorised another 3–5 minutes under the shared lock, test only.
Use the same 8660 × 5784 Sony, default Clean Grain with 100% Color
Splotches and +0.25 EV HDR. Keep the existing Fit setup separate.
Compare setup plus native reconstruction, transfer and assembly against
40.53 s for CPU denoising, allowing 5% run variation. The worker has
12.69 s left for this stage at a minute per file. Require complete,
finite, opaque pixels. Compare every pixel after the same HDR finish,
before encoding, with mean ΔE ITP ≤0.5 and p99.9 ≤3. The tighter mean
guard keeps differences below visibility. Preserve the strict 1000-nit
ceiling, 4 GB app ceiling, GPU reservations, 2 GB reserve and route checks.
A pass here cannot qualify delivery or prove the total wait.

[The first two attempts](../../performance-table.md#december-15-2026--sony-native-gpu-readback-on-macbook-neo)
passed full coverage, colour and peak checks in roughly ten seconds of
combined denoise and transfer stages. Neither qualified the run. The
separate reference process breached the reserve after Electron closed.
The repeat fixed the test's unsaved edit at quit. The 32-row comparison
matched the original whole-image result. The five early low-memory
samples remain in the original evidence. The follow-up above changes
the order of the offline comparison only.

The [automated checks](../../../../codebase/output/grain-native-readback/checks)
passed 1,955 editor, 73 desktop and 5,626 Python cases with one editor
skip, 113 Python skips and the existing Starlette warning. The test
inventory, driver registration and catalogue checks passed. The two-minute
Mac estimate describes a complete attempt including a failed reserve check.
The app and export policy are unchanged.

## December 14 · V1-081 integration

Steve approved both calculations and 10–15 minutes of additional locked
verification. Rebuilt the optional denoise filters with the project’s
ordered float flags. [Eight direct checks](../../../../codebase/output/v1-081/integrated/initial.log)
and the [focused suites](../../../../codebase/output/v1-081/integrated/focused.log)
passed (351 passed, three skipped). Tests compare guided and ordinary
resampling to NumPy and check grouped 10, 12 and 16 bit brightness maps
on unordered spans, reused decoder memory and long and partial groups.

[Integrated measurements](../../performance-table.md#december-14-2026--integrated-sony-delivery-on-macbook-neo)
at `a097074d` match the original bytes in batch and independent Proof.
The first in-app run failed the idle check between visible thumbnail and
scheduled screen work. The driver now requires fresh accepted SDR and HDR
captures before declaring idle. Same 90 s deadline, queue and failure
checks, five-second recheck and both edits. Syntax and a replay of the
incomplete and two previous complete returns passed.

On `6fbc23f3` [both Sony returns](../../../../codebase/output/library-grade-delivery-jxl/handoff.log)
passed. The driver checked the reopened exposure, exact GPU Fit, both
accepted CPU exports, unchanged sidecar bytes, new picture, both captures,
idle queues, recorded errors and memory. The backend logged all four
screen writes. App peak 2.451 GB, minimum available 3.522 GB. The
[separate ceiling test](../../../../codebase/output/v1-081/integrated/ceiling.json)
passed all three formats on both renderers, both Proof sizes and every
full-size file comparison. The smaller fixture retains its normal codec
allowance. Both Sony exports still corrected the first encode under the
strict guarantee. The 8660 px Ultra HDR refusal remains separate.

[Full local suites](../../../../codebase/output/v1-081/integrated/final)
passed 1,955 editor, 73 desktop and 5,625 Python cases. One editor skip,
113 Python skips and the existing Starlette warning. All four new cases
ran. Updated both affected inventory entries and the two driver briefs.
The six-minute Mac estimate comes from the complete JPEG XL journey.
[Catalogue and runner checks](../../../../codebase/output/v1-081/integrated/final/catalogue.log)
passed with one skip. Inventory and generated handoff checks passed.
Local only. No hosted run for these changes.

Clean Grain GPU preview remains in use. The experimental export route
is test-only. For Clean Grain, the existing streamed delivery accepts
JPEG formats and excludes JPEG XL. At 8660 × 5784 the non-streamed GPU
trial requires at least 4,709,860,608 bytes for float32 RGB input,
288 MiB and 76 bytes per pixel. Including the existing 1.3 GB minimum
starting charge requires 6.01 GB against 4 GB on the Neo. This is the
[admission calculation](../../../../codebase/backend/hdr_finisher/gpu_delivery.py),
not a measured GPU time. Do not force the trial or relax the guard.
Preserve the [earlier GPU observations](../../performance-table.md#december-13-2026--v1-002-clean-grain-delivery-macbook-neo)
on other inputs separately. Even the streamed JPEG default has an
18 MP size limit for this path. The [delivery renderer](../../../../codebase/frontend/gpu-delivery.js)
first loads a native source and draws a full-size creative texture.
Streaming its final rows alone cannot establish safe 50 MP operation.

**December 14 assessment.** V1-081 remained active. In this recipe Clean Grain
takes 40.53 of 87.84 s through the worker, and about 58 of 113–115 s
in the app. Test the cost of reading back native GPU sections before
considering any renderer change. Count setup, transfers and checks.
On the worker, 12.69 s remains for denoising at the one-minute goal if
other stages stay constant. A 6.49 s GPU Fit reduction is encouraging
but leaves out full-sized output. Preserve the approved hybrid, every
quality check, the CPU reference and all memory guards. Require approval
for further slow tests. No default-grade time or measured 20-photo queue
yet. V1-082 remains separate, with a longest 12.35 s progress gap.

## December 14 · V1-081 normal RAW export time

Steve counts 50 MP as normal and wants about a minute per photo. Track
[one export and the full queue](../../../product/modules/export-and-proof.md#december-14--normal-raw-export-and-batch-pace)
separately. Use 60 s and 20 minutes for planning with one output per RAW.
Preserve any stricter gates. For short isolated diagnostics, disregard
differences within 5% to avoid chasing scheduling noise. Require identical
results for a regrouped calculation. No proxy or estimate qualifies a batch.

[Diagnosis and experiments](../../performance-table.md#december-14-2026--normal-raw-export-investigation-on-macbook-neo)
identify two independent costs. Before integration, Clean Grain and JPEG XL
processing each exceeded the whole target. Keep three concurrent
reconstruction tiles and one batch worker on the Neo. Two isolated trials preserved exact bytes
while combining repeated calculations. Leave the experimental GPU
delivery route excluded. Keep the earlier Ultra HDR refusal, all peak
checks and the approved Clean Grain look.

Steve authorised a [full-size comparison](../../performance-table.md#december-14-2026--sony-batch-worker-comparison-on-macbook-neo)
through the actual batch worker. One photo per queue. Both 50 MP
Sony files matched byte for byte after the same correction. Worker time
fell from 231.74 to 98.77 s. That diagnostic exceeded the
target by 39 s. Clean Grain and HDR checks accounted for most of the
wait. Neither adding simultaneous photos nor
changing the peak guarantee is proposed.

At this earlier diagnostic checkpoint, the [standard checks](../../../../codebase/output/v1-081/checks) passed
1,955 editor, 73 desktop and 5,621 Python cases with one editor skip,
113 Python skips and the existing Starlette warning. Steve subsequently
approved the [integration](#december-14--v1-081-integration).

## December 14 · V1-079 CPU delivery concurrency

The [pre-change test](../../../../codebase/output/v1-079-three/before.log)
observed six outstanding tiles. The [101 focused checks](../../../../codebase/output/v1-079-three/focused.log)
passed with the approved cap of three. The same seven-tile RGBA picture
including a partial edge matched byte for byte through the mapped delivery
path with both settings. Smaller input, a larger host and ordinary in-memory
processing kept six. Use the unchanged 8 GB unified memory condition and
384 MB Grade threshold against the input byte count. The backend records
the selected limit for each mapped Clean Grain reconstruction.

**Verified V1-079, V1-078 and V1-023 on the Neo.** At `b20e83b0`
the [same two Sony edits](../../performance-table.md#december-14-2026--three-clean-grain-delivery-tiles-on-macbook-neo)
passed. Both full-size 16-bit PQ JPEG XL deliveries validated. Both
saved grades, current pictures and idle checks passed. Every thumbnail
finished in under 2.44 s against the 15 s deadline. All 2,718 samples recorded
normal pressure with at least 3.69 GB available. The app settled below
1.86 GB after each return. The slower CPU denoise is the cost of the
lower concurrency. Allow about 4 min 45 s to 4 min 48 s per export in this example.
No change to the approved look, delivery policy, deadlines or limits.

Keep the smaller GPU Fit plan at `2866ef65`, the [submitted-frame
verification](#december-14--v1-080-sony-110-capture), saved preview change
at `a4475aea` and fair thumbnail scheduling at `91f218f8`. V1-023 also
uses the two [foreground folder surveys](#december-14--foreground-library)
and separate [Single checks](#v1-023--mixed-folder-on-the-neo) on their
recorded revisions. The earlier failed trials below remain evidence.
Full-size Ultra HDR remains unavailable for this photo. No automatic
format switch, resizing, endurance test or release qualification.

[Grouped checks](../../../../codebase/output/v1-079-three/final) at `b20e83b0`
passed 5,621 Python, 1,955 editor and 73 desktop cases. 113 Python cases
and one editor case skipped. The existing Starlette test client warning
remains. Refreshed the measured inventory and catalogue. A trailing blank
line in the shared delivery driver was removed after verification. Its
executable content is unchanged. Run logs and raw samples stay local.

All 26 remaining entries have recorded dependencies. The three P0 checks
require Windows. Next step is Steve’s approval to push `stabilization/v1`
and check the three hosted suites on the pushed commit. The last hosted
pass at this checkpoint is `1a969224`. No push, package or release run.

## December 14 · V1-079 stored preview rows

Steve approved converting stored Library previews in batches of rows and
one more locked Sony two-edit test with macOS pressure logging. The
[original writer](../../../../codebase/output/v1-079-rows/before.log) read the
invalid last row even after cancellation. All [59 focused checks](../../../../codebase/output/v1-079-rows/focused.log)
passed with 64-row batches, including byte equality for SDR, capped HDR
and uncapped HDR. The existing Starlette warning remains.

For a seeded 2560 × 1710 half-float buffer, [traced allocations](../../../../codebase/output/v1-079-rows/encoder-input.log)
up to the encoder fell from 368 to 40 MB HDR and 276 to 23 MB SDR against
`8e563811`. Both input hashes and all encoding options matched. This excludes
the original input and encoder. The 2 GB system reserve still applies
throughout both exports and returns, including the earlier thumbnail overlap.

At `a4475aea`, [both Sony edits](../../performance-table.md#december-14-2026--saved-preview-rows-on-macbook-neo)
validated and both returns held the reserve. The second export failed
with four low readings at macOS warning level, minimum 1.626 GB. The
last thumbnail had finished almost five seconds earlier. That rules out
a running thumbnail as a necessary cause. The backend grew by about
847 MB during CPU denoise. Six native tiles can run together there.
Test whether reducing concurrency for large deliveries on 8 GB unified
memory can keep the reserve without changing a single tile. Keep V1-023,
V1-078 and V1-079 open. Retain the independent Ultra HDR size refusal.

[Grouped verification](../../../../codebase/output/v1-079-rows/final) passed
5,620 Python, 1,955 editor and 73 desktop checks. 113 Python and one
editor case skipped. Existing Starlette warning. Refreshed inventory and
catalogue. Steve approved trying three tiles for large Clean Grain exports
on 8 GB Macs and one more locked two-edit check, allowing 10–13 minutes.

## December 14 · V1-080 Sony 110% capture

The [large-photo check](../../performance-table.md#december-14-2026--smaller-clean-grain-tiles-on-macbook-neo)
passed HDR Fit with colour cleanup off. Its next opacity assertion failed
at 110%. It captures the canvas in the frame callback, after tiled GPU
validation. The [Film check](../../../../codebase/tests/helpers/film-parity-capture.cjs)
already handles a fresh, blank swap texture at that point. This is a
possible explanation, pending evidence from the same submitted frame.
Preserve the workload, native sample positions, opacity and colour limits.
The test removed its temporary pixel files. Retain the original failure.

Steve approved one locked run capturing the tiled picture at submission.
Only the validated generation can supply the comparison. Check texture
identity and a matching alpha sample on a replacement canvas for diagnosis.
Direct draws retain their synchronous capture. No application code or
threshold changes. All [101 focused checks](../../../../codebase/output/v1-080/focused.log)
passed before the real-app replay.

The [first instrumentation attempt](../../../../codebase/output/v1-080/first.log)
at `bac8464d` failed after Fit. When both the previous hook and the retry
marker were absent, the driver skipped installing its first capture.
The [resulting exception](../../../../codebase/output/v1-080/first-backend.log)
triggered a reduced 4096 px CPU picture and the 40 s timeout. Keep this
failure separate. Require an installed hook before skipping a duplicate.
Simulated direct, tiled, recursive and cancelled submissions then passed,
including a replacement canvas with zero alpha.

**Verified at `c37776c2`.** The [unchanged comparisons](../../performance-table.md#december-14-2026--submitted-sony-frames-on-macbook-neo)
passed all eight cases. All 110% submissions had opaque pixels where
the delayed read had a fresh transparent canvas. The test was reading
the wrong frame. No change to the approved Clean Grain renderer. The
original failure and the failed instrumentation attempt remain recorded.

## December 14 · V1-079 Sony preview memory

At `8b412184` the Neo stayed unlocked for the [two-edit diagnostic](../../performance-table.md#december-14-2026--sony-return-with-the-bounded-export-queue-on-macbook-neo).
The first JPEG XL HDR file validated and both thumbnail renditions completed
during export. The independent observer found 60 readings below the 2 GB
reserve outside export. The first memory assertion stopped the run before
the second save. Retain V1-078 and V1-023.

This time there was only one large Fit reservation, so the V1-076 duplicate
display failure did not recur. The earlier run started with 5.669 GB available
and this one with 4.553 GB. The app peaks were within 13 MB of each other.
The app reported no pressure when it reserved 898 MB for Fit, including
294 MB for wider tiles and about 351 MB for extra levels. The independent
observer recorded the first breach less than a second later. The return
also prepared 2560 px Library previews. Keep all measurements and the
existing macOS pressure reader. Investigate smaller GPU tiles and delaying
optional zoom work when memory is tight.

Steve approved the existing smaller GPU tiles and on-demand zoom levels
under the large Grade condition, plus a repeat of both edits. The
[simulation](../../../../codebase/output/v1-079/before.log) first reproduced
the three unnecessary levels. [115 focused checks](../../../../codebase/output/v1-079/focused.log)
passed with the narrower plan, including the compact HSL guide, requested
zoom coverage and ordinary wide-tile scheduling.

At `2866ef65` the [repeat](../../performance-table.md#december-14-2026--smaller-clean-grain-tiles-on-macbook-neo)
used 146 MB for the GPU reduction and passed the first cycle. Both full-size
files and saved pictures validated. The second SDR thumbnail finished in
5.15 s with the original 15 s deadline. The second memory assertion failed.
Fifteen low samples overlapped the start of CPU delivery and thumbnail
preparation. Six overlapped saving the HDR screen preview. Trace the two
allocations independently. The timing alone does not establish causation.
Keep V1-023, V1-078 and V1-079 open.

The [sample breakdown](../../../../codebase/output/v1-079/reserve-analysis.log)
shows 2.633 GB app peak in the two seconds after the first HDR screen
capture versus 2.574 GB after the second. Only the second breached the
reserve. All 21 low values, like the 60 in the previous run, were multiples
of a 16 KiB page. None could come from the normal whole-percentage reading.
This is consistent with the conservative [Mach reading](../../../product/modules/memory-and-caches.md#november-13-8-gb-mac-native-preflight-and-failed-photo-admission).
The logs do not distinguish a pressure warning from an unavailable reading.
The scheduler also withheld upkeep for system reserve in both periods.
Keep the low readings as failures, including the one after the file validated.

The independent observer now records the memory source and the macOS
pressure value from the same sample. An absent pressure value means
the reading was unavailable or unusable. No extra polling, change to
the bytes reported or change to the guard. [75 Python checks](../../../../codebase/output/v1-080/memory-tests.log)
passed with one skip, plus six monitor checks. A live Neo observer sample
reported the normal percentage source and pressure level 1. The previous
21 low readings have no recorded pressure code and remain failures.

At `60471aa0` the [grouped checks](../../../../codebase/output/v1-080/final)
passed 5,616 Python, 1,955 editor and 73 desktop cases. 113 Python cases
and one editor case skipped. The Starlette test client deprecation warning
remains. Refreshed the inventory and catalogue. Next decision for Steve
is whether to convert the stored preview in batches of rows, require
identical encoder inputs and repeat both edits under the same memory guard.
No further slow run, hosted CI or release qualification at this checkpoint.

The [grouped suites](../../../../codebase/output/v1-079/final) at `2866ef65`
passed 5,616 Python, 1,955 editor and 73 desktop checks. There were
113 Python skips, one editor skip and a Starlette test client deprecation
warning. Refreshed the inventory and catalogue. No hosted or release run.

## December 14 · V1-078 Library thumbnail during export

On the second save the 640 px SDR draw requested its two Clean Grain tiles
as the full 8660 × 5784 export began. Its response expired after 15 s with
zero tiles complete. The CPU delivery renderer had submitted 204 native
tiles to the same pool. Its Denoise stage lasted 102.61 s. In a
[two-worker reproduction](../../../../codebase/output/v1-078/order.log),
nine of ten export tiles completed before the thumbnail. The thumbnail
itself took less than a second after export. Keep the original timeout,
worker count, tile calculations and all error reporting. The 50 MP
journey remains failed even though both delivered files validated.

The [grouped checks](../../../../codebase/output/v1-075/final) at `bf410623`
passed 5,615 Python, 1,955 editor and 73 desktop cases. There were
113 Python skips, one editor skip and a test client deprecation warning.
Inventory and catalogue refreshed. No hosted run or release qualification.

Steve approved limiting outstanding full-image Clean Grain tiles to the
worker count and repeating both edits. The [single-worker test](../../../../codebase/output/v1-078/regression-before.log)
first reproduced an export tile overtaking a waiting thumbnail. With
the queue refilled on completion, the thumbnail ran next and the entire
image matched. All [84 focused checks](../../../../codebase/output/v1-078/focused.log)
passed, including export parity.

At `91f218f8`, an [eight-tile comparison](../../../../codebase/output/v1-078/pixels.log)
on six workers produced identical float32 bytes to `10045ed0`, including
alpha and the partial edge tiles. The [grouped suites](../../../../codebase/output/v1-078/final)
passed 5,616 Python, 1,955 editor and 73 desktop checks. 113 Python and
one editor case skipped. The test client deprecation warning remains.
The desktop was initially locked. The subsequent unlocked run stopped at
the first memory check (V1-079). Keep V1-023 and V1-078 open until both
returns and the independent memory checks pass.

## December 14 · V1-076 duplicate display reports

The [trace](../../../../codebase/output/library-grade-delivery-jxl/first.log)
recorded identical display, browser colour, scale and size on all three
notifications. A duplicate during Fit discarded partly completed Clean
Grain work. The hidden Grade view then prepared CPU Grain while Library
was open. The second open missed 90 s. Ignore redundant Mac reports in
Library and during a current, matching foreground Clean Grain Fit reduction.
Keep actual capability, scale, window and screen changes on the redraw path.
108 targeted checks passed, including display changes and queued Proof.
The [original Sony replay](../../../../codebase/output/library-grade-delivery/coalesced.log)
kept one large reduction and correctly refused the oversized Ultra HDR file.
Both [separate full-size JPEG XL deliveries](../../performance-table.md#december-14-2026--full-size-jpeg-xl-returns-on-the-macbook-neo)
validated, with correct retained exposure and memory. The second thumbnail
failed during export (V1-078). Keep V1-023 open. No changes to the
approved renderer, zoom levels, texture limits or memory allowance.

## December 14 · V1-075 Ultra HDR size warning

Steve approved the early refusal, the compatible-format suggestion and an
additional full-size JPEG XL HDR journey. The shared backend uses the actual
finished dimensions for both axes. The first focused run caught a misleading
renderer reason inherited from the general export path. The check now runs
before that path. [133 focused checks](../../../../codebase/output/v1-075/boundary.log)
passed with one Windows skip, including a 9216 × 72 test image explicitly
resized to 8192 × 64 and validated by the real encoder. The [unchanged Sony request](../../../../codebase/output/library-grade-delivery/early.log)
reported 8,660 × 5,784, the 8,192 limit and JPEG XL HDR without starting
either renderer. It remains a failed Ultra HDR delivery. No file was created.
The new diagnostic checks Q100 16-bit PQ and retains both original-size edits,
the existing process observer and peak guarantee. Neither case authorises
a format change in the app.

## December 14 · V1-064 Navigate after import

Steve approved resuming the waiting thumbnail after the owning upload.
Both the final drawing and scope notifications could arrive too early.
The [focused test](../../../../codebase/output/v1-064/red.log) reproduced
the lost request. All 97 scheduling and recovery checks then passed,
including no wake or flag change from an obsolete upload. The
[original driver](../../../../codebase/output/v1-064/view.log) passed both
photos, Always, Auto at 78.975%, Off, 300%, pan, title movement, visibility,
bounds and perspective. It then failed the Vignette falloff comparison.

The [untagged replay](../../../../codebase/output/v1-064/dock.log) keeps that
failure. Its centre hit the handle, the ungraded and near samples both
read 255, and the source reported ambiguous colour. The driver now visits
the Local tab, checks the actual eye and its accessibility state, counts
all folded activities and verifies restoration of the original dock. These
and the remaining checks ran before reporting the failed falloff. The
native Mac menu is outside this driver. Steve approved an independent
[tagged grey diagnostic](../../../../codebase/output/v1-064/tagged.log).
With the handle closed, 128, 112 and 73 measured the gradient. Doubling
horizontal scale gave 111 at the far sample, with vertical 73 unchanged.
This pass does not replace the full-tier result. No grade or source
interpretation changed. V1-077 keeps the original discrepancy visible.

## December 14 · V1-023 heavy editing

The separate [50 MP diagnostic](../../performance-table.md#december-14-2026--50-mp-library-return-on-the-macbook-neo)
failed on its first cycle. Use the disposable DSC00636 copy with the
unchanged approved Clean Grain defaults. The independent process observer
recorded two reserve breaches near a cancelled and restarted Fit reduction
(V1-076). Check resource retirement and the cost of staging optional zoom
levels before changing scheduling. No change to appearance, memory limits
or export settings. Keep this separate from the successful folder surveys.

The diagnostic chose Ultra HDR for full-size delivery. This exposed the
[documented upstream cap](../../../product/modules/export-and-proof.md)
after 130 s of preparation. Steve subsequently approved V1-075 and
a separate full-size JPEG XL HDR check.
Keep the failed original-size case. No automatic resize, format switch,
encoder change or endurance run. Test RAW hash verified, disposable sidecar
cleaned, no personal files changed.

## December 14 · V1-063 Compare

Steve approved retaining each original’s own settings. Bitmap Fit has
no grade to copy. The first repaired run passed both native colour checks
and then exposed an old test that read the sidecar before the save reached
disk. Wait for confirmed publication and select the edited file in Grid.
With the saved picture displayed, [the original lost its GPU session](../../../../codebase/output/v1-063/grid.log)
when a second draw started. Native crops now share the existing single
draw queue with saved previews.

On the Neo at `e450d245` plus the Compare changes, [25 focused checks](../../../../codebase/output/v1-063/target.log)
and [the complete driver](../../../../codebase/output/v1-063/queue.log) passed.
Each 100% PNG used the source crop’s exact settings and a nonblank 200 × 160
screen sample matched a separate render of the untouched response byte for
byte. The test covers linked pan, wheel, pins, marks and undo, filmstrip,
layouts, captions, HDR and two virtual copies. The old kept-canvas test and
caption now check the actual 2560 preview key, grade identity, saved +1 EV
and current enlargement notice beside the original at native resolution.
[Grouped checks](../../../../codebase/output/v1-063/final) for Compare,
DNG admission and the new diagnostic passed 5,604 Python, 1,952 editor
and 73 desktop tests. 113 Python checks and one editor check skipped.

## December 14 · V1-062 early Proof

Steve approved waiting for the current highlight measurement. The first
trial still lost a click when the Mac [reported a display change](../../../../codebase/output/v1-062/trace5.log).
Both redraws now preserve the queued click while the photo, edit and
settings remain current. A blocked reading gives a reason and permits
retry. No change to encoding, simulation or export.

On the Neo at `e450d245` the [early test](../../../../codebase/output/v1-062/early-verified.log)
held a real DSC00950 measurement, clicked once, forced a display redraw
and released the reading. One AVIF request included the final highlight
value and edit revision. The [settled test](../../../../codebase/output/v1-062/settled-verified.log)
also passed AVIF and Ultra HDR JPEG, Force SDR on the same file and
1,000-nit simulation. No GPU fallback. See the [31 focused checks](../../../../codebase/output/v1-062/target.log)
for cancellation and failure cases. The editor check flagged
two moved tooltip line references. Regenerated those references without
changing the wording. [Grouped checks](../../../../codebase/output/v1-062/final)
passed 5,603 Python, 1,950 editor and 73 desktop tests. 113 Python checks
and one editor check skipped.

## December 14 · Foreground Library

Steve chose to retain the existing warning on DSC01287.exr. Library labels
the linear Rec.709 assumption, Grade requires a choice and the true source
colour remains unverified. The HDR and SDR comparisons check the stated
interpretation only. V1-071 covers safe admission and that behaviour.

The [unlocked survey](../../../../codebase/output/quick-library-check/v1-023-unlocked-7f7ab165/report.json)
at `7f7ab165` showed 45/50. The saved DSC04375.ARW exceeded the GPU
preflight budget including drawing room, as before. Its CPU development
used GPU Inpaint. At the scroll, cancellation left the helper charged
about 1.1 GB for the remainder. The new lifetime test reproduced a
traceback retaining the source. Four subsequent requests waited for room.
The helper now drops errors on last use and reduces the repaired pixels
without two unused full-resolution peak searches. This is independent
of the V1-074 Single fix.

RAW reconstruction now uses bounded tiles where they fit. Pixel cleanup
still counts whole connected components before deciding which sites to
repair. [Two real DJI payloads](../../../../codebase/output/v1-023-fg/cleanup.log)
matched the [original hashes](../../../../codebase/output/v1-023-fg/before.log).
The [local foreground trial](../../../../codebase/output/quick-library-check/v1-023-clean/report.json)
on that base plus these changes reached 50/50. The last first-screen
picture had only 0.591 s in hand. A further test caught completed pool
callables retaining the destination on cancellation. Release those captured
arrays after the last worker stops. All 242 focused checks then passed.
[Grouped checks](../../../../codebase/output/v1-023-fg/final) passed 5,603
Python, 1,937 editor and 73 desktop tests with 113 Python skips and one
editor skip. Inventory refreshed for the two changed suites.
See the [performance history](../../performance-table.md#december-14-2026--library-single-and-scrolling-on-the-macbook-neo)
for failed trials and the remaining long AVIF wait.

The [repeat at 06a5e457](../../../../codebase/output/quick-library-check/v1-023-06a5e457/report.json)
drew 49/50. The repaired Sony drew first this time. The EXR received its
grant with only 2.5 s left and was cancelled on scroll. Reserve and drawing
limits held. V1-023 remains open.

The two 48 MP DJI sources previously charged all decoder scratch at
the same time as GPU development. A supported, full-rate mosaiced DNG
with mandatory corrections now uses the same separate stages as EXR.
Decoder workers finish before transfer, and GPU allocation waits for the
last stream hold. Keep both transfer copies, full GPU reservation and the
existing 28-byte decoder rate. [176 checks](../../../../codebase/output/v1-023-fg/dng-staged.log)
passed. Both unchanged [foreground surveys](../../performance-table.md#december-14-2026--library-single-and-scrolling-on-the-macbook-neo)
reached 50/50 with no source fallback. The first had under a second in
hand for EXR. The repeat had Spotlight activity at exit. The long AVIF
wait and repeated TIFF interruptions remain visible. No speed claim.

## December 14 · Whole-folder checkpoint

On `stabilization/v1`, `f3e0e913`, the [unchanged 90-second survey](../../../../codebase/output/quick-library-check/v1-071-f3e0e913/report.json)
passed once at **50/50**. The display was locked. The window still drew
5,397 frames and every grant ran at background priority. This is evidence
for coverage under those conditions. The [foreground follow-up](#december-14--foreground-library) belongs to V1-023. No endurance run, package or push. Last hosted pass remains
`1a969224`. Ask Steve before pushing and check the exact pushed hash.

- V1-070. All five original first-screen misses appeared by 27.195 s.
  Both saved Sony grades used fresh developments. The two DNGs appeared
  by 26.209 s. V1-074 concerns cancellation during Single navigation.
- V1-071. Both large photos were admitted, with no reserve violation.
  The EXR arrived at 29.623 s, less than half a second before the
  scheduled scroll. Gain-map AVIF arrived at 76.308 s. The original
  2 GB reserve, 4 GB planning ceiling and 250 ms drawing checks held.
  [Memory and wait records](../../performance-table.md#december-14-2026--library-single-and-scrolling-on-the-macbook-neo)
  include the failed trials. The EXR has no source colour metadata.
  Its labelled Library assumption agrees with Grade given the same
  choice. The original colour space remains unverified.
- V1-072. Both JPEG XL previews appeared without fallback. Separate
  [finished-pixel checks](#v1-072--jpeg-xl-source-colour-on-the-neo)
  exercised the GPU explicitly. Unknown or unsupported colour stays
  manual. The Windows reference check is separate.

The [separate Single run](../../../../codebase/output/quick-library-check/v1-070-single-f3e0e913/report.json)
on `f3e0e913` passed all ten requested photos and sharp presentations.
The slowest step still took 11.30 s. This run does not replace the
V1-074 cancellation trace. [Final local suites](../../../../codebase/output/v1-070/final)
passed 5,592 Python with 113 skips, 1,937 editor with one platform skip
and all 73 desktop tests. The inventory and catalogue were regenerated.
Keep [the local probe and verification logs](../../../../codebase/output/v1-070)
on this Mac. No images, projects or archived sidecars were changed.

## V1-070 · Cold grid and source transfer

December 14, Neo, based on `1a969224`. Use the existing bounded import pool
for DNG, avoid a full PNG decode while planning, and let ordinary work
share available room with heavyweight original previews. Camera previews
retain priority. The worker fills a single exact-length download and drops
completed buffers after the final tier. A requeued source remains owned.
The two isolated preparations of DJI_0071 produced the same 576 MB payload
(SHA-256 `5b236dbb3a30704ed13f8f21b3a5ec924699f993df0c8490b75d2ee3cf8ab612`).

[Survey evidence](../../performance-table.md#december-14-2026--library-single-and-scrolling-on-the-macbook-neo)
for the first trial failed. Both DNGs, the DJI TIFF and both saved Sony grades appeared
before scrolling. The separate clipped-target TIFF never started.
Trace competition for memory with V1-071, including the second
screen panorama. Keep the original folder, scroll and drawing deadlines.
V1-074 remains a separate verified Single cancellation fix.

V1-071 on `59128051` plus staged grants. The [48/50 run](../../../../codebase/output/quick-library-check/v1-071-stages/report.json)
still failed reserve during transfer of the AVIF’s two full RGB arrays.
Both TIFFs and the second-screen panorama arrived. DSC01226 and the EXR
missed the scroll. Follow up with reversible packing of AVIF decoder codes,
checking exact float32 reconstruction before use. Verify finished colour
independently. Keep V1-070 and V1-071 open until the same survey passes.

Steve approved V1-072 on December 14. Read verified standard tags and
supported embedded RGB profiles at full precision on Mac. Leave unresolved
colour manual and keep the Windows reference check separate.

## V1-072 · JPEG XL source colour on the Neo

Steve approved verified tags and supported embedded RGB profiles on December
14. Use bundled libjxl in the five-second helper for Mac. DATA governs the
samples. Keep unsupported profiles, missing tags and failed helpers manual.
Explicit choices still begin with the unconverted samples. Existing Mac
JPEG XL automatic previews rebuild. No sidecar or decoder package changes.

On `f4a4bad4` plus the fix, a locked 1408 × 794 Electron probe forced GPU
development of the two real files at 640 px and read finished HDR and SDR.
The [comparison](../../../../codebase/output/v1-070/oracle.py) uses sRGB equations
for DSC01302 and the second file's actual D50 colourants and verified linear
curves, Bradford adaptation and CAT02 to ACEScg. ICC SHA-256
`a0920208bda2a3cdc5e78f536f92e78ea4b8dc91855b6d55895df9859ad597fc`.
The first 16-bit XYZ intermediate failed the independent HDR check in shadows
(p99.9 7.05), even though Grade and Library agreed. Float LittleCMS XYZ
passed [all eight comparisons](../../../../codebase/output/v1-070/jxl-float.log)
and [Grade versus GPU](../../../../codebase/output/v1-070/jxl-float-grade.log).
Worst mean 0.021, p99.9 0.216, limits <1 and ≤3. Separate Windows oracle
unchanged. See the [whole-folder checkpoint](#december-14--whole-folder-checkpoint).

The same [GPU capture](../../../../codebase/output/v1-070/verify.js) on the
[EXR and gain-map AVIF](../../../../codebase/output/v1-070/v1-071-grade.log)
passed four Grade comparisons (worst mean 0.029, p99.9 0.073).
DSC01287 has no chromaticities or colour ID. This checks consistency under
the existing labelled Library assumption only. It cannot establish the
author's colour space. Grade still requires a choice.

### V1-070 and V1-071 follow-up

At `08f9ece7` the [unchanged survey](../../../../codebase/output/quick-library-check/v1-072-08f9ece7/report.json)
showed 48/50 without a fallback or memory violation. The screen was
locked and grants had background priority. This cannot certify foreground
speed. Both JPEG XL files showed their original-file previews. The deliberate
GPU check above separately covers their colour. The gain-map AVIF and
panorama displayed. DSC01226 and DSC01287 still missed the first screen.

Next trial uses bounded strips for large embedded profile previews,
preserving the sRGB output profile and all 640 px PNG samples (pixel SHA-256
`c6051c42d8f2cb0d7fa331a9b905f992eada22c5e56c4aa5926c920f9917303c`).
DNG reuses one tile input and copies from mapped GPU memory before unmapping.
All [59 geometry cases](../../../../codebase/output/v1-070/geometry.log) passed,
including cancellation and allocation failure. Staged reservations refuse
concurrent decode, reopening after GPU use and native-size requests.

The [fbe8eda4 survey](../../../../codebase/output/quick-library-check/v1-070-fbe8eda4/report.json)
covered 49/50. All five V1-070 photos were on screen by 27.50 s. The EXR
was admitted, GPU development finished and scrolling cancelled the work
during saving. No fallback, reserve breach or drawing stall. The screen
remained locked, so this is a background diagnostic. Local suites passed
5,590 Python with 113 skipped, 1,937 editor with one skip and all 73
desktop checks. Refresh the inventory after the final row checks.

Next trial splits JPEG XL conversion within the same 128-row scratch and
avoids rewriting finite RGB bands. The non-finite path keeps the same
replacement values. Parallel EXR readers did not improve the wait.

## December 14 · V1-008 hybrid trial

**Decision and handoff.** Steve approved the hybrid at `2d56994d` on
December 14. V1-008 is closed and the Clean Grain appearance is locked
for v1. The camera’s blue S still has bright coloured patches along the
edge, slightly worse than in the earlier Stronger version. Steve accepts
this limitation for v1 and expects Deep Clean to be a likely choice here.
See [future work](../../../product/modules/denoise.md#7-open-work-and-next-steps).
Keep the earlier V1-002 references for the historical renderer and retain
all quality limits. The first native Amount delay stays open in V1-031.

See the [Neo baseline follow-up](#december-14--neo-baseline-follow-up)
for V1-061 and V1-010. Both are verified on the Neo. Windows baseline
checks remain blocked. See the [latest Library result](#december-14--whole-folder-checkpoint). The last authorised push reached `1a969224`, including the
[DNG fix](#v1-074--cancelled-dng-preparation). Steve confirmed all three
hosted suites passed. Ask before a further push.

[Review on the Neo](../../../../codebase/output/v1-008/index.html) ·
[Crop measurements](../../../../codebase/output/v1-008/crop-measures.json) ·
[Slider timing](../../performance-table.md#december-14-2026--hybrid-clean-grain-on-the-macbook-neo)

**Controls.** Color Splotches stays adjustable at 100% by default.
On the camera body the broad colour variation at 0/50/100
was 2.62 / 1.73 / 1.06. At the saved edit, earlier Stronger was 1.10
and the previous fast version 2.28. Fine lightness variation fell from
2.16 to 0.54, still above the earlier 0.39. At Amount 100 the same
measure reached 0.40. The blue S at the saved settings is slightly
less saturated than the earlier version. Steve flagged the edge at 200%.
On the portrait iris the mean tint strength at those same slider stops
fell from 2.11 through 1.77 to 1.41. The chair lost some warmth too.
These Lab readings describe screenshots. They cannot establish how much
of the colour change was real detail. See the JSON for regions and method.

Ten regions on five curated Sony RAWs, including the ISO 100 flower.
Each of the 120 samples changed just one setting. All 40 restorations
matched the presented original. A fresh launch reproduced the original
five hybrid views and the full-size DSC00512 Ultra HDR file byte for
byte. Proof and Export matched on both launches. Project hashes held.
The SHA-256 hashes below identify the reviewed PNG files on the Neo.
All comparison limits remain unchanged.

- [Camera body at 100%](../../../../codebase/output/v1-008/pictures/DSC00786-body-corrected.png) `ffb567a57c1ec94a115c1e1a3121780fed768918c5df564df5ac624e54d39625`
- [Blue S at 200%](../../../../codebase/output/v1-008/pictures/DSC00786-s7-corrected.png) `d00ca537a8bdfff7878966ce36eee5a6982c777fb583dbc5dcbb27f2ad6ed454`

The first hybrid failed the existing Detail check. At native size
no sample in its pattern qualified for sharpening at Threshold 10.
The stronger wavelet solve had already removed too much texture.
Preparing both components at the normal defaults restored texture but
missed the HDR tail limit at full strength (3.11 against 3.0). Reducing
preparation Luminance alone to 40 kept fine texture. The unchanged
sharpening test passed in preview and delivery. Steve authorised
another 20–25 minutes of serial checks for this correction.

[GPU and CPU comparison](../../../../codebase/output/v1-008/detail-parity2.log)
passed brightness, channel floors, seams, Fit resume, fused and separate
processing, HDR and SDR at three strengths. Two early packing trials
missed the HDR 3.0 limit. Centring the spot contribution and projecting
complete bands onto scene luminance gave a worst HDR p99.9 of 2.61.
[Library](../../../../codebase/output/v1-008/detail-library.log) and
[delivery](../../../../codebase/output/v1-008/detail-gpu-delivery.log) passed.
No unexpected fallback or relaxed limits. First Amount update at 100%
remains open with Steve in V1-031.

The [three full-size dark RAW checks](../../../../codebase/output/v1-008/detail-dark.log)
repeated the V1-016 result. Independent Proof and Export frames and
files agreed, and pre-encode and decoded peaks passed. The advisory
lossy comparison still exceeded target in all three HDR versions and
at the Sony SDR 99.9th percentile.
Exclude delivery timings from speed comparisons. Indexing was active
during the first run.

Grouped Neo verification passed 5,568 Python with 129 skips, 1,930
editor JavaScript with one Windows skip, and 73 desktop JavaScript.
All real-app runs held the shared lock, about 48 minutes total including
the approved extra work. Output went from 33.8 GB to 33.9 GB after
cleanup. Keep the approved comparison and its receipts on the Neo.

## December 14 morning report

**Morning update.** Steve approved the 20 commits from `31677ca1` to
`d874c91b`. After pushing and fetching, the Neo and GitHub matched on
`stabilization/v1`. The named baseline `d3fd7d53` is in that history.
[Read-only checks](https://github.com/LucienMidnight/hdr-finisher/actions/runs/49196003963)
passed both JS suites and exposed one interrupted Library scan timeout
in Python. See V1-041. No change to main, installers or published versions.
Review pictures and example files remain on the Neo.

**V1-008.** Steve found substantially more noise and too much mottle on
the corrected camera body. The hybrid trial above uses the earlier
Stronger result as the appearance target. Steve subsequently approved the hybrid.

**What changed.** Prepared Clean Grain keeps the shared measurement and
now protects brightness in Grade, Proof and Export. At Fit both controls
displayed all 31 changes per drag, about 29 frames per second. Six held
frames matched the settled frames. Existing enabled grades and presets
can look and export differently. Stronger mottle removal stays saved but
inactive. The [pre-hybrid comparison](../../../../codebase/output/v1-004/corrected.html)
showed visible grain on the camera body at 100%.
The three dark RAW Proofs matched the exports exactly. Lossy compression
exceeded the advisory HDR difference target on all three. The brightness
and delivery limits held.

**Reliability.** Four large RAW delivery failures were reproduced and
fixed without increasing the memory allowance. The safer transfer cost
about 3–3.5 seconds per 4000 px Sony GPU export in the recorded checks.
Interrupted saves, retry, reopen, Proof, export and switching to the next
photo passed on disposable copies. At `12c3e8a9` the grouped checks passed
5,567 Python, 1,930 editor and 73 desktop tests, with 129 Python and one
Windows JavaScript skip. No expected-failure exception remains for the
Mac interrupted scan. No full release or package run.

**Later review, one item at a time.** These are pending, with no change
to the affected behaviour overnight.

- V1-031 and 033. Judge the initial Amount response at
  100% (748 ms before the detail correction) and the Sony export wait. Retouch, Film
  Grain, Bloom and the remaining visual reviews are still open.
- V1-040. [December 18 policy](#december-18--public-grade-compatibility) recorded. Freeze examples from the actual public 1.0 writer.

**Qualification remains open.** The Library showed all nine eligible
pictures in view. System indexing returned at launch, so exclude the
timing and memory numbers. Repeat on a quiet Neo, including Single,
heavy editing and 50 MP export. The [scorecard](../../v1/scorecard.md)
and [PC handover](../../pc-followups.md) retain the platform gaps. Physical
Windows, a known-good GPU, Linux and packaged builds still need evidence.
No limit was relaxed. Local output finished at 33.8 GB. Retain the
[diagnostic logs](../../../../codebase/output/v1-004/diagnostic-logs.zip)
and review folders until the open decisions are resolved.

## When to move on

| Phase | Exit evidence |
| --- | --- |
| 0 · Consolidation | Approved work accounted for, rendering choices recorded, one backed-up branch and a named baseline revision. |
| 1 · Baseline | Frozen revision and fixture set, fast results, focused selection, separate missing scenarios, every failed or unavailable check assigned. Split product defects from tooling, hardware and missing inputs. |
| 2 · Stability | No unresolved data-loss, incorrect-output, crash, hang or broken-workflow defects. Verify interruption, recovery, low-memory operation and platform behaviour. |
| 3 · Performance | Prioritised whole-action waits measured on each relevant machine. Fix regressions and confirm feel with Steve. Keep a record of any unmeasured gaps. |
| 4 · Maintainability | Protect public save formats, review deterministic CI coverage and document ownership of high-risk code. Require a demonstrated benefit and behaviour checks for any extraction. |
| 5 · Release qualification | One frozen candidate, mandatory checks and packages verified, known limitations reviewed, Steve’s visual and release decisions recorded. |

Where a platform is unavailable, keep its row blocked. Continue independent
work without claiming the phase complete. Ask Steve for one decision at a
time. Avoid opening feature work to fill an idle test window.

## Phase 0 findings and first handoff

The new branch `stabilization/v1` starts at `9703b209`, including all of
`experiment/clean-grain-upgrade` at `340e3848` and ten later commits. It
keeps the newer Deep Clean geometry, Clean Grain memory and workspace fixes.
At selection it was 834 commits ahead of `origin/main` (`3d585bee`, release
0.9.4), with 74 commits on no fetched remote. These are historical counts.
No branches were merged. Recheck live Git state before acting.

### V1-002 · Saved Stronger mottle removal

The [approved subtractive appearance](../../briefs/clean-grain-upgrade-sprint-2026-12-09.md)
exists as a trial here. The production checkbox, saved setting and subsequent
fixes are on `origin/research/unified-multiscale-grade` and `feat/clean-grain-cn`
at `a8a5d7bc`. There are seven commits on that side since `621e2281`.
Across the two sides 43 files changed in common. They require a deliberate
comparison. This is separate from edge fringe repair and the
[prepared Clean Grain trial](../../../product/modules/denoise.md#december-13--prepared-clean-grain-trial).

1. Read `git show a8a5d7bc:docs/product/modules/denoise.md` and
   `git diff --stat caddeefd..a8a5d7bc`. Review `b06e2e8e`, `2be02434`
   and `a8a5d7bc`. Compare the current module decisions before porting.
2. Establish coverage for new, omitted and explicitly off settings, including
   presets, project and sidecar round trips, Library paste and cache identities.
   On the source branch missing means on, with Denoise itself initially off.
   Flag the effect on existing Clean Grain projects to Steve. Get approval
   for any unrequested change in appearance. Preserve newer controls.
3. Reconcile CPU and GPU code together. Check partial Splotches, signed
   shadows, zero Evenness, 112 px overlap, tile joins, textures wider than
   8192 where supported, native/reduced zoom and fused/unfused routes.
   Preserve the current Deep Clean geometry, retired Fine Grain, budgets,
   fallback policy and renderer eligibility. Regenerate catalogues from the
   integrated code. Avoid wholesale replacement of files from the other tip.
4. Review the source branch’s CN tests and reference requirements before
   using them. Its `high-iso-fringe-review.js` CN modes and
   `gpu-delivery-smoke.js --cn-only` are porting references, not assumed
   present in this checkout. Verify reference availability. Run all relevant
   Proof/export and ceiling checks under the standing rules. A passing
   checkbox test alone cannot verify the output.
5. Request an independent review of saved behaviour, omitted paths and
   reference comparisons. Resolve V1-004 with Steve before freezing the look.
   The opt-in renderer currently depends on the launch environment. An edit
   must reopen predictably on the shipping path.

### V1-002 implementation and evidence on the Neo

Local `55ae0756` integrates the saved switch and the later corrections.
The independent review traced edit ownership and found three risks. The
port now invalidates old CN screens and thumbnails even with fixed guides
at zero slider strength, applies the production stock bounds in the CPU
comparison and guards against overwriting references. The half-strength
checks compare CPU and GPU directly. The prepared layer trial remains
separate. Denoise starts off. An enabled Clean Grain edit or preset that
omits the new switch now uses it. Explicit off keeps the previous recipe.

On December 13 Steve approved the shared noise estimate and [new pictures](../../../../codebase/output/clean-grain-cn/index.html)
from `55ae0756` with unchanged limits. Ten December 10 comparisons
failed before this decision. A diagnostic replay with only the earlier
measurement restored all ten. The earbud rim check also failed against
earlier stock, while the same-measurement pair had zero cool gain.
Keep the [original set](../../../../codebase/output/review/clean-grain-upgrade/mottle2/index.html).
The separate historical mode is diagnostic only.

For the new check, use the shared lock and the Neo window with
`node tests/run-in-electron.js tests/high-iso-fringe-review.js --cn-quality`.
The [manifest](../../../../codebase/tests/fixtures/clean-grain-cn-neo.json)
pins the 16 views and three matching stock controls. The PNGs stay in
`codebase/output/clean-grain-cn` on this Mac. A different checkout needs
those files via `HDR_FINISHER_CN_APPROVED`. Fresh results go in
`verification/`. Never regenerate references from the pictures being tested.

The same local folder holds the stock and toggle receipts, initial
comparison failures, `reference-model/`, `reference-logo/` and
`delivery.json`. Serial tests exercised normal and prepared parity,
real Grade, both Library renditions, signed shadows, partial strength,
zero Evenness, tile joins, reduced zoom, fused and unfused passes,
9000-pixel calibration, forced CPU and GPU delivery, full Proof, wide
Feather, standalone SDR and the three-codec ceiling. No unexpected Neo
fallback. The [delivery results](../../performance-table.md#december-13-2026--v1-002-clean-grain-delivery-macbook-neo)
record the JPEG advisory results, timing exclusion and V1-018 reporting
fix. Repeat the standalone Canon reading in V1-016.


**Verification.** On `832511fc` the fresh render passed with zero changed
picture pixels in all 16 views. All 16 native comparisons passed. The
worst mean and p99 across the CPU/GPU comparisons were 0.015 and 0.044
ΔE 2000, rounded up. The upper earbud rim had zero measured cool gain.
The approved extra replay completed under the shared lock. No test
processes remain. Keep the reference PNGs and the verification JSON on
the Neo. The Git branch contains hashes and framing, not the photos.

Fast checks including the V1-018 fix passed on the Neo. Main Node had
1,930 passes and one skip, desktop 73 passes, Python 5,552 passes,
129 skips and one unexpected pass for Library scan interruption. After
pinning the pictures the catalogue and runner subset passed 40 with one
skip. Scratch usage ended at 33.6 GB of 100 GB. V1-004 is next.
This is a local checkpoint. There is no frozen release candidate.

### V1-003 · Preserve and classify side work

Census before branch creation, excluding internal checkpoints and remote HEAD:
38 local and 20 remote branches. Relative to the base, 17 local and two
remote branches had 37 distinct side commits. Seven were patch-equivalent.
Recheck by content, since commit identity alone misses ports.

- Seven mottle-branch commits are covered above. Ten offline AI research
  commits through `33852bc1` stay separate from the release.
- For the remaining 20, check `git cherry` and compare behaviour. Seven
  equivalent patches involve `0e260cb4`, `0374e858` and the five through
  `bb59ec38`. Review the other 13 High ISO, Fine Grain, fringe, halo and
  measurement trials against newer work, including the Fine Grain retirement.
- Of 28 worktree registrations, 23 were clean and live, three dirty and
  detached, two prunable. Preserve the two dirty `6264fcb6` trees
  (`t3-25fbf1ae…`, `t3-50cbebb4…`) and `192c7721` (`t3-558e2da4…`).
  They include timing, export, native build and untracked work. Nine
  commits on detached histories cover baseline tooling and AVIF peak-ring
  trials, including the test merge `6ec4e0e5`. Preserve stash `c3e870ba`.
  Pushing the integration branch does **not** back these up. Do not prune,
  reset, clean or incorporate unknown work as part of this brief.

### December 13 reconciliation on the Neo

A content check against `c8d68ab7` accounted for all 37 side commits.
The seven through `a8a5d7bc` belong to V1-002. They include the existing
fringe switch, sprint history and saved mottle changes. The ten through
`33852bc1` remain offline research, including the portrait decisions.
The other 20 break down as follows.

| Side commits | Disposition |
| --- | --- |
| `0374e858`, `0e260cb4`, `3d11e835`, `47dfeb72`, `5fdb8908`, `bb59ec38`, `ec56b45c` | Patch equivalents in the integration history per `git cherry`. Fine Grain was subsequently retired. |
| `e4a084b0`, `03fe6148`, `961dd0a9` | Included. Refresh measurement, source overlap and middle-rank selection are in `621e2281`, `fe4a03ed` and `c2f8901e` respectively. |
| `5ec46336`, `247747e0`, `d942c165` | Included with revisions. Visible-region work continued in `a12ee04c`, `6ab0b96e` and `9703b209`. Step 26b (`dbb9dd18`) records exact Fit batching and its measurements, retaining 448 px tiles. |
| `293e1693`, `93fbfd7e`, `523c73d4`, `d101f892` | Superseded. Halo pilot and timings led to `49a7d440`. Guarded fringe work continued in `058ce524`, `dd186525` and `133b55e7`. |
| `4cdefd82`, `16973655`, `eb709540` | Excluded. Binned Bayer was screened out (`42663f5a`), Fine Grain retired (`5fdbd901`) and offset pruning measured only. Keep the exact search. |

**Local exceptions.** Of nine detached commits, the baseline driver and
record (`2f96aa64`, `6264fcb6`) are covered by `53828da5`. The six
peak-ring experiments from `c36dbc15` through `39b99feb` and test merge
`6ec4e0e5` stay outside v1 pending a separate output decision. The portrait
retry overshot and required the earlier block correction. Preserve the
current correction and all ceiling checks.

All 28 registrations remain. In the dirty detached trees, the completed
run and event checks in `t3-25fbf1ae…` are covered by the baseline work.
The extra timing spans and log retention in `t3-50cbebb4…` are diagnostic.
The old baseline copy and unapproved AVIF encoder job-count changes,
Proof/export plumbing and tests in `t3-558e2da4…` stay separate. Stash
`c3e870ba` is a separate Mac AVIF ceiling decoder trial with portrait and
full checks outstanding. Preserve those originals, including untracked
files. None requires a further port for the current scope. The branch
backup excludes these local changes and trials.

### V1-004 · Prepared Clean Grain on the Neo

Steve selected the faster prepared recipe after comparing the same
three saved edits. The [comparison](../../../../codebase/output/v1-004/index.html)
is local to this Mac. Keep the project copies, pictures and receipts for
V1-008. No read-only project was changed. Reopening an enabled Clean
Grain grade can change its look and export. Stronger mottle removal stays
saved but has no effect. Steve accepted the hybrid in V1-008.

With the old launch variable set to zero, a new unpackaged Electron
process reproduced the trial’s five Grade views and the full DSC00512
Ultra HDR JPEG exactly. Full CPU Proof was byte-identical. Without the
variable the [six heavy Sony drags](../../performance-table.md#december-13-2026--v1-004-default-on-the-macbook-neo)
matched the trial, including held and settled pictures. The app has one
layout across launches. The retired split recipe is available to historical
tests through isolated unpackaged instrumentation. Packaged smoke remains
part of release qualification.

Serial Neo checks passed for live Library HDR/SDR, adaptive parity, the
GPU and forced CPU delivery smoke, and both Proof sizes on three codecs.
Full-size Proof matched export. JPEG diagnostics remain advisory, separate
from finished-renderer limits. The full-size Canon neutral, wide Feather and standalone SDR
checks passed. The earlier split off/on/off test also
passed as a historical control. V1-016 retains dark RAW and wide Feather
qualification. No installer, broad sweep or release sign-off.

### V1-009 · Colour and brightness

The prepared trial changed brightness by up to 22.4% on the synthetic
Stronger fringe edge. The equal RGB average missed the unequal weights
of the scene channels. Steve approved the fix on December 13. Keep
the [corrected pictures](../../../../codebase/output/v1-004/corrected.html)
as the pre-hybrid record. Steve saw excess grain at 100% and approved
the subsequent V1-008 hybrid.

December 14 on the 8 GB Neo, working tree on `d8a1751e`, one shared lock
and 1408 × 794. The [blend and packing](../../../product/modules/denoise.md)
keep the original tolerances. Compare weighted brightness on the GPU
before half-float storage. A preliminary attempt to infer the arithmetic
from the stored pixels conflated rounding and colour changes. Continue
to check the stored result separately. All final checks below passed.

- The original fringe test and signed-channel cases passed. Adaptive
  preview matched CPU within half-float precision. Fused, separate,
  wide, odd tile and strip joins were exact. A first packing attempt
  reached 12.17 at HDR p99.9 against 3. Across three strengths the final
  cached versus direct HDR mean was at most 0.122 and p99.9 at most
  2.742. SDR stayed below 0.027 and 0.137 respectively.
- Live Library HDR and SDR ignored the inactive saved setting and responded
  to partial Splotches. Two fresh launches reproduced five Grade views
  and the full earbud export exactly, including with the obsolete switch
  set to zero. Project hashes and controls matched in all three edits.
  Full CPU Proof matched the export. Its 1000-nit target held at 969.02
  before encoding and 992.46 after decoding, rounded up.
- GPU and forced CPU delivery smoke passed. The [bounded ceiling check](../../../../codebase/output/v1-004/ceiling-corrected.json)
  covered both Proof sizes and all three codecs with byte-identical
  full-size Proof and export per route. Worst decoded peak 1003.23 of
  1010 nits. V1-011 still needs its separate saved RAW and native-source cases.
- Canon IMG_0114 at Large 80% passed neutral and wide HSL Feather on both
  routes. Full Ultra HDR Proof matched export per route. Worst finished
  HDR p99.9 was 0.5123. Standalone SDR mean and p99.9 were 0.0178 and
  0.0583 using V1-018. Lossy JPEG versus its own source still exceeded
  the separate advisory targets on both routes. Keep V1-016 open.
- [Quiet drag results](../../performance-table.md#december-14-2026--clean-grain-brightness-on-the-macbook-neo)
  confirm Fit feedback and no jump on release. Review the 100% wait in
  V1-031. Scratch ended at 33.6 GB. No packaging or release qualification.

Full fast checks passed on the Neo. Main Node 1,930 passed with one skip
(Windows failed-start status), desktop 73 passed. Python 5,557 passed
with 129 skips and one unexpected pass in the interrupted Library scan.
V1-012 retains that marker review. The FastAPI test client also raised
a deprecation warning. After refreshing inventory and catalogue, the
runner and catalogue subset passed 37 with the same Node skip.

### December 14 · v1 checklist

Baseline `d3fd7d53` on `stabilization/v1`, backed up in V1-006.
Use this revision for the initial inventory and reproductions.
Record fixes against it. A release candidate still needs separate qualification.

| Requirement | Evidence or remaining work |
| --- | --- |
| Grade and Denoise | Prepared Clean Grain with the shared estimate and brightness fix. V1-008 locks the approved hybrid appearance. V1-016 covers delivery. Keep Deep Clean experimental with its existing exclusions. V1-028 covers Sony row correction. QUAL colour and RAW levels are offline only. Delivery overrides and the upgrade trial are test-only. See V1-043. |
| Retouch, hue selection and Grade | Inpaint, Heal, Clone and hue selection exist. Steve accepted the revised Inpaint spot and brush controls under V1-024. V1-026 covers presets. V1-056–059 cover Desaturation, Tone, Black & White and HSL. Sharpen was accepted at 100%. |
| Match | Main tones approved November 27 at 0.985 reference white with a shoulder from 0.75. Three of nine Windows examples refused safely. Separate the PC check (V1-019), missing fault report (V1-025) and highlight appearance (V1-055). |
| Library and original files | V1-020–023 cover interruptions, platform safety, workspace and minimum memory. V1-027 covers preview building and batch metadata. V1-029 checks unedited HDR sources in SDR. V1-060 covers exposure review. Exclusive publication landed in `f1f394c0`. |
| Film before main | V1-053 uses [December Grain](../../../../codebase/output/film-grain-fast/review/index.html) for Sony and Canon at Fit and 100% (`307861a5`). The [November page](../../../../codebase/output/review/film-fast-look/index.html) includes the old Grain and retired Pro-Mist. Lens Filters were removed in `319e380f`. Review standalone [Bloom](../../../../codebase/output/bloom-parity/review/index.html) separately in V1-054. All 36 Grain and 12 Bloom image links resolved locally. These pages illustrate earlier changes. Recheck current Looks and any changed recipe before acceptance. |
| Cross-platform | Use the [machine list](../../pc-followups.md) and V1-013–017, 019, 021 and 051. Preserve the original Windows verdict, December 18 hardware decision, physical HDR check and Steve’s PC Phase 6 approval. |

Keep linked and portable projects, Library Looks, new sharpening methods,
dedicated Defringe, X-Trans GPU work and MCP outside this pass. Nested tags
remain an idea. No new features or changed limits were approved by this checklist.

### December 14 · Local baseline coverage

On `d3fd7d53` the fast results above cover the application and tests.
The three protected project hashes and paths matched the Neo’s November 29
receipt (`ba6438cc`, run `68183ef758762278d3d3`). All three are read-only.
The curated folder **failed** the exact inventory check. All 61 manifest
entries matched size and SHA-256, including DSC00636. Two additional
0.9.3 sidecars dated November 20 contained grade history. V1-061 held
acceptance until the [approved move](#december-14--neo-baseline-follow-up).
The earlier counts of 50 and 60 predate additions to the manifest.

The locked release plan since v0.9.4 selected 35 core and 99 area drivers
across all nine areas. It estimated 69.2 minutes including 8.0 for retries,
plus 11 unknown durations. Of 121 unmapped paths six were in application
code, including the two deleted Lens Filter files. The runner conservatively
included all areas. No release driver ran as part of the plan.

| Earlier finding | Coverage on the Neo |
| --- | --- |
| Mac delivery refusals | V1-011. Default ceiling, repeat and bounded all-codec tests selected. Add curves, repeat with CPU and native-source explicitly. |
| Mac missing captures or stalls | V1-012. Selected Proof/Grade, SDR Linked Interaction, Color Desat Delivery, RAW Pixel Cleanup Delivery and Edge Colour RAW. Renderer Crash, Library Compare, View Tools Interaction and Denoise Progressive Disclosure require separate full-tier invocations. |
| Delivery worker and Grade | Result Guard selected and has a later handshake pass at `ce42f493`. Tiled Direct selected. Reconcile fixed Detail against the historical Windows pass count in V1-017. |
| Other audit gaps | V1-020–023 retain case-sensitive Library pins, external changes, native lifecycle, forced CPU/SDR and long sessions. V1-051 retains physical HDR and OS checks. The Windows audit’s retry passes, 12 targeted recoveries and later changes do not replace its failed focused run. V1-013–017 and 021 keep the platform work separate. |

The baseline Library interruption test passed with an old non-strict
macOS expected failure from 0.9.1 CI. V1-041 subsequently removed the
marker. See the [hosted result](#v1-041-and-v1-068--checks-on-changes).
The focused release run and installer work remain outstanding.

### December 14 · Neo baseline follow-up

The baseline remains `d3fd7d53`. At `897cf644` the manifest was identical.
Steve approved a separate local folder, `Photos/HDR Test Edits – November 20`,
beside `HDR Test Images`. Neither edit belongs in Git or disposable output.
To restore an edit, put it beside the matching RAW only after checking for
newer work. Restoring it changes what opens and invalidates the test set.

| Saved edit | Bytes | SHA-256 |
| --- | ---: | --- |
| IMG_0790.CR2.hdrf | 94,750 | `c268385b2f1676879f8c549c2fbcb798615ef0f29e3eda244be6174f54229b98` |
| _DSC7970.ARW.hdrf | 94,753 | `293e9fea6b38de074496cf0b75c7a21ff8509953fe51e0a5644aa9ad5cff508e` |

Both files matched by size, SHA-256 and direct byte comparison before
removal from the test folder. Both archived files matched again afterward.
All 61 manifest entries then passed with no missing, changed or extra files.
All three protected projects matched the November 29 receipt and remained
read-only. No RAW changed. No files from the archive were staged for Git.

**Fast checks on the Neo.** [Original run](../../../../codebase/output/v1-010/897cf644)
on `897cf644` passed 1,930 editor, 73 desktop and 5,568 Python checks.
The [repeat](../../../../codebase/output/v1-010/verified) on the same application
with the exact fixture set and V1-069 and V1-073 test changes passed
1,935 editor, 73 desktop and 5,568 Python checks (5,515 parallel-safe
and 53 serial). No failures. Both runs skipped the Windows failed-start
case and 129 Python checks. The [skip list](../../../../codebase/output/v1-010/verified/python.log)
covers Windows and filesystem behaviour, opt-in Trash and second-volume
cases, native image helpers, offline research, a private PC corpus and
an opt-in large AVIF. The test client still warns about its HTTP dependency.
These results supplement the frozen baseline. They do not qualify a release.

**Selection.** The [original locked plan](../../../../codebase/output/v1-010/897cf644/plan.log)
and [corrected plan](../../../../codebase/output/v1-010/verified/plan.log) at `c0a01837`
contain the same 35 core and 99 area commands across nine areas. The three
extra delivery variants and four separate full-tier checks in the table above
still need explicit coverage. Since the baseline, V1-026, 027, 029 and 022
added separate full-tier checks and V1-016 added a diagnostic. See those
rows for results. The PC audit and the Mac fixes above retain their original
verdicts. No focused run, build or release qualification here.

**Platform gaps.** Twenty earlier local logs confirm that Exposure Culling,
Focus Camera, Scroll Cache and default Live Picture exited zero after
printing a PC-only skip. The eight committed Mac samples measured startup
alone. Removed those samples. The plan now shows 69.0 known minutes with
8.0 for retries and 15 unknown durations, including those four. The runner
keeps all commands and distinguishes skips in both summaries. Synthetic
Live Picture with `--cn-only` is separate. The fifth platform gap is the
Windows JPEG XL colour oracle. It can fail on the Neo. Do not count it as
a skip without an actual skip. Keep the PC checks in V1-067 and the
Neo colour issue in V1-072.

### V1-011 · Large RAW delivery

On December 14 the Neo reproduced all four GPU refusals at `4c6f043e`.
Native source transfer needed 0.28 GiB beyond the unchanged reserve.
Only 0–0.20 GiB was available at the failed requests. The CPU completed
the exports. The tests correctly failed because they required the GPU.
[Local failure logs and final receipts](../../../../codebase/output/v1-011)
include the per-upload trace. The first fix removed a duplicate mapped
source. Repeating the job could still fail on the SDR upload in Proof.
Electron’s main process grew from 100 to 632 MB over three uploads.
The final change bounds outstanding requests by acknowledging each strip.
See [memory ownership](../../../product/modules/memory-and-caches.md) and
[time cost](../../performance-table.md#december-14-2026--resized-delivery-on-the-macbook-neo).

Final checks used the shared lock on the 8 GB Neo at 1408 × 794.

- DSC04375 plain and `--curves` GPU and forced CPU, at 4000 px. Full-size
  Proof matched each export exactly. Both transports produced matching
  hashes on the successful pairs. The independent `--cpu` repeat run
  under 3 and 2 GiB caps produced the same GPU file twice. Finished
  HDR and SDR differences were zero between the GPU jobs and p99.9
  below 0.034 against CPU. Maximum decoded peak across those cases
  was 993.37 nits.
- DSC00264 `--native-source` with a 1600 px output passed all three
  codecs, both renderers and Proof sizes, including full-size identity.
  Worst decoded peak 1005.10 of 1010 nits. The output here is resized.
- The separate `hsl-selection-delivery.js --detail` full-size IMG_0114
  case from `a7f4950e` reached both neutral and active Global/Local Detail.
  Both renderers passed, with exact Proof identity. Maximum finished peak
  1000 of 1000 nits. Worst finished HDR p99.9 0.5008, SDR 0.0852. JPEG
  compression diagnostics remain outside advisory targets. A [fresh
  Proof first](../../../../codebase/output/open-export-baseline/v1-011-cold.json)
  with the saved Canon edit and 1000-nit cap also passed on GPU, 999.9981
  nits before encoding and 999.841 decoded.
- Delivery smoke, result guard with deliberate bad results and Deep Clean
  on P7310446 all passed. Intentional fault injection checked one GPU try
  and CPU recovery. No unexpected fallback on these final runs. All three
  protected hashes matched. Scratch ended at 33.7 GB. Windows and Linux
  still require their own confirmation.

Main Node passed 1,930 with one Windows skip, desktop 73, Python 5,563
with 129 skips and one unexpected pass on the interrupted Library scan.
The refreshed catalogue and runner subset passed 37 with one skip.

### V1-012 · Recovered checks on the Neo

December 14, base `4c3e5759`. Nine isolated replays with the shared lock,
1408 × 794. The [receipts](../../../../codebase/output/v1-012) live on the
Neo. These are baseline findings. No product changes or guard waivers.

- **SDR Linked Interaction and Color Desat Delivery** passed. The old
  readback hook never saw streamed delivery. Both now verify the actual
  pre-encode GPU file capture by path, SHA-256 and renderer and compare
  both lanes to an independent CPU render. Forced CPU and GPU Proof
  matched their respective exports byte for byte. Local SDR Match
  `--diagnose` passed the same capture change. Keep the wait for the
  delivery worker. Removing it while replacing the hook made the short
  desaturation fixture export on CPU before worker startup.
- **Proof Grade Diagnostic** passed AVIF and JPEG on the read-only
  DSC00950 project with Leave as is. Both used GPU. After the final
  highlight measurement, Auto and Force SDR used the same delivered file
  and the 1000-nit simulation used that artifact. Clicking Build before
  the measurement finished cancelled the request. Keep V1-062 open.
- **RAW Pixel Cleanup Delivery and Edge Colour RAW** passed. The
  scheduler held Sony development for the open Grade image. Save the
  complete recipe including the cap, compare Proof and Export, then eject
  the working copy. Browse once after both saves so a changed grade
  cannot cancel a pending Canon request. Both runs completed on GPU in
  Grade, Library and delivery. All 32 whole-frame and brightest-5%
  comparisons passed in HDR and SDR against their CPU references. All
  four encoded pairs matched exactly, decoded peaks 978.74–997.20 nits.
  The saved Canon reopened with cleanup intact and Apply requested one
  redevelopment. A deliberate CPU reference is separate from a fallback.
  [Observed waits](../../performance-table.md#december-14-2026--raw-checks-on-the-macbook-neo).
- **Renderer Crash** passed using the isolated main window after load
  instead of waiting for an invisible button. Uploads disabled, dirty
  document protected, backend responsive, crash recorded, second safe
  close prompt, no surviving owned processes. **Denoise Progressive
  Disclosure** passed unchanged, including identical pictures on reveal.
- **Library Compare** now sees the disposable PNGs and uses portable
  paths. Both native pictures fail at 100% with missing colour settings
  (V1-063). **View Tools Interaction** passes the wide strip, then
  Navigate stays parked after the next import (V1-064). Later assertions
  remain unverified. Neither scenario counts as a pass.

V1-041 follows the interrupted scan marker through hosted verification. Scratch began and ended at 33.7 GB. Main Node passed 1,930
with one Windows-only skip, desktop 73. Python passed 5,563 with 129
skips and one unexpected pass. Inventory refreshed. The catalogue and
runner subset passed 37 with the same Node skip.

### V1-016 · Full-size Clean Grain on dark RAWs

December 14 on the 8 GB Neo, `14cca8e8` plus the new diagnostic. Run
`tests/clean-grain-dark-delivery.js` with the locked Electron launcher
and no route overrides. [Local settings, hashes and metrics](../../../../codebase/output/v1-016/dark.log).
Open a fresh session for each export and each forced full-size Proof.
The CPU estimator may reuse a measurement. Each job still renders and
encodes independently. Use full quality and full-resolution gain maps,
no metadata, 1000-nit compression and a 1000-nit guarantee.

All three CPU pairs had identical sources, HDR and SDR finished frames
and files. No GPU jobs were submitted. Both Canons used the normal Clean
Grain CPU policy. Sony went straight to bounded CPU before submission
under the unchanged memory check in `exporters.py`. Neither route tests
or qualifies the experimental Clean Grain GPU export.

| Photo and format | Before / decoded peak, nits | Decoded versus own input, HDR mean / p99.9 | SDR mean / p99.9 |
| --- | --- | --- | --- |
| IMG_0790 Maximum Fidelity AVIF | 1000 / 997.07 | 1.176 / 14.883 | 0.023 / 0.087 |
| DSC08360 Q100 Ultra HDR | 1000 / 991.64 | 1.145 / 14.282 | 0.875 / 3.550 |
| IMG_0114 Q100 Ultra HDR | 959.70 / 966.58 | 1.199 / 4.307 | 0.527 / 2.860 |

HDR uses ΔE ITP and SDR uses ΔE 2000. Comparing a lossy decode with
its own encoder input is advisory under the November 16 decision. All
three HDR comparisons and Sony's SDR tail exceeded that target. The
differences appear after encoding. Keep the existing compression settings
and retain these observations separately from the V1-008 appearance
approval. Pre-encode peaks met the exact limit
and decoded peaks met the 1% allowance. Scratch stayed at 33.7 GB.
No change to the historical December 6 GPU verdict.

### V1-017 · Current Detail and HSL checks

Neo on December 14, product at `14cca8e8` plus test changes. The former
Clarity Radius check (60 analysis passes against 24 on December 5) belonged
to the control retired in `a7f4950e`. The current six-tile, three-stack
check passed Direct versus Tiled parity. Repeats and last-local drags reused
all 18 analyses. Global Amount reused six and rebuilt 12 downstream. Sharpen
Radius rebuilt six plus 12. The active limits are unchanged.

The picker now reuses one working RAW, ejecting the plain session before the
stacked test. It needs no hard link. The original DSC00264 sidecar SHA-256
matched after the run. The two grades in HDR and SDR at Fit and 100% finished,
but DevTools lost one of 56 response bodies. The revised recorder reads each
result with the app and requires the expected sample counts. Spotlight
indexing precluded a timing comparison. With `--check-only`, all 56 responses
were present, including 40 overlays and eight colour picks. Controls, Retina
coordinates and returned hues passed without collecting picker timings. The
stack used a disposable current recipe with Clean Grain and Portra 400 at
50 in both lanes. The working sidecar was removed and the source grade hash
matched again. No speed conclusion. Physical Windows checks, missing media
and legacy follow-ups are V1-065–067. Local receipts in
`codebase/output/v1-017/`. Grouped suites for V1-017 and V1-022 passed
with the same counts and exceptions as V1-029.

### V1-020 · Protect photographs and edits

Neo, December 14 at `a55f240b`. All three real-app checks passed with
disposable photos, under the shared lock. Both conflict choices persisted
after changing photos. Closing with the file's grade left its bytes intact.
Quitting with the edited grade kept the previous version as well. Manage
Grades covered Cancel, mixed selection, all four choices, an undated skip
and restoration of a removed copy from Activity and after restart.

The four focused Python files passed all 167 cases. They cover Save and
Save As against externally modified projects, interrupted and failed writes,
pending recovery during shutdown, stale decisions and independent drafts
after interrupted batch resolution. Checks include original and competing
file bytes, copy identity and grades after reopening. Local receipts are in
`codebase/output/v1-020/`. No timing claims during Spotlight indexing.

[Simultaneous writers](../../../known-limitations.md#simultaneous-grade-file-writers)
remain a boundary. An outside app can write in the gap between the final
check and replacement. Only the last checked version can be recovered.

### V1-028 · Sony row correction in Deep Clean

Neo, December 14 at `ce7d8895`. Used the production CPU source, row fit,
Bayer search and scene blend with default Deep Clean controls and lens
correction off. These were deliberate CPU crop comparisons. The measurement
logger calls its direct CPU path “CPU fallback” even without a GPU request.
No device was attempted. No timing claims during indexing.

- Sony DSC00786. Fitting outside the camera-body columns reproduced all
  four [Step 13](../../../../prototypes/high-iso-denoise/step13-combined/NOTES.md)
  RAW pairs within 0.01 DN. Row variation dropped 11–14% in the sensor data.
  In the reconstructed body crop it fell 11.5% with those columns excluded
  and 15% with the ordinary fit.
- The review flag was a 1% change in mean luminance gradient on the strongest
  5% of uncorrected edges, to catch lost fine detail. Changes on the blue S
  and DSC05622 eye were under 0.02%. The ISO 100 Sony DSC00636 had no
  qualifying bands in any of its four phases and the centre crop was identical.
  Canon IMG_0790 had no row table and its face crop was identical.
- All four RAW hashes were unchanged. Scripts, coordinates and receipts are
  in `codebase/output/v1-028/`. This checks the current Sony-only rule.
  Changing camera support still needs Steve’s review.

### V1-026 · Preset files and keyboard controls

Neo, December 14, `e5d504ad`. Two different Tone settings survived search,
arrow navigation, Enter, the two Escapes, single and paired JSON exports
and duplicate imports. The test verified values on disk, both import suffixes,
rename, cancelled and confirmed Update, reopened settings, Denoise built-in
protection and original photo bytes. The first setup expected a custom
exposure shortcut that only the desktop smoke test assigns. The completed
run set the exposure slider in a disposable profile. Local log in
`codebase/output/v1-026/`. Steve’s hands-on trial remains V1-052.

### V1-027 · Protected previews and export privacy

Neo, December 14, `a26ceb2d`. Build Previews cancelled after the first
photo with its two renditions saved. Rebuilding both photos left four,
all drawn from storage after reloading the Library. Discarding the first
pair left the other usable. No CPU retry or change to originals. The first
test attempt supplied the macOS /var alias instead of the indexed /private/var
path. The app correctly rejected an unindexed upload. The driver now uses
the canonical folder.

The PNG test used a tagged JPEG, real batch publication and a saved two-version
preset. Cancellation after Public left just that file. Reopening the preset
and exporting both kept the requested title, sequence, date in the caption,
creator and copyright. Only Archive kept GPS, city, camera and lens serials
and owner. The source bytes were intact. All 53 focused Python cases passed.
The wrapper returned 5 on the subsequent empty serial selection. Both phases
of the complete suite passed. Logs in `codebase/output/v1-027/`. Long-open
memory and hands-on trials remain V1-023 and V1-052.

### V1-029 · Original SDR picture in an unedited HDR file

The initial audit at `618beb07` predates [Steve’s November 6 clarification](../../../product/modules/photo-library.md#november-6-unedited-raws-stay-sdr-after-development)
in `fab7a178`. Unedited RAWs stay in SDR. An HDR file follows the Library
display setting. No change to display policy.

Neo, December 14 on `a26ceb2d` plus the new driver. On the unedited
`5M071612_finished.avif`, finished GPU pixels from Grade and Library matched
the authored SDR base (both ΔE 2000 mean 0.007, p99.9 0.038). A generated
conversion of the same HDR source was clearly distinguishable (4.48 and
16.78). Library HDR matched independent CPU finishing (ΔE ITP 0.021 and
0.066). Original bytes matched and no sidecar was created. Local log in
`codebase/output/v1-029/`. This covers a gain-map AVIF on the Neo.

Grouped checks for V1-026, 027 and 029 passed. Main Node 1,930 passed
with one Windows-only skip, desktop 73 passed, Python 5,564 passed with
129 skips, the existing unexpected pass on interrupted scanning and the
FastAPI deprecation warning. New app checks are full-tier. Performance
measurements remained on hold during system indexing.

### V1-022 · Interrupted RAW workflow and desktop lifecycle

Neo on December 14 at `10c63f8c` with the new driver. Ten healthy
launches and exits under the lifecycle tool’s intentional CPU load plus
a missing-backend launch passed. No orphaned processes. This is shutdown
evidence only. Spotlight was indexing during these checks.

In the app, leaving during two RAW opens returned to Library. On a fresh
IMG_0790, applied Clean Grain, exposure, a half-width crop, Perspective
and GPU Inpaint. A simulated rejected save left the edit dirty and the
sidecar absent. Retrying wrote the expected edits. During a pending zoom
to 95%, five seconds in Library produced no new Grade draws or source,
preview or Denoise requests for the open session. The initial probe also
counted the Library’s own live sessions. The final probe tracks the Grade
session and its renderer separately.

Grade returned to an exact picture. Eject and reopen restored the complete
adjustments, Denoise settings and repairs. Full Ultra HDR Proof and Export
on the standard CPU Clean Grain route produced identical files. These
jobs can share cached work. V1-016 separately tested fresh sessions.
The next photo had no repairs and the RAW sidecar bytes stayed unchanged.
See `codebase/output/v1-022/` and V1-020 for shutdown with competing edits.

### V1-023 · Mixed folder on the Neo

December 14 at `897cf644`. The [two Single checks](../../performance-table.md#december-14-2026--library-single-and-scrolling-on-the-macbook-neo)
and whole-folder survey used separate runs. V1-069 now checks the path of
the clicked cell and each expected neighbour, then confirms the sharp
picture is still there on the presentation frame. A simulated missed key
fails even with the old sharp picture visible. Forward and reverse steps
and even-count median passed. This changes only the test.

All 50 photos were visited with `--survey --all-files`. The
[per-photo grants](../../../../codebase/output/quick-library-check/v1-023-survey-897cf644/photos.json)
and [page events](../../../../codebase/output/quick-library-check/v1-023-survey-897cf644/scenario.json)
distinguish three problems.

- V1-070. At the first scroll, 30 seconds in, DJI_0071-2.tif,
  DSC04375_DxO_clipped_target.tif and saved grades DSC00264.ARW and
  DSC01226.ARW were cancelled before a source grant. DJI_0072.DNG was
  cancelled during development. The [scheduler log](../../../../codebase/output/quick-library-check/v1-023-survey-897cf644/backend.log)
  shows all four waiting for room while still visible. The priority change
  came at 30.006 s, after the scroll. The 4 GB allowance minus 1.30 GB
  startup leaves at most 2.70 GB before caches. One 1.64 GB DJI request
  plus even the smaller 1.72 GB Sony request cannot fit together.
  DJI_0071 started at 16.19 s, spent 6.90 s in RAW preparation and
  released its place at 25.27 s. That left only 4.73 s for DJI_0072.
  Investigate the source preparation cost before changing priorities.
  DSC04375.ARW itself displayed after a
  preflight decision to use the CPU for the oversized source. Its GPU
  reservation plus drawing room exceeded the 2 GiB budget. It used GPU
  Inpaint. Keep the original limits and current grade.
- V1-071. DSC01287.exr waited on the system reserve until that same scroll.
  LR-classic-hdr-source-test-1.avif was still waiting at the end. The AVIF
  needed 3.53 GB with 4.81 GB free and a 2 GB reserve. Its combined
  estimate included 1.42 GB for GPU work. The request arrived at 34.81 s.
  No [memory sample](../../../../codebase/output/quick-library-check/v1-023-survey-897cf644/memory.jsonl)
  after that point exceeded 4.90 GB free. At least 5.53 GB was needed
  even with no competing grants. Reordering jobs alone would not have
  closed this gap in those samples. No budget or route change.
- V1-072. Both JPEG XL thumbnails displayed after GPU source preparation
  refused unresolved colour and the CPU completed them. The original
  checker missed both events. Replaying the trace through the new check
  found both. The two run-copy hashes match the curated files. Neither
  had an HDR Finisher marker or a resolved standard profile in that run.
  The [native reader](../../../product/modules/import-and-raw.md#november-13-bounded-jpeg-xl-metadata-helper-p1-d)
  was absent. See the [subsequent Mac fix](#v1-072--jpeg-xl-source-colour-on-the-neo).

The repeat Library → heavy Grade → save → 50 MP export → Library workflow
failed its first [separate check](#december-14--v1-023-heavy-editing). No endurance run.

### V1-074 · Cancelled DNG preparation

Single navigation on the Neo exposed a separate defect. Both DJI files
continued through RAW development after the window cancelled their
reservations. The source job still existed. Unlike RGB, the DNG callback
did not check the window's grant. The [Single comparison](../../performance-table.md#december-14-2026--library-single-and-scrolling-on-the-macbook-neo)
shows the previous wait and the first release at a safe checkpoint.

The API test reproduced the missing cancellation, then verified that
the reservation stays charged until the reader returns. The cancelled
request returns 499 without fallback. The same photo can be claimed
again and an independent decode error still reaches the error handler.
The [real run](../../../../codebase/output/quick-library-check/v1-074-single/report.json)
passed ten Single steps without fallback. No change to how wanted
photos develop. This does not solve first-screen throughput or the
unified-memory cost of EXR and AVIF. Keep V1-070–072 open.

[Grouped verification](../../../../codebase/output/v1-074) on the Neo passed
1,935 editor, 73 desktop and 5,569 Python checks. One Windows JavaScript
case and 129 Python cases skipped. The known test-client warning remains.

### V1-024 · Retouch checks before owner review

Neo, `10c63f8c`, December 14. Inpaint stroke, retry, cancel, undo and
removal passed. Clone and Heal source selection, moving repairs, opacity
and history passed. Bounded refresh matched full reload. The saved
DSC04375 RAW developed on the GPU in Library. Four uploads were accepted
and original hashes held. Inpaint, Clone and Heal each passed full Proof
versus Export byte equality and batch delivery on ordinary and deliberately
forced CPU runs. Reusing a forced CPU patch in GPU finishing retained its
disclosure. No unexpected fallback. V1-022 covers saving and reopening.
Local logs in `codebase/output/v1-024/`. Steve’s judgement of the brush
workflow and result is still required.

### V1-043 · Isolate Denoise research

December 14, Neo, `0e9352c7` plus this change. Neither
`HDR_FINISHER_QUAL_COLOUR_LEVELS` nor `HDR_FINISHER_QUAL_RAW_LEVELS`
can change a normal launch. The offline review selects a candidate
inside one process for all its workers. Checked colour, RAW pixel and
speck thresholds, cache separation, restoration after interruption and
the earlier reference. No change to the shared estimate, decoder version
for normal use, Deep Clean Fit or lens checkpoints.

- The offline adapter loader in `tools/denoise_eval/adapters.py` covers
  identity, default and custom Denoise V2 and local module factories.
  Its candidate directory includes RawNIND, LMMSE, signed AHD, Galosh,
  profiled darktable, Bayer and colour trials. No application import.
- The retired split renderer is confined to the delivery capture harness.
  The upgrade switch in the desktop shell is test-only. Forcing GPU Grain
  delivery or extended streaming now requires `HDR_FINISHER_TEST_MODE=1`,
  including the associated worker cap. Neither override bypasses normal
  admission on a regular launch.

Both QUAL variables were set to 1 for the two serial locked runs.
[GPU delivery](../../../../codebase/output/v1-043/v043-smoke.log) passed,
including deliberate rejection and recovery. [Fresh RAW results](../../../../codebase/output/v1-043/v043-dark.log)
matched every recorded V1-016 field for IMG_0790, DSC08360 and IMG_0114,
including all six source, finished HDR/SDR and file comparisons, routes
and decoded peaks. These were correctness checks during indexing.
No unexpected GPU fallback or change of limit. Output stayed at 33.8 GB.
Focused Python passed 121 with two Windows skips. Full Python passed 5,566
with 129 skips and the interrupted scan unexpected pass. Main Node passed
1,930 with one Windows skip and desktop passed 73. See V1-041 for the
test client warning and V1-068 for a premature worker shutdown in a test.

### V1-041 and V1-068 · Checks on changes

The original Desktop release workflow only ran manually or on version
tags. It ran desktop JavaScript and Python after native builds, missing
the editor suite. The new [workflow](../../../../.github/workflows/deterministic.yml)
uses a read-only macOS job, no private media, upload, package or GPU.
The authorised push to stabilization/v1 triggered the first hosted run.
Keep that result separate from the local checks.

On the Neo, an archive without Git metadata broke ten JavaScript tests
that resolve paths via Git. In a Git directory with just tracked files
and the existing Python environment, both JS commands passed without
node_modules. One injected failing test in each disposable suite returned
exit 1 in both cases. Neither probe is in the repository. Local Node was
22, the hosted workflow uses the release workflow’s Node 24.

In that clean copy, 76 of 82 initial Python failures needed the four small
libraries built from tracked C sources. Five tests needed native AVIF tools,
including three HDR preview calls. Ultra HDR checked for the encoder
before it could reach its overwrite test. Marked just those six cases as
requiring helpers. No full suite exclusions added. The portable run passed
5,321 with 114 skips. Two skips required Git history. Reinstating access to
the historical revision passed all five Denoise comparisons. CI requests
full history. FastAPI 0.162.6, Starlette 1.10.0 and httpx 0.28.1 passed
`pip check` and the request tests. Starlette warns about its fallback to
httpx. Keep this warning visible while the tests also use httpx directly.

**Hosted result, December 14.** Both JavaScript suites passed on
`d874c91b`. The [portable Python job](https://github.com/LucienMidnight/hdr-finisher/actions/runs/49196003963/job/151341994574)
completed the requested folder check in time but timed out on the
background scan. The test simulated two seconds with 100 separate
20 ms sleeps in a low-priority process. The log does not establish
why the helper missed the deadline. Use two seconds of elapsed time
and hold the simulated walk until the parent confirms the requested
result. Keep cancellation checkpoints, one scan, and the 5/2/8 second
startup, foreground and completion deadlines. No app code changed.
Local verification passed.

**Hosted repeat, December 14.** The [read-only GitHub job](https://github.com/LucienMidnight/hdr-finisher/actions/runs/49212325634/job/151394658370)
on `ede88b03` passed all three suites. Editor JavaScript passed 1,935
with one skip. Desktop passed 73. Portable Python passed 5,271 plus 52
serial with 113 skips in total. The previously failing interrupted scan
ran in the serial phase and passed in 2.78 s. V1-041 is verified. No
installer, private media or publication. Later local work needs its own
hosted run.

The Mac interrupted-scan test passed without the old 0.9.1 expected-failure
marker. Removed the exception, keeping the deadlines. In V1-068, a worker
start message could count as completion and the test’s shutdown cancelled
the second map. Wait for both actual map paths and the folder result within
the existing three seconds. No application change or related GPU driver.

Grouped Neo verification passed 5,567 Python with 129 skips, 1,930 editor
JavaScript with one Windows skip, and 73 desktop JavaScript. All six
codec-dependent cases ran and passed. [Local check logs](../../../../codebase/output/v1-041).

### V1-040 · Reopening sample edits

December 14 on the Neo, `12c3e8a9`. The [October 28 Grade decision](../../../product/modules/grade.md#october-28-graceful-handling-of-old-damaged-and-newer-grades-steve-v1)
already protects newer saves, readable sections and backups. After 1.0
it calls for converting changed values where possible and warning when
a look will change. Proposed public scope covers .hdrf sidecars,
.hdrfinisher projects and portable grading presets. The project still
needs its original photo. Confirm the release promise before adopting
the fixtures. The current writer reports 0.9.4.

[Local examples and expected values](../../../../codebase/output/v1-040/expected.json)
use a 64 × 32 synthetic RGB ramp. Removed machine paths from the project,
sidecar, starting grade and defaults. Relinked to identical source bytes
in a different directory. In separate stores the project (schema 4) and
sidecar (schema 1) reopened with matching edit documents, HDR exposure
+1.25, SDR −0.25 and the central 80% crop. The sidecar retained four
stars and the sample tag. Save As and reopen matched again. A different
source was refused. The four original sample files have recorded hashes.
The portable Detail preset (file version 1) re-encoded exactly with amount
42, radius 1.2 and threshold 3. A future file version was refused.
Full local tests also cover protection of newer grades against autosave
and stale choices. Repeat with the named 1.0 writer and check in those
public examples when ready. No migration or compatibility branch added.

## V1-083 · Sony memory history

From the December 18 register. The default 50 MP warning remains open.

Coordinator on dc91c42a.

[Integrated 20-photo
queue](../../performance-table.md#december-15-2026--paired-20-photo-reserve-check-on-macbook-neo)
on 8da7ff9e passed 20/20 in 429.43 s. Normal pressure in 1708 readings. Minimum available
4.381 GB and secondary 2.050 GB. Keep the earlier failure open for a naturally occurring
pressure transition.

[Default pair after
integration](../../performance-table.md#december-15-2026--default-pair-after-clean-grain-integration-on-macbook-neo)
passed both exact deliveries and Proofs. 440 readings at normal pressure. Minimum available
4.810 GB, secondary minimum 2.292 GB. Earlier 1.089 GB warning remains unexplained. The prior
20-photo automatic run predates the paired observer. First worker failed at 1.622 GB
available. Unchanged repeat passed. In-memory Proof failed at 1.426 GB and a temporary mapping
trial still failed at 1.611 GB. App-style file-backed Proof passed and matched both
deliveries. CPU strips by preflight, no GPU submission.

[Desktop allocator
control](../../performance-table.md#december-15-2026--default-sony-allocator-control-on-macbook-neo)
removed the 1.2 GiB empty allocation charge and retained 4.639 GB available in the worker and
3.865 GB in the in-memory Proof. Both matched the original file. With the profiler fix and no
inherited flag, the same default file passed with 4.982 GB minimum available.

[Default with
Electron](../../performance-table.md#december-15-2026--batch-progress-on-macbook-neo) matched
the file with 3.780 GB available and a 1.898 GB process peak.

[Sustained
control](../../performance-table.md#december-15-2026--twenty-default-raws-on-macbook-neo) on
9d98569c plus instrumentation passed all 20 on CPU with 4.467 GB available. An earlier
CPU-only Sony fell to 1.089 GB during encode under system load. Automatic Sony passed then
Canon failed twice at 1.360 and 1.468 GB. A locked repeat with restricted debug metadata
failed at 1.419 GB. File-backed GPU rows passed once then fell to 1.415 GB. Socket trial fell
back to CPU on a network error, repeat reached 1.573 GB. Those attempts did not clear the
automatic queue. The locked V1-084 cancellation check still breached reserve at 1.354 GB
without a server exception.

[Canon GPU rows and CPU
strips](../../performance-table.md#december-15-2026--default-canon-colour-on-macbook-neo)
agreed perceptually. The full CPU queue remains a control only.

[Automatic CPU
strips](../../performance-table.md#december-15-2026--automatic-raw-strips-on-macbook-neo)
passed Sony then Canon and both independent Proofs, with 3.951 GB minimum available. Keep the
earlier CPU warning. Locked repeat at 31c316ae passed both files and Proofs with at least
4.295 GB available.

[Automatic 20-photo
queue](../../performance-table.md#december-15-2026--automatic-20-raw-queue-on-macbook-neo) on
cb866ea7 passed 20/20, including the Sony and Canon. Minimum available 4.381 GB in 1,739
samples. No repeat of the independent CPU warning in this run.

[Replay](../../performance-table.md#december-15-2026--sony-reserve-replay-on-macbook-neo)
found 1.108 GB peak app charge late in encoding against 1.097–1.111 GB in three passing
controls. Capture both system readings together and other process memory before attributing
the warning.

[Two standalone
workers](../../performance-table.md#december-15-2026--sony-without-correction-on-macbook-neo)
captured both readings on 9153805f with normal pressure throughout. Keep the independent
warning open for a desktop trace.

Coordinator on acfc156c.

[Desktop
trace](../../performance-table.md#december-15-2026--sony-desktop-memory-on-macbook-neo)
recorded both readings and partial outside footprints. Two default desktop checks held normal
pressure. The app and worker charges in the final 2.5 s of encoding closely matched the failed
control. No evidence yet explains the pressure change. Preserve all failures.

[Six experimental
deliveries](../../performance-table.md#december-15-2026--six-clean-grain-exports-on-macbook-neo)
held normal pressure in 902 samples. This different recipe cannot clear the warning.

[Default Sony on
b810dc4e](../../performance-table.md#december-15-2026--production-clean-grain-controls-on-macbook-neo)
held normal pressure in 155 readings, 4.810 GB minimum available and 2.360 GB minimum
secondary estimate. No pressure event to explain the earlier failure.

[Paired pressure
replay](../../performance-table.md#december-15-2026--paired-pressure-readings-on-macbook-neo)
confirmed a change of reading at warning during a separate open Grade failure, with the same
Mach count on both sides. The late default worker and app charges again matched the earlier
failure. Its cause remains unknown.
