"""Assemble a standalone, offline review with existing app visual tokens."""
from base64 import b64encode
import json
from pathlib import Path

CODEBASE = Path(__file__).resolve().parents[2]


def inline(path):
    return b64encode(path.read_bytes()).decode("ascii")


def write(output, receipt):
    frontend = CODEBASE / "frontend"
    fonts = frontend / "assets/fonts/afacad"
    font = inline(fonts / "Afacad[wght].ttf")
    tokens = (frontend / "visual-tokens.css").read_text(encoding="utf-8")
    tokens = "\n".join(line for line in tokens.splitlines() if not line.startswith("@font-face"))
    tokens += f'\n@font-face {{ font-family: Afacad; src: url(data:font/ttf;base64,{font}) format("truetype"); font-weight: 100 900; font-display: swap; }}'
    tokens += "\n/* Bundled Afacad license\n" + (fonts / "OFL.txt").read_text(encoding="utf-8") + "\n*/"
    paths = sorted({v for row in receipt["rows"] for entries in row["images"].values() for v in entries.values()})
    payload = dict(receipt, assets={p: "data:image/png;base64," + inline(output / p) for p in paths})
    serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    template = Path(__file__).with_name("clean_grain_artifacts_review.html").read_text(encoding="utf-8")
    (output / "index.html").write_text(template.replace("/*TOKENS*/", tokens).replace("/*DATA*/", serialized), encoding="utf-8")
