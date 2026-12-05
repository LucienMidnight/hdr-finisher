# Offline Library tags and face boxes

December 5, 2026 · Windows Ryzen 5 7600 · CPU only · branch base `d84e5ac1`.

**Do not advance automatic suggestions or face boxes to the app.** Keep CLIP as a comparison baseline and hold YuNet for a better-calibrated detection trial. Drop this PE Tiny recipe and Haar. EfficientDet found more obvious people but no small-object positives, so it does not earn an extra runtime for that purpose. Face grouping stays off. This is a private, offline feasibility test, not an app change.

## Fixed photo set and labels

The set contains 138 distinct thumbnails by visual review, 69 for calibration and 69 for the held-out test, across 70 folder or curated-fixture event groups. It includes 36 curated photos, 90 from a seeded draw of library events by year (including non-year folders) and 12 from one zoo event. The supplemental event was added before inference because the random sample had little wildlife. All 12 happened to fall on the calibration side. Both bird positives are there, with none held out. There is one calibration dog and no domestic cats. Food and car support is also too thin for claims about those tags. Only four small-object positives landed in the holdout.

The photo drive was read-only. No original was copied or demosaicked. 77 thumbnails used embedded RAW JPEGs and 61 used ordinary image decodes. The sampled file was opened for that one route. Proxies were oriented, converted from embedded ICC where present or assumed sRGB where absent, resized to at most 384 px on the long side, and written with an sRGB profile and no source metadata. A preview is not the developed HDR image. HEIF, AVIF and unusual or untagged colour sources remain limitations of this treatment.

`sample.json` records the files that were attempted. There were 8 initial near-duplicates, 7 unrecognized or unsupported files, 3 oversized inputs excluded by Pillow's guard, 1 missing embedded RAW preview and 10 more visual duplicates removed before freezing. One of the removed copies would have crossed the split. The sample is event-disjoint by the recorded event keys, not a guarantee that the same person or location never appears in separate events. It is not a random draw of every individual file in the library.

`labels-final.txt` and `case.json` in the ignored output were created by looking at each anonymous thumbnail, before running any model. The case hash is `40a018e08907f55313736e22cc75a8807fdb9dc237a2c6cf12abb855fd2f5d4e`. Both tags and face boxes are **agent-made and not independently checked**. The review sheets make that distinction visible. Tag codes are `I` indoors, `O` outdoors, `L` landscape, `W` body of water, `p` person, `b` bird, `c` car, `d` dog, `k` cat, `h` building and `f` food. Screen and illustration depictions are negatives. Face boxes are on the oriented proxy in pixels. Faces are matched one-to-one at IoU ≥0.40 against the approximate visual boxes. Matches to small faces (16–31 px tall) neither inflate nor penalize the primary score. “No annotated face” means no visually labelled face of 16 px or more. Some have smaller people, backs of heads or depicted faces.

## Face detection results

| CPU candidate | Held-out precision ≥95% | Recall ≥90%, faces ≥32 px | Small faces 16–31 px | Near cutoff 32–47 px | Profile / backlit recall | False alarms on photos without annotated faces | Decision |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| YuNet 2026may | 16/18 (88.9%) | 16/35 (45.7%) | 0/10 | 2/14 | 1/13 / 1/4 | 1 box on 1/48 photos | **Hold** |
| YuNet 2023mar | 16/18 (88.9%) | 16/35 (45.7%) | 0/10 | 2/14 | 1/13 / 1/4 | 1 box on 1/48 photos | **Hold**, same decisions |
| Haar frontal cascade | 7/15 (46.7%) | 7/35 (20.0%) | 0/10 | 1/14 | 1/13 / 1/4 | 5 boxes on 5/48 photos | **Drop** |

The worst clear misses were the stage band (P068 and P070). Both detectors missed all three eligible faces in P068, and YuNet found only one of four in P070. Both also flagged an illustrated face on a phone screen (P029). A spot check of P046 showed that at least one reference box starts too high on a headpiece. The primary labels and scores were **not** revised after inference. Even giving YuNet both additional eligible matches on that photo would put recall at about 51%, still well below 90%.

A stricter negative subset derived from the frozen labels excludes photos with any `person` tag or annotated face. There were 38 such held-out photos. YuNet had one false alarm and Haar had three, each on a different photo within that model's results.

OpenCV 5.0.0 accepted both YuNet graphs. The PC wheel reports itself built without ONNX Runtime support, so the forced ORT setting fell back to its automatic CPU graph engine. This does not qualify the ORT path inside OpenCV, which was unavailable in this wheel. Haar used OpenCV 4.12.0 because the project’s OpenCV 5 wheel no longer exports `CascadeClassifier`. SFace was neither downloaded nor run. No face crops or identity vectors were created. No InsightFace pack was used. A later detection retry should use fresh event holdouts and test a lower fixed threshold or larger proxy, accounting for additional false alarms and CPU time.

## Tag suggestion results

The two embedders each precompute normalized text vectors for the 11 fixed prompts. CLIP keeps the published 224 px centre crop and normalization. Meta's model uses its OpenCLIP repack's 384 px square resize and normalization. The comparison is between the native recipes, not proof that differences come only from the weights. For each model/tag, choose the threshold with most correct calibration positives, then best precision, then highest cutoff. It must show at least two correct calibration examples and reach 90% precision. Otherwise that tag is disabled. Freeze thresholds before scoring held-out thumbnails. Coverage is the share of photos receiving at least one suggestion. Recall is the share of all reference tags in each category that was displayed, including eligible labels for disabled tags.

| CPU candidate | Held-out suggestions correct ≥90% | Photos with any suggestion | Scene precision / coverage / recall | Object precision / coverage / recall | Decision |
| --- | ---: | ---: | ---: | ---: | --- |
| CLIP B/32 | 32/33 (97.0%) | 24/69 (34.8%) | 96.4% / 30.4% / 31.8% | 100% / 7.2% / 8.8% | **Hold** as baseline. Precision passed but both recall goals failed. |
| PE-Core Tiny | 34/39 (87.2%) | 33/69 (47.8%) | 87.2% / 47.8% / 40.0% | Not defined / 0% / 0% | **Drop this recipe**. Precision missed, and no object tag qualified in calibration. |

CLIP suggested only five object tags, all `person`, and none of the four labelled small objects. The five settings that calibrated were `indoors`, `outdoors`, `landscape`, `body of water` and `person`. `building` was present in 11 calibration and 21 held-out photos but never reached the calibration rule. `car` had no calibration positives, so a disabled car tag is a limitation of this sample, not evidence that the encoder cannot tell that a car is there.

CLIP's one wrong suggestion was `outdoors` on a photo of a glass door with an outdoor reflection (P128). The frozen reference has `indoors`. This is a less clear error than a completely wrong object, but it still counts against the measured gate.

PE only calibrated `indoors`, `outdoors`, and `body of water`. It returned more correct scene labels than CLIP (34 vs. 27) but also more wrong ones (5 vs. 1) and no object suggestions. **No tag model met the precision gate and both category recall goals together.** A fresh held-out cohort with more common and rare object positives, followed by a prompt or crop comparison, is a better next experiment than choosing the smallest checkpoint. A thin vocabulary and rare tags are not a test of a model's full abilities.

### Did a box detector help with small objects?

Both encoders missed all four held-out small-object tag/photo pairs, so the planned EfficientDet-Lite0 int8 pass ran. It could calibrate only `person`, at 0.680 confidence. It suggested 20 correct person tags and no wrong ones, on 20/69 photos. That is 20/31 labelled people photos and 20/57 object labels across the whole trial vocabulary, which includes labels outside the detector's shared class list. The three small-person photos had top scores of 0.34–0.43, below the frozen cutoff. The small car was not suggested because `car` had no calibration positives. These are tag-level counts, not a box-overlap benchmark.

| Suggestions shown together | Held-out precision | Photos with a suggestion | Scene recall | Object recall | Small-object positives recovered |
| --- | ---: | ---: | ---: | ---: | ---: |
| CLIP + EfficientDet | 49/50 (98.0%) | 41/69 (59.4%) | 27/85 (31.8%) | 22/57 (38.6%) | 0/4 |
| PE + EfficientDet | 54/59 (91.5%) | 47/69 (68.1%) | 34/85 (40.0%) | 20/57 (35.1%) | 0/4 |

**Drop EfficientDet as a small-object add-on for now.** It did add 17 correct object suggestions to CLIP and 20 to PE, but these were all `person` and none was a labelled small-object recovery. For example, all three models missed the people across the crowded square (P104). On the vineyard photo (P066) the box detector outlined the two adults clearly but did not surface the small car. Four positives are too few to rule out a larger or crop-based detector trial.

## CPU cost

**Measured under concurrent load, indicative only.** Windows AMD Ryzen 5 7600, two requested CPU threads, batch size one, first thumbnail excluded from warm numbers. Median and p95 include model-specific preprocessing and inference, not file open, hash checks, cold startup or sampling the slow photo drive. Peak is the isolated Python process's Windows peak working set; it is not the app's memory with the Library open. Throughput is the inverse of mean warm inference time, not the inverse of the median.

| Candidate | Median / p95 per thumbnail | Thumbnails/sec | Peak working set |
| --- | ---: | ---: | ---: |
| YuNet 2026may | 8.4 / 23.3 ms | 87.3 | 61.6 MiB |
| YuNet 2023mar | 8.6 / 20.8 ms | 90.0 | 61.5 MiB |
| Haar | 18.5 / 32.9 ms | 52.2 | 58.8 MiB |
| CLIP B/32 | 53.2 / 68.6 ms | 18.6 | 445.2 MiB |
| PE-Core Tiny | 85.0 / 177.9 ms | 10.1 | 854.7 MiB |
| EfficientDet-Lite0 | 43.9 / 64.3 ms | 21.3 | 144.2 MiB |

The PE checkpoint was smaller on disk, but its tested PyTorch worker was slower and peaked higher than the split CLIP worker in ONNX Runtime. PE's first process took about 402 s to initialize under this particular Windows staging and load, mostly in imports. CLIP's first initialization was about 24 s. These are cold-start observations under concurrent load, indicative only, and do not predict a packaged image-only graph. MediaPipe controls its CPU delegate's threads internally. No Apple Silicon or app-open timings were run.

## Rights and exact artifacts

Every downloaded file, including tokenizer/config data, is pinned by exact URL, byte count and SHA-256 in [models.py](models.py). Those hashes are checked before each run. Model and implementation grants are listed separately. No files in the model pack are committed or distributed.

| Artifact | Model files and parameters | Weights or trained asset | Code used |
| --- | --- | --- | --- |
| OpenAI CLIP B/32, Xenova split FP32 baseline | Vision 351,685,709 bytes, text 254,058,553 bytes. Original architecture 151,277,313 parameters, including logit scale, with 87,849,216 in vision. | MIT-labelled [pinned split conversion](https://huggingface.co/Xenova/clip-vit-base-patch32/tree/6b7c523703ae26e39be4b03774966f8571c7f523). | OpenAI [MIT implementation](https://github.com/openai/CLIP/blob/main/LICENSE) and [MIT ONNX Runtime](https://github.com/microsoft/onnxruntime/blob/main/LICENSE). |
| Meta PE-Core Tiny T/16-384, timm/OpenCLIP FP32 repack | Safetensors 278,219,132 bytes. Checkpoint has 69,546,113 scalars, 6,141,056 under `visual`. | Apache-2.0 [Meta release](https://huggingface.co/facebook/PE-Core-T16-384/tree/8b4722741a516c18e7d311f158f13c600fea6c78) and [pinned timm repack](https://huggingface.co/timm/PE-Core-T-16-384/tree/7fe539ed578ac49a1c2b4f946e4b0747704c825a). The original 278,284,008-byte PyTorch checkpoint was not downloaded. | [Meta PE code Apache-2.0](https://github.com/facebookresearch/perception_models/blob/3e352cca660658d4b5c90f42a7808b11469e4c66/LICENSE.PE). This adapter uses [MIT OpenCLIP](https://github.com/mlfoundations/open_clip/blob/main/LICENSE), [Apache-2.0 timm](https://github.com/huggingface/pytorch-image-models/blob/main/LICENSE) and [BSD-3-Clause PyTorch](https://github.com/pytorch/pytorch/blob/main/LICENSE). |
| YuNet 2026may and 2023mar | 229,738 and 232,589 bytes, each with 53,112 float32 initializer scalars. The dynamic export is the same learned model with symbolic height and width. | [MIT model-directory license](https://github.com/opencv/opencv_zoo/blob/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/face_detection_yunet/LICENSE). | [Apache-2.0 OpenCV](https://github.com/opencv/opencv/blob/5.x/LICENSE). |
| Haar frontal cascade | 930,127 bytes, 2,913 learned weak stumps in 25 stages. | [Intel BSD-style grant in the XML](https://raw.githubusercontent.com/opencv/opencv/4.12.0/data/haarcascades/haarcascade_frontalface_default.xml). | [Apache-2.0 OpenCV](https://github.com/opencv/opencv/blob/4.12.0/LICENSE). |
| EfficientDet-Lite0 int8 | 4,602,795 bytes. Distinct constant buffers include 3,193,184 int8 and 27,876 int32 scalars, about 3.2M learned parameters. | Apache-2.0 [pinned model card and weight file](https://huggingface.co/litert-community/MediaPipe-ObjectDetector-EfficientDet-Lite0/tree/2c3b3e2fc45b9fddf8ef8ad03a63ca874458add6). | Apache-2.0 [MediaPipe](https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE) and [LiteRT](https://github.com/google-ai-edge/LiteRT/blob/main/LICENSE). |
| SFace, not loaded | Not downloaded. | [Apache-2.0 model-directory license](https://github.com/opencv/opencv_zoo/blob/main/models/face_recognition_sface/LICENSE). | Apache-2.0 OpenCV. |

## Reproduce or re-time

Starting at the `ai` Git root, use Python 3.12 and an isolated environment. `models.py` is the only step that downloads model files. All benchmark runs use local thumbnails, not `D:\Photos`.

```powershell
$lab = 'prototypes/local-ai/tags-faces'
py -3.12 -m venv "$lab/.venv"
$python = "$lab/.venv/Scripts/python.exe"
& $python -m pip install --no-compile 'torch==2.8.0+cpu' 'torchvision==0.23.0+cpu' --index-url https://download.pytorch.org/whl/cpu
& $python -m pip install --no-compile -r "$lab/requirements.txt"
& $python "$lab/models.py" clip pe faces
& $python "$lab/benchmark.py" clip
& $python "$lab/benchmark.py" pe
& $python "$lab/benchmark.py" haar
codebase/.venv/Scripts/python.exe "$lab/benchmark.py" yunet-new
codebase/.venv/Scripts/python.exe "$lab/benchmark.py" yunet-old
& $python "$lab/report.py"
```

If `report.py` shows that the small-object test was triggered, install the optional MediaPipe task in your isolated environment, keeping the existing headless OpenCV wheel, then run the conditional benchmark and refresh the report.

```powershell
& $python -m pip install --no-compile matplotlib==3.10.8 sounddevice==0.5.5 absl-py==2.3.1 flatbuffers==25.12.19
& $python -m pip install --no-compile --no-deps mediapipe==0.10.32
& $python "$lab/models.py" lite
& $python "$lab/benchmark.py" lite
& $python "$lab/report.py"
```

One serial re-time command on this PC, after other experiments are idle, from the same directory. The first run staged the verified package runtime files inside this prototype's ignored `.venv` and reused the project’s installed Python/OpenCV 5 and the mask lab's ONNX Runtime. Drop `-StagedEnvironment` after using the setup above to create a normal lab virtual environment.

```powershell
& '.\prototypes\local-ai\tags-faces\retime.ps1' -StagedEnvironment
```

To make a new case, use `sample.py --photos <photo-root> --output <new-ignored-folder>`, then view the sheets and write a plain-text table in that output folder. Use `ID|scene codes|object codes|small codes|x,y,w,h[,pb]; ...`. The optional `p` and `b` flags mean profile and backlit. Leave the fourth and fifth fields empty if there are no small objects or faces. Run `labels.py --output <folder> --input <table>` to freeze the case, then pass `--output <folder>` to benchmark and report. `test_experiment.py` has six small unit tests; run `py -3.12 -m unittest -v test_experiment` from this folder.

The review JPGs, labels, results and proxies are in `codebase/output/local-ai-review/tags-faces/`. First open `gallery/review-face-01.jpg` for misses and false alarms and `gallery/review-tag-01.jpg` for the tag comparison. `gallery/review-small-01.jpg` shows the four small-object cases. `gallery/labels-01.jpg` starts the independent visual labels and `summary.json` holds all per-tag counts and case IDs. The whole review folder is disposable after review. Keep it local, along with the untracked model pack at `codebase/output/local-ai-models/tags-faces/`.

## Independent CPU review, 5 December 2026

A paired CPU rerun kept all 69 held-out photos and the same 35 eligible reference faces. `review_yunet.py --photos D:/Photos` reads the sources again at a 960 px limit, maps boxes back to the original label grid and repeats at fixed thresholds. It uses the dynamic May graph, original JPEG settings and IoU rule. At 384 px and score 0.85 the original 16 true / 2 false boxes reproduced. At 960 px and 0.85 there were 19 true / 9 false (54.3% recall, 67.9% precision). At 384 px and 0.70 there were 24 true / 4 false (68.6% recall, 85.7% precision). At 960 px and 0.70 there were 25 true / 20 false. The six sensitivity settings for both splits are in `review-yunet.json`. They are diagnostic comparisons on a previously inspected holdout. Faces below the original annotation floor may account for some apparent false alarms at higher resolution. No setting meets both original gates.

EfficientDet adds a measurable general person-tag gain. CLIP plus the detector gives 22/57 correct object labels, up from 5/57, while all four small positives remain missed. Keep the original small-object decision separate from that gain.
