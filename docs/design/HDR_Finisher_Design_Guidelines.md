## November 27: Film Look picker preview transactions

Film Look retains the native base-select picker. Focused options preview the
picture without committing the recipe. Enter/click/ordinary closing accepts;
Escape restores the opening recipe. Closing on the same value is a no-op.
The entire open/preview/close cycle produces at most one undo step, to the
pre-open recipe, and no intermediate autosave, sidecar or changed-marker
state. Latest preview generation wins. Other selects retain their behavior.

## December 20 · Changed controls

A slider uses its home triangle and emphasized value. Omit passive label
dots on sliders, including compact rows. For a deliberate Film slider
override, put Reset immediately after its name. Other Film inputs retain
their reset dot. Keep at most one marker per heading. Module Reset,
subsection, channel, rendition and unsaved indicators have distinct scopes.

# HDR Finisher Design Guidelines

Status: living guideline for the shipped application

Last updated: 2026-11-16

This guideline is authoritative for current UI behavior and supersedes persistence language in older product and sprint documents.

The component sheet, `docs/design/component-sheet.html`, is its visual companion: every component (icons, buttons, tabs, fields, dropdowns, switches, sliders, panels and sections, lists and scrollbars, graphs, tooltips) drawn from `codebase/frontend/visual-tokens.css`, with the HTML and CSS for each. Open it in a browser and switch between the three themes. This document holds the rules and the reasons; the sheet shows how they look and how to build them. Where the two disagree, ask Steve. All component-sheet proposals were approved by Steve on November 10.

## November 14: Steve's 0.9.3 polish decisions

- Workflow pages use flat tabs with a lower accent eyebrow touching the header's bottom divider, guided by the original underline switcher. Steve approved the flat shape. Round 2: all tab titles stay neutral; the active title uses full-strength text, inactive titles use muted text. Only the active eyebrow carries accent colour. No raised or pressed plate. In-panel mode and rendition tabs retain their joined plates.
- Round 2 supersedes the earlier background lift: Steve deprecated Default Dark. Modern Dark is the default dark theme, with its original palette unchanged. Default Light and Studio Gray are unchanged. Saved `default-dark`, missing and invalid theme choices resolve to Modern Dark before first paint, including the embedded Library. Remove the retired runtime palette and preview; v1 reference token files retain deprecated values only as historical design material.
- Export Settings uses native collapsible sections with the Grade panel's shared chevron, header typography and edge-to-edge neutral dividers. Existing visible sections start open; Advanced settings starts folded. Folding is session-only and never changes settings or output. Destination and Export files remain outside the folding area.
- Selected Library thumbnails have only their coloured outer outline, with no inner picture-frame outline or pressed shadow. Selected folders and albums use a flat deep-surface fill, no inset shadow, and no empty padding between the row and its surrounding section dividers.
- Details sections have one full-width separator per boundary. Grade's source rail keeps a continuous edge when open or folded; header, panel and scope separators meet without inset gaps.
- Round 2: opening Grade's metadata rail reserves its width rather than covering the fixed viewer/status/scopes chrome. Fit, above-Fit and panning affect only the image. The horizontal chevron changes direction immediately, without rotating through a corner-shaped intermediate glyph.
- Export reserves space for its status/footer below the analysis dock. Grade, Proof and Export keep the same reachable right-aligned scopes toggle, including when folded. Scope controls never overlap it; secondary labels hide in narrow docks while the dropdowns retain accessible names. The chart fits the remaining dock height so its bottom-axis labels remain visible; long numerical readings scroll independently.

These decisions supersede the earlier workflow-plate, Default Dark and pressed Library-selection descriptions. Geometry checks allow at most one CSS pixel of rounding at joined borders and containment boundaries; no rendering, delivery or numerical limits change. Round 2 review uses Modern Dark and Default Light at 1408×794, with dock containment also checked at 2560×1440.

## Product character

HDR Finisher should feel like a precise finishing instrument: quiet, dense, predictable, and subordinate to the image. The interface is dark because it surrounds color-critical work, not because decoration is a goal. Controls should communicate their state without competing with the preview.

Use these principles when changing the interface:

1. Start neutral. Opening the app must never imply that an old grade or preference is active.
2. Reveal complexity progressively. Keep the workspace scannable, then expose detail on request.
3. Prefer explicit state over clever shorthand. A label should be understandable without prior knowledge.
4. Preserve the image as the visual priority. Chrome, motion, and accent color stay restrained.
5. Make preview behavior and export behavior distinguishable. Never imply that a display preview proves the exported file.

## Startup and persistence

Every application load begins from the canonical editing defaults. Theme and existing application settings retain their established persistence. The November 4 v1 brief explicitly adds accent colour as the only new persistent visual preference: Purple (default), Burnt orange, Blue-gray, Coating blue or a custom six-digit sRGB colour. It uses application preferences, never project or preset files. Unknown or missing choices return to Purple; no migration is provided.

- Do not restore adjustments, proof options, comparison layout, preview-quality mode, scope range, rail visibility, rail sizes, dock size, dock tab, or dock visibility from browser storage.
- All grade control groups begin collapsed. This includes HDR, SDR, Curves, and Film Look groups.
- Source Interpretation and Metadata disclosures begin collapsed.
- The source rail begins visible, the analysis dock begins open on Histogram, and the comparison viewer begins in Single view.
- High-res Preview begins off; the scope range begins at 4,000 nits.
- Chromium Proof begins at JPEG Ultra HDR, Auto target, and visible proof watermark.
- Editing and layout choices remain active for the current page session only. Reloading or restarting returns them to defaults; the documented application preferences above are exceptions.
- Exports and deliberately recorded proof evidence are durable artifacts; transient interface preferences are not.

When adding a new preference, default to session-only behavior. Persistent state requires an explicit product decision and documentation update.

## November 16: Grade module order

Both lanes show Highlight compression → Tone → Exposure bands → Curves → Color
sliders → HSL → Color wheels → Black & white → Detail → Film look → Vignette.
RAW highlight recovery, Denoise, Crop & rotate and Perspective stay above them.
This is panel organization only, not processing order. Highlight compression
uses the same header, bypass, reset and collapse affordances as other modules.

Its first row is HDR Peak (the delivery target) or the fixed SDR line
“Peak: SDR white (100%)”, followed by Mode, applicable controls, the graph and
Advanced highlight controls. A short helper below HDR Peak appears only when a
known display peak is lower than the target. The ordinary text button “Use this
display” is explicit and undoable; telemetry never changes a delivery target.

## Information hierarchy

November 26: the Navigate overview has a thin `plate-edge` border directly around
its preview, without padding. A solid `raised` strip above the preview holds two
full-width `muted` grip lines and remains the drag target. No visible title is
shown; the button retains its Navigator accessible name, keyboard centring and
picture click-to-pan. The strip uses the existing chevron height and disclosure
inset tokens. A translucent separator token must never fill this floating frame.

The workspace has four stable regions:

- Source rail: source identity, interpretation, metadata, and preview facts.
- Viewer: the image, comparison modes, zoom, and preview-only overlays.
- Grade rail: HDR and SDR authoring controls.
- Analysis dock: scopes and technical inspection.

Keep source facts separate from grade decisions, grade decisions separate from viewer tools, and viewer tools separate from export confirmation.

## Disclosure groups

- Use a single 12px chevron pointing right when collapsed and rotated down when expanded, including top-level groups and sub-sections. Keep the existing header target; section numbers are removed.
- Expanded top-level bodies run full bleed across the Control Panel. Use the shared 1 px neutral hairline open-section cue and internal separators; do not wrap expanded bodies in rounded tiles or heavy neutral bands. Reserve the raised bordered tile for honest parent/sub-control groups.
- The whole labeled header is the disclosure target; Reset and bypass remain separate targets.
- New grade groups start collapsed unless a documented workflow requirement says otherwise.
- A group body opens directly below its header and must not shift unrelated controls horizontally.
- Collapse is organizational only. It never enables, disables, resets, or bypasses processing.
- `aria-expanded` must match the visual state, and the hidden body must not remain keyboard-reachable.

### Sub-sections and fixed stage shortcuts

Film Look uses five subordinate disclosures: Camera, Negative, Development,
Print and Scan. Use a small right-pointing chevron which rotates down when
open, no number, a short current-setting summary, and a Reset dot for deliberately
set controls. Keep the whole heading keyboard-operable with `aria-expanded`
and `aria-controls`; hidden content cannot receive focus. A long summary may
truncate visually but retains its full accessible text and hover title.

The Film Look module starts collapsed. Inside it, Negative starts open and the
other four stages folded (Steve, October 16). Stage disclosure state lasts for
the page session, across module folding and HDR/SDR switching; it is never saved
with a project or preset and never changes processing.

Fixed shortcuts live as small wrapping buttons inside their owning stage.
They are actions, not managed presets or persistent selection indicators.
Format and Lens sit inside Camera; Print and Scan have their own rows.
Development uses the five whole-stop Push/Pull segments. Complete recipes use
the shared Preset button and Adjustment Presets dialog, under Built-in / Saved.

Keep ordinary sliders full-width, even where the illustrative mock-up shows
pairs. Use the real instrument sliders, switch material and segmented tokens.
Halation and Grain may use raised tiles for their honest sub-control grouping;
grain trims sit beneath the relationship label Tone response. Stock-owned,
inherited controls carry a muted STOCK tag; deliberate settings carry the
Reset action, stronger value ink and accent slider fill.
This applies to selects, switches and segmented controls as well as sliders.
Equal-value deliberate edits still count as modified. Resets restore the stock value
or common baseline. Slide films retain Print settings but lock every Print
action, including its resets and shortcuts, until a negative is selected.

## Modified state

Show a small neutral dot beside Reset for a modified module. Do not show Mod chips.
The visible Reset action and accessible state supply meaning alongside the dot.
- Untouched group headers omit status copy. Reset is shown only for a modified group.
- Reset returns only the named scope to canonical defaults and immediately clears its modified state.
- Bypassed and modified are independent states: bypass keeps the authored values.

## Color system

Runtime `frontend/visual-tokens.css` owns the three current neutral palettes and material faces. The v1 reference [tokens.json](v1-visual-refinement/tokens.json) retains the deprecated Default Dark column as history, not a current theme. `visual-controls.css` applies runtime tokens to the existing app structure. Do not add literal interface colours in component styles.

On December 22 Steve approved the existing gradients as part of the
button plates. Use the complete `--plate-primary` face with its
`--plate-primary-edge`, keeping the separate Batch and Library edges.
The same rule covers the existing slider fills, switches, interaction
states, translucent surfaces, shadows and filters. Only the
[listed recipes](../technical/briefs/v1-stabilization.md#approved-finishes)
may use `color-mix()`, in the shared palette. New recipes need approval.
Control styles and scripts consume the finished values.

Keep the `--app` colour in each theme and `--splash-background` in
six-digit hex so Electron can read them before the first page loads.
The read-only browser Proof uses its own shared `--proof-page-*` values
to keep its fixed surround and system text independent of theme settings.

November 26: exact-value extraction centralizes the fixed wheel/rail spectra,
shared `space-*` scale, graph-selection ink and Retouch overlays in the runtime
tokens. These common-root values are available in every theme; they are not
missing theme overrides. Retouch source/destination/brush and their dark edging
retain their previous colours and alpha values over photos. Equal-valued tokens
with different roles (for example a font size and a panel height, or a label and
a scope channel) stay independent. No palette, spacing or material changed.

| Role | Modern Dark | Default Light | Studio Gray |
|---|---|---|---|
| Viewer | `#080808` | `#dcdcdc` | `#383838` |
| Panel | `#121212` | `#f1f1f1` | `#333333` |
| Raised | `#191919` | `#fafafa` | `#3a3a3a` |
| Text | `#f2f2f2` | `#1c1c1c` | `#f2f2f2` |

November 14 round 2: Default Dark and its lift are retired; Modern Dark
preserves its original palette and is the fallback. Settings uses existing lg (16px) text and
controls, md (14.5px) supporting copy and 2xl headings. Application menus
use a solid raised surface, a 2px muted-ink border and the existing popover
shadow. The root menu aligns with the left edge of the hamburger glyph.

The selectable accent starts at Purple `#9b7bff` (Steve, November 15); presets also include Burnt orange `#d0612a`, Blue-gray `#566481` and Coating blue `#38a3dc`. For chosen A, derive strong as 72% A + 28% white, low as 82% A + 18% black, and bed as 16% A + 84% panel. On-accent is `#120c08` above linearized sRGB relative luminance 0.18, otherwise white. These formulas apply in every theme, following Steve's November 4 clarification; there is no automatic contrast substitution for Light or custom colours.

Accent text uses `accent-strong`. Required copy uses `body`, `text` or `muted`; `quiet` is only for nonessential marks. Warning chrome uses yellow `attention`; `headroom` is data only. Stars use neutral `star`. Colour-label, scope, curve, exposure-band, Kelvin and tint colours retain their independent meanings and never follow the chosen accent. No decorative glow.

Soft plates use `plate-up`, `plate-down`, `plate-edge`, `plate-lift` and `plate-press`. Recessed value holders use `input` / `rail-face` and `rail-shadow`. Satin `thumb-face` is limited to slider thumbs.

### Panel title component tokens

Title-case panel titles: Afacad 12px, weight 600, no tracking. Group names: sentence-case Afacad 14.5px, weight 500, no tracking. Use Raw development, Highlight reconstruction, Exposure bands, Highlight compression, Crop & rotate, Black & white and Film look; preserve HDR, SDR, HSL and proper product names. Nested module and dialog headings also use sentence case. Group headers are 34px. The runtime aliases in `visual-tokens.css` preserve the existing semantic component hooks. Title tooltips retain their shared 2.5-second delay and keyboard access.

## Typography and copy

- Afacad is the reading, marking and number family throughout the interface, with tabular figures. The full normal/italic family is bundled under the OFL; variable faces provide runtime weights.
- IBM Plex Mono is reserved for filenames and genuinely character-aligned readouts.
- Every font size, weight, family, line height and letter spacing comes from the type tokens in `visual-tokens.css`; write no literal values elsewhere (`tests/font-tokens.test.js` enforces this). Canvas text uses `HDRAppearance.font()`.
- Type scale: `--font-size-min` 11px (badges, scale labels, counts; nothing is drawn smaller), `xs` 12px (captions, file names, status bars), `sm` 13px (labels, helper text, values, Details panel), `md` 14.5px (body, buttons, menus), `lg` 16px, then `xl` 18, `2xl` 20, `3xl` 24 and `4xl` 28px for headings and glyphs.
- Title hierarchy (November 7), each a role token: page titles (workflow tabs) `--page-title-font-size` 24px, largest; panel and window titles `--panel-title-font-size` 18px; section and module titles (Library sidebar sections, Control Panel modules) `--group-title-font-size` 16px. In-panel tabs use `--tab-font-size` 16px. Smaller text inside modules keeps the scale above.
- Families are three roles: `--font-title`, `--font-body` and `--font-mono`. A theme or a future user font choice overrides these and the scale in one place.
- Place names and counts sit in the bottom status bar (Library folder or album, Export batch counts); toolbars above the photos are centred.
- Keep labels concrete, use sentence case, and include appropriate units (EV, nit, %, K).
- The toolbar logo is the square mark from the app icon (`assets/brand/hdr-finisher-mark.svg`, the simple icon trimmed to its drawing), 26px high. The Library sidebar chevrons line up with its left edge.
- The menu button and window controls use Tabler icons: the menu glyph is drawn at 28px, the window controls at 16px, so the primary menu outweighs the quiet system controls.
- Tooltips name a control only when its label is hidden (including responsive icon-only forms). Explanations, warnings and disabled reasons remain. Full names and values appear only when clipped. Labelled controls retain shortcut-only help pending review.
- Aim for one or two lines. Explain what changes in the photo, which way to move a control or what an action affects. Keep warnings and reasons an action is unavailable even when they need more space.
- A slider and its label share the explanation. Keep typing instructions on the editable number. A specific warning on the control takes priority. Keep internal implementation details out of product copy.

## Controls and feedback

- Neutral values use neutral styling; modified values use the accent fill and stronger readout color.
- Sliders retain native keyboard semantics and expose a directly editable numeric readout.
- Double-clicking a value enables exact entry; Reset restores the documented default.
- Bypass controls use the shared tokenized eye component and preserve their settings. The neutral grey eye means visible/enabled; a stronger neutral eye with a diagonal strike means bypassed. Local-adjustment eyes live in each adjustment row immediately before its overflow menu.
- Disabled controls remain legible enough to explain the pipeline but cannot appear active.
- Interactive preview feedback should begin promptly; settled scopes and refinements may follow.
- Preview-only controls must say when they do not affect export quality.
- Global and local adjustments use the shared `.instrument-slider-control` component. The first row holds the sentence-case control name at left and its numerical value at right; the uninterrupted slider occupies the complete second row below it.
- Standard instrument-slider labels and values use tabular Afacad. Every ordinary slider in a section uses the full available row width.
- Compact side-by-side label / rail / value rows are permitted only inside `.slider-group-tile .compact-subrails` or another explicitly documented dense component. They must never appear as ordinary peer sliders.
- Tracks, fills, labels, values, and bar thumbs must not change shape or weight between global grading, local Light and Color controls, Brush Controls, Gradient Controls, and Adjustment Opacity.
- Rails are borderless recessed channels. A dark-to-light vertical face plus a black upper inset and restrained bright lower lip produces the chamfer and internal depth; these are continuous surface treatments, not tick, home, center, or grid marks. A 1px origin line marks a mid-rail home; its fill is square at home and rounded at the other end. A triangle below the rail marks home when modified.
- Color-bearing rails—Kelvin temperature, green/magenta tint, and RGB primary hue/purity—retain their full semantic horizontal spectrum. Kelvin runs cool blue at the left through neutral to warm amber at the right; tint runs magenta at the left through neutral to green at the right. A translucent vertical chamfer layer and the shared inset shadow provide depth without obscuring or replacing that spectrum; ordinary value fills do not cover these rails.
- Slider handles are opaque rectangular satin bars with cylinder shading and no index line. Hover does not change their dimensions. Focus is a solid 2px accent outline with 2px offset; no glow.
- Double-clicking any adjustment slider resets it to its declared default and immediately commits the change. This applies to static and dynamically generated controls; utility sliders such as zoom may opt out explicitly when reset would conflict with their interaction model.
- Brush Mask Controls apply after stroke composition in this order: Shift Edge, Feather, then Opacity. Shift Edge is a signed control (negative contracts, positive expands). Feather performs a float32, aspect-ratio-aware Gaussian smoothing of the shifted mask so both the overlay and the applied grade share a continuous edge at every preview resolution.
- Brush Control Feather uses a monotonic perceptual response curve with fine control at low values and full falloff at 100%. Overlapping samples within one stroke use maximum falloff coverage rather than accumulating alpha, so increasing Feather must never harden the rendered edge.
- The Gradient mask tool uses the bundled Tabler `square-half` asset, and Luma uses the bundled Tabler `brightness-half` asset. These are real local SVG assets from the same licensed icon family as Brush, Erase, and Path; do not replace them with font glyphs, placeholders, improvised SVGs, emoji, or text-only buttons.

### Instrument slider and rendition-tab component tokens

Runtime geometry is in `visual-tokens.css`: 9×20px ordinary satin thumb, 7×15px compact thumb, shared rail geometry and a reserved scale strip below. Global and Local retain the same instrument component. Dense subordinate controls keep their existing layout. The existing HDR/SDR folder structure remains for round 1; its structural rebuild is separately briefed.

### Parent and subordinate slider tiles

- One raised tile and inset ring form the grouping boundary. The full-size parent appears first, followed by a divider, an honest relationship label, and compact child rails.
- Use `Targeting` for a raised tile with independently stored subordinate controls. Use `Applies to` only when the parent actually changes or distributes into its children.
- Child rows use aligned fixed label and value columns around the compact rail. Default child values remain muted; modified values use primary ink plus structural modified state.
- Visual hierarchy never invents data coupling. Child edits remain isolated unless the product model explicitly defines a coupled operation. Parent, child, and whole-group reset meanings remain distinct.

### Slider options

- Global HDR and SDR Tone and Local Light use ordinary, full-width instrument sliders for all main controls. No tile surrounds the zone sliders and Local Light has no Tone distribution heading.
- Place the tip of the home triangle against the bottom of the rail. Leave the next label and value in their usual positions. Keep the pointer target and reserve room for snap labels while visible.
- Put a + button immediately after Shadows, Midtones, Highlights and Sharpen. Change it to − when open. Use the setting name in its accessible label and expose its expanded state.
- Indent Center and Width or Radius and Threshold under the parent slider. Show each value only on its own row. Use a hairline at the left. Omit the Range and Targeting strips.
- Share disclosure state by setting across HDR, SDR and Local for the session. Keep the histogram preview on Tone controls.

### Toggle and segmented controls

- Switches have a 50×22px recessed track, accent-filled when on, and a 22px soft plate knob moving 28px. ON/OFF marks supplement position; the PNG knob is unused. Preserve native checkbox semantics and clickable labels.
- Segments and viewer toolbar groups are joined soft plates, separated by a 1px edge, with pressed-in selection and accent-strong ink.
- Primary actions, including Export, use the selected accent plate; warnings never supply an action's fill.
- Collapse buttons use the shared chevron, rotated for direction, in a 26×24px plate.
- Disclosures, tree arrows and selects share the same chevron geometry. Filled triangles only mark values.
- Retain keyboard navigation, accessible names and pressed/selected states.

### Slider and graph modifiers

- Ctrl provides approximately 10× finer movement for slider drags, slider arrows, assigned continuous-control commands, Curves, and Exposure Bands. On macOS this means the Control key, not Command.
- Shift activates semantic snapping for range sliders only. Shift+Arrow chooses the next legal landing position; Shift+drag chooses the nearest one. Ctrl+Shift follows Shift snapping.
- Shift landing positions come from one centralized profile and are drawn with labels below the hovered slider while Shift is held. The default has five unique positions including home; explicit EV, percentage, Kelvin, degree, nit, and dynamic/asymmetric profiles include only legal values.
- Fills originate at the declared home. A mid-rail home has an origin line and a square fill edge. Ctrl hover shows FINE, one extra decimal and 41 fixed ticks (major every fourth); Shift hover shows SNAP and legal landing ticks. A key legend brightens while a slider is hovered. These markings do not alter input behaviour.
- Curves and Exposure Bands keep ordinary Shift graph movement. Exposure Bands preserves Ctrl/Command+Left/Right for horizontal band movement while Ctrl+Up/Down and Ctrl-drag provide precision.
- Alt/Option is not a precision alias. Home/End, direct entry, double-click reset, preview scheduling, and commit boundaries retain their existing meanings.

## Control Panel chassis and local hierarchy

November 4 follow-up: the v1 Control Panel section layout is implemented. The source identity/spec-plate rebuild remains deferred.

- The Control Panel opens in Global and offers Global / Local / Retouch as a keyboard-operable tab list. Only the chosen mode is visible. Mode, rendition and fold-out state last for the session and are never saved in projects or presets.
- Global shows shared Raw development, Highlight reconstruction, Crop & rotate and Perspective beneath **Both renditions**, followed by **Per rendition** and the underline rendition switch. Local holds masks and local grades; Retouch holds source repairs beneath **HDR + SDR · before crop**.
- Put the session-only Solo toggle on the right of the Control Panel title row. Use the existing pressed button style. After folding, scroll the panel just enough to reveal an obscured title and the start of its controls below pinned tabs.
- In Global SDR put M, presets and visibility in that order after the name and Reset. Use compact action targets with the space-2 gap. Allow the name to truncate first. Hover and keyboard help describe the one-time match. Keep the main Match HDR action separate.
- Group HSL sampling modes in a joined row under the wheel. Keep Show selection separate and put the channel reset beside the channel name.
- Global and Local share one underline HDR grade / SDR grade switch, including the preview's rendition choice. It stays pinned beneath the mode header once reached, without folder borders. Global SDR shows a recessed Match HDR row below it. Stale matches add a 3 px attention rule and Rematch HDR.
- Multiple top-level disclosures may remain open. Sections have no numbers. An open section keeps the hairline and full-width raised content surface. Long names truncate before the independent Preset, Reset, bypass and modified-dot controls. Display names are Color sliders and Color wheels; internal keys are unchanged.
- Local shows New adjustment and four mask tools, overlay and More; Masks · HDR + SDR and stack actions; the selected mask's folded settings; then the pinned local underline rendition switch with Light open and Color, HSL and Detail folded. Paint / Erase belongs inside Brush settings. Invert, gizmo visibility, overlay colour and brush clearing/undo live in More. Mask and repair lists show up to six rows before scrolling.
- Clicking a mask tool starts an adjustment immediately, including clicking the lit tool. Clicking a row selects it without creating one. An unused row stays muted until its first brush stroke, gradient placement, completed path, or luma range edit/photo sample. Another tool converts it; clicking the lit tool starts a new draft. Selecting another row, leaving Local, or loading a photo discards an unused draft without a history edit. Creation and first content form one undo step (Luma rule approved by Steve, October 23).
- Retouch has Inpaint, disabled Heal/Clone marked Soon, Size (up to 1,024 native pixels) and Hardness instrument sliders, automatic search/patch/iterations/seed settings and newest-first repairs. New settings apply to the next stroke; the selected repair offers Retry and Remove. Solving and errors use the status row, with Cancel only while solving. Heal and Clone remain unbuilt.
- Leaving a mode ends its viewer tools, including mask/retouch gestures, HSL picking and crop/perspective drafts. Hidden mode controls cannot receive keyboard focus.
- Selected tools and adjustment rows keep the existing accent bed and restrained structural marker.

## Curves and graphical editors

- Curves begin neutral with three editable points at 25%, 50%, and 75%, plus fixed black and white endpoints.
- Left-clicking the curve line adds a point at that position.
- Left-clicking an existing point selects it; left-dragging adjusts it.
- Right-clicking an interior point removes it.
- Fixed endpoints cannot be removed.
- Selected points use the selected-point token; channel curves use their channel tokens.
- Canvas instructions must be available through an accessible label and keyboard operation.

### Local path editor

- Creating a path starts an unsaved draft: click for a sharp node, click-drag for a smooth node, and close through the first node, Enter, or a valid external interaction.
- Path and Feather are explicit edit modes. Both boundaries remain visible, but only the active boundary shows interactive anchors and the selected node's handles.
- Left-clicking a segment inserts a node; right-clicking a node removes it down to the three-node minimum, matching the global graph convention.
- Sharp and smooth modes use icon-and-label buttons. Sharp nodes are square and smooth nodes circular, so type never depends on color alone.
- Boundaries use a dark halo plus a high-contrast foreground stroke. The feather boundary uses marching ants, with static dashes under `prefers-reduced-motion`.
- Selected anchors use the shared warm selection token and a contrasting ring. Visible anchors and handles are enlarged, and hit testing provides at least a 28 px target.
- Handles appear only for the selected node. Path handles plus Feather handles and anchors may be manipulated beyond the image edge anywhere the viewer overlay remains available; a warm hover ring confirms acquisition in the letterbox.
- The shared instrument slider controls the global feather baseline; Reset Feather Shape rebuilds a uniform boundary without changing that baseline.
- Moving a local grade control dismisses the colored mask fill so exposure and color changes remain judgeable; the editable boundary lines stay visible.
- Keyboard parity includes previous/next selection, node/handle target cycling, arrow nudging, segment insertion, removal, and explicit Sharp/Smooth controls.

### Curve graph component tokens

The curve graph is a reusable instrument component. Its runtime values live in `frontend/styles.css`; canvas code must read these tokens rather than introduce literal colors or sizes.

| Element | Token | Current value | Rule |
|---|---|---:|---|
| Graph grid | `--curve-grid` | `#ffffff14` | Quiet one-pixel horizontal grid; use on both HDR and SDR curves |
| Identity line | `--curve-identity` | `#ece9df2e` | Neutral diagonal reference below the authored curve |
| Luma / neutral curve and point | `--curve-neutral` | `#ece9df` | SDR Luma stroke and unselected interior points |
| Red channel curve | `--curve-red` | `#ff8585` | Red-channel stroke only |
| Green channel curve | `--curve-green` | `#7fe6a8` | Green-channel stroke only |
| Blue channel curve | `--curve-blue` | `#7db8ff` | Blue-channel stroke only |
| Fixed endpoint fill | `--curve-endpoint` | `#7f7a6f` | SDR endpoint fill; HDR endpoints use their exposure-band color |
| SDR selected fill | `--graph-selected` | `#efbb55` | Selected SDR point fill; HDR selection retains its exposure-band fill |
| Curve width | `--curve-line-width` | `2.5` | Main curve stroke width in canvas pixels |
| Editable point radius | `--curve-node-radius` | `5` | Default interior control point |
| Endpoint radius | `--curve-endpoint-radius` | `4` | Fixed black and white anchors are intentionally smaller |
| Selected point radius | `--curve-selected-radius` | `6` | Selected control point expands without changing its center |
| Selected ring | `--curve-selected-ring` | `#edf0f1` | High-contrast outline around the selected point |
| Selected ring width | `--curve-selected-ring-width` | `1.5` | Canvas-pixel outline; selection cannot rely on fill color alone |
| Axis label | `--curve-axis-label` | `#e0e8ebad` | Two-row compact nit labels below the HDR plot |
| Reference-white guide | `--curve-reference-line` | `#97e0ec7a` | Stronger vertical guide at the active exposure preset's reference white |
| Exposure-band wash | `--curve-band-opacity` | `0.1` | Background band opacity; preserves curve and grid legibility |

HDR exposure-band colors are shared by the False Color key and the curve graph. The ordered tokens are:

| Band role | Token | Current value |
|---|---|---:|
| Deep shadow | `--exposure-band-deep-shadow` | `#2e006b` |
| Shadow | `--exposure-band-shadow` | `#002ed9` |
| Low midtone | `--exposure-band-low-mid` | `#009eff` |
| Midtone | `--exposure-band-mid` | `#00d959` |
| Reference white | `--exposure-band-white` | `#fae02e` |
| Highlight | `--exposure-band-highlight` | `#ff7a1f` |
| Peak / over-range | `--exposure-band-peak` | `#ff1f1f` |

- HDR graph backgrounds use low-opacity vertical exposure bands derived from the selected exposure preset. Boundary guides, Luma curve segments, and point fills use the same ordered palette.
- Red, Green, and Blue curves retain their channel-token stroke so channel identity remains unambiguous; their HDR background and nodes still expose the input exposure bands.
- HDR point selection uses the exposure-band fill plus the selected ring. SDR point selection uses `--graph-selected`; SDR endpoints use `--curve-endpoint`, and other SDR points use `--curve-neutral`.
- A displaced point carries the shared return-to-home cue on the side facing the identity line: below a point that is above identity, and above a point that is below identity.
- HDR nit labels include the `0` endpoint, every visible exposure-band boundary, and the `10K` PQ endpoint. Labels may use two rows and must be collision-checked; do not hide the low-end labels to solve overlap.
- The HDR horizontal domain must match processing: the active project reference-white anchor (203 nits by default, or the controlled 100-nit workflow) is at 50%, the shadow half uses the production shadow-power mapping, and the upper half is logarithmic through 10,000 nits.

Exposure Bands follows the same direct-manipulation principle with distinct mouse buttons:

- Left-click the exposure curve to add a band at that brightness.
- Right-click an interior band to remove it.
- Left-drag an existing band to adjust its input position and exposure effect.
- The darkest and brightest endpoint bands cannot be removed.
- Add Band, Remove Band, and keyboard controls remain available as explicit alternatives.

### Exposure Bands graph component tokens

Exposure Bands is a stop-based equalizer centered on the active project reference white. Its canvas must use the equalizer tokens in `codebase/frontend/styles.css`.

| Element | Token | Current value | Rule |
|---|---|---:|---|
| Minor grid | `--equalizer-grid` | `#ffffff14` | One-pixel EV grid |
| Zero-adjustment grid | `--equalizer-grid-strong` | `#ece9df42` | Stronger horizontal home line at 0 EV adjustment |
| Reference-white guide | `--equalizer-zero` | `#9b7bff52` | Vertical input guide at 0 EV / active project reference white |
| PQ-limit guide | `--graph-limit-line` | `var(--attention)` | Dashed vertical guide at 10,000 nits |
| Zero-axis label | `--equalizer-axis` | `#9fbcca` | Emphasizes the 0 EV input label |
| Active curve | `--equalizer-curve` | `#edf0f1` | Enabled equalizer curve stroke |
| Default point | `--equalizer-node` | `#ece9df` | Unselected enabled band point |
| Selected point | `--graph-selected` | `#efbb55` | Selected band point and influence emphasis |
| Disabled state | `--equalizer-disabled` | `#7f878d` | Bypassed curve and point treatment |
| Influence wash | `--equalizer-influence-wash` | `#efbb5517` | Selected band's horizontal influence range |
| Curve width | `--equalizer-line-width` | `2.25` | Main curve stroke in canvas pixels |
| Default point radius | `--equalizer-node-radius` | `4` | Unselected band point |
| Selected point radius | `--equalizer-selected-radius` | `5.5` | Selected band point |

- Input brightness is labeled primarily in EV because band spacing, horizontal movement, and influence radius are stop-based. The selected-band readout pairs EV with nits, for example `0 EV · 203 nit` in a default project; the graph also labels the 10K PQ boundary.
- The horizontal input domain runs from -6 EV through the 10,000-nit PQ boundary. The vertical adjustment domain runs from -2 EV to +2 EV with 0 EV as home.
- Positive adjustments place a point above home and show the shared cue beneath it. Negative adjustments place a point below home and show the cue above it. Neutral points show no cue.
- The selected influence wash communicates reach only; it must not obscure the curve, grid, points, or return-to-home cues.

### Shared return-to-home indicator tokens

Curves and Exposure Bands use the same directional cue geometry and color. The cue always sits on the side of the point facing its home line and disappears within the neutral tolerance.

| Element | Token | Current value | Rule |
|---|---|---:|---|
| Cue color | `--graph-home-cue-color` | `#edf0f1` | Reuses the existing neutral/selection-ring color; do not add a direction color |
| Cue opacity | `--graph-home-cue-opacity` | `0.62` | Keeps the indicator subordinate to the point |
| Point gap | `--graph-home-cue-gap` | `1.5` | Clear space between point edge and cue |
| Cap length | `--graph-home-cue-length` | `6` | Width of the horizontal directional cap |
| Stroke width | `--graph-home-cue-width` | `1` | Hairline cue stroke in canvas pixels |
| Neutral tolerance | `--graph-home-epsilon` | `0.006` | Suppresses visual noise at home |

### Graph canvas resolution and layout

- Curve and Exposure Bands canvases use the same 16:11 displayed aspect ratio.
- The bitmap backing size must equal the current CSS-pixel size multiplied by `window.devicePixelRatio`; drawing coordinates, line widths, hit testing, and documented point sizes remain in logical CSS pixels.
- A `ResizeObserver` redraws both editors after disclosure, rail resizing, window resizing, or display-scale changes. Do not stretch a fixed 320×220 bitmap to fill the rail.
- Exposure Bands reserves a 34 px logical left gutter and 14 px right gutter. Signed Y-axis labels, including their `+`/`−` prefix and `EV` unit, must remain fully inside the canvas.
- Curve labels and Exposure Bands labels use the same device-scale-aware text rendering path. Preserve whole logical-pixel label positions where practical and never compensate for blur by increasing font weight.

## Spacing and geometry

Use the runtime tokens and existing component rhythm as the baseline:

- Source rail: 232 px default.
- Grade rail: 336 px default and minimum (existing `--grade-w` token; previously 320 px). Exposure Bands actions stay on one line and Curves nit labels fit on one row. The app minimum remains 1100 px.
- Analysis dock: 252 px default.
- Top bar: 44 px; panel headers: 40 px; status: 28 px; Library rows: 24 px.
- Control rows keep their existing content layout with the shared slider scale strip.
- Control-group and RAW DEVELOPMENT disclosure header: 34 px via `--control-group-header-h`.
- The default field corner is 3 px. Keep the existing plate, panel and pill
  tokens. Steve approved the remaining shapes on December 22. Use the
  matching `--radius-…px` token for 1, 2, 4, 7, 9, 12 and 18 px corners,
  `--radius-circle` for round marks and zero for square corners.
- Keep icon dimensions separate from type and button hit areas. Use the
  existing chevron and bypass tokens, `--icon-*` sizes for the other
  glyphs and the product and splash dimensions for their respective marks.
  Relative tool and folder sizes follow the text and tile as before.
- Hairlines separate dense regions. All panel edges and section dividers use one 1 px neutral hairline. Shared edges have one owner; full-height splitters keep the preview, status and scopes edges continuous. Buttons, inputs and pop-ups keep their own outlines.
- Keep hit targets comfortably larger than their visible glyphs.

Panel header geometry is shared in `visual-controls.css` through `--panel-header-h` (40px), including Library, Grade, Proof and Export side and centre bars. The height includes the bottom divider; headers have no vertical padding and do not grow around toolbar contents. Panel-header icon actions (including collapse and Export Presets menus) are 30?30px via `--panel-control-h`; chevron glyphs remain `--chevron-size` (14px). Compact row/card/section icon actions use `--compact-action-size` (26?26px): Export card and output-version menus, Grade preset/bypass, Local and Retouch row actions. Header tool buttons are 30px high, with text and icons centred; panel title margins must not shift the shared label baseline.

Resizable regions may change during the current session, but return to these defaults on reload.

### Compact workspace

- The shared frontend supports a 1100×720 viewport on macOS and Windows. Below 1500 px wide, the workspace enters compact mode.
- Metadata is the only region collapsed automatically. Its 44 px rail remains visible, and reopening it presents a temporary source overlay without reducing the viewer or Control Panel width.
- The Control Panel remains docked at a minimum of 300 px. Scopes remains open by default and retains its explicit Collapse control.
- Comparison layout, zoom, Fit, and 100% stay in the viewer toolbar. Overlays and High-res Preview move into the keyboard-accessible Viewer options popover.
- Compact state and explicit panel choices last only for the current page session. Returning to a wide viewport restores the user's wide Metadata state.
- Responsive decisions use the available viewer width for warnings and viewer chrome; warning actions must never be clipped by a rail.

## Accessibility

- Every interactive control needs an accessible name.
- Disclosure, bypass, pressed, selected, and disabled states must be exposed semantically.
- Never rely on color alone for modified, warning, success, or failure state.
- Keep keyboard behavior equivalent to pointer behavior.
- Focus uses a neutral 2 px text-ink outline for keyboard/assistive navigation. Pointer clicks and slider drags do not show a focus frame (Steve, November 4, 2026).
- Use the specified ink roles for readable text. Steve accepted that every theme/preset need not meet WCAG in this round (November 4); keep the literal accent formulas rather than introducing adaptive behaviour.
- Canvas editors require equivalent keyboard commands and descriptive `aria-label` text.

## Review checklist

Before merging a UI change, confirm:

- A fresh load has no restored interface preferences or adjustments.
- Every grade group and source disclosure starts collapsed.
- The dot beside Reset clears when Reset restores defaults.
- HDR and SDR lanes remain visually and behaviorally consistent.
- Keyboard, focus, and ARIA states match pointer behavior.
- The interface remains usable at the supported minimum width.
- Preview-only behavior is not presented as export behavior.
- Automated frontend contracts and the relevant browser interaction checks pass.
- Any new pattern or exception is added to this document.

## November 6: toolbar and tab decisions (supersede earlier skin rules)

The main toolbar combines the logo, HDRF, menu button, workflow tabs, Autosave
and custom Windows/Linux controls. macOS uses native inset traffic lights and
system menus, with no custom controls or menu button. Recent projects belongs
in File. Empty toolbar space drags; double-click maximizes/restores.

In-panel tab sets use joined plates: raised unselected segments, pressed
selected segments with accent-strong text, and the existing plate edge, lift
and press tokens. Mode tabs are tallest, rendition/subsets smaller, and wheel
ranges smallest and inset. Workflow tabs (revised November 14) are flat,
full-header-height navigation with a lower accent eyebrow touching the divider
and accent-strong active text. They keep the current page-title font and size;
there are no step numbers, connectors or button plates.
The toolbar height and navigation behaviour stay unchanged.
Keep existing tab locations, changed dots, keyboard and ARIA behaviour.


Accent is reserved for selected tabs/items, the primary action and enabled
sliders/toggles. Enabled toggle tracks are accent-filled. Autosave uses the
ready status colour; bypassed modules stand out through the struck eye.


## November 6: resize dividers (round 2)

Panel resize edges occupy one CSS pixel and draw one continuous neutral
hairline, with no resting band. The invisible grab target overlaps four pixels
on each side. Hover/focus/drag may brighten the line; resizing, keyboard and
double-click actions remain unchanged. Neighbouring dividers meet the line.

## November 6: Color wheel grid (round 2)

The wheel centre is transparent: the panel shows through, with eight even
spokes and two inner circles at one third and two thirds of the inner radius.
Spokes and circles share a 1.25 CSS pixel non-scaling stroke and muted ink.
Only the outer colour ring is filled. The puck is an outlined ring in every
theme, with panel-colour separation from the grid. Drawing does not change
the relationship between pointer position and grade values. The module Reset
clears all three ranges, Blending and Balance; double-click clears one range.

Panel titles and in-panel tab names use the title face, Bebas Neue (November 7;
it replaced Sofia Sans Semi Condensed to match the logo), at 16px. Bebas Neue
has capitals only and a single weight, declared across the whole weight range
so no fake bold is drawn.
Group names, body text, values, labels and other buttons retain Afacad. Small
field labels retain their current casing.

On switches use a light soft-plate knob against the recessed accent-filled
track. Off switches retain their theme's neutral soft-plate knob. Export
Settings switches are plain rows, aligned with their neighbouring fields.

Disabled primary buttons use the neutral raised plate, neutral edge and muted
text at full opacity. The accent returns when the action becomes available.

Application menus (November 6, round 6): the menu button opens a vertical list, with side submenus. Both levels use the Control Panel module-name face and size. Up/Down walk the list, Right enters a submenu, Left returns; Alt/F10 open and Escape closes. macOS keeps its system menu.

View sliders (zoom and thumbnail size) retain neutral fill at every value; the enabled-control accent rule applies to grading controls.

Library sidebar: section titles use bold 17 px title text. Add buttons have 28 px targets and a 24 px plus, shown on panel hover or keyboard focus. All reorder handles share a 24 x 28 px target and 18 px muted grip. Smart-album rows need no repeated decorative marker; editing remains in their context menu.

## November 6: toolbars fit their available space (round 6b)

The minimum window width remains 1100 px. Library, viewer and Export batch
headers stay on one row. Named inline-size containers use the actual centre
panel width, so opening a sidebar changes compaction without resizing the
window. Compact whole secondary groups first: Library Compare/Focus/Exposure,
viewer Overlays/Frame/Background, and Export Add Library selection. Tighter
spacing and a shorter Preview title follow only in smaller containers.
Keep Fit, 100%, HDR, Sort and Filter readable; keep every action available.
Workflow connectors retain their existing minimum visible length.

Icon-only actions use distinct Tabler outline assets (24 x 24, 2 px stroke,
currentColor), with upstream commits recorded in the bundled icon README.
Do not reuse visibility/bypass, mask or other established symbols for a
different action. Full-label tooltips appear on hover and keyboard focus;
existing authored explanatory strings retain their registry wording.

## November 7: Library sidebar, filter bar and Control Panel plates

The Library sidebar is the "Pinned" panel. Its panel heading holds the
collapse button, which is all that remains when the sidebar is collapsed.
Folders, Albums and Smart Albums are section titles inside it, in the module
title style. The filter bar's rating, pick and "no label" buttons draw Tabler
icons centred in 30px plates instead of font symbols. The slider key legend
is sentence case ("Ctrl fine · Shift snap · …"). The Control Panel has no
"Both renditions" or "Per rendition" labels. Its two tab plates
(Global/Local/Retouch and HDR grade/SDR grade) share one design: 30px buttons,
the full panel width less a fixed 10px inset (`--tab-plate-inset`) from the
dividers around them. HDR grade and SDR grade use the shared 2.5-second help delay.

Historical November 10 follow-up (Default Dark deprecated November 14): Default Dark neutral text is softened to text #d8d8d8,
body #c8c8c8 and muted #aaaaaa. Neutral text uses WCAG 2.2 SC 1.4.6's
7:1 normal-text contrast target on neutral surfaces, including hover plates.
Buttons use #161616 to #101010 faces, #303030 edges and a subdued top light;
hover faces rise only to #202020. Menu borders keep their 2px width and use
the softened muted ink. This is a neutral-text contrast check, not a claim
of full-app WCAG AAA conformance; accent formulas remain as specified above.

## November 10: approved component sheet

These rules supersede earlier material, selection, title and graph rules above.
The November 14 round 2 decision retires Default Dark and removes its earlier
lift. Modern Dark, Default Light and Studio Gray retain their original values.
The Default Dark-specific contrast test is retired with that theme, not
applied to Modern Dark by changing its palette or weakening a threshold.

Each joined tab segment owns its shadow: raised when unselected, pressed when
selected. The container has no drop shadow. Labels are centred and segments
are equal width with space for the widest label. Tab plates keep the existing
inset above and below. Crop and Rotate are icon-only tool plates with names on
hover and keyboard focus, matching Local tools.

Text and number fields use radius-1, input fill, plate-edge and plate-press;
units sit inside the right edge. Hover and focus brighten the edge. Dropdowns
use the button hover face and text-ink chevron. RAW toggles are plain rows.
Film section switches sit in their header without Enabled/Disabled copy or a box.

Local and Retouch lists use one input-colour surface with hairline dividers,
list-row-h (34px) rows and no pills on the rows. The scrollbar track is
permanent, with its thumb and arrows shown only when the rows overflow.
Empty lists keep the well and one centred muted line. Accent-bed is plate-down in every theme and is never
derived from the accent. Selected rows and cells use plate-press; existing
accent text and edges remain. Library selections are the November 14 exception:
folder/album rows use a flat deep fill from divider to divider, and thumbnails
use only the outer accent outline, with no inner frame or pressed shadow.

Section titles use section-title-font (Afacad medium, lg); subordinate titles
use subsection-title-font (Afacad medium, md), sentence case. Small capitals
are for field labels. Titled panel sections end with full-width hairlines,
including the last section. Details separates File, Marks, Tags and Camera.

Graphs fill only the grid rectangle with viewer colour; transparent gutters
show the owning surface (raised inside expanded modules, panel in the analysis
dock) and contain all axis labels. Curves retain their coloured zone bands.
Limits use graph-limit-line (attention),
4-by-3 dashes and matching labels. Identity lines are solid curve-identity;
Highlight Compression uses curve-neutral. Exposure Bands zero is strong grid
grey and its influence wash is #ff7a1f1f orange. Selected points remain yellow.

## November 27: one scrollbar style

Use the Library's classic scrollbar throughout the app. The lane is
\`--scrollbar-w\` (15 px), with a \`--panel\` track, \`--border\` pill thumb and
matching arrow buttons. The lane's first pixel is \`--hairline\` on the left
(top for horizontal scrollbars). The same stylesheet paints these native
Chromium parts in Default Light, Modern Dark and Studio Gray.

**December 6 update.** Control panels always keep and paint the vertical
track. Content width and divider alignment stay fixed. The native pill thumb
and up/down arrows appear only when the pane scrolls, with no fade or hover
requirement. This applies to Global, Local and Retouch in Grade and their two
boxed stacks, the Metadata and Proof rails, single and batch Export settings,
Application Settings content, and Library Details. Keep section surfaces and
dividers flush with the content edge. Add space inside rows and fields, not
around the scroll container.

Ordinary lists and documents, Library navigation and thumbnails, and Scopes
keep automatic lanes that appear only with overflow. Scrolling remains
native for the keyboard, wheel, trackpad, mouse and focus.

The Library thumbnail grid decides whether it needs a lane from the full
available width first, so a borderline folder does not keep reflowing as the
lane appears and disappears.

The upper status row uses a 1 px \`--hairline\` top border in Library, Grade,
Proof and Export. The lower Library and Export rows keep their matching top
borders.

## November 15: source browsing

Open image and Open folder share the same thumbnail grid/list browser and
temporary preview pane. Image mode selects one supported image, with Enter or
double-click to open; folder mode keeps multiple folder selection and pinning.
Choosing a photo follows the existing Grade opening behaviour. Project open/save
and export-destination browsing retain their established modes.

## November 16: help placement and dropdown popups

Tooltip help sits immediately below the hovered/focused element, or above it
when there is insufficient space below, clamped inside its window. It never
anchors to a whole panel's outer edge. Readable slider labels do not repeat as
name-only help. The shared 2.5-second delay and accessible descriptions remain.

Dropdowns retain native select semantics and use `appearance: base-select`
with `::picker(select)` in Electron's Chromium. The popup uses panel/text,
plate-edge, radius-1, popover-shadow and body type tokens. Selected options use
plate-down and accent-strong; hovered/focused options use plate-up-hover and
accent-strong. Focused options use an accent-strong outline rather than the
system focus colour. The top-layer popup scrolls within the window. The closed
control keeps its established plate and ink chevron.

## November 25: module header hover and click target

Control Panel module headers (and Raw development) take the
`--module-header-hover` face on hover: a flat neutral one step above the
rail (Modern Dark #202020, Default Light #e9e9e9, Studio Gray #424242).
`--raised` is not used because collapsed rows already sit on it. Clicking
anywhere on the header row opens or closes the module, except on the right-side
preset, reset and bypass buttons. Unavailable modules get no hover and no
pointer.
