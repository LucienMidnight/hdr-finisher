# Import, Metadata, and Source Interpretation

Import is where HDR Finisher decides what the source numbers mean. A perfectly valid EXR can still display the wrong color if its primaries are missing or interpreted incorrectly.

Opening another photo cancels any pending source-interpretation update in the viewer; a late reply cannot replace the new photo.

Integer (8/16-bit) files tagged with Display P3 (including P3D65), sRGB or Rec.709 ICC profiles automatically use the sRGB transfer curve when no PQ, HLG or linear hint is present. These are resolved SDR sources and need no manual override. Floating-point files keep their existing interpretation; ProPhoto, unknown profiles and integer Rec.2020 without an explicit transfer still need review.

## Recommended source

For photography or CGI, prefer:

- Single-layer RGB or RGBA OpenEXR
- 32-bit float when practical; 16-bit half is also an HDR-capable representation but is not the primary documented handoff
- Linear transfer function
- Explicit, supported primaries
- ZIP or PIZ lossless compression
- Native dimensions
- No display tone map baked in

See [Source preparation](../workflows/source-preparation.md) for application-specific recipes.

## Import controls

- **Choose image:** opens a file chooser.
- **Eject current image:** removes the active in-memory session and its temporary source copy.
- **Load test pattern:** creates a calibrated internal HDR pattern for learning the controls and checking the display path.
- Drag and drop is supported in the viewer.

Accepted extensions include EXR, TIFF, HDR, PFM, HEIC/HEIF, AVIF, JPEG XL, PNG, JPEG, DNG, and selected camera RAW formats. Acceptance only means the loader understands the container. PNG/JPEG sources are normally SDR unless they contain a separately supported HDR representation.

## Experimental DNG Import

For safety, HDR Finisher refuses to open a DNG if its XMP metadata
contains an XML document type declaration (DTD). If you see this message,
keep the original and try exporting a new copy from the source application.

Apple ProRAW files with supported integer LinearRaw data and a
LinearizationTable are decoded using that table. The Library develops these
files on the CPU and caches the pictures. Apple's optional profile gain-table
look is skipped to keep the starting image neutral; its omission is listed
in the Metadata warnings. The file's exposure metadata and editable HDR
headroom are retained. The result can look flatter than Apple's camera look.
Newer ProRAW variants still depend on supported metadata and compression;
this is not a claim of complete newer-iPhone Adaptive HDR HEIC/JPEG support.

DNG import is experimental and intentionally variant-gated. Before reading the full pixel payload, HDR Finisher selects the largest full-resolution primary, distinguishes a three-channel LinearRaw image from a CFA mosaic, checks required metadata/opcodes/codecs, and performs a conservative memory preflight. Reduced previews and Lightroom Fast Load proxies are never accepted as the primary.

The tested implementation supports uint16 and float16/float32, contiguous three-channel LinearRaw primaries with DNG matrix color metadata, plus ordinary mosaiced DNGs handled by the existing rawpy/LibRaw path. It implements OpcodeList3 `GainMap` and `WarpRectilinear` at the post-demosaic camera-linear stage for the audited LibRaw 0.22.1 build. Unsupported mandatory operations, non-unit `DefaultScale`, unusual sample/layout variants, missing codecs, and unsafe allocations are rejected instead of ignored.

Mosaiced camera RAW development keeps LibRaw auto-brightening disabled so the imported scene-linear pixels and highlight headroom are not destructively rescaled or clipped. On first import, HDR Finisher instead meters one conservative median/highlight recommendation and applies it to the HDR and generated SDR branches as an editable Tone exposure. This is deliberately visible in the controls rather than baked into the decoded pixels; resetting Tone removes the recommendation. By contrast, metadata-defined DNG black/white normalization, baseline exposure, color transforms, and clipped-highlight reconstruction are decoder operations because they are required to interpret that DNG's samples.

Scene-linear EXR does not receive a metered exposure adjustment. Its generated SDR rendition starts at zero Exposure with fixed middle-gray placement and Peak Fit/Smooth color rolloff. If an imported gain-map image contains an authored SDR base, that display rendition is used directly and SDR Highlight Compression starts bypassed to avoid adding another shoulder.

Some linear-RGB applications, including the validated Affinity EXR workflow, store diffuse white at `1.0` rather than HDR Finisher's scene-linear `0.18`. When the source application is known, choose **1.0 = diffuse white (Affinity)** under Source Interpretation. HDR Finisher applies the exact `0.18` normalization before grading, leaving HDR and SDR Exposure at zero. Do not choose it for ordinary scene-linear EXR files whose diffuse-white convention is already `0.18`.

For accepted LinearRaw DNGs, **Camera native (embedded DNG profile)** is the source interpretation. The importer applies the DNG black/white normalization, as-shot neutral, interpolated camera matrices, chromatic adaptation, and baseline exposure, then stores the result in the ACEScg working space. ACEScg is therefore not an assertion about the file's original primaries, and manual RGB-primary reinterpretation is disabled for this already-developed source.

Integer LinearRaw channels lose their original ratios when they reach the DNG linear-response/encoding limit. To prevent the camera matrix from turning that missing ratio into pink, blue, or green lamp and bokeh artifacts, the importer first identifies a confirmed clipped core. It derives the camera-neutral ratio represented by the embedded DNG transform, reconstructs the lowest neutral signal consistent with the surviving channels (including values above the encoding limit), and blends toward that reconstruction through a continuous local confidence field. This retains an exposure-responsive highlight intensity profile instead of baking a flat gray patch into ACEScg. Signal level alone never activates recovery, so equally bright saturated subjects away from a clipped core remain unchanged. This import-stage recovery is automatic and independent of the grading pipeline's [highlight compression](../technical/highlight-compression.md). It is conservatively skipped when a post-demosaic GainMap makes the original encoding limit ambiguous.

The Metadata rail identifies the route, matrix path, required operations, and warnings. Automatic Lensfun correction is disabled when mandatory DNG corrections are applied, and an explicitly overlapping manual Lensfun request is rejected. Large CPU-safe sources use bounded preview proxies rather than one full-resolution GPU texture. Full-resolution export receives a separate memory preflight.

This is not universal DNG or camera compatibility. The current local sample matrix proves structural routing and successful decode; producer-reference comparisons and macOS resource validation must finish before color, shading, geometry, or DJI visual compatibility can be signed off.

## What the application inspects

The Metadata rail reports information available from the file and loader, including dimensions, channels, data type, bit depth, camera/lens fields when present, color metadata, transfer metadata, EXR attributes, and Apple HDR information.

The application also calculates:

- A peak linear value
- Stops above its diffuse-white reference
- An HDR classification
- Whether a manual color override is required

The source is then normalized into the internal working representation when the interpretation is sufficiently known.

## Pixel cleanup (Bayer RAW only)

Open **Raw development**. Its first two checkboxes clean the sensor data, and
both start on for new photos. Photos graded before November 25, 2026 keep the
settings they were saved with.

**Remove hot pixels** fixes isolated stuck bright sensor pixels. It has no
strength slider. Turn it off for night skies, where it can occasionally remove
a real star.

**Even out harsh specks** gently pulls unusual bright or dark sensor readings toward the local noise
range before development. With it checked, **Speck threshold** runs from ×2 to ×4,
starting at ×2.5. Lower values are stronger.
Small stars and thin lettering may soften, and colourful blobs can remain.
Check important details at 100%. It is an aid, not a Denoise replacement.

The filter works before the RAW is demosaiced or highlights are reconstructed.
It protects small lights that show up across red, green and blue sensor
readings, and clipped areas. It can still occasionally
remove a real tiny light, such as a star or a glint. Check those details at
100% and turn it off when it is not wanted. It does not fix cold/dead pixels
or use a camera defect map. X-Trans, linear DNG and finished images show the
checkboxes disabled with a short explanation.

The cleanup and Lens correction controls share one group. The **Re-develop
source** button is pressed when the picture already uses the settings shown.
It lights up when something changes. Select it once to apply all pending
changes together, or put the controls back to their original values to leave
the picture alone. The applied settings are saved with the photo and used
in Library, Grade, Proof and exports. **Undo** and **Redo** restore the
previous or next applied settings together and re-develop the source.
Selective grade copy/paste includes these settings under **RAW development**.

## Classifications

| State | Meaning | Action |
|---|---|---|
| True HDR | The file has linear values above diffuse white or a supported auxiliary HDR gain map. | Confirm color interpretation and continue. |
| HDR encoded | PQ or HLG metadata describes a display-referred HDR source. | Confirm that the metadata matches the actual file. |
| Linear, unconfirmed | Float/linear data contains headroom, but primaries are ambiguous. | Select the exact source primaries before judging color. |
| SDR only | No trustworthy HDR headroom or HDR encoding was detected. | Use a better handoff if HDR information was expected. |

Classification is diagnostic, not a quality score. An image can be genuine HDR and still contain poor color metadata, clipping, noise, or an unsuitable display rendering.

## Auto Detect and Manual Override

**Auto Detect** uses supported JPEG XL colour metadata, ICC information, HEIF color properties, EXR `chromaticities`, recognized OCIO `colorInteropID` values, extension-based transfer hints, and other supported metadata.

Use **Manual Override** only when you know the upstream encoding. Select primaries and transfer separately. An unresolved source keeps its warning and blocks export until both are known; **Set manually** opens these controls.

After you apply a complete interpretation, low-headroom linear files and SDR
TIFF/HEIF files can proceed without repeated confirmation. The classification
still describes the measured image; confirming a source does not add HDR
headroom. Switching back to Auto Detect can restore the warning. A HEIC gain
map that cannot be applied still requires attention: choosing primaries and
transfer cannot supply missing headroom metadata or repair a decode failure.

### Color Primaries

- Scene-Linear sRGB / Rec.709
- Scene-Linear Rec.2020
- ACEScg Linear
- Display P3 Linear

### Transfer Function

- Linear
- PQ
- HLG
- sRGB

The UI labels the primaries choices “Scene-Linear” for clarity, but transfer is still a separate field. For example, BT.2020/PQ and linear BT.2020 share primaries but do not share numeric encoding.

## Why guessing is dangerous

Assigning the wrong primaries changes hue and saturation because the RGB coordinates describe different real colors. Assigning the wrong transfer changes brightness nonlinearly:

- Treating PQ as linear makes most values far too dark or incorrectly scaled.
- Treating linear data as sRGB applies an unwanted decoding curve.
- Treating Display P3 coordinates as sRGB changes saturated colors.
- Treating ACEScg as Rec.2020 produces a subtler but still real color error.

Do not choose whichever option appears closest on the current display. Return to the source application or its export settings and identify the actual encoding.

## EXR-specific behavior

OpenEXR pixels are commonly linear, but primaries are not guaranteed. The `chromaticities` attribute is optional and many applications omit it. HDR Finisher recognizes standard chromaticities for ACEScg, BT.2020, sRGB/Rec.709, and Display P3, plus selected OCIO interoperability IDs.

If chromaticities and `colorInteropID` conflict, manual review is required. If both are absent, the application deliberately avoids silently transforming unknown linear primaries.

The OpenEXR project explains why RGB channel names alone do not define color in its [technical introduction](https://openexr.com/en/latest/TechnicalIntroduction.html).

## HEIC/HEIF behavior

For supported Apple HDR photographs, the loader extracts the SDR image, auxiliary gain map, and Apple headroom metadata, then reconstructs an HDR working image. The authored SDR image is retained as a reference for neutral SDR defaults.

Not every HEIC is an Apple HDR gain-map image. A plain HEIC may be SDR, PQ, HLG, or otherwise encoded depending on its properties.

## Under the hood

The loader produces float32 RGB values, records the chosen source space and transfer, and calls the color normalization stage. Known linear RGB spaces are converted to ACEScg with CAT02 chromatic adaptation. PQ and HLG paths are decoded to luminance, scaled to the app convention, converted from the declared primaries to ACEScg, and sanitized. PQ and HLG use BT.2020 only when primaries are missing or unknown. HLG uses a 1,000-nit system assumption and the source primaries' luminance weights. Unknown linear primaries are retained without an irreversible gamut transform until the user resolves them.

Changing interpretation reloads the source and rebuilds the session; it is not a cosmetic viewer setting.

## Watch out for

- Tone-mapped EXRs that no longer contain the intended scene range
- Integer TIFFs labeled “32-bit” but bounded to an SDR-normalized range
- Layered/multichannel EXRs where the intended beauty RGB is ambiguous
- Lossy DWAA/DWAB compression for a finishing master
- ICC profile assignment instead of conversion in the source editor
- Negative scene values in non-RAW files: their existing decoder/normalization policy still applies; signed RAW development is not a blanket change to every format
- Sources above 10,000 nits: the PQ delivery path has a 10,000-nit ceiling

### RAW shadows and existing edits

Bayer RAW development retains noisy readings below the camera's black level
through Denoise and ordinary editing. They are processing data, not negative
light on screen: the final displayed/exported picture still has a black floor.
Use **Blacks** toward negative values to crush the deepest shadows deliberately,
or lift Blacks/Tone to taste. Exposure alone does not recreate the former clipped
development. This does not promise to remove coloured specks or high-ISO noise.

Reopening an existing RAW grade can make deep shadows darker or change their
colour/noise even though its saved sliders are unchanged. Old clipped previews
are regenerated. X-Trans demosaicing remains on the older unsigned decoder;
signed development and its end-to-end delivery checks are not yet release-qualified.

TIFF import honours all eight Orientation tag values in both Library and full-resolution loading. Embedded RGB ICC profiles on 8-bit and 16-bit integer TIFFs are applied to the samples, preserving 16-bit conversion precision rather than guessing from the profile name. Invalid, non-RGB and floating-point TIFF ICC encodings require an explicit source colour choice. This can correct the appearance of TIFFs previously interpreted by profile name alone.
