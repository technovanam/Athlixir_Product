/**
 * Data sources for one sleeve leg: real BLE (Web Bluetooth) or the demo
 * simulator. Both deliver the same v1 packets, so the rest of the app
 * cannot tell them apart — except the `simulated` flag, which is always
 * sent with the upload and shown on screen.
 */
import {
  ADXL375_G_PER_COUNT,
  Leg,
  SLEEVE_CTRL_UUID,
  SLEEVE_DATA_UUID,
  SLEEVE_SERVICE_UUID,
  SLEEVE_STATUS_UUID,
  SleevePacket,
  SleeveStatus,
  buildPacket,
  parsePacket,
  parseStatus,
} from './protocol';

export interface SleeveSource {
  leg: Leg;
  name: string;
  simulated: boolean;
  onPacket: (p: SleevePacket, arrivalMs: number) => void;
  onStatus: (s: SleeveStatus) => void;
  onDisconnect: () => void;
  start(): Promise<void>;
  stop(): Promise<void>;
  disconnect(): void;
}

const noop = () => undefined;

export function webSerialSupport(): boolean {
  return typeof navigator !== 'undefined' && !!(navigator as Navigator & { serial?: unknown }).serial;
}

export function webBluetoothSupport(): { ok: boolean; reason?: string } {
  if (typeof window === 'undefined') return { ok: false, reason: 'Not in a browser.' };
  if (!window.isSecureContext) return { ok: false, reason: 'Needs HTTPS.' };
  if (!navigator.bluetooth) {
    return {
      ok: false,
      reason: 'This browser has no Web Bluetooth. Use Chrome on Android.',
    };
  }
  return { ok: true };
}

export class BleSleeveSource implements SleeveSource {
  simulated = false;
  onPacket: SleeveSource['onPacket'] = noop;
  onStatus: SleeveSource['onStatus'] = noop;
  onDisconnect: SleeveSource['onDisconnect'] = noop;
  private ctrl?: SleeveBluetoothCharacteristic;

  private constructor(
    public leg: Leg,
    public name: string,
    private device: SleeveBluetoothDevice,
  ) {
    // Bench-test firmware (BENCH_SIM=1) advertises as ATHLIXIR-L-SIM / ATHLIXIR-R-SIM.
    this.simulated = /-SIM$/i.test(name);
  }

  /** Must be called from a user tap (browser rule). */
  static async connect(leg: Leg): Promise<BleSleeveSource> {
    const bt = navigator.bluetooth;
    if (!bt) throw new Error('Web Bluetooth not available. Use Chrome on Android.');
    const device = await bt.requestDevice({
      filters: [{ namePrefix: `ATHLIXIR-${leg}` }],
      optionalServices: [SLEEVE_SERVICE_UUID],
    });
    const src = new BleSleeveSource(leg, device.name || `ATHLIXIR-${leg}`, device);
    await src.setup();
    return src;
  }

  private async setup() {
    const server = await this.device.gatt!.connect();
    const svc = await server.getPrimaryService(SLEEVE_SERVICE_UUID);
    const data = await svc.getCharacteristic(SLEEVE_DATA_UUID);
    const status = await svc.getCharacteristic(SLEEVE_STATUS_UUID);
    this.ctrl = await svc.getCharacteristic(SLEEVE_CTRL_UUID);

    data.addEventListener('characteristicvaluechanged', (e) => {
      const v = (e.target as SleeveBluetoothCharacteristic).value;
      const p = v && parsePacket(v);
      if (p) this.onPacket(p, performance.now());
    });
    status.addEventListener('characteristicvaluechanged', (e) => {
      const v = (e.target as SleeveBluetoothCharacteristic).value;
      const s = v && parseStatus(v);
      if (s) { if (s.simulated) this.simulated = true; this.onStatus(s); }
    });
    this.device.addEventListener('gattserverdisconnected', () => this.onDisconnect());
    await data.startNotifications();
    await status.startNotifications();
    const s = parseStatus(await status.readValue());
    if (s) { if (s.simulated) this.simulated = true; setTimeout(() => this.onStatus(s), 0); }
  }

  async start() {
    await this.ctrl?.writeValue(new Uint8Array([1]));
  }

  async stop() {
    try {
      await this.ctrl?.writeValue(new Uint8Array([0]));
    } catch {
      /* already disconnected */
    }
  }

  disconnect() {
    this.device.gatt?.disconnect();
  }
}

/**
 * Demo simulator — synthetic signals for trying the app without hardware.
 * NOT real data. Every upload from it is flagged simulated=true.
 */
export class SimSleeveSource implements SleeveSource {
  simulated = true;
  name: string;
  onPacket: SleeveSource['onPacket'] = noop;
  onStatus: SleeveSource['onStatus'] = noop;
  onDisconnect: SleeveSource['onDisconnect'] = noop;
  private timer: ReturnType<typeof setInterval> | null = null;
  private seq = 0;
  private tUs = 0;
  private clockSkewUs: number;

  constructor(
    public leg: Leg,
    private opts: { cadenceSpmLeg?: number; gain?: number; impactG?: number } = {},
  ) {
    this.name = `SIM-${leg}`;
    this.clockSkewUs = Math.floor(Math.random() * 5_000_000); // each sleeve has its own clock
    setTimeout(
      () =>
        this.onStatus({
          streaming: false,
          adxlOk: true,
          batteryValid: false,
          batteryPct: null,
          firmwareVersion: 100,
        }),
      0,
    );
  }

  private gauss() {
    let u = 0;
    let v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  private makePacket(): DataView {
    const cadence = this.opts.cadenceSpmLeg ?? 85;
    const gain = this.opts.gain ?? (this.leg === 'L' ? 1 : 0.9);
    const impact = this.opts.impactG ?? (this.leg === 'L' ? 8 : 7.5);
    const period = 60 / cadence;
    const emg: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t = (this.tUs + i * 1000) / 1e6;
      const ph = (t % period) / period;
      const burst = Math.exp(-((ph - 0.3) ** 2) / (2 * 0.06 ** 2));
      const s = 2048 + gain * (8 + 300 * burst) * this.gauss();
      emg.push(Math.max(0, Math.min(4095, Math.round(s))));
    }
    const acc: [number, number, number][] = [];
    for (let i = 0; i < 4; i++) {
      const t = (this.tUs + i * 5000) / 1e6;
      const ph = (t % period) / period;
      const spike = impact * Math.exp(-((ph - 0.05) ** 2) / (2 * 0.012 ** 2));
      const toC = (g: number) => Math.round(g / ADXL375_G_PER_COUNT);
      acc.push([
        toC(0.3 * Math.sin((2 * Math.PI * t) / period) + 0.05 * this.gauss()),
        toC(0.05 * this.gauss()),
        toC(1 + spike + 0.05 * this.gauss()),
      ]);
    }
    const v = buildPacket({
      leg: this.leg,
      seq: this.seq++,
      t0Us: (this.tUs + this.clockSkewUs) >>> 0,
      emg,
      accCounts: acc,
    });
    this.tUs += 20_000;
    return v;
  }

  async start() {
    if (this.timer) return;
    this.onStatus({ streaming: true, adxlOk: true, batteryValid: false, batteryPct: null, firmwareVersion: 100 });
    let last = performance.now();
    this.timer = setInterval(() => {
      const now = performance.now();
      // emit as many 20 ms packets as real time has passed (timers are jittery)
      while (now - last >= 20) {
        last += 20;
        const p = parsePacket(this.makePacket());
        if (p) this.onPacket(p, last + 5 + Math.random() * 15); // fake BLE latency
      }
    }, 40);
  }

  async stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.onStatus({ streaming: false, adxlOk: true, batteryValid: false, batteryPct: null, firmwareVersion: 100 });
  }

  disconnect() {
    void this.stop();
    this.onDisconnect();
  }
}


/**
 * Wired mode: the pod plugged into this computer by USB-C (Web Serial,
 * Chrome/Edge on a laptop). Firmware >= 1.1.0 sends the same packets as
 * BLE, framed as A5 5A <type> <len> <payload> <xor>. type 1 = data, 2 = status.
 */
export class SerialSleeveSource implements SleeveSource {
  simulated = false;
  onPacket: SleeveSource['onPacket'] = noop;
  onStatus: SleeveSource['onStatus'] = noop;
  onDisconnect: SleeveSource['onDisconnect'] = noop;
  private reader?: ReadableStreamDefaultReader<Uint8Array>;
  private closed = false;
  private buf = new Uint8Array(0);
  private gotStatus?: (s: SleeveStatus) => void;
  private firstLeg?: (l: Leg) => void;

  private constructor(public leg: Leg, public name: string, private port: SleeveSerialPort) {}

  /** Must be called from a user tap (browser rule). */
  static async connect(leg: Leg): Promise<SerialSleeveSource> {
    const serial = (navigator as Navigator & { serial?: SleeveSerial }).serial;
    if (!serial) throw new Error('USB mode needs Chrome or Edge on a laptop/PC.');
    const port = await serial.requestPort({ filters: [{ usbVendorId: 0x303a }] });
    await port.open({ baudRate: 115200 });
    const src = new SerialSleeveSource(leg, `ATHLIXIR-${leg} (USB)`, port);
    src.readLoop();
    const status = await src.askStatus();
    if (!status) {
      await src.close();
      throw new Error('No reply from the pod over USB. Flash firmware 1.1.0 or newer, close Arduino IDE / other tabs, then try again.');
    }
    return src;
  }

  private async askStatus(): Promise<SleeveStatus | null> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const p = new Promise<SleeveStatus>((res) => { this.gotStatus = res; });
      await this.send('I');
      const s = await Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), 1200))]);
      if (s) return s;
    }
    return null;
  }

  private async send(cmd: string) {
    const w = this.port.writable?.getWriter();
    if (!w) return;
    try { await w.write(new TextEncoder().encode(cmd)); } finally { w.releaseLock(); }
  }

  private handleFrame(type: number, payload: Uint8Array) {
    const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    if (type === 1) {
      const p = parsePacket(view);
      if (!p) return;
      if (this.firstLeg) { this.firstLeg(p.leg); this.firstLeg = undefined; }
      if (p.leg !== this.leg) return;
      this.onPacket(p, performance.now());
    } else if (type === 2) {
      const s = parseStatus(view);
      if (!s) return;
      if (s.simulated) { this.simulated = true; if (!/SIM/.test(this.name)) this.name = `ATHLIXIR-${this.leg}-SIM (USB)`; }
      this.gotStatus?.(s);
      this.gotStatus = undefined;
      this.onStatus(s);
    }
  }

  private parse(chunk: Uint8Array) {
    const b = new Uint8Array(this.buf.length + chunk.length);
    b.set(this.buf); b.set(chunk, this.buf.length);
    let i = 0;
    while (i + 5 <= b.length) {
      if (b[i] !== 0xa5 || b[i + 1] !== 0x5a) { i++; continue; }  // skip text log lines
      const type = b[i + 2], n = b[i + 3];
      if (i + 5 + n > b.length) break;                           // wait for the rest
      const payload = b.subarray(i + 4, i + 4 + n);
      let x = 0; for (let k = 0; k < n; k++) x ^= payload[k];
      if (x === b[i + 4 + n] && (type === 1 || type === 2)) { this.handleFrame(type, payload.slice()); i += 5 + n; }
      else i++;
    }
    this.buf = b.slice(i);
  }

  private async readLoop() {
    try {
      while (!this.closed && this.port.readable) {
        this.reader = this.port.readable.getReader();
        try {
          for (;;) {
            const { value, done } = await this.reader.read();
            if (done) break;
            if (value) this.parse(value);
          }
        } finally { this.reader.releaseLock(); }
      }
    } catch { /* unplugged */ }
    if (!this.closed) { this.closed = true; this.onDisconnect(); try { await this.port.close(); } catch { /* */ } }
  }

  async start() {
    const legP = new Promise<Leg>((res) => { this.firstLeg = res; });
    await this.send('S');
    const got = await Promise.race([legP, new Promise<null>((r) => setTimeout(() => r(null), 2000))]);
    if (got === null) throw new Error('Pod connected by USB but sent no data.');
    if (got !== this.leg) {
      this.disconnect();
      throw new Error(`This is the ${got === 'L' ? 'LEFT' : 'RIGHT'} pod. Use "USB" under ${got === 'L' ? 'Left' : 'Right'} leg.`);
    }
  }

  async stop() { try { await this.send('X'); } catch { /* unplugged */ } }

  private async close() {
    if (this.closed) return;
    this.closed = true;
    try { await this.send('X'); } catch { /* */ }
    try { await this.reader?.cancel(); } catch { /* */ }
    try { await this.port.close(); } catch { /* */ }
  }

  disconnect() {
    void this.close().then(() => this.onDisconnect());
  }
}
