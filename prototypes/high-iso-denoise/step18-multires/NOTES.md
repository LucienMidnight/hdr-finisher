# Step 18 · Near and far Bayer NLM

Offline CPU research. No app changes or adoption.

## Comparison rules

Use the nine published Step 13 crops and both shadow gates, with the original
exposure lifts and no Sony row correction in these published columns.
Each pair must have display ΔE 2000 mean < 1 and p99 < 3. Also screen for
more than 5 percentage points of dim-ring chroma change, against the exact
pre-gate chroma scale, and more than 1 native pixel of change in any railing
gap’s full width at half depth. These flag tint changes and gaps a passing
whole-crop average could hide. Reuse the Step 12 shadow guards relative to
exact Step 13 as diagnostic flags (0.05 percentage points of dark/bright
clump area or 5% extra broad/fine chroma). They are not new acceptance limits.

## Math

All radii are square (maximum of absolute x and y), in packed Bayer cells.
Use the exact Step 13 costs, weights and centre sample in the near square
(`R = 10` or `12`). Keep a frame-aligned four-channel coarse lattice,
one coarse cell per 2 × 2 packed cells. For each phase compute
`P2 = avg2(P)`, `Vavg = avg2(V)`, `V2 = Vavg / 4`, and `B2 = avg2(B)`
using the original fine variance and pilot. The far pass uses 3 × 3 coarse
patches, the original excess-over-2 and strengths, and the pilot gate with
the same deadzone and strength. Each coarse offset represents twice its
displacement, so the pilot correlation uses sigma 1.5 coarse cells instead
of 3 full-packed cells. The pilot noise uses `Vavg * sum(k2²)²` with
`k2 = k * [½, ½]` (convolution of the 19-tap fine Gaussian and the
two-tap average), because adjacent fine pilot measurements share noise.

Each fine offset outside the near square and inside the original square
splits its area between the nearest even coordinates, half per neighbouring
representative on an odd axis. Multiply the far sample's weight by the mass
of its representative. This gives 4 on interior cells and fractional
weights at the two square boundaries, preserving total outer area without
double-counting offset mass at the cut. It does not preserve the individual
sample weights. The far accumulator has no separate centre sample.

Lift the far numerator and denominator independently from coarse cell
centres. Use bilinear spatial weights times the Step 13 mean-phase soft
pilot gate, comparing fine `B` to neighbouring `B2`. Normalize those weights
over in-bounds neighbours. For this fine/coarse pilot comparison use the
pair-average local raw variance times the squared energy of the difference
of the overlapping Gaussian kernels, so shared noise cancels rather than
being treated as independent. Then add the lifted statistics to the exact
near numerators and denominators before dividing. **A** does this for colour
and luminance. **B** does it only for colour and uses the exact near
luminance mean. Apply the same neutral-axis luminance projection and
original Step 13 tail and gates to both.

Area accounting is exact for nominal offsets, not a claim of identical
spatial support. Coarse samples average neighbours, coarse patches are
twice as wide, and lifting mixes adjacent coarse queries. The crop
comparison includes these changes. The estimate for 42 MP on the MacBook
Neo is `12.8–16 s × (N_near + N_far / 4) / 3720`. It excludes downsampling,
upsampling, tile overhead and everything outside NLM. B could omit far
luminance arithmetic, which this offset/pixel model does not price.

## What to look at

**Keep exact Step 13.** Every version passed just the face and cheek, both
with either gate. The other seven crops missed. No variant was adopted and
no optional C was run. Changing the radius from 10 to 12 helped slightly
but did not change which crops passed.

| Candidate | Pairs inside both limits | Worst mean ΔE | Worst p99 ΔE | 42 MP Neo NLM estimate |
| --- | ---: | ---: | ---: | ---: |
| A10 | 4 / 18 | 3.43 | 19.96 | 2.27–2.84 s |
| B10 | 4 / 18 | 4.75 | 20.33 | 2.27–2.84 s |
| A12 | 4 / 18 | 3.27 | 19.57 | 2.87–3.59 s |
| B12 | 4 / 18 | 4.10 | 18.39 | 2.87–3.59 s |

The worst p99 in all four cases is the gentle-gate Sony dim ring. The red
does not vanish. On the original ring patch, exact Step 13 keeps 1.1% of
its pre-gate chroma with the full gate and 30.7% with the gentle gate.
The variants span 1.1–4.0% and 31.0–33.0%. The similar average tint hides
a clear texture change. Both A columns soften the ring and its surroundings.
Both B columns have darker, more obvious patches across the same ring.
A12 has the lowest worst mean and B12 the lowest worst p99, but neither
comes close to passing.

At the railing, A10 and A12 keep the widths of the four gaps within 0.6 px
of exact Step 13. B10 closes each of them by 4.2–8.7 px and B12 by
4.7–9.7 px. On the lifted Sony body and around the red T, A10 and A12 look
smoother than the reference. Both leave roughly 27–28% less fine brightness
variation in the flat Sony body measurements. B10 and B12 retain that
fine variation but make the darker clumps more visible. On the lifted
Canon shadow, dark/bright clump areas are 0.42%/0.42% for exact Step 13,
up to 0.01%/0.02% for A10 and A12, and 0.75%/0.72% (B10) or
0.57%/0.60% (B12). The full-gate B columns also leave more broad colour
in the Canon shadow. See the crop sheet and metrics for the two broad
chroma bands relative to DxO and the individual railing gaps.

The search evaluates 440 fine and 880 quarter-resolution offsets at
radius 10, or 624 fine and 840 quarter-resolution offsets at radius 12.
That is 17.7% or 22.4% of the exact offset-pixel work. The time column
is an estimate, not measured GPU speed or a promise about whole-photo load.

## Reproduce and verify

From the Git root, with the existing Step 15a CPU reference capture in
`codebase/output/step15-baseline/`, the published Step 13 sheet and the
registered DxO references available:

```sh
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1
codebase/.venv/bin/python -B prototypes/high-iso-denoise/step18-multires/run_multires.py
codebase/.venv/bin/python -B prototypes/high-iso-denoise/step18-multires/check_multires.py --review codebase/output/review/high-iso-denoise/step18-multires
```

If the CPU capture has been cleaned, run
`prototypes/high-iso-denoise/step15-baseline/make_reference.py` first with
the same interpreter. It is the existing reference generator, not a
Step 18 variant. The original nine DxO panels and both exact Step 13 gates
matched the published pixels. The first crop also replayed the exact NLM,
pre-gate image and gate guide bit for bit from the cached Bayer input.
Five synthetic checks passed. Verified 99 native PNGs across 108 review
panels. The first run exposed and fixed the older shadow scorer’s
requirement for a named grain reference. No Step 18 GPU or Electron runs.
App fast suites were grouped on the shared checkout, not duplicated by
this offline prototype. Kept only the review PNGs, page and metrics.
