/**
 * Rule-based recommendations and anomaly flag for one sleeve session.
 * Every item carries the evidence (numbers) it is based on. These are
 * training notes to discuss with a coach — never medical advice.
 */
import type { Baseline } from './baseline';

export interface Insight {
  level: 'info' | 'notice' | 'warning';
  title: string;
  evidence: string;
  action: string;
}

export interface SessionInsights {
  anomaly: { flagged: boolean; reason: string | null };
  recommendations: Insight[];
}

type Num = number | null | undefined;
interface LegLike {
  emg?: {
    fatigue_trend?: string;
    mdf_slope_hz_per_min?: Num;
    activity_change_pct?: Num;
  };
  acc?: {
    consistency_score?: Num;
    consistency_early_late?: { early_cv_pct: Num; late_cv_pct: Num } | null;
  };
}
export interface InsightResultLike {
  legs?: Partial<Record<'L' | 'R', LegLike>>;
  symmetry?: Record<string, { L?: Num; R?: Num; si_pct?: Num }>;
  quality?: { overall?: Num };
}

const SIDE = { L: 'Left', R: 'Right' } as const;
const n = (v: Num): v is number => typeof v === 'number' && Number.isFinite(v);

export function buildInsights(
  r: InsightResultLike,
  baseline: Baseline | null,
): SessionInsights {
  const recs: Insight[] = [];

  const q = r.quality?.overall;
  if (n(q) && q < 0.5) {
    recs.push({
      level: 'warning',
      title: 'Check the sensor before trusting this session',
      evidence: `Signal quality ${Math.round(q * 100)}%.`,
      action: 'Re-seat the electrodes and Patchy snap, then record again.',
    });
  }

  const lr = r.symmetry?.rms_mean;
  if (lr && n(lr.si_pct) && lr.si_pct > 15 && n(lr.L) && n(lr.R)) {
    const high = lr.L > lr.R ? 'left' : 'right';
    recs.push({
      level: lr.si_pct > 25 ? 'notice' : 'info',
      title: 'Left and right muscle activity differ',
      evidence: `Muscle activity L ${lr.L} vs R ${lr.R} (${lr.si_pct}% difference, ${high} higher).`,
      action:
        'First check both electrodes are on the same spot of each leg. If it repeats, discuss it with your coach.',
    });
  }

  (['L', 'R'] as const).forEach((side) => {
    const leg = r.legs?.[side];
    if (!leg) return;
    if (leg.emg?.fatigue_trend === 'dropping') {
      recs.push({
        level: 'info',
        title: `${SIDE[side]} leg: fatigue-related signs increased`,
        evidence: `Muscle signal frequency fell ${n(leg.emg.mdf_slope_hz_per_min) ? Math.abs(leg.emg.mdf_slope_hz_per_min) + ' Hz per minute' : ''} during the session.`,
        action:
          'Note how tired you felt (RPE) so the trend can be compared over sessions.',
      });
    }
    const el = leg.acc?.consistency_early_late;
    if (
      el &&
      n(el.early_cv_pct) &&
      n(el.late_cv_pct) &&
      el.late_cv_pct > el.early_cv_pct * 1.5 &&
      el.late_cv_pct > 5
    ) {
      recs.push({
        level: 'info',
        title: `${SIDE[side]} leg: movement less consistent at the end`,
        evidence: `Stride-time variation ${el.early_cv_pct}% at the start vs ${el.late_cv_pct}% at the end.`,
        action: 'Review technique in the final repetitions with your coach.',
      });
    }
  });

  let flagged = false;
  let reason: string | null = null;
  if (baseline && baseline.items.length) {
    const far = baseline.items.filter((i) => Math.abs(i.z) > 2.5);
    far.slice(0, 3).forEach((i) =>
      recs.push({
        level: 'info',
        title: `${i.label} ${i.direction === 'higher' ? 'higher' : 'lower'} than your usual`,
        evidence: `Today ${i.value} vs your usual ${i.usual} (from your last ${baseline.sessionsCompared} sessions).`,
        action:
          'Check if anything changed: surface, shoes, sleep, or sensor placement.',
      }),
    );
    if (far.length >= 2) {
      flagged = true;
      reason = `${far.length} measures are far from your usual: ${far.map((i) => i.label).join(', ')}.`;
    }
  }

  return { anomaly: { flagged, reason }, recommendations: recs };
}
