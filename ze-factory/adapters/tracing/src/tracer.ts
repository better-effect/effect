import { settleSync } from '@better-effect/kernel';
import type { Op, RunHook } from '@better-effect/kernel';
import { attributesOfSpan } from '@better-effect/zf-model';
import type { RawAttributes } from '@better-effect/zf-model';
import { otherTraceOf, runTraceOf } from '@better-effect/zf-model/trace-ids';
import type { Tracing } from '@better-effect/zf-ports';
import { childFrame, idOf, refOf, rootFrame, spanIDs } from './frames.ts';
import type { Frame, FrameStore, Placed } from './frames.ts';
import { opLabels } from './names.ts';
import type { OpTally } from './op-tally.ts';
import type { SpanSeed, SpanSink } from './span-sink.ts';

export interface TracerParts {
  readonly frames: FrameStore;
  readonly tally: OpTally;
  readonly sink: SpanSink | undefined;
  readonly seed: string;
  readonly sample: number;
  readonly minSpanMs: number;
  readonly now: () => number;
  readonly tick: () => number;
}
export interface Tracer {
  readonly hook: RunHook;
  readonly tracing: Tracing;
  readonly parent: () => string | undefined;
}

type Fault = string | undefined;
interface Ended {
  readonly from: number;
  readonly ms: number;
  readonly fault: Fault;
}

const START = 'director start';
const NO_ATTRIBUTES: RawAttributes = Object.freeze({});
const DEFECT = 'defect';

function errorTypeOf(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown';
}

function factsOf(placed: Placed | undefined): RawAttributes {
  const facts = settleSync(() => placed?.attributes?.() ?? NO_ATTRIBUTES);
  return facts.kind === 'ok' ? facts.value : NO_ATTRIBUTES;
}

export function tracerOf(parts: TracerParts): Tracer {
  const { frames, tally, sink, sample, minSpanMs, now, tick } = parts;
  const labels = opLabels();
  const nextID = spanIDs(parts.seed);
  const startedAt = now();
  let roots = 0;
  const newRoot = (name: string, placed?: Placed): Frame => {
    roots += 1;
    return rootFrame(otherTraceOf(name, `${parts.seed}:${String(roots)}`), sample, placed);
  };
  const start = newRoot('start');
  let starting = true;

  const send = (seed: SpanSeed): void => {
    settleSync(() => {
      sink?.add(seed);
    });
  };
  const note = (frame: Frame, name: string, { from, ms, fault }: Ended): void => {
    const kept = ms >= minSpanMs || fault !== undefined;
    if (sink === undefined || !frame.sampled || !kept) return;
    const { placed, parent, traceID } = frame;
    const link = placed?.link;
    send({
      name: placed?.name ?? name,
      traceID,
      spanID: idOf(frame, nextID),
      parentID: parent === undefined ? undefined : idOf(parent, nextID),
      from,
      to: from + ms,
      attributes: attributesOfSpan({ ...factsOf(placed), 'error.type': fault }),
      failed: fault !== undefined,
      link: link === undefined ? undefined : refOf(link, nextID),
    });
  };

  const taken = new WeakSet<Frame>();
  const enter = (name: string): Frame => {
    const current = frames.current();
    if (current?.placed !== undefined && !taken.has(current)) {
      taken.add(current);
      return current;
    }
    if (current !== undefined) return childFrame(current);
    return starting ? childFrame(start) : newRoot(name);
  };
  const hook: RunHook = async (opName, deps, ctx, next) => {
    const label = labels(opName);
    const at = tick();
    if (!label.spans) {
      try {
        return await next(deps);
      } finally {
        tally.add(label.name, tick() - at);
      }
    }
    const from = now();
    const frame = enter(label.name);
    let fault: Fault = DEFECT;
    try {
      const result = await frames.run(frame, async () => next(deps));
      fault = result.kind === 'failure' ? errorTypeOf(result.error) : undefined;
      return result;
    } finally {
      if (fault === DEFECT && ctx.signal?.aborted === true) fault = undefined;
      const ms = tick() - at;
      tally.add(label.name, ms);
      note(frame, label.name, { from, ms, fault });
    }
  };

  const inFrame =
    <A, E>(make: () => Frame, work: Op<A, E>): Op<A, E> =>
    async (deps, ctx) =>
      frames.run(make(), async () => work(deps, ctx));

  return {
    hook,
    parent: () => {
      const frame = frames.current();
      if (frame === undefined || sink === undefined) return undefined;
      return `00-${frame.traceID}-${idOf(frame, nextID)}-${frame.sampled ? '01' : '00'}`;
    },
    tracing: {
      run: ({ runID, name, attributes }, work) =>
        inFrame(
          () =>
            childFrame(rootFrame(runTraceOf(runID), sample), {
              name,
              attributes: () => attributes,
              link: undefined,
            }),
          work,
        ),
      root: ({ name, inStart, attributes }, work) =>
        inFrame(() => {
          const placed = { name, attributes, link: frames.current() };
          return inStart === true && starting ? childFrame(start, placed) : newRoot(name, placed);
        }, work),
      startEnded: () => {
        if (!starting) return;
        starting = false;
        note(start, START, { from: startedAt, ms: now() - startedAt, fault: undefined });
      },
      runEnded: ({ runID, from, to, attributes, failed }) => {
        const frame = rootFrame(runTraceOf(runID), sample);
        if (sink === undefined || !frame.sampled) return;
        send({
          name: 'run',
          traceID: frame.traceID,
          spanID: idOf(frame, nextID),
          parentID: undefined,
          from,
          to,
          attributes: attributesOfSpan(attributes),
          failed,
          link: undefined,
        });
      },
    },
  };
}
