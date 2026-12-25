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
  flushAll,
  returning,
  spy,
  suppressedOf,
  throwNow,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { ResourceOutsideOp } from '../../kernel/src/resource-outside-op.ts';
import { all } from '../src/all.ts';
import { landing, rejectionOf, resolutionOf } from '../../kernel/test/support/landing.ts';
import type { Landing } from '../../kernel/test/support/landing.ts';
import { resource } from '../src/resource.ts';
import {
  SPEC_TIMEOUT_MS,
  handleOf,
  keep,
  recordingRelease,
  usingBlock,
  withGates,
} from './support/resource.ts';
import { started } from './support/started.ts';

const DELIVERY_SWEEP = 20;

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

  it('[DL-140] a native AsyncDisposableStack in the body is released first, then the resources of the op', async () => {
    const log: string[] = [];
    const block = op<{ errors: unknown }>('block')(async (ctx) => {
      await using stack = new AsyncDisposableStack();
      keep(stack);
      stack.defer(() => {
        log.push('x:release');
      });
      await ctx.use(
        resource(returning(handleOf('y')), () => {
          log.push('y:release');
        }),
      );
      return 'done';
    });
    expect(await run(block)).toStrictEqual({ kind: 'ok', value: 'done' });
    expect(log).toStrictEqual(['x:release', 'y:release']);
  });

  it('[DL-260] a bare waitUntil of a resource ends with ResourceOutsideOp and never opens', async () => {
    const works: Promise<Result<unknown, unknown>>[] = [];
    const acquire = spy(() => handleOf('db'));
    const acquiring = op('acquiring')(async () => await Promise.resolve(acquire.fn()));
    const block = op('block')(async (ctx) => {
      ctx.waitUntil(resource(acquiring, () => undefined));
      await Promise.resolve();
    });
    const outcome = await run(block, {}, { waitUntil: (work) => works.push(work) });
    expect(outcome.kind).toBe('ok');
    const settled = await Promise.all(works);
    expect(settled).toHaveLength(1);
    const first = settled[0];
    expect(first?.kind).toBe('defect');
    expect(first === undefined ? undefined : defectOf(first)).toBeInstanceOf(ResourceOutsideOp);
    expect(acquire.calls).toHaveLength(0);
  });

  it(
    '[DL-140] work started by waitUntil keeps its own resource until that work settles, not until the starting op ends',
    async () => {
      const works: Promise<Result<unknown, unknown>>[] = [];
      const gate = deferred<undefined>();
      const held = deferred<undefined>();
      const release = recordingRelease();
      const detached = op('detached')(async (ctx) => {
        await ctx.use(resource(returning(handleOf('db')), release.fn));
        held.resolve(undefined);
        await gate.promise;
        return 'detached-done';
      });
      const block = op('block')(async (ctx) => {
        ctx.waitUntil(detached);
        await held.promise;
      });
      const outcome = await run(block, {}, { waitUntil: (work) => works.push(work) });
      expect(outcome.kind).toBe('ok');
      await flushAll();
      expect(release.calls).toHaveLength(0);
      gate.resolve(undefined);
      await Promise.all(works);
      expect(release.calls).toHaveLength(1);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[DL-260] a resource registered through all is released when the op ends and the pending use then rejects with ResourceOutsideOp',
    async () => {
      await withGates(['slow'], async (gates) => {
        const release = recordingRelease();
        const acquired = handleOf('db');
        const reported = deferred<undefined>();
        const slow = op('slow')(async () => {
          reported.resolve(undefined);
          await gates['slow']?.promise;
          return 1;
        });
        const landings: Promise<Landing>[] = [];
        const block = op('block')(async (ctx) => {
          landings.push(landing(ctx.use(all([resource(returning(acquired), release.fn), slow]))));
          await reported.promise;
          await flushAll();
          return 'done';
        });
        expect(await run(block)).toStrictEqual({ kind: 'ok', value: 'done' });
        expect(release.calls).toStrictEqual([[acquired]]);
        gates['slow']?.resolve(undefined);
        const seen = await landings[0];
        expect(rejectionOf(seen)).toBeInstanceOf(ResourceOutsideOp);
        expect(resolutionOf(seen)).toBeUndefined();
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[DL-260] the same with a release that throws X: the op ends with X and the pending use still rejects with ResourceOutsideOp',
    async () => {
      await withGates(['slow'], async (gates) => {
        const thrown = new Error('release-x');
        const reported = deferred<undefined>();
        const slow = op('slow')(async () => {
          reported.resolve(undefined);
          await gates['slow']?.promise;
          return 1;
        });
        const landings: Promise<Landing>[] = [];
        const block = op('block')(async (ctx) => {
          landings.push(
            landing(
              ctx.use(all([resource(returning(handleOf('db')), () => throwNow(thrown)), slow])),
            ),
          );
          await reported.promise;
          await flushAll();
          return 'done';
        });
        expect(await run(block)).toStrictEqual({ kind: 'defect', defect: thrown });
        gates['slow']?.resolve(undefined);
        expect(rejectionOf(await landings[0])).toBeInstanceOf(ResourceOutsideOp);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[DL-260] for every count of turns before the op returns, the release runs once and no use delivers a value whose release has started',
    async () => {
      for (let turns = 0; turns <= DELIVERY_SWEEP; turns += 1) {
        const release = recordingRelease();
        const startedAtSettle: number[] = [];
        const landings: Promise<Landing>[] = [];
        const block = op('block')(async (ctx) => {
          landings.push(
            landing(ctx.use(resource(returning(handleOf('db')), release.fn)), () =>
              startedAtSettle.push(release.calls.length),
            ),
          );
          for (let turn = 0; turn < turns; turn += 1) {
            await Promise.resolve();
          }
          return 'done';
        });
        expect(await run(block)).toStrictEqual({ kind: 'ok', value: 'done' });
        const seen = await landings[0];
        expect(release.calls).toHaveLength(1);
        if (resolutionOf(seen) !== undefined) {
          expect(startedAtSettle).toStrictEqual([0]);
        } else {
          expect(rejectionOf(seen)).toBeInstanceOf(ResourceOutsideOp);
        }
      }
    },
    SPEC_TIMEOUT_MS,
  );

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
      let received: unknown;
      const block = usingBlock(tempDir, async (dir) => {
        received = dir;
        await rm(dir, { recursive: true, force: true });
        return 'done';
      });
      const outcome = await run(block);
      expect(typeof received).toBe('string');
      expect(outcome).toStrictEqual({ kind: 'ok', value: 'done' });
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
      let receivedFile: unknown;
      const block = usingBlock(tempFile, async (held) => {
        receivedFile = held.file;
        seen = {
          content: await readFile(held.file, 'utf8'),
          file: held.file,
          dir: held.dir,
        };
        return 'done';
      });
      const outcome = await run(block);
      expect(typeof receivedFile).toBe('string');
      expect(outcome).toStrictEqual({ kind: 'ok', value: 'done' });
      expect(seen?.content).toBe('content');
      expect(seen?.file.endsWith('.txt')).toBe(true);
      expect(await exists(seen?.file ?? '')).toBe(false);
      expect(await exists(seen?.dir ?? '')).toBe(false);
    });
  });
});
