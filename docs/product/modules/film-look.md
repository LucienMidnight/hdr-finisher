## December 21 — Film selection during Deep Clean

Log stock preview, restore and commit with the edit generation. Preserve
the opening grade on Escape. A replacement stock can reuse the
[unfinished Deep Clean Fit](denoise.md#december-21--unfinished-fit-work)
when all upstream inputs still match. Only the current grade can present.
No stock data, processing order or stored recipe changed.

## December 21 — Replacing Film Grain data while panning

After a replacement passes the memory checks, release an idle
Film Grain buffer first if the key changed or the areas are disjoint.
Keep partial overlaps available for fallback and never replace
a buffer in active use. The existing limit and grain calculation
stay the same. [Neo allocation measurements](../../technical/performance-table.md#december-21-2026--native-grade-allocation-overlap-on-the-neo).

## December 4, 2026 — Late Film edits with Local masks

When you drag a late Film slider, Grade can reuse the picture it already
worked out before Film, with any type of Local mask. That includes Brush
strokes and erasing, ranges, and combinations of masks. An edit to a mask
or the earlier grade rebuilds that picture. Print, Grain and Halation still
redo the Film work they change. Scan, Bloom, Vignette and Output Exposure
can also skip unchanged Film work when it fits. The picture and delivery
are unchanged. [Drag timings and open work](../../technical/briefs/realtime-drag-ledger-2026-12-04.md#film-finish-measurement).

## December 4, 2026 — Grain looked up by exposure

Developed Film Grain is now worked out once at eight exposure levels and, while
dragging, read back and blended by each pixel's current exposure (Steve's
idea). Large native views keep a smaller on-demand store so zooming in does
not slow down. Proof, Export and preview share one evaluation, byte for byte.
Grain strength stays within 0.24% across 12 tone bands on Sony and Canon;
frame-wide HDR p99.9 difference is at most 2.44 ΔE ITP. No repeating tile:
grain keeps absolute picture coordinates. Steve's crop review:
`codebase/output/film-grain-fast/review/index.html`. Timings and every
approach tried: `docs/technical/briefs/realtime-drag-ledger-2026-12-04.md`.

## December 4, 2026 — Per-photo Grain pattern

A photo defaults to a repeatable grain pattern drawn from its source SHA-256
fingerprint. The first eight hex digits supply 31 bits after masking out the
high bit. The shared seed stays the same in HDR and SDR, after reopening or
relinking, and in Grade, Proof and Export. A seed already saved in a grade or
test project is kept as written.

In Film Look → Negative → Grain, edit **Grain pattern** with digits
(0–2,147,483,647), commit with Enter or by leaving the field, or cancel with
Escape. **New pattern** rolls another value. Each change can be undone. Film
presets leave the pattern alone. To transfer it to other photos, tick
**Grain pattern** explicitly in Paste grade each time.

## December 3, 2026 — Bloom replaces Lens Filters

Lens Filters are removed from Film Look, including their saved settings.
Clean Cinema, High-Speed Texture, Night Tungsten and Super 8 Memories no
longer include a filter. There is no conversion for pre-1.0 projects that
used Lens Filters. The new [Bloom panel](grade.md#december-3-2026--bloom)
is separate and follows Film Look before Vignette. Film history below
describes the previous pipeline where it mentions Lens Filters.

## December 3, 2026 — Reusing Film Finish in Grade

Film Look Strength and Vignette can reuse the unblended Film Finish pixels
at Fit and in a stable zoomed view. Scan applies the current Strength and
Vignette, with Structure staying on its existing route. Black Pro-Mist
Strength can reuse the blur, but Size, lens type and changed upstream pixels
still rebuild it. A zoomed draw carries only the Film support its visible
pixels need. These are Grade preview changes. The shader, Film math, and
delivery stay unchanged.

## December 3, 2026 — Late Grade edits and Film spatial passes

Grade can begin Film at the stored half-float post-Local input instead of
rerunning HSL, Detail and Local Adjustments. The boundary does not move
Color Grading. When Scan only needs to transfer its finished texels, Grade
can copy the valid rectangle instead of drawing an equivalent pass. The
output limiter, exact peak consumer and delivery inputs are unchanged.

The separate MacBook Neo probe did not justify a second spatial pyramid.
Mist and Halation already share the frame-aligned 1×/2×/4× lattice (breaks
at 2048 and 4096 pixels). Mist keeps the physical Gaussian tap radius and
normalization. Halation qualifies the highlight and its local edge at each
input pixel before pooling that signal. Both keep their original valid
edge extents, integer blur tap addressing and downstream sampling.

The MacBook Neo preview parity check found zero changed RGBA16F pixels
at 74% and 100%, at both viewport corners, including a changed Halation
amount rendered from the checkpoint. The separate combined Mist +
Halation delivery fixture (4097 × 1025) passed whole-frame HDR and SDR
GPU/CPU agreement and the strip-join checks. Its stricter HDR edge-band
P99.9 was 3.717 ΔE ITP, above the unchanged 3.0 limit and exactly the
same on the frozen pre-Section-3 renderer. The regional check remains a
failure in `--film-spatial`. Proof matched its respective Export byte
for byte on both renderers.

## November 30: Film black shadow-noise guard

With Stock Color below 100 and Stock Tone above 0, scaling photo colour up by
`target / luma` amplified trace colour noise near zero luminance thousands of
times when film black lifted shadows, creating bright coloured specks in both
preview and export (and inflating `maximum` Peak Fit in exports). The colour
gain is now bounded by the lift above film black, adding the film-black lift as
neutral light while preserving exact target luminance (including signed shadow
noise). The floor guard fades out linearly to zero at paper white so HDR
highlights above reference white keep exact channel ratios even under extreme
print lift. Preview and export share the same formula; Stock Color 100 is
unchanged.

## November 29: Developed Film Grain

Approved by Steve from unshrunken 100% crops. The original recipe is kept in
`docs/technical/archive/grain-original-poisson/`.

The November 28 field below looked too flat where bright and dark clouds
meet. It restores individual grains that develop with exposure and
overlap, with three dye layers in colour and one silver layer in black and
white. Size, Amount, Softness, Chroma and the tone controls retain their
original roles. Exact specks change in existing grades and saved test
projects. The Mist and Print Contrast changes stay.

Preview, Proof and export use one model. A drag and its settled frame at
the same scale use the same samples. Native size uses one sample. Reduced
views use four samples with calibrated strength. At the smallest pitch, the
GPU uses four small neighbourhoods to bound the work. The CPU works in
bounded bands and can stop obsolete work between and within bands.

On the Windows sampling check, grain strength is within 1.1% of the native
box average at quarter and half scale, and up to 14% stronger at 40%. At 70%
it is 0.99 to 1.13 times, which matches the original Grain. Reduced sizes keep
the original's fixed sample spacing; narrowing it toward 100% made grain too strong.

The calibration tool now compares the working-tree trial with the original
Poisson field and writes to a separate output folder. The November 28 results
below are historical. Minimum-Mac timing, reduced-view review and release
qualification remain open.

## November 29: Film stock preview and table recovery

Focusing the same stock again or closing an untouched picker leaves the
current preview alone. Escape still restores the opening grade after a
different preview, and a changed selection creates one undo entry.

A transient stock or Print table read is retried once. If the table still
cannot be read, the GPU route declines the render so an exact picture can
use the existing fallback. A later render can request the temporarily
unavailable table again. A missing or invalid table does not stand in for
the selected stock. Stock math, slot counts and pixel tolerances are unchanged.

## November 28: Fast Film Grain

Grain keeps its place between Halation and the stock's print/scan response.
Colour still has three dye layers and black-and-white has one silver layer.
The seed and emulsion spacing still place the grain on the full picture.
An analytic pixel-area filter now averages that field instead of simulating
separate grains at each of up to 16 sample positions. This deliberately
changes the exact specks in existing grades, including saved test projects.
The Film Grain stage no longer draws a different sample budget during a
drag. CPU fallback, Direct, Tiled, Proof and export use the same design.
No new caches or GPU textures are retained. CPU work still yields between
bounded scratch blocks.

Calibration with the old field (`aee3d656`) compared 20 stock profiles,
the unstocked Colour Negative and Black & White controls, Size 0/30/50/100,
four tone levels and both photos' Fit and 100% scales. At Sizes 30–100,
Colour Negative retains 84–100% of the old grain RMS and its half-power
frequency is within 22% in either direction. Black & White retains 82–105%
of RMS at these sizes. A broader silver shadow band restores contrast, but
the darkest Fit swatches at Size 30 still put more power in fine texture.
At Size 0, zoomed-out texture is genuinely quieter: the weakest swatches
retain about two-thirds of the old RMS. The new filter averages the whole
pixel, whereas four-by-four sampling left some fine texture at Fit.

For example, on the Canon Fit midtone swatch at Size 30, RMS in stops went
0.0316 → 0.0311 on Portra 400, 0.0301 → 0.0295 on Ektar 100 and
0.0147 → 0.0144 on Velvia 100. At 100% those same swatches went
0.0972 → 0.0846, 0.0916 → 0.0799 and 0.0437 → 0.0383. These are tone-patch
measurements, not a claim that visible specks or colour are identical.
`codebase/output/f1-grain/calibration.csv` contains all 1,408 paired
comparisons, including contrast, chroma, skew and the radial frequencies.
These figures used the November 28 version of `tools/film-grain-calibration.py`.

Grain alone measured 6.7 ms at Fit on both RAWs and 2.1 ms for a native
1024² tile. Full-size CPU export was 36–38% shorter in the measured SDR PNG
recipe. See the performance table for conditions. Full-application Film
acceptance and visual sign-off remain open under the fast Film Look brief.

## November 28: Print Contrast reuses stock tables

Grade, Proof and GPU Export use the existing print curve, with the same
float32 values and the same shader. The renderer loads the stock, paper and
Lab Levels tables together. Later Print, Shadow or Highlight Contrast values
fetch only the 256 RGB rows that change (3,072 bytes). CPU rendering keeps
the same curve calculation. Slides still bypass print contrast. No UI, saved
grade, image or delivery tolerance changes.

The renderer shares the packed stock/paper/levels arrays among the existing
eight variant slots, dropping the least recently used variant first. A
GPU slot uploads its static table on first use or when assigned a different
base, then only the print rows on another contrast value. Slot counts,
GPU allocation, and memory shares stay unchanged.

## November 28: compact Mist diffusion (F2 branch)

Direct, Tiled, Proof and export use the same eight fitted Gaussian lobes per
lens, replacing 27. The tightest lobe stays on the existing Mist grid, which is
pixel resolution at the measured Fit sizes. The coloured halo and wide bloom
retain the original filters' strength mapping, with no draft-only setting.
The fit conserves red, green and blue energy, but can slightly redistribute
light between sharp points, halo and veil in previously authored Mist grades.
Steve's before-and-after visual review is still needed.

The largest measured change in light inside a radius of a centered point
is below half a percentage point for each filter at every calibrated strength.
The fit measures all three colour channels across the fitting and held-out
grids. The old model is the reference, with zero error in each cell.

| Filter | 1/8 | 1/4 | 1/2 | 1 | 2 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Glimmerglass | 0.035 | 0.071 | 0.124 | 0.195 | 0.266 |
| Black Pro-Mist | 0.037 | 0.074 | 0.129 | 0.202 | 0.276 |
| Pro-Mist | 0.057 | 0.113 | 0.198 | 0.311 | 0.424 |
| CineBloom | 0.053 | 0.106 | 0.185 | 0.291 | 0.397 |

The GPU pairs opposite taps without resampling, so its weight table falls from
515 × 27 to 259 × 8 R32F (about 56 KB to 8 KB). No new image textures or
cache budget. Tile planning uses the widest
fitted lobe with the same reach cap and grid alignment. CPU delivery continues
to convolve in bounded blocks. The original point-spread coefficients remain
test references to check the intentional look change. The delivery limits are
unchanged.

## November 27: Neutral extreme ideal-scanner white

The ideal Neutral scanner now saturates any scanned pixel with a channel above
16 linear-sRGB units to white (16, 16, 16), identically on CPU and GPU, before
Lab Levels and working-space conversion. Measured stocks and real papers bypass
this rule. Normal scanner signals retain their original values without an extra
colour-space round trip. No control range or test tolerance changes.

The stacked maximum-paper-gain case previously produced millions of scene units.
Converting and storing those signals loses the nearly empty colour channels;
preventing texture overflow alone did not fix it. Bounding the ideal scanner
before that amplification avoids false colour; the synthetic extreme endpoint
now becomes white deliberately. This replaces the earlier decision to retain
that Film limitation; the general shared-stage HDR range limit remains separate.

Focused uncompressed HDR case passes at added mean 0.025, p99.9 1 (limits 0.1 / 2).
The CPU scanner regression also checks normal-signal identity and mixed-channel
extreme white. At d487a8a9 the complete HDR/SDR matrix and all 72 exposure cases passed.
The same 72 configurations were also bit-for-bit identical to the old CPU
renderer on a 120x80 sampled version of the driver's hue/brightness grid.
Node checks: 1,549 passed, one skipped; Python: 5,245 passed, 56 skipped.

Release orchestration did not pass: its final stock-character/panel/preset UI
follow-up timed out in Electron launch before obtaining a process handle.
The earlier run also hit a Windows EPERM progress-file replacement error.
Own leftover test Electron trees were stopped and verified gone; Steve's
morning Electron window (12888) was left open. No timeout or tolerance was
relaxed. One direct stock-character/panel/preset attempt also timed out at
Electron launch (exit 86); its test processes are verified gone. Root cause
(launcher/app versus interaction with the owner's old open app) is not isolated.
The standard Library smoke was not run after the startup failures and handoff
of the GPU to the timing worker. Final release evidence:
codebase/output/release-checks/2026-11-27T05-44-22-681Z-43634390507ec9a031f1/.
The numeric PC/Mac known-failure entries are removed; Mac hardware confirmation
of this shared rule remains unrun.

## November 27: PC parity deadline investigation

The d7da33c1 release attempt progressed normally into its exposure follow-up
before the shared 900-second attempt deadline expired. The test transported
2.88 million channel differences per frame through CDP and sorted normalized
copies. Commit 8ba7be54 keeps the full baseline in the renderer and returns
exact histogram statistics. A full-frame unit comparison preserves the old
mean, p99.9 and maximum bit-for-bit. Limits and case coverage are unchanged.
Optional --texture-stats reads the finished texture without enabling HDR
compression; --timings exposes settling, GPU and CPU stage timestamps.

Two repeated uncompressed HDR Neutral maximum-paper-gain runs reproduced
all bytes of the October PC signature, also present in the v0.9.3 tag:
mean 3.2009965277764834, p99.9 250, identical worst coordinates/RGB. This is
an existing numerical limitation, not evidence of random VRAM corruption or
the November 27 exposure change. Finished Film storage has no NaN/infinity;
stored magnitudes are at most 32752, decoded magnitudes reach 5382144.
The scaled final Film texture therefore does not overflow. Extreme precision
loss and colour conversion remain implicated; this is not a complete
stage-by-stage attribution of the older shared-range limitation.
A disposable alternative storage trial reduced but did not fix the error
(mean 1.919, p99.9 53), and was reverted. No production rendering fix is
claimed. The existing decision to retain this extreme-preview limitation
without expanding shared-stage precision or reducing controls remains open
for Steve to revisit.

Final targeted release driver at 8ba7be54 completed in 212.596 seconds:
NOT READY, one known failure, zero new failures, zero unfinished checks.
The complete exposure and stock-character/panel/preset UI follow-ups passed;
36 focused Node tests passed. No tolerance, deadline, retry policy, protected
project or production renderer changed. Evidence:
codebase/output/release-checks/2026-11-27T05-13-07-686Z-90e04d6b10d96bf309ff/.

## November 27: Print and Scan shortcuts removed

Removed Print's Neutral, Warm, Cool, Soft, Rich and Cinema buttons and Scan's
Clean scan and Lab scan buttons, following the Lens shortcut removal.
Use the underlying Print and Scan controls directly. Development's Push/Pull
control and the full Film Look presets remain unchanged.

These shortcuts saved renderer control values and deliberate override keys,
never shortcut names or IDs. Existing edits and sparse/full Look recipes need
no migration and render identically. Round-trip tests cover all six former
Print choices combined with both Scan choices through every built-in Look.
The unused stage recipe table and shortcut button builder are removed; shared
shortcut CSS remains in use by RAW Expand. The single-indicator-dot rule and
its three-theme app check remain intact. The tooltip catalogue is regenerated.

## November 27: temporary native-dropdown previews

Every Film Look select (Film Stock, Lens Filter, Grain Film Format, Capture
Geometry, Film Type and Print Paper) previews the focused native option immediately.
Chromium's existing base-select picker provides option focus events, so its
native opening, screen-reader semantics, arrow navigation, type-ahead and
selection remain. Enter, an option click or ordinary closing commits the
highlighted choice; Escape restores the opening adjustments. No custom
listbox, menu, token or layout is added.

Each highlight starts from the opening recipe, including stock inheritance,
rather than accumulating edits. Intermediate adjustments are preview-only:
global synchronization refuses to persist them, controls and changed markers
read the opening committed recipe, and autosave/sidecar history continues to
use the backend document. Closing on the original value or Escape creates no
history entry and preserves redo. A different final choice uses the normal
single gesture: one Undo returns to the pre-open recipe; Redo reapplies the
final choice. Every preview and close retires older render generations through
the existing coordinator, without writing the preview pipeline.

Qualification on the PC: all six native pickers pass live-arrow/cancel checks;
Lens also passes option click, ordinary outside close, original-value no-op,
single Undo, preserved Redo, committed-only indicators/backend state and stale
coordinator-token rejection. Full preset application and sparse save/reopen
checks pass. The shared indicator fixture passes all three themes. Final Node
suite: 1,542 passed, one skipped. Full Python: 5,235 passed, 56 skipped, one
unrelated Denoise decoder-version pin failure
(`test_untouched_sources_keep_pre_qualification_decoder_versions`, expects
signed-RAW v8 where the branch already reports TIFF-ICC v9); left unchanged.
The 72 Film Exposure GPU/CPU cases and 259 targeted film CPU tests pass. No
encoded all-codec/release qualification or performance improvement is claimed.
Library smoke is incomplete: 28/30 viewport photos pictured; DSC00264 and
DSC01226 fail GPU RAW finite-half-float transport before Film. Memory gates
pass. Left unchanged; evidence and conditions are in the performance table.

Other dropdowns that could adopt this later, unchanged here: Denoise Method/
Splotch Size; RAW Lens Mode/Profile and Highlight Recovery; Grade Highlight
Compression modes/colour handling, scope channel/mode and overlay choices;
Proof format/size/target/display; Export format/colour/encoding choices.

## November 27: single changed marker

A deliberate Film control override keeps its clickable reset dot and suppresses
the adjacent passive label dot. This removes the duplicate on Lens Strength,
Size and every other Film slider/numeric row with a visible reset marker.
Lens Filter keeps its one reset marker. Module headers, Camera/Negative/Print/
Scan subsection summaries and passive changed controls without an override
retain their existing meaning. Equal-value deliberate edits still show Reset.
The design guideline records the shared rule. The DOM/CSS regression checks
all panel headings (including Proof/Export markup), explicit and passive states,
in all three themes using the app's Chromium; no GPU/photo is needed by the
fixture itself.

## November 27: Lens shortcuts removed

Removed the five Camera Lens shortcut buttons (None, Light diffusion,
Soft glow, Sparkle, Heavy bloom). Use Lens Filter, Strength and Size directly.
The full Film Look presets remain available. Shortcuts stored only those three
renderer fields and their deliberate override keys, never a shortcut name or
ID; existing saved edits and sparse/full Look recipes need no migration.
The Lens recipe table and its stage-test branch were removed. Shortcut CSS
is shared with RAW Expand, so none is Lens-only or dead.
The tooltip catalogue is regenerated after removing the row.

Development's Push/Pull positions (-2, -1, 0, +1, +2) remain available. Negative has no shortcut button row: its Film
Stock and Grain Film Format choices are dropdowns. Whole Film Look presets
are separate from these rows. Twelve targeted preset/character tests pass,
including all five former shortcut values through every built-in Look's
sparse save/reopen path.

## November 27: Film Exposure direction

Film Exposure now uses a fixed zero-EV middle-grey calibration on CPU and
WebGPU. The camera exposure remains `2^EV` before film development; positive
EV brightens and negative EV darkens on negative, slide and neutral/B&W
stocks, including measured and approximate Push/Pull. Previously the
reference was exposed along with the picture, cancelling the gain and
sometimes reversing it through the stock's curved response. Print Exposure
still models light on paper: positive EV darkens the print; slides bypass it.
Stock Tone at zero still preserves the original luminance.

Saved values are retained without migration. A sign flip cannot preserve the
old appearance: the bug changed a normalization ratio, not the camera gain's
sign, and its effect depends on stock, development and pixel brightness.
Keeping that appearance would require the old renderer or a new compensating
control. In line with the pre-1.0 no-compatibility rule, existing negative/slide
recipes with nonzero Film Exposure will change when rendered again. Zero-EV
recipes and the neutral/B&W chain retain their existing behavior. The current
tooltip already describes camera exposure correctly and needs no copy change.

Qualification: 259 targeted CPU tests pass. All 72 focused HDR/SDR WebGPU
exposure cases pass direction and the unchanged CPU/export parity gate,
covering negative, slide, neutral and measured-push Portra 800.

## November 16: draft-grain follow-up

Seven interleaved parent/`4e84549e` pairs (84 Fit drags) do not reproduce the
earlier large 100% zoom regression: first/final medians .819/1.444 s versus
.819/1.437 s, release-to-exact 1.169→1.192 s. That does not prove memory caused
the original result: zooms still dip below the 2 GB reserve, load varies, and
the 50% first-frame median is 10.6% worse with mixed paired results. Leave
grain routing unchanged; the smaller 50% question remains open for Steve's
app check. Full conditions and failures are in the
[performance table](../../technical/performance-table.md).

Named pass profiling still attributes about 22 ms of each live Fit picture
to Film finish despite its one grain sample. No finished approximation is
committed. The only production cleanup is exact CPU histogram allocation
removal (29.85→16.35 ms on the same actual scope buffer); no overall picture
latency gain is claimed. Finished Film, Proof and export code remain unchanged.

## November 16: DSC01287 grain cost and interruptible catch-up

The reported saved Ektar 100 grade is reproduced on Neo / 8 GB / 1408×794.
Grain dominates its repeated Film work: at fixed 1024 processing edge the
finished-picture wait is .405–.571 s, versus .054–.084 s with grain disabled
for diagnosis (median GPU timestamps 337 / 13.5 ms). Halation and neutral
Detail contribute little at that size. Source megapixels alone do not predict
the cost: the same graded half-dimension derivative at a 2048 preview uses four
grain samples, versus 16 for the full RAW, and waits .467–.495 rather than
1.558–1.600 s. Grain is not cached; its existing physical field and all samples
remain unchanged.

Preview scheduling now lets foreground zoom/pan cancel whole-frame offscreen
catch-up between its existing tile batches, and avoids watchdog resubmission
while a frame waits on the GPU. The controlled whole 100% zoom wait falls
2.639→.883 s; finished crop bytes agree. See Preview/GPU and the performance
table for conditions, mixed 50% cache returns and qualification. No Film
shader/quality, export/Proof output, memory budget or tolerance changed.
Further preview grain approximation is an option for Steve, not implemented.

# Module PRD: Film Look

## November 16: grain sampling, drafts only (historical)

F1 replaces both sampling modes described below. The sample-count diagnostic
still uses the pre-F1 shader to make the historical observations reproducible.

The real-photo sweep compares sample caps 1/2/4/6/8/12/16 on DSC01287 and
DSC00264, HDR/SDR, Fit 1024/4096, 50%/100%, saved baseline/strong/fine/coarse
grain. It isolates the production grain field on a tone-mapped photo base,
not the full Film delivery chain. See the top of the performance table for
the complete method, quality/time tables, actual interaction waits and
absolute review-folder path. All 192 review paths are in that folder's
`crop-paths.txt`; HDR PQ PNG/AVIF pairs accompany the SDR comparison sheets.

**Built:** central `HDRWebGPUShaders.GRAIN_SAMPLE_COUNTS` setting:
`draft: 1`, `settled: 16`. Existing interactive sliders already used one;
existing coarse requests now also select it on direct/tiled routes. Draft
tiles cannot be reused as exact tiles, and approximate tiled peaks cannot
become exact scope anchors. Delivery and measurement exclude this shortcut.
Ordinary settled preview, settled pan/catch-up, Proof and export keep the
original sample positions, arithmetic and pixels. The cap is not a forced
16 samples: the original rule uses four at these photos' 4K Fit/50% scales,
one at native 100%/export, and up to 16 at small Fit.

**Recommended, awaiting Steve:** retain one for drafts. Review 12 versus
16 and eight for small-Fit finals, but do not ship a final-count change yet.
Twelve saves about 25% of isolated Fit-1024 grain time, with up to 15.4%
more RMS grain and 36.9% radial power-spectrum difference. Eight changes
RMS by up to 41.6%; small blurred colour differences alone do not mean the
texture matches. Keep four at 4K/50%, one native and the original rule at
other scales pending qualification. Final/export count approval remains
Steve's decision, including any deliberate change in grain appearance.

A variance-matched one-sample CPU-only prototype preserves texture energy
better on the held-out second photo. It is not shipped, has no measured
GPU blend time, and still needs a production/full-chain visual qualification.
No claim of universally alias-free grain is made from these central crops.

Before changing the settled cap, mirror the reduced rectangular sample
placement and averaging in `backend/hdr_finisher/film_grain.py`'s
`preview_grain_noise` CPU reference, then rerun preview/export and Proof
agreement at reduced and native scales. Native export currently samples
once per source pixel and stays unchanged; resized export/Proof ordering
must be checked rather than assuming a lower preview cap applies there.

Qualification: 36 shader cases retain byte-exact settled and old draft
pixels; 12 CPU-export grain agreement cases and tiled Film parity pass.
Fast Node 1103 pass / one skip; Python 3894 pass / 144 skips / one xpass.
Normal DSC01287 gestures did not select the newly connected coarse path;
there is no demonstrated whole-app speed-up. Median drag FPS was unchanged
within noise; settle/zoom observations include unexplained slowdowns outside
the existing ±10% band. Steve should try the app before further timing work.
The remaining settle wait is not declared solved.
Library smoke pictured 9/9 requested images but failed the unchanged system
RAM reserve (1.737 GB available, minimum 2.000 GB); no app-ceiling excess.
That failed qualification is recorded, not waived or rerun.

## November 17: signed RAW residual through Film mixing

The signed RAW integration removes the incidental lower floor after Film's
completed Look Strength mix and independent softness/microcontrast structure.
It does not remove physical exposure/density/stock lookup bounds or redesign
Film's response. Signed bypass and strength-zero keep the original source;
partial strength keeps its signed original residual. Final output-gamut mapping
and the exact HDR target still own finished legality. RAW Film grades may change
when regenerated, with no migration or old-clipped renderer. Full GPU Film/local
and delivery parity qualification remains open; existing tolerances stay fixed.

## November 16: safe linked SDR built and scoped qualification

Whole-photo Match now tries the trial's body/colour-best output tail, then
requires all existing acceptance checks; linked ordering alone uses Steve's
approved target-relative rule below. Failure runs the unchanged independent
fitter and retains a short reason. The SDR panel shows Linked to HDR, Unlink,
and an explicit post-Film SDR output exposure. HDR creative edits flow live;
SDR pre-Film edits return to ordinary independent rendering. HDR locals run
once before Film; editing an SDR local unlinks in that same Undo transaction.
Refused/no-op Local Match keeps the link; whole Match retains N4 consent.

CPU reference, direct/tiled WebGPU stage selection and saved opt-in fields
are implemented. No migration or default link: only photos re-Matched by the
user and accepted as linked change SDR rendering. HDR remains unchanged;
the protected DSC00950 and saved DSC00264 projects are not reinterpreted.
Scoped Mac qualification: Node 1,091 pass / one skip; Python 3,875 pass /
144 skips / one xpass. All 24 linked preview/direct/tiled finished-float cases
pass across all four SDR HC modes and late exposure, with grain, lens,
halation, Detail and overlapping/hue HDR locals (worst
mean 0.054 / P99.9 0.168 Delta E00). Real linked Match, live HDR changes,
visible link/unlink, global/local edits, Undo/Redo and N4 confirmation pass.
Linked GPU/CPU export and reduced/full Proof identity pass; HDR finished
inputs remain unchanged. Existing SDR Film stock (33), tiled grain, gamut,
local Detail, delivery smoke/repeat/CPU, Proof size and all-codec ceiling
checks pass. The older Match GPU driver still stops at its pre-existing
fixture preparation failure, before Match. Library viewport 9/9 passes.

The 49-case trial corpus now gives **34 linked / 15 fallback**, versus
**23 / 26** with the old absolute ordering rule. Of the 35 RAW/look cases,
**29 link / 6 fall back**. Fallback retains two matched, ten needs-review and
three refused chart fits; no refused fit is counted as a valid colour result.
Linked chart bright hue/stop P95 is <=0.660 Delta E00; linked RAW highlight
P95 is 0.015–1.705. Accepted fallback RAW highlights remain 7.734–8.930.
These are residuals against the same Match target, not direct HDR/SDR equality.

Controlled 24 MP Film-on Fit slider waits on the Neo: linked median
66.6→65.3 ms (normal noise); independent 104.9→82.7 ms, with overlapping wide
sample ranges. This does not prove a general fix for Steve's slow real-photo
case. See the performance table and report section 10.

**Open qualification:** Steve's visual review; the older browser-Match fixture;
full-native RAW × all-stock/lens/grain coverage and the remaining release
selection listed in report section 10. No full release or native five-RAW
matrix qualification is claimed from the bounded trial.


## November 16: Steve approved safe linking and target-relative ordering

Whole-photo Match first tries the common HDR creative scene and a late SDR
output tail. Only a fit passing all safeguards becomes linked; otherwise the
existing independent fit runs and explains one short reason. The linked tail
must preserve HDR body contrast and tonal relationships within SDR's range,
compressing the highlights gently rather than giving SDR a different look.

Steve's updated decision permits linked ordering to be judged relative to the
Match target built from settled HDR. Use the existing eight HDR-brightness
quantile bins, inclusive memberships, minimum eight highlights and 0.005
allowance. For each adjacent pair, subtract the target's negative median
step (or zero) from SDR's step; fail if that excess is below -0.005. This
accepts only inversions already in the target plus the existing allowance.
Independent Match keeps its absolute ordering diagnostic unchanged. Every
body, colour, white-growth, exposure-editability and output-ceiling check
remains unchanged. Qualification must report linked/fallback counts with both
the previous absolute rule and this approved relative rule.


## Earlier November 16 attempt: tail acceptance checkpoint (history)

The implementation attempt did **not** enable linking. Re-rendering the 49
original reduced chart/RAW cases reproduces 49 body passes and exact HDR,
but only 30 ordering and 35 white-growth passes. The unchanged target also
fails ordering in the same 19 cases. Bright hue/stop P95 remains at most
1.975 ΔE00; good colour alone is not acceptance.

An isolated output-tail probe tries 2,040 candidates per chart/configuration:
existing HC modes, late Exposure/Saturation trims, and either the existing
adaptive gamut mapper or a constant-luminance alternative. Only Velvia 100%
in each chart retains the trial's roughly 3 ΔE00 bright-colour goal together
with the unchanged body, ordering and +0.5 EV white-growth checks: **2/14**
configurations. Where other cases can pass the three safeguards, best bright
hue/stop P95 is 11.347–17.844; several have no such candidate. This bounded
search is **not proof that every possible tail is impossible**. It has not
found a safe general tail to implement; no check is weakened to ship one.

Only research tooling/tests and records change. No app control, linking state,
recipe, renderer, default, local grade, migration, export/Proof code or tooltip
is changed. No saved project changes its rendering because of this attempt.
GPU implementation/parity, local integration, native delivery and whole-slider
wait measurements remain unbuilt/unmeasured, not passes. Details, per-hue/stop
and five-RAW colour remeasurement, reproduction and pending work:
[tail acceptance follow-up](../../technical/reports/film-look-equal-input-trial-2026-11-16.md#9-option-b-implementation-checkpoint-no-shipping-change).

## Earlier November 16 decision: always-link option B (superseded by safe linking)

Steve accepted option B from the M1-EQ trial below. Match links a photo's SDR
to its HDR creative grade: Tone and Film Look are evaluated once on the HDR
scene grade, and SDR applies only its own output tail after the film (scale to
SDR, Highlight Compression, gamut mapping, SDR-only trims). Editing SDR's own
pre-Film Tone or Film controls unlinks the photo, which then renders as an
independent SDR grade exactly as today. Open before shipping: the SDR tail
must pass the highlight-ordering and white-growth checks (30/49 and 35/49 in
the trial), a GPU implementation, export/Proof qualification, and listing
which saved grades change. No migration code (pre-1.0).

## November 16: common scene Film trial (M1-EQ; research only)

Steve's approved equal-input trial evaluates the HDR scene grade/Film once,
then fits SDR with a late display cap and gamut boundary. On frozen backend
`ab0645be`, all 49 reduced chart/RAW cases meet unchanged body limits (worst
OKLab P95 0.01916, luma P95 0.00618); every coloured +1…+3 hue/stop group
has residual P95 <3 ΔE00 (worst 1.975), and RAW highlight P95 is 0.015–1.981.
HDR pixels are exact in all 49 matrix cases and the additional DSC00264
saved-sidecar study. A single late SDR cap retains the common Film body's
grey contrast; Film's print curve alone does not replace SDR output mapping.

**Recommendation: ship with changes, not the harness as-is.** This changes
control ownership and existing SDR grades: recovered DSC00950 P95 drift is
10.050, and the actual DSC00264 saved grade (HDR Vision3 200T / SDR Film off)
drifts 15.317. Only 30/49 pass highlight ordering, 35/49 the +0.5 EV output-trim
white-growth check; 49 colour-safe fits are not 49 accepted production Matches.
The unchanged target itself has the same 19 ordering failures. A locked GPU
attempt failed harness WGSL compilation, so GPU cost/parity and native
export/Proof remain unqualified. No default/order/recipe/project or gate changes.

Steve must first decide whether creative Tone/Film is linked between lanes;
then a real Match/output materializer must preserve the existing safeguards.
No old-renderer compatibility path is proposed. Full per-hue/stop, RAW, Film
character, saved-grade and CPU-cost results, caveats and reproduction:
[equal-input trial](../../technical/reports/film-look-equal-input-trial-2026-11-16.md).

## November 15: print-stage Match research (M1d; no rendering change)

Steve's finding is reproduced: Print Warmth and Preflash alone reduce the
Portra 50% denim/0-stop target residual from 0.624 to 0.280 RMS Delta E00;
including Print Exposure reduces denim/+1 from 6.744 to 0.339. Ektar behaves
similarly. Those settings fit a selected tone, not the whole photograph.
The best single whole-chart print recipe improves RMS only 3.8% Portra and
4.5% Ektar at 50%, and worsens body colour medians beyond the usual matched
gate. Velvia bypasses printing, so none of these print controls changes it.

Both lanes share the negative/print/scan tables, paper, filter/preflash
formula and common-space white/middle-grey calibration. Match deep-copies
print settings without solving them, but changes the earlier SDR exposure,
shoulder/gamut and tone path. At +1 stop its Film input is about 22% lower
for Portra/Ektar and 32% for Velvia; in shadows it can be higher instead.
Independent per-stop solutions change print-EV sign. Two shared RAWs also
prefer different corrections: Portra 50% print EV -0.15 for IMG_0790 versus
+0.14 for IMG_7723's refused diagnostic candidate. There is no demonstrated
universal per-stock print offset or lane-specific wrong printer reference.

Equal-input signed stock chains remain close (expanded paper/settings
control maximum 0.327 Delta E00; not a new tolerance). Complete modules can
still differ because their post-mix nonnegative clamp is in ACEScg for HDR
and sRGB for SDR: expanded 100% control maximum 9.004. This separate
signed-colour boundary is not a printer calibration error. Changing it or
preserving HDR Film input changes ordinary processing policy and needs a
design decision, not an incidental fix.

No CPU/GPU, Match recipe, order, gate or tolerance changes. All three 100%
synthetic Matches are refused by the existing gates; the report labels their
last explored candidates diagnostic-only. Full chain references, 50/100%
tables, per-hue/stop CSV, exposure/photo dependence and options are in the
[print-stage investigation](../../technical/reports/m1-print-stage-2026-11-15.md).

## November 15: W1 exact grain check across machines (R8)

The cancellation regression now executes the frozen grain kernel and density
wrapper from `88775059` beside the current implementation on the same machine.
It still requires exact array equality for both lanes, both film types, native /
2x2 / 4x4 sampling and two row chunks. The obsolete Windows-generated `.npz`
reference is removed: platform libm differences of roughly 1e-7 no longer look
like cancellation-induced image changes. No tolerance is added or loosened and
no production grain renderer, saved grade or output changes.

The frozen reference is test-only and requires no Git history at test runtime;
it shares the current unchanged colour-development helpers, while retaining
its own pre-cancellation grain kernel and row scheduling. All seven grain-work
checks and the complete 66-test W1 focused Python group pass on the MacBook Neo.
The final Node fast suite passes 1,009 tests with one skip. Whole-sprint fast
Python validation is recorded with the Library W1 completion note.

### November 14: fixed perceptual drift guards (Steve, 2026-11-14)

| Decision | Date |
| --- | --- |
| Replace only the measured failing byte-mean gates with tight, fixed perceptual caps. Use the worst of three measurements + 0.005 mean / + 0.020 p99.9 ΔE, rounded upward to 0.001. The same caps and exact case list apply on PC and Mac. No automatic expansion when a different case fails. | Steve, 2026-11-14 |

| Check / editing lane | Cases | Worst mean ΔE | Worst p99.9 ΔE | New mean cap | New p99.9 cap |
| --- | --- | --- | --- | --- | --- |
| Lens: HDR editing lane | 28 | 0.155865 | 1.134869 | 0.161 | 1.155 |
| Lens: SDR editing lane | 32 | 0.242057 | 1.181764 | 0.248 | 1.202 |
| Velvia physical chain: SDR | 1 | 0.119114 | 1.044660 | 0.125 | 1.065 |

All three measurements give identical mean and p99.9 for every affected case:
**zero observed run-to-run spread**. The lens uses three independent Electron
processes; Velvia uses three complete repeats in one process, followed by a
fresh-process final check. Machine: MacBook Neo, Apple A18 Pro / native Metal,
8 GB unified RAM, 6 cores, 1408x794 points. First lens run: all 128 cases;
next two: only its 60 misses. The quick set is eight of those same cases, measured three times.
The SDR Velvia physical chain is measured three times; its HDR counterpart
continues to pass strictly.

These are **finished SDR presentations in both editing lanes**, compared with
full-image ΔE 2000 via the existing `delivery_colour.compare_finished_pixels`.
There is no sampling, error-based pixel exclusion or baseline subtraction in
that metric. HDR ΔE ITP must use actual HDR pixels; this decision does not
relax HDR delivery, Proof/export or the exact highlight ceiling.

The 60 lens misses are all at strength 2: 28 HDR-lane and 32 SDR-lane cases,
across Glimmerglass, Black Pro-Mist, Pro-Mist and Cinebloom. The exact
edge/lane/filter/size/format keys and frozen caps are in
`codebase/tests/helpers/film-parity-limits.cjs`. All 64 strength-0.125 cases
and the four strictly passing strength-2 HDR cases keep the original
0.1-level added-byte mean. The two-level added-byte p99.9 gate stays strict
everywhere (measured p99.9 is one or two levels). Matching requested dimensions,
complete opaque frames, native GPU availability and film-stock allocation
also stay strict. Extreme HDR, real-file diagnostics, isolated Velvia
variants and all other checks do not inherit these exceptions.

The misses are in the byte **mean**, not a hard per-pixel maximum. Lens
processing accumulates 27 components through half-float GPU textures, while
the CPU uses the bounded FFT mixture. The measured finished-pixel gaps are
below the agreed invisible-difference criteria. No instruction-level Metal
cause is proved, and no rendering or shader precision is changed. Failure
messages now name the exact case, metric, value, cap and excess; comparisons
use full precision. The unrelated HDR Neutral release-failure signature is
preserved.

The first run deliberately yielded after its complete matrix for the priority
100% hang checks; six unused partial-repeat observations were discarded.
All GPU/Electron runs use the shared lock, released between subsequent drivers.
The third lens run overlapped low-priority Python tests, so these diagnostic
durations are not controlled speed baselines. Pixel scratch and generated
fixtures are removed; no read-only project is saved.

Evidence: `codebase/output/parity-limits/lens-three.json`, `film-three.json`,
`lens-baseline-{1,2,3}.log` and `film-three.log`. Final gate/check results are
recorded in `docs/known-limitations.md` and `docs/technical/performance-table.md`.
PC GPU confirmation is listed in AGENTS.md; the caps are not platform-specific.

### November 14: Mac lens parity follow-up (test-only)

Base `87b91385`, `fix/mac-gpu-parity`, MacBook Neo/A18 Pro/Metal, 8 GB,
1408x794-point window setting, unpackaged Electron, shared GPU lock. No application, shader,
CPU rendering, export/Proof, numerical limit or memory budget changed.

The strongest-glow quick lens matrix still fails all eight unchanged byte
gates: HDR added mean 0.105–0.136 levels, SDR 0.189–0.258, p99.9 one level
(limits 0.1 and two). The lens driver also exposed an unrelated capture race:
automatic setup work could replace the explicitly requested 1520-pixel frame
with a 1287-pixel Fit frame. It now waits for the initial ready frame, stops
the watchdog, clears pending preview timers and cancels pan/catch-up before
the measured request. The shape check stays strict; no resampling was added.
Optional `--diagnostic-output <folder>` captures compact finished RGBA just
like the film driver; ordinary pass/fail calculations are unchanged.
The final full 128-case matrix is 68 passed / 60 failed, matching the supplied
unchanged-base result; all requested dimensions now remain comparable.
`codebase/output/macparity-final-full.log` records the complete matrix.
The parity drivers request a 1280x800 content viewport, which macOS may
constrain; comparison uses exact backing pixels, not CSS-sized screenshots.

Full, unsampled finished standard-range sRGB captures of the eight quick
cases pass the existing perceptual acceptance: Delta E 2000 means
0.109–0.238, p99.9 1.087–1.120 (existing limits mean below one, p99.9 at most
three). HDR-lane captures here are **SDR presentations**, not decoded HDR
delivery or a peak-ceiling qualification. There is no baseline subtraction
or pixel exclusion in that perceptual comparison. The final SDR Velvia chain
reproduces added mean 0.104330 / p99.9 one; finished Delta E 2000
0.119114 / 1.044660, matching the earlier diagnostic. These strict byte gates
remain failed; the perceptual results do not silently replace them.

The GPU accumulates 27 lens components through half-float render targets;
the CPU uses the bounded FFT mixture and float32 results. Together with the
previous effect isolation, the evidence supports spatial precision as the
remaining cause, not Retina resampling or a different requested frame. A
specific Metal arithmetic instruction has **not** been isolated. The supplied
base's passing 128/128 Direct/Tiled comparison checks the two GPU routes against
each other, not against the CPU. Their agreement cannot clear these misses.
Changing the shared spatial chain would also reach PC and delivery pixels;
no such change or unapproved extra-precision allocation was made. A separate
preview-only precision route is not proved impossible, but is not qualified.

The panel helper (including Enter, Space, all five folds, presets and narrow
layout) passes on both unchanged base and final code. The reported keyboard
failure was not reproduced, so no synthetic keyboard dispatch or application
shortcut change was used to hide it. Current PC hardware confirmation remains
needed; the release known-failure list contains only the separate extreme HDR
Neutral film case, not these lens/SDR or keyboard failures.

**Resolved by Steve, 2026-11-14:** the fixed limits and exact scope above
replace these normal-driver mean-gate misses. The measurements below record
the earlier strict-gate state; no production pixels were changed.

Evidence: `codebase/output/macparity-final-quick.log`,
`macparity-final-velvia.log`, `macparity-perceptual-results.json`, and
`macparity-base-film-ui.log` / `macparity-final-panel.log` in the same folder.
Diagnostic pixel buffers, unused panel screenshots and failed-run profiles
are removed after analysis; no source photo or read-only project is changed.
Fast suites: 951 JavaScript passes / one skip; 3,311 Python passes / 145
skips / one existing expected failure now passing. The five native-encoder
film/lens full-size Proof/export byte-identity cases also pass without skips
(`codebase/output/macparity-film-proof.log`). This is CPU delivery coverage;
it does not assert a new GPU-delivery qualification. The separate export
agent owns that work.
### November 14: P1-B preview acceleration — partial target

Decision 3 is implemented for the direct preview: one grain sample while an
interaction is active, the original supersampled grain on release. Presentation
records explicitly mark approximate grain, even at the selected resolution,
so it cannot satisfy the settled-frame requirement. Film interactions use the
existing paced scheduler instead of repeatedly superseding unfinished frames.
CPU rendering, settled shader maths, Proof and export quality are unchanged.

Direct preview lens Strength edits reuse the exact 27-component summed glow.
The key excludes only Strength; source/Denoise identity, lane, dimensions,
source scale, SDR highlight anchor, geometry, recipe and locals still matter.
Measurement/delivery passes use the original route and do not overwrite or
invalidate the separate preview sum. Resize/reset destroys it. The optional
half-float texture is included in existing GPU admission and resident-byte
accounting; no allowance was increased (see Memory and caches).

MacBook Neo / A18 Pro / 8 GB, 1408x794-point unpackaged Electron, shared GPU
lock, synthetic 24 MP TIFF, no concurrent suites: whole input-to-screen
presentation throughput improved from 1.80 to 17.28 frames/s for Stock Color,
0.25 to 8.35 for Print Contrast, 1.80 to 17.40 for Grain Amount and 0.86 to
13.12 for lens Strength. These count displayed frames during 150 programmed
input events, not GPU-only time or a native pointer drag. All four released
frames were exact. A separate diagnostic reproduces the new rates within
10%; scope readbacks and queue/scheduler overhead remain significant.
**The 20 frames/s target is not met; P1-B remains open.** Detailed conditions
and paired results are in the performance table.

November 14 strict follow-up tests production `f542c0a8` against local base
`87b91385` (`feat/watermark-and-library-polish`) in a separately prepared
worktree on the same MacBook. All GPU runs are serial under the shared lock,
1408x794 points, with a 30-minute per-run limit. No production code, shader,
image tolerance, memory allowance or saved-project contract changed.

Two test-harness repairs unblock the original gaps: the native launcher selects
the real app window rather than its disposable splash (with behavioral unit
coverage), and the direct lens parity capture cancels presentation follow-ups
and calls the existing renderer at the requested dimensions, rather than
allowing Fit catch-up to replace the capture. The same repairs were applied to
base. Native Film also removes its disposable profile after the run.

The full stock matrix's 66 case reports and full-precision failure metrics
match base exactly: HDR Neutral maximum paper gain remains mean 2.5536274305598763
/ p99.9 249 levels; SDR Velvia physical chain remains mean 0.1043302083332462
/ p99.9 1 (unchanged 0.1 mean limit). The full direct lens matrix's 128 case
reports and 60 existing failures, and all eight quick-lens failures, likewise
match base exactly. These are baseline failures, not passing output qualification.

The full tiled lens matrix passes all 128 cases byte-exact. Its additional
final-code checks pass at HDR and SDR edges 1520 and 2400: approximate grain
cannot count as settled, release restores exact bytes, and Strength-only
cached glow equals fresh glow byte for byte. **All tiled preview, Proof and
export passes retain their original exact grain.**

### P1-B covering-driver ledger (November 14, MacBook)

Paths below are under `codebase/`. “Not needed” means the branch passed; base
was run for every stopped or failed check. Coverage starts with the release
inventory's Film/lens and HSL drivers, then shared shader, presentation,
delivery and cache-lifetime checks. Unrelated retouch, geometry, encoder-format,
Library RAW-development and desktop-menu sweeps are not substitutes for these
checks. `tools/hsl-performance.js` and `tools/hsl-seam-repro.js` are historical
manual diagnostics, not additional acceptance gates; current HSL whole-wait,
containment, parity and delivery coverage is listed here.

| Driver / mode | Branch | Base | Verdict |
| --- | --- | --- | --- |
| `tests/performance/film-look-interaction.js` (native) | Pass after launcher repair | Pass, original and repaired | Launcher race repaired, no production fix |
| `tests/film-stock-parity.js` | 64/66 pass | Identical cases and failures | Two unchanged known failures |
| `tests/film-stock-parity.js --stock-character-only --ui-only --panel-ui --presets-ui` | Character/presets pass; panel Enter fold fails | Same | Existing panel keyboard failure |
| `tests/film-character-ui-check.js`, `tests/film-presets-ui-check.js` (helpers above) | Pass | Pass | Covered through stock UI run |
| `tests/film-panel-ui-check.js` (helper above) | Enter fold: false, expected true | Same | Pre-existing, not weakened |
| `tests/lens-filter-parity.js` (full) | 68/128 pass | Identical cases and failures | Capture-size repair; 60 baseline misses |
| `tests/lens-filter-quick-parity.js` | 0/8 pass | Identical cases and failures | Eight baseline misses |
| `tests/lens-filter-tiled-parity.js --verify-speed` | 128/128 plus exact release/reuse checks pass | Not needed | Final direct/tiled settlement qualified |
| `tests/grain-parity.js` | 12/12 pass | Not needed | Pass |
| `tests/tiled-film-parity.js` | Pass | Not needed | Pass |
| `tests/hsl-selection-engine.js` (native) | Pass | Not needed | Engine parity/reuse pass |
| `tests/hsl-prototype-gpu.js` (native) | Pass | Not needed | Pass |
| `tests/hsl-overlay-review.js` | Pass | Not needed | Containment and cleanup pass; visual review open |
| `tests/hsl-integration.js` | Pass | Not needed | Pass |
| `tests/hsl-selection-delivery.js` (global and `--local`) | Both pass | Not needed | GPU/CPU full-size Proof bytes and ceilings pass |
| `tests/performance/film-grain-size-diagnostic.js` / `film-grain-size-reference.py` | Pass | Not needed | GPU/reference grain sizes pass |
| `tests/performance/tier-film-consistency.js` (default EXR) | Missing input; stopped | Same missing input | Original fixture unqualified |
| Same driver, `--input output/test-photos/grade-24mp.tiff` | Pass | Not needed | Supplemental synthetic tier coverage |
| `tests/performance/halation-map-zoom.js` (default EXR) | Missing input | Same | Original fixture unqualified |
| Same driver, synthetic TIFF | Pass | Not needed | Supplemental synthetic zoom/glow coverage |
| `desktop/tests/overlay-feedback.js` (native) | Pass | Not needed | Pass |
| `tests/webgpu-shader-compilation.js` | Pass | Not needed | Pass |
| `tests/tiled-direct-parity.js` | Pass | Not needed | Pass |
| `tests/tiled-admission-scope-fallback.js` | Admitted-generation atomicity fails | Same assertion and CPU-scope fallback | Existing Mac failure |
| `tests/device-loss-fallback.js` | Pass | Not needed | Pass |
| `tests/session-replacement-interaction.js` | Pass | Not needed | Cache/session retirement passes |
| `tests/gpu-delivery-smoke.js` | Worker unavailable; CPU instead of GPU | Same | Existing startup failure; no retry added |
| `tests/gpu-delivery-repeat.js --cpu` | Missing original saved grade | Same | Original delivery case unqualified |
| `tests/gpu-delivery-ceiling.js` | Missing original saved grade | Same | Original ceiling case unqualified |
| `tests/proof-size-interaction.js` | Pass | Not needed | Pass |
| `tests/performance/export-parity.js` | Diagnostic completes, records proof-scale ceiling overshoots | Same encoded-file hashes and ceiling metrics, all six scenarios | Not a ceiling pass; existing issue |
| `tests/performance/grade-speed.js --skip-denoise` | Completes; exact Film releases, speed misses below | Earlier paired baseline retained | No timing rerun to chase misses |
| `tools/quick-library-check.cjs` (default 90 s) | Incomplete: 6/33 pictured | Same 6/33 coverage failure | Existing Mac Library gap; no memory violation on either |

Evidence: `codebase/output/performance/p1bv/` contains per-run logs,
`results.jsonl`, exact matrix comparison `base-comparison.json`, and
`export-baseline-comparison.json`. The export diagnostic records 1038–1437-nit
proof-scale peaks for a 1000-nit target, identically encoded on both branches;
its zero exit status is not HDR-ceiling acceptance. Real-RAW HSL full-size
delivery checks do pass the existing decoded ceiling checks. No new universal
export/Proof correctness claim is made.

Missing originals (do not substitute a differently edited sidecar):
`local-test-media/inputs/Affinity_DSC06898_DisplayP3_Linear_32f.exr`,
`local-test-media/inputs/Darktable-highlight-reconstruction_DSC06451.exr`, and
`output/test-photos/saved-grades/DSC07060.ARW.hdrf`.

Final clean timing pass: Stock 16.96, Print 7.41, Grain 16.85 and lens Strength
12.42 displayed frames/s, with exact release for each. All remain below 20.
Print is more than 10% slower than the earlier 8.35 result; final HSL timings
also exceed the earlier timing band (Grade PRD). These unexplained movements
are recorded for Steve to try, not chased with more runs. See the performance
table for the complete final timings and conditions.

Final fast suites: Node **958 passed / one skipped**; Python **3314 passed /
145 skipped / one existing xpass**, no failures. The three read-only project
hashes are unchanged. No check reached the 30-minute cap; missing-input runs
were stopped after their explicit file error rather than left idle. The
temporary base worktree, task-created profiles/spools and intermediate grain/
float renders were removed. Output started at 6.0 GB and finishes at **6.2 GB**
(below 100 GB). The small retained logs, numeric summaries and review captures
are in `codebase/output/performance/p1bv/` and `codebase/output/hsl-smooth/`;
the review folders can be removed after Steve has reviewed them. No release
check, push, merge, packaging or installer build was run.

**Open work / Decisions for Steve:**
- Try the direct Fit drags and judge whether the improvement feels worthwhile;
  the minimum-machine 20 frames/s acceptance still needs work.
- Try Print Contrast and HSL Show selection before any more timing runs;
  final Print and HSL exceed the agreed 10% timing band, and one warm 100%
  Show selection takes 1.079 s. No speed acceptance is claimed.
- Transfer the three original fixtures above for the unqualified cases.
  Existing stock/lens output-limit failures remain failures; only Steve can
  approve a changed requirement, never a test relaxation just to pass.
- Tiled interactive grain needs a viewport-aware settlement check before it
  can be enabled. Until then, native/tiled drags keep full quality and may be slower.
- PC follow-up at the release point: native Film drags, direct/tiled lens and
  stock parity, and export/Proof checks; keep PC timings separate.
- No P1-B-specific pixel regression was found against base. This is relative
  regression evidence, not an all-green release or unconditional merge sign-off;
  keep P1-B partial pending the speed review and original-fixture qualification.

### November 13: MacBook Velvia precision diagnostic

On Apple A18 Pro/Metal, the SDR synthetic Velvia physical chain reproduces
mean added GPU/CPU difference 0.104330 levels against the unchanged 0.1 limit;
p99.9 is one level (limit two). This remains a strict film-test failure.
The same chain with grain off is 0.104514; grain alone is 0.020, lens alone
0.090, scatter alone 0.017 and halation alone 0.020. Thus the crossing belongs
to the combined spatial processing, dominated by lens diffusion, not to the
grain field. The GPU's spatial/film intermediates are half-float and its maths
float32; the CPU works in float32 arrays. Accumulated filtering/rounding is
consistent with this small platform-dependent difference; an instruction-level
Metal-versus-PC cause was not proved and no shader change is justified here.

Full finished SDR pixels, decoded from sRGB before the existing
`delivery_colour.compare_finished_pixels`, measure Delta E 2000 mean
0.119114 / p99.9 1.044661, inside the existing perceptual 1/3 limits. All
isolated cases also pass those perceptual limits. The 0.004330-level excess
therefore does not establish a visible defect. **For Steve:** the byte-level
film limit is tighter than the existing perceptual acceptance on this Mac;
it remains failed and was not loosened. No pixel or PC-output change.
The known extreme HDR Neutral maximum-paper-gain failure was not rerun.

`film-stock-parity.js --lane sdr --diagnose-velvia` adds optional isolated
cases; `--diagnostic-output <folder>` captures finished CPU/GPU RGBA without
changing rendering or pass/fail limits. MacBook 1408x794, 1200x800 synthetic
fixture, shared GPU lock; fast Python checks ran concurrently during isolation
(no speed claim). The first diagnostic's JSON pixel lists exhausted Node's
heap; compact captures fixed the diagnostic, and its orphan app/profile were
removed. Final driver completes, failing only the chain and added no-grain
case above. Evidence: `codebase/output/minimum-hardware-film-isolation.log`
and `codebase/output/minimum-hardware-film/perceptual-results.json`.
Raw diagnostic pixel buffers were removed after analysis.

- **Status:** Living document for the Film Look module. Created October 15, 2026.
- **Owner:** Steve
- **Master PRD:** [PRD](../PRD.md)
- **Last status check:** October 18, 2026, against the code.
- **Code:** `film_stock.py`, `film_grain.py`, `film_stocks/` (stock and
  paper data), `models.py` (film fields), the film shaders in
  `webgpu-shaders.js`, the Film Look panel in `index.html`.
- **Build plan (finished, archived):** [Film Look Rebuild Plan](../archive/Film_Look_Rebuild_Plan_2026-10-15.md)
  (phases, slider-by-slider review, risks)
- **History:** [Physical Film Grain Sprint](../archive/Physical_Film_Grain_Sprint_PRD.md),
  [Film Look Improvement Sprint](../archive/Film_Look_Improvement_Sprint_PRD.md)
- **Data sheets:** kept outside the repo in `HDR Finisher Tool/film-datasheets`
  (its README lists every extracted number)

This document says what Film Look is for, how it should behave, and where every
piece of film data comes from. The rebuild plan says how and in what order it
gets built. Update this document when a requirement or a data source changes.

## Current state and open work (October 18, 2026)

**Built:** rebuild phases 1 to 6 including 3b. That covers the physical
order Lens, Negative, Development, Print, Scan, Output (R1 to R3); Neutral
as a stock (R6); slides scanned directly (R8); stock-owned defaults with
reset dots (R10); sparse Looks (R11); the physical lens filter; the
Development, Print and Scan controls; and halation Hue Offset and
Saturation. There are 17 stocks plus pushed Portra 800 variants, and
film-by-paper tables for Kodak 2383 and Fujifilm Crystal Archive.
`reference_model` and the old desaturation sliders are removed.

**Open, in order**

1. **Steve's by-eye check** of Portra 400 grain, the Looks and the lens
   filter.
2. **Grain data:** most stocks use estimates. Only some are confirmed from
   data sheets (section 5.5). Fujifilm stocks, Ektar, slide films and
   Vision3 are estimates; Verita and pushed-Portra figures are missing.
   Precise per-layer Vision3 grain needs a later renderer phase.
3. **COLOR-DESAT-01 built October 27:** Highlight and Shadow Desaturation
   are general Color controls in both lanes, before HSL and Film Look.
   The film plan can rely on them; default amounts are exactly neutral.
   Range starts and fade widths await Steve’s eye; see [Grade](grade.md).
4. **Decision D4** (true grain sub-layers against the cheap approximation)
   is still open.
5. **Lens filter speed:** +47 ms (Black Pro-Mist) to +84 ms (worst
   CineBloom) per render. Steve was asked to try it.
6. **Later: CPU grain speed (Steve, November 15, 2026).** When the GPU
   preview is not used, CPU film grain is very slow: an SDR switch on
   DSC07752.ARW waited minutes while all 12 CPU workers built grain
   (`film_grain.py` reduced previews take 4 x 4 samples, each rebuilding a
   full grain field). The CPU is the fallback route, so consider making it
   faster later, along with other very slow CPU steps. Grain output must not
   change. Not started; first measure the whole wait (AGENTS.md, "Speed
   where it is felt").
7. Known failures, recorded in [known limitations](../../known-limitations.md):
   Black & White Direct/Tiled mismatch, uncompressed extreme HDR on
   Neutral.
8. Optional, later: more papers (Supra, Ultra, Ektacolor Edge, 2393), Push/Pull
   data for stocks other than Portra 800, bleach bypass, halo warmth, separate
   core/halo/bloom lens controls, black-and-white film stocks.

**Print Exposure readout (October 23, 2026).** Display signed EV with two
decimal places. The control operates in stops; rounding its value to a whole
percentage hid small adjustments even while the picture changed.

## 1. Purpose

Film Look makes a finished digital picture look as if it was shot and printed
on real film, in both the HDR and the SDR versions. It is the last creative
stage before export.

## 2. Who uses it and how

- Most people start from a **Look** (a complete recipe) and change two or three
  things.
- Some pick a **stock** and build from there.
- Few work through every stage, but the panel is ordered the way light travels
  through film, so each control has an obvious place.

## 3. Requirements

### 3.1 Process and order

R1. The panel and the processing follow the physical order:
Lens -> Negative -> Development -> Print -> Scan -> Output.

R2. Each effect happens at its physical point: lens diffusion, film softness
and halation act on the light before the negative's curve; grain is added in
the negative's density before printing; printer filters, preflash and the
paper act at the print stage.

R3. Look Strength mixes the whole module with the unprocessed picture.

Phase 2 implements this processing order in CPU preview/export/Proof and both
WebGPU routes: existing lens diffusion -> resolution scatter -> halation ->
negative curves/couplers -> density grain -> print -> scan. Slides skip print
and scan the grained film density directly. Look Strength mixes the completed
module once, before independent Detail structure, vignette and output handling.
Signed stock colour survives until that mix; clipping earlier changes partial
mixes. Neutral/off Film Look remains a true bypass.

Delivery resizing and sharpening now resample the completed scan, including
grain, before the output limiter. The grain field, controls and calibration are
unchanged; grain's placement changes its appearance. The existing creative
Film Response controls remain temporarily after scan until Phase 3 removes them.

R4. HDR: highlights above paper white keep their ratios, as the film stock
stage does today. The SDR version can copy the HDR settings once
("Match HDR film look") and stays independently editable.

### 3.2 Stocks and papers

R5. Stocks come from spektrafilm's profiles (Andrea Volpato, CC BY-SA 4.0),
baked into HDR Finisher tables. The credit is shown under the Stock menu and in
`THIRD_PARTY_NOTICES.md`.

R6. "Neutral" is a stock: a straight response, so every control works without a
real stock. There is no separate hand-built tone curve.

R7. Each stock prints on its own matching paper by default. A short list of
alternative papers is offered (proposed: Kodak 2383 cinema print, Fujifilm
Crystal Archive, one punchier Kodak paper). The full Endura family is not.

R8. Slide films are scanned directly, not printed.

### 3.3 Presets

R9. Three layers:

1. **Stock character:** a stock sets its colour, tone, halation, grain and paper.
2. **Stage presets:** change one stage only.
3. **Looks:** stock, paper and every stage.

R10. Each control is either "from the stock" or "set" (by hand or by a stage
preset). Changing the stock updates only controls that are still from the
stock. A set control shows a dot; clicking it returns the stock's value.

R11. A Look stores only its stock, its paper and what it deliberately changes.

### 3.4 Quality bars

R12. The GPU preview matches CPU export within the existing film-stock and grain
parity tolerances.

R13. Grain is resolution-independent and identical whether a frame is rendered
whole or in strips.

R14. Every per-stock default traces to a source listed in section 5, or is
marked as an estimate there.

### 3.5 Out of scope

Spectral and colour-space settings of spektrafilm (baked in), print glare
texture, gate weave and flicker, Negative-only / Print-only modes, bleach bypass
(possible later), migration of old projects (Steve, October 15, 2026: old
projects do not matter for this rebuild).

## 4. Controls

The full old-to-new mapping is in section 6 of the rebuild plan. Summary of the
target panel:

| Stage | Controls |
|---|---|
| Top | Shared Preset button for Looks; Look Strength; Film stock card and credit |
| Camera | Format dropdown, Capture, custom dimensions; Film Exposure; Lens shortcuts, Lens Filter, Strength, Size |
| Negative | Stock Color, Stock Tone, Color Separation, Halation tile, Film Resolution, Grain tile with Tone response trims and maps |
| Development | Push/Pull |
| Print | Paper, Print Exposure, Print Warmth, Print Tint, Preflash, Print Contrast, Shadow Contrast, Highlight Contrast |
| Scan | Scan sharpening, Lab levels |
| Output | Informational HDR/SDR output note; SDR Match HDR film look sits at the top |

## 5. Film data: sources and confidence

Labels used below:

- **Confirmed:** read directly from a named source.
- **Spektrafilm estimate:** spektrafilm's own value, which spektrafilm itself
  describes as approximate (for example, "eyeballed" or a midpoint of a range).
- **Proxy:** confirmed for a closely related film, used for this one.
- **Estimate:** our own placement, with the reasoning given. To be checked by eye.
- **Missing:** no value yet.

### 5.1 Colour and tone curves

| Data | Status | Source |
|---|---|---|
| Characteristic curves, spectral sensitivities, dye densities, for every stock and paper | Confirmed (as spektrafilm's profiles) | spektrafilm `data/profiles/*.json`, built by its author from Kodak and Fujifilm data sheets and published papers. Read at commit `3bb2c2d` (June 7, 2026) |
| Default paper for each negative stock; none for slides | Confirmed | spektrafilm profile `target_print` field; positive films use `scan_film` |
| DIR coupler strengths (Color Separation baseline) | Spektrafilm estimate | `runtime/params_builder.py`: negative-film values are noted there as "just eyeballed, optimize!" |
| Neutral printer filter values per stock and paper | Confirmed (as spektrafilm's) | spektrafilm `data/filters/neutral_print_filters.json` |

Phase 1 implemented October 15, 2026, from the same pinned revision
`3bb2c2d2801ff68b92019cf1dbcbb133d60832bc`: all 20 camera profiles
(16 negatives and 4 slides), 44 stock/paper manifests. Every negative has its
own default paper plus Kodak 2383 and Fujifilm Crystal Archive Type II,
omitting duplicate combinations. There are three distinct print media in the
data, including Kodak Portra Endura. No other papers were baked.

Shipped format: `hdr-finisher-film-stock/2`, JSON manifests tagged
`hdr-finisher-film-arrays/1`, referring to shared compressed little-endian
float32 `arrays/<sha256>.npz` files. Total film-data folder: approximately
18.69 MB, previously 14.00 MB (decimal MB, including license and changelog).
All rendering numbers of the six original stocks are identical as float32.
Both packaging specifications already include the whole film-data directory.
The backend expands the arrays for the GPU, and can load an alternative paper
with `load_film_stock(id, paper)` or `GET /api/film-stocks/{id}?paper={paper}`.
The existing Stock menu uses only each stock's default; no Paper picker yet.

Names, still/cine use, anti-halation and default papers are copied from the
profiles without estimation. Upstream `positive` is stored as `slide`.
Slide film uses the positive-film silver-density coupler calculation and scans
film density directly, with no print curve, print glare or paper. Print Warmth,
Print Tint and Preflash consequently have no effect on slides. The upstream
parameter object requires a dummy print profile to be constructed; that paper
is bypassed and is not stored as a slide's paper.

The existing 33-cubed sampling approximates the full spectral simulation.
A deterministic probe of 1,000 random colours plus a 256-step grey ramp found
maximum differences of about 6.5 display levels (out of 255) for C200, 2.8 for
Vision3 500T, and 1.3 or less for each slide. These are interpolation differences
from spektrafilm, not preview/export disagreement; GPU/CPU parity passes its
unchanged tolerance. No table resolution or pinned tolerance was changed.

Phase 3 follow-up probe, October 15, 2026: a fresh reproducible sample of 1,000
uniform linear-sRGB colours in [0, 1] (NumPy seed 0) plus a 256-step grey ramp,
compared with the full spectral pipeline at the same pinned revision. Error is
absolute channel difference after clipping to [0, 1] and sRGB display encoding,
in levels out of 255; the mean includes every RGB channel of all 1,256 samples.
C200: mean 0.1388, maximum 1.2232; worst is the red channel of saturated green
input RGB (0.06004, 0.91791, 0.27951). Vision3 500T: mean 0.3151, maximum 1.2530;
worst is the red channel of green input (0.02168, 0.99097, 0.29621); other large
errors are green/cyan colours. These are a new, specified sample set, not a
reconstruction of the earlier probe (whose exact samples/seed were not specified in the earlier PRD).
They do not replace the earlier reported maxima. Scanner sharpening, spatial
and random effects are disabled; print glare uses the baked constant mean.
Reproduce with `codebase/tools/probe_film_stock_tables.py`, using the existing
bake Python environment and pinned checkout under `output/`. No table size,
data or tolerance changed.

Open paper recommendation (not a shipping decision): provisionally Supra
Endura rather than Ultra Endura. Compared with Portra Endura, Supra's fitted
curves have higher peak slopes in all three layers; Ultra's increase is more
concentrated in blue. This is a curve comparison, not a visual paper trial.
Either additional paper is estimated to add about 6.7 MB across all 16
negatives, using measured current compressed-table sizes. Keep the current
20-stock set and three distinct print media pending Steve's choice; no extra
paper was baked for this recommendation.

### 5.2 Halation

| Data | Status | Source |
|---|---|---|
| Still or cine base (sets spread: 65 µm still, 50 µm cine) | Confirmed classification; spread is a spektrafilm estimate | Profile `use` field; spreads from `params_builder.py`, derived from base thickness ranges |
| Anti-halation layer: strong, weak or none | Confirmed classification | Profile `antihalation` field. Kodak confirms rem-jet backing on Vision3 (500T sheet H-1-5219t) |
| Halation strength per colour | Spektrafilm estimate | `params_builder.py`: "a1 midpoints" of ranges from the author's private notes |

### 5.3 Grain

Kodak's Print Grain Index (PGI): 25 is the visibility threshold; 4 points is one
just-noticeable step; 35mm negative, diffuse enlarger, 14-inch viewing.
Diffuse RMS granularity: standard deviation of density at a 48 µm aperture,
times 1000. **PGI and RMS are different scales and cannot be converted into each
other.** Fujifilm also states that its negative and reversal RMS values cannot be
compared.

| Stock (spektrafilm id) | Value | Status | Source |
|---|---|---|---|
| Ektar 100 (`kodak_ektar_100`) | PGI under 25 / 38 / 66 at 4x6 / 8x10 / 16x20 | Confirmed | Kodak E-4046, January 2025 |
| Portra 160 (`kodak_portra_160`) | PGI 28 / 50 at 4x6 / 8x10 | Confirmed | Kodak E-4051, January 2025 |
| Portra 400 (`kodak_portra_400`) | PGI 37 / 59 / 89 | Confirmed | Kodak E-4050, January 2025 |
| Gold 200 (`kodak_gold_200`) | PGI 44 / 64 | Confirmed | Kodak E-7022, June 2023 |
| Ultramax 400 (`kodak_ultramax_400`) | PGI 46 at 4x6 | Confirmed | Kodak E-7023, February 2016 |
| Portra 800 (`kodak_portra_800`) | PGI 48 / 70 | Confirmed | Kodak E-4040, January 2025 |
| Portra 800 pushed 1 and 2 stops (`kodak_portra_800_push1`, `_push2`) | None | **Missing.** Estimate: coarser than Portra 800 | Kodak gives no pushed PGI |
| Vision3 50D, 200T, 250D, 500T (`kodak_vision3_*`) | Per-layer RMS curves across the tonal range | Confirmed curves; visual readings are **Estimate**, section 5.5 | Kodak sheets: 50D (March 2022), 200T brochure (revision code 1167.25), 250D (March 2022), 500T H-1-5219t (July 2015) |
| Verita 200D (`kodak_verita_200d`) | None | **Missing** | No sheet found |
| Fujifilm C200 (`fujifilm_c200`) | RMS 4 | Confirmed, but cannot rank | Fujifilm data sheet (published September 2019) |
| Fujifilm Superia X-tra 400 (`fujifilm_xtra_400`) | RMS 4 | Confirmed, but cannot rank | Fujifilm data sheet (September 2019) |
| Fujifilm Pro 400H (`fujifilm_pro_400h`) | RMS 4 | Confirmed, but cannot rank | Fujifilm data sheet (September 2019) |
| Velvia 100 (`fujifilm_velvia_100`) | RMS 8 | Confirmed | Fujifilm data sheet (September 2019) |
| Provia 100F (`fujifilm_provia_100f`) | RMS 8 | Confirmed | Fujifilm data sheet (September 2019) |
| Ektachrome 100 (`kodak_ektachrome_100`) | RMS 8 | **Proxy:** figure is for Ektachrome E100G/E100GX, an older emulsion. Not confirmed which Ektachrome spektrafilm's profile models | Kodak E-4024, September 2009. Current E100 sheet (E-4000) **missing** |
| Kodachrome 64 (`kodak_kodachrome_64`) | Described only as "extremely fine grain" | **Missing.** Estimate: close to the RMS 8 slide films | Kodak E-55, August 2003 |

Notes on using these numbers:

- The three Fujifilm negatives all read RMS 4, so they cannot be told apart from
  their sheets. **Estimate:** place each next to the Kodak stock of the same speed
  (C200 near Gold 200, X-tra 400 and Pro 400H near Ultramax and Portra 400).
- Doubling the enlargement (4x6 to 8x10) adds about 21 to 22 PGI points for every
  Kodak stock that lists both. **Confirmed** from the sheets; it can calibrate how
  grain grows with Film Format.
- How a PGI number becomes our Grain Amount and Size is **our calibration (initial Phase 4 placement in section 5.5), not manufacturer data**. It will be fitted to the Kodak stocks and checked by eye.
- Spektrafilm itself has **no per-stock grain**: all stocks use the same settings
  (`runtime/params_schema.py` `GrainParams`; `model/grain.py` has a to-do note
  for per-stock RMS granularity).

Size follow-up, October 15, 2026: **preview grain fix implemented; the rest
of Phase 3 and Phase 3b are still pending.** Steve chose the full-resolution
export, downsized, as the reference. Reduced GPU Direct/Tiled and CPU fallback
now average samples of the native grain field in film density, before print.
Native 100%, export and Proof keep the original single-sample field. This is
bounded box quadrature, not an exact full-resolution render followed by Lanczos;
individual noise pixels therefore need not coincide with the downsized scan.

`tests/performance/film-grain-size-diagnostic.js` is now pass/fail. It generates
a 2400 x 1600 four-patch image and a separate flat-grey image, compares the real
native export with actual automatic Fit (1520 x 1013 here), half size and native
size, and covers 35mm/Super 8, SDR/HDR, Direct/Tiled and CPU fallback. All four
patch interiors are checked. Reduced grain must stay within 15% in mean channel
RMS and within one 8-bit level in RMS and channel mean. This fixed visual
allowance rejects the previous visibly stronger ~30% grain while allowing the
bounded integration approximation; inspected side-by-side crops have similar
fine texture. Existing native whole-frame limits remain mean <= 0.1 and p99.9
<= 2 levels, rather than applying them separately to difficult stock colours.
The diagnostic writes generated media and comparisons to ignored output only.

Validation: 180 patch/route/size comparisons pass; worst grain-strength error
13.9%, worst channel mean bias 0.356 levels. Native whole-frame mean is at most
0.0654 levels and p99.9 is 1. Direct/Tiled images are byte-identical. A fresh end-to-end rerun of the complete 180-case matrix also passes,
including regenerated native exports and CPU fallback images. Existing grain parity passes all ten cases without changed
limits. Fast checks: 483 JavaScript and 2094 Python passed, three Python skipped.

Cost: reduced grain evaluates 4 samples at these Fit sizes, up to 16 at smaller
scales, instead of one. The grain portion of GPU work increases accordingly;
CPU fallback also visits more native-scale grain cells and can be substantially
slower. No controlled before/after whole-preview timing was taken. Steve should
try Fit and zoom/pan responsiveness with grain enabled. Scales smaller than the
tested Fit/half sizes use the same bounded approximation but are not covered by
this acceptance matrix. See the Phase 3 continuation below for control work.

Phase 3 work in progress, October 16, 2026: shared paper morph/scanner preparation
is committed in `efec862`; panel/model/CPU/GPU wiring and Neutral are committed
as work in progress in `7db66fc` and are being validated. Phase 3 is NOT complete and Phase 3b has NOT started. Push/Pull uses
whole stops from -2 to +2; Portra 800 +1/+2 select the measured profiles, all
other positions use approximate film gamma `2**(0.2*stops)`. Paper contrast
factors span 0.5..2. Negative-paper fast layers are assigned to image highlights,
mid/slow layers to shadows (the enlarger reverses exposure); negative Highlight
Contrast also blends toward upstream developer exhaustion. All three shipped
paper profiles are negative in the pinned data, including Kodak 2383.

Scan Sharpening defaults to 0 to keep Neutral unprocessed; 70 matches upstream's
0.7 amount, with its 0.7-pixel RGB Gaussian unsharp mask. This differs from
Detail's edge-qualified structure. It runs before the single Look Strength mix.
The GPU reuses its existing textures, adding scan/copy passes and at most three
source pixels of neighborhood reach; no existing blur cap or comparison limit
is raised. Lab Levels calibrates the scanner only; it does not also re-expose
the camera or enlarger as upstream's linked exposure corrections can do. No controlled before/after latency measurement is available.

Neutral uses an analytic log-density negative and a synthetic three-layer
paper whose scanner inverts the same sampled baseline. Its default is straight;
the alternative paper selections use the measured paper/scanner data, without
borrowing any measured negative's colour matrix or couplers. Stock Color/Tone
only mix existing character; a straight Neutral baseline has none to invent. Its Lab Levels
uses the upstream 1%/98% encoded-sRGB endpoint convention. This is an explicit
synthetic stock choice, not measured manufacturer data. Default Neutral bypasses
the stock allocation entirely. The two measured push entries leave the menu;
slide Print controls show "Slides have no print". Existing projects/presets
using removed response, desaturation or halation sensitivity fields are affected;
no compatibility path is kept. Four Looks await rebuilding in Phase 5.

Validation in progress: all 32 expanded HDR stock/control cases pass, as do
all 31 previously expanded SDR cases. Four initial HDR failures exposed a
stock-only return matrix that differed from the exact CPU CAT02 conversion;
that conversion is corrected without altering the general shader conversion.
The remaining strong Neutral HDR case exposed independent ACES half-float
rounding near an sRGB gamut boundary. Neutral HDR now chooses among nine nearby
representable triplets by weighted sRGB error, at the raw-film and scanner
writes. The case improves from p99.9 10 levels to 1, below the unchanged limit
of 2; mean is 0.052 levels. Texture formats, allocations and GPU limits stay
fixed. This adds arithmetic only to Neutral HDR; its time cost is not measured.
The focused Proof/export group passed 94 checks; three additional real-encoder
checks using the physical controls match Proof and export byte for byte.

Steve explicitly approved the limited retired-control test replacement on
October 16. Physical paper/scanner and removed-field rejection checks replace
the old artistic response/desaturation and compatibility checks; all 198 GPU
positions, numeric tolerances and budgets remain fixed. Schema snapshots and
fixtures now use the current model. Existing matching fixtures simply drop the
retired artistic settings: they have no physical equivalent, and inventing a
translation made their calibrated fits unstable. The original match-quality,
CPU-certification and monochrome assertions remain, and all 11 match checks
pass. Physical-control effects are independently tested. JavaScript: 483 pass.
The complete Python run and final Fit-grain check are still in progress.

The strict end-to-end paper tone monotonicity checks use the straight Neutral
negative (as the retired default-response checks did), retaining the 2e-6 bound.
All three measured papers also have direct curve monotonicity checks with that
same bound and independent agreement with the pinned upstream equations. The
complete measured negative/coupler chain has a tiny pre-existing toe reversal
which extreme paper controls amplify to about 0.0014 of one 8-bit level; the
manufacturer data has not been altered to conceal it. Phase 3 acceptance and
Phase 3b remain pending until required checks finish.

A further extreme-value probe found that valid Neutral settings (Push +2,
Print Exposure -3, all three paper contrasts +100) can exceed half-float's
65,504 limit. On this GPU the existing preview clips there: readback found no
infinities or NaNs. Steve requested a simple cap comparison first, and
conditionally authorized the final-film alpha scale only if that cap failed.
With a generated 128-to-shadow HDR hue ramp, after the ordinary 400/1000-nit
Peak Fit output stage, explicit capping fails the unchanged limits: added mean
61.517 and p99.9 182 levels (limits 0.1 and 2). The limited scale representation
is therefore selected. CPU export is unchanged. Final film/scanner/Detail
writes store a power-of-two scale in spare alpha; reads decode it, including
retained-picture interpolation. Earlier film-plane passes keep alpha=1.

The Neutral pre-compression brightness measurement also clipped at 65,504.
It now uses the existing bounded float32 maximum algorithm through a separate
final-film entry point, including scale decoding; the audited peak shader and
its existing entry points retain their original byte pins. Image texture sizes,
blur caps, tile budgets and comparison tolerances remain fixed. A small bounded
reduction buffer replaces the half-float measurement grid for Neutral HDR
anchors. There is no controlled latency measurement.

The unchanged CPU's final HDR blend loses float32 precision on these enormous
values; the extreme Neutral preview explicitly reproduces that rounding. The
focused extreme acceptance case then passes: added mean 0.040 levels, p99.9 2
(absolute mean 0.0411). Rare boundary pixels still differ by as much as 196
levels; the percentile check allows those isolated outliers, which must not be
mistaken for byte-exact preview/export identity. Direct/Tiled validation and
final regression checks are still pending; Phase 3 is not yet accepted.

### 5.4 Data still to get

| Item | Why it matters | Where it might come from |
|---|---|---|
| Ektachrome E100 sheet (E-4000) | Confirms the current slide film's grain | Kodak Alaris |
| Digitized Vision3 curves | Visual estimates now read (5.5); precise per-layer fitting would need digitization and a later renderer phase | The saved sheets |
| Pushed Portra 800 grain | Push/Pull grain change | Not published; keep as estimate |
| Verita 200D sheet | Grain for this stock | Kodak |


### 5.5 Phase 4 shipping character calibration (October 16, 2026)

`film_stocks/character.json` stores all 20 stocks and Neutral, every shipped
control's confidence/source, and the upstream tag/halation inputs separately.
`tools/build_film_character.py` regenerates it and its static frontend bootstrap.
No baked colour/tone table or rendering equation changes in this phase.

**Estimate:** Portra 400 anchor Amount **24**, diameter **13.2 micrometres**
(Size **30**). Judge a 35mm 3:2 scan displayed at 6x4 inches, viewed from 14 inches,
with default paper, neutral exposure/print/scan, default grain trims and no lens
filter. This is a first visual calibration for Steve, not a manufacturer slider
value. Change the single `anchor=24.0` in the generator and regenerate to tune
strength for all stocks; the physical diameter stays fixed.

**Estimate:** scale factor `2**((placement-37)/21.5)`, split equally in log space
between grain diameter and Amount (each gets its square root). Size is recovered
from the existing `diameter_um = 6 + .24*Size`. Four PGI points is one noticeable
step, but there is no published percentage increase per step. Choosing a doubling
per 21.5 points is our calibration, not an RMS-to-PGI conversion. Ektar's chosen
24 is an estimate under its confirmed <25 bound. Every derived slider number in
the following table is **Estimate**, even when its input PGI is Confirmed.

**Spektrafilm estimate:** strong/weak/no anti-halation R:G:B strengths are
(.015,.005,0), (.08,.02,0), (.30,.10,.015); still/cine sigma is 65/50 um.
**Confirmed:** the stock tags and default papers come from its pinned profiles.
**Estimate:** Amount = red strength/.42*100 in our additive renderer; Spread is
three sigma converted to percent of a 36x24mm diagonal (our kernel radius is
three sigma). These are projections into our existing edge-qualified glow,
not reproduction of spektrafilm's different scatter kernel. Strong/weak colours
fit the existing tint equation by hue; no-backing uses hue 30, saturation 90
as an approximation to its small blue component. These projection values are
**Estimate**, not confirmed physical halation measurements.

Amount, Spread and Saturation read **100% stock** at the stock's setting;
Hue Offset reads **0** there. Saved values remain ordinary renderer units.
A set control keeps that absolute value when changing stocks, so its relative
readout can change. This avoids changing export/GPU equations. Neutral has no
own grain/halation and uses the existing absolute sliders for deliberate effects.
Amount's slider spans 0-200% stock, Spread 0-400%; typed values can reach the
existing absolute model bounds. Hue/Saturation retain their absolute bounds,
expressed relative to the stock. Enabled/bypass switches remain independent,
not stock-owned: a deliberate bypass stays off when changing stocks.

Only Amount/Size, the four halation controls and Paper are stock-owned.
Paper's saved `default` means the current stock's confirmed matching paper;
slides skip print. Explicit alternative papers survive stock changes, including
through a slide. Portra 800 Push +1/+2 refreshes inherited grain from the two
pushed placements; all other Push/Pull grain remains unchanged (no data).
Stage presets and sparse Looks remain Phase 5; no compatibility path is added.

Before new measurements: physical format pitch must double within 1e-6 relative
when the gate dimensions halve, since it is geometry; this corresponds to our
calibrated 21.5-PGI step, within the documented roughly 20-22 point sheet spread.
This is a scale sanity check, not proof of perceived grain matching PGI.
New numerical mapping round trips allow 1e-6 absolute for decimal metadata;
existing GPU/export tolerances and exact Proof guarantees remain unchanged.
Visual chart readings below have about +/-25% reading uncertainty; this is a
confidence statement, not a relaxed test tolerance.

| Stock | Placement input and status | Amount / Size (Estimate) | Halation Amount / Spread / Hue / Saturation (Estimate) | Paper (Confirmed from profile) |
|---|---|---|---|---|
| `kodak_portra_400` | 37 (Confirmed) | 24.000 / 30.000 | 3.571 / 0.450694 / 21.320 / 100 | kodak_portra_endura |
| `kodak_portra_160` | 28 (Confirmed) | 20.759 / 22.573 | 3.571 / 0.450694 / 21.320 / 100 | kodak_portra_endura |
| `kodak_portra_800` | 48 (Confirmed) | 28.656 / 40.671 | 3.571 / 0.450694 / 21.320 / 100 | kodak_portra_endura |
| `kodak_ektar_100` | 24 (Estimate) | 19.463 / 19.602 | 3.571 / 0.450694 / 21.320 / 100 | kodak_portra_endura |
| `kodak_gold_200` | 44 (Confirmed) | 26.867 / 36.570 | 19.048 / 0.450694 / -32.172 / 100 | kodak_portra_endura |
| `kodak_ultramax_400` | 46 (Confirmed) | 27.747 / 38.587 | 19.048 / 0.450694 / -32.172 / 100 | kodak_portra_endura |
| `fujifilm_c200` | 44 (Estimate) | 26.867 / 36.570 | 19.048 / 0.450694 / -32.172 / 100 | fujifilm_crystal_archive_typeii |
| `fujifilm_xtra_400` | 46 (Estimate) | 27.747 / 38.587 | 19.048 / 0.450694 / -32.172 / 100 | fujifilm_crystal_archive_typeii |
| `fujifilm_pro_400h` | 37 (Estimate) | 24.000 / 30.000 | 3.571 / 0.450694 / 21.320 / 100 | fujifilm_crystal_archive_typeii |
| `kodak_portra_800_push1` | 52 (Estimate) | 30.565 / 45.044 | 3.571 / 0.450694 / 21.320 / 100 | kodak_portra_endura |
| `kodak_portra_800_push2` | 56 (Estimate) | 32.601 / 49.710 | 3.571 / 0.450694 / 21.320 / 100 | kodak_portra_endura |
| `fujifilm_velvia_100` | 24 (Estimate) | 19.463 / 19.602 | 3.571 / 0.450694 / 21.320 / 100 | none (slide) |
| `fujifilm_provia_100f` | 24 (Estimate) | 19.463 / 19.602 | 3.571 / 0.450694 / 21.320 / 100 | none (slide) |
| `kodak_ektachrome_100` | 24 (Estimate) | 19.463 / 19.602 | 3.571 / 0.450694 / 21.320 / 100 | none (slide) |
| `kodak_kodachrome_64` | 24 (Estimate) | 19.463 / 19.602 | 19.048 / 0.450694 / -32.172 / 100 | none (slide) |
| `kodak_verita_200d` | 34 (Estimate) | 22.867 / 27.404 | 3.571 / 0.346688 / 21.320 / 100 | kodak_2383 |
| `kodak_vision3_50d` | 24 (Estimate) | 19.463 / 19.602 | 3.571 / 0.346688 / 21.320 / 100 | kodak_2383 |
| `kodak_vision3_200t` | 34 (Estimate) | 22.867 / 27.404 | 3.571 / 0.346688 / 21.320 / 100 | kodak_2383 |
| `kodak_vision3_250d` | 36 (Estimate) | 23.616 / 29.121 | 3.571 / 0.346688 / 21.320 / 100 | kodak_2383 |
| `kodak_vision3_500t` | 44 (Estimate) | 26.867 / 36.570 | 3.571 / 0.346688 / 21.320 / 100 | kodak_2383 |

All placement sources/reasons are recorded with each stock in character.json.
Neutral's seven defaults (Amount 0, Size 50; halation 0/.2/0/75; Paper default)
are **Estimate**, synthetic design values, with zero own grain/halation.
Ektachrome's historical RMS 8 remains **Proxy**; its current E100 source is
**Missing**. Verita and pushed Portra manufacturer grain figures remain
**Missing**. No estimate above fills those evidence gaps as Confirmed.

Vision3 chart reading method: rendered the saved full chart pages, followed the
right-hand **logarithmic** sigma-D axis and multiplied by 1000. Samples below
are R/G/B at common log-relative-exposure 1.5, 3.0 and 4.5, not at equal density
or equal scene stops between stocks. They support broad within-Vision3 ranking,
not a direct comparison with still PGI. **Confirmed:** the sheets contain the
curves; **Estimate:** all numbers visually read from them and all placements.

| Stock / sheet page | RMS RGB at 1.5 (Estimate) | At 3.0 (Estimate) | At 4.5 (Estimate) |
|---|---|---|---|
| 50D 5203 p3 | 6 / 6 / 9 | 4 / 4.5 / 7.5 | 2.5 / 3.5 / 5 |
| 200T 5213 p2 | 9 / 9 / 17 | 6 / 7 / 15 | 5 / 6 / 12 |
| 250D 5207 p3 | 10 / 10 / 16 | 5 / 7 / 13 | 4.5 / 5.5 / 9 |
| 500T H-1-5219t p4 | 11 / 13 / 31 | 6 / 8 / 19 | 5 / 6 / 12 |

The toe hump then declining density granularity is broadly compatible with
sparse developed grains giving way to a dense merged field, but the unchanged
renderer is statistically normalized and its default response trims are flat.
It does not reproduce these per-layer curves or make size exposure-dependent.
This phase checks and records that limitation; changing the grain model would
violate its scope. Slide films share the finest-negative estimate; reversal RMS
is not treated as comparable with negative RMS.

## 6. Acceptance

- Every control does something visible at its default range, alone (no control
  that only works when another is raised).
- No two controls do the same job.
- Switching stock inside a Look keeps the user's own settings and updates the rest.
- Every per-stock default in the shipped data traces to section 5.
- GPU and CPU export agree within the parity tolerances.


Phase 3 range validation, October 16, 2026 (acceptance still blocked): the
retained production patch changes only final ideal-Neutral HDR film/scanner/
Detail storage and readers, plus its float32 highlight-anchor reduction. The
original pinned peak-reduction source, CPU export, all tolerances, texture
sizes and blur/memory ceilings are unchanged. Steve's cap-first test found
clipping at 65,504, no infinity or NaNs; the explicit safe cap fails after HDR
compression at added mean 61.517 levels, p99.9 182. The selected alpha scale
passes the compressed extreme fixture at about 0.040 added mean and p99.9 2,
although rare boundary pixels can differ by 196 levels. Fast checks pass:
483 Node; 2,132 Python, three skips. The expanded stock/control matrix passes
65 of 66 comparisons. Its new maximum-gain Neutral HDR case WITHOUT output
compression fails at mean 3.201, p99.9 250. This is not accepted or waived.
A temporary linear-sRGB storage experiment failed and was removed. An isolated
full-precision-final-pass diagnostic still fails at mean 0.128, p99.9 22, showing
that changing only final storage precision is insufficient. A further base-pass
probe was invalid due to a temporary format mismatch and supplies no evidence;
all probe code was removed. Broader changes before the final film passes exceed
the expressly limited range-fix scope and need Steve's decision before proceeding.
New Neutral Scan/Detail range Direct/Tiled cases are byte-identical at 256/512;
two Black & White-only cases on that extreme input fail separately, recorded
without investigation. Fresh Fit-grain acceptance passes all 180 comparisons;
previous ten-case grain parity and 94+3 Proof/export checks pass. No push or
installer. Phase 3 remains unfinished; Phase 3b has not started.


Phase 3 documentation follow-up, October 16, 2026: the colour-pipeline and
four control/usage references describe Development, physical paper contrast,
Print Exposure, Scan Sharpening and Lab Levels, remove retired Film Response
settings, and identify the existing Looks as awaiting Phase 5. Documentation
only; uses the preceding 483 Node / 2,132 Python results and the recorded focused
checks. The uncompressed extreme Neutral HDR failure above remains unresolved;
these references document the controls, not Phase 3 acceptance.


Phase 3 completion, October 16, 2026: Steve's conditional range decision was
resolved by a direct pre-rebuild main e4274ae run. Exposure +8 with compression
off reproduces half-float clipping and wrong colours (mean 2.936, p99.9 255);
the full settings and new Neutral stacked trigger are in known-limitations.md.
No earlier precision extension or control-range narrowing is required under
his decision. The retained final Neutral fix passes the compressed extreme
case; CPU export and numerical/budget pins remain unchanged. Phase 3 is now
complete: Fit grain acceptance 180/180; physical Development/Print/Scan and
Halation committed; Node 483 and Python 2,132 pass (three skips); ordinary
control matrix passes with the documented extreme uncompressed exception.
Two separate Black & White-only Direct/Tiled failures on the extreme fixture
remain recorded and uninvestigated. No new code changed in this documentation
commit; the preceding production fast and focused checks remain applicable.
Phase 3b may now begin. No push or installer.


Phase 3b complete, October 16, 2026: None / Black Pro-Mist / Pro-Mist /
Glimmerglass / CineBloom replace all five retired Bloom fields across the model,
CPU, GPU, UI, presets and current guides. Strength spans continuous 1/8-2;
Size spans 0.25-4, default 1. The energy-normalized pinned-upstream mixture has
27 Gaussian components, with per-component bounded renormalization, film-plane
format sizing and the unchanged stage order. Full-resolution CPU export and
Proof use the same new lens model; their identity checks pass. Existing stock
data, grain, halation and resolution are unchanged by Phase 3b. GPL credit is
in THIRD_PARTY_NOTICES.md. The cap/tail table and decisions are in the rebuild
plan; extreme Super 8 shapes are substantially tighter than uncapped upstream.

Final checks: 486 Node and 2,158 Python pass, three Python skips. Corrected
preview/export matrix: 128/128 pass, worst added mean 0.070 levels, p99.9 2,
inside unchanged 0.1/2 limits. Direct/Tiled: 128/128 byte-exact pixel comparisons;
focused startup/worst-lens smoke passes after fixing the Library import. The
initial native tile differences were corrected with integer pixel interpolation
and its edge support, without raising individual/composed blur caps, GPU image
allocations, memory ceilings or tolerances. Match can safely reject the recorded
coloured lens target; retired calibration Bloom has no invented replacement.
Existing extreme uncompressed HDR and two separate Black & White-only tile
failures remain as previously recorded. The unrelated Library pause HTTP 422
warning remains uninvestigated. No broad release sweep, push or installer.

Warmed timing: five measured repeats after one warm-up, real Darktable highlight
reconstruction DSC06451 EXR, HDR lane, 1520x1013, grain off, standard-range canvas
capture. Median forced GPU render: None 3.3 ms (2.8-6.3), Black Pro-Mist 1/2,
Size 1, 35mm 49.8 ms (48.7-53.1), CineBloom 2, Size 4, Super 8 86.8 ms
(85.1-94.9). Added cost is about 47 / 84 ms, well beyond the pre-recorded 5%
allowance and explained by the 27-component, 55-pass quarter-grid filter.
These are warmed forced-render timings, not whole-app interaction or native-size
latency guarantees. None bypasses the filter; active filters reuse existing
scratch images. No further timing sweep is needed; Steve should try dragging,
zooming and panning. Reduced grain separately costs 4-16 native samples instead
of one, and Phase 3 Scan adds passes; no controlled Phase 3 whole-preview timing
was taken.

Visual inspection: Black Pro-Mist 1/2 gives a restrained soft glow around shop
signs/lamps while retaining the dominant bright shop, dark street and reflections.
The maximum CineBloom/Super 8 recipe makes a much larger coloured veil and softens
signs, while the lit shop/signs remain brightest. This was an HDR-source picture
viewed through a standard-range diagnostic capture, not a physical HDR display
certification. Constant-field/channel energy checks pass; no additive brightness
term is used. Consider halo warmth as one later optional control; separate
core/halo/bloom controls are deferred. Phase 4 stock character and from-stock/set
tracking are next; Phase 5 Looks and Phase 6 panel polish remain unfinished.


## Phase 4 implementation completion (October 16, 2026)

Picking a stock now fills its grain, halation and matching paper. Seven owned
controls track inherited/set state independently in HDR and SDR; manual edits
show a reset dot, and double-click also restores inherited slider values.
Undo/redo, project save/reopen and Match HDR preserve ownership. Deliberate
bypasses remain independent. Existing projects have no ownership flags and
therefore treat these controls as inherited on their next stock change; there
is no migration. Existing full Look recipes await Phase 5.

Character metadata and its browser bootstrap share a generator. PRD section 5.5
records every shipped stock value, source and confidence. Portra 400 starts at
Amount 24, Size 30, for a 35mm scan displayed 6x4 inches at 14 inches viewing
distance. Change anchor=24.0 in codebase/tools/build_film_character.py and rerun
with the repository Python to tune Amount across the scale. Steve has not yet
judged this starting estimate. Vision3 charts were read visually as estimates;
precise layer fitting is unfinished and would require a later renderer phase.
The geometric format check passes, but does not certify perceived graininess.

Final checks: 493 Node tests pass; 2,181 Python tests pass, three skip. Stock
preview/export comparisons pass 10/10 (still, cine, slide, Neutral, set controls,
both lanes); grain comparisons pass 12/12. Existing mean 0.1 / p99.9 2 display
level limits are unchanged. Live UI checks pass selection, equal-value set,
dot/paper/double-click reset, relative slider/typed input, undo/redo and Match
HDR with independent SDR. No final failure remains. Initial failures exposed
an intended saved-schema signature change, a Hue step-grid issue (fixed), and
a harness assumption that Neutral must allocate a stock table (corrected to
require bypass). No tolerance was relaxed. Existing HDR precision, Black &
White tile and Library pause-warning limitations remain as previously recorded;
no broad release sweep was run.

Commit records: f560e7b adds sourced calibration (Node 493 pass; initial Python
2,157 pass with only the intended new saved-schema signature failing, three
skip; focused metadata checks pass). d68c215 adds ownership and reset controls
(focused Python 25 pass, including the updated intended signature; Node 493
pass). The final validation/docs commit adds behavior-driven UI and stock/grain
cases and records the final passing checks above. Export/Proof equations,
renderers, stage order, baked stock arrays, shader layouts and limits are
unchanged. No push or installer. Two unrelated untracked Library briefs remain
untouched. No Steve lens feedback arrived during Phase 4.

Next: Phase 5 stage presets and sparse Looks (PRD R11), rebuilding Clean Cinema,
Soft Color Negative, Dense Print and High-Speed Texture on real stocks/papers,
plus Looks for new stocks. Reuse HDRFilmCharacter and stock_overrides; apply
only deliberate preset changes as set. Phase 6 panel polish remains separate.
The exhaustive Phase 4 chosen-versus-alternative record is in the Phase 4 brief.


## Phase 5 completion (October 16, 2026)

Five simple stage menus (Lens, Format, Development, Print, Scan) and all eleven
approved Looks now work in the existing panel. The Film Look header's Looks
button opens the existing preset dialog, which also saves users' Looks. All 38
saved creative controls track deliberate edits, including equal-value edits;
set dots and slider double-click restore inheritance. Stock identity and preview
maps are excluded. Seven stock-varying defaults keep their Phase 4 behavior;
other controls use the unchanged common baseline. Sparse recipes retain stock,
paper and deliberate controls, replacing previous Film Look settings on apply.
Both retired Portra built-ins and the old four recipes are removed, without
migration. Existing old project/preset intent is not upgraded; re-save current
Looks for sparse behavior. HDR/SDR independence and one-time Match HDR remain.

Exact values, every chosen-versus-alternative decision and the complete Claude
Phase 6 mock-up handoff are in
[the Phase 5 brief](../../technical/archive/briefs/codex-brief-film-look-phase-5-presets-2026-10-16.md#phase-5-implementation-record-october-16-2026).
The recipes are creative starting estimates; Steve's visual judgment is pending.
The menus are plain selects, Format is still physically near Grain, and the
existing modal/dots await Phase 6 design. No rendering, calibration, stage order,
stock data, shader layouts, bounds, parity tolerances or export/Proof code changed.

Validation: 497 Node pass; 2,181 Python pass, three skip. Focused Electron UI
at 2560x1440 passes every stage and Look in HDR and SDR, sparse user-Look
save/reapply, switching stock inside a Look, new reset dots, undo/redo and
independent Match HDR. Existing stock-character UI checks also pass. Project
save/reopen uses temporary generated media in the Python check; preset UI uses
an in-memory store to protect Steve's folder. No pixel/render matrix is needed
for these control-only changes, per the brief. No final failure remains. Initial
syntax and ownership-order errors were fixed; a JSON-property-order-only UI
assertion was changed to compare each actual field. Existing HDR precision,
Black & White tile and Library-warning limitations are unchanged.

Commit 0b8be08 implements recipes/ownership/menus with the passing fast and
focused checks above. The following validation/docs commit adds the repeatable
UI helper and these records, using the same passing runs; no production code
changes after them. No broad release sweep, push or installer. Two unrelated
untracked Library briefs remain untouched. No Steve lens/grain feedback arrived.
Phase 6 starts with Claude's panel mock-up, then implementation.

## November 6: modified-state UI polish

Film stage headers use neutral dots instead of Mod counts; the parent module
shows its dot beside Reset. Hover retains the modified-control count. Local
subsection summaries follow the same dot rule. No film values, defaults or
processing changed. Grouped fast checks and the UI review cover this polish.

## November 8: lens-filter tier check measured relative to glow (Steve's decision)

`tests/performance/tier-film-consistency.js` compares how much Pro-Mist and
Black Pro-Mist change between the 4096 preview tier and full size. Pro-Mist
failed at 1.29 times Black Pro-Mist's raw difference against the 1.25 limit,
but Pro-Mist simply glows more. Steve decided on November 8, 2026 to measure
each filter's tier difference relative to its own glow strength (its mean
effect over both tiers) and keep the 1.25 limit on that relative figure, for
both the mean and the peak. Relative to glow, Pro-Mist differs less across
tiers than Black Pro-Mist: 0.288 against 0.348 on November 8 (peak 6.0
against 7.8), so the check passes. No shader or rendering changed; the entry
was removed from the release known-failures list.

## November 11: Format control

Camera has one **Format** dropdown. The shortcut buttons were removed;
the same film-gate choice still controls grain, halation and physical scale.
