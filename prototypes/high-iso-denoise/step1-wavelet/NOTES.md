# Step 1 wavelet prototype

- Read the overnight briefs and diagnostic receipts. The checkout matches its upstream and has the v0.9.4 desktop version. The starting scratch total was 29.5 GB.
- Verified the equal RGB brightness axis, scale-shrinking Wiener windows, extrapolated coarse factors and unweighted grain fit in the app code. The CPU renderer computes the Evenness shift in the wavelet, estimates both colour corrections from the unshifted result and adds the shift last. Use that sequence for all primary comparisons.
- Use neutral SDR across four RAWs. Astra's saved-grade replay applies only to one image, uses a separate grade and differs from the screenshot while the native render was still loading. Keep the screenshot controls as a dedicated pair.
- Render on the MacBook Neo with one serial CPU lane. Treat a filtering time difference within 5% as run-to-run noise. Timing estimates will exclude decoding and export and show setup and fits separately.
- Run the offline generation and inspect the sheets, then record the gates and compare against Gemini's legacy settings and fixed-decay recipe.
- Implemented the Y-exact analysis/inverse, two window sizes, split-lattice coarse measurements, the fixed-decay diagnostic and noise-normalised fit. Coarse calibration uses RMS on the stock flat blocks and corrects finite-block median bias with deterministic white noise.
- The first synthetic check caught the RGB reconstruction's inverse orientation. Corrected it and restarted the image run. The current synthetic check passes bit-for-bit against the shipping tile, agrees within 2e-6 on padded Small/Large crops and keeps chroma-only signed luminance within 2e-7.
- Node fast suite passed 1,911, with one skipped. Python fast suite is running. Offline-only work excludes GPU and Electron.

## Reproduce

From the Git root, run `codebase/.venv/bin/python -B prototypes/high-iso-denoise/step1-wavelet/run.py`. It reads the curated RAWs, DxO TIFFs and Astra handoff next to the checkout. The `--photos`, `--refs`, `--handoff` and `--output` options support other locations. It writes the index, labelled PNGs and per-variant JSON receipts into `codebase/output/review/high-iso-denoise/step1-wavelet/`.

Crops come from the repository's Steve areas. The DxO TIFF decode and detail projection follow Astra's `targets.py` and `detail_probe.py`. Canon mark locations and reference shifts come from Astra's `smooth.json` and `targets.json`. The 305% review uses a native inset around the upper blue S, its smooth plate and adjacent texture.

- Both repository fast suites completed. Node passed 1,911 (1 skipped). Python passed 5,514 parallel and 52 serial (129 skipped in the parallel phase and one non-failing unexpected pass in the serial phase).
- Reviewed the native blue S and the 305% inset plus the Canon shadow and railing difference. The combined candidate reduces visible mottling. The railing outline is visible in the amplified difference.
- The first complete image run found a NumPy integer at JSON write-out. Converted the underlying mark readings to Python numbers and added validation after each photo. The final clean run writes the individually named panels and repeats timing with the fast suites finished.

## Results

- The measured-coarse combination at default settings reduced wavelet-only fine / broad shadow colour by 33% / 68% on the Sony body and 18% / 51% on the Canon background (full measurements in the review JSON). After the colour passes, the corresponding reductions were 17% / 47% and 10% / 34%. The combined smooth default dropped Canon brightness / colour mark counts from 16 / 15 to 6 / 8.
- The fixed-decay replay at the screenshot strengths reproduced the broad shadow colour result closely. Canon legacy smooth reproduced Gemini's baseline 24 / 25 marks. The replay produced 16 / 16 above twice local grain at the wavelet and 17 / 16 with colour cleanup, against Gemini's 14 / 21 and 17 / 18. The reproduced red T and railing detail was 75% and 83%, below Gemini's 94% and 97%.
- At default strengths, detail retention with the combination was 92% blue S, 68% red T, 94% Canon face and 31% railing. The removed-signal panels show structure around the S and along the railing. The portrait loses some lash contrast. Coarse measurement alone reduced broad colour 36% Sony and 31% Canon, with 56% railing retention. The luminance basis alone kept at least 94% of measured detail and slightly increased shadow colour variation.
- Signed shadow means shifted -0.27% Sony and +0.47% Canon with the combined smooth version. Skin ΔE2000 mean/p95 reached 0.66/1.65 Canon and 1.19/3.01 Sony. Flame core stayed above 2.08 Y and lost 0.82%. The 12 sampled booth lights lost more than 2%, with a worst change of -5.89%.
- In the Canon default fit, variance weighting reduced the fine/coarse offsets from 0.833/0.945 to 0.549/0.873, while measured wavelength rose 8.04 → 8.92 px. The combined smooth wavelength was 7.47 px. Sony default offsets were 0.183/0.438 before and 0.162/0.388 after weighting.
- MacBook Neo serial padded crops. Added filtering time extrapolates to +3.8–5.3 s at 18 MP and +8.9–12.3 s at 42 MP including colour. The larger halo and wavelet changes increased wavelet-only time 24–27%. Peak process RSS was 1,543 MiB. The combined setting fails the detail, skin, booth-light and grain-length screens.
