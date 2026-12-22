# HDR Finisher

HDR Finisher is a free desktop photo editor for photographers and 3D artists publishing HDR images. Start with a camera RAW, a render or a finished photo. Bring out bright details on an HDR display, then decide how the same picture should look on an ordinary screen.

**[Download 0.9.4 · technical alpha](https://github.com/LucienMidnight/hdr-finisher/releases/tag/v0.9.4)** · [Release notes](RELEASE_NOTES.md) · [0.9.4 manual](https://github.com/LucienMidnight/hdr-finisher/blob/v0.9.4/docs/README.md) · [Development manual](docs/README.md)

This branch contains work towards v1. Private test builds may also say 0.9.4. Use the build commit when reporting a problem. Projects and presets from early builds may need to be recreated. See [known limitations](docs/known-limitations.md).

## Install

Download the package for your system and verify it against the accompanying SHA-256 list. Windows builds are unsigned and Mac builds are unnotarized. See [installation and hardware requirements](docs/getting-started/install-and-run.md).

| System | Memory | Download |
|---|---|---|
| Windows 11 x64 | 16 GB | Setup or portable executable |
| macOS on Apple silicon | 8 GB | Open the DMG and drag HDR Finisher to Applications, or use the ZIP |
| Linux x86_64 | 8 GB | Debian package or Flatpak. Physical HDR validation on [Wayland](docs/setup/linux.md) is still open. |

Use hardware WebGPU and a window at least 1100 × 720. CPU fallback can be slower. An SDR screen lets you edit and read HDR levels with the scopes. To judge the highlights by eye you need an HDR display.

## From first edit to delivery

1. In **Library**, choose **Add a folder**, select a writable folder and click **Pin folder**. Double-click a photo. Autosave keeps edits in a small `.hdrf` file beside it. Keep the two together when you back up.
2. In **Grade**, adjust exposure and set a highlight limit in nits. In **SDR grade**, try **Match HDR**, then adjust the result for screens without HDR.
3. In **Proof**, choose JPEG Ultra HDR or AVIF with a gain map. Build a proof and compare **Auto** with **Force SDR**. Both views come from one encoded file.
4. In **Export**, choose a format and destination, then click **Export…**. Check the published image too. Some sites strip gain maps when they resize photos.

[Five-minute walkthrough](docs/getting-started/quick-start.md) · [Saving and reopening](docs/user-guide/projects.md) · [Display setup](docs/setup/monitors.md)

## How it works

- **Two grades in one file.** JPEG Ultra HDR and gain-map AVIF carry your SDR picture and the information needed to reconstruct HDR. Compatible imports keep the SDR base.
- **Controlled highlights.** With Highlight Compression on, the finished HDR picture is limited to your target. Export and Proof check the encoded result, allowing up to 1% for encoder rounding. A larger overshoot requires correction or the file is refused.
- **Local editing.** The desktop app processes photos locally in a scene-linear ACEScg working space. New projects use 203 nits for HDR reference white. Editing leaves the original pixels untouched.

## Supported formats

### Open

| Kind | Formats | Notes |
|---|---|---|
| Camera RAW | `.arw` `.cr2` `.cr3` `.nef` `.nrw` `.raf` `.rw2` `.orf` `.ori` `.pef` `.srw` `.dng` | Decoded with LibRaw, with signed AHD development for supported Bayer sensors. Includes Fujifilm X-Trans, highlight reconstruction and automatic Lensfun lens correction. DNG import is experimental. |
| Scene-linear HDR | OpenEXR, 32-bit float TIFF, Radiance HDR, PFM | The preferred handoff from other editors and 3D renderers. |
| HDR with a gain map | JPEG Ultra HDR, AVIF (ISO 21496-1), supported iPhone HEIC | The file's SDR base becomes the SDR rendition. |
| Encoded HDR | AVIF and 16-bit TIFF in PQ or HLG, JPEG XL | |
| SDR | JPEG, PNG, TIFF, BMP, HEIC | Opens as the file, ready to be extended into HDR. |

### Export

| Format | What you get | Best for |
|---|---|---|
| **AVIF + gain map** | SDR base (8, 10 or 12-bit) plus a 10-bit gain map, ISO 21496-1 | The best balance of quality and file size for HDR on the web |
| **JPEG Ultra HDR** | 8-bit SDR JPEG plus a gain map, Ultra HDR v1 and ISO 21496-1 metadata | Widest compatibility: any JPEG viewer shows the SDR picture |
| **JPEG XL HDR** | Direct Rec.2020 PQ at 10, 12 or 16-bit integer, or 16 or 32-bit float | Archival or very large HDR images. No SDR fallback. Viewer support varies |
| **JPEG / PNG / JPEG XL (SDR)** | The SDR rendition on its own (PNG up to 16-bit) | Plain SDR delivery |

Export presets can resize, sharpen for output, choose what metadata to keep, and write several versions of each photo in one run, for example an HDR AVIF and an SDR JPEG.

## Editing tools on this branch

- **Library.** Browse folders as a grid, filmstrip or full screen, and compare two photos side by side. Rate, label, tag, and build manual and smart albums. Use focus and exposure overlays, virtual copies, and copy and paste of selected parts of a grade.
- **RAW development.** Camera RAW opens straight into an HDR grade, with lens correction and white balance in floating point.
- **HDR and SDR grading.** Tone, Highlight Compression, Exposure Bands (a tone equalizer), Color, Color wheels, Curves, Detail, Vignette, and crop, straighten and perspective correction. Match HDR builds a starting SDR from your finished HDR grade.
- **Local adjustments.** Brush, gradient, luminance-range, hue-range and freeform path masks, which can be combined, each with its own grade.
- **[Denoise](docs/user-guide/denoise.md)** with Clean Grain and experimental Deep Clean, and **Black & White** with eight colour sliders.
- **Film Look.** Negative and slide film stocks, print papers, push/pull, grain and halation. Use Bloom for a soft glow around bright areas. The film and paper data comes from Andrea Volpato's [spektrafilm](https://github.com/andreavolpato/spektrafilm), whose physical film simulation also guided HDR Finisher's own engine.
- **Scopes and full-resolution preview.** HDR waveform and histogram in nits, and true source pixels at 100% zoom, even on 40-megapixel files.
- **Batch export.** Export a whole selection in the background with a preset, with pause, cancel and a result for each file.

**Retouch** offers Inpaint, Heal and Clone. See [Local adjustments and Retouch](docs/user-guide/local-adjustments.md#hue-selection-and-retouch).

## Development and contributions

The editor uses Electron, HTML, CSS, JavaScript and WebGPU. Python 3.12, FastAPI and NumPy handle file processing, encoding and the CPU renderer. Install Git, Node.js with npm and the [platform prerequisites](docs/technical/development.md). From the repository root run `./codebase/tools/setup.sh` on macOS or Linux, or the following in Windows PowerShell.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\codebase\tools\setup.ps1
```

Start the editor with `npm --prefix codebase/desktop start`. See the [architecture](docs/technical/architecture.md), [code map](docs/technical/code-map.md), [checks on changes](docs/technical/development.md#checks-on-changes) and [documentation guide](docs/contributing/documentation.md).

[Report a bug or suggest a feature](https://github.com/LucienMidnight/hdr-finisher/issues/new/choose). Describe your build and system and the smallest steps that show the problem. Remove personal paths, location data and private photographs before posting. For code contributions, keep each change focused and include a check that demonstrates the result.

## Acknowledgments

Photo-framing geometry reference code and measured test cases are from
Pedro C. Silva's [BorderMuse](https://github.com/pedrocsilva/bordermuse)
(MIT License, Copyright (c) 2026 Pedro C. Silva). HDR Finisher extends this
reference with independent two-layer geometry, attached viewer controls and
GPU-first HDR/SDR composition. See the
[retained MIT license](codebase/bin/licenses/bordermuse-MIT.txt) and
[third-party notices](THIRD_PARTY_NOTICES.md).

## License

[GPL-3.0-only](LICENSE). Bundled encoders and tools, including ExifTool (Artistic License or GPL) and, on Windows, its Strawberry Perl runtime, keep their own licenses. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Created by Steven Funcke ([@LucienMidnight](https://github.com/LucienMidnight)). If HDR Finisher is useful to you, you can [donate via PayPal](https://www.paypal.com/ncp/payment/TMM9TRHJUUTJS).
