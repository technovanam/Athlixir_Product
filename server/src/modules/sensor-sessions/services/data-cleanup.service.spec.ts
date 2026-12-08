import { DataCleanupService } from './data-cleanup.service';
import { FirebaseService } from '../../../firebase/firebase.service';

describe('DataCleanupService', () => {
  function build(markerExists: boolean) {
    const deleted: string[] = [];
    const sets: string[] = [];
    const doc = (c: string, id: string) => ({
      id,
      get: jest.fn().mockResolvedValue({
        exists: c === 'ops_migrations' ? markerExists : true,
      }),
      delete: jest.fn(() => {
        deleted.push(`${c}/${id}`);
        return Promise.resolve();
      }),
      set: jest.fn(() => {
        sets.push(`${c}/${id}`);
        return Promise.resolve();
      }),
    });
    const analyses = ['real-1', 'test-123', 'validation-test-001'].map(
      (id) => ({ id }),
    );
    const demoDoc = {
      id: 'demo-1',
      data: () => ({ rawPath: null }),
      ref: doc('sensor_sessions', 'demo-1'),
    };
    const firestore = {
      collection: (c: string) => ({
        doc: (id: string) => doc(c, id),
        get: () => Promise.resolve({ docs: c === 'analyses' ? analyses : [] }),
        where: (f: string, op: string, v: unknown) => ({
          get: () =>
            Promise.resolve(
              f === 'simulated' && v === true
                ? { docs: [demoDoc], size: 1 }
                : { docs: [], size: 0 },
            ),
        }),
      }),
    };
    const auth = {
      getUserByEmail: jest.fn().mockResolvedValue({ uid: 'demo-uid' }),
    };
    const svc = new DataCleanupService({
      firestore,
      auth,
    } as unknown as FirebaseService);
    return { svc, deleted, sets };
  }

  it('deletes only test analyses and demo sessions, sets admin, writes marker', async () => {
    const { svc, deleted, sets } = build(false);
    const s = await svc.run();
    expect(s?.deletedTestAnalyses).toEqual(['test-123', 'validation-test-001']);
    expect(deleted).toContain('analyses/test-123');
    expect(deleted).toContain('metrics/validation-test-001');
    expect(deleted).not.toContain('analyses/real-1');
    expect(deleted).toContain('sensor_sessions/demo-1');
    expect(sets).toContain('ml_admins/demo-uid');
    expect(sets.some((x) => x.startsWith('ops_migrations/'))).toBe(true);
  });

  it('does nothing when it already ran', async () => {
    const { svc, deleted } = build(true);
    expect(await svc.run()).toBeNull();
    expect(deleted).toHaveLength(0);
  });
});
