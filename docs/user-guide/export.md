# Export and Delivery

Export writes the full-resolution HDR and SDR grades through a format-specific backend. Preview proxies do not reduce export resolution.

## Before exporting

The Export page keeps the final action unavailable until a source session is ready, any required source interpretation has been accepted, and the selected encoder is available. It does not present a mandatory creative checklist or require Chromium Proof.

Before exporting, consider confirming:

- **Source interpretation:** primaries and transfer are confirmed or deliberately accepted.
- **HDR branch ready:** highlights, color, and scope placement have been reviewed.
- **SDR fallback reviewed:** the base image works on its own.
- **Encoder available:** the selected backend reports available.
- **Proof reviewed, when useful:** the optional proof matches the selected format and is not stale.
- **HDR reference white:** the export settings report the selected 203- or 100-nit project value. This is independent of measured content peak, mastering/export peak, proof target, false-color ceiling, display peak, and Windows SDR white.

These checks cannot determine whether the image is artistically good or whether a future website will preserve the bytes.

## Format and preset menus

Choose the output **Format**, then choose **Web Default**, **Web Optimized**, or **Maximum Fidelity** immediately below it. Switching format applies the same preset tier to every applicable control, so settings from the previous codec cannot leak into the new export. A manual encoding, metadata, dithering, resizing, or sharpening change switches the preset to **Custom**. Selecting a built-in preset again restores its complete mapping.

Advanced Export Settings starts collapsed and remains keyboard-operable. Within each submenu, the choice used by that format's Web Default carries the suffix **· Web Default**. Options that are not defaults are intentionally unlabeled.

### High fidelity JPEG XL

For **JPEG XL HDR** or **JPEG XL (SDR)**, enable **High fidelity JPEG XL**
in **Format & quality**, or choose its quality profile. It uses lossless
compression of 12-bit Rec.2020 PQ HDR or separate 8-bit sRGB SDR, without
dithering. Quality and HDR precision are fixed while enabled. HDR JPEG XL has
no embedded SDR fallback: add a separate SDR output version when you need both.
The setting is saved with each output version in Export and Quick export
presets and is used by batch export and Proof. Switching from its quality
profile to a different format selects that format’s Web Default. Today's
Web Default stays the same.

This trades much larger files for an export that matches the finished picture.
The researched HDR files were typically 3–4× Q95; actual size depends on the
photo and comparison settings. “Lossless” preserves the quantized samples,
not every value of the original floating image. SDR research files were about
1.6–2.1× Q95. JPEG XL viewer support is still limited.

High fidelity qualification checks require decoded files to agree with their own finished
picture at mean below 1 and P99.9 at most 3 (HDR ΔE ITP / SDR ΔE00, each image
and lane). Ordinary lossy settings in every format retain compression
trade-offs; their own-source fidelity is reported rather than required to meet
this target. In particular, JPEG Ultra HDR and AVIF can lose detail/colour at
sharp bright edges and saturated highlights, even at high quality. Higher
quality alone is not a promise of the high-fidelity target.

High fidelity reserves working memory before rendering. If the complete
native render/encode/check cannot fit the app's memory setting or system
reserve, it refuses delivery and keeps an existing destination intact. Very
large photos may need a higher memory setting on a larger machine. No memory
limit is raised automatically.

### Guarantee HDR peak

Enabled Highlight Compression checks every encoded HDR export and reduced or full-size Proof, whether rendered on the CPU or GPU. The file is decoded and its brightest channel is checked against your target. Encoding may land up to **1% above the target** (1010 nits for a 1000-nit target); those files are accepted unchanged, without a note. Larger overshoots are corrected locally and re-encoded, aiming at or just below the target, usually within 3% below it. The SDR rendition is not changed. If all correction rounds still leave the file above the 1% allowance, delivery fails without replacing an existing destination. Full-size Proof shows the file export will deliver with the same settings; reduced Proof is checked at its own size. Library pictures do not receive this post-encoding check.
The advanced **Guarantee HDR peak** option is shown for HDR formats only and is off by default. Turn it on to deliver at or below the Highlight Compression target with no rounding allowance, or to check the 10,000-nit codec ceiling when Highlight Compression is bypassed. Turning it off never disables an active Highlight Compression target. Every checked file is decoded, even when the input picture is well below its ceiling, because lossy encoding can create new peaks.

Historical cost before mandatory target checking (October 19, 2026; Windows PC, three 42 MP badminton RAWs, Ultra HDR at 1000 nits, 4000 px long edge, GPU export, photo already open; the Off case is no longer available with Highlight Compression enabled):

| Case | Seconds per photo |
|---|---|
| Off | about 5.1 |
| On, file needs no correction | about 7.7 (+2.7) |
| On, file needs correction | about 24 (+19) |
| On, file well below its target | about 5.4 (+0.4) |

Turn it on for client deliveries where the peak must stay at or below the target. Leave it off for drafts and large batches. Library pictures never run this check. The details are in the [Export and Proof module PRD](../product/modules/export-and-proof.md).

All built-ins use original cropped dimensions, prevent enlargement, and leave output sharpening off. Format-specific mappings are:

| Format | Web Default | Web Optimized | Maximum Fidelity |
|---|---|---|---|
| AVIF + gain map | Q85; 10-bit 4:2:0 primary; 10-bit 4:4:4 gain map Q85/half; metadata unavailable | Q75; 10-bit 4:2:0 primary; 10-bit 4:4:4 gain map Q70/half | Q100; 12-bit 4:4:4 primary; 10-bit 4:4:4 gain map Q100/full |
| JPEG Ultra HDR | Primary Q85 4:2:0; gain map Q90/full; Auto dither; copyright | Primary Q75 4:2:0; gain map Q80/half; Auto; no source metadata | Primary/gain Q100; 4:4:4; full; dither off; all except location |
| JPEG XL HDR | Q90; 12-bit integer; copyright | Q80; 10-bit integer; no source metadata | Q100; 16-bit integer; all except location |
| JPEG XL (SDR) | Q90; Auto dither; copyright | Q80; Auto; no source metadata | Q100; Subtle dither; all except location |
| PNG (SDR) | 8-bit; Auto dither; copyright | 8-bit; Auto; no source metadata | 16-bit; dither off; all except location |
| JPEG (SDR) | Q85; 4:2:0; Auto dither; copyright | Q75; 4:2:0; Auto; no source metadata | Q100; 4:4:4; Subtle dither; all except location |

## JPEG Ultra HDR

**Best for:** a file that remains an ordinary JPEG in legacy software while revealing HDR in compatible viewers.

JPEG Ultra HDR accepts up to **8,192 pixels on each side** of the finished
image, including the frame. If the file would be too large, the app reports
its dimensions before rendering. Set **Long edge** to 8,192 pixels or less
to keep JPEG Ultra HDR. For a larger image, consider **JPEG XL HDR** if your
viewer supports it. JPEG XL HDR has no SDR fallback. The app leaves the size
and format as you set them.

The export contains:

- An 8-bit sRGB SDR primary JPEG
- An 8-bit logarithmic gain-map JPEG
- Ultra HDR v1 XMP metadata
- ISO 21496-1 metadata
- An authored BT.2020 linear HDR alternate used by the encoder

HDR Finisher validates that the output contains both metadata schemes and decodes with libultrahdr before accepting it.

Because the embedded JPEG gain map has only 8 bits, export automatically limits
its content-boost range to four stops below and above unity (`0.0625x` to
`16x`). The positive limit expands when necessary to include an authored peak
above four stops. This happens only at the delivery-encoding boundary: the HDR
and SDR grades are not modified, three-channel gain remains enabled, and
direct-HDR JPEG XL is unaffected. Ratios beyond the guardrail are normally
created by division through a color channel too close to zero to use the SDR
JPEG's precision effectively.

JPEG Ultra HDR export also applies a conservative edge-guided denoise pass only
to the logarithmic gain map before its final compression. The unchanged SDR
primary supplies the edge guide, so ordinary JPEG display and base-image texture
are preserved while pixel-scale HDR/SDR ratio noise is prevented from becoming
coarse multiplicative texture in gain-map viewers. This is automatic and does
not denoise either authored rendition.

### Controls

- **Quality:** primary JPEG quality.
- **Gain-map Quality:** compression quality for the embedded gain map. Keep high for gradients, fine bright edges, and colored highlights.
- **Gain-map Resolution:** Full preserves maximum spatial fidelity; Half reduces size but can soften or halo gain transitions.

A tighter useful range can increase gain-map entropy and therefore file size,
especially at quality 100 and full resolution. Use **Web Default** for normal
publishing, **Web Optimized** when delivery size matters, and reserve **Maximum
Fidelity** for cases where the larger file has been tested through the intended
service and viewer.

JPEG recompression, metadata stripping, or image transformation can remove HDR while leaving the SDR image apparently valid. Treat social and hosting services as active processors until proven otherwise.

## AVIF + gain map

**Best for:** efficient web delivery and the currently validated Chromium gain-map path.

The export uses:

- sRGB SDR base signaling
- A BT.2020/PQ alternate image at the selected precision
- A separate 10-bit 4:4:4 logarithmic gain map
- ISO 21496-1-compatible gain-map metadata via the AVIF tooling

The primary **Quality** control is separate from **Gain-map Quality** and **Gain-map Resolution**. **Bit Depth** offers 8-bit, 10-bit, and 12-bit primary output. Primary **Chroma Subsampling** remains selectable, while gain-map chroma is fixed at 4:4:4. HDR Finisher validates the selected primary depth/chroma and the fixed gain-map chroma before moving the staged file into place.

The bundled libavif range calculation already removes the outer 0.1% of ratio
outliers independently for each channel before quantizing the 10-bit gain map.
HDR Finisher therefore does not apply the JPEG-specific four-stop guardrail to
AVIF.

Spatial AVIF gain-map denoising is not currently enabled. It is roadmap work
that requires separate 10-bit AVIF, edge/highlight, file-size, and physical
browser validation rather than assuming the JPEG result transfers unchanged.

The built-in delivery pattern showed that a 4:2:0 gain map raised colored-edge MAE by about 70% versus 4:4:4 and did not reduce file size in that sample. A monochrome gain map was about 14% smaller but produced severe saturated chromatic-highlight errors. The DxO photographic corpus then showed that half-resolution 4:4:4 cut total size by a median 52.8% versus full-resolution 4:4:4, while further chroma subsampling saved almost nothing. Gain-map chroma is therefore fixed at 4:4:4: Web Default and Web Optimized use half resolution, and Maximum Fidelity uses full resolution. Bundled libavif and Edge 151 decoded every tested mode, but headless decode does not replace physical HDR-display review.

A compressed gain map can very slightly change the brightness and colour of HDR highlights, mostly along fine bright edges. Two nearly identical edits can also export with small differences in those areas. In side-by-side review on an HDR display these differences were not visible, so Web Default keeps its compressed half-resolution gain map. The SDR picture is unaffected. Choose Maximum Fidelity when HDR highlights must match the edit as closely as possible, at a much larger file size.

The current AVIF gain-map combiner cannot preserve arbitrary source EXIF, so Source Metadata is disabled for this format. Required color and gain-map signaling is always written.

AVIF gain-map support is not universal. An unsupported decoder may show the SDR base, fail, or use a platform-specific fallback.

## JPEG XL HDR

**Best for:** preservation of high-bit-depth HDR images, direct-HDR interchange with a known compatible editor or archive, and extremely large images beyond the bundled AVIF tooling's practical limits. JPEG XL has no embedded SDR fallback, so it is not the default choice for ordinary web publishing.

HDR Finisher writes Rec.2020/PQ and preserves the selected sample representation through a decode-and-inspect validation pass. **12-bit integer** is the recommended default. The Precision menu also offers **10-bit integer**, **16-bit integer**, **16-bit float**, and **32-bit float** for workflows that specifically require them. The two float modes retain floating-point PQ code values; they do not change the automatic Rec.2020/PQ color handling. An 8-bit JPEG XL mode is intentionally not offered.

Choose 10-bit when compatibility or size matters most, 16-bit integer for unusually quantization-sensitive integer interchange, and float only when the receiving pipeline explicitly benefits from it. Higher precision does not make a lossy quality setting lossless and can increase file size and compatibility risk.

The bundled libavif tooling uses default safety limits of **268,435,456 total pixels** and **32,768 pixels on either axis**. These are practical library defaults rather than AVIF's theoretical format ceiling. JPEG XL is useful when a finished image exceeds either limit, provided the receiving software has been tested with that file.

Because this is direct PQ HDR, an SDR device receives no authored SDR base to display. Presentation depends on the viewer's tone mapping and can look wrong or fail entirely in software without suitable HDR JPEG XL support. Safari supports JPEG XL from version 17, but the current Chromium/Electron runtime does not; browser and general-viewer compatibility therefore remains uneven.

## PNG (SDR)

Writes the authored SDR rendition as an sRGB PNG with no HDR or gain map. **8-bit** is the web default; **16-bit** is available for high-precision interchange. Quality is disabled because PNG compression is lossless. Use it to:

- Deliver an explicit legacy version
- Compare the SDR authoring result outside the application
- Diagnose whether a gain-map viewer is falling back correctly
- Supply services that do not preserve adaptive HDR

## JPEG (SDR)

Writes the same authored SDR rendition as a conventional 8-bit sRGB JPEG with no HDR or gain map. The Quality control sets JPEG compression quality. Chroma Subsampling offers **4:2:0** (default, smallest, suitable for most photographs), **4:2:2** (more horizontal color detail), and **4:4:4** (full color resolution for fine colored edges and text). This is the compact, broadly compatible SDR option for ordinary delivery.

The JPEG bitstream can represent dimensions up to 65,535 pixels, but the bundled Pillow/libjpeg-turbo encoder uses a safety limit of **65,500 pixels** on either axis. If the finished crop exceeds that limit, resize it to 65,500 pixels or use SDR PNG.

## JPEG XL (SDR)

Writes the authored SDR rendition as conventional **8-bit sRGB JPEG XL**, with no HDR rendition and no gain map. Quality controls JPEG XL compression; Quality 100 requests lossless coding of the quantized 8-bit result. Choose it only when the receiving editor, archive, or delivery system explicitly supports JPEG XL. It is not the default web-publishing choice because browser and service support remains uneven.

## Dithering and source metadata

**Dithering** offers Auto, Off, and Subtle for final 8-bit outputs. Auto uses a deterministic one-LSB signal-domain dither; Subtle uses half that amplitude. The control is disabled for higher-bit-depth and floating-point outputs.

**Source Metadata** offers None, Copyright only, All except location, and All including location. Web Default preserves copyright where supported; Web Optimized carries no source metadata; Maximum Fidelity carries everything except location. Color, HDR, and gain-map signaling is technical output metadata and is never removed by this choice. Source metadata support depends on the selected encoder; the UI disables the control where the current backend cannot carry it.

In batch export, Cancel stops the remaining work; a late Pause or Resume
request cannot undo it. Files already completed stay in the destination.
Once the export queue is shutting down, it rejects new jobs.

## Filename and destination

HDR Finisher sanitizes the filename, adds the appropriate extension, and asks before overwriting an existing file. **Browse** opens a native folder chooser and writes the selected directory into Destination. It stages complex gain-map exports and only replaces the destination after validation, reducing the chance of leaving a partial file.

In source-run builds, Browse opens an in-app directory browser that shows folders and files, permits navigation through folders, and returns the selected writable directory to the export form. Files are shown only as location context and cannot be selected. You can also type a valid destination path directly. The installed desktop build's native picker remains an installer acceptance item.

Full-resolution HDR and SDR rendering, gain-map encoding, and validation can take materially longer than preview generation, especially for large sources. The Export status reports the active stage and elapsed time while work is in progress. A completed export is reported only after the staged artifact passes format validation and is moved into place.

## Color and luminance encoding

### HDR

The working ACEScg image is converted to linear BT.2020. The application maps `0.18` to the active project's HDR Reference White and encodes PQ up to 10,000 nits for AVIF gain-map alternate, HDR JPEG XL, and preview transport. JPEG Ultra HDR receives the same absolute intent through its codec-specific interface scale.

For libultrahdr’s linear HDR input, the same absolute intent is rescaled because libultrahdr defines linear `1.0` as 203 nits. This conversion occurs exactly once and is a codec-interface convention, not a project setting or a portable canvas rule.

HLG still-image output and proofing are not implemented. HLG import uses its documented system-luminance assumptions, but selecting an HLG source never enables HLG export.

### SDR

The authored display-linear sRGB rendition is clipped/compressed to gamut as needed, sRGB encoded, quantized to 8 bits, and written as the base.

## Validate the local file

1. Open the file in a current supported Chromium browser on the HDR display.
2. Compare highlight hierarchy and color with Proof.
3. Move/reopen it on an SDR display and compare with the authored SDR branch or SDR PNG.
4. Check that the file reports a gain map using the repository inspection tools.
5. For JPEG, confirm an ordinary image viewer can still open the SDR primary.

Do not expect exact brightness identity between the authoring canvas and browser. Gain maps are display-adaptive and the browser may perform additional display mapping.

## Validate publication

The file you uploaded is not necessarily the file a service delivers. A CDN or social platform may resize, recompress, convert, or strip metadata.

Use the hosting probe from `codebase/`:

```powershell
$env:PYTHONPATH = "backend"
python .\tools\verify_hosted_gainmap.py .\output\image.jpg https://example.com/image.jpg
```

The report compares hashes, MIME type, caching headers, format signatures, gain-map presence, and metadata survival. Also inspect the delivered URL visually on the intended device.

## Choosing a format

| Need | Start with |
|---|---|
| Legacy JPEG compatibility matters most | JPEG Ultra HDR |
| Efficient Chromium-focused web delivery | AVIF + gain map |
| Compact, broadly compatible SDR delivery | JPEG (SDR) |
| SDR delivery to a JPEG XL-aware workflow | JPEG XL (SDR) |
| Lossless explicit SDR fallback | PNG (SDR) |
| High-bit-depth HDR preservation, very large images, or specialist direct-HDR interchange | JPEG XL HDR (12-bit integer by default) |
| A platform/service with unknown gain-map support | Export and test both JPEG Ultra HDR and an explicit SDR alternative |

## Watch out for

- Lowering gain-map quality to solve a file-size problem without checking edges and gradients
- Assuming a `.jpg` extension means a service will preserve Ultra HDR metadata
- Wrong MIME type from a server
- Reviewing only the local file
- Overwriting a known-good delivery without retaining evidence
- Calling a successful encode “ISO-compliant” beyond what the application actually validates

## Export progress and log

Progress appears in the status bar. Open **Advanced settings** at the bottom
of Export Settings to inspect the export log.

When resizing a photo for export or Proof, the app may pause for up to
two seconds between the HDR and SDR versions. This gives the GPU time
to release memory. If there still isn't enough room, the app can switch
to the CPU. Your memory settings stay the same.

In a batch, the bar advances as Clean Grain finishes sections of each photo.
The time left is an estimate. It can change if a photo needs another pass
to keep its highlights within the limit. The batch reaches 100% only when
every requested file has been saved. If you cancel or a file is skipped or
fails, check the results to see which files were saved.

On the 8 GB MacBook Neo, a batch of unedited RAW photos can use the CPU
automatically to keep memory use down. This applies to original-size
16-bit HDR JPEG XL at quality 100 with the peak guarantee enabled, default
203-nit reference white and no sharpening, frame or watermark. The CPU
processes the picture in strips at full resolution. Matching full-size
Proof uses the same method. The results explain the CPU choice. You can
leave your Performance settings unchanged.

With the same file settings and default Clean Grain, the Neo can use the
GPU to remove noise in small sections. The CPU then finishes and encodes
the picture. Export, batch results and full-size Proof identify both
steps. This works with compatible RAW grades up to about 50 MP.
Changing the Clean Grain controls, cropping, adding local edits or
choosing CPU delivery can keep the whole job on the CPU. You can still
adjust Color Splotches. Every delivered file gets the same final checks.

## Text watermark and gain-map test

Export Settings includes Text watermark. Choose Text in both renditions, enter
a single line, and set corner, size (percentage of the output short edge) and
opacity. Each batch output version saves its own settings. Inspect the result
in Proof; Grade and Library previews do not include export watermarks.

Gain-map test appends HDR to your text in the HDR picture and SDR in the SDR
fallback, on a common panel. At 100% opacity, a viewer using the full gain map
replaces SDR with HDR. Partial headroom may blend both. Keep the text large;
a full-resolution gain map gives sharper letters. Recompression can strip the
map, leaving SDR. This diagnoses which rendition is decoded, not whether the
screen itself is HDR. JPEG XL HDR always says HDR and is not a gain-map test.

The shared status bar shows export progress on every page. An error or a notice that needs attention takes priority. When that happens, hover over **+N** to see what else is running. In the export status, use the Pause icon (Resume while paused) or Cancel icon. When the job ends, the icons disappear and the line briefly shows the finished file count. In Export it sits above the Export Batch footer, which also shows the selected photo count when the selection is not empty.

GPU exports can run as long as they keep progressing. If no work or data transfer advances for 60 seconds, the delivery worker releases its GPU resources and retries using the CPU. The renderer fallback reason records the stall.
