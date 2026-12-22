const fs = require("node:fs");
const path = require("node:path");

// BrowserWindow needs its colour before the renderer or its CSS engine
// exists. Read just the opaque --app swatches from the splash stylesheet.
function readWindowBackgrounds(isPackaged) {
  const file = path.join(__dirname, isPackaged ? "../shared" : "../../frontend", "visual-tokens.css");
  const css = fs.readFileSync(file, "utf8").replace(/\/\*[^]*?\*\//g, "");
  const themes = new Map();
  for (const [, theme, body] of css.matchAll(/\[data-theme="([\w-]+)"\]\s*\{([^{}]*)\}/g)) {
    const colour = body.match(/--app:\s*(#[0-9a-f]{6})\s*;/i);
    if (colour) themes.set(theme, colour[1]);
  }
  const splash = css.match(/--splash-background:\s*(#[0-9a-f]{6})\s*;/i)?.[1];
  return { themes, splash };
}

module.exports = { readWindowBackgrounds };
