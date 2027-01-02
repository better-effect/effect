import { panic } from '@better-effect/kernel';
import { boardIssue, jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type { JobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type { BoardIssue, BoardPull, TrackerComment } from '@better-effect/zf-model';
import {
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
  fakeTracker,
  sampleIssue,
} from '@better-effect/zf-testkit';
import type { FakeTracker, TrackerSeed } from '@better-effect/zf-testkit';
import { questionsJob } from '../../src/job.ts';
import { said } from './real-waits.ts';

export const HOUR = 3600000;
export const MIN = 60000;
export const QUEUE = 730;
export const REPORT = said(
  99,
  new Date(SAMPLE_TIME).toISOString(),
  'MORNING REPORT 2026-12-18 (job questions)',
);
export const SWEEP = 'kind:sweep-log';
export const LOG = 3050;
export const ago = (h: number): string => new Date(SAMPLE_TIME - h * HOUR).toISOString();
export const at = (h: number): number => Date.parse(ago(h));
export const when = (id: number, h: number, body: string): TrackerComment => said(id, ago(h), body);
export const label = (on: number): { on: string; off: undefined } => ({
  on: ago(on),
  off: undefined,
});
export const red = (
  n = 1,
  extra: readonly string[] = [],
  over: Partial<BoardIssue> = {},
): BoardIssue => boardIssue(n, ['stage:red', ...extra], { updatedAt: ago(5), ...over });
export function pair(
  n: number,
  reason = 'stopped',
  worker = 'octo/mac/w',
  age = 3 - n / 10,
): readonly TrackerComment[] {
  const run = `${worker}@20261218T1000${String(n).padStart(2, '0')}Z`;
  return [
    when(n * 2, age, `CLAIM stage=red worker=${worker} lease-until=${ago(1)} run=${run}`),
    when(
      n * 2 + 1,
      age - 0.01,
      `RELEASED stage=red worker=${worker} lease-until=none reason=${reason} run=${run}`,
    ),
  ];
}
export const drops = (n: number): readonly TrackerComment[] =>
  Array.from({ length: n }, (_, i) => pair(i + 1, i === n - 1 ? 'blocked' : 'stopped')).flat();
export function start(age: number, machine = 'mac', beat = ago(age), id = 1): TrackerComment {
  return when(
    id,
    age,
    `CONTRIBUTE START ${ago(age)} start=octo/${machine}@${String(id)} login=octo machine=${machine} prefix=${machine} slots=${machine}-w:codex:gpt-6-luna beat=${beat}`,
  );
}
interface Seed extends Partial<TrackerSeed> {
  readonly board?: readonly BoardIssue[];
  readonly prs?: readonly BoardPull[];
  readonly old?: string;
  readonly stored?: unknown;
}
export interface QueueWorld {
  readonly kit: JobPortsKit;
  readonly tracker: FakeTracker;
  readonly run: (go?: () => boolean) => Promise<string>;
}
export function queueWorld(seed: Seed = {}, limitsText = ''): QueueWorld {
  const kit = jobPortsKit({ job: 'questions', stored: seed.stored, limitsText });
  const board = seed.board ?? [red()];
  kit.board.issues = board;
  kit.board.pulls = seed.prs ?? [];
  const issues = [
    sampleIssue({ number: QUEUE, body: seed.old ?? '' }),
    ...board.map((issue) => sampleIssue({ ...issue })),
    ...(seed.issues ?? []),
  ];
  const labelTimes =
    seed.labelTimes ??
    Object.fromEntries(
      board.map((i) => [i.number, Object.fromEntries(i.labels.map((l) => [l, label(6)]))]),
    );
  const tracker = fakeTracker(
    {
      login: 'octo',
      repository: SAMPLE_REPOSITORY,
      ...seed,
      issues,
      labelTimes,
      comments: { [QUEUE]: [REPORT], ...seed.comments },
    },
    kit.clock,
  );
  const run = async (go = kit.pass.mayGoOn): Promise<string> => {
    const result = await questionsJob.prepare(
      { ...kit.ports, tracker },
      { ...kit.pass, mayGoOn: go },
    )({});
    if (result.kind !== 'ok' || result.value.kind !== 'done') panic(result);
    return tracker.issueOf(QUEUE)?.body ?? '';
  };
  return { kit, tracker, run };
}
