import { stat, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { CHECK_DEFAULTS } from '@better-effect/lint';
import { check, runCheckCommand } from '../src/check.ts';
import { checkAirlockTemplates } from '../src/check/airlock-templates.ts';
import { checkAirlocks } from '../src/check/airlocks.ts';
import { checkDuplicates } from '../src/check/jscpd.ts';
import { TEMPLATES } from '../src/generate.ts';
import type { ProjectInfo } from '../src/types.ts';
import { CLI_VERSION } from '../src/upgrade/run.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  FIXTURE_TSCONFIG,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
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

const FIXED_SLEEPS = SLEEPS.replace("'5 seconds'", '5_000');

const RESULT_RULE = '@better-effect/fallible-returns-result';

const READS_COUNT = 'function readCount(): number { return 1; }\n';

const COUNT_MESSAGE =
  'The function `readCount` is in an airlock file, but its return type is not a `Result` or an op, so a failure can leave the border as a throw. Fix: declare `Result<T, E>` as the return type of `readCount`';

const DEADLINE_RULE = '@better-effect/bound-hard-deadlines';

const UNBOUNDED_SCOPE = [
  "import { op, scope } from '@better-effect/core';",
  "const body = op('work')(async () => 1);",
  "export const task = scope(body, { onExit: 'abort' });",
  '',
].join('\n');

async function deadlineFiles(files: Readonly<Record<string, string>>): Promise<readonly string[]> {
  const dir = await makeProject(files);
  const result = await valueOfOp(
    check(await projectInfo(dir), { strict: true, json: false, duplicates: false }, realPorts),
  );
  return result.findings
    .filter((finding) => finding.rule === DEADLINE_RULE)
    .map((finding) => finding.file)
    .toSorted();
}

describe('checks for an airlock library', () => {
  it(
    '[CAL-01] [regression] strict lint reports app airlocks and accepts library airlocks',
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

  it('[CAL-02] [regression] CK-06 reads classify files from the library airlocks folder', async () => {
    const world = fakeWorld({
      files: {
        '/p/nx.json': '{}',
        '/p/libs/airlocks/src/http.ts': 'export const classify = () => "ready";',
      },
    });
    const findings = await valueOfOp(checkAirlocks(PROJECT, world.ports));
    expect(findings.map(({ rule, file }) => ({ rule, file }))).toStrictEqual([
      { rule: 'CK-06', file: 'libs/airlocks/src/http.ts' },
    ]);
  });

  it('[CAL-03] [regression] duplicate scanning includes the library folder', async () => {
    const world = fakeWorld({
      files: {
        '/p/nx.json': '{}',
        '/p/libs/airlocks/src/http.ts': 'export const classify = () => "ready";',
        '/p/.be-jscpd/jscpd-report.json': '{"duplicates":[]}',
        '/p/src/main.ts': 'export const main = true;',
      },
    });
    await valueOfOp(checkDuplicates(PROJECT, world.ports));
    expect(world.execCalls).toHaveLength(1);
    const args = world.execCalls[0]?.args ?? [];
    expect(args).toContain('libs/airlocks');
    for (const directory of ['src', 'libs/airlocks']) {
      expect(args.filter((word) => word === directory)).toStrictEqual([directory]);
    }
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
    '[CAL-04] [regression] check --fix --yes applies no edit to a generated airlock of the library and names it',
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
    '[CAL-05] [regression] an edited airlock of the library is one warning with the library path',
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

  it(
    '[CAL-06] an explicit error union is checked beside its classifier',
    async () => {
      const file = 'libs/airlocks/src/http.ts';
      const observations: string[][] = [];
      for (const workspaces of [[], ['libs/*']]) {
        for (const [result, include] of [
          ['other', '["libs"]'],
          ['timeout', '["libs","airlocks"]'],
        ] as const) {
          const dir = await makeProject({
            'package.json': JSON.stringify({ name: '@team/root', workspaces }),
            'nx.json': '{}',
            'tsconfig.json': FIXTURE_TSCONFIG.replace('["src","airlocks","*.ts"]', include),
            [file]: `export type HttpError = 'timeout';\nexport const classify = () => '${result}' as const;\n`,
          });
          const findings = await valueOfOp(checkAirlocks(await projectInfo(dir), realPorts));
          observations.push(findings.map((item) => `${item.rule} ${item.file}`));
          for (const folder of ['airlocks', 'libs/airlocks/src']) {
            expect(await realPorts.fs.exists(join(dir, folder, 'http.be-probe.ts'))).toBe(false);
          }
        }
      }
      const mismatch = ['CK-06 libs/airlocks/src/http.ts'];
      expect(observations).toStrictEqual([mismatch, [], mismatch, []]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[CAL-07] scan an existing package named airlocks just once', async () => {
    const world = fakeWorld({
      files: {
        '/p/airlocks/package.json': '{"name":"@team/doors"}',
        '/p/.be-jscpd/jscpd-report.json': '{"duplicates":[]}',
      },
    });
    const target = { ...PROJECT, packageJSON: { workspaces: ['airlocks'] } };
    await valueOfOp(checkDuplicates(target, world.ports));
    expect(world.execCalls[0]?.args.filter((word) => word === 'airlocks')).toStrictEqual([
      'airlocks',
    ]);
  });

  it('[CAL-08] diff receives the entire workspace path as one argument', async () => {
    for (const [parent, argument] of [
      ['shared libs', "'shared libs/airlocks/src/unknown.ts'"],
      ['a # b', "'a # b/airlocks/src/unknown.ts'"],
      ["team's", "'team'\\''s/airlocks/src/unknown.ts'"],
      ['-team', './-team/airlocks/src/unknown.ts'],
    ] as const) {
      const file = `${parent}/airlocks/src/unknown.ts`;
      const world = fakeWorld({ files: { [`/p/${file}`]: OLD_VERSION_LINE + SLEEPS } });
      const target = { ...PROJECT, packageJSON: { workspaces: [`${parent}/*`] } };
      const warnings = await valueOfOp(checkAirlockTemplates(target, world.ports));
      expect(warnings.map((item) => item.file)).toStrictEqual([file]);
      expect(warnings[0]?.message).toBe(
        `This file differs from the latest template (written from 0.0.1, latest ${CLI_VERSION}). The file is yours: check never overwrites it with the template. To see the difference run: node -e "import('@better-effect/cli').then(({ TEMPLATES }) => process.stdout.write(TEMPLATES['airlocks/unknown.ts'].text({ importStyle: 'packages', extension: '.ts' })))" | git diff --no-index ${argument} -`,
      );
    }
  });

  it(
    '[CAL-4722-1] strict lint requires a Result return type in a library airlock file',
    async () => {
      const dir = await makeProject({
        ...LIBRARY_BASE,
        [LIBRARY_OWN]: READS_COUNT,
        'src/own.ts': READS_COUNT,
      });
      const result = await valueOfOp(
        check(await projectInfo(dir), { strict: true, json: false, duplicates: false }, realPorts),
      );
      expect(result.presets).toStrictEqual(['strict']);
      expect(
        result.findings
          .filter((finding) => finding.rule === RESULT_RULE)
          .map(({ file, message }) => ({ file, message })),
      ).toStrictEqual([{ file: LIBRARY_OWN, message: COUNT_MESSAGE }]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CAL-4722-2] check --fix --yes holds a generated airlock reached through a root airlocks link',
    async () => {
      const held = OLD_VERSION_LINE + SLEEPS;
      const dir = await makeProject({
        ...LIBRARY_BASE,
        'package.json': '{"name":"@acme/root","workspaces":["libs/*"]}',
        'libs/airlocks/package.json': '{"name":"@acme/airlocks"}',
        [LIBRARY_UNKNOWN]: held,
        'legacy/unknown.ts': held,
        'legacy-other/unknown.ts': held,
        'legacy/own.ts': SLEEPS,
      });
      await symlink(join(dir, 'legacy'), join(dir, 'airlocks'));
      const outcome = await valueOfOp(
        runCheckCommand(['--fix', '--yes'], await projectInfo(dir), realPorts),
      );
      expect(await readFileText(dir, LIBRARY_UNKNOWN)).toBe(held);
      expect(await readFileText(dir, 'legacy-other/unknown.ts')).toBe(
        OLD_VERSION_LINE + FIXED_SLEEPS,
      );
      expect(await readFileText(dir, 'legacy/own.ts')).toBe(FIXED_SLEEPS);
      expect(await readFileText(dir, 'legacy/unknown.ts')).toBe(held);
      expect(
        outcome.lines.filter((line) => line.startsWith('check --fix: legacy/unknown.ts (')),
      ).toStrictEqual([
        'check --fix: legacy/unknown.ts (lint): a generated airlock is your file, so this edit was not applied. Make the edit by hand, or delete its version line to allow fixes.',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CAL-4722-3] [regression] a single app keeps its airlock findings and held fix lines',
    async () => {
      const held = OLD_VERSION_LINE + SLEEPS;
      const dir = await makeProject({
        'package.json': '{"name":"fixture"}',
        'tsconfig.json': PLAIN_TSCONFIG,
        'src/airlocks/own.ts': READS_COUNT,
        [LIBRARY_OWN]: READS_COUNT,
      });
      const project = await projectInfo(dir);
      const result = await valueOfOp(
        check(project, { strict: true, json: false, duplicates: false }, realPorts),
      );
      expect(
        result.findings
          .filter((finding) => finding.rule === RESULT_RULE)
          .map(({ file, message }) => ({ file, message })),
      ).toStrictEqual([{ file: 'src/airlocks/own.ts', message: COUNT_MESSAGE }]);
      await writeTree(dir, { 'airlocks/unknown.ts': held });
      const outcome = await valueOfOp(runCheckCommand(['--fix', '--yes'], project, realPorts));
      expect(
        await Promise.all(
          ['airlocks/unknown.ts', 'src/airlocks/own.ts', LIBRARY_OWN].map(async (file) =>
            readFileText(dir, file),
          ),
        ),
      ).toStrictEqual([held, READS_COUNT, READS_COUNT]);
      expect(
        outcome.lines.filter((line) => line.startsWith('check --fix: airlocks/unknown.ts (')),
      ).toStrictEqual([
        'check --fix: airlocks/unknown.ts (lint): a generated airlock is your file, so this edit was not applied. Make the edit by hand, or delete its version line to allow fixes.',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CAL-4304-1] the deadline rule reads every edge recipe of the library and keeps its own edges',
    async () => {
      await expect(
        deadlineFiles({
          ...LIBRARY_BASE,
          'libs/airlocks/src/lambda.ts': UNBOUNDED_SCOPE,
          'libs/airlocks/src/main.ts': UNBOUNDED_SCOPE,
          'libs/airlocks/src/workers.ts': UNBOUNDED_SCOPE,
          'libs/airlocks/src/lambda-local.ts': UNBOUNDED_SCOPE,
          'src/airlocks/lambda.ts': UNBOUNDED_SCOPE,
        }),
      ).resolves.toStrictEqual([
        'libs/airlocks/src/lambda.ts',
        'libs/airlocks/src/main.ts',
        'libs/airlocks/src/workers.ts',
        'src/airlocks/lambda.ts',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CAL-4304-2] [regression] a single app keeps the default edges of the deadline rule',
    async () => {
      await expect(
        deadlineFiles({
          'package.json': '{"name":"fixture"}',
          'tsconfig.json': PLAIN_TSCONFIG,
          'libs/airlocks/src/lambda.ts': UNBOUNDED_SCOPE,
          'airlocks/lambda.ts': UNBOUNDED_SCOPE,
        }),
      ).resolves.toStrictEqual(['airlocks/lambda.ts']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
