import { DAY_MS, HOUR_MS } from '@better-effect/zf-model';
import type { HealOptions } from './options.ts';
import type { IssueRecord } from './record.ts';
import { WINDOW_MS, isStage } from './runs.ts';
import type { CountedRun } from './runs.ts';

export type HealSign =
  | 'too-many-runs'
  | 'escalation'
  | 'repeated-failure'
  | 'expired-claims'
  | 'two-states'
  | 'two-stage-labels'
  | 'marker-missing'
  | 'label-differs'
  | 'closed-issue-open-pr'
  | 'unknown-stage'
  | 'lone-claim-ref';

export interface IssueFacts extends IssueRecord {
  readonly labelDiffers?: string | undefined;
  readonly labels: readonly string[];
  readonly loneStages: readonly string[];
  readonly old: boolean;
  readonly now: number;
}

export interface SignHit {
  readonly sign: HealSign;
  readonly stage?: string;
  readonly step: number;
  readonly facts: string;
}

export interface GateHit {
  readonly gate: string;
  readonly issues: number;
  readonly step: number;
}

export interface ClaimHit {
  readonly issue: number;
  readonly stage: string;
  readonly since: string;
  readonly head: string;
}

export interface RunLoop {
  readonly stage: string;
  readonly count: number;
}

type Found = Omit<SignHit, 'sign' | 'step'> & { readonly step?: number };
type SignOf = (facts: IssueFacts, options: HealOptions) => Found | undefined;

const STAGE_PREFIX = 'stage:';
const APPROVAL = 'approval';
const FAILED: readonly string[] = Object.freeze(['failed', 'blocked']);
const REPEATS = 3;
const MOVES = 4;
const EXPIRIES = 3;
const LONG_CLAIM_MS = 2 * HOUR_MS;
const HEAD_STILL_MS = HOUR_MS;
const GATE_ISSUES = 3;
const MARKERS_OF: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'plan-review': Object.freeze(['plan-ready', 'verified']),
  'red-review': Object.freeze(['tests-ready', 'dispute-accepted', 'tests-carried']),
  'code-review': Object.freeze(['implementation-ready']),
  merge: Object.freeze(['implementation-ready']),
});

export const stepOf = (count: number): number => 32 - Math.clz32(Math.floor(count));

export const stagesOf = (labels: readonly string[]): readonly string[] =>
  labels
    .filter((label) => label.startsWith(STAGE_PREFIX))
    .map((label) => label.slice(STAGE_PREFIX.length));

const windowRuns = ({ runs, now }: IssueFacts): readonly CountedRun[] =>
  runs.filter((run) => Date.parse(run.at) >= now - WINDOW_MS);

const failedRuns = (facts: IssueFacts): readonly CountedRun[] =>
  windowRuns(facts).filter((run) => FAILED.includes(run.outcome));

function loopIn(runs: readonly CountedRun[], least: number): RunLoop | undefined {
  const counts = new Map<string, number>();
  for (const { stage } of runs) counts.set(stage, (counts.get(stage) ?? 0) + 1);
  const newest = runs.findLast(({ stage }) => (counts.get(stage) ?? 0) >= least);
  return newest && { stage: newest.stage, count: counts.get(newest.stage) ?? 0 };
}

export const runLoopOf = (facts: IssueFacts, options: HealOptions): RunLoop | undefined =>
  loopIn(windowRuns(facts), options.runsInStage + 1);

function movesOf(facts: IssueFacts): ReadonlyMap<string, number> {
  const moves = new Map<string, number>();
  let last: string | undefined;
  for (const { stage } of windowRuns(facts)) {
    if (last !== undefined && last !== stage) {
      moves.set(`${last} ${stage}`, (moves.get(`${last} ${stage}`) ?? 0) + 1);
    }
    last = stage;
  }
  return moves;
}

const twoStates: SignOf = (facts) => {
  const moves = movesOf(facts);
  for (const [pair, count] of moves) {
    const [from = '', to = ''] = pair.split(' ');
    const both = Math.min(count, moves.get(`${to} ${from}`) ?? 0);
    if (both >= MOVES) return { facts: `${from} and ${to}, ${String(both)} times each way` };
  }
  return undefined;
};

export function longClaimOf(facts: IssueFacts): ClaimHit | undefined {
  const { number, labels, claim, newestAt, old: unread, now } = facts;
  if (unread || claim === null || claim.until <= now || claim.head === 'none') return undefined;
  const old = now - Date.parse(claim.since) > LONG_CLAIM_MS;
  const still = now - claim.seenAt >= HEAD_STILL_MS;
  const silent = !(Date.parse(newestAt) > Date.parse(claim.since));
  if (!old || !still || !silent) return undefined;
  return { issue: number, stage: stagesOf(labels)[0] ?? '', since: claim.since, head: claim.head };
}

const SIGNS: Readonly<Record<Exclude<HealSign, 'closed-issue-open-pr' | 'label-differs'>, SignOf>> =
  Object.freeze({
    'too-many-runs': (facts, options) => {
      const loop = runLoopOf(facts, options);
      if (loop === undefined) return undefined;
      const { stage, count } = loop;
      const step = stepOf((count - 1) / options.runsInStage);
      return { stage, step, facts: `${String(count)} runs in ${stage}` };
    },
    escalation: ({ askedAt }) => (askedAt === '' ? undefined : { facts: `asked ${askedAt}` }),
    'repeated-failure': (facts) => {
      const loop = loopIn(failedRuns(facts), REPEATS);
      if (loop === undefined) return undefined;
      return { stage: loop.stage, facts: `${String(loop.count)} failed in ${loop.stage}` };
    },
    'expired-claims': ({ releases, now }) => {
      const count = releases.filter((at) => Date.parse(at) >= now - 7 * DAY_MS).length;
      return count < EXPIRIES ? undefined : { facts: `${String(count)} claims expired` };
    },
    'two-states': twoStates,
    'two-stage-labels': ({ labels }) => {
      const stages = stagesOf(labels).toSorted();
      return stages.length > 1 ? { facts: stages.join(', ') } : undefined;
    },
    'marker-missing': ({ labels, markers, old }) => {
      const [stage = '', ...others] = stagesOf(labels);
      const wanted = MARKERS_OF[stage];
      if (old || others.length > 0 || wanted === undefined) return undefined;
      if (markers.some((key) => wanted.includes(key))) return undefined;
      return { facts: `${stage} has no marker` };
    },
    'unknown-stage': ({ labels }) => {
      const unknown = stagesOf(labels).filter((stage) => !isStage(stage) && stage !== APPROVAL);
      return unknown.length === 0 ? undefined : { facts: unknown.join(', ') };
    },
    'lone-claim-ref': ({ loneStages }) =>
      loneStages.length === 0
        ? undefined
        : { facts: `claim ref with no marker: ${loneStages.join(', ')}` },
  });

const isSign = (name: string): name is keyof typeof SIGNS => Object.hasOwn(SIGNS, name);

export function signsOf(facts: IssueFacts, options: HealOptions): readonly SignHit[] {
  return Object.keys(SIGNS)
    .filter(isSign)
    .flatMap((sign) => {
      const found = SIGNS[sign](facts, options);
      return found === undefined ? [] : [{ sign, step: 1, ...found }];
    });
}

export function gatesOf(all: readonly IssueFacts[]): readonly GateHit[] {
  const issues = new Map<string, Set<number>>();
  for (const facts of all) {
    for (const { gate } of failedRuns(facts)) {
      if (gate !== 'none') issues.set(gate, (issues.get(gate) ?? new Set()).add(facts.number));
    }
  }
  return [...issues].flatMap(([gate, found]) =>
    found.size < GATE_ISSUES
      ? []
      : [{ gate, issues: found.size, step: stepOf(found.size / GATE_ISSUES) }],
  );
}
