import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { assert, describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import { eslintCompatPlugin } from '@oxlint/plugins';
import tseslint from 'typescript-eslint';
import { causeOf, unreachable } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { causeOf as coreCauseOf, unreachable as coreUnreachable } from '@better-effect/core';
import { causeOf as resultCauseOf } from '../../../../kernel/src/result.ts';
import { BORROWED_ROWS } from '../../../../../tools/config/lint/borrowed.ts';
import { STATIC_SCOPES } from '../../../../../tools/config/lint/scopes.ts';
import { localEslintPlugin } from '../../../../../tools/lint-local/eslint-plugin.ts';
import {
  createNoSharedCopy,
  GUARD_COPY_FILES,
  sharedHelpersFrom,
} from '../../../../../tools/lint-local/no-shared-copy.ts';
import { SHARED_HELPERS } from '../../../../../tools/lint-local/shared-helpers.ts';
import { expandInputs, watches } from '../support/nx-input-coverage.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const RULE = 'local/no-shared-copy';
const GUARD_RULE = 'local/no-guard-copy';
const DOMAIN_SPEC = 'ze-factory/domain/sample/test/sample.spec.ts';
const KIT_SPEC = 'packages/lint/test/sample.spec.ts';
const TOOL_SPEC = 'tools/hooks/test/sample.spec.ts';
const CLI_SOURCE = 'packages/cli/src/sample.ts';
const DOMAIN_FIXTURE = 'ze-factory/domain/sample/fixtures/sample.ts';
const PACKAGE_FIXTURE = 'packages/cli/fixtures/sample.ts';
const OXLINT_TIMEOUT_MS = 60_000;
const UNREACHABLE = "import { unreachable } from '@better-effect/core';\n";
const RECORD_BODY = "typeof input === 'object' && input !== null && !Array.isArray(input)";
const READ_VALUE = `function readValue<A, E>(outcome: Result<A, E>): A {
  return outcome.kind === 'ok' ? outcome.value : unreachable(\`expected ok, got \${outcome.kind}\`);
}
`;
const IS_JSON = `const isJson = (input: unknown): input is Json =>\n  ${RECORD_BODY};\n`;
const HOME = 'packages/sample/src/home.ts';
const ENTRY = { home: HOME, name: 'helper', importPath: '@sample/home', folders: ['packages/'] };

const copyOf = (name: string, helper: string, importPath: string): string =>
  `${RULE} \`${name}\` has the same body as the shared \`${helper}\`. Delete it and import \`${helper}\` from \`${importPath}\``;

const guardCopy = (name: string, helper: string): string =>
  copyOf(name, helper, '@better-effect/kernel/guards');

const HOME_COPY = copyOf('copy', 'helper', '@sample/home');
const TESTKIT_VALUE = copyOf('readValue', 'valueOf', '@better-effect/zf-testkit');
const DOMAIN_REPORTS = [TESTKIT_VALUE, guardCopy('isJson', 'isRecord')];

function isPlugin(value: unknown): value is ESLint.Plugin {
  return typeof value === 'object' && value !== null && 'rules' in value;
}

function reportsOf(
  code: string,
  filename: string,
  rules: readonly string[] = [RULE],
  plugin: ESLint.Plugin = localEslintPlugin,
): readonly string[] {
  for (const rule of rules) {
    const name = rule.replace('local/', '');
    expect(plugin.rules?.[name], `the plugin has the rule ${name}`).toBeDefined();
  }
  const config: Linter.Config = {
    files: ['**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { local: plugin },
    rules: Object.fromEntries(rules.map((rule) => [rule, 'error'])),
  };
  return new Linter({ configType: 'flat' })
    .verify(code, [config], { filename })
    .map(({ ruleId, message }) => `${String(ruleId)} ${message}`);
}

function pluginFor(home: (file: string) => string): ESLint.Plugin {
  const plugin: unknown = eslintCompatPlugin({
    meta: { name: 'local' },
    rules: { 'no-shared-copy': createNoSharedCopy(() => sharedHelpersFrom([ENTRY], home)) },
  });
  assert(isPlugin(plugin), 'the plugin has no rules');
  return plugin;
}

function withHome(home: () => string, code: string): readonly string[] {
  return reportsOf(code, 'packages/sample/src/copy.ts', [RULE], pluginFor(home));
}

const helperOf =
  (body: string): (() => string) =>
  () =>
    `export function helper(n: number) { return ${body}; }`;

const arrowOf = (body: string): string => `const copy = (n: number) => ${body};`;

const readHome = (home: string): string => readFileSync(path.join(ROOT, home), 'utf8');

const entryKey = ({ home, name }: { readonly home: string; readonly name: string }): string =>
  `${home}#${name}`;

const rowsOf = (
  home: string,
  importPath: string,
  folders: readonly string[],
  names: readonly string[],
) => names.map((name) => ({ home, name, importPath, folders: folders.toSorted() }));

const TOOLING = ['packages/tools/', 'tools/'];
const TESTKIT = [
  'ze-factory/adapters/',
  'ze-factory/apps/',
  'ze-factory/domain/',
  'ze-factory/harnesses/',
  'ze-factory/support/testkit/',
];
const FIRST_ENTRIES = [
  ...rowsOf(
    'packages/kernel/src/guards.ts',
    '@better-effect/kernel/guards',
    ['packages/', 'tools/', 'ze-factory/'],
    [
      'isRecord',
      'isNonNegativeInteger',
      'isNonNegativeSafeInteger',
      'isPositiveSafeInteger',
      'isNonNegativeFinite',
      'propertyOf',
      'errorMessage',
      'errorCode',
      'outcomeMessage',
    ],
  ),
  ...rowsOf(
    'packages/kernel/test/support/outcomes.ts',
    'packages/kernel/test/support/outcomes.ts',
    TOOLING,
    ['assertOk', 'assertFailure'],
  ),
  ...rowsOf(
    'packages/tools/test-support/src/results.ts',
    '@better-effect/tools-test-support/results',
    TOOLING,
    ['messageOf'],
  ),
  ...rowsOf(
    'packages/tools/test-support/src/isolated-git.ts',
    '@better-effect/tools-test-support/isolated-git',
    TOOLING,
    ['writeTree'],
  ),
  ...rowsOf('ze-factory/support/testkit/src/results.ts', '@better-effect/zf-testkit', TESTKIT, [
    'valueOf',
  ]),
  ...rowsOf(
    'ze-factory/contracts/model/src/try-op.ts',
    '@better-effect/zf-model',
    [...TESTKIT, 'ze-factory/contracts/'],
    ['valueOp'],
  ),
  ...rowsOf(
    'packages/lint/src/kit/ast.ts',
    'packages/lint/src/kit/ast.ts',
    ['packages/lint/'],
    ['identifierName', 'isNode', 'nodesOf'],
  ),
];

describe('local/no-shared-copy', () => {
  it('[NSC-01][regression] a renamed declaration and a renamed arrow of two helpers are each reported with the import', () => {
    expect(reportsOf(`${UNREACHABLE}${READ_VALUE}${IS_JSON}`, DOMAIN_FIXTURE)).toStrictEqual(
      DOMAIN_REPORTS,
    );
  });

  it('[NSC-02][regression] another body, a narrower guard, the home file and a folder that may not import the home give no report', () => {
    const other = 'function valueOf(form: HTMLFormElement): string { return form.value; }';
    const narrower = `function isObjectValue(value: DataValue): value is DataRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}`;
    const finite = "typeof value === 'number' && Number.isFinite(value) && value >= 0";
    const untyped = `const isAge = (value) => ${finite};`;
    const typed = `const isAge = (value: Age): value is number => ${finite};`;
    const report = guardCopy('isAge', 'isNonNegativeFinite');
    expect(reportsOf(other, DOMAIN_FIXTURE)).toStrictEqual([]);
    expect(reportsOf(narrower, DOMAIN_FIXTURE)).toStrictEqual([]);
    expect(reportsOf(typed, DOMAIN_FIXTURE)).toStrictEqual([]);
    expect(reportsOf(untyped, DOMAIN_FIXTURE)).toStrictEqual([report]);
    expect(reportsOf(untyped, 'packages/kernel/src/guards.ts')).toStrictEqual([]);
    expect(reportsOf(untyped, 'packages/kernel/src/other.ts')).toStrictEqual([report]);
    expect(reportsOf(`${UNREACHABLE}${READ_VALUE}`, 'packages/core/test/a.spec.ts')).toStrictEqual(
      [],
    );
    expect(
      reportsOf(`${UNREACHABLE}${READ_VALUE}`, 'ze-factory/support/pick/test/a.spec.ts'),
    ).toStrictEqual([]);
  });

  it('[NSC-03] the registry holds the first entries, and each entry names an export with enough tokens', () => {
    expect(SHARED_HELPERS.length).toBeGreaterThan(0);
    const firstKeys = new Set(FIRST_ENTRIES.map(entryKey));
    const listed = SHARED_HELPERS.filter((entry) => firstKeys.has(entryKey(entry))).map(
      ({ home, name, importPath, folders }) => ({
        home,
        name,
        importPath,
        folders: folders.toSorted(),
      }),
    );
    const byKey = (left: (typeof listed)[number], right: (typeof listed)[number]): number =>
      entryKey(left).localeCompare(entryKey(right));
    expect(listed.toSorted(byKey)).toStrictEqual(FIRST_ENTRIES.toSorted(byKey));
    const notExported = SHARED_HELPERS.filter(
      ({ home, name }) =>
        !new RegExp(`^export (?:function|const) ${name}\\b`, 'mu').test(readHome(home)),
    );
    expect(notExported).toStrictEqual([]);
    const { helpers } = sharedHelpersFrom(SHARED_HELPERS, readHome);
    expect(helpers.map(({ entry }) => entryKey(entry)).toSorted()).toStrictEqual(
      SHARED_HELPERS.map(entryKey).toSorted(),
    );
  });

  it('[NSC-04] only a copy of the body that the home holds now is reported, and a rule reads its home once', () => {
    const first = '(n * 2) + n + n + n + n';
    const second = '(n * 3) + n + n + n + n';
    const reads: string[] = [];
    const plugin = pluginFor((file) => {
      reads.push(file);
      return helperOf(first)();
    });
    expect(reads).toStrictEqual([]);
    const file = 'packages/sample/src/copy.ts';
    expect(reportsOf(arrowOf(first), file, [RULE], plugin)).toStrictEqual([HOME_COPY]);
    expect(reportsOf(arrowOf(second), file, [RULE], plugin)).toStrictEqual([]);
    expect(reads).toStrictEqual([HOME]);
    expect(withHome(helperOf(second), arrowOf(first))).toStrictEqual([]);
    expect(withHome(helperOf(second), arrowOf(second))).toStrictEqual([HOME_COPY]);
  });

  it('[NSC-05] the lint configuration inputs of Nx watch each home of the registry', () => {
    const nx: unknown = JSON.parse(readHome('nx.json'));
    const named = isRecord(nx) ? nx['namedInputs'] : undefined;
    assert(isRecord(named), 'nx.json has no namedInputs');
    const inputs = named['lintConfig'];
    assert(isArray(inputs), 'nx.json has no lintConfig');
    const homes = [...new Set(SHARED_HELPERS.map(({ home }) => home))];
    expect(homes.length).toBeGreaterThan(0);
    const expanded = expandInputs(inputs, named);
    expect(homes.filter((home) => !watches(expanded, home))).toStrictEqual([]);
  });

  it('[NSC-06] the helper and the copy each need 12 tokens in the compared body', () => {
    const eleven = 'n + n + n + n + n + n';
    const thirteen = '(n + n) + n + n + n + n';
    const twelve = 'n + n + n + n + n + -n';
    expect(withHome(helperOf(thirteen), arrowOf(eleven))).toStrictEqual([]);
    expect(withHome(helperOf(eleven), arrowOf(thirteen))).toStrictEqual([]);
    expect(withHome(helperOf(`(${eleven})`), arrowOf(`(${eleven})`))).toStrictEqual([]);
    expect(withHome(helperOf(twelve), arrowOf(twelve))).toStrictEqual([HOME_COPY]);
    const short = "typeof n === 'function'";
    expect(withHome(helperOf(short), arrowOf(short))).toStrictEqual([]);
    const block = (body: string): string => `{ const a = n; return ${body}; }`;
    const blockHome = (body: string) => () => `export function helper(n: number) ${block(body)}`;
    expect(withHome(blockHome('a'), arrowOf(block('a')))).toStrictEqual([]);
    expect(withHome(blockHome('a + n'), arrowOf(block('a + n')))).toStrictEqual([HOME_COPY]);
  });

  it('[NSC-07][regression] a copy that no-guard-copy reports gets one report', () => {
    const both = [GUARD_RULE, RULE];
    const named = `function isRecord(input: unknown) { return ${RECORD_BODY}; }`;
    const message =
      'const textOf = (thrown: unknown) => thrown instanceof Error ? thrown.message : String(thrown);';
    const readKey = readHome('packages/kernel/src/guards.ts')
      .split(/^export /mu)
      .filter((part) => part.startsWith('function propertyOf'))
      .join('')
      .replace('propertyOf', 'readKey');
    const guardModule = 'import it from @better-effect/kernel/guards';
    for (const [code, name, helper, guardReport] of [
      [named, 'isRecord', 'isRecord', `"isRecord" copies a shared guard: ${guardModule}`],
      [IS_JSON, 'isJson', 'isRecord', `This function copies isRecord: ${guardModule}`],
      [message, 'textOf', 'errorMessage', `This expression copies errorMessage: ${guardModule}`],
    ] as const) {
      for (const file of [CLI_SOURCE, 'tools/scripts/test/sample.spec.ts']) {
        expect(reportsOf(code, file, both), `${name} in ${file}`).toStrictEqual([
          `${GUARD_RULE} ${guardReport}`,
        ]);
      }
      expect(reportsOf(code, PACKAGE_FIXTURE)).toStrictEqual([guardCopy(name, helper)]);
    }
    expect(reportsOf(readKey, CLI_SOURCE, both)).toStrictEqual([
      guardCopy('readKey', 'propertyOf'),
    ]);
    const row = BORROWED_ROWS.find(({ id }) => id === GUARD_RULE);
    const scopes = new Set((row?.internal ?? []).flatMap(({ files }) => files ?? []));
    const globs: Readonly<Record<string, readonly string[]>> = STATIC_SCOPES;
    expect([...scopes].flatMap((scope) => globs[scope] ?? [scope])).toStrictEqual([
      ...GUARD_COPY_FILES,
    ]);
  });

  it('[NSC-2678-1] a guard copy in a test helper or a spec gets only the no-guard-copy report', () => {
    const both = [GUARD_RULE, RULE];
    const report = `${GUARD_RULE} This function copies isRecord: import it from @better-effect/kernel/guards`;
    for (const file of [
      'packages/cli/test/sample.ts',
      'packages/cli/test/support/sample.ts',
      'packages/cli/sample.spec.ts',
      DOMAIN_SPEC,
    ]) {
      expect(reportsOf(IS_JSON, file, both), file).toStrictEqual([report]);
    }
    expect(reportsOf(IS_JSON, 'packages/cli/testing/sample.ts')).toStrictEqual([
      guardCopy('isJson', 'isRecord'),
    ]);
  });

  it('[NSC-08] an outer name counts by what it refers to, not by its spelling', () => {
    const body = 'Array.isArray(list) ? list.filter(isRecord) : []';
    const nodes = `const recordsIn = (list: unknown) => ${body};`;
    const kit = copyOf('recordsIn', 'nodesOf', 'packages/lint/src/kit/ast.ts');
    const kernelGuard = "import { isRecord } from '@better-effect/kernel/guards';\n";
    const kitGuard = "import { isRecord } from '../src/kit/ast.ts';\n";
    const renamed = "import { isRecord as isFields } from '../src/kit/ast.ts';\n";
    expect(reportsOf(`${kernelGuard}${nodes}`, KIT_SPEC)).toStrictEqual([]);
    expect(reportsOf(`${kitGuard}${nodes}`, KIT_SPEC)).toStrictEqual([kit]);
    expect(
      reportsOf(`${renamed}${nodes.replace('(isRecord)', '(isFields)')}`, KIT_SPEC),
    ).toStrictEqual([kit]);
    expect(
      reportsOf(`${kitGuard}const Array = { isArray: () => true };\n${nodes}`, KIT_SPEC),
    ).toStrictEqual([]);
    const namespace = "import * as core from '@better-effect/core';\n";
    for (const code of [
      `function unreachable() {}\n${READ_VALUE}`,
      `enum unreachable { never }\n${READ_VALUE}`,
      `import { unreachable } from './other.ts';\n${READ_VALUE}`,
      `${namespace}${READ_VALUE.replace('unreachable(', 'core.unreachable(')}`,
    ]) {
      expect(reportsOf(code, DOMAIN_SPEC), code).toStrictEqual([]);
    }
    expect(
      reportsOf(`import { unreachable } from '@better-effect/kernel';\n${READ_VALUE}`, DOMAIN_SPEC),
    ).toStrictEqual([TESTKIT_VALUE]);
    expect(coreUnreachable).toBe(unreachable);
    expect(coreCauseOf).toBe(causeOf);
    expect(resultCauseOf).toBe(causeOf);
  });

  it('[NSC-09] a renamed local or the function itself is the same, and a wrong, swapped or shadowing local is not', () => {
    const imports =
      "import { mkdirSync, writeFileSync } from 'node:fs';\nimport path from 'node:path';\n";
    const write = (written: string): string => `${imports}
function write(base: string, files: Files): void {
  for (const [name, text] of Object.entries(files)) {
    const target = path.join(base, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(${written});
  }
}`;
    const importPath = '@better-effect/tools-test-support/isolated-git';
    expect(reportsOf(write('target, text'), TOOL_SPEC)).toStrictEqual([
      copyOf('write', 'writeTree', importPath),
    ]);
    expect(reportsOf(write('target, name'), TOOL_SPEC)).toStrictEqual([]);
    expect(reportsOf(write('text, target'), TOOL_SPEC)).toStrictEqual([]);
    const home =
      'export const helper = (a: string[]) => a.map((b) => b + a.length + b + a.length);';
    const copy = (inner: string): string =>
      `const copy = (x: string[]) => x.map((${inner}) => ${inner} + x.length + ${inner} + x.length);`;
    expect(withHome(() => home, copy('y'))).toStrictEqual([HOME_COPY]);
    expect(withHome(() => home, copy('x'))).toStrictEqual([]);
    const recursive = 'n > 0 ? n + helper(n - 1) : 0';
    expect(
      withHome(helperOf(recursive), arrowOf(recursive.replace('helper', 'copy'))),
    ).toStrictEqual([HOME_COPY]);
  });

  it('[NSC-10] wrappers and comments do not count, and an optional chain, a member name and a string do', () => {
    const home = "export const helper = (a: Row) => a.b.c + 'x' + a.d + a.e + a.f;";
    const copy = (body: string): string => `const copy = (a: Row) => ${body};`;
    const wrapped = "(a.b!.c as string) + /* 'y' */ ('x' satisfies string) + (a.d) + a.e + a.f";
    expect(withHome(() => home, copy(wrapped))).toStrictEqual([HOME_COPY]);
    for (const body of [
      "a.b?.c + 'x' + a.d + a.e + a.f",
      "a.b.c + 'x' + a.d + a.e + a.g",
      "a.b.c + 'y' + a.d + a.e + a.f",
      'a.b.c + x + a.d + a.e + a.f',
    ]) {
      expect(
        withHome(() => home, copy(body)),
        body,
      ).toStrictEqual([]);
    }
  });

  it('[NSC-11] each module function is judged, and a nested copy, an empty file and another function kind are silent', () => {
    const second = READ_VALUE.replace('readValue', 'readOther');
    const exported = `${UNREACHABLE}export ${READ_VALUE}export default ${second}`;
    expect(reportsOf(exported, DOMAIN_SPEC)).toStrictEqual([
      TESTKIT_VALUE,
      copyOf('readOther', 'valueOf', '@better-effect/zf-testkit'),
    ]);
    const nested = `${UNREACHABLE}function outer() {\n${READ_VALUE}return readValue;\n}`;
    expect(reportsOf(nested, DOMAIN_SPEC)).toStrictEqual([]);
    expect(reportsOf('', DOMAIN_SPEC)).toStrictEqual([]);
    const sum = '{ return n + n + n + n + n + -n; }';
    for (const [keyword, star] of [
      ['async ', ''],
      ['', '*'],
    ] as const) {
      const home = () => `export ${keyword}function${star} helper(n: number) ${sum}`;
      const same = `const copy = ${keyword}function${star} (n: number) ${sum};`;
      expect(withHome(home, same), same).toStrictEqual([HOME_COPY]);
      expect(withHome(home, `function copy(n: number) ${sum}`), same).toStrictEqual([]);
    }
  });

  it('[NSC-12] a missing home and a home that does not parse stop the run, and a home without the export gives no helper', () => {
    const missing = (): string => readHome(HOME);
    expect(() => sharedHelpersFrom([ENTRY], missing)).toThrow(/^ENOENT: /u);
    expect(() => withHome(missing, 'const a = 1;')).toThrow(/^ENOENT: /u);
    expect(() => sharedHelpersFrom([ENTRY], () => 'export function (')).toThrow(/expected/u);
    const without = 'export function other(n: number) { return n + n + n + n + n + -n; }';
    expect(sharedHelpersFrom([ENTRY], () => without).helpers).toStrictEqual([]);
  });

  it(
    '[NSC-13] [regression] the oxlint binary reports the same two copies as ESLint',
    () => {
      const found = oxlintReports([`${UNREACHABLE}${READ_VALUE}${IS_JSON}`]);
      expect(found).toStrictEqual(DOMAIN_REPORTS.toSorted());
    },
    OXLINT_TIMEOUT_MS,
  );

  it('[NSC-14] imports match direct value bindings and named defaults but skip keys, initializers, types and forwards', () => {
    const prefix = 'n + n + n + n + n + n + ';
    const rows = [
      'const fallback = 7',
      'const { fallback } = { fallback: 7 }',
      'const { key: fallback } = { key: 7 }',
      'const { nest: { fallback } } = { nest: { fallback: 7 } }',
      'const { fallback = 7 } = {}',
      'const [fallback] = [7]',
      'const [, fallback] = [1, 7]',
      'const x = 1, { fallback } = { fallback: 7 }',
      'const [...fallback] = [7]',
      'const { ...fallback } = { x: 7 }',
      'const { ["x"]: [fallback = 7] } = { x: [] }',
    ];
    const failures: string[] = [];
    for (const from of ['./home.ts', '../src/home.ts', '@sample/home']) {
      const match = (head: string, value: string, pick: string, use: string, yes = true): void => {
        const home = `${head};${helperOf(`${prefix}${value}`)()}`;
        const code = `import ${pick} from '${from}';${arrowOf(`${prefix}${use}`)}`;
        const reports = withHome(() => home, code);
        const missed = reports.length !== 1 || reports[0] !== HOME_COPY;
        const unexpected = reports.length !== 0;
        if (yes ? missed : unexpected) {
          failures.push(`${home}${code}${JSON.stringify(reports)}`);
        }
      };
      for (const row of rows) {
        match(`export ${row}`, 'fallback', '{fallback}', 'fallback');
        match(`export ${row}`, 'fallback', '{fallback as picked}', 'picked');
      }
      match(
        'const fallback = 7; export {fallback as actual}',
        'fallback',
        '{actual as picked}',
        'picked',
      );
      for (const pick of ['picked', '{default as picked}']) {
        match(
          'export default class fallback { static value = 7 }',
          'fallback.value',
          pick,
          'picked.value',
        );
        match('export default function fallback(){return 7}', 'fallback()', pick, 'picked()');
      }
      for (const other of [
        "export {fallback} from './other.ts'",
        "export * from './other.ts'",
        "export {x as fallback} from './other.ts'",
        'export type {fallback}',
        'export const {fallback: x} = {fallback:7}',
        'export const {x = fallback} = {}',
      ]) {
        match(`const fallback = 7;${other}`, 'fallback', '{fallback as picked}', 'picked', false);
      }
    }
    expect(failures).toStrictEqual([]);
  });

  it(
    '[NSC-15][regression] ESLint and oxlint resolve the runtime import in either order with a type alias or interface',
    () => {
      const sources: string[] = [];
      const expected: string[] = [];
      const add = (prefix: string, matches: boolean): void => {
        const name = `read${String(sources.length)}`;
        sources.push(`${prefix}${READ_VALUE.replace('readValue', name)}`);
        if (matches) expected.push(copyOf(name, 'valueOf', '@better-effect/zf-testkit'));
      };
      for (const type of ['type unreachable = string;', 'interface unreachable { x: number }']) {
        add(`${type}${UNREACHABLE}`, true);
        add(`${UNREACHABLE}${type}`, true);
        add(`${type}import {unreachable} from './other.ts';`, false);
        add(`${type}function unreachable(){}`, false);
      }
      add("import type {unreachable} from '@better-effect/core';", false);
      add("import {type unreachable} from '@better-effect/core';", false);
      add('namespace unreachable { export const x = 1 }', false);
      add('if (true) {var unreachable = () => 1}', false);
      const eslint = sources.flatMap((source) => reportsOf(source, DOMAIN_FIXTURE)).toSorted();
      const oxlint = oxlintReports(sources);
      const wanted = expected.toSorted();
      expect({ eslint, oxlint }).toStrictEqual({ eslint: wanted, oxlint: wanted });
      const body = `(input: unknown) => ${RECORD_BODY}`;
      const pair = `const first = ${body}, second = ${body};`;
      expect(reportsOf(pair, DOMAIN_FIXTURE)).toStrictEqual([
        guardCopy('first', 'isRecord'),
        guardCopy('second', 'isRecord'),
      ]);
      expect(reportsOf(`type Array = string;${IS_JSON}`, DOMAIN_FIXTURE)).toStrictEqual([
        DOMAIN_REPORTS[1],
      ]);
      expect(reportsOf(`const Array = {};${IS_JSON}`, DOMAIN_FIXTURE)).toStrictEqual([]);
    },
    OXLINT_TIMEOUT_MS,
  );
});

describe('the TypeScript API helpers of local/no-shared-copy', () => {
  const home = 'packages/tools/io/src/typescript-source.ts';
  const importPath = '@better-effect/tools-io/typescript-source';
  const source = 'tools/scripts/lint-api/sample.ts';
  const ts = "import ts from 'typescript';";
  const guard = `${ts}import { isObjectType } from '${importPath}';`;
  const aliasBody =
    '(symbol.flags & ts.SymbolFlags.Alias) === 0 ? symbol : checker.getAliasedSymbol(symbol)';
  const objectBody = '(type.flags & ts.TypeFlags.Object) !== 0';
  const flagBody = '(type.objectFlags & ts.ObjectFlags.Reference) !== 0';
  const referenceBody = `isObjectType(type) && ${flagBody}`;
  const resolver = (body: string): string =>
    `${ts}function resolved(checker: ts.TypeChecker, symbol: ts.Symbol) { ${body}; }`;
  const typeGuard = (name: string, body: string): string =>
    `const ${name} = (type: ts.Type): type is ts.ObjectType => ${body};`;
  const alias = resolver(`return ${aliasBody}`);
  const localObject = `${ts}${typeGuard('isObjectType', objectBody)}`;
  const aliasReport = copyOf('resolved', 'unaliasedSymbol', importPath);
  const objectReport = copyOf('isObjectType', 'isObjectType', importPath);

  it('[NSC-5421-1] a copy of each TypeScript API helper in a script and in a tool package is reported with the import', () => {
    const reference = `${guard}${typeGuard('isReference', referenceBody)}`;
    for (const file of [source, 'packages/tools/sample/src/sample.ts']) {
      expect(reportsOf(alias, file), file).toStrictEqual([aliasReport]);
      expect(reportsOf(localObject, file), file).toStrictEqual([objectReport]);
      expect(reportsOf(reference, file), file).toStrictEqual([
        copyOf('isReference', 'isTypeReference', importPath),
      ]);
    }
  });

  it('[NSC-5421-2] an alias reader that stops at a type-only export, takes one step or uses a namespace import is no copy', () => {
    const typeOnly = 'symbol.declarations?.some(ts.isTypeOnlyImportOrExportDeclaration)';
    const immediate = aliasBody.replace('getAliasedSymbol', 'getImmediateAliasedSymbol');
    expect(reportsOf(alias, source)).toStrictEqual([aliasReport]);
    for (const code of [
      resolver(`if (${typeOnly}) return symbol; return ${aliasBody}`),
      resolver(`return ${immediate}`),
      alias.replace('import ts', 'import * as ts'),
    ]) {
      expect(reportsOf(code, source), code).toStrictEqual([]);
    }
  });

  it('[NSC-5421-3] a reference guard is a copy only when it calls the shared object guard', () => {
    const targetBody = `${objectBody} && 'target' in type`;
    const local = `${localObject}${typeGuard('isReference', referenceBody)}`;
    expect(reportsOf(local, source)).toStrictEqual([objectReport]);
    for (const body of [flagBody, targetBody]) {
      const code = `${ts}${typeGuard('isReference', body)}`;
      expect(reportsOf(code, source), code).toStrictEqual([]);
    }
  });

  it('[NSC-5421-4] the registry names the three helpers for the tooling folders, and the home and another package are silent', () => {
    const rows = SHARED_HELPERS.filter((entry) => entry.home === home);
    const names = ['unaliasedSymbol', 'isObjectType', 'isTypeReference'];
    expect(rows).toStrictEqual(rowsOf(home, importPath, TOOLING, names));
    for (const file of [home, CLI_SOURCE]) {
      expect(reportsOf(alias, file), file).toStrictEqual([]);
    }
  });
});

function oxlintReports(sources: readonly string[]): readonly string[] {
  const folder = mkdtempSync(path.join(tmpdir(), 'shared-copy-'));
  try {
    const config = path.join(folder, 'oxlintrc.json');
    const sample = path.join(folder, DOMAIN_FIXTURE);
    mkdirSync(path.dirname(sample), { recursive: true });
    for (const [index, code] of sources.entries()) {
      writeFileSync(path.join(path.dirname(sample), `case${String(index)}.ts`), code);
    }
    writeFileSync(
      config,
      JSON.stringify({
        categories: { correctness: 'off' },
        jsPlugins: [path.join(ROOT, 'tools/lint-local/local.plugin.ts')],
        rules: { [RULE]: 'error' },
      }),
    );
    const run = spawnSync(
      path.join(ROOT, 'node_modules/.bin/oxlint'),
      ['--disable-nested-config', '-c', config, '-f', 'json', 'ze-factory'],
      {
        cwd: folder,
        encoding: 'utf8',
        env: { ...process.env, NODE_OPTIONS: '--conditions=@better-effect/source' },
      },
    );
    const parsed: unknown = run.stdout.startsWith('{') ? JSON.parse(run.stdout) : undefined;
    const list = isRecord(parsed) && isArray(parsed['diagnostics']) ? parsed['diagnostics'] : [];
    const found = list.filter(isRecord).map((item) => `${RULE} ${String(item['message'])}`);
    return found.toSorted();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
