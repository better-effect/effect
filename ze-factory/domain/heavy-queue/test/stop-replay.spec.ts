import { describe, expect, it, rstest } from '@rstest/core';
import { CONFIG } from './support/queue-rig.ts';
import { replayStop } from './support/stop-replay.ts';

const MS_PER_MINUTE = 60_000;
const LANES = 4;
const REPLAY_LIMIT_MS = 180_000;

rstest.setConfig({ testTimeout: REPLAY_LIMIT_MS });

describe('a restart with a full queue, replayed on a sample of a measured stop', () => {
  it('[HVQ-206] the work that waited before the stop waits at most half as long after it (valid)', async () => {
    const keepMs = (CONFIG.heavyQueue.keepPlacesMinutes ?? 0) * MS_PER_MINUTE;
    const old = await replayStop(0, LANES);
    const now = await replayStop(keepMs, LANES);
    expect([old.places, now.places]).toStrictEqual([0, 102]);
    expect([old.started, now.started]).toStrictEqual([166, 166]);
    expect(now.back.medianS).toBeLessThanOrEqual(old.back.medianS / 2);
    expect(now.all.meanS).toBeLessThanOrEqual(old.all.meanS * 1.2);
  });
});
