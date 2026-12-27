import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import { recover } from '../src/recover.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import { orElse } from '../src/transform.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { ErrorOf, Op } from '../../kernel/src/types.ts';
import { unreachable } from '../../kernel/src/unreachable.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { expectEqual } from '../../kernel/test/support/expect-type.ts';
import { flush, settledPlain, spy, throwNow, untilAborted } from '../../kernel/test/support/ops.ts';

const failureIn = <A, E>(outcome: Result<A, E>): E =>
  outcome.kind === 'failure'
    ? outcome.error
    : unreachable(`expected a failure outcome, got ${outcome.kind}`);

const legacyTagged = (tag: string): { readonly _tag: string } => ({ _tag: tag });

const returns = <A>(value: A): Op<A> => op('returns')(async () => Promise.resolve(value));
const failsWith = <E>(error: E): Op<never, E> =>
  op<{ errors: E }>('failsWith')(({ fail }) => fail(error));
const throws = (thrown: Error): Op<never> => op('throws')(async () => Promise.reject(thrown));

class FailA extends NamedError('FailA')<{ n: number }> {}
class FailB extends NamedError('FailB')<{ n: number }> {}
class NotFound extends NamedError('NotFound')<{ resource: string }> {}

interface InheritedTag {
  name: string;
}

type Anything =
  | FailA
  | FailB
  | { code: number }
  | string
  | number
  | null
  | undefined
  | { name: number }
  | { _tag: string };

describe('core/recover', () => {
  it('[new] a function a handler returns is the value and is never run', async () => {
    const source: Op<never, FailA> = failsWith(new FailA({ n: 1 }));
    const fn = spy<[], string>(() => 'never');
    const viaFunction = recover(source, { FailA: () => fn.fn });
    expect(await run(viaFunction, {})).toStrictEqual({ kind: 'ok', value: fn.fn });
    expect(fn.calls).toHaveLength(0);
    const viaValue = recover(source, { FailA: () => ({ plain: true }) });
    expect(await run(viaValue, {})).toStrictEqual({
      kind: 'ok',
      value: { plain: true },
    });
  });

  const unmatched: readonly (readonly [string, Anything])[] = [
    ['FailB', new FailB({ n: 1 })],
    ['a plain object, no tag', { code: 7 }],
    ['a plain string', 'plain string'],
    ['null', null],
    ['undefined', undefined],
    ['a number', 42],
    ['a tag that is not a string', { name: 123 }],
    ['the old _tag discriminant', legacyTagged('FailA')],
  ];
  for (const [label, failure] of unmatched) {
    it(`[B-Effect-coreconc01-81] a failure that no handler matches passes through unchanged (${label})`, async () => {
      const handler = spy<[FailA], number>(() => 1);
      const source: Op<never, Anything> = failsWith(failure);
      const result = await run(recover(source, { FailA: handler.fn }), {});
      expect(result.kind).toBe('failure');
      expect(Object.is(failureIn(result), failure)).toBe(true);
      expect(handler.calls).toHaveLength(0);
    });
  }

  const inheritedTags: readonly InheritedTag['name'][] = [
    'toString',
    'constructor',
    'hasOwnProperty',
    '__proto__',
  ];
  for (const tag of inheritedTags) {
    it(`[B-Effect-coreconc01-81] a tag equal to an inherited key is not a handler hit (${tag})`, async () => {
      const handler = spy<[FailA | InheritedTag], number>(() => 1);
      const failure: InheritedTag = { name: tag };
      const source: Op<never, FailA | InheritedTag> = failsWith(failure);
      const result = await run(recover(source, { FailA: handler.fn }), {});
      expect(result.kind).toBe('failure');
      expect(Object.is(failureIn(result), failure)).toBe(true);
      expect(handler.calls).toHaveLength(0);
    });
  }

  const uncallableEntries: readonly (readonly [string, unknown])[] = [
    ['undefined', undefined],
    ['a string', 'handled'],
    ['an object', { handled: true }],
  ];
  for (const [label, entry] of uncallableEntries) {
    it(`[B-Effect-coreconc01-81] [regression] a handler entry that is not a function leaves the failure unchanged (${label})`, async () => {
      const failure = new FailA({ n: 1 });
      const source: Op<never, FailA | FailB> = failsWith(failure);
      const handlers = { FailA: (): number => 1 };
      Reflect.set(handlers, 'FailA', entry);
      const outcome = await settledPlain(recover(source, handlers));
      expect(outcome.kind).toBe('failure');
      expect(Object.is(failureIn(outcome), failure)).toBe(true);
    });
  }

  it('[B-Effect-coreconc01-81] an unknown handler key is a compile error', async () => {
    const source: Op<never, FailA | FailB> = failsWith(new FailA({ n: 1 }));
    // @ts-expect-error -- FailZ is not a tag of the failures, so an `unknownTag` argument is demanded
    const unknownKey = recover(source, { FailZ: () => 1 });
    const unmatchedResult = await run(unknownKey, {});
    expect(unmatchedResult.kind).toBe('failure');

    const handled = recover(source, { FailA: () => 1, FailB: () => 2 });
    expectEqual<ErrorOf<typeof handled>, never>();
    expect(await run(handled, {})).toStrictEqual({ kind: 'ok', value: 1 });

    const partial = recover(source, { FailA: () => 1 });
    expectEqual<ErrorOf<typeof partial>, FailB>();
    expect(await run(partial, {})).toStrictEqual({ kind: 'ok', value: 1 });
  });

  it('[B-Effect-coreconc01-81] a tagged failure instance is handled by its class tag', async () => {
    const failure = new NotFound({ resource: '/test' });
    const source: Op<never, NotFound | FailA> = failsWith(failure);
    const caught = recover(source, {
      NotFound: (e) => `caught: ${e.resource}`,
    });
    expect(await run(caught, {})).toStrictEqual({
      kind: 'ok',
      value: 'caught: /test',
    });

    const otherHandler = spy<[FailA], string>(() => 'unused');
    const untouched = await run(recover(source, { FailA: otherHandler.fn }), {});
    expect(Object.is(failureIn(untouched), failure)).toBe(true);
    expect(otherHandler.calls).toHaveLength(0);
  });

  const cleaningOp = (log: string[]): Op<never, FailA> =>
    op<{ errors: FailA }>('cleaningOp')(async ({ signal }) => {
      try {
        return await untilAborted(signal);
      } finally {
        log.push('cleanup');
      }
    });

  it('[B-Effect-coreconc01-59] an aborted op runs no handler but its cleanup still runs', async () => {
    const log: string[] = [];
    const handler = spy<[FailA], string>(() => 'handled');
    const controller = abortController();
    const pending = settledPlain(recover(cleaningOp(log), { FailA: handler.fn }), {
      signal: controller.signal,
    });
    await flush();
    controller.abort('stop');
    expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'stop' });
    expect(handler.calls).toHaveLength(0);
    expect(log.join(',')).toBe('cleanup');
  });

  it('[B-Effect-coreconc01-59] orElse behaves the same for an aborted op', async () => {
    const log: string[] = [];
    const handler = spy<[FailA], Op<string>>(() => returns('handled'));
    const controller = abortController();
    const pending = settledPlain(orElse(cleaningOp(log), handler.fn), {
      signal: controller.signal,
    });
    await flush();
    controller.abort('stop');
    expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'stop' });
    expect(handler.calls).toHaveLength(0);
    expect(log.join(',')).toBe('cleanup');

    const recoverLog: string[] = [];
    const recoverController = abortController();
    const recoverHandler = spy<[FailA], string>(() => 'handled');
    const recoverPending = settledPlain(
      recover(cleaningOp(recoverLog), { FailA: recoverHandler.fn }),
      {
        signal: recoverController.signal,
      },
    );
    await flush();
    recoverController.abort('stop');
    expect(await recoverPending).toStrictEqual({ kind: 'aborted', reason: 'stop' });
    expect(recoverLog.join(',')).toBe('cleanup');
  });

  it('[B-Effect-coreconc01-59] a using disposal also runs when the op is aborted under recover', async () => {
    const log: string[] = [];
    const handler = spy<[FailA], string>(() => 'handled');
    const source = op<{ errors: FailA }>('source')(async ({ signal }) => {
      await using res = {
        [Symbol.asyncDispose]: async (): Promise<void> => {
          log.push('disposed');
          return Promise.resolve();
        },
      };
      log.push(typeof res);
      return await untilAborted(signal);
    });
    const controller = abortController();
    const pending = settledPlain(recover(source, { FailA: handler.fn }), {
      signal: controller.signal,
    });
    await flush();
    controller.abort('stop');
    expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'stop' });
    expect(log.filter((entry) => entry === 'disposed')).toHaveLength(1);
    expect(handler.calls).toHaveLength(0);
  });

  it('[B-Effect-coreconc01-59] [regression] an abort between the failure and its handler runs no handler', async () => {
    const controller = abortController();
    const handler = spy<[FailA], string>(() => 'handled');
    const source: Op<never, FailA> = op<{ errors: FailA }>('source')(({ fail }) => {
      controller.abort('stop');
      return fail(new FailA({ n: 1 }));
    });
    const outcome = await settledPlain(recover(source, { FailA: handler.fn }), {
      signal: controller.signal,
    });
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'stop' });
    expect(handler.calls).toHaveLength(0);
  });

  it('[B-Effect-coreconc01-81] a defect passes through, no handler runs', async () => {
    const x = new Error('X');
    const handler = spy<[FailA], string>(() => 'handled');
    const thrower: Op<never, FailA> = throws(x);
    const outcome = await settledPlain(recover(thrower, { FailA: handler.fn }));
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && Object.is(outcome.defect, x)).toBe(true);
    expect(handler.calls).toHaveLength(0);
  });

  it('[B-Effect-coreconc01-81] a throw inside a handler is a defect with that value', async () => {
    const h = new Error('H');
    const source: Op<never, FailA> = failsWith(new FailA({ n: 1 }));
    const outcome = await settledPlain(
      recover(source, {
        FailA: (): string => throwNow(h),
      }),
    );
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && Object.is(outcome.defect, h)).toBe(true);
  });

  it('[B-Effect-coreconc01-81] a rejection inside an asynchronous handler is a defect', async () => {
    const h = new Error('H');
    const source: Op<never, FailA> = failsWith(new FailA({ n: 1 }));
    const outcome = await settledPlain(recover(source, { FailA: async () => Promise.reject(h) }));
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && Object.is(outcome.defect, h)).toBe(true);
  });

  it('[B-Effect-coreconc01-81] building a recovered op runs nothing, each run calls the handler at most once', async () => {
    const handler = spy<[FailA], string>(() => 'handled');
    const sourceCalls: number[] = [];
    const source: Op<never, FailA> = op<{ errors: FailA }>('source')(({ fail }) => {
      sourceCalls.push(1);
      return fail(new FailA({ n: 1 }));
    });
    const recovered = recover(source, { FailA: handler.fn });
    expect(handler.calls).toHaveLength(0);
    expect(sourceCalls).toHaveLength(0);
    expect(await run(recovered, {})).toStrictEqual({ kind: 'ok', value: 'handled' });
    expect(await run(recovered, {})).toStrictEqual({ kind: 'ok', value: 'handled' });
    expect(handler.calls).toHaveLength(2);
    expect(sourceCalls).toHaveLength(2);
  });
});
