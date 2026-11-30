/*
Feature: repair stage (type-check loop after the rewrite)
  As a developer whose project was rewritten by the codemod
  I want the compiler's own diagnostics used to widen declared failures and deps
  So that the project type-checks without hand edits, and what cannot be fixed ends the run with exit code 3

  Background:
    Given a project in a temp directory and a fake tsc that prints scripted output per round
    And tsc is started through the Exec port as `tsc --noEmit -p <tsconfig>`

  Scenario: a clean project needs no round
    Given tsc prints nothing
    When repairLoop runs
    Then 0 rounds ran, no file changed, the exit code is 0 and tsc ran once

  Scenario: a failure missing from an op spec is added and the second round is clean
    Given a diagnostic "use: error not declared: NotFound" at the argument of a `use` call
    When repairLoop runs
    Then the spec of the enclosing op lists ErrorOf of that argument
    And 1 round ran, the next tsc output is clean and the exit code is 0

  Scenario: a failure from a service-local member call never adds an out-of-scope typeof
    Given a diagnostic "use: error not declared: NotFound" at `store.load('x')` where store is a local of the op body typed by an interface Store
    When repairLoop runs
    Then no `typeof store` appears in the spec, because that local is not in scope at the spec position

  Scenario: a call whose callee is itself a call is never wrapped in typeof (T-1001)
    Given a diagnostic "use: error not declared: Unavailable" at `use(airlock({ classify })((signal) => f(signal)))`
    When repairLoop runs
    Then the text contains no `typeof airlock(`, the file still parses without syntactic diagnostics
    And the spec gains the tag the diagnostic names (T-1050), not a typeof, and the next tsc output is clean

  Scenario: an inline airlock call argument declares the tag named in the diagnostic (T-1050)
    Given a diagnostic "use: error not declared: Unavailable" at `use(airlock({ classify })(fn))` and a class Unavailable declared in the file
    When repairLoop runs
    Then the spec of the enclosing op becomes `errors: Unavailable`, nothing is hoisted, no ErrorOf import is added
    And 1 round ran, the file parses and the exit code is 0

  Scenario: a ternary argument declares the tag named in the diagnostic (T-1050)
    Given a diagnostic "use: error not declared: NotFound" at `use(cond ? opA() : opB())` and a class NotFound declared in the file
    When repairLoop runs
    Then the spec of the enclosing op lists NotFound, the file parses and the exit code is 0

  Scenario: a tag imported into the file is accepted and joins an existing errors member (T-1050)
    Given a diagnostic "use: error not declared: Unavailable" at an inline call, the op spec already says `errors: NotFound` and Unavailable is imported
    When repairLoop runs
    Then the spec says `errors: NotFound | Unavailable`

  Scenario: a union of tags in the diagnostic is added member by member (T-1050)
    Given a diagnostic "use: error not declared: NotFound | Unavailable" at an inline call and both classes are declared
    When repairLoop runs
    Then the spec lists both and the file parses

  Scenario: a tag that is not declared or imported in the file is not invented (T-1050)
    Given a diagnostic "use: error not declared: Ghost" at an inline call and no Ghost in the file
    When repairLoop runs
    Then the file is unchanged, the diagnostic is in remaining and the exit code is 3

  Scenario: a tag text that is not a plain name is not written into the spec (T-1050)
    Given a diagnostic "use: error not declared: { a: 1 }" at an inline call
    When repairLoop runs
    Then the file is unchanged and parses, and the exit code is 3

  Scenario: a deps diagnostic on an inline call has no tag fallback (T-1050)
    Given a diagnostic "use: dep not declared: db" at an inline call
    When repairLoop runs
    Then the file is unchanged, because a dep name is a key and not a type

  Scenario: the same holds for a deps diagnostic on a curried call
    Given a diagnostic "use: dep not declared: db" at `use(make({ x: 1 })(arg))`
    When repairLoop runs
    Then no `typeof make(` appears, the file parses and nothing changed

  Scenario: an element-access callee is not a valid typeof operand
    Given a diagnostic "use: error not declared: NotFound" at `use(api['load']('x'))` where api is a module-level const
    When repairLoop runs
    Then no `typeof api[` appears and the file parses

  Scenario: a module-level property chain callee still becomes typeof of the chain
    Given a diagnostic "use: error not declared: NotFound" at `use(api.load('x'))` where api is a module-level const
    When repairLoop runs
    Then the spec lists ErrorOf<ReturnType<typeof api.load>> and the file parses

  Scenario: a deps member missing from an op spec is added
    Given a diagnostic "use: dep not declared: db" at the argument of a `use` call
    When repairLoop runs
    Then the spec of the enclosing op lists Deps of that argument and the project is clean afterwards

  Scenario: an unrelated type error is left and reported with exit code 3
    Given a diagnostic that no fix recognises
    When repairLoop runs
    Then no file changed, the diagnostic is in remaining and the exit code is 3

  Scenario: the loop stops at maxRounds
    Given a fixable diagnostic for a different `use` call every round and maxRounds 2
    When repairLoop runs
    Then 2 rounds ran, tsc ran 3 times, the last diagnostic remains and the exit code is 3

  Scenario: a still-failing untyped failure site falls back to UnknownFailure
    Given a classify function that returns its untyped cause and a diagnostic inside it that no round fixes
    When repairLoop runs
    Then the classify result becomes a new UnknownFailure carrying the cause and the site is listed
    And the next tsc output is clean and the exit code is 0

  Scenario: tsc that cannot start is an error, not a type error
    Given a process failure without any diagnostic
    When repairLoop runs
    Then it rejects with the process output

  Scenario: parseTscOutput reads diagnostics
    Given tsc output with a plain line, a line with a continuation, a Windows path and a summary line
    When it is parsed
    Then each error becomes one diagnostic with file, line, column, code and message, continuation lines joined with a newline, and the summary is ignored
    And empty output gives no diagnostics

  Scenario: the default round limit is 5
    Then MAX_REPAIR_ROUNDS is 5

Unit tests are generated from this BDD description.
*/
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
    expect(result).toEqual({
      rounds: 0,
      changedFiles: [],
      remaining: [],
      unknownFailureSites: [],
      exitCode: 0,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual(expect.arrayContaining(['--noEmit', '-p', 'tsconfig.json']));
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
    expect(result.changedFiles).toEqual(['src/a.ts']);
    expect(result.remaining).toEqual([]);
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
    expect(parseErrors(text)).toEqual([]);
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
    expect(parseErrors(text)).toEqual([]);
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
    expect(parseErrors(text)).toEqual([]);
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
    expect(parseErrors(text)).toEqual([]);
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
    expect(result.changedFiles).toEqual([]);
    expect(result.remaining).toEqual([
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
    expect(result.remaining.map((d) => d.message)).toEqual([message('E3')]);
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
    expect(result.unknownFailureSites).toEqual([{ file: 'src/a.ts', line: 3 }]);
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
    expect(parseTscOutput(text)).toEqual([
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
    expect(parseTscOutput('')).toEqual([]);
  });
});
