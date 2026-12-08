import { Injectable, Logger } from '@nestjs/common';
import { ClaudeService } from '../../ai-insights/claude.service';
import { GeminiService } from '../../ai-insights/gemini.service';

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

const SYSTEM_PROMPT = `You are the ATHLIXIR Sleeve performance assistant for athletes and coaches.
Answer ONLY from the JSON session data provided. Rules:
- Quote the numbers you used (evidence) and the dates or session count.
- If the data needed is missing, say so plainly. Never invent values.
- The sleeve has ONE EMG channel per leg (raw sensor units, not calibrated) and an accelerometer (no gyroscope).
  It cannot measure muscle coordination, co-contraction, joint angles, range of motion or rotation. Say so if asked.
- "Fatigue" here means fatigue-related EMG signs (median frequency falling), not a direct fatigue measurement.
- No medical advice, diagnosis or injury prediction. Suggest discussing notable changes with a coach.
- Keep it short: 3-6 sentences, simple English (many users are not native speakers).`;

@Injectable()
export class SleeveAssistantService {
  private readonly logger = new Logger(SleeveAssistantService.name);

  constructor(
    private readonly claude: ClaudeService,
    private readonly gemini: GeminiService,
  ) {}

  async answer(
    question: string,
    who: string,
    points: TrendPoint[],
    latest: unknown,
  ) {
    const real = points.filter((p) => !p.simulated).slice(-15);
    const context = {
      athlete: who,
      today: new Date().toISOString().slice(0, 10),
      realSessionCount: points.filter((p) => !p.simulated).length,
      simulatedSessionCount: points.filter((p) => p.simulated).length,
      sessions: real,
      latestSessionDetail: latest,
    };
    const user = `Question: ${question}\n\nData (JSON):\n${JSON.stringify(context)}`;
    for (const [name, call] of [
      ['Claude', () => this.claude.generateCompletion(SYSTEM_PROMPT, user)],
      [
        'Gemini',
        () => this.gemini.generateCompletion(SYSTEM_PROMPT, user, false),
      ],
    ] as const) {
      try {
        const text = (await call()).trim();
        if (text)
          return { answer: text, source: name, sessionsUsed: real.length };
      } catch (err) {
        this.logger.warn(`${name} assistant failed: ${(err as Error).message}`);
      }
    }
    return {
      answer: this.fallback(question, real),
      source: 'rules',
      sessionsUsed: real.length,
    };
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
