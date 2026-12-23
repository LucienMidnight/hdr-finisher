## December 23 — Native Film source admission

Admit the [smaller Clean Grain upload](preview-and-gpu.md#december-23--native-clean-grain-input-for-film-look)
at its actual size. Charge retiring textures until their fence finishes.
Recheck the full request if the split pass cannot use the smaller one.
[Neo replay](../../technical/performance-table.md#december-23-2026--smaller-native-clean-grain-uploads-on-the-neo)
passed under normal pressure. On December 23 Steve [deferred the
V1-115 warning check](../../technical/briefs/v1-stabilization.md#december-23--v1-115-warning-check-deferred)
to v1.1. The earlier reserve failure remains on record. Keep the 2 GB
reserve and all runtime checks. Investigate any new breach.

## December 23 — Compact Clean Grain zoom

[Native Clean Grain](preview-and-gpu.md#december-23--clean-grain-fit-picture-during-native-zoom)
uses the same Fit buffer retirement and accounting as Deep Clean.
The [Neo replay](../../technical/performance-table.md#december-23-2026--clean-grain-native-zoom-and-the-neo-reserve)
saved 66 MB of live GPU resources on the first zoom. The first pan
still crossed the reserve before the desktop received the warning.
The subsequent decision above covers this warning check.

## December 23 — Compact Deep Clean zoom

The [native remap](denoise.md#december-23--deep-clean-during-sony-upload-and-native-zoom)
keeps the largest input footprint in the existing tile allowance.
Charge [retired Fit buffers](preview-and-gpu.md#december-23--deep-clean-fit-picture-during-native-zoom)
until submitted GPU reads finish. Count the retained finished texture once
and charge three new core textures plus any required detail and spatial
buffers to return to the same size. Keep the system reserve, GPU and app
limits unchanged. V1-120 still crosses the reserve at warning.

## December 22 — Library RAW previews

Keep the full camera reservation, import and system reserves and corrected
DNG exclusion. [Bayer preview strips](photo-library.md#december-22--camera-raw-preview-memory)
reduce actual temporary GPU storage within that reservation. On completion,
discard the transferred source after all users finish. For transfers of
at least 64 MiB also collect dead buffers before returning, as in the
upload worker. The sharp cache allowance still applies to a decoded source
explicitly retained for retry. A completed 509 MB EXR previously fell just
below the sharp cache threshold for cleanup.

[Selected photo priority](photo-library.md#december-22--selected-photo-priority)
changes which Library development waits. Keep the entire outstanding
grant charged until the background work releases it, including time
spent reaching a safe stopping point.

## December 22 — Hidden delivery window

Tiled delivery omits the display copy. On unified-memory machines up
to 8 GiB the hidden worker also collects spent upload buffers after
each 96 MiB acknowledged across the native Ultra HDR JPEG direct RGB
transfers. This is a cleanup interval. Keep the same admission estimates,
job-end collection, cache limits and system reserve. [V1-118](../../technical/performance-table.md#december-22-2026--sony-delivery-memory-on-the-neo)
passed both Sony checks at normal pressure. Verify both again when
macOS naturally reports a warning.

## December 22 — Resized SDR source admission

The [approved wait](export-and-proof.md#december-22--memory-between-hdr-and-sdr)
rechecks the native stream estimate with the same working set and
reserve of at least 2 GiB or 15% of host RAM, whichever is larger.
A missing reading cannot clear a measured refusal. No reservation or
cache grows. The separate 2 GB system floor still failed during HDR
work on the [Neo](../../technical/performance-table.md#december-22-2026--resized-sony-sdr-memory-wait).

## December 22 — Library linear DNG preview admission

Steve approved the same fresh host reading and import reserve for a
preview that needs the full linear DNG decoder as for full detail.
Keep the greater of the import peak and the existing Library charge,
including the full GPU reservation on unified memory. The host reserve
is separate from the application charge. Keep the qualified reduced
read, final decoder preflight and all limits. See [V1-129](../../technical/briefs/v1-stabilization.md#december-22--v1-129-linear-dng-previews).

## December 21 — Desktop memory freshness

The desktop memory endpoint shares one sampler. A routine poll gives
the current pressure and reservation report up to 50 ms before using
the last complete report. It uses the existing process census. A
request to measure freed memory must get an actual fresh census even
when a routine poll is underway. Coalesce concurrent refreshes and
keep the existing 500 ms deadline. This can recover one polling
interval. It cannot prevent the first low that precedes an OS warning.

Library holds the unspent portion of a grant against both the app and
system checks. The scheduler's existing measured peak remains an
estimate of consumption. See the [Neo checks](../../technical/performance-table.md#december-21-2026--shared-memory-checks-on-the-neo).

## December 21 — Host room for new work

On unified memory a new backend reservation must fit both the remaining
app allowance and the available system memory above the Library floor
(larger of 2 GB and 10% of physical RAM). Apply outstanding reservations
once against each limit. Keep stricter codec preflights, the minimum
required working set and existing lease renewals. If the host reading
is unavailable, the existing app check and route preflights still apply.
An 8 GB test profile can exercise this policy on another platform.

Use spare host room for optional Grade read-ahead, background Fit
storage and extra zoom levels. Count graphics growth since the census
and existing reservations. Keep the normal foreground graphics checks.
A required filtered source or paired 1024 guide can be expensive to
rebuild even when it may not evict other work. Treat those independently
from optional prefetch. The [rejected trials](../../technical/performance-table.md#december-21-2026--shared-memory-checks-on-the-neo)
missed a whole drag or repeated sensor filtering. No change to pressure
signals, existing limits, delivery route selection or pixel math.

## December 21 — Compact Grade reservations and view changes

On a shortfall, let submitted GPU retirements finish and recount before
evicting anything else. Keep live owners charged. Refresh a short app
census even if there is nothing left to evict. Retain the separate GPU
and app limits and the system reserve. A rate-limited pressure request
can now find a newly idle source proxy even at unchanged total bytes.

Compact Clean Grain can retire a missed, unshared input window before
allocating its replacement and an unpinned prepared window of the same
photo and lane when the next one needs its slot or space. Keep shared
levels, current presentation and other readers safe. Compact Deep Clean
[releases developed inputs](denoise.md#december-21--deep-clean-core-lifetime-on-the-compact-grade-profile)
after use. See [measurements](../../technical/performance-table.md#december-21-2026--clean-grain-window-replacement-on-the-neo).
Natural warnings remain a separate risk.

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

## December 21 — Intermediate Clean Grain

On the 8 GB Neo use the compact Fit reconstruction workspace for
Clean Grain viewport reductions too. They can hold both the previous
picture and a native source window. Keep the existing overlap and
source halo, all tap locations, output rectangles, HSL companion
and delivery paths. No change on larger hosts. [Measurements](../../technical/performance-table.md#december-21-2026--intermediate-clean-grain-on-the-neo)
still include a failed reserve at a natural warning.

## December 21 — Batch Lensfun overlap

For ungraded batch RAWs on unified-memory machines up to 8 GiB,
write a large Lensfun output into the job's existing source spill.
Use the 256 MiB spill threshold and check disk space first. Finish
normalisation before flushing and reopening the same file read-only.
Retain normal spilling for copies and changed views. Close maps
before deleting scratch. Keep session sharing, saved grades, other
machines and all limits unchanged. [Neo incident and source checks](../../technical/performance-table.md#december-21-2026--default-raw-remap-on-the-neo).

## December 21 — Large resize scratch

Keep the existing GPU and host reservations. On the 42 MP portrait
the full unpacked texture used 678 MB. The [resized delivery](export-and-proof.md#december-21--bounded-native-unpack-for-resize)
uses a 67 MB strip instead, keeping the 339 MB creative capture until
the horizontal resize finishes. During that pass the net allocation
saving is 272 MB. The original pre-SDR reserve failure remains evidence.
Do not add texture sizes to the Apple silicon process census.

## December 21 — Grade memory on Apple silicon

The CPU and GPU [share physical RAM](https://developer.apple.com/videos/play/wwdc2020/10686/).
Avoid uploading data for a view whose filtered tiles are still
available. Release idle Film Grain data before replacing it when
none of its pixels can be used. Keep work in flight charged until
GPU completion. [Neo measurements](../../technical/performance-table.md#december-21-2026--native-grade-allocation-overlap-on-the-neo)
cover the first view, new area and return trips separately. The
smaller upload chunks trial did not reduce the first-pan peak.

Use [process footprint](https://developer.apple.com/videos/play/wwdc2024/10173/)
across the app for the app limit. Avoid adding the GPU resource
ledger again to the measured footprint. Apple's [memory pressure](https://support.apple.com/guide/activity-monitor/view-memory-usage-actmntr1004/mac)
accounts for swap activity, wired memory and file caches as well
as free memory. Keep pressure notifications and current VM pressure
alongside the app's reserve estimate. Neither estimate guarantees
the next allocation will succeed. A warning can arrive after the
first low sample. Protect visible tiles on reclamation.

Scaling remains as agreed on November 22. The app defaults to 4 GB
on macOS and 6 GB on standard Windows (16 GB Windows minimum).
Extra installed RAM allows a larger limit in Settings. GPU work
also needs measured graphics headroom. Batch export defaults to one
photo worker below 16 GiB or when RAM is unknown, three at 16 GiB
and above. CPU work can overlap while GPU delivery stays serial.
This review did not change those policies or measure batch speed.

## December 21 — macOS memory warnings

At every existing desktop memory poll, take the stronger of current
kernel VM pressure and the process dispatch notification. Use the
same kernel reader as resource preflight. An unavailable or malformed
reading leaves the notification in force. Keep the existing pressure
levels, reserve calculation and trim cooldown. [Three missed polls](../../technical/performance-table.md#december-21-2026--neo-pressure-relay-and-delivery-checks)
would now request one trim. [Two live warnings](../../technical/performance-table.md#december-21-2026--grade-memory-incidents-on-the-neo)
triggered reclamation. Both crossed the reserve before the desktop
received the warning. The 2 GB requirement remains open for V1-115.

## December 21 — Releasing the raw zoom region

At 100% in Grade, reuse the packed Clean Grain tiles read by the
last complete draw of that region. Keep only the tile identities.
All must still be ready and the current plan must independently
cover every pixel it reads. A miss reloads the original. Evict the
redundant raw region once its readers have finished. Preserve the
Fit source, existing cache shares and pressure policy.
[Neo measurements](../../technical/performance-table.md#december-21-2026--native-source-reuse-on-the-neo).

## December 20 — Temporary Detail inputs during a drag

For tiled Grade with a separate Film pass, charge the two input planes
together as one RGBA16F texture per batch, 16 bytes per retained pixel.
The whole set must fit within the existing Detail share and available
headroom. Skip it under memory pressure or if a texture would exceed
device limits. Only validated, completed writes can be reused. Release
the temporary entries at gesture end. A miss uses the regular calculation.
[Neo measurements](../../technical/performance-table.md#december-20-2026--native-texture-drags-on-the-neo).

## December 20 — Shared Clean Grain image for Bloom and HSL

Use one existing reduced-picture slot for the shared guide. The charge
is 16 bytes per pixel, about 11.2 MB for 1024 × 684. Fit and eligible
zoom levels have first claim. Reserve the packed overlap and enlarged
strip scratch before loading any pixels. Release the overlap with the
strip textures. Refusing this optional plan must leave the original
Fit path available. Keep the existing cache shares, upload slots and
pressure rules. [Neo memory checks](../../technical/performance-table.md#december-20-2026--shared-clean-grain-image-for-bloom-and-hsl).

## December 20 — Native Grade viewport on the Neo

The compact Clean Grain profile limits speculative pan coverage at
native resolution. One trailing request avoids constructing intermediate
views that are already obsolete. Keep complete source tiles and reuse
their overlap. No change to memory limits or pressure classification.
The [19-step replay](../../technical/performance-table.md#december-20-2026--grade-fixes-on-the-neo)
still crossed the system reserve. V1-115 remains open.

## December 20 — Fit and tiled Film Grain

Within the same 96 MiB Film cap, drop idle checkpoints when their
replacements are committed to preparation. Keep pinned work charged.
Prefer a full grain atlas only if it fits alongside the other view.
A missed interactive Fit draw can populate the same compact knot memo
as a tiled draw. Use the normal validation and queue fence before reuse.

## December 18 — Releasing native Library buffers

[V1-103](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#december-18--native-gpu-buffer-release).
After destroying the previous photo’s native planes, submit an empty
batch on their GPU queue and request completion. This lets the GPU
release their memory even while the next photo is decoding on the CPU.
Continue to charge measured memory and apply all admission checks.

## December 18 — Drawing stored DNG detail

For a full-size DNG with a separate SDR reference in the on-disk
scene, expand only the requested rendition. Cache accounting observes
the arrays already loaded. It must never load a second one. A second
rendition or a peak search can still request the other pixels. Drop
the previous short hold before building a different native frame.
Keep active draws alive. See [V1-101](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#december-18--dng-detail).

## December 18 — DNG full detail admission

[V1-100](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#december-18--dng-detail).
Steve approved waiting for native CPU DNG import to fit. Read the
decoder’s header estimate before admission. Keep the larger of the
CPU estimate and import peak. Apply the stricter host reserve separately
from the app charge, including when admitting other work during import.
Wait for a fresh reading. Keep the decoder’s own final safety check,
normal handling of unknown sizes and invalid files, and the existing
screen and GPU paths. The embedded half-float SDR rendition stays
compact on its way to full-size Library storage.

## December 18 — Native HEIC on unified memory

[V1-099](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#december-18--native-heic).
Steve approved applying the December 14 transfer calculation to full
detail for .heic files with known dimensions and the full 52 bytes per
pixel decoder estimate. Allow for RGB and an equally sized SDR reference
at 24 bytes per pixel combined. The decoder, two transfer copies and
one copy plus the full GPU estimate are separate stages. Keep both
transport allowances, the GPU reservation throughout and the 2 GB
system reserve. The source stream must close before GPU allocation.
A screen grant cannot be used for detail or vice versa. Discard native
inputs after upload and request collection before the preview save. A yielded job must obtain complete samples again.
Other native formats and unknown sizes keep their previous admission.

## December 18 — Full detail after switching photos

[V1-098](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#december-18--neo-zoomed-navigation).
Steve approved one fresh check after 500 ms if the last memory reading
would block selected detail before source work. Keep the 24 bytes per
pixel plus 65,536 bytes estimate. Never subtract the previous photo's
reported allocation from measured use. The released memory may still
be charged to the process. Keep the 3.4 GB target and 4 GB ceiling on the
Neo, 5.4 GB and 6 GB on default Windows, plus all source and system guards.

## December 16 — Windows Proof memory investigation

V1-015. [Canon controls](../../technical/performance-table.md#december-16-2026--windows-canon-proof-memory)
show that the main process can hold several full image uploads while
the next job runs. Count these bytes and the GPU process's private commit.
Keep both readings, the original 6.810 GB failure and the existing limits.
[Consecutive saves and recovery](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#v1-015--windows-transfer-reliability)
on the same Canon lowered the sampled peak from 5.984 to 4.107 GB in
the 32-row trial. The extra wait was 14.11 s over 12 exports and two
Proofs. Steve approved integration. Two SDR socket connections then failed.
The [direct HTTP candidate](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#v1-015--windows-production-transfers)
reached 4.014 GB over six actions. Qualification is paused. Keep both clocks
for any shipping check, including the memory held by each process while
its successor works. No change to renderer choice, pixels or fallback.

## December 15 — Compact Clean Grain Fit on smaller Neo photos

V1-089. A 24 MP Canon triggered a reserve failure at Fit after a
50 MP Sony. On the 8 GB Neo use the existing native 512 px tile
workspace for split Clean Grain in Grade even below the large-photo
cache threshold. Keep optional zoom preparation, HSL guides, source
coverage, reconstruction, cache shares and delivery unchanged.
[Canon agreement and six edits](../../technical/performance-table.md#december-15-2026--compact-clean-grain-fit-on-macbook-neo).

## December 15 — Open Grade memory measurement on the Neo

V1-085. The macOS full-size JPEG XL Grade journey verifies the delivered
file on disk. Limit duplicate inspector storage for downloaded pixels as
well as uploads. The desktop still transfers and validates the entire
photo. Keep the independent app census, both host estimates, existing
pressure rule, 2 GB reserve and both edits. Preserve the [earlier
failures and trials](../../technical/performance-table.md#december-15-2026--grade-debugger-storage-on-macbook-neo).
The separate [20-photo default run](../../technical/performance-table.md#december-15-2026--paired-20-photo-reserve-check-on-macbook-neo)
passed with both readings above reserve. V1-083 has no established cause.

## December 15 — Tiled GPU Clean Grain for v1

The [Neo delivery path](export-and-proof.md) reserves the GPU working
set together with the existing 160 MiB host workspace and the entire
padded half-float RGBA upload in case Electron retains the bodies.
The Sony host allowance totals 569,042,944 bytes. Recheck the live app
census at admission, renew while rendering and release on completion or
cancellation. Only one section is in transit. Store the checked source
in existing charged full-size scratch. Do not enable the 4,709,860,608-byte
full-frame plan. All app, GPU, disk and system reserve rules stand.
Send mapped byte views directly, without retaining Blob objects. On
the two affected desktop drivers, use the existing profiler setting to
avoid making extra copies in DevTools. App transfer, observer and limits
are unchanged. Keep [both failed Grade observations](../../technical/performance-table.md#december-15-2026--integrated-clean-grain-on-macbook-neo).
The [production queue](../../technical/performance-table.md#december-15-2026--six-production-clean-grain-exports-on-macbook-neo)
kept the reserve through two passes of three originals. Both Sony
peaks came during RAW development. Keep the earlier default Sony
failures under V1-083 and capture both readings on future runs.

## December 15 — Independent desktop memory observation

The [Neo batch diagnostic](../../technical/performance-table.md#december-15-2026--sony-desktop-memory-on-macbook-neo)
records both host estimates and readable outside footprints alongside the
app tree. The pressure-dependent reserve remains authoritative. Partial
outside readings cannot establish a cause. Retain the earlier failures.
The [six Clean Grain workers](../../technical/performance-table.md#december-15-2026--six-clean-grain-exports-on-macbook-neo)
passed all 902 readings. The larger second Sony peak occurred during
RAW development. The separate default Sony warning remains open.

## December 15 — Sustained RAW delivery on the Neo

[Two automatic runs](../../technical/performance-table.md#december-15-2026--twenty-default-raws-on-macbook-neo)
breached the 2 GB host reserve on a 24 MP Canon despite staying under
the 4 GB app ceiling. The original size estimate rejected paired GPU
work for the 50 MP Sony but admitted it for the smaller Canon. Smaller
transfers did not reliably prevent pressure. Steve approved selecting CPU
strips before GPU submission for the [specific default RAW batch and
Proof recipe](export-and-proof.md#december-15--default-raw-batch-on-the-8-gb-neo).
Keep the app ceiling and 2 GB system reserve unchanged. A separate CPU
Sony encoding warning remains open. The [automatic 20-photo run](../../technical/performance-table.md#december-15-2026--automatic-20-raw-queue-on-macbook-neo)
kept at least 4.381 GB available, with 1.930 GB peak app usage. All 1,739
readings showed normal pressure. [Late Sony encoding](../../technical/performance-table.md#december-15-2026--sony-reserve-replay-on-macbook-neo)
used about 1.1 GB across the failed CPU process tree and three passing
controls. Capture both host readings together during the next focused
check. Keep the pressure-dependent reserve test authoritative.

## December 15 — Mac batch profiling

V1-083. Match the desktop’s existing `MallocSpaceEfficient=1` when
launching isolated macOS workers from the export profiler. Set it before
the worker starts and restore the caller's environment even on failure.
Standalone Proof controls need the same policy at interpreter startup.
On the [50 MP Sony](../../technical/performance-table.md#december-15-2026--default-sony-allocator-control-on-macbook-neo)
the earlier worker retained 1.2 GiB of empty large allocations. The
matched trace released them. Keep the original reserve failures and
require live and sustained evidence. App policy, host reserve, admission
and CPU concurrency are unchanged.

## December 14 — Temporary memory for saved Library previews

V1-079. The writer now converts 64 rows at a time. Only the packed RGB
samples and original input span the entire picture. Conversion buffers
are released before encoding. Keep the existing cache identity, protection,
eviction rules and all host and app limits.

## December 14 — Independent host reserve evidence

V1-079. Keep the original available byte count and hard reserve. Each
independent process sample also records the source of the available
memory estimate and the macOS pressure code used to choose it. Normal
pressure uses the kernel percentage. An unreadable code remains null.
This adds no second system query or change to admission.

## December 14 — Large Grade photos on unified memory

For V1-079 Steve approved reusing the existing 8 GiB large Grade source
condition (`gradeCacheTrim`, 384 MB retained) for full-frame Clean Grain
preview work. Use the existing native tile workspace and defer optional
middle zoom pictures until requested. Keep the required compact HSL guide,
the original native source and all admission checks. The cache shares,
host reserve, memory reader and delivery policy stay unchanged.

## December 14 — Library source transfer on unified memory

Reserve the largest simultaneous stage for reduced EXR, AVIF, ordinary
large JPEG, full-rate TIFF and qualifying camera DNG sources. For a
mosaiced DNG with mandatory RGB corrections, require a supported plan
and the full 28 bytes per original pixel. All decode workers join before
streaming the single float32 RGB image. Keep the previous admission for
linear DNG, sensor RAW, native detail, CPU work and uncertain headers. Keep the approved decoder estimate,
both copies during transfer, and one copy plus the full GPU estimate during
development. The latter two stages include 64 MB for framing and transport.
The GPU reservation stays in place throughout. Check payload length and
wait for the backend stream to close before allocating GPU buffers.
For gain-map AVIF, transport integer codes only if every decoder sample
round-trips bit for bit. Keep float32 otherwise. No allowance, rate or
physical reserve changes. The [foreground survey](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#december-14--foreground-library)
also checks the saved repair path. Release the failed preparation's traceback
when its last consumer leaves. Keep the decoder hold until all active RAW
workers have stopped, including on cancellation.

## December 14 — Local resized delivery source

For a resize in the same process, the GPU queue can hold Grade’s existing
read-only, file-backed float32 source until the job ends. Avoid a second
509 MB source at 7968 × 5320. Keep the ordinary copy for mutable sources,
separate worker processes, RAW development requiring a writable target and
jobs with a separate SDR reference. The existing native streaming path
still owns its own transfer rules. The source reference is released on
success, cancellation or failure. Shared output jobs using the borrowed
source send at most 32 RGBA rows and wait for acknowledgement before
sending the next strip. Reuse the packet buffer. Preserve the full existing
admission estimates, 4 GB Neo cap, 2 GiB host reserve and GPU budget.

## December 13 — Clean Grain colour repair

V1-004 selects prepared Clean Grain at every launch. Finished thumbnails
and screens bypass the old split keys for both renditions, regardless of
the saved mottle setting. Source development stays reusable. The 16-byte
record, scratch limits and memory budgets are unchanged. V1-009
uses `:clean-grain-prepared-v2` for finished surfaces so an earlier
prepared picture cannot bypass the brightness correction.

The earlier split reference budgets 112 extra native pixels per edge for
Stronger mottle removal. Reduced GPU preparation charges the additional
stock strip and reuses scratch within the existing allowances. The
packed result stays at 16 bytes per pixel. The prepared trial retains
its own layout and identity. No budget changes.

Before V1-004, finished Library thumbnails and screens used `:cn-v4` for the enabled
recipe, including an omitted setting and zero slider strength because
fixed creative guides can still use the correction. This invalidates
pre-shared-estimate CN surfaces. Explicit off keeps the stock identity.
Source development and undenoised screens remain reusable.

## December 13 — Deep Clean geometry edits

Keep the sensor search and compatible developed tiles when only geometry
changes. Drop the old Fit, guide, display grids and corrected tiles.
Reuse the corrected native view in the existing Lensfun tile allowance
when the viewport fits alongside its largest input footprint. Otherwise
process the tiles on demand. The disk Fit key covers sensor and lens
settings, so transformed pictures bypass that cache for reads and writes.
Reopening one can require fresh preparation. All budgets are unchanged.

## December 13 — Clean Grain bypass and recalculation

When the GPU Clean Grain result is parked in Grade, automatic display
zoom now keeps the bypassed photo on a visible patch. An unbounded
7631 × 5095 canvas cost 933 MB of swap buffers alone. On a new Grade
calculation, transfer compatible native split scratch to the new
selector on the same device. Retire the old resolved image separately.
Count the scratch once. Grow it through normal admission when the new
margin requires it. Limits and delivery paths are unchanged.

## December 13 — Prepared Clean Grain trial

The optional GPU preparation fits the same 16 bytes per pixel as the
existing packed Clean Grain result. The record stores a half-strength
RGB reference in three half floats, a shared scale, and nine signed
square-root encoded corrections. Native and reduced caches use the
existing allowances. Reduction charges a second four-channel float32
strip for brightness bands, sharing the other scratch across three
resampling passes. The most recent prepared crop gets the same routine
pressure protection as a displayed Fit. Admission or critical pressure
can still reclaim it. No budget changes.


On the 8 GB unified-memory host with GPU Grain delivery enabled, limit
the concurrent CPU HSL/Bloom reference calculation to three workers.
During the IMG_0114 wide-Feather test six workers held 1,569,357,824
bytes when Proof needed at least 617 MB including the host transfer.
Three request 788,873,216 bytes for the same job. The app still grants
only what fits and can reduce the work to one tile at a time.

## December 12 — Clean Grain creative guide reuse

Wide HSL Feather and Bloom can share the compact Clean Grain source for
the same epoch, geometry, rendition input, long edge and reference recipe.
The existing two-entry limit and working-cache allowance still apply.
Native CPU rendering reserves one band and enough scratch for one tile
before starting. Each additional tile worker needs another full tile
reservation under the same limit. With less room the work runs serially.
The compact pixels can survive a strength change. The native scratch
and temporary output file are released after reduction.

## December 12 — Clean Grain visible source

The viewer may save one padded, full-resolution input window per lane
while shrinking Clean Grain for a zoom between Fit and 100%. The window
costs eight bytes per native pixel. It must fit after the working textures
and uploads have been admitted. It shares the evictable source cache and
is pinned while in use. It holds no slider results. Full-photo windows
are skipped. All existing budgets and level limits stay in effect.

## December 12: Fixed-scale Detail
The old separate, whole-frame Clarity field is no longer allocated. Texture
uses the existing two half-grid working planes, and Clarity adds two quarter-grid
working planes to the admitted Detail scratch set. The existing packed Detail
tile cache holds the resulting bands for each active stage. Amount is not
part of the band key. No app ceiling, GPU budget or cache cap changes.

## December 11: Deep Clean delivery

Delivery shares one resolved native scene between HDR and SDR. A temporary
packed Bayer file feeds the GPU worker, then the job releases it with the
rest of the delivery spool. The native finish hands the encoder strips.
When Detail is active, the creative render charges the Detail working
planes through the same allocator after reserving the scene and finishing
space. It releases the Detail-off picture before drawing the active grade.
CPU reconstruction uses bounded tiles and job-owned scratch, including
file-backed lens terms when needed. No cache share or memory cap changes.

## December 8: Exact High ISO Bayer reuse in Grade

The active High ISO source can retain one GPU-resident copy of the untouched
float32 NLM result before green reconciliation, at four bytes per native pixel
(170–200 MB for the two Sony checks). It is optional through the existing
Grade whole-app and graphics admission checks, does not displace native
slider tiles, and leaves with the sensor source on photo or recipe change.
Lensfun invalidates the displayed and reduced planes but keeps this
lens-independent result. Whole-picture Lensfun Fit keeps the soonest-needed
native tiles in the same slots when the remap needs an overlapping region.
It changes eviction order, not cache size. Native viewport eviction keeps
its ordinary recency order.

Reduced Fit terms may also persist as disposable files in the existing
full-size scene allowance. The cache charges a new file before writing,
does not evict other pictures to make room, and publishes only complete,
checksummed float32 terms. The optional transfer is admitted against the
existing memory ceilings and cancelled when a new draw needs the GPU.
The file format permits up to 96 MiB per reduced picture, within the
existing full-size setting. Filtered Bayer is not persisted. No allowance
or ceiling changes.

Grade can also retain one exact compact set of High ISO terms for Global
HSL and Bloom. On the 42 MP Sony, the 1024 px guide takes 56 MB. It shares
the existing GPU and app admission and leaves with the Fit terms when the
lens recipe or Bayer source changes. The compact terms have no separate
disk entry.

Sub-native Grade zooms retain five float32 High ISO terms in independent
tiles for one visible window. A pan keeps overlapping tiles and releases
offscreen tiles before admitting newly needed ones. The same graphics and
app ceilings apply. The visible terms take priority over spare native
tiles and, if needed, the in-memory Fit terms. Display terms are never
written to disk. Grade also uses its bounded presentation surface at
these zooms, so finishing the draw doesn't allocate a full zoom-level canvas.

High ISO reads the ordinary RAW cleanup cache when its unmodified sensor
matches. It reuses the fitted noise and sparse repair list under the existing
24 MiB and 16-entry limits. It does not retain the unpacked sensor in that
cache or add another full-size copy to Grade.

Step 30 shares High ISO's existing native tile allowance between Bayer
cores and Lensfun-remapped cores. Remapped cores are clipped to the
working viewport so adjacent Grade tiles do not retain copies of the
same pixels in their halos. A remap stays live until the frame's encoder
is done with it. If the working view would not fit alongside enough Bayer
cores to build a missing remap, Grade uses the original bounded route.
Bypass can keep one compatible High ISO preparation, as with the other
Denoise methods. The allowances and admission ceilings are unchanged.

## December 5: Windows Library Edge Colour

On the dedicated-GPU Windows profile, a Library Edge Colour development
checks fresh whole-app headroom before allocating GPU work. It uses the
existing RAW working estimate for the host-side private commit check, holds
it through the GPU fence, and releases it when development yields or ends.
The preceding isolated delivery Edge Colour turn fences and retires its
Windows scratch device before returning its reservation, allowing privately
committed GPU heaps to go away. The separate VRAM reservation and existing
sizes are unchanged. The method also drops full-size inputs at their last
use and avoids an identity blur copy. After a GPU rejection, CPU recovery
keeps its native guides and two native blur work planes in job-owned scratch.
It reuses the unchanged first blur for the same later consumer and writes the
final disjoint stripes over its now-consumable input. The same arithmetic
and guards apply.

## December 5: CPU Micro Grain assembly (retired December 11)

Grade checks fresh app headroom before the full native RGB allocation and
reserves the existing per-tile workspace for each admitted worker. A tight
reduced Lensfun request can assemble into job-owned file-backed scratch, then
perform the same remap and reduction. Cancellation joins the submitted work
before releasing the scratch claim. No tile dimensions, cache shares, or
memory setting changed.

## December 5: Shared GPU delivery source

On Windows, the generated SDR source proxy can look up the
HDR upload under its own lane key. Both keys pin the original allocation.
Dropping the SDR key leaves the texture and its charge in place. Evicting
the HDR owner removes both lookups and retires the texture once. No limit
or budget changed.

## December 4: Global Clarity source field (review branch)

One whole-frame half-float field replaces the Global Clarity pre-pass in
the candidate. It is at most 768 pixels on its long edge (1.125 MiB at
768 × 768). The session's CPU copy is counted in the existing working cache
and its GPU copy is admitted and charged in the existing renderer allocator.
Replacements retire with the GPU work that used them. Exposure, Amount and
zoom reuse the field rather than keeping a field at each zoom. Budget and
pressure thresholds are unchanged. Local Clarity maps are separate.

The CPU also keeps the field's one radius-independent float32 guide (at most
2.25 MiB) under the same working-cache share. Radius changes refilter that
guide, not the original photo. A source or geometry change replaces it.

## December 4: Global HSL Feather map

The GPU keeps one current whole-frame Global HSL weight map when any active
channel uses Feather. The sharp selection runs in the existing grade pass
and uses no coverage texture or tile border. The optional map is capped at a
1024-pixel long edge and uses one float per map pixel per channel. The map and its replacement
scratch are admitted together before encoding and stay charged while awaiting
delivery permission or GPU retirement.
Grade may keep the one compact half-float Clean Grain guide input with
its current map. Both textures count against the existing budget and retire
with the GPU work that reads them. Delivery keeps no additional guide input
across renders.
On unified memory, a cold guide built while editing a magnified Grade view
uses the existing narrow Clean Grain work tiles. This avoids holding optional
wide work planes alongside the native viewport. The guide still reduces the
same native reconstruction. Fit and delivery keep their existing plans.
CPU preview keeps one matching map and at most two compact Clean Grain
bases under the existing working-cache share. Grade edits reuse the reduced
base until its source, geometry or Denoise changes. A cold Clean Grain map
checks fresh whole-app headroom before calibration or reconstruction, even
for a small Show Selection preview. It writes one band of native tiles at a
time without a dirty full-frame mapping. If work cannot fit, the request
defers. Large cold Grade source mips filter the same pixels in bounded,
serial planes, including when a native GPU view is already resident.
One compact post-geometry Micro Grain guide shares the same CPU working
cache, keyed to the Bayer preparation and its controls. It can be built
alongside the visible preview without another Bayer reconstruction. Map
geometry scratch belongs to the desktop's per-launch cleanup root.
CPU delivery holds its map only for the render. No memory ceiling, allocator
budget, or cache share changed.

### December 3: Immutable input for late Grade edits

The Grade renderer can retain one Fit and one bounded magnified pre-Film
input. Together they use at most the existing 96 MiB Film-input size cap,
within the same shared graphics budget and app ceiling. This is not a
guaranteed share. Admit before allocation with the rest of the render's
growth, count the previous picture and pending retirements, and skip
retention if it does not fit. A checkpoint covers a stated frame rectangle
including its valid Film halo. It is pinned only for encoding, validation
and submitted GPU work. Idle checkpoints are eligible for ordinary
pressure and allocator eviction before protected foreground source tiles.

The compact zoomed Film Finish checkpoint shares this same 96 MiB
allowance. If both cannot be kept, the earlier checkpoint takes priority
because it serves more edits. Fit Film Finish can reuse its existing scratch
surface without keeping another texture.

The exact per-pixel Film Grain layer cache (`direct-grain` and `tiled-grain`,
24 bytes per cached pixel storing the exact float32 development signal and
exact float32 grain layer per channel) also shares this same 96 MiB Film
checkpoint allowance. Pre-Film inputs and the zoomed Film Finish checkpoint
keep strict priority over idle grain caches, and oversized viewports clamp
their cached band vertically to stay within the remaining allowance. No cache
limit, GPU budget or app ceiling changed.

From December 4, the pre-Film checkpoint can reuse pictures with any Local
mask. A new native raster-mask checkpoint must leave enough room for the
full visible Grain memo. A late Scan-stage drag may borrow that room to keep
unchanged Finish pixels. Stale mask-backed checkpoints are dropped, so an
earlier edit such as Exposure can use the room for Grain again. Fit keys its
checkpoint to the actual mask textures it samples. The existing 96 MiB
allowance and the app and GPU ceilings stay the same.

A reduced Clean Grain blend and replaced Direct scratch remain charged
until the last GPU user retires. On Apple Silicon, the process census
already includes graphics memory. Admission adds only measured-ledger
growth after that census and work already reserved elsewhere.

The 90-cell MacBook Neo replay measured 3.955 GB peak app footprint
(down from 4.074 GB) and 1,569 MiB allocator high-water. These are
separate measures and are not added on unified memory. Neither the
4.0 GB app ceiling nor the 2 GiB allocator ceiling changed.

### December 1: Clean Grain zoom cache retention

Native Denoise tiles no longer consume the reduced Clean Grain cache's
quarter-share allowance. Each cache has its own local limit, but the same
allocator charges both against the existing shared graphics budget.
The native tile allowance also checks remaining shared graphics headroom.
Reduction scratch and extra outputs still need a reservation, and the
whole-app admission check still uses the 4 GB ceiling on the MacBook Neo.
Real pressure may reclaim middle zooms. No presentation surfaces or limits
were added. [MacBook Neo measurements](../../technical/performance-table.md#december-1-2026--grade-zoom-and-clean-grain-macbook-neo)

### November 26: Library signed Bayer GPU admission

The Library reserves the largest stage, not the sum of scratch from stages
that run at different times. Plain signed Bayer development uses 32 bytes per
photosite even at 100%. The native reduction peaks at 28 bytes per photosite,
like the signed demosaic combine, before fixed overhead. Edge colour keeps its
44-byte rate because both green candidate buffers are gone before it runs.
Saved repairs and the existing complex RGB routes keep their estimates.
The GPU draw reservation, shared GPU budget, app ceiling and OS reserve are
unchanged.

### November 17: signed RAW scratch accounting; no allowance changes

Signed Bayer AHD uses eight bytes per green-candidate pixel rather than four.
The two directions occupy separate four-byte-per-pixel buffers, retaining the
existing per-buffer source-size ceiling rather than doubling one binding.
GPU development estimates account for that actual allocation: 32 ordinary /
48 complex bytes per pixel instead of 28/44, within the existing reservations.
Storage-binding/device limits are checked before allocating. The CPU helper uses
256-row strips/eight-row context; quick half-size development stores only the
decimated result, not a second full-resolution float picture. Observed CFA tiles
are copied without retaining a full raw-colour map through metadata.

The older quick CPU-to-GPU camera transport uses float32 rather than uint16;
per-lane admission counts 128 MiB rather than 64 MiB for that real doubled
transport cost, without increasing the transport allowance or lane maximum.
Signed half handoffs reject nonfinite/absolute overflow above 65,504; no silent
shadow clamp, extra cache or larger budget. Real-device peak/residency checks
remain required before release; these are accounting changes, not a memory pass.

### November 15: W2 P2 format-first publication within the same upload slot

## November 22: Windows private commit and 6 GB default

Steve set the Windows minimum specification to 16 GB RAM. The whole-app
default and lowest setting are a fixed 6,000,000,000 bytes on Windows,
including on machines with more than 16 GB. The user can raise the setting
up to physical RAM minus the larger of 2 GB or 10%. The 6 GB default has the
same cache shares as the 4 GB default. Only additional bytes selected in
Settings scale the variable shares. The 4 GB settings and existing cache
formula still apply on macOS, Linux and with the Windows `unified-8gb` profile.

Windows sums the live process tree's private commit (`PrivateUsage` from
`GetProcessMemoryInfo`), the same counter Chromium uses for its private
memory footprint. The old `QueryWorkingSet` reported a `ShareCount` of seven
on this PC even for a 200 MB mapping used by a single process. Dividing by
seven charged about 30 MB. A resident-only meter also drops when Windows
trims or compresses pages. Charging all resident shared pages in full
(the other option considered) would count the same mappings in several app
processes. Working sets and each process's lifetime peak private commit
remain visible in diagnostics. Admission and reclaim use current commit.
[Chromium memory footprint](https://chromium.googlesource.com/chromium/src/+/HEAD/third_party/blink/renderer/controller/memory_usage_monitor_win.cc)
| [Microsoft process counters](https://learn.microsoft.com/en-us/windows/win32/api/psapi/ns-psapi-process_memory_counters_ex)

**Task Manager note for future agents.** On the Details tab, sum **Commit
size** across the app's processes to compare with the app meter. It often
reads higher than the default **Memory** column (private working set).
Summing **Working set** double-counts shared DLLs across the six Electron
processes. [Microsoft counter mapping](https://learn.microsoft.com/en-us/windows/win32/memory/memory-performance-information)

Windows pressure and resource preflight take the smaller of available
physical RAM and remaining commit headroom from `GlobalMemoryStatusEx`.
The existing reserves still apply. The Library reserve is the larger of
2 GB or 10% of physical RAM. DNG and full-preview preflight reserve the
larger of 2 GiB or 15%. Windows' low-physical-memory notification can also
trigger pressure. [Microsoft memory status](https://learn.microsoft.com/en-us/windows/win32/api/sysinfoapi/ns-sysinfoapi-memorystatusex)

The PC's cold-idle whole-app private commit was 1.714 GB, sampled five times
15 to 19 seconds after the app window was ready, with no photo open.
Cache scaling uses the existing growth rate above the platform default,
so it needs no fixed Windows idle estimate. [Windows measurements](../../technical/performance-table.md#november-22-2026--windows-private-commit)

## November 22: delivery frame files

AVIF delivery writes full frames to job-owned files after checking free disk
space. It closes maps when the writing stage finishes and streams encoder
inputs in row bands. Only files carry the finished frames across native
helpers. The Library disk cache retains its own allowance. Grade keeps its
source under the existing app memory census.

Full-size non-JPEG Proof takes the finished frames from export before the
ceiling check can change HDR pixels. It reads the retained endpoints in bands
and keeps two pairs on disk. The same lifetime applies to all encoded Proofs
and their reconstruction tiles. Superseding a Proof removes its cached files
once any active downloads or external viewer links release them.
Each full-size AVIF tile uses a temporary Y4M
between tone-mapping and encoding, so the helpers run one after the other.
The desktop clears Proof scratch after the backend exits. Windows shutdown
stops the backend and its encoder processes before removing scratch. Startup
also removes abandoned scratch once its owners have exited and the directory
has aged past the cleanup grace period.
[MacBook Neo measurements](../../technical/performance-table.md#november-22-2026--macbook-neo-proof-memory)

## November 22: lens-corrected Micro Grain previews (retired December 11)

For reduced CPU Micro previews, Lensfun writes its remapped frame to a
job-owned file in the desktop's per-launch scratch folder, which is swept
after a crash. Grade closes and removes the file before caching the reduced
picture, and refreshes the process census if the previous reading could
deny that cache entry.

## November 22: Grade scopes, RAW re-development and zoom

A cold scope source is resized one colour channel at a time in bands, outside
the session render lock. It keeps the same Lanczos samples and local range
limits. Preview requests can access their caches while the scope source is
being prepared.

If the working cache refuses a scope proxy, mask, frame or result, Grade serves the scope without retaining that entry rather than evicting reusable CPU Micro Grain data; explicit memory-pressure trims are unchanged.

Grade converts HDR and SDR previews for encoding in row bands. The HDR
preview's temporary encoder input goes in the desktop's swept scratch
folder. Under the existing memory admission rule, a finished Micro preview
can be served without retaining it if keeping it would displace the reusable
reduced source. Generated CPU Micro SDR previews with supported grades
also finish in strips.

RAW re-development drops the previous source's GPU working resources and
rebuildable backend caches before decoding. The mounted canvas retains the
last picture. The backend keeps the decoded source so the current edit can
continue if re-development fails or is cancelled.

Repeated Grade Lensfun edits can reuse one disk-backed pre-lens source for
the active photo. The backend captures it on the first Lensfun-only
re-development, not on ordinary open or changes upstream. It uses the
existing full-size scene disk allowance, retains no extra pixel array in
RAM, and does not evict previews to make room. If scratch is refused or
unreadable, normal RAW development runs. Changing photos or upstream RAW
settings releases the checkpoint. DNG and active Edge colour are excluded.

When magnified Micro Grain uses native GPU processing, the existing viewport
presentation also applies below 100% zoom. The window shows native tiles over
the Fit-size picture, without allocating a photo-size HDR presentation surface.
Grade automatically preloads only reduced-size GPU proxies for inactive lanes
that can use them; explicit comparison is unchanged.
A docked Library that is hidden during zoomed CPU Micro keeps the previous
thumbnail on hand and finishes the saved-grade redraw when Library is opened.
[MacBook Neo measurements](../../technical/performance-table.md#november-22-2026--macbook-neo-grade-memory)

## November 21: Grade shares memory on Apple Silicon

GPU Grain admission uses the lesser of the existing graphics headroom
and the whole-app headroom. The Mac process footprint includes Grade's
retained source and resident GPU memory. GPU ledger growth since that
sample and outstanding backend reservations also count. The Windows test
profile `HDR_FINISHER_MEMORY_PROFILE=unified-8gb` uses the same admission
rule and adds its discrete GPU ledger to the host census.

Clean and Micro prepare requested CPU tiles even under pressure. Background
fill starts only while the whole app is below the pressure target and has
room after existing reservations. Clean checks again before starting each
background tile.

**R2-2, approved November 21.** On an 8 GiB unified-memory machine, while
Grade owns at least 384,000,000 bytes of retained source images, use half of
the configured Library thumbnail, sharp, camera and RAW cache shares. Return
to the usual limits when that Grade session closes or its retained source
drops below the trigger. Active hand-offs and working room keep their
existing shares.

| Library cache | Usual at 4 GB | With a large Grade photo |
| --- | ---: | ---: |
| Finished thumbnails | 536,870,912 bytes | 268,435,456 bytes |
| Sharp pictures | 512,000,000 bytes | 256,000,000 bytes |
| Camera previews | 64,000,000 bytes | 32,000,000 bytes |
| RAW read-ahead | 768,000,000 bytes | 384,000,000 bytes |

The 4 GB ceiling and 2 GB system reserve still apply. MacBook Neo
confirmation is tracked in the sprint brief.

## November 21: reclaim before refusing Grade Grain

When a Grain reservation would exceed the existing 90% graphics limit,
Grade can release an unused source proxy during a reservation. Other
rebuildable entries wait for active owners to finish. A moderate or critical
Grade pressure message schedules that reclaim at the next idle point. Grade
keeps the visible picture, presentation target and selector source. The
decision records the requested bytes, effective budget, both GPU ledgers
and the sampled app RAM and free system memory. The configured allowances
and the greater-of-resident-and-allocator calculation still apply.
[Diagnostic log and reason codes](../../technical/logging.md)

## November 16: Steve's 4 GB minimum and default on macOS and Linux

**Steve's decision, November 16, 2026:** macOS and Linux use a
4,000,000,000-byte minimum and default, including the 8 GB MacBook Neo.
The user-adjustable maximum is RAM minus the larger of 2 GB or 10%,
approximately 6.59 GB on this 8 GiB Mac. The 2 GB physical free-memory
reserve still applies. Saved preferences below the minimum are raised by
the normal clamp. Windows follows the November 22 decision above.

The existing `budgets()` formula restores the ordinary 4 GB cache shares on
8 GB machines; no share formula or GPU budget changes:

| Owner | Previous 2.5 GB setting (MB) | New 4 GB minimum/default (MB) | Optional 6 GB setting (MB) |
| --- | ---: | ---: | ---: |
| Finished thumbnails | 536.87 | 536.87 | 536.87 |
| Sharp pictures | 20.68 | 512.00 | 1167.10 |
| Camera previews | 2.58 | 64.00 | 145.89 |
| RAW source cache | 31.02 | 768.00 | 1750.64 |
| Handoff | 10.34 | 256.00 | 583.55 |
| Working room | 600.00 | 600.00 | 600.00 |

The existing derived RAW browsing limits consequently change too: retained
GPU pictures rise from 2 to 10, and the Mac's RAW decoder lanes rise from 1
to 2 (the existing CPU-derived maximum). The 12-RAW-file count, foreground
priority and broker admission stay unchanged; this is the existing formula
responding to the approved larger setting, not a separate concurrency override.

These are retained-cache caps inside the single whole-app owner, not extra
memory entitlements. Starting footprint stays 1.3 GB; target is 3.4 GB at the
new default. A 6 GB setting leaves 2.59 GB of the Mac's 8.59 GB for macOS,
other apps and physical headroom, versus 4.59 GB at 4 GB. It also scales the
variable caches to 2.279× their 4 GB sizes, so it does not dedicate all extra
memory to a single export. It cannot bypass the physical reserve/pressure gate.
6 GB is an optional diagnostic/user setting, not a new approved default.
Final minimum/default check (Neo / 8 GiB, 1408×794, shared GPU lock,
`95a2a8f5`): default 90-second Library passes, all 9 requested viewport pictures,
first picture 0.8 s, whole-app peak **3.220 GB**, settled **0.799 GB**, minimum
available system RAM **4.209 GB**, no reserve or app violation. Longest redraw
gap **50 ms**, main-thread delay **76 ms**; no >100 ms redraw gaps. The 24
unvisited pictures are not whole-folder qualification. Evidence:
`codebase/output/quick-library-check/memory-4gb-minimum/report.json` and `memory.jsonl`.
The locked Settings/theme driver passes lower-preference clamp, API rejection
below minimum, Use default, minimum/default display and all three themes.
75 memory/RAW/reduced tests and 4 desktop preference checks pass. Final full
Python: 3,893 pass / 144 skip / one xpass; the two old-minimum expectations
were updated for Steve's intended policy. Node: 1,091 pass / 1 skip. A subsequent
physical-refusal message/check follow-up passes all 169 affected tests (16 skips).

A header-only 6 GB panorama diagnostic still rejects import: **4.950 GB**
estimated work versus **3.780 GB** safely available after the unchanged
2 GiB native preflight reserve. No native panorama pixels were allocated.
No tested photo has been demonstrated to need 6 GB after the JXL reductions.
The 42.2 MP sustained session below runs out of system headroom while still
below 4 GB app usage, so raising its app cap cannot remove that refusal.
At the end of these 4 GB runs macOS reports normal pressure (level 1) with
about **1.54 GiB swap already in use**. This is existing session state, not
swap caused by a tested 6 GB workload; no 6 GB load/swap experiment was run.
Evidence: `codebase/output/review/jpegxl-high-fidelity/memory-setting-headroom.json`
and `panorama-6gb-preflight.json`.

## November 16: bounded native high-fidelity JXL (scoped result)

The JXL buffer changes add no RAM ceiling, GPU budget, cache share or physical
reserve; Steve’s separately committed 4 GB policy above now applies. Eligible
native exports now reuse the existing exact CPU strip renderer (48 MiB scratch),
including generated SDR, instead of building whole-frame grade intermediates.
Resizing, output sharpening, framing, Denoise, local/spatial effects and the
strip renderer's other refusals keep the previous graph and conservative rates.
The CPU strips are also used by ordinary delivery when its complete GPU working
set cannot fit the app ceiling; the GPU decision is cached with the existing
source/grade delivery identity, keeping full Proof/export decisions consistent.

Eligible high-fidelity CPU admission reserves 15 bytes/output pixel (one float
RGB output plus 25%) + the existing 256 MiB fixed overhead + the existing 48 MiB
strip workspace. Existing source ownership remains counted by the app census.
GPU delivery reserves its shared source (12 bytes/source pixel), both lane
handoffs/copies and finishing work (76 bytes/output pixel), plus 288 MiB for the
existing creative minimum and transport overhead. If that will not fit, an
eligible graph goes directly to bounded CPU. Unsupported CPU strip graphs keep
225 bytes/pixel HDR/authored SDR or 525 generated SDR + 256 MiB; no estimate
is lowered for work that still allocates the old intermediates. The larger
source/output canvas still governs, and the renewable lease spans encoding,
verification, metadata, validation and replacement. Refusal preserves destinations.

Integer lossless JXL now uses the bundled libjxl 0.11+ chunked-frame input,
streaming buffering and lossless effort 3. Quantization scratch stays in 128-row
bands within each requested ~2048-square chunk; no full quantized frame exists.
Scanline validation and exact own-source sample/ceiling verification avoid a
full decoded RGB/nits frame. The test-only perceptual check also streams decoded
pixels and retains only the exact upper 0.1% tail; every pixel is checked.
Full Proof converts its uniquely owned CPU SDR endpoint in bands in place;
GPU cached lanes are never modified. No new pixel cache or disk spool is added.
Full-size Proof builds one target at a time and reconstructs AVIF and JPEG XL
targets in row bands using whole-photo gain extrema. When libavif can tone-map
the AVIF artifact directly, Proof uses the reconstructed bands only for statistics.
AVIF Gain Map export and Proof prepare both Y4M inputs in row bands. The
ceiling check uses a single AV1 worker for file inspection and reads the HDR
samples from temporary storage in bands, keeping only the peak and correction grid.
Native CPU worker peaks for high fidelity are about 0.432 GB HDR / 0.382 GB
SDR at 10.7 MP, 1.247 / 1.221 GB at 29.8 MP, and 1.725 GB HDR / 2.040 GB
SDR at 42.2 MP (the last SDR figure includes its Q95 comparison). The previous
10.7 MP whole-frame route reached 1.913 / 4.435 GB. Ordinary Q95 HDR preparation
now also uses bands; its exact import-equivalent ceiling map is filled by
scanline decode. Its 42.2 MP worker peak falls from the interrupted 4.949 GB
run to 2.344 GB, retaining every quantized input and exact decoded nits sample.
Compressed payloads are still returned as bytes by the existing encoder API;
this is not a claim of constant-space encoded-file storage.

At the approved 4 GB default, complete Electron native-photo runs pass at
10.7 MP (2.813 GB peak; actual CPU and GPU) and 29.8 MP (2.782 GB peak;
bounded CPU, including the requested-GPU fallback). Full-size Proof bytes match.
The 42.2 MP run successfully exports HDR and SDR and produces identical full
Proof bytes, but is **not sustained-session acceptance**: app peak is 3.591 GB,
minimum system availability 1.212 GB, and the later requested-GPU export is
safely refused before rendering. Native CPU HDR/Proof/SDR peaks are
2.544 / 3.144 / 3.570 GB. That is a physical-headroom failure below the app cap;
no reserve is loosened and 6 GB is not a demonstrated remedy. Windows/packaged,
60 MP, native panorama, spatial-effect and heavy-graph qualification remain open.
Full native times, size comparisons, source interpretation conditions and tests
are in the performance table and export module.

The current display's existing finished-thumbnail format is published before
the acknowledgement. Other existing formats and the compressed screen finish
in that same response task, retaining the same admitted upload slot/body until
completion. No additional queue, retained picture, slot, format, byte allowance
or cache size is added. Identity/epoch validation still gates every publication.
Backend tests hold the deferred task, read the selected format first, then
verify all remaining formats and unchanged selected bytes, plus slot release
on success, refusal and encoder failure. Native timing checks retain the real
system-reserve gate; an earlier concurrent-load failure remains recorded rather
than being waived. Current-revision and format-first pairs stay below 4 GB.

### November 15: W2 P4 reuse the existing Denoise scratch owner

Library adaptive setup reuses its one existing selector/scratch for exact source,
lane, scale, geometry, algorithm and model identity. A finishing-only transport
key reset may retain that same owner while releasing old resolved pixels and
source references; it is revalidated before use. New source/geometry/model,
explicit eviction and empty reset retain normal destruction. Snapshot accounting
still reads the live selector. This adds no second pixel cache, entry, byte
allowance, model-LRU size, cache share or budget. Exact-repeat and changed-control
pixels pass in the focused real Library check, including a real renderer reset.
The separate Grade parity/readback and geometry-settle limitations are recorded
in the Library module; none is waived by this ownership change.

### November 15: W2 P3 first-picture priority lifetime

Grade import priority now lasts until a real current-frame GPU/CPU picture is
presented, rather than ending at backend readiness. It stops all new Library
admission and asks running owners to release at existing safe points. Native
calls keep their grants/holds until they actually return; no allocated work is
pretended released. The existing persistent window grant channel also starts
for cached-only windows and broadcasts opening/resume, including initial state.
Paste, redraw and native/Denoise warm-up resume on presentation; terminal,
superseded and same-session re-development paths are checked. No ceiling,
reserve, floor, estimate, cache share, count, upload slot or GPU budget changes.
The final locked contention check passes on the 8 GB Neo without subtracting
its 227 ms release wait; timings and load conditions are in the performance table.

### November 15: W1 Grade waits for paste's acknowledged release (R3)

A Grade import publishes its priority immediately, but now waits on its
scheduler grant before calling `prepare_session`. That grant is withheld while
a paste-import grant still owns preparation memory. Paste observes Grade at its
existing safe points and unwinds first; only `scheduler.finish` acknowledges
release and admits Grade. Queued cancellation and supersession remain effective
while waiting. A native decode cannot be interrupted early and retains its
reservation until it actually returns. Existing limits and reservations stay.

Two regressions start a real `ImportJobManager` while preparation is deliberately
blocked, covering both Grade continuation and cancellation. They prove that
Grade never enters preparation before paste releases and that paste cannot
restart ahead of Grade. The final W1 focused Python group has 66 passes.
This is the import-to-import handoff only. W2 P3 still needs to pause all other
Library work until Grade has presented a picture; no such pause is built here.

### November 15: W1 cache generation and deferred-deletion repair (R2/R5/R6)

Background inventory now recovers a source mapping only when the file's own
saved epoch matches the current source generation, no deletion is pending and
the exact file stamp still matches under the publication lock. It cannot renew
an invalidated scene or finished surface. Deferred cleanup compares the pending
receipt and file stamp, then removes the file inside that same process lock and
SQLite write transaction; helper-process publication cannot replace it between
comparison and removal. A new publication retires the old pending-delete receipt
immediately. Locked bytes keep counting against their original allowance.

Refresh advances only selected source-family generations and cancels only those
families' source jobs, leaving the global file-command epoch unchanged. Tests
cover old scenes/surfaces surviving Refresh, missing ownership recovery, pending
files, the compare/publish interleaving, fresh replacement readability, virtual
families and unrelated work completing. The final W1 focused Python group has
66 passes. The full fast suite exposed an old file-command test that expressly
expected inventory to renew an invalidated generation. Its expectation now
matches R2: the file stays invalid until fresh current-generation publication;
that fresh ownership can be recovered afterward. This changes the intended
cache contract, not an image tolerance. No cache, concurrency, reserve, memory
or disk allowance changes.

### November 15, 2026: Refresh invalidation and locked disposable files

Refresh reuses the existing source-generation ledger and adds indexed screen
slot ownership plus a durable pending-deletion list. A locked file remains
inside its original disk allowance until physically removed; it cannot be read
as the refreshed photo or reintroduced by an earlier publication. Cleanup checks
the recorded size and timestamp before deleting, preserving replacements.
Finished surface identities and unprotected screen identities carry the source
generation. Protected built screen previews remain readable across Refresh.
There is no new pixel cache, retained image copy, concurrency, size or memory
allowance. Source ownership is recovered during existing background inventory,
never by a whole-cache scan in Refresh.

### November 14: native source-stream admission correction

The commit containing this record corrects Full-preview admission for a GPU
source upload that borrows an already-decoded, native-size float32 image with
identity geometry. It charges the existing 256 MiB fixed overhead plus the
two live 16 MiB encoding-strip copies (288 MiB), not the full CPU-preview
working estimate. The stream directly borrows that image; it does not build a
second source, resize, transform, grade or retain a new cache entry. Authored
SDR borrows its own existing source and preserves its working colour space.
Any resize, geometry change or dtype conversion keeps the full host preflight.
The normal dimension guard and the same measured-memory reserve still apply.

**Cause isolated on the minimum Mac.** `2202eddd` added a working macOS memory
reader, activating the pre-existing whole-preview gate on source-only uploads.
On this installation v0.9.2 has no psutil and its sysconf fallback cannot read
available pages, so its reading is unknown and Full is allowed with an advisory.
For the same live 7968x5320 request, all versions estimate 3,659,616,256 bytes:
the tag allows unknown headroom, `2202eddd` reports too little memory, and
`03af5471` increases the reading but still refuses. Current safe headroom in
the Denoise trace is 0.72–0.96 GiB. The GPU-repeat refusal uses exactly the same
source-stream gate, not a second GPU/Library reservation. A quieter pre-fix
Film run passes; post-fix Film also passes while same-snapshot diagnostics show
the old full-preview estimate would refuse its native upload.

No macOS reader, pressure rule, allocator policy, 2 GiB preflight reserve,
2 GB Library reserve, app/cache/GPU budget, generic 80-byte/pixel estimate,
retry count, DNG import/export guard or Retouch publication guard changes.
Tests compare exact source/stream bytes, prove source-object reuse, refuse
one byte below the unchanged reserve plus actual strip work, and keep
transformed/downsampled/non-float32 sources out of the borrowed route.
Real-app results and remaining Library coverage are in the November 14
memory-admission follow-up in `docs/known-limitations.md` and the performance
table. This correction needs no new reserve or budget decision from Steve;
it does not settle the separate earlier question about the macOS pressure reader.

### November 14: Library discovery and correctly described embedded previews

The 8 GB Library investigation changes ordering and route selection, not any
approved number. `library_embedded_jpeg.py` reads RAF/CR3/Olympus/Panasonic JPEG
headers without decoding pixels; LibRaw-selected dimensions feed the existing
DCT-scaled quick estimate (23 bytes/pixel, 64 MB minimum). Unknown, ambiguous,
non-rendered and malformed headers retain conservative admission. Real v1
samples match LibRaw's extracted JPEG dimensions. All four fast-lane places,
two developments, two saves, the 2 GB physical reserve and app/cache/GPU limits
remain unchanged.

Camera discovery owns no source grant while waiting. Slow original-file quick
decodes retain their own admission and cannot hold camera discovery. A quick
request that exceeds the ceiling can fall through to its existing independently
admitted reduced source. The previously approved >=100 MP root-page,
operation-free linear-DNG reduced path uses its own source/GPU admission rather
than inheriting a full-native import refusal; actual reduction beyond 10240 is
required. Native/Grade/import/export preflight, opcodes, lookup/reference
exclusions and all rates are unchanged. No simulated free RAM or allowance
bypass is used. Final minimum-Mac qualification is recorded in the Library PRD
and performance table; a system-reserve breach still fails acceptance. The idle
helper-result transport now releases its completed future/message before
waiting. Earlier mixed-folder admission failed: native summaries show retained
empty allocator regions outside live Python/NumPy buffers (about 1.4 GiB in the
backend plus 604 MiB in the helper, partly swapped). A collection/pressure-
relief trial was removed after it did not materially clear those waits.
The macOS backend now sets `MallocSpaceEfficient=1`, inherited by helpers,
so freed native image allocations return promptly. Matched v1 survey app peak
falls from 4.772 to 3.214 GB, coverage 35/50 to 48/50; all memory gates pass
in the quieter run. A busier repeat remains 48/50 but fails physical reserve
because other work consumes RAM. Two GPU source reservations remain waiting;
full mixed-folder acceptance is open. The allocator policy changes no cache,
ceiling, physical reserve, estimate, concurrency or pixel rule. See the
performance table for machine/load conditions and the rejected CPU experiment.
No allowance or reserve changed.

# Module PRD: Memory and caches

### November 15, 2026: cancellable paste preparation (Steve approved)

The `paste-import` job is a full corrected Grade import, not a reduced Library
picture. A backend-wide lane prepares one photo at a time across both Library
windows. Admission reuses the full-image resource preflight: float RGB decoder
staging, two float RGB working images, bounded strip scratch and fixed overhead;
RAW imports additionally reserve the existing WORKING allowance used by parallel
lens-remap gathers. Header dimensions only; an unreadable size gives a clear
error rather than decoding to find it. Existing limits and shares are unchanged.
This job has no visible-picture floor or protected-photo 110% admission exception:
its full reservation must fit the configured ceiling, measured census and system
headroom. Grade import jobs publish their active lifetime to this scheduler;
paste preparation yields at the import's existing safe checkpoints and waits
behind them. Cancelling or preempting retains the grant until the decoder really
returns, including non-interruptible native calls. Starting documents may be kept;
authored grades are applied only after every target is prepared, as one Undo step.
The picker itself reads stored documents only and never requests an import grant.


### November 14: P1-B HSL stage ownership

Global HSL Show selection/picking keeps at most one pre-HSL CPU array per
rendition in `SessionRenderCache._hsl_inputs`. These arrays participate in the
same retained-byte accounting, LRU and pressure trimming as the other Grade
arrays, inside the unchanged 600 MB cap, not beside it. Source replacement
clears both entries. No new allowance or whole-app ceiling is introduced.

Grade's GPU Show selection uses one transient viewport readback, with a total
limit of 10 MiB across the two GPU buffers, and stays within the existing
allocation budget. The overlay samples the current selection instead of
retaining a separate GPU mask or any parked view's HSL scratch.

### November 24: Exact Mist glow in Direct and Tiled Grade

An active direct-preview lens may retain one summed-glow `rgba16float` texture
per existing canvas intermediate at the spatial grid resolution. Its bytes
are charged to direct resident admission, the render plan and GPU diagnostics.
Resize and reset release it alongside the other intermediates.

Direct and Tiled Grade reuse the exact summed glow when the source pixels,
pre-Mist grade and masks, and lens kernel agree. The input key includes the
Denoise reconstruction or the cached reduced Clean Grain base and its blend
strength. Mist strength, Film Grain, halation amount, and stock happen after
the glow is calculated and do not invalidate it by themselves.

Tiled Grade retains only the current glow's halo rectangles. It checks the
existing GPU budget and contingency margin before allocating each tile,
including other tiles and working memory added so far. The shared allocator
can evict entries. A new glow recipe replaces the old set; Mist or Film Look
off, a lane without Mist, a Direct presentation (such as Fit), or disabling
the cache releases it. Outstanding GPU work may delay texture destruction
until it finishes. Measurements and delivery neither use nor clear the set.

### November 13: 8 GB Mac native preflight and failed-photo admission

macOS large-file preflight reads total RAM from `hw.memsize`. The overnight
November 14 correction uses `kern.memorystatus_level` percent of that total
only while `kern.memorystatus_vm_pressure_level` reports normal pressure (1).
Warning, critical, unknown pressure, missing sysctls, invalid sizes or an
out-of-range percentage retain the Mach free minus speculative plus inactive
fallback. A valid zero percent remains zero, not a missing reading. Linux uses the kernel's
`MemTotal` / `MemAvailable`. Neither needs an optional dependency. Windows
keeps its existing readers. The standalone DNG probe uses the same reader;
all other shipped available-memory consumers already call preflight. The
separate app-memory reader already supports macOS total RAM, process physical
footprint and OS pressure; it did not have this missing-available-memory bug.

**Why the percentage needs a pressure guard.** Apple's XNU
[`vm_pressure_response`](https://github.com/apple-oss-distributions/xnu/blob/main/osfmk/vm/vm_pageout.c)
calculates the percentage from available pages / total pages. On non-Jetsam
macOS, [`VM_CHECK_MEMORYSTATUS`](https://github.com/apple-oss-distributions/xnu/blob/main/osfmk/vm/vm_page.h)
counts active, inactive, free and speculative pages: pageable active memory
is included, not just Windows-like standby cache. It is therefore a
pressure-system estimate, **not guaranteed allocation headroom**, and must
not be used unconditionally. No compressed or swapped bytes are added.
The per-process `memorystatus_available_memory` API in
[`kern_memorystatus.c`](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/kern/kern_memorystatus.c)
returns zero on macOS processes without a configured process limit, so it
does not supply the required system-wide replacement. Sources inspected
November 14; existing app-wide pressure handling and all reserves stay intact.

Behavior tests now default to a deterministic 16 GiB total / 8 GiB available
snapshot, including the captured imports in DNG, main/API and Library grants.
Reader tests explicitly opt into `native_preflight_memory`; safety tests
still override with low/unknown snapshots. Retouch checks assert refusal
preserves the document and pixels, and allowed/unknown readings produce
exactly the same repaired pixels as the ample-memory case.

**Decisions for Steve:** retain this normal-pressure-only kernel estimate?
It unblocks ordinary work without changing a reserve, but active pageable
memory is not the same as free RAM. The safest overnight qualification is
the conservative fallback at any non-normal or unreadable pressure level;
no new allowance or pressure threshold is approved by this change.

**Overnight correction checks (November 14, parent `10eb390d` plus this fix).**
On the 8 GB MacBook with other agents running, the full JavaScript suite
passes (934 passed, 1 skipped); the full Python suite passes (3206 passed,
176 skipped, 1 expected failure now passing). There are no host-memory-dependent
test failures. The locked real-app
`tests/retouch-interaction.js` passes: repair click/stroke publication,
undo/redo, retry, enable/remove and cancellation, with exact pixel agreement
between bounded source refresh and a full source reload. The new Python
checks also require exact repaired-array equality across admitted readings.

The locked plain-Electron `--label=fixmem` Library check shows **6/33 by
90 s**, first picture at 0.6 s; ten never arrives. **Both DJI_0071.DNG and
DJI_0072.DNG develop**, with no photo-work errors. This is not a clean Library
acceptance: the unchanged system-reserve check fails in 22/386 samples
(1.192–1.770 GB available versus the 2 GB reserve). The normal-pressure
percentage is not used for those conservative fallback readings. The existing
quick-check scenario explicitly selects a 4 GB app ceiling after launch,
so this does not validate the default 2.5 GB setting. Independent app peak
is 3.618 GB; the longest frame gap is 167 ms, within the existing 250 ms
limit. The Python suite overlapped this check and other agents were running;
these changed load/ceiling conditions do not establish a speedup over the
earlier Mac run. No gate is loosened or extra run made to chase a pass.

Evidence: `codebase/output/quick-library-check/fixmem/` (`report.json`,
`backend.log`, `memory.jsonl`, `python-tests.log`, `node-tests.log`,
`retouch.log`) and the small before/after screenshots in
`codebase/output/retouch-interaction/`. The latter can be removed after
review. Default-ceiling Library acceptance and Steve's judgment of the
guarded kernel definition remain open.

A deterministic DNG safety refusal or validation error is remembered against
the source/settings revision, rather than being classified as temporary just
because its text includes "memory". Unreadable filenames containing "memory"
also no longer defeat the failed-photo record. Existing explicit retry and
source/settings changes clear it. Backend grants release on refusal before
the next request; temporary waits, interruptions and GPU fallback rules stay.
Focused regression checks: 65 passed, including the running platform without
psutil, kernel available-memory selection, repeated refusal, released grants,
explicit retry and changed files.

No ceiling, share, estimate, reserve, budget or rendering output changes.
Timing interpretation uses 5% against the earlier Mac whole waits (ordinary
run-to-run variation); the existing responsiveness and memory limits stay.

**MacBook observation (November 13, app fix `2202eddd`).** The 90-second
plain-Electron check at 1408x794 points, default 2.5 GB setting, shared
33-photo mixed fixture shows first picture at 1.7 s and 2/33 by 90 s; ten
never arrives. No unknown-memory refusal, helper failure or repeated DNG
request occurs. Both DNG developments remain queued once, so this run does
not independently exercise a refused-DNG retry; the API/guard regressions do.
Direct header inspection of both real 8000x6000 DNGs now returns a numerical
safety refusal (1.63 GiB additional required), rather than unknown resources.

The bottleneck is **system reserve**, before decode or GPU work: all four
heavy photo grants remain ungranted for over 60 s, with estimates of
1.104 GB (TIFF), 1.200 GB (each DNG) and 1.554 GB (selected RAW, including
1.259 GB unified GPU reservation). The independent census measures only
1.982–2.504 GB available system RAM, leaving at most 0.504 GB after the
unchanged 2 GB scheduler reserve. Four quick jobs run for 12–45 ms after
about 1.4 s admission; no development starts. App counted peak is 0.833 GB
independently (the app's sparse logged peak is 0.625 GB). Available memory
dips below the reserve in five of 366 samples, so the check fails the real
system-reserve gate. No whole-wait speedup is claimed under different system
headroom. The old Mac record's 7/33 and PC's 29/33 remain separate conditions,
not a Mac/PC speed ratio.

The old Mac log's 32 DNG failures occupy grants for 4.078 s in total
(overlapping holds, not an additive screen delay). Its completed TIFF source
records about 0.992 s decode and 0.730 s GPU work; remaining room waits cannot
be attributed to slow image processing. The fixed 1.3 GB starting footprint
and running estimates are approved conservative admission inputs, not a
measured-allocation bug; no accounting or rate adjustment is justified by
this stalled run. No ceiling, share, rate or budget was tuned.

**Next decision, recommended first:** qualify the same 90-second check with
more system headroom. Cost: about 2–5 minutes of Steve/agent time, no code
change. The existing DNG preflight needs about 3.90 GB available (its 1.63 GiB
requirement plus 2 GiB reserve), roughly 1.4–1.9 GB more than this run.
Closing other work can lose unsaved work; Steve chooses what to close.
Raising only the app ceiling cannot fix the physical reserve gate.
If that controlled run still stalls, a per-route memory/estimate study costs
roughly 4–8 agent-hours; changing a rate would need Steve's decision and can
admit overlapping peaks. A bounded CPU DNG development route is a larger,
roughly 1–2 agent-day option; it risks strip/border or colour mistakes and
requires output checks. Neither option has a measured whole-wait gain yet;
no new GPU route or allowance is proposed.

**Validation limits.** Full Node: 932 passed, one skipped, one unrelated
`release-runner.test.js` path failure (`photosPath` receives a numeric map
index). Initial full Python: 3,157 passed, 184 skipped, one xpass, 16 failures.
Fourteen DNG/framing pixel and route cases had depended on unmeasured host
memory; explicit ample-memory fixtures now preserve their existing expected
outputs. The final affected suites pass 152, with one JPEG XL encoder skip.
The two unrelated remaining failures are native-upload admission in
`test_library_gpu_raw.py` (`test_native_chunk_owner_admits_before_allocation_and_survives_trim`
and `test_abandoned_native_upload_releases_owner_without_expiring_replacement`);
the full suite was not repeated to reconfirm unrelated results. The quick
harness independently uses a hard-coded 4 GB ceiling despite the app's
2.5 GB setting; its peak is below either, but its ceiling qualification is
not an 8 GB acceptance. Left to the two-machine tooling workstream.
Mac film output findings are in the Film Look module. No export/Proof code,
shader, tolerance, processing arithmetic or Windows memory reader changed.
Linux's kernel reader is fixture-checked, not qualified on a Linux machine.
This is not full 8 GB feature acceptance.

Evidence: `codebase/output/quick-library-check/minimum-hardware/` (report,
backend log and independent census), `output/minimum-hardware-{node,pytest}.log`
and `output/minimum-hardware-focused-final.log` under codebase. The quick run
uses `--folder=library-mixed-v1-run` to reuse the main checkout's fixture;
default fixture discovery still assumes a repository-adjacent parent and
fails from this worktree. No protected tooling or Python-path plumbing was
edited. Scratch output starts and ends at 5.9 GB (including the shared photo
fixture), below 100 GB. This task's raw captures, failed Electron profile and
identified test TEMP folders were removed; no source photos were copied.

### November 6: CPU Edge colour working memory

The CPU Edge colour reconstruction (Grade import fallback and the Library CPU
route after a rejected GPU result) kept every blur at full size. For a 42 MP
photo it held about 29 full-size float planes (about 4.9 GB), and the Library
CPU route took the whole app to 5.11 GB, over the 4.4 GB peak allowance.
Blurs now stay on their reduced grid and are enlarged one short strip at a
time; products that only feed a blur are formed per strip. 42 MP working
memory is about 10.5 planes (about 1.8 GB), output bit-identical, time
unchanged (about 10 s). Focused Library check, DSC00264 forced rejection:
no over-ceiling event, largest sampled app total 3.46 GB. No ceiling,
allowance, share, estimate or the 66-second CPU fallback allowance changed.

### November 5: selected Library full-size GPU scene

Steve approved retaining the single selected full-size scene on the drawing
GPU, outside the 512 MB sharp-picture cap. This moves October 19 ownership;
it is not a second retained GPU scene. The existing shared GPU budget and
whole-app measured admission still apply. No allowance, estimate, cache size
or headroom changes.

The broker transfers bytes from the admitted development grant to a renewable
selected-scene owner, counting it once. The reservation also covers the existing
bounded readback band while background publication runs. Native viewport draws
reserve only the remaining shared GPU room. GPU process host pages remain in
the proportional-resident app census; owner counters are not added to those
process totals a second time.

Grade activity, queued export/Proof work and insufficient GPU room preempt
the owner. Library memory reclamation, selection change and device loss also
drop it. Dropping cancels pending publication and destroys the retained planes;
CPU/backend fallback can then reload or develop the selected photo. Reduced
scenes continue to count against the existing sharp cache.

### November 5: Grade peak reduction

No allowance changes. The old docked-HDR peak sample is 5.177 GB counted
RAM: backend 3.760 GB, GPU process host pages 0.873 GB, other processes
0.544 GB. The nearest app census (283 ms later, using its previous completed
process walk) reports Grade's previous source 0.509 GB, named caches only
84.5 MB, zero handoff bytes, zero native upload/retention and no active grants.
These owner counters overlap process RAM; they must not be added to it.
Hidden delivery is only 38.7 MB counted in that independent peak sample.
GPU-process host memory includes Chromium staging/driver storage; these
records cannot divide that storage exactly, and dedicated VRAM is separate.

A 50 ms stack/array census of the same real 42 MP RAW decode identifies the
large transient at lens correction: original colour image 508.7 MB, vignetted
copy 508.7 MB, remap output 508.7 MB, full Lensfun coordinates 1,017.4 MB,
and 12 active workers' indices/weights/gathers. Unique arrays visible in
stacks total 2.854 GB at a 3.558 GB backend working-set peak; the remainder
includes interpreter/native allocator residency and temporaries between
stack observations. This is a separate instrumented decode, not a claim that
all its allocations were measured simultaneously with the old app peak.
No encoder is on that decode stack. Existing full-app telemetry and this
allocation census identify overlapping lens work, rather than named caches,
as the main peak owner.

RAW correction now consumes its exclusively owned float32 colour buffer for
vignetting. Other callers retain the default non-mutating behavior. Remap
workers run in waves whose scratch fits the existing WORKING allowance,
using a conservative 128 bytes per band pixel for indices, float64 weights
and expression temporaries. No CPU cap, cache share or memory limit changed;
the number working simultaneously follows the existing allowance and band
width. Remap bands are now 32 rows rather than 128, keeping all CPUs busy
with smaller live gathers. Original full Lensfun coordinates and bilinear
arithmetic stay intact.
Both real RAW decoded-image SHA-256 hashes are identical before/after;
isolated backend working-set peak falls to 2.316 GB (diagnostic, not app
acceptance). Small tests cover both coordinate layouts, multiple waves,
input ownership and exact output equality.

November 21 update: R2-6 retains Lensfun's original row positions while
generating coordinates in 128-row full-width bands for full-frame CPU
correction. The Canon and Sony coordinate buffers fell from 432.5 and
1,017.4 MB to 16.0 and 24.5 MB, plus a four-column probe under 0.6 MB.
The MacBook Neo backend peak fell by 462 MB and 1,058 MB, with identical
corrected and finished pixels. The app uses the whole map, and logs
`lens_coordinate_strips_unavailable`, if the native library is missing, its
three-row self-check fails, or a strip fails mid-image. Windows confirmation
is open.
[Mac measurements](../../technical/performance-table.md#november-21--byte-exact-lensfun-strips-on-macbook-neo)

The app now charges the last GPU Micro source's sensor, profile and Bayer
tiles to the existing working share. Reclaim drops that cached source so
later requests can rebuild it. If a pending GPU region finishes after this
source has been handed to the CPU cache, the region can finish but does not
retain new Bayer tiles.

November 22 update: full-frame Lensfun correction uses 64 coordinate rows per
CPU worker. At Sony size on the MacBook Neo, six TCA strips use 73.4 MB plus
3.5 MB for the row seeds and coordinate check. The workers use the existing
working allowance. An interrupted coordinate strip can be retried with one
worker and a 16-row buffer. The full-frame output can still use the Micro
preview's scratch file.
[Mac measurements](../../technical/performance-table.md#november-22-2026--native-lensfun-correction)

MG-2 keeps Lensfun's full row width and zero origin, then copies out only
the visible rectangle and releases the unused rows. Peak coordinate
allocation includes the prefix and the copied window: 647 MB for the Sony
centre at 110%, and 1,059 MB at its lower-right corner. A matched vignetting
profile can also need a full-size float32 RGB scratch plane because
lensfunpy's image API fixes the original dimensions and pitch. This is
509 MB at Sony size. The measured Sigma profile uses distortion and TCA,
so its run skipped that plane. Finished Bayer tiles are charged to the existing
working share and are consumed as Fit assembles the whole photo.

For the four hand-off timings, propose 5% against the previous whole waits
(ordinary shared-machine variation); the existing 500 ms goal remains. Paired
Grade opening already uses 5%. Memory must still peak at or below 4.4 GB and
settle below 3.4 GB at the default setting.

Final plain-Electron hand-off checks, 2560x1440, default 4 GB, reusable
hdr-test RAW copies: docked HDR 4.199 GB, docked SDR 4.185 GB, popped-out HDR
4.327 GB and popped-out SDR 4.286 GB. All four pass the unchanged 4.4 GB
allowance and settle at 2.281-2.650 GB. The intermediate 128-row version
still peaked at 4.561 GB in popped-out HDR; smaller bands removed that last
overshoot. The final popped-out HDR peak consists of backend 2.210 GB,
GPU-process host pages 1.497 GB and other processes 0.619 GB counted RAM.
Visible grid/filmstrip crops change in all four modes; separate stored-screen
crops also change in docked HDR/SDR. Existing speed misses remain, recorded
in the performance table; no delivery code or tolerance changed.

The retained-native contention check now establishes a real 508.7 MB owner
before Grade, then observes zero retained/upload bytes after Grade takes
priority. Paired Grade opens in 5.488/5.549 s (within the existing 5%);
warm-up 6.673 s. Whole-app peak 4.005 GB, idle 1.701 GB; all checks pass.
This closes the Windows retained-native/memory gap from 4d; the separate
8 GB Mac acceptance still belongs to Steve. Visible full-screen native detail
also develops and draws without refusal: peak 3.373 GB, final 1.551 GB,
six-second observation on the reused DSC00264.ARW. Fast checks: 805 JavaScript
passed; Python 3,066 passed, three skipped, with only the known unrelated
test_remembered_failure_does_not_hide_current_grade_cached_scene failure.
No allowance, output tolerance, saved-file format or processing arithmetic
changed. Two real 42 MP RAWs retain exact full decoded-image hashes.

Evidence: `codebase/output/memory-peak-{diagnostic,after-final}.log`,
`codebase/output/quick-library-check/memory-peak-handoff-{dock,pop}-{hdr,sdr}/`
and `memory-peak-native-selected/`, `memory-peak-zoom/`, and the old
`quick-library-check/batches45-handoff-dock-hdr/` process census. Final fast
logs: `codebase/output/memory-peak-{node,pytest}-final.log`.
Output started/ended at 29.2 GB (under 100 GB). App profiles were removed by
the harness. Automatic approval review blocked removal of this task's
pytest-1290/1291 TEMP folders and failed `memory-peak-native/` review folder;
these and the small allocation-probe scripts/intermediate logs are disposable.

### November 5: Grade yields backend native detail (4d, partial)

The worker's Grade/import/export work gate now also pauses both backend
native caches; previously only the helper's owner was paused. Retained native
planes are released at that gate, and a late GPU publication cannot reclaim
them until the gate reopens. The existing 600 MB working share and all other
allowances are unchanged. The memory endpoint reports retained/upload bytes
and pause state separately so an upload or a live scene cannot masquerade as
a retained native owner.

The regression runs the router, worker, native cache and Grade source-mip
cache together with small real arrays. Before the fix the native owner refuses
Grade's insertion; after it, Grade receives its source mips and retained native
bytes are exactly zero. The focused native tests pass (4).

Windows acceptance remains incomplete. A live-scene diagnostic opened Grade
in 5.674/5.706 s (within the proposed paired 5%), settled to 1.986 GB after
60 seconds, but peaked at 4.834 GB against the unchanged 4.4 GB allowance.
It established no retained backend native owner and therefore does NOT
qualify the contention interaction. Explicit 42 MP and second-photo native
attempts were refused by existing memory admission, before the paired
measurement; no allowance was raised to force a pass. Further memory tuning
and real-app retained-owner timing remain open. The 8 GB Mac acceptance must
be performed by Steve on a MacBook; Windows cannot establish it.

Evidence: `codebase/output/quick-library-check/batches45-grade-native-sampled/`
(report, scenario and independent samples); refused attempts are recorded in
`codebase/output/batches45-grade-native-{owner,smaller}.log`.


### November 5: full-size zoom hand-off holds one copy (built)

Built by Claude at Steve's request ("make full-size zoom cheaper; research
first"). Research found the October 19 design right: keep one full-size
scene for the selected photo in the backend, draw only the visible part.
Developing only the on-screen region was rejected: it would undo that
decision and make every pan wait for development. The overshoot came
from the hand-off, not the retained scene. With a busy grid, zooming the
48 MP `DSC04375_DxO_clipped_target.tif` reached 5.13 GB against 4.4 GB.
Three extra full-size copies existed during the hand-off:

- the window read every plane back before uploading, while the backend
  admitted its own copy (at 4 GB this refused a 48 MP TIFF even when idle);
- the upload worker kept each sent 4 MB request body until the upload
  ended (+1 GB, growing at the upload rate);
- the TIFF/RGB route made interleaved float copies and a full-size finite
  mask before the scene store (+1.5 GB).

Now full-size planes stay on the GPU inside the development's GPU lease
and stream to the admitted backend buffer in 64 MB bands; the worker
collects after every 64 MB; the RGB route checks and passes the received
planes in place (the store still makes its banded half-float copy).
Bytes and stored values are unchanged. Checks on the 4 GB setting: 42 MP
RAW zoom peak 2.75 GB (was 3.37 GB); 48 MP TIFF zoom admitted when idle,
peak 3.70 GB (was refused); busy-grid `--batch5c` peak 3.50 GB (was
5.13 GB). The busy check still reports "did not settle": it stops
measuring 4.6 s after the zoom while the admitted 48 MP upload is still
running (3.43 GB against 3.40 GB). No allowance or estimate changed.
Evidence: `output/quick-library-check/zoom-stream-*`.

### November 5: zoom admission correction (built)

Selected full-size detail is admitted against remaining whole-app TARGET,
not the 600 MB working cache share. Its unchanged estimate is width x height
x 24 bytes plus 65,536 bytes of framing. The native upload/selected detail
owner is active work, reported under working and reclaimed on release; upload
publication counts its existing bytes once. Optional CPU-native retention
continues to use the cache share. Source and GPU scheduling still perform
their existing admission checks. CEILING, WORKING, SHARES, defaults and the
user setting are unchanged. See the November 5 photo-library entry for checks.


### November 4: Library + Grade measurement (4d step 1)

**Measurement only, on local main `3849ef8`, November 4, 2026.** No app
behaviour, cache share, size, budget, estimate, ceiling or allowance changed.
The new opt-in harness uses the existing guarded test-profile startup; normal
startup does not load it. Run from `codebase` with
`node tools/measure-library-grade-4d.cjs`; summarize with
`.venv/Scripts/python.exe tools/summarize-library-grade-4d.py`.

**Finding:** the second-photo **peak remains**: 5.005 GB counted RAM
(5.673 GB working set), with the backend reaching 3.799 GB. This small
four-photo sequence did **not** reproduce the older minutes-long 5–6 GB hold
or the 1.99 GB hidden delivery renderer. Grade B settled to 2.537 GB at
about ten seconds and 1.881 GB after the idle minute. Closing Grade released
its reported 0.509 GB source; Library settled to 1.366 GB after its idle minute.
The existing default peak allowance is 4.4 GB: A and B both exceed it.
Five one-second samples exceeded 4.4 GB; subsecond peaks can be missed.

**Sequence and limits.** A = copied `DSC03819.ARW`; B = copied
`DSC00264.ARW` (both 42 MP). The same folder also contained the real edited
`20250412_0039.ARW` and its 59 KB grade, and the DxO
`DSC04375_DxO_clipped_-1.5EV.tif` (7952 × 5304, three-channel uint16).
Sources came only from existing `output/test-photos` copies; no original
under `D:\Photos` was opened or written by the harness. Temporary subset copies,
new sidecars and fresh profile were removed afterwards. Existing copies remain.
The fresh profile reported the unchanged 4,000,000,000-byte default setting.
All four grid pictures were present, source jobs were empty at the first
checkpoint, and `page_startup_pipelines_ready` was logged before browsing.
The main window was explicitly shown at 2560 × 1440; the delivery window stayed
hidden. Browse/Single/fullscreen lasted 30 seconds, A received three exposure
edits, B replaced it, Library was popped out/browsed/docked, then each required
60-second idle was observed. Step 9 reopened B and built the **default reduced
801 × 1200 JPEG Ultra HDR Proof**, not a full-size export/Proof.

The accepted visible run lasted 339 seconds including startup. An earlier
roughly two-minute run was stopped because its main window reported hidden;
its numbers are excluded and retained separately. Combined real-app work was
under ten minutes; no additional GPU sweep was run. Fast tests ran concurrently
outside the app process tree; system pressure was `none` throughout. These are
memory observations, not isolated speed benchmarks. Extra app queries occur
every two seconds; process and Windows GPU recording run outside the app.
No noticeable extra wait was identified, but recorder overhead was not measured
against an uninstrumented control, so timings must not be used for speed claims.

**Evidence:** local raw files in
[`codebase/output/library-grade-4d`](../../../codebase/output/library-grade-4d/):
`memory.jsonl` (independent census), `points.jsonl` (cache shares, Grade bytes,
window PID/visibility, Electron metrics and Grade allocator), `gpu.jsonl`
(Windows GPU Process Memory counters), `steps.json`, `backend.log`, `grid.json`,
`report.json`, `summary.json`, and
[`process-table.csv`](../../../codebase/output/library-grade-4d/process-table.csv).
The CSV is the full **per-PID** table: counted RAM and working-set peak/settled,
plus dedicated/shared GPU peak/settled, including every Python/helper process.
Raw evidence is ignored local output, not embedded in Git.

The optional Proof displayed successfully in repeated page-status samples, but
the driver mistakenly waited on `HDRProofing.settled()` (a notification hook
returning undefined), then reported a timeout. Step 9 therefore contains about
60 seconds of post-command observation and a usable settled tail, with its
error preserved in `report.json`. The committed driver now waits on decoded
Proof/image readiness; that predicate correction was syntax/fast checked but
not rerun in the real app. Steps 1–8 completed normally. No forced GC, pressure,
working-set trim or budget override was injected.

**Tables: decimal GB, peak / settled.** Settled is the median of the last
2.5 seconds of each observation: about ten seconds after completion for
steps 3–5/7, and the end of each minute for steps 6/8. RAM samples are about
1.001 seconds apart; app/cache samples about two seconds. Independent maxima
in a row can occur at different times and must not be summed. Per-process
figures below are proportional resident (shared host pages divided by OS
share count); working set counts full resident mappings and includes overlap.
The CSV supplies the working-set breakdown as well as these counted figures.
Python helpers are grouped here for readability, individually listed in CSV.

| Step | Total RAM | Working set | GPU | Library popout | Python helpers | backend | delivery | main | main renderer | other helpers | utility |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 grid and preparation | 1.738 / 1.706 | 2.282 / 2.250 | 1.133 / 1.108 | 0.000 / 0.000 | 0.256 / 0.256 | 0.216 / 0.112 | 0.044 / 0.044 | 0.055 / 0.049 | 0.413 / 0.108 | 0.013 / 0.011 | 0.018 / 0.018 |
| 2 browse and fullscreen | 1.968 / 1.566 | 2.532 / 2.140 | 1.108 / 0.913 | 0.000 / 0.000 | 0.337 / 0.260 | 0.370 / 0.172 | 0.048 / 0.042 | 0.129 / 0.050 | 0.345 / 0.101 | 0.011 / 0.011 | 0.044 / 0.017 |
| 3 Grade A and edits | 4.890 / 2.072 | 5.397 / 2.702 | 0.921 / 0.718 | 0.000 / 0.000 | 0.259 / 0.259 | 3.493 / 0.776 | 0.047 / 0.047 | 0.102 / 0.087 | 0.208 / 0.158 | 0.011 / 0.011 | 0.030 / 0.017 |
| 4 Grade B | 5.005 / 2.537 | 5.673 / 3.167 | 0.745 / 0.726 | 0.000 / 0.000 | 0.259 / 0.259 | 3.799 / 1.286 | 0.047 / 0.046 | 0.051 / 0.051 | 0.159 / 0.142 | 0.011 / 0.011 | 0.018 / 0.017 |
| 5 popout and dock | 2.601 / 1.894 | 3.317 / 2.526 | 0.848 / 0.658 | 0.106 / 0.000 | 0.470 / 0.261 | 1.286 / 0.721 | 0.047 / 0.047 | 0.086 / 0.051 | 0.159 / 0.128 | 0.036 / 0.011 | 0.019 / 0.018 |
| 6 Grade idle 60s | 1.884 / 1.881 | 2.517 / 2.513 | 0.661 / 0.658 | 0.000 / 0.000 | 0.261 / 0.261 | 0.723 / 0.721 | 0.047 / 0.047 | 0.058 / 0.058 | 0.113 / 0.109 | 0.011 / 0.011 | 0.019 / 0.018 |
| 7 close Grade | 1.411 / 1.358 | 2.044 / 1.988 | 0.682 / 0.665 | 0.000 / 0.000 | 0.261 / 0.261 | 0.201 / 0.200 | 0.047 / 0.047 | 0.065 / 0.051 | 0.130 / 0.105 | 0.011 / 0.011 | 0.018 / 0.018 |
| 8 Library idle 60s | 1.368 / 1.366 | 1.999 / 1.997 | 0.664 / 0.662 | 0.000 / 0.000 | 0.261 / 0.261 | 0.201 / 0.199 | 0.047 / 0.046 | 0.059 / 0.059 | 0.112 / 0.110 | 0.011 / 0.011 | 0.018 / 0.018 |
| 9 B reduced Proof | 4.293 / 1.737 | 4.932 / 2.400 | 0.699 / 0.418 | 0.000 / 0.000 | 0.261 / 0.261 | 3.127 / 0.777 | 0.081 / 0.048 | 0.091 / 0.091 | 0.159 / 0.113 | 0.056 / 0.011 | 0.019 / 0.018 |

| Step | Thumbnails | Sharp | Camera | RAW | Handoff | Working | Grade retained | GPU dedicated | GPU shared |
|---|---|---|---|---|---|---|---|---|---|
| 1 grid and preparation | 0.017 / 0.017 | 0.008 / 0.008 | 0.000 / 0.000 | 0.000 / 0.000 | 0.002 / 0.000 | 0.000 / 0.000 | 0.000 / 0.000 | 0.860 / 0.253 | 0.936 / 0.936 |
| 2 browse and fullscreen | 0.017 / 0.017 | 0.102 / 0.095 | 0.000 / 0.000 | 0.000 / 0.000 | 0.026 / 0.000 | 0.004 / 0.004 | 0.000 / 0.000 | 0.624 / 0.624 | 0.721 / 0.721 |
| 3 Grade A and edits | 0.017 / 0.013 | 0.095 / 0.000 | 0.000 / 0.000 | 0.000 / 0.000 | 0.000 / 0.000 | 0.033 / 0.026 | 0.509 / 0.509 | 0.732 / 0.589 | 0.721 / 0.495 |
| 4 Grade B | 0.013 / 0.004 | 0.000 / 0.000 | 0.000 / 0.000 | 0.000 / 0.000 | 0.000 / 0.000 | 0.026 / 0.023 | 0.509 / 0.509 | 0.590 / 0.495 | 0.494 / 0.488 |
| 5 popout and dock | 0.017 / 0.017 | 0.038 / 0.038 | 0.000 / 0.000 | 0.000 / 0.000 | 0.000 / 0.000 | 0.027 / 0.027 | 0.509 / 0.509 | 0.909 / 0.331 | 0.545 / 0.452 |
| 6 Grade idle 60s | 0.017 / 0.017 | 0.000 / 0.000 | 0.000 / 0.000 | 0.000 / 0.000 | 0.000 / 0.000 | 0.027 / 0.027 | 0.509 / 0.509 | 0.416 / 0.352 | 0.456 / 0.453 |
| 7 close Grade | 0.017 / 0.017 | 0.032 / 0.032 | 0.000 / 0.000 | 0.000 / 0.000 | 0.000 / 0.000 | 0.020 / 0.020 | 0.000 / 0.000 | 0.357 / 0.335 | 0.460 / 0.457 |
| 8 Library idle 60s | 0.017 / 0.017 | 0.032 / 0.032 | 0.000 / 0.000 | 0.000 / 0.000 | 0.000 / 0.000 | 0.020 / 0.020 | 0.000 / 0.000 | 0.335 / 0.324 | 0.458 / 0.457 |
| 9 B reduced Proof | 0.017 / 0.004 | 0.000 / 0.000 | 0.000 / 0.000 | 0.000 / 0.000 | 0.000 / 0.000 | 0.027 / 0.027 | 0.509 / 0.509 | 0.537 / 0.445 | 0.459 / 0.197 |

**GPU accounting.** Windows attributed all nonzero dedicated/shared GPU
counters in this run to GPU-process PID 33060. Main PID 24544, main renderer
1504, delivery renderer 46328, popped-out Library renderer 22256, backend and
helpers had no nonzero GPU-counter rows (zero in the CSV). A counter query took
a median 1.115 seconds in the external recorder, yielding about one sample
every 2.1 seconds. This limits GPU peak precision. The recorder logged one invalid-counter
error; every step still has GPU samples, including a final sample 777 ms
before the last checkpoint. The error log is retained. GPU counters measure driver
allocations, not ownership by JavaScript object or by window.

The host total already includes the GPU process's host pages. **Do not add
working set to counted RAM, or blindly add shared GPU bytes.** Dedicated VRAM
is separate on this Windows machine; on a unified-memory machine it competes
for system RAM. The shared GPU counters cannot be separated into overlap with
Chromium host RAM versus additional backing with this recording. Thus an
exact non-double-counted unified total cannot be produced here. The prior
5d-only 18–23 MB dedicated / 557–845 MB shared increments are background
context, not independently remeasured or added to these totals.

**Largest holders and their owners.** Classification is based on source
ownership plus observed lifetime, not an allocation-by-allocation heap proof.

- **Backend import peak, up to 3.799 GB counted:** `SessionStore.prepare_session`
  in `sessions.py`, `loader.py`/`raw_import.py`, colour conversion and source-mip
  preparation in `render_cache.py`. Transient working memory in the current
  pipeline; the record does not prove every temporary is necessary. A remains
  current while B is prepared, then `activate_session` replaces `_current`.
  By Grade idle the backend is 0.721 GB. Release: finish preparation and drop
  the decoder/conversion/intermediate references.
- **Open Grade source, 0.509 GB:** `SessionStore._current` and
  `_publish_retained_session_bytes` in `sessions.py`; counts unique source,
  retouch-original and SDR-reference NumPy roots. Needed while open under
  Library decision 8. A and B each report one 0.509 GB source, not two; close
  reports zero and backend drops to 0.200 GB. No evidence here of A's Grade
  session surviving B's activation; allocator retention is not a second live
  session. Release: `SessionStore.clear` through the normal Close photo gate.
- **GPU-process host memory:** 1.133 GB grid peak, 0.658 GB Grade-idle,
  0.662 GB Library-idle; driver allocations are additional/overlapping as
  explained above. Owners include Chromium/Dawn and live Library surfaces
  (`library-scenes.js`, `library-gpu.js`, `library-raw-gpu.js`), Grade
  `HDRWebGPUPreview`, and prepared pipelines (`idle-warmup.js`,
  `gpu-delivery.js`). Grade's allocator reports only 11.874 MB late in Grade
  (10.957 MB source proxies and 0.918 MB tile graph), then zero after close;
  this is not a census of all driver/native allocations. Remaining native
  host/GPU storage cannot be divided reliably into Library scenes, pipelines,
  delivery and driver pools from these counters. It looks like cache/engine
  residency, not proof of a leaked Grade tile. Release: scene/session teardown
  destroys owned resources; releasing the engine/device is needed for its pools.
- **Hidden delivery renderer:** 0.044–0.048 GB settled and 0.081 GB peak
  during reduced Proof, returning to 0.048 GB. `gpu-delivery.js` keeps one
  initialized `HDRWebGPUPreview`/device and pipelines, but resets sessions and
  destroys finishing resources in success/error/finally. This run shows a
  small warm engine, not the earlier 1.99 GB leftover. The exact contents of
  that old hold remain unmeasured; reduced Proof does not exercise full-size
  delivery transfers. Release: job finally clears owned images; closing the
  delivery renderer releases its engine residency.
- **Python helpers:** about 0.261 GB idle in aggregate, briefly 0.470 GB
  with the popout. Spawned Library decode workers in `library_worker.py`;
  mostly interpreter/module working footprint, not a reported image cache.
  Main renderer/main process are around 0.11/0.06 GB Library-idle. Popout
  renderer peaks at 0.106 GB and exits on docking. Release: worker/window
  shutdown releases their process footprint.
- **Named caches:** small relative to the peak (tables above), owned by
  `app_memory.py` registrations, `library-ram.js`, picture/RAW providers and
  `SourceMipCache` in `render_cache.py`. Rebuildable caches, not the multi-GB
  backend peak; retained Grade bytes are separate and not added again to RAM.
  Release: registered cache trim callbacks evict their entries.

**Moderate trim:** three events, during A, B and B's reopen for Proof, at
4.320/4.646/4.065 GB. No ten-second repeating trim loop during the idle minutes.
`desktop/main.js` sends registered main/Library windows the pressure record,
`preload.js` relays it to Library, and `library-ram.js` halves managed shares;
backend `app_memory.reclaim_all` halves registered caches including source mips.
Only the main renderer receives the explicit major-GC request in
`memory-pressure.cjs`; the hidden delivery window is not in that relay and
moderate does not clear native caches. Grade's current source and shader/device
pipelines are not managed cache trim targets. Grade GPU session resources are
reset on photo replacement/close, not by that moderate-cache path. Memory fell
following import completion/trim, but this observation cannot assign the fall
to trim rather than normal completion or collection.

**8 GB unified-memory Mac estimates, not measurements or new allowances.**
The unchanged default ceiling is 2.5 GB, elastic peak 2.75 GB and settled
planning target 1.9 GB. The following rough Windows-derived scenarios start
with counted RAM + dedicated GPU; the high scenario also adds all shared GPU
bytes. The high scenario may double-count host backing. These are illustrative
accounting envelopes, not certified bounds or a prediction of Metal's footprint;
peaks combine independently sampled maxima. Smaller Mac cache shares, different
viewport, driver, compression and physical-footprint accounting can change them.

| Step | Estimated peak GB | Estimated settled GB |
|---|---|---|
| 1 grid and preparation | 2.60–3.53 | 1.96–2.90 |
| 2 browse and fullscreen | 2.59–3.31 | 2.19–2.91 |
| 3 Grade A and edits | 5.62–6.34 | 2.66–3.16 |
| 4 Grade B | 5.60–6.09 | 3.03–3.52 |
| 5 popout and dock | 3.51–4.05 | 2.22–2.68 |
| 6 Grade idle 60s | 2.30–2.76 | 2.23–2.69 |
| 7 close Grade | 1.77–2.23 | 1.69–2.15 |
| 8 Library idle 60s | 1.70–2.16 | 1.69–2.15 |
| 9 B reduced Proof | 4.83–5.29 | 2.18–2.38 |

Both Grade import peaks clearly miss the 2.5 GB target even before any GPU
addition. Idle Grade is near/over the ceiling depending on overlap, and over
the 1.9 GB settled target in both scenarios. Library idle is near that settled
target. Full-size delivery, larger folders and the old persistent hidden-window
hold remain unqualified. No budget, estimate or release-policy change is
proposed in this measurement step.

**Validation:** 797 JavaScript checks passed. Python: 3,051 passed, 3 skipped,
one unrelated failure:
`test_library_live.py::test_remembered_failure_does_not_hide_current_grade_cached_scene`
(expected native live-plan refusal 422, got 200). No backend/Library behaviour
was edited; the failure was left alone and not rerun. Real-app observation is
the focused GPU exercise for this diagnostic work; no export/output/shader
implementation changed. Output started and finished at 29.2 GB (below the 100 GB limit);
raw fast-check logs are retained with the run. Temporary profiles/photos were
removed; no broad cleanup of Steve's existing output was performed.



### November 3: completed shared-source ownership

Library shared preparations now clear their downloaded source reference when the
last requested tier finishes or fails. Finished direct-scene callbacks can retain
the job's lexical context beyond its backend claim; this previously kept about
1.760 GB of full-source samples alive after reclamation in the HDR folder copy.
Only the existing bounded decoded-source cache may retain samples after a yield.
Sharing, native resolution, cache shares, estimates and all approved sizes remain
unchanged. Grade's open source remains counted and uses the existing close gate.


The stronger whole-app check still fails the unchanged peak rule: Grade import
reaches 4.870 GB, although Grade return, close, Single exit and Compare exit
settle below target. Steve kept that separate import peak out of Batch 3c.
The same-folder scroll checkpoint also has unfinished work at 30 seconds;
full retention acceptance is still open (see photo-library, November 3).

- **Owner:** Steve
- **Master PRD:** [PRD](../PRD.md)
- **Last status check:** October 29, 2026, against the code on
  `library-big-folder` (implementation based on `c57c4ee`; validation below).
- **Code:** backend `app_memory.py` (whole-app measurement and admission),
  `library_raw.py` (RAW reader and hand-off allowances), `library_pictures.py`
  (picture cache, hand-off, camera previews), `library_cache.py` and
  `library_screen_previews.py` (disk allowances), `render_cache.py` (Grade
  source cache); frontend `library-tile-pool.js`, `library-ready-window.js`,
  `library-gpu-raw.js`, `library-raw-gpu.js`, `gpu-budget.js`,
  `gpu-render-plan.js`, `webgpu-preview.js` (GPU budgets), `photo-library.js`
  (reclaim on memory pressure).

This file owns **how much memory and disk the app may use, and how that is
split between its parts**. The other module PRDs describe what each cache is
for; the sizes live here. Change a size here first, with Steve's decision, and
then in the code.

**Built, November 1, 2026: one scheduler for Library memory and GPU work**
(merged into `main` as `ae1396a`; X-Trans follow-up `f1a99d4`). It replaced
the fixed 600 MB per-job reservations, double-counted memory and
refusal-as-pressure loops behind the October 29–30 stalls. The finished
design, measurements and history are archived in
[library-resource-scheduler-design-2026-10-30](../../technical/archive/briefs/library-resource-scheduler-design-2026-10-30.md)
(section numbers such as "scheduler 7.20" in this file and in the Library
PRD point there). Approved numbers, which change only with Steve's decision:

- **Ceiling:** the 4 GB rule and user setting in section 3. A peak may exceed
  it by up to 10% briefly, and the app must settle below the ceiling minus
  600 MB. The system reserve (the larger of 2 GB or 10% of RAM) is a hard
  stop.
- **Per-job estimates:** the bytes-per-pixel table in section 3 (AVIF 56;
  X-Trans RAF on the CPU route 45). The scheduler admits jobs by estimate,
  and logs and corrects overruns.
- **What's on screen comes first:** classes Grade/export, now, soon,
  eventually. A fast lane runs small jobs (estimated at 64 MB or less, such as
  camera previews) beside big ones, and a 1 GB floor lets one visible job
  start even when the room is taken.
- **Two developments and two saves** at a time. GPU work runs inside the
  same scheduler, within the Automatic VRAM budget (half the dedicated video
  memory, section 6). Grade and export preempt Library developments at the
  next safe point.
- **Grade coexistence:** a large photo open in Grade pauses Library work with
  a message and a **Close photo in Grade** action.

Known open items: the Grade pause message takes 3–4 s to appear when a folder
is opened (target 1 s; see the Library PRD); intermittent zeroed colour
channels in 42 MP RAW thumbnails since the merge (being tested with one GPU
development at a time); some of the CPU recipes listed in section 8 are
still unqualified.

### October 31: GPU priority and source sharing decisions (Steve)

Library GPU intermediates are disposable at a safe point when Grade or export
needs their memory. Release them and requeue without spending an attempt. Keep
CPU decoded samples only when free to keep within the existing sharp-scene RAM
share; otherwise drop them. **No disk checkpoints and no increased allowance.**
Log the priority wait through release; export should wait well under one second.
This replaces the earlier “not thrown away” rule for GPU work.

M17 sharing between Grade and Library applies only to simultaneous requests
at the same resolution. Grade's full-resolution work and a Library 640
development may both proceed, with Grade priority. **Steve, November 2, 2026:**
the earlier "no new cross-resolution sharing machinery" rule is lifted for
Library-only demand, so a photo opened while its grid picture develops is read
once (a second read costs about 8–10 s on a large RAW plus slow-storage time).
Batch 2 (`68e2b4c`) shares overlapping Library 640/2560 demands for one source recipe:
one admission owns the active preparation and releases it when demand ends.
This adds no retention, cache share or memory allowance; selected native detail
and Grade's full-resolution work remain separate.

### October 31: planning ceiling acceptance and overrun records (Steve)

The whole-app ceiling is a planning budget. While a job runs, memory may
briefly reach **ceiling +10%** (4.4 GB at default 4 GB). After work finishes
it must settle below **ceiling −600 MB** (3.4 GB). The larger of 2 GB or 10%
of system RAM remains a hard physical reserve; never start work that would
cut into it. Existing estimate admission, cache shares, floor and fast lane
are unchanged. This decision supersedes earlier exact-ceiling acceptance here.

The independent measurement harness stops above ceiling +10% or on a reserve
breach, reports peak/overage, active grants and file types, and duration per
sampled excursion. Sampling resolves duration to about 500 ms. A bounded
30-second observation window checks settling after screen work; unfinished
work or no settling is incomplete acceptance, not a relaxed target. Production
logs record crossings/recovery and propose review after repeated excursions
with the same active type. Rates never change automatically; attribution is
association with an active grant, not isolated proof of its cost.

The earlier **4,011,418,177-byte** AVIF sample passes the revised peak rule.
The stopped run did not measure completion or settling. Keep **56 bytes/pixel**,
leave AVIF alone, and rerun the default mixed folder in final acceptance.
Qualified reduced >=100 MP JPEG/PNG/TIFF/linear DNG remain **6/8/6/6**;
native, ordinary and CPU rates stay unchanged. Helper active deadlines cap at
300 seconds with Try again and no broken-photo receipt. Leave the isolated
successful DxO DNG alone; capture its full request error if it fails later.
GPU scheduling and 640-only work remain open; scheduler design section 7.9.

### October 31: phase 3c live memory setting; estimates awaiting Steve

The persistent Settings > Performance memory control is built and applies
without restart, including helper, scheduler, target and scaled cache shares.
It ranges from 2.5 GB to RAM minus max(2 GB, 10% RAM); the default rule is
unchanged. Lowering uses existing reclamation. Giant cells link to Settings
and resume in the same folder after a sufficient increase, without a broken
photo receipt. Three 192 MP sources verified 4 -> 16 GB resume.

JPEG DCT reduction, sequential PNG/TIFF and a qualified root-page linear-DNG
route now reduce before Library development. No cache allowance or approved
estimate changed. **Approved by Steve, 2026-10-31** (not yet in code; each
needs a whole-app recheck): reduced routes >=100 MP use JPEG 6, PNG 8, TIFF 6
and eligible linear DNG 6 bytes per source pixel. Codex proposed 2 for linear
DNG; Steve chose 6 because the line scan's measured whole-app increase
(1.226 GB, about 4.1 per pixel) is double what 2 budgets. AVIF 56 (was 38).
Source peak increments: 100 MP JPEG/PNG/TIFF 322/569/401 MB; 192 MP
791/1101/258 MB; line scan 390 MB. The isolated line's **whole-app** increment
was 1.226 GB, above the 1 GB aim (12.466 s active, within 27 s).

The one permitted test-only 100 MP comparison overlapped all three sources at
4 GB, peak 2.478 GB; its override is removed. Approved rates remain shipped.
Default mixed qualification still fails: AVIF crossed 4 GB at 4.002 GB. At
16 GB, line and 192 MP sources finished; 22/27 finished overall, with five
non-memory refusals. Settings up/down took 62/22 ms, no failure; 89.7 ms
maximum frame gap during those changes. No cache share increase. Scroll-back
on the 48-photo fixture reused presented pictures without source reads; the
reported larger-folder symptom remains unconfirmed. Full evidence and pending
decisions: [scheduler design 7.8](../../technical/archive/briefs/library-resource-scheduler-design-2026-10-30.md#78-phase-3c-live-memory-setting-and-reduced-library-sources-october-31).

### October 31: phase 3a.2 measured admission and native ownership

Admission now also requires measured whole-app bytes plus estimates for grants
not covered by that census plus the incoming estimate to fit the ceiling.
Covered grants are not counted twice. Approved floor, fast-lane, physical-reserve
and oversized-alone rules remain unchanged. Saving retains its memory grant
after releasing a development place; two saves at once is Steve's decision
(2026-10-31). It may limit folder speed: retest two, three and four saves once
the other major changes are in (scheduler design, decision 14).

Fresh scheduler censuses run every half second. Memory endpoints return a
completed census while another walk is busy. Transient spill/packing/index work
runs outside the shared picture lock. Moderate Chromium cleanup collects page
garbage; critical cleanup still requests native pressure. Thresholds, cooldown,
halving and critical zeroing are unchanged.

A Chromium detailed dump identifies 1.099 GB of native GPU transfer memory,
0.810 GB mapped into the main page (shared overlap, not additive), 94 MB GPU
shared images and 390 MB browser upload blobs. Page JS used 11.6 MB. These are
engine-owned native allocations counted in the measured total, not a new cache
share. Retained direct textures report 445.747 MB under the existing sharp
512 MB share and halve on moderate trim. No approved rate/share/ceiling changed.

Cold Aceh peaks were 3.598/3.712 GB with no memory-request timeouts. Mixed phase0
stopped at 4.022 GB after an AVIF decoder exceeded its admitted estimate; this
remains unqualified. See design 7.6 for census coverage tests, native dump and
per-file evidence; bounded routes in 7.7 remain unfinished.

### October 31: phase 3b partial scheduling

Startup upkeep uses the existing 64 MB minimum estimate as eventually work,
yields between safe points, and releases its grant on completion/close. Hidden
window work becomes eventually without changing its estimates or allowances. Native window-state events cover minimisation when Chromium visibility stays visible.
Bounded large-image routes and coordinated unavailable-disk-cache fallback remain
unfinished; all approved rates/shares stay in force. See design 7.7 for why the
transient handoff cannot safely be detached from failed disk storage yet.

### October 31: phase 3a.1 admission cap

Two source/CPU developments may be admitted across windows. This is the approved
count, not a new memory allowance. Quick previews precede new developments; all
estimates, floor, physical reserve and fast-lane limits remain unchanged. A
prepared job still owns its decoded memory through its exclusive GPU wait; no
unaccounted release is used. Corrected cold Aceh peak 3.601 GB.

### October 31: phase 3a scheduler and channel connected

`library_scheduler.py` owns estimate admission, priority/FIFO, the visible
floor, the four-job fast lane, system reserve and disconnected-owner cleanup.
`library_estimates.py` reads headers without decoding pixels;
`library_grants.py` serves one WebSocket per window and in-process waits for
backend work. Live source, CPU, sensor, quick preview and RAW-reader callers
use it. A source-preparation request reuses its window grant.

Room is ceiling minus the approved 1.3 GB starting footprint, cache bytes
capped at their shares, and Grade's unique retained source allocations.
As superseded by phase 3a.2 above, measured whole-app memory is also an admission gate;
operating-system pressure still counts everything. Existing phase 2 trim
cooldown and all approved budgets/shares are unchanged. Waiting is not a
failure or a pressure event. The Close photo in Grade action requires edits
to be drained and saved before releasing the source.

Grant logs include class, estimate, wait and peak alongside the reason. The
peak is the largest sampled whole-app increase since that grant began, not
an isolated job measurement: overlapping work and cache changes affect it;
a short job or unavailable measurements can have no useful peak. An unavailable
measurement is logged once and scheduling continues on estimates.

Cold-folder timing remains outside tolerance; see the performance table and
design 7.6. Phase 3b and the phase 4 GPU broker are not implemented here.

**Decided by Steve, October 31 (to revisit): unknown size.** When a file's
dimensions can't be read from its header, its job is estimated at the
ceiling (the full Library budget, 4 GB on Steve's machine). It then runs
alone, never as the floor, and only when free memory minus the system
reserve covers it. It is logged as "unknown size" with its measured peak.
Revisit if those log lines show real photos taking this path often or
waiting long on small machines; alternatives are in design decision 10.

### November 2: overshoot causes found; estimates unchanged

Steve's November 2 session peaked at 5.14 GB with 35 needless "needs more
memory" refusals. Causes and fixes (`library-avif-gainmap-gpu`):

- **Library window leak** (`80decca`): each grid cell kept its whole
  downloaded source. Gain-map AVIFs left 60-430 MB each; the window held
  2.2-3.4 GB that no cache share counted and reclaim could not free.
- **Refusal after one reclaim** (`a487f9c`): a job up to the ceiling minus
  the 1.3 GB starting memory now waits (retrying reclaim every 10 s) instead
  of being refused. Larger jobs keep the notice.
- **Lapsed reservations** (`2520301`): a running job's unused estimate now
  counts until it finishes, not only until the first sample.
- **Per-type estimates checked, none exceeded** (one development at a time,
  HDR Test Images): DxO linear DNG 0.56-0.62 GB measured vs 1.18 GB estimate;
  DJI DNG/TIFF 0.27-1.10 GB vs 1.32-1.34 GB. No rate change proposed.

Results (90 s cold quick checks): HDR Test Images peak 4.45 -> 3.54 GB,
settled; Play_Raw AVIF copy peak 4.0 -> 2.63 GB, settled, 0 refusals.
The ceiling, 4.4 GB elastic maximum, floor, shares, reserve, saves,
developments and GPU budget are unchanged. The November 1 EXR header gate is
replaced by the assumed-colour decision ([import-and-raw](import-and-raw.md)).

## 1. Purpose

HDR Finisher holds pictures in several processes at once: the Python backend
and its helpers, the Electron main process, the page (renderer) and the GPU
process. Each part has its own cache. Without one owner for the total, each
size was chosen on its own and together they reached about 8.4 GB on a 64 GB
machine (section 7). This module sets one total, divides it, and says how the
app behaves when the machine runs short.

## 2. Principles (Steve, October 29, 2026)

1. **One total for the whole app.** Every RAM cache is a share of a single
   app-wide budget. Adding or enlarging a cache means taking room from another
   share or asking Steve to raise the total.
2. **Size caches from the configured app limit.** The platform defaults
   use the same cache shares. Raising the limit in Settings grows the
   variable shares. Keep fixed working allowances and thumbnail limits.
   Total RAM bounds the setting and small-machine protections. Check
   current pressure separately before committing more work.
3. **Caches are limited by bytes and drop the least recently needed first.**
   Visible photos, then the selected photo and its neighbours, keep priority.
   Redrawing an older photo when scrolling back is acceptable.
4. **Hand-off layers hold only work in flight.** Memory used to pass a picture
   between processes is released once the picture is delivered; it is not a
   second cache.
5. **One kept copy per level.** A photo should not be kept as a RAW file, a
   hand-off copy, a GPU-process copy and a page copy all at once. Each level
   keeps what it needs and lets the others go.
6. **React when the machine is short of memory.** When Windows or macOS reports
   memory pressure, the caches drop their oldest entries early (moderate
   pressure: trim to about half; critical: drop everything that can be made
   again). This follows Chromium's memory-pressure practice.
7. **Working room is reserved, not capped at 600 MB.** Cache shares cap
   retained bytes. Caches leave at least 600 MB free inside the total;
   temporary developments and other jobs may borrow any additional free room.
   Several developments may run together when their reservations fit. Visible
   photos go first; the hard limit is the whole-app ceiling (Steve's
   clarification, October 30, 2026).
8. **Disk and VRAM are separate budgets.** Disk allowances (section 5) and GPU
   memory (section 6) do not count toward the RAM total.

## 3. Decisions

| Decision | Date |
| --- | --- |
| **Whole-app RAM minimum and default.** 6 GB on Windows (16 GB RAM minimum). 4 GB on macOS and Linux, including the 8 GB MacBook Neo, and in the Windows `unified-8gb` profile. The process tree includes Electron main, renderers, GPU-process host memory, the Python backend and helpers. Dedicated VRAM has its own budget. | Steve, 2026-11-16 and 2026-11-22 |
| **User memory setting, like DaVinci Resolve.** Settings ranges from the platform minimum to physical RAM minus the larger of 2 GB or 10%. The ceiling, target, scaled shares, admission and very-large-picture check follow it. Lower saved settings clamp to the platform minimum. Built live and persistent in phase 3c. | Steve, 2026-10-31 |
| **Budget split** as in section 4. Approved as a trial; adjust from measurements. | Steve, 2026-10-29 |
| **Respond to system memory pressure** by trimming caches early (principle 6). | Steve, 2026-10-29 |
| Older pictures may be discarded and redrawn; visible and nearby pictures keep priority. | Steve, 2026-10-29 |
| **Recent thumbnail pool: fixed 512 MB**, sized for an 8 GB machine; not scaled with RAM. Finished grid and filmstrip cells stay built for one screen beyond each edge. | Steve, 2026-10-18 |
| Grade import: no additional full-size photo copies held at once; about 100 MB extra peak working memory is allowed; larger additions need Steve's decision. | Steve, 2026-10-13 |
| **Per-job memory estimates for the Library scheduler** (measured peak plus 25%, from header pixel count, 64 MB minimum per job). Backend RAM in bytes per pixel: camera RAW sensor read 7; JPEG and Radiance HDR 23; PNG, TIFF and linear DNG 28; EXR and PFM 38; AVIF 56 (raised from 38 by Steve, 2026-10-31, after a measured 44.7 overrun); HEIC, HEIF and JPEG XL 52; CPU route, 25 except header-confirmed 6x6 RAF, 45 (Steve, November 1; 587.7 MB measured private peak plus 25%, scheduler section 7.20). Reduced-decode quick preview: 64 MB. Quick preview without reduced decode: 23 × the preview's pixels. GPU memory: the existing `rawBudget` formula. Overruns are logged and raise that type's estimate. Measurements: scheduler design, section 6.11. Built in the Library scheduler (November 1). | Steve, 2026-10-30 |
| **Gain-map AVIF decoder memory and admission (supersedes the uncommitted 3 GB proposal):** reduce native memory without changing decoded samples, then use measured peak plus 25%. Full-source and CPU-fallback gain-map AVIF jobs use **50 bytes/pixel**, 64 MB minimum; headers identify gain maps without decoding pixels. Complete decode-tree peaks (Python, helper, console hosts) were 539,377,662 / 686,570,347 / 1,580,237,384 bytes at 13.7/18.0/42.2 MP. The largest peak-per-pixel plus 25% is 49.12, rounded up to 50. Estimates at 14/18/42 MP are 0.70/0.90/2.10 GB. Plain AVIF source stays at 56 bytes/pixel, plain CPU at 25; quick previews stay unchanged. No ceiling, reserve, cache, fast-lane or GPU limits change. The earlier 3 GB conditional proposal was rejected after it admitted neither photo and was never committed. GPU reconstruction is dropped. Steve authorized the memory reduction, exact samples, and re-estimation from measured peak plus 25% on November 2. | Steve, 2026-11-02 |
| No disk allowance increases without Steve's decision (selected-photo native detail uses the existing full-size allowance). | Steve, 2026-10-19 |
| Superseded: the RAW reader sized from "memory is plentiful (64 GB)" (October 14 disk-reader brief, FastRawViewer's 40 files cached / 12 ahead). Replaced by the fixed shares below. | 2026-10-29 |

## 4. RAM budget

Both platform defaults use the shares below. The cache shares marked
"scales" grow when the user raises the ceiling above the platform default.

| Part | Process | Default share | Scales | Implementation |
| --- | --- | --- | --- | --- |
| App starting memory | all | measured at runtime | no | The Windows PC cold-idle charge was 1.714 GB. Startup allocations count toward the app total. |
| Finished thumbnails | renderer / GPU host | fixed 512 MiB (existing fixed pool) | no | Pool plus visible/nearby canvas estimates report to `thumbnails`; oldest detached cells go first. |
| Sharp selected/nearby pictures | renderer / GPU host | 512,000,000 bytes | yes | Ready surfaces and direct scenes share one byte cap; older finished surfaces/scenes are evicted. |
| Camera previews | backend / helper | 64,000,000 bytes | yes | Aggregate preview LRU claims `camera`. |
| RAW read-ahead | backend | 768,000,000 bytes, at most 12 files | yes | Reader admits actual file/shared-section bytes, including partial reads. |
| Picture hand-off | backend / helper | 256,000,000 bytes | yes | RAW outputs and transient picture bodies share `handoff`; delivered bodies are released. |
| Grade source mips / session frames, masks, hue stages / retained native source | backend / helper | inside working room | — | A 600,000,000-byte aggregate retention cap replaces the separate 256 MiB mip, 192 MiB frame and 96/160 MiB mask limits. Unique array backing is counted once within a session; persistent mips have one retaining owner. Oversized levels are served without being cached. |
| Working room | all | at least 600,000,000 bytes kept free | no | Minimum free room protected from retained caches, not a maximum for jobs. Concurrent temporary reservations may use all remaining room below the whole-app ceiling. |
| **Total** | | **6 GB Windows, 4 GB macOS and Linux** | | Actual process charge is the final gate; shares are approximate and cannot override it. |

The fixed thumbnail decision preserves the existing 512 MiB implementation.
The variable cache shares scale by `1 + (ceiling - platform default) /
(4 GB - 1.3 GB - 600 MB - 512 MiB)`. This keeps both the default shares and
the original number of cache bytes gained per extra byte of ceiling.
`app_memory.py` is the backend owner. Helper cache growth is admitted over
IPC by that owner; renderer caches use its returned share limits and report
actual retained bytes every 500 ms. Disk and dedicated VRAM remain separate.

## 5. Disk allowances

**V1.1 direction, December 22.** Steve accepts a local SSD for scratch as
a minimum on all platforms. Originals can live on slower or network storage.
Start with the system drive and investigate a user-selectable alternative.
The [scratch trials](../../technical/briefs/v1-1-grade-performance.md#scratch-storage--how-much-should-live-on-disk)
will compare reuse after RAM eviction with recalculation. The following
v1 allowances remain in force.

Disk caches do not count toward RAM. Sizes are user settings in the Library
pictures window (1, 2, 5, 10 or 20 GB) unless noted.

| Cache | Default | Code |
| --- | --- | --- |
| Thumbnails (`thumbnail`) | 2 GB | `library_cache.py` `ALLOWANCES` |
| Full-size scenes (`full_size`) | 10 GB | same |
| Saved-grade pictures (`saved_grade`) | 2 GB | same |
| Stored screen previews (protected and unprotected) | 10 GiB, fixed | `library_screen_previews.py` `LIMIT_BYTES` |
| Add-folder media browser | 512 JPEG files | media-browser helper |

Browsing pictures share these allowances. Under `library-pictures/`, JPEG,
AVIF and JSON count toward saved grades. Other files, including NPZ, count
toward thumbnails. See `library_cache.py` for classification and eviction.

Background preparation stops when its allowance is full; cleanup never evicts
protected previews. See [photo-library](photo-library.md) for what each cache
holds and [technical/photo-library.md](../../technical/photo-library.md)
section 9 for file layout.

Grade's temporary native Clean Grain result uses the existing
full-size scene allowance. If it is short, Grade removes the oldest
disposable full-size previews until the reservation fits. It keeps protected
pictures, the selected photo's detail scene and all active scratch files.
Grade reports whether the drive or the allowance is short of room. The ledger
reserves the file's full logical size before allocation and releases it with
the photo or when preparation is replaced. Startup releases abandoned
reservations. The 42.39 MP Sony uses
678,236,160 bytes on disk at 16 bytes per pixel. Reads and writes use bounded
tiles and the original stays resident. The 600 MB Grade retention cap and
all disk settings retain their prior values. A Sony 100%-to-Fit draw still
sampled 4.55 GB for the whole app, so this change remains unqualified
against the 4 GB ceiling. See the
[performance table](../../technical/performance-table.md).

## 6. GPU memory (VRAM)

VRAM is a separate budget, set per device in `gpu-budget.js` and
`gpu-render-plan.js` (automatic policy 2 GiB; smaller on software or limited
adapters). Grade's GPU tile caches trim against it in `webgpu-preview.js`.
Library RAW development, delivery and Grade share the GPU broker's budget.
Library developments and finished-cell draws now take their allowance inside
the one Library scheduler (phase 3c.2 Part B, October 31): up to two
developments share the GPU when their estimates fit the Automatic VRAM budget
(half the detected dedicated video memory; the Library reports the same budget
as Grade, not the 2 GiB policy default), finished cells draw on a small
allowance without waiting for a development lease, and Grade or export preempts
a Library development at its next safe point. Library GPU RAW keeps at most
384 MiB of developed scenes (`library-raw-gpu.js`). Details:
[preview-and-gpu](preview-and-gpu.md).

GPU-process **host** RAM (Chromium's copies of uploads and canvases) does
count toward the RAM total, and grows with the number of live canvases.

## 7. Current state and measurement (October 29, 2026)

Budget implementation is in progress on `library-big-folder`. The five-minute
manual checkpoint below restores retention under the ceiling. The lock criterion
and broader CPU qualification remain open; full ten-minute/driver validation is deferred.

**Windows gate since November 22:** sum the current private commit of
Electron main and its descendants. Older results below measured proportional
resident pages, which can undercount singly mapped pages and fall after
a working-set trim. [Current Windows policy](#november-22-windows-private-commit-and-6-gb-default)

The independent Python observer samples approximately every 500 ms, outside
the app's process tree, even when renderer/backend requests stall. It records
per-process charge, ordinary working set, Electron role, latest owner cache
bytes/share and renderer estimates. Cache telemetry carries its own timestamp:
it is asynchronous, not a simultaneous heap census. An unreadable live
process fails measurement rather than being charged zero. The gate stops at
the first sample above the exact ceiling. Plateau assessment requires no
sustained rise in the final two minutes, allowing a 5% band for OS/allocator
variation; this tolerance never applies to the ceiling. Cache bytes explain allocations;
they are not added to process bytes a second time.

On macOS the implemented sampler uses the kernel's `proc_pid_rusage` physical
footprint charge, with resident bytes alongside it, and libdispatch memory
pressure events. This platform path has not been validated on this Windows
machine. See Apple's [rusage structure](https://github.com/apple/darwin-xnu/blob/main/bsd/sys/resource.h).
Windows pressure uses commit-aware headroom and memory resource notifications. Moderate pressure trims
oldest reconstructible entries toward half; critical pressure drops them.

**Electron main investigation:** the earlier 1.040 GB resident sample had only
8.1 MB of live JavaScript heap (and 4.3 MB external). The large increase was
outside the JS heap. Live picture uploads converted Blob bodies to
ArrayBuffers; Electron's auth `webRequest` hook exposes byte uploads in main.
Uploads now retain Blob backing and the hook records any remaining byte
uploads. This removes the identified bulk-copy path; its effect and the main
process high-water mark must be established by the scroll gate. It is not yet
a proven explanation of every historical spike. See [Electron request details](https://www.electronjs.org/docs/latest/api/web-request).

Earlier scroll numbers used summed working sets (latest 4.233 GB at 255 s)
and cannot be compared directly with this gate. Historical records remain in
`codebase/output/big-folder/`.

**Fast checks:** Python 2,729 passed / 3 failed / 3 skipped; JavaScript
662 passed / 2 failed. The five failures are previously recorded: adjustment
preset source contract, RGB publication fixture, retouch capture-cache fixture;
selected fallback and Single ready-window JS fixtures. The 91 focused
cache/helper checks pass. The combined run also covers restoring the helper
adapter after its in-process test. Real-folder scroll remains pending.


October 29 validation follow-up: the first completed 600.651-second scroll
stayed below 4 GB (2.585 GB peak, about 2.06 GB at the end), but finished
picture caches remained empty, so this does not establish the browsing goal.
Delete confirmation on the disposable PNG was 993 ms and cancelled; protected
project hashes were unchanged. RGB-native and codec-native passed. Scroll-cache
failed waiting for finished cells; background-activity failed waiting for its
Pause indexing control. Precision-source and live-native could not create
hard-linked fixtures on the exFAT D: volume. Admission now distinguishes a
busy 600 MB working slot from low total RAM: queued work must not reclaim the
current picture. A regression check covers that distinction. Shares are unchanged.
The repeated scroll records finished-cell counts explicitly; validation remains open.


**Paused at Steve's request, October 29.** Latest code is `3c446d9`
(after `b567c15`), still on `library-big-folder`; no push or merge.
The repeat used a disposable NTFS Windows TEMP profile. It was stopped by
request after approximately 230 seconds of independent sampling, before
completing the ten-minute gate or repeating Delete. Peak charge was
3,919,898,910 bytes; final sample 2,490,635,991 bytes. Two finished grid
cells were observed, and finished/camera/sharp bytes were retained. This is
partial evidence only: no plateau verdict. The peak had backend charge about
1.859 GB, GPU host 1.046 GB, renderer tabs 0.584 GB and main 0.143 GB;
main ordinary resident was about 0.216 GB at that sample. Backend temporary
allocations need investigation against the 600 MB working room before claiming
one enforced whole-app ceiling. No shares were changed.

| Share | Peak sample bytes / limit | Pause sample bytes / limit |
| --- | ---: | ---: |
| thumbnails | 51,892,480 / 536,870,912 | 57,945,600 / 536,870,912 |
| sharp | 0 / 512,000,000 | 80,768,000 / 512,000,000 |
| camera | 6,796,834 / 64,000,000 | 57,811,826 / 64,000,000 |
| raw | 0 / 768,000,000 | 0 / 768,000,000 |
| handoff | 26,310,222 / 256,000,000 | 168,059,324 / 256,000,000 |
| working | 0 / 600,000,000 | 0 / 600,000,000 |

Longest recorded lock hold in this NTFS repeat: `reconcile`
375 ms. The earlier exFAT-profile run recorded a 1,344 ms
startup copy observation, 656 ms during scrolling, and a 547 ms index batch.
The 250 ms requirement remains open wherever exceeded.

Fast checks after the admission follow-up: Python 2,730 passed / three known
failures / three skipped; JS 662 passed / two known failures; ten focused
memory checks passed. The six driver results above predate this follow-up;
they are not a validation of `3c446d9`. Their total run time was under eight
minutes, sequentially, with no 15-minute stall or 75-minute cap reached.
Protected hashes were checked again after stopping and are unchanged.

Resume: inspect the repeat's backend temporary allocations and lock timings;
finish auditing RAM caches against the single owner (including Grade session
frames/masks), and resolve hand-off cancellation/delivery lifetimes. Then run
fast checks and the full ordered scroll/Delete/six-driver sequence. The two
hard-link fixture drivers require an NTFS fixture strategy; D: is exFAT.
Evidence is retained under `codebase/output/big-folder/budget-validation/`
and `budget-validation-repeat/` (JSONL plus per-PID CSV, cache peak/end CSV for
the completed first run, backend logs and each driver result). Temporary
measurement profiles and driver photo scratch are removed. The three original
untracked items were left untouched. Steve asked to resume; the next gate will run after the follow-up fast checks.

Resume follow-up: camera/original quick-preview extraction now obtains the
existing 600 MB working reservation before allocating; queued previews wait
asynchronously rather than occupying the request worker pool. Cache hits bypass
decoding and admission. Grade session caches now register with the same owner;
the old independent frame/mask/mip defaults are removed. Critical pressure can
discard those cached levels and rebuild them. Failed deferred publication
releases its hand-off payload in `finally`. Unreadable live Windows processes
now fail measurement also when opening/querying the process fails. Reconcile
yields between individual photos, and photos with no virtual-copy state no
longer create an empty baseline transaction. Shares remain unchanged.
Forty focused memory/Grade/live checks passed; the broader 111-check group had
110 passes and the previously known RGB publication fixture failure. Full
fast checks and the ordered gate are in progress; these changes have not yet
established the ten-minute goal.

Sustained OS moderate pressure trims once when entered, rather than halving
every sampling tick. Actual budget overruns continue reclaiming until working
room is available; critical pressure still clears reconstructible caches.

**Decided by Steve, October 31 (for scheduler phase 3, not built).** The
4 GB ceiling becomes the budget for normal Library work, not a hard stop:
- Photos on screen keep a floor: one ordinary photo at a time may run even
  when that takes the app over 4 GB, if its estimate is 1 GB or less (floor
  allowance, Steve, October 31).
- One large job at a time may also go over 4 GB.
- While a large photo is open in Grade, a large Library photo pauses with a
  clear message and a **Close photo in Grade** button. Grade stays fully
  usable.
- The hard stop is the computer's free physical memory minus a system
  reserve: the larger of 2 GB or 10% of RAM (Steve, October 31). A job
  that would cross it waits with a message; it is never
  marked failed.

- Quick previews have a fast lane of 64 MB, up to four at once; JPEG quick
  previews use a reduced decode (15–51 MB instead of 218–762 MB). A larger
  quick preview joins the normal queue with its own estimate.

Details: design section 7.6 and decisions 3, 4, 6, 8 and 9.

**Replaced October 30 (scheduler phase 2).** Pressure now comes only from
measurement and the operating system, never from a refused admission:
- **moderate:** measured whole-app total above the target (ceiling minus
  working room), including above the ceiling, or OS moderate pressure.
  Caches halve.
- **critical:** OS critical pressure only. Reconstructible caches are
  dropped. Our own ceiling being exceeded is not critical, because pictures
  dropped then could not be made again while admissions are refused.

The Electron main process trims when the level rises, then at most once every
10 s while it lasts (Chromium's practice), and logs each trim as
`memory_trim`. Chromium's pressure signal, the windows' cache trims and the
backend reclaim all follow that one decision. No size, share or ceiling
changed. The 600 MB per-job reservation stays until phase 3.

Follow-up fast checks: Python 2,731 passed / three known failures / three
skipped (481 s); JavaScript 662 passed / two known failures. Python failures
remain the scoped-preset contract, RGB publication guard fixture, and retouch
CaptureCache deferred-store fixture. JavaScript failures remain the selected
CPU decoder fixture and missing Single screen-preview stub. No shares changed.
Tests that formerly forced independent frame/mask limits now force eviction
through an injected smaller owner budget and preserve live-mask priority.


**Resumed gate, `f56075a`: STOP at 162.212 seconds of scrolling.** The
independent observer measured **4,425,675,331 bytes**, above the exact
4,000,000,000-byte ceiling. It stopped the app and skipped disposable Delete
and all six drivers, as instructed. There is no ten-minute plateau result.
The last sample is also the peak. No finished grid canvas was counted in 161
responsive scroll replies (longest reply gap 1,020 ms), with 11,089 listed
photos. This does not establish usable visible/nearby redraw behavior.

The process curve below uses GB (1e9 bytes) and seconds from observer start;
startup precedes scrolling by about 13 seconds. Full individual-PID samples
are in `codebase/output/big-folder/budget-validation-resumed/process-curve.csv`.

| Observer seconds | Main | Tabs combined | GPU host | Backend | Helpers combined | Total |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | 0.049 | 0.150 | 0.400 | 0.094 | 0.239 | 0.960 |
| 30 | 0.120 | 0.287 | 0.951 | 0.142 | 0.256 | 1.784 |
| 60 | 0.234 | 0.325 | 0.939 | 0.315 | 0.256 | 2.098 |
| 90 | 0.089 | 0.326 | 0.863 | 0.277 | 0.256 | 1.841 |
| 120 | 0.090 | 0.466 | 0.899 | 0.284 | 0.257 | 2.026 |
| 150 | 0.106 | 0.450 | 0.918 | 0.281 | 0.257 | 2.041 |
| 175.5 (peak/end) | 0.109 | 0.339 | 0.908 | 0.289 | 2.750 | 4.426 |

Total also includes the utility, Python launcher, crash handler and console.
At peak/end the four helper PIDs charge 2,562,018,742 (39240), 62,469,266
(5728), 62,521,929 (44116), and 62,771,785 (18680) bytes. Backend 47364 charges
289,033,654; main 14656 109,026,157; tabs 47944/3908 291,900,854/46,738,285;
GPU 15124 907,769,563. The sharp spike is in helper 39240, coincident with a
`live-scene` job for `_DSC3289.ARW` starting about five seconds earlier.
This is a temporary-allocation failure while the 600 MB working reservation
is held, not evidence that a cache share should increase. Its allocation path
remains to be bounded within the agreed working room.

| Owner cache | Bytes at peak and end | Share bytes |
| --- | --- | --- |
| Thumbnails | 2,160,000 | 536,870,912 |
| Sharp surfaces/direct scenes | 0 | 512,000,000 |
| Camera previews | 5,635,374 | 64,000,000 |
| RAW read-ahead | 0 | 768,000,000 |
| Hand-off | 140,049,380 | 256,000,000 |
| Retained working caches | 0 | 600,000,000 |

The owner telemetry is 374 ms older than the peak process sample. The latest
renderer thumbnail estimate is 25,200,000 bytes (sharp zero), showing that
asynchronous reports can differ; both readings are retained in JSONL. Working
reservations separately total 600,000,000 bytes. Reported cache bytes are well
inside their shares despite the helper's excess temporary allocation.

Main's maximum charge was 237,823,122 bytes, maximum ordinary working set
306,454,528, and its largest observed byte upload 15,102 bytes. The former
0.90 GB rise did not recur in this short run; this is not a ten-minute bound
or a complete explanation of the historical spike.

Lock maxima: `marks_read` 110 ms, `marks_read_copies` 125 ms, `index_scan`
31 ms (`index_batch` 0 ms). The longest remaining hold was **734 ms in
reconcile**, still over the approximately 250 ms requirement, at shutdown
immediately after the ceiling sample. Splitting to one photo is insufficient
for that database/filesystem scope. The historic Delete/morning-freeze
causation remains unproven as described above.

Delete confirmation: **not run**. `library-scroll-cache`,
`library-precision-source`, `library-rgb-native`, `library-live-native`,
`library-codec-native`, and `library-background-activity`: **all not run after
this commit because the preceding ceiling gate stopped**. Earlier results
are historical, not validation of `f56075a`. The protected project hashes
remain unchanged; the owned C: profile and disposable Delete fixture are
removed. D:/Photos was only read. Output remains 2.0 GB, below 100 GB.
Evidence: `measurement.json`, `measurement-memory.jsonl`, `process-curve.csv`,
`cache-peak-end.csv`, `analysis.json`, and `measurement-backend.log` in
`codebase/output/big-folder/budget-validation-resumed/`.


### October 29: bounded CPU ARW picture

The no-GPU ordinary ARW thumbnail/screen development now processes full-resolution
sensor bands with 32-row halos and temporary planar files. It retains only the
640/2560 reductions in memory. Opposed-colour highlight coordinates are scanned
in bounded batches. This is a working-allocation change; no share or total changed.

With GPU delivery explicitly disabled, the complete visible CPU fallback for
`DSC07060.ARW` (7968 x 5320, 42.4 MP) returned a finished picture in 25.61 s.
The helper's proportional resident peak, including its baseline, was
**328,528,456 bytes**, within the **600,000,000-byte** working room.
Before comparing pixels, the proposed finished-SDR tolerance was average colour
difference below 1 and p99 below 2. Against the former full-image CPU route,
mean Delta E 76 was 0.0584 and p99 0.1948: inside those limits.

Qualification covers ordinary ARW, opposed-colour highlights, no saved repairs,
and edges at most 2560. Other formats, edge-colour, saved repairs and native CPU
inspection still use the previous development path and are **not qualified within
600 MB**. This is not a claim that every no-GPU recipe is bounded.
Evidence: `codebase/output/big-folder/cpu-bands-validation.json` and
`cpu-bands-parity.json`. Fast Python: 2734 passed, three existing failures,
three skipped. The existing failures are the scoped-preset source contract,
RGB publication fixture and retouch CaptureCache fixture. CPU-focused numerical
checks pass. No protected project was saved over.


### October 29: five-minute manual checkpoint after afcca55

Steve shortened this round to five minutes and deferred all six Library drivers
until before merging to main. The code is committed on `library-big-folder`;
there is no merge or push. Shares and the 4,000,000,000-byte total are unchanged.

Memory shortage now keeps source development on the GPU admission queue. The
page only selects CPU after a missing/software/lost GPU; generic development,
transfer and memory errors cannot select it. Capacity refusal in the backend,
including bounded DNG metadata/storage limits, answers pending. Unsupported GPU
source recipes report an error rather than silently selecting CPU. Idle and
speculative requests do not start CPU development; visible work has priority.

The regression had multiple contributing paths. At f56075a, camera-preview
requests began waiting for the entire working slot while holding browser HTTP
connections. The GPU source owning that slot needed those connections for
admission and handoff. Preview refusal now returns 202 immediately, and the
page retries without occupying a connection. Scrolling also cancelled every
loading cell, even overlapping ones; reconciliation now cancels only departed
cells. Finally, the ordinary Bayer reservation charged 44 bytes per photosite
although measured live allocations fit 28 plus the existing fixed overhead.
That estimate evicted finished surfaces before actual pressure. Complex graphs
retain their larger estimate. A 42 MP GPU ARW measured 1,041,881,888 live bytes
inside the new reservation. Direct RGB scenes are stored before eviction, so
reclaim does not discard the only finished scene. No share was enlarged.

The first five-minute attempt was **not a retention pass**: thumbnail bytes
fell to 102,221,440. The final run below is the manual checkpoint: thumbnails
rose toward their 512 MiB share and remained retained at the end.

**Memory/retention pass, overall gate incomplete.** At 2560 x 1440, the final
read-only D:/Photos scroll lasted 300.444 seconds. Peak proportional
resident process-tree charge was **3,075,009,385 bytes**; scroll end was
**2,737,641,174 bytes**. The maximum finished visible grid-cell count was
30; the last count was 5. These are visible canvas counts, not a total
of cached photos. Transient zero counts while moving do not mean empty caches.

| Scroll seconds | Main | Tabs | GPU host | Backend | Helpers | Total GB | Finished visible cells |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 0.054 | 0.166 | 1.313 | 0.099 | 0.255 | 1.915 | 0 |
| 60 | 0.196 | 0.472 | 0.978 | 0.291 | 0.256 | 2.223 | 5 |
| 120 | 0.154 | 0.610 | 1.008 | 0.444 | 0.257 | 2.506 | 18 |
| 180 | 0.326 | 0.549 | 0.953 | 0.249 | 0.257 | 2.367 | 0 |
| 240 | 0.120 | 0.609 | 1.077 | 0.396 | 0.257 | 2.492 | 12 |
| 300 | 0.173 | 0.726 | 1.039 | 0.422 | 0.257 | 2.652 | 5 |

The total includes utility, launcher, crash-handler and console processes in
addition to the groups shown. It did not cross the ceiling. There is **no proven
plateau**: five minutes ended while thumbnails were still accumulating. This
is not the deferred ten-minute endurance result. Full per-PID samples and
one-second finished-cell counts are in `process-curve.csv` and
`finished-grid-cells.csv` beside `measurement-memory.jsonl`.

| Share | Bytes at process peak | Bytes at scroll end | Share bytes |
| --- | --- | --- | --- |
| thumbnails | 298,760,960 | 335,690,880 | 536,870,912 |
| sharp | 0 | 0 | 512,000,000 |
| camera | 50,084,241 | 60,949,335 | 64,000,000 |
| raw | 0 | 0 | 768,000,000 |
| handoff | 112,143,180 | 110,408,954 | 256,000,000 |
| working | 0 | 0 | 600,000,000 |

These are latest asynchronous owner reports: 563 ms before the peak and
845 ms before scroll end. The working reservation is separately 600,000,000
bytes at those samples; retained working-cache bytes are zero.

Longest scrolling marks-lock hold: **360 ms**, `marks_read` in accepted listing,
plus a **281 ms** picture-error revision hold. Both occurred during normal use,
so the approximately 250 ms criterion **fails**. Reconcile connection open/close,
pin reads and known-path stat checks now occur outside its marks lock; this does
not establish that all remaining read/revision scopes are short enough. The
historic 734 ms shutdown reconcile observation stays open separately.

Disposable-copy Delete confirmation took **40 ms**; it was cancelled and the
copy remained intact. Earlier, the bin size/count query independently took
34.97 s. Planning now selects the local-drive RecycleItem route without enumerating
the bin. Actual recycle failure still leaves the file alone and cannot silently
permanently delete it. All three protected project hashes were unchanged;
D:/Photos was read-only. Owned measurement profiles and fixtures are removed.

The isolated cold `_DSC3289_DxO.jpg` development took **2.098 s**, with upload
42.7 ms and reduction 115.3 ms; the resumed run reported 2.04 s and 4.24 s for
those stages. Admission request maximum was 4.7 ms in isolation. Those stopwatch
stages include asynchronous admission/network time, not GPU timestamp intervals.
The RGB GPU algorithm is unchanged against main 8ff72f8; the newly blocked
preview/admission path and request contention explain the multi-second stage
inflation. This is a supported contention diagnosis, not proof that all cold
latency regressed or recovered: **the earlier sub-second cold target is not yet
re-established**. The ordinary permit now lasts at most 100 ms instead of one
HTTP request per band; cancellation still checks each boundary (DNG keeps 20 ms).

Fast checks: JavaScript **665 passed, one existing failure** (Single test lacks
HDRLibraryScreenPreviews); Python **2734 passed, three existing failures, three
skipped** (the three exceptions named in the CPU note above). The later reconcile
change passed 40 focused membership/delete checks, with two real-bin cases
excluded from that focused rerun; full Python already covered those cases.
Six Library drivers and the full ten-minute scroll were **not run**, as requested.
Output ended at 2.1 GB, under 100 GB.

Evidence: `codebase/output/big-folder/five-minute-reviewed/measurement.json`,
`analysis.json`, `process-curve.csv`, `cache-peak-end.csv`,
`finished-grid-cells.csv`, `measurement-memory.jsonl`, and `measurement-backend.log`.
JPEG isolation: `codebase/output/big-folder/jpeg-isolated.json`.

### October 30: badminton cache and admission checkpoint

Waiting for working memory now stays in the ranked waiting queue, outside the
active source slots. Admission uses short requests with no connection retained
between retries. Metadata also returns pending while its helper lane is occupied
by a source. A GPU development that cannot fit must not block a smaller cached
draw that can fit. Newly visible development can cancel an offscreen source
parked at GPU admission and release its working reservation. No ceiling, share,
decoder version or GPU algorithm changed.

The scene-key regression was validation materialising the neutral
`edge_colour_expand_percent=0.5` in authored RAW settings. Canonicalising that
default restores the exact earlier keys for DSC07209/17/23/11/16; all five NPZs
still exist in the real managed cache. This was a key change, not eviction or
failure to store. Default-source and finishing-only reuse remain covered.

The incident's 23:21:34 checks for DSC07232 onwards were untraced idle-warmer
checks, not proof of completed visible-cell requests. The historical 50-second
holder cannot be identified from that log alone. Reproduction did identify
metadata connections held for seconds, hydration gating pictures for 6–11 s,
and an ungranted large GPU reservation blocking fitting draws; these gates are
removed. Grid read-ahead is cache-only and follows the viewport; full idle
warming waits until visible cells finish and every picture queue is idle.

Final isolated 2560 x 1440 scripted run: eight scroll positions through the
DSC0720x–0725x rows, six-second pauses, copied index and retained scenes in an
owned disposable profile; original photos only read. No drivers or ten-minute
run. Independent process-tree proportional-resident sampling at 0.5 s peaked at
**1,899,322,216 bytes**, below **4,000,000,000**. At that sample (bytes): Electron
PIDs 41804=52,827,282; 1176=1,277,063,753; 22092=134,579,346;
20488=37,771,556; 30636=17,890,157; 33316=8,462,336. Backend Python
39556=114,848,329; helper PIDs 38820=62,855,460; 20644=64,616,740;
14216=62,924,507; 40076=62,703,908. Python launcher 38328=1,014,052;
conhost 15548=1,764,790. Raw working-set sum was 2,344,562,688 bytes; it is
not the ceiling charge because it double-counts shared resident pages.

Of 73 ARW grid request attempts in those rows, 41 presented before leaving the
viewport/end: 31 unedited (1.665–11.551 s, median 3.938), ten edited
(3.587–5.323 s, median 4.371). **40 presentations exceeded 2 s**; 32 attempts
had no finished thumbnail before scroll/end, all observed unfinished for over
2 s in viewport snapshots (CSV records those lower bounds separately).
These are actual trace-ID joins
to compositor presentation, not DOM insertion matches or assumed successes.
This is not a complete latency pass. DSC07209 and DSC07211 presented on return
in 3.884/4.495 s; the other three named edited photos were scrolled away before
presentation. None of the five was redeveloped. Actual GPU admission order was
the exported DSC07198 Version 1 JPEG five times (cancel/retry), then DSC07259.ARW.
Earlier incident order was DSC07209 → 07217 → 07223 → 07211 → 07216.

Fast checks: final JavaScript 669 passed, one existing Single fixture failure
(`HDRLibraryScreenPreviews` missing). Full Python during iteration: 2725 passed,
13 failed, three skipped; ten failures introduced by the intermediate key fix
were corrected and rechecked (109 passed, one existing RGB fixture failure).
Final focused admission/key tests: 46 passed. The other existing Python failures
are the scoped-preset source contract and retouch CaptureCache fixture. No broad
rerun after those focused corrections. Protected project and photo-sidecar
hashes were unchanged; no page errors. Steve should try this checkpoint before
further memory work; the earlier deferred work below stays open.

Evidence under `codebase/output/badminton/`: `scroll.json`, `cell-timings.csv`
(every request, including missing results and >2 s flags), `summary.json`,
`restored-scene-keys.json`, `backend.log`, and fast-check logs. Owned copied
profile/cache scratch is removed after measurement; evidence is retained.
Output started and ended at 2.1 GB, below the 100 GB limit.

### November 25: shared-memory admission for Grade preview

The November 24 MacBook Neo session at `65046433` reached 6.03 GB and
started a tiled preview at 5.70 GB. Grade now checks shared app headroom
before uploading a source and before replacing a tiled target, tile graph
or Direct graph. If headroom is short, it reclaims unused resources,
drains submitted work and refreshes the process census before refusing.
The last picture remains visible while the screen-sized CPU replacement
is prepared.

The ledger includes the whole-picture and sharp Clean Grain swaps even
while both are live. The retained tile target is a separate texture.
On Apple Silicon only growth after the last process census is added,
since the census already includes graphics memory. Presented Denoise
tiles have retention priority only within the existing allowance.
No app ceiling, GPU budget, cache share or tile dimensions changed.

### November 29: native Denoise cores and middle zooms on 8 GB

Visited middle-zoom Clean Grain levels give way to native Denoise; only the
level nearest Fit, the visible one and the other lane's stay protected.
**Waiting on Steve:** one view's native cores may exceed the Denoise share by
at most three of the four scratch tiles the non-core route holds (never both). This
stopped every 80-100% picture being rebuilt on the MacBook Neo. They stay
evictable under pressure and pass the app and GPU admission gates.
**Waiting on Steve:** below 70%, Clean Grain uses the largest zoom level within
half the Denoise share of an empty budget (16 bytes a pixel). On the Neo a
42 MP photo at 60% uses the 45% level, so it is slightly soft instead of being
refused. Reclaim now includes reservations and growth since the last census.

### December 2: 512 × 512 native Clean Grain view

CPU-backed native Grade stores the prepared packed cores in the existing
Denoise tile cache. At most two 4 MiB payloads and their two uploads are
charged together through the queue fence. GPU colour cores store the exact
blended half-float input and use one packed core as scratch. A warm
cache-only draw can retire its duplicated raw ROI when its masks do not
need source pixels. Already funded cores can stay through a no-growth
redraw, still subject to shared memory reclaim. The Fit and reduced levels
remain separate. Cache shares, the HSL cap and the whole-app ceiling are
unchanged.

### December 2: Stage-local Film input in bounded Grade

Live and exact split draws each own a temporary RGBA16F rectangle after
Local Adjustments. It is admitted with the shared tile graph, upstream HSL and
Denoise assembly work, and any additional source cores. It cannot exceed
96 MiB or a device texture dimension. A planning refusal uses the original
one-phase draw. The temporary texture stays charged through its GPU fence
even if the draw is cancelled. A stationary release keeps the same graph,
HSL capacity and Denoise assembly as its live draw when the inputs and
admission route agree. No cache share or app ceiling changed.

### December 2: Bounded Grade core batches on the research branch

One shared work texture shape serves the upstream and Film batches.
Batching adds at most 64 MiB of tile graph scratch, bounded by 2 million
pixels or the original one-tile shape if that is already larger. It also
respects the device texture dimension. The added Detail log-luminance
plane is charged at 4 bytes per pixel until retired. App and GPU admission
account for assembly, HSL and presentation together and can keep the
original tile route. This does not raise the native Denoise cache allowance,
HSL cap, GPU budget or 4 GB whole-app ceiling.

## 8. Open work

- **After v1, adaptive delivery selection.** Steve, December 15, 2026.
  Investigate the causes of system pressure during paired GPU transfers
  and CPU encoding, including overlap with other processes. Determine
  how app usage, available system memory and shared graphics allocations
  should inform [renderer selection](export-and-proof.md#6-open-work-in-order).
  Keep the original Neo failures and matched CPU control for comparison.
  Preserve the v1 reserve checks pending that broader work.

- **WDDM shared GPU memory on Windows laptops.** Integrated graphics textures in shared RAM sit outside private commit and are covered by system headroom today. Future accounting needs to avoid counting Chromium staging buffers twice.
- **Windows Job Object.** `PeakJobMemoryUsed` would catch encoder spikes shorter than the 0.5 s poll and job membership would cover orphaned grandchildren. Chromium's nested sandbox jobs need care.
- **Pagefile-backed shared memory.** `DeliveryMemory` and `library_raw` shared sections sit outside private commit. Admission reservations and commit headroom cover them today.
- **OpenBLAS reservation.** The library commits about 373 MB that it leaves untouched. Reduce it only if a benchmark shows no slowdown.

- Bound and qualify the remaining no-GPU CPU recipes listed above; only the ordinary ARW path has the measured 600 MB result.

Steve requested a manual try before the full ten-minute scroll and six drivers.
Do not run that deferred sequence in this round or increase shares. The latest
five-minute run passed memory/retention but did not pass the normal-use lock
criterion: shorten the 360 ms marks-read and 281 ms revision scopes. Broader CPU
recipes remain unqualified within the working room as listed above.

- Camera-preview admission, Grade cache ownership and single-row reconcile
  scopes are implemented; their whole-app effect still needs the gate below.
- Complete the ordered ten-minute read-only scroll, disposable Delete timing,
  then six sequential Library drivers. Stop if process charge crosses the
  ceiling. Record peak/end cache shares and per-process curve here.
- Confirm Electron main levels off after removing the byte-upload copy path.
- Validate macOS measurement/pressure on a Mac before claiming parity.
- Lock changes move path probes and grade/copy observation outside the outer
  marks read lock, and split index writes into single-row scopes. Measure the
  longest remaining hold; a slow filesystem/database call can still exceed
  250 ms, which must remain open if observed.
- The 33.516-second Delete planning hold was a later reproduction, not an
  identified holder in the October 29 08:17:32–08:17:50 incident. That incident
  recorded waits around 18.2 s without the outer holder's stack. The later
  hold can explain such a wait in principle, but cannot establish causation.

## 9. Rules for agents

- Any change to a size, share or the total is a decision for Steve. Record it
  in section 3 and update section 4 in the same commit as the code.
- A new cache must name its share, its process and what it drops first.
- Report memory per process and in total, using the method in section 7.

**November 1: exact finished Library thumbnails.** The backend stores
`library-thumbnails/<identity>.surface` in the existing 2 GB thumbnail disk
allowance, counted and trimmed by `LibraryCache` alongside source scenes.
Oldest managed files go first under its existing disk policy. The file holds
a JSON identity/dimensions header and lossless DEFLATE blocks containing the
exact GPU presentation bytes; HDR/SDR and canvas format have distinct keys.
No retained RAM index or pixel pool is added. Restored renderer canvases use
the existing fixed 512 MiB thumbnail share; oldest detached cells go first.
Request-owned compressed bodies, GPU readback and response buffers are
transient working memory and released after transfer. Captures share the
existing two screen-preview save places, and local reads use the existing API
worker pool. No ceiling, floor, reserve, share, development concurrency, GPU
budget, per-type estimate or disk allowance changes.
- Sources for this approach: darktable's fixed memory presets
  ([memory & performance tuning](https://docs.darktable.org/usermanual/4.8/en/special-topics/mem-performance))
  and Chromium's memory-pressure listener
  ([memory_pressure_listener.h](https://android.googlesource.com/platform/external/chromium_org/+/03339f7/base/memory/memory_pressure_listener.h)).

### October 30 retry: saved scenes and working room

Steve clarified that shares cap what caches **keep**, rather than partitioning
RAM into exclusive job slots. The 600 MB is a minimum kept free, not the
maximum for jobs. Development admission now compares actual whole-app charge
plus outstanding reservations plus the requested bytes with the unchanged
4,000,000,000-byte ceiling. It no longer clamps a request to 600 MB or forces
all concurrent jobs into that amount. Visible-first scheduling stays in the
ranked Library queue. Retained Grade levels keep their own 600 MB aggregate
cap and are not evicted on every new admission or ten-second lease renewal;
they are reclaimed when total room is needed. Cache growth leaves the working
minimum free. Reservations conservatively include work already reflected in
process charge; this can refuse work before the measured ceiling when its
additional reserved bytes would not fit. It is not a 600 MB slot refusal.

The fixed slot was introduced by `b567c15`; `f56075a` made Grade retained
levels consume that same slot, and renewal also discarded those levels.
Neither change altered Library disk scene identity. Source-mip ownership and
Library NPZ ownership are separate: Grade mips use content fingerprints and
interpretation; Library scenes use file version, edge and source quality.
Neither includes cache owner/object identity. See the photo-library retry note
for the scene-key audit and short read-only measurement results.

Short retry measurement: **2,091,545,156 bytes** peak whole-app proportional
resident charge, below the unchanged 4 GB ceiling. No working-memory wait and
no admission request occurred: every edited cell used a stored scene. Behavior
checks separately admit three 600 MB jobs with a 1.8 GB measured app total,
preserve Grade retained levels during admission/renewal, and reject work whose
charge plus outstanding reservations would exceed the ceiling. The first
cached row still had draw-queue delays; this is not a complete latency pass.
See photo-library for the per-cell results and recorded known fast-check
failures (34 final focused checks pass). The profile and scene copies are
removed; original scenes/sidecars and protected projects remain unchanged.
Output started and ended at 2.1 GB. Steve's manual retry is the next checkpoint.

### October 30: keep pending Library previews drawable during reclamation

The exported-JPEG loop was a GPU lifetime error, not a new memory allowance:
six RGB source planes outlived their last reduction use. Releasing each plane
after that use fits the existing development reservation. Cache shares, the
whole-app ceiling and GPU budgets are unchanged.

The first-draw preview loss was hand-off ownership: the LRU could evict both
published bytes and their pending-store receipt while a visible draw waited.
Before evicting an undelivered pending entry, the hand-off owner now validates
its source/settings and atomically writes the already-packed NPZ into the
existing thumbnail/full-size disk cache, then releases RAM. Existing disk
accounting and trimming apply; no separate spool, byte copy cache or allowance
is introduced. Ordinary delivered transient bodies still release normally.
Install ownership before RAM admission for GPU and CPU publication; retain it
until pending disk publication finishes, so concurrent reclaim cannot leave
a gap with neither RAM nor disk backing. Changed-source checks still reject
publication. Disk I/O errors propagate as explicit failures rather than
publishing a missing preview.

Behavior checks cover both immediate hand-off admission refusal and later
zero-byte reclamation, and drawing during disk publication. The short fresh
profile open of disposable `20260214` copies backed **21** pending previews
during reclamation: all **18** developed cells presented, each developed once,
without restarts or draw failures. Per-cell timings and the JPEG failure
explanation are in photo-library's matching October 30 note; this is not a
new process-memory or endurance qualification. No drivers or ten-minute run.

Final focused cache/scene/error checks: 52 passed. The photo-library note
records the full fast-suite failures without claiming a clean broad pass.
Output started/ended at 2.1 GB; owned photo/profile/pytest scratch removed.
Both module records accompany this local `library-big-folder` commit.


### October 30: keep control sampling responsive during cold development

Memory sampling now runs on a dedicated executor, independently of the
ordinary API worker pool and disk reclamation. A single-flight process census
prevents concurrent callers from allocating duplicate Windows working-set
queries. Timestamp the completed census, avoiding an immediately stale sample.
Admission uses its own workers. Reclaim requests coalesce on a separate worker
and acknowledge queueing promptly; critical pressure upgrades pending work.
Disk spills no longer block subsequent controller samples. The desktop also
forwards the existing controller's pressure to Chromium's native allocators;
renderer cache eviction alone did not release accumulated transfer buffers.

The Library disk cache now evicts from its size/access-age ledger, releasing
the shared publication lock between small LRU families, rather than rescanning
the cache during every over-budget save. RGB preview handoffs carry clipped
half samples, matching the existing persisted NPZ precision and reducing
transient copies. Source ownership renews through waits and saves. The GPU
footprint estimate includes actual overlapping buffers/textures. No RAM
ceiling, target, cache share, disk allowance, 600 MB minimum or concurrency
setting changed.

Final fresh-profile cold mixed-60 capture with pinned indexing active:
**190** memory endpoint requests, **zero timeouts**, **127.8 ms p95**,
**336.5 ms maximum**, independently sampled whole-app peak
**3,826,597,295 bytes** (ceiling remains **4,000,000,000**). All first-two-screen
observations finished: 42 observations of 29 distinct photos because the
viewports overlap. The full photo-library note records per-cell latency,
stage times, reconcile counts, test failures and the still-slow 95-second
first screen. Three protected-project hashes were unchanged.

This is evidence for the short sample, not a guarantee for all 449 files.
Fast native half conversion exceeded the ceiling in an experiment; adding a
separate reservation while decode reservations were held then blocked work.
Both experiments are omitted. More concurrent GPU developments are not
recommended until transient allocation/readback ownership is improved.
Existing minimum, budgets and shares remain Steve's decision.

Output started and ended at **2.1 GB** (100 GB limit). Owned temporary
photo/profile/pytest scratch was removed; only linked small evidence remains.
Committed locally on `library-big-folder`; stop for Steve's retry.

### November 1: RGB correction DNG admission estimate (Steve)

Steve approved using the existing **28 bytes per source pixel** DNG rate for
mosaiced DNGs eligible for Library's mandatory RGB correction route. A header-only
check uses the same correction plan as decoding. Sensor-only DNGs retain 7;
linear DNG, CPU and quick routes retain their existing rates. The two 48 MP DJI
files now reserve 1.344 GB each rather than 336 MB. This may reduce overlap;
final cold repeats verify 20–22 / 31 shown at 30 / 60 s, 3.982–4.000 GB peak,
settling below 3.4 GB and zero ordinary reclaims. Default phase0: 22 / 27,
4.025 GB peak, settled; only the permitted non-fitting AVIF reclaims.
The accompanying EXR header gate avoids reserving an unusable decode before
its existing interpretation requirement is known. Grade coexistence and the
two requested release checks pass at `b6754a2`.
The 4 GB ceiling, 4.4 GB elastic maximum and all cache shares are unchanged.


### November 3: native RAW upload ownership (Batch 3b)

Full-source RAW planes cross the upload worker without full-body packing.
The backend admits one receive buffer to its existing native working-cache
owner before allocation, keeps that owner busy through publication, and
releases abandoned uploads at the worker's existing deadline. Native crops
read planar views; live scene saving clips/converts in bands. Retention refusal
returns the existing memory notice instead of advertising an absent GPU source.
No ceiling, reserve, cache share, working minimum, VRAM rate or budget changed.

Overlapping native proxy/peak/tile requests also share one weakly held scene
read while those requests own it. The final request releases its decoded pixels;
this adds no resident scene cache or allowance.

### November 3, 2026 - Batch 3g: monitor isolation

Grade publishes retained source bytes when activating, redeveloping, editing
repairs, replacing interpretation or clearing its session. Both the HTTP memory
reader and grant census read published values without the Grade lock. The memory
endpoint shares one pending sample and serves the latest completed sample; slow
work cannot accumulate queued polls. A first sample has a bounded 500 ms wait.
`memory_endpoint` records queue/run time only above 250 ms. Desktop awaits are
bounded, renderer collections coalesce, and a renderer timeout still allows
backend reclamation and later polling. Accounting, levels and budgets are unchanged.

### November 3, 2026 - Batch 3g: request-loop spills

The audited live-developed acceptance already runs inside adapter.developed on
a worker. The actual inline spill sites were cached live-scene acceptance,
CPU pending scene acceptance, and picture/native/overlay helper acceptance;
these now run sequentially on workers with the existing source validation.
Native-upload buffer lookup also leaves the loop (it takes the upload lock),
as do large receive-buffer allocation/copies. Finished-thumbnail joins remain.
A 100 ms heartbeat logs only delays above 250 ms and active Library routes;
those routes are candidates, not proof of which request blocked the loop.

Other async operations still worth measuring: source-path/owner/status locks,
RAW metadata under the raw-browsing condition, and small response/header JSON
construction. Broader handler/lock restructuring is deferred. Finished-thumbnail
`too_long` is a validation error: its request uses MetadataRequest's maximum
path count, not a time measurement. This batch does not change that limit.

### November 3, 2026 - Batch 3g: memory diagnostics

The existing five-second app_memory log now includes Windows PrivateUsage as
`privateBytes` beside each process working set. These fields do not enter the
budget calculation. Electron metric rows label main-window,
hidden-gpu-delivery-window and other. Backend telemetry includes its PID and
Python allocated-block count. Optional `HDR_FINISHER_TRACE_ALLOCATIONS=1`
collects live/peak traced Python and NumPy bytes using one tracing frame;
reading the counters is constant-cost, but allocation tracing itself has
overhead, so normal app sessions leave it disabled. It excludes native
allocations outside Python/NumPy's tracing hooks and allocations made before
tracing started; it is not a complete native-heap census.

`tools/trim-backend-working-set.py --pid PID` is a standalone Windows diagnostic.
It verifies that the selected process is Python, samples working set/private
bytes, trims that process only, and samples immediately and 500 ms later.
It is never part of memory control. The plain-Electron quick-check flag
`--memory-diagnostic --folder=library-live-grid` runs Grade edit/return/F/Compare,
observes 60 seconds idle and invokes this script. Normal quick-check acceptance
and its limits are unchanged; diagnostic display timeouts are recorded while
continuing to collect idle/trim evidence.

Retouch framed uploads now use the same worker-copy receiver, and RAW source
framing runs on a worker too. Remaining request-loop candidates include chunked
bodies without a declared length, source-path and owner/status locks, RAW metadata
under its condition, and small JSON responses.
They have not been established as multi-second stalls by this batch's heartbeat;
finished-thumbnail joining is deliberately unchanged.

The one diagnostic session completed on three existing test RAW copies, with
allocation tracing enabled. Figures below are decimal MB, not budget charges:

| Backend point | Working set | Private commit | Traced live heap | Published Grade source |
| --- | ---: | ---: | ---: | ---: |
| Before Grade | 161 | 541 | 23 | 0 |
| Grade loaded | 1,242 | 2,024 | 581 | 509 |
| After leaving Grade | 710 | 1,461 | 559 | 509 |
| After 60 seconds idle | 711 | 1,462 | 560 | 509 |
| After trim (500 ms) | 62 | 1,462 | about 560 | 509 |
| After explicitly closing Grade | 123 | 952 | 52 | 0 |

The trim's immediate working set was 10 MB; it rebounded to 62 MB at 500 ms
and 65 MB in the next endpoint sample. Private commit did not change. This
shows reclaimable residency, not proof that those pages were all freed: Windows
can trim live pages too. The retained 509 MB source is genuinely live after
leaving Grade. Explicit close removes it from both private commit and traced
live heap. The remainder of private commit includes untraced native allocations
and possibly allocator-held memory; this run cannot separate them. No Grade
release change or automatic working-set trim is introduced.

The five-second Electron metric maxima were main-window PID 48452: 625 MB;
hidden-gpu-delivery-window PID 13144: 118 MB. The main window was the larger
Tab, but the reported 2 GB Tab and extra 2-3 GB backend did not reproduce in
this small workload. Whole-app charged peak was 3.187 GB, with no memory
violation. Full screen did issue foreground development for the graded
DSC07060.ARW, reason "selected photo"; the quick thumbnail appeared in 4.1 ms
and sharp draw was published after 2.724 s. The scenario navigated away before
the final physical-presentation event, so that is not a complete visible-sharp
timing. Full-screen/Grade-return fixes remain Batch 3h work.

No event_loop_lag, memory_endpoint, memory_controller_error or
chromium_pressure_error occurred in this session or the clean retry,
double-rejection and native RAW checks. Controlled fast tests separately prove
that a held Grade lock and a blocked cache acceptance do not block memory
polling, and that stuck renderer collection is bounded and coalesced. This
supports the specific fixes; it does not rule out every possible future stall.

Evidence: codebase/output/batch3g/diagnostic-summary.json and
codebase/output/quick-library-check/batch3g-diagnostic/{report,scenario,trim}.json,
backend.log, electron.log and memory.jsonl. Final fast suites: 768 JavaScript
passed; 3,023 Python passed, 3 skipped, zero failures. The final framing follow-up
also passed its 44 affected Python checks. The clean retry and native RAW checks
pass; the forced double rejection still fails later CPU preparation as expected
(6.138 GB logged peak), deferred to the bounded-memory CPU work. No budget,
limit, level, pixel tolerance or saved format changes. Output started and ended
at 28.6 GB (100 GB limit); owned profiles and temporary scratch were removed.

### November 4: camera-picture admission and delivery collection

SubIFD JPEG previews in TIFF-based RAWs are sized from their header-only
DCT sample dimensions using the existing quick rate/minimum and actual
requested edge. No-preview files retain their previous estimate. The DxO
8020 x 5304 fixture asks for 64 MB at grid size, 244.6 MB at screen size,
instead of 978.4 MB. No budget, priority or Grade-retention decision changed.

Waiting-photo collection/reclaim and pressure cleanup now reach the hidden
GPU delivery window; completed jobs schedule one debounced idle GC. **Open:**
GC cannot release 1,186,913,280 bytes still referenced by the paused delivery
async loop (one input and three output ArrayBuffers). After a real Grade
handoff, private commit only changes 1,230,790,656 -> 1,230,544,896 bytes.
Do not mark prompt hidden-memory release complete. The focused Grade run
still exceeds memory acceptance; the standard 90-second grid passes.
Details and evidence: `../../technical/archive/briefs/library-thumbnail-memory-stall-2026-11-04.md`.

Validation note: 801 JS passed; Python 3,053 passed / three skipped / one
unrelated failed PNG remembered-error route test (expected 422, received
200). Left unchanged. Output and numeric evidence remain in the open brief.

### November 5: completed delivery-job storage is released promptly

The delivery renderer now runs each job in a separate async frame, ending
all local input/output/upload references before it waits for the next job.
This closes the live-buffer follow-up above; success, failure and cancellation
use the same boundary for every operation. Existing pressure/waiting-photo
collection and the 250 ms idle collector remain. Keep idle collection: freeing
references allows it to work, but does not guarantee spontaneous collection
within the required two seconds. No ceiling, priority, Grade retention, GPU
budget, order or pixel computation changed.

Acceptance is private commit within 200 MB of pre-job idle within two seconds.
The real 42 MP Grade job starts at 42,119,168 bytes, peaks at 1,744,891,904,
and returns to 42,594,304 at 2,005 ms (0.475 MB above idle). The old loop still
held 1,230,323,712 bytes at two seconds. The new heap snapshot contains none
of its former 1,186,913,280 bytes of photo backing stores. The broader Grade
processing peak remains above whole-app acceptance and is separate.
Review, checks and evidence: `../../technical/archive/briefs/library-thumbnail-memory-stall-2026-11-04.md`.
Validation: 802 JS passed; Python 3,053 passed / three skipped / the same
unrelated remembered-PNG 422/200 failure. Fifteen delivery lifetime cases pass.
Real 42 MP export/Proof match the unchanged-code baseline exactly; per-job
GPU timing changes +2.42% / -2.58% meet 5%. Standard Library check passes;
focused Grade processing peak remains separate. Output 29.2 GB; no push.

### November 8: completed CPU preparation ownership

Completed CPU preparations now drop their decoded source and packed results
when the last requester leaves, even if a cancellation callback retains the
preparation object. Idle helper threads also release their delivered reply.
A weak-reference behavior check covers release with a retained callback.
No cache share, admission estimate, ceiling or tolerance changed.

This is not full precision-source acceptance: its repeated large CPU/GPU loop
still waits at later GPU admission after cache reclamation. The observed app
resident total plus the requested development reservation cannot fit the
existing budget. Further memory diagnosis remains open; do not increase the
budget to make the driver pass.


### November 13: approved desktop log disk allowance

Approved by Steve on November 13, 2026: 20 MiB per file. backend.log keeps
7 backups (8 files, 160 MiB); desktop.log keeps 1 backup (2 files, 40 MiB).
Total allowance: 200 MiB, retaining more backend history for previous-day issues. Existing oversized logs are reduced to their last 20 MiB
when the new writer first opens them. These are diagnostics, not photo caches.

### November 8: CPU draw-before-store job release

Fixed a hidden owner outside cache accounting: collecting pending CPU previews
overwrote the active preparation key, preventing last-requester cleanup from
removing the job and clearing its decoded source/results. A weak-reference
regression proves the completed source is collectible while the returned
preview remains usable. The precision-source diagnostic helper had accumulated
2.077 GB resident by the later EXR request (whole app 3.467 GB before its
1.613 GB reservation). This is an ownership fix; all memory/VRAM allowances,
cache shares and admission estimates stay unchanged.


November 10, camera-first Focus: the provisional embedded-JPEG map has a
2560-edge working surface, admitted at the existing quick-picture rate
(23 bytes per analysis pixel, existing minimum). It uses existing foreground
helper workers and the existing overlay disk/recent-map stores. Native
refinement retains its normal admission and background lane. This changes
no cache allowance, CPU pool count, RAM ceiling or VRAM budget.


### November 10: approved Exposure-only reservation

Steve approved the measured smaller per-photo reservation for flat Sony ARW
and Canon CR2. Verified unsigned single-plane CFA ARW and unsubsampled full-RAW CR2
use **12 bytes per full sensor pixel**, with the existing 64 MB minimum.
The measured working increases were about 9.10-9.27 bytes/visible pixel;
12 includes at least the existing 25% headroom, with full sensor margins
also counted. These diagnostic jobs use kind exposure rather than consuming
full-development slots. No global ceiling, cache share, floor, development
slot count, protected peak tolerance or VRAM limit changes.

Eligibility is header-only: ARW requires single-sample Bayer TIFF metadata;
CR2 requires its declared RAW IFD, lossless-JPEG SOF3, two/four components
and uniform 1:1 sampling. Reduced colour/chroma-subsampled CR2, unknown
headers, other formats and ambiguous variants keep the existing CPU estimate
AND CPU scheduling kind (including mezzanine protections). There is no
pixel decoding before admission. Earlier temporary trials queried RawPy's
raw_type, which implicitly unpacks pixels; production replaces that unsafe
probe with bounded TIFF/JPEG headers. The installed RawPy source and the
LibRaw ljpeg_start sampling rules informed this correction.

Admission/release and measured-memory gating remain under the shared broker;
exposure_reservation resolves both bytes and kind once per backend grant.
Exact source warnings, pooling and camera alignment remain unchanged.

### November 14: exited macOS children in the memory census

The process census reads `ps` process state and skips only zombie children.
They have exited, own no resident footprint and can return EPERM from libproc
until reaped. An unreadable live child or app root still fails the census.
This repairs the independent quick-Library observer without changing a
reserve, budget, cache or live-process charge. Behavior tests cover both the
exited child and an unreadable live helper.

### November 30: Bounded magnified HSL selection

One foreground viewport can keep the final coverage shared by its Grade
tiles and Clarity's base-map chunks. One padded band of selection scratch
builds it at a time. Coverage retains full float precision and allocates
only one or two components when there are one or two active channels.
The retained coverage and band scratch together are capped at 200 MB,
also subject to the existing GPU allocator and the unified-memory Grade
admission. A view that cannot fit keeps the old per-tile route. Band scratch
is charged through the GPU's submission fence and then retired. The
coverage is evictable when idle, released with its foreground view, and
not retained separately for Show selection. Reordering or disabling one
channel can reuse the remaining coverage lanes while another channel is
active. Replacements wait for the old foreground HSL allocation, including
Fit or per-tile scratch, to leave the GPU queue. The optional coverage also
counts HSL allocations still retiring and checks the GPU budget again after
loading masks and Clarity scratch.
Fit, delivery and independent single-mask consumers keep their existing
working sets.

### December 6: Windows Grade Edge Colour transport

Send the already planar Grade RAW input and reconstruction output one
plane at a time. Read each returned plane in order and free the consumed
GPU buffer after readback. The backend recognizes the lane only after all
three exact-size planes arrive. The job uses the same shared reservation,
shader, result checks, retry policy and ceiling. It retains neither a
full four-plane input body in the renderer nor a three-plane browser Blob
on output. The stressed Canon Grade import peaked at 5.992 GB, down from
6.568 GB, against the same 6.0 GB census gate. Its narrow margin and the
separate Sony delivery failure keep Phase 6 open.
[Replay detail](../../technical/audits/2026-12-05-pc-phase6-triage.md#december-6-grade-edge-colour-app-memory)
