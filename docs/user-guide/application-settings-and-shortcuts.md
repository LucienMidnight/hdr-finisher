# Application settings and shortcuts

In the desktop app, open **Settings** from **File > Settings** or use the assigned **Open Settings** shortcut. These preferences belong to HDR Finisher itself rather than to one saved project.

## General defaults

**HDR reference white** updates the active project when one is open and also sets the starting reference white for newly imported source sessions. Saved projects keep their stored reference-white value when reopened.

**Rendering mode** controls interactive preview rendering:

- **Auto** uses WebGPU when it is available and falls back to the backend renderer when needed.
- **GPU preferred** requests the WebGPU preview path when the current hardware and content support it.
- **CPU compatibility** keeps preview rendering on the backend.

Rendering mode does not change final export quality.

**Faster dragging** is off by default, and then the preview shows full detail at every moment, including while you drag a slider. Turn it on only if dragging feels jerky on your computer: while you drag, the image may look softer, and it sharpens as soon as you let go. The same checkbox is in the viewer's **Preview** menu. It doesn't affect exports or measurements.

**Maximum GPU memory for previews** sets how much of the graphics card the preview may use. **Auto** uses up to half of the card's own memory, or 2 GiB when the card's memory can't be read. With more memory the preview processes the whole image in one fast pass. Choose a lower limit if you run other graphics-heavy apps at the same time. Export is unaffected.

## Performance and memory

**Memory the app may use** sets the app's memory allowance. The default
and lowest setting are 6 GB on Windows and 4 GB on macOS and Linux.
Settings raises saved values below the minimum and lets you select up to
your RAM minus the larger of 2 GB or 10% for the system.
Use **Use default** to return to the automatic value.

Changes apply immediately and are saved for next time. Lowering the value
releases cached pictures through the normal memory management. A very large
photo that needs a higher allowance shows a message in its Library cell;
select it to open this setting. Raise the allowance enough and the waiting
photo can continue without reopening the folder.

## Diagnostics

The Diagnostics section holds troubleshooting switches that you don't need for normal work. None of them affect exports.

- **Preview execution** forces the preview to process the whole image in one pass (Direct) or in tiles (Tiled). Auto chooses Direct whenever the memory setting allows it. Both must look identical, so forcing one is only for checking that. Direct is refused when there isn't enough memory for it.
- **Legacy tier override** forces an older fixed preview size (1K, 2K, 4K or Full) instead of following your screen.
- **Region of interest** only matters when the preview is processed in tiles. **Visible region** finishes the part of the image you can see first and catches up the rest when you pan to it.

## Default folders

The Locations section can set independent starting folders for project save, project import, finished-file save, source-file import, and the shared HDRF preset library. Clearing a location restores its default. Folder selection is available in the desktop application because it uses native file dialogs.

The preset library is the common root for keyboard-shortcut presets and grading presets. HDR Finisher creates separate **Keyboard Shortcuts** and **Grading** subfolders so both systems can share one portable library without mixing file types. A portable or otherwise writable installation uses an **HDR Finisher Presets** folder beside the executable when possible. Installed macOS bundles and read-only application folders fall back to the application's writable local-data directory. Use **Reveal** to open the effective library in Finder or Explorer, or **Choose** to move future preset saves to a custom location.

## Adjustment-group presets

Each global grading group has a **Preset** button beside **Reset**. A preset captures only the values owned by that group and the active HDR or SDR rendition. For example, an HDR Tone preset stores HDR Tone controls without changing Color, Curves, crop geometry, local adjustments, section bypass state, proof settings, export settings, or project metadata.

Choose **Preset**, select **Apply** beside a saved preset, or enter a name and choose **Save current**. Saving with an existing name offers to replace that group preset. Presets can also be deleted from the same dialog. Desktop presets are individual `.hdrf-grade.json` files in the **Grading** subfolder of the configured HDRF preset library, making them reusable across projects. Browser-only development sessions use local browser storage instead.

Film Look also includes read-only built-in presets for Large Format Fine, 35mm Fine, 35mm Balanced, 35mm Fast, and 16mm Fine. These replace the former Reference Model dropdown. Built-ins can be applied and then edited, but they cannot be overwritten or deleted. Film Look's normal Reset state is Neutral.

On macOS, shortcut labels use **⌘ Command**, **⇧ Shift**, **⌥ Option** and
**⌃ Control**. Combined modifiers appear in the order **⌃⌥⇧⌘**. Library Copy,
Paste, Select all, Filter, Undo and Quick export use Command; for example,
**⇧⌘E** opens Quick export. Fine slider and graph adjustment remains **⌃**.
Windows continues to show Ctrl, Shift and Alt.

## Custom shortcuts

The Shortcuts section lists application commands and continuous grading controls. Select the shortcut field next to a command and press the desired key combination. Press **Backspace** or **Delete** while recording to remove a binding, or **Escape** to cancel.

If a key combination is already assigned, HDR Finisher offers to move it to the new command. Each row can be reset independently, and **Reset all** restores the complete default mapping.

The defaults are intentionally conservative. They cover conventional application commands such as Settings, Help, Open/Import, Save, Save as, Export, Undo, and Redo. Viewer controls, grading adjustments, crop tools, compare actions, and other quick actions start unassigned. On macOS, HDR Finisher uses the standard **Command-Shift-Z** convention for Redo and avoids assigning system combinations used for screenshots, Spotlight, application switching, window management, and other operating-system features. If you deliberately record a known macOS system combination, the app warns that macOS may consume it before HDR Finisher receives it.

Named presets capture the currently resolved shortcut map. Use **Save preset** to store a map and **Load** to activate one. This is useful for switching between a laptop layout and a dedicated editing-controller layout.

## Stream Decks, control wheels, and accessibility

Every continuous slider exposed by the editor receives three assignable actions: **Increase**, **Decrease**, and **Reset**. These actions use the control's own step size and limits, so they behave like operating the on-screen slider.

- Hold an assigned key to repeat an increase or decrease.
- Hold **Ctrl** while operating an assigned Increase or Decrease command for a step ten times finer. On macOS this remains the Control key, not Command.
- Map a wheel's clockwise and counter-clockwise events to the paired Increase and Decrease shortcuts.
- Map a Stream Deck button to Reset when a quick neutral return is useful.

The shortcut acts on the named HDR, SDR, or shared control. Actions labeled **Active rendition controls** follow whichever HDR or SDR rendition is currently selected.

## Slider and graph modifiers

- Hold **Ctrl** while dragging a slider or pressing its arrow keys for approximately 10× finer adjustment. You can press or release Ctrl during a drag without making the value jump.
- Hold **Shift** while dragging a slider to land on its authored semantic positions. **Shift+Arrow** moves to the next landing position. The rail stays visually empty; the landing profile still includes the control's home value and uses meaningful EV, percentage, Kelvin, degree, nit, or dynamic-range anchors where applicable.
- When Ctrl and Shift are held together on a slider, snapping takes precedence.
- Curves and Exposure Bands use **Ctrl** for fine graph movement. Shift does not snap graph points.
- In Exposure Bands, **Ctrl/Command+Left/Right** keeps its established meaning: move the selected band horizontally. **Ctrl+Up/Down** and Ctrl-drag provide fine adjustment.

Home/End, direct numeric entry, and double-click reset keep their existing behavior. Alt/Option is not a precision modifier.

## Retouch keys

- **Heal and Clone:** click the source, then click the area to repair, or drag to paint a stroke. The next click picks a new source. **Shift-click** repairs and keeps the same source for the next repair.
- **Moving a repair:** drag the **Source** or **Destination** circle of the selected repair. Or hold **Alt** and click to move its source, or **Ctrl** (**Command** on macOS) and click to move its destination. Releasing the key without clicking leaves it where it was.
- **Up/Down** selects the previous or next repair, **Delete** removes the selected repair, and **[** and **]** make the brush smaller or larger.
- **Escape** steps back: it discards a stroke, then an unused source, then the selection, and then turns the tool off.
- Click the lit tool button to turn the tool off; click a tool to turn it on.

## Status bar

The left side shows the most important current activity. Errors take
priority and stay until you dismiss or resolve them. Hover over **+N** to
see what else is active. Short tasks show text only. When there's nothing to
report, the line says **Ready**.

The right end of the status bar lists useful keys. On Library, Export and Proof it shows keys for that page (Export selection keys work in the photo grid; Proof uses your current shortcuts). On Grade, over a panel it shows the slider keys. Over the photo, while a Retouch tool or a Local mask tool is in use, it shows that tool's keys for what you are doing now.

## Updates

The desktop app can check the public GitHub Releases feed at startup or on demand. It compares the installed version with the latest release tag and shows a dismissible notice when a newer release exists. It does not download or install updates automatically, and an offline or failed check does not interrupt editing.

In **Settings > Updates**, **GitHub Releases** opens the project's release
page in your browser, whether or not an update check has found a newer version.

On Windows and Linux, open the application menus with the ≡ button beside
HDRF (or Alt/F10). Recent projects is in File. On macOS, use the system menu
bar and File → Open recent. Drag empty space in the top toolbar to move the
window; double-click it to maximize or restore.


## Developed badges

In Appearance, choose **On hover** (default, also shown on keyboard focus) or
**Always** for Developed badges on Library thumbnails. This setting applies
to both Library windows and stays separate from projects and presets.

On Windows and Linux, click the menu button for the vertical File, Edit, View, Window and Help list. Hover a name to open its items to the side. Alt or F10 opens the list; Up/Down moves, Right enters a submenu, Left returns, and Escape closes it. macOS uses the system menu bar.

### Appearance themes

**Modern Dark** is the default dark appearance, with its original palette.
**Default Light** and **Studio Gray** remain available. Default Dark was retired
on November 14; saved Default Dark choices now open in Modern Dark.
Choose a theme in Settings > Appearance;
it also applies to the Library.

The shared status and shortcuts bar appears on Grade, Proof, Export and Library. Library and Export keep their own footer below it. Export progress and its Pause/Resume and Cancel icons stay on the left while key hints remain on the right; hints shorten when space is tight.
