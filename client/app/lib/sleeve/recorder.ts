/**
 * Buffers packets from both legs, puts them on one phone clock, and builds
 * the upload body for POST /api/sensor-sessions (docs/SLEEVE_API_CONTRACT.md).
 */
import { ACC_FS, EMG_FS, Leg, MAX_SESSION_SEC, SleevePacket } from './protocol';

interface LegBuffer {
  deviceName: string;
  emg: number[];
  acc: [number, number, number][];
  firstT0Us: number | null;
  /** min(arrivalMs - deviceMs) ~ the packet with the least BLE delay */
  offsetMs: number;
  lastSeq: number | null;
  lost: number;
  wraps: number;
  lastT0Us: number;
}

/** Rolling 5 s preview per leg (works before and during recording). */
export interface LiveTrace {
  env: number[];
  acc: number[];
}

const LIVE_POINTS = 250; // 5 s at 50 Hz

function newLeg(name: string): LegBuffer {
  return {
    deviceName: name,
    emg: [],
    acc: [],
    firstT0Us: null,
    offsetMs: Infinity,
    lastSeq: null,
    lost: 0,
    wraps: 0,
    lastT0Us: 0,
  };
}

export class SleeveRecorder {
  legs: Partial<Record<Leg, LegBuffer>> = {};
  live: Partial<Record<Leg, LiveTrace>> = {};
  recording = false;
  startedAtIso = '';
  startPhoneMs = 0;
  private names: Partial<Record<Leg, string>> = {};

  begin(names: Partial<Record<Leg, string>>) {
    this.names = names;
    this.legs = {};
    (Object.keys(this.names) as Leg[]).forEach((l) => {
      this.legs[l] = newLeg(this.names[l] || l);
    });
    this.recording = true;
    this.startedAtIso = new Date().toISOString();
    this.startPhoneMs = performance.now();
  }

  end() {
    this.recording = false;
  }

  elapsedSec() {
    return this.recording ? (performance.now() - this.startPhoneMs) / 1000 : 0;
  }

  push(p: SleevePacket, arrivalMs: number) {
    // live: one RMS point per packet (20 ms)
    const lv = (this.live[p.leg] ||= { env: [], acc: [] });
    const mean = p.emg.reduce((a, c) => a + c, 0) / p.emg.length;
    const rms = Math.sqrt(p.emg.reduce((a, c) => a + (c - mean) ** 2, 0) / p.emg.length);
    const accMax = Math.max(...p.acc.map((a) => Math.hypot(a[0], a[1], a[2])));
    lv.env.push(rms);
    lv.acc.push(accMax);
    if (lv.env.length > LIVE_POINTS) lv.env.splice(0, lv.env.length - LIVE_POINTS);
    if (lv.acc.length > LIVE_POINTS) lv.acc.splice(0, lv.acc.length - LIVE_POINTS);

    const b = this.legs[p.leg];
    if (!this.recording || !b) return;

    if (b.lastSeq !== null) {
      const gap = (p.seq - b.lastSeq - 1 + 65536) % 65536;
      if (gap > 0 && gap < 1000) {
        b.lost += gap;
        // keep the timeline: repeat the last values for lost packets
        const lastE = b.emg[b.emg.length - 1] ?? 2048;
        const lastA = b.acc[b.acc.length - 1] ?? [0, 0, 1];
        for (let i = 0; i < gap * p.emg.length; i++) b.emg.push(lastE);
        for (let i = 0; i < gap * p.acc.length; i++) b.acc.push(lastA);
      }
    }
    b.lastSeq = p.seq;

    if (b.firstT0Us === null) b.firstT0Us = p.t0Us;
    if (p.t0Us < b.lastT0Us && b.lastT0Us - p.t0Us > 2 ** 31) b.wraps += 1; // micros() wrap
    b.lastT0Us = p.t0Us;
    const deviceMs = (p.t0Us + b.wraps * 2 ** 32) / 1000;
    b.offsetMs = Math.min(b.offsetMs, arrivalMs - deviceMs);

    b.emg.push(...p.emg);
    b.acc.push(...p.acc);

    if (this.elapsedSec() > MAX_SESSION_SEC) this.end();
  }

  stats(leg: Leg) {
    const b = this.legs[leg];
    if (!b) return null;
    return { seconds: b.emg.length / EMG_FS, lost: b.lost };
  }

  /** Upload body. Both legs are trimmed to the overlapping time window. */
  buildPayload(meta: { activity: string; muscle: string; simulated: boolean; firmwareVersion?: number }) {
    const present = (Object.keys(this.legs) as Leg[]).filter(
      (l) => (this.legs[l]?.emg.length ?? 0) > EMG_FS, // at least 1 s
    );
    // phone-clock time of each leg's first sample
    const startMs: Partial<Record<Leg, number>> = {};
    present.forEach((l) => {
      const b = this.legs[l]!;
      startMs[l] = b.firstT0Us! / 1000 + b.offsetMs;
    });
    const common = Math.max(...present.map((l) => startMs[l]!));

    const legs: Record<string, unknown> = {};
    let durationSec = Infinity;
    present.forEach((l) => {
      const b = this.legs[l]!;
      const skipMs = common - startMs[l]!;
      const e0 = Math.round((skipMs * EMG_FS) / 1000);
      const a0 = Math.round((skipMs * ACC_FS) / 1000);
      const emg = b.emg.slice(e0, e0 + MAX_SESSION_SEC * EMG_FS);
      const acc = b.acc
        .slice(a0, a0 + MAX_SESSION_SEC * ACC_FS)
        .map((r) => r.map((v) => Math.round(v * 1000) / 1000));
      durationSec = Math.min(durationSec, emg.length / EMG_FS);
      legs[l] = {
        deviceName: b.deviceName,
        emgFs: EMG_FS,
        emg,
        accFs: ACC_FS,
        acc,
        startOffsetMs: Math.round(common - this.startPhoneMs),
      };
    });

    return {
      activity: meta.activity,
      muscle: meta.muscle,
      startedAt: this.startedAtIso,
      durationSec: Number.isFinite(durationSec) ? Math.round(durationSec * 10) / 10 : 0,
      simulated: meta.simulated,
      ...(meta.firmwareVersion ? { firmwareVersion: meta.firmwareVersion } : {}),
      legs,
    };
  }
}
