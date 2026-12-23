# Realtime Grade drag ledger

## December 23 — Smaller native uploads with Film Look

[Neo standard replay](../performance-table.md#december-23-2026--smaller-native-clean-grain-uploads-on-the-neo)
from `1b5a3e75`. Exposure into zoom gave 25.1 changes/s, first 24 ms.
Texture into pan gave 14.5 and 13.8/s without and with Bloom, first
118 and 150 ms. The waits on the GPU took 75 and 83 ms. No upload
during either first response. Check how Texture feels in the consolidated
pass. Keep the earlier reserve failure pending a natural warning.

## December 23 — Clean Grain zoom with Scopes closed

[Neo replay](../performance-table.md#december-23-2026--clean-grain-native-zoom-and-the-neo-reserve) from `25a44985`.
Earlier Fit buffer release kept every gesture live. In the revised
standard replay Exposure into zoom gave 23.8 changes/s, first 24 ms.
Texture into pan gave 16.5 and 15.8/s without and with Bloom, first
83 and 67 ms. All native picture hashes and peak readings matched
in the separate allocation comparison. Warm revisits varied with
GPU wait, both before and after. All four runs failed the system
reserve. Keep the pan warning separate from hidden graph work.

## December 23 — Deep Clean at 50% on the Neo

[First zoom trial](../performance-table.md#december-23-2026--deep-clean-first-intermediate-zoom-on-the-neo) on `bde5c524`, heavy HDR DSC05622.
Prepared Luminance gave 23 changes (15.5/s), first 84 ms, settle
166 ms. Omitting the middle preview gave 13 (8.8/s), first 152 ms,
settle 164 ms under a memory warning. Both stayed live without loading
and finished exact. Keep the preview.

The separate geometry replay on the same build gave 20.2 and 17.7
Luminance changes/s at Fit and 124.1%. First 49 / 82 ms, settle
61 / 100 ms. No loading. Native hash matched. Clarity gave 10 and 24
changes with the usual loading labels. Normal pressure throughout.

## December 23 — Deep Clean geometry on Electron 45

[Neo memory replay](../performance-table.md#december-23-2026--deep-clean-memory-on-the-neo)
from `9030f72d`. After earlier release of sensor tiles and Fit scratch,
Luminance at Fit and 124.1% showed 19.7 and 16.3 changes/s. First
67 / 82 ms, settle 80 / 160 ms. No loading. Clarity still showed the
normal loading labels, 10 changes at Fit and 24 at native zoom.
The native Luminance picture matched the control exactly. Treat these
as feedback checks only given Spotlight activity. Keep the first Fit
and native memory warnings open.

## December 22 — Clean Grain Amount on Electron 45

[Updated Neo checks](../performance-table.md#december-22-2026--grade-feedback-and-sdr-zoom-on-electron-45)
on `5ea9668f`. All 24 held samples matched release. First change
15–85 ms except heavy 124.1%, 339 ms HDR and 204 ms SDR. Both first
draws used a source region, followed by native cache hits. Only 44 ms
of the HDR wait was attributed to the tiled GPU queue. The first input
after moving from 100% needs a hands-on check. All four series crossed
the host reserve. Keep V1-115 open. The 31 inputs limit this gesture
to about 21 updates/s. Use the [v1.1 brief](v1-1-grade-performance.md)
for the later 30 fps target.

## December 22 — Film finish on Electron 45

[Neo paired checks](../performance-table.md#december-22-2026--film-finish-retest-on-the-neo)
at 100% with Clean Grain and Portra 400. With enough Texture inputs
to show a doubling, skipping stock and grain during motion took accepted
updates from 25.0 to 28.5/s. Both runs passed the memory checks. Keep
the full calculation. This comparison covers one continuous edit.

The [89 live updates](../performance-table.md#december-22-2026--film-finish-retest-on-the-neo)
all reused native Clean Grain. The Library CPU change does not enter this
path. On warm updates Global Detail hit eight times, leaving six Local
Clarity analysis passes per batch. The earlier GPU split put Local at
6.2 ms and Film at 16.5 ms. Neither pass counts nor individual timings
predict whole-drag speed. After v1 measure the first draw separately and
test reducing repeated reads and writes across Local and Film, including
overlapping tile margins, under the same memory and image checks.

## December 21 — Private guide lifetime

[DSC05622 on e8c16cab](../performance-table.md#integrated-neo-checks-at-e8c16cab).
Deep Clean Luminance at 124.1% first changed in 103 ms, showed 22 live
pictures at 14.8/s and settled in 82 ms, exact against 453b7a3c. Reject
the foreground host cutoff that missed every live change. Releasing
private Bloom scratch preserved the shared image and GPU fence charge.
The separate heavy Grade replay had 15 live controls, first 15.8–85.5 ms.
Keep the 20–30 fps goal and pressure warnings open.

## December 21 — Continuous magnified zoom-out

[Neo repro](../performance-table.md#december-21-2026--magnified-zoom-out-on-the-neo)
on the compact profile. Three short gestures kept native coverage.
Final input to sharp 31–34 ms, previously 232–367 ms. Large moves
can still return to the Fit picture. Keep this separate from the older
SDR flicker and the physical short-pan check.

## December 21 — Compact Grade lifetimes through 453b7a3c

Same DSC05622.ARW HDR at 1408 × 794. [Clean Grain Amount](../performance-table.md#december-21-2026--clean-grain-window-replacement-on-the-neo)
held and settled exact at all six zooms, also exact against control.
First response 15–253 ms. At 74% release took 537 ms including 476 ms
of tiled GPU wait. [Deep Clean](../performance-table.md#december-21-2026--deep-clean-input-lifetime-on-the-neo)
reached 17 changes/s at Fit and 15 at 124.1% for Luminance, 7.1 and
16.5 for Clarity. Lower input residency leaves earlier cadence and
physical SDR checks open. See the measured warnings before drawing
conclusions about memory pressure.

## December 21 — Integrated Grade on 5268b289

[Integrated replay](../performance-table.md#december-21-2026--integrated-editing-on-the-neo) passed coverage and first-response checks. Texture
12.3–13.8/s with 25 input changes, first 84–116 ms. A 285.5 ms gap
included only 32.4 ms on the GPU. All six older samples before the
first pan were stationary. Sharp after 207 ms without Bloom, including
151 ms of GPU wait. Retain the 20–30/s goal and physical panel check.


## December 21 — Luminance after perspective

[Paired reduction](../performance-table.md#december-21-2026--one-deep-clean-native-pass-on-the-neo) plus 2db4771e cut preparation by 7.42 s and Apply by 4.86 s
in the matched runs. Luminance at Fit 70 ms first and 19.0/s over
the gesture. 124.1% 102 ms and 13.6/s. Clarity remains 7/s at Fit.
Keep the reserve failure at 1.231 GB.

[Fit and native comparison](../performance-table.md#december-21-2026--deep-clean-geometry-and-live-guides-on-the-neo)
on DSC05622. Heavy separate passes drew 19.4/s at Fit, 14.8/s at 124.1%.
Clarity at Fit about 7/s. Removing a 4–8 s second native walk helped
setup only. An unmodified control also missed the first drag. Using the confirmed
1024 guide size after reclaim took first change from 4,326 to 119 ms.
18.2/s on that Fit drag still leaves room for improvement.

## December 21 — Intermediate Grade and Compare

[24 live Amount gestures](../performance-table.md#december-21-2026--intermediate-clean-grain-on-the-neo)
all held the displayed sample on release. Compact reconstruction reduced
both heavy peaks. HDR still failed reserve. 100% first response was
within 67 ms on these runs. Keep 124.1% heavy HDR at 203 ms and
the slower intermediate and SDR settles. [Continuous run](../performance-table.md#december-21-2026--continuous-grade-and-compare-on-the-neo)
reached both lanes in Compare. First zoom sharp 1,074 ms, revisit
129 ms. Preserve stationary holds, the existing HSL guide, native
cache and timing controls. See V1-116 for the physical panel gap.

## December 21 — Cold geometry versus movement

V1-031. [Cold Fit trace](../performance-table.md#december-21-2026--neo-cold-fit-and-sdr-zoom)
on DSC00786 with window capture. Sensor search cost 13.86 s of the
26.19 s cold reduction. No duplicate Fit work. The 22 ms resident
return had no separate compositor sample. Keep cold preparation
separate from the 20–30 changed frames/s drag goal. [V1-116 timing](../performance-table.md#december-21-2026--short-reversal-timestamps-on-the-neo)
shows both isolated window anomalies after input stopped. Do not
change gesture scheduling on this evidence.

## December 21 — Native Grade revisits

V1-115. [Allocation and pan measurements](../performance-table.md#december-21-2026--native-grade-allocation-overlap-on-the-neo).
Returning to two prepared views after edits no longer uploads
their padded originals. Texture pan to sharp fell from 266 to
128 ms without Bloom and 264 to 117 ms with Bloom. First movement
unchanged. Earlier Film Grain retirement saved 32 MB on a new pan.
Sharing 16 MiB across four uploads did not cut the peak and was
discarded. Keep the warning run as a reserve failure. Check the
next natural warning on the retained code. No slider cadence changes.

## December 21 — Live memory warnings

V1-115. [Grade memory incidents](../performance-table.md#december-21-2026--grade-memory-incidents-on-the-neo). On the first zoom and pan, macOS
warned after native allocations had begun. Both warnings triggered
one Grade reclaim. Limiting the diagnostic recorder removed unused
copies, but a pan still crossed reserve. No change to drag scheduling,
rendering, cache shares or the thresholds.

## December 21 — Grade panel review

[Grade control measurements](../performance-table.md#december-21-2026--grade-control-updates-on-the-neo). The previous optimization covered Detail,
Black and White, Vignette and Bloom. Film edits still refreshed the
whole panel twice. Tone deferred too much work to the next frame.
Update dependent controls only and keep HSL wheel paths between edits.
Mean dispatch fell from 3.11–8.80 to 1.31–2.38 ms across seven
sliders. Keep the full refresh for compound edits. Check presentation
separately if Film Grain at Fit still feels slow.

## December 21 — Pressure relay

V1-115. [Neo replay](../performance-table.md#december-21-2026--neo-pressure-relay-and-delivery-checks)
reached 22.2–24.2 Texture updates/s after the kernel pressure check
joined the existing census. Normal pressure only. Retain the earlier
failure and check both clocks at the next natural warning.

## December 21 — Input density in linear sweeps

V1-117. [Driver and pressure evidence](../performance-table.md#december-21-2026--timing-the-grade-test-input-on-the-neo).
Permit the next point while one mouse acknowledgement is pending.
All six sweeps received 60 distinct changes in the ordinary run.
Texture reached 22.33/s. Keep the 30 inputs/s floor. Count the
received values when comparing with previous measurements.

## December 21 — Source memory while dragging

V1-115. [Packed Clean Grain reads](../performance-table.md#december-21-2026--native-source-reuse-on-the-neo)
let all six sweeps run with 24.6 MB in source textures. The held
and settled hashes matched. Use the standard and short navigation
runs for coverage. The instrumented replay failed reserve, so exclude
it from speed comparisons.

## December 21 — Slider input and presentation

V1-117. [Timing on the Neo](../performance-table.md#december-21-2026--texture-from-input-to-window-on-the-neo).
Each Texture input previously updated all readouts and recomputed
unrelated panels. Scoped scalar changes cut median input cost to
1.5 ms. Keep this separate from the GPU and presentation intervals.

Keep the next tiled draw offscreen until the previous canvas has
been observed. Submitting without this handoff raced the grade identity.
One fenced frame at a time reached 22.32 updates/s in the ordinary
replay and 20.49/s over 10.49 seconds with Bloom. Holding a second
GPU frame in flight or weakening Film math is unnecessary. Release
sometimes takes one more refresh. See V1-115 for pressure warnings.

## December 21 — Film finish and the whole draw

V1-117. [Fixed-view breakdown and speed check](../performance-table.md#december-21-2026--film-finish-during-texture-drags-on-the-neo).
During Texture at 100%, the full 13.50 ms pass fell by about 1.8 ms
without grain synthesis and 5.8 ms without stock processing, including
roughly 4.3 ms for print and scanner colour. Bypassing both left the
median draw interval near 50 ms. The two candidates together moved
whole-drag cadence only 2.7%. Dropped grouped RGB reads and specialising
the negative shader. Keep the exact route. Before another shader trial,
correlate GPU completion, the next submission and display timing on the
same clock during continuous movement. Earlier submission alone gave
little benefit in the December 20 test. Keep first-draw analysis separate.

## December 20 — Local and Film at 100%

V1-117. [Two AC captures and control](../performance-table.md#december-20-2026--local-and-film-during-texture-drags-on-the-neo).
Across eight sweeps on the Neo, first-draw work before Local was 30.8 ms.
During movement, Local took 6.2 ms and Film 16.5 ms, including 13.2 ms
in the combined film finish and grain calculation. Bloom did not change
the ordering. The [earlier Exposure split](#film-finish-measurement)
put about 8 ms in stock, print and scanner colour at 100%. Check that
split for Texture before changing the cache. Even a quarter off it would save only
about 3.3 ms of GPU work, so check the effect on whole-drag cadence.
Time the initial eight input batches separately if first response becomes
the priority. The probe now reuses timestamp storage to avoid exhausting
Metal counter buffers.

## December 20 — Texture at native zoom

V1-117. [Neo measurements and discarded trials](../performance-table.md#december-20-2026--native-texture-drags-on-the-neo).
The short 25→48 gesture can send about 17 changes/s. The new wide
sweeps send 60 distinct changes in each direction, about 40/s on Texture.
Cached tile centres alone missed the Local neighbourhood. Keeping both
the original colour and the analysed bands through that neighbourhood
saved about 15 ms of GPU wait per live frame. Global analysis runs once
per sweep. Local analysis still depends on the new Texture value.

Median spacing between accepted frames fell from 69–72 ms to about
50 ms. The first frame and occasional longer intervals leave 18–19/s
over the entire drag. Changing submission timing also gave about 50 ms
between frames, with some longer gaps. Dropped it. Next, separate the
cost of the remaining 48 Local passes from Film using GPU timestamps
where available. Check the cost of filling the first eight batches
separately. Keep the same gesture, output and memory limits.

## December 20 — Navigator after an edit

V1-116. [Neo handoff](../performance-table.md#december-20-2026--post-edit-navigator-handoff-on-the-neo).
Moving off the sharp patch exposed the earlier exposure in four of
four short pans. Holding the photo for the current Fit draw cleared
that reversal. First movement took 30–111 ms after edits and 9–14 ms
in ordinary pans in the same session. No extra per-drag render pass.
Check the isolated window capture against the physical panel. Keep
the warning-level reserve failures under V1-115.

## December 20 — First native pan on the Neo

V1-115. [Source retirement measurements](../performance-table.md#december-20-2026--native-pan-memory-on-the-neo).
After upload the old 117 MB region stayed alive into the next draw.
Releasing it once there are no other readers saved 118 MB on the GPU
process in the first pan. Time to sharp detail held at 947–965 ms.
All four pans followed every input. The whole session peaked on the
Texture pan with Bloom. Check both host readings on a pressure warning.
Keep Texture drag cadence separate in V1-117.

## December 20 — First Bloom on the Neo

V1-113. [GPU timing](../performance-table.md#december-20-2026--cold-bloom-breakdown-on-the-neo)
put 3.396 s in repeat native filtering. [Sharing the exact input](../performance-table.md#december-20-2026--shared-clean-grain-image-for-bloom-and-hsl)
brought the first click to 47–55 ms. A first drag gave 26 accepted
changes starting at 48 ms, with no native reconstruction. Check for a
missing guide after pressure before attributing a new delay to Bloom.

## December 20 — Grade fixes

[Neo measurements](../performance-table.md#december-20-2026--grade-fixes-on-the-neo).
Suppressing closed graphs removed both extra Clean Grain levels. Native
zoom and pans still crossed reserve. Exposure after Fit still missed the
Film Grain cache. Investigate viewport cancellation and retained memory.

The first post-edit pan test exposed a competing follow-up after the last
slider frame. Making the pending viewport request the only owner reduced
previous-grade coverage to 100 ms with Bloom off and on. Check explicit
Navigator release and native GPU growth on the next replay.

Retire unpinned obsolete Film inputs before admission. Seed the existing
knot memo during interactive Fit misses. The Neo replay reached 25/s on
first Exposure back and 20.8/s on Halation with no partial zoom memo.
Keep measuring native pan memory. The reserve failure persists.

With native Clean Grain coverage limited to the compositor guard on
the Neo, a sharp current patch over an old base still allowed multiple
timers. Use the same request for all uncovered Clean Grain pans. No
superseded refinements on four pans. Texture still delivered 10.3/s
with every Film Grain lookup warm. Profile the 25 input events and
the Detail passes separately. System reserve still failed.

V1-113. Removed speculative Bloom preparation after a 474–707 ms
Clean Grain enable cost. With a warm HSL guide Bloom reached 26.1/s.
Independent first use resumed twice, with no repeated native strips.
The 4.53 s cold pass still dominates. Separate native transfer, filtering
and reduction before proposing a different guide definition.

Offline check of the last trace showed a 17.2/s ceiling from the
integer Texture inputs. The longest input gap was 269 ms around the
gesture reversal. The median GPU wait was about 45 ms. Keep the 25→48
sequence intact and use a wider continuous move as a separate diagnostic
before attributing gaps to Bloom or the GPU.

## December 20 — Continuous heavy Grade replay

Neo, packaged `55c953f8`, [DSC05622 observations](../performance-table.md#december-20-2026--heavy-grade-navigation-on-the-neo).
At Fit the first five controls responded in 17–33 ms but delivered 15–18
changes/s across the drag. Halation and the first Exposure adjustment
after Fit were near 9/s. Texture at 100% was near 10/s with or without
Bloom. Panning immediately after Texture left the old grade visible for
about 2.8 s despite prompt movement. Inspect superseded refinements and
the current full-image base. First Bloom still showed a 1.30 s initial
gap despite a 30.5 fps median cadence thereafter.

The collapsed scope graph incurred a 960 px Clean Grain reduction and
a host reserve breach. Omitting settled graphs while retaining peak
measurement in the test removed about 5 s of background work on the first
zoom. It did not shorten the wait for sharp detail or cover the later
1,200 px refinement. Investigate both graph paths and keep peak estimates,
freshness on reopen and the existing memory limits. No app changes.

### December 20 follow-up on the same package

[Cache and input trace](../performance-table.md#instrumented-grade-replay-on-the-neo).
First post-Fit Exposure missed every Film Grain lookup after zoom evicted
the Fit entry. GPU waits rose from about 30 to 89 ms and returned to
30 ms after the entry was rebuilt. Test retaining or reusing that work
inside the Film budget. Verify both zoom and pan pressure before adoption.
Halation had the same misses. Texture's stepped input limits this gesture,
and its whole-image refresh was first scheduled after the final tile wait.
Try one current base during motion. First Bloom still spent 1.66 s on
a proxy despite a fast reduction. No production changes. Reserve failed.

## December 19 — HSL selection while dragging

Neo, working changes from e84ac073. Before any colour adjustment a channel
used a 640 px CPU draft, including an independent blur, then a 1600 px
settled selection. Use the existing GPU selection readout and whole-frame
Feather guide for that channel too. No extra colour operation. At Fit
on DSC05622 the held and released masks matched exactly with and without
an active adjustment. The [paced check](../performance-table.md#december-19-2026--grade-controls-on-the-neo)
feeds changes every 80 ms. It measures continuity only.

Follow-up on the same photo and machine with 120 Feather changes
at display cadence. Rejecting every readback overtaken by a pointer
event gave 8 updates/s (median gap 149 ms). A single in-flight readback
can now finish during the same gesture with unchanged input and channel.
Keep strict matching on release. Fit reached 24–25 updates/s (median
33 ms), within the 20–30 fps target for this scene. The mask also held
at 100%. A zoom during release could start an unnecessary CPU sample.
Let the pending viewport supply its own mask. Check heavier grades and
zoomed cadence with Steve before sign-off.

A packaged replay then exposed a separate race between an acknowledged
edit and Show selection. The scheduler task described the work but
awaiting it did not wait for the queued frame. The overlay now waits
on explicit completion or supersession before deciding whether it needs
a draw. It does not wait between pointer inputs. The fast source replay
delivered 52 updates in 120 frames with unchanged release masks.
Packaged 445e1b35 reached 25.7/s at Fit and held the mask at 100%
after zoom settled. A prior attempt timed out without establishing
that the zoom had finished. Keep input during the transition separate
from settled zoom in V1-059.

## December 14 — Hybrid shadow repair

V1-008 on the Neo, `a54b97ae` with working edits. Run the wider colour
search when preparing the layers. Keep only the blend on the slider
path. After the detail correction, the quiet Fit replay showed all
31 changes on each slider at 34–35 ms per picture after 6.96 s to
first idle. [Six initial heavy DSC05622 drags](../performance-table.md#december-14-2026--hybrid-clean-grain-on-the-macbook-neo)
kept the held picture on release. First enable to exact idle took 6.98 s.
Fit kept 34–35 ms per picture. At 95% and 100% it took 65–69 ms.
First Amount feedback at 100% slipped to 748 ms on the first hybrid.
Keep that distinct from warm cadence. V1-031 needs Steve’s judgement before more speed work.

## December 14 — Clean Grain after brightness repair

Neo, heavy DSC05622, V1-009 edits on `d8a1751e`. Choose the shared
packing scale once at preparation and preserve brightness at each live
blend. Fit gave 31 changes for both controls at 34–35 ms per picture.
95% and 100% took 57–116 ms per picture. No sampled release jump in
[six drags](../performance-table.md#december-14-2026--clean-grain-brightness-on-the-macbook-neo).
V1-032 addressed at Fit. Keep the 410 ms first Amount update at 100%
for Steve to try in V1-031 before further timing.

## December 13 — Deep Clean after Perspective and Crop

MacBook Neo, DSC05622, four controls. Reprojecting every native view
on each move gave 2.6–4.6 fps at 124.1%. Keeping the corrected terms in
the existing tile cache gave 7.0–11.2 fps (89–143 ms per live picture)
with release in 47–53 ms. Fit ran at 16.7–24.8 fps and 74% at 6.4–12.
All twelve drags showed a changed picture and reached exact coverage.
The 20–30 fps goal remains open at zoom. If further work is needed,
measure the remaining Grade and presentation cost with the terms resident.

## December 8 — High ISO edge colour and 200% sliders

The additional brightness and colour corrections are prepared with the
other High ISO terms. Grade blends them on each drag within the existing
three native layers and five reduced terms. Held Fit steps took 16–79 ms
on DSC05622 and DSC00786 at values up to 200%. At 100% zoom the first slider
step took 399 / 466 ms, and subsequent steps took 50–99 ms. The same first
movement took 282 / 434 ms on the previous recipe. The first native move
still needs Steve's hands-on check. [Paired timings](../performance-table.md#december-8-2026--high-iso-edge-colour-and-slider-range-macbook-neo).

## December 8 — High ISO Step 28

Native High ISO draws can use Bayer tiles and reuse the visible frame's
source metadata. On the MacBook Neo the 50 MP pan fell from 2.78 to 1.20 s.
The first trial skipped the transfer on the pan, and the 50 MP Luminance
step immediately after it took 229 ms. Keeping the metadata with the tiled
frame let later draws use the same route. The final replay's slowest held
100% step was 83 ms on both photos. After Fit → 74%, held Luminance took
63 / 50 ms and released in 127 / 78 ms. [Action timings](../performance-table.md#december-8-2026--high-iso-step-28-native-pan-and-cold-74-macbook-neo).

## December 8 — High ISO Step 15b

The five-plane GPU blend kept most Fit updates and later 100% updates within
the separate 100–200 ms High ISO target on the MacBook Neo. The first native
movement after each release cost 3.2–4.5 s as tiles were reconstructed. The
run also missed the cold Fit target at 44.1–56.1 s and stayed below 2.61 GB
whole-app peak. The next trial keeps the native working set at the viewer's
coverage and reuses a live result already accepted at the released value.
See the [action timings](../performance-table.md#december-8-2026--high-iso-step-15b-in-grade-macbook-neo).

Keeping the default native draw to visible Grade coverage brought 100% pan
down to 2.62–2.63 s on the two Sonys. The first slider movement still took
1.98–2.94 s. Later updates took 65–141 ms. The next trial stores the
luminance and grain terms once per native pixel instead of once per channel.
That uses 48 bytes per pixel for the native terms, down from 80, within the
same cache share. The compact layout passed the exact blue-S default
comparison in both row-correction variants.

The complete locked replay with compact planes kept all four native slider
updates, including the first movement, within 180 ms on the 42 MP Sony and
129 ms on the 50 MP Sony. Fit updates topped out at 64 and 95 ms. The peaks
were 2.15 and 2.50 GB. Cold Fit and Lensfun redevelopment remain the dominant
waits.

Started December 4, 2026. Branch `research/unified-multiscale-grade`.
This is the single running record for the drag-speed work. **Update it every
time something is tried, measured, kept or dropped** (parent session and every
delegate). Timings that ship also go into `docs/technical/performance-table.md`.

**Target:** 20–30 fps (33–50 ms per picture) while dragging any Grade slider on
the MacBook Neo (A18 Pro, 8 GB), everything on, at Fit / 74% / 100% / 124%.
Preview = Export, no visible drafts. Limits that never move: 4.0 GB whole app,
2 GiB GPU, 1000-nit ceiling, Proof = Export byte identity, Clean Grain gates.

**Reference grade:** Steve's DSC05622.ARW saved grade (recipe kept local at
`codebase/local-test-media/recipes/steve-DSC05622.json`, never committed).
Driver: `tests/performance/grade-peak-fit-speed.js`. Noise rule: a change
counts only if it is more than 15% **and** more than 30 ms per picture.

## Where we are (Exposure drag, Steve's grade)

| Build | Fit | 74% | 100% | 124% |
| --- | ---: | ---: | ---: | ---: |
| Before Peak Fit fix (`09184f2b`) | 12 fps | 1.7 | 2.0 | 3.4 |
| Peak Fit fix (`ac1ab079`, committed) | 12.3 | 4.6 | 7.5 | 8.7 |
| + Film Grain hybrid lookup (`307861a5`) | 20.2 | 5.3 | 8.4 | 10.0 |
| + Texture compact band, rebased on Film Grain | 20.0 | 5.5 | 8.3 | 10.2 |
| + Pointwise Global HSL, matched stock → feature branch | 20.2 → 27.9 | 5.6 → 9.1 | 8.4 → 14.3 | 11.0 → 19.7 |
| + Clarity approval and Film reuse, stock `4c9aeffc` → candidate (two takes) | 20.1/27.9 → 22.2/28.3 | 11.5/11.4 → 12.0/12.0 | 15.2/19.3 → 19.5/15.9 | 20.3/20.4 → 20.0/20.1 |
| Target | 20–30 | 20–30 | 20–30 | 20–30 |

The same-session-protocol baseline on `30783d22` for this Texture comparison
was 20.1 / 5.2 / 8.4 / 9.7 fps. None of the Exposure changes cleared the joint
timing threshold. The Texture drag itself went from 20.0 / 5.7 / 9.0 / 15.7
to 20.0 / 10.0 / 16.5 / 20.0 fps, clearing the threshold at 74% and 100%.
Both Fit replays are the existing reduced route, not export-parity results.

Exposure picture time at 74% is about **110 ms** with pointwise HSL, down
from 177 ms on the matched stock build. The target is 33–50 ms.

## Estimated cost per module (Steve's grade, current route)

MacBook Neo, current bounded `307861a5`, warm Exposure drag with Steve’s
saved grade. GPU milliseconds per changed picture unless noted otherwise.
Pass timestamps overlap and the table uses estimates of forward GPU time.
The rows are not all additive, especially Texture within Detail. The timing-only
module-off controls change the grade and can change the route.
See `codebase/output/module-costs/report.md` for sample counts, controls,
the joined Chromium trace and confidence.

| Module / step | Fit | 74% | 100% | 124.1% | How we know | Status |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| **Native HSL selection, compact Texture baseline** | 6.03 | **42.14** | **24.77** | **18.58** | Main picture GPU timestamp advance, Exposure on `7365d964`, MacBook Neo | 10.23 / 6.11 / 4.64 MP of selection at native zoom. Shared native coverage now admits stock Exposure on the sampled frames. Its missing-core refusal still affects Feather drags. |
| Native HSL selection, pointwise rebuild | Fused | Fused | Fused | Fused | Saved-grade replay against `60aa4876`, MacBook Neo | No separate native coverage pass. The 1024-pixel optional Feather map was not timed in isolation. Tile reach 148 → 72 px and scheduled native area 15.17 → 11.71 / 8.32 → 6.84 / 5.50 → 4.41 MP at 74 / 100 / 124.1%. |
| 1024 HSL frame map trial, whole Exposure drag | 49.7 → 48.6 | 184.1 → 109.8 | 127.9 → 74.5 | 102.4 → 50.7 | Matched stock → trial picture intervals, two gestures per zoom, MacBook Neo `7365d964` | Removes the 77 px HSL tile border. Map rebuild cost not isolated. Rejected for edge look on the test photos. |
| HSL pre-grade guide, chroma and qualification | 2.75 | 11.73 | 7.08 | 5.21 | Same Exposure profile | Exposure changes relative Oklab fields or the brightness guide, depending on the grade. |
| HSL edge-guided fit and Shift | 1.97 | 17.04 | 10.35 | 7.86 | Same Exposure profile | Largest part of the native selection work at 74%. |
| HSL Feather pool/blur | 0.39 | 6.23 | 3.67 | 2.88 | Same Exposure profile | Does not include guided reconstruction. |
| HSL coverage reconstruction | 0.66 | 6.88 | 3.93 | 2.88 | Same Exposure profile | Writes one coverage layer per active channel. |
| Base grade including HSL apply | 1.05 | 6.49 | 3.28 | 2.23 | Same Exposure profile | Upper bound on apply. This pass also includes the pre-grade, Curves and wheels. |
| Halation alone | ~2.6 | ~4.7 | ~2.2 | ~1.4 | Extract and blur timestamps plus same-Finish-shader blend subtraction | Halation-off also disables split Film, so whole-picture ablation does not isolate it. |
| **Other Film / Finish**, without Halation or Grain | ~4 | **~18** | **~9** | **~6** | Same compute shape with Halation blend and Grain math bypassed, plus Scan | Includes print/finish. Combined Finish + Scan with both enabled is ~33 ms at 74%, excluding the separate Halation map passes. |
| Film Grain | ~1 | ~11–12 | ~5–7 | ~2 | Same-Finish-shader subtraction and Grain-off control | Hybrid shipped in this branch. Warm calculation only. |
| **Detail tiles**, including the old wide Texture | 3.5–3.6 | **29–31** | **18–19** | **~12** | Split and normal command timestamps | Reference Detail-family total. Includes applying Clarity, not its shared map build. |
| Old wide Texture share of Detail | ~1 | ~15 | ~10 | ~7 | Texture-off differential | Reference estimate includes the effect of the wider tile footprint. |
| Compact Texture analysis and pack | Not isolated | **1.90** | **2.62** | **0.52** | Nine warm replays of captured tile rectangles, with trivial pack subtracted | Isolated GPU stage at `ac1ab079`, not an exclusive slice of the full drag or a new Detail-family total. |
| Global Clarity map | 0.6 | 6.3 | 6.3 | 6.5 | Fit inline map, native ×8 build including its prefix | Rebuilt on most Exposure updates. |
| Locals / Brush | 0.5 | 2.5 | 1.5 | 1.1 | Local pass timestamps with cached masks | No spatial Detail of its own on this grade. |
| Bloom | ~8 | ~8 | ~8 | ~8 | Prefix and pyramid timestamps | Excludes the blend already timed in Scan. |
| Tone Equalizer | 0 | 0 | 0 | 0 | Flat nodes, packed enable flag off. Neutral toggle as timing control. | An active curve was not timed. |
| Clean Grain tile application (warm) | 0.5 | 1.8 | 1.1 | 1.8 | Cached apply pass timestamps | Excludes source copies and cold solve. |
| Clean Grain own sliders (Amount/Size) | 4–9 s settle, no live Amount picture | — | — | — | Earlier matrix | Superseded December 12. A loaded Denoise slider must update during a drag. |
| Final composite + canvas copy | ~0.5 + 0 | ~2.5 + 3.6 | ~1.3 + 2.0 | ~0.8 + 1.3 | Composite timestamps and isolated copy-fence minus empty-fence | Fit writes directly to its canvas. |
| Input, encode, preparation, scheduling | — | ~43 renderer CPU / ~131 not running | — | — | 21 steady pictures, three Chromium traces, ~170 ms cadence | CPU overlaps GPU work. Final submit to fence ~132 ms, not a separate CPU charge. Observer is not physical display feedback. |
| Scheduled work, old → compact (MP) | 1.10 → 1.10 | 17.09 → 15.17 | 10.24 → 8.32 | 7.23 → 5.50 | Matched Exposure replay after Film Grain, excludes auxiliary maps | 216 → 148 px composed logical halo. Visible work stayed 1.10 / 4.81 / 2.63 / 1.71 MP. Shared Clarity support remains outside the tile halo. |

## What has been tried

| Date | Idea | Result | Status | Evidence |
| --- | --- | --- | --- | --- |
| Dec 3–4 | Step 1: wide HSL Feather frame map | Faster HSL Feather/Saturation drags | Kept (committed); Steve's crop review still open | `codebase/output/step1-wide-maps/` |
| Dec 4 | Step 2b: display-resolution level at 74% | Faster, but HDR look off (ΔE ITP 22–62 vs limit 3) | Reverted | `codebase/output/step2b-display-level/` |
| Dec 4 | Step 3: 74% collapse (Clean Grain cache planning) | Fixed intermittent 1.4 fps | Kept `09184f2b` | `codebase/output/collapse74-final-b/` |
| Dec 4 | Half-resolution live picture at 74% | 15.8 fps but HDR look off (ΔE 4.3 vs 3) | Reverted | halo-measure notes |
| Dec 4 | Faster Dragging toggle / forced 768–1024 px drafts | No live picture at all on this grade | Dropped | halo-measure notes |
| Dec 4 | 32 px tile halo cap (allocation only) | 5.6→5.9 fps, within noise; risks seams | Dropped | halo-measure notes |
| Dec 4 | Strict per-stage caps (HSL 30, Texture 24, Halation 28) | Halo still 84 px; different picture | Dropped | halo-measure notes |
| Dec 4 | HSL: reuse a pre-Exposure or source-referred selection | Not the current look. HSL selects immediately after Exposure, contrast, scene colour, B&W, Tone Equalizer and primaries; even Steve's nonzero Shadows changes the local guide as Exposure moves. A uniform scale can cancel in relative chroma in special cases, not in the full nonlinear pipeline. | Rejected by design. Keep the post-Exposure key. | Grade PRD Oct 27 and `codebase/output/hsl-speed/profile-summary.jsonl` |
| Dec 4 | HSL: exact shared atlas limited to downstream consumer bounds | 74% HSL reads 10.23 → 9.19 MP and costs 42 → 35–37 ms. Replayed 171–172 ms at 74%, 114–116 at 100% and 85–86 at 124%, none saving both 15% and 30 ms. Does not remove the 77 px per-tile planning reach. | Not kept | `codebase/output/hsl-speed/tight-atlas.json` |
| Dec 4 | HSL: 1024 px whole-image coverage for mixed and narrow Feather | MacBook Neo saved-grade replay 9.8 / 14.2 / 19.7 fps at 74 / 100 / 124%; map lookup replaces 77 px of tile reach. Native GPU Feather 6 whole-frame mean/p99.9 HDR drift is 0.458/14.224 on Canon and 9.954/94.443 on Sony. Wide controls are exact. | Rejected for narrow Feather | `codebase/output/hsl-speed/map-1024.json`, `look-1024.log` |
| Dec 4 | HSL: 1536, 2048 and 3072 px size screen | Isolated native SDR Feather 6 worst crop p99.9 on Canon: 3.232 / 2.392 / 1.069. On a large Sony: 3.644 / 3.114 / 2.355. This screens the HSL operator only, not finished pipeline HDR or delivery. | 1536 dropped; 2048 and 3072 need finished tests | `codebase/output/hsl-speed/map-edge-screen*.log` |
| Dec 4 | HSL: 2048 px map, CPU and GPU set to the same size | Canon narrow native GPU SDR 0.161/2.430 and HDR 0.217/8.112 mean/p99.9. Sony SDR 1.198/19.646 and HDR 6.798/70.804. At 74%, Exposure took 540.6 and 132.2 ms in two exact settles. The first drag briefly lacked split Film. Peak 3.435 GB app / 1.561 GiB GPU. | Rejected for look and cadence | `codebase/output/hsl-speed/look-2048.log`, `map-2048-74.log` |
| Dec 4 | HSL: 3072 px map, CPU and GPU set to the same size | Canon narrow native GPU SDR 0.068/1.168 and HDR 0.089/3.858 mean/p99.9. Sony SDR 0.607/10.374 and HDR 3.547/42.076. Worst measured HDR crop on that Sony reached 6.291/59.300. | Rejected for look before performance sweep | `codebase/output/hsl-speed/look-3072.log` |
| Dec 4 | HSL: native per-pixel colour with optional whole-frame weight Feather | Saved-grade Exposure improves beyond both timing thresholds at all three native zooms. This changes the look on purpose rather than trying to approximate the old guided selection. | Kept `c4eac57e`; Steve approved the crops December 4 | `codebase/output/hsl-lightroom/` |
| Dec 4 | Removing Denoise during drag | No repeatable gain at 100% | Dropped | halo-measure notes |
| Dec 4 | **Peak Fit on bounded tile route** | 74% 1.7→4.6, 100% 2.0→7.5, 124% 3.4→8.7 fps | Kept `ac1ab079` | `codebase/output/peakfit-bounded/` |
| Dec 4 | Texture: compact half-grid band (11 px support vs 76) | Texture cost ≈ Texture off; finer band | Steve accepted the crops | `codebase/output/texture-redesign/` |
| Dec 4 | Texture: combine compact band with Film Grain hybrid | Native Texture drag 5.7 → 10.0 fps at 74%, 9.0 → 16.5 fps at 100%; no significant Exposure cadence change. Saved grade peak 3.340 GB / 1.209 GiB. Native odd-frame parity, both Proof routes and Canon/Sony Clean Grain pass. | Feature branch only; Fit gate below still open | `codebase/output/texture-redesign/production/` |
| Dec 4 | Texture: render native Grade tiles before reducing to Fit | Real Canon RAW: finished HDR Fit 0.131/2.882 mean/p99.9 ΔE ITP vs GPU export and 0.203/2.978 vs CPU. Current reduced Fit was 2.538/38.220 vs GPU. Native-first took 1.29 s vs 88 ms including readback. | Picture gate passes on this RAW; live speed does not. Experiment kept out of live Grade. | `codebase/output/texture-redesign/production/fit-real-raw.log` |
| Dec 4 | Film Grain: exact shader optimizations | No gain | Dropped | film-grain-fast handoff |
| Dec 4 | Film Grain: neutral-dye cache | Fit faster, native slower (7.5→5.8 at 100%) | Dropped (patch kept) | `film-grain-fast/neutral-dye-candidate.patch` |
| Dec 4 | Film Grain: spektrafilm-like rank model | Fast, but moves specks past HDR look limit | Crop-page option only | `film-grain-fast/review/` |
| Dec 4 | Film Grain: 8-level exposure lookup, full atlas (Steve's idea) | Fit 12→19.5; native slower (computing missing atlas pixels during drag) | Superseded (patch kept) | `film-grain-fast/lookup-atlas-candidate.patch` |
| Dec 4 | **Film Grain: hybrid lookup** (atlas where it fits, small on-demand memo for big views) | Validation run 11:07: Exposure 12.3→20.2 / 4.6→5.3 / 7.5→8.4 / 8.7→10.0 fps; Grain Amount 19.9→19.9 / 5.3→6.0 / 9.6→9.7 / 19.9→19.2; peaks 3.56 GB / 1.42 GiB; grain parity, spatial parity, 90-cell matrix pass | Kept `307861a5` (all checks passed) | `film-grain-fast/native/` |
| Dec 4 | Film Grain: first attempt to fold two Film passes into one | Timed out. A separate completed retry below found no gain. | Not kept | `film-grain-fast/native/fused-experiment-frontend.patch` |
| Dec 4 | App overhead (~50 ms/picture: input, encode, preparation): read-only investigation | Not 50 ms of CPU work: a mix of real work, waiting and how 'shown' is timed; ~40 ms mixed on the bounded route, unmeasured on current build. Electron 43.4 / Chromium 150, no harmful flags found. Quick wins estimated 0–8 ms each (start next picture sooner, redraw fewer controls during drag, cheaper warm preparation). Cannot reach 20–30 fps alone | Report done; needs a pointer-to-display trace before any change | `codebase/output/app-overhead/report.md` |
| Dec 4 | Film Finish: industry-style shaped 3D LUT | [ACES CLF](https://docs.acescentral.com/clf/specification/) uses a shaper before a 3D table. Film here already interpolates 3D physical print and scanner tables. Grain perturbs developed density between stages and Halation changes the input. One RGB cube cannot represent changing density offsets, the signed toe and the HDR extension exactly. A cube per Print value also needs rebuilding during a Print drag. | Not built. An approximate replacement needs a separate finished-pixel check and crop approval. | Shader dataflow and same-dispatch component timings below |
| Dec 4 | Film Finish: pointwise writes only where consumed; trim copies after Locals | Finish already writes within 0.4% of visible work at 74%. The combined cropped-copy/cache trial fell from 11.4–11.5 to 6.7–7.1 fps on 74% Exposure. Removing the crop alone did not restore speed. Stock recovered to 11.2–11.4, and giving Grain room again restored the cache-only candidate to ~12 fps. No independent win for cropping was shown. | Cropped copies dropped; existing visible scissor unchanged | `codebase/output/film-finish-speed/{profile-summary.jsonl,cropped-copy-candidate.json,baseline-recheck.json}` |
| Dec 4 | Film Finish: fold pointwise Scan into Grain/Finish | At 74%, Exposure's 30.54 ms across both passes became 30.41 ms in one. Print 28.71 → 29.30 ms. The texture write/read went away, but GPU work and drag cadence did not improve. | Dropped | `codebase/output/film-finish-speed/fusion-summary.jsonl` |
| Dec 4 | Film Finish: share invariant middle-grey stock calibration once per workgroup | With the fused shader the pass saved ~3 ms. With separate Scan, Finish rose from 26.4 ms to 74.6 ms on Exposure. A barrier per workgroup was not cheap on this GPU. | Dropped | `codebase/output/film-finish-speed/{calibration,brush}-summary.jsonl` |
| Dec 4 | Bloom: reuse the existing prefix/pyramid when the dragged slider cannot affect it | No Bloom prefix or pyramid pass during steady Grain Amount, Halation Amount or Bloom Amount drags on the instrumented Brush run. Exposure and Print Contrast really change the prefix. The pyramid itself is small. | Existing cache already does this. No coarser or stale Bloom map. | `codebase/output/film-finish-speed/brush-summary.jsonl` |
| Dec 4 | Film Finish: let late edits reuse the pre-Film picture under any Local mask | Cache checks the authored Local, actual mask textures, composition/refinement state and sampling rectangles before reuse. Brush, erase-stroke Brush, luminance range and composed Locals passed byte-exact native reuse and rebuild after edits. Print, Grain and Halation seed pre-Film only. Scan, Bloom, Vignette and Output Exposure can also reuse Finish. | Kept with Grain taking priority over new raster checkpoints, except on Scan-stage drags; 96 MiB unchanged | `codebase/output/film-finish-speed/{after-final.json,general-mask-check.json,mask-*-final.log}` |
| Dec 4 | Return Grain space after a Scan-stage drag | At 74%, a Bloom drag could leave a short but nominally warm Grain memo. The next Halation drag's Finish pass rose from 27.7 ms stock to 69.7 ms. Let the clipped memo grow as soon as the space returns and stop pinning a borrowed pre-Film input on a non-Scan drag. The focused Bloom → Halation replay brought Finish to 22.0 ms. | Kept, same allowance and admission checks | `codebase/output/film-finish-speed/{baseline-recheck.json,general-mask-summary.jsonl,borrow-summary.jsonl}` |
| Dec 5 | Bloom parity: build the Grade guide from the cropped, Denoise-prepared source (fix/bloom-parity, MacBook Neo 8 GB, cd46bf3a) | Uncropped/no-Denoise takes the unchanged code path (Grade pixels identical). Warm Bloom Amount (5 steps) reused the same prefix and pyramid objects in every case: 2.5–8.0 ms per frame, as before. Cold single-sample whole-frame Direct draws: tight crop 78.1 → 6.0 ms, synthetic crops 43.2 → 6.2 and 20.7 → 7.1 ms (guide is the small crop; order effects included), Denoise 7.8 → 12.5 ms on real photo and 8.6 → 11.1 ms synthetic (now runs the reduced Clean Grain preparation the guide was skipping). No per-pass GPU timestamps taken. | Kept pending Steve's look decision; Denoise cold guide costs ~3–5 ms more, once per Denoise/Exposure-class change | `codebase/output/bloom-parity/{review-*.log,crop-denoise.log}` |

### Final hybrid validation, December 4

MacBook Neo, 1408 × 794 points at 2× DPR. The saved-grade replay settled
exactly in 16/16 gestures. Only Fit Exposure cleared the joint timing
threshold on this replay. The matched 90-cell matrix settled exactly in
90/90 cells in 324.3 s versus 376.9 s at `ac1ab079`. At more than 15% and
more than 30 ms, faster/slower counts were 30/1 for cadence, 25/3 for first
draw, 19/14 for longest drag gap, and 22/2 for release to exact. The largest
settle slowdown was Clean Grain Size at 124.1% (1.23→6.18 s, including a
5.12 s Fit solve/cache span). One 100% Exposure drag took 557 ms for its
first update versus 165 ms. The matrix peaked at 3.488 GB whole app and
1.394 GiB GPU allocator, below the unchanged caps.

Fast suites, the test catalogue, Film Grain GPU/CPU parity, exact spatial
parity, both Clean Grain gates, and Proof=Export on GPU and forced CPU
passed. Decoded HDR peaked at 999.909 nits. All 12 tone-band readings and
24 review crop files matched the preceding atlas, so the review was left
in place. Validation changed no app or test code. Receipts are in
`codebase/output/film-grain-fast/hybrid-validation/`.

### Compact Texture qualification, December 4

The 84 isolated Detail cases, CPU odd-origin viewport, Clean Grain marked
sites on Canon and Sony, and the dedicated Direct/Tiled comparison passed.
That comparison reads each submission before the browser can replace it
and is RGB byte-exact on an odd 385 × 257 frame at tile sizes 255, 256 and
512 with both Portra and Velvia. The older screenshot-based driver saw an
automatic Grade redraw on both the base and the feature worktree.

On IMG_0114.CR2 with Global and Local Detail, the finished GPU/CPU
comparison was 0.087/0.217 mean/p99.9 ΔE ITP in HDR and 0.014/0.055 ΔE 2000
in SDR. Pre-encode HDR reached 1000 nits without exceeding it, decoded HDR
reached 983.104 nits, and Proof equalled Export byte for byte independently
on GPU and forced CPU. These are Mac checks.

The matched 90-cell matrix compared by cell key against the latest hybrid
Film Grain run. All 90 reached the intended preview tier, in 332.6 s versus
324.3 s. At more than both 15% and 30 ms, faster/slower counts were 1/0
for steady intervals, 7/9 for first picture, 3/5 for the longest drag gap
and 2/10 for release to Ready. Eight slower releases were at Fit, including
the biggest outlier, Clean Grain Small (3.14 → 7.04 s). These are single
gestures, not confirmed regressions. The matrix peaked at 3.610 GB app
and 1.397 GiB GPU versus 3.488 GB and 1.394 GiB. Evidence:
`codebase/output/texture-redesign/production/matrix-keyed.json`.

### Narrow HSL picture check, December 4

Current vs trial came from the same renderer and settings, measured before
delivery encoding on Canon IMG_0114.CR2 and Sony DSC00512.ARW. Feather 6
used native selection in the current app. Feather 48 on the same photos
already uses the 1024 map and matched exactly in the 1024 trial. Requested
reference for slight drift: mean below 1 and p99.9 at most 3, independently
in HDR ΔE ITP and SDR ΔE 2000. Even 3072 failed on narrow HDR. No
selection rule, tolerance, budget or app implementation changed.

On the MacBook Neo (1408 × 794 points, 2× DPR, HDR, collapsed scopes),
both the stock and diagnostic 1024 replays settled exactly in 32/32
gestures. Each cell used two gestures. Exposure at Fit / 74 / 100 / 124.1%
went from 20.1 / 5.4 / 7.8 / 9.8 to 20.6 / 9.1 / 13.4 / 19.7 fps.
Exposure and HSL Feather improved beyond both noise limits at all three
native zooms. Fit, Saturation and Texture did not clear both thresholds.
Peaks were 3.461 → 3.274 GB whole app and 1.210 → 1.149 GiB GPU.
Receipts: `codebase/output/hsl-speed/timing-summary.json`. These are
diagnostic speed readings, not gains in the unchanged app.

Steve's saved grade was a more forgiving case. With 1024, HDR Grade Fit
measured 0.023/1.418 and the centred 100% native viewport 0.064/0.351.
These are captures of the real Grade picture, not a delivery claim. The
native saved-grade GPU export was refused at the unchanged app-memory
gate, and the bounded CPU fallback did not finish within the first
five-minute look-capture timeout. This does not qualify preview-to-export
agreement. Steve's saved SDR has no active Global HSL and the Fit and
100% SDR captures matched exactly. The local review at
`codebase/output/hsl-speed/review/index.html` puts these images beside
full native Canon and Sony exports and links both finer trials.

On restored stock, the Node suite passed 1,829 with one skip, the Python
suite passed 5,382 across both phases with 126 skips and one non-failing
unexpected pass, and the test catalogue check passed. The 90-cell
comparison, GPU and forced-CPU Proof/Export identity, HSL delivery gates
and Clean Grain gates were not rerun on a rejected candidate. No branch
commit, merge or push was made.

### Pointwise Global HSL qualification, December 4

On Steve’s saved grade, both builds reached exact native GPU Ready for
32/32 main gestures and 16/16 Exposure and Feather follow-up gestures.
Exposure and Feather improved beyond both the 15% and 30 ms thresholds at
74%, 100% and 124.1%. The synthetic 90-cell matrix had no steady interval
beyond both thresholds. Nineteen releases to Ready were slower, largely on
Fit. The biggest was Clean Grain Small, 7.04 → 9.47 s in one gesture.
The matrix peaked at 3.638 GB app and 1.395 GiB GPU. The highest allocator
peak was 1.479 GiB in the separate saved-grade replay. See the
[performance table](../performance-table.md) for all controls and zooms.

The same strict narrow-Feather JPEG on `60aa4876` peaked at 983.793 nits.
Pointwise HSL initially decoded to 1000.174 nits, though its finished
pixels obeyed the cap and each renderer produced identical Proof/Export
bytes. The explicit **Guarantee HDR peak** option now applies the existing
local correction for any decoded overshoot. The corrected case peaked at
996.585 nits on the same check. Normal, non-guaranteed delivery retains
the existing 1% encoder-rounding allowance. Neutral, narrow Feather, wide
Feather and Local hue all passed the unchanged strict check, finished
renderer agreement and independent GPU and forced-CPU Proof/Export
identity. Canon and Sony Clean Grain passed the unchanged marked-site and
grain-shape gates. Review the SDR/HDR crop pairs at
`codebase/output/hsl-lightroom/review/index.html` before merging.

## Next, in order (update as we go)

Agreed with Steve, December 4 (after the per-module profile,
`codebase/output/module-costs/report.md`):

1. ~~Film Grain hybrid~~ done `307861a5`.
2. ~~Texture compact band~~ merged (`aa20773e`). Fit-vs-export gap on the
   Canon Detail case (mean 2.53 / p99.9 38.2 ΔE ITP) is identical with the
   old Texture (measured on `30783d22`:
   `codebase/output/texture-redesign/production/fit-baseline-old/run.log`),
   so it is a pre-existing reduced-Fit limitation, not caused by Texture.
   Tracked as its own item below.
3. **HSL:** Steve chose independent native colour selection with a simple
   optional Feather. The compact grid now supplements rather than replaces
   the native colour weight. Review the narrow and wide colour boundaries and
   noisy shadows before merging. Leave optional cleanup tools for a separate
   decision if the photos show they are needed.
4. **Clarity map** (~6 ms every zoom, rebuilt on most Exposure moves):
   skip rebuilds when the dragged slider cannot change it; then its apply
   share inside Detail.
5. **Film finish:** late controls now skip unchanged pre-Film work with
   Local masks. Bloom makes 26–29 fps and Scan 21 fps at 74%. Exposure still
   changes the whole pre-Film picture, and Print still changes the Bloom
   prefix and Finish.
6. **Close the 74% Exposure gap without changing pixels.** Exposure is
   now 83 ms per picture, so 20–30 fps still needs about 33–50 ms back.
   Profile a warm, complete pointer-to-picture trace first. The graph
   schedules 11.71 MP for 4.81 MP on screen, and Finish already writes only
   4.83 MP. Prototype sharing overlapping native tile support and feeding
   the presentation without the extra canvas-sized copy, keeping each
   pass's exact coordinates, halo and half-float boundaries. Then measure
   the remaining 26 ms Finish pass separately and try moving invariant
   stock math out of the per-pixel path only if exact. A workgroup barrier
   and pass fusion already lost this test. Keep only changes that shorten
   the whole drag, with the same native pixels as the export route and the
   same memory caps. Reduced live pictures already failed the HDR look check.
7. App overhead quick wins (0–8 ms each) once GPU items shrink.
8. **Fit preview accuracy** for strong Detail grades (pre-existing): reduced
   Fit grades a smaller source instead of reducing the finished native
   result. Native-first Fit passes the picture gate but took 1.29 s vs
   88 ms. Needs a fast route that keeps Fit = export.

### December 4 afternoon — Steve's next instructions

- Investigate the extra 70–100 ms from release to the final picture at Fit
  after the HSL rebuild (19 matrix cells, e.g. Fit Exposure 364 → 435 ms,
  Vignette 284 → 467 ms, Print/histogram 353 → 518 ms).
- Next speed item: **Clarity**. Start from what Lightroom and other apps do,
  then find a performant way to get the effect.

#### Fit release follow-up

The archived before/after HSL receipts already had the final Fit picture
on screen within 0–32 ms of release in the investigated cells. The later
Ready reading includes the settled scope, even when the dock is collapsed
because the collapsed dock still shows peak and display-threshold stats.
For instance, scope time on release rose from 339 to 407 ms for Fit Exposure,
261 to 444 for Vignette, and 332 to 467 for Print with Histogram open.
On a fresh filtered replay, the scope's ordinary sample and readback took
4–30 ms and its entire request took 352–439 ms at Fit. No release rebuilt
the HSL Feather map. The expensive auxiliary pass ranks and grades native
highlight patches under the existing 4 MP budget. It waited on a separate
GPU readback after each patch. The HSL change also removed the native
selection border, so the unchanged patch budget can admit additional
patches. The archived data does not record patch counts.

All selected patches now max-blend into the same peak grid and map it once.
The patch budget, scope signal and picture are unchanged. The direct scope
test exercised 16 patches and confirmed the identical peak with one readback
instead of 16. The largest matched Fit Ready gain was 106 ms (Print with
Histogram); the 74% Curve result did not improve. See the [performance
table](../performance-table.md) and `codebase/output/clarity-speed/release-{before,after}/`.

#### Clarity candidate

- **Start from Lightroom.** Adobe describes Clarity as local contrast, strongest
  in the midtones and like a large-radius unsharp mask. Lightroom's manual
  recommends judging it at 100% and backing off when a halo appears. Adobe
  does not disclose its current filter coefficients or code. [Camera Raw](https://helpx.adobe.com/camera-raw/desktop/using/make-color-tonal-adjustments-camera.html) · [Lightroom Classic](https://helpx.adobe.com/lightroom-classic/desktop/process-and-develop-photos/image-tone-color.html)
- **Other editors.** Capture One separates broader Clarity from finer
  Structure, with multiple Clarity methods. DxO separates global Contrast,
  Microcontrast and Fine Contrast. These are examples of keeping structure
  scale distinct from the amount of contrast, not evidence of their internal
  math. Darktable does disclose the implementation of its Lab L-only Local
  Contrast, offering a halo-resistant Local Laplacian (default) or a bilateral
  grid. [Capture One tool intro](https://youtu.be/bQK0E5XJF5g) · [Clarity and Structure demonstration](https://youtu.be/eZv7aUZWjT8) · [DxO PhotoLab contrast demonstration](https://youtu.be/Vsq5sKfq6-U) · [darktable manual](https://docs.darktable.org/usermanual/development/en/module-reference/processing-modules/local-contrast/)
- **Real-time techniques.** A bilateral grid reduces edge-aware work to a
  compact spatial/range grid. Fast guided filtering estimates a local linear
  model on a small grid and reconstructs using the guide. Joint bilateral
  upsampling uses the high-resolution guide directly. Gaussian/Laplacian
  pyramids separate scale inexpensively and the Local Laplacian method uses
  local intensity remapping within that pyramid. We tested a compact surround
  first. On a synthetic 4.32-stop step the plain Gaussian with the existing
  edge rolloff left a 0.322-stop secondary rim. A self-guided box surround
  reduced it to 0.030 stops on the same grid, with comparable cold CPU map
  cost (33 vs 30 ms, excluding source resize). No expensive per-pixel
  guide or multilevel cleanup was added. [Bilateral grid](https://people.csail.mit.edu/sparis/publi/2007/siggraph/) · [Fast guided filter](https://arxiv.org/abs/1505.00996) · [Joint bilateral upsampling](https://johanneskopf.de/publications/jbu/) · [Local Laplacian](https://people.csail.mit.edu/sparis/publi/2011/siggraph/)

On the MacBook Neo and Steve's saved grade, two instrumented Exposure drags
per zoom saw the old map passes in 45/45, 20/22, 24/28 and 31/38 live-picture
intervals at Fit/74/100/124.1%. Median forward GPU time for just the map
passes was 0.85/1.90/2.29/2.62 ms. This excludes the graded prefix in the
earlier roughly 6 ms native estimate. The Detail composite on/off
subtraction points to roughly 3/12/7/4 ms spent applying Clarity, with the
same packed Texture and Sharpen enabled. This is a pass-timing estimate,
not additive to wall time. The old surround had to follow nonlinear tone,
colour and HSL, so it was not safe to simply drop Exposure from the old key.

The candidate deliberately changes where Global Clarity looks for structure.
It computes a signed band on the canonical pre-grade source at up to 768
pixels. The existing edge rolloff is baked into the field and each finished
Detail pixel reads it bilinearly with live midtone weighting. This removes
the repeat surround build and the old 16-tap reconstruction. Local Clarity
continues to use the unmasked candidate after the earlier Locals. Scope,
CPU and GPU delivery use the same source field. The Grade module records
the look change and keeps the branch separate for crop review.

The 90-cell matrix reached exact Ready in every cell, compared with the
pointwise-HSL matrix using the same recipe and machine. Whole-app and GPU
peaks were 3.595 GB and 1.392 GiB. At the existing noise guard, one steady
interval improved and one got slower (100% Color Splotches 98 → 133 ms).
Fit Shadows was already exact at release but spent 1.16 s in its scope
request. Fit Bloom's largest gap was late photo feedback, not a Clarity
rebuild. These are one-gesture outliers, not confirmed regressions. The
separate saved-grade replay has two gestures per cell. The old screenshot
Direct/Tiled driver again hit an automatic Grade redraw, as documented on
the compact-Texture base and feature builds. The GPU-fenced Clarity and
Detail parity checks ran without that redraw.

- Clarity whole-frame field (`7b8f8337`): Steve approved the crops ("looks better"), merged December 4. Next: Film finish.

#### Film finish measurement

Measured again at `4c9aeffc` on the MacBook Neo, 1408 × 794 points at 2×
DPR, HDR with scopes collapsed. These are median advances of overlapping
GPU timestamps during live pictures, in milliseconds. The Grain and
Halation-blend rows are separate, same-dispatch shader bypasses, so the
differences are estimates and are not additive to wall time. Fit here
means the existing reduced Fit route.

| Main picture pass, Exposure | Fit | 74% | 100% | 124.1% |
| --- | ---: | ---: | ---: | ---: |
| Halation extraction + two blur axes | 4.06 | 1.77 | 1.18 | 0.72 |
| Halation blend and the near-pixel edge correction, within Finish | ~1.3 | ~2.4 | ~0.9 | ~0.9 |
| Grain field lookup and application, within Finish | ~0.7 | ~11.1 | ~4.0 | ~2.2 |
| Remaining stock density, print response and scanner colour, within Finish | 6.23 | 12.85 | 8.13 | 6.55 |
| **Whole Finish, including Grain and blend** | **8.26** | **26.41** | **12.98** | **9.63** |
| Scan, including Bloom/Vignette mix and output exposure | 1.51 | 4.13 | 2.43 | 1.77 |
| Output ceiling plus display composite (not separable in this shader) | 0.79 | 2.43 | 1.38 | 1.05 |
| Bloom prefix, four timed grade/Film passes only | 5.83 | 3.60 | 3.80 | 4.33 |
| Bloom pyramid, all orders (excludes prefix and copies) | 0.26 | 0.26 | 0.20 | 0.26 |

Disabling only the Bloom blend in the same Scan pass did not establish
a repeatable saving beyond timestamp noise. The Bloom prefix is 0.700 MP
at every zoom. Its 0.700 MP copy is separate. Fit's main picture is 1.103 MP.
Native Film Finish and Scan write 4.829 / 2.647 / 1.723 MP vs
4.811 / 2.633 / 1.712 MP visible. Some native writes are rounded for tile
alignment. The 74% Halation planes write 0.363 / 0.335 / 0.307 MP at their
own coarser scale. Cropping pointwise shaders to the visible output is
already in place. The whole graph nevertheless schedules 11.712 MP at 74%,
including neighborhoods. At that zoom Exposure copies 5.337 MP into
post-Local Film input, reads back 6.100 MP of Film tiles including their
support, and copies 8.900 MP of the retained presentation to the canvas.
These are GPU-to-GPU blits, not CPU readbacks. The capture records their
extents and queue fences, not individual blit durations. The ordinary
interactive peak ceiling runs in the final shader, with no additional
peak reduction/readback on these main viewport draws.

At 74%, Print Contrast measured 24.64 ms for Finish and 4.06 for Scan.
All 29 monitored Print intervals rebuilt the Bloom prefix because Print
changes the light entering it. They did not hit the post-Local Film
checkpoint on this Brush-masked grade, although Print cannot change the
post-Local picture. Exposure invalidates both source pixels and the Bloom
prefix. Grain Amount, Halation and Bloom Amount are deliberately excluded
from the Bloom input key. Threshold and Radius use the same prefix but
change the pyramid. Raw passes, rectangle/copy counts and ablation files
are in `codebase/output/film-finish-speed/`.

With the exact pre-Film checkpoint warm at 74%, Print, Grain Amount and
Halation schedule about 6.10 MP instead of the 11.71 MP measured for a
full redraw. Print still spends about 22 ms in Finish and rebuilds its
Bloom prefix. A warm Bloom Amount change can skip both Finish and the
unchanged Bloom pyramid. It runs Scan and the final ceiling/display pass
(about 6.8 and 3.2 GPU ms on that route), plus the remaining GPU copies
and wait for presentation. The corrected Bloom → Halation replay still
hits pre-Film and spends 22.0 ms in Finish with the Grain room back.
See the [matched fps and matrix results](../performance-table.md#december-4-2026--late-film-edits-with-local-masks-macbook-neo).

#### Film checkpoint qualification

The final saved grade reached exact GPU Ready in 48/48 gestures. The
existing stock set has 40 gestures, with separate longer Bloom and
checkpoint-off Scan baselines. Eight steady intervals improved beyond
both timing thresholds, all at 74%. None got slower beyond both. The
90-cell Clarity matrix also reached exact Ready in every cell, with
3.560 GB app and 1.390 GiB renderer allocator high-water. The additional
Canon composed Local stayed exact but saw no repeatable Print speed gain.

Native half-float parity covered both frame edges at 74% and 100%, plus
Brush, erase-stroke Brush, luminance range and composed masks at the 100%
edge. Each edited mask changed the uncached picture, missed the previous
checkpoint and rebuilt exactly. Grain parity passed. Full-size Proof
and Export matched byte-for-byte for each renderer independently, with
both standard all-codec and developed Grain fixtures. The developed
Grain finished peaks were 999.9998/1000 nits on GPU/CPU and the highest
decoded result was 999.939 nits. The all-codec maximum was 999.861 nits.
The unchanged Canon and Sony Clean Grain marked-site and grain-shape gates
passed. The catalogue and fast suites also passed (Node 1,821 passed and
one skip, Python 5,385 passed with 126 skips and one non-failing unexpected
pass). See `codebase/output/film-finish-speed/` for local receipts.

#### Tile cost and Halation feasibility

MacBook Neo, 1408 × 794 points at 2× DPR, Steve's saved grade on
`9612b9cd`. In the 74% Exposure timestamp replay, 24 nominal tiles already
batch into six upstream and six Film batches. The graph schedules 11.712 MP
for 4.811 MP of visible output. Only 0.923 MP repeats within the same phase.
Finish writes 4.829 MP and takes 25.69 ms. That bill is mostly for visible
pixels and will not vanish with a smaller border. See
`codebase/output/native-tile-speed/profile-summary.jsonl`.

| 74% Exposure trial, two gestures | Steady ms per picture | Decision |
| --- | ---: | --- |
| Stock | 83.3 / 82.8 | Reference |
| No batching | 98.6 / 84.9 | Drop |
| Row-first batching | 89.0 / 84.8 | Drop |
| Bigger batches | 86.5 / 92.8 | Drop |
| Cropped presentation copy | 86.7 / 84.3 | Drop |
| Tight Film read rectangle | 101.2 / 84.6 | Drop |
| Resolved Grain source view | 98.3 / 85.5 | Drop |
| Three copy shortcuts combined | 84.3 / 83.0 | Drop |

All seven settled on the requested GPU route, but none beat stock. That
settlement does not prove byte identity. No exact tile edit was retained,
so no new per-module exactness claim was made on the research branch.

Spektrafilm and Kodak both place reflected light at negative exposure.
Our Bloom map is already after Print and Scan and its finest level is
512 px, too coarse for a tight edge on this photo. Do not feed it into
Halation or make Print and Bloom control negative re-exposure. For a future
design, share the small scene-linear prefix, not Bloom's thresholded map.
Spektrafilm models red-dominant, progressively wider reflections in
linear exposure before the negative density curve. The layer nearest the
base is generally red-sensitive and the anti-halation backing or undercoat
absorbs reflected light. Its estimated 50/65 µm first-bounce widths are
not measurements of Kodak's current undercoat. See [Spektrafilm's model
at `3bb2c2d`](https://github.com/andreavolpato/spektrafilm/blob/3bb2c2d2801ff68b92019cf1dbcbb133d60832bc/src/spektrafilm/model/diffusion.py#L24-L79),
[Kodak's negative layer order](https://www.kodak.com/content/products-brochures/Film/Processing-KODAK-Motion-Picture-Films-Module-13.pdf#page=4)
and [current 500T technical data](https://www.kodak.com/content/products-brochures/motion-picture/KODAK-VISION3-5219-7219-technical-information.pdf).

To test the best case before building a new render route, a local-only
diagnostic removed GPU Halation and all its tile reach while leaving the
other authored modules alone. One pass let normal planning drop the split
Film boundary. One kept the same split Film path with only Detail's 11 px
reach (12 px after Clean Grain alignment), down from 72 px. The latter
scheduled 9.969 MP at 74%, down from 11.712 MP. Neither diagnostic rendered
Halation or paid for any field. The same-filter stock run is the control.

| Exposure zoom | Stock ms | No Halation, regular planner ms | No Halation, split retained ms |
| --- | ---: | ---: | ---: |
| Fit | 48.3 / 47.8 | 49.0 / 48.5 | 36.6 / 47.6 |
| 74% | 82.8 / 82.8 | 78.9 / 69.3 | 79.1 / 79.6 |
| 100% | 51.5 / 50.1 | 50.0 / 49.9 | 50.0 / 50.0 |
| 124.1% | 49.8 / 48.2 | 49.7 / 49.6 | 49.1 / 35.8 |

Best 74% result was 14.4 fps, still short of 20 fps and only 13.5 ms
faster than matched stock. No pair at any zoom cleared both the 15% and
30 ms thresholds. A real field needs a build and lookup, so no production
GPU/CPU route was changed. The 1024 px pre-negative field is an offline
look prototype on `feat/halation-speed` only. It uses the old highlight
and edge gates on a reduced frame, then reads one shared scalar field per
pixel and applies the existing tint and film response. Compare the
identically framed SDR and HDR bright edges at default and strong Halation
in `codebase/output/halation-redesign/review/index.html`. The look and
timing diagnostic are separate and do not qualify a new Preview/Export
route. Local receipts and source review are in
`codebase/output/halation-redesign/`.

The second timing diagnostic replayed the unchanged split layout at 74%
in 78.1 / 80.5 ms. The stock Exposure matrix, a different generated grade,
settled exactly at all four zooms (49.9 / 129.9 / 67.9 / 49.5 ms steady,
Fit / 74 / 100 / 124.1%). The offline map took 35–66 ms to build on the
CPU on the reduced review photos. That is an isolated prototype cost, not
a Grade cadence result. All eight crop pairs sampled the same field at
tile sizes 255, 256 and 512 byte for byte at the corners and an interior
position. Peak HDR crop readings were 799.051 nits before encoding and
853.856 nits decoded. Neither the crop comparison nor the diagnostic
qualifies a new Preview/Export route.

#### One live picture, with GPU and waiting time on one clock

Same saved grade and machine at `9612b9cd`, no render changes. Two
instrumented passes gave Fit / 74 / 100% observer medians of
49.6 / 84.7 / 64.1 and 49.8 / 84.3 / 67.2 ms. The normal matched
driver gave 47.8–48.3 / 82.8 / 50.1–51.5 ms. Below are **single full-work
steady examples** from the second capture, not medians or matched A/B
gains. 74% uses generation 66, 100% generation 113 and Fit generation 14.

The frame boundary is the later of the last GPU timestamp and the app's
frame observer. Native zooms reached the app observer after the GPU;
Fit did not. Fit's selected observer interval was **36.1 ms**, but its
completed GPU pictures were **44.0 ms** apart. Fit queued work ahead and
the app notified about this generation 19.8 ms before its final GPU pass
ended. The App observer is a scheduled callback, not physical display
feedback. Chromium also traced compositor presentation events, but did
not tie them to the app's picture generations, so their times are not
included or represented as time to the screen.

**Per pass.** Each cell is attributed queue milliseconds / MP written or
dispatched, summed over that pass's tile batches or levels. The timestamps
overlap, so each clock slice is assigned to the covering pass that ended
first. Zero means no separately attributable time, not no cost. The
GPU/renderer clock offset was bounded to 0.8 ms or less using submit and
readback times. Direct Fit uses a reduced 1.103 MP main picture.

| Pass | Fit ms / MP | 74% ms / MP | 100% ms / MP |
| --- | ---: | ---: | ---: |
| HSL Feather seed | 0.524 / 1.409 | 0.524 / 1.409 | 0.655 / 1.409 |
| HSL Feather horizontal | 0.197 / 1.409 | 0.262 / 1.409 | 0.197 / 1.409 |
| HSL Feather vertical | 0.197 / 1.409 | 0.131 / 1.409 | 0.197 / 1.409 |
| Bloom prefix grade | 1.114 / 0.700 | 0.852 / 0.700 | 1.049 / 0.700 |
| Bloom prefix local | 0.328 / 0.700 | 0.262 / 0.700 | 0.328 / 0.700 |
| Bloom prefix Film Finish | 3.473 / 0.700 | 2.097 / 0.700 | 2.556 / 0.700 |
| Bloom prefix Scan | 0.524 / 0.700 | 0.524 / 0.700 | 0.393 / 0.700 |
| Bloom prefilter | 0.131 / 0.175 | 0.066 / 0.175 | 0.066 / 0.175 |
| Bloom pyramid horizontal | 0.000 / 0.117 | 0.000 / 0.117 | 0.131 / 0.117 |
| Bloom pyramid down | 0.000 / 0.058 | 0.197 / 0.058 | 0.000 / 0.058 |
| Bloom pyramid fold | 0.131 / 0.234 | 0.066 / 0.234 | 0.000 / 0.234 |
| Clean Grain Fit apply | 0.393 / 1.113 | — | — |
| Clean Grain cached tile mix | — | 0.524 / 5.636 | 0.590 / 3.255 |
| Base Grade and HSL colour | 1.901 / 1.103 | 9.961 / 5.589 | 5.636 / 3.217 |
| Texture pool | 0.066 / 0.276 | 0.393 / 1.391 | 0.524 / 0.800 |
| Texture horizontal | 0.066 / 0.276 | 0.262 / 1.369 | 0.852 / 0.783 |
| Texture vertical | 0.131 / 0.276 | 0.262 / 1.346 | 0.197 / 0.765 |
| Detail log luminance | — | 0.393 / 5.405 | 0.393 / 3.078 |
| Detail horizontal | 0.131 / 1.103 | 0.983 / 5.372 | 0.721 / 3.053 |
| Detail vertical | 0.262 / 1.103 | 1.376 / 5.337 | 1.311 / 3.027 |
| Detail composite | 0.328 / 1.103 | 1.638 / 5.337 | 1.180 / 3.027 |
| Local adjustment | 0.852 / 1.103 | 2.228 / 5.337 | 1.704 / 3.027 |
| Halation extraction | 2.032 / 1.103 | 0.852 / 0.363 | 0.918 / 0.212 |
| Halation horizontal | 0.721 / 1.103 | 0.328 / 0.335 | 0.262 / 0.190 |
| Halation vertical | 0.786 / 1.103 | 0.393 / 0.307 | 0.197 / 0.169 |
| Film Finish with Grain | 8.520 / 1.103 | 25.428 / 4.829 | 15.663 / 2.647 |
| Scan and Bloom blend | 1.638 / 1.103 | 3.867 / 4.829 | 2.753 / 2.647 |
| Ceiling and display composite | 0.786 / 1.103 | 2.425 / 4.829 | 1.507 / 2.647 |
| Probe markers | 0.000 / — | 0.262 / — | 0.328 / — |

**Elapsed budget.** CPU rows count traced renderer task wall spans only
where no timed GPU pass overlaps. They are not total CPU usage. The
unassigned queue slice is the honest limit of these counters, rather
than an estimate of pure idle or CPU time. It includes untimed copy or
driver activity and possible bubbles. All rows below are exclusive.

| Where the elapsed time went | Fit ms | 74% ms | 100% ms |
| --- | ---: | ---: | ---: |
| Timed GPU passes above | 25.167 | 56.556 | 40.308 |
| Timestamped copy time outside other pass stamps | 0.328 | 1.245 | 1.376 |
| Renderer work before first submit | 7.017 | 0.926 | 3.566 |
| Scheduler gap before render entry | 1.689 | 0.000 | 0.000 |
| No renderer task before first submit | 3.173 | 2.561 | 2.734 |
| Submit call outside timed GPU | 0.065 | 0.044 | 0.047 |
| Renderer work between GPU timestamps | 2.443 | 1.385 | 1.266 |
| Queued but not covered by pass stamps | 4.094 | 6.135 | 4.121 |
| GPU end to queue fence notification, not on renderer | — | 3.881 | 2.895 |
| Renderer work after last GPU stamp | — | 2.952 | 0.631 |
| Fence to app canvas-ready, not on renderer | — | 2.200 | 1.800 |
| App canvas-ready to app observer, not on renderer | — | 1.113 | 6.059 |
| **Frame total (shown rows round within 0.003 ms)** | **43.975** | **79.000** | **64.800** |

At 74% there were eight submits; the calls themselves took 0.101 ms
including time overlapping GPU work. Times relative to the previous
picture were 3.5 ms first submit, 15.8 last submit, 68.85 GPU end,
72.8 fence, 75.0 canvas-ready, and 79.0 app observer. The retained
canvas copy was 8.900 MP with a 0.983 ms non-overlapping bracket.
The 0.700 MP Bloom copy added 0.262 ms. Internal Denoise assembly/swap and
Film writes/reads moved 5.612 / 5.612 / 5.337 / 6.100 MP. Their markers
were largely overlapped with other GPU stamps, so their positive bracket
readings (2.95 / 0 / 1.77 / 0.13 ms) are not additive and zero does not mean
free. At 100%, the retained copy was 4.873 MP / 0.524 ms. Fit composites
directly, without this canvas blit. Fencing the copy alone in the older
copy diagnostic took about 3.6 ms above an empty fence at 74%. That's an
isolated completion cost, not a second on-frame copy charge.

**Cheapest next tests, in order.** These are estimates to validate, not
measured savings or claims about Lightroom internals. Use the same
full-quality recipe in Preview and Export. There is no single 30 ms lever
in the measured list.

1. **Film Finish, 25.4 ms / 4.829 MP.** The full-strength pixels already
   cover just the visible area. Calculate stock calibration (middle-grey
   gain and the optional print black floor) once per changed stock/print
   recipe with the unchanged GPU math, and read the result as constants
   rather than recomputing it for every pixel. Exposure doesn't change
   those constants. A tiny separate job avoids the per-workgroup barrier
   that already failed and needn't change Grain, film-density math or
   the HDR extension. Budget **2–5 ms** at 74%, bounded by prior station
   timings, before trying any approximate LUT.
2. **Base Grade, 10.0 ms / 5.589 MP.** Specialize the existing full-quality
   grade for its enabled tools and pack exposure gain, curve coefficients
   and other invariant scalars once when controls change. Leave post-Exposure
   HSL, signed colour and operation order alone. Budget **0.5–2 ms**,
   since per-pixel work still runs and the driver may already hoist some
   uniform operations. Check byte identity before comparing cadence.
3. **Global Detail family, 5.3 ms / 5.337 MP final writes (25.557 MP over
   all planes).** Try writing the separate log-luminance plane next to the
   rounded base result, eliminating its 5.405 MP reread without changing
   sharpen taps or compact Texture. Keep the exact half-float boundary.
   Budget **0.3–1 ms**. The dedicated pass itself was only 0.393 ms.

The biggest non-shader block at 74% was the **10.15 ms publish tail** after
the final write. Time a latest-input task after the existing fence,
independent of nonessential readouts, with at most one pending exact
picture. It could save **2–5 ms** if actual view updates advance, none if
only the JavaScript clock moves. Do not relax the gate or shrink the
canvas copy again without a trace proving a critical-path win.

Raw compressed Chromium traces, per-submission WebGPU rows, extent and
copy counters, and the exclusive arithmetic are under
`codebase/output/halation-redesign/frame-{budget,copies}*`.
No shader, app route, copy, limiter, memory policy or tolerance changed.

Verification for this research commit: Node 1,821 passed / 1 skip and
Python 5,385 passed / 126 skips / 1 non-failing unexpected pass. The
saved-grade and stock matrix replays passed under the shared GPU lock.
The two joined traces peaked at 3.124 GB whole app and 1.118 GiB GPU.

### Screen-resolution Grade below 100%, December 4

Local feature branch `feat/screen-res-preview`, starting at `535cd56d`.
Steve will judge the below-100% comparisons by eye. Their perceptual
numbers are still reported. Export and Proof, native zoom, the HDR ceiling,
the app and GPU memory ceilings, the 96 MiB Film allowance and the
Canon/Sony Clean Grain gates do not change.

Matched MacBook Neo baseline, 1408 × 794 points, 2× DPR, scopes collapsed.
The two saved-grade takes are shown as pairs. The generated matrix has
one take per cell. These are milliseconds between changed app pictures,
not a physical display measurement.

| Baseline grade · control | Fit | 74% | 100% | 124.1% |
| --- | ---: | ---: | ---: | ---: |
| Saved · Exposure | 37.9 / 41.9 | 82.1 / 82.7 | 50.2 / 50.0 | 49.7 / 50.2 |
| Saved · Clarity | 34.0 / 35.0 | 83.2 / 78.0 | 50.1 / 57.4 | 49.7 / 48.2 |
| Saved · Texture | 46.2 / 38.8 | 78.0 / 81.6 | 56.1 / 50.0 | 49.6 / 49.8 |
| Saved · Grain Amount | 42.5 / 41.4 | 51.3 / 51.6 | 44.5 / 39.7 | 38.4 / 33.2 |
| Saved · Halation | 35.2 / 48.8 | 51.1 / 51.0 | 34.8 / 47.7 | 35.0 / 39.3 |
| Matrix · Exposure | 48.9 | 132.5 | 86.0 | 49.2 |
| Matrix · Clarity | 56.0 | 133.6 | 79.9 | 42.6 |
| Matrix · Texture | 43.3 | 139.8 | 78.6 | 46.2 |
| Matrix · Grain Amount | 49.9 | 117.8 | 51.6 | 39.3 |
| Matrix · Halation | 49.5 | 106.8 | 64.4 | 37.7 |

Saved-grade baseline peak was 3.160 GB whole app and 1.119 GiB allocator.
At 74% the physical Grade viewport reads 2777 × 1733 native pixels,
roughly 4.81 MP. The same visible rectangle on the display lattice is
about 2055 × 1282, roughly 2.63 MP, before effect support. Fit already
renders at the display-required scale on this machine. No timing gain is
credited without both >15% and >30 ms per picture.

| Attempt | Measured cost or finding | Evidence |
| --- | --- | --- |
| Match the unmodified saved-grade and matrix timing runs | Both passed. Baselines above. | `codebase/output/screen-res-preview/{steve-before.json,matrix-before/matrix.json}` |
| Read the existing preview from the actual Direct and Tiled surfaces | Capture-only retries fixed a wrong hook argument, an HDR-only timing observer in SDR, and original-size Export request settings. No timed Grade change. | `codebase/output/screen-res-preview/review-old*.log` |

Candidate `15d964a7` uses the physical display grid for custom Grade zoom
below 100%. The visible tile and its sampling border use the reduced
grid, while Clean Grain reconstruction still reads the original source
lattice. Publication uses the same grid with the slider held and after
release. The 96 MiB Film limit was not changed.

The timings below are displayed app pictures per second. The saved-grade
values average two scripted gestures, and the generated grade uses one.
An asterisk marks a difference greater than both 15% and 30 ms per picture.

| Grade · control | Fit | 74% | 100% | 124.1% |
| --- | ---: | ---: | ---: | ---: |
| Saved · Exposure | 25.1 → 22.4 | 12.1 → 19.5* | 19.9 → 18.0 | 20.0 → 20.3 |
| Saved · Clarity | 29.0 → 25.5 | 12.4 → 20.0* | 18.7 → 19.9 | 20.5 → 23.6 |
| Saved · Texture | 23.7 → 22.7 | 12.6 → 20.0 | 18.9 → 19.9 | 20.1 → 20.9 |
| Saved · Grain Amount | 23.9 → 26.0 | 19.4 → 26.6 | 23.9 → 24.5 | 28.1 → 29.0 |
| Saved · Halation | 24.4 → 22.3 | 19.6 → 28.5 | 24.9 → 26.6 | 27.1 → 26.5 |
| Matrix · Exposure | 20.4 → 29.2 | 7.5 → 19.1* | 11.6 → 15.6 | 20.3 → 20.9 |
| Matrix · Clarity | 17.9 → 19.5 | 7.5 → 16.9* | 12.5 → 16.3 | 23.4 → 23.9 |
| Matrix · Texture | 23.1 → 25.5 | 7.2 → 19.8* | 12.7 → 19.9 | 21.7 → 20.3 |
| Matrix · Grain Amount | 20.0 → 19.9 | 8.5 → 23.8* | 19.4 → 23.6 | 25.4 → 27.4 |
| Matrix · Halation | 20.2 → 20.2 | 9.4 → 26.7* | 15.5 → 24.9 | 26.5 → 25.5 |

Saved Texture's 29.8 ms improvement falls just short of the joint noise
rule. No Fit or native-zoom result cleared that rule. All 60 after gestures
settled exactly. Whole-app / GPU allocator high water was 3.073 GB /
1.010 GiB saved and 3.109 GB / 1.088 GiB generated. Full timing receipts
are `steve-after.json` and `matrix-after/matrix.json` under the same output
folder as the baseline.

On the Canon sunlit rock at 74% HDR, 95.3% of the largest 0.1% new-vs-old
differences land in the strongest tenth of local luminance edges. The
median change away from those edges is ΔE ITP 0.361. Processing sharp
detail on the screen grid, rather than sharpening fine source pixels
and then shrinking them, changes the contrast and sometimes the colour
of a narrow rim at a hard edge. The decoded Export comparison's
mean/p99/p99.9 is 5.219/21.853/34.421 (old 5.047/21.622/40.731, see the
gallery for the final tables). The tail improved; the mean did not.

Validation on the feature branch: Node 1,821 pass / one skip, Python
5,385 pass / 126 skips / one non-failing unexpected pass. The frozen
Clean Grain mark test passed at Canon 0.9977× and Sony 1.0451× flat
brightness grain RMS, cleared 11/11 and 5/5 fixed spots, and kept the
existing scene-Y and non-negative checks. A separate older artifact
gallery could not load the saved Sony Film Look sidecar without falling
back. That gallery was not used to certify the marked gate.

The GPU delivery smoke passed its seven settings with both rendering
routes. Its worst HDR ΔE ITP mean/p99/p99.9 across those settings was
0.0251/0.0643/0.0833. Worst SDR ΔE 2000 was 0.0109/0.0356/0.0490.
Fourteen GPU/CPU watermarked Export and Proof pairs agreed byte for byte.
The full-size Canon fire-scene Ultra HDR Export and full-size GPU Proof
also shared SHA-256 `1468a04db6c77f3f9a4c6098814290bcad4002f41eb63b35314eb4a8447f4140`.

On the saved grade at 74%, the held and released frames used the same
viewport, exact render tier, and Exposure value (+0.95). Fixed-peak
compression gave a byte-identical pair (ΔE ITP 0/0/0). With automatic
Peak Fit, the held frame still had a pending highlight measurement.
The shoulder anchor changed from 0.23425 to 0.36157 after release and
the same-frame comparison was ΔE ITP 0.641/4.995/5.095. Steve will
judge the transition in the app. This is not a byte-identity gate for
the live preview, and no Peak Fit algorithm change was made.

The unmodified `535cd56d` checkout reproduced the same transition with
the same old/new anchor values. Its ΔE ITP was 0.642/4.995/5.095, versus
0.641/4.995/5.095 on the candidate. The fixed-peak control ties the
observed change to existing Peak Fit measurement rather than a switch
of render scale.

Matched fresh app captures at 100% and 124.1% were byte-identical across
branches in HDR and SDR. One earlier candidate SDR capture differed
from the matched result and is recorded separately in the identity
receipt. The Canon fire scene's full-size SDR JPEG and Ultra HDR
Export also matched byte for byte between the actual two checkouts.
The HDR Proof matched Export on both. The identity receipt is
`codebase/output/screen-res-preview/native-and-delivery-identity.json`.

The four-photo visual review is
`codebase/output/screen-res-preview/review/index.html`. It has 16
views and 192 assets, with the HDR assets verified as 10-bit PQ AVIF.
The new HDR surfaces and decoded HDR Exports reached at most 999.990
and 999.582 nits respectively in these comparisons. All eight Fit
comparisons had zero old-versus-new ΔE ITP. At 74%, inspect the Canon
fire scene in SDR as well as the rocks in HDR. Fire-scene new-vs-old
ΔE ITP was 7.757/59.832/101.206, concentrated perceptually in
fine flame, reds, and dark detail. The gallery's `measurements.json`
has every comparison, including separate SDR ΔE 2000 results.

### Steve's December 4 test session

The test build was `5f2b5c0c`, including the screen-resolution preview
and the JPEG gain fix. On the MacBook Neo the mixed session showed 0.55
scope updates/s, down from 1.95/s in the older rotated logs, while shown
frames rose from 4.8 to 10.8/s. The mixed logs do not record scope mode or
whether the dock was visible. The histogram hold predates `09184f2b`.
`118e3629` batches peak readbacks only after release. It does not change
the live scope scheduler. `7b8f8337` makes a live tiled scope decline when
the exact Global Clarity radius field is missing. The live tiled proxy
was also already backing off based on the entire readback turnaround, and
could discard an already-submitted private scope when the next photo render
started. Aim for at least the old 1.95/s in the matched zoomed waveform
replay, with roughly 4–5/s where the current GPU cost permits. Preserve the
exact settle and pace the private proxy at no more than one start per 200 ms.

On the 7968-edge Sony DSC01286.ARW, the first 74.1% zoom submitted its
sharp picture after 5,573 ms of rendering (7,051 ms for the gesture). The
follow-up 5905-edge requests tried to complete the rest of the photo rather
than fetching what was visible. The host refused an estimated 2.13 GB
against 1.37–1.80 GB of headroom. There were 32 such host refusals in the
test session and one in the two rotated logs. This keeps the previously mounted picture
and can show the capacity status while waiting for a later valid view. The
new below-native display scale in `15d964a7` exposed the whole-frame
catch-up route at this zoom. Skip whole-frame catch-up and preloading for
automatic display-resolution custom zoom. For untransformed, cropped, flipped and
quarter-turn, filter the incoming display windows directly from the decoded
native source. The perspective/straighten source level still uses the
existing geometry path. The fixed chunk bounds and memory budgets are intact.

Film drags at that zoom took 131–178 ms per shown picture in several
gestures, and one Halation Saturation drag had a 1,148 ms median alongside
four Library jobs. These logs cannot attribute that outlier to Film's
checkpoint. An older Stock Color drag near this zoom took 226 ms per picture,
and another older Stock Color gesture paused for 1,623 ms. The 74% Clarity
Radius drag took 905 ms per picture (up to
2,251 ms), while Clarity Amount usually showed a picture about every 50 ms.
Radius charged for resampling the entire original to the Clarity guide
again. Only the short filter depends on radius, so the existing working
cache now holds one guide and reruns the same filter from it. A radius
change returns the same field bytes as a fresh computation.

At 183.6%, Sharpen Amount's median was 33 ms and its longest live gap was
1,122 ms. Its next sharp publication reused the prepared Denoise source
(0 ms to source ready, 37 ms to the visible frame). This is not evidence
that Sharpen rebuilt Denoise. Grain enable was 2,896 ms separately, and ten
Grain control release actions ranged up to 910 ms (494 ms median). Both
kinds of Grain preparation and much longer zoom delays exist in the older
logs. The single 5832-edge tile encode refusal came 157 ms after that zoom
had already been recorded as superseded. A later request at the same edge
succeeded in 386 ms. This reason also has older counterparts, and the log
doesn't retain the underlying encoder error. It is not assigned to the
screen-resolution change.

Older native Sharpen Amount gestures had an 83 ms median across three
gestures and a gap up to 1,339 ms. There is no matched same-photo Sharpen
replay in the rotated logs.

The matched MacBook Neo waveform replay reached 4.10–4.15 updates/s at
74% (before 0–1.27) and 3.83–3.97/s at 124.1% (before 1.31–1.95). The 74%
picture medians were 17.9 and 22.9 ms slower with scopes visible on the
candidate takes. Both are within the run's 30 ms absolute comparison threshold,
but are worth surfacing because work was traded between picture and scope
and the candidate overlapped CPU tests. All six gestures reached exact
settle, with memory peaks of 2.970 GB app and 1.090 GiB GPU. See the
[performance table](../performance-table.md#december-4-2026--steve-test-scope-and-display-window-follow-up-macbook-neo).

The separate Denoise-off 74% replay reached an exact viewport after zoom,
pan and Exposure. It used four successful display-window responses on the
5896-pixel lattice, and zero whole-source requests or 507s. The native
peak analysis still made its own bounded requests. This uses curated
DSC05622, not Steve's DSC01286. All nine focused Peak Fit cells and the
exact scope test passed. The latter compared 16 separate maps with the
single batched map and got the same peak.

Node passed 1,821 cases (one skip), plus a focused rerun of the changed
checks. Python passed 5,388 cases with 126 skips and its existing
non-failing unexpected pass. The suite includes Proof/Export identity
and ceiling checks. All 24 old/new HDR and authored-SDR Clarity fields
were byte-identical across radius, crop and roll. No delivery or Clean
Grain processing rule changed. The separate frozen Canon/Sony marked-site
gate was not repeated in this follow-up.

### Live Scope follow-up — proposed acceptance

On the MacBook Neo at Fit, 74%, and 124.1%, replay Exposure and Halation on
the authored DSC05622.ARW heavy stack. For each visible scope mode, aim for
at least 10 updates/s or 80% of the shown picture rate, whichever is lower.
Set a 150 ms maximum lag behind the picture and 300 ms from slider release
to the matching exact settled scope. Allow at most a 10% picture-rate loss
against the same gestures with scopes collapsed. Keep the 4.0 GB app and
2 GiB GPU ceilings and all exact-scope assertions unchanged. These bounds
allow a couple of missed pictures while keeping the instruments useful
during the gesture and the final measurement reliable.

The instrumented `7bac5f27` replay publishes no live Histogram at any
zoom. Its scheduler wakes for scopes up to every 100 ms, but zoomed
whole-picture scope work has a separate 200 ms minimum between starts.
At Fit, reading the finished picture for Waveform takes about 5–6 ms on
the GPU queue and 4 ms to unpack. Binning takes 30 ms and drawing another
8–9 ms. At zoom, borrowing a resident whole-picture source and submitting
its compact grade takes about 1–2 ms. The map callback then takes 18–34 ms,
including time behind the next picture. Waveform bins and draw take another
30–35 and 9–11 ms. Vectorscope bins and draw together take about 6–8 ms.
No backend scope IPC is used by these live takes. The inexpensive first
change is to size the live read and waveform grid for motion and remove
the two cadence restrictions, while keeping the whole-picture source.
Neither adding new GPU binning nor changing to viewport-only scopes would
remove the explicit pacing or fix the measured settled peak wait.

Review candidate `5637ca9f` uses that smaller interactive sample, enables
Histogram, and lets the scheduler use one adaptive interval instead of
combining the 100 and 200 ms throttles. It still submits at most one live
scope in a gap between pictures, does not follow a zoom into viewport-only
pixels, and leaves release work unchanged. GPU map waits on the candidate
were still about 6 ms at Fit and 18–37 ms at zoom, with the latter including
the next picture in the queue. Waveform binning fell to 10–13 ms and the
draw to 4–5 ms. Moving those remaining bins to the GPU would not halve
the whole wait. The zoomed waveform's first feedback
moved from 185–243 ms to 90–106 ms. See the [matched comparison](../performance-table.md#december-4-2026--live-scope-action-to-paint-follow-up-macbook-neo)
for all three zooms and modes.

**Review only.** The proposed lag bound held for matching picture/scope
generations. There were only six cadence passes out of 18 open cells, and
some open scopes still cost more than 10% of picture rate against the
collapsed dock, especially Fit Waveform. At 124.1% the collapsed dock itself
ran at 9–10 pictures/s in the baseline and 16–17/s in the candidate take,
despite skipping live scopes in both. Compare picture cost against the
same take, and don't infer a picture speedup from the before/after rates.
All 18 final scope graphs had the
same fingerprints as before. Release still took 548–1,223 ms. Ranking
native peak candidates took 15–31 ms, while ranking plus native patch work
took 390–585 ms, including source retrieval, patch renders and the one
final map. Keep that measurement intact for now. Further work should
separate the repeated native patch preparation from its renders and take
the remaining live waveform bin/paint work off the picture's main thread
before paying for another GPU path.

### Settled scope: graph before peak estimate (Dec 5, `9c25759e`)

Release time was the settled graph read (about 66 ms) followed in series by
the bounded native peak estimate: 16 ranked 128 px patches, each a
full-stack `renderTiledTo` with halo, 390–585 ms in total. The graph does
not depend on the peak. The settled request now presents the graph at once
(badge Updating, peak labelled preview, no delivery evidence), then applies
the estimate to the same bins and presents again. A cached estimate for the
same recipe skips the provisional step. Release to graph fell from
548–1,223 ms to 50–542 ms (17/18 ≤ 300 ms). Release to peak estimate was
405–888 ms. All graph fingerprints matched; Exact Scope (16 patches, 109 ms on
its pattern, 16 → 1 maps, disclosure labels) and the Peak Fit speed matrix
(8 exposure cells, all exact) passed; Node 1824 pass/1 skip; Python 5337
pass/126 skip. **Look change for Steve:** the peak number updates once more
about 0.3–0.6 s after the graph. Next: batch the 16 patch preparations and
renders into one pass to bring the estimate itself near 300 ms.


### Settled scope: parallel peak patches (Dec 5, `ada2eb06`, `c881f8d7`)

Idle profile: the 10–16 peak patches cost 170–220 ms, of which region
fetches were 100–125 ms in series and renders ~50–60 ms. Patch regions are
now fetched side by side with one shared probe, and the peak estimate
starts beside the graph read. Scope statistics no longer sort every sample
(identical payloads; about 40% less waveform binning). Release to peak
estimate fell from 374–617 ms to 286–428 ms (17/18 cells ≤ 300 ms of the
graph). The slow 74% Exposure waveform graph (529 ms) is the exact picture
arriving late (picture settle 1,037 ms vs ~750 ms elsewhere), not scope
work. Settled waveform work: ~55–78 ms read, 77–88 ms binning, 21–24 ms
draw. All graph fingerprints matched; memory 3.20 GB / 1.09 GiB. Exact
Scope, GPU scope parity, Node 1834 pass and Python 5339 pass (coordinator
run). Fit Waveform/vectorscope picture cost (16–23% vs collapsed) was not
re-measured cleanly (noisy); still open.

### Full matrix re-run after the Dec 4→5 night (Dec 5, `79afa9b1`)

MacBook Neo, DSC05622 heavy stack (Clean Grain, HSL, Detail, Local, Portra
Film), scopes collapsed, `grade-realtime-matrix.js` full run, compared with
the Dec 3 receipt (now only in Git history at `ba173d77`; it is no longer
baseline-eligible after audit fix `fd582c1e`, so the run used no
`--baseline`). The export-speed thread was profiling in parallel
under the same lock, so expect some noise. Output:
`codebase/output/review-realtime-matrix-dec5/`. All 90 cells exact, no
failures, peak 3.81 GB (limit 4.0).

- Fit, every non-Denoise slider: 8–12 fps → 20–30 fps; settle 375–546 ms →
  240–365 ms.
- 74%: 2.5–2.9 fps → 15–30 fps; settle 1.06–1.40 s → 0.70–0.91 s.
- 100%: 3.1–3.8 fps → 15–36 fps; 124.1%: 2.9–6 fps → 20–38 fps.
- Slowest live sliders now: Exposure, Shadows, HSL Saturation/Feather and
  Local fan at 74–100% (15–16 fps).
- Worst single frames are mostly ≤ 300–370 ms. The cold Bloom guide at Fit
  showed no frame during the 1.48 s drag. The first frame came 0.39 s
  after release.
- **Regressed / still slow (Clean Grain only, accepted "Denoise can be
  slower"):** Amount has no live frames at any zoom (settle 4.4–5.1 s);
  Size settle at Fit 4.8 → 10.4 s, Size-small at Fit 3.4 → 7.6 s and at 100%
  1.8 → 5.3 s; cold enable at Fit 4.3 → 5.2 s. Splotches improved
  (74%: 2.7 → 0.83 s settle). Next speed target: Clean Grain Size/Amount
  settle.

### Scopes after integration (Dec 5, `8a2c3056`)

The isolated MacBook Neo replay kept scopes near 10–12 updates/s, with
18–29 fps pictures and graphs in 42–237 ms after release. This verifies
the graph-first path without claiming that the peak estimate meets the
same deadline. Three Halation takes exceeded the proposed 10% picture
cost, while all 24 cases settled exactly. Try Halation with the Waveform
open at Fit and around 74% before pursuing the remaining cost. More GPU
or worker code is not justified by this single take. See the
[performance table](../performance-table.md#december-5-2026--integrated-grade-scopes-macbook-neo).

### Heavy matrix after shared Denoise integration (Dec 5, `53828da5`)

All 90 cells on the MacBook Neo again reached the exact picture. The
ordinary live controls ran at 14–36 fps across the four zooms (apart from
the cold Fit Bloom guide). Fit and 74% Clean Grain Amount settled about
1.5–1.8 s later than the earlier run, with no live frames. Its solve spans
overlap HSL preparation, so adding them would double-count time. Size still
cost up to 10.4 s. Try the Amount control at Fit before investigating the
extra wait. No change to the targets or Denoise look.
[Matrix measurements](../performance-table.md#december-5-2026--integrated-heavy-grade-matrix-macbook-neo).

### Windows Halation / Waveform spot check (Dec 5, `9f084128`)

Same heavy Grade recipe, at the PC's 2560 × 1440 window under the
shared lock. Fit drew 28.44 shown pictures/s with Waveform open and 31.86
closed. At 74% it drew 25.27 open and 25.90 closed. Matching graph updates
were 12.28/s and 11.43/s. Release to exact was 257 ms and 745 ms with
Waveform open, and the graph settled in 106 ms and 167 ms respectively.
The late 74% exact frame was on the GPU viewport route in both dock
states. Fit was just outside the 10% scope-cost goal in a single take,
but still met the live picture and graph goals. No scope change based on
this one take. [Windows evidence](../performance-table.md#december-5-2026--focused-grade-checks-windows-pc).

### December 5: Windows Phase 6 module baseline

2560×1440, Ryzen 5 7600, RTX 4070 Ti, db495b73 application code.
Film added 11.2/10.5 ms to the first Exposure frame at Fit on typical/large
RAWs, and 0/1.8 ms to settle. At 100%, large Film Grain Amount first
drew at 98.6 ms and fed back a current frame at 301.6 ms (high noise).
Do not convert these single-frame waits to fps or compare them directly
to the November 29 stacked-grade replay. No optimization was attempted.
[PC baseline and open measurement gaps](../audits/2026-12-05-pc-phase6/summary.md)


### December 6: Library catch-up without competing with a held Grade drag (Windows PC)

Locked Electron, Ryzen 5 7600 / RTX 4070 Ti, 2560 × 1440, 6.0 GB,
same HEIC, Film Grain + Halation + false colour and 30-second Exposure
gesture. Baseline `c6f81419` and candidate each presented 200 frames
during 204 moves. First input to visible feedback was 11.3 → 11.2 ms,
and p95 between visible frames 151.5 → 155.5 ms (+2.6%, within 5%
measurement noise). Baseline admitted a cold Library picture before a held
pointer was released. With the held gesture and queued Grade renders included
in the existing ticket, cold work waited and completed 2.77 s after release.
This checks for interference, not progress toward 20–30 fps on this scene.

### December 5: Exact downstream Local Detail budget (Windows PC)

The repeat, final-Local Amount drag, and Global cache reuse passed. All six
presented Direct/Tiled comparisons matched byte for byte at tile sizes 256
and 512, including the maximum radii and Denoise. The radius-change trace
was 20.2 ms for the instrumented render, not a device-only Detail timing.
All six Global bands hit. Two changed Local candidate stacks across six
tiles rebuilt 12 bands, at five physical analysis passes each (60 vs 24).
These are dependencies, not duplicate submissions. The driver now drains
the two Grade request lanes before its test captures. The pass gate is
still red and has not changed.

Two routes remain to prototype. A three-tile batch could group the same
five passes for each of two Local stacks into 20 actual render passes.
Use separate same-size attachments so the current sampler sees the same
dimensions, and test exact positions, old/new packed bytes and device time.
For a 706 x 624 upper-bound working tile, two extra sets of just the
candidate, Sharpen scratch/packed and compact textures are about 24 MB
before upstream graph scratch. This groups work but does not cut the math.
The lower-residency alternative fuses pooling with horizontal Texture,
then pairs separable Texture and Sharpen work and leaves the existing
hardware sampling for composite. Budget two analysis passes per Local
tile (24); preserve both half-float rounding points and clamp semantics.
The cost and exactness of either route are unmeasured. No shader change
was adopted and no pass was relabelled.

### December 6: Clean Grain CPU window arithmetic (Windows PC)

The fixed-order candidate passed the four window/strip assertions, but the
paired CPU export test found that the current lossy AVIF gain map amplified
its input rounding above the approved visibility limit. No candidate was
adopted. Keep the current CPU tile arithmetic and measure the cost of an
exact window over the same owner layout before considering it for Grade.
No drag speed was measured or improved in this replay.
[Stage details and next route](../audits/2026-12-05-pc-phase6-triage.md#december-6-clean-grain-exactness-route-after-the-avif-replay)

### December 6: Grade foreground lifecycle recheck (Windows PC)

Same 2560 × 1440 drag and 6.0 GB app limit. The retained tile stayed
visible, all 39 stale overlays yielded, and cold catch-up took 2.89 s
after release. The 16.5 ms first frame and 175.8 ms p95 interval were
sampled while another CPU encoder was active. Do not infer a Grade drag
speed change from that take. The fix keeps the final release working
during window teardown and changes no draw path or budget.

The separate Clean Grain owner-layout crop replay did not meet exact float
parity, and a one-owner cache repeated work across the owner boundaries.
No Grade route or drag timing changed. Isolate repeat rounding in the
current CPU operators before trying this as an interactivity improvement.

### December 6: Tiled Detail fusion checks (Windows PC)

Actual radius replay is still 60 passes against 24 with exact pictures
and a 23.2 ms instrumented render. The isolated three-stage exact compact
fusion was over 7× slower on-device (0.0683–0.0710 vs 0.00956 ms per tile).
The cheaper-looking direct interpolation of compact values changed pixels
vs the hardware sampler. Keep current math and scratch. The unbuilt
20-pass grouping would add about 24 MB scratch but is not a measured
speed gain. [Qualification](../audits/2026-12-05-pc-phase6-triage.md#december-6-tiled-detail-fusion-trial).

### December 6: Large Fit Micro Grain CPU replay (Windows PC)

Cold Fit waited 38.48 s to the current picture, and Fit Amount took
32.90 s after release. Both ran CPU with Lensfun, not a GPU safety
fallback. Native work was 29.29 s of cold time. Twelve workers shortened
native work offline but exceeded the existing CPU working class, and
repeat core hashes were not all stable. Keep the shipping route and
its exactness requirements. [Stage and memory evidence](../audits/2026-12-05-pc-phase6-triage.md#december-6-large-fit-micro-grain-and-cpu-scaling).

### December 6: CPU Grain repeat drift isolated (Windows PC)

A fixed destination address stopped repeat drift in the Windows CPU
magnitude calculation. It did not fix alternate Clean Grain tile
rounding. The Micro Grain cold delay remains in native reconstruction;
the existing scratch estimate admits only three 160 MB tile workspaces.
No renderer, worker limit or drag path changed. Do not infer a drag
speed gain from a repeatability probe.
[Exactness replay](../audits/2026-12-05-pc-phase6-triage.md#december-6-cpu-grain-repeat-drift).

### December 7: Fine Grain and Lensfun at 78% (MacBook Neo)

The CPU rebuilt the full image on slider release (30.9 s reconstruction,
0.8 s Lensfun, 36.0 s to the picture). The first GPU Lensfun trial still
rebuilt the full zoom level. Keeping the Lensfun remap on the native grid
and reducing only the visible area got the 50% → 60% Luminance release to
4.06 s and Lensfun Auto to 12.36 s, at the requested 6,215 px processing
size. Peak app memory was 3.20 GB. This is release timing, not evidence of
20–30 fps or a separate timing for the GPU remap. Fit still reconstructs
the whole picture in strips. [Locked replay](../performance-table.md#december-7-2026--fine-grain-with-lens-correction-and-step-13-cost-macbook-neo)

### December 7 — High-ISO Step 15a is a prepared source, not drag work

The Step 13 baseline, from `ca03d4d9`, ran on the Neo in locked 1408 × 794
Electron. One warm native viewport took 684–707 ms for upload through both
gates. NLM used 466–487 ms and speck repair 74–78 ms. The full/gentle gates
reused the prepared picture and Y guide, taking 5.1–5.2 / 4.1–4.8 ms over
the eight viewport tiles. Whole-frame work took 23.48/29.27 s before Grade.
No Grade drag or Fit presentation was tested. Keep NLM and the late repairs
outside the live Grade graph, reuse the same tiles across view changes,
and measure 15b with a graded photo before claiming responsiveness.
[Stage receipts](../performance-table.md#december-7-2026--high-iso-step-15a-webgpu-baseline-macbook-neo)


## December 8 — Fine Grain Step 19

Lens-off Fit → 78% now takes 6.94 s instead of 14.59–16.80 s on the
MacBook Neo. It skips unused Bayer bands (66 → 18) without moving the
original reconstruction grid. Starting at new viewport edges and doubling
Fit band width both changed finished bytes. Two overlapping CPU band
requests made Fit slower. None of those trials shipped. The lens-on
Luminance release still took 5.16 s, including 4.34 s in the bounded
native reconstruction and reduction. A luminance change affects Bayer
codes and therefore AHD, not just the late filter. First investigate
reducing repeated CPU coefficient work within the existing memory share.
[Measured waits](../performance-table.md#december-8-2026--fine-grain-zoom-waits-macbook-neo)

## December 8 — Fine Grain Step 21

The 42 MP Sony's lens-on Luminance edit at 78% settled in 2.82–2.83 s
on the Neo, down from 4.92–5.83 s. Grade reconstructs nine contributing
Bayer bands on the padded view's original grid, down from 18. An isolated
input on each of three held sliders produced an interactive preview in
321–358 ms. The exact redraw still needs to rebuild the rounded Bayer
samples, run AHD and filter the visible area. Extra retained guides were dropped after a memory-pressure
fallback. The next exact speed work is in Bayer preparation and native
reconstruction. [Locked measurements](../performance-table.md#december-8-2026--fine-grain-fit-and-lens-on-controls-macbook-neo)

## December 8 — High ISO Step 22 with Global HSL

On the 42 MP Sony at Fit on the MacBook Neo, feathered Global HSL caused
two High ISO reductions of about 8 s each on every held slider update.
Keeping the exact compact guide alongside the Fit picture reduced held
Luminance steps from 16.53–16.60 s to 30–96 ms. The released value settled
with the current highlights in 57 ms. Bloom can share the compact guide
at the same size. Initial HSL activation still builds that guide once.
[Measured waits](../performance-table.md#december-8-2026--high-iso-step-22-review-macbook-neo)

## December 8 — High ISO Step 26b

Step 25 source preparation plus Step 26 GPU batching brought cold Fit to
20.13/23.71 s on the 42/50 MP Sonys in one MacBook Neo replay. Fit slider
steps peaked at 59 ms on both and native steps at 90/84 ms. The 100% pan
took 1.47/1.67 s, 0.10/0.22 s longer than in the separate Step 25 run.
Both Lensfun recipes kept exact Fit terms and slider results. The next
check for the pan observation is a by-eye run on the Neo.
[Grade replay](../performance-table.md#december-8-2026--high-iso-step-26b-fit-batching-with-step-25-macbook-neo)

## December 8 — High ISO Step 29

The Bayer and edge repairs run during preparation and the existing planes
still carry both Luminance endpoints. On the MacBook Neo, DSC05622 and
DSC00786 held Luminance/Color steps took 16–82 ms at Fit and 53–84 ms
after the first 100% move. The first 100% move still took 447/499 ms.
[Grade replay](../performance-table.md#december-8-2026--high-iso-specks-and-edges-macbook-neo)

## December 8 — High ISO Step 30

On the MacBook Neo with Lensfun Auto, holding High ISO Luminance at 100%
now reuses all 15 Grade tiles' remap terms. Median held frames on DSC05622
and DSC00786 fell from 471/427 to 44/43 ms. The worst held frames were
55/60 ms, and the queue fences observed per frame fell from 103/121 to
1/3. The first 100% slider move was 88/523 ms. The slower DSC00786 move
hit all 15 remaps, so a different part of Grade still holds that frame up.
The full-size per-tile remap cache was dropped after it crowded out Bayer
cores and made Fit → 100% take up to 9.4 s. The clipped cache with shared
preparation scratch keeps the original allowance and first 100% now takes
1.93/2.83 s. Final native frame hashes match.
[Paired timings](../performance-table.md#december-8-2026--high-iso-step-30-grade-speed-macbook-neo)

## December 8 — High ISO Step 31 zoom coverage

On the MacBook Neo, the resident High ISO Fit picture covered the zoom
while the visible region rendered. A Luminance edit at native zoom caused
one 32 ms hold while the viewer redrew Fit from resident terms. A cold
zoom with no usable Fit kept the last covered view and prepared the
requested region. The warm replay's largest frame gap was 18.7 ms, while
sharp detail at 49.6% and 41.5% took 7.79 and 10.87 s. The next speed work
is the visible-region reduction at intermediate zooms.
[Locked replay](../performance-table.md#december-8-2026--high-iso-step-31-zoom-coverage-macbook-neo)

## December 8 — High ISO Step 32 middle zoom

Fit co-reduces a budgeted middle level from the same native cores. On
DSC00786 with Lensfun Auto, the three measured middle stops were sharp
154–167 ms after the final wheel step, with no extra Bayer or Lensfun
work. The 94.5% exact viewport still took about 568 ms after the last
step, including 146 ms to prepare its visible terms. The replay took
no new native-route slider timings. The first native move and its
background scope wait remain separate work toward 20–30 fps.
[Locked replay](../performance-table.md#december-8-2026--high-iso-step-32-middle-zoom-macbook-neo)

## December 8 — Grade slider priority, Step 33

The prior 523 ms High ISO first move on DSC00786 had 15 cache hits. The
candidate removes peak-patch and Fit-transfer work from the visible edit's
critical path except for a GPU stage or bounded copy already submitted.
Intermediate blends keep their existing prepared inputs without allocating
a new retained set of finished tiles. Resident pictures skip a needless
census. In the paired replay the long pause followed the second Auto RAW.
DSC05622's old Fit upload was still holding the source queue at +429 ms.
The first remap cache hit started then, so this was not a tile rebuild.
An instrumented run also found foreground GPU budget requests queued
behind peak uploads and activity reports. One patch of lookahead and
one periodic report in flight keep those background requests bounded.
DSC05622's first / held Auto times went 471 / 42 → 42 / 32 ms. On DSC00786
Auto, the immediate first move went 74 → 54 ms with a 42 ms held median
on both sides. After idle it went 75 → 41 ms. On the reversed photo order
DSC00786 went 456 / 42 → 43 / 39 ms. Already-submitted scope fences can
still delay a Clean Grain picture. Fine Grain still spends much of each
draw on native reconstruction and GPU readback.
[Step 33 evidence](../performance-table.md#december-8-2026--grade-slider-priority-step-33-macbook-neo)

## December 8 — Guarded High ISO fringes, Step 35b

The approved fringe change adds no work to a held slider blend. In the
MacBook Neo replay at 100% with Lensfun Auto, the DSC00786 first-move
renderer still began at +3.7 ms and the first native remap was a cache
hit at +13 ms. Submission was +55 ms rather than Step 33's +30 ms.
DSC05622's foreground GPU completion wait was 32 ms rather than 18 ms.
The first pictures took 76 / 75 ms instead of 54 / 42 ms. The Bayer source
queue and Fit save were not the bottleneck. The wheel never exposed an
uncovered area, but three zoom gestures had longer frame gaps. The
single replay did not meet the 5% comparison. Try the gestures in Grade
before running another timing comparison or changing the renderer.
[Step 35b measurements](../performance-table.md#december-8-2026--guarded-high-iso-fringe-replay-step-35b-macbook-neo)

## December 9 — High ISO halo pilots, Step 36 experiment

Both bilateral variants add work only to Bayer guide preparation. Keep
the sensor identity stable when the dev pilot changes, or ordinary
edits unnecessarily retire the Bayer source. With that fixed, the
first changed Color picture took 24–29 ms on the MacBook Neo at Fit
across Current and both pilots. Neither the held step nor its release
called tile preparation. The blend and all existing budgets are
unchanged. Steve has not approved either variant.
[Cold Fit and guide prep](../performance-table.md#december-9-2026--high-iso-halo-pilots-step-36-macbook-neo)

## December 9 — Landed High ISO halo cleanup, Step 36b

Fix 1 is the default. The saved **Stronger light-halo cleanup** checkbox
selects Fix 2. It keeps the Bayer upload and mounted picture, discards
the old recipe's planes, and keys any on-disk Fit by the chosen recipe.
Neither first Color step rebuilt a tile. In the MacBook Neo replay,
first Color at Fit was 35 / 32 ms on the logo and spotlight (Step 36
Fix 1 was 29 / 24 ms). Full wheel waits were within 5%, but some stops
took longer to settle after the last step. No zoom sample lost coverage.
Have Steve try the first move and zoom before another timing run.
[Step 36b measurements](../performance-table.md#december-9-2026--landed-high-iso-halo-cleanup-step-36b-macbook-neo)

## December 9 — Fine Grain covered zoom, Step 37

Fine Grain's native proxy was already ready 4 ms into Steve's 11.70 s
DSC05622 release. The 1,024 px feathered HSL guide took another 10.89 s
on that edit, followed by 0.80 s for the native Grade picture. Fine Grain
changes samples before demosaic, unlike a mix of High ISO's prepared
terms or Clean Grain's reusable colour/Evenness endpoints. The compact
guide and the visible projection still need their new input.

The landed preview keeps a covering picture and avoids a separate Fit
rebuild on the exact magnified foreground route. This helps zoom after
a slider release, not the speed of that release. Waiting until Fit is
actually requested moves the cost to that return. A test reconstructing a
smaller middle level concurrently with Fit got repeated warm zooms under
0.32 s, but the natural-exposure colour comparison exceeded the p99.9
limit, so it was dropped. Leave the processing lattice in place. Next,
look for exact shared work between scene-wide guide preparation and the
visible Bayer/AHD work, and measure provisional feedback separately from
exact settling. The 20–30 fps goal remains open.
[Step 37 measurements](../performance-table.md#december-9-2026--fine-grain-covered-zoom-step-37-macbook-neo)

## December 9 — Clean Grain guarded-fringe baseline

On the MacBook Neo at 100% on the 42 MP Sony, a two-second Color Splotches
drag at 30 distinct inputs/s measured 26.5 fps current versus 24.0 fps
guarded. Both rendered exact GPU frames and reused the Amount release's
grain fit. The 65–66 ms median release wait and roughly 4 ms difference
per live picture do not clear the ledger's noise rule. A separate 60 Hz
synthetic replay recorded no live notices for either variant, without
rebuilding calibration. The cg-1b replay below found that the old counter
missed live pictures.
[Paired timings and stage costs](../performance-table.md#december-9-2026--clean-grain-guarded-fringe-pairing-macbook-neo)

## December 9 — Clean Grain 60 Hz slider investigation (cg-1b)

On the MacBook Neo, replay the original 2-second input stream and trusted
mouse drags at 30 and 60 Hz on DSC00264 at 100%. Count distinct GPU frames
presented during the hold and record delivered input cadence and exact
release. Any repeatable zero-frame hold is a failure. Use the ledger's
existing 15% / 30 ms noise rule for nonzero cadence comparisons and allow
two 60 Hz refresh intervals (33 ms) for release-to-paint sampling jitter.
No released pixel changes are intended.

The stock app received all 120 Splotches inputs in two seconds and accepted
52 GPU pictures during the hold. The old notice counter saw none because
the next draw had started by the time the preceding draw's animation-frame
callback ran. Four independent compositor crops showed distinct pixels
before release. The harness now samples the GPU picture that is actually
accepted at animation-frame time. It counts neither a queued draw nor a
picture that was already replaced before the refresh.

The faster trusted replay found a separate native Amount stall: all 61
inputs arrived at 29.8 Hz, but the first draw waited on the source for the
whole two-second hold without encoding any Denoise tiles. It was superseded
on release, when the exact new fit took a further 3.46 s to reach the
screen. Color Noise can also wait on a first source fetch. Routing these
edits through the bounded Clean Grain queue, like Splotches, did not remove
the source wait and was reverted. The next work is to measure and reuse the
native raw region before the first weight-changing edit under the existing
memory limits, then measure the remaining visible reconstruction. No
Grade code or Denoise recipe changed in this measurement fix.
The corrected stock Splotches replay measured roughly 43 ms per accepted
refresh at 30 and 60 Hz input. It changes only the measurement, so there are
no new per-module costs. [MacBook Neo replay](../performance-table.md#december-9-2026--clean-grain-30-and-60-hz-slider-replay-macbook-neo)

## December 9 — Clean Grain A+B+F trial

The locked DSC00264 MacBook Neo replay measured 28.5 fps current, 28.0 fps
with A+B+F and 28.5 fps with A+B+F+G (about 35, 36 and 35 ms per accepted
refresh). A, B and F operate during preparation, with no added passes,
textures or work in the live Splotches blend. All nine held drags reused
the grain fit and finished exactly on the GPU. There was no meaningful
drag slowdown in this replay. No separate GPU stage timings were taken.
Next, judge the crops before spending more on preparation or slider work.
[Paired timings](../performance-table.md#december-9-2026--clean-grain-abf-grade-trial-macbook-neo)

## December 10 — Clean Grain edges-only trial

The matched DSC00264 MacBook Neo replay drew 28.5 fps current, 29.0 fps
with A and 28.5 fps with guarded fringe G (about 35, 34 and 35 ms per
accepted refresh). All nine Splotches holds reused the fit and settled on
the GPU. No extra slider work or separate per-stage timing was added.
G visibly reduces some bright fringes, with a neon colour trade-off.
Next, review those two spots before changing the default. The existing native
Amount drag wait remains separate.
[Paired Neo timings](../performance-table.md#december-10-2026--clean-grain-edges-only-macbook-neo)

## December 10 — Clean Grain Broad Mottle

On the matched DSC00264 MacBook Neo replay, current and Broad Mottle
painted at 29.4 and 30.0 fps (about 34 and 33 ms per accepted refresh).
Both blend the same two prepared Splotches endpoints, with no additional
filtering during drag. All six measured holds reused the fit and settled
on the GPU. The first 100% picture needs 127 ms more (619 → 746 ms) for
the wider colour endpoint preparation. Cold Fit and Amount release
medians were within timing noise. No per-stage speed gain was claimed.
Next, judge the shadow cleanup and colour retention in the Grade review
before changing any default.
[Paired Neo timings](../performance-table.md#december-10-2026--clean-grain-broad-mottle-macbook-neo)

## December 10 — Clean Grain stronger mottle

Paired Sony DSC00264 replays on the MacBook Neo accepted current/AW/CN
Splotches updates at median 29.5/27.5/30.0 fps (about 34/36/33 ms per
accepted refresh). Each held drag kept the fitted grain and blended
prepared Splotches inputs. Neither candidate adds a filter to the slider
pass. Exact release stayed at 49/48/47 ms. AW's slowest hold painted 25 fps,
but the medians stayed inside the timing-noise screen.

Preparation is the cost. The first 100% frame took 534/1,312/899 ms.
On a separate GPU trace, wider tile overlap added about 2.33/1.38 s to
AW/CN's existing Fit reconstruction stages. The new stages took another
1.47/0.65 s, including 0.25 s for CN's patch matching. Fit already uses
1024×768 cores. A shared quarter/eighth colour guide is the next speed
route to try if Steve chooses either look.
[Paired Neo timings](../performance-table.md#december-10-2026--clean-grain-stronger-mottle-macbook-neo)


## December 10 — CN Grade speed recheck

CN still blends the prepared endpoints. On DSC00264 the held Splotches
median was 29.5 fps on `92538414` and 28.5 fps on the speed candidate
(33.9 / 35.1 ms per accepted frame, inside the timing screen). All holds
reused the calibrated fit and settled on GPU. The shader changes only
prepare the endpoint. They add no filter or transfer to the live blend.

The short halo and shared match reads reduce redundant preparation.
Fusing the separable B3 axes cost 316 ms more GPU work on this Fit trace.
Larger 1216×960 Fit cores saved 445 ms of GPU reconstruction but did not
shorten the observed wait, and required 85 MiB more scratch, so neither was
kept. Fit already reuses the grain calibration at 100%, but not the
native endpoint tiles. A scene-wide colour guide would have to assemble
the already reconstructed stock endpoint across the streamed Fit
rectangles. No persistent guide or new cross-zoom cache was built.
[Paired timings and profile](../performance-table.md#cn-grade-speed-recheck)

## December 10–11 — Overnight Grade speed round (MacBook Neo)

Product `5d704454`, locked 1408 × 794 Electron, two 42 MP Sony photos,
Lensfun Auto for High ISO. The new diagnostic counts changed pictures at
refresh, including mounted drafts, and keeps the exact on-screen time
separate from the wait for background work.

High ISO at Fit settles quickly (12–64 ms for the four Denoise sliders),
but publishes only 4.7–14.8 changed pictures/s across the two photos.
At 100% the same changes give no live picture and need 579–1,101 ms after
release. Each observed native interactive pass resolves 20/20 visible
Denoise tiles and costs hundreds of milliseconds. Exposure and Clarity
hit those cached tiles and settle in 7–47 ms. Exposure reaches 22–30
pictures/s at Fit and 25–27 at 100%, while Clarity takes 9–11 and 18–19
pictures/s. Existing Fit Exposure and Clarity edits were kept for the
native Denoise passes.

The largest visible delay is a first halo toggle or a return to a
nonresident recipe, 22–24 s, mostly the native Bayer search and later
development. Try the native High ISO sliders in Grade, then target how
often the visible mixes must be rebuilt before proposing a different GPU
route. Do not add those slider costs to the cold Bayer preparation.
[Evidence and timings](../performance-table.md#december-1011-2026--high-iso-grade-speed-round-macbook-neo).

The same-code heavy Clean Grain recheck reached 90/90 exact pictures.
Median held-picture cadence Fit/74%/100%/124.1% was
20.2/15.3/19.4/20.2 fps, using the matrix's historical median-interval
calculation. The earlier 124.1% cadence drop did not repeat. Amount
still produces no live picture at any zoom, and the 74–124% Color
Splotches drags produce only 1–3 pictures in 1.5 s.

The repeated Clean Grain regression was Splotch Size above Fit, especially
Small → Large at 100% (1.02 → 6.90 s) and 124.1% (0.39 → 5.80 s), visibly
exact. Each recheck spent several seconds preparing the Fit Denoise
source even though Grade was zoomed in. The first Fit size timeout,
slow cold enable and slow cold Bloom did not recur. For the confirmed
Size wait, check why the Fit prepare is on the visible path before
adding a new renderer route. [Same-Mac comparison](../performance-table.md#december-1011-2026--heavy-clean-grain-matrix-recheck-macbook-neo).

## December 11 — Deep Clean delivery speed follow-up

Delivery only. Grade cadence was not changed or remeasured. The Neo's
native ORF forced-CPU Export fell from 266–274 to 194 s by removing
duplicate Bayer searches across tile borders and running four cells at
once on ARM64. Independent Proof took 178 s, with the same bytes as
Export. The Bayer search still used 87.5 s and the remaining RAW and scene
work used 92.5 s. The native Lensfun sampler matched the old float32
output in a focused check. Full-size Sony and reduced ORF CPU timings
remain open. Native Grade terms are device-private, so this work did not
pretend that a cached reduced Fit guide could replace the native picture.
Native GPU handoff now sends exact RGB only and avoids a second renderer
copy. The controlled Sony rerun on the MacBook Neo, with DevTools
network recording off and normal OS pressure, measured 37.42–37.69 s
from request to JPEG on `ce42f493` and 35.81–37.03 s on `dab48a93`.
The roughly 3% whole-wait reduction is inside the 5% timing band. The
handoff went from 3.39–3.55 to 2.29–2.49 s and the worker from 26.48–26.61
to 25.14–25.40 s. The previous 32-second wait after publication was
Playwright draining debugger copies of GPU pixel messages, not an app
delay. The driver now reports those waits separately. Export and the
previously published Proof kept the old bytes. The next largest delivery
cost is still the roughly 22-second native scene, not file publication
or the response. No change to Grade's drag path.
[Measurements and finished-pixel checks](../performance-table.md#december-11-2026--deep-clean-delivery-speed-follow-up)

## December 11 — Fixed-scale Clarity feasibility (CPU lab)

No renderer changes or GPU timing. A quarter-grid, range-guarded octave
field is the preferred bake-once design (42 MP estimate: 25–60 ms cold
analysis, 2–7 ms incremental cached viewport blend, 10.5 MB retained).
It nearly doubles low-contrast 40–64 px detail, without negative inversion
in the synthetic sweep. It kept the real rock/sky rim quiet, but the guard
suppressed much of the busy stone and the Fit effect was too subtle. Tune
the boundary guard before a locked GPU trial. The sampled local Laplacian
costs more to bake and showed slight −100 inversion of one low-contrast
pattern. [Lab notes, settings and assumptions](../../../codebase/output/detail-target/NOTES.md).

## December 11 — Detail endpoint review, round 2 (CPU lab)

No app change or GPU timing. On the 42 MP MacBook Neo model, stronger
Clarity now bakes two signed quarter-grid fields (35–85 ms cold, 15.75 MB
retained with guide). Texture peaks near 8 px on the reference sweep and
uses one native field (55–145 ms cold, 84 MB whole or about 8 MB for a
4 MP view before tile overlap). Both still make Amount a cheap gain blend.
Estimate 2–8 ms incremental for a fused, warmed 3–5 MP view, not a
measured drag. Both cold maps may exceed 200 ms together. Validate staged
prep and the live Fit path on the minimum Mac if Steve chooses this look.
[Review and estimates](../../../codebase/output/detail-target/round2/NOTES.md).

## December 11 — Unguarded Detail review, round 3 (CPU lab)

No renderer change or GPU timing. Clarity removes range weights, the boundary
gate and native luminance guidance. The same quarter-grid band serves both
signs with one bilinear lookup (42 MP Neo estimate: 20–50 ms cold, 5.25 MB
retained). Positive Texture keeps its native band but removes the guards
(35–90 ms cold, 84 MB whole-frame or about 8 MB per 4 MP view before overlap).
Negative Texture restores the prior half-grid result. The warm fused
3–5 MP viewport estimate is 2–7 ms incremental, not a measured drag. The
roomier response is obvious on eyes and stone, with visible edge halos.
Let Steve choose which amount looks useful before a locked Neo drag/Fit
comparison. [Round 3 review](../../../codebase/output/detail-target/round3/NOTES.md).


## December 11 — Clean Grain Size and settled analysis (MacBook Neo)

Settled analysis could evict the packed Clean Grain input needed to
rebuild the whole-picture HSL Feather map. The old work took several
seconds before the next picture, even though that gesture's own scope
started after the picture. A transient-only policy caused avoidable
3–4 s scope rebuilds during ordinary edits once all five shared slots
were occupied. The cache now lets exact measurements borrow matching
levels or replace stale measurements and unused zoom prefetches. The
viewer releases an obsolete Amount guide when it returns to an existing
Size pair. Hard memory reclaim and the original limits remain in place.
[Same-Mac timings and verification](../performance-table.md#december-11-2026--clean-grain-splotch-size-cache-macbook-neo).


On the full rerun the two 124.1% releases took 506/135 ms, down from
5,796/3,916 ms. The 100% forward reached 1,176 ms but the reverse still
took 1,500 ms, including 1,308 ms of HSL preparation. This is not a
continuous-drag speedup. At 74% several ordinary edits reacquired scope
preparation (3.82–4.27 s of separate work, with the picture already
visible), and Color Splotches paid additional GPU queue wait. Keep
scope residency and the 100% reverse open before treating the fix as
ready. No scope or picture pixels changed in the focused GPU comparison.


The follow-up trace found that the inactive 1,285-edge Fit recipe stood
between the current 960-edge scope and its slot at 74%. The foreground
now retires that inactive Fit recipe before unused zoom prefetch whenever
the viewport needs a slot. The three affected scope passes took 10–15 ms
again, for 0.76–0.80 s to idle. The full matrix returned the visible Size
result at 907/1,429 ms at 100% and 270/95 ms at 124.1%. It stays a partial
speed pass because the 100% reverse still takes over a second, and the
first 100% Exposure scope was cold on this run. Exact picture, scope
and peak samples again matched byte for byte.

## December 12 — Fixed-size Texture and Clarity

MacBook Neo A18 Pro, 8 GB, locked 1408 × 794 Electron, base `3ce94b75`
plus the Detail review change. Focused 12-cell matrix on DSC05622.ARW with
the heavy Clean Grain, HSL, local mask and Film recipe. All 12 finished
on WebGPU at the requested processing level with no CPU fallback or
processing-resolution change during a gesture. One replay per cell,
scopes folded. [Matrix receipt](../../../codebase/output/detail-sliders-app/tuned-matrix/matrix.json).

| Zoom | Texture first / final picture (ms) | Clarity first / final picture (ms) | Masked Clarity first / final picture (ms) |
| --- | ---: | ---: | ---: |
| Fit | 20 / 0 | 14 / 32 | 18 / 0 |
| 74% | 117 / 59 | 77 / 107 | 70 / 174 |
| 100% | 109 / 105 | 83 / 80 | 87 / 126 |
| 124.1% | 110 / 33 | 67 / 16 | 71 / 106 |

First means the first changed picture on entering a value. Final means
release to the correct picture, and zero means the final picture was already
on screen. The exact picture used the same route and processing size, but
the trace does not prove that no provisional frame differed visibly.

Ready, which includes background scopes and peak reporting, took 133–158 ms
at Fit and 730–873 ms zoomed. That is later than the visible picture. Held
cadence was 12.5–28.7 pictures/s. Tiled Grade reuses the amount-independent
bands for the changed control, but can invalidate a later local's bands if
it receives a different input. Fit is still processed at the display level
and its Direct path does not reuse this tiled band cache. Native-then-reduce
matching at Fit and other reduced processing levels remains open.

The native SDR Detail/Film check passed its unchanged Delta E 2000 limits
against CPU export for Portra 400 (mean 0.282, p99.9 0.758) and Velvia 100
(mean 0.259, p99.9 0.764). Direct and Tiled were byte-exact at tile sizes
255, 256 and 512. A separate 385 × 257 Delivery and Proof fixture with
Detail in both lanes and an active local passed GPU/CPU pre-encode
comparison (HDR Delta E ITP mean 0.074, p99.9 0.554, SDR Delta E 2000 mean
0.021, p99.9 0.087). Proof was byte-identical to export on each route and
the 1,000-nit ceiling held. The full-size IMG_0114.CR2 run hit the available
memory guard at neutral GPU Proof before it reached Detail. That RAW case
and a separate HDR Grade-to-CPU-export comparison are not qualified.

### Combined build spot check

The MacBook Neo reran the 100% Clarity drag on the same heavy DSC05622.ARW
recipe with the histogram folded. All accepted pictures were WebGPU at the
native 7968-pixel processing edge, and the final picture was exact. The
first changed picture took 121 ms and the exact picture appeared 83 ms
after release. Background Ready took 782 ms. Held cadence was 14.9
pictures/s. The fast Python suite was running, so this single replay
checks the route and settled picture. App memory peaked at 2.551 GB.
[Drag receipt](../../../codebase/output/detail-sliders-app/merge-clarity-drag/matrix.json).

## December 12 — Live Denoise sliders

Steve superseded the earlier exception for Denoise. On a loaded photo, aim
for a first changed picture within 100–200 ms at Fit, 74%, 100%, 124.1% and
165%. Continue drawing during the hold and settle the exact grade with no
loading message during the drag. Keep the existing memory ceilings and
compare settled pictures byte for byte. For a temporary draw, compare the
same final slider value before and after release using finished color.

- **Clean Grain.** The same DSC05622 heavy stack still showed live Amount at
  Fit and native zoom in the early December receipts. Replaying adjacent
  commits at Fit gave seven changed pictures (135 ms first) on `cf0e5efe`
  and zero on `3ad2c698`. The latter made HSL Feather depend on a guide
  prepared from a reduced native Clean Grain source. Each weight edit then
  missed the guide. `5d704454` and the `b9ec2803` replay reproduced the stall. At 74%,
  visible native reduction was already a long wait before the regression.
  The brightness fit and native reduction still have to run for an exact
  release. Background scoping and cold source reads can add latency.
- **Deep Clean.** At Fit and with a small reusable view, the four sliders
  blend prepared terms. At 100% with Lensfun Auto, padding and tile alignment
  can make the working rectangle too large to hold all its terms. The
  fallback remaps and blends the Grade tiles repeatedly. The matched Sony
  replays at `5d704454` and `b9ec2803` put the slow path before the last merge.
  Earlier favorable results used a different photo, lens setting or zoom.
- **Status.** `8d47d45e` introduced the Grade resolution-loading notice and
  `522cbe3b` used it for source progress as well. The loaded Denoise gesture
  now reports an update through both paths.

The matrix now fails a zero-picture Denoise drag or one that shows a loading
message. The matching decoded photo, viewport and conditions are in the
[performance table](../performance-table.md#december-12-2026--live-denoise-sliders-macbook-neo).

### December 12 — Native endpoints for Clean Grain Amount

MacBook Neo, heavy DSC05622 Grade at `340e3848`. Blending two prepared
native reductions restored Amount feedback to 15 ms at Fit and about
82 ms at 74–95%. The native Wiener gain is piecewise linear in squared
strength with a different clamp point at each pixel. The subsequent
fringe and splotch stages depend on its output, so a uniform proportion
between endpoints is an approximation. At Fit the paired held/release
ΔE2000 was 0.32 mean / 1.71 p99. At 74% and 95% the mean passed and the
p99 was just above 2. Square-root weighting gave 87 and 83 ms to first
picture at 74% and 95%. Matching finished HDR strips measured ΔE ITP
0.76 / 5.57 and 0.71 / 5.36. Keep the endpoint prototype out of Grade
while intermediate zooms exceed the p99 limit.

One 95% Amount endpoint covered 2,376 × 1,604 pixels and used 61.0 MB.
The other needed a wider halo and used 102.6 MB. The existing budget for
reduced pictures was 233.5 MB, with five slots and 197.2 MB occupied.
Eight additional endpoints the size of the smaller one would use at
least 487.8 MB before the current picture, HSL guide and warm-up scratch.
Holding them pinned at release also displaced an exact guide companion at
Fit and took 8.05 s to reach the exact picture. Releasing the pins before
mouse-up cut this to 4.37 s.

Using the unfiltered source as the other endpoint failed at Fit
(ΔE2000 1.65 / 6.91). Adding the display-grid change to the current
native result reduced the previous display-grid jump (0.35 / 2.11),
with the remaining p99 above the agreed limit. Keep both trials out of
the renderer.

The expanded replay covers 95% and a light Exposure and Shadows grade.
Its zero-picture gate now excludes frames drawn only while the test waits
on the held colour capture. See the
[performance table](../performance-table.md#december-12-2026--prepared-clean-grain-amount-macbook-neo).

### December 12 — Clean Grain source reuse

MacBook Neo, DSC05622, heavy grade. The old 74% first draw reduced
3,108 × 2,056 display pixels, then 2,372 × 1,600 for the same view.
The padded first draw alone took 1.51 s. Reuse the visible edit bounds
from the first frame. Save the padded native input while copying the
existing strips. On a hit the viewer needs zero source transfers. It
still runs the full native filter and the same downsampling. At 95%,
three strips in a warm GPU trace spent about 310 ms reconstructing the
picture and 30 ms shrinking it, before Detail, Local and Film. These
times exclude the first frame's setup. Making the whole-photo inputs
constant cannot by itself meet 200 ms.

Holding the previous fit and guides changed the sampled finished picture
by less than the current mean 1 / p99 2 ΔE ITP limits on this grade.
Luminance came closest to the limit. A separate Amount run with Bloom at
45 also passed. The released Amount hashes at 74% and 95% matched the original. A hold for strip capture may warm a calibration, so report
release times from those runs separately from an immediate mouse-up.

**Trial only.** At 95%, using the same measurement at the default slider
values and deriving the guides from unfiltered pixels made the held and
released strips identical. It changed the finished picture relative to
the old release by 2.31 mean / 10.35 p99 ΔE ITP on Amount and 2.30 /
10.12 on Luminance. Reject that shortcut. At Fit the exact renderer was
still cancelling HSL guide work on each new value. Its final whole-photo
reduction alone took 3.47 s. Avoid returning to the previously rejected
display-grid solution.

See [the timed actions](../performance-table.md#december-12-2026--clean-grain-source-reuse-macbook-neo).

**Second preview trial only.** Build the HSL guide from one cleaned
reference and hold the residual calibration at the same settings. Use
Amount 60, Luminance 50, Detail Recovery 50, Color Noise 75, the four
sizes at 50, Evenness and Splotches at 100 with the same switches.
For one source with HSL unchanged, the three held and released strips
matched exactly for both edits at 95%. Against the original finished
picture, Amount measured 0.154 / 0.628 and Luminance 0.152 / 0.608
(mean / p99 ΔE ITP). This avoids rebuilding the guide on release. It
does little for the native filter during motion. Broader testing would
need new HSL settings, Bloom, other sources, extreme strengths and the
same rule in the CPU and GPU renderers for Preview, Proof and Export.
The finished recipe remains unchanged in this branch.

**Limits on reuse.** The raw wavelet inputs, low passes and noise variance are independent
of slider strengths. The gains and colour repair depend on the new
strength, so check the memory cost of reusing only those earlier passes
before preparing more inputs. The native pass would have to fall
to roughly 90 ms to leave enough time for the rest of a 200 ms
picture at 95%. Test on the same visible rectangle and retain the
released-picture comparison.

**Native breakdown.** A separate timestamp run split the existing GPU
pass into six parts at its current dispatch boundaries. For the second
95% Amount picture the three strips spent about 93 ms on the first two
bands and inputs, 45 ms on wavelet guides and coarser bands, 11 ms
combining them, 78 ms building the colour inputs, 30 ms on colour and
fringe repair, and 5 ms packing. The resize took 23 ms. Times are
approximate because splitting a pass can change scheduling. Even free
colour repair would leave almost the entire 200 ms allowance spent
before applying the rest of the grade. Start by measuring reuse of the
early, strength-independent wavelet work and how much overlapping tile
work can be removed without moving filter boundaries.

For a separate fine-detail diagnostic, convert each 32-row strip to
ICtCp and subtract each pixel's 3 × 3 mean on both sides of release.
Keep only pixels with a complete neighbourhood within their strip.
The mean / p99 ΔE ITP of those residuals was 0.090 / 0.263 for Amount
at 74% and 0.086 / 0.235 at 95%. The largest was 0.160 / 0.660 for
Luminance at 74%. This measures local detail in the sampled strips.
It cannot establish identity everywhere or replace a visual review.

**Why two finished strengths cannot reproduce the middle.** The GPU's
`splitStoreBand` subtracts noise proportional to squared strength from
local band power, then clamps gain separately at each pixel. Different
pixels cross the clamp at different slider positions. Evenness then
averages gains. The colour pass reads the new wavelet RGB, including
its new luminance, before working out which colours to repair. Caching
the two end pictures loses both the individual thresholds and the new
colour decisions. Keep the unclamped inputs if testing reuse. At Fit a
cache of all full-size bands would cost much more than the picture, so
test that idea on visible windows first.

### December 12 — Stable Clean Grain detail

Steve accepts a small shift in existing grades to avoid a visible release
change. On top of the visible-window work, use one native photo estimate
and fixed Clean Grain reference strengths for the residual fit and wide
guides across Grade, Proof and Export. Live strength changes on a prepared
source can go straight to the next draw. The reference changes on a
correction switch, Splotch Size or a new source. Keep bypass separate.

The old finished Amount sample compared with the new one measured
0.284 mean / 1.850 p99 ΔE ITP at 74%, 0.279 / 1.978 at 95%. Luminance
measured 0.156 / 0.863 and 0.157 / 1.020 respectively. The drag limit is
1 / 2. All 20 held and released samples were identical, including the
fine noise controls. A separate Bloom 45 Amount test also matched at 95%.

Fit exposed a second problem. With the guides stable, the old interactive
fallback filtered already reduced pixels. It showed rapid changes, then
jumped by 1.55 mean / 9.16 p99 ΔE 2000 on Amount and 1.46 / 8.89 on
Luminance. Reject it. Keep full native reduction during slider movement.
A held Amount value now gives the same Fit screenshot before and after
release, but the short replay still fails the live-picture requirement.

At 95% the measured native pass plus resize already exceeds 200 ms.
The next experiment should target the roughly 149 ms wavelet and 114 ms
colour work in the warm trace. Check repeated tile margins and any
source-only intermediate that fits the existing memory allowance. Judge
each change on the whole drag, release and delivered pictures.
[Timings and checks](../performance-table.md#december-12-2026--stable-clean-grain-detail-macbook-neo).

### December 13 — Native Clean Grain calculations

On the MacBook Neo, five instrumented Amount pictures at 95% each used
three strips and nine native tiles. Before this change, the box filters
took about 99 ms per picture, pooling 54 ms, wavelet blur 48 ms, gain
calculation 37 ms and residuals 26 ms. The probe separates dispatches
and adds overhead. Judge speed on the ordinary drag.

- Keep native variance in the last blur's spare channel and reduce both
  together. Combine brightness averaging with wavelet guidance. Share the
  neighbourhood for the 3×3 and 5×5 colour guides and reduce the colour
  residual inside the same workgroup. Preserve both rounding steps. An
  earlier version changed nine packed samples in the small-spot check.
- Larger tiles reduced overlap at 95% but cost more memory and slowed
  74%. Sharing the half and quarter guide reductions gave mixed results.
  Combining both blur axes first changed packed values. A second version
  kept the bits but slowed Luminance while helping Amount. Leave these out.

The colour corrections still depend on the reconstructed wavelet image.
Next, measure how much of the wait remains with those corrections
disabled, including the smaller tile margins. If large enough, compare
preparing the colour correction at fixed strengths against the current
recipe on fine coloured edges and low-light photos. The December 3
spot fixture already rules out a fixed delta as an exact replacement.
Treat that experiment as a possible recipe change. It would need one
shared definition across drag, release, Proof and Export, with a memory
estimate before adding any retained data.
[Timings and checks](../performance-table.md#december-13-2026--native-clean-grain-calculations-macbook-neo).

### December 13 — Prepared Clean Grain

Steve accepts a different denoising recipe to keep the dragged and
released detail identical. [darktable’s wavelet processing](https://github.com/darktable-org/darktable/blob/master/src/iop/denoiseprofile.c)
selects scales for its input resolution. HDRF keeps the native input
for detail consistency and reuses its corrections across slider edits.
Removing Splotches and Fringes from the old heavy grade cut the
interval for Amount from 421 to 235 ms at 95% and from
498 to 313 ms at 74%. The remaining brightness and wavelet colour
work alone exceeded the target. Move the entire solve ahead of slider
interaction, as with Deep Clean. Keep colour cleanup enabled.

The GPU reduces the original picture, four brightness contributions,
two colour vectors and the Evenness correction separately, then mixes
the compact fields on each draw. Render the final weights directly
in native delivery. An early 95% drag needed 696 ms to start, including
511 ms preparing missing layers. An old display rectangle could displace
the current scope, then a background analysis could lose the new
rectangle. Prefer retaining the latest prepared view and replace
superseded crops first. Keep the existing hard limits.

A signed dark-edge fixture exposed visible compression error. Storing
the input as half floats gave HDR ΔE ITP p99.9 of 4.15 at Amount 70.
Storing the fully corrected reference gave 1.33 but raised the low
strength test to 3.66. Centre the encoding at half correction. At Amount
15, 70 and 100 the resulting HDR p99.9 values are 1.44, 1.71 and 2.00.
Check SDR and HDR against direct rendering and keep the byte comparison
between held and released samples.

Across ten controls the typical picture interval was 68 ms at 95%,
67 ms at 74% and 42 ms at Fit. The CPU guide and GPU Proof could
overlap. Three guide workers on the 8 GB Mac kept Proof on GPU in
the rerun. Next review photographic texture, dark colour edges and
extreme slider combinations on both machines.
[Timing and delivery checks](../performance-table.md#december-13-2026--prepared-clean-grain-macbook-neo).

### December 13 — Clean Grain bypass

The slide-only replay missed a whole canvas allocation while comparing
the original at 95.765%. Switching back with Bloom immediately sent
the preview to CPU. A later recalculation asked for a second copy of
the active 93 MB workspace. Keeping bypass on the visible patch and
transferring compatible workspace fixed both reproductions. Off/on
still costs about 1.5–1.9 s with Bloom. Check the original comparison
and rapid zoom together when judging changes to the prepared path.
[Replay and timings](../performance-table.md#december-13-2026--clean-grain-bypass-macbook-neo).

### December 13 — V1-004 on the MacBook Neo

Steve chose prepared Clean Grain. With the launch switch removed the
[default replay](../performance-table.md#december-13-2026--v1-004-default-on-the-macbook-neo)
again showed 31 Fit changes on each control. All six samples held
through release. V1-032 addresses missing Fit feedback only. Keep
the 429 ms first native Amount wait and the remaining zooms in V1-031.

On `31677ca1`, the heavy Sony grade still showed zero live Amount
updates at Fit with the normal recipe. Amount rebuilds the native
corrections, whereas Color Splotches blends the prepared result and
showed all 31 changes. The layer trial showed 31 for both. First
Amount feedback at 95% was 701 ms normal and 100 ms prepared. The
trial still took 434 ms at 100%. No held sample changed on release.
The trial changed shadows and exported pixels and bypassed the saved
mottle choice. Preserve the live-draw and final-picture checks together.
[Measurements and cases](../performance-table.md#december-13-2026--v1-004-clean-grain-comparison-macbook-neo).
