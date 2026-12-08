import { SleeveAssistantService, TrendPoint } from './sleeve-assistant.service';

const pt = (i: number, simulated = false): TrendPoint => ({
  date: `2026-11-1${i}T06:00:00Z`,
  activity: 'running',
  simulated,
  durationSec: 60,
  rpe: 5,
  cadence: 160 + i,
  muscleActivity: 50,
  medianFreq: 90,
  mdfSlope: -1,
  peakImpact: 7,
  consistency: 85,
  lrMuscleDiff: 10,
  lrImpactDiff: 4,
  quality: 0.9,
  anomaly: false,
});

describe('SleeveAssistantService', () => {
  beforeEach(() => {
    process.env.INTERNAL_API_SECRET = 'x';
  });

  it('uses the ATHLIXIR model (no external LLM)', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          answer: 'A',
          intent: 'progress',
          confidence: 0.5,
          model: 'athlixir-intent-v1',
          sessionsUsed: 2,
        }),
    });
    const r = await new SleeveAssistantService().answer(
      'Am I improving?',
      'Me',
      [pt(1), pt(2)],
      null,
    );
    expect(r.source).toBe('athlixir-intent-v1');
    const calls = (global.fetch as jest.Mock).mock.calls as [string][];
    expect(calls[0][0]).toMatch(/\/api\/sleeve\/assistant$/);
  });

  it('falls back to a data summary when the engine is down', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('down'));
    const r = await new SleeveAssistantService().answer(
      'q',
      'Me',
      [pt(1), pt(2), pt(3, true)],
      null,
    );
    expect(r.source).toBe('rules');
    expect(r.answer).toContain('2 real sessions');
  });
});
