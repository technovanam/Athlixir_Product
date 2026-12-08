import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomInt } from 'crypto';
import { FirebaseService } from '../../../firebase/firebase.service';

/**
 * Athlete-controlled sharing with coaches. The athlete creates a one-time
 * code (valid 24 h); a coach enters it to get read access to that athlete's
 * sleeve sessions. The athlete can revoke any coach at any time.
 * Both collections are backend-only (default-deny in Firestore rules).
 */
export const SHARE_CODES_COLLECTION = 'sleeve_share_codes';
export const COACH_LINKS_COLLECTION = 'sleeve_coach_links';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
const CODE_TTL_MS = 24 * 60 * 60 * 1000;

export const linkId = (athleteUid: string, coachUid: string) =>
  `${athleteUid}_${coachUid}`;

@Injectable()
export class SleeveCoachService {
  constructor(private readonly firebaseService: FirebaseService) {}

  private get db() {
    return this.firebaseService.firestore;
  }

  async displayName(uid: string): Promise<string> {
    try {
      const [p, u] = await Promise.all([
        this.db.collection('athlete_profiles').doc(uid).get(),
        this.db.collection('users').doc(uid).get(),
      ]);
      const pd = (p.data() || {}) as { full_name?: string };
      const ud = (u.data() || {}) as {
        name?: string;
        username?: string;
        email?: string;
      };
      return pd.full_name || ud.name || ud.username || ud.email || 'Athlete';
    } catch {
      return 'Athlete';
    }
  }

  async isLinked(athleteUid: string, coachUid: string): Promise<boolean> {
    if (athleteUid === coachUid) return false;
    const doc = await this.db
      .collection(COACH_LINKS_COLLECTION)
      .doc(linkId(athleteUid, coachUid))
      .get();
    return doc.exists;
  }

  async assertLinked(athleteUid: string, coachUid: string): Promise<void> {
    if (!(await this.isLinked(athleteUid, coachUid))) {
      throw new NotFoundException('Athlete not found');
    }
  }

  async createShareCode(athleteUid: string) {
    let code = '';
    for (let i = 0; i < 6; i++)
      code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    const expiresAt = new Date(Date.now() + CODE_TTL_MS).toISOString();
    await this.db
      .collection(SHARE_CODES_COLLECTION)
      .doc(code)
      .set({ athleteUid, expiresAt, createdAt: new Date().toISOString() });
    return { code, expiresAt };
  }

  async linkWithCode(coachUid: string, code: string) {
    const ref = this.db.collection(SHARE_CODES_COLLECTION).doc(code);
    const doc = await ref.get();
    const data = doc.data() as
      | { athleteUid?: string; expiresAt?: string }
      | undefined;
    if (
      !doc.exists ||
      !data?.athleteUid ||
      !data.expiresAt ||
      data.expiresAt < new Date().toISOString()
    ) {
      throw new BadRequestException(
        'This code is wrong or has expired. Ask the athlete for a new one.',
      );
    }
    if (data.athleteUid === coachUid) {
      throw new BadRequestException('You cannot link to yourself.');
    }
    await this.db
      .collection(COACH_LINKS_COLLECTION)
      .doc(linkId(data.athleteUid, coachUid))
      .set({
        athleteUid: data.athleteUid,
        coachUid,
        createdAt: new Date().toISOString(),
      });
    await ref.delete(); // one-time use
    return {
      athleteUid: data.athleteUid,
      name: await this.displayName(data.athleteUid),
    };
  }

  async myCoaches(athleteUid: string) {
    const snap = await this.db
      .collection(COACH_LINKS_COLLECTION)
      .where('athleteUid', '==', athleteUid)
      .get();
    return Promise.all(
      snap.docs.map(async (d) => {
        const l = d.data() as { coachUid: string; createdAt?: string };
        return {
          coachUid: l.coachUid,
          name: await this.displayName(l.coachUid),
          since: l.createdAt ?? null,
        };
      }),
    );
  }

  async revoke(athleteUid: string, coachUid: string) {
    await this.db
      .collection(COACH_LINKS_COLLECTION)
      .doc(linkId(athleteUid, coachUid))
      .delete();
    return { revoked: true };
  }

  async athleteUidsFor(coachUid: string): Promise<string[]> {
    const snap = await this.db
      .collection(COACH_LINKS_COLLECTION)
      .where('coachUid', '==', coachUid)
      .get();
    return snap.docs.map(
      (d) => (d.data() as { athleteUid: string }).athleteUid,
    );
  }
}
