import { stepNameOf } from '@better-effect/zf-model';
import type { TraceDraft } from './otlp-trace.ts';
import type { StepRow } from './call-rows.ts';
import type { Span } from './spans.ts';

export interface Holder extends Span {
  readonly id: string;
}

const BESIDE: readonly string[] = Object.freeze(['warm', 'close:session', 'close:check']);
export const BEFORE = 'result-wait';
const FINISH = 'finish';
const EFFECTS = 'finish:effects';
const ORDER = 'order';
const HELD: Readonly<RegExp> = Object.freeze(/^(?:finish|close|effects|order):/u);

function holderOf(step: string, steps: Pick<ReadonlySet<string>, 'has'>): string | undefined {
  if (!HELD.test(step)) return undefined;
  if (step.startsWith('order:')) return steps.has(ORDER) ? ORDER : undefined;
  const wanted = step.startsWith('effects:') ? [EFFECTS, FINISH] : [FINISH];
  return wanted.find((name) => name !== step && steps.has(name));
}

interface Placed {
  readonly span: Span;
  readonly cursor: number;
}

function placed(parent: Holder, cursor: number, step: string, ms: number): Placed {
  if (step === BEFORE) return { span: { from: parent.from - ms, to: parent.from }, cursor };
  const from = Math.max(parent.from, Math.min(cursor, parent.to - ms));
  const span = { from, to: from + ms };
  return { span, cursor: BESIDE.includes(step) ? cursor : span.to };
}

export function addSteps(
  draft: TraceDraft,
  holder: Holder,
  steps: ReadonlyMap<string, number>,
  key: string,
): void {
  const place = (parent: Holder, held: string | undefined): void => {
    const own = [...steps].filter(([step, ms]) => holderOf(step, steps) === held && ms > 0);
    let cursor = parent.from;
    for (const [step, ms] of own) {
      const name = stepNameOf(step);
      if (name === undefined) continue;
      const at = placed(parent, cursor, step, ms);
      ({ cursor } = at);
      const id = draft.child({
        ...at.span,
        key: `${key}:${step}`,
        ...(step === BEFORE ? {} : { parentID: parent.id }),
        name,
        attributes: { approx: true },
      });
      if (step === FINISH || step === EFFECTS) place({ ...at.span, id }, step);
    }
  };
  place(holder, undefined);
}

export function addPlaced(
  draft: TraceDraft,
  holder: Holder,
  rows: readonly StepRow[],
  key: string,
): void {
  const names = new Set(rows.map((row) => row.step));
  const drawn: (Holder & { readonly step: string })[] = [];
  const outerFirst = rows.toSorted((a, b) => (a.from === b.from ? b.to - a.to : a.from - b.from));
  for (const { step, from, to } of outerFirst) {
    const name = stepNameOf(step);
    if (name === undefined || to <= from) continue;
    const held = holderOf(step, names);
    const parent = drawn.findLast((each) => each.step === held && each.to >= to) ?? holder;
    const id = draft.child({
      from,
      to,
      key: `${key}:${step}`,
      ...(step === BEFORE ? {} : { parentID: parent.id }),
      name,
    });
    drawn.push({ step, from, to, id });
  }
}
