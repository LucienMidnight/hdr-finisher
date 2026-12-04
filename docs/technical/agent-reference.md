# Agent rule reference

[AGENTS.md](../../AGENTS.md) holds the rules. This page keeps the historical context and lookup details out of the startup file. Paths are from the `ai` Git root.

## Why the Git check dates to November 15, 2026

Steve, November 15, 2026, after a day of PC work was built on 0.9.2 while
GitHub already held the 0.9.3 release from the Mac. Steve works on two
machines (see "Machines"), so the local checkout is often behind.

## Why testing is scaled

Adopted October 6, 2026, after a 19-line cleanup was validated with a full
160-driver sweep, three audits and a number-by-number ledger. That cost far
more time and credits than the change deserved. Scale the testing to the size
and risk of the change.

## Machine details

| | Windows PC | MacBook Neo |
| --- | --- | --- |
| Hardware | Steve's PC (dedicated GPU) | Apple A18 Pro, 8 GB unified memory, 6 cores |
| Repository | `D:/AI/AI Projects/HDR Finisher Tool/ai` | `~/HDR Finisher Tool/ai` |
| Python | `.venv/Scripts/python.exe` | `.venv/bin/python` (shared tooling resolves it; no shim) |
| GPU check window | 2560x1440 | 1408x794 points (2816x1588 pixels), the largest the built-in screen gives |
| Photos root | `D:/Photos` (originals) | `~/HDR Finisher Tool/Photos` (copies; `HDR_FINISHER_PHOTOS_ROOT` moves it, see `codebase/tests/helpers/photos-root.cjs`) |
| Native encoders | `codebase/bin/*.exe` (committed) | setup builds with `tools/build_native_macos.sh`; build scratch handles spaces automatically and validated encoders are reused |
| Read-only projects | as committed | also `chmod a-w` |

## Machine settings details

- **Machine settings outside every worktree:** `hdr-finisher-machine.json`
  beside the main checkout. Git's common directory finds it from agent
  worktrees too. `HDR_FINISHER_MACHINE_SETTINGS` can select another shared
  JSON file. It holds `windowSize`, `photosRoot`, `testFixturesRoot`,
  `sharedTestPhotos`, `sharedLocalTestMedia`, `lockFolder`, `nativeToolsRoot`.
  Defaults: Mac window 1408x794, other platforms 2560x1440; PC photos
  D:/Photos, POSIX Photos beside the JSON; fixtures beside it. Setup adopts
  existing main-checkout test-photo/media folders and links them into new
  worktrees without moving or duplicating RAWs. Missing media is reported.
  When a driver needs a new photo, name the file Steve must transfer.

## Test inventory schema

Everyday test groups and expanded case counts live in `codebase/tests/inventory.json` (schema version 1). Each entry records suite, area, purpose, expanded test count, Windows measured seconds, separate unmeasured Mac seconds (`null`), markers/requirements and platform skip conditions. Refresh with `codebase/tools/test-inventory.py` using its documented pytest measurement plugin and Node reporter; the fast inventory test rejects missing test files. `slow` means a measured case over five seconds; `serial` still exclusively controls the parallel/serial phases. Requirements describe optional real resources; GPU protocol simulations do not require a GPU.

## Release driver selection

Steve adopted focused testing on October 16, 2026 after the full sweep was estimated at nearly five hours.

From `codebase`, run `npm run test:release -- --release` (use `--plan`
first to inspect the selection and history estimate). The runner selects:

- the export and Proof checks (see "Still strict"),
- the GPU checks for every area changed since the last reachable `v*` tag,
- a few quick core preview and shader checks.

## GitHub release build history

**GitHub builds before tagging (Steve, November 13, 2026).** Local checks
run only on Windows and on the unpackaged app. The packaged app, macOS and
Linux are tested only by the GitHub "Desktop release" workflow. For 0.9.2
that workflow first ran on the tag and needed 14 rebuilds (about 30 minutes
each) to publish. Before any release:

## Disk usage incident

Steve, October 28, 2026, after test and measurement output filled drive D
(about 295 GB in `codebase/output` and `output`, 13,000 run folders, many
holding full-size photo copies).

## Fast and real-app test commands

From `codebase`, the default real-app Library command on Windows is
`.venv/Scripts/python.exe tools/gpu-run-lock.py --label <name> -- node tools/quick-library-check.cjs --label=<name>`
(90 seconds). Use `.venv/bin/python` on macOS/Linux. Add `--single` for ten
Single steps. It launches plain Electron without run-in-electron.js or
DevTools. See [development.md](development.md) for other real-app commands.

Setup installs pinned pytest-xdist. Automatic workers are capped at four
(two at 8 GiB RAM or less), reserve 2 GiB for the OS/open app and allow 3 GiB
per worker based on available memory. Low or unknown memory uses one worker.
Serial fallback: `.venv/Scripts/python.exe -m pytest tests -q` (POSIX:
`.venv/bin/python -m pytest tests -q`).

## Speed and GPU decision background

Steve's November 2, 2026 decision (master PRD, philosophy 3) replaces
"GPU first, including export" of October 18, which moved export and Proof
to the graphics card after a 45-photo batch export was estimated at over
an hour and a half on the CPU. A GPU route that drops the wait from 6.1 s to
5.9 s is an example of a change to stop and report.

## Two-machine photo exceptions

**PC-only by Steve's choice:** The `2026/20261017 badminton` folder is too
large for the Mac, so `library-fullscreen-raw.js`, `library-scroll-cache.js`,
`library-stored-screen-preview.js` and `library-live-picture.js` run on the
PC only. See [test photos](test-photos.md) for the full list and missing
specialty coverage.
