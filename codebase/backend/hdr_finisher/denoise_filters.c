#include <math.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>

#ifdef _WIN32
#define API __declspec(dllexport)
#define RESTRICT __restrict
#else
#define API
#define RESTRICT restrict
#endif

static int boundary(int position, int length, int reflect_low, int reflect_high) {
    if (position < 0) return reflect_low ? -position : 0;
    if (position >= length) return reflect_high ? 2 * length - 2 - position : length - 1;
    return position;
}

static float spline(float first, float second, float centre, float fourth, float fifth) {
    float value = 0.0f;
    value += first * 0.0625f;
    value += second * 0.25f;
    value += centre * 0.375f;
    value += fourth * 0.25f;
    value += fifth * 0.0625f;
    return value;
}

API void atrous(const float *RESTRICT input, float *RESTRICT vertical, float *RESTRICT output,
                int height, int width, int channels, int step,
                int top, int bottom, int left, int right) {
    int stride = width * channels;
    int reach = 2 * step;
    for (int row = 0; row < height; row++) {
        const float *first = input + boundary(row - reach, height, top, bottom) * stride;
        const float *second = input + boundary(row - step, height, top, bottom) * stride;
        const float *centre = input + row * stride;
        const float *fourth = input + boundary(row + step, height, top, bottom) * stride;
        const float *fifth = input + boundary(row + reach, height, top, bottom) * stride;
        float *target = vertical + row * stride;
        for (int index = 0; index < stride; index++)
            target[index] = spline(first[index], second[index], centre[index], fourth[index], fifth[index]);
    }
    int offset = step * channels;
    for (int row = 0; row < height; row++) {
        const float *source = vertical + row * stride;
        float *target = output + row * stride;
        for (int column = 0; column < width;) {
            if (column == reach && column < width - reach) {
                for (int index = column * channels; index < stride - 2 * offset; index++)
                    target[index] = spline(source[index - 2 * offset], source[index - offset], source[index],
                                           source[index + offset], source[index + 2 * offset]);
                column = width - reach;
                continue;
            }
            int first = boundary(column - reach, width, left, right) * channels;
            int second = boundary(column - step, width, left, right) * channels;
            int fourth = boundary(column + step, width, left, right) * channels;
            int fifth = boundary(column + reach, width, left, right) * channels;
            for (int channel = 0; channel < channels; channel++) {
                int index = column * channels + channel;
                target[index] = spline(source[first + channel], source[second + channel], source[index],
                                       source[fourth + channel], source[fifth + channel]);
            }
            column++;
        }
    }
}

static float mean7(float first, float second, float third, float centre,
                   float fifth, float sixth, float seventh) {
    float value = 0.0f;
    value += first;
    value += second;
    value += third;
    value += centre;
    value += fifth;
    value += sixth;
    value += seventh;
    return value / 7.0f;
}

API void box7(const float *RESTRICT input, float *RESTRICT vertical, float *RESTRICT output,
              int height, int width, int channels) {
    int stride = width * channels;
    for (int row = 0; row < height; row++) {
        const float *first = input + boundary(row - 3, height, 0, 0) * stride;
        const float *second = input + boundary(row - 2, height, 0, 0) * stride;
        const float *third = input + boundary(row - 1, height, 0, 0) * stride;
        const float *centre = input + row * stride;
        const float *fifth = input + boundary(row + 1, height, 0, 0) * stride;
        const float *sixth = input + boundary(row + 2, height, 0, 0) * stride;
        const float *seventh = input + boundary(row + 3, height, 0, 0) * stride;
        float *target = vertical + row * stride;
        for (int index = 0; index < stride; index++)
            target[index] = mean7(first[index], second[index], third[index], centre[index],
                                  fifth[index], sixth[index], seventh[index]);
    }
    for (int row = 0; row < height; row++) {
        const float *source = vertical + row * stride;
        float *target = output + row * stride;
        for (int column = 0; column < width;) {
            if (column == 3 && column < width - 3) {
                for (int index = column * channels; index < stride - 3 * channels; index++)
                    target[index] = mean7(source[index - 3 * channels], source[index - 2 * channels],
                                          source[index - channels], source[index], source[index + channels],
                                          source[index + 2 * channels], source[index + 3 * channels]);
                column = width - 3;
                continue;
            }
            int first = boundary(column - 3, width, 0, 0) * channels;
            int second = boundary(column - 2, width, 0, 0) * channels;
            int third = boundary(column - 1, width, 0, 0) * channels;
            int fifth = boundary(column + 1, width, 0, 0) * channels;
            int sixth = boundary(column + 2, width, 0, 0) * channels;
            int seventh = boundary(column + 3, width, 0, 0) * channels;
            for (int channel = 0; channel < channels; channel++) {
                int index = column * channels + channel;
                target[index] = mean7(source[first + channel], source[second + channel], source[third + channel],
                                      source[index], source[fifth + channel], source[sixth + channel],
                                      source[seventh + channel]);
            }
            column++;
        }
    }
}

/* NumPy rounds the ramp span from the original scalar bounds before division. */
static float ramp(float value, float low, float span) {
    float t = (value - low) / span;
    return t < 0.0f ? 0.0f : t > 1.0f ? 1.0f : t;
}

static float maximum(float a, float b) {
    return a > b || a != a ? a : b;
}

static float minimum(float a, float b) {
    return a < b || a != a ? a : b;
}

API void colour_pair(const float *first, const float *second,
                     const float *core, float *first_x, float *first_y, float *second_x,
                     float *second_y, float *total, float *low, float *high,
                     int height, int width, int stride) {
    for (int row = 0; row < height; row++) {
        for (int x = 0; x < width; x++) {
            int i = row * width + x;
            int sample = row * stride + 2 * x;
            first_x[i] = core[2 * i] - first[sample];
            first_y[i] = core[2 * i + 1] - first[sample + 1];
            second_x[i] = core[2 * i] - second[sample];
            second_y[i] = core[2 * i + 1] - second[sample + 1];
            for (int channel = 0; channel < 2; channel++) {
                int j = 2 * i + channel;
                float pair = (first[sample + channel] + second[sample + channel]) * 0.5f;
                total[j] += pair;
                low[j] = minimum(low[j], pair);
                high[j] = maximum(high[j], pair);
            }
        }
    }
}

API void colour_deltas(const float *core, const float *chroma, const float *total,
                       const float *low, const float *high, float *delta, float *pixel_delta,
                       int count) {
    for (int i = 0; i < count; i++) {
        float surrounding = ((total[i] - low[i]) - high[i]) * 0.5f;
        delta[i] = core[i] - surrounding;
        pixel_delta[i] = chroma[i] - surrounding;
    }
}

API void colour_repair(const float *core, const float *chroma, const float *closest,
                       const float *signal, const float *relative, const float *pixel_relative,
                       const float *limit, const float *dark, const float *peak,
                       const float *delta, const float *pixel_delta, float *output, int count) {
    for (int i = 0; i < count; i++) {
        float rel = relative[i], pixel = pixel_relative[i];
        float isolated = ramp(closest[i] / maximum(signal[i], 1e-7f), .1f, .55f);
        float protection = 1.0f - (1.0f - isolated) * ramp(rel, 5.0f, 7.0f);
        float strength = maximum(ramp(rel, 1.5f, 3.5f),
                                 ramp(pixel, 2.5f, 2.5f) * ramp(rel, .65f, 1.85f));
        float weight = (strength * protection) * limit[i];
        float fine = .8f * ramp(pixel, 1.0f, 3.0f);
        float compact = (dark[i] * ramp(pixel / maximum(peak[i], 1e-6f), .55f, .4f))
                        * ramp(pixel, 1.8f, 2.2f);
        for (int channel = 0; channel < 2; channel++) {
            int j = 2 * i + channel;
            float moderate = (delta[j] + fine * (chroma[j] - core[j])) * weight;
            output[j] = moderate + compact * (pixel_delta[j] * limit[i] - moderate);
        }
    }
}

static void colour_guides_impl(const float *local, const float *luma_noise, const float *peak,
                       const float *background, const float *texture, const float *sharp,
                       const float *fringe, const float *noise,
                       float *limit, float *dark, float *edge_weight, int count, float reference) {
    for (int i = 0; i < count; i++) {
        float light = maximum(local[i], 0.0f);
        float guide_peak = peak[i], guide_background = background[i], guide_light = light;
        if (reference > 0.0f) {
            float scale = reference / luma_noise[i];
            guide_peak *= scale;
            guide_background *= scale;
            guide_light *= scale;
        }
        float highlight = ramp(guide_peak, .065f, .06f);
        float texture_relative = texture[i] / maximum(background[i] + 3.0f * luma_noise[i], 1e-6f);
        float sharp_relative = sharp[i] / maximum(light + 4.0f * luma_noise[i], 1e-6f);
        limit[i] = (1.0f - .97f * highlight) *
                   (1.0f - ramp(texture_relative, .045f, .105f) * ramp(guide_background, .004f, .011f));
        dark[i] = 1.0f - ramp(guide_light, .006f, .008f);
        edge_weight[i] = (.45f * highlight) * ramp(sharp_relative, .06f, .18f) *
                         ramp(fringe[i] / noise[i], 3.0f, 5.0f);
    }
}

API void colour_guides(const float *local, const float *luma_noise, const float *peak,
                       const float *background, const float *texture, const float *sharp,
                       const float *fringe, const float *noise,
                       float *limit, float *dark, float *edge_weight, int count) {
    colour_guides_impl(local, luma_noise, peak, background, texture, sharp, fringe, noise,
                       limit, dark, edge_weight, count, 0.0f);
}

API void colour_guides_relative(const float *local, const float *luma_noise, const float *peak,
                                const float *background, const float *texture, const float *sharp,
                                const float *fringe, const float *noise,
                                float *limit, float *dark, float *edge_weight, int count, float reference) {
    colour_guides_impl(local, luma_noise, peak, background, texture, sharp, fringe, noise,
                       limit, dark, edge_weight, count, reference);
}

/* Grade's Bayer coefficients use the same float32 operations and the same
 * OpenCV neighborhood filters as the NumPy reference. */
static void flux_row(const float *earlier, const float *later, const float *weight,
                     float *flux, int width) {
    for (int x = 0; x < width; x++) {
        const float w = weight[x];
        for (int c = 0; c < 3; c++) {
            int i = 3 * x + c;
            flux[i] = (later[i] - earlier[i]) * w;
        }
    }
}
API void micro_chroma_flux(float *RESTRICT signal, const float *RESTRICT weights,
                      float *RESTRICT flux, int height, int width, int dx, int dy) {
    const int columns = width - dx, rows = height - dy;
    const int offset = 3 * (dy * width + dx);
    for (int row = 0; row < rows; row++) {
        const float *earlier = signal + (size_t) row * width * 3;
        flux_row(earlier, earlier + offset, weights + (size_t) row * columns,
                 flux + (size_t) row * columns * 3, columns);
    }
    /* Both updates use flux from the original signal. When a cell is in
     * both ranges, add its outgoing flux before subtracting incoming flux. */
    for (int row = 0; row < rows; row++) {
        float *earlier = signal + (size_t) row * width * 3;
        const float *flow = flux + (size_t) row * columns * 3;
        for (int i = 0; i < 3 * columns; i++) earlier[i] += flow[i];
    }
    for (int row = 0; row < rows; row++) {
        float *later = signal + (size_t) row * width * 3 + offset;
        const float *flow = flux + (size_t) row * columns * 3;
        for (int i = 0; i < 3 * columns; i++) later[i] -= flow[i];
    }
}
API void micro_pack(const uint16_t *RESTRICT sensor, float *RESTRICT cells, const float *RESTRICT black,
                const float *RESTRICT span, int height, int width, int stride) {
    for (int y = 0; y < height; y += 2) {
        const uint16_t *top = sensor + (size_t)y * stride;
        const uint16_t *bottom = top + stride;
        float *out = cells + (size_t)y * width;
        for (int x = 0; x < width; x += 2) {
            *out++ = (top[x] - black[0]) / span[0];
            *out++ = (top[x + 1] - black[1]) / span[1];
            *out++ = (bottom[x] - black[2]) / span[2];
            *out++ = (bottom[x + 1] - black[3]) / span[3];
        }
    }
}
API void micro_guard(const float *RESTRICT samples, const float *RESTRICT mean, const float *RESTRICT shot,
                 const float *RESTRICT read, const float *RESTRICT floor, const float *RESTRICT bright,
                 uint8_t *RESTRICT seed, int cells) {
    for (int i = 0; i < cells; i++) {
        int hits = 0, light = 0;
        for (int c = 0; c < 4; c++) {
            const float value = samples[4 * i + c], avg = mean[4 * i + c];
            const float variance = shot[c] * (avg > 0.0f ? avg : 0.0f) + read[c];
            const float noise = 5.0f * sqrtf(variance);
            hits += value - avg > (noise > floor[c] ? noise : floor[c]);
            light |= value >= bright[c];
        }
        seed[i] = light || hits >= 2;
    }
}

static float micro_band_delta(float band, float noise, float local, float strength, float gate) {
    const float clipped = noise * ((strength * gate) / local);
    const float sign = (float)((band > 0.0f) - (band < 0.0f));
    return sign * minimum(fabsf(band), clipped);
}

API void micro_brightness(const float *RESTRICT brightness_gate, float *RESTRICT correction,
                          const float *const *bands, const float *const *noise,
                          const float *const *local, const float *strengths,
                          float fine_protection, float broad_protection, int cells) {
    for (int i = 0; i < cells; i++) {
        const float protection = 1.0f - brightness_gate[i];
        const float fine = minimum(1.0f, maximum(0.0f, 1.0f - fine_protection * protection));
        const float broad = 1.0f - broad_protection * protection;
        float value = 0.0f;
        value -= micro_band_delta(bands[0][i], noise[0][i], local[0][i], strengths[0], fine);
        value -= micro_band_delta(bands[1][i], noise[1][i], local[1][i], strengths[1], fine);
        value -= micro_band_delta(bands[2][i], noise[2][i], local[2][i], strengths[2], broad);
        value -= micro_band_delta(bands[3][i], noise[3][i], local[3][i], strengths[3], broad);
        value -= micro_band_delta(bands[4][i], noise[4][i], local[4][i], strengths[4], broad);
        correction[i] = value;
    }
}

/* Fractional signed AHD and graded vote from the Step 13 reference. */
static int deep_clean_phase(const int *cfa, int row, int column) {
    return cfa[(row & 1) * 2 + (column & 1)];
}

static float deep_clean_bounded(float value, float first, float second) {
    return fminf(fmaxf(value, fminf(first, second)), fmaxf(first, second));
}

static float deep_clean_transport(float value) {
    return fminf(value, 65535.0f);
}

static float deep_clean_lab_curve(float value) {
    return value > 0.008856f ? powf(value, 1.0f / 3.0f) : 7.787f * value + 16.0f / 116.0f;
}

/* Fractional signed AHD confidence weighting for Deep Clean. Values are
 * black-subtracted RAW counts; shot/read are independently fitted per deep_clean_phase. */
static float deep_clean_sample_variance(float value, const float *noise) {
    return noise[0] * fmaxf(value, 0.0f) + noise[1] + 1.0f / 12.0f;
}

static float deep_clean_green_weight(const float *values, size_t i, int width, const float *noise) {
    /* Only same-deep_clean_phase green sites, spaced two pixels apart. Propagate the
     * squared coefficients of [1, -2, 1] into its shot/read variance. */
    int stride = width * 2;
    float middle = values[i];
    float l = values[i - 2], r = values[i + 2];
    float u = values[i - stride], d = values[i + stride];
    float middle_var = 4.0f * deep_clean_sample_variance(middle, noise);
    float h = fabsf(l + r - 2.0f * middle) /
        sqrtf(middle_var + deep_clean_sample_variance(l, noise) + deep_clean_sample_variance(r, noise));
    float v = fabsf(u + d - 2.0f * middle) /
        sqrtf(middle_var + deep_clean_sample_variance(u, noise) + deep_clean_sample_variance(d, noise));
    /* Protect strong structure even when both directions are rough. Below
     * 1 sigma use the Astra tie; from 1 to 3 return continuously to AHD. */
    float evidence = fmaxf(fabsf(h - v), 0.5f * fmaxf(h, v));
    float t = fminf(fmaxf((evidence - 1.0f) * 0.5f, 0.0f), 1.0f);
    return t * t * (3.0f - 2.0f * t);
}

static float deep_clean_vote_weight(const float *weights, size_t i, int width, int channel) {
    if (channel == 1) return weights[i];
    /* At R/B sites, protect the structure seen by any of the four local
     * greens. Each was evaluated exclusively on its own deep_clean_phase. */
    return fmaxf(fmaxf(weights[i - 1], weights[i + 1]),
                 fmaxf(weights[i - width], weights[i + width]));
}

API int deep_clean_ahd(const float *sensor, int height, int width, const int *cfa,
                   const float *matrix, float *output, const float *noise) {
    if (height < 2 || width < 2 || !sensor || !cfa || !matrix || !output) return 2;
    size_t count = (size_t)height * width;
    float *values = calloc(count, sizeof(float));
    float *green = calloc(count * 2, sizeof(float));
    float *rgb = calloc(count * 6, sizeof(float));
    int32_t *lab = calloc(count * 6, sizeof(int32_t));
    uint8_t *homogeneity = calloc(count * 2, sizeof(uint8_t));
    float *weights = calloc(count, sizeof(float));
    if (!weights || !values || !green || !rgb || !lab || !homogeneity) {
        free(values); free(green); free(rgb); free(lab); free(homogeneity);
        free(weights);
        return 1;
    }
    for (size_t index = 0; index < count; index++) values[index] = deep_clean_transport(sensor[index]);
    for (int row = 2; row < height - 2; row++) {
        for (int column = 2; column < width - 2; column++) {
            size_t index = (size_t)row * width + column;
            if (deep_clean_phase(cfa, row, column) == 1) {
                green[index] = green[count + index] = values[index];
            } else {
                float center = values[index];
                float left = values[index - 1], right = values[index + 1];
                float up = values[index - width], down = values[index + width];
                float horizontal = (float)(((left + center + right) * 2 - values[index - 2] - values[index + 2]) / 4);
                float vertical = (float)(((up + center + down) * 2 - values[index - 2 * width] - values[index + 2 * width]) / 4);
                green[index] = deep_clean_bounded(horizontal, left, right);
                green[count + index] = deep_clean_bounded(vertical, up, down);
            }
        }
    }
    for (int direction = 0; direction < 2; direction++) {
        float *plane = green + direction * count;
        float *colors = rgb + direction * count * 3;
        int32_t *perceptual = lab + direction * count * 3;
        for (int row = 3; row < height - 3; row++) {
            for (int column = 3; column < width - 3; column++) {
                size_t index = (size_t)row * width + column;
                int channel = deep_clean_phase(cfa, row, column);
                float *pixel = colors + index * 3;
                pixel[channel] = values[index];
                if (channel == 1) {
                    int vertical = deep_clean_phase(cfa, row + 1, column), horizontal = 2 - vertical;
                    pixel[horizontal] = deep_clean_transport(values[index] + (float)((values[index - 1] + values[index + 1] - plane[index - 1] - plane[index + 1]) / 2));
                    pixel[vertical] = deep_clean_transport(values[index] + (float)((values[index - width] + values[index + width] - plane[index - width] - plane[index + width]) / 2));
                } else {
                    float difference = values[index - width - 1] + values[index - width + 1] + values[index + width - 1] + values[index + width + 1]
                                     - plane[index - width - 1] - plane[index - width + 1] - plane[index + width - 1] - plane[index + width + 1];
                    pixel[1] = plane[index];
                    pixel[2 - channel] = deep_clean_transport(plane[index] + (float)((difference + 1) / 4));
                }
                float xyz[3];
                for (int component = 0; component < 3; component++) {
                    float coordinate = 0.5f;
                    for (int color = 0; color < 3; color++) coordinate += matrix[component * 3 + color] * pixel[color];
                    coordinate = truncf(deep_clean_transport(coordinate));
                    xyz[component] = deep_clean_lab_curve(coordinate / 65535.0f);
                }
                perceptual[index * 3] = (int32_t)(64 * (116 * xyz[1] - 16));
                perceptual[index * 3 + 1] = (int32_t)(64 * 500 * (xyz[0] - xyz[1]));
                perceptual[index * 3 + 2] = (int32_t)(64 * 200 * (xyz[1] - xyz[2]));
            }
        }
    }
    for (int row = 2; row < height - 2; row++) {
        int first_green = deep_clean_phase(cfa, row, 2) == 1 ? 2 : 3;
        for (int column = first_green; column < width - 2; column += 2) {
            size_t i = (size_t)row * width + column;
            weights[i] = deep_clean_green_weight(values, i, width, noise + 2 * ((row & 1)*2 + (column & 1)));
        }
    }
    int offsets[4] = {-1, 1, -width, width};
    for (int row = 4; row < height - 4; row++) {
        for (int column = 4; column < width - 4; column++) {
            size_t index = (size_t)row * width + column;
            int64_t luminance[2][4], chroma[2][4];
            for (int direction = 0; direction < 2; direction++) {
                int32_t *center = lab + (direction * count + index) * 3;
                for (int neighbor = 0; neighbor < 4; neighbor++) {
                    int32_t *next = center + offsets[neighbor] * 3;
                    int64_t first = (int64_t)center[1] - next[1], second = (int64_t)center[2] - next[2];
                    luminance[direction][neighbor] = llabs((int64_t)center[0] - next[0]);
                    chroma[direction][neighbor] = first * first + second * second;
                }
            }
            int64_t luminance_limit = fmin(fmax(luminance[0][0], luminance[0][1]), fmax(luminance[1][2], luminance[1][3]));
            int64_t chroma_limit = fmin(fmax(chroma[0][0], chroma[0][1]), fmax(chroma[1][2], chroma[1][3]));
            for (int direction = 0; direction < 2; direction++) {
                for (int neighbor = 0; neighbor < 4; neighbor++) {
                    homogeneity[direction * count + index] += luminance[direction][neighbor] <= luminance_limit && chroma[direction][neighbor] <= chroma_limit;
                }
            }
        }
    }
    for (int row = 0; row < height; row++) {
        for (int column = 0; column < width; column++) {
            size_t index = (size_t)row * width + column;
            if (row < 5 || column < 5 || row >= height - 5 || column >= width - 5) {
                for (int channel = 0; channel < 3; channel++) {
                    float total = 0; int samples = 0;
                    for (int vertical = -1; vertical <= 1; vertical++) {
                        for (int horizontal = -1; horizontal <= 1; horizontal++) {
                            int next_row = row + vertical, next_column = column + horizontal;
                            if (next_row >= 0 && next_row < height && next_column >= 0 && next_column < width && deep_clean_phase(cfa, next_row, next_column) == channel) {
                                total += values[(size_t)next_row * width + next_column]; samples++;
                            }
                        }
                    }
                    output[index * 3 + channel] = (deep_clean_phase(cfa, row, column) == channel ? values[index] : truncf(total / samples));
                }
            } else {
                int totals[2] = {0, 0};
                for (int direction = 0; direction < 2; direction++) {
                    for (int vertical = -1; vertical <= 1; vertical++) {
                        for (int horizontal = -1; horizontal <= 1; horizontal++) totals[direction] += homogeneity[direction * count + index + vertical * width + horizontal];
                    }
                }
                float keep = deep_clean_vote_weight(weights, index, width, deep_clean_phase(cfa, row, column));
                for (int channel = 0; channel < 3; channel++) {
                    float first = rgb[index * 3 + channel], second = rgb[(count + index) * 3 + channel];
                    float value = totals[0] == totals[1] ? (float)((first + second) / 2) : (totals[0] > totals[1] ? first : second);
                    float average = (float)((first + second) / 2);
                    output[index * 3 + channel] = keep == 1.0f ? value : average + keep * (value - average);
                }
            }
        }
    }
    free(values); free(green); free(rgb); free(lab); free(homogeneity);
    free(weights);
    return 0;
}

/* One row of offsets in the exact radius-1 Deep Clean Bayer search. The
 * caller supplies only the output region (with the impulse halo) and one
 * reusable cost plane. The already reflected input includes the search
 * margin, so neither the NLM stencil nor tile boundaries change the guide. */
API void deep_clean_search_row(const float *RESTRICT raw, const float *RESTRICT variance,
                 const float *RESTRICT pilot, const float *RESTRICT guide_var,
                 const float *RESTRICT luma, int width, int height, int stride,
                 int x0, int y0, int rw, int rh, int dy, int search, float sigma,
                 float *RESTRICT scratch, float *RESTRICT totals) {
    const float hc2 = (1.05f * .75f) * (1.05f * .75f), hy2 = hc2 * .25f;
    const int scratch_width = rw + 2;
    for (int dx = -search; dx <= search; ++dx) {
        if (!dx && !dy) continue;
        const int offset = dy * stride + dx;
        const float deadzone = 6.0f * (1.0f - expf(-(float)(dx*dx + dy*dy)/(4.0f*sigma*sigma)));
        for (int r = 0; r < rh + 2; ++r) {
            const int rr = boundary(y0 + r - 1, height, 1, 1) + search;
            for (int c = 0; c < rw + 2; ++c) {
                const int k = rr * stride + boundary(x0 + c - 1, width, 1, 1) + search;
                float phase_cost[4];
                for (int phase = 0; phase < 4; ++phase) {
                    const int a = k * 4 + phase, b = (k + offset) * 4 + phase;
                    const float difference = raw[a] - raw[b];
                    phase_cost[phase] = difference*difference/(.5f*(variance[a]+variance[b]));
                }
                scratch[r*scratch_width+c] = (phase_cost[0]+phase_cost[1]+phase_cost[2]+phase_cost[3])*.25f;
            }
        }
        for (int r = 0; r < rh; ++r) {
            for (int c = 0; c < rw; ++c) {
                const int a = (r+y0+search)*stride+c+x0+search, b = a+offset;
                const float *fine = scratch+r*scratch_width+c;
                float sum = 0.0f, coarse[4];
                for (int j = 0; j < 3; ++j) {
                    const float *p = fine+j*scratch_width;
                    sum += (p[0]+p[1])+p[2];
                }
                for (int p = 0; p < 4; ++p) {
                    const int ka = a*4+p, kb = b*4+p;
                    const float d = pilot[ka]-pilot[kb];
                    coarse[p] = d*d/(.5f*(guide_var[ka]+guide_var[kb]));
                }
                const float gate = fmaxf((coarse[0]+coarse[1]+coarse[2]+coarse[3])*.25f-deadzone,0.0f)/6.25f;
                const float cost = fmaxf(sum*(1.0f/9.0f)-2.0f,0.0f);
                const float wc = expf(-cost/hc2-gate), wy = expf(-cost/hy2-gate);
                float *target = totals+(r*rw+c)*9;
                for (int p = 0; p < 4; ++p) target[p] += wc*raw[b*4+p];
                target[4] += wy*luma[b];
                target[5] += wc;
                target[6] += wy;
                target[7] = fmaxf(target[7],wc);
                target[8] = fmaxf(target[8],wy);
            }
        }
    }
}
