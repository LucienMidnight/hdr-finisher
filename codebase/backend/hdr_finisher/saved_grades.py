"""Section recovery used only by projects.validate_saved; live edits stay strict."""
from copy import deepcopy
import re
from pydantic import ValidationError
from .config import APP_VERSION

SECTION_NAMES = {
    "tone": "Tone", "highlight": "Highlight Compression", "tone_equalizer": "Exposure Bands",
    "color": "Color", "hsl": "HSL", "curves": "Curves", "color_grading": "Color Grading",
    "detail": "Detail", "black_and_white": "Black & White", "film_look": "Film Look",
    "vignette": "Vignette",
}
SECTION_VERSIONS = {name: 1 for name in (
    *SECTION_NAMES, "geometry", "local_adjustments", "repairs", "denoise",
    "source", "interpretation_override", "framing", "sdr_match")}
SECTION_VERSIONS.update(hsl=2, local_adjustments=2)  # Spatial feather extends beyond hue qualification.
SECTION_VERSIONS.update(denoise=2)  # One Denoise for both renditions (Steve, December 5, 2026).
# Removed controls' neutral values, for notices only; never converts an old grade.
REMOVED_DEFAULTS = {
    "lift": 0, "gamma": 0, "gain": 0, "shadow_lift": 0, "shadow": 0,
    "lift_pivot": -2, "gamma_pivot": 0, "gain_pivot": 2,
    "lift_range": 4, "gamma_range": 4.25, "gain_range": 4,
    "primaries_section_enabled": True,
}

# Historical neutral values are used for notices only. No settings are converted.
PANEL_DEFAULTS = {'FilmLookAdjustments': {'reference_model': 'custom',
                         'look_strength': 100.0,
                         'print_strength': 0.0,
                         'print_contrast': 0.0,
                         'print_toe': 0.0,
                         'print_shoulder': 0.0,
                         'color_density': 0.0,
                         'red_response': 0.0,
                         'green_response': 0.0,
                         'blue_response': 0.0,
                         'highlight_desaturation': 0.0,
                         'shadow_desaturation': 0.0,
                         'grain_enabled': True,
                         'grain_amount': 0.0,
                         'grain_size': 50.0,
                         'grain_softness': 25.0,
                         'grain_chroma': 0.0,
                         'grain_film_format': '35mm',
                         'grain_capture_geometry': 'frame',
                         'grain_film_type': 'color_negative',
                         'grain_custom_width_mm': 36.0,
                         'grain_custom_height_mm': 24.0,
                         'grain_shadow_response': 100.0,
                         'grain_midtone_response': 100.0,
                         'grain_highlight_response': 100.0,
                         'grain_view_map': False,
                         'film_resolution': 100.0,
                         'halation_enabled': True,
                         'halation_amount': 0.0,
                         'halation_sensitivity': 75.0,
                         'halation_radius': 0.2,
                         'halation_hue_offset': 0.0,
                         'halation_saturation': 75.0,
                         'halation_view_map': False,
                         'bloom_enabled': True,
                         'bloom_amount': 0.0,
                         'bloom_sensitivity': 80.0,
                         'bloom_radius': 0.5,
                         'bloom_highlight_detail': 75.0,
                         'image_structure_enabled': True,
                         'image_softness': 0,
                         'microcontrast': 0},
 'SDRAdjustments': {'rendering_version': 'highlight_v2',
                    'base_section_enabled': True,
                    'use_authored_base': True,
                    'highlight_recovery': 0.6,
                    'highlight_compression_start_percent': 50.0,
                    'highlight_compression_source_peak_percent': 100.0,
                    'highlight_compression_manual_peak_percent': 100.0,
                    'tone_contrast': 1.0,
                    'tone_skew': 0.0,
                    'shadow': 0.0,
                    'tone_mapper': 'filmic'},
 'DenoiseAnalysisSettings': {'algorithm_version': 'adaptive-atrous-v1',
                             'preset': 'photo_fine',
                             'levels': 2,
                             'noise_threshold': 3.0,
                             'luma_sigma': 0.035,
                             'chroma_sigma': 0.035}}

def removed_default(original, loc):
    field = str(loc[-1])
    if "film_look" in loc:
        return PANEL_DEFAULTS["FilmLookAdjustments"].get(field)
    if "denoise" in loc or "analysis" in loc:
        return PANEL_DEFAULTS["DenoiseAnalysisSettings"].get(field)
    if "sdr" in loc:
        return REMOVED_DEFAULTS.get(field, PANEL_DEFAULTS["SDRAdjustments"].get(field))
    return REMOVED_DEFAULTS.get(field)

def whole_grade_fallback(report):
    return any(i["section"] == "Saved grade" and i["kind"] == "unreadable" and not i["path"] for i in (report or {}).get("issues", []))

def section(field):
    if field in REMOVED_DEFAULTS:
        return "tone"
    if field.startswith("highlight_compression") or field in ("highlight_section_enabled", "highlight_recovery"):
        return "highlight"
    if field.startswith("tone_equalizer"):
        return "tone_equalizer"
    if field.endswith("_curve") or field == "curves_section_enabled":
        return "curves"
    for name in ("color_grading", "black_and_white", "film_look", "vignette", "detail", "hsl"):
        if field == name or field == name + "_section_enabled":
            return name
    if field in ("exposure", "contrast", "contrast_pivot", "blacks", "tone_section_enabled") or field.startswith(("shadows", "midtones", "highlights", "tone_")):
        return "tone"
    return "color"

def version(value):
    return tuple(int(n) for n in re.findall(r"\d+", str(value))[:3])

def notice(value):
    return getattr(value, "_saved_grade_notice", None)

def _at(data, path):
    for key in path:
        if isinstance(data, dict) and key in data or isinstance(data, list) and isinstance(key, int) and 0 <= key < len(data):
            data = data[key]
        else:
            return None
    return data

def _remove(data, path):
    parent = _at(data, path[:-1])
    if isinstance(parent, dict) and path[-1] in parent:
        del parent[path[-1]]
        return True
    return False

def _boundary(model, data, loc):
    """Return panel path, member fields and a human label."""
    name = model.__name__
    prefix = ("global_adjustments",) if name == "EditDocument" else ()
    offset = len(prefix)
    if name in ("HDRAdjustments", "SDRAdjustments"):
        group = section(str(loc[0])) if loc else "highlight"
        fields = [f for f in model.model_fields if section(f) == group]
        return (), fields, SECTION_NAMES[group]
    if (name == "AdjustmentState" or name == "EditDocument" and loc[:1] == prefix) and len(loc) > offset:
        lane = loc[offset]
        if lane in ("hdr", "sdr"):
            if not isinstance(_at(data, prefix + (lane,)), dict):
                return prefix, [lane], lane.upper() + " grade"
            group = section(str(loc[offset+1])) if len(loc) > offset+1 else "highlight"
            from .models import HDRAdjustments, SDRAdjustments
            cls = HDRAdjustments if lane == "hdr" else SDRAdjustments
            return prefix + (lane,), [f for f in cls.model_fields if section(f) == group], lane.upper() + " " + SECTION_NAMES[group]
        if lane == "shared":
            key = loc[offset+1] if len(loc) > offset+1 else "geometry"
            return prefix + ("shared",), [key], "Geometry" if key == "geometry" else "Shared settings"
    if name == "EditDocument" and loc and loc[0] in ("local_adjustments", "repairs"):
        key = loc[0]
        index = loc[1] if len(loc) > 1 and isinstance(loc[1], int) else None
        item = _at(data, (key, index)) if index is not None else None
        label = ("Local adjustment" if key == "local_adjustments" else "Retouch repair")
        if isinstance(item, dict):
            label += " " + str(item.get("name") or item.get("id") or index+1)
        return (key,), [index] if index is not None else [], label
    if name == "AdjustmentState" and loc and loc[0] == "shared":
        return (), ["shared"], "Shared settings"
    if name == "EditDocument" and len(loc) > 1 and loc[0] == "source":
        if loc[1] in ("raw_import_settings", "luminance"):
            return ("source",), [loc[1]], "RAW development" if loc[1] == "raw_import_settings" else "Source luminance"
    key = loc[0] if loc else None
    labels = {"denoise": "Denoise", "source": "Source settings", "framing": "Framing",
              "interpretation_override": "Source interpretation", "sdr_match": "SDR Match"}
    return (), [key] if key else [], labels.get(key, "Saved grade")

_GROUPED = {"look": "Some settings from an older version were replaced. It may look a little different.",
            "unreadable": "Some settings could not be read and were left out."}


def summary_lines(issues):
    """What people read: one line per section. Several replaced or unreadable
    settings in one section become one short line; the issues keep each
    setting for the app's own choices."""
    groups = {}
    for item in issues:
        groups.setdefault((item["section"], item["kind"], item.get("repair_id")), []).append(item["reason"])
    lines = []
    for (label, kind, _), reasons in groups.items():
        reasons = list(dict.fromkeys(reasons))
        if len(reasons) > 1 and kind in _GROUPED:
            reasons = [_GROUPED[kind]]
        lines.extend(label + ": " + reason for reason in reasons)
    return list(dict.fromkeys(lines))


def read_saved(model, original):
    from .models import EditDocument
    data = deepcopy(original)
    issues = []
    dropped = []
    newer = False
    def issue(label, reason, path, kind="unreadable"):
        item = dict(section=label, reason=reason, path=".".join(map(str, path)), kind=kind)
        if item not in issues:
            issues.append(item)
    if model is EditDocument:
        if not isinstance(data, dict):
            data = {}
            issue("Saved grade", "The grade could not be read. Showing the default look.", ())
        app = data.get("app_version")
        formats = data.get("section_versions", {})
        newer = bool(app and version(app) > version(APP_VERSION))
        if newer:
            issue("Saved grade", "This grade came from a newer version. Saving is paused until you choose.", (), "newer")
        if isinstance(formats, dict):
            for key, number in formats.items():
                if isinstance(number, int) and number > SECTION_VERSIONS.get(key, 0):
                    newer = True
                    issue(SECTION_NAMES.get(key, key.replace("_", " ").capitalize()),
                          "This section came from a newer version.", (key,), "newer")
                    # Keep only sections whose format this app understands.
                    if key in SECTION_NAMES:
                        for lane in ("hdr", "sdr"):
                            branch = _at(data, ("global_adjustments", lane))
                            if isinstance(branch, dict):
                                for field in list(branch):
                                    if section(field) == key: del branch[field]
                    elif key == "geometry":
                        _remove(data, ("global_adjustments", "shared", "geometry"))
                    elif key in SECTION_VERSIONS:
                        data.pop(key, None)
        if data.get("schema_version", 4) != 4:
            source = data.get("source")
            data = {"source": source} if isinstance(source, dict) else {}
            issue("Saved grade", "This grade format could not be read. Showing the default look.", ())
        # Source lookup remains the caller's responsibility. Placeholder facts
        # allow a wholly damaged grade to display the actual selected photo.
        data.setdefault("hdr_reference_white_nits", 203)
        if "source" not in data and not issues:
            issue("Source settings", "The grade has no readable source settings. Using the selected photo defaults.", ("source",))
        data.setdefault("source", {"filename": "Photo", "luminance": {
            "luminance_semantics": "scene_relative", "transfer_function": "unknown"}})
        if isinstance(data.get("source"), dict):
            data["source"].setdefault("filename", "Photo")
            data["source"].setdefault("luminance", {"luminance_semantics":"scene_relative", "transfer_function":"unknown"})
        data["app_version"] = APP_VERSION
        data["section_versions"] = dict(SECTION_VERSIONS)
    for attempt in range(4096):
        try:
            value = model.model_validate(data)
            break
        except ValidationError as exc:
            # Handle one section at a time so list indexes cannot move under us.
            error = exc.errors()[0]
            loc = error["loc"]
            # An unsupported Denoise method has no meaningful slider settings.
            # Reset just that saved panel. Live edits still reject invalid methods.
            if error["type"] == "literal_error":
                if model is EditDocument and loc == ("denoise", "controls", "method"):
                    data.pop("denoise", None)
                    continue
                if model.__name__ == "DenoiseDocumentSettings" and loc == ("controls", "method"):
                    data = {}
                    continue
            path, fields, label = _boundary(model, data, loc)
            repair = model.__name__ in ("RepairRecord", "InpaintRecipe") or loc[:1] == ("repairs",)
            if error["type"] in ("extra_forbidden", "literal_error", "enum") and not repair:
                old = _at(data, loc)
                if _remove(data, loc):
                    dropped.append(".".join(map(str, loc)))
                    field = str(loc[-1])
                    neutral = removed_default(original, loc)
                    # Range/centre controls have no effect without their strength.
                    # The strength itself provides the single look-change notice.
                    parent = _at(original, loc[:-1])
                    inactive = field in ("primaries_section_enabled", "algorithm_version", "rendering_version") or field.endswith(("_pivot", "_range")) and field.split("_")[0] in ("lift", "gamma", "gain")
                    if field in ("lift", "gamma", "gain") and isinstance(parent, dict) and parent.get("primaries_section_enabled") is False:
                        inactive = True
                    if "denoise" in loc:
                        # Only Denoise that was switched on changes the look.
                        inactive |= (field == "schema_version" or _at(original, ("denoise", "enabled")) is False
                                     or isinstance(old, dict) and old.get("enabled") is False)
                    if loc[:1] == ("sdr_match",) and _at(original, ("sdr_match", "active")) is not True:
                        inactive = True
                    if "film_look" in loc and isinstance(parent, dict):
                        grade = _at(original, loc[:loc.index("film_look")])
                        inactive |= parent.get("look_strength") == 0
                        if isinstance(grade, dict):
                            inactive |= grade.get("film_look_section_enabled") is False
                        if field in ("print_toe", "print_shoulder"):
                            inactive |= parent.get("print_strength", 0) == 0
                        if field.startswith("bloom_"):
                            inactive |= (parent.get("bloom_enabled") is False
                                         or parent.get("bloom_amount", 0) == 0
                                         or parent.get("bloom_radius", .5) == 0)
                        if field == "halation_sensitivity":
                            inactive |= (parent.get("halation_enabled") is False
                                         or not parent.get("halation_view_map") and (
                                             parent.get("halation_amount", 0) == 0
                                             or parent.get("halation_radius", .2) == 0))
                    if not inactive and old != neutral and old not in (None, False, 0, {}, [], ""):
                        name = "Lift/Gamma/Gain" if field.startswith(("lift", "gamma", "gain")) else field.replace("_", " ").capitalize()
                        if loc == ("denoise", field) and field in ("hdr", "sdr"):
                            name = f"a separate {field.upper()} Denoise"  # Denoise is shared since December 5, 2026.
                        issue(label, f"This photo used {name}, which this version replaced. It may look different.", loc, "look")
                    continue
            issue(label, "Could not read this section: " + error["msg"].removeprefix("Value error, "), loc)
            container = _at(data, path)
            if path[:1] in (("local_adjustments",), ("repairs",)):
                if fields and isinstance(container, list):
                    del container[fields[0]]
                else:
                    data[path[0]] = []
            elif fields and isinstance(container, dict):
                changed = False
                for field in fields:
                    if field in container:
                        del container[field]
                        changed = True
                if path == ("source",) and fields == ["luminance"]:
                    data["source"]["luminance"] = {"luminance_semantics": "scene_relative", "transfer_function": "unknown"}
                elif model is EditDocument and fields == ["source"]:
                    data["source"] = {"filename": "Photo", "luminance": {
                        "luminance_semantics": "scene_relative", "transfer_function": "unknown"}}
                elif model is EditDocument and fields == ["hdr_reference_white_nits"]:
                    data["hdr_reference_white_nits"] = 203
                elif not changed:
                    raise
            elif not loc and model.__name__ in ("AdjustmentState", "DenoiseDocumentSettings", "HDRAdjustments", "SDRAdjustments"):
                data = {}
            else:
                # Standalone damaged locals/repairs must be skipped by their list
                # owner, never fabricated with a different mask or fill.
                raise
    else:
        raise ValueError("Saved grade recovery did not finish.")
    if issues:
        report = dict(issues=issues, newer=newer, needs_choice=True,
                      reason=" ".join(summary_lines(issues)),
                      sections=list(dict.fromkeys(item["section"] for item in issues)))
        object.__setattr__(value, "_saved_grade_notice", report)
        object.__setattr__(value, "_saved_grade_original", deepcopy(original))
    return value, dropped


def recover_repairs(document, session, checkpoint=lambda: None):
    """Replay saved repairs without allowing one damaged repair to hide a photo.

    The normal successful path is unchanged. A failed saved replay checks each
    frozen recipe in order; live commands still use the strict replay function.
    Resource failures and cancellation are never mistaken for damaged recipes.
    """
    from .retouch_source import build_repaired_source
    def replay(records):
        return build_repaired_source(session, records, checkpoint)
    try:
        return replay(document.repairs)
    except ValueError as error:
        if any(word in str(error).lower() for word in ("memory", "cancel", "busy")):
            raise
    raw = deepcopy(getattr(document, "_saved_grade_original", document.model_dump(mode="json")))
    report = deepcopy(notice(document)) or dict(issues=[], newer=False, needs_choice=True)
    readable = []
    pixels = session.retouch_original
    for index, repair in enumerate(document.repairs):
        try:
            pixels = replay([*readable, repair])
            readable.append(repair)
        except ValueError as error:
            if any(word in str(error).lower() for word in ("memory", "cancel", "busy")):
                raise
            report["issues"].append(dict(section="Retouch repair " + str(getattr(repair, "name", None) or repair.id),
                reason="Could not read this repair; it was skipped: " + str(error), path=f"repairs.{index}", kind="unreadable", repair_id=repair.id))
    document.repairs = readable
    report["reason"] = " ".join(summary_lines(report["issues"]))
    report["sections"] = list(dict.fromkeys(i["section"] for i in report["issues"]))
    object.__setattr__(document, "_saved_grade_notice", report)
    object.__setattr__(document, "_saved_grade_original", raw)
    return pixels
