/*
Feature: compose stage (one composition root per application entry point)
  As a developer whose services were migrated file by file
  I want the factory maps of all files merged into one wired app in the entry file
  So that only the entry changes how the app is wired and a Lambda keeps its `handler` export

  Background:
    Given a project in a temp directory whose files already went through the per-file migration
    And each service file exports a factory map and the entry file builds a handle with wire

  Scenario: entry points are read from package.json and the bundler config
    Given main, bin, exports and bundler entries of a project
    When findEntries runs
    Then it lists each source file once with the places that name it, sorted by path
    And compiled output paths such as dist/index.js are skipped

  Scenario: the factory graph is ordered by what each factory reads
    Given a factory that reads the key of another file's factory
    When buildGraph follows the imports from the entry
    Then the read key comes first and the graph has no cycle

  Scenario: a router-like project gets merged factories and a Lambda handler through the recipe
    Given an entry that exports `handler`, builds `wire` over spread factory maps and runs a handler op by hand
    When compose runs
    Then only the entry file changes
    And it holds one `factories` object that satisfies Factories and is passed to wire
    And `handler` is exported once, now from lambdaHandler (airlocks/lambda) with app, handle and a named abandonAfter constant
    And the result reports the entry as lambda with the number of merged factories

  Scenario: two entry points get one composition each
    Given two bin entries that each build their own wired app
    When compose runs
    Then each entry file gets its own factories object and wire call
    And shared service files are untouched

  Scenario: a dependency cycle between factories is a fallback
    Given two factories that read each other
    When compose runs
    Then no file changes and the result carries a cycle fallback that names both keys

  Scenario: a library package gets no composition root
    Given a package whose entry exports factory maps but never builds a wired app
    When compose runs
    Then no file changes and the entry is reported as library

  Scenario: a second run changes nothing
    Given a project that compose already rewrote
    When compose runs again
    Then no file changes

  Scenario: [DV-34] the composed root keeps a failed build for good
    Given an entry that builds its wired app with wire over spread factory maps
    When compose runs
    Then the wire call that now takes the merged factories also carries the option retryFailedBuild set to false
    And a Lambda root built from the recipe carries the same option on its app
    And a second run still changes nothing and does not repeat the option

  Scenario: [SP-14] an options argument the author already wrote is left alone
    Given an entry whose wire call already passes its own options as a second argument
    When compose runs
    Then the merged factories replace only the first argument
    And the author's options text is kept as written and no second options argument is added

Unit tests are generated from this BDD description.
*/
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { createProgram, ModuleKind, ModuleResolutionKind } from 'typescript';
import { buildGraph, compose, findEntries } from '../src/compose.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

const CONFIG = [
  'export interface RouterConfig { readonly stage: string }',
  "export const configFactories = { routerConfig: (): RouterConfig => ({ stage: 'prod' }) };",
  '',
].join('\n');

const AWS = [
  "import type { RouterConfig } from './config.ts';",
  'export const awsFactories = {',
  "  queue: (deps: { routerConfig: RouterConfig }) => ({ url: 'q-' + deps.routerConfig.stage }),",
  '};',
  '',
].join('\n');

const HANDLER = [
  "import { op } from '@better-effect/core';",
  'export interface AlbEvent { readonly body: string }',
  'export const routeWebhook = (event: AlbEvent) =>',
  '  op<{ deps: { queue: { url: string } } }>()(async ({ deps }) => deps.queue.url + event.body);',
  '',
].join('\n');

const ROUTER_INDEX = [
  "import { op, provide, run, unwrap } from '@better-effect/core';",
  "import { wire } from '@better-effect/wire';",
  "import { awsFactories } from './aws.ts';",
  "import { configFactories } from './config.ts';",
  "import { routeWebhook } from './handler.ts';",
  "import type { AlbEvent } from './handler.ts';",
  'const layer = { ...configFactories, ...awsFactories };',
  'const rt = wire(layer);',
  'export const handler = async (event: AlbEvent): Promise<string> => {',
  '  return unwrap(await run(op()(async ({ use }) => use(provide(routeWebhook(event), await use(rt.deps)))), {}));',
  '};',
  '',
].join('\n');

const ROUTER_FILES = {
  'package.json': JSON.stringify({ name: 'router', type: 'module', main: 'src/index.ts' }),
  'src/config.ts': CONFIG,
  'src/aws.ts': AWS,
  'src/handler.ts': HANDLER,
  'src/index.ts': ROUTER_INDEX,
};

function mainEntry(spreads: string): string {
  return [
    "import { wire } from '@better-effect/wire';",
    "import { awsFactories } from './aws.ts';",
    "import { configFactories } from './config.ts';",
    `const layer = { ${spreads} };`,
    'const rt = wire(layer);',
    'console.log(rt);',
    '',
  ].join('\n');
}

const TWO_ENTRY_FILES = {
  'package.json': JSON.stringify({
    name: 'tools',
    type: 'module',
    bin: { a: 'src/a.ts', b: 'src/b.ts' },
  }),
  'src/config.ts': CONFIG,
  'src/aws.ts': AWS,
  'src/a.ts': mainEntry('...configFactories'),
  'src/b.ts': mainEntry('...configFactories, ...awsFactories'),
};

const CYCLE_FILES = {
  'package.json': JSON.stringify({ name: 'cyc', type: 'module', main: 'src/index.ts' }),
  'src/x.ts': 'export const xFactories = { a: (deps: { b: number }) => deps.b + 1 };\n',
  'src/y.ts': 'export const yFactories = { b: (deps: { a: number }) => deps.a + 1 };\n',
  'src/index.ts': [
    "import { wire } from '@better-effect/wire';",
    "import { xFactories } from './x.ts';",
    "import { yFactories } from './y.ts';",
    'const layer = { ...xFactories, ...yFactories };',
    'export const rt = wire(layer);',
    '',
  ].join('\n'),
};

const LIBRARY_FILES = {
  'package.json': JSON.stringify({ name: 'lib', type: 'module', main: 'src/lib.ts' }),
  'src/config.ts': CONFIG,
  'src/lib.ts': "export { configFactories } from './config.ts';\nexport const answer = 42;\n",
};

async function snapshot(dir: string, paths: readonly string[]): Promise<Record<string, string>> {
  const entries = await Promise.all(
    paths.map(async (p) => [p, await readFileText(dir, p)] as const),
  );
  return Object.fromEntries(entries);
}

afterAll(cleanupProjects);

describe('compose', () => {
  it('[compose] findEntries lists each source entry once with its origins and skips compiled paths', async () => {
    const dir = await makeProject({});
    const project = await projectInfo(dir, {
      packageJson: {
        main: 'src/index.ts',
        bin: { be: './src/cli.ts' },
        exports: { '.': { import: './dist/index.js', '@better-effect/source': './src/index.ts' } },
      },
      bundlerEntries: ['src/lambda.ts', 'src/index.ts'],
    });
    expect(findEntries(project)).toEqual([
      { file: 'src/cli.ts', origins: ['bin'] },
      { file: 'src/index.ts', origins: ['main', 'exports', 'bundler'] },
      { file: 'src/lambda.ts', origins: ['bundler'] },
    ]);
  });

  it('[compose] buildGraph orders factories by what they read', async () => {
    const dir = await makeProject(ROUTER_FILES);
    const program = createProgram({
      rootNames: [join(dir, 'src/index.ts')],
      options: {
        noEmit: true,
        allowImportingTsExtensions: true,
        module: ModuleKind.ESNext,
        moduleResolution: ModuleResolutionKind.Bundler,
      },
    });
    const graph = buildGraph(program, join(dir, 'src/index.ts'));
    expect(graph.entry).toBe(join(dir, 'src/index.ts'));
    expect(graph.cycle).toEqual([]);
    expect(graph.factories).toEqual([
      { key: 'routerConfig', file: join(dir, 'src/config.ts'), reads: [] },
      { key: 'queue', file: join(dir, 'src/aws.ts'), reads: ['routerConfig'] },
    ]);
  });

  it('[compose] router-like project: merged factories and a Lambda handler through the recipe', async () => {
    const dir = await makeProject(ROUTER_FILES);
    const project = await projectInfo(dir, { bundlerEntries: ['src/index.ts'] });
    const result = await compose(project, realPorts);
    expect(result.changedFiles).toEqual(['src/index.ts']);
    expect(result.entries).toEqual([{ entry: 'src/index.ts', kind: 'lambda', factories: 2 }]);
    expect(result.fallbacks).toEqual([]);
    const index = await readFileText(dir, 'src/index.ts');
    expect(index).toMatch(
      /const factories = \{[^}]*configFactories[^}]*awsFactories[^}]*\} satisfies Factories</,
    );
    expect(index).toMatch(/export const handler = lambdaHandler\(\{/);
    expect(index.match(/export const handler\b/g)).toHaveLength(1);
    expect(index).toMatch(/app: wire\(factories, \{ retryFailedBuild: false \}\)/);
    expect(index).toMatch(/handle: routeWebhook\b/);
    expect(index).toMatch(/abandonAfter: [A-Z][A-Z0-9_]*\b/);
    expect(index).toMatch(/const [A-Z][A-Z0-9_]* = \d[\d_]*;/);
    expect(index).toMatch(/import \{ lambdaHandler \} from '\.\.\/airlocks\/lambda\.ts';/);
    expect(index).not.toContain('const rt = wire(layer)');
    expect(await readFileText(dir, 'src/config.ts')).toBe(CONFIG);
    expect(await readFileText(dir, 'src/aws.ts')).toBe(AWS);
    expect(await readFileText(dir, 'src/handler.ts')).toBe(HANDLER);
  });

  it('[compose] two entry points get one composition each', async () => {
    const dir = await makeProject(TWO_ENTRY_FILES);
    const project = await projectInfo(dir);
    const result = await compose(project, realPorts);
    expect(result.changedFiles.slice().sort()).toEqual(['src/a.ts', 'src/b.ts']);
    expect(result.entries).toEqual([
      { entry: 'src/a.ts', kind: 'main', factories: 1 },
      { entry: 'src/b.ts', kind: 'main', factories: 2 },
    ]);
    for (const file of ['src/a.ts', 'src/b.ts']) {
      const text = await readFileText(dir, file);
      expect(text.match(/satisfies Factories</g)).toHaveLength(1);
      expect(text).toContain('wire(factories, { retryFailedBuild: false })');
    }
    expect(await readFileText(dir, 'src/config.ts')).toBe(CONFIG);
    expect(await readFileText(dir, 'src/aws.ts')).toBe(AWS);
  });

  it('[DV-34] the composed root carries retryFailedBuild: false once and stays stable', async () => {
    const dir = await makeProject(TWO_ENTRY_FILES);
    const project = await projectInfo(dir);
    await compose(project, realPorts);
    const once = await snapshot(dir, ['src/a.ts', 'src/b.ts']);
    for (const text of Object.values(once)) {
      expect(text.match(/retryFailedBuild/g)).toHaveLength(1);
    }
    await compose(project, realPorts);
    expect(await snapshot(dir, ['src/a.ts', 'src/b.ts'])).toEqual(once);
  });

  it('[SP-14] an options argument the author already wrote is kept as written', async () => {
    const dir = await makeProject({
      ...TWO_ENTRY_FILES,
      'src/a.ts': mainEntry('...configFactories').replace(
        'wire(layer)',
        'wire(layer, { retryFailedBuild: true })',
      ),
    });
    const result = await compose(await projectInfo(dir), realPorts);
    expect(result.changedFiles).toContain('src/a.ts');
    const text = await readFileText(dir, 'src/a.ts');
    expect(text).toContain('wire(factories, { retryFailedBuild: true })');
    expect(text.match(/retryFailedBuild/g)).toHaveLength(1);
  });

  it('[compose] a dependency cycle between factories is a fallback and changes no file', async () => {
    const dir = await makeProject(CYCLE_FILES);
    const before = await snapshot(dir, ['src/x.ts', 'src/y.ts', 'src/index.ts']);
    const result = await compose(await projectInfo(dir), realPorts);
    expect(result.changedFiles).toEqual([]);
    expect(result.fallbacks).toEqual([
      expect.objectContaining({ entry: 'src/index.ts', reason: 'cycle' }),
    ]);
    expect(result.fallbacks[0]?.detail).toMatch(/\ba\b.*\bb\b|\bb\b.*\ba\b/);
    expect(await snapshot(dir, ['src/x.ts', 'src/y.ts', 'src/index.ts'])).toEqual(before);
  });

  it('[compose] a library package gets no composition root', async () => {
    const dir = await makeProject(LIBRARY_FILES);
    const before = await snapshot(dir, ['src/config.ts', 'src/lib.ts']);
    const result = await compose(await projectInfo(dir), realPorts);
    expect(result.changedFiles).toEqual([]);
    expect(result.entries).toEqual([{ entry: 'src/lib.ts', kind: 'library', factories: 0 }]);
    expect(await snapshot(dir, ['src/config.ts', 'src/lib.ts'])).toEqual(before);
  });

  it('[compose] a second run changes nothing (idempotent)', async () => {
    const dir = await makeProject(ROUTER_FILES);
    const project = await projectInfo(dir, { bundlerEntries: ['src/index.ts'] });
    await compose(project, realPorts);
    const once = await snapshot(dir, [
      'src/index.ts',
      'src/config.ts',
      'src/aws.ts',
      'src/handler.ts',
    ]);
    const second = await compose(project, realPorts);
    expect(second.changedFiles).toEqual([]);
    expect(await snapshot(dir, Object.keys(once))).toEqual(once);
  });
});
