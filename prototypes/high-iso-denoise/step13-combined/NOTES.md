# Step 13 · Row banding and shadow colour

**The top pick is `all-best`.** It combines Step 12’s two edge repairs, the Sony
row correction, and a shadow gate that keeps a faint tint and protects
coherent local colour. The Canon background still has a warm edge at the
left. On the Sony red T, some magenta remains near the lettering where the
gate protects its outline.

## Reproduction

All 1,835,008 `edge-best` display pixels match the seven Step 12 native
crops exactly. The other three references also match their Step 12 panels
pixel for pixel.

The Astra gate replay uses the Step 11 base to make the comparison
direct. On `0790-shadow`, the median distance to DxO in the Lab colour
plane falls from **37.90 to 4.52** over matching 32 × 32 display tiles.
The 90th percentile falls from 47.56 to 10.91. The port was checked within
0.05 Lab units of Astra’s rounded medians.

Sony RAW row RMS on the withheld body crop fell by **11.0–13.6%**.

| Bayer phase | Before (DN) | After (DN) | Reduction |
| --- | ---: | ---: | ---: |
| Red | 4.296 | 3.754 | 12.6% |
| Green 1 | 4.133 | 3.570 | 13.6% |
| Green 2 | 4.326 | 3.804 | 12.1% |
| Blue | 4.002 | 3.561 | 11.0% |

Every phase matches Astra within 0.01 DN. Step 11 display row RMS drops
from **1.092 to 0.973** on the reproduced crop. On the Step 12 edge base
it is 1.092, and the combined column reaches 0.968 display levels.

## What each part adds

- **Step 12 edge repair.** The strong shoulder and speck repairs run before
  guided colour cleanup. The cyan rim on the blue S and the Canon magenta
  spot stay subdued in the combined version.
- **Rows.** The offsets come from two interleaved banks of flat pixels in
  the original Sony exposure. Both banks exclude the body crop columns and
  their margin. Where the banks agree, subtract a fraction of the high-pass
  row profile from each Bayer phase after RAW cleanup and before NLM. The
  correction is subtle at 100%. It smooths the fine horizontal pattern and
  leaves most of the purple and green clouds. The fit applies only to this
  tested Sony exposure and uses row offsets only.
- **Astra shadow gate.** Project the four Bayer read variances into
  scene luminance and guide the gate with denoised luminance blurred by 3 px
  before grain blend-back or display lift. After guided colour cleanup, fade
  chroma at constant luminance from zero below ¼σ to full at 1σ. The Canon
  shadow becomes nearly grey and the Sony clouds largely disappear. The
  median Sony body is already at **0.37σ**, with 10th–90th percentiles of
  0.33–0.40σ, so a reach variant was unnecessary.
- **Gentle gate.** A 30% chroma floor leaves more brown in the Canon shadow
  than the reference and raises its median Lab distance to 9.02. On Sony
  it makes the clouds less pronounced while keeping more tint than the
  original gate.
- **Combined gate.** A 13% floor leaves a faint tint. The colour safeguard
  compares coherent local chroma with a broader surround scaled to the same
  luminance. It restores part of the original colour when there is sufficient
  signal and excess along the local hue. Feathering that protection avoids
  the orange patches seen in the first pass. Feathering the gate around
  brighter features also keeps the red T’s chroma outline within the existing
  width limit. Median Lab distance to DxO is **3.28** in the Canon shadow
  and **2.69** on the Sony body. The brighter Canon face and Sony cheek
  are pixel-identical to `edge-best`.

## Dim colour and Step 12 guards

The original and gentle gates retain **1%** and **31%** of the red ring’s
scene chroma. The combined gate retains about **66%**, bringing its display
Lab a*, b* near DxO’s values. The red remains visible and uneven around
the ring. The Canon spectator’s shirt retains about **91%** of the Step 12
chroma with its cooler cast still visible against the warm scene. DxO
shows a different rendering of the shirt, so this check measures retention
of our input colour rather than treating the exact hue as ground truth.

The Step 12 shadow guards pass for the combined version. Dark/bright clump
areas are unchanged at the reported precision. The ratio to DxO for broad
8–40 / 20–64 px chroma falls from 2.07 / 1.83 to 0.39 / 0.34 on Sony and
from 4.10 / 4.02 to 0.64 / 0.75 on Canon. Fine chroma falls from 0.94% to
0.18% of median luminance on Sony and from 1.73% to 0.26% on Canon.

The largest measured change to a Step 12 outline is under 0.5 px. The
combined blue S inner-bend excursions are 0.22 / 0.78 Lab a* units, close
to the Step 12 values of 0.17 / 0.86 and below the Step 11 values of
4.82 / 1.74. The Canon magenta spot’s peak blue-minus-green reading stays
at zero display levels. The full set of scores for every column is in the
review’s `metrics.json`.

## Reproduce

Run these from the Git root with the curated RAWs, registered DxO references,
and the Step 12 review available.

```sh
codebase/.venv/bin/python -B prototypes/high-iso-denoise/step13-combined/run_combined.py
codebase/.venv/bin/python -B prototypes/high-iso-denoise/step13-combined/check_combined.py
```

The page has nine native crops and four 305% insets. The checks compare the
published panels and nearest-neighbour insets, verify the gate on synthetic
inputs, and enforce the Step 12 limits on the combined column. The local
review copy of this report and its `commit.txt` record the commit hash.

The MacBook Neo Node suite passed with 1,911 tests and one skip. One existing
Clean Grain background-work check timed out during the first Python run
while the CPU render was running. It passed in isolation and the full rerun
passed with 5,514 parallel and 52 serial passes, 129 skips, and one existing
non-strict xpass. The refreshed inventory matched all 465 test files.
