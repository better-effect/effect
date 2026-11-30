/*
Feature: the codemod keeps the service type on wire factories, so member parameters stay typed (T-1331, router upgrade T-852 run 2)
  As the migration CLI
  I want `Layer.sync(Table, () => { ...; return { query: (input) => ... } })` and `Layer.succeed(Endpoints, { create: ({ url }) => ... })`
    to become factories that return the service type
  So that the migrated router has no implicit any (TS7006, TS7031) in service members

  Background:
    Given a real strict project (noImplicitAny) that resolves @better-effect/core, with one source file and the real lint plugin

  @T-1331 @router:src/aws.ts:23 @router:src/cli/ensure-endpoint.ts:86
  Scenario: the codemod output type-checks under strict
    Given a service whose members take a plain parameter and a destructured parameter, built by a Layer.sync thunk and a Layer.succeed literal
    When the codemod runs and tsc --noEmit runs on the result
    Then the factories name their service as return type
    And tsc reports no TS7006 or TS7031 and exits with code 0

  @T-1331
  Scenario: a second run changes nothing (idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

  @T-1331
  Scenario: a factory whose value has a type of its own keeps its plain form (valid)
    Given `Layer.succeed(Endpoints, impl)` where impl is a typed constant
    When the codemod runs and tsc --noEmit runs
    Then the file holds `endpoints: () => impl` and tsc exits with code 0

  @T-1331
  Scenario: a layer the rule cannot rewrite is left alone (exceptional)
    Given a file with `Layer.scoped(Table, acquire)`
    When the codemod runs
    Then the text keeps `Layer.scoped` and no return type is added

Unit tests are generated from this BDD description.
*/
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
  const one = await runCodemod(options, realPorts);
  expect(one.errors).toEqual([]);
  const first = await readFileText(dir, 'src/services.ts');
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  const two = await runCodemod(options, realPorts);
  expect(two.errors).toEqual([]);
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
