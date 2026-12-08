"""Rule-based sleeve metrics (stand-in for a trained model).

model = "rule-based-v0". These are signal-processing rules, NOT a validated
model. Thresholds are placeholders until real athlete data exists. Nothing
here is an injury or medical prediction. See docs/SLEEVE_API_CONTRACT.md.
"""

from __future__ import annotations

from typing import Any

import numpy as np
from scipy import signal

MODEL_NAME = "rule-based-v1"
ADC_MAX = 4095
SI_NOTICE_PCT = 15.0   # placeholder
SI_WARNING_PCT = 25.0  # placeholder
PREVIEW_FS = 10


def _r(x: float | None, nd: int = 2) -> float | None:
    if x is None or not np.isfinite(x):
        return None
    return round(float(x), nd)


def _bandpass(x: np.ndarray, fs: float, lo: float, hi: float, order: int = 4) -> np.ndarray:
    hi = min(hi, 0.45 * fs)
    if lo >= hi or len(x) < 3 * (order * 2 + 1) * 3:
        return x - np.mean(x)
    sos = signal.butter(order, [lo, hi], btype="band", fs=fs, output="sos")
    return signal.sosfiltfilt(sos, x)


def _notch(x: np.ndarray, fs: float, f0: float = 50.0, q: float = 30.0) -> np.ndarray:
    """Remove mains hum (50 Hz in India) and its 2nd harmonic."""
    y = x
    for f in (f0, 2 * f0):
        if f < 0.45 * fs and len(y) > 30:
            b, a = signal.iirnotch(f, q, fs)
            y = signal.filtfilt(b, a, y)
    return y


def _mdf_mnf(seg: np.ndarray, fs: float) -> tuple[float | None, float | None]:
    if np.std(seg) < 1e-6:
        return None, None
    f, pxx = signal.welch(seg, fs=fs, nperseg=min(256, len(seg)))
    c = np.cumsum(pxx)
    if c[-1] <= 0:
        return None, None
    return float(f[np.searchsorted(c, c[-1] / 2)]), float(np.sum(f * pxx) / np.sum(pxx))


def _lowpass(x: np.ndarray, fs: float, fc: float, order: int = 4) -> np.ndarray:
    fc = min(fc, 0.45 * fs)
    if len(x) < 30:
        return x
    sos = signal.butter(order, fc, btype="low", fs=fs, output="sos")
    return signal.sosfiltfilt(sos, x)


def _moving_rms(x: np.ndarray, win: int) -> np.ndarray:
    win = max(1, win)
    kernel = np.ones(win) / win
    return np.sqrt(np.convolve(x * x, kernel, mode="same"))


def _resample_preview(x: np.ndarray, fs: float, out_fs: int = PREVIEW_FS, max_points: int = 1200) -> list[float]:
    if len(x) == 0:
        return []
    step = max(1, int(round(fs / out_fs)))
    n = len(x) // step
    if n == 0:
        return [round(float(np.mean(x)), 2)]
    y = x[: n * step].reshape(n, step).mean(axis=1)
    if len(y) > max_points:
        y = y[:max_points]
    return [round(float(v), 2) for v in y]


def _segments(mask: np.ndarray) -> list[tuple[int, int]]:
    """Return [start, end) index pairs of True runs."""
    if mask.size == 0:
        return []
    d = np.diff(mask.astype(np.int8), prepend=0, append=0)
    starts = np.where(d == 1)[0]
    ends = np.where(d == -1)[0]
    return list(zip(starts.tolist(), ends.tolist()))


def emg_metrics(emg_raw: list[float] | np.ndarray, fs: float) -> tuple[dict[str, Any], np.ndarray, list[str]]:
    notes: list[str] = []
    x = np.asarray(emg_raw, dtype=float)
    dur = len(x) / fs if fs > 0 else 0.0
    if len(x) < fs * 2:
        return ({"unit": "adc_counts", "confidence": 0.0, "fatigue_trend": "unknown"},
                np.zeros(0), ["EMG shorter than 2 s - no EMG metrics."])

    saturation_pct = float(np.mean((x <= 2) | (x >= ADC_MAX - 2)) * 100)
    filt = _bandpass(_notch(x - np.mean(x), fs), fs, 20.0, 450.0)
    env = _moving_rms(filt, int(0.1 * fs))  # 100 ms RMS envelope

    p10, p95 = np.percentile(env, [10, 95])
    span = p95 - p10
    flat = float(np.std(filt)) < 2.0  # < ~2 ADC counts: essentially no signal

    thr = p10 + 0.3 * span
    min_len = int(0.05 * fs)
    bursts = [(s, e) for s, e in _segments(env > thr) if e - s >= min_len] if span > 0 else []
    active = sum(e - s for s, e in bursts)
    onset_to_peak = [(int(np.argmax(env[s:e])) / fs) * 1000 for s, e in bursts]

    # Median frequency in 1 s windows (Welch) and its trend over the session.
    mdf_vals, mdf_times, mnf_vals = [], [], []
    win = int(fs)
    for i in range(0, len(filt) - win + 1, win):
        md, mn = _mdf_mnf(filt[i:i + win], fs)
        if md is None:
            continue
        mdf_vals.append(md)
        mnf_vals.append(mn)
        mdf_times.append(i / fs)
    mdf = float(np.median(mdf_vals)) if mdf_vals else None
    mnf = float(np.median(mnf_vals)) if mnf_vals else None

    # Time-domain EMG features (Hudgins set + amplitude features).
    absf = np.abs(filt)
    noise = float(np.percentile(absf, 20))  # dead-zone so tiny noise isn't counted
    sgn = np.signbit(filt)
    zc = int(np.sum((sgn[1:] != sgn[:-1]) & (np.abs(filt[1:] - filt[:-1]) > noise)))
    d = np.diff(filt)
    ssc = int(np.sum((d[1:] * d[:-1] < 0) & ((np.abs(d[1:]) > noise) | (np.abs(d[:-1]) > noise))))
    inter_burst = [(bursts[k + 1][0] - bursts[k][1]) / fs * 1000 for k in range(len(bursts) - 1)]

    # Fatigue progression timeline: 5 s segments.
    seg_n = int(5 * fs)
    tl_rms, tl_mdf = [], []
    for i in range(0, len(filt) - seg_n + 1, seg_n):
        seg = filt[i:i + seg_n]
        tl_rms.append(_r(np.sqrt(np.mean(seg ** 2))))
        tl_mdf.append(_r(_mdf_mnf(seg, fs)[0], 1))
    first_last = None
    if len(tl_rms) >= 4:
        k = max(1, len(tl_rms) // 3)
        r0, r1 = np.mean(tl_rms[:k]), np.mean(tl_rms[-k:])
        first_last = _r((r1 - r0) / r0 * 100, 1) if r0 else None
    slope = None
    trend = "unknown"
    if dur >= 30 and len(mdf_vals) >= 10:
        slope = float(np.polyfit(np.array(mdf_times) / 60.0, mdf_vals, 1)[0])  # Hz per minute
        trend = "dropping" if slope < -2 else "rising" if slope > 2 else "stable"
    elif dur < 30:
        notes.append("Session < 30 s: fatigue trend not computed.")

    conf = 1.0
    if flat:
        conf = 0.05
        notes.append("EMG looks flat - check electrodes / Patchy snap and power.")
    if saturation_pct > 1:
        conf -= 0.3
        notes.append(f"EMG clipping {saturation_pct:.1f}% of samples.")
    if dur < 30:
        conf -= 0.2
    conf = max(0.0, min(1.0, conf))

    out = {
        "unit": "adc_counts",
        "rms_mean": _r(np.mean(env)),
        "rms_peak": _r(np.max(env)),
        "active_pct": _r(active / len(env) * 100, 1),
        "burst_count": len(bursts),
        "burst_mean_ms": _r(np.mean([(e - s) / fs * 1000 for s, e in bursts]), 0) if bursts else None,
        "onset_to_peak_ms": _r(np.mean(onset_to_peak), 0) if onset_to_peak else None,
        "median_freq_hz": _r(mdf, 1),
        "mean_freq_hz": _r(mnf, 1),
        "mav": _r(np.mean(absf)),
        "iemg": _r(np.sum(absf) / fs, 1),
        "variance": _r(np.var(filt), 1),
        "zc_per_s": _r(zc / dur, 1),
        "wl_per_s": _r(np.sum(np.abs(d)) / dur, 1),
        "ssc_per_s": _r(ssc / dur, 1),
        "inter_burst_ms": _r(np.mean(inter_burst), 0) if inter_burst else None,
        "activity_change_pct": first_last,
        "timeline": {"seg_s": 5, "rms": tl_rms, "mdf": tl_mdf},
        "mdf_slope_hz_per_min": _r(slope, 2),
        "fatigue_trend": trend,
        "saturation_pct": _r(saturation_pct, 2),
        "confidence": _r(conf),
    }
    return out, env, notes


def acc_metrics(acc: list[list[float]] | np.ndarray, fs: float, activity: str) -> tuple[dict[str, Any], np.ndarray, list[str]]:
    notes: list[str] = []
    a = np.asarray(acc, dtype=float)
    if a.ndim != 2 or a.shape[0] < fs * 2 or a.shape[1] != 3:
        return ({"confidence": 0.0}, np.zeros(0), ["Accelerometer data missing or < 2 s."])
    mag = np.linalg.norm(a, axis=1)
    dur = len(mag) / fs
    mag_f = _lowpass(mag, fs, 20.0)

    if np.std(mag) < 0.02:
        return ({"steps": 0, "cadence_spm": None, "peak_impact_g": _r(np.max(mag)),
                 "mean_impact_g": None, "confidence": 0.1},
                mag, ["Accelerometer looks still or disconnected."])

    # Impact peaks: above 2 g (placeholder), at least 0.25 s apart.
    height = 4.0 if activity == "jumps" else 2.0
    peaks, _ = signal.find_peaks(mag_f, height=height, distance=max(1, int(0.25 * fs)))
    steps = int(len(peaks))
    cadence = steps / dur * 60 if dur > 0 else None
    conf = 0.8 if dur >= 20 else 0.5
    if steps < 4:
        conf = 0.3
        notes.append("Few impacts detected - cadence is unreliable.")
    if activity == "walking":
        conf = min(conf, 0.5)
        notes.append("ADXL375 (49 mg/count) is coarse for walking; step count may miss soft steps.")
    # Movement consistency: variation of stride time and impact between repetitions.
    stride_ms = np.diff(peaks) / fs * 1000 if steps >= 3 else np.array([])
    stride_cv = float(np.std(stride_ms) / np.mean(stride_ms) * 100) if stride_ms.size >= 2 else None
    imp = mag_f[peaks] if steps else np.array([])
    impact_cv = float(np.std(imp) / np.mean(imp) * 100) if imp.size >= 3 else None
    # Placeholder scale (not validated): 100 = identical strides, -5 points per 1 % CV.
    consistency = max(0.0, 100.0 - 5.0 * stride_cv) if stride_cv is not None else None
    early_late = None
    if stride_ms.size >= 9:
        k = stride_ms.size // 3
        cv = lambda v: float(np.std(v) / np.mean(v) * 100)
        early_late = {"early_cv_pct": _r(cv(stride_ms[:k]), 1), "late_cv_pct": _r(cv(stride_ms[-k:]), 1)}
    # Time the leg was moving (1 s windows with acceleration variation > 0.3 g).
    w = int(fs)
    moving = sum(1 for i in range(0, len(mag) - w + 1, w) if np.std(mag[i:i + w]) > 0.3)
    out = {
        "steps": steps,
        "repetitions": steps,
        "cadence_spm": _r(cadence, 1),
        "peak_impact_g": _r(np.max(mag_f[peaks]) if steps else np.max(mag_f)),
        "mean_impact_g": _r(np.mean(mag_f[peaks])) if steps else None,
        "peak_accel_g": _r(np.max(mag)),
        "stride_time_ms": _r(np.mean(stride_ms), 0) if stride_ms.size else None,
        "stride_cv_pct": _r(stride_cv, 1),
        "impact_cv_pct": _r(impact_cv, 1),
        "consistency_score": _r(consistency, 0),
        "consistency_early_late": early_late,
        "movement_freq_hz": _r(steps / dur, 2) if dur else None,
        "active_time_s": moving,
        "confidence": _r(conf),
    }
    return out, mag, notes


def _si(l: float | None, r: float | None) -> float | None:
    if l is None or r is None:
        return None
    m = (abs(l) + abs(r)) / 2
    if m == 0:
        return 0.0
    return abs(l - r) / m * 100


def analyze_session(payload: dict[str, Any]) -> dict[str, Any]:
    activity = str(payload.get("activity") or "other")
    legs_in = payload.get("legs") or {}
    legs_out: dict[str, Any] = {}
    notes: list[str] = []
    confs: list[float] = []

    for leg in ("L", "R"):
        d = legs_in.get(leg)
        if not d:
            continue
        emg_fs = float(d.get("emgFs") or 1000)
        acc_fs = float(d.get("accFs") or 200)
        em, env, n1 = emg_metrics(d.get("emg") or [], emg_fs)
        ac, mag, n2 = acc_metrics(d.get("acc") or [], acc_fs, activity)
        notes += [f"{leg}: {n}" for n in n1 + n2]
        confs += [em.get("confidence") or 0.0, ac.get("confidence") or 0.0]
        legs_out[leg] = {
            "emg": em,
            "acc": ac,
            "preview": {
                "fs": PREVIEW_FS,
                "emg_envelope": _resample_preview(env, emg_fs) if env.size else [],
                "acc_mag": _resample_preview(mag, acc_fs) if mag.size else [],
            },
        }

    symmetry: dict[str, Any] = {}
    alerts: list[dict[str, str]] = []
    if "L" in legs_out and "R" in legs_out:
        pairs = {
            "rms_mean": ("emg", "rms_mean"),
            "burst_count": ("emg", "burst_count"),
            "steps": ("acc", "steps"),
            "peak_impact_g": ("acc", "peak_impact_g"),
            "mean_impact_g": ("acc", "mean_impact_g"),
            "stride_time_ms": ("acc", "stride_time_ms"),
            "median_freq_hz": ("emg", "median_freq_hz"),
        }
        labels = {"rms_mean": "Muscle activity", "steps": "Step count", "peak_impact_g": "Peak impact"}
        for key, (grp, field) in pairs.items():
            lv = legs_out["L"][grp].get(field)
            rv = legs_out["R"][grp].get(field)
            si = _si(lv, rv)
            symmetry[key] = {"L": lv, "R": rv, "si_pct": _r(si, 1)}
            if si is None or key not in labels:
                continue
            if si > SI_WARNING_PCT:
                level = "warning"
            elif si > SI_NOTICE_PCT:
                level = "notice"
            else:
                continue
            side = "Left" if (lv or 0) > (rv or 0) else "Right"
            alerts.append({
                "level": level,
                "code": f"LR_DIFF_{key.upper()}",
                "message": f"{labels[key]}: {side} leg is {si:.0f}% higher than the other. "
                           "Training note only - check electrode placement and repeat before acting on it.",
            })
    else:
        notes.append("Only one leg recorded - no L/R symmetry.")

    dropping = [leg for leg, d in legs_out.items() if d["emg"].get("fatigue_trend") == "dropping"]
    if dropping:
        who = "Both legs" if len(dropping) == 2 else ("Left leg" if dropping[0] == "L" else "Right leg")
        alerts.append({
            "level": "info",
            "code": "EMG_MDF_DROP",
            "message": f"{who}: muscle signal frequency dropped during the session (a common sign of muscle fatigue).",
        })

    for leg, d in legs_out.items():
        el = d["acc"].get("consistency_early_late")
        if el and el["late_cv_pct"] is not None and el["early_cv_pct"] is not None and el["late_cv_pct"] > el["early_cv_pct"] * 1.5 and el["late_cv_pct"] > 5:
            alerts.append({
                "level": "info",
                "code": f"CONSISTENCY_DROP_{leg}",
                "message": f"{'Left' if leg == 'L' else 'Right'} leg: stride timing was less consistent in the final part "
                           f"({el['early_cv_pct']}% -> {el['late_cv_pct']}% variation).",
            })

    combined: dict[str, Any] = {}
    cads = [legs_out[l]["acc"].get("cadence_spm") for l in legs_out]
    cads = [c for c in cads if c is not None]
    if len(cads) == 2:
        combined["cadence_spm"] = _r(sum(cads), 1)

    return {
        "model": MODEL_NAME,
        "simulated": bool(payload.get("simulated", False)),
        "legs": legs_out,
        "combined": combined,
        "symmetry": symmetry,
        "alerts": alerts,
        "quality": {"overall": _r(float(np.mean(confs)) if confs else 0.0), "notes": notes},
    }
