import { computeBaseline, ResultLike } from './baseline';

const r = (cad: number, rms: number): ResultLike => ({
  combined: { cadence_spm: cad },
  legs: { L: { emg: { rms_mean: rms }, acc: { peak_impact_g: 8 } } },
});

describe('computeBaseline', () => {
  it('needs 3 earlier sessions', () => {
    const b = computeBaseline(r(170, 50), [r(170, 50), r(171, 52)]);
    expect(b.items).toHaveLength(0);
    expect(b.sessionsCompared).toBe(2);
  });

  it('flags a clearly higher value and keeps normal ones as usual', () => {
    const hist = [r(170, 50), r(172, 51), r(168, 49), r(171, 50)];
    const b = computeBaseline(r(171, 80), hist);
    const emg = b.items.find((i) => i.key === 'emg_rms')!;
    const cad = b.items.find((i) => i.key === 'cadence')!;
    expect(emg.direction).toBe('higher');
    expect(cad.direction).toBe('usual');
  });
});
