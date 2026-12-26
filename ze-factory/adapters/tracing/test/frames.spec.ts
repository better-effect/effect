import { runTraceOf } from '@better-effect/zf-model/trace-ids';
import { describe, expect, it } from '@rstest/core';
import { frameStore } from '../src/frame-store.ts';
import { childFrame, idOf, refOf, rootFrame, sampledTrace, spanIDs } from '../src/frames.ts';

const IDS = runTraceOf('o/m/w1@20261224T100000Z');

describe('the frames of the spans: unit tests generated from this BDD description: Given the ids of a trace, When frames are made, Then a child has the trace of its parent and an id of its own that is made once, a trace is kept or left out as a whole, and the current frame follows the async work and ends with it', () => {
  it('[TRFR-01] a child has the trace of its parent and one id (valid)', () => {
    const next = spanIDs('0123456789abcdef');
    const root = rootFrame(IDS, 1);
    const child = childFrame(root);
    expect(refOf(root, next)).toStrictEqual({ traceID: IDS.traceID, spanID: IDS.rootID });
    expect(idOf(child, next)).toBe('0123456700000001');
    expect(idOf(child, next)).toBe('0123456700000001');
    expect(next()).toBe('0123456700000002');
    expect(child.parent).toBe(root);
  });

  it('[TRFR-02] a sample of 0 leaves every trace out and a sample of 1 keeps every one (invalid)', () => {
    expect([
      sampledTrace(IDS.traceID, 0),
      sampledTrace('f'.repeat(32), 1),
      sampledTrace('0'.repeat(32), 0.1),
      sampledTrace('f'.repeat(32), 0.9),
    ]).toStrictEqual([false, true, true, false]);
    expect(childFrame(rootFrame(IDS, 0)).sampled).toBe(false);
  });

  it('[TRFR-03] the current frame is the one of the async work, also behind an await and a throw (exceptional)', async () => {
    const store = frameStore();
    const frame = rootFrame(IDS, 1);
    const seen = await store.run(frame, async () => {
      await Promise.resolve();
      return store.current();
    });
    expect(seen).toBe(frame);
    await expect(store.run(frame, async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(store.current()).toBeUndefined();
  });
});
