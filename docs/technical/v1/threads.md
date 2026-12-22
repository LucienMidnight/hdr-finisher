# Running v1 work in fresh threads

[Current work](status.md) · [Release brief](../briefs/v1-stabilization.md) · [Queue](issues.jsonl)

## Steve’s short prompt

> Continue HDR Finisher v1 on the MacBook Neo. Read ai/AGENTS.md and
> docs/technical/v1/status.md in the repo. Verify stabilization/v1 and
> check the register against the current commit. Take the next eligible
> task through verification and a local commit. Keep one writer and one
> test owner. Leave the Mac quiet for timings. Update the handoff and
> give me the result, what remains and one decision if needed. Ask before
> pushing.

Use that same prompt after each handoff. For a narrower assignment,
replace “the next eligible task” with an issue ID. Add “review only,
no edits or tests” for advice alone.

## Choosing the next task

Follow the [approved order](../briefs/v1-stabilization.md#v1-work-order)
and read the full register row before claiming work. Complete the security
and token pass before resuming the performance queue. Earlier branch,
installer and sprint instructions are historical. Keep v1.1 work separate.

## Investigating Grade performance

For V1-113 or V1-115 through V1-117, read the [test chooser](../../../codebase/tests/performance/README.md#choosing-a-grade-test-on-the-neo)
and [replay plan](scorecard.md#neo-grading-replay--v1-114) before scheduling a run.
V1-114 verified the measurement tool. The [latest normal-pressure run](../performance-table.md#december-20-2026--native-pan-memory-on-the-neo)
passed. Preserve the earlier reserve failure under warning.
The issue register owns progress on each finding. Keep the unrelated Sony
delivery warning in V1-083 separate.

For parallel review, give each investigator one issue and the same app
revision and trace. Ask which interval the evidence explains, what remains
uncertain and which focused check could disprove the explanation. The
coordinator owns new runs, production edits and handoff updates. Raw traces
live under ignored `codebase/output` on the Neo. If missing, use the
[tracked measurements](../performance-table.md#december-20-2026--heavy-grade-navigation-on-the-neo)
and state what could not be checked.

## When to switch

- **Continue here** while reproducing a bug, iterating on one fix, waiting
  for a run or answering a pending question. One coordinator owns the work.
- **Start fresh** after a tested commit and updated handoff, before a new
  subsystem or phase, or when a long investigation starts repeating itself.
  A new thread is also useful for an independent review.
- **Before switching machines**, follow the Git handover in AGENTS.md.
  Finish or explicitly hand off live processes first. A new agent cannot
  assume it owns another thread’s tests, local files or permissions.
- **If interrupted**, have the new agent inspect Git status, the active
  issue, previous test state and any live lock owner before resuming.
  Preserve uncommitted work. Never start a second writer on the same task.

## Closing a work session

> Stop at the next safe checkpoint. Record the issue ID, tested commit,
> actual results and skips, remaining risk, any local-only files and the
> next concrete action in the register. Leave a clear note for unfinished
> work, including who owns any running process. Regenerate the status,
> run its check, commit the handoff locally and tell me which branch and
> commit to use next. Ask before pushing.

Check that the new thread can read the referenced commit. Use a new
worktree only when isolation is needed. Select the agreed local commit
explicitly if it has not been pushed. A default checkout of main may
exclude the entire stabilisation effort.

## Independent reviews

Use Astra for normal implementation and coordination. Save optional Opus
or Gemini reviews for irreversible file operations, rendering changes,
risky integration or a phase boundary. Start with the requirement and
diff so a reviewer can form an independent view. One reviewer is usually
enough. No standing subscription or automatic background job is required.

**Architecture or correctness review**

> Read ai/AGENTS.md. Review issue [ID] at [commit] against [base].
> Trace saved state, ownership, cancellation, memory limits and fallback.
> Report only concrete risks, ordered by impact, with file locations,
> reproduction steps and the smallest check that could disprove each.
> Separate confirmed defects from hypotheses. Read only. No tests or edits.

**Independent workflow review**

> Read ai/AGENTS.md. Challenge the acceptance evidence for [ID] at [commit].
> Find realistic ways to lose edits, show the wrong picture, return a stale
> Proof or report success without exercising the intended path. Check the
> actual test selection, skipped cases and machine. Give me a short list
> of missing scenarios and why each matters. No edits or test launches.

The coordinator reconciles each finding with the code and records confirmed
work. Never ask a reviewer to approve a change solely from another model’s
summary.
