# HDR Finisher 1.0 release brief

Started 13 December 2026 · MacBook Neo · local integration base `9703b209`

[Current work](../v1/status.md) · [Issue register](../v1/issues.jsonl) · [Performance](../v1/scorecard.md) · [Thread prompts](../v1/threads.md)

**Aim.** A photographer can edit, save, reopen, inspect and deliver the intended
picture on supported hardware without losing work. Protect that workflow with
repeatable checks so later features can be evaluated against v1.

Use the [master PRD](../../product/PRD.md) for scope, module PRDs for decisions
and [AGENTS.md](../../../AGENTS.md) for testing, permission and machine rules.
Keep new feature ideas outside the stabilisation queue unless Steve approves
a scope change. Preserve the existing quality, memory and timing limits.

## When to move on

| Phase | Exit evidence |
| --- | --- |
| 0 · Consolidation | Approved work accounted for, rendering choices recorded, one backed-up branch and a named baseline revision. |
| 1 · Baseline | Frozen revision and fixture set, fast results, focused selection, separate missing scenarios, every failed or unavailable check assigned. Split product defects from tooling, hardware and missing inputs. |
| 2 · Stability | No unresolved data-loss, incorrect-output, crash, hang or broken-workflow defects. Verify interruption, recovery, low-memory operation and platform behaviour. |
| 3 · Performance | Prioritised whole-action waits measured on each relevant machine. Fix regressions and confirm feel with Steve. Keep a record of any unmeasured gaps. |
| 4 · Maintainability | Protect public save formats, review deterministic CI coverage and document ownership of high-risk code. Require a demonstrated benefit and behaviour checks for any extraction. |
| 5 · Release qualification | One frozen candidate, mandatory checks and packages verified, known limitations reviewed, Steve’s visual and release decisions recorded. |

Where a platform is unavailable, keep its row blocked. Continue independent
work without claiming the phase complete. Ask Steve for one decision at a
time. Avoid opening feature work to fill an idle test window.

## Phase 0 findings and first handoff

The new branch `stabilization/v1` starts at `9703b209`, including all of
`experiment/clean-grain-upgrade` at `340e3848` and ten later commits. It
keeps the newer Deep Clean geometry, Clean Grain memory and workspace fixes.
At selection it was 834 commits ahead of `origin/main` (`3d585bee`, release
0.9.4), with 74 commits on no fetched remote. These are historical counts.
No branches were merged. Recheck live Git state before acting.

### V1-002 · Saved Stronger mottle removal

The [approved subtractive appearance](clean-grain-upgrade-sprint-2026-12-09.md)
exists as a trial here. The production checkbox, saved setting and subsequent
fixes are on `origin/research/unified-multiscale-grade` and `feat/clean-grain-cn`
at `a8a5d7bc`. There are seven commits on that side since `621e2281`.
Across the two sides 43 files changed in common. They require a deliberate
comparison. This is separate from edge fringe repair and the
[prepared Clean Grain trial](../../product/modules/denoise.md#december-13--prepared-clean-grain-trial).

1. Read `git show a8a5d7bc:docs/product/modules/denoise.md` and
   `git diff --stat caddeefd..a8a5d7bc`. Review `b06e2e8e`, `2be02434`
   and `a8a5d7bc`. Compare the current module decisions before porting.
2. Establish coverage for new, omitted and explicitly off settings, including
   presets, project and sidecar round trips, Library paste and cache identities.
   On the source branch missing means on, with Denoise itself initially off.
   Flag the effect on existing Clean Grain projects to Steve. Get approval
   for any unrequested change in appearance. Preserve newer controls.
3. Reconcile CPU and GPU code together. Check partial Splotches, signed
   shadows, zero Evenness, 112 px overlap, tile joins, textures wider than
   8192 where supported, native/reduced zoom and fused/unfused routes.
   Preserve the current Deep Clean geometry, retired Fine Grain, budgets,
   fallback policy and renderer eligibility. Regenerate catalogues from the
   integrated code. Avoid wholesale replacement of files from the other tip.
4. Review the source branch’s CN tests and reference requirements before
   using them. Its `high-iso-fringe-review.js` CN modes and
   `gpu-delivery-smoke.js --cn-only` are porting references, not assumed
   present in this checkout. Verify reference availability. Run all relevant
   Proof/export and ceiling checks under the standing rules. A passing
   checkbox test alone cannot verify the output.
5. Request an independent review of saved behaviour, omitted paths and
   reference comparisons. Resolve V1-004 with Steve before freezing the look.
   The opt-in renderer currently depends on the launch environment. An edit
   must reopen predictably on the shipping path.

### V1-003 · Preserve and classify side work

Census before branch creation, excluding internal checkpoints and remote HEAD:
38 local and 20 remote branches. Relative to the base, 17 local and two
remote branches had 37 distinct side commits. Seven were patch-equivalent.
Recheck by content, since commit identity alone misses ports.

- Seven mottle-branch commits are covered above. Ten offline AI research
  commits through `33852bc1` stay separate from the release.
- For the remaining 20, check `git cherry` and compare behaviour. Seven
  equivalent patches involve `0e260cb4`, `0374e858` and the five through
  `bb59ec38`. Review the other 13 High ISO, Fine Grain, fringe, halo and
  measurement trials against newer work, including the Fine Grain retirement.
- Of 28 worktree registrations, 23 were clean and live, three dirty and
  detached, two prunable. Preserve the two dirty `6264fcb6` trees
  (`t3-25fbf1ae…`, `t3-50cbebb4…`) and `192c7721` (`t3-558e2da4…`).
  They include timing, export, native build and untracked work. Nine
  commits on detached histories cover baseline tooling and AVIF peak-ring
  trials, including the test merge `6ec4e0e5`. Preserve stash `c3e870ba`.
  Pushing the integration branch does **not** back these up. Do not prune,
  reset, clean or incorporate unknown work as part of this brief.

## How to operate the queue

The register is one JSON object per line, ordered within a phase. Run from
the Git root. No dependencies beyond Node are needed.

```sh
node codebase/tools/v1-status.cjs --list
node codebase/tools/v1-status.cjs --write
node codebase/tools/v1-status.cjs --check
```

The summary shows the first active or open item in the earliest unresolved
phase. Read its full row. Only the coordinator edits the register. Order
dependencies first. Create a new ID for each independently fixable defect.
Keep historical evidence in its original location and link it via `source`.

- **P0** covers possible data loss, wrong files and wrong output. **P1**
  covers reliability, unsupported required workflows and qualification gaps.
  Neither can be deferred. **P2** covers substantial usability and performance
  issues. **P3** covers polish or maintenance. Priorities include risks under
  investigation. A historical failure alone does not prove a present bug.
- Keep `id`, `phase`, `priority`, `area`, `machine`, `title`, `source`,
  `action` and `accept`. Claim an `open` item as `active` with the base
  revision and owner in a `note`. Use `blocked` with `waiting` for a specific
  dependency. Use `deferred` only with Steve's recorded `decision`.
- Set `fix_commit` to the landed fix or null for a review. Mark `verified`
  only with `verification.revision` and `verification.result` covering
  machine, actual checks, outcomes and evidence location. Use the real
  commit after it exists. Distinguish historical evidence from qualification
  of a later build. Reopen affected rows when relevant behaviour changes.
- Regenerate status, check it and include it in the handoff commit. No
  generated summary confers release approval. Keep the module PRD, catalogues
  and performance ledger current under the existing rules.

## Qualification sequence

1. On the frozen revision, inspect [test selection and limits](../../../codebase/tests/release/README.md)
   and the [catalogue](../test-catalogue.md). The locked plan at `9703b209`
   selected 134 checks across all nine areas, estimating 69.2 minutes plus
   11 unknowns. This was planning only. Re-plan at the actual revision.
   Respect the ordinary 30-minute and focused release 75-minute rules.
   Never divide a long run to evade approval.
2. Reconcile the [Mac audit](../audits/2026-12-06-mac/README.md),
   [Windows triage](../audits/2026-12-05-pc-phase6-triage.md) and
   [handover list](../pc-followups.md) against the register. The focused run
   omits three argument variants and four full-tier scenarios listed in
   V1-011/012. The delivery worker race has a later locked pass at `ce42f493`.
   Recheck the changed Detail guard in V1-017 before applying old counts.
3. Test the complete journey with disposable copies and protected inputs.
   Open RAW → Grade → Denoise → Crop and Perspective → Retouch → save →
   Library → reopen → Proof → Export → next photo. Also interrupt, cancel
   and recover. Compare the actual saved settings and files. Use the
   [scorecard](../v1/scorecard.md) for observed waits and memory.
4. Require passing focused checks before main integration under AGENTS.md.
   Record the tested revision and requalify changed code. Keep runner timing
   commits distinct. On approved main, verify non-publishing Windows, macOS,
   Linux and Flatpak builds and packaged smoke tests. Confirm physical GPU
   and HDR behaviour separately. Never infer Windows qualification from a
   successful recovery on the suspect card.
5. Recommend a week of ordinary editing on a frozen candidate. Record
   regressions, owner acceptance, independent review and release notes.
   Treat the duration as a recommendation. Steve decides release timing.
   Never push or tag without the applicable permission. Archive the brief
   and refresh links when v1 ships.
