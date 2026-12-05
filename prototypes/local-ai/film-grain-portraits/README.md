# Does extra colour cleanup help noisy portraits?

## How to judge

Open the PNGs in `codebase/output/local-ai-review/film-grain-portraits/blind/` in filename order. Judge the five `1-` sheets first (neither side has Film Grain), then the five `2-` sheets (both sides have the same Film Grain). The better side can change on each sheet.

Start at **Fit** with the whole-picture row. Then set your viewer to **100%** and scroll through the crops. Look for stray red, green or blue blotches in the backdrop, not for a smoother-looking face. Write **Left**, **Right** or **Tie**. Flag either side if it loses eyelashes or fine hair, changes the hue of lit skin, or removes the real blue or amber light. An improvement in the backdrop does not override a flag. Open `blind-key.json` and the measurements below only after recording all ten judgments.

## What this comparison can decide

Round one was one clear improvement and two ties when current Clean Grain was compared with extra cleanup plus Film Grain. The clear improvement was the Sony side portrait. This round isolates what the cleanup contributes. The first group tests it on its own. The second repeats the test with Grain held constant. If both groups improve on the same pictures, that supports cleanup as the source of the benefit. If only the second group improves, the benefit may depend on Grain. These sheets do not measure whether people prefer Film Grain by itself.

Use the original two-thirds rule separately for each group, so cleanup must win at least four of the five portraits in that group, with no veto by the observer. Do not count ties as wins or pool the two scores for the same portrait. These are five portrait checks, not a release gate on their own. Keep the one-click finish on hold pending Steve's vote and the remaining review work, including a registered clean/noisy photo and actual editor timing.

## What was held fixed

- `cases.json` locks the sources by SHA-256, the ISO and oriented native crops from source-only scouts, the blind shuffling seed and the judgment rule. All five are different RAWs from round one. The curated `HDR Test Images` folder was screened first, but no unused high-ISO human portrait with a suitable backdrop remained there, so the scored cases are from the wider library. All five are Sony RAWs, so this tests different portraits and light, not different camera systems. No photos or `.hdrf` sidecars were edited or copied into the experiment.
- The same unedited SDR research grade, default Clean Grain controls and native CPU RAW development are used on all four arms per photo. Lens correction was off to keep the native coordinates matched. The targeted pass is exactly round one's full-strength Color Specks and Background Mottling, with its 768-pixel cores and padded reads, and no bright/dark speck or luminance pass. The pass runs across the whole 42.4 MP prepared source even though only the Fit preview and marked native crops are retained.
- Round one's 25% developed 35 mm colour-negative Grain uses the production source-derived seed and zero added chroma. Both Grain arms use the same full-image coordinates and seed. The runner checks one draw per view for each Grain arm, none in the other arms, and checks a native whole-versus-split grain patch against round one's threshold.
- The SDR Fit row is a 460-pixel-long-edge display proxy from a reduced cleaned source. The other rows are guarded native app-grade crops, pasted without resampling into colour-tagged, lossless PNGs. These are CPU review images, not complete SDR exports, HDR, Proof or GPU parity evidence.
- Backdrop readings use the radius scales from round one, now applied to the graded linear-sRGB crops before PNG rounding. They report the size of local colour swings in Lab a/b at fine scale (subtract a 1.2 px blur) and broad scale (difference of 6 and 27 px blurs). A uniform backdrop colour is not counted as noise. Defocus or real colour gradients can contribute, and the backdrop is not a calibrated neutral or a clean reference.

## Rerun

From the `ai` repository root on Windows, using the existing app environment:

```powershell
.\codebase\.venv\Scripts\python.exe -B prototypes/local-ai/film-grain-portraits/test_portraits.py -v
.\codebase\.venv\Scripts\python.exe -B prototypes/local-ai/film-grain-portraits/run_portraits.py
```

The runner uses one photo at a time with two cleanup workers. It does not change round one or use a model, GPU, app suite or a new environment. Use `--photo 04-rose-booth` to repeat one case with the same source, windows and blind mapping. The whole extra-cleanup clock starts at entry to the round-one cleanup routine and ends after the destination is flushed and unmapped. It includes all cores, overlapping reads, invariant scans and output write. RAW load, existing Clean Grain, grading, Film Grain and sheet writing are outside that clock. It is not the wait after clicking in the app. Use the same Windows PC and treat differences within 10% as timing noise on a later repeat.

<details>
<summary>Open after judging — measurements and checks</summary>

The cleanup cut **broad backdrop colour variation by 49–74%** on these marked patches, whether Grain was on or off. Film Grain by itself barely moved that reading. Fine colour variation changed much less. That points to the extra cleanup as the source of the measured improvement, not to Grain. A big percentage can start from a small amount of noise, as on the warm-window wall, so this does not establish a preference at Fit or at 100%.

Each cell gives **fine / broad** colour variation in Lab chroma units (RMS, lower means less local variation). The arms in the table are B (current), C (current with extra cleanup), D (current with Grain) and E (current with both).

| Portrait | ISO | B | C | D | E |
| --- | ---: | ---: | ---: | ---: | ---: |
| 01 Pale wall | 12,800 | 0.239 / 0.693 | 0.236 / 0.324 | 0.240 / 0.693 | 0.238 / 0.324 |
| 02 Dark green | 12,800 | 0.515 / 0.880 | 0.489 / 0.365 | 0.516 / 0.881 | 0.490 / 0.365 |
| 03 Blue light | 4,000 | 0.176 / 0.327 | 0.168 / 0.102 | 0.176 / 0.327 | 0.168 / 0.102 |
| 04 Rose booth | 6,400 | 0.204 / 0.399 | 0.196 / 0.203 | 0.205 / 0.399 | 0.197 / 0.203 |
| 05 Warm window | 1,600 | 0.069 / 0.165 | 0.067 / 0.044 | 0.069 / 0.165 | 0.068 / 0.044 |

On the Windows PC (Ryzen 5 7600, two cleanup workers), the entire extra pass took **96.2 seconds** on the 42.4 MP rose-booth portrait. Median across the five was 97.5 seconds, range 92.8–113.3 seconds. These numbers are indicative under concurrent load, not editor wait or export timings. Peak process working set was 2.51 GB.

I saw no obvious loss of lashes or hair or new skin hue in the paired review. The blue-violet light and reflections in 03, the rose upholstery in 04, and the amber skin light and blue window in 05 remained present. The fine lashes and hairline in 04 and the strands crossing the blue window in 05 are particularly useful detail checks. This is an inspection of the sheets, not Steve's vote.

All extra passes met round one's finite-pixel, no-new-negative and scene-brightness checks. All ten native grain split checks had zero difference, and both Grain arms on each photo used the same source seed. Four focused offline tests passed. All ten sheets were opened and checked, and the file key and receipts were verified against the locked cases. No full suite, GPU checks or app changes. Only the sheets, key and numeric receipts were retained (about 12.3 MB). This review output can be deleted after Steve finishes judging.

</details>

## Steve's blind verdict, 5 December 2026

Judged before the key was opened. Without Film Grain (C vs B): pale wall C, dark green C, blue light tie, rose booth C, warm window tie. With the same Film Grain (E vs D): pale wall E, dark green E, blue light tie, rose booth E, warm window tie. Every non-tie vote (6 of 6) chose the extra colour cleanup; no vote chose current Clean Grain and no veto was raised. The ties fell on the two lowest-noise portraits (ISO 4,000 and 1,600). Steve's comment: the effect helps, most on the dark green backdrop, but is too subtle to be very useful and should be stronger. Next: test stronger cleanup settings against the same detail vetoes, and bring the ~96 s extra pass on a 42 MP portrait down to an acceptable wait.
