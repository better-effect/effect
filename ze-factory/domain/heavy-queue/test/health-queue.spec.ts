import { describe, expect, it, rstest } from '@rstest/core';
import { panic, run } from '@better-effect/kernel';
import { QUEUE_WINDOW } from './fixtures/queue-window.ts';
import { CONFIG, POLL, rigOf } from './support/queue-rig.ts';
import type { QueueConfig } from './support/queue-rig.ts';

interface Job {
  readonly gate: string;
  readonly gapMs: number;
  readonly runMs: number;
}

interface Wait {
  readonly gate: string;
  readonly ms: number;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const INCIDENT_WAIT_MS = 227_500;
const REPLAY_LIMIT_MS = 120_000;
const WINDOW_LIMIT_MS = 120 * MINUTE;
const SHORT_GATES: readonly string[] = ['clean-room', 'vocabulary'];
const BEHIND_LONG: QueueConfig = {
  ...CONFIG.heavyQueue,
  longGates: [...CONFIG.heavyQueue.longGates, ...SHORT_GATES],
};
const NEVER = (): boolean => false;

function secondsOf(text: string | undefined): number {
  const value = Number(text);
  return Number.isFinite(value) ? value * SECOND : panic(new Error(`no seconds: ${String(text)}`));
}

function jobsOf(line: string): readonly Job[] {
  return line.split(' ').map((word) => {
    const [gate = '', gap, ran] = word.split(':');
    return { gate, gapMs: secondsOf(gap), runMs: secondsOf(ran) };
  });
}

async function waitsOf(config: QueueConfig, lines: readonly string[]): Promise<readonly Wait[]> {
  const { clock, queue, pause, sleeping } = rigOf(config);
  const waits: Wait[] = [];
  const slotRun = async (line: string, at: number): Promise<void> => {
    const sequence = {};
    for (const { gate, gapMs, runMs } of jobsOf(line)) {
      await pause(gapMs);
      const kind = gate === 'prepare' ? 'prepare' : 'gate';
      const request = { kind, slot: `slot-${String(at)}`, issue: at, label: gate } as const;
      const ran = await run(
        queue.run(
          kind === 'prepare' ? request : { ...request, gate, sequence },
          NEVER,
          sleeping(runMs),
        ),
      );
      if (ran.kind === 'ok' && ran.value.kind === 'ran') waits.push({ gate, ms: ran.value.waitMs });
    }
  };
  const all = lines.map(async (line, at) => slotRun(line, at + 1));
  const jobs = lines.flatMap((line) => jobsOf(line)).length;
  for (let spent = 0; spent < WINDOW_LIMIT_MS && waits.length < jobs; spent += POLL) {
    await clock.advance(POLL);
  }
  await Promise.all(all);
  return waits;
}

function longestOf(waits: readonly Wait[], gates: readonly string[]): number {
  return Math.max(0, ...waits.filter(({ gate }) => gates.includes(gate)).map(({ ms }) => ms));
}

rstest.setConfig({ testTimeout: REPLAY_LIMIT_MS });

describe('health of the heavy queue: unit tests generated from this BDD description: Given the 208 heavy jobs that 21 slots queued in 26 minutes of 2026-12-24, with the time between two jobs of a slot and the run time of each job, When the queue serves them again, Then with the config of the repository no short gate waits longer than one minute behind long jobs, the same jobs hold a gate of five seconds for more than three minutes when the short gates stand in the group of the long ones, a queue with no other job starts the gate at once, and a second replay of the same jobs gives the same waits, because no job sleeps on the clock of the machine (HLB-30 to HLB-33)', () => {
  it('[HLB-30] with the config of the repository no clean room and no vocabulary gate of the window waits longer than 60 seconds (valid)', async () => {
    const waits = await waitsOf(CONFIG.heavyQueue, QUEUE_WINDOW);
    expect(waits.filter(({ gate }) => SHORT_GATES.includes(gate))).toHaveLength(30);
    expect(longestOf(waits, SHORT_GATES)).toBeLessThanOrEqual(MINUTE);
  });

  it('[HLB-31] the replay shows the incident: a short gate that stands in the group of the long ones waits 227.5 seconds, which is longer than 3 minutes (invalid)', async () => {
    const waits = await waitsOf(BEHIND_LONG, QUEUE_WINDOW);
    expect(longestOf(waits, SHORT_GATES)).toBe(INCIDENT_WAIT_MS);
    expect(longestOf(waits, SHORT_GATES)).toBeGreaterThan(3 * MINUTE);
  });

  it('[HLB-32] a short gate that is alone in the queue starts within one second (exceptional)', async () => {
    const waits = await waitsOf(CONFIG.heavyQueue, ['clean-room:0:5']);
    expect(waits).toHaveLength(1);
    expect(longestOf(waits, SHORT_GATES)).toBeLessThanOrEqual(SECOND);
  });

  it('[HLB-33] two replays of the window give the same wait for each job (valid)', async () => {
    const first = await waitsOf(BEHIND_LONG, QUEUE_WINDOW);
    expect(await waitsOf(BEHIND_LONG, QUEUE_WINDOW)).toStrictEqual(first);
  });
});
