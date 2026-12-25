import { afterAll, describe, expect, it } from '@rstest/core';
import { CHECK_DEFAULTS } from '@better-effect/lint';
import { check } from '../src/check.ts';
import { checkAirlocks } from '../src/check/airlocks.ts';
import { checkDuplicates } from '../src/check/jscpd.ts';
import type { ProjectInfo } from '../src/types.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const PLAIN_TSCONFIG: string = JSON.stringify({
  compilerOptions: { strict: true, noEmit: true },
});

const libraryPlacement = {
  kind: 'library' as const,
  folder: 'libs/airlocks',
  moduleFolder: 'libs/airlocks/src',
  policiesFile: 'libs/airlocks/src/policies.ts',
  evidence: 'nx.json',
  name: '@fixture/airlocks',
  isLinked: true,
  packages: [],
};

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
        'tsconfig.json': PLAIN_TSCONFIG,
        'libs/airlocks/src/http.ts': source,
        'src/memo.ts': source,
      });
      const project = await projectInfo(dir, {
        airlocks: { ...libraryPlacement },
      });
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
    const project: ProjectInfo = {
      cwd: '/p',
      tsconfig: 'tsconfig.json',
      packageJson: {},
      bundlerEntries: [],
      importStyle: 'packages',
      extension: '.ts',
      airlocks: { ...libraryPlacement, name: '@acme/airlocks' },
    };
    const world = fakeWorld({
      files: { '/p/libs/airlocks/src/http.ts': 'export const classify = () => "ready";' },
    });
    await expect(valueOfOp(checkAirlocks(project, world.ports))).resolves.toHaveLength(1);
  });

  it('[CAL-03] duplicate scanning includes the library folder', async () => {
    const project: ProjectInfo = {
      cwd: '/p',
      tsconfig: 'tsconfig.json',
      packageJson: {},
      bundlerEntries: [],
      importStyle: 'packages',
      extension: '.ts',
      airlocks: { ...libraryPlacement, name: '@acme/airlocks' },
    };
    const world = fakeWorld({
      files: {
        '/p/libs/airlocks/src/http.ts': 'export const classify = () => "ready";',
        '/p/.be-jscpd/jscpd-report.json': '{"duplicates":[]}',
      },
    });
    await valueOfOp(checkDuplicates(project, world.ports));
    expect(world.execCalls[0]?.args).toContain('libs/airlocks');
  });

  it('[CAL-03] [regression] a single app retains the root duplicate scan arguments', async () => {
    const project: ProjectInfo = {
      cwd: '/p',
      tsconfig: 'tsconfig.json',
      packageJson: {},
      bundlerEntries: [],
      importStyle: 'packages',
      extension: '.ts',
      airlocks: {
        kind: 'app-folder',
        folder: 'airlocks',
        moduleFolder: 'airlocks',
        policiesFile: 'src/policies.ts',
        evidence: 'single-app layout',
      },
    };
    const world = fakeWorld({
      files: {
        '/p/airlocks/http.ts': 'export const classify = () => "ready";',
        '/p/.be-jscpd/jscpd-report.json': '{"duplicates":[]}',
      },
    });
    await valueOfOp(checkDuplicates(project, world.ports));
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
});
