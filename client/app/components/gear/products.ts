// Shared by the landing section and the three.js viewer. Kept separate so the
// section can use it without pulling three.js into the landing bundle.

export type ProductId = 'sleeve' | 'insole' | 'pod';

export const PRODUCTS: { id: ProductId; name: string; tagline: string; description: string }[] = [
  {
    id: 'sleeve',
    name: 'Smart Leg Sleeve',
    tagline: 'One per leg',
    description:
      'Worn on each leg. One muscle (EMG) sensor on the chosen muscle and a high-g accelerometer for steps and impact. Left and right sleeves are recorded together.',
  },
  {
    id: 'pod',
    name: 'Telemetry Pod',
    tagline: 'XIAO ESP32-S3 · Bluetooth',
    description:
      'Small 3D-printed pod with a 300 mAh battery, a XIAO ESP32-S3 board and an on/off switch. It streams the sleeve data to your phone over Bluetooth.',
  },
  {
    id: 'insole',
    name: 'Smart Insole',
    tagline: 'In development',
    description:
      'Planned design (not available yet): six-layer insole with breathable top fabric, cushioning, a multi-zone pressure sensor array, flexible interconnect, a support layer and a durable base.',
  },
];

export interface HoveredPart {
  label: string;
  sub?: string;
}
