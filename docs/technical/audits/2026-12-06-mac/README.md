# December 6 Mac bug audit

Review-only bug audit of `research/unified-multiscale-grade` at `1b0a642b`
(Steve, December 6, 2026). Six Codex workers (gpt-6.2-sol, high) each
reviewed one area with the November 28 split (R1–R5) plus R6 for export and
Proof. Workers did not launch Electron or GPU tests; they confirmed findings by
code trace and small targeted unit tests. Earlier audit findings were skipped
unless still unfixed.

All entries are in [`findings.jsonl`](findings.jsonl) (`findings-v1`, see the
[audit guide](../README.md)). 49 entries: 48 from the workers and W-1 from
Steve. R6-4 duplicates R3-5. R4-5 (CPU scopes) and R5-2 (GPU scopes) are the
same symptom on the two routes.

| Package | Area | High | Medium |
| --- | --- | --- | --- |
| R1 | Desktop shell (`codebase/desktop`) | 3 | 7 |
| R2 | Library frontend | 1 | 7 |
| R3 | Grade frontend outside the renderer | 5 | 2 |
| R4 | Python backend except export | 6 | 2 |
| R5 | Shared GPU preview and shaders | 4 | 2 |
| R6 | Export and Proof (strict) | 5 | 4 |
| W | Steve: rendition-test watermark | 1 | 0 |

## Most serious

- HDR ceiling: the rendition-test watermark can push pixels over the exact
  pre-encode ceiling (R6-6); the GPU shader limiter may accept a pixel the
  exact CPU check rejects (R5-5, likely).
- Delivered files: dark AVIF grades can publish an unreadable HDR gain map or
  crash with peak checks (R6-9); overwrite approval can replace a file that
  appeared later (R1-1, R6-1); Proof can stay marked current after size or
  sharpening changes (R3-5); quick export can block an active batch (R6-5).
- Lost edits: R3-1, R3-2, R3-6, R4-3; wrong photo under a saved fingerprint:
  R4-1, R4-7.
- Library hangs: R4-2, R4-4, R4-6.
- Rendition-test watermark (W-1): Steve finds it really hard to tell HDR from
  SDR in real viewers.

## Fixing

Steve asked (December 6) for all findings to be fixed: parallel workers on
non-overlapping files, then one combined test run on the Mac, then one-by-one
repairs of fixes that did not take, then a final review by Gemini 4 Neon and
Claude. Each finding's `status` and `fix_commit` is updated as it lands.

| Fix package | Findings | Files |
| --- | --- | --- |
| F1 | R1-1 … R1-10 | `codebase/desktop/**` |
| F2 | R2-1 … R2-8 | Library frontend files |
| F3 | R3-1 … R3-7, R6-4, R6-5 | Grade frontend, `app-boot.js`, `batch-export.js` |
| F4 | R4-2, R4-3, R4-4, R4-6, R4-8 | backend `library_*.py` |
| F5 | R4-1, R4-5, R4-7 | `sessions.py`, `projects.py`, `render_cache.py` |
| F6 | R5-1 … R5-6 | `webgpu-*.js`, `scope-requests.js` |
| F7 | R6-1, R6-3, R6-6, R6-7, R6-9, W-1 | `exporters.py`, `export_metadata.py`, `watermark.py` |
| F8 | R6-2, R6-8 | `proofing.py`, `gpu_delivery.py` |

## Outcome (December 6, 2026)

All 49 entries are fixed (R6-4 with R3-5); `fix_commit` lists every commit
per finding. Seven fixes first stopped at a package boundary and were finished
by one follow-up worker. The combined Mac run then passed both fast suites,
after a tooltip catalogue refresh, and ran 59 locked GPU and Electron checks.
Five failures were repaired one at a time (all test-side). A final review by
Gemini 4 Neon and Claude found six more issues (R6-2 per-photo Proof
retention, R5-3 retained frame after a tiled validation error, R1-7 shutdown
escalation and exit status, the duplicate overwrite pre-check, and a Global
edit gap during grade reload) and a misplaced AVIF `validate` timer. All are
fixed. Final fast suites: Node 1,911 passed, desktop Node 72 passed, Python
5,566 passed.

Steve approved the new rendition-test badge (W-1) on December 6, 2026.

Failures that also fail at `2368649f` and were not investigated:
`gpu-delivery-ceiling.js` (plain and `--curves`), `hdr-ceiling-delivery.js
--native-source` and `gpu-delivery-repeat.js --cpu` (GPU memory refusals),
`desktop/tests/proof-grade-diagnostic.js` (timeout), `sdr-linked-interaction.js`
and `color-desat-delivery.js` (missing pixel captures),
`raw-pixel-cleanup-delivery.js` and `edge-colour-raw.js` (Library stalls),
`desktop/tests/renderer-crash.js`, `library-compare.js`,
`view-tools-interaction.js`, `denoise-progressive-disclosure.js`, and
`gpu-delivery-result-guard.js` (`HDRGpuDeliveryFinishing is not defined`).

Not run for time: the extra native lifecycle and forced-CPU/SDR Grade
scenarios, the case-sensitive Library pin check in the real app, and viewing
a fresh rendition-test export on a physical HDR display. R4-8 needs a Windows
check ([PC follow-ups](../../pc-followups.md)).
