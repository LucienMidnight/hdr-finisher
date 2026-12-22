# HDR Finisher: Master PRD

- **Owner:** Steve
- **Status:** Living document. Created October 18, 2026, replacing
  `HDR_Finisher_PRD_v1.2.md` and the sprint PRDs. Those are kept, unchanged,
  in [archive](archive/README.md).
- **December 22, 2026** · Steve approved the [v1 release priorities](#6-release-priorities).
  The [live handoff](../technical/v1/status.md) selects the next task.
- **December 18, 2026** · Private Mac candidate for [manual testing](#v1-manual-testing).
  The [stabilisation archive](../technical/archive/briefs/v1-stabilization-2026-12-18.md)
  records the work through Retouch acceptance.

This page describes what HDR Finisher is, the ideas that shape it, and how
it is divided into modules. Each module has its own PRD, which holds that
module's requirements, decisions, current state and open work. The code is
organised the same way, so that no single document or file grows into a
monolith again.

---

## 1. What HDR Finisher is

HDR Finisher is a free, open-source, offline desktop photo editor for
Windows, macOS and Linux. Its focus is HDR photographs for the web. It
takes a photo from the camera RAW (or a finished HDR file from another
editor), grades it while showing true HDR on an HDR display, and delivers
two authored renditions in one file: an HDR picture and an SDR fallback,
joined by a gain map (Ultra HDR JPEG or AVIF). Direct JPEG XL HDR carries
only the HDR rendition.

It began in August 2026 as a finishing-only utility, the last step after
another editor. Since then it has grown into a full editor: camera RAW
development, local adjustments, Denoise, Film Look and a photo Library
with culling, albums, copy and paste of grades, and batch export. The
name stays.

**Who it is for:** photographers, and CGI artists who render scene-linear
EXR, who want HDR pictures on the web without an Adobe subscription. They
know photo editing; they are not programmers.

**Where it stands:** before 1.0, with no outside users. Version 0.9.4 is
the current tagged release. Steve is the only tester.

### V1 manual testing

During the [hands-on review](../technical/briefs/v1-stabilization.md#one-physical-pass-for-steve),
try **Match HDR** on a few photos. Compare SDR colours with the HDR grade.
If colours look wrong or Match fails, keep the photo, grade and any error
message together (V1-025).

## 2. Philosophy

These ideas apply to every module. A module PRD may add its own, but it
may not contradict these.

1. **HDR first, and rigour where HDR matters.** Peak and highlight handling
   keep the tightest limits. The one exact image rule is that a finished
   HDR pixel is limited to the highlight compression target before encoding,
   exactly (Steve, November 16, 2026). Export and Proof are decoded and
   checked with a 1% encoding allowance (Steve, November 14, 2026); larger
   overshoots are corrected locally toward the target or, as a last resort,
   refused. See the Export and Proof module.
2. **Two authored renditions.** HDR and SDR are graded as independent,
   equally good pictures of the same photo. The SDR side is never just a
   by-product. HDR should win with brightness and range, not with stronger
   colour. Steve, November 16, 2026 (safe Film option B): whole-photo Match
   first tries the shared HDR creative grade and Film, then SDR's output tail.
   Only a result passing every safeguard links; otherwise the existing
   independent fit runs and explains why. Linked ordering judges additional
   inversions relative to the settled-HDR Match target, with the existing bins
   and allowance; independent ordering is unchanged. SDR keeps HDR body
   contrast and gently compresses the bright end. Editing SDR's pre-Film
   controls or local creative grade unlinks; HDR edits flow into linked SDR.
3. **Speed where it is felt; the GPU where it pays** (Steve, November 2,
   2026; replaces "GPU first" of October 18). Judge speed by the wait the
   user feels, measured from their action to the result on screen, not by
   one step inside it. Before changing anything, measure where that whole
   wait goes, then choose the cheapest change that removes a large part of
   it: a better order or design, using more CPU cores, skipping work, or
   the GPU.
   - Move work to the graphics card only when it removes about half or more
     of a wait the user can notice (rule of thumb: 50% faster), or when the
     CPU cannot do it acceptably at all (interactive preview, batch export).
     A GPU route that saves around 100 ms, or only matches the CPU, is not
     worth it for v1: each one keeps the image maths in two places, needs
     CPU/GPU agreement checks and graphics-memory budgets, and is exposed to
     faulty graphics cards.
   - The GPU routes that have already earned their place stay: preview,
     Library development and drawing, and export/Proof delivery (a
     45-photo batch went from an estimated 1.5 h to about 5 s a photo).
     The CPU stays the fallback for them.
   - The CPU path may be made faster when that is the cheaper way to a large
     gain.
   - Example (November 2): GPU RAW development in Grade cut one step but
     moved the whole import only from 6.1 s to 5.9 s, so it was stopped.
   **When a GPU attempt fails: one try, then the CPU** (Steve, November 6,
   2026). Every GPU route makes one attempt. If it fails, the work goes to
   its CPU fallback; it is not run again on the GPU. A second GPU attempt is
   allowed only for a failure that is temporary, caused by something outside
   the work itself, and leaves no doubt about the result. When the CPU
   fallback is too slow to accept, make the CPU faster rather than add GPU
   retries (example below).
   - *Worth a second GPU try (at most one):*
     - preempted or paused for higher-priority work (Grade, export, another
       photo): this is not a failure; the work is resumed or requeued and does
       not count as an attempt;
     - graphics memory or the shared reservation briefly held by other work:
       wait for it to be released, then try once;
     - the GPU device was lost or reset (driver reset, renderer restarted):
       recreate the device, then try once;
     - the renderer is still starting or briefly not responding (for example
       a stale heartbeat while it restarts);
     - a timeout caused by contention, not by the job itself hanging.
   - *Go straight to the CPU (the default):*
     - the result fails a validity or range check (invalid, non-finite or
       out-of-range pixels). The run cannot be trusted, and the check cannot
       rule out subtler damage from the same run, which could reach export;
     - a shader compile or validation error, or any other error that will
       repeat with the same input;
     - the job is larger than the card or its budget allows, or the adapter
       lacks a needed feature or limit;
     - out of graphics memory when nothing else is holding it;
     - no GPU, GPU unavailable, or the user chose CPU rendering;
     - the same work has already failed on the GPU in this session.
   - Every retry and every fallback is logged with its reason. A retry never
     changes the output; GPU and CPU still agree within their tolerance.
   - Example (November 6): on a machine with faulty graphics memory, Edge
     colour highlight reconstruction failed the range check on every GPU
     attempt for one photo (five out of five), so a second try only added
     about 10 s. Running the CPU fallback on all cores instead cut it from
     34 s to 9 s with identical output.
   **Use the whole machine** (Steve, October 25, 2026). CPU work that cannot
   run on the GPU (decoding, encoding, indexing, preparation) should scale
   across the available cores rather than be limited to one thread or a fixed
   small count. Background work also scales up when the user is not competing
   for the machine. It stays responsive by running at lower priority and
   yielding to foreground work, rather than by being capped. Fixed caps need a
   stated reason, such as a measured memory limit or a library that is not
   thread-safe.
4. **Judged by eye, within agreed tolerances.** Image differences are
   measured perceptually (ΔE 2000 for SDR, ΔE ITP for HDR): an average below
   the just-noticeable level plus a high-percentile limit, with no
   per-pixel maximum. A tolerance is agreed once, then work stays inside it
   without asking again.
5. **Non-destructive, and the grade lives beside the photo.** Originals are
   never changed. A sidecar beside each photo holds its grade. The Library
   database is an index that can be rebuilt.
6. **Nothing is silently lost or overwritten.** Bulk changes keep the
   previous state. Clashes stop and ask.
7. **Generic, not tuned to one camera.** The same method works for every
   camera and every supported format.
8. **Physically motivated looks.** Film Look follows the physical order
   that light travels through film. Its data comes from manufacturer data
   sheets, labelled as estimates where it doesn't.
9. **Minimal, keyboard first, responsive.** Controls appear when relevant.
   Background work gives way to grading. Whether the app feels fast is
   judged first by Steve using it.
10. **Pre-1.0: no compatibility code.** There is no migration code for old
    projects or preferences. When a feature changes, the affected projects
    are named, and work carries on. From the first public 1.0, later
    1.x releases must preserve the look of saved 1.x grades. Warn before
    an edit would change how the existing grade renders. Hold breaking
    changes for v2. See [Grade](modules/grade.md#december-18--preserve-the-look-of-public-1x-grades).
11. **Assume slow storage** (Steve, November 1, 2026). Serious
    photographers keep large RAW libraries on spinning disks in a NAS or DAS,
    because SSDs are too small. Design for that; a faster drive is a bonus.
    Nothing already prepared waits on a read from the photo drive: it comes
    from the app's own cache on the local disk or from memory. Checks for
    changed files run in the background and in batches (one folder listing,
    not one request per photo). Speed targets are judged on slow storage,
    such as Steve's removable exFAT drive.

## 3. Scope

**In scope:** RAW and HDR import, HDR and SDR grading, local adjustments,
Denoise, Film Look, Black & White, preview and scopes, Proof, export and
batch export, the photo Library, desktop packaging for three platforms.

**V1 additions.** Hue selection and Retouch are built. Inpaint, Heal and
Clone run on the GPU with CPU fallback. Steve accepted the revised Inpaint
texture and brush controls on December 18. See the [Grade PRD](modules/grade.md).

The [December 14 scope checklist](../technical/archive/briefs/v1-stabilization-2026-12-18.md#december-14--v1-checklist)
connects these requirements to the issue register. On December 14 Steve
approved the hybrid Clean Grain appearance for v1. Keep Color Splotches
adjustable at 100% by default. The coloured patches around the camera’s blue S
are post-v1 work. Keep Deep Clean experimental. On December 15 Steve
approved [tiled Clean Grain delivery and conditional JPEG XL correction](modules/export-and-proof.md)
for v1 on the 8 GB Neo. Keep the existing memory and delivery guarantees.

**Minimum hardware (Steve, November 13, 2026):** the MacBook Neo (Apple
A18 Pro, 8 GB unified memory, 6 cores, built-in 2408×1506 Retina screen)
is the minimum supported machine. Every feature must work on it, and
performance work optimises for this class of machine as well as the
Windows PC. Development and testing happen on both machines, which hand
work to each other through GitHub.

**Minimum specification (Steve, November 16 and 22, 2026):**

- **macOS:** Apple silicon arm64 (MacBook Neo / A18 Pro class), 8 GB unified
  memory, WebGPU-capable Apple GPU using Metal; current MacBook macOS tested.
- **Windows:** x64, Windows 11, 16 GB RAM, WebGPU-capable GPU using Direct3D 12
  with current drivers.
- **Linux:** x86_64, 8 GB RAM, working hardware WebGPU; Kubuntu 26.04 LTS is
  the primary target.

The app memory default and minimum are 6 GB on Windows and 4 GB on macOS
and Linux. All platforms require a window of at least 1100×720. An HDR
display is optional.
The user-facing copy is the [Minimum specification table](../getting-started/install-and-run.md#minimum-specification).
Ceilings, maximum and physical reserve belong to [Memory and caches](modules/memory-and-caches.md).

**Out of scope (decided):** compositing and layers, pixel painting and
retouching beyond the v1 Retouch brush, AI-based selection or generation,
stacks for bursts, face
recognition, maps, cloud sync, phone companion, tethering, printing, web
galleries, slideshows and video. Details are in each module's
out-of-scope list.

**Denoise quality trial (November 16, 2026).** The [original brief](../technical/briefs/denoise-v1-quality-trial-2026-11-16.md)
records the quality contract for preserving structure and sharpness during
sensor noise removal. Restoration remains in scope. Any replacement method
must clearly beat the existing method on that contract and receive Steve’s
approval before shipping. The [Denoise PRD](modules/denoise.md) and December
scope decisions above govern the v1 methods and outstanding reviews.

**Deferred to v2 (Steve, October 21, 2026):** Library Looks, linked
photos, portable projects, and an MCP server so an AI assistant can
operate the app. These are not v1 launch requirements. The MCP server
will have its own PRD when work starts. Existing Film Look presets remain
in v1; the deferred Looks feature is the Library browser and workflow.

**Scope history (Steve, October 26, 2026).** See the [release priorities](#6-release-priorities)
for the current order and [section 7](#7-waiting-on-steve) for remaining reviews.

- Steve accepted Retouch for v1 on December 18. The local hue mask
  still needs a visual review alongside HSL.
- Highlight and Shadow Desaturation in Color (COLOR-DESAT-01): **built
  October 27**, awaiting Steve’s by-eye review.
- Presets window: rename, edit, import, export (PRESETS-01). Moved up to v1
  by Steve. **Built October 27:** rename, update, export/import, search and
  `<name>-preset.json` file names.
- Review of Grade's Sharpen control (Detail section). Steve suspects it is
  broken or simply a weak algorithm. Added by Steve. **Done October 27:**
  kept for v1 with a "judge at 100%" reminder; better noise-aware sharpening
  is v2.
- Photo Library: smooth scrolling in very large folders, the Build previews
  command, and batch-export metadata (bundled ExifTool, title and caption,
  creator/copyright template, privacy options). **Built October 27.** Steve
  accepted large-folder speed (now the regression baseline); Build previews
  and metadata await his try. Slight JPEG export differences are accepted for
  v1 and Ultra HDR JPEG stays the HDR export format.
- Tone sliders (Steve, December 20, 2026). Blacks, Shadows, Midtones,
  Highlights and Whites share a photographic brightness scale in both lanes.
  Exposure applies an equal change in stops. Tone shapes overlapping ranges
  relative to middle grey. Highlight Compression owns the delivery peak.
  See the Grade PRD and V1-057 for the by-eye check.
- Graceful old, damaged and newer grades (Steve, October 28, 2026): no
  blank pictures, keep the readable sections, let the user choose, protect
  grades written by newer versions, and say when an update changes a look.
  See the Grade PRD. **Built October 28.**
- Steve's by-eye reviews (RAW exposure sheet, Film Grain, Looks, separate Bloom,
  HSL, exposure-warning wording, Black & White sliders) and the
  [Match check](#v1-manual-testing).
- Library loose ends (November 6): virtual-copy creation/indexing and the remaining
  mezzanine decode/stand-in work are fixed. Windows 4d memory/retained-owner
  acceptance was already completed November 5. Batch 5b true cold/heavy-grade
  acceptance and 4b hand-off speed remain partial; the long idle scope wait
  is removed but some modes still miss 500 ms. The 8 GB Mac acceptance is
  Steve's to run. [Steve clarified the display rule on November 6](modules/photo-library.md#november-6-unedited-raws-stay-sdr-after-development).
  Unedited RAWs stay in SDR. An HDR file follows the Library switch. On
  December 14, V1-029 confirmed that both Grade and Library used the
  embedded SDR picture of the same unedited gain-map AVIF in SDR mode.

**December 14, 2026 · Normal RAW export speed.** Steve counts 50 MP as
normal. Aim for about a minute from Export to a usable file on the Neo.
Check a 20-photo stack end to end as well. See the [single and batch
requirements](modules/export-and-proof.md#december-14--normal-raw-export-and-batch-pace).
Keep the faster long-term goals below.

**After v1 (Steve, October 26, 2026).** Not v1 launch requirements; kept in
each module's open work:

- Detail (100%) stored previews; GPU AVIF gain-map reconstruction.
- Library speed polish: faster HDR/SDR switching, stored previews at
  0.1 s, graded Denoise sharp draws at 0.5 s.
- Library leftovers: indexing settings, dimmed offline drives, drag a
  folder in to pin it.
- **V2 (Steve, November 6, 2026):** the HDR grid comfort cap. It is not
  needed in v1, because unedited RAWs show in SDR until graded (files with
  HDR data still show in HDR when the Library is set to HDR). If built, it
  is an optional advanced setting, not a default.
- Export speed: full-size single export under 15 s, RAW development on the
  GPU inside export, tiled finishing for large sharpened originals.
- Grade reviews: pipeline order (PIPE-01), Texture against Microcontrast
  (DETAIL-01), local Clarity cost (CLARITY-01). (Lift/Gamma/Gain moved into
  v1 as the new tone sliders, October 27.)
- Linux leftovers, unrecognised TIFF colour profiles, the Releases link.

**Idea for v2 (Steve, October 27, 2026):** a fringe tool in RAW development
(chromatic aberration and purple/green defringe). See the
[Import and RAW PRD](modules/import-and-raw.md), open work item 5.

**V2 (Steve, November 1, 2026):** GPU development for Fuji X-Trans RAWs
(the 6x6 sensor pattern). In v1, X-Trans develops on the CPU. See the
[Import and RAW PRD](modules/import-and-raw.md), open work item 6.

**Later, not planned yet:** AI search and tagging (version 2 at the earliest).

## 4. How the app is built

| Part | Folder | Job |
| --- | --- | --- |
| Backend | `codebase/backend/hdr_finisher/` | Python. Opens files, holds the exact colour maths, encodes exports, runs the Library helper. |
| Frontend | `codebase/frontend/` | The interface and the WebGPU renderer, in plain JavaScript. |
| Desktop shell | `codebase/desktop/` | Electron windows. Starts one shared backend. |

The image maths exists twice: in Python (the CPU path) and in GPU shaders.
Parity checks keep the two within tolerance. The shaders are the main path
for preview, Library pictures, export and Proof. Each extra GPU route adds to
this second copy, which is why a new one must clearly pay for itself
(philosophy 3).

Technical detail: [code map](../technical/code-map.md),
[architecture](../technical/architecture.md),
[image-processing pipeline](../technical/image-processing-pipeline.md).
Working rules for coding agents, including how much to test:
`AGENTS.md` at the repository root.

## 5. Module map

| Module | Covers | Main code | PRD | State |
| --- | --- | --- | --- | --- |
| Import and RAW | Input formats, camera RAW and DNG development, source interpretation, starting look | `loader.py`, `raw_import.py`, `linear_dng.py`, `gainmap_decoders.py`, `sessions.py` | [import-and-raw](modules/import-and-raw.md) | Built. **RAW Exposure zero implemented; Library picture agreement and final review open.** |
| Grade | HDR and SDR controls, curves, Detail, local adjustments and masks, Denoise, Black & White, SDR Match, presets | `adjustments.py`, `local_adjustments.py`, `denoise_adaptive.py`, `sdr_match.py`, `frontend/*` panels | [grade](modules/grade.md) | Built, including hue-selection masks, Color desaturation and preset management. Retouch accepted. Match is part of manual testing. |
| Film Look | Stocks, papers, grain, halation, Looks | `film_stock.py`, `film_grain.py`, `film_stocks/`, shaders | [film-look](modules/film-look.md) | Rebuild phases 1 to 6 built. Grain data mostly estimates. |
| Bloom | Frame-wide highlight glow after Film Look and before Vignette | `bloom.py`, WebGPU shaders | [Grade](modules/grade.md) | Amount, Threshold, Radius and bypass |
| Preview and GPU | WebGPU preview, viewport-bounded rendering, zoom, scopes, GPU memory, CPU/GPU parity | `webgpu-*.js`, `gpu-*.js`, `render_cache.py`, `scopes.py` | [preview-and-gpu](modules/preview-and-gpu.md) | Built. Several performance follow-ups open. |
| Memory and caches | Whole-app RAM ceiling and its split between caches, disk allowances, VRAM budget pointers, memory-pressure response | `app_memory.py`, `library_raw.py`, `library_pictures.py`, `library_cache.py`, `library-tile-pool.js`, `gpu-budget.js` | [memory-and-caches](modules/memory-and-caches.md) | 4 GB budget agreed October 29; implementation and acceptance status are recorded in the module PRD. |
| Export and Proof | Output formats, settings, presets, batch export, Proof, HDR ceiling, **GPU delivery** | `exporters.py`, `batch_export.py`, `proofing.py`, `hdr_ceiling.py` | [export-and-proof](modules/export-and-proof.md) | GPU export, Proof and Library pictures built; repeatability and speed follow-ups remain open. |
| Photo Library | Browsing, culling, albums, sidecars, thumbnails, paste, Library pictures | `library_*.py`, `photo-library.js`, `library-*.js` | [photo-library](modules/photo-library.md) | Slices 0 to 6 and paste built. Batch-export metadata built; Library Looks, links and portable projects deferred to v2. |
| Desktop and release | Electron shell, windows, packaging, updates, platforms, release process | `codebase/desktop/`, `packaging/`, `.github/` | [desktop-and-release](modules/desktop-and-release.md) | 0.9.4 tagged. Runtime security and platform qualification open. |

## 6. Release priorities

**Steve’s decision, December 22, 2026.** This order supersedes earlier
preparation plans, including the December 18 private build instructions.
The [release brief](../technical/briefs/v1-stabilization.md#v1-work-order)
defines how to verify each step. Track progress in the
[register](../technical/v1/issues.jsonl).

1. **Secure the runtime and build tools.** Start with a supported, patched
   Electron release. Its Chromium version can change HDR presentation,
   WebGPU behaviour and memory use. Next address image decoders, Python
   test and build tools, and the remaining dependency advisories. Resolve
   applicable risks before release and document why any other findings
   do not apply.
2. **Finish design-token compliance.** Preserve the approved appearance
   across themes. Consolidate exact matches, review missing token values
   with Steve and add checks against new hardcoded styles.
3. **Resume stabilisation.** Resolve the open memory, responsiveness and
   correctness issues on the updated stack. Retain prior failures, the 8 GB
   Neo baseline, all output guarantees and required Windows checks.
4. **Review and freeze.** Steve makes one consolidated hands-on pass.
   Address findings, then identify the exact code, feature set, dependencies
   and 1.0 project writer for the candidate.
5. **Qualify the frozen candidate.** Verify the protected project formats,
   focused release checks, packages and physical hardware on Windows,
   macOS and Linux, including Flatpak. Requalify affected areas after changes.
6. **Prepare publication.** Finish the manual, release notes, limitations,
   screenshots and GitHub presentation against the qualified interface.
   Steve decides when to release. Permission to push, tag or publish stays
   separate.

### V1.1 and later

**First after v1 ships, Steve, December 22.** Start the
[Grade performance project](../technical/briefs/v1-1-grade-performance.md).
Prioritise smooth zoom and 30 fps during navigation and slider movement.
Explore reusable Denoise results, a single luminance map for Film grain,
simpler artistic algorithms and local SSD scratch. Allow initial preparation
for expensive effects. Keep v1 requirements unchanged.

Use the qualified v1 build as the reference. Update general dependencies,
RAW development, colour science and codecs one at a time. Bring an update
forward only for a specific security, compatibility or correctness need.

Plan the [five large-file refactors](../technical/code-map.md#after-v1)
as a separate v1.1 engineering project. Verify each extraction independently.
Keep focused fixes for v1 defects in scope. Existing v2 feature decisions
in section 3 stand.

### Earlier priorities and evidence

- **October 18–26.** Earlier priorities covered [GPU delivery](../technical/archive/briefs/codex-brief-gpu-delivery-build-2026-10-18.md),
  [prepared-folder culling](modules/photo-library.md#prepared-folder-fullscreen-culling-october-25-2026),
  [zero RAW starting exposure](modules/import-and-raw.md), batch metadata,
  Heal and local hue selection. For culling, preparation means pictures are
  ready to display while rating a folder of 200–300 photos. Logs help locate
  delays. Steve judges the result on screen.
- **November 8 release check.** Two GPU exports differed. The cause was
  unconfirmed. Proof shared the render, so it could miss the difference.
  Independent sessions with 3/2 GiB admission caps produced identical files
  on November 11. Keep the [repeatability check](modules/export-and-proof.md) and the
  original report. The same review recorded [file operations](modules/photo-library.md)
  taking about ten seconds with Steve’s cache and the [Film Look](modules/film-look.md)
  half-precision limit. Use the live register for their current disposition.
- **November 14–December 21.** Steve saw Tone changes take about 2–3.7 s
  at 100% with heavy Film Look and Denoise on the Neo. The
  [Grade replay](../technical/v1/scorecard.md#neo-grading-replay--v1-114)
  covers edits followed by zoom, pan and Fit. See the [later results](../technical/v1/scorecard.md#december-21-neo-performance-pass)
  and [test chooser](../../codebase/tests/performance/README.md#choosing-a-grade-test-on-the-neo)
  before scheduling checks.

## 7. Waiting on Steve

| Item | Kind | Module |
| --- | --- | --- |
| V2 linked photos: whole grade or chosen groups; where the link is stored | Deferred decision | Photo Library |
| V2 portable projects: one-file packing; project index file ending | Deferred decision | Photo Library |
| V2 Library Looks: one menu or two | Deferred decision | Photo Library |
| Nested tags | Unapproved idea outside the stabilisation checklist | Photo Library |
| [Match during editing](#v1-manual-testing) | V1-025 | Grade |
| First Clean Grain drag at 100%, zoom flicker and export waits | V1-031 and V1-033 | Grade and Export |
| Clean Grain portrait and lettering, pan after editing | V1-105 and V1-116 | Denoise and Preview |
| Fast Film Look, Grain, Looks and separate Bloom | V1-053 and V1-054 before main | Film Look and Grade |
| Match SDR highlights and stronger headroom | V1-055, separate from PC fit safety in V1-019 | Grade |
| Desaturation, Tone, Black & White, HSL and local hue | V1-056 through V1-059 | Grade |
| Exposure warnings, shadow threshold and RAW starting exposure | V1-060 | Photo Library |

Denoise research switches are isolated from normal launches (V1-043).
See the [live register](../technical/v1/issues.jsonl) for acceptance
steps and the [machine list](../technical/pc-followups.md) before handover.

<a id="export-exclusive-rename-follow-up"></a>

The macOS/Linux exclusive publication fix landed in `f1f394c0`. Keep overwrite
and interruption coverage in V1-020 and Windows verification in V1-021.

### Mac and PC handover

The November 27 merge instruction is superseded. Use `stabilization/v1`
and the [release sequence](../technical/briefs/v1-stabilization.md#qualification-sequence).
Keep the app versions together across machines. Older builds may reject
versioned Vignette settings and show a different Film Exposure result.
Retain the [large export comparison](../technical/research/large-export-cpu-default.md)
and [earlier PC findings](../technical/reports/overnight-release-check-2026-11-25.md)
in the baseline review. V1-011 covers repeatability, V1-023 covers the 8 GB
Library and 50 MP journey, V1-030 covers whole waits and V1-050 covers the
focused release run, per-machine timings and deadline review.

## 8. How the documents are kept

The aim is one place for each fact, so plans and code don't drift apart
again.

- **This page** holds the scope, the philosophy, the module map and the
  priorities. Update it when any of those changes.
- **One PRD per module** in `docs/product/modules/`. Each has the same
  sections: Purpose, Scope, Decisions (dated), Current state, Open work,
  Detail and history. When a requirement, decision or status changes,
  update that module's PRD in the same commit as the code.
- **Status comes from the code, not from memory.** A build is marked done
  in its module only when the code is committed. A brief that is only
  partly finished leaves its remaining items listed under Open work.
- **No new sprint PRDs.** A piece of work is a brief in
  `docs/technical/briefs/`, pointing to the module PRD it serves. When the
  brief is finished, its outcome goes into the module PRD and the brief
  moves to `docs/technical/archive/briefs/`.
- **History is archived, not deleted.** The old PRDs, sprint plans and
  finished briefs keep their original text in
  [archive](archive/README.md) and `docs/technical/archive/`. Code comments
  that cite an old PRD section (for example "Viewport-Bounded GPU Preview
  PRD 5.1") refer to those archived files.
- **Other living documents:** [known limitations](../known-limitations.md)
  (what doesn't work and why), [photo library internals](../technical/photo-library.md),
  [library speed architecture](../technical/library-speed-architecture.md),
  the user guide under `docs/user-guide/`, and the mock-ups in
  `library-wireframes/` and `export-wireframes/`.

### Status words

| Word | Meaning |
| --- | --- |
| Built | In the code and covered by checks. Not necessarily tested by Steve. |
| Partly built | Some of it is in the code. The module lists what is missing. |
| Not built | No code yet. |
| Decided out | Will not be built. Stays listed so it isn't proposed again. |

### Glossary: Library pictures (Steve, October 25, 2026)

Use these words in documents, briefs, logs, code comments and reports. Picture
**sizes** describe what is stored or drawn. Fullscreen **steps** describe what
the user sees happen. A step uses a size; the two are never interchangeable.

**Picture sizes**

| Term | Meaning |
| --- | --- |
| Camera preview | The JPEG embedded in a camera RAW file. Not HDRF's grade. Used in the grid and filmstrip only without an eligible finished thumbnail; extracted previews are retained in bounded RAM (October 26). In Single and fullscreen it may be the quick draw only for an **unedited** photo with no thumbnail yet (Steve, October 25; amends the October 14 "never" rule). |
| Thumbnail | 640 px picture with the current grade and HDR/SDR mode. Used in the grid and filmstrip. |
| Screen preview | Picture sized to the display (2560 px long edge today), with the current grade and HDR/SDR mode. Used in Single, fullscreen and Compare at Fit. A *stored screen preview* is one saved to disk (built for Single/fullscreen Fit and Build previews, October 26-27). |
| Detail preview | Full-resolution picture for 100% focus checking. Today it is developed for the selected photo only; stored detail previews are later work. |

**Fullscreen steps**

| Term | Meaning |
| --- | --- |
| Quick draw | The photo's own thumbnail, enlarged to Fit as an instant stand-in. For an unedited photo with no thumbnail yet, its camera preview may provide the quick draw until HDRF's picture is ready. Never another photo or an obsolete grade. |
| Sharp draw | The screen preview replacing the quick draw. |

**Related terms**

| Term | Meaning |
| --- | --- |
| Scene | Developed, ungraded working data (640 and 2560 px, float16) that thumbnails and screen previews are drawn from. Not a finished picture. |
| Ready window | Finished screen previews kept in memory around the current photo in fullscreen. |
| Build previews | The implemented user command that makes stored screen previews for a selection, kept until discarded. Stored detail previews remain later work. |

Older documents say "640 tier", "2560 tier", "Fit picture", "kept picture",
"stand-in" or "1:1". Read them with this table; do not rewrite history to match.
