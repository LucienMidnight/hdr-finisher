#include <math.h>
#include <stddef.h>
#include <stdint.h>

#ifdef _WIN32
#define EXPORT __declspec(dllexport)
#define INLINE __forceinline
#else
#define EXPORT __attribute__((visibility("default")))
#define INLINE inline __attribute__((always_inline))
#endif

/* Lensfun 0.3.4 C ABI. Use the entry points from the same wheel that owns
   the profile, without building against a second copy of Lensfun. */
typedef void (*CoordCallback)(void *, float *, int);
typedef void (*AddCallback)(void *, CoordCallback, int, void *, size_t);
typedef int (*ApplyCoordinates)(void *, float, float, int, int, float *);

typedef struct {
    float *values;
    int height;
    int row;
} LensRows;

static void capture_y(void *data, float *coordinates, int count)
{
    LensRows *rows = data;
    if (count > 0 && rows->row < rows->height)
        rows->values[rows->row] = coordinates[1];
    ++rows->row;
}

static void replay_y(void *data, float *coordinates, int count)
{
    LensRows *rows = data;
    if (rows->row < rows->height) {
        float y = rows->values[rows->row];
        for (int i = 0; i < count; ++i)
            coordinates[2 * i + 1] = y;
    }
    ++rows->row;
}

EXPORT int lens_capture_rows(void *modifier, AddCallback add, ApplyCoordinates apply,
                             LensRows *rows, int width, float *probe)
{
    /* Priority -1 precedes scale and distortion. Capture on a separate
       modifier because registration persists for its entire lifetime. */
    rows->row = 0;
    add(modifier, capture_y, -1, rows, 0);
    return apply(modifier, 0, 0, width, rows->height, probe) && rows->row == rows->height;
}

EXPORT void lens_replay_rows(void *modifier, AddCallback add, LensRows *rows)
{
    add(modifier, replay_y, -1, rows, 0);
}

EXPORT int lens_coordinates(void *modifier, ApplyCoordinates apply, LensRows *rows,
                            int top, int count, int width, float *coordinates)
{
    rows->row = top;
    /* Keep the original x origin and row width for Lensfun's accumulation
       and SIMD tail. The callback supplies the whole-frame y for each row. */
    return apply(modifier, 0, 0, width, count, coordinates) && rows->row == top + count;
}

typedef struct {
    size_t cols[4], rows[4];
    double wx[4], wy[4];
} Cubic;

static INLINE void keys_weights(double *w, double t)
{
    double s = 1.0 - t, t2 = t * t, s2 = s * s;
    w[0] = (-0.75 * t) * s2;
    w[1] = 1.0 + t2 * (1.25 * t - 2.25);
    w[2] = 1.0 + s2 * (1.25 * s - 2.25);
    w[3] = (-0.75 * s) * t2;
}

static INLINE int cubic_axis(size_t *indices, double *w, double v,
                             int max, int origin, int length, size_t stride)
{
    if (isnan(v))
        return 0;
    if (v < 0.0)
        v = 0.0;
    else if (v > max)
        v = max;

    /* Clamp the stencil in frame coordinates before applying the tile origin.
       Subtracting from max, not adding to i in the test, avoids overflow. */
    int i = (int)v;
    int im = (i > 0 ? i - 1 : 0) - origin;
    int i0 = i - origin;
    int i1 = (i < max ? i + 1 : max) - origin;
    int ip = (i < max - 1 ? i + 2 : max) - origin;
    if (im < 0 || ip >= length)
        return 0;

    indices[0] = (size_t)im * stride;
    indices[1] = (size_t)i0 * stride;
    indices[2] = (size_t)i1 * stride;
    indices[3] = (size_t)ip * stride;
    keys_weights(w, v - i);
    return 1;
}

static INLINE int prepare_rgb(Cubic *p, const float *xy, int width, int height,
                              int ox, int oy, int max_x, int max_y, size_t row_stride)
{
    return cubic_axis(p->cols, p->wx, xy[0], max_x, ox, width, 3) &&
           cubic_axis(p->rows, p->wy, xy[1], max_y, oy, height, row_stride);
}

static INLINE double weighted_sum(const double *w, double a, double b, double c, double d)
{
    return ((a * w[0] + b * w[1]) + c * w[2]) + d * w[3];
}

static INLINE float min2(float a, float b) { return a < b ? a : b; }
static INLINE float max2(float a, float b) { return a > b ? a : b; }

static INLINE int sample_cubic(const float *source, const Cubic *p, float *output)
{
    const float *r0 = source + p->rows[0], *r1 = source + p->rows[1];
    const float *r2 = source + p->rows[2], *r3 = source + p->rows[3];
    size_t x0 = p->cols[0], x1 = p->cols[1], x2 = p->cols[2], x3 = p->cols[3];
    float a = r1[x1], b = r1[x2], c = r2[x1], d = r2[x2];
    double h0 = weighted_sum(p->wx, r0[x0], r0[x1], r0[x2], r0[x3]);
    double h1 = weighted_sum(p->wx, r1[x0], a, b, r1[x3]);
    double h2 = weighted_sum(p->wx, r2[x0], c, d, r2[x3]);
    double h3 = weighted_sum(p->wx, r3[x0], r3[x1], r3[x2], r3[x3]);
    double v = weighted_sum(p->wy, h0, h1, h2, h3);
    /* A nonfinite tap poisons the sum even at zero weight. Do not hide it
       behind the central extrema. Keep the signed scene range, not [0, 1]. */
    if (!isfinite(v))
        return 0;
    float lo = min2(min2(a, b), min2(c, d));
    float hi = max2(max2(a, b), max2(c, d));
    if (v < lo)
        v = lo;
    else if (v > hi)
        v = hi;
    float result = (float)v;
    if (!isfinite(result))
        return 0;
    *output = result;
    return 1;
}

/* Returns 0 on invalid input or a missing tile halo. Discard partial output. */
EXPORT int lens_remap(const float *source, int source_width, int source_height,
                      int origin_x, int origin_y, int frame_width, int frame_height,
                      const float *coordinates, int layout, size_t pixels, float *output)
{
    if (!source || !coordinates || !output || frame_width < 1 || frame_height < 1 ||
        source_width < 1 || source_height < 1 || origin_x < 0 || origin_y < 0 ||
        source_width > frame_width || source_height > frame_height ||
        origin_x > frame_width - source_width || origin_y > frame_height - source_height ||
        (layout != 2 && layout != 6) ||
        (size_t)source_width > SIZE_MAX / sizeof(float) / 3 / (size_t)source_height ||
        pixels > SIZE_MAX / sizeof(float) / (layout == 2 ? 3 : 6))
        return 0;

    int max_x = frame_width - 1, max_y = frame_height - 1;
    size_t row_stride = (size_t)source_width * 3;
    if (layout == 2) {
        /* No TCA: all three channels share the same coordinates and weights. */
        for (size_t i = 0; i < pixels; ++i, coordinates += 2, output += 3) {
            Cubic p;
            if (!prepare_rgb(&p, coordinates, source_width, source_height,
                             origin_x, origin_y, max_x, max_y, row_stride) ||
                !sample_cubic(source, &p, output) ||
                !sample_cubic(source + 1, &p, output + 1) ||
                !sample_cubic(source + 2, &p, output + 2))
                return 0;
        }
    } else {
        for (size_t i = 0; i < pixels; ++i, coordinates += 6, output += 3) {
            for (int c = 0; c < 3; ++c) {
                Cubic p;
                if (!prepare_rgb(&p, coordinates + 2 * c, source_width, source_height,
                                 origin_x, origin_y, max_x, max_y, row_stride) ||
                    !sample_cubic(source + c, &p, output + c))
                    return 0;
            }
        }
    }
    return 1;
}

/* Library planar bands: same ordered four-term NumPy interpolation, with
   double weights and a single float cast. No full-image working arrays. */
EXPORT void lens_sample_plane(const float *source, int width, int height,
                              const float *xs, const float *ys, size_t count, float *output)
{
    for (size_t i = 0; i < count; ++i) {
        double x = fmin(fmax(xs[i], 0), width - 1);
        double y = fmin(fmax(ys[i], 0), height - 1);
        int x0 = (int)x, y0 = (int)y;
        int x1 = x0 < width - 1 ? x0 + 1 : x0;
        int y1 = y0 < height - 1 ? y0 + 1 : y0;
        double fx = x - x0, fy = y - y0;
        output[i] = (float)(source[(size_t)y0*width+x0]*(1-fx)*(1-fy)
                         + source[(size_t)y0*width+x1]*fx*(1-fy)
                         + source[(size_t)y1*width+x0]*(1-fx)*fy
                         + source[(size_t)y1*width+x1]*fx*fy);
    }
}

/* Library image planes, not the smooth coordinate or vignetting grids. */
EXPORT int lens_sample_plane_bicubic(const float *source, int width, int height,
                                     const float *xs, const float *ys, size_t count, float *output)
{
    if (!source || !xs || !ys || !output || width < 1 || height < 1 ||
        (size_t)width > SIZE_MAX / sizeof(float) / (size_t)height ||
        count > SIZE_MAX / sizeof(float))
        return 0;

    for (size_t i = 0; i < count; ++i) {
        Cubic p;
        if (!cubic_axis(p.cols, p.wx, xs[i], width - 1, 0, width, 1) ||
            !cubic_axis(p.rows, p.wy, ys[i], height - 1, 0, height, (size_t)width) ||
            !sample_cubic(source, &p, output + i))
            return 0;
    }
    return 1;
}
