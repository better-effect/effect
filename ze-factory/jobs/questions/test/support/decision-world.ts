import type { JobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type { PassPlan } from '@better-effect/zf-job-contract';
import type { DecisionsDone } from '../../src/decisions.ts';
import { ok, panic } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { boardIssue, jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import type { BoardIssue, IssueSnapshot, TrackerComment } from '@better-effect/zf-model';
import type { TrackerPort } from '@better-effect/zf-ports';
import { SAMPLE_REPOSITORY, sampleIssue } from '@better-effect/zf-testkit';
import { closeDecisions } from '../../src/decisions.ts';
import { questionsJob } from '../../src/job.ts';
export const N = 3427;
const url = (n: number) => `https://github.com/${SAMPLE_REPOSITORY}/issues/${String(n)}`;
export const LABEL = 'kind:decision';
export const TITLE = 'Owner decision Q440 (DL-519): the rule';
export const ANSWER = 'ANSWER Q440 (owner, 15 Dec 09:47 Prague): A. Recorded as DL-519.';
export const LINE = 'Enforced by #900';
export const FIRST = 'This decision is answered, recorded and enforced: DL-519, #900.';
export function note(id: number, body: string, trusted = true): TrackerComment {
  const at = new Date(Date.UTC(2026, 11, 15, 12, 0, id)).toISOString();
  return {
    id,
    createdAt: at,
    updatedAt: at,
    author: 'octo',
    trusted,
    url: `${url(N)}#issuecomment-${String(id)}`,
    body,
  };
}
export const answer = note(20, ANSWER);
export const enforced = note(30, LINE);
const base = [answer, enforced];
export const issue = boardIssue(N, [LABEL], {
  title: 'Q440: which rule?',
  updatedAt: enforced.updatedAt,
});
export const standing = { open: true, trusted: true, reopened: false, author: 'octo' };
async function get<A, E>(source: Op<A, E>): Promise<A> {
  const result = await source({});
  return result.kind === 'ok' ? result.value : panic(result);
}
interface Setup {
  readonly board?: Partial<BoardIssue>;
  readonly comments?: readonly TrackerComment[];
  readonly noRight?: boolean;
  readonly noTarget?: boolean;
  readonly pull?: boolean;
  readonly stored?: unknown;
  readonly extra?: boolean;
  readonly change?: Partial<IssueSnapshot>;
  readonly cached?: boolean;
  readonly reopened?: boolean;
}
interface DecisionWorld {
  readonly kit: JobPortsKit;
  readonly tracker: JobPortsKit['tracker'];
  readonly run: (mayGoOn?: () => boolean) => Promise<DecisionsDone>;
  readonly whole: () => Promise<PassPlan>;
  readonly writes: () => readonly string[];
}
export function decisionWorld(over: Setup = {}): DecisionWorld {
  const row = { ...issue, ...over.board };
  const labels = [LABEL];
  const target = sampleIssue({
    number: 900,
    url: over.pull === true ? url(900).replace('/issues/', '/pull/') : url(900),
    state: 'closed',
  });
  const more = boardIssue(99, labels, { updatedAt: answer.updatedAt });
  const kit = jobPortsKit({
    job: 'questions',
    config: { questionQueue: 730 },
    rights: over.noRight === true ? [] : ['close-decision'],
    stored: over.stored,
    issues: [
      sampleIssue({ number: 730 }),
      sampleIssue({ ...row, url: url(N), ...over.change }),
      sampleIssue({ ...more, url: url(99) }),
      ...(over.noTarget === true ? [] : [target]),
    ],
    comments: {
      730: [note(99, 'MORNING REPORT 2026-12-18 (job questions)')],
      [N]: over.comments ?? base,
    },
  });
  const { tracker, board } = kit;
  board.issues = over.extra === true ? [row, more] : [row];
  const live: TrackerPort = {
    ...tracker,
    issueStanding:
      over.reopened === true
        ? () => async () => Promise.resolve(ok({ ...standing, reopened: true }))
        : tracker.issueStanding,
  };
  const may = {
    ...tracker,
    comments: () => async () => Promise.resolve(ok(base)),
    issueStanding: () => async () => Promise.resolve(ok(standing)),
    issue: () => async () => Promise.resolve(ok(sampleIssue({ ...row, url: url(N) }))),
  };
  const ports = { ...kit.ports, tracker: over.cached === true ? { ...live, may } : live };
  const run = async (mayGoOn = kit.pass.mayGoOn) =>
    get(closeDecisions(ports, { ...kit.pass, mayGoOn }, board));
  const whole = async () => get(questionsJob.prepare(ports, kit.pass));
  const writes = () =>
    tracker.calls
      .filter((c) => c.method === 'postComment' || c.method === 'closeIssue')
      .map((c) => c.method);
  return { kit, tracker, run, whole, writes };
}
