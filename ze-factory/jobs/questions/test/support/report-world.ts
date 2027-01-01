import type { SettledLink } from '../../src/store.ts';
import type { JobPortsKit } from '@better-effect/zf-job-contract/testkit';
import { panic } from '@better-effect/kernel';
import { boardIssue, jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type { BoardIssue, BoardPull, TrackerComment } from '@better-effect/zf-model';
import { fakeGit, sampleIssue, SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import type { DecisionsDone } from '../../src/decisions.ts';
import { sayMorning } from '../../src/morning-report.ts';
import type { SweepLogs } from '../../src/silent-machines.ts';
import type { WaitFacts } from '../../src/waits.ts';
import { QUEUE, LOG, SWEEP, when, ago } from './queue-world.ts';
export const SHA = 'a'.repeat(40);
export const PREVIOUS = 'b'.repeat(40);
export const HEADER = 'MORNING REPORT 2026-12-18 (job questions)';
export const previous = when(
  1,
  24,
  `MORNING REPORT 2026-12-17 (watch)\n<!-- main: ${PREVIOUS} -->`,
);
export function waiting(number: number, over: Partial<WaitFacts> = {}): WaitFacts {
  return {
    number,
    url: '',
    part: 'Questions',
    blocking: 2,
    said: 'Choose',
    title: 'Choose',
    more: [],
    replies: { settled: [] },
    ...over,
  };
}
export function settlement(n: number): SettledLink {
  return {
    at: ago(n / 10),
    url: `https://github.com/o/r/issues/1#issuecomment-${String(n)}`,
    question: String(n),
    issue: 1,
    title: 'Case',
    rule: 'DL-217',
  };
}
interface Setup {
  readonly notes?: readonly TrackerComment[];
  readonly waits?: readonly WaitFacts[];
  readonly issues?: readonly BoardIssue[];
  readonly pulls?: readonly BoardPull[];
  readonly logs?: SweepLogs | null;
  readonly commits?: readonly string[];
  readonly decisions?: Partial<DecisionsDone>;
  readonly stored?: unknown;
}
interface ReportWorld extends JobPortsKit {
  readonly write: () => Promise<string>;
}
export function morning(seed: Setup = {}): ReportWorld {
  const kit = jobPortsKit({
    job: 'questions',
    config: { questionQueue: QUEUE },
    stored: seed.stored,
    issues: [sampleIssue({ number: QUEUE })],
    comments: { [QUEUE]: seed.notes ?? [previous] },
  });
  const git = fakeGit({
    remote: { 'origin/main': SHA },
    logs: { [SAMPLE_MAIN_CLONE]: seed.commits ?? [] },
  });
  const board = {
    issues: seed.issues ?? [
      boardIssue(LOG, [SWEEP], { comments: 50 }),
      boardIssue(QUEUE, [], { comments: 30 }),
    ],
    pulls: seed.pulls ?? [],
  };
  const decisions: DecisionsDone = {
    missing: new Map(),
    answers: new Map(),
    ready: [],
    failed: [],
    unread: [],
    closed: [],
    ...seed.decisions,
  };
  const logs = seed.logs === null ? undefined : (seed.logs ?? { open: LOG, comments: [] });
  const write = async () => {
    const result = await sayMorning(
      { ...kit.ports, git },
      {
        board,
        logs,
        waits: seed.waits ?? [],
        decisions,
        pass: { ...kit.pass, mayGoOn: () => true },
      },
    )({});
    if (result.kind !== 'ok') return panic(result);
    return kit.tracker.commentsOf(QUEUE).at(-1)?.body ?? '';
  };
  return { ...kit, write, git };
}
