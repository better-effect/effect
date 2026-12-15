import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { unreachable } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  PACKAGES_DIR,
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

const OXLINT = join(PACKAGES_DIR, '..', 'node_modules', '.bin', 'oxlint');

const OXLINT_CONFIG = JSON.stringify({
  plugins: ['typescript'],
  categories: { correctness: 'off' },
  rules: {
    'no-unused-vars': 'error',
    'typescript/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
    'typescript/no-import-type-side-effects': 'error',
  },
});

const FILES: Readonly<Record<string, string>> = {
  'src/config.ts': [
    "import { Context } from 'effect';",
    '',
    'export interface RouterSettings {',
    '  readonly port: number;',
    '}',
    '',
    "export class RouterConfig extends Context.Service<RouterConfig, RouterSettings>()('sample/RouterConfig') {}",
    '',
    'export const readConfig = (port: number): RouterSettings => ({ port });',
    '',
  ].join('\n'),
  'src/metrics.ts': [
    "import { Context, Effect, Layer } from 'effect';",
    '',
    'export class RouterLog extends Context.Service<',
    '  RouterLog,',
    '  { readonly emit: (line: string) => Effect.Effect<void> }',
    ">()('sample/RouterLog') {",
    '  static readonly console = Layer.succeed(this, {',
    '    emit: (line) => Effect.sync(() => console.log(line)),',
    '  });',
    '}',
    '',
  ].join('\n'),
  'src/store.ts': [
    "import { Context, Effect } from 'effect';",
    '',
    'export interface Page {',
    '  readonly items: readonly string[];',
    '}',
    '',
    'export class Store extends Context.Service<',
    '  Store,',
    '  { readonly load: (id: string) => Effect.Effect<Page> }',
    ">()('sample/Store') {}",
    '',
  ].join('\n'),
  'src/live.ts': [
    "import { Effect, Layer } from 'effect';",
    "import { Store, type Page } from './store.ts';",
    '',
    'const empty: Page = { items: [] };',
    '',
    'export const StoreLive = Layer.succeed(Store, { load: () => Effect.succeed(empty) });',
    '',
  ].join('\n'),
  'src/index.ts': [
    "import { Layer } from 'effect';",
    "import { readConfig, RouterConfig, type RouterSettings } from './config.ts';",
    "import { StoreLive } from './live.ts';",
    "import { RouterLog } from './metrics.ts';",
    '',
    'const settings: RouterSettings = readConfig(8080);',
    '',
    'export const appLayer = Layer.mergeAll(',
    '  Layer.succeed(RouterConfig, settings),',
    '  StoreLive,',
    '  RouterLog.console,',
    ');',
    '',
  ].join('\n'),
  'src/temp.ts': [
    "import { Effect } from 'effect';",
    '',
    'class TempFailed extends Error {}',
    '',
    'const local = <A>(operation: string, run: () => A) =>',
    '  Effect.try({',
    '    try: run,',
    '    catch: (cause) => new TempFailed(`${operation}: ${String(cause)}`),',
    '  });',
    '',
    'export const withTemp = (value: string) =>',
    '  Effect.acquireUseRelease(',
    "    local('create', () => '/tmp/x'),",
    '    (directory) =>',
    "      local('write', () => `${directory}/${value}`).pipe(",
    "        Effect.andThen(local('put', () => directory)),",
    '        Effect.asVoid,',
    '      ),',
    "    (directory) => local('remove', () => directory).pipe(Effect.ignore),",
    '  );',
    '',
  ].join('\n'),
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

const fieldOf = (value: unknown, key: string): unknown =>
  isRecord(value) ? value[key] : undefined;

const isDiagnostic = (value: unknown): value is OxlintDiagnostic =>
  isRecord(value) &&
  typeof value['message'] === 'string' &&
  typeof value['code'] === 'string' &&
  typeof value['filename'] === 'string';

interface OxlintDiagnostic {
  readonly message: string;
  readonly code: string;
  readonly filename: string;
}

function importFindings(dir: string): readonly string[] {
  const run = spawnSync(OXLINT, ['-c', '.oxlintrc.json', '-f', 'json', 'src'], {
    cwd: dir,
    encoding: 'utf8',
  });
  const printed: unknown = JSON.parse(run.stdout);
  const diagnostics = fieldOf(printed, 'diagnostics');
  if (!Array.isArray(diagnostics) || !diagnostics.every(isDiagnostic)) {
    return unreachable('oxlint printed no list of diagnostics');
  }
  return diagnostics
    .filter(
      (diagnostic) =>
        diagnostic.message.includes('is imported but never used') ||
        diagnostic.code.includes('type-import'),
    )
    .map((diagnostic) => `${diagnostic.filename}: ${diagnostic.message}`);
}

async function upgradedProject(): Promise<{ readonly dir: string; readonly files: string[] }> {
  const dir = await makeProject({ ...FILES, '.oxlintrc.json': OXLINT_CONFIG });
  const files = Object.keys(FILES);
  const plugin = await loadRealPlugin();
  const result = await promiseOfOp(runCodemod({ cwd: dir, files, plugin }, realPorts));
  expect(result.errors).toStrictEqual([]);
  return { dir, files };
}

describe('codemod import hygiene', () => {
  it(
    '[T-1390] a router-shaped project upgrades with clean imports',
    async () => {
      const { dir } = await upgradedProject();
      const index = await readFileText(dir, 'src/index.ts');
      expect(index).toContain("import { readConfig, type RouterSettings } from './config.ts';");
      expect(index).toContain("import { routerLogConsole } from './metrics.ts';");
      expect(await readFileText(dir, 'src/live.ts')).toContain(
        "import type { Store, Page } from './store.ts';",
      );
      const temp = await readFileText(dir, 'src/temp.ts');
      expect(temp).toContain('settle(shield(');
      expect(temp).not.toContain('orElse');
      expect(importFindings(dir)).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1390] a second run changes nothing',
    async () => {
      const { dir, files } = await upgradedProject();
      const first = await Promise.all(files.map(async (file) => readFileText(dir, file)));
      const plugin = await loadRealPlugin();
      const again = await promiseOfOp(runCodemod({ cwd: dir, files, plugin }, realPorts));
      expect(again.errors).toStrictEqual([]);
      expect(await Promise.all(files.map(async (file) => readFileText(dir, file)))).toStrictEqual(
        first,
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
