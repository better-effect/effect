import { describe, expect, it, rstest } from '@rstest/core';
import { CONFIG } from './support/queue-rig.ts';
import { replayRestart } from './support/restart-replay.ts';

const BOUNDS = Object.freeze({ loadPerCore: 1.5, minFreeMemoryPercent: 10 });
const HOST = Object.freeze({ otherLoad: 11, slowdown: 0.8 });
const MEASURED_S = 204;
const REPLAY_LIMIT_MS = 180_000;

rstest.setConfig({ testTimeout: REPLAY_LIMIT_MS });

describe('replay of the 17 minutes after a restart: unit tests generated from this BDD description: Given the 337 heavy jobs of a measured window with their arrival and run times, a machine of 16 cores whose load is 11 plus the jobs that run, and jobs that get slower as more of them run, When the queue serves them, Then with no ownJobLanes the median wait of the short jobs is the measured one within a tenth, and with the value of the repository file it falls by a third and the load per core stays under 2 (HVQ-160), each job starts with either rule, and the repository file holds the value of the replay (HVQ-161)', () => {
  it('[HVQ-160] ownJobLanes cuts the median wait of the short jobs by a third or more, also when each job more slows the others (valid, invalid)', async () => {
    const old = await replayRestart({ ...CONFIG.heavyQueue, shortByCores: BOUNDS }, HOST);
    const now = await replayRestart(CONFIG.heavyQueue, HOST);
    expect(Math.abs(old.medianS - MEASURED_S)).toBeLessThan(MEASURED_S / 10);
    expect(now.medianS).toBeLessThanOrEqual((old.medianS * 2) / 3);
    expect(now.peakLoad).toBeLessThan(2 * 16);
    expect([old.started, now.started]).toStrictEqual([236, 236]);
  });

  it('[HVQ-161] the file of the repository sets the bounds of the measured run and 12 lanes for the own jobs (valid)', () => {
    expect(CONFIG.heavyQueue.shortByCores).toStrictEqual({
      ...BOUNDS,
      ownJobLanes: 12,
      widthEverySeconds: 15,
    });
  });
});
