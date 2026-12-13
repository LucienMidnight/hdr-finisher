"""Small fixture; finished renderer gate with report-only encoding diagnostics."""
import json
from pathlib import Path
import sys

import numpy as np

from delivery_comparison import compare_delivery, finished_capture, metric
from hdr_finisher.hdr_ceiling import channel_nits
from hdr_finisher.hdr_delivery import check_decoded_hdr_ceiling


def wide_feather_change(root, baseline):
    """Compare actual pre-encode pixels from the same renderer and lane."""
    from delivery_comparison import percentile99

    changes = {}
    for renderer in ("gpu", "cpu"):
        folder, metadata = finished_capture(root / f"{renderer}.jpg")
        for lane in ("hdr", "sdr"):
            # Keep only a regular frame-wide sample between exports, so this
            # gate does not retain any full-size neutral captures.
            samples = np.load(folder / f"{lane}.npy", mmap_mode="r")[::8, ::8]
            saved = baseline / f"{renderer}-{lane}-neutral.npy"
            if root == baseline:
                np.save(saved, samples)
            else:
                difference = percentile99(np.load(saved), samples, lane, metadata["reference_white_nits"])
                # A visible change across the top 1% cannot be explained by
                # a few edge pixels or floating-point noise.
                assert difference > 1, f"{renderer}/{lane}: wide Feather had no visible effect (p99 {difference:.4f})"
                changes[f"{renderer}/{lane}"] = difference
    return changes


if sys.argv[1] == "make":
    import tifffile
    denoise = len(sys.argv) > 3 and sys.argv[3] in ("denoise", "denoise-cn")
    film = len(sys.argv) > 3 and sys.argv[3] == "film-spatial"
    detail = len(sys.argv) > 3 and sys.argv[3] == "detail"
    height, width = (1025, 4097) if film else (128, 192) if denoise else (257, 385) if detail else (64, 96)
    rows, columns = np.mgrid[:height, :width].astype(np.float32)
    values = .015 + .55 * (columns / (width - 1)) ** 2 + .04 * np.sin(rows / 5) ** 2
    image = np.stack([values, values * .87, values * .65], axis=-1)
    if detail:
        modulation = .25 * np.sin(columns * .77) + .42 * np.cos(rows * .14)
        start = 112 + rows * .42
        image *= np.exp2(modulation + 2.2 * (columns > start))[..., None]
    if denoise:
        image += np.random.default_rng(904).normal(0, .005, image.shape).astype(np.float32)
        image[:, :48] = 1.25
    if len(sys.argv) > 3 and sys.argv[3] == "denoise-cn":
        # A deep, noisy shadow with broad signed red/blue patches puts
        # CN (not just the checkbox) into the actual encoder inputs.
        shadow = np.s_[:, 80:]
        x, y = columns[shadow], rows[shadow]
        noise = np.random.default_rng(122).normal(0, .002, (*x.shape, 3)).astype(np.float32)
        image[shadow] = np.stack((.004 + .0035*np.sin(x/12+y/20),
                                 .003 - .002*np.sin(x/12+y/20),
                                 .005 + .0035*np.cos(x/21-y/14)), axis=-1) + noise
    if film:
        # Bright transitions cross physical edges, 128-row Film strip joins,
        # and multiple GPU tiles. Odd extents exercise the last quarter cell.
        bars = ((rows + columns / 3) % 127 < 23) & ((columns % 257 < 139) | (rows > height - 32))
        image[bars] *= np.float32(3.0)
    if len(sys.argv) > 3 and sys.argv[3] == "bloom":
        image = np.full((320, 1800, 3), .024, np.float32)
        image[106:109, 274:277] = .72
        image[106:109, 453:456] = .72
        rng = np.random.default_rng(179)
        noise = rng.normal(0, .045, (320, 900, 1)).astype(np.float32)
        image[:, 850:1750] = .155 + noise
    tifffile.imwrite(sys.argv[2], image, photometric="rgb")
elif sys.argv[1] == "compare-bloom-grade":
    root = Path(sys.argv[2])
    expected, metadata = finished_capture(root / "cpu.jpg")
    expected = np.load(expected / "hdr.npy")
    reports = {}
    for key in ("before", "after"):
        actual = np.fromfile(root / f"{key}.rgba16", dtype="<f2").reshape(*expected.shape[:2], 4)[..., :3].astype(np.float32)
        reports[key] = metric(actual, expected, "hdr", metadata["reference_white_nits"])
    print(json.dumps(reports))
    assert reports["after"]["passed"], reports
elif sys.argv[1] == "bloom-review":
    from PIL import Image
    from hdr_finisher.color import acescg_to_linear_srgb

    root, config, output = Path(sys.argv[2]), json.loads(sys.argv[4]), Path(sys.argv[5])
    output.mkdir(parents=True, exist_ok=True)
    folder, metadata = finished_capture(root / "cpu.jpg")
    export = np.load(folder / "hdr.npy")
    x, y, width, height = config["window"]
    window = np.s_[y:y + height, x:x + width]
    before = np.fromfile(root / "before.rgba16", dtype="<f2").reshape(*export.shape[:2], 4)[window][..., :3].astype(np.float32)
    after = np.fromfile(root / "after.rgba16", dtype="<f2").reshape(*export.shape[:2], 4)[window][..., :3].astype(np.float32)
    export = export[window]
    tag = config["tag"]
    white = metadata["reference_white_nits"]
    distances = dict(grade_change=metric(before, after, "hdr", white),
                     before_to_export=metric(before, export, "hdr", white),
                     after_to_export=metric(after, export, "hdr", white))
    for key, pixels in {"grade-before": before, "grade-after": after, "export-before": export, "export-after": export}.items():
        # Common SDR viewing transform for the real HDR crops, no auto exposure.
        linear = np.maximum(acescg_to_linear_srgb(pixels) * config.get("view_gain", 1), 0)
        compressed = linear / (1 + linear)
        display = np.where(compressed <= .0031308, 12.92 * compressed, 1.055 * compressed ** (1 / 2.4) - .055)
        Image.fromarray(np.uint8(np.clip(display * 255 + .5, 0, 255))).save(output / f"{tag}-{key}.png")
    (output / f"{tag}.json").write_text(json.dumps({**config, **distances,
        "source": "GPU Grade capture and finished CPU Export"}, indent=2), encoding="utf-8")
    print(json.dumps(distances))
elif sys.argv[1] == "make-authored":
    from hdr_finisher.exporters import JPEGUltraHDRExportBackend
    from hdr_finisher.models import CapabilityInfo, CapabilityStatus, ExportSettings
    from hdr_finisher.sessions import SessionStore

    session = SessionStore().prepare_session(Path(sys.argv[2]), owns_source_path=False)
    session.adjustments.hdr.exposure = .75
    session.adjustments.sdr.exposure = -.45
    backend = JPEGUltraHDRExportBackend(CapabilityInfo(name="JPEG Ultra HDR", status=CapabilityStatus.AVAILABLE, detail="Test fixture"))
    result = backend.export(session, ExportSettings(format="jpeg_ultrahdr", output_path=sys.argv[3], dithering="off"))
    assert result.accepted, result
elif sys.argv[1] == "compare-authored":
    from delivery_comparison import metric, percentile99

    root = Path(sys.argv[2])
    exports = {}
    for name in ("off", "on"):
        folder, _ = finished_capture(root / f"{name}.jpg")
        exports[name] = np.load(folder / "sdr.npy")
    assert not np.array_equal(exports["on"], exports["off"]), "CPU export ignored Denoise on authored SDR"
    capture = json.loads((root / "grade.json").read_text())
    rgb = np.asarray(capture["values"], dtype=np.float32).reshape(capture["height"], capture["width"], 4)[..., :3]
    if capture["format"].startswith("bgra"):
        rgb = rgb[..., ::-1]
    linear = np.where(rgb <= .04045, rgb / 12.92, ((rgb + .055) / 1.055) ** 2.4)
    result = metric(linear, exports["on"], "sdr")
    result["p99"] = percentile99(linear, exports["on"], "sdr", 203)
    print(json.dumps(result))
    assert result["passed"] and result["p99"] < 3, result
else:
    root = Path(sys.argv[2])
    result = compare_delivery(root / "gpu.jpg", root / "cpu.jpg")
    for lane, agreement in result["renderer_agreement"].items():
        result[lane] = dict(agreement, denoise_passed=agreement["passed"] and agreement["p99"] < 3)
    if sys.argv[1] == "compare-sdr":
        print(json.dumps(result))
        sys.exit(0)
    result["finished_peak_nits"] = {}
    for renderer in ("gpu", "cpu"):
        folder, metadata = finished_capture(root / f"{renderer}.jpg")
        result["finished_peak_nits"][renderer] = float(channel_nits(
            np.load(folder / "hdr.npy"), metadata["reference_white_nits"]).max())
    result["peak_nits"] = max(check_decoded_hdr_ceiling(root / f"{renderer}.jpg", "jpeg_ultrahdr", 1000)
                              for renderer in ("gpu", "cpu"))
    if len(sys.argv) > 3:
        result["wide_feather_change_p99"] = wide_feather_change(root, Path(sys.argv[3]))
    failed_regions = {}
    if sys.argv[1] == "compare-film-spatial":
        gpu, metadata = finished_capture(root / "gpu.jpg")
        cpu, _ = finished_capture(root / "cpu.jpg")
        for lane in ("hdr", "sdr"):
            a, b = (np.load(folder / f"{lane}.npy", mmap_mode="r") for folder in (gpu, cpu))
            height, width = a.shape[:2]
            assert (height, width) == (1025, 4097) and a.shape == b.shape, (a.shape, b.shape)
            white = metadata["reference_white_nits"]
            def with_edges(image):
                bands = (image[:8], image[-8:], image[8:-8, :8], image[8:-8, -8:])
                return np.concatenate([band.reshape(-1, 1, 3) for band in bands])

            def joins(image):
                return np.concatenate([image[y - 4:y + 4] for y in range(128, height - 4, 128)])

            region_results = {name: metric(region(a), region(b), lane, white)
                              for name, region in (("odd_edges", with_edges), ("film_strip_joins", joins))}
            failed_regions.update({f"{lane}/{name}": value for name, value in region_results.items() if not value["passed"]})
            result[lane].update(region_results)
    print(json.dumps(result))
    assert not failed_regions, failed_regions
