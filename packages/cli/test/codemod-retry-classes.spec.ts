import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import type { CodemodResult } from '../src/codemod.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const FILE = 'src/load.ts';
const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const source = (predicate: string): string => `import type { Op } from '@better-effect/core';
import { Effect } from 'effect';
import * as Data from 'effect/Data';

export class Unavailable extends Data.TaggedError('Unavailable')<{ readonly message: string }> {}
export class NotFound extends Data.TaggedError('NotFound')<{ readonly message: string }> {}

export const isTransient = (error: Unavailable | NotFound): boolean => ${predicate};
declare const load: Op<string, Unavailable | NotFound>;
export const resilient = Effect.retry(load, { times: 2, while: isTransient });
`;

async function projectOf(text: string): Promise<string> {
  const dir = await makeProject({ [FILE]: text, 'package.json': '{"type":"module"}' });
  await linkWorkspace(dir, ['core', 'schedule']);
  return dir;
}

async function migrate(dir: string): Promise<CodemodResult> {
  const options = { cwd: dir, files: [FILE], plugin: await loadRealPlugin() };
  const result = await valueOfOp(runCodemod(options, realPorts));
  expect(result.errors).toStrictEqual([]);
  return result;
}

describe('full codemod maps a retry predicate to error classes', () => {
  it(
    '[MSR-15] the retry names the class that the failing site raises, the text type-checks and a second run changes nothing',
    async () => {
      const dir = await projectOf(source("error._tag === 'Unavailable'"));
      await migrate(dir);
      const text = await readFileText(dir, FILE);
      expect(text).toContain("retry(load, { times: 2, retryOnError: 'Unavailable' })");
      const args = [tscPath, '--noEmit', '-p', 'tsconfig.json'];
      const checked = await realPorts.exec.run(process.execPath, args, dir);
      expect(checked.stdout + checked.stderr).toBe('');
      expect((await migrate(dir)).changedFiles).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[MSR-16] a retry with a predicate over a message keeps its code and gives one report entry',
    async () => {
      const dir = await projectOf(source("error.message.startsWith('5')"));
      const { residual } = await migrate(dir);
      expect(await readFileText(dir, FILE)).toContain(
        'Effect.retry(load, { times: 2, while: isTransient })',
      );
      const sites = residual.map((site) => `${site.rule}:${site.messageID}`);
      expect(sites.filter((site) => site.startsWith('migrate-schedule:'))).toStrictEqual([
        'migrate-schedule:fallbackPredicate',
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
