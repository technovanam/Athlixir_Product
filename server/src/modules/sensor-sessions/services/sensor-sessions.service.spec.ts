import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { SensorSessionsService } from './sensor-sessions.service';
import { CreateSensorSessionDto } from '../dto/create-sensor-session.dto';
import { FirebaseService } from '../../../firebase/firebase.service';
import { SleeveCoachService } from './sleeve-coach.service';
import { SleeveAssistantService } from './sleeve-assistant.service';

/**
 * Unit tests for ownership, consent and input checks. Firestore and the
 * ai-engine are mocked; no real Firebase project is used.
 */
describe('SensorSessionsService', () => {
  const OWNER = 'owner-uid';
  const OTHER = 'other-uid';

  function build(opts: {
    sessionDoc?: Record<string, unknown> | null;
    consent?: boolean;
    role?: string;
    linked?: boolean;
  }) {
    const set = jest.fn().mockResolvedValue(undefined);
    const update = jest.fn().mockResolvedValue(undefined);
    const del = jest.fn().mockResolvedValue(undefined);
    const firestore = {
      collection: jest.fn((name: string) => ({
        doc: jest.fn((id?: string) => {
          if (name === 'ml_admins') {
            return {
              get: jest.fn().mockResolvedValue({
                exists: opts.role === 'admin',
                data: () => ({}),
              }),
            };
          }
          if (name === 'athlete_profiles') {
            return {
              get: jest.fn().mockResolvedValue({
                exists: opts.consent !== undefined,
                data: () => ({ consent_accepted: opts.consent }),
              }),
            };
          }
          return {
            id: id ?? 'new-id',
            set,
            update,
            delete: del,
            get: jest.fn().mockResolvedValue({
              exists: !!opts.sessionDoc,
              id: id ?? 'new-id',
              data: () => opts.sessionDoc,
            }),
          };
        }),
      })),
    };
    const coach = {
      isLinked: jest.fn().mockResolvedValue(!!opts.linked),
      displayName: jest.fn().mockResolvedValue('Name'),
    } as unknown as SleeveCoachService;
    const service = new SensorSessionsService(
      { firestore } as unknown as FirebaseService,
      coach,
      {} as unknown as SleeveAssistantService,
    );
    return { service, set, del, update };
  }

  function dto(seconds = 3): CreateSensorSessionDto {
    return {
      activity: 'running',
      muscle: 'gastrocnemius_medial',
      startedAt: new Date().toISOString(),
      durationSec: seconds,
      simulated: true,
      legs: {
        L: {
          emgFs: 1000,
          emg: Array.from({ length: 1000 * seconds }, () => 2048),
          accFs: 200,
          acc: Array.from({ length: 200 * seconds }, () => [0, 0, 1]),
        },
      },
    };
  }

  beforeEach(() => {
    process.env.INTERNAL_API_SECRET = 'test';
    delete process.env.FIREBASE_STORAGE_BUCKET;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ model: 'rule-based-v0', alerts: [] }),
    });
  });

  it('owner can read their session', async () => {
    const { service } = build({
      sessionDoc: { userId: OWNER, status: 'COMPLETED' },
    });
    await expect(service.get('s1', { uid: OWNER })).resolves.toMatchObject({
      id: 's1',
    });
  });

  it("another athlete cannot read someone else's session", async () => {
    const { service } = build({ sessionDoc: { userId: OWNER } });
    await expect(service.get('s1', { uid: OTHER })).rejects.toThrow(
      NotFoundException,
    );
  });

  it("another athlete cannot delete someone else's session", async () => {
    const { service, del } = build({ sessionDoc: { userId: OWNER } });
    await expect(service.remove('s1', { uid: OTHER })).rejects.toThrow(
      NotFoundException,
    );
    expect(del).not.toHaveBeenCalled();
  });

  it('blocks upload without consent', async () => {
    const { service, set } = build({ consent: false });
    await expect(service.create(OWNER, dto())).rejects.toThrow(
      ForbiddenException,
    );
    expect(set).not.toHaveBeenCalled();
  });

  it('stores the session under the uploader uid', async () => {
    const { service, set } = build({ consent: true });
    const res = await service.create(OWNER, dto());
    expect(res.userId).toBe(OWNER);
    expect(res.status).toBe('COMPLETED');
    expect(set).toHaveBeenCalledWith(
      expect.objectContaining({ userId: OWNER }),
    );
  });

  it('marks ANALYSIS_FAILED (not 500) when ai-engine is down', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('down'));
    const { service } = build({ consent: true });
    const res = await service.create(OWNER, dto());
    expect(res.status).toBe('ANALYSIS_FAILED');
  });

  it('rejects a session with no legs', async () => {
    const { service } = build({ consent: true });
    const body = { ...dto(), legs: {} };
    await expect(service.create(OWNER, body)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('a linked coach can read the session', async () => {
    const { service } = build({ sessionDoc: { userId: OWNER }, linked: true });
    await expect(service.get('s1', { uid: OTHER })).resolves.toMatchObject({
      id: 's1',
      viewerIsOwner: false,
    });
  });

  it('a linked coach still cannot delete', async () => {
    const { service, del } = build({
      sessionDoc: { userId: OWNER },
      linked: true,
    });
    await expect(service.remove('s1', { uid: OTHER })).rejects.toThrow(
      NotFoundException,
    );
    expect(del).not.toHaveBeenCalled();
  });

  it('a coach comment is stored with role coach', async () => {
    const { service, update } = build({
      sessionDoc: { userId: OWNER, comments: [] },
      linked: true,
    });
    const c = await service.addComment('s1', { uid: OTHER }, ' Nice work ');
    expect(c).toMatchObject({ role: 'coach', text: 'Nice work' });
    expect(update).toHaveBeenCalled();
  });

  it('an unlinked user cannot comment', async () => {
    const { service } = build({ sessionDoc: { userId: OWNER } });
    await expect(
      service.addComment('s1', { uid: OTHER }, 'hi'),
    ).rejects.toThrow(NotFoundException);
  });

  it('only an ml_admins uid can train (users.role is ignored)', async () => {
    const { service } = build({ role: 'user' });
    await expect(service.train(OWNER)).rejects.toThrow(ForbiddenException);
  });

  it('does not keep ML features in the stored result', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ model: 'rule-based-v0', features: [[1]] }),
    });
    const { service } = build({ consent: true });
    const res = await service.create(OWNER, dto());
    expect(res.result).not.toHaveProperty('features');
  });

  it('rejects malformed accelerometer rows', async () => {
    const { service } = build({ consent: true });
    const body = dto();
    body.legs.L!.acc = [[1, 2]];
    await expect(service.create(OWNER, body)).rejects.toThrow(
      BadRequestException,
    );
  });
});
