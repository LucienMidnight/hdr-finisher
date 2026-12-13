"""Production Denoise defaults. Offline comparisons never use launch settings."""

# Only the isolated quality review process substitutes a candidate here.
# Its worker threads must see the same choice as the main calculation.
OFFLINE_CANDIDATE = None


# One layout for Grade, Library and delivery, independent of launch settings.
# Only the isolated V1-002 reference tests substitute the split layout.
PREPARED_GRAIN = True
COLOUR_NOISE_REFERENCE = 0.001
BAYER_NOISE_REFERENCE = 0.001


def enabled(candidate):
    return OFFLINE_CANDIDATE == candidate


def colour_reference():
    return COLOUR_NOISE_REFERENCE if enabled("COLOUR_LEVELS") else 0.0


def raw_cache_suffix():
    return ":qual-raw_levels-v1" if enabled("RAW_LEVELS") else ""
