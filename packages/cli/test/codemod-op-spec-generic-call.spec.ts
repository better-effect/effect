/*
Feature: codemod writes an op spec that type-checks when the returned effect is a generic combinator call (T-1338, T-1332 follow-up)
  Source: ai-plans/bdd/lint/migrate-resources-op-spec-generic-call.feature.md
  As the migration CLI
  I want `acquireUseRelease` whose use body returns `map(inner(x), f)` to get the spec of `inner`
  So that the migrated file passes tsc (`ReturnType<typeof map>` erases the type arguments and widens the errors to unknown)

  Background:
    Given a real project with the workspace packages linked, one source file and a consumer file that expects `Op<undefined, Boom, never>`

  @T-1338 @router:src/cli/aws-secrets.ts
  Scenario: the migrated file has no query of `typeof map` and type-checks (valid)
    When the codemod runs
    Then there is no error, the spec reads `ReturnType<typeof inner>` and tsc reports nothing

  @T-1338
  Scenario: a second run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1338
  Scenario: a use body that changes the error type is left unconverted (invalid)
    Given the use body is `Effect.mapError(inner(d), f)`
    When the codemod runs
    Then the text keeps `Effect.acquireUseRelease` and holds no `typeof map`

Unit tests are generated from this BDD description.
*/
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
} from './support/project.ts';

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
  const one = await runCodemod(options, realPorts);
  const first = await readFileText(dir, 'src/a.ts');
  await runCodemod(options, realPorts);
  const second = await readFileText(dir, 'src/a.ts');
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  return { first, second, errors: one.errors, tsc: checked.stdout + checked.stderr };
}

describe('codemod over acquireUseRelease returning a generic combinator call', () => {
  it('[T-1338] the migrated file reads the inner spec and type-checks', async () => {
    const { first, errors, tsc } = await migrate('Effect.map(inner(d + v), () => undefined)');
    expect(errors).toEqual([]);
    expect(tsc).toBe('');
    expect(first).toContain('ErrorOf<ReturnType<typeof inner>>');
    expect(first).not.toContain('typeof map');
  });

  it('[T-1338] a second run changes nothing', async () => {
    const { first, second } = await migrate('Effect.map(inner(d + v), () => undefined)');
    expect(second).toBe(first);
  });

  it('[T-1338] a use body that changes the error type is not given a wrong spec (exceptional)', async () => {
    const { first } = await migrate('Effect.mapError(inner(d + v), () => new Boom())');
    expect(first).not.toContain('typeof mapError');
    expect(first).not.toContain('typeof map>');
  });
});
