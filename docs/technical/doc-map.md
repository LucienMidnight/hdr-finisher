# Documentation map

The [start-here guidance and update rule](../../AGENTS.md#documentation-map-steve-october-30-2026) are in AGENTS.md. Code paths and unlinked examples below are relative to the `ai` Git root.

## V1 candidate and stabilisation history

- [Current handoff](v1/status.md) shows the phase, next task and dependencies.
  Generated from the [issue register](v1/issues.jsonl).
- [Repository maintenance](briefs/v1-stabilization.md#repository-maintenance) records v1 housekeeping, dependencies and outstanding decisions.
- [Candidate handoff](briefs/v1-stabilization.md) covers manual testing,
  the remaining checks, register rules and public qualification.
- [Stabilisation archive, December 13–18](archive/briefs/v1-stabilization-2026-12-18.md)
  preserves the integration base, decisions, investigations and test results.
- [Performance scorecard](v1/scorecard.md) links workflows and measurements.
- [Thread prompts](v1/threads.md) cover handoff, resumption and review.

## Product (what to build and why)

- [`docs/product/tooltips.md`](../product/tooltips.md): generated tooltip editing catalogue, by workflow;
  Steve edits text here, then an agent applies it to source and regenerates with
  [`codebase/tools/tooltip-catalogue.cjs`](../../codebase/tools/tooltip-catalogue.cjs). Preserve unapplied edits before regenerating.
- [`docs/product/PRD.md`](../product/PRD.md): master PRD. Scope, philosophy, module map,
  priorities, open work per module.
- [`docs/product/modules/photo-library.md`](../product/modules/photo-library.md): the Library. Status at the top,
  then dated decisions, current state and open work. The largest module PRD.
- [`docs/product/modules/memory-and-caches.md`](../product/modules/memory-and-caches.md): owns the RAM ceiling, cache
  shares, disk allowances and VRAM budgets. Read it before touching any
  cache or size.
- [`docs/product/modules/grade.md`](../product/modules/grade.md): the Grade editor (tools, tone, local
  adjustments, retouch, HSL).
- Denoise work starts by reading [`docs/product/modules/denoise.md`](../product/modules/denoise.md). Add new
  methods tried, problems found and Steve's decisions there. It also records
  Deep Clean's slider maths and eligibility for Grade, Export and Proof.
- [`docs/product/modules/preview-and-gpu.md`](../product/modules/preview-and-gpu.md): GPU preview, render planning,
  VRAM budgets, tiles.
- [`docs/product/modules/export-and-proof.md`](../product/modules/export-and-proof.md): export formats, metadata,
  Proof, GPU delivery, export speed.
- [`docs/product/modules/import-and-raw.md`](../product/modules/import-and-raw.md): decoding sources, camera RAW and
  DNG import settings.
- [`docs/product/modules/film-look.md`](../product/modules/film-look.md): Film Look stocks, papers, grain,
  halation.
- [`docs/product/modules/desktop-and-release.md`](../product/modules/desktop-and-release.md): Electron shell,
  packaging, release process.
- [`docs/product/archive/`](../product/archive/): 26 old sprint PRDs and handoffs. History only;
  module PRDs win.

## Technical (how it works)

- [Windows PC Phase 6 baseline](audits/2026-12-05-pc-phase6/summary.md):
  Grade modules at Fit and 100%, plus noisy Denoise and Film delivery.
- [Windows PC Phase 6 triage](audits/2026-12-05-pc-phase6-triage.md):
  all release and audit failures, locked rechecks, and decisions still open.
- [`docs/technical/audits/2026-12-06-mac/README.md`](audits/2026-12-06-mac/README.md): December 6 Mac bug audit of all areas, findings and fix packages.
- [`docs/technical/audits/2026-12-05-pc/README.md`](audits/2026-12-05-pc/README.md): post–December 4 Windows code audit, Grade and single-file Proof checks, and open findings.
- [`docs/technical/audits/2026-12-02-mac-interactivity-audit.md`](audits/2026-12-02-mac-interactivity-audit.md): ranked Grade
  and RAW-open timings, native tile findings and next steps for the MacBook Neo.
- [`docs/technical/audits/2026-11-28-mac/repo-organisation.md`](audits/2026-11-28-mac/repo-organisation.md): what is
  already well organised, what was tidied and what was left for later.

- [`docs/technical/reviews/backend-delivery-review-2026-11-26.md`](reviews/backend-delivery-review-2026-11-26.md): delivery and
  IO source review, check coverage and follow-ups.
- [`docs/technical/reports/m1-colour-follow-up-2026-11-15.md`](reports/m1-colour-follow-up-2026-11-15.md): colour
  errors remaining after the SDR Match clipping fix.
- [`docs/technical/reports/m1-print-stage-2026-11-15.md`](reports/m1-print-stage-2026-11-15.md): Film print-stage
  control experiments for SDR Match.
- [`docs/technical/reports/n5-start-hdr-2026-11-16.md`](reports/n5-start-hdr-2026-11-16.md): research-only inverse
  Match experiment. Not exposed in the app.

- [`docs/technical/reports/sprint-cleanup-audit-2026-11-29.md`](reports/sprint-cleanup-audit-2026-11-29.md): morning report of
  the cleanup and performance sprint: gains, Steve's open decisions, checks.
- [`docs/technical/reports/release-check-0-9-4-2026-11-28.md`](reports/release-check-0-9-4-2026-11-28.md): local Mac
  v0.9.4 fast checks, Curves test fix and focused-run budget blocker.

- [`docs/technical/reports/overnight-release-check-2026-11-25.md`](reports/overnight-release-check-2026-11-25.md): Mac
  release check of Nov 25 (97/117), every failure's cause and fix, Steve's
  open decision on CPU-strip exports (with its ready `.diff`), timings.

- [`docs/technical/research/large-export-cpu-default.md`](research/large-export-cpu-default.md): native CPU/GPU routing
  at the 4 GB Mac and 6 GB Windows defaults, with PC measurements.

- [`docs/technical/reports/encoding-fidelity-fixes-2026-11-16.md`](reports/encoding-fidelity-fixes-2026-11-16.md):
  finished-renderer test split, shared-picker regression, stage attribution and
  non-shipping JPEG/AVIF/JXL fidelity-versus-size options.

- [`docs/technical/reports/film-look-equal-input-trial-2026-11-16.md`](reports/film-look-equal-input-trial-2026-11-16.md):
  isolated common scene Film research, colour/character, saved-grade drift,
  Match safeguards and CPU costs; no shipping order change.

- [`docs/technical/reports/encoding-drift-avif-jxl-2026-11-16.md`](reports/encoding-drift-avif-jxl-2026-11-16.md):
  AVIF/JXL renderer sensitivity, own-source fidelity and measured minimum HDR Peak.

- [`docs/technical/reports/encoding-drift-jpeg-ultrahdr-2026-11-16.md`](reports/encoding-drift-jpeg-ultrahdr-2026-11-16.md):
  non-shipping JPEG Ultra HDR sensitivity, stage and own-source fidelity research.

- [`docs/technical/logging.md`](logging.md): rotating diagnostic logs, action correlation,
  Grade Grain reason codes and timeline usage.
- [`docs/technical/code-map.md`](code-map.md): where things live in the code. Read before
  editing.
- [`docs/technical/library-grade-resource-map-2026-11-05.md`](library-grade-resource-map-2026-11-05.md): Library/Grade
  pixel ownership, copies, repeated loads and measurement questions (research).
- [`docs/technical/architecture.md`](architecture.md): processes and data flow (Electron,
  Python backend, helpers).
- [`docs/technical/image-processing-pipeline.md`](image-processing-pipeline.md): the processing order
  contract for preview and export.
- [`docs/technical/highlight-compression.md`](highlight-compression.md): highlight compression
  reference (the one exact HDR limit).
- [`docs/technical/local-adjustments.md`](local-adjustments.md): local adjustment data and edge
  controls.
- [`docs/technical/sdr-match.md`](sdr-match.md): HDR-to-SDR Match.
- [`docs/technical/denoising.md`](denoising.md): Denoise implementation contract, including Deep Clean delivery and
  the Deep Clean and Clean Grain reconstruction and delivery paths.
- [`docs/technical/denoise-accuracy-review-plan-2026-10-04.md`](denoise-accuracy-review-plan-2026-10-04.md),
  `denoise-followups-2026-10-04.md`: Denoise review history.
- [`docs/technical/denoising-technology-watch-2026.md`](denoising-technology-watch-2026.md): denoise research.
  Not a commitment.
- [`docs/technical/photo-library.md`](photo-library.md): how the Library stores and protects
  grades, sidecars and caches.
- [`docs/technical/library-speed-architecture.md`](library-speed-architecture.md): October 12 Library speed
  findings (history; the scheduler design supersedes the scheduling parts).
- [`docs/technical/gpu-retry-audit-2026-11-06.md`](gpu-retry-audit-2026-11-06.md): where each GPU route
  retries or falls back to the CPU, checked against the November 6 GPU
  failure rule (static audit; open work, not yet acted on).
- [`docs/technical/performance-table.md`](performance-table.md): how long every action takes,
  against its target. Update it with every new timing.
- [`docs/technical/development.md`](development.md): contributor guide (build, run, test).
- [`docs/technical/agent-reference.md`](agent-reference.md): context and lookup details for the standing rules.
- [`docs/technical/pc-followups.md`](pc-followups.md): cross-machine follow-up list.
- [`docs/technical/doc-map.md`](doc-map.md): this documentation map.
- [`docs/technical/test-photos.md`](test-photos.md): approved shared photo corpus, manifest,
  replacement inventory, PC-only exceptions and v2 fixture hand-over.
- [`docs/technical/archive/slice-3-stage-reports-2026-10-11.md`](archive/slice-3-stage-reports-2026-10-11.md): Library slice 3
  stage reports (history).
- [`docs/technical/archive/legacy-sdr-match-removal-next-thread-prompt-2026-10-06.md`](archive/legacy-sdr-match-removal-next-thread-prompt-2026-10-06.md):
  old handoff prompt (history).
- [`docs/technical/evidence/library-codecs-and-cold-decode-2026-10-26.md`](evidence/library-codecs-and-cold-decode-2026-10-26.md):
  stored screen preview and cold decode measurements.
- [`docs/technical/incidents/`](incidents/): four September 2026 incident reports (OBS
  black screen, crop OOM, geometry audit, preview resolution stall).
- [`docs/technical/archive/`](archive/): old evidence, prompts and briefs
  (132 tracked files, including 71 finished briefs, at the time of the original map count). History only. Includes
  `archive/briefs/library-resource-scheduler-design-2026-10-30.md`, the
  finished Library memory and GPU scheduler design; "scheduler 7.x"
  references in the Library and memory PRDs point there.

- [`docs/technical/archive/briefs/next-version-investigation-sprint-2026-11-13.md`](archive/briefs/next-version-investigation-sprint-2026-11-13.md):
  completed investigation plan. The proposal and 12 research reports are below.
- [`docs/technical/archive/briefs/backend-startup-reliability-2026-11-27.md`](archive/briefs/backend-startup-reliability-2026-11-27.md):
  completed Windows startup and process-ownership hardening. Cross-platform
  follow-up stays in the Desktop and release PRD.
Completed thumbnail-memory work: [`docs/technical/archive/briefs/library-thumbnail-memory-stall-2026-11-04.md`](archive/briefs/library-thumbnail-memory-stall-2026-11-04.md) (November 5: admission and hidden job-buffer release).

Completed GPU-first zoom work: [`docs/technical/archive/briefs/codex-brief-library-zoom-gpu-first-2026-11-05.md`](archive/briefs/codex-brief-library-zoom-gpu-first-2026-11-05.md) (November 5: selected GPU scene, background publication and hand-over; first-round exclusions and validation limits in the Library module PRD).

Completed UI polish (pending visual sign-off): [`docs/technical/archive/briefs/codex-brief-ui-polish-unified-title-bar-2026-11-06.md`](archive/briefs/codex-brief-ui-polish-unified-title-bar-2026-11-06.md) (November 6: unified toolbar, borders, tabs, accents, text, Library/Export, graph frames, wheel and icon).

Completed UI polish round 2 (pending visual sign-off): [`docs/technical/archive/briefs/codex-brief-ui-polish-round-2-2026-11-06.md`](archive/briefs/codex-brief-ui-polish-round-2-2026-11-06.md) (November 6: Developed badge preference, centred bypass eye, thin resize rails, whole-module wheel reset and transparent polar grid; no tab changes).

Completed UI polish round 3 (pending visual sign-off): [`docs/technical/archive/briefs/codex-brief-ui-polish-round-3-2026-11-06.md`](archive/briefs/codex-brief-ui-polish-round-3-2026-11-06.md) (November 6: joined-plate in-panel tabs, larger workflow tabs, title-case panel titles, centred menu and stable title hover).

Completed UI polish round 4 (pending visual sign-off):
[`docs/technical/archive/briefs/codex-brief-ui-polish-round-4-2026-11-06.md`](archive/briefs/codex-brief-ui-polish-round-4-2026-11-06.md)
(November 6: Sofia title font, Export switches/empty state/disabled action,
menu wording, size label and Library toolbar; workflow tab font only).

## Briefs and research

- [Step 27 High ISO Fit binning](../../prototypes/high-iso-denoise/step27-fit-binned/NOTES.md):
  offline Sony Fit comparison, full-size Fit review pairs and GPU cost estimate.
See [the active brief folder](briefs/) and [the archived brief folder](archive/briefs/).

- [`docs/technical/briefs/2026-12-03-realtime-consistency-and-clean-grain-sprint-prd.md`](briefs/2026-12-03-realtime-consistency-and-clean-grain-sprint-prd.md): realtime Grade consistency and Clean Grain lab v2.
- [`docs/technical/briefs/clean-grain-upgrade-sprint-2026-12-09.md`](briefs/clean-grain-upgrade-sprint-2026-12-09.md): Clean Grain mini sprint borrowing High ISO edge and colour-mottle steps; tried/rejected list, photo set, plan and log.
- [`docs/technical/archive/briefs/manage-grades-2026-12-06.md`](archive/briefs/manage-grades-2026-12-06.md): Library bulk grade-conflict workflow, save dates, writer decisions and approved mock-up.
- [`docs/technical/briefs/realtime-drag-ledger-2026-12-04.md`](briefs/realtime-drag-ledger-2026-12-04.md): running
  record of the 20–30 fps Grade drag work: estimated ms per module, every
  idea tried and its outcome, next steps. Update it whenever anything is
  tried or measured.
- [`docs/technical/briefs/sprint-cleanup-audit-2026-11-28.md`](briefs/sprint-cleanup-audit-2026-11-28.md): the current
  sprint. Cleanup, bug review and per-Grade-module performance audit (no new
  features); work packages, audit plan, tolerances and data formats.
- [`docs/technical/audits/README.md`](audits/README.md): repeatable code and Grade module audits:
  `findings-v1` and `module-impact-v1` formats, how to re-run and compare.
  One folder per run (`<date>-mac`, `<date>-pc`). Includes native gesture
  evidence, fixture overrides, and Fit authoring for 100% Local and Retouch.
- [`docs/technical/briefs/film-fast-look-2026-11-28.md`](briefs/film-fast-look-2026-11-28.md): approved fast Film
  Look (consistent Grain and compact Mist, same in preview and export) on
  branch `film-fast-look`; Steve reviews crops before merge.
- [`docs/technical/research/unified-multiscale-phase1-2026-12-02.md`](research/unified-multiscale-phase1-2026-12-02.md):
  offline Grade crop screens and standalone MacBook Neo WebGPU timings.
  No shipping changes or quality approval.
- [`docs/technical/research/clean-grain-specks-mottle-2026-12-03.md`](research/clean-grain-specks-mottle-2026-12-03.md):
  Phase 4 residual color specks, background mottling, and separate light/dark
  brightness-speck trials with an offline crop review. Research only.
- [`docs/technical/research/demosaic-lens-resampler-2026-11-30/report.md`](research/demosaic-lens-resampler-2026-11-30/report.md):
  Phase 0 research on lens-correction bilinear grid/worm artifacts, Bayer
  signed AHD vs RCD/LMMSE, Fuji X-Trans Markesteijn, Denoise coupling and
  the phased v1 plan.
- [`docs/technical/research/film-speed-2026-11-28/`](research/film-speed-2026-11-28/): Film Look speed research
  (Sol measured pass costs, Neon design survey, Mist PSF scripts) behind the
  approved fast Film plan.

- [`docs/technical/briefs/sdr-match-tone-fit-2026-11-27.md`](briefs/sdr-match-tone-fit-2026-11-27.md): picture-based
  SDR Tone/Highlight Compression fit and per-module HDR Match actions.
- [`docs/technical/briefs/denoise-grain-gpu-design-2026-11-20.md`](briefs/denoise-grain-gpu-design-2026-11-20.md): Fine Grain
  and Clean Grain GPU feasibility and bounded zoom design.
- [`docs/technical/briefs/denoise-mac-open-items-2026-11-20.md`](briefs/denoise-mac-open-items-2026-11-20.md): Mac Denoise
  and Match checks, findings and remaining work.
- [`docs/technical/briefs/export-speed-plan-2026-11-20.md`](briefs/export-speed-plan-2026-11-20.md): CPU export
  speed proposals and expected whole-export gains.
- [`docs/technical/briefs/gpu-export-memory-2026-11-20.md`](briefs/gpu-export-memory-2026-11-20.md): MacBook Neo GPU
  export memory findings and the qualified Clean Grain Large SDR JPEG route.
- [`docs/technical/briefs/codex-brief-export-gpu-speed-2026-10-20.md`](briefs/codex-brief-export-gpu-speed-2026-10-20.md): GPU
  export speed.
- [`docs/technical/briefs/codex-brief-hsl-edge-controls-2026-10-27.md`](briefs/codex-brief-hsl-edge-controls-2026-10-27.md): HSL
  edge controls.
- [`docs/technical/briefs/codex-brief-library-draw-live-2026-10-19.md`](briefs/codex-brief-library-draw-live-2026-10-19.md):
  Library live drawing for developed and edited photos. Whole-grid
  measurements and picture agreement are still open.
- [`docs/technical/briefs/codex-brief-raw-starting-exposure-zero-2026-10-18.md`](briefs/codex-brief-raw-starting-exposure-zero-2026-10-18.md):
  Implemented zero RAW starting Exposure. Steve’s visual review and
  Library-to-Grade picture agreement are still open.
- [`docs/technical/briefs/prerelease-remediation-plan-2026-10-24.md`](briefs/prerelease-remediation-plan-2026-10-24.md):
  prerelease test remediation plan.
- [`docs/technical/briefs/proposal-next-version-2026-11-13.md`](briefs/proposal-next-version-2026-11-13.md): proposal for
  0.9.3, 0.10 and 1.0 (open 0.9.2 items, local AI feasibility, feature
  parity, phased plan, decisions for Steve). Approved November 13
  (phases 1–3; decision 9 still open).
- [`docs/technical/briefs/mac-phases-1-3-2026-11-13.md`](briefs/mac-phases-1-3-2026-11-13.md): the current work.
  Phases 1–3 built and tested on Steve's MacBook (Mac set-up first; the
  Windows PC becomes the advisory release-point check).
- [`docs/technical/research/next-version-2026-11-13/`](research/next-version-2026-11-13/): the 12 research
  reports behind that proposal (A1–A5, A1b, A1c, B1–B3, C, C2).
- [`docs/technical/briefs/sprint-0-9-3-feedback-2026-11-15.md`](briefs/sprint-0-9-3-feedback-2026-11-15.md): the current
  sprint. Steve's 0.9.3 notes, review findings on the November 15 PC
  changes, status board, decisions and work packages W1–W7.
- [`docs/technical/briefs/denoise-v1-quality-trial-2026-11-16.md`](briefs/denoise-v1-quality-trial-2026-11-16.md): Denoise
  v1 quality trial (AI or classical): goal, measured quality contract,
  candidates, phases and open questions for Steve. Research reports go in
  [`docs/technical/research/denoise-v1-2026-11-16/`](research/denoise-v1-2026-11-16/).
- [`docs/technical/research/denoise-v1-2026-11-16/`](research/denoise-v1-2026-11-16/): Phase 1 Denoise research;
  `candidates.md` checks weight/code licences, classical alternatives,
  minimum-Mac feasibility and the four recommended prototype adapters.
  `harness-baseline.md` is the CPU harness baseline: corpus ISO inventory,
  provisional camera noise fits and current Denoise quality limits.
  `rawnind-prototype.md` records Phase 2 RawNIND linear/Bayer adapters,
  strength curves, clean-mosaic bias, native-frame timing and quality verdicts.
  `classical-prototypes.md` records Phase 2 tuned-current, darktable wavelet
  and GALOSH RAW CPU quality, native-frame time/memory, review crops and
  licence/patent qualifications; no shipping replacement is approved.
  `public-pairs.md` records public dataset licences, the explicitly CC0
  RawNIND subset, held-out/seen labels, bounded registration and baseline
  truth measurements; no replacement candidate is run on the full pair set.
  `pilot-wiener.md` records cached self/tuned/RawNIND-pilot empirical Wiener
  adapters, full/half-resolution fidelity including held-out/seen public
  pairs, live-control sweeps, native CPU time/memory, review crops and
  per-variant quality-contract verdicts.
  `ai-experimental-design.md` proposes the standalone experimental Bayer
  RawNIND integration: shared RAW source, eligibility, live Strength, offline
  packaging, cache/memory choices, work packages and decisions for Steve.
  `ai-highlights.md` evaluates original-sensor Bayer AI with Opposed/Edge
  reconstruction, protected region blends, boundary/texture risks, signed
  shadows, frame-global gain, native CPU costs and decision crops; research only.
  `speck-cleanup.md` records residual-outlier and shadow-colour classical
  cleanup variants, lifted-shadow tails, detail failures, native CPU costs
  and the GPU/CPU integration limits; current Denoise stays unchanged.
  `noise-model-and-raw-specks.md` records the clipped-bright-bin noise-fit
  failure, stable model and held-out/seen comparisons, native CPU costs,
  GPU integration limits and the stopped RAW-adapter handoff.
  `dark-noise-strength.md` diagnoses clipped-bright calibration and signed
  shadow-speck retention, tests informative-block/gain adapters on signed
  primary and clipped secondary inputs, and records quality, crops, native
  CPU costs and the partial-fix/GPU-qualification limits.
  `demosaic-noise.md` separates signed demosaic changes from light per-CFA
  smoothing, with fixed-shadow tails, clean-detail/held-out comparisons,
  native CPU costs, decision crops and unmeasured GPU-integration limits.
  `lmmse-demosaic.md` evaluates the faithful pinned RawTherapee LMMSE port on
  signed Bayer: calibration-repaired comparisons, clean-input risks, fixed
  shadow tails, native CPU costs, decision crops and shipping/GPU requirements.
  `raw-pixel-cleanup.md` records historical calibration-backed cleanup and
  the November 17 map-free single-photo hot-pixel trial: real-light risks,
  unconfirmed candidates, held-out/seen results, native cost and kernel
  CPU/GPU agreement; optional default-off recommendation, no app integration.
  `signed-shadows.md` records signed AHD and unchanged-Denoise trials,
  neutral-bias gains but unresolved Canon specks, native CPU cost and the
  complete downstream signed-range shipping/changed-grade audit.
  `early-outlier-taming.md` records signed pre/post-AHD soft noise-envelope
  clamping, similarity/size and threshold sweeps, uniform-grain alternatives,
  fixed speck zooms, small-star/clean-detail failures, native CPU cost and
  bounded GPU-kernel agreement; research only, no automatic default approved.
  `chroma-cleanup.md` records green-CFA matching, colour-difference medians
  and luminance-preserving green–magenta repairs on approved 2.5σ taming,
  fixed gallery/clean-colour risks, held-out/seen fidelity, native CPU cost
  and the limits of colour-only cleanup; research only, no app changes.
  `speck-rnd-proposal.md` maps noise to its correction stage and ranks the next
  four trials. Its six-RAW diagnostic tests whether Denoise makes existing
  peaks more conspicuous, with same-site evidence on the Canon night photo.
  `colour-speck-trials.md` traces Steve's 238 marked spots, compares the two
  colour-only methods across all 54 areas and records native CPU costs.
  `canon-speck-ladder.md` compares strength ladders and protected Bayer AI
  on Steve's six Canon areas, with 38 marked-site readings and native CPU costs.
  `even-keep-round4.md` compares brightness grain, local hue range, dark clump
  breakup and the 54-area edge-case check, with native CPU timings.
  `round5-relative-colour-and-patch.md` compares relative colour cleanup,
  nearby healing and whole-area patch averaging on the Canon and Sony,
  with marked-site results, visible artefacts and native CPU timings.
  `predemosaic-round4.md` records the quieter fine-grain trial, the six-step
  luminance sweep, the native crops and the remaining hair and mark issues.
  Reproduction needs the untracked Round 3 trial sources and staged crops.
- [`docs/technical/archive/briefs/denoise-experimental-grain-modes-2026-11-19.md`](archive/briefs/denoise-experimental-grain-modes-2026-11-19.md):
  historical experimental Fine Grain and Clean Grain implementation beside
  Standard. MacBook timings and the open visual review are in the Grade and
  performance documents. The AI method stays deferred to v2.
- [`docs/technical/briefs/denoise-clean-grain-fixes-2026-11-19.md`](briefs/denoise-clean-grain-fixes-2026-11-19.md): Clean Grain
  fixes after Steve's first app test. Native preparation, the removal of Dark
  Specks and the Fine Grain edge finding are recorded in the Grade PRD.
  The colour-mark and detail acceptance work remains open.
- [`docs/technical/archive/briefs/denoise-harsh-specks-baseline-speed-2026-11-19.md`](archive/briefs/denoise-harsh-specks-baseline-speed-2026-11-19.md):
  railing-light fix, the three-method crop reference and MacBook baseline
  with 110% measurements. Lists the remaining Canon timing cases. The Grade
  PRD records the ranked speed plan and the memory failures.
- [`docs/technical/briefs/sprint-denoise-gpu-logging-2026-11-21.md`](briefs/sprint-denoise-gpu-logging-2026-11-21.md): the
  current sprint. App-wide logs, Grade Grain route robustness, a faster CPU
  Grain backup and Grain on the GPU above 8,192 pixels. Read it before any
  sprint package.
- [`docs/technical/briefs/denoise-gpu-fallback-memory-2026-11-21.md`](briefs/denoise-gpu-fallback-memory-2026-11-21.md): PC
  measurements of Grade Grain memory, the map of every GPU-to-CPU exit and
  the inferred MacBook Neo limits.
- [`docs/technical/briefs/denoise-micro-grain-app-2026-11-20.md`](briefs/denoise-micro-grain-app-2026-11-20.md):
  Round 3 Bayer Denoise app design and feasibility checks.
- [`docs/technical/briefs/denoise-export-proof-breakdown-2026-11-20.md`](briefs/denoise-export-proof-breakdown-2026-11-20.md):
  MacBook Neo delivery stage timings, whole-app Proof memory, Sony GPU
  admission, and reuse opportunities for Fine Grain and Clean Grain.
- [`docs/technical/briefs/denoise-speed-memory-gpu-prep-2026-11-19.md`](briefs/denoise-speed-memory-gpu-prep-2026-11-19.md): Denoise
  speed round 1: bounded zoom and JPEG delivery, Fine-to-Clean Grain reuse,
  and a GPU estimate that missed the go threshold. Full-size Proof memory
  and the remaining delivery checks are open.
- [`docs/technical/briefs/tone-endpoints-design-2026-11-15.md`](briefs/tone-endpoints-design-2026-11-15.md): proposed
  five-control Tone block (Blacks/Whites endpoints, broad zones, fixed
  Highlight Compression cap) with open decisions T1-b to T1-f.
Completed 0.9.2 release sprint: [`docs/technical/archive/briefs/release-0-9-2-sprint-2026-11-11.md`](archive/briefs/release-0-9-2-sprint-2026-11-11.md)
(November 11: audit, cleanup, Grade control review, release check outcome in [`docs/known-limitations.md`](../known-limitations.md)).
Completed component-sheet pass (pending visual sign-off):
[`docs/technical/archive/briefs/codex-brief-component-sheet-pass-2026-11-10.md`](archive/briefs/codex-brief-component-sheet-pass-2026-11-10.md)
(November 10: approved tokens, depth, tabs, fields, lists, titles/dividers and
graph frames/marks; review in `codebase/output/review/component-pass/`).
Completed UI polish round 5 (pending visual sign-off):
[`docs/technical/archive/briefs/codex-brief-ui-polish-round-5-2026-11-06.md`](archive/briefs/codex-brief-ui-polish-round-5-2026-11-06.md)
(November 6: numbered workflow plate badges and neutral connectors).

## Finished briefs

- [`docs/technical/archive/briefs/shared-curves-2026-11-27.md`](archive/briefs/shared-curves-2026-11-27.md): shared HDR and SDR
  curve math, editing, Match and parity qualification.
- [`docs/technical/archive/briefs/export-approved-followups-2026-11-27.md`](archive/briefs/export-approved-followups-2026-11-27.md): approved
  delivery inactivity watchdog and TIFF follow-ups.
- [`docs/technical/archive/briefs/denoise-speck-rnd-prompt-2026-11-18.md`](archive/briefs/denoise-speck-rnd-prompt-2026-11-18.md): prompt for the
  next Denoise speck R&D proposal (whole-workflow stage map, what was tried,
  earlier research limitations, constraints); proposal only, no app changes.

## Testing and release

- [`docs/technical/test-catalogue.md`](test-catalogue.md): generated everyday test inventory and
  release driver catalogue with per-platform timings.

- [`codebase/tests/release/README.md`](../../codebase/tests/release/README.md): the focused release check (driver
  selection, resume, known failures).
- [`codebase/tests/performance/README.md`](../../codebase/tests/performance/README.md): preview performance harness.
- [`codebase/tests/fixtures/README.md`](../../codebase/tests/fixtures/README.md): automated test fixtures.
- [`docs/testing/Golden_Pipeline_Test_Strategy.md`](../testing/Golden_Pipeline_Test_Strategy.md): golden-image test
  strategy.
- [`docs/testing/Exporter_Capability_Table.md`](../testing/Exporter_Capability_Table.md): what each HDR exporter
  supports.
- [`docs/testing/HDR_Reference_White_203_Release_Qualification_2026-08-22.md`](../testing/HDR_Reference_White_203_Release_Qualification_2026-08-22.md),
  `Camera_Linear_RAW_Import_Bridge_Validation_2026-09-03.md`: dated
  qualification records.
- [`docs/known-limitations.md`](../known-limitations.md): what is validated, expected or planned,
  with recent check results.
- [`RELEASE_NOTES.md`](../../RELEASE_NOTES.md): notes for the current release.

## Design

- [`docs/design/HDR_Finisher_Design_Guidelines.md`](../design/HDR_Finisher_Design_Guidelines.md): UI design guidelines
  (living). Read it with the component sheet below.
- [`docs/design/component-sheet.html`](../design/component-sheet.html): the component sheet. Every
  component drawn from the tokens, with its HTML and CSS, in all three themes.
  Match it when building or fixing UI. Items marked Proposed need Steve's
  approval.
- [`docs/design/HDR_Finisher_Tooltip_Copy.md`](../design/HDR_Finisher_Tooltip_Copy.md): historical tooltip copy registry
  and interaction policy. Current source wording and editing passes are in
  [`docs/product/tooltips.md`](../product/tooltips.md); keep approved copy changes consistent here.
- [`docs/design/Unified_Media_Browser.md`](../design/Unified_Media_Browser.md): the add-folder and export-folder
  browser design.
- [`docs/design/Import_Pipeline_Architecture.md`](../design/Import_Pipeline_Architecture.md): September import pipeline
  design.
- [`docs/design/README.md`](../design/README.md): what the design folder holds.
- [`docs/design/Code_Audit_Stabilization_Sprint_PRD_2026-08-20.md`](../design/Code_Audit_Stabilization_Sprint_PRD_2026-08-20.md) and the
  five `Repo_Cleanup_*_2026-09-27.md` files: completed audit and cleanup
  records (history).

## User manual (what users read; keep in step with behaviour)

- [`docs/README.md`](../README.md): manual index.
- [`docs/getting-started/install-and-run.md`](../getting-started/install-and-run.md), `quick-start.md`.
- [`docs/concepts/hdr-basics.md`](../concepts/hdr-basics.md), `gain-maps-and-formats.md`,
  `color-pipeline.md` (the colour pipeline as implemented).
- [`docs/user-guide/`](../user-guide/): one page per area: `library.md`, `import.md`,
  `grade-hdr.md`, `grade-sdr.md`, `grading-controls-reference.md`,
  `typed-values-reference.md`, `local-adjustments.md`, `denoise.md`,
  `film-look.md`, `hdr-reference-white.md`, `viewer-and-analysis.md`,
  `proof.md`, `export.md`, `projects.md`,
  `application-settings-and-shortcuts.md`.
- [`docs/setup/windows.md`](../setup/windows.md), `macos.md`, `linux.md`, `monitors.md`:
  platform and display setup.
- [`docs/workflows/source-preparation.md`](../workflows/source-preparation.md): preparing sources in other apps.
- [`docs/troubleshooting.md`](../troubleshooting.md): symptom-first troubleshooting.
- [`docs/glossary.md`](../glossary.md): terms.
- [`docs/traceability.md`](../traceability.md): maps user-facing areas to code and docs.
- [`docs/contributing/documentation.md`](../contributing/documentation.md): how to write and maintain the
  manual.

## Code-side READMEs

- [`codebase/tools/README.md`](../../codebase/tools/README.md): index of historical prototypes and manual
  diagnostics, including the three distinct Library JPEG probes.

- [`codebase/tools/denoise_eval/README.md`](../../codebase/tools/denoise_eval/README.md): CPU-only Denoise quality harness,
  adapters, sensor calibration, fixed display transforms and metric definitions.
- [`codebase/tools/denoise_eval/speed_baseline.py`](../../codebase/tools/denoise_eval/speed_baseline.py): fixed Denoise crop and marked
  spot references for the minimum-Mac speed work. Generates the local review
  under `codebase/output/review/denoise-speed-baseline/`.
- `prototypes/high-iso-denoise/step*/NOTES.md`: December 7 offline high-ISO
  Clean Grain prototypes (steps 1–7, best stack),
  [Step 8 Bayer patches and wide colour](../../prototypes/high-iso-denoise/step8-bayer-patch/NOTES.md)
  and [Step 9 Bayer NLM control sweep](../../prototypes/high-iso-denoise/step9-nlm-sweep/NOTES.md).
  Review sheets are under
  `codebase/output/review/high-iso-denoise/`.

- [`codebase/bin/README.md`](../../codebase/bin/README.md) (bundled encoders) and [`codebase/bin/licenses/`](../../codebase/bin/licenses/).
- [`codebase/samples/README.md`](../../codebase/samples/README.md): generated HDR reference samples.
- [`codebase/tools/session-recorder/README.md`](../../codebase/tools/session-recorder/README.md): records app behaviour while
  in use.
- [`codebase/tools/gpu_raw_prototype/README.md`](../../codebase/tools/gpu_raw_prototype/README.md),
  `hsl-prototype/README.md`: finished prototypes (history).
- [`codebase/tools/avif-rendition-decode/README.md`](../../codebase/tools/avif-rendition-decode/README.md): AVIF gain-map decoder
  tool.
- [`codebase/backend/hdr_finisher/vendor/bordermuse/README.md`](../../codebase/backend/hdr_finisher/vendor/bordermuse/README.md) and
  [`codebase/frontend/assets/icons/tabler/README.md`](../../codebase/frontend/assets/icons/tabler/README.md): vendored code and
  icons.
- [`packaging/flatpak/README.md`](../../packaging/flatpak/README.md): Flatpak build.
- [`README.md`](../../README.md), [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md): repository front page and
  licences.

## More archived UI and Library briefs

- [`docs/technical/archive/briefs/codex-brief-ui-polish-round-6-2026-11-06.md`](archive/briefs/codex-brief-ui-polish-round-6-2026-11-06.md): UI polish round 6 (vertical menu, view sliders, minimum width and Library sidebar).

- [`docs/technical/archive/briefs/codex-brief-ui-polish-round-6b-toolbar-fit-2026-11-06.md`](archive/briefs/codex-brief-ui-polish-round-6b-toolbar-fit-2026-11-06.md): UI polish round 6b (toolbars compact by available space, distinct Tabler icons with tooltips, 1100 px minimum).

Completed UI polish rounds 6 and 6b (pending visual sign-off): vertical menu, neutral view sliders, Library sidebar and toolbar fit by available space; review crops in `codebase/output/review/ui-polish/round-6/`.

Completed Retouch gizmo (pending visual sign-off): [`docs/technical/archive/briefs/codex-brief-retouch-gizmo-and-tool-shortcuts-2026-11-08.md`](archive/briefs/codex-brief-retouch-gizmo-and-tool-shortcuts-2026-11-08.md) (November 8: two-click Heal/Clone, labelled circles, moving repairs, Retouch keys, Play/Pause removed, status bar tool key hints; review crops in `codebase/output/review/retouch-gizmo/`).

Completed RAW overlays (pending visual sign-off): [`docs/technical/archive/briefs/codex-brief-library-overlays-undeveloped-raw-2026-11-07.md`](archive/briefs/codex-brief-library-overlays-undeveloped-raw-2026-11-07.md) (November 7: Focus and Exposure on undeveloped RAW camera previews, placed by registration; review page in `codebase/output/review/library-raw-overlays/`).
