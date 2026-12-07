import { afterAll, describe, expect, it } from '@rstest/core';
import { repairLoop } from '../src/repair.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import {
  CURRIED_AIRLOCK_SOURCE,
  NOT_DECLARED_ERROR,
  diagnostic,
  locate,
  parseErrors,
  scriptedTsc,
} from './support/repair-fixtures.ts';

const CURRIED_DEPS_SOURCE = [
  "import { op } from '@better-effect/core';",
  'declare function make(o: { x: number }): (a: string) => ReturnType<typeof op>;',
  'export const main = op<{ deps: {} }>()(async ({ use }) => {',
  "  return await use(make({ x: 1 })('a'));",
  '});',
  '',
].join('\n');

const ELEMENT_ACCESS_SOURCE = [
  "import { op } from '@better-effect/core';",
  "class NotFound extends Error { readonly _tag = 'NotFound'; }",
  'const api = { load: (id: string) => op<{ errors: NotFound }>()(async ({ fail }) => fail(new NotFound(id))) };',
  'export const main = op<{ errors: never }>()(async ({ use }) => {',
  "  return await use(api['load']('x'));",
  '});',
  '',
].join('\n');

const PROPERTY_CHAIN_SOURCE = ELEMENT_ACCESS_SOURCE.replace("api['load']", 'api.load');

afterAll(cleanupProjects);

describe('repair', () => {
  it(
    '[repair] a union of tags is added member by member (T-1050)',
    async () => {
      const dir = await makeProject({ 'src/a.ts': CURRIED_AIRLOCK_SOURCE });
      const at = locate(CURRIED_AIRLOCK_SOURCE, 'airlock({');
      const { ports } = scriptedTsc([
        diagnostic('src/a.ts', at, 2345, NOT_DECLARED_ERROR('Unavailable | Unavailable2')),
        '',
      ]);
      const result = await repairLoop(await projectInfo(dir), ports);
      const text = await readFileText(dir, 'src/a.ts');
      expect(text).toContain('errors: Unavailable | Unavailable2');
      expect(parseErrors(text)).toEqual([]);
      expect(result.exitCode).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[repair] a tag not declared in the file is not invented (T-1050)', async () => {
    const dir = await makeProject({ 'src/a.ts': CURRIED_AIRLOCK_SOURCE });
    const at = locate(CURRIED_AIRLOCK_SOURCE, 'airlock({');
    const { ports } = scriptedTsc([diagnostic('src/a.ts', at, 2345, NOT_DECLARED_ERROR('Ghost'))]);
    const result = await repairLoop(await projectInfo(dir), ports);
    expect(await readFileText(dir, 'src/a.ts')).toBe(CURRIED_AIRLOCK_SOURCE);
    expect(result.remaining).toHaveLength(1);
    expect(result.exitCode).toBe(3);
  });

  it('[repair] a tag text that is not a plain name is not written (T-1050)', async () => {
    const dir = await makeProject({ 'src/a.ts': CURRIED_AIRLOCK_SOURCE });
    const at = locate(CURRIED_AIRLOCK_SOURCE, 'airlock({');
    const { ports } = scriptedTsc([
      diagnostic('src/a.ts', at, 2345, NOT_DECLARED_ERROR('{ a: 1 }')),
    ]);
    const result = await repairLoop(await projectInfo(dir), ports);
    const text = await readFileText(dir, 'src/a.ts');
    expect(text).toBe(CURRIED_AIRLOCK_SOURCE);
    expect(parseErrors(text)).toEqual([]);
    expect(result.exitCode).toBe(3);
  });

  it('[repair] a deps diagnostic on an inline call has no tag fallback (T-1050)', async () => {
    const dir = await makeProject({ 'src/a.ts': CURRIED_AIRLOCK_SOURCE });
    const at = locate(CURRIED_AIRLOCK_SOURCE, 'airlock({');
    const message = `Argument of type 'Op<string, never, { db: {} }>' is not assignable to parameter of type '"use: dep not declared: db"'.`;
    const { ports } = scriptedTsc([diagnostic('src/a.ts', at, 2345, message)]);
    const result = await repairLoop(await projectInfo(dir), ports);
    expect(await readFileText(dir, 'src/a.ts')).toBe(CURRIED_AIRLOCK_SOURCE);
    expect(result.exitCode).toBe(3);
  });

  it('[repair] a curried call with a deps diagnostic is never wrapped in typeof (T-1001)', async () => {
    const dir = await makeProject({ 'src/a.ts': CURRIED_DEPS_SOURCE });
    const at = locate(CURRIED_DEPS_SOURCE, 'make({');
    const message = `Argument of type 'Op<string, never, { db: {} }>' is not assignable to parameter of type '"use: dep not declared: db"'.`;
    const { ports } = scriptedTsc([diagnostic('src/a.ts', at, 2345, message)]);
    const result = await repairLoop(await projectInfo(dir), ports);
    const text = await readFileText(dir, 'src/a.ts');
    expect(text).not.toContain('typeof make(');
    expect(parseErrors(text)).toEqual([]);
    expect(result.changedFiles).toEqual([]);
  });

  it('[repair] an element-access callee is not turned into typeof (T-1001)', async () => {
    const dir = await makeProject({ 'src/a.ts': ELEMENT_ACCESS_SOURCE });
    const at = locate(ELEMENT_ACCESS_SOURCE, "api['load']");
    const { ports } = scriptedTsc([
      diagnostic('src/a.ts', at, 2345, NOT_DECLARED_ERROR('NotFound')),
    ]);
    await repairLoop(await projectInfo(dir), ports);
    const text = await readFileText(dir, 'src/a.ts');
    expect(text).not.toContain('typeof api[');
    expect(parseErrors(text)).toEqual([]);
  });

  it('[repair] a module-level property chain callee becomes typeof of the chain (T-1001)', async () => {
    const dir = await makeProject({ 'src/a.ts': PROPERTY_CHAIN_SOURCE });
    const at = locate(PROPERTY_CHAIN_SOURCE, 'api.load');
    const { ports } = scriptedTsc([
      diagnostic('src/a.ts', at, 2345, NOT_DECLARED_ERROR('NotFound')),
      '',
    ]);
    const result = await repairLoop(await projectInfo(dir), ports);
    const text = await readFileText(dir, 'src/a.ts');
    expect(text).toContain('ErrorOf<ReturnType<typeof api.load>>');
    expect(parseErrors(text)).toEqual([]);
    expect(result.exitCode).toBe(0);
  });
});
