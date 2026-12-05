# Relative depth trial

This is an offline CPU experiment. It does not change HDR Finisher, saved grades, or the source photos. The trial answers two separate questions: can the depth estimate help isolate an edit, and can it help choose the sharper frame? A relative depth map describes **which surfaces look nearer in one image**, not the physical distance, lens focus distance, depth of field, or amount or cause of blur.

## Decision

**Keep Library peaking. Hold depth as a possible starting point for a user-correctable mask, not an edit-ready selection.** The tested ONNX graph got **18 of 18 clear near/far pairs right**, but **none of five depth masks** met the fixed ±2 EV gate. Adding depth to peaking helped find the near eye in one noisy portrait, but a cheap gradient control did too. It did not help pick a frame from the focus stack. This specific ONNX export also missed the fixed reference-agreement gate. The photographic results describe the pinned graph, not a fully qualified build of the official model.

| Candidate or decision | Result | Recommendation |
| --- | --- | --- |
| Pinned FP32 ONNX export | **Fail** on both parity photos despite identical input tensors. See raw differences below. | **Drop this graph from integration.** If a mask proposal earns a follow-up, re-export from the official weights and replay both parity and photographed cases. |
| Relative ordering and shared cache | **Pass**, 18/18 clear pairs versus ≥90%, across six scenes. Closest clear margin was 0.126 on a normalized 0–1 map. Three intentionally uncertain haze/reflection pairs also ordered as labelled and do not count. Same cached field replayed for Focus and Masks on matched source geometry. | **Advance the cache design only if a photo tool earns it.** Good point ordering is not good edge coverage. |
| Depth alone for focus | On the stairs, the nearest region was a blurred step, not the sharp sign. The same mistake occurs with the near floor vs the far alley sign and the seed head vs the sharp stem. Depth alone makes no supported cross-frame focus prediction. | **Drop**. Do not use depth to report focus distance, depth of field, or frame sharpness. |
| Peaking inside a depth band | 4/5 correct single-frame decisions versus 3/5 for peaking alone, including the correct blank-sky abstention. The improvement was the portrait, where banding excluded noisy backdrop peaks. **0/3** labelled frame choices for either method, both abstained all three times, including the one close comparison. It ties the literal baseline but does not resolve more ambiguous choices. | **Drop from frame choice.** Keep normal Library peaking. |
| Noise-aware gradient control | 4/5 correct single-frame decisions, including the portrait and blank-sky abstention. **2/3** frame choices right, both clear choices. It picked 1660 instead of the pre-labelled 1659 for the close seed-head choice. | **Hold as a cheap control** if frame choice is revisited. One stack does not validate automated frame choice. |
| Soft depth mask, two clicks and invert | **Fail**, 0/5 meet the target/spill screen and native inspection. No honest evidence of a faster acceptable edit than the gradient/brush. This was a fixed-interaction comparison, not a timed editing study. | **Hold only as a coarse mask proposal**. A follow-up would need edge protection and user subtraction, and should repeat the failed cases before testing UI time. |
| Simple mask controls | A hand-placed gradient was cleaner on the lake horizon. The coarse brush most reliably protected the marked interiors. Hue/luma sometimes followed texture boundaries, but selected reflection, noisy pixels or unconnected areas of similar colour. None is certified across all native boundaries. | **Keep current gradient and brush controls**. Don't advance hue/luma here as a replacement or declare the coarse brush a finished mask. |

The focus stack was useful precisely because the two uses disagreed. At 100%, `DSC01661` visibly has sharper stem hairs and a blurred seed head, while the model still assigns its largest depth value to the head. On that clear stem frame choice the band lifted the peaking score from 0.00042 to 0.00159, still below the fixed 0.004 floor. These are abstentions by this scoring recipe, not a claim that the Library UI cannot show those details. On the stair trial, the existing peaks already mark the bright sign and rail. On the noisy portrait, selecting the eye’s depth band improves native region scoring, while ordinary fit-size peaking still shows the eye. No threshold or photographic label was changed after inference.

### Mask evidence at both zoom levels

The numbers are mean target coverage, mean protected coverage, and the 99th-percentile absolute change in the labelled protected areas under a 2 EV test. A clean screen needs ≥90%, ≤0.10 EV at protected p99, **and** no visible leakage at 100%. Percentages describe marked areas, not whole-image accuracy. A–D identities were hidden during the visual pass.

| Case | Depth target / protected mean / protected p99 | A / B / C / D | What the Fit and native images show |
| --- | --- | --- | --- |
| Glass | 100% / 48.9% / 2.00 EV | Depth / Brush / Gradient / Hue-luma | **Worst overall spill.** A recognises the glass profile, but includes the near tabletop and its reflections. The native glass edge changes abruptly. B keeps the table largely intact, although its coarse edge is not exact. |
| Lake horizon | 74.7% / 4.2% / 1.34 EV | Depth / Brush / Gradient / Hue-luma | **Clearest visible veto.** A puts distant sky, ridge and some water in the same range. At 100% the ridge visibly brightens and darkens along with the sky. C and B hold the protected interiors far better. D also changes water. |
| Fog and reflected bank | 100% / 5.9% / 1.21 EV | Brush / Hue-luma / Gradient / Depth | D keeps much of the reflected water darker than B but visibly brightens the bank and trees where only fog was wanted. A protects more pixels but draws an obvious geometric edge across the fog. |
| Portrait hair | 74.5% / 0.0% / 0.00 EV | Brush / Gradient / Depth / Hue-luma | C misses the neck and parts of the shirt, leaves an obvious band under the chin, and draws an offset contour on the noisy hair edge. The protected interior numbers alone would miss these defects. |
| Ferry fence/rail | 100% / 5.0% / 1.97 EV | Hue-luma / Brush / Gradient / Depth | D follows the main rail better than C but also changes a strip of deck. At 100% a stepped line appears along the rail and the near post gets uneven coverage. B is a stronger coarse starting point on this image. |

### Timings and evidence

Windows Ryzen 5 7600, ONNX Runtime **1.22.1**, CPU only, two threads. **Measured under concurrent load, indicative only** for every row. Typical forward pass 1.37 s (range 1.23–2.37 s). Field subtotal from an existing RGB proxy, including preprocessing, validated graph load and writing the cache, was 2.06–6.06 s. RAW/TIFF reading/development is separate. Working-set high water is a 20 ms sample in the reused process, so it can miss shorter spikes and includes decode and resident libraries. Neither model-only scratch nor whole-app peak is established. The first full gallery action also waited on offline package imports. No Mac/Neo, editor interaction, or HDR measurements were made.

| Windows case | Develop and proxy (s) | Model forward (s) | Proxy to cache (s) | Peak working set (MiB) |
| --- | ---: | ---: | ---: | ---: |
| DSC01212 stairs | 3.23 | 1.26 | 3.41 | 599 |
| Weed 1658 | 14.06 | 1.33 | 3.45 | 810 |
| Weed 1659 | 0.45 | 1.62 | 6.06 | 828 |
| Weed 1660 | 2.60 | 2.37 | 4.96 | 785 |
| Weed 1661 | 0.67 | 1.37 | 3.41 | 721 |
| Alley sign | 3.18 | 1.51 | 2.80 | 644 |
| Glass | 3.37 | 1.34 | 2.69 | 645 |
| Lake horizon | 0.59 | 1.23 | 2.06 | 857 |
| Fog | 1.82 | 1.33 | 2.44 | 590 |
| Portrait | 3.80 | 1.64 | 3.17 | 645 |
| Ferry | 4.73 | 2.35 | 4.44 | 578 |

The seven local checks passed, including cache replay, source-crop registration, interval inversion, preserved unselected pixels and the real Library peaking call. The app-wide test suites and Electron/GPU checks were not run. Open these first from the review `gallery` and zoom the native crops to actual pixels:

- `08-sky-horizon-100pct.jpg` — the ridge changes along with sky in A.
- `07-glass-fit.jpg` — glass outline looks promising until the tabletop lights up in A.
- `05-weed-61-focus-100pct.jpg` — why distance and visible sharpness differ.

`results.json` records the full per-photo decisions and A–D key. `gallery/` and `cache/` are disposable after review. The cached relative fields are not finished project masks.

## Replay

Use Python 3.12. From `prototypes/local-ai/depth` on Windows:

```powershell
py -3.12 -m venv .venv
$py = '.venv/Scripts/python.exe'
& $py -m pip install --no-compile -r requirements-reference.txt
$models = '../../../codebase/output/local-ai-models/depth'
$out = '../../../codebase/output/local-ai-review/depth'
& $py model.py $models --reference
& $py -m unittest -v test_depth
& $py validate_reference.py $models "$out/parity.json" 'D:/Photos/HDR Test Images/DSC01212.ARW' 'D:/Photos/HDR Test Images/DJI_0071-2.JPG'
& $py evaluate.py --photos 'D:/Photos' --models $models --output $out
```

On macOS or Linux substitute `.venv/bin/python` and the local photos root. For replay without the official PyTorch check, use `requirements.txt` and omit `--reference` and the `validate_reference.py` command. `model.py` is the only downloader. Both inference commands use local read-only inputs. The weed stack TIFFs are PC-only, pre-existing files, not part of the transferable curated set. Repeat `--only` for specific curated case IDs if the stack isn't available. Direct the repeat timing to a separate output so it doesn't overwrite the review receipts:

```powershell
& $py evaluate.py --photos 'D:/Photos' --models $models --output "$out/retime" --only 01-stairs-focus --threads 2 --force --timing-only
```

Run that command after the other experiments and editors have stopped. The default starts a clean process per image. Use `--reuse-process --force` to repeat the gallery run in a single CPU process but make a new ORT session per photo. `results.json` includes timings through decoding, model/session setup, the model forward pass, cached field creation and final review. Inference-only timing excludes graph load, RAW decode, and visual feedback. Windows measures process peak working set in isolated mode or samples a fresh per-image high water every 20 ms in reuse mode, through depth and again after finishing the image. Neither is incremental model memory or the peak of the running app.

## Pinned model and rights

| Item | Exact artifact | Rights |
| --- | --- | --- |
| Reference code | Depth Anything V2 at `a561b849ebae10a6f5ef49e26c83cbbcd36c71bf` | Apache-2.0. [Pinned license](https://github.com/DepthAnything/Depth-Anything-V2/blob/a561b849ebae10a6f5ef49e26c83cbbcd36c71bf/LICENSE) |
| Reference weights | V2 Small relative, 24.8M published parameters. `depth_anything_v2_vits.pth`, 99,218,434 bytes, SHA-256 `715fade13be8f229f8a70cc02066f656f2423a59effd0579197bbf57860e1378` | Small weights Apache-2.0 separately. [Publisher model card at exact revision](https://huggingface.co/depth-anything/Depth-Anything-V2-Small/tree/03876f8651c73a60fe4c2c48294e09fcb6838fcf), [exact weight URL](https://huggingface.co/depth-anything/Depth-Anything-V2-Small/resolve/03876f8651c73a60fe4c2c48294e09fcb6838fcf/depth_anything_v2_vits.pth) |
| CPU graph | Fabio Sim's dynamic FP32 V2 Small relative export, release `v2.0.0`, tag commit `40ed31643bea3f537201aeb7752d8a16b6d6d178`. `depth_anything_v2_vits_dynamic.onnx`, 99,092,268 bytes, SHA-256 `46c4e8eeda3a27f34701831b6a2ec7753d7b38779b215acb5633424703deed8f` | Exporter code Apache-2.0. Graph derives from the Apache-2.0 Small weights. [Exporter license at revision](https://github.com/fabio-sim/Depth-Anything-ONNX/blob/40ed31643bea3f537201aeb7752d8a16b6d6d178/LICENSE), [exact graph URL](https://github.com/fabio-sim/Depth-Anything-ONNX/releases/download/v2.0.0/depth_anything_v2_vits_dynamic.onnx) |

The V2 Base, Large and Giant checkpoints use CC BY-NC 4.0 and were not used or downloaded. The checked-in adapter does not contain upstream model code or weights. Before distributing a model pack, include the applicable attribution and license notices and reproduce the graph from the official weights if the release export's provenance needs to be established independently. [Official size and weight license table](https://github.com/DepthAnything/Depth-Anything-V2/blob/a561b849ebae10a6f5ef49e26c83cbbcd36c71bf/README.md#license)

### Official CPU reference comparison

PyTorch **2.7.1+cpu** confirmed **24,785,089** parameters. We fed the same FP32 tensor to PyTorch and ONNX Runtime. The adapter's tensor also matched the authors' own preprocessing exactly (0.0 maximum absolute difference on both photos). Comparison is on raw graph outputs before per-image normalization. The raw units do not represent physical distances.

| Photo and tensor H×W | Max absolute difference | Mean absolute difference | Max / mean as % of reference P2–P98 | Screen |
| --- | ---: | ---: | ---: | --- |
| DSC01212, 770×518 | 0.17437 | 0.005606 | 1.918% / 0.0617% | Fails max and mean |
| DJI_0071-2, 518×686 | 0.02050 | 0.005203 | 0.294% / 0.0747% | Passes max, fails mean |

Required max <0.5% and mean <0.05%. No threshold was relaxed. `parity.json` records both comparisons. Preprocessing does not explain the graph discrepancy and the specific cause inside the export was not determined. The result does not disqualify the official Small checkpoint itself. The alternative of qualifying a different export was not pursued after this graph missed the edit and frame-choice screens.

## Method and fixed gates

- **One map.** Take an oriented sRGB proxy, fit within 1024 px, then bicubic resize with the published shorter-side lower bound of 518 px, preserve aspect to 14-pixel patch rounding, and normalize RGB with the published ImageNet mean/deviation. RAW is a deterministic LibRaw AHD SDR development with camera white balance and no auto-brightening. Rendered images use EXIF orientation and embedded ICC-to-sRGB when present. They are not app grades. The graph gives inverse relative depth (higher = nearer). Store one float32 map on its output grid, normalize once using that map's second and 98th percentiles, and store its source, recipe and bounds. Bilinear endpoint registration maps any native crop into the same full-source frame. Cache keys incorporate source hash, model hash, oriented geometry, preprocessing, and proxy bytes. Focus and Masks can share it only on matching oriented geometry and source preparation. The map is not the accepted edit coverage and does not belong in a project as a replacement for it.
- **Ordering.** Hand-label points before model inference. Use the local median around each point. A margin below 0.015 of normalized range is a tie and does not count as correct. Require 90% on the 18 clear pairs. The three hazy-reflection stress pairs are recorded separately because the shoreline and surface are uncertain. The graph/reference comparison allows mean absolute difference below 0.05% of reference P2–P98 and max below 0.5% of that range. These are prototype parity tolerances, not photo delivery tolerances.
- **Focus.** Call the existing `library_focus.py` unchanged on linearized SDR pixels converted approximately to ACEScg. Use fixed, native-size regions on the stairs, alley, portrait, focus stack and a textureless sky control. For each region score the top 5% of peaking, with and without a separate sampled depth band (±0.10); the cheap control subtracts a robust noise floor from fine-gradient energy. Values below the fixed floor or with fewer than 64 effective pixels abstain as insufficient texture. A 12% winner-margin is required and band coverage must be at least 8%. Depth-only can rank nearer regions as a sanity control, but comparing its normalized values across two frames is not a focus measurement. The bracket has focus breathing and is one event, not three independent tests. Regions are pre-registered by inspection, not aligned by the model. Fit peaking uses the 1024 px photo separately for display. The app’s embedded preview registration and full Grade pipeline are not being tested.
- **Masks.** With one near and one far click, take the midpoint as the edge of an open-ended soft interval, with an invert option for far edits. The adapter also supports a finite soft interval. If input clicks are reversed or closer than 0.03 of the normalized range, decline the proposal. The parallel controls use a hand-placed linear gradient, hue/luma positive-and-negative samples, and one coarse hand-drawn mask. No result gets a tune-up after inspection. Compare the pre-labelled target and protected regions before adjustment, then apply ±2 EV in SDR-linear RGB (`2^(EV × coverage)`, then sRGB encode) to assess visual spill. For the screen require ≥90% mean target coverage and ≤0.10 EV at the protected-region 99th percentile. A visible spill/halo at 100% vetoes a pass. Fit and native crop JPGs use masked blind A–D ordering. The same crop and image baseline are used for each method and sign. Raw scene-linear HDR, app mask refinements, real brush correction time, reopen, export and Proof are out of scope. The photometric result cannot be used to certify the HDR ceiling.

The photo hashes, intended edit and sharp details, bracket choices, labels and decision thresholds are in [cases.json](cases.json), fixed before candidate output at SHA-256 `be6612cf2151c484235cd8aa5833bc12c32d1d2b496e167669b6fc18361d631c`. Native source-only inspection clarified the weed-head label before that freeze. The exact blurred-face/sharp-sign scene and a genuine superposed window reflection were not found. The alley, transparent drink glass, reflected lake, and foreground ferry mesh were used for their respective failure modes instead.

## Independent CPU review, 5 December 2026

The export discrepancy has a reproducible cause on the two rectangular parity inputs. The graph used integer output size when interpolating DINOv2 position embeddings. The pinned reference uses bicubic scale factors including a 0.1-patch offset. Changing only that Resize input in memory, with CPU FP32 and opset 17 unchanged, reduced the raw maximum error from 0.174366 to 0.000491 on the stairs and from 0.020499 to 0.000058 on the drone. Both mean and max now pass the original gates. The original discrepancies reproduced using PyTorch 2.8.0+cpu. The published graph file retains its original hash.

With the corrected in-memory graph the same 18/18 clear pairs pass and all five edit masks still fail the numerical gate. The original adjustment used a soft midpoint interval with half-feather 0.065, without guided edge refinement or manual subtraction. These results apply to that particular two-click edit. For replay use the reference environment with the `onnx` Python package (review used its 1.18.0 protobuf schema), and replace `validate_reference.py` in the parity command above with `review_resize.py`, a new output name `review-resize.json`, and append `--cases-root D:/Photos`. The in-memory change is a diagnostic on the tested aspect ratios. Square fast-path, additional geometries, focus choices and distribution still require qualification.
