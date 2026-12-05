import { afterAll, describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { MAX_REPAIR_ROUNDS, parseTscOutput, repairLoop } from '../src/repair.ts';
import type { Exec, ExecResult, Ports } from '../src/ports.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

const NOT_FOUND_SOURCE = [
  "import { op } from '@better-effect/core';",
  "class NotFound extends Error { readonly _tag = 'NotFound'; }",
  'export const load = (id: string) =>',
  '  op<{ errors: NotFound }>()(async ({ fail }) => fail(new NotFound(id)));',
  'export const main = op<{ errors: never }>()(async ({ use }) => {',
  "  const s = await use(load('x'));",
  '  return s;',
  '});',
  '',
].join('\n');

const DEPS_SOURCE = [
  "import { op } from '@better-effect/core';",
  'export const query = (sql: string) =>',
  '  op<{ deps: { db: { run(sql: string): string } } }>()(async ({ deps }) => deps.db.run(sql));',
  'export const main = op<{ deps: { log: { info(m: string): void } } }>()(async ({ use }) => {',
  "  return await use(query('select 1'));",
  '});',
  '',
].join('\n');

const STORE_LOCAL_SOURCE = [
  "import { op } from '@better-effect/core';",
  "import type { Op } from '@better-effect/core';",
  "class NotFound extends Error { readonly _tag = 'NotFound'; }",
  'interface Store { load(id: string): Op<string, NotFound, {}>; }',
  'declare function makeStore(): Store;',
  'export const main = op<{ errors: never }>()(async ({ use }) => {',
  '  const store = makeStore();',
  "  return await use(store.load('x'));",
  '});',
  '',
].join('\n');

const THREE_USES = [
  "import { op } from '@better-effect/core';",
  'export const main = op<{ errors: never }>()(async ({ use }) => {',
  '  await use(f1());',
  '  await use(f2());',
  '  await use(f3());',
  '});',
  '',
].join('\n');

const CLASSIFY_SOURCE = [
  "import { airlock } from '@better-effect/core';",
  'export const call = (url: string) =>',
  '  airlock({ classify: (cause) => cause })(() => fetch(url));',
  '',
].join('\n');

const CURRIED_AIRLOCK_SOURCE = [
  "import { op, airlock } from '@better-effect/core';",
  "class Unavailable extends Error { readonly _tag = 'Unavailable'; }",
  "class Unavailable2 extends Error { readonly _tag = 'Unavailable2'; }",
  'declare function f(signal: AbortSignal): Promise<string>;',
  'export const main = op<{ errors: never }>()(async ({ use }) => {',
  '  return await use(airlock({ classify: () => new Unavailable() })((signal) => f(signal)));',
  '});',
  '',
].join('\n');

const TERNARY_SOURCE = [
  "import { op } from '@better-effect/core';",
  "class NotFound extends Error { readonly _tag = 'NotFound'; }",
  'declare const item: string | undefined;',
  'export const main = op<{ errors: never }>()(async ({ use }) => {',
  '  return await use(item === undefined',
  '    ? op<{ errors: NotFound }>()(async ({ fail }) => fail(new NotFound()))',
  '    : op()(async () => 1));',
  '});',
  '',
].join('\n');

const IMPORTED_TAG_SOURCE = [
  "import { op, airlock } from '@better-effect/core';",
  "import { NotFound, Unavailable } from './errors.ts';",
  'declare function f(signal: AbortSignal): Promise<string>;',
  'export const main = op<{ errors: NotFound }>()(async ({ use }) => {',
  '  return await use(airlock({ classify: () => new Unavailable() })((signal) => f(signal)));',
  '});',
  '',
].join('\n');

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

/** Syntactic (parse) diagnostics of `text`: a `typeof <call>` shows up here as TS1109. */
function parseErrors(text: string): readonly string[] {
  const out = ts.transpileModule(text, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  });
  return (out.diagnostics ?? []).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
}

const NOT_DECLARED_ERROR = (name: string): string =>
  `Argument of type 'Op<string, ${name}, {}>' is not assignable to parameter of type '"use: error not declared: ${name}"'.`;

/** 1-based line and column of the first `needle` in `text`. */
function locate(text: string, needle: string): { line: number; column: number } {
  const index = text.indexOf(needle);
  const before = text.slice(0, index).split('\n');
  return { line: before.length, column: (before[before.length - 1] ?? '').length + 1 };
}

function diagnostic(
  file: string,
  at: { line: number; column: number },
  code: number,
  message: string,
): string {
  return `${file}(${String(at.line)},${String(at.column)}): error TS${String(code)}: ${message}\n`;
}

/** An Exec that plays one scripted tsc output per call (the last one repeats) and records the calls. */
function scriptedTsc(outputs: readonly string[]): { ports: Ports; calls: string[][] } {
  const calls: string[][] = [];
  const exec: Exec = {
    run: (command, args): Promise<ExecResult> => {
      calls.push([command, ...args]);
      const stdout = outputs[Math.min(calls.length - 1, outputs.length - 1)] ?? '';
      return Promise.resolve({ code: stdout === '' ? 0 : 2, stdout, stderr: '' });
    },
  };
  return { ports: { ...realPorts, exec }, calls };
}

afterAll(cleanupProjects);

describe('repair', () => {
  it('[repair] the default round limit is 5', () => {
    expect(MAX_REPAIR_ROUNDS).toBe(5);
  });

  it('[repair] a clean project needs no round', async () => {
    const dir = await makeProject({ 'src/a.ts': NOT_FOUND_SOURCE });
    const { ports, calls } = scriptedTsc(['']);
    const result = await repairLoop(await projectInfo(dir), ports);
    expect(result).toStrictEqual({
      rounds: 0,
      changedFiles: [],
      remaining: [],
      unknownFailureSites: [],
      exitCode: 0,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toStrictEqual(expect.arrayContaining(['--noEmit', '-p', 'tsconfig.json']));
  });

  it('[repair] a missing failure member is added and the second round is clean', async () => {
    const dir = await makeProject({ 'src/a.ts': NOT_FOUND_SOURCE });
    const at = locate(NOT_FOUND_SOURCE, "load('x')");
    const message = `Argument of type 'Op<string, NotFound, {}>' is not assignable to parameter of type '"use: error not declared: NotFound"'.`;
    const { ports, calls } = scriptedTsc([diagnostic('src/a.ts', at, 2345, message), '']);
    const result = await repairLoop(await projectInfo(dir), ports);
    const text = await readFileText(dir, 'src/a.ts');
    expect(text).toMatch(/op<\{ errors: [^}]*ErrorOf<ReturnType<typeof load>>[^}]* \}>\(\)/);
    expect(text).toContain('import type { ErrorOf }');
    expect(result.rounds).toBe(1);
    expect(result.changedFiles).toStrictEqual(['src/a.ts']);
    expect(result.remaining).toStrictEqual([]);
    expect(result.exitCode).toBe(0);
    expect(calls).toHaveLength(2);
  });

  it('[repair] a service-local member call does not add an out-of-scope typeof (T-877)', async () => {
    const dir = await makeProject({ 'src/a.ts': STORE_LOCAL_SOURCE });
    const at = locate(STORE_LOCAL_SOURCE, "store.load('x')");
    const message = `Argument of type 'Op<string, NotFound, {}>' is not assignable to parameter of type '"use: error not declared: NotFound"'.`;
    const { ports } = scriptedTsc([diagnostic('src/a.ts', at, 2345, message), '']);
    await repairLoop(await projectInfo(dir), ports);
    expect(await readFileText(dir, 'src/a.ts')).not.toContain('typeof store');
  });

  it('[repair] a curried call argument is never wrapped in typeof (T-1001)', async () => {
    const dir = await makeProject({ 'src/a.ts': CURRIED_AIRLOCK_SOURCE });
    const at = locate(CURRIED_AIRLOCK_SOURCE, 'airlock({');
    const message = NOT_DECLARED_ERROR('Unavailable');
    const { ports } = scriptedTsc([diagnostic('src/a.ts', at, 2345, message), '']);
    const result = await repairLoop(await projectInfo(dir), ports);
    const text = await readFileText(dir, 'src/a.ts');
    expect(text).not.toContain('typeof airlock(');
    expect(parseErrors(text)).toStrictEqual([]);
    expect(text).toContain('op<{ errors: Unavailable }>()');
    expect(text).not.toContain('ErrorOf');
    expect(result.rounds).toBe(1);
    expect(result.exitCode).toBe(0);
  });

  it('[repair] a ternary argument declares the tag named in the diagnostic (T-1050)', async () => {
    const dir = await makeProject({ 'src/a.ts': TERNARY_SOURCE });
    const at = locate(TERNARY_SOURCE, 'item === undefined');
    const { ports } = scriptedTsc([
      diagnostic('src/a.ts', at, 2345, NOT_DECLARED_ERROR('NotFound')),
      '',
    ]);
    const result = await repairLoop(await projectInfo(dir), ports);
    const text = await readFileText(dir, 'src/a.ts');
    expect(text).toContain('op<{ errors: NotFound }>()(async ({ use })');
    expect(parseErrors(text)).toStrictEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it('[repair] an imported tag joins an existing errors member (T-1050)', async () => {
    const dir = await makeProject({ 'src/a.ts': IMPORTED_TAG_SOURCE });
    const at = locate(IMPORTED_TAG_SOURCE, 'airlock({');
    const { ports } = scriptedTsc([
      diagnostic('src/a.ts', at, 2345, NOT_DECLARED_ERROR('Unavailable')),
      '',
    ]);
    const result = await repairLoop(await projectInfo(dir), ports);
    const text = await readFileText(dir, 'src/a.ts');
    expect(text).toContain('errors: NotFound | Unavailable');
    expect(parseErrors(text)).toStrictEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it('[repair] a union of tags is added member by member (T-1050)', async () => {
    const dir = await makeProject({ 'src/a.ts': CURRIED_AIRLOCK_SOURCE });
    const at = locate(CURRIED_AIRLOCK_SOURCE, 'airlock({');
    const { ports } = scriptedTsc([
      diagnostic('src/a.ts', at, 2345, NOT_DECLARED_ERROR('Unavailable | Unavailable2')),
      '',
    ]);
    const result = await repairLoop(await projectInfo(dir), ports);
    const text = await readFileText(dir, 'src/a.ts');
    expect(text).toContain('errors: Unavailable | Unavailable2');
    expect(parseErrors(text)).toStrictEqual([]);
    expect(result.exitCode).toBe(0);
  });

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
    expect(parseErrors(text)).toStrictEqual([]);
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
    expect(parseErrors(text)).toStrictEqual([]);
    expect(result.changedFiles).toStrictEqual([]);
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
    expect(parseErrors(text)).toStrictEqual([]);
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
    expect(parseErrors(text)).toStrictEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it('[repair] a missing deps member is added', async () => {
    const dir = await makeProject({ 'src/a.ts': DEPS_SOURCE });
    const at = locate(DEPS_SOURCE, "query('select 1')");
    const message = `Argument of type 'Op<string, never, { db: { run(sql: string): string } }>' is not assignable to parameter of type '"use: dep not declared: db"'.`;
    const { ports } = scriptedTsc([diagnostic('src/a.ts', at, 2345, message), '']);
    const result = await repairLoop(await projectInfo(dir), ports);
    expect(await readFileText(dir, 'src/a.ts')).toMatch(
      /deps: \{ log: \{ info\(m: string\): void \} \} & Deps<ReturnType<typeof query>>/,
    );
    expect(result.exitCode).toBe(0);
    expect(result.rounds).toBe(1);
  });

  it('[repair] an unrelated type error is left, reported, and ends with exit code 3', async () => {
    const dir = await makeProject({ 'src/a.ts': NOT_FOUND_SOURCE });
    const out = diagnostic(
      'src/a.ts',
      { line: 7, column: 10 },
      2322,
      "Type 'string' is not assignable to type 'number'.",
    );
    const { ports } = scriptedTsc([out]);
    const result = await repairLoop(await projectInfo(dir), ports);
    expect(result.exitCode).toBe(3);
    expect(result.rounds).toBe(0);
    expect(result.changedFiles).toStrictEqual([]);
    expect(result.remaining).toStrictEqual([
      {
        file: 'src/a.ts',
        line: 7,
        column: 10,
        code: 2322,
        message: "Type 'string' is not assignable to type 'number'.",
      },
    ]);
    expect(await readFileText(dir, 'src/a.ts')).toBe(NOT_FOUND_SOURCE);
  });

  it('[repair] the loop stops at maxRounds with the last diagnostic remaining', async () => {
    const dir = await makeProject({ 'src/a.ts': THREE_USES });
    const message = (tag: string): string =>
      `Argument of type 'Op<void, ${tag}, {}>' is not assignable to parameter of type '"use: error not declared: ${tag}"'.`;
    const { ports, calls } = scriptedTsc(
      ['f1()', 'f2()', 'f3()'].map((needle, i) =>
        diagnostic('src/a.ts', locate(THREE_USES, needle), 2345, message(`E${String(i + 1)}`)),
      ),
    );
    const result = await repairLoop(await projectInfo(dir), ports, { maxRounds: 2 });
    expect(result.rounds).toBe(2);
    expect(calls).toHaveLength(3);
    expect(result.exitCode).toBe(3);
    expect(result.remaining.map((d) => d.message)).toStrictEqual([message('E3')]);
    const text = await readFileText(dir, 'src/a.ts');
    expect(text).toContain('ReturnType<typeof f1>');
    expect(text).toContain('ReturnType<typeof f2>');
    expect(text).not.toContain('ReturnType<typeof f3>');
  });

  it('[repair] a still-failing untyped failure site falls back to UnknownFailure', async () => {
    const dir = await makeProject({ 'src/a.ts': CLASSIFY_SOURCE });
    const at = locate(CLASSIFY_SOURCE, '=> cause');
    const out = diagnostic(
      'src/a.ts',
      { line: at.line, column: at.column + '=> '.length },
      2322,
      "Type 'unknown' is not assignable to type 'FetchFailed'.",
    );
    const { ports } = scriptedTsc([out, '']);
    const result = await repairLoop(await projectInfo(dir), ports);
    const text = await readFileText(dir, 'src/a.ts');
    expect(text).toMatch(/classify: \(cause\) => new UnknownFailure\(\{ cause \}\)/);
    expect(text).toMatch(/import \{ UnknownFailure \} from '[./]*airlocks\/unknown\.ts';/);
    expect(result.unknownFailureSites).toStrictEqual([{ file: 'src/a.ts', line: 3 }]);
    expect(result.exitCode).toBe(0);
  });

  it('[repair] tsc that cannot start is an error, not a type error', async () => {
    const dir = await makeProject({ 'src/a.ts': NOT_FOUND_SOURCE });
    const exec: Exec = {
      run: () => Promise.resolve({ code: 127, stdout: '', stderr: 'spawn tsc ENOENT' }),
    };
    const project = await projectInfo(dir);
    await expect(
      Promise.resolve().then(() => repairLoop(project, { ...realPorts, exec })),
    ).rejects.toThrow(/ENOENT/);
  });

  it('[repair] parseTscOutput reads plain, multi-line and Windows-path diagnostics and ignores the summary', () => {
    const text = [
      "src/a.ts(3,5): error TS2322: Type 'A' is not assignable to type 'B'.",
      "  Type 'X' is missing in type 'Y'.",
      "C:\\proj\\src\\b.ts(10,1): error TS2304: Cannot find name 'z'.",
      '',
      'Found 2 errors in 2 files.',
      '',
    ].join('\n');
    expect(parseTscOutput(text)).toStrictEqual([
      {
        file: 'src/a.ts',
        line: 3,
        column: 5,
        code: 2322,
        message: "Type 'A' is not assignable to type 'B'.\nType 'X' is missing in type 'Y'.",
      },
      {
        file: 'C:\\proj\\src\\b.ts',
        line: 10,
        column: 1,
        code: 2304,
        message: "Cannot find name 'z'.",
      },
    ]);
    expect(parseTscOutput('')).toStrictEqual([]);
  });
});
