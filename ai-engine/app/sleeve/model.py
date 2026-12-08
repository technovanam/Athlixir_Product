"""Small, dependency-free ML model for the sleeve: activity recognition.

Multinomial logistic regression (softmax) on 2 s window features, written in
numpy so the ai-engine needs no new packages. It is trained ONLY on real,
athlete-labelled sessions (the activity the athlete picked before recording).
Accuracy is measured with leave-sessions-out cross-validation, so windows from
one session never appear in both train and test.

The model is stateless JSON: the server stores it in Firestore and sends it
with each predict call (Render instances have no persistent disk).
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import numpy as np

from app.sleeve.features import FEATURE_NAMES

MODEL_KIND = "softmax-activity"
MODEL_VERSION = 1
MIN_SESSIONS_PER_CLASS = 3
MIN_SESSIONS_TOTAL = 20


class TrainingError(ValueError):
    pass


def _fit(X: np.ndarray, y: np.ndarray, k: int, l2: float = 1e-2, iters: int = 600, lr: float = 0.5):
    mu = X.mean(axis=0)
    sd = X.std(axis=0) + 1e-9
    Z = (X - mu) / sd
    n, d = Z.shape
    W = np.zeros((d, k))
    b = np.zeros(k)
    Y = np.eye(k)[y]
    # class weights so a common activity can't drown out a rare one
    cw = n / (k * np.maximum(np.bincount(y, minlength=k), 1))
    sw = cw[y][:, None]
    for _ in range(iters):
        logits = Z @ W + b
        logits -= logits.max(axis=1, keepdims=True)
        P = np.exp(logits)
        P /= P.sum(axis=1, keepdims=True)
        G = (P - Y) * sw / n
        W -= lr * (Z.T @ G + l2 * W)
        b -= lr * G.sum(axis=0)
    return {"mu": mu, "sd": sd, "W": W, "b": b}


def _proba(p: dict[str, Any], X: np.ndarray) -> np.ndarray:
    Z = (X - np.asarray(p["mu"])) / np.asarray(p["sd"])
    logits = Z @ np.asarray(p["W"]) + np.asarray(p["b"])
    logits -= logits.max(axis=1, keepdims=True)
    P = np.exp(logits)
    return P / P.sum(axis=1, keepdims=True)


def train(samples: list[dict[str, Any]], folds: int = 5, seed: int = 0) -> dict[str, Any]:
    """samples: [{sessionId, activity, features: [[...10 floats], ...]}]"""
    samples = [s for s in samples if s.get("features")]
    by_class: dict[str, int] = {}
    for s in samples:
        by_class[s["activity"]] = by_class.get(s["activity"], 0) + 1
    classes = sorted(c for c, n in by_class.items() if n >= MIN_SESSIONS_PER_CLASS)
    samples = [s for s in samples if s["activity"] in classes]
    if len(classes) < 2:
        raise TrainingError(
            f"Need at least 2 activities with {MIN_SESSIONS_PER_CLASS}+ real sessions each. Have: {by_class}"
        )
    if len(samples) < MIN_SESSIONS_TOTAL:
        raise TrainingError(f"Need {MIN_SESSIONS_TOTAL}+ real sessions, have {len(samples)}.")

    cidx = {c: i for i, c in enumerate(classes)}

    def stack(ss):
        X = np.array([row for s in ss for row in s["features"]], dtype=float)
        y = np.array([cidx[s["activity"]] for s in ss for _ in s["features"]], dtype=int)
        return X, y

    # Leave-sessions-out cross-validation (session-level accuracy = majority of windows).
    rng = np.random.default_rng(seed)
    order = rng.permutation(len(samples))
    folds = max(2, min(folds, len(samples)))
    correct = 0
    per_class = {c: [0, 0] for c in classes}
    for f in range(folds):
        test_ids = set(order[f::folds].tolist())
        tr = [s for i, s in enumerate(samples) if i not in test_ids]
        te = [s for i, s in enumerate(samples) if i in test_ids]
        Xtr, ytr = stack(tr)
        p = _fit(Xtr, ytr, len(classes))
        for s in te:
            pred = int(np.argmax(_proba(p, np.array(s["features"], dtype=float)).mean(axis=0)))
            ok = pred == cidx[s["activity"]]
            correct += ok
            per_class[s["activity"]][0] += ok
            per_class[s["activity"]][1] += 1

    X, y = stack(samples)
    p = _fit(X, y, len(classes))
    return {
        "kind": MODEL_KIND,
        "version": MODEL_VERSION,
        "classes": classes,
        "feature_names": FEATURE_NAMES,
        "mu": p["mu"].round(6).tolist(),
        "sd": p["sd"].round(6).tolist(),
        "W": p["W"].round(6).tolist(),
        "b": p["b"].round(6).tolist(),
        "n_sessions": len(samples),
        "n_windows": int(len(y)),
        "sessions_per_class": {c: by_class[c] for c in classes},
        "cv_session_accuracy": round(correct / len(samples), 3),
        "cv_per_class": {c: round(v[0] / v[1], 3) if v[1] else None for c, v in per_class.items()},
        "trained_at": datetime.now(timezone.utc).isoformat(),
    }


def predict(model: dict[str, Any], features: list[list[float]]) -> dict[str, Any] | None:
    if not model or model.get("kind") != MODEL_KIND or not features:
        return None
    if len(model.get("mu", [])) != len(features[0]):
        return None
    P = _proba(model, np.array(features, dtype=float)).mean(axis=0)
    i = int(np.argmax(P))
    return {
        "model": f"{MODEL_KIND}-v{model.get('version')}",
        "predicted_activity": model["classes"][i],
        "probability": round(float(P[i]), 3),
        "probs": {c: round(float(v), 3) for c, v in zip(model["classes"], P)},
        "cv_session_accuracy": model.get("cv_session_accuracy"),
        "trained_on_sessions": model.get("n_sessions"),
    }
