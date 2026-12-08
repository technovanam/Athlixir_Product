import { buildInsights } from './insights';

describe('buildInsights', () => {
  it('flags L/R difference with evidence', () => {
    const r = buildInsights(
      {
        symmetry: { rms_mean: { L: 60, R: 45, si_pct: 28.6 } },
        quality: { overall: 0.9 },
      },
      null,
    );
    expect(r.recommendations[0].title).toMatch(/Left and right/);
    expect(r.recommendations[0].evidence).toContain('28.6%');
    expect(r.anomaly.flagged).toBe(false);
  });

  it('warns on poor signal quality', () => {
    const r = buildInsights({ quality: { overall: 0.3 } }, null);
    expect(r.recommendations[0].level).toBe('warning');
  });

  it('marks an anomaly when 2+ measures are far from usual', () => {
    const item = (key: string, z: number) => ({
      key,
      label: key,
      value: 1,
      usual: 1,
      sd: 0,
      z,
      direction: 'higher' as const,
    });
    const r = buildInsights(
      {},
      {
        sessionsCompared: 5,
        minNeeded: 3,
        items: [item('a', 3), item('b', -3), item('c', 0.2)],
      },
    );
    expect(r.anomaly.flagged).toBe(true);
    expect(r.recommendations).toHaveLength(2);
  });
});
