import { issueIn, textIn } from './activity.ts';
import { detailNumber, detailText } from './events.ts';
import type { ReportEvent } from './events.ts';
import { wordOr } from '@better-effect/zf-model';
import { addHeavyParts, heavyKeyOf, heavySpanOf } from './otlp-heavy.ts';
import { runTraceOf } from '@better-effect/zf-model/trace-ids';
import { addPlaced, addSteps, BEFORE } from './otlp-steps.ts';
import type { Holder } from './otlp-steps.ts';
import { traceDraft } from './otlp-trace.ts';
import type { SpanInput, SpanRecord, TraceDraft } from './otlp-trace.ts';
import type { JoinedRun } from './run-join.ts';
import { operationsOf, splitRun } from './run-split.ts';
import type { Operation, SplitRun } from './run-split.ts';
import { outcomeOf } from './runs.ts';

export interface RunTrace {
  readonly spans: readonly SpanRecord[];
  readonly open: boolean;
}

const SLACK_MS = 50;
const INSIDE_ORDER = 'order:';
const TAIL_STEPS: readonly string[] = Object.freeze(['scratches', 'usage', 'post']);

function endOf(run: JoinedRun): ReportEvent | undefined {
  return run.end ?? run.events.findLast((event) => event.event === 'pass-ended');
}

function rootOf(run: JoinedRun, end: ReportEvent, parts: SplitRun): SpanInput {
  const state =
    textIn(run.events, 'state') ?? run.events.find((each) => each.state !== undefined)?.state;
  const outcome = outcomeOf(
    { outcome: detailText(end, 'outcome') ?? 'other', cause: detailText(end, 'cause') },
    detailText(end, 'reason'),
  );
  return {
    from: run.from,
    to: end === run.end ? run.to : end.at,
    name: `run ${wordOr(state, 'unknown')}`,
    attributes: {
      'run.id': run.runID,
      slot: run.slot,
      issue: issueIn(run.events),
      state,
      harness: textIn(run.events, 'harness'),
      model: textIn(run.events, 'model'),
      kind: detailText(end, 'job'),
      outcome,
      rounds: parts.rounds,
      'gate.rounds': parts.gateRounds,
    },
    failed: outcome === 'failed',
  };
}

function freshSteps(
  { from, steps }: Operation,
  earlier: Operation | undefined,
): ReadonlyMap<string, number> {
  const waited = steps.get(BEFORE);
  if (waited === undefined || earlier === undefined || from - waited >= earlier.to) return steps;
  return new Map([...steps].filter(([step]) => step !== BEFORE));
}

function addOperations(draft: TraceDraft, run: JoinedRun): readonly Holder[] {
  const operations = operationsOf(run.events);
  const [first] = operations;
  if (first !== undefined && first.from > run.from) {
    const to = first.from;
    draft.child({ key: 'claim', name: 'claim', from: run.from, to, attributes: { approx: true } });
  }
  return operations.map((operation, index) => {
    const { from, to } = operation;
    const steps = freshSteps(operation, operations[index - 1]);
    const key = `op:${String(to)}`;
    const name = steps.has('order') ? 'prepare' : 'turn';
    const holder = { from, to, id: draft.child({ key, name, from, to }) };
    if (operation.placed.length === 0) addSteps(draft, holder, steps, key);
    else {
      const fresh = operation.placed.filter(
        (row) => steps.has(row.step) || row.step.startsWith(INSIDE_ORDER),
      );
      addPlaced(draft, holder, fresh, key);
    }
    return holder;
  });
}

function insideOf(holders: readonly Holder[], from: number, to: number): string | undefined {
  return holders
    .filter((each) => each.from <= from + SLACK_MS && each.to >= to - SLACK_MS)
    .toSorted((a, b) => a.to - a.from - (b.to - b.from))[0]?.id;
}

function spanOfEvent(event: ReportEvent): SpanInput | undefined {
  const lasted = (key: string): Pick<SpanInput, 'from' | 'to'> => ({
    from: event.at - Math.max(0, detailNumber(event, key) ?? 0),
    to: event.at,
  });
  const gate = detailText(event, 'gate');
  switch (event.event) {
    case 'gate-ran': {
      const status = detailText(event, 'result');
      const name = `gate ${wordOr(gate, 'other')}`;
      return { ...lasted('ms'), name, attributes: { gate, status }, failed: status === 'failed' };
    }
    case 'gate-remote-ended': {
      return { ...lasted('waitMs'), name: 'gate-remote', attributes: { gate } };
    }
    case 'run-recovered': {
      const kind = detailText(event, 'kind');
      return { ...lasted('ms'), name: 'recover', attributes: { kind } };
    }
    default: {
      return undefined;
    }
  }
}

function addEvents(
  draft: TraceDraft,
  run: JoinedRun,
  operations: readonly Holder[],
): readonly Holder[] {
  const found = run.events.flatMap((event) => {
    const span = spanOfEvent(event);
    if (span === undefined) return [];
    const parentID = insideOf(operations, span.from, span.to);
    const key = `${event.event}:${String(event.at)}:${span.name}`;
    const id = draft.child({ ...span, key, ...(parentID === undefined ? {} : { parentID }) });
    return [{ from: span.from, to: span.to, id }];
  });
  return [...operations, ...found];
}

function addTail(draft: TraceDraft, run: JoinedRun): void {
  const ended = run.events.findLast((event) => event.event === 'tail-ended');
  if (ended === undefined) return;
  const span = { from: ended.at - (detailNumber(ended, 'totalMs') ?? 0), to: ended.at };
  const id = draft.child({ ...span, key: 'tail', name: 'tail' });
  const steps = TAIL_STEPS.map((step): readonly [string, number] => [
    `tail:${step}`,
    detailNumber(ended, `${step}Ms`) ?? 0,
  ]);
  addSteps(draft, { ...span, id }, new Map(steps), 'tail');
}

export function runTraceSpans(run: JoinedRun): RunTrace {
  const draft = traceDraft(runTraceOf(run.runID));
  const parts = splitRun(run);
  const end = endOf(run);
  if (end !== undefined) draft.root(rootOf(run, end, parts));
  const holders = addEvents(draft, run, addOperations(draft, run));
  for (const turn of parts.modelSpans) {
    if (end === undefined && turn.to >= run.to) continue;
    const attributes = { approx: true };
    draft.child({ ...turn, key: `turn:${String(turn.from)}`, name: 'session turn', attributes });
  }
  for (const job of parts.jobs) {
    if (!job.ended) continue;
    const span = heavySpanOf(job);
    const parentID = insideOf(holders, span.from, span.to) ?? draft.ids.rootID;
    const id = draft.child({ ...span, key: `heavy:${heavyKeyOf(job)}`, parentID });
    addHeavyParts(draft, job, id);
  }
  addTail(draft, run);
  return { spans: draft.spans(), open: end === undefined };
}
