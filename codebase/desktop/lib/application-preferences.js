const os = require("node:os");

const DEFAULT_APPLICATION_PREFERENCES = Object.freeze({
  schemaVersion: 3,
  theme: "modern-dark",
  accent: { preset: "purple", color: "#9b7bff" },
  defaultReferenceWhiteNits: 203,
  renderingMode: "auto",
  previewResolution: "auto",
  fasterDragging: false,
  libraryTestPatterns: false,
  developedBadge: "hover",
  navigationWindow: "auto",
  maximumGpuMemoryGiB: "auto",
  appMemoryBytes: null,
  openStageTimings: {},
  folders: { projectSave: "", projectImport: "", fileSave: "", fileImport: "", presetSave: "" },
  shortcuts: {},
  shortcutPresets: {},
  updates: { checkAutomatically: true, dismissedVersion: "" },
});

function cleanFolderPreferences(value) {
  return Object.fromEntries(["projectSave", "projectImport", "fileSave", "fileImport", "presetSave"].map((key) => {
    const candidate = typeof value?.[key] === "string" ? value[key] : "";
    return [key, candidate.length <= 4096 ? candidate : ""];
  }));
}

function cleanShortcutMap(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([action, shortcut]) => (
    typeof action === "string" && action.length <= 240 && typeof shortcut === "string" && shortcut.length <= 100
  )).slice(0, 1000));
}

function defaultAppMemoryBytes() {
  return process.platform === "win32" && process.env.HDR_FINISHER_MEMORY_PROFILE !== "unified-8gb"
    ? 6_000_000_000 : 4_000_000_000;
}

function clampAppMemoryBytes(bytes) {
  if (!Number.isSafeInteger(bytes)) return null;
  const minimum = defaultAppMemoryBytes();
  const ram = os.totalmem();
  const maximum = Math.max(minimum, ram - Math.max(2_000_000_000, Math.floor(ram / 10)));
  return Math.min(Math.max(minimum, bytes), maximum);
}

function sanitizeOpenStageTimings(value) {
  const timings = {};
  for (const kind of ["raw", "image", "project"]) {
    const input = value?.[kind];
    if (!input || typeof input !== "object") continue;
    timings[kind] = Object.fromEntries(["start", "decode", "finish", "draw"].flatMap((stage) => {
      const samples = input[stage];
      return Array.isArray(samples) ? [[stage, samples.slice(-5)
        .filter((ms) => Number.isFinite(ms) && ms >= 100 && ms <= 120000).map(Math.round)]] : [];
    }));
  }
  return timings;
}

function sanitizeApplicationPreferences(value = {}) {
  const tiers = ["1024", "2048", "4096", "full"];
  const presets = value.shortcutPresets && typeof value.shortcutPresets === "object" && !Array.isArray(value.shortcutPresets)
    ? Object.fromEntries(Object.entries(value.shortcutPresets).filter(([name, shortcuts]) => (
      typeof name === "string" && name.trim() && name.length <= 80 && shortcuts && typeof shortcuts === "object"
    )).slice(0, 50).map(([name, shortcuts]) => [name, cleanShortcutMap(shortcuts)]))
    : {};
  return {
    accent: (() => {
      const presets = {"purple":"#9b7bff", "burnt-orange":"#d0612a", "blue-gray":"#566481", "coating-blue":"#38a3dc"};
      const choice = value.accent;
      if (Object.hasOwn(presets, choice?.preset)) return {preset:choice.preset, color:presets[choice.preset]};
      if (choice?.preset === "custom" && /^#[0-9a-f]{6}$/i.test(choice.color)) return {preset:"custom", color:choice.color.toLowerCase()};
      return {preset:"purple", color:presets["purple"]};
    })(),
    schemaVersion: 3,
    theme: ["modern-dark", "default-light", "studio-gray"].includes(value.theme) ? value.theme : "modern-dark",
    defaultReferenceWhiteNits: Number(value.defaultReferenceWhiteNits) === 100 ? 100 : 203,
    renderingMode: ["auto", "gpu", "cpu"].includes(value.renderingMode) ? value.renderingMode : "auto",
    previewResolution: tiers.includes(String(value.previewResolution)) ? String(value.previewResolution) : "auto",
    fasterDragging: value.fasterDragging === true,
    libraryTestPatterns: value.libraryTestPatterns === true,
    developedBadge: value.developedBadge === "always" ? "always" : "hover",
    gradeAutosave: value.gradeAutosave !== false,
    navigationWindow: ["auto", "always", "off"].includes(value.navigationWindow) ? value.navigationWindow : "auto",
    appMemoryBytes: clampAppMemoryBytes(value.appMemoryBytes),
    openStageTimings: sanitizeOpenStageTimings(value.openStageTimings),
    maximumGpuMemoryGiB: (() => {
      if (value.maximumGpuMemoryGiB === "auto") return "auto";
      const numeric = Number(value.maximumGpuMemoryGiB);
      return Number.isFinite(numeric) && numeric >= 0.25 && numeric <= 64
        ? Math.round(numeric * 100) / 100
        : "auto";
    })(),
    folders: cleanFolderPreferences(value.folders),
    shortcuts: cleanShortcutMap(value.shortcuts),
    shortcutPresets: presets,
    updates: {
      checkAutomatically: value.updates?.checkAutomatically !== false,
      dismissedVersion: typeof value.updates?.dismissedVersion === "string" && value.updates.dismissedVersion.length <= 40
        ? value.updates.dismissedVersion
        : "",
    },
  };
}

module.exports = { DEFAULT_APPLICATION_PREFERENCES, defaultAppMemoryBytes, sanitizeApplicationPreferences, sanitizeOpenStageTimings };
