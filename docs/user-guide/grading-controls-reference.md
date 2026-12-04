# Grading Controls Reference

The full list of every number that can be typed, with its slider range and typed range, is in the [typed values reference](typed-values-reference.md).

Every numeric readout in the HDR and SDR Control Panels can be edited directly. Double-click the value, type a number, and press **Enter**. You can also focus a value with the keyboard and press **Enter** or **F2**. Press **Escape** to cancel; clicking elsewhere commits the value.

For on-screen sliders, hold **Ctrl** for approximately 10× finer pointer or arrow-key movement. Hold **Shift** to use the authored landing positions; the rails intentionally show no tick marks. Shift takes precedence when both modifiers are held. Curves and Exposure Bands use Ctrl for fine graph movement without Shift snapping. Exposure Bands keeps **Ctrl/Command+Left/Right** for moving the selected band horizontally. See [Application settings and shortcuts](application-settings-and-shortcuts.md#slider-and-graph-modifiers) for the full modifier contract.

Units are optional. For example, `100`, `100 nit`, and `100 nits` all set a nit control to 100. Saturation and Vibrance are entered as the percentage shown in the interface, so typing `125` means +125%. If an entry exceeds its safety limit, HDR Finisher uses the nearest allowed value. When a typed value lies beyond normal slider travel, the value remains exact while the slider rests at its nearest end and uses the warning color.

The sliders intentionally cover the useful everyday range. Some slider ranges become narrower for sources classified as Medium or Narrow latitude, which makes fine adjustments easier. Direct entry provides controlled extra room without making the slider less precise.

## RAW Pixel cleanup

**Raw development** starts with two pixel cleanup checkboxes, both on for new
photos (Steve, November 25, 2026). **Remove hot pixels** fixes isolated stuck bright sensor
pixels before demosaic, with no strength slider, cold/dead-pixel mode or defect
maps. It can sometimes remove a tiny star or glint.

**Even out harsh specks** softly reduces unusual bright and dark
sensor readings. Its **Speck threshold** slider runs ×2–×4 (default ×2.5); lower values
are stronger. Small stars and thin lettering may soften, and colourful blobs
can remain. Select **Re-develop source** to apply cleanup and Lens correction
changes together. The button stays pressed while the settings match the
current picture. Applied settings affect both renditions and delivery.
Only supported Bayer RAWs enable these checkboxes.
See [Import](import.md#pixel-cleanup-bayer-raw-only).

## Clarity Radius

**Clarity Radius** starts at **1.20% of the photo diagonal** for new global
and local grades. Smaller values emphasize finer details. Larger values
shape broader midtone contrast. The range is 0.20–3.00%, and reopening a
saved grade keeps its stored radius.

## Checking Blacks and Whites clipping

Hold **Option** on Mac or **Alt** on Windows while dragging **Whites** or
**Blacks**, in either HDR or SDR, globally or in a local adjustment:

- **Whites:** the photo turns black. Solid white areas mean all three channels
  reach white; red, green, blue, yellow, cyan or magenta shows which channels
  reach white when only some do.
- **Blacks:** the photo turns white. Solid black areas mean all three channels
  reach black; the same channel colours identify partial channel clipping.

The view follows the finished image, including local adjustments, Film Look
and the final Highlight Compression cap. HDR white is the current **Peak**
target; SDR white is finished SDR white. Touching an endpoint counts (within
the existing tiny rounding tolerance), not just values pushed beyond it.
There is no extra near-clipping warning, and a marked area does not by itself
prove detail was lost. Release Option/Alt or finish the drag to see the photo
again immediately. The diagnostic does not change the grade or export.

This is a compact GPU preview, so very small clipped features may be missed.
On a CPU preview, the histogram range trace remains available but the clipping
view is unavailable. No caption or help panel covers the photo.

## Curves in HDR and SDR

Luma changes brightness, while Red, Green and Blue change the individual
colour channels. The same points mean the same change in HDR and SDR,
including in a local adjustment. The point follows your drag directly.
Moving it by 5% of the graph height changes brightness by about half a stop
around middle grey and above. Use Ctrl for fine adjustment.

The HDR graph marks the project reference white. The SDR graph marks SDR
white. The shaded area to its right is editable **Headroom**. Curves leave
those highlights for Highlight Compression and the final colour limits.
**Match HDR curves** copies the points and on/off setting once, leaving SDR
independent. Existing projects with edited curves can look different.

## HDR Tone and Highlights

In both lanes, Highlight Compression is the first graded module, followed by
Tone, Exposure Bands, Curves, Color sliders, HSL, Color wheels, Black & White,
Detail, Film Look and Vignette. RAW highlight recovery, Denoise and framing stay
above these modules. Panel order does not change processing order.

Within Highlight Compression, **Peak** comes before Mode in every mode. HDR Peak
is the existing delivery target (called Target Peak below). When it exceeds a
known display peak, the helper's **Use this display** button makes one undoable
edit: round the reported peak to the ordinary 25-nit slider step and clamp it
to 200–10,000 nit. The existing Start/Peak separation rule still applies.
Telemetry alone never changes a setting; no note appears for unknown or
sufficient display peaks. SDR instead shows the non-adjustable **Peak: SDR
white (100%)**. Mode-specific controls, graph and Advanced highlight controls
follow Peak and Mode, with the same visibility rules as before.

| Control | Purpose in plain English | How it works | Normal slider range | Direct-entry range |
|---|---|---|---|---|
| Peak (Target Peak) | Sets the brightest intended finished highlight. | Peak Fit maps the selected final-grade signal to this value. Soft Ceiling treats it as an asymptote. Clip clamps every linear BT.2020 channel to it. HDR transport still has a 10,000-nit PQ ceiling. | 200 to 10,000 nit | **2 to 10,000 nit**; it must remain above Start |
| Exposure | Makes the whole HDR rendition brighter or darker. | Multiplies scene-linear light by `2^EV`; +1 EV doubles light. | Narrow -2 to +2 EV; Medium -3 to +3 EV; Wide -4 to +4 EV | **-8 to +8 EV** |
| Compression Mode | Chooses the kind of output highlight treatment. Peak Fit is the default; the section bypass is the single on/off control. | Peak Fit anchors a monotonic shoulder to the measured finished peak. Soft Ceiling is asymptotic. Clip imposes a strict per-channel delivery ceiling. | Peak Fit, Soft Ceiling, Clip | Same choices |
| Compression Start | Protects tones below the shoulder and says where highlight bending should begin. | Converts the entered reference-nit level to scene-linear ACEScg. Peak Fit can move the effective start lower when necessary to keep an extreme compression ratio smooth and monotonic; the graph and caption show this. | 100 to 4,000 nit | **1 to 9,999 nit**; it must remain below Target Peak |
| Softness | Changes Soft Ceiling from firm and late to broad and gentle. | Changes the generalized soft-ceiling exponent and blends the effect in from 0%. The slider moves in fine 0.5-percentage-point steps. It only applies in Soft Ceiling mode. | 0 to 100% | **0 to 100%**; 0% makes Soft Ceiling neutral |
| Manual Source Peak | Overrides the measured source peak when automatic measurement does not describe the highlight you care about. | Supplies Peak Fit's final pre-compression input anchor. Automatic choices use the active Highlight Color signal or its 99.99th percentile to ignore isolated pixels. | 100 to 100,000 nit | **1 to 1,000,000 nit** |
| Compression Bias | Moves compression pressure earlier or later without moving the endpoints. | Re-parameterizes the monotonic shoulder while preserving its endpoint anchors and requested peak slope. Negative and positive settings redistribute contrast in opposite directions. | -100 to +100 | **-100 to +100** |
| Highlight Color | Chooses the Peak Fit signal and color trajectory. | Smooth color rolloff (default) independently compresses linear BT.2020 channels for a gradual approach to white without lifting weak channels. Preserve color retains ACEScg ratios. Neutralize peak groups ACEScg channels and forces the endpoint to white. | Smooth color rolloff; Preserve color; Neutralize peak | Same choices |
| Contrast | Separates or compresses tones around Pivot. | Scales scene-referred stop distance from Pivot; positive values spread stops apart. | Narrow -0.5 to +0.5; Medium -0.75 to +0.75; Wide -1 to +1 | **-2 to +2** |
| Pivot | Chooses the brightness that Contrast works around. | Uses a scene-linear ACEScg value; `0.18` is the active project reference-white anchor. | 0.02 to 0.5, 0.75, or 1 depending on latitude | **0.0001 to 18**; the displayed nit value depends on project reference white |
| Blacks | Lifts or clips only the deepest blacks. | Adds a neutral offset below K=min(G/8,P/16); no early exposure multiplier. | -100 to +100 | Same as slider |
| Shadows / Midtones / Highlights | Shape broad selected ranges. | Frozen luminance guide, smooth Center/Width bumps and endpoint gates; combined limiter prevents reversal. | -100 to +100 | Same as slider |
| Center | Moves a broad range relative to photographic mid-grey G. | log2(Y/G); G=.18×D, D=.18 HDR or 100/203 SDR. | -8 to +8 EV | **-12 to +12 EV** |
| Width | Sets the full breadth of a zone. | Smooth bump; black/white gates remain active at any width. | 0.5 to 12 EV | **0.5 to 24 EV** |
| Whites | Adjusts the top stop below target. | Frozen maximum delivery channel; −100 → .775P, +100 → 2P alone, before Film Look and final HC. | -100 to +100 | Same as slider |

Bayer RAW keeps noisy readings below sensor black internally. Zero Blacks/Tone
does not discard them before Denoise; negative **Blacks** deliberately crushes
the affected shadows to black. Lift Blacks or adjust Tone to taste. The final
picture still has a legal black floor. Older RAW edits may render differently
with the same saved sliders; changing Exposure alone is not an exact restoration.

Start and Target Peak are kept at least 1 nit apart. If a typed edit would cross them, HDR Finisher moves the other value just enough to retain a valid shoulder.

## Exposure Bands

| Control | Purpose in plain English | How it works | Normal slider range | Direct-entry range |
|---|---|---|---|---|
| Selected Band | Brightens or darkens the scene-brightness population selected in the graph. | Adds an EV offset at that input brightness while a monotonic constraint prevents tonal order from reversing. | Up to -2 to +2 EV; neighboring nodes can narrow it | **The same dynamically safe range, never beyond -2 to +2 EV** |
| Influence | Changes how much neighboring bands move during an edit. | Sets the smooth proportional editing radius around the selected node; it does not blur the rendered image. | `-` and `+` buttons, 0.25-EV steps | **0.25 to 12 EV** |
| Curve Smoothing | Makes transitions between bands straighter or rounder. | Blends piecewise-linear interpolation with a monotonic cubic curve. | 0 to 1 | **0 to 1** |

The graph covers -6 to +6 EV around the active project reference white. Its vertical ±2 EV limit is intentionally firm because a wider range would make the graph harder to read and greatly increase the chance of flattening adjacent tone populations.

## Color controls in HDR and SDR

These limits apply independently to the HDR and SDR color panels.

| Control | Purpose in plain English | How it works | Normal slider range | Direct-entry range |
|---|---|---|---|---|
| Temperature | Makes the image warmer or cooler. | Applies a finishing white-balance gain relative to neutral 6,500 K after source interpretation. | 2,000 to 12,000 K | **1,000 to 25,000 K** |
| Green / Magenta Tint | Corrects or adds a green-to-magenta cast. | Adjusts the green-channel gain in the global white-balance stage. | -1 to +1 | **-2 to +2** |
| Saturation | Changes color strength evenly. | Scales chroma around ACEScg luma; -100% removes chroma. | -100% to +100% | **-100% to +300%** |
| Vibrance | Strengthens quiet colors while protecting colors already strong. | Weights chroma gain by inverse relative chroma, so muted colors receive more of the adjustment. | -100% to +100% | **-100% to +300%** |
| Red Hue | Rotates the red working primary. | Rotates the ACEScg red primary in the chromaticity plane. | -30° to +30° | **-180° to +180°** |
| Red Purity | Pulls the red primary inward or pushes it beyond the working gamut edge. | Radially scales the red primary relative to the achromatic point. | -95% to +100% | **-99% to +400%** |
| Green Hue | Rotates the green working primary. | Rotates the ACEScg green primary in the chromaticity plane. | -30° to +30° | **-180° to +180°** |
| Green Purity | Pulls the green primary inward or pushes it beyond the working gamut edge. | Radially scales the green primary relative to the achromatic point. | -95% to +100% | **-99% to +400%** |
| Blue Hue | Rotates the blue working primary. | Rotates the ACEScg blue primary in the chromaticity plane. | -30° to +30° | **-180° to +180°** |
| Blue Purity | Pulls the blue primary inward or pushes it beyond the working gamut edge. | Radially scales the blue primary relative to the achromatic point. | -95% to +100% | **-99% to +400%** |
| Tint Hue | Chooses the hue of an overall color bias. | Rotates the achromatic-point tint through a full hue cycle. | -180° to +180° | **-180° to +180°** |
| Tint Purity | Controls the strength of the overall color bias. | Moves the achromatic point toward the Tint Hue direction. | 0% to 20% | **0% to 99%** |

Values above the slider range are for deliberate effects and difficult corrections. Extreme Saturation, Vibrance, or Purity can create negative or far-out-of-gamut intermediate colors. The final HDR and SDR output stages sanitize or compress them, but that does not guarantee a pleasing result.

## Black & White in HDR and SDR

Off by default; the eye button turns it on for the current rendition. All sliders at 0 equal Saturation −100.

| Control | Purpose | Range |
|---|---|---|
| Reds, Oranges, Yellows, Greens, Aquas, Blues, Purples, Magentas | How bright that colour becomes in grey. ±100 is two stops brighter or darker for a fully coloured area; greys never move; deep shadows respond less. | -100 to +100 |
| Presets | Yellow, Orange, Red, Green, Blue filters; Infrared look; Orthochromatic. Set the sliders only. | — |
| Match HDR black & white | SDR only: copies the HDR sliders and on/off once. | — |

## Film Look in HDR and SDR

Film Look has the same controls in HDR and SDR. Its Preset button opens the
shared Adjustment Presets dialog: complete Looks are under Built-in, and your
recipes under Saved. Applying a Look replaces the Film Look recipe. Save
current records the stock, paper and deliberately set controls only.

Look Strength comes first, then the Film stock card. Its facts describe still
or cinema film, grain, halation and matching paper; estimate labels distinguish
calibrated descriptions from manufacturer measurements. Slide films are
scanned directly without print.

The five folding stages have triangles, summaries and a small modified-state dot:

- Camera: the Format dropdown, Capture and physical dimensions for
  Custom format and Film Exposure.
- Negative (open initially): Stock Color, Stock Tone, Color Separation; Halation
  tile and map; Film Resolution; Grain tile and map, with Tone response trims.
- Development: five Push/Pull buttons, -2 through +2. The note identifies the
  measured Portra 800 +1/+2 profiles; other development positions are approximate.
- Print: shortcuts, Paper, Print Exposure, Print Warmth, Print Tint, Preflash,
  Print Contrast, Shadow Contrast and Highlight Contrast. Slides show No print
  and lock the whole stage, retaining the settings for a later negative stock.
- Scan: shortcuts, Lab Levels and Scan Sharpening.

Shortcut buttons affect only their named scope. STOCK means a stock-owned
value is inherited. A deliberate edit, including setting the same value,
shows a reset dot before its name and marks the stage as modified. Click that dot or
double-click a slider to restore its stock value or shared baseline. Switching
stock updates only inherited controls. Undo/redo, saved projects and sparse
Looks preserve this distinction. Folding lasts for the current session only.

The final Output note explains HDR highlight ratios or SDR screen white and
has nothing to set. SDR's Match HDR film look button at the top copies once;
the two renditions remain independently editable.

Film stock data is derived from [spektrafilm](https://github.com/andreavolpato/spektrafilm) by Andrea Volpato, licensed CC BY-SA 4.0. HDR Finisher re-samples spektrafilm's profiles into its own tables and runs its own GPU and CPU engine, informed by spektrafilm's GPL-3.0 code; see `THIRD_PARTY_NOTICES.md` and `codebase/backend/hdr_finisher/film_stocks/CHANGELOG.txt`.

| Control | Purpose | Range |
|---|---|---|
| Look Strength | Blends the complete Film Look toward neutral without changing its component values. | 0–100% |
| Film stock | Measured negative or slide colour and tone, or a straight-response Neutral stock. Slides have no print. | Neutral or a stock |
| Stock Color | How much of the stock's colour response is applied. | 0–100% |
| Stock Tone | How much of the stock's print tone curve is applied. At 0 your tones stay as graded and only the stock's colour is borrowed; at 100 the full film-and-print tone is used. HDR highlights above reference white keep their ratios at any setting. | 0–100% |
| Film Exposure | Exposes the negative brighter or darker before print, moving along its curve; independent of Print Exposure. | -3 to +3 EV |
| Color Separation | Strengthens or weakens the interaction between the colour layers, which sets the stock's colour richness. Greys are unchanged. | -100 to +100% |
| Preflash | Flashes the print paper with light, lifting and softening shadows. | 0–100% |
| Print Warmth / Print Tint | Enlarger yellow and magenta filtration; 100% is a 20 CC filter shift. | -100 to +100% |
| Push/Pull | Development in whole stops. Portra 800 +1/+2 are measured; other positions approximate film contrast. | -2 to +2 stops |
| Paper | The stock default, Kodak 2383, or Fujifilm Crystal Archive Type II. Disabled for slides. | Three choices |
| Print Exposure | More light on the paper makes a darker print, independently of Film Exposure. | -3 to +3 EV |
| Print / Shadow / Highlight Contrast | Change the paper layers; work without raising another control. Negative Highlight Contrast also softens the paper shoulder. | -100 to +100% |
| Scan Sharpening | Scanner RGB unsharp mask; no Detail edge threshold. Starts at 0; 70 matches spektrafilm's amount. | 0–100% |
| Lab Levels | Scanner auto black/white calibration. | Off/On |
| Halation Amount | Light reflected off the film base re-exposes mostly the red layer before development. | 0–100% |
| Halation Spread | Sets scatter scale relative to the film gate and Format. | Slider 0–2%; direct entry 0–5% of 35mm gate |
| Halation Hue Offset / Saturation | Tune the warm scatter color without changing the source grade. | Hue -100 to +100%; Saturation 0–100% |
| Show halation map | Replaces the viewer with a grey map of where the halation glow can appear. It shows placement, not strength. It is suppressed during export. | Off/On |
| Grain Amount / Size / Softness / Chroma | Set density-grain strength, scale, clumping, and colored component. | 0–100% |
| Tone response: Shadows / Midtones / Highlights | Weight grain by local density instead of overlaying uniform noise. | 0–150% |
| Film Resolution | Reduces pre-grain resolving character as the value moves below 100%. | 0–100% |
| Show grain map | Replaces the viewer with the grain field alone, painted on a neutral mid-grey card that still carries the tonal response the picture drives. It is suppressed during export; choosing either map switches off the other. | Off/On |

The deterministic grain seed lives in shared adjustment state. HDR and SDR can use different response values but sample the same spatial field.

Softness and Microcontrast moved to the Detail section:

| Control | Purpose | Range |
|---|---|---|
| Softness | Softens digital edge hardness across the whole picture, in colour. Runs after the completed film scan; follows Detail's on/off, not Film Look's Look Strength. | 0–100 |
| Microcontrast | Lowers or raises fine local contrast across the whole picture, in colour. Works differently from Texture. Same placement as Softness. | -100 to +100 |

## Bloom

Bloom spreads light from a photo's highlights. It runs after Film Look and
before Vignette, including in Proof and Export. It reads the prepared crop,
so light outside the crop and noise removed by Denoise do not feed the glow.
Use the panel switch to compare with and without the glow.

| Control | Purpose | Range |
|---|---|---|
| Amount | How strongly the glow is mixed in. Zero leaves the picture unchanged. | 0–100% |
| Threshold | How bright an area must be to produce glow. Raise this to restrict Bloom to stronger highlights. | 0–100% |
| Radius | How far the glow spreads relative to the picture. | 0–100% |

## Global and Local Tone ranges in HDR and SDR

Open **Range** below Shadows, Midtones or Highlights to reveal Center and
Width. The closed heading shows both values in EV. Range starts closed when
the app opens and stays open or closed for that zone as you switch between
HDR, SDR, Global and Local.

The former Lift/Gamma/Gain controls are replaced by the five-control Tone block
in the HDR table. All five strengths are −100…+100. Shadows/Midtones/Highlights
use Center/Width targeting; Blacks/Whites are narrow fixed endpoints. Local
Tone uses the same strengths, slider travel and typed bounds after the local
Exposure/Contrast and before its colour/Detail, then mask × opacity. Defaults
are −1.5/5 EV, 0/4 EV, and Highlights +2.25/4.5 EV HDR or +1.75/3.5 EV SDR.
Black/broad overlap is one stop; broad/Whites overlap is half a stop. The combined
limiter may reduce extreme settings to keep the response monotonic.

## SDR Tone and Highlight Compression

| Control | Purpose in plain English | How it works | Normal slider range | Direct-entry range |
|---|---|---|---|---|
| Peak: SDR white (100%) | Identifies the fixed SDR ceiling before Mode. | Reference only; there is no adjustable SDR target. | Not adjustable | Not adjustable |
| Exposure | Changes the light entering the SDR grade and Film Look. | Multiplies light by `2^EV` before the creative grade. | Narrow -2 to +2 EV; Medium -3 to +3 EV; Wide -4 to +4 EV | **-8 to +8 EV** |
| SDR exposure comp | Brightens or darkens the finished SDR look. | Multiplies by the same stop-based gain after Film Look and Vignette, before Highlight Compression and gamut mapping. | -5 to +5 EV | **-5 to +5 EV** |
| Contrast | Separates or compresses SDR tones around Pivot. | Changes the display-domain contrast slope while preserving the selected pivot. | Narrow -0.5 to +0.5; Medium -0.75 to +0.75; Wide -1 to +1 | **-2 to +2** |
| Pivot | Chooses the normalized SDR brightness that Contrast works around. | Sets the fixed point of the display-domain contrast operation. | Narrow/Medium 0.05 to 0.95; Wide 0.02 to 0.98 | **0.001 to 0.999** |
| Five-control Tone / Center / Width | Same controls and ranges as HDR above, in placed display-linear SDR. | G=.18×100/203; P=1 even with HC bypassed. Authored SDR needs no additional placement. | See HDR table | See HDR table |
| Mode | Chooses measured-peak, fixed-knee, asymptotic, or clipped compression. | Fixed cap uses a fixed Start knee and preserves RGB ratios without measuring a peak; Peak Fit anchors the measured finished peak at SDR white; Soft Ceiling approaches it without an endpoint promise; Clip clamps to SDR white. | Peak Fit, Fixed cap, Soft Ceiling, or Clip | Same choices |
| Start | Chooses the requested shoulder onset. | Sets an SDR input percentage; Peak Fit can move the effective start lower to preserve a monotonic curve. | 1% to 99% | **1% to 99%** |
| Softness | Controls how strongly Soft Ceiling bends highlights. | Zero is identity; higher values engage the luma-preserving asymptote earlier. | 0% to 100% | **0% to 100%** |
| Highlight Color | Chooses the highlight color trajectory. | Smooth color rolloff maps linear-sRGB channels independently; Preserve color retains ratios; Neutralize peak converges the endpoint to white. | Three named choices | Same choices |
| Input Peak | Chooses the Peak Fit measurement. | Uses the exact maximum, a robust percentile, or a manual source percentage. | Three named choices | Same choices |
| Manual Source Peak | Supplies the pre-exposure source peak for manual measurement. | Expressed relative to SDR white; Tone Exposure and independent SDR exposure comp are included when the curve is built. | 100% to 10,000% | **1% to 1,000,000%** |
| Compression Bias | Redistributes separation through the Peak Fit shoulder. | Warps the shoulder parameter without changing its endpoints. | -100 to +100 | **-100 to +100** |

## Why some controls do not get extra room

Highlight Detail, Softness, Compression Bias, Curve Smoothing, and Exposure Band adjustment already occupy a complete normalized or shape-safe domain. Extending them would either duplicate an existing endpoint, be silently clipped by the processing formula, or make monotonic tone mapping harder to guarantee. Their direct-entry range therefore matches their slider range.

Adjustment Presets: click a row to select it for **Export selected**. Ctrl/Cmd-click
toggles a row; Shift-click selects a range. Arrow keys move between rows; hold
Ctrl/Cmd to move focus alone. Space or Enter selects the focused row with the
same modifiers. Searching clears selection. Use **Apply** to apply a preset.
