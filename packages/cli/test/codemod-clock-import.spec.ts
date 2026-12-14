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

const UNBOUND = [
  'export const g = Effect.gen(function* () {',
  '  const startedAt = yield* Clock.currentTimeMillis;',
  '  return startedAt;',
  '});',
  '',
].join('\n');

const BOUND = ["import { Clock, Effect } from 'effect';", '', UNBOUND].join('\n');

const TYPE_USE = ['export type Reader = Clock;', ''].join('\n');

async function convert(source: string): Promise<{ errors: readonly unknown[]; text: string }> {
  const dir = await makeProject({ 'src/clock.ts': source });
  const plugin = await loadRealPlugin();
  const result = await promiseOfOp(
    runCodemod({ cwd: dir, files: ['src/clock.ts'], plugin }, realPorts),
  );
  return { errors: result.errors, text: await readFileText(dir, 'src/clock.ts') };
}

describe('codemod clock import', () => {
  it(
    '[T-1320] a clock read with no import of Clock becomes now() and Clock is never imported',
    async () => {
      const { errors, text } = await convert(UNBOUND);
      expect(errors).toStrictEqual([]);
      expect(text).toContain('now()');
      expect(text).not.toContain('Clock');
      expect(text).not.toContain('Effect');
      expect(text).toContain("import { op } from '@better-effect/core';");
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1320] the same read with Clock and Effect imported from effect leaves no import of Clock',
    async () => {
      const { errors, text } = await convert(BOUND);
      expect(errors).toStrictEqual([]);
      expect(text).toContain('now()');
      expect(text).not.toContain('Clock');
      expect(text).not.toContain("from 'effect'");
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1320] a file that uses Clock as a type keeps a Clock type import (exceptional)',
    async () => {
      const { errors, text } = await convert(TYPE_USE);
      expect(errors).toStrictEqual([]);
      expect(text).toContain("import type { Clock } from '@better-effect/core';");
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
