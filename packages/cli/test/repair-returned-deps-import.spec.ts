/*
Feature: repair imports exactly the core type names a written op spec uses as types (T-1388)
  As the repair stage of the migration CLI, which writes the entry lint's `callSpecOf` gives for a `use(...)` argument
  I want the added `import type` to list every core type the new spec text names in a type position (now including
    `ReturnedDeps` of a `recover` with named handlers), and nothing else
  So that the repaired file type-checks: no `Cannot find name 'ReturnedDeps'`, no import of a TypeScript built-in, and
    no type import that clashes with a local value the spec only reads through `typeof`

  Background:
    Given a real project with the workspace core linked, real tsc and the repair loop with the real ports
    And `deliver(t)` is an op with errors `Boom | Missing` and deps `{ db: Db }`, the handler `onBoom` returns an op
      with errors `Other` and deps `{ log: Log }`, the handler `onMissing` returns a plain string, and every
      enclosing op starts without a spec

  @T-1388
  Scenario: a recover with named handlers gets its entries and the `ReturnedDeps` import (valid)
    Given `use(recover(deliver(target), { Boom: onBoom, Missing: onMissing }))` and
      `use(recover(deliver(target), { Boom: onBoom }))`
    When repair runs
    Then the specs name `ReturnedDeps<ReturnType<typeof onBoom>>`
    And the core type imports of the file are exactly `Deps`, `ErrorOf` and `ReturnedDeps`
    And a consumer that pins the first op to errors `Other`, deps `{ db: Db } & { log: Log }` and the second to
      errors `Missing | Other`, deps `{ db: Db } & { log: Log }` type-checks, the exit code is 0 and nothing remains

  @T-1388
  Scenario: TypeScript built-ins the spec uses are never imported (valid)
    Given the repaired file of the first scenario, whose spec uses `Exclude` and `ReturnType`
    Then no import names `Exclude` or `ReturnType`

  @T-1388
  Scenario: a second repair changes nothing (idempotent)
    Given the project the first repair wrote
    When repair runs again
    Then no round runs and the text is the same

  @T-1388
  Scenario: a core type the file already imports is not imported again (valid)
    Given the file already has `import type { ReturnedDeps } from '@better-effect/core'`
    When repair writes the same recover entries
    Then `ReturnedDeps` is imported once, the added import lists only `Deps` and `ErrorOf`, and the exit code is 0

  @T-1388
  Scenario: an inline-arrow handler keeps the fallback and imports no `ReturnedDeps` (invalid)
    Given `use(recover(deliver(target), { Boom: onBoom, Missing: () => 'fallback' }))`
    When repair runs
    Then the spec is `{ errors: Other; deps: Deps<ReturnType<typeof deliver>> }`, the text names no `ReturnedDeps`
    And the core type imports are exactly `Deps`, `use: dep not declared: log` remains and the exit code is 3

  @T-1388
  Scenario: a local value named like a core type, read only through `typeof`, is not imported (exceptional)
    Given the file declares `const TimeoutLimitError = (_error: Boom) => 'late'` and the site
      `use(recover(deliver(target), { Boom: TimeoutLimitError }))`
    When repair runs
    Then the spec names `ReturnedDeps<ReturnType<typeof TimeoutLimitError>>`, no import names `TimeoutLimitError`
    And there is no "Import declaration conflicts" diagnostic, nothing remains and the exit code is 0

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { repairLoop } from '../src/repair.ts';
import type { RepairResult } from '../src/repair.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const SHARED = [
  'export class Boom {',
  "  readonly name = 'Boom';",
  '}',
  'export class Missing {',
  "  readonly name = 'Missing';",
  '}',
  'export class Other {',
  "  readonly name = 'Other';",
  '}',
  'export interface Db {',
  '  query(sql: string): string;',
  '}',
  'export interface Log {',
  '  info(message: string): void;',
  '}',
  'export const deliver = (target: string) =>',
  "  op<{ errors: Boom | Missing; deps: { db: Db } }>('deliver')(async ({ deps }) =>",
  '    deps.db.query(target),',
  '  );',
  'export const onBoom = (_error: Boom) =>',
  "  op<{ errors: Other; deps: { log: Log } }>('on_boom')(async ({ deps }) => deps.log.info('boom'));",
  "export const onMissing = (_error: Missing) => 'fallback';",
];

const HANDLED_SITES = [
  'export const routed = (target: string) =>',
  "  op('routed')(async ({ use }) =>",
  '    use(recover(deliver(target), { Boom: onBoom, Missing: onMissing })),',
  '  );',
  'export const partial = (target: string) =>',
  "  op('partial')(async ({ use }) => use(recover(deliver(target), { Boom: onBoom })));",
];

const VALID = [
  "import { op, recover } from '@better-effect/core';",
  ...SHARED,
  ...HANDLED_SITES,
  '',
].join('\n');

const CONSUMER = [
  "import type { Deps, ErrorOf } from '@better-effect/core';",
  "import type { Db, Log, Missing, Other, partial, routed } from './a.ts';",
  '',
  'type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;',
  'type R<F extends (...args: never[]) => unknown> = ReturnType<F>;',
  '',
  'export const routedErrors: Same<ErrorOf<R<typeof routed>>, Other> = true;',
  'export const routedDeps: Same<Deps<R<typeof routed>>, { db: Db } & { log: Log }> = true;',
  'export const partialErrors: Same<ErrorOf<R<typeof partial>>, Missing | Other> = true;',
  'export const partialDeps: Same<Deps<R<typeof partial>>, { db: Db } & { log: Log }> = true;',
  '',
].join('\n');

const PREIMPORTED = [
  "import { op, recover } from '@better-effect/core';",
  "import type { ReturnedDeps } from '@better-effect/core';",
  ...SHARED,
  ...HANDLED_SITES,
  '',
].join('\n');

const INVALID = [
  "import { op, recover } from '@better-effect/core';",
  ...SHARED,
  'export const mixed = (target: string) =>',
  "  op('mixed')(async ({ use }) =>",
  "    use(recover(deliver(target), { Boom: onBoom, Missing: () => 'fallback' })),",
  '  );',
  '',
].join('\n');

const EXCEPTIONAL = [
  "import { op, recover } from '@better-effect/core';",
  ...SHARED,
  "const TimeoutLimitError = (_error: Boom) => 'late';",
  'export const timed = (target: string) =>',
  "  op('timed')(async ({ use }) => use(recover(deliver(target), { Boom: TimeoutLimitError })));",
  '',
].join('\n');

interface Repaired {
  readonly dir: string;
  readonly result: RepairResult;
  readonly text: string;
}

async function repair(files: Readonly<Record<string, string>>): Promise<Repaired> {
  const dir = await makeProject({ ...files, 'package.json': '{"type":"module"}' });
  await linkWorkspace(dir, ['core']);
  const result = await repairLoop(await projectInfo(dir), realPorts);
  return { dir, result, text: await readFileText(dir, 'src/a.ts') };
}

function once(files: Readonly<Record<string, string>>): () => Promise<Repaired> {
  let pending: Promise<Repaired> | undefined;
  return () => {
    pending ??= repair(files);
    return pending;
  };
}

const valid = once({ 'src/a.ts': VALID, 'src/check.ts': CONSUMER });
const preimported = once({ 'src/a.ts': PREIMPORTED });
const invalid = once({ 'src/a.ts': INVALID });
const exceptional = once({ 'src/a.ts': EXCEPTIONAL });

/** Names of every `import type { ... }` statement of `text`, from any module. */
function typeImports(text: string): readonly string[] {
  const names: string[] = [];
  for (const match of text.matchAll(/import type \{ ([^}]*) \} from '[^']+';/g)) {
    names.push(...(match[1] ?? '').split(',').map((name) => name.trim()));
  }
  return names.sort();
}

/** The `use: ... not declared` messages of the diagnostics left after repair (other messages as is), sorted. */
function remainingMessages(result: RepairResult): readonly string[] {
  return result.remaining
    .map((diagnostic) => /"(use: [^"]+)"/.exec(diagnostic.message)?.[1] ?? diagnostic.message)
    .sort();
}

describe('repair imports the core type names a written op spec uses', () => {
  it('[T-1388] a recover with named handlers gets its entries and the ReturnedDeps import', async () => {
    const { result, text } = await valid();
    expect(text).toContain(
      "op<{ errors: Exclude<ErrorOf<ReturnType<typeof deliver>>, { readonly name: 'Boom' | 'Missing' }> | ErrorOf<ReturnType<typeof onBoom>> | ErrorOf<ReturnType<typeof onMissing>>; deps: Deps<ReturnType<typeof deliver>> & ReturnedDeps<ReturnType<typeof onBoom>> & ReturnedDeps<ReturnType<typeof onMissing>> }>('routed')",
    );
    expect(text).toContain(
      "op<{ errors: Exclude<ErrorOf<ReturnType<typeof deliver>>, { readonly name: 'Boom' }> | ErrorOf<ReturnType<typeof onBoom>>; deps: Deps<ReturnType<typeof deliver>> & ReturnedDeps<ReturnType<typeof onBoom>> }>('partial')",
    );
    expect(typeImports(text)).toEqual(['Deps', 'ErrorOf', 'ReturnedDeps']);
    expect(remainingMessages(result)).toEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it('[T-1388] TypeScript built-ins the spec uses are never imported', async () => {
    const { text } = await valid();
    expect(text).toContain('Exclude<');
    expect(text).toContain('ReturnType<');
    expect(typeImports(text)).not.toContain('Exclude');
    expect(typeImports(text)).not.toContain('ReturnType');
  });

  it('[T-1388] a second repair changes nothing', async () => {
    const { dir, text } = await valid();
    const again = await repairLoop(await projectInfo(dir), realPorts);
    expect(again.rounds).toBe(0);
    expect(again.changedFiles).toEqual([]);
    expect(again.exitCode).toBe(0);
    expect(await readFileText(dir, 'src/a.ts')).toBe(text);
  });

  it('[T-1388] a core type the file already imports is not imported again', async () => {
    const { result, text } = await preimported();
    expect(text).toContain('ReturnedDeps<ReturnType<typeof onBoom>>');
    expect(typeImports(text)).toEqual(['Deps', 'ErrorOf', 'ReturnedDeps']);
    expect(text).toContain("import type { ReturnedDeps } from '@better-effect/core';");
    expect(remainingMessages(result)).toEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it('[T-1388] an inline-arrow handler keeps the fallback and imports no ReturnedDeps (invalid)', async () => {
    const { result, text } = await invalid();
    expect(text).toContain(
      "op<{ errors: Other; deps: Deps<ReturnType<typeof deliver>> }>('mixed')",
    );
    expect(text).not.toContain('ReturnedDeps');
    expect(typeImports(text)).toEqual(['Deps']);
    expect(remainingMessages(result)).toEqual(['use: dep not declared: log']);
    expect(result.exitCode).toBe(3);
  });

  it('[T-1388] a local value named like a core type, read only through typeof, is not imported (exceptional)', async () => {
    const { result, text } = await exceptional();
    expect(text).toContain('ReturnedDeps<ReturnType<typeof TimeoutLimitError>>');
    expect(typeImports(text)).toEqual(['Deps', 'ErrorOf', 'ReturnedDeps']);
    expect(remainingMessages(result).join('\n')).not.toContain('Import declaration conflicts');
    expect(remainingMessages(result)).toEqual([]);
    expect(result.exitCode).toBe(0);
  });
});
