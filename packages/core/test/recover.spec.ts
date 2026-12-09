/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are written as methods and are meant to be destructured by bodies */
import { describe, expect, it } from '@rstest/core';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import { provide } from '../src/provide.ts';
import { recover } from '../src/recover.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import { orElse, mapError } from '../src/transform.ts';
import { compileScratch } from '../../kernel/test/support/scratch-compile.ts';
import type { ScratchProject } from '../../kernel/test/support/scratch-compile.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { ErrorOf, Op } from '../../kernel/src/types.ts';
import { unreachable } from '../../kernel/src/unreachable.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { expectEqual } from '../../kernel/test/support/expect-type.ts';
import { flush, settledPlain, spy, throwNow, untilAborted } from '../../kernel/test/support/ops.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';

const failureIn = <A, E>(outcome: Result<A, E>): E =>
  outcome.kind === 'failure'
    ? outcome.error
    : unreachable(`expected a failure outcome, got ${outcome.kind}`);

const legacyTagged = (tag: string): { readonly _tag: string } => ({ _tag: tag });

const CORE_DIR = fileURLToPath(new URL('..', import.meta.url));
const REPOSITORY_DIR = join(CORE_DIR, '..', '..');
const SCRATCH_PROJECT: ScratchProject = {
  scratchRoot: join(CORE_DIR, 'node_modules'),
  typetestConfigPath: join(CORE_DIR, 'test', 'tsconfig.typetest.json'),
  baseConfigPath: join(REPOSITORY_DIR, 'tsconfig.base.json'),
  tscPath: join(REPOSITORY_DIR, 'node_modules', 'typescript', 'lib', 'tsc.js'),
};

const RECOVER_OP_CONSUMER = [
  "import { NamedError, op, recover } from '../../src/index.ts';",
  '',
  "class Denied extends NamedError('Denied')<{ readonly code: number }> {}",
  "const source = op<{ errors: Denied }>('source')(({ fail }) => fail(new Denied({ code: 1 })));",
  "const second = op('second')(async () => Promise.resolve('second'));",
  'export const pending = recover(source, { Denied: () => second });',
].join('\n');

const RECOVER_ASYNC_OP_CONSUMER = [
  "import { NamedError, op, recover } from '../../src/index.ts';",
  '',
  "class Denied extends NamedError('Denied')<{ readonly code: number }> {}",
  "const source = op<{ errors: Denied }>('source')(({ fail }) => fail(new Denied({ code: 1 })));",
  "const second = op('second')(async () => Promise.resolve('second'));",
  'export const pending = recover(source, { Denied: async () => second });',
].join('\n');

const returns = <A>(value: A): Op<A> => op('returns')(async () => Promise.resolve(value));
const failsWith = <E>(error: E): Op<never, E> =>
  op<{ errors: E }>('failsWith')(({ fail }) => fail(error));
const throws = (thrown: Error): Op<never> => op('throws')(async () => Promise.reject(thrown));

class FailA extends NamedError('FailA')<{ n: number }> {}
class FailB extends NamedError('FailB')<{ n: number }> {}
class ParseError extends NamedError('ParseError')<{ input: string }> {}
class Forbidden extends NamedError('Forbidden')<{ detail: string }> {}
class NotFound extends NamedError('NotFound')<{ resource: string }> {}

interface DecodeOptions {
  readonly withLater?: boolean;
  readonly validValue?: string;
}

const decodeLike = (
  input: string,
  log: string[],
  options: DecodeOptions = {},
): Op<string, ParseError> =>
  op<{ errors: ParseError }>('recover-352')(async ({ fail }) => {
    log.push('transform');
    if (input === 'bad') {
      return fail(new ParseError({ input }));
    }
    if (options.withLater === true) {
      log.push('later');
      return Promise.resolve(input.toUpperCase());
    }
    return Promise.resolve(options.validValue ?? input);
  });

type Fallbacks = { fallback: string };

type Defaults = { defaults: Fallbacks };

const lookupDefault = (): Op<string, never, { defaults: Fallbacks }> =>
  op<{ deps: Defaults }>('lookupDefault')(async ({ deps }) =>
    Promise.resolve(deps.defaults.fallback),
  );

type InheritedTag = { name: string };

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
  const dispatch: ReadonlyArray<readonly [string, FailA | FailB, number, 'FailA' | 'FailB']> = [
    ['FailA', new FailA({ n: 10 }), 1, 'FailA'],
    ['FailB', new FailB({ n: 20 }), 2, 'FailB'],
  ];
  for (const [label, failure, value, ran] of dispatch) {
    it(`[B-Effect-coreconc01-81] only the handler whose key equals the tag runs (${label})`, async () => {
      const a = spy<[FailA], number>(() => 1);
      const b = spy<[FailB], number>(() => 2);
      const source: Op<never, FailA | FailB> = failsWith(failure);
      const result = await run(recover(source, { FailA: a.fn, FailB: b.fn }), {});
      expect(result).toStrictEqual({ kind: 'ok', value });
      expect(a.calls).toHaveLength(ran === 'FailA' ? 1 : 0);
      expect(b.calls).toHaveLength(ran === 'FailB' ? 1 : 0);
      const called = ran === 'FailA' ? a.calls[0] : b.calls[0];
      expect(called?.length).toBe(1);
      expect(Object.is(called?.[0], failure)).toBe(true);
    });
  }

  it('[B-Effect-coreconc01-81] one function listed under several keys serves several tags', async () => {
    const describeFailure = (e: FailA | FailB): string => `seen ${e.name}`;
    const fromA: Op<never, FailA | FailB> = failsWith(new FailA({ n: 1 }));
    const fromB: Op<never, FailA | FailB> = failsWith(new FailB({ n: 2 }));
    const handlers = { FailA: describeFailure, FailB: describeFailure };
    expect(await run(recover(fromA, handlers), {})).toStrictEqual({
      kind: 'ok',
      value: 'seen FailA',
    });
    expect(await run(recover(fromB, handlers), {})).toStrictEqual({
      kind: 'ok',
      value: 'seen FailB',
    });
  });

  it('[B-Effect-coreconc01-81] the rest is caught by orElse composed outside', async () => {
    const fallback = spy<[FailB], Op<number>>(() => returns(3));
    const other: Op<never, FailA | FailB> = failsWith(new FailB({ n: 1 }));
    const caught = orElse(recover(other, { FailA: () => 1 }), fallback.fn);
    expect(await run(caught, {})).toStrictEqual({ kind: 'ok', value: 3 });
    expect(fallback.calls).toHaveLength(1);

    const unused = spy<[FailB], Op<number>>(() => returns(3));
    const handled: Op<never, FailA | FailB> = failsWith(new FailA({ n: 1 }));
    const passed = orElse(recover(handled, { FailA: () => 1 }), unused.fn);
    expect(await run(passed, {})).toStrictEqual({ kind: 'ok', value: 1 });
    expect(unused.calls).toHaveLength(0);
  });

  it('[B-Effect-coreconc01-81] a successful op passes through and no handler runs', async () => {
    const handler = spy<[FailA], string>(() => 'handled');
    const source: Op<string, FailA> = returns('fine');
    expect(await run(recover(source, { FailA: handler.fn }), {})).toStrictEqual({
      kind: 'ok',
      value: 'fine',
    });
    expect(handler.calls).toHaveLength(0);
  });

  it('[B-SchemaTransformation-schema03-02] valid input never touches the defaults', async () => {
    const log: string[] = [];
    const recovered = orElse(decodeLike('good', log), () => lookupDefault());
    let reads = 0;
    const deps = {
      get defaults(): Fallbacks {
        reads += 1;
        return { fallback: 'dflt' };
      },
    };
    expect(await run(recovered, deps)).toStrictEqual({ kind: 'ok', value: 'good' });
    expect(reads).toBe(0);
  });

  it('[B-SchemaTransformation-schema03-02] omitting a dep the handler needs is a compile-time error', async () => {
    const log: string[] = [];
    const recovered = orElse(decodeLike('good', log), () => lookupDefault());
    // @ts-expect-error -- the recovered op requires `defaults`, which is missing here
    const result = await run(recovered, {});
    expect(result).toStrictEqual({ kind: 'ok', value: 'good' });
  });

  it('[B-SchemaTransformation-schema03-02] a handler can provide the dep itself', async () => {
    const log: string[] = [];
    const recovered = orElse(decodeLike('bad', log), () =>
      provide(lookupDefault(), { defaults: { fallback: 'own' } }),
    );
    expect(await run(recovered)).toStrictEqual({ kind: 'ok', value: 'own' });
    expect(await run(recovered, {})).toStrictEqual({ kind: 'ok', value: 'own' });
  });

  it('[B-SchemaTransformation-schema03-01] valid input never calls the handler', async () => {
    const handler = spy<[ParseError], string>(() => 'b');
    const recovered = recover(decodeLike('good', []), {
      ParseError: handler.fn,
    });
    expect(await run(recovered, {})).toStrictEqual({ kind: 'ok', value: 'good' });
    expect(handler.calls).toHaveLength(0);
  });

  it('[B-SchemaTransformation-schema03-01] invalid input is replaced by the handler value, also when it is asynchronous', async () => {
    const gate = deferred<undefined>();
    const handler = spy<[ParseError], Promise<string>>(async () => {
      await gate.promise;
      return 'b';
    });
    const recovered = recover(decodeLike('bad', []), {
      ParseError: handler.fn,
    });
    const pending = run(recovered, {});
    const probe = settledProbe(pending);
    await flush();
    expect(probe.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 'b' });
    expect(handler.calls).toHaveLength(1);
  });

  it('[B-SchemaTransformation-schema03-01] a promise returned by a handler is awaited', async () => {
    const gate = deferred<string>();
    const recovered = recover(decodeLike('bad', []), {
      ParseError: async () => gate.promise,
    });
    const pending = run(recovered, {});
    const probe = settledProbe(pending);
    await flush();
    expect(probe.isDone()).toBe(false);
    gate.resolve('b');
    expect(await pending).toStrictEqual({ kind: 'ok', value: 'b' });
  });

  it('[B-SchemaTransformation-schema03-01] a handler that wants a new failure names the new failure (re-based)', async () => {
    const handler = spy<[ParseError], Forbidden>(() => new Forbidden({ detail: 'my message' }));
    const recovered = mapError(decodeLike('bad', []), handler.fn);
    const failure = failureIn(await run(recovered, {}));
    expect(failure).toBeInstanceOf(Forbidden);
    expect(failure.name).toBe('Forbidden');
    expect(failure.detail).toBe('my message');
    expect(handler.calls).toHaveLength(1);
    expect(handler.calls[0]?.[0]).toBeInstanceOf(ParseError);

    const reraise = (e: ParseError): Op<never, ParseError> => failsWith(e);
    const mixed = (input: string): Op<string, ParseError> =>
      op<{ errors: ParseError }>('mixed')(({ fail }) => fail(new ParseError({ input })));
    expect(
      await run(
        orElse(mixed('bad'), () => returns('recovered')),
        {},
      ),
    ).toStrictEqual({
      kind: 'ok',
      value: 'recovered',
    });
    const other = mixed('worse');
    const reraised = failureIn(await run(orElse(other, reraise), {}));
    expect(reraised).toBeInstanceOf(ParseError);
    expect(reraised.input).toBe('worse');
  });

  it('[B-Schema-schema01-03] the handler runs once, after the transform side effect, and its value is the result', async () => {
    const log: string[] = [];
    const handler = spy<[ParseError], string>(() => {
      log.push('handler');
      return 'fallback';
    });
    const result = await run(recover(decodeLike('bad', log), { ParseError: handler.fn }), {});
    expect(result).toStrictEqual({ kind: 'ok', value: 'fallback' });
    expect(log.join(',')).toBe('transform,handler');
    expect(handler.calls).toHaveLength(1);
  });

  it('[B-Schema-schema01-03] valid input returns the transformed value and the handler never runs', async () => {
    const log: string[] = [];
    const handler = spy<[ParseError], string>(() => {
      log.push('handler');
      return 'fallback';
    });
    const source = decodeLike('good', log, { validValue: 'GOOD' });
    const result = await run(recover(source, { ParseError: handler.fn }), {});
    expect(result).toStrictEqual({ kind: 'ok', value: 'GOOD' });
    expect(log.join(',')).toBe('transform');
    expect(handler.calls).toHaveLength(0);
  });

  it('[B-SchemaTransformation-schema05-01] the recovered value is not pushed through the later steps', async () => {
    const log: string[] = [];
    const handler = spy<[ParseError], string>(() => {
      log.push('handler');
      return 'fallback';
    });
    const source = decodeLike('bad', log, { withLater: true });
    const result = await run(recover(source, { ParseError: handler.fn }), {});
    expect(result).toStrictEqual({ kind: 'ok', value: 'fallback' });
    expect(log.join(',')).toBe('transform,handler');
    expect(log.includes('later')).toBe(false);
  });

  it('[B-SchemaTransformation-schema05-01] valid input still runs every step and the handler never runs', async () => {
    const log: string[] = [];
    const handler = spy<[ParseError], string>(() => 'fallback');
    const source = decodeLike('good', log, { withLater: true });
    const result = await run(recover(source, { ParseError: handler.fn }), {});
    expect(result).toStrictEqual({ kind: 'ok', value: 'GOOD' });
    expect(log.join(',')).toBe('transform,later');
    expect(handler.calls).toHaveLength(0);
  });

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

  it('[new] a recover handler that returns an op is a compile error', () => {
    const compiled = compileScratch(SCRATCH_PROJECT, RECOVER_OP_CONSUMER);
    expect(compiled.status).not.toBe(0);
  });

  it('[new] an async recover handler that returns an op is a compile error', () => {
    const compiled = compileScratch(SCRATCH_PROJECT, RECOVER_ASYNC_OP_CONSUMER);
    expect(compiled.status).not.toBe(0);
  });

  const unmatched: ReadonlyArray<readonly [string, Anything]> = [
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
