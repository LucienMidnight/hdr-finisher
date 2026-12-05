# December 5 Windows code audit

Reviewed the 40 commits in `90a7ce3d..33e1f92a` on
`research/unified-multiscale-grade`. The five fixes already merged at
`90a7ce3d` were excluded. This was a code audit with focused checks, not
Phase 6 or a release qualification.

| Area | What was reviewed |
| --- | --- |
| Grade and Scopes | Scheduler pacing during drags, stale requests and cancellation, graph-first settled scopes, quickselect statistics, parallel peak-patch uploads, and the cropped-at-Fit Ready hand-off. |
| Shared Denoise | Sidecar schema and reset notices, shared presets and Paste Grade, linked and independently authored SDR, preview preparation and pending-save behavior in Split Compare, and Library eligibility and cached finished pictures. |
| Bloom | Native crop before reduction on CPU and GPU, compact Clean Grain and Micro Grain inputs, prepared guide keys, render freshness and cleanup. |
| Windows Proof | `867d5211` single-file Auto and Force SDR, edit and finishing invalidation, simulation reuse, failure handling, and `e9140746` matching the complete 16-entry diagnostic log prefix against the longer opt-in trace. The latter is diagnostic-only. |

## Findings

Locations and line numbers in the first column refer to `33e1f92a`.

| Severity and location | Evidence and disposition |
| --- | --- |
| High · `codebase/frontend/webgpu-preview.js:1997` | Two overlapping peak measurements could overwrite each other's patch entries, release textures still in use and leak the overwritten textures. The deterministic overlap test failed before the fix with a destroyed input and now checks both measured peaks and exactly-once cleanup. Fixed in `bd4175b4`. |
| Medium · `codebase/frontend/proofing-ui.js:108` | Build could send the old edit revision while a grade save was finishing and be refused or cancelled by the save acknowledgement. The interaction test holds an acknowledged edit response, verifies no premature artifact POST, then checks the new revision, exposure value and artifact. Fixed in `25b83cb8`. |
| High · `codebase/frontend/proofing-ui.js:284` | Changing the target in Force SDR left a previous simulation eligible for reuse, mislabeled as the new target. The interaction test changes to 400 nits without a request, clicks Show simulation and verifies that the new request and response are both for 400 nits. Fixed in `25b83cb8`. |
| High · `codebase/frontend/proofing-ui.js:251,382` | Failed native decode borrowed the optional simulation target. Failed reconstruction could block publishing the new artifact altogether, and a pending or failed reconstruction could show a different picture under the selected view's label. The interaction test feeds Chromium corrupt response bytes while the server keeps the real artifact, then forces a reconstruction failure and checks what is actually shown and whether the external file is still available. Fixed in `25b83cb8`. |
| Low · `codebase/tests/test_frontend_editor_layout_contract.py:108` | The full Python run found obsolete copy assertions for the removed Proof mode labels. Replaced them with an exact check of the Delivered controls and the separate simulation disclosure. The Electron interaction checks what those controls do. Fixed in `49e8e9e1`. |
| High · [Windows delivery evidence](../../performance-table.md#december-5-2026--one-delivered-proof-viewer-windows-pc) | Open in audited tip. Repeat Sony AVIF exports and Proof sent distinct HDR and SDR Y4M samples to libavif with the same settings. Ultra HDR JPEG also differed. The follow-up now rejects impossible HDR/SDR values and SDR Peak Fit readbacks, and fixes the SDR alias's GPU ownership. The underlying corruption and Windows qualification remain open. Encoders, valid pixels and the disabled Mac AVIF ceiling-check trial are unchanged. |

The concurrent follow-up `e36b2cdb` reproduced disagreement in the finished
GPU frames for both codecs, with the same post-lens source. It observed
impossible finite red channel values and a perceptually failing Canon SDR
repeat. This narrows the fault to the GPU side before either encoder, not
to the Proof viewer. The rejection gate is verified with injected failures
and forced-CPU file comparisons. This is containment, not GPU qualification.
Recheck on a known-good Windows GPU. The
[locked Windows recheck](../../performance-table.md#december-5-2026--finished-delivery-rejection-windows-pc)
matched the saved files and Proof in both formats for both photos. It
also recorded one independent memory sample over the brief allowance
on Canon AVIF Proof. Neither threshold was changed.

## Behavior checks

All four checks passed in `tests/proof-size-interaction.js`. The driver
uses real Electron and the real backend. Its failure
injection is limited to the browser's copy of the artifact and to a single
reconstruction request. It does not corrupt or change the encoded file.

1. **Stale and unchanged Proof.** Size, finishing and exposure edits mark
   the old Proof stale. Refresh uses the new settings and latest saved
   grade. Hiding and showing an unchanged Proof requires no new request.
   An explicit Refresh still requests a fresh build by design.
2. **One Delivered file.** Auto and Force SDR use the same ID and `currentSrc`.
   Force SDR applies Chromium's `standard` dynamic-range limit without
   a new artifact or reference request.
3. **Optional simulation.** Auto and Force SDR do not request a simulation.
   Show simulation requests one view for the current artifact. Changing the
   target in Force SDR does nothing until requested, then uses the new target.
4. **Decode fallback.** When native decoding fails, a decoded reconstructed
   picture for that artifact is clearly labeled. If reconstruction also fails,
   the picture is the authored HDR view, not another Proof mode's image. The
   artifact stays available externally, and switching back restores the valid
   reconstructed Auto view.

## Verification

All real-app runs used the shared GPU lock, the test launcher and a
2560 × 1440 disposable Electron session. No Phase 6 run was started.

- The locked `crop-fit-ready.js` check passed all 12 combinations of six
  cropped/rotated shapes and the Direct and Tiled GPU routes. Each settled
  on the current geometry with the expected picture coverage and Ready state.
- Node fast suite: 1,840 passed, one skipped. This includes the shared
  Denoise ownership and Split Compare tests, Bloom delivery-permit checks,
  and the Grade scope scheduler, freshness, statistics and peak checks.
  The peak regression catalogue was refreshed in `57b12ed2`.
- Python parallel phase: 5,389 passed, 65 skipped, eight failures at the
  time of the full run. Six were the [already recorded exactness failures](../../pc-followups.md)
  (HSL alternate-origin masks, lens-corrected Micro Grain and four Clean
  Grain strip/tile cases). The old Proof copy assertion was fixed, and the
  targeted layout and inventory rerun passed all 12 tests. The unrelated
  Library source baseline timed out waiting for its helper under load and
  passed when retried in isolation. The earlier spool-deletion stall did
  not recur in the parallel phase. No tolerance or budget was relaxed.
- Python serial phase: 45 passed, one skipped, six failed on unchanged
  Library paths during the shared Windows run. Four cases timed out waiting
  for the helper to report ready (health reporting, Stage C restart limit,
  thumbnail during pause and paused-job priority). Two settings-writer
  subprocess cases (`temporary` and `replace`) exceeded their 10-second
  limit. All six passed on a focused rerun after the concurrent GPU work
  had stopped, with the original time limits. The full serial run is not
  counted as a pass.

[Machine-readable findings](findings.jsonl)
