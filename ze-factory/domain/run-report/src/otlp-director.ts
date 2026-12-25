import { STARTS } from './director-life.ts';
import { detailNumber, detailText } from './events.ts';
import type { ReportEvent } from './events.ts';
import type { HeavyJobFacts } from './heavy-jobs.ts';
import type { RawAttributes } from './otlp-attributes.ts';
import { addHeavyParts, heavyKeyOf, heavySpanOf } from './otlp-heavy.ts';
import { otherTraceOf } from './otlp-ids.ts';
import { addSteps } from './otlp-steps.ts';
import { traceDraft } from './otlp-trace.ts';
import type { SpanRecord } from './otlp-trace.ts';
import { stepsOf } from './run-split.ts';

export interface StartTrace {
  readonly spans: readonly SpanRecord[];
  readonly open: boolean;
}

const FIRST_CLAIM = 'first-claim';
const RECOVERED = 'runs-recovered';
const AT_ONCE: readonly string[] = Object.freeze(['claims-held', 'slots-open', 'held-items']);
const START_NAMES: ReadonlyMap<string, string> = new Map([
  ...AT_ONCE.map((step): readonly [string, string] => [step, step]),
  [RECOVERED, 'recover'],
  [FIRST_CLAIM, 'walk'],
]);
const PASSES: ReadonlyMap<string, string> = new Map([
  ['housekeeping', 'housekeeping'],
  ['pool-made', 'pool make'],
  ['pool-refreshed', 'pool refresh'],
  ['ready-made', 'ready order'],
]);

function startTrace(start: ReportEvent, life: readonly ReportEvent[]): StartTrace {
  const draft = traceDraft(otherTraceOf('start', String(start.at)));
  const marks = life.flatMap((event) => {
    const step = detailText(event, 'step');
    const ms = detailNumber(event, 'ms');
    if (event.event !== 'start-timing' || step === undefined || ms === undefined) return [];
    return [{ step, from: event.at - ms, to: event.at, issue: detailNumber(event, 'issue') }];
  });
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
  const endedBy = (steps: readonly string[], at: number): number =>
    Math.max(
      first.from,
      ...marks.filter((mark) => steps.includes(mark.step) && mark.to <= at).map((mark) => mark.to),
    );
  for (const mark of marks) {
    const name = START_NAMES.get(mark.step);
    if (name === undefined) continue;
    const { step, to, issue } = mark;
    const after = { [RECOVERED]: AT_ONCE, [FIRST_CLAIM]: [RECOVERED] }[step];
    const from = after === undefined ? mark.from : endedBy(after, to);
    const attributes: RawAttributes = { issue, ...(after === undefined ? {} : { approx: true }) };
    draft.child({ key: step, name, from, to, attributes });
  }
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
