/* Prototype helper injected before the signed AHD entry point. */
static inline float smooth_unit(float t) {
    t = fminf(fmaxf(t, 0.0f), 1.0f);
    return t * t * (3.0f - 2.0f * t);
}

static inline float rb_clamp(float value, float center_green, const float *raw,
                             const float *green, const int *offsets, int count,
                             const float *fit, int channel, int measured, int width) {
    float low = raw[offsets[0]], high = low;
    for (int j = 1; j < count; j++) {
        float neighbor = raw[offsets[j]];
        low = fminf(low, neighbor);
        high = fmaxf(high, neighbor);
    }
    float limited = bounded(value, low, high);
    float excess = value - limited;
    if (excess == 0.0f) return value;

    float g_high = green[offsets[0]];
    float d_low = raw[offsets[0]] - g_high, d_high = d_low;
    for (int j = 1; j < count; j++) {
        float g = green[offsets[j]], d = raw[offsets[j]] - g;
        g_high = fmaxf(g_high, g);
        d_low = fminf(d_low, d);
        d_high = fmaxf(d_high, d);
    }
    /* Preserve a green peak or trough supported on both sides of an axis.
       A one-sided ramp at an ordinary edge should still be clamped. */
    float sign = excess > 0 ? 1.0f : -1.0f;
    float x = fminf(sign * (center_green - green[-2]), sign * (center_green - green[2]));
    float y = fminf(sign * (center_green - green[-2 * width]), sign * (center_green - green[2 * width]));
    float stroke = smooth_unit(fmaxf(x, y) / fabsf(excess));
    /* Near clipping, preserve the highlight reconstruction's colour. */
    float exposure = fmaxf(high * fit[6 + channel], raw[0] * fit[6 + measured]);
    float unclipped = 1.0f - smooth_unit((exposure - 0.80f) / 0.15f);
    float variance = fit[2 * channel] * fmaxf(high, 0.0f) + fit[2 * channel + 1]
                   + fit[2] * fmaxf(fmaxf(g_high, center_green), 0.0f) + fit[3];
    float step = d_high - d_low;
    float snr2 = step * step / fmaxf(variance, 1.0f);
    return value - excess * (0.85f * smooth_unit((snr2 - 2.25f) / 13.75f) * (1.0f - stroke) * unclipped);
}
