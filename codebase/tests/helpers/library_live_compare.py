"""Live output pixels compared against the same Grade scene and adjustments."""
import base64,json,sys
from pathlib import Path
import numpy as np
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/"backend"))
from hdr_finisher.adjustments import apply_adjustments,apply_hdr_output_highlight_compression,apply_sdr_output_highlight_compression
from hdr_finisher.color_context import RenderColorContext
from hdr_finisher.delivery_colour import compare_finished_pixels
from hdr_finisher.models import AdjustmentState,PreviewKind,LocalAdjustment,DenoiseDocumentSettings
from hdr_finisher.exporters import delivery_denoise_inputs
from types import SimpleNamespace

data=json.loads(Path(sys.argv[1]).read_text());root=Path(data["location"]);results=[]
for row in data["rows"]:
    meta=row["meta"];file=next(root.glob("library-*/"+meta["source_key"]+".npz"))
    with np.load(file) as source:
        image=source["pixels"].astype(np.float32)
        reference=source["reference"].astype(np.float32) if "reference" in source else None
    grade=AdjustmentState.model_validate(meta["adjustments"]);grade.hdr.highlight_compression_target_nits=1000
    context=RenderColorContext(meta["white"]);checks=[]
    denoise=DenoiseDocumentSettings.model_validate(meta.get("denoise",{}))
    if Path(row["photo"]).name == "edited.png":
        assert denoise.enabled and grade.sdr.use_authored_base and reference is not None
    frame=SimpleNamespace(image=image,sdr_reference_image=reference,denoise=denoise)
    for requested_lane in ("hdr","sdr"):
        # fab7a178 / Library PRD Nov 6: developed unedited RAW stays SDR.
        lane = "sdr" if meta.get("unedited_raw") else requested_lane
        kind = PreviewKind(lane)
        # Denoising the ACES source alone leaves an authored SDR reference
        # untouched. Match Grade/Library CPU rendering, including the filter
        # after geometry on the actual source for this rendition.
        scene, authored, source_filter = delivery_denoise_inputs(frame, kind, grade)
        expected=apply_adjustments(scene,grade,kind,sdr_reference_image=authored,source_filter=source_filter,
            include_grain=True,include_output_highlight_compression=False,color_context=context,
            local_adjustments=grade.enabled_locals([LocalAdjustment.model_validate(item) for item in meta.get("locals",[])]))
        expected=apply_hdr_output_highlight_compression(expected,grade,color_context=context) if lane=="hdr" else apply_sdr_output_highlight_compression(expected,grade)
        actual=np.frombuffer(base64.b64decode(row["lanes"][requested_lane]),dtype="<f2").reshape(meta["height"],meta["width"],3).astype(np.float32)
        metric=compare_finished_pixels(expected,actual,lane)
        checks.append(dict(requested_lane=requested_lane,lane=lane,mean=metric.mean,p999=metric.p999,passed=metric.passed))
    results.append(dict(photo=Path(row["photo"]).name,checks=checks))
print(json.dumps(results))
