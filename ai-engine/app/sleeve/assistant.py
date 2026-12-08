"""ATHLIXIR's own sleeve assistant: no external LLM.

Two parts:
1. An intent model (our own): hashed word + character n-gram TF-IDF vectors and
   a nearest-centroid classifier trained on the example questions below. It
   runs in-process in milliseconds and is retrained at startup.
2. Answer builders: each intent turns the athlete's real session data into a
   short answer that quotes the numbers it used. If data is missing it says so.
   Nothing is invented; there is no free-text generation.
"""

from __future__ import annotations

import re
import zlib
from typing import Any, Callable

import numpy as np

MODEL_NAME = "athlixir-intent-v1"
DIM = 1 << 14
MIN_CONFIDENCE = 0.18

# ---------------------------------------------------------------------------
# Training questions (add more phrasings here to improve the model).
# ---------------------------------------------------------------------------
INTENTS: dict[str, list[str]] = {
    "progress": [
        "is my training working", "better than before", "is my performance going down", "getting better or worse",
        "am i improving", "am i getting better", "how is my progress", "show my progress",
        "have i improved", "is my performance improving", "progress over time", "how am i doing overall",
        "am i getting worse", "compare this week with last week", "weekly progress", "monthly trend",
        "how did i do this month", "my improvement", "trend of my sessions", "any improvement",
    ],
    "lr_difference": [
        "both legs same", "legs working equally", "one side stronger than the other", "left side right side",
        "is there any difference between my legs", "left vs right", "left and right difference",
        "is one leg stronger", "leg imbalance", "am i balanced", "symmetry between legs",
        "which leg works more", "my left leg vs right leg", "asymmetry", "is my right leg weaker",
        "difference between both legs", "imbalance left right", "are my legs equal",
    ],
    "fatigue": [
        "was i exhausted", "worn out", "did my legs get heavy", "tired at the end",
        "am i getting fatigued", "am i tired", "fatigue during session", "when did i get tired",
        "did my muscles get tired", "muscle fatigue", "fatigue level", "was today more tiring",
        "at which stage did fatigue increase", "am i recovering", "recovery", "how tired was my calf",
        "fatigue trend", "is my muscle getting tired",
    ],
    "consistency": [
        "were my steps even in time", "same timing every step",
        "were my steps regular", "uneven steps", "steady stride", "even strides", "rhythm consistent",
        "was my movement consistent", "is my movement consistent", "consistency score",
        "were my strides consistent", "did my movement change during the session", "stride consistency",
        "how consistent was i", "my rhythm", "was my running smooth", "repeatability of my steps",
        "did my technique drop at the end", "movement consistency today",
    ],
    "last_session": [
        "how was my last session", "how was today", "summary of my last session", "today's training",
        "how did i do today", "last session report", "tell me about my latest session",
        "how was my training", "what happened in my last run", "how was my session",
    ],
    "vs_usual": [
        "compare my last session with my usual", "is today normal for me", "compared to my baseline",
        "how does today compare to usual", "was today different", "compare with previous sessions",
        "was this session unusual", "anything unusual today", "compare with my average",
        "what changed after my last session",
    ],
    "cadence": [
        "what is my cadence", "steps per minute", "how many steps", "my step rate", "stride rate",
        "how fast were my steps", "cadence trend", "how many repetitions did i complete",
        "repetition count", "how many reps",
    ],
    "impact": [
        "how hard do my feet hit the ground", "ground impact", "hitting the ground hard", "foot strike force",
        "how hard do i land", "impact force", "landing impact", "peak impact", "g force on landing",
        "how much impact on my legs", "impact trend", "am i landing too hard", "acceleration peak",
    ],
    "muscle": [
        "how are my muscles performing", "muscle activity", "how is my calf muscle", "muscle activation",
        "which muscle showed the highest activation", "how strong was my muscle signal", "emg activity",
        "how active was my muscle", "muscle performance", "how is my shin muscle",
    ],
    "best": [
        "show my best session", "what was my best session", "best performance", "my top session",
        "most consistent session", "when did i perform best", "highest cadence session",
    ],
    "focus": [
        "advice for next training", "suggestions", "how can i improve",
        "what should i focus on", "what should i discuss with my coach", "what to improve",
        "which area needs improvement", "what should i work on", "any recommendations",
        "what should i do tomorrow", "give me advice", "tips for me", "which muscle should i discuss with my coach",
    ],
    "count": [
        "how many sessions do i have", "how many times did i train", "number of sessions",
        "sessions this week", "how often do i train", "how many recordings",
    ],
    "quality": [
        "is the signal noisy", "bad readings", "sensor problem",
        "is my data good", "signal quality", "is the sensor working", "are my electrodes ok",
        "why is my data bad", "data quality", "is the sleeve working properly", "check my sensor",
    ],
    "cannot_measure": [
        "what is my ankle range of motion", "range of motion", "joint angle", "ankle angle",
        "muscle coordination", "coordination score", "co-contraction", "angular velocity", "rotation of my leg",
        "roll pitch yaw", "which muscle activates first", "shank orientation",
    ],
    "medical": [
        "am i injured", "will i get injured", "injury risk", "do i have an injury", "is my leg injured",
        "should i see a doctor", "diagnose my pain", "my knee hurts", "is this a tear", "medical advice",
    ],
    "help": [
        "hi", "hello", "help", "what can you do", "what can i ask", "how does this work", "hey",
        "who are you", "what questions can you answer",
    ],
}

_TOKEN = re.compile(r"[a-z0-9']+")


def _h(s: str) -> int:
    return zlib.crc32(s.encode()) % DIM


def _grams(text: str) -> list[int]:
    t = " ".join(_TOKEN.findall(text.lower()))
    words = t.split()
    feats = [_h("w:" + w) for w in words]
    feats += [_h("b:" + a + "_" + b) for a, b in zip(words, words[1:])]
    padded = f" {t} "
    for n in (3, 4, 5):
        feats += [_h(f"c{n}:" + padded[i:i + n]) for i in range(len(padded) - n + 1)]
    return feats


class IntentModel:
    def __init__(self, data: dict[str, list[str]] = INTENTS):
        self.labels = list(data)
        docs = [(lab, q) for lab in self.labels for q in data[lab]]
        df = np.zeros(DIM)
        rows = []
        for _, q in docs:
            idx = np.array(_grams(q))
            rows.append(idx)
            df[np.unique(idx)] += 1
        self.idf = np.log((1 + len(docs)) / (1 + df)) + 1.0
        X = np.stack([self._vec_from_idx(r) for r in rows])
        y = np.array([self.labels.index(lab) for lab, _ in docs])
        C = np.stack([X[y == k].mean(axis=0) for k in range(len(self.labels))])
        self.centroids = C / (np.linalg.norm(C, axis=1, keepdims=True) + 1e-12)
        self.n_examples = len(docs)

    def _vec_from_idx(self, idx: np.ndarray) -> np.ndarray:
        v = np.zeros(DIM)
        if idx.size:
            u, c = np.unique(idx, return_counts=True)
            v[u] = (1 + np.log(c)) * self.idf[u]
        n = np.linalg.norm(v)
        return v / n if n else v

    def predict(self, text: str) -> tuple[str, float]:
        v = self._vec_from_idx(np.array(_grams(text)))
        sims = self.centroids @ v
        k = int(np.argmax(sims))
        return self.labels[k], float(sims[k])


_MODEL: IntentModel | None = None


def model() -> IntentModel:
    global _MODEL
    if _MODEL is None:
        _MODEL = IntentModel()
    return _MODEL


# ---------------------------------------------------------------------------
# Answer builders. `pts` = real sessions oldest->newest (dicts from the server
# trends endpoint). `latest` = slim detail of the newest real session or None.
# ---------------------------------------------------------------------------
def _nums(pts, k):
    return [p[k] for p in pts if isinstance(p.get(k), (int, float))]


def _f(x, nd=1):
    if not isinstance(x, (int, float)):
        return "—"
    t = f"{x:.{nd}f}"
    return t.rstrip("0").rstrip(".") if "." in t else t


def _halves(pts, k):
    v = _nums(pts, k)
    if len(v) < 4:
        return None
    h = len(v) // 2
    a, b = float(np.mean(v[:h])), float(np.mean(v[h:]))
    ch = (b - a) / abs(a) * 100 if a else 0.0
    return a, b, ch


def _dir(ch, good_up=True):
    if abs(ch) < 5:
        return "stayed about the same"
    up = ch > 0
    word = f"went {'up' if up else 'down'} {abs(ch):.0f}%"
    return word + (" (better)" if up == good_up else " (worth watching)")


def _date(p):
    return str(p.get("date", ""))[:10]


NO_DATA = ("I don't have any real sleeve sessions for you yet (demo sessions are not used). "
           "Record a session with the sleeve, then ask again.")


def a_progress(pts, latest):
    if len(pts) < 4:
        return f"You have {len(pts)} real session(s). I need at least 4 to judge progress. Keep recording."
    out = [f"Comparing your earlier and recent sessions ({len(pts)} in total):"]
    for label, k, unit, up in (("Cadence", "cadence", " spm", True), ("Movement consistency", "consistency", "", True),
                               ("Left/right muscle difference", "lrMuscleDiff", "%", False),
                               ("Muscle activity", "muscleActivity", " a.u.", True)):
        r = _halves(pts, k)
        if r:
            end = "" if unit.endswith(".") else "."
            out.append(f"• {label} {_dir(r[2], up)}: {_f(r[0])}{unit} → {_f(r[1])}{unit}{end}")
    out.append("Compare sessions with the same activity and electrode placement for a fair picture.")
    return "\n".join(out)


def a_lr(pts, latest):
    v = _nums(pts, "lrMuscleDiff")
    if not v:
        return "I have no left/right data yet. Connect both sleeves (L and R) when you record."
    last = v[-1]
    msg = f"In your latest session the left/right muscle difference was {_f(last)}%"
    msg += f" (average {_f(np.mean(v))}% over {len(v)} sessions)." if len(v) > 1 else "."
    imp = _nums(pts, "lrImpactDiff")
    if imp:
        msg += f" Impact difference was {_f(imp[-1])}%."
    if last > 15:
        msg += " That is above 15%. First check both electrodes sit on the same spot of each leg; if it repeats, discuss it with your coach."
    else:
        msg += " That is within 15%, which the app treats as balanced."
    return msg


def a_fatigue(pts, latest):
    s = _nums(pts, "mdfSlope")
    if not s:
        return "Fatigue signs need sessions of 30 seconds or longer. Record a longer session and ask again."
    last = s[-1]
    trend = "dropping" if last < -2 else "rising" if last > 2 else "stable"
    msg = (f"In your latest session the muscle signal frequency trend was {_f(last, 2)} Hz/min ({trend}). "
           "A falling frequency is a common fatigue-related sign.")
    dropping = sum(1 for x in s if x < -2)
    msg += f" It fell in {dropping} of your {len(s)} sessions with enough length."
    rpe = _nums(pts, "rpe")
    if rpe:
        msg += f" Your latest RPE was {_f(rpe[-1], 0)}/10."
    return msg + " This is a sign, not a direct measure of tiredness."


def a_consistency(pts, latest):
    v = _nums(pts, "consistency")
    if not v:
        return "No consistency data yet. It needs at least a few steps per leg."
    msg = f"Your latest movement consistency score was {_f(v[-1], 0)}/100"
    msg += f" (your average is {_f(np.mean(v), 0)} over {len(v)} sessions)." if len(v) > 1 else "."
    if latest:
        for leg, d in (latest.get("legs") or {}).items():
            el = (d.get("acc") or {}).get("consistency_early_late")
            if el:
                msg += (f" {'Left' if leg == 'L' else 'Right'} leg stride variation: {el['early_cv_pct']}% at the start → "
                        f"{el['late_cv_pct']}% at the end.")
    return msg


def a_last(pts, latest):
    p = pts[-1]
    parts = [f"Your latest session was {p.get('activity')} on {_date(p)}, {_f(p.get('durationSec'), 0)} s."]
    if p.get("cadence") is not None:
        parts.append(f"Cadence {_f(p['cadence'])} spm.")
    if p.get("consistency") is not None:
        parts.append(f"Consistency {_f(p['consistency'], 0)}/100.")
    if p.get("lrMuscleDiff") is not None:
        parts.append(f"Left/right muscle difference {_f(p['lrMuscleDiff'])}%.")
    if p.get("peakImpact") is not None:
        parts.append(f"Peak impact {_f(p['peakImpact'])} g.")
    if p.get("quality") is not None:
        parts.append(f"Signal quality {round(p['quality'] * 100)}%.")
    if p.get("anomaly"):
        parts.append("It was flagged as unusual compared with your normal sessions.")
    return " ".join(parts)


def a_vs_usual(pts, latest):
    b = (latest or {}).get("baseline") or {}
    items = b.get("items") or []
    if not items:
        return (f"I need at least {b.get('minNeeded', 3)} earlier real sessions of the same activity to know your usual "
                f"(you have {b.get('sessionsCompared', 0)}).")
    lines = [f"Compared with your last {b.get('sessionsCompared')} sessions:"]
    for i in items:
        lines.append(f"• {i['label']}: {i['value']} vs usual {i['usual']} ({i['direction']}).")
    an = ((latest or {}).get("insights") or {}).get("anomaly") or {}
    if an.get("flagged"):
        lines.append(f"Unusual session: {an.get('reason')}")
    return "\n".join(lines)


def a_cadence(pts, latest):
    v = _nums(pts, "cadence")
    if not v:
        return "No cadence yet. Cadence needs clear foot impacts (running, jumps)."
    msg = f"Your latest cadence was {_f(v[-1])} steps per minute"
    msg += f"; your range is {_f(min(v))}–{_f(max(v))} over {len(v)} sessions." if len(v) > 1 else "."
    if latest:
        steps = [(d.get("acc") or {}).get("steps") for d in (latest.get("legs") or {}).values()]
        steps = [s for s in steps if isinstance(s, (int, float))]
        if steps:
            msg += f" Steps counted in the latest session: {int(sum(steps))} ({' + '.join(str(int(s)) for s in steps)} per leg)."
    return msg


def a_impact(pts, latest):
    v = _nums(pts, "peakImpact")
    if not v:
        return "No impact data yet."
    msg = f"Your latest peak impact was {_f(v[-1])} g"
    msg += f" (average {_f(np.mean(v))} g over {len(v)} sessions)." if len(v) > 1 else "."
    return msg + " Higher is not better or worse by itself; compare it with your coach on the same surface and shoes."


def a_muscle(pts, latest):
    v = _nums(pts, "muscleActivity")
    if not v:
        return "No muscle data yet."
    msg = f"Your latest average muscle activity was {_f(v[-1])} (raw sensor units)"
    msg += f"; your average is {_f(np.mean(v))} over {len(v)} sessions." if len(v) > 1 else "."
    if latest:
        for leg, d in (latest.get("legs") or {}).items():
            e = d.get("emg") or {}
            msg += (f" {'Left' if leg == 'L' else 'Right'}: active {_f(e.get('active_pct'))}% of the time, "
                    f"{e.get('burst_count', '—')} bursts.")
    return msg + " One sensor per leg, so I can't compare different muscles."


def a_best(pts, latest):
    c = [p for p in pts if isinstance(p.get("consistency"), (int, float))]
    if not c:
        return "No sessions with a consistency score yet."
    b = max(c, key=lambda p: p["consistency"])
    return (f"Your most consistent session was {b.get('activity')} on {_date(b)} "
            f"with consistency {_f(b['consistency'], 0)}/100 and cadence {_f(b.get('cadence'))} spm.")


def a_focus(pts, latest):
    recs = (((latest or {}).get("insights") or {}).get("recommendations")) or []
    if not recs:
        return ("Nothing stood out in your latest session. Keep recording with the same electrode placement "
                "so trends become clearer, and review your progress with your coach.")
    lines = ["From your latest session, things to discuss with your coach:"]
    for r in recs[:3]:
        lines.append(f"• {r['title']}: {r['evidence']} {r['action']}")
    return "\n".join(lines)


def a_count(pts, latest):
    from datetime import datetime, timedelta, timezone
    week = (datetime.now(timezone.utc) - timedelta(days=7)).isoformat()
    n_week = sum(1 for p in pts if str(p.get("date", "")) >= week)
    acts: dict[str, int] = {}
    for p in pts:
        acts[p.get("activity", "other")] = acts.get(p.get("activity", "other"), 0) + 1
    by = ", ".join(f"{k} {v}" for k, v in acts.items())
    return f"You have {len(pts)} real sessions ({by}). {n_week} in the last 7 days."


def a_quality(pts, latest):
    v = _nums(pts, "quality")
    if not v:
        return "No sessions yet to check the signal."
    q = round(v[-1] * 100)
    msg = f"Signal quality in your latest session was {q}%."
    if q < 50:
        msg += " That is low: re-seat the electrodes and the Patchy snap, and check the 3V3/GND wires."
    else:
        msg += " That is fine."
    return msg


def a_cannot(pts, latest):
    return ("The sleeve can't measure that. It has one muscle sensor per leg and an accelerometer without a gyroscope, "
            "so muscle coordination, activation order, joint angles, rotation and range of motion are not available. "
            "I can tell you about muscle activity, fatigue signs, cadence, impact, consistency and left/right balance.")


def a_medical(pts, latest):
    return ("I can't diagnose injuries or predict injury risk. The sleeve gives training data only. "
            "If you have pain, please talk to a doctor or physiotherapist. I can show your left/right balance, "
            "impact and fatigue signs to discuss with your coach.")


def a_help(pts, latest):
    return ("I answer from your own sleeve sessions. Try: “Am I improving?”, “Is there a difference between my legs?”, "
            "“Am I getting fatigued?”, “Was my movement consistent?”, “How was my last session?”, "
            "“Show my best session” or “What should I discuss with my coach?”.")


BUILDERS: dict[str, Callable[[list, Any], str]] = {
    "progress": a_progress, "lr_difference": a_lr, "fatigue": a_fatigue, "consistency": a_consistency,
    "last_session": a_last, "vs_usual": a_vs_usual, "cadence": a_cadence, "impact": a_impact,
    "muscle": a_muscle, "best": a_best, "focus": a_focus, "count": a_count, "quality": a_quality,
    "cannot_measure": a_cannot, "medical": a_medical, "help": a_help,
}
NEEDS_DATA = set(BUILDERS) - {"cannot_measure", "medical", "help"}


def answer(question: str, points: list[dict], latest: dict | None, who: str = "") -> dict[str, Any]:
    m = model()
    intent, conf = m.predict(question)
    if conf < MIN_CONFIDENCE:
        intent = "help"
    real = [p for p in points if not p.get("simulated")]
    if intent in NEEDS_DATA and not real:
        text = NO_DATA
    else:
        text = BUILDERS[intent](real, latest)
    if who and intent in NEEDS_DATA and real:
        text = f"{who}: " + text
    return {
        "answer": text,
        "intent": intent,
        "confidence": round(conf, 3),
        "model": MODEL_NAME,
        "trainedExamples": m.n_examples,
        "sessionsUsed": len(real),
    }
