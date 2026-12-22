## December 22 · GPU delivery copies

Tiled Export and Proof copy the finished tiles straight into the
delivery capture. Only visible previews need a separate display target
and canvas swap. On the 8 GB Neo, native Ultra HDR JPEG direct transfers
from 18 MP send three float32 channels in place of four. Preserve every
RGB bit, the 32-row acknowledgement, separate CPU copies and validation
before encoding. Resized transfers keep their existing layout and
[SDR admission wait](#december-22--memory-between-hdr-and-sdr).
See the [two Sony checks](../../technical/performance-table.md#december-22-2026--sony-delivery-memory-on-the-neo).

## December 22 · Memory between HDR and SDR

Steve approved up to two seconds of waiting for resized exports and
Proof when the native SDR source stream is short of host memory after
HDR has been received. Recheck the same preflight every 100 ms before
sending pixels. Continue the same GPU job as soon as room is confirmed.
End the wait on cancellation, retirement, Grade activity or an unknown
reading. Keep the original refusal and fallback if room cannot be
confirmed. This adds no GPU retry. Native-size jobs, a frame alone,
ordinary previews, pixel validation and delivery limits are unchanged.
See the [Sony replay](../../technical/performance-table.md#december-22-2026--resized-sony-sdr-memory-wait).

## December 22 · Resize order

Keep horizontal filtering before vertical for tall photos, including
the 8-bit Ultra HDR gain-map guide and Bloom masks. Pillow 13 can
reverse those passes, changing intermediate rounding. The whole-frame
CPU resize keeps the same order as the bounded paths. [Regression and
Proof checks](../../technical/briefs/v1-stabilization.md#december-22--v1-123-image-decoders).

## December 22 · Interface maintenance

Steve approved keeping the external browser Proof surround, caption and
14 px system text unchanged. The page loads those values from the local
shared palette. The read-only link, expiry and served bytes are unchanged.

Quick export updates the saved-grade and HDR compatibility warning for the selected preset. Escape releases the dialog. Format help follows the active format and JPEG XL High fidelity explains the fixed precision. File generation and validation are unchanged.

## December 21 — Paired GPU transfer lifetime

For shared memory output, the delivery owner reads each completed RGBA
mapping directly, copies out its independent RGB picture, then closes
the transfer before validating that picture. Keep the other transfer
until its turn. Cancelled and failed jobs release remaining mappings.
This removes a second attachment and avoids holding both full transfers
through the second copy. Keep both validated pictures for the existing
pair cache, CPU recovery rules, file-backed jobs, pixel checks, exact
Proof and budgets. [Native and resized results](../../technical/performance-table.md#v1-118--native-sony-transfer-ownership)
still include a low at the end of the native GPU upload.

## December 21 — Native Ultra HDR JPEG transfers on small unified memory

On an 8 GB unified-memory host a 24 MP whole upload pushed the app to
5.431 GB at Proof. For native Ultra HDR JPEG at or above 18 million
output pixels, replace whole uploads with the existing acknowledged
HTTP rows. Only borrow a same-process immutable file-backed Grade source
without RAW development or a separate SDR image. From 256 MiB release
the creative GPU resources before finishing, as for resize. Pay for a
fresh SDR upload. The [Neo comparison](../../technical/performance-table.md#december-21-2026--native-jpeg-and-visible-proof-on-the-neo)
preserved both exports and independent full-size Proof bytes. Keep the
previous failures under V1-118. No new allowance, renderer switch,
streamed size increase or change for larger machines.

## December 21 — Default RAW source scratch

The low-memory unified [batch remap](memory-and-caches.md#december-21--batch-lensfun-overlap)
writes directly to the source file already needed for delivery.
Keep the exact Lensfun strips and the separate output needed for
serial retry. No changes to the renderer decision, Proof, ceiling
or publication. Preserve the warning in V1-083.

## December 21 — Bounded native unpack for resize

Resized GPU export and Proof unpack the native creative capture into
one strip of float32 RGBA when that strip and the half-float capture
together cost less than a full float32 image. Apply horizontal Lanczos
to those rows before reusing the strip. Every native sample still
contributes to the global clamp range. Finish the vertical pass only
after all rows. Keep both native uploads, acknowledged output strips,
peak checks and the existing conservative reservations. The Mac
delivery benchmarks omit debugger copies of hidden worker traffic.
[Neo pressure and identity checks](../../technical/performance-table.md#december-21-2026--resized-sony-memory-and-recording-on-the-neo).

## December 17, 2026 ? CPU and GPU precision in v1

Steve accepts the measured Canon CPU/GPU difference for v1. Keep the
current rendering precision, CPU fallback and Ultra HDR JPEG presets.
Before encoding, every pixel was within the colour limits. Matching
the GPU's two half-precision storage steps in a CPU experiment reduced
mean absolute RGB differences by 97.9% in both renditions. The decoded
JPEG pair still exceeded the colour limits. Record that result as an
accepted exception for this comparison, never as a numerical pass.
Independent GPU repeats, Proof/export agreement, safety checks and
all other colour limits still apply. [V1-015 evidence](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#v1-015--windows-production-transfers).

## December 16 — Overwrite approval follows file contents

[V1-094](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#v1-021-and-v1-094--windows-file-protection).
A different file identity requires a fresh approval on both Windows
volumes. An in-place edit can retain the size, file ID and modification
time. On exFAT the old approval allowed publication over changed bytes
twice in four controlled attempts. Steve approved checking contents.
Stream a SHA-256 fingerprint of an existing target at the prompt, again
on approval and immediately before replacement. Ask again if it differs.
Stop on a read failure. Windows blocks writers during each read. The last
check and replacement remain separate operations. Unused names retain
exclusive publication and batch collision rules are unchanged.

## December 16 — Windows gain-map transfers

Steve approved smaller transfers for large Windows AVIF gain-map and
Ultra HDR JPEG exports and Proofs. At 18 million output pixels, a single
uncompressed RGBA float lane is 288 MB. For native Windows outputs at
or above that size that would otherwise upload a whole lane, the local
candidate uses acknowledged HTTP requests of up to 32 rows and the same shared RGBA
destination. Count the output after geometry and framing. Keep resized
and already streamed jobs on their existing paths. The two renderers,
eligibility, priority, retry, rejection and file validation rules remain
unchanged. The threshold comes from the 3464 × 5202 Canon workload.
The socket version twice failed to connect during SDR transfer. The
HTTP version is awaiting repeat and fault tests. Keep the mixed-renderer
JPEG colour failure open. [Verification](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#v1-015--windows-production-transfers).

## December 16 — Retiring Windows GPU requests

V1-096. A completed delivery must never become available again during
cleanup. Windows can keep a request file open while its directory is
being emptied. Withdraw the request before removing the claim and
cancellation markers. If removal is blocked, keep the markers and
let the existing sweep clean up later. A cancelled request must not
keep the GPU busy. This leaves live preemption and retry rules intact.
[Reproduction and checks](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#v1-096--retired-windows-delivery).

## December 16 — Windows GPU delivery reply

After a GPU job finishes, Windows can briefly deny access to its
published reply. On a permission error reading that file, wait one
30 ms polling interval, check cancellation and read the same reply
once more. A persistent error still reaches the normal failure path.
Keep the whole-job CPU fallback for invalid pixels and the rejection
reason for both lanes. Do not resubmit that GPU job. An independent
delivery gets its own attempt under the existing rules.
[Windows evidence](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#december-16--windows-delivery-reply).

## December 15 — Approved v1 Clean Grain delivery

Steve approved tiled GPU Clean Grain and conditional highlight
prediction on the 8 GB Neo. Use the normal delivery queue for original
size RAW export, batch and matching full-size Proof with stock Clean
Grain, 203-nit white, guaranteed Q100 16-bit integer HDR JPEG XL,
through the measured 50,089,440 pixels. Require compatible CPU strips
on both renditions, identity geometry, no deferred finishing, watermark,
authored base, local edits or repairs. Manual CPU and the approved
default-grade RAW strip policy keep their existing routes.

Report GPU Clean Grain and CPU finishing and encoding separately.
Credit returned sections by area. Keep the CPU tile reports on recovery
and 100% for publication. One attempt, with one requeue only for existing
temporary scheduling reasons. Reject missing, invalid or partial returns.

Check bright candidates in the finished HDR mapping before writing
the SDR Proof endpoint. Only a witnessed overshoot justifies calculating
the full 16-bit PQ rounding map in bands. Only a confirmed overshoot
can replace the discarded first pass. A miss uses the standard codec loop.
Always decode the actual delivery, keep every correction margin and
validate the written file before publication. The full-frame GPU trial
remains disabled. [Verification](../../technical/performance-table.md#december-15-2026--integrated-clean-grain-on-macbook-neo).

## December 15 — Sampling before JPEG XL correction

V1-081, [Neo diagnostic only](../../technical/performance-table.md#december-15-2026--sampling-clean-grain-highlights-on-macbook-neo).
Evenly spaced rows missed the Sony overshoot. The brightest channel
in each span of 256 finished pixels provides a cheap candidate for
the actual Q100 16-bit PQ round trip. A hit justifies computing the
whole map. A miss cannot exclude an overshoot, so keep the ordinary
encode, decode and correction loop. Always decode the actual final
file and validate it again before publication. No new renderer policy,
codec behaviour or release approval.

[Two passes through Sony, Canon and Olympus](../../technical/performance-table.md#december-15-2026--six-clean-grain-exports-on-macbook-neo)
delivered six exact files in one queue. All matched their ordinary GPU
controls. The Sony matched a new independent full-size Proof. The
diagnostic reports GPU reconstruction and CPU finishing separately.
That diagnostic left the app reporting CPU. The [production repeat](../../technical/performance-table.md#december-15-2026--six-production-clean-grain-exports-on-macbook-neo)
verified the actual broker, renderer reports, admission, all six files
and progress under ordinary macOS and T3 activity.

## December 15 — Late uploads after batch cancellation

V1-084. Treat a shared pixel upload as expired when its owner retires
before the return is acknowledged. The worker may already have released
the mapping before the broker notices cancellation. Preserve errors for
missing memory on a live job. No change to rendered pixels, admission,
fallback, GPU retries or publication.

## December 15 — Default RAW batch on the 8 GB Neo

[Twenty distinct default RAWs](../../technical/performance-table.md#december-15-2026--twenty-default-raws-on-macbook-neo)
delivered at original size with CPU selected for the test. The previous
automatic route repeatedly hit the system reserve on the second photo. Keep
the original 50 MP Clean Grain control separate. Independent full-size
Canon CPU Proof matched the delivered file exactly. The [whole-image
colour comparison](../../technical/performance-table.md#december-15-2026--default-canon-colour-on-macbook-neo)
passed against the experimental GPU row transfer.

Steve approved bounded CPU strips on December 15 for default camera RAW
batch exports and matching full-size Proof on the 8 GB MacBook Neo.
Use the source's starting adjustments, automatic RAW defaults, 203-nit
reference white, original dimensions, HDR JPEG XL, Q100, integer 16-bit
and guaranteed peak. Exclude sharpening, watermarking, framing, authored
SDR, local edits, repairs and Denoise. Leave standalone export, reduced
Proof, other recipes and other machines on their existing routes. Keep
manual CPU selection authoritative and report automatic selection before
any GPU attempt. Keep the choice separate in the shared delivery cache.
[Independent Neo checks](../../technical/performance-table.md#december-15-2026--automatic-raw-strips-on-macbook-neo)
cover the Sony and Canon. The [automatic queue](../../technical/performance-table.md#december-15-2026--automatic-20-raw-queue-on-macbook-neo)
delivered all 20 files with identical bytes to the original CPU control.
Steve confirmed this narrow choice for v1 after the 20-photo check.
Keep broader hardware and recipe selection for after v1. The earlier CPU
memory warning remains open.

## December 15 — Cold Clean Grain batch experiment

The [Neo diagnostic](../../technical/performance-table.md#december-15-2026--live-sony-batch-trial-on-macbook-neo)
now carries the actual worker's file-backed source and noise measurement
through GPU reconstruction to ordinary CPU finishing. Full-size Proof
matched both the finished HDR frame and the file. Cancellation prevented
publication. The first deliberate rejection breached the host reserve.
The unlocked repeat delivered the CPU reference after one rejected return.
The [combined experiment](../../technical/performance-table.md#december-15-2026--combined-clean-grain-trial-on-macbook-neo)
matched both full brightness maps and the GPU Proof file on this Sony.
The first map is predicted from the exact lossless integer samples.
The corrected file still undergoes real decoding and validation. On the
[default Sony](../../technical/performance-table.md#december-15-2026--sony-without-correction-on-macbook-neo),
prediction alone cost 5.22 s and found nothing to correct. Keep both trials
outside production. Require quiet timing, accurate app route reporting,
further sources and sustained reserve before considering integration.

## December 15 — Batch progress

Steve approved V1-082. The [full-size check](../../technical/performance-table.md#december-15-2026--batch-progress-on-macbook-neo)
counts completed Clean Grain tiles or rows in batch, including Grain shared
by HDR and SDR. Keep time estimates for stages without counters. Use
measured stage weights for guaranteed Q100 16-bit HDR JPEG XL with Clean
Grain. Treat the estimate as approximate, especially if the encoder needs
a different number of corrections. Count each published version once.
Only all requested files delivered can earn 100%, including in Library
Activity. Skip, failure and cancellation retain their own results and
clear the remaining estimate when the queue stops. No change to single
export, rendering, validation or publication.

## December 15 — Sony delivery diagnostics

V1-081 remains open. The [default Sony](../../technical/performance-table.md#december-15-2026--default-sony-batch-and-proof-on-macbook-neo)
met the time goal for one file. V1-083 tracks intermittent low system
reserve during the worker encode and in a separate in-memory Proof control.
Retain the app’s file-backed Grade source. Two test deliveries from
[GPU Clean Grain](../../technical/performance-table.md#december-15-2026--sony-native-gpu-readback-on-macbook-neo)
matched each other after correction. Real batch handoff and Proof parity
are still open. A separate [lossless rounding experiment](../../technical/performance-table.md#december-15-2026--sony-jpeg-xl-rounding-trial-on-macbook-neo)
reproduced the CPU file exactly but adds a prediction pass. Keep both
experiments outside production and retain the actual decoded peak check.

## December 14 — Grouped JPEG XL ceiling verification

V1-081. Steve approved grouping the short integer JPEG XL decode spans
before applying the same PQ, colour and peak calculations. Copy callback
data before it expires. Keep at most 65,536 RGB samples and 256 spans
in each conversion group and write each span back at its own coordinates.
Preserve 10, 12 and 16 bit sample scaling, the decoded correction map,
the strict peak guarantee, all retries and validation. Float JPEG XL
and the separate high fidelity checker are unchanged.

## December 14 — Normal RAW export and batch pace

Steve’s v1 stabilisation target is about one minute per normal RAW,
including 50 MP at original size on the 8 GB MacBook Neo. For one output
per input, use about 20 minutes for 20 photos as the planning equivalent.
Time the actual queue from submission through the last validated file.
Include RAW development, edits, encoding, retries, validation and publication.
Report the first file, per-photo pace and whole batch. Verify all 20
outputs and account for failures and skipped photos separately.

Keep the existing original-size 50 MP Clean Grain and 16-bit JPEG XL HDR
case. Separate a normal default grade from this recipe and report each
format and number of output versions. Preserve all colour, pixel, peak,
Proof, fallback and memory checks. A smaller output, different codec or
less noise removal cannot qualify the same case. Track [V1-081](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#december-14--v1-081-normal-raw-export-time).

## December 14 — Build Proof during highlight measurement

Steve approved keeping one click queued while the current highlight
reading finishes. Show the wait, include the final reading and let a
display refresh restart measurement for the same edit. Cancel on a real
edit, a different photo, changed delivery settings or turning Proof off.
Explain a failed or parked measurement and allow retry. The previous file
stays stale until a successful build. Encoding and colour are unchanged.

## December 14 — Full-size dark RAW delivery on the Neo

With the prepared Clean Grain renderer, independent default CPU exports
and full-size Proof matched exactly before encoding and in the delivered
files on IMG_0790 (Maximum Fidelity AVIF), DSC08360 and IMG_0114 (Q100
Ultra HDR). Sony used bounded CPU under the existing admission check.
No GPU job was submitted. All ceilings held. The compressed HDR files
exceeded the advisory own-source targets, as did Sony’s SDR tail.
[Measurements and settings](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#v1-016--full-size-clean-grain-on-dark-raws).
Keep the experimental GPU route excluded. V1-043 restricts the Clean Grain
and extended streamed GPU delivery overrides to explicit test mode.
Normal launches retain the existing bounded streaming rules and CPU
admission. The experimental worker limit uses the same test condition.

## December 14 — Resized GPU delivery on the Neo

V1-011. The first request for a full 42 MP source could fail the host
reserve before rendering. Sharing Grade’s existing immutable mapping
fixed the initial export. A subsequent Proof could still fail on its
second rendition after browser uploads accumulated. For these local,
resized jobs, reuse the existing authenticated strip connection with one
acknowledgement per band. Both lanes still arrive as RGBA in the ordinary
job buffers and pass the same checks before encoding. No change to the
grade, compression, renderer policy, pre-encode or decoded ceiling.

The saved Sony and curves tests delivered identical bytes across the two
transports on the Neo. Full-size Proof matched export on both renderers.
Review the cost of the extra waits under V1-033. See [delivery checks](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#v1-011--large-raw-delivery).

## December 13 — Saved Clean Grain colour repair

Steve chose prepared Clean Grain for v1 in V1-004. Both renditions
use it for Proof and Export on CPU and eligible GPU routes. The saved
Stronger mottle removal value is inactive. Existing Clean Grain edits
can therefore export differently from the earlier split renderer.
The December 14 V1-009 blend preserves weighted brightness during colour
repair, including partial Color Splotches. Recheck the corrected picture
when comparing exports with the initial trial.
The shared noise estimate and fixed wide Feather and Bloom
guides remain in force. GPU calibration uses the actual resident texture
dimensions, including widths above 8192 where supported. Device limits,
renderer eligibility, fallback rules and HDR ceilings are unchanged.
Steve [approved the shared measurement](denoise.md#december-13--stronger-mottle-removal-on-the-v1-branch)
and the split reference pictures on December 13. Keep those as historical comparisons.

**Standalone SDR verification (V1-018).** Compare the finished display-linear
pixels with the file’s decoded SDR rendition when available. The scene used
for HDR viewing scales file white to 0.18 and gave misleading JPEG loss
figures. This correction affects test reports only. Renderer comparisons,
codec requirements and all ceiling checks are unchanged.

## December 13 — Deep Clean delivery after geometry edits

Deep Clean reads the original Bayer dimensions. The creative grade,
finishing memory estimate, Proof size limit and output dimensions use the
photo after Perspective and Crop. GPU delivery checks the corrected size
against the backend before drawing. Both CPU and GPU apply geometry once,
after developing the RAW and before grading. Native and 1,200 px Proof
matched their corresponding Ultra HDR exports byte for byte in the Mac
checks.

## December 12 — Clean Grain calibration and guides

Clean Grain now uses the same native noise estimate in Grade, Proof
and Export. For wide HSL Feather and Bloom, CPU delivery prepares the
same fixed-strength guide as Grade before replacing the original source
with the filtered image. At the reference settings the actual cleaned
frame already supplies this guide. A different recipe can add a native
pass to cold CPU delivery. In either case the picture itself uses the
authored settings. See [Denoise](denoise.md#december-12--stable-clean-grain-detail).

The opt-in GPU route retains the native source transfer fix below.
This change does not enable GPU Clean Grain by default, change JPEG
encoding or relax the HDR ceiling. Proof must still match the delivered
bytes on the same renderer. [Measurement details](../../technical/performance-table.md#december-12-2026--stable-clean-grain-detail-macbook-neo).

## December 12 — Clean Grain guide inputs

A GPU delivery worker building a reduced guide can read the native
half-float source it already has for this rendition. The source must
still be resident and match the job, lane, geometry, identity, epoch,
working space and native dimensions. A miss uses the existing strip
requests. This removes a redundant transfer that failed in a wide
Feather export on IMG_0114. It keeps the same filter, permits, CPU
fallback and HDR ceiling.

## December 11 — Deep Clean in Export and Proof

Deep Clean renders from native signed Bayer on the existing delivery GPU
worker. It blends the saved Grade terms before the creative look and uses
one resolved scene for both renditions. A failed GPU attempt uses the
bounded CPU version of the same recipe rather than silently delivering an
undenoised image. Smaller Proof uses delivery's finishing resize and keeps
its finished endpoints for reconstruction instead of developing the RAW
again. Existing exact pre-encode targets and the encoded allowance apply
without change. The [Denoise module](denoise.md) owns eligibility and the new
perceptual gates. [MacBook Neo measurements](../../technical/performance-table.md#december-11-2026--deep-clean-delivery-on-the-macbook-neo)

Native Deep Clean sends only the encoder's original RGB float32 channels
from the GPU worker. Alpha is not part of the finished picture. The
file-backed receiver still validates each band and its exact HDR ceiling.
The CPU fallback reuses each Bayer search result for adjacent scene tiles
from job-owned scratch. Neither change carries unchecked pixels forward
to a separate export. [Speed follow-up](../../technical/performance-table.md#december-11-2026--deep-clean-delivery-speed-follow-up)

## December 10 — GPU Stronger fringe repair

The delivery renderer loads the guarded Clean Grain shader before use, as
Grade and Photo Library do. On the MacBook Neo the native-size Ultra HDR
delivery fixture ran separate GPU jobs for Export and full-size Proof with
Stronger fringe repair enabled and no CPU fallback. Proof matched Export
through the encoder inputs and file bytes on each route. Against the CPU
reference, finished SDR measured ΔE2000 0.0171 mean / 0.0562 p99 and HDR
measured ΔE ITP 0.0241 / 0.0609. No finished sample exceeded 1000 nits and
both decodes peaked at 998.44 nits. This small fixture verifies the route,
not the existing approval limits for GPU Clean Grain delivery on large RAWs.

## December 6 — Shared Clean Grain fit trial

Sharing the CPU fit between Grade, Export and Proof did not qualify GPU
Clean Grain. The 18 MP IMG_0790 GPU Export and independent full-size GPU
Proof were byte-identical, but CPU vs GPU HDR already exceeded the tail
limit before encoding. Maximum Fidelity AVIF decoded at 1.278 mean /
20.943 p99.9 Delta E ITP (limits <1 / ≤3), with the 1000-nit target active.
The encoder made the remaining difference larger. Both pre-encode peaks
met the target, and the final files passed the unchanged ceiling checks.

The Q100 Ultra HDR JPEG pairs also exceeded the decoded limits. Sony
DSC08360 HDR measured 0.979 / 5.047 and Canon IMG_0114 HDR 1.158 / 5.834.
Their SDR tails were 3.666 and 3.067 Delta E 2000, respectively. GPU
Export and Proof matched bytes on both photos. All seven Clean Grain
smoke cases, their watermarked identities and authored-SDR Grade vs
delivery passed their existing guards. Keep the separate estimates,
encoding settings and GPU eligibility. The approved CPU render is unchanged.

## December 6 — CPU delivery uses its own Denoise measurement

Steve approved keeping the cold CPU Export result for both Export and
full-size Proof, even when an older warmed Export would have rendered
differently. Both CPU jobs measure the same source with the same estimator,
regardless of Grade activity. GPU delivery no longer picks up a CPU estimate
from a previous delivery or a Grade fallback. Encoding and all agreement
and ceiling checks are unchanged.

Windows PC, 6.0 GB, 2560 × 1440: two independent full-size Clean Grain
AVIF Export/Proof pairs on 18 MP IMG_0790 matched the original cold CPU
Export hash. In the cold pair both jobs measured independently. In the
warm pair Grade published the different GPU model before Export started.
Sony DSC08360 (CPU) and Canon IMG_0114 (GPU) each matched two independent
exports and Proof in all three pairs. The first Sony GPU Proof correctly
rejected invalid GPU pixels on this PC and its CPU fallback stayed within
the existing perceptual limits. The Clean Grain smoke passed all seven
finished CPU/GPU comparisons, 14 watermarked byte-identity checks, and
the authored-SDR Proof check.

This does not qualify opt-in GPU Clean Grain for delivery. A fresh GPU
Proof matched the independent GPU Export byte for byte. When Proof
followed Export in the same session, it fell back at the unchanged
app memory limit. Against CPU delivery, decoded GPU HDR measured
1.620 mean / 22.528 p99.9
Delta E ITP (limits <1 / <=3). Decoded SDR passed at 0.088 / 1.166
Delta E 2000. A measurement-only swap in the earlier CPU replay had
already exceeded the HDR gate at 1.374 / 19.815. Keep GPU Clean Grain
opt-in. This records the separate-estimator baseline.
See [Denoise](denoise.md#december-6--separate-cpu-and-gpu-delivery-measurements)
for the sampling diagnosis.

## December 6 — Why a nearly identical render can change HDR AVIF

A paired CPU replay found that lossy AV1 compression of the gain map, not
changing ISO gain metadata, amplifies a few one-code changes to the inputs.
The SDR primary stayed byte-identical. Two reduced real-photo replays
reproduced the sensitivity. Lossless gain maps contained it in these pairs,
but changed the delivered HDR picture and increased the file size. No
encoding default or guard changed.

**Steve's decision, December 6:** keep the Web Default AVIF gain map (Q85,
half resolution). He compared native-size Sony DSC04375 and Canon IMG_0114
crops of Web Default AVIF, Ultra HDR JPEG, a full-resolution Q95 map, and a
Q100 base with a full Q100 map on his HDR display and could not see a
difference. The user guide notes that compressed gain maps can very slightly
change HDR highlights, which is typically imperceptible.
[Stage measurements](../../technical/audits/2026-12-05-pc-phase6-triage.md#december-6-where-avif-amplifies-clean-grain-rounding)

### Testing AVIF agreement

**Steve's decision, December 6:** “For tests comparing AVIF exports, just use
full quality and make sure that matches the expected output.” Use Maximum
Fidelity for route and repeatability comparisons: a Q100 12-bit 4:4:4
primary, a full-resolution Q100 4:4:4 gain map and no dithering. This is a
test setting, not a new export default. Keep the finished-render checks and
require decoded route agreement where the pair measures the same picture
(HDR mean ΔE ITP < 1, p99.9 ≤ 3.0). Exact byte agreements stay exact. The
HDR ceiling stays exact before encoding, with at most 1% after encoding.
Check shipping Web Default separately for successful encoding, metadata,
decode and ceiling. Report its fidelity to its own input without making
two lossy encodes an agreement gate.

## December 5 — GPU delivery spool recovery check

The Windows spool-deletion simulation restores the heartbeat before the lost
job resumes, verifies the uncached CPU fallback, and then completes a new
simulated GPU job with exact pixels in both lanes. Broker behavior is unchanged.

## December 5, 2026 — Test qualification after GPU result rejection

Steve's decision in AGENTS.md (092253f7) permits a pass with a note on
an explicitly opted-in Windows PC when a delivery safety check rejects
the GPU output and the CPU file passes the same checks. The note says
what was rejected and counts the bad values. Existing agreement, exact
finished HDR ceiling, post-encoding allowance and Proof identity remain
in force. Mac and unconfigured machines remain strict, and a timeout or
GPU compile/validation error is not a numerical-result rejection. No
production routing or output changed.
[Phase 6 triage](../../technical/audits/2026-12-05-pc-phase6-triage.md)

## December 5 — One Delivered Proof viewer

Proof's default **Auto** and **Force SDR** modes show the same temporary
encoded artifact. The browser's standard dynamic-range limit applies only
to that image in Force SDR. This changes neither the encoded delivery nor
the selected HDR ceiling. HDR-enabled Windows validation compared the
gain-map AVIF and Ultra HDR JPEG against their isolated SDR primaries and
found a maximum difference of one on-screen 8-bit code step. Auto visibly
used the gain map in both cases.

The normal view does not request an alternate reconstruction. **Simulate
a display** remains available as an explicit diagnostic and requests only
the selected target. If Chromium cannot show an artifact natively,
reconstruction remains an available fallback. A direct HDR JPEG XL file
has no embedded SDR base to preview.

Refresh waits for pending grade edits to be saved before building. An
unchanged Proof can be hidden and shown again without encoding. If the
browser cannot decode the artifact, Auto uses its own display reference,
not the optional simulation target. If the reference cannot be shown
either, Proof identifies the authored HDR preview and leaves the encoded
file available to open externally.

**Steve, December 5, 2026.** Impossible finished GPU values go straight
to CPU for the whole delivery. Do not try the GPU again or patch individual
pixels. This applies to either finished lane, including streamed strips,
and to an impossible SDR Peak Fit measurement before it can darken the
whole view. The rejection is recorded in the backend log. An active HDR
target is checked in BT.2020 at the project's reference white with zero
pre-encode allowance. Valid buffers keep their bytes. Existing post-encode
ceiling checks, temporary-preemption handling, and app limits are unchanged.

The Windows GPU qualification remains open. Earlier Sony and Canon jobs
with the same post-lens pixels disagreed in the finished HDR floats and
one Canon AVIF repeat also failed the SDR perceptual requirement. The
out-of-range rejection contains these failure signatures. It does not
establish why the GPU produced them, and cannot detect all in-range
corruption. There is no evidence that single-view Proof changed the
encoded picture.

The optional `open-export-baseline.js --check-delivery-agreement` test
compares two independent exports and a full-size Proof, with identical
encoding controls and descriptive metadata off. It records the source,
finished float and codec-input hashes and the final file hashes by request,
and checks exact finished HDR when a target is active. It reports byte
identity separately from perceptual agreement and decodes non-identical
files to measure the difference. It does not replay an export or modify
the production renderer. The
[Windows boundary results](../../technical/performance-table.md#december-5-2026--one-delivered-proof-viewer-windows-pc)
did not establish reliability on this PC.

**December 18, Steve's v1 decision.** Use the available RTX 4070 Ti for
the Windows delivery checks. A replacement GPU is no longer a prerequisite
for v1. Keep exact identity, colour, memory and fallback rules unchanged.
[Independent Sony and Canon runs](../../technical/performance-table.md#december-18-2026--windows-delivery-and-library-rechecks)
passed on this card. Low VRAM use does not guarantee reliable pixels.
The Library and batch checks still triggered GPU safety rejections.
Keep the earlier undetected Sony mismatch as a residual risk and use
Force CPU for export, Proof and stored Library previews when bypassing
this GPU is necessary. A separate card remains useful after v1.

December 6: three fresh Edge Colour RAW sessions matched independent GPU
Proof and Export at the source, finished HDR/SDR, JPEG staging and final
file boundaries for Sony and Canon. None triggered a delivery safety
rejection. This does not reproduce or explain the earlier Sony mismatch,
and does not qualify a known-good Windows GPU. No renderer, encoder or
safety check changed.

A separate replay deliberately triggered Library-only CPU recovery. Sony
GPU-to-GPU delivery mismatched again despite identical full source and
finished SDR hashes. HDR float hashes diverged before encoding. The JPEG
SDR base and gain metadata were identical, but HDR gain values differed
and changed between replays in the same small regions. There was no typed
delivery rejection. This is evidence of nondeterminism in the HDR GPU
render/readback path, not proof of its hardware or software cause. The
Grade plane-transfer memory change didn't fix or mask this failure.

## December 5 — Highlight-only retry remains a trial

The archived MacBook Neo trial (`6ec4e0e5`) combined shared Denoise with
the experimental highlight-only peak correction. Across six noisy RAWs
and both AVIF and Ultra HDR JPEG, all 12 files met their targets. Six files
needed the first corrective encode and none needed the old block-correction
fallback. The portrait AVIF did not retry (267.3 nits, about 180 s). This
compares different Denoise and correction setups, not an isolated exporter
speedup. It does not establish that the fallback is unnecessary on other
photos. Neither the trial retry nor the faster Mac AVIF ceiling checker
is enabled on the integration branch.

## December 4: Strict target when Guarantee HDR peak is on

On the narrow Global HSL delivery test, the stock Canon JPEG decoded to
983.793 nits. The pointwise HSL grade decoded to 1000.174 nits even though
the finished pixels did not exceed 1000 nits. That was JPEG rounding, not
an HSL render or Proof mismatch. With **Guarantee HDR peak** on, all HDR
formats now use the existing local correction for any decoded overshoot
and must meet the selected ceiling. When it is off, normal Highlight
Compression keeps the 1% encoding allowance. The 10,000-nit codec check
with Highlight Compression bypassed and the exact finished-pixel rule
are unchanged. CPU and GPU delivery use the same rule for Proof and Export.
The corrected narrow case peaked at 996.585 nits and both routes retained
byte-for-byte Proof and Export identity.

## December 4, 2026 — Bounded opt-in Clean Grain gain-map delivery

On the minimum unified-memory Mac, the existing opt-in GPU Clean Grain
trial uses bounded JPEG row transfers for eligible native Ultra HDR up
to 18.02 MP. This keeps Export and an immediate full-size Proof from
overlapping native shared transport arrays. Normal Clean Grain delivery
defaults, CPU fallback and the app and HDR limits are unchanged.
Streamed GPU delivery checks fresh whole-app memory when it reserves space.
It uses a smaller GPU budget if the render still fits after that check.
A temporary refusal keeps a matching Proof and Export on the same renderer,
but a later independent export checks available memory again. That includes
temporary room taken by Grade's GPU textures. Reopening a full-size Proof
rebuilds it when a newer matching delivery used a different renderer or
fallback, and replaying a cached artifact never restores an obsolete decision.

## December 3 — Bounded Ultra HDR JPEG on minimum unified memory

With Denoise off, native-size Ultra HDR JPEG Export and Proof on the
8 GiB unified-memory profile now hand finished GPU pixels to the encoder
in bounded row bands, up to the verified 18.02 MP source size. The GPU
keeps the half-float capture and reuses a shared source between lanes.
Python validates each band, writes finished RGB to a job-owned file and
lends that file to the encoder without a second spill. Admission counts
the full HTTP payload because Electron can retain it beyond a band's
acknowledgement. This applies with no geometry transform, resize, output
sharpening, frame or watermark.
The Clean Grain routes, Grade caches, output settings, CPU fallback and
memory budgets are unchanged.

[MacBook Neo measurements](../../technical/performance-table.md#december-3-2026--bounded-neutral-gpu-export-and-proof-macbook-neo)

## December 1 — Protecting output filenames

A single export without overwrite permission cannot replace a file that
appears while the image is encoding. Batch exports claim the next numbered
name on a collision, without re-encoding. macOS and Linux prefer native
no-replace rename, then hard links. On volumes that support neither, such as
macOS exFAT, the exporter reserves a new name and copies the checked file into
it. The name can be visible during that final copy. For an explicit overwrite,
the exporter checks the approved file identity before rendering and again
before publication.

## November 27 — GPU delivery stalls and finishing admission

The isolated delivery worker has a 60-second inactivity watchdog, not a total-duration deadline. Completed stages, permit responses and incoming response bytes count as progress, but renderer-liveness polls do not. Queued jobs have no render deadline. On a stall the worker is reloaded, job resources are released and delivery takes the existing one-attempt CPU fallback with a diagnostic reason (`6424423d`).

GPU admission sizes resize and sharpening from the photo output and charges the live canvas separately for composition and padded readback. Existing budgets, minimum creative room and the 32 MiB safety allowance stay the same (`46b52d62`). The locked Windows framing run passed on GPU and CPU across six formats, including Proof, HDR ceiling and Library checks. See the [completed export and TIFF brief](../../technical/archive/briefs/export-approved-followups-2026-11-27.md).

## November 26 - Repeated delivery cleanup

The hidden delivery renderer now acknowledges collection of dead JavaScript
pixel buffers at the end of each job, before polling for the next job. Its
former 250 ms idle timer was cancelled when another job started, so consecutive
jobs could skip collection. GPU textures still reset at the existing job
boundary. No shader, delivery tolerance, memory ceiling or CPU-strip policy
changed. The PC already passed repeated delivery before this change; the Mac's
low-free-memory refusal still needs confirmation on that machine.

## November 26 — Resized GPU delivery admission

Resized exports and full-size Proof count the native source and resize scratch,
but size the delivered HDR and SDR buffers at the requested output dimensions.
The expanded CPU strip path had applied the native-delivery estimate to resized
output too, routing a 42 MP Sony resized to 4000 px to CPU before a GPU attempt.
Resized GPU delivery uses the existing bounded row transfer, and the vertical
resize output is allocated after the horizontal pass releases the native input.
For large sources, each lane releases its native proxy and grading work before
starting the resize. The second lane uploads the source again so the native
grading and finishing textures do not need to stay resident together.
The app memory ceiling, GPU budget and native-delivery fallback are unchanged.

## November 26 — Grade-to-Export GPU handoff

Opening Export already cancels Grade's pending preview and Denoise work.
The Grade preview recovery timer now stays idle in Export rather than restarting
a stale Grade render and interrupting GPU delivery. Returning to Grade restores
normal preview recovery and its foreground GPU priority. The Global HSL and
local hue-mask delivery checks use the actual Export tab and both pass twice.

December 1 follow-up. Switching to Export immediately drops Grade's priority
claim, even while an earlier Grade edit is unwinding. Export still counts the
GPU memory Grade holds. Returning to Grade restores its priority. The rendered
picture, delivery tolerances and memory ceiling are unchanged.

## November 23 — Faster CPU Clean Grain AVIF export, real progress, quiet trims

Steve's November 22 Windows batch export (one Canon CR3 cropped to
4182 × 6273, AVIF Gain Map, 1920 px long edge, frame, the Santorini recipe in
`codebase/tests/fixtures/export-speed/`) took 175 s with the bar at 0% until
done. Re-measured and fixed on the MacBook Neo with the same recipe on the
Sony `_DSC7970.ARW` (Profile A) and Clean Grain Small at native size
(Profile B, the bounded strip path). Every exported file stayed
byte-identical to the app before the change.

- **Stage timing.** Each export logs one `export_timing` record: exclusive
  time per lane and stage, the exporter's `timings_ms` and the unattributed
  rest (0.1–0.5%). [Logging](../../technical/logging.md#export-stage-timing)
- **Speed.** Film Grain renders on up to six CPU workers into one frame; the
  SDR lane reuses the HDR lane's geometry and brush mask when both share
  Clean Grain; the halation map is built only when shown; Detail and
  halation blurs and Y4M bands use all cores. Profile A 148–157 s →
  100–106 s; Profile B 30–34 s → 27–28.5 s.
  [Measurements](../../technical/performance-table.md#november-22-2026--macbook-neo-cpu-avif-export-with-clean-grain)
- **Progress.** The bar follows the export's own stages (Developing RAW,
  Denoising, Rendering HDR, Rendering SDR, Encoding, Finishing), weighted by
  measured stage costs, never goes back and shows the time left. The batch
  meter, per-photo meter, status bar, Library Activity and single-photo
  export all use it.
- **Memory trims.** After a cache trim frees nothing, the desktop stops
  repeating trims and renderer collections until caches or Grade grow, the
  OS pressure level changes or pressure rises; Grade skips a Grain reclaim
  that found nothing until it holds more. Trims with no OS pressure are
  logged as `budget_pressure`.
- **Wording.** A Clean Grain CPU export now says "Exported on the CPU.
  Graphics-card export for Clean Grain is still being tested." The log
  keeps `cpu_delivery_policy`.

**Export-memory Step 0A (built).** The batch default is one
photo worker below 16 GiB or when RAM is unknown, and three from 16 GiB.
`HDR_FINISHER_BATCH_PARALLEL` still overrides it. Film Grain budgets the
smaller of two float32 frames and 192 MiB for parallel scratch, with at
least one chunk. JPEG XL releases shared masks before encoding. The progress
bar follows the actual HDR and SDR renditions and the JPEG XL encoding stage.

**Export-memory Step 1 (built).** CPU Tone and Color, Global HSL,
vignette and output sharpen process rows without changing pixels. Film Grain
feeds Film Stock in the original stock-sized batches rather than keeping a
whole-image density map. Both Sony AVIF profiles match their golden hashes.
At Step 1, Profile A's peak was still above the worker target. Steps 2–5
added source spilling and verified the recipe with Grade open.
[Step 1 measurements](../../technical/performance-table.md#november-23-2026--macbook-neo-whole-frame-export-memory-step-1).

**Export-memory Step 2 (built).** The batch worker spills large
sources to read-only scratch files and drops them before encoding the final
version. Grade keeps its open image. EXR and eligible TIFF sources are decoded in
bands or tiles. AVIF, Ultra HDR JPEG and JPEG XL encode from finished frames on
disk; staged large SDR JPEG and PNG validation checks the expected pixel count
without changing Pillow's global limit. On the Neo, Profile A AVIF's worker fell
below 0.1 GB during encoding and the 192 MP TIFF exported. The checked baseline
files matched their hashes, but elapsed times missed the 5% gate. The follow-up
keeps normal worker allocation for short-lived chunks, maps large EXR, TIFF and
camera RAW decode buffers outside that allocator, and writes delivery tiles
through writable scratch maps closed before reading. The timing and worker RAM
checks for this follow-up, Windows, and the remaining large-source formats are
not yet qualified.
[Step 2 measurements](../../technical/performance-table.md#november-23-2026--macbook-neo-file-backed-export-memory-step-2).

**Export-memory Steps 3–5 (MacBook Neo verified).** The staged disk-backed CPU
route covers geometry (channel-by-channel exact Pillow roll/perspective),
disk-backed spatial masks, Detail (Texture, Clarity, Sharpen), Local Adjustments,
Lens Filter, Film Resolution, Halation, fused Film Grain + Stock, Scan Sharpening,
Look Strength, Image Structure, Vignette, guided B&W, Global HSL, whole-channel
Lanczos resize, haloed output sharpening, highlight compression, streaming photo
framing, in-place watermark patching, and linked-SDR HDR-grade reuse. Grade keeps
large (`>= 256 MiB`) source frames in read-only scratch files and shares its
immutable original pixels and authored SDR reference with the batch worker by
hardlink or spill copy when the source and decode recipe match (ignoring Auto
Lensfun resolved profile/database labels). On the 8 GB MacBook Neo with the same
photo open in Grade, 42 MP Sony Profile A dropped from 5.04 GB to **1.655 GB**
(golden SHA-256 exact, 0 trims), 42 MP A-native exported at **3.190 GB** (exact
SHA-256), 42 MP Max (all stages on) dropped from a 9.963 GB failure to **3.951 GB**
(exact SHA-256), and 61 MP HDR JPEG XL exported at **3.527 GB**. Headless 100 MP
exports fit under 4 GB (3.587 GB HDR JXL, 3.577 GB SDR JPEG), and 192 MP SDR JPEG
dropped from a 7.434 GB failure to 4.089 GB; with a 100 MP photo open in Grade
with Santorini edits, the batch worker stays at 1.43 GB while Grade's own
interactive 100 MP preview/mask caches bring the whole app to 4.91–5.27 GB.
[Steps 3–6 measurements](../../technical/performance-table.md#november-23-2026--macbook-neo-grade-open-sharing--native-encoder-probe-steps-56).

**Export-memory Step 6 (native encoder limits, Steve's decision November 23, 2026).**
Bundled `avifgainmaputil combine` peaks at 2.47 GB (42 MP), 3.45 GB (61 MP) and
5.54 GB (100 MP) regardless of `--grid` (`4×2` / `4×4` cuts `avifdec` decode RAM
up to 9× but leaves `combine` unchanged), and `avifenc -j` leaves libaom RAM flat.

**December 14 · V1-075.** Steve approved checking the final JPEG Ultra HDR
canvas before rendering and suggesting a supported alternative. The shared
export backend checks both axes after geometry, crop, frame and output
resizing. Use the actual requested Proof size, including the reduced frame
cap. Refuse above 8192 pixels per axis before overwrite or render. Report
the size, offer a user-selected long edge, and mention JPEG XL HDR only
when its encoder is available, including the lack of an SDR fallback.
No automatic changes, new encoder or change to supported output pixels.

`ultrahdr_app` enforces an upstream `8192 × 8192` dimension cap. For now, the app
keeps single-tile AVIF output bytes 100% unchanged and shows a non-blocking
warning on machines with under 16 GiB RAM when exporting AVIF gain maps above
50 MP (suggesting resizing or HDR JPEG XL). The Export panel checks the source
dimensions when Original size is selected. The encoder checks the actual
output dimensions.
*Future area to consider:* a custom tiled-grid `libavif` encoder helper (similar
to `hdrf-avif-decode`) could bring 100 MP AVIF encoding well below 4 GB and cut
AVIF decode RAM up to 9×, at the cost of changing AVIF outputs to standard ISO
grid AVIF with full viewer, Proof and HDR-ceiling qualification.

## November 22 — File-backed AVIF delivery and full-size Proof

AVIF delivery stores Grain and finished frames in files owned by the export
or Proof job. It checks free disk space before allocating a frame and counts
the existing file's space when overwriting it. The renderer closes its maps
after use, and the encoder inputs read the files in row bands.
Native AVIF helpers run with the finished delivery frames on disk. Ceiling
retries work on a private HDR copy, so Proof keeps the authored frame.

Full-size AVIF and JPEG XL Proof reuse the finished HDR and SDR frames when
the exporter supplies them. Otherwise Proof renders the endpoints to files.
Proof converts SDR and calculates tile statistics in 128-row bands. It keeps
the endpoint files for the two latest full-size artifacts. Full-size AVIF tiles
are tone-mapped to temporary Y4M, then encoded with one worker and the same
bitstream settings as the single-step helper. The single-step call still covers
reduced tiles and systems without avifenc. Reduced AVIF Proof keeps the GPU
rendition pair until it has built the matrix endpoints.
[MacBook Neo measurements](../../technical/performance-table.md#november-22-2026--macbook-neo-proof-memory)

## November 22 — Bounded AVIF preparation and peak check

AVIF Gain Map export and Proof prepare SDR and HDR encoder inputs in row bands.
The encoded ceiling check reads the HDR rendition in bands and keeps the exact
peak and local correction grid. [MacBook Neo measurements](../../technical/performance-table.md#november-22-2026--macbook-neo-proof-memory)

## November 21 — Share Grain Denoise in CPU delivery

CPU AVIF Gain Map export and non-JPEG Proof reuse one Grain result when
both renditions use the same source and Denoise controls. An authored SDR
base or different controls follow the existing independent render paths.
The reuse ends with the current export or Proof.

The shared payload is bounded by the same one float32 source frame as the
JPEG sharing path, up to 12 bytes per RGB pixel or 16 bytes per RGBA pixel.
Proof keeps that frame in temporary storage across encoding and maps it only
while rendering. The Sony Clean Small AVIF export, full-size Proof and both
authored Proof endpoints match their previous bytes. The existing native
AVIF peak is still above 4 GB on this PC measurement.
[Delivery timings and conditions](../../technical/performance-table.md)

## November 20 — Bounded native JPEG Ultra HDR Proof

The existing exporter renders the grade for delivery. Full-size JPEG Proof
uses the encoded JPEG to build its display images from the decoded base and
alternate in 128-row bands.
It computes the gain range across the entire picture, sends the reconstructed
bands to the same AVIF encoder and builds one comparison image at a time.
JPEG ceiling retries apply the original correction grid in bands and can
reuse a private disk-backed HDR render.

On the MacBook Neo, the six matched Sony/Canon Denoise comparisons peaked
at 2.11–3.53 GB with full-size Proof, below the 4 GB cap. The
export, Proof and both comparison images matched byte for byte. The Canon's
1,000-nit test reached 1,000 nits before encoding and finished at 999.965 nits
after four encodes. The existing 1% encoded allowance applies. Full conditions
and times are in the [performance table](../../technical/performance-table.md).

## November 17: signed working input; delivery qualification open

Signed RAW integration removes the incidental RGB floor from shared CPU
finishing and GPU delivery sharpening/pre-output copies. Final SDR/HDR gamut
mapping, codec bounds and the exact pre-encode HDR target remain unchanged;
the 1% allowance applies only to encoded rounding. Proof and export must still
agree within the existing finished-pixel tolerance, including GPU Proof with
CPU export fallback. No Denoise algorithm or delivery budget change.

This is not a delivery qualification pass. All applicable real-device,
framing/finishing, gain-map/codec and ceiling checks remain mandatory. The
covering slow group exceeds 30 minutes and is stopped pending coordinator/
Steve approval; the release plan has no usable timing history in this worktree.

## November 15: W6 Export progress alignment

The progress message, finished count and result rows now use Destination's
14px horizontal inset. The progress strip no longer draws a bottom divider;
the last result omits its divider, leaving Destination's single boundary.
Pointer-clicked Export fields remain without focus rings while typing; Tab
navigation retains the keyboard indicator. Only interface presentation changes,
with no export/Proof processing or delivered-photo output change.

MacBook Neo / 8 GB real Electron: all three themes pass at 1408×794 and
1100×720. Equal insets, zero strip/last-row bottom borders and pointer/Tab
focus are asserted. Export screenshots use illustrative completed-result text
in the real panel, not a claim that files were exported. Review:
`codebase/output/review/w6-interface/`. Node fast suite: 1,008 passed / one
skipped. Python: 3,452 passed / 144 skipped / one unexpected pass; unrelated
grain-reference and cache-publication failures belong to concurrent W1 work.
No new tokens; visual sign-off pending.

## November 15: left-panel collapse alignment

Export Presets keeps its collapse button separate from the 30 px menu action. Its shared collapse control uses its natural width and the Grade header end inset. Grade and Proof are unchanged.

PC Electron at 2560x1440: all four buttons measure 26x24 px (the existing visual-controls rule widens the 24 px token). Expanded boxes are (194,52); collapsed boxes are (9,52), except Export (8.5,52), within Steve's 1 px tolerance. The 14 px chevron is centred in each button. Crops and measured boxes: `codebase/output/review/collapse-buttons/`.

# Module PRD: Export and Proof

## November 14: Export Settings disclosure styling

Steve's round 2 review: Export's scopes use the shared Grade/Proof header and
right-aligned collapse/reopen button. Its fixed status/footer now has reserved
space below the dock, so neither the folded button nor the chart's bottom-axis
labels sit behind it. Narrow headers hide secondary text labels, keeping
accessible dropdown names and all controls separate. Numerical readings scroll
independently without forcing the chart too tall. Both themes (Modern Dark,
unchanged original palette, and Default Light), open/folded scopes and Proof
are captured at 1408×794 under `codebase/output/ui-polish-1114/round2/`;
2560×1440 containment is also checked. Only presentation changes; delivery,
encoding and Proof pixels remain untouched.

Steve requested Grade-style section headers, chevrons and full-width dividers.
Output version, Format & quality, Size & sharpening, Text watermark and File
naming are now native disclosures, initially open. Advanced settings retains
its initially folded state. The whole Output version header keeps its existing
help text and keyboard focus. Folding changes only visibility for this page
session, never output-version values, capture, naming or delivered files.
Destination and the Export action remain visible outside the scrollable
sections. Both Default themes are captured at 1408×794, including a folded
example, in `codebase/output/ui-polish-1114/`. Proof has review captures only;
its rendering and delivery paths are untouched. Visual sign-off pending.

## November 16: bounded native JPEG XL follow-up (scoped result)

Integer lossless export feeds quantized chunks to bundled libjxl at lossless
effort 3 and validates by scanline decode. Every decoded sample must exactly
equal its own quantized source; HDR checks the unchanged encoded ceiling
without full decoded float/nits images. The 12-bit HDR / 8-bit SDR samples,
own-source mean <1 / P99.9 ≤3, exact finished ceiling, 1% encoded allowance
and full Proof/export byte identity stay unchanged. Eligible native CPU exports
reuse the existing exact strip renderer, including generated SDR. GPU stays
available where its complete working set fits; large eligible graphs fall back
to bounded CPU. Unsupported spatial graphs keep conservative admission. No
Film/Match/shader edit. Full Proof converts its unique CPU SDR output in place
in bands; cached GPU pixels are immutable. Memory: [memory module](memory-and-caches.md).
The separate Steve-approved minimum/default change is 4 GB on every platform.

At that default, native 10.7 MP passes CPU/GPU HDR/SDR and full Proof (2.813 GB
whole-app peak), and 29.8 MP passes both lanes and Proof on bounded CPU
(2.782 GB; requested GPU correctly falls back). The 42.2 MP photo successfully
exports both lanes and a byte-identical full Proof, but a later export is
refused after available system memory drops to 1.212 GB. Its app peak is
3.591 GB, below 4 GB; **sustained 42.2 MP session qualification remains open**.
No photo has been proven to need only a 6 GB setting. The 192 MP panorama
fails native source preflight even in a header-only 6 GB diagnostic, so no
successful ordinary/native panorama export is claimed. 60 MP and heavy/spatial
native graphs, Windows/packaged apps and external viewers remain unqualified.

Native standalone CPU own-source checks pass all three 10.7 / 29.8 / 42.2 MP
photos in both lanes, plus exact finished and encoded ceilings. Effort 3 costs
11.0% HDR / 7.8% SDR in file size against the old effort-7 lossless files for
the 10.7 MP photo; samples remain identical. Q95 size ratios are about
3.99–4.69× HDR / 2.04–2.76× SDR across these three standalone inputs. The
ordinary Q95 HDR route now bands preparation and streams its decoded ceiling
map too: its 42.2 MP worker peak falls from 4.949 GB (interrupted) to 2.344 GB.
Measured native times and interpretation conditions: performance table.

Eight focused Electron drivers pass under the lock: high-fidelity UI/preset/
Quick/batch/CPU/GPU/reduced/full Proof; file browser; Proof size; GPU smoke;
GPU repeat; HDR ceiling; GPU delivery ceiling; and six-format framing. The
picker passes unchanged in isolation; it now waits for initial browse completion
before typing a path, closing the race where that response overwrote the typed
folder. Its locator existed: this was not a proven missing-locator regression.
Renderer/codec tests keep exact samples, dither coordinates, ordinary decoded
nits, source independence and cached GPU pixels pinned. The subsequent physical
refusal check preserves destinations and asks for free system memory, not a
larger app setting that cannot remove that reserve gate. The full fast suite
and memory-policy follow-ups are recorded in the memory module. The final
90-second Library and Settings checks pass. Protected project hashes are unchanged.

Not run: broad `proof_export_identity.py`, `proof-grade-diagnostic.js`,
`performance/preview-export-compare.js`, `performance/export-parity.js` and the
Retouch/HSL/Hue Mask/Tone Zones/colour-desaturation matrices. Feature-specific
rendering there was not changed; no unrun check counts as a pass. Earlier
2.5 GB qualification below is historical, superseded only by the scoped results
above; the option is not fully qualified for every native photo/grade.

## November 16: opt-in high-fidelity JPEG XL (Steve)

| Decision | Required behaviour |
| --- | --- |
| High fidelity JPEG XL | Explicit opt-in in Format & quality, also offered as a quality profile. HDR is lossless 12-bit Rec.2020 PQ; much larger files, typically 3–4× the researched Q95 HDR files. Existing defaults and other profiles stay unchanged. |
| Separate SDR JXL | The same opt-in uses lossless 8-bit sRGB, dithering off. It applies to an SDR output version as well, so both delivered lanes can match their own finished pictures. HDR JXL contains no SDR fallback; add the SDR output version separately. Research SDR sizes were about 1.6–2.1× Q95. |
| Own-source encoding fidelity | **Hard requirement only for the high-fidelity JXL option:** decoded file against its actual finished pre-encode image, HDR ΔE ITP / SDR ΔE00, mean <1 and P99.9 ≤3, separately per image and lane, including CPU and GPU delivery. Lossless refers to quantized samples, not original floating pixels. |
| Ordinary lossy settings, every format | Own-source encoding fidelity remains **report-only**. Steve: “anything below high fidelity, I think users understand there will be compression artifacts or trade-offs.” No measured failure becomes a new accepted numerical tolerance. |
| Independent guarantees | Finished renderer agreement retains mean <1 / P99.9 ≤3. Exact finished HDR target, encoded target +1% allowance, and identical full-size Proof/export bytes remain strict for every setting. |

The opt-in is carried by export settings, saved Export/Quick export presets,
batch output versions and Proof signatures. Backend validation resolves it to
Q100/lossless, HDR uint12, dithering off, regardless of other supplied quality
or precision values. The UI disables those overridden controls and names the
resolved encoding. Unchecking restores ordinary controls. No shader, Film Look,
SDR Match, budget or default changes. Lossless JXL preparation uses bounded
128-row float scratch with identical quantized samples. High fidelity uses
the existing app memory owner and physical reserve; its measured admission
estimates and native-size refusals are recorded in the memory module.
Native qualification is **scoped**: three approved whole images at their native
1433×1920, 2000×1168 and 1170×2532 sizes pass HDR and separate SDR own-source
fidelity and ceilings. Native CPU high-fidelity file sizes are 0.82–3.91 MB HDR
and 0.74–1.81 MB SDR. Against Q90 Web Default, HDR ratios are 1.73–5.22×;
the earlier 3–4× figure compared Q95 highlight/reduced inputs. The UI names
both comparisons. Export/decode timings are in the performance table.

The 4000×2666 photo is now refused by high-fidelity memory admission on the
default 2.5 GB setting; the 42.2 MP LR image and largest 192 MP panorama fail
the diagnostic native working-set preflight. They are **not successful native
qualification**, and no budget was raised. A staged diagnostic before admission
found generated SDR rendering at 4.435 GB without Electron; HDR reached
1.913 GB. The separately owned renderer is unchanged. Large-photo native
CPU/GPU export and Proof qualification remains open; the option must not be
called fully qualified across the approved corpus. Windows, packaged apps
and external JPEG XL viewers are also unqualified in this change.

The new registered driver enforces high-fidelity own-source 1/3, exact
finished peaks, encoded allowance, precision and full-size Proof/export byte
identity on CPU/GPU; its reduced Proof is genuinely resized (480→256px).
All five JXL precisions retain exact quantized samples after strip preparation.
The backend refusal regression keeps an existing destination and does not render.
Validation on the Neo / 1408×794, all Electron runs under the shared GPU lock:

- New `jpegxl-high-fidelity.js`: pass, including selecting the saved two-version
  preset, version restoration, Quick export’s actual batch worker, both lanes’
  own-source fidelity, CPU/GPU delivery, genuine reduced Proof and exact full
  Proof bytes. The test-only capture hook also follows the isolated batch
  worker without changing its shipping environment. Initial driver-only preset
  selection/capture gaps were fixed; no acceptance number changed.
- Ten existing drivers pass: Export presets, batch UI, Library export menu,
  Proof size, GPU smoke/repeat, framing, all-codec HDR ceiling, minimum Peak,
  and GPU delivery ceiling. `export-file-browser-interaction.js` fails at its
  old `#folder-picker .directory-browser-entry` source locator, before export;
  it is unchanged by this task and was not repaired/rerun here.
- Node fast: 1,091 pass / one skip. Python fast: 3,860 pass / 144 skip /
  one xpass / nine failures in concurrent HSL-cache and Library native-source
  areas. Focused encoding/capture/model tests: 72 pass / 16 skip; batch/capture follow-up
  17 pass. The full
  suites ran during the separately owned linked-SDR work, so these are observed
  results, not stable-release qualification or attribution to a new JXL defect.
- Default 90-second Library viewport check: pass, 9/9 requested pictures,
  first picture 0.4 s, independent whole-app peak 2.458 GB. The other 24
  eligible but unvisited pictures are not whole-folder qualification.
- Three protected project hashes unchanged. Scratch starts at 13.6 GB and
  finishes below 100 GB; temporary native renders, exports and profiles are
  removed. Compact evidence: `codebase/output/review/jpegxl-high-fidelity/`
  (including `oversized-preflight.json` for the 42.2 MP source).

Still unrun in this bounded change: the broad real-project `proof_export_identity.py`,
`proof-grade-diagnostic.js`, `performance/preview-export-compare.js`,
`performance/export-parity.js`, plus Retouch/HSL/Hue Mask/Tone Zones/colour-desaturation
feature matrices. Their rendering features are unchanged by this task; they
are not counted as passes. The focused checks above cover the new encoding
setting, presets/batch, sizing, ceiling, delivery and Proof paths. This is not a
release sweep, installer, packaged/Windows qualification or push. Native large
photos and actual external-viewer compatibility remain open as recorded above.

## November 16: renderer agreement and encoding fidelity are separate checks

Steve approved splitting the October 18 GPU-against-CPU check after the
encoding-drift research (reports: `docs/technical/reports/encoding-drift-jpeg-ultrahdr-2026-11-16.md`,
`encoding-drift-avif-jxl-2026-11-16.md`). Codecs magnify tiny, acceptable
input differences at sharp highlights, so comparing a decoded GPU file with a
decoded CPU file does not show which renderer is wrong. Instead:

- **Renderer agreement**, measured on finished pixels **before encoding**:
  GPU against CPU, HDR ΔE ITP and SDR ΔE00, mean below 1.0 and P99.9 at or
  below 3.0 per image and lane (the October 18 numbers, unchanged).
- **Encoding fidelity**, per format: each decoded file against its own
  finished pre-encode image, at the same visual target (mean < 1,
  P99.9 ≤ 3) for HDR and SDR separately. Steve’s November 16 decision above
  makes this a hard requirement only for opt-in high-fidelity JPEG XL. Current JPEG Ultra HDR, AVIF gain map
  and JPEG XL HDR files miss it at sharp bright edges (the current JPEG path
  also clips colours outside its sRGB gain space; AVIF already selects the
  wider BT.2020 alternate space); this is recorded as a known limitation and
  reported, not used to block ordinary lossy delivery.
  No looser number is set from today's failures without Steve.
- Decoded GPU-file against decoded CPU-file comparisons remain as a
  diagnostic report, not a pass/fail gate.

Unchanged: identical full-size Proof/export bytes, and the HDR ceiling (exact
before encoding, 1% encoding allowance after). Open work: locate each
format's fidelity loss stage by stage, then try decoded-base gain fitting with
less map smoothing (JPEG/AVIF) and a wide-gamut gain map for AVIF, reporting
file size against fidelity before any setting changes.

Built in the unpackaged delivery test tooling: actual finished inputs are
captured inside the disposable test backend, after all finishing/framing/
watermark operations and before quantization or encoding. Delivery helper
verdicts now use these GPU/CPU inputs at the unchanged per-lane 1/3 limits;
each file's own-source fidelity and decoded-file pair are separately labelled
in the output. The performance preview/file driver retains its metadata and
ceiling assertions and reports own-source fidelity separately; its existing
preview/file presentation-level measurements remain diagnostics, not a
renderer-agreement verdict. No shipping settings or codec defaults change.

The shared source-picker regression driver now passes with its four-format
batch destination/name and JPEG 4:2:2 coverage intact. Opt-in CPU research
isolates the large JXL error to lossy compression: lossless 12-bit meets the
visual target on the fixture and three native highlight crops, at about
3.5× the HDR crop sizes. Decoded-base fitting/unfiltered JPEG maps and full-map
AVIF improve fidelity but do not meet every HDR target; higher-precision AVIF
reconstruction is a measurement experiment only. Full findings and unqualified
scope: `docs/technical/reports/encoding-fidelity-fixes-2026-11-16.md`.

## November 16: exact finished target; 1% encoding allowance kept

Steve approved removing a float rounding overshoot (600.000061 nits at a
600-nit target): no finished pixel may exceed the authored target before
encoding. CPU and WebGPU recheck the final float after primary/unit roundoff,
reducing only overshooting pixels; curve parameters/order and compliant pixels
keep their bytes. The November 14 rule for encoded files is unchanged: initial
decoded peaks up to target + 1% are accepted unchanged, larger overshoots are
corrected locally, and files still above the allowance are refused. (A brief
error briefly set the encoded allowance to zero on November 16; that was
reverted the same day because Steve had not asked for it.) Full Still-strict
validation of the float change is still pending.

The sharp local-Match fixture passes before encoding (HDR mean/P99.9
0.031/0.113; SDR 0.013/0.052), but fails decoded GPU/CPU agreement
(0.878/7.981 HDR; 0.153/3.370 SDR). Input quantization still passes; JPEG/base
and gain-map compression/filtering amplify those small input differences.
Unfiltered gain maps and quality 100 still fail the unchanged gate. No
production codec fix was accepted; details/options and outstanding checks
are in the sprint brief. AVIF at a 203-nit cap additionally exposes an existing
ISO decoder equal-headroom refusal; no file is delivered, and that case is
not encoded qualification.

## November 14: encoded HDR target and delivery startup recovery

**Steve, 2026-11-14; supersedes the October 18–19 ceiling decisions.**
With Highlight Compression enabled, every HDR export and reduced/full-size
Proof is decoded after encoding on CPU and GPU. The brightest BT.2020 channel
may be up to **1% above the user's target** due to encoding; that initial file
is accepted unchanged, without a note. `ENCODING_ALLOWANCE` in `hdr_ceiling.py`
is the single named allowance. Above it, correction lowers only the affected
neighbourhoods and aims at or just below the target (about 97–100%, without
unnecessary dimming), then checks the encoded result again. A file still above
target + 1% after all correction rounds is refused without replacing an
existing file. Accurate delivery is the goal; refusal is the last resort.
SDR pixels and already-compliant encoded bytes stay unchanged. With Highlights
off, the optional Guarantee HDR peak check retains its strict 10,000-nit
codec limit. Library pictures do **not** run the post-encode check: their
writers are called without a ceiling; their shared pre-encode limiter stays.
Full-size Proof and export share rendering and encoding settings; a reduced
Proof is checked at its own encoded resolution.

Current validation (commit containing this record): all three HDR codecs pass
CPU and GPU export plus reduced/full-size Proof on 1600px real-photo fixtures.
The real-app readings are 989.558–1007.448 nits against 1000; initial peaks
within the allowance stay unchanged. Across both real photos and both CPU/app
matrices, corrected peaks are 971.983–999.368 nits. No real file was refused,
and every full-size Proof matches export bytes. Existing correction margins
are retained. The six-case reduced JPEG Proof check, delivery/watermark smoke,
framing and Proof-size checks also pass.

On the MacBook Neo, warm 1600px GPU JPEG exports add about 0.48 s for a check
without correction, or 2.09–3.53 s when correction needs three/four encodes.
Same files and settings are compared with only the decoded check enabled or
bypassed in a disposable diagnostic; one warm-up then two measured exports.
Source preparation/import is outside the wait. Timing noise allowance is 5%;
the dim unchecked control exceeds it, so its cost is approximate. Full results
and conditions are in the performance table.

Native 42MP DSC00264 GPU preparation hit the existing host-memory admission
limit and successfully fell back to the CPU; that native GPU route remains
unqualified in this run. The portable ceiling driver now prepares a bounded
1600px ACEScg EXR from the read-only RAW, or keeps the original with
`--native-source`. No budget, shader, gain-map formula or encoder changed.
Node passes (951, one skipped); the focused Python selection passes 62 cases.
The full Python run has two unchanged Library admission failures and an
X-Trans API stall, and the Library smoke remains incomplete with a system
reserve failure. Those are separate open checks, not passes. Exact failures,
fixture gaps, Windows qualification and evidence are in known limitations.

The reported 1038–1437-nit readings were real decoded, reduced Proof files,
not a readback-scale mistake. The old diagnostic deliberately excused them,
measured luminance instead of the brightest channel, and allowed 1% + 1 nit.
The first fix enforced an exact channel ceiling at both scales; the current
Steve decision above adds the encoding allowance. On this MacBook,
the six-case JPEG Proof matrix lands below 1000 nits with no exceptions.
The base's synthetic default JPEG and JPEG XL exports also exceeded their
target. Thus this is a correction of a real output violation, including on
the PC if its encodes overshoot; it is not a Mac-specific shader change.

GPU delivery is supported on this Mac: the unchanged base smoke already
completes GPU and forced-CPU export/Proof, including watermarks. A separate
startup defect is reproduced: asking before the hidden worker's first
heartbeat permanently caches its unavailable/CPU decision for that grade.
That pre-submission unavailability is no longer cached; a later request can
use the worker after startup. Submitted GPU failures still keep their CPU
decision and are not retried. Broker regressions cover both cases. No GPU
budget, shader, retry count, encoder or gain-map formula changes.

The fix is committed as `9bfea9e5`. Fast suites pass: Node 951 passed,
one skipped; Python 3,323 passed, 145 skipped, one xpassed. The three real
HDR codecs pass reduced/full-size Proof ceiling regressions and preserve
already-compliant encoded bytes. All 22 non-helper export/Proof inventory
drivers were attempted on final code, including the separate local-HSL
follow-up: 23 invocations, 12 passes, eight failures/fixture blocks, three
interrupted or time-limited checks. Every non-pass was also attempted on
unchanged `87b91385e19a`; the same assertions, fixture gaps or bounded
non-completion reproduce. No check or tolerance was weakened to pass.

The final six-case reduced JPEG Proof peaks are 977.461–994.067 nits,
with zero pixels above 1000 nits. Global/local HSL real-RAW CPU and GPU
exports pass their exact ceilings and full-size Proof identity; the HSL
integration check also passes its existing perceptual limits and ceiling.
GPU/CPU watermark identity, framing, hue-mask delivery, export browser,
presets, Proof size, Library export menu and GPU Edge-colour checks pass.
The three protected project hashes remain unchanged. Detailed blockers and
bounded checks are in `docs/known-limitations.md`; compact evidence is
`codebase/output/mac-export/validation-summary.json`.

This is not full release qualification. No sampled final delivered file
exceeded its target, but the missing fixtures and incomplete long drivers
prevent claiming every real-project path is qualified. The ordinary Library
smoke also remains unqualified (6/33 photos; 399 ms frame gap). PC hardware
checks are still required; no shader or rendering maths changed, and only
an encode that actually violates its active target is intentionally corrected.

### Decisions for Steve

- Transfer `saved-grades/DSC07060.ARW.hdrf` and
  `local-test-media/inputs/Affinity_DSC06898_DisplayP3_Linear_32f.exr`,
  and approve a separate read-only test-fixture/source-path repair for the
  Windows-linked real project. Safest overnight choice: do not substitute
  a different grade or save over a protected project.
- Approve a longer follow-up for the preview/export and real-RAW Edge-colour
  checks, then qualify the Windows paths. Validation stopped at roughly the
  standing slow-test allowance rather than spending more unattended time;
  these paths remain unqualified, not passed.

## December 6: rendition-test badge (Steve approved)

Steve found the November 12 rendition-test mark too hard to read: HDR and SDR
looked almost the same. The rendition-test mode now draws one badge with two
tiles, **HDR** with a sun and **SDR** with a dash. Both words and icons sit
in the same place in both renditions. Only the tile for the shown rendition
lights up; the other stays dim. The optional text becomes a caption below
the badge. The HDR tile is at most 1.8× reference white and 96% of the
delivery target. The exact HDR ceiling is enforced again on the composited
badge before encoding. Ratios stay within the Ultra HDR and AVIF gain-map
latitude. The ordinary text watermark is unchanged. Fixed with audit findings
W-1 and R6-6 (`18c784f9`); see the
[December 6 audit](../../technical/audits/2026-12-06-mac/README.md).

## November 12: text and rendition-test watermarks

Export settings now carry a text watermark (off by default), corner, size as
percent of short edge, and opacity. Batch output versions save these settings;
Proof includes them in its signature and encoding. Grade/Library previews do
not show this delivery-only mark. It is composited after resizing, sharpening
and framing on both CPU and GPU results, without modifying cached pixels.

The rendition-test mode appends HDR or SDR to the text on a common backing
panel. The encoders derive a gain map from those two different authored
pictures: at full HDR reconstruction the HDR label replaces the SDR label.
The HDR ink is up to twice reference white, bounded by the active delivery
ceiling; SDR ink is 80% white and backing is 20% white in each lane. Ratios
stay within the JPEG encoder's chromatic latitude. This tests rendition
selection, not measured display brightness. Use 100% opacity and a reasonably
large font/full-size gain map for a clean switch. Partial display headroom,
reduced gain maps, compression and lower opacity can blend/blur the labels.
A viewer that ignores or loses the gain map shows SDR. A decoder that applies
the map then tone-maps to SDR may still show HDR: the mark proves decoding,
not an HDR panel. JPEG XL HDR has no gain map and always carries HDR; SDR
formats always carry SDR. Supported glyphs come from bundled IBM Plex Mono.

Validation and remaining physical-viewer checks are recorded in known limitations.


## November 11: framing delivery fixture interpretation (W20)

The framing driver's colour shift came from changing its input interpretation.
At `503b5105`, the untagged float TIFF had unknown primaries and transfer;
"Use assumption" only dismissed the notice. The loader retained the samples
unchanged in its ACEScg working buffer, with the scene 0.18 reference.
`de7516a3` selected linear sRGB manually, introducing an sRGB-to-ACEScg
conversion. The largest source-sample change is 0.036477, before export.

The driver now explicitly selects ACEScg Linear / linear / scene 0.18 through
the manual UI. Loading the fixture with the archived November 8 loader and
current manual ACEScg produces exactly equal float32 pixels (SHA-256
`007edb85e24c7369fce40d8f54430ba9cf671c9fbc4b3d023f6256c49ad90112`).
The manual sRGB buffer differs. No production import, export, Proof or
perceptual limit changed. Diagnostic details: `output/w20-framing/interpretation.json`.

Validation: the corrected framing driver passes every unchanged mean <1 /
p99.9 <=3 comparison, GPU and CPU framed exports, full-size Proof identity,
Library framing, flat mat colours and decoded HDR ceilings. SDR JPEG mean /
p99.9 is 0.341 / 2.856, PNG 0.190 / 1.639, JPEG XL 0.316 / 1.962: the
November 8 results are restored. AVIF HDR is 0.602 / 2.910. No export
regression is established by the previous changed-input failures.
Node: 921 passed after rebase onto local main `de8b5b25`. Python: 3,253 passed,
55 skipped; unrelated Library helper recovery timeout in
`test_identified_bad_decoder_is_not_replayed_and_next_file_recovers[HANG]`.
Checks use the shared GPU lock; logs: `output/w20-framing.log`,
`output/w20-node.log`, `output/w20-python.log`. No push.

The standard 90-second Library smoke also passes (no errors or memory
violation, 85 ms drawing gap); its timings are in the performance table.
Shared main scratch output started and ended at 45.9 GB; the worktree reuses
the same test-photo copies. Temporary TIFFs, exports and archived loader were
removed; only logs, diagnostic metrics and the smoke report are retained.

## November 11: expected delivery hand-over (W7)

Grade taking the shared GPU budget, or a higher-priority delivery taking the
next turn, is now logged as an informational yield rather than a renderer
error. The existing cleanup and backend requeue reasons are preserved. Genuine
GPU failures still log errors and use the existing CPU fallback; no retry
policy, memory budget, rendered pixels or encoding changed.

The November 8 Retouch driver actually failed because its cancellation route
was continued twice (`Route is already handled!`); the GPU hand-over error was
incidental. Current main already fixes that driver and its baseline passes.
Fault injection still reproduced the misleading delivery error log before this
fix. The delivery lifetime test now covers Grade, priority and reservation
hand-overs across Retouch, DNG, Edge colour, RAW and ordinary delivery, checking
cleanup, unchanged requeue reasons and continued error logging on real failures.

Validation: Retouch passes before and after the fix. Delivery smoke completes:
Denoise, SDR and ceiling checks pass; the documented stricter HDR p99.9 miss
remains 3.377 (limit unchanged). Saved-grade ceiling/Proof passes on GPU and
CPU; peaks are 798.184/798.493 nits against 800. Independent GPU exports at
3/2 GiB admission caps are byte-identical, as are their full-size Proofs.
All graphics checks ran serially under the shared sprint lock. The default
Library smoke check reports no application errors but fails the existing
250 ms drawing-gap limit (1,128 ms); left to its owner. Timings are recorded
in the performance table. Logs: `codebase/output/w7-*.log`.
Final rebase onto local main `db41e0f9`: Node 917 passed; Python 3,244 passed,
55 skipped. Output started and ended at 42.7 GB; temporary ceiling JPEGs
were recycled, with metrics and logs retained. No push.

## November 11: repeatability investigation (W5, not reproduced)

No rendering fix is claimed. The saved DSC07060 grade at 4000 x 2671,
Ultra HDR JPEG 95, 4:4:4, full gain map and no output sharpening produced
byte-identical independent GPU exports, first with ordinary admission and
then with 3 GiB versus 2 GiB delivery admission caps. Each full-size Proof
was byte-identical to its export; decoded peaks were 798.184 nits against
the saved 800-nit target. Repeated-export perceptual mean and p99.9 are zero.

The tile encoder uses the scheduler's fixed default tile size; the memory
budget controls admission and cache retention. That does not establish that
all neighbourhood processing is seam-free, or rule out a memory-sensitive
failure elsewhere. The November 8 difference (HDR mean 0.853 / p99.9 26.50)
remains unexplained. The machine's previously recorded faulty VRAM is another
possible cause, not a confirmed diagnosis. Do not change export pixels or
relax the mean <1 / p99.9 <=3 delivery limits on this evidence.

`tests/gpu-delivery-repeat.js` is a core export/Proof release driver. Fresh
sessions prevent the export/Proof pair cache from answering the second export;
an idle test activity client varies admission room without allocating dummy
VRAM or changing production budgets. It checks repeated finished files against
the existing perceptual helper, full-size Proof identity and every decoded
ceiling, and optionally reports the forced-CPU comparison separately (`--cpu`). Temporary exports
are removed; only `output/gpu-delivery-repeat/result.json` is retained.
Validation: the final repeatability driver passes; the expanded diagnostic
also completed the existing saved-grade ceiling/Proof checks on both GPU and
CPU. `gpu-delivery-smoke` passes its Denoise acceptance and SDR delivery limits;
its unchanged stricter HDR p99.9 failure is 3.377 (mean 0.780), with a
666.415-nit decoded peak under 1000. No full preview/export parity matrix was
run because no production rendering or encoding code changed. Node: 905 pass.
Final Python: 3238 pass / 54 skip / one unrelated failure,
`test_library_live.py::test_remembered_failure_does_not_hide_current_grade_cached_scene`.
Rebased onto local main `b9980767` (documentation/driver mapping only); Node
was rerun against the merged registry. No push. Output remains below 100 GB.

Noise measurement is intentionally reused as in ordinary exports; this does
not qualify independent cold measurements or every memory pressure condition.
The ceiling driver's fixture application also follows the opened session's
canonical source path, allowing worktree fixture junctions without replacing
the session source. No production code or export pixels changed.

The forced-CPU comparison does **not** pass the unchanged delivery limits:
HDR mean 1.338 / p99.9 10.052; SDR mean 0.253 / p99.9 3.052. Both forced-CPU
files peak at 798.493 nits and are byte-identical to one another. This is a
baseline measurement on unchanged production code, not a repeatability fix
or a new parity acceptance. The v1 JPEG agreement limitation remains open;
retained metrics: `output/gpu-delivery-repeat/cpu-comparison.json`.

## November 11: batch cancellation and shutdown audit

A Cancel request now stays in force when a late Pause or Resume request arrives;
the queue cannot restart remaining photos or hide cancellation behind a paused
state. Once shutdown begins, new jobs are rejected instead of being accepted
into a queue whose worker has stopped. Completed files remain available.
Rendering, encoding, metadata and Proof are unchanged. Result-based Python
regressions reproduce both failures and cover the corrected queue behavior.

Historical audit, resolved by the November 14 brief above: `_peak_ceiling` still
requires `guarantee_hdr_peak`, and `encode_within_ceiling` still delivers an
uncorrectable overshoot with a note. Tests explicitly expect this behavior.
This conflicts with the sprint's mandatory encoded HDR target requirement;
resolve the policy and qualify the export/Proof paths before claiming that
requirement is met. This audit did not alter the existing peak option.

## November 5: delivery-job buffer lifetime

The hidden delivery worker ends each job's async frame before waiting for the
next one. Rendering, finishing, encoding and GPU budgets are unchanged.
The real 42 MP saved-grade GPU export and full-size Proof check passes at
4000 x 2671: all before/after export/Proof files have identical encoded hashes
and decode to 798.184 nits against the existing 800-nit target. Delivery turns
move +2.42% for export and -2.58% for Proof, inside the agreed 5%. The small
Denoise-enabled GPU/CPU check also passes its agreed limits; its older stricter
HDR p99.9 3.377 failure remains the documented v1 limitation. Checks ran once
on the change, with one unchanged-code timing/pixel baseline. Details:
`../../technical/archive/briefs/library-thumbnail-memory-stall-2026-11-04.md`.

## October 27: source metadata and reusable templates

All six export formats use bundled ExifTool 13.59 after encoding, in single
and batch export. The four source policies now also work for AVIF. Metadata
None without a template skips the helper. Optional title, caption, creator and
copyright fields accept {filename} (stem), {capture_date} (YYYY-MM-DD, empty
when unavailable), and {sequence}/{seq} (one-based batch order; 1 for a single
export). Blank fields keep whatever the source policy copied. Templates and
both privacy checkboxes persist in the ordinary multi-version export presets.
Explicit Strip GPS and location overrides All including location; Strip camera/
lens serial numbers and owner name is separate. Opaque maker notes are removed
when either privacy filter is active because they can conceal private values.
Delivery orientation, geometry, colour and HDR tags never come from the source.

Metadata writes occur on the unpublished staged file. JPEG protects the exact
compressed base, complete gain-map JPEG, ICC/ISO markers and original HDR RDF
description bytes; the helper never merges those descriptions. Only container
header sizes and MPF layout pointers change. PNG protects image/colour chunks,
JXL its codestream (including embedded colour), AVIF its non-metadata item data
and codec/colour properties. Any mismatch aborts without publishing. Encoders,
rendered pixels and Proof rendering are unchanged. One persistent serialized
helper avoids process startup per batch photo; timing logs name policy, privacy
and metadata milliseconds. The tiny-file run measured 34–92 ms after startup
(first metadata write 297 ms); this is not a full-size batch pace measurement.

The pinned fetcher retains ExifTool/Perl/packaging licences and source/patches.
Windows carries Perl; macOS uses system Perl, Debian declares the dependency,
and Flatpak includes Perl. All desktop build paths fetch/check the helper;
packaging executes its packaged copy, including an installed Flatpak CI probe.
Only Windows development execution was tested locally; macOS/Linux package
execution is wired into CI and has not been run in this batch. Missing ExifTool
fails plainly instead of dropping selected metadata.

Validation: a disposable 64 × 48 source, Ultra HDR JPEG and PNG under all four
policies, plus metadata-bearing AVIF, HDR/SDR JXL and SDR JPEG, all read back
correctly and retained protected bytes exactly against their no-metadata
exports. The app's HDR decoder opened all four JPEGs; installed Chrome 155
opened them with identical float16 canvas samples. Chrome was headless, so
Steve's HDR-display visual check remains manual. Result-based tests cover
privacy overrides, template fields, preset save/reload and missing-helper errors.
An actual saved/reloaded batch preset wrote sequence 7 and removed GPS/serial
metadata in a disposable source/export directory.
Final fast checks, run once across all three parts: JavaScript 637 passed,
2 known failures; Python 2,619 passed, 3 skipped, 2 known failures (6m47s).
Known failures only: library-scenes (CPU fallback fixture), library-single-ready
(missing screen-preview fixture), test_rgb_description_precedes_pixels_and_keeps_publication_guards[None],
and test_library_native_source_uses_same_repair_before_reduction. The tightened
namespace-wide privacy filter then passed its 10 targeted metadata tests (7.2s).
No known failure was changed, investigated or rerun. No broad GPU sweep,
installer build or push. Steve's manual trial remains the acceptance step. No photo folder,
live Library database, installer or remote branch was written.

## October 27: finished export agreement investigation

**V1 accepted by Steve; JPEG agreement improvements deferred to v2.**

**Finding: the main split is after rendering, in Ultra HDR JPEG encoding.**
No rendering, encoder, Proof pixels or tolerances changed in this investigation.
The earlier Sharpen review's twelve comparisons were GPU versus forced-CPU
finished exports, not captured preview versus export. This run adds actual
native GPU presentation captures at 100%, before-encode arrays, unfiltered
Ultra HDR files and finished files from the same production delivery routes.
Two read-only real-photo crops (DSC07147 and DSC07178), each padded to 576 × 576,
were measured with Sharpen off, 80/.8/10 and 200/3/0. JPEG and full-size gain
map quality were 100, 4:4:4; no dithering, resize or output sharpening. Both
requested renderers were verified. Metrics cover the entire picture, unchanged
mean <1 / p99.9 ≤3; the crop selection alone avoids the 32px processing border.

- **Before encoding, both delivery routes agree with the preview.** HDR
  preview/GPU mean 0.056–0.060, p99.9 0.132–0.140; preview/CPU mean
  0.060–0.082, p99.9 0.146–0.200. SDR preview/GPU p99.9 0.895–0.926 and
  preview/CPU 0.897–0.928 pass. GPU/CPU before encoding also pass both lanes.
  These measurements do not implicate Sharpen, highlight compression or the
  rendering colour transforms as the main cause for these pictures.
- **The initial Ultra HDR JPEG round trip already misses both limits in HDR:**
  GPU mean 1.789–1.927, p99.9 5.898–11.736. Subsequent existing gain-map
  denoising adds mean 1.002–1.168 / p99.9 7.583–11.745 against that intermediate.
  This locates contributions at encoding/reconstruction and gain-map smoothing,
  rather than proving a single faulty colour transform. The intermediate CLI's
  below-white capacity metadata is remuxed with the existing product repair;
  its primary and gain JPEG streams are unchanged for this measurement.
- **Finished HDR disagrees with the preview on both routes:** GPU mean
  1.984–2.137 / p99.9 8.323–15.401; CPU mean 1.961–2.149 / p99.9 8.256–15.282.
  The darkest quarter and flatter/noisy areas are worse than the strongest
  edges. These crops peak below 185 nits: they do not qualify bright highlights.
- **SDR tails appear in the JPEG base encode:** preview/GPU finished mean
  0.724–0.756 / p99.9 3.196–3.343; preview/CPU mean 0.733–0.771 / p99.9
  3.206–3.372. Eight-bit transfer rounding alone passes; gain-map filtering
  leaves decoded SDR exactly unchanged. Shadow/flat differences are present
  across both photographs; this is not confined to sharpened edges.

**Other existing export/Proof checks.** `gpu-delivery-smoke` completes, but
its stricter HDR finished-output measurement still fails: mean 0.780 / p99.9
3.377. Its separate Denoise p99 allowance passes, as does SDR (0.586 / 2.264).
`gpu-delivery-ceiling` fails its full-size Proof/export byte-identity assertion
on DSC07060 before reaching CPU or its ceiling assertion. Retained GPU files
are both 4000 × 2671; decoded SDR is identical, HDR mean 0.853 / p99.9 26.458
fails, while peaks 798.184 / 798.088 nits are below the 1000-nit target. This
separate full-size HDR mismatch remains unisolated; the CPU ceiling route was
not reached. In contrast, all four new crop Proofs (two photos × GPU/CPU,
Sharpen off) are byte-identical to their exports and meet the ceiling. Existing
before-encode parity tests cannot qualify the finished JPEG round trip.

**Steve’s decision, October 27: accepted for v1; revisit in v2.** The slight
JPEG differences are acceptable for v1. Keep the current encoding and gain-map
smoothing. V2 work: revisit JPEG preview/export and GPU/CPU finished agreement,
including shadow texture, gain-map smoothing and the earlier lossy JPEG round
trip. The decision accepts the observed visual differences for v1; measured
failures remain recorded and numerical tolerances stay unchanged. No Sharpen
or export pixel change is required for this decision. The separately unisolated
full-size RAW Proof mismatch remains its own open diagnosis.

**November 8: ceiling check grade restored.** Its DSC07060 saved grade lived
in the deleted `D:	est-photos-delete-later`, so the check had been picking up
an unrelated Library working sidecar. The original grades are now kept
read-only in `codebase/output/test-photos/saved-grades/`; the check copies the
RAW once into `output/test-photos/gpu-delivery-ceiling/` and refreshes a copy
of the grade there on every run (`reuse-test-photo.cjs` `savedGrade`). Rerun
on November 8 with the original grade (800-nit target): it still stops at the
full-size Proof/export byte-identity assertion above, before the CPU route.
Both GPU files decode to a 798.18-nit peak, under the target. No limit changed.

**November 8: full-size Proof/export mismatch: cause and fix.** The GPU
delivery cache key (`gpu_delivery._render_pair`) included
`framing_source_size`. Full-size Proof sets it to the native size, but export
leaves it unset and derives the same size, so the keys never matched. Proof
therefore rendered the picture a second time on the GPU instead of reusing the
export's finished pair, and could also reach its own CPU fallback decision.
The local-adjustment field had the same kind of mismatch: Proof passes only
the enabled locals, export the session's full list, so the keys also differed
whenever the Local module was off. The key now uses the derived native size
and the enabled locals, which are what is actually rendered. A different
source array, native size, output limit, grade or finishing still makes a
separate render (fast test `test_full_size_proof_and_export_share_one_delivery_decision`).
Measured on DSC07060 (800-nit target): before, GPU Proof and export decoded to
identical SDR, but HDR differed (ΔITP mean 0.853 / p99.9 26.50; peaks
798.184 / 798.088). After, both GPU and CPU Proofs are byte-identical to their
exports (GPU 798.184, CPU 798.493 nits), the CPU route is reached and the
check passes. No export pixels changed.

**Still open (found by this fix):** the two separate GPU renders received
identical requests and still differed well beyond tolerance. Two GPU exports
of one grade made at different moments may therefore not match. Likely cause
(unproven): the renderer's tiled route is chosen inside a memory budget that
depends on what else holds the graphics card. Needs its own diagnosis.

Decision-record validation: documentation and diff checks only; no executable
code, pixels or test expectations changed. Existing test results below stand.

**Validation:** final fast suites ran once: JavaScript 637 passed / 2 known
failures; Python 2,608 passed / 2 known failures / 3 skipped. Grade’s four-part
batch validation names each. Focused smoke and ceiling outcomes are above;
no repeated or broad GPU sweep, no production pixel fix, no relaxed limit.

**Artifacts and reproduction.** Open
`codebase/output/export-agreement/index.html`: matched native-preview/decoded-
export worst 128px regions in HDR AVIF (with explicit tone-mapped PNG fallback)
and SDR PNG. All 48 displayed images loaded at 128 × 128; the page was visually
reviewed. `analysis.json` retains stage and region metrics; `capture.log`,
`existing-smoke.log` and `existing-ceiling.log` retain the production checks.
The ceiling retained comparison is beside its files under
`codebase/output/gpu-delivery-ceiling/1793062406442/retained-comparison.json`.
Tools: `tools/export-agreement.cjs`, `tools/export_agreement_capture.py` and
`tools/export_agreement_analyze.py`. The capture module is test-process-only
instrumentation loaded from an isolated profile's `sitecustomize.py`; set
`HDR_PROBE_BACKEND`/`HDR_PROBE_TOOLS` to absolute backend/tools paths,
`HDR_EXPORT_AGREEMENT_OUT` to output/export-agreement, and `PYTHONPATH` to
that sitecustomize directory, then run
`node tests/run-in-electron.js tools/export-agreement.cjs` with
`HDR_FINISHER_ELECTRON_WINDOW_SIZE=2560x1440`. The sitecustomize inserts both
probe directories into sys.path and imports export_agreement_capture. Use a
fresh artifact destination (move retained output aside before reproducing),
then run `.venv/Scripts/python.exe tools/export_agreement_analyze.py` without
the capture PYTHONPATH. Inputs are the retained EXR crops in output/sharpen-review;
originals and the live Library are not written. No installer or push.

## October 26: GPU Denoise preparation

Noise measurement now runs on the renderer's graphics card for Grade, Library,
GPU export and Proof. The CPU remains the fallback for an unavailable, failed
or insufficient-memory GPU. Export no longer performs CPU noise measurement
before entering the GPU queue. Bounded source windows retain actual pixels:
at most 1 MP, without resizing; the host fits only compact GPU statistics.
Reconstruction and Highlight compression arithmetic are unchanged.

Measurements are kept as versioned JSON in the managed Library preview cache.
They survive visits and restarts while that cache is retained. Identity includes
source pixels, size and resampling geometry, excluding finishing controls and
HDR/SDR names. Full-size Grade/export/Proof share the native source measurement;
reduced pictures measure their own pixels. Authored SDR bases stay separate.
Clearing/evicting preview data or changing source interpretation requires a new
measurement. GPU allocation respects the existing memory budget and Library
admission; repeated requests within a page share work. Proof inherits its source
owner's identity, with a distinct identity for a reduced source.

Proposed before implementation: finished SDR mean Delta E 2000 <1 and p99 <3;
finished HDR mean Delta E ITP <1 and p99 <3 against the current CPU measurement.
Steve allows approximate measurement and CPU/GPU differences; preview and export
must agree perceptually. No per-pixel colour maximum; Highlight compression is
an exact ceiling allowing only encoder rounding. All 13 existing Denoise corpus
cases passed at two strengths in both renditions: worst HDR mean 0.152/p99 2.350,
SDR mean 0.012/p99 0.124. Existing GPU reconstruction parity and Full-tier Denoise
checks passed. Real 42 MP RAW preparation: CPU 809–969 ms, GPU 169–176 ms (about 93 ms
compute), two matched runs excluding RAW development. Fallback delivery also
keeps/reuses the native measurement; no usable GPU is required to retain it.
Final fast-suite results and focused reruns are recorded in the
[Library status block](photo-library.md#start-here-library-responsiveness-status-october-26-2026).

GPU/CPU export and Proof checks also cover the saved 42 MP RAW with Denoise.
Both paths passed byte-identical Proof/export files and decoded peaks below
800 nits: GPU 798.184 nits, CPU 791.425 nits. Native GPU noise measurement took
208 ms within delivery, then Proof reused it; CPU reference measurements were
about 0.8–1.0 s. The GPU 4000 px Ultra HDR export took 28.14 s, forced CPU
119.69 s; these compare renderer paths, not a before/after of this change.
The final small encoded fixture passes the agreed Denoise limits: HDR mean
0.780/p99 2.629, SDR mean 0.586/p99 2.036; exact ceiling also passed.
The small encoded fixture additionally reports the older, stricter delivery
p99.9 check separately; its HDR p99.9 was 3.38 against 3.0 (mean 0.78). That
limit remains unchanged; this is not a claim of a full delivery release pass.
October 26 follow-up: the matched Denoise-enabled fixture on pre-batch cf2c975 (CPU-measured model, isolated worktree) also gives HDR p99.9 3.377 / mean 0.780; this predates GPU measurement. No output or limit changed.

**Panel alignment (October 24, 2026).** Proof and Export rails share the preview-header top and divider height. Both sides remain adjustable; the Export center overlay leaves the two resize handles uncovered, including after Metadata was collapsed in Grade.

- **Owner:** Steve
- **Master PRD:** [PRD](../PRD.md)
- **Last status check:** October 19, 2026, against the code.
- **Code:** `exporters.py`, `batch_export.py`, `batch_export*.py`,
  `export_presets.py`, `proofing.py`, `hdr_ceiling.py`, `delivery_colour.py`,
  `jpegxl.py`; frontend `export-ui.js`, `batch-export.js`.

**Export controls (October 24, 2026).** Presets live in the left rail;
its heading menu creates presets, saves current settings as a preset, and
provides save, rename, duplicate, revert and delete actions. The right panel
orders Output version, Format & quality, Size & sharpening, File naming,
then Advanced settings (Codec, Metadata, Reference white and Subfolder).
Controls use the shared title, field and switch tokens. Indented rows align
the enlargement switch with the fields; pixel units sit beside the number
inside dimension fields. Destination and Export remain visible while
settings scroll. Editing one output version leaves the others intact;
Export includes all versions. The preset rail has the shared collapse/expand
button. Frame export uses a label on the left and switch in the field column.
The filename token menu sits below the full-width pattern field. Output version,
frame export and filename pattern help appear on hover or keyboard focus; the
version help distinguishes export variants from saved photo edits. The Proof
panel heading is "Proof Settings".

The default destination and initial Browse location are the source photo's
folder, using the first photo for a batch. Changing the photo selection
resets this default; browsing chooses a destination for the current selection.
Desktop grants still authorize writes. These changes leave output rendering
and encoding unchanged. Validation: Node and Python fast checks, focused
Electron batch controls and format/preset interaction checks.

## 1. Purpose

Turn a graded photo into delivery files that look the way it looked while
grading: one HDR picture and one SDR fallback, joined by a gain map where
the format allows. Proof shows exactly what an export will write, before
it is written. Export must be fast enough for a batch of graded RAWs to
take seconds per photo, not minutes.

## 2. Scope

- Single-photo export, batch export (Export page and Quick export…),
  export presets, Proof.
- Output formats and their settings, metadata policy, resize and output
  sharpening.
- The HDR ceiling and the perceptual agreement rules for delivery.
- Rendering for delivery on the GPU, with the CPU as fallback.

Not here: Library pictures as a product feature (Photo Library module),
although they are made by the same delivery renderer.

## 3. Output formats

| Format | Role |
| --- | --- |
| AVIF with ISO 21496-1 gain map | Available. Default: 10-bit 4:2:0 primary, half-resolution 10-bit 4:4:4 gain map. |
| JPEG Ultra HDR | Current HDR delivery format (Steve, October 27). Widest compatibility. Web Default uses a Q85 4:2:0 SDR base and a full-resolution Q88 gain map. |
| JPEG XL HDR | Direct Rec.2020 PQ. 12-bit integer by default. |
| SDR JPEG, SDR PNG (8 or 16-bit), SDR JPEG XL | Utility outputs. |

Settings rules (from v1.2 section 5, still in force):

- Defaults are web-correct. Niche codec controls sit behind Advanced.
- Colour encoding is automatic: sRGB for SDR, Rec.2020 PQ for HDR.
- Built-in presets per format: Web Default, Web Optimized, Maximum Fidelity.
  Any manual change shows Custom. Users can save their own presets.

Ultra HDR JPEG computes gain from the actual decoded SDR base, not the
pixels before JPEG compression. The bundled encoder writes the gain map once
at the requested quality. This avoids baking SDR block errors into HDR and
then blurring or recompressing the correction. On the portrait, Sony stars
and Canon sandstone from the same finished pixels, full Q88 improved the
macOS ImageIO crops and kept growth to 2–15%. Half- and quarter-resolution
maps did worse on sharp highlights. Full Q100 with a 4:4:4 base produced a
much larger portrait JPEG and made its Apple decode worse. Some color error
remains around the brightest stars. Export and Proof share the new writer.
The highlight ceiling, framed map rule and delivery budgets are unchanged.
- Dithering (Auto / Off / Subtle) only where 8-bit output needs it.
- Source metadata: None, Copyright only, All except location, All
  including location. Colour and gain-map metadata is never removed.
- Resize: Original, Long edge, Fit, with no enlargement.

## 4. Decisions

| Decision | Date |
| --- | --- |
| Slight exported JPEG/preview differences are accepted for v1; improving JPEG agreement is v2 (31de689). Numerical test limits stay unchanged. | Steve, 2026-10-27 |
| Ultra HDR JPEG remains the HDR export format for now. | Steve, 2026-10-27 |
| **GPU first, including export.** Export, Proof and Library pictures render on the GPU at full size (tiled where memory needs it); the CPU is the fallback. CPU export is no longer an exact reference. | Steve, 2026-10-18 |
| **Approved GPU architecture:** a hidden Electron renderer reuses Grade's renderer and shaders. Export resize and output sharpening join the shared GPU graph, after the creative look and before the final highlight limiter. Preset versions that share rendering reuse the same finished lanes. | Steve, 2026-10-18 |
| **Scheduling:** Grade first, then visible Library pictures (top-left first), then background export. GPU work yields between bounded submissions and shares one memory budget. Closing the last visible window cancels a batch cleanly; finished files stay. | Steve, 2026-10-18 |
| **Perceptual limits** (GPU against CPU measured before encoding since 2026-11-16; encoding fidelity checked separately, see November 16) for GPU against CPU, Proof against export, and Library picture against export: SDR ΔE 2000 and HDR ΔE ITP (BT.2124), per image and per lane, mean below 1.0, 99.9th percentile at or below 3.0. No per-pixel maximum. Include grain and local adjustments. | Steve, 2026-10-18 |
| **HDR ceiling:** decode every Highlight Compression HDR export and reduced/full Proof, CPU and GPU. Accept initial peaks up to target + 1% unchanged and without a note; above that correct locally toward 97–100% of target. Refuse any file still above target + 1% after all rounds, preserving the existing destination. Library pictures are not checked after encoding. With Highlights off, the optional strict codec-limit check is unchanged. Supersedes the October 18–19 ceiling decisions. | Steve, 2026-11-14 |
| Each export result records which renderer made it and any fallback reason. | Steve, 2026-10-18 |
| GPU failure rule: each GPU route makes one attempt, then uses its CPU fallback. A second GPU try only for a temporary failure outside the work (preemption, memory held by other work, device lost or renderer restarting, contention timeout). A result that fails a validity or range check, a compile or validation error, a job too large for the card, or no GPU goes straight to the CPU. Master PRD philosophy 3, "When a GPU attempt fails". | Steve, 2026-11-06 |
| The Export page stays and grows. Two routes: the Export page and Quick export… with a preset. It must leave room for print settings and watermarks. | Steve, 2026-10-11 |
| Export presets carry every Export setting, typed sizes, a naming pattern and a sub-folder; one run can make several versions (for example HDR AVIF and SDR JPEG). Presets are JSON files in the `Export` sub-folder of the preset library. | 2026-10-17 |
| Proof does not need to carry export resize, output sharpening or metadata policy for now. | Steve, 2026-10-01 |
| Full encoded Proof carries selected export resize, output sharpening and frame inclusion, superseding the older finishing omission. | Photo framing brief, 2026-10-24 |
| Do not change encoders or gain-map maths without asking. A whole-image dimming correction for the ceiling was rejected (it failed the perceptual limits). | 2026-10-18 |
| **Proof: keep it simple.** Most users are unlikely to use Proof, so don't build complex code around it or work on its speed now. Fix it only if it is inaccurate or broken. **Export: make processing faster.** Speed up the export processing itself (encoding, ceiling checks, finishing, Denoise), not by reusing Proof results. [Export and Proof breakdown](../../technical/briefs/denoise-export-proof-breakdown-2026-11-20.md) | Steve, 2026-11-20 |
| **GPU export within memory.** After the identical-output CPU speed-ups, make the GPU export route fit the 4 GB app limit for large photos like the Sony (today it estimates 5.3 GB and is refused), so export can run on the graphics card. [Export speed plan](../../technical/briefs/export-speed-plan-2026-11-20.md) | Steve, 2026-11-20 |

## 5. Current state (October 18, 2026)

- November 20: The streamed GPU route is on by default only for native-size
  SDR JPEG with active Clean Grain Large, up to the tested 18.02 MP, with
  no geometry edits, frame, watermark or output sharpening. The CPU remains available
  by preference and as fallback. Other streamed JPEG cases remain opt-in;
  Sony Ultra HDR finished under 4 GB with Fine Grain and Clean Grain Small,
  but stopped on system memory pressure with Denoise off. Ultra HDR Proof
  still shares its export path. Encoders and gain-map maths are unchanged.
  [GPU memory and timing results](../../technical/briefs/gpu-export-memory-2026-11-20.md)

- November 20: CPU JPEG delivery uses a faster exact gain-map filter,
  reuses the SDR encoder inputs across eligible retries, and checks every
  decoded HDR sample in bands. Eligible SDR JPEG grades with Denoise use
  bounded finishing. Canon Clean Grain Large Ultra HDR fell from 48.03 s
  to 32.70 s with identical bytes. The highest measured after-run peak was
  3.382 GB across the completed native exports. [Export speed results](../../technical/briefs/export-speed-plan-2026-11-20.md#integrated-result)

**Built**

- October 22: Edge colour RAW source preparation uses the shared GPU worker
  before lens correction, including Grade import, project reopen/source reload
  and batch export opening. Export and Proof consume the selected source and
  retain their existing paired render, cache identity and encoding. Batch
  reconstruction keeps export priority and cancellation; hardware failure or
  unavailability uses the unchanged CPU reconstruction with an explicit reason.
  This adds no new delivery colour transform or tolerance.
  Focused DSC00264/IMG_3129 checks used saved Edge colour settings and GPU
  delivery: export and full-size Proof encoded identical files at 1024 pixels.
  With Highlights enabled at 1000 nits, decoded UHDR JPEG peaks were 996.76
  and 948.31 nits. Whole-photo and brightest-5% reconstruction comparisons
  passed the unchanged perceptual limits. Existing Library/Grade preview
  resize-filter differences remain documented in the import module.
- All output formats, settings, built-in and saved presets.
- Batch export: the Export page and Quick export…, presets with versions,
  naming and sub-folders, a background queue with Pause and Cancel,
  numbered names on collisions, per-file results. Exported and "Edited
  since last export" states feed the Library.
- Proof: reduced size (1,200 px) or full size, through the export pipeline.
  Full-size targets build one at a time. For AVIF and JPEG XL, Proof measures
  the gain range across the photo once and reconstructs a band of rows at a
  time for statistics and any pixels the tile encoder needs.
- Highlight Compression's target is mandatory after encoding on every HDR
  export and Proof path. The decoded brightest channel is checked even when
  the source is well below the target. Initial peaks up to 1% above target
  are accepted unchanged; local correction aims at or just below the target.
  Results still over the allowance fail without replacing an existing file.
  Guarantee HDR peak remains in Advanced
  settings, off by default, and additionally checks the 10,000-nit codec
  ceiling when Highlights are bypassed (Steve, November 14).
  Library pictures never run this post-encode check.
  Proof carries the same option and includes it in its cache identity; changing
  it invalidates the current Proof. No encoder or gain-map maths changed.
- The perceptual comparison helper (`delivery_colour.py`), with tests.
- A shared force-CPU delivery preference in Settings → Performance, and
  `HDR_FINISHER_FORCE_CPU_DELIVERY=1` (environment wins). Export, Proof
  through export, and saved-grade Library workers read the same policy.
  Preference changes apply to new work without an app restart.
- Export results now record `renderer` and `fallback_reason`; batch results
  retain and display them. Saved-grade picture results record them too.

- Step 2: hidden Electron renderer reuses Grade's shaders, stock tables,
  masks and Denoise. Finished film passes through GPU Lanczos resize,
  edge-aware multiscale output sharpening and the shared output limiter,
  then the existing encoders. Both lanes fall back together with a reason
  on unavailable hardware, allocation failure or render failure.
- Small decoded 96×64 fixture, resized to 72×48 with standard sharpening:
  HDR ΔE ITP mean 0.625 / p99.9 2.756; SDR ΔE 2000 mean 0.565 /
  p99.9 2.782. Both pass; decoded HDR peak 668.73 nits against 1000.

- Step 3: batch workers inherit the app-owned GPU queue. Compatible preset
  versions reuse one finished pair; per-photo GPU failure keeps the batch
  running on CPU. The existing Pause, Cancel, names and per-file results stay.
  Delivery submits one creative tile or 128 finishing rows at a time. Grade
  clients report resident memory against one shared budget; a new Grade render
  preempts delivery and releases its reservation before Grade admission. That
  photo falls back to CPU with the reason recorded. Closing the last visible
  window cancels queued/running batch work; completed files remain.

- Step 4: Proof encodes and inspects the same shared finished lane pair as
  export, with its renderer and fallback reason recorded. Matching full-size
  Proof and export reuse that pair, including the per-photo CPU decision.
  Concurrent requests serialize the render; the bounded session cache keys
  source identity, grade, locals, Denoise, white, finishing and force-CPU policy.
  Reduced Proof remains explicitly labelled and uses the same graph at its size.

- Step 5: saved-grade Library producers use the shared GPU graph for both
  lanes, including local adjustments, Denoise and delivery resize before the
  limiter. Visible queued pictures outrank background export, retaining the
  existing top-left request order. Single export and Proof no longer hold
  the old blanket Library pause while waiting for delivery. Results fill the existing gain-map disk
  picture cache; the cache version changes so old CPU pictures are regenerated.
  The artificial two-second wait after the quick reminder is removed. Library
  pictures also enforce enabled highlight targets after encoding; cache v6
  refreshes pictures made before this rule.

- **Sharing the GPU fairly (Claude, October 18, after Steve's first GPU
  batch).** In that batch the first four photos were rendered on the CPU
  ("A higher-priority delivery needs the GPU"), and the batch estimated about
  96 s per photo. Each newly queued visible Library picture interrupted the
  running export, and an interrupted export fell back to the CPU. A job
  waiting in the queue also fell back after 180 s. With the Library paused,
  the same batch ran at about 17 s per photo: about 10 to 12 s of GPU work,
  including transport, and 6 to 8 s of CPU preparation. Now:
  - a job interrupted by Grade or by a more urgent delivery goes back in the
    queue with its original queue time, and is never sent to the CPU for that
    reason;
  - the 180 s render deadline starts when the renderer claims the job, not
    while it waits;
  - jobs are chosen and preempted by priority lowered one step per 5 s of
    waiting, so a waiting export gets its turn within about 25 s;
  - batch export runs two photo workers at once (`HDR_FINISHER_BATCH_PARALLEL`,
    default 2), so one photo's CPU decode overlaps the previous photo's GPU
    render, and results keep photo order;
  - finished or abandoned spool directories are removed (after 2 and 30
    minutes), and spool roots from earlier launches are removed at start;
  - each GPU render logs `gpu_delivery_rendered` with its stage timings in
    `backend.log`.

- October 19, GPU RAW follow-ups parts 1–2: workers and the hidden renderer
  exchange source and finished pixels in job-owned OS shared RAM, retaining
  Blob uploads, metadata-spool cleanup, fairness and CPU fallback. Controlled
  disk/RAM replays have byte-identical encoder inputs and final JPEGs.
  Colour agreement is qualified before encoding, under the unchanged limits;
  the exact HDR ceiling is checked after encoding. The single requested
  repeat moved the bad values on DSC07061/DSC07072, attributed by Steve to
  his faulty RTX 4070 Ti VRAM. Previous SDR errors did not repeat. No hardware
  guards or workarounds were added. Original pairs remain available in
  `codebase/output/gpu-raw-followups/HDR-screen-pairs/compare.html`.
  Fast checks: 540 Node / 2311 Python passed (3 skipped); GPU and forced-CPU
  export/Proof smoke passed.
- Historical October 19 ceiling repair (policy superseded November 14): DSC07060 input is exactly 800
  nits, but gain-map reconstruction reached 1213.147. Independent direct
  libultrahdr decode and gamut conversion confirmed the measurement; the
  old default bypassed correction. The initial change made targets mandatory;
  Steve subsequently restored the October 18 optional policy above. The
  DSC07060 local correction remains available when explicitly enabled.
  Existing correction and encoders are unchanged. At 4000 px,
  GPU export and full-size Proof both peak at 797.075 nits; forced CPU both
  peak at 781.706. Each Proof is byte-identical to its export. GPU export
  took 31.64 s; forced CPU took 137.32 s (full RAW grade). Tests: 540 Node,
  2311 Python passed (3 skipped, 19 existing serializer warnings); focused
  encoder/Proof checks 65 passed, covering JPEG, AVIF and JPEG XL. The first
  real test driver's synchronous decoder blocked its network loop; after
  asynchronous inspection, the connection error did not repeat. No production
  retry or hardware guard. The HDR comparison page includes the ceiling pair.

- Historical October 19 optional HDR peak cost (policy superseded November 14), measured on disposable DSC07060,
  DSC07061 and DSC07072 copies at a 1000-nit target, reference white 203:
  Ultra HDR JPEG quality 95, 4:4:4, gain map 95/full, 4000 px long edge,
  no output sharpening. GPU delivery, already-open RAW sessions, one warm-up
  export per photo before the recorded off/on pair. These are steady-state
  export-request times, not batch throughput or cold RAW loading times.
  Existing 5% timing-noise allowance applies; one recorded pair per photo.
  Off averaged **5.12 seconds/photo** (4.97-5.33): exactly one encode and
  zero peak-check decodes on all three. On DSC07072, checking without
  correction took **7.71 seconds**, versus 4.97 off (2.74 seconds extra):
  one encode and one decode, peak 823.825 nits. On DSC07060, checking and
  correcting took **23.95 seconds**, versus 5.33 off (18.63 seconds extra):
  three encodes and three decodes, peaks 1469.477 -> 1082.640 -> 988.525 nits.
  The existing local correction is retained. On DSC07061 the dim-picture
  skip took **5.44 seconds**, versus 5.07 off: one encode, zero decodes.
  Its extra 0.38 seconds is the input-peak scan (measured 0.365 seconds),
  not unexplained timing drift. Decode and re-encode work dominate the
  option's extra cost; at that time turning it off removed them.
  Count/timing instrumentation was temporary and restored after measurement;
  no production counters, retries, encoder changes or hardware guards.
  The first setup assumed every sidecar contained a grade; DSC07061 has
  none, so the harness now uses its starting document. Warm-up also removes
  the first render/compilation cost from the recorded comparisons.
  Restoring the option exposed Proof discarding it; its request now preserves
  the switch, and Proof displays/caches any remaining-overshoot delivery note.
  Real DSC07060 opt-in export and full-size Proof remain byte-identical,
  both 797.075 nits against its saved 800-nit target. GPU and forced-CPU
  export/Proof smoke also pass (decoded peak 668.726 / 1000 nits).
  Validation: 541 Node passed. Full Python run: 2320 passed, 3 skipped,
  19 existing serializer warnings; its one failure was the old Proof request
  field-list contract. Updated that contract for the restored option and
  verified cache identity, conversion, per-version saving and cached notes
  (4 focused checks passed). Final ceiling/note checks: 17 passed, covering
  real JPEG, AVIF and JPEG XL export/Proof. The initial focused JPEG/JXL
  identity failures exposed Proof discarding the option; carrying it through
  fixes them. Real opt-in DSC07060, GPU/CPU delivery smoke and Advanced
  settings Electron checks passed, serially at 2560 by 1440. No push.

- October 20, GPU export speed part 1 and first encoding improvement: measured
  a three-photo 4000 px batch at 33.439 s (11.146 s/photo); full-size Maximum
  Fidelity DSC07060 export at 28.747 s, excluding 2.869 s to open the RAW.
  Encoding is the largest full-size stage (15.371 s). Two unchanged gain-map
  filter stripes now run concurrently with bounded scratch; JPEG writing
  remains serial. Isolated full-size filtering/repackaging fell from 7.766 s
  to 6.382 s, with complete repackaged files byte-identical on three badminton
  photos and the full-size single. These are encoding replays, not a new
  end-to-end claim. Neither the 5 s batch nor under-15 s single target is met.
  RAW preparation, GPU overhead and tiled finishing remain open. Validation:
  539 Node and 2275 Python passed (3 skipped); GPU/forced-CPU export and Proof
  smoke passed, including the existing perceptual limits and opt-in ceiling.
  Guarantee HDR peak remains optional and off by default (brief a3170de).

- October 20, GPU export speed (Claude, after Codex ran out of credits).
  Measured on six disposable badminton RAW copies, 4000 px Ultra HDR JPEG 95,
  4:4:4, full gain map, no sharpening. In a batch the GPU handles one photo at
  a time, so its turn sets the pace; most of that turn was waiting, not work.
  Changes, none of which changes an output byte:
  - the renderer reuses a "ready" answer from the scheduler for 0.1 s instead
    of asking before each of ~690 small GPU batches (~3 ms each);
  - without an authored SDR base the SDR lane reuses the HDR source upload
    (identical pixels) instead of fetching it again (~0.9 s);
  - finishing works in strips of about 4 M pixels instead of 128 rows, and
    the creative render submits four tiles per batch, as Grade's preview does;
  - the worker measures the full-size Denoise noise model before queueing,
    instead of the renderer waiting 2-3 s mid-turn for the same measurement;
  - three batch workers on machines with 16 GB or more (peak ~1.6 GB each),
    two below; `HDR_FINISHER_BATCH_PARALLEL` still overrides.

  | | Before | After |
  |---|---:|---:|
  | GPU turn per photo, mean | about 7.7 s | 2.7 s |
  | Six-photo batch | 72.7 s | 40.8 s |
  | Pace once the pipeline is full | 10.5 s/photo | about 5.2 s/photo |
  | Full-size Maximum Fidelity single | 28.7 s | 24.2-24.8 s |

  All six batch files were byte-identical to the "before" run. Two workers
  took 50.2 s, four 41.1 s (no gain over three). The batch is now limited by
  the workers' CPU stages (RAW preparation ~3.7 s, encoding ~4 s), and the
  single export by encoding (~13 s, mostly the gain-map filter and the
  external Ultra HDR tool). Four gain-map filter stripes instead of two saved
  only 0.6 s for more memory and were not kept. Each GPU job's turn is now
  logged as `gpu_delivery_turn` in backend.log, per lane.
  On Steve's card two full-size runs of the same code differed in 81 isolated
  pixels (faulty graphics memory); compare full-size runs by pixels, not bytes.
  Checks: 539 Node, 2277 Python (3 skipped); GPU delivery smoke (unchanged
  limits: HDR mean 0.625 / p99.9 2.756, SDR 0.565 / 2.782, peak 668.73 nits)
  and the DSC07060 ceiling check (GPU export and Proof 797.075 nits, CPU
  781.706, target 800) passed.

**Not built**

- No broad GPU-delivery accuracy or speed claim: Steve tests first. The
  per-photo time with the fairness changes is not yet measured.
- The about-1-second saved-grade update goal is not reached; the measured
  GPU RAW saved picture takes 6.71 s, with encoding largest.
- Creative rendering is tiled, but delivery finishing still needs full-frame
  scratch. Large sharpened originals can exceed the shared memory budget and
  fall back to CPU with that reason; unsharpened work reserves no sharpening scratch.
- Proof covers the three HDR formats only.

## 6. Open work, in order

**After v1 · Steve, December 15, 2026.** Revisit how Export and Proof choose
between CPU and GPU across hardware, RAW sizes, grades and output formats.
Measure total time to validated delivery and simultaneous memory pressure
for each option. Include the cost of unused HDR or SDR buffers and test
whether only the requested rendition can be prepared. Require matching
Proof, colour, peak and cancellation checks, accurate reporting and the
existing fallback rules before extending the Neo policy. See the
[memory follow-up](memory-and-caches.md#8-open-work).

**December 14 update.** V1-081 reopens export speed for normal RAWs on
minimum hardware. The October batch result below applies only to its
original machine and recipe. Retain the separate faster long-term targets.

**V1 scope (Steve, October 26, 2026):** batch-export metadata (item 3) is v1.
The rest of item 0 (full-size single export under 15 s, RAW development on
the GPU inside export, tiled finishing for large sharpened originals) is
after v1; batch export already meets its pace target.

**October 27 JPEG agreement: accepted for v1, deferred to v2 by Steve.**
Both renderers pass before encoding and miss finished JPEG limits; Steve
accepts the slight visual differences for v1. Preserve measurements and
unchanged tolerances for v2 encoding-quality work. The full-size RAW Proof
HDR mismatch was fixed November 8 (Proof now shares the export's render); the
independent November 11 GPU exports and full-size Proofs were byte-identical,
including different admission caps (`tests/gpu-delivery-repeat.js`, recorded
above). Run-to-run difference is no longer a reproduced open defect. The
historical November 8 discrepancy has no confirmed cause; retain that evidence
and the existing release regression, without claiming a rendering fix.
No pixel change.

0. **GPU export speed, end to end** (Steve, October 20: before the live
   recorded test session). Brief:
   [codex-brief-export-gpu-speed-2026-10-20](../../technical/briefs/codex-brief-export-gpu-speed-2026-10-20.md).
   Batch pace is now about 5.2 s/photo (target 5 s) and the GPU turn 2.7 s;
   see the October 20 entry above. Still open: the full-size single export
   (24 s against under 15 s), which is now mostly CPU encoding; export RAW
   development on the GPU (the CPU workers, not the GPU, now set the batch
   pace, so this may now pay off); tiled finishing for large sharpened
   originals (an unqualified version is in Git stash `424d7e0`).
1. **GPU delivery.** Brief:
   [codex-brief-gpu-delivery-build-2026-10-18](../../technical/archive/briefs/codex-brief-gpu-delivery-build-2026-10-18.md).
   Steps 1–5 implemented. Steve to try one badminton export, a small batch,
   Proof, and a Library grade paste. Real-photo responsiveness and the broader
   perceptual comparisons remain unqualified under the light-testing brief.
   - **Done October 19 (Steve approved):** send the
     GPU delivery pixel upload (`frontend/gpu-delivery.js`, about 70 MB
     per saved-grade picture) as a `Blob` instead of a plain buffer. Test
     runs only: the plain buffer is copied into the test tool's debugging
     connection, which drops past 256 MB and closes the app mid-test
     (details in `codebase/tests/release/README.md`). Users are not
     affected. It touches the export and Proof path, so its export and
     Proof checks run with the rest of the release check, plus a check that
     the backend receives the same bytes and the hand-off time is unchanged.
2. Replace the old file-side parity allowance (`target × 1.01 + 1`) with
   the zero-upward-allowance check, once GPU delivery exists.
3. **Built October 27:** bundled ExifTool, reusable title/caption/creator/
   copyright templates and explicit location/serial/owner privacy options.
   All six formats share the staged write and protected-content check. See the
   October 27 status above; macOS/Linux packaging awaits CI execution and
   Steve's on-screen HDR acceptance remains manual.
4. AVIF gain-map denoise: only if a corpus shows a net benefit.
5. **Export memory qualification after Steps 0A–6.**
   Before the memory changes, the 42 MP Sony Profile A export worker peaked
   at 5.9–6.2 GB on the MacBook Neo. The staged route subsequently peaked
   at 1.655 GB for the whole app with the same photo open in Grade and
   matched the golden file's SHA-256. Remaining work includes the timing
   gate, Windows qualification and the remaining large-source formats.
   **Scan Sharpening seams fixed November 25.** Basic CPU strips read the
   neighbouring rows Scan Sharpening needs (up to three per side), inside
   the existing strip budget. No delivery path is rerouted to a whole-frame
   grade. A slanted edge crossing strip boundaries matches the whole-frame
   HDR and SDR results at native and resized output sizes. On the MacBook Neo,
   a headless 42.4 MP Sony RAW with Scan Sharpening gave byte-identical Ultra
   HDR JPEG export and full-size Proof at native size and 4000 px, with
   3.16 GB peak across the backend and encoder helpers (4 GB limit).
6. **Later options from the November 23 export-speed work** (recorded, not
   built):
   - Share Film Grain between HDR and SDR: about 15 s on Profile A, but it can
     change the exported bytes.
   - Run the spatial creative stages after resizing to the 1920 px output:
     most of the remaining wait, but it changes the look. Steve's call.
   - GPU Grain delivery: Clean Grain is under 10% of this wait (5.7 of about
     100 s), so it cannot make the whole wait about 50% faster.
   - Film stock (22 s, already on the CPU pool) and tone and colour (12.5 s,
     a dozen small steps) are the next largest stages; both need
     algorithmic work rather than more threads.
   - Windows trim loop: the desktop guard is shared, but Windows'
     private-commit headroom during an export needs checking on the PC.

**Ideas (not scheduled)**

- **Speck detector for GPU output** (Steve, October 19, 2026). Steve's RTX
  4070 Ti has faulty graphics memory that leaves bright orange/red specks in
  some exports (also in Resolve and Affinity), and one GPU RAW test picked up
  a garbage value from it. A cheap check could look for isolated pixels far
  brighter or more saturated than their neighbours, then re-render or fall
  back to the CPU. Risk: flagging real specular highlights, stars or LEDs.
  Not planned for now; Steve will test on a healthy MacBook.

## 7. Detail and history

- Full October 18 policy text, metric definitions and the encoder finding:
  [HDR_Finisher_PRD_v1.2 section 11d](../archive/HDR_Finisher_PRD_v1.2.md)
- Planning brief (superseded by the build brief):
  [codex-brief-gpu-export-2026-10-18](../../technical/archive/briefs/codex-brief-gpu-export-2026-10-18.md)
- Batch export build: [codex-brief-library-paste-and-batch-export-2026-10-17](../../technical/archive/briefs/codex-brief-library-paste-and-batch-export-2026-10-17.md),
  mock-up `../export-wireframes/index.html`
- Proof as the accurate fallback (October 1):
  [Viewport_Bounded_GPU_Preview_PRD section 3](../archive/Viewport_Bounded_GPU_Preview_PRD_2026-10-01.md)
- User guide: [export](../../user-guide/export.md), [proof](../../user-guide/proof.md)
- Known limits: [known limitations, export and proofing](../../known-limitations.md)

October 19, RAW follow-up part 4: Library RAW reservations now join Grade
and delivery in the same scheduler, including Grade preemption and delivery
queue ageing. Large sharpened originals still exceed the budget: the six
full-frame float scratch images need tiled resize and sharpening with filter
overlap, multiscale passes and matching boundaries before that can change.

## 8. Photo framing — requirements recorded October 24, 2026

**Status:** built and validated October 24, 2026. Controls, attached viewers,
per-photo persistence/history, GPU/CPU export composition and encoded Proof are
connected. The JPEG boundary comparison is resolved without relaxing tolerances.
[Completed photo framing brief](../../technical/archive/briefs/codex-brief-photo-framing-2026-10-24.md).
This section owns framing requirements across Grade, Library, Export and Proof.

**Steve's requested behavior**

- Grade's current **Frame** button becomes **Background**, retaining its
  existing viewer-surround controls. A new **Frame** button opens photo-framing
  controls with separate color pickers and thickness controls for both layers.
- Layer order is **photo → Frame → Border** (Steve confirmed October 24).
  Each layer is outside the previous one; neither covers photo pixels.
- Offer both **percentage (%) and pixels (px)** for each layer's thickness
  (Steve confirmed October 24). Convert on unit changes so the current visible
  width stays the same, apart from pixel rounding.
- Thickness reference and scaling (Steve approved October 24, initially to try):
  both layers use the cropped photo as their reference. Percentage is measured
  against its shorter side; px means cropped source pixels. Both scale with
  the photo at export, preserving proportions across output sizes. Switching
  units preserves visible width, apart from pixel rounding. Make the source-pixel
  meaning explicit in Grade and Export. This rule can be revised after use.
- Storage (Steve approved October 24): save one framing record per photo in
  the edit document, shared by HDR and SDR, with project/sidecar persistence
  and undo/redo. Each preset output version independently stores whether to
  include that photo's frame; it does not copy the colors or widths. Changing
  the photo's frame affects every output version that includes it.
- Starting defaults (Steve approved October 24): framing off for new/default
  photos; when enabled, white Frame at 5% and dark Border at 0.25%. Export with
  frame defaults on, so authored framing exports as shown. All remain editable.
- The photo frame is attached to the image and follows pan/zoom. It is distinct
  from the stationary viewer background. SVG is a candidate for efficient live
  display; export must compose actual pixels.
- Export gets an **Export with frame** toggle. Export size includes the
  photo, Frame and Border (Steve confirmed October 24). Framing must be
  consistent in the authored HDR and SDR renditions and in encoded Proof.
- Show framing in Library and Export single-image modes if it can use existing
  shared viewer paths without a substantial redesign. Export single-image
  mode reuses the Grade preview stage; its grid uses Library tile drawing. Grid/thumbnail framing is not
  required by this request.
- Credit **Pedro C. Silva / BorderMuse**, retain the full MIT notice, and keep
  public README and third-party documentation accurate about what is built.

**Rendering behavior**

SVG rectangles draw the attached viewer layers; the existing GPU delivery graph
composes export pixels, with CPU fallback. Display both photo and final canvas dimensions.
Keep framing out of photo analysis, crop and creative grading calculations.

Outer shape (Steve approved October 24): each layer has one thickness, equal on
all four sides. No independent outer aspect ratio, per-side widths, Lightroom
thickness scale or white-only restriction in this first version.

**Imported foundation**

The unchanged Python reference and 20 measured cases are from BorderMuse
revision `83abc8e6594529867c044dabd350ddbe26b6fa59`, MIT, Copyright (c) 2026
Pedro C. Silva. HDRF owns its two-layer extension. Public attribution, vendored
source/fixtures and license copies remain intact; both packaging specifications
include the license files.

**Built October 24**

Framing belongs to the shared edit document and round-trips through projects,
sidecars, virtual copies and grouped undo/redo. Composition edits retain creative
and RAW caches. Source/output rectangles use exact decimal half-up rounding and
complete-canvas sizing, retaining at least one photo pixel at tiny sizes.

Grade's former Frame control is Background. The new Frame controls author both
layers' colors, visibility and %/source-pixel widths with unit conversion. SVG
rectangles follow Grade and saved Library single-photo pan/zoom. Fit includes the
assembly; 100% retains photo-pixel mapping. Crop/draft geometry hides the mats.
Analysis and editing remain in photo coordinates; grids/filmstrips are unframed.

Each export version persists Export with frame. Photo resize/sharpening and the
existing limiter precede flat mat composition. GPU strips account for canvas
memory and texture bounds and retain CPU fallback. SDR colors are linear sRGB;
HDR colors are ACEScg at reference white with the existing ceiling. Full encoded
Proof includes selected output size, sharpening and framing, superseding the
older finishing omission. Reduced Proof scales native authored widths; delivery
and Proof cache identities include framing and inclusion.

Steve authorized investigation and changes to JPEG encoding/gain-map handling on
October 24. Framed Ultra HDR JPEG uses a full-resolution, maximum-quality gain
map, calculates against the decoded JPEG base, and protects mats plus the filter
halo from gain-map denoising. Photo interiors retain denoising. This prevents
JPEG edge compensation being blurred away. Export help and delivery notes disclose
the map policy; the photograph's JPEG quality remains selected by the user, and
the saved version settings are retained. Framed JPEG files can be larger. The
unframed encoder path retains its prior bytes for both captured render pairs.

**Scope boundary**

Export single-image mode uses the live Grade preview and current framing; the
selected version controls inclusion. Batch uses the last saved complete grade
and retains its unsaved-change notice. A separate saved-grade preview needs its
own preview owner/cache and lifecycle for every creative edit. That broader
viewer redesign remains outside this brief's shared-path allowance.

**Validation**

603 Node checks and 2,539 Python checks pass, with three Python skips. Real
framing controls, Escape, undo/redo, Fit/100%, saved Library display, all six
GPU/CPU delivery formats, per-version inclusion and batch persistence passed.
Full HDR Proof/export bytes match; decoded dimensions, flat SDR colors, HDR
ceilings and perceptual limits pass. The formerly failing 90 × 66 framed JPEG
now has HDR mean 0.549 and p99.9 2.440 against the unchanged <1 / <=3 limits,
including an explicit half-size/95-quality map request resolved by the disclosed
protection policy. Boundary protection is covered across one-row and larger
stripes. Grade/Library screenshots were reviewed.

All 14 applicable export/Proof checks were attempted across the capped area run
and focused completions: 11 passed, including the revised Proof finishing check.
The ceiling check passed on retry after a CPU request timeout. Three unrelated
failures remain: export-file-browser-interaction (hidden chroma control, also
recorded before framing), library-export-menu (existing selection failure and a
file-lock retry), and edge-colour-raw (invalid GPU source diagnostic, currently
an Infinity literal in generated WGSL). GPU edge-colour and HSL checks pass.
All three protected project hashes are unchanged. No tolerance was relaxed;
no push or installer build.

### October 25: export snapshot lock order

Export photo snapshots acquire the session lock before the Library lock, matching
grade saving and status. This prevents an export-folder lookup from deadlocking
with grade status and blocking other session work. Rendering and framing output
are unchanged. A disposable-data concurrency regression covers the overlap.


### Use the whole machine — October 25, 2026

Ultra HDR retains its two-stripe scratch allowance and three independent gain-map channels, bounded by available logical CPUs. No arithmetic, writer order, encoder settings, Proof processing or output pixels changed. Full limits, scratch timings and validation are recorded in
[Photo Library Part A](photo-library.md#part-a--use-the-whole-machine-october-25-2026).

### November 4 — Export preview presentation

Export preview no longer exposes the duplicate batch header under the viewer
toolbar. Its Grid action moves into the preview toolbar and returns to the
batch header in grid view; grid/preview switching remains available. The preview
status dock now shows the Ctrl/Shift/reset/type legend, with neutral keyboard
focus and adjacent message actions. This changes presentation only; export
settings, delivery and Proof pixels are unchanged. Verified with the focused
real-Electron Control Panel review in all three themes.

## November 6: Export interface polish

Photo, version and file counts agree with singular/plural quantities. The
repeated footer count is hidden; the footer explanation retains saved-grade
and HDR-skip notices. Destination paths are available on hover. This is UI
copy only: no export settings, rendering or output files changed. Grouped
fast checks and review captures cover this work.


UI polish validation: singular Export summary behavior passes in the app;
all 816 JavaScript checks pass. No output/Proof route was changed or GPU
qualification required. Three-theme screenshots are in the shared UI review.


## November 6: UI polish round 4: switches

Export with frame and Prevent enlargement are plain settings rows. On
switches have a light knob in every theme; track materials remain unchanged.
This changes controls only, with no output or saved-setting changes.
Validation is grouped at the end of round 4 in the Desktop module PRD.

Round 4, section 3: the empty batch message is centred in the available
batch area below the header, in both Grid and Preview. The empty grid no
longer takes the space above it. Validation is grouped with round 4.

Round 4, section 4: unavailable Export actions use a neutral grey plate and
muted label; enabled primary actions retain the accent. Availability logic and
export delivery are unchanged. Validation is grouped with round 4.

Round 4, section 6: the original-size choice reads `Original (cropped)` so
its full meaning fits the Resize field. Only its label changes.

The Resize choice omits the decorative Web Default suffix to keep the full
size label visible; advanced-format default annotations remain in place.

## November 8: export log placement

The export log (progress, Pause/Cancel, results, Show in Explorer) sits at
the bottom of Export Settings, under Advanced settings, so it no longer
covers the batch or the histogram (Steve). The shared status bar shows
"Exporting N of M" while a batch runs, from any page, then "Export
finished". The Library footer's Activity button says "Exporting N of M".
UI only: no output or settings changed.

## November 11: unused browser observation storage retired

Removed the uncalled browser-evidence HTTP endpoints, their private store,
and record models. The current frontend, desktop, tests and listed drivers
never called these routes; the sole store round-trip unit test was removed
with the store. Old `delivery-proof-evidence.json` records are no longer
consumed; no saved photo or test projects are affected. Encoded Proof,
reconstruction, file serving and export pixels/files are unchanged.

November 13, 2026 - Steve: one shared status and shortcuts bar on every page. Export and Library place it above their own footer. Export progress includes Pause/Resume and Cancel icons after the progress bar, using the existing export controls. Export Batch also shows a non-empty selection count. Implementation is in the working tree, awaiting commit and visual approval.

November 15, 2026: Export Presets header actions use the component-sheet panel-control size for both menu and collapse. The Tabler collapse mask is centred in a grid, overriding the legacy Metadata flex layout.

### November 27, 2026: Unified scrollbars and status borders

Proof settings, single and batch Export settings and the batch lists and
grid use the shared Library-style 15 px scrollbar. The upper Proof and
Export status rows use the same top hairline as the other workflows.

**December 6 update.** Proof and Export settings keep the painted track and
hairline even when the pane fits. The native thumb and arrows appear only
when it scrolls. Batch Export's inner settings pane owns the track, not the
outer sidebar. Batch lists and grids retain their overflow-only lanes.
