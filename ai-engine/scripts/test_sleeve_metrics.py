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
        self.assertEqual(res["model"], "rule-based-v0")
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

    def test_preview_is_small(self):
        res = analyze_session(simulate_session(duration_s=60, seed=8))
        prev = res["legs"]["L"]["preview"]
        self.assertLessEqual(len(prev["emg_envelope"]), 1200)
        self.assertEqual(prev["fs"], 10)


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

    def test_rejects_no_legs(self):
        body = simulate_session(duration_s=5)
        body["legs"] = {}
        r = self.client.post("/api/sleeve/predict", json=body,
                             headers={"Authorization": "Bearer test-secret"})
        self.assertEqual(r.status_code, 400)


if __name__ == "__main__":
    unittest.main()
