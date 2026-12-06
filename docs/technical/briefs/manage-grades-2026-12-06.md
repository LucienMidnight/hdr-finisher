# Manage Grades implementation brief

Steve approved December 6, 2026. The [approved mock-up](manage-grades-mockup-2026-12-06.html) is the visual reference. Real app components and design tokens take precedence over its literal styles.

## Goal

A photo's grade can change outside this Library, for example when the user imports or syncs .hdrfinisher grade files from another computer or another writer saves. Today this surfaces only per photo inside Grade ("Grade changed elsewhere": Keep both / Use the file's grade / Keep my grade, `codebase/frontend/grade-saving.js`) and in Library Activity (`health.conflicts`). Steve wants it manageable from the Library, including for a massive library.

## Outcomes

1. **Badge.** Every Library photo whose on-disk grade differs from the grade this Library knows (an imported/external grade waiting) shows the existing yellow "Grade needs attention" style badge (reuse `.library-colour-note` / `--attention` styling) in grid and Single view. Detection must not read the photo drive just to redisplay (Steve's slow NAS/DAS rule). Use what the Library already learns when it scans/checks folders and settings files, and describe how it is detected.
2. **Right-click → "Manage Grades…".** In the photo context menu for any selection (one or many photos, including select-all over tens of thousands). Disabled only when no selected photo has an imported grade waiting.
3. **Manage Grades window.** Show "N photos selected" (N = selection count), "M have an imported grade waiting", and "K skipped: nothing to apply". Photos without a waiting grade are automatically skipped and never changed. Four radio choices:
   - Keep the grades on this computer (ignore the imported grades; the badge clears).
   - Use the imported grades (replace this computer's grade).
   - Use whichever is newer (per photo, by grade save time; show how many go each way).
   - Keep both (imported grade comes in as a virtual copy beside the photo; reuse the existing Keep both mechanism).

   A checkbox, on by default, keeps the grade not chosen as the previous grade so it can be restored (reuse the existing retained-unchosen-grade mechanism). Show an expandable list of affected photos with both dates. Footer: "Applies to M of N", Cancel, "Apply to M photos". Nothing is written until Apply. Apply is undoable if the Library already has an undo path for grade writes; otherwise report that instead of inventing one.
4. **Single photo.** Clicking a badge (grid or Single view caption) opens the same window for that photo ("1 photo selected").
5. **Grade.** Opening a photo with a waiting imported grade in Grade, or Close with unsaved changes and a known conflict, keeps today's "Grade changed elsewhere" flow (fixed in commits c6f81419, 0b82f316, fe14c08c). Its choices must use the same backend operations as the window so results are identical.
6. **Scale and safety.** Applying to thousands of photos runs as background Library work with progress in Activity. It is resumable/safe if interrupted, never overwrites a grade file that changed again after the window opened (re-check each photo at apply time and skip and report it), and never touches photos with nothing to apply. Keep Grade responsive by respecting its foreground pause. Writes go through the existing Library grade writer.

## Tests

- Backend unit tests for each choice: resulting grade file contents, retained previous grade, virtual copy for Keep both, newer-wins per photo, skip of non-applicable photos, re-check at apply time (file changed again → skipped), and interruption safety.
- Fast frontend tests for selected / waiting / skipped counts and enabling the menu item. Test behaviour, not wording.
- One real-app Electron driver registered in `codebase/tests/release/drivers.json` with area, tier and launch method. Use disposable copies of a few test photos with seeded conflicting grade files. Check badge appearance, mixed selection counts in the context-menu flow, correct grade files on disk for each choice, and badges clearing. Run under the shared GPU lock.
- Run the fast suites (`node --test tests/*.test.js` and `.venv/Scripts/python.exe tools/test-python.py`) and refresh the test inventory and catalogue.

## Docs and handoff

Update `docs/product/modules/photo-library.md` with the requirement, December 6 decision and built state. Update the user manual section on grade conflicts and any tooltips via the tooltip catalogue tool. Archive this brief when done and keep the documentation map current.

If the existing code conflicts with this brief, or a requirement cannot be met cleanly (e.g. detection would require extra drive reads), stop and report the conflict with options rather than inventing a new pattern. Do not invent bulk undo if there is no existing grade-write undo path. Assemble any UI component not on the component sheet from existing components and list it for Steve's approval.

Implementation checkout: `ai-pc-dec5`, branch `research/unified-multiscale-grade`, HEAD 282a58fb or later. On exFAT use `git -c safe.directory=* ...`; for child tools set `GIT_CONFIG_COUNT=1`, `GIT_CONFIG_KEY_0=safe.directory` and `GIT_CONFIG_VALUE_0=*`. Use `codebase/.venv/Scripts/python.exe`. Real-app runs use `codebase/tools/gpu-run-lock.py` with `HDR_FINISHER_ELECTRON_WINDOW_SIZE=2560x1440`. Leave AVIF experiment outputs and all other output folders not created for this work untouched. Never write to D:\Photos or save over Steve's read-only test projects. Do not touch sibling `ai`, push or merge. Make small local commits, each ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

Report what was built, paths to dark-theme 2560×1440 screenshots of the mixed-selection window and grid badge, commits, test results, and anything for Steve to decide.

## Implementation preflight - open

The December 6 decision is recorded, but implementation stopped before code changes. The grade document and the Library's stored grade state have no grade-specific save timestamp. Folder checks do see the settings file's modification time, but the existing writer also changes it when saving a rating, tag or album, including for a file shared by multiple virtual copies. Sync software can also change that timestamp. Existing save dates cannot be reconstructed from the stored grades.

Recommended decision: record a per-grade save time on future saves through the existing writer. In Newer, compare only when both save dates are known and keep ties or undated conflicts unresolved for a manual choice. Show their count and display the missing date as unknown. Alternatively, ship the other three choices first and leave Newer out until there are reliable dates. Using file modification time as though it were grade save time risks selecting the wrong grade.

The existing settings-read pass already provides the grade data needed to compare the last known grade with the canonical file, so browsing need not add drive reads for a badge. Activity's extra-settings-file warning is distinct from a changed grade in the canonical file. Existing Library grade rewrites have a guarded Undo path. The writer fingerprints the current sidecar immediately before replacing it. That is a recheck, not an atomic compare-and-replace against a sync tool writing in the same instant.

No feature, driver or user-manual behavior change was made. Leave the brief active while the date policy is open.
