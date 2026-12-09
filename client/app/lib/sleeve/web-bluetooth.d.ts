/**
 * Minimal Web Bluetooth typings (only what the sleeve page uses), so we
 * don't need a new dependency. Chrome on Android supports this API.
 */
interface SleeveBluetoothCharacteristic extends EventTarget {
  value?: DataView;
  startNotifications(): Promise<SleeveBluetoothCharacteristic>;
  stopNotifications(): Promise<SleeveBluetoothCharacteristic>;
  readValue(): Promise<DataView>;
  writeValue(value: BufferSource): Promise<void>;
}

interface SleeveBluetoothService {
  getCharacteristic(uuid: string): Promise<SleeveBluetoothCharacteristic>;
}

interface SleeveBluetoothServer {
  connected: boolean;
  getPrimaryService(uuid: string): Promise<SleeveBluetoothService>;
  disconnect(): void;
}

interface SleeveBluetoothDevice extends EventTarget {
  id: string;
  name?: string;
  gatt?: { connect(): Promise<SleeveBluetoothServer>; connected: boolean; disconnect(): void };
}

interface SleeveBluetooth {
  getAvailability?(): Promise<boolean>;
  requestDevice(options: {
    filters?: { namePrefix?: string; name?: string; services?: string[] }[];
    optionalServices?: string[];
  }): Promise<SleeveBluetoothDevice>;
}

interface Navigator {
  bluetooth?: SleeveBluetooth;
}

/** Minimal Web Serial typings for the USB wired mode. */
interface SleeveSerialPort {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
}

interface SleeveSerial {
  requestPort(options?: { filters?: { usbVendorId?: number; usbProductId?: number }[] }): Promise<SleeveSerialPort>;
}
