"""Tests for the rule-based sleeve metrics (simulated data only).

Run: python scripts/test_sleeve_metrics.py
These check that the rules behave sensibly on synthetic signals. They say
nothing about accuracy on real athletes.
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.sleeve.metrics import analyze_session, emg_metrics  # noqa: E402
from app.sleeve.simulator import simulate_session  # noqa: E402


class TestSleeveMetrics(unittest.TestCase):
    def test_symmetric_session_has_no_lr_alerts(self):
        res = analyze_session(simulate_session(duration_s=40, asymmetry=0.0, seed=1))
        self.assertEqual(res["model"], "rule-based-v1")
        self.assertTrue(res["simulated"])
        self.assertFalse([a for a in res["alerts"] if a["code"].startswith("LR_DIFF")])
        self.assertLess(res["symmetry"]["rms_mean"]["si_pct"], 15)

    def test_cadence_and_steps_detected(self):
        res = analyze_session(simulate_session(duration_s=60, seed=2))
        left = res["legs"]["L"]["acc"]
        # simulator uses 85 steps/min per leg
        self.assertAlmostEqual(left["cadence_spm"], 85, delta=4)
        self.assertAlmostEqual(res["combined"]["cadence_spm"], 170, delta=8)
        self.assertGreater(left["peak_impact_g"], 5)

    def test_asymmetry_raises_alert(self):
        res = analyze_session(simulate_session(duration_s=40, asymmetry=0.35, seed=3))
        codes = {a["code"] for a in res["alerts"]}
        self.assertIn("LR_DIFF_RMS_MEAN", codes)
        self.assertGreater(res["symmetry"]["rms_mean"]["L"], res["symmetry"]["rms_mean"]["R"])

    def test_emg_bursts_match_strides(self):
        res = analyze_session(simulate_session(duration_s=30, seed=4))
        bursts = res["legs"]["L"]["emg"]["burst_count"]
        self.assertAlmostEqual(bursts, 85 / 2, delta=8)  # 30 s at 85/min

    def test_fatigue_trend_dropping(self):
        res = analyze_session(simulate_session(duration_s=60, fatigue=True, seed=5))
        self.assertEqual(res["legs"]["L"]["emg"]["fatigue_trend"], "dropping")
        self.assertLess(res["legs"]["L"]["emg"]["mdf_slope_hz_per_min"], 0)

    def test_short_session_no_fatigue(self):
        res = analyze_session(simulate_session(duration_s=10, seed=6))
        self.assertEqual(res["legs"]["L"]["emg"]["fatigue_trend"], "unknown")
        self.assertIsNone(res["legs"]["L"]["emg"]["mdf_slope_hz_per_min"])

    def test_flat_emg_low_confidence(self):
        out, _, notes = emg_metrics([2048] * 5000, 1000)
        self.assertLess(out["confidence"], 0.2)
        self.assertTrue(any("flat" in n for n in notes))

    def test_single_leg(self):
        sess = simulate_session(duration_s=20, seed=7)
        sess["legs"].pop("R")
        res = analyze_session(sess)
        self.assertEqual(res["symmetry"], {})
        self.assertIn("L", res["legs"])

    def test_extra_emg_features_and_timeline(self):
        res = analyze_session(simulate_session(duration_s=30, seed=9))
        e = res["legs"]["L"]["emg"]
        for k in ("mav", "iemg", "mean_freq_hz", "zc_per_s", "wl_per_s", "ssc_per_s", "variance", "inter_burst_ms"):
            self.assertIsNotNone(e[k], k)
        self.assertEqual(len(e["timeline"]["rms"]), 6)  # 30 s / 5 s
        self.assertGreater(e["mean_freq_hz"], e["median_freq_hz"])  # EMG spectra are right-skewed

    def test_notch_removes_mains_hum(self):
        import numpy as np
        from app.sleeve.metrics import emg_metrics
        t = np.arange(10000) / 1000
        hum = 2048 + 300 * np.sin(2 * np.pi * 50 * t)  # pure 50 Hz pickup, no muscle
        out, _, _ = emg_metrics(hum, 1000)
        self.assertLess(out["rms_mean"], 30)  # would be ~212 without the notch

    def test_consistency_drop_alert(self):
        import numpy as np
        from app.sleeve.metrics import acc_metrics
        fs = 200
        rng = np.random.default_rng(0)
        times, t = [], 0.5
        for i in range(60):
            t += 0.7 + (rng.normal(0, 0.12) if i > 40 else rng.normal(0, 0.005))
            times.append(t)
        n = int((t + 1) * fs)
        mag = np.ones(n)
        for tt in times:
            mag[int(tt * fs)] = 8.0
        acc = np.stack([np.zeros(n), np.zeros(n), mag], axis=1)
        out, _, _ = acc_metrics(acc, fs, "running")
        el = out["consistency_early_late"]
        self.assertGreater(el["late_cv_pct"], el["early_cv_pct"] * 1.5)
        self.assertLess(out["consistency_score"], 100)

    def test_preview_is_small(self):
        res = analyze_session(simulate_session(duration_s=60, seed=8))
        prev = res["legs"]["L"]["preview"]
        self.assertLessEqual(len(prev["emg_envelope"]), 1200)
        self.assertEqual(prev["fs"], 10)


def _sim(activity, seed):
    """Pipeline test data only - NOT a claim about real-world accuracy."""
    from app.sleeve.simulator import simulate_leg
    import numpy as np
    rng = np.random.default_rng(seed)
    p = {"running": (85, 8.0, 1.0), "walking": (55, 2.6, 0.5), "jumps": (30, 14.0, 1.4)}[activity]
    cad = p[0] * rng.uniform(0.9, 1.1)
    leg = simulate_leg(12, cadence_spm_leg=cad, impact_g=p[1] * rng.uniform(0.85, 1.15),
                       emg_gain=p[2], seed=seed)
    return {"activity": activity, "legs": {"L": leg}}


class TestSleeveModel(unittest.TestCase):
    def test_train_and_predict_pipeline(self):
        from app.sleeve.features import FEATURE_NAMES, session_features
        from app.sleeve.model import predict, train
        samples = []
        for i, act in enumerate(["running", "walking", "jumps"] * 8):
            sess = _sim(act, i)
            f = session_features(sess)
            self.assertEqual(len(f[0]), len(FEATURE_NAMES))
            samples.append({"sessionId": str(i), "activity": act, "features": f})
        model = train(samples)
        self.assertEqual(model["classes"], ["jumps", "running", "walking"])
        self.assertGreaterEqual(model["cv_session_accuracy"], 0.8)
        out = predict(model, session_features(_sim("walking", 999)))
        self.assertEqual(out["predicted_activity"], "walking")

    def test_too_little_data_refused(self):
        from app.sleeve.model import TrainingError, train
        with self.assertRaises(TrainingError):
            train([{"sessionId": "1", "activity": "running", "features": [[0.0] * 10]}])

    def test_predict_ignores_wrong_model(self):
        from app.sleeve.model import predict
        self.assertIsNone(predict({"kind": "other"}, [[0.0] * 10]))


class TestSleeveAssistant(unittest.TestCase):
    PTS = [{"id": f"s{i}", "date": f"2026-11-{10 + i:02d}T06:00:00Z", "activity": "running", "simulated": False,
            "durationSec": 60, "rpe": 6, "cadence": 160 + 2 * i, "muscleActivity": 50.0, "medianFreq": 90.0,
            "mdfSlope": -3.0, "peakImpact": 7.5, "consistency": 85 + i, "lrMuscleDiff": 20 - i,
            "lrImpactDiff": 4.0, "quality": 0.9, "anomaly": False} for i in range(6)]

    def test_intent_accuracy_on_unseen_questions(self):
        from app.sleeve.assistant import IntentModel
        m = IntentModel()
        held = {"progress": ["am i progressing", "have my sessions improved"],
                "lr_difference": ["is my right side stronger", "do my legs differ"],
                "fatigue": ["did fatigue go up"], "impact": ["how strong is my landing"],
                "vs_usual": ["is today normal"], "medical": ["could this cause injury"],
                "cannot_measure": ["what is my joint angle"], "count": ["how many sessions so far"]}
        tot = sum(len(v) for v in held.values())
        ok = sum(m.predict(q)[0] == k for k, qs in held.items() for q in qs)
        self.assertGreaterEqual(ok / tot, 0.8)

    def test_progress_answer_quotes_numbers(self):
        from app.sleeve.assistant import answer
        r = answer("Am I improving?", self.PTS, None)
        self.assertEqual(r["intent"], "progress")
        self.assertIn("162 spm → 168 spm", r["answer"])  # earlier vs recent averages are quoted
        self.assertIn("Cadence", r["answer"])
        self.assertEqual(r["model"], "athlixir-intent-v1")

    def test_no_data_and_demo_ignored(self):
        from app.sleeve.assistant import answer
        demo = [dict(p, simulated=True) for p in self.PTS]
        r = answer("how was my last session", demo, None)
        self.assertIn("demo sessions are not used", r["answer"])
        self.assertEqual(r["sessionsUsed"], 0)

    def test_medical_is_refused(self):
        from app.sleeve.assistant import answer
        r = answer("will I get injured?", self.PTS, None)
        self.assertEqual(r["intent"], "medical")
        self.assertIn("can't diagnose", r["answer"])

    def test_gibberish_falls_back_to_help(self):
        from app.sleeve.assistant import answer
        r = answer("qqq zzz xx", self.PTS, None)
        self.assertEqual(r["intent"], "help")


class TestSleeveEndpoint(unittest.TestCase):
    def setUp(self):
        os.environ["INTERNAL_API_SECRET"] = "test-secret"
        from fastapi import FastAPI
        from fastapi.testclient import TestClient
        from app.api.sleeve import router

        app = FastAPI()
        app.include_router(router, prefix="/api")
        self.client = TestClient(app)

    def test_requires_secret(self):
        r = self.client.post("/api/sleeve/predict", json=simulate_session(duration_s=5))
        self.assertEqual(r.status_code, 401)

    def test_predict_ok(self):
        r = self.client.post(
            "/api/sleeve/predict",
            json=simulate_session(duration_s=20),
            headers={"Authorization": "Bearer test-secret"},
        )
        self.assertEqual(r.status_code, 200, r.text)
        self.assertIn("symmetry", r.json())
        self.assertTrue(r.json()["features"])
        self.assertIsNone(r.json()["ml"])

    def test_train_endpoint_refuses_small_data(self):
        r = self.client.post("/api/sleeve/train", json={"samples": []},
                             headers={"Authorization": "Bearer test-secret"})
        self.assertEqual(r.status_code, 422)

    def test_rejects_no_legs(self):
        body = simulate_session(duration_s=5)
        body["legs"] = {}
        r = self.client.post("/api/sleeve/predict", json=body,
                             headers={"Authorization": "Bearer test-secret"})
        self.assertEqual(r.status_code, 400)


if __name__ == "__main__":
    unittest.main()
