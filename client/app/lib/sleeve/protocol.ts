/**
 * ATHLIXIR sleeve BLE protocol v1 — must match firmware/xiao_sleeve and
 * docs/SLEEVE_API_CONTRACT.md.
 */

export const SLEEVE_SERVICE_UUID = '6e7a0001-6a1b-4c3d-9e8f-a71b2c3d4e5f';
export const SLEEVE_DATA_UUID = '6e7a0002-6a1b-4c3d-9e8f-a71b2c3d4e5f';
export const SLEEVE_CTRL_UUID = '6e7a0003-6a1b-4c3d-9e8f-a71b2c3d4e5f';
export const SLEEVE_STATUS_UUID = '6e7a0004-6a1b-4c3d-9e8f-a71b2c3d4e5f';

export const EMG_FS = 1000;
export const ACC_FS = 200;
export const ADXL375_G_PER_COUNT = 0.049;
export const MAX_SESSION_SEC = 120;

export type Leg = 'L' | 'R';

export interface SleevePacket {
  version: number;
  leg: Leg;
  seq: number;
  t0Us: number;
  emg: number[];
  /** [x, y, z] in g */
  acc: [number, number, number][];
}

export interface SleeveStatus {
  streaming: boolean;
  adxlOk: boolean;
  batteryValid: boolean;
  batteryPct: number | null;
  firmwareVersion: number;
  /** Firmware built with BENCH_SIM=1: signals are generated, not measured. */
  simulated?: boolean;
}

export function parsePacket(view: DataView): SleevePacket | null {
  if (view.byteLength < 10) return null;
  const version = view.getUint8(0);
  if (version !== 1) return null;
  const nEmg = view.getUint8(8);
  const nAcc = view.getUint8(9);
  if (view.byteLength < 10 + 2 * nEmg + 6 * nAcc) return null;
  const emg: number[] = [];
  for (let i = 0; i < nEmg; i++) emg.push(view.getUint16(10 + 2 * i, true));
  const acc: [number, number, number][] = [];
  const base = 10 + 2 * nEmg;
  for (let i = 0; i < nAcc; i++) {
    const o = base + 6 * i;
    acc.push([
      view.getInt16(o, true) * ADXL375_G_PER_COUNT,
      view.getInt16(o + 2, true) * ADXL375_G_PER_COUNT,
      view.getInt16(o + 4, true) * ADXL375_G_PER_COUNT,
    ]);
  }
  return {
    version,
    leg: view.getUint8(1) === 1 ? 'R' : 'L',
    seq: view.getUint16(2, true),
    t0Us: view.getUint32(4, true),
    emg,
    acc,
  };
}

export function parseStatus(view: DataView): SleeveStatus | null {
  if (view.byteLength < 4) return null;
  const flags = view.getUint8(0);
  const batteryValid = (flags & 4) !== 0;
  return {
    streaming: (flags & 1) !== 0,
    adxlOk: (flags & 2) !== 0,
    batteryValid,
    batteryPct: batteryValid ? view.getUint8(1) : null,
    firmwareVersion: view.getUint16(2, true),
    simulated: (flags & 8) !== 0,
  };
}

/** Build a v1 packet (used by the demo simulator so it exercises the real parser). */
export function buildPacket(p: {
  leg: Leg;
  seq: number;
  t0Us: number;
  emg: number[];
  accCounts: [number, number, number][];
}): DataView {
  const buf = new ArrayBuffer(10 + 2 * p.emg.length + 6 * p.accCounts.length);
  const v = new DataView(buf);
  v.setUint8(0, 1);
  v.setUint8(1, p.leg === 'R' ? 1 : 0);
  v.setUint16(2, p.seq & 0xffff, true);
  v.setUint32(4, p.t0Us >>> 0, true);
  v.setUint8(8, p.emg.length);
  v.setUint8(9, p.accCounts.length);
  p.emg.forEach((s, i) => v.setUint16(10 + 2 * i, s, true));
  const base = 10 + 2 * p.emg.length;
  p.accCounts.forEach((a, i) => {
    v.setInt16(base + 6 * i, a[0], true);
    v.setInt16(base + 6 * i + 2, a[1], true);
    v.setInt16(base + 6 * i + 4, a[2], true);
  });
  return v;
}
