# Proof and Display Adaptation

Proof shows the actual encoded delivery in the app's Chromium viewer. Use **Auto** for your current display or **Force SDR** to check the same file as an SDR viewer would see it.

It does not alter the grade or export.

## Why proofing is necessary

A gain-map image does not contain one fixed displayed HDR brightness. It contains an SDR base, an HDR target relationship, and metadata that lets a compatible viewer adapt the reconstruction to current display headroom.

The available headroom can change with:

- Display peak luminance
- SDR/reference-white brightness
- Window size and average picture level
- Automatic brightness limiting
- Ambient-light adaptation
- Operating-system and browser policy

Therefore, a 1,000-nit-authored result may appear closer to SDR on a 400-nit display and more expansive on a stronger display.

## Build a proof

1. Open **Proof**.
2. Select a delivery format and proof size.
3. Click **Build proof** once. If highlights are still being measured, Proof waits and then builds automatically. Editing the photo, changing delivery settings, switching photos or turning Proof off cancels the queued build.
4. Use **Auto** or **Force SDR** in the Delivered preview switches.

After an edit, click **Refresh proof**. Keep **HDR** selected at the top of Proof Settings. The proof pauses on **SDR**. To inspect the fallback, stay on HDR and use **Force SDR**. Each new photo starts at **Reduced**, so choose **Full size** again for a final check.

The proof is generated from encoded media, not merely from the live working image. That catches encoder metadata, quantization, gamut, and endpoint behavior that an unencoded simulation could miss.

With a gain-map AVIF or Ultra HDR JPEG, **Force SDR** shows the file's encoded SDR base. A format without an SDR base, such as HDR JPEG XL, can only be shown with SDR display limits. Switching between Auto and Force SDR does not re-encode the file or change the grade.

To check a hypothetical display, open **Simulate a display**, select the peak and click **Show simulation**. Proof only builds that view when requested. If Chromium cannot decode the delivery, Proof can use a reconstructed preview and labels it as such. If reconstruction fails too, you see your authored HDR grade, clearly marked as not a proof. You can still open the encoded file in an external browser.

## Proof size

| Size | What it is | When to use it |
|---|---|---|
| Reduced · 1,200 px | The export pipeline run on a downscaled copy of the source. Builds in seconds. | Checking tone, colour and gain-map behaviour while grading. |
| Full size · export resolution | Uses the full source, the delivery pipeline, and the selected encoding and finishing settings. It builds a temporary file for review without saving a user export. | The final check before delivery, and whenever detail, sharpening, grain, mask edges or the measured peak matter. |

When a resized Proof needs both HDR and SDR versions, it may
[wait up to two seconds for memory](export.md#export-progress-and-log)
between them.

With **Deep Clean**, the app cleans the native RAW before grading and makes the smaller Proof at the delivery resize step. The smaller file can still take time to build.

A reduced proof is labelled **REDUCED PROOF** in the status line and the viewer note, and its watermark reads **PROOF · REDUCED**. It is not the export's pixels: fine detail, grain and small highlights are averaged by the downscale, so its measured peak and encoded headroom can be lower than the export's.

Full-size Proof includes the export's **Resize** and **Output Sharpening** settings. Changing either makes the existing proof stale.

Changing the size marks the proof stale. Rebuild to see the new size.

With Highlight Compression on, reduced and full-size encoded Proof receive the same decoded peak check as export, on CPU and GPU. Initial encoding peaks up to 1% above the compression target are accepted unchanged; larger overshoots are corrected locally toward the target. A file still above that allowance after all rounds is refused. The target below simulates a display and does not replace your Highlight Compression target.

## Optional display simulation

| Target | Good use |
|---|---|
| Auto | Uses the selected Windows display’s reported nominal headroom. Unavailable as a trustworthy native measurement on macOS. |
| 400 / 600 nits | Entry and limited-HDR behavior. Important for consumer resilience. |
| 1,000 nits | Common general HDR authoring/proof target. |
| 2,000 / 4,000 nits | Higher-headroom behavior and extreme highlight relationships. |
| Full encoded range | Applies the gain map to the content’s encoded maximum, independent of a smaller display target. |
| Custom | Tests a known or hypothetical peak from 100 to 10,000 nits. |

The selected proof peak is interpreted against the active project's HDR Reference White. A 1,000-nit target is about 2.30 stops above 203 nits or 3.32 stops above 100 nits. Proof target, display peak, content peak, export peak, and reference white remain independent.

## Not a hard clip

The target controls how strongly the encoded gain map is applied. It is not simply a ceiling that clips every pixel above that nit value. The reconstruction uses the gain-map metadata, content headroom, and selected display headroom to adapt between the SDR and HDR endpoints.

The result can still contain values numerically above the nominal target before the final display transform. The proof reports clipped/above-headroom statistics as diagnostics, not as a substitute for looking at the reconstruction.

## Stale proofs

Grading after building a proof marks it **Stale**. The previous proof remains visible so editing is not interrupted, but it no longer describes the current adjustments.

Rebuild after:

- Any relevant HDR or SDR grade change
- Changing export format or gain-map settings
- Changing source interpretation

Moving the window to a different display in Auto changes how Chromium presents the existing file. Changing a simulated target builds only the requested view, not a new delivery file.

Proofing is optional and stays in the dedicated Proof workflow. Export does not warn about an unreviewed or stale proof; rebuild it whenever the delivery needs that additional confidence.

## Deterministic proof versus native browser rendering

These are different authorities:

- **Auto and Force SDR** use Chromium's native rendering of the delivered file.
- **Show simulation** uses HDR Finisher's reconstruction at a chosen headroom.

They should agree in structure, highlight hierarchy, gradients, and broad color. They need not be brightness-identical. A consistent modest brightness difference can result from browser/display tone mapping without indicating an export failure.

Investigate when you see:

- Changed hue or severe saturation shifts
- Missing or inverted highlight separation
- Banding or hard steps
- A fallback unrelated to the authored SDR branch
- Gain-map disappearance after hosting
- Large, inconsistent changes between reloads with fixed settings

## Under the hood

The proof stage:

1. Processes the current HDR and SDR branches.
2. Encodes a JPEG Ultra HDR, AVIF or direct HDR JPEG XL proof.
3. Shows the actual temporary file in the Chromium viewer.
4. Applies SDR display limits in Force SDR, without changing the file.
5. Reconstructs a separate target only if asked to simulate one or if native decoding is unavailable.

The implementation follows the logarithmic gain-map model used by Ultra HDR/ISO-style gain maps. The Android [Ultra HDR specification](https://developer.android.com/media/platform/hdr-image-format) explains the SDR base, gain map, content boost, and display boost concepts.

## A useful proof sequence

For web delivery:

1. Review the HDR and SDR grades.
2. Build a full-size proof in Auto and switch to Force SDR to check the fallback.
3. If a particular display matters, simulate its brightness from the same file.
4. Export and check the saved or hosted file in the target browser or service.

## Limits

Proof does not simulate:

- A particular monitor’s local dimming, ABL, or gamut
- Ambient light or visual adaptation
- Safari, Firefox, social-app, or mobile-app decoding policy
- Hosting recompression before the encoded bytes are retrieved
- Incorrect display telemetry

It is a powerful delivery diagnostic, not a reference-monitor certification system.
