import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { CHECK_DEFAULTS } from '@better-effect/lint';
import { check, runCheckCommand } from '../src/check.ts';
import { checkAirlocks } from '../src/check/airlocks.ts';
import { checkDuplicates } from '../src/check/jscpd.ts';
import { TEMPLATES } from '../src/generate.ts';
import type { ProjectInfo } from '../src/types.ts';
import { CLI_VERSION } from '../src/upgrade/run.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const PLAIN_TSCONFIG: string = JSON.stringify({
  compilerOptions: { strict: true, noEmit: true },
});

const PROJECT: ProjectInfo = {
  cwd: '/p',
  tsconfig: 'tsconfig.json',
  packageJSON: {},
  bundlerEntries: [],
  importStyle: 'packages',
  extension: '.ts',
};

const LIBRARY_BASE = {
  'package.json': '{"name":"@acme/root"}',
  'nx.json': '{}',
  'tsconfig.json': PLAIN_TSCONFIG,
  'src/a.ts': 'export const a = 1;\n',
};

const OLD_VERSION_LINE = '// better-effect template airlocks/unknown.ts 0.0.1\n';

const LIBRARY_UNKNOWN = 'libs/airlocks/src/unknown.ts';

const LIBRARY_OWN = 'libs/airlocks/src/own.ts';

const SLEEPS =
  "import { sleep } from '@better-effect/core';\nexport const wait = () => sleep('5 seconds');\n";

const TEMPLATE_RULE = 'be/airlock-differs-from-template';

describe('checks for an airlock library', () => {
  it(
    '[CAL-01] strict lint reports app airlocks and accepts library airlocks',
    async () => {
      const source = [
        "import { airlock } from '@better-effect/core';",
        "export const value = airlock(async () => 1, { classify: () => 'ok' });",
        '',
      ].join('\n');
      const dir = await makeProject({
        'package.json': '{"name":"fixture"}',
        'nx.json': '{}',
        'tsconfig.json': PLAIN_TSCONFIG,
        'libs/airlocks/src/http.ts': source,
        'src/memo.ts': source,
      });
      const project = await projectInfo(dir);
      const result = await valueOfOp(check(project, { strict: true, json: false }, realPorts));
      expect(
        result.findings
          .filter((finding) => finding.rule === '@better-effect/airlock-at-edges')
          .map((finding) => finding.file),
      ).toStrictEqual(['src/memo.ts']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[CAL-02] CK-06 reads classify files from the library airlocks folder', async () => {
    const world = fakeWorld({
      files: {
        '/p/nx.json': '{}',
        '/p/libs/airlocks/src/http.ts': 'export const classify = () => "ready";',
      },
    });
    await expect(valueOfOp(checkAirlocks(PROJECT, world.ports))).resolves.toHaveLength(1);
  });

  it('[CAL-03] duplicate scanning includes the library folder', async () => {
    const world = fakeWorld({
      files: {
        '/p/nx.json': '{}',
        '/p/libs/airlocks/src/http.ts': 'export const classify = () => "ready";',
        '/p/.be-jscpd/jscpd-report.json': '{"duplicates":[]}',
      },
    });
    await valueOfOp(checkDuplicates(PROJECT, world.ports));
    expect(world.execCalls[0]?.args).toContain('libs/airlocks');
  });

  it('[CAL-308-1] [regression] a single app retains the root duplicate scan arguments', async () => {
    const world = fakeWorld({
      files: {
        '/p/airlocks/http.ts': 'export const classify = () => "ready";',
        '/p/.be-jscpd/jscpd-report.json': '{"duplicates":[]}',
      },
    });
    await valueOfOp(checkDuplicates(PROJECT, world.ports));
    expect(world.execCalls[0]?.args.slice(1)).toStrictEqual([
      'airlocks',
      '--min-tokens',
      String(CHECK_DEFAULTS.duplicateMinTokens),
      '--min-lines',
      String(CHECK_DEFAULTS.duplicateMinLines),
      '--format',
      'typescript',
      '--ignore',
      '**/*.spec.ts,**/*.test.ts,**/test/**,**/tests/**,**/*.d.ts,**/node_modules/**',
      '--absolute',
      '--silent',
      '--reporters',
      'json',
      '--output',
      '/p/.be-jscpd',
    ]);
  });

  it(
    '[CAL-04] check --fix --yes applies no edit to a generated airlock of the library and names it',
    async () => {
      const held = OLD_VERSION_LINE + SLEEPS;
      const dir = await makeProject({
        ...LIBRARY_BASE,
        [LIBRARY_UNKNOWN]: held,
        [LIBRARY_OWN]: SLEEPS,
      });
      const before = await stat(join(dir, LIBRARY_UNKNOWN), { bigint: true });
      const outcome = await valueOfOp(
        runCheckCommand(['--fix', '--yes'], await projectInfo(dir), realPorts),
      );
      const after = await stat(join(dir, LIBRARY_UNKNOWN), { bigint: true });
      expect(await readFileText(dir, LIBRARY_UNKNOWN)).toBe(held);
      expect(after.mtimeNs).toBe(before.mtimeNs);
      expect(await readFileText(dir, LIBRARY_OWN)).not.toContain('5 seconds');
      expect(
        outcome.lines.filter((line) => line.startsWith(`check --fix: ${LIBRARY_UNKNOWN} (`)),
      ).toStrictEqual([
        `check --fix: ${LIBRARY_UNKNOWN} (lint): a generated airlock is your file, so this edit was not applied. Make the edit by hand, or delete its version line to allow fixes.`,
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CAL-05] an edited airlock of the library is one warning with the library path',
    async () => {
      const template = TEMPLATES['airlocks/unknown.ts'].text({
        importStyle: 'packages',
        extension: '.ts',
      });
      const dir = await makeProject({
        ...LIBRARY_BASE,
        [LIBRARY_UNKNOWN]: `${OLD_VERSION_LINE}${template}export const mine = 1;\n`,
      });
      const result = await valueOfOp(
        check(await projectInfo(dir), { strict: false, json: false, duplicates: false }, realPorts),
      );
      const warnings = result.warnings.filter(({ rule }) => rule === TEMPLATE_RULE);
      expect(warnings.map(({ file }) => file)).toStrictEqual([LIBRARY_UNKNOWN]);
      expect(warnings[0]?.message).toBe(
        `This file differs from the latest template (written from 0.0.1, latest ${CLI_VERSION}). The file is yours: check never overwrites it with the template. To see the difference run: node -e "import('@better-effect/cli').then(({ TEMPLATES }) => process.stdout.write(TEMPLATES['airlocks/unknown.ts'].text({ importStyle: 'packages', extension: '.ts' })))" | git diff --no-index ${LIBRARY_UNKNOWN} -`,
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
