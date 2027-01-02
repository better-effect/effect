import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { REVIEW_STATES } from '@better-effect/tools-pick';
import { WAIT_LABEL } from '@better-effect/tools-pick/model';
import type { ItemMarker, ParsedMarker, TraceMarker } from '@better-effect/zf-process-rules';
import { limitCountOf } from '@better-effect/zf-process-rules';
import { tried } from './claim-io.ts';
import type { ClaimPorts } from './claim-io.ts';
import {
  DAY_MS,
  NO_LIMIT,
  isUnsent,
  postedSince,
  skipOf,
  uncountedClassesOf,
  withReadBack,
} from '@better-effect/zf-model';
import type { Skip, TrackerError } from '@better-effect/zf-model';
import { freshComments } from '@better-effect/zf-ports';

export const ESCALATION_HEAD = 'NEEDS-HUMAN escalation';
export const CONFLICT_HEAD = 'NEEDS-HUMAN stage-conflict';
export const ESCALATION_LABEL = WAIT_LABEL;
export const ESCALATION_NOTE = `Remove the label ${ESCALATION_LABEL} when the item may run again.`;
export const ESCALATION_KEY = 'item-escalation';
export const ROUNDS_KEY = 'review-rounds';
const CAUSE_LINES = 10;

export interface EscalationRule {
  readonly runs: number;
  readonly windowMs: number;
  readonly byCause?: boolean;
}

export const DEFAULT_ESCALATION: EscalationRule = Object.freeze({
  runs: 3,
  windowMs: 7 * DAY_MS,
});
export const CAUSE_ESCALATION: EscalationRule = Object.freeze({
  runs: NO_LIMIT,
  windowMs: NO_LIMIT,
  byCause: true,
});
export const DEFAULT_REVIEW_ROUNDS = 5;

export interface EscalationLimits {
  readonly rule: EscalationRule;
  readonly rounds: number;
  readonly invalid: readonly string[];
}

export const DEFAULT_LIMITS: EscalationLimits = Object.freeze({
  rule: DEFAULT_ESCALATION,
  rounds: DEFAULT_REVIEW_ROUNDS,
  invalid: Object.freeze([]),
});

export interface EscalateCheck {
  readonly kind: 'escalate';
  readonly why: string;
  readonly stage: string;
  readonly count: number;
  readonly lines: readonly string[];
}

export function escalationRuleOf(limitsText: string): EscalationRule | undefined {
  const line = limitsText.split('\n').find((each) => each.startsWith(`- \`${ESCALATION_KEY}\`:`));
  const runs = /(\d+) failed/u.exec(line ?? '')?.[1];
  const days = /(\d+) days/u.exec(line ?? '')?.[1];
  if (line === undefined) return CAUSE_ESCALATION;
  if (runs === undefined || days === undefined) return undefined;
  const rule = { runs: Number(runs), windowMs: Number(days) * DAY_MS };
  return rule.runs > 0 && rule.windowMs > 0 ? rule : undefined;
}

export function escalationLimitsOf(limitsText: string): EscalationLimits {
  const rule = escalationRuleOf(limitsText);
  const rounds = limitCountOf(limitsText, ROUNDS_KEY);
  const invalid = [
    ...(rule === undefined ? [ESCALATION_KEY] : []),
    ...(rounds.kind === 'valid' && rounds.value > 0 ? [] : [ROUNDS_KEY]),
  ];
  return {
    rule: rule ?? DEFAULT_ESCALATION,
    rounds: rounds.kind === 'valid' && rounds.value > 0 ? rounds.value : DEFAULT_REVIEW_ROUNDS,
    invalid,
  };
}

function sinceOf(items: readonly ItemMarker[], state: string | undefined): number {
  const head = state === undefined ? ESCALATION_HEAD : `${ESCALATION_HEAD} stage=${state}`;
  const newest = items.findLast(
    (item) =>
      item.key === 'needs-a-person' &&
      (item.firstLine === head || item.firstLine.startsWith(`${head} `)),
  );
  return newest === undefined ? 0 : Date.parse(newest.createdAt);
}

interface Counted {
  readonly at: number;
  readonly key: string;
  readonly cause: string;
  readonly text: string;
}

function traceCounted(marker: TraceMarker, state: string): readonly Counted[] {
  const { failureClass } = marker;
  const uncounted = failureClass !== undefined && uncountedClassesOf().includes(failureClass);
  if (marker.outcome !== 'failed' || marker.stage !== state || uncounted) return [];
  const text = `- ${marker.createdAt} run=${marker.run} failed class=${failureClass ?? 'none'}`;
  const gate = marker.gate === undefined || marker.gate === 'none' ? '' : `:${marker.gate}`;
  const cause = `${failureClass ?? 'none'}${gate}`;
  return [{ at: Date.parse(marker.createdAt), key: marker.run, cause, text }];
}

function countedOf(markers: readonly ParsedMarker[], state: string): readonly Counted[] {
  return markers.flatMap((marker): readonly Counted[] =>
    marker.kind === 'trace' ? traceCounted(marker, state) : [],
  );
}

function progressAt(markers: readonly ParsedMarker[], state: string): number {
  const ends = markers.flatMap((marker) =>
    marker.kind === 'trace' &&
    marker.stage === state &&
    (marker.outcome === 'handed-off' || marker.outcome === 'completed')
      ? [Date.parse(marker.createdAt)]
      : [],
  );
  return Math.max(0, ...ends.filter((at) => !Number.isNaN(at)));
}

function repeatedCauseCheck(input: EscalationInput, since: number): EscalateCheck | undefined {
  const start = Math.max(since, progressAt(input.markers, input.state));
  const fresh = countedOf(input.markers, input.state).filter((each) => each.at > start);
  const unique = [...new Map(fresh.map((each) => [each.key, each])).values()];
  const newest = unique.at(-1);
  const same = unique.filter((each) => each.cause === newest?.cause);
  if (newest === undefined || same.length === 1) return undefined;
  const count = String(same.length);
  return {
    kind: 'escalate',
    why: `the cause ${newest.cause} came back in ${input.state}`,
    stage: input.state,
    count: same.length,
    lines: [
      `${ESCALATION_HEAD} stage=${input.state} runs=${count} cause=${newest.cause}`,
      ...same.slice(-CAUSE_LINES).map((each) => each.text),
    ],
  };
}

function failedRunsCheck(input: EscalationInput, since: number): EscalateCheck | undefined {
  const { rule } = input.limits;
  if (rule.byCause === true) return repeatedCauseCheck(input, since);
  const cutoff = Math.max(since, input.now - rule.windowMs);
  const fresh = countedOf(input.markers, input.state).filter((each) => each.at > cutoff);
  const unique = [...new Map(fresh.map((each) => [each.key, each])).values()];
  if (unique.length < rule.runs) return undefined;
  const days = Math.round(rule.windowMs / DAY_MS);
  const head = `${ESCALATION_HEAD} stage=${input.state} runs=${String(unique.length)} window=${String(days)}d`;
  return {
    kind: 'escalate',
    why: `${String(unique.length)} failed runs in ${input.state}`,
    stage: input.state,
    count: unique.length,
    lines: [head, ...unique.slice(-CAUSE_LINES).map((each) => each.text)],
  };
}

function approvedAtOf(items: readonly ItemMarker[], state: string): number {
  const newest = items.findLast(
    (item) => item.key === 'verdict-approved' && item.fields.get('stage') === state,
  );
  return newest === undefined ? 0 : Date.parse(newest.createdAt);
}

function roundsCheck(input: EscalationInput, since: number): EscalateCheck | undefined {
  const sinceAny = sinceOf(input.items, undefined);
  const start = Math.max(since, approvedAtOf(input.items, input.state));
  const after = input.items.filter((item) => Date.parse(item.createdAt) > start);
  const disputed = input.items.filter((item) => Date.parse(item.createdAt) > sinceAny);
  const verdicts = REVIEW_STATES.includes(input.state)
    ? after.filter(
        (item) =>
          item.key === 'verdict-changes-requested' && item.fields.get('stage') === input.state,
      ).length
    : 0;
  const disputes = disputed.filter((item) => item.key === 'dispute').length;
  const rounds = Math.max(verdicts, disputes);
  if (rounds < input.limits.rounds) return undefined;
  return {
    kind: 'escalate',
    why: `${String(rounds)} review rounds in ${input.state}`,
    stage: input.state,
    count: rounds,
    lines: [`${ESCALATION_HEAD} stage=${input.state} rounds=${String(rounds)}`],
  };
}

export interface EscalationInput {
  readonly markers: readonly ParsedMarker[];
  readonly items: readonly ItemMarker[];
  readonly state: string;
  readonly now: number;
  readonly limits: EscalationLimits;
}

export function escalationCheck(input: EscalationInput): EscalateCheck | undefined {
  const since = sinceOf(input.items, input.state);
  return failedRunsCheck(input, since) ?? roundsCheck(input, since);
}

export function conflictCheck(stages: readonly string[]): EscalateCheck {
  const names = stages.join(',');
  return {
    kind: 'escalate',
    why: `two stage labels: ${stages.join(' ')}`,
    stage: 'none',
    count: stages.length,
    lines: [`${CONFLICT_HEAD} labels=${names}`],
  };
}

export interface OwedNote {
  readonly body: string;
  readonly at: number;
}

export interface Escalation {
  readonly slot: string;
  readonly issue: number;
  readonly check: EscalateCheck;
  readonly owed?: Map<number, OwedNote>;
}

function sendOwedNote(ports: ClaimPorts, issue: number, note: OwedNote): Op<boolean> {
  return op('claim-owed-note')(async (ctx) => {
    const list = () => freshComments(ports.tracker, issue);
    const read = await ctx.use(tried(ports, list, false));
    if (!read.ok) return false;
    if (postedSince(read.value, note.body, note.at) !== undefined) return true;
    const post = () => ports.tracker.postComment(issue, note.body);
    const sent = await ctx.use(tried(ports, post, false));
    return sent.ok || !isUnsent(sent.error);
  });
}

export function sendOwedNotes(ports: ClaimPorts, owed: Map<number, OwedNote>): Op<void> {
  return op('claim-owed-notes')(async (ctx) => {
    for (const [issue, note] of owed) {
      if (await ctx.use(sendOwedNote(ports, issue, note))) owed.delete(issue);
    }
  });
}

export function escalateItem(ports: ClaimPorts, input: Escalation): Op<'escalated' | 'failed'> {
  const { issue, check } = input;
  const body = [...check.lines, ESCALATION_NOTE].join('\n');
  const started = ports.clock.now();
  const landed = (): Op<{ readonly id: number; readonly url: string } | undefined, TrackerError> =>
    op<{ errors: TrackerError }>('escalation-read-back')(async (ctx) => {
      const read = await ctx.use(ports.tracker.comments(issue));
      return postedSince(read, body, started);
    });
  return op('claim-escalate-item')(async (ctx) => {
    const labelled = await ctx.use(
      tried(ports, () => ports.tracker.addLabel(issue, ESCALATION_LABEL)),
    );
    if (!labelled.ok) {
      ports.log.event({
        slot: input.slot,
        event: 'escalation-failed',
        detail: { issue, class: labelled.error.class },
      });
      return 'failed';
    }
    const posted = await ctx.use(
      tried(
        ports,
        () =>
          withReadBack(() => ports.tracker.postComment(issue, body), landed, {
            budgets: ports.retry,
            wait: ports.waitOf,
          }),
        false,
      ),
    );
    if (!posted.ok) {
      if (isUnsent(posted.error)) input.owed?.set(issue, { body, at: started });
      ports.log.event({
        slot: input.slot,
        event: 'escalation-note-failed',
        detail: { issue, class: posted.error.class },
      });
    }
    ports.log.event({
      slot: input.slot,
      event: 'item-escalated',
      detail: { issue, stage: check.stage, count: check.count },
    });
    return 'escalated';
  });
}

export function escalationSkip(ports: ClaimPorts, input: Escalation): Op<Skip> {
  return op('claim-escalation-skip')(async (ctx) => {
    const done = await ctx.use(escalateItem(ports, input));
    return done === 'escalated'
      ? skipOf('wait-owner', `escalated: ${input.check.why}`)
      : skipOf('unknown', 'escalation failed');
  });
}
