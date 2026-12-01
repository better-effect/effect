/*
Feature: cli/repair-timeout-error-import
  As the repair stage of the migration CLI
  I want the op spec it writes for `timeout(...)` to name `TimeoutLimitError` and import it from core
  So that a repaired file type-checks against the core that only exports `TimeoutLimitError`

  Governing rules: DL-114 (`Timeout` becomes `TimeoutLimitError { ms }`), T-1388 (repair imports exactly the core types a
  written spec names).

  Background:
    Given a real project with the workspace core linked, real tsc and the repair loop with the real ports
    And `inner(t)` is an op with errors `Boom` and deps `{ db: Db }`
    And an enclosing op without a spec wraps `use(timeout(inner(target), 100))`

  Scenario: the written spec names TimeoutLimitError and imports it (valid)
    When repair runs
    Then the written spec names `TimeoutLimitError` and no bare `Timeout`
    And the core type imports of the file are exactly `Deps`, `ErrorOf`, `Op` and `TimeoutLimitError`
    And nothing remains and the exit code is 0

  Scenario: a second repair changes nothing (idempotent)
    Given the project the first repair wrote
    When repair runs again
    Then no round runs and the text is the same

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

const SOURCE = [
  "import { op, timeout } from '@better-effect/core';",
  'export class Boom {',
  "  readonly name = 'Boom';",
  '}',
  'export interface Db {',
  '  query(sql: string): string;',
  '}',
  'export const inner = (target: string) =>',
  "  op<{ errors: Boom; deps: { db: Db } }>('inner')(async ({ deps }) => deps.db.query(target));",
  'export const timed = (target: string) =>',
  "  op('timed')(async ({ use }) => use(timeout(inner(target), 100)));",
  '',
].join('\n');

interface Repaired {
  readonly result: RepairResult;
  readonly dir: string;
  readonly text: string;
}

let pending: Promise<Repaired> | undefined;

async function repaired(): Promise<Repaired> {
  pending ??= (async () => {
    const dir = await makeProject({
      'src/a.ts': SOURCE,
      'package.json': '{"type":"module"}',
    });
    await linkWorkspace(dir, ['core']);
    const result = await repairLoop(await projectInfo(dir), realPorts);
    return { result, dir, text: await readFileText(dir, 'src/a.ts') };
  })();
  return pending;
}

function typeImports(text: string): readonly string[] {
  const names: string[] = [];
  for (const match of text.matchAll(/import type \{ ([^}]*) \} from '[^']+';/g)) {
    names.push(...(match[1] ?? '').split(',').map((name) => name.trim()));
  }
  return names.sort();
}

describe('cli/repair-timeout-error-import', () => {
  it('[DL-114] the written spec names TimeoutLimitError and imports it', async () => {
    const { result, text } = await repaired();
    expect(text).toContain('op<{ errors:');
    expect(text).toContain('TimeoutLimitError');
    expect(text).not.toMatch(/\bTimeout\b/);
    expect(typeImports(text)).toEqual(['Deps', 'ErrorOf', 'Op', 'TimeoutLimitError']);
    expect(result.remaining).toEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it('[DL-114] a second repair changes nothing', async () => {
    const { dir, text } = await repaired();
    const again = await repairLoop(await projectInfo(dir), realPorts);
    expect(again.rounds).toBe(0);
    expect(again.changedFiles).toEqual([]);
    expect(await readFileText(dir, 'src/a.ts')).toBe(text);
  });
});
