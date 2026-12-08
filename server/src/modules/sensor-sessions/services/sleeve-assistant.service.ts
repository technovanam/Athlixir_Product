import { Injectable, Logger } from '@nestjs/common';
import { getInternalApiSecret } from '../../../auth/guards/internal-auth.guard';
import { getSleevePredictUrl } from '../../../core/config/service-urls.config';

export interface TrendPoint {
  date: string;
  activity: string;
  simulated: boolean;
  durationSec: number;
  rpe: number | null;
  cadence: number | null;
  muscleActivity: number | null;
  medianFreq: number | null;
  mdfSlope: number | null;
  peakImpact: number | null;
  consistency: number | null;
  lrMuscleDiff: number | null;
  lrImpactDiff: number | null;
  quality: number | null;
  anomaly: boolean;
}

@Injectable()
export class SleeveAssistantService {
  private readonly logger = new Logger(SleeveAssistantService.name);

  /**
   * ATHLIXIR's own assistant model (ai-engine /api/sleeve/assistant).
   * No external LLM. Falls back to a plain data summary if the engine is down.
   */
  async answer(
    question: string,
    who: string,
    points: TrendPoint[],
    latest: unknown,
  ) {
    const real = points.filter((p) => !p.simulated);
    try {
      const res = await fetch(
        getSleevePredictUrl().replace(/\/predict$/, '/assistant'),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${getInternalApiSecret()}`,
          },
          body: JSON.stringify({
            question,
            who,
            points: points.slice(-200),
            latest,
          }),
          signal: AbortSignal.timeout(60_000),
        },
      );
      if (!res.ok) throw new Error(`ai-engine ${res.status}`);
      const out = (await res.json()) as {
        answer: string;
        intent: string;
        confidence: number;
        model: string;
        sessionsUsed: number;
      };
      return { ...out, source: out.model };
    } catch (err) {
      this.logger.warn(
        `Sleeve assistant model failed: ${(err as Error).message}`,
      );
      return {
        answer: this.fallback(question, real.slice(-15)),
        source: 'rules',
        sessionsUsed: real.length,
      };
    }
  }

  /** Data-only summary when no AI provider is reachable. */
  fallback(question: string, real: TrendPoint[]): string {
    if (real.length === 0) {
      return 'There are no real sleeve sessions yet (demo sessions are not used). Record a session with the sleeve and ask again.';
    }
    const last = real[real.length - 1];
    const parts: string[] = [
      `I found ${real.length} real session${real.length > 1 ? 's' : ''}. The latest was ${last.activity} on ${last.date.slice(0, 10)}.`,
    ];
    const describe = (label: string, key: keyof TrendPoint, unit = '') => {
      const vals = real
        .map((p) => p[key])
        .filter((v): v is number => typeof v === 'number');
      if (vals.length < 2) return;
      const half = Math.floor(vals.length / 2);
      const a = vals.slice(0, half).reduce((x, y) => x + y, 0) / half;
      const b =
        vals.slice(half).reduce((x, y) => x + y, 0) / (vals.length - half);
      const ch = a ? ((b - a) / Math.abs(a)) * 100 : 0;
      const dir =
        Math.abs(ch) < 5
          ? 'stayed about the same'
          : ch > 0
            ? `went up ${ch.toFixed(0)}%`
            : `went down ${Math.abs(ch).toFixed(0)}%`;
      parts.push(
        `${label} ${dir} (earlier avg ${a.toFixed(1)}${unit}, recent avg ${b.toFixed(1)}${unit}).`,
      );
    };
    describe('Cadence', 'cadence', ' spm');
    describe('Movement consistency', 'consistency');
    describe('Muscle activity', 'muscleActivity');
    describe('Left/right muscle difference', 'lrMuscleDiff', '%');
    if (last.anomaly)
      parts.push(
        'Your latest session was unusual compared with your normal sessions.',
      );
    parts.push(
      'The AI service is not reachable right now, so this is a plain data summary. Discuss big changes with your coach.',
    );
    return parts.join(' ');
  }
}
