import { describe, expect, it, rstest } from '@rstest/core';
import { CONFIG } from './support/queue-rig.ts';
import { replayStop } from './support/stop-replay.ts';

const MS_PER_MINUTE = 60_000;
const LANES = 8;
const REPLAY_LIMIT_MS = 180_000;

rstest.setConfig({ testTimeout: REPLAY_LIMIT_MS });

describe('replay of a stop with a full queue and of the next start: unit tests generated from this BDD description: Given the 186 short jobs that waited at a measured resume stop and the 510 short jobs of the 20 minutes after it, When the next queue gets the places of the stop, Then the median wait of the work that comes back falls by half or more, each job still starts, and the mean wait of all jobs grows by a fifth at most, because an order saves no work (HVQ-206)', () => {
  it('[HVQ-206] the work that waited before the stop waits at most half as long after it (valid)', async () => {
    const keepMs = (CONFIG.heavyQueue.keepPlacesMinutes ?? 0) * MS_PER_MINUTE;
    const old = await replayStop(0, LANES);
    const now = await replayStop(keepMs, LANES);
    expect([old.places, now.places]).toStrictEqual([0, 186]);
    expect([old.started, now.started]).toStrictEqual([510, 510]);
    expect(now.back.medianS).toBeLessThanOrEqual(old.back.medianS / 2);
    expect(now.all.meanS).toBeLessThanOrEqual(old.all.meanS * 1.2);
  });
});
