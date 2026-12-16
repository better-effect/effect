import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { unreachable } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check, runCheckCommand } from '../src/check.ts';
import { batchOf } from '../src/polish.ts';
import type { Ports } from '../src/ports.ts';
import { REPORT_DIR } from '../src/report.ts';
import type { CheckFinding, CheckResult } from '../src/types.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeStages } from '../src/upgrade.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  realPorts,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

const isFinding = (value: unknown): value is CheckFinding =>
  isRecord(value) &&
  typeof value['rule'] === 'string' &&
  typeof value['file'] === 'string' &&
  typeof value['message'] === 'string' &&
  (value['line'] === undefined || typeof value['line'] === 'number');

const OPTIONS = { strict: false, json: false, duplicates: false } as const;

const PACKAGE = JSON.stringify({
  name: 'removed',
  dependencies: { '@better-effect/core': '1.0.0' },
});

function lines(...text: readonly string[]): string {
  return [...text, ''].join('\n');
}

const REMOVED_IMPORTS = lines(
  "import { runOrThrow } from '@better-effect/core';",
  "import { deferred as later } from '@better-effect/kit/core';",
  "import { fromPromise } from '@better-effect/core';",
  'export const used = [runOrThrow, later, fromPromise];',
);

const NAMESPACE_CALL = lines(
  "import * as core from '@better-effect/core';",
  'export const keep = core.run;',
  'export const old = (task: Parameters<typeof core.run>[0]): unknown => core.runOrThrow(task);',
);

const REMOVED_PACKAGES = lines(
  "import { rewrite } from '@better-effect/codemod';",
  "import { mount } from '@better-effect/adapter-hono';",
  "import { other } from '@acme/adapter-hono';",
  "import { local } from './adapter-hono.ts';",
  "import { near } from '@better-effect/codemod-notes';",
  'export const used = [rewrite, mount, other, local, near];',
);

const OWN_NAMES: Readonly<Record<string, string>> = {
  'src/own.ts': lines(
    'export function deferred() {',
    '  return 1;',
    '}',
    'export const runOrThrow = deferred;',
  ),
  'src/relative.ts': lines(
    "import { deferred } from './own.ts';",
    "import * as own from './own.ts';",
    'export const used = [deferred(), own.runOrThrow()];',
  ),
  'src/platform.ts': lines(
    "import { fromPromise } from 'node:util';",
    'export const used = fromPromise;',
  ),
  'src/words.ts': lines(
    "import { run } from '@better-effect/core';",
    '// runOrThrow and fromPromise are gone',
    "export const text = 'import { deferred } from @better-effect/core; core.runOrThrow()';",
    'export const used = run;',
  ),
};

async function checked(files: Readonly<Record<string, string>>): Promise<CheckResult> {
  const dir = await makeProject({ 'package.json': PACKAGE, ...files });
  return promiseOfOp(check(await projectInfo(dir), OPTIONS, realPorts));
}

function removed(findings: readonly CheckFinding[]): readonly CheckFinding[] {
  return findings
    .filter((finding) => finding.rule === 'CK-12')
    .toSorted((a, b) => (a.line ?? 0) - (b.line ?? 0));
}

function placesOf(findings: readonly CheckFinding[]): readonly string[] {
  return findings.map((finding) => `${finding.file}:${String(finding.line)}`);
}

const QUIET_STAGES: Partial<UpgradeStages> = {
  preflight: async () =>
    Promise.resolve({
      ok: true,
      problems: [],
      gitSha: 'abc1234',
      node: { version: 'v24.0.0', engines: undefined, mismatch: false, allowed: false },
      exitCode: 0,
    }),
  codemod: async () =>
    Promise.resolve({
      passes: 1,
      changedFiles: [],
      residual: [],
      maxPassesReached: false,
      errors: [],
    }),
  compose: async () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
  generate: async () => Promise.resolve([]),
  planDependencies: () => ({ packageJsonPath: 'package.json', changes: [], install: false }),
  applyDependencies: async () =>
    Promise.resolve({ changes: [], installCode: undefined, installOutput: '', exitCode: 0 }),
  repair: async () =>
    Promise.resolve({
      rounds: 0,
      changedFiles: [],
      remaining: [],
      unknownFailureSites: [],
      exitCode: 0,
    }),
};

const QUIET_GIT: Ports = {
  ...realPorts,
  git: {
    isClean: async () => Promise.resolve(true),
    headSha: async () => Promise.resolve('abc1234'),
  },
};

afterAll(cleanupProjects);

describe('check removed exports', () => {
  it(
    '[CN-06] each import of a removed export is one CK-12 finding with its replacement',
    async () => {
      const result = await checked({ 'src/old.ts': REMOVED_IMPORTS });
      const found = removed(result.findings);
      expect(placesOf(found)).toStrictEqual(['src/old.ts:1', 'src/old.ts:2', 'src/old.ts:3']);
      expect(found[0]?.message).toBe(
        '`runOrThrow` was removed. Write `unwrap(await run(op))` instead.',
      );
      expect(found[1]?.message).toBe(
        '`deferred` was removed. Use a plain promise instead (`Promise.withResolvers()`).',
      );
      expect(found[2]?.message).toBe(
        '`fromPromise` was removed. Wrap the promise call in an airlock instead.',
      );
      expect(result.clean).toBe(false);
      expect(result.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CN-06] the command exits 1 and prints the finding in the check format',
    async () => {
      const dir = await makeProject({
        'package.json': PACKAGE,
        'src/old.ts':
          "export { used } from './x.ts';\nimport { deferred } from '@better-effect/core';\n",
        'src/x.ts': 'export const used = 1;\n',
      });
      const outcome = await promiseOfOp(runCheckCommand([], await projectInfo(dir), realPorts));
      expect(outcome.exitCode).toBe(1);
      expect(outcome.lines.filter((line) => line.startsWith('src/old.ts:2: CK-12: '))).toHaveLength(
        1,
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CN-07] a removed export used through a namespace import is found at the use',
    async () => {
      const result = await checked({ 'src/space.ts': NAMESPACE_CALL });
      const found = removed(result.findings);
      expect(placesOf(found)).toStrictEqual(['src/space.ts:3']);
      expect(found[0]?.message).toBe(
        '`runOrThrow` was removed. Write `unwrap(await run(op))` instead.',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CN-08] an import of a removed package is one finding and a lookalike name is none',
    async () => {
      const result = await checked({ 'src/gone.ts': REMOVED_PACKAGES });
      const found = removed(result.findings);
      expect(placesOf(found)).toStrictEqual(['src/gone.ts:1', 'src/gone.ts:2']);
      expect(found[0]?.message).toBe(
        '`@better-effect/codemod` was removed. Delete the import and use the replacement named in the migration guide.',
      );
      expect(found[1]?.message).toBe(
        '`@better-effect/adapter-hono` was removed. Delete the import and use the replacement named in the migration guide.',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CN-09] [regression] own names, platform imports and plain text are not findings',
    async () => {
      const result = await checked(OWN_NAMES);
      expect(removed(result.findings)).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CN-09] a file that does not parse is passed over and the others are still read',
    async () => {
      const result = await checked({
        'src/broken.ts': "import { deferred } from '@better-effect/core';\nexport const = ;\n",
        'src/old.ts':
          "import { deferred } from '@better-effect/core';\nexport const d = deferred;\n",
      });
      expect(placesOf(removed(result.findings))).toStrictEqual(['src/old.ts:1']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CN-15] upgrade fails on a removed export and records the finding in its report',
    async () => {
      const dir = await makeProject({
        'package.json': PACKAGE,
        'src/old.ts': REMOVED_IMPORTS,
      });
      const code = await promiseOfOp(
        upgrade(
          {
            cwd: dir,
            install: false,
            bench: false,
            reportDir: REPORT_DIR,
            timeout: 'wait-for-cleanup',
            importStyle: 'packages',
            allowNodeMismatch: false,
            stages: QUIET_STAGES,
          },
          QUIET_GIT,
        ),
      );
      expect(code).toBe(1);
      const written: unknown = JSON.parse(
        await readFile(join(dir, REPORT_DIR, 'report.json'), 'utf8'),
      );
      const findings =
        isRecord(written) && isRecord(written['check']) ? written['check']['findings'] : undefined;
      if (!Array.isArray(findings) || !findings.every(isFinding)) {
        return unreachable('report.json has no list of findings under "check"');
      }
      expect(removed(findings)).toHaveLength(3);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CN-15] the polish batch holds the removed export like any finding',
    async () => {
      const result = await checked({ 'src/old.ts': NAMESPACE_CALL });
      const batch = batchOf(result);
      expect(batch.total).toBe(2);
      expect(batch.text).toContain('src/old.ts:3: CK-12: ');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
