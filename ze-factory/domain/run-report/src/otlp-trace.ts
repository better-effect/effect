import { attributesOfSpan } from '@better-effect/zf-model';
import type { RawAttributes, SpanAttributes } from '@better-effect/zf-model';
import { childIDOf } from '@better-effect/zf-model/trace-ids';
import type { TraceIDs } from '@better-effect/zf-model/trace-ids';
import type { Span } from './spans.ts';

export interface SpanRecord extends Span {
  readonly traceID: string;
  readonly spanID: string;
  readonly parentID: string | undefined;
  readonly name: string;
  readonly attributes: SpanAttributes;
  readonly failed: boolean;
}
export interface SpanInput extends Span {
  readonly name: string;
  readonly attributes?: RawAttributes;
  readonly failed?: boolean;
}
export interface ChildInput extends SpanInput {
  readonly key: string;
  readonly parentID?: string;
}
export interface TraceDraft {
  readonly ids: TraceIDs;
  readonly root: (input: SpanInput) => void;
  readonly child: (input: ChildInput) => string;
  readonly spans: () => readonly SpanRecord[];
}

function recordOf(input: SpanInput): Omit<SpanRecord, 'traceID' | 'spanID' | 'parentID'> {
  const from = Math.round(input.from);
  return {
    name: input.name,
    from,
    to: Math.max(from, Math.round(input.to)),
    attributes: attributesOfSpan(input.attributes ?? {}),
    failed: input.failed === true,
  };
}

export function traceDraft(ids: TraceIDs): TraceDraft {
  const { traceID, rootID } = ids;
  const spans: SpanRecord[] = [];
  const seen = new Map<string, number>();
  return {
    ids,
    root: (input) => {
      spans.push({ traceID, spanID: rootID, parentID: undefined, ...recordOf(input) });
    },
    child: (input) => {
      const count = seen.get(input.key) ?? 0;
      seen.set(input.key, count + 1);
      const key = count === 0 ? input.key : `${input.key}#${String(count)}`;
      const spanID = childIDOf(traceID, key);
      spans.push({ traceID, spanID, parentID: input.parentID ?? rootID, ...recordOf(input) });
      return spanID;
    },
    spans: () => [...spans],
  };
}
