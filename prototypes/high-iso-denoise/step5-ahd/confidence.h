/* Self-contained insert for the temporary signed AHD build. Values are
 * black-subtracted RAW counts; shot/read are independently fitted per phase. */
static float sample_variance(float value, const float *noise) {
    return noise[0] * fmaxf(value, 0.0f) + noise[1] + 1.0f / 12.0f;
}

static float green_weight(const float *values, size_t i, int width, const float *noise) {
    /* Only same-phase green sites, spaced two pixels apart. Propagate the
     * squared coefficients of [1, -2, 1] into its shot/read variance. */
    int stride = width * 2;
    float middle = values[i];
    float l = values[i - 2], r = values[i + 2];
    float u = values[i - stride], d = values[i + stride];
    float middle_var = 4.0f * sample_variance(middle, noise);
    float h = fabsf(l + r - 2.0f * middle) /
        sqrtf(middle_var + sample_variance(l, noise) + sample_variance(r, noise));
    float v = fabsf(u + d - 2.0f * middle) /
        sqrtf(middle_var + sample_variance(u, noise) + sample_variance(d, noise));
    /* Protect strong structure even when both directions are rough. Below
     * 1 sigma use the Astra tie; from 1 to 3 return continuously to AHD. */
    float evidence = fmaxf(fabsf(h - v), 0.5f * fmaxf(h, v));
    float t = fminf(fmaxf((evidence - 1.0f) * 0.5f, 0.0f), 1.0f);
    return t * t * (3.0f - 2.0f * t);
}

static float vote_weight(const float *weights, size_t i, int width, int channel) {
    if (channel == 1) return weights[i];
    /* At R/B sites, protect the structure seen by any of the four local
     * greens. Each was evaluated exclusively on its own phase. */
    return fmaxf(fmaxf(weights[i - 1], weights[i + 1]),
                 fmaxf(weights[i - width], weights[i + width]));
}
