import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { nodeFs } from '../src/node-host.ts';
import { bundlerEntriesOf } from '../src/project.ts';
import { runPlan } from '../src/upgrade/plan.ts';
import { valueOfOp } from './support/op-value.ts';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects, writeTree } from './support/project.ts';
import {
  CONFIG_NOTE,
  FILES,
  PORTS,
  optionsFor,
  project,
  stagesWith,
} from './support/upgrade-plan-boundary.ts';
import type { Project } from './support/upgrade-plan-boundary.ts';

afterAll(cleanupProjects);

async function configured(): Promise<{ readonly sample: Project; readonly imported: string }> {
  const sample = await project({
    ...FILES,
    'package.json': JSON.stringify({
      name: 'sample',
      type: 'module',
      main: 'dist/cli.js',
      engines: { node: '>=20' },
      dependencies: { effect: '3.0.0' },
    }),
    'src/cli.ts': 'export const cli = 1;\n',
  });
  const imported = join(sample.top, 'imported.txt');
  await writeTree(sample.dir, {
    'rslib.config.mjs': [
      "import { writeFileSync } from 'node:fs';",
      `writeFileSync(${JSON.stringify(imported)}, 'imported');`,
      "export default { source: { entry: { extra: './src/extra.ts' } } };",
      '',
    ].join('\n'),
  });
  return { sample, imported };
}

async function composedEntries(
  sample: Project,
): Promise<{ readonly text: string; readonly entries: readonly (readonly string[])[] }> {
  const entries: (readonly string[])[] = [];
  const stages = await stagesWith({
    compose: async (info) => {
      entries.push(info.bundlerEntries);
      return Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] });
    },
  });
  const result = await valueOfOp(runPlan(optionsFor(sample.dir, stages), PORTS, 'text'));
  expect(result.exitCode).toBe(0);
  return { text: result.text, entries };
}

describe('upgrade --plan loads no project module', () => {
  it(
    '[UPB-06] UP-21 the rslib config is not imported, the manifest entry is composed and a note says so',
    async () => {
      const { sample, imported } = await configured();

      const { text, entries } = await composedEntries(sample);

      expect(await nodeFs.exists(imported)).toBe(false);
      expect(text).toContain(CONFIG_NOTE);
      expect(entries).toStrictEqual([['src/cli.ts']]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPB-07] UP-21 a project without an rslib config gets no such note',
    async () => {
      const { text } = await composedEntries(await project());

      expect(text).not.toContain(CONFIG_NOTE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[UPB-08][regression] UP-21 the entries of a real run still come from the imported config', async () => {
    const { sample, imported } = await configured();

    const entries = await valueOfOp(bundlerEntriesOf(sample.dir, PORTS));

    expect(entries).toStrictEqual(['./src/extra.ts']);
    expect(await nodeFs.exists(imported)).toBe(true);
  });
});
