# Denoise

Denoise removes noise from a photo while keeping real texture. It measures how noisy your photo is, then cleans each area only as much as its noise needs. You do not choose a "noise profile" or enter an ISO.

Find it in **Grade**, in the **Denoise** group, with the other settings shared by both versions of the photo (RAW, Crop & Rotate, Perspective), above the **HDR grade** and **SDR grade** tabs. It works the same way for camera RAWs, HDR files and renders.

## What it does

- It measures the noise in the file you opened. A noisy night shot, a clean low-ISO shot and a grainy render each get a different amount of cleaning at the same settings.
- It treats flat areas, such as sky and skin, more firmly than areas with edges or texture.
- It cleans brightness noise and colour noise separately, and at four sizes of noise, from single-pixel speckle to broad blotches.
- It runs before your other grading, so Exposure, Color and the rest work on the cleaned photo. Both methods also run in Proof and export.

## Turn it on

1. Open the **Denoise** group.
2. Click the round switch at the right of the group header. It lights up when Denoise is on.
3. Choose a **Method** and give it time to prepare. The Denoise header reads **Preparing**, then **Ready**. The current picture stays visible while it prepares, and you can keep adjusting the controls.

Click the switch again to compare. Turning Denoise off shows the original picture.

If you open another photo while Denoise is preparing or updating, the old work is discarded; it cannot change the new photo’s settings or status.

**Reset** in the group header and the **Default** preset select Clean Grain, restore Amount to 60% and Color Noise to 75%, and set Detail Recovery, Luminance and all four noise-size sliders to 50%. They restore Grain Evenness and Color Splotches to 100%, switch on **Clean edge fringes**, switch off **Protect color edges** and **Stronger fringe repair**, and set Splotch Size to Small. Saved grades and presets keep the method and values they stored. Denoise starts off for new photos.

## Choose a method

- **Clean Grain** is selected for new photos. **Color Noise** sits in the main panel: raise it first when colour blotches remain. **Color Splotches** pulls coloured blotches toward the nearby colour, blends live after preparation and switches off at 0%. **Splotch Size** starts at Small. Choose Large for a wider reach. **Protect color edges** starts off. Turn it on to stop splotch cleanup from blending the two colours of a long, sharp colour edge. **Clean edge fringes** separately reduces narrow colour fringes along bright edges. Denoise settings are shared by HDR and SDR.

  Color Splotches checks for nearby neutral pixels before removing colour
  around strong marks. This helps retain colour in small features such as
  lips. Compare at 100% when judging a strong correction.

  Clean Grain now prepares the picture so the sliders can update it as you drag. Older edits can look different in Grade and in exported files. **Color Splotches** includes the wider shadow cleanup. The old **Stronger mottle removal** checkbox is hidden and its saved value has no effect. At 100% zoom, balance **Luminance** for texture and **Color Noise** for fine coloured specks. Leave **Color Splotches** at 100% for patchy shadows. Try 50% if eyes or fabric lose warmth.

  If a coloured rim is still visible, try **Stronger fringe repair** just below **Clean edge fringes**. It starts off and appears only when **Clean edge fringes** is checked. Compare at 100%, especially around neon or other coloured lights that you want to keep vivid. Grade, Proof and export use the same saved setting. Turning off **Clean edge fringes** pauses both repairs without forgetting the stronger setting.
- **Deep Clean · Experimental** cleans noisy Bayer RAWs with the GPU in Grade. The current picture stays up while the exact preview prepares. The four sliders update as you drag once it is ready. The shared **Clean edge fringes** checkbox starts on. Turn it off to skip fringe colour correction without losing edge brightness smoothing. **Stronger light-halo cleanup** starts off and is saved with the grade. Try it when noise clings to bright lights. It can soften fine detail a little.
  - **Luminance** starts at 100%. Lower it to bring back original brightness detail, or raise it to 200% for more smoothing.
  - **Color** starts at 100%, with cleanup for colour fringes along soft shadow edges. Lower it to bring back original colour, or raise it to 200% for stronger cleanup.
  - **Grain** retains fine neutral grain, from 0% to 50%. It starts at 15%.
  - **Shadow Color** controls how much colour the cleaning keeps in deep shadows. At the default 0%, cleanup is strongest. Try 30% when a dim subject loses real colour.

Deep Clean works with Lensfun, Crop, rotation, flips, straightening and Perspective in Grade, Proof and Export. Allow a few seconds for the corrected picture to appear after you apply an edit. Reopening a corrected photo can take longer while Deep Clean prepares it again. Grade needs GPU rendering. Export and Proof use the saved Deep Clean settings for both renditions and can fall back to the CPU when the GPU cannot finish. Retouch repairs, Edge Colour highlight reconstruction and an authored SDR base make Deep Clean unavailable. Live Library pictures can show the grade without Deep Clean. Build Previews skips Deep Clean grades and reports **Denoise not applied**. Grade also shows that notice when an inactive HDR or SDR comparison uses an undenoised picture.

While you zoom, Grade can show the denoised Fit picture enlarged until sharp detail is ready. If you turn on Deep Clean while zoomed in and there is no denoised Fit picture to use, Grade keeps the last covered view until it finishes the area you asked to see. When you change either Deep Clean checkbox, you can keep zooming with the previous Fit picture as cover while Grade prepares the new one.

**Simple** is retired. Saved grades and presets that used Simple or had no recorded method now use Clean Grain. They keep your existing slider values and other edits, though the noise and colour can look different.

In Clean Grain, **Grain Evenness** leaves the grain pattern alone at 0% and evens it out most at 100%. Changing Splotch Size can require fresh preparation. **Even out harsh specks** at **×2.5** in Pixel cleanup is a separate RAW setting.

With Clean Grain or Deep Clean, the area you see can be sharp before
the whole photo is ready. The first time you zoom out or pan to another
part of a large photo, the picture may pause or briefly look softer while
Grade prepares the detail. Repeating the move is usually quicker. Changing
a cleanup setting or the photo’s geometry can mean another wait.

If you turn on Deep Clean while zoomed in, you can keep editing while
**Preparing Deep Clean zoom…** appears. Grade is preparing the whole
picture for zooming out. Switching photos or changing cleanup settings
can interrupt that work.

Check bright edges, faces, lashes and fine dark hair at 100%. Clean Grain
reduces wide colour pulls around bright lights and still works on narrow
fringes. Some noisy colour marks can remain. Use **Show noise** to see what
was removed, raise Color Noise, lower Color Splotches, or toggle the edge switches to compare.

## Basic controls

- **Amount** sets how much cleaning is applied overall. It starts at 60%. Raise it for stubborn noise. At 0% nothing changes.
- **Luminance** and **Color Noise**, just below Amount, split that cleaning between brightness noise and colour noise. Amount affects both. The strongest settings can look similar once most of the noise is gone. Luminance starts at 50% and Color Noise at 75%. Colour noise is usually easy to remove without losing detail, so Color Noise often tolerates a high setting; raise it first when colour blotches remain.
- **Detail Recovery** gives back fine detail that Denoise took out along with the noise. Raise it if textures such as hair, fabric or foliage look smooth. It starts at 50%.

These sliders update the picture as you drag.

## Advanced controls

Click **Advanced** to show more.

- **Noise size** has four sliders. Each controls brightness noise at one size. Use **Color Noise** for colour cleanup.
  - **Finest · 1–2 px:** pixel-level speckle.
  - **Fine · 2–4 px:** small grain.
  - **Medium · ~8 px:** soft blotches.
  - **Coarse · 16–32 px:** broad, cloudy patches, common in dark shadows of high-ISO raws.

On the size sliders, 50% is the measured amount and 0% leaves that size alone. **Luminance** and **Color Noise** still decide whether the removal applies to brightness or colour.

Start with **Amount**. Use the size sliders only when one kind of noise is left, for example cloudy colour patches in the shadows.

## Check what Denoise removes

Click **Show noise**. The picture turns grey and shows only what Denoise is taking away. The button then reads **Hide noise**, and a **Noise only · Denoise** badge appears over the picture.

- Even, grain-like speckle is what you want to see.
- Visible edges, lettering or outlines mean real detail is being removed. Lower **Amount** or raise **Detail Recovery**.

Grade preview and **Show noise** use WebGPU. Show noise is unavailable in CPU preview. Scopes keep showing your normal picture and update when you click **Hide noise**.

## Recalculate Denoise

The app measures your photo once, then reuses that measurement while you drag sliders. If the view changes after that measurement, the status shows **Dirty**. The last good result stays on screen until you click **Recalculate Denoise**.

Featureless blown-out highlights, such as a clipped flame or lamp, are ignored
when they cannot provide useful noise evidence. They no longer make Denoise
underestimate noise in nearby shadows. If too little useful evidence remains,
the app uses its usual fallback estimate; no extra control is needed.

The status line also shows **Recalculating**, or **Error** if the measurement failed. After an error the original picture is still available. Change a setting or click **Recalculate Denoise** to try again.

## HDR and SDR

A photo has one Denoise, used by both the HDR and the SDR version. Turning it on, choosing a method or moving a slider changes both, whichever grade tab is open, so the SDR picture can never be left noisy while HDR is clean. Proof and export use the same settings for both versions.

The two versions share Denoise preparation when they come from the same pixels. An authored SDR base (an SDR picture that came with the file) is cleaned with the same settings but prepared from its own pixels, and cannot use Deep Clean because it has no sensor data.

**Match entire HDR grade**, **Rematch** and **Revert** for one version leave Denoise as it is. Denoise presets and **Paste grade** treat Denoise as one setting for both versions.

Photos graded before December 5, 2026 saved a Denoise for each version. They now open with Denoise off; if Denoise was on, Grade says some settings were replaced. Turn it on again to clean both versions.

## Where it fits in your workflow

1. Set **Exposure** first so the shadows are where you want them. Brightening shadows brings out noise.
2. Turn on **Denoise** and use **Show noise** to check it.
3. Then do **Detail**, **Black & White**, **Film Look** and local adjustments.

On noisy photos, run Denoise before **Black & White**. Colours in deep shadow are turned into grey, so cleaning the colour noise first keeps it from turning into brightness noise.

Denoise and **Detail** (including **Sharpen**) pull in opposite directions. Denoise smooths, and Sharpen brings out fine contrast, which includes any noise left over. Clean first, then sharpen a little. If you have to push Sharpen hard, check the result with **Show noise**.

**Film Look > Grain** adds grain on purpose, after Denoise. Denoise never removes film grain you add. If you want a grainy finish, you can denoise strongly and then add grain back.

## Limits

- Denoise cannot recover detail the noise has buried. Very high settings on a very noisy photo give a smooth, waxy look.
- It treats texture finer than the noise as noise. Fine patterns can soften at high **Amount** unless you raise **Detail Recovery**.
- It measures what is in the file. A file that was already denoised or heavily compressed elsewhere has little noise left to measure, so you will see little change.
- Large photos take longer to measure. While you drag a slider on a zoomed-in large photo, the app updates only the part you can see, and brings the rest up to date when you let go.
See also: [Grade HDR](grade-hdr.md) and the [Grading controls reference](grading-controls-reference.md).
