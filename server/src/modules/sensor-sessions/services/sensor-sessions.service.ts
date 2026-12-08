import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { gzipSync } from 'zlib';
import { FirebaseService } from '../../../firebase/firebase.service';
import { getInternalApiSecret } from '../../../auth/guards/internal-auth.guard';
import { getSleevePredictUrl } from '../../../core/config/service-urls.config';
import {
  CreateSensorSessionDto,
  MAX_SESSION_SEC,
  SleeveLegDto,
} from '../dto/create-sensor-session.dto';

export const SENSOR_SESSIONS_COLLECTION = 'sensor_sessions';
const ATHLETE_PROFILES_COLLECTION = 'athlete_profiles';

type Requester = { uid: string };

/** Subset of the ai-engine response used for list summaries. */
interface SleeveResult {
  combined?: Record<string, unknown>;
  alerts?: unknown[];
  quality?: { overall?: number };
  symmetry?: Record<string, { si_pct?: number | null }>;
}

@Injectable()
export class SensorSessionsService {
  private readonly logger = new Logger(SensorSessionsService.name);

  constructor(private readonly firebaseService: FirebaseService) {}

  private get db() {
    return this.firebaseService.firestore;
  }

  /** DPDP: athlete must have accepted data + AI consent in onboarding. */
  private async assertConsent(uid: string): Promise<void> {
    const doc = await this.db
      .collection(ATHLETE_PROFILES_COLLECTION)
      .doc(uid)
      .get();
    if (!doc.exists || doc.data()?.consent_accepted !== true) {
      throw new ForbiddenException(
        'Please accept the data and AI consent in onboarding before saving sensor sessions.',
      );
    }
  }

  private validateLeg(name: string, leg: SleeveLegDto): void {
    const emgSec = leg.emg.length / leg.emgFs;
    const accSec = leg.acc.length / leg.accFs;
    if (emgSec > MAX_SESSION_SEC + 1 || accSec > MAX_SESSION_SEC + 1) {
      throw new BadRequestException(
        `Leg ${name}: sessions are limited to ${MAX_SESSION_SEC} s.`,
      );
    }
    for (const row of leg.acc) {
      if (
        !Array.isArray(row) ||
        row.length !== 3 ||
        !row.every((v) => typeof v === 'number' && Number.isFinite(v))
      ) {
        throw new BadRequestException(
          `Leg ${name}: every acc row must be [x, y, z] numbers.`,
        );
      }
    }
  }

  private async callPredict(
    dto: CreateSensorSessionDto,
  ): Promise<Record<string, unknown>> {
    const secret = getInternalApiSecret();
    if (!secret) throw new Error('INTERNAL_API_SECRET is not configured');
    const res = await fetch(getSleevePredictUrl(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify(dto),
      // Render free instances can take ~60 s to wake up.
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`ai-engine ${res.status}: ${text.slice(0, 300)}`);
    }
    return (await res.json()) as Record<string, unknown>;
  }

  /** Keep raw samples (gzipped) for future model training; best effort. */
  private async storeRaw(
    uid: string,
    id: string,
    dto: CreateSensorSessionDto,
  ): Promise<string | null> {
    if (!process.env.FIREBASE_STORAGE_BUCKET) return null;
    const path = `${SENSOR_SESSIONS_COLLECTION}/${uid}/${id}.json.gz`;
    try {
      await this.firebaseService.storage
        .bucket()
        .file(path)
        .save(gzipSync(Buffer.from(JSON.stringify(dto))), {
          contentType: 'application/gzip',
          resumable: false,
        });
      return path;
    } catch (err) {
      this.logger.warn(`Raw sensor data not stored: ${(err as Error).message}`);
      return null;
    }
  }

  async create(uid: string, dto: CreateSensorSessionDto) {
    const legsPresent = (['L', 'R'] as const).filter((k) => dto.legs?.[k]);
    if (legsPresent.length === 0) {
      throw new BadRequestException('At least one leg (L or R) is required.');
    }
    legsPresent.forEach((k) => this.validateLeg(k, dto.legs[k]!));
    await this.assertConsent(uid);

    const ref = this.db.collection(SENSOR_SESSIONS_COLLECTION).doc();
    const rawPath = await this.storeRaw(uid, ref.id, dto);

    let status = 'COMPLETED';
    let result: Record<string, unknown> | null = null;
    let error: string | null = null;
    try {
      result = await this.callPredict(dto);
    } catch (err) {
      status = 'ANALYSIS_FAILED';
      error =
        'Analysis service unavailable. Your raw data was kept if storage is configured.';
      this.logger.error(`Sleeve predict failed: ${(err as Error).message}`);
    }

    const record = {
      userId: uid,
      activity: dto.activity,
      muscle: dto.muscle,
      startedAt: dto.startedAt,
      durationSec: dto.durationSec,
      simulated: dto.simulated,
      firmwareVersion: dto.firmwareVersion ?? null,
      legsPresent,
      status,
      error,
      result,
      rawPath,
      createdAt: new Date().toISOString(),
    };
    await ref.set(record);
    return { id: ref.id, ...record };
  }

  async list(uid: string) {
    const snap = await this.db
      .collection(SENSOR_SESSIONS_COLLECTION)
      .where('userId', '==', uid)
      .get();
    return snap.docs
      .map((d) => {
        const data = d.data() as {
          activity?: string;
          muscle?: string;
          startedAt?: string;
          durationSec?: number;
          simulated?: boolean;
          legsPresent?: string[];
          status?: string;
          createdAt?: string;
          result?: SleeveResult | null;
        };
        const result = data.result || null;
        return {
          id: d.id,
          activity: data.activity,
          muscle: data.muscle,
          startedAt: data.startedAt,
          durationSec: data.durationSec,
          simulated: data.simulated,
          legsPresent: data.legsPresent,
          status: data.status,
          createdAt: data.createdAt,
          summary: result
            ? {
                combined: result.combined ?? null,
                alertCount: result.alerts?.length ?? 0,
                quality: result.quality?.overall ?? null,
                rmsSymmetryPct: result.symmetry?.rms_mean?.si_pct ?? null,
              }
            : null,
        };
      })
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  async get(id: string, requester: Requester) {
    const doc = await this.db
      .collection(SENSOR_SESSIONS_COLLECTION)
      .doc(id)
      .get();
    // Same response for "missing" and "not yours" so ids can't be probed.
    if (!doc.exists || doc.data()?.userId !== requester.uid) {
      throw new NotFoundException('Sensor session not found');
    }
    return { id: doc.id, ...doc.data() };
  }

  async remove(id: string, requester: Requester) {
    const session = (await this.get(id, requester)) as {
      rawPath?: string | null;
    };
    if (session.rawPath && process.env.FIREBASE_STORAGE_BUCKET) {
      try {
        await this.firebaseService.storage
          .bucket()
          .file(session.rawPath)
          .delete();
      } catch (err) {
        this.logger.warn(`Raw file delete failed: ${(err as Error).message}`);
      }
    }
    await this.db.collection(SENSOR_SESSIONS_COLLECTION).doc(id).delete();
    return { id, deleted: true };
  }
}
