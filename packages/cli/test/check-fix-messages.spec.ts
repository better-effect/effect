import { FIX_MESSAGE_MISSING } from '@better-effect/lint';
import { afterAll, describe, expect, it } from '@rstest/core';
import { check } from '../src/check.ts';
import type { CheckResult } from '../src/types.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

const CLEAN_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const noop = op<{ errors: never }>('noop')(async () => 1);",
  '',
].join('\n');

const CLEAN_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

type Plugin = Parameters<typeof check>[3];

function pluginOf(messages: Readonly<Record<string, unknown>>): Plugin {
  return { rules: { demo: { meta: { messages } } } };
}

async function run(
  plugin: Plugin,
  strict = false,
): Promise<{ readonly result: CheckResult; readonly mine: CheckResult['findings'] }> {
  const dir = await makeProject({ 'src/a.ts': CLEAN_SOURCE, 'package.json': CLEAN_PACKAGE });
  const result = await promiseOfOp(
    check(await projectInfo(dir), { strict, json: false }, realPorts, plugin),
  );
  return { result, mine: result.findings.filter((f) => f.rule === FIX_MESSAGE_MISSING) };
}

afterAll(cleanupProjects);

describe('check fix messages', () => {
  it(
    '[DL-49] the shipped plugin has a fix in every message',
    async () => {
      const dir = await makeProject({ 'src/a.ts': CLEAN_SOURCE, 'package.json': CLEAN_PACKAGE });
      const result = await promiseOfOp(
        check(await projectInfo(dir), { strict: false, json: false }, realPorts),
      );
      expect(result.findings.filter((f) => f.rule === FIX_MESSAGE_MISSING)).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-49] a message without a "Fix:" part is a finding',
    async () => {
      const { result, mine } = await run(pluginOf({ bad: 'Something is wrong' }));
      expect(mine).toHaveLength(1);
      expect(mine[0]?.file).toBe('demo');
      expect(mine[0]?.message).toBe(
        'Message bad of rule demo has no "Fix:" part: "Something is wrong". Add "Fix: <what to type>" to the message text.',
      );
      expect(result.exitCode).toBe(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-49] a message whose "Fix:" part is empty is a finding',
    async () => {
      const { mine } = await run(pluginOf({ bad: 'Wrong. Fix:  ' }));
      expect(mine.map((f) => f.file)).toStrictEqual(['demo']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-49] the finding is an error in the default mode and in strict mode',
    async () => {
      for (const strict of [false, true]) {
        const { result, mine } = await run(pluginOf({ bad: 'Something is wrong' }), strict);
        expect(mine).toHaveLength(1);
        expect(result.warnings.filter((f) => f.rule === FIX_MESSAGE_MISSING)).toStrictEqual([]);
      }
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-49] a plugin whose messages all have a fix adds nothing',
    async () => {
      const { result, mine } = await run(pluginOf({ ok: 'Wrong. Fix: use the other call' }));
      expect(mine).toStrictEqual([]);
      expect(result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-49] a rule without messages is skipped and a non-text message is reported',
    async () => {
      const { mine } = await run({
        rules: { quiet: {}, odd: { meta: { messages: { n: 42 } } } },
      });
      expect(mine).toHaveLength(1);
      expect(mine[0]?.file).toBe('odd');
      expect(mine[0]?.message).toBe(
        'Message n of rule odd has no "Fix:" part: "42". Add "Fix: <what to type>" to the message text.',
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
