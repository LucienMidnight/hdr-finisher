# Grade the HDR Rendition

The HDR branch defines the brightest intended rendition. It remains scene-linear in ACEScg while you grade it, then becomes BT.2020/PQ for HDR preview and export.

## Starting with an SDR grade

“Start HDR from SDR” is not available yet. Its research version did not retain
brightness and colour closely enough across the test photos, so it has no
button and cannot replace your HDR grade. SDR cannot restore highlights or
colours already lost in an SDR image; a future version must use the original
scene/HDR-capable source for those highlights. For now, grade HDR separately
and enable Highlight Compression when you need a guaranteed delivery peak.

## Panel order and Peak

For help with a slider, pause over its label or track for 2.5 seconds.
You can also use Tab to focus the slider. Pause over an editable number
to see its allowed range and how to type a value. Press Escape to dismiss help.

Turn on **Solo** in the Control Panel header to close other modules as
you open one in Global or Local. Closing a module keeps its effect.
Solo scrolls the panel when needed to keep the new title in view.
It starts off each time you launch the app.

When you move a slider, the triangle under its track marks the starting
value. Click **+** beside Shadows, Midtones or Highlights to see **Center**
and **Width**. Beside Sharpen it opens **Radius** and **Threshold**.
Click **−** to hide those settings. Their effect stays on.

Below RAW highlight recovery, Denoise, Crop & Rotate and Perspective, both grade
lanes show: Highlight Compression → Tone → Exposure Bands → Curves → Color
sliders → HSL → Color wheels → Black & White → Detail → Film Look → Bloom → Vignette.
This browsing order does not change the order in which the image is processed.

Opening a section does not change the width of the controls. The vertical
scrollbar track stays visible, and its thumb and arrows appear only when
there is more to scroll.

Highlight Compression starts with **Peak**, the intended delivered HDR target,
then Mode and the controls that apply to that mode. The graph and Advanced
highlight controls follow. Peak remains available in every mode. The section
still has its normal collapse, bypass, reset and preset controls.

If the app knows your display's peak and your target exceeds it, a note below
Peak explains that your display cannot show the full target. **Use this display**
sets Peak to that display's reported brightness, rounded to the slider's 25-nit
step within 200–10,000 nit. One Undo restores your previous settings. Nothing
changes automatically: Peak describes delivery, not the current screen. No note
appears when the display peak is unknown or the target fits. At the slider's
minimum, a dimmer display may still be unable to show the full target.

## A practical grading order

1. Establish overall exposure and diffuse-white placement.
2. Shape highlights without flattening the scene.
3. Correct broad color.
4. Use brightness-selective tools for local tonal populations.
5. Refine the five-control Tone block or Curves.
6. Add the Film Look after the grade is stable.
7. Check the waveform, lower-headroom proof targets, and SDR branch.

Section bypass buttons let you audition a group without destroying its settings. **Reset** returns only that group to defaults.

Every numeric readout can also be typed directly, including controlled values beyond normal slider travel. See [Grading Controls Reference](grading-controls-reference.md) for keyboard behavior, plain-language control descriptions, and all slider and direct-entry limits.

## Tone

### Exposure

Multiplies scene-linear RGB by `2^EV`. A +1 EV change doubles linear light; -1 EV halves it. Exposure moves everything, including diffuse white and specular highlights.

Use it for global placement, not to solve only one bright region.

### Contrast and Pivot

Contrast expands or compresses tonal separation around Pivot. The HDR pivot is a scene-linear value; its neutral default is near `0.18`, which maps to the active project HDR Reference White. New projects use 203 nits. See [HDR Reference White](hdr-reference-white.md).

Changing contrast can also change apparent saturation and highlight placement. Recheck the scope after using it.

### Blacks, Shadows, Midtones, Highlights and Whites

Use **Whites** to brighten a white shirt or snow, and **Highlights** to
adjust detail in bright surfaces such as clouds or sunlit skin. Whites
starts gradually above middle grey and continues into bright reflections,
with a gentler effect on the brightest glints. Its range follows reference
white, so changing Target Peak leaves the selected tones in place.

Use **Blacks** to deepen dark fabric or lift the darkest tones. Moving it
left can bring the deepest shadows to black. **Shadows** reaches further
into darker detail. **Midtones** adjusts the middle of the picture.

All five use the brightness entering Tone, after Exposure Bands and before
Film Look. They can overlap. **Center** places Shadows, Midtones or
Highlights in stops from photographic middle grey (18% of reference white).
**Width** sets the full range in stops. Very narrow or strongly overlapping
settings may have less effect to preserve tonal order.

Global and Local use the same controls. Hover to see the range on the
histogram. Option-drag on Mac or Alt-drag on Windows to [check Blacks and
Whites clipping](grading-controls-reference.md#checking-blacks-and-whites-clipping).
Highlight Compression sets the final ceiling. Peak Fit can reshape other
highlights as the peak moves. Fixed cap keeps the compression curve fixed.

HDR mid-grey is scene-linear .0324: 36.54 nits with 203-nit project Reference
White. Contrast Pivot retains its separate existing meaning; it is not Center 0.

## Highlights

Highlights is a separate, independently bypassable output section. It runs after the creative grade, output finishing, and grain, so changes in Tone, Exposure Bands, color, curves, local adjustments, and Film Look are all included in its measurement.

### Highlight Compression

**Fixed cap** leaves values below Start unchanged, then smoothly compresses brighter colours toward Target Peak using one hue-preserving RGB multiplier. It does not measure the photo's peak and uses only Start and Target Peak (SDR Target is fixed at display white). Peak Fit, Soft Ceiling and Clip keep their controls and defaults.

Use **Peak Fit** for most HDR work. It measures the finished highlight peak with Texture and Clarity excluded, constructs a smooth curve in stops, and anchors that peak exactly at **Target Peak**. Unlike a nearly flat ceiling, its **Highlight Detail** control can retain a positive slope at the brightest end, which helps rounded reflections and emissive objects keep visible shape.

- **Start** protects tones below the shoulder. When an extreme source peak, low target, and high detail cannot all fit above Start without reversing the curve, Peak Fit automatically widens the shoulder below the requested value. The transfer graph shows the actual curve and its caption reports the effective start.
- **Target Peak** is the brightest intended luminance after the Highlights section and the upper anchor of Peak Fit.
- **Highlight Detail** is the local stop contrast retained at the source peak. Its default is 35%, which keeps shape in bright fixtures and reflections. Lower it when the peak still feels too sharp or when you want more near-peak samples gathered close to Target Peak. At 0%, the endpoint tangent is flat and peak regions can look more plateaued.
- **Soft Ceiling** is the former asymptotic compressor. Its **Softness** control is useful when you do not want a measured peak anchor, but extreme inputs can bunch together near the ceiling.
- **Clip** applies a strict linear BT.2020 per-channel ceiling at Target Peak. It is useful as a final legalizer and deliberately produces a hard clipped endpoint.

The compact graph plots input nits horizontally and output nits vertically. The dashed diagonal means no compression; the cyan curve shows the active mapping. In **Advanced highlight controls**, choose the absolute maximum, a robust measurement that ignores isolated pixels, or a manual source peak. **Compression Bias** redistributes contrast through the shoulder without moving its endpoints.

**Highlight Color** controls both which peak enters the compressor and what happens to saturated highlights. **Smooth color rolloff** is the default when compression is enabled: it measures the brightest linear BT.2020 channel and applies the same smooth Peak Fit shoulder independently to each channel. Dominant channels compress first, reducing harsh magenta/green/blue transitions and gradually approaching white without brightening weak channels. **Preserve color** measures ACEScg luminance and scales RGB together, retaining exact hue and channel ratios but allowing a saturated channel to extend above Target Peak. **Neutralize peak** retains the older grouped behavior and forces extreme colored highlights to converge to white at the endpoint.

The Highlight Compression section starts bypassed, with Peak Fit and Smooth color rolloff preselected. Use the section bypass button as the single on/off control. Once enabled, automatic peak measurement follows the chosen color mode: BT.2020 maximum channel for Smooth color rolloff, ACEScg luminance for Preserve color, or ACEScg maximum channel for Neutralize peak. Manual Source Peak specifies the final pre-compression peak. Peak Fit runs after the whole grade and finishing path.

The implementation contract and CPU/GPU parameter mapping are documented in [Highlight Compression Technical Reference](../technical/highlight-compression.md).

Peak Fit's Target Peak is the endpoint for the measured final-grade signal. Preserve color may leave a saturated channel above its luminance-based curve endpoint; the final delivery-primary ceiling still guarantees Target Peak for every mode.

The source peak is measured at full resolution, but Standard preview scopes analyze a downsampled rendition. If the exact brightest sample is filtered away, the preview can read below Target Peak even though Peak Fit's full-resolution endpoint is correct. This is especially visible with nonzero Highlight Detail because nearby samples deliberately retain contrast below the endpoint. Use High-res Preview or a full-resolution export for the authoritative peak check.

## Exposure Bands

The equalizer maps input scene brightness from -6 to +6 EV around project reference white. `0 EV` equals the selected 203- or 100-nit reference; each positive EV doubles that value.

- Add or remove interior bands.
- Move a band horizontally to target a different input brightness.
- Move it vertically to add or remove up to 2 EV at that brightness.
- **Influence** changes the effective width around a band.
- **Curve smoothing** blends between a piecewise-linear and smooth monotonic mapping.

The endpoints remain at the ends of the editable range. The processor prevents the mapping from reversing tonal order, even if an API client submits invalid crossings.

Use Exposure Bands to lower a bright sky population, lift a dim subject, or reshape highlight groups without a hard mask. It is luminance-selective, not spatially selective: two objects at the same scene brightness are affected together.

## Color

### Temperature and Magenta / Green Tint

Move Tint left toward magenta or right toward green. The full gradient stays visible while you drag.

Apply a global white-balance adaptation relative to the neutral 6500 K setting. This is a finishing correction, not RAW white balance; the source has already been rendered into RGB.

Large corrections can stress saturated colors and cannot recover a channel clipped during capture or upstream processing.

### Saturation

Scales chroma relative to ACEScg luma. It affects already-saturated colors and muted colors more uniformly.

### Vibrance

Weights the change toward lower-chroma colors and protects colors already near high relative chroma. It is useful for enriching a quiet image without pushing the strongest colors as hard.

Neither control automatically guarantees output-gamut safety. Review channel scopes and real exports.

### RGB Primaries

Red, green, and blue **Hue** rotate each working primary in the ACEScg chromaticity plane. **Purity** moves the primary toward, away from, or beyond the working-gamut boundary. **Tint Hue/Purity** moves the achromatic point, allowing a global colored bias.

These are matrix-style global primary-shaping controls inspired by darktable-like primaries work. They are not HSL selections and do not isolate objects named “red,” “green,” or “blue.” Extreme purity can create negative or highly out-of-gamut intermediate values that later stages sanitize or compress.

## HSL

Global HSL selects pixels by colour wherever they appear in the photo. Pick a
colour band or use **Pick** on the picture. **Add** includes more colours
and **Subtract** excludes them. **Show selection** follows the wheel as you
drag. When the graphics card draws the adjustment, the overlay uses the same
selection as the picture, even when zoomed in.

Use **Reset** beside the channel name to undo that channel’s changes.
The Reset at the top of HSL clears the whole module. When adjusting
Edge feather, you can use **Show selection** before changing any colour.

Close or bypass HSL, press **Escape**, leave Grade, or open another photo to
stop picking. Reopening HSL won't restart the picker.

- **Range** widens the band that gets the full adjustment. **Hue softness**
  fades the adjustment into neighbouring hues beyond that band.
- **Edge feather** softens the selection across nearby pixels, including
  nearby neutral areas, while retaining fine colour edges. It goes from 0
  to 64 source pixels. At zero, selection uses each pixel's own colour
  and protects near-neutral pixels and faint colour in deep shadows.
- **Hue** shifts the selected colours around the wheel. **Saturation**
  changes their richness and **Luminance** changes their brightness.
  **Uniformity** brings them closer to the centre hue. **Amount** controls
  how much of the channel's adjustment is applied.

## Global tonal shaping

Use the five-control Tone block described above; the former Lift/Gamma/Gain
interpretation no longer applies. Color wheels also measure their ranges from
photographic mid-grey, equally relative to reference white in HDR and SDR.

## Curves

Small drags move a point by a quarter of the pointer distance for the
first 16 pixels on each axis. After that, the point moves at pointer
speed. Hold **Ctrl** for fine movement throughout the drag.

Curves are independent for HDR and SDR. Enable them and select Luma, Red, Green, or Blue.

The HDR curve domain places diffuse white at the midpoint:

- Below the active project reference white, the domain is linear relative to the `0.18` anchor.
- Above the active project reference white, it is logarithmic through the 10,000-nit PQ range.

That makes the upper half useful for HDR stops rather than spending most of the graph on a small numerical interval. Curves use monotone cubic interpolation between 2–16 control points; endpoint x positions are fixed.

Use Luma first for tonal shape. RGB channel curves alter color balance and can cause channel-specific clipping or hue shifts.

## Black & White

**Black & White** converts one rendition to monochrome. It is off by default; turn it on with its eye button. It is separate for HDR and SDR like the other modules: set it on each, or use **Match HDR black & white** in SDR to copy the HDR settings (sliders and on/off) once.

With every slider at 0 the conversion is the same as Saturation −100. The eight sliders (**Reds, Oranges, Yellows, Greens, Aquas, Blues, Purples, Magentas**) set how bright each colour becomes in grey, up to two stops brighter or darker at ±100. Greys, whites and blacks never move, so a slider only changes coloured areas, in proportion to how colourful they are. Colours in very deep shadow (roughly 4 to 7 stops under mid grey) respond less, so colour noise there is not turned into brightness noise; run Denoise first on noisy pictures.

The **presets** set the sliders the way classic filters and films do: Yellow, Orange, Red, Green and Blue filters, an Infrared look and Orthochromatic film. They only move the sliders; they never turn the module on or off. **Reset** puts every slider back to 0 and leaves the module on or off as it was.

Black & White runs straight after Color and before the highlight stage measures the picture, so Highlight Compression and the output ceiling always see the grey picture. With it on, Film Look adds no colour back: halation is neutral, grain has no colour, and the red/green/blue print response is off (your saved Film Look values are kept). Later controls can still add colour on purpose: Color Grading wheels for split toning, RGB Curves, and local adjustments.

## Film Look

Film Look follows local adjustments. Choose a stock, then develop, print and scan it. **Neutral** starts with a straight response. **Look Strength** mixes the completed look once.

- **Lens Filter** spreads light before the film: None, Black Pro-Mist, Pro-Mist, Glimmerglass or CineBloom. None bypasses the filter. **Strength** runs continuously from 1/8 to 2, with commercial grade marks. **Size** runs from 0.25 to 4 (1 is the filter's normal scale). Format changes its physical size. The filter moves light instead of adding it; bright cores soften and surrounding areas receive that light.
- **Development** provides whole-stop Push/Pull from -2 to +2. Portra 800 has measured +1/+2 variants; other choices use an approximation.
- **Print** provides the stock's default paper, Kodak 2383 or Fujifilm Crystal Archive Type II, exposure and paper contrast controls. Slides bypass Print.
- **Scan** provides sharpening (off by default) and optional Lab Levels.
- **Halation** adds coloured edge scatter with a fixed highlight threshold. Spread follows Format; Hue Offset and Saturation control its colour. Its map is a viewer diagnostic excluded from export.
- **Grain** is developed density before paper and scan. Its seeded field is shared between HDR and SDR. Fit preview approximates the full-resolution export downsized. Its map is also excluded from export.
- **Film Resolution** softens fine resolving character before the negative.

The filter's longest tails are shortened at the existing processing limit and redistributed inside it. Large Size on small formats can therefore look tighter than an uncapped physical model. Existing saved Film Look projects and presets containing retired Bloom fields must be recreated; there is no conversion. Built-in Looks are due for rebuilding in Phase 5.

## Processing order

The current HDR order is:

1. Exposure and Contrast/Pivot
2. Color: white balance, primary shaping, saturation and vibrance; then Black & White when on
3. Exposure Bands
4. Five-control Tone: Blacks, Shadows, Midtones, Highlights and Whites
5. HSL, Curves, color wheels and Detail
6. Ordered local adjustments
7. Film Look: lens diffusion, resolution scatter, halation, negative/development, density grain, print, scan, then Look Strength
8. Vignette
9. Output resize/sharpening, then Highlight Compression and the delivery-primary ceiling

Order matters. A curve sees the result of every preceding enabled section.

## What to watch for

- Treating every bright value as a specular highlight; large surfaces near 1,000 nits can be uncomfortable and trigger display limiting.
- Using rolloff and Exposure Bands to hide a fundamentally misinterpreted source.
- Chasing the monitor peak rather than a creative hierarchy of diffuse and luminous objects.
- Creating colors outside BT.2020 or the target display’s gamut.
- Assuming the 10,000-nit encoding ceiling is a desirable creative target.
- Forgetting that the gain-map result adapts to lower-headroom displays.

Finish by checking [the SDR rendition](grade-sdr.md) and [Chrome Proof](proof.md).

Color wheels shows one range at a time. Choose Shadows, Midtones or Highlights
above the wheel; each keeps its own Hue, Saturation and Luminance. A dot marks
a changed range. Double-click the wheel to reset only the selected range.


Opening a photo starts with Grade modules and RAW settings closed. Open the
modules you need; background reloads of that photo keep your modules open.

An open module has a separated header above its controls. Keyboard focus
remains visible on its disclosure button.
