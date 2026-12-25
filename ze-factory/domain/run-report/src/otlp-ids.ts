import { createHash } from 'node:crypto';

export interface TraceIDs {
  readonly traceID: string;
  readonly rootID: string;
}

const TRACE_HEX = 32;
const SPAN_HEX = 16;

function hexOf(text: string, length: number): string {
  return createHash('sha256').update(text).digest('hex').slice(0, length);
}

export function runTraceOf(runID: string): TraceIDs {
  return { traceID: hexOf(`run:${runID}`, TRACE_HEX), rootID: hexOf(`root:${runID}`, SPAN_HEX) };
}

export function otherTraceOf(kind: string, key: string): TraceIDs {
  return {
    traceID: hexOf(`${kind}:${key}`, TRACE_HEX),
    rootID: hexOf(`root:${kind}:${key}`, SPAN_HEX),
  };
}

export function childIDOf(traceID: string, key: string): string {
  return hexOf(`${traceID}:${key}`, SPAN_HEX);
}
