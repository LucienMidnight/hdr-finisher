# Implementation Traceability

This index maps user-facing areas to their current state model, implementation, and documentation. It is a maintenance aid, not a substitute for reading the code.

## Workflow and diagnostics

| User area | State/API | Backend/frontend implementation | Manual |
|---|---|---|---|
| Import/eject/test pattern | Session routes | `main.py`, `sessions.py`, `loader.py`, `test_pattern.py`, `session-import.js` | [Import](user-guide/import.md) |
| Interpretation | `SourceInterpretationOverride` | `loader.py`, `color.py`, interpretation UI in `session-import.js` | [Import](user-guide/import.md) |
| Metadata/classification | `SourceImageDescriptor`, `MetadataPayload`, `HDRAnalysis` | `metadata.py`, `analysis.py`, `loader.py` | [Import](user-guide/import.md) |
| HDR/SDR viewer | `PreviewRequest`, `PreviewKind` | `preview.py`, `render_cache.py`, `preview-scheduler.js`, `webgpu-preview.js`, `preview-pipeline.js` | [Viewer](user-guide/viewer-and-analysis.md) |
| A/B and zoom | Frontend state | `lanes-compare.js`, `zoom-navigation.js`, `styles.css` | [Viewer](user-guide/viewer-and-analysis.md) |
| Histogram/waveform/parade | `ScopeResponse` tier/generation/peak | `scopes.py`, scope cache, scope drawing in `scope-drawing.js` | [Viewer](user-guide/viewer-and-analysis.md) |
| Preview resolution | Preview settings | scheduler/refinement and proxy selection in `preview-sizing.js` | [Viewer](user-guide/viewer-and-analysis.md#preview-paths) |
| False color/zebras | `SharedAdjustments.overlay_*` | `overlay.py`, overlay UI in `overlay-ui.js` | [Viewer](user-guide/viewer-and-analysis.md) |
| Technical panel | Session/display/preview payloads | `display_probe.py`, `info-panels.js` | [Viewer](user-guide/viewer-and-analysis.md) |
| Crop | `GeometryAdjustments.crop`, `.ratio_mode`, `.custom_ratio` | `apply_geometry` in `finishing.py`, crop editor in `geometry-tools.js` | [Viewer](user-guide/viewer-and-analysis.md#crop-editor) |
| Rotate/Flip/Straighten | `GeometryAdjustments.rotation`, `.flip_horizontal`, `.flip_vertical`, `.straighten_angle` | `apply_geometry`, `_rotate_to_valid_pixels` in `finishing.py`, Rotate draft in `geometry-tools.js` | [Viewer](user-guide/viewer-and-analysis.md#rotate-and-straighten) |
| Perspective (manual + guided) | `GeometryAdjustments.perspective_horizontal`, `.perspective_vertical`, `.perspective_rotate` | `apply_geometry`, `solve_perspective_guides`, `_warp_perspective_to_valid_pixels` in `finishing.py`, `/api/session/{id}/perspective-solve`, Perspective draft in `geometry-tools.js` | [Viewer](user-guide/viewer-and-analysis.md#perspective-correction) |

## HDR grade

| UI group/control | Model field(s) | Processing function/area | Manual |
|---|---|---|---|
| Tone bypass/reset | `hdr.tone_section_enabled` | `_apply_hdr_adjustments` | [HDR grade](user-guide/grade-hdr.md#tone) |
| Exposure | `hdr.exposure` | `_apply_hdr_base_adjustments` | [HDR grade](user-guide/grade-hdr.md#exposure) |
| Highlights bypass/reset | `hdr.highlight_section_enabled` | `_apply_hdr_adjustments` | [HDR grade](user-guide/grade-hdr.md#highlights) |
| Highlight Compression | `hdr.highlight_compression_mode`, `highlight_compression_start_nits`, `highlight_compression_target_nits`, `highlight_compression_softness`, `highlight_compression_peak_*`, `highlight_compression_bias`, `highlight_compression_color_handling` | `_compress_scene_highlights`, `_tone_adjusted_source_peak_nits`, `hdrPeakFit`, `hdrSoftCeiling` | [HDR grade](user-guide/grade-hdr.md#highlight-compression); [technical reference](technical/highlight-compression.md) |
| Contrast/Pivot | `hdr.contrast`, `contrast_pivot` | `_apply_luminance_section_controls` | [HDR grade](user-guide/grade-hdr.md#contrast-and-pivot) |
| Exposure Bands | `hdr.tone_equalizer_*` | `_apply_hdr_tone_equalizer`, monotonic mapping helpers | [HDR grade](user-guide/grade-hdr.md#exposure-bands) |
| Temperature/Tint | `hdr.white_balance_kelvin`, `hdr.tint` | `_apply_white_balance` through `_apply_hdr_color` | [HDR grade](user-guide/grade-hdr.md#color) |
| Saturation/Vibrance | `hdr.saturation`, `hdr.vibrance` | `_apply_saturation_vibrance` | [HDR grade](user-guide/grade-hdr.md#saturation) |
| RGB Primaries/Tint | `hdr.*_hue`, `hdr.*_purity` | `rgb_primaries_adjustment_matrix` | [HDR grade](user-guide/grade-hdr.md#rgb-primaries) |
| Curves | `hdr.curves_section_enabled`, channel curves | `_apply_curves`, `_apply_curve_set` | [HDR grade](user-guide/grade-hdr.md#curves) |
| Film Look | `hdr.film_look_section_enabled`, `hdr.film_look.*`, `shared.film_grain_seed` | `_apply_film_look` and ordered module helpers | [HDR grade](user-guide/grade-hdr.md#film-look) |

## SDR grade

| UI group/control | Model field(s) | Processing function/area | Manual |
|---|---|---|---|
| Exposure | `sdr.exposure` | SDR branch entry processing | [SDR grade](user-guide/grade-sdr.md#tone) |
| Highlight Compression | `sdr.highlight_section_enabled`, `sdr.highlight_compression_*` | `_compress_sdr_highlights`; `sdrPeakFit` / `sdrSoftCeiling` | [SDR grade](user-guide/grade-sdr.md#highlight-compression) |
| Exposure Bands / Match HDR bands | `sdr.tone_equalizer_*` | `_apply_sdr_tone_equalizer`; frontend one-shot copy | [SDR grade](user-guide/grade-sdr.md#exposure-bands) |
| Contrast/Pivot | `sdr.contrast`, `contrast_pivot` | `_apply_luminance_section_controls` | [SDR grade](user-guide/grade-sdr.md#contrast-and-pivot) |
| Match HDR colors / Reset | HDR and SDR color/primary fields | Frontend one-shot slider copy/reset | [SDR grade](user-guide/grade-sdr.md#match-hdr-colors) |
| Independent color | SDR color/primary fields | `_apply_hdr_color` via SDR conversion path | [SDR grade](user-guide/grade-sdr.md#match-hdr-colors) |
| Curves | SDR channel curves | `_apply_curves` on the shared scale | [SDR grade](user-guide/grade-sdr.md#tone-and-curves) |
| Match HDR film look / independent Film Look | `sdr.film_look_section_enabled`, `sdr.film_look.*`, shared seed | Frontend one-shot deep copy; `_apply_film_look` | [SDR grade](user-guide/grade-sdr.md#match-hdr-film-look) |

## Shared tools and local edits

| Area | Implementation | Manual |
|---|---|---|
| Blacks through Whites | `tone.py`, `tone-engine.js`, `tone-preview-ui.js` | [Tone](user-guide/grade-hdr.md#tone) |
| Bloom | `bloom.py`, `adjustments.py` | [Bloom](user-guide/grade-hdr.md#bloom) |
| Masks and local grades | `local-adjustments-ui.js`, `mask-controls.js`, `mask-raster.js` | [Local](user-guide/local-adjustments.md) |
| Retouch | `retouch-ui.js`, `retouch.py`, `retouch-gpu.js` | [Retouch](user-guide/local-adjustments.md#hue-selection-and-retouch) |
| Noise removal | `denoise-ui.js`, `grain-route.js`, `denoise_filters.c` | [Denoise](user-guide/denoise.md) |
| Library and saved grades | `photo-library.js`, `project-documents.js`, `saved_grades.py` | [Saving](user-guide/projects.md) |

## Proof and export

| User area | State/API | Implementation | Manual |
|---|---|---|---|
| Proof artifact | `ProofArtifactRequest/Response` | `proofing.py`, `/api/proof/artifact` | [Proof](user-guide/proof.md) |
| Fixed/Auto/Full target | `ProofReconstructionTarget` | proof reconstruction and display selection | [Proof](user-guide/proof.md#optional-display-simulation) |
| Windows display list | `/api/display` | `display_probe.py` | [Windows](setup/windows.md#what-hdr-finisher-can-read) |
| JPEG Ultra HDR export | `ExportSettings` JPEG fields | `JPEGUltraHDRExportBackend` | [Export](user-guide/export.md#jpeg-ultra-hdr) |
| AVIF gain map export | `ExportSettings.quality` | `AVIFGainMapExportBackend` | [Export](user-guide/export.md#avif--gain-map) |
| SDR PNG export | `ExportSettings` | `SDRPNGExportBackend` | [Export](user-guide/export.md#png-sdr) |
| SDR JPEG export | `ExportSettings.quality`, `jpeg_chroma_subsampling` | `SDRJPEGExportBackend` | [Export](user-guide/export.md#jpeg-sdr) |
| SDR JPEG XL export | `ExportSettings.quality` | `SDRJPEGXLExportBackend`, `jpegxl.py` | [Export](user-guide/export.md#jpeg-xl-sdr) |
| JPEG XL HDR export | `ExportSettings.quality`, `jpegxl_precision` | `JPEGXLHDRExportBackend`, `jpegxl.py` | [Export](user-guide/export.md#jpeg-xl-hdr) |
| Hosting verification | CLI/local report | `hosting_probe.py`, `verify_hosted_gainmap.py` | [Export](user-guide/export.md#validate-publication) |

## Tests by behavior

| Behavior | Primary automated coverage |
|---|---|
| Source loaders and fixture interpretation | `test_loader_fixtures.py`, `test_core.py` |
| Adjustments and curves/equalizer/color | `test_adjustments.py` |
| API contracts and session paths | `test_api.py` |
| Preview/display/performance pipeline | `test_preview_display.py`, `test_render_cache.py`, `test_performance_pipeline.py`, `tests/performance/preview-performance.js` |
| Frontend labels/state contract | `test_frontend_*_contract.py` |
| Capabilities | `test_capability_gates.py` |
| AVIF inspection | `test_avif_info.py` |
| Ultra HDR encoding/validation | `test_ultrahdr_export.py` |
| Proofing/reconstruction | `test_proofing.py` |
| Hosting survival inspection | `test_hosting_probe.py` |
| Folder picker behavior | `test_folder_picker.py` |

Requirement-level coverage is maintained alongside the automated suites under `codebase/tests/`.

## Source of truth

Use the [master and module PRDs](product/PRD.md) for intended behaviour and the
[code map](technical/code-map.md) to locate the implementation. Check the
current result with the relevant test. If they differ, record the discrepancy
before changing an output guarantee. The [catalogue](technical/test-catalogue.md)
lists current coverage.

## November 11 release documentation refresh

- Two-click Heal/Clone and labelled repair circles: `frontend/retouch-ui.js`,
  `tests/retouch-interaction.js`; Grade PRD November 8 decisions.
- Context tool keys: `frontend/key-hints.js`; user guide shortcuts.
- Export log and status: `frontend/export-ui.js`, `tests/control-panel-polish.js`.
- Film Format dropdown and Local shared-mask note: `frontend/index.html`.
- Indexed Smart Album opening: Photo Library PRD November 11 decisions and
  `tests/library-smart-albums.js`.
- Button selection uses a neutral pressed plate; accent outlines no longer
  mark selection (component-sheet rules in the Grade PRD).
