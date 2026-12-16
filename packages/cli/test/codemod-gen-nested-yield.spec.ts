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

const FAN_OUT = [
  "import { Clock, Effect } from 'effect';",
  '',
  "export const fanOut = Effect.fn('fanOut')(function* (startedAt: number) {",
  '  const config = yield* RouterConfig;',
  '  const log = yield* RouterLog;',
  "  yield* log.emit({ event: 'fan-out', port: config.port, ms: (yield* Clock.currentTimeMillis) - startedAt });",
  '  return config.port;',
  '});',
  '',
].join('\n');

const FAILURE_IN_OPERAND = [
  "import { Effect } from 'effect';",
  '',
  "export const attempt = Effect.fn('attempt')(function* () {",
  '  return yield* foo(yield* new Expired());',
  '});',
  '',
].join('\n');

const PLAIN = ['export const answer = 42;', ''].join('\n');

async function convert(source: string): Promise<{ errors: readonly unknown[]; text: string }> {
  const dir = await makeProject({ 'src/handler.ts': source });
  const plugin = await loadRealPlugin();
  const result = await promiseOfOp(
    runCodemod({ cwd: dir, files: ['src/handler.ts'], plugin }, realPorts),
  );
  return { errors: result.errors, text: await readFileText(dir, 'src/handler.ts') };
}

describe('codemod nested yield', () => {
  it(
    '[T-1330] a fan-out body with a clock read inside a logged object is converted in one run',
    async () => {
      const { errors, text } = await convert(FAN_OUT);
      expect(errors).toStrictEqual([]);
      expect(text).not.toContain('yield*');
      expect(text).not.toContain('function*');
      expect(text).toContain('await use(log.emit({');
      expect(text).toContain('ms: (now()) - startedAt');
      expect(text).toContain('deps.routerConfig');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1330] a second run over the output changes nothing',
    async () => {
      const dir = await makeProject({ 'src/handler.ts': FAN_OUT });
      const plugin = await loadRealPlugin();
      await promiseOfOp(runCodemod({ cwd: dir, files: ['src/handler.ts'], plugin }, realPorts));
      const first = await readFileText(dir, 'src/handler.ts');
      const second = await promiseOfOp(
        runCodemod({ cwd: dir, files: ['src/handler.ts'], plugin }, realPorts),
      );
      expect(second.errors).toStrictEqual([]);
      expect(await readFileText(dir, 'src/handler.ts')).toBe(first);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1330] a failure inside the operand of another yield is not converted and the generator stays',
    async () => {
      const { errors, text } = await convert(FAILURE_IN_OPERAND);
      expect(errors).toStrictEqual([]);
      expect(text).toContain('yield* foo(yield* new Expired())');
      expect(text).toContain('function*');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1330] a file with no generator is left alone (exceptional)',
    async () => {
      const { errors, text } = await convert(PLAIN);
      expect(errors).toStrictEqual([]);
      expect(text).toBe(PLAIN);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
