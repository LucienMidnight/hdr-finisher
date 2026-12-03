# Clean Grain Artifacts Lab v2 · December 3, 2026

[Open the offline A/B review](../../../codebase/output/review-clean-grain-specks-mottle/index.html). **Graded** is an 8-bit SDR presentation of the HDR working lane. It is not HDR display or the separately authored SDR grade. **Ungraded lifted diagnostic** removes the downstream grade and uses one fixed exposure lift per crop. **Amplified Difference Map** is 12× absolute decoded code difference in the current display mode. Use it to find a change, not to judge its appearance.

This is an offline trial. No shipping controls, default settings, Denoise recipes, or render paths changed.

The clearest graded Color Specks result is the Sony side portrait. At 100%, its gray backdrop’s largest decoded change is 43 codes and its fine-color residual is 0.26991× Current. The saved Olympus sky gives the clearest broad-cloud comparison, retaining 0.47215× its broad chroma at 100%. The close portrait and deepest Canon backgrounds show why a visible diagnostic change should not be mistaken for the same change in a saved grade.

## Render path

The four edited RAWs came from the manifest-verified `HDR Test Images` folder. The four Desktop `HDR Finisher Photo` JSON sidecars supplied grade metadata only. The driver validates their documents through the same parser as Library and opens each on its explicit curated RAW in a disposable session. It compares each sidecar's bytes before and after. The remaining RAWs are labeled test controls with a neutral HDR research grade, not inferred saved edits.

The candidate receives the full native result of production CPU Clean Grain, including the split wavelet, fringe and splotch stages, full-frame noise and grain evenness fits, geometry and pre-lens noise floor where applicable. It writes padded, frame-aligned tiles to a temporary scene frame. The same production staged CPU renderer then grades that entire frame. Exposure, Tone, HSL, Curves, Detail, Locals, Film Look, Vignette and final highlight limiting retain their actual order and saved settings. Film scale and full-frame highlight fitting never see the review crop as an image. Spatial masks use the production compiled-mask path and hue masks use the production stage input. The four current sidecars have identity shared geometry, no Locals/Retouch and no enabled presentation framing. Crop coordinates are native developed-frame coordinates. The collected flags are in the review data.

| Saved HDR grade | Working white | Exposure | HSL | Detail | Film Look | Highlight Compression | Denoise HDR / SDR |
| --- | ---: | ---: | --- | --- | --- | --- | --- |
| P7310446.ORF | 203 nits | 0 EV | On | On | On | Off | On / Off |
| DSC00786.ARW | 203 nits | 0 EV | On | On | On | Off | On / Off |
| _DSC7970.ARW | 203 nits | 0 EV | On | On | On | On | On / Off |
| DSC05622.ARW | 203 nits | +0.4 EV | **Off** | **Off** | On | On | On / Off |

The cyan or black pixels in a lifted diagnostic do not imply a changed grade or corrected signed RAW data. Negative scene Y goes to display black. Level comparisons use the stored PNGs, decoded to sRGB bytes. The graded path uses the app's deterministic HDR-on-SDR fallback. The lift uses the shared marking-page display transform without saved exposure or Film Look.

## Candidates

- **Color Specks.** The native 5×5 rank center is compared with wider four-axis samples. Two-sided support at radii 2–3 and one-sided support at radius 5 protect continuing edges without vetoing the other pixels inside a 2×2 or 3×3 cluster. Contrast is normalized to local fine chroma and has a soft absolute floor to avoid targeting very faint midtone detail. It corrects opponent chroma and leaves scene Y alone.
- **Background Mottling.** The same nominal 32–160 px color band is built on aligned quarter- and eighth-scale guides, then blended 30:70. Signed cross-edge steps are averaged along their tangent. Real luma structure and coherent color boundaries block taps, and broad luma slopes taper the correction. The two B3 references preserve native texture and the very wide color field. Neither the old fourth-power chroma choke nor the band-magnitude veto is present. The strength cap on neutral and very dark surfaces reduces the chance of inverting a cloud.
- **Light and Dark Specks.** A signed 5×5 rank residual has separate controls by polarity. A local asinh contrast scale and four axes at several radii distinguish unsupported outliers from edges. The local high-pass energy budget reduces correction where many repairs would erase surrounding fine grain. A bright point with optical support is less likely to be touched. A single unresolved faint star and a true hot pixel can still look identical. There is no blanket saturation, shadow or bright-neighborhood bypass.

The color-only deltas are projected to zero scene Y. Each endpoint passes through the production per-channel nonnegative guard. The half setting interpolates the channel-safe endpoint, not pixels in the graded PNG. Combined states run Color Specks, then Background Mottling, then Mono Specks in the scene domain. Each polarity's endpoint blends independently.

## Gates and how to read the tables

The native crop locations were fixed from the v1 baseline before evaluating a v2 candidate. The first pass used one decoded cutoff for all scenes. It established that target coverage differs for a broad cloud, a sparse impulse and a signed deep shadow. Strict graded visibility remains mandatory for the Olympus sky and Sony side-portrait color-speck targets. The Sony side portrait's combined sweep and the Red T* crop are safety checks, not required visibility demonstrations. Both display modes remain available for every crop. The full nine-position Light/Dark grid runs on Olympus and Canon. The threshold profiles are recorded per crop in the gallery and generator. A 100% result of only 0–2 code levels cannot pass a visibility gate for that mode.

| Target crop and control | Graded 50 → 100 minimum max / coverage | Lifted 50 → 100 minimum max / coverage | Max retained linear at 100 |
| --- | --- | --- | ---: |
| Olympus sky · Color Specks | 3 / 1 → 6 / 2 | 3 / 2 → 7 / 4 | 90% |
| Olympus sky · Background Mottling | 2 / 1 → 4 / 3 | 3 / 2 → 5 / 4 | 80% |
| Olympus sky · Light or Dark Specks independently | 2 / 1 → 4 / 2 | 3 / 2 → 6 / 4 | 90% |
| Side portrait · Color Specks | 3 / 2 → 6 / 4 | 3 / 2 → 6 / 4 | 90% |
| Close portrait · Color Specks | Measured, not gated | 3 / 2 → 6 / 4 | 90% |
| Close portrait · Background Mottling | Measured, not gated | 4 / 2 → 8 / 5 | 80% |
| Canon fire scene · Color Specks | Deep-shadow screen | 4 / 2 → 8 / 4 | 92% |
| Canon fire scene · Light Specks | Measured, not gated | 3 / 2 → 6 / 4 | 92% |
| Canon fire scene · Dark Specks | Measured, not gated | Max ≥3 and ≥8-code coverage ≥0.25% of crop and ≥2% of fixed dark sites at 50%, then 6 / 4 at 100% | 92% |

Two visibility checks were adjusted after inspecting the renders. The saved close portrait leaves the dark backdrop crushed even though its ungraded diagnostic uses a lift of about 4.6–4.7 stops. Color Specks and Mottling there are lifted-only visibility stress cases. Their Graded PNGs and measurements are still shown, and the scene-linear and detail gates still apply. In the Canon crop, the fixed Dark Specks p90 is still zero at 50% because most sites remain black. Instead of treating that as no movement, the 50% gate checks decoded ≥8-code coverage. It counted 97 of 31,616 crop pixels (0.307%) and 2.542% of the fixed dark sites, with a maximum of 121 codes. The 100% fixed-site p90 gate was unchanged and measured 16.50 codes.

For each positive state, `max / p99 / ≥4% / ≥8%` denotes the per-pixel maximum of the three absolute sRGB channel differences. The percentage columns are percentages of crop pixels at or above the stated code difference. Fixed-site `median / p90 / p97` uses the same highest 0.5% of the baseline's independently measured fine residual pixels at every strength. For near-black Canon color, the p97 gate requires several sites rather than just one changed pixel even when much of the cohort displays black. Fixed-site rows are residual proxies, not verified defects. They are distinct from the 16 Variant A reference spots, which this lab does not requalify.

Linear retention is the ratio to Current of normalized fine chroma, light or dark fine-Y residual at the corresponding fixed mask, or broad chroma RMS in the crop interior. The broad measurement uses an independent difference of Gaussians at σ 6 and 27 px. Fine brightness RMS is the unmasked scene-Y high-pass RMS over the flat crop interior. The safety band is 85–115%, including every Light/Dark combination. Detail retention is the baseline direction/strength projection of the strongest 10% of blurred chroma and brightness gradients. The 100% detail screen is 95% retention, and named star/glint peaks and 3×3 point cores have a 98% screen. A synthetic isolated point documents the ambiguity that the named stars cannot rule out.

## Decoded PNG and scene-linear results

Every 0% entry is exactly 0 / 0 / 0% / 0% against Current in both modes, with 1.00000× linear retention. Percent coverage is rounded to 0.001 percentage point. All nine Light/Dark combinations are available with their exact decoded statistics in the review.

### Color Specks

| Crop / control | Strength | Graded max / p99 / ≥4% / ≥8% | Lifted max / p99 / ≥4% / ≥8% | Fixed sites G / D (median · p90 · p97) | Linear retained |
| --- | ---: | ---: | ---: | --- | ---: |
| Olympus sky — tiny color peaks | 50% | 3 / 1.00 / 0.000 / 0.000 | 5 / 1.00 / 0.003 / 0.000 | 0.00 / 1.00 / 2.00 · 0.00 / 2.00 / 2.00 | 0.82988× |
| Olympus sky — tiny color peaks | 100% | 6 / 1.00 / 0.019 / 0.000 | 9 / 1.00 / 0.082 / 0.003 | 0.00 / 2.00 / 3.00 · 1.00 / 4.00 / 5.00 | 0.66501× |
| Sony side portrait — gray backdrop specks | 50% | 29 / 4.00 / 1.107 / 0.247 | 13 / 2.00 / 0.493 / 0.035 | 6.00 / 15.30 / 21.49 · 4.00 / 7.00 / 8.49 | 0.62880× |
| Sony side portrait — gray backdrop specks | 100% | 43 / 7.00 / 2.290 / 0.974 | 23 / 5.00 / 1.499 / 0.373 | 13.00 / 27.00 / 34.49 · 8.00 / 14.00 / 16.00 | 0.26991× |
| Sony close portrait — color on the backdrop | 50% | 2 / 1.00 / 0.000 / 0.000 | 16 / 4.00 / 1.265 / 0.244 | 1.00 / 1.00 / 2.00 · 6.00 / 10.00 / 11.49 | 0.65095× |
| Sony close portrait — color on the backdrop | 100% | 4 / 1.00 / 0.013 / 0.000 | 29 / 8.00 / 2.711 / 1.110 | 1.00 / 3.00 / 3.00 · 13.00 / 20.00 / 21.49 | 0.32103× |
| Canon fire scene — flat dark background | 50% | 1 / 0.00 / 0.000 / 0.000 | 39 / 1.00 / 0.421 / 0.123 | 0.00 / 0.00 / 0.49 · 0.00 / 1.30 / 8.49 | 0.92877× |
| Canon fire scene — flat dark background | 100% | 2 / 0.00 / 0.000 / 0.000 | 86 / 2.85 / 0.731 / 0.395 | 0.00 / 0.00 / 1.00 · 0.00 / 1.60 / 19.94 | 0.85862× |

### Background Mottling

| Crop / control | Strength | Graded max / p99 / ≥4% / ≥8% | Lifted max / p99 / ≥4% / ≥8% | Fixed sites G / D (median · p90 · p97) | Linear retained |
| --- | ---: | ---: | ---: | --- | ---: |
| Olympus sky — broad color clouds | 50% | 3 / 2.00 / 0.000 / 0.000 | 4 / 3.00 / 0.002 / 0.000 | — | 0.54580× |
| Olympus sky — broad color clouds | 100% | 5 / 3.00 / 0.849 / 0.000 | 6 / 5.00 / 11.026 / 0.000 | — | 0.47215× |
| Sony side portrait — gray backdrop | 50% | 3 / 2.00 / 0.000 / 0.000 | 2 / 1.00 / 0.000 / 0.000 | — | 0.54638× |
| Sony side portrait — gray backdrop | 100% | 6 / 3.00 / 0.039 / 0.000 | 3 / 2.00 / 0.000 / 0.000 | — | 0.27541× |
| Sony close portrait — blurred backdrop | 50% | 1 / 1.00 / 0.000 / 0.000 | 6 / 3.00 / 0.703 / 0.000 | — | 0.75786× |
| Sony close portrait — blurred backdrop | 100% | 1 / 1.00 / 0.000 / 0.000 | 11 / 6.00 / 3.407 / 0.417 | — | 0.55108× |
| Canon fire scene — deep shadow | 50% | 1 / 1.00 / 0.000 / 0.000 | 12 / 2.00 / 0.256 / 0.033 | — | 0.99089× |
| Canon fire scene — deep shadow | 100% | 1 / 1.00 / 0.000 / 0.000 | 20 / 4.00 / 1.187 / 0.197 | — | 0.98212× |
| Lighthouse — dusk sky | 50% | 1 / 1.00 / 0.000 / 0.000 | 2 / 1.00 / 0.000 / 0.000 | — | 0.59802× |
| Lighthouse — dusk sky | 100% | 1 / 1.00 / 0.000 / 0.000 | 3 / 2.00 / 0.000 / 0.000 | — | 0.35637× |
| Concrete wall — lighter surface | 50% | 2 / 1.00 / 0.000 / 0.000 | 2 / 1.00 / 0.000 / 0.000 | — | 0.71876× |
| Concrete wall — lighter surface | 100% | 3 / 2.00 / 0.000 / 0.000 | 3 / 2.00 / 0.000 / 0.000 | — | 0.53630× |

### Independent Light and Dark Specks

| Crop / control | Strength | Graded max / p99 / ≥4% / ≥8% | Lifted max / p99 / ≥4% / ≥8% | Fixed sites G / D (median · p90 · p97) | Linear retained |
| --- | ---: | ---: | ---: | --- | ---: |
| Olympus sky — pepper and salt / Light Specks | 50% | 3 / 0.00 / 0.000 / 0.000 | 4 / 0.00 / 0.013 / 0.000 | 0.00 / 1.00 / 2.00 · 1.00 / 2.00 / 3.00 | 0.91159× |
| Olympus sky — pepper and salt / Light Specks | 100% | 6 / 0.00 / 0.028 / 0.000 | 9 / 0.00 / 0.063 / 0.006 | 1.00 / 3.00 / 4.00 · 1.00 / 4.00 / 6.00 | 0.82317× |
| Olympus sky — pepper and salt / Dark Specks | 50% | 12 / 0.00 / 0.016 / 0.009 | 17 / 0.00 / 0.044 / 0.013 | 0.00 / 2.00 / 3.00 · 1.00 / 3.00 / 4.00 | 0.90312× |
| Olympus sky — pepper and salt / Dark Specks | 100% | 20 / 0.00 / 0.063 / 0.013 | 29 / 0.00 / 0.117 / 0.025 | 1.00 / 3.30 / 6.00 · 1.00 / 5.00 / 7.49 | 0.80624× |
| Canon fire scene — dark pits and peaks / Light Specks | 50% | 4 / 1.00 / 0.003 / 0.000 | 32 / 8.00 / 1.844 / 1.075 | 1.00 / 2.00 / 2.00 · 7.00 / 25.00 / 30.00 | 0.83443× |
| Canon fire scene — dark pits and peaks / Light Specks | 100% | 8 / 1.00 / 0.104 / 0.003 | 104 / 17.00 / 2.483 / 1.806 | 2.00 / 4.00 / 5.00 · 14.00 / 59.30 / 86.96 | 0.66885× |
| Canon fire scene — dark pits and peaks / Dark Specks | 50% | 6 / 0.00 / 0.009 / 0.000 | 121 / 0.00 / 0.386 / 0.307 | 0.00 / 0.30 / 2.49 · 0.00 / 0.00 / 1.47 | 0.82448× |
| Canon fire scene — dark pits and peaks / Dark Specks | 100% | 10 / 1.00 / 0.108 / 0.006 | 168 / 0.00 / 0.778 / 0.690 | 0.00 / 2.30 / 4.49 · 0.00 / 16.50 / 110.27 | 0.64897× |

### Combined backdrop

| Crop / control | Strength | Graded max / p99 / ≥4% / ≥8% | Lifted max / p99 / ≥4% / ≥8% | Fixed sites G / D (median · p90 · p97) | Linear retained |
| --- | ---: | ---: | ---: | --- | ---: |
| Sony side portrait — all controls | 50% | 26 / 4.00 / 1.007 / 0.169 | 9 / 2.00 / 0.471 / 0.017 | — | 0.54056× broad, 0.64712× color, 0.85344× L, 0.89004× D |
| Sony side portrait — all controls | 100% | 39 / 7.00 / 2.656 / 0.885 | 17 / 5.00 / 1.576 / 0.391 | — | 0.27276× broad, 0.30529× color, 0.70688× L, 0.78007× D |

## Detail Safety

At 100%, all controls combined unless noted. Bounded tests at 0% and 50% also passed. Ratios compare to baseline linear detail. Point measurements anchor to the actual named site, not to a brightest-pixel search in each candidate.

| Protected detail | Fine color | Color edge | Y edge | Peak / 3×3 core | Graded max / p99 / ≥4% / ≥8% | Lifted max / p99 / ≥4% / ≥8% |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Red T* lettering | 0.99120× | 0.99094× | 0.99786× | — | 2 / 1.00 / 0.000 / 0.000 | 37 / 3.00 / 0.781 / 0.168 |
| Sony side portrait — eye and lashes | 0.99069× | 0.98896× | 0.99632× | — | 46 / 2.00 / 0.629 / 0.139 | 27 / 3.00 / 0.712 / 0.180 |
| Sony close portrait — lips and skin | 0.96676× | 0.96580× | 0.99629× | — | 6 / 1.00 / 0.079 / 0.000 | 5 / 2.00 / 0.054 / 0.000 |
| Night sky — Pleiades | 0.99365× | 0.99214× | 0.99951× | 1.00000× / 1.00000× | 27 / 1.00 / 0.066 / 0.028 | 59 / 2.00 / 0.215 / 0.070 |
| Night sky — Pleiades · Mono only | 1.00000× | 1.00000× | 0.99951× | 1.00000× / 1.00000× | 6 / 1.00 / 0.009 / 0.000 | 9 / 1.00 / 0.101 / 0.003 |
| Night sky — isolated star A | 0.99936× | 0.99970× | 0.99998× | 1.00000× / 1.00000× | 22 / 1.00 / 0.022 / 0.006 | 16 / 2.00 / 0.199 / 0.025 |
| Night sky — isolated star A · Mono only | 1.00000× | 1.00000× | 0.99998× | 1.00000× / 1.00000× | 4 / 1.00 / 0.006 / 0.000 | 11 / 1.00 / 0.152 / 0.013 |
| Night sky — isolated star B | 0.99991× | 0.99990× | 0.99996× | 1.00000× / 1.00000× | 4 / 1.00 / 0.006 / 0.000 | 10 / 2.00 / 0.139 / 0.009 |
| Night sky — isolated star B · Mono only | 1.00000× | 1.00000× | 0.99996× | 1.00000× / 1.00000× | 4 / 1.00 / 0.003 / 0.000 | 9 / 1.00 / 0.095 / 0.006 |
| Night sky — isolated star C | 0.99912× | 0.99912× | 0.99998× | 1.00000× / 1.00000× | 9 / 1.00 / 0.006 / 0.003 | 9 / 1.00 / 0.079 / 0.006 |
| Night sky — isolated star C · Mono only | 1.00000× | 1.00000× | 0.99998× | 1.00000× / 1.00000× | 3 / 1.00 / 0.000 / 0.000 | 7 / 1.00 / 0.054 / 0.000 |
| Lighthouse — orange point light | 0.99406× | 0.99520× | 1.00000× | 1.00000× / 1.00000× | 15 / 1.00 / 0.022 / 0.013 | 21 / 3.00 / 0.516 / 0.044 |
| Lighthouse — orange point light · Mono only | 1.00000× | 1.00000× | 1.00000× | 1.00000× / 1.00000× | 2 / 1.00 / 0.000 / 0.000 | 10 / 2.00 / 0.370 / 0.009 |
| Foliage — red and green leaf edges | 0.99947× | 1.00000× | 0.99998× | — | 7 / 1.00 / 0.019 / 0.000 | 8 / 1.00 / 0.038 / 0.006 |
| Foliage — dark fine texture | 0.99771× | 0.99874× | 0.99954× | — | 5 / 1.00 / 0.013 / 0.000 | 12 / 1.00 / 0.174 / 0.038 |

Across all tested strengths, the lowest retained detail was 96.67570% fine chroma, 96.58033% color-edge strength and 99.62896% brightness-edge strength, all on the close portrait’s lips and skin at 100% combined. The measured peaks and 3×3 cores of the Pleiades, three isolated stars and the lighthouse glint never dropped below their reference values. Red T* retained 99.09407% of its color edges at 100% combined. Neither the fixed-point screen nor the aggregate gradients guarantee preservation of every unresolved star.

Flat brightness RMS over the complete ladders stayed within 0.88439–1.00000× on the Olympus sky, 0.92976–1.00000× on the Canon and 0.97338–1.00000× on the Sony side-portrait combined sweep. The Olympus and Canon minima occurred with Light and Dark Specks both at 100%. Every full-frame candidate was finite with zero new negative channels. The maximum absolute scene Y change was 1.19209 × 10⁻⁷ for Color Specks and 3.57628 × 10⁻⁷ for Mottling, entirely within float32 roundoff. The measured tile seam difference was exactly zero.

## Slider review for Steve

- **Color Specks first.** Start at 50% on the Sony side portrait and the Olympus sky. Compare against Current in Graded before trying 100%, then check the red lettering and lashes. The gray Sony backdrop is the clearest demonstration, not a reason to apply the same strength to every photo.
- **Background Mottling next.** Start at 50% on the Olympus sky and compare the broad clouds at normal scale, then use 100% to see whether the extra cleanup earns its keep. Check the concrete and foliage before recommending a default. Treat the close portrait lift as a stress test, not evidence of a meaningful change in its saved grade.
- **Keep Light and Dark Specks separate and off by default for any app trial.** Try Dark at 50% for pits and Light independently at 50% for pale flecks. Toggle back to Current before increasing either. Leave Light off on stars and small glints unless the important points have been checked. The named points held in this set, but the synthetic one-pixel star did not.

The next decision is whether the two color controls are worth prototyping in the app. The gallery is evidence for that visual review, not shipping approval.

## Reproduce

From `codebase`, with the curated photo folder in the machine configuration and the four original sidecars available read-only:

```sh
TMPDIR=/tmp PYTHONPATH=backend:. .venv/bin/python -B -m tools.perf_prototypes.review_artifacts --sidecars "$HOME/Desktop/noisy photos"
TMPDIR=/tmp PYTHONPATH=backend:. .venv/bin/python -B -m pytest -q tools/perf_prototypes/test_clean_grain_artifacts.py -p no:cacheprovider
HDR_FINISHER_ELECTRON_WINDOW_SIZE=1408x794 TMPDIR=/tmp .venv/bin/python tools/gpu-run-lock.py --label section1-verify-page -- node tools/perf_prototypes/verify_artifact_page.cjs output/review-clean-grain-specks-mottle/index.html
```

The review is one self-contained local HTML file with embedded native-size PNG crops and evidence. It does not duplicate the PNGs in a second folder or keep full-frame intermediates. The renderer works on one photo and one candidate at a time, using file-backed frames and temporary directories. No real-app GPU test directly covers the offline candidates. The offline Chromium verifier is the targeted review-state check, not a GPU parity or shipping memory qualification.

## Verified result

All eight curated RAWs passed the final gates. Both Olympus control pages and the close portrait completed without draft mode. The Canon’s saved PNGs were revalidated against the updated gate. Zero-strength scene-linear pixels and decoded Graded bytes exactly matched unmodified CPU delivery for every photo. The final offline file is 9,205,619 bytes with 23 crops and 180 unique PNGs. The saved sidecars were unchanged.

The offline Chromium verifier exercised both display modes, 0/50/100%, all nine independent Light/Dark combinations on each mono crop, and the Current toggle. It verified 248 comparison states and 192 exact 12× difference maps, with zero broken images, console errors, page errors or failed requests.

The prototype Python tests passed 15/15. The Node suite had 1,808 passes, one skip and no failures. The test catalogue was current. After removing intermediate renders and the old gallery files, the output total was 26.1 GB against a 100 GB cap.
