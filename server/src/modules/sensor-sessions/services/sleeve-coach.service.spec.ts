import { BadRequestException } from '@nestjs/common';
import { SleeveCoachService } from './sleeve-coach.service';
import { FirebaseService } from '../../../firebase/firebase.service';

describe('SleeveCoachService.linkWithCode', () => {
  function build(code: Record<string, unknown> | null) {
    const set = jest.fn().mockResolvedValue(undefined);
    const del = jest.fn().mockResolvedValue(undefined);
    const firestore = {
      collection: jest.fn(() => ({
        doc: jest.fn(() => ({
          set,
          delete: del,
          get: jest
            .fn()
            .mockResolvedValue({ exists: !!code, data: () => code }),
        })),
      })),
    };
    return {
      svc: new SleeveCoachService({ firestore } as unknown as FirebaseService),
      set,
      del,
    };
  }
  const future = new Date(Date.now() + 60000).toISOString();

  it('links and burns a valid code', async () => {
    const { svc, set, del } = build({ athleteUid: 'ath', expiresAt: future });
    await svc.linkWithCode('coach', 'ABC234');
    expect(set).toHaveBeenCalledWith(
      expect.objectContaining({ athleteUid: 'ath', coachUid: 'coach' }),
    );
    expect(del).toHaveBeenCalled();
  });

  it('rejects an expired code', async () => {
    const { svc } = build({
      athleteUid: 'ath',
      expiresAt: '2000-01-01T00:00:00Z',
    });
    await expect(svc.linkWithCode('coach', 'ABC234')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('rejects linking to yourself', async () => {
    const { svc } = build({ athleteUid: 'me', expiresAt: future });
    await expect(svc.linkWithCode('me', 'ABC234')).rejects.toThrow(
      BadRequestException,
    );
  });
});
