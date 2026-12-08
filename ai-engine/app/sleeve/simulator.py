"""Synthetic sleeve data - for development and tests ONLY.

Output is always flagged simulated=True. Never quote metrics from simulated
data as accuracy or as athlete results.
"""

from __future__ import annotations

from typing import Any

import numpy as np


def simulate_leg(duration_s: float = 60.0, cadence_spm_leg: float = 85.0, emg_gain: float = 1.0,
                 impact_g: float = 8.0, fatigue: bool = False, seed: int = 0,
                 emg_fs: int = 1000, acc_fs: int = 200) -> dict[str, Any]:
    rng = np.random.default_rng(seed)
    n_e = int(duration_s * emg_fs)
    n_a = int(duration_s * acc_fs)
    t_e = np.arange(n_e) / emg_fs
    period = 60.0 / cadence_spm_leg

    # EMG: band-limited noise bursts once per stride, around a 1.65 V (2048) mid-rail.
    phase = (t_e % period) / period
    burst = np.exp(-((phase - 0.3) ** 2) / (2 * 0.06 ** 2))
    carrier = rng.normal(0, 1, n_e)
    # Shift spectral content lower over time when "fatigued" (simple moving-average smoothing).
    if fatigue:
        k = np.clip((t_e / duration_s * 6).astype(int), 0, 5)
        out = np.empty_like(carrier)
        for kk in range(6):
            m = k == kk
            w = 1 + kk
            sm = np.convolve(carrier, np.ones(w) / w, mode="same") * np.sqrt(w)
            out[m] = sm[m]
        carrier = out
    emg = 2048 + emg_gain * (8 + 300 * burst) * carrier
    emg = np.clip(np.round(emg), 0, 4095)

    # Accelerometer: 1 g gravity on z + an impact spike per stride + noise.
    t_a = np.arange(n_a) / acc_fs
    ph_a = (t_a % period) / period
    spike = impact_g * np.exp(-((ph_a - 0.05) ** 2) / (2 * 0.012 ** 2))
    x = 0.3 * np.sin(2 * np.pi * t_a / period) + rng.normal(0, 0.05, n_a)
    y = rng.normal(0, 0.05, n_a)
    z = 1.0 + spike + rng.normal(0, 0.05, n_a)
    acc = np.round(np.stack([x, y, z], axis=1) / 0.049) * 0.049  # ADXL375 resolution

    return {
        "deviceName": "SIMULATED",
        "emgFs": emg_fs,
        "emg": emg.astype(int).tolist(),
        "accFs": acc_fs,
        "acc": np.round(acc, 3).tolist(),
        "startOffsetMs": 0,
    }


def simulate_session(duration_s: float = 60.0, activity: str = "running",
                     asymmetry: float = 0.0, fatigue: bool = False, seed: int = 0) -> dict[str, Any]:
    """asymmetry: 0.2 means the right leg's EMG and impact are 20% lower."""
    return {
        "activity": activity,
        "muscle": "gastrocnemius_medial",
        "startedAt": "2026-01-01T00:00:00.000Z",
        "durationSec": duration_s,
        "simulated": True,
        "firmwareVersion": 100,
        "legs": {
            "L": simulate_leg(duration_s, fatigue=fatigue, seed=seed),
            "R": simulate_leg(duration_s, emg_gain=1 - asymmetry, impact_g=8.0 * (1 - asymmetry),
                              fatigue=fatigue, seed=seed + 1),
        },
    }
