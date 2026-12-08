"""Window features for the sleeve ML model.

Each leg is cut into 2 s windows (1 s hop). Every window becomes one feature
vector. Features are deliberately simple and unit-free where possible so a
small model can learn from a modest number of real sessions.
"""

from __future__ import annotations

from typing import Any

import numpy as np
from scipy import signal

WIN_S = 2.0
HOP_S = 1.0

FEATURE_NAMES = [
    "emg_rms_rel",        # window RMS / session median RMS
    "emg_env_cv",         # envelope variability (std/mean)
    "emg_mdf_hz",
    "emg_active_frac",
    "acc_mag_mean_g",
    "acc_mag_std_g",
    "acc_mag_max_g",
    "acc_peak_rate_hz",   # impacts per second
    "acc_dom_freq_hz",    # dominant movement frequency
    "acc_vert_ratio",     # share of energy on the axis with most gravity
]


def _bp(x: np.ndarray, fs: float) -> np.ndarray:
    hi = min(450.0, 0.45 * fs)
    if len(x) < 60 or hi <= 20:
        return x - np.mean(x)
    sos = signal.butter(4, [20.0, hi], btype="band", fs=fs, output="sos")
    return signal.sosfiltfilt(sos, x)


def leg_window_features(leg: dict[str, Any]) -> list[list[float]]:
    emg_fs = float(leg.get("emgFs") or 1000)
    acc_fs = float(leg.get("accFs") or 200)
    emg = np.asarray(leg.get("emg") or [], dtype=float)
    acc = np.asarray(leg.get("acc") or [], dtype=float)
    if emg.size < emg_fs * WIN_S or acc.ndim != 2 or acc.shape[0] < acc_fs * WIN_S:
        return []

    from app.sleeve.metrics import _notch
    f = _bp(_notch(emg - np.mean(emg), emg_fs), emg_fs)
    env = np.sqrt(np.convolve(f * f, np.ones(int(0.1 * emg_fs)) / int(0.1 * emg_fs), mode="same"))
    med_env = float(np.median(env)) or 1.0
    p10, p95 = np.percentile(env, [10, 95])
    thr = p10 + 0.3 * (p95 - p10)

    mag = np.linalg.norm(acc, axis=1)
    grav_axis = int(np.argmax(np.abs(acc.mean(axis=0))))

    dur = min(emg.size / emg_fs, acc.shape[0] / acc_fs)
    out: list[list[float]] = []
    t = 0.0
    while t + WIN_S <= dur + 1e-9:
        e = slice(int(t * emg_fs), int((t + WIN_S) * emg_fs))
        a = slice(int(t * acc_fs), int((t + WIN_S) * acc_fs))
        fw, envw = f[e], env[e]
        magw, accw = mag[a], acc[a]

        fr, pxx = signal.welch(fw, fs=emg_fs, nperseg=min(256, fw.size))
        c = np.cumsum(pxx)
        mdf = float(fr[np.searchsorted(c, c[-1] / 2)]) if c[-1] > 0 else 0.0

        peaks, _ = signal.find_peaks(magw, height=2.0, distance=max(1, int(0.25 * acc_fs)))
        m0 = magw - magw.mean()
        spec = np.abs(np.fft.rfft(m0))
        freqs = np.fft.rfftfreq(m0.size, 1 / acc_fs)
        band = (freqs >= 0.5) & (freqs <= 8)
        dom = float(freqs[band][np.argmax(spec[band])]) if band.any() and spec[band].max() > 0 else 0.0
        energy = np.var(accw, axis=0)
        vert = float(energy[grav_axis] / energy.sum()) if energy.sum() > 0 else 0.0

        out.append([
            float(np.sqrt(np.mean(fw ** 2)) / med_env),
            float(np.std(envw) / (np.mean(envw) + 1e-9)),
            mdf,
            float(np.mean(envw > thr)),
            float(magw.mean()),
            float(magw.std()),
            float(magw.max()),
            float(len(peaks) / WIN_S),
            dom,
            vert,
        ])
        t += HOP_S
    return out


def session_features(payload: dict[str, Any]) -> list[list[float]]:
    feats: list[list[float]] = []
    for leg in ("L", "R"):
        d = (payload.get("legs") or {}).get(leg)
        if d:
            feats += leg_window_features(d)
    return [[round(v, 5) for v in row] for row in feats]
