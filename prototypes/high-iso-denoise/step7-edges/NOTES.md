# Step 7 — cleaner colour edges

Offline CPU study on the MacBook Neo. Compare the three edge changes with
Step 5's smooth base and current Clean Grain at Evenness 100. Use one RAW
and one developed frame at a time, with aligned padded crops and separate
full-frame scene fits for stock and clamped AHD. Report CPU differences
within 5% of the stock stage as timing noise, consistent with Step 5.
Starting scratch was 29.9 GB.

## Reproduce

From the Git root:

```sh
codebase/.venv/bin/python -B prototypes/high-iso-denoise/step7-edges/check.py
codebase/.venv/bin/python -B prototypes/high-iso-denoise/step7-edges/run_edges.py
```

Open `codebase/output/review/high-iso-denoise/step7-edges/index.html`.
It links the labelled PNG sheets and `metrics.json`. Use `--photos`,
`--refs`, `--handoff` or `--output` to supply another location.
Use `--no-timing` if another CPU-heavy job is running. The temporary C
libraries are removed when the run exits. Photos are read in place.

The L2 chroma gain floor reaches 0.90 with the joint power ramp from 10
to 24. L0 and L1 retain stock gains. The R/B clamp ramps with the local
colour-difference step from 1.5 to 4 fitted noise standard deviations, up to
85% of the overshoot. Green peaks or troughs on both sides of a native
axis reduce the clamp. The weight fades from 80% to 95% of RAW white level
to preserve near-clipped highlights.
After that change each photo gets a fresh scene-noise fit. The neutral
subtraction projects only the L2–L4 chroma deltas and uses the same joint
edge mask, smoothed on the half grid. All columns use neutral SDR with
lens correction off for HDR Finisher, and separately lifted references.

The focused check passed stock C and wavelet identity, signed Bayer
samples, borders and strip seams, one- and two-pixel stroke preservation,
low-SNR bypass, projection and padded crop agreement. The first whole
review stopped at a Canon mark on the flame crop. The mark lookup now
includes highlight crops, and the report module has a distinct import name.
The initial clamp barely changed the blue edge and dimmed a sampled flame
core by 3.7%. The revised gate held that highlight at +0.7% versus current
in the targeted replay, with negligible change to the finished blue edge.

## MacBook Neo results

- **Blue S.** Keeping L2 chroma narrowed the colour transition from 6.75
  to 6.20 px. All three changes reached 6.19 px, with 17% less B−R halo
  and 20% less G−R teal on the lower-right rim. DxO reached 4.79 px.
  The combined edge looks a little narrower and less teal at 305%.
  DxO still has a cleaner outline. The blue fringe remains visible.
- **Rim and clamp.** Zero-Y alone raised rim Y from 17.1% to 21.4% above
  its background. The combined result was 21.3% versus DxO's 35.8%.
  The clamp alone left width at 6.75 px and changed the finished teal
  measure by less than 1%. Its raw teal measure increased from 0.0227
  to 0.0245. This weighted clamp did not reproduce Neon's improvement
  from the unconditional clamp.
- **Shadows and skin.** The combined Sony shadow moved from 0.0003634 to
  0.0003656 fine-Y RMS and from 1.92% to 2.06% negative Y. Signed mean Y
  stayed within 0.33% of current on both shadows. Pits and broad mottling
  persist at 305%. Canon's 38 marks above twice the local grain moved
  from 15 brightness / 13 colour on base to 16 / 14 combined. Mean-region
  skin ΔE2000 versus base was 0.032 Canon and 0.021 Sony. The blurred
  pixel p95 versus current was 1.24 and 1.60, outside the 1.0 screen.
  The base already measured 1.15 and 1.67.
- **Detail and lights.** The combined red T* core R−G was 1.636 versus
  1.633 on base at the same lift. ISO 200 text retained 99.7% of base
  gradient. The four registered detail probes retained 98.2–99.9% of
  the base's projected brightness gradients. Red T*, Canon face and
  railing still fell below 94% of current on that diagnostic. The
  railing's grain contributes strongly to that score. The brightest
  sampled flame and worst booth cores moved +0.74% and −1.42% versus
  current, within the 2% dimming screen.
- **CPU and memory.** Paired native strips put the clamp at about
  +0.68–0.69 s for 18 MP and +1.58–1.61 s for 42 MP, roughly doubling
  the signed AHD stage. L2 keep alone and zero-Y alone were inside the
  5% timing band for both wavelet samples. Both together measured
  +2.3% on Sony and +6.4% on Canon. The paired medians scale to roughly
  +0.51–1.09 s at 18 MP and +1.19–2.54 s at 42 MP. These are serial
  padded-tile and strip estimates from the prototype. The Sony timing
  overlapped the end of the fast Python suite. Process RSS peaked at
  1,697 MiB. Final total scratch was 30.0 GB.

The final run produced all 12 sheets. Verified all 83 labelled panels,
native sizes, exact nearest-neighbour zooms and agreement with the Step 5
current and base measurements. Node passed 1,911 with one skip. Python
passed 5,514 parallel and 52 serial, with 129 parallel skips and one
non-failing unexpected serial pass. This is an offline CPU prototype.
