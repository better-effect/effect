import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import { NamedError } from '../src/named-error.ts';
import { op } from '../src/op.ts';
import { settle } from '../src/outcome.ts';
import { ok, unwrap } from '../src/result.ts';
import { run } from '../src/run.ts';
import { unreachable } from '../src/unreachable.ts';
import { settledPlain, throwNow } from './support/ops.ts';
import { NONE } from './support/op-fixtures.ts';
import { callWith } from './support/call.ts';

class ConfigError extends NamedError('ConfigError')<{
  path: string;
  message: string;
}> {}

class PatchRejected extends NamedError('PatchRejected')<{ file: string }> {}

class MigrationFailed extends NamedError('MigrationFailed')<{
  file?: string;
  cause: unknown;
}> {}

describe('core/op', () => {
  it('[B-Config-coreother01-10] the second stage is chosen from the first value and fails with its own error', async () => {
    const stageOne = op('stageOne')(async () => Promise.resolve('db'));
    const stageTwo = (name: string) =>
      op<{ errors: ConfigError }>('stageTwo')(async (ctx) =>
        Promise.resolve(ctx.fail(new ConfigError({ path: `${name}.url`, message: 'missing' }))),
      );
    const main = op<{ errors: ConfigError }>('main')(async (ctx) =>
      ctx.use(stageTwo(await ctx.use(stageOne))),
    );
    const outcome = await settledPlain(main);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error.path).toBe('db.url');
    expect(outcome.kind === 'failure' && outcome.error.message).toBe('missing');
  });

  it('[B-Config-coreother01-10] a failing first stage hides the second', async () => {
    let secondStarted = false;
    const first = op<{ errors: ConfigError }>('first')(async (ctx) =>
      Promise.resolve(ctx.fail(new ConfigError({ path: 'a', message: 'bad' }))),
    );
    const second = op('second')(async () => {
      secondStarted = true;
      return Promise.resolve(1);
    });
    const main = op<{ errors: ConfigError }>('main')(async (ctx) => {
      await ctx.use(first);
      return ctx.use(second);
    });
    const outcome = await settledPlain(main);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error.path).toBe('a');
    expect(secondStarted).toBe(false);
  });

  it('[B-Config-coreother01-10] a first success never hides a later failure', async () => {
    const first = op('first')(async () => Promise.resolve('ok'));
    const second = op<{ errors: ConfigError }>('second')(async (ctx) =>
      Promise.resolve(ctx.fail(new ConfigError({ path: 'b', message: 'later' }))),
    );
    const main = op<{ errors: ConfigError }>('main')(async (ctx) => {
      await ctx.use(first);
      return ctx.use(second);
    });
    const outcome = await settledPlain(main);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error.path).toBe('b');
    expect(outcome.kind).not.toBe('ok');
  });

  it('[B-Config-coreother01-11] a passing extra check returns the transformed value', async () => {
    const load = op('load')(async () => Promise.resolve(5));
    const check = (value: number) => op('check')(async () => Promise.resolve(value * 2));
    const main = op('main')(async (ctx) => ctx.use(check(await ctx.use(load))));
    expect(await main(NONE)).toEqual(ok(10));
  });

  it('[B-Config-coreother01-11] a failing extra check carries its own message', async () => {
    const load = op('load')(async () => Promise.resolve(5));
    const checked: number[] = [];
    const check = (value: number) =>
      op<{ errors: ConfigError }>('check')(async (ctx) => {
        checked.push(value);
        return Promise.resolve(
          ctx.fail(new ConfigError({ path: 'port', message: 'port out of range' })),
        );
      });
    const main = op<{ errors: ConfigError }>('main')(async (ctx) =>
      ctx.use(check(await ctx.use(load))),
    );
    const outcome = await settledPlain(main);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error.message).toBe('port out of range');
    expect(checked).toEqual([5]);
  });

  const sources: readonly (readonly [string, unknown])[] = [
    ['{}', {}],
    ['{ p: "fine" }', { p: 'fine' }],
    ['undefined', undefined],
  ];
  for (const [label, source] of sources) {
    it(`[B-Config-coreother01-12] a loader that always fails does so whatever its input (${label})`, async () => {
      const received: unknown[] = [];
      const loader = (given: unknown) =>
        op<{ errors: ConfigError }>('loader')(async (ctx) => {
          received.push(given);
          return Promise.resolve(ctx.fail(new ConfigError({ path: 'p', message: 'nope' })));
        });
      const outcome = await settledPlain(loader(source));
      expect(outcome.kind).toBe('failure');
      expect(outcome.kind === 'failure' && outcome.error.message).toBe('nope');
    });
  }

  interface EditLine {
    readonly context: string;
    readonly replacement?: string;
  }
  const patch = (file: string, input: string, script: readonly EditLine[]) =>
    op<{ errors: PatchRejected }>('patch')(async (ctx) => {
      const lines = input.split('\n');
      if (lines.length !== script.length)
        return Promise.resolve(ctx.fail(new PatchRejected({ file })));
      const output: string[] = [];
      for (const [index, line] of lines.entries()) {
        const edit = script[index];
        if (edit?.context !== line) {
          return Promise.resolve(ctx.fail(new PatchRejected({ file })));
        }
        output.push(edit.replacement ?? line);
      }
      return output.join('\n');
    });

  it('[B-TextDiff-coreother04-01] a patch that does not match ends as a typed failure', async () => {
    const outcome = await settledPlain(patch('a.txt', 'y', [{ context: 'x' }]));
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error.name).toBe('PatchRejected');
    expect(outcome.kind === 'failure' && outcome.error.file).toBe('a.txt');
    expect(outcome.kind).not.toBe('defect');
  });

  it('[B-TextDiff-coreother04-01] a patch that matches ends ok with the patched text', async () => {
    const script: readonly EditLine[] = [{ context: 'one' }, { context: 'two', replacement: '2' }];
    expect(await patch('a.txt', 'one\ntwo', script)(NONE)).toEqual(ok('one\n2'));
  });

  it('[B-TextDiff-coreother04-01] a wrong-length input is also rejected as a typed failure', async () => {
    const script: readonly EditLine[] = [{ context: 'a' }, { context: 'b' }, { context: 'c' }];
    const outcome = await settledPlain(patch('a.txt', 'a\nb', script));
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error.name).toBe('PatchRejected');
  });

  const migrate = (files: readonly string[], importer: (url: string) => Promise<void>) =>
    op<{ errors: MigrationFailed }>('op-988')(async (ctx) => {
      const applied: string[] = [];
      for (const file of files) {
        const importing = airlock({
          classify: (cause) =>
            file === '' ? new MigrationFailed({ cause }) : new MigrationFailed({ file, cause }),
        });
        await ctx.use(
          importing(async () => {
            if (file === '') throwNow(new TypeError('empty path'));
            await importer(`file:///migrations/${file}.js`);
          }),
        );
        applied.push(file);
      }
      return applied;
    });

  it('[B-Migrator-coreother03-01] a failing migration file import is a typed failure, not a defect', async () => {
    const importError = new Error('cannot import');
    const importer = async (): Promise<void> => {
      await Promise.resolve();
      throwNow(importError);
    };
    const outcome = await settledPlain(migrate(['001-init'], importer));
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error.name).toBe('MigrationFailed');
    expect(outcome.kind === 'failure' && outcome.error.file).toBe('001-init');
    expect(outcome.kind === 'failure' && outcome.error.cause).toBe(importError);
  });

  it('[B-Migrator-coreother03-01] a path that cannot become a module URL fails without a name', async () => {
    const outcome = await settledPlain(
      migrate([''], async () => {
        await Promise.resolve();
      }),
    );
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error.name).toBe('MigrationFailed');
    expect(outcome.kind === 'failure' && outcome.error.file).toBeUndefined();
  });

  it('[B-Migrator-coreother03-01] a clean migration ends ok with the applied names', async () => {
    const result = await migrate(['001-init', '002-users'], async () => {
      await Promise.resolve();
    })(NONE);
    expect(result).toEqual(ok(['001-init', '002-users']));
  });

  interface Logger {
    readonly name: string;
  }
  const fallbackLog: Logger = { name: 'fallback' };
  const readLog = () =>
    op<{ deps: { log?: Logger | undefined } }>('readLog')(async ({ deps }) =>
      Promise.resolve((deps.log ?? fallbackLog).name),
    );

  it('[B-Context-coreother02-03] [regression] an optional dep given as undefined is absent', async () => {
    expect(await callWith(readLog(), { deps: { log: undefined } })).toEqual(ok('fallback'));
    expect(await callWith(readLog(), { deps: {} })).toEqual(ok('fallback'));
  });

  it('[B-Context-coreother02-03] an optional dep that is present is used', async () => {
    expect(await callWith(readLog(), { deps: { log: { name: 'custom' } } })).toEqual(ok('custom'));
  });

  it('[B-Context-coreother02-03] [regression] a required dep that is undefined at run time is a defect where it is first used', async () => {
    interface Db {
      query: (text: string) => string;
    }
    const querying = op<{ deps: { db: Db } }>('querying')(async ({ deps }) =>
      Promise.resolve(deps.db.query('q')),
    );
    const idle = op<{ deps: { db: Db } }>('idle')(async () => Promise.resolve('idle'));
    const hollow: unknown = { db: undefined };
    const isDeps = (value: unknown): value is { db: Db } =>
      typeof value === 'object' && value !== null;
    if (!isDeps(hollow)) return unreachable('the hollow deps are an object');
    const broken = hollow;
    const outcome = unwrap(await run(settle(querying), broken));
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && outcome.defect).toBeInstanceOf(TypeError);
    expect(await callWith(idle, { deps: broken })).toEqual(ok('idle'));
  });

  it('[B-Effect-coreconc02-01] deps are passed by reference, never copied or frozen', async () => {
    const deps = { n: 1 };
    const main = op<{ deps: { n: number } }>('main')(async (ctx) => Promise.resolve(ctx.deps));
    const result = await callWith(main, { deps });
    expect(result.kind === 'ok' && result.value).toBe(deps);
    expect(Object.isFrozen(deps)).toBe(false);
  });
});
