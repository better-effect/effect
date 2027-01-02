import { isoOf } from '@better-effect/zf-model';
import type { PullCheck, PullSnapshot } from '@better-effect/zf-model';
import { SAMPLE_REPOSITORY } from '@better-effect/zf-testkit';
import { pathsOf, pullFactsOf, requeueProblem } from '../../src/requeue-problem.ts';
import type { RequeueFacts, RequeueSetting, RequeueValues } from '../../src/requeue-problem.ts';
import {
  CAUSE,
  MERGED_AT,
  REMOVED_AT,
  approvedPull,
  commentOf,
  ejected,
  linkText,
  patchOf,
  sha,
  verdictText,
} from './main-care-rig.ts';

export const MERGED = Date.parse(MERGED_AT);
export const NOW = MERGED + 7_200_000;
export const MINUTE = 60_000;

type Values = Omit<RequeueValues, 'checks' | 'mergeState' | 'paths' | 'pull'>;

interface Over extends Partial<Values>, Partial<RequeueSetting> {
  readonly pull?: PullSnapshot;
  readonly diff?: string;
}

type PullChange = Required<Pick<Over, 'pull'>>;

const known = <A>(value: A) => ({ kind: 'known', value }) as const;

const usual = (): Values & RequeueSetting & { pull: PullSnapshot; diff: string } => ({
  pull: approvedPull(70),
  diff: patchOf(['src/other.ts']),
  repairedAt: MERGED,
  openCauses: [],
  issue: { number: 7, state: 'open', labels: ['stage:merge', 'priority:P2'] },
  blockers: [],
  claimRefs: [],
  queue: ejected(70),
  pullComments: [commentOf(1, linkText(CAUSE, REMOVED_AT))],
  issueComments: [commentOf(2, verdictText(sha(70)))],
  threads: 0,
  decision: '',
  causes: [CAUSE],
  now: NOW,
  repository: SAMPLE_REPOSITORY,
  personMerges: ['^ai-sdlc/'],
});

export function facts(over: Over = {}): RequeueFacts {
  const all = { ...usual(), ...over };
  return {
    ...pullFactsOf(known(all.pull)),
    paths: pathsOf(all.diff),
    repairedAt: known(all.repairedAt),
    openCauses: known(all.openCauses),
    issue: known(all.issue),
    blockers: known(all.blockers),
    claimRefs: known(all.claimRefs),
    queue: known(all.queue),
    pullComments: known(all.pullComments),
    issueComments: known(all.issueComments),
    threads: known(all.threads),
    decision: known(all.decision),
  };
}

export const setting = (over: Over = {}): RequeueSetting => ({ ...usual(), ...over });

export const problem = (over: Over): string | undefined =>
  requeueProblem(facts(over), setting(over));

export const pull = (over: Partial<PullSnapshot>): PullChange => ({ pull: approvedPull(70, over) });

export const labels = (...names: readonly string[]): Pick<Values, 'issue'> => ({
  issue: { number: 7, state: 'open', labels: [...names] },
});

export const claimText = (stage: string, until: number, id = 'r1'): string =>
  `CLAIM worker=cloud/w-1 stage=${stage} lease-until=${isoOf(until)} run=${id}`;

export const releasedText = (stage: string, reason: string, id = 'r1'): string =>
  `RELEASED worker=cloud/w-1 stage=${stage} lease-until=${isoOf(NOW)} reason=${reason} run=${id}`;

export const said = (
  ...bodies: readonly (readonly [body: string, at: number, trusted?: boolean])[]
): Pick<Values, 'issueComments'> => ({
  issueComments: [
    commentOf(2, verdictText(sha(70))),
    ...bodies.map(([body, at, trusted], index) => commentOf(10 + index, body, trusted, isoOf(at))),
  ],
});

export const reviews = (...bodies: readonly string[]): Pick<Values, 'issueComments'> => ({
  issueComments: bodies.map((body, index) =>
    commentOf(10 + index, body, true, isoOf(MERGED + index * 1000)),
  ),
});

export const check = (name: string, status: string): PullCheck => ({
  name,
  status,
  link: '',
  runId: null,
});

export const checks = (verdict: string | undefined, other = 'success'): PullChange =>
  pull({
    checks: [
      ...(verdict === undefined ? [] : [check('review/verdict', verdict)]),
      check('unit', other),
    ],
  });

export const removedAt = (time: number): Pick<Values, 'queue' | 'pullComments'> => {
  const at = isoOf(time);
  return { queue: ejected(70, at), pullComments: [commentOf(1, linkText(CAUSE, at))] };
};

export const change = (from: string, to: string, word = 'rename'): string =>
  `diff --git a/${from} b/${to}\nsimilarity index 90%\n${word} from ${from}\n${word} to ${to}`;
