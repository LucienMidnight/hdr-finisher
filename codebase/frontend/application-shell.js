(function applicationShellModule() {
  "use strict";

  const STORAGE_KEY = "hdr-finisher:application-preferences:v1";
  const PROJECT_URL = "https://github.com/LucienMidnight/hdr-finisher";
  const PREVIEW_RESOLUTIONS = new Set(["1024", "2048", "4096", "full"]);
  // Diagnostic only. Direct and Tiled are required to produce identical pixels,
  // so this exists to make that comparable on the same grade rather than to
  // give the two routes different jobs.
  const EXECUTION_OVERRIDES = new Set(["auto", "direct", "tiled"]);
  const ROI_PREVIEW_MODES = new Set(["fit", "refinement"]);
  const GPU_MEMORY_PRESETS_GIB = [1, 2, 3, 4, 6, 8, 12];
  const DEFAULT_CUSTOM_GPU_MEMORY_GIB = 2;
  const DEFAULT_PREFERENCES = {
    schemaVersion: 3,
    defaultReferenceWhiteNits: 203,
    renderingMode: "auto",
    previewResolution: "auto",
    fasterDragging: false,
    libraryTestPatterns: false,
    developedBadge: "hover",
    maximumGpuMemoryGiB: "auto",
    appMemoryBytes: null,
    executionOverride: "auto",
    roiPreview: "fit",
    navigationWindow: "auto",
    theme: "modern-dark",
    accent: { preset: "purple", color: "#9b7bff" },
    viewerFrame: { preset: "theme", customColor: "#000000" },
    folders: { projectSave: "", projectImport: "", fileSave: "", fileImport: "", presetSave: "" },
    shortcuts: {},
    shortcutPresets: {},
    gradingPresets: {},
    updates: { checkAutomatically: true, dismissedVersion: "" },
  };
  const COMMON_DEFAULT_SHORTCUTS = {
    "app.settings": "Mod+,",
    "file.import": "Mod+O",
    "project.open": "Mod+Shift+O",
    "project.save": "Mod+S",
    "project.saveAs": "Mod+Shift+S",
    "file.exportStandard": "Mod+E",
    "edit.undo": "Mod+Z",
    "edit.redo": "Mod+Shift+Z",
    "view.scopeRegion": "Shift+R",
  };
  const MACOS_RESERVED_SHORTCUTS = new Map([
    ["Mod+Shift+3", "a full-screen screenshot"],
    ["Mod+Shift+4", "a selection screenshot"],
    ["Mod+Shift+5", "Screenshot and screen recording options"],
    ["Mod+Space", "Spotlight"],
    ["Mod+Tab", "switching applications"],
    ["Mod+Alt+Esc", "Force Quit"],
    ["Mod+H", "hiding the active application"],
    ["Mod+M", "minimizing the active window"],
    ["Mod+Q", "quitting the active application"],
    ["Mod+W", "closing the active window"],
  ]);
  const THEMES = [
    {
      id: "modern-dark",
      name: "Modern Dark",
      description: "The original soft near-black theme with subtle surface separation.",
      preview: "/static/assets/theme-previews/modern-dark.png",
    },
    {
      id: "default-light",
      name: "Default Light",
      description: "Neutral soft white surround for bright rooms. No hue is added to the chrome.",
      preview: "/static/assets/theme-previews/default-light.png",
    },
    {
      id: "studio-gray",
      name: "Studio Gray",
      description: "18% neutral gray surround with a softened accent, for a steady mid-toned room.",
      preview: "/static/assets/theme-previews/studio-gray.png",
    },
  ];
  const THEME_IDS = THEMES.map((theme) => theme.id);
  const FRAME_PRESETS = [
    { id: "theme", name: "Theme", color: "var(--viewer)" },
    { id: "black", name: "Black", color: "#000000" },
    { id: "white", name: "White", color: "#ffffff" },
    { id: "gray18", name: "18% Gray", color: "#2e2e2e" },
  ];
  const FRAME_PRESET_IDS = FRAME_PRESETS.map((preset) => preset.id).concat("custom");
  const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
  function resolveFrameColor(viewerFrame) {
    if (viewerFrame.preset === "custom") return HEX_COLOR_PATTERN.test(viewerFrame.customColor) ? viewerFrame.customColor : "#000000";
    return (FRAME_PRESETS.find((preset) => preset.id === viewerFrame.preset) || FRAME_PRESETS[0]).color;
  }
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    const startupTheme = window.hdrFinisherDesktop?.startupTheme || stored.theme;
    document.documentElement.dataset.theme = THEME_IDS.includes(startupTheme) ? startupTheme : "modern-dark";
    if (stored.viewerFrame) document.documentElement.style.setProperty("--frame-color", resolveFrameColor(stored.viewerFrame));
  } catch {}
  const FOLDER_FIELDS = [
    ["projectSave", "Project save"],
    ["projectImport", "Project import"],
    ["fileSave", "Finished file save"],
    ["fileImport", "Source file import"],
    ["presetSave", "HDRF preset library"],
  ];
  const HELP_TOPICS = [
    ["Getting started", [
      ["Quick start", "getting-started/quick-start.md"],
      ["Install and run", "getting-started/install-and-run.md"],
      ["Windows setup", "setup/windows.md"],
      ["macOS setup", "setup/macos.md"],
      ["Linux setup", "setup/linux.md"],
      ["Monitor setup", "setup/monitors.md"],
    ]],
    ["User guide", [
      ["Photo Library", "user-guide/library.md"],
      ["Settings and shortcuts", "user-guide/application-settings-and-shortcuts.md"],
      ["Import", "user-guide/import.md"],
      ["Projects", "user-guide/projects.md"],
      ["Grade HDR", "user-guide/grade-hdr.md"],
      ["Grade SDR", "user-guide/grade-sdr.md"],
      ["Local adjustments", "user-guide/local-adjustments.md"],
      ["Denoise", "user-guide/denoise.md"],
      ["Film Look", "user-guide/film-look.md"],
      ["Grading controls", "user-guide/grading-controls-reference.md"],
      ["Viewer and analysis", "user-guide/viewer-and-analysis.md"],
      ["Proof", "user-guide/proof.md"],
      ["Export", "user-guide/export.md"],
      ["HDR reference white", "user-guide/hdr-reference-white.md"],
    ]],
    ["Concepts", [
      ["HDR basics", "concepts/hdr-basics.md"],
      ["Color pipeline", "concepts/color-pipeline.md"],
      ["Gain maps and formats", "concepts/gain-maps-and-formats.md"],
      ["Glossary", "glossary.md"],
    ]],
    ["Support", [
      ["Troubleshooting", "troubleshooting.md"],
      ["Known limitations", "known-limitations.md"],
      ["Source preparation", "workflows/source-preparation.md"],
    ]],
  ];

  const shell = {
    desktop: null,
    preferences: null,
    savedPreferences: null,
    preferenceGeneration: 0,
    commands: [],
    commandMap: new Map(),
    docs: new Map(),
    activeDocument: "getting-started/quick-start.md",
    recordingAction: "",
    heldActions: new Map(),
    persistChain: Promise.resolve(),
    defaultPresetDirectory: "",
    onPreferencesChanged: () => {},
    adjustControl: () => false,
  };

  const byId = (id) => document.getElementById(id);
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const isMacPlatform = () => navigator.platform.toLowerCase().includes("mac");
  const normalizeGpuMemoryGiB = (value) => {
    if (value === "auto") return "auto";
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0.25 || numeric > 64) return "auto";
    return Math.round(numeric * 100) / 100;
  };
  const mergePreferences = (value = {}) => ({
    ...clone(DEFAULT_PREFERENCES),
    ...value,
    schemaVersion: 3,
    defaultReferenceWhiteNits: Number(value.defaultReferenceWhiteNits) === 100 ? 100 : 203,
    renderingMode: ["auto", "gpu", "cpu"].includes(value.renderingMode) ? value.renderingMode : "auto",
    previewResolution: PREVIEW_RESOLUTIONS.has(String(value.previewResolution)) ? String(value.previewResolution) : "auto",
    fasterDragging: value.fasterDragging === true,
    libraryTestPatterns: value.libraryTestPatterns === true,
    developedBadge: value.developedBadge === "always" ? "always" : "hover",
    gradeAutosave: value.gradeAutosave !== false,
    maximumGpuMemoryGiB: normalizeGpuMemoryGiB(value.maximumGpuMemoryGiB),
    appMemoryBytes: Number.isSafeInteger(value.appMemoryBytes) ? Math.max(4_000_000_000, value.appMemoryBytes) : null,
    executionOverride: EXECUTION_OVERRIDES.has(value.executionOverride) ? value.executionOverride : "auto",
    roiPreview: ROI_PREVIEW_MODES.has(value.roiPreview) ? value.roiPreview : "fit",
    navigationWindow: ["auto", "always", "off"].includes(value.navigationWindow) ? value.navigationWindow : "auto",
    theme: THEME_IDS.includes(value.theme) ? value.theme : "modern-dark",
    accent: window.HDRAppearance.normalize(value.accent),
    viewerFrame: {
      preset: FRAME_PRESET_IDS.includes(value.viewerFrame?.preset) ? value.viewerFrame.preset : "theme",
      customColor: HEX_COLOR_PATTERN.test(value.viewerFrame?.customColor) ? value.viewerFrame.customColor.toLowerCase() : "#000000",
    },
    folders: { ...DEFAULT_PREFERENCES.folders, ...(value.folders || {}) },
    shortcuts: value.shortcuts && typeof value.shortcuts === "object" ? value.shortcuts : {},
    shortcutPresets: value.shortcutPresets && typeof value.shortcutPresets === "object" ? value.shortcutPresets : {},
    gradingPresets: value.gradingPresets && typeof value.gradingPresets === "object" ? value.gradingPresets : {},
    updates: { ...DEFAULT_PREFERENCES.updates, ...(value.updates || {}) },
  });

  async function loadPreferences() {
    if (shell.desktop?.getPreferences) {
      try { return mergePreferences(await shell.desktop.getPreferences()); } catch (error) { console.warn("Could not load desktop preferences.", error); }
    }
    try { return mergePreferences(JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}")); } catch { return mergePreferences(); }
  }

  async function renderAppMemory() {
    const input = byId("settings-app-memory"), status = byId("settings-app-memory-status");
    try {
      const response = await fetch("/api/library/memory-setting");
      if (!response.ok) throw Error(await response.text());
      const value = await response.json();
      input.min = String(value.minimumBytes/1e9);
      input.max = String(Math.floor(value.maximumBytes/1e8)/10);
      input.value = String(value.ceilingBytes/1e9);
      status.textContent = `Minimum: ${(value.minimumBytes/1e9).toFixed(1)} GB. Default on this computer: ${(value.defaultBytes/1e9).toFixed(1)} GB. Up to ${(value.maximumBytes/1e9).toFixed(1)} GB available after leaving memory for the system. Changes apply now.`;
    } catch (error) { status.textContent = String(error.message); }
  }

  async function setAppMemory(bytes) {
    const status = byId("settings-app-memory-status");
    try {
      // The desktop transaction updates the engine and rolls it back if
      // the preference file cannot be saved.
      if (!shell.desktop?.setPreferences) {
        const response = await fetch("/api/library/memory-setting", {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({bytes})});
        if (!response.ok) throw Error(await response.text());
      }
      shell.preferences.appMemoryBytes = bytes;
      if (!await persistPreferences()) return;
      await renderAppMemory();
    } catch (error) { status.textContent=error.message; }
  }

  // Menu rows show the current shortcut on the right. The label lives in an
  // attribute because some rows (Save project) rewrite their own text.
  function renderMenuShortcuts() {
    for (const item of document.querySelectorAll("[data-shortcut-action], [data-shortcut-fixed]")) {
      const value = item.dataset.shortcutFixed
        || (item.dataset.shortcutAction || "").split(" ").map(shortcutFor).find(Boolean);
      if (value) item.dataset.shortcut = displayShortcut(value);
      else delete item.dataset.shortcut;
    }
  }

  function publishPreferences() {
    renderMenuShortcuts();
    document.documentElement.dataset.developedBadge = shell.preferences.developedBadge;
    shell.onPreferencesChanged(clone(shell.preferences));
    window.dispatchEvent(new Event("hdrfinisher:shortcutchange"));
  }

  function persistPreferences() {
    const snapshot = clone(shell.preferences);
    const generation = shell.preferenceGeneration;
    shell.persistChain = shell.persistChain.then(async () => {
      if (generation !== shell.preferenceGeneration) return false;
      try {
        if (shell.desktop?.setPreferences) {
          shell.savedPreferences = mergePreferences(await shell.desktop.setPreferences(snapshot));
        } else {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
          shell.savedPreferences = snapshot;
        }
        return true;
      } catch (error) {
        console.warn("Could not save application preferences.", error);
        // Later full snapshots also contain the failed changes. Do not
        // silently commit them after the native dialog reports failure.
        shell.preferenceGeneration += 1;
        const restoreTestPatterns = shell.preferences.libraryTestPatterns !== shell.savedPreferences.libraryTestPatterns;
        shell.preferences = clone(shell.savedPreferences);
        applyTheme(shell.preferences.theme);
        window.HDRAppearance.apply(shell.preferences.accent);
        applyFrameColor();
        renderFramePresets();
        renderSettings();
        publishPreferences();
        if (restoreTestPatterns) await syncLibraryTestPatterns();
        return false;
      }
    });
    publishPreferences();
    return shell.persistChain;
  }

  function shortcutFor(actionId) {
    return Object.hasOwn(shell.preferences.shortcuts, actionId)
      ? shell.preferences.shortcuts[actionId]
      : defaultShortcutFor(actionId);
  }

  function defaultShortcutFor(actionId) {
    if (actionId === "app.help") return isMacPlatform() ? "Mod+Shift+?" : "F1";
    if (actionId === "edit.redoAlternate") return isMacPlatform() ? "" : "Mod+Y";
    if (actionId === "edit.redoRequested") return isMacPlatform() ? "" : "Mod+R";
    return COMMON_DEFAULT_SHORTCUTS[actionId] || "";
  }

  function controlLabel(control) {
    const explicit = control.id ? document.querySelector(`label[for="${CSS.escape(control.id)}"]`) : null;
    const container = control.closest("[data-control-path], .control-row, label, fieldset");
    const label = explicit || container?.querySelector("label, legend") || control.closest("label");
    return (label?.textContent || control.getAttribute("aria-label") || control.dataset.path)
      .replace(/\s+/g, " ").trim().replace(/[-+]?\d+(?:\.\d+)?(?:%|°| EV| nit)?$/i, "").trim();
  }

  function controlCategory(path) {
    if (path.startsWith("hdr.")) return "HDR controls";
    if (path.startsWith("sdr.")) return "SDR controls";
    if (path.startsWith("current.")) return "Active rendition controls";
    return "Shared controls";
  }

  function buildControlCommands() {
    const seen = new Set();
    const commands = [];
    for (const control of document.querySelectorAll('input[type="range"][data-path]')) {
      const path = control.dataset.path;
      if (!path || seen.has(path)) continue;
      seen.add(path);
      const label = controlLabel(control);
      for (const [direction, verb] of [["decrease", "Decrease"], ["increase", "Increase"], ["reset", "Reset"]]) {
        commands.push({
          id: `control:${path}:${direction}`,
          label: `${verb} ${label}`,
          category: controlCategory(path),
          description: path,
          repeatable: direction !== "reset",
          adjustment: true,
          execute: (event) => shell.adjustControl(path, direction, event),
        });
      }
    }
    return commands;
  }

  function normalizeKey(event) {
    const aliases = { " ": "Space", Escape: "Esc", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right" };
    let key = aliases[event.key] || event.key;
    if (event.shiftKey && /^Digit[0-9]$/.test(event.code || "")) key = event.code.slice(5);
    if (!key || ["Control", "Meta", "Shift", "Alt"].includes(key)) return "";
    if (key.length === 1) key = key.toUpperCase();
    const parts = [];
    const mac = isMacPlatform();
    if (mac ? event.metaKey : event.ctrlKey) parts.push("Mod");
    if (mac && event.ctrlKey) parts.push("Ctrl");
    if (!mac && event.metaKey) parts.push("Meta");
    if (event.shiftKey && key !== "Shift") parts.push("Shift");
    if (event.altKey && key !== "Alt") parts.push("Alt");
    parts.push(key);
    return parts.join("+");
  }

  function displayShortcut(value) {
    if (!value) return "Not assigned";
    return window.HDRShortcuts.format(value);
  }

  function findActionForEvent(event) {
    const exact = normalizeKey(event);
    if (!exact) return undefined;
    let action = shell.commands.find((candidate) => shortcutFor(candidate.id) === exact);
    if (action) return action;
    if (event.ctrlKey) {
      const physicalKey = /^Key[A-Z]$/.test(event.code) ? event.code.slice(3)
        : /^Digit[0-9]$/.test(event.code) ? event.code.slice(5)
          : event.key;
      const relaxed = normalizeKey({
        key: physicalKey,
        ctrlKey: false,
        metaKey: event.metaKey,
        shiftKey: false,
        altKey: false,
      });
      action = shell.commands.find((candidate) => candidate.adjustment && shortcutFor(candidate.id) === relaxed);
    }
    return action;
  }

  function isTypingTarget(target) {
    return target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement || target?.isContentEditable;
  }

  function handleShortcutKeydown(event) {
    if (shell.recordingAction || event.isComposing) return;
    if (
      event.target instanceof HTMLInputElement
      && event.target.type === "range"
      && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)
    ) return;
    const action = findActionForEvent(event);
    if (!action || (isTypingTarget(event.target) && !action.global)) return;
    if (event.repeat && !action.repeatable) return;
    event.preventDefault();
    event.stopPropagation();
    action.execute(event, "keydown");
    if (action.hold) shell.heldActions.set(event.code || event.key, action);
  }

  function handleShortcutKeyup(event) {
    const action = shell.heldActions.get(event.code || event.key);
    if (!action) return;
    shell.heldActions.delete(event.code || event.key);
    event.preventDefault();
    action.execute(event, "keyup");
  }

  function releaseHeldActions() {
    for (const action of new Set(shell.heldActions.values())) action.execute({}, "keyup");
    shell.heldActions.clear();
  }

  function openDialog(dialog, focusTarget) {
    if (!dialog?.open) dialog?.showModal();
    window.setTimeout(() => (focusTarget || dialog)?.focus(), 0);
  }

  function openSettings(tab = "general") {
    selectSettingsTab(tab);
    renderSettings();
    void window.HDRLibraryCacheSettings?.refresh();
    void window.HDRDeliverySettings?.refresh();
    openDialog(byId("settings-dialog"), document.querySelector(`[data-settings-tab="${tab}"]`));
  }

  function openHelp(path = shell.activeDocument) {
    openDialog(byId("help-dialog"), byId("help-search"));
    loadDocument(path);
  }

  function selectSettingsTab(tab) {
    document.querySelectorAll("[data-settings-tab]").forEach((button) => {
      const active = button.dataset.settingsTab === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll("[data-settings-panel]").forEach((panel) => { panel.hidden = panel.dataset.settingsPanel !== tab; });
  }

  function applyTheme(themeId) {
    document.documentElement.dataset.theme = THEME_IDS.includes(themeId) ? themeId : "modern-dark";
  }

  function renderAccentOptions() {
    const list = byId("accent-option-list");
    if (!list) return;
    const selected = window.HDRAppearance.normalize(shell.preferences.accent);
    list.querySelectorAll("[data-accent-preset]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.accentPreset === selected.preset));
      button.onclick = () => {
        const preset = button.dataset.accentPreset;
        if (preset === "custom") { byId("accent-custom-color").click(); return; }
        shell.preferences.accent = window.HDRAppearance.apply({preset});
        persistPreferences(); renderAccentOptions();
      };
    });
    const custom = byId("accent-custom-color");
    custom.value = selected.color;
    custom.oninput = () => {
      shell.preferences.accent = window.HDRAppearance.apply({preset:"custom", color:custom.value});
      persistPreferences(); renderAccentOptions();
    };
  }

  function renderThemeOptions() {
    const list = byId("theme-option-list");
    if (!list) return;
    list.replaceChildren();
    for (const theme of THEMES) {
      const active = shell.preferences.theme === theme.id;
      const option = document.createElement("button");
      option.type = "button";
      option.className = "theme-option";
      option.dataset.themeOption = theme.id;
      option.setAttribute("role", "radio");
      option.setAttribute("aria-checked", String(active));
      option.classList.toggle("active", active);
      const preview = document.createElement("img");
      preview.className = "theme-option-preview";
      preview.src = theme.preview;
      preview.alt = `${theme.name} theme preview`;
      preview.loading = "lazy";
      const name = document.createElement("span");
      name.className = "theme-option-name";
      name.textContent = theme.name;
      const description = document.createElement("span");
      description.className = "theme-option-desc";
      description.textContent = theme.description;
      option.append(preview, name, description);
      option.addEventListener("click", () => {
        if (shell.preferences.theme === theme.id) return;
        shell.preferences.theme = theme.id;
        applyTheme(theme.id);
        persistPreferences();
        renderThemeOptions();
        renderAccentOptions();
      });
      list.append(option);
    }
  }

  function applyFrameColor() {
    document.documentElement.style.setProperty("--frame-color", resolveFrameColor(shell.preferences.viewerFrame));
  }

  function renderFramePresets() {
    const list = byId("frame-preset-list");
    if (!list) return;
    const { preset, customColor } = shell.preferences.viewerFrame;
    list.replaceChildren();
    for (const frame of FRAME_PRESETS) {
      const active = preset === frame.id;
      const option = document.createElement("button");
      option.type = "button";
      option.className = "frame-option";
      option.setAttribute("role", "radio");
      option.setAttribute("aria-checked", String(active));
      option.classList.toggle("active", active);
      const swatch = document.createElement("span");
      swatch.className = "frame-option-swatch";
      swatch.style.background = frame.color;
      const name = document.createElement("span");
      name.className = "frame-option-label";
      name.textContent = frame.name;
      option.append(swatch, name);
      option.addEventListener("click", () => {
        if (shell.preferences.viewerFrame.preset === frame.id) return;
        shell.preferences.viewerFrame.preset = frame.id;
        applyFrameColor();
        persistPreferences();
        // Update in place rather than rebuilding: rebuilding here would detach
        // the very button this click is still bubbling from, and the
        // document-level outside-click handler below would then treat this
        // click as "outside" and close the popover immediately.
        list.querySelectorAll(".frame-option").forEach((button) => {
          const isActive = button === option;
          button.classList.toggle("active", isActive);
          button.setAttribute("aria-checked", String(isActive));
        });
      });
      list.append(option);
    }
    byId("frame-custom-swatch").value = customColor;
    byId("frame-custom-hex").value = customColor;
  }

  function setCustomFrameColor(hex) {
    if (!HEX_COLOR_PATTERN.test(hex)) return;
    shell.preferences.viewerFrame = { preset: "custom", customColor: hex.toLowerCase() };
    applyFrameColor();
    persistPreferences();
    renderFramePresets();
  }

  function closeFramePopover({ restoreFocus = true } = {}) {
    byId("frame-popover").classList.add("hidden");
    byId("frame-toggle").setAttribute("aria-expanded", "false");
    if (restoreFocus) byId("frame-toggle").focus();
  }

  function toggleFramePopover() {
    const open = byId("frame-popover").classList.toggle("hidden") === false;
    byId("frame-toggle").setAttribute("aria-expanded", String(open));
  }

  function renderFolderSettings() {
    const list = byId("settings-folder-list");
    list.replaceChildren();
    for (const [key, label] of FOLDER_FIELDS) {
      const row = document.createElement("div");
      row.className = "settings-folder-row";
      const fieldLabel = document.createElement("label");
      fieldLabel.textContent = label;
      fieldLabel.htmlFor = `settings-folder-${key}`;
      const input = document.createElement("input");
      input.id = `settings-folder-${key}`;
      input.type = "text";
      input.readOnly = true;
      input.placeholder = "Operating-system default";
      const effectiveDefault = key === "presetSave" ? shell.defaultPresetDirectory : "";
      input.value = shell.preferences.folders[key] || effectiveDefault;
      const actions = document.createElement("div");
      actions.className = "settings-folder-actions";
      if (key === "presetSave") {
        const reveal = document.createElement("button");
        reveal.type = "button";
        reveal.className = "button-secondary";
        reveal.textContent = "Reveal";
        reveal.disabled = !shell.desktop?.revealPreferenceDirectory;
        reveal.addEventListener("click", () => shell.desktop.revealPreferenceDirectory(key));
        actions.append(reveal);
      }
      const choose = document.createElement("button");
      choose.type = "button";
      choose.className = "button-secondary";
      choose.textContent = "Choose…";
      choose.disabled = !shell.desktop?.choosePreferenceDirectory;
      choose.title = choose.disabled ? "Folder preferences use native dialogs in the desktop app." : "";
      choose.addEventListener("click", async () => {
        const selected = await shell.desktop.choosePreferenceDirectory(key);
        if (!selected) return;
        shell.preferences.folders[key] = selected;
        input.value = selected;
        clear.disabled = false;
        persistPreferences();
      });
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "text-button";
      clear.textContent = "Clear";
      clear.disabled = !shell.preferences.folders[key];
      clear.addEventListener("click", () => {
        shell.preferences.folders[key] = "";
        input.value = effectiveDefault;
        clear.disabled = true;
        persistPreferences();
      });
      actions.append(choose, clear);
      row.append(fieldLabel, input, actions);
      list.append(row);
    }
  }

  function renderPresetOptions() {
    const select = byId("shortcut-preset");
    const selected = select.value;
    select.replaceChildren(new Option("Shortcut presets…", ""));
    for (const name of Object.keys(shell.preferences.shortcutPresets).sort((a, b) => a.localeCompare(b))) select.add(new Option(name, name));
    if (shell.preferences.shortcutPresets[selected]) select.value = selected;
  }

  function renderShortcutList() {
    const list = byId("shortcut-list");
    const query = byId("shortcut-search").value.trim().toLowerCase();
    list.replaceChildren();
    const matches = shell.commands.filter((command) => !query || `${command.label} ${command.category} ${command.description || ""}`.toLowerCase().includes(query));
    for (const command of matches) {
      const row = document.createElement("div");
      row.className = "shortcut-row";
      const name = document.createElement("div");
      name.className = "shortcut-command";
      const strong = document.createElement("strong");
      strong.textContent = command.label;
      const category = document.createElement("small");
      category.textContent = command.category;
      name.append(strong, category);
      const record = document.createElement("button");
      record.type = "button";
      record.className = "shortcut-record";
      record.dataset.shortcutAction = command.id;
      record.dataset.tooltip = "Click, then press a new shortcut. Backspace or Delete clears it. Escape cancels.";
      record.textContent = displayShortcut(shortcutFor(command.id));
      record.setAttribute("aria-label", `Change shortcut for ${command.label}`);
      record.addEventListener("click", () => beginRecording(command, record));
      const reset = document.createElement("button");
      reset.type = "button";
      reset.className = "text-button";
      reset.textContent = "Reset";
      reset.setAttribute("aria-label", `Reset shortcut for ${command.label}`);
      reset.disabled = !Object.hasOwn(shell.preferences.shortcuts, command.id);
      reset.addEventListener("click", () => {
        delete shell.preferences.shortcuts[command.id];
        persistPreferences();
        renderShortcutList();
      });
      row.append(name, record, reset);
      list.append(row);
    }
    if (!matches.length) {
      const empty = document.createElement("p");
      empty.className = "shortcut-empty";
      empty.textContent = "No commands match that search.";
      list.append(empty);
    }
  }

  function beginRecording(command, button) {
    shell.recordingAction = command.id;
    button.classList.add("recording");
    button.textContent = "Press shortcut…";
    const finish = () => {
      shell.recordingAction = "";
      button.classList.remove("recording");
      button.removeEventListener("keydown", capture);
      button.removeEventListener("blur", cancel);
      renderShortcutList();
    };
    const cancel = () => finish();
    const capture = async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") return finish();
      if (event.key === "Backspace" || event.key === "Delete") {
        shell.preferences.shortcuts[command.id] = "";
        persistPreferences();
        return finish();
      }
      const shortcut = normalizeKey(event);
      if (!shortcut) return;
      const reservation = isMacPlatform() ? MACOS_RESERVED_SHORTCUTS.get(shortcut) : "";
      const conflict = shell.commands.find((candidate) => candidate.id !== command.id && shortcutFor(candidate.id) === shortcut);
      if (reservation || conflict) {
        // The dialog takes focus off the recording button, and this
        // button's own blur handler cancels the recording -- which would
        // tear down the capture while the question is still on screen.
        button.removeEventListener("blur", cancel);
        if (reservation && !await window.HDRDialogs.confirm(
          `${displayShortcut(shortcut)} is normally used by macOS for ${reservation} and may not reach HDR Finisher.`,
          { title: "Reserved shortcut", confirmLabel: "Assign anyway" },
        )) return finish();
        if (conflict && !await window.HDRDialogs.confirm(
          `${displayShortcut(shortcut)} is assigned to “${conflict.label}”.`,
          { title: "Shortcut in use", confirmLabel: "Reassign" },
        )) return finish();
      }
      if (conflict) shell.preferences.shortcuts[conflict.id] = "";
      shell.preferences.shortcuts[command.id] = shortcut;
      persistPreferences();
      finish();
    };
    button.addEventListener("keydown", capture);
    button.addEventListener("blur", cancel);
    button.focus();
  }

  function resolvedShortcutMap() {
    return Object.fromEntries(shell.commands.map((command) => [command.id, shortcutFor(command.id)]));
  }

  function renderSettings() {
    void renderAppMemory();
    byId("settings-rendering-mode").value = shell.preferences.renderingMode;
    byId("settings-faster-dragging").checked = shell.preferences.fasterDragging === true;
    byId("settings-developed-badge").value = shell.preferences.developedBadge;
    byId("settings-library-test-patterns").checked = shell.preferences.libraryTestPatterns === true;
    byId("settings-preview-resolution").value = shell.preferences.previewResolution;
    const memoryBudget = shell.preferences.maximumGpuMemoryGiB;
    const presetBudget = typeof memoryBudget === "number" && GPU_MEMORY_PRESETS_GIB.includes(memoryBudget);
    byId("settings-gpu-memory-limit").value = memoryBudget === "auto" ? "auto" : presetBudget ? String(memoryBudget) : "custom";
    byId("settings-gpu-memory-custom").value = String(memoryBudget === "auto" ? DEFAULT_CUSTOM_GPU_MEMORY_GIB : memoryBudget);
    byId("settings-gpu-memory-custom-field").classList.toggle("hidden", memoryBudget === "auto" || presetBudget);
    byId("settings-execution-override").value = EXECUTION_OVERRIDES.has(shell.preferences.executionOverride)
      ? shell.preferences.executionOverride
      : "auto";
    byId("settings-roi-preview").value = ROI_PREVIEW_MODES.has(shell.preferences.roiPreview)
      ? shell.preferences.roiPreview
      : "fit";
    byId("settings-auto-updates").checked = shell.preferences.updates.checkAutomatically;
    renderThemeOptions();
    renderAccentOptions();
    renderFolderSettings();
    renderPresetOptions();
    renderShortcutList();
  }

  async function syncLibraryTestPatterns() {
    try {
      const response = await fetch("/api/library/test-patterns", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: shell.preferences.libraryTestPatterns === true }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      await document.querySelector("#library-frame")?.contentWindow?.HDRLibrary?.refreshPins?.();
    } catch (error) {
      console.warn("Could not sync the Library test-pattern folder.", error);
    }
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character]));
  }

  function normalizeDocumentLink(link, currentPath) {
    if (/^https?:\/\//i.test(link)) return { href: link, external: true };
    if (link.startsWith("#")) return { href: link, external: false };
    try {
      const resolved = new URL(link, `https://docs.local/${currentPath}`);
      return { href: resolved.pathname.replace(/^\//, ""), external: false };
    } catch { return { href: "#", external: false }; }
  }

  function inlineMarkdown(value, currentPath) {
    let html = escapeHtml(value);
    html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
    html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, label, link) => {
      const target = normalizeDocumentLink(link, currentPath);
      if (target.external) return `<a href="${escapeHtml(target.href)}" target="_blank" rel="noreferrer">${label}</a>`;
      if (target.href.startsWith("#")) return `<a href="${escapeHtml(target.href)}">${label}</a>`;
      return `<a href="#" data-help-document="${escapeHtml(target.href)}">${label}</a>`;
    });
    return html;
  }

  function renderMarkdown(markdown, currentPath) {
    const lines = String(markdown).replace(/\r/g, "").split("\n");
    const output = [];
    let paragraph = [];
    let listType = "";
    let code = false;
    const flushParagraph = () => {
      if (paragraph.length) output.push(`<p>${inlineMarkdown(paragraph.join(" "), currentPath)}</p>`);
      paragraph = [];
    };
    const closeList = () => { if (listType) output.push(`</${listType}>`); listType = ""; };
    for (const line of lines) {
      if (line.startsWith("```")) {
        flushParagraph(); closeList();
        output.push(code ? "</code></pre>" : "<pre><code>");
        code = !code;
        continue;
      }
      if (code) { output.push(`${escapeHtml(line)}\n`); continue; }
      const heading = line.match(/^(#{1,4})\s+(.+)$/);
      const bullet = line.match(/^\s*[-*]\s+(.+)$/);
      const ordered = line.match(/^\s*\d+\.\s+(.+)$/);
      if (heading) {
        flushParagraph(); closeList();
        const level = heading[1].length;
        output.push(`<h${level}>${inlineMarkdown(heading[2], currentPath)}</h${level}>`);
      } else if (bullet || ordered) {
        flushParagraph();
        const nextType = ordered ? "ol" : "ul";
        if (listType !== nextType) { closeList(); listType = nextType; output.push(`<${listType}>`); }
        output.push(`<li>${inlineMarkdown((bullet || ordered)[1], currentPath)}</li>`);
      } else if (!line.trim()) {
        flushParagraph(); closeList();
      } else {
        paragraph.push(line.trim());
      }
    }
    flushParagraph(); closeList();
    if (code) output.push("</code></pre>");
    return output.join("\n");
  }

  async function documentText(path) {
    if (shell.docs.has(path)) return shell.docs.get(path);
    const response = await fetch(`/docs/${path}`);
    if (!response.ok) throw new Error(`Documentation returned HTTP ${response.status}.`);
    const text = await response.text();
    shell.docs.set(path, text);
    return text;
  }

  function renderHelpNavigation(query = "", matchedPaths = null) {
    const navigation = byId("help-navigation");
    navigation.replaceChildren();
    for (const [groupLabel, topics] of HELP_TOPICS) {
      const filtered = topics.filter(([title, path]) => !query || matchedPaths?.has(path) || title.toLowerCase().includes(query));
      if (!filtered.length) continue;
      const group = document.createElement("section");
      group.className = "help-nav-group";
      const heading = document.createElement("strong");
      heading.textContent = groupLabel;
      group.append(heading);
      for (const [title, path] of filtered) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = title;
        button.classList.toggle("active", path === shell.activeDocument);
        button.addEventListener("click", () => loadDocument(path));
        group.append(button);
      }
      navigation.append(group);
    }
  }

  async function loadDocument(path) {
    shell.activeDocument = path;
    renderHelpNavigation();
    const article = byId("help-document");
    article.innerHTML = "<p>Loading documentation…</p>";
    try {
      article.innerHTML = renderMarkdown(await documentText(path), path);
      article.scrollTop = 0;
      article.focus({ preventScroll: true });
    } catch (error) {
      article.innerHTML = `<h1>Documentation unavailable</h1><p>${escapeHtml(error?.message || "This topic could not be loaded.")}</p>`;
    }
  }

  async function searchHelp() {
    const query = byId("help-search").value.trim().toLowerCase();
    if (query.length < 2) { renderHelpNavigation(); return; }
    const allTopics = HELP_TOPICS.flatMap(([, topics]) => topics);
    const results = await Promise.all(allTopics.map(async ([title, path]) => {
      try {
        const text = await documentText(path);
        const index = text.toLowerCase().indexOf(query);
        if (index < 0 && !title.toLowerCase().includes(query)) return null;
        const plain = text.replace(/[#*`\[\]()]/g, " ").replace(/\s+/g, " ");
        const plainIndex = plain.toLowerCase().indexOf(query);
        const excerpt = plainIndex >= 0 ? plain.slice(Math.max(0, plainIndex - 60), plainIndex + query.length + 100) : "Matching topic";
        return { title, path, excerpt };
      } catch { return null; }
    }));
    const matches = results.filter(Boolean);
    renderHelpNavigation(query, new Set(matches.map((result) => result.path)));
    const article = byId("help-document");
    article.replaceChildren();
    const heading = document.createElement("h1");
    heading.textContent = matches.length ? `${matches.length} result${matches.length === 1 ? "" : "s"} for “${query}”` : `No results for “${query}”`;
    article.append(heading);
    const list = document.createElement("div");
    list.className = "help-search-results";
    for (const result of matches) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "help-search-result";
      const title = document.createElement("strong"); title.textContent = result.title;
      const excerpt = document.createElement("span"); excerpt.textContent = `…${result.excerpt}…`;
      button.append(title, excerpt);
      button.addEventListener("click", () => { byId("help-search").value = ""; loadDocument(result.path); });
      list.append(button);
    }
    article.append(list);
  }

  async function openProjectWebsite(url = PROJECT_URL) {
    try {
      if (shell.desktop?.openProjectWebsite) {
        const result = await shell.desktop.openProjectWebsite(url);
        if (window.HDRStatus.get("external-link")?.severity === "error") {
          window.HDRStatus.post({ id: "external-link", severity: "success", message: "External link opened." });
        }
        return result;
      }
      return window.open(url, "_blank", "noopener,noreferrer");
    } catch (error) {
      window.HDRStatus.post({
        id: "external-link",
        severity: "error",
        message: error?.message || "That external link could not be opened.",
      });
      return null;
    }
  }

  async function checkForUpdates({ force = false, manual = false } = {}) {
    const status = byId("settings-update-status");
    const button = byId("settings-check-updates");
    if (!shell.desktop?.checkForUpdates) {
      if (manual) status.textContent = "Update checking is available after HDR Finisher is relaunched.";
      return null;
    }
    if (button.disabled) return null;
    if (manual) status.textContent = "Checking GitHub…";
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    let timeoutId = 0;
    try {
      const timeout = new Promise((_, reject) => {
        timeoutId = window.setTimeout(() => reject(new Error("Update check timed out.")), 12000);
      });
      const result = await Promise.race([shell.desktop.checkForUpdates({ force }), timeout]);
      if (result.status === "available") {
        status.textContent = `Version ${result.latestVersion} is available (installed: ${result.currentVersion}).`;
        const dismissed = shell.preferences.updates.dismissedVersion === result.latestVersion;
        if (manual || !dismissed) {
          byId("update-notice-detail").textContent = `Version ${result.latestVersion} is available; you have ${result.currentVersion}.`;
          byId("update-notice").dataset.version = result.latestVersion;
          byId("update-notice").dataset.url = result.releaseUrl;
          byId("update-notice").classList.remove("hidden");
        }
      } else if (result.status === "current") {
        status.textContent = `HDR Finisher ${result.currentVersion} is up to date.`;
        byId("update-notice").classList.add("hidden");
        delete byId("update-notice").dataset.version;
        delete byId("update-notice").dataset.url;
      } else if (result.status === "managed") {
        status.textContent = result.message || "Updates are managed by your software center.";
        byId("update-notice").classList.add("hidden");
      } else {
        status.textContent = "Could not check for updates. Check your connection and try again.";
      }
      return result;
    } catch (error) {
      console.warn("GitHub update check did not complete.", error);
      status.textContent = error?.message === "Update check timed out."
        ? "Update check timed out. Relaunch HDR Finisher and try again."
        : "Could not check for updates. Check your connection and try again.";
      return null;
    } finally {
      window.clearTimeout(timeoutId);
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }

  function bindUi() {
    byId("settings-open").addEventListener("click", () => openSettings());
    byId("help-open").addEventListener("click", () => openHelp());
    byId("settings-close").addEventListener("click", () => byId("settings-dialog").close());
    byId("help-close").addEventListener("click", () => byId("help-dialog").close());
    for (const dialog of [byId("settings-dialog"), byId("help-dialog")]) {
      dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
    }
    document.querySelectorAll("[data-settings-tab]").forEach((button) => button.addEventListener("click", () => selectSettingsTab(button.dataset.settingsTab)));
    byId("hdr-reference-white").addEventListener("change", (event) => {
      shell.preferences.defaultReferenceWhiteNits = Number(event.target.value) === 100 ? 100 : 203;
      persistPreferences();
    });
    byId("settings-app-memory").addEventListener("change", event => {
      if (event.target.reportValidity()) void setAppMemory(Math.round(Number(event.target.value)*1e9));
    });
    byId("settings-app-memory-default").addEventListener("click", () => void setAppMemory(null));
    byId("settings-rendering-mode").addEventListener("change", (event) => {
      shell.preferences.renderingMode = event.target.value;
      persistPreferences();
    });
    byId("settings-preview-resolution").addEventListener("change", (event) => {
      shell.preferences.previewResolution = PREVIEW_RESOLUTIONS.has(event.target.value) ? event.target.value : "auto";
      persistPreferences();
    });
    byId("settings-faster-dragging").addEventListener("change", (event) => {
      shell.preferences.fasterDragging = event.target.checked === true;
      persistPreferences();
    });
    byId("settings-library-test-patterns").addEventListener("change", async (event) => {
      const enabled = event.target.checked === true;
      const status = byId("settings-library-test-patterns-status");
      event.target.disabled = true;
      status.textContent = "Preparing the Library folder…";
      try {
        await shell.libraryTestPatternsSync;
        const response = await fetch("/api/library/test-patterns", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(typeof result.detail === "string" ? result.detail : "Could not update the Library test-pattern folder.");
        shell.preferences.libraryTestPatterns = enabled;
        if (!await persistPreferences()) throw new Error("The Library test-pattern setting could not be saved.");
        await document.querySelector("#library-frame")?.contentWindow?.HDRLibrary?.refreshPins?.();
        status.textContent = enabled ? "Test Patterns is pinned in the Library." : "Test Patterns is hidden from the Library. Its files remain on disk.";
      } catch (error) {
        event.target.checked = shell.preferences.libraryTestPatterns === true;
        status.textContent = error.message || "Could not update the Library test-pattern folder.";
      } finally {
        event.target.disabled = false;
      }
    });
    byId("settings-gpu-memory-limit").addEventListener("change", (event) => {
      const custom = event.target.value === "custom";
      byId("settings-gpu-memory-custom-field").classList.toggle("hidden", !custom);
      if (custom) {
        const input = byId("settings-gpu-memory-custom");
        const existing = shell.preferences.maximumGpuMemoryGiB;
        shell.preferences.maximumGpuMemoryGiB = existing === "auto" ? DEFAULT_CUSTOM_GPU_MEMORY_GIB : normalizeGpuMemoryGiB(existing);
        input.value = String(shell.preferences.maximumGpuMemoryGiB);
        input.focus();
      } else {
        shell.preferences.maximumGpuMemoryGiB = normalizeGpuMemoryGiB(event.target.value);
      }
      persistPreferences();
    });
    byId("settings-gpu-memory-custom").addEventListener("change", (event) => {
      const normalized = normalizeGpuMemoryGiB(event.target.value);
      shell.preferences.maximumGpuMemoryGiB = normalized === "auto" ? DEFAULT_CUSTOM_GPU_MEMORY_GIB : normalized;
      event.target.value = String(shell.preferences.maximumGpuMemoryGiB);
      persistPreferences();
    });
    byId("settings-execution-override").addEventListener("change", (event) => {
      shell.preferences.executionOverride = EXECUTION_OVERRIDES.has(event.target.value)
        ? event.target.value
        : "auto";
      persistPreferences();
      shell.onExecutionOverrideChange?.(shell.preferences.executionOverride);
    });
    byId("settings-roi-preview").addEventListener("change", (event) => {
      shell.preferences.roiPreview = ROI_PREVIEW_MODES.has(event.target.value)
        ? event.target.value
        : "fit";
      persistPreferences();
      shell.onRoiPreviewChange?.(shell.preferences.roiPreview);
    });
    byId("settings-auto-updates").addEventListener("change", (event) => {
      shell.preferences.updates.checkAutomatically = event.target.checked;
      persistPreferences();
    });
    byId("shortcut-search").addEventListener("input", renderShortcutList);
    byId("shortcuts-reset-all").addEventListener("click", async () => {
      if (!await window.HDRDialogs.confirm(
        "Reset every keyboard shortcut to its default?",
        { title: "Reset shortcuts", confirmLabel: "Reset", destructive: true },
      )) return;
      shell.preferences.shortcuts = {};
      persistPreferences();
      renderShortcutList();
    });
    byId("shortcut-save-preset").addEventListener("click", async () => {
      const name = (await window.HDRDialogs.prompt(
        "Shortcut preset name", "", { title: "Save shortcut preset", confirmLabel: "Save" },
      ))?.trim();
      if (!name) return;
      shell.preferences.shortcutPresets[name.slice(0, 80)] = resolvedShortcutMap();
      persistPreferences();
      renderPresetOptions();
      byId("shortcut-preset").value = name.slice(0, 80);
    });
    byId("shortcut-load-preset").addEventListener("click", () => {
      const name = byId("shortcut-preset").value;
      if (!name || !shell.preferences.shortcutPresets[name]) return;
      shell.preferences.shortcuts = clone(shell.preferences.shortcutPresets[name]);
      persistPreferences();
      renderShortcutList();
    });
    let helpTimer = 0;
    byId("help-search").addEventListener("input", () => {
      window.clearTimeout(helpTimer);
      helpTimer = window.setTimeout(searchHelp, 180);
    });
    byId("help-github").addEventListener("click", () => openProjectWebsite());
    byId("help-document").addEventListener("click", (event) => {
      const docLink = event.target.closest("[data-help-document]");
      if (docLink) { event.preventDefault(); loadDocument(docLink.dataset.helpDocument); return; }
      const external = event.target.closest('a[target="_blank"]');
      if (external && shell.desktop?.openDocumentation) {
        event.preventDefault();
        if (external.href.startsWith(PROJECT_URL)) openProjectWebsite(external.href);
        else shell.desktop.openDocumentation(external.href).then(() => {
          if (window.HDRStatus.get("external-link")?.severity === "error") {
            window.HDRStatus.post({ id: "external-link", severity: "success", message: "Documentation opened." });
          }
        }).catch((error) => window.HDRStatus.post({
          id: "external-link",
          severity: "error",
          message: error?.message || "That documentation link could not be opened.",
        }));
      }
    });
    byId("frame-toggle").addEventListener("click", toggleFramePopover);
    byId("frame-close").addEventListener("click", () => closeFramePopover());
    byId("frame-custom-swatch").addEventListener("input", (event) => setCustomFrameColor(event.target.value));
    byId("frame-custom-hex").addEventListener("change", (event) => {
      let value = event.target.value.trim();
      if (value && !value.startsWith("#")) value = `#${value}`;
      if (HEX_COLOR_PATTERN.test(value)) setCustomFrameColor(value);
      else event.target.value = shell.preferences.viewerFrame.customColor;
    });
    document.addEventListener("click", (event) => {
      if (!byId("frame-popover").classList.contains("hidden") && !event.target.closest("#frame-popover, #frame-toggle")) closeFramePopover({ restoreFocus: false });
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !byId("frame-popover").classList.contains("hidden")) closeFramePopover();
    });
    byId("settings-check-updates").addEventListener("click", () => checkForUpdates({ force: true, manual: true }));
    byId("settings-open-releases").addEventListener("click", () => openProjectWebsite(`${PROJECT_URL}/releases`));
    byId("update-notice-open").addEventListener("click", () => openProjectWebsite(byId("update-notice").dataset.url));
    byId("update-notice-dismiss").addEventListener("click", () => {
      shell.preferences.updates.dismissedVersion = byId("update-notice").dataset.version || "";
      byId("update-notice").classList.add("hidden");
      persistPreferences();
    });
    window.addEventListener("keydown", handleShortcutKeydown, true);
    window.addEventListener("keyup", handleShortcutKeyup, true);
    window.addEventListener("blur", releaseHeldActions);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) releaseHeldActions();
    });
  }

  async function init(options = {}) {
    shell.desktop = options.desktop || null;
    shell.onPreferencesChanged = options.onPreferencesChanged || (() => {});
    shell.adjustControl = options.adjustControl || (() => false);
    shell.preferences = await loadPreferences();
    shell.savedPreferences = clone(shell.preferences);
    byId("settings-developed-badge").addEventListener("change", event => {
      shell.preferences.developedBadge = event.target.value === "always" ? "always" : "hover";
      persistPreferences();
    });
    shell.libraryTestPatternsSync = syncLibraryTestPatterns();
    applyTheme(shell.preferences.theme);
    document.documentElement.dataset.developedBadge = shell.preferences.developedBadge;
    window.HDRAppearance.apply(shell.preferences.accent);
    applyFrameColor();
    renderFramePresets();
    if (shell.desktop?.getDefaultPresetDirectory) {
      try { shell.defaultPresetDirectory = await shell.desktop.getDefaultPresetDirectory(); } catch {}
    }
    shell.commands = [...(options.commands || []), ...buildControlCommands()];
    shell.commandMap = new Map(shell.commands.map((command) => [command.id, command]));
    bindUi();
    renderSettings();
    renderHelpNavigation();
    renderMenuShortcuts();
    shell.onPreferencesChanged(clone(shell.preferences), { initial: true });
    if (shell.preferences.updates.checkAutomatically) window.setTimeout(() => checkForUpdates(), 900);
    return clone(shell.preferences);
  }

  function setGradeAutosave(value) {
    shell.preferences.gradeAutosave = Boolean(value);
    persistPreferences();
  }

  function setRenderingModePreference(mode, { saved = false } = {}) {
    if (!["auto", "gpu", "cpu"].includes(mode) || !shell.preferences) return;
    shell.preferences.renderingMode = mode;
    if (saved) {
      shell.savedPreferences.renderingMode = mode;
      publishPreferences();
    } else {
      persistPreferences();
    }
    if (byId("settings-rendering-mode")) byId("settings-rendering-mode").value = mode;
  }

  function setPreviewResolutionPreference(value) {
    const normalized = String(value);
    if (normalized !== "auto" && !PREVIEW_RESOLUTIONS.has(normalized) || !shell.preferences) return;
    shell.preferences.previewResolution = normalized;
    persistPreferences();
    if (byId("settings-preview-resolution")) byId("settings-preview-resolution").value = normalized;
  }

  function setFasterDragging(value) {
    if (typeof value !== "boolean" || !shell.preferences) return;
    shell.preferences.fasterDragging = value;
    persistPreferences();
    if (byId("settings-faster-dragging")) byId("settings-faster-dragging").checked = value;
  }

  function setNavigationWindowPreference(value) {
    if (!["auto", "always", "off"].includes(value) || !shell.preferences) return;
    shell.preferences.navigationWindow = value;
    persistPreferences();
  }

  async function listGradingPresets(groupId) {
    if (shell.desktop?.listGradingPresets) return shell.desktop.listGradingPresets(groupId);
    const presets = shell.preferences.gradingPresets[groupId];
    return Array.isArray(presets) ? clone(presets).sort((left, right) => left.name.localeCompare(right.name)) : [];
  }

  async function saveGradingPreset(preset) {
    if (shell.desktop?.saveGradingPreset) return shell.desktop.saveGradingPreset(preset);
    const group = Array.isArray(shell.preferences.gradingPresets[preset.groupId])
      ? shell.preferences.gradingPresets[preset.groupId]
      : [];
    const existing = group.findIndex((candidate) => candidate.name.toLocaleLowerCase() === preset.name.toLocaleLowerCase());
    const saved = { id: existing >= 0 ? group[existing].id : `browser-${crypto.randomUUID()}`, ...clone(preset) };
    if (existing >= 0) { const {grade_backups = [], ...original} = group[existing]; saved.grade_backups = [...grade_backups, clone(original)]; group[existing] = saved; }
    else group.push(saved);
    shell.preferences.gradingPresets[preset.groupId] = group;
    persistPreferences();
    return clone(saved);
  }

  async function deleteGradingPreset(preset) {
    if (shell.desktop?.deleteGradingPreset) return shell.desktop.deleteGradingPreset(preset.id);
    const group = shell.preferences.gradingPresets[preset.groupId] || [];
    shell.preferences.gradingPresets[preset.groupId] = group.filter((candidate) => candidate.id !== preset.id);
    persistPreferences();
    return true;
  }

  window.HDRApplicationShell = Object.freeze({
    init,
    openSettings,
    openHelp,
    checkForUpdates,
    setRenderingModePreference,
    setGradeAutosave,
    setPreviewResolutionPreference,
    setFasterDragging,
    setNavigationWindowPreference,
    listGradingPresets,
    saveGradingPreset,
    deleteGradingPreset,
    shortcutLabel: id => { const value = shortcutFor(id); return value ? displayShortcut(value) : ""; },
    preferences: () => clone(shell.preferences),
  });
}());
