/* Offline CPU kernels. Float operations preserve the original tap order. */
#include <math.h>
#include <stddef.h>

#ifdef _WIN32
#define API __declspec(dllexport)
#else
#define API
#endif

static int cap(int k, int limit) {
    return k < 0 ? 0 : k >= limit ? limit - 1 : k;
}
static float ramp(float x, float a, float b) {
    return fminf(fmaxf((x - a) / (b - a), 0.0f), 1.0f);
}

API void speck_strength(int h, int w, const float *c, const float *t,
                        const float *p, const float *y, const float *light,
                        const float *gy, float *strength) {
    static const int dxs[] = {1, 0, 1, -1}, dys[] = {0, 1, 1, 1};
    static const int radii[] = {2, 3, 5};
    for (int row = 0; row < h; ++row) {
        for (int x = 0; x < w; ++x) {
            int i = row * w + x;
            float s = strength[i];
            if (s == 0.0f)
                continue;
            float a = t[2*i], b = t[2*i+1];
            float p0 = fmaxf(p[i], 1e-8f);
            float u = (c[2*i] - a) / p0;
            float v = (c[2*i+1] - b) / p0;
            float continuation = 0.0f, edge = 0.0f;
            for (int r = 0; r < 3; ++r) {
                for (int d = 0; d < 4; ++d) {
                    int dx = radii[r] * dxs[d], dy = radii[r] * dys[d];
                    int first = cap(row+dy, h)*w + cap(x+dx, w);
                    int last = cap(row-dy, h)*w + cap(x-dx, w);
                    float pa = (c[2*first] - a)*u + (c[2*first+1] - b)*v;
                    float pb = (c[2*last] - a)*u + (c[2*last+1] - b)*v;
                    continuation = fmaxf(continuation, r < 2 ? fminf(pa, pb) : fmaxf(pa, pb));
                    if (r == 1)
                        edge = fmaxf(edge, fabsf(y[first] - y[last]));
                }
            }
            s *= 1.0f - ramp(continuation / p0, .38f, .84f);
            s *= 1.0f - ramp(edge / (gy[i] + .03f*light[i]), 2.5f, 6.0f);
            strength[i] = s;
        }
    }
}

/* Top/left index and area fractions are precomputed per axis. */
API void weights(int h, int w, int stride_y, int stride_c, int cw,
                 const float *y, const float *c, const float *guide,
                 const int *rows, const int *cols, const float *ay, const float *ax,
                 float *out) {
    for (int row = 0; row < h; ++row) {
        int top = rows[2*row] * cw, bottom = rows[2*row+1] * cw;
        float wy[2] = {1.0f-ay[row], ay[row]};
        for (int x = 0; x < w; ++x) {
            int ix = 2*x, out_i = 5*(row*w+x);
            int near[4] = {top+cols[ix], top+cols[ix+1], bottom+cols[ix], bottom+cols[ix+1]};
            float wx[2] = {1.0f-ax[x], ax[x]};
            float y0 = y[row*stride_y+x], a = c[row*stride_c+ix], b = c[row*stride_c+ix+1];
            float norm = 0.0f;
            for (int k = 0; k < 4; ++k) {
                const float *q = guide + 4*near[k];
                float yd = (y0-q[0])/q[1], da = a-q[2], db = b-q[3];
                float cd = sqrtf(da*da + db*db)/.26f;
                float weight = (wy[k/2]*wx[k%2])/((1.0f+yd*yd)*(1.0f+cd*cd));
                out[out_i+k] = weight;
                norm += weight;
            }
            out[out_i+4] = fmaxf(norm, 1e-10f);
        }
    }
}

API void lift(int h, int w, int cw, const float *band,
              const int *rows, const int *cols, const float *weights, float *out) {
    for (int row = 0; row < h; ++row) {
        int top = rows[2*row] * cw, bottom = rows[2*row+1] * cw;
        for (int x = 0; x < w; ++x) {
            int ix = 2*x, i = row*w+x;
            int a = 2*(top+cols[ix]), b = 2*(top+cols[ix+1]);
            int c = 2*(bottom+cols[ix]), d = 2*(bottom+cols[ix+1]);
            const float *p = weights + 5*i;
            float x0 = p[0]*band[a] + p[1]*band[b] + p[2]*band[c] + p[3]*band[d];
            float x1 = p[0]*band[a+1] + p[1]*band[b+1] + p[2]*band[c+1] + p[3]*band[d+1];
            out[2*i] = x0/p[4];
            out[2*i+1] = x1/p[4];
        }
    }
}
