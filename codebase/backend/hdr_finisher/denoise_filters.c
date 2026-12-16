#include <math.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>

#if defined(__aarch64__) && !defined(_MSC_VER)
#include <arm_neon.h>
#define DEEP_CLEAN_NEON 1
#endif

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

/* Clean Grain uses four cell-centred taps in row-major order. Keep each
 * operation in float32 and preserve the NumPy reference's accumulation order.
 * A brightness guide selects the two-component edge-aware reconstruction. */
static void grain_resample(const float *values, float *out, int height, int width,
                           int rows, int columns, int scale, int channels,
                           const float *fine_y, const float *fine_uv,
                           const float *coarse_y, const float *coarse_uv, const float *sigma) {
    for (int y = 0; y < height; ++y) {
        float sy = (y + .5f) / scale - .5f;
        int y0 = (int)floorf(sy);
        float ry = sy - y0;
        for (int x = 0; x < width; ++x) {
            float sx = (x + .5f) / scale - .5f;
            int x0 = (int)floorf(sx);
            float rx = sx - x0;
            int i = y * width + x;
            float sum[3] = {0}, density = 0;
            for (int dy = 0; dy < 2; ++dy) {
                int row = boundary(y0 + dy, rows, 0, 0);
                for (int dx = 0; dx < 2; ++dx) {
                    int j = row * columns + boundary(x0 + dx, columns, 0, 0);
                    float weight = (dy ? ry : 1 - ry) * (dx ? rx : 1 - rx);
                    if (fine_y) {
                        float light = coarse_y[j];
                        float delta = (fine_y[i] - light) / (.005f + .16f * (light < 0 ? 0 : light));
                        float noise = .13f + 2 * sigma[j];
                        float u = (fine_uv[2*i] - coarse_uv[2*j]) / noise;
                        float v = (fine_uv[2*i+1] - coarse_uv[2*j+1]) / noise;
                        weight /= (1 + delta * delta) * (1 + (u*u + v*v));
                        density += weight;
                    }
                    for (int k = 0; k < channels; ++k)
                        sum[k] += values[j*channels+k] * weight;
                }
            }
            if (density < 1e-12f) density = 1e-12f;
            for (int k = 0; k < channels; ++k)
                out[i*channels+k] = fine_y ? sum[k] / density : sum[k];
        }
    }
}

API void clean_grain_sample(const float *values, float *out, int height, int width,
                            int rows, int columns, int scale, int channels) {
    if (channels < 1 || channels > 3) return;
    grain_resample(values, out, height, width, rows, columns, scale, channels,
                   NULL, NULL, NULL, NULL, NULL);
}

API void clean_grain_lift(const float *values, float *out, const float *fine_y,
                          const float *fine_uv, const float *coarse_y,
                          const float *coarse_uv, const float *sigma,
                          int height, int width, int rows, int columns, int scale) {
    grain_resample(values, out, height, width, rows, columns, scale, 2,
                   fine_y, fine_uv, coarse_y, coarse_uv, sigma);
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

#ifdef DEEP_CLEAN_NEON
/* Vector exp for nonpositive NLM weights. Reduce to |r| <= ln(2)/2
 * before the polynomial, then restore the power of two. Below -87
 * weights cannot affect any Bayer term at sensor precision. */
static inline float32x4_t deep_clean_weight(float32x4_t x) {
    const uint32x4_t live = vcgeq_f32(x,vdupq_n_f32(-87.0f));
    x = vmaxq_f32(x,vdupq_n_f32(-87.0f));
    const int32x4_t n = vcvtnq_s32_f32(vmulq_n_f32(x,1.4426950408889634f));
    const float32x4_t nf = vcvtq_f32_s32(n);
    const float32x4_t r = vfmsq_n_f32(vfmsq_n_f32(x,nf,.693359375f),nf,-.00021219444005469f);
    float32x4_t p = vdupq_n_f32(.0013888949f);
    p = vfmaq_f32(vdupq_n_f32(.0083333679f),p,r);
    p = vfmaq_f32(vdupq_n_f32(.0416666418f),p,r);
    p = vfmaq_f32(vdupq_n_f32(.1666666716f),p,r);
    p = vfmaq_f32(vdupq_n_f32(.5f),p,r);
    p = vfmaq_f32(vdupq_n_f32(1.0f),vmulq_f32(r,r),p);
    p = vaddq_f32(r,p);
    const float32x4_t scale = vreinterpretq_f32_s32(vshlq_n_s32(vaddq_s32(n,vdupq_n_s32(127)),23));
    return vbslq_f32(live,vmulq_f32(p,scale),vdupq_n_f32(0.f));
}

/* Four adjacent Bayer cells, not four phases, so each lane keeps the
 * original phase addition and per-pixel offset accumulation order. */
static inline float32x4_t deep_clean_distance4(const float *raw, const float *var, int a, int b) {
    const float32x4x4_t x = vld4q_f32(raw+4*a), y = vld4q_f32(raw+4*b);
    const float32x4x4_t v = vld4q_f32(var+4*a), w = vld4q_f32(var+4*b);
    float32x4_t cost[4];
    for (int p=0; p<4; p++) {
        const float32x4_t d = vsubq_f32(x.val[p],y.val[p]);
        cost[p] = vdivq_f32(vmulq_f32(d,d),vmulq_n_f32(vaddq_f32(v.val[p],w.val[p]),.5f));
    }
    return vmulq_n_f32(vaddq_f32(vaddq_f32(vaddq_f32(cost[0],cost[1]),cost[2]),cost[3]),.25f);
}

static inline void deep_clean_add4(float *target, float32x4_t value) {
    vst1q_f32(target,vaddq_f32(vld1q_f32(target),value));
}
#endif

static inline float deep_clean_distance(const float *raw, const float *var, int a, int b) {
    float cost[4];
    for (int p=0; p<4; p++) {
        const float d = raw[4*a+p]-raw[4*b+p];
        cost[p] = d*d/(.5f*(var[4*a+p]+var[4*b+p]));
    }
    return (cost[0]+cost[1]+cost[2]+cost[3])*.25f;
}

/* One row of offsets in the radius-1 Bayer search. The output region includes
 * the impulse halo and the reflected input includes the search margin. */
API void deep_clean_search_row_planes(const float *RESTRICT raw, const float *RESTRICT variance,
                 const float *RESTRICT pilot, const float *RESTRICT guide_var,
                 const float *RESTRICT luma, int width, int height, int stride,
                 int x0, int y0, int rw, int rh, int dy, int search, float sigma,
                 float *RESTRICT scratch, float *RESTRICT totals) {
    const float hc2 = (1.05f * .75f) * (1.05f * .75f), hy2 = hc2 * .25f;
    const int scratch_width = rw + 2, plane = rw*rh;
    for (int dx = -search; dx <= search; ++dx) {
        if (!dx && !dy) continue;
        const int offset = dy * stride + dx;
        const float deadzone = 6.0f * (1.0f - expf(-(float)(dx*dx + dy*dy)/(4.0f*sigma*sigma)));
        for (int r = 0; r < rh + 2; ++r) {
            const int base = (boundary(y0 + r - 1, height, 1, 1)+search)*stride+search;
            float *out = scratch+r*scratch_width;
            int c = 0;
#ifdef DEEP_CLEAN_NEON
            if (x0 == 0) {
                out[0] = deep_clean_distance(raw,variance,base+1,base+1+offset);
                c = 1;
            }
            for (; c+3 < scratch_width && x0+c+2 < width; c+=4) {
                const int a = base+x0+c-1;
                vst1q_f32(out+c,deep_clean_distance4(raw,variance,a,a+offset));
            }
#endif
            for (; c < scratch_width; ++c) {
                const int a = base+boundary(x0+c-1,width,1,1);
                out[c] = deep_clean_distance(raw,variance,a,a+offset);
            }
        }
        for (int r = 0; r < rh; ++r) {
            const int base = (r+y0+search)*stride+x0+search;
            const float *fine = scratch+r*scratch_width;
            float *out = totals+r*rw;
            int c = 0;
#ifdef DEEP_CLEAN_NEON
            for (; c+3 < rw; c+=4) {
                const int a = base+c, b = a+offset;
                float32x4_t sum = vdupq_n_f32(0.f);
                for (int j = 0; j < 3; j++) {
                    const float *p = fine+c+j*scratch_width;
                    const float32x4_t row = vaddq_f32(vaddq_f32(vld1q_f32(p),vld1q_f32(p+1)),vld1q_f32(p+2));
                    sum = vaddq_f32(sum,row);
                }
                const float32x4_t zero = vdupq_n_f32(0.0f);
                const float32x4_t gate = vdivq_f32(vmaxq_f32(
                    vsubq_f32(deep_clean_distance4(pilot,guide_var,a,b),vdupq_n_f32(deadzone)),zero),vdupq_n_f32(6.25f));
                const float32x4_t cost = vmaxq_f32(vsubq_f32(vmulq_n_f32(sum,1.f/9.f),vdupq_n_f32(2.f)),zero);
                const float32x4_t wc = deep_clean_weight(vsubq_f32(vdivq_f32(cost,vdupq_n_f32(-hc2)),gate));
                const float32x4_t wy = deep_clean_weight(vsubq_f32(vdivq_f32(cost,vdupq_n_f32(-hy2)),gate));
                const float32x4x4_t sample = vld4q_f32(raw+4*b);
                float *target = out+c;
                for (int p = 0; p < 4; p++) deep_clean_add4(target+p*plane,vmulq_f32(wc,sample.val[p]));
                deep_clean_add4(target+4*plane,vmulq_f32(wy,vld1q_f32(luma+b)));
                deep_clean_add4(target+5*plane,wc);
                deep_clean_add4(target+6*plane,wy);
                vst1q_f32(target+7*plane,vmaxq_f32(vld1q_f32(target+7*plane),wc));
                vst1q_f32(target+8*plane,vmaxq_f32(vld1q_f32(target+8*plane),wy));
            }
#endif
            for (; c < rw; ++c) {
                const int a = base+c, b = a+offset;
                float sum = 0.0f;
                for (int j = 0; j < 3; ++j) {
                    const float *p = fine+c+j*scratch_width;
                    sum += (p[0]+p[1])+p[2];
                }
                const float gate = fmaxf(deep_clean_distance(pilot,guide_var,a,b)-deadzone,0.0f)/6.25f;
                const float cost = fmaxf(sum*(1.0f/9.0f)-2.0f,0.0f);
#ifdef DEEP_CLEAN_NEON
                // Tail cells use the same weights even if a different tile
                // alignment puts them in a full vector on a subsequent render.
                const float32x4_t args = { -cost/hc2-gate, -cost/hy2-gate, 0.f, 0.f };
                const float32x4_t weights = deep_clean_weight(args);
                const float wc = vgetq_lane_f32(weights,0), wy = vgetq_lane_f32(weights,1);
#else
                const float wc = expf(-cost/hc2-gate), wy = expf(-cost/hy2-gate);
#endif
                float *target = out+c;
                for (int p = 0; p < 4; ++p) target[p*plane] += wc*raw[b*4+p];
                target[4*plane] += wy*luma[b];
                target[5*plane] += wc;
                target[6*plane] += wy;
                target[7*plane] = fmaxf(target[7*plane],wc);
                target[8*plane] = fmaxf(target[8*plane],wy);
            }
        }
    }
}

static inline int deep_clean_clamp_index(int p, int high) {
    return p < 0 ? 0 : p > high ? high : p;
}

static inline void deep_clean_lens_keys(float v, int high, int *indexes, float *weights) {
    v = v < 0.f ? 0.f : v > high ? (float)high : v;
    const int i = (int)v;
    const float t = v-(float)i, s = 1.f-t;
    for (int k=0; k<4; k++) indexes[k] = deep_clean_clamp_index(i+k-1,high);
    weights[0] = -.75f*t*s*s;
    weights[1] = 1.f+t*t*(1.25f*t-2.25f);
    weights[2] = 1.f+s*s*(1.25f*s-2.25f);
    weights[3] = -.75f*s*t*t;
}

/* The input is the nine scene-linear slider endpoints after lens falloff.
 * Baseline and residual follow the channel's transform, the extra cleanup
 * follows green. Only the baseline has the central four-tap ringing guard. */
API int deep_clean_lens_remap(const float *RESTRICT terms, const float *RESTRICT grid,
                 float *RESTRICT output, int w, int h, int gw, int gh, int top, int count, float gain) {
    const float sx = (float)((double)(gw-1)/(w>1 ? w-1 : 1));
    const float sy = (float)((double)(gh-1)/(h>1 ? h-1 : 1));
    for (int r=0; r<count; r++) {
        const float y = (float)(r+top)*sy;
        const int iy = deep_clean_clamp_index((int)y,gh-1), jy = deep_clean_clamp_index(iy+1,gh-1);
        const float fy = y-(float)iy;
        for (int c=0; c<w; c++) {
            const float x = (float)c*sx;
            const int ix = deep_clean_clamp_index((int)x,gw-1), jx = deep_clean_clamp_index(ix+1,gw-1);
            const float fx = x-(float)ix;
            const float *a = grid+((size_t)iy*gw+ix)*6, *b = grid+((size_t)iy*gw+jx)*6;
            const float *d = grid+((size_t)jy*gw+ix)*6, *e = grid+((size_t)jy*gw+jx)*6;
            float values[9];
            for (int p=0; p<3; p++) {
                int cols[4], rows[4];
                float wx[4], wy[4];
                for (int k=0; k<2; k++) {
                    const int i = 2*p+k;
                    const float v = ((1.f-fx)*a[i]+fx*b[i])*(1.f-fy) + ((1.f-fx)*d[i]+fx*e[i])*fy;
                    if (!isfinite(v)) return 0;
                    deep_clean_lens_keys(v,k ? h-1 : w-1,k ? rows : cols,k ? wy : wx);
                }
                const int channels = p==1 ? 5 : 2;
                float sum[5] = {0.f}, lo = INFINITY, hi = -INFINITY;
                for (int j=0; j<4; j++) {
                    float line[5] = {0.f};
                    for (int i=0; i<4; i++) {
                        const float *tap = terms+((size_t)rows[j]*w+cols[i])*9;
                        line[0] += wx[i]*tap[p];
                        line[1] += wx[i]*tap[p+3];
                        if (p==1) {
                            for (int k=0; k<3; k++) line[k+2] += wx[i]*tap[k+6];
                        }
                        if (j>=1 && j<=2 && i>=1 && i<=2) {
                            lo = lo < tap[p] ? lo : tap[p];
                            hi = hi > tap[p] ? hi : tap[p];
                        }
                    }
                    for (int k=0; k<channels; k++) sum[k] += wy[j]*line[k];
                }
                values[p] = sum[0] < lo ? lo : sum[0] > hi ? hi : sum[0];
                values[p+3] = sum[1];
                if (p==1) for (int k=0; k<3; k++) values[k+6] = sum[k+2];
            }
            for (int p=0; p<3; p++) output[((size_t)r*w+c)*3+p] = (values[p]+values[p+3]+values[p+6])*gain;
        }
    }
    return 1;
}

/* Exact same-sign component and neighbour veto for a Bayer phase.
 * The input candidate mask includes sites below the absolute floor.
 * A sixth connected site proves rejection, even for a long thin line.
 * Never consume the changing eligibility mask as neighbourhood evidence. */
static int small_component(const uint8_t *candidate, const float *residual,
                           size_t start, size_t height, size_t width) {
    size_t sites[5] = {start}, count = 1;
    int positive = residual[start] > 0;
    for (size_t head = 0; head < count; ++head) {
        size_t row = sites[head] / width, col = sites[head] % width;
        if (!row || !col || row + 1 >= height || col + 1 >= width) return 0;
        for (size_t y = row - 1; y <= row + 1; ++y) {
            for (size_t x = col - 1; x <= col + 1; ++x) {
                size_t next = y * width + x;
                if (!candidate[next] || (residual[next] > 0) != positive) continue;
                size_t i = 0;
                while (i < count && sites[i] != next) ++i;
                if (i < count) continue;
                if (count == 5) return 0;
                sites[count++] = next;
            }
        }
    }
    return 1;
}

API void raw_speck_veto(const float *source, const float *residual, const float *sigma,
                        const uint8_t *candidate, uint8_t *eligible, size_t height, size_t width) {
    // Candidates have a four-site empty border. Only the 5x5 support
    // test needs two sites on either side of the centre.
    for (size_t y = 2; y + 2 < height; ++y) {
        for (size_t x = 2; x + 2 < width; ++x) {
            size_t p = y * width + x;
            if (!eligible[p]) continue;
            if (!small_component(candidate, residual, p, height, width)) {
                eligible[p] = 0;
                continue;
            }
            int support = 0;
            for (size_t yy = y - 2; yy <= y + 2 && support < 2; ++yy) {
                for (size_t xx = x - 2; xx <= x + 2; ++xx) {
                    if ((xx != x || yy != y) && fabsf(source[yy * width + xx] - source[p]) <= sigma[p]) ++support;
                }
            }
            if (support >= 2) eligible[p] = 0;
        }
    }
}
