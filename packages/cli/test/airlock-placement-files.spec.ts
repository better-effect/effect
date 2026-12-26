import { existsSync } from 'node:fs';
import { symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import type { CodemodResult } from '../src/codemod.ts';
import { nodeFs } from '../src/node-host.ts';
import type { Fs, Ports } from '../src/ports.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  listDir,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';
import { HELPER_TEXT, presetProject, textOf } from './support/strict-project.ts';

const HELPER = 'airlocks/no-retry.ts';
const CALL_FILE = 'src/a.ts';
const DECLARED = 'declare const load: () => Promise<number>;';

const SOURCE = textOf(
  `import { Effect } from 'effect';`,
  DECLARED,
  `export const a = Effect.tryPromise({ try: load, catch: () => 'failed' });`,
);
const INLINE = textOf(
  `import { airlock } from '@better-effect/core';`,
  DECLARED,
  `export const a = airlock({ classify: () => 'failed', retryOnError: false })(load);`,
);
const MOVED = textOf(
  `import { noRetryAirlock } from '../airlocks/no-retry.ts';`,
  DECLARED,
  `export const a = noRetryAirlock(() => 'failed')(load);`,
);

afterAll(cleanupProjects);

const strictProject = async (): Promise<string> => presetProject('strict', { [CALL_FILE]: SOURCE });

async function migrate(dir: string, fs: Fs = nodeFs): Promise<CodemodResult> {
  const plugin = await loadRealPlugin();
  const ports: Ports = { ...realPorts, fs };
  return valueOfOp(runCodemod({ cwd: dir, files: [CALL_FILE], plugin }, ports));
}

function racingFs(dir: string, theirs: string): Fs {
  return {
    ...nodeFs,
    createText: async (path, content) => {
      if (path.endsWith(HELPER)) await writeTree(dir, { [HELPER]: theirs });
      await nodeFs.createText?.(path, content);
    },
  };
}

describe('the airlock file on a real file system', () => {
  it(
    '[ALF-25] a file that another process creates during the run keeps its bytes: a foreign one is a clash, a usable one is imported',
    async () => {
      const foreign = textOf('export const theirs = 1;');
      const clashing = await strictProject();
      const clashed = await migrate(clashing, racingFs(clashing, foreign));
      expect(clashed.airlockPlacement?.clashes).toStrictEqual([
        { path: HELPER, inlineFiles: [CALL_FILE] },
      ]);
      expect(await readFileText(clashing, HELPER)).toBe(foreign);
      expect(await readFileText(clashing, CALL_FILE)).toBe(INLINE);

      const usable = `${HELPER_TEXT}export const theirs = 1;\n`;
      const sharing = await strictProject();
      const shared = await migrate(sharing, racingFs(sharing, usable));
      expect(shared.airlockPlacement?.clashes ?? []).toStrictEqual([]);
      expect(shared.errors).toStrictEqual([]);
      expect(await readFileText(sharing, HELPER)).toBe(usable);
      expect(await readFileText(sharing, CALL_FILE)).toBe(MOVED);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-26] an airlock folder that links out of the project gets no file, and the calls stay inline with one note',
    async () => {
      const outside = await makeProject({ 'keep.txt': 'keep' });
      const before = await listDir(outside, '.');
      for (const target of [outside, join(outside, 'missing')]) {
        const dir = await strictProject();
        await symlink(target, join(dir, 'airlocks'), 'dir');
        const result = await migrate(dir);
        expect(result.airlockPlacement?.notes, target).toHaveLength(1);
        expect(result.airlockPlacement?.written, target).toStrictEqual([]);
        expect(result.airlockPlacement?.clashes, target).toStrictEqual([]);
        expect(await readFileText(dir, CALL_FILE), target).toBe(INLINE);
        expect(await listDir(outside, '.'), target).toStrictEqual(before);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-27] ports that cannot create a file safely or cannot confirm its place keep the calls inline with one note',
    async () => {
      const lacking: readonly Partial<Fs>[] = [
        { createText: undefined },
        { realpath: undefined },
        { entryExists: undefined },
      ];
      for (const missing of lacking) {
        const dir = await strictProject();
        const label = Object.keys(missing).join();
        const result = await migrate(dir, { ...nodeFs, ...missing });
        expect(result.airlockPlacement?.notes, label).toHaveLength(1);
        expect(result.airlockPlacement?.written, label).toStrictEqual([]);
        expect(existsSync(join(dir, HELPER)), label).toBe(false);
        expect(await readFileText(dir, CALL_FILE), label).toBe(INLINE);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
