/**
 * Personal baseline: compares a new session with the athlete's own earlier
 * real (non-simulated) sessions of the same activity. No population norms,
 * no medical meaning — just "higher / lower than your usual".
 */

export interface BaselineItem {
  key: string;
  label: string;
  value: number;
  usual: number;
  sd: number;
  z: number;
  direction: 'higher' | 'lower' | 'usual';
}

export interface Baseline {
  sessionsCompared: number;
  minNeeded: number;
  items: BaselineItem[];
}

export const BASELINE_MIN_SESSIONS = 3;
const MAX_HISTORY = 10;

type Num = number | null | undefined;
interface LegLike {
  emg?: { rms_mean?: Num; median_freq_hz?: Num; active_pct?: Num };
  acc?: { peak_impact_g?: Num; consistency_score?: Num };
}
export interface ResultLike {
  legs?: Partial<Record<'L' | 'R', LegLike>>;
  combined?: { cadence_spm?: Num };
  symmetry?: Record<string, { si_pct?: Num }>;
}

const METRICS: { key: string; label: string; get: (r: ResultLike) => Num }[] = [
  { key: 'cadence', label: 'Cadence', get: (r) => r.combined?.cadence_spm },
  {
    key: 'emg_rms',
    label: 'Muscle activity',
    get: (r) => avgLegs(r, (l) => l.emg?.rms_mean),
  },
  {
    key: 'mdf',
    label: 'EMG median frequency',
    get: (r) => avgLegs(r, (l) => l.emg?.median_freq_hz),
  },
  {
    key: 'impact',
    label: 'Peak impact',
    get: (r) => avgLegs(r, (l) => l.acc?.peak_impact_g),
  },
  {
    key: 'lr_emg',
    label: 'L/R muscle difference',
    get: (r) => r.symmetry?.rms_mean?.si_pct,
  },
];

function avgLegs(r: ResultLike, f: (l: LegLike) => Num): Num {
  const vals = (['L', 'R'] as const)
    .map((k) => (r.legs?.[k] ? f(r.legs[k]) : null))
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

export function computeBaseline(
  current: ResultLike,
  history: ResultLike[],
): Baseline {
  const hist = history.slice(0, MAX_HISTORY);
  const out: Baseline = {
    sessionsCompared: hist.length,
    minNeeded: BASELINE_MIN_SESSIONS,
    items: [],
  };
  if (hist.length < BASELINE_MIN_SESSIONS) return out;

  for (const m of METRICS) {
    const value = m.get(current);
    const past = hist
      .map((h) => m.get(h))
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (typeof value !== 'number' || past.length < BASELINE_MIN_SESSIONS)
      continue;
    const usual = past.reduce((a, b) => a + b, 0) / past.length;
    const sd = Math.sqrt(
      past.reduce((a, b) => a + (b - usual) ** 2, 0) / past.length,
    );
    // floor the spread at 5% of the usual value so tiny histories don't explode z
    const spread = Math.max(sd, Math.abs(usual) * 0.05, 1e-6);
    const z = (value - usual) / spread;
    out.items.push({
      key: m.key,
      label: m.label,
      value: round(value),
      usual: round(usual),
      sd: round(sd),
      z: round(z),
      direction: z > 1.5 ? 'higher' : z < -1.5 ? 'lower' : 'usual',
    });
  }
  return out;
}

function round(v: number) {
  return Math.round(v * 100) / 100;
}
