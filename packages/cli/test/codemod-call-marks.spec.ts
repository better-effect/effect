import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const FILE = 'src/marks.ts';
const MARKED = 'export const marked = pipe(/* @__PURE__ */ make(1), Effect.map((n) => n + 1));';
const SOURCE = [
  "import { Effect, pipe } from 'effect';",
  'declare const make: (n: number) => Effect.Effect<number>;',
  MARKED,
  'export const plain = pipe(make(2), Effect.map((n) => n + 1));',
  '',
].join('\n');
const MIGRATED = [
  "import { Effect, pipe } from 'effect';",
  "import type { Op } from '@better-effect/kit/core';",
  "import { map } from '@better-effect/kit/core';",
  'declare const make: (n: number) => Op<number>;',
  MARKED,
  'export const plain = map(make(2), (n) => n + 1);',
  '',
].join('\n');

describe('full codemod and a bundler annotation before a call', () => {
  it(
    '[T-3744] [regression] leaves the annotated pipeline to the user and rewrites the plain one',
    async () => {
      const dir = await makeProject({ [FILE]: SOURCE });
      const options = { cwd: dir, files: [FILE], plugin: await loadRealPlugin() };
      const first = await valueOfOp(runCodemod(options, realPorts));
      expect(await readFileText(dir, FILE)).toBe(MIGRATED);
      expect(first.errors).toStrictEqual([]);
      const sites = first.residual.map(({ rule, messageID }) => `${rule}:${messageID}`);
      expect(sites).toStrictEqual(['migrate-imports:fallbackModule', 'migrate-pipe:autoPipe']);
      const second = await valueOfOp(runCodemod(options, realPorts));
      expect(second.changedFiles).toStrictEqual([]);
      expect(await readFileText(dir, FILE)).toBe(MIGRATED);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
