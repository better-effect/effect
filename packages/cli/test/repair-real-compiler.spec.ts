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
import { lineOf, remainingSites, siteAt } from './support/use-diagnostics.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

const REAL_COMPILER_TIMEOUT_MS = 120_000;
const FILE = 'src/a.ts';

const SHARED = [
  'export class Boom {',
  "  readonly name = 'Boom';",
  '}',
  'export interface Db {',
  '  query(sql: string): string;',
  '}',
  'export const failing = (target: string) =>',
  "  op<{ errors: Boom }>('failing')(async ({ fail }) => fail(new Boom()));",
  'export const reading = (target: string) =>',
  "  op<{ deps: { db: Db } }>('reading')(async ({ deps }) => deps.db.query(target));",
  'export const both = (target: string) =>',
  "  op<{ errors: Boom; deps: { db: Db } }>('both')(async ({ deps, fail }) => {",
  '    if (target === "") return fail(new Boom());',
  '    return deps.db.query(target);',
  '  });',
];

const MISSING_ERROR = [
  "import { op } from '@better-effect/core';",
  ...SHARED,
  "export const caller = op('caller')(async ({ use }) => use(failing('x')));",
  '',
].join('\n');

const MISSING_DEP = [
  "import { op } from '@better-effect/core';",
  ...SHARED,
  "export const caller = op('caller')(async ({ use }) => use(reading('x')));",
  '',
].join('\n');

const MISSING_BOTH = [
  "import { op } from '@better-effect/core';",
  ...SHARED,
  "export const caller = op('caller')(async ({ use }) => use(both('x')));",
  '',
].join('\n');

const UNNAMEABLE = [
  "import { op } from '@better-effect/core';",
  'declare const flag: boolean;',
  "export const pick = op('pick')(async ({ use }) =>",
  "  use(flag ? op<{ errors: { readonly name: 'A' } }>('a')(async () => 1) : op('b')(async () => 1)),",
  ');',
  '',
].join('\n');

interface Repaired {
  readonly dir: string;
  readonly result: RepairResult;
  readonly text: string;
}

async function repair(source: string): Promise<Repaired> {
  const dir = await makeProject({ [FILE]: source, 'package.json': '{"type":"module"}' });
  await linkWorkspace(dir, ['core']);
  const result = await promiseOfOp(repairLoop(await projectInfo(dir), realPorts));
  return { dir, result, text: await readFileText(dir, FILE) };
}

function once(source: string): () => Promise<Repaired> {
  let pending: Promise<Repaired> | undefined;
  return async () => {
    pending ??= repair(source);
    return pending;
  };
}

const missingError = once(MISSING_ERROR);
const missingDep = once(MISSING_DEP);
const missingBoth = once(MISSING_BOTH);
const unnameable = once(UNNAMEABLE);

describe('repair of a use call against the real compiler', () => {
  it(
    '[RC-01] [regression] a missing error is added from real compiler output and the next round is clean',
    async () => {
      const { result, text } = await missingError();
      expect(text).toContain("op<{ errors: ErrorOf<ReturnType<typeof failing>> }>('caller')");
      expect(result.remaining).toStrictEqual([]);
      expect(result.exitCode).toBe(0);
    },
    REAL_COMPILER_TIMEOUT_MS,
  );

  it(
    '[RC-02] [regression] a missing dep is added from real compiler output and the next round is clean',
    async () => {
      const { result, text } = await missingDep();
      expect(text).toContain("op<{ deps: Deps<ReturnType<typeof reading>> }>('caller')");
      expect(result.remaining).toStrictEqual([]);
      expect(result.exitCode).toBe(0);
    },
    REAL_COMPILER_TIMEOUT_MS,
  );

  it(
    '[RC-03] [regression] an error and a dep missing in one use are both added',
    async () => {
      const { result, text } = await missingBoth();
      expect(text).toContain(
        "op<{ errors: ErrorOf<ReturnType<typeof both>>; deps: Deps<ReturnType<typeof both>> }>('caller')",
      );
      expect(result.remaining).toStrictEqual([]);
      expect(result.exitCode).toBe(0);
    },
    REAL_COMPILER_TIMEOUT_MS,
  );

  it(
    '[RC-04] [regression] a second repair changes nothing',
    async () => {
      const { dir, text } = await missingBoth();
      const again = await promiseOfOp(repairLoop(await projectInfo(dir), realPorts));
      expect(again.rounds).toBe(0);
      expect(again.changedFiles).toStrictEqual([]);
      expect(again.exitCode).toBe(0);
      expect(await readFileText(dir, FILE)).toBe(text);
    },
    REAL_COMPILER_TIMEOUT_MS,
  );

  it(
    '[RC-05] [regression] an error type that cannot be named is left and reported as an argument mismatch',
    async () => {
      const { result, text } = await unnameable();
      expect(text).toBe(UNNAMEABLE);
      expect(remainingSites(result)).toStrictEqual([siteAt(FILE, lineOf(UNNAMEABLE, 'use(flag'))]);
      expect(result.exitCode).toBe(3);
    },
    REAL_COMPILER_TIMEOUT_MS,
  );
});
