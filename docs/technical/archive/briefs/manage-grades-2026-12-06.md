# Manage Grades implementation brief

Steve approved December 6, 2026. The [approved mock-up](../../briefs/manage-grades-mockup-2026-12-06.html) is the visual reference. Real app components and design tokens take precedence over its literal styles.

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

## December 6 decisions

- Steve chose to record the grade's own UTC ISO 8601 timestamp in `grade.saved_at` whenever the Library writer saves a changed grade. Non-grade writes never change it. Copies and imports keep the grade's date, and a later edit to one copy changes only that copy's date. No migration and no inference from the settings file's modification time. Newer only chooses when both dates are known and unequal. Report missing and tied dates and leave those photos for a manual choice.
- Use the existing Library writer lane and atomic sidecar replacement. Check the exact grade from the review against the current grade when applying and check the sidecar again immediately before the replacement. If it changed, do not write the reviewed choice and report the skip in Activity. Where a replacement occurs and retention is enabled, write the exact replaced grade in `grade_history.previous_grade` in the same replacement. Accepting the existing on-disk grade needs no replacement and keeps the previous local grade in Library history. No cross-writer coordination. A sync tool can still write between the last check and the atomic replacement, as with other grade writes.
- Use grade changes already observed by folder/settings checks. Badges and review read the Library index, and a first encounter with a saved grade establishes the baseline. Extra settings files are a separate Activity warning.

## Post-review hardening

- Review and Apply both use the most recent local grade, including a grade still queued to write. Accepting the import keeps that queued grade as Previous Grade even when ordinary retention is off. Unedited defaults have no authored save time.
- A Library batch skips a photo open in Grade rather than changing Grade's baseline behind the editor. Paste, Revert and deletion require resolution of the waiting import. A failed existing settings write, or three guarded attempts that cannot settle, skips only the affected photo. Undo and virtual copies remain available for completed photos.
- Grade queues Keep my grade and Keep both durably when the drive cannot accept the write. The writer rechecks the file grade before writing or adding the copy. Use the file's grade requires a fresh read and reports when it needs another try. Close does not silently dismiss a failed choice.
- Activity ends when the batch does and offers dismissal of skip notices. Badge polling uses the index for all waiting imports, including offscreen ones. Undo data does not hold unretained grade documents in memory between actions.

## Re-review hardening

- A held, unwritten grade remains a conflict until the user chooses or the disk actually contains the held grade. A return to the old baseline and an unconsented protected grade do not mark local work as saved.
- Grade saving on a virtual copy reports the original file's write status. Competing grade edits are compared per copy, including when copy metadata is queued separately. An incompatible change to the copy list or its metadata still leaves that list untouched.
- Grade-only writes do not own marks or albums. A queued conflict choice replaces the same edit's recovery draft in the durable transaction without removing a separate draft. A queued Keep both establishes the new copy's baseline before the next folder read.
- Rename and move take their index snapshot after merging the queued settings into the plan.

## Third review

- A removed virtual copy's unwritten grade goes to Library Activity, even when a folder check has already forgotten the copy. Restore the copy explicitly in Grade or Activity without changing the original or the other copies.
- Batch resolution retires its matching recovery draft on completion or after interrupted acknowledgement. A separate draft still offers recovery.
- Paste, Revert and Manage Grades Undo queue grade-only writes on the original's settings file without taking ownership of marks, albums or virtual-copy metadata. Marking just a copy no longer takes ownership of the original's marks or albums.
