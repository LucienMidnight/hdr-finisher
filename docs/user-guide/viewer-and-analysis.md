# Viewer, Scopes, and Overlays

The viewer shows the current HDR or SDR branch. The analysis dock measures the processed branch independently of what the monitor can physically reproduce.

## Preview paths

On a supported GPU, the WebGPU canvas is both the interactive and settled authoring preview. Input events are coalesced to one render per animation frame, and settling does not request or decode a PNG/AVIF replacement. The CPU/export pipeline remains authoritative for Chrome Proof and final export.

Without WebGPU, the app uses the backend renderer and presents raw RGBA8 pixels in a persistent canvas. Native-scale CPU requests use bounded strips where the authored graph supports them. If that route cannot render the graph, the viewer keeps the last valid frame and reports the refusal; export quality is unchanged.

The preview shows full detail at all times, including while you drag a slider or zoom. When you let go of a slider, the picture you were looking at is already the finished one; the scopes and readouts catch up a moment later.

If dragging feels jerky on your computer, open **Preview** in the viewer toolbar (or **Settings > General**) and turn on **Faster dragging**. While you drag, the image may then look softer, and the viewer labels it **Coarse**. It sharpens as soon as you let go, and a soft image is never left on screen after you release. Zooming follows the same setting. It's off by default, and it never changes exports, peak readings or delivery checks.

This replaces the earlier Responsive / Balanced / Precise choice. Your earlier choice carries over without a prompt: Precise and Balanced become the default (off), and Responsive turns Faster dragging on.

## HDR and SDR viewing

**HDR Controls** shows the authored HDR rendition, transported to the browser as BT.2020/PQ when HDR presentation is available. On an SDR system, the backend produces a deterministic SDR-viewable representation so the interface remains usable, but that is not true HDR output.

**SDR Controls** shows the authored sRGB fallback.

The comparison icons select single frame, vertical split, horizontal split, side-by-side, or stacked viewing. HDR stays on the left or top and SDR stays on the right or bottom. The active **HDR Controls** or **SDR Controls** branch is highlighted; edits and scopes always follow that active branch while the other preview remains at its last settled result.

In single-frame mode, tap `V` (or click the active single-frame icon) to switch branches and hold `V` to peek at the other prepared branch. In a two-frame mode, `V` changes the active editing branch while both remain visible. Comparing branches is useful for composition and color continuity, but they are not intended to have identical highlight brightness.

### Two-frame comparisons are not always exact

In a two-frame layout the two panes are not guaranteed to show the same edit at the same resolution, and the viewer does not flag it when they differ:

- **Different edits.** Only the active branch re-renders as you work. The other pane keeps its last settled result and catches up when the editor is idle, so right after a change the two panes can come from different points in your edit history.
- **Different resolutions.** The other pane is rendered at the settled preview size, while the active pane follows the selected preview tier (up to **Full**) and your zoom. When those differ, the two panes are resampled differently.

Either difference can look like a grading difference, so don't read a two-frame view as a strict A/B. For a closer check, pause until both panes have settled before comparing.

## Zoom and resolution

- **Fit** processes enough pixels for the displayed image and filters it for the viewport.
- **100%** processes native source pixels in the visible region, with one processed pixel per device pixel after display scaling.
- The slider, plus/minus controls, or typed percentage set other zooms.

The old 1K/2K/4K/Full selector is available only as a **Legacy tier override** under **Settings > Diagnostics**, for troubleshooting. Normal preview processing follows the displayed view.

When the graphics card has room (see **Maximum GPU memory for previews** in **Settings > General**), the preview processes the whole image in one pass at every zoom. With a lower memory limit or a very large image it works in tiles instead, and when you're zoomed in it finishes the part you can see first. Both look the same. The Technical readout's **Processing** row says which one is in use.

When you open a photo or project, the Grade status line shows its name, the current stage and the elapsed time until the first picture is drawn. Longer opens show an estimated progress bar. Use **Cancel import** to stop a staged photo import.

After opening, the Grade status bar says **Loading fit resolution...** at Fit and other reduced zooms, and **Loading native resolution...** when it is working at source resolution. **Ready** means the visible picture is up to date at the current zoom. At **100%** and above that normally means native source scale. Above 100%, magnification does not add source information. For final delivery judgments, inspect the exported file as well.

Proxy resampling preserves float values and uses a high-quality filter, but downsampling can still hide single-pixel clipping or artifacts.

With **Navigate** set to **Always**, the thumbnail can appear just after
the new photo finishes importing. You do not need to zoom to bring it back.

Drag the **Navigate** window by the solid strip with two grip lines above its preview to
move it out of your way. Drag inside its thumbnail to pan the photo. Its
position stays while the app is open and resets on the next launch.

If you pan just after an edit, the outline can move slightly ahead of
the photo. The photo holds your edit in place until the new area is
ready, then follows the outline. Fine detail fills in when you stop.

## Crop editor

Choose **Crop**, then open the crop editor to keep composition controls beside the image. Aspect presets include freeform, original, common photo/video ratios, square, portrait ratios, and a custom width/height ratio. Selecting a ratio fits a centered crop inside the current bounds; dragging an edge or corner then preserves that ratio.

Composition guides include rule of thirds, golden ratio, adjustable grid, X pattern, and diagonal method. Guides are preview aids only and do not appear in the exported image. **Apply** commits the geometry edit; **Cancel** restores the crop that was active when the editor opened.

## Rotate and Straighten

Choose **Rotate** to open a second geometry draft alongside Crop. **Rotate left 90°** and **Rotate right 90°** turn the frame in quarter steps; **Flip H** and **Flip V** mirror it. A quarter turn resets the crop rectangle to the full frame, because the crop you had belonged to the previous orientation.

**Straighten** is a continuous -45° to +45° slider for leveling a tilted horizon or a verticals-lean angle. Drag it and the canvas rotates live behind a stationary alignment grid so you can judge the correction against a fixed reference.

Nothing in the Rotate draft affects the image until you press **Apply rotation**. Pressing **Cancel**, opening Crop, switching to another tool, changing the HDR/SDR lane, or leaving the Grade tab all discard the draft and restore the geometry you had before you opened Rotate.

**Reset** on the Crop & Rotate group returns rotation, flip, Straighten, the crop rectangle, and the aspect ratio to their defaults in one step. It does not touch Perspective — that module resets independently (see below).

## Perspective correction

Perspective fixes converging verticals or horizontals — for example, a building that leans inward toward the top of the frame — independently of Straighten. It lives in its own group below Crop & Rotate, with three sliders: **Horizontal**, **Vertical**, and **Rotate**.

There are two ways to correct perspective:

- **Manual sliders** — drag Horizontal and Vertical to counter the convergence directly. Rotate lets you dial in a small amount of roll as part of the same correction, separately from Crop & Rotate's own Straighten.
- **Guided correction** — choose **Vertical Guides** or **Horizontal Guides**, then drag both guide handles onto an edge in the image that should be parallel (a doorframe, a wall, a horizon). Guide placement does not change the preview by itself. Press **Apply Guides** once both handles are positioned to solve and preview the correction. You can place vertical guides and apply them, then place horizontal guides and apply those separately — the two corrections combine rather than replacing each other. Solving may introduce a small Rotate value alongside Horizontal/Vertical; this stays inside the Perspective module and never overwrites Straighten.

**Apply perspective** commits the module's current values — including any guide placement you haven't pressed Apply Guides on yet, which is solved first. **Cancel** discards everything back to whatever was committed before you opened the panel, and is disabled immediately after you press **Reset** (since pressing Cancel at that point would silently undo the reset); it re-enables the moment you make another adjustment.

**Reset** zeroes Horizontal, Vertical, and Rotate and clears any guide placement you were mid-way through positioning. It leaves Straighten and every other Crop & Rotate setting untouched.

## Histogram

The histogram counts processed values by brightness/channel. It answers questions such as:

- Is most of the photograph concentrated in shadows or midtones?
- Are highlights accumulating at the delivery ceiling?
- Does a color channel extend farther than the others?

For HDR, the x-axis is expressed in reference nits using the active 203- or 100-nit project setting. The scope retains fixed 100- and 203-nit guides and identifies the active reference. For SDR, it is normalized to the display range.

A histogram does not show where pixels occur in the image. A small but important specular highlight may be almost invisible in the count.

## Waveform

The waveform preserves horizontal image position and plots brightness vertically. It is often the best tool for placing diffuse white, faces, sky, windows, lamps, and other regions.

- **Composite** overlays RGB/luma information.
- **Luma** emphasizes brightness structure.
- **RGB Parade** separates channels to reveal casts, channel clipping, and unequal highlight behavior.

The waveform measures the processed rendition, not panel output. A 1,000-nit value remains measurable on a 300-nit SDR display even though the display cannot show it at that luminance.

## Vectorscope

The vectorscope plots chroma direction and saturation independently of image position. The center is neutral; samples farther from center are more saturated. Use it to compare color balance, watch saturated HDR highlights, and spot an unexpected cast that may be hard to see in the histogram.

The dashed line points toward a common skin hue. To judge a face, look at
the direction of its trace from the center. Moving farther out along the
line increases saturation. Leave room for the person's natural coloring
and the light in the scene. The same guide appears in HDR and SDR.

Vectorscope density is intentionally reduced during interaction and becomes more precise after the edit settles. It is a diagnostic of the authored rendition, not a gamut-compliance certification.

## Scope readout

Histogram, Waveform and Vectorscope show the following readings in HDR and SDR:

- **Peak (preview)** is the brightest point found in the preview. **Peak (estimate)** means a more detailed preview was measured, but the reading is still an estimate.
- **Brightest 1%** shows where the brightest 1% begins, so a few tiny highlights do not dominate the reading.
- **Median brightness** is the midpoint. Half the picture is darker. Compare this reading when matching the main tones in HDR and SDR.

HDR also shows **Above reference white**, the percentage above the project's reference white (203 or 100 nits), and **% > N nit**, the percentage above the current display's reported peak. The display number follows the window to another monitor and defaults to 1,000 nits when the app has no reading. It is a display report, not a measurement of the screen or a limit on your export.

## Technical and Diagnostics panels

Choose **Technical** in the scope-type menu for a short, plain-language summary that fits the scopes panel at any height:

- **Preview:** **View** (HDR or SDR, and the zoom), **Status** (Ready, Updating, or Coarse while you drag with Faster dragging on), **Detail** (full detail, or softer while dragging), and **Processing** (whole image or in tiles, with the memory setting in use).
- **Display:** **HDR on this display** (whether the viewer is really showing HDR, or an SDR simulation) and the **Monitor** the window is on.
- **Source:** the **File**, how it was interpreted, its **Encoding** (colours and transfer curve), the **Signal** type, the **Source peak** if the file declares one, the project's **Reference white**, and the **Bit depth**.

Choose **Diagnostics** for the full list behind it: render generations, processing scale, caches, the execution route and memory budget, the display probe (media queries, GPU and native Windows telemetry where available), and the complete source interpretation. It's intended for troubleshooting and bug reports.

Use either when the picture looks wrong before changing the grade. A display-path or source-interpretation problem should not be “fixed” with creative controls.

## False Color

False color replaces or overlays picture colors according to luminance zones. Presets include:

- Web HDR: 1,000-nit peak / 100-nit white
- BT.2408: 1,000-nit peak / 203-nit white
- BT.2408: 4,000-nit peak / 203-nit white
- SDR: 100-nit white

Choose the preset for the reference convention you are evaluating. The overlay does not change the grade or export.

Use false color to find diffuse-white placement, values entering the highlight range, and values approaching a target ceiling. Do not use it as a universal exposure recipe; different scenes legitimately distribute light differently.

## Zebras

Zebras mark values at or above the selected threshold. On the HDR branch, the threshold readout is tied to the app reference-nit mapping. On SDR, it relates to the normalized output range.

Use zebras to locate clipping risk or regions above a chosen delivery target. A zebra is a warning, not proof of clipping: gain-map delivery can adapt values above a display’s current headroom.

Zebras and false color follow your edits while you drag a slider. During the drag the overlay is drawn at a lower resolution and can trail the picture by a moment; when you release, it is redrawn for the final values at the settled preview size.

## Tone range and clipping previews

Hover or drag any of the five **Tone** controls, or their **Center/Width**
controls, to show where the range acts. The small curve uses stops from
photographic mid-grey and includes black/white protection and any combined
limiter reduction. A lower curve means less influence. It is labelled
**Pre-look neutral-ray range**: it describes qualification before the look,
not the brightness of the finished photo. Saturated pixels also depend on
their brightest channel. Local ranges include opacity, but not the shape of
the spatial mask. The same trace is drawn on the histogram or waveform.

Hold **Alt** (Windows) or **Option** (Mac) while dragging **Blacks** or
**Whites**, globally or locally, to inspect the finished image after Film
Look and the final cap:

- Whites uses a black background; Blacks uses a white background.
- Red, green and blue marks identify channels measurably clipped at the final
  cap. Multiple channels alternate rather than creating a new warning colour.
- Pale dots mean a channel only touches the endpoint; that alone is not proof
  of lost detail. Dashed RGB means a channel newly reached the endpoint since
  the gesture began, also not necessarily lost detail.
- In HDR, accent stripes mean above **100-nit SDR white**; warning stripes
  mean above the reported primary display's peak; pale marks show the
  **Highlight Compression target guide**. Display headroom is labelled
  **unknown** when telemetry is missing. This is not a screen measurement or
  an additional cap; the target is only guaranteed with HC enabled.

Release the modifier or mouse to return to the image. Escape, cancellation
or leaving Grade also clears the diagnostic. These previews do not change
the grade or export. Clipping uses a compact GPU image (up to 640 pixels on
the long edge), so isolated pixels can be missed. Values within 0.1% of the
white target count as touching to accommodate half-float precision. A CPU
preview still shows the range, but reports clipping preview unavailable.
Use full-size output/Proof for final delivery judgement.

## Scope accuracy and limits

On supported WebGPU paths, histogram, waveform, and vectorscope are generated from a compact render of the same current GPU output used by the visible preview. Unsupported geometry, proof/comparison states, and WebGPU fallback use the CPU scope path. Both routes describe the processed authored rendition; they are deterministic numerical diagnostics, not instruments measuring the screen. For the settled whole-picture peak, the GPU and bounded CPU routes can measure a more detailed frame independently of the compact distributions used to draw the scopes. If that measurement is unavailable, the panel labels the peak as coming from the preview.

The freshness badge can show **Updating**, **Preview**, **Settled**, or
**Refined**. Preview scopes use fewer samples during live edits. At a
magnified GPU view, the live estimate omits Denoise. It covers the whole
photo, including offscreen areas, unless a scope region is selected.
During zoom or when a fresh sample isn't
ready, the scope can hold the previous result until the picture settles.
The peak readout and clipping flag are calculated
separately from drawing normalization so a tiny highlight cannot be hidden
merely by the drawing scale.

They cannot reveal:

- Actual panel luminance
- Local-dimming halos
- Automatic brightness limiting
- Browser-specific display tone mapping
- Ambient-light adaptation
- Whether the monitor gamut is calibrated accurately

Combine scopes with [Chrome Proof](proof.md) and physical delivery checks.

## Watch out for

- Treating Preview scope density as full-source analysis
- Mistaking an SDR-compatible HDR preview representation for true HDR
- Reading 100% zoom as source resolution
- Using the wrong false-color reference white
- Correcting a monitor-mode problem in the image grade
- Assuming a clean scope guarantees an attractive or compatible result
- Dragging Perspective guide handles and expecting the preview to update before pressing Apply Guides
- Expecting Crop & Rotate's Reset to also clear a Perspective correction, or the reverse — the two reset independently

While Crop is open, only the area outside the crop frame is shaded. The
inside stays clear, and the shade follows the frame as you move or resize it.
