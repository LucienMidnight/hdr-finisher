# Development Guide

This guide is for contributors changing code, tests, packaging, or technical documentation. For ordinary use, see [Install and run](../getting-started/install-and-run.md).

## Repository layout

```text
ai/
  codebase/
    backend/hdr_finisher/   Python application and color pipeline
    frontend/               Plain HTML/CSS/JavaScript UI
      app.js                Startup calls
      app-boot.js           Startup and event wiring
      app-state.js          Shared state, constants and element references
      *-ui.js, other files  Feature functions (see code map)
      gpu-render-plan.js    Plans, memory estimates and halos
      gpu-params.js         Adjustment buffers and curves
      gpu-param-layout.js   Global shader names and fixed positions
      webgpu-preview.js     Renderer class
      webgpu-shaders.js     Shader sources
    tests/                  Automated tests and deterministic fixtures
    tools/                  QA, packaging, encoder, and delivery scripts
    bin/                    Optional native encoders and notices
    samples/                Deliberately bundled user-facing media
    local-test-media/       Ignored private/manual inputs
    output/                 Ignored generated evidence and packages
  docs/
    user-guide/             Application behavior
    concepts/               HDR, formats, and color assumptions
    setup/                  OS/display guidance
    technical/              Architecture, development and technical notes
      archive/              Closed dated technical records
    product/                Sprint plans and completion records
```

Keep automated tests under `codebase/tests/`, real test photos in the shared
`<photosRoot>/HDR Test Images` folder, and generated evidence under
`codebase/output/`. `local-test-media/` retains protected projects and historical
non-photo assets, not new photographic inputs.

Frontend scripts use the existing shared page scope and fixed script order.
Register each new file in `frontend/index.html`. Update the [code map](code-map.md)
with a source move. Renderer parts are listed in `tests/frontend-source.js`;
existing numeric source pins resolve shader names through the production
layout, while `gpu-param-layout.test.js` audits raw writers and shader readers.
Technical documents belong under the repository's `docs/technical/`, not
`codebase/docs/technical/`.

## Environment

For a fresh clone **or agent worktree**, run from the repository root:

```bash
# macOS / Linux
./codebase/tools/setup.sh
```

```powershell
# Windows (no administrator session required)
powershell -NoProfile -ExecutionPolicy Bypass -File .\codebase\tools\setup.ps1
```

Re-run the same command after pulling. Install Git, Node/npm and Python **3.12**
first; `HDR_FINISHER_SETUP_PYTHON` can name that interpreter. Windows uses
`py -3.12` when available. Native builds additionally need Apple's command-line
tools on macOS, or the compiler/CMake/NASM/pkg-config dependencies listed in the
Desktop release Linux job. Setup installs CMake into the Mac venv.

Setup creates `codebase/.venv`, installs `requirements-dev.txt`, checks Python
dependency consistency with `pip check`, then runs `npm install`
in `codebase` and `codebase/desktop`, fetches the pinned ExifTool runtime, and
builds macOS/Linux encoders with their upstream checks. First setup can take
several minutes. A recipe/architecture fingerprint and executable hashes let
subsequent worktrees reuse the validated native tools beside the main checkout.
Unknown old binaries are rebuilt once. Build scratch is removed on success or
failure; upstream scripts always receive a space-free physical build path.
Windows continues using the committed encoder executables.

Building the four in-tree libraries requires setuptools 84.2.1 and a C
compiler. On Windows install Visual Studio Build Tools with Desktop
development with C++ and the Windows SDK. The compiler helpers use
setuptools to find MSVC. After changing the build tools, compile in a
fresh directory so an existing library cannot satisfy the timestamp
check. Desktop release jobs check Python dependencies before building.

### One machine settings file

`hdr-finisher-machine.json` sits beside the **main checkout**, outside all agent
worktrees. Git's common directory finds it even when an agent worktree is under
`.t3/worktrees`. Setup writes defaults once; re-runs preserve your settings.
`HDR_FINISHER_MACHINE_SETTINGS=/absolute/path/to/file.json` selects a different
shared file (for a clone in another parent folder, for example). Paths inside
JSON may be absolute or relative to that file. The fields are:

| Field | Default |
| --- | --- |
| `windowSize` | `1408x794` on macOS; `2560x1440` on Windows/Linux |
| `photosRoot` | `D:/Photos` on Windows; `Photos` beside the settings file otherwise |
| `testFixturesRoot` | `test-fixtures` beside the settings file |
| `sharedTestPhotos` | Main checkout's existing `codebase/output/test-photos` |
| `sharedLocalTestMedia` | Main checkout's existing `codebase/local-test-media` |
| `lockFolder` | Main checkout's parent folder (the existing wrapper's lock) |
| `nativeToolsRoot` | `native-tools` beside the settings file |

The photo defaults deliberately reuse the existing private folders without
moving Steve's files. Point them at other shared machine folders if desired.
Setup links those folders into each worktree (directory junctions on Windows,
symlinks elsewhere); it never copies RAWs per worktree or replaces a nonempty
folder. Missing private media is listed at the end; setup cannot download it.
Supply the same named photos/fixtures from Steve's other machine, then rerun.
The report includes mixed-fixture sizes, protected projects and literal external
photo dependencies; computed filenames and user-provided arguments still need
their driver's input set. Missing private media does not fail dependency setup.

`HDR_FINISHER_PHOTOS_ROOT` and `HDR_FINISHER_ELECTRON_WINDOW_SIZE` remain explicit
one-run overrides. The Python used by JavaScript tools defaults to this
worktree's `.venv/Scripts/python.exe` on Windows or `.venv/bin/python` elsewhere;
`HDR_FINISHER_PYTHON` remains available. No compatibility symlink is needed.

### GPU / real-app checks

From `codebase`, always take the one shared lock:

```bash
.venv/bin/python tools/gpu-run-lock.py --label my-library-check -- node tools/quick-library-check.cjs --label=my-library-check
.venv/bin/python tools/gpu-run-lock.py --label my-gpu-check -- node tests/run-in-electron.js tests/webgpu-shader-compilation.js
npm run test:release -- --plan
```

On Windows replace `.venv/bin/python` with `.venv/Scripts/python.exe`. For an
approved focused release run, set `--minutes 75` and run
`npm run test:release -- --release` through the same wrapper. Planning starts no
GPU process. Release selection, retry rules and all three protected-project
hashes are unchanged. The machine's window size is used by the launchers,
quick check and release runner.

The wrapper uses atomic directory acquisition, waits for legacy `gpu-check.lock`
holders, and acquires the parent `gpu-run.lock` even if `lockFolder` is changed.
The existing parent wrapper therefore interoperates during handover. No tracked
`gpu-lock.cjs` remains on this branch; do not restore a separate lock. Dead
owners may be recovered after 60 minutes; a live owner is never broken merely
because it is old. The owner heartbeat also prevents the old wrapper from
aging out a live in-repo holder. Timeouts/interruption stop the entire owned process tree;
failed shutdown retains the lock. Do not remove another agent's live lock.
New wrapper invocations register FIFO tickets under `gpu-run.queue/`, so a
newly submitted check cannot jump ahead of an earlier live waiter. Interrupted
waiters remove their tickets; a dead waiter is skipped automatically. Legacy
wrappers and invocations already running before this update still interoperate
through the same lock, but do not participate in FIFO ordering. Let those
finish; do not restart or remove their live locks.

Fast checks do not need the GPU lock:

```bash
node --test tests/*.test.js
.venv/bin/python tools/test-python.py
```

### Checks on changes

Run `npm run check:maintenance` from `codebase`. It uses Node and Git to
check tracked paths (including Windows names and case), current local
Markdown file links, manual section links, public release references, application versions, npm
locks, offline Flatpak tarball hashes, the tooltip catalogue and v1 status.
Stage new linked files first. Review historical evidence, external URLs and
technical section anchors separately. A catalogue mismatch can mean unapplied edits.
Compare the text before regenerating. For Python cleanup, an optional
`ruff check --select E9,F401,F811,F841 backend` identifies syntax errors,
unused imports and local assignments. Review findings before changing them.

Use a new directory outside the checkout for each inventory refresh.
Set `HDR_TEST_INVENTORY_REPORT` to `<dir>/test-inventory/python` and run
the normal Python runner with `--durations=50 -p tools.test_inventory_plugin`.
Add `--test-reporter=./tools/test-inventory-reporter.cjs` and
`--test-reporter-destination=<dir>/test-inventory-node.jsonl` before
`tests/*.test.js` in the Node command. After both suites pass, use the venv
Python to run `tools/test-inventory.py --report-dir <dir> --changed-only`,
then `node tools/test-catalogue.cjs`. Omit `--changed-only` for a full
timing refresh. Never use a partial run to replace the inventory.

[Deterministic checks](../../.github/workflows/deterministic.yml) runs on
pull requests, pushes to main and stabilization/v1, and manual dispatch.
It has read-only access. It runs both JavaScript suites separately and the
Python subset below. There is no installer, publishing step, private photo
folder or real GPU run. A failed suite stays failed while later suites run.

From a Git checkout with history, install the project Python requirements
in `.venv`. Node tests use that Python for fixtures and Git for machine
defaults. On the Mac the CI commands from `codebase` are

```bash
node --test tests/*.test.js
npm --prefix desktop test
.venv/bin/python tools/build_signed_ahd.py
.venv/bin/python tools/test-python.py --portable --durations=50 -rs
```

The build compiles the four small in-tree libraries for RAW development,
Denoise, gain maps and lens corrections. Portable mode excludes cases marked
`gpu`, `needs_test_photos` or `needs_native_helper` in both phases. It prints
skip reasons with `-rs`. Each phase reports its own deselection count, so
do not add those counts together. Continue running the complete local suites
and the separate package, codec, media and hardware checks.

### Local Python tests

For grouped verification, use `.venv/bin/python tools/test-python.py --durations=50`
(Windows: `.venv/Scripts/python.exe`). After finding a slow group, pass only
its test paths while iterating. This still uses the same isolation fixtures
and assertions. Reserve a full-suite rerun for the grouped final changes.
Setup installs pytest 9.2.0 and pytest-xdist 3.8.0 via `requirements-dev.txt`
on every platform. When selecting a single parameter with a long string,
use its current test ID from `python -m pytest tests --collect-only -q`
in the project environment. Pytest 9.2 shortens generated IDs for strings
over 100 characters.
Use the phased runner above by default. Pass `--serial` to that runner for a serial diagnostic.

The runner executes `pytest tests -q -m "not serial" -n auto --maxprocesses=4
--dist=worksteal`, then `pytest tests -q -m serial` without xdist. Both phases
must pass; their pass/skip totals together equal the full serial suite. A test
failure in phase one still runs phase two. Do not run the entire suite with bare
`-n auto`: markers alone do not prevent concurrent scheduling.

The conftest auto-worker hook caps execution at four workers, or two on machines
with at most 8 GiB physical RAM. It reserves 2 GiB of currently available memory
for the OS/open app and allows 3 GiB per test worker. Low/unknown memory uses
one worker; the 8 GB Mac will usually choose one with the app open.
`--maxprocesses=4` is a second CPU-count ceiling; do not replace
`-n auto` with an explicit larger number, which bypasses the memory hook.
Work stealing spreads slow parametrized codec cases across workers. Fixtures
and pixel/resource assertions are unchanged; this is a launch-time estimate,
not a hard RSS limit. Close other memory-heavy applications or use the serial
fallback if memory pressure rises. Native encoders must be built by setup
before running tests, never built concurrently from a test.

Parallel-safety audit (Windows PC, 26-27 Nov 2026): app data, source cache, default
exports and Proof scratch are unique before collection in each process;
SQLite ledgers follow those roots or per-test `tmp_path`. GPU broker tests use
temporary spools and fake renderer transports, not the graphics card. Spools
live inside the per-process scratch root so stale-spool cleanup cannot inspect
the live app or another worker. GPU-lock
and machine-settings tests use temporary locks/JSON. Socket tests keep their
OS-assigned listener reserved through startup. The exFAT tests already use
unique scratch directories on the repository volume; shared photo/codec inputs
are read-only. Environment patches, module globals and working-directory
changes stay inside one worker process.

Native Library helper startup/readiness, recovery and deadline tests, plus the
hard-process-exit sidecar recovery cases, carry `serial`: under concurrent CPU
load a crash-recovery subprocess missed its unchanged 10-second deadline and
Library helpers missed their unchanged 30-second readiness limit. The marker
also covers tests constructing the real LibraryWorker so that helper lifecycle
checks do not compete with other pytest workers. No deadlines are lengthened,
fixtures reduced, or assertions removed. The two fake GPU-broker queue/deadline
checks also run serially: their unchanged 200 ms deadline can expire before the
simulated response arrives under CPU contention.
The real-app/GPU drivers and focused release rules above remain unchanged.

PC qualification, 26-27 Nov 2026: a full one-process baseline passed 5,032 tests
and skipped 56 in 949.56 seconds wall time. Two final runner executions each
matched those totals (4,987 passed / 56 skipped in parallel, then 45 passed
serially) in 604.66 and 588.89 seconds: 36-38% less wall time. The full Node
suite also passed (1,490 passed / 1 skipped). No fixtures, existing assertions,
deadlines or numerical tolerances were weakened. Mac timings remain unmeasured.
Counters and complete logs: `codebase/output/test-speed-2026-11-27/`.


Pytest sets disposable app-data, local-data and source-cache roots **before test
collection**, including subprocesses, and removes them when done. This prevents
`codebase/HDR Finisher/Cache` and `library.sqlite3` appearing in the repository.
The real application's POSIX cache-location fallback is unchanged; see
[known limitations](../known-limitations.md).

Production dependencies include FastAPI, Uvicorn, Pydantic, NumPy, Pillow, tifffile/imagecodecs, imageio, colour-science, OpenEXR, pillow-heif, and exifread.

## Test tiers

From `codebase/`:

```powershell
.\.venv\Scripts\python.exe tools/test-python.py
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\run_alpha_qa.ps1
```

The full alpha harness adds JavaScript syntax checks, capability reporting, real sample exports when encoders are present, metadata inspection, and browser layout/preview checks.

Run the relevant suites under `codebase/tests/` for contributor-level verification. Physical HDR display checks remain a separate maintainer validation step.

## Change discipline for color work

Any change to source normalization, adjustment order, reference white, luma coefficients, gamut conversion, PQ/HLG handling, encoder signaling, or gain-map reconstruction should include:

1. A numerical test with known pixels.
2. A behavior test at an edge case.
3. Preview/export parity evidence.
4. A review of both HDR and SDR branches.
5. An update to [Color Pipeline](../concepts/color-pipeline.md).
6. An update to [Traceability](../traceability.md) if a control or module changes.

Do not use screenshots alone to approve color math. Conversely, numerical equality alone does not validate physical browser/display presentation.

## Manual media and generated evidence

- Small deterministic machine fixtures: `codebase/tests/fixtures/`
- Private photographs/large EXRs: `<photosRoot>/HDR Test Images`; see
  [the approved corpus](test-photos.md). Setup verifies all 50 files against
  `codebase/tests/test-photos.manifest.json` (names, bytes and SHA-256).
  From `codebase`, run `.venv/bin/python tools/check-test-photos.py` on Mac
  or `.venv/Scripts/python.exe tools/check-test-photos.py` on Windows.
- `library-mixed-v1` remains the default for quick Library checks while
  `fix/library-8gb` measures it. Build/verify/run-copy v2 with
  `python tools/library-mixed-fixture.py <command> --version=v2`; opt in with
  `node tools/quick-library-check.cjs --folder=library-mixed-v2-run --label=<name>`.
  Do not change defaults until the v1 before/after comparison is finished.
- Personal-folder and dropped giant-file probes skip on Mac with an explicit
  PC-only message. Protected projects are never rewritten to fix their paths.
- Generated screenshots, exports, and reports: `codebase/output/`

Generated output is disposable and must not be the only copy of a conclusion.

## UI checks

The Playwright preview tool exercises the active Chromium/Edge path and layout regressions:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\playwright_preview.ps1
```

Use `-Headed` for visible inspection. Browser automation cannot prove HDR luminance in a headless run; it validates state, rendering mechanics, errors, and layout.

## Packaging

The current Windows package workflow builds the Python sidecar and Electron setup/portable artifacts:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\build_desktop.ps1
```

It writes `HDR-Finisher-Setup-<version>-x64.exe`, `HDR-Finisher-Portable-<version>-x64.exe`, and the unpacked smoke-test target below `codebase/dist-electron/`. Run `npm --prefix desktop run test:packaged` and generate the release checksum manifest after building.

On Apple Silicon macOS:

```bash
cd codebase
./tools/build_desktop_macos.sh
npm --prefix desktop run test:packaged
```

The macOS workflow builds pinned static encoder tools, the PyInstaller sidecar, and unsigned `.app`, `.dmg`, and `.zip` artifacts in `codebase/dist-electron/`. Use `--skip-native-tools` only when the four native tools already exist in `codebase/bin/`. Signing and notarization require an Apple Developer identity and are intentionally separate from the reproducible local technical-preview build.

On Linux x86_64, `./tools/build_desktop_linux.sh` builds pinned native tools, runs their upstream tests, packages the Python 3.12 sidecar, runs Electron tests, and creates the `.deb` plus checksum manifest. Release `.deb` builds run on Ubuntu 22.04 for a conservative glibc baseline; physical HDR acceptance runs on Kubuntu 26.04/Plasma 6.6. The custom Flatpak manifest and offline source lists are under `packaging/flatpak/`.

## API changes

The API is not versioned. When changing a Pydantic model or route:

- Update frontend consumers in the same change.
- Preserve request validation and clear user-facing errors.
- Add or update API tests.
- Update Architecture and any affected module guide.
- Before v1, document incompatible project or preference changes. Do not add migrations.

## Dependency and encoder updates

The [v1 dependency review](briefs/v1-stabilization.md#dependency-review) separates verified lock changes from upgrades needing hardware and output checks.

Native encoders affect file compliance, metadata, and decoded color. Pin or record versions, retain upstream licenses, run upstream/real-media checks, and update third-party notices. A binary merely starting successfully is not enough; require real encode, inspect, and decode evidence.
