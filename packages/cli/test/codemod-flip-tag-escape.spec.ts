import { runInNewContext } from 'node:vm';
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
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

const FILE = 'src/flip-tag.test.ts';
const TAG = 'It\'s "q" \\ \n \u2028 end';

const TEST = [
  "import { expect, it } from '@rstest/core';",
  "import { Effect } from 'effect';",
  "import { write } from './write.ts';",
  '',
  "it('fails with the tag', async () => {",
  '  const e = await Effect.runPromise(Effect.flip(write));',
  `  expect(e._tag).toBe(${JSON.stringify(TAG)});`,
  '});',
  '',
].join('\n');

async function migrate(): Promise<{ readonly first: string; readonly second: string }> {
  const dir = await makeProject({ [FILE]: TEST });
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: [FILE], plugin };
  expect((await promiseOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  const first = await readFileText(dir, FILE);
  expect((await promiseOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
  return { first, second: await readFileText(dir, FILE) };
}

function tagLiteralOf(text: string): string | undefined {
  return /assertFailure\(await run\(write, \{\}\), ('(?:[^'\\\n]|\\.)*')\)/u.exec(text)?.[1];
}

describe('full codemod over a flipped test with an awkward tag', () => {
  it(
    '[T-1397] the typed tag is kept as an escaped literal that reads back as the same text',
    async () => {
      const { first } = await migrate();
      const literal = tagLiteralOf(first);
      expect(literal).toBeDefined();
      expect(runInNewContext(literal ?? '')).toBe(TAG);
      expect(first).not.toContain('.then((r) =>');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1397] a second run changes nothing',
    async () => {
      const { first, second } = await migrate();
      expect(second).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1397] the output has no raw line separator inside the literal (exceptional)',
    async () => {
      const { first } = await migrate();
      expect(tagLiteralOf(first)).not.toMatch(/[\n\u2028]/u);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
