import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const SERVICES = [
  "import { Context, Effect, Layer } from 'effect';",
  '',
  'export class Table extends Context.Service<',
  '  Table,',
  '  { readonly query: (input: string) => Effect.Effect<number> }',
  ">()('Table') {}",
  '',
  'export class Endpoints extends Context.Service<',
  '  Endpoints,',
  '  {',
  '    readonly create: (params: { readonly url: string }) => Effect.Effect<string>;',
  '    readonly remove: (id: string) => Effect.Effect<void>;',
  '  }',
  ">()('Endpoints') {}",
  '',
].join('\n');

const SYNC_AND_SUCCEED = [
  SERVICES,
  'export const TableLive = Layer.sync(Table, () => {',
  '  const base = 1;',
  '  return { query: (input) => Effect.succeed(base + input.length) };',
  '});',
  '',
  'export const EndpointsLive = Layer.succeed(Endpoints, {',
  '  create: ({ url }) => Effect.succeed(url),',
  '  remove: (id) => Effect.sync(() => void console.log(id)),',
  '});',
  '',
].join('\n');

const TYPED_CONSTANT = [
  SERVICES,
  "const impl: Endpoints = { create: () => Effect.succeed('x'), remove: () => Effect.void };",
  'export const EndpointsLive = Layer.succeed(Endpoints, impl);',
  '',
].join('\n');

interface Migrated {
  readonly first: string;
  readonly second: string;
  readonly tsc: { readonly code: number; readonly output: string };
}

async function migrate(source: string): Promise<Migrated> {
  const dir = await makeProject({ 'src/services.ts': source });
  await linkWorkspace(dir, ['core']);
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: ['src/services.ts'], plugin };
  const one = await promiseOfOp(runCodemod(options, realPorts));
  expect(one.errors).toStrictEqual([]);
  const first = await readFileText(dir, 'src/services.ts');
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  const two = await promiseOfOp(runCodemod(options, realPorts));
  expect(two.errors).toStrictEqual([]);
  return {
    first,
    second: await readFileText(dir, 'src/services.ts'),
    tsc: { code: checked.code, output: checked.stdout + checked.stderr },
  };
}

describe('codemod keeps the service type on factories', () => {
  it('[T-1331] the output names the service as the factory return type and type-checks under strict', async () => {
    const { first, tsc } = await migrate(SYNC_AND_SUCCEED);
    expect(tsc.output).not.toMatch(/TS7006|TS7031/);
    expect(tsc.output).toBe('');
    expect(tsc.code).toBe(0);
    expect(first).toContain('table: (): Table =>');
    expect(first).toContain('endpoints: (): Endpoints => ({');
  }, 60_000);

  it('[T-1331] a second run changes nothing', async () => {
    const { first, second } = await migrate(SYNC_AND_SUCCEED);
    expect(second).toBe(first);
  }, 60_000);

  it('[T-1331] a factory whose value has a type of its own keeps its plain form', async () => {
    const { first, tsc } = await migrate(TYPED_CONSTANT);
    expect(first).toContain('endpoints: () => impl');
    expect(tsc.output).not.toMatch(/TS7006|TS7031/);
  }, 60_000);

  it('[T-1331] a layer the rule cannot rewrite is left alone (exceptional)', async () => {
    const { first } = await migrate(
      [SERVICES, 'export const scoped = Layer.scoped(Table, acquire);', ''].join('\n'),
    );
    expect(first).toContain('Layer.scoped(Table, acquire)');
    expect(first).not.toContain('table: (): Table');
  }, 60_000);
});
