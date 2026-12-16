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
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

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
  '  return unwrap(await run(op()(async ({ use }) => use(provide(routeWebhook(event), await use(rt)))), {}));',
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
      packageJSON: {
        main: 'src/index.ts',
        bin: { be: './src/cli.ts' },
        exports: { '.': { import: './dist/index.js', '@better-effect/source': './src/index.ts' } },
      },
      bundlerEntries: ['src/lambda.ts', 'src/index.ts'],
    });
    expect(findEntries(project)).toStrictEqual([
      { file: 'src/cli.ts', origins: ['bin'] },
      { file: 'src/index.ts', origins: ['main', 'exports', 'bundler'] },
      { file: 'src/lambda.ts', origins: ['bundler'] },
    ]);
  });

  it(
    '[compose] buildGraph orders factories by what they read',
    async () => {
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
      expect(graph.cycle).toStrictEqual([]);
      expect(graph.factories).toStrictEqual([
        { key: 'routerConfig', file: join(dir, 'src/config.ts'), reads: [] },
        { key: 'queue', file: join(dir, 'src/aws.ts'), reads: ['routerConfig'] },
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[compose] router-like project: merged factories and a Lambda handler through the recipe',
    async () => {
      const dir = await makeProject(ROUTER_FILES);
      const project = await projectInfo(dir, { bundlerEntries: ['src/index.ts'] });
      const result = await promiseOfOp(compose(project, realPorts));
      expect(result.changedFiles).toStrictEqual(['src/index.ts']);
      expect(result.entries).toStrictEqual([
        { entry: 'src/index.ts', kind: 'lambda', factories: 2 },
      ]);
      expect(result.fallbacks).toStrictEqual([]);
      const index = await readFileText(dir, 'src/index.ts');
      expect(index).toMatch(
        /const factories = \{[^}]*configFactories[^}]*awsFactories[^}]*\} satisfies Factories</,
      );
      expect(index).toMatch(/export const handler = lambdaHandler\(\{/);
      expect(index.match(/export const handler\b/g)).toHaveLength(1);
      expect(index).toMatch(/app: wire\(factories, \{ onBuildFailure: 'keep' \}\)/);
      expect(index).toMatch(/handle: routeWebhook\b/);
      expect(index).toMatch(/abandonAfter: [A-Z][A-Z0-9_]*\b/);
      expect(index).toMatch(/const [A-Z][A-Z0-9_]* = \d[\d_]*;/);
      expect(index).toMatch(/import \{ lambdaHandler \} from '\.\.\/airlocks\/lambda\.ts';/);
      expect(index).not.toContain('const rt = wire(layer)');
      expect(await readFileText(dir, 'src/config.ts')).toBe(CONFIG);
      expect(await readFileText(dir, 'src/aws.ts')).toBe(AWS);
      expect(await readFileText(dir, 'src/handler.ts')).toBe(HANDLER);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[compose] two entry points get one composition each',
    async () => {
      const dir = await makeProject(TWO_ENTRY_FILES);
      const project = await projectInfo(dir);
      const result = await promiseOfOp(compose(project, realPorts));
      expect(result.changedFiles.slice().toSorted()).toStrictEqual(['src/a.ts', 'src/b.ts']);
      expect(result.entries).toStrictEqual([
        { entry: 'src/a.ts', kind: 'main', factories: 1 },
        { entry: 'src/b.ts', kind: 'main', factories: 2 },
      ]);
      for (const file of ['src/a.ts', 'src/b.ts']) {
        const text = await readFileText(dir, file);
        expect(text.match(/satisfies Factories</g)).toHaveLength(1);
        expect(text).toContain("wire(factories, { onBuildFailure: 'keep' })");
      }
      expect(await readFileText(dir, 'src/config.ts')).toBe(CONFIG);
      expect(await readFileText(dir, 'src/aws.ts')).toBe(AWS);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    "[DV-34] the composed root carries onBuildFailure: 'keep' once and stays stable",
    async () => {
      const dir = await makeProject(TWO_ENTRY_FILES);
      const project = await projectInfo(dir);
      await promiseOfOp(compose(project, realPorts));
      const once = await snapshot(dir, ['src/a.ts', 'src/b.ts']);
      for (const text of Object.values(once)) {
        expect(text.match(/onBuildFailure/g)).toHaveLength(1);
      }
      await promiseOfOp(compose(project, realPorts));
      expect(await snapshot(dir, ['src/a.ts', 'src/b.ts'])).toStrictEqual(once);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[SP-14] [regression] an options argument the author already wrote is kept as written',
    async () => {
      const dir = await makeProject({
        ...TWO_ENTRY_FILES,
        'src/a.ts': mainEntry('...configFactories').replace(
          'wire(layer)',
          "wire(layer, { onBuildFailure: 'retry' })",
        ),
      });
      const result = await promiseOfOp(compose(await projectInfo(dir), realPorts));
      expect(result.changedFiles).toContain('src/a.ts');
      const text = await readFileText(dir, 'src/a.ts');
      expect(text).toContain("wire(factories, { onBuildFailure: 'retry' })");
      expect(text.match(/onBuildFailure/g)).toHaveLength(1);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[compose] a dependency cycle between factories is a fallback and changes no file',
    async () => {
      const dir = await makeProject(CYCLE_FILES);
      const before = await snapshot(dir, ['src/x.ts', 'src/y.ts', 'src/index.ts']);
      const result = await promiseOfOp(compose(await projectInfo(dir), realPorts));
      expect(result.changedFiles).toStrictEqual([]);
      expect(result.fallbacks).toStrictEqual([
        expect.objectContaining({ entry: 'src/index.ts', reason: 'cycle' }),
      ]);
      expect(result.fallbacks[0]?.detail).toMatch(/\ba\b.*\bb\b|\bb\b.*\ba\b/);
      expect(await snapshot(dir, ['src/x.ts', 'src/y.ts', 'src/index.ts'])).toStrictEqual(before);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[compose] a library package gets no composition root',
    async () => {
      const dir = await makeProject(LIBRARY_FILES);
      const before = await snapshot(dir, ['src/config.ts', 'src/lib.ts']);
      const result = await promiseOfOp(compose(await projectInfo(dir), realPorts));
      expect(result.changedFiles).toStrictEqual([]);
      expect(result.entries).toStrictEqual([
        { entry: 'src/lib.ts', kind: 'library', factories: 0 },
      ]);
      expect(await snapshot(dir, ['src/config.ts', 'src/lib.ts'])).toStrictEqual(before);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[compose] a second run changes nothing (idempotent)',
    async () => {
      const dir = await makeProject(ROUTER_FILES);
      const project = await projectInfo(dir, { bundlerEntries: ['src/index.ts'] });
      await promiseOfOp(compose(project, realPorts));
      const once = await snapshot(dir, [
        'src/index.ts',
        'src/config.ts',
        'src/aws.ts',
        'src/handler.ts',
      ]);
      const second = await promiseOfOp(compose(project, realPorts));
      expect(second.changedFiles).toStrictEqual([]);
      expect(await snapshot(dir, Object.keys(once))).toStrictEqual(once);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
