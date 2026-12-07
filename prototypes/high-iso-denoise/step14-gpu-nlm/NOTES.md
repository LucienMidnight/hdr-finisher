# Step 14 — Exact Step 13 Bayer NLM in WebGPU

Research only. No app integration or changes to approved Denoise output. This
isolates NLM and its Gaussian guides, not row correction, demosaicing, grain,
edge/speck cleanup, shadow chroma, or any other Grade or export work.

## Layout

Both kernels keep all 3,720 offsets in CPU order and accumulate the two means
in float32 with the self sample already included. The common preparation uses
17 taps at σ=2 (OpenCV float auto size) and 19 taps at σ=3, both separable.
The variance uses the clipped guide, while the fine and pilot comparisons
preserve signed RAW samples. For a patch tap at the real frame edge, reflect
the reference position before shifting the candidate. Internal tile edges
never reflect.

Each submission prepares a reusable tile atlas (31 packed cells of prepared
halo, up to 40 of source halo) in two dispatches, then filters the core in a
third. The minimal raw halo for used samples is 39 cells. The wider Gaussian
computes the outer ring as well to simplify the atlas. Full-size input and
output use RGBA32F textures, avoiding the default 128 MiB storage-buffer
binding limit. Tile scratch gets reused after each queue drain.

- **Staged** (Astra) uses 16×8 outputs per workgroup. It batches six adjacent x
  offsets, sharing candidate P/V/B samples and 3×3 fine distances in 14,368
  bytes of workgroup storage. Computes the projected luminance directly.
- **Direct** (Neon) uses 16×16 lanes with a distance halo, giving 14×14 outputs.
  It batches four adjacent x offsets, sharing 4,096 bytes of fine distances.
  Candidate P/V/B loads rely on texture caching. No subgroup dependency.

## Reproduce

Run this from `codebase` on the Mac. The driver reads the provided
`output/step14-gpu-nlm/reference-DSC00786-192.npz` by default.

```sh
HDR_FINISHER_ELECTRON_WINDOW_SIZE=1408x794 .venv/bin/python tools/gpu-run-lock.py \
  --label step14-gpu-nlm -- node tests/run-in-electron.js \
  ../prototypes/high-iso-denoise/step14-gpu-nlm/benchmark.cjs --timing-on-parity-failure
```

Run `make_reference.py` from the repository root to regenerate the fixture
with the CPU prototype. Use `--reference=<path>` for another 192×192 NPZ.
`--parity-only`, `--viewport-only` and `--variant=direct|staged` narrow the
benchmark. `--variant=staged-compensated` selects the optional numeric check.
Both layouts must pass on the 192×192 Sony tile and a sub-rectangle
of it, with real tile seams. The limits are max ≤0.001 DN and p99.9 ≤0.0001 DN
per packed channel, to allow float32 evaluation and accumulation rounding
without masking a meaningful DN difference. The timing override prints
diagnostic times after a miss and still returns failure.

The driver times submit → `onSubmittedWorkDone` for each tile, including
both Gaussian dispatches. Summed queue time and tiled wall time exclude
pipeline compilation, input upload/generation, and readback. Synthetic
timing uses fixed signed noise. Reported memory counts allocated GPU
texture/buffer payloads, not driver overhead or whole-app memory.

## Dec 7, 2026 — MacBook Neo, A18 Pro, 8 GB, Apple Metal WebGPU

| Layout | 704×397 core, three runs | 42 MP, 2660×3984 packed | 50 MP, 2892×4330 packed |
|---|---:|---:|---:|
| Staged | 0.272–0.306 s | 12.807 s | 15.471 s |
| Direct | 0.578–0.640 s | 22.516 s | 26.242 s |

Each layout used 224×224 packed macro-tiles, one command buffer in flight.
The viewport submitted eight tiles, the 42 MP frame 216, and the 50 MP frame
260. Longest tile was 83 ms staged and 148 ms direct across all timing cases.
Wall time was within 11 ms of summed queue time. Peak GPU resource payload
was 16.4 MiB for the viewport, 329.8 MiB for 42 MP and 388.6 MiB for 50 MP.
The viewport had 40 additional raw cells on each side of the core.

Both layouts missed the CPU gate after matching the Gaussian and projection
operation order. For the complete tile, max was 0.001099 DN and p99.9 was
0.000549 DN. The interior rectangle had the same max and 0.000610 DN p99.9.
The CPU re-run reproduced the original fixture exactly. No device loss or
fallback. The timing result is diagnostic, not qualification to ship.

Substituting a plain float32 3×3 sum for OpenCV's
normalized box on the CPU alone moved p99.9 by 0.000488 DN. A staged GPU
variant keeping the box summation residual passed the max limit (0.000854
DN), but not p99.9 (0.000610 DN). Its viewport took 0.385–0.480 s across
three runs. No full-frame run was needed for that slower, non-passing variant.

**Decision.** Staging candidates beat direct texture loads. The 42 MP result
landed between the advisors' 5–9 s and 26–93 s estimates. Full-frame NLM alone
misses the 10-second whole-action target, before decoding or downstream work.
The viewport has headroom, but do not integrate either path until parity is
resolved. No search offsets or weights were pruned.

Validation covered the locked Electron runs above and both fast suites.
Node passed 1,912 tests on the final run (one skipped). The initial run saw
one lens-bounds assertion in the concurrently edited Fine Grain tests, which
passed after that work was corrected. Python passed 5,514 parallel and 52
serial tests (129 skipped, one unexpected pass). Scratch stayed at 30.4 GB.
