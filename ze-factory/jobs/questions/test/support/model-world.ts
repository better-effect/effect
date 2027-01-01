import { panic } from '@better-effect/kernel';
import { isRecord, isArray } from '@better-effect/kernel/guards';
import type { JobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type { FakeTracker } from '@better-effect/zf-testkit';
import type { JobPass } from '@better-effect/zf-job-contract';
import { boardIssue, jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type { BoardIssue, TrackerComment } from '@better-effect/zf-model';
import {
  fakeTracker,
  sampleIssue,
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
} from '@better-effect/zf-testkit';
import { questionsJob } from '../../src/job.ts';
import { said } from './real-waits.ts';

export const HOUR = 3600000;
export const WAIT = 'wait:owner';
export const RIGHT = 'route-questions';
export const QUEUE = 730;
export const PAGES = Object.freeze({
  'open-question': 'questions.md',
  'no-question': 'empty.md',
  quorum: 'votes.md',
  enforcement: 'enforce.md',
  cause: 'cause.md',
});
export const ago = (h: number): string => new Date(SAMPLE_TIME - h * HOUR).toISOString();
export const comment = (id: number, body: string, h = 9): TrackerComment => said(id, ago(h), body);
export const ask = (q = 46, h = 9, body = 'which?'): TrackerComment =>
  comment(q, `## Q${String(q)}: ${body}`, h);
export const wait = (n = 1, over: Partial<BoardIssue> = {}): BoardIssue =>
  boardIssue(n, [WAIT], { updatedAt: ago(1), ...over });
export const decide = (n = 1, over: Partial<BoardIssue> = {}): BoardIssue =>
  wait(n, { labels: ['kind:decision', 'stage:decide'], createdAt: ago(24), ...over });

interface Setup {
  readonly reopened?: readonly number[];
  readonly issues?: readonly BoardIssue[];
  readonly comments?: Readonly<Record<number, readonly TrackerComment[]>>;
  readonly rights?: readonly string[];
  readonly pages?: Readonly<Record<string, string>>;
  readonly off?: string;
  readonly stored?: unknown;
  readonly gates?: readonly string[];
  readonly old?: string;
}
export interface Result {
  readonly kind: string;
  readonly summary: string;
  readonly about: string;
  readonly items: readonly Record<string, unknown>[];
  readonly causes: unknown;
}
function questionInput(raw: object, about: string): Result {
  if (!isRecord(raw) || !isArray(raw['items'])) return panic(new Error('missing question items'));
  return {
    kind: 'ask-model',
    summary: '',
    about,
    items: raw['items'].filter(isRecord),
    causes: raw['causes'],
  };
}
interface ModelWorld {
  readonly run: (complete?: boolean, patch?: Partial<JobPass>) => Promise<Result>;
  readonly kit: JobPortsKit;
  readonly tracker: FakeTracker;
  readonly body: () => string;
  readonly change: (n: number, patch: Partial<BoardIssue>) => void;
}
export function modelWorld(over: Setup = {}): ModelWorld {
  const {
    issues = [wait()],
    comments = { 1: [ask()] },
    rights = [RIGHT],
    pages = {
      'open-question': 'questions.md',
      'no-question': 'empty.md',
      quorum: 'votes.md',
      enforcement: 'enforce.md',
    },
  } = over;
  const kit = jobPortsKit({
    job: 'questions',
    rights,
    options: { pages },
    stored: over.stored,
    config: { questionQueue: QUEUE, localGates: { red: [], green: over.gates ?? [] } },
  });
  kit.board.issues = issues;
  const labelTimes = Object.fromEntries(
    issues.map((i) => [i.number, { [WAIT]: { on: ago(9), off: over.off } }]),
  );
  const tracker = fakeTracker(
    {
      login: 'octo',
      reopened: [...(over.reopened ?? [])],
      repository: SAMPLE_REPOSITORY,
      comments,
      labelTimes,
      issues: [
        sampleIssue({ number: QUEUE, body: over.old ?? '' }),
        ...issues.map((i) =>
          sampleIssue({
            ...i,
            url: `https://github.com/${SAMPLE_REPOSITORY}/issues/${String(i.number)}`,
          }),
        ),
      ],
    },
    kit.clock,
  );
  let serial = 0;
  const run = async (complete = true, patch: Partial<JobPass> = {}): Promise<Result> => {
    const runId = `${kit.pass.runId}-${String(++serial)}`;
    const pass = { ...kit.pass, runId, mayGoOn: () => true, ...patch };
    const result = await questionsJob.prepare({ ...kit.ports, tracker }, pass)({});
    if (result.kind !== 'ok') return panic(result);
    if (complete) kit.completed.add(runId);
    const plan = result.value;
    if (plan.kind === 'done')
      return { kind: plan.kind, summary: plan.summary, items: [], about: '', causes: [] };
    const file = plan.inputs.find(
      (input) => input.kind === 'file' && input.name === 'questions.json',
    );
    return file?.kind === 'file' ? questionInput(file.value, file.about) : panic(plan);
  };
  return {
    run,
    kit,
    tracker,
    body: () => tracker.issueOf(QUEUE)?.body ?? '',
    change: (n: number, patch: Partial<BoardIssue>) => {
      kit.board.issues = kit.board.issues.map((i) =>
        i.number === n ? { ...i, updatedAt: ago(-++serial), ...patch } : i,
      );
    },
  };
}
