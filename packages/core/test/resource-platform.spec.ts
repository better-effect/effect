import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import type { Result } from '../../kernel/src/result.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { classifiedBy } from '../../kernel/test/support/classified-by.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import {
  defectOf,
  failing,
  returning,
  suppressedOf,
  throwNow,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { resource } from '../src/resource.ts';
import { SPEC_TIMEOUT_MS, handleOf, keep, usingBlock } from './support/resource.ts';
import { started } from './support/started.ts';

interface TempParent extends AsyncDisposable {
  readonly path: string;
}

async function tempParent(): Promise<TempParent> {
  const path = await mkdtemp(join(tmpdir(), 'better-effect-resource-'));
  return {
    path,
    [Symbol.asyncDispose]: async () => {
      await rm(path, { recursive: true, force: true });
    },
  };
}

async function withParent(body: (parent: string) => Promise<void>): Promise<void> {
  await using parent = await tempParent();
  await body(parent.path);
}

async function exists(path: string): Promise<boolean> {
  const outcome = await run(
    classifiedBy(
      (): false => false,
      async () => {
        await stat(path);
        return true;
      },
    ),
  );
  return outcome.kind === 'ok';
}

describe('core/resource', () => {
  it('[B-Effect-coreconc01-78] the error chain of a failed block and a throwing release follows the platform SuppressedError shape', async () => {
    const bodyError = new Error('body');
    const releaseError = new Error('release');
    const block = usingBlock(
      resource(returning(handleOf('db')), () => throwNow(releaseError)),
      () => throwNow(bodyError),
    );
    const outcome = await run(block);
    expect(outcome).toStrictEqual({
      kind: 'defect',
      defect: releaseError,
      errors: [bodyError],
    });
    const nativeOutcome = await run(
      classifiedBy(
        (thrown): { readonly cause: unknown } => ({ cause: thrown }),
        async () => {
          await using disposable: AsyncDisposable = {
            [Symbol.asyncDispose]: () => throwNow(releaseError),
          };
          keep(disposable);
          return throwNow(bodyError);
        },
      ),
    );
    const native = nativeOutcome.kind === 'failure' ? nativeOutcome.error.cause : undefined;
    expect(native).toBeInstanceOf(SuppressedError);
    expect(native instanceof SuppressedError ? native.error : undefined).toBe(defectOf(outcome));
    expect(native instanceof SuppressedError ? native.suppressed : undefined).toBe(
      suppressedOf(outcome)?.[0],
    );
  });

  it('[B-Effect-coreconc01-77] resource adds a typed acquire failure that native await using cannot express', async () => {
    const refused = new Error('no-connection');
    const typed = usingBlock(
      resource(failing('no-connection'), () => undefined),
      () => 1,
    );
    const makeDisposable = (): AsyncDisposable => throwNow(refused);
    const native = op('native')(async () => {
      await using disposable = makeDisposable();
      keep(disposable);
      return 1;
    });
    expect(await run(typed)).toStrictEqual({
      kind: 'failure',
      error: 'no-connection',
    });
    const nativeOutcome = await run(native);
    expect(nativeOutcome.kind).toBe('defect');
    expect(defectOf(nativeOutcome)).toBe(refused);
  });

  it('[B-Effect-coreconc01-77] the native AsyncDisposableStack path and resource release in the same order', async () => {
    const log: string[] = [];
    const block = op<{ errors: unknown }>('block')(async (ctx) => {
      await using stack = new AsyncDisposableStack();
      keep(stack);
      stack.defer(() => {
        log.push('x:release');
      });
      await using held = await ctx.use(
        resource(returning(handleOf('y')), () => {
          log.push('y:release');
        }),
      );
      keep(held);
      return 'done';
    });
    expect(await run(block)).toStrictEqual({ kind: 'ok', value: 'done' });
    expect(log).toStrictEqual(['y:release', 'x:release']);
  });

  const tempRows: readonly {
    readonly ending: string;
    readonly expected: Result<unknown, unknown>;
  }[] = [
    { ending: 'by returning "v"', expected: { kind: 'ok', value: 'v' } },
    {
      ending: 'by failing with "e"',
      expected: { kind: 'failure', error: 'e' },
    },
    {
      ending: 'by throwing Error("d")',
      expected: { kind: 'defect', defect: new Error('d') },
    },
    {
      ending: 'because the run is aborted with "a"',
      expected: { kind: 'aborted', reason: 'a' },
    },
  ];
  for (const row of tempRows) {
    it(
      `[B-FileSystem-misc01-01] the temp directory recipe leaves no directory behind after any ending: ${row.ending}`,
      async () => {
        await withParent(async (parent) => {
          const controller = abortController();
          let path = '';
          let existedInside = false;
          const bodyStarted = deferred<undefined>();
          const tempDir = resource(
            op('make-temp-dir')(async () => await mkdtemp(join(parent, 'prefix-'))),
            async (dir) => {
              await rm(dir, { recursive: true, force: true });
            },
          );
          const block = usingBlock(tempDir, async (dir, ctx) => {
            path = dir;
            existedInside = await exists(dir);
            bodyStarted.resolve(undefined);
            if (row.expected.kind === 'failure') return ctx.fail('e');
            if (row.expected.kind === 'defect') return throwNow(row.expected.defect);
            if (row.expected.kind === 'aborted') return untilAborted(ctx.signal);
            return 'v';
          });
          const { pending } = await started(block, {
            signal: controller.signal,
          });
          if (row.expected.kind === 'aborted') {
            await bodyStarted.promise;
            controller.abort('a');
          }
          const outcome = await pending;
          expect(existedInside).toBe(true);
          expect(path.startsWith(join(parent, 'prefix-'))).toBe(true);
          expect(await exists(path)).toBe(false);
          expect(outcome).toStrictEqual(row.expected);
        });
      },
      SPEC_TIMEOUT_MS,
    );
  }

  it('[B-FileSystem-misc01-01] a temp directory that was already removed does not turn the release into a defect', async () => {
    await withParent(async (parent) => {
      const tempDir = resource(
        op('make-temp-dir')(async () => await mkdtemp(join(parent, 'prefix-'))),
        async (dir) => {
          await rm(dir, { recursive: true, force: true });
        },
      );
      const block = usingBlock(tempDir, async (dir) => {
        await rm(dir, { recursive: true, force: true });
        return 'done';
      });
      expect(await run(block)).toStrictEqual({ kind: 'ok', value: 'done' });
    });
  });

  it('[B-FileSystem-misc01-01] a temp file recipe lives inside its own temp directory and both are gone afterwards', async () => {
    await withParent(async (parent) => {
      interface TempFile {
        readonly dir: string;
        readonly file: string;
      }
      const tempFile = resource(
        op('make-temp-file')(async (): Promise<TempFile> => {
          const dir = await mkdtemp(join(parent, 'prefix-'));
          const file = join(dir, 'file.txt');
          await writeFile(file, 'content');
          return { dir, file };
        }),
        async (held) => {
          await rm(held.dir, { recursive: true, force: true });
        },
      );
      let seen:
        | {
            readonly content: string;
            readonly file: string;
            readonly dir: string;
          }
        | undefined;
      const block = usingBlock(tempFile, async (held) => {
        seen = {
          content: await readFile(held.file, 'utf8'),
          file: held.file,
          dir: held.dir,
        };
        return 'done';
      });
      expect(await run(block)).toStrictEqual({ kind: 'ok', value: 'done' });
      expect(seen?.content).toBe('content');
      expect(seen?.file.endsWith('.txt')).toBe(true);
      expect(await exists(seen?.file ?? '')).toBe(false);
      expect(await exists(seen?.dir ?? '')).toBe(false);
    });
  });
});
