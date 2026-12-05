# Third-party notices

The standalone research adapter `prototypes/local-ai/sam_mask.py` adapts inference and
prompt-refinement behavior from darktable `src/common/ai/segmentation.c` and
`src/develop/masks/object.c`, Copyright (C) 2026 darktable developers, at
revision `20891f6c6fa7be995e5bf9dff9d1ee5062051773`. Both references are
GPL-3.0-or-later. The Python adapter retains this grant and the repository
includes the GPL text. It uses NumPy/SciPy with the released two-output ONNX
decoder, without darktable's UI, DenseCRF pass or vector tracing.
[Segmentation source](https://github.com/darktable-org/darktable/blob/20891f6c6fa7be995e5bf9dff9d1ee5062051773/src/common/ai/segmentation.c)
and [object tool](https://github.com/darktable-org/darktable/blob/20891f6c6fa7be995e5bf9dff9d1ee5062051773/src/develop/masks/object.c).
Meta's SAM 2.1 Tiny weights are Apache-2.0. Realcat's separate SkyWater-Seg
model card identifies its weights as MIT. Both graphs are user-prepared
research downloads, kept outside Git and application packages. Artifact
sources, digests and research limitations accompany the
[standalone prototypes](prototypes/local-ai/README.md).

The non-shipping classical Denoise research adapter in
`codebase/tools/denoise_eval/candidates/darktable_profiled.py` ports core maths
from darktable `src/iop/denoiseprofile.c` and `src/common/eaw.c`, revision
`b407398a1b9d03d552f59d7227bd3eff66045495`. Copyright (C) 2012–2026 and
2017–2024 darktable developers, respectively; GPL-3.0-or-later. It retains
the GPL notice and uses this repository's GPL text. No camera-profile database
or darktable runtime is bundled. The reference changes are documented in its
module header and in the classical prototype report.

`codebase/tools/denoise_eval/candidates/vendor/galosh/` retains the unchanged
FP32 C reference and header from luxgrain/GALOSH, revision
`11de0593cc8091933ad76d1d6d873f7dee537f15`, Copyright 2026 luxgrain, under
Apache-2.0, with its complete `LICENSE` and `NOTICE`. The opt-in offline build
uses a local serial OpenMP shim, omits two unused SSE helper definitions and
injects one photo-global dark anchor into the disposable build copy; originals
are unchanged. No model weights, third-party binary or system package is
included. The upstream provisional-patent disclosure and Apache contributor
patent-grant scope are recorded in the research report; no general patent
clearance is claimed.

The photo-framing geometry reference and measured conformance cases are from
Pedro C. Silva's [BorderMuse](https://github.com/pedrocsilva/bordermuse),
Copyright (c) 2026 Pedro C. Silva, under the MIT License. The dependency-free
Python reference is retained unchanged in
[`codebase/backend/hdr_finisher/vendor/bordermuse/`](codebase/backend/hdr_finisher/vendor/bordermuse/),
pinned to revision `83abc8e6594529867c044dabd350ddbe26b6fa59`.
The fixture corpus is unchanged; test imports and fixture paths are adapted
for HDR Finisher. The complete copyright, permission and warranty notice is
retained in the vendored `LICENSE` and
[`codebase/bin/licenses/bordermuse-MIT.txt`](codebase/bin/licenses/bordermuse-MIT.txt),
which the existing backend packaging specifications include. No BorderMuse
Apple renderer, Swift UI, artwork or CLI dependency is copied. HDR Finisher's
two-layer framing, viewer integration and GPU-first HDR/SDR composition are
host-owned extensions. The upstream source and measured cases remain unchanged
as the geometry reference and conformance evidence.

The isolated CPU Retouch prototype (`codebase/backend/hdr_finisher/retouch.py`)
adapts the PatchMatch nearest-neighbour propagation, shrinking random search
and patch-voting approach in Krita's
[`plugins/tools/tool_smart_patch/kis_inpaint.cpp`](https://github.com/KDE/krita/blob/72446d9edcc45d183ffb769353cef8913873cab5/plugins/tools/tool_smart_patch/kis_inpaint.cpp),
revision `72446d9edcc45d183ffb769353cef8913873cab5`, inspected October 21, 2026.
That file identifies Copyright 2017 Eugene Ingerman and SPDX
`GPL-2.0-or-later`. Its provenance credits original author Xavier Philippeau,
David Chatting's [PatchMatch](https://github.com/davidchatting/PatchMatch), and
the PatchMatch paper by Connelly Barnes, Eli Shechtman, Adam Finkelstein and
Dan B Goldman (SIGGRAPH 2009). These credits are retained; no files are copied
from the earlier project. The adaptation is distributed under GPL version 3
with HDR Finisher (see LICENSE), using the upstream later-version option.
Changes include NumPy batched propagation, float64 matching/float32 RGB
reconstruction, deterministic PCG64, strict whole-patch defect exclusion,
bounded regions and single-scale equal voting. The October 22 v2 local
quadratic tone continuation, edge/fit gating and donor-mean alignment are
HDR Finisher additions, not copied from Krita. No Krita, Qt, Boost or KDE
runtime dependency, image pyramid, colour conversion or application code is
included.

The v3 bounded coherent-donor search, contrast-aware context matching and
harmonic/screened boundary correction are also HDR Finisher implementations.
They preserve contiguous donor detail instead of averaging unrelated texture
samples. No further third-party source or application dependencies were added.

`tools/retouch_prototype.py` optionally calls OpenCV for comparison only.
The comparison originally used optional `opencv-python-headless` 5.0.0.93 /
OpenCV 5.0.0. Since October 27, native hue-mask colour smoothing also uses its
bilateral, box and Gaussian filters at runtime. It is now a pinned runtime
requirement; both PyInstaller specifications collect its native libraries and
full LICENSE.txt / LICENSE-3RD-PARTY.txt. OpenCV's top-level
[5.0.0 LICENSE](https://github.com/opencv/opencv/blob/5.0.0/LICENSE) is Apache-2.0;
the exact [inpaint.cpp](https://github.com/opencv/opencv/blob/5.0.0/modules/photo/src/inpaint.cpp)
also retains the Intel Open Source Computer Vision Library licence, Copyright
2000 Intel Corporation (BSD-style three-clause terms). No OpenCV source is
copied. Any future distribution of its binaries must retain the package's
full licence/third-party notices, not just this summary.

HDR Finisher's SDR gamut clipping adapts Bjorn Ottosson's analytic OKLab/sRGB
gamut-intersection reference implementation, Copyright (c) 2021 Bjorn Ottosson,
distributed under the MIT License. The source and license are available at
https://bottosson.github.io/posts/gamutclipping/ .

HDR Finisher uses Christoph Gohlke's
[`imagecodecs`](https://github.com/cgohlke/imagecodecs) library through `tifffile` to decode TIFF
compression and prediction schemes, including floating-point predictors. Imagecodecs is distributed
under the BSD 3-Clause License and bundles additional open-source codec libraries under their
respective licenses. Source distributions and packaged applications must retain the imagecodecs
license and the third-party license files shipped with the installed package.

JPEG XL import and export use the libjxl codec bundled by `imagecodecs`. libjxl is distributed under
the BSD 3-Clause License and includes a patent grant. Packaged applications must retain the libjxl
license shipped with imagecodecs.

RAW and DNG convenience import uses [`rawpy`](https://github.com/letmaik/rawpy), distributed under
the MIT License, and LibRaw, available under the LGPL 2.1 or CDDL 1.0 dual license. Camera/lens
correction uses [`lensfunpy`](https://github.com/letmaik/lensfunpy) and
[`Lensfun`](https://github.com/lensfun/lensfun). Lensfun code is LGPL-3.0 and its correction database
is CC BY-SA 3.0. Packages containing these components must retain their bundled license and database
attribution files.

HDR Finisher's NumPy opposed-color RAW highlight reconstruction adapts the algorithm and reference
math from darktable's `src/iop/highlights.c`, `src/iop/hlreconstruct/opposed.c`, and
`src/iop/hlreconstruct/segbased.c`, Copyright (C) 2010–2026 darktable developers. darktable is
distributed under GNU GPL version 3 or later. HDR Finisher is GPL-3.0 and retains the algorithm
name, versioned recipe identifier, implementation provenance, and this attribution.

> This product includes DNG technology under license by Adobe.

HDR Finisher can redistribute a locally or CI-built `ultrahdr_app` from Google's
[`libultrahdr`](https://github.com/google/libultrahdr) project. libultrahdr is distributed under the
terms of both the MIT License and Apache License 2.0. Binary distributions must include those license terms,
retain applicable copyright and attribution notices, and include the following upstream notice:

> This product includes Gain Map technology under license by Adobe.

The repository's Windows build helper copies libultrahdr's MIT, Apache, combined license, and Adobe
notice files into `codebase/bin/licenses/`. It builds libjpeg-turbo as a dependency and copies its
`LICENSE.md` there as well. Those files are included automatically by the PyInstaller folder build.

HDR Finisher itself remains GPL-3.0. These notices do not change the license of HDR Finisher source
code and must not be removed from packages that contain the optional encoder binaries.

HDR Finisher can redistribute statically built command-line tools from
[`libavif`](https://github.com/AOMediaCodec/libavif), which is distributed under the BSD 2-Clause
License. The macOS native-tool build copies the exact upstream license into
`codebase/bin/licenses/` together with the licenses and patent notices for the statically linked AOM,
libargparse, libjpeg-turbo, libpng, libwebp/SharpYUV, libyuv, and zlib dependencies. Packages containing
`avifenc`, `avifdec`, or `avifgainmaputil` must retain those files.

HDR Finisher vendors a selected set of outline SVGs from
[`Tabler Icons`](https://github.com/tabler/tabler-icons). Tabler Icons is Copyright (c) 2020-2026
Paweł Kuna and is distributed under the MIT License. The selected SVGs, pinned upstream revision,
UI mapping, and complete license text are retained in
`codebase/frontend/assets/icons/tabler/` and must remain present in source and packaged distributions
that include those icons.

HDR Finisher uses the full Afacad family from [Dicotype/Afacad](https://github.com/Dicotype/Afacad), Copyright 2023 The Afacad Project Authors, and IBM Plex Mono, Copyright 2017 IBM Corp. with Reserved Font Name "Plex". Both are under SIL Open Font License 1.1. The complete unmodified licences remain in `codebase/frontend/assets/fonts/afacad/OFL.txt` and `ibm-plex-mono/OFL.txt`, and must accompany source and packaged distributions. Afacad normal/italic static and variable faces are bundled; the variable faces are used at runtime. IBM Plex Mono is reserved for filenames and character-aligned readouts. Retired Source Sans 3, Gabarito and Space Mono assets retain their original family-specific OFL notices while present in the repository; the interface no longer loads them.

HDR Finisher's Film stock data is derived from Andrea Volpato's
[`spektrafilm`](https://github.com/andreavolpato/spektrafilm). The film and print-paper profiles
it is derived from are distributed under the Creative Commons Attribution-ShareAlike 4.0
International License (CC BY-SA 4.0). The HDR Finisher project modified that data by re-sampling it
into its own colour, density and print tables; the derived files in
`codebase/backend/hdr_finisher/film_stocks/` remain under CC BY-SA 4.0, carry an attribution string,
and are accompanied by an unmodified copy of `SPEKTRAFILM_LICENSE.txt` and a `CHANGELOG.txt` that
describes how they were made. The tables are produced offline by `codebase/tools/bake_film_stocks.py`.
HDR Finisher's Film stock engine is its own re-implementation, informed by spektrafilm's code, which
is distributed under GNU GPL version 3; this is compatible with HDR Finisher's GPL-3.0 license.
These files and notices must remain present in source and packaged distributions that include the
Film stock data.

The October 15, 2026 Film Look data expansion uses spektrafilm revision
`3bb2c2d2801ff68b92019cf1dbcbb133d60832bc`: all 20 camera stocks, including
Vision3, Verita, pushed Portra 800, C200, X-Tra 400, Ultramax and the four
slide films (Velvia, Provia, Ektachrome and Kodachrome). Negative-film tables
include their default print medium plus Kodak Vision 2383 and Fujifilm
Crystal Archive Type II; the other default is Kodak Portra Endura. Slides
are scanned directly. The modifications also include storing the sampled
numbers as shared compressed float32 arrays with JSON manifests. These
new files retain CC BY-SA 4.0; the complete stock/paper list and changes are
recorded in the film-data `CHANGELOG.txt`.

### spektrafilm print-curve morph

`codebase/backend/hdr_finisher/film_print_morph.py` is ported from Andrea
Volpato's spektrafilm `utils/morph_curves.py` at revision
`3bb2c2d2801ff68b92019cf1dbcbb133d60832bc`, under GPL-3.0, like HDR Finisher.
Source: https://github.com/andreavolpato/spektrafilm . The formulas are unchanged;
the source profile type annotation is replaced with a local duck type.
The fitted paper layers and scanner calibration in `film_stocks/controls.json`
are derived from the same CC BY-SA 4.0 profiles credited above, extracted by
`tools/bake_film_controls.py`; existing measured stock tables are unchanged.


### spektrafilm lens diffusion

`lens_filter.py` and `frontend/lens-filters.js` reimplement Andrea Volpato's
spektrafilm `model/diffusion.py` family shapes, halo-channel redistribution and
commercial strength mapping, plus `utils/fast_gaussian_filter.py`'s three-Gaussian
exponential surrogate, at GPL-3.0 revision `3bb2c2d`.
Source: https://github.com/andreavolpato/spektrafilm . HDR Finisher fits eight
RGB-weighted Gaussian lobes to the original 27-component response for each
filter. The lobes are cropped and normalized inside the existing spatial cap.
Explicit bounded kernels replace the upstream recursive large-sigma
implementation. Edge handling is clamped.

### Oklab conversions in the isolated HSL prototype

`codebase/tools/hsl-prototype/engine.mjs` and `gpu.mjs` adapt the linear-sRGB
to/from Oklab conversions by Björn Ottosson, using the matrix revision dated
January 25, 2021 in [A perceptual color space for image processing](https://bottosson.github.io/posts/oklab/),
accessed October 22, 2026. The author explicitly dedicates the conversion
code to the public domain (with MIT also offered). The prototype uses the
public-domain grant. Adaptations are JavaScript/WGSL ports with signed cube
roots for unbounded floating-point inputs. The multi-range selection,
mask composition and prototype interface are HDR Finisher code.

## ExifTool metadata helper (13.59; npm packaging 13.59.3)

ExifTool by Phil Harvey is distributed separately as an executable/script under
Perl's terms (Artistic License or GPL). The pinned PhotoStructure vendored
package includes the licence text, its MIT packaging licence and upstream source
in `bin/exiftool-runtime`; Windows also includes the Strawberry Perl runtime,
its notices and `Licenses_Strawberry_Perl.zip`. The Windows launcher is CC0.
The vendored stdin-EOF and image-hash-progress patches and their source are
included. Source: https://github.com/photostructure/exiftool-vendored.exe and
https://github.com/photostructure/exiftool-vendored.pl; upstream https://exiftool.org/.
The build fetcher verifies pinned SHA-512 package integrity before extraction.
macOS uses /usr/bin/perl; Debian declares perl as a dependency. Flatpak ships
Perl 5.42.0 from CPAN, under the Artistic/GPL dual terms, with Artistic and
Copying under /app/share/licenses/io.github.LucienMidnight.hdr-finisher.

Library reduced reading uses pyvips 3.2.0 (MIT) and the unmodified
pyvips-binary 8.18.7 wheel. Its Python wrapper notice is MIT; its native
libvips/dependency distribution declares LGPL-3.0-or-later. Upstream libvips
is LGPL-2.1-or-later. Wrapper notices, LGPL 2.1/3.0 and GPL 3.0 texts, and the
native distribution's complete component/license list are retained under
`codebase/bin/licenses/pyvips-*` and `libvips-*`, included by both backend
packaging specifications. Native component notices are copied from:
https://github.com/kleisauke/libvips-packaging/blob/v8.18.7/THIRD-PARTY-NOTICES.md.
Source and build instructions:
https://github.com/libvips/pyvips,
https://github.com/kleisauke/pyvips-binary,
https://github.com/kleisauke/libvips-packaging/tree/v8.18.7,
https://github.com/libvips/libvips.
The native DLL remains replaceable; no libvips source is vendored or modified.
Existing Grade, Proof and export decoders do not use this route.

Bebas Neue, Copyright © 2010 by Dharma Type, is bundled under the SIL Open Font License 1.1. The regular face is used for titles and tab names. Its licence is included at `codebase/frontend/assets/fonts/bebas-neue/OFL.txt` and must accompany source and packaged distributions.

Sofia Sans Semi Condensed is bundled from the official [Google Fonts repository](https://github.com/google/fonts/tree/main/ofl/sofiasanssemicondensed), Copyright 2019 The Sofia Sans Project Authors. It was the title face until November 7, 2026 and is no longer loaded. Its SIL Open Font License 1.1 is included at `codebase/frontend/assets/fonts/sofia-sans-semi-condensed/OFL.txt` and must accompany source and packaged distributions.

JPEG XL metadata inspector: hdrf-jxl-info is built against the official libjxl
v0.12.0 Windows shared SDK (https://github.com/libjxl/libjxl/releases/tag/v0.12.0).
Bundled jxl.dll and jxl_cms.dll use the BSD-style libjxl license; Brotli DLLs
use MIT; Highway uses Apache-2.0; skcms uses BSD-style terms. Complete upstream
notices are in codebase/bin/licenses/LICENSE.libjxl, LICENSE.brotli,
LICENSE.highway and LICENSE.skcms. Source and reproducible build instructions
are in codebase/tools/jpegxl-info. These notices accompany packaged copies.

RawTherapee LMMSE research: the unmodified `rtengine/lmmse_demosaic.cc` from
RawTherapee commit `64c2d90a3248c7ad41842d9162368858b61aac6a` is retained in
`codebase/tools/denoise_eval/candidates/vendor/rawtherapee/`, under GPL-3.0-or-later
(repository-root `LICENSE`). Copyright (c) 2004-2019 Gabor Horvath; RawTherapee
adaptation by Jacques Desmis (2013), speed/memory refinements by Ingo Weyrich
(2015), following Zhang and Wu's 2005 LMMSE demosaicing paper. The research-only
shim adapts the same commit's `rtengine/color.h`, `rtengine/color.cc` and
`rtengine/LUT.h` gamma/lookup definitions; signed-domain changes and exact file
hash are documented in that folder's `NOTICE`. No production import, binary,
dataset, model weight or photograph is added by this experiment.
