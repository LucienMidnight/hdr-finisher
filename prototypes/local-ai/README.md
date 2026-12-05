# Local AI mask prototypes

Two CPU-only experiments run from photo files without starting HDR Finisher, Electron, a server or darktable. `sam` selects a clicked object using the released darktable SAM 2.1 Tiny graphs. `sky` automatically selects sky using a separate model trained to distinguish sky, water, people and background. Each adapter lives in its own Python file. The shared runner handles photo orientation, colour, model verification and output.

## Run

Use Python 3.12. From this directory, create a virtual environment with `python -m venv .venv`. The commands below use `python` from **that environment**: `.venv/Scripts/python.exe` on Windows or `.venv/bin/python` on macOS/Linux. Install the lab dependencies, then prepare the two model packs. The model directory can be anywhere. The example puts it in ignored project output.

```sh
python -m pip install -r requirements.txt
python prepare_models.py ../../codebase/output/local-ai-models
python -m unittest -v test_lab
```

Preparation contacts the two pinned publishers and checks SHA-256. Use `--only sam` or `--only sky` for one pack. A verified directory can be copied to an offline machine. Inference reads local files only. The original photo and saved app projects are read-only inputs to the experiment; the runner requires a **new** output directory for each result.

From this directory, substitute the path to the curated photo on the machine and choose a fresh output path.

```sh
python run_mask.py sam "/path/to/HDR Test Images/DJI_0071-2.JPG" --models ../../codebase/output/local-ai-models --case cases/dji-sky.json --output ../../codebase/output/local-ai-review/drone-click-01
python run_mask.py sky "/path/to/HDR Test Images/DJI_0071-2.JPG" --models ../../codebase/output/local-ai-models --case cases/dji-sky.json --output ../../codebase/output/local-ai-review/drone-sky-01
python run_mask.py sam "/path/to/HDR Test Images/DSC_3931_01.jpg" --models ../../codebase/output/local-ai-models --case cases/zebra-object.json --output ../../codebase/output/local-ai-review/zebra-click-01
```

For a different photo, omit `--case`. SAM accepts repeated `--point X Y LABEL` in click order. Start with a foreground click (1), add background clicks (0) as needed. Sky runs without prompts. Coordinates are zero-based pixels on the **oriented proxy**, top-left origin. Its long edge is at most 1024 pixels; smaller photos keep their size. Cases bind points, sample rectangles and expected fractions to the source SHA-256 and proxy dimensions.

## What comes out

- `mask.png` is a binary grayscale selection on the proxy grid. White pixels are selected.
- `overlay.jpg` shows that selection in red for inspection.
- `result.json` records the source, oriented dimensions, proxy and mask hashes, exact model and adapter hashes, environment, prompts, model diagnostics and results for each labelled region. Exit status 2 means at least one region missed its target; the files remain available for inspection.

Input is a rendered opaque SDR JPEG or PNG (including the primary image of a multipicture JPEG). Embedded ICC profiles are converted to sRGB; untagged images are treated as sRGB. To compare a changing live RAW pipeline, export a fresh SDR reference rendering and run it as a new input. Keep the old export and case for a controlled comparison. When a model changes, update its pin and adapter together and replay the same photo/clicks. The app neither loads these Python modules nor needs their dependencies. The lab currently produces proxy coverage only. Native edge refinement, HDR rendering, persistent edit masks and Mac performance require separate qualification.

## Methods and first photographic results

**Clicked object.** The prototype reuses the release-5.6.0 weights used with darktable 5.6.2 and implements the relevant preprocessing, encoder reuse, point history, low-resolution mask feedback, extra refinement prompts and connected-component selection. The actual released decoder exposes **two outputs**, with selected logits at 256×256. Its general task documentation also describes a three-output variant. Diagnostics record the output and click history used. DenseCRF refinement, darktable's rendered preview and vector tracing are outside this trial. The comparison is with the released graphs and guided selection procedure; a pixel comparison against the darktable executable remains open. [Upstream segmentation](https://github.com/darktable-org/darktable/blob/20891f6c6fa7be995e5bf9dff9d1ee5062051773/src/common/ai/segmentation.c), [upstream object masks](https://github.com/darktable-org/darktable/blob/20891f6c6fa7be995e5bf9dff9d1ee5062051773/src/develop/masks/object.c), [released models](https://github.com/darktable-org/darktable-ai/releases/tag/release-5.6.0), [project notices](../../THIRD_PARTY_NOTICES.md).

**Automatic sky.** SkyWater-Seg runs its published float32 graph at 384×384. The adapter stretches the RGB image, applies ImageNet normalization, resizes the four raw class-score planes back to the proxy, then takes the winning class. NumPy interpolation approximates upstream OpenCV's byte rounding. The code and model card specify MIT; the research brief records the unresolved encoder provenance before any distribution. [Pinned model and card](https://huggingface.co/Realcat/skywater_seg/tree/dac255883ec5faf508561a47172096bfd8708db0), [publisher's reference implementation](https://github.com/Vincentqyw/skywater_seg/blob/3c86ec7d97c298d06b6352161fe87582c00a291d/skywater_seg/inference.py).

December 5, Windows PC, CPU only. The original B3 drone JPEG and the current curated JPEG have identical file hashes. Reusing B3's positive sky and negative land clicks, SAM selected every pixel of the marked open-sky rectangle and zero pixels in the near-water, far-water and land rectangles. The prompt-free sky model did the same. A second inspection added two small interior rectangles in B3's original horizon crop. Both models excluded the marked shore and water there. These are sample-region fractions. They do not measure whole-image accuracy. The SAM overlay has small gaps at the upper and side image borders. On the zebra photograph, SAM selected the marked torso of the near zebra and excluded the marked second zebra and foreground earth. Thin legs and boundaries require pixel labels. Run outputs from this PC are under `codebase/output/local-ai-review/{dji-object,dji-sky,zebra-object}`. They are disposable after review.

The next mask trial should label the whole sky/water boundary and image borders on the drone photo, then repeat on a second reflection, a no-sky frame and branches against sky. The current cases can continue to run independently while the editor changes. The separate RAW denoise and highlight harness already lives under [denoise_eval](../../codebase/tools/denoise_eval/README.md). The other feature candidates and threshold proposals are in the [decision brief](../../docs/technical/research/experimental-local-ai-2026-12-05.md).
