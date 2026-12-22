# Tooltip editing catalogue

## How to edit

Steve: edit the **Text** cells in place. Keep IDs and source references intact. Edit one workflow or section at a time; save your edited copy before asking an agent to apply it. An agent compares your edited copy with a freshly generated catalogue, locates each ID in the source, applies only your wording changes, checks dynamic branches and shared uses, then regenerates this document. **Do not regenerate over unapplied edits.** The sync test will fail while edits are waiting to be applied; that is expected.

Agent: run `node tools/tooltip-catalogue.cjs > ../docs/product/tooltips.md` from `codebase` after applying edits. Use `--check` to check without writing. The extractor only reads source; it never applies edits or changes the app. IDs prefer element IDs, label targets or data paths; unnamed/generated sites fall back to file and line, so use the saved baseline when code moves.

Dynamic entries show the JavaScript expression/template, with supporting definitions listed nearby. Keep `${…}` placeholders and code intact; edit the words inside quotes. Name-only entries repeat a control, selected option or photo name; changing those may also rename the control itself. Fallback candidates can be overridden by a longer tooltip at runtime.

## Coverage and limits

This inventory contains **1253 source entries**, not 1253 distinct hover messages. Shared helpers can produce many messages; multiple sources can feed one control. It scans HTML and JavaScript in frontend and the desktop shell (including embedded markup), title/data-tooltip/data-tip/data-native-tooltip attributes and assignments, authored title-tooltip spans, accessible-label fallbacks, and selected-option names. No app or photo is opened.

Runtime names, paths, errors, backend capability messages, custom album/label meanings and selected values have no finite list of text: their expression is recorded. Arbitrary computed property names, new helper APIs, external content and native operating-system menus are not discoverable by this static scanner. Supporting expressions are conservative and may include strings that are not shown as tooltips. When adding a new tooltip mechanism, extend the extractor and its fixture test.

Clipped lane, scope, preview and filename labels use their visible text; dynamic selected options use the selected option text. See `frontend/tooltips.js` for clipping and precedence rules. The catalogue lists authored sources even if hidden or currently overridden. Platform shortcut labels may be translated at runtime by shortcut-labels.js. The historical `docs/design/HDR_Finisher_Tooltip_Copy.md` registry is reference material; this catalogue reflects current source.

## Notes for the editing pass

- Long explanations occur in RAW development, Highlight Compression, Film Look and Export. Consider whether each hover needs every sentence.
- Technical phrases include demosaic, signal-domain and gamut; related Tone screen-reader hover status also says “neutral-ray” and “limiter”. Check whether a photographer can act on them.
- Sliders inherit their heading’s explanation unless they have their own help. Tone appends the platform clipping gesture on Blacks and Whites and a histogram hint on the other ranges. Read the combined text when editing.
- HDR and SDR share much wording, but their highlight limits and delivery differ. Compare the HDR and SDR sections before changing either; duplicated entries are flagged.
- Some copy says color and some colour; nit/nits and capitalization also vary.
- Name-only tooltips help with clipped names but offer no explanation. Decide where a short explanation would help.
- Repeated Library/main-window entries and shared helpers need consistent edits; do not accidentally change only one copy.

## Library

### photo library

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Collapse folders | Collapse folders | name only (fallback) | codebase/frontend/photo-library.html::#collapse-left · [source](../../codebase/frontend/photo-library.html#L11) |
| Collapse Folders | Collapse Folders | name only (fallback) | codebase/frontend/photo-library.html:11 · [source](../../codebase/frontend/photo-library.html#L11) |
| Add Folders | Add Folders | fixed; name only | codebase/frontend/photo-library.html::#add-folder · [source](../../codebase/frontend/photo-library.html#L11) |
| Reorder Folders | Drag to reorder section | fixed | codebase/frontend/photo-library.html:11::2 · [source](../../codebase/frontend/photo-library.html#L11) |
| Collapse Albums | Collapse Albums | name only (fallback) | codebase/frontend/photo-library.html:11::3 · [source](../../codebase/frontend/photo-library.html#L11) |
| Add Albums | Add Albums | fixed; name only | codebase/frontend/photo-library.html::#add-album · [source](../../codebase/frontend/photo-library.html#L11) |
| Reorder Albums | Drag to reorder section | fixed | codebase/frontend/photo-library.html:11::4 · [source](../../codebase/frontend/photo-library.html#L11) |
| Collapse Smart Albums | Collapse Smart Albums | name only (fallback) | codebase/frontend/photo-library.html:11::5 · [source](../../codebase/frontend/photo-library.html#L11) |
| Add Smart Albums | Add Smart Albums | fixed; name only | codebase/frontend/photo-library.html::#add-smart-album · [source](../../codebase/frontend/photo-library.html#L11) |
| Reorder Smart Albums | Drag to reorder section | fixed | codebase/frontend/photo-library.html:11::6 · [source](../../codebase/frontend/photo-library.html#L11) |
| Resize folders panel | Resize folders panel | name only (fallback) | codebase/frontend/photo-library.html::#library-left-splitter · [source](../../codebase/frontend/photo-library.html#L12) |
| Grid | Grid · G | fixed | codebase/frontend/photo-library.html::#grid-view · [source](../../codebase/frontend/photo-library.html#L13) |
| Single photo | Single photo · Space | fixed | codebase/frontend/photo-library.html::#single-view · [source](../../codebase/frontend/photo-library.html#L13) |
| Full-screen review | Full-screen review · F | fixed | codebase/frontend/photo-library.html::#review-view · [source](../../codebase/frontend/photo-library.html#L13) |
| div | Thumbnail size | fixed | codebase/frontend/photo-library.html:13 · [source](../../codebase/frontend/photo-library.html#L13) |
| Thumbnail size | Change thumbnail size in the photo grid. | fixed | codebase/frontend/photo-library.html::#thumbnail-size · [source](../../codebase/frontend/photo-library.html#L13) |
| Ascending. Switch to descending | Ascending. Switch to descending | name only (fallback) | codebase/frontend/photo-library.html::#sort-dir · [source](../../codebase/frontend/photo-library.html#L13) |
| Filter | Filter · Ctrl+F | fixed | codebase/frontend/photo-library.html::#filter-button · [source](../../codebase/frontend/photo-library.html#L13) |
| 100% | 100% detail is available in Single photo view · Z | fixed | codebase/frontend/photo-library.html::#zoom-button · [source](../../codebase/frontend/photo-library.html#L13) |
| HDR | Show HDR pictures on an HDR display; switch off for SDR previews · H | fixed | codebase/frontend/photo-library.html::#hdr-button · [source](../../codebase/frontend/photo-library.html#L13) |
| More | More | fixed; name only | codebase/frontend/photo-library.html::#more-button · [source](../../codebase/frontend/photo-library.html#L13) |
| Pop out Library | Open Library in a separate window | fixed | codebase/frontend/photo-library.html::#popout-library · [source](../../codebase/frontend/photo-library.html#L13) |
| Check for new photos | Check this folder and its sub-folders | fixed | codebase/frontend/photo-library.html::#check-photos · [source](../../codebase/frontend/photo-library.html#L13) |
| Delete all rejected… | Includes rejected photos hidden by filters. Smart Album rules still apply. | fixed | codebase/frontend/photo-library.html::#delete-rejected · [source](../../codebase/frontend/photo-library.html#L13) |
| Open image… | Open a single photo directly in Grade without adding its folder. | fixed | codebase/frontend/photo-library.html::#open-image · [source](../../codebase/frontend/photo-library.html#L13) |
| Filter by file name or tag | Filter visible photos by file name or tag. | fixed | codebase/frontend/photo-library.html::#filter-search · [source](../../codebase/frontend/photo-library.html#L14) |
| and upexactlyand below | Match photos at, above, or below the chosen star rating. | fixed | codebase/frontend/photo-library.html::#filter-rating-op · [source](../../codebase/frontend/photo-library.html#L14) |
| and up | and up | name only (selected option, when clipped) | codebase/frontend/photo-library.html:14 · [source](../../codebase/frontend/photo-library.html#L14) |
| exactly | exactly | name only (selected option, when clipped) | codebase/frontend/photo-library.html:14::2 · [source](../../codebase/frontend/photo-library.html#L14) |
| and below | and below | name only (selected option, when clipped) | codebase/frontend/photo-library.html:14::3 · [source](../../codebase/frontend/photo-library.html#L14) |
| + Filter | Filter by camera, lens, ISO, date and more | fixed | codebase/frontend/photo-library.html::#filter-add · [source](../../codebase/frontend/photo-library.html#L14) |
| Save as smart album… | Save current filters as a self-updating smart album. | fixed | codebase/frontend/photo-library.html::#filter-save-smart · [source](../../codebase/frontend/photo-library.html#L14) |
| Add a folder | Pin a folder to browse in place without moving or copying photos. | fixed | codebase/frontend/photo-library.html::#empty-add · [source](../../codebase/frontend/photo-library.html#L15) |
| Activity | Library Activity | fixed | codebase/frontend/photo-library.html::#index-status · [source](../../codebase/frontend/photo-library.html#L17) |
| Resize details panel | Resize details panel | name only (fallback) | codebase/frontend/photo-library.html::#library-right-splitter · [source](../../codebase/frontend/photo-library.html#L18) |
| Collapse details | Collapse details | name only (fallback) | codebase/frontend/photo-library.html::#collapse-right · [source](../../codebase/frontend/photo-library.html#L19) |
| note.title | &#96;Shown as ${assumed}. Choose its colour in Grade.&#96; | dynamic expression | codebase/frontend/photo-library.js:646 · [source](../../codebase/frontend/photo-library.js#L646) |
| name.title | photo.name | dynamic expression; name/status supplied at runtime | codebase/frontend/photo-library.js:698 · [source](../../codebase/frontend/photo-library.js#L698) |
| element.title | Online-only. Open this photo to download it. | fixed | codebase/frontend/photo-library.js:841 · [source](../../codebase/frontend/photo-library.js#L841) |
| element aria-label | Photo row loading | name only (fallback candidate) | codebase/frontend/photo-library.js:889 · [source](../../codebase/frontend/photo-library.js#L889) |
| element.title | name | dynamic expression | codebase/frontend/photo-library.js:991 · [source](../../codebase/frontend/photo-library.js#L991) |
| reviewMarks aria-label | Photo marks | name only (fallback candidate) | codebase/frontend/photo-library.js:1261 · [source](../../codebase/frontend/photo-library.js#L1261) |
| button.title | warning.reason | dynamic expression | codebase/frontend/photo-library.js:1270 · [source](../../codebase/frontend/photo-library.js#L1270) |
| next aria-label | Detail preview | name only (fallback candidate) | codebase/frontend/photo-library.js:1512 · [source](../../codebase/frontend/photo-library.js#L1512) |
| .title | place.kind === "smart" ? "Smart album · saved filter across the indexed library" : place.kind === "album" ? "Album. Photos stay where they are." : place.kind ? "Every connected photo that carries this tag" : path | dynamic expression | codebase/frontend/photo-library.js:1666 · [source](../../codebase/frontend/photo-library.js#L1666) |
| path — text used by dynamic tooltips | place.path &#124;&#124; "" | dynamic supporting definition | codebase/frontend/photo-library.js:1644 · [source](../../codebase/frontend/photo-library.js#L1644) |
| expand aria-label | &#96;Expand ${folder.name}&#96; | dynamic expression | codebase/frontend/photo-library.js:2020 · [source](../../codebase/frontend/photo-library.js#L2020) |
| name.title | folder.path | dynamic expression; name/status supplied at runtime | codebase/frontend/photo-library.js:2021 · [source](../../codebase/frontend/photo-library.js#L2021) |
| ) aria-label | &#96;${closed ? "Expand" : "Collapse"} ${side === "left" ? "folders" : "details"}&#96; | dynamic expression | codebase/frontend/photo-library.js:2264 · [source](../../codebase/frontend/photo-library.js#L2264) |
| closed — text used by dynamic tooltips | !(library.classList.contains("library-left-closed") && library.classList.contains("library-right-closed")) | dynamic supporting definition | codebase/frontend/photo-library.js:2745 · [source](../../codebase/frontend/photo-library.js#L2745) |
| library — text used by dynamic tooltips | $("library") | dynamic supporting definition | codebase/frontend/photo-library.js:7 · [source](../../codebase/frontend/photo-library.js#L7) |
| .title | &#96;Sorted by ${item.textContent.toLowerCase()}&#96; | dynamic expression | codebase/frontend/photo-library.js:2293 · [source](../../codebase/frontend/photo-library.js#L2293) |
| item — text used by dynamic tooltips | event.target.closest("[data-sort]") | dynamic supporting definition | codebase/frontend/photo-library.js:2311 · [source](../../codebase/frontend/photo-library.js#L2311) |
| event — text used by dynamic tooltips | JSON.parse(pending.join("")) | dynamic supporting definition | codebase/frontend/photo-library.js:1770 · [source](../../codebase/frontend/photo-library.js#L1770) |
| ) aria-label | label | dynamic expression; name/status supplied at runtime | codebase/frontend/photo-library.js:2296 · [source](../../codebase/frontend/photo-library.js#L2296) |
| label — text used by dynamic tooltips | state.descending ? "Descending. Switch to ascending" : "Ascending. Switch to descending" | dynamic supporting definition | codebase/frontend/photo-library.js:2295 · [source](../../codebase/frontend/photo-library.js#L2295) |
| state — text used by dynamic tooltips | { photos: [], allPhotos: [], reading: false, hdr: false, zoom: false, zoomX: .5, zoomY: .5, zoomScale: 1, native: null, nativeMeta: null, nativeLoading: false, fitMeta: null, displayEpoch: 0, scanError: "", sort: "time", descending: false, filters: {}, index: -1, path: "", view: "grid", review: false, beforeReview: "grid", pins: [], cells: new Map(), filmCells: new Map(), size: 190, selection: new Set(), anchor: -1, scan: null, single: null, active: true, timing: false, picker: null, hiddenFiles: 0, folderSelection: new Set(), folderAnchor: "", collection: null, smartFilters: null, allFacts: false, labelNames: {}, indexing: null } | dynamic supporting definition | codebase/frontend/photo-library.js:8 · [source](../../codebase/frontend/photo-library.js#L8) |
| .title | label | dynamic expression; name/status supplied at runtime | codebase/frontend/photo-library.js:2296::2 · [source](../../codebase/frontend/photo-library.js#L2296) |
| ) aria-label | Dock Library | name only (fallback candidate) | codebase/frontend/photo-library.js:2824 · [source](../../codebase/frontend/photo-library.js#L2824) |
| .title | Return Library to the main window | fixed | codebase/frontend/photo-library.js:2825 · [source](../../codebase/frontend/photo-library.js#L2825) |
| notice.title | job.stage | dynamic expression | codebase/frontend/photo-library.js:2855 · [source](../../codebase/frontend/photo-library.js#L2855) |
| job — text used by dynamic tooltips | jobs.filter(j=&gt;j.path===cell.dataset.path && j.kind!=="quick" && j.reason==="needs more memory").sort((a,b)=&gt;b.estimate-a.estimate)[0] | dynamic supporting definition | codebase/frontend/photo-library.js:2851 · [source](../../codebase/frontend/photo-library.js#L2851) |
| stage — text used by dynamic tooltips | $("single-stage") | dynamic supporting definition | codebase/frontend/photo-library.js:1534 · [source](../../codebase/frontend/photo-library.js#L1534) |
| notice aria-label | job.stage+" Open memory settings" | dynamic expression | codebase/frontend/photo-library.js:2856 · [source](../../codebase/frontend/photo-library.js#L2856) |

### library albums

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| name.title | &#96;Album · ${photos(album.count)}&#96; | dynamic expression | codebase/frontend/library-albums.js:15 · [source](../../codebase/frontend/library-albums.js#L15) |
| photos — text used by dynamic tooltips | count =&gt; &#96;${count.toLocaleString()} ${count === 1 ? "photo" : "photos"}&#96; | dynamic supporting definition | codebase/frontend/library-albums.js:9 · [source](../../codebase/frontend/library-albums.js#L9) |

### library compare

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Split divider | Drag or press Left or Right to reveal more of either photo. | fixed | codebase/frontend/library-compare.js::#compare-divider · [source](../../codebase/frontend/library-compare.js#L8) |
| Side by sideTop and bottomSplit | Arrange compared photos side by side, stacked, or split. | fixed | codebase/frontend/library-compare.js::#compare-layout · [source](../../codebase/frontend/library-compare.js#L13) |
| Side by side | Side by side | name only (selected option, when clipped) | codebase/frontend/library-compare.js:13 · [source](../../codebase/frontend/library-compare.js#L13) |
| Top and bottom | Top and bottom | name only (selected option, when clipped) | codebase/frontend/library-compare.js:13::2 · [source](../../codebase/frontend/library-compare.js#L13) |
| Split | Split | name only (selected option, when clipped) | codebase/frontend/library-compare.js:13::3 · [source](../../codebase/frontend/library-compare.js#L13) |
| Enabled | Show or hide file names, ratings, and flags in Compare view. | fixed | codebase/frontend/library-compare.js:13::4 · [source](../../codebase/frontend/library-compare.js#L13) |
| button.title | Compare two photos at the same zoom · C | fixed | codebase/frontend/library-compare.js:11 · [source](../../codebase/frontend/library-compare.js#L11) |
| panel aria-label | Compare options | name only (fallback candidate) | codebase/frontend/library-compare.js:12 · [source](../../codebase/frontend/library-compare.js#L12) |

### library culling

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| stars aria-label | &#96;${value.rating} stars&#96; | dynamic expression | codebase/frontend/library-culling.js:72 · [source](../../codebase/frontend/library-culling.js#L72) |
| copy.title | photo.copy_id ? &#96;Virtual copy: ${photo.copy_name}&#96; : &#96;Has ${photo.copy_count} virtual ${photo.copy_count === 1 ? "copy" : "copies"}&#96; | dynamic expression | codebase/frontend/library-culling.js:77 · [source](../../codebase/frontend/library-culling.js#L77) |
| copy aria-label | copy.title | dynamic expression | codebase/frontend/library-culling.js:78 · [source](../../codebase/frontend/library-culling.js#L78) |
| mark.title | Saved grade | fixed | codebase/frontend/library-culling.js:82 · [source](../../codebase/frontend/library-culling.js#L82) |
| mark aria-label | mark.title | dynamic expression | codebase/frontend/library-culling.js:83 · [source](../../codebase/frontend/library-culling.js#L83) |
| flag aria-label | value.pick === "pick" ? "Picked" : "Rejected" | dynamic expression | codebase/frontend/library-culling.js:87 · [source](../../codebase/frontend/library-culling.js#L87) |
| dot.title | named(value.label) | dynamic expression | codebase/frontend/library-culling.js:91 · [source](../../codebase/frontend/library-culling.js#L91) |
| named — text used by dynamic tooltips | label =&gt; { const name = options.labelName?.(label); return name ? &#96;${name} · ${label} label&#96; : &#96;${label} label&#96;; } | dynamic supporting definition | codebase/frontend/library-culling.js:47 · [source](../../codebase/frontend/library-culling.js#L47) |
| dot aria-label | named(value.label) | dynamic expression | codebase/frontend/library-culling.js:91::2 · [source](../../codebase/frontend/library-culling.js#L91) |
| element aria-label | label | dynamic expression; name/status supplied at runtime | codebase/frontend/library-culling.js:97 · [source](../../codebase/frontend/library-culling.js#L97) |
| element.title | label | dynamic expression; name/status supplied at runtime | codebase/frontend/library-culling.js:97::2 · [source](../../codebase/frontend/library-culling.js#L97) |
| rating aria-label | Star rating | name only (fallback candidate) | codebase/frontend/library-culling.js:107 · [source](../../codebase/frontend/library-culling.js#L107) |
| input aria-label | Add tag · T | name only (fallback candidate) | codebase/frontend/library-culling.js:138 · [source](../../codebase/frontend/library-culling.js#L138) |
| input.dataset.tooltip | Type a tag or use the arrow keys to choose one. Press Enter to add it to all selected photos. | fixed | codebase/frontend/library-culling.js:141 · [source](../../codebase/frontend/library-culling.js#L141) |

### library file commands

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| dialog aria-label | title | dynamic expression; name/status supplied at runtime | codebase/frontend/library-file-commands.js:71 · [source](../../codebase/frontend/library-file-commands.js#L71) |
| select aria-label | Destination folder | name only (fallback candidate) | codebase/frontend/library-file-commands.js:72 · [source](../../codebase/frontend/library-file-commands.js#L72) |
| dialog aria-label | Name clash | name only (fallback candidate) | codebase/frontend/library-file-commands.js:85 · [source](../../codebase/frontend/library-file-commands.js#L85) |

### library filters

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| b aria-label | label | dynamic expression; name/status supplied at runtime | codebase/frontend/library-filters.js:14 · [source](../../codebase/frontend/library-filters.js#L14) |
| label — text used by dynamic tooltips | make("label") | dynamic supporting definition | codebase/frontend/library-filters.js:67 · [source](../../codebase/frontend/library-filters.js#L67) |
| b.title | label | dynamic expression; name/status supplied at runtime | codebase/frontend/library-filters.js:14::2 · [source](../../codebase/frontend/library-filters.js#L14) |
| edit.title | query.describe(rule) | dynamic expression | codebase/frontend/library-filters.js:36 · [source](../../codebase/frontend/library-filters.js#L36) |
| rule — text used by dynamic tooltips | find("rating") | dynamic supporting definition | codebase/frontend/library-filters.js:17 · [source](../../codebase/frontend/library-filters.js#L17) |
| panel aria-label | &#96;Filter by ${field.label}&#96; | dynamic expression | codebase/frontend/library-filters.js:42 · [source](../../codebase/frontend/library-filters.js#L42) |
| input aria-label | field.label | dynamic expression; name/status supplied at runtime | codebase/frontend/library-filters.js:46 · [source](../../codebase/frontend/library-filters.js#L46) |
| box aria-label | item.label | dynamic expression; name/status supplied at runtime | codebase/frontend/library-filters.js:53 · [source](../../codebase/frontend/library-filters.js#L53) |
| input aria-label | &#96;${key === "from" ? "From" : "To"} ${field.label}&#96; | dynamic expression | codebase/frontend/library-filters.js:67::2 · [source](../../codebase/frontend/library-filters.js#L67) |

### library manage grades

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| options aria-label | Which grades to keep | name only (fallback candidate) | codebase/frontend/library-manage-grades.js:42 · [source](../../codebase/frontend/library-manage-grades.js#L42) |
| name.title | row.path | dynamic expression; name/status supplied at runtime | codebase/frontend/library-manage-grades.js:68 · [source](../../codebase/frontend/library-manage-grades.js#L68) |
| row — text used by dynamic tooltips | make("label", "library-manage-option") | dynamic supporting definition | codebase/frontend/library-manage-grades.js:49 · [source](../../codebase/frontend/library-manage-grades.js#L49) |
| button.title | Review the imported grade | fixed | codebase/frontend/library-manage-grades.js:121 · [source](../../codebase/frontend/library-manage-grades.js#L121) |

### library navigation

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| button aria-label | &#96;${body.hidden ? "Expand" : "Collapse"} ${section.querySelector(".library-section-title").textContent}&#96; | dynamic expression | codebase/frontend/library-navigation.js:31 · [source](../../codebase/frontend/library-navigation.js#L31) |
| handle.title | Drag to reorder pinned folder | fixed | codebase/frontend/library-navigation.js:46 · [source](../../codebase/frontend/library-navigation.js#L46) |
| handle aria-label | &#96;Reorder ${row.querySelector(".folder-name").textContent}&#96; | dynamic expression | codebase/frontend/library-navigation.js:46::2 · [source](../../codebase/frontend/library-navigation.js#L46) |

### library overlays

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Strength | Make the focus marks stronger and include more edges. | fixed | codebase/frontend/library-overlays.js:38 · [source](../../codebase/frontend/library-overlays.js#L38) |
| Sensitivity | Raise to mark less distinct edges in the source photo. | fixed | codebase/frontend/library-overlays.js:38::2 · [source](../../codebase/frontend/library-overlays.js#L38) |
| Strength | Make the clipping marks more visible without changing the photo. | fixed | codebase/frontend/library-overlays.js:39 · [source](../../codebase/frontend/library-overlays.js#L39) |
| Clipped highlights | Marks areas where at least one colour channel reached its limit: the camera's recorded white level for RAW, or the file's maximum value for JPEG, PNG and TIFF. Detail in that channel is lost. | fixed | codebase/frontend/library-overlays.js:39::2 · [source](../../codebase/frontend/library-overlays.js#L39) |
| Near-black shadows | Marks areas that are close to black in every colour channel. Detail there may still be recoverable. | fixed | codebase/frontend/library-overlays.js:39::3 · [source](../../codebase/frontend/library-overlays.js#L39) |
| button.title | kind === "exposure" ? "Show clipped highlights and near-black shadows from the source photo · E" : &#96;Highlight sharp edges in the source photo to check focus · ${key}&#96; | dynamic expression | codebase/frontend/library-overlays.js:30 · [source](../../codebase/frontend/library-overlays.js#L30) |
| panel aria-label | &#96;${title} options&#96; | dynamic expression | codebase/frontend/library-overlays.js:31 · [source](../../codebase/frontend/library-overlays.js#L31) |
| item.badge.title | m.unavailable | dynamic expression | codebase/frontend/library-overlays.js:108 · [source](../../codebase/frontend/library-overlays.js#L108) |
| item.badge.title | e.message | dynamic expression | codebase/frontend/library-overlays.js:127 · [source](../../codebase/frontend/library-overlays.js#L127) |
| item.badge.title | m.camera_frame_error&#124;&#124;'The camera preview could not be lined up with the sensor data. Develop the photo to see this overlay.' | dynamic expression | codebase/frontend/library-overlays.js:133 · [source](../../codebase/frontend/library-overlays.js#L133) |

### library picture errors

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| dialog aria-label | Library preview error | name only (fallback candidate) | codebase/frontend/library-picture-errors.js:38 · [source](../../codebase/frontend/library-picture-errors.js#L38) |
| cell.element.title | record.reason | dynamic expression | codebase/frontend/library-picture-errors.js:83 · [source](../../codebase/frontend/library-picture-errors.js#L83) |
| tag.title | record.reason | dynamic expression | codebase/frontend/library-picture-errors.js:94 · [source](../../codebase/frontend/library-picture-errors.js#L94) |
| tag aria-label | &#96;${cell.photo.name}: ${record.reason} Review error&#96; | dynamic expression | codebase/frontend/library-picture-errors.js:95 · [source](../../codebase/frontend/library-picture-errors.js#L95) |

### library smart albums

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| s aria-label | label | dynamic expression; name/status supplied at runtime | codebase/frontend/library-smart-albums.js:18 · [source](../../codebase/frontend/library-smart-albums.js#L18) |
| label — text used by dynamic tooltips | make("label","library-filter-value") | dynamic supporting definition | codebase/frontend/library-smart-albums.js:134 · [source](../../codebase/frontend/library-smart-albums.js#L134) |
| name.title | Smart album · saved filter | fixed | codebase/frontend/library-smart-albums.js:28 · [source](../../codebase/frontend/library-smart-albums.js#L28) |
| dialog aria-label | item?"Edit smart album":"New smart album" | dynamic expression | codebase/frontend/library-smart-albums.js:101 · [source](../../codebase/frontend/library-smart-albums.js#L101) |
| name aria-label | Smart album name | name only (fallback candidate) | codebase/frontend/library-smart-albums.js:102 · [source](../../codebase/frontend/library-smart-albums.js#L102) |
| input aria-label | key==="from"?"From":"To" | dynamic expression | codebase/frontend/library-smart-albums.js:136 · [source](../../codebase/frontend/library-smart-albums.js#L136) |
| input aria-label | Rule value | name only (fallback candidate) | codebase/frontend/library-smart-albums.js:140 · [source](../../codebase/frontend/library-smart-albums.js#L140) |
| not aria-label | is not | name only (fallback candidate) | codebase/frontend/library-smart-albums.js:156 · [source](../../codebase/frontend/library-smart-albums.js#L156) |
| remove aria-label | Remove rule | name only (fallback candidate) | codebase/frontend/library-smart-albums.js:157 · [source](../../codebase/frontend/library-smart-albums.js#L157) |

### library tags

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| search aria-label | Find a tag | name only (fallback candidate) | codebase/frontend/library-tags.js:94 · [source](../../codebase/frontend/library-tags.js#L94) |
| list aria-label | Tags | name only (fallback candidate) | codebase/frontend/library-tags.js:101 · [source](../../codebase/frontend/library-tags.js#L101) |
| input aria-label | &#96;Meaning of the ${label} label&#96; | dynamic expression | codebase/frontend/library-tags.js:107 · [source](../../codebase/frontend/library-tags.js#L107) |

## Grade → Global

### grade

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Solo | Opening a module closes the others. Closed modules keep their adjustments. | fixed | codebase/frontend/index.html::#grade-solo · [source](../../codebase/frontend/index.html#L624) |
| Global | Edit adjustments that apply across the entire photo. | fixed | codebase/frontend/index.html::#grade-mode-global · [source](../../codebase/frontend/index.html#L627) |
| Local | Edit masked areas. Masks are shared, HDR and SDR grades stay separate. | fixed | codebase/frontend/index.html::#grade-mode-local · [source](../../codebase/frontend/index.html#L628) |
| Retouch | Remove spots and blemishes before grading. Shared by HDR and SDR. | fixed | codebase/frontend/index.html::#grade-mode-retouch · [source](../../codebase/frontend/index.html#L629) |
| Raw development | RAW sensor cleanup and lens correction. Apply with Re-develop source. | fixed | codebase/frontend/index.html::#raw-settings-toggle · [source](../../codebase/frontend/index.html#L633) |
| Remove hot pixels | Fixes single stuck bright pixels from the sensor. It can occasionally remove a real tiny light, such as a star or a glint, so turn it off for night skies. | fixed | codebase/frontend/index.html:639 · [source](../../codebase/frontend/index.html#L639) |
| Even out harsh specks | Pulls unusual sensor readings toward the local noise range before development. Small stars and thin lettering may soften; colourful blobs can remain. | fixed | codebase/frontend/index.html:640 · [source](../../codebase/frontend/index.html#L640) |
| Speck threshold | Lower values clean specks more strongly. Re-develop source to apply. | fixed | codebase/frontend/index.html::for=raw-speck-threshold · [source](../../codebase/frontend/index.html#L642) |
| Lens correction | Auto applies only one exact profile match. Off and Manual are always available. | fixed | codebase/frontend/index.html::#lens-settings-note · [source](../../codebase/frontend/index.html#L646) |
| Off Auto · editable Manual profile | Auto applies an exact lens profile match. Choose Manual to pick one. | fixed | codebase/frontend/index.html::#lens-mode · [source](../../codebase/frontend/index.html#L647) |
| Off | Off | name only (selected option, when clipped) | codebase/frontend/index.html:648 · [source](../../codebase/frontend/index.html#L648) |
| Auto · editable | Auto · editable | name only (selected option, when clipped) | codebase/frontend/index.html:649 · [source](../../codebase/frontend/index.html#L649) |
| Manual profile | Manual profile | name only (selected option, when clipped) | codebase/frontend/index.html:650 · [source](../../codebase/frontend/index.html#L650) |
| lens-profile-search | Filter the lens database by camera or lens model name. | fixed | codebase/frontend/index.html::#lens-profile-search · [source](../../codebase/frontend/index.html#L654) |
| Search profiles… | Choose a Lensfun profile for distortion, fringe, and vignette repair. | fixed | codebase/frontend/index.html::#lens-profile · [source](../../codebase/frontend/index.html#L655) |
| Search profiles… | Search profiles… | name only (selected option, when clipped) | codebase/frontend/index.html:655 · [source](../../codebase/frontend/index.html#L655) |
| Distortion | Straighten barrel or pincushion distortion using the lens profile. | fixed | codebase/frontend/index.html:658 · [source](../../codebase/frontend/index.html#L658) |
| Lateral chromatic aberration | Reduce color fringes along edges using the lens profile. | fixed | codebase/frontend/index.html:659 · [source](../../codebase/frontend/index.html#L659) |
| Vignetting | Lift darkened lens corners using the lens profile. | fixed | codebase/frontend/index.html:660 · [source](../../codebase/frontend/index.html#L660) |
| lens-focal | Override focal length in mm when lens metadata is missing. | fixed | codebase/frontend/index.html::#lens-focal · [source](../../codebase/frontend/index.html#L663) |
| lens-aperture | Override f-stop when lens metadata is missing. | fixed | codebase/frontend/index.html::#lens-aperture · [source](../../codebase/frontend/index.html#L664) |
| lens-distance | Override focus distance in meters to refine lens correction. | fixed | codebase/frontend/index.html::#lens-distance · [source](../../codebase/frontend/index.html#L666) |
| Re-develop source | Re-develop the RAW with these cleanup and lens changes. | fixed | codebase/frontend/index.html::#apply-raw-settings · [source](../../codebase/frontend/index.html#L667) |
| HDR grade Edit the HDR version, shown on HDR screens. | Edit the HDR version, shown on HDR screens. | fixed | codebase/frontend/index.html::#view-hdr · [source](../../codebase/frontend/index.html#L978) |
| Edit the HDR version, shown on HDR screens. | Edit the HDR version, shown on HDR screens. | fixed | codebase/frontend/index.html::#hdr-controls-tooltip · [source](../../codebase/frontend/index.html#L980) |
| SDR grade Edit the SDR version, shown on screens without HDR. | Edit the SDR version, shown on screens without HDR. | fixed | codebase/frontend/index.html::#view-sdr · [source](../../codebase/frontend/index.html#L982) |
| Edit the SDR version, shown on screens without HDR. | Edit the SDR version, shown on screens without HDR. | fixed | codebase/frontend/index.html::#sdr-controls-tooltip · [source](../../codebase/frontend/index.html#L984) |
| Match HDR | Match HDR across the photo and masks. This can replace manual SDR edits. | fixed | codebase/frontend/index.html::#sdr-match-entire · [source](../../codebase/frontend/index.html#L989) |

### grade / raw-highlights

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Highlight Reconstruction | Repairs clipped RAW color channels before AHD demosaic. Changing this module re-develops the source. | fixed | codebase/frontend/index.html:673 · [source](../../codebase/frontend/index.html#L673) |
| Reset | Reset Highlight Reconstruction to defaults and re-develop the RAW. | fixed | codebase/frontend/index.html::#raw-highlight-reset · [source](../../codebase/frontend/index.html#L674) |
| Toggle RAW highlight reconstruction | Bypass RAW highlight recovery while keeping its settings. | fixed | codebase/frontend/index.html::#raw-highlight-bypass · [source](../../codebase/frontend/index.html#L675) |
| Opposed color Edge colour (prototype) | Choose how clipped RAW channels are repaired. Re-develops the RAW. | fixed | codebase/frontend/index.html::#raw-highlight-method · [source](../../codebase/frontend/index.html#L680) |
| Opposed color | Opposed color | name only (selected option, when clipped) | codebase/frontend/index.html:681 · [source](../../codebase/frontend/index.html#L681) |
| Edge colour (prototype) | Edge colour (prototype) | name only (selected option, when clipped) | codebase/frontend/index.html:682 · [source](../../codebase/frontend/index.html#L682) |
| Clipping threshold | Lower to treat more bright pixels as clipped. Re-develops the RAW. | fixed | codebase/frontend/index.html::for=raw-highlight-threshold · [source](../../codebase/frontend/index.html#L687) |
| Small | A narrow blend just past the clip line. | fixed | codebase/frontend/index.html:695 · [source](../../codebase/frontend/index.html#L695) |
| Medium | The starting point: a moderate blend past the clip line. | fixed | codebase/frontend/index.html:696 · [source](../../codebase/frontend/index.html#L696) |
| Large | A wide blend that melts large clipped lights into their glow. | fixed | codebase/frontend/index.html:697 · [source](../../codebase/frontend/index.html#L697) |
| Expand % | How far the blend reaches past the clip line, as % of the picture's long edge. Each change re-develops the RAW; type a value and press Enter. | fixed | codebase/frontend/index.html:699 · [source](../../codebase/frontend/index.html#L699) |
| raw-edge-colour-expand | Blend reach past clipped lights (% of long edge). Enter re-develops. | fixed | codebase/frontend/index.html::#raw-edge-colour-expand · [source](../../codebase/frontend/index.html#L699) |

### grade / denoise

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Denoise | One Denoise for the photo: the HDR and SDR renditions always use the same settings. | fixed | codebase/frontend/index.html:706 · [source](../../codebase/frontend/index.html#L706) |
| Toggle Denoise preview | Turn Denoise on or off for both HDR and SDR without losing settings. | fixed | codebase/frontend/index.html::#denoise-bypass · [source](../../codebase/frontend/index.html#L708) |
| Show noise | View removed noise on gray. Visible edges or lettering mean lost detail. | fixed | codebase/frontend/index.html::#denoise-show-noise · [source](../../codebase/frontend/index.html#L712) |
| Clean Grain Deep Clean · Experimental | Clean Grain evens out grain. Deep Clean works on supported Bayer RAWs. | fixed | codebase/frontend/index.html::#denoise-method · [source](../../codebase/frontend/index.html#L716) |
| Clean Grain | Clean Grain | name only (selected option, when clipped) | codebase/frontend/index.html:718 · [source](../../codebase/frontend/index.html#L718) |
| Deep Clean · Experimental | Deep Clean · Experimental | name only (selected option, when clipped) | codebase/frontend/index.html:719 · [source](../../codebase/frontend/index.html#L719) |
| Luminance | Brightness cleanup. 0% keeps original detail, over 100% smooths more. | fixed | codebase/frontend/index.html::for=denoise-high-iso-luminance · [source](../../codebase/frontend/index.html#L725) |
| Color | Color cleanup. 0% keeps original color, over 100% cleans color more. | fixed | codebase/frontend/index.html::for=denoise-high-iso-color · [source](../../codebase/frontend/index.html#L726) |
| Grain | Keeps more fine, neutral grain at higher settings. | fixed | codebase/frontend/index.html::for=denoise-high-iso-grain · [source](../../codebase/frontend/index.html#L727) |
| Shadow Color | Raise to keep more color in deep shadows. 0% cleans shadows most. | fixed | codebase/frontend/index.html::for=denoise-high-iso-shadow-color · [source](../../codebase/frontend/index.html#L728) |
| Stronger light-halo cleanup | Cleans noise next to bright lights more strongly. Can soften fine detail a little. | fixed | codebase/frontend/index.html:729 · [source](../../codebase/frontend/index.html#L729) |
| Amount | Overall noise removal. Scales Luminance and Color Noise together. | fixed | codebase/frontend/index.html::for=denoise-amount · [source](../../codebase/frontend/index.html#L740) |
| Luminance | Brightness noise removal, scaled by Amount. | fixed | codebase/frontend/index.html::for=denoise-luminance · [source](../../codebase/frontend/index.html#L741) |
| Color Noise | Color noise removal, scaled by Amount. Raise first for blotches. | fixed | codebase/frontend/index.html::for=denoise-color · [source](../../codebase/frontend/index.html#L742) |
| Detail Recovery | Restore fine texture like hair or fabric softened by Denoise. | fixed | codebase/frontend/index.html::for=denoise-detail · [source](../../codebase/frontend/index.html#L743) |
| Grain Evenness | Even out remaining brightness grain. 0% leaves its pattern unchanged. | fixed | codebase/frontend/index.html::for=denoise-evenness · [source](../../codebase/frontend/index.html#L745) |
| Color Splotches | Reduce broad color blotches while keeping brightness. 0% turns off. | fixed | codebase/frontend/index.html::for=denoise-splotches · [source](../../codebase/frontend/index.html#L748) |
| Stronger mottle removal | Remove large, soft colour blotches in shadows without adding colour. The first preview takes about 1.3 seconds longer on a MacBook Neo. | fixed | codebase/frontend/index.html:749 · [source](../../codebase/frontend/index.html#L749) |
| Splotch Size | Small samples colour about 12 pixels away. Large also samples about 28 pixels away to reach beyond wider blotches. | fixed | codebase/frontend/index.html::for=denoise-splotch-size · [source](../../codebase/frontend/index.html#L750) |
| SmallLarge | Reach for color blotch cleanup. Large looks wider for broader patches. | fixed | codebase/frontend/index.html::#denoise-splotch-size · [source](../../codebase/frontend/index.html#L751) |
| Small | Small | name only (selected option, when clipped) | codebase/frontend/index.html:751 · [source](../../codebase/frontend/index.html#L751) |
| Large | Large | name only (selected option, when clipped) | codebase/frontend/index.html:751::2 · [source](../../codebase/frontend/index.html#L751) |
| Protect color edges | Leave splotch cleanup off sharp colour boundaries that run in a line, so skin, clothing and sky edges keep their colour. Turn off if it leaves splotches near edges. | fixed | codebase/frontend/index.html:753 · [source](../../codebase/frontend/index.html#L753) |
| Clean edge fringes | Reduce narrow colour fringes along bright edges. | fixed | codebase/frontend/index.html:755 · [source](../../codebase/frontend/index.html#L755) |
| Stronger fringe repair | Use a stronger repair for colour fringes along bright edges. | fixed | codebase/frontend/index.html:756 · [source](../../codebase/frontend/index.html#L756) |
| Advanced | Show per-size noise controls from fine speckle to coarse blotches. | fixed | codebase/frontend/index.html::#denoise-advanced-toggle · [source](../../codebase/frontend/index.html#L757) |
| Noise size | How strongly each size of noise is removed. 50% is the measured amount; 0% leaves that size alone. Luminance and Color Noise still decide brightness versus colour. | fixed | codebase/frontend/index.html:762 · [source](../../codebase/frontend/index.html#L762) |
| Finest · 1–2 px | Reduce tiny specks. Set to 0% to leave this size alone. | fixed | codebase/frontend/index.html::for=denoise-finest · [source](../../codebase/frontend/index.html#L763) |
| Fine · 2–4 px | Reduce fine grain. Set to 0% to leave this size alone. | fixed | codebase/frontend/index.html::for=denoise-fine · [source](../../codebase/frontend/index.html#L764) |
| Medium · ~8 px | Reduce medium blotches. Set to 0% to leave this size alone. | fixed | codebase/frontend/index.html::for=denoise-medium · [source](../../codebase/frontend/index.html#L765) |
| Coarse · 16–32 px | Reduce large cloudy patches. Set to 0% to leave this size alone. | fixed | codebase/frontend/index.html::for=denoise-coarse · [source](../../codebase/frontend/index.html#L766) |
| Recalculate Denoise | Re-measure noise in the current view and refresh Denoise. | fixed | codebase/frontend/index.html::#denoise-recalculate · [source](../../codebase/frontend/index.html#L770) |

### grade / geometry

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Crop | Crop · Drag the frame to choose which part of the photo to keep. | fixed | codebase/frontend/index.html::#crop-tool-toggle · [source](../../codebase/frontend/index.html#L921) |
| Rotate | Rotate · Turn or flip the photo. | fixed | codebase/frontend/index.html::#rotate-tool-toggle · [source](../../codebase/frontend/index.html#L922) |
| FreeOriginal1:13:22:34:33:45:44:516:99:162:1Custom | Lock crop handles to a preset aspect ratio or drag freely. | fixed | codebase/frontend/index.html::#crop-ratio · [source](../../codebase/frontend/index.html#L926) |
| Free | Free | name only (selected option, when clipped) | codebase/frontend/index.html:927 · [source](../../codebase/frontend/index.html#L927) |
| Original | Original | name only (selected option, when clipped) | codebase/frontend/index.html:927::2 · [source](../../codebase/frontend/index.html#L927) |
| 1:1 | 1:1 | name only (selected option, when clipped) | codebase/frontend/index.html:927::3 · [source](../../codebase/frontend/index.html#L927) |
| 3:2 | 3:2 | name only (selected option, when clipped) | codebase/frontend/index.html:927::4 · [source](../../codebase/frontend/index.html#L927) |
| 2:3 | 2:3 | name only (selected option, when clipped) | codebase/frontend/index.html:927::5 · [source](../../codebase/frontend/index.html#L927) |
| 4:3 | 4:3 | name only (selected option, when clipped) | codebase/frontend/index.html:927::6 · [source](../../codebase/frontend/index.html#L927) |
| 3:4 | 3:4 | name only (selected option, when clipped) | codebase/frontend/index.html:927::7 · [source](../../codebase/frontend/index.html#L927) |
| 5:4 | 5:4 | name only (selected option, when clipped) | codebase/frontend/index.html:927::8 · [source](../../codebase/frontend/index.html#L927) |
| 4:5 | 4:5 | name only (selected option, when clipped) | codebase/frontend/index.html:927::9 · [source](../../codebase/frontend/index.html#L927) |
| 16:9 | 16:9 | name only (selected option, when clipped) | codebase/frontend/index.html:927::10 · [source](../../codebase/frontend/index.html#L927) |
| 9:16 | 9:16 | name only (selected option, when clipped) | codebase/frontend/index.html:927::11 · [source](../../codebase/frontend/index.html#L927) |
| 2:1 | 2:1 | name only (selected option, when clipped) | codebase/frontend/index.html:927::12 · [source](../../codebase/frontend/index.html#L927) |
| Custom | Custom | name only (selected option, when clipped) | codebase/frontend/index.html:927::13 · [source](../../codebase/frontend/index.html#L927) |
| crop-custom-ratio-width | Horizontal part of the custom crop aspect ratio. | fixed | codebase/frontend/index.html::#crop-custom-ratio-width · [source](../../codebase/frontend/index.html#L931) |
| Swap | Swap width and height of the custom aspect ratio. | fixed | codebase/frontend/index.html::#swap-custom-ratio · [source](../../codebase/frontend/index.html#L932) |
| crop-custom-ratio-height | Vertical part of the custom crop aspect ratio. | fixed | codebase/frontend/index.html::#crop-custom-ratio-height · [source](../../codebase/frontend/index.html#L933) |
| NoneRule of ThirdsGolden RatioGridX PatternDiagonal Method | Composition overlay while cropping. Press O to cycle, never exported. | fixed | codebase/frontend/index.html::#crop-guide · [source](../../codebase/frontend/index.html#L936) |
| None | None | name only (selected option, when clipped) | codebase/frontend/index.html:936 · [source](../../codebase/frontend/index.html#L936) |
| Rule of Thirds | Rule of Thirds | name only (selected option, when clipped) | codebase/frontend/index.html:936::2 · [source](../../codebase/frontend/index.html#L936) |
| Golden Ratio | Golden Ratio | name only (selected option, when clipped) | codebase/frontend/index.html:936::3 · [source](../../codebase/frontend/index.html#L936) |
| Grid | Grid | name only (selected option, when clipped) | codebase/frontend/index.html:936::4 · [source](../../codebase/frontend/index.html#L936) |
| X Pattern | X Pattern | name only (selected option, when clipped) | codebase/frontend/index.html:936::5 · [source](../../codebase/frontend/index.html#L936) |
| Diagonal Method | Diagonal Method | name only (selected option, when clipped) | codebase/frontend/index.html:936::6 · [source](../../codebase/frontend/index.html#L936) |
| Grid density | Number of grid divisions in the crop overlay. Preview only. | fixed | codebase/frontend/index.html::for=crop-grid-density · [source](../../codebase/frontend/index.html#L938) |
| Cancel | Discard this crop draft and restore the previous frame. | fixed | codebase/frontend/index.html::#crop-cancel · [source](../../codebase/frontend/index.html#L940) |
| Reset frame | Expand the crop box back to the full uncropped frame. | fixed | codebase/frontend/index.html::#crop-reset-frame · [source](../../codebase/frontend/index.html#L940) |
| Apply crop | Commit the crop frame to both HDR and SDR renditions. | fixed | codebase/frontend/index.html::#crop-done · [source](../../codebase/frontend/index.html#L940) |
| Rotate left 90&deg; | Turn the photo 90° counterclockwise. Resets any active crop. | fixed | codebase/frontend/index.html::#rotate-left · [source](../../codebase/frontend/index.html#L944) |
| Rotate right 90&deg; | Turn the photo 90° clockwise. Resets any active crop. | fixed | codebase/frontend/index.html::#rotate-right · [source](../../codebase/frontend/index.html#L945) |
| Flip H | Mirror the photo left to right. | fixed | codebase/frontend/index.html::#flip-horizontal · [source](../../codebase/frontend/index.html#L946) |
| Flip V | Mirror the photo top to bottom. | fixed | codebase/frontend/index.html::#flip-vertical · [source](../../codebase/frontend/index.html#L947) |
| Straighten | Level a tilted horizon up to ±45° against the alignment grid. | fixed | codebase/frontend/index.html::for=crop-straighten · [source](../../codebase/frontend/index.html#L949) |
| Cancel | Discard rotation draft and restore previous orientation. | fixed | codebase/frontend/index.html::#rotate-cancel · [source](../../codebase/frontend/index.html#L951) |
| Apply rotation | Commit rotation, flips, and straighten to both renditions. | fixed | codebase/frontend/index.html::#rotate-apply · [source](../../codebase/frontend/index.html#L951) |

### grade / perspective

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| ↕Vertical Guides | Place two guides along leaning verticals, then press Apply Guides. | fixed | codebase/frontend/index.html::#perspective-vertical-tool · [source](../../codebase/frontend/index.html#L963) |
| ↔Horizontal Guides | Place two guides along tilted horizontals, then press Apply Guides. | fixed | codebase/frontend/index.html::#perspective-horizontal-tool · [source](../../codebase/frontend/index.html#L964) |
| Apply Guides | Solve and preview perspective from your placed guide lines. | fixed | codebase/frontend/index.html::#perspective-guide-apply · [source](../../codebase/frontend/index.html#L966) |
| Horizontal | Tilt perspective left or right to level converging horizontal lines. | fixed | codebase/frontend/index.html::for=perspective-horizontal · [source](../../codebase/frontend/index.html#L967) |
| Vertical | Tilt perspective up or down to straighten leaning verticals. | fixed | codebase/frontend/index.html::for=perspective-vertical · [source](../../codebase/frontend/index.html#L968) |
| Rotate | Fine roll inside Perspective, separate from Crop & Rotate. | fixed | codebase/frontend/index.html::for=perspective-rotate · [source](../../codebase/frontend/index.html#L969) |
| Cancel | Discard unapplied perspective edits and restore last committed view. | fixed | codebase/frontend/index.html::#perspective-cancel · [source](../../codebase/frontend/index.html#L972) |
| Apply perspective | Commit perspective correction, solving any pending guides first. | fixed | codebase/frontend/index.html::#perspective-apply · [source](../../codebase/frontend/index.html#L972) |

### grade / hdr / hdr-highlights

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| ◉ | Toggle Highlight Compression preview | name only (fallback) | codebase/frontend/index.html:997 · [source](../../codebase/frontend/index.html#L997) |
| Peak | Sets the final peak after grading and finishing. At least 225 nit keeps HDR headroom above project and gain-map reference white. | fixed | codebase/frontend/index.html::for=hdr-compression-target · [source](../../codebase/frontend/index.html#L1003) |
| Use this display | Set Peak to the brightness reported by this display. | fixed | codebase/frontend/index.html::#hdr-compression-use-display · [source](../../codebase/frontend/index.html#L1009) |
| Mode | Peak Fit anchors the measured final-grade peak at the output target. | fixed | codebase/frontend/index.html::#highlight-compression-summary · [source](../../codebase/frontend/index.html#L1014) |
| Peak Fit Fixed capSoft Ceiling Clip | Fit peak to target, roll smoothly with Fixed cap or Soft Ceiling, or Clip. | fixed | codebase/frontend/index.html::#hdr-compression-mode · [source](../../codebase/frontend/index.html#L1016) |
| Peak Fit | Peak Fit | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1017 · [source](../../codebase/frontend/index.html#L1017) |
| Fixed cap | Fixed cap | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1018 · [source](../../codebase/frontend/index.html#L1018) |
| Soft Ceiling | Soft Ceiling | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1018::2 · [source](../../codebase/frontend/index.html#L1018) |
| Clip | Clip | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1019 · [source](../../codebase/frontend/index.html#L1019) |
| Start | Brightness where compression begins. Darker tones stay untouched. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-compression-start · [source](../../codebase/frontend/index.html#L1023) |
| Softness | How gradually Soft Ceiling bends highlights. 0% leaves them unchanged. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-compression-softness · [source](../../codebase/frontend/index.html#L1027) |
| Highlight Color | Smooth color rolloff gently compresses each Rec.2020 channel toward white. Preserve color keeps channel ratios intact. Neutralize peak groups channels so the brightest highlights converge to neutral white. Attenuate (prototype) fades bright colours gradually toward white, AgX-style. | fixed | codebase/frontend/index.html::for=hdr-compression-color · [source](../../codebase/frontend/index.html#L1032) |
| Smooth color rolloff Preserve color Neutralize peak Attenuate (AgX-style, prototype) | How compressed highlight colors shift toward white or hold their hue. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::#hdr-compression-color · [source](../../codebase/frontend/index.html#L1034) |
| Smooth color rolloff | Smooth color rolloff | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1035 · [source](../../codebase/frontend/index.html#L1035) |
| Preserve color | Preserve color | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1036 · [source](../../codebase/frontend/index.html#L1036) |
| Neutralize peak | Neutralize peak | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1037 · [source](../../codebase/frontend/index.html#L1037) |
| Attenuate (AgX-style, prototype) | Attenuate (AgX-style, prototype) | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1038 · [source](../../codebase/frontend/index.html#L1038) |
| Attenuation | How strongly compressed highlights fade to white. 0% is smooth rolloff. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-compression-attenuation · [source](../../codebase/frontend/index.html#L1042) |
| Highlight Detail | Contrast kept near the peak. Lower values flatten bright highlights. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-compression-detail · [source](../../codebase/frontend/index.html#L1046) |
| Measured maximum Ignore isolated pixels Manual | Choose maximum peak, ignore isolated bright specks, or enter a peak. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::#hdr-compression-measurement · [source](../../codebase/frontend/index.html#L1056) |
| Measured maximum | Measured maximum | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1057 · [source](../../codebase/frontend/index.html#L1057) |
| Ignore isolated pixels | Ignore isolated pixels | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1058 · [source](../../codebase/frontend/index.html#L1058) |
| Manual | Manual | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1059 · [source](../../codebase/frontend/index.html#L1059) |
| Manual Source Peak | Set the pre-compression peak manually instead of measuring the photo. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-compression-manual-peak · [source](../../codebase/frontend/index.html#L1063) |
| Compression Bias | Shift compression earlier or later in the shoulder without moving ends. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-compression-bias · [source](../../codebase/frontend/index.html#L1067) |

### grade / hdr / hdr-tone

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| ◉ | Toggle Tone preview | name only (fallback) | codebase/frontend/index.html:1077 · [source](../../codebase/frontend/index.html#L1077) |
| Exposure | Adjust overall light entering the grade, in stops. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-exposure · [source](../../codebase/frontend/index.html#L1082) |
| Contrast | Expand or soften tonal separation around the Pivot brightness. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-contrast · [source](../../codebase/frontend/index.html#L1087) |
| Pivot | Set the brightness that stays fixed as you change contrast. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-pivot · [source](../../codebase/frontend/index.html#L1091) |
| Blacks | Deepen the darkest shadows or lift black. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-blacks · [source](../../codebase/frontend/index.html#L1096) |
| Shadows | Adjust dark detail while keeping black at zero. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-shadows · [source](../../codebase/frontend/index.html#L1101) |
| Shadows range | Adjust the center and width of the shadows range. | fixed; duplicated HDR/SDR | codebase/frontend/index.html:1101 · [source](../../codebase/frontend/index.html#L1101) |
| Center | Set the center in stops from middle gray. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-shadows-center · [source](../../codebase/frontend/index.html#L1105) |
| Width | Widen or narrow the range in stops. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-shadows-width · [source](../../codebase/frontend/index.html#L1106) |
| Midtones | Brighten or darken middle tones in the selected range. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-midtones · [source](../../codebase/frontend/index.html#L1111) |
| Midtones range | Adjust the center and width of the midtones range. | fixed; duplicated HDR/SDR | codebase/frontend/index.html:1111 · [source](../../codebase/frontend/index.html#L1111) |
| Center | Set the center in stops from middle gray. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-midtones-center · [source](../../codebase/frontend/index.html#L1115) |
| Width | Widen or narrow the range in stops. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-midtones-width · [source](../../codebase/frontend/index.html#L1116) |
| Highlights | Adjust bright detail like clouds and sunlit skin. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-highlights · [source](../../codebase/frontend/index.html#L1121) |
| Highlights range | Adjust the center and width of the highlights range. | fixed; duplicated HDR/SDR | codebase/frontend/index.html:1121 · [source](../../codebase/frontend/index.html#L1121) |
| Center | Set the center in stops from middle gray. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-highlights-center · [source](../../codebase/frontend/index.html#L1125) |
| Width | Widen or narrow the range in stops. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-highlights-width · [source](../../codebase/frontend/index.html#L1126) |
| Whites | Brighten or dim white surfaces and reflections. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-whites · [source](../../codebase/frontend/index.html#L1130) |

### grade / hdr / hdr-equalizer

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Exposure Bands Default | Adjust exposure by scene brightness. 0 EV is the app's 100-nit diffuse-white reference; the dashed edge marks the 10,000-nit PQ limit. | fixed | codebase/frontend/index.html:1138 · [source](../../codebase/frontend/index.html#L1138) |
| ◉ | Toggle Exposure Bands preview | name only (fallback) | codebase/frontend/index.html:1139 · [source](../../codebase/frontend/index.html#L1139) |
| Add Band | Add a brightness band. You can also click directly on the curve. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::#tone-equalizer-add · [source](../../codebase/frontend/index.html#L1145) |
| Remove Band | Remove the selected interior band. Endpoints stay fixed. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::#tone-equalizer-remove · [source](../../codebase/frontend/index.html#L1146) |
| Decrease proportional influence radius | Narrow how far moving a band pulls neighboring points. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::#tone-equalizer-radius-down · [source](../../codebase/frontend/index.html#L1148) |
| Increase proportional influence radius | Widen how far moving a band pulls neighboring points. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::#tone-equalizer-radius-up · [source](../../codebase/frontend/index.html#L1149) |
| Selected band 0 EV · 100 nit | Adjust selected band in EV. Neighboring points limit safe travel. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=tone-equalizer-band-value · [source](../../codebase/frontend/index.html#L1153) |
| Curve smoothing | Round transitions between bands. 0 uses straight segments. | fixed | codebase/frontend/index.html::for=tone-equalizer-smoothing · [source](../../codebase/frontend/index.html#L1159) |

### grade / hdr / hdr-color

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| ◉ | Toggle Color preview | name only (fallback) | codebase/frontend/index.html:1168 · [source](../../codebase/frontend/index.html#L1168) |
| Temperature | Warm or cool overall color balance in Kelvin. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-wb · [source](../../codebase/frontend/index.html#L1173) |
| Magenta / Green Tint | Move left toward magenta or right toward green. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-tint · [source](../../codebase/frontend/index.html#L1177) |
| Saturation | Raise or lower color strength evenly across the whole photo. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-saturation · [source](../../codebase/frontend/index.html#L1182) |
| Vibrance | Boost muted colors more strongly while protecting rich colors. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-vibrance · [source](../../codebase/frontend/index.html#L1186) |
| Highlight Desaturation | Reduce color strength in bright highlights above the start level. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-highlight-desaturation · [source](../../codebase/frontend/index.html#L1189) |
| Highlight range starts | Brightness level where highlight desaturation begins. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-highlight-desaturation-start · [source](../../codebase/frontend/index.html#L1190) |
| Shadow Desaturation | Reduce color strength in deep shadows below the start level. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-shadow-desaturation · [source](../../codebase/frontend/index.html#L1191) |
| Shadow range starts | Brightness level where shadow desaturation begins. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-shadow-desaturation-start · [source](../../codebase/frontend/index.html#L1192) |
| Red Hue | Shift the hue of the red primary across the whole photo. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-red-hue · [source](../../codebase/frontend/index.html#L1195) |
| Red Purity | Strengthen or soften the red primary across the overall color mix. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-red-purity · [source](../../codebase/frontend/index.html#L1196) |
| Green Hue | Shift the hue of the green primary across the whole photo. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-green-hue · [source](../../codebase/frontend/index.html#L1197) |
| Green Purity | Strengthen or soften the green primary across the overall color mix. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-green-purity · [source](../../codebase/frontend/index.html#L1198) |
| Blue Hue | Shift the hue of the blue primary across the whole photo. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-blue-hue · [source](../../codebase/frontend/index.html#L1199) |
| Blue Purity | Strengthen or soften the blue primary across the overall color mix. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-blue-purity · [source](../../codebase/frontend/index.html#L1200) |
| Tint Hue | Choose the hue for a subtle overall color cast across grays. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-tint-hue · [source](../../codebase/frontend/index.html#L1201) |
| Tint Purity | Strength of the overall color cast applied to neutral grays. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=hdr-tint-purity · [source](../../codebase/frontend/index.html#L1202) |

### grade / sdr / sdr-highlights

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| M | Fit HDR highlight compression once. Other SDR settings stay unchanged. | fixed | codebase/frontend/index.html::#highlight-match-hdr · [source](../../codebase/frontend/index.html#L1212) |
| ◉ | Toggle SDR Highlight Compression preview | name only (fallback) | codebase/frontend/index.html:1213 · [source](../../codebase/frontend/index.html#L1213) |
| Mode | Peak Fit anchors the measured source peak at display white while preserving a smooth highlight gradient. | fixed | codebase/frontend/index.html::#sdr-highlight-compression-summary · [source](../../codebase/frontend/index.html#L1219) |
| Peak FitFixed capSoft CeilingClip | Fit to fixed SDR white, roll with Fixed cap or Soft Ceiling, or Clip. | fixed | codebase/frontend/index.html::#sdr-compression-mode · [source](../../codebase/frontend/index.html#L1220) |
| Peak Fit | Peak Fit | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1220 · [source](../../codebase/frontend/index.html#L1220) |
| Fixed cap | Fixed cap | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1220::2 · [source](../../codebase/frontend/index.html#L1220) |
| Soft Ceiling | Soft Ceiling | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1220::3 · [source](../../codebase/frontend/index.html#L1220) |
| Clip | Clip | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1220::4 · [source](../../codebase/frontend/index.html#L1220) |
| Start | Brightness where compression begins. Darker tones stay untouched. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-compression-start · [source](../../codebase/frontend/index.html#L1223) |
| Softness | How gradually Soft Ceiling bends highlights. 0% leaves them unchanged. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-compression-softness · [source](../../codebase/frontend/index.html#L1227) |
| Highlight Color | Smooth color rolloff gently compresses each sRGB channel toward white. Preserve color keeps channel ratios intact. Neutralize peak groups channels so the brightest highlights converge to neutral white. | fixed | codebase/frontend/index.html::for=sdr-compression-color · [source](../../codebase/frontend/index.html#L1231) |
| Smooth color rolloffPreserve colorNeutralize peakAttenuate (AgX-style, prototype) | How compressed highlight colors shift toward white or hold their hue. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::#sdr-compression-color · [source](../../codebase/frontend/index.html#L1232) |
| Smooth color rolloff | Smooth color rolloff | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1232 · [source](../../codebase/frontend/index.html#L1232) |
| Preserve color | Preserve color | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1232::2 · [source](../../codebase/frontend/index.html#L1232) |
| Neutralize peak | Neutralize peak | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1232::3 · [source](../../codebase/frontend/index.html#L1232) |
| Attenuate (AgX-style, prototype) | Attenuate (AgX-style, prototype) | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1232::4 · [source](../../codebase/frontend/index.html#L1232) |
| Attenuation | How strongly compressed highlights fade to white. 0% is smooth rolloff. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-compression-attenuation · [source](../../codebase/frontend/index.html#L1235) |
| Highlight Detail | Contrast kept near the peak. Lower values flatten bright highlights. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-compression-detail · [source](../../codebase/frontend/index.html#L1239) |
| Measured maximumIgnore isolated pixelsManual | Choose maximum peak, ignore isolated bright specks, or enter a peak. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::#sdr-compression-measurement · [source](../../codebase/frontend/index.html#L1247) |
| Measured maximum | Measured maximum | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1247 · [source](../../codebase/frontend/index.html#L1247) |
| Ignore isolated pixels | Ignore isolated pixels | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1247::2 · [source](../../codebase/frontend/index.html#L1247) |
| Manual | Manual | name only (selected option, when clipped); duplicated HDR/SDR | codebase/frontend/index.html:1247::3 · [source](../../codebase/frontend/index.html#L1247) |
| Manual Source Peak | Set the pre-compression peak manually instead of measuring the photo. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-compression-manual-peak · [source](../../codebase/frontend/index.html#L1250) |
| Compression Bias | Shift compression earlier or later in the shoulder without moving ends. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-compression-bias · [source](../../codebase/frontend/index.html#L1254) |

### grade / sdr / sdr-tone

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| M | Fit HDR Tone and Exposure Bands once. This unlinks SDR. | fixed | codebase/frontend/index.html::#tone-match-hdr · [source](../../codebase/frontend/index.html#L1264) |
| ◉ | Toggle SDR Tone preview | name only (fallback) | codebase/frontend/index.html:1265 · [source](../../codebase/frontend/index.html#L1265) |
| Exposure | Adjust overall light entering the grade, in stops. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-exposure · [source](../../codebase/frontend/index.html#L1270) |
| SDR exposure comp | Adjust finished SDR brightness after Film Look, before compression. | fixed | codebase/frontend/index.html::for=sdr-output-exposure · [source](../../codebase/frontend/index.html#L1274) |
| Contrast | Expand or soften tonal separation around the Pivot brightness. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-contrast · [source](../../codebase/frontend/index.html#L1279) |
| Pivot | Set the brightness that stays fixed as you change contrast. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-pivot · [source](../../codebase/frontend/index.html#L1283) |
| Blacks | Deepen the darkest shadows or lift black. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-blacks · [source](../../codebase/frontend/index.html#L1288) |
| Shadows | Adjust dark detail while keeping black at zero. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-shadows · [source](../../codebase/frontend/index.html#L1293) |
| Shadows range | Adjust the center and width of the shadows range. | fixed; duplicated HDR/SDR | codebase/frontend/index.html:1293 · [source](../../codebase/frontend/index.html#L1293) |
| Center | Set the center in stops from middle gray. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-shadows-center · [source](../../codebase/frontend/index.html#L1297) |
| Width | Widen or narrow the range in stops. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-shadows-width · [source](../../codebase/frontend/index.html#L1298) |
| Midtones | Brighten or darken middle tones in the selected range. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-midtones · [source](../../codebase/frontend/index.html#L1303) |
| Midtones range | Adjust the center and width of the midtones range. | fixed; duplicated HDR/SDR | codebase/frontend/index.html:1303 · [source](../../codebase/frontend/index.html#L1303) |
| Center | Set the center in stops from middle gray. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-midtones-center · [source](../../codebase/frontend/index.html#L1307) |
| Width | Widen or narrow the range in stops. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-midtones-width · [source](../../codebase/frontend/index.html#L1308) |
| Highlights | Adjust bright detail like clouds and sunlit skin. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-highlights · [source](../../codebase/frontend/index.html#L1313) |
| Highlights range | Adjust the center and width of the highlights range. | fixed; duplicated HDR/SDR | codebase/frontend/index.html:1313 · [source](../../codebase/frontend/index.html#L1313) |
| Center | Set the center in stops from middle gray. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-highlights-center · [source](../../codebase/frontend/index.html#L1317) |
| Width | Widen or narrow the range in stops. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-highlights-width · [source](../../codebase/frontend/index.html#L1318) |
| Whites | Brighten or dim white surfaces and reflections. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-whites · [source](../../codebase/frontend/index.html#L1322) |

### grade / sdr / sdr-equalizer

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Exposure Bands Default | Adjust the tone-mapped SDR image by brightness. Bands are relative to 18% display-linear gray; values above 100% are clipped by the SDR output. | fixed | codebase/frontend/index.html:1330 · [source](../../codebase/frontend/index.html#L1330) |
| M | Copy HDR Exposure Bands once and enable them in SDR. | fixed | codebase/frontend/index.html::#sdr-match-hdr-bands · [source](../../codebase/frontend/index.html#L1331) |
| ◉ | Toggle SDR Exposure Bands preview | name only (fallback) | codebase/frontend/index.html:1332 · [source](../../codebase/frontend/index.html#L1332) |
| Add Band | Add a brightness band. You can also click directly on the curve. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::#sdr-tone-equalizer-add · [source](../../codebase/frontend/index.html#L1338) |
| Remove Band | Remove the selected interior band. Endpoints stay fixed. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::#sdr-tone-equalizer-remove · [source](../../codebase/frontend/index.html#L1339) |
| &minus; | Narrow how far moving a band pulls neighboring points. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::#sdr-tone-equalizer-radius-down · [source](../../codebase/frontend/index.html#L1341) |
| Increase SDR Exposure Band influence | Widen how far moving a band pulls neighboring points. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::#sdr-tone-equalizer-radius-up · [source](../../codebase/frontend/index.html#L1342) |
| Selected SDR Exposure Band adjustment | Adjust selected band in EV. Neighboring points limit safe travel. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::#sdr-tone-equalizer-band-value · [source](../../codebase/frontend/index.html#L1346) |

### grade / sdr / sdr-color

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| M | Copy HDR color sliders once. SDR stays editable. | fixed | codebase/frontend/index.html::#sdr-match-hdr-colors · [source](../../codebase/frontend/index.html#L1354) |
| ◉ | Toggle SDR Color preview | name only (fallback) | codebase/frontend/index.html:1355 · [source](../../codebase/frontend/index.html#L1355) |
| Reset | Reset only SDR Color sliders to neutral defaults. | fixed | codebase/frontend/index.html::#sdr-reset-colors · [source](../../codebase/frontend/index.html#L1356) |
| Temperature | Warm or cool overall color balance in Kelvin. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-wb · [source](../../codebase/frontend/index.html#L1360) |
| Magenta / Green Tint | Move left toward magenta or right toward green. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-tint · [source](../../codebase/frontend/index.html#L1361) |
| Saturation | Raise or lower color strength evenly across the whole photo. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-saturation · [source](../../codebase/frontend/index.html#L1363) |
| Vibrance | Boost muted colors more strongly while protecting rich colors. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-vibrance · [source](../../codebase/frontend/index.html#L1364) |
| Highlight Desaturation | Reduce color strength in bright highlights above the start level. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-highlight-desaturation · [source](../../codebase/frontend/index.html#L1365) |
| Highlight range starts | Brightness level where highlight desaturation begins. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-highlight-desaturation-start · [source](../../codebase/frontend/index.html#L1366) |
| Shadow Desaturation | Reduce color strength in deep shadows below the start level. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-shadow-desaturation · [source](../../codebase/frontend/index.html#L1367) |
| Shadow range starts | Brightness level where shadow desaturation begins. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-shadow-desaturation-start · [source](../../codebase/frontend/index.html#L1368) |
| Red Hue | Shift the hue of the red primary across the whole photo. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-red-hue · [source](../../codebase/frontend/index.html#L1371) |
| Red Purity | Strengthen or soften the red primary across the overall color mix. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-red-purity · [source](../../codebase/frontend/index.html#L1372) |
| Green Hue | Shift the hue of the green primary across the whole photo. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-green-hue · [source](../../codebase/frontend/index.html#L1373) |
| Green Purity | Strengthen or soften the green primary across the overall color mix. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-green-purity · [source](../../codebase/frontend/index.html#L1374) |
| Blue Hue | Shift the hue of the blue primary across the whole photo. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-blue-hue · [source](../../codebase/frontend/index.html#L1375) |
| Blue Purity | Strengthen or soften the blue primary across the overall color mix. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-blue-purity · [source](../../codebase/frontend/index.html#L1376) |
| Tint Hue | Choose the hue for a subtle overall color cast across grays. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-tint-hue · [source](../../codebase/frontend/index.html#L1377) |
| Tint Purity | Strength of the overall color cast applied to neutral grays. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=sdr-tint-purity · [source](../../codebase/frontend/index.html#L1378) |

### grade / hsl

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| M | Copy HDR HSL once, including its on/off state. | fixed | codebase/frontend/index.html::#hsl-match-hdr · [source](../../codebase/frontend/index.html#L1388) |
| Toggle HSL preview | Turn HSL on or off without changing its settings. | fixed | codebase/frontend/index.html:1389 · [source](../../codebase/frontend/index.html#L1389) |
| Reset | Restore all HSL channels to their starting settings. | fixed | codebase/frontend/index.html::#hsl-reset · [source](../../codebase/frontend/index.html#L1390) |

### grade / curves

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| M | Copy HDR curves once, including their on/off state. | fixed | codebase/frontend/index.html::#curves-match-hdr · [source](../../codebase/frontend/index.html#L1398) |
| ◉ | Toggle Curves preview | name only (fallback) | codebase/frontend/index.html:1399 · [source](../../codebase/frontend/index.html#L1399) |
| Reset | Reset all RGB and Luma curve channels for this rendition. | fixed | codebase/frontend/index.html::#curve-reset · [source](../../codebase/frontend/index.html#L1400) |
| Luma | Change brightness across all three channels. | fixed | codebase/frontend/index.html:1405 · [source](../../codebase/frontend/index.html#L1405) |
| Red | Lift the curve for more red or lower it for more cyan. | fixed | codebase/frontend/index.html:1406 · [source](../../codebase/frontend/index.html#L1406) |
| Green | Lift the curve for more green or lower it for more magenta. | fixed | codebase/frontend/index.html:1407 · [source](../../codebase/frontend/index.html#L1407) |
| Blue | Lift the curve for more blue or lower it for more yellow. | fixed | codebase/frontend/index.html:1408 · [source](../../codebase/frontend/index.html#L1408) |
| Add point | Add a control point on the active curve. Or click the curve directly. | fixed | codebase/frontend/index.html::#curve-add · [source](../../codebase/frontend/index.html#L1411) |
| Remove | Remove the selected interior point. Endpoints stay fixed. | fixed | codebase/frontend/index.html::#curve-remove · [source](../../codebase/frontend/index.html#L1412) |

### grade / color-grading

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| M | Copy HDR color wheels once. SDR stays editable. | fixed | codebase/frontend/index.html::#color-grading-match-hdr · [source](../../codebase/frontend/index.html#L1422) |
| ◉ | Toggle Color Grading preview | name only (fallback) | codebase/frontend/index.html:1423 · [source](../../codebase/frontend/index.html#L1423) |
| Reset | Reset Shadows, Midtones, Highlights wheels, Blending, and Balance. | fixed | codebase/frontend/index.html::#color-grading-reset · [source](../../codebase/frontend/index.html#L1424) |
| Shadow hue and saturation | Drag around to choose a hue and outward for more colour. Left and right change hue, up and down change saturation. Home resets the whole wheel. | fixed | codebase/frontend/index.html:1428 · [source](../../codebase/frontend/index.html#L1428) |
| current.color_grading.shadows.hue | Hue angle of the tint added to shadows. | fixed | codebase/frontend/index.html::data-path=current.color_grading.shadows.hue · [source](../../codebase/frontend/index.html#L1428) |
| current.color_grading.shadows.saturation | Color strength of the tint added to shadows. | fixed | codebase/frontend/index.html::data-path=current.color_grading.shadows.saturation · [source](../../codebase/frontend/index.html#L1428) |
| Luminance | Brighten or darken the shadow wheel range, in stops. | fixed | codebase/frontend/index.html::for=current-color-grading-shadows-luminance-ev · [source](../../codebase/frontend/index.html#L1428) |
| Midtone hue and saturation | Drag around to choose a hue and outward for more colour. Left and right change hue, up and down change saturation. Home resets the whole wheel. | fixed | codebase/frontend/index.html:1429 · [source](../../codebase/frontend/index.html#L1429) |
| current.color_grading.midtones.hue | Hue angle of the tint added to midtones. | fixed | codebase/frontend/index.html::data-path=current.color_grading.midtones.hue · [source](../../codebase/frontend/index.html#L1429) |
| current.color_grading.midtones.saturation | Color strength of the tint added to midtones. | fixed | codebase/frontend/index.html::data-path=current.color_grading.midtones.saturation · [source](../../codebase/frontend/index.html#L1429) |
| Luminance | Brighten or darken the midtone wheel range, in stops. | fixed | codebase/frontend/index.html::for=current-color-grading-midtones-luminance-ev · [source](../../codebase/frontend/index.html#L1429) |
| Highlight hue and saturation | Drag around to choose a hue and outward for more colour. Left and right change hue, up and down change saturation. Home resets the whole wheel. | fixed | codebase/frontend/index.html:1430 · [source](../../codebase/frontend/index.html#L1430) |
| current.color_grading.highlights.hue | Hue angle of the tint added to highlights. | fixed | codebase/frontend/index.html::data-path=current.color_grading.highlights.hue · [source](../../codebase/frontend/index.html#L1430) |
| current.color_grading.highlights.saturation | Color strength of the tint added to highlights. | fixed | codebase/frontend/index.html::data-path=current.color_grading.highlights.saturation · [source](../../codebase/frontend/index.html#L1430) |
| Luminance | Brighten or darken the highlight wheel range, in stops. | fixed | codebase/frontend/index.html::for=current-color-grading-highlights-luminance-ev · [source](../../codebase/frontend/index.html#L1430) |
| Blending | How smoothly Shadows, Midtones, and Highlights tints overlap. | fixed | codebase/frontend/index.html::for=current-color-grading-blending · [source](../../codebase/frontend/index.html#L1432) |
| Balance | Move left to favor shadow colors or right for highlight colors. | fixed | codebase/frontend/index.html::for=current-color-grading-balance · [source](../../codebase/frontend/index.html#L1432) |

### grade / black-and-white

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Black & White | Converts this rendition to black & white. Turn it on with the eye; the sliders set how bright each colour becomes in grey. With every slider at 0 it matches Saturation -100. | fixed | codebase/frontend/index.html:1438 · [source](../../codebase/frontend/index.html#L1438) |
| M | Copy HDR Black & White once, including its on/off state. | fixed | codebase/frontend/index.html::#black-and-white-match-hdr · [source](../../codebase/frontend/index.html#L1439) |
| ◉ | Toggle Black & White | name only (fallback) | codebase/frontend/index.html:1440 · [source](../../codebase/frontend/index.html#L1440) |
| Reds | Brighten or darken source reds in black & white. | fixed | codebase/frontend/index.html::for=bw-reds · [source](../../codebase/frontend/index.html#L1445) |
| Oranges | Brighten or darken source oranges in black & white. | fixed | codebase/frontend/index.html::for=bw-oranges · [source](../../codebase/frontend/index.html#L1446) |
| Yellows | Brighten or darken source yellows in black & white. | fixed | codebase/frontend/index.html::for=bw-yellows · [source](../../codebase/frontend/index.html#L1449) |
| Greens | Brighten or darken source greens in black & white. | fixed | codebase/frontend/index.html::for=bw-greens · [source](../../codebase/frontend/index.html#L1450) |
| Aquas | Brighten or darken source aquas in black & white. | fixed | codebase/frontend/index.html::for=bw-aquas · [source](../../codebase/frontend/index.html#L1453) |
| Blues | Brighten or darken source blues in black & white. | fixed | codebase/frontend/index.html::for=bw-blues · [source](../../codebase/frontend/index.html#L1454) |
| Purples | Brighten or darken source purples in black & white. | fixed | codebase/frontend/index.html::for=bw-purples · [source](../../codebase/frontend/index.html#L1457) |
| Magentas | Brighten or darken source magentas in black & white. | fixed | codebase/frontend/index.html::for=bw-magentas · [source](../../codebase/frontend/index.html#L1458) |

### grade / detail

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Detail | Enhance or smooth fine texture and broader shapes. Sharpen controls edge crispness separately. | fixed | codebase/frontend/index.html:1465 · [source](../../codebase/frontend/index.html#L1465) |
| M | Copy HDR detail settings once. SDR stays editable. | fixed | codebase/frontend/index.html::#detail-match-hdr · [source](../../codebase/frontend/index.html#L1466) |
| ◉ | Toggle Detail preview | name only (fallback) | codebase/frontend/index.html:1467 · [source](../../codebase/frontend/index.html#L1467) |
| Texture · 2–10 px | Enhance or smooth fine 2–10 px detail like fabric and foliage. | fixed | codebase/frontend/index.html::for=detail-texture · [source](../../codebase/frontend/index.html#L1471) |
| Clarity · 10–100 px | Add or soften 10–100 px shape contrast on faces, rocks, and clouds. | fixed | codebase/frontend/index.html::for=detail-clarity · [source](../../codebase/frontend/index.html#L1472) |
| Sharpen | Crisp fine edges across the photo. Judge sharpening at 100% zoom. | fixed | codebase/frontend/index.html::for=detail-sharpen · [source](../../codebase/frontend/index.html#L1474) |
| Sharpen options | Adjust the sharpening radius and edge threshold. | fixed | codebase/frontend/index.html:1474 · [source](../../codebase/frontend/index.html#L1474) |
| Radius | Width of sharpened edge halos in pixels. Judge at 100% zoom. | fixed | codebase/frontend/index.html::for=detail-sharpen-radius · [source](../../codebase/frontend/index.html#L1476) |
| Threshold | Minimum edge strength to sharpen. Higher protects smooth areas. | fixed | codebase/frontend/index.html::for=detail-sharpen-threshold · [source](../../codebase/frontend/index.html#L1477) |

### grade / film-look

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| M | Copy the HDR film look once. SDR stays editable. | fixed | codebase/frontend/index.html::#film-look-match-hdr · [source](../../codebase/frontend/index.html#L1486) |
| ◉ | Toggle Film Look preview | name only (fallback) | codebase/frontend/index.html:1487 · [source](../../codebase/frontend/index.html#L1487) |
| Reset | Reset Film Look back to Neutral with default stage values. | fixed | codebase/frontend/index.html::#film-look-reset · [source](../../codebase/frontend/index.html#L1488) |
| Look Strength | Blend the complete Film Look toward neutral without losing settings. | fixed | codebase/frontend/index.html::for=film-look-strength · [source](../../codebase/frontend/index.html#L1491) |
| Film stock | The stock supplies colour, tone, grain, halation and matching paper. Slide films scan directly without a print. | fixed | codebase/frontend/index.html:1492 · [source](../../codebase/frontend/index.html#L1492) |
| NeutralKodak Portra 400Kodak Portra 160Kodak Portra 800Kodak Ektar 100Kodak Gold 200Fujifilm Pro 400HFujifilm C200Fujifilm Provia 100FFujifilm Velvia 100Fujifilm Superia X-Tra 400Kodak Ektachrome 100Kodak Kodachrome 64Kodak Ultramax 400Kodak Verita 200DKodak Vision3 200TKodak Vision3 250DKodak Vision3 500TKodak Vision3 50D | Supplies color, tone, grain, halation, and paper. Slides skip Print. | fixed | codebase/frontend/index.html::#film-stock · [source](../../codebase/frontend/index.html#L1492) |
| Neutral | Neutral | name only (selected option, when clipped) | codebase/frontend/index.html:1492::2 · [source](../../codebase/frontend/index.html#L1492) |
| Kodak Portra 400 | Kodak Portra 400 | name only (selected option, when clipped) | codebase/frontend/index.html:1492::3 · [source](../../codebase/frontend/index.html#L1492) |
| Kodak Portra 160 | Kodak Portra 160 | name only (selected option, when clipped) | codebase/frontend/index.html:1492::4 · [source](../../codebase/frontend/index.html#L1492) |
| Kodak Portra 800 | Kodak Portra 800 | name only (selected option, when clipped) | codebase/frontend/index.html:1492::5 · [source](../../codebase/frontend/index.html#L1492) |
| Kodak Ektar 100 | Kodak Ektar 100 | name only (selected option, when clipped) | codebase/frontend/index.html:1492::6 · [source](../../codebase/frontend/index.html#L1492) |
| Kodak Gold 200 | Kodak Gold 200 | name only (selected option, when clipped) | codebase/frontend/index.html:1492::7 · [source](../../codebase/frontend/index.html#L1492) |
| Fujifilm Pro 400H | Fujifilm Pro 400H | name only (selected option, when clipped) | codebase/frontend/index.html:1492::8 · [source](../../codebase/frontend/index.html#L1492) |
| Fujifilm C200 | Fujifilm C200 | name only (selected option, when clipped) | codebase/frontend/index.html:1492::9 · [source](../../codebase/frontend/index.html#L1492) |
| Fujifilm Provia 100F | Fujifilm Provia 100F | name only (selected option, when clipped) | codebase/frontend/index.html:1492::10 · [source](../../codebase/frontend/index.html#L1492) |
| Fujifilm Velvia 100 | Fujifilm Velvia 100 | name only (selected option, when clipped) | codebase/frontend/index.html:1492::11 · [source](../../codebase/frontend/index.html#L1492) |
| Fujifilm Superia X-Tra 400 | Fujifilm Superia X-Tra 400 | name only (selected option, when clipped) | codebase/frontend/index.html:1492::12 · [source](../../codebase/frontend/index.html#L1492) |
| Kodak Ektachrome 100 | Kodak Ektachrome 100 | name only (selected option, when clipped) | codebase/frontend/index.html:1492::13 · [source](../../codebase/frontend/index.html#L1492) |
| Kodak Kodachrome 64 | Kodak Kodachrome 64 | name only (selected option, when clipped) | codebase/frontend/index.html:1492::14 · [source](../../codebase/frontend/index.html#L1492) |
| Kodak Ultramax 400 | Kodak Ultramax 400 | name only (selected option, when clipped) | codebase/frontend/index.html:1492::15 · [source](../../codebase/frontend/index.html#L1492) |
| Kodak Verita 200D | Kodak Verita 200D | name only (selected option, when clipped) | codebase/frontend/index.html:1492::16 · [source](../../codebase/frontend/index.html#L1492) |
| Kodak Vision3 200T | Kodak Vision3 200T | name only (selected option, when clipped) | codebase/frontend/index.html:1492::17 · [source](../../codebase/frontend/index.html#L1492) |
| Kodak Vision3 250D | Kodak Vision3 250D | name only (selected option, when clipped) | codebase/frontend/index.html:1492::18 · [source](../../codebase/frontend/index.html#L1492) |
| Kodak Vision3 500T | Kodak Vision3 500T | name only (selected option, when clipped) | codebase/frontend/index.html:1492::19 · [source](../../codebase/frontend/index.html#L1492) |
| Kodak Vision3 50D | Kodak Vision3 50D | name only (selected option, when clipped) | codebase/frontend/index.html:1492::20 · [source](../../codebase/frontend/index.html#L1492) |

### grade / film-look / camera

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Format | Controls physical enlargement for halation, resolution, and grain. Grain uses one shared deterministic HDR/SDR field and is added in the negative, before print. | fixed | codebase/frontend/index.html:1495 · [source](../../codebase/frontend/index.html#L1495) |
| 65mm35mmSuper 35Super 1616mmSuper 8Custom | Physical film size for grain, halation, and resolution scale. | fixed | codebase/frontend/index.html::#film-grain-format · [source](../../codebase/frontend/index.html#L1495) |
| 65mm | 65mm | name only (selected option, when clipped) | codebase/frontend/index.html:1495::2 · [source](../../codebase/frontend/index.html#L1495) |
| 35mm | 35mm | name only (selected option, when clipped) | codebase/frontend/index.html:1495::3 · [source](../../codebase/frontend/index.html#L1495) |
| Super 35 | Super 35 | name only (selected option, when clipped) | codebase/frontend/index.html:1495::4 · [source](../../codebase/frontend/index.html#L1495) |
| Super 16 | Super 16 | name only (selected option, when clipped) | codebase/frontend/index.html:1495::5 · [source](../../codebase/frontend/index.html#L1495) |
| 16mm | 16mm | name only (selected option, when clipped) | codebase/frontend/index.html:1495::6 · [source](../../codebase/frontend/index.html#L1495) |
| Super 8 | Super 8 | name only (selected option, when clipped) | codebase/frontend/index.html:1495::7 · [source](../../codebase/frontend/index.html#L1495) |
| Custom | Custom | name only (selected option, when clipped) | codebase/frontend/index.html:1495::8 · [source](../../codebase/frontend/index.html#L1495) |
| Capture | Strip modes anchor the cross-scan dimension for stitched and linescan images. | fixed | codebase/frontend/index.html:1496 · [source](../../codebase/frontend/index.html#L1496) |
| FrameHorizontal stripVertical strip | Choose Frame for normal photos or Strip for stitched panoramas. | fixed | codebase/frontend/index.html::#film-grain-geometry · [source](../../codebase/frontend/index.html#L1496) |
| Frame | Frame | name only (selected option, when clipped) | codebase/frontend/index.html:1496::2 · [source](../../codebase/frontend/index.html#L1496) |
| Horizontal strip | Horizontal strip | name only (selected option, when clipped) | codebase/frontend/index.html:1496::3 · [source](../../codebase/frontend/index.html#L1496) |
| Vertical strip | Vertical strip | name only (selected option, when clipped) | codebase/frontend/index.html:1496::4 · [source](../../codebase/frontend/index.html#L1496) |
| film-grain-custom-width | Custom physical film gate width in millimeters. | fixed | codebase/frontend/index.html::#film-grain-custom-width · [source](../../codebase/frontend/index.html#L1499) |
| film-grain-custom-height | Custom physical film gate height in millimeters. | fixed | codebase/frontend/index.html::#film-grain-custom-height · [source](../../codebase/frontend/index.html#L1500) |
| Film Exposure | Expose the negative brighter or darker along the stock's curve. | fixed | codebase/frontend/index.html::for=film-stock-exposure · [source](../../codebase/frontend/index.html#L1502) |

### grade / film-look / negative

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Stock Color | How much of the stock's color is used. At 0 your own color is kept. | fixed | codebase/frontend/index.html::for=film-stock-color · [source](../../codebase/frontend/index.html#L1505) |
| Stock Tone | How much of the stock's contrast curve is used. At 0 your own tone is kept. | fixed | codebase/frontend/index.html::for=film-stock-tone · [source](../../codebase/frontend/index.html#L1506) |
| Color Separation | Push the negative's colors further apart or closer. Grays stay fixed. | fixed | codebase/frontend/index.html::for=film-stock-separation · [source](../../codebase/frontend/index.html#L1509) |
| Enabled | Turn film halation on or off without losing settings. | fixed | codebase/frontend/index.html:1512 · [source](../../codebase/frontend/index.html#L1512) |
| Show halation map | Shows where the halation glow can appear, as a grayscale map. It shows placement, not strength: Amount and Hue do not change it. Preview only: never exported. | fixed | codebase/frontend/index.html::data-path=current.film_look.halation_view_map · [source](../../codebase/frontend/index.html#L1513) |
| Amount | Strength of warm light bouncing off the film base around bright edges. | fixed | codebase/frontend/index.html::for=film-halation-amount · [source](../../codebase/frontend/index.html#L1515) |
| Spread | How far the halation glow reaches across the film frame. | fixed | codebase/frontend/index.html::for=film-halation-radius · [source](../../codebase/frontend/index.html#L1517) |
| Hue Offset | Shift the halation glow color warmer or cooler. 0 keeps stock color. | fixed | codebase/frontend/index.html::for=film-halation-hue · [source](../../codebase/frontend/index.html#L1519) |
| Saturation | Color richness of the halation glow. | fixed | codebase/frontend/index.html::for=film-halation-saturation · [source](../../codebase/frontend/index.html#L1520) |
| Film Resolution | Soften fine detail before grain to match film resolving power. | fixed | codebase/frontend/index.html::for=film-resolution · [source](../../codebase/frontend/index.html#L1523) |
| Enabled | Turn film grain on or off without losing settings. | fixed | codebase/frontend/index.html:1525 · [source](../../codebase/frontend/index.html#L1525) |
| Show grain map | Shows the grain field alone on mid-gray, at the strength each tone of the picture receives. Preview only: never exported. | fixed | codebase/frontend/index.html::data-path=current.film_look.grain_view_map · [source](../../codebase/frontend/index.html#L1526) |
| Film Type | Color negative builds grain from three dye layers of different sizes. Black & white uses one layer of sharper silver grains and has no color grain. | fixed | codebase/frontend/index.html:1528 · [source](../../codebase/frontend/index.html#L1528) |
| Color negativeBlack & white | Color negative builds dye grain. Black & white uses sharp silver grain. | fixed | codebase/frontend/index.html::#film-grain-type · [source](../../codebase/frontend/index.html#L1528) |
| Color negative | Color negative | name only (selected option, when clipped) | codebase/frontend/index.html:1528::2 · [source](../../codebase/frontend/index.html#L1528) |
| Black & white | Black & white | name only (selected option, when clipped) | codebase/frontend/index.html:1528::3 · [source](../../codebase/frontend/index.html#L1528) |
| Amount | Overall film grain strength. Check at 100% zoom for true texture. | fixed | codebase/frontend/index.html::for=film-grain-amount · [source](../../codebase/frontend/index.html#L1531) |
| Size | Coarseness of the film grain particles. | fixed | codebase/frontend/index.html::for=film-grain-size · [source](../../codebase/frontend/index.html#L1532) |
| Softness | Blur grain edges for a softer, more blended film texture. | fixed | codebase/frontend/index.html::for=film-grain-softness · [source](../../codebase/frontend/index.html#L1535) |
| Chroma | Color variation inside color negative grain. Inactive on B&W film. | fixed | codebase/frontend/index.html::for=film-grain-chroma · [source](../../codebase/frontend/index.html#L1536) |
| Grain pattern | Changes where the grains appear without changing their strength. HDR and SDR share this pattern. | fixed | codebase/frontend/index.html::for=film-grain-pattern · [source](../../codebase/frontend/index.html#L1539) |
| film-grain-pattern | Grain placement seed without changing strength. Shared by HDR and SDR. | fixed | codebase/frontend/index.html::#film-grain-pattern · [source](../../codebase/frontend/index.html#L1541) |
| New pattern | Pick a fresh random grain pattern shared by HDR and SDR. | fixed | codebase/frontend/index.html::#film-grain-new-pattern · [source](../../codebase/frontend/index.html#L1543) |
| Shadows | Grain strength in shadow tones. 100% matches the stock response. | fixed | codebase/frontend/index.html::for=film-grain-shadow · [source](../../codebase/frontend/index.html#L1546) |
| Midtones | Grain strength in midtones. 100% matches the stock response. | fixed | codebase/frontend/index.html::for=film-grain-mid · [source](../../codebase/frontend/index.html#L1547) |
| Highlights | Grain strength in highlights. 100% matches the stock response. | fixed | codebase/frontend/index.html::for=film-grain-highlight · [source](../../codebase/frontend/index.html#L1548) |

### grade / film-look / development

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Push/Pull | Whole stops. Portra 800 +1 and +2 use measured profiles; all other settings approximate development using film contrast. | fixed | codebase/frontend/index.html::for=film-push_pull · [source](../../codebase/frontend/index.html#L1551) |
| film-push_pull | Push or pull development in whole stops. Portra 800 +1/+2 are measured. | fixed | codebase/frontend/index.html::#film-push_pull · [source](../../codebase/frontend/index.html#L1551) |

### grade / film-look / print

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Stock’s own paperKodak 2383Fujifilm Crystal Archive Type II | Print paper stock for negative films. Disabled on slide films. | fixed | codebase/frontend/index.html::data-path=current.film_look.print_paper · [source](../../codebase/frontend/index.html#L1555) |
| Stock’s own paper | Stock’s own paper | name only (selected option, when clipped) | codebase/frontend/index.html:1555 · [source](../../codebase/frontend/index.html#L1555) |
| Kodak 2383 | Kodak 2383 | name only (selected option, when clipped) | codebase/frontend/index.html:1555::2 · [source](../../codebase/frontend/index.html#L1555) |
| Fujifilm Crystal Archive Type II | Fujifilm Crystal Archive Type II | name only (selected option, when clipped) | codebase/frontend/index.html:1555::3 · [source](../../codebase/frontend/index.html#L1555) |
| Print Exposure | More light on the paper makes a darker print; independent of Film Exposure. | fixed | codebase/frontend/index.html::for=film-print_exposure · [source](../../codebase/frontend/index.html#L1556) |
| Print Warmth | The enlarger's yellow filter: warmer or cooler prints. 100% is a 20 CC filter. | fixed | codebase/frontend/index.html::for=film-stock-warmth · [source](../../codebase/frontend/index.html#L1557) |
| Print Tint | The enlarger's magenta filter. 100% is a 20 CC filter. | fixed | codebase/frontend/index.html::for=film-stock-tint · [source](../../codebase/frontend/index.html#L1558) |
| Preflash | Flashes the print paper with light, lifting and softening the shadows. | fixed | codebase/frontend/index.html::for=film-stock-preflash · [source](../../codebase/frontend/index.html#L1559) |
| Print Contrast | Contrast of the paper itself; independent of Film Exposure. | fixed | codebase/frontend/index.html::for=film-print_contrast · [source](../../codebase/frontend/index.html#L1560) |
| Shadow Contrast | Changes the paper layers that carry scene shadows. | fixed | codebase/frontend/index.html::for=film-shadow_contrast · [source](../../codebase/frontend/index.html#L1561) |
| Highlight Contrast | Contrast in paper highlights. Negative values also soften the shoulder. | fixed | codebase/frontend/index.html::for=film-highlight_contrast · [source](../../codebase/frontend/index.html#L1562) |

### grade / film-look / scan

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Lab Levels (auto black and white) | Apply automatic scanner black and white point calibration. | fixed | codebase/frontend/index.html:1565 · [source](../../codebase/frontend/index.html#L1565) |
| Scan Sharpening | Sharpen the finished scan including grain across all edges. Starts off. | fixed | codebase/frontend/index.html::for=film-scan_sharpening · [source](../../codebase/frontend/index.html#L1566) |

### grade / bloom

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| M | Copy HDR bloom settings once. SDR stays editable. | fixed | codebase/frontend/index.html::#bloom-match-hdr · [source](../../codebase/frontend/index.html#L1574) |
| ◉ | Toggle Bloom preview | name only (fallback) | codebase/frontend/index.html:1575 · [source](../../codebase/frontend/index.html#L1575) |
| Reset | Reset Bloom glow sliders to defaults. | fixed | codebase/frontend/index.html::#bloom-reset · [source](../../codebase/frontend/index.html#L1576) |
| Amount | Sets the strength of the glow. | fixed | codebase/frontend/index.html::for=bloom-amount · [source](../../codebase/frontend/index.html#L1579) |
| Threshold | Raise to limit glow to brighter areas. | fixed | codebase/frontend/index.html::for=bloom-threshold · [source](../../codebase/frontend/index.html#L1580) |
| Radius | Sets how far the glow spreads. | fixed | codebase/frontend/index.html::for=bloom-radius · [source](../../codebase/frontend/index.html#L1581) |

### grade / vignette

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| M | Copy the HDR vignette once. SDR stays editable. | fixed | codebase/frontend/index.html::#vignette-match-hdr · [source](../../codebase/frontend/index.html#L1588) |
| ◉ | Toggle Vignette preview | name only (fallback) | codebase/frontend/index.html:1589 · [source](../../codebase/frontend/index.html#L1589) |
| Reset | Reset all Vignette sliders and center position to defaults. | fixed | codebase/frontend/index.html::#vignette-reset · [source](../../codebase/frontend/index.html#L1590) |
| Show overlay | Show vignette start and full-strength outlines. Preview only. | fixed | codebase/frontend/index.html::#vignette-show-overlay · [source](../../codebase/frontend/index.html#L1593) |
| Pick Center in Preview | Click the photo to place the vignette center. | fixed | codebase/frontend/index.html::#vignette-pick-center · [source](../../codebase/frontend/index.html#L1594) |
| Amount | Darken or brighten edges away from the vignette center. | fixed | codebase/frontend/index.html::for=current-vignette-amount · [source](../../codebase/frontend/index.html#L1595) |
| Midpoint | Move right to start the vignette farther from the center. | fixed | codebase/frontend/index.html::for=current-vignette-midpoint · [source](../../codebase/frontend/index.html#L1596) |
| Roundness | Move from a diamond through a circle to a rounded rectangle. | fixed | codebase/frontend/index.html::for=current-vignette-roundness · [source](../../codebase/frontend/index.html#L1596) |
| Feather | Softness of the transition from center to full vignette strength. | fixed | codebase/frontend/index.html::for=current-vignette-feather · [source](../../codebase/frontend/index.html#L1597) |
| Highlight Protection | Keep bright highlights from darkening as much in the vignette. Set Amount below zero to use this. | fixed | codebase/frontend/index.html::for=current-vignette-highlight-protection · [source](../../codebase/frontend/index.html#L1597) |
| Horizontal Scale | Stretch or narrow the vignette horizontally. | fixed | codebase/frontend/index.html::for=current-vignette-scale-x · [source](../../codebase/frontend/index.html#L1598) |
| Vertical Scale | Stretch or narrow the vignette vertically. | fixed | codebase/frontend/index.html::for=current-vignette-scale-y · [source](../../codebase/frontend/index.html#L1598) |
| vignette-center-x | Horizontal vignette center, from 0% left to 100% right. | fixed | codebase/frontend/index.html::#vignette-center-x · [source](../../codebase/frontend/index.html#L1599) |
| vignette-center-y | Vertical vignette center, from 0% top to 100% bottom. | fixed | codebase/frontend/index.html::#vignette-center-y · [source](../../codebase/frontend/index.html#L1599) |

### color wheels

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| tabs aria-label | Color wheel range | name only (fallback candidate) | codebase/frontend/color-wheels.js:6 · [source](../../codebase/frontend/color-wheels.js#L6) |
| tab aria-label | &#96;${container.dataset.wheel}${modified ? ", modified" : ""}&#96; | dynamic expression | codebase/frontend/color-wheels.js:149 · [source](../../codebase/frontend/color-wheels.js#L149) |

### denoise ui

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| highIsoOption.title | reason | dynamic expression | codebase/frontend/denoise-ui.js:165 · [source](../../codebase/frontend/denoise-ui.js#L165) |

### geometry tools

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| handle aria-label | &#96;${orientation} guide ${guideIndex + 1} ${pointName}. Use arrow keys to move; Shift moves ten pixels.&#96; | dynamic expression | codebase/frontend/geometry-tools.js:460 · [source](../../codebase/frontend/geometry-tools.js#L460) |
| geometryReset.title | Reset all Crop & Rotate values | fixed | codebase/frontend/geometry-tools.js:1360 · [source](../../codebase/frontend/geometry-tools.js#L1360) |
| geometryReset aria-label | Reset all Crop & Rotate values | name only (fallback candidate) | codebase/frontend/geometry-tools.js:1361 · [source](../../codebase/frontend/geometry-tools.js#L1361) |

### grade paste

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| box aria-label | Preparing photos for paste | name only (fallback candidate) | codebase/frontend/grade-paste.js:97 · [source](../../codebase/frontend/grade-paste.js#L97) |
| dialog aria-label | &#96;Paste Grade From ${clipboard.name}&#96; | dynamic expression | codebase/frontend/grade-paste.js:154 · [source](../../codebase/frontend/grade-paste.js#L154) |
| mode aria-label | Side selection | name only (fallback candidate) | codebase/frontend/grade-paste.js:170 · [source](../../codebase/frontend/grade-paste.js#L170) |
| input aria-label | &#96;${group.lane &#124;&#124; ''} ${group.label}&#96;.trim() | dynamic expression | codebase/frontend/grade-paste.js:192 · [source](../../codebase/frontend/grade-paste.js#L192) |
| input aria-label | &#96;${lane ? lane.toUpperCase() + ' ' : ''}${title}&#96; | dynamic expression | codebase/frontend/grade-paste.js:213 · [source](../../codebase/frontend/grade-paste.js#L213) |
| title — text used by dynamic tooltips | make('h2', '', 'Paste grade') | dynamic supporting definition | codebase/frontend/grade-paste.js:156 · [source](../../codebase/frontend/grade-paste.js#L156) |

### grade saving

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| revertPopover aria-label | Revert grade | name only (fallback candidate) | codebase/frontend/grade-saving.js:518 · [source](../../codebase/frontend/grade-saving.js#L518) |

### highlight controls

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| label.dataset.tooltip | &#96;The ${minimum} nit minimum keeps HDR headroom above project white and 203-nit white.&#96; | dynamic expression | codebase/frontend/highlight-controls.js:13 · [source](../../codebase/frontend/highlight-controls.js#L13) |
| els.highlightCompressionSummary.dataset.tooltip | Compression is off. The ultraviolet identity line leaves highlights unchanged. | fixed | codebase/frontend/highlight-controls.js:239 · [source](../../codebase/frontend/highlight-controls.js#L239) |
| els.highlightCompressionSummary.dataset.tooltip | Fixed cap leaves values below Start unchanged and smoothly compresses brighter colours toward Target Peak, preserving colour ratios without measuring the image peak. | fixed | codebase/frontend/highlight-controls.js:241 · [source](../../codebase/frontend/highlight-controls.js#L241) |
| els.highlightCompressionSummary.dataset.tooltip | &#96;Clip applies a hard final-output ceiling at ${Math.round(hdr.highlight_compression_target_nits)} nit.&#96; | dynamic expression | codebase/frontend/highlight-controls.js:243 · [source](../../codebase/frontend/highlight-controls.js#L243) |
| els.highlightCompressionSummary.dataset.tooltip | &#96;Soft Ceiling approaches ${Math.round(hdr.highlight_compression_target_nits)} nit without a hard peak anchor.&#96; | dynamic expression | codebase/frontend/highlight-controls.js:245 · [source](../../codebase/frontend/highlight-controls.js#L245) |
| els.highlightCompressionSummary.dataset.tooltip | &#96;Peak Fit anchors the measured final-grade peak near ${Math.round(info.target)} nit${adjusted ? &#96;; the curve fit widens the shoulder to ${Math.round(effective)} nit&#96; : ""}${colorNote}.&#96; | dynamic expression | codebase/frontend/highlight-controls.js:257 · [source](../../codebase/frontend/highlight-controls.js#L257) |
| colorNote — text used by dynamic tooltips | sdr.highlight_compression_color_handling === "agx_attenuate" ? &#96; Bright colours fade gradually toward white (Attenuation ${Math.round(sdr.highlight_compression_attenuation ?? 20)}%).&#96; : sdr.highlight_compression_color_handling === "path_to_white" ? " Brightest highlights converge to neutral white." : sdr.highlight_compression_color_handling === "preserve_color" ? " Color ratios are preserved." : " sRGB channels roll off independently for smooth color transitions." | dynamic supporting definition | codebase/frontend/highlight-controls.js:367 · [source](../../codebase/frontend/highlight-controls.js#L367) |
| els.sdrHighlightCompressionSummary.dataset.tooltip | mode === "fixed_cap" ? "Fixed cap leaves values below Start unchanged and smoothly compresses brighter colours toward display white, preserving colour ratios without measuring the image peak." : mode === "clip" ? "Clip applies a hard ceiling at display white." : mode === "soft_ceiling" ? "Soft Ceiling approaches display white without a measured peak anchor." : &#96;Peak Fit places the measured ${Math.round(sourcePeak)}% input peak at display white.${colorNote}&#96; | dynamic expression | codebase/frontend/highlight-controls.js:374 · [source](../../codebase/frontend/highlight-controls.js#L374) |
| mode — text used by dynamic tooltips | sdr.highlight_compression_mode &#124;&#124; "peak_fit" | dynamic supporting definition | codebase/frontend/highlight-controls.js:308 · [source](../../codebase/frontend/highlight-controls.js#L308) |

### hsl panel

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Reset | Restore this channel’s starting settings. | fixed | codebase/frontend/hsl-panel.js:53 · [source](../../codebase/frontend/hsl-panel.js#L53) |
| Delete | Delete this custom channel and its adjustment. | fixed | codebase/frontend/hsl-panel.js:55 · [source](../../codebase/frontend/hsl-panel.js#L55) |
| Pick | Click or drag on the photo to replace the colour selection. | fixed | codebase/frontend/hsl-panel.js:59 · [source](../../codebase/frontend/hsl-panel.js#L59) |
| Add | Click or drag on the photo to include more colours. | fixed | codebase/frontend/hsl-panel.js:60 · [source](../../codebase/frontend/hsl-panel.js#L60) |
| Subtract | Click or drag on the photo to exclude colours from the selection. | fixed | codebase/frontend/hsl-panel.js:61 · [source](../../codebase/frontend/hsl-panel.js#L61) |
| Show selection | Show where the active selection applies. Stronger overlay means more coverage. | fixed | codebase/frontend/hsl-panel.js:62 · [source](../../codebase/frontend/hsl-panel.js#L62) |
| Stop picking | Stop sampling colours from the photo. | fixed | codebase/frontend/hsl-panel.js:63 · [source](../../codebase/frontend/hsl-panel.js#L63) |
| hslSliderTips / width | Widen the band of colours that get the full adjustment. | fixed (dynamic lookup) | codebase/frontend/hsl-panel.js:37 · [source](../../codebase/frontend/hsl-panel.js#L37) |
| hslSliderTips / feather | Higher values blend the adjustment into more neighbouring hues. | fixed (dynamic lookup) | codebase/frontend/hsl-panel.js:38 · [source](../../codebase/frontend/hsl-panel.js#L38) |
| hslSliderTips / edge_feather | Soften the selection across nearby pixels without removing fine colour edges. | fixed (dynamic lookup) | codebase/frontend/hsl-panel.js:39 · [source](../../codebase/frontend/hsl-panel.js#L39) |
| hslSliderTips / hue | Shift the selected colours around the wheel. | fixed (dynamic lookup) | codebase/frontend/hsl-panel.js:40 · [source](../../codebase/frontend/hsl-panel.js#L40) |
| hslSliderTips / saturation | Raise to make selected colours richer. Lower to mute them. | fixed (dynamic lookup) | codebase/frontend/hsl-panel.js:41 · [source](../../codebase/frontend/hsl-panel.js#L41) |
| hslSliderTips / luminance | Raise to brighten selected colours. Lower to darken them. | fixed (dynamic lookup) | codebase/frontend/hsl-panel.js:42 · [source](../../codebase/frontend/hsl-panel.js#L42) |
| hslSliderTips / uniformity | Raise to pull selected colours closer to the middle of their hue range. | fixed (dynamic lookup) | codebase/frontend/hsl-panel.js:43 · [source](../../codebase/frontend/hsl-panel.js#L43) |
| hslSliderTips / opacity | Raise to apply more of the adjustment. Zero turns its effect off. | fixed (dynamic lookup) | codebase/frontend/hsl-panel.js:44 · [source](../../codebase/frontend/hsl-panel.js#L44) |
| handleTips / move | Drag to move the whole band to another colour. | fixed (dynamic lookup) | codebase/frontend/hsl-panel.js:314 · [source](../../codebase/frontend/hsl-panel.js#L314) |
| handleTips / edge | Drag to widen or narrow the band of fully selected colours. | fixed (dynamic lookup) | codebase/frontend/hsl-panel.js:315 · [source](../../codebase/frontend/hsl-panel.js#L315) |
| handleTips / feather | Drag to change how far the selection fades into nearby hues. | fixed (dynamic lookup) | codebase/frontend/hsl-panel.js:316 · [source](../../codebase/frontend/hsl-panel.js#L316) |
| handleTips / target | Drag to shift the selected colours toward this hue. | fixed (dynamic lookup) | codebase/frontend/hsl-panel.js:317 · [source](../../codebase/frontend/hsl-panel.js#L317) |
| .dataset.tooltip | hslSliderTips[key] | dynamic expression | codebase/frontend/hsl-panel.js:71 · [source](../../codebase/frontend/hsl-panel.js#L71) |
| button aria-label | global?&#96;${ch.name} channel&#96;:&#96;${ch.name} quick start&#96; | dynamic expression | codebase/frontend/hsl-panel.js:232 · [source](../../codebase/frontend/hsl-panel.js#L232) |
| button.dataset.tooltip | global ? ch.kind==='all' ? 'Adjust all colours together.' : &#96;Adjust the ${ch.name.toLowerCase()} colour band.&#96; : &#96;Use ${ch.name.toLowerCase()} as a starting colour for Pick, Add or Subtract.&#96; | dynamic expression | codebase/frontend/hsl-panel.js:236 · [source](../../codebase/frontend/hsl-panel.js#L236) |
| b.dataset.tooltip | Edit this custom colour selection. | fixed | codebase/frontend/hsl-panel.js:247 · [source](../../codebase/frontend/hsl-panel.js#L247) |
| add aria-label | Add custom channel | name only (fallback candidate) | codebase/frontend/hsl-panel.js:249 · [source](../../codebase/frontend/hsl-panel.js#L249) |
| add.dataset.tooltip | add.disabled?'All four Custom channels are in use.':'Create a separate channel for colours you pick.' | dynamic expression | codebase/frontend/hsl-panel.js:249::2 · [source](../../codebase/frontend/hsl-panel.js#L249) |
| channelReset aria-label | &#96;Reset ${c.name} channel&#96; | dynamic expression | codebase/frontend/hsl-panel.js:257 · [source](../../codebase/frontend/hsl-panel.js#L257) |
| group.dataset.tooltip | handleTips[kind.replace(/-?1$/, '')] | dynamic expression | codebase/frontend/hsl-panel.js:320 · [source](../../codebase/frontend/hsl-panel.js#L320) |

### sdr match ui

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| ? data-tooltip | Uses HDR tone, colour, local adjustments and Film Look. SDR exposure comp and Highlight Compression stay separate. Editing other SDR controls unlinks this photo. | fixed | codebase/frontend/sdr-match-ui.js:14 · [source](../../codebase/frontend/sdr-match-ui.js#L14) |
| unlink data-tooltip | Returns to the independent SDR grade. Match HDR tries to link again. Undo restores the link. | fixed | codebase/frontend/sdr-match-ui.js:26 · [source](../../codebase/frontend/sdr-match-ui.js#L26) |
| button.dataset.tooltip | Open a photo to match its HDR grade. | fixed | codebase/frontend/sdr-match-ui.js:59 · [source](../../codebase/frontend/sdr-match-ui.js#L59) |
| button.dataset.tooltip | Wait for the current match to finish. | fixed | codebase/frontend/sdr-match-ui.js:60 · [source](../../codebase/frontend/sdr-match-ui.js#L60) |
| button data-tooltip | explanation | dynamic expression | codebase/frontend/sdr-match-ui.js:247 · [source](../../codebase/frontend/sdr-match-ui.js#L247) |
| explanation — text used by dynamic tooltips | state.adjustments?.sdr?.linked_to_hdr ? "Fits this adjustment in independent SDR. A changed result unlinks this photo; no change keeps the link. The mask stays unchanged." : "Matches this adjustment only. Global grade and mask stay unchanged." | dynamic supporting definition | codebase/frontend/sdr-match-ui.js:243 · [source](../../codebase/frontend/sdr-match-ui.js#L243) |
| button aria-label | &#96;Match SDR for ${local?.name &#124;&#124; "selected adjustment"}&#96; | dynamic expression | codebase/frontend/sdr-match-ui.js:248 · [source](../../codebase/frontend/sdr-match-ui.js#L248) |

### tone preview ui

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| caption.textContent | &#96;${explanation}\n${message}&#96; | dynamic expression; related hover status (screen reader) | codebase/frontend/tone-preview-ui.js:179 · [source](../../codebase/frontend/tone-preview-ui.js#L179) |
| explanation — text used by dynamic tooltips | &#96;${name} · Pre-look neutral-ray range${selected.local ? " before spatial mask" : ""} · limiter ${Math.round(limiter * 100)}%${selected.local ? &#96; · opacity ${Math.round(selected.opacity * 100)}%&#96; : ""}&#96; | dynamic supporting definition | codebase/frontend/tone-preview-ui.js:172 · [source](../../codebase/frontend/tone-preview-ui.js#L172) |
| caption.textContent | &#96;${explanation}\nClipping preview unavailable; range remains available.&#96; | dynamic expression; related hover status (screen reader) | codebase/frontend/tone-preview-ui.js:182 · [source](../../codebase/frontend/tone-preview-ui.js#L182) |
| caption.textContent | &#96;${explanation} · ${window.HDRShortcuts.isMac() ? "Option" : "Alt"}-drag Blacks or Whites for clipping&#96; | dynamic expression; related hover status (screen reader) | codebase/frontend/tone-preview-ui.js:185 · [source](../../codebase/frontend/tone-preview-ui.js#L185) |
| label.dataset.tooltip | &#96;${label.dataset.tooltip &#124;&#124; ""} ${hint}&#96;.trim() | dynamic expression | codebase/frontend/tone-preview-ui.js:229 · [source](../../codebase/frontend/tone-preview-ui.js#L229) |
| hint — text used by dynamic tooltips | ["blacks", "whites"].includes(selected.zone) && selected.dimension === "amount" ? &#96;${window.HDRShortcuts.isMac() ? "Option" : "Alt"}-drag to see clipping.&#96; : "See the range on the histogram." | dynamic supporting definition | codebase/frontend/tone-preview-ui.js:226 · [source](../../codebase/frontend/tone-preview-ui.js#L226) |
| zone — text used by dynamic tooltips | includeZoneHeading ? element.closest("[data-zone-hover]") : null | dynamic supporting definition | codebase/frontend/tone-preview-ui.js:23 · [source](../../codebase/frontend/tone-preview-ui.js#L23) |

## Grade → Local

### grade / local-adjustments

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Brush | Brush · Drag to paint. Use [ and ] to resize, Alt to erase. | fixed | codebase/frontend/index.html:800 · [source](../../codebase/frontend/index.html#L800) |
| Erase | Drag to remove mask paint. Or hold Alt while brushing. | fixed | codebase/frontend/index.html::#local-eraser · [source](../../codebase/frontend/index.html#L801) |
| Gradient | Linear gradient · Drag from full strength to zero. | fixed | codebase/frontend/index.html:802 · [source](../../codebase/frontend/index.html#L802) |
| Hue | Click or drag a color to mask by hue. Unsampled masks select nothing. | fixed | codebase/frontend/index.html:803 · [source](../../codebase/frontend/index.html#L803) |
| Luma | Luma range · Sample brightness. Hold Alt to remove tones. | fixed | codebase/frontend/index.html:804 · [source](../../codebase/frontend/index.html#L804) |
| Path | Path · Click for corners or drag for curves. Use at least three points. | fixed | codebase/frontend/index.html:805 · [source](../../codebase/frontend/index.html#L805) |
| Show overlay | Tint the selected mask over the photo. Preview only, never exported. | fixed | codebase/frontend/index.html::#local-show-mask · [source](../../codebase/frontend/index.html#L808) |
| Overlay color | Change the mask overlay tint color for better contrast. | fixed | codebase/frontend/index.html::#local-overlay-color-button · [source](../../codebase/frontend/index.html#L810) |
| Toggle Local Adjustments | Turn all local adjustments on or off without losing settings. | fixed | codebase/frontend/index.html::#local-adjustments-bypass · [source](../../codebase/frontend/index.html#L815) |
| Hide gizmo | Hide or show mask handles and outlines in the preview. | fixed | codebase/frontend/index.html::#local-gizmo-toggle · [source](../../codebase/frontend/index.html#L822) |
| Invert mask | Swap masked and unmasked areas for this adjustment. | fixed | codebase/frontend/index.html::#local-invert · [source](../../codebase/frontend/index.html#L823) |
| Duplicate | Duplicate selected local adjustment | fixed | codebase/frontend/index.html::#local-duplicate · [source](../../codebase/frontend/index.html#L826) |
| Remove selected local adjustment | Remove selected local adjustment | fixed; name only | codebase/frontend/index.html::#local-delete · [source](../../codebase/frontend/index.html#L827) |
| Move local adjustment up | Move local adjustment up | fixed; name only | codebase/frontend/index.html::#local-move-up · [source](../../codebase/frontend/index.html#L829) |
| Move local adjustment down | Move local adjustment down | fixed; name only | codebase/frontend/index.html::#local-move-down · [source](../../codebase/frontend/index.html#L830) |
| Match SDR | Matches this adjustment only. Global grade and mask stay unchanged. | fixed | codebase/frontend/index.html::#local-sdr-match · [source](../../codebase/frontend/index.html#L841) |
| Adjustment opacity | Fade the whole adjustment without changing the mask. | fixed | codebase/frontend/index.html::for=local-opacity · [source](../../codebase/frontend/index.html#L905) |

### grade / local-adjustments / light

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Exposure | Change exposure inside the mask, in stops. | fixed | codebase/frontend/index.html::for=local-exposure · [source](../../codebase/frontend/index.html#L851) |
| Contrast | Expand or soften tonal separation inside the mask. | fixed | codebase/frontend/index.html::for=local-contrast · [source](../../codebase/frontend/index.html#L852) |
| Blacks | Deepen the darkest shadows or lift black. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=local-blacks · [source](../../codebase/frontend/index.html#L853) |
| Shadows | Adjust dark detail while keeping black at zero. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=local-shadows · [source](../../codebase/frontend/index.html#L855) |
| Shadows range | Adjust the center and width of the shadows range. | fixed; duplicated HDR/SDR | codebase/frontend/index.html:855 · [source](../../codebase/frontend/index.html#L855) |
| Center | Set the center in stops from middle gray. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=local-shadows-center · [source](../../codebase/frontend/index.html#L857) |
| Width | Widen or narrow the range in stops. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=local-shadows-width · [source](../../codebase/frontend/index.html#L858) |
| Midtones | Brighten or darken middle tones in the selected range. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=local-midtones · [source](../../codebase/frontend/index.html#L862) |
| Midtones range | Adjust the center and width of the midtones range. | fixed; duplicated HDR/SDR | codebase/frontend/index.html:862 · [source](../../codebase/frontend/index.html#L862) |
| Center | Set the center in stops from middle gray. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=local-midtones-center · [source](../../codebase/frontend/index.html#L864) |
| Width | Widen or narrow the range in stops. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=local-midtones-width · [source](../../codebase/frontend/index.html#L865) |
| Highlights | Adjust bright detail like clouds and sunlit skin. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=local-highlights · [source](../../codebase/frontend/index.html#L869) |
| Highlights range | Adjust the center and width of the highlights range. | fixed; duplicated HDR/SDR | codebase/frontend/index.html:869 · [source](../../codebase/frontend/index.html#L869) |
| Center | Set the center in stops from middle gray. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=local-highlights-center · [source](../../codebase/frontend/index.html#L871) |
| Width | Widen or narrow the range in stops. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=local-highlights-width · [source](../../codebase/frontend/index.html#L872) |
| Whites | Brighten or dim white surfaces and reflections. | fixed; duplicated HDR/SDR | codebase/frontend/index.html::for=local-whites · [source](../../codebase/frontend/index.html#L875) |

### grade / local-adjustments / color

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Temperature | Warm or cool colors inside the mask. | fixed | codebase/frontend/index.html::for=local-white-balance-kelvin · [source](../../codebase/frontend/index.html#L882) |
| Tint | Shift masked color left toward magenta or right toward green. | fixed | codebase/frontend/index.html::for=local-tint · [source](../../codebase/frontend/index.html#L883) |
| Saturation | Raise or lower color strength evenly inside the mask. | fixed | codebase/frontend/index.html::for=local-saturation · [source](../../codebase/frontend/index.html#L884) |
| Vibrance | Boost muted colors inside the mask while protecting rich ones. | fixed | codebase/frontend/index.html::for=local-vibrance · [source](../../codebase/frontend/index.html#L885) |

### grade / local-adjustments / hsl

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| On | Turn local HSL on or off without changing its settings. | fixed | codebase/frontend/index.html::#local-hsl-bypass · [source](../../codebase/frontend/index.html#L888) |
| Reset | Clear this local HSL selection and its adjustments. | fixed | codebase/frontend/index.html::#local-hsl-reset · [source](../../codebase/frontend/index.html#L888) |

### grade / local-adjustments / detail

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Texture · 2–10 px | Enhance or smooth fine 2–10 px detail inside the mask. | fixed | codebase/frontend/index.html::for=local-detail-texture-amount · [source](../../codebase/frontend/index.html#L893) |
| Clarity · 10–100 px | Add or soften 10–100 px shape contrast inside the mask. | fixed | codebase/frontend/index.html::for=local-detail-clarity-amount · [source](../../codebase/frontend/index.html#L894) |
| Sharpen | Crisp edges inside the mask. Judge sharpening at 100% zoom. | fixed | codebase/frontend/index.html::for=local-sharpen · [source](../../codebase/frontend/index.html#L896) |
| Sharpen options | Adjust the sharpening radius and edge threshold. | fixed | codebase/frontend/index.html:896 · [source](../../codebase/frontend/index.html#L896) |
| Radius | Width of sharpened edge halos in pixels. Judge at 100% zoom. | fixed | codebase/frontend/index.html::for=local-sharpen-radius · [source](../../codebase/frontend/index.html#L898) |
| Threshold | Minimum edge strength to sharpen. Higher protects smooth areas. | fixed | codebase/frontend/index.html::for=local-sharpen-threshold · [source](../../codebase/frontend/index.html#L899) |

### local adjustments ui

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| button.title | button.dataset.creationTitle | dynamic expression | codebase/frontend/local-adjustments-ui.js:516 · [source](../../codebase/frontend/local-adjustments-ui.js#L516) |
| input aria-label | Local adjustment name | name only (fallback candidate) | codebase/frontend/local-adjustments-ui.js:646 · [source](../../codebase/frontend/local-adjustments-ui.js#L646) |
| bypassButton aria-label | &#96;${enabled ? "Bypass" : "Show"} ${title}&#96; | dynamic expression | codebase/frontend/local-adjustments-ui.js:722 · [source](../../codebase/frontend/local-adjustments-ui.js#L722) |
| title — text used by dynamic tooltips | pending?.name &#124;&#124; (subMask ? &#96;Sub-mask ${subMaskRows(local.mask).findIndex((entry) =&gt; entry.id === subMask.id) + 1}&#96; : local.name) | dynamic supporting definition | codebase/frontend/local-adjustments-ui.js:706 · [source](../../codebase/frontend/local-adjustments-ui.js#L706) |
| bypassButton.title | &#96;${enabled ? "Bypass" : "Show"} ${title}&#96; | dynamic expression | codebase/frontend/local-adjustments-ui.js:724 · [source](../../codebase/frontend/local-adjustments-ui.js#L724) |
| menuButton aria-label | &#96;More actions for ${title}&#96; | dynamic expression | codebase/frontend/local-adjustments-ui.js:730 · [source](../../codebase/frontend/local-adjustments-ui.js#L730) |
| menuButton.title | &#96;More actions for ${title}&#96; | dynamic expression | codebase/frontend/local-adjustments-ui.js:734 · [source](../../codebase/frontend/local-adjustments-ui.js#L734) |
| menu aria-label | &#96;Actions for ${title}&#96; | dynamic expression | codebase/frontend/local-adjustments-ui.js:742 · [source](../../codebase/frontend/local-adjustments-ui.js#L742) |
| summary.title | count ? &#96;${count} modified controls&#96; : "Default" | dynamic expression | codebase/frontend/local-adjustments-ui.js:1104 · [source](../../codebase/frontend/local-adjustments-ui.js#L1104) |
| summary aria-label | summary.title | dynamic expression | codebase/frontend/local-adjustments-ui.js:1104::2 · [source](../../codebase/frontend/local-adjustments-ui.js#L1104) |

### mask controls

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| localMaskTips / hue_center | Center hue of the color selection, around the color wheel. | fixed (dynamic lookup) | codebase/frontend/mask-controls.js:610 · [source](../../codebase/frontend/mask-controls.js#L610) |
| localMaskTips / hue_width | Width of colors receiving full mask strength around the hue. | fixed (dynamic lookup) | codebase/frontend/mask-controls.js:611 · [source](../../codebase/frontend/mask-controls.js#L611) |
| localMaskTips / hue_smoothness | How gradually the selection fades into neighboring hues. | fixed (dynamic lookup) | codebase/frontend/mask-controls.js:612 · [source](../../codebase/frontend/mask-controls.js#L612) |
| localMaskTips / edge | Grow or shrink the hue mask boundary in pixels. | fixed (dynamic lookup) | codebase/frontend/mask-controls.js:613 · [source](../../codebase/frontend/mask-controls.js#L613) |
| localMaskTips / edge_feather | Fade the hue mask softly into nearby unselected colors and grays. | fixed (dynamic lookup) | codebase/frontend/mask-controls.js:614 · [source](../../codebase/frontend/mask-controls.js#L614) |
| localMaskTips / edge_detail | Smooth across texture or follow light and dark edges tightly. | fixed (dynamic lookup) | codebase/frontend/mask-controls.js:615 · [source](../../codebase/frontend/mask-controls.js#L615) |
| localMaskTips / saturation_floor | Raise to exclude grays and faint colors from the hue mask. | fixed (dynamic lookup) | codebase/frontend/mask-controls.js:616 · [source](../../codebase/frontend/mask-controls.js#L616) |
| localMaskTips / mask_opacity | Overall strength of this mask across the photo. | fixed (dynamic lookup) | codebase/frontend/mask-controls.js:617 · [source](../../codebase/frontend/mask-controls.js#L617) |
| localMaskTips / mask_feather | Smooth the finished mask edge softly across nearby pixels. | fixed (dynamic lookup) | codebase/frontend/mask-controls.js:618 · [source](../../codebase/frontend/mask-controls.js#L618) |
| localMaskTips / brush_radius | Brush width as a share of the photo. Use [ and ] to resize. | fixed (dynamic lookup) | codebase/frontend/mask-controls.js:619 · [source](../../codebase/frontend/mask-controls.js#L619) |
| localMaskTips / brush_hardness | Softness of each brush stroke edge. Higher values fade wider. | fixed (dynamic lookup) | codebase/frontend/mask-controls.js:620 · [source](../../codebase/frontend/mask-controls.js#L620) |
| localMaskTips / brush_flow | How quickly paint builds up as you pass over the same spot. | fixed (dynamic lookup) | codebase/frontend/mask-controls.js:621 · [source](../../codebase/frontend/mask-controls.js#L621) |
| localMaskTips / brush_opacity | Maximum mask strength a single stroke can reach. | fixed (dynamic lookup) | codebase/frontend/mask-controls.js:622 · [source](../../codebase/frontend/mask-controls.js#L622) |
| localMaskTips / mask_shift_edge | Expand or contract the painted mask edge before feathering. | fixed (dynamic lookup) | codebase/frontend/mask-controls.js:623 · [source](../../codebase/frontend/mask-controls.js#L623) |
| localMaskTips / feather_softness | Smooth the falloff between the path and its feather outline. | fixed (dynamic lookup) | codebase/frontend/mask-controls.js:624 · [source](../../codebase/frontend/mask-controls.js#L624) |
| localMaskTips / gradient_fan | Bow the gradient fade into a curve in either direction. | fixed (dynamic lookup) | codebase/frontend/mask-controls.js:625 · [source](../../codebase/frontend/mask-controls.js#L625) |
| paintErase aria-label | Brush operation | name only (fallback candidate) | codebase/frontend/mask-controls.js:48 · [source](../../codebase/frontend/mask-controls.js#L48) |
| modeSwitch aria-label | Path boundary to edit | name only (fallback candidate) | codebase/frontend/mask-controls.js:108 · [source](../../codebase/frontend/mask-controls.js#L108) |
| nodeModes aria-label | Selected node profile | name only (fallback candidate) | codebase/frontend/mask-controls.js:147 · [source](../../codebase/frontend/mask-controls.js#L147) |
| button.title | nodeType === "sharp" ? "Retract handles and make a sharp corner" : "Create a continuous smooth tangent" | dynamic expression | codebase/frontend/mask-controls.js:155 · [source](../../codebase/frontend/mask-controls.js#L155) |
| heading.dataset.tooltip | Move the outer feather outline away from or closer to the path. | fixed | codebase/frontend/mask-controls.js:217 · [source](../../codebase/frontend/mask-controls.js#L217) |
| presetGrid aria-label | False-color luminance ranges | name only (fallback candidate) | codebase/frontend/mask-controls.js:291 · [source](../../codebase/frontend/mask-controls.js#L291) |
| input aria-label | labels[index] | dynamic expression | codebase/frontend/mask-controls.js:315 · [source](../../codebase/frontend/mask-controls.js#L315) |
| labels — text used by dynamic tooltips | ["Lower reference-nit edge", "Upper reference-nit edge"] | dynamic supporting definition | codebase/frontend/mask-controls.js:310 · [source](../../codebase/frontend/mask-controls.js#L310) |
| input.dataset.tooltip | Set the scene brightness range. Samples and presets reset refinement. | fixed | codebase/frontend/mask-controls.js:316 · [source](../../codebase/frontend/mask-controls.js#L316) |
| output.title | label | dynamic expression; name/status supplied at runtime | codebase/frontend/mask-controls.js:339 · [source](../../codebase/frontend/mask-controls.js#L339) |
| input aria-label | label | dynamic expression; name/status supplied at runtime | codebase/frontend/mask-controls.js:365 · [source](../../codebase/frontend/mask-controls.js#L365) |
| input.dataset.tooltip | Narrow the selected brightness band inside the reference range. | fixed | codebase/frontend/mask-controls.js:366 · [source](../../codebase/frontend/mask-controls.js#L366) |
| output.title | label | dynamic expression; name/status supplied at runtime | codebase/frontend/mask-controls.js:393 · [source](../../codebase/frontend/mask-controls.js#L393) |
| title.dataset.tooltip | Limit this gradient mask to a chosen scene brightness range. | fixed | codebase/frontend/mask-controls.js:511 · [source](../../codebase/frontend/mask-controls.js#L511) |
| input aria-label | handleLabels[index] | dynamic expression | codebase/frontend/mask-controls.js:543 · [source](../../codebase/frontend/mask-controls.js#L543) |
| handleLabels — text used by dynamic tooltips | ["Dark fade", "Dark full", "Light full", "Light fade"] | dynamic supporting definition | codebase/frontend/mask-controls.js:526 · [source](../../codebase/frontend/mask-controls.js#L526) |
| input.dataset.tooltip | &#96;${handleLabels[index]} · ${title.dataset.tooltip}&#96; | dynamic expression | codebase/frontend/mask-controls.js:544 · [source](../../codebase/frontend/mask-controls.js#L544) |
| output.title | label | dynamic expression; name/status supplied at runtime | codebase/frontend/mask-controls.js:565 · [source](../../codebase/frontend/mask-controls.js#L565) |
| input aria-label | labelText | dynamic expression; name/status supplied at runtime | codebase/frontend/mask-controls.js:639 · [source](../../codebase/frontend/mask-controls.js#L639) |
| heading.dataset.tooltip | options.disabled ? (leaf.type === "hue_range" ? "Sample a colour in the photo first." : "Paint a stroke before adjusting the mask.") : localMaskTips[name] | dynamic expression | codebase/frontend/mask-controls.js:640 · [source](../../codebase/frontend/mask-controls.js#L640) |
| Foldout title | note | dynamic expression | codebase/frontend/mask-controls.js:604 · [source](../../codebase/frontend/mask-controls.js#L604) |

### mask overlay

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| legend aria-label | Mask comparison colors | name only (fallback candidate) | codebase/frontend/mask-overlay.js:4 · [source](../../codebase/frontend/mask-overlay.js#L4) |

## Grade → Retouch

### Retouch

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| New Inpaint repair | Inpaint · Paint over a spot to fill it with nearby texture. | fixed | codebase/frontend/index.html::#retouch-mode-inpaint · [source](../../codebase/frontend/index.html#L782) |
| New Heal repair | Heal · Blend sampled detail into the surrounding color and light. | fixed | codebase/frontend/index.html::#retouch-mode-heal · [source](../../codebase/frontend/index.html#L783) |
| New Clone repair | Clone · Copy pixels directly from a chosen source. | fixed | codebase/frontend/index.html::#retouch-mode-clone · [source](../../codebase/frontend/index.html#L784) |
| Set source | Click source, then paint to repair. Shift-click keeps the source. | fixed | codebase/frontend/index.html::#retouch-source-pick · [source](../../codebase/frontend/index.html#L786) |
| Opacity | Blend strength of the Heal or Clone repair over the original. | fixed | codebase/frontend/index.html::for=retouch-opacity · [source](../../codebase/frontend/index.html#L786) |
| Standard inpaintEdge feather · prototypePreserve original texture · prototypeReplace texture from donors · prototype | How Inpaint fills the spot. Prototype modes vary edge and texture blend. | fixed | codebase/frontend/index.html::#retouch-method · [source](../../codebase/frontend/index.html#L786) |
| Standard inpaint | Standard inpaint | name only (selected option, when clipped) | codebase/frontend/index.html:786 · [source](../../codebase/frontend/index.html#L786) |
| Edge feather · prototype | Edge feather · prototype | name only (selected option, when clipped) | codebase/frontend/index.html:786::2 · [source](../../codebase/frontend/index.html#L786) |
| Preserve original texture · prototype | Preserve original texture · prototype | name only (selected option, when clipped) | codebase/frontend/index.html:786::3 · [source](../../codebase/frontend/index.html#L786) |
| Replace texture from donors · prototype | Replace texture from donors · prototype | name only (selected option, when clipped) | codebase/frontend/index.html:786::4 · [source](../../codebase/frontend/index.html#L786) |
| Size · native px | Brush diameter in source pixels. Use [ and ] to resize. | fixed | codebase/frontend/index.html::for=retouch-size · [source](../../codebase/frontend/index.html#L788) |
| Hardness | Sharpness of the repair brush edge. Lower values blend more softly. | fixed | codebase/frontend/index.html::for=retouch-hardness · [source](../../codebase/frontend/index.html#L788) |
| Edge feather | Width of the soft outer transition on the repair edge. | fixed | codebase/frontend/index.html::for=retouch-feather · [source](../../codebase/frontend/index.html#L790) |
| Texture amount | Strength of original or donor texture blended into the repair. | fixed | codebase/frontend/index.html::for=retouch-texture · [source](../../codebase/frontend/index.html#L791) |
| Apply settings to selected repair | Update the selected saved repair using these brush settings. | fixed | codebase/frontend/index.html::#retouch-apply · [source](../../codebase/frontend/index.html#L793) |
| Cancel | Cancel the repair currently being computed. | fixed | codebase/frontend/index.html::#retouch-cancel · [source](../../codebase/frontend/index.html#L795) |

### retouch ui

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| toggle aria-label | &#96;${record.enabled ? "Hide" : "Show"} ${record.name}&#96; | dynamic expression | codebase/frontend/retouch-ui.js:203 · [source](../../codebase/frontend/retouch-ui.js#L203) |
| record — text used by dynamic tooltips | { id, name: &#96;Spot ${records.length+1}&#96;, enabled: true, recipe: retouchRecipe(points) } | dynamic supporting definition | codebase/frontend/retouch-ui.js:614 · [source](../../codebase/frontend/retouch-ui.js#L614) |
| retry.title | Try another repair | fixed | codebase/frontend/retouch-ui.js:211 · [source](../../codebase/frontend/retouch-ui.js#L211) |
| retry aria-label | &#96;Retry ${record.name}&#96; | dynamic expression | codebase/frontend/retouch-ui.js:212 · [source](../../codebase/frontend/retouch-ui.js#L212) |
| remove.title | Remove repair | fixed | codebase/frontend/retouch-ui.js:222 · [source](../../codebase/frontend/retouch-ui.js#L222) |
| remove aria-label | &#96;Remove ${record.name}&#96; | dynamic expression | codebase/frontend/retouch-ui.js:223 · [source](../../codebase/frontend/retouch-ui.js#L223) |

## Proof

### proof

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| HDR | Review the graded HDR rendition. Chromium Proof renders on this lane. | fixed | codebase/frontend/index.html:372 · [source](../../codebase/frontend/index.html#L372) |
| SDR | Review the SDR fallback. Chromium Proof pauses here and resumes on HDR. | fixed | codebase/frontend/index.html:373 · [source](../../codebase/frontend/index.html#L373) |
| Show Chromium proof | Renders the actual delivered file through this app's Chromium HDR pipeline. | fixed | codebase/frontend/index.html:375 · [source](../../codebase/frontend/index.html#L375) |
| Show Chromium proof | Show a temporary encoded file through Chromium's HDR viewer. | fixed | codebase/frontend/index.html::#chrome-proof-toggle · [source](../../codebase/frontend/index.html#L377) |
| Show Proof watermark | Labels the proof directly on the image. | fixed | codebase/frontend/index.html:379 · [source](../../codebase/frontend/index.html#L379) |
| Show Proof watermark | Mark the proof on screen. This label stays out of the export. | fixed | codebase/frontend/index.html::#chrome-proof-watermark-toggle · [source](../../codebase/frontend/index.html#L381) |
| JPEG Ultra HDR AVIF + gain map JPEG XL HDR | Delivery format for the temporary proof file. Does not save an export. | fixed | codebase/frontend/index.html::#chrome-proof-format · [source](../../codebase/frontend/index.html#L385) |
| JPEG Ultra HDR | JPEG Ultra HDR | name only (selected option, when clipped) | codebase/frontend/index.html:386 · [source](../../codebase/frontend/index.html#L386) |
| AVIF + gain map | AVIF + gain map | name only (selected option, when clipped) | codebase/frontend/index.html:387 · [source](../../codebase/frontend/index.html#L387) |
| JPEG XL HDR | JPEG XL HDR | name only (selected option, when clipped) | codebase/frontend/index.html:388 · [source](../../codebase/frontend/index.html#L388) |
| Proof size Reduced · 1,200 px Full size · export resolution | Reduced builds from a downscaled source. Full size uses the export resolution and finishing settings. | fixed | codebase/frontend/index.html:391 · [source](../../codebase/frontend/index.html#L391) |
| Reduced · 1,200 px Full size · export resolution | Reduced checks tone and color fast. Full adds export resize and sharpening. | fixed | codebase/frontend/index.html::#chrome-proof-size · [source](../../codebase/frontend/index.html#L392) |
| Reduced · 1,200 px | Reduced · 1,200 px | name only (selected option, when clipped) | codebase/frontend/index.html:393 · [source](../../codebase/frontend/index.html#L393) |
| Full size · export resolution | Full size · export resolution | name only (selected option, when clipped) | codebase/frontend/index.html:394 · [source](../../codebase/frontend/index.html#L394) |
| Auto | Show the encoded file as Chromium adapts it to this display. | fixed | codebase/frontend/index.html:399 · [source](../../codebase/frontend/index.html#L399) |
| Force SDR | Show the SDR base of a gain map or limit HDR JPEG XL brightness. | fixed | codebase/frontend/index.html:400 · [source](../../codebase/frontend/index.html#L400) |
| Auto · current display 400 nits 600 nits 1,000 nits 2,000 nits 4,000 nits Full encoded range Custom | Simulated display headroom for review. Does not cap your export. | fixed | codebase/frontend/index.html::#chrome-proof-target · [source](../../codebase/frontend/index.html#L406) |
| Auto · current display | Auto · current display | name only (selected option, when clipped) | codebase/frontend/index.html:407 · [source](../../codebase/frontend/index.html#L407) |
| 400 nits | 400 nits | name only (selected option, when clipped) | codebase/frontend/index.html:408 · [source](../../codebase/frontend/index.html#L408) |
| 600 nits | 600 nits | name only (selected option, when clipped) | codebase/frontend/index.html:409 · [source](../../codebase/frontend/index.html#L409) |
| 1,000 nits | 1,000 nits | name only (selected option, when clipped) | codebase/frontend/index.html:410 · [source](../../codebase/frontend/index.html#L410) |
| 2,000 nits | 2,000 nits | name only (selected option, when clipped) | codebase/frontend/index.html:411 · [source](../../codebase/frontend/index.html#L411) |
| 4,000 nits | 4,000 nits | name only (selected option, when clipped) | codebase/frontend/index.html:412 · [source](../../codebase/frontend/index.html#L412) |
| Full encoded range | Full encoded range | name only (selected option, when clipped) | codebase/frontend/index.html:413 · [source](../../codebase/frontend/index.html#L413) |
| Custom | Custom | name only (selected option, when clipped) | codebase/frontend/index.html:414 · [source](../../codebase/frontend/index.html#L414) |
| chrome-proof-custom-nits | Custom display peak in nits for simulating viewer adaptation. | fixed | codebase/frontend/index.html::#chrome-proof-custom-nits · [source](../../codebase/frontend/index.html#L418) |
| Detecting… | Monitor whose reported peak is used when Target display peak is Auto. | fixed | codebase/frontend/index.html::#chrome-proof-display · [source](../../codebase/frontend/index.html#L421) |
| Detecting… | Detecting… | name only (selected option, when clipped) | codebase/frontend/index.html:421 · [source](../../codebase/frontend/index.html#L421) |
| Show simulation | Reconstructs the encoded file at the selected headroom only when requested. | fixed | codebase/frontend/index.html:424 · [source](../../codebase/frontend/index.html#L424) |
| Build proof | Encode a fresh temporary proof. Grading marks it stale until rebuilt. | fixed | codebase/frontend/index.html::#chrome-proof-refresh · [source](../../codebase/frontend/index.html#L426) |
| Open proof in browser | Open the temporary proof file in your external browser. | fixed | codebase/frontend/index.html::#open-proof-external · [source](../../codebase/frontend/index.html#L427) |

### proofing ui

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| els.viewerBranchNote.textContent | canShow ? &#96;${state.proofDirty ? "Stale Chromium Proof" : "Chromium Proof"} · ${proofSizeLabel()} · ${proofFormatLabel(state.proofArtifact.format)} · ${activeResult ? "Reconstructed preview" : proofPreviewLabel()} · scopes: authored HDR.&#96; : "Authored HDR · No proof preview shown." | dynamic expression | codebase/frontend/proofing-ui.js:499 · [source](../../codebase/frontend/proofing-ui.js#L499) |
| els.viewerBranchNote.textContent | branchCopy[state.currentView] | dynamic expression | codebase/frontend/proofing-ui.js:504 · [source](../../codebase/frontend/proofing-ui.js#L504) |

## Export

### export

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| AVIF + gain map | AVIF + gain map | name only (selected option, when clipped) | codebase/frontend/index.html:1617 · [source](../../codebase/frontend/index.html#L1617) |
| JPEG Ultra HDR | JPEG Ultra HDR | name only (selected option, when clipped) | codebase/frontend/index.html:1618 · [source](../../codebase/frontend/index.html#L1618) |
| JPEG XL HDR | JPEG XL HDR | name only (selected option, when clipped) | codebase/frontend/index.html:1619 · [source](../../codebase/frontend/index.html#L1619) |
| JPEG XL (SDR) | JPEG XL (SDR) | name only (selected option, when clipped) | codebase/frontend/index.html:1620 · [source](../../codebase/frontend/index.html#L1620) |
| PNG (SDR) | PNG (SDR) | name only (selected option, when clipped) | codebase/frontend/index.html:1621 · [source](../../codebase/frontend/index.html#L1621) |
| JPEG (SDR) | JPEG (SDR) | name only (selected option, when clipped) | codebase/frontend/index.html:1622 · [source](../../codebase/frontend/index.html#L1622) |
| Web Default Web Optimized Maximum Fidelity High fidelity JPEG XL Custom | Manual encoding changes switch the preset to Custom. | fixed | codebase/frontend/index.html::#export-preset · [source](../../codebase/frontend/index.html#L1628) |
| Web Default | Web Default | name only (selected option, when clipped) | codebase/frontend/index.html:1629 · [source](../../codebase/frontend/index.html#L1629) |
| Web Optimized | Web Optimized | name only (selected option, when clipped) | codebase/frontend/index.html:1630 · [source](../../codebase/frontend/index.html#L1630) |
| Maximum Fidelity | Maximum Fidelity | name only (selected option, when clipped) | codebase/frontend/index.html:1631 · [source](../../codebase/frontend/index.html#L1631) |
| High fidelity JPEG XL | High fidelity JPEG XL | name only (selected option, when clipped) | codebase/frontend/index.html:1632 · [source](../../codebase/frontend/index.html#L1632) |
| Custom | Custom | name only (selected option, when clipped) | codebase/frontend/index.html:1633 · [source](../../codebase/frontend/index.html#L1633) |
| Quality | Compression quality. Higher values keep more detail with larger files. | fixed | codebase/frontend/index.html::for=export-quality · [source](../../codebase/frontend/index.html#L1641) |
| High fidelity JPEG XL | Lossless 12-bit HDR or 8-bit SDR JPEG XL. Much larger files, no dithering. | fixed | codebase/frontend/index.html:1645 · [source](../../codebase/frontend/index.html#L1645) |
| 8-bit10-bit12-bit | Color precision of the AVIF base image. 10-bit balances quality and size. | fixed | codebase/frontend/index.html::#avif-bit-depth · [source](../../codebase/frontend/index.html#L1653) |
| 8-bit | 8-bit | name only (selected option, when clipped) | codebase/frontend/index.html:1653 · [source](../../codebase/frontend/index.html#L1653) |
| 10-bit | 10-bit | name only (selected option, when clipped) | codebase/frontend/index.html:1653::2 · [source](../../codebase/frontend/index.html#L1653) |
| 12-bit | 12-bit | name only (selected option, when clipped) | codebase/frontend/index.html:1653::3 · [source](../../codebase/frontend/index.html#L1653) |
| 4:2:04:2:24:4:4 | Color detail in the AVIF base. 4:4:4 keeps sharp colored edges and text. | fixed | codebase/frontend/index.html::#avif-chroma-subsampling · [source](../../codebase/frontend/index.html#L1656) |
| 4:2:0 | 4:2:0 | name only (selected option, when clipped) | codebase/frontend/index.html:1656 · [source](../../codebase/frontend/index.html#L1656) |
| 4:2:2 | 4:2:2 | name only (selected option, when clipped) | codebase/frontend/index.html:1656::2 · [source](../../codebase/frontend/index.html#L1656) |
| 4:4:4 | 4:4:4 | name only (selected option, when clipped) | codebase/frontend/index.html:1656::3 · [source](../../codebase/frontend/index.html#L1656) |
| Gain-map Quality | Compression quality of the HDR gain map. Keep high for smooth gradients. | fixed | codebase/frontend/index.html::for=avif-gain-map-quality · [source](../../codebase/frontend/index.html#L1659) |
| HalfFull | Full keeps sharpest HDR edges. Half cuts file size substantially. | fixed | codebase/frontend/index.html::#avif-gain-map-scale · [source](../../codebase/frontend/index.html#L1663) |
| Half | Half | name only (selected option, when clipped) | codebase/frontend/index.html:1663 · [source](../../codebase/frontend/index.html#L1663) |
| Full | Full | name only (selected option, when clipped) | codebase/frontend/index.html:1663::2 · [source](../../codebase/frontend/index.html#L1663) |
| Gain-map Quality | Compression quality of the HDR gain map. Keep high for smooth gradients. | fixed | codebase/frontend/index.html::for=jpeg-gain-map-quality · [source](../../codebase/frontend/index.html#L1668) |
| FullHalf | Full keeps sharpest HDR edges. Half reduces size with softer transitions. | fixed | codebase/frontend/index.html::#jpeg-gain-map-scale · [source](../../codebase/frontend/index.html#L1672) |
| Full | Full | name only (selected option, when clipped) | codebase/frontend/index.html:1672 · [source](../../codebase/frontend/index.html#L1672) |
| Half | Half | name only (selected option, when clipped) | codebase/frontend/index.html:1672::2 · [source](../../codebase/frontend/index.html#L1672) |
| 4:2:04:2:24:4:4 | Color detail of the SDR base JPEG. 4:4:4 keeps sharp colored edges. | fixed | codebase/frontend/index.html::#jpeg-ultrahdr-chroma-subsampling · [source](../../codebase/frontend/index.html#L1675) |
| 4:2:0 | 4:2:0 | name only (selected option, when clipped) | codebase/frontend/index.html:1675 · [source](../../codebase/frontend/index.html#L1675) |
| 4:2:2 | 4:2:2 | name only (selected option, when clipped) | codebase/frontend/index.html:1675::2 · [source](../../codebase/frontend/index.html#L1675) |
| 4:4:4 | 4:4:4 | name only (selected option, when clipped) | codebase/frontend/index.html:1675::3 · [source](../../codebase/frontend/index.html#L1675) |
| 4:2:04:2:24:4:4 | Color detail of the SDR JPEG. 4:4:4 keeps sharp colored edges and text. | fixed | codebase/frontend/index.html::#jpeg-chroma-subsampling · [source](../../codebase/frontend/index.html#L1679) |
| 4:2:0 | 4:2:0 | name only (selected option, when clipped) | codebase/frontend/index.html:1679 · [source](../../codebase/frontend/index.html#L1679) |
| 4:2:2 | 4:2:2 | name only (selected option, when clipped) | codebase/frontend/index.html:1679::2 · [source](../../codebase/frontend/index.html#L1679) |
| 4:4:4 | 4:4:4 | name only (selected option, when clipped) | codebase/frontend/index.html:1679::3 · [source](../../codebase/frontend/index.html#L1679) |
| 10-bit integer12-bit integer16-bit integer16-bit float32-bit float | Bit depth for HDR JPEG XL. 12-bit is standard, float for specialist use. | fixed | codebase/frontend/index.html::#jpegxl-precision · [source](../../codebase/frontend/index.html#L1682) |
| 10-bit integer | 10-bit integer | name only (selected option, when clipped) | codebase/frontend/index.html:1682 · [source](../../codebase/frontend/index.html#L1682) |
| 12-bit integer | 12-bit integer | name only (selected option, when clipped) | codebase/frontend/index.html:1682::2 · [source](../../codebase/frontend/index.html#L1682) |
| 16-bit integer | 16-bit integer | name only (selected option, when clipped) | codebase/frontend/index.html:1682::3 · [source](../../codebase/frontend/index.html#L1682) |
| 16-bit float | 16-bit float | name only (selected option, when clipped) | codebase/frontend/index.html:1682::4 · [source](../../codebase/frontend/index.html#L1682) |
| 32-bit float | 32-bit float | name only (selected option, when clipped) | codebase/frontend/index.html:1682::5 · [source](../../codebase/frontend/index.html#L1682) |
| 8-bit16-bit | 8-bit for standard web PNG, 16-bit for high-precision interchange. | fixed | codebase/frontend/index.html::#sdr-png-bit-depth · [source](../../codebase/frontend/index.html#L1686) |
| 8-bit | 8-bit | name only (selected option, when clipped) | codebase/frontend/index.html:1686 · [source](../../codebase/frontend/index.html#L1686) |
| 16-bit | 16-bit | name only (selected option, when clipped) | codebase/frontend/index.html:1686::2 · [source](../../codebase/frontend/index.html#L1686) |
| Auto | Auto | name only (selected option, when clipped) | codebase/frontend/index.html:1689 · [source](../../codebase/frontend/index.html#L1689) |
| Off | Off | name only (selected option, when clipped) | codebase/frontend/index.html:1689::2 · [source](../../codebase/frontend/index.html#L1689) |
| Subtle | Subtle | name only (selected option, when clipped) | codebase/frontend/index.html:1689::3 · [source](../../codebase/frontend/index.html#L1689) |
| None | None | name only (selected option, when clipped) | codebase/frontend/index.html:1693 · [source](../../codebase/frontend/index.html#L1693) |
| Copyright only | Copyright only | name only (selected option, when clipped) | codebase/frontend/index.html:1693::2 · [source](../../codebase/frontend/index.html#L1693) |
| All except location | All except location | name only (selected option, when clipped) | codebase/frontend/index.html:1693::3 · [source](../../codebase/frontend/index.html#L1693) |
| All including location | All including location | name only (selected option, when clipped) | codebase/frontend/index.html:1693::4 · [source](../../codebase/frontend/index.html#L1693) |
| export-metadata-title | Export title. Empty keeps source. Supports {filename}, {capture_date}. | fixed | codebase/frontend/index.html::#export-metadata-title · [source](../../codebase/frontend/index.html#L1696) |
| export-metadata-caption | Caption written to exported files. Empty keeps source metadata. | fixed | codebase/frontend/index.html::#export-metadata-caption · [source](../../codebase/frontend/index.html#L1697) |
| export-metadata-creator | Creator name written to exports. Empty keeps source metadata. | fixed | codebase/frontend/index.html::#export-metadata-creator · [source](../../codebase/frontend/index.html#L1698) |
| export-metadata-copyright | Copyright notice written to exports. Empty keeps source metadata. | fixed | codebase/frontend/index.html::#export-metadata-copyright · [source](../../codebase/frontend/index.html#L1699) |
| Strip GPS and location | Remove GPS coordinates and location tags from exported files. | fixed | codebase/frontend/index.html:1701 · [source](../../codebase/frontend/index.html#L1701) |
| Strip camera/lens serial numbers and owner name | Remove camera and lens serial numbers and owner name from exports. | fixed | codebase/frontend/index.html:1702 · [source](../../codebase/frontend/index.html#L1702) |
| Guarantee HDR peakTurn on to keep the decoded HDR file at or below the Highlight Compression target with no rounding allowance. When Highlight Compression is bypassed, this checks the codec ceiling instead. Turning it off still checks an active target with the normal 1% allowance. | Turn on to keep the decoded HDR file at or below the Highlight Compression target with no rounding allowance. When Highlight Compression is bypassed, this checks the codec ceiling instead. Turning it off still checks an active target with the normal 1% allowance. | fixed | codebase/frontend/index.html:1704 · [source](../../codebase/frontend/index.html#L1704) |
| Original (cropped)Long edgeFit within dimensions | Original (cropped) | fixed | codebase/frontend/index.html::#export-resize-mode · [source](../../codebase/frontend/index.html#L1712) |
| Original (cropped) | Original (cropped) | name only (selected option, when clipped) | codebase/frontend/index.html:1712 · [source](../../codebase/frontend/index.html#L1712) |
| Long edge | Long edge | name only (selected option, when clipped) | codebase/frontend/index.html:1712::2 · [source](../../codebase/frontend/index.html#L1712) |
| Fit within dimensions | Fit within dimensions | name only (selected option, when clipped) | codebase/frontend/index.html:1712::3 · [source](../../codebase/frontend/index.html#L1712) |
| export-long-edge | Target pixel length for the longest side, including any frame. | fixed | codebase/frontend/index.html::#export-long-edge · [source](../../codebase/frontend/index.html#L1714) |
| export-width | Maximum exported canvas width in pixels, including any frame. | fixed | codebase/frontend/index.html::#export-width · [source](../../codebase/frontend/index.html#L1715) |
| export-height | Maximum exported canvas height in pixels, including any frame. | fixed | codebase/frontend/index.html::#export-height · [source](../../codebase/frontend/index.html#L1715) |
| Export with frame | Include the photo's Frame and Border in exported dimensions. | fixed | codebase/frontend/index.html:1716 · [source](../../codebase/frontend/index.html#L1716) |
| Prevent enlargement | Avoid scaling smaller photos up beyond their cropped pixel size. | fixed | codebase/frontend/index.html:1718 · [source](../../codebase/frontend/index.html#L1718) |
| OffSubtleStandardStrong | Edge-aware sharpening applied after resizing. Inspect exports at 100%. | fixed | codebase/frontend/index.html::#export-sharpening · [source](../../codebase/frontend/index.html#L1720) |
| Off | Off | name only (selected option, when clipped) | codebase/frontend/index.html:1720 · [source](../../codebase/frontend/index.html#L1720) |
| Subtle | Subtle | name only (selected option, when clipped) | codebase/frontend/index.html:1720::2 · [source](../../codebase/frontend/index.html#L1720) |
| Standard | Standard | name only (selected option, when clipped) | codebase/frontend/index.html:1720::3 · [source](../../codebase/frontend/index.html#L1720) |
| Strong | Strong | name only (selected option, when clipped) | codebase/frontend/index.html:1720::4 · [source](../../codebase/frontend/index.html#L1720) |
| OffText in both renditionsGain-map test: HDR / SDR | Off, text on both renditions, or HDR/SDR gain-map test label. | fixed | codebase/frontend/index.html::#export-watermark-mode · [source](../../codebase/frontend/index.html#L1726) |
| Off | Off | name only (selected option, when clipped) | codebase/frontend/index.html:1726 · [source](../../codebase/frontend/index.html#L1726) |
| Text in both renditions | Text in both renditions | name only (selected option, when clipped) | codebase/frontend/index.html:1726::2 · [source](../../codebase/frontend/index.html#L1726) |
| Gain-map test: HDR / SDR | Gain-map test: HDR / SDR | name only (selected option, when clipped) | codebase/frontend/index.html:1726::3 · [source](../../codebase/frontend/index.html#L1726) |
| export-watermark-text | Add one line of text to the export and its proof. | fixed | codebase/frontend/index.html::#export-watermark-text · [source](../../codebase/frontend/index.html#L1727) |
| Bottom rightBottom leftTop rightTop left | Corner where the watermark sits on the exported image. | fixed | codebase/frontend/index.html::#export-watermark-position · [source](../../codebase/frontend/index.html#L1728) |
| Bottom right | Bottom right | name only (selected option, when clipped) | codebase/frontend/index.html:1728 · [source](../../codebase/frontend/index.html#L1728) |
| Bottom left | Bottom left | name only (selected option, when clipped) | codebase/frontend/index.html:1728::2 · [source](../../codebase/frontend/index.html#L1728) |
| Top right | Top right | name only (selected option, when clipped) | codebase/frontend/index.html:1728::3 · [source](../../codebase/frontend/index.html#L1728) |
| Top left | Top left | name only (selected option, when clipped) | codebase/frontend/index.html:1728::4 · [source](../../codebase/frontend/index.html#L1728) |
| export-watermark-size | Watermark text height as a percentage of the output short edge. | fixed | codebase/frontend/index.html::#export-watermark-size · [source](../../codebase/frontend/index.html#L1729) |
| export-watermark-opacity | Watermark visibility. Use 100% for a clean HDR/SDR gain-map test. | fixed | codebase/frontend/index.html::#export-watermark-opacity · [source](../../codebase/frontend/index.html#L1729) |
| Browse | Choose the destination folder for exported files. | fixed | codebase/frontend/index.html::#export-directory-browse · [source](../../codebase/frontend/index.html#L1739) |
| Copy path | Copy the saved export file path to the clipboard. | fixed | codebase/frontend/index.html::#copy-export-path · [source](../../codebase/frontend/index.html#L1747) |
| Reveal | Show the exported file in your system file manager. | fixed | codebase/frontend/index.html::#reveal-export-path · [source](../../codebase/frontend/index.html#L1748) |
| Open | Open the exported file in your default viewer. | fixed | codebase/frontend/index.html::#open-export-path · [source](../../codebase/frontend/index.html#L1749) |

### batch export

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| batchActionTips / Add Library selection | Add currently selected Library photos to this export batch. | fixed (dynamic lookup) | codebase/frontend/batch-export.js:463 · [source](../../codebase/frontend/batch-export.js#L463) |
| batchActionTips / Select all | Select every photo in the batch list. | fixed (dynamic lookup) | codebase/frontend/batch-export.js:464 · [source](../../codebase/frontend/batch-export.js#L464) |
| batchActionTips / Remove | Remove selected photos from the batch list. Keeps files on disk. | fixed (dynamic lookup) | codebase/frontend/batch-export.js:465 · [source](../../codebase/frontend/batch-export.js#L465) |
| batchActionTips / Clear | Clear the batch list. Photos and grades on disk stay untouched. | fixed (dynamic lookup) | codebase/frontend/batch-export.js:466 · [source](../../codebase/frontend/batch-export.js#L466) |
| batchActionTips / pause | Pause or resume the active batch export. | fixed (dynamic lookup) | codebase/frontend/batch-export.js:467 · [source](../../codebase/frontend/batch-export.js#L467) |
| batchActionTips / cancel | Cancel remaining exports. Already finished files stay saved. | fixed (dynamic lookup) | codebase/frontend/batch-export.js:468 · [source](../../codebase/frontend/batch-export.js#L468) |
| batchActionTips / reveal | Show exported files in your system file manager. | fixed (dynamic lookup) | codebase/frontend/batch-export.js:469 · [source](../../codebase/frontend/batch-export.js#L469) |
| element.dataset.tooltip | text | dynamic expression | codebase/frontend/batch-export.js:7 · [source](../../codebase/frontend/batch-export.js#L7) |
| b aria-label | label | dynamic expression; name/status supplied at runtime | codebase/frontend/batch-export.js:58 · [source](../../codebase/frontend/batch-export.js#L58) |
| label — text used by dynamic tooltips | failed?"Failed":active?(model.job.stage&#124;&#124;"Exporting…"):skipped?&#96;${skipped} skipped&#96;:results.length?"Done":"" | dynamic supporting definition | codebase/frontend/batch-export.js:161 · [source](../../codebase/frontend/batch-export.js#L161) |
| model — text used by dynamic tooltips | {paths:[],photos:[],presets:[],draft:null,saved:null,version:0,job:null,starting:false,selected:new Set(),directory:"",grant:null,anchor:0,closedJob:null} | dynamic supporting definition | codebase/frontend/batch-export.js:3 · [source](../../codebase/frontend/batch-export.js#L3) |
| job — text used by dynamic tooltips | await api(&#96;/api/batch-export/${id}&#96;, {action}) | dynamic supporting definition | codebase/frontend/batch-export.js:305 · [source](../../codebase/frontend/batch-export.js#L305) |
| skipped — text used by dynamic tooltips | results.filter(r=&gt;r.outcome==="skipped").length | dynamic supporting definition | codebase/frontend/batch-export.js:160 · [source](../../codebase/frontend/batch-export.js#L160) |
| results — text used by dynamic tooltips | node("ul") | dynamic supporting definition | codebase/frontend/batch-export.js:481 · [source](../../codebase/frontend/batch-export.js#L481) |
| b.title | label | dynamic expression; name/status supplied at runtime | codebase/frontend/batch-export.js:58::2 · [source](../../codebase/frontend/batch-export.js#L58) |
| patternHelp.dataset.tooltip | $("batch-example").textContent | dynamic expression | codebase/frontend/batch-export.js:107 · [source](../../codebase/frontend/batch-export.js#L107) |
| meter aria-label | &#96;Export progress for ${p.name}&#96; | dynamic expression | codebase/frontend/batch-export.js:163 · [source](../../codebase/frontend/batch-export.js#L163) |
| name — text used by dynamic tooltips | node("input") | dynamic supporting definition | codebase/frontend/batch-export.js:400 · [source](../../codebase/frontend/batch-export.js#L400) |
| firstChild aria-label | error.message | dynamic expression | codebase/frontend/batch-export.js:213 · [source](../../codebase/frontend/batch-export.js#L213) |
| .title | model.directory | dynamic expression | codebase/frontend/batch-export.js:233 · [source](../../codebase/frontend/batch-export.js#L233) |
| .title | model.directory | dynamic expression | codebase/frontend/batch-export.js:240 · [source](../../codebase/frontend/batch-export.js#L240) |
| .title | model.directory | dynamic expression | codebase/frontend/batch-export.js:243 · [source](../../codebase/frontend/batch-export.js#L243) |
| select aria-label | Export preset | name only (fallback candidate) | codebase/frontend/batch-export.js:331 · [source](../../codebase/frontend/batch-export.js#L331) |
| destination aria-label | Destination folder | name only (fallback candidate) | codebase/frontend/batch-export.js:340 · [source](../../codebase/frontend/batch-export.js#L340) |
| collapse aria-label | collapsed?"Expand export presets":"Collapse export presets" | dynamic expression | codebase/frontend/batch-export.js:393 · [source](../../codebase/frontend/batch-export.js#L393) |
| collapsed — text used by dynamic tooltips | document.body.classList.toggle("batch-presets-collapsed") | dynamic supporting definition | codebase/frontend/batch-export.js:391 · [source](../../codebase/frontend/batch-export.js#L391) |
| collapse.title | collapsed?"Expand export presets":"Collapse export presets" | dynamic expression | codebase/frontend/batch-export.js:394 · [source](../../codebase/frontend/batch-export.js#L394) |
| collapse aria-label | Collapse export presets | name only (fallback candidate) | codebase/frontend/batch-export.js:398 · [source](../../codebase/frontend/batch-export.js#L398) |
| collapse.title | Collapse export presets | fixed | codebase/frontend/batch-export.js:398::2 · [source](../../codebase/frontend/batch-export.js#L398) |
| select aria-label | Output version | name only (fallback candidate) | codebase/frontend/batch-export.js:407 · [source](../../codebase/frontend/batch-export.js#L407) |
| select.dataset.tooltip | Choose which output version to edit. Export writes all versions. | fixed | codebase/frontend/batch-export.js:408 · [source](../../codebase/frontend/batch-export.js#L408) |
| exportFormat aria-label | Format | name only (fallback candidate) | codebase/frontend/batch-export.js:414 · [source](../../codebase/frontend/batch-export.js#L414) |
| exportPreset aria-label | Quality profile | name only (fallback candidate) | codebase/frontend/batch-export.js:414::2 · [source](../../codebase/frontend/batch-export.js#L414) |
| resizeField.firstElementChild.dataset.tooltip | Keep cropped size, set longest edge, or fit within width and height. | fixed | codebase/frontend/batch-export.js:417 · [source](../../codebase/frontend/batch-export.js#L417) |
| input aria-label | &#96;${label} in pixels&#96; | dynamic expression | codebase/frontend/batch-export.js:422 · [source](../../codebase/frontend/batch-export.js#L422) |
| pattern aria-label | File name pattern | name only (fallback candidate) | codebase/frontend/batch-export.js:438 · [source](../../codebase/frontend/batch-export.js#L438) |
| pattern.dataset.tooltip | Filename template for this version. Hover the label for a live example. | fixed | codebase/frontend/batch-export.js:439 · [source](../../codebase/frontend/batch-export.js#L439) |
| tokens aria-label | Insert filename token | name only (fallback candidate) | codebase/frontend/batch-export.js:440 · [source](../../codebase/frontend/batch-export.js#L440) |
| tokens.dataset.tooltip | Insert a photo detail or sequence number into the file name. | fixed | codebase/frontend/batch-export.js:441 · [source](../../codebase/frontend/batch-export.js#L441) |
| white.dataset.tooltip | Keep each photo's saved HDR reference white or override for this version. | fixed | codebase/frontend/batch-export.js:451 · [source](../../codebase/frontend/batch-export.js#L451) |
| subfolder.dataset.tooltip | Optional subfolder inside the destination for this output version. | fixed | codebase/frontend/batch-export.js:453 · [source](../../codebase/frontend/batch-export.js#L453) |
| dest aria-label | Destination folder | name only (fallback candidate) | codebase/frontend/batch-export.js:455 · [source](../../codebase/frontend/batch-export.js#L455) |
| dest.title | dest.value | dynamic expression; name/status supplied at runtime | codebase/frontend/batch-export.js:455::2 · [source](../../codebase/frontend/batch-export.js#L455) |
| dest — text used by dynamic tooltips | node("input") | dynamic supporting definition | codebase/frontend/batch-export.js:455::3 · [source](../../codebase/frontend/batch-export.js#L455) |
| runButton.dataset.tooltip | Export every listed photo from saved edits only. SDR-only photos skip HDR versions. | fixed | codebase/frontend/batch-export.js:458 · [source](../../codebase/frontend/batch-export.js#L458) |
| b aria-label | kind==="grid"?"Grid":"Preview" | dynamic expression | codebase/frontend/batch-export.js:472 · [source](../../codebase/frontend/batch-export.js#L472) |
| b.title | kind==="grid"?"Grid":"Preview" | dynamic expression | codebase/frontend/batch-export.js:472::2 · [source](../../codebase/frontend/batch-export.js#L472) |
| b.title | batchActionTips[label] | dynamic expression | codebase/frontend/batch-export.js:473 · [source](../../codebase/frontend/batch-export.js#L473) |
| b aria-label | label | dynamic expression; name/status supplied at runtime | codebase/frontend/batch-export.js:473::2 · [source](../../codebase/frontend/batch-export.js#L473) |
| grid aria-label | Photos in this batch | name only (fallback candidate) | codebase/frontend/batch-export.js:475 · [source](../../codebase/frontend/batch-export.js#L475) |
| b.title | batchActionTips[id] | dynamic expression | codebase/frontend/batch-export.js:480 · [source](../../codebase/frontend/batch-export.js#L480) |
| meter aria-label | Overall export progress | name only (fallback candidate) | codebase/frontend/batch-export.js:481::2 · [source](../../codebase/frontend/batch-export.js#L481) |
| Export help | Choose which versions to export from each photo’s last saved grade. | fixed | codebase/frontend/batch-export.js:330 · [source](../../codebase/frontend/batch-export.js#L330) |
| Export help | Exported files go here. Each version may use its own subfolder. | fixed | codebase/frontend/batch-export.js:339 · [source](../../codebase/frontend/batch-export.js#L339) |
| Export help | Each output version creates a separate file from the same saved photo edits, with its own export settings (format, size and naming). Changes here affect only the selected version. Export creates all versions. | fixed | codebase/frontend/batch-export.js:410 · [source](../../codebase/frontend/batch-export.js#L410) |
| Export help | framingNote.textContent | dynamic expression | codebase/frontend/batch-export.js:428 · [source](../../codebase/frontend/batch-export.js#L428) |
| Export help | Filename preview | fixed | codebase/frontend/batch-export.js:444 · [source](../../codebase/frontend/batch-export.js#L444) |

### export ui

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| exportOptionTooltips / avifBitDepth / 8 | Smallest AVIF primary image; lower gradient precision. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:56 · [source](../../codebase/frontend/export-ui.js#L56) |
| exportOptionTooltips / avifBitDepth / 10 | Balanced AVIF precision for HDR publishing. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:57 · [source](../../codebase/frontend/export-ui.js#L57) |
| exportOptionTooltips / avifBitDepth / 12 | Highest available AVIF primary-image precision. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:58 · [source](../../codebase/frontend/export-ui.js#L58) |
| exportOptionTooltips / avifChromaSubsampling / 420 | Smallest primary image; suitable for most photographic content. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:61 · [source](../../codebase/frontend/export-ui.js#L61) |
| exportOptionTooltips / avifChromaSubsampling / 422 | Retains more horizontal color detail. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:62 · [source](../../codebase/frontend/export-ui.js#L62) |
| exportOptionTooltips / avifChromaSubsampling / 444 | Retains full color resolution for fine colored edges and text. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:63 · [source](../../codebase/frontend/export-ui.js#L63) |
| exportOptionTooltips / avifGainMapScale / full | Stores the gain map at full image resolution. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:66 · [source](../../codebase/frontend/export-ui.js#L66) |
| exportOptionTooltips / avifGainMapScale / half | Stores a half-resolution gain map to reduce delivery size. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:67 · [source](../../codebase/frontend/export-ui.js#L67) |
| exportOptionTooltips / jpegGainMapScale / full | Stores the gain map at full image resolution. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:70 · [source](../../codebase/frontend/export-ui.js#L70) |
| exportOptionTooltips / jpegGainMapScale / half | Stores a half-resolution gain map to reduce delivery size. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:71 · [source](../../codebase/frontend/export-ui.js#L71) |
| exportOptionTooltips / jpegUltrahdrChromaSubsampling / 420 | Smallest primary JPEG; suitable for most photographic content. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:74 · [source](../../codebase/frontend/export-ui.js#L74) |
| exportOptionTooltips / jpegUltrahdrChromaSubsampling / 422 | Retains more horizontal color detail. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:75 · [source](../../codebase/frontend/export-ui.js#L75) |
| exportOptionTooltips / jpegUltrahdrChromaSubsampling / 444 | Retains full color resolution for fine colored edges and text. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:76 · [source](../../codebase/frontend/export-ui.js#L76) |
| exportOptionTooltips / jpegChromaSubsampling / 420 | Smallest JPEG; suitable for most photographic content. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:79 · [source](../../codebase/frontend/export-ui.js#L79) |
| exportOptionTooltips / jpegChromaSubsampling / 422 | Retains more horizontal color detail. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:80 · [source](../../codebase/frontend/export-ui.js#L80) |
| exportOptionTooltips / jpegChromaSubsampling / 444 | Retains full color resolution for fine colored edges and text. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:81 · [source](../../codebase/frontend/export-ui.js#L81) |
| exportOptionTooltips / jpegxlPrecision / uint10 | Compact integer HDR precision. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:84 · [source](../../codebase/frontend/export-ui.js#L84) |
| exportOptionTooltips / jpegxlPrecision / uint12 | Balanced integer HDR precision. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:85 · [source](../../codebase/frontend/export-ui.js#L85) |
| exportOptionTooltips / jpegxlPrecision / uint16 | Highest practical integer precision. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:86 · [source](../../codebase/frontend/export-ui.js#L86) |
| exportOptionTooltips / jpegxlPrecision / float16 | Specialist half-float interchange. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:87 · [source](../../codebase/frontend/export-ui.js#L87) |
| exportOptionTooltips / jpegxlPrecision / float32 | Specialist full-float interchange with the largest files. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:88 · [source](../../codebase/frontend/export-ui.js#L88) |
| exportOptionTooltips / sdrPngBitDepth / 8 | Standard web-compatible PNG precision. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:91 · [source](../../codebase/frontend/export-ui.js#L91) |
| exportOptionTooltips / sdrPngBitDepth / 16 | High-precision PNG interchange. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:92 · [source](../../codebase/frontend/export-ui.js#L92) |
| exportOptionTooltips / exportDithering / auto | Applies deterministic signal-domain dither when exporting 8-bit output. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:95 · [source](../../codebase/frontend/export-ui.js#L95) |
| exportOptionTooltips / exportDithering / off | Disables export dithering. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:96 · [source](../../codebase/frontend/export-ui.js#L96) |
| exportOptionTooltips / exportDithering / subtle | Applies subtle signal-domain dither. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:97 · [source](../../codebase/frontend/export-ui.js#L97) |
| exportOptionTooltips / exportMetadataPolicy / none | Removes optional source metadata while retaining required color and HDR signaling. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:100 · [source](../../codebase/frontend/export-ui.js#L100) |
| exportOptionTooltips / exportMetadataPolicy / copyright | Preserves copyright metadata only. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:101 · [source](../../codebase/frontend/export-ui.js#L101) |
| exportOptionTooltips / exportMetadataPolicy / all_except_location | Preserves source metadata except location information. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:102 · [source](../../codebase/frontend/export-ui.js#L102) |
| exportOptionTooltips / exportMetadataPolicy / all_including_location | Preserves all supported source metadata, including possible GPS coordinates. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:103 · [source](../../codebase/frontend/export-ui.js#L103) |
| exportOptionTooltips / exportResizeMode / original | Keeps cropped photo pixels; adds the Frame and Border when included. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:106 · [source](../../codebase/frontend/export-ui.js#L106) |
| exportOptionTooltips / exportResizeMode / long_edge | Resizes the complete canvas, including any Frame and Border, by its longest edge. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:107 · [source](../../codebase/frontend/export-ui.js#L107) |
| exportOptionTooltips / exportResizeMode / fit | Fits the complete canvas, including any Frame and Border, within the width and height limits. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:108 · [source](../../codebase/frontend/export-ui.js#L108) |
| exportOptionTooltips / exportSharpening / off | No output sharpening. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:111 · [source](../../codebase/frontend/export-ui.js#L111) |
| exportOptionTooltips / exportSharpening / subtle | Light edge-aware sharpening after resize. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:112 · [source](../../codebase/frontend/export-ui.js#L112) |
| exportOptionTooltips / exportSharpening / standard | Moderate edge-aware sharpening after resize. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:113 · [source](../../codebase/frontend/export-ui.js#L113) |
| exportOptionTooltips / exportSharpening / strong | Strong edge-aware sharpening after resize. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:114 · [source](../../codebase/frontend/export-ui.js#L114) |
| exportFormatNotes / avif_gain_map | Efficient adaptive HDR for current Chromium browsers, with an SDR base for other decoders. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:46 · [source](../../codebase/frontend/export-ui.js#L46) |
| exportFormatNotes / jpeg_ultrahdr | Broad JPEG fallback with HDR in compatible viewers; recompression can remove the gain map. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:47 · [source](../../codebase/frontend/export-ui.js#L47) |
| exportFormatNotes / jpegxl_hdr | Direct Rec.2020 PQ HDR for specialist workflows; no SDR fallback and limited browser support. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:48 · [source](../../codebase/frontend/export-ui.js#L48) |
| exportFormatNotes / sdr_jpegxl | Compact SDR for JPEG XL-aware workflows; browser support remains uneven. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:49 · [source](../../codebase/frontend/export-ui.js#L49) |
| exportFormatNotes / sdr_png | Lossless SDR delivery with 8-bit web and 16-bit fidelity choices. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:50 · [source](../../codebase/frontend/export-ui.js#L50) |
| exportFormatNotes / sdr_jpeg | Conventional compact SDR JPEG, including very wide images up to 65,500 pixels. | fixed (dynamic lookup) | codebase/frontend/export-ui.js:51 · [source](../../codebase/frontend/export-ui.js#L51) |

## Dialogs and settings

### directory-browser / directory-browser-close

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Close | Close folder browser | name only (fallback) | codebase/frontend/index.html::#directory-browser-close · [source](../../codebase/frontend/index.html#L1761) |
| Close | Close folder browser | name only (fallback) | codebase/frontend/media-browser-standalone.html::#directory-browser-close · [source](../../codebase/frontend/media-browser-standalone.html#L17) |

### directory-browser / directory-browser-go

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Go | Open the folder path typed in the address box. | fixed | codebase/frontend/index.html::#directory-browser-go · [source](../../codebase/frontend/index.html#L1765) |
| Go | Open the folder path typed in the address box. | fixed | codebase/frontend/media-browser-standalone.html::#directory-browser-go · [source](../../codebase/frontend/media-browser-standalone.html#L21) |

### directory-browser / directory-browser-up

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Up | Move up to the parent folder. | fixed | codebase/frontend/index.html::#directory-browser-up · [source](../../codebase/frontend/index.html#L1766) |
| Up | Move up to the parent folder. | fixed | codebase/frontend/media-browser-standalone.html::#directory-browser-up · [source](../../codebase/frontend/media-browser-standalone.html#L22) |

### directory-browser / directory-browser-pin

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Pin as a location | Add this folder as a browsing shortcut. Does not add it to Library. | fixed | codebase/frontend/index.html::#directory-browser-pin · [source](../../codebase/frontend/index.html#L1767) |
| Pin as a location | Add this folder as a browsing shortcut. Does not add it to Library. | fixed | codebase/frontend/media-browser-standalone.html::#directory-browser-pin · [source](../../codebase/frontend/media-browser-standalone.html#L23) |

### directory-browser

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Resize Name column | Resize Name column | name only (fallback) | codebase/frontend/index.html:1779 · [source](../../codebase/frontend/index.html#L1779) |
| Resize Size column | Resize Size column | name only (fallback) | codebase/frontend/index.html:1783 · [source](../../codebase/frontend/index.html#L1783) |
| Resize Kind column | Resize Kind column | name only (fallback) | codebase/frontend/index.html:1787 · [source](../../codebase/frontend/index.html#L1787) |
| Resize Date Added column | Resize Date Added column | name only (fallback) | codebase/frontend/index.html:1791 · [source](../../codebase/frontend/index.html#L1791) |
| Resize preview panel | Resize preview panel | name only (fallback) | codebase/frontend/index.html:1796 · [source](../../codebase/frontend/index.html#L1796) |
| Resize Name column | Resize Name column | name only (fallback) | codebase/frontend/media-browser-standalone.html:35 · [source](../../codebase/frontend/media-browser-standalone.html#L35) |
| Resize Size column | Resize Size column | name only (fallback) | codebase/frontend/media-browser-standalone.html:39 · [source](../../codebase/frontend/media-browser-standalone.html#L39) |
| Resize Kind column | Resize Kind column | name only (fallback) | codebase/frontend/media-browser-standalone.html:43 · [source](../../codebase/frontend/media-browser-standalone.html#L43) |
| Resize Date Added column | Resize Date Added column | name only (fallback) | codebase/frontend/media-browser-standalone.html:47 · [source](../../codebase/frontend/media-browser-standalone.html#L47) |
| Resize preview panel | Resize preview panel | name only (fallback) | codebase/frontend/media-browser-standalone.html:52 · [source](../../codebase/frontend/media-browser-standalone.html#L52) |

### settings-dialog

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Close settings | Close | fixed | codebase/frontend/index.html::#settings-close · [source](../../codebase/frontend/index.html#L1817) |

### general

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| 203 nit · Standard 100 nit · Controlled workflow | Sets white reference for this project and new imports. Not an export cap. | fixed | codebase/frontend/index.html::#hdr-reference-white · [source](../../codebase/frontend/index.html#L1834) |
| 203 nit · Standard | 203 nit · Standard | name only (selected option, when clipped) | codebase/frontend/index.html:1835 · [source](../../codebase/frontend/index.html#L1835) |
| 100 nit · Controlled workflow | 100 nit · Controlled workflow | name only (selected option, when clipped) | codebase/frontend/index.html:1836 · [source](../../codebase/frontend/index.html#L1836) |
| Show Test Patterns in the Library | Show or hide the pinned Test Patterns folder. Hiding keeps its files. | fixed | codebase/frontend/index.html:1841 · [source](../../codebase/frontend/index.html#L1841) |

### performance

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Enabled | Save Library previews to disk cache. Turning off keeps existing cache. | fixed | codebase/frontend/index.html:1848 · [source](../../codebase/frontend/index.html#L1848) |
| 1 GB2 GB5 GB10 GB20 GB | Disk space limit for Library grid thumbnails. Oldest clear first. | fixed | codebase/frontend/index.html::#library-cache-thumbnail-limit · [source](../../codebase/frontend/index.html#L1850) |
| 1 GB | 1 GB | name only (selected option, when clipped) | codebase/frontend/index.html:1850 · [source](../../codebase/frontend/index.html#L1850) |
| 2 GB | 2 GB | name only (selected option, when clipped) | codebase/frontend/index.html:1850::2 · [source](../../codebase/frontend/index.html#L1850) |
| 5 GB | 5 GB | name only (selected option, when clipped) | codebase/frontend/index.html:1850::3 · [source](../../codebase/frontend/index.html#L1850) |
| 10 GB | 10 GB | name only (selected option, when clipped) | codebase/frontend/index.html:1850::4 · [source](../../codebase/frontend/index.html#L1850) |
| 20 GB | 20 GB | name only (selected option, when clipped) | codebase/frontend/index.html:1850::5 · [source](../../codebase/frontend/index.html#L1850) |
| 1 GB2 GB5 GB10 GB20 GB | Disk space limit for Single and 100% previews. Separate from thumbnails. | fixed | codebase/frontend/index.html::#library-cache-full_size-limit · [source](../../codebase/frontend/index.html#L1854) |
| 1 GB | 1 GB | name only (selected option, when clipped) | codebase/frontend/index.html:1854 · [source](../../codebase/frontend/index.html#L1854) |
| 2 GB | 2 GB | name only (selected option, when clipped) | codebase/frontend/index.html:1854::2 · [source](../../codebase/frontend/index.html#L1854) |
| 5 GB | 5 GB | name only (selected option, when clipped) | codebase/frontend/index.html:1854::3 · [source](../../codebase/frontend/index.html#L1854) |
| 10 GB | 10 GB | name only (selected option, when clipped) | codebase/frontend/index.html:1854::4 · [source](../../codebase/frontend/index.html#L1854) |
| 20 GB | 20 GB | name only (selected option, when clipped) | codebase/frontend/index.html:1854::5 · [source](../../codebase/frontend/index.html#L1854) |
| 1 GB2 GB5 GB10 GB20 GB | Disk space limit for stored graded previews. Separate from raw cache. | fixed | codebase/frontend/index.html::#library-cache-saved_grade-limit · [source](../../codebase/frontend/index.html#L1858) |
| 1 GB | 1 GB | name only (selected option, when clipped) | codebase/frontend/index.html:1858 · [source](../../codebase/frontend/index.html#L1858) |
| 2 GB | 2 GB | name only (selected option, when clipped) | codebase/frontend/index.html:1858::2 · [source](../../codebase/frontend/index.html#L1858) |
| 5 GB | 5 GB | name only (selected option, when clipped) | codebase/frontend/index.html:1858::3 · [source](../../codebase/frontend/index.html#L1858) |
| 10 GB | 10 GB | name only (selected option, when clipped) | codebase/frontend/index.html:1858::4 · [source](../../codebase/frontend/index.html#L1858) |
| 20 GB | 20 GB | name only (selected option, when clipped) | codebase/frontend/index.html:1858::5 · [source](../../codebase/frontend/index.html#L1858) |
| Change folder… | Move the Library disk cache to another folder. | fixed | codebase/frontend/index.html::#library-cache-change · [source](../../codebase/frontend/index.html#L1863) |
| Show in Explorer | Open the Library disk cache folder in your file manager. | fixed | codebase/frontend/index.html::#library-cache-reveal · [source](../../codebase/frontend/index.html#L1863) |
| Use portable cache | Switch Library cache back to the portable folder beside the app. | fixed | codebase/frontend/index.html::#library-cache-portable · [source](../../codebase/frontend/index.html#L1863) |
| Clear cache… | Delete cached thumbnails and previews. Photos and grades stay safe. | fixed | codebase/frontend/index.html::#library-cache-clear · [source](../../codebase/frontend/index.html#L1863) |
| Force CPU for export, Proof and stored Library previews | Force CPU for Export, Proof, and Library builds. Grade preview is separate. | fixed | codebase/frontend/index.html:1866 · [source](../../codebase/frontend/index.html#L1866) |
| Auto · Recommended GPU preferred CPU compatibility | Choose GPU or CPU for Grade preview only. Export quality is unchanged. | fixed | codebase/frontend/index.html::#settings-rendering-mode · [source](../../codebase/frontend/index.html#L1869) |
| Auto · Recommended | Auto · Recommended | name only (selected option, when clipped) | codebase/frontend/index.html:1870 · [source](../../codebase/frontend/index.html#L1870) |
| GPU preferred | GPU preferred | name only (selected option, when clipped) | codebase/frontend/index.html:1871 · [source](../../codebase/frontend/index.html#L1871) |
| CPU compatibility | CPU compatibility | name only (selected option, when clipped) | codebase/frontend/index.html:1872 · [source](../../codebase/frontend/index.html#L1872) |
| Faster dragging | For slower computers: shows a softer image while you drag, sharp again when you let go. Exports are unaffected. | fixed | codebase/frontend/index.html:1876 · [source](../../codebase/frontend/index.html#L1876) |
| settings-app-memory | Set how much system memory the app can use for photos and processing. | fixed | codebase/frontend/index.html::#settings-app-memory · [source](../../codebase/frontend/index.html#L1879) |
| Use default | Restore the automatic system RAM limit for this computer. | fixed | codebase/frontend/index.html::#settings-app-memory-default · [source](../../codebase/frontend/index.html#L1881) |
| Auto · up to half of your graphics card's memory 1 GiB 2 GiB 3 GiB 4 GiB 6 GiB 8 GiB 12 GiB Custom… | Set the graphics memory budget for Grade previews. | fixed | codebase/frontend/index.html::#settings-gpu-memory-limit · [source](../../codebase/frontend/index.html#L1884) |
| Auto · up to half of your graphics card's memory | Auto · up to half of your graphics card's memory | name only (selected option, when clipped) | codebase/frontend/index.html:1885 · [source](../../codebase/frontend/index.html#L1885) |
| 1 GiB | 1 GiB | name only (selected option, when clipped) | codebase/frontend/index.html:1886 · [source](../../codebase/frontend/index.html#L1886) |
| 2 GiB | 2 GiB | name only (selected option, when clipped) | codebase/frontend/index.html:1887 · [source](../../codebase/frontend/index.html#L1887) |
| 3 GiB | 3 GiB | name only (selected option, when clipped) | codebase/frontend/index.html:1888 · [source](../../codebase/frontend/index.html#L1888) |
| 4 GiB | 4 GiB | name only (selected option, when clipped) | codebase/frontend/index.html:1889 · [source](../../codebase/frontend/index.html#L1889) |
| 6 GiB | 6 GiB | name only (selected option, when clipped) | codebase/frontend/index.html:1890 · [source](../../codebase/frontend/index.html#L1890) |
| 8 GiB | 8 GiB | name only (selected option, when clipped) | codebase/frontend/index.html:1891 · [source](../../codebase/frontend/index.html#L1891) |
| 12 GiB | 12 GiB | name only (selected option, when clipped) | codebase/frontend/index.html:1892 · [source](../../codebase/frontend/index.html#L1892) |
| Custom… | Custom… | name only (selected option, when clipped) | codebase/frontend/index.html:1893 · [source](../../codebase/frontend/index.html#L1893) |
| settings-gpu-memory-custom | Custom graphics memory cap in GiB for Grade previews. | fixed | codebase/frontend/index.html::#settings-gpu-memory-custom · [source](../../codebase/frontend/index.html#L1897) |

### appearance

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| On hoverAlways | Show the Developed badge on Library thumbnails only on hover or always. | fixed | codebase/frontend/index.html::#settings-developed-badge · [source](../../codebase/frontend/index.html#L1908) |
| On hover | On hover | name only (selected option, when clipped) | codebase/frontend/index.html:1908 · [source](../../codebase/frontend/index.html#L1908) |
| Always | Always | name only (selected option, when clipped) | codebase/frontend/index.html:1908::2 · [source](../../codebase/frontend/index.html#L1908) |
| Custom accent colour | Pick a custom accent color for selection and modified controls. | fixed | codebase/frontend/index.html::#accent-custom-color · [source](../../codebase/frontend/index.html#L1919) |

### shortcuts

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Reset all | Restore every keyboard shortcut back to its default mapping. | fixed | codebase/frontend/index.html::#shortcuts-reset-all · [source](../../codebase/frontend/index.html#L1929) |
| Search shortcuts | Filter shortcuts by command or control name. | fixed | codebase/frontend/index.html::#shortcut-search · [source](../../codebase/frontend/index.html#L1932) |
| Shortcut presets… | Choose a saved keyboard shortcut layout to load. | fixed | codebase/frontend/index.html::#shortcut-preset · [source](../../codebase/frontend/index.html#L1933) |
| Shortcut presets… | Shortcut presets… | name only (selected option, when clipped) | codebase/frontend/index.html:1933 · [source](../../codebase/frontend/index.html#L1933) |
| Load | Activate the selected keyboard shortcut preset. | fixed | codebase/frontend/index.html::#shortcut-load-preset · [source](../../codebase/frontend/index.html#L1934) |
| Save preset | Save your current keyboard shortcuts as a reusable preset. | fixed | codebase/frontend/index.html::#shortcut-save-preset · [source](../../codebase/frontend/index.html#L1935) |

### diagnostics

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Auto · the budget decides Force Direct Force Tiled | Diagnostic. Auto lets the memory budget decide. Forcing Tiled always works. Forcing Direct is ignored when the budget cannot hold a whole-frame render, because a diagnostic switch must not override the memory guard. | fixed | codebase/frontend/index.html::#settings-execution-override · [source](../../codebase/frontend/index.html#L1944) |
| Auto · the budget decides | Auto · the budget decides | name only (selected option, when clipped) | codebase/frontend/index.html:1945 · [source](../../codebase/frontend/index.html#L1945) |
| Force Direct | Force Direct | name only (selected option, when clipped) | codebase/frontend/index.html:1946 · [source](../../codebase/frontend/index.html#L1946) |
| Force Tiled | Force Tiled | name only (selected option, when clipped) | codebase/frontend/index.html:1947 · [source](../../codebase/frontend/index.html#L1947) |
| Off · display driven 1K 2K 4K Full | Diagnostic. Force a fixed preview size. Leave Off for normal use. | fixed | codebase/frontend/index.html::#settings-preview-resolution · [source](../../codebase/frontend/index.html#L1952) |
| Off · display driven | Off · display driven | name only (selected option, when clipped) | codebase/frontend/index.html:1953 · [source](../../codebase/frontend/index.html#L1953) |
| 1K | 1K | name only (selected option, when clipped) | codebase/frontend/index.html:1954 · [source](../../codebase/frontend/index.html#L1954) |
| 2K | 2K | name only (selected option, when clipped) | codebase/frontend/index.html:1955 · [source](../../codebase/frontend/index.html#L1955) |
| 4K | 4K | name only (selected option, when clipped) | codebase/frontend/index.html:1956 · [source](../../codebase/frontend/index.html#L1956) |
| Full | Full | name only (selected option, when clipped) | codebase/frontend/index.html:1957 · [source](../../codebase/frontend/index.html#L1957) |
| Whole frame · refinement processes every tile Visible region · refinement processes what you see | When enabled, only the refinement pass is limited to the visible region: the tiles you can see are refined at full tier quality and the rest of the frame keeps the accepted image. Pan and zoom are never limited, so a newly exposed region always has complete pixels. | fixed | codebase/frontend/index.html::#settings-roi-preview · [source](../../codebase/frontend/index.html#L1962) |
| Whole frame · refinement processes every tile | Whole frame · refinement processes every tile | name only (selected option, when clipped) | codebase/frontend/index.html:1963 · [source](../../codebase/frontend/index.html#L1963) |
| Visible region · refinement processes what you see | Visible region · refinement processes what you see | name only (selected option, when clipped) | codebase/frontend/index.html:1964 · [source](../../codebase/frontend/index.html#L1964) |

### library dialogs

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| dialog aria-label | title | dynamic expression; name/status supplied at runtime | codebase/frontend/library-dialogs.js:9 · [source](../../codebase/frontend/library-dialogs.js#L9) |
| menu aria-label | label | dynamic expression; name/status supplied at runtime | codebase/frontend/library-dialogs.js:46 · [source](../../codebase/frontend/library-dialogs.js#L46) |
| label — text used by dynamic tooltips | make("label", "library-ask-field") | dynamic supporting definition | codebase/frontend/library-dialogs.js:14 · [source](../../codebase/frontend/library-dialogs.js#L14) |

### library folder picker

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| button.title | place.path | dynamic expression; name/status supplied at runtime | codebase/frontend/library-folder-picker.js:29 · [source](../../codebase/frontend/library-folder-picker.js#L29) |
| item.frame.title | Making a temporary thumbnail… | fixed | codebase/frontend/library-folder-picker.js:200 · [source](../../codebase/frontend/library-folder-picker.js#L200) |
| item.frame.title | error.message | dynamic expression | codebase/frontend/library-folder-picker.js:205 · [source](../../codebase/frontend/library-folder-picker.js#L205) |
| button.title | entry.path | dynamic expression; name/status supplied at runtime | codebase/frontend/library-folder-picker.js:210 · [source](../../codebase/frontend/library-folder-picker.js#L210) |

### media browser

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| directoryBrowserList aria-label | projectMode ? "Folders and HDR Finisher projects" : "Folders and supported images" | dynamic expression | codebase/frontend/media-browser.js:85 · [source](../../codebase/frontend/media-browser.js#L85) |
| projectMode — text used by dynamic tooltips | mode === "project_open" &#124;&#124; mode === "project_save" | dynamic supporting definition | codebase/frontend/media-browser.js:68 · [source](../../codebase/frontend/media-browser.js#L68) |
| mode — text used by dynamic tooltips | els.directoryBrowser.dataset.mode &#124;&#124; "source" | dynamic supporting definition | codebase/frontend/media-browser.js:676 · [source](../../codebase/frontend/media-browser.js#L676) |
| cell.title | value | dynamic expression | codebase/frontend/media-browser.js:159 · [source](../../codebase/frontend/media-browser.js#L159) |
| button aria-label | active ? &#96;Sort by ${button.textContent}, currently ${direction}&#96; : &#96;Sort by ${button.textContent}&#96; | dynamic expression | codebase/frontend/media-browser.js:196 · [source](../../codebase/frontend/media-browser.js#L196) |
| direction — text used by dynamic tooltips | active ? state.mediaBrowserSortDirection : "none" | dynamic supporting definition | codebase/frontend/media-browser.js:192 · [source](../../codebase/frontend/media-browser.js#L192) |
| state — text used by dynamic tooltips | { mediaBrowserGeneration: 0, mediaBrowserDirectoryReady: false, mediaPreviewGeneration: 0, mediaPreviewRequest: null, mediaPreviewObjectUrl: null, mediaBrowserEntries: [], mediaBrowserSortKey: "name", mediaBrowserSortDirection: "ascending", mediaBrowserColumnWidths: null, mediaBrowserColumnResize: null, mediaBrowserPreviewWidth: null, mediaBrowserPreviewResize: null, mediaBrowserResolver: null, } | dynamic supporting definition | codebase/frontend/media-browser.js:11 · [source](../../codebase/frontend/media-browser.js#L11) |
| button.title | entry.path | dynamic expression; name/status supplied at runtime | codebase/frontend/media-browser.js:360 · [source](../../codebase/frontend/media-browser.js#L360) |
| button aria-label | &#96;${entry.name}, file&#96; | dynamic expression | codebase/frontend/media-browser.js:411 · [source](../../codebase/frontend/media-browser.js#L411) |
| button.title | entry.available ? entry.path : "This saved location is currently unavailable" | dynamic expression | codebase/frontend/media-browser.js:483 · [source](../../codebase/frontend/media-browser.js#L483) |
| remove aria-label | &#96;Remove ${entry.name} from locations&#96; | dynamic expression | codebase/frontend/media-browser.js:488 · [source](../../codebase/frontend/media-browser.js#L488) |
| directoryBrowserPreviewFrame aria-label | Preview withheld because color interpretation is required | name only (fallback candidate) | codebase/frontend/media-browser.js:608 · [source](../../codebase/frontend/media-browser.js#L608) |

## Menus and window controls

### application shell

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| choose.title | choose.disabled ? "Folder preferences use native dialogs in the desktop app." : "" | dynamic expression | codebase/frontend/application-shell.js:597 · [source](../../codebase/frontend/application-shell.js#L597) |
| record.dataset.tooltip | Click, then press a new shortcut. Backspace or Delete clears it. Escape cancels. | fixed | codebase/frontend/application-shell.js:650 · [source](../../codebase/frontend/application-shell.js#L650) |
| record aria-label | &#96;Change shortcut for ${command.label}&#96; | dynamic expression | codebase/frontend/application-shell.js:652 · [source](../../codebase/frontend/application-shell.js#L652) |
| reset aria-label | &#96;Reset shortcut for ${command.label}&#96; | dynamic expression | codebase/frontend/application-shell.js:658 · [source](../../codebase/frontend/application-shell.js#L658) |

### desktop chrome

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| menuButton aria-label | Application menus | name only (fallback candidate) | codebase/frontend/desktop-chrome.js:36 · [source](../../codebase/frontend/desktop-chrome.js#L36) |
| maximize aria-label | maximized ? "Restore" : "Maximize" | dynamic expression | codebase/frontend/desktop-chrome.js:195 · [source](../../codebase/frontend/desktop-chrome.js#L195) |
| maximize.title | maximized ? "Restore" : "Maximize" | dynamic expression | codebase/frontend/desktop-chrome.js:196 · [source](../../codebase/frontend/desktop-chrome.js#L196) |

## Viewer, scopes and shared controls

### index

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Minimize | Minimize | fixed; name only | codebase/frontend/index.html:100 · [source](../../codebase/frontend/index.html#L100) |
| Maximize | Maximize | fixed; name only | codebase/frontend/index.html:101 · [source](../../codebase/frontend/index.html#L101) |
| Close | Close | fixed; name only | codebase/frontend/index.html:102 · [source](../../codebase/frontend/index.html#L102) |
| Autosave on | Autosave grades to the file beside each photo | fixed | codebase/frontend/index.html::#grade-autosave · [source](../../codebase/frontend/index.html#L119) |
| Open project | Open a saved HDR Finisher project file. | fixed | codebase/frontend/index.html::#project-open · [source](../../codebase/frontend/index.html#L120) |
| Save project | Save the active photo session and grade to a project file. | fixed | codebase/frontend/index.html::#project-save · [source](../../codebase/frontend/index.html#L122) |
| Settings | Settings | fixed; name only | codebase/frontend/index.html::#settings-open · [source](../../codebase/frontend/index.html#L123) |
| Help | Help | fixed; name only | codebase/frontend/index.html::#help-open · [source](../../codebase/frontend/index.html#L124) |
| Dismiss | Dismiss update notice | name only (fallback) | codebase/frontend/index.html::#update-notice-dismiss · [source](../../codebase/frontend/index.html#L132) |
| library-frame | Photo Library | fixed | codebase/frontend/index.html::#library-frame · [source](../../codebase/frontend/index.html#L136) |
| Collapse source metadata | Collapse metadata | fixed | codebase/frontend/index.html::#source-rail-expand · [source](../../codebase/frontend/index.html#L142) |
| No active image | No active image | fixed | codebase/frontend/index.html::#session-name-tooltip · [source](../../codebase/frontend/index.html#L149) |
| Save | Write pending edits to the grade file beside this photo. | fixed | codebase/frontend/index.html::#grade-save-now · [source](../../codebase/frontend/index.html#L153) |
| Revert to last saved | Discard unsaved edits and reload the last saved grade. | fixed | codebase/frontend/index.html::#grade-revert-saved · [source](../../codebase/frontend/index.html#L155) |
| Copy path | Copy this photo's full file path to the clipboard. | fixed | codebase/frontend/index.html::#copy-source-path · [source](../../codebase/frontend/index.html#L158) |
| Source interpretation | Set how color space and brightness curve are read for this file. | fixed | codebase/frontend/index.html::#source-settings-toggle · [source](../../codebase/frontend/index.html#L167) |
| Auto Detect Manual Override | Use Auto Detect unless you know the file's exact encoding. | fixed | codebase/frontend/index.html::#interpretation-mode · [source](../../codebase/frontend/index.html#L172) |
| Auto Detect | Auto Detect | name only (selected option, when clipped) | codebase/frontend/index.html:173 · [source](../../codebase/frontend/index.html#L173) |
| Manual Override | Manual Override | name only (selected option, when clipped) | codebase/frontend/index.html:174 · [source](../../codebase/frontend/index.html#L174) |
| Auto Scene-Linear sRGB / Rec.709 Scene-Linear Rec.2020 ACEScg Linear Display P3 Linear | Color space used by the source file. Guessing wrong shifts colors. | fixed | codebase/frontend/index.html::#interpretation-color-space · [source](../../codebase/frontend/index.html#L178) |
| Auto | Auto | name only (selected option, when clipped) | codebase/frontend/index.html:179 · [source](../../codebase/frontend/index.html#L179) |
| Scene-Linear sRGB / Rec.709 | Scene-Linear sRGB / Rec.709 | name only (selected option, when clipped) | codebase/frontend/index.html:180 · [source](../../codebase/frontend/index.html#L180) |
| Scene-Linear Rec.2020 | Scene-Linear Rec.2020 | name only (selected option, when clipped) | codebase/frontend/index.html:181 · [source](../../codebase/frontend/index.html#L181) |
| ACEScg Linear | ACEScg Linear | name only (selected option, when clipped) | codebase/frontend/index.html:182 · [source](../../codebase/frontend/index.html#L182) |
| Display P3 Linear | Display P3 Linear | name only (selected option, when clipped) | codebase/frontend/index.html:183 · [source](../../codebase/frontend/index.html#L183) |
| Auto Linear PQ HLG sRGB | Brightness curve used by the source file. Guessing wrong distorts tones. | fixed | codebase/frontend/index.html::#interpretation-transfer · [source](../../codebase/frontend/index.html#L187) |
| Auto | Auto | name only (selected option, when clipped) | codebase/frontend/index.html:188 · [source](../../codebase/frontend/index.html#L188) |
| Linear | Linear | name only (selected option, when clipped) | codebase/frontend/index.html:189 · [source](../../codebase/frontend/index.html#L189) |
| PQ | PQ | name only (selected option, when clipped) | codebase/frontend/index.html:190 · [source](../../codebase/frontend/index.html#L190) |
| HLG | HLG | name only (selected option, when clipped) | codebase/frontend/index.html:191 · [source](../../codebase/frontend/index.html#L191) |
| sRGB | sRGB | name only (selected option, when clipped) | codebase/frontend/index.html:192 · [source](../../codebase/frontend/index.html#L192) |
| 0.18 = diffuse white (scene-linear) 1.0 = diffuse white (Affinity) | Choose which value in the linear file represents reference white. | fixed | codebase/frontend/index.html::#interpretation-linear-reference · [source](../../codebase/frontend/index.html#L196) |
| 0.18 = diffuse white (scene-linear) | 0.18 = diffuse white (scene-linear) | name only (selected option, when clipped) | codebase/frontend/index.html:197 · [source](../../codebase/frontend/index.html#L197) |
| 1.0 = diffuse white (Affinity) | 1.0 = diffuse white (Affinity) | name only (selected option, when clipped) | codebase/frontend/index.html:198 · [source](../../codebase/frontend/index.html#L198) |
| Apply | Reload the photo using these color and brightness settings. | fixed | codebase/frontend/index.html::#apply-interpretation · [source](../../codebase/frontend/index.html#L203) |
| Reset to auto | Return color and brightness reading to automatic detection. | fixed | codebase/frontend/index.html::#reset-interpretation · [source](../../codebase/frontend/index.html#L204) |
| Metadata | Show camera, color, and file details read from this source. | fixed | codebase/frontend/index.html::#metadata-toggle · [source](../../codebase/frontend/index.html#L210) |
| Resize source rail | Resize source rail | name only (fallback) | codebase/frontend/index.html::#source-splitter · [source](../../codebase/frontend/index.html#L221) |
| Displays the active HDR grade or SDR fallback with current adjustments applied. Switch renditions in the Control Panel or use the layout buttons to view them side-by-side. | Displays the active HDR grade or SDR fallback with current adjustments applied. Switch renditions in the Control Panel or use the layout buttons to view them side-by-side. | fixed | codebase/frontend/index.html::#viewer-branch-note · [source](../../codebase/frontend/index.html#L239) |
| Single frame | Show one version. Assign a comparison key in Settings to tap to switch or hold to peek. | fixed | codebase/frontend/index.html::#compare-button · [source](../../codebase/frontend/index.html#L244) |
| Vertical split | Vertical split · HDR left, SDR right | fixed | codebase/frontend/index.html:247 · [source](../../codebase/frontend/index.html#L247) |
| Horizontal split | Horizontal split · HDR top, SDR bottom | fixed | codebase/frontend/index.html:250 · [source](../../codebase/frontend/index.html#L250) |
| Side-by-side horizontal | Side by side · HDR left, SDR right | fixed | codebase/frontend/index.html:253 · [source](../../codebase/frontend/index.html#L253) |
| Side-by-side vertical | Stacked · HDR top, SDR bottom | fixed | codebase/frontend/index.html:256 · [source](../../codebase/frontend/index.html#L256) |
| Toggle Scope Region (Shift+R) | Scope Region · draw a box to limit scopes · Shift+R | fixed | codebase/frontend/index.html::#scope-region-toggle · [source](../../codebase/frontend/index.html#L261) |
| &minus; | Zoom out | fixed | codebase/frontend/index.html::#zoom-out · [source](../../codebase/frontend/index.html#L273) |
| Zoom percentage | Enter a zoom percentage | fixed | codebase/frontend/index.html::#zoom-readout · [source](../../codebase/frontend/index.html#L274) |
| Zoom level | Zoom smoothly between Fit and magnified views. | fixed | codebase/frontend/index.html::#zoom-slider · [source](../../codebase/frontend/index.html#L275) |
| Zoom in | Zoom in | fixed; name only | codebase/frontend/index.html::#zoom-in · [source](../../codebase/frontend/index.html#L276) |
| Fit | Fit the whole photo in the viewer. | fixed | codebase/frontend/index.html::#zoom-fit · [source](../../codebase/frontend/index.html#L280) |
| 100% | Show one image pixel per screen pixel. | fixed | codebase/frontend/index.html::#zoom-actual · [source](../../codebase/frontend/index.html#L281) |
| Overlays | Overlays | fixed; name only | codebase/frontend/index.html::#overlay-toggle · [source](../../codebase/frontend/index.html#L284) |
| Frame | Add an exported mat frame and border around the photo. | fixed | codebase/frontend/index.html::#photo-frame-toggle · [source](../../codebase/frontend/index.html#L286) |
| Background | Neutral viewer surround behind the photo. Preview only, never exported. | fixed | codebase/frontend/index.html::#frame-toggle · [source](../../codebase/frontend/index.html#L287) |
| Off False Color Zebra | Show False Color brightness bands or Zebra highlights. Preview only. | fixed | codebase/frontend/index.html::#overlay-mode · [source](../../codebase/frontend/index.html#L295) |
| Off | Off | name only (selected option, when clipped) | codebase/frontend/index.html:296 · [source](../../codebase/frontend/index.html#L296) |
| False Color | False Color | name only (selected option, when clipped) | codebase/frontend/index.html:297 · [source](../../codebase/frontend/index.html#L297) |
| Zebra | Zebra | name only (selected option, when clipped) | codebase/frontend/index.html:298 · [source](../../codebase/frontend/index.html#L298) |
| Project HDR reference white Fixed 100 nit Fixed 203 nit | Reference white for False Color bands. Independent of the ceiling. | fixed | codebase/frontend/index.html::#false-color-band-anchor · [source](../../codebase/frontend/index.html#L302) |
| Project HDR reference white | Project HDR reference white | name only (selected option, when clipped) | codebase/frontend/index.html:303 · [source](../../codebase/frontend/index.html#L303) |
| Fixed 100 nit | Fixed 100 nit | name only (selected option, when clipped) | codebase/frontend/index.html:304 · [source](../../codebase/frontend/index.html#L304) |
| Fixed 203 nit | Fixed 203 nit | name only (selected option, when clipped) | codebase/frontend/index.html:305 · [source](../../codebase/frontend/index.html#L305) |
| 100 nit 1,000 nit 4,000 nit | Warning ceiling for False Color. Does not cap your grade or export. | fixed | codebase/frontend/index.html::#false-color-ceiling · [source](../../codebase/frontend/index.html#L309) |
| 100 nit | 100 nit | name only (selected option, when clipped) | codebase/frontend/index.html:310 · [source](../../codebase/frontend/index.html#L310) |
| 1,000 nit | 1,000 nit | name only (selected option, when clipped) | codebase/frontend/index.html:311 · [source](../../codebase/frontend/index.html#L311) |
| 4,000 nit | 4,000 nit | name only (selected option, when clipped) | codebase/frontend/index.html:312 · [source](../../codebase/frontend/index.html#L312) |
| Opacity | Blend strength of the False Color or Zebra overlay over the photo. | fixed | codebase/frontend/index.html::for=overlay-opacity · [source](../../codebase/frontend/index.html#L319) |
| Zebra threshold | Brightness level where Zebra stripes appear on the preview. | fixed | codebase/frontend/index.html::for=overlay-threshold · [source](../../codebase/frontend/index.html#L326) |
| Enable photo framing | Add a frame and border to the photo. Export can include them. | fixed | codebase/frontend/index.html:335 · [source](../../codebase/frontend/index.html#L335) |
| Show Frame | Show the outer exported frame around the photo. | fixed | codebase/frontend/index.html:338 · [source](../../codebase/frontend/index.html#L338) |
| Frame color | Pick the color of the outer exported frame. | fixed | codebase/frontend/index.html::#photo-frame-color · [source](../../codebase/frontend/index.html#L339) |
| photo-frame-value | Outer frame width in the selected units. Scales with export size. | fixed | codebase/frontend/index.html::#photo-frame-value · [source](../../codebase/frontend/index.html#L340) |
| %px (source) | Set frame width as % of cropped short side or source pixels. | fixed | codebase/frontend/index.html::#photo-frame-unit · [source](../../codebase/frontend/index.html#L341) |
| % | % | name only (selected option, when clipped) | codebase/frontend/index.html:341 · [source](../../codebase/frontend/index.html#L341) |
| px (source) | px (source) | name only (selected option, when clipped) | codebase/frontend/index.html:341::2 · [source](../../codebase/frontend/index.html#L341) |
| Frame thickness slider | Adjust outer frame width outside the cropped photo. | fixed | codebase/frontend/index.html::#photo-frame-slider · [source](../../codebase/frontend/index.html#L342) |
| Show Border | Show the inner border line between photo and frame. | fixed | codebase/frontend/index.html:345 · [source](../../codebase/frontend/index.html#L345) |
| Border color | Pick the color of the inner exported border. | fixed | codebase/frontend/index.html::#photo-border-color · [source](../../codebase/frontend/index.html#L346) |
| photo-border-value | Inner border width in the selected units. Scales with export size. | fixed | codebase/frontend/index.html::#photo-border-value · [source](../../codebase/frontend/index.html#L347) |
| %px (source) | Set border width as % of cropped short side or source pixels. | fixed | codebase/frontend/index.html::#photo-border-unit · [source](../../codebase/frontend/index.html#L348) |
| % | % | name only (selected option, when clipped) | codebase/frontend/index.html:348 · [source](../../codebase/frontend/index.html#L348) |
| px (source) | px (source) | name only (selected option, when clipped) | codebase/frontend/index.html:348::2 · [source](../../codebase/frontend/index.html#L348) |
| Border thickness slider | Adjust inner border width outside the cropped photo. | fixed | codebase/frontend/index.html::#photo-border-slider · [source](../../codebase/frontend/index.html#L349) |
| Pick a custom background color | Pick a custom viewer surround color. Preview only. | fixed | codebase/frontend/index.html::#frame-custom-swatch · [source](../../codebase/frontend/index.html#L362) |
| Custom background color hex value | Enter a 6-digit hex color for the viewer surround. | fixed | codebase/frontend/index.html::#frame-custom-hex · [source](../../codebase/frontend/index.html#L363) |
| button | Drag to move the area measured by the scopes. | fixed | codebase/frontend/index.html:448 · [source](../../codebase/frontend/index.html#L448) |
| Vignette center. Arrow keys move by one percent; Shift plus arrow moves by five percent. | Drag to move vignette center. Arrow keys nudge 1%, Shift+arrows 5%. | fixed | codebase/frontend/index.html::#vignette-center-handle · [source](../../codebase/frontend/index.html#L468) |
| Split divider | Drag to reveal more of either picture. | fixed | codebase/frontend/index.html:474 · [source](../../codebase/frontend/index.html#L474) |
| Choose image | Open a single photo directly in Grade. | fixed | codebase/frontend/index.html::#empty-import-button · [source](../../codebase/frontend/index.html#L486) |
| Navigator: pan using image overview | Click or drag to pan the image | fixed | codebase/frontend/index.html::#navigation-thumb · [source](../../codebase/frontend/index.html#L489) |
| span | Drag to move the Navigate window | fixed | codebase/frontend/index.html:490 · [source](../../codebase/frontend/index.html#L490) |
| Resize analysis dock | Resize analysis dock | name only (fallback) | codebase/frontend/index.html::#dock-splitter · [source](../../codebase/frontend/index.html#L495) |
| Resize grade rail | Resize grade rail | name only (fallback) | codebase/frontend/index.html::#grade-splitter · [source](../../codebase/frontend/index.html#L595) |
| help-search | Search the built-in HDR Finisher user guide. | fixed | codebase/frontend/index.html::#help-search · [source](../../codebase/frontend/index.html#L1982) |
| Feedback & bugs on GitHub | Open GitHub in your browser to share feedback or report a bug. | fixed | codebase/frontend/index.html::#help-github · [source](../../codebase/frontend/index.html#L1983) |
| Close help | Close | fixed | codebase/frontend/index.html::#help-close · [source](../../codebase/frontend/index.html#L1984) |
| Close presets | Close | fixed | codebase/frontend/index.html::#group-preset-close · [source](../../codebase/frontend/index.html#L1998) |
| group-preset-search | Filter presets for this adjustment group by name. | fixed | codebase/frontend/index.html::#group-preset-search · [source](../../codebase/frontend/index.html#L2003) |
| Import… | Import adjustment presets for this module from disk. | fixed | codebase/frontend/index.html::#group-preset-import · [source](../../codebase/frontend/index.html#L2007) |
| Export selected… | Export selected adjustment presets to share or back up. | fixed | codebase/frontend/index.html::#group-preset-export · [source](../../codebase/frontend/index.html#L2008) |
| group-preset-name | Name for saving this module's current settings as a preset. | fixed | codebase/frontend/index.html::#group-preset-name · [source](../../codebase/frontend/index.html#L2016) |
| Save current | Save only this module and rendition's settings as a preset. | fixed | codebase/frontend/index.html::#group-preset-save · [source](../../codebase/frontend/index.html#L2017) |

### analysis-dock

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Histogram Waveform Vectorscope Technical Diagnostics | Switch between visual scopes, Technical summary, and Diagnostics. | fixed | codebase/frontend/index.html::#scope-mode · [source](../../codebase/frontend/index.html#L511) |
| Histogram | Histogram | name only (selected option, when clipped) | codebase/frontend/index.html:512 · [source](../../codebase/frontend/index.html#L512) |
| Waveform | Waveform | name only (selected option, when clipped) | codebase/frontend/index.html:513 · [source](../../codebase/frontend/index.html#L513) |
| Vectorscope | Vectorscope | name only (selected option, when clipped) | codebase/frontend/index.html:514 · [source](../../codebase/frontend/index.html#L514) |
| Technical | Technical | name only (selected option, when clipped) | codebase/frontend/index.html:515 · [source](../../codebase/frontend/index.html#L515) |
| Diagnostics | Diagnostics | name only (selected option, when clipped) | codebase/frontend/index.html:516 · [source](../../codebase/frontend/index.html#L516) |
| Composite Luma RGB Parade | Show combined RGB, brightness alone, or separate RGB Parade channels. | fixed | codebase/frontend/index.html::#scope-channel-mode · [source](../../codebase/frontend/index.html#L518) |
| Composite | Composite | name only (selected option, when clipped) | codebase/frontend/index.html:519 · [source](../../codebase/frontend/index.html#L519) |
| Luma | Luma | name only (selected option, when clipped) | codebase/frontend/index.html:520 · [source](../../codebase/frontend/index.html#L520) |
| RGB Parade | RGB Parade | name only (selected option, when clipped) | codebase/frontend/index.html:521 · [source](../../codebase/frontend/index.html#L521) |
| Performance Detailed Reference | Balances scope resolution and responsiveness. Detailed is recommended; Reference is intended for faster systems. | fixed | codebase/frontend/index.html::#scope-detail · [source](../../codebase/frontend/index.html#L525) |
| Performance | Performance | name only (selected option, when clipped) | codebase/frontend/index.html:526 · [source](../../codebase/frontend/index.html#L526) |
| Detailed | Detailed | name only (selected option, when clipped) | codebase/frontend/index.html:527 · [source](../../codebase/frontend/index.html#L527) |
| Reference | Reference | name only (selected option, when clipped) | codebase/frontend/index.html:528 · [source](../../codebase/frontend/index.html#L528) |
| 1K nits 4K nits 10K nits | Top brightness shown on the HDR scope scale. Does not change the photo. | fixed | codebase/frontend/index.html::#scope-zoom · [source](../../codebase/frontend/index.html#L533) |
| 1K nits | 1K nits | name only (selected option, when clipped) | codebase/frontend/index.html:534 · [source](../../codebase/frontend/index.html#L534) |
| 4K nits | 4K nits | name only (selected option, when clipped) | codebase/frontend/index.html:535 · [source](../../codebase/frontend/index.html#L535) |
| 10K nits | 10K nits | name only (selected option, when clipped) | codebase/frontend/index.html:536 · [source](../../codebase/frontend/index.html#L536) |
| Collapse Scopes panel | Collapse Scopes | fixed | codebase/frontend/index.html::#dock-collapse · [source](../../codebase/frontend/index.html#L541) |

### import

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Choose image | Open a single photo directly in Grade. | fixed | codebase/frontend/index.html::#import-button · [source](../../codebase/frontend/index.html#L614) |
| Eject current image | Close the active photo and clear its temporary working session. | fixed | codebase/frontend/index.html::#eject-button · [source](../../codebase/frontend/index.html#L615) |
| Load test pattern | Load a calibrated HDR test pattern to check display and scopes. | fixed | codebase/frontend/index.html::#test-pattern-button · [source](../../codebase/frontend/index.html#L616) |

### updates

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| Check GitHub for new releases when HDR Finisher starts | Check GitHub for new releases on launch. Never downloads automatically. | fixed | codebase/frontend/index.html:1971 · [source](../../codebase/frontend/index.html#L1971) |
| Check now | Check GitHub now for a newer HDR Finisher release. | fixed | codebase/frontend/index.html::#settings-check-updates · [source](../../codebase/frontend/index.html#L1973) |
| GitHub Releases | Open the HDR Finisher releases page on GitHub in your browser. | fixed | codebase/frontend/index.html::#settings-open-releases · [source](../../codebase/frontend/index.html#L1973) |

### adjustment controls

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| control aria-label | label | dynamic expression; name/status supplied at runtime | codebase/frontend/adjustment-controls.js:652 · [source](../../codebase/frontend/adjustment-controls.js#L652) |
| dot aria-label | &#96;Reset ${label} to ${HDRFilmCharacter.owned.includes(key) ? "the stock" : "the baseline"}&#96; | dynamic expression | codebase/frontend/adjustment-controls.js:653 · [source](../../codebase/frontend/adjustment-controls.js#L653) |
| key — text used by dynamic tooltips | path.replace("shared.geometry.", "") | dynamic supporting definition | codebase/frontend/adjustment-controls.js:430 · [source](../../codebase/frontend/adjustment-controls.js#L430) |
| dot.title | &#96;Mod. Reset ${label} to ${HDRFilmCharacter.owned.includes(key) ? "the stock" : "the baseline"}&#96; | dynamic expression | codebase/frontend/adjustment-controls.js:654 · [source](../../codebase/frontend/adjustment-controls.js#L654) |
| control.title | film.film_stock === "none" ? "Neutral has no halation of its own; these are absolute effect controls." : "100% is this stock's own value; Hue Offset 0 keeps its colour. Set values stay fixed when changing stock." | dynamic expression | codebase/frontend/adjustment-controls.js:655 · [source](../../codebase/frontend/adjustment-controls.js#L655) |
| summary.title | summaries[name] | dynamic expression | codebase/frontend/adjustment-controls.js:706 · [source](../../codebase/frontend/adjustment-controls.js#L706) |
| summaries — text used by dynamic tooltips | { camera:text("grain_film_format"), negative:(film.grain_enabled ? &#96;Grain ${Math.round(film.grain_amount)}&#96; : "No grain")+" · "+(film.halation_enabled ? &#96;Halation ${Math.round(HDRFilmCharacter.toUi(film, "halation_amount", film.halation_amount))}%&#96; : "No halation"), development:film.push_pull === 0 ? "Normal" : film.push_pull &gt; 0 ? &#96;Push +${film.push_pull}&#96; : &#96;Pull ${film.push_pull}&#96;, print:slide ? "No print" : paper+(film.stock_print_warmth ? film.stock_print_warmth &gt; 0 ? " · Warm" : " · Cool" : ""), scan:(film.lab_levels ? "Lab levels" : "Clean")+(film.scan_sharpening ? &#96; · Sharpen ${film.scan_sharpening}&#96; : "")} | dynamic supporting definition | codebase/frontend/adjustment-controls.js:696 · [source](../../codebase/frontend/adjustment-controls.js#L696) |
| slide — text used by dynamic tooltips | film.film_stock !== "none" && character.default_paper === null | dynamic supporting definition | codebase/frontend/adjustment-controls.js:666 · [source](../../codebase/frontend/adjustment-controls.js#L666) |
| paper — text used by dynamic tooltips | paperName(film.print_paper === "default" ? character.default_paper : film.print_paper) | dynamic supporting definition | codebase/frontend/adjustment-controls.js:676 · [source](../../codebase/frontend/adjustment-controls.js#L676) |
| modified.title | count ? &#96;${count} modified controls&#96; : "" | dynamic expression | codebase/frontend/adjustment-controls.js:709 · [source](../../codebase/frontend/adjustment-controls.js#L709) |

### app state

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| branchCopy / hdr | Displays the active HDR grade or SDR fallback with current adjustments applied. Switch renditions in the Control Panel or use the layout buttons to view them side-by-side. | fixed (dynamic lookup) | codebase/frontend/app-state.js:1409 · [source](../../codebase/frontend/app-state.js#L1409) |
| branchCopy / sdr | Displays the active HDR grade or SDR fallback with current adjustments applied. Switch renditions in the Control Panel or use the layout buttons to view them side-by-side. | fixed (dynamic lookup) | codebase/frontend/app-state.js:1410 · [source](../../codebase/frontend/app-state.js#L1410) |

### control panel

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| actions aria-label | Mask actions | name only (fallback candidate) | codebase/frontend/control-panel.js:87 · [source](../../codebase/frontend/control-panel.js#L87) |
| note.title | hint | dynamic expression | codebase/frontend/control-panel.js:187 · [source](../../codebase/frontend/control-panel.js#L187) |
| Foldout title | Default | fixed | codebase/frontend/control-panel.js:103 · [source](../../codebase/frontend/control-panel.js#L103) |
| Foldout title | hint | dynamic expression | codebase/frontend/control-panel.js:177 · [source](../../codebase/frontend/control-panel.js#L177) |

### group presets

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| button aria-label | Presets | name only (fallback candidate) | codebase/frontend/group-presets.js:49 · [source](../../codebase/frontend/group-presets.js#L49) |
| row aria-label | preset.name | dynamic expression; name/status supplied at runtime | codebase/frontend/group-presets.js:184 · [source](../../codebase/frontend/group-presets.js#L184) |
| name — text used by dynamic tooltips | answer.trim().replace(/\s+/g," ") | dynamic supporting definition | codebase/frontend/group-presets.js:354 · [source](../../codebase/frontend/group-presets.js#L354) |
| answer — text used by dynamic tooltips | await window.HDRDialogs.prompt("Preset name",preset.name,{title:"Rename preset",confirmLabel:"Rename"}) | dynamic supporting definition | codebase/frontend/group-presets.js:352 · [source](../../codebase/frontend/group-presets.js#L352) |

### info panels

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| dd.title | String(value ?? "") | dynamic expression | codebase/frontend/info-panels.js:357 · [source](../../codebase/frontend/info-panels.js#L357) |

### lanes compare

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| els.viewerBranchNote.textContent | branchCopy[lane] | dynamic expression | codebase/frontend/lanes-compare.js:280 · [source](../../codebase/frontend/lanes-compare.js#L280) |
| els.viewerBranchNote.textContent | [branchCopy[other], comparisonDenoiseNotice(other), "Release the comparison key to return to your grade."].filter(Boolean).join(" ") | dynamic expression | codebase/frontend/lanes-compare.js:472 · [source](../../codebase/frontend/lanes-compare.js#L472) |
| other — text used by dynamic tooltips | state.currentView === "hdr" ? "sdr" : "hdr" | dynamic supporting definition | codebase/frontend/lanes-compare.js:541 · [source](../../codebase/frontend/lanes-compare.js#L541) |

### overlay ui

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| overlayToggle aria-label | active ? &#96;Overlays on: ${mode === "false_color" ? "False Color" : "Zebra"}&#96; : "Overlays off" | dynamic expression | codebase/frontend/overlay-ui.js:11 · [source](../../codebase/frontend/overlay-ui.js#L11) |
| active — text used by dynamic tooltips | mode === "false_color" &#124;&#124; mode === "zebra" | dynamic supporting definition | codebase/frontend/overlay-ui.js:7 · [source](../../codebase/frontend/overlay-ui.js#L7) |
| mode — text used by dynamic tooltips | state.adjustments.shared.overlay_mode &#124;&#124; "off" | dynamic supporting definition | codebase/frontend/overlay-ui.js:6 · [source](../../codebase/frontend/overlay-ui.js#L6) |

### photo framing ui

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| field aria-label | &#96;${name==="frame"?"Frame":"Border"} thickness in ${layer.unit==="percent"?"percent of cropped photo shorter side":"cropped source pixels"}&#96; | dynamic expression | codebase/frontend/photo-framing-ui.js:30 · [source](../../codebase/frontend/photo-framing-ui.js#L30) |

### preview pipeline

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| replacement aria-label | canvas.getAttribute("aria-label") &#124;&#124; "Settled comparison preview" | dynamic expression | codebase/frontend/preview-pipeline.js:837 · [source](../../codebase/frontend/preview-pipeline.js#L837) |

### range controls

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| element.title | &#96;Double-click or press Enter to type a value. Manual range: ${rangeText}.&#96; | dynamic expression | codebase/frontend/range-controls.js:155 · [source](../../codebase/frontend/range-controls.js#L155) |
| element aria-label | &#96;${label()}. Press Enter to edit. Manual range ${rangeText}.&#96; | dynamic expression | codebase/frontend/range-controls.js:156 · [source](../../codebase/frontend/range-controls.js#L156) |

### scope drawing

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| canvas aria-label | els.scopeTitle.textContent | dynamic expression; name/status supplied at runtime | codebase/frontend/scope-drawing.js:17 · [source](../../codebase/frontend/scope-drawing.js#L17) |
| canvas.title | scopeGuideTooltip(scope) | dynamic expression | codebase/frontend/scope-drawing.js:32 · [source](../../codebase/frontend/scope-drawing.js#L32) |
| dt.dataset.tooltip | dd.dataset.tooltip = help | dynamic expression | codebase/frontend/scope-drawing.js:581 · [source](../../codebase/frontend/scope-drawing.js#L581) |
| dd.dataset.tooltip | help | dynamic expression | codebase/frontend/scope-drawing.js:581::2 · [source](../../codebase/frontend/scope-drawing.js#L581) |

### scope ui

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| scopeStatTooltips / Peak | The brightest point in the picture. | fixed (dynamic lookup) | codebase/frontend/scope-ui.js:7 · [source](../../codebase/frontend/scope-ui.js#L7) |
| scopeStatTooltips / Peak (preview) | The brightest point the current preview found. A tiny highlight may be missed. | fixed (dynamic lookup) | codebase/frontend/scope-ui.js:8 · [source](../../codebase/frontend/scope-ui.js#L8) |
| scopeStatTooltips / Peak (estimate) | The brightest point found in a more detailed preview. This is still an estimate. | fixed (dynamic lookup) | codebase/frontend/scope-ui.js:9 · [source](../../codebase/frontend/scope-ui.js#L9) |
| scopeStatTooltips / Brightest 1% | How bright the brightest 1% of the picture is, ignoring tiny specks. | fixed (dynamic lookup) | codebase/frontend/scope-ui.js:10 · [source](../../codebase/frontend/scope-ui.js#L10) |
| scopeStatTooltips / Median brightness | Half the picture is darker than this. Compare it to see if HDR and SDR main tones match. | fixed (dynamic lookup) | codebase/frontend/scope-ui.js:11 · [source](../../codebase/frontend/scope-ui.js#L11) |
| scopeStatTooltips / Above reference white | Share of the picture brighter than the project's HDR reference white. | fixed (dynamic lookup) | codebase/frontend/scope-ui.js:12 · [source](../../codebase/frontend/scope-ui.js#L12) |
| scopeStatTooltips / Display threshold | Share of the picture above the display's reported peak. Uses 1,000 nits if no reading is available. | fixed (dynamic lookup) | codebase/frontend/scope-ui.js:13 · [source](../../codebase/frontend/scope-ui.js#L13) |
| Scope guide tooltip builder | function guideTooltip(scope) { if (scope?.scope_type === "vectorscope") { return "The dashed line guides skin hue. Farther from center means more saturation."; } const labeledGuides = guidesForDisplay(scope); const guides = (scope?.guides &#124;&#124; []).filter((guide) =&gt; labeledGuides.has(Number(guide.value))); if (!guides.length) return ""; const descriptions = guides.map((guide) =&gt; { const shortLabel = compactGuideLabel(scope, guide); if (scope.preview_kind !== "hdr") return &#96;${shortLabel} output&#96;; if (/\bactive\b/i.test(guide.label)) return &#96;${shortLabel}: active HDR reference white&#96;; const detail = String(guide.label &#124;&#124; "").replace(/^\s*[\d.]+\s*/, "").trim(); if (detail === "nit") return &#96;${shortLabel}: 1 nit&#96;; return detail ? &#96;${shortLabel}: ${detail}&#96; : &#96;${shortLabel}: ${Number(guide.value)} nits&#96;; }); return &#96;Scope guides — ${descriptions.join("; ")}. RW means active HDR reference white.&#96;; } | dynamic template | codebase/frontend/scope-ui.js:84 · [source](../../codebase/frontend/scope-ui.js#L84) |

### session import

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| els.lensSettingsNote.dataset.tooltip | applied?.applied ? &#96;Applied ${applied.profile?.lens_maker &#124;&#124; ""} ${applied.profile?.lens_model &#124;&#124; "selected profile"}. Re-development is required after changing these controls.&#96; : applied?.warning &#124;&#124; applied?.reason &#124;&#124; "Auto applies only one exact profile match. Off and Manual are always available." | dynamic expression | codebase/frontend/session-import.js:458 · [source](../../codebase/frontend/session-import.js#L458) |
| module.title | available ? "" : unavailableReason | dynamic expression | codebase/frontend/session-import.js:484 · [source](../../codebase/frontend/session-import.js#L484) |
| option.title | &#96;${profile.mount &#124;&#124; "Unknown mount"} · ${profile.distortion ? "distortion" : "no distortion data"} · ${profile.chromatic_aberration ? "CA" : "no CA data"} · ${profile.vignetting ? "vignetting" : "no vignetting data"}&#96; | dynamic expression | codebase/frontend/session-import.js:556 · [source](../../codebase/frontend/session-import.js#L556) |
| els.lensSettingsNote.dataset.tooltip | Save or relink the durable source before re-development. | fixed | codebase/frontend/session-import.js:698 · [source](../../codebase/frontend/session-import.js#L698) |
| els.lensSettingsNote.dataset.tooltip | Choose a manual Lensfun profile or switch to Auto/Off. | fixed | codebase/frontend/session-import.js:703 · [source](../../codebase/frontend/session-import.js#L703) |

### status manager

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| overflowNode.dataset.tip | summary | dynamic expression | codebase/frontend/status-manager.js:42 · [source](../../codebase/frontend/status-manager.js#L42) |
| summary — text used by dynamic tooltips | folded.map((record) =&gt; record.entry.message).join(" · ") | dynamic supporting definition | codebase/frontend/status-manager.js:40 · [source](../../codebase/frontend/status-manager.js#L40) |
| overflowNode aria-label | &#96;${folded.length} more activities: ${summary}&#96; | dynamic expression | codebase/frontend/status-manager.js:43 · [source](../../codebase/frontend/status-manager.js#L43) |
| progress aria-label | label | dynamic expression; name/status supplied at runtime | codebase/frontend/status-manager.js:113 · [source](../../codebase/frontend/status-manager.js#L113) |
| label — text used by dynamic tooltips | entry.progressLabel &#124;&#124; entry.message &#124;&#124; "Progress" | dynamic supporting definition | codebase/frontend/status-manager.js:112 · [source](../../codebase/frontend/status-manager.js#L112) |
| previous.copy.dataset.nativeTooltip | normalized.message | dynamic expression | codebase/frontend/status-manager.js:154 · [source](../../codebase/frontend/status-manager.js#L154) |
| normalized — text used by dynamic tooltips | { ...entry, id: String(entry.id), severity, message: String(entry.message &#124;&#124; "") } | dynamic supporting definition | codebase/frontend/status-manager.js:142 · [source](../../codebase/frontend/status-manager.js#L142) |
| severity — text used by dynamic tooltips | SEVERITIES.has(entry.severity) ? entry.severity : "info" | dynamic supporting definition | codebase/frontend/status-manager.js:141 · [source](../../codebase/frontend/status-manager.js#L141) |
| SEVERITIES — text used by dynamic tooltips | new Set(["info", "progress", "success", "error", "attention"]) | dynamic supporting definition | codebase/frontend/status-manager.js:6 · [source](../../codebase/frontend/status-manager.js#L6) |
| copy.dataset.nativeTooltip | normalized.message | dynamic expression | codebase/frontend/status-manager.js:176 · [source](../../codebase/frontend/status-manager.js#L176) |
| button aria-label | action.label | dynamic expression; name/status supplied at runtime | codebase/frontend/status-manager.js:190 · [source](../../codebase/frontend/status-manager.js#L190) |
| button.dataset.tooltip | action.label | dynamic expression; name/status supplied at runtime | codebase/frontend/status-manager.js:193 · [source](../../codebase/frontend/status-manager.js#L193) |
| dismiss aria-label | &#96;Dismiss ${normalized.message}&#96; | dynamic expression | codebase/frontend/status-manager.js:203 · [source](../../codebase/frontend/status-manager.js#L203) |

### tooltips

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| element aria-label | text | dynamic expression | codebase/frontend/tooltips.js:21 · [source](../../codebase/frontend/tooltips.js#L21) |
| element.dataset.nativeTooltip | text | dynamic expression | codebase/frontend/tooltips.js:24 · [source](../../codebase/frontend/tooltips.js#L24) |
| element aria-label | text | dynamic expression | codebase/frontend/tooltips.js:26 · [source](../../codebase/frontend/tooltips.js#L26) |

### workspace layout

| Control / visible name | Text | Flags | ID and source |
| --- | --- | --- | --- |
| sourceRailExpand aria-label | collapsed ? "Expand source metadata" : "Collapse source metadata" | dynamic expression | codebase/frontend/workspace-layout.js:52 · [source](../../codebase/frontend/workspace-layout.js#L52) |
| els.sourceRailExpand.title | collapsed ? "Expand metadata" : "Collapse metadata" | dynamic expression | codebase/frontend/workspace-layout.js:53 · [source](../../codebase/frontend/workspace-layout.js#L53) |
| dockCollapse aria-label | &#96;${action} Scopes panel&#96; | dynamic expression | codebase/frontend/workspace-layout.js:280 · [source](../../codebase/frontend/workspace-layout.js#L280) |
| action — text used by dynamic tooltips | expanded ? "Collapse" : "Expand" | dynamic supporting definition | codebase/frontend/workspace-layout.js:278 · [source](../../codebase/frontend/workspace-layout.js#L278) |
| els.dockCollapse.title | &#96;${action} Scopes&#96; | dynamic expression | codebase/frontend/workspace-layout.js:281 · [source](../../codebase/frontend/workspace-layout.js#L281) |
