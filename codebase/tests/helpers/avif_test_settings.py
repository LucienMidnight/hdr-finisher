"""Shared encoding controls for delivery tests, not production defaults."""
import json
from pathlib import Path

_PRESETS = json.loads(Path(__file__).with_name("avif-test-settings.json").read_text(encoding="utf-8"))
WEB_DEFAULT_AVIF = _PRESETS["web_default"]


def agreement_encoding(format_name, **options):
    """Match encoding controls for both ExportSettings and ProofArtifactRequest."""
    if format_name == "avif_gain_map":
        options.update(_PRESETS["maximum_fidelity"])
    return {"format": format_name, **options}
