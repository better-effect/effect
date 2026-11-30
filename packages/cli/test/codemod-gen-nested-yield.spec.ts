/*
Feature: the codemod converts a generator whose yield sits inside another yield's operand (T-1330, router upgrade T-852 run 2)
  As the migration CLI
  I want `yield* log.emit({ ms: (yield* Clock.currentTimeMillis) - startedAt })` to be converted together with the rest of the body
  So that the generator does not stay, and the services it reads do not stay values with the effect import

  Background:
    Given an in-memory project with one file src/handler.ts that imports Clock and Effect from effect
    And the real lint plugin runs through runCodemod with its default hints

  @T-1330 @e2e:router/src/handler.ts:87
  Scenario: a fan-out body with a clock read inside a logged object is converted in one run
    Given the body reads two services, logs with `yield* log.emit({ ..., ms: (yield* Clock.currentTimeMillis) - startedAt })` and returns the result
    When the codemod runs over the file
    Then the run reports no error and the file holds no `yield*` and no `function*`
    And the log call is `await use(log.emit({ ... ms: (now()) - startedAt }))` and the services are read as `deps.<name>`

  @T-1330
  Scenario: a second run over the output changes nothing
    Given the file written by the first run
    When the codemod runs over it again
    Then the file text is the same

  @T-1330
  Scenario: a failure inside the operand of another yield is not converted and the generator stays
    Given the body writes `yield* foo(yield* new Expired())`
    When the codemod runs over the file
    Then the generator text stays as written and the run reports no error (a fallback line, not a crash)

  @T-1330
  Scenario: a file with no generator is left alone (exceptional)
    Given the file only declares a constant
    When the codemod runs over the file
    Then the file text does not change

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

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
  const result = await runCodemod({ cwd: dir, files: ['src/handler.ts'], plugin }, realPorts);
  return { errors: result.errors, text: await readFileText(dir, 'src/handler.ts') };
}

describe('codemod nested yield', () => {
  it('[T-1330] a fan-out body with a clock read inside a logged object is converted in one run', async () => {
    const { errors, text } = await convert(FAN_OUT);
    expect(errors).toEqual([]);
    expect(text).not.toContain('yield*');
    expect(text).not.toContain('function*');
    expect(text).toContain('await use(log.emit({');
    expect(text).toContain('ms: (now()) - startedAt');
    expect(text).toContain('deps.routerConfig');
  });

  it('[T-1330] a second run over the output changes nothing', async () => {
    const dir = await makeProject({ 'src/handler.ts': FAN_OUT });
    const plugin = await loadRealPlugin();
    await runCodemod({ cwd: dir, files: ['src/handler.ts'], plugin }, realPorts);
    const first = await readFileText(dir, 'src/handler.ts');
    const second = await runCodemod({ cwd: dir, files: ['src/handler.ts'], plugin }, realPorts);
    expect(second.errors).toEqual([]);
    expect(await readFileText(dir, 'src/handler.ts')).toBe(first);
  });

  it('[T-1330] a failure inside the operand of another yield is not converted and the generator stays', async () => {
    const { errors, text } = await convert(FAILURE_IN_OPERAND);
    expect(errors).toEqual([]);
    expect(text).toContain('yield* foo(yield* new Expired())');
    expect(text).toContain('function*');
  });

  it('[T-1330] a file with no generator is left alone (exceptional)', async () => {
    const { errors, text } = await convert(PLAIN);
    expect(errors).toEqual([]);
    expect(text).toBe(PLAIN);
  });
});
