### December 16 — Bounded EXR reads and signed RAW preparation

On Mac the desktop backend configures OpenEXR's shared pool before
accepting reads. Keep an existing pool or the ordinary reader if
thread controls are unavailable. The same bands, channels and colour
checks apply to all reads. Mac signed AHD reuses 65,536 curve values
at the existing truncated, upper-clipped coordinates. Negative values
still take the signed linear branch.

Group the existing 16 × 16 noise samples one block row at a time
and find the same eight hot-pixel neighbours in one dilation.
The optional Mac speck filter counts the same connected sites and
stops once a sixth proves rejection. Preserve neighbours below the
absolute floor, both signs, the two-neighbour veto and the original
clamp. Keep the full component test when native support is unavailable.
[Neo comparisons](../../technical/performance-table.md#december-16-2026--first-scroll-exr-on-macbook-neo).

### December 16 — Mac Library gain-map AVIF

Steve approved the faster decoder for Mac Library previews only.
The [Mac build](../../../codebase/tools/avif-rendition-decode/README.md)
keeps its own bounded copy of libavif. Preserve the ordinary Grade
import, Proof, export and final-file validation. An absent helper,
unsupported profile, transform, alpha, malformed output or wrong
dimensions keeps the ordinary utility. Cancellation stops the request.
The SDR base and the existing HDR and SDR conversion rules stay unchanged.

## December 16 — Mac AVIF trial

The [Neo experiment](../../technical/performance-table.md#december-16-2026--isolated-avif-decoder-on-macbook-neo)
compared both entire HDR and SDR arrays on four gain-map AVIFs.
All matched using the existing helper compiled for Apple Silicon.
The helper remains outside the Mac bundle. Keep existing Grade, delivery,
missing-tool and unsupported-format handling. The separate EXR scroll
miss gives no evidence about its source colour.

### December 14, 2026 — Bounded RAW preparation on the Neo

Parallel signed AHD can process 256-pixel squares when all workers,
including eight pixels of overlap on each side, fit the existing strip
allowance. Keep even Bayer origins, the same native filter and the same
half-size sampling. Join the workers on failure and cancellation. Smaller
scratch allowances retain the strip path. Hot-pixel and speck cleanup
gather contiguous phase samples and visit candidate coordinates in batches.
Keep all neighbours in the area test and the same thresholds, noise fit,
border handling, light protection and rounding. Both DJI developments
matched the previous full float32 payloads byte for byte.

### December 2, 2026: faster Grade RAW speck cleanup

Independent Bayer phases now run two at a time where full-session RAW
preparation already uses the shared import workers. The original row strips,
cross-colour light protection and rounding are unchanged. On the MacBook Neo
four paired opens of two 42 MP Sony RAWs put the first Grade picture on screen
0.23–0.67 s sooner. Both full developed sources and their analysis matched
exactly. [MacBook Neo audit and paired timing](../../technical/audits/2026-12-02-mac-interactivity-audit.md).

### December 1, 2026: apply RAW development settings together

The **Raw development** group puts both Pixel cleanup toggles, **Speck
threshold** and Lens correction inside one bordered tile with **Re-develop
source**. Edits are drafts until that button is selected. It is pressed
when the controls match the current source, and raised and highlighted as
soon as they differ. Clicking the pressed button does nothing. Reverting
all drafts makes it pressed again without any re-development.

One Apply develops and saves the complete group recipe as one Undo/Redo
step. Highlight Reconstruction still applies separately and uses the last
applied cleanup and lens settings without consuming pending drafts.

### December 1, 2026: Bayer demosaic review — keep Signed AHD; pre-TCA Denoise floor shipped (Steve approved)

- **Keep Signed AHD as the shipping Bayer default:** A 3-way read-only trial on the MacBook Neo compared shipping **Signed AHD**, a 6-worker signed C prototype of **RCD** (`2.7–3.9×` faster at the isolated demosaic step, `0.300 s` vs `0.942 s` at 42 MP, zero black-level bias), and **Signed LMMSE** (`10.8–15.3×` slower, `11.303 s` at 42 MP) through the shipping Keys 2×2 Lensfun + pre-TCA noise-floor + Clean Grain (50% and 60%) pipeline across 18 crops from 6 RAWs.
  - **Why AHD stays:** Once Keys 2×2 and the pre-TCA floor are active, AHD pairs best with Clean Grain — keeping colours neutral and letting fewer isolated specks survive Denoise. LMMSE produced smaller raw grain (helpful on raw text), but its quieter noise floor let more sharp specks poke through Clean Grain (`IMG_0790` shadow, `DSC00786` body), added cyan/blue edge ringing (`DSC00786` menu) and flat-grey colour blotches, softened chart detail at 60% (`7.4%` vs `20.5%` AHD), and was far too slow. RCD was visually a draw with AHD after Clean Grain (cleaner on `IMG_0790` flame/shadow, but +38% more fine body grain on `DSC00786` and worse dark tails on the Sony lit sign) — not enough to justify a matching Library WebGPU + Micro Grain WGSL rewrite now. Keep RCD documented as a future speed/optional-mode candidate only if cold RAW open speed justifies full CPU/GPU parity work later.
- **Pre-TCA brightness & colour noise floor shipped (`f7f94667`):** When Lensfun actually remaps a RAW for chromatic aberration, a lightweight post-vignette, pre-warp brightness and colour reference is captured and applied as a monotonic per-band floor across Grade WebGPU, CPU fallback, Library, Export, and Proof (authored SDR bases keep their own measurement; non-TCA RAWs and non-RAWs are untouched). Fixed the TCA-induced Clean Grain centre worms (`-89–95%` fine luma) and corner blue ring / centre blue smudge (`-44–48%` coarse chroma) without over-smoothing vignetted corners or softening ISO 100 detail.
- **Full findings, tables, and revisit criteria:** [Demosaicing, Lens Correction Resampling, and Grid-Worm Artifacts — Research Report](../../technical/research/demosaic-lens-resampler-2026-11-30/report.md#6-phase-1b-tca-noise-floor--phase-2-bayer-demosaic-trial-december-1-2026).

### November 30, 2026: Keys bicubic Lensfun resampler with signed central 2×2 clamp (Steve approved)

Lensfun distortion and chromatic-aberration remapping across Grade CPU (`lens_correction.c`), Micro Grain CPU viewports (`remap_region`), Library CPU planar bands (`library_cpu_bands.py`), and Library WebGPU RAW development (`library-gpu-raw.js`) now uses **Keys bicubic (`a = -0.75`)** clamped per channel to its **signed central 2×2 source min/max** instead of 2×2 bilinear interpolation. The smooth 16-pixel coordinate and vignetting grids in Library remain bilinear.

- **Why:** Bilinear phase modulation caused up to a 4:1 noise-variance waffle grid (measured `2.84–3.07×` on real Sony Bayer and Fujifilm X-Trans RAWs before Denoise, and up to `6.43×` on `_DSC7970.ARW` with Distortion + TCA + Simple Denoise). Keys `a = -0.75` matches DNG `WarpRectilinear`, reduces post-Denoise distortion grid modulation to nearly flat (`0.99–1.09×` on Bayer and X-Trans), preserves negative below-black ACEScg shadows and `> 1.0` HDR highlights with no `[0, 1]` floor, and eliminates bright dark-neighbor halo spill around HDR point lights (`0` spill pixels vs `32–84` with a 4×4 clamp).
- **Speed & caches:** When TCA is off, `lens_remap` computes the 4×4 indices and weights once per pixel and reuses them across RGB (`M1-10`). On the Windows PC (Ryzen 5 7600), shipping isolated `correct_frame` runs in `203–215 ms` (42 MP, TCA off), `346–361 ms` (42 MP, TCA on), and `83 / 140 ms` (16 MP Fuji X-Trans). On the MacBook Neo (A18 Pro, 8 GB, separate baseline), shipping isolated `correct_frame` runs in `169 / 236 ms` (18 MP Canon), `373–375 ms` (42 MP, TCA off), `594–622 ms` (42 MP, TCA on), and `134 / 223 ms` (16 MP Fuji X-Trans), with checkpoint-hit Grade backend Lens Apply at `455–535 ms` (18 MP), `1.54–2.19 s` (42 MP), and `598–706 ms` (16 MP X-Trans). Library live-scene cache keys include `_LENS_RESAMPLER_VERSION = "keys-a075-signed-2x2"` for distortion/TCA recipes so previously cached bilinear scenes are not reused.
- **Mac verification status (November 30):** Rebuilt `lens_correction.dylib` via `./codebase/tools/setup.sh`, passed fast Node/Python suites, passed `tests/library-gpu-raw.js` (all 5 RAWs) and `tools/quick-library-check.cjs --single` on the MacBook Neo (1408 × 794), and recorded the separate MacBook Neo baseline in `docs/technical/performance-table.md`. Remaining open before merging to `main`: final MacBook Neo GPU/timing checks covering the merged TCA floor + performance commits (and any longer release check Steve asks for). Research details: [report.md](../../technical/research/demosaic-lens-resampler-2026-11-30/report.md).

### November 29, 2026: shorter waits for Grade RAW changes

Grade develops independent signed Bayer bands on the existing CPU workers.
The bands include the same neighbouring sensor rows and are sized so all
workers together use no more native scratch than one previous strip. The
serial and parallel results match exactly. Lens-only changes can reuse an
exact pre-lens image after the first change. The cache has no cost on a
normal open and does not change DNG or active Edge colour work.

Re-developing keeps the current HDR or SDR view. The cleanup-only history
and automatic apply from this pass were superseded by the December 1 group
above.

### November 26: faster CPU correction for camera DNGs

On CPU fallback, GainMap reuses its horizontal interpolation and can update
the private mosaic-development buffer in place. WarpRectilinear keeps the
clamped float64 cubic, using separate horizontal and vertical passes and
copying identity channels directly. Both corrections use the shared CPU
workers in bounded row bands. GPU routing, opcode order, cancellation,
memory admission and pixel tolerances are unchanged.

The full-size DJI_0071-2 and Leica X2 CPU outputs matched the previous CPU
outputs byte for byte. Both photos also passed the existing Library CPU/GPU
checks for finished HDR and SDR pictures, including borders. On the minimum
Mac, the developed CPU picture appeared in 13.9 s and 3.9 s respectively,
within Steve's 15 s target when the import was admitted. Low available RAM
can still prevent a large import from starting. See the performance table
for stages, test conditions and the observed memory refusal.

### November 25, 2026: Pixel cleanup on by default, inside Raw development (Steve)

**Steve, November 25:** both Pixel cleanup options start on for new photos and
live at the top of **Raw development**, not in their own module. **Even out
harsh specks** drops the Experimental label; the Threshold slider is now
**Speck threshold** and still appears only when that box is checked. The
module's Reset is gone. Grades saved before an option existed keep it off
(a saved grade missing either field reads it as off), so their look does not
change. Re-developing the open photo now keeps its panels open. Measured cost
on this MacBook: both options add about 0.3–0.5 s per RAW development
(42 MP Sony 3.0 → 3.3 s; 20 MP Olympus 1.5 → 1.9 s; 18 MP Canon 1.7 → 2.1 s).
Library and Grade cache keys for unedited RAWs change once with the new default.

### November 17, 2026: optional harsh-speck control (Steve approved)

Pixel cleanup now also contains **Even out harsh specks (Experimental)**,
default off, followed when enabled by **Threshold** ×2–×4, default ×2.5.
Lower thresholds generally act more strongly; changing the slider applies on
release, not during dragging. Both controls use existing components/tokens,
with the existing Bayer eligibility explanation, modified marker and Reset.
The tooltip warns that small stars and thin lettering may soften. Colourful
blobs can remain. Raising the threshold is not a guarantee of protecting stars:
the research's component detector can split a feature at higher thresholds.
Denoise defaults and the original hot-pixel algorithm are unchanged.

**November 19 (Steve’s app test):** on the atrium RAW `DSC01212.ARW`,
the old clamp reduced real signal in all three channels around a small railing
light, by different amounts across the Bayer samples. The finished SDR centre
went from soft purple (95, 89, 127) to saturated blue (42, 82, 138). Positive
signals in red, green and blue now protect the light and the pixels immediately
around it. The centre returns to (95, 89, 127), and the 9×9 finished SDR
window goes from ΔE 2000 mean 7.93 / p95 30.41 against Off to 0.00 / 0.00.
Four nearby lights also match Off in their 9×9 windows. Cached developments
and noise fits for recipes with the option on use a fresh source identity.
On the noisy reference set, the additional protection spares 172 of 208,976
previously changed Canon readings, 31 of 338,068 Sony readings and 35 of
417,576 portrait readings. All three retain over 99.6% of the total absolute
correction. The atrium itself spares 14,830 of 49,120 previously changed
readings. The clean ISO 100 reference DSC04375 spares 167 of 10,670,
retaining 94.6% of the absolute correction. Those are whole-photo sensor
changes, including changes on real features. The fixed marked-spot comparison
lost no successes, and Clean Grain brought two more Canon colour spots to
grain level.

Order: optional hot-pixel removal → optional signed per-phase soft clamp →
Opposed-color evidence/reconstruction → signed AHD → WB/camera transform →
Edge colour → Denoise. The clamp uses the 5×5 same-phase median, sensor-model
noise floor raised by residual MAD, smoothstep threshold ramp, fixed envelope
1.5 and strength .75, both signs, eight-connected same-sign area ≤5 counted
before the always-on two-similar-neighbours veto. After the existing clamp,
only positive reductions are restored around the confirmed three-colour light.
Preserve the research's
outer four same-phase samples (eight sensor pixels), and near-saturation
≥.98 with its 5×5 same-phase context. No median replacement or zero floor.
Changed readings are encoded into the existing DN buffer, retaining signed
black-subtracted values. Bounded strips preserve original context at seams.
Unavailable four-phase noise fits leave input untouched, as with hot pixels.

CPU development and Library GPU RAW preparation share the new sensor step.
When both options are on, GPU preparation also runs the unchanged CPU hot
filter first and explicitly suppresses the later GPU hot filter. The hot-only
GPU path remains. Grade, saved Library developments, export/Proof and Edge
colour re-development all receive the same cleaned sensor source. Off skips
noise fitting and clamping and preserves prior pixels exactly, including old
projects without the fields. There is no migration code. Saved projects,
sidecars, RAW-containing recipes and selective paste carry `even_out_specks`
and `speck_threshold`; rendition-only grading presets keep their scope.
Undo/Redo re-develops the stored recipe.

**Absolute floor included: .005 normalized sensor units.** Shared-lock native
comparison on clean DSC04375 (ISO100) changes 223,318 readings without it and
10,670 with it (95.2% fewer); total absolute DN correction 1,792,391 →334,535.
Noisy IMG_0790 (ISO3200) stays exactly 208,976 changed readings and 14,476,601
absolute DN correction, retaining 100% on both measures. Floors .001/.002
were also measured; the brief records the predeclared selection rule. These
are sensor-change proxies, not proof that every changed reading was noise.
The existing research's star/text warnings still apply. Development timings
are in the performance table.

**Focused minimum-Mac qualification:** full Node 1,108 pass / one skip;
full Python 4,236 pass / 155 skips / one xpass, with the existing deprecation
warning. The final sensor/state set passes 53 tests, with the Gaussian-star
fixture subsequently tightened to FWHM4.24 sensor pixels (23 sensor tests pass).
The GPU driver passes 128 cases / 768 finished SDR/HDR comparisons at unchanged
limits, including 32 byte-identical old/explicit-Off GPU recipe pairs. Real
DSC00264/IMG_3129 checks pass with both options enabled: CPU/GPU Grade and saved
Library GPU agreement, identical encoded Proof/export, restored controls,
input-only slider movement, exactly one development on release and Reset.
The separate five-photo Library GPU RAW and default Edge colour checks pass.
Plain 90-second Library passes 9/9 visible photos; all ten Single steps pass.
Both run in visible plain Electron at 1408×794 under the same shared lock.
This is focused qualification, not a release check.


### November 17: Steve's initial hot-pixel decision and implementation

**Steve, November 17, 2026:** add a RAW development section named **Pixel
cleanup**, initially containing only **Remove hot pixels**, off by default.
No strength, cold/dead-pixel mode or camera defect maps. Leave it off unless
isolated stuck bright sensor pixels are visible: one photograph cannot always
distinguish a defect from a tiny star or glint.

The implementation in this commit follows the approved single-photo filter in
`../../technical/research/denoise-v1-2026-11-16/raw-pixel-cleanup.md`:
signed per-phase black/white normalization → optional cleanup → Opposed color
highlight reconstruction → WB/AHD → camera/ACEScg → Edge colour → Denoise.
Detection exceeds all eight same-phase neighbors by both 8σ and 0.02; an
adjacent other-colour rise above 2.5σ and 2 DN vetoes repair. Context ≥0.98
and the four-pixel border are preserved. Repair averages the most consistent
opposite same-phase pair, always reading the original mosaic. Four provisional
phase noise estimates come from bounded samples of this photograph, not a
camera calibration; unavailable estimates leave the mosaic untouched.

CPU import and Library band development share the bounded sensor filter. The
existing GPU RAW route applies the same backend thresholds/profile during
normalization, before clipping evidence, without another full-frame buffer.
Off skips estimation/filtering and keeps the previous pixel path exactly.
The checkbox is disabled with a reason for X-Trans, linear DNG and non-RAW
sources. The UI uses the existing collapsed source-module and checkbox styles,
with Reset and a modified marker; no design tokens or budgets change.

The saved per-photo RAW recipe carries the setting through projects, sidecars,
selective grade copy/paste and RAW-containing saved recipes; rendition-only
grading presets remain rendition-only. Source/development identities include
the recipe. Changing the checkbox re-develops the source while preserving the
grade, and Undo/Redo re-develops the previous/next recipe. Library, Grade,
Proof, export and batch consume those same developed pixels/recipes.

**Initial implementation before the focused qualification above.** Fast result tests cover detection,
light/clipping/border preservation, Off equality, strip seams, placement before
clipping evidence/AHD, saved identity, copy/paste and undo failure rollback.
Full Node: 1,103 passed / one skipped; full Python: 4,125 passed / 155 skipped /
one xpassed, no failures. The existing Starlette/httpx deprecation warning stays.
Final focused filter/state checks pass 20/4 tests after the fixture additions and
test-file split. The CPU fixture generator also passes all 32 cases.

At that initial point, `raw-pixel-cleanup.js` was registered but not run:
production GPU normalization/Opposed/AHD/WB on four Bayer layouts, both states
and four orientations, with finished SDR ΔE2000 / HDR ΔE ITP mean <1 and
p99 <3 at −6/0/+6 EV. `raw-pixel-cleanup-delivery.js` adds the enabled saved
recipe and restored checkbox to the existing real-RAW Edge colour/Library/
Proof/export checks. Real-device UI/re-development, memory and delivery remain
part of Steve's combined signed-RAW/noise-measurement/cleanup validation;
no GPU/Electron check was run for this implementation.
The production CPU step cost is recorded separately in the performance table;
it is not a measurement of the whole UI wait.

**Combined validation repair, November 17:** session metadata now transports
Pixel cleanup diagnostics as an object, retaining the boolean eligibility and
enabled flags. Previously generic metadata formatting converted this object to
a string, leaving the real-app checkbox disabled even on supported Bayer RAWs.
Other metadata formatting and all sensor/filter/output rules are unchanged.

**Combined validation DNG repair, November 17:** mandatory-opcode Bayer DNGs
now use LibRaw's already prepared camera-to-RGB coefficients for signed AHD
and its sensor metadata gate. DJI DNGs can legitimately have no ordinary
`rgb_xyz_matrix`; requiring that table stopped both frozen Library DJI photos.
The prepared coefficients retain LibRaw's DNG demosaic colour basis. Mandatory
opcodes, DNG metadata colour conversion, crop/orientation and BaselineExposure
remain in their original order, with no unsigned demosaic fallback. Decoder
identity v7 invalidates developed sources. A result test covers the missing
table, signed samples and exactly-once mandatory operations.

### November 17: Steve's signed RAW development decision; qualification open

**November 17 validation follow-up: signed Lensfun vignetting.** Lensfun's CPU
colour-modification call clamps negative ACEScg channels, even though its gain
is positive. The signed GPU route correctly retains them. This remaining CPU
floor, not a new lens-coordinate error, caused A7R00619's Library comparison
to fail in real foliage. CPU import now applies the same Lensfun operation to
magnitudes and restores signs, using packed one-bit masks and 256-row scratch
inside the existing working allowance, not another full-size float image.
Decoder v8 / Library picture v14 invalidate affected cached CPU developments.
Existing RAW projects with negative channels and vignetting can change as
intended by the signed-development decision; protected projects are not saved.
The five-photo GPU RAW driver passes: A7 P99.9 falls from 4.1014/6.9366 to
0.1881/0.7090 (SDR/HDR), with the unchanged limit of 3. No lens mapping, shader,
memory allowance or perceptual limit changes. The separate Single/native,
zoom-straighten and pre-signed live-export admission failures remain open in
the November 17 known-limitations follow-up; this is not release qualification.
Final fast suites: Node 1,103 pass / one skip; Python 4,215 pass / 155 skips /
one xpass, no failures. Two new result tests verify signed vignette gains over
band boundaries and restoration when Lensfun raises an error.

**Steve, November 17, 2026:** preserve noisy sensor readings below black through
development and editing; let Blacks/Tone crush shadows to taste. This is a
correctness/latitude change, not a demonstrated Canon-speck or Denoise fix.

Bayer CPU development now uses a bounded native signed AHD helper, 256-row
strips with eight-row context, observed visible CFA, per-phase black subtraction,
signed Lab toe and the existing 65,535 upper DN bound. GPU AHD uses signed
integer samples and unpacked green candidates. The linear WB/camera transform,
white levels, highlight reconstruction selection, lens/order and orientation
policies remain. RAW import projection is bypassed consistently at Grade,
Library CPU bands/quick/full sources and GPU RAW/DNG entries. Denoise's filter
and controls are unchanged. Incidental downstream floors are deferred to output;
authored black crush, Film physical-domain floors, codec bounds and the exact
HDR ceiling remain strict.

The C helper is built during setup and PyInstaller packaging using setuptools
compiler discovery (MSVC on Windows; system C compiler on macOS/Linux). Flatpak
builds the same source with its SDK compiler. The app loads the bundled library;
it never compiles on the user's computer. Mac compilation is checked; Windows,
Linux and Flatpak build/package execution remain unqualified.

**Not ready to ship.** X-Trans retains its existing unsigned LibRaw demosaic;
preserving that decoder policy does not provide signed X-Trans. Its implementation
needs a separate supported signed demosaic decision. Real-GPU parity/memory,
highlight/lens, Denoise and every applicable Proof/export/ceiling driver remain
gated pending approval of more than 30 minutes of slow validation. The new focused
`signed-raw-parity.js` covers four Bayer phases/orientations and finished SDR/HDR
agreement at −6/0/+6 EV, but does not substitute for those end-to-end checks.

Source/development/source-colour, Denoise-model and finished-picture identities
advance together. Existing RAW grades keep slider values and rerender rather
than reuse clipped caches; no compatibility mode. All RAW projects can change
appearance, especially lifted high-ISO shadows, Film/local grades and fitted
Match results. Protected DSC00264 four-mask/fifty-local projects,
DSC00950.hdrfinisher and DSC07060.ARW.hdrf are potentially affected; do not
overwrite them. Denoise quality remains separate research.

Same-Mac production-helper development-only costs are recorded in the performance
table; no action-to-screen speed or GPU memory qualification is claimed. All
cache/scheduler allowances, perceptual tolerances and delivery ceilings stay fixed.

Fast checks: Node **1,091 passed / one skipped / zero failed**; Python
**4,063 passed / 155 skipped / one xpassed / zero failed**. The existing
Starlette/httpx deprecation warning remains. Result checks now expect signed RAW
transport and no RAW import projection; the peak-prefix shader identity changes
intentionally, while Denoise's filter/shader identity does not. After separating
the two candidate GPU bindings to preserve the source-size limit, all 26 focused
RAW/shader Node checks pass. This does not execute the shaders on a real GPU.
Slow qualification
is estimated at **90–150 minutes or more**, not a timed runner estimate: the
release plan has no usable driver history and includes unrelated branch work.
Do not run that group without approval or interpret fast passes as delivery sign-off.

### November 22: Native Lensfun correction

A full RAW or Micro Grain correction now runs in parallel on the CPU. Each
worker uses its own Lensfun modifier and holds only 64 rows of coordinates.
It reuses the row positions from a whole-height four-column probe so the
finished pixels match the previous correction byte for byte. If a coordinate
strip fails, the app retries the correction with smaller serial strips.
The app skips vignetting for profiles without that calibration and keeps
the same signed vignetting operation on profiles that have it.
[Mac timings and exactness](../../technical/performance-table.md#november-22-2026--native-lensfun-correction)

### November 15: W2 P5 Lensfun stage measurement; no rewrite

**November 21 follow-up (R2-6).** Full-frame CPU Lensfun correction now
uses 128-row coordinates seeded with Lensfun's own whole-frame row values.
The original vignetting call and bilinear arithmetic apply to those same
samples. On the MacBook Neo, both coordinate layouts, the corrected RAW
and the SDR finish matched the whole-frame reference byte for byte.
The existing whole-frame path handles unavailable bindings, failed self-checks
and mid-image strip failures, with a logged reason. Windows confirmation is open.
[Mac measurements](../../technical/performance-table.md#november-21--byte-exact-lensfun-strips-on-macbook-neo)

The existing RAW import phase history now separates Lensfun profile/modifier,
vignette preparation, exact coordinate generation and parallel strip remapping.
The RAW baseline driver records those phases alongside first picture and exact
picture/scopes, host load and the existing native release wait. No processing,
coordinate sampling, cache, pre-lens image, GPU route or allowance changes.

MacBook Neo A18 Pro / 8 GB, full 7952×5304 DSC04375.ARW, unique automatic
Sony ILCE-7RM3 / Tamron E 35mm F2.8 F053 match: decode/development 2.61–2.78 s,
coordinates 0.449–0.518 s, remap 2.27–2.34 s, profile/modifier 0–0.080 s.
Vignette call is <1 ms because this profile has no vignette calibration; that
is a coverage limit, not a fast calibrated-vignette claim. Whole import to
exact picture/scopes is 7.64–9.00 s; first picture 7.32–8.43 s. Before the
scheduling changes the same instrumented RAW measured 8.28–8.75 s to exact
picture/scopes. Concurrent load and first-use GPU work differ: no RAW speedup
is claimed. Details and sources are in the performance table.

Recommendation: **no-go on an exact strip-fused remap rewrite for now**.
Even removing all measured coordinates and remap would remove only about
32–36% of the whole wait; fusion could save only part of that, and current
remap already uses all CPU workers. It might avoid a full coordinate map,
but that is an unmeasured memory benefit, not permission for another cache or
a changed gate. A calibrated-vignette lens remains unmeasured. Grade's own
full RAW development and lens-only re-development stay open work. No rewrite
without Steve's separate approval. Existing format/camera bridge group: 153
passes / 16 skips, with unchanged exact source/remap checks. The final combined
focused W2 Python checks and full fast-suite limits are in the Library record.

### November 27: TIFF orientation and RGB ICC

Reduced and full TIFF loads now apply the orientation to samples and dimensions. Integer TIFF with a valid embedded RGB ICC profile converts to float linear sRGB via libvips/LittleCMS in cancellable 128-row bands, with 16-bit device-sample precision. Malformed or non-RGB profiles and float/HDR ICC encoding remain unresolved instead of being guessed from the display name. Explicit user transfer choices still take precedence. Library recognises ICC-converted SDR, and its cached inputs and renders rebuild for the new interpretation (`d7443be9`, `70206ff3`). Focused Windows checks covered all eight orientations and real and malformed profiles. See the [completed export and TIFF brief](../../technical/archive/briefs/export-approved-followups-2026-11-27.md).

### December 14 · Mac JPEG XL colour

Steve approved reading standard DATA encodings and applying supported
embedded RGB profiles at full precision. The existing five-second child
uses bundled libjxl on Mac. RGB matrix/TRC display and input profiles on
integer samples up to 16 bits use bundled LittleCMS with floating-point
XYZ throughout and D50 to D65 adaptation. Profile names never select
colour. Unknown or failed interpretations stay manual. Explicit choices
use the encoded samples. Affected Mac source and Library caches rebuild.
Keep the Windows helper and its separate oracle unchanged. Linux still
needs the helper. See [V1-072](../../technical/archive/briefs/v1-stabilization-2026-12-18.md#v1-072--jpeg-xl-source-colour-on-the-neo).

### November 13: bounded JPEG XL metadata helper (P1-D)

The metadata helper has a five-second subprocess deadline. Missing,
unlaunchable, failed, timed-out or malformed helpers use the existing real
codestream header reader; sample precision remains available and third-party
colour stays manual. Valid standard helper metadata and HDR Finisher markers
keep their existing interpretation. The deadline bounds metadata inspection,
not image decoding. Five seconds is a conservative failure ceiling for a
header-only helper, not a new import-speed target; Steve can revise it later.
macOS/Linux helper builds remain Phase 2.

Thirteen focused regressions run real child processes (including a sleeping
helper), decode a real synthetic 12-bit JXL through the fallback and compare
its samples exactly with the missing-helper result. No colour maths, output
pixels, existing tolerance or memory budget changed.

### November 12: integer SDR ICC transfer detection

Integer sources tagged Display P3/P3D65 or sRGB/Rec.709 now fall back to
sRGB transfer only after explicit PQ, HLG and linear detection. Analysis
accepts resolved SDR TIFF interpretations without manual confirmation.
Float sources, gain-map/HEIC decoding and explicit HDR transfers are unchanged.
Integer Rec.2020 has no assumed curve; ProPhoto and unknown profiles remain gated.
Validation: 55 focused loader tests, 3,322 full Python tests (3 skipped),
921 Node tests and the 90-second Library smoke passed; no reported failures.

### November 11: accepted manual interpretation clears confirmation gates

Low-headroom linear files and SDR TIFF/HEIF files no longer remain blocked
once the loader accepts manual primaries and a resolvable transfer. Analysis
retains the measured classification; the linear badge reports manual
confirmation instead of asking again. Auto Detect still requires review for
these ambiguous sources. A missing or failed HEIC gain map still blocks
export because primaries and transfer cannot repair its missing HDR data.
No decoded pixels, colour maths or automatic HDR classification changed.
API regressions cover real linear and untagged SDR TIFF uploads, Apply,
partial choices and switching back to Auto Detect; a HEIC regression keeps
the missing-headroom gate for both automatic and manual interpretations.
Validation: 921 fast Node checks passed. Full Python: 3,248 passed, 55 skipped,
with one old EXR expectation that still required the stuck gate. That
expectation now requires the accepted manual interpretation to clear it;
all 146 loader/API/core checks pass after the correction. Electron and GPU
qualification are left to the release coordinator.

### November 11: delivery-driver source fixtures (W17)

The Proof-size and photo-framing drivers now use tagged sRGB PNG fixtures.
The noisy Proof source retains its 4200 x 2800 samples; the framing source
retains its 96 x 64 geometry and encodes the previous linear scene as sRGB.
All delivery dimensions, perceptual limits, ceiling and Proof/export identity
checks remain in place. The framing driver selects Show all files before
opening its PNG in the Library. Production interpretation and rendering are unchanged.

Both former TIFFs successfully applied manual primaries/transfer (HTTP 200,
manual mode, color-confident source), but the classifier at the time kept sub-1.0 linear TIFFs HDR_LINEAR_UNCONFIRMED and SDR TIFFs SDR_ONLY with
needs_color_override set. The confirmation-gate fix above resolves this
and updates the old API expectation.
The shared driver helper now checks the Apply response and reports its request,
classification and live session instead of waiting 120 seconds for a gate that
cannot clear. The underlying review policy is unchanged by this test repair.


### November 11: source interpretation replies keep their owner

The Grade source-interpretation UI discards delayed successes and failures
when a photo is replaced, a new import starts or a newer interpretation
request supersedes them. Its own preview completion also checks that owner.
A late response can no longer reinstall the previous photo or put an old
error over the new one. Source decoding, colour maths and saved fields are
unchanged. Four delayed-response Node regressions cover these cases.

### November 10: JXL metadata and explicit HDR primaries repair

The native metadata helper reads libjxl structured DATA and ORIGINAL colour
encodings. DATA controls decoded pixels; ORIGINAL remains provenance. Standard
D65 sRGB, Display P3 and BT.2020 RGB with recognised transfers are automatic.
Unsupported/custom profiles retain the manual gate; no filename/profile-name
guesses or partial codestream parser. Windows bundles the pinned v0.12.0 helper,
DLLs and licences; other platforms need the helper built from the provided
source. Existing HDR Finisher hfmd interpretation retains precedence.

PQ and HLG now use declared primaries on the CPU and Library GPU; HLG also
uses their luminance weights. Unknown/missing-primary BT.2020 defaults,
reference-white scaling and HLG's nominal 1,000-nit assumption stay unchanged.
Manual JXL overrides start from encoded samples and apply once. Unresolved
interpretations stay gated, including partial manual choices. The former
Use assumption dismissal is removed because it never interpreted pixels.

Source, colour-transform, RGB-adapter and dependent Library picture identities
change so old pictures regenerate. Existing non-BT.2020 PQ/HLG saved grades
may look different after correct decoding; no project migration is retained.
Focused independent equation checks cover asymmetric colours, PQ/HLG,
P3/sRGB/BT.2020 and reference whites 100/203. Real Electron qualification
passes: the real 900x1200 P3/PQ file imports automatically, source controls
retain P3/PQ, and an exact WebGPU Grade frame has normal contrast and colour.
All seven real/synthetic JXL sources pass Library GPU HDR/SDR finished-pixel
comparisons against an independent transfer/matrix oracle at white 203;
existing perceptual tolerances are unchanged. The screenshot and summary are
`codebase/output/review/jxl-fixes/grade.png` and `summary.json`.

902 Node checks pass. Full Python run: 3,276 passed, 3 skipped, the known
cached-scene failure and four old JXL override-order expectations. Those four
now check encoded-sample interpretation once, and all 80 focused Library/import
checks pass. The final source/loader/extended-format group has 118 passes; its one old
source-label assertion now checks source BT.2020/PQ separately from working
ACEScg and passes the targeted recheck (119 focused cases covered).
No originals or grades changed. Newer-device sample qualification remains
unavailable. No Proof/export delivery or packaged-app qualification in this
pass; existing JXL round trips are covered by the focused CPU tests.

### November 10: washed-out JXL investigation (three Sol 6.1 medium agents)

The screenshot shows an unresolved source-interpretation gate. The real JXL
contains valid P3/D65/PQ colour information; missing camera/software metadata
is unrelated. On Windows, our reader gets only dimensions/depth from the
static imagecodecs/libjxl build and trusts only HDR Finisher's own hfmd box.
Default import therefore passes encoded PQ values through unchanged while
labelling the working buffer ACEScg. That source misinterpretation explains
the washed-out picture; the evidence does not establish GPU corruption.

Selecting Display P3/PQ reloads and decodes brightness but still uses the
wrong BT.2020 matrix. The defect exists in both shared CPU normalization and
Library GPU preparation, across PQ and HLG sources, not just JPEG XL. HLG
also hardcodes BT.2020 OOTF luminance weights: a matrix-only change is
insufficient. Missing-primary BT.2020 defaults and current reference-white
scaling must remain unchanged. CPU/GPU agreement alone cannot qualify a fix
because both paths share the error; use an independent colour oracle.

The Grade **Use assumption** action currently only dismisses the warning and
enables export. It does not apply or reload any explicit interpretation.
For this file it accepts the unresolved encoded-as-linear picture. A manual
colour-space-only selection can also clear the gate with transfer unresolved;
validate the complete interpretation before calling it trusted.

Recommended repair group (not implemented in this investigation): recognise
real JPEG XL colour metadata matching the decoder's DATA profile; honour
source primaries in CPU and GPU PQ/HLG development, including HLG brightness
weights; make the gate apply a named interpretation or remain untrusted.
A small libjxl metadata helper or extended imagecodecs binding can expose the
structured metadata; do not guess HDR from filenames/ICC profile names or
build a partial custom codestream parser. Bump source colour-transform,
RGB-adapter and dependent Library picture identities so old pixels regenerate.
Saved grades retain their interpretation settings but non-BT.2020 PQ/HLG
projects may look different after corrected source decoding; no migrations.

Evidence: `codebase/output/review/apple-investigation/jxl-interpretation.json`
and `pq-primaries.json` in that same directory. No production code, original,
grade, tolerance or render expectation changed; no extra app runs.

### November 10: additional Apple fixture testing and P3/PQ defect

Steve requested focused testing with GPT-6.1 Sol medium agents. Five Lee
Zavitz iPhone 12 Pro Max DNGs (IMG_0185, IMG_0329, IMG_0334, IMG_0338,
IMG_0350) pass full-resolution CPU decode, orientation, finite-pixel and HDR
headroom checks. Independent normalization matches exactly: four use the
identity path and IMG_0350 applies its lookup once. Neutral profile-map
handling passes focused tests. 54 focused DNG checks pass; source hashes
and source-directory contents remain unchanged. Evidence:
`codebase/output/review/apple-validation/cpu-dng.json`.

The third-party 900x1200 P3/PQ JPEG XL retains encoded samples behind the
expected manual interpretation gate. Explicit Display P3/PQ clears that gate
and retains HDR headroom, but testing exposed a shared CPU import defect:
`normalize_to_acescg` sends every PQ input through the BT.2020 matrix,
ignoring explicitly selected P3 primaries. Equality with the BT.2020/PQ
route reproduces the defect; this is not a colour acceptance pass. Nine
focused JPEG XL checks pass, but they do not cover this missing primaries
case. Evidence: `codebase/output/review/apple-validation/cpu-jxl.json`.

Superseded by the November 10 JXL metadata and explicit HDR primaries repair
above (commit `aa9b6128`): CPU PQ/HLG dispatch in `color.py` uses
`hdr_source_colourspace`, independent primaries regressions and real GPU
qualification are recorded there. This is no longer open implementation work.
No colour maths, expected pixels or tolerances were changed in this testing
pass. Newer-iPhone sample qualification remains deferred at Steve's request.

### November 10: neutral Apple ProRAW / linearization support

Steve approved the researched ProRAW fix and checking newer Apple formats.
Integer linear DNGs now validate and apply LinearizationTable before black
subtraction and white-level scaling. Indices past the table use its last
entry, per DNG. No nonlinear sample reduction is allowed before this lookup.
The existing CPU import pool runs bounded row waves within its existing
scratch allowance. No cache, memory limit, shader or finished-HDR ceiling
changes. Malformed tables and unsupported mandatory operations still reject.

ProfileGainTableMap and ProfileGainTableMap2 are optional starting looks, not
the HDR delivery gain map. They are skipped explicitly, with a warning in
source diagnostics, to follow neutral-import policy; ProfileToneCurve remains
unapplied. BaselineExposure, white balance, colour matrices, crop/orientation,
and scene-linear HDR headroom are preserved. Library selects its existing
threaded CPU route before GPU admission for table-bearing linear DNGs; the
GPU bridge refuses these samples rather than accidentally treating encoded
values as linear. Reader identity changes so old error receipts are retried.
This resolves the November 8 LinearizationTable limitation below.

Validation: IMG_0284, IMG_0431 and IMG_1047 (iPhone 12 Pro) decode at full
resolution, including orientation; copies are reused under
`codebase/output/test-photos/iphone-proraw/`. Real decode evidence:
`codebase/output/review/iphone-proraw/decode.json`. Electron recovery passes
with IMG_0284, including CPU cache reopen. Synthetic 10/12/16-bit tables in
uncompressed, JPEG XL lossless and JPEG XL lossy DNGs match independently
expanded linear-reference DNGs exactly. Serial/threaded lookup matches bit
for bit and the concurrency check observes multiple worker threads. Optional
profile-map versions 1 and 2 preserve the same neutral pixels and HDR values
above 1. No original or saved grade was written.

#### Newer iPhone research (November 10)

The implementation follows DNG metadata, not a camera-model list. The same
linearization model therefore applies to newer integer linear ProRAW files
whose remaining layout, compression and required tags are supported. The
installed imagecodecs/tifffile stack decodes JPEG XL TIFF compression 52546;
the synthetic tests exercise both lossless and lossy payloads, not just codec
presence. Apple documents ProRAW on iPhone 12 Pro and later Pro models, with
12 MP and 48 MP on iPhone 14 Pro and later. Real newer-model/48 MP samples
have not been qualified; structural tests do not prove universal compatibility.

HDR HEIC/JPEG is a separate work item. Apple documents Adaptive HDR starting
with iOS 18 on iPhone 15/15 Pro, including an HDR gain map in newer ProRAW's
full-size thumbnail. Our raw decode uses the scene-linear primary, not that
thumbnail. The current HEIC loader recognises the older Apple auxiliary gain
map and maker-note headroom; it does not implement the modern ISO/Adaptive HDR
TMAP alternate. JPEG detection covers the existing Ultra HDR path, not a
qualified set of Apple Adaptive HDR JPEG samples. Do not advertise complete
newer-iPhone HDR photo support until real HEIC/JPEG samples preserve their
HDR and authored SDR renditions. This is open work, not added in this fix.

Final checks: 889 JavaScript checks passed; full Python 3,150 passed,
3 skipped, with the previously recorded
`test_remembered_failure_does_not_hide_current_grade_cached_scene` failure.
Focused DNG/colour/routing checks: 139 passed, 1 skipped, including the
additional JPEG XL lossy and profile-map-v2 cases. The default 90-second
Library check passes. The iPhone-copy detail smoke has a drawing-gap failure;
see the Library module and performance table. No acceptance limits changed.

Primary references:
- [Apple ProRAW processing and its required lookup](https://developer.apple.com/videos/play/wwdc2021/10160/).
- [Apple ProRAW models and resolutions](https://support.apple.com/en-us/119916).
- [Apple Adaptive HDR and ProRAW thumbnails](https://developer.apple.com/videos/play/wwdc2024/10177/).
- [Adobe DNG 1.7.1, linearization and optional profile maps](https://helpx.adobe.com/content/dam/help/en/camera-raw/digital-negative/jcr_content/root/content/flex/items/position/position-par/download_section_733958301/download-1/DNG_Spec_1_7_1_0.pdf).

### November 8: Library unsupported-source CPU fallback

Library now selects the existing CPU decoder when no GPU source adapter
supports the file. Known unsupported DNG headers bypass GPU memory admission.
The Samsung S8+ `20191110_151336.dng` succeeds through the normal camera RAW
decoder. Inspected iPhone 12 Pro files from 2021 (`IMG_3526.DNG`,
`IMG_1475.DNG`) remain rejected for LinearizationTable metadata. Supporting
that metadata is still open; this routing fix does not change decoding maths.

### November 6: Edge colour faster CPU fallback, one GPU try

Grade import and source reloads make one GPU Edge colour attempt; a result
rejected by the range check goes straight to the CPU (master PRD, philosophy
3, "When a GPU attempt fails"). A two-try version was built and measured the
same day and then withdrawn: on this machine every attempt on DSC00264 was
rejected, so the second only added about 10 s. Input corrupted so far that the
32x range limit overflows is now rejected as invalid pixels; before, it built
a range check that could not compile. The range check, threshold and
acceptance rules are unchanged. The CPU reconstruction runs in strips on the
shared CPU pool: bit-identical output, about 3x faster (42 MP: 27 s to 9 s)
and a lower peak. The Library GPU route and its CPU fallback allowance are
unchanged.

### November 3: Batch 3f — Library edge-colour fallback

The shared invalid-output range check now marks rejected GPU pixels explicitly.
Library scheduling preserves that signal and releases the GPU source before CPU
admission, including background thumbnails. GPU rejection and CPU completion
are separate log events; successful CPU development creates no failure receipt.
The Library CPU source context explicitly disables shared GPU reconstruction,
so rejecting bad GPU memory cannot send the same work back to another GPU lane.
Steve authorised a measured 66-second allowance only for CPU reconstruction
after invalid GPU pixels (November 3). Ordinary preparation still exceeds its
unchanged deadline in the real-photo check; see the Batch 3f photo-library note.
The range check, threshold, pixel maths, memory allowances and saved formats are
unchanged. Grade retains its existing CPU fallback.

# Module PRD: Import and RAW

- **Owner:** Steve
- **Master PRD:** [PRD](../PRD.md)
- **Last status check:** October 18, 2026, against the code.
- **Code:** `loader.py`, `raw_import.py`, `linear_dng.py`, `dng_color.py`,
  `dng_opcodes.py`, `gainmap_decoders.py`, `jpegxl.py`, `avif_info.py`,
  `metadata.py`, `import_jobs.py`, `media_browser.py`, `resource_preflight.py`,
  `sessions.py` (starting adjustments), `analysis.py`.

## 1. Purpose

Open any supported photo correctly. Bring it into the ACEScg scene-linear
working space with its colour, brightness and HDR headroom intact, and give
Grade a sensible starting point that roughly agrees with what the camera
showed.

## 2. Scope

- Input formats and their interpretation, including gain-map files.
- Camera RAW and DNG development: demosaic, white balance, camera colour,
  highlight reconstruction, lens corrections (Lensfun).
- The starting look of a newly opened photo, shared by Grade and the
  Library.
- The media browser and its Locations list.

## 3. Supported inputs

| Kind | Formats |
| --- | --- |
| Scene-linear HDR | OpenEXR, 32-bit TIFF, Radiance HDR, PFM |
| Encoded HDR | 16-bit PQ/HLG TIFF, HEIC/HEIF with gain map, AVIF (plain, PQ/HLG, gain map), JPEG Ultra HDR, JPEG XL |
| Camera RAW | `.arw .cr2 .cr3 .nef .nrw .raf .rw2 .orf .ori .pef .srw`, mosaiced DNG |
| Linear DNG | Rendered linear DNG (for example DxO PhotoLab, Adobe) |
| SDR | Plain JPEG, PNG, TIFF |

Rules in force:

- Gain-map files are never reduced to their SDR base, decoded twice, or
  tone-mapped twice. The SDR base is kept as an authored rendition.
- Malformed or unsupported HDR metadata is rejected, not silently shown as
  SDR.
- A 16-bit TIFF without a PQ/HLG transfer is treated as SDR, with a note.
- Files HDR Finisher exports are priority import cases; round trips are
  accepted within explicit tolerances, not pixel identity.

## 4. Decisions

| Decision | Date |
| --- | --- |
| **Keep zoom after RAW redevelopment.** Grade retains custom magnification and pan for the same RAW and clamps pan to the new output bounds. Grade falls back to Fit when the prior view is unavailable, a geometry draft is active, or the orientation or perspective changes, and opens a different photo at Fit. | Steve, 2026-11-22 |
| Camera RAW uses a camera-linear bridge: LibRaw unpack and AHD demosaic, unity white balance through 16-bit, then float32 white balance and camera RGB to ACEScg. Opposed-colour highlight reconstruction removes magenta clipping. | 2026-09-03 |
| **Exposure starts at zero.** RAW development is tuned so that the camera JPEG, the RAW as first shown, and Grade's starting point roughly agree. The Library's starting look must match Grade's. Every RAW grade saved before the change will look brighter or darker; no migration. The strict testing rule applies (RAW import). | Steve, 2026-10-11 |
| Generic, not tuned to one camera. | 2026-10-09 |
| **Edge colour reconstruction prototype** beside Opposed color (which stays): clipped areas keep their brightness but take their colour from nearby unclipped, similarly bright pixels; Expand feathers the blend past the clip line. Replaces the reverted Smooth rebuild attempt, which reshaped brightness and caused artifacts. Expand is presets plus a typed field, because each change re-develops the RAW. | Steve, 2026-10-22 |
| **A plain SDR file starts as the file.** JPEG, PNG, BMP, TIFF and HEIC encoded for display (sRGB or BT.709 transfer, no gain map) keep the file as their SDR rendition, as gain-map files keep their base; HDR shows the same picture with its white at reference white (scene 0.18). No generated SDR and no Library lift. Matching HDR colours into SDR then asks before replacing that rendition, as for gain-map files. | Steve, 2026-10-19 |
| A RAW's starting brightness follows how it was shot, like the camera JPEG. No per-photo automatic meter, visible or hidden. Brief: [codex-brief-raw-starting-exposure-zero](../../technical/briefs/codex-brief-raw-starting-exposure-zero-2026-10-18.md). | Steve, 2026-10-18 |
| **Nothing that shapes the look is baked into import.** No starting tone curve, hidden or pre-set in Curves: Film Look applies its own curves, and renders and passes must start neutral too. RAW gets one fixed brightness calibration for all cameras plus brightness information the file records (such as DNG `BaselineExposure`). Contrast comes from visible tools; the start may look flatter than the camera JPEG. Brightness against the camera JPEG is judged by eye, replacing the ±1/3 EV target. A camera-like start may come later as a visible Look. | Steve, 2026-10-18 |

## 5. Current state (October 18, 2026)

**Built:** all inputs above, the camera-linear RAW bridge with highlight
reconstruction, linear DNG import, Lensfun corrections, HEIC/AVIF/Ultra HDR
gain-map decoding, metadata panel, import progress and cancel.

**RAW zero-start implementation (October 18):** Steve approved a fixed
−0.8 EV linear calibration for every camera RAW. No scene meter, starting
curve, contrast preset or camera-style rendering is added. HDR and SDR
Exposure start at 0; source peak measurements follow calibrated pixels.
Grade and Library thumbnails use one starting-adjustment implementation. Non-camera
starts, including linear DNG and authored SDR, retain their existing behavior.

Fuji correction uses the actual maker-note DR selection, read without image
decoding from the RAF's embedded JPEG: DR100/Auto-at-100 adds 0 EV, DR200
adds 1 EV, DR400 adds 2 EV. `DynamicRangeSetting` (0x1402) selects the valid
manual `DevelopmentDynamicRange` (0x1403) or `AutoDynamicRange` (0x140b).
Missing, malformed, unsupported or unclear settings receive only the fixed
calibration. `RawExposureBias` is ignored: its built-in camera base offset
made the earlier whole-bias compensation overshoot. DSCF6495 records Auto
DR100 and DSCF4011 Manual DR400. Source/thumbnail/saved-picture versions
were invalidated again. DNG BaselineExposure still applies once on mosaiced
routes; linear DNG keeps its existing route.

Regenerated comparison gaps after the DR-only correction: DSCF4011 +0.55 EV
(DR400, +2 EV) and DSCF6495 −0.68 EV (Auto DR100, no correction). These
are descriptive brightness gaps, not pass/fail targets. The known saved
Fuji project affected by this policy correction is DSCF4011.hdrfinisher;
the existing saved-work inventory found no DSCF6495 project/graded sidecar.
No source photo or saved grade was written.

DR-only correction validation: 534 JavaScript checks passed; Python 2297
passed, 3 skipped. The 16-photo sheet was regenerated. Fast checks only,
as Steve requested; no new GPU or export sweep.

Source mip, unedited Library and saved-grade picture versions have changed
so pictures from the old start regenerate. Exposure pastes as a plain number.
The finished-code 16-photo comparison, including DSCF4011, is at
`output/raw-start-measure/comparison.html`; camera-JPEG brightness is for
Steve's visual judgment, not an EV pass/fail threshold.

**Thumbnail decoder decision (October 18):** Steve approved Grade's decoder
and full-source measurements for unedited RAW grid/filmstrip thumbnails and
their kept pictures. These explicitly request a separate thumbnail route;
camera JPEG preview still appears first, then Grade-decoded pixels render
on the GPU and are kept. Single/fullscreen browsing retains its separate
quick RAW/GPU decoder, including its existing differences, for the speed
exploration. Saved-grade pictures already use Grade's decoder.

Cold sequential thumbnails on five badminton photos, with empty application
caches and Windows' file cache left alone: visible median 4.64 s / p90 4.78 s,
versus quick-route 0.55 s / 2.54 s; added 4.09 s / 2.25 s. Camera preview
median 34 ms; finished thumbnail kept by median 4.86 s / p90 4.93 s. No speed
optimization was attempted. The agreed perceptual limits remain SDR ΔE 2000
and HDR ΔE ITP mean <1, p99.9 ≤3; Steve's final sheet review remains open.

Finished-source validation: all 16 comparison photos pass both SDR and HDR
limits after scene-cache storage, using Grade's exact starting state. The
unchanged kept gain-map JPEG transport passes 7/16 SDR and 14/16 HDR; nine
SDR and two HDR photos exceed the limits after compression. Worst SDR
p99.9 is 3.60; worst HDR mean is 1.79 and p99.9 is 21.34. This remaining
encoding limitation is recorded; the thumbnail codec was not changed in
the decoder task. Source decoding and the kept JPEG must not be described
as equivalent validation results.

Follow-up checks: 534 Node and 2291 Python passed (3 skipped); the Electron
five-photo thumbnail routing/render/keep measurement passed. The separate
16-photo comparison passed every scene-cache result but failed the kept
JPEG results listed above. No export/Proof code or tolerances changed.

Validation at `a2263fe`: 534 Node checks passed. Full Python: 2285 passed,
3 skipped, one old RAW-gain expectation subsequently updated; all 53 focused
checks then passed. Ten slow drivers passed, including RAW import, real-RAW
preview/export agreement, GPU delivery and full-size Proof/export identity
in Ultra HDR JPEG, gain-map AVIF and HDR JPEG XL. Four UI drivers failed
(file-browser state, Proof-size browser closure, thumbnail settings timeout,
saved-picture refresh response field); thumbnail colour measurements passed.
No unrelated UI repairs were made and protected photo/project hashes stayed
unchanged. The Library agreement failure above remains open.

**Affected saved work:** 28 RAW `.hdrfinisher` projects and 56 graded RAW
`.hdrf` files were identified read-only in HDR Test Images, Play_Raw,
20261017 badminton, test-photos-delete-later and the two viewport fixtures.
The exact paths are in `output/raw-start-measure/affected-projects.json`.
They retain their saved control values and change brightness; no migration.
The Alkeria linear-DNG test project's old source path is missing; it is
outside this camera-RAW change. No source/project/sidecar was rewritten.

**GPU development (October 18–19, prototype plus Library grid thumbnails on
branch `gpu-raw-library`, not merged):** Grade's camera RAW development for
Bayer sensors runs on the GPU with the same maths (opposed-colour highlight
repair, LibRaw 0.22.1 AHD, camera RGB to ACEScg, automatic Lensfun
correction, import gamut projection, calibration, measurements). Results and
limits: Photo Library module, speed plan phase P. Grade's decoding and demosaic
still run on the CPU; Edge colour reconstruction now uses the shared GPU worker.

**Edge colour prototype (October 22, built):** RAW Highlight Reconstruction
has a second method, "Edge colour (prototype)" (`edge_colour_v1`,
`highlight_edge_colour.py`). After opposed colour and camera-to-ACEScg
conversion it recolours clipped areas from the nearest unclipped, similarly
bright pixels, feathers that past the clip line by Expand (Small 0.25%,
Medium 0.5%, Large 1.5% of the long edge, or typed 0–3%), and smooths
brightness only in a band along the clip line, bright pixels with bright
pixels, so dark objects in front of a light stay sharp. Tried on the sunset
IMG_3129 and the clipped window bokeh in DSC00264: the pink/green blob blends
in and the jagged clip edge goes. Limits: camera RAW on the camera-linear
bridge only; not yet reviewed by Steve in the app.

**Edge colour GPU (October 22, built):** the same spatial reconstruction runs
on WebGPU in both Library RAW development and Grade RAW opening. The Grade
path is import job → session preparation → loader → RAW corrections, so it
sends the ACEScg picture and pre-white-balance camera clipping ratio to the
existing delivery worker. Library runs it after its opposed-colour/AHD/camera
conversion and before lens gain/geometry. Expand and the clipping mask keep
their CPU meanings. Scalar median selection and temporary plane staging use
host memory; all spatial and colour reconstruction uses GPU passes. Scratch
stays inside the existing 44 bytes/pixel + 64 MiB RAW reservation. Row bands
yield through the existing broker; cancellation, Grade priority and export
queue ageing remain in force. Batch source preparation uses export priority;
Library fallback uses Library priority. Source identity, measurements and
saved recipes retain their existing contracts. GPU unavailability, force-CPU,
allocation or execution failures keep the unchanged CPU implementation, with
renderer and fallback reason in diagnostics.

Project reopening, RAW setting changes/source reloads and batch export source
opening all reach the same RAW correction hook. Export and Proof reuse that
selected reconstructed source; no extra reconstruction is applied at delivery.

**Edge colour GPU validation contract (October 22; recorded before measurement):**
Use the existing finished-pixel limits, SDR ΔE 2000 and HDR ΔE ITP mean <1,
p99.9 ≤3, for GPU/CPU and Library/Grade/export/Proof agreement. Include the
clipped regions in separate measurements so the rest of a photo cannot hide
a highlight regression. Preserve the exact HDR output ceiling. Allow 10%
timing variation (decode, transfer and queue contention vary); target at least
2× faster reconstruction than CPU and report Grade click-to-first-frame and
Library completion, including queue/handoff time. Use DSC00264.ARW and
IMG_3129.CR2 when available, reading originals only. Run the new focused
Edge colour driver serially with any other GPU validation; no broad sweep.

**October 22 validation outcome:** serial 2560 × 1440 Electron checks used
disposable copies of both originals, fresh application scenes and uncontrolled
OS disk caches. DSC00264 Grade request-to-first-frame improved from 36.5 s CPU
to 18.1 s GPU; Library completed its GPU source and handoff in 9.0 s. IMG_3129
improved from 15.1 s to 8.4 s; Library completed in 6.3 s. Sony reconstruction
including queue/upload/readback was 10.4 s versus the approximately 28 s CPU
baseline. Both Grade and Library diagnostics assert GPU execution rather than
silently accepting a CPU fallback. Sony peak reconstruction scratch was
1,865,149,440 bytes, within the unchanged reservation.

Both photos pass finished SDR/HDR CPU/GPU comparisons for each route, whole
picture and brightest 5%; worst mean 0.342 and p99.9 2.637. Library's CPU
reference uses its existing bilinear reducer; Grade uses its existing Lanczos
proxy. Direct cross-filter preview comparisons still exceed the limits on
these photos, so the existing Library-to-Grade agreement item remains open.
GPU export and full-size Proof produced identical encoded UHDR JPEGs at the
focused 1024-pixel delivery size; decoded peaks were 996.76 and 948.31 nits
with Highlights enabled and a 1000-nit target. The first ceiling check used
Highlights disabled and was corrected to exercise the intended target.
The initial Library check caught and fixed a post-white-balance clipping mask;
the comparison fixture was then corrected to use the matching resize filter,
without relaxing any tolerance. Synthetic clipped highlights at Expand 0,
0.5 and 3% agree with CPU (scene p99.9 error 0.0000048). No broad GPU sweep.

Regression coverage: `gpu-edge-colour.js` executes the shared hardware stage
at all three Expand values and checks scratch residency; `edge-colour-raw.js`
opens both disposable RAWs through Grade import, checks the accepted first
frame, develops saved settings through Library and verifies GPU export/Proof.
The CPU photo reference is independently decoded with the saved recipe and
the matching reducer. Both drivers are registered for focused release checks.
Backend tests cover unavailable-GPU fallback without input mutation, shared
plane handoff, lane validation and cancellation cleanup. Final fast checks:
571 Node passed; 2,401 Python passed, 3 skipped. The corrected photograph
comparison was rerun on the captured GPU artifacts without another GPU run.

**October 23: DNG CPU fallback interpolation (built).** The bicubic sampler
caches its four horizontal weight arrays once per row strip rather than
recalculating each for every vertical tap. Coordinates, float64 intermediate
precision, cubic coefficient, clamped-border normalization and accumulation
order are unchanged. A scalar reference checks nontrivial per-channel geometry
and borders; existing cancellation and opcode-order checks remain.

On real 8000 x 6000 DJI camera-linear pixels with GainMap already applied,
three-run median WarpRectilinear time improved from 85.66 s to 53.53 s. The
optimized run's median sampler time was 47.93 s, with 5.60 s in coordinates and
allocation: interpolation remains the main CPU cost. Timing tolerance is 10%;
shared-machine CPU runs varied (51.73-68.61 s), so these are descriptive medians.

A benchmark-only OpenCV 5.0.0 comparison used the same full DNG coordinates,
a=-0.75 cubic sampling, continuous coordinate clipping and replicated tap
borders, with source planes packed once. Its three-run median was 17.07 s
(including packing/maps); sampler median 2.80 s. Real normalized camera-sample
absolute difference from the precise sampler was mean 0.000000854, p99.9
0.00001064, maximum 0.000174. The independent fractional high-frequency probe
also agreed within 0.0000021. The locally installed OpenCV 5 is not a packaged
application dependency and was not added for this focused GPU change. These
measurements are from version 5, not an assertion of identical fractional
interpolation in the older OpenCV 4.13 documentation linked in the brief.

Library GPU DNG preparation is now bounded and much faster (see Photo Library).
This CPU optimization preceded the Grade GPU integration below.
Unsupported mandatory operations, GainMap-before-warp,
colour conversion, crop/orientation and the duplicate-Lensfun guard are unchanged.
Validation: 590 Node passed; 2,468 Python passed, 3 skipped. No export/Proof shader or output
contract changed; the CPU optimization preserves the existing numerical result.

**October 24, 2026: Grade GPU DNG correction (built)**

Grade's actual source import now submits supported mosaiced DNG corrections to
the existing delivery worker. The shared Library planner routes by operations,
including the Leica X2 three-plane WarpRectilinear; it never checks camera brand.
Mandatory unsupported instructions still reach the strict CPU route and cannot
be silently skipped. Ordered GainMaps precede warp, DNG colour conversion and
BaselineExposure. Crop/orientation and the duplicate-Lensfun guard are retained.
A signed-colour kernel variant leaves gamut projection and RAW calibration to
the existing Grade loader, so calibration is applied once.

Delivery uses the existing source-job cancellation, priority context (Grade 0,
Library 15, batch 20), preemption/retry, shared reservation and tile permits.
The native output returns through request-owned shared memory; cancellation,
missing renderer, insufficient memory and renderer failure release owned data.
Cancellation exits the job; failures preserve original samples for CPU fallback. GPU allocations are bounded;
full decoded input, transfer copies and corrected output still use host memory.
Decode/demosaic remain on the CPU. The decoder cache version invalidates prior
source mip levels. No perspective controls or DNG export were added.

Three-run medians (seconds; tracked GPU buffers, not whole-process memory):

| Photo | CPU first/exact frame | GPU first/exact frame | GPU correction total | GPU peak / reservation |
| --- | --- | --- | --- | --- |
| Leica X2, 16 MP | 19.99 / 20.01 | 3.75 / 3.76 | 1.99 | 14.78 / 32 MiB |
| DJI_0071-2, 48 MP | 61.24 / 61.26 | 8.79 / 8.80 | 5.65 | 20.35 / 32 MiB |

CPU decode medians were 0.593 / 1.203 s (Leica / DJI); GainMap 0 / 4.782 s,
warp 18.234 / 53.235 s and colour 0.125 / 0.296 s. GPU-route CPU decode was
0.640 / 1.171 s. GPU preparation/handoff before queueing was 0.056 / 0.154 s;
upload 0.123 / 0.494 s, GainMap 0 / 0.494 s, warp/colour 0.183 / 0.324 s,
and readback 0.704 / 1.889 s. Input handoff/initialization was 0.229 / 0.656 s,
output handoff 0.315 / 0.863 s, host result copy 0.124 / 0.407 s and queue
estimate 0.098 / 0.040 s. Stage medians need not sum to the median total.
The first Leica GPU run waited 2.287 s in the queue/initialization boundary;
its 6.39 s first frame remains included in the median rather than discarded.

Validation uses `tests/grade-dng.js --measure`: hidden Playwright hardware
WebGPU at 2560 x 1440, disposable photo copies, isolated application data, and
persistent source mip caching disabled so each route supplies its own pixels.
The initial comparison reused cached CPU proxies and was discarded; the final
run also provides fresh, comparable first-frame timings. Timing tolerance is
10%, with three paired runs and alternating CPU/GPU order on the shared machine.
Library timing is not a Grade baseline. The external CC0 Leica acquisition,
source URL, SHA256 and dimensions are recorded in
`codebase/tests/fixtures/dng-real-samples.json`; the large photo is not committed.

Finished comparisons use independently generated 2560-long-edge float32
Grade source proxies and each import's actual starting adjustments, through
the existing CPU finishing and perceptual comparator. Whole picture and outer
eight-pixel borders pass in all three pairs for each photo. Worst mean / p99.9
across repeats and regions: Leica SDR Delta E 2000 0.000318 / 0.002141,
HDR Delta E ITP 0.001481 / 0.011505; DJI SDR 0.000640 / 0.003357,
HDR 0.000829 / 0.004944. Limits stay mean <1 and p99.9 <=3; no hard real-image
pixel maximum was introduced. The shared native synthetic geometry check stays
<0.0001 (57 cases, worst 0.00000859). This tests import geometry/colour and
finished proxy pictures, not a new DNG export or full-native encoded delivery.

Fast checks: 590 Node passed; 2,480 Python passed, 3 skipped.
Focused checks: headless `grade-dng.js --measure` and `library-dng-warp.js`
(real Leica plus final geometry), run serially. Twelve bridge tests cover
priority, cleanup, cancellation before/after reply, preemption, signed samples,
CPU selection, renderer failure and invalid/incomplete output. Independent
source-contract review found the early gamut-projection issue; the signed
Grade variant and geometry probes cover its correction. Ignored evidence:
`codebase/output/grade-dng/1792774906653/{results,summary,comparison}.json`,
`codebase/output/library-dng-warp/1792774852959/results.json` and
`codebase/output/dng-grade/`. No visible window, broad sweep, push or installer.

**November 2, 2026: shared Bayer colour correction; Grade GPU trial stopped.**
The Library GPU developer now uses LibRaw 0.22.1's colour constants rather
than legacy dcraw values. Its AHD Lab calculation preserves float32 matrix
rounding and ordered accumulation, with a 65,536-entry float32 lookup instead
of the GPU power approximation. The temporary lookup is 256 KiB and stays
inside the existing reservation; no approved estimate, budget or tolerance
changes. Stored Library pictures redevelop under scene-picture version v9,
including dependent finished pictures; saved grades and originals are unchanged.

Full-size P1010004.ORF, identical import settings and starting grade, before /
after this shared correction: SDR mean/p99.9 Delta E 2000
0.005654/2.15824 -> 0.0000000189/0; HDR mean/p99.9 Delta E ITP
0.018744/6.80396 -> 0.0000000672/0. Both finished renditions now pass the
unchanged mean <1 and p99.9 <=3 limits. These are source-development
comparisons, not an encoded HDR ceiling qualification.

The separate Grade GPU handoff remains a disconnected, uncommitted draft on
`grade-gpu-raw`; it must not be merged into main as disabled production code.
Steve stopped that approach on November 2. On the DSC07187.ARW test copy,
CPU import was 6.1 s versus 5.9 s for the final trial, and independently
sampled backend working-set peak was 3.7 versus 1.5 GB (decimal GB, including
Python helpers). These are import-job totals, not click-to-first-frame; the
2.5 s first-frame target was not met. Full GPU readback alone remained about
3.3 s. Whole-app peaks were 5.12/4.19 GB: lower backend memory does not
qualify the whole-app ceiling.

Sony's remaining HDR mismatch was traced to lens-coordinate sampling:
Lensfun's full-size coordinate field has fine-scale numerical variation that
the sampled GPU grid loses. Even a four-pixel grid left HDR mean/p99.9
1.06388/7.58581 (SDR 0.29574/1.83044). Denser-grid and larger-transfer-band
experiments were removed. Exact bounded lens-coordinate transfers were not
implemented. The documented full-size RAW Proof/export mismatch is still
open: that check used the same CPU-developed source, so this RAW developer
finding does not establish its cause.

The Canon trial passed both finished limits before this correction; it was
not rerun afterward. Fast suites earlier in this work had the known five
Node and nine pytest failures, with no new failures; the five draft handoff
tests passed. The existing GPU delivery smoke driver passed its process
check while reporting its already documented stricter HDR disagreement.
The final focused Library RAW/cache checks passed 28 tests; JavaScript syntax passed.
No further GPU drivers, release sweep, merge, push or installer were run for
this stop decision. Small retained results are in
`codebase/output/test-grade-gpu-raw/paused-results.json`,
`codebase/output/test-grade-raw-constants-compare.log` and
`codebase/output/test-grade-raw-lens4-compare.log`; large scratch pixels and
disposable profiles were removed. Timing details are in performance table
section 5.

**Not built**

- GPU decode/demosaic for Grade's import, X-Trans sensors and DNG.
- Complete Library-to-Grade RAW picture agreement and Steve's final
  brightness review (implementation and limitation above).
- Linux: mounted drives (`/media`, `/run/media`, `/mnt`) are not listed
  under Locations (`media_browser.py`).
- A TIFF with an unrecognised colour profile falls back to a default that
  can mislead.
- The DNG information note still says "experimental".

**AVIF preparation (October 24, 2026).** Built: the bundled libavif helper
returns reconstructed PQ samples directly instead of compressing an intermediate
PNG. The ordinary rendition decoder remains the fallback for unsupported
layouts. CPU import preserves the existing samples; Library converts PQ and
the SDR reference on the GPU. Native/ordinary decoder sample agreement passes.

**GPU highlight path accepted (Steve, October 24, 2026).** Steve reports that
the GPU fixture passed on the Mac without triggering the range guard. Together
with the non-repeatable corruption on the faulty-VRAM machine, this supports
hardware as the cause of the earlier highlight-reconstruction failures. The
GPU path is no longer provisional. Grade import and Library already use the
optimized shared edge-colour method described below; no opt-in is required.
Keep the range guard and CPU fallback for GPU failure/unavailability. The
approximately one-second target remains open; the recorded 42 MP result is
about 3.2 seconds, and Mac timing has not been recorded.

**Faster shared edge colour with a range guard (October 24, 2026).** The shared
GPU edge-colour reconstruction (`frontend/highlight-edge-colour.js`, used by
Grade import and Library) now keeps reduced blur grids on the GPU, reuses the
source weights across channels and combines all scales in one full-size pass.
On the test machine a 42 MP DSC00264.ARW took about 3.2 s instead of about
7.8 s; the test fixture matches the CPU within the existing tolerances and
stays inside the RAW memory reservation. A replay of identical inputs on the
faulty-VRAM machine gave different results on each run (the previous code also
produced NaNs), so the earlier invalid pixels were hardware. A GPU range check
now rejects any result that is non-finite or above 32 times the largest input
magnitude (a correct result is at most about 18 times), sending Grade and
Library to their existing CPU fallback. It cannot catch small plausible-looking
corruption. The subsequent Mac fixture pass is reported by Steve above;
Mac timing and a separate visual review have not been recorded.

**Library Ultra HDR JPEG preparation (October 24, 2026).** Library can take
libultrahdr's decoded linear HDR samples and encoded SDR base before CPU colour
conversion, then use the existing RGB GPU preparation route. The boundary
preserves EXIF orientation, ICC conversion of the base, the working-space
negative clamp and absolute luminance at the chosen reference white. Ordinary
Grade, export and Proof decoding retain their existing canonical output.
Interpretation overrides and unavailable/failed GPU preparation retain the CPU
route. Matched photographic HDR/SDR comparisons passed the existing limits;
Library loading results and remaining AVIF/queue costs are in the Photo Library PRD.

## 6. Open work, in order

### Decoder security

**December 22 · V1-123.** Desktop and Flatpak pin Pillow 13.0.0 and
pillow-heif 1.9.0 for libheif 1.23.7. The separate libvips 8.18.8 build
also embeds 1.23.7. Keep the package smoke check in step with those
versions. [Neo comparisons](../../technical/briefs/v1-stabilization.md#december-22--v1-123-image-decoders)
cover orientation, profiles, metadata, Apple HDR reconstruction, SDR
references and delivered pixels. Repeat on frozen packages under V1-051.
The [V1-125 review](../../technical/briefs/v1-stabilization.md#december-22--v1-125-dependency-review)
found no ImageMath use. Recheck at freeze.

**December 22 · V1-125, Steve approved.** Refuse a DNG when the XMP packet
read for merge crops declares an XML document type. Stop before expanding
entities, even within the 2 MiB input limit. Preserve ordinary crop and
orientation handling. This can prevent reopening a nonstandard DNG.

General RAW, colour and codec upgrades wait for v1.1 or later under the
[release priorities](../PRD.md#6-release-priorities). Existing signed RAW
and visual acceptance checks remain in scope.

### Existing import checks

**November 17 signed-development gate:** Bayer integration is implemented but
not qualified for shipping. Complete signed X-Trans/unsupported-RAW coverage
without substituting decoder policy; run the focused real-GPU RAW, highlights,
lens, Denoise, edited-stage and every applicable Proof/export/ceiling check;
qualify Windows, macOS, Linux and Flatpak packages and review changed grades
with Steve. Slow qualification needs approval first (more than 30 minutes).

**V1 scope (Steve, October 26, 2026):** item 1 (Steve's review of the zero
RAW start) is v1. Items 2 and 3 (Linux mounted drives; unrecognised TIFF
colour profiles) are after v1.

1. **Finish validation of the zero RAW start:** obtain Steve's visual review
   of the final sheet. Kept thumbnail JPEG compression still exceeds the
   agreed perceptual limits on some photos. The unchanged quick
   Single/fullscreen decoder is deferred to the speed exploration.
2. Linux mounted drives in Locations.
3. **Decided November 2 (Steve): assume, and say so.** Untagged or
   unrecognised colour no longer stops the Library. It develops the photo
   with an assumed interpretation: sRGB primaries and transfer for 8/16-bit
   integer samples, linear Rec.709 for floating-point samples (TIFF and EXR).
   The Details panel shows "Colour assumed". A colour space chosen in Grade
   wins; the assumption is never saved. ROMM/ProPhoto ICC profiles are named
   "ProPhoto RGB" but not supported: Grade asks for a choice, the Library
   shows them as sRGB with an amber "ProPhoto RGB isn't supported" note.
   Open: Grade still opens such files unconverted and asks; real ProPhoto
   support (D50 primaries, 1.8 gamma) is not started.
4. Source workflow checks (Photoshop EXR, GIMP, Adobe and DxO linear DNG)
   as documentation and test work.
5. **Idea for v2 (Steve, October 27, 2026): a fringe tool in RAW
   development.** Correct lens colour fringing before any grading, so HSL,
   hue masks and every later tool see clean edges:
   - Lateral chromatic aberration: scale the red and blue channels slightly
     about the lens centre so they line up with green. Automatic (measured from
     edges) with a manual red/cyan and blue/yellow trim.
   - Defringe: reduce purple and green colour along high-contrast edges only,
     with hue ranges and an amount, and a "show affected areas" view.
   - GPU first with a CPU fallback, like the rest of development.
   Prompted by HSL work on Balanced Rock, where coloured rims around bright
   specks made colour selection harsh. Not started; needs its own brief.
6. **V2 (Steve, November 1, 2026): GPU X-Trans development.** Fuji X-Trans
   RAWs use a 6x6 colour pattern that the GPU RAW route (2x2 Bayer only)
   cannot demosaic. In v1 they show the camera preview first, then develop
   on the CPU inside the Library memory scheduler (branch
   `library-xtrans-thumbnails`). V2 adds an X-Trans demosaic to the GPU
   development, matching Grade's CPU result within the agreed perceptual
   tolerance, for the Library, Grade and export. Not started; needs its own
   brief.
7. **To address (Steve, November 15, 2026): full RAW development time in
   Grade.** Grade's full corrected RAW development works correctly but takes
   too long when many photos need editing one after another (for example a
   whole shoot). The same full import also drives cold paste preparation
   (`library_paste.py`: 16.8 s for DSC06615.ARW on the PC, November 15). Not
   started; needs its own brief. Measure the whole wait from choosing a photo
   to an editable picture first, including how much of it the Library's
   stored development could already cover. Follow AGENTS.md "Speed where it
   is felt". Rendered and exported pictures must stay within the agreed
   tolerances.

## 7. Detail and history

- RAW bridge: [Camera_Linear_RAW_Import_Bridge_Sprint_PRD](../archive/Camera_Linear_RAW_Import_Bridge_Sprint_PRD_2026-09-03.md)
- Linear DNG: [Linear_DNG_Import_Sprint_PRD](../archive/Linear_DNG_Import_Sprint_PRD.md)
- Original input scope and round-trip principle:
  [HDR_Finisher_PRD_v1.2 sections 4 and 13](../archive/HDR_Finisher_PRD_v1.2.md)
- Starting exposure decision: [Photo_Library_PRD section 4, October 11](../archive/Photo_Library_PRD_2026-10-09.md)
- User guide: [import](../../user-guide/import.md); workflows:
  [source preparation](../../workflows/source-preparation.md)


### Use the whole machine — October 25, 2026

Grade import bands and lens remap now use the shared machine-sized CPU pool. Source AVIF receives an explicit per-photo jobs budget. Library LibRaw gets a per-job OpenMP budget; selected development uses free CPUs first. Source hash keeps ordered SHA-256. Source decoder libraries and accuracy are unchanged. Full limits, scratch timings and validation are recorded in
[Photo Library Part A](photo-library.md#part-a--use-the-whole-machine-october-25-2026).


**November 3, 2026: bounded DNG signed-colour correction.** The shared RGB
preparation shader now reads the negative-clamp flag from its own unused field,
rather than DNG's tile width. Mandatory DNG distortion retains signed
colour through the Grade correction handoff and the existing Library gamut
boundary. Ordinary RGB/Ultra HDR clamp choices, Grade's later gamut boundary,
export/Proof loaders, geometry and all agreed limits remain unchanged.

### December 6: Bounded Grade Edge Colour handoff

Windows Grade RAW moves one existing float32 plane at a time into and
out of the GPU reconstruction. The source, reconstruction, Lensfun and
output mathematics, fallback policy and limits stay the same. Sony and
Canon Grade proxies matched exact bytes across the before/after stress
replays. See [app memory](memory-and-caches.md#december-6-windows-grade-edge-colour-transport).
