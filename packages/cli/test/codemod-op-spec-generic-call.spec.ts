import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

function source(use: string): string {
  return [
    "import { Effect } from 'effect';",
    '',
    'export class Boom {',
    "  readonly _tag = 'Boom';",
    '}',
    "const open = Effect.sync(() => '/tmp/x');",
    'const inner = (f: string) => Effect.fail(new Boom()).pipe(Effect.as(f));',
    'export const write = (v: string) =>',
    '  Effect.acquireUseRelease(',
    '    open,',
    `    (d) => ${use},`,
    '    (d) => Effect.sync(() => void d),',
    '  );',
    '',
  ].join('\n');
}

const CHECK = [
  "import type { Op } from '@better-effect/core';",
  "import { write } from './a.ts';",
  "import type { Boom } from './a.ts';",
  '',
  "export const checked: Op<undefined, Boom, never> = write('v');",
  '',
].join('\n');

interface Migrated {
  readonly first: string;
  readonly second: string;
  readonly errors: readonly unknown[];
  readonly tsc: string;
}

async function migrate(use: string): Promise<Migrated> {
  const dir = await makeProject({
    'src/a.ts': source(use),
    'src/check.ts': CHECK,
    'package.json': '{"type":"module"}',
  });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: ['src/a.ts'], plugin };
  const one = await promiseOfOp(runCodemod(options, realPorts));
  const first = await readFileText(dir, 'src/a.ts');
  await promiseOfOp(runCodemod(options, realPorts));
  const second = await readFileText(dir, 'src/a.ts');
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  return { first, second, errors: one.errors, tsc: checked.stdout + checked.stderr };
}

describe('codemod over acquireUseRelease returning a generic combinator call', () => {
  it(
    '[T-1338] the migrated file reads the inner spec and type-checks',
    async () => {
      const { first, errors, tsc } = await migrate('Effect.map(inner(d + v), () => undefined)');
      expect(errors).toStrictEqual([]);
      expect(tsc).toBe('');
      expect(first).toContain('ErrorOf<ReturnType<typeof inner>>');
      expect(first).not.toContain('typeof map');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1338] a second run changes nothing',
    async () => {
      const { first, second } = await migrate('Effect.map(inner(d + v), () => undefined)');
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1338] a use body that changes the error type is not given a wrong spec (exceptional)',
    async () => {
      const { first } = await migrate('Effect.mapError(inner(d + v), () => new Boom())');
      expect(first).not.toContain('typeof mapError');
      expect(first).not.toContain('typeof map>');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
