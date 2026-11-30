/*
Feature: codemod tells a file that merges an imported plain deps factory into a layer how to wrap it (T-1270, e2e re-run #7)
  As the migration CLI
  I want a file that merges an imported layer function into Layer.merge* or ManagedRuntime.make to know that T-1187 turns that function into plain deps
  So that migrate-services wraps the plain value as a wire factory instead of spreading it (wire: factories must be functions)

  Background:
    Given an in-memory project: a map of absolute posix paths to source text
    And store.ts exports makeStoreLayer, a function that returns Layer.succeed(Store)(...)
    And provide.ts provides makeStoreLayer(f) as deps, so store.ts gets providedDepsExports (T-1189)
    And hintRuleOptions returns a map from a file to its options per rule name (without plugin prefix)

  @DL-T1000 @SP-T1000 @T-1270
  Scenario: a runtime file that merges the provided factory gets plainDepsImports with the service name
    Given app.ts writes ManagedRuntime.make(Layer.mergeAll(makeStoreLayer(f)))
    When the hint options are built
    Then app.ts has migrate-services { plainDepsImports: ["makeStoreLayer:Store"] }
    And store.ts keeps exactly { providedDepsExports: ["makeStoreLayer"] } and provide.ts has only { serviceImports: ["Store"] } (T-1310: it imports the class Store)

  @DL-T1000 @T-1270
  Scenario: a renamed import gives the local name, and a direct runtime layer and the two-argument succeed count too
    Given app.ts writes import { makeStoreLayer as mk } and ManagedRuntime.make(mk(f)), and store.ts returns Layer.succeed(Store, impl)
    When the hint options are built
    Then app.ts has migrate-services { plainDepsImports: ["mk:Store"] }

  @DL-T1000 @T-1270
  Scenario: no hint when nothing provides the factory, when it is not built by Layer.succeed, or when the file only provides it
    Given app.ts merges makeStoreLayer(f) but nothing provides it; or store.ts builds it with Layer.effect; or app.ts only passes it to provide
    When the hint options are built
    Then app.ts has no plainDepsImports in each case (T-1310: a file that only provides it, and imports the class Store, still gets serviceImports ["Store"])

  @DL-T1000 @T-1270
  Scenario: an unparsable importer gives no hint and nothing is thrown
    Given app.ts has a syntax error
    When the hint options are built
    Then app.ts has no option and nothing is thrown

  @DL-T1000 @SP-T1000 @T-1270 @e2e:e2e-sample/src/app.ts:9
  Scenario: the codemod wraps the plain deps of the exporter in the runtime file
    Given a real project with store.ts, provide.ts that provides makeStoreLayer(f) and app.ts with ManagedRuntime.make(Layer.mergeAll(makeStoreLayer(f)))
    When the codemod runs over the three files
    Then store.ts returns the plain deps value { store: Store }
    And app.ts holds wire({ store: () => makeStoreLayer((id) => id).store }, { retryFailedBuild: false }) and no spread of makeStoreLayer

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { hintRuleOptions, runCodemod } from '../src/codemod.ts';
import type { FileHintOptions } from '../src/codemod.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const STORE = '/p/src/store.ts';
const TEST = '/p/src/provide.ts';
const APP = '/p/src/app.ts';

const storeSource = (layer: string): string =>
  [
    "import { Context, Effect, Layer } from 'effect';",
    '',
    'export class Store extends Context.Service<',
    '  Store,',
    '  { readonly load: (id: string) => Effect.Effect<string> }',
    ">()('sample/Store') {}",
    '',
    'export function makeStoreLayer(fetchItem: (id: string) => string): Layer.Layer<Store> {',
    `  return ${layer};`,
    '}',
    '',
  ].join('\n');

const SUCCEED_CURRIED = 'Layer.succeed(Store)({ load: (id) => Effect.succeed(fetchItem(id)) })';
const SUCCEED_TWO_ARGS = 'Layer.succeed(Store, { load: (id) => Effect.succeed(fetchItem(id)) })';
const EFFECT_LAYER =
  'Layer.effect(Store)(Effect.succeed({ load: (id) => Effect.succeed(fetchItem(id)) }))';

const TEST_SRC = [
  "import { Effect } from 'effect';",
  "import { Store, makeStoreLayer } from './store.ts';",
  '',
  'export const loadOne = () =>',
  '  Effect.runPromise(',
  '    Effect.provide(',
  '      Effect.gen(function* () {',
  '        const store = yield* Store;',
  "        return yield* store.load('a');",
  '      }),',
  '      makeStoreLayer((id) => id),',
  '    ),',
  '  );',
  '',
].join('\n');

const APP_SRC = [
  "import { Layer, ManagedRuntime } from 'effect';",
  "import { makeStoreLayer } from './store.ts';",
  '',
  'export const makeRuntime = () => ManagedRuntime.make(Layer.mergeAll(makeStoreLayer((id) => id)));',
  '',
].join('\n');

function build(files: Readonly<Record<string, string>>): ReadonlyMap<string, FileHintOptions> {
  return hintRuleOptions(new Map(Object.entries(files)));
}

describe('hintRuleOptions plain deps imports', () => {
  it('[T-1270] a runtime file that merges the provided factory gets plainDepsImports with the service name', () => {
    const result = build({
      [STORE]: storeSource(SUCCEED_CURRIED),
      [TEST]: TEST_SRC,
      [APP]: APP_SRC,
    });
    expect(result.get(APP)).toEqual({
      'migrate-services': { plainDepsImports: ['makeStoreLayer:Store'] },
    });
    expect(result.get(STORE)).toEqual({
      'migrate-services': { providedDepsExports: ['makeStoreLayer'] },
    });
    expect(result.get(TEST)).toEqual({ 'migrate-services': { serviceImports: ['Store'] } });
  });

  it('[T-1270] a renamed import gives the local name, and a direct runtime layer and the two-argument succeed count too', () => {
    const result = build({
      [STORE]: storeSource(SUCCEED_TWO_ARGS),
      [TEST]: TEST_SRC,
      [APP]: [
        "import { ManagedRuntime } from 'effect';",
        "import { makeStoreLayer as mk } from './store.ts';",
        'export const makeRuntime = () => ManagedRuntime.make(mk((id) => id));',
        '',
      ].join('\n'),
    });
    expect(result.get(APP)).toEqual({ 'migrate-services': { plainDepsImports: ['mk:Store'] } });
  });

  it('[T-1270] no hint when nothing provides the factory, when it is not built by Layer.succeed, or when the file only provides it', () => {
    expect(build({ [STORE]: storeSource(SUCCEED_CURRIED), [APP]: APP_SRC }).has(APP)).toBe(false);
    expect(
      build({ [STORE]: storeSource(EFFECT_LAYER), [TEST]: TEST_SRC, [APP]: APP_SRC }).has(APP),
    ).toBe(false);
    expect(
      build({ [STORE]: storeSource(SUCCEED_CURRIED), [TEST]: TEST_SRC, [APP]: TEST_SRC }).get(APP),
    ).toEqual({ 'migrate-services': { serviceImports: ['Store'] } });
  });

  it('[T-1270] an unparsable importer gives no hint and nothing is thrown', () => {
    const files = {
      [STORE]: storeSource(SUCCEED_CURRIED),
      [TEST]: TEST_SRC,
      [APP]: `${APP_SRC}export const broken = (;\n`,
    };
    expect(() => build(files)).not.toThrow();
    expect(build(files).has(APP)).toBe(false);
  });
});

describe('codemod with plain deps imports', () => {
  it('[T-1270] the codemod wraps the plain deps of the exporter in the runtime file', async () => {
    const dir = await makeProject({
      'src/store.ts': storeSource(SUCCEED_CURRIED),
      'src/provide.ts': TEST_SRC,
      'src/app.ts': APP_SRC,
    });
    const plugin = await loadRealPlugin();
    const result = await runCodemod(
      { cwd: dir, files: ['src/store.ts', 'src/provide.ts', 'src/app.ts'], plugin },
      realPorts,
    );
    expect(result.errors).toEqual([]);
    expect(await readFileText(dir, 'src/store.ts')).toContain(
      'makeStoreLayer(fetchItem: (id: string) => string): { store: Store }',
    );
    const app = await readFileText(dir, 'src/app.ts');
    expect(app).toContain(
      'wire({ store: () => makeStoreLayer((id) => id).store }, { retryFailedBuild: false })',
    );
    expect(app).not.toContain('...makeStoreLayer');
  });
});
