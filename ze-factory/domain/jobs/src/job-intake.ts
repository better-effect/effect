import { timeout } from '@better-effect/core';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { PRIORITY_ORDER, pickableIn } from '@better-effect/tools-pick';
import { UNSTAGED_EXCLUDED_LABELS } from '@better-effect/zf-claims';
import { isoOf } from '@better-effect/zf-model';
import type { BoardFailure, BoardIssue, DirectorState } from '@better-effect/zf-model';
import { STAGE_PREFIX } from '@better-effect/zf-process-rules';
import type { IntakeLimits } from '@better-effect/zf-process-rules';
import type { BoardSource, Log } from '@better-effect/zf-ports';
import { firstLineOf, oneLineOf } from './intake-text.ts';

export const INTAKE_FILE = 'inputs/intake.json';
export const INTAKE_STAGE = 'plan';
export const CANDIDATE_MAX = 40;
export const UNPRIORITIZED_MAX = 40;
export const TITLE_MAX = 120;
export const LABEL_MAX = 60;
export const LABELS_MAX = 12;
export const READ_LIMIT_MS = 300_000;
export const MISSING_EVENT = 'intake-input-missing';
export const WHY_MAX = 200;

const NOT_PRIORITIZED: readonly string[] = Object.freeze([
  'kind:process-polish',
  'kind:sweep-log',
  'kind:question-queue',
]);

export interface IntakePorts {
  readonly board: BoardSource['board'];
  readonly limits: IntakeLimits | undefined;
}
export interface IntakeCandidate {
  readonly number: number;
  readonly title: string;
  readonly labels: readonly string[];
}
export interface IntakeFile {
  readonly version: 1;
  readonly at: string;
  readonly stage: typeof INTAKE_STAGE;
  readonly pickableInPlan: number;
  readonly limit: number;
  readonly perPass: number;
  readonly perPlanner: number;
  readonly planners: number;
  readonly room: number;
  readonly candidates: readonly IntakeCandidate[];
  readonly candidatesTotal: number;
  readonly unprioritized: readonly number[];
  readonly unprioritizedTotal: number;
}
export interface IntakeBuild {
  readonly at: string;
  readonly issues: readonly BoardIssue[];
  readonly pickableInPlan: number;
  readonly limits: IntakeLimits;
  readonly planners: number;
}
export type IntakeRead =
  | { readonly kind: 'file'; readonly file: IntakeFile }
  | { readonly kind: 'missing'; readonly why: string };
export type IntakeMention = 'none' | 'file' | 'missing';

export function roomOf(pickableInPlan: number, limits: IntakeLimits): number {
  return Math.max(0, Math.min(limits.perPass, limits.limit - pickableInPlan));
}

export function plannersOf(state: DirectorState): number {
  return state.slots.filter((slot) => slot.role === 'worker' && slot.run?.state === 'plan').length;
}

function rankOf(labels: readonly string[]): number {
  const found = PRIORITY_ORDER.findIndex((name) => labels.includes(name));
  return found < 0 ? PRIORITY_ORDER.length : found;
}

function byRank(left: BoardIssue, right: BoardIssue): number {
  const rank = rankOf(left.labels) - rankOf(right.labels);
  if (rank !== 0) return rank;
  const age = left.createdAt.localeCompare(right.createdAt);
  return age === 0 ? left.number - right.number : age;
}

function byAge(left: BoardIssue, right: BoardIssue): number {
  const age = left.createdAt.localeCompare(right.createdAt);
  return age === 0 ? left.number - right.number : age;
}

function isCandidate(issue: BoardIssue): boolean {
  return (
    issue.blockedBy === 0 &&
    !issue.labels.some(
      (label) => label.startsWith(STAGE_PREFIX) || UNSTAGED_EXCLUDED_LABELS.includes(label),
    )
  );
}

function lacksPriority(issue: BoardIssue): boolean {
  return (
    !PRIORITY_ORDER.some((name) => issue.labels.includes(name)) &&
    !NOT_PRIORITIZED.some((name) => issue.labels.includes(name))
  );
}

function candidateOf(issue: BoardIssue): IntakeCandidate {
  return {
    number: issue.number,
    title: oneLineOf(issue.title, TITLE_MAX),
    labels: issue.labels.slice(0, LABELS_MAX).map((label) => oneLineOf(label, LABEL_MAX)),
  };
}

export function intakeFileOf(input: IntakeBuild): IntakeFile {
  const candidates = input.issues.filter(isCandidate).toSorted(byRank);
  const unprioritized = input.issues.filter(lacksPriority).toSorted(byAge);
  return {
    version: 1,
    at: input.at,
    stage: INTAKE_STAGE,
    pickableInPlan: input.pickableInPlan,
    limit: input.limits.limit,
    perPass: input.limits.perPass,
    perPlanner: input.limits.perPlanner,
    planners: input.planners,
    room: roomOf(input.pickableInPlan, input.limits),
    candidates: candidates.slice(0, CANDIDATE_MAX).map(candidateOf),
    candidatesTotal: candidates.length,
    unprioritized: unprioritized.slice(0, UNPRIORITIZED_MAX).map((issue) => issue.number),
    unprioritizedTotal: unprioritized.length,
  };
}

function factsOf(ports: IntakePorts, now: number) {
  return op<{ errors: BoardFailure }>('intake-facts')(async (ctx) => {
    const read = await ctx.use(ports.board(now));
    const pickable = await ctx.use(pickableIn(read.board, read.details, INTAKE_STAGE));
    return { issues: read.board.issues, pickableInPlan: pickable.length };
  });
}

export function readIntake(
  ports: IntakePorts,
  input: { readonly now: number; readonly state: DirectorState },
): Op<IntakeRead> {
  return op('job-read-intake')(async (ctx): Promise<IntakeRead> => {
    const { limits } = ports;
    if (limits === undefined) {
      return { kind: 'missing', why: 'the intake line of the limits file is not valid' };
    }
    const read = await ctx.use(settle(timeout(factsOf(ports, input.now), READ_LIMIT_MS)));
    if (read.kind === 'ok') {
      const at = isoOf(input.now);
      const planners = plannersOf(input.state);
      return { kind: 'file', file: intakeFileOf({ ...read.value, at, limits, planners }) };
    }
    const why =
      read.kind === 'failure'
        ? firstLineOf(read.error.message, WHY_MAX)
        : 'the board read did not end in time';
    return { kind: 'missing', why };
  });
}

export function logMissing(log: Log, why: string): void {
  log.event({ event: MISSING_EVENT, detail: { why } });
}
