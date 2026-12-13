"""Clean Grain layout and developer-only QUAL-1 experiments."""

import os


# One layout for Grade, Library and delivery, independent of launch settings.
# Only the isolated V1-002 reference tests substitute the split layout.
PREPARED_GRAIN = True
COLOUR_NOISE_REFERENCE = 0.001
BAYER_NOISE_REFERENCE = 0.001


def enabled(candidate):
    return os.environ.get(f"HDR_FINISHER_QUAL_{candidate}") == "1"


def colour_reference():
    return COLOUR_NOISE_REFERENCE if enabled("COLOUR_LEVELS") else 0.0


def raw_cache_suffix():
    return ":qual-raw_levels-v1" if enabled("RAW_LEVELS") else ""
