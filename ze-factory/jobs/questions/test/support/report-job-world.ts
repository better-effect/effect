import type { JobPortsKit } from '@better-effect/zf-job-contract/testkit';
import { panic } from '@better-effect/kernel';
import { boardIssue, boardPull, jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import { fakeTracker, sampleIssue, samplePull, SAMPLE_REPOSITORY } from '@better-effect/zf-testkit';
import type { TrackerSeed } from '@better-effect/zf-testkit';
import type { BoardIssue, TrackerComment } from '@better-effect/zf-model';
import { questionsJob } from '../../src/job.ts';
import { ago, QUEUE, LOG, SWEEP, label } from './queue-world.ts';
import { SHA } from './report-world.ts';
interface JobSeed {
  readonly board?: readonly BoardIssue[];
  readonly stored?: unknown;
  readonly notes?: readonly TrackerComment[];
  readonly tracker?: Partial<TrackerSeed>;
  readonly on?: number;
  readonly rights?: readonly string[];
  readonly merge?: string;
}
interface JobWorld extends JobPortsKit {
  readonly write: (mayGoOn?: () => boolean) => Promise<string>;
  readonly reports: () => readonly TrackerComment[];
}
export function reportJob(seed: JobSeed = {}): JobWorld {
  const kit = jobPortsKit({
    job: 'questions',
    config: { questionQueue: QUEUE },
    stored: seed.stored,
    rights: seed.rights ?? [],
  });
  const issues = seed.board ?? [
    boardIssue(1, ['wait:owner'], { updatedAt: ago(1), blocking: 4 }),
    boardIssue(LOG, [SWEEP], { comments: 45 }),
    boardIssue(QUEUE, [], { comments: 44 }),
  ];
  kit.board.issues = issues;
  if (seed.merge !== undefined) kit.board.pulls = [boardPull(50, 1)];
  const tracker = fakeTracker(
    {
      login: 'octo',
      repository: SAMPLE_REPOSITORY,
      issues: issues.map((i) => sampleIssue({ ...i })),
      comments: { 1: seed.notes ?? [] },
      labelTimes: { 1: { 'wait:owner': label(seed.on ?? 9) } },
      pulls: [
        samplePull(50, {
          branch: 'issue-1',
          headSha: SHA,
          mergeable: 'true',
          mergeState: seed.merge ?? 'clean',
        }),
      ],
      ...seed.tracker,
    },
    kit.clock,
  );
  const reports = () =>
    tracker.commentsOf(QUEUE).filter((c) => c.body.startsWith('MORNING REPORT'));
  const write = async (mayGoOn = () => true) => {
    const result = await questionsJob.prepare(
      { ...kit.ports, tracker },
      { ...kit.pass, mayGoOn },
    )({});
    if (result.kind !== 'ok') return panic(result);
    return reports().at(-1)?.body ?? '';
  };
  return { ...kit, tracker, write, reports };
}
