import { describe, expect, it } from '@rstest/core';
import { assertFailure } from '../../kernel/test/support/outcomes.ts';
import { op } from '../../kernel/src/op.ts';
import { asResult } from '../../kernel/src/outcome.ts';
import { recover } from '../src/recover.ts';
import { run } from '../../kernel/src/run.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import { unreachable } from '../../kernel/src/unreachable.ts';
import { map, orElse } from '../src/transform.ts';
import type { Op } from '../../kernel/src/types.ts';
import {
  abortAware,
  defectOf,
  failing,
  returning,
  settledPlain,
  spy,
  throwNow,
  throwing,
} from '../../kernel/test/support/ops.ts';
import { settleAborted } from '../../kernel/test/support/outcome.ts';
import { NotFound } from './support/outcome.ts';

class Other extends NamedError('Other')<{ n: number }> {}

class ParseError extends NamedError('ParseError')<{ input: string }> {}

function decodeLike(
  validate: (input: string) => string | null,
): (input: string) => Op<string, ParseError> {
  return (input) =>
    op<{ errors: ParseError }>('outcome-673')(async (ctx) => {
      const text = validate(input);
      return Promise.resolve(text ?? ctx.fail(new ParseError({ input })));
    });
}

describe('core/outcome', () => {
  it('[B-SchemaParser-schema05-04] asResult turns a typed failure into a value', async () => {
    expect(await run(asResult(failing('bad')))).toStrictEqual({
      kind: 'ok',
      value: { kind: 'failure', error: 'bad' },
    });
    const failure = { code: 'bad' };
    const body = op<{ errors: { code: string } }>('body')(async (ctx) => {
      const r = await ctx.use(asResult(failing(failure)));
      if (r.kind === 'failure') return ctx.fail(r.error);
      if (r.kind !== 'ok') return unreachable(`unexpected ${r.kind}`);
      return r.value;
    });
    const result = await run(body);
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error : undefined).toBe(failure);
  });

  it('[B-SchemaParser-schema05-04] asResult of a success is the success data', async () => {
    expect(await run(asResult(returning(5)))).toStrictEqual({
      kind: 'ok',
      value: { kind: 'ok', value: 5 },
    });
  });

  it('[B-SchemaParser-schema05-03] asResult does not hide a defect or an abort', async () => {
    const thrown = new Error('E');
    const defect = await settledPlain(asResult(throwing(thrown)));
    expect(defect.kind).toBe('defect');
    expect(defectOf(defect)).toBe(thrown);
    const aborted = await settleAborted(asResult(abortAware()), 'halt');
    expect(aborted).toStrictEqual({ kind: 'aborted', reason: 'halt' });
  });

  it('[B-SchemaParser-schema05-04] a rejected input is a failure tagged ParseError', async () => {
    const outcome = await settledPlain(decodeLike(() => null)('bad'));
    expect(outcome.kind).toBe('failure');
    const error = assertFailure(outcome);
    expect(error).toBeInstanceOf(ParseError);
    expect(error instanceof ParseError ? error.name : '').toBe('ParseError');
  });

  it('[B-SchemaParser-schema05-04] run resolves a failure whose error is the very ParseError (re-based, DL-27: no OpFailure)', async () => {
    const target = decodeLike(() => null)('bad');
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('failure');
    const viaRun = await run(target);
    expect(viaRun.kind).toBe('failure');
    const error = viaRun.kind === 'failure' ? viaRun.error : undefined;
    expect(error).toBeInstanceOf(ParseError);
    expect(error).toStrictEqual(assertFailure(outcome));
  });

  it('[B-SchemaParser-schema05-04] valid input gives the validator output through all three shapes', async () => {
    const target = decodeLike(() => 'OK')('good');
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 'OK' });
    const asRun = await run(asResult(target));
    expect(asRun).toStrictEqual({ kind: 'ok', value: { kind: 'ok', value: 'OK' } });
    expect(await run(target)).toStrictEqual({ kind: 'ok', value: 'OK' });
    const r = asRun.kind === 'ok' ? asRun.value : undefined;
    expect(r?.kind === 'ok' ? r.value : undefined).toBe('OK');
  });

  it('[B-SchemaParser-schema05-03] a validator that throws is a defect with the identical thrown value', async () => {
    const thrown = new Error('V');
    const target = decodeLike(() => throwNow(thrown))('x');
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(thrown);
    const viaRun = await run(target);
    expect(viaRun).toStrictEqual({ kind: 'defect', defect: thrown });
    expect(viaRun.kind === 'defect' && Object.is(viaRun.defect, thrown)).toBe(true);
  });

  it('[B-SchemaParser-schema05-03] building the decoding op does not throw, running it does', async () => {
    const validator = spy((): string | null => throwNow(new Error('V')));
    const decode = decodeLike(validator.fn);
    const built = decode('input');
    expect(validator.calls).toHaveLength(0);
    const outcome = await settledPlain(built);
    expect(validator.calls).toHaveLength(1);
    expect(outcome.kind).toBe('defect');
  });

  it('[B-SchemaParser-schema05-03] a throw inside a union member stops later members', async () => {
    const thrown = new Error('V');
    const memberB = spy((): string | null => 'B');
    const first = decodeLike(() => throwNow(thrown))('x');
    const target = orElse(first, () => decodeLike(memberB.fn)('x'));
    const outcome = await settledPlain(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(thrown);
    expect(memberB.calls).toHaveLength(0);
  });

  it('[B-SchemaParser-schema05-03] a throw inside a nested element is a defect, a rejection inside it is a failure', async () => {
    const thrown = new Error('V');
    function overList(validate: (input: string) => string | null): Op<string[], ParseError> {
      const decode = decodeLike(validate);
      return op<{ errors: ParseError }>('outcome-1217')(async (ctx) => {
        const out: string[] = [];
        for (const item of ['ok1', 'boom', 'ok2']) {
          out.push(await ctx.use(decode(item)));
        }
        return out;
      });
    }
    const throwsOnBoom = await settledPlain(
      overList((s) => {
        if (s === 'boom') return throwNow(thrown);
        return s;
      }),
    );
    expect(throwsOnBoom.kind).toBe('defect');
    expect(defectOf(throwsOnBoom)).toBe(thrown);
    const rejectsBoom = await settledPlain(overList((s) => (s === 'boom' ? null : s)));
    expect(rejectsBoom.kind).toBe('failure');
    expect(assertFailure(rejectsBoom)).toBeInstanceOf(ParseError);
  });

  it('[B-SchemaParser-schema05-03] a throwing validator under asResult and a custom check', async () => {
    const thrown = new Error('V');
    const check = decodeLike((s) => {
      if (s.length >= 0) return throwNow(thrown);
      return s;
    });
    const viaCheck = await run(asResult(check('x')));
    expect(viaCheck).toStrictEqual({ kind: 'defect', defect: thrown });
    const viaTransform = await run(
      asResult(map(decodeLike((s) => s)('x'), () => throwNow(thrown))),
    );
    expect(viaTransform).toStrictEqual({ kind: 'defect', defect: thrown });
  });

  it('[B-Data-coreother02-03] a tagged failure instance is reported as the failure and can be recovered', async () => {
    const failure = new NotFound({ resource: '/test' });
    const source = op<{ errors: NotFound | Other }>('source')((ctx) => ctx.fail(failure));
    const outcome = await settledPlain(source);
    expect(outcome.kind).toBe('failure');
    const error = assertFailure(outcome);
    expect(error).toBe(failure);
    expect(failure.name).toBe('NotFound');
    expect(failure.resource).toBe('/test');
    const recovered = recover(source, {
      NotFound: (e) => `caught: ${e.resource}`,
    });
    expect(await run(recovered)).toStrictEqual({
      kind: 'ok',
      value: 'caught: /test',
    });
    const untouched = await run(recover(source, { Other: () => 'other' }));
    expect(untouched.kind).toBe('failure');
    expect(untouched.kind === 'failure' ? untouched.error : undefined).toBe(failure);
  });
});
