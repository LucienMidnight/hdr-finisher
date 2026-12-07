"""Fast, deterministic CPU result checks on synthetic Bayer and RGB fields."""

import numpy as np

import bayer
import chroma
import metrics


def main():
    rng = np.random.default_rng(1941)
    y, x = np.indices((40, 48))
    phase = np.array([-6, 3, 3, 18], dtype=np.float32)
    counts = phase + np.zeros((40,48,4), np.float32)
    np.testing.assert_array_equal(bayer.pack(bayer.unpack(counts)), counts)
    noisy = (counts + rng.normal(size=counts.shape)*3).astype(np.float32)
    noisy[19:22, 20:23] += np.array([20,-16,-16,20])
    noise = np.array([[0,9]]*4, dtype=np.float32)
    center = np.s_[8:-8,8:-8]
    for method in (bayer.nlm, bayer.nlbayes):
        result = method(noisy, noise, search=8)
        assert result.dtype == np.float32 and np.isfinite(result).all()
        assert metrics.rms((result-counts)[center]) < .85*metrics.rms((noisy-counts)[center])
        assert np.max(np.abs(result[center].mean(axis=(0,1))-phase)) < 1.2
        np.testing.assert_allclose(method(counts, noise, search=8), counts, atol=4e-5, rtol=0)

    tilted = counts.copy()
    tilted[..., 1] += y + x*.25 + 3
    tilted[..., 2] += y + x*.25 - 3
    reconciled = bayer.reconcile_greens(tilted, noise, [1,2])
    np.testing.assert_allclose(reconciled[...,1]+reconciled[...,2], tilted[...,1]+tilted[...,2], atol=1e-5)
    np.testing.assert_array_equal(reconciled[..., [0,3]], tilted[..., [0,3]])
    np.testing.assert_allclose((reconciled[...,1]-reconciled[...,2])[center], -.375, atol=3e-6)

    y, x = np.indices((512, 512))
    luma = np.array([.27,.67,.06], dtype=np.float32)
    opponent = np.array([[1,0,-1],[-.5,1,-.5]], dtype=np.float32)
    opponent /= np.linalg.norm(opponent, axis=1, keepdims=True)
    tint = np.array([.012,.010,.009], np.float32)
    signal = np.sin(x*(2*np.pi/110)).astype(np.float32)
    image = tint + signal[...,None]*np.array([.003,-.001,-.003], np.float32)
    wide, _, _ = chroma.wide_chroma(image, luma, opponent)
    np.testing.assert_allclose(wide @ luma, image @ luma, atol=4e-9, rtol=0)
    assert (wide @ opponent.T)[128:-128,128:-128].std(axis=(0,1)).max() < .0004
    constant = np.broadcast_to(tint, image.shape).copy()
    np.testing.assert_allclose(chroma.wide_chroma(constant, luma, opponent)[0], constant, atol=2e-8, rtol=0)

    grid = ((-1.)**x).astype(np.float32)
    tiles = [(slice(64,96),slice(64,96)), (slice(96,128),slice(96,128))]
    assert metrics.nyquist(grid, tiles) > .9
    assert metrics.nyquist(rng.normal(size=x.shape).astype(np.float32), tiles) < .2
    hits = np.zeros((16,16), bool)
    hits[1:3,1:3] = True
    hits[9,9] = hits[15,15] = True
    assert metrics.components(hits, 256) == {"per_100k": 100000/256, "area_pct": 400/256}
    print("Step 8 synthetic Bayer, zero-Y chroma, clump and periodicity checks passed")


if __name__ == "__main__":
    main()
