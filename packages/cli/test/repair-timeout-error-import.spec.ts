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
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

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
    const result = await promiseOfOp(repairLoop(await projectInfo(dir), realPorts));
    return { result, dir, text: await readFileText(dir, 'src/a.ts') };
  })();
  return pending;
}

function typeImports(text: string): readonly string[] {
  const names: string[] = [];
  for (const match of text.matchAll(/import type \{ ([^}]*) \} from '[^']+';/g)) {
    names.push(...(match[1] ?? '').split(',').map((name) => name.trim()));
  }
  return names.toSorted();
}

describe('cli/repair-timeout-error-import', () => {
  it(
    '[DL-114] the written spec names TimeoutLimitError and imports it',
    async () => {
      const { result, text } = await repaired();
      expect(text).toContain('op<{ errors:');
      expect(text).toContain('TimeoutLimitError');
      expect(text).not.toMatch(/\bTimeout\b/);
      expect(typeImports(text)).toStrictEqual(['Deps', 'ErrorOf', 'Op', 'TimeoutLimitError']);
      expect(result.remaining).toStrictEqual([]);
      expect(result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-114] a second repair changes nothing',
    async () => {
      const { dir, text } = await repaired();
      const again = await promiseOfOp(repairLoop(await projectInfo(dir), realPorts));
      expect(again.rounds).toBe(0);
      expect(again.changedFiles).toStrictEqual([]);
      expect(await readFileText(dir, 'src/a.ts')).toBe(text);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
