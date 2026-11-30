/*
Feature: the upgraded output passes the consumer's import lint (T-1390, router upgrade run 6)
  As the migration CLI
  I want the codemod output to pass oxlint `no-unused-vars`, `typescript/consistent-type-imports` (inline style) and
  `typescript/no-import-type-side-effects`, as the router's `pnpm lint` runs them
  So that the consumer's existing lint gate stays green

  Background:
    Given a real project with the real lint plugin and every migrate rule
    And an `.oxlintrc.json` with the router's three import rules (other categories off, so findings of other tasks do not count)

  @T-1390 @e2e:router
  Scenario: a router-shaped project upgrades with clean imports
    Given config.ts (RouterConfig service, readConfig, RouterSettings), metrics.ts (RouterLog with a static console layer),
      store.ts (Store service, Page), live.ts (`import { Store, type Page }` and `Layer.succeed(Store, ...)`),
      index.ts (`Layer.mergeAll(Layer.succeed(RouterConfig, settings), StoreLive, RouterLog.console)`) and temp.ts
      (`acquireUseRelease` whose use is a pipeline and whose release swallows with `Effect.ignore`)
    When the codemod runs over all files
    Then index.ts imports `{ readConfig, type RouterSettings }` and `{ routerLogConsole }`
    And live.ts imports `import type { Store, Page } from './store.ts'`
    And temp.ts imports no `orElse`
    And oxlint with the router's import rules reports nothing on the output

  @T-1390
  Scenario: a second run changes nothing
    Given the output of the first run
    When the codemod runs again
    Then every file is unchanged

Unit tests are generated from this BDD description.
*/
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  PACKAGES_DIR,
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const OXLINT = join(PACKAGES_DIR, '..', 'node_modules', '.bin', 'oxlint');

/** The router's import rules (its `.oxlintrc.json`), with the categories off so only import findings count. */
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

interface OxlintDiagnostic {
  readonly message: string;
  readonly code: string;
  readonly filename: string;
}

/** Import findings of oxlint over `src`: unused imports and the two type-import rules. */
function importFindings(dir: string): readonly string[] {
  const run = spawnSync(OXLINT, ['-c', '.oxlintrc.json', '-f', 'json', 'src'], {
    cwd: dir,
    encoding: 'utf8',
  });
  const parsed = JSON.parse(run.stdout) as { readonly diagnostics: readonly OxlintDiagnostic[] };
  return parsed.diagnostics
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
  const result = await runCodemod({ cwd: dir, files, plugin }, realPorts);
  expect(result.errors).toEqual([]);
  return { dir, files };
}

describe('codemod import hygiene', () => {
  it('[T-1390] a router-shaped project upgrades with clean imports', async () => {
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
    expect(importFindings(dir)).toEqual([]);
  });

  it('[T-1390] a second run changes nothing', async () => {
    const { dir, files } = await upgradedProject();
    const first = await Promise.all(files.map((file) => readFileText(dir, file)));
    const plugin = await loadRealPlugin();
    const again = await runCodemod({ cwd: dir, files, plugin }, realPorts);
    expect(again.errors).toEqual([]);
    expect(await Promise.all(files.map((file) => readFileText(dir, file)))).toEqual(first);
  });
});
