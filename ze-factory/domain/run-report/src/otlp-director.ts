import { STARTS } from './director-life.ts';
import { detailNumber, detailText } from './events.ts';
import type { ReportEvent } from './events.ts';
import type { HeavyJobFacts } from './heavy-jobs.ts';
import type { RawAttributes } from '@better-effect/zf-model';
import { addHeavyParts, heavyKeyOf, heavySpanOf } from './otlp-heavy.ts';
import { otherTraceOf } from '@better-effect/zf-model/trace-ids';
import { addPlaced, addSteps } from './otlp-steps.ts';
import { traceDraft } from './otlp-trace.ts';
import type { SpanRecord, TraceDraft } from './otlp-trace.ts';
import { callRowsOf, stepRowsOf } from './call-rows.ts';
import type { Span } from './spans.ts';
import { stepsOf } from './run-split.ts';

export interface StartTrace {
  readonly spans: readonly SpanRecord[];
  readonly open: boolean;
}

const FIRST_CLAIM = 'first-claim';
const CALL_MS = 20;
const CALLS_DRAWN = 2000;
const RECOVERED = 'runs-recovered';
const AT_ONCE: readonly string[] = Object.freeze(['claims-held', 'slots-open', 'held-items']);
const AFTER: ReadonlyMap<string, readonly string[]> = new Map([
  [RECOVERED, AT_ONCE],
  [FIRST_CLAIM, [RECOVERED]],
]);
const START_NAMES: ReadonlyMap<string, string> = new Map([
  ...AT_ONCE.map((step): readonly [string, string] => [step, step]),
  [RECOVERED, 'recover'],
  [FIRST_CLAIM, 'walk'],
  ['slots-probed', 'slots-probed'],
  ['board-read', 'board-read'],
]);
type ReportName = ReportEvent['event'];
const PASSES: ReadonlyMap<ReportName, string> = new Map<ReportName, string>([
  ['housekeeping', 'housekeeping'],
  ['pool-made', 'pool make'],
  ['pool-refreshed', 'pool refresh'],
  ['ready-made', 'ready order'],
]);

function addCalls(draft: TraceDraft, life: readonly ReportEvent[], until: number): void {
  const calls = life
    .flatMap(callRowsOf)
    .filter((call) => call.to - call.from >= CALL_MS && call.from < until);
  for (const { kind, from, to } of calls.slice(0, CALLS_DRAWN)) {
    draft.child({ key: `call:${String(from)}:${kind}`, name: kind, from, to });
  }
}

interface Mark extends Span {
  readonly step: string;
  readonly issue: number | undefined;
  readonly exact: number | undefined;
}

function marksOf(life: readonly ReportEvent[]): readonly Mark[] {
  return life.flatMap((event) => {
    const step = detailText(event, 'step');
    const ms = detailNumber(event, 'ms');
    if (event.event !== 'start-timing' || step === undefined || ms === undefined) return [];
    const exact = detailNumber(event, 'from');
    const issue = detailNumber(event, 'issue');
    return [{ step, from: event.at - ms, to: event.at, issue, exact }];
  });
}

function addMarks(draft: TraceDraft, marks: readonly Mark[], began: number): void {
  const endedBy = (steps: readonly string[], at: number): number =>
    Math.max(
      began,
      ...marks.filter((mark) => steps.includes(mark.step) && mark.to <= at).map((mark) => mark.to),
    );
  for (const mark of marks) {
    const { step, to, issue, exact } = mark;
    const name = START_NAMES.get(step);
    if (name === undefined) continue;
    const after = exact === undefined ? AFTER.get(step) : undefined;
    const from = exact ?? (after === undefined ? mark.from : endedBy(after, to));
    const attributes: RawAttributes = { issue, ...(after === undefined ? {} : { approx: true }) };
    draft.child({ key: step, name, from, to, attributes });
  }
}

function startTrace(start: ReportEvent, life: readonly ReportEvent[]): StartTrace {
  const draft = traceDraft(otherTraceOf('start', String(start.at)));
  const marks = marksOf(life);
  const [first] = marks;
  if (first === undefined) return { spans: [], open: true };
  const claimed = marks.find((mark) => mark.step === FIRST_CLAIM);
  if (claimed !== undefined) {
    draft.root({
      from: start.at,
      to: claimed.to,
      name: 'director start',
      attributes: { restart: detailNumber(start, 'restart') },
    });
  }
  draft.child({ key: 'boot', name: 'boot', from: start.at, to: Math.max(start.at, first.from) });
  addMarks(draft, marks, first.from);
  addCalls(draft, life, claimed?.to ?? Math.max(...marks.map((mark) => mark.to)));
  return { spans: draft.spans(), open: claimed === undefined };
}

export function startTraces(events: readonly ReportEvent[]): readonly StartTrace[] {
  const starts = events.flatMap((event, index) =>
    STARTS.includes(event.event) ? [{ event, index }] : [],
  );
  return starts.map(({ event, index }, at) =>
    startTrace(event, events.slice(index + 1, starts[at + 1]?.index)),
  );
}

const TIMED: ReadonlyMap<ReportName, string> = new Map<ReportName, string>([
  ['tick-times', 'loop-tick'],
  ['claim-times', 'loop-claim'],
]);

export function timedTrace(event: ReportEvent): readonly SpanRecord[] {
  const name = TIMED.get(event.event);
  const from = detailNumber(event, 'from');
  if (name === undefined || from === undefined) return [];
  const draft = traceDraft(otherTraceOf(event.event, String(from)));
  const span = { from, to: event.at };
  draft.root({ ...span, name, attributes: { tick: detailNumber(event, 'tick') } });
  addPlaced(draft, { ...span, id: draft.ids.rootID }, stepRowsOf(event), event.event);
  return draft.spans();
}

export function passTrace(event: ReportEvent): readonly SpanRecord[] {
  const name = PASSES.get(event.event);
  const ms = detailNumber(event, 'ms');
  if (name === undefined || ms === undefined) return [];
  const key = `${String(event.at)}:${String(ms)}`;
  const draft = traceDraft(otherTraceOf(event.event, key));
  const span = { from: event.at - ms, to: event.at };
  const attributes = { issue: detailNumber(event, 'issue'), state: detailText(event, 'state') };
  draft.root({ ...span, name, attributes });
  const steps = new Map(
    [...stepsOf(event)].map(([step, spent]) => [`${event.event}:${kebab(step)}`, spent]),
  );
  addSteps(draft, { ...span, id: draft.ids.rootID }, steps, event.event);
  return draft.spans();
}

function kebab(step: string): string {
  return step.replaceAll(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`);
}

export function looseJobTrace(job: HeavyJobFacts): readonly SpanRecord[] {
  if (!job.ended) return [];
  const draft = traceDraft(otherTraceOf('heavy', heavyKeyOf(job)));
  draft.root(heavySpanOf(job));
  addHeavyParts(draft, job, draft.ids.rootID);
  return draft.spans();
}
