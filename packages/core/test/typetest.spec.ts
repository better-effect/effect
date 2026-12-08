import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { unreachable } from '../../kernel/src/unreachable.ts';

const TEST_DIR = fileURLToPath(new URL('.', import.meta.url));
const SCRATCH_ROOT = join(TEST_DIR, '..', 'node_modules');
const TSC_PATH = join(TEST_DIR, '..', '..', '..', 'node_modules', 'typescript', 'lib', 'tsc.js');
const CONFIG_PATH = join(TEST_DIR, 'tsconfig.typetest.json');
const COMPILE_TIMEOUT_MS = 120000;
const LOOSENED_LINE = "  await run(adminPage('42'));\n";
const LOOSENED_REPLACEMENT = "  await run(adminPage('42'), { db });\n";

interface Diagnostic {
  readonly file: string;
  readonly line: number;
  readonly code: string;
  readonly message: string;
  readonly continuation: readonly string[];
}

interface Compiled {
  readonly status: number | null;
  readonly diagnostics: readonly Diagnostic[];
}

function parseDiagnostics(output: string): Diagnostic[] {
  const found: Diagnostic[] = [];
  const continuation: string[][] = [];
  for (const text of output.split('\n')) {
    const match = /^(.+?)\((\d+),\d+\): error (TS\d+): (.*)$/.exec(text);
    if (match !== null) {
      found.push({
        file: match[1] ?? '',
        line: Number(match[2]),
        code: match[3] ?? '',
        message: match[4] ?? '',
        continuation: [],
      });
      continuation.push([]);
    } else if (/^\s+\S/.test(text)) {
      continuation[continuation.length - 1]?.push(text);
    }
  }
  return found.map((diagnostic, index) => ({
    ...diagnostic,
    continuation: continuation[index] ?? [],
  }));
}

function compileConfig(configPath: string): Compiled {
  const child = spawnSync(process.execPath, [TSC_PATH, '-p', configPath, '--pretty', 'false'], {
    encoding: 'utf8',
    timeout: COMPILE_TIMEOUT_MS,
  });
  return { status: child.status, diagnostics: parseDiagnostics(child.stdout) };
}

function compilerOptionsOf(file: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const options: unknown =
    typeof parsed === 'object' && parsed !== null
      ? Reflect.get(parsed, 'compilerOptions')
      : undefined;
  if (typeof options !== 'object' || options === null) {
    return unreachable(`${file} has no compilerOptions object`);
  }
  return Object.fromEntries(Object.entries(options));
}

let mainCompile: Compiled | undefined;
function compileFixture(): Compiled {
  mainCompile ??= compileConfig(CONFIG_PATH);
  return mainCompile;
}

function compileSource(
  name: string,
  source: string,
  extraFiles: Readonly<Record<string, string>> = {},
): Compiled {
  mkdirSync(SCRATCH_ROOT, { recursive: true });
  const dir = mkdtempSync(join(SCRATCH_ROOT, '.work-'));
  try {
    for (const [file, text] of Object.entries({ ...extraFiles, [name]: source })) {
      writeFileSync(join(dir, file), text);
    }
    writeFileSync(
      join(dir, 'tsconfig.json'),
      JSON.stringify({
        extends: '../../../../tsconfig.base.json',
        compilerOptions: compilerOptionsOf(CONFIG_PATH),
        include: [name],
      }),
    );
    return compileConfig(join(dir, 'tsconfig.json'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const SCENARIO_DIR = join(TEST_DIR, 'typetest');
const KERNEL_FIXTURE_NAME = 'typetest-airlock-classify.ts';
const KERNEL_FIXTURE_PATH = join(TEST_DIR, '..', '..', 'kernel', 'test', KERNEL_FIXTURE_NAME);
const RUN_FIXTURE_NAME = 'run.ts';

function scenarioPath(key: string): string {
  return key === 'airlock-classify' ? KERNEL_FIXTURE_PATH : join(SCENARIO_DIR, `${key}.ts`);
}

function scenarioKeys(): string[] {
  return readdirSync(SCENARIO_DIR)
    .filter((name) => name.endsWith('.ts'))
    .map((name) => name.slice(0, -'.ts'.length))
    .toSorted();
}

function allSources(): string {
  return [...scenarioKeys().map(scenarioPath), KERNEL_FIXTURE_PATH]
    .map((file) => readFileSync(file, 'utf8'))
    .join('\n');
}

function inspectScenario(key: string): {
  diagnostics: Diagnostic[];
  expectedErrors: number;
} {
  const file = scenarioPath(key);
  const text = readFileSync(file, 'utf8');
  const diagnostics = compileFixture().diagnostics.filter((d) => resolve(d.file) === file);
  const expectedErrors = text
    .split('\n')
    .filter((line) => /^\s*\/\/ @ts-expect-error/.test(line)).length;
  return { diagnostics, expectedErrors };
}

function expectRegionClean(key: string, expectedErrors: number): void {
  const found = inspectScenario(key);
  expect(found.expectedErrors).toBe(expectedErrors);
  expect(found.diagnostics).toStrictEqual([]);
}

const SCENARIO_CASES: readonly (readonly [string, string, number])[] = [
  ['[new] NamedError classes have literal tags, typed fields and read-only fields', 'tagged', 3],
  [
    '[new] op shape, inference of value, errors and deps, and the plain function shape',
    'op-shape',
    1,
  ],
  ['[new] declared errors are checked for fail and use', 'fail-use', 2],
  ['[new] declared deps are checked for use and in the body', 'deps', 3],
  ['[new] run returns a promise of the outcome and checks its arguments', 'run', 4],
  ['[new] the removed runners are not part of the entry', 'removed-runners', 4],
  [
    '[new] a switch over the four outcome kinds is exhaustive and three cases are not',
    'switch-exhaustive',
    2,
  ],
  ['[new] Clock.sleep takes the signal inside an options object', 'clock-sleep', 1],
  ['[new] Result is a plain data union that narrows', 'result', 1],
  ['[new] recover, orElse, map, mapError and tap compute exact types', 'recover', 3],
  ['[new] provide narrows the deps and rejects wrong types', 'provide', 3],
  ['[new] settle, asResult and shield types and misuse', 'settle', 3],
  ['[new] all, allSettled, race and any keep shape, failures and deps', 'collections', 3],
  ['[new] timeout adds TimeoutLimitError unless a fallback is given', 'timeout', 3],
  ['[new] resource and airlock types and misuse', 'resource-airlock', 2],
  [
    '[new] an explicit exported union is checked against classify by assignment',
    'airlock-classify',
    2,
  ],
  ['[new] combinators nested inside use keep inference', 'nesting', 1],
  ['[new] recover removes exactly the handled tags and refuses unknown ones', 'recover-exact', 1],
  [
    '[new] timeout adds TimeoutLimitError to the failures and the fallback form removes the need for it',
    'timeout-failures',
    1,
  ],
  ['[new] types infer without any in the library constraints', 'any-op', 0],
  [
    '[new] two structurally identical op types from different declarations interoperate',
    'interop',
    0,
  ],
];

describe('core/typetest', () => {
  for (const [title, key, count] of SCENARIO_CASES) {
    it(
      title,
      () => {
        expectRegionClean(key, count);
      },
      COMPILE_TIMEOUT_MS,
    );
  }

  it(
    '[new] the fixture file compiles clean under the strict flags',
    () => {
      const compiled = compileFixture();
      expect(compiled.diagnostics).toStrictEqual([]);
      expect(compiled.status).toBe(0);
      const fixtureText = allSources();
      expect(fixtureText).not.toMatch(/:\s*any\b|<any[,>]|\bas any\b|\bany\[\]|\|\s*any\b/);
      expect(fixtureText).not.toMatch(/[\w)\]]!(?!=)/);
      expect(fixtureText).not.toMatch(/import\s+\*|export\s+\*/);
      const options = compilerOptionsOf(CONFIG_PATH);
      expect(options['target']).toBe('es2024');
      expect(options['lib']).toStrictEqual(['es2024', 'esnext.disposable', 'dom']);
    },
    COMPILE_TIMEOUT_MS,
  );

  it('[new] scope and spawn type checks are not part of wave A', () => {
    const fixtureText = allSources();
    expect(fixtureText).not.toMatch(/\bscope\b/);
    expect(fixtureText).not.toMatch(/\bspawn\b/);
    expect(fixtureText).not.toMatch(/\bTask\b/);
    const listed = SCENARIO_CASES.map(([, key]) => key).filter((key) => key !== 'airlock-classify');
    expect(scenarioKeys()).toStrictEqual([...listed, 'fixtures'].toSorted());
  });

  describe('use of a sub-op with an undeclared error or dep', () => {
    const header = [
      "import { NamedError, op } from '../../src/index.ts';",
      "import type { Op } from '../../src/index.ts';",
      "class NotFound extends NamedError('NotFound')<{ id: string }> {}",
      "class DbError extends NamedError('DbError')<{ cause: unknown }> {}",
      'type Db = { query(): Promise<string> };',
      'declare const loadUser: (id: string) => Op<string, NotFound | DbError, { db: Db }>;',
    ].join('\n');

    function diagnosticFor(
      name: string,
      body: string,
    ): { diagnostic: Diagnostic | undefined; line: number } {
      const source = `${header}\n${body}\n`;
      const line = source.split('\n').findIndex((text) => text.includes('use(loadUser')) + 1;
      const compiled = compileSource(name, source);
      return {
        diagnostic: compiled.diagnostics.find((d) => d.file.endsWith(name)),
        line,
      };
    }

    it(
      '[new] an undeclared error is a type error on the use call that names it',
      () => {
        const { diagnostic, line } = diagnosticFor(
          'undeclared-error.ts',
          "export const parent = op<{ errors: NotFound; deps: { db: Db } }>('parent')(async ({ use }) => use(loadUser('1')));",
        );
        expect(diagnostic).toBeDefined();
        expect(diagnostic?.line).toBe(line);
        expect(diagnostic?.code).toBe('TS2345');
        expect(diagnostic?.message).toContain("parameter of type 'Op<");
        expect([diagnostic?.message, ...(diagnostic?.continuation ?? [])].join('\n')).toContain(
          'DbError',
        );
      },
      COMPILE_TIMEOUT_MS,
    );

    it(
      '[new] an undeclared dep is a type error on the use call that names it',
      () => {
        const { diagnostic, line } = diagnosticFor(
          'undeclared-dep.ts',
          "export const parent = op<{ errors: NotFound | DbError }>('parent')(async ({ use }) => use(loadUser('1')));",
        );
        expect(diagnostic).toBeDefined();
        expect(diagnostic?.line).toBe(line);
        expect(diagnostic?.code).toBe('TS2345');
        expect(diagnostic?.message).toContain("parameter of type 'Op<");
        expect([diagnostic?.message, ...(diagnostic?.continuation ?? [])].join('\n')).toContain(
          'db',
        );
      },
      COMPILE_TIMEOUT_MS,
    );
  });

  it(
    '[new] a weakened signature is caught',
    () => {
      const source = readFileSync(scenarioPath('run'), 'utf8');
      expect(source).toContain(LOOSENED_LINE);
      const line = source.split('\n').indexOf(LOOSENED_LINE.trimEnd()) + 1;
      expect(
        compileFixture().diagnostics.filter(
          (d) =>
            resolve(d.file) === scenarioPath('run') && (d.line === line || d.line === line - 1),
        ),
      ).toStrictEqual([]);
      const loosened = source.replace(LOOSENED_LINE, LOOSENED_REPLACEMENT);
      const compiled = compileSource(RUN_FIXTURE_NAME, loosened, {
        'fixtures.ts': readFileSync(scenarioPath('fixtures'), 'utf8'),
      });
      expect(compiled.status).not.toBe(0);
      const onDirective = compiled.diagnostics.filter((d) => d.line === line - 1);
      expect(onDirective.map((d) => d.code)).toContain('TS2578');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] a scratch compile writes its folder under the package node_modules and removes it',
    () => {
      const compiled = compileSource('scratch-root.ts', "export const count: number = 'one';\n");
      expect(compiled.diagnostics.map((d) => d.code)).toStrictEqual(['TS2322']);
      const file = resolve(compiled.diagnostics[0]?.file ?? '');
      expect(basename(file)).toBe('scratch-root.ts');
      expect(basename(dirname(file))).toMatch(/^\.work-/);
      expect(dirname(dirname(file))).toBe(join(TEST_DIR, '..', 'node_modules'));
      expect(existsSync(dirname(file))).toBe(false);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] a scratch probe that imports a notImplemented() stub compiles clean',
    () => {
      const compiled = compileSource(
        'probe.ts',
        "import { greet } from './stubbed.ts'; export const greeting: string = greet('x');\n",
        {
          'stubbed.ts':
            'export function greet(name: string): string { throw notImplemented(name); }\n',
        },
      );
      expect(compiled.diagnostics).toStrictEqual([]);
      expect(compiled.status).toBe(0);
    },
    COMPILE_TIMEOUT_MS,
  );
});
