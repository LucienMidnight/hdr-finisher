"""F32 rounding at the shader's BT.2020 delivery ceiling (R5-5)."""

import re
from pathlib import Path
import subprocess

import numpy as np
import pytest

from hdr_finisher.adjustments import _enforce_exact_hdr_output_target, hdr_output_peak_nits
from hdr_finisher.gpu_delivery import InvalidDeliveryPixels, _validate_delivery_rgb

JOB = {"id": "audit-f6-boundary", "finishing": {"sharpening": "off"}}
REPRODUCED = [0.716458797454834, 0.5566814541816711, 0.7165409922599792]


@pytest.fixture(scope="module")
def shader_math():
    # Read the rendered WGSL coefficients/guard, not a second set of constants.
    frontend = Path(__file__).resolve().parents[1] / "frontend"
    shader = subprocess.check_output(
        ["node", "-p", "require('./webgpu-shaders.js').HDRWebGPUShaders.SHADER_SOURCE"],
        cwd=frontend, text=True, encoding="utf-8",
    )

    def matrix(function):
        part = shader.split(f"fn {function}(", 1)[1].split("}", 1)[0]
        terms = re.findall(r"([+-]?\s*\d+\.\d+) \* rgb\.[rgb]", part)
        return np.array([value.replace(" ", "") for value in terms], dtype=np.float32).reshape(3, 3)

    if "fn hdrOutputPeakUpperBound(" in shader:
        upper = shader.split("fn hdrOutputPeakUpperBound(", 1)[1].split("}", 1)[0]
        guard = np.float32(re.search(r"return peak \* (\d+\.\d+);", upper)[1])
    else:
        # The old shader used the f32 peak directly.
        guard = np.float32(1)
    return matrix("acescgToBt2020"), matrix("bt2020ToAcescg"), guard


def matrix_f32(image, matrix):
    # Each multiplication/addition rounds independently in this legal f32
    # evaluation. No BLAS contraction or promotion to float64.
    terms = image[..., None, :] * matrix
    return (terms[..., 0] + terms[..., 1]) + terms[..., 2]


def guarded_limiter(image, shader_math, target, white):
    to_bt2020, _, guard = shader_math
    exact_target_f32 = np.float32(target)
    if float(exact_target_f32) > target:
        exact_target_f32 = np.nextafter(exact_target_f32, np.float32(0))

    # Emulate both normal division and an outward adversary: separate f32
    # operations plus two ULP of downward division error (WGSL permits 2.5).
    divided = matrix_f32(image, to_bt2020).max(axis=-1) / np.float32(.18)
    assert divided.dtype == np.float32
    for divide_down in (False, True):
        result = image.copy()
        relative_gain = np.ones(result.shape[:-1], np.float32)
        for _ in range(4):
            quotient = matrix_f32(result, to_bt2020).max(axis=-1) / np.float32(.18)
            if divide_down:
                for _ in range(2):
                    quotient = np.nextafter(quotient, np.float32(-np.inf))
            upper_nits = quotient * np.float32(white) * guard
            over = upper_nits > exact_target_f32
            if not over.any():
                break
            gain = np.nextafter(np.minimum(exact_target_f32 / upper_nits[over], np.float32(1)), np.float32(0))
            result[over] *= gain[:, None]
            relative_gain[over] *= gain
        else:
            pytest.fail("Shader boundary recheck did not converge")
        yield result, relative_gain


def test_shader_recheck_covers_the_cpu_rejected_400_nit_sample(shader_math):
    rgb = np.array([[REPRODUCED]], dtype=np.float32)
    job = {**JOB, "white": 100}
    with pytest.raises(InvalidDeliveryPixels):
        _validate_delivery_rgb(rgb, "hdr", job, ceiling=400)
    cpu = _enforce_exact_hdr_output_target(rgb, 400, 100)
    assert hdr_output_peak_nits(cpu, 100).item() <= 400
    for result, _ in guarded_limiter(rgb, shader_math, 400, 100):
        _validate_delivery_rgb(result, "hdr", job, ceiling=400)
        assert hdr_output_peak_nits(result, 100).item() <= 400


@pytest.mark.parametrize("white", [100, 203])
@pytest.mark.parametrize("target", [2, 400, 1000.00002, 10000])
def test_shader_limiter_numeric_boundaries_match_exact_cpu_ceiling(white, target, shader_math):
    to_bt2020, to_acescg, _ = shader_math
    rng = np.random.default_rng(551)
    # Many colours straddling the target, including single-channel, neutral,
    # and the audit colour scaled for this white/target.
    target_signal = np.float32(target * .18 / white)
    colours = rng.uniform(-.3, 1.2, (1, 4096, 3)).astype(np.float32)
    boundary = np.array([[1, 1, 1], [1, 0, 0], [0, 1, 0], [0, 0, 1]], np.float32)
    factors = np.array([.25, .99999, .9999999, 1, 1.0000001, 1.2], np.float32)
    boundary = (factors[:, None, None] * boundary).reshape(1, -1, 3)
    rgb = np.concatenate([boundary, colours], axis=1) * target_signal
    transport = np.clip(matrix_f32(rgb, to_bt2020), np.float32(0), target_signal)
    roundtrip = matrix_f32(transport, to_acescg)
    cpu = _enforce_exact_hdr_output_target(roundtrip, target, white)
    assert np.all(hdr_output_peak_nits(cpu, white).astype(np.float64) <= target)
    for result, gain in guarded_limiter(roundtrip, shader_math, target, white):
        _validate_delivery_rgb(result, "hdr", {**JOB, "white": white}, ceiling=target)
        assert np.all(hdr_output_peak_nits(result, white).astype(np.float64) <= target)
        assert np.array_equal(result[:, :4], roundtrip[:, :4])  # Below-ceiling pixels stay bit-identical.
        # This last recheck only corrects rounding; primary clipping already
        # ran. The largest possible correction is a few parts per million.
        assert np.all(gain >= 1 - 2**-17)
