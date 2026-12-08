import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { FirebaseService } from '../../../firebase/firebase.service';

/**
 * One-time data clean-up requested by the product owner (2026-12-08):
 *  1. Delete test analysis records whose id starts with "test-" or
 *     "validation-test-" (plus their per-analysis docs in the result collections).
 *  2. Delete demo (simulated) sleeve sessions, their raw files and features.
 *  3. Allow demo@athlixir.com to train the sleeve ML model (ml_admins).
 * It runs once: a marker document in `ops_migrations` records what was done,
 * and later boots skip it. It never blocks start-up.
 */
export const CLEANUP_ID = '2026-12-08-sleeve-cleanup';
const TEST_ID = /^(test-|validation-test-)/;
const ANALYSIS_CHILD_COLLECTIONS = [
  'metrics',
  'scores',
  'injury_risks',
  'recommendations',
  'reports',
  'benchmark_results',
];
const ADMIN_EMAIL = 'demo@athlixir.com';

@Injectable()
export class DataCleanupService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DataCleanupService.name);

  constructor(private readonly firebaseService: FirebaseService) {}

  onApplicationBootstrap() {
    if (
      process.env.NODE_ENV === 'test' ||
      process.env.DISABLE_DATA_CLEANUP === 'true'
    )
      return;
    void this.run().catch((err: Error) =>
      this.logger.error(`Data clean-up failed: ${err.message}`),
    );
  }

  async run() {
    const db = this.firebaseService.firestore;
    const marker = db.collection('ops_migrations').doc(CLEANUP_ID);
    if ((await marker.get()).exists) return null;

    // 1. Test analysis records
    const analyses = await db.collection('analyses').get();
    const testIds = analyses.docs
      .map((d) => d.id)
      .filter((id) => TEST_ID.test(id));
    for (const id of testIds) {
      for (const c of ANALYSIS_CHILD_COLLECTIONS) {
        await db.collection(c).doc(id).delete();
      }
      await db.collection('analyses').doc(id).delete();
    }

    // 2. Demo sleeve sessions
    const demo = await db
      .collection('sensor_sessions')
      .where('simulated', '==', true)
      .get();
    const bucketOn = !!process.env.FIREBASE_STORAGE_BUCKET;
    for (const d of demo.docs) {
      const raw = (d.data() as { rawPath?: string | null }).rawPath;
      if (raw && bucketOn) {
        try {
          await this.firebaseService.storage.bucket().file(raw).delete();
        } catch {
          /* file may already be gone */
        }
      }
      await db.collection('sensor_features').doc(d.id).delete();
      await d.ref.delete();
    }

    // 3. ML admin
    let adminUid: string | null = null;
    try {
      adminUid = (await this.firebaseService.auth.getUserByEmail(ADMIN_EMAIL))
        .uid;
      await db
        .collection('ml_admins')
        .doc(adminUid)
        .set({ email: ADMIN_EMAIL, addedAt: new Date().toISOString() });
    } catch (err) {
      this.logger.warn(`ML admin not set: ${(err as Error).message}`);
    }

    const summary = {
      ranAt: new Date().toISOString(),
      deletedTestAnalyses: testIds,
      deletedDemoSleeveSessions: demo.docs.map((d) => d.id),
      mlAdminUid: adminUid,
    };
    await marker.set(summary);
    this.logger.log(
      `Data clean-up done: ${testIds.length} test analyses, ${demo.size} demo sleeve sessions deleted; ML admin ${adminUid ?? 'not set'}.`,
    );
    return summary;
  }
}
