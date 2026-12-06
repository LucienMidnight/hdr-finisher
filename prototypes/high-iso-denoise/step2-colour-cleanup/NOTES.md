# Step 2 Colour Cleanup gate fix

Offline CPU prototype for Step 2. No app changes. Step 1's default Clean
Grain, Evenness 0, and mild Wiener-window recipes are the comparison
bases. Use the same neutral SDR rendering, coordinates and metrics so
the change is attributable to the extra colour pass.

The pass measures leftover chroma noise on 8 px cells, uses it for
edge thresholds and upsampling tolerance, and filters only the brightness
multiplier that reconstructs chroma. The original signed pixel brightness
is not filtered. An exact approved CPU fallback and gate-only / multiplier-only
ablations are used to verify the two suspected causes.

MacBook Neo, one CPU lane. Treat timing within 5% as run-to-run noise as
in Step 1. For the approved portrait comparison use the existing skin
screen (blurred ΔE2000 below 0.5 mean and 1.0 p95) and inspect the lashes
and cheek at native scale. Initial output size 29.6 GB.

From the Git root run `codebase/.venv/bin/python -B
prototypes/high-iso-denoise/step2-colour-cleanup/run.py` (one line).
This needs the curated RAWs, DxO TIFFs and Astra handoff. Approved control
loads the NumPy path directly from the local Git object `33852bc1`.
Outputs go to `codebase/output/review/high-iso-denoise/step2-colour-cleanup/`.
Use `--no-timing` when another CPU-heavy job is running.

## Review results

- All three untreated bases reproduced Step 1's crop metrics exactly.
  The approved probe also matches the pinned NumPy control bit-for-bit.
- Using the old neutral screenshot-strength settings, the approved pass
  reproduces the Sony shadow gate saturation (edge on 100% of the crop,
  native holdback p90 0.78) and the Canon face's +60% fine-colour increase.
- Initial native review showed less pink and green mottle on the lifted
  Sony body. The blue S outline and Sony lashes looked unchanged by the
  extra pass. The dark brightness pits remain.
- Tested 1.15–2.5 px smoothing of the multiplier, leaving the stored Y
  alone. The lighter setting only partly removed the Canon face regression.
  Selected 2.2 px to remove the near-fine grain as well, while keeping an
  escape hatch for luminance changes well above local grain. Kept the
  2.2 px setting visible as a research candidate, not an app decision.
- Three focused checks pass (real edge through dark noise, multiplier
  control, and signed/tile consistency at all three levels). The Node
  suite passed 1,911 with one skipped. Python passed 5,514 parallel and
  52 serial, with 129 skips and one non-failing unexpected pass.

Fixed Level 1 after current default cuts fine / broad colour variation
57% / 39% on the Sony body and 57% / 40% on the Canon background.
The approved Sony body result was 16% / 6%. The screenshot-strength
control's edge share dropped from 100% to 24%. The Canon face went from
+60% fine colour to −7% at screenshot strength and from +78% to +3% at
default settings. The default railing went from +64% to −8%.

Relative to each smooth base on the Sony body, fixed Level 1 cuts
50% / 32% on current Evenness 0 and 66% / 43% on mild Wiener.
Against untreated current default, the mild stack cuts 70% / 56%.
Levels 2 and 3 cut only 1 pp more fine variation on the body.

Sony lashes look unchanged vs approved Level 1 (blurred mean / p95
ΔE2000 0.05 / 0.17). Relative to untreated current, fixed Level 1
is 0.65 / 1.68 there and 0.33 / 1.02 on the Canon face; both miss at
least one skin limit. The smooth stacks also miss the p95 skin limit.
Current Evenness 0 retains its brightness detail. Mild Wiener still
scores 0.89 on red T and 0.88 on the railing (screen 0.94).

Largest signed shadow shift is −2.94% against current default, inherited
from a smooth base. No sampled bright core dims by more than 2%.
On the 38 Canon marks, current Evenness 0 moves 16 / 15 → 15 / 15
brightness / colour marks over 2× local grain with Level 1. Mild Wiener
moves 17 / 9 → 16 / 13. Sony and Canon shadow brightness grain remains
8–11 px, and visible pits remain. Treat the fix as a colour-only candidate,
not a passed new base for the remaining steps.

MacBook Neo CPU, cleanup only, one serial lane. The median from six
interleaved repeats on each of two padded 1280 px cores scales to
3.60–3.84 s at 18 MP and 8.40–8.95 s at 42 MP for fixed Level 1
(approved NumPy control 3.37–3.69 s and 7.87–8.61 s). Peak review RSS
was 1,710 MiB. The final review has nine sheets and 76 named crop panels.
All PNGs and their expected columns were verified. Scratch ended at
29.7 GB and no prototype profiles were left. No GPU, Electron, app code,
or push.
