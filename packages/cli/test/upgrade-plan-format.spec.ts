import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import type { CodemodResult } from '../src/codemod.ts';
import { valueOfOp } from './support/op-value.ts';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects, loadRealPlugin } from './support/project.ts';
import { FILES, PORTS, project, recorder, withBin } from './support/upgrade-plan-boundary.ts';

afterAll(cleanupProjects);

async function codemodRun(
  format: 'none' | undefined,
  source = FILES['src/index.ts'] ?? '',
): Promise<{ readonly result: CodemodResult; readonly calls: readonly string[]; dir: string }> {
  const sample = await project({ ...FILES, 'src/index.ts': source });
  await withBin(sample.dir, '#!/bin/sh\nexit 0\n');
  const recorded = recorder();
  const plugin = await loadRealPlugin();
  const result = await valueOfOp(
    runCodemod(
      {
        cwd: sample.dir,
        files: ['src/index.ts'],
        plugin,
        ...(format === undefined ? {} : { format }),
      },
      { ...PORTS, exec: recorded.exec },
    ),
  );
  return { result, calls: recorded.calls, dir: sample.dir };
}

describe('codemod format option', () => {
  it(
    '[UPB-09] UP-22 format none writes the merged files and starts no formatter',
    async () => {
      const { result, calls, dir } = await codemodRun(
        'none',
        [
          "import { airlock } from '@better-effect/core';",
          "import { panic } from '@better-effect/core';",
          "import { Effect } from 'effect';",
          'export const plain = () => Effect.runPromise(Effect.succeed(1));',
          'export const kept = [airlock, panic];',
          '',
        ].join('\n'),
      );

      expect(result.changedFiles).toStrictEqual(['src/index.ts']);
      expect(result.formatter).toBe('none');
      expect(calls).toStrictEqual([]);
      const source = await readFile(join(dir, 'src', 'index.ts'), 'utf8');
      const coreImports = source
        .split('\n')
        .filter((line) => line.startsWith('import ') && line.includes("'@better-effect/core'"));
      expect(coreImports).toHaveLength(1);
      expect(coreImports[0]).toMatch(/\bairlock\b/u);
      expect(coreImports[0]).toMatch(/\bpanic\b/u);
      expect(coreImports[0]).toMatch(/\bop\b/u);
      expect(coreImports[0]).toMatch(/\brun\b/u);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPB-10][regression] UP-22 without a format the formatter runs once over the changed files',
    async () => {
      const { result, calls } = await codemodRun(undefined);

      expect(result.formatter).toBe('oxfmt');
      expect(calls.map((call) => call.includes('oxfmt'))).toStrictEqual([true]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
