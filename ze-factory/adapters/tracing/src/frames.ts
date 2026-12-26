import type { RawAttributes } from '@better-effect/zf-model';
import type { TraceIDs } from '@better-effect/zf-model/trace-ids';
import type { SpanRef } from './span-sink.ts';

export interface Frame {
  readonly traceID: string;
  readonly sampled: boolean;
  readonly parent: Frame | undefined;
  id: string | undefined;
  placed: Placed | undefined;
}
export interface Placed {
  readonly name: string;
  readonly attributes: (() => RawAttributes) | undefined;
  readonly link: Frame | undefined;
}
export interface FrameStore {
  readonly current: () => Frame | undefined;
  readonly run: <T>(frame: Frame, work: () => T) => T;
}

const ID_HALF = 8;
const HEX = 16;
const COUNT_WRAP = 0xff_ff_ff_ff;
const SAMPLE_SPACE = 0x1_00_00_00_00;

export function spanIDs(seed: string): () => string {
  let count = 0;
  const head = seed.slice(0, ID_HALF);
  return () => {
    count = count >= COUNT_WRAP ? 1 : count + 1;
    return `${head}${count.toString(HEX).padStart(ID_HALF, '0')}`;
  };
}

export function sampledTrace(traceID: string, sample: number): boolean {
  return Number.parseInt(traceID.slice(0, ID_HALF), HEX) < sample * SAMPLE_SPACE;
}

export function idOf(frame: Frame, nextID: () => string): string {
  frame.id ??= nextID();
  return frame.id;
}

export function refOf(frame: Frame, nextID: () => string): SpanRef {
  return { traceID: frame.traceID, spanID: idOf(frame, nextID) };
}

export function rootFrame(ids: TraceIDs, sample: number, placed?: Placed): Frame {
  return {
    traceID: ids.traceID,
    sampled: sampledTrace(ids.traceID, sample),
    parent: undefined,
    id: ids.rootID,
    placed,
  };
}

export function childFrame(parent: Frame, placed?: Placed): Frame {
  return { traceID: parent.traceID, sampled: parent.sampled, parent, id: undefined, placed };
}
