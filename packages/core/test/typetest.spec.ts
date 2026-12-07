import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { unreachable } from '../../kernel/src/unreachable.ts';

const TEST_DIR = fileURLToPath(new URL('.', import.meta.url));
const SCRATCH_ROOT = join(TEST_DIR, '..', 'node_modules');
const TSC_PATH = join(TEST_DIR, '..', '..', '..', 'node_modules', 'typescript', 'lib', 'tsc.js');
const FIXTURE_NAME = 'typetest.ts';
const FIXTURE_PATH = join(TEST_DIR, FIXTURE_NAME);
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

const fixtureText = readFileSync(FIXTURE_PATH, 'utf8');
const fixtureLines = fixtureText.split('\n');

interface Region {
  readonly start: number;
  readonly end: number;
}

function regionOf(key: string): Region | undefined {
  const marker = `// @scenario ${key}`;
  const start = fixtureLines.findIndex((line) => line.trim() === marker) + 1;
  if (start === 0) return undefined;
  const next = fixtureLines.findIndex(
    (line, index) => index >= start && line.startsWith('// @scenario '),
  );
  return { start, end: next === -1 ? fixtureLines.length : next };
}

function inspectRegion(key: string): {
  diagnostics: Diagnostic[];
  expectedErrors: number;
} {
  const region = regionOf(key);
  if (region === undefined) return { diagnostics: [], expectedErrors: -1 };
  const diagnostics = compileFixture().diagnostics.filter(
    (d) => d.file.endsWith(FIXTURE_NAME) && d.line >= region.start && d.line <= region.end,
  );
  const expectedErrors = fixtureLines
    .slice(region.start - 1, region.end)
    .filter((line) => /^\s*\/\/ @ts-expect-error/.test(line)).length;
  return { diagnostics, expectedErrors };
}

function expectRegionClean(key: string, expectedErrors: number): void {
  const found = inspectRegion(key);
  expect(found.expectedErrors).toBe(expectedErrors);
  expect(found.diagnostics).toEqual([]);
}

describe('core/typetest', () => {
  it(
    '[new] the fixture file compiles clean under the strict flags',
    () => {
      const compiled = compileFixture();
      expect(compiled.diagnostics).toEqual([]);
      expect(compiled.status).toBe(0);
      expect(fixtureText).not.toMatch(/:\s*any\b|<any[,>]|\bas any\b|\bany\[\]|\|\s*any\b/);
      expect(fixtureText).not.toMatch(/[\w)\]]!(?!=)/);
      expect(fixtureText).not.toMatch(/import\s+\*|export\s+\*/);
      const options = compilerOptionsOf(CONFIG_PATH);
      expect(options['target']).toBe('es2024');
      expect(options['lib']).toEqual(['es2024', 'esnext.disposable', 'dom']);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] NamedError classes have literal tags, typed fields and read-only fields',
    () => {
      expectRegionClean('tagged', 4);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] op shape, inference of value, errors and deps, and the plain function shape',
    () => {
      expectRegionClean('op-shape', 1);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] declared errors are checked for fail and use',
    () => {
      expectRegionClean('fail-use', 4);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] declared deps are checked for use and in the body',
    () => {
      expectRegionClean('deps', 4);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] run returns a promise of the outcome and checks its arguments',
    () => {
      expectRegionClean('run', 4);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] the removed runners are not part of the entry',
    () => {
      expectRegionClean('removed-runners', 4);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] a switch over the four outcome kinds is exhaustive and three cases are not',
    () => {
      expectRegionClean('switch-exhaustive', 2);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] Clock.sleep takes the signal inside an options object',
    () => {
      expectRegionClean('clock-sleep', 1);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] Result is a plain data union that narrows',
    () => {
      expectRegionClean('result', 1);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] recover, orElse, map, mapError and tap compute exact types',
    () => {
      expectRegionClean('recover', 3);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] provide narrows the deps and rejects wrong types',
    () => {
      expectRegionClean('provide', 3);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] settle, asResult and shield types and misuse',
    () => {
      expectRegionClean('settle', 3);
    },
    COMPILE_TIMEOUT_MS,
  );

  it('[new] scope and spawn type checks are not part of wave A', () => {
    expect(fixtureText).not.toMatch(/\bscope\b/);
    expect(fixtureText).not.toMatch(/\bspawn\b/);
    expect(fixtureText).not.toMatch(/\bTask\b/);
    expect(regionOf('tagged')).toBeDefined();
  });

  it(
    '[new] all, allSettled, race and any keep shape, failures and deps',
    () => {
      expectRegionClean('collections', 3);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] timeout adds TimeoutLimitError unless a fallback is given',
    () => {
      expectRegionClean('timeout', 3);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] resource and airlock types and misuse',
    () => {
      expectRegionClean('resource-airlock', 3);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[AS-04] the airlock callback takes the object form and a positional signal does not compile',
    () => {
      expectRegionClean('airlock-context', 1);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] an explicit exported union is checked against classify by assignment',
    () => {
      expectRegionClean('airlock-union', 1);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] combinators nested inside use keep inference',
    () => {
      expectRegionClean('nesting', 1);
    },
    COMPILE_TIMEOUT_MS,
  );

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
      '[new] an undeclared error is a one-line type error that names it',
      () => {
        const { diagnostic, line } = diagnosticFor(
          'undeclared-error.ts',
          "export const parent = op<{ errors: NotFound; deps: { db: Db } }>('parent')(async ({ use }) => use(loadUser('1')));",
        );
        expect(diagnostic).toBeDefined();
        expect(diagnostic?.line).toBe(line);
        expect(diagnostic?.continuation).toEqual([]);
        expect(diagnostic?.message).toContain('DbError');
      },
      COMPILE_TIMEOUT_MS,
    );

    it(
      '[new] an undeclared dep is a one-line type error that names it',
      () => {
        const { diagnostic, line } = diagnosticFor(
          'undeclared-dep.ts',
          "export const parent = op<{ errors: NotFound | DbError }>('parent')(async ({ use }) => use(loadUser('1')));",
        );
        expect(diagnostic).toBeDefined();
        expect(diagnostic?.line).toBe(line);
        expect(diagnostic?.continuation).toEqual([]);
        expect(diagnostic?.message).toContain('db');
      },
      COMPILE_TIMEOUT_MS,
    );
  });

  it(
    '[new] recover removes exactly the handled tags and refuses unknown ones',
    () => {
      expectRegionClean('recover-exact', 1);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] timeout adds TimeoutLimitError to the failures and the fallback form removes the need for it',
    () => {
      expectRegionClean('timeout-failures', 1);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] a weakened signature is caught',
    () => {
      expect(fixtureText).toContain(LOOSENED_LINE);
      const line = fixtureLines.indexOf(LOOSENED_LINE.trimEnd()) + 1;
      expect(
        compileFixture().diagnostics.filter((d) => d.line === line || d.line === line - 1),
      ).toEqual([]);
      const loosened = fixtureText
        .replace(LOOSENED_LINE, LOOSENED_REPLACEMENT)
        .replace("'../src/index.ts'", "'../../src/index.ts'")
        .replace("'../src/index.ts'", "'../../src/index.ts'");
      const compiled = compileSource(FIXTURE_NAME, loosened);
      expect(compiled.status).not.toBe(0);
      const onDirective = compiled.diagnostics.filter((d) => d.line === line - 1);
      expect(onDirective.map((d) => d.code)).toContain('TS2578');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] types infer without any in the library constraints',
    () => {
      expectRegionClean('any-op', 0);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] two structurally identical op types from different declarations interoperate',
    () => {
      expectRegionClean('interop', 0);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[new] a scratch compile writes its folder under the package node_modules and removes it',
    () => {
      const compiled = compileSource('scratch-root.ts', "export const count: number = 'one';\n");
      expect(compiled.diagnostics.map((d) => d.code)).toEqual(['TS2322']);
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
      expect(compiled.diagnostics).toEqual([]);
      expect(compiled.status).toBe(0);
    },
    COMPILE_TIMEOUT_MS,
  );
});
