import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';
import { NamedError } from '../src/named-error.ts';
import { expectEqual } from './support/expect-type.ts';
import { throwNow } from './support/ops.ts';

class NotFound extends NamedError('NotFound') {}
interface Spec {
  errors: NotFound;
}

describe('core/op-name', () => {
  it('[DL-50 DV-37 SP-15] a named op carries its name', () => {
    const named = op('loadUser')(async () => Promise.resolve(1));
    expect(named.name).toBe('loadUser');
  });

  it("[DL-50 SP-15] the given name wins over the body function's own name", () => {
    async function fetchRow(): Promise<number> {
      return Promise.resolve(1);
    }
    expect(op('loadUser')(fetchRow).name).toBe('loadUser');
  });

  it('[DL-50 SP-15] one named builder names every op it builds', () => {
    const build = op('loadUser');
    const first = build(async () => Promise.resolve(1));
    const second = build(async () => Promise.resolve('two'));
    expect(first.name).toBe('loadUser');
    expect(second.name).toBe('loadUser');
    expect(first).not.toBe(second);
  });

  it('[DL-50 SP-15] the name is also accepted together with a spec type', () => {
    const named = op<Spec>('loadUser')(async () => Promise.resolve(1));
    const other = op<Spec>('other')(async () => Promise.resolve(1));
    expect(named.name).toBe('loadUser');
    expect(other.name).toBe('other');
    expectEqual<typeof named, typeof other>();
  });

  it('[DL-50 SP-15] naming does not change behaviour', async () => {
    const good = op<Spec>('loadUser')(async () => Promise.resolve(1));
    const notFound = new NotFound();
    const bad = op<Spec>('loadUser')(async (ctx) => {
      await Promise.resolve();
      return ctx.fail(notFound);
    });
    expect(await run(good)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(await run(bad)).toStrictEqual({ kind: 'failure', error: notFound });
  });

  it('[DL-50 invalid] an empty name is rejected where the op is defined', () => {
    let ran = false;
    expect(() =>
      op('')(async () => {
        ran = true;
        return Promise.resolve(1);
      }),
    ).toThrow(RangeError);
    expect(ran).toBe(false);
  });

  it('[DL-50 SP-15 exceptional] the name shows in a defect stack frame', async () => {
    const failing = op('loadUser')(async () => {
      await Promise.resolve();
      return throwNow(new Error('boom'));
    });
    const outcome = await run(failing);
    expect(outcome.kind).toBe('defect');
    const stack =
      outcome.kind === 'defect' && outcome.defect instanceof Error
        ? outcome.defect.stack
        : undefined;
    expect(stack).toContain('loadUser');
  });
});
