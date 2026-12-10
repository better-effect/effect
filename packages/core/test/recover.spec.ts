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
import type { Op } from '../../kernel/src/types.ts';
import { unreachable } from '../../kernel/src/unreachable.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { flush, spy } from '../../kernel/test/support/ops.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';

const failureIn = <A, E>(outcome: Result<A, E>): E =>
  outcome.kind === 'failure'
    ? outcome.error
    : unreachable(`expected a failure outcome, got ${outcome.kind}`);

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

class FailA extends NamedError('FailA')<{ n: number }> {}
class FailB extends NamedError('FailB')<{ n: number }> {}
class ParseError extends NamedError('ParseError')<{ input: string }> {}
class Forbidden extends NamedError('Forbidden')<{ detail: string }> {}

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

interface Fallbacks {
  fallback: string;
}

interface Defaults {
  defaults: Fallbacks;
}

const lookupDefault = (): Op<string, never, { defaults: Fallbacks }> =>
  op<{ deps: Defaults }>('lookupDefault')(async ({ deps }) =>
    Promise.resolve(deps.defaults.fallback),
  );

describe('core/recover', () => {
  const dispatch: readonly (readonly [string, FailA | FailB, number, 'FailA' | 'FailB'])[] = [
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

  it('[new] a recover handler that returns an op is a compile error', () => {
    const compiled = compileScratch(SCRATCH_PROJECT, RECOVER_OP_CONSUMER);
    expect(compiled.status).not.toBe(0);
  });

  it('[new] an async recover handler that returns an op is a compile error', () => {
    const compiled = compileScratch(SCRATCH_PROJECT, RECOVER_ASYNC_OP_CONSUMER);
    expect(compiled.status).not.toBe(0);
  });
});
