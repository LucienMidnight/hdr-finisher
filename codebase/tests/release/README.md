# Release checks

From `codebase`, inspect the plan first. Only run an approved release check.
Use the shared GPU lock for execution. On macOS and Linux replace the
Windows Python path below with `.venv/bin/python`.

```powershell
npm run test:release -- --release --plan
.venv/Scripts/python.exe tools/gpu-run-lock.py --label focused-release --minutes 75 -- npm run test:release -- --release
```

A release selects core plus regression drivers for areas changed since the
latest reachable `v*` tag. It compares that tag with committed HEAD, reports
unmapped files and conservatively includes every feature area for unmapped
application code. Source rules live in `drivers.json`; overlapping rules add
coverage. Shared render/shader/backend code intentionally selects all areas.
Documentation and test tooling do not select application feature areas.

The fast Node and virtual-environment Python suites remain separate and must
still run as specified in AGENTS.md. This command runs the slow drivers only.
No push, tag, packaging or installer command is performed.

## Photo inputs

Setup and `python tools/check-test-photos.py` verify the shared curated
`<photosRoot>/HDR Test Images` corpus against `tests/test-photos.manifest.json`.
Use the machine's venv Python. Paths are resolved by `tests/helpers/photos-root.cjs`.
Protected projects retain their hashes; the curated DSC00950 project still names
its old Play_Raw source internally and must not be edited by a test.
Review drivers explicitly relink the disposable session to the curated
DSC00950.ARW; the backend verifies its saved source hash.
PC-only personal-folder/giant-file drivers print a plain skip on Mac.
The frozen v1 Library fixture remains the default until the Library speed
comparison finishes; v2 is available explicitly. See `docs/technical/test-photos.md`.

## Other selections

```powershell
npm run test:release -- --area library --plan
npm run test:release -- --tier core --plan
npm run test:release -- --tier full --plan
npm run test:release -- --full --plan
npm run test:release -- --driver tests/startup-state.js --plan
```

Remove `--plan` to run. `--full` includes core, area and full checks; diagnostic
entries are excluded even from a full sweep. A diagnostic must be requested
individually with `--driver`. Diagnostic entries with manual prerequisites
print those requirements and refuse to pretend they ran. A named area selects
its core and area checks; request full separately for broad coverage. A helper
selection runs its listed parent, and is never counted as a standalone pass.

`--plan` launches nothing and writes nothing. It prints actual command arguments,
follow-up invocations and timings from history. Missing history is explicit;
there is no guessed allowance. Estimates reserve one retry for drivers whose
latest timed result failed. A restricted single-case historical invocation is
not used to estimate an entire matrix. Historical timings can predate driver
changes; they are estimates, never proof that today's code passed.

The plan flags default invocations outside their listed platforms. They
remain selected. A driver exiting zero with a whole-driver `Skipped: PC-only`
line is reported as skipped in both summaries. A skip alone returns zero and
supplies no passing check or successful timing. A skipped retry retains the
original failure. Platform requirements still apply. The Windows-only
JPEG XL colour oracle can fail on the Mac and is never assumed to have
skipped. Run Library Live Picture with `--cn-only` separately for its portable
synthetic check.

## Safety, interruption and results

Commit tracked-file changes before a real run. Untracked briefs are allowed.
Each run records HEAD and SHA-256 hashes for the same three protected projects
used by the 0.9.0 sweep. Hashes are checked on resume, after every driver and at
the end; a mismatch stops work without restoring or writing the projects. A
revision change also stops the run. Drivers run sequentially at the machine
window size (1408 × 794 on the Neo and 2560 × 1440 on the PC). Wrap both
commands above with the shared GPU lock in AGENTS.md. The internal runner
lock only serialises runner selections. The shared Electron launcher supports standalone
main entry points and the desktop Playwright browser branch without adapters.
Native drivers keep their existing separate launcher and disposable profiles.

Press Ctrl+C to interrupt; rerun the same selection at the same HEAD to resume.
Completed drivers are retained, including final failed results. An interrupted
attempt is logged and retried on resume, rather than marked failed. A stale
lock is reclaimed only when its runner and recorded child have both exited;
otherwise the runner reports the owned PID and waits for that run to end.
Use `--fresh` to deliberately start a new run instead of returning existing
results. An optional `--stop-after 1` stops cleanly after one driver to verify
resume. `--limit-minutes 15` imposes a stricter cap; it cannot enlarge policy
limits. Use the same reduced cap when resuming a capped validation.

Estimates above 30 minutes stop non-release selections before launch; release
checks stop above 75 minutes. Actual elapsed test time, including resumed work,
is capped at 30 or 75 minutes respectively. Full sweeps have no automatic time
cap and run only when Steve explicitly asks. The elapsed cap stops an owned
process tree even if its driver stalls. The 45-minute release and 15-minute core
times are targets, not permission to remove checks or relax guarantees.

`output/release-checks/<timestamp>-<key>/` contains a saved plan, state, one log
per attempt, fixture hashes and `summary.txt`/`summary.json`. Exit 0 means pass
(including clearly labeled flaky checks), 1 means a failure/safety stop, and
130 means interrupted or unfinished. Known failures still produce NOT READY.
`output/release-checks/history.jsonl` appends durations, results, revision and
log paths from every attempt, including interrupted attempts. Unfamiliar failures get exactly one retry. Flaky means the retry passed.
A committed exact-message known failure stops after its first reproduction;
an additional error in the combined log remains new and still gets a retry.

An affected check on the specific Windows PC may accept a numerical GPU safety
rejection only when the shared machine settings opt in with
"allowGpuSafetyFallback": "verified-cpu" and the recovered CPU result passes
the same checks. Missing or false settings and all non-Windows machines remain
strict. The driver's typed event, count, reason and CPU completion appear in
both summary formats. Such a note never overrides a nonzero driver exit or
waives a timeout, compile error, validation error or device loss.

The runner also reads the ignored 0.9.0 and 0.9.1 results when present, as timing
evidence only. A fresh checkout without that output honestly reports no history.
The inventory never contains hand-entered durations. Preserve output/history
if moving checkouts and wanting to preserve estimates.

## Explicitly approved longer release run

Only after Steve approves a longer release run, use
`npm run test:release -- --release --approved-release-minutes 150` (add
`--plan` first). The default stays 75 minutes. The explicit cap applies both
to the estimate and elapsed time including resumed work; `--limit-minutes`
can still reduce it. Resume with the same approved cap. No driver selection,
retry, fixture protection or numerical threshold changes.

November 2, 2026: Steve approved up to 150 minutes for the 93-driver main
release check. The option was checked with the isolated runner, including
default rejection, a stricter limit and resume without repeating a pass.

## Add a driver

Add one entry to `drivers.json` with its path, purpose, area(s), tier and launch.
Areas: export-proof, film, bloom, library, masks, detail, geometry, preview, ui.
Core runs every release; area runs when its feature changed; full runs only on
explicit full requests; diagnostic is never selected automatically. Choose the
less frequent tier when uncertain and explain it in the entry's note.

Launch methods are electron, native, packaged, node, python, powershell or
helper. `args` are passed unchanged; `{output}`, `{root}`, `{project}` and
`{electron}` are expanded by the runner without a shell. `env` supplies only
explicit per-driver inputs. `followupArgs` runs additional supported modes of
the same driver, keeping every failure and one combined attempt log. The Film
entry runs the complete parity matrix, then its character/presets/panel UI mode.
Helpers name parent entries in `via`. A required manual input is documented in
`requires`; the runner will not launch such an entry until its invocation is
made concrete. Never point a fixture builder's output at protected projects.

The fast inventory test scans immediate JS/CJS/MJS drivers and standalone
Python/PowerShell tools in tests/, tests/performance/ and desktop/tests/. Normal
*.test.js and test_*.py fast tests are outside the slow inventory, apart from
the two explicitly invoked core parameter/pass layout tests. Python conftest
and frontend-source support are fast-suite helpers, not standalone drivers.
Test tooling implementation lives under tests/release/ and is not a driver.
The test fails for an unlisted driver, missing listed file or duplicate entry.

## Page waits under Electron (October 18, 2026)

The app polls its sidecar for as long as it is open, so Playwright's
`networkidle` never arrives. `run-in-electron.js` serves every `networkidle`
wait in `goto`, `reload` and `waitForLoadState` as `load` plus the app's own
start-up signals (`body[data-ready="true"]` and the Library frame's
`window.HDRLibrary`). Drivers keep asking for `networkidle`; new drivers may
do the same or wait on those signals directly. A driver run outside the
runner, under plain Chromium, still waits for `networkidle` and times out.

### The app window closing mid-driver (diagnosed October 18, 2026)

Unresolved: Library drivers on a cold folder sometimes stop with "Target
page, context or browser has been closed" (seen in a retired thumbnail driver,
and as "Too large write data is pending" with a
400-photo folder). The cause is the hidden GPU delivery window. It uploads
each finished picture to the sidecar as one raw float buffer
(`gpu-delivery.js`, about 70 MB for a 1709x2560 saved-grade picture).
Chromium copies a buffer upload body, escaped as text, into the DevTools
request event Playwright listens to. One such event passed Playwright's
256 MB message limit ("Max payload size exceeded"). The Electron main process
then grew from about 110 MB to 1.3 GB in ten seconds as undeliverable
DevTools data queued up, and exited with code 1. No crash dump is written,
because Playwright launches Electron with `--disable-breakpad`. It is
intermittent because it needs a saved-grade picture delivery while a driver
is connected. The app outside tests has no DevTools client and is unaffected.

Sending the upload as a `Blob` keeps it out of DevTools events (checked: an
ArrayBuffer body was copied in full, a Blob body not at all, with the same
bytes received). Steve approved it on October 19; `gpu-delivery.js` now sends
a `Blob`. The saved-picture checks and proof-size-interaction.js then ran to
completion. The finished-thumbnail drivers were retired with live Library
drawing on October 20; library-live-grid.js now covers RAW cells and recovery.

To see why a window closed, the runner prints the main-process events
(window closed, quit, renderer or GPU process gone) when the page closes;
they are kept in `logs/runner-main-events.log` in the run's profile.
`HDR_FINISHER_RUNNER_HEARTBEAT=1` adds a 2-second memory line per process to
that log, and `DEBUG=pw:browser` prints Playwright's connection errors. Name
a custom `HDR_FINISHER_ELECTRON_TEST_USER_DATA` folder with `test-` in it,
or the sidecar uses the real Library cache in `%LOCALAPPDATA%`.

## Known failures

Add a `known-failures.json` entry only for an already documented unresolved
failure. Include its driver, exact stable error message(s), documentation source
and original log evidence. Before registration, all messages must occur in both recorded failed attempts.
Future exact reproductions do not spend a retry. Every error header must be
covered by the registered signatures, so Film's separate preset-await error
remains open even alongside its known numerical case.
Keep numeric error details exact when they identify the recorded failure; do
not match a broad word like `Timeout` or a driver name alone. Different output
from the same driver is new. The extreme Film HDR range remains documented in docs/known-limitations.md.
This file classifies results and never suppresses failures or changes guards.

## Conservative classifications to review

These remain diagnostic because their current purpose is broad measurement or
visual investigation rather than a defined automatic gate:

- tests/editing-peak-bounded.js: bounded-peak measurement probe.
- tests/local-stack-sizing.js: panel-size capture across local stacks.
- tests/css-app-shell-matrix.js: capture/compare shell matrix.
- tests/performance/editing-peak-clarity-reference.js: targeted historical peak investigation.
- tests/performance/many-local-layers.js: measured many-layer workload.

Retired-recipe candidates, retained without repair or deletion:

- tests/full-tier-brush-feather.js: still sets removed Bloom enable/amount.
- tests/performance/fit-filtering-ab.js: Bloom amount A/B recipe.
- tests/performance/roi-parity.js: spatial sweep sets removed Bloom amount.
- tests/performance/heavy-project-control-sweep.js: inventories removed Bloom controls.
- tests/performance/phase3-coverage-audit.js: coverage includes removed Bloom controls.

Real-project full-size Proof/export identity remains available in the full tier;
synthetic exact identity continues in the required fast Python suite. This
classification does not waive AGENTS.md's Still strict rule: if export/Proof
or pinned numerical contracts change, every check covering that change is
required, and its time estimate must be reviewed before starting.

## Tooling validation (October 16, 2026)

At revision `c9a696f`, the fast checks passed: 516 Node tests and 2,204 Python
tests, with three Python skips. All five plan selections were checked. One
core run was deliberately stopped after its first completed driver, then resumed
at the same revision: 12 passed, one new failure, none unfinished, 10.9 minutes
including the automatic retry. All three protected hashes stayed unchanged.
The preview/export comparison failed its peak verdict on both attempts; paired
pixels, tone and masks passed. No application or driver repair was attempted.

Evidence is in ignored `codebase/output/release-checks/2026-10-16T16-24-55-193Z-29cde84e1a59b2272a4f/`.
At that revision, the release plan compared with `v0.9.1`, selected only 13 core checks and
estimates 10.8 minutes entirely from history, including a retry allowance.
This is a plan, not a release certification. Release/full sweeps were not run.

## Smaller area release sets (October 17, 2026)

Core and Export/Proof are unchanged. The area tier now has 32 runnable drivers;
107 runnable drivers moved to full. Nine helper entries also moved to full;
no driver, launch arguments, source mapping or known-failure entry was removed.
Helpers still resolve to their parent when explicitly requested.

| Area | Kept runnable | Moved runnable to full | Kept drivers (tests/ unless desktop/) |
|---|---:|---:|---|
| film | 5 | 1 | `bloom-parity.js`, `film-stock-parity.js`, `grain-parity.js`, `performance/tier-film-consistency.js`, `tiled-film-parity.js` |
| bloom | 2 | 0 | `bloom-parity.js`, `performance/tier-film-consistency.js` |
| library | 6 | 25 | `library-picture-startup.js`, `library-background-activity.js`, `library-grade-saving.js`, `photo-library-stage-a.js`, `photo-library-stage-b.js`, `photo-library-stage-c.js` |
| masks | 6 | 17 | `brush-mask-interaction.js`, `local-adjustments-interaction.js`, `local-crop-anchor-interaction.js`, `luma-region-reference.js`, `mask-raster-reference.js`, `path-mask-interaction.js` |
| detail | 4 | 12 | `clarity-map-parity.js`, `denoise-adaptive-parity.js`, `denoise-zoomed-region.js`, `sharpen-blur-reference.js` |
| geometry | 3 | 5 | `geometry-transactions.js`, `local-crop-anchor-interaction.js`, `perspective-interaction.js` |
| preview | 6 | 33 | `desktop/tests/electron-smoke.js`, `bw-parity.js`, `device-loss-fallback.js`, `gpu-scope-parity.js`, `session-replacement-interaction.js`, `tiled-admission-scope-fallback.js` |
| ui | 4 | 13 | `desktop/tests/confirmation-focus.js`, `curve-editor-interaction.js`, `grading-value-entry.js`, `workflow-stage-overlays.js` |

Counts overlap where a driver protects two areas. Export/Proof has its existing
core checks and no area-tier driver; no export coverage was moved.

Selection rationale: Film keeps stock/export parity and its UI follow-up,
separate grain/export parity, exact tiling and the standalone Bloom round trip.
Lens keeps the real-photo 4K/Full contribution guard that exposed the unresolved
hard-edge echo. Its exhaustive 128/256-case export and tiling matrices stay in
full: much broader and slower than the small release set. Masks keep brush and
path editing, all-tool local interaction, raster/CPU reference coverage and
regional luma. Detail keeps adaptive denoise/CPU parity, zoomed denoise,
Clarity/Softness/Microcontrast export parity and the Sharpen impulse reference
that caught the 0.9.1 defect. Geometry keeps stale-response transactions,
perspective pixels and crop/local anchoring. Preview keeps the B&W and scope
parity regressions, device loss, session retirement, low-memory tiled fallback
and native desktop smoke. UI keeps the native focus regression, numeric entry,
curve editing and workflow visibility. Library keeps cold browsing/Grade gates,
marks saved to disk, filtering/native zoom, grade save/conflict/recovery,
GPU setup overlapping visible picture preparation and background pause/cancel behavior.

Overlapping size variants, narrower UI checks, broad matrices, timing probes,
A/B comparisons, endurance and benchmark workloads belong in full. Files under
performance/ are retained in area only when their outcome is a correctness
guard, rather than a performance measurement.

Native desktop smoke is retained alongside the required GitHub
packaged smoke because it also checks development-time window behavior.

Latest history-based plan, including the cold-folder follow-up below: an
all-area release selects 45 runnable drivers and estimates 52.0 minutes,
including 15.2 minutes reserved for retries. A Library change selects 19
(core plus Library), 13.0 minutes total; masks selects 19, 9.5 minutes total. Core alone is
8.1 minutes. These are estimates, not a release certification. The all-area
plan is the union of core and every area's checks; the current tag-based plan
can be smaller when only some areas changed.

Every selected driver now has real timing history. Stock parity (including
its UI follow-up), grade saving and picture startup were measured through the
runner at acf1e93; the other estimates reuse 0.9.0/0.9.1 and runner history.
The two Library drivers passed. Film reproduced the exact known extreme-HDR
failure on both attempts; all UI follow-ups passed. The runner classified it
KNOWN / NOT READY, not a waived pass. No full or release sweep ran.
All timing work, including the discarded navigation candidate, took
23.3 minutes of slow tests, within the brief's 45-minute cap. No selected
driver remains unmeasured; all three protected hashes stayed unchanged.
Fast checks: 516 Node and 2,205 Python passed, three Python skips.
Existing guards and tolerances stay unchanged.

The navigation candidate was measured, then moved to full: its read-ahead
assertions pass but its later filter step waits for the removed #filter-grade
control. No application or driver repair was attempted. The focused
library-picture-startup driver covers visible-picture preparation instead.

## Final release step: GitHub trial build, before tagging

After the focused release checks pass, ask Steve before pushing the branch.
Then run the trial build on that branch:

```powershell
git push origin <branch>
gh workflow run desktop-release.yml --ref <branch>
```

Inspect that specific workflow run and tag only when Windows, macOS, Linux and
Flatpak all pass. This is the only macOS and Linux test run. It also runs the
packaged-app smoke test (desktop/tests/electron-smoke.js), which caught a real
Library focus bug in 0.9.1. The local runner cannot perform this step; it is a
manual release requirement, not an automated action in test:release.

## Library cold-folder request diagnosis (October 17, 2026)

The old Stage A count included cancelled fetches until Playwright delivered
requestfailed. A cold-folder trace at 24ce5e1 reproduced a page/protocol peak
of eight: four fetches were aborted, four replacements began, then the four
old protocol cancellation notifications arrived about one millisecond later.
Renderer fetch/body lifetimes peaked at four. The automatic retry happened
to pass the old count, confirming that notification order affected the verdict.
Both attempts used the real folder read-only and preserved the protected hashes.
Trace: codebase/output/library-stage-a/cold-request-trace-1792204179995.json.

Stage A now observes fetch/body lifetimes within the Library frame and the
cold folder, retiring cancelled work immediately and completed work after JSON
body consumption. It restores fetch afterwards. The observer's regression
checks detect five live requests, retain bodies after headers, exclude other
folders, and reproduce four cancellations followed by four replacements with
late failures without double-counting. The limit stays four; the first-picture
assertion stays in place. No application queue, display or ordering changed.

Final Stage A validation at 2b32900 passed on its automatic retry: maximum
four live picture requests, with the first picture drawn before the remaining
visible pictures finished. The first attempt timed out at the earlier grid-cell
lookup, before the changed measurement was installed; it was left unchanged.
The runner therefore reports PASS WITH FLAKY CHECKS (4.9 minutes), not a clean
first-attempt pass. Diagnosis plus final validation took 8.6 minutes of slow
tests, under the additional 30-minute cap. All protected hashes stayed unchanged.
No shared queue code changed, so no additional Library driver was needed.
Run: codebase/output/release-checks/2026-10-17T02-33-19-058Z-57fa337ef9f32ffe9620/.

Final fast checks: 519 Node tests passed; 2,205 Python tests passed with three
skips (436 seconds). The added observer tests are behavioral; the application
limit and all existing pixel, timing and parity tolerances remain unchanged.

## Unfinished work at a later revision (October 28, 2026)

Use `npm run test:release -- --full --unfinished-from output/release-checks/<old-run> --also-driver tests/retouch-library-gpu.js --plan`.
The old state supplies driver names only: unfinished entries plus explicit
`--also-driver` additions. No old pass or failed attempt is certified at the
new HEAD. The old revision must be an ancestor, all protected hashes must still
match, and all selected drivers must remain runnable. Remove `--plan` only
after Steve approves the printed selection and estimate. `--full` explicitly
allows a long continuation; it does not add other full-tier drivers to this
selection. The saved old evidence stays unchanged. The new run still requires
a clean committed checkout and stops if HEAD or protected projects change.

October 28 registrations reproduce the October 24 control-panel hidden preset
input, export-browser hidden JPEG selector, and four undefined import helper
failures; exact messages and both logs are in known-failures.json. Film's
Neutral maximum paper gain retains its full numeric signature. Desktop smoke
(header now 101 px) and Film's `hdr clean-cinema replacement film_stock`
preset-await finding remain open, and the combined Film result is new.

## Hang and shutdown protection (November 7, 2026)

Each attempt has one deadline shared by its primary invocation and all
follow-ups. With a measured median in `timings.json` for the current platform,
it is max(30 seconds, 1.7 times that median); above 20 minutes typical duration,
the multiplier is 1.25. Thus 18 seconds gets 30.6 seconds, and 25 minutes gets
31.25 minutes (still subject to the overall selection cap). Constants live in
`DEADLINE_POLICY` in `runner.cjs`. Current timings cover complete drivers, so
follow-ups share the whole-driver budget; they have no separate timing baseline.
The derived policy is frozen before attempts: the single retry uses the same
cutoff, never a timeout-inflated duration. Only successful complete attempts
update portable medians. Setup errors and failed assertions still appear with
their measured duration in local history, but cannot shorten the next deadline.

Unmeasured platforms/drivers retain the previous rule: max(5 minutes, 3 times
the latest successful complete local attempt), or 15 minutes without usable
history. Interrupted, timed-out, partial, errored and sub-second records cannot
calibrate that fallback. Selection caps, protected hashes and shutdown checks
remain unchanged. A verified timeout allows the run to continue to later drivers;
unverifiable cleanup still stops it. Exhausted timeout retries are a distinct
`timeout` failure, never a known assertion failure. Text/JSON summaries retain
the timeout deadline and measured typical time, also if a retry passes as flaky.

Each shared log labels the primary invocation and numbered follow-ups.
Before retrying after a timeout the runner kills the child tree and verifies
exit. A failed kill or unverified close stops the run and preserves its lock
for inspection; do not resume until the old processes are gone. Exit
3221225794 (`STATUS_DLL_INIT_FAILED`, including its signed representation)
stops immediately: restore the parent console/session before resuming, rather
than attempting every remaining driver. Exit 86 now means only that a launch
timed out without a process handle; it also stops the release run.

### Shutdown never replaces the driver's result (November 8, 2026)

The launchers' shutdown check no longer throws or changes the exit code. At
exit they print `[runner] driver result: passed|failed (exit code N)` first;
any shutdown problem follows as a separate `SHUTDOWN WARNING (separate from the
driver result)` line. Each launcher also prints
`[runner] electron-main {"pid":â€¦,"created":â€¦}`. After every attempt the runner
re-checks those trees itself (`tests/release/process-tree.cjs`), kills
anything left, and waits up to 60 s. It stops the run (lock kept, as before)
only if an Electron process, including its GPU process, is still alive. A
leftover non-Electron helper is a logged warning. The driver's own
classification is recorded before that stop.

Why verification used to fail on Windows: the tree was found by parent ID
alone. Windows never updates a process's parent ID, and IDs are reused, so
an older unrelated process whose dead parent had Electron's ID was swept in.
It was never killed and looked like a survivor. Teardown also had only 5 s. The tree now
admits a child only if it started after its parent, and a survivor counts only
if its ID and start time still match. The Electron main process is killed
first so it cannot replace its GPU process. Exit waits are 20 s in the
launchers and 60 s in the runner.

### Disposable profiles

The app gives a profile its own Library cache only when the profile path
contains `test-` (`backend/hdr_finisher/library_cache.py`); otherwise it
writes into the owner's real cache. `run-in-electron.js`,
`run-native-electron.js` and `tools/quick-library-check.cjs` refuse to launch
with a profile that lacks `test-`, sits inside the real profile, or stores a
Library cache location outside a test folder (`tests/test-profile.cjs`).
Python drivers that import the backend directly must set
`HDR_FINISHER_APP_DATA_DIR` to a `test-` folder.

Both Electron launchers print launch, window-ready, driver-start and driver-end
markers. Startup (launch through readiness/setup) is bounded to three minutes;
shutdown has bounded tree-kill and exit verification. The native launcher gives
graceful close five seconds before forcing shutdown. The retouch cancellation
handshake and evaluate waits also fail with a named bounded error. Unit tests
exercise timeout calibration, sleeping/exiting fake processes, follow-up logs
and shutdown failure without launching Electron or using the GPU.

## Agent briefs and durable timing estimates (schema 2)

Read each driver's `brief`, `requirements`, `platforms`, `expectedMinutes.win/mac`
and `deadlinePolicy` in `drivers.json` before selecting it. `deadlineMinutes` is
15 (the default attempt deadline), not a fixed override; helpers use their parent.
Measured current-platform medians use the tiered cutoff above. The local-history
rule and 15-minute default apply only without a measured median. The runner still accepts schema-1
manifests; the catalogue test requires the committed schema-2 briefs.

`timings.json` survives output cleanups. After checking tracked inputs at the end of a selection, the runner imports
complete local history records, updates the current platform only, and regenerates
`docs/technical/test-catalogue.md`. Commit those generated changes before another
real run. `--plan` stays read-only. The summary retains up to 31 recent sample
seconds per driver/platform; `sampleCount` and median describe that bounded window.
Last revision/date and source identify the evidence. Interrupted, timed-out,
partial and launch-failed attempts are excluded. Completed assertion failures are
useful duration samples, not passes. Approximate report imports are labelled.

When local history is absent the runner uses the committed same-platform median;
local records take precedence. Same-platform measured medians calibrate attempt deadlines as described above;
summary timings never certify results. Estimates conservatively reserve a retry when a saved failed
sample has no surviving log to match an exact known signature. Unknown durations
stay null; do not copy PC times to the 8 GB Mac or use individual action latencies
as whole-test durations. Manifest expected minutes are a reviewed baseline;
the catalogue prefers the newer timing summary.

Regenerate with `node codebase/tools/test-catalogue.cjs` from the repository root.
The catalogue includes `codebase/tests/inventory.json` when present, groups slow
drivers by area/tier and gives core, per-area and all-area focused subtotals with
unknown counts. It is not a promise of a complete estimate when samples are missing.
Keep briefs and fixture/platform prerequisites current whenever editing a driver.
Validate using `node --test codebase/tests/test-catalogue.test.js
codebase/tests/release-runner.test.js` (one command, both paths).

## Electron startup and cleanup

Use the GPU lock and the standard `run-in-electron.js` / `run-native-electron.js`
launchers. Plain launch tools must set `HDR_FINISHER_TEST_MODE=1`, provide a
disposable profile, capture the OS child before awaiting DevTools, and verify
that the owned tree exits after graceful quit or forced cleanup. Unexpected
native dialogs fail without displaying; preserve failure logs. Sidecar/debug
ports are OS-selected. Repeat startup checks with
`node tools/check-startup-lifecycle.cjs` under the GPU lock.
