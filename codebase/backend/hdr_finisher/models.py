from __future__ import annotations

from enum import Enum
import math
from typing import Any, ClassVar, Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, PrivateAttr, field_validator, model_serializer, model_validator

from .denoise_defaults import CLEAN_GRAIN_STRONGER_MOTTLE_DEFAULT
from .config import APP_VERSION
from .color_context import minimum_hdr_peak_nits, validate_reference_white
from .retouch_recipe import InpaintRecipe
from .hsl import HSLRecipe, HSLSettings


class HDRClassification(str, Enum):
    HDR_TRUE = "HDR_TRUE"
    HDR_ENCODED = "HDR_ENCODED"
    HDR_LINEAR_UNCONFIRMED = "HDR_LINEAR_UNCONFIRMED"
    SDR_ONLY = "SDR_ONLY"


class PreviewKind(str, Enum):
    HDR = "hdr"
    SDR = "sdr"


class ScopeMode(str, Enum):
    HISTOGRAM = "histogram"
    WAVEFORM = "waveform"
    VECTORSCOPE = "vectorscope"


class ScopeMaxNits(str, Enum):
    NITS_1000 = "1000"
    NITS_4000 = "4000"
    NITS_10000 = "10000"


class OverlayMode(str, Enum):
    OFF = "off"
    FALSE_COLOR = "false_color"
    ZEBRA = "zebra"


class CapabilityStatus(str, Enum):
    AVAILABLE = "available"
    MISSING = "missing"
    UNVERIFIED = "unverified"


class CapabilityInfo(BaseModel):
    name: str
    status: CapabilityStatus
    detail: str


class SourceImageDescriptor(BaseModel):
    filename: str
    suffix: str
    width: int
    height: int
    channels: int
    dtype: str
    working_space: str = "ACEScg"
    source_color_space: str | None = None
    transfer_function: str | None = None
    linear_reference: Literal["scene_0_18", "diffuse_white_1_0"] = "scene_0_18"
    interpretation_mode: str = "auto"
    color_space_confident: bool = True


class SourceLuminanceDescriptor(BaseModel):
    """Persistent source facts and explicitly recorded import assumptions."""

    model_config = ConfigDict(extra="forbid")

    luminance_semantics: Literal["absolute", "reference_relative", "display_relative", "scene_relative"]
    transfer_function: Literal["PQ", "HLG", "linear", "SDR", "unknown"]
    source_reference_white_nits: float | None = Field(default=None, gt=0.0, le=10000.0, allow_inf_nan=False)
    source_peak_nits: float | None = Field(default=None, gt=0.0, le=10000.0, allow_inf_nan=False)
    hlg_reference: Literal["display_referred", "scene_referred", "unknown"] = "unknown"
    hlg_nominal_peak_nits: float | None = Field(default=None, gt=0.0, le=10000.0, allow_inf_nan=False)
    sdr_rendition: Literal["authored", "generated", "none"] = "none"
    assumptions: list[str] = Field(default_factory=list)


class MetadataPayload(BaseModel):
    camera_maker: str | None = None
    camera_model: str | None = None
    lens_maker: str | None = None
    lens: str | None = None
    iso: str | None = None
    shutter_speed: str | None = None
    focal_length_mm: str | None = None
    aperture: str | None = None
    bit_depth: str | None = None
    color_space: str | None = None
    transfer_function: str | None = None
    extra: dict[str, Any] = Field(default_factory=dict)


class SourceLatitude(str, Enum):
    WIDE = "WIDE"
    MEDIUM = "MEDIUM"
    NARROW = "NARROW"


class HDRAnalysis(BaseModel):
    classification: HDRClassification
    peak_linear: float
    robust_peak_linear: float | None = None
    peak_luma_linear: float | None = None
    robust_peak_luma_linear: float | None = None
    peak_bt2020_linear: float | None = None
    robust_peak_bt2020_linear: float | None = None
    peak_stops_above_diffuse_white: float | None = None
    source_latitude: SourceLatitude = SourceLatitude.MEDIUM
    needs_color_override: bool = False
    badge_message: str


class ToneEqualizerNode(BaseModel):
    input_ev: float = Field(ge=-6.0, le=6.0)
    adjustment_ev: float = Field(default=0.0, ge=-2.0, le=2.0)


def _default_tone_equalizer_nodes() -> list[ToneEqualizerNode]:
    return [ToneEqualizerNode(input_ev=value) for value in (-6.0, -3.0, 0.0, 3.0, 6.0)]


def _default_curve_points() -> list[list[float]]:
    """Return a neutral curve with three editable points between fixed endpoints."""
    return [[0.0, 0.0], [0.25, 0.25], [0.5, 0.5], [0.75, 0.75], [1.0, 1.0]]


class FilmLookAdjustments(BaseModel):
    """Scene-aware finishing controls shared by the HDR and SDR branches."""

    model_config = ConfigDict(extra="forbid")

    look_strength: float = Field(default=100.0, ge=0.0, le=100.0)
    # Film stock: a real stock's colour and tone, rendered by ``film_stock.py``
    # from baked manufacturer data, through development, paper and scan.
    film_stock: Literal[
        "none",
        "kodak_portra_400",
        "kodak_portra_160",
        "kodak_portra_800",
        "kodak_ektar_100",
        "kodak_gold_200",
        "fujifilm_pro_400h",
        "fujifilm_c200",
        "fujifilm_provia_100f",
        "fujifilm_velvia_100",
        "fujifilm_xtra_400",
        "kodak_ektachrome_100",
        "kodak_kodachrome_64",
        "kodak_portra_800_push1",
        "kodak_portra_800_push2",
        "kodak_ultramax_400",
        "kodak_verita_200d",
        "kodak_vision3_200t",
        "kodak_vision3_250d",
        "kodak_vision3_500t",
        "kodak_vision3_50d",
    ] = "none"
    # Ownership is saved with each lane, therefore history and Match copy it too.
    stock_overrides: list[Literal[
        "look_strength",
        "stock_color",
        "stock_tone",
        "stock_exposure",
        "stock_separation",
        "stock_print_warmth",
        "stock_print_tint",
        "stock_preflash",
        "push_pull",
        "print_paper",
        "print_exposure",
        "print_contrast",
        "shadow_contrast",
        "highlight_contrast",
        "scan_sharpening",
        "lab_levels",
        "grain_enabled",
        "grain_amount",
        "grain_size",
        "grain_softness",
        "grain_chroma",
        "grain_film_format",
        "grain_film_type",
        "grain_capture_geometry",
        "grain_custom_width_mm",
        "grain_custom_height_mm",
        "grain_shadow_response",
        "grain_midtone_response",
        "grain_highlight_response",
        "film_resolution",
        "halation_enabled",
        "halation_amount",
        "halation_radius",
        "halation_hue_offset",
        "halation_saturation",
    ]] = Field(default_factory=list)
    stock_color: float = Field(default=100.0, ge=0.0, le=100.0)
    stock_tone: float = Field(default=100.0, ge=0.0, le=100.0)
    stock_exposure: float = Field(default=0.0, ge=-3.0, le=3.0)
    stock_separation: float = Field(default=0.0, ge=-100.0, le=100.0)
    stock_print_warmth: float = Field(default=0.0, ge=-100.0, le=100.0)
    stock_print_tint: float = Field(default=0.0, ge=-100.0, le=100.0)
    stock_preflash: float = Field(default=0.0, ge=0.0, le=100.0)
    push_pull: int = Field(default=0, ge=-2, le=2)
    print_paper: Literal["default", "kodak_2383", "fujifilm_crystal_archive_typeii"] = "default"
    print_exposure: float = Field(default=0.0, ge=-3.0, le=3.0)
    shadow_contrast: float = Field(default=0.0, ge=-100.0, le=100.0)
    highlight_contrast: float = Field(default=0.0, ge=-100.0, le=100.0)
    scan_sharpening: float = Field(default=0.0, ge=0.0, le=100.0)
    lab_levels: bool = False
    print_contrast: float = Field(default=0.0, ge=-100.0, le=100.0)

    grain_enabled: bool = True
    grain_amount: float = Field(default=0.0, ge=0.0, le=100.0)
    grain_size: float = Field(default=50.0, ge=0.0, le=100.0)
    grain_softness: float = Field(default=25.0, ge=0.0, le=100.0)
    grain_chroma: float = Field(default=0.0, ge=0.0, le=100.0)
    grain_film_format: Literal[
        "65mm", "35mm", "super35", "super16", "16mm", "super8", "custom"
    ] = "35mm"
    grain_capture_geometry: Literal["frame", "horizontal_strip", "vertical_strip"] = "frame"
    grain_film_type: Literal["color_negative", "black_and_white"] = "color_negative"
    grain_custom_width_mm: float = Field(default=36.0, ge=1.0, le=500.0)
    grain_custom_height_mm: float = Field(default=24.0, ge=1.0, le=500.0)
    grain_shadow_response: float = Field(default=100.0, ge=0.0, le=150.0)
    grain_midtone_response: float = Field(default=100.0, ge=0.0, le=150.0)
    grain_highlight_response: float = Field(default=100.0, ge=0.0, le=150.0)
    grain_view_map: bool = False
    film_resolution: float = Field(default=100.0, ge=0.0, le=100.0)

    halation_enabled: bool = True
    halation_amount: float = Field(default=0.0, ge=0.0, le=100.0)
    halation_radius: float = Field(default=0.2, ge=0.0, le=5.0)
    halation_hue_offset: float = Field(default=0.0, ge=-100.0, le=100.0)
    halation_saturation: float = Field(default=75.0, ge=0.0, le=100.0)
    halation_view_map: bool = False


class BloomAdjustments(BaseModel):
    model_config = ConfigDict(extra="forbid")

    amount: float = Field(default=0.0, ge=0.0, le=100.0)
    threshold: float = Field(default=50.0, ge=0.0, le=100.0)
    radius: float = Field(default=40.0, ge=0.0, le=100.0)


class ColorWheelAdjustments(BaseModel):
    model_config = ConfigDict(extra="forbid")

    hue: float = Field(default=0.0, ge=0.0, le=360.0)
    saturation: float = Field(default=0.0, ge=0.0, le=100.0)
    luminance_ev: float = Field(default=0.0, ge=-1.0, le=1.0)


class ColorGradingAdjustments(BaseModel):
    model_config = ConfigDict(extra="forbid")

    shadows: ColorWheelAdjustments = Field(default_factory=ColorWheelAdjustments)
    midtones: ColorWheelAdjustments = Field(default_factory=ColorWheelAdjustments)
    highlights: ColorWheelAdjustments = Field(default_factory=ColorWheelAdjustments)
    blending: float = Field(default=50.0, ge=0.0, le=100.0)
    balance: float = Field(default=0.0, ge=-100.0, le=100.0)


class VignetteAdjustments(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # The slider covers -100 to 100 (2 EV each way); typed values reach 200 (4 EV).
    amount: float = Field(default=0.0, ge=-200.0, le=200.0)
    # Version 2 doubles the radius contribution. Keep old saved recipes exact.
    midpoint: float = Field(default=25.0, ge=0.0, le=200.0)
    midpoint_scale_version: Literal[2] = 2

    @model_validator(mode="before")
    @classmethod
    def upgrade_midpoint_scale(cls, value: Any) -> Any:
        if isinstance(value, dict) and "midpoint_scale_version" not in value:
            value = dict(value)
            try:
                old_midpoint = float(value.get("midpoint", 50.0))
            except (TypeError, ValueError) as error:
                raise ValueError("Vignette Midpoint must be a number") from error
            if not 0 <= old_midpoint <= 100:
                raise ValueError("Legacy Vignette Midpoint must be between 0 and 100")
            value["midpoint"] = old_midpoint / 2.0
            value["midpoint_scale_version"] = 2
        return value

    roundness: float = Field(default=0.0, ge=-100.0, le=100.0)
    feather: float = Field(default=75.0, ge=0.0, le=100.0)
    highlight_protection: float = Field(default=0.0, ge=0.0, le=100.0)
    center_x: float = Field(default=0.5, ge=0.0, le=1.0)
    center_y: float = Field(default=0.5, ge=0.0, le=1.0)
    # Percent of the shape's natural width and height; 100 leaves it unchanged.
    scale_x: float = Field(default=100.0, ge=25.0, le=300.0)
    scale_y: float = Field(default=100.0, ge=25.0, le=300.0)


class CropRectangle(BaseModel):
    model_config = ConfigDict(extra="forbid")

    x: float = Field(default=0.0, ge=0.0, lt=1.0)
    y: float = Field(default=0.0, ge=0.0, lt=1.0)
    width: float = Field(default=1.0, gt=0.0, le=1.0)
    height: float = Field(default=1.0, gt=0.0, le=1.0)

    @model_validator(mode="after")
    def validate_bounds(self) -> "CropRectangle":
        if self.x + self.width > 1.0 + 1e-7 or self.y + self.height > 1.0 + 1e-7:
            raise ValueError("crop rectangle must stay within normalized image bounds")
        return self


class CustomAspectRatio(BaseModel):
    model_config = ConfigDict(extra="forbid")

    width: float = Field(default=1.0, gt=0.0, le=10000.0)
    height: float = Field(default=1.0, gt=0.0, le=10000.0)


class GeometryAdjustments(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rotation: Literal[0, 90, 180, 270] = 0
    flip_horizontal: bool = False
    flip_vertical: bool = False
    straighten_angle: float = Field(default=0.0, ge=-45.0, le=45.0)
    perspective_horizontal: float = Field(default=0.0, ge=-100.0, le=100.0)
    perspective_vertical: float = Field(default=0.0, ge=-100.0, le=100.0)
    perspective_rotate: float = Field(default=0.0, ge=-45.0, le=45.0)
    crop: CropRectangle = Field(default_factory=CropRectangle)
    ratio_mode: Literal[
        "free", "original", "1:1", "3:2", "2:3", "4:3", "3:4", "5:4", "4:5", "16:9", "9:16", "2:1", "custom"
    ] = "free"
    custom_ratio: CustomAspectRatio = Field(default_factory=CustomAspectRatio)


class OutputFinishingSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    resize_mode: Literal["original", "long_edge", "fit"] = "original"
    long_edge: int | None = Field(default=None, ge=1, le=100000)
    width: int | None = Field(default=None, ge=1, le=100000)
    height: int | None = Field(default=None, ge=1, le=100000)
    prevent_enlargement: bool = True
    sharpening: Literal["off", "subtle", "standard", "strong"] = "off"
    method: Literal["edge_aware_multiscale"] = "edge_aware_multiscale"

    @model_validator(mode="after")
    def validate_resize_dimensions(self) -> "OutputFinishingSettings":
        if self.resize_mode == "long_edge" and self.long_edge is None:
            raise ValueError("long_edge is required when resize_mode is long_edge")
        if self.resize_mode == "fit" and (self.width is None or self.height is None):
            raise ValueError("width and height are required when resize_mode is fit")
        return self


class DetailAdjustments(BaseModel):
    """Neutral-by-default detail controls for global and local grades."""

    model_config = ConfigDict(extra="forbid")

    texture_amount: float = Field(default=0.0, ge=-100.0, le=100.0)
    clarity_amount: float = Field(default=0.0, ge=-100.0, le=100.0)
    clarity_radius_percent: float = Field(default=1.20, ge=0.2, le=3.0)
    sharpen_amount: float = Field(default=0.0, ge=0.0, le=200.0)
    sharpen_radius_px: float = Field(default=0.8, ge=0.3, le=3.0)
    sharpen_threshold: float = Field(default=1.0, ge=0.0, le=100.0)


class BlackAndWhiteAdjustments(BaseModel):
    """How bright each colour becomes in grey (BW-01).

    The module's on/off is the rendition's ``black_and_white_section_enabled``.
    With every slider at 0 the conversion is ACEScg luminance, exactly what
    Saturation -100 gives.
    """

    model_config = ConfigDict(extra="forbid")

    reds: float = Field(default=0.0, ge=-100.0, le=100.0)
    oranges: float = Field(default=0.0, ge=-100.0, le=100.0)
    yellows: float = Field(default=0.0, ge=-100.0, le=100.0)
    greens: float = Field(default=0.0, ge=-100.0, le=100.0)
    aquas: float = Field(default=0.0, ge=-100.0, le=100.0)
    blues: float = Field(default=0.0, ge=-100.0, le=100.0)
    purples: float = Field(default=0.0, ge=-100.0, le=100.0)
    magentas: float = Field(default=0.0, ge=-100.0, le=100.0)


class BranchDetailAdjustments(DetailAdjustments):
    """Global Detail for one rendition: the local-grade controls plus two more.

    Softness and Microcontrast are global controls. They run after the local
    adjustments, on the film response frame, so a picture looks the same as it
    did when Film Look owned them. They are global only, which is why local
    grades keep the plain ``DetailAdjustments``.
    """

    softness: float = Field(default=0.0, ge=0.0, le=100.0)
    microcontrast: float = Field(default=0.0, ge=-100.0, le=100.0)


class _BranchAdjustments(BaseModel):
    model_config = ConfigDict(extra="forbid")
    _serialized_field_order: ClassVar[tuple[str, ...]]

    tone_section_enabled: bool = True
    highlight_section_enabled: bool = True
    tone_equalizer_section_enabled: bool = True
    color_section_enabled: bool = True
    hsl_section_enabled: bool = True
    hsl: HSLSettings = Field(default_factory=HSLSettings)
    curves_section_enabled: bool = True
    detail_section_enabled: bool = True
    black_and_white_section_enabled: bool = False
    film_look_section_enabled: bool = True
    color_grading_section_enabled: bool = True
    bloom_section_enabled: bool = True
    vignette_section_enabled: bool = True
    film_look: FilmLookAdjustments = Field(default_factory=FilmLookAdjustments)
    color_grading: ColorGradingAdjustments = Field(default_factory=ColorGradingAdjustments)
    bloom: BloomAdjustments = Field(default_factory=BloomAdjustments)
    vignette: VignetteAdjustments = Field(default_factory=VignetteAdjustments)
    detail: BranchDetailAdjustments = Field(default_factory=BranchDetailAdjustments)
    black_and_white: BlackAndWhiteAdjustments = Field(default_factory=BlackAndWhiteAdjustments)
    exposure: float = Field(default=0.0, ge=-8.0, le=8.0)
    highlight_compression_softness: float = Field(default=0.0, ge=0.0, le=100.0)
    highlight_compression_mode: Literal["peak_fit", "soft_ceiling", "clip", "fixed_cap"] = "peak_fit"
    highlight_compression_peak_measurement: Literal["maximum", "robust", "manual"] = "maximum"
    highlight_compression_peak_detail: float = Field(default=35.0, ge=0.0, le=100.0)
    highlight_compression_bias: float = Field(default=0.0, ge=-100.0, le=100.0)
    highlight_compression_color_handling: Literal[
        "smooth_rolloff", "preserve_color", "path_to_white", "agx_attenuate"
    ] = "smooth_rolloff"
    # Prototype (Oct 2026): AgX-style "Attenuate" colour handling. Percentage
    # of each channel mixed toward neutral before the per-channel shoulder.
    highlight_compression_attenuation: float = Field(default=20.0, ge=0.0, le=90.0)
    tone_equalizer_nodes: list[ToneEqualizerNode] = Field(
        default_factory=_default_tone_equalizer_nodes,
        min_length=2,
        max_length=16,
    )
    tone_equalizer_influence_radius: float = Field(default=1.5, ge=0.25, le=12.0)
    tone_equalizer_smoothing: float = Field(default=0.5, ge=0.0, le=1.0)
    # Five-control Tone (2026-11-15): strength -100..+100, frozen Y/M guide.
    # Center is stops from 18% of lane reference white; endpoint gates and
    # the shared parameter-only limiter preserve luminance order.
    blacks: float = Field(default=0.0, ge=-100.0, le=100.0)
    whites: float = Field(default=0.0, ge=-100.0, le=100.0)
    shadows: float = Field(default=0.0, ge=-100.0, le=100.0)
    midtones: float = Field(default=0.0, ge=-100.0, le=100.0)
    highlights: float = Field(default=0.0, ge=-100.0, le=100.0)
    shadows_center: float = Field(default=-1.5, ge=-12.0, le=12.0)
    shadows_width: float = Field(default=5.0, ge=0.5, le=24.0)
    midtones_center: float = Field(default=0.0, ge=-12.0, le=12.0)
    midtones_width: float = Field(default=4.0, ge=0.5, le=24.0)
    highlights_center: float = Field(default=1.75, ge=-12.0, le=12.0)
    highlights_width: float = Field(default=3.5, ge=0.5, le=24.0)
    contrast: float = Field(default=0.0, ge=-2.0, le=2.0)
    contrast_pivot: float = Field(default=0.5, ge=0.001, le=0.999)
    white_balance_kelvin: int = Field(default=6500, ge=1000, le=25000)
    tint: float = Field(default=0.0, ge=-2.0, le=2.0)
    saturation: float = Field(default=0.0, ge=-1.0, le=3.0)
    vibrance: float = Field(default=0.0, ge=-1.0, le=3.0)
    highlight_desaturation: float = Field(default=0.0, ge=0.0, le=100.0)
    highlight_desaturation_start: float = Field(default=1.0, ge=0.01, le=16.0)
    shadow_desaturation: float = Field(default=0.0, ge=0.0, le=100.0)
    shadow_desaturation_start: float = Field(default=0.125, ge=0.001, le=1.0)
    red_hue: float = Field(default=0.0, ge=-180.0, le=180.0)
    red_purity: float = Field(default=0.0, ge=-99.0, le=400.0)
    green_hue: float = Field(default=0.0, ge=-180.0, le=180.0)
    green_purity: float = Field(default=0.0, ge=-99.0, le=400.0)
    blue_hue: float = Field(default=0.0, ge=-180.0, le=180.0)
    blue_purity: float = Field(default=0.0, ge=-99.0, le=400.0)
    tint_hue: float = Field(default=0.0, ge=-180.0, le=180.0)
    tint_purity: float = Field(default=0.0, ge=0.0, le=99.0)
    luma_curve: list[list[float]] = Field(default_factory=_default_curve_points)
    red_curve: list[list[float]] = Field(default_factory=_default_curve_points)
    green_curve: list[list[float]] = Field(default_factory=_default_curve_points)
    blue_curve: list[list[float]] = Field(default_factory=_default_curve_points)

    @model_validator(mode="after")
    def normalize_tone_equalizer_nodes(self) -> "_BranchAdjustments":
        nodes = sorted(self.tone_equalizer_nodes, key=lambda node: node.input_ev)
        normalized: list[ToneEqualizerNode] = []
        for index, node in enumerate(nodes):
            input_ev = node.input_ev
            if index == 0:
                input_ev = -6.0
            elif index == len(nodes) - 1:
                input_ev = 6.0
            else:
                minimum = normalized[-1].input_ev + 0.1
                maximum = 6.0 - 0.1 * (len(nodes) - index - 1)
                input_ev = min(max(input_ev, minimum), maximum)
            normalized.append(ToneEqualizerNode(input_ev=input_ev, adjustment_ev=node.adjustment_ev))
        self.tone_equalizer_nodes = normalized
        return self

    @model_serializer(mode="wrap")
    def preserve_serialized_field_order(self, handler):
        payload = handler(self)
        return {
            name: payload[name]
            for name in type(self)._serialized_field_order
            if name in payload
        }


_COMMON_BRANCH_FIELD_ORDER = (
    "tone_section_enabled", "highlight_section_enabled", "tone_equalizer_section_enabled",
    "color_section_enabled", "hsl_section_enabled", "hsl", "curves_section_enabled",
    "detail_section_enabled", "black_and_white_section_enabled", "film_look_section_enabled",
    "color_grading_section_enabled", "bloom_section_enabled", "vignette_section_enabled", "film_look", "color_grading",
    "bloom", "vignette", "detail", "black_and_white", "exposure",
)
_COMMON_TONE_FIELD_ORDER = (
    "tone_equalizer_nodes", "tone_equalizer_influence_radius", "tone_equalizer_smoothing",
    "blacks", "whites", "shadows", "midtones", "highlights", "shadows_center", "shadows_width",
    "midtones_center", "midtones_width", "highlights_center", "highlights_width", "contrast", "contrast_pivot", "white_balance_kelvin", "tint",
    "saturation", "vibrance", "highlight_desaturation", "highlight_desaturation_start", "shadow_desaturation", "shadow_desaturation_start", "red_hue", "red_purity", "green_hue", "green_purity",
    "blue_hue", "blue_purity", "tint_hue", "tint_purity",
)
_CURVE_FIELD_ORDER = ("luma_curve", "red_curve", "green_curve", "blue_curve")


class HDRAdjustments(_BranchAdjustments):
    highlights_center: float = Field(default=2.25, ge=-12.0, le=12.0)
    highlights_width: float = Field(default=4.5, ge=0.5, le=24.0)
    _serialized_field_order: ClassVar[tuple[str, ...]] = (
        *_COMMON_BRANCH_FIELD_ORDER,
        "highlight_compression_start_nits", "highlight_compression_target_nits",
        "highlight_compression_softness", "highlight_compression_mode",
        "highlight_compression_peak_measurement", "highlight_compression_source_peak_nits",
        "highlight_compression_manual_peak_nits", "highlight_compression_peak_detail",
        "highlight_compression_bias", "highlight_compression_color_handling",
        "highlight_compression_attenuation",
        *_COMMON_TONE_FIELD_ORDER,
        *_CURVE_FIELD_ORDER,
    )

    highlight_section_enabled: bool = False
    highlight_compression_start_nits: float = Field(default=400.0, ge=1.0, le=9999.0)
    highlight_compression_target_nits: float = Field(default=1000.0, ge=2.0, le=10000.0)
    highlight_compression_source_peak_nits: float = Field(default=1000.0, ge=1.0, le=1_000_000.0)
    highlight_compression_manual_peak_nits: float = Field(default=1000.0, ge=1.0, le=1_000_000.0)
    contrast_pivot: float = Field(default=0.1845, ge=0.0001, le=18.0)

    @model_validator(mode="before")
    @classmethod
    def clamp_highlight_delivery_floor(cls, value: object) -> object:
        if not isinstance(value, dict):
            return value
        try:
            target = float(value.get("highlight_compression_target_nits", 1000))
            start = float(value.get("highlight_compression_start_nits", 400))
        except (TypeError, ValueError):
            return value
        minimum = minimum_hdr_peak_nits()
        if not math.isfinite(target) or target >= minimum:
            return value
        normalized = dict(value)
        normalized["highlight_compression_target_nits"] = minimum
        if math.isfinite(start) and start >= minimum:
            normalized["highlight_compression_start_nits"] = minimum - 1
        return normalized

    @model_validator(mode="before")
    @classmethod
    def enable_an_explicit_highlight_mode(cls, value: object) -> object:
        """Keep partial API payloads that explicitly choose a mode intuitive."""
        if not isinstance(value, dict):
            return value
        if "highlight_compression_mode" not in value or "highlight_section_enabled" in value:
            return value
        normalized = dict(value)
        normalized["highlight_section_enabled"] = True
        return normalized

    @model_validator(mode="after")
    def validate_highlight_range(self) -> "HDRAdjustments":
        if self.highlight_compression_target_nits <= self.highlight_compression_start_nits:
            raise ValueError("highlight compression target must be brighter than its start")
        return self


class SDRAdjustments(_BranchAdjustments):
    _serialized_field_order: ClassVar[tuple[str, ...]] = (
        "use_authored_base", "linked_to_hdr", "output_exposure",
        *_COMMON_BRANCH_FIELD_ORDER,
        "highlight_compression_start_percent",
        "highlight_compression_softness", "highlight_compression_mode",
        "highlight_compression_peak_measurement", "highlight_compression_source_peak_percent",
        "highlight_compression_manual_peak_percent", "highlight_compression_peak_detail",
        "highlight_compression_bias", "highlight_compression_color_handling",
        "highlight_compression_attenuation",
        *_COMMON_TONE_FIELD_ORDER,
        *_CURVE_FIELD_ORDER,
    )

    # Explicit opt-in, set only by a successful whole-photo Match.
    linked_to_hdr: bool = False
    output_exposure: float = Field(default=0.0, ge=-5.0, le=5.0)
    highlight_desaturation_start: float = Field(default=0.5, ge=0.01, le=0.99)
    use_authored_base: bool = True
    highlight_compression_start_percent: float = Field(default=50.0, ge=1.0, le=99.0)
    highlight_compression_source_peak_percent: float = Field(default=100.0, ge=1.0, le=1_000_000.0)
    highlight_compression_manual_peak_percent: float = Field(default=100.0, ge=1.0, le=1_000_000.0)


MAX_FILM_GRAIN_SEED = 2_147_483_647


class SharedAdjustments(BaseModel):
    model_config = ConfigDict(extra="forbid")

    overlay_mode: OverlayMode = OverlayMode.OFF
    false_color_band_anchor: Literal["project", "100_nits", "203_nits"] = "project"
    false_color_ceiling_nits: Literal[100, 1000, 4000] = 1000
    overlay_opacity: float = 0.5
    overlay_threshold: float = Field(default=100.0, ge=1.0, le=10000.0)
    film_grain_seed: int = Field(default=0, ge=0, le=MAX_FILM_GRAIN_SEED, strict=True)
    # The Local Adjustments module's on/off. Off skips every local adjustment
    # in preview, Proof and export, like the other modules' section switches.
    local_adjustments_enabled: bool = True
    geometry: GeometryAdjustments = Field(default_factory=GeometryAdjustments)


class AdjustmentState(BaseModel):
    hdr: HDRAdjustments = Field(default_factory=HDRAdjustments)
    sdr: SDRAdjustments = Field(default_factory=SDRAdjustments)
    shared: SharedAdjustments = Field(default_factory=SharedAdjustments)

    def with_source_grain(self, fingerprint_sha256: str | None) -> AdjustmentState:
        """Bind an unspecified pattern to the photo, without replacing an authored seed."""
        if not fingerprint_sha256 or "film_grain_seed" in self.shared.model_fields_set:
            return self
        seed = int(fingerprint_sha256[:8], 16) & MAX_FILM_GRAIN_SEED
        return self.model_copy(update={"shared": self.shared.model_copy(update={"film_grain_seed": seed})})

    def enabled_locals(self, local_adjustments):
        """The local adjustments a render should apply: none when the module is off."""
        return local_adjustments if self.shared.local_adjustments_enabled else []


class MaskPoint(BaseModel):
    """A point in normalized, uncropped source coordinates."""

    model_config = ConfigDict(extra="forbid")

    x: float = Field(ge=0.0, le=1.0)
    y: float = Field(ge=0.0, le=1.0)
    pressure: float = Field(default=1.0, ge=0.0, le=1.0)


class BrushStroke(BaseModel):
    model_config = ConfigDict(extra="forbid")

    points: list[MaskPoint] = Field(min_length=1, max_length=16384)
    radius: float = Field(default=0.025, gt=0.0, le=1.0)
    hardness: float = Field(default=0.75, ge=0.0, le=1.0)
    flow: float = Field(default=1.0, ge=0.0, le=1.0)
    opacity: float = Field(default=1.0, ge=0.0, le=1.0)
    smoothing: float = Field(default=0.35, ge=0.0, le=1.0)
    erase: bool = False


class PathNode(BaseModel):
    model_config = ConfigDict(extra="forbid")

    x: float = Field(ge=0.0, le=1.0)
    y: float = Field(ge=0.0, le=1.0)
    # Handles may leave the image even though the anchor itself must remain on
    # the source. This is required for smooth edge nodes and large tangents.
    in_x: float | None = Field(default=None, ge=-1.0, le=2.0)
    in_y: float | None = Field(default=None, ge=-1.0, le=2.0)
    out_x: float | None = Field(default=None, ge=-1.0, le=2.0)
    out_y: float | None = Field(default=None, ge=-1.0, le=2.0)
    node_type: Literal["sharp", "smooth"] = "smooth"
    feather: float | None = Field(default=None, ge=0.0, le=0.5)


class FeatherPathNode(BaseModel):
    """Editable feather-boundary node.

    Feather anchors may sit outside the image so a falloff can finish beyond a
    source edge. The finite bounds still reject accidental runaway payloads.
    """

    model_config = ConfigDict(extra="forbid")

    x: float = Field(ge=-1.0, le=2.0)
    y: float = Field(ge=-1.0, le=2.0)
    in_x: float | None = Field(default=None, ge=-1.0, le=2.0)
    in_y: float | None = Field(default=None, ge=-1.0, le=2.0)
    out_x: float | None = Field(default=None, ge=-1.0, le=2.0)
    out_y: float | None = Field(default=None, ge=-1.0, le=2.0)
    node_type: Literal["sharp", "smooth"] = "smooth"


def _flatten_validation_path(nodes: list[PathNode | FeatherPathNode], steps: int = 12) -> list[tuple[float, float]]:
    points: list[tuple[float, float]] = []
    for first, second in zip(nodes, nodes[1:] + nodes[:1]):
        p0 = (first.x, first.y)
        p1 = (first.out_x if first.out_x is not None else first.x, first.out_y if first.out_y is not None else first.y)
        p2 = (second.in_x if second.in_x is not None else second.x, second.in_y if second.in_y is not None else second.y)
        p3 = (second.x, second.y)
        curved = p0 != p1 or p2 != p3
        count = steps if curved else 1
        for index in range(count):
            t = index / count
            inverse = 1.0 - t
            points.append((
                inverse**3 * p0[0] + 3 * inverse**2 * t * p1[0] + 3 * inverse * t**2 * p2[0] + t**3 * p3[0],
                inverse**3 * p0[1] + 3 * inverse**2 * t * p1[1] + 3 * inverse * t**2 * p2[1] + t**3 * p3[1],
            ))
    return points


def _validation_segments_intersect(
    first: tuple[float, float],
    second: tuple[float, float],
    third: tuple[float, float],
    fourth: tuple[float, float],
) -> bool:
    def orientation(a: tuple[float, float], b: tuple[float, float], c: tuple[float, float]) -> float:
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    ab_c = orientation(first, second, third)
    ab_d = orientation(first, second, fourth)
    cd_a = orientation(third, fourth, first)
    cd_b = orientation(third, fourth, second)
    return ((ab_c > 1e-8 > ab_d) or (ab_c < -1e-8 < ab_d)) and (
        (cd_a > 1e-8 > cd_b) or (cd_a < -1e-8 < cd_b)
    )


def _validation_path_is_simple(points: list[tuple[float, float]]) -> bool:
    for first in range(len(points)):
        first_next = (first + 1) % len(points)
        for second in range(first + 1, len(points)):
            second_next = (second + 1) % len(points)
            if first_next == second or second_next == first or (first == 0 and second_next == 0):
                continue
            if _validation_segments_intersect(points[first], points[first_next], points[second], points[second_next]):
                return False
    return True


def _validation_polygon_contains(point: tuple[float, float], polygon: list[tuple[float, float]]) -> bool:
    inside = False
    previous = len(polygon) - 1
    for index, current in enumerate(polygon):
        prior = polygon[previous]
        cross = (current[1] > point[1]) != (prior[1] > point[1])
        if cross and point[0] < (prior[0] - current[0]) * (point[1] - current[1]) / (prior[1] - current[1] + 1e-12) + current[0]:
            inside = not inside
        previous = index
    return inside


class MaskLeaf(BaseModel):
    """Typed mask payload.

    One public model keeps recursive command payloads stable while leaf-specific
    validation below rejects fields that do not make sense for the selected type.
    Sampled leaves are serializable but remain renderer feature-gated.
    """

    model_config = ConfigDict(extra="forbid")

    type: Literal[
        "brush",
        "linear_gradient",
        "luminance_range",
        "hue_range",
        "path",
        "sampled_point",
        "sampled_gradient",
    ]
    strokes: list[BrushStroke] = Field(default_factory=list, max_length=4096)
    brush_radius: float = Field(default=0.025, gt=0.0, le=1.0)
    brush_hardness: float = Field(default=0.75, ge=0.0, le=1.0)
    brush_flow: float = Field(default=1.0, ge=0.0, le=1.0)
    brush_opacity: float = Field(default=1.0, ge=0.0, le=1.0)
    brush_smoothing: float = Field(default=0.35, ge=0.0, le=1.0)
    mask_shift_edge: float = Field(default=0.0, ge=-0.05, le=0.05)
    mask_feather: float = Field(default=0.0, ge=0.0, le=0.05)
    mask_opacity: float = Field(default=1.0, ge=0.0, le=1.0)
    start: MaskPoint | None = None
    end: MaskPoint | None = None
    gradient_midpoint_1: float = Field(default=1.0 / 3.0, gt=0.0, lt=1.0)
    gradient_midpoint_2: float = Field(default=2.0 / 3.0, gt=0.0, lt=1.0)
    gradient_fan: float = Field(default=0.0, ge=-1.0, le=1.0)
    gradient_luma_enabled: bool = False
    fade_in_start_ev: float = Field(default=-12.0, ge=-24.0, le=24.0)
    reference_start_ev: float | None = Field(default=None, ge=-24.0, le=24.0)
    full_start_ev: float = Field(default=-8.0, ge=-24.0, le=24.0)
    full_end_ev: float = Field(default=6.0, ge=-24.0, le=24.0)
    reference_end_ev: float | None = Field(default=None, ge=-24.0, le=24.0)
    fade_out_end_ev: float = Field(default=10.0, ge=-24.0, le=24.0)
    nodes: list[PathNode] = Field(default_factory=list, max_length=16384)
    feather: float = Field(default=0.0, ge=0.0, le=0.5)
    feather_softness: float = Field(default=0.0, ge=0.0, le=1.0)
    feather_mode: Literal["symmetric", "outer_boundary"] = "symmetric"
    feather_nodes: list[FeatherPathNode] = Field(default_factory=list, max_length=16384)
    sample: MaskPoint | None = None
    radius: float = Field(default=0.2, gt=0.0, le=2.0)
    hue_center: float | None = Field(default=None, ge=0.0, le=360.0)
    hue_width: float = Field(default=16.0, ge=1.0, le=180.0)
    hue_smoothness: float = Field(default=12.0, ge=1.0, le=90.0)
    edge: float = Field(default=0, ge=-8, le=8)
    edge_feather: float = Field(default=0, ge=0, le=16)
    edge_detail: float = Field(default=50, ge=0, le=100)
    saturation_floor: float = Field(default=0.04, ge=0.0, le=1.0)
    luma_tolerance_ev: float = Field(default=1.0, gt=0.0, le=12.0)
    chroma_tolerance: float = Field(default=0.08, gt=0.0, le=1.0)

    @model_validator(mode="after")
    def validate_leaf_payload(self) -> "MaskLeaf":
        if self.type in {"linear_gradient", "sampled_gradient"} and (self.start is None or self.end is None):
            raise ValueError(f"{self.type} masks require start and end points")
        if self.gradient_midpoint_1 >= self.gradient_midpoint_2:
            raise ValueError("gradient midpoint controls must be ordered")
        if self.type == "path" and len(self.nodes) < 3:
            raise ValueError("path masks require at least three nodes")
        if self.type == "path" and self.feather_nodes and len(self.feather_nodes) < 3:
            raise ValueError("editable feather boundaries require at least three nodes")
        if self.type == "path" and self.feather_mode == "symmetric" and self.feather_nodes:
            raise ValueError("legacy symmetric path feathering cannot carry editable feather nodes")
        if self.type == "path":
            inner = _flatten_validation_path(self.nodes)
            if not _validation_path_is_simple(inner):
                raise ValueError("path masks cannot self-intersect")
            if self.feather_nodes:
                outer = _flatten_validation_path(self.feather_nodes)
                # A folded outer guide is valid for additive feathering: each
                # local band contributes coverage and overlaps merge by max.
                # Preserve the containment guard for ordinary simple guides.
                if (
                    self.feather > 1e-8
                    and _validation_path_is_simple(outer)
                    and not all(_validation_polygon_contains(point, outer) for point in inner)
                ):
                    raise ValueError("editable feather boundaries must contain the complete path")
        if self.type == "sampled_point" and self.sample is None:
            raise ValueError("sampled_point masks require a sample point")
        if not (
            self.fade_in_start_ev
            <= self.full_start_ev
            <= self.full_end_ev
            <= self.fade_out_end_ev
        ):
            raise ValueError("luminance range handles must be ordered")
        if (self.reference_start_ev is None) != (self.reference_end_ev is None):
            raise ValueError("luminance reference bounds must both be set or both be omitted")
        if self.type == "luminance_range" and self.reference_start_ev is not None and not (
            self.reference_start_ev
            <= self.full_start_ev
            <= self.full_end_ev
            <= self.reference_end_ev
        ):
            raise ValueError("refined luminance range must remain inside its reference bounds")
        return self


class MaskExpression(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(default_factory=lambda: str(uuid4()), min_length=1, max_length=128)
    enabled: bool = True
    operator: Literal["leaf", "union", "intersect", "subtract"] = "leaf"
    leaf: MaskLeaf | None = None
    children: list["MaskExpression"] = Field(default_factory=list, max_length=64)
    inverted: bool = False

    @model_validator(mode="after")
    def validate_expression(self) -> "MaskExpression":
        if self.operator == "leaf":
            if self.leaf is None or self.children:
                raise ValueError("leaf expressions require exactly one leaf payload")
        elif self.leaf is not None or len(self.children) < 2:
            raise ValueError("mask operators require at least two child expressions")
        return self


def _default_local_mask() -> MaskExpression:
    return MaskExpression(
        leaf=MaskLeaf(
            type="linear_gradient",
            start=MaskPoint(x=0.25, y=0.5),
            end=MaskPoint(x=0.75, y=0.5),
        )
    )


class LocalGrade(BaseModel):
    """Pixel-local controls supported by the first local-rendering phase."""

    hsl_section_enabled: bool = True
    hsl: HSLRecipe = Field(default_factory=HSLRecipe)

    model_config = ConfigDict(extra="forbid")

    enabled: bool = True
    exposure: float = Field(default=0.0, ge=-8.0, le=8.0)
    highlights: float = Field(default=0.0, ge=-100.0, le=100.0)
    midtones: float = Field(default=0.0, ge=-100.0, le=100.0)
    shadows: float = Field(default=0.0, ge=-100.0, le=100.0)
    blacks: float = Field(default=0.0, ge=-100.0, le=100.0)
    whites: float = Field(default=0.0, ge=-100.0, le=100.0)
    shadows_center: float = Field(default=-1.5, ge=-12.0, le=12.0)
    shadows_width: float = Field(default=5.0, ge=0.5, le=24.0)
    midtones_center: float = Field(default=0.0, ge=-12.0, le=12.0)
    midtones_width: float = Field(default=4.0, ge=0.5, le=24.0)
    highlights_center: float = Field(default=2.25, ge=-12.0, le=12.0)
    highlights_width: float = Field(default=4.5, ge=0.5, le=24.0)
    contrast: float = Field(default=0.0, ge=-2.0, le=2.0)
    contrast_pivot: float = Field(default=0.18, ge=0.001, le=4.0)
    white_balance_kelvin: int = Field(default=6500, ge=1000, le=25000)
    tint: float = Field(default=0.0, ge=-2.0, le=2.0)
    saturation: float = Field(default=0.0, ge=-1.0, le=3.0)
    vibrance: float = Field(default=0.0, ge=-1.0, le=3.0)
    luma_curve: list[list[float]] = Field(default_factory=_default_curve_points)
    red_curve: list[list[float]] = Field(default_factory=_default_curve_points)
    green_curve: list[list[float]] = Field(default_factory=_default_curve_points)
    blue_curve: list[list[float]] = Field(default_factory=_default_curve_points)
    color_grading: ColorGradingAdjustments = Field(default_factory=ColorGradingAdjustments)
    detail: DetailAdjustments = Field(default_factory=DetailAdjustments)


class LocalSdrMatch(BaseModel):
    signature: str
    out_of_date: bool = False
    metrics: dict[str, float] = Field(default_factory=dict)


class LocalAdjustment(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(default_factory=lambda: str(uuid4()), min_length=1, max_length=128)
    name: str = Field(default="Local Adjustment", min_length=1, max_length=120)
    enabled: bool = True
    opacity: float = Field(default=1.0, ge=0.0, le=1.0)
    mask: MaskExpression = Field(default_factory=_default_local_mask)
    hdr_grade: LocalGrade = Field(default_factory=LocalGrade)
    sdr_grade: LocalGrade = Field(default_factory=lambda: LocalGrade(highlights_center=1.75, highlights_width=3.5))
    sdr_match: LocalSdrMatch | None = None


class DenoiseLiveControls(BaseModel):
    model_config = ConfigDict(extra="ignore")

    amount: float = Field(default=0.60, ge=0.0, le=1.0)
    luminance: float = Field(default=0.5, ge=0.0, le=1.0)
    color_noise: float = Field(default=0.75, ge=0.0, le=1.0)
    detail_recovery: float = Field(default=0.5, ge=0.0, le=1.0)
    # Adaptive only: strength by noise size, 0.5 being the measured amount.
    # Finest covers ~1-2 px, fine ~2-4 px, medium ~8 px, coarse ~16-32 px.
    finest_noise: float = Field(default=0.5, ge=0.0, le=1.0)
    fine_noise: float = Field(default=0.5, ge=0.0, le=1.0)
    medium_noise: float = Field(default=0.5, ge=0.0, le=1.0)
    coarse_noise: float = Field(default=0.5, ge=0.0, le=1.0)
    method: Literal["clean_grain", "micro_grain", "high_iso"] = "clean_grain"
    micro_luminance: float = Field(default=0.5, ge=0.0, le=1.0)
    micro_color: float = Field(default=0.5, ge=0.0, le=1.0)
    micro_detail: float = Field(default=0.5, ge=0.0, le=1.0)
    high_iso_luminance: float = Field(default=1.0, ge=0.0, le=2.0)
    high_iso_color: float = Field(default=1.0, ge=0.0, le=2.0)
    high_iso_grain: float = Field(default=0.15, ge=0.0, le=0.5)
    high_iso_shadow_color: float = Field(default=0.0, ge=0.0, le=1.0)
    high_iso_stronger_halo_cleanup: bool = False
    grain_evenness: float = Field(default=1.0, ge=0.0, le=1.0)
    clean_splotches: bool = True
    clean_fringes: bool = True
    stronger_fringe_repair: bool = False
    stronger_mottle_removal: bool = CLEAN_GRAIN_STRONGER_MOTTLE_DEFAULT
    protect_color_edges: bool = False
    color_splotches: float = Field(default=1.0, ge=0.0, le=1.0)
    splotch_size: Literal["small", "large"] = "small"

    @field_validator("method", mode="before")
    @classmethod
    def retire_simple_method(cls, method: object) -> object:
        # Saved Simple grades use the same sliders as Clean Grain.
        return "clean_grain" if method == "standard" else method


class DenoiseAnalysisSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # All methods share the same noise measurement.
    algorithm_version: Literal["adaptive-atrous-v1"] = "adaptive-atrous-v1"


class DenoiseDocumentSettings(BaseModel):
    """One Denoise for the photo, applied to both the HDR and SDR renditions.

    Steve, December 5, 2026: Denoise is a global adjustment, locked between
    HDR and SDR, so the two renditions can never disagree about noise.
    """

    model_config = ConfigDict(extra="forbid")

    schema_version: Literal[2] = 2
    enabled: bool = False
    controls: DenoiseLiveControls = Field(default_factory=DenoiseLiveControls)
    analysis: DenoiseAnalysisSettings = Field(default_factory=DenoiseAnalysisSettings)


class SDRMatchQualityMetrics(BaseModel):
    """Diagnostics for a materialized match; never participates in rendering."""

    model_config = ConfigDict(extra="forbid")

    median_luma_error: float = Field(ge=0.0, allow_inf_nan=False)
    p95_luma_error: float = Field(ge=0.0, allow_inf_nan=False)
    median_oklab_error: float = Field(ge=0.0, allow_inf_nan=False)
    p95_oklab_error: float = Field(ge=0.0, allow_inf_nan=False)


class SdrMatchState(BaseModel):
    """How the last Match went; never participates in rendering."""

    model_config = ConfigDict(extra="forbid")

    materialized_status: Literal["matched", "needs_review"] | None = None
    materialized_metrics: SDRMatchQualityMetrics | None = None
    rematch_required: bool = False
    link_fallback_reason: str | None = Field(default=None, max_length=240)

    @model_validator(mode="after")
    def validate_status_and_metrics(self) -> "SdrMatchState":
        if (self.materialized_status is None) != (self.materialized_metrics is None):
            raise ValueError("materialized SDR Match status and metrics must be stored together")
        return self


class LensCorrectionSettings(BaseModel):
    """Reproducible Lensfun selection without silently substituting profiles."""

    model_config = ConfigDict(extra="forbid")

    mode: Literal["off", "auto", "manual"] = "auto"
    profile_id: str | None = Field(default=None, max_length=512)
    database_version: str | None = Field(default=None, max_length=128)
    distortion: bool = True
    chromatic_aberration: bool = True
    vignetting: bool = True
    focal_length_mm: float | None = Field(default=None, gt=0.0, le=2000.0)
    aperture: float | None = Field(default=None, gt=0.0, le=128.0)
    focus_distance_m: float | None = Field(default=None, gt=0.0, le=1_000_000.0)


class RawHighlightReconstructionSettings(BaseModel):
    """Versioned pre-demosaic highlight reconstruction stored in the RAW recipe."""

    model_config = ConfigDict(extra="forbid")

    enabled: bool = True
    # "edge_colour_v1" (prototype, October 2026) runs opposed colour, then
    # recolours clipped areas from their surroundings (highlight_edge_colour.py).
    method: Literal["opposed_color_v1", "edge_colour_v1"] = "opposed_color_v1"
    clipping_threshold: float = Field(default=1.0, ge=0.5, le=1.5, allow_inf_nan=False)
    # Edge colour only: how far the blend reaches past the clip line, as % of the long edge.
    edge_colour_expand_percent: float = Field(default=0.5, ge=0.0, le=3.0, allow_inf_nan=False)


class RawPixelCleanupSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    # Steve, November 25: both on by default for new photos; grades that saved
    # them off keep them off.
    remove_hot_pixels: bool = True
    even_out_specks: bool = True
    speck_threshold: float = Field(default=2.5, ge=2.0, le=4.0, allow_inf_nan=False)


class RawImportSettings(BaseModel):
    """Small, deterministic RAW-development surface stored with the project."""

    model_config = ConfigDict(extra="forbid")

    white_balance: Literal["as_shot"] = "as_shot"
    demosaic: Literal["ahd"] = "ahd"
    pixel_cleanup: RawPixelCleanupSettings = Field(default_factory=RawPixelCleanupSettings)
    highlight_reconstruction: RawHighlightReconstructionSettings = Field(
        default_factory=RawHighlightReconstructionSettings
    )
    lens: LensCorrectionSettings = Field(default_factory=LensCorrectionSettings)


class SourceReference(BaseModel):
    model_config = ConfigDict(extra="forbid")

    filename: str
    fingerprint_sha256: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")
    durable_path: str | None = None
    byte_size: int | None = Field(default=None, ge=0)
    raw_import_settings: RawImportSettings = Field(default_factory=RawImportSettings)
    luminance: SourceLuminanceDescriptor

    @model_validator(mode="before")
    @classmethod
    def keep_saved_pixel_cleanup_off(cls, value: Any) -> Any:
        # Pixel cleanup defaults on for new photos (Steve, November 25). A grade
        # saved before an option existed never chose it, so it stays off.
        if not isinstance(value, dict) or not isinstance(value.get("raw_import_settings"), dict):
            return value
        raw = dict(value["raw_import_settings"])
        cleanup = raw.get("pixel_cleanup")
        cleanup = dict(cleanup) if isinstance(cleanup, dict) else {}
        for field in ("remove_hot_pixels", "even_out_specks"):
            cleanup.setdefault(field, False)
        return {**value, "raw_import_settings": {**raw, "pixel_cleanup": cleanup}}


class RepairRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=128)
    name: str = Field(default="Dust repair", max_length=128)
    enabled: bool = True
    recipe: InpaintRecipe


class FramingLayer(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled: bool = True
    color: str = Field(default="#ffffff", pattern=r"^#[0-9a-fA-F]{6}$")
    unit: Literal["percent", "px"] = "percent"
    value: float = Field(default=5.0, ge=0.0, allow_inf_nan=False)


class PhotoFraming(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled: bool = False
    frame: FramingLayer = Field(default_factory=FramingLayer)
    border: FramingLayer = Field(default_factory=lambda: FramingLayer(color="#202020", value=0.25))


class EditDocument(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: Literal[4] = 4
    app_version: str = APP_VERSION
    section_versions: dict[str, int] = Field(default_factory=lambda: __import__("hdr_finisher.saved_grades", fromlist=["SECTION_VERSIONS"]).SECTION_VERSIONS.copy())
    saved_at: str | None = None
    hdr_reference_white_nits: Literal[100, 203]
    source: SourceReference
    interpretation_override: "SourceInterpretationOverride" = Field(default_factory=lambda: SourceInterpretationOverride())
    global_adjustments: AdjustmentState = Field(default_factory=AdjustmentState)
    local_adjustments: list[LocalAdjustment] = Field(default_factory=list, max_length=256)
    repairs: list[RepairRecord] = Field(default_factory=list, max_length=256)
    denoise: DenoiseDocumentSettings = Field(default_factory=DenoiseDocumentSettings)
    sdr_match: SdrMatchState = Field(default_factory=SdrMatchState)
    framing: PhotoFraming = Field(default_factory=PhotoFraming)

    @model_validator(mode="before")
    @classmethod
    def reject_legacy_documents(cls, value: Any) -> Any:
        if isinstance(value, dict) and value.get("schema_version") in {1, 2, 3}:
            raise ValueError(
                "Unsupported project schema v1/v2/v3. HDR Finisher v4 projects must be created again; migration is not supported."
            )
        return value

    @model_validator(mode="after")
    def set_source_grain(self) -> EditDocument:
        adjustments = self.global_adjustments.with_source_grain(self.source.fingerprint_sha256)
        if adjustments is not self.global_adjustments:
            self.global_adjustments = adjustments
        return self

    @field_validator("hdr_reference_white_nits", mode="before")
    @classmethod
    def validate_hdr_reference_white(cls, value: object) -> int:
        return validate_reference_white(value)


class EditCommand(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_revision: int = Field(ge=0)
    command_type: Literal[
        "replace_document",
        "set_raw_development",
        "set_hdr_reference_white",
        "set_global_adjustments",
        "set_denoise_settings",
        "set_photo_framing",
        "set_repairs",
        "create_local",
        "update_local",
        "delete_local",
        "reorder_locals",
        "set_sdr_match",
        "revert_rendition",
        "undo",
        "redo",
    ]
    target_id: str | None = None
    history_group: str | None = Field(default=None, min_length=1, max_length=128)
    payload: dict[str, Any] = Field(default_factory=dict)


class EditCommandBatch(BaseModel):
    commands: list[EditCommand] = Field(min_length=1, max_length=100)


class SdrMatchActionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_revision: int = Field(ge=0)
    authored_sdr_override_consent: bool = False
    section: Literal["whole", "tone", "highlight"] = "whole"
    # The page will render Match candidates on its GPU (sdr_match_remote).
    gpu_candidates: bool = False
    # Diagnostic: also render each GPU candidate on the CPU and report the difference.
    verify_gpu_candidates: bool = False


class EditStateResponse(BaseModel):
    recovery_ticket: int | None = None
    recovery_durable: bool = True
    repair_rendering: list[dict] = Field(default_factory=list)
    revision: int = Field(ge=0)
    source_epoch: int = Field(ge=0)
    document: EditDocument
    dirty: bool = False
    can_undo: bool = False
    can_redo: bool = False


class PreviewSettings(BaseModel):
    long_edge: int = 1600
    format: str = "png"


class SessionPayload(BaseModel):
    recovery_ticket: int | None = None
    recovery_durable: bool = True
    repair_rendering: list[dict] = Field(default_factory=list)
    grade_notice: dict | None = None
    session_id: str
    source: SourceImageDescriptor
    metadata: MetadataPayload
    analysis: HDRAnalysis
    adjustments: AdjustmentState
    edit_document: EditDocument | None = None
    edit_revision: int = Field(default=0, ge=0)
    dirty: bool = False
    can_undo: bool = False
    can_redo: bool = False
    preview: PreviewSettings
    capabilities: dict[str, CapabilityInfo]


class SessionSummary(BaseModel):
    session: SessionPayload | None


class SourceInterpretationOverride(BaseModel):
    color_space: str | None = None
    transfer_function: str | None = None
    linear_reference: Literal["scene_0_18", "diffuse_white_1_0"] | None = None


class ScopeRegion(BaseModel):
    """Normalized post-geometry rectangle."""

    model_config = ConfigDict(extra="forbid")

    x: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    y: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    width: float = Field(gt=0.0, le=1.0, allow_inf_nan=False)
    height: float = Field(gt=0.0, le=1.0, allow_inf_nan=False)

    @model_validator(mode="after")
    def validate_extents(self) -> "ScopeRegion":
        if self.x + self.width > 1.000001 or self.y + self.height > 1.000001:
            raise ValueError("Scope region must stay within the post-geometry frame.")
        return self


class PreviewRequest(BaseModel):
    cpu_fallback_reason: str | None = Field(default=None, max_length=1024)
    adjustments: AdjustmentState | None = None
    transient_adjustments: bool = False
    edit_revision: int | None = Field(default=None, ge=0)
    request_id: str | None = None
    generation: int | None = Field(default=None, ge=0)
    tier: Literal["interactive", "settled", "refinement"] = "settled"
    long_edge: int | None = Field(default=None, ge=256, le=16384)
    hdr_display: bool = True
    include_locals: bool = True
    micro_grain_controls: DenoiseLiveControls | None = None
    micro_grain_original: bool = False
    micro_grain_viewport: ScopeRegion | None = None
    background_preview: bool = False
    local_adjustments: list[LocalAdjustment] | None = None
    scope_region: ScopeRegion | None = None
    # Engineering-only. "whole" is the shipped route; "strips" asks for the
    # bounded CPU path and is answered 409 with the refusal list when this
    # graph cannot run there exactly. The engineering-only Full selector uses
    # it for CPU preview; public tiers still request the shipped whole route.
    execution: Literal["whole", "strips"] = "whole"


class LocalMaskBitmapVerdictRequest(BaseModel):
    """Classify a bounded GPU bitmap without rasterizing the source mask."""

    model_config = ConfigDict(extra="forbid")
    mask: MaskExpression
    edit_revision: int | None = Field(default=None, ge=0)
    long_edge: int = Field(ge=256, le=3200)
    geometry_signature: str
    width: int = Field(ge=1, le=3200)
    height: int = Field(ge=1, le=3200)
    bitmap: str = Field(max_length=13653336)


class LocalMaskPreviewRequest(BaseModel):
    """A non-persistent mask draft compiled against the current session source."""

    model_config = ConfigDict(extra="forbid")

    mask: MaskExpression
    adjustments: AdjustmentState | None = None
    edit_revision: int | None = Field(default=None, ge=0)
    long_edge: int = Field(default=1600, ge=256, le=16384)
    geometry_signature: str | None = None


MAX_MASK_TILE_BATCH_ENTRIES = 64
MAX_MASK_TILE_BATCH_BYTES = 128 * 1024 * 1024


class LocalMaskTileRequest(BaseModel):
    """One globally anchored local-mask tile inside a batch request."""

    model_config = ConfigDict(extra="forbid")

    local_id: str = Field(min_length=1, max_length=128)
    mask_path: str | None = Field(default=None, pattern=r"^\d+(?:\.\d+)*$")
    x: int = Field(default=0, ge=0)
    y: int = Field(default=0, ge=0)
    width: int = Field(default=512, ge=1, le=8192)
    height: int = Field(default=512, ge=1, le=8192)
    halo: int = Field(default=0, ge=0, le=2048)


class LocalMaskTileBatchRequest(BaseModel):
    """A bounded batch of local-mask tiles sharing one edit revision.

    One request carries many tiles so a tiled generation no longer needs one
    HTTP request per tile.  The count and total haloed payload are capped here,
    before the endpoint compiles anything, so a malformed client cannot make
    the backend materialize an unbounded response.
    """

    model_config = ConfigDict(extra="forbid")

    tiles: list[LocalMaskTileRequest] = Field(min_length=1, max_length=MAX_MASK_TILE_BATCH_ENTRIES)
    long_edge: int = Field(default=1600, ge=256, le=16384)
    edit_revision: int | None = Field(default=None, ge=0)
    geometry_signature: str | None = None
    bounded_geometry: bool = False

    @model_validator(mode="after")
    def validate_batch_bytes(self) -> "LocalMaskTileBatchRequest":
        total = sum(
            (tile.width + tile.halo * 2) * (tile.height + tile.halo * 2)
            for tile in self.tiles
        )
        if total > MAX_MASK_TILE_BATCH_BYTES:
            raise ValueError(
                f"A mask tile batch may not exceed {MAX_MASK_TILE_BATCH_BYTES} bytes of haloed tiles."
            )
        return self


class GeometryMapRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    adjustments: AdjustmentState | None = None
    edit_revision: int | None = Field(default=None, ge=0)
    long_edge: int = Field(default=1600, ge=256, le=16384)


class GeometryMapResponse(BaseModel):
    geometry_signature: str
    output_to_source: list[float] = Field(min_length=9, max_length=9)
    source_to_output: list[float] = Field(min_length=9, max_length=9)
    output_width: int = Field(gt=0)
    output_height: int = Field(gt=0)
    full_output_width: int = Field(gt=0)
    full_output_height: int = Field(gt=0)


class PerspectiveGuideLine(BaseModel):
    model_config = ConfigDict(extra="forbid")

    start: MaskPoint
    end: MaskPoint

    @model_validator(mode="after")
    def validate_length(self) -> "PerspectiveGuideLine":
        if math.hypot(self.end.x - self.start.x, self.end.y - self.start.y) < 0.05:
            raise ValueError("perspective guide lines must span at least five percent of the image")
        return self


class PerspectiveSolveRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    adjustments: AdjustmentState
    vertical_guides: list[PerspectiveGuideLine] = Field(default_factory=list, max_length=2)
    horizontal_guides: list[PerspectiveGuideLine] = Field(default_factory=list, max_length=2)
    edit_revision: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def validate_guide_pairs(self) -> "PerspectiveSolveRequest":
        if len(self.vertical_guides) not in {0, 2} or len(self.horizontal_guides) not in {0, 2}:
            raise ValueError("perspective solving requires exactly two guides for each selected orientation")
        if not self.vertical_guides and not self.horizontal_guides:
            raise ValueError("at least one perspective guide pair is required")
        return self


class PerspectiveSolveResponse(BaseModel):
    perspective_horizontal: float = Field(ge=-100.0, le=100.0)
    perspective_vertical: float = Field(ge=-100.0, le=100.0)
    perspective_rotate: float = Field(ge=-45.0, le=45.0)
    residual_degrees: float = Field(ge=0.0)
    guide_transform: list[float] = Field(min_length=9, max_length=9)


class LocalLuminanceSampleRequest(BaseModel):
    """Viewport points sampled against the fixed scene-linear mask source."""

    model_config = ConfigDict(extra="forbid")

    points: list[MaskPoint] = Field(min_length=1, max_length=512)
    edit_revision: int | None = Field(default=None, ge=0)
    long_edge: int = Field(default=1600, ge=256, le=16384)
    # Hue picking samples this lane's picture before HSL (the hue mask's input).
    lane: PreviewKind = PreviewKind.HDR


class LocalLuminanceSampleResponse(BaseModel):
    low_ev: float
    high_ev: float
    center_ev: float
    sample_count: int = Field(ge=1)


class HistogramChannel(BaseModel):
    name: str
    bins: list[int]
    grid: list[list[int]] = Field(default_factory=list)


class ScopeGuide(BaseModel):
    value: float
    label: str


class ScopeStat(BaseModel):
    label: str
    value: str


class ScopeResponse(BaseModel):
    preview_kind: PreviewKind
    scope_type: str = "histogram"
    tier: Literal["interactive", "settled", "refinement"] = "settled"
    generation: int | None = None
    normalization_peak: int = 1
    peak_value: float = 0.0
    micro_source_long_edge: int | None = None
    clipped: bool = False
    x_axis: str = "normalized"
    bin_edges: list[float] = Field(default_factory=list)
    guides: list[ScopeGuide] = Field(default_factory=list)
    stats: list[ScopeStat] = Field(default_factory=list)
    channels: list[HistogramChannel]


class ExportTargetIdentity(BaseModel):
    device: str
    inode: str
    size: str
    modifiedNs: str


_ENCODING_FIELD_ORDER = (
    "format", "quality", "jpeg_gain_map_quality", "jpeg_gain_map_scale",
    "jpeg_chroma_subsampling", "avif_bit_depth", "avif_chroma_subsampling",
    "avif_gain_map_chroma_subsampling", "avif_gain_map_quality", "avif_gain_map_scale",
    "jpegxl_precision", "jpegxl_high_fidelity", "dithering",
)


class WatermarkSettings(BaseModel):
    mode: Literal["off", "text", "rendition_test"] = "off"
    text: str = Field(default="HDR Finisher", max_length=120)
    position: Literal["top_left", "top_right", "bottom_left", "bottom_right"] = "bottom_right"
    size: float = Field(default=4, ge=1, le=15, allow_inf_nan=False)
    opacity: float = Field(default=1, ge=0, le=1, allow_inf_nan=False)

    @field_validator("text")
    @classmethod
    def single_line(cls, value):
        if any(ord(c) < 32 for c in value):
            raise ValueError("Watermark text must be a single line without control characters.")
        return value


class _EncodingSettings(BaseModel):
    _serialized_field_order: ClassVar[tuple[str, ...]]

    format: str = "jpeg_ultrahdr"
    quality: int = Field(default=85, ge=1, le=100)
    jpeg_gain_map_quality: int = Field(default=100, ge=1, le=100)
    jpeg_gain_map_scale: Literal["full", "half"] = "full"
    jpeg_chroma_subsampling: Literal["420", "422", "444"] = "420"
    avif_bit_depth: Literal[8, 10, 12] = 10
    avif_chroma_subsampling: Literal["420", "422", "444"] = "420"
    avif_gain_map_chroma_subsampling: Literal["400", "420", "422", "444"] = "444"
    avif_gain_map_quality: int | None = Field(default=None, ge=1, le=100)
    avif_gain_map_scale: Literal["full", "half"] = "half"
    jpegxl_precision: Literal["uint10", "uint12", "uint16", "float16", "float32"] = "uint12"
    jpegxl_high_fidelity: bool = False
    dithering: Literal["auto", "off", "subtle"] = "auto"
    watermark: WatermarkSettings = Field(default_factory=WatermarkSettings)
    export_with_frame: bool = True
    output_finishing: OutputFinishingSettings = Field(default_factory=OutputFinishingSettings)

    @model_validator(mode="after")
    def resolve_jpegxl_fidelity(self):
        if self.jpegxl_high_fidelity and self.format in {"jpegxl_hdr", "sdr_jpegxl"}:
            self.quality = 100
            self.jpegxl_precision = "uint12"
            self.dithering = "off"
        return self

    @model_serializer(mode="wrap")
    def preserve_serialized_field_order(self, handler):
        payload = handler(self)
        return {
            name: payload[name]
            for name in type(self)._serialized_field_order
            if name in payload
        }


class ExportSettings(_EncodingSettings):
    _serialized_field_order: ClassVar[tuple[str, ...]] = (
        *_ENCODING_FIELD_ORDER[:10],
        "sdr_png_bit_depth",
        *_ENCODING_FIELD_ORDER[10:],
        "metadata_policy", "metadata_template", "metadata_strip_location", "metadata_strip_serials", "metadata_sequence", "guarantee_hdr_peak", "output_path", "path_grant", "overwrite", "overwrite_target",
        "edit_revision", "output_finishing", "watermark", "export_with_frame", "editing_measurements",
    )

    sdr_png_bit_depth: Literal[8, 16] = 8
    metadata_policy: Literal["none", "copyright", "all_except_location", "all_including_location"] = "none"
    metadata_template: dict[Literal["title", "caption", "creator", "copyright"], str] = Field(default_factory=dict)
    metadata_strip_location: bool = False
    metadata_strip_serials: bool = False
    metadata_sequence: int = Field(default=1, ge=1)

    @field_validator("metadata_template")
    @classmethod
    def validate_metadata_template(cls, value):
        import re
        for text in value.values():
            if len(text) > 8000 or "\x00" in text:
                raise ValueError("Metadata template fields must be at most 8000 characters without nulls.")
            if re.search(r"\{(?!(?:filename|capture_date|sequence|seq)\})[^{}]*\}", text):
                raise ValueError("Metadata tokens are {filename}, {capture_date} and {sequence}.")
        return value

    # Additional codec-limit check when Highlight Compression is bypassed.
    guarantee_hdr_peak: bool = False
    output_path: str | None = None
    path_grant: str | None = None
    overwrite: bool = False
    overwrite_target: ExportTargetIdentity | None = None
    edit_revision: int | None = Field(default=None, ge=0)
    editing_measurements: dict[str, dict[str, float]] = Field(default_factory=dict)
    _exact_measurements: dict[str, dict[str, float]] = PrivateAttr(default_factory=dict)


class ExportResponse(BaseModel):
    renderer: Literal["cpu", "gpu"] = "cpu"
    fallback_reason: str | None = None
    accepted: bool
    backend: str
    message: str
    output_path: str | None = None
    timings_ms: dict[str, float] = Field(default_factory=dict)
    measurement_warnings: list[str] = Field(default_factory=list)
    # Exported, but something the user may care about (an HDR peak over target).
    delivery_notes: list[str] = Field(default_factory=list)


class DirectoryPickRequest(BaseModel):
    initial_directory: str | None = None


class DirectoryPickResponse(BaseModel):
    directory: str | None = None


class FavoritePathRequest(BaseModel):
    path: str


class DesktopPathGrantRequest(BaseModel):
    path: str
    intent: Literal["source-open", "source-relink", "project-open", "project-save", "export-directory", "export-file"]


class DesktopPathGrantResponse(BaseModel):
    grant: str
    path: str


class DesktopSessionOpenRequest(BaseModel):
    grant: str
    raw_import_settings: RawImportSettings = Field(default_factory=RawImportSettings)


class ImportJobRequest(BaseModel):
    grant: str
    opening_owner: str | None = None
    item_key: str | None = None
    recovery: bool = False
    raw_import_settings: RawImportSettings = Field(default_factory=RawImportSettings)
    replace_session_id: str | None = None


class RawApplyReuseRequest(DesktopSessionOpenRequest):
    expected_revision: int = Field(ge=0)


class DesktopProjectOpenRequest(BaseModel):
    project_grant: str
    source_grant: str | None = None


class DesktopProjectSaveRequest(BaseModel):
    project_grant: str


class ProofArtifactRequest(_EncodingSettings):
    _serialized_field_order: ClassVar[tuple[str, ...]] = (
        "adjustments", "edit_revision", *_ENCODING_FIELD_ORDER,
        "long_edge", "full_size", "output_finishing", "watermark", "export_with_frame", "guarantee_hdr_peak", "force", "editing_measurements",
    )

    adjustments: AdjustmentState | None = None
    edit_revision: int | None = Field(default=None, ge=0)
    quality: int = Field(default=90, ge=1, le=100)
    long_edge: int = Field(default=1200, ge=256, le=1600)
    # A full-size proof is the export itself: the session's own source at its
    # own resolution, not a downscaled level. ``long_edge`` is ignored for it.
    full_size: bool = False
    guarantee_hdr_peak: bool = False
    # An explicit Build proof is the user's escape hatch when they suspect the
    # cached artifact rather than the grade, so it rebuilds instead of replaying
    # the cache. Excluded from the request signature: a forced build must land
    # on the same cache entry an ordinary one would, not a parallel one.
    force: bool = False
    editing_measurements: dict[str, dict[str, float]] = Field(default_factory=dict)

    def to_export_settings(self, output_path: str) -> ExportSettings:
        encoding = {
            name: getattr(self, name)
            for name in _ENCODING_FIELD_ORDER
        }
        return ExportSettings(
            **encoding,
            output_path=output_path,
            overwrite=True,
            output_finishing=self.output_finishing,
            guarantee_hdr_peak=self.guarantee_hdr_peak,
            export_with_frame=self.export_with_frame,
            watermark=self.watermark,
        )


class ProjectSaveRequest(BaseModel):
    path: str
    source_path: str | None = None


class ProjectOpenRequest(BaseModel):
    path: str
    source_path: str | None = None


class ProjectResponse(BaseModel):
    path: str
    revision: int = Field(ge=0)
    document: EditDocument


class JPEGGainMapProofMetadata(BaseModel):
    use_base_color_space: bool
    base_gamut: str
    alternate_gamut: str
    reconstruction_gamut: str
    min_content_boost: float
    max_content_boost: float
    gamma: float
    hdr_capacity_min: float
    hdr_capacity_max: float
    offset_sdr: float
    offset_hdr: float


class ProofArtifactResponse(BaseModel):
    delivery_notes: list[str] = Field(default_factory=list)
    artifact_id: str
    renderer: Literal["gpu", "cpu"] = "cpu"
    fallback_reason: str | None = None
    format: str
    media_type: str
    byte_size: int
    sha256: str
    url: str
    wrong_mime_url: str
    width: int
    height: int
    # True when the proof was encoded from the source at its own resolution,
    # which is what an export does. A reduced proof must be labelled as one.
    full_size: bool = False
    quality: int
    metadata_summary: str
    encoded_headroom: float
    jpeg_gain_map: JPEGGainMapProofMetadata | None = None
    measurement_warnings: list[str] = Field(default_factory=list)


class ProofMatrixRequest(BaseModel):
    artifact_id: str
    display_headroom: float | None = Field(default=None, ge=0.0, le=16.0)


class ProofReconstructionTarget(BaseModel):
    mode: Literal["auto", "fixed", "full"] = "auto"
    peak_nits: float | None = Field(default=None, ge=100.0, le=10000.0)
    display_id: str | None = None

    @model_validator(mode="after")
    def validate_fixed_target(self) -> "ProofReconstructionTarget":
        if self.mode == "fixed" and self.peak_nits is None:
            raise ValueError("peak_nits is required for a fixed proof target")
        return self


class ProofReconstructionRequest(BaseModel):
    artifact_id: str
    target: ProofReconstructionTarget


class ProofMatrixTile(BaseModel):
    id: str
    label: str
    target_headroom: float
    url: str
    peak_nits: float
    clipped_percent: float
    above_display_headroom: bool | None = None


class ProofMatrixResponse(BaseModel):
    artifact_id: str
    encoded_headroom: float
    reconstruction: str
    tiles: list[ProofMatrixTile]


class ProofReconstructionResponse(BaseModel):
    artifact_id: str
    format: str
    target_mode: Literal["auto", "fixed", "full"]
    target_label: str
    requested_headroom: float
    resolved_headroom: float
    requested_peak_nits: float | None = None
    resolved_reference_peak_nits: float
    encoded_headroom: float
    capped_by_encoded_headroom: bool
    display_id: str | None = None
    display_label: str | None = None
    display_headroom: float | None = None
    display_max_luminance_nits: float | None = None
    display_can_represent: bool | None = None
    reconstruction: str
    cache_id: str
    tile: ProofMatrixTile
