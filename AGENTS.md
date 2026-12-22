# AGENTS.md

Applies to every agent and task in `ai`, (including briefs/PRDs).

## Who you are working for

Steve owns this project and is not a coder. Explain status and results plainly. Give him one decision at a time, with the trade-off and what could break.

## V1 stabilisation

After the Git and product-document checks, start v1 work at the
[current handoff](docs/technical/v1/status.md) and [release brief](docs/technical/briefs/v1-stabilization.md).
Confirm `stabilization/v1` and the actual revision before claiming work.
One coordinator owns integration, the issue register and test scheduling.
Keep independent reviews read-only unless assigned otherwise. Update the
register and regenerate the handoff at each checkpoint. See the
[thread prompts](docs/technical/v1/threads.md) for resuming work.

## Check Git before any local work

At session start and before code, tests, docs or log investigation, from the Git root, `git fetch`, then `git status` and `git rev-list --left-right --count HEAD...@{upstream}` (also against `origin/main`). Compare `codebase/desktop/package.json` with the newest GitHub `v*` tag. If behind, tell Steve the commit count and GitHub version in one line and ask before pulling. Name any local changes blocking the pull. Don't discard them or work on a stale checkout. [Steve's November 15, 2026 decision after PC 0.9.2 work missed Mac 0.9.3](docs/technical/agent-reference.md#why-the-git-check-dates-to-november-15-2026).

## How much to test

Scale checks to change size and risk ([October 6, 2026](docs/technical/agent-reference.md#why-testing-is-scaled)). This section overrides older PRDs, briefs and handoffs. A brief written after October 6, 2026 may require more only if it says why. Steve may always ask for more or less.

### Every change

From `codebase`, run `node --test tests/*.test.js` and `.venv/Scripts/python.exe tools/test-python.py` (macOS/Linux: `.venv/bin/python`). Iterate on targeted tests and run complete suites for grouped verification. For Python timing use `--durations=50`. Use pinned pytest-xdist and its automatic memory policy, not a higher explicit `-n N` or bare `-n auto`. The runner processes parallel-safe tests first and serial native process/deadline checks one at a time. Tests use disposable profiles, caches, exports, Proof scratch and locks. Native encoders and test photos stay read-only.

Run one or two directly relevant GPU checks per change group. If none covers the change, say so and skip broad substitutes. Use `tests/run-in-electron.js` or `tests/run-native-electron.js`, with `HDR_FINISHER_ELECTRON_WINDOW_SIZE` at 2560x1440 (PC) or 1408x794 (MacBook). Never overlap real-app/GPU runs. Always use `tools/gpu-run-lock.py`, including for quick Library and release. The release runner's lock doesn't cover standalone runs. The [90-second quick Library check](docs/technical/agent-reference.md#fast-and-real-app-test-commands) launches plain Electron without a wrapper launcher or DevTools. Add `--single` for ten Single steps.

Coordinator: check waiting tests and subagents every 5 minutes for work estimated at ≤30 minutes, every 10 minutes otherwise. Look for real progress (output, commits or CPU use) and investigate stalls then.

From `codebase` run `npm run check:maintenance` before handoff. Keep release
links tied to published builds. Preserve pending tooltip edits and explain
non-obvious constraints in code. Put assignment history in the brief.

Refresh test inventory with `codebase/tools/test-inventory.py`, its pytest plugin and Node reporter. The fast test rejects missing tests. `slow` means a measured case over five seconds. Only `serial` controls execution phases. GPU protocol simulations don't need a GPU.

### Release points only

Before pushing to or merging into `main`, or building an installer, run the **focused release check** (Steve, October 16, 2026). Aim for about an hour of slow tests, approved up to about 75 minutes. Beyond that use "Stop and ask". From `codebase`, run `npm run test:release -- --release` after inspecting the selection and estimate with `--plan`. It covers export/Proof, GPU areas changed since the last reachable `v*` tag, and quick core preview and shader checks.

Read the test catalogue and selected drivers' schema-2 briefs, requirements, platform notes and separate Windows/Mac estimates before running. Keep driver fields current. Unknown timing stays null. Add every new driver to `codebase/tests/release/drivers.json` with area, tier and launch method. The fast inventory check rejects missing entries. Commit runner-updated `codebase/tests/release/timings.json` and regenerate with `node codebase/tools/test-catalogue.cjs`. Timings survive output cleanups and never certify passes. The runner requires committed tracked files, runs one driver at a time and verifies three read-only project hashes. See the release README for selections, resume and exact-message known failures.

Run the full driver sweep, coverage audits, endurance run and broad timing sweeps only when Steve asks, using the [0.9.1 validation brief](docs/technical/archive/briefs/codex-brief-release-0-9-1-validation-2026-10-16.md) as template. Do not use them to confirm small changes, reconfirm results or chase a number with no visible effect. A backup push of work in progress (e.g. `photo-library`) needs only the fast checks and Steve's permission (October 11, 2026). An unpacked `npm run pack:dir` smoke build is not an installer and does not need the full sweep. An installer build still does (October 12, 2026).

**GitHub builds before tagging (Steve, November 13, 2026).** Local checks cover unpackaged Windows only. Early in a release, start `gh workflow run "Desktop release" --ref main` with no publishing. Fix findings and rerun until Windows, macOS, Linux and Flatpak builds and packaged smoke tests all pass on `main`. Only then push the publishing `v*` tag. Different branch/tag builds run independently. `faulthandler_timeout` in `pytest.ini` locates hangs.

### Still strict

Take full care, and run every check that covers the area, when a change
touches:

- export or Proof output (the files Steve delivers and checks),
- a pinned shader, tolerance, limit or budget.

Damage here is silent and expensive. Never save over the read-only test
projects.

### Speed where it is felt; the GPU where it pays

Steve's November 2, 2026 decision (master PRD, philosophy 3) replaces "GPU first, including export" of October 18. [Background and examples](docs/technical/agent-reference.md#speed-and-gpu-decision-background).

- Measure the whole wait from action to on-screen result and where it goes before proposing speed work. Report the expected gain on that wait. Choose the cheapest change that removes a large part of it. Propose a new GPU route only if the whole wait should be about 50% faster or more, or the CPU cannot do the job acceptably. Stop and report if the gain is small.
- Keep existing GPU routes for preview, Library development and drawing, export and Proof, with the CPU fallback. Speed up the CPU when cheaper. CPU and GPU output need perceptual agreement within tolerance, not pixel identity. Proof and export must also agree within tolerance.
- **One GPU try, then the CPU** (Steve, November 6, 2026). Allow a second GPU try only for an external temporary failure (preemption, memory held by other work, lost/restarting device, contention timeout). Invalid or out-of-range results, compile/validation errors, jobs too big for the card and missing GPU go straight to CPU. If fallback is too slow, speed up the CPU instead of adding retries. Master PRD philosophy 3 has the full lists.

### Old projects and old code

Until 1.0 the app has no outside users. Do not write or keep migrations, compatibility code or old methods for old projects or preferences. Feature removal may break old projects. Tell Steve which projects (including test projects) in one line and carry on.

### Responsiveness

Steve judges responsiveness by using the app. For unexplained out-of-tolerance timing, tell him in one line and ask him to try the app before spending a test run on it.

### What tests should check

Steve, October 16, 2026: test what code does, not how it's written. Check actual pixels, numbers, saved files, app behaviour or GPU preview versus CPU export. Avoid copied text, names, wording and structure pins. Pin only what must not drift, including tolerances, limits, budgets, shared CPU/GPU shader parameter layouts and Steve's exact-match guarantees. Replace old wording-only tests with result checks when practical, otherwise leave them.

### Work within tolerances

Agree a tolerance once, then work within it. If a measurable result has no tolerance (time, memory, size, preview/export or colour difference), propose one before measuring, with a one-line reason (e.g. "within 5% of the current timing, since run-to-run noise is about 2%"). Record it in the brief, plan or PRD and carry on.

- **Finished pixels** (Steve, October 18, 2026). Judge visible differences by a perceptual metric (e.g. ΔE 2000 SDR, ΔICtCp HDR). Require mean below just noticeable plus a high-percentile limit, no hard per-pixel maximum. Apply to CPU/GPU, Proof/export (GPU Proof with CPU fallback export is fine), and Library/export.
- **Steve, 2026-11-14: fixed film/lens drift guards.** Only the listed 60 lens cases (eight quick) and SDR Velvia physical chain use `codebase/tests/helpers/film-parity-limits.cjs`. Lens HDR-edit mean ≤ 0.161, p99.9 ≤ 1.155. Lens SDR mean ≤ 0.248, p99.9 ≤ 1.202. SDR Velvia mean ≤ 0.125, p99.9 ≤ 1.065. Both editing lanes are SDR presentations here: ΔE 2000. Caps are worst of three + 0.005 mean / + 0.020 p99.9, rounded up to 0.001, identical on both machines. Keep the original byte-mean gate for the 68 strict lens passes. Two-level byte p99.9 and structure/coverage stay strict everywhere. No other checks, HDR ΔE ITP or delivery ceiling relax. See Film Look PRD.
- **Exact HDR ceiling.** On every path, HDR never exceeds Highlight Compression target (e.g. 1000 nits) before encoding (zero allowance, Steve, November 16, 2026). After encoding allow only 1% encoder rounding (Steve, November 14, 2026).
- Inside tolerance is a pass (1% timing change on a 5% tolerance is normal noise). Don't stop, investigate, rerun or report it as a problem. Judge timing variation by tolerance, not a single prior run. Outside tolerance, find the cause and fix it, whether or not your change caused it (see "When a check fails").
- Pins for identity stay exact. CPU and GPU export are not pinned as identical.

### Changing tests

Change tests with intended behaviour. Ask Steve only to accept unrequested output changes (rendered or exported pixels, saved projects/presets or app behaviour, however small) or relax an agreed tolerance, limit, time or memory budget, CPU/GPU or export/Proof agreement.

- **Update** expected results for intended changes (e.g. processing order). State what and why in the commit.
- **Remove** tests for features Steve removed or replaced, including pre-1.0 compatibility. List removals in the commit and test the replacement.
- **Replace** source-wording tests with result checks when practical.
- **Tighten** when new work makes stricter tests cheap. No permission needed.
- **Loosen** only with Steve's agreement and a plain reason (e.g. "the new physical order makes the glow reach twice as far, so the tile must cover twice the distance"). Never loosen just to pass.

### When a check fails

- If your change caused it, fix the change, not the check. Change the check
  only for one of the reasons in "Changing tests".
- **Address every failure found** (Steve, December 5, 2026). Pre-existing or
  unrelated failures are not listed and ignored. Find the cause and fix it,
  or bring it to Steve when the fix would change output or behaviour, needs
  a fixture only he can provide, or relaxes a check. Never run code fixes
  while a timing or audit run is loading code from the same checkout.
- **GPU-to-CPU fallback** (Steve, December 5, 2026). On the Windows PC
  (RTX 4070 Ti, known intermittent bad VRAM), a GPU result rejected by a
  safety check that then completes correctly on the CPU is a pass with a
  recorded note, not a failure. The CPU result must still pass every check
  the GPU result would face. On the MacBook Neo, any GPU-to-CPU fallback is
  serious and must be fixed. Machines are strict unless their machine
  settings allow fallback. Crashes, timeouts, compile/validation errors and
  bad GPU output without a fallback stay failures everywhere.

### Stop and ask

Steve, December 15, 2026. During v1 stabilisation, continue short,
focused checks such as a two or three minute repeat without asking again,
even after earlier tests have used the allowance. Keep the shared lock,
quiet machine, evidence and all existing limits. Ask before longer runs
over the allowance and before unapproved changes to output or behaviour.

If validating a change is about to take more than roughly 30 minutes of slow
tests, stop before running it and tell Steve:

- what you want to run and why,
- a rough estimate of the total test time.

## Machines (Steve, November 13, 2026)

- **MacBook Neo first (Steve, December 13, 2026).** Use the 8 GB Neo for main development and minimum-hardware acceptance. Serialise real-app and GPU work across agents and worktrees with the shared lock below. A driver that already acquires it internally must not be double-locked. The lock does not exclude unrelated CPU, memory or disk load. Keep fast suites, builds, other profiling and heavy background work out of timing and memory measurements. Wait for a quiet machine without closing Steve's app. Record interference and exclude contaminated timings from comparisons. Keep correctness failures visible. See the [v1 scorecard](docs/technical/v1/scorecard.md).
- **Handover.** Ask Steve before pushing. Commit and push before he switches machines, pull on the other one and continue. Test tooling must run on both without per-machine edits. Every feature must work on the minimum MacBook Neo (master PRD Scope). A failure only there is real.
- **Setup/update.** Run `./codebase/tools/setup.sh` on macOS/Linux or `powershell -NoProfile -ExecutionPolicy Bypass -File .\codebase\tools\setup.ps1` on Windows from the Git root, including new worktrees and after pulls. Requires Git, Node/npm, Python 3.12 and POSIX native compiler tools. See `docs/technical/development.md`.
- **Shared settings.** Keep `hdr-finisher-machine.json` beside the main checkout, found via Git's common directory. `HDR_FINISHER_MACHINE_SETTINGS` overrides it. Share main-checkout test media through setup links, without moving or copying RAWs. Tell Steve which new photo to transfer. Mac read-only test projects also use `chmod a-w`. [Machine table](docs/technical/agent-reference.md#machine-details).
- **One GPU lock.** From `codebase`, run the venv Python with `tools/gpu-run-lock.py --label <who-what> -- <command...>`. It reads the machine window and shares locks outside the worktrees, including the parent `gpu-run.lock`. Use it for quick Library and release too. The old `gpu-lock.cjs` is absent. Never create an independent lock.
- **Timings.** Record the machine in every performance-table row. Compare before and after only on the same machine.
- **One test-photo folder** (Steve, November 14). Use the same curated `<photosRoot>/HDR Test Images` on both machines. Setup checks the approved 50-file set against `codebase/tests/test-photos.manifest.json` (name, byte size, SHA-256, missing/different/extra). Never use Desktop, Downloads, old partial copies or Play_Raw. Keep deterministic fixtures in Git, disposable derivatives under output. Until the `fix/library-8gb` speed comparison ends, do not rebuild `library-mixed-v1` or switch its quick-check defaults, and keep v2 opt-in.
- Personal folders, dropped giant files and Steve's four badminton drivers run only on PC. `jxl-source-colour.js` needs the Windows-only JPEG XL helper until Phase 2. The JPEG XL sample is present. See `docs/technical/test-photos.md` for exceptions and missing coverage.

### Waiting on the other machine

At session start, remind Steve of the incoming machine's [follow-ups](docs/technical/pc-followups.md). Remove each finished item in the same commit as the work. No guard waivers. Steve must approve PC Phase 6.

## Disk space and test output

Steve set these rules October 28, 2026 after [test output filled drive D](docs/technical/agent-reference.md#disk-usage-incident).

- **100 GB limit.** Run the venv Python with `tools/output_size.py` from `codebase` at the start and end of GPU, timing or review capture tasks. If above 100 GB (exit 1), tell Steve first in the report, with size, largest folders and what's safe to delete. Steve deletes his files himself.
- Delete disposable output you created when a run ends, including intermediate renders, decoded copies, timing scratch, profiles and system TEMP scratch. Keep only what a report or review references. Drivers must remove their temporary folders on pass or fail.
- Copy each real test photo once into `codebase/output/test-photos/` and reuse it. Never copy RAWs or large files per run or folder. Keep originals read-only.
- Use screenshots or downscaled crops for review, not full-size exports. Overwrite the same review folder on reruns. After Steve reviews a page its folder can be deleted. Say which review folders are no longer needed.

## Records

- One short note per commit: what changed, what was run, what failed and why.
- No before/after table of every measurement. Record a number only when it is
  the point of the change or it crossed a limit.
- Do not create an evidence document per batch. Update the module PRD or `docs/known-limitations.md` only for changes a future reader needs.

## Product documents (Steve, October 18, 2026)

- The master PRD owns scope, philosophy, module map and priorities. There is one PRD per module in `docs/product/modules/` for requirements, dated decisions, current state and open work.
- `docs/product/modules/memory-and-caches.md` owns RAM and VRAM ceilings, cache shares and disk allowances. Read it before touching caches or changing sizes. Steve decides size changes.
- Update the module PRD in the same commit that changes requirements, decisions or what is built. Mark work built only once code is committed. Keep unfinished work under Open work.
- No new sprint PRDs. Work goes in `docs/technical/briefs/`. When finished, record the outcome in the module PRD and archive the brief in `docs/technical/archive/briefs/`. Old PRDs and sprint plans in `docs/product/archive/` are history. Module PRDs win.
- When a change, test or log review yields a timing, update the action's row (range, date, commit, conditions) in `docs/technical/performance-table.md` in the same commit. Use it to pick speed work and spot regressions.

## Documentation map (Steve, October 30, 2026)

**Start here for any task:** `docs/product/PRD.md` (master PRD), then the
module PRD for the area you touch, then `docs/technical/code-map.md`.

See the [documentation map](docs/technical/doc-map.md) (paths from Git root). Update it whenever you add, move, rename or retire Markdown, in the same change. AGENTS.md has been tracked since November 13, 2026.

## Standing rules

- Denoise work starts with its module PRD. Record methods tried, problems and Steve's decisions there.
- Apply Steve's [tooltip edits](docs/product/tooltips.md) to source and regenerate via `codebase/tools/tooltip-catalogue.cjs`. Preserve unapplied edits and keep the historical tooltip registry consistent with approved copy.
- Follow the design guidelines and [component sheet](docs/design/component-sheet.html) together for UI. Proposed components need Steve's approval. Keep the user manual in step with behaviour.
- Update the [December 4 realtime Grade drag ledger](docs/technical/briefs/realtime-drag-ledger-2026-12-04.md) whenever anything is tried or measured toward 20–30 fps (estimated ms/module, tried ideas, outcomes, next steps).
- Read the [November 21 Denoise sprint brief](docs/technical/briefs/sprint-denoise-gpu-logging-2026-11-21.md) before any package. Steve reviews [fast Film Look](docs/technical/briefs/film-fast-look-2026-11-28.md) crops before merge.
- For repeatable code and Grade module audits, keep one folder per run (`<date>-mac`, `<date>-pc`). The [audit guide](docs/technical/audits/README.md) explains formats and reruns.

- **Design tokens always (Steve, November 10, 2026).** Use existing `codebase/frontend/visual-tokens.css` tokens for colours, font families, sizes, weights, line heights, letter spacing, corner radii, shadows and icon sizes on every page, including splash. Follow `docs/design/HDR_Finisher_Design_Guidelines.md`, not conflicting mockups or screenshots. Ask Steve about conflicts. Never type literal values or mix or adjust tokens to make colours. Before any new token or exception get Steve's explicit approval, explaining what it is, why no token fits and the proposed value.
- Commit locally in small, independently reversible commits. Ask before pushing. Do not rebuild installers unless asked.
- Keep each file's existing line endings. Some tests match `\n` literally. Compare committed content with `git cat-file blob`, not `git checkout`, which rewrites endings on this machine.
- If Windows cannot replace a loaded DLL (`WinError 5`), do not kill Steve's app. Rename it to `.previous`, put the new `.tmp` DLL at the original path, and remove `.previous` once unused. The open process retains its old mapping.
- System Python may use Windows cp1252. Read repo text with `encoding="utf-8"` and prefer the project venv.

### Electron test lifecycle (27 November 2026)
Always hold the GPU run lock. Launch through `tests/run-in-electron.js` or
`tests/run-native-electron.js`, which share `tests/owned-electron-launch.cjs`.
Register shared helpers with real parent drivers in the release manifest; never
run them standalone. Plain launch tools must set
`HDR_FINISHER_TEST_MODE=1`, use a disposable user-data profile, and capture OS
process ownership at spawn, before awaiting Playwright/DevTools. Backend and
debug ports are OS-selected. Quit gracefully, then force and verify only the
owned process tree on failure or timeout. Keep failed profiles/logs. Unexpected
native dialogs fail test mode without displaying; never dismiss them manually
or kill Steve's app. Use `tools/check-startup-lifecycle.cjs` under the same lock
for repeated launch/health/quit and missing-backend checks.
