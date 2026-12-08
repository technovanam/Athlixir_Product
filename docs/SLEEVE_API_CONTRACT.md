# ATHLIXIR Sleeve — API Contract (Phase 1)

Status: **v1, fixed for Phase 1.** Change it only with a version bump.

```
XIAO ESP32S3 (L)  ─┐  BLE notify
                   ├──────────────▶  Android Chrome (Web Bluetooth)  /sleeve page
XIAO ESP32S3 (R)  ─┘                       │  POST /api/sensor-sessions (Firebase ID token)
                                           ▼
                                    NestJS server ──▶ ai-engine POST /api/sleeve/predict (INTERNAL_API_SECRET)
                                           │
                                           ▼
                              Firestore `sensor_sessions` (owner-read only)
```

Important honesty rules (apply to every layer):

- The metrics are **rule-based stand-ins** (`model: "rule-based-v0"`), not a trained model.
- No injury, medical or accuracy claims. Alerts are training notes only.
- Data from the simulator is always flagged `simulated: true` and shown with a "Simulated" badge.
- EMG amplitude is in **ADC counts / arbitrary units** — the Patchy gain at 3.3 V is not calibrated.

---

## 1. BLE (sleeve → phone)

| Item | Value |
|---|---|
| Device name | `ATHLIXIR-L` or `ATHLIXIR-R` |
| Service UUID | `6e7a0001-6a1b-4c3d-9e8f-a71b2c3d4e5f` |
| Data characteristic (notify) | `6e7a0002-6a1b-4c3d-9e8f-a71b2c3d4e5f` |
| Control characteristic (write) | `6e7a0003-6a1b-4c3d-9e8f-a71b2c3d4e5f` |
| Status characteristic (read/notify) | `6e7a0004-6a1b-4c3d-9e8f-a71b2c3d4e5f` |

### 1.1 Data packet (little-endian, 74 bytes, one every 20 ms)

| Offset | Type | Field |
|---|---|---|
| 0 | uint8 | protocol version = `1` |
| 1 | uint8 | leg: `0` = L, `1` = R |
| 2 | uint16 | sequence number (wraps at 65535) |
| 4 | uint32 | `t0_us` — device `micros()` of the first EMG sample in this packet |
| 8 | uint8 | `nEmg` = 20 |
| 9 | uint8 | `nAcc` = 4 |
| 10 | uint16 × nEmg | EMG raw ADC counts (12-bit, 0–4095), 1000 Hz |
| 10+2·nEmg | int16 × 3 × nAcc | ADXL375 raw x,y,z counts, 200 Hz. **g = count × 0.049** |

Packet size = 10 + 2·nEmg + 6·nAcc. The phone must read `nEmg`/`nAcc` from the packet, not assume 20/4.
Needs BLE MTU ≥ 77 (Chrome on Android normally negotiates a large MTU automatically).

### 1.2 Control characteristic (write 1 byte)

| Byte | Meaning |
|---|---|
| `0x01` | start streaming |
| `0x00` | stop streaming |

### 1.3 Status characteristic (4 bytes)

| Offset | Type | Field |
|---|---|---|
| 0 | uint8 | flags: bit0 streaming, bit1 ADXL375 found, bit2 battery reading valid |
| 1 | uint8 | battery % (0 if bit2 = 0; no divider is fitted yet) |
| 2 | uint16 | firmware version (e.g. 100 = 1.0.0) |

### 1.4 L/R time sync

Each sleeve has its own clock. The phone estimates, per leg,
`offset = min over packets (phoneArrivalMs − t0_us/1000)` (the smallest value ≈ least BLE delay),
then maps every sample to phone time. Both legs are then on the same phone clock.
Expected alignment error: one BLE connection interval (~7.5–30 ms). Good enough for step-level
L/R comparison, **not** for sub-10 ms timing claims.

---

## 2. Upload — `POST /api/sensor-sessions`

Auth: `Authorization: Bearer <Firebase ID token>`. The athlete must have accepted consent
(`athlete_profiles/{uid}.consent_accepted == true`) or the server returns 403.

Limits: max **120 s** per session, max body 8 MB.

```json
{
  "activity": "running",            // running | walking | jumps | drills | other
  "muscle": "gastrocnemius_medial", // free text from a fixed list in the app
  "startedAt": "2026-12-08T06:00:00.000Z",
  "durationSec": 60.0,
  "simulated": false,
  "firmwareVersion": 100,
  "legs": {
    "L": {
      "deviceName": "ATHLIXIR-L",
      "emgFs": 1000,
      "emg": [2048, 2051, ...],          // raw ADC counts
      "accFs": 200,
      "acc": [[x,y,z], ...],             // in g
      "startOffsetMs": 0                  // first sample time vs session start (after sync)
    },
    "R": { ... }                          // either leg may be missing
  }
}
```

Response (`data`): the stored session (see §4).

Other endpoints (all owner-only):

| Method | Path | Returns |
|---|---|---|
| GET | `/api/sensor-sessions` | list (newest first, no previews) |
| GET | `/api/sensor-sessions/:id` | one session with metrics + preview |
| DELETE | `/api/sensor-sessions/:id` | deletes the athlete's own session |

---

## 3. ai-engine — `POST /api/sleeve/predict`

Auth: `Authorization: Bearer <INTERNAL_API_SECRET>` (server only). Request = the upload body above.

### 3.1 Response

```json
{
  "model": "rule-based-v0",
  "simulated": false,
  "legs": {
    "L": {
      "emg": {
        "rms_mean": 123.4,          "unit": "adc_counts",
        "rms_peak": 410.2,
        "active_pct": 38.5,          // % of time above activation threshold
        "burst_count": 52,
        "burst_mean_ms": 210,
        "onset_to_peak_ms": 85,
        "median_freq_hz": 92.1,
        "mdf_slope_hz_per_min": -3.2, // null if < 30 s
        "fatigue_trend": "stable",   // stable | dropping | rising | unknown
        "saturation_pct": 0.0,
        "confidence": 0.8
      },
      "acc": {
        "steps": 60,
        "cadence_spm": 120.0,        // this leg's steps per minute
        "peak_impact_g": 9.8,
        "mean_impact_g": 6.1,
        "confidence": 0.7
      },
      "preview": { "fs": 10, "emg_envelope": [...], "acc_mag": [...] }
    },
    "R": { ... }
  },
  "combined": { "cadence_spm": 180.0 },
  "symmetry": {
    "rms_mean":      { "L": 123.4, "R": 110.0, "si_pct": 11.5 },
    "peak_impact_g": { "L": 9.8,   "R": 9.1,   "si_pct": 7.4 },
    "steps":         { ... },
    "burst_count":   { ... }
  },
  "alerts": [
    { "level": "info|notice|warning", "code": "LR_DIFF_RMS", "message": "..." }
  ],
  "quality": { "overall": 0.75, "notes": ["..."] }
}
```

`si_pct = |L − R| / ((L + R) / 2) × 100`. Alerts are raised when `si_pct > 15` (notice) or `> 25` (warning).
These thresholds are **placeholders** until real athlete data exists.

`confidence` (0–1) only reflects signal quality and session length. It is **not** a measure of accuracy.

---

## 4. Firestore — `sensor_sessions/{id}`

```
userId, activity, muscle, startedAt, durationSec, simulated, firmwareVersion,
legsPresent: ["L","R"], status: "COMPLETED" | "ANALYSIS_FAILED",
result: <ai-engine response>, rawPath: "sensor_sessions/<uid>/<id>.json.gz" | null,
createdAt
```

Raw samples are **not** stored in Firestore (1 MB doc limit). They are saved gzipped to Firebase
Storage when a bucket is configured, for future model training. Reads: owner only. Writes: backend only.

---

## 5. ML (activity model + personal baseline)

- **Features:** ai-engine cuts each leg into 2 s windows (1 s hop) with 10 features
  (`app/sleeve/features.py`). The predict response includes `features`. The server removes them from
  the session and, for **real** sessions only, saves them in `sensor_features/{sessionId}` (backend-only).
- **Activity model:** a numpy softmax classifier (`app/sleeve/model.py`), labelled by the activity the
  athlete picked. Training needs ≥ 20 real sessions and ≥ 2 activities with ≥ 3 sessions each.
  Accuracy is measured with leave-sessions-out cross-validation and stored with the model.
- `GET /api/sensor-sessions/ml/status` → `{ realSessions, minSessions, model | null }`
- `POST /api/sensor-sessions/ml/train` → admin only (a document `ml_admins/{uid}` exists; backend-only collection, so athletes cannot self-promote). The server sends all
  feature rows to ai-engine `POST /api/sleeve/train` and stores the model in `ml_models/sleeve_activity`.
  The server sends the model with every predict call, and the response gets
  `ml: { predicted_activity, probability, probs, cv_session_accuracy, matches_label }`, or `null` when no model is trained.
- **Personal baseline:** `result.baseline` compares the session with the athlete's own last ≤ 10 real
  sessions of the same activity (needs 3). `direction` is higher / lower / usual (|z| > 1.5).
  It uses no population norms and has no medical meaning.

## 6. v2 additions (rule-based-v1)

- **Engine:** 50 Hz + 100 Hz notch filter. Extra EMG features: MAV, iEMG, mean frequency, zero crossings, waveform length,
  slope sign changes, variance, inter-burst interval, and start→end activity change. Fatigue timeline uses 5 s segments
  (RMS and MDF). Movement features: stride time, stride CV %, impact CV %, a consistency score (placeholder scale:
  100 − 5 × stride CV %), early-vs-late consistency, peak acceleration, movement frequency and moving time.
- **Upload context:** optional `rpe` (1–10), `surface`, `footwear`, `notes`.
- **Insights:** the server adds `result.insights = { anomaly, recommendations[] }`. Each recommendation has a title, its evidence (numbers)
  and an action. An anomaly is flagged when 2+ baseline measures have |z| > 2.5.
- `GET /api/sensor-sessions/trends?includeSimulated=` returns one point per session for the progress charts.
- `POST /api/sensor-sessions/assistant {question, athleteUid?}` uses **ATHLIXIR's own model** (no external LLM):
  ai-engine `POST /api/sleeve/assistant` (`app/sleeve/assistant.py`, `athlixir-intent-v1`).
  - Intent model: hashed word + character n-gram TF-IDF with a nearest-centroid classifier, trained at startup on the example questions in the file (16 topics).
  - Low confidence falls back to a help answer.
  - Each topic has an answer builder that quotes the athlete's own numbers and never invents values.
  - Medical and injury questions are declined. Questions about things the hardware can't measure (angles, coordination) are explained.
  - If the engine is down, the server returns a plain data summary.
- **Coach sharing (athlete-controlled):** `POST share-code` (6 characters, 24 h, one use), `POST coach/link {code}`,
  `GET coaches`, `DELETE coaches/:coachUid`, `GET coach/athletes`, `GET coach/athletes/:uid/sessions|trends`.
  A linked coach can read sessions and comment (`POST :id/comments`). Only the owner can delete.
  Backend-only collections: `sleeve_share_codes`, `sleeve_coach_links`.
- **Report:** `/sleeve/[id]/report` is a printable page. "Download PDF" uses the browser's Save as PDF.

## 7. What this phase does NOT do

- No injury prediction. No model accuracy is shown until a model is trained on real sessions.
- No co-contraction / activation order (one EMG channel per leg).
- No rotation / angular velocity (ADXL375 has no gyro).
- No PDF reports (Phase 2).
