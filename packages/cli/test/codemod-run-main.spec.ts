import { unreachable } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions } from '../src/upgrade.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  PIPELINE_TEST_TIMEOUT_MS,
  readFileText,
  realPorts,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const MAIN_FILE = 'src/main.ts';
const MAIN = `import { NodeRuntime } from '@effect/platform-node';
import { program } from './program.ts';

NodeRuntime.runMain(program);
`;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

function listAt(value: unknown, key: string): readonly unknown[] {
  const list: unknown = isRecord(value) ? value[key] : undefined;
  return Array.isArray(list) ? list : unreachable(`report.json has no list ${key}`);
}

function modulesOf(text: string, file: string): readonly unknown[] {
  const report: unknown = JSON.parse(text);
  return listAt(report, 'files')
    .filter((entry) => isRecord(entry) && entry['file'] === file)
    .flatMap((entry) => listAt(entry, 'sites'))
    .map((site) => {
      const from = isRecord(site) ? site['from'] : undefined;
      return isRecord(from) ? from['module'] : undefined;
    });
}

describe('the codemod of a Node entry file', () => {
  it(
    '[RMC-30] the entry file calls runMain of the core package and NodeRuntime is gone',
    async () => {
      const dir = await makeProject({ [MAIN_FILE]: MAIN });
      const result = await valueOfOp(
        runCodemod({ cwd: dir, files: [MAIN_FILE], plugin: await loadRealPlugin() }, realPorts),
      );
      expect(result.errors).toStrictEqual([]);
      const text = await readFileText(dir, MAIN_FILE);
      expect(text).toContain('\nrunMain(program);\n');
      expect(text).toContain("import { runMain } from '@better-effect/core';");
      expect(text).not.toContain('NodeRuntime');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[RMC-32] report.json lists the rewritten call under NodeRuntime.runMain',
    async () => {
      const dir = await makeProject({
        [MAIN_FILE]: MAIN,
        'src/program.ts':
          "import { op } from '@better-effect/core';\nexport const program = op('program')(async () => 1);\n",
        'package.json': JSON.stringify({ type: 'module' }),
        'pnpm-lock.yaml': 'lockfileVersion: 9\n',
      });
      await linkWorkspace(dir, ['core', 'wire']);
      const plugin = await loadRealPlugin();
      const options: UpgradeOptions = {
        cwd: dir,
        install: false,
        bench: false,
        reportDir: 'be-migration',
        timeout: 'wait-for-cleanup',
        importStyle: 'packages',
        allowNodeMismatch: false,
        nodeVersion: 'v24.0.0',
        stages: {
          codemod: async (given, host) => valueOfOp(runCodemod({ ...given, plugin }, host)),
        },
      };
      const ports = {
        ...realPorts,
        git: {
          isClean: async () => Promise.resolve(true),
          headSha: async () => Promise.resolve('abc1234'),
        },
      };
      await valueOfOp(upgrade(options, ports));
      const text = await readFileText(dir, 'be-migration/report.json');
      expect(modulesOf(text, MAIN_FILE)).toContain('NodeRuntime.runMain');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
